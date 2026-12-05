"""A message the operator sends the agent with no card attached (the first message of a conversation woken after its
handoff, the message that ties its workers to the notes' cards, the one that tells of work that ended for no known card)
has no card whose working list holds its turn, so the record counts the turn open itself (no_card_turns). The lane
counts as in the middle of a turn (lanes.mid_turn, which a newer operator reads before it replaces this one, and
update.mid_turn, a server's own update) until the turn ends. Without it a waiting replacement saw nothing at work,
ended the conversation, and did not bring the agent back, so the message was lost. A scripted board and no program;
the end to end case, with the real wake turn, is in test_operator_handoff.py.

  record    the count goes up for each open turn and is dropped at none; a lane with it is named by both rules; one
            not running is not; a count an earlier run left is over with that run
  wake      the first message counts its turn open from before it is sent until it ends, and a message that failed to
            be sent leaves nothing counted
  ties      the message that ties the wake's workers to cards counts its turn the same
  unplaced  the message that tells of work with no known card counts its turn the same
  filed     the message that tells of a card the person filed is left as it was: its turn is not counted
  handoff   from the doc's end until the new conversation is marked starting, the operator is not quiet
            (Lanes.nothing_running, which a newer operator also reads): the record counts no turn then

    python3 -B -m unittest tests/test_operator_no_card_turns.py -v
"""
import json
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import update  # noqa: E402

NAME = "opus-irn-02-1"


class Record(unittest.TestCase):
    """The record's count of open turns that no card holds, and the two rules that read it."""

    def setUp(self):
        self.folder = Path(tempfile.mkdtemp(prefix="no-card-record-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.folder), True)

    def write(self, *entries):
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": list(entries)}))

    def test_each_open_turn_is_one_count_and_the_last_one_to_end_drops_it(self):
        self.write({"lane": "a", "state": "running"}, {"lane": "b", "state": "running"})
        record = lanes.Record(self.folder)
        record.start_no_card_turn("a")
        record.start_no_card_turn("a")
        record.start_no_card_turn("b")
        self.assertEqual([record.get(lane).get("no_card_turns") for lane in "ab"], [2, 1])
        record.end_no_card_turn("a")
        self.assertEqual(record.get("a")["no_card_turns"], 1)
        record.end_no_card_turn("a")
        self.assertNotIn("no_card_turns", record.get("a"))
        record.end_no_card_turn("a")        # one too many, or none counted: nothing changes, nothing is made up
        record.end_no_card_turn("nobody")
        record.start_no_card_turn("nobody")
        self.assertNotIn("no_card_turns", record.get("a"))
        self.assertEqual(record.get("b")["no_card_turns"], 1)
        # on the file, as a newer operator reads it
        data = json.loads((self.folder / "agents.json").read_text())["agents"]
        self.assertEqual([e.get("no_card_turns") for e in data], [None, 1])

    def test_a_running_lane_with_one_open_is_in_the_middle_of_a_turn_by_both_rules_and_a_stopped_one_is_not(self):
        self.write({"lane": "a", "state": "running", "working": [], "workers": [], "no_card_turns": 1},
                   {"lane": "b", "state": "running", "working": [], "workers": []},
                   {"lane": "c", "state": "off", "no_card_turns": 1},
                   {"lane": "d", "state": "running", "no_card_turns": 2})
        self.assertEqual(lanes.mid_turn(self.folder), ["a", "d"])
        self.assertEqual(update.mid_turn(self.folder), ["a", "d"])

    def test_a_count_an_earlier_run_left_is_over_with_that_run(self):
        self.write({"lane": "a", "state": "running", "no_card_turns": 3})
        self.assertEqual(lanes.mid_turn(self.folder), ["a"])        # what the file says before an operator reads it
        record = lanes.Record(self.folder)
        self.assertNotIn("no_card_turns", record.get("a"))
        record.update("a", state="off")
        self.assertEqual(lanes.mid_turn(self.folder), [])


class Messages(unittest.TestCase):
    """A real Lanes and Orchestrator on a scratch folder, the program stood in for: each message with no card counts
    its turn open from before it is sent, and the count is dropped when the hand-over is finished."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="no-card-messages-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), True)
        self.notes = []
        self.mine = lanes.Lanes(self.root, "http://127.0.0.1:1", self.root / "key", note=self.notes.append)
        self.addCleanup(self.mine.close_all)
        self.mine.live_changed = lambda *args: None
        self.one = lanes.Orchestrator(self.mine, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        self.one.api = SimpleNamespace(call=lambda *args, **kw: (200, {"ok": True, "box": None}), abort=lambda: None)
        self.addCleanup(self.one.stopping.set)
        self.mine._running["demo"] = self.one
        self.mine.record.put({"lane": "demo", "state": "running", "session": "s1", "working": [], "workers": []})
        self.seen, self.sent, self.over = [], [], threading.Event()
        self.one._prompt = self.prompt
        self.one._finish_told = self.finish_told

    def counted(self):
        return (self.mine.record.get("demo") or {}).get("no_card_turns")

    def prompt(self, hand, text):
        """The message is sent: what the record says at that moment, and the file a newer operator reads."""
        self.seen.append((self.counted(), lanes.mid_turn(self.root), hand.counted))
        self.sent.append(hand)
        return SimpleNamespace(stop_reason="end_turn")

    def finish_told(self, hand, turn):
        """The turn runs until the test lets it end; then the hand-over is finished, as _finish_told does."""
        self.over.wait(10)
        self.one._finished(hand)

    def finish(self):
        self.over.set()
        for thread in list(self.one._threads):
            thread.join(10)

    def test_the_wake_message_counts_its_turn_open_until_it_ends(self):
        self.one._woken = [("one", "m1", str(self.root / "note-1.md"))]
        self.one._wake_up()
        self.assertEqual(self.seen, [(1, ["demo"], True)])          # counted before it was sent
        self.assertEqual(self.counted(), 1)
        self.assertEqual(lanes.mid_turn(self.root), ["demo"])
        self.assertEqual(update.mid_turn(self.root), ["demo"])
        self.assertEqual((self.sent[0].card, self.sent[0].recorded), (None, False))     # still no card's turn
        self.assertEqual(self.mine.record.get("demo")["working"], [])
        self.finish()
        self.assertIsNone(self.counted())
        self.assertEqual(lanes.mid_turn(self.root), [])
        self.assertFalse(self.sent[0].counted)

    def test_a_wake_message_that_could_not_be_sent_leaves_nothing_counted(self):
        def refuse(hand, text):
            self.seen.append(self.counted())
            raise acp.AcpError("the program ended")
        self.one._prompt = refuse
        self.one._fail = lambda *args, **kw: None
        self.one._woken = [("one", "m1", str(self.root / "note-1.md"))]
        self.one._wake_up()
        self.assertEqual(self.seen, [1])
        self.assertIsNone(self.counted())
        self.assertEqual(lanes.mid_turn(self.root), [])

    def test_the_turn_is_counted_once_however_often_it_is_finished(self):
        hand = lanes._Hand({"box": None}, None, "text")
        self.mine.record.start_no_card_turn("demo")
        self.mine.record.start_no_card_turn("demo")     # another message's turn, still open
        self.one._count_open(hand)
        self.assertEqual(self.counted(), 3)
        self.one._finished(hand)
        self.one._finished(hand)
        self.assertEqual(self.counted(), 2)

    def test_the_ties_message_counts_its_turn_open_until_it_ends(self):
        notes = [("one", "m1", str(self.root / "note-1.md")), ("two", "m2", str(self.root / "note-2.md"))]
        hand = lanes._Hand({"box": None}, None, "the message that wakes it")
        hand.wake, hand.recorded = True, False
        self.one._wake_left = tuple(notes)
        self.one.stopping.clear()
        self.one._wait_turns = lambda turns: True
        self.one._reconcile = lambda: None
        with self.one._ask_lock:
            self.one._workers["thread T1"] = {"name": "beta", "tag": hand, "id": "T1", "call": None,
                                               "path": "/root/beta", "kind": "thread"}
        self.one._card_for = lambda key, ident, tag, wait=False: None       # tied to no card
        told = self.one._check_ties(hand)
        self.assertEqual(told, cards.untied_text([("beta", "/root/beta")], notes))
        self.assertEqual(self.seen, [(1, ["demo"], True)])
        self.assertEqual(self.sent[0].kind, "ties")
        self.finish()
        self.assertIsNone(self.counted())
        self.assertEqual(lanes.mid_turn(self.root), [])

    def test_the_message_that_tells_of_work_with_no_known_card_counts_its_turn_open_until_it_ends(self):
        self.assertTrue(self.one._tell_unplaced([("beta", "completed")]))
        self.assertEqual(self.seen, [(1, ["demo"], True)])
        self.assertEqual(self.sent[0].kind, "unplaced")
        self.finish()
        self.assertIsNone(self.counted())
        self.assertEqual(lanes.mid_turn(self.root), [])

    def test_the_wake_turn_stays_counted_through_the_ties_message_that_follows_it(self):
        # the ties message is counted before the wake's own hand-over is finished: no moment between them
        self.one._woken = [("one", "m1", str(self.root / "note-1.md"))]
        self.one._wake_up()
        wake = self.sent[0]
        ties = lanes._Hand({"box": None}, None, "which workers are for which notes")
        self.one._count_open(ties)
        self.one._finished(wake)
        self.assertEqual(self.counted(), 1)
        self.assertEqual(lanes.mid_turn(self.root), ["demo"])
        self.one._finished(ties)
        self.assertEqual(lanes.mid_turn(self.root), [])
        self.finish()

    def test_the_message_that_tells_of_a_card_the_person_filed_is_not_counted(self):
        # its docstring says why: nothing a restart should tell the agent of, and the card's answer is posted already
        with mock.patch.object(cards, "filed_after_text", lambda card, section: "A card you answered stands in %s." % section):
            self.one._tell_filed("m1", "done")
        self.assertEqual(self.seen, [(None, [], False)])
        self.assertEqual(lanes.mid_turn(self.root), [])
        self.finish()


class HandOff(unittest.TestCase):
    """The handoff's own step, from the doc's end to the new conversation's start: nothing of the agent runs and the
    record counts no turn, so the operator's word that nothing runs is what a newer operator reads then."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="no-card-handoff-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), True)
        self.mine = lanes.Lanes(self.root, "http://127.0.0.1:1", self.root / "key", note=lambda words: None)
        self.addCleanup(self.mine.close_all)
        # the conversation at its safe moment, its doc kept: nothing of it runs
        self.one = SimpleNamespace(lane="demo", stopping=threading.Event(), _handoff_step=lambda: "written",
                                   handoff_marks=lambda: {"doc": str(self.root / "doc.md")},
                                   _nothing_running=lambda hold=True: True)
        self.mine._running["demo"] = self.one
        self.addCleanup(self.mine._running.pop, "demo", None)       # a stand-in: nothing for close_all to end
        self.mine._doc_text = lambda lane, path, kept=False: ("the doc", None)

    def test_the_operator_is_not_quiet_while_the_conversation_ends_for_its_doc_and_the_next_one_starts(self):
        seen = []

        def ended(one, path, text, wake=False):
            seen.append(self.mine.nothing_running())
            self.one.stopping.set()         # ended as start_fresh ends it: nothing of it runs any more
            seen.append(self.mine.nothing_running())
            return True

        self.mine._doc_ended = ended
        self.assertTrue(self.mine.nothing_running())
        self.assertTrue(self.mine.hand_off(self.one))
        self.assertEqual(seen, [False, False])
        self.assertTrue(self.mine.nothing_running())        # the step is over: the start, if any, marks the lane

    def test_a_step_that_breaks_leaves_the_operator_quiet_again(self):
        def broken(one, path, text, wake=False):
            raise RuntimeError("broke")

        self.mine._doc_ended = broken
        with self.assertRaises(RuntimeError):
            self.mine.hand_off(self.one)
        self.assertTrue(self.mine.nothing_running())


if __name__ == "__main__":
    unittest.main()
