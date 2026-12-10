"""A stand-in for Cartesia on 127.0.0.1, for the speech to text tests. The
board is pointed at it with FACILITATOR_SPEECH_CARTESIA_URL; the real Cartesia
is never asked anything and no real key is ever used. It serves the two things
the app (fake_minter.py here, the Facilitator app in life) and the board ask of
Cartesia (speech_to_text.Cartesia):

  POST /access-token      the token call. 200 with a token it remembers, made
                          for the life the body asks (expires_in), when the key
                          (Authorization: Bearer) is the one it takes, and
                          otherwise 401 with Cartesia's JSON error. check_answer,
                          when set, is (status, error_code) answered to every call.
  /stt/turns/websocket    the turn endpoint, written with wsproto. It takes
                          the socket only with a token it made and has not
                          expired, as access_token in the query, and refuses a
                          key header of any kind (400); a token it does not know
                          is refused at the handshake with a 401 as Cartesia's
                          HTTP errors are. It checks the rest of the query
                          (model, which must be one of MODELS, Cartesia's own
                          list, encoding, sample rate, version and turn end, and
                          language_hint, which may be left out), then answers the
                          audio it is sent from a script. A language_hint is taken
                          as Cartesia takes it: on ink-preview only, one per
                          language, up to HINT_MOST, each a base code from
                          HINT_LANGUAGES; any other (ink-2, which "doesn't take
                          hints", an unlisted code, a seventh hint) is answered
                          with an error event and the socket closed.

What it does on the socket, each set by a test before it connects:

  script        [(bytes, event)]: each event is sent once that many bytes of
                audio have come in all, in order
  on_close      [event]: sent after {"type": "close"}, before it closes the socket
  close_delay   seconds it waits after {"type": "close"} before those
  accept_delay  seconds it waits before it answers the handshake
  drop_after    bytes of audio after which the connection is cut, with no close
  error_after   (bytes, event): an error event sent once that many bytes have
                come, then the socket closed, as Cartesia ends a session on an error
  down(), up()  stop listening (the board's connection is refused) and listen
                again on the same port
  hear          hears words in the audio itself (heard_words.py) in place of
                the script: a turn.update for each word heard (the phrase so
                far), a turn.end when the query's turn_end_timeout_ms of silence
                ends the phrase, and on {"type": "close"} the phrase being heard
                as a turn.end; on ink-preview each word with its start and end in
                seconds from the start of the audio on that socket, as Cartesia
                gives them there, and on ink-2 no words, as there
  on_text       called with (the socket's record, the message, parsed) for each
                text message, before it is answered (a test that cuts the line
                there)

What it saw is in checks (one dict per token call: key_ok, version, asked) and
sessions (one dict per socket: token_ok, key_header, query without the token,
audio as received, closed_by_client, close_command, texts, hint_refused, and with hear
the turn.ends it sent, as lists of word numbers); minted is every token
it made, {token: {made, life}}, and expire_tokens() ends them all at once.

    fake = FakeCartesia("test-key-...")
    fake.start()            # fake.url is http://127.0.0.1:<port>
    ...
    fake.stop()
"""

from __future__ import annotations

import asyncio
import json
import secrets
import socket
import threading
import time
import uuid
from urllib.parse import parse_qs, urlsplit

import heard_words
from wsproto import ConnectionType, WSConnection
from wsproto.connection import ConnectionState
from wsproto.events import (AcceptConnection, BytesMessage, CloseConnection, Ping, RejectConnection,
                            RejectData, Request, TextMessage)

VERSION = "2026-08-14"
# the models Cartesia's documentation lists for the turn endpoint
# (https://docs.cartesia.ai/api-reference/stt/turns/websocket.md: "ink-2 or ink-preview"), written
# out here and not read from the board, so a model the board sends that Cartesia does not list is
# refused
MODELS = ("ink-2", "ink-preview")
QUERY = {"model": ["ink-2"], "encoding": ["pcm_s16le"], "sample_rate": ["16000"],
         "cartesia_version": [VERSION], "turn_end_timeout_ms": ["2000"]}
# the language hints the turn endpoint takes on ink-preview (https://docs.cartesia.ai/use-the-api/stt/languages.md):
# the 44 base codes of its table, written out here and not read from the board, one language_hint each, at most 6
HINT_QUERY = "language_hint"
HINT_MODELS = ("ink-preview",)
HINT_MOST = 6
HINT_LANGUAGES = frozenset((
    "ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fi", "fr", "gu", "he", "hi", "hu", "id", "it", "ja", "ka",
    "kn", "ko", "ml", "mr", "ms", "nl", "no", "or", "pa", "pl", "pt", "ro", "ru", "sk", "sv", "ta", "te", "th", "tl",
    "tr", "uk", "ur", "vi", "yue", "zh"))
TOKEN_QUERY = "access_token"
UNAUTHORIZED = {"error_code": None, "title": "Unauthorized", "message": "Invalid API key.",
                "request_id": "00000000-0000-0000-0000-000000000000"}


class FakeCartesia:
    def __init__(self, key: str) -> None:
        self.key = key
        self.port = 0
        self.loop: asyncio.AbstractEventLoop | None = None
        self.thread: threading.Thread | None = None
        self.server: asyncio.AbstractServer | None = None
        self.checks: list[dict] = []
        self.sessions: list[dict] = []
        self.minted: dict[str, dict] = {}
        self.reset()

    def reset(self) -> None:
        self.check_answer: tuple[int, str | None] | None = None
        self.script: list = []
        self.on_close: list = []
        self.close_delay = 0.0
        self.accept_delay = 0.0
        self.drop_after: int | None = None
        self.error_after: tuple[int, dict] | None = None
        self.hear = False
        self.on_text = None
        self.checks.clear()
        self.sessions.clear()
        self.minted.clear()
        self.elsewhere: list[str] = []

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def expire_tokens(self) -> None:
        """Every token made so far is past its life."""
        for made in self.minted.values():
            made["life"] = -1

    def _alive(self, token: str | None) -> bool:
        made = self.minted.get(token or "")
        return made is not None and time.monotonic() - made["made"] <= made["life"]

    # -- running -------------------------------------------------------------

    def start(self) -> None:
        ready = threading.Event()

        def run():
            loop = self.loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            loop.run_until_complete(self._listen())
            ready.set()
            loop.run_forever()
            loop.close()
        self.thread = threading.Thread(target=run, name="fake-cartesia", daemon=True)
        self.thread.start()
        ready.wait(10)

    def stop(self) -> None:
        if self.loop is None:
            return
        asyncio.run_coroutine_threadsafe(self._unlisten(), self.loop).result(10)
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(10)
        self.loop = None

    def down(self) -> None:
        asyncio.run_coroutine_threadsafe(self._unlisten(), self.loop).result(10)

    def up(self) -> None:
        asyncio.run_coroutine_threadsafe(self._listen(), self.loop).result(10)

    async def _listen(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", self.port))
        self.port = sock.getsockname()[1]
        self.server = await asyncio.start_server(self._handle, sock=sock)

    async def _unlisten(self) -> None:
        if self.server is not None:
            self.server.close()
            await self.server.wait_closed()
            self.server = None

    # -- one connection --------------------------------------------------------

    async def _handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            head = await reader.readuntil(b"\r\n\r\n")
            line = head.split(b"\r\n", 1)[0].decode("latin-1").split()
            method, target = line[0], line[1]
            path = urlsplit(target).path
            if method == "POST" and path == "/access-token":
                await self._check(head, reader, writer)
            elif path == "/stt/turns/websocket":
                await self._socket(head, target, reader, writer)
            else:
                self.elsewhere.append(path)
                writer.write(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
                await writer.drain()
        except Exception:
            pass        # a connection the board let go of mid-answer, or one this stand-in cut
        finally:
            writer.close()

    async def _check(self, head: bytes, reader, writer) -> None:
        headers = {}
        for raw in head.split(b"\r\n")[1:]:
            name, _, value = raw.decode("latin-1").partition(":")
            if name:
                headers[name.strip().lower()] = value.strip()
        body = await reader.readexactly(int(headers.get("content-length", "0")))
        try:
            asked = json.loads(body)
        except ValueError:
            asked = None
        right = headers.get("authorization") == "Bearer " + self.key
        self.checks.append({"key_ok": right, "version": headers.get("cartesia-version"), "asked": asked})
        if self.check_answer is not None:
            status, code = self.check_answer
            answer = {**UNAUTHORIZED, "error_code": code, "title": "Error", "message": "Refused."}
        elif right:
            token = "fake-cartesia-token-" + secrets.token_hex(12)
            life = asked.get("expires_in") if isinstance(asked, dict) else None
            self.minted[token] = {"made": time.monotonic(), "life": life if isinstance(life, (int, float)) else 60}
            status, answer = 200, {"token": token}
        else:
            status, answer = 401, UNAUTHORIZED
        payload = json.dumps(answer).encode()
        moved = "location: /elsewhere\r\n" if 300 <= status < 400 else ""
        writer.write(f"HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {len(payload)}"
                     f"\r\n{moved}connection: close\r\n\r\n".encode() + payload)
        await writer.drain()

    @staticmethod
    def _turn(record: dict, phrase: dict, timed: bool) -> dict:
        """A turn event for a phrase heard (hear): turn.update with the phrase so
        far, turn.end once it has ended, with its words timed in seconds on
        ink-preview."""
        if phrase["end"]:
            record["finals"].append([number for number, _, _ in phrase["words"]])
        turn = {"type": "turn.end" if phrase["end"] else "turn.update",
                "transcript": heard_words.text_of(phrase["words"])}
        if timed:
            turn["words"] = [{"word": "w%d" % number, "start": start / 1000, "end": stop / 1000}
                             for number, start, stop in phrase["words"]]
        return turn

    async def _socket(self, head: bytes, target: str, reader, writer) -> None:
        ws = WSConnection(ConnectionType.SERVER)
        ws.receive_data(head)
        request = next(e for e in ws.events() if isinstance(e, Request))
        headers = {name.decode("latin-1").lower(): value.decode("latin-1") for name, value in request.extra_headers}
        query = parse_qs(urlsplit(target).query)
        token = query.pop(TOKEN_QUERY, [None])[0]
        record = {"token_ok": self._alive(token), "key_header": "x-api-key" in headers or "authorization" in headers,
                  "query": query, "audio": bytearray(), "closed_by_client": False, "close_command": False,
                  "texts": [], "ended": False, "hint_refused": False, "finals": []}
        self.sessions.append(record)
        if self.accept_delay:
            await asyncio.sleep(self.accept_delay)
        asked = record["query"].get("model", [""])[0]
        hints = record["query"].get(HINT_QUERY, [])
        rest = {name: value for name, value in record["query"].items() if name != HINT_QUERY}
        if (not record["token_ok"] or record["key_header"] or asked not in MODELS
                or rest != {**QUERY, "model": [asked]}):
            status = 401 if not record["token_ok"] else 400
            payload = json.dumps(UNAUTHORIZED if status == 401 else
                                 {**UNAUTHORIZED, "title": "Bad request", "message": "Bad query."}).encode()
            writer.write(ws.send(RejectConnection(status_code=status, has_body=True, headers=[
                (b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())])))
            writer.write(ws.send(RejectData(data=payload)))
            await writer.drain()
            record["ended"] = True
            return
        writer.write(ws.send(AcceptConnection()))
        request_id = str(uuid.uuid4())
        writer.write(ws.send(TextMessage(data=json.dumps({"type": "connected", "request_id": request_id}))))
        await writer.drain()
        if hints and (asked not in HINT_MODELS or len(hints) > HINT_MOST
                      or any(hint not in HINT_LANGUAGES for hint in hints)):
            # as Cartesia answers a hint it does not take: an error event, then the connection closes
            record["hint_refused"] = True
            writer.write(ws.send(TextMessage(data=json.dumps(
                {"type": "error", "done": True, "request_id": request_id, "status_code": 400, "error_code": None,
                 "title": "Bad request", "message": "Unsupported language hint."}))))
            writer.write(ws.send(CloseConnection(code=1000)))
            await writer.drain()
            record["ended"] = True
            return
        script = list(self.script)
        error_after = self.error_after
        drop_after = self.drop_after
        ear = heard_words.Ear(int(record["query"].get("turn_end_timeout_ms", ["2000"])[0])) if self.hear else None
        timed = asked == "ink-preview"
        try:
            while ws.state is not ConnectionState.CLOSED:
                data = await reader.read(65536)
                ws.receive_data(data or None)
                out = b""
                for event in ws.events():
                    if isinstance(event, BytesMessage):
                        record["audio"] += event.data
                        heard = len(record["audio"])
                        if drop_after is not None and heard >= drop_after:
                            writer.transport.abort()
                            record["ended"] = True
                            return
                        if error_after is not None and heard >= error_after[0]:
                            out += ws.send(TextMessage(data=json.dumps(
                                {"type": "error", "done": True, "request_id": request_id, **error_after[1]})))
                            out += ws.send(CloseConnection(code=1000))
                            writer.write(out)
                            await writer.drain()
                            record["ended"] = True
                            return
                        if ear is not None:
                            for phrase in ear.feed(event.data):
                                out += ws.send(TextMessage(data=json.dumps(
                                    {**self._turn(record, phrase, timed), "request_id": request_id})))
                        while script and heard >= script[0][0]:
                            out += ws.send(TextMessage(data=json.dumps({**script.pop(0)[1], "request_id": request_id})))
                    elif isinstance(event, TextMessage):
                        record["texts"].append(event.data)
                        if self.on_text is not None:
                            self.on_text(record, json.loads(event.data))
                        if ear is not None and json.loads(event.data).get("type") == "close":
                            phrase = ear.flush()
                            if phrase is not None:
                                out += ws.send(TextMessage(data=json.dumps(
                                    {**self._turn(record, phrase, timed), "request_id": request_id})))
                        if json.loads(event.data).get("type") == "close":
                            record["close_command"] = True
                            if out:
                                writer.write(out)
                                out = b""
                            if self.close_delay:
                                await asyncio.sleep(self.close_delay)
                            for left in script:
                                out += ws.send(TextMessage(data=json.dumps({**left[1], "request_id": request_id})))
                            script = []
                            for last in self.on_close:
                                out += ws.send(TextMessage(data=json.dumps({**last, "request_id": request_id})))
                            out += ws.send(CloseConnection(code=1000))
                    elif isinstance(event, Ping):
                        out += ws.send(event.response())
                    elif isinstance(event, CloseConnection):
                        if ws.state is ConnectionState.REMOTE_CLOSING:
                            record["closed_by_client"] = True
                            out += ws.send(event.response())
                if out:
                    writer.write(out)
                    await writer.drain()
                if not data:
                    break
        finally:
            record["ended"] = True
