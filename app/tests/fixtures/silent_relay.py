"""A TCP relay on 127.0.0.1 between the board and a stand-in speech provider
(fake_assemblyai.py, fake_cartesia.py), whose line can go silent the way a
Wi-Fi drop left the board's line to AssemblyAI on Dec 8: the socket stays open,
nothing comes back, and nothing the board sends gets through.

  cut()           every connection open now stops carrying anything either way
                  and stops reading what the board sends, without closing, so
                  the board's writes fill the buffers and then wait
  cut_after(n)    the next connection made is cut once n bytes have gone up it
                  (bytes on the wire, frames included), the bytes past n kept back;
                  with drop, its board side is reset there instead (a line that
                  drops, rather than one that goes quiet)
  refusing        while True, a connection is closed as it comes (the provider
                  cannot be reached)
  give_way()      the cut connections' board side is reset, as a socket that
                  finally fails
  pairs           each connection: carried (bytes each way), cut

Connections made after a cut work as before. On this Mac the system still takes
about half a megabyte from the board after a cut (the loopback's own buffers),
which a dead Wi-Fi line would not: what the board sends next waits behind it.

    relay = SilentRelay(fake.port)      # relay.url is http://127.0.0.1:<port>
    relay.cut()
    relay.close()
"""

from __future__ import annotations

import socket
import struct
import threading


class Pair:
    def __init__(self, board: socket.socket, far: socket.socket, limit: int | None, drop: bool = False) -> None:
        self.board, self.far = board, far
        self.limit = limit          # bytes up after which the pair is cut, None for none
        self.drop = drop            # at the limit the board's side is reset, not left open
        self.cut = threading.Event()
        self.stop = threading.Event()
        self.carried = {"up": 0, "down": 0}

    def relay(self, src: socket.socket, dst: socket.socket, way: str) -> None:
        try:
            while not self.cut.is_set():
                data = src.recv(65536)
                if not data:
                    break
                if self.cut.is_set():
                    break
                if way == "up" and self.limit is not None and self.carried["up"] + len(data) >= self.limit:
                    data = data[:self.limit - self.carried["up"]]
                    dst.sendall(data)
                    self.carried["up"] += len(data)
                    self.cut.set()
                    if self.drop:
                        self.reset()
                    break
                dst.sendall(data)
                self.carried[way] += len(data)
        except OSError:
            pass
        if self.cut.is_set():
            # a dead line: nothing more is read or carried, nothing is closed
            self.stop.wait()
            return
        for sock in (self.board, self.far):
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def reset(self) -> None:
        """The board's side is reset, as a socket that fails; the far side is closed."""
        try:
            self.board.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        except OSError:
            pass
        for sock in (self.board, self.far):
            try:
                sock.close()
            except OSError:
                pass
        self.stop.set()


class SilentRelay:
    def __init__(self, target_port: int) -> None:
        self.target = target_port
        self.listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(16)
        self.port = self.listener.getsockname()[1]
        self.pairs: list[Pair] = []
        self.closed = False
        self.refusing = False
        self._limit: int | None = None
        self._drop = False
        threading.Thread(target=self._accept, name="silent-relay", daemon=True).start()

    @property
    def url(self) -> str:
        return "http://127.0.0.1:%d" % self.port

    def _accept(self) -> None:
        while not self.closed:
            try:
                board, _ = self.listener.accept()
            except OSError:
                return
            if self.refusing:
                board.close()
                continue
            try:
                far = socket.create_connection(("127.0.0.1", self.target))
            except OSError:
                board.close()
                continue
            pair = Pair(board, far, self._limit, self._drop)
            self._limit, self._drop = None, False
            self.pairs.append(pair)
            threading.Thread(target=pair.relay, args=(board, far, "up"), daemon=True).start()
            threading.Thread(target=pair.relay, args=(far, board, "down"), daemon=True).start()

    def cut(self) -> None:
        """Every connection open now goes silent, both ways, and stays open."""
        for pair in self.pairs:
            pair.cut.set()

    def cut_after(self, count: int, drop: bool = False) -> None:
        """The next connection is cut once count bytes have gone up it (reset, with drop)."""
        self._limit, self._drop = count, drop

    def give_way(self) -> None:
        """The cut connections' board side is reset, as a socket that finally fails."""
        for pair in self.pairs:
            if pair.cut.is_set() and not pair.stop.is_set():
                pair.reset()

    def close(self) -> None:
        self.closed = True
        try:
            self.listener.close()
        except OSError:
            pass
        for pair in self.pairs:
            pair.stop.set()
            for sock in (pair.board, pair.far):
                try:
                    sock.close()
                except OSError:
                    pass
