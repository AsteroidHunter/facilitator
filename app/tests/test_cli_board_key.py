"""The facilitator command and the board's key, which the board makes anew at
every start. The command reads data/agent.key at each call; a call made as the
board starts again can carry the key the file held an instant before, and
the board turns it away. The command then reads the file again and, when it
holds another key, asks once more with it.

  state      state() reads the board's state when the file changes its key
             between the call and the answer, and is REFUSED when the key was
             turned away and the file still holds it (no second call is made)
  calls      board_call() and the magic command's call, which share the helper,
             do the same; a call that is not a 401 is never made twice
  none       a file with no key is asked with none, and is not asked twice

The fake board is a loopback server this test runs on a free port, never the
real board's. The command is loaded from this checkout, never run, and its
key file is a scratch file.

    python3 -B -m unittest tests/test_cli_board_key.py
"""

import http.server
import importlib.machinery
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import unittest.mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent

OLD = "o" * 43
NEW = "n" * 43

STATE = {"title": "fixture board", "boxes": [], "listening": {}, "busy": {}, "listenerGap": {}}


def load_cli(logs):
    os.environ["FACILITATOR_LOG_DIR"] = str(logs)
    loader = importlib.machinery.SourceFileLoader("cli_under_test", str(APP / "facilitator"))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class FakeBoard(http.server.ThreadingHTTPServer):
    """Takes one key, turns every other away with a 401 and records the
    Authorization header of every call. `on_refusal` runs just before the first
    refusal is sent, as a restart that finishes meanwhile would."""

    daemon_threads = True

    def __init__(self, takes, on_refusal=None):
        self.takes, self.on_refusal, self.heard = takes, on_refusal, []
        super().__init__(("127.0.0.1", 0), Handler)

    @property
    def port(self):
        return self.server_address[1]


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def serve(self):
        board = self.server
        length = int(self.headers.get("Content-Length") or 0)
        if length:
            self.rfile.read(length)
        given = self.headers.get("Authorization")
        board.heard.append((self.command, self.path, given))
        if board.takes is not None and given != "Bearer " + board.takes:
            if board.on_refusal is not None and len(board.heard) == 1:
                board.on_refusal()
            self.answer(401, {"error": "this board answers only its own window and its agents"})
            return
        if self.path.startswith("/state"):
            self.answer(200, STATE)
        elif self.path.startswith("/boom"):
            self.answer(500, {"error": "boom"})
        else:
            self.answer(200, {"ok": True, "path": self.path})

    do_GET = do_POST = serve


class BoardKey(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="cbk-", dir=os.environ.get("TMPDIR") or None)).resolve()
        self.logs = self.root / "logs"
        self.key_file = self.root / "agent.key"
        self.cli = load_cli(self.logs)
        self.cli.AGENT_KEY = self.key_file
        self.boards = []
        self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        self.addCleanup(os.environ.pop, "FACILITATOR_LOG_DIR", None)

    def board(self, takes, on_refusal=None):
        board = FakeBoard(takes, on_refusal)
        threading.Thread(target=board.serve_forever, daemon=True).start()
        self.addCleanup(board.server_close)
        self.addCleanup(board.shutdown)
        return board

    def write(self, key):
        self.key_file.write_text(key + "\n")

    # -- state
    def test_state_is_the_state_when_the_key_changed_after_the_read(self):
        self.write(OLD)
        board = self.board(NEW, on_refusal=lambda: self.write(NEW))
        got = self.cli.state(board.port)
        self.assertIsNot(got, self.cli.REFUSED)
        self.assertEqual(got, STATE)
        self.assertEqual([h[2] for h in board.heard], ["Bearer " + OLD, "Bearer " + NEW])

    def test_a_key_turned_away_that_has_not_changed_is_refused_after_one_call(self):
        self.write(OLD)
        board = self.board(NEW)
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual([h[2] for h in board.heard], ["Bearer " + OLD])

    def test_a_key_that_changed_to_one_that_is_turned_away_too_is_refused_after_two_calls(self):
        self.write(OLD)
        board = self.board("p" * 43, on_refusal=lambda: self.write(NEW))
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual([h[2] for h in board.heard], ["Bearer " + OLD, "Bearer " + NEW])

    def test_a_key_that_is_taken_is_sent_once(self):
        self.write(NEW)
        board = self.board(NEW)
        self.assertEqual(self.cli.state(board.port), STATE)
        self.assertEqual(len(board.heard), 1)

    def test_the_boards_shape_is_still_read_from_a_state_got_on_the_second_call(self):
        self.write(OLD)
        board = self.board(NEW, on_refusal=lambda: self.write(NEW))
        self.assertEqual(self.cli.board_state(board.port), STATE)

    # -- the other calls
    def test_board_call_asks_again_with_the_new_key(self):
        self.write(OLD)
        board = self.board(NEW, on_refusal=lambda: self.write(NEW))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/remote/servers")
        self.assertEqual((status, said["ok"]), (200, True))
        self.assertEqual([h[2] for h in board.heard], ["Bearer " + OLD, "Bearer " + NEW])

    def test_board_call_keeps_a_post_whole_on_the_second_call(self):
        self.write(OLD)
        board = self.board(NEW, on_refusal=lambda: self.write(NEW))
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("POST", "/remote/forget?server=lab")
        self.assertEqual(status, 200)
        self.assertEqual([(h[0], h[1]) for h in board.heard], [("POST", "/remote/forget?server=lab")] * 2)

    def test_board_call_gives_a_refusal_that_has_not_changed_as_it_is(self):
        self.write(OLD)
        board = self.board(NEW)
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/remote/servers")
        self.assertEqual(status, 401)
        self.assertEqual(len(board.heard), 1)

    def test_an_answer_that_is_not_a_401_is_never_asked_again(self):
        self.write(NEW)
        board = self.board(NEW)
        self.cli.board_port = lambda: board.port
        status, said = self.cli.board_call("GET", "/boom")
        self.assertEqual((status, said), (500, {"error": "boom"}))
        self.assertEqual(len(board.heard), 1)

    def test_a_file_with_no_key_asks_with_none_and_asks_once(self):
        board = self.board(NEW)
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual([h[2] for h in board.heard], [None])

    def test_a_file_holding_something_else_is_no_key(self):
        self.key_file.write_text("not a key\n")
        board = self.board(NEW)
        self.assertIs(self.cli.state(board.port), self.cli.REFUSED)
        self.assertEqual([h[2] for h in board.heard], [None])

    def test_the_magic_command_asks_again_with_the_new_key(self):
        self.write(OLD)
        board = self.board(NEW, on_refusal=lambda: self.write(NEW))
        self.cli.board_port = lambda: board.port
        said = []
        with unittest.mock.patch("builtins.print", lambda *a, **k: said.append(a)):
            self.cli.cmd_magic(["magic", "0", "text", "hello"])
        self.assertEqual([h[2] for h in board.heard], ["Bearer " + OLD, "Bearer " + NEW])
        self.assertTrue(json.loads(said[-1][0])["ok"])


if __name__ == "__main__":
    unittest.main()
