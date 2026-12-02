"""A stand-in for the Facilitator app, for the speech to text tests: it opens the
line to the board as the app does (GET /speech/line, with the headers it is given:
the board's own origin, and the window cookie when the board's lock is on), answers
what comes down it, and keeps the keys the way the app does, in memory. What the
app does in life is desktop/electron/ts/speech-line.ts, speech-keys.ts and
pure/speech-mint.ts; this follows the same rules, in Python, against the stand-in
providers (fake_cartesia.py, fake_assemblyai.py):

  token    a token from the provider for the key it holds (60 seconds), answered
           {id, token}; a provider that refuses the key (401, 403) marks the key
           refused and is told to the board (POST /speech/held); no key held is
           failed
  add      the key checked by making a 10-second token with it: held only when the
           provider takes it (ok, or no-credit), answered with that kind
  move     the key held, read back, and one token made with it to prove it: ok, and
           a key the provider answers 401 or 403 to is held all the same, marked
           refused, since it is the person's key and the file must not keep it; any
           other failure of the provider's answer is that kind, with the key not held
  remove   the key deleted, answered ok

and, as the app does, it tells the board which providers it holds (POST
/speech/held) when its line opens. It listens on no port.

What a test can do to it, each before the request it is for:

  hold(provider, key), forget(provider)   what it holds, as if kept in an earlier run
  fail[op] = kind                         answer the next request of that op with kind
  bad_token = True                        answer token requests with a token the provider never made
  silent[op] = True                       do not answer requests of that op at all
  delay                                   seconds it waits before it answers
  go_away(), come_back()                  close the line and stay away, then open it again
  keep_line_closed                        a line it opened is closed by the board's refusal

What it saw is in seen: one dict per request, {op, provider} and never a key (a key
is in keys only). connected is set while its line is open, and lines counts them.

    minter = FakeMinter(board.base, fake.url, assembly.url, headers={"Origin": board.base})
    minter.start()
    minter.connected.wait(10)
    ...
    minter.stop()
"""

from __future__ import annotations

import http.client
import json
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())
VERSION = "2026-08-14"
CALL_TIMEOUT = 10.0
TOKEN_LIFE = 60
CHECK_LIFE = 10


def kind_of(status: int | None, code: str | None) -> str:
    """The kind a provider's answer is, as the app maps it: 402 or quota_exceeded is no-credit, 401 and 403
    refused, a 5xx or no answer unreachable, anything else failed."""
    if code == "quota_exceeded" or status == 402:
        return "no-credit"
    if status in (401, 403):
        return "refused"
    if status is None or status >= 500:
        return "unreachable"
    return "failed"


class FakeMinter:
    def __init__(self, base: str, cartesia: str, assemblyai: str, headers: dict | None = None) -> None:
        self.base = base
        self.hosts = {"cartesia": cartesia.rstrip("/"), "assemblyai": assemblyai.rstrip("/")}
        self.headers = dict(headers or {"Origin": base})
        self.keys: dict[str, str] = {}
        self.refused: set[str] = set()
        self.seen: list[dict] = []
        self.lines = 0
        self.connected = threading.Event()
        self.fail: dict[str, str] = {}
        self.silent: dict[str, bool] = {}
        self.bad_token = False
        self.delay = 0.0
        self.refusal: int | None = None        # the status the board last refused the line with
        self._away = threading.Event()
        self._stopping = threading.Event()
        self._sock = None
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    # -- what a test sets ------------------------------------------------------

    def hold(self, provider: str, key: str, refused: bool = False) -> None:
        with self._lock:
            self.keys[provider] = key
            (self.refused.add if refused else self.refused.discard)(provider)

    def forget(self, provider: str) -> None:
        with self._lock:
            self.keys.pop(provider, None)
            self.refused.discard(provider)

    def held(self) -> dict:
        """What it holds, as the board is told: {provider: ok or refused}."""
        with self._lock:
            return {name: "refused" if name in self.refused else "ok" for name in self.keys}

    # -- running -----------------------------------------------------------------

    def start(self) -> None:
        self._stopping.clear()
        self._thread = threading.Thread(target=self._run, name="fake-minter", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stopping.set()
        self._away.set()
        self._close()
        if self._thread is not None:
            self._thread.join(10)
            self._thread = None

    def go_away(self) -> None:
        self._away.set()
        self._close()

    def come_back(self) -> None:
        self._away.clear()

    def _close(self) -> None:
        """The line's connection cut at once, which a reader blocked on it hears as the end. (http.client hands the
        socket to the response of a stream that has no length, so it is the response's own that is shut.)"""
        sock = self._sock
        if sock is not None:
            try:
                sock.shutdown(2)
            except OSError:
                pass

    def _run(self) -> None:
        parts = urlsplit(self.base)
        while not self._stopping.is_set():
            if self._away.is_set():
                self._stopping.wait(0.05)
                continue
            conn = http.client.HTTPConnection(parts.hostname, parts.port, timeout=30)
            try:
                conn.request("GET", "/speech/line", headers=self.headers)
                answer = conn.getresponse()
                self._sock = getattr(getattr(answer.fp, "raw", None), "_sock", None)
                if answer.status != 200:
                    self.refusal = answer.status
                    answer.read()
                    self._stopping.wait(0.3)
                    continue
                self.refusal = None
                self.lines += 1
                self.connected.set()
                self._post("/speech/held", {"keys": self.held()})
                while not self._stopping.is_set() and not self._away.is_set():
                    raw = answer.fp.readline()
                    if not raw:
                        break
                    text = raw.decode("utf-8", "replace").strip()
                    if text.startswith("data:"):
                        request = json.loads(text[5:])
                        threading.Thread(target=self._handle, args=(request,), daemon=True).start()
            except (OSError, http.client.HTTPException, ValueError):
                pass
            finally:
                self.connected.clear()
                self._sock = None
                try:
                    conn.close()
                except OSError:
                    pass
            self._stopping.wait(0.2)

    # -- what the board asks -------------------------------------------------------

    def _post(self, path: str, body: dict) -> int | None:
        parts = urlsplit(self.base)
        conn = http.client.HTTPConnection(parts.hostname, parts.port, timeout=15)
        try:
            conn.request("POST", path, body=json.dumps(body).encode(), headers=self.headers)
            answer = conn.getresponse()
            answer.read()
            return answer.status
        except (OSError, http.client.HTTPException):
            return None
        finally:
            conn.close()

    def _mint(self, provider: str, key: str, life: int) -> tuple[str, str | None]:
        """(kind, token): the provider's token call, as the app makes it."""
        host = self.hosts[provider]
        if provider == "cartesia":
            request = urllib.request.Request(
                host + "/access-token", method="POST",
                data=json.dumps({"grants": {"stt": True}, "expires_in": life}).encode(),
                headers={"Authorization": "Bearer " + key, "Cartesia-Version": VERSION,
                         "Content-Type": "application/json"})
        else:
            request = urllib.request.Request(
                host + "/v1/token", method="POST",
                data=json.dumps({"product": "streaming", "expires_in_seconds": life}).encode(),
                headers={"Authorization": key, "Content-Type": "application/json"})
        try:
            with _OPENER.open(request, timeout=CALL_TIMEOUT) as answer:
                said = json.loads(answer.read(8192))
            token = said.get("token") if isinstance(said, dict) else None
            return ("ok", token) if isinstance(token, str) and token else ("failed", None)
        except urllib.error.HTTPError as refused:
            try:
                body = json.loads(refused.read(4096))
            except (OSError, ValueError, http.client.HTTPException):
                body = None
            finally:
                refused.close()
            code = body.get("error_code") if isinstance(body, dict) else None
            return kind_of(refused.code, code if isinstance(code, str) else None), None
        except (urllib.error.URLError, OSError, http.client.HTTPException, ValueError):
            return "unreachable", None

    def _handle(self, request: dict) -> None:
        op, provider = request.get("op"), request.get("provider")
        self.seen.append({"op": op, "provider": provider})
        if self.silent.get(op):
            return
        if self.delay:
            time.sleep(self.delay)
        forced = self.fail.pop(op, None)
        answer: dict
        if forced is not None:
            answer = {"kind": forced}
        elif provider not in self.hosts:
            answer = {"kind": "failed"}
        elif op == "token":
            answer = self._token(provider)
        elif op == "add":
            answer = self._add(provider, request.get("key"))
        elif op == "move":
            answer = self._move(provider, request.get("key"))
        elif op == "remove":
            self.forget(provider)
            answer = {"kind": "ok"}
        else:
            answer = {"kind": "failed"}
        self._post("/speech/answer", {"id": request["id"], **answer})
        if op == "move" and answer.get("kind") == "ok":
            self._post("/speech/held", {"keys": self.held()})       # a refused one is told here

    def _token(self, provider: str) -> dict:
        key = self.keys.get(provider)
        if key is None:
            return {"kind": "failed"}
        if self.bad_token:
            return {"token": "not-a-token-the-provider-made"}
        kind, token = self._mint(provider, key, TOKEN_LIFE)
        if kind == "ok" and token:
            return {"token": token}
        if kind == "refused" and provider not in self.refused:
            self.refused.add(provider)
            self._post("/speech/held", {"keys": self.held()})
        return {"kind": kind}

    def _add(self, provider: str, key) -> dict:
        if not isinstance(key, str) or not key:
            return {"kind": "failed"}
        kind, _ = self._mint(provider, key, CHECK_LIFE)
        if kind in ("ok", "no-credit"):
            self.hold(provider, key)
        return {"kind": kind}

    def _move(self, provider: str, key) -> dict:
        if not isinstance(key, str) or not key:
            return {"kind": "failed"}
        self.hold(provider, key)
        if self.keys.get(provider) != key:
            return {"kind": "failed"}
        kind, _ = self._mint(provider, key, CHECK_LIFE)
        if kind == "refused":
            self.refused.add(provider)       # held all the same, marked
            return {"kind": "ok"}
        if kind in ("ok", "no-credit"):
            return {"kind": "ok"}
        self.forget(provider)
        return {"kind": kind}
