"""The board's private connection, a Unix socket (step 9.2 of the distributed board plan, and the Mac's own use of it).

The board listens on data/run/board.sock as well as on its ports, in a folder only the account that owns the board can enter.
It is on for every board the app or the command starts, made when it can; run.config.json's "unix_socket" says a plain true to
demand it (a board that cannot make it stays down) or false to leave it off, and a copy board has it off unless the file
says true.

  module      the folder (mode 0700, taken back to it when wider, refused when it is a link, a file or another account's) and the
              socket (mode 0600); a socket left by a killed board is replaced, a live one, a file that is not a socket and a path
              too long for a socket's name are refused; close removes the file only if it is still the one this listener made
  policy      server.py's rule for when a start makes it, what a start that cannot make it does (runs on its ports and says why,
              or, when it was demanded, stays down), and the key file's text with its path quoted for curl
  off         a copy board with no setting, a false one or a typo makes no run folder and no socket, and answers as before
  on          a copy board with the setting: the folder and the file, their modes, the answers over the socket the same as over the
              port (readings, a same-origin page's write, the same refusals), the board's own key checks kept with its lock on,
              the file gone when the board stops, a stale file from a kill replaced at the next start, and a board that cannot
              have the socket staying down and saying why; the key file names the socket and never the port; and an agent's
              curl while the board is stopped or killed sends nothing to a program that took the port

Nothing leaves this Mac and nothing listens on a network: a Unix socket is a file in the copy board's own folder. The classes that
bind a socket need a TMPDIR short enough for a socket's path (about 100 bytes) and skip with a plain reason when it is not.

    TMPDIR=<a short folder> python3 -m unittest tests/test_unix_socket.py
"""

import http.client
import importlib.util
import json
import os
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

import unix_socket  # noqa: E402
from scratch_board import ScratchBoard, WindowBoard, free_pair, until  # noqa: E402
from test_onboard_network import onboard, serves_on  # noqa: E402  (the skill's helper; a stand-in board on a Unix socket)

SCRATCH = Path(tempfile.mkdtemp(prefix="us-")).resolve()
# the deepest socket path a class here binds is a scratch board's, SCRATCH/lock-NN/board/data/run/board.sock: a TMPDIR too
# long for it (a worker's job folder is) skips those classes with a plain reason instead of failing them
ROOM = len(os.fsencode(SCRATCH / "lock-99" / "board" / "data" / "run" / "board.sock")) <= unix_socket.PATH_LIMIT
needs_room = unittest.skipUnless(ROOM, "TMPDIR is too long for a Unix socket's path")
needs_curl = unittest.skipUnless(shutil.which("curl"), "curl is not installed")


def tearDownModule():
    shutil.rmtree(SCRATCH, ignore_errors=True)


def load_server():
    """server.py loaded as a module, as test_startup_sound.py loads it, with its log in the scratch folder."""
    spec = importlib.util.spec_from_file_location("facilitator_server_unix_socket_test", HERE.parent / "server.py")
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(os.environ, {"FACILITATOR_LOG_DIR": str(SCRATCH / "server-logs")}):
        spec.loader.exec_module(module)
    return module


def mode(path):
    return stat.S_IMODE(os.lstat(path).st_mode)


class UnixHTTP(http.client.HTTPConnection):
    """HTTP over a Unix socket, with the Host header curl --unix-socket and Python's clients send: localhost."""

    def __init__(self, path, timeout=20):
        super().__init__("localhost", timeout=timeout)
        self.unix_path = path

    def connect(self):
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        sock.connect(self.unix_path)
        self.sock = sock


def over_socket(path, method, route, body=None, headers=None):
    """(status, JSON answer or None) for one call over the socket."""
    conn = UnixHTTP(path)
    try:
        conn.request(method, route, body=body.encode() if isinstance(body, str) else body, headers=headers or {})
        response = conn.getresponse()
        raw = response.read()
        try:
            return response.status, json.loads(raw)
        except ValueError:
            return response.status, None
    finally:
        conn.close()


def curl(key_file, port, method, route, body=None):
    """An agent's curl as the runbook writes the line: -K the board's key file, the address on the board's port, nothing else
    that says where to go. (exit code, HTTP status or None when nothing answered, the body, what curl said on stderr)"""
    args = ["curl", "-q", "-sS", "--max-time", "20", "-K", str(key_file), "-w", "\n%{http_code}", "-X", method]
    if body is not None:
        args += ["--data-binary", "@-"]
    done = subprocess.run(args + ["http://127.0.0.1:%d%s" % (port, route)], input=body, capture_output=True, text=True)
    text, _, status = done.stdout.rpartition("\n")
    return done.returncode, (int(status) or None) if status.isdigit() else None, text, done.stderr


def kill(board):
    """The board ended the way a crash ends it: no stop, so no cleanup."""
    board.proc.send_signal(signal.SIGKILL)
    board.proc.wait()
    board.proc.stderr.close()
    board.proc = None


class StandIn:
    """A program of another account that takes a TCP port: it answers nothing and counts every connection made to it and
    every byte sent. It waits for the port to be free when the board has not quite let go of it."""

    def __init__(self, port):
        self.connections, self.received = 0, b""
        self.server = socket.socket()
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        ends = time.monotonic() + 10
        while True:
            try:
                self.server.bind(("127.0.0.1", port))
                break
            except OSError:
                if time.monotonic() > ends:
                    raise
                time.sleep(0.1)
        self.server.listen(16)
        self.server.settimeout(0.1)
        self.done = threading.Event()
        self.thread = threading.Thread(target=self.serve, daemon=True)
        self.thread.start()

    def serve(self):
        while not self.done.is_set():
            self.take()

    def take(self):
        try:
            conn, _ = self.server.accept()
        except (socket.timeout, BlockingIOError):
            return False
        except OSError:
            self.done.set()
            return False
        self.connections += 1
        with conn:
            conn.settimeout(0.2)
            try:
                self.received += conn.recv(65536)
            except OSError:
                pass
        return True

    def close(self):
        """Let go of the port, after counting any connection still waiting to be taken."""
        if self.server.fileno() < 0:
            return
        self.done.set()
        self.thread.join(5)
        self.server.settimeout(0)
        while self.take():
            pass
        self.server.close()


@needs_room
class Module(unittest.TestCase):
    def setUp(self):
        self.data = Path(tempfile.mkdtemp(prefix="m-", dir=SCRATCH))
        self.addCleanup(shutil.rmtree, self.data, True)
        self.found = []

    def listen(self):
        found = unix_socket.listen(self.data)
        self.found.append(found)
        self.addCleanup(found.close)
        return found

    def test_only_a_plain_true_asks_for_it(self):
        self.assertTrue(unix_socket.wanted({"unix_socket": True}))
        for config in ({}, {"unix_socket": False}, {"unix_socket": "true"}, {"unix_socket": 1}, {"unix_socket": None},
                       {"unix_sockets": True}, None, [], "unix_socket"):
            self.assertFalse(unix_socket.wanted(config), config)

    def test_the_folder_is_the_accounts_alone_and_the_socket_too(self):
        found = self.listen()
        self.assertEqual(found.path, str(self.data / "run" / "board.sock"))
        self.assertEqual(mode(self.data / "run"), 0o700)
        self.assertEqual(mode(found.path), 0o600)
        self.assertTrue(stat.S_ISSOCK(os.lstat(found.path).st_mode))
        # it takes a connection
        with socket.socket(socket.AF_UNIX) as client:
            client.connect(found.path)

    def test_a_folder_with_a_wider_mode_is_taken_back_to_0700(self):
        (self.data / "run").mkdir(mode=0o755)
        os.chmod(self.data / "run", 0o755)
        self.listen()
        self.assertEqual(mode(self.data / "run"), 0o700)

    def test_a_link_in_place_of_the_folder_is_refused_and_followed_nowhere(self):
        elsewhere = self.data / "elsewhere"
        elsewhere.mkdir()
        os.symlink(elsewhere, self.data / "run")
        with self.assertRaises(unix_socket.UnixSocketError):
            unix_socket.listen(self.data)
        self.assertEqual(os.listdir(elsewhere), [], "a socket was made through the link")

    def test_a_file_in_place_of_the_folder_is_refused(self):
        (self.data / "run").write_text("not a folder")
        with self.assertRaisesRegex(unix_socket.UnixSocketError, "not a folder|could not be"):
            unix_socket.listen(self.data)
        self.assertEqual((self.data / "run").read_text(), "not a folder")

    def test_a_file_that_is_not_a_socket_is_refused_and_kept(self):
        (self.data / "run").mkdir(mode=0o700)
        (self.data / "run" / "board.sock").write_text("mine")
        with self.assertRaisesRegex(unix_socket.UnixSocketError, "not a socket"):
            unix_socket.listen(self.data)
        self.assertEqual((self.data / "run" / "board.sock").read_text(), "mine")

    def test_a_socket_something_still_answers_on_is_refused_and_kept(self):
        first = self.listen()
        with self.assertRaisesRegex(unix_socket.UnixSocketError, "already listening"):
            unix_socket.listen(self.data)
        with socket.socket(socket.AF_UNIX) as client:
            client.connect(first.path)        # the first board is untouched

    def test_a_socket_left_by_a_board_that_was_killed_is_replaced(self):
        (self.data / "run").mkdir(mode=0o700)
        left = socket.socket(socket.AF_UNIX)
        left.bind(str(self.data / "run" / "board.sock"))     # bound and never listened on, closed with the file left
        left.close()
        self.assertTrue((self.data / "run" / "board.sock").exists())
        found = self.listen()
        with socket.socket(socket.AF_UNIX) as client:
            client.connect(found.path)

    def test_close_removes_the_file_and_only_its_own(self):
        found = unix_socket.listen(self.data)
        found.close()
        self.assertFalse(os.path.lexists(found.path))
        found.close()                                  # twice is nothing
        # a file put in its place after this listener made it is not this listener's to remove
        again = unix_socket.listen(self.data)
        os.unlink(again.path)
        (self.data / "run" / "board.sock").write_text("another")
        again.close()
        self.assertEqual((self.data / "run" / "board.sock").read_text(), "another")

    def test_a_path_too_long_for_a_socket_is_refused_with_nothing_made(self):
        deep = self.data
        while len(os.fsencode(unix_socket.path_in(deep))) <= unix_socket.PATH_LIMIT:
            deep = deep / ("d" * 20)
        deep.mkdir(parents=True)
        with self.assertRaisesRegex(unix_socket.UnixSocketError, "longer than"):
            unix_socket.listen(deep)
        self.assertFalse((deep / "run").exists())


class Off(unittest.TestCase):
    def check(self, config):
        board = ScratchBoard(SCRATCH / ("off-" + str(abs(hash(json.dumps(config))) % 10**6)))
        self.addCleanup(board.stop)
        board.data.joinpath("run.config.json").write_text(json.dumps({"port": board.port, "lanes": [], **config}))
        board.start()
        self.assertEqual(board.call("GET", "/state")[0], 200)
        self.assertFalse((board.data / "run").exists(), "a run folder was made with the socket off")
        board.stop()
        self.assertFalse((board.data / "run").exists())

    def test_no_setting(self):
        self.check({})

    def test_false_and_what_is_not_a_plain_true(self):
        for value in (False, "true", 1):
            self.check({"unix_socket": value})


@needs_room
@needs_curl
class On(unittest.TestCase):
    def board(self, cls=ScratchBoard, name="on", config=None, pre=None):
        board = cls(SCRATCH / (name + "-" + str(len(os.listdir(SCRATCH)))))
        self.addCleanup(board.stop)
        board.data.joinpath("run.config.json").write_text(
            json.dumps({"port": board.port, "lanes": [], "unix_socket": True, **(config or {})}))
        if pre:
            pre(board)
        return board

    def sock_path(self, board):
        return str(board.data / "run" / "board.sock")

    def locked_board(self, name):
        """The board as the app starts it, with its lock on, so that a call is answered only when it carries the key."""
        board = self.board(WindowBoard, name)
        board.extra_env["FACILITATOR_TEST_LOCK"] = "1"
        return board

    def test_the_folder_and_the_file_are_the_accounts_alone(self):
        board = self.board()
        board.start()
        path = self.sock_path(board)
        self.assertEqual(mode(board.data / "run"), 0o700)
        self.assertEqual(mode(path), 0o600)
        self.assertTrue(stat.S_ISSOCK(os.lstat(path).st_mode))

    def test_a_reading_over_the_socket_is_the_one_over_the_port(self):
        board = self.board()
        board.start()
        status, over_port = board.call("GET", "/state")
        status_unix, over_unix = over_socket(self.sock_path(board), "GET", "/state")
        self.assertEqual((status, status_unix), (200, 200))
        self.assertEqual(over_unix["boxes"], over_port["boxes"])
        self.assertEqual(over_unix["rev"], over_port["rev"])

    def test_a_same_origin_write_over_the_socket_is_taken_as_the_pages_own(self):
        board = self.board()
        board.start()
        folder = board.home / "demo"
        folder.mkdir()
        path = self.sock_path(board)
        page = {"Host": "localhost", "Origin": "http://localhost", "Sec-Fetch-Site": "same-origin"}
        self.assertEqual(over_socket(path, "POST", "/trust", str(folder), page)[0], 200)
        status, made = over_socket(path, "POST", "/project?name=demo", str(folder), page)
        self.assertEqual(status, 200, made)
        self.assertTrue(made.get("id"))
        self.assertEqual(board.new_card(made["id"], "over the socket"), board.state()["boxes"][-1]["id"])
        # the refusals are the port's: another site's origin, and a bare call that names no origin at all
        cross = {"Host": "localhost", "Origin": "https://example.com", "Sec-Fetch-Site": "cross-site"}
        self.assertEqual(over_socket(path, "POST", "/trust", str(folder), cross)[0], 403)
        bare = board.call("POST", "/trust", str(folder))
        self.assertEqual(over_socket(path, "POST", "/trust", str(folder), {})[0], bare[0])

    def test_a_host_that_is_not_the_boards_is_refused_as_on_the_port(self):
        board = self.board()
        board.start()
        status, _ = over_socket(self.sock_path(board), "GET", "/state", None, {"Host": "evil.example"})
        self.assertNotEqual(status, 200)

    def test_the_boards_own_key_checks_are_kept_with_its_lock_on(self):
        board = self.locked_board("lock")
        board.start()
        path = self.sock_path(board)
        over_port = board.call("GET", "/state", headers={})
        self.assertEqual(over_port[0], over_socket(path, "GET", "/state")[0], "the socket asked for less than the port")
        self.assertNotEqual(over_port[0], 200, "the lock was not on")
        # with the board's key, as an agent calls
        key = board.key()
        self.assertTrue(key)
        self.assertEqual(over_socket(path, "GET", "/state", None, {"Authorization": "Bearer " + key})[0], 200)
        self.assertEqual(board.call("GET", "/state")[0], 200)

    def test_the_file_is_gone_when_the_board_stops(self):
        board = self.board()
        board.start()
        path = self.sock_path(board)
        self.assertTrue(os.path.exists(path))
        board.stop()
        self.assertFalse(os.path.lexists(path))
        self.assertTrue((board.data / "run").is_dir(), "only the file goes, as the folder is the board's")

    def test_a_file_left_by_a_kill_is_replaced_at_the_next_start(self):
        board = self.board()
        board.start()
        path = self.sock_path(board)
        kill(board)
        self.assertTrue(os.path.lexists(path), "a killed board cannot have removed it")
        board.start()
        self.assertEqual(over_socket(path, "GET", "/state")[0], 200)

    def test_a_board_that_cannot_have_the_socket_stays_down_and_says_why(self):
        board = self.board(pre=lambda b: (b.data / "run").write_text("in the way"))
        env = {**os.environ, "HOME": str(board.home), "FACILITATOR_TEST_PORT": str(board.port),
               "FACILITATOR_LOG_DIR": str(board.logs), "PYTHONDONTWRITEBYTECODE": "1"}
        proc = subprocess.Popen([sys.executable, "-B", str(board.outer / "app" / "server.py")], cwd=str(board.outer / "app"),
                                env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.addCleanup(proc.stderr.close)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        self.assertEqual(proc.wait(timeout=30), 1, "the board started without the socket it was asked for")
        events = [json.loads(line) for file in sorted(board.logs.glob("server-*.log")) for line in file.read_text().splitlines() if line]
        refused = [e for e in events if e.get("kind") == "bindfail"]
        self.assertTrue(refused, "no line in the log said why")
        self.assertIn("Unix socket", str(refused[-1]))
        self.assertEqual((board.data / "run").read_text(), "in the way")
        # and the ports were let go: nothing is left listening
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", board.port))


    def card_in(self, board):
        """A project and a card to reply to, made as the board's page makes them."""
        folder = board.home / "demo"
        folder.mkdir()
        return board.new_card(board.add_project("demo", folder), "a card to reply to")

    def helper_says(self, board):
        """What the skill's helper makes of the board, run as an agent started in the board's folder runs it."""
        with mock.patch.multiple(onboard, AGENT_CURL=board.data / "agent.curl", AGENT_KEY=board.key_file), \
                mock.patch.object(onboard, "port", return_value=board.port):
            return onboard.board()

    def test_the_start_says_it_made_the_socket_and_names_no_path(self):
        board = self.board()
        board.start()
        text = "".join(file.read_text() for file in sorted(board.logs.glob("server-*.log")))
        said = [e for e in (json.loads(line) for line in text.splitlines() if line) if e.get("kind") == "unixsocket"]
        self.assertEqual([e.get("outcome") for e in said], [None], "the start did not say, once, that it made the socket")
        self.assertTrue(self.sock_path(board) not in text, "a line of the log names the socket's path")

    def test_the_key_file_names_the_socket_and_not_the_port(self):
        board = self.locked_board("key")
        board.start()
        key_file = board.data / "agent.curl"
        lines = key_file.read_text().splitlines()
        self.assertEqual(len([line for line in lines if line.startswith("unix-socket")]), 1)
        self.assertFalse([line for line in lines if line.startswith("connect-to")], "the port is named beside the socket")
        with mock.patch.object(onboard, "AGENT_CURL", key_file):
            self.assertEqual(onboard.named_socket(), self.sock_path(board))
        # the lock is on, so an answer means the key was sent; the call went over the socket and the board took it as its own
        code, status, _, said = curl(key_file, board.port, "GET", "/state")
        self.assertEqual((code, status), (0, 200), said)
        # an address naming another port goes to the same socket, where the board refuses the host as it would on its own
        # port, and nothing listening on that port is ever connected to
        other = free_pair()
        watching = StandIn(other)
        self.addCleanup(watching.close)
        code, status, _, said = curl(key_file, other, "GET", "/state")
        self.assertEqual((code, status), (0, 403), said)
        watching.close()
        self.assertEqual((watching.connections, len(watching.received)), (0, 0), "a call reached the other port")

    def goes_nowhere_while_the_board_is_down(self, board, card):
        """Whatever has taken the board's port sees nothing of an agent's call: curl cannot connect (exit 7), the helper
        says the board is down, and the program on the port is never connected to. Then the board starts again, and the
        same call goes through and lands on the card."""
        key_file = board.data / "agent.curl"
        standin = StandIn(board.port)
        self.addCleanup(standin.close)
        code, status, _, said = curl(key_file, board.port, "POST", "/reply?box=" + card, "words an agent would lose")
        self.assertEqual((code, status), (7, None), said)
        self.assertEqual(self.helper_says(board), (None, "down"))
        standin.close()
        self.assertEqual((standin.connections, len(standin.received)), (0, 0), "the call reached the port")
        board.start()
        code, status, _, said = curl(key_file, board.port, "POST", "/reply?box=" + card, "words after the start")
        self.assertEqual((code, status), (0, 200), said)
        on_the_card = json.dumps(board.card(card))
        self.assertIn("words after the start", on_the_card)
        self.assertNotIn("words an agent would lose", on_the_card)
        self.assertEqual(self.helper_says(board)[1], "different_board", "the helper did not reach the restarted board")

    def test_an_agents_curl_during_a_stop_sends_nothing(self):
        board = self.locked_board("stop")
        board.start()
        card = self.card_in(board)
        code, status, _, said = curl(board.data / "agent.curl", board.port, "POST", "/reply?box=" + card, "words before the stop")
        self.assertEqual((code, status), (0, 200), said)
        board.stop()       # SIGTERM, as an update stops it
        self.assertFalse(os.path.lexists(self.sock_path(board)))
        self.goes_nowhere_while_the_board_is_down(board, card)

    def test_after_a_kill_a_call_is_refused_and_the_port_gets_nothing(self):
        board = self.locked_board("kill")
        board.start()
        card = self.card_in(board)
        kill(board)
        self.assertTrue(os.path.lexists(self.sock_path(board)), "a killed board cannot have removed it")
        self.goes_nowhere_while_the_board_is_down(board, card)
        self.assertTrue(stat.S_ISSOCK(os.lstat(self.sock_path(board)).st_mode))


class Policy(unittest.TestCase):
    """What server.py decides: when a start makes the socket, what a start that cannot make it does, and how the key file
    names it for curl."""

    @classmethod
    def setUpClass(cls):
        cls.S = load_server()

    def setUp(self):
        self.data = Path(tempfile.mkdtemp(prefix="p-", dir=SCRATCH))
        self.addCleanup(shutil.rmtree, self.data, True)
        self.env = mock.patch.dict(os.environ)
        self.env.start()
        self.addCleanup(self.env.stop)
        os.environ.pop("FACILITATOR_TEST_PORT", None)
        self.where = mock.patch.object(self.S, "DATA", self.data)
        self.where.start()
        self.addCleanup(self.where.stop)

    def config(self, text):
        (self.data / "run.config.json").write_text(text)

    def copy_board(self, is_one=True):
        if is_one:
            os.environ["FACILITATOR_TEST_PORT"] = "8000"
        else:
            os.environ.pop("FACILITATOR_TEST_PORT", None)

    def test_the_rule_for_making_the_socket(self):
        what = self.S._configured_unix_socket
        # (what run.config.json holds, the answer for a board the app or the command starts, the answer for a copy board):
        # a plain true demands it of every board, false leaves it off for every board, and anything else, no file or one
        # that does not read is wanted by a real board and off for a copy
        rows = [('{"unix_socket": true}', "required", "required"), ('{"unix_socket": false}', None, None),
                (None, "wanted", None), ("{", "wanted", None), ("[]", "wanted", None), ("{}", "wanted", None),
                ('{"unix_socket": "true"}', "wanted", None), ('{"unix_socket": 1}', "wanted", None),
                ('{"unix_socket": null}', "wanted", None), ('{"unix_sockets": true}', "wanted", None)]
        for text, real, copy in rows:
            (self.data / "run.config.json").unlink(missing_ok=True)
            if text is not None:
                self.config(text)
            for is_copy, expected in ((False, real), (True, copy)):
                with self.subTest(file=text, copy_board=is_copy):
                    self.copy_board(is_copy)
                    self.assertEqual(what(), expected)
        # the rule never looks at the module: a missing one is a reason a start cannot make the socket (the cases below).
        # A system with no Unix sockets makes none, unless the file demands it, and then the start stays down
        self.copy_board(False)
        for text, real in (('{"unix_socket": true}', "required"), ('{"unix_socket": false}', None), ("{}", "wanted")):
            self.config(text)
            with self.subTest(file=text, module="missing"), mock.patch.object(self.S, "unix_socket", None):
                self.assertEqual(what(), real)
            with self.subTest(file=text, unix_sockets="none"), mock.patch.object(self.S, "socket", types.SimpleNamespace()):
                self.assertEqual(what(), "required" if real == "required" else None)

    def too_deep(self):
        """A data folder whose socket path no socket can have, made on disk so that nothing is left to chance."""
        deep = self.data
        while len(os.fsencode(unix_socket.path_in(deep))) <= unix_socket.PATH_LIMIT:
            deep = deep / ("d" * 20)
        deep.mkdir(parents=True, exist_ok=True)     # under a long TMPDIR the data folder itself is too deep already
        return deep

    def start_with(self, deep, config, copy=False):
        """_make_private_connection with a data folder too deep for the socket: (what it returned, its warnings, its errors,
        the two ports it was given)."""
        self.copy_board(copy)
        (deep / "run.config.json").write_text(config)
        said = {"warning": [], "error": []}
        ports = mock.Mock(), mock.Mock()
        with mock.patch.object(self.S, "DATA", deep), \
                mock.patch.object(self.S, "_warning", lambda kind, box="", /, **fields: said["warning"].append((kind, fields))), \
                mock.patch.object(self.S, "_error", lambda kind, box="", /, **fields: said["error"].append((kind, fields))):
            try:
                made = self.S._make_private_connection(*ports)
            except SystemExit as stopped:
                made = stopped
        return made, said["warning"], said["error"], ports

    def test_a_board_that_wants_the_socket_and_cannot_have_it_runs_on_its_ports(self):
        deep = self.too_deep()
        made, warned, errored, ports = self.start_with(deep, "{}")
        self.assertIsNone(made)
        self.assertEqual([(kind, fields.get("outcome")) for kind, fields in warned], [("unixsocket", "off")])
        self.assertIn("longer than", warned[0][1]["reason"])
        self.assertEqual(errored, [])
        for port in ports:
            port.close.assert_not_called()
        self.assertFalse((deep / "run").exists(), "a folder was made for a socket that cannot be")
        # the key file then names the port, as it always did
        text = self.S._agent_curl("k" * 43, None)
        self.assertIn('connect-to = "::127.0.0.1:%d"\n' % self.S.PORT, text)
        self.assertNotIn("unix-socket", text)

    def test_a_board_that_requires_the_socket_and_cannot_have_it_stays_down(self):
        deep = self.too_deep()
        stopped, warned, errored, ports = self.start_with(deep, '{"unix_socket": true}')
        self.assertIsInstance(stopped, SystemExit)
        self.assertEqual(stopped.code, 1)
        self.assertEqual([kind for kind, _ in errored], ["bindfail"])
        self.assertIn("Unix socket", errored[0][1]["reason"])
        self.assertEqual(warned, [])
        for port in ports:
            port.close.assert_called_once()
        self.assertFalse((deep / "run").exists())

    def test_a_board_without_the_module_says_so_and_stays_down_when_it_demands_the_socket(self):
        deep = self.data
        with mock.patch.object(self.S, "unix_socket", None):
            made, warned, errored, ports = self.start_with(deep, "{}")
            self.assertEqual((made, errored), (None, []))
            self.assertEqual([(kind, fields.get("outcome"), fields.get("reason")) for kind, fields in warned],
                             [("unixsocket", "off", "the module is missing")])
            for port in ports:
                port.close.assert_not_called()
            # a copy board, and a file that says false, ask for none: nothing to say about a module that is not used
            self.assertEqual(self.start_with(deep, "{}", copy=True)[:3], (None, [], []))
            self.assertEqual(self.start_with(deep, '{"unix_socket": false}')[:3], (None, [], []))
            # a plain true demands it, and a missing module is one more way of not being able to make it
            stopped, warned, errored, ports = self.start_with(deep, '{"unix_socket": true}')
            self.assertIsInstance(stopped, SystemExit)
            self.assertEqual(stopped.code, 1)
            self.assertEqual([kind for kind, _ in errored], ["bindfail"])
            self.assertIn("the module is missing", errored[0][1]["reason"])
            self.assertEqual(warned, [])
            for port in ports:
                port.close.assert_called_once()

    def test_a_system_without_unix_sockets_makes_none_unless_it_is_demanded(self):
        deep = self.data
        with mock.patch.object(self.S, "socket", types.SimpleNamespace()):
            self.assertEqual(self.start_with(deep, "{}")[:3], (None, [], []))
            stopped, warned, errored, ports = self.start_with(deep, '{"unix_socket": true}')
            self.assertIsInstance(stopped, SystemExit)
            self.assertEqual([kind for kind, _ in errored], ["bindfail"])
            self.assertIn("this system has no Unix sockets", errored[0][1]["reason"])
            self.assertEqual(warned, [])
            for port in ports:
                port.close.assert_called_once()
        self.assertFalse((deep / "run").exists())

    @needs_room
    def test_the_key_file_quotes_awkward_paths(self):
        awkward = ["/a b/c.sock", 'a"b', "a\\b", "a\tb", "a\vb", "a\nb", "a\rb", "x y\\z\"w\t", "plain.sock"]
        key_file = self.data / "agent.curl"
        for path in awkward:
            with self.subTest(path=path):
                self.assertEqual(self.S._curl_quoted(path).count("\n"), 0, "a new line stayed in the quoted path")
                key_file.write_text(self.S._agent_curl("k" * 43, path))
                with mock.patch.object(onboard, "AGENT_CURL", key_file):
                    self.assertEqual(onboard.named_socket(), path)
        # curl reaches a socket named a b\c"d.sock through a key file the board's own writer made
        name = 'a b\\c"d.sock'
        here = os.getcwd()
        try:
            os.chdir(self.data)       # bound by its short name, since a scratch path may be near a socket name's limit
            seen, stop = serves_on(name)
        finally:
            os.chdir(here)
        self.addCleanup(stop)
        key_file.write_text(self.S._agent_curl("k" * 43, str(self.data / name)))
        code, status, _, said = curl(key_file, 1, "GET", "/state")
        self.assertEqual((code, status), (0, 200), said)
        self.assertEqual(len(seen), 1)
        head = seen[0].decode().lower()
        self.assertIn("host: 127.0.0.1:1", head)
        self.assertTrue(("authorization: bearer " + "k" * 43) in head, "the key was not sent")


if __name__ == "__main__":
    unittest.main()
