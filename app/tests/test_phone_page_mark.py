"""The phone reading's run and its mark of the phone page's own files
(server.py PHONE_EPOCH, PHONE_CODE, _phone_code_mark), and the board reading's
mark of the board page's own files (BOARD_CODE, _board_code_mark), on a scratch
board (scratch_board.py), so the real board on 8877 and its data are never
touched.

  carried   every /m/state answer, a whole one and one with nothing new, names
            the run (epoch) and the mark (page), twelve hex characters
  hash      the mark is the first twelve hex characters of a SHA-256 over the
            files PHONE_CODE lists, each named and then its bytes
  holds     the mark stays while the files keep their bytes: a file touched
            with the same bytes, or a file the page does not load, changed
  moves     new bytes in any of the page's files move it, with no restart
  rings     the board's live line (/events) rings when it moves, so a phone
            holding the line hears of it with no save
  restart   a restart names a new run and keeps the mark
  board     every /state answer, whole and lean, names the board page's mark
            (code), over the files BOARD_CODE lists; it moves when one of them
            changes and holds when only a file the phone page loads does, and a
            restart keeps it

    python3 -m unittest tests/test_phone_page_mark.py
"""

import ast
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from scratch_board import NO_PROXY, ScratchBoard, until  # noqa: E402

MARK = re.compile(r"^[0-9a-f]{12}$")


def listed(app: Path, name: str = "PHONE_CODE") -> tuple:
    """PHONE_CODE, or another list of the page's files, as server.py states it."""
    tree = ast.parse((app / "server.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError("server.py has no " + name)


def phone_code(app: Path) -> tuple:
    return listed(app)


def expected_mark(app: Path, name: str = "PHONE_CODE") -> str:
    digest = hashlib.sha256()
    for name in listed(app, name):
        p = app / name
        data = p.read_bytes() if p.is_file() else None
        digest.update(name.encode() + b"\0")
        digest.update(b"\0" if data is None else b"\1" + len(data).to_bytes(8, "big") + data)
    return digest.hexdigest()[:12]


class PhonePageMark(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="phone-page-mark-"))
        cls.board = ScratchBoard(cls.root)
        cls.board.start()
        cls.app = cls.board.outer / "app"

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def reading(self, since=""):
        status, said = self.board.call("GET", "/m/state?since=" + str(since))
        self.assertEqual(status, 200, said)
        return said

    def mark(self):
        return self.reading()["page"]

    def change(self, name, extra=b"\n/* a change, as a merge makes */\n"):
        with open(self.app / name, "ab") as f:
            f.write(extra)

    def test_carried_on_every_reading(self):
        whole = self.reading()
        same = self.reading(whole["rev"])
        self.assertTrue(whole["changed"])
        self.assertFalse(same["changed"])
        for answer in (whole, same):
            self.assertRegex(answer["page"], MARK)
            self.assertRegex(answer["epoch"], r"^[0-9a-f]{8}$")
        self.assertEqual(whole["page"], same["page"])
        self.assertEqual(whole["epoch"], same["epoch"])

    def test_hash_is_over_the_listed_files(self):
        listed = phone_code(self.app)
        for name in ("m.html", "m-sw.js", "card-logic.js", "card-tokens.css", "board-line.js"):
            self.assertIn(name, listed)
        for name in listed:
            self.assertTrue((self.app / name).is_file(), f"{name} is listed and is not beside server.py")
        self.assertEqual(self.mark(), expected_mark(self.app))

    def test_holds_while_the_bytes_hold(self):
        before = self.mark()
        self.assertEqual(self.mark(), before)
        later = time.time() + 5
        os.utime(self.app / "card-logic.js", (later, later))   # touched, same bytes
        self.assertEqual(self.mark(), before)
        self.assertNotIn("graph.js", phone_code(self.app))
        self.change("graph.js")                                 # a file the phone page does not load
        self.assertEqual(self.mark(), before)

    def test_moves_when_a_page_file_changes(self):
        seen = {self.mark()}
        for name in ("card-logic.js", "m-sw.js", "m.html", "card-tokens.css"):
            self.change(name)
            now = self.mark()
            self.assertNotIn(now, seen, f"new bytes in {name} did not move the mark")
            self.assertEqual(now, expected_mark(self.app))
            seen.add(now)

    def test_the_line_rings_when_it_moves(self):
        request = urllib.request.Request(self.board.base + "/events", headers={"Accept": "text/event-stream"})
        with NO_PROXY.open(request, timeout=10) as line:
            def next_line():
                for raw in line:
                    if raw.startswith(b"data: "):
                        return json.loads(raw[6:])
                return None
            first = next_line()
            self.assertIsNotNone(first)
            self.change("magic-box.js")
            ends = time.monotonic() + 8
            rung = None
            while time.monotonic() < ends:
                got = next_line()
                if got and got["quiet"] != first["quiet"]:
                    rung = got
                    break
            self.assertIsNotNone(rung, "the line did not ring when the page's files changed")
            self.assertEqual(rung["rev"], first["rev"], "a save rang it, not the mark")

    def board_reading(self, since="", delta=None):
        route = "/state?since=" + str(since) + ("&delta=" + delta if delta else "")
        status, said = self.board.call("GET", route)
        self.assertEqual(status, 200, said)
        return said

    def board_mark(self):
        return self.board_reading()["code"]

    def test_the_board_reading_carries_the_board_page_mark(self):
        whole = self.board_reading()
        self.assertRegex(whole["code"], MARK)
        lean = self.board_reading(whole["rev"], whole["epoch"])
        self.assertEqual(lean.get("delta"), whole["rev"], lean)
        # laid over the reading held, the lean answer names the same mark
        self.assertEqual(lean.get("set", {}).get("code", whole["code"]), whole["code"])
        self.assertEqual(self.board.call("GET", "/state")[1]["code"], whole["code"])

    def test_the_board_mark_is_over_the_board_page_files(self):
        board = listed(self.app, "BOARD_CODE")
        for name in ("index.html", "sw.js", "card-logic.js", "card-tokens.css", "board-line.js", "dictation.js"):
            self.assertIn(name, board)
        self.assertNotIn("m.html", board)
        for name in board:
            self.assertTrue((self.app / name).is_file(), f"{name} is listed and is not beside server.py")
        self.assertEqual(self.board_mark(), expected_mark(self.app, "BOARD_CODE"))
        before = self.board_mark()
        self.change("m.html")                                   # the phone page's alone
        self.assertEqual(self.board_mark(), before)
        for name in ("index.html", "card-logic.js"):
            self.change(name)
            now = self.board_mark()
            self.assertNotEqual(now, before, f"new bytes in {name} did not move the board's mark")
            self.assertEqual(now, expected_mark(self.app, "BOARD_CODE"))
            before = now

    def test_restart_names_a_new_run_and_keeps_the_mark(self):
        before = self.reading()
        board_before = self.board_mark()
        self.board.stop()
        self.board.start()
        self.assertTrue(until(lambda: self.board.call("GET", "/m/state")[0] == 200, 20))
        after = self.reading()
        self.assertNotEqual(after["epoch"], before["epoch"])
        self.assertEqual(after["page"], before["page"])
        self.assertEqual(self.board_mark(), board_before)


if __name__ == "__main__":
    unittest.main()
