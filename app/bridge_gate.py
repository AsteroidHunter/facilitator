"""ASGI gate for the phone listener and Serve-marked local requests."""

import asyncio
import json
import re
import time
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlsplit

import bridge_auth

HERE = Path(__file__).resolve().parent
# The launch picture's painter and its squid are public: the gate paints the
# picture before sign-in, because iOS keeps the one on the page an icon is
# added from. Neither file holds anything read from the board.
PUBLIC_GET = frozenset({"/m-sw.js", "/m-icon-180.png",
                        "/m-icon-192.png", "/m-icon-512.png",
                        "/m-icon-phone-192.png", "/m-icon-phone-512.png",
                        "/m-splash-squid.png", "/m-splash.js"})


def _gate_html():
    template = (HERE / "m-gate.html").read_bytes()
    try:
        match = re.search(rb'id="npversion">(v[0-9]+\.[0-9]+\.[0-9]+)<',
                          (HERE / "index.html").read_bytes())
    except OSError:
        match = None
    return template.replace(b"__FACILITATOR_VERSION__", match.group(1) if match else b"v0")


# Read at import so a gate whose page cannot be read never starts. Each answer
# reads the page again, as the board's own pages are, so a new logo or version
# reaches the sign-in page without a restart; this copy is only the fallback
# when that read fails.
GATE_HTML = _gate_html()


def _current_gate_html():
    try:
        return _gate_html()
    except OSError:
        return GATE_HTML


def _headers(scope):
    return {key.lower(): value for key, value in scope.get("headers", [])}


def _cookie(headers):
    jar = SimpleCookie()
    try:
        jar.load(headers.get(b"cookie", b"").decode("ascii"))
        return jar[bridge_auth.COOKIE].value if bridge_auth.COOKIE in jar else ""
    except (UnicodeError, ValueError):
        return ""


# The native phone app signs in with the phone password like the web phone
# (POST /auth/app-login) and is handed the same kind of session, which it sends
# on every request as this header instead of the cookie. A session is
# secrets.token_hex(32), so anything else is not one.
BEARER = re.compile(rb"[Bb]earer ([0-9a-f]{64})")
APP_CLIENT = "Facilitator-App/"


def _authorizations(scope):
    return [value for name, value in scope.get("headers", []) if name.lower() == b"authorization"]


def _bearer(scope):
    """The app's session from its one Authorization: Bearer header, or "" when
    there is no such header, more than one, or it is malformed: each of those
    counts as no bearer at all."""
    values = _authorizations(scope)
    if len(values) != 1:
        return ""
    match = BEARER.fullmatch(values[0].strip())
    return match.group(1).decode("ascii") if match else ""


def _browser_marked(headers):
    """Whether a request carries what a browser adds and the app never sends:
    an Origin, a Cookie or any Sec-Fetch- header."""
    return any(name in (b"origin", b"cookie") or name.startswith(b"sec-fetch-") for name in headers)


REFUSAL_WINDOW = 5.0     # seconds: one refusal line per route per window
REFUSAL_ROUTES_KEPT = 64
REFUSAL_ROUTE_CHARS = 80
KNOWN_METHODS = frozenset(("GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"))
FETCH_WORD = re.compile(r"[a-z-]{1,24}")
# these two routes carry a file name in the path
FILE_ROUTES = ("/uploads/", "/laneimg/")
# a link from another site may open these; no other route may be read that way
PAGE_OPENS = frozenset({"/m", "/"})
# answered only to a page on the Mac itself, never through this gate, signed in
# or not: the Spotify sign-in, the explicit browser-window launcher, the yes to
# feedback mail, the onboarding, its picture and its sample project, filling,
# reading back and reopening the cards' magic boxes, which only agents on the
# Mac do, the Bin, which only the Mac board has, and the update, which only the
# Mac board asks about and starts (the phone's Settings has its own door to the look, POST /update/check, which
# is not listed here), and the file navigator's four routes: the phone page never
# calls them, and a save through /navsave can rewrite a file that is run later
# with no one reading it (a script a merge runs, a repository's git settings),
# so the phone neither saves nor reads files there. A signed-in phone reads what a box holds and its picture, and closes
# it, as the board does: those three routes pass, and so do a widget's own
# (its record, the person's messages typed in it and its memory), a page's kept
# store and the board page's answer to a page waiting to be checked. Its agent's
# answers, and its asking for a page to be drawn without posting it
# (/magic/check-page), come only from an agent, never through this gate. The profile is not here: a
# signed-in phone reads it, and its route refuses a write that did not come from
# the Mac
LOCAL_ONLY = frozenset({"/spotify/session", "/open-in-browser", "/usage/email",
                        "/onboarding", "/onboarding/sample", "/startup-sound", "/assets/phone_app_on_stand.webp",
                        "/magic", "/magic/reopen", "/magic/answer", "/magic/check-page", "/bin", "/bin/restore",
                        "/bin/delete", "/update", "/update/later", "/update/look", "/update/app",
                        "/navfiles", "/navfile", "/navimg", "/navsave"})


def _device(headers):
    """Whose wrong passwords a sign-in counts against: the last entry of
    X-Forwarded-For, the address Tailscale Serve gives the phone, or "local"
    for a request with no such header."""
    value = headers.get(b"x-forwarded-for")
    if value is None:
        return "local"
    return value.decode("latin-1").split(",")[-1].strip()[:64] or "local"


def _client_class(headers):
    """The client log's classes, from the user agent, which is never kept.
    A touch screen on a Mac user agent (an iPad) cannot be told from here."""
    ua = headers.get(b"user-agent", b"")[:512].decode("latin-1")
    if ua.startswith(APP_CLIENT):
        return "app"
    if re.search(r"\b(iPhone|iPad|iPod|Android)\b", ua):
        return "phone"
    if "Electron/" in ua:
        return "electron"
    if "Chrome/" in ua:
        return "other" if re.search(r"\b(Edg|OPR)/", ua) else "chrome"
    if "Safari/" in ua:
        return "safari"
    if "Macintosh" in ua and "AppleWebKit/" in ua:
        return "tauri"
    return "other"


def _fetch_word(headers, name):
    value = headers.get(name)
    if value is None:
        return "absent"
    text = value.decode("latin-1").strip().lower()
    return text if FETCH_WORD.fullmatch(text) else "other"


def _cookie_counts(scope):
    """Whether a Cookie header came, how many cookies, whether ours was among
    them. Read from every copy of the header and by name only, so it does not
    depend on the parse that decides the session."""
    came, named, count = False, False, 0
    for name, value in scope.get("headers", []):
        if name.lower() == b"cookie":
            came = True
            for part in value.split(b";"):
                if part.strip():
                    count += 1
                    named = named or part.split(b"=", 1)[0].strip() == bridge_auth.COOKIE.encode()
    return came, count, named


def _refused_route(path):
    for prefix in FILE_ROUTES:
        if path.startswith(prefix):
            return prefix + "*"
    return path[:REFUSAL_ROUTE_CHARS]


def _renewing(send, token):
    """Send the session cookie again, same value, on a page open that succeeds: a
    page answered whole (200), or a page the phone already holds that has not
    changed (304), which is how the installed app opens on most starts."""
    async def renewed(message):
        if message["type"] == "http.response.start" and message.get("status") in (200, 304):
            message = {**message, "headers": [*message.get("headers", []),
                                              (b"set-cookie", bridge_auth.session_cookie(token).encode())]}
        await send(message)
    return renewed


def _same_origin(headers):
    """Unsafe requests must come from this Host's HTTPS (or local test) origin."""
    try:
        host = headers[b"host"].decode("ascii").lower()
        origin = urlsplit(headers[b"origin"].decode("ascii"))
        loopback_http = origin.scheme == "http" and host.startswith(("127.0.0.1:", "localhost:"))
        return ((origin.scheme == "https" or loopback_http) and origin.netloc.lower() == host and
                origin.path == "" and not origin.query and not origin.fragment)
    except (KeyError, UnicodeError, ValueError):
        return False


async def _reply(scope, receive, send, status, body, content_type="application/json", extra=()):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    elif isinstance(body, str):
        body = body.encode()
    headers = [(b"content-type", content_type.encode()), (b"cache-control", b"no-store"),
               (b"x-content-type-options", b"nosniff"), (b"referrer-policy", b"no-referrer"),
               (b"content-length", str(len(body)).encode()), (b"connection", b"close"),
               (b"content-security-policy", b"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'"),
               *extra]
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})


async def _body(receive):
    body = bytearray()
    deadline = asyncio.get_running_loop().time() + 5
    while True:
        try:
            event = await asyncio.wait_for(receive(), timeout=max(0, deadline - asyncio.get_running_loop().time()))
        except asyncio.TimeoutError:
            return None
        if event["type"] != "http.request":
            return None
        body.extend(event.get("body", b""))
        if len(body) > 1024:
            return None
        if not event.get("more_body"):
            return bytes(body)


class BridgeGate:
    def __init__(self, app, bridge_port, log=None):
        self.app = app
        self.bridge_port = bridge_port
        self.log = log
        self._refused = {}   # reason and route -> [when its window opened, refusals folded into it]

    def _note_refusal(self, scope, headers, method, path, known, reason=None):
        """One line per route per window, with a count of the ones left out. A
        failure here must never change the answer, so it is swallowed."""
        if self.log is None:
            return
        try:
            now = time.monotonic()
            route = _refused_route(path)
            name = route if reason is None else f"{reason} {route}"
            table = self._refused
            if name not in table and len(table) >= REFUSAL_ROUTES_KEPT:
                for stale in [k for k, w in table.items() if now - w[0] >= REFUSAL_WINDOW]:
                    del table[stale]
            key = name if name in table or len(table) < REFUSAL_ROUTES_KEPT else ""
            window = table.get(key)
            if window is not None and now - window[0] < REFUSAL_WINDOW:
                window[1] += 1
                return
            folded = window[1] if window else 0
            table[key] = [now, 0]
            came, count, named = _cookie_counts(scope)
            # whether an Authorization header came and was the app's bearer;
            # left out of the line when none came, never its value
            authorization = ("bearer" if _bearer(scope) else "other") if _authorizations(scope) else None
            self.log("signinrefused", method=method if method in KNOWN_METHODS else "other",
                     route=route, cookie_header=came, cookies=count, session_cookie=named,
                     authorization=authorization, session_known=known,
                     sec_fetch_site=_fetch_word(headers, b"sec-fetch-site"),
                     sec_fetch_mode=_fetch_word(headers, b"sec-fetch-mode"),
                     sec_fetch_dest=_fetch_word(headers, b"sec-fetch-dest"),
                     client=_client_class(headers), reason=reason, folded=folded or None)
        except Exception:
            pass

    async def _login(self, scope, receive, send, headers, app):
        """The phone password checked once for either sign-in, with the same
        per-device and total limits and the same answers. The web phone's
        session goes back as its cookie; the app's in the body, never as a
        cookie, for it to send as its bearer."""
        raw = await _body(receive)
        try:
            value = json.loads(raw).get("password") if raw is not None else None
        except (ValueError, AttributeError, TypeError):
            value = None
        verdict, issued = bridge_auth.login(value, _device(headers))
        if verdict == "ok" and app:
            await _reply(scope, receive, send, 200, {"token": issued})
        elif verdict == "ok":
            await _reply(scope, receive, send, 200, {"ok": True}, extra=(
                (b"set-cookie", bridge_auth.session_cookie(issued).encode()),))
        elif verdict == "limited":
            await _reply(scope, receive, send, 429, {"error": "Too many attempts. Try again in a minute."},
                         extra=((b"retry-after", b"60"),))
        elif verdict == "unconfigured":
            await _reply(scope, receive, send, 503, {"error": "Set a bridge password on the Mac first."})
        else:
            await _reply(scope, receive, send, 401, {"error": "That password did not match."})

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = _headers(scope)
        # Serve adds X-Forwarded-For even for tagged nodes without identity
        # headers. If someone retargets it to the local board port after boot,
        # such traffic still enters the gate. An ordinary local caller may
        # supply the header too; that only narrows its access.
        proxied = b"x-forwarded-for" in headers or b"tailscale-headers-info" in headers
        if scope.get("server", (None, None))[1] != self.bridge_port and not proxied:
            await self.app(scope, receive, send)
            return
        path = scope.get("path", "")
        method = scope.get("method", "")
        token = _cookie(headers)
        bearer = _bearer(scope)

        if path in LOCAL_ONLY:
            await _reply(scope, receive, send, 404, {"error": "not found"})
            return

        if method == "GET" and path == "/m-manifest.json":
            # The local route names the board from private state. Installation
            # needs only the fixed app name and icons before sign-in.
            await _reply(scope, receive, send, 200, (HERE / "m-manifest.json").read_bytes(),
                         "application/manifest+json")
            return
        if method == "GET" and path in PUBLIC_GET:
            await self.app(scope, receive, send)
            return
        # one sign-in per request: the app's bearer or the web phone's cookie,
        # never both, so the app's own calls can never ride a browser's cookie
        if bearer and _cookie_counts(scope)[2]:
            self._note_refusal(scope, headers, method, path, False, "bearer-and-cookie")
            await _reply(scope, receive, send, 403, {"error": "origin refused"})
            return
        # A bearer with no Origin skips the same-origin check below on the
        # routes that write. A page on another site cannot send one: a browser
        # adds Authorization to a cross-site request only after a CORS preflight
        # (an OPTIONS with no sign-in) that the board answers with no CORS
        # header allowing it, so the request never goes, and a form cannot
        # carry the header at all. A bearer that comes with an Origin is
        # held to the same-origin rule like the cookie.
        app_call = bool(bearer) and b"origin" not in headers
        session = bearer or token
        if path == "/auth/check" and method == "GET":
            await _reply(scope, receive, send, 200, {"authenticated": bridge_auth.has_session(session),
                                                  "configured": bridge_auth.configured()})
            return
        if path == "/auth/app-login" and method == "POST":
            # the app's sign-in answers the session in its body, so it must
            # never be what a browser sent: a page has no use for it, and a
            # session in a body is one its scripts could read
            if _browser_marked(headers):
                self._note_refusal(scope, headers, method, path, False, "app-login-browser")
                await _reply(scope, receive, send, 403, {"error": "origin refused"})
                return
            await self._login(scope, receive, send, headers, app=True)
            return
        if path == "/auth/login" and method == "POST":
            if not _same_origin(headers):
                await _reply(scope, receive, send, 403, {"error": "origin refused"})
                return
            await self._login(scope, receive, send, headers, app=False)
            return
        if path == "/auth/logout" and method == "POST":
            if not app_call and not _same_origin(headers):
                await _reply(scope, receive, send, 403, {"error": "origin refused"})
                return
            bridge_auth.logout(session)
            await _reply(scope, receive, send, 200, {"ok": True}, extra=() if bearer else (
                (b"set-cookie", bridge_auth.clear_cookie().encode()),))
            return

        known = bridge_auth.has_session(session)
        if not known:
            self._note_refusal(scope, headers, method, path, known)
            if method == "GET" and path in ("/m", "/"):
                await _reply(scope, receive, send, 200, _current_gate_html(),
                             "text/html; charset=utf-8")
            else:
                await _reply(scope, receive, send, 401, {"error": "sign in required"})
            return
        if method not in ("GET", "HEAD") and not app_call and not _same_origin(headers):
            await _reply(scope, receive, send, 403, {"error": "origin refused"})
            return
        if (method in ("GET", "HEAD") and path not in PAGE_OPENS
                and _fetch_word(headers, b"sec-fetch-site") == "cross-site"):
            self._note_refusal(scope, headers, method, path, known, "cross-site-get")
            await _reply(scope, receive, send, 403, {"error": "origin refused"})
            return
        if method == "GET" and path == "/m" and not bearer:
            send = _renewing(send, token)
        reset = bridge_auth.CURRENT_SESSION.set(session)
        try:
            await self.app(scope, receive, send)
        finally:
            bridge_auth.CURRENT_SESSION.reset(reset)
