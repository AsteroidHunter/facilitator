#!/usr/bin/env python3
"""This server's operator: its connection to the person's Facilitator board.

A process of the person's own account on this server, started by the setup
program (pair.py) and by the agent's helper whenever it is not running. It
connects out to the board's agent door over the tailnet and holds a short poll
there (board.py); on a poll the board hands it the
folder picker's questions about this server, and the next poll carries the
answers back (folders.py). It answers three questions and no others: a
folder's subfolders, a new folder, and a folder's real path with its
repository, all inside this account's home, with no link followed out of it,
no hidden folder and the same limits and words as the board's own folder
picker. On a server it runs no command and reads no file but the few git keeps
to say where a repository is. While the board cannot be reached it tries again,
sooner at first and then every 15 seconds; nothing else on this server
depends on it. Each poll also tells the board which version of the operator
this is. It sends no key: while this server's Tailscale is down or logged out,
its calls for the Mac's tailnet address go out by the server's own route, to
whoever holds that address there. It proves it holds operator.key, the key
pairing wrote for it and the board keeps, and acts on no answer that does not
carry the board's seal made with that key, as on the Mac (board.door_post).

    python3 agent_operator.py start     run in the background, one per account
    python3 agent_operator.py stop      stop it
    python3 agent_operator.py status    whether it runs and whether the board answers
    python3 agent_operator.py run       run in the foreground
    python3 agent_operator.py update    on a server: bring the skill, the runbook, the docs and
                                        this operator up to date from the board, with no new
                                        pairing and no code (update.py), once no agent is in
                                        the middle of a turn
    python3 agent_operator.py --folder DIR succeed
                                        on the Mac: take over from an operator of an
                                        earlier version once its agents are between turns
    python3 agent_operator.py agents --claude y|n --codex y|n --folder DIR
                                        on the Mac, setup: record the answers, download
                                        Facilitator's copy of each agent answered y, then
                                        check the sign-in of each
    python3 agent_operator.py sign-in --folder DIR [--without claude|codex]
                                        on the Mac, setup: print as JSON what the app runs to
                                        sign in to each agent answered y, and where each stands
                                        (--without records a no for an agent that cannot be signed in to)
    python3 agent_operator.py sign-in --folder DIR --states
                                        on the Mac, the board: print as JSON where each agent stands
                                        and whether the board uses it (never an environment or a program)
    python3 agent_operator.py sign-in --folder DIR --agent claude|codex
                                        on the Mac, Settings: what the app runs to sign in to that
                                        one agent, as setup's, with no program when the copy is not
                                        downloaded; signed in to an agent not used, it is used from then on
    python3 agent_operator.py sign-in --folder DIR --download claude|codex
                                        on the Mac, Settings: download Facilitator's copy of that agent

On the Mac the app and the facilitator command start it the same way, with
--folder DIR before the word (the board's data/operator). It then reads mac.json
in that folder (the board's address on this Mac and where its agent key is kept),
polls the board's own port on /operator/poll, and keeps its lock, state and log
in that folder. It is read again at every poll, so a board that moved to another
port or made a new key is found without a restart. That port can be taken by a
program of another account while the board is down, so the poll carries no key:
it proves it holds operator.key, the key it makes in that folder at its first
start, for this account alone, and which the board reads, and it acts on no
answer that does not carry the board's seal made with that key (board.py). The
agent key goes only with the calls it makes for the agents it started, whose
answers are sealed the same way. A start finds an operator of an earlier
version running and replaces it, so a restart of the board brings this one in,
but not while one of that operator's agents is at work: in the middle of a
turn, on a card or writing its handoff note, running a background command, or
waiting for the person's OK, or while a separate agent writes the switch doc
for a conversation whose plan has run out (lanes.py; its own word that nothing
runs, quiet.json, when that is fresh, says it is not quiet then). The
replacement waits, in a process of its own (the word succeed), until none is,
and stop ends that wait too. An operator from before
FIRST_OWN_NODE is replaced at once: its agents ran in the app's agent host,
which ended them when the app closed, so it holds none and can start none.

On the Mac it also starts the agents of the board's projects by itself: each
sealed answer to its poll names the projects where a card or a reminder waits
with no agent on the lane (wanted), and it starts each one's agent, or picks
its conversation up again (lanes.py). It keeps its record of them in agents.json
in that folder, and ends them when it ends. When it starts again it first ends the
program any agent left running by an operator that died (their pids and start
times are in the record), then brings back the agents the record says were
running, with their conversations, and hands a card cut off mid-turn to its
agent again (lanes.py). It starts each agent's program itself, as its own child
process, on the copy of Node in node/ here, which the Facilitator app puts
there at each start (the one node.json pins, checked against it, the same
layout a server's downloaded Node has); the app's own Node is never used. So a
restart of the board, an update of the app and a crash of the app leave the
agents running, and stop, which Quit runs, ends them with the operator: stop
sends it SIGTERM, whose handler ends each agent and everything it started, and,
when the operator has not ended after STOP_WAIT, ends the own program of each
recorded Claude Code agent (Claude Code, before the operator, which still holds
the adapters' input open, is killed, so the workers it was running can carry on
when the app opens again: acp.end_program), then KILL, and ends each recorded
program itself. While the copy of Node is not there the lanes wait, with
nothing posted, until it is (lanes.py).

On the Mac each poll also says how the copies of the agents it downloads ahead
stand (setup: lanes.Lanes.finish_installs, agents.Downloads): the copy
downloading now, the bytes brought and to bring across all of them, and how the
run ended, ready, or failed and why. Before each poll it looks for a copy a pull
moved the pin of while it ran, and downloads that ahead the same way
(lanes.Lanes.look_for_missing). While they download, each poll asks the
board to hold it SETUP_HOLD seconds at most, so the board hears how far they are
every second; the board's pages cover the board until they are done. A copy of an
agent that has an older working copy on disk (a new pin after an update) is not
told to the board at all: nothing covers the board while it downloads or when it
fails, no start waits for it, and the agents start and come back on the older
copy meanwhile and after a failed download. After a failed one the operator
downloads it again by itself (lanes.Lanes.retry_updates, called before each poll),
2 minutes later, then 5, then 10, then every 15 minutes, until it is there or the
pin moves; the older copy is replaced only by a copy that came whole. An answer
saying setup "again", which the board sends once the person asks after a
failure, starts the downloads again.

A server's operator of this version starts the agents of that server's
projects the same way (lanes.py, on a paired server): the answer to its poll at
the agent door names the server's wanted lanes, the board sending them only to
an operator of a version that starts agents (VERSION, which each poll carries);
it joins each one with a join that proves itself and works it with the lane's
own key (door.py, keys in lanes/ here), every answer sealed, and starts each
agent's program itself, on the
Node it downloaded (below) and no other. Its record is agents.json here. While
its downloads still run no agent starts, with nothing posted; a start refused
for want of Node starts them again. It keeps the plan limits that the Claude Code
there reports (the account signed in on that server, which its agents spend) in
claude-limits.json here, for this account alone, which the stops at 98 and 99
percent of the plan read as on the Mac; pairing again starts that record afresh.

On a server, the first start after pairing also downloads, in the background and
without holding up the poll, the pinned Node 22 (fetch.install_node: only from
nodejs.org, checked against the SHA-256 pinned in node.json before it is
unpacked) into node/ here, and then Facilitator's copy of each agent the Mac's
setup chose (agents/chosen.json, which pairing writes), through the same installer
the Mac uses (agents.install), into agents/. How far each one is, and why one
failed, goes in operator.state ("downloads") and is what `status` says. A start
finds what is done and downloads only what is missing. When the board says, in an
answer it sealed, that it forgot this server, the agents are ended and then node/,
agents/ and lanes/ are removed; the projects' handoff docs (handoffs/, lanes.py)
are the person's and stay.
FACILITATOR_TEST_NO_DOWNLOADS, set by the tests, keeps a test's operator off the network.

It lives in ~/.facilitator/operator, with remote.json beside it. Its files are
in ~/.facilitator, for this account alone: the key it shares with the board
(operator.key, which pairing writes; the server's own key, server.key, is the
pairing's, which this never reads), the lock that keeps it to
one (operator.lock), what it last heard (operator.state) and a log with a
file for each day (operator-YYYYMMDD.log, kept 30 days), which never holds a
key or an address. Runs on
python3 3.7 and newer, standard library only."""

import datetime
import fcntl
import json
import os
import re
import secrets
import signal
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from board import (BACKOFF, CHALLENGE_SHAPE, HOLD, KEY_FILE, SLACK, Unreachable, door_post,  # noqa: E402
                   read_secret, sealed_post)
from folders import answer  # noqa: E402

REMOTE_FILE = HERE / "remote.json"
MAC_FILE = "mac.json"          # in the Mac's folder: {board, key}
FOLDER = None                  # the Mac's folder (--folder), None on a server
LIVE = {}                      # the record the poll loop reads now, for the agents' calls to the board
FORGOTTEN = threading.Event()  # set when the server was forgotten: the download stops between items
FORGET_WAIT = 120              # seconds remove_downloads waits for a running install before it removes anyway
DOWNLOADS = {}                 # what a server is downloading: {"node"|"claude"|"codex": {"state": ..., "why": ...}}
STATE_LOCK = threading.Lock()  # one writer of operator.state at a time, the poll's and the download's
DOWNLOADER = {"thread": None}  # on a server: the thread downloading now, if any
DOWNLOADER_LOCK = threading.Lock()
VERSION = "103"                 # sent in each poll; the board keeps it with the server, and sends wanted lanes
                                # to a server's operator from operator_link.PROJECT_VERSION on, and asks it to move a
                                # worker from operator_link.WORKER_MOVE_VERSION on
FIRST_OWN_NODE = 37            # the first version whose Mac operator starts its agents' programs itself, on the Node
                                # the app puts in its folder; one before it kept them in the app's agent host
ASKS_MAX = 8                   # questions one poll may bring
WORKER_OP = "worker-card"      # the board's question to move a running worker to another card (operator_link.WORKER_OP)
SETUP_HOLD = 1                 # on the Mac: seconds the board holds a poll while copies are downloaded ahead
SUCCEED_POLL = 3               # seconds between a waiting replacement's looks at the agents of the operator it will replace
LOG_MAX = 5 * 1024 * 1024      # bytes in one file of the log (the board's cap, LOG_MAX_BYTES in server.py) before the day's next file is started
LOG_DAYS = 30                  # days of the log kept: today's and the 29 before it (the board keeps 30 files)
LOG_FILE = re.compile(r"operator-(\d{8})(?:\.(\d+))?\.log")   # a day's file, and its second and later ones the same day
LOG_BEFORE = ("operator.log", "operator.log.1")   # the log of an operator from before the files of days, removed by its last change
QUIET_PUBLISH = 5              # seconds between the operator's words that nothing of its agents runs (quiet.json)
STOP_WAIT = 15                 # seconds a stop waits for the operator to end, and the agents it started with it
QUIET_FRESH = 20               # seconds a quiet.json word counts as the operator's own current one


# ---- this account's files -------------------------------------------------------------

def record():
    """On a server: remote.json beside this program, {server, name, board, home},
    server being its id on the board and home ~/.facilitator. On the Mac (--folder): mac.json in that folder,
    {board, key}, made by the facilitator command, as {board, home, key, mac}. A
    mac.json an older facilitator command wrote may name an agent_host, which is
    ignored. None when this was not set up."""
    try:
        rec = json.loads((FOLDER / MAC_FILE if FOLDER else REMOTE_FILE).read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(rec, dict) or not isinstance(rec.get("board"), str) \
            or not re.fullmatch(r"https?://[^/?#\s]+", rec["board"]):
        return None
    if FOLDER:
        if not isinstance(rec.get("key"), str) or not rec["key"].startswith("/"):
            return None
        return {"board": rec["board"], "home": str(FOLDER), "key": rec["key"], "mac": True}
    if not isinstance(rec.get("home"), str) or not rec["home"].startswith("/") \
            or not isinstance(rec.get("server"), str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,99}", rec["server"]):
        return None
    return rec


def private_write(path, text):
    """Written whole, for this account alone."""
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        os.fchmod(f.fileno(), 0o600)
        f.write(text)
    os.replace(str(tmp), str(path))


def files(rec):
    home = Path(rec["home"])
    return {"key": Path(rec["key"]) if rec.get("mac") else home / "server.key", "lock": home / "operator.lock", "state": home / "operator.state",
            "secret": home / KEY_FILE, "successor": home / "operator.successor.lock",
            "quiet": home / "quiet.json"}


LOG_ROLLS = {}   # folder -> (day, roll): the file of the day this program last wrote to. Only a hint: another process may have gone on
LOG_PRUNED = {}  # folder -> the day this program last removed the files that were too old


def log_name(day, roll=0):
    """operator-<day>.log, and operator-<day>.<roll>.log for the second and later ones the same day,
    as the board names its own (DatedRotatingHandler in server.py)."""
    return "operator-%s%s.log" % (day, ".%d" % roll if roll else "")


def log_file(folder, day, size=0):
    """The file a line of size bytes goes to in this day's log: the day's newest, and the next one
    when the line would take it past LOG_MAX (size 0: when it holds LOG_MAX already). A file that is
    empty takes any line."""
    folder = Path(folder)
    seen, roll = LOG_ROLLS.get(str(folder), (day, 0))
    if seen != day:
        roll = 0
    while True:
        path = folder / log_name(day, roll)
        try:
            have = path.stat().st_size
        except OSError:
            have = 0
        if have == 0 or have + max(size, 1) <= LOG_MAX:
            break
        roll += 1
    LOG_ROLLS[str(folder)] = (day, roll)
    return path


def log_path(rec, now=None):
    """Where the operator's next line goes now, and where a program it starts puts its output."""
    return log_file(rec["home"], time.strftime("%Y%m%d", now or time.localtime()))


def prune_log(folder, now):
    """The files of the log that are older than LOG_DAYS days are removed, by the day in their name.
    By the day and not by how many files there are, so a day with many files never shortens how far
    back the log reaches. The operator.log and operator.log.1 of an operator from before there was a
    file a day go the same way, by the day they last changed. Nothing else in the folder is touched.
    Never raises: pruning must not be what stops a line."""
    try:
        today = datetime.date(now.tm_year, now.tm_mon, now.tm_mday)
        oldest = today - datetime.timedelta(days=LOG_DAYS - 1)
        cut = "%04d%02d%02d" % (oldest.year, oldest.month, oldest.day)
        for name in os.listdir(str(folder)):
            path = os.path.join(str(folder), name)
            found = LOG_FILE.fullmatch(name)
            try:
                if found and found.group(1) < cut or \
                        name in LOG_BEFORE and datetime.date.fromtimestamp(os.stat(path).st_mtime) < oldest:
                    os.unlink(path)
            except (OSError, ValueError, OverflowError):
                pass
    except Exception:
        pass


def note(rec, words):
    """One line in today's file of the operator's log, with the time. A day's file past LOG_MAX
    goes on in the next one that day. Never raises."""
    try:
        now = time.localtime()   # one reading, so the day of the file and the date in the line agree
        day = time.strftime("%Y%m%d", now)
        line = (time.strftime("%Y-%m-%d %H:%M:%S ", now) + words + "\n").encode("utf-8", "replace")
        folder = Path(rec["home"])
        fd = os.open(str(log_file(folder, day, len(line))), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "ab") as f:
            f.write(line)
        if LOG_PRUNED.get(str(folder)) != day:   # once a day, whichever of the two programs wrote first
            LOG_PRUNED[str(folder)] = day
            prune_log(folder, now)
    except Exception:
        pass


def write_state(rec, connected, refused=False):
    state = {"connected": connected, "refused": refused, "since": round(time.time()), "pid": os.getpid(),
             "version": VERSION}
    with STATE_LOCK:
        if DOWNLOADS:
            state["downloads"] = {k: dict(v) for k, v in DOWNLOADS.items()}
        try:
            private_write(files(rec)["state"], json.dumps(state) + "\n")
        except OSError:
            pass


def write_quiet(rec, lanes):
    """The operator's word that nothing of its agents runs, in quiet.json beside the record on the Mac and in
    ~/.facilitator on a server: {t, quiet, pid}. quiet is the test going off and a handoff's safe moment use, asked
    of every agent it runs (Lanes.nothing_running), so a turn, a subagent, a command or a request for the person's
    OK of any one of them is work. On the Mac the board reads it (server.py, _agents_quiet) to pick the moment a
    downloaded update's pop-up may come up; on a server the update reads it (update.py, not_quiet) so a background
    command is not cut off. Each counts it only while it is fresh."""
    try:
        said = {"t": time.time(), "quiet": bool(lanes.nothing_running()), "pid": os.getpid()}
        private_write(files(rec)["quiet"], json.dumps(said) + "\n")
    except Exception:
        pass    # the board then finds no fresh word and takes it that something may run


def publish_quiet(rec, lanes, ending, every=None):
    """write_quiet every QUIET_PUBLISH seconds (every, for a test) until ending is set; then the word is removed,
    since the agents it speaks for end with the operator."""
    wait = QUIET_PUBLISH if every is None else every
    try:
        while True:
            write_quiet(rec, lanes)
            if ending.wait(wait):
                return
    finally:
        try:
            files(rec)["quiet"].unlink()
        except OSError:
            pass


def progress(rec, what, state, why=None):
    """A download's state ("downloading", "ready" or "failed", with the reason) in
    operator.state, beside what the poll wrote there."""
    with STATE_LOCK:
        DOWNLOADS[what] = {"state": state} if why is None else {"state": state, "why": why}
        try:
            held = json.loads(files(rec)["state"].read_text())
        except (OSError, ValueError):
            held = {}
        held = held if isinstance(held, dict) else {}
        held["downloads"] = {k: dict(v) for k, v in DOWNLOADS.items()}
        try:
            private_write(files(rec)["state"], json.dumps(held) + "\n")
        except OSError:
            pass


def download(rec, folder=None, base=None):
    """On a server: the pinned Node, and then our copy of each agent the Mac's setup
    chose, into this operator's own folder. One at a time, each marked in the state as
    it goes; a failure is recorded with its reason and stops nothing else. Done what is
    already there. Returns when all is done or has failed."""
    folder = folder or HERE
    try:
        import agents
        import fetch
    except ImportError:
        note(rec, "the operator's download files are missing here: pair this server again")
        return
    if FORGOTTEN.is_set():
        return
    try:
        progress(rec, "node", "downloading")
        fetch.install_node(folder, base=base)
        progress(rec, "node", "ready")
    except fetch.FetchError as problem:
        progress(rec, "node", "failed", str(problem))
        note(rec, "Node could not be downloaded: " + str(problem))
    except Exception as problem:
        why = str(problem) or type(problem).__name__
        progress(rec, "node", "failed", why)
        note(rec, "Node could not be downloaded: " + why)
    said = agents.chosen(folder)
    for name in agents.CHOICE:
        if FORGOTTEN.is_set():
            return
        if not said or not said[name]:
            continue
        entry = agents.KNOWN[name]
        if not entry.get("package"):
            continue    # the person's own program (Gemini's agy): never downloaded
        label = agents.copy_of(entry["label"])
        try:
            if agents.installed(name, entry, folder=folder) is None:
                progress(rec, name, "downloading")
                agents.install(name, entry, folder)
            progress(rec, name, "ready")
        except agents.AgentUnavailable as problem:
            first = str(problem).splitlines()[0] if str(problem) else label + " could not be downloaded."
            progress(rec, name, "failed", first)
            note(rec, first)
        except Exception as problem:
            first = label + " could not be downloaded: " + (str(problem).splitlines() or [type(problem).__name__])[0] + "."
            progress(rec, name, "failed", first)
            note(rec, first)


def start_downloads(rec):
    """On a server: download() on a thread of its own, unless one runs already.
    True when a download runs now; False when this machine has no pinned Node
    to download, which no new try would change."""
    try:
        import fetch
        _, sums = fetch.node_pin()
        if "%s-%s" % fetch.this_machine() not in sums:
            return False
    except Exception:
        return False
    with DOWNLOADER_LOCK:
        running = DOWNLOADER["thread"]
        if running is not None and running.is_alive():
            return True
        thread = threading.Thread(target=download, args=(rec,), name="downloads", daemon=True)
        DOWNLOADER["thread"] = thread
        thread.start()
    return True


def downloading():
    """Whether the server's downloads are running now."""
    with DOWNLOADER_LOCK:
        running = DOWNLOADER["thread"]
    return running is not None and running.is_alive()


def node_failed():
    """Why the last download of Node failed here, or None when it did not, or
    has not run."""
    with STATE_LOCK:
        got = dict(DOWNLOADS.get("node") or {})
    return got.get("why") if got.get("state") == "failed" else None


def server_lanes(rec):
    """On a server: the lanes of its projects (lanes.Lanes, through the agent
    door, on the downloaded Node), or None when this operator folder is one an
    earlier pairing put here without the files that run agents."""
    try:
        import door as door_module
        import lanes as lanes_module
    except ImportError:
        note(rec, "the files that run agents are missing here: pair this server again")
        return None
    door = door_module.Door(rec["board"], rec["server"], files(rec)["secret"], HERE,
                            note=lambda words: note(rec, words))
    fetch_again = None if os.environ.get("FACILITATOR_TEST_NO_DOWNLOADS") else (lambda: start_downloads(rec))
    # the operator starts the programs itself, on the downloaded Node; and keeps the plan limits that the server's
    # own Claude Code reports in claude-limits.json here (acp.write_limit), so the stops at 98 and 99 percent run
    # here as on the Mac
    return lanes_module.Lanes(str(HERE), rec["board"], None, note=lambda words: note(rec, words), door=door,
                              node_from=str(HERE), machine=rec.get("name"), waiting=downloading,
                              node_failed=node_failed, fetch=fetch_again,
                              limits_file=str(HERE / "claude-limits.json"))


def mac_lanes(rec):
    """On the Mac: the lanes of its projects (lanes.Lanes, through the board's own
    port), whose agents' programs the operator starts itself, on the copy of Node
    in node/ of its folder and no other; while that copy is not there no agent
    starts or is brought back (mac_node_missing)."""
    import lanes as lanes_module
    return lanes_module.Lanes(rec["home"], lambda: LIVE["rec"]["board"], lambda: LIVE["rec"]["key"],
                              note=lambda words: note(LIVE["rec"], words), node_from=rec["home"],
                              waiting=lambda: mac_node_missing(rec), waiting_words=lanes_module.MAC_WAITING_WORDS,
                              limits_file=str(Path(rec["home"]).parent / "claude-limits.json"),
                              uploads=[Path(rec["home"]).parent / "uploads", Path(rec["home"]).parent / "uploads-old"])


def mac_node_missing(rec):
    """On the Mac: whether the copy of Node the app puts in this folder is not
    there yet (fetch.node_program: the pinned release's folder, whose stamp
    names the pinned tarball, holding a program), so no agent can start."""
    try:
        import fetch
        return fetch.node_program(rec["home"]) is None
    except Exception:
        return True


def remove_downloads(folder=None):
    """node/, agents/, lanes/, coauthor-hooks/ and attachments/ (the files a message
    named, downloaded for its agent) of this operator's folder, removed (the server
    was forgotten). The projects' handoff docs (handoffs/) stay."""
    folder = folder or HERE
    FORGOTTEN.set()
    held = []
    try:
        ends = time.monotonic() + FORGET_WAIT
        for name in ("node", "agents"):
            path = folder / name
            if path.is_symlink() or not path.is_dir():
                continue
            try:     # the install lock of fetch.py (node/) and of agents.py (agents/)
                lock = os.open(str(path / "install.lock"), os.O_RDWR | os.O_CREAT, 0o600)
            except OSError:
                continue
            held.append(lock)
            while True:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except OSError:
                    if time.monotonic() > ends:
                        break
                    time.sleep(0.2)
        for name in ("node", "agents", "lanes", "coauthor-hooks", "attachments"):
            path = folder / name
            if path.is_symlink():
                path.unlink()
            elif path.is_dir():
                shutil.rmtree(str(path), ignore_errors=True)
    finally:
        for lock in held:
            os.close(lock)


def read_state(rec):
    try:
        st = json.loads(files(rec)["state"].read_text())
    except (OSError, ValueError):
        return {}
    return st if isinstance(st, dict) else {}


def holder(rec, which="lock"):
    """The pid of the operator that runs now, or None. Read off the lock, which
    the kernel lets go of however the operator ended, so a stale pid in the file
    is never taken for a live one. which="successor" asks the same of the
    process that waits to replace an operator of an earlier version."""
    path = files(rec)[which]
    try:
        fd = os.open(str(path), os.O_RDWR | os.O_CREAT, 0o600)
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


def take_lock(rec, which="lock"):
    """The lock for this operator, held until the process ends, or None when
    another operator holds it."""
    fd = os.open(str(files(rec)[which]), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return None
    os.ftruncate(fd, 0)
    os.pwrite(fd, str(os.getpid()).encode(), 0)
    return fd




def make_secret(path):
    """A new key shared with the board, in operator.key, for this account alone:
    made at the first start, and again should it go. "" when it cannot be written."""
    key = secrets.token_hex(32)
    try:
        private_write(path, key + "\n")
    except OSError:
        return ""
    return key


def run(rec, lanes=None, stopping=None):
    """The operator itself. On a server it ends when the board says, in an answer
    it sealed, that it forgot this server; on the Mac it never does: it keeps
    trying. On both it acts only on answers the board sealed. It also holds the
    agents it starts (lanes.Lanes, on a server server_lanes), which are ended
    when it ends, before a forgotten server's downloads are removed. lanes and
    stopping are for a test that runs it in a thread of its own: its own Lanes,
    and an event that ends it."""
    mac = bool(rec.get("mac"))
    lock = take_lock(rec)
    if lock is None:
        print("Already running for this account.")
        return 0
    try:
        if not mac and not read_secret(files(rec)["secret"]):
            note(rec, "no operator key here: pair this server again")
            write_state(rec, False, refused=True)
            return 1
        if mac:
            write_state(rec, False)  # says which version runs, for a start that may replace it
        if mac and lanes is None:
            lanes = mac_lanes(rec)
        if not mac and lanes is None:
            lanes = server_lanes(rec)
        LIVE["rec"] = rec
        if lanes is not None:
            if mac:
                # the chosen agents' copies a new pin or a cut-off download left missing, set out first, so
                # the agents brought back below wait for them (lanes.py); on a server the downloads below do this
                lanes.finish_installs()
            lanes.reload()     # the agents the record says were running, brought back on threads of their own
        forgotten = threading.Event()
        ending = threading.Event()
        if lanes is not None:
            # on a server too: its update (update.py) waits on the word for a background command or a request
            threading.Thread(target=publish_quiet, args=(rec, lanes, ending), name="quiet-word", daemon=True).start()
        try:
            return poll_loop(rec, mac, lanes, stopping, forgotten)
        finally:
            ending.set()
            if lanes is not None:
                lanes.close_all()
            if forgotten.is_set():
                # the agents are ended first, above, so none works on with what they run on removed under it
                remove_downloads()
                DOWNLOADS.clear()
    finally:
        os.close(lock)


def poll_loop(rec, mac, lanes, stopping, forgotten=None):
    """Polls until stopping is set, or on a server until the board says, sealed,
    that it forgot this server: forgotten is then set (when given), and 1 is
    returned, for run to remove the downloads once the agents are ended."""
    LIVE["rec"] = rec
    note(rec, "started")
    connected, tries, answers = None, 0, []
    challenge, again = None, False     # what the next poll proves itself over
    downloads_started = False    # on a server: the downloads start once, at the first answer that proves its key

    def trouble(words, refused=False):
        nonlocal connected, answers, tries, challenge, again
        if connected is not False:
            note(rec, words)
            write_state(rec, False, refused=refused)
        connected, answers, challenge, again = False, [], None, False
        time.sleep(BACKOFF[min(tries, len(BACKOFF) - 1)])
        tries += 1

    while stopping is None or not stopping.is_set():
        if mac:
            # the board's address and key are read afresh: a board that moved
            # to another pair, or made a new key, is found at the next poll
            rec = record() or rec
            LIVE["rec"] = rec
            key = read_secret(files(rec)["secret"]) or make_secret(files(rec)["secret"])
            if not key:
                trouble("the operator's key could not be read or made; trying again")
                continue
        else:
            # the key shared with the board, read afresh: pairing again writes a new one
            key = read_secret(files(rec)["secret"])
            if not key:
                trouble("no operator key to read yet; trying again")
                continue
        target = "/operator/poll" if mac else "/remote/link"
        body = {"answers": answers, "version": VERSION}
        if mac and lanes is not None:
            # a pin a pull moved while this ran is downloaded ahead too; how the copies downloaded ahead for
            # the agents stand, which the board's pages cover the board for; while they download, polls are
            # short, so the board hears how far they are every second
            lanes.look_for_missing()
            lanes.retry_updates()       # an update that failed is downloaded again once its wait is over
            told = lanes.downloads_report()
            if told is not None:
                body["setup"] = told
            if lanes.covering():
                target += "?hold=%d" % SETUP_HOLD
        try:
            if mac:
                status, said, proven = sealed_post(rec["board"], target, key, challenge, body, HOLD + SLACK)
            else:
                status, said, proven = door_post(rec["board"], target, rec["server"], key, challenge, body,
                                                 HOLD + SLACK)
        except Unreachable as problem:
            trouble("the board cannot be reached (" + str(problem) + "); trying again")
            continue
        # nothing in an answer the board did not seal is acted on: a program that took the board's port
        # while the board was down, or, on a server whose Tailscale is down, whoever holds the Mac's tailnet
        # address on its network, cannot make this do anything
        if not proven:
            trouble(("an answer on the board's port could not be checked as your board's, " if mac else
                     "an answer at the board's address could not be checked as your board's, ")
                    + "so nothing in it was done; trying again")
            continue
        given = said.get("challenge") if isinstance(said, dict) else None
        challenge = given if isinstance(given, str) and CHALLENGE_SHAPE.fullmatch(given) else None
        if status == 401 and challenge is not None and not again:
            again = True     # the board's first challenge, since it started or since this was away
            continue
        again = False
        if status == 401:
            if not mac and isinstance(said, dict) and said.get("forgotten") is True:
                note(rec, "the board no longer knows this server: pair this server again")
                if read_secret(files(rec)["secret"]) == key and forgotten is not None:
                    # forgotten, not paired again (a new pairing has written another key by now): the
                    # download stops between items, and run removes what it brought once the agents end
                    FORGOTTEN.set()
                    forgotten.set()
                write_state(rec, False, refused=True)
                return 1
            trouble("the board turned away this operator's proof; trying again", refused=True)
            continue
        if status != 200 or not isinstance(said, dict):
            trouble("the board answered a poll with " + str(status) + "; trying again")
            continue
        tries = 0
        if not mac and not downloads_started and not os.environ.get("FACILITATOR_TEST_NO_DOWNLOADS"):
            downloads_started = True
            FORGOTTEN.clear()
            # in the background: the poll must not wait for a download
            start_downloads(rec)
        if connected is not True:
            note(rec, "connected to the board")
            write_state(rec, True)
            if lanes is not None:
                lanes.live_resend()     # the board may have forgotten every list of cards with work running
        connected = True
        asks = said.get("asks") if isinstance(said.get("asks"), list) else []
        answers = []
        for ask in asks[:ASKS_MAX]:
            found = answer_ask(ask, lanes)
            if found is not None:
                answers.append(found)
        if lanes is not None:
            if mac and said.get("setup") == "again":
                lanes.finish_installs()     # the person asked for the downloads that failed to be tried again
            # the agent model setting first (the model, and the harness and effort an answer of a newer
            # board carries), so the starts below take it (lanes.py), and the auto-handoff threshold with it
            if "model" in said:
                lanes.follow(said.get("model"), said.get("harness"), said.get("effort"))
            if "handoff" in said:
                lanes.follow_handoff(said.get("handoff"))
            if "coauthor" in said:
                lanes.follow_coauthor(said.get("coauthor"))
            # the folder of each of this Mac's lanes, in an answer that names them (an older board's does not): an
            # agent whose project's folder was renamed is ended and brought back there. Before the lanes to start
            lanes.follow_folders(said.get("folders"))
            # the projects whose agent is to start by itself, in an answer the board sealed alone
            lanes.want(said.get("wanted"))
            # a handoff that no conversation carries on (a kept doc not answered, or stopped workers' notes waiting for a
            # doc) is started now, whether or not a card waits, on a lane the answer's folders name (when it names them)
            lanes.carry_handoffs(said.get("folders"))
    return 0


def answer_ask(ask, lanes):
    """One question from the board, answered ({id, answer} or {id, error}, None for one with no id): a worker's
    move (an agent's call to /worker-card/move, which the board puts to the operator of the lane's machine) goes
    to the lanes, which hold the record of which card each worker is for, and any other question is the
    folders'."""
    if not (isinstance(ask, dict) and ask.get("op") == WORKER_OP):
        return answer(ask)
    qid, args = ask.get("id"), ask.get("args")
    if not isinstance(qid, str):
        return None
    if lanes is None or not isinstance(args, list) or len(args) != 5 or not all(isinstance(a, str) for a in args):
        return {"id": qid, "error": "the operator does not answer that"}
    lane, agent, worker, card, also = args
    try:
        done, said = lanes.move_worker(lane, agent, worker, card, also == "1")
    except Exception:
        return {"id": qid, "error": "the operator could not move the worker"}
    return {"id": qid, "answer": said} if done else {"id": qid, "error": str(said)[:200]}


def outdated(rec, pid):
    """Whether the operator that runs now, as pid, is of an earlier version than
    this program: its state says so, or says no version at all, as an operator
    from before this check (which polled with the board's agent key) wrote it."""
    st = read_state(rec)
    return st.get("pid") == pid and st.get("version") != VERSION


def before_own_node(rec, pid):
    """Whether the operator that runs now, as pid, is of a version before
    FIRST_OWN_NODE, or says none: it kept the agents in the app's agent host,
    which ended them when the app closed, so it holds none, can start none, and
    is replaced at once whatever its record says."""
    st = read_state(rec)
    version = st.get("version")
    return st.get("pid") == pid and not (isinstance(version, str) and version.isdigit()
                                         and int(version) >= FIRST_OWN_NODE)


def not_quiet(rec, pid):
    """Whether the operator that runs now, as pid, says in its own fresh word
    (quiet.json, written every QUIET_PUBLISH seconds from what its agents run:
    Lanes.nothing_running) that something of its agents runs: a turn, a
    background command, a request for the person's OK, a model cycle after a
    turn. A word that is missing, stale or another operator's says nothing, and
    then the record's mid_turn alone is gone by."""
    try:
        said = json.loads(files(rec)["quiet"].read_text())
    except (OSError, ValueError):
        return False
    if not isinstance(said, dict) or said.get("pid") != pid or said.get("quiet") is not False:
        return False
    when = said.get("t")
    return isinstance(when, (int, float)) and not isinstance(when, bool) and 0 <= time.time() - when <= QUIET_FRESH


def at_work(rec, pid):
    """The lanes of the running operator's agents that are in the middle of a
    turn or a worker (in_a_turn), else, when its own fresh word says something
    of them runs (not_quiet), one entry for that: a replacement waits while
    this is not empty."""
    busy = in_a_turn(rec)
    if not busy and not_quiet(rec, pid):
        busy = ["a background command or a request for the person's OK"]
    return busy


def recorded_programs(rec):
    """[(lane, pid, when it started, agent)] of the programs the operator's
    record (agents.json in its folder) names, as lanes.py keeps them: the pid of
    each agent's program and when that process started (epoch seconds, or None),
    and the agent's name (claude, codex)."""
    folder = Path(rec["home"]) if rec.get("mac") else HERE
    try:
        data = json.loads((folder / "agents.json").read_text())
    except (OSError, ValueError):
        return []
    found = []
    for entry in (data.get("agents") if isinstance(data, dict) else None) or []:
        pid = entry.get("pid") if isinstance(entry, dict) else None
        started = entry.get("pid_start")
        if isinstance(pid, int) and not isinstance(pid, bool) and pid > 1 \
                and isinstance(started, (int, float)) and not isinstance(started, bool):
            found.append((entry.get("lane"), pid, started, entry.get("agent")))
    return found


def program_first(agent):
    """Whether the agent's own program is ended before its adapter is
    (agents.py, end_program_first)."""
    import agents
    return bool((agents.KNOWN.get(agent) or {}).get("end_program_first"))


def end_recorded(rec):
    """Each program the record names that still runs with the start time the
    record holds, ended with everything below it (acp.end_leftover); the
    backstop of a stop that had to kill the operator. How many were ended."""
    import acp
    ended = 0
    for lane, pid, started, agent in recorded_programs(rec):
        if acp.end_leftover(pid, started, program_first=program_first(agent)):
            ended += 1
            note(rec, "ended the program of an agent the operator left running (lane %s)" % lane)
    return ended


def end_programs_first(rec):
    """The own program of each recorded agent whose entry says end_program_first
    (Claude Code) ended, before the operator that holds the adapters' input
    open is killed, so a worker it was running can carry on later (acp.py,
    end_program). How many were ended."""
    import acp
    ended = []

    def one(pid, started):
        if acp.end_program(pid, started, note=lambda words: note(rec, words)):
            ended.append(pid)

    threads = [threading.Thread(target=one, args=(pid, started)) for _, pid, started, agent in recorded_programs(rec)
               if program_first(agent)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return len(ended)


def end(rec, pid, which="lock", force=False):
    """The operator pid ended, and the agents it started with it. True once it is gone.
    force: an operator that has not ended after STOP_WAIT is sent KILL, and each
    program its record names is ended (end_recorded), so a stop always ends the agents."""
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    ends = time.monotonic() + STOP_WAIT      # it ends the agents it started first
    while time.monotonic() < ends and holder(rec, which):
        time.sleep(0.1)
    if force and holder(rec, which):
        note(rec, "the operator (pid %d) did not end within %d seconds, so it is killed and its agents are ended"
             % (pid, STOP_WAIT))
        if rec.get("mac") or which == "lock":
            end_programs_first(rec)
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        ends = time.monotonic() + 5
        while time.monotonic() < ends and holder(rec, which):
            time.sleep(0.1)
        if rec.get("mac") or which == "lock":
            end_recorded(rec)
    return not holder(rec, which)


def in_background(rec, word):
    """This program with a word, in the background in a session of its own, so it
    outlives the login that started it. Its output goes to the log."""
    fd = os.open(str(log_path(rec)), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    try:
        folder = ["--folder", rec["home"]] if rec.get("mac") else []
        subprocess.Popen([sys.executable, "-B", str(Path(__file__).resolve()), *folder, word], cwd=rec["home"],
                         stdin=subprocess.DEVNULL, stdout=fd, stderr=fd, start_new_session=True, close_fds=True)
    finally:
        os.close(fd)


def in_a_turn(rec):
    """The lanes of the agents that are in the middle of a turn, from their
    record (agents.json), which the operator that runs them keeps: in its own
    folder, which on the Mac is the record's home (the board's data/operator)
    and on a server is this folder, not the record's home (~/.facilitator)."""
    import lanes as lanes_module
    return lanes_module.mid_turn(rec["home"] if rec.get("mac") else HERE)


def start(rec, quiet=False):
    """The operator in the background, in a session of its own, so it outlives
    the login that started it. On the Mac, one of an earlier version that runs is
    replaced, so the board's restart, which starts the operator, brings in this
    one: at once when none of its agents is in the middle of a turn, and
    otherwise left running, with a process of its own (succeed) waiting to
    replace it once none is, since replacing it ends its agents' turns. A replacement
    already waiting is ended first, so the one started now has the code on disk, not
    the code the waiting one loaded when an earlier restart started it."""
    waiting = holder(rec, "successor")
    if rec.get("mac") and waiting and waiting > 0:
        note(rec, "ending a waiting replacement (pid %d) so a fresh one starts on the current code" % waiting)
        end(rec, waiting, "successor")
    pid = holder(rec)
    if pid and pid > 0 and rec.get("mac") and outdated(rec, pid):
        busy = [] if before_own_node(rec, pid) else at_work(rec, pid)
        if busy:
            if not holder(rec, "successor"):
                note(rec, "deferring replacement of outdated operator (pid %d): %d agent(s) at work" % (pid, len(busy)))
                in_background(rec, "succeed")
        else:
            note(rec, "an operator of an earlier version was running; it is replaced")
            end(rec, pid)
            pid = holder(rec)
    if pid:
        if not quiet:
            print("Already running. It stays connected to your board in the background.")
        return 0
    in_background(rec, "run")
    ends = time.monotonic() + 5
    while time.monotonic() < ends:
        pid = holder(rec)
        if pid:
            if not quiet:
                print("Started. It connects to your board in the background and reconnects by itself.")
            return 0
        time.sleep(0.1)
    if not quiet:
        print("Could not start. The reason may be in " + str(log_path(rec)))
    return 1


def succeed(rec):
    """On the Mac: wait until the operator of an earlier version that runs has no
    agent at work (a turn, a worker, a background command or a request for the
    person's OK; none to wait for in one from before FIRST_OWN_NODE), end it, and
    run in its place. One waits at a
    time. Nothing is done when the operator that runs is not of an earlier
    version (someone replaced it) or none runs and a stop was asked."""
    waiting = take_lock(rec, "successor")
    if waiting is None:
        return 0
    try:
        while True:
            pid = holder(rec)
            if not pid or pid < 0:
                break
            if not outdated(rec, pid):
                return 0
            if before_own_node(rec, pid) or not at_work(rec, pid):
                note(rec, "replacing outdated operator (pid %d): none of its agents is at work" % pid)
                end(rec, pid)
                break
            time.sleep(SUCCEED_POLL)
    finally:
        os.close(waiting)
    return run(rec)


def stop(rec):
    # a replacement still waiting is told to go first, so it cannot start one as this ends
    waiting = holder(rec, "successor")
    if waiting and waiting > 0:
        end(rec, waiting, "successor")
    pid = holder(rec)
    if not pid or pid < 0:
        print("Not running, so there is nothing to stop." if not pid else "It is running, but it could not be found to stop it.")
        return 0 if not pid else 1
    if not end(rec, pid, force=True):
        print("Could not stop it (process " + str(pid) + ").")
        return 1
    write_state(rec, False)
    print("Stopped." if rec.get("mac")
          else "Stopped. This server is no longer connected to your board.")
    return 0


def node_on_disk():
    """True when this operator's folder holds the pinned Node, stamp and all."""
    try:
        import fetch
        return fetch.node_program(HERE) is not None
    except Exception:
        return False


def status(rec):
    pid = holder(rec)
    st = read_state(rec)
    if not pid:
        print("Not running, so it isn't connected to your board. Start it with: facilitator run" if rec.get("mac")
              else "Not connected to your board: it is not running. Start it with: python3 "
              + str(Path(__file__).resolve()) + " start")
        return 1
    since = time.strftime("%H:%M:%S", time.localtime(st["since"])) if isinstance(st.get("since"), int) else "?"
    if st.get("connected") and st.get("pid") == pid:
        print("✓ Connected to your board, since " + since + ".")
    else:
        print("⚠ Not connected to your board right now; it keeps trying.")
    if not rec.get("mac") and st.get("pid") == pid:
        down = st.get("downloads") if isinstance(st.get("downloads"), dict) else {}
        for what, label in (("node", "Node 22"), ("claude", "Facilitator's copy of Claude Code"),
                            ("codex", "Facilitator's copy of Codex")):
            got = down.get(what)
            if not isinstance(got, dict):
                if what == "node":
                    print("✓ Node 22 is downloaded." if node_on_disk() else "… Node 22 is not downloaded yet.")
                continue
            if got.get("state") == "ready":
                print("✓ " + label + " is downloaded.")
            elif got.get("state") == "failed":
                if what == "node":
                    why = str(got.get("why", ""))
                    print("⚠ " + label + " could not be downloaded: " + why + ("" if why.endswith(".") else "."))
                else:
                    print("⚠ " + str(got.get("why") or label + " could not be downloaded."))
            else:
                print("… " + label + " is downloading.")
    return 0


def terminated(signum, frame):
    raise KeyboardInterrupt


def unsigned(answers, folder):
    """One line for each agent answered y that the person is not signed in to
    (agents.sign_in_of, the same check a board set up earlier is told by), each
    saying to sign in and run setup again; none when all are signed in."""
    import agents
    lines = []
    for name in agents.CHOICE:
        if not answers.get(name):
            continue
        entry = agents.KNOWN[name]
        if entry.get("own"):
            continue    # the person's own program: its sign-in is not read here
        there, why = agents.sign_in_of(name, entry, folder=folder)
        if there and why is None:
            continue
        label = entry["label"]
        if why:
            # in Terminal there is no Settings to sign in from: the command is the fix
            why = why.replace(agents.CLAUDE_FIX, agents.CLAUDE_FIX_TERMINAL).replace(agents.CODEX_FIX, agents.CODEX_FIX_TERMINAL)
        lines.append(why + " Then run setup again." if there else
                     "%s is not signed in on this machine. Sign in to %s, then run setup again." % (label, label))
    return lines


MEGABYTE = 1000000          # the bytes a megabyte is in the count of a download
DOWNLOAD_LINES = "FACILITATOR_DOWNLOAD_LINES"   # "1": setup's installer reads the count's lines and draws them itself


def redraw_start(length):
    """What a line drawn again in place begins with: a carriage return and the line erased. On
    Windows the console keeps its own screen and puts a line wider than it is on more rows, of
    which the erase takes only the last one, so there the cursor first goes up the rows the
    last drawing (length characters) took at the console's width and everything below is erased."""
    if sys.platform == "win32":
        columns = shutil.get_terminal_size().columns
        up = (length - 1) // columns if length > 0 and columns > 0 else 0
        if up:
            return "\r\x1b[%dA\x1b[J" % up
    return "\r\x1b[2K"


class Count:
    """How much of a copy has come down, in the words of its "Downloading X" line:
    "Downloading X: 45 of 188 MB", or "Downloading X: 45 MB so far" when the size to
    come is not known. Whole megabytes, shown again only when they change. A terminal
    (way "place") has the line drawn again in place, a carriage return and the line
    erased; setup's installer (way "lines", DOWNLOAD_LINES) is sent each as a line of
    its own, which it shows in place of the one before."""

    def __init__(self, words, total, way):
        self.words = words
        self.way = way
        self.size = total
        self.total = None if total is None else max(1, (total + MEGABYTE // 2) // MEGABYTE)
        self.shown = None
        self.length = len(words)    # the characters on the line now: the words alone, until a count is drawn

    def text(self, done):
        brought = done // MEGABYTE
        if self.total is None:
            return "%s: %d MB so far" % (self.words, brought)
        if done >= self.size:
            # all of it is as many megabytes as it is said to be; a copy that brings more than it said
            # is to bring as much as it brought (the board's own tracker, agents.Downloads.moved, does the same)
            self.total = max(self.total, brought)
            brought = self.total
        return "%s: %d of %d MB" % (self.words, brought, self.total)

    def moved(self, done):
        """The bytes brought so far, as fetch.install_pin tells them. What cannot be shown (the
        reader has gone) never stops the download."""
        text = self.text(done)
        if text == self.shown:
            return
        self.shown = text
        try:
            if self.way == "place":
                sys.stdout.write(redraw_start(self.length) + text)
                self.length = len(text)
            else:
                sys.stdout.write(text + "\n")
            sys.stdout.flush()
        except (OSError, ValueError):
            pass


def count_way():
    """How a download's count is shown here: "place" on a terminal, "lines" for setup's installer,
    which asks for them (DOWNLOAD_LINES), and None for anything else, where a download is
    its two lines as before."""
    try:
        if sys.stdout.isatty():
            return "place"
    except (AttributeError, ValueError):
        pass
    return "lines" if os.environ.get(DOWNLOAD_LINES) == "1" else None


def download_copy(name, entry, folder):
    """Facilitator's own copy of one agent, downloaded into the operator folder, in the words
    setup and Settings show: "X is ready." alone when the copy is there already, else
    "Downloading X" and then "X is ready.". Where the count of the download is shown
    (count_way) the line says how much has come down while it does, and is the plain
    "Downloading X" again once it has ended. Returns 0, or 1 after printing the reason of a
    download that failed, its first line after a warning sign and the rest indented."""
    import agents
    label = agents.copy_of(entry["label"])
    if agents.installed(name, entry, folder=folder) is not None:
        print("%s is ready." % label)
        return 0
    words = "Downloading %s" % label
    way = count_way()
    if way == "place":
        sys.stdout.write(words)     # the line stays open, for the count to draw again
    else:
        print(words)
    sys.stdout.flush()
    refused = None
    count = None
    try:
        if way is None:
            agents.install(name, entry, folder)
        else:
            try:
                total = agents.download_size(entry)
            except Exception:
                total = None
            count = Count(words, total, way)
            count.moved(0)
            agents.install(name, entry, folder, progress=count.moved)
    except agents.AgentUnavailable as problem:
        refused = problem
    finally:
        if way == "place":
            sys.stdout.write(redraw_start(count.length if count else len(words)) + words + "\n")
            sys.stdout.flush()
    if refused is not None:
        first, *rest = str(refused).splitlines() or [""]
        print("\N{WARNING SIGN} " + first)
        for line in rest:
            print("  " + line)
        return 1
    print("%s is ready." % label)
    return 0


def agents_command(words):
    """agents --claude y|n --codex y|n [--NAME y|n for each other agent in agents.CHOICE]
    --folder DIR: record the answers of setup's questions in DIR/agents/chosen.json, then
    download Facilitator's copy of each agent answered y, one after another, and then check
    the sign-in of each (so the check always finds Facilitator's own copy). An agent that
    runs the person's own program (Gemini's agy) is not downloaded: it is only checked to be
    installed and new enough, and its sign-in is not read. A name outside agents.CHOICE, or
    one given twice, is refused. Exits 0 when
    every chosen agent is installed and signed in, 1 with the reason when one is
    not installed, 2 when the words are not these, or when both answers are n
    (nothing is written then), and 3 when an agent answered y is not signed in
    (the answers are written and the copies downloaded by then). Its own words
    for that say so, each starting with a warning sign; in the app's setup
    window (FACILITATOR_INSTALL_FROM_APP=1) it says nothing and exits 3, for the
    app to sign the person in itself (the sign-in command below). Each other
    line that stops it starts with a warning sign."""
    import agents
    answers, folder, i = {}, None, 0
    while i < len(words):
        word = words[i]
        value = words[i + 1] if i + 1 < len(words) else None
        if word[:2] == "--" and word[2:] in agents.CHOICE and value in ("y", "n") and word[2:] not in answers:
            answers[word[2:]] = value == "y"
        elif word == "--folder" and value and folder is None:
            folder = Path(value)
        else:
            break
        i += 2
    if i < len(words) or not set(agents.REQUIRED) <= set(answers) or folder is None:
        print("usage: agent_operator.py agents --claude y|n --codex y|n --folder DIR")
        return 2
    if not any(answers.values()):
        return 2
    try:
        agents.write_chosen(folder, answers)
    except OSError as problem:
        print("\N{WARNING SIGN} Could not record the answers: %s." % (problem.strerror or type(problem).__name__))
        return 1
    for name in agents.CHOICE:
        if not answers.get(name):
            continue
        entry = agents.KNOWN[name]
        if entry.get("own"):
            state = agents.own_check(entry)[0]
            if state != "found":
                print("\N{WARNING SIGN} " + agents.own_setup_line(entry, state))
                return 1
            continue
        if download_copy(name, entry, folder) != 0:
            return 1
    stops = unsigned(answers, folder)
    if stops:
        if os.environ.get("FACILITATOR_INSTALL_FROM_APP") != "1":
            for line in stops:
                print("\N{WARNING SIGN} " + line)
        return 3
    return 0


def own_program(name, entry, folder):
    """Facilitator's current copy of an agent: the program that signs in and answers its status,
    or None when that copy is not downloaded (a new pin leaves it so until it is), and for an
    agent that runs the person's own program, which Facilitator has no copy of."""
    import agents
    if entry.get("own"):
        return None
    where = agents.installed(name, entry, folder=folder)
    if where is None:
        return None
    return agents.claude_code(entry, where) if entry.get("claude_code") else agents.codex_native(entry, where)


def state_of(name, entry, folder):
    """Where an agent's sign-in stands (agents.sign_in_state): the operator's own read of
    Facilitator's copy, else of the person's own program (agents.sign_in_of, the same rule a
    board set up earlier is told by), and "signed-out" when there is neither. For an agent that
    runs the person's own program, whose sign-in is not read here: "missing" when there is none,
    "old" when it is too old or does not say its version, else "unread"."""
    import agents
    if entry.get("own"):
        return {"missing": "missing", "silent": "old", "old": "old"}.get(agents.own_check(entry)[0], "unread")
    there, why = agents.sign_in_of(name, entry, os.environ, folder=folder)
    return agents.sign_in_state(why) if there else "signed-out"


def sign_in_command(words):
    """sign-in --folder DIR [--without claude|codex]: what the app's setup window runs to
    sign the person in to each agent answered y in DIR/agents/chosen.json, in agents.CHOICE
    order, and then to see where each stands. One line of JSON, exit 0:

      {"env": {...}, "agents": [{"name", "label", "argv", "state"}, ...]}

    env is the clean environment (acp.clean_environment) of the environment this was
    started with: the one the sign-in program must run with, so that what it writes is
    what the operator reads. argv is Facilitator's own copy of the agent and the words
    that sign in (agents.LOGIN_WORDS), never a program found on PATH. state is where the
    operator's own read of the sign-in puts it (agents.sign_in_state): ok, signed-out,
    api-key, other-way or unread. With --without, the person goes on without that agent
    (one they cannot sign in to, such as Claude Code on a free plan): it is recorded as a
    no, as long as another agent stays answered y, and the answer is of the agents left.
    In this form nothing is downloaded or signed in. Exits 1 with one plain line when no answers
    are recorded, a chosen copy is not downloaded, or the agent named is the only one left,
    and 2 when the words are not these.

    Three more forms serve the board and Settings. Each takes any agent in agents.CHOICE,
    not only those the board uses (used: answered yes in chosen.json, or both when no answers
    are recorded), and exits 1 with one plain line for a name that is not one of them, and 2
    when the words are not these:

    --states: the board's read, one line of JSON, exit 0,

      {"agents": [{"name", "label", "state", "used"}, ...]}

      for every agent in agents.CHOICE order. state is as above, read from Facilitator's copy,
      else from the person's own program when no copy is downloaded, and "signed-out" when there
      is neither; used is true or false. It never prints an environment or a program's path.

    --agent NAME: the form Settings' sign-in uses: it signs in and turns the agent on. It
      prints what Settings runs to sign in to that one agent, as setup's line is,
      {"env": {...}, "agents": [one entry]}, the entry with "used" too and argv null when
      Facilitator's current copy is not downloaded (in place of exit 1), and state read as
      --states reads it. When the state read for an agent that is not used is "ok", it turns
      the agent on: it records a yes for it in chosen.json (the answers there, and this one
      true) before it prints, so the entry says used true. It records nothing for any other
      state, and nothing for an agent that is used already.

    --download NAME: downloads Facilitator's copy of that agent, used or not, as setup does,
      printing "Downloading Facilitator's copy of X" and "Facilitator's copy of X is ready.";
      on a terminal (the box in Settings) the first line says how much has come down while
      it does, "Downloading Facilitator's copy of X: 45 of 188 MB", or "45 MB so far" when
      the size is not known (Count); a failure prints its reason after a warning sign and exits 1."""
    import acp
    import agents
    usage = "usage: agent_operator.py sign-in --folder DIR [--without claude|codex]"
    without = None
    form = None
    if len(words) == 3 and words[2] == "--states":
        form, words = ("--states", None), words[:2]
    elif len(words) == 4 and words[2] in ("--agent", "--download"):
        form, words = (words[2], words[3]), words[:2]
    elif len(words) == 4 and words[2] == "--without" and words[3] in agents.CHOICE:
        without, words = words[3], words[:2]
    if len(words) != 2 or words[0] != "--folder" or not words[1]:
        print(usage)
        return 2
    folder = Path(words[1])
    if form is not None:
        return sign_in_for_board(form, folder)
    said = agents.chosen(folder)
    if said is None:
        print("Setup has not recorded which of Claude Code and Codex you use.")
        return 1
    if without is not None:
        left = dict(said, **{without: False})
        if not said[without] or not any(left.values()):
            print("Facilitator needs one of Claude Code and Codex to go on.")
            return 1
        try:
            agents.write_chosen(folder, left)
        except OSError as problem:
            print("Could not record the answer: %s." % (problem.strerror or type(problem).__name__))
            return 1
        said = left
    found = []
    for name in agents.CHOICE:
        if not said[name] or agents.KNOWN[name].get("own"):
            continue    # the person's own program has no sign-in form here
        entry = agents.KNOWN[name]
        program = own_program(name, entry, folder)
        if program is None:
            print("%s is not downloaded." % agents.copy_of(entry["label"]))
            return 1
        reader = agents.read_sign_in if entry.get("claude_code") else agents.read_codex_sign_in
        found.append({"name": name, "label": entry["label"], "argv": [str(program), *agents.LOGIN_WORDS[name]],
                      "state": agents.sign_in_state(reader(program, os.environ))})
    print(json.dumps({"env": acp.clean_environment(None, os.environ), "agents": found}))
    return 0


def sign_in_for_board(form, folder):
    """The three forms of sign-in the board and Settings ask (see sign_in_command): form is
    ("--states", None), ("--agent", NAME) or ("--download", NAME). For an agent that runs
    the person's own program, --download is refused with one line and --agent never records a
    yes (its state is never "ok") and gives argv null."""
    import acp
    import agents
    flag, name = form
    used = agents.wanted_names(agents.KNOWN, folder)
    if flag == "--states":
        print(json.dumps({"agents": [{"name": n, "label": agents.KNOWN[n]["label"],
                                      "state": state_of(n, agents.KNOWN[n], folder), "used": n in used}
                                     for n in agents.CHOICE if n in agents.KNOWN]}))
        return 0
    if name not in agents.CHOICE or name not in agents.KNOWN:
        print("Facilitator does not know an agent named %s." % json.dumps(name[:40]))
        return 1
    entry = agents.KNOWN[name]
    if flag == "--download":
        if entry.get("own"):
            print("Facilitator does not download %s: it uses the one on your Mac." % entry["label"])
            return 1
        return download_copy(name, entry, folder)
    state = state_of(name, entry, folder)
    if state == "ok" and name not in used:
        # signed in to an agent the board did not use: it is used from now on (when no answers are
        # recorded both are used already, so a record is only ever added to)
        answers = agents.chosen(folder)
        if answers is not None:
            try:
                agents.write_chosen(folder, dict(answers, **{name: True}))
            except OSError as problem:
                print("Could not record the answer: %s." % (problem.strerror or type(problem).__name__))
                return 1
        used = agents.wanted_names(agents.KNOWN, folder)
    program = own_program(name, entry, folder)
    print(json.dumps({"env": acp.clean_environment(None, os.environ),
                      "agents": [{"name": name, "label": entry["label"],
                                  "argv": [str(program), *agents.LOGIN_WORDS[name]] if program is not None else None,
                                  "state": state, "used": name in used}]}))
    return 0


def main(argv):
    global FOLDER
    words = argv[1:]
    if words[:1] == ["agents"]:
        return agents_command(words[1:])
    if words[:1] == ["sign-in"]:
        return sign_in_command(words[1:])
    if words[:1] == ["--folder"] and len(words) > 1:
        FOLDER, words = Path(words[1]), words[2:]
    if words == ["update"] and not FOLDER:
        import update
        return update.main(["update"])
    if words not in (["start"], ["start", "--quiet"], ["stop"], ["status"], ["run"], ["succeed"]) \
            or (words == ["succeed"] and not FOLDER):
        print("usage: agent_operator.py [--folder DIR] start | stop | status | run  (on a server also: update)")
        return 2
    rec = record()
    if rec is None:
        print("Not set up on this Mac yet. Run: facilitator run" if FOLDER
              else "This server is not paired yet. On your Mac, run: facilitator remote pair --name NAME")
        return 1
    if words[0] in ("run", "succeed"):
        # stop ends the agents this started, which a bare SIGTERM would leave behind
        # in sessions of their own
        signal.signal(signal.SIGTERM, terminated)
        try:
            return run(rec) if words[0] == "run" else succeed(rec)
        except KeyboardInterrupt:
            return 0
    if words[0] == "start":
        return start(rec, quiet=words[1:] == ["--quiet"])
    return stop(rec) if words[0] == "stop" else status(rec)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
