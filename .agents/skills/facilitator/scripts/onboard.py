#!/usr/bin/env python3
"""Name the board, its lane and its key file for an agent Facilitator's
operator started.

Every project's agent is started by the operator, which listens to the board
for it; no agent started by hand joins or listens. inspect answers only an
agent the operator started (FACILITATOR_OPERATOR_AGENT=1 in its environment)
and tells any other caller so (operator_only).

On the Mac every call carries the board's agent key, which the board keeps in
data/agent.key, and inspect names data/agent.curl, the curl config the board
writes beside it, for the runbook's curl lines. The calls go over the board's
private connection, the socket that curl config names (data/run/board.sock), when
it names one, so a board that is down is never answered by a program that took its
port; a config that names none sends them to the board's port, as before.

On one of the person's servers, where the setup program (app/agent_operator/pair.py) put
this skill in ~/.facilitator/skill with remote.json beside it, the board is on
the person's Mac and is reached through its agent door. The server's operator
holds the lane's key, marked as its own, and inspect names the curl config it
keeps for the lane, ~/.facilitator/operator/lanes/<lane>.curl, read from the
lane in FACILITATOR_OPERATOR_LANE, and calls nothing. Runs on python3 3.7 and
newer."""

import argparse
import errno
import http.client
import json
import os
import re
import shlex
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path


REPO = Path(__file__).resolve().parents[4]
RUNBOOK = REPO / "app" / "RUNBOOK.md"
PROFILE = REPO / "data" / "profile.json"
AGENT_KEY = REPO / "data" / "agent.key"
AGENT_CURL = REPO / "data" / "agent.curl"
OPERATOR_AGENT = "FACILITATOR_OPERATOR_AGENT"   # set to 1 for the agents the operator starts
OPERATOR_LANE = "FACILITATOR_OPERATOR_LANE"     # on a server: the lane of an agent the operator started
REMOTE_FILE = REPO / "remote.json"
REMOTE_BASE = "http://board"   # what an agent on a server writes for the board
LANE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,99}")
# the shape of the keys the board makes (43 of these characters): a key of
# any other shape is not sent
KEY_SHAPE = re.compile(r"[A-Za-z0-9_-]{20,100}")
# a name the board keeps (server.py's _clean_text): at most 200 characters,
# and no control character other than a tab or a new line
NAME_MAX = 200
NAME_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
OPERATOR_ONLY = ("Facilitator's operator starts each project's agent by itself and listens to the board "
                 "for it; an agent started any other way does not join the board")

# no proxy, ever: a proxy named in this account's settings would be handed
# the board's key with every call
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
# the escapes curl's config file reads inside double quotes (the board writes the same six)
CURL_ESCAPES = {"t": "\t", "n": "\n", "r": "\r", "v": "\v", "\\": "\\", '"': '"'}
UNIX_LINE = re.compile(r'^\s*unix-socket\s*[=:]?\s*"((?:[^"\\]|\\.)*)"\s*$', re.MULTILINE)


class UnixConnection(http.client.HTTPConnection):
    """An HTTP connection that goes to a Unix socket instead of the address it names, which stays the request's Host."""

    def __init__(self, path, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.unix_path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        if self.timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
            self.sock.settimeout(self.timeout)
        try:
            self.sock.connect(self.unix_path)
        except BaseException:
            self.sock.close()
            raise


class UnixHandler(urllib.request.HTTPHandler):
    def __init__(self, path):
        super().__init__()
        self.unix_path = path

    def http_open(self, req):
        return self.do_open(lambda host, **kwargs: UnixConnection(self.unix_path, host, **kwargs), req)


def result(status, **fields):
    """One answer of this helper, as the object it prints."""
    if status == "permission_denied":
        fields.setdefault("detail", "Access to the local board was denied by the operating system or sandbox.")
    elif status == "connection_error":
        fields.setdefault("detail", "The local board could not be reached; its state is unknown.")
    return {"status": status, **fields}


def show(said):
    print(json.dumps(said, ensure_ascii=False))


def output(status, **fields):
    show(result(status, **fields))


def config_file():
    """data/run.config.json; the checkout's top until the update has moved
    the board's files into data/."""
    moved = REPO / "data" / "run.config.json"
    return moved if moved.exists() else REPO / "run.config.json"


def port():
    try:
        value = json.loads(config_file().read_text()).get("port", 8877)
        number = int(value)
        if 1 <= number <= 65535:
            return number
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return 8877


def first_name(name):
    """The first word of a name, as typed, or None for no name: a profile
    may hold a first name alone or a full one, and an agent is given only
    the first."""
    if not isinstance(name, str) or NAME_CONTROL.search(name) or len(name.strip()) > NAME_MAX:
        return None
    words = name.split()
    return words[0] if words else None


def profile_name():
    """The first name in the board's profile (data/profile.json), read the
    way the board reads the name, and nothing else of the profile."""
    try:
        name = json.loads(PROFILE.read_text(encoding="utf-8")).get("name")
    except (OSError, ValueError, AttributeError):
        return None
    return first_name(name)


def agent_key():
    """The board's agent key (data/agent.key), or None when there is none
    this helper can read."""
    try:
        key = AGENT_KEY.read_text().strip()
    except OSError:
        return None
    return key if KEY_SHAPE.fullmatch(key) else None


def operator_agent():
    """Whether this helper runs for an agent the operator started."""
    return os.environ.get(OPERATOR_AGENT) == "1"


def named_socket():
    """The path of the board's private connection, from the unix-socket line of
    data/agent.curl, or None when the file or the line is missing or does not read."""
    try:
        found = UNIX_LINE.search(AGENT_CURL.read_text())
    except (OSError, ValueError):
        return None
    if found is None:
        return None
    return re.sub(r"\\(.)", lambda m: CURL_ESCAPES.get(m.group(1), m.group(0)), found.group(1))


def opener():
    """How a call is sent: over the socket the key file names, when it names one,
    else to the port. A named socket is never given up for the port."""
    path = named_socket()
    if path is None:
        return OPENER
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), UnixHandler(path))


def request(method, route, *, timeout=3, data=None):
    """One call to the board with its agent key, over its private connection when
    the key file names one (else to its own port), never through a proxy, which
    would be handed the key. data is the body, as bytes."""
    url = f"http://127.0.0.1:{port()}{route}"
    key = agent_key()
    headers = {"Authorization": "Bearer " + key} if key else {}
    with opener().open(urllib.request.Request(url, data=data, method=method, headers=headers),
                       timeout=timeout) as response:
        return json.load(response)


def start_words():
    """What a down answer tells the person to do: open the Facilitator app when
    this checkout's app is installed (data/desktop-app.json names a bundle that
    is there), else facilitator run. An agent never starts the board itself."""
    try:
        record = json.loads((REPO / "data" / "desktop-app.json").read_text())
        bundle = record.get("bundle") if isinstance(record, dict) else None
    except (OSError, ValueError):
        bundle = None
    if isinstance(bundle, str) and bundle and Path(bundle).is_dir():
        return "Open the Facilitator app."
    return "Run facilitator run."


def problem_fields(problem):
    """The fields a board problem is said with: its port, and for a board that is
    down, the words that start it."""
    return {"port": port(), **({"start": start_words()} if problem == "down" else {})}


def connection_status(problem):
    """Classify the transport cause, which urlopen usually wraps in URLError.

    Only an explicit connection refusal, or a named private connection that is
    gone, means down; denied access and an inconclusive failure say nothing
    about whether the board is running.
    """
    while isinstance(problem, urllib.error.URLError) and isinstance(problem.reason, BaseException):
        problem = problem.reason
    if isinstance(problem, PermissionError) or getattr(problem, "errno", None) in (errno.EPERM, errno.EACCES):
        return "permission_denied"
    if getattr(problem, "errno", None) in (errno.ECONNREFUSED, errno.ENOENT):
        return "down"
    return "connection_error"


def board():
    try:
        state = request("GET", "/state")
    except urllib.error.HTTPError as refused:
        if refused.code == 401:
            return None, "key_refused"
        return None, "different_server"
    except ValueError:
        return None, "different_server"
    except OSError as problem:
        return None, connection_status(problem)
    if not isinstance(state, dict) or not isinstance(state.get("pwds"), dict) \
            or not isinstance(state.get("busy"), dict) or not isinstance(state.get("pwd"), str):
        return None, "different_server"
    if Path(state["pwd"]).resolve() != REPO:
        return None, "different_board"
    return state, None


def refused_words(problem):
    """The detail a refused key gets on the Mac."""
    if problem != "key_refused":
        return {}
    return {"detail": "the board on this port did not take this folder's agent key "
                      f"({AGENT_KEY}): it is another folder's board, or that file cannot be "
                      "read here; report it"}


def real_git():
    """git on PATH, or None when it is the /usr/bin/git that macOS keeps without
    Apple's developer tools, which opens a window asking to install them when it
    runs (the same rule as app/mac_tools.py; FACILITATOR_MAC_STUB_DIR is for
    tests)."""
    found = shutil.which("git")
    stubs = os.environ.get("FACILITATOR_MAC_STUB_DIR")
    if found is None or os.path.dirname(os.path.normpath(found)) != os.path.normpath(stubs or "/usr/bin"):
        return found
    if sys.platform != "darwin" and not stubs:
        return found
    try:
        tools = subprocess.run(["xcode-select", "-p"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, timeout=10).returncode == 0
    except (OSError, subprocess.SubprocessError):
        tools = False
    return found if tools else None


def common_git_dir(path):
    git = real_git()
    if git is None:
        return None
    try:
        result = subprocess.run(
            [git, "-C", str(path), "rev-parse", "--path-format=absolute", "--git-common-dir"],
            capture_output=True, text=True, timeout=3,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    return Path(result.stdout.strip()).resolve() if result.returncode == 0 and result.stdout.strip() else None


def resolve_path(state, requested):
    path = Path(requested).expanduser().resolve()
    if not path.is_dir():
        return [], "path_missing"
    # a project on one of the person's servers names a path on that server,
    # which on this Mac is some other folder or none
    elsewhere = {p.get("id") for p in state.get("projects", []) if isinstance(p, dict) and p.get("server")}
    roots = []
    for project, raw in state["pwds"].items():
        if isinstance(project, str) and isinstance(raw, str) and project in state["busy"] and project not in elsewhere:
            roots.append((project, Path(raw).expanduser().resolve()))
    containing = [(project, root) for project, root in roots if path == root or root in path.parents]
    if containing:
        depth = max(len(root.parts) for _, root in containing)
        return sorted(project for project, root in containing if len(root.parts) == depth), None
    source_git = common_git_dir(path)
    if source_git is not None:
        matches = [project for project, root in roots if common_git_dir(root) == source_git]
        if matches:
            return sorted(matches), None
    return [], "project_unknown"


def resolve_board(state, name):
    lanes = list(state["busy"])
    exact = [lane for lane in lanes if lane == name]
    if exact:
        return exact
    matches = [lane for lane in lanes if lane.casefold() == name.casefold()]
    matches.extend(
        project["id"] for project in state.get("projects", [])
        if isinstance(project, dict) and isinstance(project.get("id"), str)
        and isinstance(project.get("name"), str) and project["id"] in lanes
        and project["name"].casefold() == name.casefold()
    )
    return sorted(set(matches))


# ---- on one of the person's servers ----------------------------------------------

def remote_record():
    """remote.json, which the setup program (app/agent_operator/pair.py) wrote beside
    this skill on a server: {server, name, board, home}. None on the Mac."""
    try:
        rec = json.loads(REMOTE_FILE.read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(rec, dict) or not isinstance(rec.get("home"), str) or not rec["home"].startswith("/"):
        return None
    if not isinstance(rec.get("board"), str) or not re.fullmatch(r"https?://[^/?#\s]+", rec["board"]):
        return None
    return rec


def remote_base(rec):
    """The address an agent here writes in its curl lines. For the board's
    plain address it is REMOTE_BASE, which the curl config sends on to the
    board, so the board's real address stays in that file."""
    return REMOTE_BASE if rec["board"].startswith("http://") else rec["board"].rstrip("/")


def operator_lane(rec):
    """inspect on a server: the lane's curl config the operator keeps, never a
    call of its own. Answers what inspect prints."""
    common = {"remote": True, "server": rec.get("name", "")}
    project = os.environ.get(OPERATOR_LANE, "")
    if not LANE_ID.fullmatch(project):
        return result("project_unknown", detail="the operator that started this agent named no lane", **common)
    room = Path(rec["home"]) / "operator" / "lanes"
    config = room / (project + ".curl")
    if not config.is_file():
        return result("key_refused", project=project, detail="the operator holds no key for this lane yet: "
                                                         "try again in a minute", **common)
    try:
        said = json.loads((room / (project + ".json")).read_text())
    except (OSError, ValueError):
        said = None
    name = first_name(said.get("name")) if isinstance(said, dict) else None
    named = {"name": name} if name else {}
    return result("ready", project=project, curl=f"-K {config}", base=remote_base(rec), runbook=str(RUNBOOK),
                  **named, **common)


def inspect(args):
    if not operator_agent():
        output("operator_only", detail=OPERATOR_ONLY)
        return
    rec = remote_record()
    if rec is not None:
        show(operator_lane(rec))
        return
    state, problem = board()
    if problem:
        output(problem, **problem_fields(problem), **refused_words(problem))
        return
    if args.board is not None:
        matches, problem = resolve_board(state, args.board), "project_unknown"
    elif args.path == "":
        matches, problem = [], "path_missing"
    else:
        matches, problem = resolve_path(state, args.path if args.path is not None else os.getcwd())
    if len(matches) != 1:
        output("ambiguous" if matches else problem, matches=matches,
               available=sorted(state["busy"]))
        return
    project = matches[0]
    common = {"project": project, "port": port(), "runbook": str(RUNBOOK)}
    # the key file goes with the runbook once the board has made it: a board
    # older than the key, still running after an update, makes none and asks
    # for none, and curl -K on a missing file stops before it calls
    if AGENT_CURL.is_file():
        common.update(curl=f"-K {shlex.quote(str(AGENT_CURL))}", base=f"http://127.0.0.1:{port()}")
    # the person's first name goes with the runbook, and none for no name
    name = profile_name()
    if name:
        common["name"] = name
    output("ready", **common)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    inspect_parser = commands.add_parser("inspect", help="name the board, the lane and the key file of an agent "
                                                         "the operator started")
    choice = inspect_parser.add_mutually_exclusive_group()
    choice.add_argument("--board", help="board lane ID or project name")
    choice.add_argument("--path", help="project directory instead of this session's directory")
    args = parser.parse_args()
    inspect(args)


if __name__ == "__main__":
    main()
