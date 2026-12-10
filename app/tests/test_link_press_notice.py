"""A press on a card's title in a message, on the phone page, is logged under its own kind, linkpress
(card-logic.js installCardLinks, sent by 6-phone.ts): the card, whether it opened, why not (keys, picked or
page), the keys held and whether a finger made it. Every field but the card's id is a fixed word, so a report
carries no address, key or text, and anything outside that refuses the whole batch.

    python3 -m unittest tests/test_link_press_notice.py
"""

import importlib.util
import os
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_server():
    here = tempfile.mkdtemp(prefix="linkpress-")
    os.environ.setdefault("FACILITATOR_DATA", here)
    spec = importlib.util.spec_from_file_location("server_linkpress", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SERVER = load_server()


def report(**changes):
    base = {"kind": "linkpress", "box": "m2721", "open": "no", "why": "keys", "keys": "ctrl", "finger": "no"}
    base.update(changes)
    return base


class LinkPressNotice(unittest.TestCase):
    def test_kind_is_taken(self):
        self.assertIn("linkpress", SERVER.CLIENT_KINDS)
        self.assertEqual(SERVER.NOTICE_FIELDS["linkpress"], ("box", "open", "why", "keys", "finger", "from"))

    def test_each_word_is_valid(self):
        for opened in ("yes", "no"):
            for why in ("none", "keys", "picked", "page"):
                for keys in ("none", "ctrl", "meta", "shift", "alt", "several"):
                    for finger in ("yes", "no"):
                        self.assertTrue(SERVER._notice_valid("phone", report(open=opened, why=why, keys=keys, finger=finger)),
                                        (opened, why, keys, finger))
        for box in ("m12", "1.1", "t40", "q"):
            self.assertTrue(SERVER._notice_valid("phone", report(box=box)), box)

    def test_anything_else_is_refused(self):
        self.assertFalse(SERVER._notice_valid("board", report()), "only the phone page sends it")
        self.assertFalse(SERVER._notice_valid("phone", report(open="maybe")))
        self.assertFalse(SERVER._notice_valid("phone", report(why="https://example.org/x")))
        self.assertFalse(SERVER._notice_valid("phone", report(keys="control")))
        self.assertFalse(SERVER._notice_valid("phone", report(finger=True)))
        self.assertFalse(SERVER._notice_valid("phone", report(box="m1\" onclick")))
        self.assertFalse(SERVER._notice_valid("phone", report(box="Garden plan")))
        self.assertFalse(SERVER._notice_valid("phone", report(title="Garden plan")), "a field outside the list")
        missing = report()
        del missing["finger"]
        self.assertFalse(SERVER._notice_valid("phone", missing))

    def test_a_press_is_written_with_its_card_beside_the_kind(self):
        self.assertEqual(SERVER._client_fields(report()), {"open": "no", "why": "keys", "keys": "ctrl", "finger": "no"})

    def test_a_press_in_a_box_page_says_so(self):
        self.assertTrue(SERVER._notice_valid("phone", report(**{"from": "box"})))
        self.assertFalse(SERVER._notice_valid("phone", report(**{"from": "page"})))
        self.assertFalse(SERVER._notice_valid("phone", report(**{"from": ""})))
        self.assertEqual(SERVER._client_fields(report(**{"from": "box"})),
                         {"open": "no", "why": "keys", "keys": "ctrl", "finger": "no", "from": "box"})


if __name__ == "__main__":
    unittest.main()
