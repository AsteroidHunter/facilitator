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
             handed over; only the operator takes, and a page asks neither. While a
             project's operator is older than operator_link.WORKER_NAME_VERSION (by the
             version its last poll said), it takes the agent's oldest call whatever
             starts, so one call of an agent waits at a time: a call made while the
             agent's call for another worker waits is refused, in words that name that
             worker and say how to go on
  take       cards.take_worker_card answers the card, and whether the board knows the
             route (a 404 or a 403, sealed or not, says an older board or a door that
             does not let it through)
  binder     the operator asks the board when a subagent starts, on a thread of its own,
             so the reader of the agent's messages never waits; a board that does not
             know the route is asked no more, one that cannot be reached leaves the
             subagent with the card of its turn, and the thread goes on; with no call,
             or one the board answered after a cycle took the end, a result goes where
             it went before any call; a blocked step, a worker's or a cycle's own, goes
             on the card of its turn or cycle as known once the gather is over; a let-go
             of calls no subagent followed, queued as the agent went quiet, is asked only
             when nothing waits behind it and the agent is still quiet, so a call a
             later turn made is never dropped before its worker's take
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
  ties       several workers named and started in one message, in any order the starts
             come, and a call no subagent followed beside them: each worker on its own
             card, with the operator as it is and acting as one older than
             WORKER_NAME_VERSION, whose refusals the scripted agent follows

  moving     a worker that runs now is moved to another card, or made to count for both, by one call
             (POST /worker-card/move, which the board puts to the operator of the lane's machine,
             operator_link.Remote.move_worker, over the poll's questions): the call only changes the
             operator's record of which card the worker is for, and the operator alone decides which
             cards are green from it. board: the same checks of the card and the agent's name, the
             operator's refusals and an older operator's passed on, the board's lock not held while it
             asks, nothing saved. record: the card the worker is tied to for all its runs, the cards it
             also counts for, its start told to the board's rules on the new card, a worker not bound yet,
             a paused one and a Codex one (by its path), the refusals (not the agent's, not running)
             that change nothing; what follows the card (live list, result, requests, blocked steps, the
             record). operator: end to end, over the real poll, a worker moved to a card and to two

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
from scratch_board import WindowBoard, poll_as_operator, until, untimed  # noqa: E402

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


    def test_the_move_is_an_agents_call_let_through_the_door_by_project_and_not_sealed(self):
        # the move is no call of the operator's: the agent makes it, and the board puts it to the operator
        self.assertNotIn(("POST", "/worker-card/move"), operator_link.SEALED_ROUTES)
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/worker-card/move")], "project")
        self.assertEqual(S.LANE_ROUTES["/worker-card/move"], "project")
        [found] = [r for r in S.ROUTES if getattr(r, "path", None) == "/worker-card/move"]
        self.assertEqual(found.methods, {"POST"})

    def test_the_operators_question_is_one_name_on_both_sides_and_a_version_says_who_answers_it(self):
        self.assertEqual(operator_link.WORKER_OP, agent_operator.WORKER_OP)
        self.assertNotIn(operator_link.WORKER_OP, operator_link.OPS)     # a lane's question, not a folder's
        version = operator_link.WORKER_MOVE_VERSION
        self.assertLessEqual(version, int(agent_operator.VERSION))
        for said, answers in ((str(version), True), (str(version + 20), True), (str(version - 1), False), ("9", False),
                              (None, False), ("", False), ("x", False), (version, False)):
            self.assertEqual(operator_link.moves_workers(said), answers, said)

    def test_a_version_says_who_takes_a_call_by_the_name_of_the_worker_that_starts(self):
        version = operator_link.WORKER_NAME_VERSION
        self.assertLessEqual(version, int(agent_operator.VERSION))
        for said, answers in ((str(version), True), (str(version + 20), True), (str(version - 1), False), ("9", False),
                              (None, False), ("", False), ("x", False), (version, False)):
            self.assertEqual(operator_link.names_workers(said), answers, said)


class BoardKit(E.Board):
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

    async def name(self, box="m1", agent=NAME, project="facilitator", page=False, worker="alpha"):
        ask = self.page if page else self.agent
        return await ask("POST", "/worker-card", self.query(project=project, box=box, agent=agent, worker=worker))

    async def take(self, agent=NAME, project="facilitator", page=False, worker=None):
        ask = self.page if page else self.agent
        return await ask("POST", "/worker-card/take", self.query(project=project, agent=agent, worker=worker))

    def other_project(self):
        """A second project, with the third card."""
        for patch in (mock.patch.object(S, "LANES", S.LANES + ("other",)), mock.patch.dict(S._agent_names, {"other": None})):
            patch.start()
            self.addCleanup(patch.stop)
        with S._lock:
            S._box("m3")["project"] = "other"


class BoardSide(BoardKit):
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
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_the_board_keeps_a_call_for_each_worker_and_each_take_gets_only_its_own(self):
        async def go():
            self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
            self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
            # the take that came first for the second worker does not touch the first worker's call
            self.assertEqual(await self.take(worker="beta"), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(worker="beta"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": None}))
            # the same name for another agent is another call
            self.assertEqual((await self.name("m1", worker="gamma"))[0], 200)
            self.assertEqual(await self.take(agent="sonnet-irm-15-1", worker="gamma"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(worker="gamma"), (200, {"ok": True, "box": "m1"}))
        self.run_(go())

    def test_a_take_naming_a_worker_with_no_call_gets_null_and_leaves_the_other_calls(self):
        async def go():
            self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
            self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
            self.assertEqual(await self.take(worker="helper"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(worker="beta"), (200, {"ok": True, "box": "m2"}))
        self.run_(go())

    def test_a_take_with_no_worker_gets_the_agents_oldest_call_and_drops_every_other(self):
        async def go():
            self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
            self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
            self.assertEqual((await self.name("m1", agent="sonnet-irm-15-1", worker="gamma"))[0], 200)
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m1"}))
            for worker in ("alpha", "beta"):
                self.assertEqual(await self.take(worker=worker), (200, {"ok": True, "box": None}), worker)
            self.assertEqual(await self.take(agent="sonnet-irm-15-1", worker="gamma"), (200, {"ok": True, "box": None}))
            # a newer call for a worker is the newest again: the other worker's call is the oldest now
            self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
            self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
            self.assertEqual((await self.name("m3", worker="alpha"))[0], 200)
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_call_with_no_worker_is_taken_by_the_next_start_whatever_name_it_carries(self):
        # the call as the runbook gave it before worker=, which an agent whose conversation began then still makes:
        # the next start takes it, as before, so that agent's next subagent is not left on its turn's card
        async def go():
            self.assertEqual(await self.name("m1", worker=None), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(worker="helper"), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(worker="helper"), (200, {"ok": True, "box": None}))
            # a newer one replaces it, and white space alone names no worker
            self.assertEqual((await self.name("m1", worker=None))[0], 200)
            self.assertEqual((await self.name("m2", worker="   "))[0], 200)
            self.assertEqual(await self.take(worker="builder-7"), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(worker="builder-7"), (200, {"ok": True, "box": None}))
            # a worker's own call goes to that worker first, and the call that names none stays for the next start
            self.assertEqual((await self.name("m1", worker=None))[0], 200)
            self.assertEqual((await self.name("m2", worker="alpha"))[0], 200)
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m2"}))
            self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m1"}))
            # another agent's start never takes it, and an operator from before worker= takes it as before
            self.assertEqual((await self.name("m1", worker=None))[0], 200)
            self.assertEqual(await self.take(agent="sonnet-irm-15-1", worker="beta"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_a_worker_of_many_words_is_refused_in_words(self):
        async def go():
            words = {"error": "name the worker with worker=, the code name its brief and the call's description start "
                              "with, and call again before you start it"}
            self.assertEqual(await self.name(worker="two words"), (400, words))
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
            # a code name with a slash is one word, and a name longer than the board keeps is cut like an agent's
            self.assertEqual((await self.name("m1", worker="opus-irm-15-1/sonnet-irm-15-1"))[0], 200)
            self.assertEqual(await self.take(worker="opus-irm-15-1/sonnet-irm-15-1"), (200, {"ok": True, "box": "m1"}))
            long = "w" * (S.AGENT_MAX + 50)
            self.assertEqual((await self.name("m2", worker=long))[0], 200)
            self.assertEqual(await self.take(worker=long), (200, {"ok": True, "box": "m2"}))
        self.run_(go())

    def test_a_project_keeps_twenty_calls_and_the_oldest_goes(self):
        async def go():
            for n in range(S.WORKER_CARDS_MAX + 3):
                self.assertEqual((await self.name("m1", worker="w%d" % n))[0], 200)
            self.assertEqual(len([key for key in S._worker_cards if key[0] == "facilitator"]), S.WORKER_CARDS_MAX)
            self.assertEqual(await self.take(worker="w0"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(worker="w2"), (200, {"ok": True, "box": None}))
            self.assertEqual(await self.take(worker="w3"), (200, {"ok": True, "box": "m1"}))
            self.assertEqual(await self.take(worker="w22"), (200, {"ok": True, "box": "m1"}))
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


class OneAtATime(BoardKit):
    """The board's own side of an operator older than operator_link.WORKER_NAME_VERSION, which takes the agent's oldest
    call whatever starts, and the board then forgets every other: one call of an agent waits at a time, and the next is
    refused in words. The operator of each machine is a stand-in that says the version its last poll did
    (operator_link.Remote.version_of)."""

    @staticmethod
    def operators(mac=None, **servers):
        """The board's link to the operators as a call reads it: the version each machine's last poll said, this Mac's
        and each server's by its id (None: not heard from yet)."""
        return mock.patch.object(S, "_remote", SimpleNamespace(version_of=lambda sid: servers.get(sid) if sid else mac))

    def test_an_older_operator_gets_one_waiting_call_of_an_agent_at_a_time(self):
        async def go():
            with self.operators(mac="77"):
                self.assertEqual(await self.name("m1", worker="alpha"), (200, {"ok": True, "box": "m1"}))
                status, said = await self.name("m2", worker="beta")
                self.assertEqual(status, 409, said)
                for words in ("alpha (card m1)", "start alpha first", "card m2", "/worker-card/move"):
                    self.assertIn(words, said["error"])
                # nothing of the refused call is kept, and a call for the same worker replaces the waiting one
                self.assertEqual(await self.name("m3", worker="alpha"), (200, {"ok": True, "box": "m3"}))
                # the operator's take names no worker: it gets the one call that waits, and beta's call can be made now
                self.assertEqual(await self.take(), (200, {"ok": True, "box": "m3"}))
                self.assertEqual(await self.name("m2", worker="beta"), (200, {"ok": True, "box": "m2"}))
                self.assertEqual(await self.take(), (200, {"ok": True, "box": "m2"}))
                self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
        self.run_(go())

    def test_another_agents_waiting_call_does_not_hold_this_ones(self):
        async def go():
            with self.operators(mac="77"):
                self.assertEqual((await self.name("m1", agent="sonnet-irm-15-1", worker="gamma"))[0], 200)
                self.assertEqual((await self.name("m2", worker="delta"))[0], 200)
                self.assertEqual((await self.name("m1", agent="sonnet-irm-15-1", worker="epsilon"))[0], 409)
        self.run_(go())

    def test_a_call_that_names_no_worker_waits_too_and_the_refusal_says_so(self):
        async def go():
            with self.operators(mac="77"):
                self.assertEqual((await self.name("m1", worker=None))[0], 200)
                status, said = await self.name("m2", worker="beta")
                self.assertEqual(status, 409, said)
                self.assertIn("names no worker (card m1)", said["error"])
                self.assertIn("start that subagent first", said["error"])
                # and a worker's call that waits holds up a call that names none
                self.assertEqual(await self.take(), (200, {"ok": True, "box": "m1"}))
                self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
                self.assertEqual((await self.name("m1", worker=None))[0], 409)
        self.run_(go())

    def test_an_operator_that_takes_by_name_or_is_not_known_keeps_every_call(self):
        async def go():
            for link in (self.operators(mac="78"), self.operators(mac="80"), self.operators(mac=None),
                         mock.patch.object(S, "_remote", None)):
                S._worker_cards.clear()
                with link:
                    self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
                    self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
                    self.assertEqual(await self.take(worker="beta"), (200, {"ok": True, "box": "m2"}))
                    self.assertEqual(await self.take(worker="alpha"), (200, {"ok": True, "box": "m1"}))
        self.run_(go())

    def test_a_project_on_a_server_goes_by_that_servers_operator(self):
        async def go():
            with mock.patch.object(S, "_lane_server", lambda project: "lab"):
                with self.operators(mac="80", lab="77"):
                    self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
                    self.assertEqual((await self.name("m2", worker="beta"))[0], 409)
                S._worker_cards.clear()
                with self.operators(mac="77", lab="80"):
                    self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
                    self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
                S._worker_cards.clear()
                with self.operators(mac="77"):          # a server the board has not heard from
                    self.assertEqual((await self.name("m1", worker="alpha"))[0], 200)
                    self.assertEqual((await self.name("m2", worker="beta"))[0], 200)
        self.run_(go())


class MoveBoard(BoardKit):
    """The board's own side of the call that moves a running worker, with the lane's operator a stand-in that
    is asked what a real one is (operator_link.Remote.move_worker) and answers what it is told to."""

    def setUp(self):
        super().setUp()
        self.asked, self.answer, self.free = [], (200, {"from": "m2"}), []

        def move(*fields):
            self.asked.append(fields)
            # the board's lock must not be held while the operator is asked: another thread takes it meanwhile
            taker = threading.Thread(target=lambda: self.free.append(S._lock.acquire(timeout=2) and (S._lock.release() or True)))
            taker.start()
            taker.join(5)
            return self.answer

        self.operator = SimpleNamespace(move_worker=move)

    async def move(self, worker="a1", box="m1", agent=NAME, project="facilitator", also=None, page=False, **more):
        ask = self.page if page else self.agent
        with mock.patch.object(S, "_remote", self.operator):
            return await ask("POST", "/worker-card/move",
                             self.query(project=project, box=box, agent=agent, worker=worker, also=also, **more))

    def test_the_call_is_put_to_the_operator_of_the_lanes_machine_and_its_answer_comes_back(self):
        async def go():
            disk = self.saved()["rev"]
            _, before = await self.page("GET", "/state")
            self.assertEqual(await self.move(), (200, {"ok": True, "box": "m1", "worker": "a1", "also": False,
                                                       "from": "m2"}))
            self.assertEqual(self.asked, [(None, "facilitator", NAME, "a1", "m1", False)])
            # the board keeps, saves and changes nothing: the operator's record is what moved
            self.assertEqual(self.saved()["rev"], disk)
            _, after = await self.page("GET", "/state")
            self.assertEqual(after["boxes"], before["boxes"])
            # and it is no call that ties the next subagent: nothing waits for the operator's take
            self.assertEqual(await self.take(), (200, {"ok": True, "box": None}))
            # with also, and an answer that says nothing needed to move
            self.answer = (200, {"from": "m1", "unchanged": True})
            self.assertEqual(await self.move("a2", "m1", also="1"),
                             (200, {"ok": True, "box": "m1", "worker": "a2", "also": True, "from": "m1",
                                    "unchanged": True}))
            self.assertEqual(self.asked[-1], (None, "facilitator", NAME, "a2", "m1", True))
            self.assertEqual(await self.move("a2", "m1", also="0"), (200, {"ok": True, "box": "m1", "worker": "a2",
                                                                           "also": False, "from": "m1",
                                                                           "unchanged": True}))
        self.run_(go())

    def test_the_board_asks_without_holding_its_lock(self):
        async def go():
            self.assertEqual((await self.move())[0], 200)
            self.assertEqual(self.free, [True], "the board's lock was held while the operator was asked")
        self.run_(go())

    def test_a_card_a_name_or_a_worker_that_cannot_be_named_is_refused_before_the_operator_is_asked(self):
        self.other_project()

        async def go():
            words = "there is no card %s on the board: name a card of your own project that is not in the Bin"
            self.assertEqual(await self.move(box="m404"), (400, {"error": words % "m404"}))
            self.assertEqual((await self.page("POST", "/bin", "box=m2"))[0], 200)
            self.assertEqual(await self.move(box="m2"), (400, {"error": words % "m2"}))
            self.assertEqual(await self.move(box="m3"), (403, {"error": "card m3 belongs to project other, not "
                                                                        "facilitator: a subagent can be tied only to "
                                                                        "a card of your own project"}))
            self.assertEqual(await self.move(page=True), (403, AGENT_ONLY))
            self.assertEqual(await self.move(project=None), (400, {"error": "name your project with project=YOURLANE"}))
            self.assertEqual(await self.move(project="nowhere"),
                             (400, {"error": "there is no project nowhere on this board"}))
            self.assertEqual(await self.move(box=None),
                             (400, {"error": "name the card the subagent is for with box=ID"}))
            self.assertEqual(await self.move(agent=None),
                             (400, {"error": "name yourself with agent=, the code name the operator gave you"}))
            named = "name the running worker with worker=ID: the agent ID of a Claude Code worker, the path of a Codex subagent"
            for worker in (None, "", "   ", "x" * (S.WORKER_ID_MAX + 1)):
                self.assertEqual(await self.move(worker=worker), (400, {"error": named}), repr(worker)[:20])
            for also in ("2", "yes", "true"):
                self.assertEqual(await self.move(also=also),
                                 (400, {"error": "also is 1 to make the worker count for both its cards, and left "
                                                 "out otherwise"}), also)
            # the lane's agent is the one its listen call last named: a worker's or an old conversation's name is refused
            status, _ = await self.agent("GET", "/wait", "project=facilitator&timeout=0.2&agent=" + NAME)
            self.assertEqual(status, 200)
            self.assertEqual((await self.move(agent="opus-irm-15-1/sonnet-irm-15-1"))[0], 403)
            self.assertEqual((await self.move(agent="claude"))[0], 403)
            self.assertEqual(self.asked, [], "the operator was asked about a call that was refused")
            self.assertEqual((await self.move())[0], 200)
        self.run_(go())

    def test_the_operators_own_refusals_and_a_machine_it_cannot_ask_come_back_in_its_words(self):
        async def go():
            for status, said in ((400, {"error": "no worker of this project's agent runs under that ID: it may have "
                                                 "ended"}),
                                 (400, {"error": "This Mac's operator is older than this board and cannot move a worker"}),
                                 (400, {"error": "lab took too long to answer"}),
                                 (429, {"error": "lab has too many questions waiting, try again shortly"})):
                self.answer = (status, said)
                self.assertEqual(await self.move(), (status, said))
            # a board with no operator at all says so
            self.operator = None
            self.assertEqual(await self.move(), (400, {"error": "this board keeps no operator, so no worker can be "
                                                                "moved"}))
        self.run_(go())

    def test_a_project_on_a_server_is_asked_through_that_servers_link(self):
        async def go():
            with mock.patch.object(S, "_lane_server", lambda lane: "lab"):
                self.assertEqual((await self.move("a7", also="1"))[0], 200)
            self.assertEqual(self.asked, [("lab", "facilitator", NAME, "a7", "m1", True)])
        self.run_(go())

    def test_a_retry_under_the_same_operation_id_is_answered_from_the_receipt(self):
        async def go():
            first = await self.move(op="move-op-1")
            self.assertEqual(first[0], 200)
            again = await self.move(op="move-op-1")
            self.assertEqual(again, (200, {**first[1], "replayed": True}))
            self.assertEqual(len(self.asked), 1, "the operator was asked twice for one operation id")
            self.assertEqual((await self.move("a2", op="move-op-1"))[0], 409)
        self.run_(go())

    def test_the_call_counts_as_the_lane_in_touch(self):
        async def go():
            with S._lock:
                S._lane_heard.pop("facilitator", None)
            self.assertEqual((await self.move())[0], 200)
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
        # with the worker's code name, which the board hands over that worker's call by
        board = FakeBoard(200, {"ok": True, "box": "m8"})
        self.assertEqual(cards.take_worker_card(board, "demo", "opus-irm-15-1", "sonnet-irm-15-1"), ("m8", True))
        self.assertEqual(board.calls, [("POST", "/worker-card/take", {"project": "demo", "agent": "opus-irm-15-1",
                                                                      "worker": "sonnet-irm-15-1"},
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

    def test_the_runbook_and_the_late_messages_say_to_post_only_what_is_new(self):
        runbook = (Path(cards.__file__).resolve().parent.parent / "RUNBOOK.md").read_text(encoding="utf-8")
        for gone in ("Answer the card in your last message to avoid it", "so the person sees no reply from you",
                     "reply on the card with what was done and found, in full", "so your reply is all the person sees",
                     "Restate rather than reference"):
            self.assertNotIn(gone, runbook)
        for there in ("Post only what is new for the person", "`Nothing to post`"):
            self.assertIn(there, runbook)
        said = "answer with exactly Nothing to post and nothing else"
        for note in (cards.LATE_NOTE, cards.LATE_RESTART_NOTE, cards.FOLDED_NOTE):
            self.assertIn(said, note)
        self.assertTrue(cards.late_text("m7", [("alpha", "completed")]).rstrip().endswith("nothing is posted."))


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
    def info(task="a1", tag=None, **more):
        return {"name": "beta", "tag": tag, "task": task, "run": "r1", "kind": "task", **more}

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
        self.assertEqual(board.calls, [("POST", "/worker-card/take", {"project": "demo", "agent": NAME,
                                                                      "worker": "beta"}, cards.WORKER_CARD_TIMEOUT)])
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


class LinkBoard:
    """A lane's board as it keeps the agent's calls (server.py _post_worker_card, _post_worker_card_take), and says
    each take it was asked: a take that names a worker hands over that worker's call, else the agent's call that names
    no worker (worker ""); one that names none hands over the agent's oldest and drops every call of the lane."""

    def __init__(self, *links):
        self.links = dict(links)        # (agent, worker) -> card, oldest first
        self.takes = []                 # (agent, worker) of each take, in the order they came
        self.lock = threading.Lock()

    def call(self, method, route, query=None, body=None, timeout=30):
        query = dict(query or {})
        if route != "/worker-card/take":
            return 200, {"ok": True}
        with self.lock:
            agent, worker = query["agent"], query.get("worker")
            self.takes.append((agent, worker))
            if worker:
                card = self.links.pop((agent, worker), None)
                if card is None:
                    card = self.links.pop((agent, ""), None)
            else:
                card = next((card for (name, _), card in self.links.items() if name == agent), None)
                self.links.clear()
        return 200, {"ok": True, "box": card}


class SlowLinkBoard(LinkBoard):
    """A LinkBoard whose first take waits until the test opens the gate, as a board that answers slowly does: the
    binder's jobs behind it wait."""

    def __init__(self, *links):
        super().__init__(*links)
        self.gate, self.waiting, self.slow = threading.Event(), threading.Event(), True

    def call(self, method, route, query=None, body=None, timeout=30):
        if route == "/worker-card/take" and self.slow:
            self.slow = False
            self.waiting.set()
            self.gate.wait(10)
        return super().call(method, route, query, body, timeout)


class Links(unittest.TestCase):
    """The operator's side of the call that names a worker: each start asks for its own worker's card, and the let-go of
    calls no subagent followed is asked only when no call a later turn made could be dropped by it."""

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
    def start(task, name, tag, kind="task", prompt=None):
        return {"name": name, "tag": tag, "task": task, "id": task, "run": "r-" + task, "call": "toolu_" + task,
                "path": None, "kind": kind, "prompt": prompt}

    def test_the_name_a_start_carries_is_the_first_line_of_its_brief_else_its_descriptions_first_word(self):
        name = lanes._worker_name
        brief = "Your code name is claude-opus-5-5-xhigh-irm-27-1/claude-sonnet-5-5-xhigh-irm-27-11.\n\n# Fix the faults"
        self.assertEqual(name(self.start("a1", "Fix the faults", None, prompt=brief)),
                         "claude-opus-5-5-xhigh-irm-27-1/claude-sonnet-5-5-xhigh-irm-27-11")
        self.assertEqual(name(self.start("a1", "Fix", None, prompt="Your code name is alpha: go.\nMore")), "alpha")
        # a brief that names no code name on its first line, or none at all: the description's first word
        self.assertEqual(name(self.start("a1", "beta-2: build the picker", None, prompt="Build the picker.")), "beta-2")
        self.assertEqual(name(self.start("a1", "beta-2, build the picker", None)), "beta-2")
        self.assertEqual(name(self.start("a1", "  beta-2 ", None, prompt="")), "beta-2")
        self.assertEqual(name(self.start("a1", "", None)), None)
        self.assertEqual(name(self.start("a1", ":", None)), None)
        # a Codex start has no description to read: its brief or nothing
        self.assertEqual(name(self.start("t1", "Start subagent x", None, kind="thread")), None)
        self.assertEqual(name(self.start("t1", "Start subagent x", None, kind="thread", prompt="Your code name is x")), "x")
        self.assertEqual(name({"name": "beta"}), None)

    def test_two_workers_started_back_to_back_each_take_their_own_card_whichever_started_first(self):
        board = LinkBoard(((NAME, "alpha"), "m5"), ((NAME, "beta"), "m6"))
        mine, owner = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        # the second call's worker starts first
        mine._subagent_started("toolu_b", self.start("b1", "beta builds it", hand))
        mine._subagent_started("toolu_a", self.start("a1", "alpha builds it", hand))
        self.assertEqual(mine._card_for("toolu_b", "b1", hand, wait=True), "m6")
        self.assertEqual(mine._card_for("toolu_a", "a1", hand, wait=True), "m5")
        self.assertEqual(board.takes, [(NAME, "beta"), (NAME, "alpha")])
        self.assertEqual(board.links, {})

    def test_a_start_that_names_no_worker_asks_the_board_nothing_and_takes_nothing(self):
        board = LinkBoard(((NAME, "alpha"), "m5"))
        mine, owner = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        mine._subagent_started("toolu_h", self.start("h1", "", hand))
        self.assertEqual(mine._card_for("toolu_h", "h1", hand, wait=True), "m1")
        time.sleep(0.3)
        self.assertEqual((board.takes, board.links), ([], {(NAME, "alpha"): "m5"}))
        # a helper whose description names no worker the agent made a call for asks, and gets nothing
        mine._subagent_started("toolu_x", self.start("x1", "Explore the code", hand))
        self.assertEqual(mine._card_for("toolu_x", "x1", hand, wait=True), "m1")
        self.assertEqual((board.takes, board.links), ([(NAME, "Explore")], {(NAME, "alpha"): "m5"}))
        # and the worker that starts after it takes its call
        mine._subagent_started("toolu_a", self.start("a1", "alpha builds it", hand))
        self.assertEqual(mine._card_for("toolu_a", "a1", hand, wait=True), "m5")

    def test_a_codex_start_with_no_brief_takes_the_oldest_call_of_the_agent(self):
        board = LinkBoard(((NAME, "alpha"), "m5"), ((NAME, "beta"), "m6"))
        mine, owner = self.orchestrator(board)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        mine._subagent_started("thread-x", self.start("child-thread-x", "Start subagent x", hand, kind="thread"))
        self.assertEqual(mine._card_for("thread-x", "child-thread-x", hand, wait=True), "m5")
        self.assertEqual(board.takes, [(NAME, None)])
        # one that carries its brief is matched by the name on it
        board.links[(NAME, "gamma")] = "m7"
        board.links[(NAME, "delta")] = "m8"
        mine._subagent_started("thread-y", self.start("child-thread-y", "Start subagent y", hand, kind="thread",
                                                      prompt="Your code name is delta\nGo."))
        self.assertEqual(mine._card_for("thread-y", "child-thread-y", hand, wait=True), "m8")
        self.assertEqual(board.takes[-1], (NAME, "delta"))
        self.assertEqual(board.links, {(NAME, "gamma"): "m7"})

    def test_a_later_run_the_agent_made_a_call_for_takes_the_named_card_and_any_other_keeps_the_first(self):
        board = LinkBoard()
        mine, owner = self.orchestrator(board)
        first, other = lanes._Hand({"box": "m5"}, 1, "text"), lanes._Hand({"box": "m9"}, 2, "text")
        run = self.start("a1", "alpha builds it", first)
        mine._subagent_started("toolu_1", run)
        mine._worker_started("toolu_1", run)
        self.assertEqual(mine._card_for("toolu_1", "a1", first, wait=True), "m5")
        mine._worker_ended("toolu_1", run, "completed")
        # carried on in a turn on m9 with no call: the first card
        carried = {**self.start("a1", "alpha builds it", other), "call": "toolu_2"}
        mine._subagent_started("toolu_2", carried)
        mine._worker_started("toolu_2", carried)
        self.assertEqual(mine._card_for("toolu_2", "a1", other, wait=True), "m5")
        self.assertEqual(mine.live_cards(), {"m5"})
        mine._worker_ended("toolu_2", carried, "completed")
        # carried on after a call that names the worker: the named card, which the runs after it keep
        board.links[(NAME, "alpha")] = "m7"
        named = {**self.start("a1", "alpha builds it", other), "call": "toolu_3"}
        mine._subagent_started("toolu_3", named)
        mine._worker_started("toolu_3", named)
        self.assertEqual(mine._card_for("toolu_3", "a1", other, wait=True), "m7")
        mine._worker_ended("toolu_3", named, "completed")
        last = {**self.start("a1", "alpha builds it", first), "call": "toolu_4"}
        mine._subagent_started("toolu_4", last)
        mine._worker_started("toolu_4", last)
        self.assertEqual(mine._card_for("toolu_4", "a1", first, wait=True), "m7")

    def test_the_let_go_and_the_stop_ask_with_no_name(self):
        board = LinkBoard(((NAME, "alpha"), "m5"))
        mine, owner = self.orchestrator(board)
        mine._binds.put(("let go", None, None, None))
        self.assertTrue(until(lambda: board.takes, 3))
        self.assertEqual((board.takes, board.links), ([(NAME, None)], {}))

    # -- the let-go behind a slow take
    @staticmethod
    def quiet_agent(mine):
        """A stand-in for the agent's program that says whether a turn or a cycle is open, as the test sets it."""
        quiet = SimpleNamespace(turns=0, cycle=False)
        mine.client = SimpleNamespace(turns_open=lambda: quiet.turns, cycle_open=lambda: quiet.cycle)
        return quiet

    def slow_start(self):
        """An orchestrator whose first worker's take waits on the board, and the let-go its turn's end queued behind it."""
        board = SlowLinkBoard()
        mine, owner = self.orchestrator(board)
        quiet = self.quiet_agent(mine)
        first, second = lanes._Hand({"box": "m1"}, 1, "text"), lanes._Hand({"box": "m2"}, 2, "text")
        mine._subagent_started("toolu_s", self.start("s1", "slow does it", first))
        self.assertTrue(board.waiting.wait(5))
        mine._let_go_if_quiet()
        return board, mine, quiet, second

    def test_a_let_go_behind_a_slow_take_never_drops_the_call_a_later_turn_made(self):
        board, mine, quiet, second = self.slow_start()
        # the next turn names m5 for alpha, starts alpha and ends, all while the board is slow
        quiet.turns = 1
        board.links[(NAME, "alpha")] = "m5"
        mine._subagent_started("toolu_a", self.start("a1", "alpha does it", second))
        quiet.turns = 0
        mine._let_go_if_quiet()
        board.gate.set()
        self.assertEqual(mine._card_for("toolu_a", "a1", second, wait=True), "m5")
        # the first let-go was passed over, and the one the later turn's end queued is the one asked
        self.assertTrue(until(lambda: len(board.takes) == 3, 5), board.takes)
        self.assertEqual(board.takes, [(NAME, "slow"), (NAME, "alpha"), (NAME, None)])

    def test_a_let_go_that_finds_a_turn_open_leaves_its_call_and_that_turns_end_lets_go(self):
        board, mine, quiet, second = self.slow_start()
        # the next turn has named m5 for alpha, and not started it yet when the board answers
        quiet.turns = 1
        board.links[(NAME, "alpha")] = "m5"
        board.gate.set()
        self.assertTrue(until(lambda: board.takes, 5))
        time.sleep(0.5)
        self.assertEqual(board.links, {(NAME, "alpha"): "m5"}, "a let-go dropped the open turn's call")
        mine._subagent_started("toolu_a", self.start("a1", "alpha does it", second))
        self.assertEqual(mine._card_for("toolu_a", "a1", second, wait=True), "m5")
        # a call that turn made and no subagent followed is let go at its end
        board.links[(NAME, "ghost")] = "m6"
        quiet.turns = 0
        mine._let_go_if_quiet()
        self.assertTrue(until(lambda: board.links == {}, 5), board.links)

    def test_a_let_go_that_finds_a_cycle_open_waits_for_its_end_too(self):
        board, mine, quiet, _ = self.slow_start()
        quiet.cycle = True
        board.links[(NAME, "ghost")] = "m6"
        board.gate.set()
        self.assertTrue(until(lambda: board.takes, 5))
        time.sleep(0.5)
        self.assertEqual(board.links, {(NAME, "ghost"): "m6"})
        quiet.cycle = False
        mine._let_go_if_quiet()
        self.assertTrue(until(lambda: board.links == {}, 5), board.links)

    def test_the_let_go_queued_as_the_agent_starts_is_asked_with_a_turn_open(self):
        # a call from before this start is let go first, whatever the agent does by then
        board = LinkBoard(((NAME, "old"), "m9"))
        mine, owner = self.orchestrator(board)
        self.quiet_agent(mine).turns = 1
        mine._binds.put(("let go", None, None, None))
        self.assertTrue(until(lambda: board.takes, 3))
        self.assertEqual((board.takes, board.links), ([(NAME, None)], {}))


class Stolen(unittest.TestCase):
    """A real client tied to an Orchestrator as the operator ties them, fed Claude Code's messages, and the board's
    way of keeping the agent's calls (LinkBoard): a task the operator finds in Claude Code's list, with a description
    that names no worker the agent made a call for, does not take the call made for the worker that starts next."""

    def setUp(self):
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None,
                                notes=[], limits_file=None,
                                record=SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: None))
        owner.note = owner.notes.append
        mine = lanes.Orchestrator(owner, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        mine.table = {"claude": {"background_subagents": True}}
        mine._ref_of = lambda card: ""
        mine._settle_ends = lambda: None
        self.board = mine.api = LinkBoard()
        thread = threading.Thread(target=mine._binder, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 5)
        self.addCleanup(mine.stopping.set)
        client = mine._client(["x"], {})
        client.session_id = "s1"
        client._send = lambda message: None
        mine.client = client
        self.mine, self.client = mine, client

    def raw(self, **message):
        self.client._dispatch({"jsonrpc": "2.0", "method": acp.RAW_SDK, "params": {"sessionId": "s1",
                                                                                    "message": message}})

    def test_a_task_found_in_the_list_takes_nothing_and_the_worker_that_starts_later_takes_its_card(self):
        self.board.links[(NAME, "builder-7")] = "m5"        # the agent's call for card m5, naming the worker it starts
        turn = self.client.start_prompt("Card m2: words", tag=lanes._Hand({"box": "m2"}, 1, "text"))
        ident = self.client._next_id
        # a review's own helper, which Claude Code lists with no parent and no start message
        self.raw(type="system", subtype="background_tasks_changed", tasks=[
            {"task_id": "helper1", "task_type": "local_agent", "subagent_type": "general-purpose", "run_id": "rh",
             "description": "Review helper"}])
        time.sleep(acp.LIVE_GAP + 0.2)
        self.client.reconcile("a decision")
        self.assertTrue(until(lambda: self.board.takes, 5))
        # the worker the agent made the call for starts now
        self.client._dispatch({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1", "update": {
            "sessionUpdate": "tool_call", "toolCallId": "toolu_W", "title": "Agent", "status": "in_progress",
            "_meta": {"claudeCode": {"toolName": "Agent"}}}}})
        self.raw(type="system", subtype="task_started", task_id="w1", tool_use_id="toolu_W", run_id="rw",
                 description="builder-7 builds the picker", task_type="local_agent", is_backgrounded=True,
                 subagent_type="general-purpose")
        self.raw(type="result", subtype="success", is_error=False, num_turns=1, result="", origin={"kind": "human"})
        self.client._dispatch({"jsonrpc": "2.0", "id": ident, "result": {"stopReason": "end_turn"}})
        self.assertTrue(until(lambda: all(b.done.is_set() for b in self.mine._bindings.values()), 5))
        helper = self.mine._card_for("task helper1", "helper1", self.mine._workers["task helper1"]["tag"], wait=False)
        worker = self.mine._card_for("toolu_W", "w1", self.mine._workers["toolu_W"]["tag"], wait=False)
        self.assertEqual(worker, "m5")
        self.assertNotEqual(helper, "m5")
        self.assertEqual(self.board.takes, [(NAME, "Review"), (NAME, "builder-7")])


class StateBoard(FakeBoard):
    """A lane's board that takes a worker-card ask as FakeBoard does, and says each card's last reply."""

    def call(self, method, route, query=None, body=None, timeout=30):
        if route == "/state":
            self.calls.append((method, route, dict(query or {}), timeout))
            return 200, {"boxes": [{"id": c, "replyId": "r-" + c} for c in ("m1", "m2", "m3", "m9")]}
        return super().call(method, route, query, body, timeout)


class Moves(unittest.TestCase):
    """The operator's record of which card a worker is for, which the agent's call moves (Orchestrator.move_worker):
    what the lane's list, a result, a request, a blocked step, the record and the board's rules then say; a scripted
    board and no program."""

    def orchestrator(self, board=None, binder=False, lane="demo", name=NAME):
        self.recorded = []
        record = SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: self.recorded.append(fields),
                                 start_turn=lambda lane, card: None, end_turn=lambda lane, card: None,
                                 start_no_card_turn=lambda lane: None, end_no_card_turn=lambda lane: None)
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None, notes=[],
                                record=record, events=[], woken=[])
        owner.note = owner.notes.append
        owner.work_event = lambda lane, fact: owner.events.append(fact)
        owner.live_changed = owner.woken.append
        mine = lanes.Orchestrator(owner, lane, "claude", name, "Opus 5.5", "/", lane)
        mine.api = board or StateBoard(200, {"ok": True, "box": None})
        self.addCleanup(mine.stopping.set)
        if binder:
            thread = threading.Thread(target=mine._binder, daemon=True)
            thread.start()
            self.addCleanup(thread.join, 5)
        return mine, owner

    @staticmethod
    def info(task="a1", key="toolu_1", tag=None, **more):
        return {"name": "beta", "tag": tag, "task": task, "id": task, "run": "r1", "call": key, "path": None,
                "kind": "task", **more}

    def running(self, mine, key="toolu_1", task="a1", tag=None, named=None, **more):
        """A worker that runs for the card its turn was for, or the card the agent named for it, as the board said;
        its start told to the board's rules."""
        info = self.info(task, key, tag, **more)
        binding = lanes._Binding()
        binding.card = named
        binding.done.set()
        mine._bindings[key] = binding
        mine._worker_started(key, info)
        return info

    def fresh(self, owner):
        owner.events.clear()
        owner.woken.clear()
        self.recorded.clear()

    @staticmethod
    def started(card, ident="a1"):
        return {"card": card, "what": "worker", "state": "started", "id": ident, "how": None}

    def test_a_running_worker_is_tied_to_the_card_it_is_moved_to_for_all_its_runs(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, tag=hand)
        self.assertEqual(mine.live_cards(), {"m1"})
        self.assertEqual(owner.events, [self.started("m1")])
        self.fresh(owner)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", False), (True, {"ok": True, "from": "m1"}))
        # the lane's list, the one the operator tells the board, names the new card and not the old one
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=False), "m2")
        self.assertEqual(mine.live_cards(), {"m2"})
        # a later run of the same worker, whatever its call or turn, is the new card's
        self.assertEqual(mine._card_for("toolu_9", "a1", hand, wait=False), "m2")
        # the board's rules hear the worker started on the new card, the sender is woken, the record names the card
        self.assertEqual([(e["card"], e["state"], e["id"]) for e in owner.events], [("m2", "started", "a1")])
        self.assertTrue(owner.woken)
        self.assertEqual(self.recorded[-1]["workers"], [{"card": "m2", "name": "beta", "id": "a1", "call": "toolu_1"}])
        self.assertTrue(any("moved a worker" in n and "(lane demo)" in n for n in owner.notes), owner.notes)
        # and it can be moved again, to a card of a worker that named none too
        self.assertEqual(mine.move_worker(NAME, "a1", "m3", False), (True, {"ok": True, "from": "m2"}))
        self.assertEqual(mine.live_cards(), {"m3"})

    def test_its_result_its_end_to_the_rules_its_requests_and_its_blocked_steps_follow_the_card(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = self.running(mine, tag=hand)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", False)[0], True)
        # a request for the person's OK that comes now is asked on the card the worker is for
        self.assertEqual(mine._worker_card("toolu_1"), "m2")
        # a blocked step of the worker goes on that card once the gather is over
        posted = []
        mine._post_steps = lambda card, steps: posted.append((card, [s["title"] for s in steps]))
        with mock.patch.object(lanes, "GATHER_SECONDS", 0.3):
            mine._stray_step({"worker": "toolu_1", "id": "tb1", "title": "rm -rf build", "reason": "blocked"})
            self.assertTrue(until(lambda: posted, 5))
        self.assertEqual(posted, [("m2", ["rm -rf build"])])
        # its end is told to the rules on that card, and its result waits to be posted there
        self.fresh(owner)
        mine._worker_ended("toolu_1", info, "completed")
        self.assertEqual([(e["card"], e["state"], e["how"]) for e in owner.events], [("m2", "ended", "finished")])
        self.assertEqual([r.card for r in mine._results], ["m2"])
        # it is no longer running, but stays in the record, marked ended, until its result settles
        self.assertEqual([(w["card"], w["name"], w["ended"]) for w in self.recorded[-1]["workers"]],
                         [("m2", "beta", "completed")])

    def test_a_worker_moved_with_also_counts_for_both_cards_and_a_later_move_without_it_leaves_the_others(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = self.running(mine, tag=hand)
        self.fresh(owner)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", True), (True, {"ok": True, "from": "m1"}))
        # green for both; its result, its requests and its blocked steps are the new card's alone
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=False), "m2")
        self.assertEqual(mine._worker_card("toolu_1"), "m2")
        self.assertEqual([(e["card"], e["state"]) for e in owner.events], [("m2", "started")])
        # a later run keeps both
        self.assertEqual(mine._also_cards("toolu_9", {"id": "a1"}), {"m1"})
        # a third card joins, and the other two stay
        self.assertEqual(mine.move_worker(NAME, "a1", "m3", True), (True, {"ok": True, "from": "m2"}))
        self.assertEqual(mine.live_cards(), {"m1", "m2", "m3"})
        # the card it is on, with also: nothing to change
        self.assertEqual(mine.move_worker(NAME, "a1", "m3", True), (True, {"ok": True, "from": "m3", "unchanged": True}))
        # without also the worker leaves every card but the one named
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", False), (True, {"ok": True, "from": "m3"}))
        self.assertEqual(mine.live_cards(), {"m2"})
        self.assertEqual(mine._also_cards("toolu_1", {"id": "a1"}), set())
        # and when it ends the card its result goes to is the card it was moved to last
        mine._worker_ended("toolu_1", info, "completed")
        self.assertEqual([r.card for r in mine._results], ["m2"])

    def test_a_worker_moved_to_the_card_it_is_on_changes_nothing(self):
        mine, owner = self.orchestrator()
        self.running(mine, tag=lanes._Hand({"box": "m1"}, 1, "text"))
        self.fresh(owner)
        self.assertEqual(mine._task_cards, {"a1": "m1"})        # the card it started for, kept for its later runs
        self.assertEqual(mine.move_worker(NAME, "a1", "m1", False), (True, {"ok": True, "from": "m1", "unchanged": True}))
        self.assertEqual(mine.move_worker(NAME, "a1", "m1", True), (True, {"ok": True, "from": "m1", "unchanged": True}))
        self.assertEqual((owner.events, owner.woken, self.recorded, mine._task_cards, mine._task_also),
                         ([], [], [], {"a1": "m1"}, {}))

    def test_what_is_not_a_running_worker_of_this_agent_is_refused_and_changes_nothing(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = self.running(mine, tag=hand)
        self.running(mine, "toolu_2", "a2", tag=hand)
        mine._worker_ended("toolu_2", self.info("a2", "toolu_2", hand), "completed")
        self.fresh(owner)
        gone = ("no worker of this project's agent runs under that ID: it may have ended, or belong to another agent "
                "or project. Name a running worker by its agent ID (for Codex, the subagent's path)")
        # one that ended, one that never was, the Agent call's id, a thread or a path of no worker, and none named;
        # the words fit the 200 characters the board keeps of an operator's refusal
        self.assertLessEqual(len(gone), 200)
        for worker in ("a2", "a404", "", "toolu_1", "child-thread-x", "/root/beta"):
            self.assertEqual(mine.move_worker(NAME, worker, "m2", True), (False, gone), worker)
        # an agent that is not this one: a worker's own name, an old conversation's
        for name in (NAME + "/sonnet-irm-15-1", "sonnet-irm-15-1", "claude", ""):
            said = mine.move_worker(name, "a1", "m2", False)
            self.assertFalse(said[0])
            self.assertIn("is not this project's agent, which is " + NAME, said[1])
        # an agent that is being ended
        mine.stopping.set()
        said = mine.move_worker(NAME, "a1", "m2", False)
        self.assertFalse(said[0])
        self.assertIn("is ending", said[1])
        mine.stopping.clear()
        # nothing changed by any of them: each worker keeps the card it started for
        self.assertEqual((owner.events, owner.woken, self.recorded, mine._task_cards, mine._task_also),
                         ([], [], [], {"a1": "m1", "a2": "m1"}, {}))
        self.assertEqual(mine.live_cards(), {"m1"})
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=False), "m1")
        self.assertEqual(info["id"], "a1")

    def test_a_worker_of_another_lane_is_not_found_by_this_lanes_call(self):
        mine, _ = self.orchestrator()
        theirs, _ = self.orchestrator(lane="other", name=NAME + "-b")
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, tag=hand)
        self.running(theirs, "toolu_5", "a5", lanes._Hand({"box": "m3"}, 1, "text"))
        lane_set = SimpleNamespace(_lock=threading.Lock(), _running={"demo": mine, "other": theirs},
                                   live_flush=lambda lane: None)
        gone = lanes.Lanes.move_worker(lane_set, "demo", NAME, "a5", "m2", False)
        self.assertEqual(gone[0], False)
        self.assertIn("no worker of this project's agent runs under that ID", gone[1])
        # nor does the other lane's agent, with its own name, find this lane's worker; and nothing moved
        self.assertFalse(lanes.Lanes.move_worker(lane_set, "other", NAME + "-b", "a1", "m2", False)[0])
        self.assertFalse(lanes.Lanes.move_worker(lane_set, "other", NAME, "a5", "m2", False)[0])      # not its name
        self.assertEqual((mine.live_cards(), theirs.live_cards()), ({"m1"}, {"m3"}))
        self.assertEqual(lanes.Lanes.move_worker(lane_set, "other", NAME + "-b", "a5", "m4", False),
                         (True, {"ok": True, "from": "m3"}))
        self.assertEqual((mine.live_cards(), theirs.live_cards()), ({"m1"}, {"m4"}))

    def test_a_worker_paused_on_its_own_background_work_is_moved_too(self):
        mine, owner = self.orchestrator()
        info = self.running(mine, tag=lanes._Hand({"box": "m1"}, 1, "text"))
        mine._worker_ended("toolu_1", info, acp.PAUSED)         # Claude Code reports it ended; it waits on its own work
        self.assertTrue(mine._workers["toolu_1"].get("paused"))
        mine._settle(list(mine._results), "posted")     # the cycle that answers the pause posted its report on m1
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", True), (True, {"ok": True, "from": "m1"}))
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        self.assertTrue(mine._workers["toolu_1"].get("paused"))
        # moved on without also while still paused, it leaves the old card, and its real end is posted on the new one
        self.assertEqual(mine.move_worker(NAME, "a1", "m3", False), (True, {"ok": True, "from": "m2"}))
        self.assertEqual(mine.live_cards(), {"m3"})
        mine._worker_ended("toolu_1", info, "completed")
        self.assertEqual([r.card for r in mine._results], ["m3"])

    def test_the_card_a_worker_leaves_stays_on_the_list_while_other_work_of_its_own_runs(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, tag=hand)
        self.running(mine, "toolu_2", "a2", tag=hand)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", False), (True, {"ok": True, "from": "m1"}))
        # the other worker still runs for m1, so m1 stays green and is not the person's turn yet
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        # once that one leaves it too, m1 drops off the list
        self.assertEqual(mine.move_worker(NAME, "a2", "m3", False), (True, {"ok": True, "from": "m1"}))
        self.assertEqual(mine.live_cards(), {"m2", "m3"})

    def test_a_move_while_the_worker_asks_for_an_ok_leaves_that_request_on_the_card_it_was_asked_on(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, tag=hand)
        # the worker's request for the person's OK is asked on m1, which is the person's turn while it waits
        mine._asking = lanes._Asking(SimpleNamespace(worker="toolu_1"), "m1", None)
        self.assertEqual(mine.live_cards(), set())
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", True), (True, {"ok": True, "from": "m1"}))
        # the new card is green at once; m1 stays the person's turn while the request waits there
        self.assertEqual(mine.live_cards(), {"m2"})
        self.assertEqual(mine._asking.card, "m1")
        # answered, the worker counts for both cards again
        mine._asking = None
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        # moved without also while it asks, m1 stays the person's turn after the answer
        mine._asking = lanes._Asking(SimpleNamespace(worker="toolu_1"), "m1", None)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", False), (True, {"ok": True, "from": "m2"}))
        self.assertEqual(mine.live_cards(), {"m2"})
        mine._asking = None
        self.assertEqual(mine.live_cards(), {"m2"})
        # and its next request is asked on the card it is for now
        self.assertEqual(mine._worker_card("toolu_1"), "m2")

    def test_a_worker_whose_card_the_board_has_not_said_yet_is_moved_and_the_board_does_not_undo_it(self):
        gate = threading.Event()

        class Slow(StateBoard):
            def call(self, method, route, query=None, body=None, timeout=30):
                if route == "/worker-card/take":
                    gate.wait(10)
                    return 200, {"ok": True, "box": "m9"}
                return super().call(method, route, query, body, timeout)

        mine, owner = self.orchestrator(Slow(), binder=True)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        info = self.info(tag=hand)
        mine._subagent_started("toolu_1", info)
        mine._worker_started("toolu_1", info)
        self.assertEqual(mine.live_cards(), set(), "a worker counts for no card until the board said which")
        # nothing is known to count for yet: no card to keep green with also, and none was reported
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", True), (True, {"ok": True, "from": None}))
        self.assertEqual(mine.live_cards(), set())
        self.assertEqual(owner.events, [])
        gate.set()
        # the call the agent made before the start named m9, and was taken: the move after it is the latest word
        self.assertTrue(until(lambda: mine.live_cards() == {"m2"}, 5), mine.live_cards())
        self.assertEqual(mine._card_for("toolu_1", "a1", hand, wait=True), "m2")
        self.assertTrue(until(lambda: [(e["card"], e["state"]) for e in owner.events] == [("m2", "started")], 5),
                        owner.events)

    def test_a_codex_subagent_is_found_by_its_path_or_its_thread_and_its_end_is_told_on_the_new_card(self):
        mine, owner = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, "thread child-thread-w", "child-thread-w", hand, name="w", path="/root/w", kind="thread",
                     call=None)
        self.fresh(owner)
        self.assertEqual(mine.move_worker(NAME, "/root/w", "m2", False), (True, {"ok": True, "from": "m1"}))
        self.assertEqual(mine.live_cards(), {"m2"})
        # the late work of its thread, which Codex is woken with, names the card it was moved to
        self.assertEqual(mine._named_card("thread child-thread-w", "child-thread-w", wait=False), "m2")
        self.assertEqual(mine.move_worker(NAME, "child-thread-w", "m2", False)[1], {"ok": True, "from": "m2",
                                                                                     "unchanged": True})
        self.assertEqual(mine.move_worker(NAME, "child-thread-w", "m3", True)[1], {"ok": True, "from": "m2"})
        self.assertEqual(mine.live_cards(), {"m2", "m3"})
        self.assertEqual(self.recorded[-1]["workers"], [{"card": "m3", "name": "w", "id": "child-thread-w",
                                                         "path": "/root/w"}])

    def test_a_move_tied_by_a_call_a_later_run_made_is_dropped_by_the_later_call(self):
        # a later run of a moved worker that the agent ties to a card with the call before a start is that call's
        # card, with none of the cards the move kept
        board = StateBoard(200, {"ok": True, "box": "m9"})
        mine, owner = self.orchestrator(board, binder=True)
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.running(mine, tag=hand)
        self.assertEqual(mine.move_worker(NAME, "a1", "m2", True)[0], True)
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        mine._subagent_started("toolu_2", self.info("a1", "toolu_2", hand))
        mine._worker_started("toolu_2", self.info("a1", "toolu_2", hand))
        self.assertTrue(until(lambda: mine.live_cards() == {"m9"}, 5), mine.live_cards())
        self.assertEqual(mine._task_also, {})

    def test_the_lanes_ask_the_agent_of_the_lane_and_the_board_is_told_before_the_answer(self):
        done = []

        class Agent:
            stopping = threading.Event()

            def move_worker(self, *fields):
                done.append(("moved",) + fields)
                return True, {"ok": True, "from": "m1"}

        lane_set = SimpleNamespace(_lock=threading.Lock(), _running={"demo": Agent()},
                                   live_flush=lambda lane: done.append(("flushed", lane)))
        move = lambda *fields: lanes.Lanes.move_worker(lane_set, *fields)       # noqa: E731
        self.assertEqual(move("demo", NAME, "a1", "m2", True), (True, {"ok": True, "from": "m1"}))
        self.assertEqual(done, [("moved", NAME, "a1", "m2", True), ("flushed", "demo")])
        # no agent of the lane, or one that is ending: refused in words, nothing flushed
        done.clear()
        self.assertEqual(move("other", NAME, "a1", "m2", False),
                         (False, "no agent of this project runs now, so no worker can be moved"))
        Agent.stopping.set()
        self.addCleanup(Agent.stopping.clear)
        self.assertFalse(move("demo", NAME, "a1", "m2", False)[0])
        self.assertEqual(done, [])

    def test_the_operators_poll_answers_the_boards_question_through_the_lanes(self):
        asked = []

        class Lanes:
            def __init__(self, answer):
                self.answer = answer

            def move_worker(self, *fields):
                asked.append(fields)
                if isinstance(self.answer, Exception):
                    raise self.answer
                return self.answer

        ask = {"id": "7-ab", "op": "worker-card", "args": ["demo", NAME, "a1", "m2", ""]}
        self.assertEqual(agent_operator.answer_ask(ask, Lanes((True, {"ok": True, "from": "m1"}))),
                         {"id": "7-ab", "answer": {"ok": True, "from": "m1"}})
        self.assertEqual(asked, [("demo", NAME, "a1", "m2", False)])
        self.assertEqual(agent_operator.answer_ask({**ask, "args": ["demo", NAME, "a1", "m2", "1"]},
                                                   Lanes((True, {"ok": True, "from": None}))),
                         {"id": "7-ab", "answer": {"ok": True, "from": None}})
        self.assertEqual(asked[-1][-1], True)
        # a refusal is the operator's words, cut at 200 characters as the board keeps them
        self.assertEqual(agent_operator.answer_ask(ask, Lanes((False, "no worker runs under that ID"))),
                         {"id": "7-ab", "error": "no worker runs under that ID"})
        self.assertEqual(len(agent_operator.answer_ask(ask, Lanes((False, "x" * 500)))["error"]), 200)
        # a question that is not in shape, one for a lane's operator with no lanes, and a call that breaks
        for bad in ({**ask, "args": ["demo", NAME, "a1"]}, {**ask, "args": ["demo", NAME, "a1", "m2", 1]},
                    {**ask, "args": "demo"}):
            self.assertEqual(agent_operator.answer_ask(bad, Lanes((True, {}))),
                             {"id": "7-ab", "error": "the operator does not answer that"})
        self.assertEqual(agent_operator.answer_ask(ask, None), {"id": "7-ab", "error": "the operator does not answer that"})
        self.assertEqual(agent_operator.answer_ask(ask, Lanes(RuntimeError("boom"))),
                         {"id": "7-ab", "error": "the operator could not move the worker"})
        self.assertIsNone(agent_operator.answer_ask({"op": "worker-card", "args": []}, Lanes((True, {}))))
        # the folders' questions are still the folders'
        self.assertEqual(agent_operator.answer_ask({"id": "1-x", "op": "run", "args": ["rm"]}, None),
                         {"id": "1-x", "error": "the server does not answer that"})


class OperatorKit(unittest.TestCase):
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

    def polling(self, mine):
        """The operator's poll of this scratch board, as the operator makes it for this Mac, until the test ends: the
        board's questions (an agent's move of a worker) are answered by what the operator hands them to, over mine."""
        self.addCleanup(poll_as_operator(self.board, self.folder, mine))


class Operator(OperatorKit):
    """End to end: the card an agent names for the subagent it starts, and what follows it."""

    # -- the board, with its lock on
    def test_only_an_agent_names_a_card_and_only_the_operator_takes_one(self):
        lane, _ = self.project("locked")
        card = self.board.new_card(lane, "Locked")
        named = "/worker-card?" + urllib.parse.urlencode({"project": lane, "box": card, "agent": NAME,
                                                          "worker": "alpha"})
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
        # a call that names no worker, as the runbook gave it before worker=, is taken by the next start
        unnamed = "/worker-card?" + urllib.parse.urlencode({"project": lane, "box": card, "agent": NAME})
        self.assertEqual(self.board.call("POST", unnamed, ""), (200, {"ok": True, "box": card}))
        self.assertEqual(cards.take_worker_card(operator, lane, NAME, "helper"), (card, True))
        self.assertEqual(cards.take_worker_card(operator, lane, NAME, "helper"), (None, True))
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

    def test_a_call_that_names_no_worker_is_taken_by_the_next_start(self):
        # an agent whose conversation began with the runbook from before worker= makes the call with no worker: the
        # subagent it starts next still takes it, as before, and does not fall back to the card of its turn
        mine, lane, _ = self.started("oldcall")
        other = self.answered(lane, "Other")
        turn = self.worker(lane, "beta", words=" for card %s with the old call" % other)
        self.took(other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 10), self.workers_kept(lane))
        self.end("beta", text="Beta found the bug.")
        self.rows_are(other, ["ECHO: a plain question", "Beta found the bug."])
        self.assertEqual(self.rows(turn), ["ECHO: please start a background worker called beta for card %s with the "
                                           "old call" % other])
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

    def carried_elsewhere(self, name, two=False):
        """A lane with workers beta (and gamma, when two) started for other cards, then the operator restarted so
        the message that tells of them carries none on. (Lanes, lane, the cards they are for, their record entries)"""
        mine, lane, folder = self.started(name)
        other = self.answered(lane, "Other")
        self.worker_for(lane, "beta", other)
        entries = [{"card": other, "name": "beta", "id": "a1", "call": "toolu_w1"}]
        cards_for = [other]
        if two:
            third = self.answered(lane, "Third")
            self.worker_for(lane, "gamma", third)
            entries.append({"card": third, "name": "gamma", "id": "a2", "call": "toolu_w2"})
            cards_for.append(third)
        self.assertTrue(until(lambda: len((self.entry(lane) or {}).get("workers") or []) == len(entries), 10),
                        self.entry(lane))
        again = self.restarted(mine, FAKE_ACP_CARRY_ONLY_CARDS="1")
        for card, entry in zip(cards_for, entries):
            self.assertTrue(until(lambda: cards.workers_cut_off_text(card, [entry], "fake") in self.prompts_seen(), 30),
                            self.prompts_seen()[-3:])
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("working") == [], 30), self.entry(lane))
        return again, lane, cards_for, entries

    def test_a_worker_carried_on_in_another_cards_turn_after_a_restart_keeps_its_recorded_card(self):
        # the record names the card of each worker, and the restart ties it back, so a worker the agent carries on in
        # the turn of some other card (not the message that told of it) still reports on its own card
        again, lane, [other], [beta] = self.carried_elsewhere("elsewhere")
        asked = self.say(lane, "Elsewhere", "carry this on\n- beta (agent ID a1)")
        self.assertTrue(self.reply_of(asked, 60))
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 20), self.workers_kept(lane))
        self.end("beta", text="Beta finished after the quit.")
        self.rows_are(other, ["ECHO: a plain question", "Beta finished after the quit."], 40)
        self.assertNotIn("Beta finished after the quit.", self.rows(asked))
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("workers") == [], 10), self.entry(lane))
        self.assertTrue([n for n in again.notes if "tied 1 worker(s) back to the cards the record names" in n],
                        again.notes)

    def test_workers_carried_on_in_one_turn_after_a_restart_each_keep_their_own_card(self):
        # two workers for two cards carried on by the one message (a folded turn takes one card): each keeps its own
        again, lane, [one, two], [beta, gamma] = self.carried_elsewhere("together", two=True)
        asked = self.say(lane, "Together", "carry both on\n- beta (agent ID a1)\n- gamma (agent ID a2)")
        self.assertTrue(self.reply_of(asked, 60))
        self.assertTrue(until(lambda: sorted(self.workers_kept(lane)) == sorted([(one, "beta"), (two, "gamma")]), 20),
                        self.workers_kept(lane))
        self.end("beta", text="Beta is done.")
        self.end("gamma", text="Gamma is done.")
        self.rows_are(one, ["ECHO: a plain question", "Beta is done."], 40)
        self.rows_are(two, ["ECHO: a plain question", "Gamma is done."], 40)

    def test_a_recorded_card_the_board_no_longer_shows_falls_back_to_the_turn_it_is_carried_on_in(self):
        mine, lane, folder = self.started("binned")
        other = self.answered(lane, "Other")
        self.worker_for(lane, "beta", other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 10), self.workers_kept(lane))
        self.assertEqual(self.board.call("POST", "/bin?box=" + other, "", page=True)[0], 200)
        again = self.restarted(mine, FAKE_ACP_CARRY_ONLY_CARDS="1")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("working") == [], 30), self.entry(lane))
        asked = self.say(lane, "Fallback", "carry this on\n- beta (agent ID a1)")
        self.assertTrue(self.reply_of(asked, 60))
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(asked, "beta")], 20), self.workers_kept(lane))

    def test_an_ended_worker_carried_on_in_another_cards_turn_after_a_restart_keeps_its_recorded_card(self):
        # a worker that had ended with its result not posted when the operator ended is not carried on by the
        # message about it, but one the agent carries on all the same keeps its card, as a cut-off one does
        mine, lane, folder = self.started("ended-elsewhere")
        other = self.answered(lane, "Other")
        self.worker_for(lane, "beta", other)
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 10), self.workers_kept(lane))
        with mock.patch.object(lanes, "WORKER_SETTLE", 60):
            self.end("beta", text="Beta's result.", no_run=True)
            self.assertTrue(until(lambda: [w for w in (self.entry(lane) or {}).get("workers") or []
                                           if w.get("ended") and "ref" in w], 20), self.entry(lane))
            again = self.restarted(mine)
        told = cards.late_text(other, [("beta", "completed", "a1")], True)
        self.assertTrue(until(lambda: told in self.prompts_seen(), 40), self.prompts_seen()[-3:])
        self.rows_are(other, ["ECHO: a plain question", "ECHO: " + told.splitlines()[-1]], 40)
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("workers") == [], 20), self.entry(lane))
        asked = self.say(lane, "Elsewhere", "carry this on\n- beta (agent ID a1)")
        self.assertTrue(self.reply_of(asked, 60))
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(other, "beta")], 20), self.workers_kept(lane))
        self.end("beta", text="Beta finished after the restart.")
        self.rows_are(other, ["ECHO: a plain question", "ECHO: " + told.splitlines()[-1],
                              "Beta finished after the restart."], 40)
        self.assertNotIn("Beta finished after the restart.", self.rows(asked))
        self.assertTrue([n for n in again.notes if "tied 1 worker(s) back to the cards the record names" in n],
                        again.notes)

    def test_a_crashed_cards_worker_is_matched_to_its_first_call_after_the_crash(self):
        # the record names the crashed card's workers too: a run of one carried on after the crash hand-over, whose
        # steps still name the call that first started it, is found by that call (acp.Client.set_resumed_calls)
        once = self.root / ("crashed-%d" % Operator.count)
        calls = []
        real = acp.Client.set_resumed_calls

        def seen(client, found):
            calls.append(dict(found or {}))
            return real(client, found)
        with mock.patch.object(acp.Client, "set_resumed_calls", seen):
            mine, lane, _ = self.started("crashcalls", FAKE_ACP_CRASH="1", FAKE_ACP_CRASH_ONCE=str(once),
                                         FAKE_ACP_CRASH_SUBAGENT="1")
            card = self.board.new_card(lane, "Breaks once")
            self.board.say(card, "please crash here for card " + card)
            self.assertTrue(until(lambda: [p for p in self.prompts_seen() if p.startswith("Card %s: Breaks once" % card)
                                           and "because the agent's program stopped" in p], 60), self.prompts_seen()[-3:])
            self.assertTrue(until(lambda: {"asub1": "sub1"} in calls, 20), calls)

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
        # the other card's workers are told what stopped the agent, its program, not that Facilitator quit
        cause = "the agent's program stopped (exit 1: Error: the fake agent broke)"
        opening = cards._say(cards.CUT_OFF_OPEN_FOR, cause)
        self.assertTrue(until(lambda: [p for p in self.prompts_seen() if p.startswith(opening % other)
                                       and "- Check the docs (agent ID asub1)" in p], 30), self.prompts_seen()[-3:])
        self.assertFalse([p for p in self.prompts_seen() if p.startswith(opening % card)])
        self.assertFalse([p for p in self.prompts_seen() if "Facilitator quit" in p])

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

    # -- a worker that runs, moved to another card
    def state_of(self, card):
        return self.board.card(card)["state"]

    def test_a_running_worker_moved_to_another_card_turns_that_card_green_and_its_result_lands_there(self):
        mine, lane, _ = self.started("moves")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        self.assertTrue(until(lambda: self.state_of(old) == "working", 10), self.state_of(old))
        self.assertEqual(self.state_of(new), "yours")
        said = "please move worker beta to card " + new
        turn = self.say(lane, "Move", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        # the call was answered by the operator: it was on the old card
        self.assertEqual(self.logged("worker_move"), [{"status": 200, "answer": {
            "ok": True, "box": new, "worker": "a1", "also": False, "from": old}}])
        # green follows the work: the new card turns green, the old one is the person's turn
        self.assertTrue(until(lambda: self.state_of(new) == "working", 10), self.state_of(new))
        self.assertTrue(until(lambda: self.state_of(old) == "yours", 10), self.state_of(old))
        self.assertEqual(self.state_of(turn), "yours")
        # the record, which a restart reads, names the new card
        self.assertTrue(until(lambda: self.workers_kept(lane) == [(new, "beta")], 10), self.workers_kept(lane))
        # its result is posted on the new card and nowhere else, and then that card is the person's turn
        self.end("beta", text="Beta's result.")
        self.rows_are(new, ["ECHO: a plain question", "Beta's result."])
        self.assertTrue(until(lambda: self.state_of(new) == "yours", 15), self.state_of(new))
        self.assertEqual(self.rows(old), ["ECHO: please start a background worker called beta"])
        self.assertEqual(self.rows(turn), ["ECHO: " + said])
        self.assertTrue(until(lambda: self.workers_kept(lane) == [], 10))

    def test_a_worker_moved_with_also_keeps_both_cards_green_until_it_ends(self):
        mine, lane, _ = self.started("both")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        said = "please move worker beta to card %s also" % new
        turn = self.say(lane, "Move", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.assertEqual(self.logged("worker_move"), [{"status": 200, "answer": {
            "ok": True, "box": new, "worker": "a1", "also": True, "from": old}}])
        self.assertTrue(until(lambda: self.state_of(new) == "working", 10), self.state_of(new))
        time.sleep(2.5)         # past the settle second: the old card must not have gone yellow
        self.assertEqual((self.state_of(old), self.state_of(new)), ("working", "working"))
        # the result is the new card's: the old card is the person's turn once the work ends, with no post of it
        self.end("beta", text="Beta's result.")
        self.rows_are(new, ["ECHO: a plain question", "Beta's result."])
        self.assertTrue(until(lambda: (self.state_of(old), self.state_of(new)) == ("yours", "yours"), 15),
                        (self.state_of(old), self.state_of(new)))
        self.assertEqual(self.rows(old), ["ECHO: please start a background worker called beta"])

    def test_a_later_run_of_a_moved_worker_is_told_and_posted_on_its_new_card(self):
        mine, lane, _ = self.started("moved-later")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        said = "please move worker beta to card " + new
        self.assertEqual(self.reply_of(self.say(lane, "Move", said)), "ECHO: " + said)
        self.assertTrue(until(lambda: self.state_of(new) == "working", 10), self.state_of(new))
        self.end("beta", text="Beta's first result.")
        self.rows_are(new, ["ECHO: a plain question", "Beta's first result."])
        # the worker runs again and ends with no cycle of the agent's own: an idle notice, told once the agent is
        # quiet, names the card it was moved to, and the agent's answer is posted there
        self.end("beta", run="r9", cycle=False)
        told = cards.late_text(new, [("beta", "completed")])
        self.assertTrue(until(lambda: told in self.prompts_seen(), 30), self.prompts_seen()[-3:])
        self.rows_are(new, ["ECHO: a plain question", "Beta's first result.", "ECHO: " + told.splitlines()[-1]])
        self.assertNotIn(cards.late_text(old, [("beta", "completed")]), self.prompts_seen())
        self.assertEqual(self.rows(old), ["ECHO: please start a background worker called beta"])

    def test_a_moved_workers_blocked_steps_go_on_the_new_card(self):
        mine, lane, _ = self.started("moved-steps")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        said = "please move worker beta to card " + new
        self.assertEqual(self.reply_of(self.say(lane, "Move", said)), "ECHO: " + said)
        self.assertTrue(until(lambda: self.state_of(new) == "working", 10), self.state_of(new))
        self.end("beta", blocked="rm -rf build", text="Beta's result.")
        # the step goes under the new card's current reply, with no reply of its own
        self.assertTrue(until(lambda: self.shown(new) is not None, 30), self.rows(new))
        self.rows_are(new, ["ECHO: a plain question", "Beta's result."])
        head, alone, steps = self.shown(new)
        self.assertEqual((head, alone, [s[0] for s in steps]), ("1 step blocked, work carried on", False, ["rm -rf build"]))
        self.assertEqual(self.rows(old), ["ECHO: please start a background worker called beta"])
        self.assertIsNone(self.shown(old))

    def test_a_moved_workers_request_for_an_ok_is_asked_on_the_new_card(self):
        mine, lane, _ = self.started("moved-asks", FAKE_ACP_PERMISSION="both", FAKE_ACP_WORKER_ASKS="beta")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        said = "please move worker beta to card " + new
        turn = self.say(lane, "Move", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.state_of(new) == "working", 10), self.state_of(new))
        # a later turn lets the worker ask: its request is asked on the card it is for now, not on the old one
        self.board.say(turn, "please let the worker ask")
        self.assertTrue(until(lambda: self.board.waiting(new, "wt2"), 30),
                        (self.board.card(new).get("replySteps"), mine.notes[-5:]))
        self.assertEqual(self.board.card(new)["replySteps"]["steps"][-1]["command"], "Worker step")
        self.assertFalse(self.board.waiting(old, "wt2"))
        self.assertTrue(until(lambda: self.state_of(new) == "yours", 10), "the question is the person's turn")

    def test_what_is_not_a_worker_that_runs_now_is_refused_in_the_operators_words_and_nothing_moves(self):
        mine, lane, _ = self.started("refuses")
        self.polling(mine)
        old = self.worker(lane, "beta")
        new = self.answered(lane, "Other")
        gone = ("no worker of this project's agent runs under that ID: it may have ended, or belong to another agent "
                "or project. Name a running worker by its agent ID (for Codex, the subagent's path)")
        # an ID the operator does not know, and a worker that ended
        said = "please move worker nobody to card " + new
        self.assertEqual(self.reply_of(self.say(lane, "Unknown", said)), "ECHO: " + said)
        self.end("beta", text="Beta's result.")
        self.rows_are(old, ["ECHO: please start a background worker called beta", "Beta's result."])
        self.assertTrue(until(lambda: self.workers_kept(lane) == [], 10))
        said = "please move worker beta to card " + new
        self.assertEqual(self.reply_of(self.say(lane, "Ended", said)), "ECHO: " + said)
        self.assertEqual(self.logged("worker_move"), [{"status": 400, "answer": {"error": gone}}] * 2)
        self.assertEqual(self.state_of(new), "yours")
        self.assertEqual(self.rows(new), ["ECHO: a plain question"])


class OperatorTies(OperatorKit):
    """Several workers named and started in one message (the scripted agent's "start background workers"), the real
    operator polling the board as it does for this Mac: each worker is tied to the card named for it, in any order the
    starts come in; the cards are green and the turn's is not; each result is posted on its own card alone. The operator
    is as it is, and every call is taken (200). OperatorTiesAsOlder runs them all with the operator acting as one from
    before operator_link.WORKER_NAME_VERSION."""

    older = False       # whether the operator is acting as one older than WORKER_NAME_VERSION

    def kept(self, lane):
        """The workers the operator's record holds, (name, card) each, in the order of the names."""
        return sorted((name.split()[0], card) for card, name in self.workers_kept(lane))

    def green(self, card):
        return self.board.card(card).get("state") == "working"

    def statuses(self):
        return [one["status"] for one in self.logged("worker_card")]

    def refused_as_expected(self):
        """The board refused a call as an operator older than WORKER_NAME_VERSION makes it, and only then."""
        if self.older:
            self.assertIn(409, self.statuses())
        else:
            self.assertEqual(set(self.statuses()), {200})

    def several(self, project, order):
        """A turn that names three cards, for three workers, and starts them together, in the order given."""
        mine, lane, _ = self.started(project)
        self.polling(mine)
        made = {name: self.board.new_card(lane, name.title() + " card") for name in ("alpha", "beta", "gamma")}
        said = ("please start background workers: worker alpha for card %s, worker beta for card %s, worker gamma for "
                "card %s start order %s" % (made["alpha"], made["beta"], made["gamma"], order))
        turn = self.say(lane, "Turn card", said)
        self.assertEqual(self.reply_of(turn, 60), "ECHO: " + said)
        self.assertTrue(until(lambda: self.kept(lane) == sorted(made.items()), 20), (self.kept(lane), self.statuses()))
        self.assertTrue(until(lambda: all(self.green(card) for card in made.values()) and not self.green(turn), 10),
                        {card: self.green(card) for card in [turn, *made.values()]})
        self.refused_as_expected()
        for name in ("beta", "alpha", "gamma"):
            self.end(name, text=name.title() + "'s report.")
            self.rows_are(made[name], [name.title() + "'s report."])
        self.assertEqual(self.rows(turn), ["ECHO: " + said])

    def test_three_calls_then_three_starts_in_one_message_each_worker_is_on_its_own_card(self):
        self.several("batch-one", "alpha,gamma,beta")

    def test_the_same_with_the_starts_in_the_reverse_order(self):
        self.several("batch-two", "gamma,beta,alpha")

    def test_two_calls_then_two_starts_in_the_turn_that_hands_a_report_back(self):
        mine, lane, _ = self.started("handback")
        self.polling(mine)
        first = self.answered(lane, "Earlier card")
        made = {name: self.board.new_card(lane, name.title() + " card") for name in ("eta", "theta")}
        self.worker_for(lane, "epsilon", first)
        self.assertTrue(until(lambda: self.kept(lane) == [("epsilon", first)], 10), self.kept(lane))
        self.end("epsilon", handback=True, text="Epsilon's report.", start=["eta", "theta"],
                 **{"for": [made["eta"], made["theta"]]})
        self.assertTrue(until(lambda: self.kept(lane) == sorted(made.items()), 20), (self.kept(lane), self.statuses()))
        self.refused_as_expected()
        for name in ("theta", "eta"):
            self.end(name, text=name.title() + "'s report.")
            self.rows_are(made[name], [name.title() + "'s report."])
        self.assertEqual(self.rows(first), ["ECHO: a plain question", "Epsilon's report."])

    def test_a_call_no_subagent_followed_is_let_go_and_the_next_start_does_not_take_it(self):
        mine, lane, _ = self.started("unfollowed")
        self.polling(mine)
        made = {name: self.board.new_card(lane, name.title() + " card") for name in ("alpha", "ghost")}
        said = ("please start background workers: worker alpha for card %s, unfollowed ghost for card %s"
                % (made["alpha"], made["ghost"]))
        turn = self.say(lane, "Turn card", said)
        self.assertEqual(self.reply_of(turn, 60), "ECHO: " + said)
        self.assertTrue(until(lambda: self.kept(lane) == [("alpha", made["alpha"])], 20), self.kept(lane))
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.assertTrue(until(lambda: any("let go of a card the agent named for a subagent it did not start" in note
                                          for note in mine.notes), 10), mine.notes[-5:])
        self.refused_as_expected()
        # a worker that starts later with no call keeps its own turn's card, not the card of the call no one followed
        later = self.worker(lane, "gamma", "Later")
        self.assertTrue(until(lambda: ("gamma", later) in self.kept(lane), 10), self.kept(lane))
        self.end("gamma", text="Gamma's result.")
        self.rows_are(later, ["ECHO: please start a background worker called gamma", "Gamma's result."])
        self.assertEqual(self.rows(made["ghost"]), [])

    def test_two_calls_no_subagent_followed_are_both_let_go(self):
        mine, lane, _ = self.started("unfollowed-two")
        self.polling(mine)
        made = {name: self.board.new_card(lane, name.title() + " card") for name in ("alpha", "ghost", "ghost2")}
        said = ("please start background workers: worker alpha for card %s, unfollowed ghost for card %s, "
                "unfollowed ghost2 for card %s" % (made["alpha"], made["ghost"], made["ghost2"]))
        turn = self.say(lane, "Turn card", said)
        self.assertEqual(self.reply_of(turn, 60), "ECHO: " + said)
        self.assertTrue(until(lambda: self.kept(lane) == [("alpha", made["alpha"])], 20), self.kept(lane))
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.refused_as_expected()
        later = self.worker(lane, "gamma", "Later")
        self.assertTrue(until(lambda: ("gamma", later) in self.kept(lane), 10), self.kept(lane))
        self.end("gamma", text="Gamma's result.")
        self.rows_are(later, ["ECHO: please start a background worker called gamma", "Gamma's result."])
        self.assertEqual([self.rows(made[name]) for name in ("ghost", "ghost2")], [[], []])


class OperatorTiesAsOlder(OperatorTies):
    """The same, with the operator acting as one from before operator_link.WORKER_NAME_VERSION, as its takes were:
    each names no worker (cards.take_worker_card patched), and its poll says version 77. The scripted agent follows each
    refusal as its words say."""

    older = True

    def setUp(self):
        super().setUp()
        real = cards.take_worker_card

        def nameless(board, lane, agent, worker=None, **more):
            return real(board, lane, agent, None, **more)

        for patch in (mock.patch.object(cards, "take_worker_card", nameless),
                      mock.patch.object(agent_operator, "VERSION", "77")):
            patch.start()
            self.addCleanup(patch.stop)


if __name__ == "__main__":
    unittest.main()
