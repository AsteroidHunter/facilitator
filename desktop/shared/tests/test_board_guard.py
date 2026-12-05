"""The board guard's cases G1 to G20 (root plan, Testing Strategy), G21 to G28 for
what the board learned since: its folder layout, a stop someone asked for, a board
on another pair, its own log folder and level, and the phone link; G29 for the
fixture's own promise that nothing in it opens Chrome or the app; and G30 to G38 for
the app owning the board (--own-board, --may-move): adoption and a stop at Quit,
the app's death, restart and stop through signals, the record, and moves; and G46 to
G50 for this Mac's operator, which the guard keeps beside the board: started with it,
stopped by Quit (its stop starts before the board's ends, so the agents it keeps end
within the app's wait), left running by a detach, by the app's death and by a board
restart, and left alone without --own-board; G51 for what the operator is told of the
agents: nothing, in every layout, since it starts their programs itself.

Each case builds its own fixture board on a free port pair (never 8877), starts the
guard the way an app does, reads its events, and removes the fixture afterwards.
Stand-in servers are small Python files written over the fixture's app/server.py.
The cases stop only what they started: the guard, and servers started by the guard,
by the fixture CLI or by the case itself, each by the pid read back for it.

    <worktree>/data/.venv/bin/python3 -m unittest discover desktop/shared/tests
"""

import hashlib
import http.server
import importlib.machinery
import importlib.util
import json
import os
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import uuid
from pathlib import Path

# loading a fixture's facilitator module here must not write bytecode beside it (G2)
sys.dont_write_bytecode = True

SHARED = Path(__file__).resolve().parents[1]
WORKTREE = SHARED.parents[1]
GUARD = SHARED / "board_guard.py"
# the stateful Tailscale stand-in of the board's own bridge tests
FAKE_TAILSCALE = WORKTREE / "app" / "tests" / "fixtures" / "fake-tailscale.py"
TAILNET = "fixture.tail0000.ts.net"


def _load(name, path):
    loader = importlib.machinery.SourceFileLoader(name, str(path))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


fixtures = _load("make_fixture", SHARED / "fixtures" / "make_fixture.py")
guard_module = _load("board_guard_module", GUARD)
FIXED_PATH = guard_module.FIXED_PATH
FREE_BEFORE_START = guard_module.FREE_BEFORE_START
START_WAIT = guard_module.START_WAIT
STOP_WAIT = guard_module.STOP_WAIT
ATTACH_POLL = guard_module.ATTACH_POLL
LOST_AFTER = guard_module.LOST_AFTER


def pid_alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def wait_until(check, timeout, step=0.1):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = check()
        if value:
            return value
        time.sleep(step)
    return check()


def get_state(port, timeout=2.0, info=None):
    """The board's /state, carrying the fixture's agent key when info (the fixture)
    is given and its board has made one."""
    headers = fixtures.key_headers(info["board"]) if info else {}
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{port}/state", headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as got:
            return json.load(got)
    except (OSError, ValueError):
        return None


def python_of(info):
    return str(Path(info["board"]) / "data" / ".venv" / "bin" / "python3")


def cli_path(info):
    return Path(info["board"]) / "app" / "facilitator"


class GuardRun:
    """One guard, started the way an app starts it: the board's data/.venv python,
    the guard script, the S3 arguments, and exactly the fixture's launch environment
    (or the one a case gives it)."""

    def __init__(self, info, engine="electron", env=None, flags=()):
        self.info = info
        env = json.loads(Path(info["env_file"]).read_text()) if env is None else env
        board = Path(info["board"])
        self.proc = subprocess.Popen(
            [python_of(info), str(GUARD), "--checkout", str(board),
             "--port", str(info["port"]), "--engine", engine, *flags],
            cwd=str(board), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE)
        self.events = []
        self.junk = []          # anything on standard output that is not an event line
        self.lock = threading.Lock()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()
        self.stderr = b""
        threading.Thread(target=self._drain, daemon=True).start()

    def _read(self):
        for raw in self.proc.stdout:
            try:
                event = json.loads(raw)
            except ValueError:
                event = None
            with self.lock:
                if isinstance(event, dict) and isinstance(event.get("event"), str):
                    self.events.append((time.monotonic(), event))
                else:
                    self.junk.append(raw)

    def _drain(self):
        self.stderr = self.proc.stderr.read()

    def names(self):
        with self.lock:
            return [e["event"] for _, e in self.events]

    def wait_event(self, name, timeout, after=0, **match):
        """The first event named `name` at index >= after whose fields match; its
        index and the event, or fails the case."""
        deadline = time.monotonic() + timeout
        while True:
            with self.lock:
                for i, (_, event) in enumerate(self.events):
                    if i >= after and event["event"] == name and all(event.get(k) == v for k, v in match.items()):
                        return i, event
            if time.monotonic() > deadline:
                raise AssertionError(f"no {name} {match} within {timeout}s; events: {self.names()}")
            time.sleep(0.05)

    def at(self, index):
        with self.lock:
            return self.events[index]

    def send(self, line):
        self.proc.stdin.write((line + "\n").encode())
        self.proc.stdin.flush()

    def close_input(self):
        self.proc.stdin.close()

    def wait_exit(self, timeout):
        return self.proc.wait(timeout=timeout)

    def stop(self):
        if self.proc.poll() is None:
            try:
                self.send("quit")
            except (OSError, ValueError):
                pass
            try:
                self.proc.wait(timeout=STOP_WAIT + 5)
            except subprocess.TimeoutExpired:
                self.proc.kill()   # the guard this case started, as a last resort
                self.proc.wait()
        self.reader.join(timeout=5)
        for stream in (self.proc.stdin, self.proc.stdout, self.proc.stderr):
            try:
                stream.close()
            except (OSError, ValueError):
                pass


class Case(unittest.TestCase):
    """Fixture, guard and cleanup for one case."""

    def setUp(self):
        self.infos = []
        self.guards = []
        self.pids = []          # server or stand-in pids this case caused to exist
        self.popens = []        # processes this case started itself
        self.sockets = []
        self.http = []
        self.ports = []         # further pairs a case started a server on

    def tearDown(self):
        for guard in self.guards:
            guard.stop()
        for server in self.http:
            server.shutdown()
            server.server_close()
        for sock in self.sockets:
            sock.close()
        for proc in self.popens:
            if proc.poll() is None:
                proc.send_signal(signal.SIGTERM)
                try:
                    proc.wait(timeout=STOP_WAIT)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
        for info in self.infos:
            # an operator this case caused to exist, even one still being started by a
            # guard that was killed: give that start a moment, then end every operator
            # that runs from this fixture's folder
            program = str(Path(info["board"]) / "app" / "agent_operator" / "agent_operator.py")
            if subprocess.run(["/usr/bin/pgrep", "-f", program], capture_output=True).returncode == 0:
                time.sleep(1)
            subprocess.run(["/usr/bin/pkill", "-f", program], capture_output=True)
            wait_until(lambda: subprocess.run(["/usr/bin/pgrep", "-f", program],
                                              capture_output=True).returncode != 0, STOP_WAIT)
        for pid in self.pids:
            if pid_alive(pid):
                os.kill(pid, signal.SIGTERM)
                if not wait_until(lambda: not pid_alive(pid), STOP_WAIT):
                    os.kill(pid, signal.SIGKILL)
        for port in self.ports:
            wait_until(lambda: fixtures.port_binds(port) and fixtures.port_binds(port + 1), STOP_WAIT)
        for info in self.infos:
            port = info["port"]
            wait_until(lambda: fixtures.port_binds(port) and fixtures.port_binds(port + 1), STOP_WAIT)
            try:
                fixtures.remove(info["fixture"])
            except fixtures.FixtureError as error:
                raise AssertionError(f"fixture not removed: {error}")
        for guard in self.guards:
            self.assertEqual(guard.junk, [], "something other than event lines reached the guard's output")

    # helpers
    def fixture(self, port=None, lock=False):
        info = fixtures.build(port, lock=lock)
        self.infos.append(info)
        return info

    def guard(self, info, env=None, flags=(), engine="electron"):
        run = GuardRun(info, engine=engine, env=env, flags=flags)
        self.guards.append(run)
        return run

    def cli(self, info):
        return _load(f"fixture_cli_{uuid.uuid4().hex}", cli_path(info))

    def standin(self, info, source):
        (Path(info["board"]) / "app" / "server.py").write_text(source)

    def board_processes(self, info, cli):
        """Live processes that read back as this fixture's server."""
        target = guard_module.ere_escape(str(Path(info["board"]) / "app" / "server.py"))
        seen = subprocess.run(["/usr/bin/pgrep", "-f", target], capture_output=True, text=True)
        return [int(w) for w in seen.stdout.split() if w.isdigit() and cli.server_identity(int(w))]

    def record(self, info):
        """The board's data/desktop-app.json, read back, with its mode."""
        path = Path(info["board"]) / "data" / guard_module.RECORD
        return json.loads(path.read_text()), path.stat().st_mode & 0o777

    def operator_pid(self, info):
        """The pid in the fixture's data/operator/operator.lock, or 0."""
        try:
            return int((Path(info["board"]) / "data" / "operator" / "operator.lock").read_text().strip() or 0)
        except (OSError, ValueError):
            return 0

    def operator_runs(self, info, timeout=15):
        """The pid of the operator once it runs, or fails the case."""
        pid = wait_until(lambda: (lambda p: p if p and pid_alive(p) else 0)(self.operator_pid(info)), timeout)
        self.assertTrue(pid, "the operator did not start")
        return pid

    def server_log(self, info):
        logs = Path(info["fixture"]) / "logs"
        lines = []
        for path in sorted(logs.glob("server-*.log")):
            lines += [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
        return lines

    def app_log(self, info, folder=None):
        logs = Path(folder) if folder else Path(info["fixture"]) / "logs"
        lines = []
        for path in sorted(logs.glob("desktop-electron-*.log")):
            lines += [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
        return lines

    def expect_graceful_stop(self, info, run, pid):
        run.wait_event("stopping", 5)
        run.wait_event("stopped", STOP_WAIT + 2)
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(5), 0)
        self.assertFalse(pid_alive(pid))
        self.assertTrue(fixtures.port_binds(info["port"]) and fixtures.port_binds(info["port"] + 1))
        last = self.server_log(info)[-1]
        self.assertEqual(last["kind"], "stop")
        self.assertEqual(last["reason"], "SIGTERM")

    def owned(self, info, env=None, flags=()):
        run = self.guard(info, env=env, flags=flags)
        run.wait_event("hello", 5, protocol=1)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        _, ready = run.wait_event("ready", START_WAIT + 2, mode="owned")
        self.assertEqual(ready["pid"], starting["pid"])
        return run, ready["pid"]

    def run_cli(self, info, lines, timeout=60, env=None):
        """The fixture's own command loaded as a module in a python of its own, the
        given lines run after it, and the last line it prints read back as JSON."""
        code = "\n".join([
            "import importlib.machinery, importlib.util, json, sys",
            "sys.dont_write_bytecode = True",
            f"loader = importlib.machinery.SourceFileLoader('facilitator_cli', {str(cli_path(info))!r})",
            "spec = importlib.util.spec_from_loader(loader.name, loader)",
            "cli = importlib.util.module_from_spec(spec)",
            "loader.exec_module(cli)",
            *lines,
        ])
        done = subprocess.run([python_of(info), "-c", code], cwd=str(Path(info["board"]) / "app"),
                              env=fixtures.server_env(info) if env is None else env,
                              capture_output=True, text=True, timeout=timeout)
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout.strip().splitlines()[-1])

    def cli_launch(self, info, port=None, env=None):
        """A server started through the fixture CLI's own ensure_server, as
        app/tests/cli-launch.test.cjs does; returns its pid. The CLI runs in a
        python of its own, so the server is never this process's child, and a
        stop of it is seen whole (no zombie left for this process to reap)."""
        port = info["port"] if port is None else port
        started = self.run_cli(info, [
            "started = {}",
            "real_popen = cli.subprocess.Popen",
            "def popen(argv, **kw):",
            "    child = real_popen(argv, **kw)",
            "    started['pid'] = child.pid",
            "    return child",
            "cli.subprocess.Popen = popen",
            f"cli.ensure_server({port}, False)",
            "print(json.dumps(started))",
        ], env=env)
        self.pids.append(started["pid"])
        return started["pid"]


class ForeignHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = b"not a board"
        self.send_response(404)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class NotHttpHandler(socketserver.BaseRequestHandler):
    def handle(self):
        self.request.sendall(b"not a board\n")


def listening_ports(pid):
    """The TCP ports one process listens on (lsof)."""
    seen = subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-p", str(pid), "-iTCP", "-sTCP:LISTEN", "-Fn"],
                          capture_output=True, text=True)
    return {int(line.rsplit(":", 1)[1]) for line in seen.stdout.splitlines()
            if line.startswith("n") and line.rsplit(":", 1)[-1].isdigit()}


def listen_plain(port):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", port))
    sock.listen(5)
    return sock


# ---- stand-in servers -----------------------------------------------------------

STANDIN_BIND_SILENT = """import os, socket, time
port = int(os.environ["FACILITATOR_TEST_PORT"])
held = []
for p in (port, port + 1):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", p))
    s.listen(64)
    held.append(s)
while True:
    time.sleep(1)
"""

STANDIN_ENV = """import json, os
keys = ("PATH", "FACILITATOR_LOG_DIR", "HOME", "FACILITATOR_TEST_PORT",
        "FACILITATOR_APP_OPEN_LOG", "FACILITATOR_FAKE_TAILSCALE_APP", "FACILITATOR_POSTHOG_ENDPOINT",
        "FACILITATOR_UPDATE_SOURCE", "TAILSCALE_BE_CLI")
seen = {k: os.environ.get(k) for k in keys}
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "env-seen.json"), "w") as out:
    json.dump(seen, out)
"""

STANDIN_BOARD_HTTP = """import json, os, signal, sys, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
{prelude}
port = int(os.environ["FACILITATOR_TEST_PORT"])
BODY = json.dumps({body}).encode()
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)
    def log_message(self, *args):
        pass
servers = [ThreadingHTTPServer(("127.0.0.1", p), H) for p in (port, port + 1)]
for s in servers:
    threading.Thread(target=s.serve_forever, daemon=True).start()
{after}
while True:
    time.sleep(1)
"""

BOARD_BODY = '{"boxes": [], "queued": 0, "listening": {}, "busy": {}, "listenerGap": {}}'

STANDIN_LATE_BIND = """import os, socket, time
time.sleep(2)
port = int(os.environ["FACILITATOR_TEST_PORT"])
held = []
for p in (port, port + 1):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", p))
    s.listen(64)
    held.append(s)
while True:
    time.sleep(1)
"""


# the board of a restart: the phone's port first, its own port three seconds later
STANDIN_BRIDGE_FIRST = """import json, os, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
port = int(os.environ["FACILITATOR_TEST_PORT"])
BODY = json.dumps({body}).encode()
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)
    def log_message(self, *args):
        pass
bridge = ThreadingHTTPServer(("127.0.0.1", port + 1), H)
threading.Thread(target=bridge.serve_forever, daemon=True).start()
time.sleep(3)
main = ThreadingHTTPServer(("127.0.0.1", port), H)
threading.Thread(target=main.serve_forever, daemon=True).start()
while True:
    time.sleep(1)
"""


class BoardGuardCases(Case):

    def test_g01_incompatible_board(self):
        info = self.fixture()
        path = cli_path(info)
        path.write_text(path.read_text().replace("def listener_pids(", "def listener_pids_gone("))
        run = self.guard(info)
        run.wait_event("hello", 5, protocol=1)
        _, refused = run.wait_event("refused", 10, reason="incompatible-board")
        self.assertIn("listener_pids", refused["text"])
        self.assertNotIn("starting", run.names())
        self.assertTrue(fixtures.port_binds(info["port"]) and fixtures.port_binds(info["port"] + 1))
        run.send("quit")
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(5), 0)

    def test_g02_start_owned(self):
        info = self.fixture()
        run, pid = self.owned(info)
        board = Path(info["board"])
        self.assertEqual(list((board / "app" / "__pycache__").glob("facilitator*")), [],
                         "the guard left bytecode beside the board's facilitator")
        cli = self.cli(info)
        ident = cli.process_identity(pid)
        self.assertIsNotNone(ident)
        argv = list(ident[2])
        self.assertEqual(len(argv), 2, argv)
        self.assertEqual(argv[1], str(board / "app" / "server.py"))
        # the kernel names the interpreter the data/.venv python hands over to, which
        # the CLI's own rule accepts (app/facilitator, framework_runtime)
        python = cli.server_python()
        self.assertEqual(python, str(board / "data" / ".venv" / "bin" / "python3"))
        self.assertIn(os.path.realpath(argv[0]),
                      {os.path.realpath(python), cli.framework_runtime(python)}, argv)
        self.assertIsNotNone(cli.server_identity(pid), "the CLI does not read the child as the board")
        self.assertEqual(os.getsid(pid), pid, "the server does not lead its own session")
        self.assertEqual(cli.listener_pids(info["port"]), {pid})
        self.assertEqual(cli.listener_pids(info["port"] + 1), {pid})
        # the server listens on the fixture's pair and nothing else: the agent door
        # (app/server.py, _door_port) opens only for a paired server, and a fixture
        # names no FACILITATOR_TEST_AGENT_PORT
        self.assertEqual(listening_ports(pid), {info["port"], info["port"] + 1})
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g02b_warmup_child_not_counted(self):
        # card search's warm-up child (app/card_search.py, _warm) is the board's own
        # python with no server.py in its arguments: the guard's look for a board
        # server starting or stopping never counts it, beside a server or alone
        info = self.fixture()
        run, pid = self.owned(info)
        board = Path(info["board"])
        child = subprocess.Popen([python_of(info), "-B", "-c", "import sys, time; time.sleep(60)",
                                  str(board / "data" / "search-packages")], cwd=str(board / "app"),
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.popens.append(child)
        target = guard_module.ere_escape(str(board / "app" / "server.py"))
        seen = subprocess.run(["/usr/bin/pgrep", "-f", target], capture_output=True, text=True)
        matched = {int(w) for w in seen.stdout.split() if w.isdigit()}
        self.assertIn(pid, matched)
        self.assertNotIn(child.pid, matched, "the guard's pgrep counts the warm-up child")
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        self.assertIsNone(child.poll(), "the stand-in child ended with the server")
        look = guard_module.Guard(str(board), info["port"], "electron")
        self.assertIsNone(look.load_cli())
        self.assertIs(look.board_process_alive(), False, "a lone warm-up child reads as a board server")

    def test_g03_quit(self):
        info = self.fixture()
        run, pid = self.owned(info)
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g04_input_closed(self):
        info = self.fixture()
        run, pid = self.owned(info)
        run.close_input()
        self.expect_graceful_stop(info, run, pid)

    def test_g05_sigterm_to_guard(self):
        info = self.fixture()
        run, pid = self.owned(info)
        run.proc.send_signal(signal.SIGTERM)
        self.expect_graceful_stop(info, run, pid)

    def test_g06_attach_verified(self):
        info = self.fixture()
        pid = self.cli_launch(info)
        run = self.guard(info)
        _, ready = run.wait_event("ready", START_WAIT, mode="attached")
        self.assertTrue(ready["verified"])
        self.assertEqual(ready["pid"], pid)
        self.assertNotIn("starting", run.names())
        run.send("quit")
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(5), 0)
        self.assertNotIn("stopping", run.names())
        self.assertIsNotNone(get_state(info["port"], info=info), "the attached board stopped answering after quit")
        self.assertTrue(pid_alive(pid))

    def test_g07_other_board(self):
        a = self.fixture()
        b = self.fixture(port=a["port"])
        other = fixtures.start_server(b)
        self.popens.append(other)
        run = self.guard(a)
        run.wait_event("refused", START_WAIT, reason="other-board")
        self.assertNotIn("starting", run.names())

    def test_g08_port_foreign(self):
        info = self.fixture()
        server = http.server.ThreadingHTTPServer(("127.0.0.1", info["port"]), ForeignHandler)
        self.http.append(server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        run = self.guard(info)
        run.wait_event("refused", START_WAIT, reason="port-foreign")
        self.assertNotIn("starting", run.names())

    def test_g08b_port_foreign_not_http(self):
        # beside G8: a listener that answers without speaking http at all is foreign
        # too, not "cannot look" (the cli's reader raises BadStatusLine for it)
        info = self.fixture()
        server = socketserver.ThreadingTCPServer(("127.0.0.1", info["port"]), NotHttpHandler)
        server.daemon_threads = True
        self.http.append(server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        run = self.guard(info)
        run.wait_event("refused", START_WAIT, reason="port-foreign")
        self.assertNotIn("starting", run.names())

    def test_g09_bridge_port_held(self):
        info = self.fixture()
        self.sockets.append(listen_plain(info["port"] + 1))
        run = self.guard(info)
        run.wait_event("refused", START_WAIT, reason="bridge-port-held")
        self.assertNotIn("starting", run.names())

    def test_g09b_bridge_port_taken_first_by_the_board(self):
        # beside G9: a restarted board can take the phone's port before its own, and the
        # guard, looking at the two ports one after the other, sees only the phone's held.
        # That is this board's own server still starting, not another program: it waits
        info = self.fixture()
        self.standin(info, STANDIN_BRIDGE_FIRST.format(body=BOARD_BODY))
        board = Path(info["board"])
        server = subprocess.Popen([python_of(info), str(board / "app" / "server.py")], cwd=str(board / "app"),
                                  env=fixtures.server_env(info), stdin=subprocess.DEVNULL,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        self.popens.append(server)
        self.assertTrue(wait_until(lambda: not fixtures.port_binds(info["port"] + 1), 10),
                        "the stand-in did not take the phone's port")
        self.assertTrue(fixtures.port_binds(info["port"]), "the stand-in took the board's port with it")
        run = self.guard(info)
        _, ready = run.wait_event("ready", START_WAIT, mode="attached")
        self.assertTrue(ready["verified"])
        self.assertEqual(ready["pid"], server.pid)
        self.assertNotIn("refused", run.names())
        self.assertNotIn("starting", run.names())

    def test_g10_server_exited(self):
        info = self.fixture()
        (Path(info["board"]) / "app" / "bridge_gate.py").unlink()
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        _, refused = run.wait_event("refused", START_WAIT, reason="server-exited")
        self.assertIn("Phone bridge component bridge_gate.py is missing", refused["text"])

    def test_g11_cli_restart_while_owned(self):
        # a restart from the command on a board the guard started, with no app
        # installed: the guard starts nothing, and the command opens nothing
        info = self.fixture()
        run, pid = self.owned(info)
        cli = self.cli(info)
        before = len(run.names())
        code = "\n".join([
            "import importlib.machinery, importlib.util, json, sys",
            "sys.dont_write_bytecode = True",
            f"loader = importlib.machinery.SourceFileLoader('facilitator_cli', {str(cli_path(info))!r})",
            "spec = importlib.util.spec_from_loader(loader.name, loader)",
            "cli = importlib.util.module_from_spec(spec)",
            "loader.exec_module(cli)",
            "cli.cmd_restart(['restart'])",
            "print(json.dumps({'restarted': True}))",
        ])
        restart = subprocess.Popen([python_of(info), "-c", code],
                                   cwd=str(Path(info["board"]) / "app"), env=fixtures.server_env(info),
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.popens.append(restart)
        most = 0
        deadline = time.monotonic() + 60
        while restart.poll() is None and time.monotonic() < deadline:
            most = max(most, len(self.board_processes(info, cli)))
            time.sleep(0.1)
        out, err = restart.communicate(timeout=30)
        self.assertEqual(restart.returncode, 0, err)
        self.assertEqual(json.loads(out.strip().splitlines()[-1]), {"restarted": True})
        self.assertFalse((Path(info["fixture"]) / "open-log.txt").exists(), "the restart opened something")
        i_lost, _ = run.wait_event("lost", 10, after=before, mode="owned")
        _, ready = run.wait_event("ready", FREE_BEFORE_START + START_WAIT, after=i_lost, mode="attached")
        self.assertTrue(ready["verified"])
        self.pids.append(ready["pid"])
        self.assertNotEqual(ready["pid"], pid)
        self.assertNotIn("starting", run.names()[i_lost:], "the guard started a server after the CLI's restart")
        for _ in range(10):
            most = max(most, len(self.board_processes(info, cli)))
            time.sleep(0.1)
        self.assertLessEqual(most, 1, "two board servers were alive at one sample")

    def test_g12_keeps_exiting(self):
        # a crash is a server that ends without its own stop: SIGKILL, which the
        # guard never sends, stands for one
        info = self.fixture()
        run, pid = self.owned(info)
        after = len(run.names())
        for round_ in range(3):
            os.kill(pid, signal.SIGKILL)
            i_lost, _ = run.wait_event("lost", 10, after=after, mode="owned")
            lost_at = run.at(i_lost)[0]
            i_start, starting = run.wait_event("starting", FREE_BEFORE_START + 10, after=i_lost)
            self.assertGreaterEqual(run.at(i_start)[0] - lost_at, FREE_BEFORE_START - 0.5,
                                    "the guard started again before FREE_BEFORE_START")
            self.pids.append(starting["pid"])
            i_ready, ready = run.wait_event("ready", START_WAIT, after=i_start, mode="owned")
            pid, after = ready["pid"], i_ready + 1
        os.kill(pid, signal.SIGKILL)
        i_lost, _ = run.wait_event("lost", 10, after=after, mode="owned")
        run.wait_event("refused", FREE_BEFORE_START + 10, after=i_lost, reason="keeps-exiting")
        self.assertNotIn("starting", run.names()[i_lost:])

    def test_g13_attached_lost_then_owned(self):
        info = self.fixture()
        server = fixtures.start_server(info)
        self.popens.append(server)
        run = self.guard(info)
        run.wait_event("ready", START_WAIT, mode="attached")
        stopped_at = time.monotonic()
        os.kill(server.pid, signal.SIGKILL)   # a crash: no stop line in the server's file
        server.wait(timeout=STOP_WAIT)
        self.assertTrue(wait_until(lambda: fixtures.port_binds(info["port"]), STOP_WAIT))
        i_lost, _ = run.wait_event("lost", ATTACH_POLL * (LOST_AFTER + 2), mode="attached")
        self.assertGreaterEqual(run.at(i_lost)[0] - stopped_at, ATTACH_POLL * (LOST_AFTER - 1) - 0.5)
        i_start, starting = run.wait_event("starting", FREE_BEFORE_START + 10, after=i_lost)
        self.pids.append(starting["pid"])
        self.assertGreaterEqual(run.at(i_start)[0] - run.at(i_lost)[0], FREE_BEFORE_START - 0.5)
        _, ready = run.wait_event("ready", START_WAIT, after=i_start, mode="owned")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g14_start_timeout(self):
        info = self.fixture()
        self.standin(info, STANDIN_BIND_SILENT)
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        i_refused, _ = run.wait_event("refused", START_WAIT + 10, reason="start-timeout")
        self.assertGreaterEqual(run.at(i_refused)[0] - run.at(0)[0], START_WAIT - 1)
        self.assertTrue(pid_alive(starting["pid"]), "the child was not kept after start-timeout")
        run.send("quit")
        run.wait_event("stopped", STOP_WAIT + 2)
        run.wait_event("bye", 5)
        self.assertFalse(pid_alive(starting["pid"]))

    def test_g15_server_environment(self):
        info = self.fixture()
        self.standin(info, STANDIN_ENV)
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        run.wait_event("refused", START_WAIT, reason="server-exited")
        seen = json.loads((Path(info["board"]) / "app" / "env-seen.json").read_text())
        env = json.loads(Path(info["env_file"]).read_text())
        self.assertEqual(seen["PATH"], env["FACILITATOR_APP_PATH_PREFIX"] + ":" + FIXED_PATH)
        # an app opened from Finder has no terminal variables, so Tailscale is told
        # it runs as a command (the launch environment here has no such variable)
        self.assertNotIn("TAILSCALE_BE_CLI", env)
        self.assertEqual(seen["TAILSCALE_BE_CLI"], "1")
        for key in ("FACILITATOR_LOG_DIR", "HOME", "FACILITATOR_TEST_PORT",
                    "FACILITATOR_APP_OPEN_LOG", "FACILITATOR_FAKE_TAILSCALE_APP", "FACILITATOR_POSTHOG_ENDPOINT",
                    "FACILITATOR_UPDATE_SOURCE"):
            self.assertEqual(seen[key], env[key], key)

    def test_g16_log_lines(self):
        info = self.fixture()
        run, pid = self.owned(info)
        marker = "guard-marker-" + uuid.uuid4().hex
        run.send('log {"kind": "window", "event": "shown", "w": 1000, "h": 964}')
        run.send('log {"kind": "usable", "trigger": "launch", "ms": 1234, "epoch_ms": 1790000000000}')
        run.send('log {"kind": "window", "event": "page-gone", "level": "error", "ts": "forged", "src": "forged"}')
        req = urllib.request.Request(f"http://127.0.0.1:{info['port']}/send?box=0", data=marker.encode(), method="POST",
                                     headers=fixtures.key_headers(info["board"]))
        with urllib.request.urlopen(req, timeout=5) as got:
            self.assertEqual(got.status, 200)
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        lines = self.app_log(info)
        shell = [line for line in lines if line.get("src") == "shell"]
        self.assertEqual([line["kind"] for line in shell], ["window", "usable", "window"])
        for line in lines:
            self.assertRegex(line["ts"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
            self.assertIn(line["level"], ("info", "error"))
        self.assertEqual(shell[0]["w"], 1000)
        self.assertEqual(shell[1]["trigger"], "launch")
        self.assertEqual(shell[2]["level"], "error")
        self.assertNotEqual(shell[2]["ts"], "forged")
        self.assertEqual(shell[2]["src"], "shell")
        kinds = {line["kind"] for line in lines if line.get("src") == "guard"}
        self.assertTrue({"probe", "start", "ready", "quit", "stopped"} <= kinds, kinds)
        files = list((Path(info["fixture"]) / "logs").glob("desktop-*.log"))
        text = "".join(p.read_text() for p in files)
        self.assertNotIn(marker, text)
        self.assertNotIn(info["fixture"], text, "a path reached the app log")
        for path in files:
            self.assertEqual(path.stat().st_mode & 0o777, 0o600, f"{path.name} is readable by others")

    def test_g17_stop_refused(self):
        info = self.fixture()
        self.standin(info, STANDIN_BOARD_HTTP.format(
            prelude="signal.signal(signal.SIGTERM, signal.SIG_IGN)", body=BOARD_BODY, after=""))
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        pid = starting["pid"]
        self.pids.append(pid)
        run.wait_event("ready", START_WAIT, mode="owned")
        run.send("quit")
        run.wait_event("stopping", 5)
        i_refused, _ = run.wait_event("stop-refused", STOP_WAIT + 5)
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(5), 0)
        self.assertTrue(pid_alive(pid), "the stand-in did not survive; something harder than SIGTERM reached it")
        os.kill(pid, signal.SIGKILL)   # the stand-in this case started ignores SIGTERM
        wait_until(lambda: not pid_alive(pid), 5)

    def test_g18_quit_before_bind(self):
        info = self.fixture()
        self.standin(info, STANDIN_LATE_BIND)
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        run.send("quit")
        run.wait_event("stopped", STOP_WAIT + 2)
        run.wait_event("bye", 5)
        self.assertFalse(pid_alive(starting["pid"]))
        time.sleep(3)
        self.assertTrue(fixtures.port_binds(info["port"]) and fixtures.port_binds(info["port"] + 1),
                        "something bound the port after the quit")

    def test_g19_retry_after_foreign(self):
        info = self.fixture()
        sock = listen_plain(info["port"])
        run = self.guard(info)
        i_refused, _ = run.wait_event("refused", START_WAIT, reason="port-foreign")
        sock.close()
        time.sleep(0.5)
        sent = time.monotonic()
        run.send("retry")
        i_start, starting = run.wait_event("starting", 5, after=i_refused)
        self.pids.append(starting["pid"])
        self.assertLess(run.at(i_start)[0] - sent, 3.0, "retry waited before starting")
        _, ready = run.wait_event("ready", START_WAIT, after=i_start, mode="owned")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g20_stderr_drained(self):
        # the server's standard error is a private file of the guard's (B2), so a
        # server can write there whether the guard is reading or long gone: 1 MB
        # while the guard runs and 1 MB after it has gone, and it keeps answering.
        # the error page's text is the file's tail, and the file goes once the guard
        # is done with that server
        info = self.fixture()
        board = Path(info["board"])
        err = guard_module.server_error_file(info["port"])
        flooded, again, again_done = board / "flooded.txt", board / "again.txt", board / "again-done.txt"
        after = "\n".join([
            "def stop(signum, frame):",
            "    sys.stderr.write('stand-in stopping: tail marker\\n'); sys.stderr.flush(); os._exit(3)",
            "signal.signal(signal.SIGTERM, stop)",
            "line = ('x' * 1023 + '\\n').encode()",
            "def flood():",
            "    for _ in range(1024):",
            "        sys.stderr.buffer.write(line)",
            "    sys.stderr.buffer.flush()",
            "flood()",
            f"open({str(flooded)!r}, 'w').write('done')",
            f"while not os.path.exists({str(again)!r}):",
            "    time.sleep(0.1)",
            "flood()",
            f"open({str(again_done)!r}, 'w').write('done')",
        ])
        # a server that ends while starting: its words come from the file's tail
        self.standin(info, STANDIN_BOARD_HTTP.format(prelude="", body='{"stand-in": True}', after=after))
        run = self.guard(info, flags=("--own-board",))
        _, starting = run.wait_event("starting", 10)
        pid = starting["pid"]
        self.pids.append(pid)
        self.assertTrue(wait_until(flooded.exists, 10), "the 1 MB write to standard error did not finish")
        self.assertIsNotNone(get_state(info["port"], info=info), "the stand-in stopped answering after the write")
        self.assertTrue(err.exists())
        self.assertEqual(err.stat().st_mode & 0o777, 0o600)
        os.kill(pid, signal.SIGTERM)
        _, refused = run.wait_event("refused", 10, reason="server-exited")
        self.assertLessEqual(len(refused["text"].encode()), 4096)
        self.assertIn("tail marker", refused["text"])
        run.send("quit")
        run.wait_event("bye", 5)
        self.assertFalse(err.exists(), "the error file outlived its server")
        logs = "".join(p.read_text() for p in (Path(info["fixture"]) / "logs").glob("*.log"))
        self.assertNotIn("tail marker", logs, "the server's standard error reached a log")

        # a server that outlives its guard writes on, and a later guard stops it
        flooded.unlink()
        self.standin(info, STANDIN_BOARD_HTTP.format(prelude="", body=BOARD_BODY, after=after))
        run, pid = self.owned(info, flags=("--own-board",))
        self.assertTrue(wait_until(flooded.exists, 10))
        run.close_input()
        self.assertEqual(run.wait_exit(10), 0)
        self.assertTrue(pid_alive(pid), "the server went with its guard")
        again.write_text("go")
        self.assertTrue(wait_until(again_done.exists, 10), "the 1 MB written after the guard had gone did not finish")
        self.assertIsNotNone(get_state(info["port"], info=info), "the server stopped answering once its guard had gone")
        later = self.guard(info, flags=("--own-board",))
        _, ready = later.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(ready["pid"], pid)
        later.send("quit")
        later.wait_event("stopped", STOP_WAIT + 5)
        later.wait_event("bye", 5)
        self.assertFalse(pid_alive(pid))
        self.assertFalse(err.exists(), "the error file outlived its server")

    def test_g21_cli_stop_while_owned(self):
        # facilitator stop on a board the guard started: the guard starts nothing,
        # says the board was stopped, and joins the board when it comes back
        info = self.fixture()
        run, pid = self.owned(info)
        before = len(run.names())
        said = self.run_cli(info, [
            "cli.cmd_stop(['stop'])",
            "print(json.dumps({'stopped': True}))",
        ])
        self.assertTrue(said["stopped"])
        self.assertFalse(pid_alive(pid))
        i_lost, _ = run.wait_event("lost", 10, after=before, mode="owned")
        i_refused, refused = run.wait_event("refused", START_WAIT + 10, after=i_lost, reason="board-stopped")
        self.assertEqual(refused["text"], "The board was stopped.")
        self.assertGreaterEqual(run.at(i_refused)[0] - run.at(i_lost)[0], START_WAIT - 1)
        self.assertNotIn("starting", run.names()[i_lost:], "the guard started the board again after a stop")
        again = self.cli_launch(info)
        _, ready = run.wait_event("ready", ATTACH_POLL * 3 + 5, after=i_refused, mode="attached")
        self.assertEqual(ready["pid"], again)
        self.assertNotIn("starting", run.names()[i_lost:])
        lost = [line for line in self.app_log(info) if line.get("kind") == "lost"]
        self.assertEqual(lost[-1].get("stopped"), True)

    def test_g22_attached_stopped_then_retry(self):
        # a board the guard joined, stopped with SIGTERM: its stop line says so, the
        # guard starts nothing until Try again
        info = self.fixture()
        server = fixtures.start_server(info)
        self.popens.append(server)
        run = self.guard(info)
        run.wait_event("ready", START_WAIT, mode="attached")
        self.assertTrue(fixtures.stop_server(server, info["port"]))
        i_lost, _ = run.wait_event("lost", ATTACH_POLL * (LOST_AFTER + 2), mode="attached")
        i_refused, _ = run.wait_event("refused", START_WAIT + 10, after=i_lost, reason="board-stopped")
        self.assertNotIn("starting", run.names()[i_lost:])
        run.send("retry")
        i_start, starting = run.wait_event("starting", 5, after=i_refused)
        self.pids.append(starting["pid"])
        _, ready = run.wait_event("ready", START_WAIT, after=i_start, mode="owned")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g23_board_elsewhere(self):
        # this folder's board running on a pair other than the guard's: refused with
        # where it is, and nothing started beside it
        info = self.fixture()
        other = fixtures.free_port_pair()
        while other in (info["port"] - 1, info["port"], info["port"] + 1):
            other = fixtures.free_port_pair()
        env = fixtures.server_env(info)
        env["FACILITATOR_TEST_PORT"] = str(other)
        server = fixtures.start_server(info, env)
        self.popens.append(server)
        self.ports.append(other)
        run = self.guard(info)
        _, refused = run.wait_event("refused", START_WAIT, reason="board-elsewhere")
        self.assertIn(f"port {other}", refused["text"])
        self.assertIn(f"port {info['port']}", refused["text"])
        self.assertNotIn("starting", run.names())

    def test_g24_log_folder_and_mode(self):
        # with no FACILITATOR_LOG_DIR the app log goes to the board's own data/logs,
        # readable only by this account, and nothing is made beside the checkout
        info = self.fixture()
        env = json.loads(Path(info["env_file"]).read_text())
        del env["FACILITATOR_LOG_DIR"]
        run, pid = self.owned(info, env=env)
        run.send("quit")
        run.wait_event("bye", STOP_WAIT + 5)
        logs = Path(info["board"]) / "data" / "logs"
        files = list(logs.glob("desktop-electron-*.log"))
        self.assertEqual(len(files), 1, list(logs.iterdir()))
        self.assertEqual(files[0].stat().st_mode & 0o777, 0o600)
        kinds = {line["kind"] for line in self.app_log(info, logs)}
        self.assertTrue({"probe", "start", "ready", "quit", "stopped"} <= kinds, kinds)
        self.assertEqual(list((Path(info["fixture"]) / "logs").glob("desktop-*.log")), [])
        self.assertFalse((Path(info["fixture"]) / "facilitator-internal").exists())

    def test_g25_errors_only(self):
        # FACILITATOR_LOG_LEVEL=error, the server's own rule: only error lines
        info = self.fixture()
        env = json.loads(Path(info["env_file"]).read_text())
        env["FACILITATOR_LOG_LEVEL"] = "error"
        self.sockets.append(listen_plain(info["port"] + 1))
        run = self.guard(info, env=env)
        run.wait_event("refused", START_WAIT, reason="bridge-port-held")
        run.send('log {"kind": "window", "event": "shown"}')
        run.send('log {"kind": "window", "event": "page-gone", "level": "error"}')
        run.send("quit")
        run.wait_event("bye", 5)
        lines = self.app_log(info)
        self.assertTrue(lines)
        self.assertEqual({line["level"] for line in lines}, {"error"})
        self.assertEqual(sorted(line["kind"] for line in lines), ["refused", "window"])

    def test_g26_unmoved_board(self):
        # a board whose files are still at the checkout's top: the server stays down
        # with its own sentence, and that is what the error page says (C1)
        info = self.fixture()
        (Path(info["board"]) / "state.json").write_text("{}\n")
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        _, refused = run.wait_event("refused", START_WAIT, reason="server-exited")
        self.assertIn("Run facilitator update", refused["text"])

    def test_g27_phone_link_on(self):
        # a checkout with a phone password: once the guard's server is up, the phone
        # link is put on as facilitator run puts it on, through the board's own
        # command and a stand-in Tailscale, and one bridge line says so
        info = self.fixture()
        board = Path(info["board"])
        fake = Path(info["fixture"]) / "fake-tailscale"
        fake.mkdir()
        connected = {"BackendState": "Running", "CertDomains": [TAILNET], "Self": {"DNSName": TAILNET + "."}}
        (fake / "status.json").write_text(json.dumps(connected))
        (fake / "serve.json").write_text("{}")
        (fake / "control.json").write_text("{}")
        tailscale = Path(info["fixture"]) / "fakebin" / "tailscale"
        shutil.copyfile(FAKE_TAILSCALE, tailscale)
        tailscale.chmod(0o755)
        env = json.loads(Path(info["env_file"]).read_text())
        env["TS_FAKE_DIR"] = str(fake)
        self.run_cli(info, [
            "sys.path.insert(0, str(cli.HERE))",
            "import bridge_auth",
            "bridge_auth.set_password('Fixture pass 1!')",
            "print(json.dumps({'set': bridge_auth.configured()}))",
        ])
        self.assertTrue((board / "data" / "bridge-auth.json").is_file())
        run, pid = self.owned(info, env=env)
        target = f"http://127.0.0.1:{info['port'] + 1}"

        def serving():
            try:
                return target in (fake / "serve.json").read_text()
            except OSError:
                return False
        self.assertTrue(wait_until(serving, 60), "the phone link was not put on")
        line = wait_until(lambda: next((l for l in self.app_log(info) if l.get("kind") == "bridge"), None), 30)
        self.assertEqual(line and line.get("outcome"), "on", line)
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        text = "".join(p.read_text() for p in (Path(info["fixture"]) / "logs").glob("desktop-*.log"))
        self.assertNotIn("tail0000", text, "the tailnet's name reached the app log")
        # quitting is about the server only (root Q1): the link is left as it was
        self.assertIn(target, (fake / "serve.json").read_text())

    def test_g28_phone_link_cannot_go_on(self):
        # with a password but a Tailscale that is not connected (the fixture's own
        # fake), the board still comes up and the bridge line says the link is off
        info = self.fixture()
        self.run_cli(info, [
            "sys.path.insert(0, str(cli.HERE))",
            "import bridge_auth",
            "bridge_auth.set_password('Fixture pass 1!')",
            "print(json.dumps({'set': bridge_auth.configured()}))",
        ])
        run, pid = self.owned(info)
        line = wait_until(lambda: next((l for l in self.app_log(info) if l.get("kind") == "bridge"), None), 30)
        self.assertEqual(line and line.get("outcome"), "off", line)
        self.assertEqual(line.get("level"), "error")
        self.assertIsNotNone(get_state(info["port"], info=info))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g29_fixture_never_opens_chrome(self):
        # the fixture's own safety, not the guard's: the board's Open in browser
        # writes to the run's open log, and fails without one; the command and
        # the server name no osascript, and the command no Chrome, at all
        info = self.fixture()
        for name, words in fixtures.NEVER_NAMED.items():
            text = (Path(info["board"]) / name).read_text()
            for word in words:
                self.assertNotIn(word, text, f"{name} names {word}")
        # and the server's Open in browser holds the real open of an address nowhere:
        # it would open the person's default browser
        self.assertNotIn("/usr/bin/open", (Path(info["board"]) / "app" / "server.py").read_text())
        server = fixtures.start_server(info)
        self.popens.append(server)
        origin = f"http://127.0.0.1:{info['port']}"
        req = urllib.request.Request(origin + "/open-in-browser", data=b"https://example.com/fixture-open",
                                     method="POST", headers={"Origin": origin, "Content-Type": "text/plain"})
        with urllib.request.urlopen(req, timeout=10) as got:
            self.assertEqual(got.status, 200)
        open_log = Path(info["fixture"]) / "open-log.txt"
        self.assertEqual(open_log.read_text().splitlines(), ["https://example.com/fixture-open"])
        self.assertTrue(fixtures.stop_server(server, info["port"]))
        # nor does the command open the Facilitator app: that is written to the open log too
        self.run_cli(info, ["cli.open_desktop_app('/nonexistent/Facilitator.app', False)", "print('{}')"])
        self.assertEqual(open_log.read_text().splitlines()[-1], "desktop-app=/nonexistent/Facilitator.app")
        self.run_cli(info, ["cli.open_desktop_app('/nonexistent/Facilitator.app', False, background=True)", "print('{}')"])
        self.assertEqual(open_log.read_text().splitlines()[-1], "desktop-app-background=/nonexistent/Facilitator.app")
        env = fixtures.server_env(info)
        del env["FACILITATOR_APP_OPEN_LOG"]
        server = fixtures.start_server(info, env)
        self.popens.append(server)
        req = urllib.request.Request(origin + "/open-in-browser", data=b"https://example.com/no-log",
                                     method="POST", headers={"Origin": origin, "Content-Type": "text/plain"})
        with self.assertRaises(urllib.error.HTTPError) as refused:
            urllib.request.urlopen(req, timeout=10)
        self.assertEqual(refused.exception.code, 502)
        self.assertNotIn("no-log", open_log.read_text())

    # ---- the app owns the board (--own-board, --may-move) ---------------------

    def test_g30_adopt_and_stop_at_quit(self):
        # a board started the old way (facilitator run) is adopted as it is, the
        # same process, and Quit stops it as the CLI would: one SIGTERM
        info = self.fixture()
        pid = self.cli_launch(info)
        run = self.guard(info, flags=("--own-board",))
        _, ready = run.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(ready["pid"], pid)
        self.assertTrue(ready["verified"])
        self.assertNotIn("starting", run.names())
        self.assertTrue(any(line.get("kind") == "adopt" for line in self.app_log(info)))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g31_unreadable_listener_attached_not_adopted(self):
        # a listener answering as a board whose process cannot be read back (the
        # command's process_identity answers None, as G1 edits the command) is only
        # attached, and survives Quit
        info = self.fixture()
        pid = self.cli_launch(info)
        path = cli_path(info)
        path.write_text(path.read_text().replace("def process_identity(pid):",
                                                 "def process_identity(pid):\n    return None\n\n\n"
                                                 "def process_identity_unread(pid):", 1))
        run = self.guard(info, flags=("--own-board",))
        _, ready = run.wait_event("ready", START_WAIT, mode="attached")
        self.assertFalse(ready["verified"])
        run.send("quit")
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(5), 0)
        self.assertNotIn("stopping", run.names())
        self.assertTrue(pid_alive(pid))
        self.assertIsNotNone(get_state(info["port"], info=info), "the attached board stopped answering after quit")

    def test_g32_app_dies_board_stays(self):
        # the end of input with no quit: the app died. the guard says nothing more,
        # ends with 0, leaves the board running, and the record names no app; the
        # next guard adopts the same board
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        before = len(run.names())
        run.close_input()
        self.assertEqual(run.wait_exit(10), 0)
        self.assertEqual(run.names()[before:], [], "the guard spoke after its app was gone")
        self.assertTrue(any(line.get("kind") == "orphaned" for line in self.app_log(info)))
        self.assertTrue(pid_alive(pid))
        self.assertIsNotNone(get_state(info["port"], info=info))
        record, mode = self.record(info)
        self.assertEqual(record, {"engine": "electron", "bundle": None})
        self.assertEqual(mode, 0o600)
        later = self.guard(info, flags=("--own-board",))
        _, ready = later.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(ready["pid"], pid)
        later.send("quit")
        self.expect_graceful_stop(info, later, pid)

    def test_g33_restart_signal_while_owned(self):
        # SIGUSR1, facilitator restart through the app: a new server, the guard's
        # own, and never two listeners on the port
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        cli = self.cli(info)
        before = len(run.names())
        run.proc.send_signal(signal.SIGUSR1)
        most = 0
        deadline = time.monotonic() + STOP_WAIT + START_WAIT
        ready = None
        while time.monotonic() < deadline:
            most = max(most, len(cli.listener_pids(info["port"]) or ()))
            found = [e for _, e in run.events[before:] if e["event"] == "ready"]
            if found:
                ready = found[0]
                break
            time.sleep(0.05)
        self.assertIsNotNone(ready, f"no ready after SIGUSR1: {run.names()[before:]}")
        self.assertEqual(ready["mode"], "owned")
        self.assertEqual(ready["why"], "restart")   # the app loads its page again at this ready
        self.assertNotEqual(ready["pid"], pid)
        self.pids.append(ready["pid"])
        self.assertFalse(pid_alive(pid))
        self.assertLessEqual(most, 1, "two listeners on the port at one sample")
        self.assertTrue(any(line.get("kind") == "restart" for line in self.app_log(info)))
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g34_restart_signal_while_adopted(self):
        # SIGUSR1 on an adopted board: it is stopped, and one of the guard's own
        # comes up in its place
        info = self.fixture()
        pid = self.cli_launch(info)
        run = self.guard(info, flags=("--own-board",))
        i_ready, first = run.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(first["why"], "launch")
        run.proc.send_signal(signal.SIGUSR1)
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=i_ready + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["why"], "restart")
        self.assertNotEqual(ready["pid"], pid)
        self.assertFalse(pid_alive(pid), "the adopted board was not stopped")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g35_quit_asked_signal(self):
        # SIGUSR2, facilitator stop through the app: the guard asks the app to quit
        # and stops nothing until the app's quit
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        run.proc.send_signal(signal.SIGUSR2)
        run.wait_event("quit-asked", 5)
        time.sleep(1)
        self.assertTrue(pid_alive(pid))
        self.assertIsNotNone(get_state(info["port"], info=info))
        self.assertNotIn("stopping", run.names())
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g36_record(self):
        # data/desktop-app.json: readable only by this account, the app's and the guard's pids with their
        # start times while it runs, none after bye, and the dead ones still named
        # after the guard is killed, which the CLI must read back before believing
        info = self.fixture()
        bundle = str(Path(info["fixture"]) / "Facilitator.app")
        run, pid = self.owned(info, flags=("--own-board", "--bundle", bundle))
        cli = self.cli(info)
        record, mode = self.record(info)
        self.assertEqual(mode, 0o600)
        self.assertEqual(set(record), {"engine", "bundle", "app_pid", "app_started", "guard_pid", "guard_started", "port",
                                       "board_pid"})
        self.assertEqual((record["engine"], record["bundle"], record["port"]), ("electron", bundle, info["port"]))
        self.assertEqual(record["board_pid"], pid, "the ready board's pid is not in the record")
        self.assertEqual(record["app_pid"], os.getpid())
        self.assertEqual(record["guard_pid"], run.proc.pid)
        self.assertEqual(tuple(record["app_started"]), cli.process_started(os.getpid()))
        self.assertEqual(tuple(record["guard_started"]), cli.process_started(run.proc.pid))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        record, mode = self.record(info)
        self.assertEqual(record, {"engine": "electron", "bundle": bundle})
        self.assertEqual(mode, 0o600)
        # a guard killed outright leaves the record naming it
        run, pid = self.owned(info, flags=("--own-board", "--bundle", bundle))
        guard_pid = run.proc.pid
        self.operator_runs(info)   # a guard killed mid-start would leave its operator unseen
        run.proc.kill()
        run.proc.wait(timeout=5)
        record, _ = self.record(info)
        self.assertEqual(record["guard_pid"], guard_pid)
        self.assertFalse(pid_alive(guard_pid))

    def test_g43_record_keeps_the_tools_the_install_recorded(self):
        # facilitator app install on a Uno board records node, npm and a signing
        # identity in the record; the guard rewrites the record whole while it runs
        # and after it ends, and keeps them, so a restart with no node on its PATH
        # can build Uno again. Anything else in the file is not kept.
        info = self.fixture()
        bundle = str(Path(info["fixture"]) / "Facilitator.app")
        path = Path(info["board"]) / "data" / guard_module.RECORD
        path.write_text(json.dumps({"engine": "electron", "bundle": bundle, "node": "/opt/n/node",
                                    "npm": "/opt/n/npm", "sign_identity": "Dev ID", "stray": 1}) + "\n")
        run, pid = self.owned(info, flags=("--own-board", "--bundle", bundle))
        record, mode = self.record(info)
        self.assertEqual(mode, 0o600)
        self.assertEqual((record["node"], record["npm"], record["sign_identity"]),
                         ("/opt/n/node", "/opt/n/npm", "Dev ID"))
        self.assertNotIn("stray", record)
        self.assertEqual(record["guard_pid"], run.proc.pid)
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        record, _ = self.record(info)
        self.assertEqual(record, {"engine": "electron", "bundle": bundle, "node": "/opt/n/node",
                                  "npm": "/opt/n/npm", "sign_identity": "Dev ID"})

    def test_g37_moved_off_a_held_pair(self):
        # with --may-move, something else on the pair moves the board to the next
        # free pair, as facilitator run does: the config says so, the server answers
        # there, and ready names it. without the flag, G8's refusal stands
        info = self.fixture()
        server = http.server.ThreadingHTTPServer(("127.0.0.1", info["port"]), ForeignHandler)
        self.http.append(server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        run = self.guard(info, flags=("--own-board", "--may-move"))
        _, moved = run.wait_event("moved", START_WAIT + 5)
        new = moved["to"]
        self.ports.append(new)
        self.assertEqual(moved["from"], info["port"])
        self.assertGreaterEqual(new, info["port"] + 2)
        self.assertNotIn("why", moved)
        config = json.loads((Path(info["board"]) / "data" / "run.config.json").read_text())
        self.assertEqual(config["port"], new)
        _, ready = run.wait_event("ready", START_WAIT, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["url"], f"http://127.0.0.1:{new}/")
        self.assertIsNotNone(get_state(new, info=info))
        self.assertEqual(self.cli(info).listener_pids(new + 1), {ready["pid"]})
        record, _ = self.record(info)
        self.assertEqual(record["port"], new)
        run.send("quit")
        run.wait_event("stopped", STOP_WAIT + 2)
        run.wait_event("bye", 5)
        self.assertFalse(pid_alive(ready["pid"]))

    def test_g38_board_elsewhere_adopted(self):
        # this folder's board on the pair server.lock names: adopted there, and the
        # config brought to it
        info = self.fixture()
        other = fixtures.free_port_pair()
        while other in (info["port"] - 1, info["port"], info["port"] + 1):
            other = fixtures.free_port_pair()
        env = fixtures.server_env(info)
        env["FACILITATOR_TEST_PORT"] = str(other)
        pid = self.cli_launch(info, port=other, env=env)
        self.ports.append(other)
        run = self.guard(info, flags=("--own-board", "--may-move"))
        _, moved = run.wait_event("moved", START_WAIT)
        self.assertEqual((moved["from"], moved["to"], moved["why"]), (info["port"], other, "elsewhere"))
        _, ready = run.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(ready["pid"], pid)
        self.assertEqual(ready["url"], f"http://127.0.0.1:{other}/")
        config = json.loads((Path(info["board"]) / "data" / "run.config.json").read_text())
        self.assertEqual(config["port"], other)
        self.assertNotIn("starting", run.names())
        run.send("quit")
        run.wait_event("stopped", STOP_WAIT + 2)
        run.wait_event("bye", 5)
        self.assertFalse(pid_alive(pid))

    def test_g39_replace_asked_signal(self):
        # SIGINFO, facilitator restart bringing in a new copy of the app: the guard
        # asks the app to close and stops nothing
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        run.proc.send_signal(signal.SIGINFO)
        run.wait_event("replace-asked", 5)
        time.sleep(1)
        self.assertTrue(pid_alive(pid))
        self.assertIsNotNone(get_state(info["port"], info=info))
        self.assertNotIn("stopping", run.names())
        self.assertTrue(any(line.get("kind") == "replace-asked" for line in self.app_log(info)))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g40_detach_leaves_the_board_for_a_new_copy(self):
        # detach, as the app closes for a new copy of itself: bye with no stop, exit
        # 0, the board running on both ports, the record naming no app; the next
        # guard adopts the same board. without --own-board, detach is quit
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        before = len(run.names())
        run.send("detach")
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(10), 0)
        self.assertEqual(run.names()[before:], ["bye"])
        self.assertTrue(any(line.get("kind") == "detached" and line.get("pid") == pid for line in self.app_log(info)))
        self.assertTrue(pid_alive(pid))
        self.assertIsNotNone(get_state(info["port"], info=info))
        self.assertEqual(self.cli(info).listener_pids(info["port"] + 1), {pid})
        record, _ = self.record(info)
        self.assertEqual(record, {"engine": "electron", "bundle": None})
        later = self.guard(info, flags=("--own-board",))
        _, ready = later.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(ready["pid"], pid)
        self.assertEqual(self.record(info)[0]["board_pid"], pid)
        later.send("quit")
        self.expect_graceful_stop(info, later, pid)
        plain, pid = self.owned(info)
        plain.send("detach")
        self.expect_graceful_stop(info, plain, pid)

    def test_g42_lock_fixture_asks_for_the_key(self):
        # a fixture made with the lock option asks for the agent key on its own port:
        # /state without it is refused, with it the board answers
        info = self.fixture(lock=True)
        self.assertEqual(json.loads((Path(info["fixture"]) / "env.json").read_text())["FACILITATOR_TEST_LOCK"], "1")
        server = fixtures.start_server(info)
        self.popens.append(server)
        url = f"http://127.0.0.1:{info['port']}/state"
        with self.assertRaises(urllib.error.HTTPError) as refused:
            urllib.request.urlopen(url, timeout=5)
        self.assertEqual(refused.exception.code, 401)
        keyed = urllib.request.Request(url, headers=fixtures.key_headers(info["board"]))
        self.assertTrue(keyed.headers, "the fixture's board made no agent key")
        with urllib.request.urlopen(keyed, timeout=5) as got:
            self.assertEqual(got.status, 200)
        self.assertTrue(fixtures.stop_server(server, info["port"]))

    def test_g45_key_turned_away(self):
        # this folder's own server, up, that turns the agent key away (data/agent.key
        # removed after it started): refused at once as key-refused, in the page's own
        # sentence for it, not as "did not answer within N seconds"
        info = self.fixture(lock=True)
        pid = self.cli_launch(info)
        (Path(info["board"]) / "data" / "agent.key").unlink()
        run = self.guard(info)
        started = time.monotonic()
        _, refused = run.wait_event("refused", START_WAIT, reason="key-refused")
        self.assertLess(time.monotonic() - started, START_WAIT / 2)
        self.assertEqual(refused["text"], f"The board on port {info['port']} is running but turned away this "
                                          "folder's key (data/agent.key), which was removed or changed while it ran. "
                                          "Run facilitator restart to give it a new one.")
        self.assertNotIn("within", refused["text"])
        self.assertNotIn("starting", run.names())
        self.assertTrue(pid_alive(pid))

    def test_g44_pass_for_the_app_window(self):
        # the app's way through the board's lock: `pass` has the board's command make a
        # window cookie's value, its hash added to data/window-keys.json, and the guard
        # hands it to the app on its output alone, with the port whose cookie name it
        # goes under; the board, started before the pass, lets that cookie in.
        # `pass <hash>` lets the app's old cookie go; anything else after pass lets
        # nothing go. The log says what came of each and never holds a pass or a hash
        info = self.fixture(lock=True)
        run, _ = self.owned(info, flags=("--own-board",))
        keys_file = Path(info["board"]) / "data" / "window-keys.json"

        def held():
            return [k["hash"] for k in json.loads(keys_file.read_text())["keys"]]

        def digest(value):
            return hashlib.sha256(value.encode("latin-1")).hexdigest()

        run.send("pass")
        at, first = run.wait_event("pass", 10)
        self.assertEqual(first["port"], info["port"])
        self.assertRegex(first.get("value") or "", r"^[A-Za-z0-9_-]{43}$")
        self.assertEqual(held(), [digest(first["value"])])
        self.assertEqual(keys_file.stat().st_mode & 0o777, 0o600)
        url = f"http://127.0.0.1:{info['port']}/state"
        for value, status in ((first["value"], 200), ("made-up-" + first["value"][8:], 401)):
            cookie = {"Cookie": f"facilitator_window_{info['port']}={value}"}
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=cookie), timeout=5) as got:
                    answered = got.status
            except urllib.error.HTTPError as refused:
                answered = refused.code
            self.assertEqual(answered, status, value == first["value"] and "the pass did not open the board"
                             or "a made-up cookie opened the board")
        run.send("pass " + digest(first["value"]))
        at, second = run.wait_event("pass", 10, after=at + 1)
        self.assertNotEqual(second["value"], first["value"])
        self.assertEqual(held(), [digest(second["value"])])
        run.send("pass not-a-hash")
        _, third = run.wait_event("pass", 10, after=at + 1)
        self.assertEqual(held(), [digest(second["value"]), digest(third["value"])])
        lines = [line for line in self.app_log(info) if line.get("kind") == "pass"]
        self.assertEqual([line.get("outcome") for line in lines], ["made", "made", "made"])
        logged = "".join(path.read_text() for path in (Path(info["fixture"]) / "logs").glob("*.log"))
        for given in (first, second, third):
            self.assertNotIn(given["value"], logged)
            self.assertNotIn(digest(given["value"]), logged)

    def test_g41_calm_tries_after_a_server_that_stops(self):
        # a server that stops while starting: Try again pressed five times at once
        # starts it once, no sooner than RETRY_GAP after the last start; the guard
        # tries again by itself AGAIN_FIRST after a refusal, and twice as long after
        # its own try fails. the refusal says when (again_in), and so does the log
        info = self.fixture()
        self.standin(info, "import sys\nsys.stderr.write('Cannot inspect Tailscale Serve.\\n')\nsys.exit(1)\n")
        run = self.guard(info)
        i_first, first = run.wait_event("starting", 10)
        self.pids.append(first["pid"])
        i_refused, refused = run.wait_event("refused", 10, after=i_first, reason="server-exited")
        self.assertEqual(refused["again_in"], guard_module.AGAIN_FIRST)
        self.assertIn("Cannot inspect Tailscale Serve.", refused["text"])
        for _ in range(5):
            run.send("retry")
        i_start, starting = run.wait_event("starting", guard_module.RETRY_GAP + 5, after=i_refused)
        self.pids.append(starting["pid"])
        self.assertGreaterEqual(run.at(i_start)[0] - run.at(i_first)[0], guard_module.RETRY_GAP - 0.3,
                                "Try again started the server sooner than RETRY_GAP after the last start")
        i_asked, asked = run.wait_event("refused", 10, after=i_start, reason="server-exited")
        self.assertEqual(asked["again_in"], guard_module.AGAIN_FIRST)
        time.sleep(guard_module.RETRY_GAP + 1)
        self.assertEqual(run.names().count("starting"), 2, "the held presses started the server more than once")
        i_calm, calm = run.wait_event("starting", guard_module.AGAIN_FIRST + 5, after=i_asked)
        self.pids.append(calm["pid"])
        waited = run.at(i_calm)[0] - run.at(i_asked)[0]
        self.assertGreaterEqual(waited, guard_module.AGAIN_FIRST - 0.5, "the guard's own try came too soon")
        _, again = run.wait_event("refused", 10, after=i_calm, reason="server-exited")
        self.assertEqual(again["again_in"], guard_module.AGAIN_FIRST * 2)
        run.send("quit")
        run.wait_event("bye", 5)
        lines = self.app_log(info)
        self.assertEqual([line["why"] for line in lines if line["kind"] == "probe"], ["launch", "retry", "again"])
        held = [line for line in lines if line["kind"] == "retry"]
        self.assertEqual(len(held), 1)
        self.assertLessEqual(held[0]["held_ms"], guard_module.RETRY_GAP * 1000)
        self.assertEqual([line.get("again_in") for line in lines if line["kind"] == "refused"],
                         [guard_module.AGAIN_FIRST, guard_module.AGAIN_FIRST, guard_module.AGAIN_FIRST * 2])

    def test_g46_operator_starts_with_the_board_and_quit_stops_it_after(self):
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        operator = self.operator_runs(info)
        folder = Path(info["board"]) / "data" / "operator"
        self.assertEqual(oct(folder.stat().st_mode & 0o777), "0o700")
        self.assertEqual(json.loads((folder / "mac.json").read_text())["board"], f"http://127.0.0.1:{info['port']}")
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5), "Quit left the operator running")
        outcomes = [line.get("outcome") for line in self.app_log(info) if line.get("kind") == "operator"]
        self.assertEqual(outcomes, ["running", "stopped"])

    def test_g47_detach_leaves_the_operator(self):
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        operator = self.operator_runs(info)
        run.send("detach")
        run.wait_event("bye", 5)
        self.assertEqual(run.wait_exit(10), 0)
        time.sleep(1)
        self.assertTrue(pid_alive(operator))
        # the next copy of the app adopts the board and finds the same operator
        later = self.guard(info, flags=("--own-board",))
        later.wait_event("ready", START_WAIT, mode="adopted")
        time.sleep(2)
        self.assertEqual(self.operator_pid(info), operator)
        later.send("quit")
        later.wait_event("bye", STOP_WAIT + 5)
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5))

    def test_g48_app_crash_leaves_the_operator(self):
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        operator = self.operator_runs(info)
        run.close_input()
        self.assertEqual(run.wait_exit(10), 0)
        time.sleep(1)
        self.assertTrue(pid_alive(operator))
        self.assertTrue(pid_alive(pid))
        later = self.guard(info, flags=("--own-board",))
        later.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(self.operator_pid(info), operator)
        later.send("quit")
        later.wait_event("bye", STOP_WAIT + 5)
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5))

    def test_g49_board_restart_leaves_the_operator(self):
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        operator = self.operator_runs(info)
        before = len(run.names())
        run.proc.send_signal(signal.SIGUSR1)
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT, after=before, mode="owned")
        self.pids.append(ready["pid"])
        self.assertNotEqual(ready["pid"], pid)
        time.sleep(1)
        self.assertTrue(pid_alive(operator))
        self.assertEqual(self.operator_pid(info), operator)
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5))

    def test_g51_the_operator_is_told_of_no_agent_host_in_any_layout(self):
        info = self.fixture()
        board = Path(info["board"])
        run, pid = self.owned(info, flags=("--own-board",))
        operator = self.operator_runs(info)
        mac = json.loads((board / "data" / "operator" / "mac.json").read_text())
        self.assertEqual(sorted(mac), ["board", "key"])
        self.assertFalse(hasattr(self.cli(info), "agent_host_socket"))
        seen = subprocess.run(["/bin/ps", "eww", "-o", "command=", "-p", str(operator)], capture_output=True, text=True)
        self.assertNotIn("FACILITATOR_AGENT_HOST", seen.stdout, "the guard passes the operator nothing of a host")
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5))
        # a clone run with no app (facilitator run): the board's command alone
        cli = self.cli(info)
        cli.operator_set_up(info["port"])
        self.assertEqual(sorted(json.loads((board / "data" / "operator" / "mac.json").read_text())), ["board", "key"])
        # the Tauri app's guard tells it nothing either
        later = self.guard(info, engine="tauri", flags=("--own-board",))
        _, ready = later.wait_event("ready", START_WAIT + 2)
        self.pids.append(ready["pid"])
        operator = self.operator_runs(info)
        self.assertEqual(sorted(json.loads((board / "data" / "operator" / "mac.json").read_text())), ["board", "key"])
        later.send("quit")
        later.wait_event("bye", STOP_WAIT + 5)
        self.assertTrue(wait_until(lambda: not pid_alive(operator), 5))

    def test_g52_quit_starts_the_operators_stop_before_the_boards_stop_ends_and_waits_for_both(self):
        """The agents the operator keeps end only with it, which takes seconds: Quit starts its stop first, on a
        thread of its own, beside the board's, so both end inside the app's wait (12 seconds)."""
        guard = object.__new__(guard_module.Guard)
        events = []
        mark = lambda what: events.append((what, time.monotonic()))
        guard.log = lambda *args, **kwargs: None
        guard.emit = lambda name, **kwargs: mark("emit " + name)
        guard.mode_now = lambda: "owned"
        guard.child = object()
        guard.state = "owned"
        guard.adopted = None
        guard.quitting = False
        guard.write_record = lambda **kwargs: mark("record")

        def stop_board():
            mark("board stop began")
            time.sleep(0.6)
            mark("board stop ended")
            return True, True, 600

        def stop_operator():
            mark("operator stop began")
            time.sleep(1.2)
            mark("operator stop ended")

        guard.stop_board, guard.stop_operator = stop_board, stop_operator
        guard.do_quit("test")
        names = [name for name, _ in events]
        at = dict(events)
        self.assertLess(at["operator stop began"], at["board stop ended"], names)
        self.assertLess(at["board stop ended"], at["operator stop ended"], "both ran beside each other: " + str(names))
        self.assertLess(at["operator stop ended"], at["emit bye"], "Quit says bye once the operator has stopped too")
        self.assertTrue(guard.quitting, "no operator is started once Quit began")
        self.assertEqual(names[-2:], ["record", "emit bye"])

    def test_g50_no_operator_without_own_board(self):
        info = self.fixture()
        run, pid = self.owned(info)
        time.sleep(3)
        self.assertEqual(self.operator_pid(info), 0)
        self.assertFalse((Path(info["board"]) / "data" / "operator").exists())
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    # ---- the window's gate: stopping before a stop, and the wait for the app's word ----

    def gate_lines(self, info):
        return [line for line in self.app_log(info) if line.get("kind") == "gate"]

    def test_g53_restart_says_stopping_before_the_board_ends_and_waits_for_gated(self):
        # with --gate a restart says stopping, leaves the board running until the
        # app's `gated` line comes, and then stops it: the app's window stops sending
        # to the board's address in that time, so nothing of it reaches a program that
        # takes the port once the board is down
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board", "--gate"))
        before = len(run.names())
        run.proc.send_signal(signal.SIGUSR1)
        at, _ = run.wait_event("stopping", 5, after=before)
        self.assertTrue(pid_alive(pid), "the board was stopped before the app could answer stopping")
        self.assertEqual(self.gate_lines(info), [], "the guard did not wait")
        run.send("gated")
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=at + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["why"], "restart")
        self.assertNotEqual(ready["pid"], pid)
        self.assertFalse(pid_alive(pid))
        self.assertEqual([line.get("heard") for line in self.gate_lines(info)], [True])
        self.assertLess(at, run.names().index("ready", at + 1), "stopping came after the board was ready again")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g54_restart_goes_on_after_the_bound_without_the_apps_word(self):
        # an app that never answers stopping costs a restart GATE_WAIT and no more
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board", "--gate"))
        before = len(run.names())
        began = time.monotonic()
        run.proc.send_signal(signal.SIGUSR1)
        at, _ = run.wait_event("stopping", 5, after=before)
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=at + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["why"], "restart")
        self.assertFalse(pid_alive(pid))
        self.assertEqual([line.get("heard") for line in self.gate_lines(info)], [False])
        stopped_at = run.at(at)[0]
        self.assertGreaterEqual(run.at(run.names().index("ready", at + 1))[0] - stopped_at, guard_module.GATE_WAIT,
                                "the guard started the board again inside the bound")
        self.assertLess(stopped_at - began, STOP_WAIT)
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g55_without_the_flag_a_restart_says_stopping_and_waits_for_nothing(self):
        # an app that does not pass --gate (an older build, the Tauri copy) is told
        # stopping, and its restart goes on at once; its `gated` line, if it sent
        # one, changes nothing
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board",))
        before = len(run.names())
        run.proc.send_signal(signal.SIGUSR1)
        at, _ = run.wait_event("stopping", 5, after=before)
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=at + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["why"], "restart")
        self.assertFalse(pid_alive(pid))
        self.assertEqual(self.gate_lines(info), [])
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g56_try_again_says_stopping_and_waits_for_gated(self):
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board", "--gate"))
        before = len(run.names())
        run.send("retry")
        at, _ = run.wait_event("stopping", STOP_WAIT, after=before)
        self.assertTrue(pid_alive(pid), "the board was stopped before the app could answer stopping")
        run.send("gated")
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=at + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertEqual(ready["why"], "retry")
        self.assertNotEqual(ready["pid"], pid)
        self.assertEqual([line.get("heard") for line in self.gate_lines(info)], [True])
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g57_restart_of_an_adopted_board_says_stopping(self):
        info = self.fixture()
        pid = self.cli_launch(info)
        run = self.guard(info, flags=("--own-board", "--gate"))
        i_ready, first = run.wait_event("ready", START_WAIT, mode="adopted")
        self.assertEqual(first["pid"], pid)
        run.proc.send_signal(signal.SIGUSR1)
        at, _ = run.wait_event("stopping", 5, after=i_ready + 1)
        self.assertTrue(pid_alive(pid), "the board was stopped before the app could answer stopping")
        run.send("gated")
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=at + 1, mode="owned")
        self.pids.append(ready["pid"])
        self.assertNotEqual(ready["pid"], pid)
        self.assertFalse(pid_alive(pid))
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])

    def test_g58_quit_says_stopping_and_waits_for_nothing(self):
        # the app is closing at a quit: its `gated` is not waited for, and the stop
        # begins at once
        info = self.fixture()
        run, pid = self.owned(info, flags=("--own-board", "--gate"))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)
        self.assertEqual(self.gate_lines(info), [])

    def test_g59_gate_goes_with_own_board(self):
        info = self.fixture()
        run = self.guard(info, flags=("--gate",))
        self.assertNotEqual(run.wait_exit(10), 0)
        self.assertIn(b"--gate", run.stderr or b"")

    def test_g60_a_window_pass_does_not_outlive_a_restart(self):
        # a pass made before a restart is let go by the board's next start, and a
        # pass the guard makes after it opens the new board
        info = self.fixture(lock=True)
        run, pid = self.owned(info, flags=("--own-board", "--gate"))
        run.send("pass")
        at, first = run.wait_event("pass", 10)
        url = f"http://127.0.0.1:{info['port']}/state"

        def answer(value):
            cookie = {"Cookie": f"facilitator_window_{info['port']}={value}"}
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=cookie), timeout=5) as got:
                    return got.status
            except urllib.error.HTTPError as refused:
                return refused.code
        self.assertEqual(answer(first["value"]), 200)
        run.proc.send_signal(signal.SIGUSR1)
        stopping, _ = run.wait_event("stopping", 5, after=at + 1)
        run.send("gated")
        _, ready = run.wait_event("ready", STOP_WAIT + START_WAIT + 2, after=stopping + 1, mode="owned")
        self.pids.append(ready["pid"])
        keys_file = Path(info["board"]) / "data" / "window-keys.json"
        self.assertEqual(json.loads(keys_file.read_text()), {"keys": []})
        run.send("pass " + hashlib.sha256(first["value"].encode("latin-1")).hexdigest())
        _, second = run.wait_event("pass", 10, after=stopping + 1)
        self.assertNotEqual(second["value"], first["value"])
        self.assertEqual(answer(second["value"]), 200)
        self.assertEqual(answer(first["value"]), 401, "a pass made before the restart opened the new board")
        run.send("quit")
        self.expect_graceful_stop(info, run, ready["pid"])


if __name__ == "__main__":
    unittest.main()
