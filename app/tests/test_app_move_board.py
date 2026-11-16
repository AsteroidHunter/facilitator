"""The board's side of moving a Chrome-version board into the Mac app (server.py,
"the move into the Mac app"; app/app_download.py is the job it starts).

  hand-over  a board started on this branch's code over a data folder holding a
             window-keys.json written the way v0.3.72 writes it lets that Chrome
             window's cookie in, and nothing without it: the Chrome window that
             pressed Update reloads onto this board and is let in by the cookie
             it already has, which the whole design rests on

Everything here is a scratch board on a free pair of ports, with its own data
folder and its own home. Nothing real is read, started, stopped or moved.

    python3 -m unittest tests/test_app_move_board.py
"""

import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
from scratch_board import WindowBoard  # noqa: E402


class HandOver(unittest.TestCase):
    """The window cookie v0.3.72's board made is the one this board reads."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="app-move-board-")).resolve()
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        with mock.patch.dict(os.environ, {"FACILITATOR_TEST_LOCK": "1"}):
            cls.board.start()

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def test_the_cookie_written_the_way_v0372_writes_it_is_let_in_and_nothing_else_is(self):
        board = self.board
        # v0.3.72's _new_window_key: {"keys": [{"hash": sha256(value), "made": time}]}
        written = json.loads((board.data / "window-keys.json").read_text())
        self.assertEqual(sorted(written), ["keys"])
        self.assertEqual(sorted(written["keys"][0]), ["hash", "made"])
        for route in ("/update", "/state"):
            status, said = board.call("GET", route, page=True)
            self.assertEqual(status, 200, (route, said))
            status, said = board.call("GET", route, headers={})
            self.assertEqual(status, 401, (route, said))


if __name__ == "__main__":
    unittest.main()
