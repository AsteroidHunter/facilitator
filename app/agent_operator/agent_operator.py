#!/usr/bin/env python3
"""This server's operator: its connection to the owner's Facilitator board.

A process of the owner's own account on this server, started by the setup
program (pair.py) and by the agent's helper whenever it is not running. It
connects out to the board's agent door over the tailnet with this server's key
and holds a short poll there (board.py); on a poll the board hands it the
folder picker's questions about this server, and the next poll carries the
answers back (folders.py). It answers three questions and no others: a
folder's subfolders, a new folder, and a folder's real path with its
repository, all inside this account's home, with no link followed out of it,
no hidden folder and the same limits and words as the board's own folder
picker. It runs no command and reads no file but the few git keeps to say
where a repository is. While the board cannot be reached it tries again,
sooner at first and then every 15 seconds; nothing else on this server
depends on it. Each poll also tells the board which version of the operator
this is.

    python3 agent_operator.py start     run in the background, one per account
    python3 agent_operator.py stop      stop it
    python3 agent_operator.py status    whether it runs and whether the board answers
    python3 agent_operator.py run       run in the foreground

It lives in ~/.facilitator/operator, with remote.json beside it. Its files are
in ~/.facilitator, for this account alone: the server's key (server.key), the
lock that keeps it to one (operator.lock), what it last heard (operator.state)
and a short log (operator.log), which never holds a key or an address. Runs on
python3 3.7 and newer, standard library only."""

import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from board import BACKOFF, HOLD, SLACK, Unreachable, post  # noqa: E402
from folders import OPS, answer  # noqa: E402

REMOTE_FILE = HERE / "remote.json"
VERSION = "1"                  # sent in each poll; the board keeps it with the server
ASKS_MAX = 8                   # questions one poll may bring
LOG_MAX = 256 * 1024           # bytes of operator.log before it is started afresh


# ---- this account's files -------------------------------------------------------------

def record():
    """remote.json beside this program: {server, name, board, home}, home
    being ~/.facilitator. None when this was not set up on a server."""
    try:
        rec = json.loads(REMOTE_FILE.read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(rec, dict) or not isinstance(rec.get("home"), str) or not rec["home"].startswith("/") \
            or not isinstance(rec.get("board"), str) or not re.fullmatch(r"https?://[^/?#\s]+", rec["board"]):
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
    return {"key": home / "server.key", "lock": home / "operator.lock", "state": home / "operator.state",
            "log": home / "operator.log"}


def note(rec, words):
    """One line in operator.log, with the time. A log past LOG_MAX starts again."""
    path = files(rec)["log"]
    try:
        if path.exists() and path.stat().st_size > LOG_MAX:
            os.replace(str(path), str(path) + ".1")
        fd = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + words + "\n")
    except OSError:
        pass


def write_state(rec, connected, refused=False):
    try:
        private_write(files(rec)["state"], json.dumps({"connected": connected, "refused": refused,
                                                       "since": round(time.time()), "pid": os.getpid()}) + "\n")
    except OSError:
        pass


def read_state(rec):
    try:
        st = json.loads(files(rec)["state"].read_text())
    except (OSError, ValueError):
        return {}
    return st if isinstance(st, dict) else {}


def holder(rec):
    """The pid of the operator that runs now, or None. Read off the lock, which
    the kernel lets go of however the operator ended, so a stale pid in the file
    is never taken for a live one."""
    path = files(rec)["lock"]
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


def take_lock(rec):
    """The lock for this operator, held until the process ends, or None when
    another operator holds it."""
    fd = os.open(str(files(rec)["lock"]), os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return None
    os.ftruncate(fd, 0)
    os.pwrite(fd, str(os.getpid()).encode(), 0)
    return fd




def run(rec):
    """The operator itself, until it is stopped or the board refuses its key."""
    lock = take_lock(rec)
    if lock is None:
        print("The operator already runs.")
        return 0
    try:
        key = files(rec)["key"].read_text().strip()
    except OSError:
        note(rec, "no server key here: pair this server again")
        write_state(rec, False, refused=True)
        return 1
    url = rec["board"].rstrip("/") + "/remote/link"
    note(rec, "started")
    connected, tries, answers = None, 0, []
    while True:
        try:
            status, said = post(url, key, {"answers": answers, "version": VERSION}, HOLD + SLACK)
        except Unreachable as problem:
            if connected is not False:
                note(rec, "the board cannot be reached (" + str(problem) + "); trying again")
                write_state(rec, False)
            connected, answers = False, []
            time.sleep(BACKOFF[min(tries, len(BACKOFF) - 1)])
            tries += 1
            continue
        if status == 401:
            note(rec, "the board no longer knows this server's key: pair this server again")
            write_state(rec, False, refused=True)
            return 1
        if status != 200 or not isinstance(said, dict):
            if connected is not False:
                note(rec, "the board answered a poll with " + str(status) + "; trying again")
                write_state(rec, False)
            connected, answers = False, []
            time.sleep(BACKOFF[min(tries, len(BACKOFF) - 1)])
            tries += 1
            continue
        tries = 0
        if connected is not True:
            note(rec, "connected to the board")
            write_state(rec, True)
        connected = True
        asks = said.get("asks") if isinstance(said.get("asks"), list) else []
        answers = [a for a in (answer(ask) for ask in asks[:ASKS_MAX]) if a is not None]


def start(rec, quiet=False):
    """The operator in the background, in a session of its own, so it outlives
    the login that started it."""
    pid = holder(rec)
    if pid:
        if not quiet:
            print("The operator already runs" + (" (pid " + str(pid) + ")." if pid > 0 else "."))
        return 0
    log = files(rec)["log"]
    fd = os.open(str(log), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
    try:
        subprocess.Popen([sys.executable, "-B", str(Path(__file__).resolve()), "run"], cwd=rec["home"],
                         stdin=subprocess.DEVNULL, stdout=fd, stderr=fd, start_new_session=True, close_fds=True)
    finally:
        os.close(fd)
    ends = time.monotonic() + 5
    while time.monotonic() < ends:
        pid = holder(rec)
        if pid:
            if not quiet:
                print("The operator runs in the background (pid " + str(pid) + ").")
            return 0
        time.sleep(0.1)
    if not quiet:
        print("The operator did not start; see " + str(log))
    return 1


def stop(rec):
    pid = holder(rec)
    if not pid or pid < 0:
        print("The operator is not running." if not pid else "The operator runs, but its pid could not be read.")
        return 0 if not pid else 1
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    ends = time.monotonic() + 5
    while time.monotonic() < ends and holder(rec):
        time.sleep(0.1)
    if holder(rec):
        print("The operator did not stop (pid " + str(pid) + ").")
        return 1
    write_state(rec, False)
    print("The operator is stopped.")
    return 0


def status(rec):
    pid = holder(rec)
    st = read_state(rec)
    if not pid:
        print("The operator is not running. Start it with: python3 " + str(Path(__file__).resolve()) + " start")
        return 1
    since = time.strftime("%H:%M:%S", time.localtime(st["since"])) if isinstance(st.get("since"), int) else "?"
    if st.get("connected") and st.get("pid") == pid:
        print("The operator runs (pid " + str(pid) + ") and is connected to the board, since " + since + ".")
    else:
        print("The operator runs (pid " + str(pid) + ") but the board cannot be reached now; it keeps trying.")
    return 0


def main(argv):
    words = argv[1:]
    if words not in (["start"], ["start", "--quiet"], ["stop"], ["status"], ["run"]):
        print("usage: agent_operator.py start | stop | status | run")
        return 2
    rec = record()
    if rec is None:
        print("This is not set up on a server: pair it first (facilitator remote pair --name NAME, on the Mac).")
        return 1
    if words[0] == "run":
        try:
            return run(rec)
        except KeyboardInterrupt:
            return 0
    if words[0] == "start":
        return start(rec, quiet=words[1:] == ["--quiet"])
    return stop(rec) if words[0] == "stop" else status(rec)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
