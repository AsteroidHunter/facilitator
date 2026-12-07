#!/usr/bin/env python3
"""Bring this server up to date from the person's board, with no new pairing.

The person runs it here, logged in to this server by hand, in one of two ways.
The first time, with the line `facilitator remote update --name NAME` prints
on the Mac (the same kind of line as the one for pairing):

    curl -fsS --noproxy '*' http://ADDRESS:8870/remote/update | python3 -c "CHECK" http://ADDRESS:8870 SHA256

where CHECK runs this program only when its SHA-256 is the SHA256 after it,
the one the Mac printed. After that the update is on this server, and

    python3 ~/.facilitator/operator/agent_operator.py update

(or this file, run by its path) does the same with no line: the board is then
the one in remote.json. It needs no code and makes no key. It proves it holds
operator.key, the key pairing wrote here and the board keeps, never sending it
(POST /remote/update at the board's agent door, proven as the operator's join
is), and acts on no answer that does not carry the board's seal made with that
key. The answer is the files a pairing hands out, the SHA-256 of them, the
agents the Mac's setup chose and the oldest python3 they run on.

What it does, in order, and what it prints for each:

  Checking your board for updates. The files are taken only when the seal
  checks and their SHA-256 is the one the board names (and, for the first run,
  the one written in this program, FILES_SHA256, which the line's SHA-256
  covers). Every .py file must compile on this server's python3, and the
  operator's modules must import on it, in a python3 of its own, before
  anything here is touched. If every file is as the board has it, it says so
  and stops.

  It builds the new copy beside the running one (skill.new, operator.new in
  ~/.facilitator), never writing into the folders that run. A Node or an agent
  copy whose pin changed is downloaded into the new folder first, by the new
  copy's own code; one that did not is moved over at the switch. A download
  that fails stops the update with nothing changed, unless this server had no
  working copy of it to lose.

  It switches once no agent is in the middle of a turn, running a worker or
  waiting for the person's OK, read from agents.json in the operator's folder
  (the operator keeps it there on a server, not in the Mac's place), and once
  the operator's own fresh word (quiet.json in ~/.facilitator) does not say a
  background command, a request for the OK or anything else of its agents
  runs. An operator from before version 59 writes no word on a server, so for
  the update that replaces it only the record counts. Until then it says what
  it waits on. It stops the operator (which ends
  its agents between turns), swaps the folders, and starts the new operator,
  which brings the agents back on their conversations. Only the skill, when
  only the skill, runbook or docs changed: it is swapped at once and the
  operator is left alone. The person may log out while it waits: it ignores
  the hang-up, and what it says goes on in update.log.

  It keeps operator.key and server.key (never touched), lanes/, handoffs/,
  attachments/ (the files downloaded for its agents), agents.json, Node and the
  agent copies of the pins the new files name, and whatever else the operator
  left in its folder. If the new operator does not start, the old one is put
  back. On any failure it says so in plain words, exits 1 and has changed
  nothing.

Runs on python3 3.7 and newer, standard library only."""

import fcntl
import hashlib
import hmac
import http.client
import json
import os
import re
import secrets
import shlex
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

TOP_NAME = ".facilitator"
OPERATOR_NAME = "operator"             # its folder in ~/.facilitator, and the skill's
SKILL_NAME = "skill"
OPERATOR_DIR = "app/agent_operator/"   # where the board's checkout keeps the operator's files
AGENT_NAMES = "app/agent_names.py"     # put flat beside them
TARGET = "/remote/update"
KEY_FILE = "operator.key"
LOCK_FILE = "update.lock"
LOG_FILE = "update.log"
SERVER_HEADER = "X-Facilitator-Server"
NONCE_HEADER = "X-Facilitator-Nonce"
PROOF_HEADER = "X-Facilitator-Operator"
SEAL_HEADER = "X-Facilitator-Seal"
KEY_SHAPE = re.compile(r"[0-9a-f]{64}")
CHALLENGE_SHAPE = re.compile(r"[0-9]{1,15}\.[0-9a-f]{32}\.[0-9a-f]{32}")
SERVER_SHAPE = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
BOARD_SHAPE = re.compile(r"https?://(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?")
PIN_CHARS = 16                         # the first digits of a lockfile's SHA-256 that name an agent copy's folder
ASK_SECONDS = 60                       # for one call to the board, the files included
ANSWER_MAX = 32 * 1024 * 1024          # bytes of the board's answer
SAID_LIMIT = 200                       # characters of a board's refusal that are printed
WAIT_POLL = 3                          # seconds between looks at the agents while waiting
STOP_SECONDS = 90                      # for the operator's own stop, which waits for its agents to end
CONNECT_WAIT = 15                      # seconds the new operator is given to reach the board before this says so
LOG_MAX = 256 * 1024
OPERATOR_LOG_FILE = re.compile(r"operator-(\d{8})(?:\.(\d+))?\.log")   # a day's file of the operator's log (agent_operator.LOG_FILE)
LOG_TAIL = 64 * 1024                   # bytes from the end of that file that are read for its last line
QUIET_FILE = "quiet.json"              # in ~/.facilitator: the operator's word that nothing of its agents runs
QUIET_FRESH = 20                       # seconds the word counts as the running operator's current one
# what at_work names when only the operator's word says something of its agents runs
BACKGROUND = "a background command or a request for your OK"
# the files without which what is built is not an operator
REQUIRED = tuple(OPERATOR_DIR + name for name in (
    "agent_operator.py", "board.py", "folders.py", "acp.py", "agents.py", "cards.py", "lanes.py", "fetch.py",
    "door.py", "node.json", "update.py")) + (AGENT_NAMES,)
# the modules the operator imports, which must import on this python3 before it is switched to
MODULES = ("agent_operator", "board", "folders", "acp", "agents", "cards", "lanes", "fetch", "door", "agent_names")
# what a swap leaves in the operator's old folder behind: code and the pins, which the new files replace,
# and what a server's folder never keeps over
NOT_CARRIED = ("remote.json", "node.json", "agents", "__pycache__")
# the SHA-256 of the files the board hands out, which the board writes in here as its door hands this
# program out. The line `facilitator remote update` prints carries the SHA-256 of this program, so one
# that runs from that line has files to match; one run from the operator's folder has none written here
FILES_SHA256 = ""

# no proxy, ever: a proxy named in this account's settings would be handed the proof and the answer
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ESCAPES = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b.?")
LOG = {"path": None}


class Stop(Exception):
    """A step that cannot go on: its lines are printed, and nothing was changed."""

    def __init__(self, *lines):
        Exception.__init__(self, " ".join(lines))
        self.lines = lines


class Unreachable(Exception):
    """The board's door did not answer."""


# ---- what is said ---------------------------------------------------------------------

def write_log(line):
    path = LOG["path"]
    if path is None:
        return
    try:
        if path.exists() and path.stat().st_size > LOG_MAX:
            os.replace(str(path), str(path) + ".1")
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + line + "\n")
    except OSError:
        pass


def say(*lines):
    """Each line to the terminal and to update.log. When the terminal is gone (the person logged out
    while this waited) the lines go on in the log alone and this goes on."""
    for line in lines:
        write_log(line)
        try:
            print(line, flush=True)
        except (OSError, ValueError):
            try:
                gone = os.open(os.devnull, os.O_WRONLY)
                os.dup2(gone, 1)
                os.dup2(gone, 2)
                os.close(gone)
            except OSError:
                pass


def printable(text):
    """Text from an answer, safe to print: its terminal escape sequences removed, then only printable
    characters kept (no line breaks), and no more than SAID_LIMIT of them."""
    text = ESCAPES.sub("", str(text))
    return "".join(c for c in text if c.isprintable())[:SAID_LIMIT].strip()


def python_words():
    return "python3 %d.%d.%d" % tuple(sys.version_info[:3])


def count_words(n, one, many):
    return "%d %s" % (n, one if n == 1 else many)


# ---- the proof and the seal, as the board makes them (board.py: door_proof, answer_seal) ----------

def _mac(secret, *parts):
    return hmac.new(secret.encode(), "\n".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()


def door_proof(secret, challenge, nonce, method, target, body):
    return _mac(secret, "facilitator-server-operator", challenge, nonce, method, target,
                hashlib.sha256(body or b"").hexdigest())


def answer_seal(secret, nonce, method, target, status, body):
    return _mac(secret, "facilitator-board-answer", nonce, method, target, str(int(status)),
                hashlib.sha256(body or b"").hexdigest())


def sealed(secret, nonce, method, target, status, body, seal):
    """Whether the seal on an answer is the board's for this call, made with the shared key."""
    if not secret or not isinstance(seal, str) or not KEY_SHAPE.fullmatch(seal.strip()):
        return False
    return hmac.compare_digest(answer_seal(secret, nonce, method, target, status, body), seal.strip())


def _json(raw):
    try:
        return json.loads(raw)
    except ValueError:
        return None


def post(board, server, secret, challenge, body, seconds):
    """One call at the board's door: no key is sent; the call names its server and, given a challenge,
    proves it holds the shared key over it. (status, answer, sealed): answer is None unless the board's
    seal on it checked. Unreachable when nothing answers, or its answer is cut off on its way."""
    data = json.dumps(body).encode()
    nonce = secrets.token_hex(16)
    headers = {"Content-Type": "application/json", NONCE_HEADER: nonce, SERVER_HEADER: server}
    if challenge:
        headers[PROOF_HEADER] = challenge + " " + door_proof(secret, challenge, nonce, "POST", TARGET, data)
    request = urllib.request.Request(board.rstrip("/") + TARGET, data=data, method="POST", headers=headers)
    try:
        try:
            with OPENER.open(request, timeout=seconds) as response:
                status, raw, head = response.status, response.read(ANSWER_MAX + 1), response.headers
        except urllib.error.HTTPError as refused:
            with refused:
                status, raw, head = refused.code, refused.read(ANSWER_MAX + 1), refused.headers
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as problem:
        reason = getattr(problem, "reason", problem)
        raise Unreachable(getattr(reason, "strerror", None) or type(reason).__name__)
    if len(raw) > ANSWER_MAX or not sealed(secret, nonce, "POST", TARGET, status, raw,
                                           head.get(SEAL_HEADER) if head is not None else None):
        return status, None, False
    return status, _json(raw), True


def proven_post(board, server, secret, body, seconds):
    """post for a call that has no challenge yet: asked for first, by the call with no proof, which the
    board turns away with a challenge in a sealed answer; made again, proven over it."""
    status, said, ok = post(board, server, secret, None, body, seconds)
    given = said.get("challenge") if ok and status == 401 and isinstance(said, dict) else None
    if not (isinstance(given, str) and CHALLENGE_SHAPE.fullmatch(given)):
        return status, said, ok
    return post(board, server, secret, given, body, seconds)


# ---- this server's files ---------------------------------------------------------------

def safe_rel(rel):
    """A file of the skill's, by a path that stays inside its folder."""
    if not isinstance(rel, str) or not rel:
        return False
    parts = Path(rel).parts
    return bool(parts) and not Path(rel).is_absolute() and all(p not in ("", ".", "..") for p in parts)


def mode_of(rel):
    return 0o700 if rel.endswith((".py", "/scripts/onboard")) else 0o600


def placed(rel, skill, operator):
    """Where a file of the board's bundle lives on a server: the operator's, flat in its folder, or the skill's."""
    if rel.startswith(OPERATOR_DIR):
        return operator / rel[len(OPERATOR_DIR):]
    if rel == AGENT_NAMES:
        return operator / "agent_names.py"
    return skill / rel


def private_write(path, text, mode=0o600):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(str(tmp), mode)
    os.replace(str(tmp), str(path))


def read_text(path):
    try:
        return path.read_bytes().decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def version_of(operator):
    """The operator's version, as its agent_operator.py names it, or "?" ."""
    text = read_text(operator / "agent_operator.py") or ""
    found = re.search(r'^VERSION = "([0-9]+)"', text, re.M)
    return found.group(1) if found else "?"


def operator_class(rel):
    return rel.startswith(OPERATOR_DIR) or rel == AGENT_NAMES


def mid_turn(folder):
    """The lanes of the agents the record in this folder says are in the middle of work: running, with a
    turn open on a card (which a request for the person's OK holds open), a worker running, workers a quit
    cut off, a turn of a message with no card open (no_card_turns), or a handoff under way (winding: its
    workers paused for it; or writing: its turn). The same
    rule as lanes.mid_turn, which the operator's own
    folder holds in a version this may be run before; it reads agents.json in the OPERATOR's folder,
    where a server keeps it."""
    try:
        data = json.loads((Path(folder) / "agents.json").read_text())
    except (OSError, ValueError):
        return []
    items = data.get("agents") if isinstance(data, dict) else None
    found = []
    for e in items or []:
        if not isinstance(e, dict) or not isinstance(e.get("lane"), str) or e.get("state") != "running":
            continue
        marks = e.get("handoff")
        writing = isinstance(marks, dict) and marks.get("stage") in ("winding", "writing")
        if e.get("working") or e.get("workers") or e.get("cut_off_workers") or e.get("no_card_turns") or writing:
            found.append(e["lane"])
    return found


def not_quiet(top, pid):
    """Whether the operator that runs now, as pid, says in its own fresh word (quiet.json, written every few seconds
    from what its agents run, as agent_operator.write_quiet makes it) that something of them runs: a background
    command, a request for the person's OK, a turn's last steps. A word that is missing, stale or another
    operator's says nothing, and the record alone is gone by then (agent_operator.not_quiet's rule)."""
    try:
        said = json.loads((Path(top) / QUIET_FILE).read_text())
    except (OSError, ValueError):
        return False
    if not isinstance(said, dict) or said.get("pid") != pid or said.get("quiet") is not False:
        return False
    when = said.get("t")
    return isinstance(when, (int, float)) and not isinstance(when, bool) and 0 <= time.time() - when <= QUIET_FRESH


def holder(top):
    """The pid of the operator that runs now, or None, read off its lock as the operator reads it."""
    try:
        fd = os.open(str(top / "operator.lock"), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        return None
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            try:
                return int(os.pread(fd, 32, 0).decode().strip() or 0) or -1
            except (OSError, ValueError):
                return -1
        fcntl.flock(fd, fcntl.LOCK_UN)
        return None
    finally:
        os.close(fd)


def folder_digest(folder, *more):
    """A SHA-256 of what the operator's folder holds as code (its .py files, node.json, remote.json) and of the
    files named in more, to see that nothing replaced them while an update waited."""
    digest = hashlib.sha256()
    try:
        for path in sorted(Path(folder).glob("*")):
            if path.is_file() and (path.suffix == ".py" or path.name in ("node.json", "remote.json")):
                digest.update(path.name.encode() + b"\0" + path.read_bytes() + b"\0")
        for path in more:
            digest.update(b"\1" + Path(path).read_bytes())
    except OSError:
        pass
    return digest.hexdigest()


# ---- the work run in a python3 of its own, from the NEW folder --------------------------------

def here():
    return Path(__file__).resolve().parent


def check_imports():
    """--check-imports: every module the operator imports, imported from this folder. 0 when all are."""
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(here()))
    for name in MODULES:
        try:
            __import__(name)
        except Exception as problem:     # a module that cannot import is one this python3 cannot run
            first = (str(problem).splitlines() or [""])[0]
            print("%s: %s%s" % (name, type(problem).__name__, ": " + first if first else ""), flush=True)
            return 1
    return 0


def copies(old, new=None):
    """--copies OLD: what the new files pin that the old folder does not hold yet is downloaded into this
    one (the Node, and each agent's copy the Mac's setup chose), by this folder's own code, which prints
    "Downloading ..." for each. Prints RESULT and a JSON of {downloaded: [...], failed: [{what, why,
    blocks}]}: a failure blocks when the old folder had a working copy of it to lose. 0 always."""
    new = Path(new) if new else here()
    old = Path(old)
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(new))
    import agents
    import fetch
    off = bool(os.environ.get("FACILITATOR_TEST_NO_DOWNLOADS"))
    got, failed = [], []

    def fail(what, why, had):
        first = (str(why).splitlines() or [""])[0].strip()
        failed.append({"what": what, "why": first or type(why).__name__, "blocks": bool(had)})

    try:
        pin = fetch.node_pin()
    except fetch.FetchError as problem:
        fail("Node 22", problem, True)
        pin = None
    if pin is not None and fetch.node_program(old, pin=pin) is None:
        try:
            before = fetch.node_pin(old / fetch.NODE_FILE) if (old / fetch.NODE_FILE).is_file() else None
        except fetch.FetchError:
            before = None
        had = before is not None and fetch.node_program(old, pin=before) is not None
        print("Downloading Node 22", flush=True)
        try:
            if off:
                raise fetch.FetchError("downloads are switched off")
            fetch.install_node(new)
            got.append("Node 22")
        except fetch.FetchError as problem:
            fail("Node 22", problem, had)
        except Exception as problem:
            fail("Node 22", problem, had)
    said = agents.chosen(new)
    for name in agents.CHOICE:
        entry = agents.KNOWN[name]
        if not said or not said.get(name) or agents.installed(name, entry, folder=old) is not None:
            continue
        label = agents.copy_of(entry["label"])
        try:
            had = agents.installed(name, entry, base=old, folder=old) is not None
        except Exception:
            had = False
        print("Downloading " + label, flush=True)
        try:
            if off:
                raise agents.AgentUnavailable("%s could not be downloaded: downloads are switched off." % label,
                                              "install")
            agents.install(name, entry, new)
            got.append(label)
        except agents.AgentUnavailable as problem:
            fail(label, problem, had)
        except Exception as problem:
            fail(label, problem, had)
    print("RESULT " + json.dumps({"downloaded": got, "failed": failed}), flush=True)
    return 0


# ---- the update ---------------------------------------------------------------------------

def waiting_words(lanes):
    if list(lanes) == [BACKGROUND]:
        return "Waiting for %s on this server to finish" % BACKGROUND
    names = sorted(set(lanes))
    if len(names) == 1:
        return "Waiting for the agent of %s to finish its turn" % names[0]
    return "Waiting for the agents of %s and %s to finish their turns" % (", ".join(names[:-1]), names[-1])


class Update:
    """One update of this server. top is ~/.facilitator; board is the address the person's line named, or None
    for the one remote.json names."""

    def __init__(self, top, board=None):
        self.top = Path(top)
        self.skill, self.operator = self.top / SKILL_NAME, self.top / OPERATOR_NAME
        self.skill_new, self.op_new = self.top / "skill.new", self.top / "operator.new"
        self.skill_old, self.op_old = self.top / "skill.old", self.top / "operator.old"
        self.board = board
        self.rec = None
        self.key = ""
        self.undo = []          # (src, dst) renames made, undone in reverse
        self.lock = None

    # -- the steps
    def read_record(self):
        try:
            rec = json.loads((self.operator / "remote.json").read_text())
        except (OSError, ValueError):
            rec = None
        if not (isinstance(rec, dict) and isinstance(rec.get("server"), str) and SERVER_SHAPE.fullmatch(rec["server"])
                and isinstance(rec.get("name"), str) and isinstance(rec.get("board"), str)
                and BOARD_SHAPE.fullmatch(rec["board"]) and isinstance(rec.get("home"), str)):
            raise Stop("This server is not paired, so there is nothing to update. On your Mac run:",
                       "facilitator remote pair --name NAME")
        self.rec = rec
        self.board = (self.board or rec["board"]).strip().rstrip("/")
        if not BOARD_SHAPE.fullmatch(self.board):
            raise Stop("That is not the board's address. Copy the whole line `facilitator remote update` printed on the Mac.")
        try:
            self.key = (self.top / KEY_FILE).read_text().strip()
        except OSError:
            self.key = ""
        if not KEY_SHAPE.fullmatch(self.key):
            self.key = ""
            raise Stop("This server holds no key for your board, so it cannot prove itself to it.",
                       "Pair it again: on your Mac run facilitator remote pair --name " + shlex.quote(rec["name"]))

    def pair_again(self):
        return "facilitator remote pair --name " + shlex.quote(self.rec["name"])

    def ask(self):
        """The board's answer, sealed, or a Stop that says why not."""
        try:
            status, said, ok = proven_post(self.board, self.rec["server"], self.key,
                                           {"operator": version_of(self.operator)}, ASK_SECONDS)
        except Unreachable:
            raise Stop("The board did not answer. Check that the Mac is awake, the board is running and",
                       "Tailscale is on, here and there, then run this again. Nothing was changed here.")
        if not ok:
            raise Stop("The answer did not come from your board: it is not sealed with the key this server shares",
                       "with it, so nothing was changed here. Check that Tailscale is on here. If your board",
                       "forgot this server, pair it again: on your Mac run " + self.pair_again())
        if status == 401 and isinstance(said, dict) and said.get("forgotten") is True:
            raise Stop("Your board forgot this server, so it cannot update it. Nothing was changed here.",
                       "Pair it again: on your Mac run " + self.pair_again())
        if status == 401 and not (isinstance(said, dict) and said.get("challenge")):
            raise Stop("Your board is too old to update a server. Update Facilitator on your Mac, restart the",
                       "board, then run this again. Nothing was changed here.")
        if status != 200 or not isinstance(said, dict):
            error = printable(said.get("error")) if isinstance(said, dict) and isinstance(said.get("error"), str) else ""
            raise Stop("The board refused the update: " + (error or "status %d" % status) + ".",
                       "Nothing was changed here.")
        return said

    def check(self, said):
        """The files the answer carries, checked: their shapes, the python3 they need, their SHA-256 against
        the board's and against the one this program carries, and that each .py compiles on this python3.
        Returns ({rel: text}, the agents the Mac chose or None, the python3 the files need)."""
        files, digest, agents, need = (said.get(k) for k in ("files", "files_sha256", "agents", "python"))
        if not (isinstance(files, dict) and files and isinstance(digest, str) and KEY_SHAPE.fullmatch(digest)
                and isinstance(need, list) and len(need) == 2 and all(type(n) is int for n in need)
                and (agents is None or (isinstance(agents, dict) and set(agents) == {"claude", "codex"}
                                        and all(isinstance(v, bool) for v in agents.values())))):
            raise Stop("The board's answer could not be read; nothing was changed here.")
        for rel, entry in files.items():
            if not safe_rel(rel) or rel == "remote.json" or not isinstance(entry, list) or len(entry) != 2 \
                    or not isinstance(entry[0], str):
                raise Stop("The board sent a file this update does not take; nothing was changed here.")
        if hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest() != digest:
            raise Stop("The files that came back did not match their SHA-256, so nothing was changed here.")
        if FILES_SHA256 and FILES_SHA256 != digest:
            raise Stop("The files your board has now are not the ones the line on your Mac was made for, so",
                       "nothing was changed here. Run facilitator remote update --name " + shlex.quote(self.rec["name"]),
                       "on the Mac again, and run the new line.")
        missing = [rel for rel in REQUIRED if rel not in files]
        if missing:
            raise Stop("The board sent no " + missing[0] + ", so what it sent is not an operator; nothing was changed here.")
        if tuple(sys.version_info[:2]) < tuple(need):
            raise Stop("This server has %s, and this update needs python3 %d.%d or newer. Nothing was changed here."
                       % (python_words(), need[0], need[1]))
        for rel in sorted(files):
            if rel.endswith(".py"):
                try:
                    compile(files[rel][0], rel, "exec", dont_inherit=True)
                except (SyntaxError, ValueError) as problem:
                    where = " (line %s)" % problem.lineno if isinstance(problem, SyntaxError) and problem.lineno else ""
                    raise Stop("%s does not compile on %s%s: %s." % (rel, python_words(), where,
                                                                     printable(getattr(problem, "msg", problem))),
                               "This server's python3 may be older than these files need (%d.%d or newer)." % tuple(need),
                               "Nothing was changed here.")
        return {rel: entry[0] for rel, entry in files.items()}, agents

    def differences(self, files, agents):
        """What differs from what this server holds: (the files of the skill, the files of the operator, whether
        the agents' record does), by name."""
        skill, operator = [], []
        for rel, text in sorted(files.items()):
            if read_text(placed(rel, self.skill, self.operator)) != text:
                (operator if operator_class(rel) else skill).append(rel)
        chosen = agents is not None and read_text(self.operator / "agents" / "chosen.json") != \
            json.dumps(agents, sort_keys=True) + "\n"
        return skill, operator, chosen

    def build(self, files, agents, skill, operator):
        """The new copies, beside the running ones: the whole skill when any of it changed, and the whole
        operator when any of it did, each made in full with remote.json. Nothing is written in a running folder."""
        os.umask(0o077)
        remote = {"server": self.rec["server"], "name": self.rec["name"], "board": self.rec["board"],
                  "home": self.rec["home"]}
        for tmp in (self.skill_new, self.op_new):
            shutil.rmtree(str(tmp), ignore_errors=True)
        for rel, text in sorted(files.items()):
            if operator_class(rel):
                if not operator:
                    continue
            elif not skill:
                continue
            private_write(placed(rel, self.skill_new, self.op_new), text, mode_of(rel))
        if skill:
            private_write(self.skill_new / "remote.json", json.dumps(remote, indent=1) + "\n")
        if operator:
            private_write(self.op_new / "remote.json", json.dumps(remote, indent=1) + "\n")
            if agents is not None:
                private_write(self.op_new / "agents" / "chosen.json", json.dumps(agents, sort_keys=True) + "\n")
            else:
                kept = read_text(self.operator / "agents" / "chosen.json")
                if kept is not None:
                    private_write(self.op_new / "agents" / "chosen.json", kept)

    def run_new(self, word, *args):
        """update.py of the NEW operator folder in a python3 of its own, isolated from this folder's and the
        current directory's modules: (exit status, its lines)."""
        argv = [sys.executable, "-B", "-I", str(self.op_new / "update.py"), word, *args]
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                universal_newlines=True, cwd=str(self.top))
        lines = []
        for line in proc.stdout:
            line = line.rstrip("\n")
            lines.append(line)
            if word == "--copies" and not line.startswith("RESULT "):
                say(printable(line))
        proc.stdout.close()
        return proc.wait(), lines

    def smoke(self):
        code, lines = self.run_new("--check-imports")
        if code != 0:
            raise Stop("The new operator's files do not run on %s: %s" % (python_words(), printable(" ".join(lines))),
                       "Nothing was changed here.")

    def downloads(self):
        """Node and the agents' copies the new files pin, into the new folder, ahead of the switch."""
        code, lines = self.run_new("--copies", str(self.operator))
        result = None
        for line in lines:
            if line.startswith("RESULT "):
                result = _json(line[len("RESULT "):])
        if code != 0 or not isinstance(result, dict):
            raise Stop("The downloads the new files need could not be started. Nothing was changed here.")
        for what in result.get("downloaded", []):
            say("✓ %s is ready." % what)
        for one in result.get("failed", []):
            what, why = printable(one.get("what", "A download")), printable(one.get("why", ""))
            if one.get("blocks"):
                raise Stop("%s could not be downloaded: %s" % (what, why + ("" if why.endswith(".") else ".")),
                           "Your copy is still in place and nothing was changed here. Check that this server can reach",
                           "nodejs.org and registry.npmjs.org, then run this again.")
            say("⚠ %s could not be downloaded now: %s" % (what, why + ("" if why.endswith(".") else ".")),
                "  It was not working here before either, and the operator tries again by itself.")

    def at_work(self):
        """The lanes of the agents at work, else [BACKGROUND] when the operator's own word says something of its
        agents runs; none when no operator runs here (it holds no agents then)."""
        pid = holder(self.top)
        if not pid:
            return []
        busy = mid_turn(self.operator)
        if not busy and pid > 0 and not_quiet(self.top, pid):
            busy = [BACKGROUND]
        return busy

    def wait_for_quiet(self):
        shown, told = None, False
        while True:
            busy = self.at_work()
            if not busy:
                return
            if busy != shown:
                say(waiting_words(busy))
                shown = busy
            if not told:
                told = True
                say("You can log out: it carries on by itself, and ~/%s/%s has how it went." % (TOP_NAME, LOG_FILE))
            time.sleep(WAIT_POLL)

    def stop_operator(self):
        """The running operator ended with its agents, by its own stop. False when it would not end."""
        try:
            done = subprocess.run([sys.executable, "-B", str(self.operator / "agent_operator.py"), "stop"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  timeout=STOP_SECONDS)
        except (OSError, subprocess.SubprocessError):
            return False
        return done.returncode == 0 and not holder(self.top)

    def start_operator(self):
        """The operator in the operator folder, started and given a moment to reach the board: "connected",
        "running" (started, not connected yet) or "down" (it did not start)."""
        try:
            done = subprocess.run([sys.executable, "-B", str(self.operator / "agent_operator.py"), "start", "--quiet"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                  timeout=60)
        except (OSError, subprocess.SubprocessError):
            return "down"
        if done.returncode != 0:
            return "down"
        ends = time.monotonic() + CONNECT_WAIT
        while time.monotonic() < ends:
            pid = holder(self.top)
            try:
                state = json.loads((self.top / "operator.state").read_text())
            except (OSError, ValueError):
                state = {}
            if pid and isinstance(state, dict) and state.get("connected") and state.get("pid") == pid:
                return "connected"
            if not pid:
                return "down"
            time.sleep(0.3)
        return "running" if holder(self.top) else "down"

    def move(self, src, dst):
        os.rename(str(src), str(dst))
        self.undo.append((src, dst))

    def put_back(self):
        """Every rename of this switch undone, newest first."""
        while self.undo:
            src, dst = self.undo.pop()
            try:
                os.rename(str(dst), str(src))
            except OSError:
                pass

    def carry(self):
        """What the old operator folder holds that is not code, moved into the new one: Node (unless a new one was
        downloaded there), each agent copy of the pin the new lockfile names (a folder named for the first digits
        of its lockfile's SHA-256), the agents' record, the handoff docs, the attachments, the lanes' keys, and
        whatever else is there. All but the pins and the code, which the new files replace."""
        if not self.operator.is_dir() or self.operator.is_symlink():
            return
        for entry in sorted(self.operator.iterdir()):
            name = entry.name
            if name in NOT_CARRIED or (entry.is_file() and name.endswith((".py", ".tmp"))) or (self.op_new / name).exists():
                continue
            self.move(entry, self.op_new / name)
        kinds = self.operator / "agents"
        if kinds.is_dir() and not kinds.is_symlink():
            for kind in sorted(kinds.iterdir()):
                if not kind.is_dir() or kind.is_symlink():
                    continue
                try:
                    current = hashlib.sha256((self.op_new / "agents" / kind.name / "package-lock.json").read_bytes()
                                             ).hexdigest()[:PIN_CHARS]
                except OSError:
                    continue
                pin = kind / current
                if pin.is_dir() and not pin.is_symlink() and not (self.op_new / "agents" / kind.name / current).exists():
                    (self.op_new / "agents" / kind.name).mkdir(mode=0o700, parents=True, exist_ok=True)
                    self.move(pin, self.op_new / "agents" / kind.name / current)

    def swap(self, kind):
        held, fresh, aside = (self.skill, self.skill_new, self.skill_old) if kind == "skill" \
            else (self.operator, self.op_new, self.op_old)
        shutil.rmtree(str(aside), ignore_errors=True)
        if held.exists() or held.is_symlink():
            self.move(held, aside)
        self.move(fresh, held)

    def switch(self, skill, operator):
        """The new copies in place of the running ones: the operator stopped first, when it is to change and runs,
        the folders swapped, the new operator started. Ignores the hang-up, ^C and TERM while it does, so it is
        never cut in the middle. "busy" when a turn began since the last look (nothing was done), "done" or
        "warned" (the update is in and the operator is not yet connected), and a Stop that puts everything back."""
        before = {s: signal.signal(s, signal.SIG_IGN) for s in (signal.SIGINT, signal.SIGTERM)}
        try:
            running = bool(holder(self.top))
            if operator and running:
                if self.at_work():
                    return "busy"
                say("Switching to the new copy: the operator stops and starts again, and its agents come back")
                if not self.stop_operator():
                    raise Stop("The operator here would not stop, so nothing was switched and nothing was changed.",
                               "Run this again in a moment.")
            self.undo = []
            try:
                if operator:
                    self.carry()
                    self.swap("operator")
                if skill:
                    self.swap("skill")
            except OSError as problem:
                self.put_back()
                if running and operator:
                    self.start_operator()
                raise Stop("The new copy could not be put in place (%s), so the old one is back."
                           % (problem.strerror or type(problem).__name__))
            if not operator:
                return "done"
            outcome = self.start_operator()
            if outcome == "down":
                self.stop_operator()
                self.put_back()
                if running:
                    self.start_operator()
                raise Stop("The new operator did not start on %s, so your old copy is back%s." %
                           (python_words(), " and running" if running else ""),
                           "Nothing was changed here. " + self.last_log_line())
            return "done" if outcome == "connected" else "warned"
        finally:
            for s, old in before.items():
                signal.signal(s, old)

    def last_log_line(self):
        """The last line of the operator's log: of its newest file that has one. The operator keeps a file for
        each day, operator-YYYYMMDD.log, and operator-YYYYMMDD.1.log and on for a second the same day; one of
        before that wrote operator.log, which is read when no file of a day gave a line."""
        try:
            found = [OPERATOR_LOG_FILE.fullmatch(name) for name in os.listdir(str(self.top))]
        except OSError:
            found = []
        newest = sorted((m for m in found if m), key=lambda m: (m.group(1), int(m.group(2) or 0)), reverse=True)
        for name in [m.group(0) for m in newest] + ["operator.log"]:
            try:
                with open(str(self.top / name), "rb") as f:
                    f.seek(0, os.SEEK_END)
                    f.seek(max(0, f.tell() - LOG_TAIL))
                    lines = f.read().decode("utf-8", "replace").strip().splitlines()
            except OSError:
                continue
            if lines:
                return printable(lines[-1])
        return ""

    def clean(self):
        for tmp in (self.skill_new, self.op_new):
            shutil.rmtree(str(tmp), ignore_errors=True)

    # -- the whole run
    def go(self):
        say("Checking your board for updates")
        self.read_record()
        before = version_of(self.operator)
        files, agents = self.check(self.ask())
        skill, operator, chosen = self.differences(files, agents)
        if not skill and not operator and not chosen:
            say("✓ Up to date (operator %s)." % before)
            if not holder(self.top):
                say("The operator is not running here. Start it with: python3 %s start"
                    % (self.operator / "agent_operator.py"))
            return 0
        say("✓ The files came from your board and match its fingerprint.",
            "✓ Every Python file compiles on %s." % python_words())
        changed = len(skill) + len(operator) + (1 if chosen else 0)
        to_operator = bool(operator or chosen)
        try:
            self.build(files, agents, bool(skill), to_operator)
            if to_operator:
                self.smoke()
                self.downloads()
            held = folder_digest(self.operator, self.top / KEY_FILE)
            while True:
                if to_operator:
                    self.wait_for_quiet()
                    if folder_digest(self.operator, self.top / KEY_FILE) != held:
                        raise Stop("The files here changed while this waited (another update, or a pairing),",
                                   "so nothing was switched. Run this again.")
                outcome = self.switch(bool(skill), to_operator)
                if outcome != "busy":
                    break
        except BaseException:
            self.clean()
            raise
        self.clean()
        for aside in (self.skill_old, self.op_old):
            shutil.rmtree(str(aside), ignore_errors=True)
        after = version_of(self.operator)
        if to_operator and outcome == "warned":
            say("⚠ The new operator runs but has not reached your board yet; it keeps trying.",
                "  To see how it is doing: python3 %s status" % (self.operator / "agent_operator.py"))
        elif to_operator:
            say("✓ The operator is back and connected to your board.")
        if not to_operator:
            say("✓ Updated %s: the skill, the runbook and the docs. The operator needed no change." %
                count_words(changed, "file", "files"))
        elif before != after:
            say("✓ Updated from operator %s to %s (%s changed)." % (before, after, count_words(changed, "file", "files")))
        else:
            say("✓ Updated %s; the operator is still version %s." % (count_words(changed, "file", "files"), after))
        return 0


def take_lock(top):
    """update.lock, held until this process ends, with its pid in it: one update runs on a server at a time. None
    when another holds it."""
    fd = os.open(str(top / LOCK_FILE), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        try:
            pid = int(os.pread(fd, 32, 0).decode().strip() or 0)
        except (OSError, ValueError):
            pid = 0
        os.close(fd)
        return None, pid
    os.ftruncate(fd, 0)
    os.pwrite(fd, str(os.getpid()).encode(), 0)
    return fd, os.getpid()


def terminated(signum, frame):
    raise KeyboardInterrupt


def main(argv, top=None):
    words = argv[1:]
    if words[:1] == ["--check-imports"]:
        return check_imports()
    if words[:1] == ["--copies"] and len(words) == 2:
        return copies(words[1])
    if len(words) > 1 or (words and words[0].startswith("-")):
        print("usage: curl -fsS --noproxy '*' BOARD/remote/update | python3 -c \"CHECK\" BOARD SHA256")
        print("   or: python3 ~/.facilitator/operator/agent_operator.py update")
        return 2
    home = os.path.expanduser("~")
    top = Path(top) if top else Path(home) / TOP_NAME
    if not top.is_dir():
        print("This server is not paired, so there is nothing to update. On your Mac run:")
        print("facilitator remote pair --name NAME")
        return 1
    LOG["path"] = top / LOG_FILE
    # the person may log out while this waits: the hang-up does not end it, and what it says goes on in the log
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, terminated)
    lock, pid = take_lock(top)
    if lock is None:
        say("An update is already running on this server. It carries on by itself, and ~/%s/%s has how far it is."
            % (TOP_NAME, LOG_FILE),
            "To cancel it: kill %s" % pid if pid > 1 else "It can be cancelled by ending that process.")
        return 0
    update = Update(top, words[0] if words else None)
    try:
        return update.go()
    except Stop as stopped:
        say(*stopped.lines)
        return 1
    except KeyboardInterrupt:
        say("Stopped. Nothing was changed here.")
        return 1
    finally:
        os.close(lock)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
