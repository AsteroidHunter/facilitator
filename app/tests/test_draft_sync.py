"""The drafts the pages share: the words left unsent in a card's typing box are
also kept on the board, one copy a card, so the phone and the Mac board show
each other's (GET /drafts, POST /draft). Against a scratch copy of the board
with its lock on, on a free pair of ports in a /tmp folder, never 8877; the
pages' own side of it is draft-sync-unit.test.cts.

  stamp     a draft is {text, at}: the newer stamp stands, an older one is not
            kept and is answered with the one that stands, an equal one is kept
            only when it is the same words
  empty     an emptied box is an entry with no text, so a send clears the draft
            on the other device too
  far       a stamp far ahead of the board's clock is cut, so one wrong clock
            cannot leave a card unable to take a newer draft
  refused   an unknown card, a body that is not a draft and a draft too long
            are refused and nothing is kept; an agent's call, to read or to
            write, is refused too
  kept      the drafts are in data/drafts.json, for this account alone, and
            survive a restart; a card that is gone takes its draft with it
  one card  GET /drafts?box=ID answers that card's entry alone, nothing when it
            has none or is gone; with no box every draft is answered as before
  apart     a draft does not move the board's revision, is in no reading of the
            board an agent gets, and is in no log line

    python3 -B -m unittest tests/test_draft_sync.py -v
"""

import json
import os
import shutil
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

from scratch_board import WindowBoard  # noqa: E402


class Drafts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="draft-sync-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.folder = cls.board.home / "drafts"
            cls.folder.mkdir()
            cls.lane = cls.board.add_project("drafts", cls.folder)
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    def setUp(self):
        self.card = self.board.new_card(self.lane, "A card %d" % time.time_ns())

    def put(self, card, text, at, page=True):
        return self.board.call("POST", "/draft?box=" + card, json.dumps({"text": text, "at": at}), page=page)

    def held(self):
        status, said = self.board.call("GET", "/drafts", page=True)
        self.assertEqual(status, 200, said)
        return said["drafts"]

    def test_a_draft_is_kept_and_read_back_by_its_card(self):
        other = self.board.new_card(self.lane, "Another")
        status, said = self.put(self.card, "half a thought", 1000)
        self.assertEqual((status, said), (200, {"ok": True, "draft": {"text": "half a thought", "at": 1000}}))
        self.assertEqual(self.held()[self.card], {"text": "half a thought", "at": 1000})
        self.assertNotIn(other, self.held())

    def test_a_page_stepping_to_a_card_asks_for_that_cards_draft_alone(self):
        other = self.board.new_card(self.lane, "Another")
        bare = self.board.new_card(self.lane, "Bare")
        self.put(self.card, "the one asked for", 1000)
        self.put(other, "the one not asked for", 1000)
        status, said = self.board.call("GET", "/drafts?box=" + self.card, page=True)
        self.assertEqual((status, said), (200, {"drafts": {self.card: {"text": "the one asked for", "at": 1000}}}))
        self.assertEqual(self.board.call("GET", "/drafts?box=" + bare, page=True), (200, {"drafts": {}}))
        self.assertEqual(self.board.call("GET", "/drafts?box=nosuchcard", page=True), (200, {"drafts": {}}))
        # with no box, as an older page asks, every draft answers
        self.assertEqual({self.card, other} - set(self.held()), set())
        self.assertEqual(self.board.call("GET", "/drafts?box=" + self.card, page=False)[0], 403)

    def test_the_newer_stamp_stands_and_an_older_one_is_answered_with_it(self):
        self.put(self.card, "first", 1000)
        self.assertEqual(self.put(self.card, "second", 2000)[1]["draft"], {"text": "second", "at": 2000})
        status, said = self.put(self.card, "stale", 1500)
        self.assertEqual((status, said), (200, {"ok": True, "draft": {"text": "second", "at": 2000}}))
        self.assertEqual(self.held()[self.card], {"text": "second", "at": 2000})

    def test_an_equal_stamp_is_kept_only_for_the_same_words(self):
        self.put(self.card, "mine", 3000)
        self.assertEqual(self.put(self.card, "mine", 3000)[1]["draft"], {"text": "mine", "at": 3000})
        self.assertEqual(self.put(self.card, "theirs", 3000)[1]["draft"], {"text": "mine", "at": 3000})
        self.assertEqual(self.held()[self.card]["text"], "mine")

    def test_an_emptied_box_is_an_entry_with_no_text(self):
        self.put(self.card, "to be sent", 1000)
        status, said = self.put(self.card, "", 2000)
        self.assertEqual((status, said["draft"]), (200, {"text": "", "at": 2000}))
        self.assertEqual(self.held()[self.card], {"text": "", "at": 2000})
        # and the words that were sent do not come back from a device that was behind
        self.assertEqual(self.put(self.card, "to be sent", 1000)[1]["draft"], {"text": "", "at": 2000})

    def test_a_stamp_far_ahead_of_the_boards_clock_is_cut(self):
        tomorrow = int((time.time() + 86400) * 1000)
        status, said = self.put(self.card, "from a wrong clock", tomorrow)
        self.assertEqual(status, 200)
        cut = said["draft"]["at"]
        self.assertLess(cut, tomorrow)
        self.assertLess(cut, int(time.time() * 1000) + 11 * 60_000)
        # a draft stamped after the cut stands, so the card still takes newer words
        self.assertEqual(self.put(self.card, "later", cut + 1)[1]["draft"], {"text": "later", "at": cut + 1})

    def test_what_is_not_a_draft_for_a_card_is_refused_and_nothing_is_kept(self):
        self.assertEqual(self.put("nonesuch", "x", 1000)[0], 400)
        for body in ("", "not json", "[]", json.dumps({"text": "x"}), json.dumps({"at": 5}),
                     json.dumps({"text": 5, "at": 5}), json.dumps({"text": "x", "at": "5"}),
                     json.dumps({"text": "x", "at": True}), json.dumps({"text": "x", "at": 0}),
                     json.dumps({"text": "x", "at": -3}), json.dumps({"text": "x", "at": 1.5})):
            status, said = self.board.call("POST", "/draft?box=" + self.card, body, page=True)
            self.assertEqual(status, 400, body)
        self.assertEqual(self.put(self.card, "x" * 200_001, 1000)[0], 413)
        self.assertEqual(self.put(self.card, "x" * 200_000, 1000)[0], 200)
        self.assertNotIn("nonesuch", self.held())

    def test_an_agents_call_is_refused_to_read_and_to_write(self):
        self.put(self.card, "private", 1000)
        status, said = self.put(self.card, "from an agent", 9000, page=False)
        self.assertEqual(status, 403, said)
        status, said = self.board.call("GET", "/drafts", page=False)
        self.assertEqual(status, 403, said)
        self.assertNotIn("private", json.dumps(said))
        self.assertEqual(self.held()[self.card], {"text": "private", "at": 1000})

    def test_the_drafts_are_in_their_own_file_for_this_account_alone(self):
        self.put(self.card, "on disk", 1000)
        path = self.board.data / "drafts.json"
        self.assertEqual(json.loads(path.read_text())["drafts"][self.card], {"text": "on disk", "at": 1000})
        self.assertEqual(stat.S_IMODE(path.stat().st_mode) & 0o077, 0)
        self.assertFalse((self.board.data / "drafts.json.tmp").exists())

    def test_a_draft_does_not_move_the_boards_revision_or_reach_a_reading_or_a_log(self):
        before = self.board.state()["rev"]
        self.put(self.card, "never in a reading 8c1f", 1000)
        self.put(self.card, "never in a reading 8c1f, again", 2000)
        self.assertEqual(self.board.state()["rev"], before)
        self.assertNotIn("8c1f", json.dumps(self.board.state()))
        status, mine = self.board.call("GET", "/fresh?project=" + self.lane, page=False)
        self.assertNotIn("8c1f", json.dumps(mine))
        self.put(self.card, "x", 3000, page=False)          # a refusal, written down by the board
        for log in self.board.logs.rglob("*"):
            if log.is_file():
                self.assertNotIn("8c1f", log.read_text(errors="replace"), log.name)

    def test_a_card_that_is_gone_takes_its_draft_with_it(self):
        status, made = self.board.call("POST", "/create?project=" + self.lane, "", page=True)   # a page's untitled card
        self.assertEqual(status, 200, made)
        gone = made["id"]
        self.put(gone, "words in a card that goes", 1000)
        self.assertIn(gone, self.held())
        status, said = self.board.call("POST", "/discard?box=" + gone, "", page=True)
        self.assertEqual((status, said.get("action")), (200, "deleted"), said)
        self.assertNotIn(gone, self.held())
        self.assertNotIn(gone, json.loads((self.board.data / "drafts.json").read_text())["drafts"])
        self.assertEqual(self.put(gone, "late", 2000)[0], 400)

    def test_the_drafts_survive_a_restart(self):
        self.put(self.card, "across a restart", 1000)
        self.board.stop()
        self.board.start()
        self.assertEqual(self.held()[self.card], {"text": "across a restart", "at": 1000})

    def test_a_file_that_cannot_be_read_is_no_drafts_and_the_board_goes_on(self):
        self.put(self.card, "before", 1000)
        self.board.stop()
        (self.board.data / "drafts.json").write_text("{ not json")
        self.board.start()
        self.assertEqual(self.held(), {})
        self.assertEqual(self.put(self.card, "after", 2000)[0], 200)
        self.assertEqual(self.held()[self.card], {"text": "after", "at": 2000})


if __name__ == "__main__":
    unittest.main()
