"""On a paired server: the board as the operator's agents reach it, through
the agent door, each lane with a key of its own.

The operator on a server works each wanted lane (lanes.py) through the door
the server's operator already polls (remote.json's board), never through a
proxy, with that lane's own key as a bearer header. It has the key from the
board: it joins the lane with a join that proves it holds the key it shares
with the board (operator.key in ~/.facilitator, board.proven_post) and sends
no key (POST /remote/join, naming the lane, {"board": lane, "operator": true}),
and the board makes a key for that lane alone, marked as the operator's and
bound to this pairing (app/operator_link.py), which ends the lane's earlier
key. The board's door answers only that lane's routes with it. The key is kept in
lanes/<lane>.key in the operator's folder, with a curl config beside it,
lanes/<lane>.curl, that carries the key, sends the runbook's curl lines on to
the door and never through a proxy, and lanes/<lane>.json, the first word of
the person's name the join gave, or none. All are for this account alone, in a
folder for this account alone. The board keeps one key for each lane, the one
the operator joined for last, and opens nothing with any other. The agents the
operator starts on a server find these files through onboard.py's inspect,
which reads the lane from LANE_ENV (FACILITATOR_OPERATOR_LANE, set for each
one), and magic.py.

Every call names this server (SERVER_HEADER) and carries a nonce new for it,
and every answer, the join's and the lane's calls' alike, must carry the
board's seal for that call, made with the key the two share: an answer whose
seal does not check is a BoardError, and nothing in it is acted on, so whoever
answers in the board's place while this server's Tailscale is down or logged
out can hand an agent no card and the operator no key.

A key the board no longer takes (401, sealed: the server was paired again, or
the board lost its record) is replaced by joining again once, under a lock for
the lane, so the threads of one lane join once between them; the call is then
made again with the new key, which is safe since a 401 is the door's answer
before the request reaches any route. A join refused for this server is the
server being forgotten, which the operator's own poll finds and acts on.

Pairing the server again puts a new operator folder here, without lanes/, and
forgetting it removes lanes/ (agent_operator.remove_downloads). The board's
state is read through the door for the lane alone (GET /remote/cards, in the
shape the operator reads /state in on the Mac).

Runs on python3 3.7 and newer, standard library only."""

import json
import os
import re
import threading
import time
import urllib.parse
from pathlib import Path

import cards
from board import SERVER_HEADER, Unreachable, proven_post, read_secret

LANES_DIR = "lanes"                     # in the operator's folder
LANE_ENV = "FACILITATOR_OPERATOR_LANE"  # the lane an agent the operator started on a server works
LANE = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
# the shape of the keys the board makes: a key of any other shape is refused before it
# is kept, since it goes into a curl config
KEY_SHAPE = re.compile(r"[A-Za-z0-9_-]{20,100}")
NAME_MAX = 200
JOIN_SECONDS = 15
# /state, which the door refuses (the whole board), read as the lane's own cards
READINGS = {("GET", "/state"): "/remote/cards"}


def private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


class Door:
    """The lanes' keys of a server's operator.

        door = Door(base, server, secret_file, folder)
        board = door.board(lane)        # a cards.Board for the lane, through the door

    base is the door's address (remote.json's board), server this server's id
    on the board (remote.json's server), secret_file the file of the key the
    operator shares with the board (operator.key), folder the operator's folder,
    where lanes/ is kept. note, when given, writes a line to the operator's log;
    nothing it writes holds a key or an address."""

    def __init__(self, base, server, secret_file, folder, note=None):
        self.base = str(base).rstrip("/")
        self.server = str(server)
        self.secret_file = Path(secret_file)
        self.room = Path(folder) / LANES_DIR
        self._note = note
        self._lock = threading.Lock()
        self._lane_locks = {}

    def note(self, words):
        if self._note is not None:
            try:
                self._note(words)
            except Exception:
                pass

    # -- the files
    def key_file(self, lane):
        return self.room / (lane + ".key")

    def curl_file(self, lane):
        return self.room / (lane + ".curl")

    def name_file(self, lane):
        return self.room / (lane + ".json")

    def key(self, lane):
        """The lane's key kept here, or None."""
        try:
            key = self.key_file(lane).read_text().strip()
        except OSError:
            return None
        return key if KEY_SHAPE.fullmatch(key) else None

    def _save(self, lane, key, name):
        if self.room.is_symlink() or (self.room.exists() and not self.room.is_dir()):
            raise cards.BoardError("the operator's lanes folder is not a folder")
        self.room.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(str(self.room), 0o700)
        lines = ['header = "Authorization: Bearer %s"' % key, 'noproxy = "*"']
        where = urllib.parse.urlsplit(self.base)
        if where.scheme == "http":
            host = "[%s]" % where.hostname if ":" in (where.hostname or "") else where.hostname
            lines.append('connect-to = "::%s:%s"' % (host, where.port or 80))
        private_write(self.key_file(lane), key + "\n")
        private_write(self.curl_file(lane), "\n".join(lines) + "\n")
        private_write(self.name_file(lane), json.dumps({"name": name}) + "\n")

    # -- joining
    def _lane_lock(self, lane):
        with self._lock:
            return self._lane_locks.setdefault(lane, threading.Lock())

    def join(self, lane, stale=None):
        """The lane's key: the one kept here, unless it is stale (the key the
        board just refused), else a new one the board gives the operator's join,
        in an answer whose seal checks. Raises cards.BoardError when the board
        cannot be reached, its answer does not carry its seal, it does not know
        this server or it answers anything else."""
        if not LANE.fullmatch(lane or ""):
            raise cards.BoardError("that is not a lane")
        with self._lane_lock(lane):
            held = self.key(lane)
            if held is not None and held != stale:
                return held     # another call of the lane's joined meanwhile, or nothing was stale
            secret = read_secret(self.secret_file)
            if not secret:
                raise cards.BoardError("this server has no operator key: pair it again")
            try:
                status, said, proven = proven_post(self.base, "/remote/join", self.server, secret,
                                                   {"board": lane, "operator": True}, JOIN_SECONDS)
            except Unreachable as problem:
                raise cards.BoardError("the board did not answer the join (%s)" % problem)
            if not proven:
                raise cards.BoardError("the answer to the join could not be checked as your board's")
            if status == 401:
                raise cards.BoardError("the board does not know this server")
            if status != 200 or not isinstance(said, dict) or not isinstance(said.get("status"), str):
                raise cards.BoardError("the board answered the join with %s" % status)
            found = said["status"]
            if found != "ready":
                raise cards.BoardError("the board joined no lane: %s" % found[:40])
            key = said.get("key")
            if said.get("project") != lane or not isinstance(key, str) or not KEY_SHAPE.fullmatch(key):
                raise cards.BoardError("the board's join gave no key this server can use")
            name = said.get("name")
            name = name.split()[0] if isinstance(name, str) and name.strip() and len(name) <= NAME_MAX \
                and name.isprintable() else None
            try:
                self._save(lane, key, name)
            except OSError as problem:
                raise cards.BoardError("the lane's key could not be kept (%s)" % (problem.strerror or type(problem).__name__))
            self.note("joined lane %s through the agent door" % lane)
            return key

    def board(self, lane):
        return DoorBoard(self, lane)


class DoorBoard(cards.Board):
    """cards.Board for one lane through the agent door: the lane's own key,
    joined for when there is none, joined for again once when the door turns it
    down; every call naming this server, and every answer sealed with the key
    the operator shares with the board; GET /state read as the lane's own cards."""

    _renews = False      # a turned-away key is joined for again below, not read again
    _proves = False      # the lane's key goes to the door, whose answers carry the seal the operator checks

    def __init__(self, door, lane):
        super().__init__(door.base, lambda: door.key_file(lane), door.secret_file,
                         headers={SERVER_HEADER: door.server})
        self.door, self.lane = door, lane

    def call(self, method, route, query=None, body=None, timeout=30):
        if self.aborted:
            raise cards.BoardError("the board is no longer called")
        route = READINGS.get((method, route), route)
        key = self.door.key(self.lane) or self.door.join(self.lane)
        status, answer = super().call(method, route, query, body, timeout)
        if status == 401:
            self.door.join(self.lane, stale=key)
            status, answer = super().call(method, route, query, body, timeout)
        return status, answer

    def download(self, route, query, dest, most, stall=60, total=600):
        """cards.Board.download through the door, the lane's key joined for when there is none and, when
        the door turns it down, joined for again once, as call does (a 401 is the door's answer before the
        request reaches any route, so a download made again is safe). The door serves /uploads/NAME only
        with box= naming a card whose messages name the file, and seals the whole answer
        (operator_link._sealing), which download checks before it keeps the file. The time total is for
        both tries together."""
        if self.aborted:
            raise cards.BoardError("the board is no longer called")
        ends = time.monotonic() + total
        key = self.door.key(self.lane) or self.door.join(self.lane)
        status = super().download(route, query, dest, most, stall, total)
        if status == 401:
            self.door.join(self.lane, stale=key)
            status = super().download(route, query, dest, most, stall, max(0, ends - time.monotonic()))
        return status
