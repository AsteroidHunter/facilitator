"""A stand-in for AssemblyAI on 127.0.0.1, for the speech to text tests. The
board is pointed at it with FACILITATOR_SPEECH_ASSEMBLYAI_URL; the real
AssemblyAI is never asked anything and no real key is ever used. It serves the
two things the app (fake_minter.py here, the Facilitator app in life) and the board
ask of AssemblyAI (speech_to_text.AssemblyAI), as AssemblyAI's documentation
describes them:

  POST /v1/token    the temporary streaming token. 200 with a token it
                    remembers, for the life the body asks (expires_in_seconds),
                    when the key (Authorization: the key itself, no Bearer) is
                    the one it takes, and otherwise 401. check_answer, when set,
                    is the status answered to every call.
  /v3/ws            the streaming socket, written with wsproto. It takes a token
                    it made and has not expired, as token in the query, and no
                    key header of any kind, and checks the rest of the query
                    (speech_model, which must be one of MODELS, AssemblyAI's own
                    list, encoding, sample_rate, and prompt, the contextual prompt,
                    which may be left out and, when sent, is one non-empty string of
                    at most PROMPT_MOST characters). A token it does not take is
                    accepted and then answered as AssemblyAI answers a key it
                    does not take: an Error message and a close with code 1008.
                    It sends Begin, checks every piece of audio is between 20
                    and 1000 ms (an Error and a close with 3007 otherwise, as
                    AssemblyAI does), and answers from a script.

What it does on the socket, each set by a test before it connects:

  script          [(bytes, event)]: each event is sent once that many bytes
                  of audio have come in all, in order
  on_force        [event]: sent at once when {"type": "ForceEndpoint"} comes
  on_terminate    [event]: sent after {"type": "Terminate"}, before Termination
  terminate_delay seconds it waits after Terminate before those
  force_delay     seconds it waits after ForceEndpoint before its events
  accept_delay    seconds it waits before it answers the handshake
  refuse_status   an HTTP status the handshake is refused with
  drop_after      bytes of audio after which the connection is cut, no close
  error_after     (bytes, code, text): an Error message sent once that many
                  bytes have come, then the socket closed with that code
  down(), up()    stop listening (the board's connection is refused) and
                  listen again on the same port
  hear            hears words in the audio itself (heard_words.py) in place of
                  the script: a Turn for each word heard (the phrase so far), a
                  formatted final when a pause of pause_ms ends the phrase, and
                  on ForceEndpoint and Terminate the phrase being heard as a
                  final; each word with its start and end in ms from the start
                  of the audio on that socket, as AssemblyAI gives them
                  (hear_times False leaves the words out)
  behind_ms       with hear: how much of the newest audio the provider has not
                  heard yet (its model is behind the audio it was sent, so a
                  ForceEndpoint ends the phrase on the words it had heard, as
                  AssemblyAI's does): it hears that audio when Terminate comes, so
                  the words in it come as a second final, force_delay after the
                  first (0 leaves it hearing everything as it comes)
  on_text         called with (the socket's record, the message) for each text
                  message, before it is answered (a test that cuts the line
                  there)

What it saw is in checks (one dict per token call: key_ok, asked) and sessions
(one dict per socket: token_ok, key_header, query without the token, audio as
received, chunks (each piece's length in bytes), texts (the JSON messages sent
as text, parsed), closed_by_client, ended, and with hear the finals it sent, as lists of word
numbers); minted is every token it made,
{token: {made, life}}, and expire_tokens() ends them all at once.

    fake = FakeAssemblyAI("test-key-...")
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
from urllib.parse import parse_qs, urlsplit

import heard_words

from wsproto import ConnectionType, WSConnection
from wsproto.connection import ConnectionState
from wsproto.events import (AcceptConnection, BytesMessage, CloseConnection, Ping, RejectConnection,
                            RejectData, Request, TextMessage)

# the models AssemblyAI's documentation lists for the streaming socket
# (https://www.assemblyai.com/docs/streaming/select-the-speech-model.md), written out here and
# not read from the board, so a model the board sends that AssemblyAI does not list is refused
MODELS = ("assemblyai-stt-3-7-realtime-agent", "assemblyai-stt-3-7-realtime", "universal-3-6-pro")
QUERY = {"speech_model": ["universal-3-6-pro"], "encoding": ["pcm_s16le"], "sample_rate": ["16000"]}
# the contextual prompt (https://www.assemblyai.com/docs/streaming/prompting-and-keyterms.md): the one query
# value the socket takes beside QUERY's, optional, a string of at most 1750 characters
PROMPT_QUERY = "prompt"
PROMPT_MOST = 1750
TOKEN_QUERY = "token"
BYTES_PER_MS = 32           # 16 kHz, 16-bit, one channel
LEAST_MS, MOST_MS = 20, 1000


class FakeAssemblyAI:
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
        self.check_answer: int | None = None
        self.script: list = []
        self.on_force: list = []
        self.on_terminate: list = []
        self.terminate_delay = 0.0
        self.force_delay = 0.0
        self.accept_delay = 0.0
        self.refuse_status: int | None = None
        self.drop_after: int | None = None
        self.error_after: tuple[int, int, str] | None = None
        self.hear = False
        self.hear_times = True
        self.pause_ms = 600
        self.behind_ms = 0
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
        self.thread = threading.Thread(target=run, name="fake-assemblyai", daemon=True)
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
            if method == "POST" and path == "/v1/token":
                await self._check(head, reader, writer)
            elif path == "/v3/ws":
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
        right = headers.get("authorization") == self.key
        self.checks.append({"key_ok": right, "asked": asked})
        if self.check_answer is not None:
            status, answer = self.check_answer, {"detail": "Refused."}
        elif right:
            token = "fake-assemblyai-token-" + secrets.token_hex(12)
            life = asked.get("expires_in_seconds") if isinstance(asked, dict) else None
            life = life if isinstance(life, (int, float)) else 60
            self.minted[token] = {"made": time.monotonic(), "life": life}
            status, answer = 200, {"token": token, "expires_in_seconds": life}
        else:
            status, answer = 401, {"detail": "Invalid API key."}
        payload = json.dumps(answer).encode()
        moved = "location: /elsewhere\r\n" if 300 <= status < 400 else ""
        writer.write(f"HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {len(payload)}"
                     f"\r\n{moved}connection: close\r\n\r\n".encode() + payload)
        await writer.drain()

    @staticmethod
    def _query_ok(query: dict, asked: str) -> bool:
        """Whether the query is QUERY on the model asked for, with at most one prompt of the length AssemblyAI
        takes beside it (a prompt left blank is dropped by the parse, so none is the same as no prompt)."""
        rest = {name: value for name, value in query.items() if name != PROMPT_QUERY}
        prompts = query.get(PROMPT_QUERY, [])
        return (rest == {**QUERY, "speech_model": [asked]} and len(prompts) <= 1
                and all(0 < len(prompt) <= PROMPT_MOST for prompt in prompts))

    def _turn(self, record: dict, phrase: dict) -> dict:
        """A Turn for a phrase heard (hear): the phrase so far, or once it has
        ended a formatted final, its words timed in ms on this socket."""
        end = phrase["end"]
        if end:
            record["finals"].append([number for number, _, _ in phrase["words"]])
        turn = {"type": "Turn", "turn_order": phrase["order"], "end_of_turn": end, "turn_is_formatted": end,
                "end_of_turn_confidence": 0.9 if end else 0.1, "transcript": heard_words.text_of(phrase["words"])}
        turn["words"] = [{"text": "w%d" % number, "start": start, "end": stop, "confidence": 0.99,
                          "word_is_final": True} for number, start, stop in phrase["words"]] if self.hear_times else []
        return turn

    @staticmethod
    def _error(code: int, text: str) -> bytes:
        return json.dumps({"type": "Error", "error_code": code, "error": text}).encode()

    async def _socket(self, head: bytes, target: str, reader, writer) -> None:
        ws = WSConnection(ConnectionType.SERVER)
        ws.receive_data(head)
        request = next(e for e in ws.events() if isinstance(e, Request))
        headers = {name.decode("latin-1").lower(): value.decode("latin-1") for name, value in request.extra_headers}
        query = parse_qs(urlsplit(target).query)
        token = query.pop(TOKEN_QUERY, [None])[0]
        record = {"token_ok": self._alive(token), "key_header": "authorization" in headers or "x-api-key" in headers,
                  "query": query, "headers": sorted(headers), "audio": bytearray(), "chunks": [], "texts": [],
                  "closed_by_client": False, "ended": False, "finals": []}
        self.sessions.append(record)
        if self.accept_delay:
            await asyncio.sleep(self.accept_delay)
        if self.refuse_status is not None:
            payload = json.dumps({"detail": "Refused."}).encode()
            writer.write(ws.send(RejectConnection(status_code=self.refuse_status, has_body=True, headers=[
                (b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())])))
            writer.write(ws.send(RejectData(data=payload)))
            await writer.drain()
            record["ended"] = True
            return
        writer.write(ws.send(AcceptConnection()))
        asked = record["query"].get("speech_model", [""])[0]
        writer.write(ws.send(TextMessage(data=json.dumps(
            {"type": "Begin", "id": "00000000-0000-0000-0000-000000000000", "expires_at": 0,
             "configuration": {"model": asked}}))))
        await writer.drain()
        if (not record["token_ok"] or record["key_header"] or asked not in MODELS
                or not self._query_ok(record["query"], asked)):
            # as AssemblyAI answers a token it does not take: accepted, then an Error and a close with 1008
            code, text = (1008, "Unauthorized Connection: Invalid API key") if not record["token_ok"] \
                else (3006, "Invalid Message: bad query")
            writer.write(ws.send(TextMessage(data=self._error(code, text).decode())))
            writer.write(ws.send(CloseConnection(code=code, reason="See Error message for details")))
            await writer.drain()
            record["ended"] = True
            return
        script = list(self.script)
        error_after = self.error_after
        drop_after = self.drop_after
        ear = heard_words.Ear(self.pause_ms) if self.hear else None
        behind = bytearray()    # the newest audio the ear has not heard yet (behind_ms)
        part = bytearray()      # a message whose frames are still arriving: it is one piece of audio, not several
        try:
            while ws.state is not ConnectionState.CLOSED:
                data = await reader.read(65536)
                ws.receive_data(data or None)
                out = b""
                for event in ws.events():
                    if isinstance(event, BytesMessage):
                        part += event.data
                        if not event.message_finished:
                            continue
                        piece = bytes(part)
                        part.clear()
                        record["audio"] += piece
                        record["chunks"].append(len(piece))
                        heard = len(record["audio"])
                        milliseconds = len(piece) / BYTES_PER_MS
                        if not LEAST_MS <= milliseconds <= MOST_MS:
                            out += ws.send(TextMessage(data=self._error(
                                3007, f"Input duration violation: {milliseconds:.0f} ms. "
                                      f"Expected between {LEAST_MS} and {MOST_MS} ms").decode()))
                            out += ws.send(CloseConnection(code=3007, reason="See Error message for details"))
                            writer.write(out)
                            await writer.drain()
                            return
                        if drop_after is not None and heard >= drop_after:
                            writer.transport.abort()
                            return
                        if error_after is not None and heard >= error_after[0]:
                            out += ws.send(TextMessage(data=self._error(error_after[1], error_after[2]).decode()))
                            out += ws.send(CloseConnection(code=error_after[1], reason="See Error message for details"))
                            writer.write(out)
                            await writer.drain()
                            return
                        if ear is not None:
                            behind += piece
                            cut = max(0, len(behind) - int(self.behind_ms * BYTES_PER_MS) // 2 * 2)
                            heard_now = bytes(behind[:cut])
                            del behind[:cut]
                            for phrase in ear.feed(heard_now):
                                out += ws.send(TextMessage(data=json.dumps(self._turn(record, phrase))))
                        while script and heard >= script[0][0]:
                            out += ws.send(TextMessage(data=json.dumps(script.pop(0)[1])))
                    elif isinstance(event, TextMessage):
                        said = json.loads(event.data)
                        record["texts"].append(said)
                        if self.on_text is not None:
                            self.on_text(record, said)
                        if ear is not None and said.get("type") in ("ForceEndpoint", "Terminate"):
                            if said.get("type") == "Terminate" and behind:
                                # the audio the model had not got to is heard now, before the end
                                for phrase in ear.feed(bytes(behind)):
                                    out += ws.send(TextMessage(data=json.dumps(self._turn(record, phrase))))
                                behind.clear()
                            phrase = ear.flush()
                            if phrase is not None:
                                out += ws.send(TextMessage(data=json.dumps(self._turn(record, phrase))))
                        if said.get("type") == "ForceEndpoint":
                            if out:
                                writer.write(out)
                                out = b""
                            if self.force_delay:
                                await asyncio.sleep(self.force_delay)
                            for last in self.on_force:
                                out += ws.send(TextMessage(data=json.dumps(last)))
                        elif said.get("type") == "Terminate":
                            if out:
                                writer.write(out)
                                out = b""
                            if self.terminate_delay:
                                await asyncio.sleep(self.terminate_delay)
                            for left in script:
                                out += ws.send(TextMessage(data=json.dumps(left[1])))
                            script = []
                            for last in self.on_terminate:
                                out += ws.send(TextMessage(data=json.dumps(last)))
                            out += ws.send(TextMessage(data=json.dumps(
                                {"type": "Termination", "audio_duration_seconds": 1, "session_duration_seconds": 1})))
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
