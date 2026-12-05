"""The board's WebSocket client, for its one use: the connection a speech to
text session holds to the provider (speech_to_text.py).

asyncio's streams carry the bytes and wsproto speaks the protocol: the opening
handshake with the headers the provider asks for, binary and text messages
both ways, the far end's pings answered, and the closing handshake. TLS uses
ssl.create_default_context(), as the board's Web Push requests do. wsproto
comes from the same project as h11, which the board already runs on, and is
pinned in requirements.txt.

wsproto is imported when a connection is made (and when available() is
asked), never when this module is, so a board whose .venv has not been synced
since it was added still starts, and says speech to text is off.

Nothing here writes a log line, and no exception raised here carries a header
or anything a message held: every error has fixed words and drops the
library's own exception, whose words can quote a header. A key sent in a header
cannot reach a log through one.
"""

from __future__ import annotations

import asyncio
import collections
import contextlib
import ssl
from urllib.parse import urlsplit

READ_SIZE = 65536            # bytes asked of the socket at a time
MESSAGE_MAX = 1024 * 1024    # bytes in one message from the far end; past it the connection is dropped
REFUSAL_BODY_MAX = 4096      # bytes kept of what came with a refused handshake
CLOSE_WAIT = 2.0             # seconds close() waits for the far end's own close
# what a header may be made of: a name of token characters, a value of visible
# ASCII and spaces. A key with a line break in it would otherwise be a second
# header, and the library refusing it would quote it in its error
TOKEN_CHARS = frozenset("!#$%&'*+-.^_`|~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
VALUE_CHARS = frozenset(chr(c) for c in range(0x20, 0x7f))

_available: bool | None = None


def available() -> bool:
    """Whether wsproto imports here. Asked once; the answer stands for the
    run, as the installed libraries do."""
    global _available
    if _available is None:
        try:
            import wsproto  # noqa: F401
            import wsproto.events  # noqa: F401
        except ImportError:
            _available = False
        else:
            _available = True
    return _available


class WebSocketError(Exception):
    """A connection that could not be made, or that went wrong. The words are
    fixed; nothing the far end or the caller sent is in them."""


class Unavailable(WebSocketError):
    """wsproto is not installed."""


class Refused(WebSocketError):
    """The far end answered the opening handshake with an HTTP status rather
    than accepting it: status is that status, body the first REFUSAL_BODY_MAX
    bytes of what came with it."""

    def __init__(self, status: int, body: bytes = b"") -> None:
        super().__init__(f"the handshake was refused with status {status}")
        self.status, self.body = status, body


class Failed(WebSocketError):
    """No connection, or one that broke. reason is one of connect (the far
    end could not be reached), tls, timeout (the handshake did not finish in
    time), protocol (the far end did not follow it) or closed (the connection
    had already ended)."""

    def __init__(self, reason: str) -> None:
        super().__init__(f"the connection failed: {reason}")
        self.reason = reason


def _headers(headers) -> list[tuple[bytes, bytes]]:
    out = []
    for name, value in headers:
        if not name or set(name) - TOKEN_CHARS or set(value) - VALUE_CHARS:
            raise ValueError("a header name or value holds characters a header cannot carry")
        out.append((name.encode("ascii"), value.encode("ascii")))
    return out


async def connect(url: str, headers=(), timeout: float = 10.0) -> Connection:
    """A WebSocket to url (ws:// or wss://), opened with the extra headers
    given as (name, value) text pairs, once the far end has accepted it.
    Raises Refused when the far end answers with an HTTP status instead,
    Failed when it cannot be reached, the handshake does not finish within
    timeout seconds or does not follow the protocol, Unavailable when wsproto
    is not installed, and ValueError for an address or a header it cannot
    send."""
    if not available():
        raise Unavailable("wsproto is not installed")
    from wsproto import ConnectionType, WSConnection
    from wsproto.events import AcceptConnection, RejectConnection, RejectData, Request

    parts = urlsplit(url)
    if parts.scheme not in ("ws", "wss") or not parts.hostname:
        raise ValueError("not a WebSocket address")
    secure = parts.scheme == "wss"
    try:
        port = parts.port or (443 if secure else 80)
    except ValueError:
        raise ValueError("not a WebSocket address") from None
    host = parts.hostname if parts.port is None else f"{parts.hostname}:{parts.port}"
    target = (parts.path or "/") + ("?" + parts.query if parts.query else "")
    extra = _headers(headers)
    writer = None
    try:
        async with asyncio.timeout(timeout):
            reader, writer = await asyncio.open_connection(
                parts.hostname, port, ssl=ssl.create_default_context() if secure else None,
                server_hostname=parts.hostname if secure else None)
            ws = WSConnection(ConnectionType.CLIENT)
            writer.write(ws.send(Request(host=host, target=target, extra_headers=extra)))
            await writer.drain()
            status, body = None, b""
            while True:
                data = await reader.read(READ_SIZE)
                ws.receive_data(data or None)
                for event in ws.events():
                    if isinstance(event, AcceptConnection):
                        connection = Connection(reader, writer, ws)
                        writer = None
                        await connection._take()
                        return connection
                    if isinstance(event, RejectConnection):
                        status = event.status_code
                        if not event.has_body:
                            raise Refused(status)
                    elif isinstance(event, RejectData):
                        body = (body + event.data)[:REFUSAL_BODY_MAX]
                        if event.body_finished:
                            raise Refused(status or 0, body)
                if not data:
                    if status is not None:
                        raise Refused(status, body)
                    raise Failed("closed")
    except (Refused, Failed):
        raise
    except TimeoutError:
        raise Failed("timeout") from None
    except ssl.SSLError:
        raise Failed("tls") from None
    except OSError:
        raise Failed("connect") from None
    except Exception:
        # the library's protocol errors, whose words may quote what was sent
        raise Failed("protocol") from None
    finally:
        if writer is not None:
            writer.transport.abort()


class Connection:
    """An open WebSocket. One task reads it (recv) while others send on it;
    close() may come from any of them, and from the reader's own side too."""

    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, ws) -> None:
        self._reader, self._writer, self._ws = reader, writer, ws
        self._ready: collections.deque = collections.deque()   # whole messages not yet handed out
        self._parts: list = []      # the pieces of a message still arriving
        self._size = 0
        self._reading = False
        self._ended = asyncio.Event()   # the far end closed, or the connection broke
        self._shut = False
        #: how the connection ended: the far end's close code, 1006 for one
        #: that simply stopped, 1009 for a message past MESSAGE_MAX; None while open
        self.close_code: int | None = None

    @property
    def open(self) -> bool:
        from wsproto.connection import ConnectionState
        return not self._ended.is_set() and self._ws.state is ConnectionState.OPEN

    async def send_bytes(self, data: bytes) -> None:
        from wsproto.events import BytesMessage
        await self._send(BytesMessage(data=bytes(data)))

    async def send_text(self, text: str) -> None:
        from wsproto.events import TextMessage
        await self._send(TextMessage(data=text))

    async def _send(self, event) -> None:
        if not self.open:
            raise Failed("closed")
        try:
            data = self._ws.send(event)
        except Exception:
            raise Failed("protocol") from None
        await self._write(data)

    async def _write(self, data: bytes) -> None:
        if self._shut:
            raise Failed("closed")
        try:
            self._writer.write(data)
            await self._writer.drain()
        except (OSError, RuntimeError):
            raise Failed("closed") from None

    async def recv(self) -> str | bytes | None:
        """The next message from the far end, text as str and binary as
        bytes, or None once the connection has ended (close_code says how).
        Pings are answered here, so the far end's keepalive needs nobody
        else."""
        while True:
            if self._ready:
                return self._ready.popleft()
            if self._ended.is_set():
                return None
            self._reading = True
            try:
                data = await self._reader.read(READ_SIZE)
            except (OSError, RuntimeError):
                data = b""
            finally:
                self._reading = False
            if self._ended.is_set():
                continue
            try:
                self._ws.receive_data(data or None)
            except Exception:
                self._end(1002)
                continue
            await self._take()

    async def _take(self) -> None:
        """Every event wsproto has made of what was read: messages kept for
        recv, pings answered, the far end's close answered and the end
        marked."""
        from wsproto.connection import ConnectionState
        from wsproto.events import BytesMessage, CloseConnection, Ping, TextMessage
        out = b""
        try:
            for event in self._ws.events():
                if isinstance(event, (TextMessage, BytesMessage)):
                    self._parts.append(event.data)
                    self._size += len(event.data)
                    if self._size > MESSAGE_MAX:
                        self._end(1009)
                        break
                    if event.message_finished:
                        joined = "".join(self._parts) if isinstance(event, TextMessage) else b"".join(self._parts)
                        self._ready.append(joined)
                        self._parts, self._size = [], 0
                elif isinstance(event, Ping):
                    out += self._ws.send(event.response())
                elif isinstance(event, CloseConnection):
                    if self._ws.state is ConnectionState.REMOTE_CLOSING:
                        out += self._ws.send(event.response())
                    self._end(event.code)
        except Exception:
            self._end(1002)
        if out and not self._shut:
            with contextlib.suppress(Failed):
                await self._write(out)
        if self._ended.is_set():
            self._close_socket()

    def _end(self, code: int) -> None:
        if not self._ended.is_set():
            self.close_code = code
            self._ended.set()

    def _close_socket(self) -> None:
        if self._shut:
            return
        self._shut = True
        if self.close_code in (1002, 1009):
            self._writer.transport.abort()
        else:
            self._writer.close()

    async def close(self, code: int = 1000, wait: float = CLOSE_WAIT) -> None:
        """Ends the connection: a close sent unless the far end has closed
        already, its own close waited for up to wait seconds (by the reader,
        when one is reading, or here), then the socket let go. Messages read
        while waiting are dropped. Safe to call more than once."""
        from wsproto.events import CloseConnection
        if self.open:
            try:
                data = self._ws.send(CloseConnection(code=code))
            except Exception:
                data = b""
            if data:
                with contextlib.suppress(Failed):
                    await self._write(data)
            if wait > 0:
                with contextlib.suppress(TimeoutError):
                    async with asyncio.timeout(wait):
                        if self._reading:
                            await self._ended.wait()
                        else:
                            while await self.recv() is not None:
                                pass
        self._end(code)
        if not self._shut:
            self._shut = True
            self._writer.close()
        with contextlib.suppress(Exception):
            async with asyncio.timeout(1.0):
                await self._writer.wait_closed()

    def abort(self) -> None:
        """Lets the socket go at once, with no closing handshake."""
        self._end(1006)
        self._shut = True
        self._writer.transport.abort()
