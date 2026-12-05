"""The native phone app's sign-in through the phone's gate (bridge_gate.py), on
a password file of its own in a temporary folder and with its clocks moved by
hand, as test_bridge_auth.py keeps them.

  app-login  POST /auth/app-login checks the phone password as /auth/login does,
             with the same limits and answers, and gives the session back in
             its body and never as a cookie; anything a browser adds (an
             Origin, a Cookie, a Sec-Fetch- header) is refused before the
             password is looked at
  bearer     Authorization: Bearer <session> signs a request in as the cookie
             does, writes with no Origin, is held to the same-origin rule when
             an Origin comes, is refused beside the cookie, counts as absent
             when malformed, and ends with sign-out and after 30 days unused
  routes     the board's live line and /app/hello answer a bearer; no answer
             to OPTIONS carries an Access-Control-Allow- header
  logs       the app is its own client class, and no line names a session

    python3 -B -m unittest tests/test_bridge_app_sign_in.py
"""

import asyncio
import importlib.util
import json
import os
import re
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))
import bridge_auth as auth  # noqa: E402
import bridge_gate  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="bridge-app-sign-in-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_app_sign_in", APP / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
PASS = "Fixture-Bridge-7"
WRONG = "Not-The-Password-8"
DAY = 24 * 60 * 60
START = 1_800_000_000
BRIDGE = 8878
HOST = "board.example.ts.net"
# what the app sends through Tailscale Serve: no Origin, no Cookie, no Sec-Fetch-
APP_HEADERS = {"host": HOST, "user-agent": "Facilitator-App/0.4.61 (iPhone; iOS 27.0.1)",
               "accept": "application/json", "x-forwarded-for": "100.64.0.9"}
# what the web phone page sends for a write on the same origin
PAGE_WRITE = {"host": HOST, "origin": f"https://{HOST}", "sec-fetch-site": "same-origin",
              "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", "x-forwarded-for": "100.64.0.9",
              "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"}


def scope_of(method, path, headers, query=""):
    pairs = headers if isinstance(headers, list) else list(headers.items())
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", BRIDGE), "root_path": "",
            "headers": [(k.lower().encode(), v.encode()) for k, v in pairs]}


async def ask(app, method, path, headers, body=b"", query=""):
    """One request through app: (status, headers, answer)."""
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        await asyncio.Event().wait()

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, headers, query), receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    head = {}
    for k, v in start.get("headers") or ():
        head.setdefault(k.decode().lower(), []).append(v.decode())
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        answer = json.loads(data) if data else None
    except ValueError:
        answer = data
    return start["status"], head, answer


class Inner:
    """The routes behind the gate: answers 200 and keeps the sign-in each
    request was let in with."""

    def __init__(self):
        self.seen = []

    async def __call__(self, scope, receive, send):
        self.seen.append((scope["method"], scope["path"], auth.CURRENT_SESSION.get()))
        body = b'{"ok": true}'
        await send({"type": "http.response.start", "status": 200,
                    "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": body})


class Case(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="facilitator-bridge-app-")
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "data" / "bridge-auth.json"
        self.clock = START       # wall clock seconds, for the sign-ins' last use
        self.tick = 1000.0       # the wrong passwords' window
        for name, value in (("AUTH_FILE", self.file), ("LOCK_FILE", self.file.with_suffix(".lock")),
                            ("_now", lambda: self.clock),
                            ("time", types.SimpleNamespace(monotonic=lambda: self.tick))):
            patcher = mock.patch.object(auth, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        auth._failures.clear()
        self.addCleanup(auth._failures.clear)
        auth.set_password(PASS)
        self.lines = []
        self.inner = Inner()
        self.gate = bridge_gate.BridgeGate(self.inner, BRIDGE, lambda kind, **fields: self.lines.append((kind, fields)))

    def ask(self, method, path, headers=None, body=b"", app=None, query=""):
        return asyncio.run(ask(app or self.gate, method, path, APP_HEADERS if headers is None else headers,
                               body, query))

    def app_login(self, password=PASS, headers=None):
        return self.ask("POST", "/auth/app-login", headers, json.dumps({"password": password}).encode())

    def signed_in(self):
        status, head, answer = self.app_login()
        self.assertEqual(status, 200)
        return answer["token"]

    def bearer(self, token, **more):
        return {**APP_HEADERS, "authorization": f"Bearer {token}", **more}

    def cookie(self, token):
        return f"{auth.COOKIE}={token}"


class AppLogin(Case):
    def test_the_right_password_answers_a_session_in_the_body_and_never_a_cookie(self):
        status, head, answer = self.app_login()
        self.assertEqual(status, 200)
        self.assertEqual(set(answer), {"token"})
        self.assertRegex(answer["token"], r"^[0-9a-f]{64}$")
        self.assertNotIn("set-cookie", head)
        self.assertEqual(head["cache-control"], ["no-store"])
        self.assertTrue(auth.has_session(answer["token"]))

    def test_a_wrong_password_answers_as_the_web_sign_in_does(self):
        status, head, answer = self.app_login(WRONG)
        web = self.ask("POST", "/auth/login", PAGE_WRITE, json.dumps({"password": WRONG}).encode())
        self.assertEqual((status, answer), (401, {"error": "That password did not match."}))
        self.assertEqual((web[0], web[2]), (status, answer))
        self.assertNotIn("set-cookie", head)
        # a body that holds no password is a wrong try (each from its own device,
        # so the five-a-minute limit is not what answers)
        for n, body in enumerate((b"", b"not json", b'{"password": 7}', b"[]", b"x" * 2000)):
            headers = {**APP_HEADERS, "x-forwarded-for": f"100.64.1.{n}"}
            self.assertEqual(self.ask("POST", "/auth/app-login", headers, body)[0], 401, body[:20])

    def test_wrong_tries_through_both_sign_ins_count_together_against_the_device(self):
        for _ in range(3):
            self.assertEqual(self.app_login(WRONG)[0], 401)
        for _ in range(2):
            self.assertEqual(self.ask("POST", "/auth/login", PAGE_WRITE, json.dumps({"password": WRONG}).encode())[0], 401)
        status, head, answer = self.app_login()
        self.assertEqual((status, answer), (429, {"error": "Too many attempts. Try again in a minute."}))
        self.assertEqual(head["retry-after"], ["60"])
        self.assertEqual(self.ask("POST", "/auth/login", PAGE_WRITE, json.dumps({"password": PASS}).encode())[0], 429)
        # another device is not locked out, and the lock lifts after the minute
        self.assertEqual(self.app_login(headers={**APP_HEADERS, "x-forwarded-for": "100.64.0.10"})[0], 200)
        self.tick += 60
        self.assertEqual(self.app_login()[0], 200)

    def test_with_no_password_set_it_answers_as_the_web_sign_in_does(self):
        self.file.unlink()
        status, _, answer = self.app_login()
        self.assertEqual((status, answer), (503, {"error": "Set a bridge password on the Mac first."}))

    def test_anything_a_browser_adds_is_refused_before_the_password_is_looked_at(self):
        before = self.file.read_text()
        for extra in ({"origin": f"https://{HOST}"}, {"origin": "null"}, {"cookie": "other=1"},
                      {"cookie": self.cookie("a" * 64)}, {"sec-fetch-site": "same-origin"},
                      {"sec-fetch-mode": "cors"}, {"sec-fetch-dest": "empty"}):
            status, head, answer = self.app_login(headers={**APP_HEADERS, **extra})
            self.assertEqual((status, answer), (403, {"error": "origin refused"}), extra)
            self.assertNotIn("set-cookie", head)
        self.assertEqual(self.file.read_text(), before, "a refused request signed in")
        self.assertEqual(auth._failures, {}, "a refused request was counted as a wrong password")

    def test_only_a_post_signs_in(self):
        self.assertEqual(self.ask("GET", "/auth/app-login")[0], 401)


class Bearer(Case):
    def test_a_bearer_reads_and_writes_with_no_origin(self):
        token = self.signed_in()
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(token))[0], 200)
        self.assertEqual(self.ask("POST", "/send", self.bearer(token), b"words", query="box=m1")[0], 200)
        self.assertEqual(self.inner.seen, [("GET", "/m/state", token), ("POST", "/send", token)])

    def test_auth_check_reads_the_bearer(self):
        token = self.signed_in()
        self.assertEqual(self.ask("GET", "/auth/check", self.bearer(token))[2],
                         {"authenticated": True, "configured": True})
        self.assertEqual(self.ask("GET", "/auth/check", self.bearer("b" * 64))[2],
                         {"authenticated": False, "configured": True})

    def test_a_bearer_beside_the_cookie_is_refused(self):
        token, other = self.signed_in(), self.signed_in()
        for cookie in (self.cookie(token), self.cookie(other), self.cookie("c" * 64)):
            for method, path in (("GET", "/m/state"), ("POST", "/send"), ("GET", "/auth/check"), ("POST", "/auth/logout")):
                status, _, answer = self.ask(method, path, self.bearer(token, cookie=cookie))
                self.assertEqual((status, answer), (403, {"error": "origin refused"}), (method, path))
        self.assertEqual(self.inner.seen, [])
        self.assertTrue(auth.has_session(token) and auth.has_session(other), "a refused sign-out ended a session")

    def test_a_bearer_with_an_origin_is_held_to_the_same_origin_rule(self):
        token = self.signed_in()
        for origin in ("https://evil.example", "http://" + HOST, f"https://{HOST}.evil.example", "null"):
            status, _, answer = self.ask("POST", "/send", self.bearer(token, origin=origin))
            self.assertEqual((status, answer), (403, {"error": "origin refused"}), origin)
            self.assertEqual(self.ask("POST", "/auth/logout", self.bearer(token, origin=origin))[0], 403, origin)
        self.assertTrue(auth.has_session(token))
        self.assertEqual(self.ask("POST", "/send", self.bearer(token, origin=f"https://{HOST}"))[0], 200)
        # and a cross-site read stays refused, as it is for the cookie
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(token, **{"sec-fetch-site": "cross-site"}))[0], 403)

    def test_a_malformed_bearer_counts_as_none(self):
        token = self.signed_in()
        malformed = ["Bearer " + token[:-1], "Bearer " + token + "0", "Bearer " + token.upper(), "Bearer  " + token,
                     "Basic " + token, token, "Bearer", "Bearer " + "g" * 64]
        for value in malformed:
            self.assertEqual(self.ask("GET", "/m/state", {**APP_HEADERS, "authorization": value})[0], 401, value)
        twice = [*APP_HEADERS.items(), ("authorization", "Bearer " + token), ("authorization", "Bearer " + token)]
        self.assertEqual(self.ask("GET", "/m/state", twice)[0], 401)
        # malformed beside a good cookie: the cookie alone signs it in, under the cookie's rules
        page = {**PAGE_WRITE, "cookie": self.cookie(token), "authorization": "Bearer " + token[:-1]}
        self.assertEqual(self.ask("POST", "/send", page)[0], 200)
        self.assertEqual(self.ask("POST", "/send", {k: v for k, v in page.items() if k != "origin"})[0], 403)
        # the scheme's case is the header's own business
        self.assertEqual(self.ask("GET", "/m/state", {**APP_HEADERS, "authorization": "bearer " + token})[0], 200)

    def test_the_cookie_with_no_origin_still_cannot_write(self):
        token = self.signed_in()
        status, _, _ = self.ask("POST", "/send", {**APP_HEADERS, "cookie": self.cookie(token)})
        self.assertEqual(status, 403)

    def test_sign_out_by_bearer_ends_the_session_and_sends_no_cookie(self):
        token, other = self.signed_in(), self.signed_in()
        status, head, answer = self.ask("POST", "/auth/logout", self.bearer(token))
        self.assertEqual((status, answer), (200, {"ok": True}))
        self.assertNotIn("set-cookie", head)
        self.assertFalse(auth.has_session(token))
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(token))[0], 401)
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(other))[0], 200, "another sign-in ended too")

    def test_a_session_unused_for_31_days_is_refused(self):
        token = self.signed_in()
        self.clock += 29 * DAY
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(token))[0], 200)
        self.clock += 31 * DAY
        self.assertEqual(self.ask("GET", "/m/state", self.bearer(token))[0], 401)
        self.assertFalse(auth.has_session(token))

    def test_a_page_open_by_bearer_renews_no_cookie(self):
        token = self.signed_in()
        status, head, _ = self.ask("GET", "/m", self.bearer(token))
        self.assertEqual(status, 200)
        self.assertNotIn("set-cookie", head)
        status, head, _ = self.ask("GET", "/m", {**PAGE_WRITE, "cookie": self.cookie(token)})
        self.assertEqual(head.get("set-cookie"), [auth.session_cookie(token)], "the web phone's renewal changed")


class Routes(Case):
    """The board's own routes behind the gate."""

    def setUp(self):
        super().setUp()
        for name, value in (("_BRIDGE_AUTH", auth), ("_state", {"title": "An app board"})):
            patcher = mock.patch.object(S, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_the_live_line_streams_to_a_bearer(self):
        token = self.signed_in()
        gate = bridge_gate.BridgeGate(S.EventsRoute(), BRIDGE)

        async def go(headers):
            sent, gone = [], asyncio.Event()
            given = [False]

            async def receive():
                if not given[0]:
                    given[0] = True
                    return {"type": "http.request", "body": b"", "more_body": False}
                await gone.wait()
                return {"type": "http.disconnect"}

            async def send(message):
                sent.append(message)

            task = asyncio.ensure_future(gate(scope_of("GET", "/events", headers), receive, send))
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline and not any(b"data: " in m.get("body", b"") for m in sent) \
                    and not task.done():
                await asyncio.sleep(0.01)
            gone.set()
            await asyncio.wait_for(task, 2)
            status = next(m["status"] for m in sent if m["type"] == "http.response.start")
            body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
            return status, body

        status, body = asyncio.run(go(self.bearer(token, accept="text/event-stream")))
        self.assertEqual(status, 200)
        self.assertRegex(body.decode(), r"data: \{\"rev\":")
        status, _ = asyncio.run(go({**APP_HEADERS, "accept": "text/event-stream"}))
        self.assertEqual(status, 401)

    def test_app_hello_names_the_version_the_api_and_the_title(self):
        token = self.signed_in()
        gate = bridge_gate.BridgeGate(S.build_app(), BRIDGE)
        status, _, answer = self.ask("GET", "/app/hello", self.bearer(token), app=gate)
        self.assertEqual(status, 200)
        self.assertEqual(answer, {"version": S._reading_version(), "api": S.APP_API, "title": "An app board"})
        self.assertEqual(S.APP_API, 1)
        self.assertRegex(answer["version"], r"^v\d+\.\d+\.\d+$")
        self.assertEqual(self.ask("GET", "/app/hello", app=gate)[0], 401)
        self.assertIn("GET  /app/hello", S.__doc__)
        self.assertIn("POST /auth/app-login", S.__doc__)

    def test_no_answer_to_options_carries_cors_headers(self):
        token = self.signed_in()
        gate = bridge_gate.BridgeGate(S.build_app(), BRIDGE)
        preflight = {**APP_HEADERS, "origin": "https://evil.example", "access-control-request-method": "POST",
                     "access-control-request-headers": "authorization"}
        for headers in (preflight, self.bearer(token), {**PAGE_WRITE, "cookie": self.cookie(token)}):
            for path in ("/m/state", "/send", "/app/hello", "/events", "/auth/app-login", "/auth/login", "/"):
                status, head, _ = self.ask("OPTIONS", path, headers, app=gate)
                self.assertNotEqual(status, 200, path)
                self.assertEqual([k for k in head if k.startswith("access-control-allow-")], [], path)
        for name in ("server.py", "bridge_gate.py", "bridge_auth.py"):
            self.assertNotIn("access-control-allow", (APP / name).read_text().lower(), name)


class Logs(Case):
    def test_the_app_is_its_own_client_class(self):
        self.assertEqual(bridge_gate._client_class({b"user-agent": b"Facilitator-App/0.4.61 (iPhone; iOS 27.0.1)"}), "app")
        self.assertEqual(bridge_gate._client_class({b"user-agent": b"Facilitator-App/1.0"}), "app")
        self.assertEqual(bridge_gate._client_class({b"user-agent": b"Mozilla/5.0 (iPhone) Facilitator-App/1"}), "phone")

    def test_a_refusal_line_names_the_app_and_its_header_but_never_a_session(self):
        token = self.signed_in()
        self.ask("GET", "/m/state", self.bearer("d" * 64))
        self.ask("GET", "/state", {**APP_HEADERS, "authorization": "Basic x"})
        self.ask("GET", "/thread", self.bearer(token, cookie=self.cookie(token)))
        self.ask("POST", "/auth/app-login", {**APP_HEADERS, "origin": "https://evil.example"}, b'{"password": "x"}')
        self.clock += 31 * DAY
        self.ask("GET", "/history", self.bearer(token))
        kinds = [(kind, fields["route"], fields.get("authorization"), fields.get("reason"), fields["client"])
                 for kind, fields in self.lines]
        self.assertEqual(kinds, [
            ("signinrefused", "/m/state", "bearer", None, "app"),
            ("signinrefused", "/state", "other", None, "app"),
            ("signinrefused", "/thread", "bearer", "bearer-and-cookie", "app"),
            ("signinrefused", "/auth/app-login", None, "app-login-browser", "app"),
            ("signinrefused", "/history", "bearer", None, "app"),
        ])
        written = json.dumps(self.lines)
        self.assertNotIn(token, written)
        self.assertNotIn("d" * 64, written)
        self.assertIsNone(re.search(r"[0-9a-f]{64}", written))

    def test_a_line_without_an_authorization_header_is_as_it_was(self):
        self.ask("GET", "/m/state", {"host": HOST, "x-forwarded-for": "100.64.0.9"})
        [(kind, fields)] = self.lines
        self.assertIsNone(fields["authorization"])


if __name__ == "__main__":
    unittest.main()
