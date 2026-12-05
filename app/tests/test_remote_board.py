"""A server, end to end, with the tailnet stood in for: a board running from
a scratch copy of the checkout with its agent door on loopback (test mode),
a "server" that is a scratch home, and a relay between the two that can drop
every connection, as a tailnet that goes away does. Nothing logs in
anywhere: the server side connects out to the door, as on a real server.

  name      with no name, `facilitator remote pair` and the board's own
            /remote/pair/new both refuse, and no server or door changes
  pair      `facilitator remote pair --name lab` prints the line to run on the
            server and a code; the line with another SHA-256 in it runs
            nothing and says so, and the code still works; the line, run in a
            terminal there with the code typed at
            its prompt, fetches the setup program from the door with no key,
            runs it only as the SHA-256 the line carries, checks its files,
            proves the code without sending it and opens the server's key
            sealed with it, puts the skill, the runbook
            and the docs in ~/.facilitator/skill for the account alone, links
            the skill and starts the link, which connects; the Mac keeps the
            key's hash and never the key; the code works once
  listing   the picker's /machines names the server online after this Mac, and
            /dirs and /mkdir with its id list and make its folders there,
            through the link, in the picker's shape and by this Mac's rules
  project   a project on the server keeps its server, and its folder is the
            server's
  agent     an agent started by hand there joins nothing: inspect says so and
            the server's key joins no lane; the server's operator joins and
            keeps the lane's key and a curl config for the account alone, its
            listen claims and confirms, inspect names that config to the agent
            it starts, and curl -K answers the card through the door without
            the board's address in the command; the key opens no other lane,
            and no key opens nothing
  drop      the relay drops everything: the server shows offline, and when the
            relay is back the link reconnects by itself and the operator's
            listen gets the message sent meanwhile
  update    `facilitator remote update --name lab` prints one line, with no
            code, and the line, run on the server, fetches the update program
            from the door with no key and runs it only as the SHA-256 the
            line carries; with every file as the board has it, it says so and
            touches nothing; with the board's files changed (the operator's
            version, the runbook and a doc) it proves itself with the
            server's operator key, checks the files, builds the new copy
            beside the running one, stops the operator, swaps and starts the
            new one, which connects by itself: both keys, the lane's key and
            the operator's other state stay, no new pairing happens; while an
            agent's record in the operator's folder says it is in a turn it
            waits and names the project, goes on when the terminal and the
            person's hang-up end, and switches once the turn is over
  remove    the server forgotten, its lane's key is refused and its link stops
  logs      no key and no code in the board's log

    python3 -B -m unittest tests/test_remote_board.py
"""

import hashlib
import json
import os
import pty
import re
import select
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import warnings
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
CLONE = APP.parent
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))
sys.path.insert(0, str(APP / "agent_operator"))
sys.path.insert(0, str(HERE))
import cards  # noqa: E402
import door as lane_door  # noqa: E402
from scratch_board import operator_log  # noqa: E402


def free_pair():
    while True:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port >= 65534:
            continue
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port + 1))
            except OSError:
                continue
        return port


def free_port(*avoid):
    """A free port that is none of avoid: this system may hand out the next
    port along, which is the board's own phone port."""
    while True:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port not in avoid:
            return port


def until(check, seconds=20.0):
    ends = time.monotonic() + seconds
    while time.monotonic() < ends:
        found = check()
        if found:
            return found
        time.sleep(0.2)
    return None


class Relay:
    """A stand-in tailnet between the server side and the door: forwards
    every connection while up; while down, drops what it holds and every new
    connection at once, as a tailnet that has gone does once the peers see
    it."""

    def __init__(self, target_port):
        self.target = target_port
        self.listener = socket.socket()
        self.listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(64)
        self.port = self.listener.getsockname()[1]
        self.up = True
        self.held = []
        self.lock = threading.Lock()
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                near, _ = self.listener.accept()
            except OSError:
                return
            if not self.up:
                near.close()
                continue
            try:
                far = socket.create_connection(("127.0.0.1", self.target), timeout=5)
                far.settimeout(None)
            except OSError:
                near.close()
                continue
            with self.lock:
                self.held += [near, far]
            for a, b in ((near, far), (far, near)):
                threading.Thread(target=self._pump, args=(a, b), daemon=True).start()

    def _pump(self, a, b):
        try:
            while True:
                data = a.recv(65536)
                if not data:
                    break
                b.sendall(data)
        except OSError:
            pass
        for s in (a, b):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def drop(self):
        self.up = False
        with self.lock:
            held, self.held = self.held, []
        for s in held:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            s.close()

    def restore(self):
        self.up = True

    def close(self):
        self.drop()
        self.listener.close()


class ServerEndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="rb-", dir="/tmp")).resolve()
        cls.outer = cls.root / "board"
        shutil.copytree(APP, cls.outer / "app",
                        ignore=shutil.ignore_patterns("tests", "__pycache__", "node_modules"))
        shutil.copytree(CLONE / ".agents", cls.outer / ".agents", ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(CLONE / "docs", cls.outer / "docs")
        cls.data = cls.outer / "data"
        cls.data.mkdir(mode=0o700)
        cls.port = free_pair()
        cls.door = free_port(cls.port, cls.port + 1)
        (cls.data / "run.config.json").write_text(json.dumps({"port": cls.port, "lanes": []}))
        (cls.data / "seed.json").write_text(json.dumps({"title": "remote fixture", "items": []}))
        cls.mac_home = cls.root / "mac-home"
        cls.mac_home.mkdir()
        cls.home = cls.root / "server"
        cls.home.mkdir()
        for name in ("demo", "other", ".hidden"):
            (cls.home / name).mkdir()
        cls.logs = cls.root / "logs"
        cls.env = {**os.environ, "HOME": str(cls.mac_home), "FACILITATOR_TEST_PORT": str(cls.port),
                   "FACILITATOR_TEST_AGENT_PORT": str(cls.door), "FACILITATOR_LOG_DIR": str(cls.logs),
                   "PYTHONDONTWRITEBYTECODE": "1",
                   "FACILITATOR_TEST_NO_DOWNLOADS": "1"}
        cls.board = subprocess.Popen([sys.executable, "-B", str(cls.outer / "app" / "server.py")],
                                     cwd=cls.outer / "app", env=cls.env,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if not until(lambda: cls.get("/state")[0] == 200, 15):
            cls.board.kill()
            raise AssertionError("the board did not start: " + cls.board.stderr.read().decode()[-2000:])
        cls.relay = Relay(cls.door)

    @classmethod
    def tearDownClass(cls):
        pid = cls.link_pid()
        if pid:
            try:
                os.kill(pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        cls.relay.close()
        cls.board.terminate()
        try:
            cls.board.wait(timeout=10)
        except subprocess.TimeoutExpired:
            cls.board.kill()
        cls.board.stderr.close()
        time.sleep(0.5)
        shutil.rmtree(cls.root, ignore_errors=True)

    # -- calls
    @classmethod
    def get(cls, route):
        return cls.call("GET", route)

    @classmethod
    def call(cls, method, route, body=None):
        request = urllib.request.Request(f"http://127.0.0.1:{cls.port}{route}", method=method,
                                         data=body.encode() if isinstance(body, str) else body)
        try:
            with NO_PROXY.open(request, timeout=30) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, json.load(refused)
        except (OSError, ValueError):
            return None, None

    @classmethod
    def link_pid(cls):
        try:
            return int((cls.home / ".facilitator" / "operator.lock").read_text().strip() or 0)
        except (OSError, ValueError):
            return 0

    def board_log(self):
        """The board's log, for a failure's message."""
        return "\n" + "".join(p.read_text(errors="replace")[-3000:] for p in self.logs.glob("*") if p.is_file())

    def cli(self, *words):
        return subprocess.run([sys.executable, "-B", str(self.outer / "app" / "facilitator"), *words],
                              env=self.env, capture_output=True, text=True, timeout=90)

    def on_server(self, argv, stdin="", **extra):
        """A program run as the person's account on the server: its own home,
        no terminal, and the board only through the relay."""
        env = {**self.env, "HOME": str(self.home)}
        for name in ("FACILITATOR_TEST_PORT", "FACILITATOR_TEST_AGENT_PORT", "FACILITATOR_LOG_DIR",
                     "FACILITATOR_OPERATOR_AGENT", "FACILITATOR_OPERATOR_LANE"):
            env.pop(name, None)
        env.update(extra)
        return subprocess.run(argv, cwd=self.home / "demo", env=env, input=stdin, capture_output=True, text=True,
                              timeout=120, start_new_session=True)

    def in_terminal(self, line, answer, seconds=120):
        """A line run in a terminal on the server, as the person types it
        there, with answer typed at the prompt that asks for it: (exit
        status, all that showed)."""
        env = {**self.env, "HOME": str(self.home)}
        for name in ("FACILITATOR_TEST_PORT", "FACILITATOR_TEST_AGENT_PORT", "FACILITATOR_LOG_DIR"):
            env.pop(name, None)
        # the relay's threads make forkpty warn; the child does nothing but
        # exec the shell, so no lock it could be left holding matters
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            pid, fd = pty.fork()
        if pid == 0:
            try:
                os.chdir(self.home)
                os.execve("/bin/sh", ["/bin/sh", "-c", line], env)
            finally:
                os._exit(127)
        seen, answered, status = b"", False, None
        ends = time.monotonic() + seconds
        try:
            while time.monotonic() < ends:
                ready, _, _ = select.select([fd], [], [], 0.2)
                if ready:
                    try:
                        chunk = os.read(fd, 4096)
                    except OSError:
                        chunk = b""
                    seen += chunk
                    if not answered and b"Pairing code from the Mac:" in seen:
                        os.write(fd, (answer + "\n").encode())
                        answered = True
                    if chunk:
                        continue
                done, code = os.waitpid(pid, os.WNOHANG)
                if done:
                    status = os.waitstatus_to_exitcode(code)
                    break
        finally:
            os.close(fd)
            if status is None:
                os.kill(pid, signal.SIGKILL)
                os.waitpid(pid, 0)
        return status, seen.decode("utf-8", "replace").replace("\r\n", "\n")

    def server_files(self, top):
        """Everything of the server's ~/.facilitator by path and what it holds, but what the running operator and
        the update write as they go (the state and the logs)."""
        found = {}
        for path in sorted(top.rglob("*")):
            rel = str(path.relative_to(top))
            if path.is_file() and rel not in ("operator.state", "operator.log", "operator.log.1", "update.log", "update.lock",
                                              "operator.lock", "agents.json") and "__pycache__" not in rel \
                    and not re.fullmatch(r"operator-\d{8}(\.\d+)?\.log", rel) and not rel.startswith("operator/lanes"):
                found[rel] = hashlib.sha256(path.read_bytes()).hexdigest()
        return found

    def change_board_files(self, new_version):
        """The board's files change: the operator's version, a line in the runbook and one in a doc, in the
        board's own scratch copy of the checkout."""
        code = self.outer / "app" / "agent_operator" / "agent_operator.py"
        text = code.read_text()
        code.write_text(re.sub(r'^VERSION = "\d+"', f'VERSION = "{new_version}"', text, count=1, flags=re.M))
        for rel in ("app/RUNBOOK.md", "docs/servers.md"):
            path = self.outer / rel
            path.write_text(path.read_text() + "\na line the board added\n")

    def update_line(self, door):
        """The line `facilitator remote update --name lab` prints, with the door as the server reaches it."""
        said = self.cli("remote", "update", "--name", "lab")
        self.assertEqual(said.returncode, 0, said.stdout + said.stderr)
        line = re.search(r"curl -fsS --noproxy '\*' (http://\S+)/remote/update \| python3 -c \"[^\"]+\" "
                         r"(http://\S+) ([0-9a-f]{64})$", said.stdout, re.M)
        return line.group(0).replace(line.group(1), door)

    def record_turn(self, top, working):
        """The operator's own record of its agents, in its own folder, as it keeps it: one agent, in a turn or not."""
        (top / "operator" / "agents.json").write_text(json.dumps({"version": 1, "agents": [
            {"lane": "demo", "state": "stopped" if not working else "running", "working": ["c1"] if working else []}]}) + "\n")

    def helper(self, *words, operator_lane=None):
        """The skill's helper on the server, as an agent started by hand runs it, or with
        operator_lane, as an agent the server's operator started on that lane does."""
        script = self.home / ".agents" / "skills" / "facilitator" / "scripts" / "onboard.py"
        argv = [sys.executable, "-B", str(script), *words]
        extra = {"FACILITATOR_OPERATOR_AGENT": "1", "FACILITATOR_OPERATOR_LANE": operator_lane} if operator_lane else {}
        r = self.on_server(argv, **extra)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout.strip().splitlines()[-1])

    def curl(self, config, method, route, body=None, key_file=True):
        argv = ["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "-X", method, "http://board" + route]
        if key_file:
            argv[1:1] = ["-K", str(config)]
        else:
            argv[1:1] = ["--noproxy", "*", "--connect-to", f"::127.0.0.1:{self.relay.port}"]
        if body is not None:
            argv[1:1] = ["--data-binary", body]
        return int(self.on_server(argv).stdout or 0)

    def online(self, want=True, seconds=30):
        def check():
            _, said = self.get("/remote/servers")
            hit = [s for s in (said or {}).get("servers", []) if s["id"] == "lab"]
            return hit and hit[0]["up"] == want
        return until(check, seconds)

    def card(self, project):
        _, st = self.get("/state")
        return next(b for b in st["boxes"] if b["project"] == project)

    def mode(self, path):
        return stat.S_IMODE(os.lstat(path).st_mode)

    def test_a_code_needs_a_name_from_the_mac(self):
        before = self.get("/remote/servers")
        paired = self.cli("remote", "pair")
        self.assertEqual(paired.returncode, 1)
        self.assertEqual((paired.stdout + paired.stderr).strip(),
                         "⚠ Pairing needs the server's name: run facilitator remote pair --name NAME, "
                         "for example --name lab.")
        for route in ("/remote/pair/new", "/remote/pair/new?name=", "/remote/pair/new?name=%20%20"):
            with self.subTest(route=route):
                status, said = self.call("POST", route, b"")
                self.assertEqual(status, 400, said)
                self.assertNotIn("code", said)
                self.assertIn("facilitator remote pair --name NAME", said["error"])
        self.assertEqual(self.get("/remote/servers"), before)

    # -- the whole run, in order
    def test_a_server_end_to_end(self):
        # pair: the line and the code, printed on the Mac
        paired = self.cli("remote", "pair", "--name", "lab")
        self.assertEqual(paired.returncode, 0, paired.stdout + paired.stderr + self.board_log())
        line = re.search(r"curl -fsS --noproxy '\*' (http://\S+)/remote/setup \| python3 -c \"[^\"]+\" "
                         r"(http://\S+) ([0-9a-f]{64})$", paired.stdout, re.M)
        code = re.search(r"Pairing code: (\S+)", paired.stdout).group(1)
        self.assertEqual(line.group(1), f"http://127.0.0.1:{self.door}")
        self.assertEqual(line.group(1), line.group(2))
        # the server reaches the door through the relay, as over the tailnet
        door = f"http://127.0.0.1:{self.relay.port}"
        with NO_PROXY.open(door + "/remote/setup", timeout=10) as r:
            setup = r.read()
        # pair.py with the SHA-256 of the pairing's files written in, and the
        # line carries the SHA-256 of that
        self.assertEqual(hashlib.sha256(setup).hexdigest(), line.group(3))
        files = re.search(rb'\nFILES_SHA256 = "([0-9a-f]{64})"\n', setup)
        self.assertEqual(setup.replace(files.group(0), b'\nFILES_SHA256 = ""\n'),
                         (CLONE / "app/agent_operator/pair.py").read_bytes())
        # the person's one line, in a terminal on the server, the code typed
        # at its prompt: the program comes in on standard input, so the code
        # has to come from the terminal
        printed = line.group(0).replace(line.group(1), door)
        # with another SHA-256 in it, the line runs nothing, writes nothing
        # and leaves the code unused
        status, shown = self.in_terminal(printed.replace(line.group(3), "0" * 64), code)
        self.assertEqual(status, 1, shown)
        self.assertEqual(shown.strip(), "The setup program did not match the one on your Mac, so nothing was run.")
        self.assertFalse((self.home / ".facilitator").exists())
        status, shown = self.in_terminal(printed, code)
        self.assertEqual(status, 0, shown)
        self.assertIn("Pairing code from the Mac:", shown)
        self.assertIn("Paired with the board as lab.", shown)
        self.assertIn("Connected to your board.", shown)
        top = self.home / ".facilitator"
        server_key = (top / "server.key").read_text().strip()
        operator_key = (top / "operator.key").read_text().strip()
        self.assertRegex(operator_key, r"^[0-9a-f]{64}$")
        self.assertNotIn(server_key, shown + paired.stdout)
        self.assertNotIn(operator_key, shown + paired.stdout)
        self.assertEqual((self.mode(top), self.mode(top / "server.key"), self.mode(top / "operator.key")),
                         (0o700, 0o600, 0o600))
        self.assertFalse((top / "agents").exists(), "pairing made a folder for the keys of agents started by hand")
        for rel in ("skill/.agents/skills/facilitator/SKILL.md", "skill/.agents/skills/facilitator/scripts/onboard.py",
                    "skill/.agents/skills/facilitator/scripts/onboard",
                    "operator/agent_operator.py", "operator/board.py", "operator/folders.py", "operator/remote.json",
                    "operator/acp.py", "operator/agents.py", "operator/cards.py", "operator/lanes.py", "operator/fetch.py",
                    "operator/steps.py", "operator/explain.py", "operator/explain-prompt.txt", "operator/handoff-instructions.md", "operator/node.json", "operator/agent_names.py", "operator/agents/claude/package.json",
                    "operator/agents/claude/package-lock.json", "operator/agents/codex/package.json",
                    "operator/agents/codex/package-lock.json",
                    "skill/.agents/skills/facilitator/scripts/magic.py", "skill/app/RUNBOOK.md",
                    "skill/docs/README.md", "skill/docs/servers.md", "skill/remote.json"):
            self.assertTrue((top / rel).is_file(), rel)
        self.assertFalse((top / "operator" / "agents" / "claude" / ".npmrc").exists())
        self.assertIn("Node 22 and the agent copies you chose on your Mac are downloading in the background.", shown)
        self.assertEqual(self.mode(top / "skill/.agents/skills/facilitator/scripts/onboard"), 0o700)
        self.assertEqual(json.loads((top / "skill" / "remote.json").read_text())["board"], door)
        for link in (self.home / ".agents" / "skills" / "facilitator", self.home / ".claude" / "skills" / "facilitator"):
            self.assertEqual(os.readlink(link), str(top / "skill" / ".agents" / "skills" / "facilitator"))
        saved = (self.data / "remote" / "servers.json").read_text()
        self.assertNotIn(server_key, saved)
        self.assertEqual(json.loads(saved)["servers"][0]["id"], "lab")
        self.assertEqual(self.mode(self.data / "remote" / "servers.json"), 0o600)
        self.assertTrue(self.online(True, 10))
        paired_stamp = self.get("/remote/servers")[1]["servers"][0]["paired"]
        # the code worked once
        status, shown = self.in_terminal(printed, code)
        self.assertEqual(status, 1, shown)
        self.assertIn("that code is not known or has run out", shown)

        # listing, through the folder picker's own routes: this Mac first, then
        # the server, its folders listed and made there by its link
        _, picker = self.get("/machines")
        self.assertEqual([(m["id"], m["kind"], m["online"]) for m in picker["machines"]],
                         [("this", "computer", True), ("lab", "server", True)])
        self.assertEqual(picker["machines"][1]["top"], str(self.home))
        status, listed = self.get("/dirs?machine=lab&path=")
        self.assertEqual(status, 200, listed)
        self.assertEqual((listed["machine"], listed["path"], listed["cut"]), ("lab", str(self.home), False))
        self.assertEqual([d["name"] for d in listed["dirs"]], ["demo", "other"])
        status, made = self.call("POST", f"/mkdir?machine=lab&path={self.home / 'other'}&name=fresh")
        self.assertEqual((status, made["path"]), (200, str(self.home / "other" / "fresh")))
        self.assertTrue((self.home / "other" / "fresh").is_dir())
        self.assertEqual(self.get("/dirs?machine=nowhere&path=")[1], {"error": "no such machine"})
        self.assertEqual(self.get("/dirs?machine=lab&path=" + "a" * 5000), (400, {"error": "that path is too long"}))
        self.assertEqual(self.get("/dirs?machine=lab&path=~root"), (400, {"error": "outside the home folder"}))
        self.assertEqual(self.get("/dirs?machine=lab&path=.hidden"), (400, {"error": "that folder is hidden"}))
        status, refused = self.call("POST", f"/mkdir?machine=lab&path={self.home}&name=a%E2%80%AEb")
        self.assertEqual((status, refused["error"]), (400, "a folder name cannot hold an invisible character"))

        # projects
        status, made = self.call("POST", "/project?name=demo&machine=lab", str(self.home / "demo"))
        self.assertEqual(status, 200, made)
        self.assertEqual(made["machine"], "lab")
        self.call("POST", "/project?name=other&machine=lab", str(self.home / "other"))
        status, refused = self.call("POST", "/project?name=x&machine=lab", "/")
        self.assertEqual((status, refused["error"]), (400, "outside the home folder"))
        _, st = self.get("/state")
        demo = next(p for p in st["projects"] if p["id"] == "demo")
        self.assertEqual((demo["server"], demo["dir"]), ("lab", str(self.home / "demo")))
        self.assertEqual(st["remote"]["servers"]["lab"], {"name": "lab", "up": True, "faded": False})
        box = self.card("demo")["id"]

        # agent: one started by hand there joins nothing
        by_hand = self.helper("inspect")
        self.assertEqual(by_hand["status"], "operator_only")
        server_key_config = top / "server.curl"
        server_key_config.write_text('header = "Authorization: Bearer %s"\nnoproxy = "*"\nconnect-to = "::127.0.0.1:%d"\n'
                                     % (server_key, self.relay.port))
        self.assertEqual(self.curl(server_key_config, "POST", "/remote/join", '{"board": "demo"}'), 403)
        server_key_config.unlink()
        self.assertFalse((top / "agents").exists())
        # the server's operator joins the lane, as it does before it starts the project's agent there
        gate = lane_door.Door(json.loads((top / "skill" / "remote.json").read_text())["board"], "lab",
                         top / "operator.key", top / "operator")
        gate.join("demo")
        key_file = top / "operator" / "lanes" / "demo.key"
        config = top / "operator" / "lanes" / "demo.curl"
        joined = self.helper("inspect", operator_lane="demo")
        self.assertEqual((joined["status"], joined["project"], joined["remote"]), ("ready", "demo", True))
        self.assertEqual(joined["base"], "http://board")
        self.assertEqual(joined["curl"], f"-K {config}")
        self.assertEqual((self.mode(key_file), self.mode(config)), (0o600, 0o600))
        agent_key = key_file.read_text().strip()
        self.assertNotIn(agent_key, json.dumps(joined))
        self.assertIn('noproxy = "*"', config.read_text())
        self.assertEqual(self.call("POST", f"/send?box={box}", "hello from the board")[0], 200)
        time.sleep(4)   # past the board's typing hold
        claim = cards.take_card(gate.board("demo"), "demo", "claude", 20)
        self.assertEqual((claim["box"], claim["messages"]), (box, ["hello from the board"]))
        self.assertEqual(self.curl(config, "POST", f"/reply?box={box}", "the answer from the server"), 200)
        self.assertEqual(self.card("demo")["reply"], "the answer from the server")
        self.assertEqual(self.curl(config, "GET", "/wait?project=other&timeout=1"), 403)
        self.assertEqual(self.curl(config, "POST", f"/reply?box={self.card('other')['id']}", "no"), 403)
        self.assertEqual(self.curl(config, "GET", "/state"), 403)
        self.assertEqual(self.curl(config, "GET", "/remote/lane"), 403)
        self.assertEqual(self.curl(config, "GET", "/fresh?project=demo", key_file=False), 401)

        # drop: the stand-in tailnet goes away
        self.relay.drop()
        self.assertTrue(self.online(False, 15), "the server did not go offline with the tailnet")
        _, st = self.get("/state")
        self.assertEqual(st["remote"]["servers"]["lab"]["faded"], False)   # not yet: 30 seconds
        self.assertEqual(self.get("/dirs?machine=lab&path=")[1], {"error": "lab is not connected"})
        self.assertEqual(self.call("POST", f"/send?box={box}", "sent while it was down")[0], 200)
        self.relay.restore()
        self.assertTrue(self.online(True, 40), "the link did not come back by itself")
        got = cards.take_card(gate.board("demo"), "demo", "claude", 20)
        self.assertEqual(got["messages"], ["sent while it was down"])
        self.assertEqual(self.curl(config, "POST", f"/reply?box={box}", "got it"), 200)

        # update: the line for a server that is paired already, no code, no new key
        self.assertEqual(self.cli("remote", "update", "--name", "nothing").returncode, 1)
        keys = {name: (top / name).read_bytes() for name in ("server.key", "operator.key")}
        line_of = re.compile(r"curl -fsS --noproxy '\*' (http://\S+)/remote/update \| python3 -c \"[^\"]+\" "
                             r"(http://\S+) ([0-9a-f]{64})$", re.M)
        updated = self.cli("remote", "update", "--name", "lab")
        self.assertEqual(updated.returncode, 0, updated.stdout + updated.stderr + self.board_log())
        line = line_of.search(updated.stdout)
        self.assertEqual((line.group(1), line.group(1)), (f"http://127.0.0.1:{self.door}", line.group(2)))
        self.assertNotIn("Pairing code", updated.stdout)
        with NO_PROXY.open(door + "/remote/update", timeout=10) as r:
            program = r.read()
        self.assertEqual(hashlib.sha256(program).hexdigest(), line.group(3))
        self.assertEqual(program.replace(re.search(rb'\nFILES_SHA256 = "[0-9a-f]{64}"\n', program).group(0),
                                         b'\nFILES_SHA256 = ""\n'),
                         (CLONE / "app/agent_operator/update.py").read_bytes())
        printed = line.group(0).replace(line.group(1), door)
        link_before, before = self.link_pid(), self.server_files(top)
        # another SHA-256 in the line: it runs nothing
        status, shown = self.in_terminal(printed.replace(line.group(3), "0" * 64), "")
        self.assertEqual((status, shown.strip()),
                         (1, "The update program did not match the one on your Mac, so nothing was run."))
        self.assertEqual(self.server_files(top), before)
        # every file as the board has it: up to date, nothing touched, the operator left running
        status, shown = self.in_terminal(printed, "")
        self.assertEqual(status, 0, shown)
        self.assertRegex(shown, r"Checking your board for updates\n✓ Up to date \(operator \d+\)\.\n$")
        self.assertEqual(self.server_files(top), before)
        self.assertEqual(self.link_pid(), link_before)
        # the board's files change: the operator's version, the runbook and a doc
        new_version = str(int(re.search(r'^VERSION = "(\d+)"', (CLONE / "app/agent_operator/agent_operator.py").read_text(),
                                        re.M).group(1)) + 1)
        self.change_board_files(new_version)
        # the line printed before the change is for files the board no longer has: it runs nothing
        status, shown = self.in_terminal(printed, "")
        self.assertEqual((status, shown.strip()),
                         (1, "The update program did not match the one on your Mac, so nothing was run."))
        printed = self.update_line(door)
        self.record_turn(top, working=True)
        proc = subprocess.Popen(["/bin/sh", "-c", printed], cwd=self.home / "demo", stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True,
                                env={**self.env, "HOME": str(self.home)})
        try:
            said = []
            while True:
                said.append(proc.stdout.readline().rstrip("\n"))
                if said[-1] == "" or said[-1].startswith("You can log out"):
                    break
            self.assertEqual(said[:2], ["Checking your board for updates",
                                        "✓ The files came from your board and match its fingerprint."], said)
            self.assertIn("Waiting for the agent of demo to finish its turn", said)
            self.assertTrue(said[-1].startswith("You can log out"), said)
            # the person logs out: the hang-up reaches it, and what it said to goes nowhere
            update_pid = int((top / "update.lock").read_text().strip())
            proc.stdout.close()
            os.kill(update_pid, signal.SIGHUP)
            time.sleep(4)
            self.assertIsNone(proc.poll(), "the update ended with the terminal")
            self.assertEqual(self.link_pid(), link_before, "the operator was stopped in the middle of a turn")
            self.assertEqual((top / "operator" / "agent_operator.py").read_text().count(f'VERSION = "{new_version}"'), 0)
            self.record_turn(top, working=False)
            self.assertEqual(proc.wait(timeout=120), 0, (top / "update.log").read_text())
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
        log = (top / "update.log").read_text()
        self.assertIn("✓ Updated from operator", log)
        self.assertRegex(log.splitlines()[-1], r"✓ Updated from operator \d+ to %s \(3 files changed\)\.$" % new_version)
        self.assertIn("✓ The operator is back and connected to your board.", log)
        self.assertNotEqual(self.link_pid(), link_before)
        self.assertEqual({name: (top / name).read_bytes() for name in keys}, keys)
        self.assertIn(f'VERSION = "{new_version}"', (top / "operator" / "agent_operator.py").read_text())
        self.assertIn("a line the board added", (top / "skill" / "docs" / "servers.md").read_text())
        self.assertIn("a line the board added", (top / "skill" / "app" / "RUNBOOK.md").read_text())
        self.assertEqual(json.loads((top / "operator" / "remote.json").read_text())["server"], "lab")
        self.assertTrue(key_file.is_file() and config.is_file(), "the lane's key went with the update")
        for link in (self.home / ".agents" / "skills" / "facilitator", self.home / ".claude" / "skills" / "facilitator"):
            self.assertTrue((link / "scripts" / "onboard.py").is_file(), "the skill's link no longer leads to the skill")
        self.assertEqual(self.mode(top / "operator"), 0o700)
        self.assertFalse(any((top / name).exists() for name in ("operator.new", "operator.old", "skill.new", "skill.old")))
        self.assertTrue(self.online(True, 40), "the new operator did not connect")
        self.assertEqual(self.get("/remote/servers")[1]["servers"][0]["id"], "lab", "the update paired the server again")
        # the lane's key from before still opens its lane, and the new operator joins no new one
        self.assertEqual(self.curl(config, "POST", f"/reply?box={box}", "still the same key"), 200)
        _, board_text = self.get("/remote/servers")
        self.assertEqual(board_text["servers"][0]["paired"], paired_stamp, "the update paired the server again")

        # remove
        removed = self.cli("remote", "remove", "lab")
        self.assertEqual(removed.returncode, 0, removed.stdout + removed.stderr)
        self.assertEqual(self.get("/remote/servers")[1]["servers"], [])
        self.assertEqual(self.curl(config, "GET", "/remote/lane"), 401)
        self.assertNotIn(agent_key, (self.data / "remote" / "keys.json").read_text())
        state = top / "operator.state"
        self.assertTrue(until(lambda: json.loads(state.read_text()).get("refused"), 30),
                        "the link did not stop when the board forgot its key")

        # logs
        text = "".join(p.read_text(errors="replace") for p in self.logs.glob("*") if p.is_file())
        self.assertIn("remotepaired", text)
        self.assertIn("remotelink", text)
        for secret in (server_key, operator_key, agent_key, code, code.replace("-", "")):
            self.assertNotIn(secret, text)
        link_log = operator_log(top)
        self.assertTrue(link_log, "the operator wrote no line in its log")
        for secret in (server_key, operator_key, agent_key, str(self.relay.port)):
            self.assertNotIn(secret, link_log)
        update_log = (top / "update.log").read_text()
        for secret in (server_key, operator_key, agent_key):
            self.assertNotIn(secret, update_log)
        self.assertIn("remoteupdate", text)


if __name__ == "__main__":
    unittest.main()
