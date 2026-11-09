"""The owner's own servers: the agent door they connect out to, the keys that
let an agent on one reach its own lane, and the board's side of each
server's operator.

Nothing here logs in to a server, and nothing here runs anything on one. A
server is paired from the server itself: the owner, logged in there by hand,
runs the line `facilitator remote pair` prints on the Mac. It fetches the
setup program from the door (GET /remote/setup) and runs it only when its
SHA-256 is the one the line carries. The program asks for the pairing code at
the terminal and trades it for the server's own key and its operator's key
(POST /remote/pair), which also hands it the skill, the runbook, the docs and the operator's files
(the modules that run agents, the pinned Node release's file and each agent's
pinned package files among them), kept only when their SHA-256 is the one written
in the program (setup_program), and the agents the person chose at setup on this
Mac, which the server's operator then downloads our copies of, with the pinned Node. From then on the
server's operator (app/agent_operator/agent_operator.py, a process of the
owner's account there) connects out to the door and holds a short poll (POST
/remote/link, which proves itself and sends no key; one of a server paired
before the operator's key carries the server's key): the board hands it the folder picker's questions about that
server on one poll and takes the answers on the next, and each poll says which
version of the operator sent it. The operator answers three questions and
no others: a folder's subfolders, a new folder, and a folder's real path with
its repository, all fenced to the account's home. Agents there join their
project with the server's key (POST /remote/join), which gives each one a key
of its own for its lane, and then work that lane's cards through the door.

From AGENTS_VERSION on, a server's operator also starts the agents of that
server's projects by itself, as this Mac's operator does: the answer to its
poll names the server's wanted lanes (server.py, agents started by
themselves), and never to an operator of an earlier version, which has no
agents to start (runs_agents), nor to a poll that does not prove itself (see
"a paired server's operator: proofs" below); while agents start by themselves
(autostart) the board shows such a server as one to pair again instead
(outdated). The operator joins each wanted lane with a join that proves
itself, and works the lane with the key that join gives it. That key is marked
the operator's in the board's record (by), so the board counts its calls as
the operator's and not an agent's in a terminal, and it is bound to the
server's key of the pairing that made it (pairing, that key's SHA-256): once
the server is paired again it opens nothing. A lane's keys a terminal agent joined for are not bound yet,
as before (the record of the 4th of November's security sweep keeps that
open). The operator's join takes the lane unless an agent in a terminal holds
it (operator_join), since the claim it finds may be its own from before a
restart or a pairing again. Through the door the operator reads its own
lane's cards (GET /remote/cards, answered here) where on this Mac it reads the
board's whole state, and lets a claim go with POST /release.

The door is a listener bound only to this Mac's own Tailscale addresses
(tailnet_addresses, listen_door), so only machines on the owner's tailnet can
reach it, never the open internet, and the tailnet's own access rules can
narrow that to the servers. BoardProtocol marks every connection on it with
SERVER_MARK, an address no request on the board's own ports can carry, so a
server's request is never taken for a page or an agent on this Mac, and
RemoteGate decides every one of them. The Mac keeps the keys' SHA-256 and
never the keys, but for each server's operator key, which it shares with that
server's operator to check its proofs and seal the answers to it, and a pairing
code only while it lasts, as its SHA-256 too; nothing here writes a key, a code
or an address to a log, a card, a URL or a command line.

Standard library only, and Python 3.9, since the facilitator command imports
it on the python3 macOS ships."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import json
import math
import os
import re
import secrets
import socket
import threading
import time
from pathlib import Path
from urllib.parse import parse_qs

FADE_AFTER = 30.0              # seconds a server goes unheard before its projects fade
HOLD = 10.0                    # seconds the board holds one poll of a server's operator
GRACE = 5.0                    # seconds from one poll's end to the next's start
ASK_TIMEOUT = 10.0             # seconds the board waits for a server's answer
ASKS_MAX = 8                   # questions one poll takes away
WAITING_MAX = 32               # questions one server may have waiting at once
DOOR_PORT = 8870               # the agent door's port, unless run.config.json says agent_port
DOOR_LOOK = 30.0               # seconds between looks at this Mac's tailnet addresses
FORGOT_OPEN = 120.0            # seconds the door stays open after the last server is forgotten
CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"   # no 0, 1, I or O to misread
CODE_LENGTH = 12
CODE_LIFE = 600.0              # seconds a pairing code lasts
CODES_HELD = 8                 # pairing codes waiting at once; the oldest goes first
PAIR_TRIES = 10                # wrong codes in a minute before pairing shuts for the rest of it
JOIN_BODY_MAX = 4096           # bytes of a join's body
PAIR_BODY_MAX = 4096           # bytes of a pairing's body
POLL_BODY_MAX = 4 * 1024 * 1024   # bytes of a poll's answers
PLACE_MAX = 1024               # characters in a server's home as its record keeps it
PATH_MAX = 4096                # characters in a path a server answers
NAME_MAX = 64                  # characters in a server's name
ROWS_MAX = 2000                # folders one listing from a server may name
LANE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
HEX64 = re.compile(r"[0-9a-f]{64}")
# Tailscale gives each machine one address from each of these and no others
TAILNET_V4 = ipaddress.ip_network("100.64.0.0/10")
TAILNET_V6 = ipaddress.ip_network("fd7a:115c:a1e0::/48")
# the address a request on the door carries in place of the board's own: it
# came from a machine on the tailnet, and from nowhere else
SERVER_MARK = ("facilitator-remote", 0)
# the setup program the door hands out, and what goes on a server with the key
SETUP = "app/agent_operator/pair.py"
# its line the door fills in with the SHA-256 of the files a pairing hands out
# (files_digest), so the program, checked against the SHA-256 the Mac prints in
# the pairing line, checks those files in turn before it writes or runs them
FILES_LINE = b'\nFILES_SHA256 = ""\n'
# the operator's own files, which the setup program puts in ~/.facilitator/operator
OPERATOR_DIR = "app/agent_operator/"
# lanes.py also reads the board's own rule for a model's class from agent_names.py, which the
# setup program puts beside the operator's files on a server (AGENT_NAMES)
AGENT_NAMES = "app/agent_names.py"
# with them, every module lanes.py imports, and what the agent copies are installed from: the
# pinned Node release, and each agent's pinned package.json and package-lock.json (never an
# .npmrc, which only a builder's own npm reads when a lockfile is made again)
OPERATOR_FILES = tuple(OPERATOR_DIR + name for name in (
    "agent_operator.py", "board.py", "folders.py", "acp.py", "agents.py", "cards.py", "lanes.py", "fetch.py",
    "door.py", "node.json", "agents/claude/package.json", "agents/claude/package-lock.json",
    "agents/codex/package.json", "agents/codex/package-lock.json")) + (AGENT_NAMES, SETUP)
BUNDLE = (".agents/skills/facilitator/SKILL.md", ".agents/skills/facilitator/scripts/onboard.py",
          ".agents/skills/facilitator/scripts/onboard", ".agents/skills/facilitator/scripts/magic.py",
          "app/RUNBOOK.md") + OPERATOR_FILES
VERSION_SHAPE = re.compile(r"[0-9A-Za-z._-]{1,32}")
# the first version of the operator that starts the agents of its server's projects: an
# earlier one is never sent wanted, and its server is shown as one to pair again
AGENTS_VERSION = 17
# the three questions a server's operator answers
OPS = frozenset({"dirs", "mkdir", "describe"})
# this Mac's operator and the board prove themselves to each other with a key the
# two share and neither ever sends (see "this Mac's operator: proofs" below)
MAC_KEY_FILE = "operator.key"  # in data/operator, for the owner alone
MAC_KEY_SHAPE = re.compile(r"[0-9a-f]{64}")
NONCE_HEADER = "x-facilitator-nonce"        # the operator's, new for each request
PROOF_HEADER = "x-facilitator-operator"     # on a poll: "CHALLENGE PROOF"
SEAL_HEADER = "x-facilitator-seal"          # on the board's answer to the operator
SERVER_HEADER = "x-facilitator-server"      # on a paired server's operator's calls: the server's id
NONCE_SHAPE = re.compile(r"[0-9a-f]{32}")
CHALLENGE_SHAPE = re.compile(r"[0-9]{1,15}\.[0-9a-f]{32}\.[0-9a-f]{32}")
CHALLENGE_LIFE = 60.0          # seconds a challenge the board handed out is good for, once
# the calls of this Mac's operator, and of the agents it started, whose answers the
# board seals: its poll, and the listen, confirm, check and reply it makes for an agent,
# the release of a claim whose turn left nothing to post, the read of the board's state
# it makes to hand a card whose turn was lost anew, and the lane's count of what waits,
# read with the state while a request waits for an answer
SEALED_ROUTES = frozenset({("POST", "/operator/poll"), ("GET", "/wait"), ("POST", "/ack"),
                           ("GET", "/fresh"), ("POST", "/reply"), ("POST", "/release"), ("GET", "/state"),
                           ("GET", "/unread")})

# what an agent on a server may ask with its lane's key, and how the lane it
# names is read: from owner=, from the card box= names, or the key's own lane
# ("lane", which the door answers itself, and "own", which the route is handed
# with the lane and answers for that lane alone: /titles, the lane's titles).
# /note and /progress only answer that they were removed and change nothing;
# they are still let through so a stale agent on a server reads that answer,
# which says what to do instead, rather than this door's bare refusal. The
# magic box is filled, closed, reopened and read back on the lane's own cards
# as on the Mac; its body goes to its route unread here, so the route's own
# limits and refusals answer it, and what the page reads (/magic/body,
# /magic/img) stays the Mac's. A widget's agent answers in it and reads its
# record the same way; what its page sends (/magic/send, /magic/state) is the
# board's own page's and never an agent's. An agent sets, reads and cancels a
# scheduled message on its lane's own cards (/schedule, /schedules and
# /schedule/cancel, which names the card too, so the lane can be read from it
# and the board refuses a schedule that is on another card), and marks its
# lane's cards' work done (/work-done), which posts the follow-ups waiting on it
# (the board lets a follow-up set through here wait on the lane's cards alone),
# and reads its lane's reminder history (/schedules/history, which names a card
# or the lane and is handed the lane, so it answers that lane's events alone,
# a card deleted for good included). The server's operator lets a claim go
# with nothing posted (/release, by the card), as this Mac's does, and reads
# its own lane's cards (/remote/cards, "cards", which the door answers itself)
# where this Mac's reads the board's whole state, which stays refused here
AGENT_ROUTES = {
    ("GET", "/wait"): "owner", ("POST", "/ack"): "owner", ("GET", "/fresh"): "owner",
    ("GET", "/unread"): "owner", ("POST", "/create"): "owner",
    ("POST", "/reply"): "box", ("POST", "/note"): "box", ("POST", "/working"): "box",
    ("POST", "/ping"): "box", ("POST", "/title"): "box", ("POST", "/testing"): "box",
    ("POST", "/park"): "box", ("POST", "/progress"): "box", ("POST", "/context"): "box",
    ("POST", "/magic"): "box", ("POST", "/magic/close"): "box", ("POST", "/magic/reopen"): "box",
    ("GET", "/magic"): "box", ("POST", "/magic/answer"): "box", ("GET", "/magic/widget"): "box",
    ("POST", "/schedule"): "box", ("GET", "/schedules"): "box", ("POST", "/schedule/cancel"): "box",
    ("POST", "/schedule/pause"): "box", ("POST", "/schedule/resume"): "box", ("POST", "/schedule/edit"): "box",
    ("POST", "/schedule/snooze"): "box", ("POST", "/work-done"): "box", ("POST", "/release"): "box",
    ("GET", "/schedules/all"): "owner", ("GET", "/schedules/history"): "own",
    ("GET", "/remote/lane"): "lane", ("GET", "/titles"): "own", ("GET", "/remote/cards"): "cards",
}
# the door's own routes, which the gate answers itself
DOOR_ROUTES = frozenset({"/remote/setup", "/remote/pair", "/remote/link", "/remote/join"})
KNOWN_ROUTES = frozenset(route for _, route in AGENT_ROUTES) | DOOR_ROUTES


# ---- names and keys ---------------------------------------------------------------

def slug(text: str) -> str:
    out = "".join(c if c.isalnum() else "-" for c in text.lower())
    while "--" in out:
        out = out.replace("--", "-")
    return out.strip("-")


def new_key() -> str:
    return secrets.token_urlsafe(32)


def digest(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8", "replace")).hexdigest()


def runs_agents(version) -> bool:
    """Whether a server's operator of this version, as its poll said it, starts
    the agents of its server's projects (AGENTS_VERSION or later). None, for an
    operator that sent no version or a link program from before the operator,
    does not."""
    return isinstance(version, str) and version.isdigit() and int(version) >= AGENTS_VERSION


def short(text: str) -> str:
    """A server's id as a log line may carry it: a short hash, so lines about
    one server can be told apart without a machine's name in the file."""
    return hashlib.sha256(text.encode()).hexdigest()[:6]


def new_code() -> str:
    """A pairing code as the owner reads it, in groups of four."""
    raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    return "-".join(raw[i:i + 4] for i in range(0, CODE_LENGTH, 4))


def code_digest(typed: str) -> str:
    """The same code however it was typed: dashes, spaces and case aside."""
    return digest("".join(c for c in (typed or "").upper() if c.isalnum()))


def _place(text) -> bool:
    return (isinstance(text, str) and text.startswith("/") and len(text) <= PLACE_MAX
            and not any(ord(c) < 32 for c in text))


# ---- the door's addresses -------------------------------------------------------------

def on_tailnet(text) -> bool:
    """Whether an address is one Tailscale hands out, IPv4 or IPv6."""
    try:
        a = ipaddress.ip_address(str(text).split("%", 1)[0])
    except ValueError:
        return False
    if a.version == 6 and a.ipv4_mapped is not None:
        a = a.ipv4_mapped
    return a in TAILNET_V4 if a.version == 4 else a in TAILNET_V6


def is_loopback(text) -> bool:
    try:
        a = ipaddress.ip_address(str(text).split("%", 1)[0])
    except ValueError:
        return False
    if a.version == 6 and a.ipv4_mapped is not None:
        a = a.ipv4_mapped
    return a.is_loopback


def tailnet_addresses(status) -> list:
    """This Mac's own tailnet addresses from `tailscale status --json`, while
    Tailscale runs, and nothing else: an address outside Tailscale's ranges
    is left out whatever the status says."""
    if not isinstance(status, dict) or status.get("BackendState") != "Running":
        return []
    me = status.get("Self")
    found = me.get("TailscaleIPs") if isinstance(me, dict) else None
    if not isinstance(found, list):
        found = status.get("TailscaleIPs")
    out = set()
    for text in found if isinstance(found, list) else ():
        if isinstance(text, str) and on_tailnet(text):
            out.add(str(ipaddress.ip_address(text)))
    return sorted(out)


def door_peer_ok(peer, loopback: bool = False) -> bool:
    """Whether a connection on the door may be read at all: a machine on the
    tailnet, or this Mac itself when the door is on loopback for a test."""
    if peer is None:
        return False
    return on_tailnet(peer) or (loopback and is_loopback(peer))


def listen_door(address: str, port: int, loopback: bool = False) -> socket.socket:
    """One of the door's listening sockets, on exactly this address. Refuses
    every address that is not this Mac's on the tailnet: the wildcard, a
    network the Mac is on, anything a mistake could put here. Loopback only
    for a test board."""
    if not (on_tailnet(address) or (loopback and is_loopback(address))):
        raise ValueError("the agent door listens on tailnet addresses only")
    a = ipaddress.ip_address(address)
    sock = socket.socket(socket.AF_INET6 if a.version == 6 else socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if a.version == 6:
            sock.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        sock.bind((str(a), port))
        sock.listen(128)
    except OSError:
        sock.close()
        raise
    return sock


class Door:
    """Where the door listens: this Mac's tailnet addresses as Tailscale says
    them now, or loopback alone for a test board, and only while it is needed,
    which is while a server is paired or a pairing code waits: a board that
    keeps no servers listens on no tailnet address at all. server.py keeps the
    sockets on its loop and asks wanted() off it every DOOR_LOOK seconds, or
    at once after poke(), so Tailscale coming up after the board, a new
    address or a first pairing needs no restart. None from wanted() means the
    status could not be read, and what is open stays."""

    def __init__(self, port: int, read_status=None, loopback: bool = False, needed=None):
        self.port = port
        self.read_status = read_status or (lambda: None)
        self.loopback = loopback
        self.needed = needed or (lambda: True)
        self.open: list = []          # the addresses held now, for /remote/servers
        self._wake = None             # (loop, event) of the task keeping the sockets

    def wanted(self):
        if not self.needed():
            return []
        if self.loopback:
            return ["127.0.0.1"]
        status = self.read_status()
        if status is None:
            return None
        return tailnet_addresses(status)

    def poke(self) -> None:
        """Look again now, from any thread."""
        held = self._wake
        if held is not None:
            loop, event = held
            try:
                loop.call_soon_threadsafe(event.set)
            except RuntimeError:
                pass

    def wait_open(self, seconds: float) -> list:
        """The addresses open, once there are some or the time is up."""
        ends = time.monotonic() + seconds
        while not self.open and time.monotonic() < ends:
            time.sleep(0.1)
        return list(self.open)


# ---- files on this Mac --------------------------------------------------------------

def _write_private(path: Path, text: str) -> None:
    """Written whole or not at all, for the owner alone."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.parent.stat().st_mode & 0o077:
        os.chmod(path.parent, 0o700)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


class Store:
    """data/remote/: servers.json, the servers paired with this board, each
    {id, name, home, top, key, operator_key, added, paired}, with home the
    account's home there as the server named it, top the same with its links
    followed, key the SHA-256 of the server's own key, and operator_key the key
    the board shares with that server's operator (a paired server's operator:
    proofs, below), which a server paired before it was made has none of; and
    keys.json, {lanes: {lane: {hash, server, ts}}}, the one agent key each
    server lane has, by its SHA-256; and forgotten.json, {servers: {id:
    operator_key}}, the operator key of each server forgotten since it was
    last paired, with which the board seals the answer that tells its operator
    so. All for the owner alone."""

    def __init__(self, data: Path):
        self.dir = Path(data) / "remote"
        self.servers_file = self.dir / "servers.json"
        self.keys_file = self.dir / "keys.json"
        self.forgotten_file = self.dir / "forgotten.json"

    def servers(self) -> list:
        try:
            raw = json.loads(self.servers_file.read_text())
        except (OSError, ValueError):
            return []
        out = []
        for rec in raw.get("servers", []) if isinstance(raw, dict) else []:
            if (isinstance(rec, dict) and isinstance(rec.get("id"), str) and LANE_ID.fullmatch(rec["id"])
                    and isinstance(rec.get("name"), str) and 0 < len(rec["name"]) <= NAME_MAX
                    and _place(rec.get("home")) and _place(rec.get("top"))
                    and isinstance(rec.get("key"), str) and HEX64.fullmatch(rec["key"])
                    and ("operator_key" not in rec
                         or (isinstance(rec["operator_key"], str) and HEX64.fullmatch(rec["operator_key"])))):
                out.append(rec)
        return out

    def save_servers(self, servers: list) -> None:
        _write_private(self.servers_file, json.dumps({"servers": servers}, indent=1) + "\n")

    def forgotten(self) -> dict:
        """{server id: operator key} of the servers forgotten since they were last paired."""
        try:
            raw = json.loads(self.forgotten_file.read_text())
        except (OSError, ValueError):
            return {}
        held = raw.get("servers") if isinstance(raw, dict) else None
        return {k: v for k, v in (held if isinstance(held, dict) else {}).items()
                if isinstance(k, str) and LANE_ID.fullmatch(k) and isinstance(v, str) and HEX64.fullmatch(v)}

    def save_forgotten(self, held: dict) -> None:
        _write_private(self.forgotten_file, json.dumps({"servers": held}, indent=1) + "\n")

    def drop_server(self, sid: str) -> bool:
        """The server sid off servers.json, its operator key, when it has one,
        kept in forgotten.json. False when no server has that id."""
        servers = self.servers()
        gone = next((s for s in servers if s["id"] == sid), None)
        if gone is None:
            return False
        if gone.get("operator_key"):
            self.save_forgotten({**self.forgotten(), sid: gone["operator_key"]})
        self.save_servers([s for s in servers if s["id"] != sid])
        return True

    def paired_again(self, sid: str) -> None:
        """sid is paired again: no longer one forgotten."""
        held = self.forgotten()
        if held.pop(sid, None) is not None:
            self.save_forgotten(held)

    def keys(self) -> dict:
        try:
            raw = json.loads(self.keys_file.read_text())
        except (OSError, ValueError):
            return {}
        lanes = raw.get("lanes") if isinstance(raw, dict) else None
        return {k: v for k, v in (lanes or {}).items()
                if isinstance(v, dict) and isinstance(v.get("hash"), str) and isinstance(v.get("server"), str)}

    def save_keys(self, lanes: dict) -> None:
        _write_private(self.keys_file, json.dumps({"lanes": lanes}, indent=1) + "\n")


# ---- this Mac's operator: proofs ----------------------------------------------------
# This Mac's operator polls the board's own port on 127.0.0.1, which a program of
# another account on this Mac can take while the board is down. So neither side
# sends a secret there. The two share one, data/operator/operator.key, for the
# owner alone, made by the operator at its first start in that folder, which is
# its own; the board only reads it. The operator proves it holds it with each poll:
# an HMAC over a challenge the board handed it, good once and only on the board
# process that made it, and over the poll's body. The board seals each answer to
# the operator's calls: an HMAC over the operator's nonce for that call, the call
# and the answer. The operator acts on no answer whose seal it cannot check, so a
# program on the port that is not this board can make it do nothing. The same
# HMACs are in app/agent_operator/board.py, which the operator runs.

def mac_key_path(data: Path) -> Path:
    return Path(data) / "operator" / MAC_KEY_FILE


def mac_key(data: Path):
    """The key this Mac's operator and the board share, or None while there is
    none to read."""
    try:
        key = mac_key_path(data).read_text().strip()
    except OSError:
        return None
    return key if MAC_KEY_SHAPE.fullmatch(key) else None


def _body_digest(body: bytes) -> str:
    return hashlib.sha256(body or b"").hexdigest()


def _mac_of(key: str, *parts: str) -> str:
    return hmac.new(key.encode(), "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def poll_proof(key: str, challenge: str, nonce: str, body: bytes) -> str:
    """The operator's proof on one poll."""
    return _mac_of(key, "facilitator-operator-poll", challenge, nonce, _body_digest(body))


def answer_seal(key: str, nonce: str, method: str, target: str, status: int, body: bytes) -> str:
    """The board's seal on one answer: target is the path and query as sent."""
    return _mac_of(key, "facilitator-board-answer", nonce, method, target, str(int(status)), _body_digest(body))


def header_of(scope, name: str) -> str:
    wanted = name.encode()
    for key, value in scope.get("headers") or ():
        if key.lower() == wanted:
            return value.decode("latin-1").strip()
    return ""


class MacSeal:
    """On the board's own port: the answer to a call of this Mac's operator (one
    of SEALED_ROUTES that carries its nonce) gets a seal header made with the
    key the two share. Everything else passes untouched. key is a function
    returning the key, or None while there is none."""

    def __init__(self, app, key, port: int):
        self.app = app
        self.key = key
        self.port = port

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or (scope.get("method"), scope.get("path")) not in SEALED_ROUTES \
                or (scope.get("server") or (None, None))[1] != self.port:
            await self.app(scope, receive, send)
            return
        nonce = header_of(scope, NONCE_HEADER)
        key = self.key() if NONCE_SHAPE.fullmatch(nonce) else None
        if not key:
            await self.app(scope, receive, send)
            return
        await self.app(scope, receive, _sealing(send, key, nonce, scope.get("method", ""), target_of(scope)))


def target_of(scope) -> str:
    """The path and query of a request as it was sent, which a seal and a proof cover."""
    raw_path = scope.get("raw_path") or scope.get("path", "").encode("utf-8")
    query = scope.get("query_string") or b""
    return raw_path.decode("latin-1") + ("?" + query.decode("latin-1") if query else "")


def _sealing(send, key: str, nonce: str, method: str, target: str):
    """send, with the board's seal (answer_seal) on the answer it carries: the
    answer is held until its body is whole, then sent with the seal header."""
    start, parts = None, []

    async def sealed(message):
        nonlocal start
        kind = message.get("type")
        if kind == "http.response.start":
            start = message
            return
        if kind == "http.response.body" and start is not None:
            parts.append(message.get("body", b""))
            if message.get("more_body"):
                return
            body = b"".join(parts)
            seal = answer_seal(key, nonce, method, target, start["status"], body)
            await send({**start, "headers": [*(start.get("headers") or []),
                                             (SEAL_HEADER.encode(), seal.encode())]})
            await send({"type": "http.response.body", "body": body})
            return
        await send(message)

    return sealed


# ---- a paired server's operator: proofs ---------------------------------------------
# A paired server's operator reaches the board's agent door at the Mac's tailnet
# address, which, on a server whose Tailscale is down or logged out, its calls
# reach by the server's own route instead: on a network that uses 100.64.0.0/10
# itself, whoever holds that address answers them. So, as this Mac's operator
# does on the board's own port, it sends no key: the board and that server's
# operator share one, the server's operator key, which the board makes at each
# pairing, keeps in the server's record (operator_key) and hands to the server
# once, in the answer to the pairing, and the server keeps in
# ~/.facilitator/operator.key for its account alone. It is not the server's own
# key, which agents in a terminal there still send as a bearer to join a lane
# (onboard.py), and which, sent to whoever answers, would hand them a seal made
# from it too. Each call of the operator's own names its server (SERVER_HEADER)
# and carries a nonce new for it. Its poll and its join prove it holds the key:
# an HMAC over a challenge the board handed it (good once, for that server, and
# only on the board process that made it), its nonce, the call and the call's
# body (door_proof); a poll takes its next challenge from the board's last
# answer, and a call with none is turned away with a new one. The board seals
# every answer to a call that names a server it shares a key with, and carries a
# nonce: the poll, the join and the lane's key it gives, and every call made
# with that lane's key, the lane's cards, its listen and claims among them,
# whether the gate or a route answers it (answer_seal, as for this Mac's
# operator). The operator acts on no answer whose seal it cannot check
# (app/agent_operator/board.py and door.py make the same HMACs). The calls of its
# lanes still carry the lane's own key as a bearer, as this Mac's operator's
# calls carry the board's agent key. A server forgotten since it was last paired
# is told so in a sealed answer (forgotten, made with the key the board keeps for
# that in forgotten.json), so its operator ends its agents and removes what it
# downloaded; an answer it cannot check ends nothing.

def door_proof(key: str, challenge: str, nonce: str, method: str, target: str, body: bytes) -> str:
    """A paired server's operator's proof on one call at the door."""
    return _mac_of(key, "facilitator-server-operator", challenge, nonce, method, target, _body_digest(body))


def bundle(clone: Path) -> dict:
    """The skill's files as the setup program writes them on a server,
    {path in the checkout: [text, mode]}, with the docs."""
    files = {}
    names = list(BUNDLE) + sorted("docs/" + p.name for p in (Path(clone) / "docs").glob("*.md"))
    for rel in names:
        text = (Path(clone) / rel).read_text(encoding="utf-8")
        files[rel] = [text, 0o700 if rel.endswith((".py", "/scripts/onboard")) else 0o600]
    return files


def chosen_agents(data: Path):
    """The agents the person chose at setup on this Mac, {"claude": bool, "codex": bool}
    (data/operator/agents/chosen.json), or None when setup never asked or the record is
    odd. A pairing hands it to the server, which downloads our copies of those same
    agents and no others."""
    try:
        said = json.loads((Path(data) / "operator" / "agents" / "chosen.json").read_text())
    except (OSError, ValueError):
        return None
    names = ("claude", "codex")
    if not isinstance(said, dict) or not all(isinstance(said.get(n), bool) for n in names):
        return None
    return {n: said[n] for n in names}


def files_digest(files: dict) -> str:
    """The SHA-256 of a pairing's files as the setup program works it out on
    the server from the files it is sent: of their JSON with sorted keys."""
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def setup_program(clone: Path) -> bytes:
    """The setup program the door hands out: app/agent_operator/pair.py with
    the SHA-256 of the files a pairing hands out written in. OSError when the
    program or one of the files is missing, or the program has no line for it."""
    text = (Path(clone) / SETUP).read_bytes()
    try:
        files = bundle(clone)
    except UnicodeDecodeError as unreadable:
        raise OSError(str(unreadable)) from unreadable
    filled = text.replace(FILES_LINE, b'\nFILES_SHA256 = "' + files_digest(files).encode() + b'"\n', 1)
    if filled == text:
        raise OSError("the setup program has no line for the files' SHA-256")
    return filled


# ---- what a server answers, checked before the picker sees it -------------------------

def _text(value, cap=PATH_MAX) -> bool:
    return isinstance(value, str) and len(value) <= cap and "\x00" not in value


def _count(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 10 ** 9


def clean_listing(answer):
    """A server's folder listing in exactly the picker's shape, or None. A
    server may say only names and paths, times and counts, so nothing else
    it sends reaches a page."""
    if not isinstance(answer, dict):
        return None
    out = {}
    for key in ("path", "name", "short", "top"):
        if not _text(answer.get(key)):
            return None
        out[key] = answer[key]
    parent = answer.get("parent")
    if parent is not None and not _text(parent):
        return None
    out["parent"] = parent
    trail, dirs = answer.get("trail"), answer.get("dirs")
    if not isinstance(trail, list) or len(trail) > 512 or not isinstance(dirs, list) or len(dirs) > ROWS_MAX:
        return None
    out["trail"] = []
    for step in trail:
        if not isinstance(step, dict) or not _text(step.get("name")) or not _text(step.get("path")):
            return None
        out["trail"].append({"name": step["name"], "path": step["path"]})
    out["dirs"] = []
    for row in dirs:
        if not isinstance(row, dict) or not _text(row.get("name")) or not _text(row.get("path")):
            return None
        modified, items = row.get("modified"), row.get("items")
        if not isinstance(modified, (int, float)) or isinstance(modified, bool):
            return None
        if items is not None and not _count(items):
            return None
        kept = {"name": row["name"], "path": row["path"], "modified": modified, "items": items}
        if row.get("itemsCut") is True:
            kept["itemsCut"] = True
        out["dirs"].append(kept)
    more = answer.get("more", 0)
    if not _count(more):
        return None
    out["more"] = more
    out["cut"] = answer.get("cut") is True
    out["unreadable"] = answer.get("unreadable") is True
    return out


def clean_made(answer):
    if not isinstance(answer, dict) or answer.get("ok") is not True:
        return None
    if not _text(answer.get("name"), 1024) or not _text(answer.get("path")):
        return None
    return {"ok": True, "name": answer["name"], "path": answer["path"]}


def clean_described(answer):
    if not isinstance(answer, dict) or not _text(answer.get("path")) or not answer["path"].startswith("/"):
        return None
    if not _text(answer.get("name"), 1024):
        return None
    git = answer.get("git")
    if git is not None and (not _text(git) or not git.startswith("/")):
        return None
    return {"path": answer["path"], "name": answer["name"], "git": git}


# ---- one server, as the board sees it ---------------------------------------------------

class Channel:
    """One server's operator as the board sees it: the polls it holds open now,
    when it was last heard from, the questions waiting for it, and the
    answers awaited. Up while a poll is held or one ended under GRACE
    seconds ago; faded once it has gone unheard FADE_AFTER seconds. Its
    fields are Remote's, under Remote's lock."""

    def __init__(self, rec: dict, since: float):
        self.rec = rec
        self.held = 0
        self.seen = since      # last heard from, or the board's start before that
        self.heard = False
        self.shown = None      # up as last written to the log
        self.asks: list = []
        self.waiting: dict = {}
        self.wakers: set = set()
        self.count = 0
        self.version = None    # the operator's version, as its last poll said
        self.proven = False    # its last poll proved itself (a paired server's operator: proofs)
        self.nudged = False    # its held poll is to go home now (Remote.nudge_mac)

    def up(self, now: float) -> bool:
        return self.held > 0 or (self.heard and now - self.seen < GRACE)

    def starts(self) -> bool:
        """Whether its operator, by its last poll, starts agents: of a version
        that does (runs_agents), in a poll that proved itself."""
        return self.proven and runs_agents(self.version)

    def outdated(self) -> bool:
        """Its operator, as its last poll since the board started said, starts
        no agents (starts): it is to be paired again. Not known before it has
        polled."""
        return self.heard and not self.starts()

    def state(self, now: float, autostart: bool = False) -> dict:
        """What the pages read of it; outdated only while agents start by
        themselves (autostart), since until then an older operator misses nothing."""
        up = self.up(now)
        return {"name": self.rec["name"], "up": up, "faded": (not up) and now - self.seen >= FADE_AFTER,
                **({"outdated": True} if autostart and self.outdated() else {})}


class Remote:
    """The board's servers: their records, their channels, the pairing codes
    waiting, the agents' keys, and the questions the board asks a server's
    link. One per board, made at its start; the gate and the routes ask it."""

    def __init__(self, data: Path, clone: Path | None = None, note=None, autostart=False):
        self.data = Path(data)
        # whether agents start by themselves (server.py's AUTOSTART), or a function saying so now: only
        # then is a server whose operator starts none shown as one to pair again
        self._autostart = autostart if callable(autostart) else (lambda: bool(autostart))
        self.clone = Path(clone) if clone is not None else self.data.parent
        self.store = Store(self.data)
        self.note = note or (lambda *a, **k: None)
        self.started = time.time()
        self.records: dict = {}
        self.channels: dict = {}
        # this Mac's own operator: not a paired server, so it has no record; it
        # is let in by its proof with the key in data/operator (mac_proven)
        self.mac = Channel({"id": "this", "name": "This Mac"}, self.started)
        # what marks this process's challenges, so one from an earlier board is never good
        self._mac_mark = secrets.token_bytes(32)
        self._mac_used: dict = {}      # challenge -> when it was used, this Mac's and the servers' alike
        # the operator key of each server forgotten since it was last paired (Store.forgotten), so the
        # answer saying it was forgotten is sealed
        self._forgotten: dict = self.store.forgotten()
        self._codes: dict = {}         # code digest -> {name, ends}
        self._wrong: list = []         # when each wrong code of the last minute came
        self._forgot_until = 0.0       # the door stays open for a forgotten server's operator till then
        self._lock = threading.Lock()
        self._stopping = threading.Event()
        self._keys = self.store.keys()

    # -- the servers
    def reload(self) -> list:
        """Read servers.json again: a new server gets its channel, a removed
        one's goes with its lanes' keys. Answers the server ids known."""
        records = {rec["id"]: rec for rec in self.store.servers()}
        with self._lock:
            self.records = records
            for sid in [sid for sid in self.channels if sid not in records]:
                self._end(self.channels.pop(sid), "this server was removed")
            for sid, rec in records.items():
                if sid in self.channels:
                    self.channels[sid].rec = rec
                else:
                    self.channels[sid] = Channel(rec, self.started)
            stale = [lane for lane, v in self._keys.items() if v["server"] not in records]
            for lane in stale:
                del self._keys[lane]
            if stale:
                self.store.save_keys(self._keys)
        return sorted(records)

    def stop(self) -> None:
        """The board is stopping: every poll goes home and every question
        waiting is answered."""
        self._stopping.set()
        with self._lock:
            for ch in [*self.channels.values(), self.mac]:
                self._end(ch, "the board is stopping")

    def _end(self, ch: Channel, why: str) -> None:
        """Callers hold the lock."""
        for slot in ch.waiting.values():
            slot["answer"] = (400, {"error": why})
            slot["done"].set()
        ch.waiting.clear()
        ch.asks.clear()
        self._wake(ch)

    @staticmethod
    def _wake(ch: Channel) -> None:
        for loop, ev in list(ch.wakers):
            try:
                loop.call_soon_threadsafe(ev.set)
            except RuntimeError:
                pass   # that loop has closed: nobody there to wake

    def server(self, sid: str):
        with self._lock:
            return self.records.get(sid)

    def is_up(self, sid: str) -> bool:
        with self._lock:
            ch = self.channels.get(sid)
            return bool(ch and ch.up(time.time()))

    def status(self, now: float | None = None) -> dict:
        """{id: {name, up, faded}} for every server, what the pages draw. A
        change of up is written to the log here, where it is first seen."""
        now = time.time() if now is None else now
        autostart = bool(self._autostart())
        flips = []
        with self._lock:
            out = {}
            for sid, ch in self.channels.items():
                out[sid] = ch.state(now, autostart)
                if ch.shown is not None and ch.shown != out[sid]["up"]:
                    flips.append((sid, out[sid]["up"]))
                ch.shown = out[sid]["up"]
        for sid, up in flips:
            self.note("remotelink", server=short(sid), up=up)
        return out

    def listing(self, now: float | None = None) -> list:
        """The servers for `facilitator remote list`: never a key or its hash."""
        now = time.time() if now is None else now
        shown = self.status(now)
        with self._lock:
            return [{"id": sid, "name": ch.rec["name"], "up": shown[sid]["up"], "faded": shown[sid]["faded"],
                     "heard": round(ch.seen) if ch.heard else None, "paired": ch.rec.get("paired"),
                     "outdated": bool(shown[sid].get("outdated"))}
                    for sid, ch in sorted(self.channels.items())]

    def machines(self) -> list:
        """Each server as the folder picker's /machines lists a machine."""
        now = time.time()
        with self._lock:
            channels = sorted(self.channels.items())
            out = []
            for sid, ch in channels:
                # the real home, as the operator names its paths
                home = ch.rec.get("top") or ch.rec["home"]
                out.append({"id": sid, "name": ch.rec["name"], "kind": "server", "online": ch.up(now),
                            "top": home, "home": home, "sep": "/",
                            "places": [{"id": "home", "name": home.rstrip("/").rsplit("/", 1)[-1] or home,
                                        "path": home}]})
        return out

    def forget_server(self, sid: str) -> bool:
        """The server off this board: its record, its lanes' keys and its
        channel; its operator key is kept (Store.drop_server), so the answer
        that tells its operator it was forgotten is sealed."""
        if not self.store.drop_server(sid):
            return False
        with self._lock:
            self._forgot_until = time.monotonic() + FORGOT_OPEN
            self._forgotten = self.store.forgotten()
        self.reload()
        self.note("remoteforgot", server=short(sid))
        return True

    def needs_door(self) -> bool:
        """Whether the agent door should listen: a server is paired, a
        pairing code is waiting for one, or a server was forgotten under
        FORGOT_OPEN seconds ago, so its operator hears it is refused and stops."""
        now = time.monotonic()
        with self._lock:
            return (bool(self.records) or any(c["ends"] > now for c in self._codes.values())
                    or now < self._forgot_until)

    # -- pairing
    def new_code(self, name: str) -> str:
        """A pairing code for one server, good once for CODE_LIFE seconds,
        named for the server it will pair. The name is the owner's, given on
        the Mac, and never the server's own: a server could otherwise take
        the name of one already paired and with it that server's record.
        ValueError when there is no name."""
        name = "".join(c for c in (name or "") if c.isprintable()).strip()[:NAME_MAX]
        if not name:
            raise ValueError("a pairing code needs the server's name: "
                             "run facilitator remote pair --name NAME on the Mac")
        code = new_code()
        now = time.monotonic()
        with self._lock:
            self._codes = {h: c for h, c in self._codes.items() if c["ends"] > now}
            while len(self._codes) >= CODES_HELD:
                del self._codes[min(self._codes, key=lambda h: self._codes[h]["ends"])]
            self._codes[code_digest(code)] = {"name": name, "ends": now + CODE_LIFE}
        return code

    def pair(self, typed: str, asked) -> tuple:
        """A server trading a pairing code for its own key: (200, {server,
        name, key, operator_key, files, agents}), or a refusal in plain words.
        operator_key is the key its operator and the board share, new with each
        pairing (a paired server's operator: proofs); agents is what the
        person chose for this Mac at setup, or None. The code goes with
        its first right use; a wrong one counts towards PAIR_TRIES. The
        server's name is the code's, given on the Mac; the host name the
        server sends is not read, and a name already paired is that server,
        paired again with a new key."""
        if not isinstance(asked, dict):
            return 400, {"error": "a pairing names the server's home"}
        home, top = asked.get("home"), asked.get("top")
        if not _place(home) or not _place(top):
            return 400, {"error": "a pairing names the server's home"}
        now = time.monotonic()
        with self._lock:
            self._wrong = [t for t in self._wrong if now - t < 60]
            if len(self._wrong) >= PAIR_TRIES:
                return 429, {"error": "too many wrong codes: wait a minute, then try again"}
            self._codes = {h: c for h, c in self._codes.items() if c["ends"] > now}
            entry = self._codes.pop(code_digest(typed), None) if typed else None
            if entry is None:
                self._wrong.append(now)
                return 401, {"error": "that code is not known or has run out: "
                                      "run facilitator remote pair --name NAME on the Mac for a new one"}
        name = entry["name"]
        key = new_key()
        operator_key = secrets.token_hex(32)
        with self._lock:
            servers = self.store.servers()
            same = next((s for s in servers if s["name"].casefold() == name.casefold()), None)
            if same is not None:
                sid = same["id"]
            else:
                base, taken = slug(name) or "server", {s["id"] for s in servers}
                sid, n = base[:90], 2
                while sid in taken:
                    sid, n = f"{base[:90]}-{n}", n + 1
            rec = {"id": sid, "name": name, "home": home.rstrip("/") or "/", "top": top.rstrip("/") or "/",
                   "key": digest(key), "operator_key": operator_key,
                   "added": (same or {}).get("added") or round(time.time()), "paired": round(time.time())}
            self.store.save_servers([s for s in servers if s["id"] != sid] + [rec])
            self.store.paired_again(sid)
            self._forgotten.pop(sid, None)
        self.reload()
        self.note("remotepaired", server=short(sid), again=same is not None)
        return 200, {"server": sid, "name": name, "key": key, "operator_key": operator_key,
                     "files": bundle(self.clone), "agents": chosen_agents(self.data)}

    def setup_program(self) -> bytes:
        return setup_program(self.clone)

    # -- the operator
    def server_of_key(self, key: str):
        """The server whose own key this is, or None."""
        if not key:
            return None
        h = digest(key)
        with self._lock:
            records = list(self.records.values())
        for rec in records:
            if hmac.compare_digest(rec["key"], h):
                return rec
        return None

    @staticmethod
    def _deliver(ch: Channel, answers) -> None:
        """A poll's answers to the questions they name, which must be this
        server's own. Callers hold the lock."""
        for item in answers[:WAITING_MAX] if isinstance(answers, list) else ():
            if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                continue
            slot = ch.waiting.get(item["id"])
            if slot is None or slot["done"].is_set():
                continue
            if isinstance(item.get("error"), str):
                slot["answer"] = (400, {"error": item["error"][:200]})
            else:
                slot["answer"] = (200, item.get("answer"))
            slot["done"].set()

    def version_of(self, sid: str):
        """The version the server's operator last sent with a poll, or None
        for a server that has sent none (the link program of before the operator)."""
        with self._lock:
            ch = self.channels.get(sid)
            return ch.version if ch is not None else None

    async def poll(self, sid: str, answers, gone: asyncio.Event, hold: float = HOLD, version=None,
                   proven: bool = False):
        """One poll of a server's operator (see _poll); proven when it proved
        itself. None for a server the board does not know."""
        with self._lock:
            ch = self.channels.get(sid)
        if ch is None:
            return None
        return await self._poll(ch, answers, gone, hold, version, proven)

    async def poll_mac(self, answers, gone: asyncio.Event, hold: float = HOLD, version=None):
        """One poll of this Mac's operator, the same poll as a server's."""
        return await self._poll(self.mac, answers, gone, hold, version, True)

    def mac_key(self):
        """The key this Mac's operator and the board share (mac_key), or None."""
        return mac_key(self.data)

    def operator_key(self, sid: str) -> tuple:
        """(the key the server's operator and the board share, whether the
        server was forgotten): for a server paired with one, its record's; for
        one forgotten since it was last paired, the one it had, and True; else
        (None, False)."""
        with self._lock:
            rec = self.records.get(sid)
            if rec is not None:
                return rec.get("operator_key"), False
            held = self._forgotten.get(sid)
        return (held, True) if held is not None else (None, False)

    def _mark(self, made: str, sid: str) -> str:
        text = made if not sid else sid + "\n" + made
        return hmac.new(self._mac_mark, text.encode(), hashlib.sha256).hexdigest()[:32]

    def mac_challenge(self, sid: str = "") -> str:
        """A challenge for the next poll of this Mac's operator, or with sid of
        that server's operator's next call: when it was made, a random part, and
        this process's mark on both and on the server it is for."""
        made = "%d.%s" % (int(time.monotonic()), secrets.token_hex(16))
        return made + "." + self._mark(made, sid)

    def mac_live(self, said: str, nonce: str, sid: str = "") -> bool:
        """Whether a poll's proof header, "CHALLENGE PROOF", and its nonce are of
        the right shape, with a challenge this process handed out for this Mac's
        operator, or with sid for that server's, under CHALLENGE_LIFE seconds ago
        and not used yet: looked at before the call's body is read, so a call
        with none is turned away unread."""
        challenge, _, proof = (said or "").partition(" ")
        if not CHALLENGE_SHAPE.fullmatch(challenge) or not HEX64.fullmatch(proof) \
                or not NONCE_SHAPE.fullmatch(nonce or ""):
            return False
        made, _, mark = challenge.rpartition(".")
        if not hmac.compare_digest(mark, self._mark(made, sid)):
            return False
        if not 0 <= time.monotonic() - int(made.partition(".")[0]) <= CHALLENGE_LIFE:
            return False
        with self._lock:
            return challenge not in self._mac_used

    def _use(self, challenge: str) -> bool:
        """The challenge used up; False when it was already."""
        now = time.monotonic()
        with self._lock:
            self._mac_used = {c: t for c, t in self._mac_used.items() if now - t <= CHALLENGE_LIFE + 1}
            if challenge in self._mac_used:
                return False
            self._mac_used[challenge] = now
        return True

    def mac_proven(self, said: str, nonce: str, body: bytes) -> bool:
        """Whether a poll proves it is this Mac's operator: its challenge is live
        (mac_live) and PROOF is the HMAC over the challenge, the nonce and the
        body, made with the shared key. The challenge is used up by a poll that
        proves itself."""
        if not self.mac_live(said, nonce):
            return False
        challenge, _, proof = said.partition(" ")
        key = self.mac_key()
        if not key or not hmac.compare_digest(poll_proof(key, challenge, nonce, body), proof):
            return False
        return self._use(challenge)

    def server_proven(self, sid: str, said: str, nonce: str, method: str, target: str, body: bytes) -> bool:
        """Whether a call proves it is the operator of the server sid: its
        challenge is live for that server (mac_live) and PROOF is door_proof
        over the challenge, the nonce, the call and the body, made with the
        server's operator key. The challenge is used up by a call that proves
        itself, so a call made again is refused."""
        if not self.mac_live(said, nonce, sid):
            return False
        challenge, _, proof = said.partition(" ")
        key, gone = self.operator_key(sid)
        if not key or gone or not hmac.compare_digest(door_proof(key, challenge, nonce, method, target, body), proof):
            return False
        return self._use(challenge)

    def nudge_mac(self) -> None:
        """Something the answer to this Mac's operator's poll carries besides
        its questions has changed (a lane became wanted): the poll held now
        goes home at once with its answer, or the next one does when none is
        held."""
        with self._lock:
            self.mac.nudged = True
            self._wake(self.mac)

    def nudge(self, sid: str) -> None:
        """The same for a server's operator: one of its lanes became wanted."""
        with self._lock:
            ch = self.channels.get(sid)
            if ch is not None:
                ch.nudged = True
                self._wake(ch)

    def agents_on(self) -> list:
        """The servers whose operator, by its last poll, starts agents and is
        connected now: the ones whose wanted lanes the board looks for."""
        now = time.time()
        with self._lock:
            return sorted(sid for sid, ch in self.channels.items() if ch.up(now) and ch.starts())

    def starts_agents(self, sid: str) -> bool:
        """Whether the server's operator, by its last poll, starts agents (Channel.starts)."""
        with self._lock:
            ch = self.channels.get(sid)
            return bool(ch and ch.starts())

    def mac_operator(self, now: float | None = None) -> dict:
        """What the machines list says of this Mac's operator: whether it is
        connected and which version it last sent."""
        now = time.time() if now is None else now
        with self._lock:
            return {"connected": self.mac.up(now), "version": self.mac.version}

    async def _poll(self, ch: Channel, answers, gone: asyncio.Event, hold: float, version, proven: bool = False):
        """One poll of a server's operator, on the board's loop: its answers are
        handed in, then it waits up to hold seconds for questions and takes
        away up to ASKS_MAX of them. Answers the questions, or [] when none
        came. proven: the poll proved itself, which the channel keeps."""
        loop = asyncio.get_running_loop()
        ev = asyncio.Event()
        with self._lock:
            self._deliver(ch, answers)
            if isinstance(version, str) and VERSION_SHAPE.fullmatch(version):
                ch.version = version
            ch.proven = bool(proven)
            ch.held += 1
            ch.seen = time.time()
            ch.heard = True
            ch.wakers.add((loop, ev))
        try:
            ends = loop.time() + max(0.0, min(hold, HOLD))
            while True:
                with self._lock:
                    # cleared under the lock, before the look: a question that
                    # lands after the look wakes this, one before it is seen
                    ev.clear()
                    if ch.asks:
                        taken, ch.asks = ch.asks[:ASKS_MAX], ch.asks[ASKS_MAX:]
                        return taken
                    if ch.nudged:
                        ch.nudged = False
                        return []
                left = ends - loop.time()
                if left <= 0 or gone.is_set() or self._stopping.is_set():
                    return []
                waits = [asyncio.ensure_future(ev.wait()), asyncio.ensure_future(gone.wait())]
                try:
                    await asyncio.wait(waits, timeout=left, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    for w in waits:
                        w.cancel()
        finally:
            with self._lock:
                ch.held -= 1
                ch.seen = time.time()
                ch.wakers.discard((loop, ev))

    def ask(self, sid: str, op: str, *args, timeout: float = ASK_TIMEOUT) -> tuple:
        """One question for a server's operator, from a worker thread: (200,
        answer) or (400, {error}) in plain words. Never anything but OPS, and
        its words only as text."""
        if op not in OPS:
            return 400, {"error": "a server is never asked that"}
        with self._lock:
            ch = self.channels.get(sid)
        if ch is None:
            return 400, {"error": "no such machine"}
        return self._ask(ch, op, args, timeout)

    def _ask(self, ch: Channel, op: str, args, timeout: float) -> tuple:
        with self._lock:
            name = ch.rec["name"]
            if not ch.up(time.time()):
                return 400, {"error": name + " is not connected"}
            if len(ch.waiting) >= WAITING_MAX:
                return 429, {"error": name + " has too many questions waiting, try again shortly"}
            ch.count += 1
            qid = f"{ch.count}-{secrets.token_hex(4)}"
            slot = {"done": threading.Event(), "answer": None}
            ch.waiting[qid] = slot
            ch.asks.append({"id": qid, "op": op, "args": [str(a) for a in args]})
            self._wake(ch)
        got = slot["done"].wait(timeout)
        with self._lock:
            ch.waiting.pop(qid, None)
            ch.asks = [a for a in ch.asks if a["id"] != qid]
        if not got or slot["answer"] is None:
            return 400, {"error": name + " took too long to answer"}
        return slot["answer"]

    def list_dirs(self, sid: str, path: str, base: str) -> tuple:
        status, answer = self.ask(sid, "dirs", path, base)
        if status != 200:
            return status, answer
        kept = clean_listing(answer)
        if kept is None:
            return 400, {"error": "the server's answer could not be read"}
        return 200, {"machine": sid, **kept}

    def make_dir(self, sid: str, path: str, name: str) -> tuple:
        status, answer = self.ask(sid, "mkdir", path, name)
        if status != 200:
            return status, answer
        kept = clean_made(answer)
        return (200, kept) if kept is not None else (400, {"error": "the server's answer could not be read"})

    def describe(self, sid: str, path: str) -> tuple:
        status, answer = self.ask(sid, "describe", path)
        if status != 200:
            return status, answer
        kept = clean_described(answer)
        return (200, kept) if kept is not None else (400, {"error": "the server's answer could not be read"})

    # -- the agents' keys
    def mint(self, lane: str, sid: str, operator: bool = False) -> str:
        """A new key for the lane, which ends the lane's earlier one. operator:
        it is for the server's operator, which the record marks (by), and it is
        bound to the server's key of this pairing (pairing, that key's SHA-256),
        so pairing the server again ends it (lane_entry)."""
        key = new_key()
        with self._lock:
            entry = {"hash": digest(key), "server": sid, "ts": round(time.time())}
            if operator:
                rec = self.records.get(sid) or {}
                entry.update(by="operator", pairing=rec.get("key") or "")
            self._keys[lane] = entry
            self.store.save_keys(self._keys)
        return key

    def lane_entry(self, key: str):
        """(lane, server id, whether it is the server's operator's key) for an
        agent key, or None: for a key of no lane, of a server the board no longer
        knows, or bound to a pairing of its server that a later one replaced."""
        if not key:
            return None
        h = digest(key)
        with self._lock:
            items = list(self._keys.items())
            records = dict(self.records)
        for lane, v in items:
            if hmac.compare_digest(v["hash"], h) and v["server"] in records:
                bound = v.get("pairing")
                if bound is not None and not (isinstance(bound, str) and bound
                                              and hmac.compare_digest(bound, records[v["server"]]["key"])):
                    return None
                return lane, v["server"], v.get("by") == "operator"
        return None

    def lane_of(self, key: str):
        """(lane, server id) for an agent key, or None (lane_entry)."""
        found = self.lane_entry(key)
        return found[:2] if found is not None else None

    def forget(self, lane: str) -> None:
        with self._lock:
            if self._keys.pop(lane, None) is not None:
                self.store.save_keys(self._keys)


# ---- which lane a join asks for -------------------------------------------------------------

def _within(path: str, root: str) -> bool:
    root = root.rstrip("/") or "/"
    return path == root or path.startswith(root + "/") or root == "/"


def resolve_lane(projects: list, path=None, name=None, git=None) -> tuple:
    """The lanes of one server a join can mean, as the helper on the Mac picks
    a lane: by id or name when one is named, else the project folder holding
    the path (the deepest), else a project of the same git repository.
    Answers (matches, the status for none)."""
    if name is not None:
        exact = [p["id"] for p in projects if p["id"] == name]
        if exact:
            return exact, "project_unknown"
        folded = name.casefold()
        return sorted({p["id"] for p in projects
                       if p["id"].casefold() == folded or str(p.get("name", "")).casefold() == folded}), "project_unknown"
    if not path:
        return [], "path_missing"
    holding = [p for p in projects if isinstance(p.get("dir"), str) and _within(path, p["dir"])]
    if holding:
        depth = max(len(p["dir"].rstrip("/")) for p in holding)
        return sorted(p["id"] for p in holding if len(p["dir"].rstrip("/")) == depth), "project_unknown"
    if git:
        same = sorted(p["id"] for p in projects if p.get("git") and p["git"] == git)
        if same:
            return same, "project_unknown"
    return [], "project_unknown"


def presence_status(presence: dict) -> str:
    """ready, or why a second listener should keep away, by the same rules the
    helper on the Mac reads off /state."""
    if presence.get("busy"):
        return "claim_held"
    if presence.get("listening") or presence.get("gap", 1e9) < 60:
        return "listener_present"
    return "ready"


# ---- the gate -----------------------------------------------------------------------------------

def _bearer(scope) -> str:
    for name, value in scope.get("headers") or ():
        if name.lower() == b"authorization":
            text = value.decode("latin-1").strip()
            if text[:7].lower() == "bearer ":
                return text[7:].strip()
            return ""
    return ""


async def _reply(send, status: int, payload, ctype: bytes = b"application/json") -> None:
    body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", ctype), (b"cache-control", b"no-store"),
                            (b"x-content-type-options", b"nosniff"),
                            (b"content-length", str(len(body)).encode()), (b"connection", b"close")]})
    await send({"type": "http.response.body", "body": body})


async def _read_body(receive, cap: int, wait: float = 10.0):
    body = bytearray()
    loop = asyncio.get_running_loop()
    deadline = loop.time() + wait
    while True:
        try:
            event = await asyncio.wait_for(receive(), timeout=max(0.0, deadline - loop.time()))
        except asyncio.TimeoutError:
            return None
        if event["type"] != "http.request":
            return None
        body.extend(event.get("body", b""))
        if len(body) > cap:
            return None
        if not event.get("more_body"):
            return bytes(body)


async def _watch_gone(receive, gone: asyncio.Event) -> None:
    """Reads the request channel, its body already taken, until the peer
    goes away."""
    try:
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                gone.set()
                return
    except asyncio.CancelledError:
        raise
    except Exception:
        gone.set()


def _json(raw):
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


REFUSAL_WINDOW = 5.0     # seconds: one refusal line per reason and route per window


async def serve_poll(scope, receive, send, poll, unknown: str, proven=None, extra=None, screen=None,
                     found=None) -> None:
    """One operator's poll as the board answers it, the same for a paired
    server (through the agent door) and for this Mac's own (on the board's own
    port): the body's answers and version go to poll, a coroutine taking
    (answers, gone, hold, version), and the questions it returns go back.
    For this Mac's operator, screen says, before the body is read, whether the
    poll may be one that proves itself, and proven takes the raw body and says
    whether it did; one that did not is refused with unknown and nothing in it
    is read. extra gives more fields for the answer and the refusal; found, a
    coroutine function, more fields for the answer alone, read once the poll
    has ended."""
    if screen is not None and not screen():
        await _reply(send, 401, {"error": unknown, **(extra() if extra else {})})
        return
    raw = await _read_body(receive, POLL_BODY_MAX, wait=30.0)
    if raw is not None and proven is not None and not proven(raw):
        await _reply(send, 401, {"error": unknown, **(extra() if extra else {})})
        return
    said = _json(raw)
    if raw is None or not isinstance(said, dict):
        await _reply(send, 400, {"error": "a poll carries its answers as JSON"})
        return
    query = parse_qs(scope.get("query_string", b"").decode("latin-1"))
    try:
        hold = float((query.get("hold") or [HOLD])[0])
    except ValueError:
        hold = HOLD
    if not math.isfinite(hold):
        hold = HOLD
    gone = asyncio.Event()
    watcher = asyncio.ensure_future(_watch_gone(receive, gone))
    try:
        asks = await poll(said.get("answers"), gone, hold, said.get("version"))
    finally:
        watcher.cancel()
    if asks is None:
        await _reply(send, 401, {"error": unknown, **(extra() if extra else {})})
        return
    await _reply(send, 200, {"asks": asks, **((await found()) if found else {}), **(extra() if extra else {})})


class RemoteGate:
    """Every request that came through the agent door, decided here before
    any route sees it. A request on the board's own ports passes to app
    untouched; one from the door that is let through goes to routes, the
    board's bare routes, never through the phone's gate or the Mac's.

    board is the server's side of it: board.remote (the Remote, or None when
    the board keeps no servers), board.projects(server id), board.presence
    (lane), board.box_lane(box), board.first_name() (the first word of the
    profile's name, or None), board.operator_join(lane) (ready, or why the
    server's operator may not take the lane), board.lane_cards(lane) (the
    lane's own cards, as the operator reads them) and board.wanted(server id)
    (that server's wanted lanes), each taking the board's lock itself, and
    board.log(kind, **fields), and board.agent_joined(lane) (an agent's own
    join, from a terminal there, got the lane's key). A line names a route and
    a reason, never a key, a code or an address. A request made with the key of
    a server's operator reaches the routes marked so (operator, in
    facilitator.remote), which the board counts as the operator's and not an
    agent's in a terminal. A request that names a server the board shares an
    operator key with, and carries a nonce, gets its answer sealed with that
    key, whoever gives it (a paired server's operator: proofs)."""

    def __init__(self, app, board, routes=None):
        self.app = app
        self.routes = routes if routes is not None else app
        self.board = board
        self._noted: dict = {}

    def _refuse_note(self, route: str, reason: str) -> None:
        try:
            now = time.monotonic()
            # a route outside the door's own is named as other, so nothing the
            # request made up reaches the file
            route = route if route in KNOWN_ROUTES else "other"
            name = reason + " " + route
            window = self._noted.get(name)
            if window is not None and now - window[0] < REFUSAL_WINDOW:
                window[1] += 1
                return
            if len(self._noted) > 64:
                self._noted.clear()
            self._noted[name] = [now, 0]
            self.board.log("remoterefused", route=route, reason=reason,
                           folded=(window[1] if window else 0) or None)
        except Exception:
            pass

    async def _in_thread(self, fn, *args):
        return await asyncio.get_running_loop().run_in_executor(None, fn, *args)

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or tuple(scope.get("server") or ()) != SERVER_MARK:
            await self.app(scope, receive, send)
            return
        path, method = scope.get("path", ""), scope.get("method", "")
        remote = self.board.remote
        if remote is None:
            await _reply(send, 503, {"error": "this board keeps no servers"})
            return
        key = _bearer(scope)
        # a call of a paired server's operator names its server: every answer to it is sealed with that
        # server's operator key, and one forgotten a moment ago is told so in a sealed answer
        named = header_of(scope, SERVER_HEADER)
        nonce = header_of(scope, NONCE_HEADER)
        sealing = None
        if named:
            sealing, gone = remote.operator_key(named) if LANE_ID.fullmatch(named) and NONCE_SHAPE.fullmatch(nonce) \
                else (None, False)
            if sealing:
                send = _sealing(send, sealing, nonce, method, target_of(scope))
            if gone:
                self._refuse_note(path, "forgotten")
                await _reply(send, 401, {"error": "this server was forgotten: pair it again", "forgotten": True})
                return
        if (method, path) == ("GET", "/remote/setup"):
            # the setup program alone needs no key: it is the skill's own
            # code, the same for everyone, and holds nothing of the board's
            try:
                text = await self._in_thread(remote.setup_program)
            except OSError:
                await _reply(send, 503, {"error": "the setup program is missing from the board"})
                return
            await _reply(send, 200, text, b"text/x-python; charset=utf-8")
            return
        if (method, path) == ("POST", "/remote/pair"):
            await self._pair(receive, send, remote, key)
            return
        if (method, path) in (("POST", "/remote/link"), ("POST", "/remote/join")):
            if named:
                # the server's operator, proving itself with no key sent
                rec = remote.server(named) if sealing else None
                if rec is None:
                    self._refuse_note(path, "key")
                    await _reply(send, 401, {"error": "this server's key is not known: pair it again"})
                    return
                await self._proven(scope, receive, send, remote, rec, path)
                return
            rec = remote.server_of_key(key)
            if rec is None:
                self._refuse_note(path, "key")
                await _reply(send, 401, {"error": "this server's key is not known: pair it again"})
                return
            if path == "/remote/link":
                if rec.get("operator_key"):
                    # this server's operator proves itself; its key sent as a bearer is someone else's poll
                    self._refuse_note(path, "bearer")
                    await _reply(send, 403, {"error": "this server's operator proves itself and never sends its key"})
                    return
                await self._link(scope, receive, send, remote, rec)
            else:
                raw = await _read_body(receive, JOIN_BODY_MAX)
                asked = _json(raw)
                if isinstance(asked, dict) and asked.get("operator") is True:
                    self._refuse_note(path, "bearer")
                    await _reply(send, 403, {"error": "the operator's join proves itself and never sends the server's key"})
                    return
                await self._join(asked, send, remote, rec, operator=False)
            return
        held = remote.lane_entry(key)
        if held is None or (named and held[1] != named):
            self._refuse_note(path, "key")
            await _reply(send, 401, {"error": "this key is not known: join again"})
            return
        lane, sid, by_operator = held
        rule = AGENT_ROUTES.get((method, path))
        if rule is None:
            self._refuse_note(path, "route")
            await _reply(send, 403, {"error": "an agent on a server may not use this"})
            return
        query = parse_qs(scope.get("query_string", b"").decode("latin-1"), keep_blank_values=True)
        if rule == "lane":
            presence = await self._in_thread(self.board.presence, lane)
            await _reply(send, 200, {"owner": lane, "server": sid, **presence})
            return
        if rule == "cards":
            await _reply(send, 200, await self._in_thread(self.board.lane_cards, lane))
            return
        if rule == "own":
            ok = True   # the route reads the lane it is handed and nothing else
        elif rule == "owner":
            ok = query.get("owner") == [lane]
        else:
            boxes = query.get("box") or []
            ok = len(boxes) == 1 and await self._in_thread(self.board.box_lane, boxes[0]) == lane
        if not ok:
            self._refuse_note(path, "lane")
            await _reply(send, 403, {"error": "this key is for another project"})
            return
        door = {"lane": lane, "server": sid, **({"operator": True} if by_operator else {})}
        await self.routes({**scope, "facilitator.remote": door}, receive, send)

    async def _pair(self, receive, send, remote, typed):
        raw = await _read_body(receive, PAIR_BODY_MAX)
        status, answer = await self._in_thread(remote.pair, typed, _json(raw))
        if status != 200:
            self._refuse_note("/remote/pair", "code" if status in (401, 429) else "body")
        await _reply(send, status, answer)

    async def _link(self, scope, receive, send, remote, rec):
        """The poll of a server's operator of before the proofs, with the
        server's key as a bearer: answered its questions, and never wanted."""
        async def poll(answers, gone, hold, version):
            return await remote.poll(rec["id"], answers, gone, hold, version)
        await serve_poll(scope, receive, send, poll, "this server's key is not known: pair it again")

    async def _proven(self, scope, receive, send, remote, rec, path):
        """A call of the server's operator that proves itself (a paired
        server's operator: proofs): its poll, answered with the server's
        wanted lanes once its version starts agents, or its join, which is the
        operator's. One with no live challenge is turned away with a new one
        before its body is read, and one whose proof does not check with a new
        one too; the answer is sealed (__call__)."""
        sid = rec["id"]
        said = header_of(scope, PROOF_HEADER)
        nonce = header_of(scope, NONCE_HEADER)
        method, target = scope.get("method", ""), target_of(scope)
        refusal = "this server's operator did not prove itself"

        def challenge():
            return {"challenge": remote.mac_challenge(sid)}

        if path == "/remote/link":
            async def poll(answers, gone, hold, version):
                return await remote.poll(sid, answers, gone, hold, version, proven=True)

            async def found():
                # the lanes whose agent the server's operator is to start, only for one that starts agents:
                # the version its poll just sent says so
                if not remote.starts_agents(sid):
                    return {}
                return {"wanted": await self._in_thread(self.board.wanted, sid)}
            await serve_poll(scope, receive, send, poll, refusal,
                             screen=lambda: remote.mac_live(said, nonce, sid),
                             proven=lambda raw: remote.server_proven(sid, said, nonce, method, target, raw),
                             extra=challenge, found=found)
            return
        if not remote.mac_live(said, nonce, sid):
            await _reply(send, 401, {"error": refusal, **challenge()})
            return
        raw = await _read_body(receive, JOIN_BODY_MAX)
        if raw is None or not remote.server_proven(sid, said, nonce, method, target, raw):
            self._refuse_note(path, "proof")
            await _reply(send, 401, {"error": refusal, **challenge()})
            return
        await self._join(_json(raw), send, remote, rec, operator=True)

    async def _join(self, asked, send, remote, rec, operator: bool):
        """A join: the agent's own, with the server's key (operator False), or
        the server's operator's, proven (operator True)."""
        if not isinstance(asked, dict):
            await _reply(send, 400, {"error": "a join names a path or a board"})
            return
        path, name, git = (asked.get(k) if isinstance(asked.get(k), str) else None for k in ("path", "board", "git"))
        projects = await self._in_thread(self.board.projects, rec["id"])
        matches, problem = resolve_lane(projects, path, name, git)
        if len(matches) != 1:
            status = "ambiguous" if matches else problem
            self.board.log("remotejoin", server=short(rec["id"]), status=status)
            await _reply(send, 200, {"status": status, "matches": matches,
                                     "available": sorted(p["id"] for p in projects)})
            return
        lane = matches[0]
        presence = await self._in_thread(self.board.presence, lane)
        # the server's operator takes its lane unless an agent in a terminal holds it: a claim it finds is
        # its own from before a restart or a pairing again (operator_join); an agent's join keeps away
        # from any listener or claim, as before
        status = await self._in_thread(self.board.operator_join, lane) if operator else presence_status(presence)
        self.board.log("remotejoin", server=short(rec["id"]), status=status, operator=operator or None)
        answer = {"status": status, "owner": lane, "server": rec["name"]}
        if status == "claim_held":
            answer["box"] = presence.get("busy")
        if status == "ready":
            answer["key"] = remote.mint(lane, rec["id"], operator=operator)
            if not operator:
                # an agent in a terminal there has the lane now, before its first listen: the server's
                # operator keeps away from it for the board's 15 minutes, as on this Mac
                await self._in_thread(self.board.agent_joined, lane)
            # the first word of the name in the owner's profile, the one
            # thing of it an agent here is given, and none for no name
            name = await self._in_thread(self.board.first_name)
            if name:
                answer["name"] = name
        await _reply(send, 200, answer)
