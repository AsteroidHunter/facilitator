#!/usr/bin/env python3
"""Pair this server with the owner's Facilitator board, from the server.

The owner runs it here, logged in to this server by hand, with the line
`facilitator remote pair` prints on the Mac:

    curl -fsS --noproxy '*' http://ADDRESS:8870/remote/setup | python3 -c "CHECK" http://ADDRESS:8870 SHA256

where CHECK runs this program only when its SHA-256 is the SHA256 after it,
the one the Mac printed. It asks for the pairing code printed with that line,
trades it at the board's agent door for this server's own key and the key its
operator shares with the board (operator.key), checks the
files that come with the key against FILES_SHA256, puts the skill, the runbook
and the docs in ~/.facilitator/skill and the operator in
~/.facilitator/operator (keeping the Node and the agent copies an earlier pairing
downloaded there and the operator's record of the agents it started, but not the
lanes' keys it held, which pairing again ends; and noting which agents the Mac's
setup chose, in agents/chosen.json), links the skill where Claude Code and Codex look for
skills (never over anything else), stops the link program of an earlier
pairing (scripts/link.py) and removes it, and starts this server's operator
(agent_operator.py), which connects out to the board and keeps trying while
the Mac is away. Everything it writes is for this account alone. The
code is read from the terminal, never from the command line, where other
accounts here could see it, and nothing logs in anywhere. Run it again with
a new code to bring a newer skill here or to pair afresh.

Runs on python3 3.7 and newer, standard library only."""

import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

TOP_NAME = ".facilitator"
SKILL_LINK = Path(".agents") / "skills" / "facilitator"
OPERATOR_DIR = "app/agent_operator/"   # where the board's checkout keeps the operator's files
OPERATOR_NAME = "operator"             # its folder in ~/.facilitator
AGENT_NAMES = "app/agent_names.py"     # the board's rule for a model's class, which lanes.py reads: put flat beside it
CONNECT_WAIT = 15      # seconds the operator is given to reach the board before this says so
# the shape of the keys the board makes, as onboard.py checks a lane's key:
# a server key of any other shape is refused before anything is written
KEY_SHAPE = re.compile(r"[A-Za-z0-9_-]{20,100}")
# the shape of the key this server's operator shares with the board (operator.key)
OPERATOR_KEY_SHAPE = re.compile(r"[0-9a-f]{64}")

# no proxy, ever: a proxy named in this account's settings would be handed
# the pairing code and the key that comes back
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# the SHA-256 of the files the board sends with this server's key, which the
# board writes in here as its door hands this program out. The pairing line
# ran this program only when its own SHA-256 was the one the Mac printed, so
# files that do not match this are refused before anything is written
FILES_SHA256 = ""


def say(line=""):
    print(line, flush=True)


def stop(*lines):
    for line in lines:
        say(line)
    sys.exit(1)


def board_url(text):
    """The board's door as `facilitator remote pair` printed it: http or
    https, a host and a port, nothing after them."""
    text = (text or "").strip().rstrip("/")
    if not re.fullmatch(r"https?://(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)(:[0-9]{1,5})?", text):
        stop("That is not the board's address. Copy the whole line `facilitator remote pair` printed on the Mac.")
    return text


def read_code():
    """The pairing code, typed or pasted at the terminal, which is where it
    has to come from: standard input is the program itself when it is piped
    in. Opened as getpass opens it, unbuffered, since a terminal cannot be
    opened for buffered reading and writing at once. With no terminal (a
    test, or a pipe of its own) the first line of standard input."""
    try:
        fd = os.open("/dev/tty", os.O_RDWR | os.O_NOCTTY)
    except OSError:
        return sys.stdin.readline().strip()
    try:
        os.write(fd, b"Pairing code from the Mac: ")
        line = b""
        while not line.endswith(b"\n") and len(line) < 256:
            chunk = os.read(fd, 256)
            if not chunk:
                break
            line += chunk
        return line.decode("utf-8", "replace").strip()
    finally:
        os.close(fd)


def private_dir(path):
    """A folder for this account alone, refused when it is a link or a file."""
    if path.is_symlink() or (path.exists() and not path.is_dir()):
        stop(str(path) + " is not a folder; move it aside and run this again.")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.stat().st_uid != os.getuid():
        stop(str(path) + " belongs to another account.")
    os.chmod(str(path), 0o700)


def private_write(path, text, mode=0o600):
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(str(tmp), mode)
    os.replace(str(tmp), str(path))


def trade(board, code):
    """The code for this server's key and the skill's files."""
    home = os.path.expanduser("~")
    asked = {"host": socket.gethostname(), "home": home, "top": os.path.realpath(home)}
    request = urllib.request.Request(board + "/remote/pair", data=json.dumps(asked).encode(), method="POST",
                                     headers={"Authorization": "Bearer " + code,
                                              "Content-Type": "application/json"})
    try:
        with OPENER.open(request, timeout=60) as response:
            raw, status = response.read(), response.status
    except urllib.error.HTTPError as refused:
        with refused:
            raw, status = refused.read(), refused.code
    except (urllib.error.URLError, OSError, ValueError):
        stop("The board did not answer. Check that the Mac is awake, the board is running and",
             "Tailscale is on, here and there, then run the line again.")
    try:
        said = json.loads(raw)
    except ValueError:
        said = None
    if status != 200:
        stop("The board refused: " + (said or {}).get("error", "status " + str(status)) + ".")
    if (not isinstance(said, dict) or not isinstance(said.get("key"), str) or not isinstance(said.get("server"), str)
            or not isinstance(said.get("name"), str) or not isinstance(said.get("files"), dict)
            or not KEY_SHAPE.fullmatch(said["key"]) or not isinstance(said.get("operator_key"), str)
            or not OPERATOR_KEY_SHAPE.fullmatch(said["operator_key"]) or not chosen_shape(said.get("agents"))):
        stop("The board's answer could not be read; nothing was changed here.")
    if hashlib.sha256(json.dumps(said["files"], sort_keys=True).encode()).hexdigest() != FILES_SHA256:
        stop("The files that came back did not match the ones on your Mac, so nothing was changed here.")
    return said


def chosen_shape(agents):
    """The agents the Mac's setup chose, {"claude": bool, "codex": bool}, or None when
    it never asked: the only two shapes this takes."""
    return agents is None or (isinstance(agents, dict) and set(agents) == {"claude", "codex"}
                              and all(isinstance(v, bool) for v in agents.values()))


def keep_installed(held, fresh):
    """What an earlier pairing downloaded and the new operator folder can use as it
    is: the Node folder, and each agent's installed copy of the pin the new lockfile
    names (a folder named for the first 16 hex digits of its lockfile's SHA-256),
    moved into the new folder, so pairing again does not download them again. A copy
    of a pin the new lockfile has replaced is not kept. Each is read by its own stamp
    before it is used, so a copy that does not match is never started. The
    operator's record of the agents it started (agents.json, which holds no key)
    goes along, so their conversations carry on; the lanes' keys (lanes/) do not,
    since the board takes them only from the pairing that made them."""
    def plain(path):
        return path.is_dir() and not path.is_symlink()
    if plain(held / "node"):
        os.rename(str(held / "node"), str(fresh / "node"))
    record = held / "agents.json"
    if record.is_file() and not record.is_symlink():
        os.rename(str(record), str(fresh / "agents.json"))
    kinds = held / "agents"
    if not plain(kinds):
        return
    for kind in sorted(kinds.iterdir()):
        if not plain(kind):
            continue
        try:
            current = hashlib.sha256((fresh / "agents" / kind.name / "package-lock.json").read_bytes()).hexdigest()[:16]
        except OSError:
            continue    # the new files name no pin for it
        pin = kind / current
        if plain(pin):
            (fresh / "agents" / kind.name).mkdir(mode=0o700, parents=True, exist_ok=True)
            os.rename(str(pin), str(fresh / "agents" / kind.name / current))


def safe_rel(rel):
    """A file of the skill's, by a path that stays inside the skill folder."""
    parts = Path(rel).parts
    return (isinstance(rel, str) and parts and not Path(rel).is_absolute()
            and all(p not in ("", ".", "..") for p in parts))


def put_skill(top, said, board):
    """The skill in ~/.facilitator/skill and the operator in
    ~/.facilitator/operator, each swapped in whole. The files the board sent
    under app/agent_operator/ are the operator's, put flat in its folder."""
    skill, new, old = top / "skill", top / "skill.new", top / "skill.old"
    operator, op_new, op_old = top / OPERATOR_NAME, top / "operator.new", top / "operator.old"
    for tmp in (new, op_new):
        shutil.rmtree(str(tmp), ignore_errors=True)
    for rel, entry in sorted(said["files"].items()):
        if not safe_rel(rel) or not isinstance(entry, list) or len(entry) != 2 or not isinstance(entry[0], str):
            for tmp in (new, op_new):
                shutil.rmtree(str(tmp), ignore_errors=True)
            stop("The board sent a file this setup does not take; nothing was changed here.")
        if rel.startswith(OPERATOR_DIR):
            path = op_new / rel[len(OPERATOR_DIR):]
        elif rel == AGENT_NAMES:
            path = op_new / "agent_names.py"
        else:
            path = new / rel
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(path, entry[0], 0o700 if rel.endswith((".py", "/scripts/onboard")) else 0o600)
    remote = {"server": said["server"], "name": said["name"], "board": board, "home": str(top)}
    for tmp in (new, op_new):
        tmp.mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(tmp / "remote.json", json.dumps(remote, indent=1) + "\n")
    if said.get("agents") is not None:
        (op_new / "agents").mkdir(mode=0o700, parents=True, exist_ok=True)
        private_write(op_new / "agents" / "chosen.json", json.dumps(said["agents"], sort_keys=True) + "\n")
    if operator.is_dir() and not operator.is_symlink():
        keep_installed(operator, op_new)
    for held, fresh, aside in ((skill, new, old), (operator, op_new, op_old)):
        shutil.rmtree(str(aside), ignore_errors=True)
        if held.exists() or held.is_symlink():
            os.rename(str(held), str(aside))
        os.rename(str(fresh), str(held))
        shutil.rmtree(str(aside), ignore_errors=True)
    return skill


def retire_old_link(top):
    """The link program an earlier pairing left (scripts/link.py in the skill,
    with its link.* files in ~/.facilitator): stopped, by its own stop when
    the program is still there and by its lock otherwise, before the skill is
    swapped. Its files are removed by drop_old_link once the skill is."""
    script = top / "skill" / SKILL_LINK / "scripts" / "link.py"
    if script.is_file():
        try:
            subprocess.run([sys.executable, "-B", str(script), "stop"], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=30)
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        fd = os.open(str(top / "link.lock"), os.O_RDWR)
    except OSError:
        return
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            try:
                pid = int(os.pread(fd, 32, 0).decode().strip() or 0)
            except (OSError, ValueError):
                pid = 0
            if pid > 1:
                try:
                    os.kill(pid, signal.SIGTERM)
                except OSError:
                    pass
                ends = time.monotonic() + 5
                while time.monotonic() < ends:
                    try:
                        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except OSError:
                        time.sleep(0.1)
    finally:
        os.close(fd)


def drop_old_link(top):
    """What the link program left in ~/.facilitator, removed."""
    for name in ("link.lock", "link.state", "link.log", "link.log.1", "link.state.tmp"):
        try:
            (top / name).unlink()
        except OSError:
            pass


def link_skill(home, skill):
    """The skill where Claude Code and Codex look for skills, unless
    something else already holds that name. Answers {link: made, kept or
    taken}."""
    target = skill / SKILL_LINK
    out = {}
    for parent in (home / ".agents" / "skills", home / ".claude" / "skills"):
        link = parent / "facilitator"
        if link.is_symlink() and os.readlink(str(link)) == str(target):
            out[str(link)] = "kept"
        elif link.is_symlink() or link.exists():
            out[str(link)] = "taken"
        else:
            parent.mkdir(parents=True, exist_ok=True)
            os.symlink(str(target), str(link))
            out[str(link)] = "made"
    return out


def start_operator(top):
    """The operator from the folder just put here: an older one stopped first,
    then this one started and given a moment to reach the board."""
    script = top / OPERATOR_NAME / "agent_operator.py"
    subprocess.run([sys.executable, "-B", str(script), "stop"], stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, timeout=30)
    subprocess.run([sys.executable, "-B", str(script), "start", "--quiet"], timeout=30)
    ends = time.monotonic() + CONNECT_WAIT
    while time.monotonic() < ends:
        try:
            st = json.loads((top / "operator.state").read_text())
        except (OSError, ValueError):
            st = {}
        if st.get("connected"):
            return True, script
        time.sleep(0.3)
    return False, script


def main(argv):
    if len(argv) != 2:
        stop("usage: curl -fsS --noproxy '*' BOARD/remote/setup | python3 -c \"CHECK\" BOARD SHA256",
             "Run the line `facilitator remote pair` prints on the Mac.")
    board = board_url(argv[1])
    code = read_code()
    if not code:
        stop("No code was given; nothing was changed here.")
    said = trade(board, code)
    home = Path(os.path.expanduser("~"))
    top = home / TOP_NAME
    os.umask(0o077)
    private_dir(top)
    private_dir(top / "agents")
    retire_old_link(top)
    # the new keys first: an operator of an earlier pairing that is still polling reads them at its
    # next poll, rather than being refused for its old one and clearing out what is put here next.
    # server.key is for agents in a terminal here; operator.key, which the operator proves it holds
    # and never sends, is the operator's
    private_write(top / "server.key", said["key"] + "\n")
    private_write(top / "operator.key", said["operator_key"] + "\n")
    skill = put_skill(top, said, board)
    drop_old_link(top)
    # what an earlier version, which reached servers over ssh, left here
    for stale in ("join.key", "board.sock"):
        try:
            (top / stale).unlink()
        except OSError:
            pass
    links = link_skill(home, skill)
    say("✓ Paired with the board as " + said["name"] + ".")
    say("✓ The facilitator skill is in ~/" + TOP_NAME + "/skill.")
    for link, how in sorted(links.items()):
        if how == "taken":
            say("⚠ " + link + " already holds something else and was left as it is.")
            say("  An agent here finds the skill once that name links to " + str(skill / SKILL_LINK) + ".")
    connected, script = start_operator(top)
    if connected:
        say("✓ Connected to your board. It stays connected in the background and reconnects by itself when your Mac is back.")
    else:
        say("⚠ Not connected to your board yet; it keeps trying.")
        say("  To see how it is doing: python3 " + str(script) + " status")
    say("Node 22 and the agent copies you chose on your Mac are downloading in the background.")
    say("To see how far they are: python3 " + str(script) + " status")
    say()
    say("Next: on the board, choose Open a new folder and pick " + said["name"] + " under Machines.")
    say("Then write on a card of that project: its agent starts here by itself.")
    say("The connection stays up after you log out. If this server ends every program at logout,")
    say("start it again with: python3 " + str(script) + " start")


if __name__ == "__main__":
    main(sys.argv)
