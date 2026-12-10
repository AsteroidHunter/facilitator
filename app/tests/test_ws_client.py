"""The board's WebSocket client (ws_client.py), against a small wsproto server
on 127.0.0.1 in the same test, with no network beyond this Mac.

  handshake  the headers given reach the far end, on the path and query asked for
  messages   binary and text both ways, a message in pieces put back together
  ping       a ping from the far end is answered with its own payload
  close      the far end closing ends recv with its code; a cut connection ends
             it with 1006; close() sends a close and lets the socket go
  refused    a handshake answered with a status is Refused, with that status and
             what came with it
  failures   a closed port, a far end that never answers in time, and a header
             a request cannot carry, each with words that hold none of it
  dead line  a write the far end never takes fails after WRITE_WAIT as a
             timeout and lets the connection go (lost: write, 1006); a ping goes
             without waiting, its answer sets heard_at, and its bytes never count
             as moved; bytes the system says the far end has not acknowledged
             (macOS) have not moved, and once it has they have
  missing    with wsproto not installed the module imports, says it is not
             available, and a connection is Unavailable

    python3 -B -m unittest tests/test_ws_client.py -v
"""

import asyncio
import contextlib
import importlib.util
import socket
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))

import ws_client  # noqa: E402
from wsproto import ConnectionType, WSConnection  # noqa: E402
from wsproto.connection import ConnectionState  # noqa: E402
from wsproto.events import (AcceptConnection, BytesMessage, CloseConnection, Ping, Pong,  # noqa: E402
                            RejectConnection, RejectData, Request, TextMessage)


class Far:
    """The far end: a wsproto server on a free port, run by a script the test
    gives (an async function of this Far once the handshake is in)."""

    def __init__(self, script=None, accept=True, reject=None):
        self.script, self.accept, self.reject = script, accept, reject
        self.request = None
        self.got: list = []          # (kind, data) of everything it received after the handshake
        self.done = asyncio.Event()

    async def start(self):
        self.server = await asyncio.start_server(self.handle, "127.0.0.1", 0)
        self.port = self.server.sockets[0].getsockname()[1]
        return self

    async def stop(self):
        self.server.close()
        await self.server.wait_closed()

    async def handle(self, reader, writer):
        self.reader, self.writer = reader, writer
        self.ws = WSConnection(ConnectionType.SERVER)
        try:
            while self.request is None:
                data = await reader.read(65536)
                if not data:
                    return
                self.ws.receive_data(data)
                for event in self.ws.events():
                    if isinstance(event, Request):
                        self.request = event
            if self.reject is not None:
                status, body = self.reject
                writer.write(self.ws.send(RejectConnection(status_code=status, has_body=True, headers=[
                    (b"content-length", str(len(body)).encode())])))
                writer.write(self.ws.send(RejectData(data=body)))
                await writer.drain()
                return
            writer.write(self.ws.send(AcceptConnection()))
            await writer.drain()
            if self.script is not None:
                await self.script(self)
        except (ConnectionError, asyncio.CancelledError):
            pass
        finally:
            self.done.set()
            writer.close()

    async def send(self, event):
        self.writer.write(self.ws.send(event))
        await self.writer.drain()

    async def receive(self, until):
        """Reads until until(self) holds or the client goes."""
        while not until(self):
            data = await self.reader.read(65536)
            if self.ws.state is ConnectionState.CLOSED:
                return
            self.ws.receive_data(data or None)
            for event in self.ws.events():
                if isinstance(event, (TextMessage, BytesMessage)):
                    self.got.append((type(event).__name__, event.data))
                elif isinstance(event, Pong):
                    self.got.append(("Pong", event.payload))
                elif isinstance(event, CloseConnection):
                    self.got.append(("Close", event.code))
                    if self.ws.state is ConnectionState.REMOTE_CLOSING:
                        self.writer.write(self.ws.send(event.response()))
                        await self.writer.drain()
            if not data:
                return


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 20))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Handshake(unittest.TestCase):
    def test_the_headers_given_reach_the_far_end_on_the_path_and_query_asked_for(self):
        async def go():
            far = await Far(script=lambda far: far.receive(lambda f: False)).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/stt/turns/websocket?model=ink-2&x=1",
                                                 [("X-API-Key", "fake-key-for-tests"), ("Cartesia-Version", "v")])
            self.assertTrue(connection.open)
            await connection.close()
            await far.done.wait()
            await far.stop()
            return far.request
        request = run(go())
        self.assertEqual(request.target, "/stt/turns/websocket?model=ink-2&x=1")
        headers = {k.decode().lower(): v.decode() for k, v in request.extra_headers}
        self.assertEqual(headers["x-api-key"], "fake-key-for-tests")
        self.assertEqual(headers["cartesia-version"], "v")
        self.assertTrue(request.host.startswith("127.0.0.1:"))


class Messages(unittest.TestCase):
    def test_binary_and_text_go_both_ways_and_pieces_are_put_back_together(self):
        async def script(far):
            await far.receive(lambda f: len(f.got) >= 2)
            await far.send(TextMessage(data='{"type": "turn.update", ', message_finished=False))
            await far.send(TextMessage(data='"transcript": "so the"}'))     # one message in two pieces
            await far.send(BytesMessage(data=b"\x00\x01\x02"))
            await far.receive(lambda f: False)

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            await connection.send_bytes(b"\x10\x20" * 1600)
            await connection.send_text('{"type": "close"}')
            first = await connection.recv()
            second = await connection.recv()
            await connection.close()
            await far.done.wait()
            await far.stop()
            return far.got, first, second
        got, first, second = run(go())
        self.assertEqual(got[:2], [("BytesMessage", b"\x10\x20" * 1600), ("TextMessage", '{"type": "close"}')])
        self.assertEqual(got[2], ("Close", 1000))
        self.assertEqual(first, '{"type": "turn.update", "transcript": "so the"}')
        self.assertEqual(second, b"\x00\x01\x02")

    def test_a_ping_is_answered_with_its_own_payload(self):
        async def script(far):
            await far.send(Ping(payload=b"are you there"))
            await far.receive(lambda f: any(kind == "Pong" for kind, _ in f.got))
            await far.send(TextMessage(data="after the ping"))
            await far.receive(lambda f: False)

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            said = await connection.recv()
            await connection.close()
            await far.done.wait()
            await far.stop()
            return far.got, said
        got, said = run(go())
        self.assertIn(("Pong", b"are you there"), got)
        self.assertEqual(said, "after the ping")

    def test_a_message_past_the_cap_ends_the_connection(self):
        async def script(far):
            await far.send(BytesMessage(data=b"x" * (ws_client.MESSAGE_MAX + 1)))
            await far.receive(lambda f: False)

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            said = await connection.recv()
            await connection.close()
            await far.stop()
            return said, connection.close_code
        self.assertEqual(run(go()), (None, 1009))


class Close(unittest.TestCase):
    def test_the_far_end_closing_ends_recv_with_its_code_and_is_answered(self):
        async def script(far):
            await far.send(TextMessage(data="last words"))
            await far.send(CloseConnection(code=1000))
            await far.receive(lambda f: far.ws.state is ConnectionState.CLOSED)

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            said = [await connection.recv(), await connection.recv(), await connection.recv()]
            await far.done.wait()
            state = far.ws.state
            await connection.close()
            await far.stop()
            return said, connection.close_code, connection.open, state
        said, code, still_open, far_state = run(go())
        self.assertEqual(said, ["last words", None, None])
        self.assertEqual(code, 1000)
        self.assertFalse(still_open)
        self.assertIs(far_state, ConnectionState.CLOSED)     # the close was answered

    def test_a_cut_connection_ends_recv_with_1006(self):
        async def script(far):
            far.writer.transport.abort()

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            said = await connection.recv()
            with self.assertRaises(ws_client.Failed):
                await connection.send_text("into nothing")
            await connection.close()
            await far.stop()
            return said, connection.close_code
        self.assertEqual(run(go()), (None, 1006))

    def test_close_sends_a_close_and_waits_for_the_far_ends(self):
        async def go():
            far = await Far(script=lambda far: far.receive(lambda f: far.ws.state is ConnectionState.CLOSED)).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            await connection.close()
            await connection.close()        # twice is harmless
            await far.done.wait()
            await far.stop()
            return far.got, connection.open
        got, still_open = run(go())
        self.assertEqual(got, [("Close", 1000)])
        self.assertFalse(still_open)


class Refused(unittest.TestCase):
    def test_a_handshake_answered_with_a_status_is_refused_with_its_body(self):
        body = b'{"error_code": null, "title": "Unauthorized", "message": "Invalid API key."}'

        async def go():
            far = await Far(reject=(401, body)).start()
            try:
                await ws_client.connect(f"ws://127.0.0.1:{far.port}/", [("X-API-Key", "wrong-fake-key")])
            finally:
                await far.stop()
        with self.assertRaises(ws_client.Refused) as refused:
            run(go())
        self.assertEqual(refused.exception.status, 401)
        self.assertEqual(refused.exception.body, body)
        self.assertNotIn("wrong-fake-key", str(refused.exception))


class Failures(unittest.TestCase):
    def test_a_closed_port_is_a_connect_failure(self):
        port = free_port()
        with self.assertRaises(ws_client.Failed) as failed:
            run(ws_client.connect(f"ws://127.0.0.1:{port}/", [("X-API-Key", "fake-key-for-tests")]))
        self.assertEqual(failed.exception.reason, "connect")
        self.assertNotIn("fake-key-for-tests", str(failed.exception))

    def test_a_far_end_that_never_answers_is_a_timeout(self):
        held = []

        async def quiet(reader, writer):
            held.append(writer)         # kept, so the connection stays open and says nothing
            await asyncio.sleep(30)

        async def go():
            silent = await asyncio.start_server(quiet, "127.0.0.1", 0)
            port = silent.sockets[0].getsockname()[1]
            try:
                await ws_client.connect(f"ws://127.0.0.1:{port}/", [("X-API-Key", "fake-key-for-tests")], timeout=0.5)
            finally:
                for writer in held:
                    writer.transport.abort()
                silent.close()
                with contextlib.suppress(Exception):
                    await asyncio.wait_for(silent.wait_closed(), 1)
        with self.assertRaises(ws_client.Failed) as failed:
            run(go())
        self.assertEqual(failed.exception.reason, "timeout")

    def test_a_header_a_request_cannot_carry_is_refused_without_quoting_it(self):
        for value in ("fake\r\nX-Other: 1", "fake\nkey", "fake\x00key", "fakeékey"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError) as refused:
                    run(ws_client.connect(f"ws://127.0.0.1:{free_port()}/", [("X-API-Key", value)]))
                self.assertNotIn("fake", str(refused.exception))

    def test_an_address_that_is_not_a_websocket_one_is_refused(self):
        for url in ("http://127.0.0.1/", "ws:///nohost", "file:///etc/hosts"):
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    run(ws_client.connect(url))


class DeadLine(unittest.TestCase):
    def test_a_write_the_far_end_never_takes_fails_after_the_write_wait_and_lets_the_connection_go(self):
        gate = asyncio.Event()

        async def script(far):
            await gate.wait()           # reads nothing: the buffers fill and the writes wait

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            began = time.monotonic()
            with mock.patch.object(ws_client, "WRITE_WAIT", 0.3):
                with self.assertRaises(ws_client.Failed) as failed:
                    for _ in range(1000):
                        await connection.send_bytes(b"x" * 65536)
            took = time.monotonic() - began
            gate.set()
            await far.stop()
            return failed.exception.reason, connection.lost, connection.close_code, connection.open, took
        reason, lost, code, still_open, took = run(go())
        self.assertEqual((reason, lost, code, still_open), ("timeout", "write", 1006, False))
        self.assertLess(took, 3)

    def test_a_ping_goes_without_waiting_and_its_answer_is_heard_and_its_bytes_never_count_as_moved(self):
        async def script(far):
            while True:
                data = await far.reader.read(65536)
                if not data:
                    return
                far.ws.receive_data(data)
                for event in far.ws.events():
                    if isinstance(event, Ping):
                        far.got.append(("Ping", event.payload))
                        await far.send(event.response())
                    elif isinstance(event, CloseConnection):
                        return

        async def go():
            far = await Far(script=script).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            reading = asyncio.ensure_future(connection.recv())
            heard, moved = connection.heard_at, connection.moved_at
            await asyncio.sleep(0.05)
            connection.ping()
            for _ in range(100):
                await asyncio.sleep(0.01)
                if connection.heard_at > heard:
                    break
            connection.look()
            answered, still = connection.heard_at > heard, connection.moved_at == moved
            await connection.send_text("a message")
            await asyncio.sleep(0.05)
            connection.look()
            after = connection.moved_at > moved
            reading.cancel()
            connection.abort()
            await far.stop()
            return far.got, answered, still, after
        got, answered, still, after = run(go())
        self.assertEqual(got, [("Ping", b"1")])
        self.assertTrue(answered, "the far end's answer did not set heard_at")
        self.assertTrue(still, "a ping's bytes counted as moved")
        self.assertTrue(after, "a message the far end took did not count as moved")

    def test_bytes_the_far_end_has_not_acknowledged_have_not_moved(self):
        held = {"bytes": 0}

        async def go():
            far = await Far(script=lambda far: far.receive(lambda f: False)).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            moved = connection.moved_at
            with mock.patch.object(ws_client, "_unacked", lambda sock: held["bytes"]):
                await connection.send_text("a" * 100)
                held["bytes"] = connection._written         # the system still holds all of it
                await asyncio.sleep(0.02)
                connection.look()
                untaken = connection.moved_at == moved
                held["bytes"] = 0                           # and now the far end has acknowledged it
                connection.look()
                taken = connection.moved_at > moved
            connection.abort()
            await far.stop()
            return untaken, taken
        self.assertEqual(run(go()), (True, True))

    def test_waiting_is_what_the_far_end_has_not_acknowledged_plus_the_transport_buffer(self):
        held = {"bytes": 0}

        async def go():
            far = await Far(script=lambda far: far.receive(lambda f: False)).start()
            connection = await ws_client.connect(f"ws://127.0.0.1:{far.port}/")
            with mock.patch.object(ws_client, "_unacked", lambda sock: held["bytes"]):
                idle = connection.waiting()
                held["bytes"] = 12345
                unacked = connection.waiting()
                with mock.patch.object(connection._writer.transport, "get_write_buffer_size", lambda: 100):
                    both = connection.waiting()
            connection.abort()
            await far.stop()
            return idle, unacked, both
        self.assertEqual(run(go()), (0, 12345, 12445))

    @unittest.skipUnless(sys.platform == "darwin", "the system's count of bytes not acknowledged is macOS's")
    def test_the_system_says_how_much_a_socket_holds_that_the_far_end_has_not_acknowledged(self):
        with socket.socket() as server:
            server.bind(("127.0.0.1", 0))
            server.listen(1)
            with socket.create_connection(server.getsockname()) as near:
                far, _ = server.accept()
                with far:
                    self.assertEqual(ws_client._unacked(near), 0)
                    near.setblocking(False)
                    with contextlib.suppress(BlockingIOError):
                        for _ in range(10000):
                            near.send(b"x" * 65536)      # the far end reads nothing
                    self.assertGreater(ws_client._unacked(near), 0)
        self.assertEqual(ws_client._unacked(None), 0)


class Missing(unittest.TestCase):
    def test_with_wsproto_missing_the_module_imports_and_says_it_is_not_available(self):
        blocked = {name: None for name in ("wsproto", "wsproto.events", "wsproto.connection")}
        with mock.patch.dict(sys.modules, blocked):
            spec = importlib.util.spec_from_file_location("ws_client_without_wsproto", APP / "ws_client.py")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            self.assertFalse(module.available())
            with self.assertRaises(module.Unavailable):
                run(module.connect("ws://127.0.0.1:9/"))
        self.assertTrue(ws_client.available())


if __name__ == "__main__":
    unittest.main()
