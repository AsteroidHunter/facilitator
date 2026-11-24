"""The card an agent names for the subagent it starts: right before it starts one, the
agent makes one call to the board (POST /worker-card, a command inside its turn, no
turn of its own, nothing posted on any card), and the operator ties the next subagent
it starts to that card, for every run of it: its result, its idle notices, its
requests for an OK, its blocked steps, the record and the handoff list. With no call,
or a refused one, the subagent keeps the card of the turn or cycle it was started in,
as before.

  routes     the take is sealed for this Mac's operator, and both calls are let through
             the agent door by project=, and counted as the lane in touch
  board      the call is the lane's agent's alone, and checks the card: it must be on
             the board, not in the Bin, in the agent's own project, and the agent must
             be the one the lane's listen call last named; each refusal says what to
             do. One call is kept for each agent of a project, the newest replacing
             an older one, in memory only and with nothing saved. The operator's take
             hands it over once, and drops every other call of the lane (another
             agent's, a call no subagent followed); a card binned meanwhile is not
             handed over; only the operator takes, and a page asks neither
  take       cards.take_worker_card answers the card, and whether the board knows the
             route (a 404 or a 403, sealed or not, says an older board or a door that
             does not let it through)
  binder     the operator asks the board when a subagent starts, on a thread of its own,
             so the reader of the agent's messages never waits; a board that does not
             know the route is asked no more, one that cannot be reached leaves the
             subagent with the card of its turn, and the thread goes on; with no call,
             or one the board answered after a cycle took the end, a result goes where
             it went before any call; a blocked step, a worker's or a cycle's own, goes
             on the card of its turn or cycle as known once the gather is over
  operator   end to end, the real operator and the scripted agent
             (fixtures/fake_acp_agent.py, FAKE_ACP_WORKERS) on a scratch board with its
             lock on: a worker named for another card reports there (its result, a later
             run's idle notice, its blocked steps, its request for an OK, the record a
             restart reads), also one started in a cycle with no card's turn open; the
             newest call before a start wins; a call no subagent followed is let go once
             the agent is quiet; a refused call leaves the worker on its turn's card; a
             crash on one card names only that card's subagents, and a worker tied to
             another card is told of there; a worker carried on after a quit keeps the
             card it was named for; no real claude, codex or node is started (Codex's
             subagents: test_operator_codex.py)

    python3 -B -m unittest tests/test_worker_card.py -v
"""

import asyncio
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import test_events_stream as E  # noqa: E402
from scratch_board import WindowBoard, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
S = E.S
NAME = "opus-irm-15-1"
AGENT_ONLY = {"error": "only the lane's agent asks this"}
OPERATOR_ONLY = {"error": "only Facilitator's operator takes the card an agent named for its next subagent"}


class Routes(unittest.TestCase):
    def test_sealed_for_this_macs_operator_and_let_through_the_door_by_project(self):
        self.assertIn(("POST", "/worker-card/take"), operator_link.SEALED_ROUTES)
        self.assertNotIn(("POST", "/worker-card"), operator_link.SEALED_ROUTES)
        for route in ("/worker-card", "/worker-card/take"):
            self.assertEqual(operator_link.AGENT_ROUTES[("POST", route)], "project", route)
            self.assertEqual(S.LANE_ROUTES[route], "project", route)
            [found] = [r for r in S.ROUTES if getattr(r, "path", None) == route]
            self.assertEqual(found.methods, {"POST"}, route)


class BoardSide(E.Board):
    """The routes through the board's own application, a copy of the board with no lock."""

    def setUp(self):
        super().setUp()
        for patch in (mock.patch.object(S, "_worker_cards", {}, create=True),
                      mock.patch.dict(S._agent_names)):
            patch.start()
            self.addCleanup(patch.stop)

    @staticmethod
    def query(**fields):
        return urllib.parse.urlencode({k: v for k, v in fields.items() if v is not None})

    async def name(self, box="m1", agent=NAME, project="facilitator", page=False):
        ask = self.page if page else self.agent
        return await ask("POST", "/worker-card", self.query(project=project, box=box, agent=agent))

    async def take(self, agent=NAME, project="facilitator", page=False):
        ask = self.page if page else self.agent
        return await ask("POST", "/worker-card/take", self.query(project=project, agent=agent))

    def other_project(self):
        """A second project, with the third card."""
        for patch in (mock.patch.object(S, "LANES", S.LANES + ("other",)), mock.patch.dict(S._agent_names, {"other": None})):
            patch.start()
            self.addCleanup(patch.stop)
        with S._lock:
            S._box("m3")["project"] = "other"

    def test_a_named_card_is_taken_once_by_the_operator(self):
        async def go():
            disk = self.saved()["rev"]
            _, before = await self.page("GET", "/state")
            self.assertEqual(await self.name("m1"), (200, {"ok": True, "box": "m1"}))
            # nothing is saved and no card changes: the call is kept in memory alone
            self.assertEqual(self.saved()["rev"], disk)
            _, after = await self.page("GET", "/state")
            self.assertEqual(after["boxes"], before["boxes"])
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
            self.assertEqual(self.saved()["rev"], disk)
        self.run_(go())

    def test_a_newer_call_replaces_one_no_subagent_took(self):
        async def go():
            self.assertEqual((await self.name("m1"))[0], 200)
            self.assertEqual((await self.name("m2"))[0], 200)
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_the_take_hands_over_only_its_own_agents_call(self):
        async def go():
            self.assertEqual((await self.name("m1", agent="opus-irm-15-1"))[0], 200)
            self.assertEqual((await self.name("m2", agent="sonnet-irm-15-1"))[0], 200)
            self.assertEqual(await self.take("opus-irm-15-1"), (200, {"ok": True, "box": "m1"}))
            # the other name's call was dropped by that take: it is no one's later
            self.assertEqual(await self.take("sonnet-irm-15-1"), (200, {"ok": True, "box": None}))
            # a take that names an agent that made no call drops the calls of every other
            self.assertEqual((await self.name("m1", agent="opus-irm-15-1"))[0], 200)
            self.assertEqual(await self.take("haiku-irm-15-1"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take("opus-irm-15-1"), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_card_not_on_the_board_or_in_the_bin_is_refused_in_plain_words(self):
        async def go():
            words = "there is no card %s on the board: name a card of your own project that is not in the Bin"
            self.assertEqual(await self.name("m404"), (400, {"error": words % "m404"}))
            self.assertEqual((await self.page("POST", "/bin", "box=m2"))[0], 200)
            self.assertEqual(await self.name("m2"), (400, {"error": words % "m2"}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_card_of_another_project_is_refused(self):
        self.other_project()

        async def go():
            words = "card %s belongs to project %s, not %s: a subagent can be tied only to a card of your own project"
            self.assertEqual(await self.name("m3"), (403, {"error": words % ("m3", "other", "facilitator")}))
            self.assertEqual(await self.name("m1", project="other"),
                             (403, {"error": words % ("m1", "facilitator", "other")}))
            # nothing was kept by either
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(project="other"), (200, {"ok": True, "box": None}))
            # each project's own card is taken
            self.assertEqual((await self.name("m3", project="other"))[0], 200)
            self.assertEqual((await self.name("m1"))[0], 200)
            self.assertEqual(await self.take(project="other"), (200, {"ok": True, "box": "m3"}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m1"}))
        self.run_(go())

    def test_a_name_that_is_not_the_lanes_agent_is_refused(self):
        async def go():
            # no listener has named the agent: any name is the lane's
            self.assertEqual((await self.name("m1", agent="whoever"))[0], 200)
            status, _ = await self.agent("GET", "/wait", "project=facilitator&timeout=0.2&agent=" + NAME)
            self.assertEqual(status, 200)
            self.assertEqual(S._lane_agent("facilitator"), NAME)
            words = ("%s is not this project's agent, which is %s: name yourself with the code name the operator "
                     "gave you. A worker does not make this call.")
            self.assertEqual(await self.name("m1", agent="opus-irm-15-1/sonnet-irm-15-1"),
                             (403, {"error": words % ("opus-irm-15-1/sonnet-irm-15-1", NAME)}))
            # a worker's name of the form before the number is refused the same way, whole
            self.assertEqual(await self.name("m1", agent="opus-irm15/sonnet-irm15.1"),
                             (403, {"error": words % ("opus-irm15/sonnet-irm15.1", NAME)}))
            self.assertEqual(await self.name("m1", agent="claude"), (403, {"error": words % ("claude", NAME)}))
            self.assertEqual(await self.name("m2", agent=NAME), (200, {"ok": True, "box": "m2"}))
        self.run_(go())

    def test_a_lanes_agent_named_in_the_form_before_the_number_is_taken_whole(self):
        async def go():
            old = "opus-irm18.2"
            status, _ = await self.agent("GET", "/wait", "project=facilitator&timeout=0.2&agent=" + old)
            self.assertEqual(status, 200)
            self.assertEqual(S._lane_agent("facilitator"), old)
            self.assertEqual(await self.name("m2", agent=old), (200, {"ok": True, "box": "m2"}))
            # the form now is another agent's name for that lane, and is refused
            self.assertEqual((await self.name("m1", agent="opus-irm-18-2"))[0], 403)
            self.assertEqual(await self.take(old), (200, {"ok": True, "box": "m2"}))
        self.run_(go())

    def test_a_call_missing_its_project_card_or_name_is_refused(self):
        async def go():
            self.assertEqual(await self.name(project=None), (400, {"error": "name your project with project=YOURLANE"}))
            self.assertEqual(await self.name(project="nowhere"),
                             (400, {"error": "there is no project nowhere on this board"}))
            self.assertEqual(await self.name(box=None),
                             (400, {"error": "name the card the subagent is for with box=ID"}))
            self.assertEqual(await self.name(agent=None),
                             (400, {"error": "name yourself with agent=, the code name the operator gave you"}))
            self.assertEqual(await self.name(agent="   "),
                             (400, {"error": "name yourself with agent=, the code name the operator gave you"}))
            self.assertEqual((await self.take(project=None))[0], 400)
            self.assertEqual((await self.take(project="nowhere"))[0], 400)
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_card_binned_after_it_was_named_is_not_handed_over(self):
        async def go():
            self.assertEqual((await self.name("m2"))[0], 200)
            self.assertEqual((await self.page("POST", "/bin", "box=m2"))[0], 200)
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_card_moved_to_another_project_after_it_was_named_is_not_handed_over(self):
        self.other_project()

        async def go():
            self.assertEqual((await self.name("m1"))[0], 200)
            with S._lock:
                S._box("m1")["project"] = "other"
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_each_call_counts_as_the_lane_in_touch(self):
        async def go():
            for ask in (lambda: self.name("m1"), lambda: self.take()):
                with S._lock:
                    S._lane_heard.pop("facilitator", None)
                self.assertEqual((await ask())[0], 200)
                with S._lock:
                    self.assertIn("facilitator", S._lane_heard)
        self.run_(go())


class FakeBoard:
    """The calls a lane's board was asked; answers status and said (a list of them in turn), or raises."""

    def __init__(self, status=200, said=None, raises=None):
        self.calls, self.status, self.said, self.raises = [], status, said, raises

    def call(self, method, route, query=None, body=None, timeout=30):
        self.calls.append((method, route, dict(query or {}), timeout))
        if self.raises is not None:
            raise self.raises
        return self.status, ({"ok": True, "box": None} if self.said is None else self.said)


class TakeCall(unittest.TestCase):
    def test_the_card_comes_with_whether_the_board_knows_the_route(self):
        board = FakeBoard(200, {"ok": True, "box": "m9"})
        self.assertEqual(cards.take_worker_card(board, "demo", "opus-irm-15-1"), ("m9", True))
        self.assertEqual(board.calls, [("POST", "/worker-card/take", {"project": "demo", "agent": "opus-irm-15-1"},
                                        cards.WORKER_CARD_TIMEOUT)])
        self.assertEqual(cards.take_worker_card(FakeBoard(200, {"ok": True, "box": None}), "demo", "x"), (None, True))
        for said in ({"ok": True, "box": ""}, {"ok": True, "box": 5}, {"ok": True}, {"ok": False, "box": "m9"}, [1]):
            self.assertEqual(cards.take_worker_card(FakeBoard(200, said), "demo", "x"), (None, True), said)
        # a board that turns it down for another reason is no older board
        self.assertEqual(cards.take_worker_card(FakeBoard(400, {"error": "there is no project demo on this board"}),
                                                "demo", "x"), (None, True))
        # an older board answers it as no route of its own, and a door that does not let it through refuses it:
        # sealed or not
        for board in (FakeBoard(404, {"error": "not found"}), FakeBoard(403, {"error": "this key is for another"}),
                      FakeBoard(raises=cards.Unsealed("unchecked", 404)),
                      FakeBoard(raises=cards.Unsealed("unchecked", 403))):
            self.assertEqual(cards.take_worker_card(board, "demo", "x"), (None, False))
        with self.assertRaises(cards.BoardError):
            cards.take_worker_card(FakeBoard(raises=cards.Unsealed("unchecked", 200)), "demo", "x")
        with self.assertRaises(cards.BoardError):
            cards.take_worker_card(FakeBoard(raises=cards.BoardError("the board did not answer")), "demo", "x")

    def test_what_an_agent_is_told_of_late_work_names_the_card_it_was_started_for(self):
        told = cards.late_text("m7", [("alpha", "completed"), ("beta", "failed")])
        self.assertEqual(told.splitlines()[0],
                         "Work you started for card m7 ended after the turn you started it in closed:")
        self.assertEqual(told.splitlines()[1:3], ["- alpha (finished)", "- beta (failed)"])
        self.assertIn("is posted on card m7, unless you post on that card yourself.", told.splitlines()[-1])


class Binder(unittest.TestCase):
    """The operator's pieces that ask the board which card a subagent is for, with a scripted board and no program."""

    def orchestrator(self, board):
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None, notes=[],
                                record=SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: None))
        owner.note = owner.notes.append
        mine = lanes.Orchestrator(owner, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        mine.api = board
        thread = threading.Thread(target=mine._binder, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(mine.stopping.set)
        return mine, owner

    @staticmethod
    def info(task="a1", tag=None):
        return {"name": "beta", "tag": tag, "task": task, "run": "r1"}

    def test_an_end_leaves_the_binder_at_once(self):
        # the agent's end waits for its threads: the binder's wait for its next job does not hold it up
        mine, owner = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        binder = [t for t in threading.enumerate() if getattr(t, "_target", None) == mine._binder]
        self.assertEqual(len(binder), 1)
        mine.client = None
        mine.api = SimpleNamespace(abort=lambda: None)
        started = time.monotonic()
        mine.end()
        binder[0].join(5)
        self.assertFalse(binder[0].is_alive())
        self.assertLess(time.monotonic() - started, 0.5, "the end waited for the binder's next look")

    def test_a_subagent_is_asked_for_on_a_thread_of_its_own_and_ties_to_the_card_the_board_gave(self):
        board = FakeBoard(200, {"ok": True, "box": "m9"})
        mine, owner = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        started = time.monotonic()
        mine._subagent_started("toolu_1", self.info(tag=hand))
        self.assertLess(time.monotonic() - started, 0.2, "the reader thread waited for the board")
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=True), "m9")
        self.assertEqual(board.calls, [("POST", "/worker-card/take", {"project": "demo", "agent": NAME},
                                        cards.WORKER_CARD_TIMEOUT)])
        # the tie holds for a later run of the same task, whatever its call or turn
        self.assertEqual(mine._card_for("toolu_2", "a1", None, wait=False), "m9")
        # a subagent no call was made for goes where its turn did
        board.said = {"ok": True, "box": None}
        mine._subagent_started("toolu_3", self.info(task="a2", tag=hand))
        self.assertEqual(mine._card_for("toolu_3", "a2", hand, wait=True), "m1")
        self.assertEqual(mine._card_for("toolu_4", "a3", hand, wait=False), "m1")
        self.assertTrue(any("tied a subagent to the card the agent named for it" in n for n in owner.notes), owner.notes)

    def test_a_subagent_whose_card_is_not_known_yet_waits_only_where_the_caller_may(self):
        gate = threading.Event()

        class Slow(FakeBoard):
            def call(self, *args, **kw):
                gate.wait(10)
                return super().call(*args, **kw)

        mine, _ = self.orchestrator(Slow(200, {"ok": True, "box": "m9"}))
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        mine._subagent_started("toolu_1", self.info(tag=hand))
        # where the lock may not be held, the card of the turn answers meanwhile
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=False), "m1")
        answers = []
        waiter = threading.Thread(target=lambda: answers.append(mine._card_for("toolu_1", "a1", hand, wait=True)))
        waiter.start()
        time.sleep(0.3)
        self.assertEqual(answers, [])
        gate.set()
        waiter.join(5)
        self.assertEqual(answers, ["m9"])

    def test_a_worker_that_ends_before_the_board_answers_gets_its_card_once_it_is_known(self):
        gate = threading.Event()

        class Slow(FakeBoard):
            def call(self, method, route, query=None, body=None, timeout=30):
                if route == "/worker-card/take":
                    gate.wait(10)
                    return 200, {"ok": True, "box": "m9"}
                return 200, {"boxes": [{"id": "m9", "replyId": "r9"}, {"id": "m1", "replyId": "r1"}]}

        mine, _ = self.orchestrator(Slow())
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = self.info(tag=hand)
        mine._subagent_started("toolu_1", info)
        mine._worker_started("toolu_1", info)
        mine._worker_ended("toolu_1", info, "completed")
        [result] = mine._results
        # the card named for it is not known yet: the card of its turn holds meanwhile, and that card's last reply
        # is not read, as it would be the wrong card's
        self.assertEqual((result.card, result.later), ("m1", ("toolu_1", "a1")))
        time.sleep(0.3)
        self.assertFalse(result.ref_ready.is_set())
        gate.set()
        self.assertTrue(result.ref_ready.wait(5))
        self.assertEqual((result.card, result.later, result.ref), ("m9", None, "r9"))
        # one that ends after the answer takes its card at once
        mine._subagent_started("toolu_2", self.info(task="a2", tag=hand))
        self.assertEqual(mine._card_for("toolu_2", "a2", hand, wait=True), "m9")
        mine._worker_started("toolu_2", self.info(task="a2", tag=hand))
        mine._worker_ended("toolu_2", self.info(task="a2", tag=hand), "completed")
        self.assertEqual([r.card for r in mine._results if r.key == "toolu_2"], ["m9"])

    def test_an_end_a_cycle_answered_before_the_board_did_is_posted_where_it_was_before(self):
        # no call, or a call the board answered only after the agent's cycle about the end closed: what the cycle
        # wrote is posted on the card of the worker's turn, as before any call, and the agent is told nothing more
        for named in (None, "m9"):
            with self.subTest(named=named):
                gate = threading.Event()

                class Slow(FakeBoard):
                    def call(self, method, route, query=None, body=None, timeout=30, named=named):
                        if route == "/worker-card/take":
                            gate.wait(10)
                            return 200, {"ok": True, "box": named}
                        return 200, {"boxes": [{"id": "m9", "replyId": "r9"}, {"id": "m1", "replyId": "r1"}]}

                mine, _ = self.orchestrator(Slow())
                posted = []
                mine._post_result = lambda card, text, ref, results: posted.append((card, text, ref,
                                                                                    [r.key for r in results]))
                hand = lanes._Hand({"box": "m1"}, 1, "text")
                info = self.info(tag=hand)
                mine._subagent_started("toolu_1", info)
                mine._worker_started("toolu_1", info)
                mine._worker_ended("toolu_1", info, "completed")
                cycle = acp.Cycle()
                cycle.runs = ["r1"]
                cycle.messages.append({"id": None, "text": "Beta's result."})
                mine._cycle_ended(cycle)
                self.assertEqual(cycle.card, "m1")
                gate.set()
                self.assertTrue(until(lambda: posted, 5))
                self.assertEqual(posted, [("m1", "Beta's result.", "r1", ["toolu_1"])])
                self.assertEqual([r.card for r in mine._results], ["m1"])

    def test_a_blocked_step_of_a_worker_no_call_was_made_for_goes_on_the_card_its_cycle_was_for(self):
        # a worker started in a cycle, whose card is found only as the cycle ends: a step of it blocked before then
        # goes on that card once the gather is over, not on the agent's most recent card
        mine, _ = self.orchestrator(FakeBoard(200, {"ok": True, "box": None}))
        cycle = acp.Cycle()
        posted = []
        mine._post_steps = lambda card, steps: posted.append((card, [s["title"] for s in steps]))
        mine._last_card = "m2"
        mine._subagent_started("toolu_1", self.info(tag=cycle))
        mine._worker_started("toolu_1", self.info(tag=cycle))
        self.assertIsNone(mine._card_for("toolu_1", "a1", cycle, wait=True))
        with mock.patch.object(lanes, "GATHER_SECONDS", 0.5):
            mine._stray_step({"worker": "toolu_1", "id": "tb1", "title": "rm -rf build", "reason": "blocked"})
            cycle.card = "m5"       # the cycle ended meanwhile, answering the end of a worker of that card
            self.assertTrue(until(lambda: posted, 5))
        self.assertEqual(posted, [("m5", ["rm -rf build"])])
        # a step of the cycle's own goes there too, and one with no card known on the most recent card
        posted.clear()
        with mock.patch.object(lanes, "GATHER_SECONDS", 0.5):
            mine._stray_step({"cycle": cycle, "id": "tb2", "title": "curl x", "reason": "blocked"})
            mine._stray_step({"cycle": acp.Cycle(), "id": "tb3", "title": "curl y", "reason": "blocked"})
            self.assertTrue(until(lambda: len(posted) == 2, 5))
        self.assertEqual(sorted(posted), [("m2", ["curl y"]), ("m5", ["curl x"])])

    def test_a_board_that_does_not_know_the_route_is_asked_no_more(self):
        board = FakeBoard(404, {"error": "not found"})
        mine, _ = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        mine._subagent_started("toolu_1", self.info(tag=hand))
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=True), "m1")
        self.assertEqual(len(board.calls), 1)
        for n in range(2, 5):
            mine._subagent_started("toolu_%d" % n, self.info(task="a%d" % n, tag=hand))
            self.assertEqual(mine._card_for("toolu_%d" % n, "a%d" % n, hand, wait=True), "m1")
        time.sleep(0.3)
        self.assertEqual(len(board.calls), 1, "a board with no such route was asked again")

    def test_a_board_that_cannot_be_reached_leaves_the_subagent_on_its_turns_card_and_the_thread_goes_on(self):
        board = FakeBoard(raises=cards.BoardError("the board did not answer /worker-card/take"))
        mine, owner = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        mine._subagent_started("toolu_1", self.info(tag=hand))
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=True), "m1")
        self.assertTrue(any("could not ask the board which card a subagent is for" in n and "(lane demo)" in n
                            for n in owner.notes), owner.notes)
        board.raises, board.said = None, {"ok": True, "box": "m9"}
        board.status = 200
        mine._subagent_started("toolu_2", self.info(task="a2", tag=hand))
        self.assertEqual(mine._card_for("toolu_2", "a2", hand, wait=True), "m9")

    def test_a_let_go_job_is_made_only_when_nothing_of_the_agent_runs(self):
        board = FakeBoard(200, {"ok": True, "box": "m9"})
        mine, owner = self.orchestrator(board)
        mine._let_go_if_quiet()                 # no program yet: nothing to be quiet
        time.sleep(0.3)
        self.assertEqual(board.calls, [])
        quiet = SimpleNamespace(turns=0, cycle=False)
        mine.client = SimpleNamespace(turns_open=lambda: quiet.turns, cycle_open=lambda: quiet.cycle)
        quiet.turns = 1
        mine._let_go_if_quiet()
        quiet.turns, quiet.cycle = 0, True
        mine._let_go_if_quiet()
        time.sleep(0.3)
        self.assertEqual(board.calls, [], "a call was let go while the agent had a turn or a cycle open")
        quiet.cycle = False
        mine._let_go_if_quiet()
        self.assertTrue(until(lambda: board.calls, 3))
        self.assertTrue(until(lambda: any("let go of a card the agent named for a subagent it did not start" in n
                                          and "(lane demo)" in n for n in owner.notes), 3), owner.notes)


class Operator(unittest.TestCase):
    """The real operator and the scripted agent, with its worker calls, on a scratch board with its lock on."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="worker-card-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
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

    # -- helpers
    def setUp(self):
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        Operator.count = getattr(Operator, "count", 0) + 1
        n = Operator.count
        self.prompts = self.root / ("prompts-%d.log" % n)
        self.log = self.root / ("fake-%d.log" % n)
        self.usage = self.root / ("usage-%d.json" % n)
        self.ends = self.root / ("ends-%d" % n)
        self.ends.mkdir()
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume", "FAKE_ACP_SESSIONS": str(self.root / ("sessions-%d.json" % n)),
                    "FAKE_ACP_USAGE": str(self.usage), "FAKE_ACP_WORKERS": str(self.ends),
                    "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)}
        for patch in (mock.patch.object(lanes, "QUIET_EVERY", 0.2), mock.patch.object(lanes, "WORKER_SETTLE", 2, create=True),
                      mock.patch.object(lanes, "GATHER_SECONDS", 1)):
            patch.start()
            self.addCleanup(patch.stop)

    def generation(self, **env):
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}, "background_subagents": True}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append)
        mine.notes = notes
        mine.wait_seconds = 2
        self.addCleanup(mine.close_all)
        return mine

    def project(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"], folder

    def started(self, name, **env):
        """A running agent on its own lane that answered one card. (Lanes, lane, folder)."""
        lane, folder = self.project(name)
        mine = self.generation(**env)
        with mock.patch.object(lanes, "now", lambda: 1794000000):
            mine.start(lane, "fake", "", "haiku", str(folder), name)
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.settled(lane), 10))
        return mine, lane, folder

    def settled(self, lane):
        entry = self.entry(lane) or {}
        return entry.get("working") == [] and not self.board.holds_claim(lane)

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def answered(self, lane, title, words="a plain question"):
        """A card whose turn the agent answered with an echo of words. The card."""
        card = self.say(lane, title, words)
        self.assertEqual(self.reply_of(card), "ECHO: " + words)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        return card

    def reply_of(self, card, seconds=40):
        return until(lambda: self.board.card(card).get("reply"), seconds)

    def rows(self, card):
        status, thread = self.board.call("GET", "/thread?box=%s&n=100" % card, page=True)
        self.assertEqual(status, 200, thread)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"]

    def shown(self, card):
        """The steps the board shows under the card's current reply: (head, alone, [(command, reason, state)]), or None."""
        found = self.board.card(card).get("replySteps")
        return None if found is None else (found["head"], found["alone"], [
            (s["command"], s["reason"], s["state"]) for s in found["steps"]])

    def rows_are(self, card, rows, seconds=30):
        self.assertTrue(until(lambda: self.rows(card) == rows, seconds), self.rows(card))

    def worker(self, lane, name, title=None, words=None):
        """A card whose turn starts a background worker called name, with words after it (the runbook's call
        before a start: " for card ID" makes it). The turn's card, answered."""
        said = "please start a background worker called %s%s" % (name, words or "")
        card = self.say(lane, title or name.title(), said)
        self.assertEqual(self.reply_of(card), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        return card

    def worker_for(self, lane, name, card, title=None):
        """A card's turn that starts a background worker called name for another card. The turn's card."""
        return self.worker(lane, name, title, " for card %s" % card)

    def end(self, name, **said):
        (self.ends / (name + ".end")).write_text(json.dumps(said))

    def entry(self, lane):
        record = json.loads((self.folder / "agents.json").read_text())["agents"]
        return next((e for e in record if e["lane"] == lane), None)

    def logged(self, key):
        if not self.log.exists():
            return []
        return [json.loads(line)[key] for line in self.log.read_text().splitlines() if key in json.loads(line)]

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [untimed(json.loads(line)["prompt"]) for line in self.prompts.read_text().splitlines()]

    def workers_kept(self, lane):
        return [(one["card"], one["name"]) for one in (self.entry(lane) or {}).get("workers") or []]

    def took(self, card, answers=1):
        """The agent's calls the board took, each naming card."""
        self.assertEqual(self.logged("worker_card"), [{"status": 200, "answer": {"ok": True, "box": card}}] * answers)

    # -- the board, with its lock on
    def test_only_an_agent_names_a_card_and_only_the_operator_takes_one(self):
        lane, _ = self.project("locked")
        card = self.board.new_card(lane, "Locked")
        named = "/worker-card?" + urllib.parse.urlencode({"project": lane, "box": card, "agent": NAME})
        taking = "/worker-card/take?" + urllib.parse.urlencode({"project": lane, "agent": NAME})
        # a page of the board is refused on both
        for route in (named, taking):
            self.assertEqual(self.board.call("POST", route, "", page=True), (403, AGENT_ONLY), route)
        # an agent with the board's key names a card, which is all the agent's own call is; the take is the
        # operator's, which carries its mark
        self.assertEqual(self.board.call("POST", named, ""), (200, {"ok": True, "box": card}))
        self.assertEqual(self.board.call("POST", taking, ""), (403, OPERATOR_ONLY))
        operator = cards.Board(self.board.base, self.board.key_file, self.folder / "operator.key")
        self.assertEqual(cards.take_worker_card(operator, lane, NAME), (card, True))
        self.assertEqual(cards.take_worker_card(operator, lane, NAME), (None, True))
        # the board's seal is on its answer: an operator with another key could not act on it
        stranger = self.root / "stranger.key"
        stranger.write_text(agent_operator.make_secret(self.root / "scratch.key") + "\n")
        wrong = cards.Board(self.board.base, self.board.key_file, stranger)
        with self.assertRaises(cards.Unsealed):
            cards.take_worker_card(wrong, lane, NAME)

    # -- named for another card
    def test_a_worker_named_for_another_card_reports_there(self):
        mine, lane, _ = self.started("named")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        self.took(other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 10), self.workers_kept(lane))
        self.end("beta", text="Beta found the bug.")
        self.rows_are(other, ["ECHO: a plain question", "Beta found the bug."])
        self.assertEqual(self.rows(turn), ["ECHO: please start a background worker called beta for card " + other])
        self.assertTrue(until(lambda: self.workers_kept(lane) == [], 10))

    def test_a_worker_started_with_no_card_open_reports_on_the_card_it_was_named_for(self):
        mine, lane, _ = self.started("nocard")
        first = self.worker(lane, "alpha")
        other = self.answered(lane, "Other")
        # alpha ends, and the cycle the end starts runs a worker for the other card: no card's turn is open
        self.end("alpha", **{"text": "Alpha's result.", "start": "gamma", "for": other})
        self.rows_are(first, ["ECHO: please start a background worker called alpha", "Alpha's result."])
        self.took(other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "gamma")], 10), self.workers_kept(lane))
        self.end("gamma", text="Gamma's result.")
        self.rows_are(other, ["ECHO: a plain question", "Gamma's result."])
        self.assertEqual(self.rows(first), ["ECHO: please start a background worker called alpha", "Alpha's result."])

    def test_a_later_run_of_a_named_worker_is_told_and_posted_on_its_card(self):
        mine, lane, _ = self.started("later")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        self.end("beta", text="Beta's first result.")
        self.rows_are(other, ["ECHO: a plain question", "Beta's first result."])
        # the worker runs again and ends with no cycle of the agent's own: an idle notice, told once the agent is
        # quiet, and the agent's answer is posted on the card the worker is for
        self.end("beta", run="r9", cycle=False)
        told = cards.late_text(other, [("beta", "completed")])
        self.assertTrue(until(lambda: told in self.prompts_seen(), 30), self.prompts_seen()[-3:])
        self.rows_are(other, ["ECHO: a plain question", "Beta's first result.", "ECHO: " + told.splitlines()[-1]])
        self.assertEqual(self.rows(turn), ["ECHO: please start a background worker called beta for card " + other])
        self.assertNotIn(cards.late_text(turn, [("beta", "completed")]), self.prompts_seen())

    def test_a_named_workers_blocked_steps_go_on_its_card(self):
        mine, lane, _ = self.started("steps")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        self.end("beta", blocked="rm -rf build", text="Beta's result.")
        # the step goes under the card's current reply, whichever of the result and the step came first: no reply of
        # its own, so no new colour and no notification
        self.assertTrue(until(lambda: self.shown(other) is not None, 30), self.rows(other))
        self.rows_are(other, ["ECHO: a plain question", "Beta's result."])
        head, alone, steps = self.shown(other)
        self.assertEqual((head, alone, [s[0] for s in steps]), ("1 step blocked, work carried on", False, ["rm -rf build"]))
        self.assertEqual(self.rows(turn), ["ECHO: please start a background worker called beta for card " + other])

    def test_a_named_workers_request_is_asked_on_its_card(self):
        mine, lane, _ = self.started("asks", FAKE_ACP_PERMISSION="both", FAKE_ACP_WORKER_ASKS="beta")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        # a later turn on the card the agent answers lets the worker ask: its request is asked on the card it is for
        self.board.say(turn, "please let the worker ask")
        self.assertTrue(until(lambda: self.board.waiting(other, "wt2"), 30),
                        (self.board.card(other).get("replySteps"), mine.notes[-5:]))
        self.assertEqual(self.board.card(other)["replySteps"]["steps"][0]["command"], "Worker step")
        self.assertTrue(until(lambda: "ECHO: please let the worker ask" in self.rows(turn), 30), self.rows(turn))
        self.assertNotIn("replySteps", self.board.card(turn))
        # the person's "Allow it" answers it there, and reaches the agent as an answer passed on
        self.board.press(other, "allow", "wt2")
        answered = 'ECHO: This message answers your request for permission for the step "Worker step"'
        self.assertTrue(until(lambda: (self.board.card(other).get("reply") or "").startswith(answered), 30),
                        self.rows(other))

    def restarted(self, mine, **env):
        """The operator ends and is started again on the same record: the next Lanes, its agents brought back."""
        mine.close_all()        # the operator ends: the record says running, with the workers and their cards
        again = self.generation(**env)
        for thread in again.reload():
            thread.join(60)
        return again

    def test_a_restart_tells_the_agent_of_a_named_worker_on_its_card(self):
        mine, lane, folder = self.started("restart")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 10), self.workers_kept(lane))
        beta = {"card": other, "name": "beta", "id": "a1", "call": "toolu_w1"}
        self.restarted(mine)
        told = cards.workers_cut_off_text(other, [beta], "fake")
        self.assertTrue(until(lambda: told in self.prompts_seen(), 30), self.prompts_seen()[-3:])
        self.assertFalse([p for p in self.prompts_seen() if p.startswith(cards.CUT_OFF_OPEN % turn)])

    def test_a_worker_carried_on_after_a_quit_keeps_its_named_card(self):
        # the agent carries the worker on after the quit (SendMessage): its new run is the card's it was named for,
        # which the record kept and the message telling of it was tied to, though the new operator has no call
        mine, lane, folder = self.started("carried")
        other = self.answered(lane, "Other")
        turn = self.worker_for(lane, "beta", other)
        self.took(other)
        beta = {"card": other, "name": "beta", "id": "a1", "call": "toolu_w1"}
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("workers") == [beta], 10), self.entry(lane))
        again = self.restarted(mine)
        self.assertTrue(until(lambda: cards.workers_cut_off_text(other, [beta], "fake") in self.prompts_seen(), 30),
                        self.prompts_seen()[-3:])
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("workers") == [beta], 30), self.entry(lane))
        self.end("beta", text="Beta finished after the quit.")
        self.rows_are(other, ["ECHO: a plain question", "Beta finished after the quit."], 40)
        self.assertEqual(self.rows(turn), ["ECHO: please start a background worker called beta for card " + other])
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("workers") == [], 10), self.entry(lane))
        self.assertFalse([n for n in again.notes if "could not ask the board" in n], again.notes)

    def test_a_crash_names_only_the_subagents_of_its_own_card(self):
        # the agent's program stops on a card while a worker it tied to another card runs: the card handed straight
        # back does not name that worker, which is told of on its own card once the agent is back
        once = self.root / ("crashed-%d" % Operator.count)
        mine, lane, _ = self.started("crash", FAKE_ACP_CRASH="1", FAKE_ACP_CRASH_ONCE=str(once),
                                     FAKE_ACP_CRASH_SUBAGENT="1")
        other = self.answered(lane, "Other")
        card = self.say(lane, "Breaks once", "please crash here for card " + other)
        reply = self.reply_of(card, 60)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        self.took(other)
        back = [p for p in self.prompts_seen() if p.startswith("Card %s: Breaks once" % card)
                and "because the agent's program stopped" in p]
        self.assertEqual(len(back), 1, self.prompts_seen()[-3:])
        self.assertNotIn(cards.CUT_OFF_CRASH, back[0])
        self.assertNotIn("Check the docs", back[0])
        self.assertTrue(until(lambda: [p for p in self.prompts_seen() if p.startswith(cards.CUT_OFF_OPEN % other)
                                       and "- Check the docs (agent ID asub1)" in p], 30), self.prompts_seen()[-3:])
        self.assertFalse([p for p in self.prompts_seen() if p.startswith(cards.CUT_OFF_OPEN % card)])

    # -- which call a start takes
    def test_the_newest_call_before_a_start_wins(self):
        mine, lane, _ = self.started("newest")
        older = self.answered(lane, "Older")
        newer = self.answered(lane, "Newer")
        said = "please name card %s and name card %s then start a background worker called gamma" % (older, newer)
        turn = self.say(lane, "Both", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.assertEqual(self.logged("worker_card"), [{"status": 200, "answer": {"ok": True, "box": older}},
                                                      {"status": 200, "answer": {"ok": True, "box": newer}}])
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(newer, "gamma")], 10), self.workers_kept(lane))
        self.end("gamma", text="Gamma's result.")
        self.rows_are(newer, ["ECHO: a plain question", "Gamma's result."])
        self.assertEqual(self.rows(older), ["ECHO: a plain question"])

    def test_a_call_no_subagent_followed_is_let_go_once_the_agent_is_quiet(self):
        mine, lane, _ = self.started("letgo")
        named = self.answered(lane, "Named")
        # a call, and no subagent after it
        said = "please name card %s" % named
        turn = self.say(lane, "Call alone", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.took(named)
        self.assertTrue(until(lambda: any("let go of a card the agent named for a subagent it did not start" in n
                                          for n in mine.notes), 10), mine.notes[-5:])
        # a later subagent with no call of its own reports where its own turn was, not on the card named before
        later = self.worker(lane, "gamma", "Later")
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(later, "gamma")], 10), self.workers_kept(lane))
        self.end("gamma", text="Gamma's result.")
        self.rows_are(later, ["ECHO: please start a background worker called gamma", "Gamma's result."])
        self.assertEqual(self.rows(named), ["ECHO: a plain question"])

    def test_a_refused_call_leaves_the_worker_on_the_card_of_its_turn(self):
        mine, lane, _ = self.started("refused")
        elsewhere, _ = self.project("elsewhere")
        foreign = self.board.new_card(elsewhere, "Foreign")
        turn = self.worker_for(lane, "beta", foreign)
        [call] = self.logged("worker_card")
        self.assertEqual(call["status"], 403)
        self.assertEqual(call["answer"], {"error": "card %s belongs to project %s, not %s: a subagent can be tied "
                                                   "only to a card of your own project" % (foreign, elsewhere, lane)})
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(turn, "beta")], 10), self.workers_kept(lane))
        self.end("beta", text="Beta's result.")
        self.rows_are(turn, ["ECHO: please start a background worker called beta for card " + foreign,
                             "Beta's result."])
        self.assertEqual(self.rows(foreign), [])


if __name__ == "__main__":
    unittest.main()
