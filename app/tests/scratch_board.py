"""A scratch copy of the board for the runner's tests: the server run from a
copy of app/ (without the tests or the runner) in a folder the test names, on
a free pair of ports, with its own data folder and its own home, so it never
touches the real board on 8877 or anything in the real home. Not a test.

    board = ScratchBoard(root)       # root: an empty folder, deleted by the caller
    board.start()
    lane = board.add_project("demo", folder)     # folder: inside board.home, trusted first
    card = board.new_card(lane, "a title")
    board.say(card, "what the person types")     # sent as the board's page sends it
    board.stop()

WindowBoard is the same board with its lock on, as a real board runs: its own port
answers the board's window (the window cookie, with the board's own origin; the
page=True calls) and an agent that carries the board's key (every other call), and
nobody else. The test starts it with FACILITATOR_TEST_LOCK=1 in the environment.
"""

import hashlib
import json
import os
import random
import re
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))
REAL_PORTS = (8877, 8878)

# Claude Code's five privacy settings, all on: a live test hands them to the Claude agent
# it starts (_meta.claudeCode.options.env), since its sessions read no user settings and the operator's clean
# environment keeps none of the person's own
CLAUDE_PRIVACY_ENV = {"DISABLE_TELEMETRY": "1", "DISABLE_ERROR_REPORTING": "1", "DISABLE_BUG_COMMAND": "1",
                      "CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY": "1", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"}

# what a card's message says about time on the card (agent_operator/cards.py: catch_up_line under the card's
# first line, and when each message was sent), which test_catch_up_facts.py reads word for word
TIMED_LINE = re.compile(r"^(Card [^\n]*)\n(?:Before these messages, |The last reply on this card |"
                        r"The person last opened the card |\d+ repl(?:y on it is|ies on it are) still unread)"
                        r"[^\n]*$", re.M)
SENT_AGO = re.compile(r"^(Message from [^\n]*?), sent (?:under a minute|\d+ (?:minute|hour|day)s?"
                      r"(?: and \d+ (?:minute|hour)s?)?) ago:$", re.M)


def untimed(prompt):
    """prompt without what the board says about time on the card, for the tests
    about something else, whose cards are sent and handed over a moment apart."""
    return SENT_AGO.sub(r"\1:", TIMED_LINE.sub(r"\1", prompt))


def _port_range():
    """FACILITATOR_SCRATCH_PORTS, "first-last", the ports a run that shares the machine with others'
    may use for its copies, as (first, last), or None for any free port."""
    first, _, last = os.environ.get("FACILITATOR_SCRATCH_PORTS", "").partition("-")
    return (int(first), int(last)) if first.isdigit() and last.isdigit() and int(first) < int(last) else None


def free_pair():
    """A port whose next port is free too (the board's phone port), from
    FACILITATOR_SCRATCH_PORTS when that names a range."""
    allowed = _port_range()
    while True:
        with socket.socket() as s:
            if allowed:
                port = random.randint(allowed[0], allowed[1] - 1)
                try:
                    s.bind(("127.0.0.1", port))
                except OSError:
                    continue
            else:
                s.bind(("127.0.0.1", 0))
                port = s.getsockname()[1]
        if port >= 65534 or port in REAL_PORTS or port + 1 in REAL_PORTS:
            continue
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port + 1))
            except OSError:
                continue
        return port


def answering(port=0):
    """Something on port of this machine (0: a free one) that answers each connection by closing it, as an agent's
    own server answers: the operator's network check (lanes.reachable) counts an answer, not an open connection
    alone. (the port, a function that stops it)."""
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", port))
    server.listen(5)
    server.settimeout(0.2)
    done = threading.Event()

    def serve():
        while not done.is_set():
            try:
                conn, _ = server.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            conn.close()
        server.close()

    thread = threading.Thread(target=serve, daemon=True)
    thread.start()

    def stop():
        done.set()
        thread.join(2)
    return server.getsockname()[1], stop


def operator_log_files(folder):
    """The files of an operator's log in its folder, oldest first: a file for each day,
    operator-YYYYMMDD.log, and operator-YYYYMMDD.1.log and on for a second the same day."""
    found = [(m.group(1), int(m.group(2) or 0), name) for name, m in
             ((name, re.fullmatch(r"operator-(\d{8})(?:\.(\d+))?\.log", name)) for name in os.listdir(str(folder))) if m]
    return [Path(folder) / name for _, _, name in sorted(found)]


def operator_log(folder):
    """What the operator wrote in its log, all its files in order as one text; empty when it wrote none or
    the folder is not there. The operator.log an operator of before the files of days wrote is not read."""
    try:
        return "".join(p.read_text() for p in operator_log_files(folder))
    except OSError:
        return ""


def until(check, seconds=20.0):
    ends = time.monotonic() + seconds
    while time.monotonic() < ends:
        found = check()
        if found:
            return found
        time.sleep(0.2)
    return None


def poll_as_operator(board, folder, mine, seconds=15.0):
    """This Mac's operator's poll of a scratch board (WindowBoard, the lock on), on a thread of its own, answering the
    board's questions as the operator does (agent_operator.answer_ask, over mine, its Lanes): what an agent's call
    to move a running worker puts to it. folder is the operator folder holding operator.key. Returns the function that
    ends it, once the board hears the operator connected; raises AssertionError when it never does."""
    import threading
    import agent_operator
    key = agent_operator.read_secret(Path(folder) / "operator.key")
    stopping = threading.Event()

    def run():
        challenge, answers = None, []
        while not stopping.is_set():
            body = {"answers": answers, "version": agent_operator.VERSION}
            try:
                status, said, proven = agent_operator.sealed_post(board.base, "/operator/poll?hold=1", key, challenge,
                                                                  body, 15)
            except agent_operator.Unreachable:
                stopping.wait(0.2)
                continue
            given = said.get("challenge") if isinstance(said, dict) else None
            challenge = given if isinstance(given, str) and agent_operator.CHALLENGE_SHAPE.fullmatch(given) else None
            if status != 200 or not proven or not isinstance(said, dict):
                continue
            answers = [found for found in (agent_operator.answer_ask(ask, mine) for ask in said.get("asks") or [])
                       if found is not None]

    thread = threading.Thread(target=run, daemon=True)
    thread.start()

    def stop():
        stopping.set()
        thread.join(seconds)

    def connected():
        machines = board.call("GET", "/machines", page=True)[1].get("machines") or []
        return next((m for m in machines if m.get("id") == "this"), {}).get("operator", {}).get("connected")

    if not until(connected, seconds):
        stop()
        raise AssertionError("the operator's poll never reached the board")
    return stop


class ScratchBoard:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.port = free_pair()
        assert self.port not in REAL_PORTS, "a scratch board must never use the real board's port"
        self.base = "http://127.0.0.1:%d" % self.port
        self.outer = self.root / "board"
        shutil.copytree(APP, self.outer / "app",
                        ignore=shutil.ignore_patterns("tests", "runner", "__pycache__", "node_modules"))
        self.data = self.outer / "data"
        self.data.mkdir(mode=0o700)
        (self.data / "run.config.json").write_text(json.dumps({"port": self.port, "lanes": []}))
        (self.data / "seed.json").write_text(json.dumps({"title": "runner fixture", "items": []}))
        self.home = self.root / "home"
        self.home.mkdir()
        self.logs = self.root / "logs"
        self.key_file = self.data / "agent.key"
        self.proc = None
        self.extra_env = {}   # the bench's test clock and change log, as it names them

    def start(self):
        env = {**os.environ, **self.extra_env, "HOME": str(self.home),
               "FACILITATOR_TEST_PORT": str(self.port), "FACILITATOR_LOG_DIR": str(self.logs),
               "PYTHONDONTWRITEBYTECODE": "1"}
        self.proc = subprocess.Popen([sys.executable, "-B", str(self.outer / "app" / "server.py")],
                                     cwd=str(self.outer / "app"), env=env,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if not until(lambda: self.call("GET", "/state")[0] == 200, 20):
            self.proc.kill()
            raise AssertionError("the scratch board did not start: " + self.proc.stderr.read().decode()[-2000:])

    def stop(self):
        proc, self.proc = self.proc, None
        if proc is None:
            return
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stderr.close()

    def call(self, method, route, body=None, page=False):
        """(status, JSON answer) for one call on the scratch board's port. page=True
        sends it as the board's own page does; otherwise it is an agent's."""
        headers = {"Origin": self.base, "Sec-Fetch-Site": "same-origin"} if page else {}
        request = urllib.request.Request(self.base + route, method=method, headers=headers,
                                         data=body.encode() if isinstance(body, str) else body)
        try:
            with NO_PROXY.open(request, timeout=30) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, json.load(refused)
        except (OSError, ValueError):
            return None, None

    def add_project(self, name, folder, trusted=True):
        """A project on folder, made as the folder picker makes one: the folder
        trusted first (POST /trust), unless trusted is False."""
        if trusted:
            status, said = self.call("POST", "/trust", str(folder), page=True)
            assert status == 200, said
        status, made = self.call("POST", "/project?name=" + name, str(folder), page=True)
        assert status == 200, made
        return made["id"]

    def new_card(self, lane, title):
        status, made = self.call("POST", "/create?project=" + lane, title, page=True)
        assert status == 200, made
        return made["id"]

    def say(self, card, text):
        status, sent = self.call("POST", "/send?box=" + card, text, page=True)
        assert status == 200, sent
        return sent

    BUTTONS = {"allow": "Allow it", "another": "Ask for another way"}

    def press(self, card, via, step):
        """The person taps a button of the Stopped box of the step with this id (a request for
        an OK the operator posted as a box): "Allow it" (via allow) or "Ask for another way"
        (via another), sent as the board's own pages send it."""
        status, sent = self.call("POST", "/send?box=%s&via=%s&step=%s" % (card, via, urllib.parse.quote(step)),
                                 self.BUTTONS[via], page=True)
        assert status == 200, sent
        return sent

    def waiting(self, card, step):
        """Whether the card shows the step with this id as one that waits for an answer: the
        request for an OK is its Stopped box."""
        found = self.card(card).get("replySteps") or {}
        return any(s["id"] == step and s["state"] == "waiting" and not s.get("answer") for s in found.get("steps", []))

    def state(self):
        status, state = self.call("GET", "/state")
        assert status == 200
        return state

    def card(self, card_id):
        return next(b for b in self.state()["boxes"] if b["id"] == card_id)

    def holds_claim(self, lane):
        return bool(self.state()["busy"].get(lane))


class WindowBoard(ScratchBoard):
    """The scratch board with its lock on. A page (page=True) is the board's
    window: the window cookie and its own origin; anything else is an agent
    with the board's key. The cookie's hash is put in the window keys file once
    the board is up, as the app's board guard does at each ready: the board lets
    go of every cookie it held when it starts, and reads the file again for one
    it does not hold."""

    def __init__(self, root):
        super().__init__(root)
        self.value = secrets.token_urlsafe(32)

    def start(self):
        super().start()
        self.let_window_in()

    def let_window_in(self):
        """The window's cookie's hash written whole into the keys file, as the
        board's command writes it."""
        keys = self.data / "window-keys.json"
        tmp = keys.with_name(keys.name + ".tmp")
        tmp.write_text(json.dumps({"keys": [
            {"hash": hashlib.sha256(self.value.encode("latin-1")).hexdigest(), "made": int(time.time())}]}))
        os.replace(tmp, keys)

    def key(self):
        try:
            return self.key_file.read_text().strip()
        except OSError:
            return ""

    def window(self):
        return {"Cookie": "facilitator_window_%d=%s" % (self.port, self.value), "Origin": self.base,
                "Sec-Fetch-Site": "same-origin"}

    def agent(self):
        return {"Authorization": "Bearer " + self.key()} if self.key() else {}

    def call(self, method, route, body=None, page=False, headers=None):
        head = headers if headers is not None else (self.window() if page else self.agent())
        request = urllib.request.Request(self.base + route, method=method, headers=head,
                                         data=body.encode() if isinstance(body, str) else body)
        try:
            with NO_PROXY.open(request, timeout=90) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                try:
                    return refused.code, json.load(refused)
                except ValueError:
                    return refused.code, None
        except (OSError, ValueError):
            return None, None
