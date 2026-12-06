"""The board's optional Unix socket (step 9.2 of the distributed board plan), on the Mac, on copy boards only.

run.config.json's "unix_socket": true makes the board listen on data/run/board.sock as well as on its ports, in a folder only the
account that owns the board can enter. It is off unless the setting says a plain true.

  module      the folder (mode 0700, taken back to it when wider, refused when it is a link, a file or another account's) and the
              socket (mode 0600); a socket left by a killed board is replaced, a live one, a file that is not a socket and a path
              too long for a socket's name are refused; close removes the file only if it is still the one this listener made
  off         a copy board with no setting, a false one or a typo makes no run folder and no socket, and answers as before
  on          a copy board with the setting: the folder and the file, their modes, the answers over the socket the same as over the
              port (readings, a same-origin page's write, the same refusals), the board's own key checks kept with its lock on,
              the file gone when the board stops, a stale file from a kill replaced at the next start, and a board that cannot
              have the socket staying down and saying why

Nothing leaves this Mac and nothing listens on a network: a Unix socket is a file in the copy board's own folder.

    python3 -m unittest tests/test_unix_socket.py
"""

import http.client
import json
import os
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE))

import unix_socket  # noqa: E402
from scratch_board import ScratchBoard, WindowBoard, until  # noqa: E402

SCRATCH = Path(tempfile.mkdtemp(prefix="us-")).resolve()


def tearDownModule():
    shutil.rmtree(SCRATCH, ignore_errors=True)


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
        board = self.board(WindowBoard, "lock")
        board.extra_env["FACILITATOR_TEST_LOCK"] = "1"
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
        board.proc.send_signal(signal.SIGKILL)
        board.proc.wait()
        board.proc.stderr.close()
        board.proc = None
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


if __name__ == "__main__":
    unittest.main()
