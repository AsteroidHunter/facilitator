"""The board guard's cases G1 to G20 (root plan, Testing Strategy), G21 to G28 for
what the board learned since: its folder layout, a stop someone asked for, a board
on another pair, its own log folder and level, and the phone link; and G29 for the
fixture's own promise that nothing in it opens or asks Chrome.

Each case builds its own fixture board on a free port pair (never 8877), starts the
guard the way an app does, reads its events, and removes the fixture afterwards.
Stand-in servers are small Python files written over the fixture's app/server.py.
The cases stop only what they started: the guard, and servers started by the guard,
by the fixture CLI or by the case itself, each by the pid read back for it.

    <worktree>/data/.venv/bin/python3 -m unittest discover desktop/shared/tests
"""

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


def get_state(port, timeout=2.0):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/state", timeout=timeout) as got:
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

    def __init__(self, info, engine="electron", env=None):
        self.info = info
        env = json.loads(Path(info["env_file"]).read_text()) if env is None else env
        board = Path(info["board"])
        self.proc = subprocess.Popen(
            [python_of(info), str(GUARD), "--checkout", str(board),
             "--port", str(info["port"]), "--engine", engine],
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
    def fixture(self, port=None):
        info = fixtures.build(port)
        self.infos.append(info)
        return info

    def guard(self, info, env=None):
        run = GuardRun(info, env=env)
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

    def owned(self, info, env=None):
        run = self.guard(info, env=env)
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

    def cli_launch(self, info):
        """A server started through the fixture CLI's own ensure_server, as
        app/tests/cli-launch.test.cjs does; returns its pid."""
        started = self.run_cli(info, [
            "started = {}",
            "real_popen = cli.subprocess.Popen",
            "def popen(argv, **kw):",
            "    child = real_popen(argv, **kw)",
            "    started['pid'] = child.pid",
            "    return child",
            "cli.subprocess.Popen = popen",
            f"cli.ensure_server({info['port']}, False)",
            "print(json.dumps(started))",
        ])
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
        "FACILITATOR_APP_OPEN_LOG", "FACILITATOR_FAKE_TAILSCALE_APP", "FACILITATOR_POSTHOG_ENDPOINT")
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
        self.assertIsNotNone(get_state(info["port"]), "the attached board stopped answering after quit")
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

    def test_g10_server_exited(self):
        info = self.fixture()
        (Path(info["board"]) / "app" / "bridge_gate.py").unlink()
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        self.pids.append(starting["pid"])
        _, refused = run.wait_event("refused", START_WAIT, reason="server-exited")
        self.assertIn("Phone bridge component bridge_gate.py is missing", refused["text"])

    def test_g11_cli_restart_while_owned(self):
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
            "cli.chrome_page_urls = lambda: None",
            "opened = []",
            "cli.open_app = lambda cfg, dry: opened.append(dry)",
            "cli.cmd_restart(['restart'])",
            "print(json.dumps({'opened': opened}))",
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
        self.assertEqual(json.loads(out.strip().splitlines()[-1])["opened"], [])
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
        for key in ("FACILITATOR_LOG_DIR", "HOME", "FACILITATOR_TEST_PORT",
                    "FACILITATOR_APP_OPEN_LOG", "FACILITATOR_FAKE_TAILSCALE_APP", "FACILITATOR_POSTHOG_ENDPOINT"):
            self.assertEqual(seen[key], env[key], key)

    def test_g16_log_lines(self):
        info = self.fixture()
        run, pid = self.owned(info)
        marker = "guard-marker-" + uuid.uuid4().hex
        run.send('log {"kind": "window", "event": "shown", "w": 1000, "h": 964}')
        run.send('log {"kind": "usable", "trigger": "launch", "ms": 1234, "epoch_ms": 1790000000000}')
        run.send('log {"kind": "window", "event": "page-gone", "level": "error", "ts": "forged", "src": "forged"}')
        req = urllib.request.Request(f"http://127.0.0.1:{info['port']}/send?box=0", data=marker.encode(), method="POST")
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
        info = self.fixture()
        flooded = Path(info["board"]) / "flooded.txt"
        after = "\n".join([
            "def stop(signum, frame):",
            "    sys.stderr.write('stand-in stopping: tail marker\\n'); sys.stderr.flush(); os._exit(3)",
            "signal.signal(signal.SIGTERM, stop)",
            "line = ('x' * 1023 + '\\n').encode()",
            "for _ in range(1024):",
            "    sys.stderr.buffer.write(line)",
            "sys.stderr.buffer.flush()",
            f"open({str(flooded)!r}, 'w').write('done')",
        ])
        self.standin(info, STANDIN_BOARD_HTTP.format(prelude="", body='{"stand-in": True}', after=after))
        run = self.guard(info)
        _, starting = run.wait_event("starting", 10)
        pid = starting["pid"]
        self.pids.append(pid)
        self.assertTrue(wait_until(flooded.exists, 10), "the 1 MB write to standard error did not finish")
        self.assertIsNotNone(get_state(info["port"]), "the stand-in stopped answering after the write")
        os.kill(pid, signal.SIGTERM)
        _, refused = run.wait_event("refused", 10, reason="server-exited")
        self.assertLessEqual(len(refused["text"].encode()), 4096)
        self.assertIn("tail marker", refused["text"])

    def test_g21_cli_stop_while_owned(self):
        # facilitator stop on a board the guard started: the guard starts nothing,
        # says the board was stopped, and joins the board when it comes back
        info = self.fixture()
        run, pid = self.owned(info)
        before = len(run.names())
        said = self.run_cli(info, [
            "cli.chrome_windows = lambda: None",
            "cli.close_board_windows = lambda cfg, port: []",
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
        # owner-only, and nothing is made beside the checkout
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
        self.assertIsNotNone(get_state(info["port"]))
        run.send("quit")
        self.expect_graceful_stop(info, run, pid)

    def test_g29_fixture_never_opens_chrome(self):
        # the fixture's own safety, not the guard's: the board's Open in browser
        # writes to the run's open log, and fails without one; the command neither
        # opens a Chrome window nor asks Chrome which pages it shows
        info = self.fixture()
        server = fixtures.start_server(info)
        self.popens.append(server)
        origin = f"http://127.0.0.1:{info['port']}"
        req = urllib.request.Request(origin + "/open-in-browser", data=b"https://example.com/fixture-open",
                                     method="POST", headers={"Origin": origin, "Content-Type": "text/plain"})
        with urllib.request.urlopen(req, timeout=10) as got:
            self.assertEqual(got.status, 200)
        open_log = Path(info["fixture"]) / "open-log.txt"
        self.assertEqual(open_log.read_text().splitlines(), ["https://example.com/fixture-open"])
        said = self.run_cli(info, [
            f"cli.open_app({{'port': {info['port']}}}, False)",
            "print(json.dumps({'pages': cli.chrome_page_urls(), 'windows': cli.chrome_windows()}))",
        ])
        self.assertEqual(said, {"pages": None, "windows": None})
        self.assertEqual(open_log.read_text().splitlines()[-1], f"--app={origin}")
        self.assertTrue(fixtures.stop_server(server, info["port"]))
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


if __name__ == "__main__":
    unittest.main()
