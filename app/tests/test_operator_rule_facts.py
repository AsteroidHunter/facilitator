"""What the operator tells the board's rules (events and rules, the top of server.py): a turn or a
worker of a lane's agent started or ended. It goes in the call the operator already makes for
the green (POST /live-work, the list of cards with work running), never in a second report, so
this is that call's sender and the Orchestrator's facts, with a scripted board.

  join      a fact is told in the next /live-work, at once, beside the list and the cards a turn
            is open on; the same call carries both; each fact once, by its n, and kept for a
            board that cannot be reached; an older board is told none and the facts are let go
  worker    a worker is reported as started once the board has said which card the agent named
            for it (never on the card of the turn that started it), as ended when it ends (a
            stop as stopped, a pause none) and as cut off when the agent is ended with it running
  turn      a hand-over's start and finish; the cards a turn is open on

    python3 -B -m unittest tests/test_operator_rule_facts.py -v
"""

import json
import re
import shutil
import sys
import tempfile
import threading
import time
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
from scratch_board import until  # noqa: E402
from test_operator_green import FakeBoard  # noqa: E402


class Join(unittest.TestCase):
    """Lanes with stand-in agents and a scripted board for each lane."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-rule-facts-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.boards, self.cards, self.turns = {}, {}, {}
        patch = mock.patch.object(lanes, "board_of", lambda owner, lane: self.boards.setdefault(lane, FakeBoard()))
        patch.start()
        self.addCleanup(patch.stop)

    def make(self, *names):
        mine = lanes.Lanes(self.root, "http://127.0.0.1:1", self.root / "key", note=lambda text: None)
        self.addCleanup(mine.close_all)
        for lane in names:
            self.cards[lane], self.turns[lane] = set(), set()
            mine._running[lane] = SimpleNamespace(
                lane=lane, stopping=threading.Event(), live_cards=lambda lane=lane: set(self.cards[lane]),
                live_turns=lambda lane=lane: set(self.turns[lane]), live_bindings=lambda ends: None,
                end=lambda state=None: None)
        return mine

    def sent(self, lane="demo"):
        return self.boards.setdefault(lane, FakeBoard()).lists()

    def facts(self, lane="demo"):
        return [f for one in self.sent(lane) for f in one.get("events", [])]

    def test_a_fact_is_told_at_once_in_the_call_that_carries_the_list_and_the_turns(self):
        mine = self.make("demo")
        self.cards["demo"], self.turns["demo"] = {"m1"}, {"m2"}
        mine.work_event("demo", {"card": "m2", "what": "turn", "state": "started", "id": None, "how": None})
        self.assertTrue(until(lambda: self.sent(), 3))
        self.assertEqual(len(self.boards["demo"].calls), 1, "one call, not a second report beside the list")
        [one] = self.sent()
        self.assertEqual((one["cards"], one["turns"]), (["m1"], ["m2"]))
        self.assertEqual(one["events"], [{"n": 1, "card": "m2", "what": "turn", "state": "started"}])

    def test_each_fact_goes_once_with_the_next_n_and_the_list_alone_carries_none_later(self):
        mine = self.make("demo")
        for state in ("started", "ended"):
            mine.work_event("demo", {"card": "m2", "what": "worker", "state": state, "id": "a-1",
                                     "how": "finished" if state == "ended" else None})
            self.assertTrue(until(lambda: self.facts() and self.facts()[-1]["state"] == state, 3))
        self.assertEqual([f["n"] for f in self.facts()], [1, 2])
        self.assertEqual(self.facts()[1]["how"], "finished")
        mine.live_changed("demo")
        self.cards["demo"] = {"m5"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.sent()) >= 3, 3))
        self.assertEqual([f["n"] for f in self.facts()], [1, 2], "a fact told is not told again")
        self.assertNotIn("events", self.sent()[-1])

    def test_facts_wait_for_a_board_that_cannot_be_reached_and_go_when_it_can(self):
        self.boards["demo"] = FakeBoard(raises=cards.BoardError("no answer"))
        mine = self.make("demo")
        mine.work_event("demo", {"card": "m2", "what": "turn", "state": "ended"})
        self.assertTrue(until(lambda: self.boards["demo"].calls, 3))
        self.assertEqual(mine._work_out["demo"][0]["n"], 1, "kept")
        self.boards["demo"].raises = None
        mine.live_resend()
        self.assertTrue(until(lambda: self.facts(), 8))
        self.assertEqual([f["n"] for f in self.facts()], [1])
        self.assertTrue(until(lambda: "demo" not in mine._work_out, 3))

    def test_an_older_board_is_told_none_and_the_facts_are_let_go(self):
        self.boards["demo"] = FakeBoard(404, {"error": "not found"})
        mine = self.make("demo")
        mine.work_event("demo", {"card": "m2", "what": "turn", "state": "started"})
        self.assertTrue(until(lambda: self.boards["demo"].calls, 3))
        self.assertTrue(until(lambda: "demo" not in mine._work_out, 3))
        # from then on it hears the rounds alone, as before the facts: a new fact sends nothing at once
        calls = len(self.boards["demo"].calls)
        mine.work_event("demo", {"card": "m2", "what": "turn", "state": "ended"})
        time.sleep(1)
        self.assertEqual(len(self.boards["demo"].calls), calls)

    def test_the_most_kept_is_the_most_the_board_takes_in_one_message(self):
        # a message with more would be refused whole, and the lane's list with it
        board = re.search(r"^LIVE_EVENTS_MAX = (\d+)", (HERE.parent / "server.py").read_text(), re.M)
        self.assertEqual(lanes.WORK_KEPT, int(board[1]))

    def test_at_most_the_newest_ones_are_kept(self):
        mine = self.make()
        for _ in range(lanes.WORK_KEPT + 20):
            mine.work_event("demo", {"card": "m2", "what": "turn", "state": "started"})
        self.assertEqual((len(mine._work_out["demo"]), mine._work_out["demo"][-1]["n"]),
                         (lanes.WORK_KEPT, lanes.WORK_KEPT + 20))


class Facts(unittest.TestCase):
    """What one Orchestrator makes of its workers and turns."""

    def orchestrator(self):
        record = SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: None,
                                 start_turn=lambda lane, card: None, end_turn=lambda lane, card: None,
                                 start_no_card_turn=lambda lane: None, end_no_card_turn=lambda lane: None)
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None,
                                notes=[], record=record, told=[])
        owner.note = owner.notes.append
        owner.work_event = lambda lane, fact: owner.told.append(fact)
        mine = lanes.Orchestrator(owner, "demo", "claude", "Beta", "Opus 5.5", "/", "demo")
        mine.api = FakeBoard()
        self.addCleanup(mine.stopping.set)
        return mine

    @staticmethod
    def worker(mine, key, tag, **more):
        mine._workers[key] = {"name": "beta", "tag": tag, "id": "a-" + key, "call": key, "path": None, "kind": "task",
                              **more}

    @staticmethod
    def told(mine):
        return [(f["what"], f["state"], f["card"], f.get("id"), f.get("how")) for f in mine.owner.told]

    def test_a_worker_is_reported_as_started_once_its_card_is_known_and_never_before(self):
        mine = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        binding = lanes._Binding()
        mine._bindings["k1"] = binding
        self.worker(mine, "k1", hand)
        mine._report_workers()
        self.assertEqual(self.told(mine), [], "the board has not said which card the agent named for it")
        binding.card = "m9"
        binding.done.set()
        mine._report_workers()
        mine._report_workers()
        self.assertEqual(self.told(mine), [("worker", "started", "m9", "a-k1", None)], "on the named card, once")

    def test_a_worker_the_board_named_no_card_for_is_reported_on_the_card_of_its_turn(self):
        mine = self.orchestrator()
        self.worker(mine, "k1", lanes._Hand({"box": "m2"}, 1, "text"))
        mine._report_workers()
        self.assertEqual(self.told(mine), [("worker", "started", "m2", "a-k1", None)])

    def test_a_worker_that_ends_is_reported_finished_and_one_that_is_stopped_as_stopped(self):
        mine = self.orchestrator()
        for key, status, how in (("k1", "completed", "finished"), ("k2", "stopped", "stopped")):
            self.worker(mine, key, lanes._Hand({"box": "m2"}, 1, "text"))
            mine._report_workers()
            mine.owner.told.clear()
            mine._worker_ended(key, {"id": "a-" + key, "tag": mine._workers[key]["tag"], "name": "beta", "run": 1},
                               status)
            self.assertEqual(self.told(mine), [("worker", "ended", "m2", "a-" + key, how)], status)

    def test_a_worker_that_ends_before_its_start_was_reported_is_reported_started_then_ended(self):
        mine = self.orchestrator()
        self.worker(mine, "k1", lanes._Hand({"box": "m2"}, 1, "text"))
        mine._worker_ended("k1", {"id": "a-k1", "tag": mine._workers.get("k1", {}).get("tag"), "name": "beta",
                                  "run": 1}, "stopped")
        self.assertEqual([f[1] for f in self.told(mine)], ["started", "ended"])

    def test_a_workers_long_name_is_cut_to_what_the_board_takes(self):
        mine = self.orchestrator()
        self.worker(mine, "k1", lanes._Hand({"box": "m2"}, 1, "text"), id=None, name="n" * 400)
        mine._report_workers()
        [(_, _, _, ident, _)] = self.told(mine)
        self.assertEqual(len(ident), lanes.WORK_ID_MAX)

    def test_a_pause_is_no_end(self):
        mine = self.orchestrator()
        self.worker(mine, "k1", lanes._Hand({"box": "m2"}, 1, "text"))
        mine._report_workers()
        mine.owner.told.clear()
        mine._worker_ended("k1", {"id": "a-k1", "tag": None, "name": "beta", "run": 1}, acp.PAUSED)
        self.assertEqual(self.told(mine), [])
        self.assertIn("k1", mine._workers)

    def test_the_agent_ended_with_a_worker_running_cuts_it_off_and_its_ends_after_are_not_reported(self):
        mine = self.orchestrator()
        self.worker(mine, "k1", lanes._Hand({"box": "m2"}, 1, "text"))
        mine._report_workers()
        mine.owner.told.clear()
        mine.end()
        self.assertEqual(self.told(mine), [("worker", "ended", "m2", "a-k1", "cut off")])
        mine.owner.told.clear()
        mine._worker_ended("k1", {"id": "a-k1", "tag": None, "name": "beta", "run": 1}, "stopped")
        self.assertEqual(self.told(mine), [])

    def test_the_cards_a_turn_is_open_on_are_the_open_hand_overs_and_not_a_finished_one(self):
        mine = self.orchestrator()
        one, two = lanes._Hand({"box": "m1"}, 1, "text"), lanes._Hand({"box": "m2"}, None, "text")
        three = lanes._Hand({"box": "m3"}, 2, "text")
        three.finished = True
        mine._open_hands.update({one, two, three})
        self.assertEqual(mine.live_turns(), {"m1", "m2"})
        mine._finished(one)
        self.assertEqual(mine.live_turns(), {"m2"})
        self.assertEqual(self.told(mine), [("turn", "ended", "m1", None, None)])
        mine.stopping.set()
        self.assertEqual(mine.live_turns(), set())


if __name__ == "__main__":
    unittest.main()
