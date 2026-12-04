"""Headless tickets, the operator's half (lanes.py "Headless tickets", cards.py): a subagent
started in a message of the operator's own with no card attached, or in a turn Claude Code runs
by itself that answers no card, is tied to a headless ticket the board makes for that message,
so it never runs tied to nothing. The orchestrator is driven with no program, against a board
that is a script, the way test_operator_live_tasks.py drives it.

  words     cards.new_ticket reads the board's answers as take_worker_card does (a 404 or a 403,
            sealed or not, is an older board or a door without the route); the ticket words for
            workers a restart cut off name no card and never a ticket's id
  ties      a worker started in the handoff turn, a woken conversation's first message or with
            no tag at all is tied to a ticket of that turn, one ticket for the turn however
            many workers and however often the board is asked; a worker with a named card, a
            note's card or a card's turn gets none, and a board without the route is asked once
  cycles    what a cycle of the agent's own started waits for the cycle's card, and is tied to a
            ticket only when it ends with none, the ticket of a ticket worker's hand-back
            included
  lists     a ticket is on the lists of cards with work running and of turns while its turn is
            open or a worker tied to it runs, and a worker that moved to a card leaves it
  no card   a ticket's worker is treated as one with no card: its end is told to the agent as
            work with no card known, nothing is posted, nothing is read off the board, its
            request for an OK and its blocked steps go where a cardless worker's go
  restart   the record holds a ticket worker with its ticket, the restart tells of it in words
            that name no card, keeps its tie, and brings back its ended result
  mid turn  a lane whose ticket worker runs is named by the record's mid_turn
  real      the operator's own calls against a scratch copy of the board with its lock on: the ask
            for a ticket is sealed and made once for an operation, the operator's list carries the
            ticket and its worker and turn events, and the board writes them on it

    python3 -B -m unittest tests/test_operator_tickets.py
"""

import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.parse
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402


class FakeBoard:
    """The board as a script: /headless makes a ticket once for each operation id, /worker-card/take hands over
    the cards named for the next subagents, and every call is kept."""

    def __init__(self):
        self.calls = []
        self.known = True           # False: an older board answers /headless with a 404
        self.unsealed = False       # with known False, the 404 comes with no seal, as an older board's does
        self.fail = 0               # the next calls to /headless that cannot reach the board
        self.takes = []             # the card named for each subagent that is asked about, in order (None for none)
        self.tickets = {}           # op -> id

    def call(self, method, route, query=None, body=None, timeout=30):
        query = dict(query or {})
        self.calls.append((method, route, query))
        if route == "/headless":
            if not self.known:
                if self.unsealed:
                    raise cards.Unsealed("an answer to /headless could not be checked as your board's", 404)
                return 404, {"error": "not found"}
            if self.fail:
                self.fail -= 1
                raise cards.BoardError("the board did not answer /headless")
            made = self.tickets.setdefault(query["op"], "h%d" % (len(self.tickets) + 1))
            return 200, {"ok": True, "id": made}
        if route == "/worker-card/take":
            return 200, {"ok": True, "box": self.takes.pop(0) if self.takes else None}
        raise AssertionError("an unexpected call to the board: %s %s" % (method, route))

    def routes(self, route):
        return [c for c in self.calls if c[1] == route]


def info(name="alpha", tag=None, ident=None, kind="task", **more):
    ident = ident or "task-" + name
    return {"name": name, "tag": tag, "task": ident if kind == "task" else None, "run": "run-" + name, "id": ident,
            "call": "toolu-" + name, "path": None if kind == "task" else "/root/" + name, "kind": kind,
            "prompt": None, "handed": None, "error": None, **more}


class Operator(unittest.TestCase):
    def setUp(self):
        self.owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None,
                                     notes=[], records=[], events=[])
        self.owner.record = SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: self.owner.records.append(fields),
                                            start_turn=lambda lane, card: None, end_turn=lambda lane, card: None,
                                            start_no_card_turn=lambda lane: None, end_no_card_turn=lambda lane: None)
        self.owner.note = self.owner.notes.append
        self.owner.work_event = lambda lane, event: self.owner.events.append(event)
        self.mine = lanes.Orchestrator(self.owner, "demo", "claude", "opus-test-1", "Opus 5.5", "/", "demo")
        self.board = self.mine.api = FakeBoard()
        self.mine.table = {"claude": {"late_work": agents.LATE_WAKE}}
        self.addCleanup(self.mine.stopping.set)
        binder = threading.Thread(target=self.mine._binder, daemon=True)
        binder.start()
        self.addCleanup(binder.join, 3)
        self.addCleanup(self.mine.stopping.set)

    # -- helpers
    def start(self, key, one, background=True):
        """A subagent begins (and runs in the background), as the client tells the operator, and the binder's answer is
        waited for."""
        self.mine._subagent_started(key, one)
        if background:
            self.mine._worker_started(key, one)
        binding = self.mine._bindings[key]
        self.assertTrue(until(binding.done.is_set, 5), "the binder never finished")
        return binding

    def card_of(self, key):
        with self.mine._ask_lock:
            one = self.mine._workers[key]
        return self.mine._card_for(key, one.get("id"), one["tag"], wait=False)

    def hand(self, card="m1"):
        return lanes._Hand({"box": card}, 1 if card else None, "text")

    def said(self, fragment):
        return [n for n in self.owner.notes if fragment in n]

    def recorded(self):
        return [one for fields in self.owner.records for one in fields.get("workers") or []]

    # -- words
    def test_the_ask_for_a_ticket_reads_the_boards_answers_as_the_ask_for_a_card_does(self):
        board = FakeBoard()
        self.assertEqual(cards.new_ticket(board, "demo", "handoff", "op1"), ("h1", True))
        self.assertEqual(board.calls, [("POST", "/headless", {"project": "demo", "kind": "handoff", "op": "op1"})])
        self.assertEqual(cards.new_ticket(board, "demo", "handoff", "op1"), ("h1", True), "the same op, the same ticket")
        board.known = False
        self.assertEqual(cards.new_ticket(board, "demo", "wake", "op2"), (None, False))      # 404
        board.unsealed = True
        self.assertEqual(cards.new_ticket(board, "demo", "wake", "op2"), (None, False))      # an unsealed 404
        board.fail = 1
        board.known = True
        with self.assertRaises(cards.BoardError):
            cards.new_ticket(board, "demo", "wake", "op3")
        # a 403 is a door that does not let the route through; any other answer is not a ticket
        for status, said, known in ((403, {"error": "no"}, False), (200, {"ok": True, "id": "m5"}, None),
                                    (200, {"ok": True}, None), (500, None, None), (200, {"ok": False, "id": "h4"}, None)):
            stub = SimpleNamespace(call=lambda *a, status=status, said=said, **k: (status, said))
            if known is False:
                self.assertEqual(cards.new_ticket(stub, "demo", "wake", "op"), (None, False), status)
            else:
                with self.assertRaises(cards.BoardError):
                    cards.new_ticket(stub, "demo", "wake", "op")
        self.assertTrue(cards.is_ticket("h12") and not cards.is_ticket("m12") and not cards.is_ticket(None)
                        and not cards.is_ticket("h0") and not cards.is_ticket("h1x") and not cards.is_ticket(12))

    def test_the_words_for_workers_a_restart_cut_off_name_no_card_when_the_card_is_a_ticket(self):
        workers = [{"name": "alpha", "id": "a1", "call": "toolu-1", "card": "h7"}]
        for agent in ("claude", "codex"):
            text = cards.workers_cut_off_text("h7", workers, agent)
            self.assertNotIn("h7", text)
            self.assertNotIn("card h", text)
            self.assertTrue(text.startswith("This message is from Facilitator's operator, not from a card. Facilitator "
                                            "quit while workers you started in a message from Facilitator's operator "
                                            "with no card attached were running"), text)
            self.assertIn("alpha", text)
            self.assertTrue(text.endswith(cards.CUT_OFF_END_NO_CARD), text)
            self.assertIn("/worker-card/move", text)
            self.assertNotIn("post on card", text)
            # a turn the ticket held open is no card's: the words add nothing for it
            self.assertEqual(cards.workers_cut_off_text("h7", workers, agent, held_open=True), text)
        # the same workers for a card read as before
        self.assertIn("for card m7", cards.workers_cut_off_text("m7", workers, "claude"))
        gone = cards.workers_cut_off_text("h7", [{"name": "alpha"}, {"name": "beta", "ended_unposted": True}], "claude",
                                          "A title", gone=True)
        self.assertNotIn("h7", gone)
        self.assertIn("in a message from Facilitator's operator with no card attached", gone)
        self.assertIn("post on the card it was for", gone)
        self.assertIn("- beta (it had already ended", gone)
        self.assertNotIn("A title", gone)
        self.assertIn("quit", cards.workers_cut_off_text("h7", workers, "claude", cause=None))
        dropped = cards.workers_cut_off_text("h7", workers, "claude", cause=cards.NETWORK_CUT)
        self.assertIn("The connection is back", dropped)

    # -- ties
    def test_a_worker_started_in_the_handoff_turn_is_tied_to_a_ticket_of_that_turn(self):
        tag = lanes._HandoffTurn("handoff")
        binding = self.start("t1", info("alpha", tag))
        self.assertEqual(self.board.routes("/headless"), [("POST", "/headless", {
            "project": "demo", "kind": "handoff", "op": tag.ticket_op})])
        self.assertEqual((binding.card, tag.ticket), ("h1", "h1"))
        self.assertEqual(self.card_of("t1"), "h1")
        self.assertEqual(self.mine._task_cards, {"task-alpha": "h1"})
        self.assertEqual(self.mine.live_cards(), {"h1"})
        self.assertEqual(self.recorded(), [{"card": "h1", "name": "alpha", "id": "task-alpha", "call": "toolu-alpha"}])
        # the board's rules hear it started on its ticket, once its card is known
        self.assertEqual([e for e in self.owner.events if e["what"] == "worker"],
                         [{"card": "h1", "what": "worker", "state": "started", "id": "task-alpha", "how": None}])
        self.assertTrue(self.said("tied a subagent started in a message with no card to that message's headless ticket"))

    def test_a_codex_subagent_started_in_the_first_message_after_a_handoff_is_tied_to_a_ticket(self):
        hand = self.hand(None)
        hand.kind = "wake"
        self.mine.agent = "codex"
        self.start("thread-1", info("worker", hand, ident="thread-1", kind="thread"))
        self.assertEqual([c[2]["kind"] for c in self.board.routes("/headless")], ["wake"])
        self.assertEqual((self.card_of("thread-1"), hand.ticket), ("h1", "h1"))
        self.assertEqual(self.mine.live_cards(), {"h1"})
        # the same for one that starts with no turn and no cycle open: the stand-in tag holds its ticket
        self.start("thread-2", info("loose", None, ident="thread-2", kind="thread"))
        self.assertEqual([c[2]["kind"] for c in self.board.routes("/headless")], ["wake", "loose"])
        self.assertEqual((self.card_of("thread-2"), self.mine._loose.ticket), ("h2", "h2"))
        self.assertEqual(self.mine.live_cards(), {"h1", "h2"})

    def test_two_workers_in_one_cardless_turn_share_one_ticket_and_a_retry_makes_none_more(self):
        tag = lanes._HandoffTurn("wind-down")
        self.board.fail = 1                 # the first try never reaches the board: asked again under the same op
        self.start("t1", info("alpha", tag))
        calls = self.board.routes("/headless")
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0][2]["op"], calls[1][2]["op"])
        self.assertEqual(self.card_of("t1"), "h1")
        before = len(self.board.calls)
        self.start("t2", info("beta", tag))
        self.assertEqual(self.card_of("t2"), "h1", "the same turn, the same ticket")
        self.assertEqual([c for c in self.board.calls[before:] if c[1] == "/headless"], [],
                         "a ticket the turn has needs no call to the board")
        self.assertEqual(len(self.board.tickets), 1)
        self.assertEqual(self.mine.live_cards(), {"h1"})
        # a turn of another kind has a ticket of its own
        self.start("t3", info("gamma", lanes._HandoffTurn("background")))
        self.assertEqual(self.card_of("t3"), "h2")
        # two tries that fail leave the worker with no card, as before, with a line in the log
        self.board.fail = 2
        self.start("t4", info("delta", lanes._HandoffTurn("switch")))
        self.assertIsNone(self.card_of("t4"))
        self.assertTrue(self.said("could not ask the board for a headless ticket"))

    def test_a_worker_with_a_named_card_a_notes_card_or_a_cards_turn_gets_no_ticket(self):
        tag = lanes._HandoffTurn("handoff")
        self.board.takes = ["m2"]
        self.start("t1", info("alpha", tag))
        self.assertEqual(self.card_of("t1"), "m2")
        self.assertIsNone(tag.ticket)
        # the card of the handoff note its brief names
        self.mine._notes_open = {"note-alpha.md": "m3"}
        self.start("t2", info("beta", tag, prompt="Carry on from /handoffs/note-alpha.md"))
        self.assertEqual(self.card_of("t2"), "m3")
        self.assertIsNone(tag.ticket)
        self.assertEqual(self.board.routes("/headless"), [])

    def test_a_worker_in_a_cards_turn_keeps_that_card_and_asks_for_no_ticket(self):
        hand = self.hand("m1")
        self.start("t1", info("alpha", hand))
        self.assertEqual(self.card_of("t1"), "m1")
        self.assertEqual(self.board.routes("/headless"), [])
        self.assertIsNone(hand.ticket)
        self.assertEqual(self.mine.live_cards(), {"m1"})

    def test_a_board_without_the_route_leaves_cardless_workers_as_today_and_is_asked_once(self):
        self.board.known = False
        tag = lanes._HandoffTurn("handoff")
        self.start("t1", info("alpha", tag))
        self.assertFalse(self.mine._tickets_known)
        self.assertIsNone(self.card_of("t1"))
        self.assertEqual(self.mine.live_cards(), set())
        self.start("t2", info("beta", lanes._HandoffTurn("switch")))
        self.assertEqual(len(self.board.routes("/headless")), 1, "a board that does not know the ask is not asked again")
        self.assertTrue(self.said("the board keeps no headless tickets"))
        # an older board's unsealed 404 is the same
        again = lanes.Orchestrator(self.owner, "demo", "claude", "opus-test-2", "Opus 5.5", "/", "demo")
        again.api = old = FakeBoard()
        old.known, old.unsealed = False, True
        self.addCleanup(again.stopping.set)
        threading.Thread(target=again._binder, daemon=True).start()
        again._subagent_started("t1", info("alpha", lanes._HandoffTurn("handoff")))
        self.assertTrue(until(lambda: again._bindings["t1"].done.is_set(), 5))
        self.assertFalse(again._tickets_known)

    # -- cycles
    def test_a_worker_started_in_a_cycle_that_answers_no_card_gets_a_cycle_ticket(self):
        cycle = acp.Cycle()
        self.mine._subagent_started("t1", info("alpha", cycle))
        self.mine._worker_started("t1", info("alpha", cycle))
        binding = self.mine._bindings["t1"]
        self.assertTrue(until(binding.done.is_set, 5))
        self.assertEqual(self.board.routes("/headless"), [], "a cycle's card is found when it ends")
        self.assertEqual((binding.card, self.mine.live_cards()), (None, set()))
        # the cycle ends, answering no worker's end and handing no report back: no card
        self.mine._cycle_ended(cycle)
        self.assertTrue(until(lambda: binding.card is not None and "t1" in self.mine._workers, 5))
        self.assertEqual([c[2]["kind"] for c in self.board.routes("/headless")], ["cycle"])
        self.assertEqual((binding.card, cycle.ticket if hasattr(cycle, "ticket") else None), ("h1", "h1"))
        self.assertEqual(self.mine.live_cards(), {"h1"})

    def test_a_worker_started_in_a_ticket_workers_hand_back_shares_its_ticket(self):
        first = self.start("t1", info("alpha", lanes._HandoffTurn("handoff")))
        self.assertEqual(first.card, "h1")
        # Claude Code runs a turn of its own to hand alpha's report back, and the agent starts beta in it
        cycle = acp.Cycle()
        cycle.handed = "task-alpha"
        self.mine._subagent_started("t2", info("beta", cycle))
        self.mine._worker_started("t2", info("beta", cycle))
        self.mine._cycle_ended(cycle)
        self.assertEqual(cycle.card, "h1")
        second = self.mine._bindings["t2"]
        self.assertTrue(until(lambda: second.card == "h1", 5), second.card)
        self.assertEqual(len(self.board.routes("/headless")), 1, "it shares the ticket: no second call")
        self.assertEqual(self.mine.live_cards(), {"h1"})

    def test_a_worker_started_in_a_cycle_whose_card_is_found_goes_to_that_card_as_before(self):
        self.board.takes = ["m4"]
        self.start("t1", info("alpha", self.hand("m4")))
        cycle = acp.Cycle()
        cycle.handed = "task-alpha"
        self.mine._subagent_started("t2", info("beta", cycle))
        self.mine._worker_started("t2", info("beta", cycle))
        self.assertTrue(until(self.mine._bindings["t2"].done.is_set, 5))
        self.mine._cycle_ended(cycle)
        self.assertEqual(cycle.card, "m4")
        self.assertEqual(self.card_of("t2"), "m4")
        self.assertEqual(self.board.routes("/headless"), [])
        self.assertEqual(self.mine.live_cards(), {"m4"})

    # -- lists
    def test_a_ticket_is_listed_and_in_turns_while_its_turn_is_open(self):
        tag = lanes._HandoffTurn("handoff")
        tag.ticket = "h4"
        other = lanes._HandoffTurn("handoff")
        self.mine.client = SimpleNamespace(open_tags=lambda: [tag, other, None, self.hand("m1")],
                                           open_call_tags=lambda workers=True: [], turns_open=lambda: 4,
                                           cycle_open=lambda: False)
        self.assertEqual(self.mine.live_cards(), {"h4"})
        self.assertEqual(self.mine.live_turns(), {"h4"})
        self.mine.client = SimpleNamespace(open_tags=lambda: [other], open_call_tags=lambda workers=True: [])
        self.assertEqual((self.mine.live_cards(), self.mine.live_turns()), (set(), set()))
        # a command that runs on after a turn of a message with no card (Codex): the ticket stays listed
        hand = self.hand(None)
        hand.ticket = "h5"
        self.mine.client = SimpleNamespace(open_tags=lambda: [], open_call_tags=lambda workers=True: [hand])
        self.assertEqual(self.mine.live_cards(), {"h5"})

    def test_a_worker_that_moved_to_a_card_leaves_its_ticket_and_answers_from_null(self):
        tag = lanes._HandoffTurn("handoff")
        self.start("t1", info("alpha", tag))
        self.assertEqual(self.mine.live_cards(), {"h1"})
        done, said = self.mine.move_worker(self.mine.name, "task-alpha", "m2", False)
        self.assertEqual((done, said), (True, {"ok": True, "from": None}))
        self.assertEqual((self.card_of("t1"), self.mine.live_cards()), ("m2", {"m2"}))
        # also=1 has no card to keep counting for, so only the new card is kept
        self.start("t2", info("beta", tag))
        self.assertEqual(self.card_of("t2"), "h1")
        self.assertEqual(self.mine.move_worker(self.mine.name, "task-beta", "m3", True), (True, {"ok": True, "from": None}))
        self.assertEqual(self.mine.live_cards(), {"m2", "m3"})
        self.assertEqual(self.mine.move_worker(self.mine.name, "task-beta", "m3", True),
                         (True, {"ok": True, "from": "m3", "unchanged": True}))

    def test_a_later_run_of_a_ticket_worker_keeps_its_ticket_in_a_cards_turn(self):
        self.start("t1", info("alpha", lanes._HandoffTurn("handoff")))
        self.mine._worker_ended("t1", info("alpha", lanes._HandoffTurn("handoff")), "completed")
        self.mine._settle(list(self.mine._results), "dropped")
        # SendMessage carries it on in a turn on card m5: a run of the same task under a key of its own
        later = info("alpha", self.hand("m5"), call="toolu-resumed")
        self.mine._subagent_started("t2", later)
        self.mine._worker_started("t2", later)
        self.assertTrue(until(self.mine._bindings["t2"].done.is_set, 5))
        self.assertEqual(self.card_of("t2"), "h1", "a worker keeps its card for every later run, a ticket included")
        self.assertEqual(len(self.board.routes("/headless")), 1)

    # -- no card
    def test_a_ticket_workers_claude_result_is_not_posted_and_the_agent_is_told_as_today(self):
        self.mine.client = SimpleNamespace(turns_open=lambda: 0, cycle_open=lambda: False, own_idle_seconds=lambda: 1e6,
                                           open_tags=lambda: [], open_call_tags=lambda workers=True: [],
                                           reconcile=lambda why: None)
        told = []
        self.mine._tell_unplaced = lambda works: told.append(works) or True
        self.mine._tell_late = lambda *a, **k: told.append(("late", a)) or True
        tag = lanes._HandoffTurn("handoff")
        one = info("alpha", tag)
        self.start("t1", one)
        with mock.patch.object(lanes, "WORKER_SETTLE", 0):
            self.mine._worker_ended("t1", one, "completed")
            result = self.mine._results[0]
            self.assertEqual(result.card, "h1")
            self.assertEqual(self.mine.live_cards(), {"h1"}, "its ticket stays green while its result waits")
            self.assertTrue(until(result.ref_ready.is_set, 5))
            self.assertIsNone(result.ref, "nothing is read off the board for a ticket's result")
            self.assertTrue(until(lambda: told, 10), "the agent was never told")
        self.assertEqual(told, [[("alpha", "completed")]])
        self.assertEqual(self.mine._telling, {})
        self.assertEqual([c for c in self.board.calls if c[1] not in ("/headless", "/worker-card/take")], [],
                         "nothing was read off the board or posted on it")
        self.assertEqual(self.mine.live_cards(), set())
        # what the agent writes in answer is posted nowhere: a result for a ticket drops
        again = lanes._Result("h1", "r", "k", "alpha", "completed")
        self.mine._results.append(again)
        self.mine._post_result("h1", "I checked it.", None, self.mine._take_results([again]))
        self.assertEqual((again.state, self.mine._results), ("dropped", []))
        self.assertTrue(self.said("nothing was posted"))
        self.mine._post_steps("h1", [{"id": "s1"}])
        self.assertEqual([c for c in self.board.calls if c[1] not in ("/headless", "/worker-card/take")], [])

    def test_a_cycle_that_answers_a_ticket_workers_end_posts_nothing_and_leaves_the_end_to_be_told(self):
        one = info("alpha", lanes._HandoffTurn("handoff"))
        self.start("t1", one)
        self.mine._worker_ended("t1", one, "completed")
        result = self.mine._results[0]
        cycle = acp.Cycle()
        cycle.runs = [result.run]
        with mock.patch.object(cycle, "last_message", lambda: "Here is what I found."):
            posted = []
            self.mine._post_cycle = lambda *a: posted.append(a)
            self.mine._cycle_ended(cycle)
        self.assertEqual(posted, [], "no card to post on")
        self.assertEqual(result.state, "pending", "its end is told to the agent once it is quiet")
        self.assertEqual(self.mine.live_cards(), {"h1"})

    def test_a_ticket_workers_codex_late_work_is_told_as_unplaced_and_never_falls_to_the_last_card(self):
        self.mine._last_card = "m9"
        told = []
        self.mine._tell_unplaced = lambda works: told.append(works) or True
        self.mine._tell_late = lambda *a, **k: told.append(("late", a)) or True
        self.mine.client = SimpleNamespace(title=lambda call: "a command", open_tags=lambda: [],
                                           open_call_tags=lambda workers=True: [])
        tag = lanes._HandoffTurn("handoff")
        tag.ticket = "h1"
        with mock.patch.object(lanes, "LATE_SECONDS", 1):
            self.mine._late({"title": "run it", "status": "completed", "toolCallId": "c1"}, tag)
            self.assertEqual(self.mine.live_cards(), {"h1"}, "its ticket stays listed while the late work waits")
            self.assertTrue(until(lambda: told, 10))
        self.assertEqual(told, [[("run it", "completed")]])
        self.assertEqual(self.mine._telling, {})
        # a handoff turn with no ticket answers no card either: its late work is told as work with no card known,
        # never as the most recent card's
        told.clear()
        with mock.patch.object(lanes, "LATE_SECONDS", 0):
            self.mine._late({"title": "run it", "status": "completed", "toolCallId": "c2"}, lanes._HandoffTurn("handoff"))
            self.assertTrue(until(lambda: told, 5))
        self.assertEqual(told, [[("run it", "completed")]])
        self.assertEqual(self.mine._telling, {})

    def test_a_ticket_workers_request_for_an_ok_goes_where_a_cardless_workers_goes_today(self):
        tag = lanes._HandoffTurn("handoff")
        self.start("t1", info("alpha", tag))
        asked = []
        self.mine._post_ask = lambda card, request, asking=None: asked.append(card) and False
        self.mine._omni = lambda request: "m7"
        request = SimpleNamespace(worker="t1", step={"tool": "Bash"}, options=[], done=threading.Event(), turn=None,
                                  explaining=None)
        self.mine._ask(request)
        self.assertEqual(asked, ["m7"], "the project's newest free Omni ticket, as for a worker with no card")
        # one asked in a turn on a card goes on that turn's card
        turn = SimpleNamespace(tag=self.hand("m5"))
        again = SimpleNamespace(worker="t1", step={"tool": "Bash"}, options=[], done=threading.Event(), turn=turn,
                                explaining=None)
        asked.clear()
        self.mine._ask(again)
        self.assertEqual(asked, ["m5"])
        # and a turn that is the ticket's own never takes a request: a ticket is no card
        held = lanes._Hand({"box": "h1"}, None, "text")
        third = SimpleNamespace(worker=None, step={"tool": "Bash"}, options=[], done=threading.Event(),
                                turn=SimpleNamespace(tag=held), explaining=None)
        asked.clear()
        self.mine._ask(third)
        self.assertEqual(asked, ["m7"])

    def test_a_ticket_workers_blocked_steps_are_shown_under_no_card(self):
        self.mine._last_card = "m9"
        tag = lanes._HandoffTurn("handoff")
        self.start("t1", info("alpha", tag))
        posted = []
        self.mine._post_steps = lambda card, steps: posted.append((card, steps))
        self.mine._stray = [(("t1", "task-alpha", tag), {"id": "s1"})]
        with mock.patch.object(lanes, "GATHER_SECONDS", 0):
            self.mine._post_stray()
        self.assertEqual(posted, [], "a ticket's worker has no card, so its steps never go under the most recent one")
        # a step nothing owns still goes under the agent's most recent card
        self.mine._stray = [(None, {"id": "s2"})]
        with mock.patch.object(lanes, "GATHER_SECONDS", 0):
            self.mine._post_stray()
        self.assertEqual(posted, [("m9", [{"id": "s2"}])])
        # so does a step of a cycle of the agent's own whose card is not known yet (it still runs), as before
        self.mine._stray = [((None, None, acp.Cycle()), {"id": "s3"})]
        with mock.patch.object(lanes, "GATHER_SECONDS", 0):
            self.mine._post_stray()
        self.assertEqual(posted, [("m9", [{"id": "s2"}]), ("m9", [{"id": "s3"}])])

    def test_check_ties_still_tells_of_a_ticket_worker_while_a_notes_card_has_none(self):
        hand = self.hand(None)
        hand.kind = "wake"
        self.start("t1", info("alpha", hand))
        self.assertEqual(self.card_of("t1"), "h1")
        self.mine._wake_left = (("note", "m5", "/handoffs/note.md"),)
        sent = []
        self.mine._prompt = lambda told, text: sent.append(text) or SimpleNamespace()
        self.mine._finish_told = lambda told, turn: None
        text = self.mine._check_ties(hand)
        self.assertEqual(sent, [text])
        self.assertIn("alpha", text)

    # -- restarts
    def test_the_record_holds_a_ticket_worker_with_its_ticket_and_a_restart_ties_it_back_and_tells_of_it(self):
        tag = lanes._HandoffTurn("handoff")
        self.start("t1", info("alpha", tag))
        self.assertEqual(self.recorded()[-1]["card"], "h1")
        # a restart: the record's workers are cut off and tied back by their IDs, and the ticket's tie is kept
        # although the board shows no card of that id
        fresh = lanes.Orchestrator(self.owner, "demo", "claude", "opus-test-3", "Opus 5.5", "/", "demo")
        self.addCleanup(fresh.stopping.set)
        fresh.api = FakeBoard()
        recorded = [{"card": "h1", "name": "alpha", "id": "task-alpha", "call": "toolu-alpha"},
                    {"card": "m5", "name": "beta", "id": "task-beta", "call": "toolu-beta"}]
        fresh._cut_off_workers = [dict(one) for one in recorded]
        fresh._tie_recorded(recorded)
        self.assertEqual(fresh._task_cards, {"task-alpha": "h1", "task-beta": "m5"})
        told = []
        fresh._tell_workers_cut_off = lambda *args, **k: told.append(args)
        fresh.api.call = lambda method, route, query=None, body=None, timeout=30: (
            (200, {"box": None}) if route == "/fresh" else (200, {"busy": {}, "boxes": [
                {"id": "m6", "title": "Another card"}]}))
        fresh._take_up_again()
        # the card the board no longer shows takes no worker back; a ticket is no card the board shows
        self.assertEqual(fresh._task_cards, {"task-alpha": "h1"})
        self.assertEqual([(args[0], [w["name"] for w in args[1]]) for args in told], [("h1", ["alpha"]), ("m5", ["beta"])])

    def test_an_ended_ticket_workers_result_restored_after_a_restart_is_told_as_unplaced(self):
        told = []
        self.mine._tell_unplaced = lambda works: told.append(works) or True
        self.mine.client = SimpleNamespace(turns_open=lambda: 0, cycle_open=lambda: False, own_idle_seconds=lambda: 1e6,
                                           open_tags=lambda: [], open_call_tags=lambda workers=True: [])
        ended = [{"card": "h1", "name": "alpha", "ended": "completed", "id": "task-alpha", "call": "toolu-alpha"}]
        made = self.mine._restore_ended({}, ended)
        self.assertEqual([r.card for r in made], ["h1"])
        with mock.patch.object(lanes, "WORKER_SETTLE", 0):
            self.mine._start_restored(made)
            self.assertTrue(until(lambda: told, 10), "the agent was never told")
        self.assertEqual(told, [[("alpha", "completed")]])
        self.assertEqual([c for c in self.board.calls], [], "nothing was read off the board for a ticket")

    # -- mid turn
    def test_mid_turn_names_a_lane_whose_ticket_worker_runs(self):
        folder = tempfile.mkdtemp(prefix="operator-tickets-")
        self.addCleanup(shutil.rmtree, folder, True)
        record = {"agents": [
            {"lane": "demo", "state": "running", "workers": [{"card": "h1", "name": "alpha", "id": "a1"}]},
            {"lane": "quiet", "state": "running", "workers": []}]}
        (Path(folder) / lanes.RECORD_FILE).write_text(json.dumps(record))
        self.assertEqual(lanes.mid_turn(folder), ["demo"])


class Real(unittest.TestCase):
    """The operator's calls against a scratch copy of the board with its lock on (a folder of its own)."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-tickets-board-")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            assert agent_operator.make_secret(cls.folder / "operator.key")
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    def operator(self):
        return cards.Board(self.board.base, self.board.key_file, self.folder / "operator.key")

    def test_the_ask_is_sealed_and_made_once_for_an_operation_and_the_list_carries_the_ticket(self):
        operator, ask = self.operator(), "/headless?" + urllib.parse.urlencode(
            {"project": "facilitator", "kind": "handoff", "op": "op-real-0000001"})
        # only the operator makes one: an agent with the board's key alone, and a page, are refused
        self.assertEqual(self.board.call("POST", ask, "")[0], 403)
        self.assertEqual(self.board.call("POST", ask, "", page=True)[0], 403)
        first = cards.new_ticket(operator, "facilitator", "handoff", "op-real-0000001")
        self.assertRegex(first[0], r"^h[1-9][0-9]*$")
        self.assertEqual(first[1], True)
        self.assertEqual(cards.new_ticket(operator, "facilitator", "handoff", "op-real-0000001"), first)
        second = cards.new_ticket(operator, "facilitator", "wake", "op-real-0000002")
        self.assertNotEqual(second[0], first[0])
        # the board's seal is on its answer: an operator with another key could not act on it
        stranger = self.root / "stranger.key"
        stranger.write_text(agent_operator.make_secret(self.root / "scratch.key") + "\n")
        with self.assertRaises(cards.Unsealed):
            cards.new_ticket(cards.Board(self.board.base, self.board.key_file, stranger), "facilitator", "wake",
                             "op-real-0000003")
        # the operator's list names the ticket and a worker and a turn of it, and the board writes them on it
        ticket = first[0]
        said, known = cards.send_live_work(operator, "facilitator", "9f2c4e1a7b3d5f60", 1, [ticket], turns=[ticket], events=[
            {"n": 1, "card": ticket, "what": "worker", "state": "started", "id": "task-alpha"},
            {"n": 2, "card": ticket, "what": "turn", "state": "started"}])
        self.assertTrue(known)
        self.assertEqual(said["cards"], [], "a ticket is no card the board took")
        kept = {t["id"]: t for t in json.loads((self.board.data / "state.json").read_text())["headless"]}
        self.assertEqual((kept[ticket]["flag"], kept[ticket]["kind"], kept[ticket]["by"]), (True, "handoff", "operator"))
        self.assertTrue(kept[ticket]["green_ts"])
        status, thread = self.board.call("GET", "/thread?box=" + ticket)
        self.assertEqual(status, 200, thread)
        rows = [(m["kind"], m.get("what"), m.get("state"), m.get("worker")) for m in thread["messages"]]
        self.assertEqual(rows, [("ticket", None, None, None), ("ticket.event", "worker", "started", "task-alpha"),
                                ("ticket.event", "turn", "started", None)])
        # the worker ends and the list empties: the ticket is no longer green, and its time is kept
        cards.send_live_work(operator, "facilitator", "9f2c4e1a7b3d5f60", 2, [], turns=[], events=[
            {"n": 3, "card": ticket, "what": "worker", "state": "ended", "id": "task-alpha", "how": "finished"}])
        kept = {t["id"]: t for t in json.loads((self.board.data / "state.json").read_text())["headless"]}
        self.assertEqual(kept[ticket]["flag"], False)
        self.assertNotIn("green_ts", kept[ticket])
        self.assertIn("ended", kept[ticket])


if __name__ == "__main__":
    unittest.main()
