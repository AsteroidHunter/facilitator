"""The phone page's white "Your board isn't answering" screen is logged under its own kind, downscreen
(6-phone.ts downNote): shown, cleared, or recovered (tries failed and the board answered before the screen came),
each with the face its words say, the tries that led to it and how long it stood. Every field is a fixed word or a
bounded number, so a report carries no address, key or text, and anything outside that refuses the whole batch.

    python3 -m unittest tests/test_downscreen_notice.py
"""

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_server():
    here = tempfile.mkdtemp(prefix="downscreen-")
    os.environ.setdefault("FACILITATOR_DATA", here)
    spec = importlib.util.spec_from_file_location("server_downscreen", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SERVER = load_server()


def report(**changes):
    base = {"kind": "downscreen", "event": "shown", "face": "board", "tries": 4, "span": 3400, "first": 200,
            "last": 200, "error": "fetch", "stood": 0}
    base.update(changes)
    return base


class DownScreenNotice(unittest.TestCase):
    def test_kind_is_taken(self):
        self.assertIn("downscreen", SERVER.CLIENT_KINDS)
        self.assertIn("downscreen", SERVER.NOTICE_FIELDS)

    def test_each_event_and_face_is_valid(self):
        for event in ("shown", "cleared", "recovered"):
            for face in ("board", "signin", "refused"):
                self.assertTrue(SERVER._notice_valid("phone", report(event=event, face=face)), (event, face))
        for error in ("fetch", "timeout", "status"):
            self.assertTrue(SERVER._notice_valid("phone", report(error=error)), error)
        self.assertTrue(SERVER._notice_valid("phone", report(event="cleared", stood=86400000, tries=1000, span=600000)))

    def test_anything_else_is_refused(self):
        self.assertFalse(SERVER._notice_valid("board", report()), "only the phone page sends it")
        self.assertFalse(SERVER._notice_valid("phone", report(event="gone")))
        self.assertFalse(SERVER._notice_valid("phone", report(face="https://example.org/x")))
        self.assertFalse(SERVER._notice_valid("phone", report(error="Failed to fetch: https://example.org")))
        self.assertFalse(SERVER._notice_valid("phone", report(tries=-1)))
        self.assertFalse(SERVER._notice_valid("phone", report(span=600001)))
        self.assertFalse(SERVER._notice_valid("phone", report(stood=86400001)))
        self.assertFalse(SERVER._notice_valid("phone", report(tries="4")))
        self.assertFalse(SERVER._notice_valid("phone", report(message="text")), "a field outside the list")
        missing = report()
        del missing["span"]
        self.assertFalse(SERVER._notice_valid("phone", missing))


if __name__ == "__main__":
    unittest.main()
