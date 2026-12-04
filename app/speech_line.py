"""The board's end of the private line the Facilitator app opens to it, which
is the only way a speech to text key is ever handled: the keys are kept in the
app (desktop/electron/ts/speech-keys.ts), never in a file of the board's, and
the app makes each dictation's 60-second token (speech_to_text.py opens the
provider's socket with it).

The app opens the line (GET /speech/line, Server-Sent Events, server.py) once
its guard has shown the board on the port is this folder's own, carrying its
window cookie and naming the board's origin, as the board's own window does.
The board refuses the line to anything that carries the agent key, to the
phone's door and to a second line while one is open, and the app listens on no
port of its own. Down the line the board sends one request at a time as
{id, op, provider}, and for an add or a move the key too, which goes to the app
and is written nowhere:

  token    a token for a session about to open its socket
  add      a key a person typed in Settings: the app checks it by making a
           10-second token and keeps it only when the provider takes it
  move     a key found in settings.json by an update, to be kept
           (the app stores it, reads it back and makes one token, then answers
           ok, and only then does the board delete it from its files)
  remove   a provider's key, deleted from the app's store

and the app answers each with one POST (POST /speech/answer): {id, token} for a
token, and {id, kind} for the rest, the kind being ok, no-credit, refused,
unreachable or failed (the same kinds speech_to_text.py answers a failure as;
the board adds no-app for no answer). It also posts which providers it holds a
key for and whether each was refused (POST /speech/held), when the line opens
and whenever that changes, so the board can write it in settings.json with no
key in it.

A request waits for the line only as far as its caller says: a session's token
for up to NO_APP_WAIT (so an app that is restarting is waited for), and every
other request not at all. A line that closes under a request fails it as
no-app, and a token request is asked again on the next line until the wait is
out. Nothing here writes a key or a token anywhere, and an answer's words are
only ever a kind.
"""

from __future__ import annotations

import asyncio
import re
import secrets

NO_APP_WAIT = 15.0          # seconds a session waits for the line to open (and for a token on it)
ANSWER_WAIT = 25.0          # seconds a request waits for the app's answer: its call to the provider
                            # gives up after 10, so a quiet app is a stuck one
REQUEST_ID = re.compile(r"[0-9a-f]{16}")
TOKEN_SHAPE = re.compile(r"[\x21-\x7e]{1,4096}")
KINDS = ("ok", "no-credit", "refused", "unreachable", "failed")      # the kinds an app answers with
HELD_STATES = ("ok", "refused")
_GONE = object()


class Line:
    """The board's one line to the app, on the board's loop."""

    def __init__(self, wait: float = NO_APP_WAIT, answer_wait: float = ANSWER_WAIT) -> None:
        self.wait, self.answer_wait = wait, answer_wait
        self._out: asyncio.Queue | None = None      # what is to go down the open line
        self._opened = asyncio.Event()
        self.reported = asyncio.Event()             # the app has said what it holds, on the line that is open
        self._pending: dict[str, asyncio.Future] = {}
        self.opened = 0                             # how many lines have been opened, in all

    @property
    def is_open(self) -> bool:
        return self._out is not None

    def attach(self) -> asyncio.Queue | None:
        """The queue the route sends down the new line, or None when a line is
        already open (a second is refused)."""
        if self._out is not None:
            return None
        self._out = asyncio.Queue()
        self.opened += 1
        self.reported.clear()
        self._opened.set()
        return self._out

    def detach(self, out: asyncio.Queue) -> None:
        """The line that sent from out is closed: every request waiting on it
        is let go."""
        if self._out is not out:
            return
        self._out = None
        self._opened.clear()
        self.reported.clear()
        pending, self._pending = self._pending, {}
        for future in pending.values():
            if not future.done():
                future.set_result(_GONE)

    async def _until_open(self, seconds: float) -> bool:
        if self._out is not None:
            return True
        if seconds <= 0:
            return False
        try:
            await asyncio.wait_for(self._opened.wait(), seconds)
        except TimeoutError:
            return False
        return self._out is not None

    async def request(self, op: str, provider: str, key: str | None = None, wait: float = 0.0) -> dict:
        """The app's answer to one request: {"token"} or {"kind"}, and
        {"kind": "no-app"} when no line is open (waited for up to wait
        seconds), the line closes under it (a token request is asked again,
        inside the wait) or the app does not answer within ANSWER_WAIT. A
        request that carries a key is never asked again."""
        loop = asyncio.get_running_loop()
        ends = loop.time() + wait
        while True:
            if not await self._until_open(ends - loop.time()):
                return {"kind": "no-app"}
            out = self._out
            if out is None:
                continue
            rid = secrets.token_hex(8)
            future = loop.create_future()
            self._pending[rid] = future
            out.put_nowait({"id": rid, "op": op, "provider": provider, **({"key": key} if key is not None else {})})
            try:
                got = await asyncio.wait_for(asyncio.shield(future), self.answer_wait)
            except TimeoutError:
                self._pending.pop(rid, None)
                return {"kind": "no-app"}
            except asyncio.CancelledError:
                self._pending.pop(rid, None)
                raise
            if got is _GONE:
                if key is None and loop.time() < ends:
                    continue
                return {"kind": "no-app"}
            return got

    async def token(self, provider: str) -> tuple[str | None, str | None]:
        """(a token, None) or (None, kind) for a session of provider's, waiting
        up to NO_APP_WAIT for the line: what speech_to_text's sessions are
        given as their source."""
        got = await self.request("token", provider, wait=self.wait)
        token = got.get("token")
        if isinstance(token, str) and token:
            return token, None
        kind = got.get("kind")
        return None, kind if kind in ("refused", "no-credit", "unreachable", "no-app") else "failed"

    def answer(self, rec) -> bool:
        """The app's answer, {id, token} or {id, kind}, given to the request
        it is for. False for a body that is neither, or an id nothing waits for."""
        if not isinstance(rec, dict) or not isinstance(rec.get("id"), str) or not REQUEST_ID.fullmatch(rec["id"]):
            return False
        if set(rec) == {"id", "token"} and isinstance(rec["token"], str) and TOKEN_SHAPE.fullmatch(rec["token"]):
            said = {"token": rec["token"]}
        elif set(rec) == {"id", "kind"} and rec["kind"] in KINDS:
            said = {"kind": rec["kind"]}
        else:
            return False
        future = self._pending.pop(rec["id"], None)
        if future is None or future.done():
            return False
        future.set_result(said)
        return True


def held_report(rec) -> dict | None:
    """The providers the app says it holds a key for, as {name: "ok" or
    "refused"}, from the app's body {"keys": {name: state}}, or None when the
    body is anything else. Names are not checked here: the board keeps only
    those it has a provider for."""
    if not isinstance(rec, dict) or set(rec) != {"keys"} or not isinstance(rec["keys"], dict):
        return None
    held = rec["keys"]
    if len(held) > 16 or any(not isinstance(name, str) or not re.fullmatch(r"[a-z0-9-]{1,32}", name)
                             or state not in HELD_STATES for name, state in held.items()):
        return None
    return dict(held)
