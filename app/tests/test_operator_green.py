"""The operator, not the agent, says which cards are green: each lane's operator tells the
board, whole, which of the lane's cards have work running (POST /live-work), at every change
and every 30 seconds, and the board makes exactly those cards' flags up. A turn the lane holds
the claim for is not on the list (the claim keeps its card green), and a card showing a request
for the person's OK comes off it, so it is the person's turn.

  routes     /live-work is sealed for this Mac's operator and let through the agent door by
             project=, and counts as the lane in touch
  board      the list raises each named card of the lane and lowers every other one, handing
             over a deferred turn; other lanes, unknown ids and binned cards are left alone; a
             lost message is mended by the next, a late or repeated one is stale; a listed card
             in Deferred comes to Doing and a claimed one stays; /working changes nothing on a
             lane with a list and works as before on any other; the agent's move of a listed
             green card is held and made when it leaves the list, and so are its park, dock,
             done and close when the agent moves its worker to another card, which is a list that
             swaps the two cards (the old one yellow with its waiting turn handed over, both green
             while the worker counts for both); a list lapses LANE_QUIET after
             the last one; a restart keeps the saved flags until the first list; a server's list
             comes through its door, for its own lane
  acp        the tags of the tool calls still open, which say which card a command that runs on
             after its turn is for
  card list  what each Orchestrator puts on its lane's list (live_cards), with a scripted board
  sender     what Lanes tells the board and when (a join at once, a drop after the settle
             second, every lane each round, seq up and run kept, an older board, resend, flush,
             close), with a scripted board
  operator   end to end, the real operator and the scripted agent (fixtures/fake_acp_agent.py,
             FAKE_ACP_WORKERS) on a scratch board with its lock on, the cards sampled every
             0.1 second: a quick answer, a worker on the same card, a worker tied to another
             card, the person's words on a card while its worker runs, a worker's request for an OK, an
             agent that still calls /working, a restart of the board with a worker running
  codex      a subagent thread tied to a card, and a command still running after its turn,
             keep their card green until the told result is posted

    python3 -B -m unittest tests/test_operator_green.py -v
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
import test_lane_green as L  # noqa: E402
from scratch_board import WindowBoard, until, untimed  # noqa: E402
from test_operator_codex import codex_entry  # noqa: E402

S = L.S
FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
NAME = "opus-irm-19-1"
RUN = "9f2c4e1a7b3d5f60"
OPERATOR = {**L.CURL, "x-facilitator-nonce": "ab" * 16}
AGENT_ONLY = {"error": "only the lane's agent asks this"}
MINUTE = 60.0


def forget_lists():
    """The lists of cards with work running the board holds, which a board from before them has none of."""
    getattr(S, "_live_work", {}).clear()


def tearDownModule():
    shutil.rmtree(L.LOGS, ignore_errors=True)


async def ask(app, method, path, query="", body=b"", headers=None, remote=None, server=None):
    """One request through app: (status, answer). remote is what the agent door puts on a request of a server's lane;
    server is the address it arrives on, when not the board's own port."""
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        await asyncio.Event().wait()

    async def send(message):
        sent.append(message)

    scope = L.scope_of(method, path, query, headers, server=operator_link.SERVER_MARK if remote else server)
    if remote:
        scope["facilitator.remote"] = remote
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Routes(unittest.TestCase):
    def test_sealed_for_this_macs_operator_and_let_through_the_door_by_project(self):
        self.assertIn(("POST", "/live-work"), operator_link.SEALED_ROUTES)
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/live-work")], "project")
        self.assertEqual(S.LANE_ROUTES["/live-work"], "project")
        [found] = [r for r in S.ROUTES if getattr(r, "path", None) == "/live-work"]
        self.assertEqual(found.methods, {"POST"})
        self.assertIn("/live-work", operator_link.KNOWN_ROUTES)

    def test_the_operator_is_of_a_later_version(self):
        self.assertEqual(agent_operator.VERSION, "105")


class BoardSide(unittest.TestCase):
    """The board's own application with the lane's clock in the test's hands, three lanes: facilitator (m1, m2, m5),
    demo, a project of the paired server lab (m3), and side, a project of this Mac (m4)."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-green-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "operator green", "items": [
            {"id": "m1", "bucket": "meta", "title": "Working card", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Another card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Demo card", "project": "demo"},
            {"id": "m4", "bucket": "meta", "title": "Side card", "project": "side"},
            {"id": "m5", "bucket": "meta", "title": "Binned card", "project": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json", TYPING_HOLD=0.0)
        self.paths.start()
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now
        S._lane_heard.clear()
        forget_lists()
        self.pushed = []
        self.push = mock.patch.object(S, "_push_turn", lambda bid: self.pushed.append(bid))
        self.push.start()
        self.restart()
        self.seqs = {}

    def restart(self):
        """The board as it is when it starts: its state read from the disk, nothing in its memory."""
        forget_lists()
        S._lane_heard.clear()
        S._lane_start = self.now
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"},
                                {"id": "side", "name": "side", "dir": "/home/you/side"}]
        for lane in ("demo", "side"):
            S._register_lane(lane)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(lane, empty)
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._state["push_subs"] = [{"endpoint": "https://push.example/1"}]
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.clock.stop()
        self.push.stop()
        self.paths.stop()
        S._lane_start = self.start
        S._lane_heard.clear()
        forget_lists()
        if S._remote is not None:
            S._remote.stop()
            S._remote = None
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b"", headers=None, remote=None):
        return self.run_(ask(self.app, method, path, query, body, headers or L.CURL, remote))

    def page(self, method, path, query="", body=b""):
        return self.run_(ask(self.app, method, path, query, body,
                             L.PAGE_READ if method == "GET" else L.PAGE_WRITE))

    def live(self, cards_, project="facilitator", seq=None, run=RUN, headers=None, remote=None, body=None):
        """The operator's list for a lane, the next seq unless seq says one."""
        self.seqs[project] = self.seqs.get(project, 0) + 1 if seq is None else seq
        sent = body if body is not None else json.dumps({"run": run, "seq": self.seqs[project], "cards": cards_}).encode()
        return self.agent("POST", "/live-work", "project=" + project, sent, headers or OPERATOR, remote)

    def later(self, seconds):
        self.now += seconds

    def card(self, bid):
        status, board = self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in board["boxes"] if b["id"] == bid)

    def phone_card(self, bid):
        status, board = self.run_(ask(self.app, "GET", "/m/state", "", headers=L.PAGE_READ, server=("127.0.0.1", S.BRIDGE_PORT)))
        self.assertEqual(status, 200)
        return next(b for b in board["boxes"] if b["id"] == bid)

    def colour(self, bid="m1"):
        b = self.card(bid)
        return b["state"], b["bg"]

    def flag(self, bid):
        return S._box(bid).get("flag", False)

    def old_flag(self, bid):
        """The agent's own call, from before the list, on a lane with none."""
        self.assertEqual(self.agent("POST", "/working", f"box={bid}&v=1"), (200, {"ok": True}))

    def reply(self, bid, words=b"Halfway there"):
        self.assertEqual(self.agent("POST", "/reply", f"box={bid}", words)[0], 200)

    def pushes(self):
        until_ = time.monotonic() + 1.0
        while time.monotonic() < until_:
            time.sleep(0.05)
        return list(self.pushed)

    # -- who may send it
    def test_a_page_is_refused(self):
        self.assertEqual(self.run_(ask(self.app, "POST", "/live-work", "project=facilitator",
                                       json.dumps({"run": RUN, "seq": 1, "cards": []}).encode(), L.PAGE_WRITE)),
                         (403, AGENT_ONLY))

    def test_an_agent_without_the_operators_mark_is_refused_while_the_board_asks_for_its_key(self):
        # the key is held by the caller (a copy of the board's lock): it is an agent, and not the operator
        with mock.patch.object(S, "_board_lock", True), mock.patch.object(S, "_keyed", lambda scope: True):
            status, said = self.live([], headers=L.CURL)
            self.assertEqual(status, 403, said)
            self.assertIn("only Facilitator's operator", said["error"])
            self.assertEqual(self.flag("m1"), False)
            self.assertEqual(self.live([])[0], 200)

    def test_the_call_counts_as_the_lane_in_touch(self):
        self.assertEqual(self.live(["m1"])[0], 200)
        self.assertIn("facilitator", S._lane_heard)

    def test_a_call_that_names_no_project_a_project_not_on_the_board_or_a_body_of_another_shape_is_refused(self):
        words = json.dumps({"run": RUN, "seq": 1, "cards": []}).encode()
        self.assertEqual(self.agent("POST", "/live-work", "", words, OPERATOR),
                         (400, {"error": "name your project with project=YOURLANE"}))
        self.assertEqual(self.live([], project="nowhere"),
                         (400, {"error": "there is no project nowhere on this board"}))
        for body in (b"", b"not json", b"[]", b'{"run": "9f2c4e1a7b3d5f60", "seq": 1}',
                     json.dumps({"run": "short", "seq": 1, "cards": []}).encode(),
                     json.dumps({"run": "G" * 16, "seq": 1, "cards": []}).encode(),
                     json.dumps({"run": "a" * 65, "seq": 1, "cards": []}).encode(),
                     json.dumps({"run": RUN, "seq": 0, "cards": []}).encode(),
                     json.dumps({"run": RUN, "seq": "2", "cards": []}).encode(),
                     json.dumps({"run": RUN, "seq": True, "cards": []}).encode(),
                     json.dumps({"run": RUN, "seq": 1, "cards": "m1"}).encode(),
                     json.dumps({"run": RUN, "seq": 1, "cards": [1]}).encode(),
                     json.dumps({"run": RUN, "seq": 1, "cards": [""]}).encode()):
            status, said = self.live(None, body=body)
            self.assertEqual(status, 400, (body, said))
        status, said = self.live(None, body=json.dumps({"run": RUN, "seq": 1, "cards": ["m%d" % n for n in
                                                                                       range(501)]}).encode())
        self.assertEqual((status, said), (400, {"error": "cards names at most 500 cards"}))
        # 500 are taken (the ones on the board are answered)
        status, said = self.live(None, body=json.dumps({"run": RUN, "seq": 1, "cards": ["m%d" % n for n in
                                                                                       range(500)]}).encode())
        self.assertEqual(status, 200, said)
        self.assertEqual(said["cards"], ["m1", "m2", "m5"])

    # -- the list raises and lowers
    def test_a_list_raises_each_named_card_of_the_lane_and_lowers_every_other_card_of_it(self):
        self.old_flag("m1")
        self.reply("m1")
        self.old_flag("m4")
        self.assertEqual(S._box("m1")["state"], "deferred")
        self.assertFalse(S._box("m1").get("turn_ts"), "the turn was handed over under the flag")
        self.assertEqual(self.page("POST", "/bin", "box=m5")[0], 200)
        # m2 is named, with a card of another lane, one that is not on the board and one in the Bin
        status, said = self.live(["m5", "m404", "m3", "m2", "m4"])
        self.assertEqual((status, said), (200, {"ok": True, "cards": ["m2"], "replies": {"m2": ""}}))
        self.assertEqual(self.colour("m2"), ("working", True))
        # m1's flag came down: its deferred turn is the person's now, and the push is queued
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["ball"]), ("yours", False, "you"))
        self.assertGreater(b["turnTs"], 0)
        self.assertEqual(self.pushes(), ["m1"])
        # the other lanes' cards are untouched: m3 is not raised, m4 keeps the flag its own agent raised
        self.assertFalse(self.flag("m3"))
        self.assertTrue(self.flag("m4"))
        self.assertEqual(self.colour("m4"), ("working", True))
        # a later list that names nothing lowers the card that was raised
        self.assertEqual(self.live([]), (200, {"ok": True, "cards": [], "replies": {}}))
        self.assertEqual(self.colour("m2"), ("new", False))

    def test_the_answer_names_the_last_reply_of_each_card_it_took(self):
        self.reply("m1", b"First")
        self.reply("m2", b"Second")
        first, second = S._box("m1")["reply_id"], S._box("m2")["reply_id"]
        self.assertTrue(first and second and first != second)
        # m3 is of another lane, m404 is not on the board: neither is named
        status, said = self.live(["m1", "m2", "m3", "m404"])
        self.assertEqual((status, said), (200, {"ok": True, "cards": ["m1", "m2"],
                                                "replies": {"m1": first, "m2": second}}))
        # a card that was answered again names its newer reply
        self.reply("m1", b"Third")
        status, said = self.live(["m1"])
        self.assertEqual(said["replies"], {"m1": S._box("m1")["reply_id"]})
        self.assertNotEqual(said["replies"]["m1"], first)
        # a stale list says nothing of replies
        self.assertEqual(self.live(["m1"], seq=1), (200, {"ok": True, "stale": True}))

    def test_the_list_is_saved_only_when_it_changes_something(self):
        self.assertEqual(self.live(["m1"])[0], 200)
        rev = json.loads(S.STATE_PATH.read_text())["rev"]
        self.assertEqual(self.live(["m1"]), (200, {"ok": True, "cards": ["m1"], "replies": {"m1": ""}}))
        self.assertEqual(json.loads(S.STATE_PATH.read_text())["rev"], rev, "a list that changed nothing saved the board")
        self.assertEqual(self.live([])[0], 200)
        self.assertGreater(json.loads(S.STATE_PATH.read_text())["rev"], rev)

    def test_one_lost_message_is_mended_by_the_next(self):
        self.assertEqual(self.live(["m1", "m2"], seq=1),
                         (200, {"ok": True, "cards": ["m1", "m2"], "replies": {"m1": "", "m2": ""}}))
        self.assertEqual((self.flag("m1"), self.flag("m2")), (True, True))
        # the message that took m2 off was lost: the next one, which names m1 only, does
        self.assertEqual(self.live(["m1"], seq=3), (200, {"ok": True, "cards": ["m1"], "replies": {"m1": ""}}))
        self.assertEqual((self.flag("m1"), self.flag("m2")), (True, False))

    def test_a_lower_or_repeated_seq_of_the_same_run_is_stale_and_a_new_run_is_taken(self):
        self.assertEqual(self.live(["m1"], seq=5)[0], 200)
        for seq in (4, 5, 1):
            self.assertEqual(self.live(["m2"], seq=seq), (200, {"ok": True, "stale": True}), seq)
            self.assertEqual((self.flag("m1"), self.flag("m2")), (True, False), "a stale list changed a card")
        self.assertEqual(self.live(["m2"], seq=6), (200, {"ok": True, "cards": ["m2"], "replies": {"m2": ""}}))
        # another run starts its own count
        self.assertEqual(self.live(["m1"], seq=1, run="1" * 16),
                         (200, {"ok": True, "cards": ["m1"], "replies": {"m1": ""}}))
        self.assertEqual((self.flag("m1"), self.flag("m2")), (True, False))

    def test_a_listed_card_in_deferred_comes_to_doing_and_a_claimed_one_stays_where_it_is(self):
        self.assertEqual(self.page("POST", "/park", "box=m2&v=1")[0], 200)
        self.assertTrue(self.card("m2")["parked"])
        self.live(["m2"])
        b = self.card("m2")
        self.assertEqual((b["parked"], b["state"], b["bg"]), (False, "working", True))
        # a card under the lane's claim, which the person then put in Deferred, stays there when the list names it
        self.assertEqual(self.page("POST", "/send", "box=m1", b"A message for the agent")[0], 200)
        status, got = self.agent("GET", "/wait", "project=facilitator&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, "m1"))
        self.assertEqual(self.page("POST", "/park", "box=m1&v=1")[0], 200)
        self.assertTrue(self.card("m1")["parked"])
        self.live(["m1", "m2"])
        self.assertTrue(self.card("m1")["parked"], "a card the claim already kept green left its section")

    # -- /working
    def test_working_on_a_lane_with_a_list_changes_nothing_and_says_so(self):
        self.live(["m1"])
        said = {"ok": True, "ignored": True, "why": S.WORKING_IGNORED}
        self.assertEqual(self.agent("POST", "/working", "box=m2&v=1"), (200, said))
        self.assertFalse(self.flag("m2"))
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=0"), (200, said))
        self.assertTrue(self.flag("m1"), "an agent's v=0 lowered a card the list keeps green")
        self.assertIn("no longer needed", S.WORKING_IGNORED)

    def test_working_on_a_lane_with_no_list_works_as_it_did(self):
        self.live(["m1"])           # the facilitator lane has a list; side has none
        self.assertEqual(self.agent("POST", "/working", "box=m4&v=1"), (200, {"ok": True}))
        self.assertEqual(self.colour("m4"), ("working", True))
        self.assertEqual(self.agent("POST", "/working", "box=m4&v=0"), (200, {"ok": True}))
        self.assertEqual(self.colour("m4")[1], False)

    def test_an_agent_that_raised_a_flag_and_never_lowered_it_leaves_the_card_yellow_after_its_reply(self):
        self.live([])
        self.agent("POST", "/working", "box=m1&v=1")        # no work runs for m1: nothing happens
        self.reply("m1", b"All done")
        self.assertEqual(self.colour("m1"), ("yours", False))

    # -- moves
    def test_the_agents_park_of_a_listed_green_card_is_held_and_made_when_it_leaves_the_list(self):
        self.live(["m1"])
        status, said = self.agent("POST", "/park", "box=m1&v=1")
        self.assertEqual(status, 200, said)
        self.assertEqual(said["pending"], "deferred")
        self.assertIn("while its work runs", said["note"])
        self.assertIn("when that work ends", said["note"])
        self.assertFalse(self.card("m1")["parked"], "the card moved while its work ran")
        self.live([])
        self.assertTrue(self.card("m1")["parked"], "the held move was not made when the card left the list")
        self.assertNotIn("move_after", S._box("m1"))

    def test_a_worker_moved_to_another_card_is_a_list_that_swaps_the_cards_and_leaves_the_old_one_the_persons_turn(self):
        # the agent moves its worker from m1 to m2: the operator's next list names m2 and not m1. The board follows
        # the list alone: m2 is green, m1 is yellow with the reply that waited under its green handed over
        self.live(["m1"])
        self.reply("m1", b"On it, a worker runs")
        self.assertEqual(self.colour("m1"), ("working", True))
        self.assertFalse(S._box("m1").get("turn_ts"), "the turn was handed over under the work")
        self.assertEqual(self.live(["m2"]), (200, {"ok": True, "cards": ["m2"], "replies": {"m2": ""}}))
        self.assertEqual(self.colour("m2"), ("working", True))
        old = self.card("m1")
        self.assertEqual((old["state"], old["bg"], old["ball"]), ("yours", False, "you"))
        self.assertGreater(old["turnTs"], 0)
        self.assertEqual(self.pushes(), ["m1"])
        # with also, both stay green until the worker ends, and then both are the person's turn
        self.live(["m1", "m2"])
        self.assertEqual((self.colour("m1"), self.colour("m2")), (("working", True), ("working", True)))
        self.reply("m2", b"Still on it")
        self.live([])
        self.assertEqual((self.card("m1")["state"], self.card("m2")["state"]), ("yours", "yours"))

    def test_the_agents_held_moves_of_the_card_a_worker_leaves_are_made_when_it_leaves_the_list(self):
        for route, flag in (("/park", "parked"), ("/dock", "docked"), ("/done", "done")):
            with self.subTest(route=route):
                self.live(["m1"])
                status, said = self.agent("POST", route, "box=m1&v=1")
                self.assertEqual(status, 200, said)
                self.assertIn("pending", said)
                self.assertFalse(S._box("m1").get(flag), "the card moved while its work ran")
                # the worker is moved to m2 with also: m1 stays listed, so its move waits on
                self.live(["m1", "m2"])
                self.assertFalse(S._box("m1").get(flag))
                # and when it is moved to m2 alone, m1 leaves the list and the held move is made
                self.live(["m2"])
                self.assertTrue(S._box("m1").get(flag), "the held move was not made when the card left the list")
                self.assertNotIn("move_after", S._box("m1"))
                self.assertEqual(self.colour("m2"), ("working", True))
                self.assertEqual(self.agent("POST", "/doing", "box=m1")[0], 200)
                self.assertFalse(S._box("m1").get(flag))
        # and a close, which takes the card out of its list altogether
        self.live(["m1"])
        status, said = self.agent("POST", "/close", "box=m1")
        self.assertEqual((status, said["pending"]), (200, "done"))
        self.assertIsNotNone(S._box("m1"), "the card was closed while its work ran")
        self.live(["m2"])
        self.assertIsNone(S._box("m1"), "the held close was not made when the card left the list")
        self.assertEqual(self.colour("m2"), ("working", True))

    def test_the_agents_park_of_a_green_card_on_a_lane_with_no_list_is_still_refused(self):
        self.old_flag("m4")
        status, said = self.agent("POST", "/park", "box=m4&v=1")
        self.assertEqual((status, said["error"], said["green"]), (409, S.GREEN_FLAG_STAYS, True))

    # -- the list's life
    def test_a_list_lapses_at_lane_quiet_after_the_last_one_and_not_before(self):
        self.live(["m1"])
        self.reply("m1")
        self.assertEqual(S._box("m1")["state"], "deferred")
        self.later(9 * MINUTE + 59)
        self.assertEqual(self.colour(), ("working", True), "green went before ten minutes")
        self.later(1)
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["ball"]), ("yours", False, "you"), "ten minutes did not end the green")
        self.assertFalse(self.flag("m1"))
        self.assertNotIn("facilitator", S._live_work, "the lapsed list was kept")
        # the lane is unlisted again: the agent's own call works, and a later list raises the cards again
        self.assertEqual(self.agent("POST", "/working", "box=m2&v=1"), (200, {"ok": True}))
        self.assertTrue(self.flag("m2"))
        self.assertEqual(self.live(["m1"], seq=1, run="2" * 16)[0], 200)
        self.assertEqual(self.colour("m1"), ("working", True))
        self.assertFalse(self.flag("m2"), "the list left the old flag up")

    def test_each_list_renews_the_ten_minutes(self):
        self.live(["m1"])
        for _ in range(5):
            self.later(9 * MINUTE)
            self.live(["m1"])
            self.assertEqual(self.colour(), ("working", True))
        self.later(9 * MINUTE + 59)
        self.assertEqual(self.colour(), ("working", True))

    def test_after_a_restart_the_saved_flags_hold_until_the_first_list_which_lowers_a_stale_one(self):
        self.live(["m1", "m2"])
        self.reply("m1")
        self.assertEqual(S._box("m1")["state"], "deferred")
        turn = S._box("m1").get("turn_ts")
        self.pushed.clear()
        self.restart()
        self.assertEqual(S._live_work, {})
        # the flags were saved, and the lane counts as heard from the start
        self.assertEqual((self.flag("m1"), self.flag("m2")), (True, True))
        self.assertEqual(self.colour("m1"), ("working", True))
        self.later(300)
        self.assertEqual(self.colour("m1"), ("working", True))
        # the first list: m2's work ended while the board was away, m1's runs on with no hand-over between
        self.assertEqual(self.live(["m1"], seq=1)[0], 200)
        self.assertEqual(self.colour("m1"), ("working", True))
        self.assertEqual(S._box("m1")["state"], "deferred")
        self.assertEqual(S._box("m1").get("turn_ts"), turn)
        self.assertFalse(self.flag("m2"))
        self.assertEqual(self.pushes(), [])

    # -- a server's lane
    def test_a_server_lanes_list_through_the_door_applies_to_that_lane_only(self):
        door = {"lane": "demo", "server": "lab", "operator": True}
        status, said = self.live(["m3", "m1"], project="demo", headers=L.CURL, remote=door)
        self.assertEqual((status, said), (200, {"ok": True, "cards": ["m3"], "replies": {"m3": ""}}))
        self.assertEqual(self.colour("m3"), ("working", True))
        self.assertFalse(self.flag("m1"))
        # the door's key is for its own lane
        status, said = self.live([], project="facilitator", headers=L.CURL, remote=door)
        self.assertEqual((status, said), (403, {"error": "this key is for another project"}))
        # the lane's list lowers the lane's cards, and no other lane's
        self.old_flag("m4")
        self.live([], project="demo", headers=L.CURL, remote=door)
        self.assertFalse(self.flag("m3"))
        self.assertTrue(self.flag("m4"))

    def test_a_list_that_names_a_card_waiting_holds_its_clock_for_any_operator_and_through_the_door(self):
        """waiting: the lane's cards green only for workers a dropped network stopped; the board keeps them
        green and holds their time (greenStop), on this Mac's operator and on a server's alike."""
        def told(project, cards_, waiting, **how):
            self.seqs[project] = self.seqs.get(project, 0) + 1
            body = json.dumps({"run": RUN, "seq": self.seqs[project], "cards": cards_, "waiting": waiting}).encode()
            return self.agent("POST", "/live-work", "project=" + project, body, how.get("headers") or OPERATOR, how.get("remote"))
        self.assertEqual(self.live(["m1"])[0], 200)
        self.later(120)
        self.assertEqual(self.card("m1")["greenStop"], 0)
        self.assertEqual(told("facilitator", ["m1"], ["m1"])[0], 200)
        held = self.card("m1")
        self.assertEqual((held["bg"], held["state"]), (True, "working"), "a waiting card is still green")
        self.assertGreater(held["greenStop"], 0)
        self.assertEqual(self.phone_card("m1")["greenStop"], held["greenStop"])
        # the next list that does not name it waiting takes the hold away
        self.assertEqual(self.live(["m1"])[0], 200)
        self.assertEqual(self.card("m1")["greenStop"], 0)
        # a server's operator, through the door, for its own lane
        door = {"lane": "demo", "server": "lab", "operator": True}
        self.assertEqual(told("demo", ["m3"], ["m3"], headers=L.CURL, remote=door)[0], 200)
        self.assertGreater(self.card("m3")["greenStop"], 0)
        # a card the list does not name is not held by naming it waiting, and a list of another shape is a 400
        self.assertEqual(told("demo", ["m3"], ["m1"], headers=L.CURL, remote=door)[0], 200)
        self.assertEqual(self.card("m3")["greenStop"], 0)
        self.assertEqual(told("demo", ["m3"], "m3", headers=L.CURL, remote=door)[0], 400)

    # -- paused: cards whose workers were stopped for a handoff, off the list and still the agent's
    def told(self, cards_, paused=None, project="facilitator", headers=None, remote=None, **more):
        """The operator's next list for a lane with the cards paused for a handoff beside it."""
        self.seqs[project] = self.seqs.get(project, 0) + 1
        body = {"run": RUN, "seq": self.seqs[project], "cards": cards_, **more}
        if paused is not None:
            body["paused"] = paused
        return self.agent("POST", "/live-work", "project=" + project, json.dumps(body).encode(), headers or OPERATOR,
                          remote)

    def deferred_under_work(self, bid="m1"):
        """A reply landed under the green of the card's work: deferred, the turn not handed over; with a sound
        waiting for the person's turn."""
        self.live([bid])
        self.reply(bid, b"A subagent is on it")
        with S._lock:
            S._box(bid)["sound_due"] = "attention"
        self.assertEqual(S._box(bid)["state"], "deferred")
        self.assertFalse(S._box(bid).get("turn_ts"))
        self.pushed.clear()

    def test_a_card_moving_from_the_list_to_paused_keeps_its_flag_and_state_with_no_handover_push_or_sound(self):
        self.deferred_under_work()
        self.assertEqual(self.card("m1")["greenPaused"], 0)
        shown = self.card("m1")
        status, said = self.told([], ["m1"])
        # the card is held as a listed one, though the operator does not tell the board it has work running
        self.assertEqual((status, said), (200, {"ok": True, "cards": [], "replies": {}}))
        box = S._box("m1")
        self.assertTrue(box["flag"])
        self.assertEqual((box["state"], box.get("turn_ts")), ("deferred", None))
        self.assertNotIn("rang", box)
        self.assertEqual(box["sound_due"], "attention")
        self.assertEqual(self.pushes(), [])
        kept = self.card("m1")
        self.assertEqual((kept["state"], kept["bg"], kept["ball"]), (shown["state"], True, shown["ball"]))
        self.assertGreater(kept["greenPaused"], 0)
        self.assertEqual(kept["greenStop"], kept["greenPaused"])
        # the lane's sweep does not hand it over, and each list that names it again renews the lane's ten minutes
        for _ in range(3):
            self.later(9 * MINUTE)
            self.assertEqual(self.told([], ["m1"])[0], 200)
            self.assertEqual(self.colour("m1"), ("working", True))
        self.assertEqual(self.pushes(), [])
        self.assertFalse(S._box("m1").get("turn_ts"))

    def test_a_paused_card_that_leaves_the_list_altogether_is_the_persons_turn_with_the_push_and_the_sound(self):
        self.deferred_under_work()
        self.told([], ["m1"])
        self.later(60)
        # the new conversation did not take the work up: the next list leaves the card off both sets
        self.assertEqual(self.told([]), (200, {"ok": True, "cards": [], "replies": {}}))
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["ball"], b["greenPaused"], b["greenStop"]), ("yours", False, "you", 0, 0))
        self.assertGreater(b["turnTs"], 0)
        self.assertEqual(self.pushes(), ["m1"])
        self.assertEqual(S._box("m1")["rang"]["level"], "attention")
        self.assertNotIn("green_paused", S._box("m1"))

    def test_the_card_is_the_persons_turn_when_the_list_that_holds_it_lapses(self):
        self.deferred_under_work()
        self.told([], ["m1"])
        self.later(9 * MINUTE + 59)
        self.assertEqual(self.colour("m1"), ("working", True))
        self.later(1)
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["greenPaused"]), ("yours", False, 0))
        self.assertEqual(self.pushes(), ["m1"])

    def test_the_clock_of_a_paused_card_stands_still_and_counts_on_when_the_work_carries_on(self):
        self.live(["m1"])
        self.later(10 * MINUTE)
        self.live(["m1"])
        self.later(4 * MINUTE)
        counting = self.card("m1")
        self.assertEqual(counting["greenStop"], 0)
        self.told([], ["m1"])
        held = self.card("m1")
        self.assertGreater(held["greenStop"], 0)
        self.assertEqual((held["greenPaused"], held["greenTs"]), (held["greenStop"], counting["greenTs"]))
        for _ in range(4):
            self.later(9 * MINUTE)      # the operator tells the list again at every round: the lane stays in touch
            self.told([], ["m1"])
        again = self.card("m1")
        self.assertEqual((again["greenStop"], again["greenPaused"], again["greenTs"]),
                         (held["greenStop"], held["greenPaused"], held["greenTs"]), "the clock moved while paused")
        for reading in (again, self.phone_card("m1")):
            self.assertEqual((reading["greenStop"], reading["greenPaused"]), (held["greenStop"], held["greenPaused"]))
        # a worker of the new conversation on it: listed again, the clock counts on from the time it had
        self.assertEqual(self.told(["m1"], [])[0], 200)
        live = self.card("m1")
        self.assertEqual((live["greenStop"], live["greenPaused"]), (0, 0))
        self.assertAlmostEqual(live["greenTs"], held["greenTs"], delta=5)     # the minutes in all stay in the total
        self.assertEqual(self.card("m1")["state"], "working")

    def test_a_card_named_in_both_cards_and_paused_counts_as_a_card_and_is_not_paused(self):
        status, said = self.told(["m1"], ["m1", "m2"])
        self.assertEqual((status, said), (200, {"ok": True, "cards": ["m1"], "replies": {"m1": ""}}))
        self.assertEqual(S._live_work["facilitator"]["paused"], {"m2"})
        self.assertEqual((self.card("m1")["greenPaused"], self.card("m1")["greenStop"]), (0, 0))
        self.assertGreater(self.card("m2")["greenPaused"], 0)
        self.assertEqual(self.colour("m2"), ("working", True), "a paused card that was not green is raised")
        self.assertTrue(self.flag("m2"))

    def test_paused_ids_that_are_not_cards_of_the_lane_or_are_binned_are_left_alone(self):
        self.assertEqual(self.page("POST", "/bin", "box=m5")[0], 200)
        status, said = self.told([], ["m404", "m3", "m4", "m5"])
        self.assertEqual((status, said), (200, {"ok": True, "cards": [], "replies": {}}))
        for bid in ("m3", "m4"):
            self.assertFalse(self.flag(bid), bid)
        self.assertIsNone(S._box("m5"))

    def test_a_list_with_no_paused_field_behaves_as_it_did_and_a_paused_field_of_another_shape_is_refused(self):
        self.assertEqual(self.told(["m1"])[0], 200)
        self.assertEqual(S._live_work["facilitator"]["paused"], set())
        self.assertEqual((self.card("m1")["greenPaused"], self.card("m2")["greenPaused"]), (0, 0))
        for bad in ("m1", [1], [""], ["x" * (S.LIVE_ID_MAX + 1)], ["m1"] * (S.LIVE_WORK_MAX + 1), {"m1": 1}, None):
            with self.subTest(paused=str(bad)[:30]):
                self.seqs["facilitator"] += 1
                body = json.dumps({"run": RUN, "seq": self.seqs["facilitator"], "cards": [], "paused": bad}).encode()
                status, said = self.agent("POST", "/live-work", "project=facilitator", body, OPERATOR)
                self.assertEqual(status, 400, said)
                self.assertIn("paused", said["error"])
        self.assertTrue(self.flag("m1"), "a refused list changed a card")
        # through a server's door the field is taken for its own lane
        door = {"lane": "demo", "server": "lab", "operator": True}
        self.assertEqual(self.told([], ["m3"], project="demo", headers=L.CURL, remote=door)[0], 200)
        self.assertGreater(self.card("m3")["greenPaused"], 0)

    def test_the_persons_message_on_a_paused_card_keeps_it_paused_and_a_claim_on_it_paints_it_green_for_the_time(self):
        self.deferred_under_work()
        self.told([], ["m1"])
        self.assertEqual(self.page("POST", "/send", "box=m1", b"A message for the agent")[0], 200)
        self.assertEqual(self.colour("m1"), ("working", True))
        self.assertGreater(self.card("m1")["greenPaused"], 0, "the message from the page ended the pause")
        # the agent takes the message: the claim paints the card, and the pause is not drawn while it holds
        status, got = self.agent("GET", "/wait", "project=facilitator&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, "m1"))
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        self.assertEqual(self.card("m1")["greenPaused"], 0)
        self.assertEqual(self.card("m1")["greenStop"], 0)
        self.assertEqual(self.colour("m1"), ("working", True))
        # its reply lands under the flag, deferred and paused again, and nothing is handed over
        self.later(60)
        self.reply("m1", b"Noted")
        b = self.card("m1")
        self.assertEqual((S._box("m1")["state"], b["bg"]), ("deferred", True))
        self.assertGreater(b["greenPaused"], 0)
        self.assertFalse(S._box("m1").get("turn_ts"))
        self.assertEqual(self.pushes(), [])

    def test_a_board_restart_keeps_a_saved_pause_until_the_operators_first_list(self):
        self.deferred_under_work()
        self.later(5 * MINUTE)
        self.told([], ["m1"])
        saved = self.card("m1")["greenPaused"]
        self.assertGreater(saved, 0)
        self.restart()
        self.assertEqual(S._live_work, {})
        self.later(120)
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["greenPaused"]), ("working", True, saved))
        self.assertEqual(self.pushes(), [])
        # the first list: it names the card paused again, or it does not and the card is the person's turn
        self.seqs["facilitator"] = 0
        self.assertEqual(self.told([], ["m1"])[0], 200)
        self.assertEqual((self.card("m1")["greenPaused"], self.card("m1")["state"]), (saved, "working"))
        self.restart()
        self.seqs["facilitator"] = 0
        self.assertEqual(self.told([])[0], 200)
        b = self.card("m1")
        self.assertEqual((b["state"], b["bg"], b["greenPaused"]), ("yours", False, 0))
        self.assertEqual(self.pushes(), ["m1"])

    def test_the_agents_bin_of_a_paused_card_is_refused_and_the_persons_bin_clears_the_stamps(self):
        self.deferred_under_work()
        self.told([], ["m1"])
        status, said = self.agent("POST", "/bin", "box=m1")
        self.assertEqual((status, said["error"], said["green"]), (409, S.GREEN_BIN_STAYS, True))
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        entry = next(e for e in json.loads(S.STATE_PATH.read_text())["bin"] if e["card"]["id"] == "m1")
        for key in ("green_paused", "green_held", "green_ts"):
            self.assertNotIn(key, entry["card"])
        self.assertEqual(self.pushes(), [])

    def test_the_agents_held_move_of_a_paused_card_waits_while_it_is_paused_and_is_made_when_it_leaves(self):
        self.live(["m1"])
        status, said = self.agent("POST", "/park", "box=m1&v=1")
        self.assertEqual(status, 200, said)
        self.assertIn("pending", said)
        self.told([], ["m1"])
        self.assertFalse(S._box("m1").get("parked"), "the card moved while its work was only paused")
        self.told([])
        self.assertTrue(S._box("m1").get("parked"), "the held move was not made when the pause ended")

    def test_a_paused_card_stays_in_the_section_the_person_put_it_in_and_keeps_its_place_among_the_green_ones(self):
        self.deferred_under_work()
        self.assertEqual(self.page("POST", "/dock", "box=m1&v=1")[0], 200)
        self.told([], ["m1"])
        b = self.card("m1")
        self.assertEqual((b["docked"], b["state"], b["greenPaused"] > 0), (True, "working", True))
        self.assertEqual(self.page("POST", "/dock", "box=m1&v=0")[0], 200)
        self.assertEqual(self.card("m1")["state"], "working")

    def test_a_server_lanes_agent_moves_a_worker_through_the_door_and_the_board_asks_that_servers_operator(self):
        door = {"lane": "demo", "server": "lab", "operator": True}
        asked = []
        stub = SimpleNamespace(move_worker=lambda *fields: asked.append(fields) or (200, {"from": "m3"}))
        query = "project=demo&box=m3&agent=opus-irm-15-1&worker=%2Froot%2Fbeta&also=1"
        with mock.patch.object(S, "_remote", stub):
            status, said = self.agent("POST", "/worker-card/move", query, b"", L.CURL, door)
            self.assertEqual((status, said), (200, {"ok": True, "box": "m3", "worker": "/root/beta", "also": True,
                                                    "from": "m3"}))
            self.assertEqual(asked, [("lab", "demo", "opus-irm-15-1", "/root/beta", "m3", True)])
            # a card of another project is refused in words, as the call that ties a subagent refuses it, and is not
            # put to the operator (the door's own check of the key's lane is the gate's: test_remote_gate.py)
            status, said = self.agent("POST", "/worker-card/move", query.replace("box=m3", "box=m1"), b"", L.CURL, door)
            self.assertEqual(status, 403, said)
            self.assertIn("belongs to project facilitator, not demo", said["error"])
            self.assertEqual(len(asked), 1)
        # the colour of a card is the operator's alone to say: the call changed no card
        self.assertFalse(self.flag("m3"))

    def test_a_call_on_the_boards_own_port_naming_a_server_project_is_refused(self):
        status, said = self.live(["m3"], project="demo")
        self.assertEqual(status, 403, said)
        self.assertIn("operator is on its server", said["error"])
        self.assertFalse(self.flag("m3"))
        self.assertNotIn("demo", S._live_work)

    def test_a_lane_that_is_not_listed_keeps_its_other_lanes_list_apart(self):
        self.live(["m1"])
        self.assertIn("facilitator", S._live_work)
        self.assertNotIn("side", S._live_work)
        self.assertEqual(self.live(["m4"], project="side")[0], 200)
        self.assertEqual(S._live_work["facilitator"]["seq"], 1)
        self.assertEqual(S._live_work["side"]["seq"], 1)


class OpenCalls(unittest.TestCase):
    def client(self):
        one = acp.Client.__new__(acp.Client)
        one._lock = threading.RLock()
        one._open = {"call_a": True, "call_b": True, "call_c": True}
        one._tags = {"call_a": "tag-a", "call_c": "tag-c"}
        one._aliases, one._parents = {}, {}
        one._subagents = {"call_c": {"background": True}}
        one.subagent_call = None
        return one

    def test_the_tags_of_the_calls_still_open_leave_out_a_workers_steps_on_request(self):
        one = self.client()
        self.assertEqual(one.open_call_tags(), ["tag-a", None, "tag-c"])
        self.assertEqual(one.open_call_tags(workers=False), ["tag-a", None])
        self.assertEqual(one.open_calls(), 3)


# ---- what each Orchestrator puts on its lane's list

class FakeBoard:
    """A lane's board: the calls it was asked, answered status and said, or raising."""

    def __init__(self, status=200, said=None, raises=None):
        self.calls, self.status, self.said, self.raises = [], status, said, raises

    def call(self, method, route, query=None, body=None, timeout=30):
        sent = json.loads(body) if route == "/live-work" and body else None
        self.calls.append((method, route, dict(query or {}), sent, timeout))
        if self.raises is not None:
            raise self.raises
        if route == "/live-work" and self.said is None:
            return self.status, ({"ok": True, "cards": sent["cards"], "replies": {card: "" for card in sent["cards"]}}
                                 if self.status == 200 else {"error": "no"})
        return self.status, ({"ok": True, "box": None} if self.said is None else self.said)

    def abort(self):
        pass

    def lists(self):
        return [one[3] for one in self.calls if one[1] == "/live-work"]


class CardList(unittest.TestCase):
    """live_cards of one Orchestrator, with a scripted board."""

    def orchestrator(self, board=None):
        record = SimpleNamespace(get=lambda lane: {}, update=lambda lane, **fields: None,
                                 start_turn=lambda lane, card: None, end_turn=lambda lane, card: None,
                                 start_no_card_turn=lambda lane: None, end_no_card_turn=lambda lane: None)
        owner = SimpleNamespace(base="http://127.0.0.1:1", key_file="/nonexistent", seal_file=None, door=None, notes=[],
                                record=record)
        owner.note = owner.notes.append
        mine = lanes.Orchestrator(owner, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        mine.api = board or FakeBoard()
        self.addCleanup(mine.stopping.set)
        return mine

    @staticmethod
    def worker(mine, key, tag, **more):
        mine._workers[key] = {"name": "beta", "tag": tag, "id": "a-" + key, "call": key, "path": None, "kind": "task",
                              **more}

    def test_a_worker_is_listed_by_its_named_card_once_its_binding_is_done_and_by_no_card_before(self):
        mine = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        binding = lanes._Binding()
        mine._bindings["toolu_1"] = binding
        self.worker(mine, "toolu_1", hand)
        # the board has not said which card the agent named for it: it counts for no card, not the turn's
        self.assertEqual(mine.live_cards(), set())
        binding.card = "m9"
        binding.done.set()
        self.assertEqual(mine.live_cards(), {"m9"})
        # one the board named no card for is the card of its turn
        other = lanes._Binding()
        other.done.set()
        mine._bindings["toolu_2"] = other
        self.worker(mine, "toolu_2", lanes._Hand({"box": "m2"}, 2, "text"))
        self.assertEqual(mine.live_cards(), {"m9", "m2"})
        # one with no binding at all (a board that does not know the ask) too, and a paused one stays
        self.worker(mine, "toolu_3", lanes._Hand({"box": "m3"}, 3, "text"), paused=True)
        self.assertEqual(mine.live_cards(), {"m9", "m2", "m3"})
        # one whose turn names no card (a cycle not ended yet) is on none
        self.worker(mine, "toolu_4", acp.Cycle())
        self.assertEqual(mine.live_cards(), {"m9", "m2", "m3"})
        del mine._workers["toolu_1"]
        self.assertEqual(mine.live_cards(), {"m2", "m3"})

    def test_a_pending_or_posting_result_is_listed_and_a_settled_one_is_not(self):
        mine = self.orchestrator()
        pending, posting, posted = (lanes._Result("m1"), lanes._Result("m2"), lanes._Result("m3"))
        posting.state, posted.state = "posting", "posted"
        mine._results.extend([pending, posting, posted, lanes._Result(None)])
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        # a result whose card is the turn's until the board says which card was named is not listed yet
        later = lanes._Result("m4")
        later.later = ("toolu_9", "a9")
        mine._results.append(later)
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        mine._settle([pending, posting], "posted")
        self.assertEqual(mine.live_cards(), set())

    def test_a_woken_result_stays_listed_until_the_message_that_tells_of_it_has_its_own_result(self):
        mine = self.orchestrator()
        result = lanes._Result("m1", "r1", "toolu_1", "beta", "completed")
        mine._results.append(result)
        due = mine._settle([result], "woken", telling=True)
        self.assertEqual(due, [result])
        self.assertEqual((result.told, mine._telling), ("m1", {"m1": 1}))
        self.assertEqual(mine.live_cards(), {"m1"}, "the card dropped between the end and the message")
        seen = []

        def prompt(hand, text):
            seen.append((mine.live_cards(), dict(mine._telling), [r.state for r in mine._results]))
            raise acp.AcpError("the program ended")
        mine._prompt = prompt
        mine._fail = lambda *args, **kw: None
        self.assertFalse(mine._tell_late("m1", [("beta", "completed")], ref="r1"))
        # as the message was sent its own _Result held the card, and nothing was counted for it
        self.assertEqual(seen, [({"m1"}, {}, ["pending"])])
        self.assertEqual(mine.live_cards(), set())

    def test_a_result_with_no_card_known_is_told_in_a_message_with_no_card_and_nothing_is_posted(self):
        mine = self.orchestrator()
        mine._last_card = "m9"      # the card the agent was handed last: never the card of a result of no card
        mine.client = SimpleNamespace(turns_open=lambda: 0, cycle_open=lambda: False, own_idle_seconds=lambda: 1000)
        result = lanes._Result(None, "r1", "toolu_1", "beta", "completed")
        result.ref_ready.set()
        mine._results.append(result)
        seen, posted = [], []

        def prompt(hand, text):
            seen.append((hand.card, hand.mine, hand.recorded, hand.result, text))
            raise acp.AcpError("the program ended")
        mine._prompt = prompt
        mine._fail = lambda *args, **kw: None
        mine._post_result = lambda *args: posted.append(args)
        mine._tell_late = lambda *args, **kw: posted.append(("told", args)) or True
        with mock.patch.object(lanes, "WORKER_SETTLE", 0):
            mine._settle_ends()
        text = cards.unplaced_text([("beta", "completed")])
        self.assertEqual(seen, [(None, None, False, None, text)])
        self.assertEqual(posted, [])
        self.assertEqual((result.state, result.told), ("woken", None))
        self.assertEqual(mine._telling, {})
        self.assertEqual(mine.live_cards(), set())
        self.assertIn("beta (finished)", text)
        self.assertIn("does not know which card it was for", text)
        self.assertIn("Nothing you write in answer to this message is posted.", text)

    def result_of(self, mine, card, ref="r1", **fields):
        result = lanes._Result(card, "run-" + card, "toolu_" + card, "beta", "completed")
        result.ref = ref
        result.ref_ready.set()
        for name, value in fields.items():
            setattr(result, name, value)
        mine._results.append(result)
        return result

    def test_a_pending_result_whose_card_had_another_reply_after_its_worker_ended_leaves_the_list(self):
        mine = self.orchestrator()
        moved, same, other = (self.result_of(mine, "m1"), self.result_of(mine, "m2"), self.result_of(mine, "m3"))
        self.assertEqual(mine.live_cards(), {"m1", "m2", "m3"})
        # m1's last reply is no longer the one read when its worker ended; m2's is; m3 is not named
        mine.replies_seen({"m1": "r7", "m2": "r1"})
        self.assertEqual((moved.state, same.state, other.state), ("answered", "pending", "pending"))
        self.assertEqual(mine.live_cards(), {"m2", "m3"})
        self.assertEqual([r.card for r in mine._results], ["m2", "m3"])
        self.assertTrue(any("a card had another reply after its worker ended, so nothing more is told or posted for "
                            "it (lane demo)" in n for n in mine.owner.notes), mine.owner.notes)
        # an older board names no replies: nothing changes
        mine.replies_seen(None)
        mine.replies_seen("not a dict")
        self.assertEqual((same.state, other.state), ("pending", "pending"))
        # the agent is told of the two left, never of the one let go
        told = []
        mine.client = SimpleNamespace(turns_open=lambda: 0, cycle_open=lambda: False, own_idle_seconds=lambda: 1000)
        mine._tell_late = lambda card, works, ref=None, restarted=None: told.append(card) or True
        with mock.patch.object(lanes, "WORKER_SETTLE", 0):
            mine._settle_ends()
        self.assertEqual(sorted(told), ["m2", "m3"])

    def test_a_reply_the_operator_posted_itself_keeps_a_result_pending_and_one_being_told_is_left_alone(self):
        mine = self.orchestrator()
        own, told, unread, later, whole = (self.result_of(mine, "m1"), self.result_of(mine, "m2", state="woken"),
                                           self.result_of(mine, "m3", ref=None), self.result_of(mine, "m4"),
                                           self.result_of(mine, "m5", key=None))
        later.later = ("toolu_m4", "a4")
        mine._own_posts[("m1", "r1")] = "r2"        # another worker's result the operator posted after r1
        mine.replies_seen({"m1": "r2", "m2": "r9", "m3": "r9", "m4": "r9", "m5": "r9"})
        self.assertEqual((own.state, told.state, unread.state, later.state, whole.state),
                         ("pending", "woken", "pending", "pending", "pending"))
        # a reply after the operator's own one is not the operator's
        mine.replies_seen({"m1": "r3"})
        self.assertEqual(own.state, "answered")

    def test_a_card_told_of_in_a_message_that_cannot_be_made_leaves_the_list_and_the_count(self):
        mine = self.orchestrator()
        mine._telling["m1"] = 2
        mine._ref_of = lambda card: None
        self.assertTrue(mine._tell_late("m1", [("beta", "completed")]))
        self.assertEqual(mine._telling, {"m1": 1})
        mine.stopping.set()
        self.assertFalse(mine._tell_late("m1", [("beta", "completed")], ref="r1"))
        self.assertEqual(mine._telling, {})

    def test_late_work_a_command_after_its_turn_and_an_unclaimed_message_turn_are_listed(self):
        mine = self.orchestrator()
        mine.agent = "codex"
        mine.table = {"codex": {"late_work": "wake"}}
        mine._last_card = "m8"
        mine._late_work.extend([("m1", "npm test", "completed"), (None, "npm lint", "completed")])
        self.assertEqual(mine.live_cards(), {"m1", "m8"})
        mine._late_work.clear()
        # a command still running after the turn that started it ended, and the same one while the turn is open
        ended = lanes._Hand({"box": "m2"}, 1, "text")
        ended.finished = True
        open_turn = lanes._Hand({"box": "m3"}, 2, "text")
        open_turn.turns = [SimpleNamespace(done=threading.Event())]
        mine.client = SimpleNamespace(open_call_tags=lambda workers=True: [ended, open_turn, None, "cycle"])
        self.assertEqual(mine.live_cards(), {"m2"})
        # an agent that starts its own turns is never asked about commands
        mine.table = {"codex": {}}
        self.assertEqual(mine.live_cards(), set())
        # a message turn that holds no claim, and one that tells and records nothing, and one the lane holds
        told = lanes._Hand({"box": "m4"}, None, "text")
        filed = lanes._Hand({"box": "m5"}, None, "text")
        filed.recorded = False
        claimed = lanes._Hand({"box": "m6"}, 3, "text")
        with mine._handed_lock:
            mine._open_hands.update({told, filed, claimed})
        self.assertEqual(mine.live_cards(), {"m4"})
        told.finished = True
        self.assertEqual(mine.live_cards(), set())

    def test_the_card_a_request_for_an_ok_is_asked_on_is_not_listed_and_a_claimed_turns_card_is_not(self):
        mine = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        with mine._handed_lock:
            mine._open_hands.add(hand)
        self.assertEqual(mine.live_cards(), set(), "a turn under the claim was put on the list")
        mine._results.extend([lanes._Result("m1"), lanes._Result("m2")])
        self.assertEqual(mine.live_cards(), {"m1", "m2"})
        mine._asking = lanes._Asking(SimpleNamespace(), "m1", hand)
        self.assertEqual(mine.live_cards(), {"m2"})
        mine._asking = None
        self.assertEqual(mine.live_cards(), {"m1", "m2"})

    # -- live_split: the same moment as three sets, the list, the cards that only wait for the internet, and the
    # cards with work really running (a server's count)
    def test_live_split_lists_a_dropped_worker_as_waiting_and_not_running(self):
        mine = self.orchestrator()
        mine._dropped.append({"card": "m1", "name": "beta", "id": "a1", "call": "toolu_1"})
        self.assertEqual(mine.live_split(), ({"m1"}, {"m1"}, set()))
        self.assertEqual(mine.live_cards(), {"m1"}, "live_cards is the first of the three, as it was")
        # a worker of the same card that runs: the card is listed, running and not waiting
        binding = lanes._Binding()
        binding.done.set()
        mine._bindings["toolu_2"] = binding
        self.worker(mine, "toolu_2", lanes._Hand({"box": "m1"}, 1, "text"))
        self.assertEqual(mine.live_split(), ({"m1"}, set(), {"m1"}))
        del mine._workers["toolu_2"]
        # a result still posting for the same card: listed, not waiting, not running
        mine._results.append(lanes._Result("m1"))
        self.assertEqual(mine.live_split(), ({"m1"}, set(), set()))
        mine._results.clear()
        # the message that tells the agent of the cut-off workers (a turn with no claim): the agent works on it
        told = lanes._Hand({"box": "m1"}, None, "text")
        told.turns = [SimpleNamespace(done=threading.Event())]
        with mine._handed_lock:
            mine._open_hands.add(told)
        self.assertEqual(mine.live_split(), ({"m1"}, set(), {"m1"}))

    def test_live_split_counts_work_running_and_leaves_out_what_only_waits_to_reach_the_board(self):
        mine = self.orchestrator()
        # a result waiting to post, and a turn that ended while its reply waits: listed, none of it running
        mine._results.append(lanes._Result("m1"))
        ended = lanes._Hand({"box": "m2"}, None, "text")
        ended.turns = [SimpleNamespace(done=threading.Event())]
        ended.turns[0].done.set()
        with mine._handed_lock:
            mine._open_hands.add(ended)
        self.assertEqual(mine.live_split(), ({"m1", "m2"}, set(), set()))
        # the turn the lane holds the claim for, while it runs: running, never on the list
        claimed = lanes._Hand({"box": "m3"}, 3, "text")
        claimed.turns = [SimpleNamespace(done=threading.Event())]
        with mine._handed_lock:
            mine._open_hands.add(claimed)
        self.assertEqual(mine.live_split(), ({"m1", "m2"}, set(), {"m3"}))
        claimed.finished = True
        # a worker paused, a card being told of an end, and the headless ticket of an open turn
        binding = lanes._Binding()
        binding.done.set()
        mine._bindings["toolu_3"] = binding
        self.worker(mine, "toolu_3", lanes._Hand({"box": "m4"}, 4, "text"), paused=True)
        mine._telling["m5"] = 1
        mine.client = SimpleNamespace(open_tags=lambda: [SimpleNamespace(ticket="h7")],
                                      open_call_tags=lambda workers=True: [])
        live, waiting, running = mine.live_split()
        self.assertEqual((live, waiting, running), ({"m1", "m2", "m4", "m5", "h7"}, set(), {"m4", "m5", "h7"}))

    def test_live_split_leaves_the_card_a_request_for_an_ok_is_asked_on_out_of_all_three(self):
        mine = self.orchestrator()
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        hand.turns = [SimpleNamespace(done=threading.Event())]
        with mine._handed_lock:
            mine._open_hands.add(hand)
        mine._dropped.append({"card": "m1", "name": "beta", "id": "a1", "call": "toolu_1"})
        mine._dropped.append({"card": "m2", "name": "beta", "id": "a2", "call": "toolu_2"})
        # m1's claim turn is no source of the list: the board's own check, that a claim paints its card, decides
        self.assertEqual(mine.live_split(), ({"m1", "m2"}, {"m1", "m2"}, {"m1"}))
        mine._asking = lanes._Asking(SimpleNamespace(), "m1", hand)
        self.assertEqual(mine.live_split(), ({"m2"}, {"m2"}, set()))
        mine.stopping.set()
        self.assertEqual(mine.live_split(), (set(), set(), set()))

    def test_an_agent_that_is_ending_has_nothing_on_the_list(self):
        mine = self.orchestrator()
        mine._results.append(lanes._Result("m1"))
        mine.stopping.set()
        self.assertEqual(mine.live_cards(), set())

    def test_each_event_wakes_the_sender_of_a_lane_and_an_owner_without_one_is_left_alone(self):
        mine = self.orchestrator()
        mine._worker_started("toolu_1", {"name": "beta", "tag": None, "id": "a1", "call": "toolu_1", "path": None})
        woken = []
        mine.owner.live_changed = woken.append
        mine._worker_started("toolu_2", {"name": "beta", "tag": None, "id": "a2", "call": "toolu_2", "path": None})
        mine._settle([], "posted")
        self.assertEqual(woken, ["demo"])
        result = lanes._Result("m1", "r1", "toolu_2", "beta", "completed")
        mine._results.append(result)
        mine._settle([result], "posted")
        mine._worker_ended("toolu_2", {"id": "a2", "task": "a2", "run": "r1", "name": "beta", "tag": None}, "stopped")
        mine.end()
        self.assertGreaterEqual(len(woken), 4)
        self.assertEqual(set(woken), {"demo"})


# ---- what Lanes tells the board

class Sender(unittest.TestCase):
    """Lanes with stand-in agents that say which cards have work, and a scripted board for each lane."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-green-sender-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.boards = {}
        self.cards = {}
        self.waits = {}
        self.running = {}
        self.clock = [1000.0]       # the seconds a server's count runs on, turned by hand
        patch = mock.patch.object(lanes, "board_of", lambda owner, lane: self.boards.setdefault(lane, FakeBoard()))
        patch.start()
        self.addCleanup(patch.stop)

    def make(self, *names, door=None, **patches):
        for key, value in patches.items():
            patch = mock.patch.object(lanes, key, value)
            patch.start()
            self.addCleanup(patch.stop)
        notes = []
        mine = lanes.Lanes(self.root, "http://127.0.0.1:1", self.root / "key", note=notes.append, door=door)
        mine.notes = notes
        mine._green_clock = lambda: self.clock[0]
        self.addCleanup(mine.close_all)
        for lane in names:
            self.cards[lane] = set()
            mine._running[lane] = SimpleNamespace(
                lane=lane, stopping=threading.Event(), live_cards=lambda lane=lane: set(self.cards[lane]),
                live_bindings=lambda ends: None, end=lambda state=None: None)
        return mine

    def lists(self, lane):
        return self.boards.setdefault(lane, FakeBoard()).lists()

    def test_the_constants_are_the_specs(self):
        self.assertEqual((lanes.LIVE_EVERY, lanes.LIVE_SETTLE, lanes.LIVE_FLUSH, cards.LIVE_TIMEOUT), (30, 1.0, 5.0, 10))

    def test_a_join_goes_at_once_as_a_body_of_run_seq_and_cards(self):
        mine = self.make("demo")
        self.cards["demo"] = {"m2", "m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        [sent] = self.lists("demo")
        self.assertEqual((sent["cards"], sent["seq"]), (["m1", "m2"], 1))
        self.assertRegex(sent["run"], r"^[0-9a-f]{16}$")
        call = self.boards["demo"].calls[0]
        self.assertEqual((call[0], call[1], call[2], call[4]), ("POST", "/live-work", {"project": "demo"},
                                                                  cards.LIVE_TIMEOUT))
        # a change that adds a card is told at once too, with the next seq and the same run
        self.cards["demo"].add("m3")
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 2, 3))
        self.assertEqual(self.lists("demo")[1]["cards"], ["m1", "m2", "m3"])
        self.assertEqual((self.lists("demo")[1]["seq"], self.lists("demo")[1]["run"]), (2, sent["run"]))

    def waiting_of(self, lane, mine, cards_=(), waiting=()):
        """Make the lane's stand-in agent say which cards are listed and which only wait for the internet."""
        self.cards[lane], self.waits[lane] = set(cards_), set(waiting)
        mine._running[lane].live_split = lambda lane=lane: (set(self.cards[lane]), set(self.waits[lane]), set())

    def test_a_waiting_set_goes_as_waiting_in_the_body_and_a_change_in_it_alone_sends_a_list_at_once(self):
        mine = self.make("demo")
        self.waits = {}
        self.waiting_of("demo", mine, {"m1", "m2"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertNotIn("waiting", self.lists("demo")[0], "nothing waits: the body says nothing of it")
        # the worker of m1 dies of a network drop: the card stays listed, and the list goes at once for the change alone
        self.waiting_of("demo", mine, {"m1", "m2"}, {"m1"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 2, 3))
        self.assertEqual((self.lists("demo")[1]["cards"], self.lists("demo")[1]["waiting"]), (["m1", "m2"], ["m1"]))
        # the same list again changes nothing, and the connection back takes the word away
        mine.live_changed("demo")
        time.sleep(0.4)
        self.assertEqual(len(self.lists("demo")), 2, "an unchanged waiting set was told again")
        self.waiting_of("demo", mine, {"m1", "m2"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 3, 3))
        self.assertNotIn("waiting", self.lists("demo")[2])

    def test_a_waiting_card_that_left_the_list_is_not_told_as_waiting(self):
        mine = self.make("demo", LIVE_SETTLE=0.5)
        self.waits = {}
        self.waiting_of("demo", mine, {"m1"}, {"m1"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.waiting_of("demo", mine, set(), set())
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 2, 3))
        for sent in self.lists("demo")[1:]:
            self.assertNotIn("waiting", sent, "a card held on the list for the settle second was told waiting")

    def test_a_stand_in_agent_with_only_live_cards_sends_no_waiting(self):
        mine = self.make("demo")
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertNotIn("waiting", self.lists("demo")[0])

    def test_the_boards_answer_with_each_cards_last_reply_goes_to_the_lanes_agent(self):
        self.boards["demo"] = FakeBoard(said={"ok": True, "cards": ["m1"], "replies": {"m1": "r4"}})
        mine = self.make("demo")
        seen = []
        mine._running["demo"].replies_seen = seen.append
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: seen, 3))
        self.assertEqual(seen, [{"m1": "r4"}])
        # a board that does not know the route says nothing of replies, and an agent that has no use for them is fine
        self.boards["side"] = FakeBoard(404, {"error": "not found"})
        mine = self.make("side")
        mine._running["side"].replies_seen = seen.append
        self.cards["side"] = {"m1"}
        mine.live_changed("side")
        self.assertTrue(until(lambda: self.lists("side"), 3))
        time.sleep(0.3)
        self.assertEqual(seen, [{"m1": "r4"}])

    def test_a_card_that_drops_out_goes_after_the_settle_second_and_not_if_it_comes_back(self):
        mine = self.make("demo", LIVE_SETTLE=0.8)
        self.cards["demo"] = {"m1", "m2"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.cards["demo"] = {"m1"}
        started = time.monotonic()
        mine.live_changed("demo")
        time.sleep(0.4)
        self.assertEqual(len(self.lists("demo")), 1, "a card that dropped out was told gone at once")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 2, 3))
        self.assertGreaterEqual(time.monotonic() - started, 0.7)
        self.assertEqual(self.lists("demo")[1]["cards"], ["m1"])
        # one that comes back within the second is never told gone
        self.cards["demo"] = set()
        mine.live_changed("demo")
        time.sleep(0.3)
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        time.sleep(1.4)
        self.assertEqual([one["cards"] for one in self.lists("demo")], [["m1", "m2"], ["m1"]])

    def test_every_lane_goes_again_each_round_with_a_seq_that_rises_and_a_run_that_stays(self):
        mine = self.make("demo", "side", LIVE_EVERY=0.4)
        mine._live_all = False
        self.cards["demo"], self.cards["side"] = {"m1"}, set()
        mine.live_changed("demo")
        mine.live_changed("side")
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 3 and len(self.lists("side")) >= 3, 6))
        for lane in ("demo", "side"):
            sent = self.lists(lane)
            self.assertEqual([one["seq"] for one in sent[:3]], [1, 2, 3], lane)
            self.assertEqual(len({one["run"] for one in sent}), 1, lane)
            self.assertEqual({tuple(one["cards"]) for one in sent}, {("m1",)} if lane == "demo" else {()})
        self.assertEqual(self.lists("demo")[0]["run"], self.lists("side")[0]["run"], "a run for each lane")

    def test_a_round_tells_the_lanes_of_the_record_and_one_told_before_that_no_agent_runs_now(self):
        mine = self.make("demo", LIVE_EVERY=0.4)
        mine.record.entries.append({"lane": "idle", "state": "off"})
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("idle"), 6))
        self.assertEqual(self.lists("idle")[0]["cards"], [])
        del mine._running["demo"]
        mine.live_changed("demo")
        self.assertTrue(until(lambda: [] in [one["cards"] for one in self.lists("demo")[1:]], 4),
                        "a lane whose agent is gone was not told it has nothing running")

    def test_a_board_that_does_not_know_the_route_gets_one_line_in_the_log_and_the_rounds_only(self):
        self.boards["demo"] = FakeBoard(404, {"error": "not found"})
        mine = self.make("demo", LIVE_EVERY=0.6)
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertTrue(until(lambda: any("does not know the list" in n for n in mine.notes), 3), mine.notes)
        # a change goes with no call of its own: only the round, which comes after LIVE_EVERY
        before = len(self.lists("demo"))
        self.cards["demo"] = {"m1", "m2"}
        mine.live_changed("demo")
        time.sleep(0.25)
        self.assertEqual(len(self.lists("demo")), before)
        self.assertTrue(until(lambda: len(self.lists("demo")) > before, 4))
        self.assertTrue(until(lambda: len(self.lists("demo")) >= before + 2, 4))
        self.assertEqual(len([n for n in mine.notes if "does not know the list" in n]), 1, mine.notes)
        # a board that knows it after all (a restart brought the new one) is told again at once
        self.boards["demo"].status, self.boards["demo"].said = 200, None
        mine.live_resend()
        self.assertTrue(until(lambda: self.boards["demo"].lists()[-1]["cards"] == ["m1", "m2"], 4))
        count = len(self.lists("demo"))
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) > count, 4), "a change was no longer told at once")

    def test_a_board_that_cannot_be_reached_is_tried_again_and_one_with_no_such_project_is_left_alone(self):
        self.boards["demo"] = FakeBoard(raises=cards.BoardError("the board did not answer /live-work"))
        mine = self.make("demo", "side")
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 2, 6))
        self.assertEqual(len([n for n in mine.notes if "could not tell the board" in n]), 1, mine.notes)
        self.boards["demo"].raises = None
        self.assertTrue(until(lambda: self.lists("demo")[-1]["cards"] == ["m1"] and self.boards["demo"].raises is None
                              and len(self.lists("demo")) >= 3, 10))
        # a board that has no such project, 400, is told no more until the lane runs again
        self.boards["side"] = FakeBoard(400, {"error": "there is no project side on this board"})
        mine.live_changed("side")
        self.assertTrue(until(lambda: any("has no project for lane side" in n for n in mine.notes), 3), mine.notes)
        count = len(self.lists("side"))
        mine.live_changed("side")
        time.sleep(0.4)
        self.assertGreater(len(self.lists("side")), count, "a lane that runs again was left out")

    def test_resend_tells_every_lane_at_once(self):
        mine = self.make("demo", "side")
        self.cards["demo"], self.cards["side"] = {"m1"}, {"m4"}
        mine.live_changed("demo")
        mine.live_changed("side")
        self.assertTrue(until(lambda: self.lists("demo") and self.lists("side"), 3))
        time.sleep(0.3)
        counts = (len(self.lists("demo")), len(self.lists("side")))
        mine.live_resend()
        self.assertTrue(until(lambda: len(self.lists("demo")) > counts[0] and len(self.lists("side")) > counts[1], 3))

    def test_flush_returns_at_once_with_nothing_pending_and_waits_for_a_pending_binding_and_its_join_otherwise(self):
        mine = self.make("demo")
        started = time.monotonic()
        mine.live_flush("demo")
        mine.live_flush("nowhere")
        self.assertLess(time.monotonic() - started, 0.3, "a flush with nothing pending waited")
        # a card on the list the board has not been told: the flush returns once it was
        self.cards["demo"] = {"m1"}
        mine.live_flush("demo")
        self.assertEqual([one["cards"] for one in self.lists("demo")], [["m1"]])
        started = time.monotonic()
        mine.live_flush("demo")
        self.assertLess(time.monotonic() - started, 0.3, "a flush with the card already told waited")
        # a binding the board has not answered: it waits for that, then for the join
        gate = threading.Event()
        mine._running["demo"].live_bindings = lambda ends: gate.wait(max(0, ends - time.monotonic()))
        self.cards["demo"] = {"m1", "m2"}
        done = []
        thread = threading.Thread(target=lambda: (mine.live_flush("demo"), done.append(time.monotonic())), daemon=True)
        thread.start()
        time.sleep(0.4)
        self.assertEqual(done, [], "the flush did not wait for the binding")
        self.assertEqual(len(self.lists("demo")), 1)
        gate.set()
        thread.join(5)
        self.assertEqual(len(done), 1)
        self.assertEqual(self.lists("demo")[-1]["cards"], ["m1", "m2"], "the flush returned before the join was told")

    def test_flush_gives_up_after_its_timeout_when_the_board_cannot_be_reached(self):
        self.boards["demo"] = FakeBoard(raises=cards.BoardError("no"))
        mine = self.make("demo")
        self.cards["demo"] = {"m1"}
        started = time.monotonic()
        mine.live_flush("demo", timeout=0.6)
        self.assertGreaterEqual(time.monotonic() - started, 0.5)
        self.assertLess(time.monotonic() - started, 3)

    def test_flush_waits_for_nothing_on_a_board_that_does_not_know_the_route(self):
        self.boards["demo"] = FakeBoard(404, {"error": "not found"})
        mine = self.make("demo")
        self.cards["demo"] = {"m1"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: mine._live_old, 3))
        started = time.monotonic()
        mine.live_flush("demo")
        self.assertLess(time.monotonic() - started, 0.3)

    def test_closing_tells_every_lane_an_empty_list(self):
        mine = self.make("demo", "side")
        self.cards["demo"], self.cards["side"] = {"m1"}, {"m4"}
        mine.live_changed("demo")
        mine.live_changed("side")
        self.assertTrue(until(lambda: self.lists("demo") and self.lists("side"), 3))
        mine.close_all()
        for lane in ("demo", "side"):
            self.assertEqual(self.lists(lane)[-1]["cards"], [], lane)
            self.assertEqual(self.boards[lane].calls[-1][4], lanes.LIVE_CLOSE, "the empty list may take long")
        count = len(self.lists("demo"))
        time.sleep(0.4)
        self.assertEqual(len(self.lists("demo")), count, "the sender went on after the operator ended")
        self.assertFalse(mine._live_thread.is_alive())

    def test_a_board_that_cannot_be_reached_at_the_end_is_tried_once(self):
        self.boards["demo"] = FakeBoard(raises=cards.BoardError("no"))
        self.boards["side"] = FakeBoard(raises=cards.BoardError("no"))
        mine = self.make("demo", "side")
        started = time.monotonic()
        mine.close_all()
        self.assertLess(time.monotonic() - started, 3)
        self.assertEqual(len(self.lists("demo")) + len(self.lists("side")), 1, "one try was made, then the end went on")

    def test_the_agent_operators_poll_tells_every_list_again_where_it_connects(self):
        source = (HERE.parent / "agent_operator" / "agent_operator.py").read_text()
        connected = source.index('note(rec, "connected to the board")')
        self.assertIn("lanes.live_resend()", source[connected:connected + 300])

    # -- a server's count: the seconds its agent works on each card, kept in green.json and sent as green
    def server(self, *names, **patches):
        """Lanes of a paired server (a door stand-in), each lane's stand-in agent saying which cards are listed and
        which have work really running (self.cards, self.running)."""
        door = SimpleNamespace(base="http://127.0.0.1:1", key=lambda lane: "key")
        mine = self.make(*names, door=door, **patches)
        for lane in names:
            self.running[lane] = set()
            mine._running[lane].live_split = lambda lane=lane: (set(self.cards[lane]), set(), set(self.running[lane]))
        return mine

    def looked(self, mine, lane="demo"):
        """Wake the lane's sender and wait until it has looked at the moment self.clock says."""
        mine.live_changed(lane)
        self.assertTrue(until(lambda: mine._green_seen.get(lane, (None,))[0] == self.clock[0], 3),
                        "the sender did not look at the lane")

    def kept(self):
        try:
            return json.loads((self.root / lanes.GREEN_FILE).read_text())
        except (OSError, ValueError):
            return None

    def test_a_servers_operator_counts_a_running_card_while_the_board_is_unreachable_and_keeps_it_across_its_restart(self):
        self.boards["demo"] = FakeBoard(raises=cards.BoardError("the board did not answer /live-work"))
        mine = self.server("demo")
        self.cards["demo"], self.running["demo"] = {"m1", "m2"}, {"m1"}      # m2: a result waiting to post
        self.looked(mine)
        self.clock[0] += 120
        self.looked(mine)
        self.assertTrue(until(lambda: self.kept() == {"version": 1, "lanes": {"demo": {"m1": 120.0}}}, 3), self.kept())
        self.assertEqual(oct(os.stat(self.root / lanes.GREEN_FILE).st_mode & 0o777), "0o600")
        self.assertEqual(mine._green["demo"], {"m1": 120.0}, "a card with no work running was counted")
        # the operator ends 10 seconds later: the last count is made and written before the empty lists
        self.clock[0] += 10
        mine.close_all()
        self.assertEqual(self.kept()["lanes"]["demo"], {"m1": 130.0})
        # a new operator on the same folder reads the file, and sends the figure with the first list the board takes
        self.boards["demo"] = FakeBoard()
        again = self.server("demo")
        self.assertEqual(again._green, {"demo": {"m1": 130.0}})
        self.cards["demo"], self.running["demo"] = set(), set()
        again.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertEqual(self.lists("demo")[0]["green"], {"m1": 130.0}, "the figure of a card that left the list "
                                                                       "was not told")
        # the board took it: the same figure is not told again unless the card is on the list
        again.live_resend()
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 2, 3))
        self.assertNotIn("green", self.lists("demo")[1])
        self.cards["demo"] = {"m1"}
        again.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 3, 3))
        self.assertEqual(self.lists("demo")[2]["green"], {"m1": 130.0}, "a listed card's figure goes with its list")

    def test_a_card_stops_counting_at_the_wake_that_ends_its_turn_and_a_headless_ticket_is_never_counted(self):
        mine = self.server("demo")
        self.cards["demo"], self.running["demo"] = {"m1", "h7"}, {"m1", "h7"}
        self.looked(mine)
        self.clock[0] += 60
        self.running["demo"] = set()            # the turn ended: its settle wakes the sender at once
        self.looked(mine)
        self.clock[0] += 600                    # the next round is far off: nothing more counts for the card
        self.looked(mine)
        self.assertEqual(mine._green["demo"], {"m1": 60.0})

    def test_a_lane_keeps_the_figures_of_its_most_recently_counted_cards_only(self):
        mine = self.server("demo", GREEN_KEPT=2)
        for card in ("m1", "m2", "m3", ""):
            self.running["demo"] = {card} if card else set()
            self.looked(mine)
            self.clock[0] += 10
        self.looked(mine)
        self.assertEqual(list(mine._green["demo"]), ["m2", "m3"], "the card counted longest ago was kept")

    def test_a_green_file_that_is_damaged_or_odd_is_read_as_far_as_it_is_good(self):
        (self.root / lanes.GREEN_FILE).write_text("{not json")
        self.assertEqual(self.server("demo")._green, {})
        (self.root / lanes.GREEN_FILE).write_text(json.dumps({"version": 1, "lanes": {
            "demo": {"m1": 5.5, "m2": -1, "m3": "x", "m4": True, "m5": float("inf")}, "side": [1], "idle": {}}}))
        self.assertEqual(self.server("demo")._green, {"demo": {"m1": 5.5}})

    def test_this_macs_operator_counts_nothing_sends_no_green_and_writes_no_file(self):
        mine = self.make("demo")
        mine._running["demo"].live_split = lambda: ({"m1"}, set(), {"m1"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.clock[0] += 100
        mine.live_changed("demo")
        time.sleep(0.4)
        mine.close_all()
        for sent in self.lists("demo"):
            self.assertNotIn("green", sent)
        self.assertFalse((self.root / lanes.GREEN_FILE).exists())
        self.assertEqual(mine._green, {})

    def test_the_figures_go_in_the_body_rounded_to_a_tenth_and_only_when_there_are_some(self):
        board = FakeBoard()
        cards.send_live_work(board, "demo", "a" * 16, 1, ["m1"], green={"m1": 12.345, "m2": 7})
        cards.send_live_work(board, "demo", "a" * 16, 2, ["m1"], green={})
        cards.send_live_work(board, "demo", "a" * 16, 3, ["m1"])
        first, second, third = board.lists()
        self.assertEqual(first["green"], {"m1": 12.3, "m2": 7})
        self.assertNotIn("green", second)
        self.assertNotIn("green", third)

    def test_a_turns_end_wakes_the_sender_before_its_reply_is_posted(self):
        source = (HERE.parent / "agent_operator" / "lanes.py").read_text()
        settle = source[source.index("        def settle(turn):"):]
        settle = settle[:settle.index("            return turn")]
        self.assertLess(settle.index("self._live_flush()"), settle.index("self._live()"))

    # -- cards paused for a handoff: their workers stopped with notes, so they are on no list but are not the person's
    def noted(self, mine, lane, stage="winding", notes=(), **more):
        """The lane's record names a handoff at stage with a note for each (card, key) of notes: a worker stopped for
        it (stopped, no file needed). more: other fields of the record's entry (paused, state)."""
        marks = {"stage": stage, "since": 1, "doc": None, "tries": 0} if stage else None
        if marks is not None and notes:
            marks["notes"] = [{"key": key, "card": card, "name": key, "path": str(self.root / (key + ".md")),
                               "stopped": True} for card, key in notes]
        entry = {"lane": lane, "state": more.pop("state", "running"), "handoff": marks, **more}
        mine.record.entries[:] = [e for e in mine.record.entries if e["lane"] != lane] + [entry]
        return entry

    def tie_by(self, mine, lane, tied):
        """The lane's stand-in agent says which workers run and which cards each is tied to ({key: {cards}}), and
        which card a request for the person's OK is asked on (self.asked)."""
        self.tied = tied
        self.asked = None
        one = mine._running[lane]
        one.note_work = lambda keys: {key: set(cards_) for key, cards_ in self.tied.items() if key not in keys}
        one.asking_card = lambda: self.asked

    def test_the_cards_of_stopped_workers_notes_go_as_paused_and_never_as_cards(self):
        mine = self.make("demo")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.waiting_of("demo", mine, {"m2"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        sent = self.lists("demo")[0]
        self.assertEqual((sent["cards"], sent["paused"]), (["m2"], ["m1"]))
        self.assertNotIn("waiting", sent)

    def test_a_card_whose_worker_still_runs_is_listed_and_not_paused_and_a_list_with_nothing_paused_says_nothing_of_it(self):
        mine = self.make("demo")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.waiting_of("demo", mine, {"m1", "m2"})     # winding: the worker was told to stop and still runs
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertNotIn("paused", self.lists("demo")[0])
        self.assertEqual(self.lists("demo")[0]["cards"], ["m1", "m2"])
        # a worker told to run on that ended on its own, with no note file and not stopped, leaves nothing paused
        self.noted(mine, "demo", "winding", [])
        mine.record.entries[0]["handoff"]["notes"] = [{"key": "w3", "card": "m3", "name": "w3",
                                                       "path": str(self.root / "gone.md")}]
        self.waiting_of("demo", mine, {"m2"})
        self.assertEqual(mine._paused_for("demo", mine._running["demo"], {"m2"}), frozenset())

    def test_the_cards_stay_paused_through_every_stage_of_the_handoff_and_in_no_other(self):
        mine = self.make("demo")
        one = mine._running["demo"]
        for stage in lanes.PAUSE_STAGES:
            self.noted(mine, "demo", stage, [("m1", "w1")])
            self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1"}), stage)
        self.assertEqual(lanes.PAUSE_STAGES, ("due", "winding", "writing", "written", "fresh due"))
        for stage in ("left", None):
            self.noted(mine, "demo", stage, [("m1", "w1")])
            self.assertEqual(mine._paused_for("demo", one, set()), frozenset(), stage)

    def test_a_card_that_leaves_the_list_for_a_stopped_worker_is_never_on_neither_list(self):
        mine = self.make("demo", LIVE_SETTLE=0.5)
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.waiting_of("demo", mine, {"m1"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertNotIn("paused", self.lists("demo")[0])
        self.waiting_of("demo", mine, set())            # the worker stopped: its card leaves the list
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) >= 2, 4))
        for sent in self.lists("demo"):
            self.assertTrue("m1" in sent["cards"] or "m1" in sent.get("paused", []), sent)
        self.assertEqual((self.lists("demo")[-1]["cards"], self.lists("demo")[-1]["paused"]), ([], ["m1"]))

    def test_a_change_in_the_paused_set_alone_sends_a_list_at_once_and_an_unchanged_one_is_not_told_again(self):
        mine = self.make("demo")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.waiting_of("demo", mine, set())
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        mine.live_changed("demo")
        time.sleep(0.4)
        self.assertEqual(len(self.lists("demo")), 1, "an unchanged paused set was told again")
        self.noted(mine, "demo", "winding", [("m1", "w1"), ("m2", "w2")])
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 2, 3))
        self.assertEqual(self.lists("demo")[1]["paused"], ["m1", "m2"])
        # the handoff ends: the next list says nothing is paused
        self.noted(mine, "demo", None)
        mine.live_changed("demo")
        self.assertTrue(until(lambda: len(self.lists("demo")) == 3, 3))
        self.assertNotIn("paused", self.lists("demo")[2])

    def test_a_lane_with_no_conversation_running_is_told_the_cards_of_its_kept_notes_at_the_rounds(self):
        """The new conversation waits (the plan's limit, a held-off start, the Node): nothing runs, the record holds
        the notes at fresh due, and the cards stay paused."""
        mine = self.make(LIVE_EVERY=0.4)
        self.noted(mine, "idle", "fresh due", [("m1", "w1")], state="off")
        mine.live_changed("idle")
        self.assertTrue(until(lambda: len(self.lists("idle")) >= 3, 6), self.lists("idle"))
        for sent in self.lists("idle")[:3]:
            self.assertEqual((sent["cards"], sent["paused"]), ([], ["m1"]))
        self.assertEqual([one["seq"] for one in self.lists("idle")[:3]], [1, 2, 3])

    def test_a_worker_other_than_the_stopped_ones_takes_its_card_out_of_the_pause_for_good(self):
        mine = self.make("demo")
        one = mine._running["demo"]
        self.noted(mine, "demo", "fresh due", [("m1", "w1"), ("m2", "w2")])
        self.tie_by(mine, "demo", {"w1": {"m1"}})          # a stopped worker's own key: not another worker
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1", "m2"}))
        self.tied = {"w9": {"m1"}}                         # the old conversation starts another worker on m1
        self.assertEqual(mine._paused_for("demo", one, {"m1"}), frozenset({"m2"}))
        self.tied = {}                                      # it ended and its result was posted: m1 stays out
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m2"}))
        self.assertEqual(mine.pause_worked("demo"), {"m1"})
        # nothing of the handoff left in the record: the memory goes with it
        self.noted(mine, "demo", None)
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset())
        self.assertEqual(mine.pause_worked("demo"), set())

    def test_a_worker_that_started_after_the_others_and_was_stopped_with_its_own_note_does_not_end_the_pause(self):
        mine = self.make("demo")
        one = mine._running["demo"]
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.tie_by(mine, "demo", {"w5": {"m1"}})          # started after the others were told: no note yet
        self.assertEqual(mine._paused_for("demo", one, {"m1"}), frozenset())
        self.tied = {}
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset())
        # it was told to stop at the next moment and its note names its key: the card is paused again
        self.noted(mine, "demo", "winding", [("m1", "w1"), ("m1", "w5")])
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1"}))

    def test_the_card_a_request_for_an_ok_is_asked_on_and_a_headless_ticket_are_never_paused(self):
        mine = self.make("demo")
        one = mine._running["demo"]
        self.noted(mine, "demo", "winding", [("m1", "w1"), ("m2", "w2"), ("h7", "w3")])
        self.tie_by(mine, "demo", {})
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1", "m2"}))
        self.asked = "m1"
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m2"}))

    def test_the_record_paused_field_keeps_the_cards_paused_after_the_new_conversation_answered(self):
        mine = self.make("demo")
        one = mine._running["demo"]
        self.noted(mine, "demo", None, paused=["m1", "m2"])        # the handoff moved to the new conversation
        self.tie_by(mine, "demo", {})
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1", "m2"}))
        self.assertEqual(mine._paused_for("demo", one, {"m2"}), frozenset({"m1"}))
        self.tied = {"w9": {"m2"}}                                   # a worker of the new conversation takes m2 up
        self.assertEqual(mine._paused_for("demo", one, {"m2"}), frozenset({"m1"}))
        self.tied = {}
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset({"m1"}))
        # the field is cleared at the new conversation's first turn that ends: nothing is paused
        mine.record.update("demo", paused=None)
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset())
        mine.record.update("demo", paused="m1")                     # of another shape: ignored
        self.assertEqual(mine._paused_for("demo", one, set()), frozenset())

    def test_two_lanes_hand_off_on_their_own(self):
        mine = self.make("demo", "side")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.noted(mine, "side", "written", [("m4", "w4")])
        for lane in ("demo", "side"):
            self.waiting_of(lane, mine, set())
            mine.live_changed(lane)
        self.assertTrue(until(lambda: self.lists("demo") and self.lists("side"), 3))
        self.assertEqual(self.lists("demo")[0]["paused"], ["m1"])
        self.assertEqual(self.lists("side")[0]["paused"], ["m4"])
        self.noted(mine, "side", None)
        mine.live_changed("side")
        self.assertTrue(until(lambda: len(self.lists("side")) == 2, 3))
        self.assertNotIn("paused", self.lists("side")[1])
        time.sleep(0.3)
        self.assertEqual(len(self.lists("demo")), 1)

    def test_closing_tells_each_lane_its_last_paused_cards_with_no_card_running(self):
        mine = self.make("demo", "side")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        for lane in ("demo", "side"):
            self.waiting_of(lane, mine, {"m2"} if lane == "demo" else {"m4"})
            mine.live_changed(lane)
        self.assertTrue(until(lambda: self.lists("demo") and self.lists("side"), 3))
        mine.close_all()
        self.assertEqual((self.lists("demo")[-1]["cards"], self.lists("demo")[-1]["paused"]), ([], ["m1"]))
        self.assertEqual(self.lists("side")[-1]["cards"], [])
        self.assertNotIn("paused", self.lists("side")[-1])

    def test_a_stand_in_agent_with_no_note_work_still_lists_the_notes_cards_as_paused(self):
        mine = self.make("demo")
        self.noted(mine, "demo", "written", [("m1", "w1")])
        self.cards["demo"] = {"m2"}
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        self.assertEqual(self.lists("demo")[0]["paused"], ["m1"])

    def test_the_paused_set_goes_in_the_body_sorted_and_only_when_there_is_one(self):
        board = FakeBoard()
        cards.send_live_work(board, "demo", "a" * 16, 1, ["m1"], paused={"m3", "m2"})
        cards.send_live_work(board, "demo", "a" * 16, 2, ["m1"], paused=frozenset())
        cards.send_live_work(board, "demo", "a" * 16, 3, ["m1"], paused=None)
        first, second, third = board.lists()
        self.assertEqual(first["paused"], ["m2", "m3"])
        self.assertNotIn("paused", second)
        self.assertNotIn("paused", third)

    def test_a_board_that_ignores_the_paused_field_changes_nothing_for_the_operator(self):
        """An older board takes the list and answers as before: the operator sees nothing different."""
        self.boards["demo"] = FakeBoard(said={"ok": True, "cards": ["m2"], "replies": {"m2": ""}})
        mine = self.make("demo")
        self.noted(mine, "demo", "winding", [("m1", "w1")])
        self.waiting_of("demo", mine, {"m2"})
        mine.live_changed("demo")
        self.assertTrue(until(lambda: self.lists("demo"), 3))
        mine.live_changed("demo")
        time.sleep(0.4)
        self.assertEqual(len(self.lists("demo")), 1)
        self.assertEqual(mine._live_paused["demo"], frozenset({"m1"}))
        self.assertFalse(any("could not" in n for n in mine.notes), mine.notes)


# ---- the cards a handoff paused, read through a real Orchestrator

class PausedWorkers(unittest.TestCase):
    """A real Orchestrator on a real Lanes, the handoff's notes in the record: which workers end the pause of a card
    (a worker the agent ties with /worker-card, one tied to a note by its brief, a Codex subagent), and what the
    record's paused field (Orchestrator._answered) and its clearing (_pause_over) do."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-paused-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.board = FakeBoard()
        patch = mock.patch.object(lanes, "board_of", lambda owner, lane: self.board)
        patch.start()
        self.addCleanup(patch.stop)
        self.notes = []
        self.mine = lanes.Lanes(self.root, "http://127.0.0.1:1", self.root / "key", note=self.notes.append)
        self.addCleanup(self.mine.close_all)
        self.one = lanes.Orchestrator(self.mine, "demo", "claude", NAME, "Opus 5.5", "/", "demo")
        self.one.api = self.board
        self.addCleanup(self.one.stopping.set)
        self.mine._running["demo"] = self.one
        self.hand = lanes._Hand({"box": None}, None, "the message that woke it")     # a turn with no card
        self.wake = []
        self.mine.live_changed = self.wake.append       # the wakes of the sender, counted, and nothing sent

    def record(self, stage="fresh due", notes=(("m1", "w1"),), **more):
        marks = {"stage": stage, "since": 1, "doc": None, "tries": 1,
                 "notes": [{"key": key, "card": card, "name": key, "path": str(self.root / (key + ".md")),
                            "stopped": True} for card, key in notes]} if stage else None
        self.mine.record.put({"lane": "demo", "state": "running", "handoff": marks, "session": "s1", **more})

    def paused(self, wanted=()):
        self.one.live_split()       # the look the sender takes first
        return self.mine._paused_for("demo", self.one, set(wanted))

    def run_worker(self, key, tag, **more):
        self.one._workers[key] = {"name": "beta", "tag": tag, "id": "a-" + key, "call": key, "path": None,
                                  "kind": "task", **more}

    def test_a_worker_the_agent_ties_with_a_call_ends_the_pause_of_its_card_and_it_stays_ended_after_the_worker_does(self):
        self.record()
        self.assertEqual(self.paused(), {"m1"})
        binding = lanes._Binding()
        binding.card = "m1"                                     # /worker-card: the card the agent named for it
        binding.done.set()
        self.one._bindings["toolu_9"] = binding
        self.run_worker("toolu_9", self.hand)
        self.assertEqual(self.one.live_split()[0], {"m1"})
        self.assertEqual(self.paused({"m1"}), set())
        del self.one._workers["toolu_9"]                        # its result is posted: the card is not paused again
        self.assertEqual(self.paused(), set())
        self.assertEqual(self.mine.pause_worked("demo"), {"m1"})

    def test_a_worker_tied_to_a_note_by_its_brief_ends_the_pause_of_the_notes_card(self):
        self.record(notes=(("m1", "w1"), ("m2", "w2")))
        self.one._notes_open = {"worker-20261106-demo-1.md": "m1"}
        binding = lanes._Binding()
        binding.note = "m1"
        binding.done.set()
        self.one._bindings["toolu_9"] = binding
        self.run_worker("toolu_9", self.hand)
        self.assertEqual(self.one.live_split()[0], set(), "tied to no card yet: nothing is listed for it")
        self.assertTrue(self.one._tie_to_note("a-toolu_9", binding))
        self.assertEqual(self.one.live_split()[0], {"m1"})
        self.assertEqual(self.paused({"m1"}), {"m2"})
        del self.one._workers["toolu_9"]
        self.assertEqual(self.paused(), {"m2"}, "m1 is in ordinary hands for good")

    def test_a_codex_subagent_tied_to_a_note_ends_the_pause_like_a_claude_worker(self):
        self.record(notes=(("m1", "w1"),))
        binding = lanes._Binding()
        binding.note = "m1"                                     # its followup message names the note's file
        binding.done.set()
        self.one._bindings["call-7"] = binding
        self.run_worker("thread-7", self.hand, kind="thread", id="thread-7", path="/root/beta")
        self.assertEqual(self.paused(), {"m1"}, "the thread runs, tied to no card yet")
        self.assertTrue(self.one._tie_to_note("thread-7", binding))
        self.one._bindings["thread-7"] = binding
        self.assertEqual(self.paused({"m1"}), set())
        del self.one._workers["thread-7"]
        self.assertEqual(self.paused(), set())

    def test_a_worker_tied_to_no_card_and_the_stopped_workers_own_keys_leave_the_pause_alone(self):
        self.record()
        self.run_worker("toolu_8", self.hand)                   # tied to no card: nothing runs on any card
        self.assertEqual(self.paused(), {"m1"})
        self.one._task_cards["a-toolu_8"] = "m1"
        # the key of a worker the handoff stopped is never another worker
        self.one._workers["w1"] = self.one._workers.pop("toolu_8")
        self.assertEqual(self.paused({"m1"}), set(), "its card is listed while it runs")
        del self.one._workers["w1"]
        self.assertEqual(self.paused(), {"m1"})
        self.assertEqual(self.mine.pause_worked("demo"), set())

    def test_the_new_conversation_answering_writes_the_cards_no_other_worker_took_up_as_the_paused_field(self):
        self.record(notes=(("m1", "w1"), ("m2", "w2"), ("m1", "w3"), ("h5", "w4")), session="s1")
        entry = {name: None for name in lanes.OWN_FIELDS}
        entry.update(session="s2", name="opus-new-1", workers=[], handoff=None)
        self.one._pending = entry
        self.mine.fresh_done = lambda lane: None
        self.mine._pause_worked["demo"] = {"w9": {"m2"}}        # a worker of the new conversation took m2 up
        self.assertTrue(self.one._answered())
        kept = self.mine.record.get("demo")
        self.assertEqual((kept["paused"], kept["session"], kept["handoff"]), (["m1"], "s2", None))
        self.assertFalse(self.one._answered(), "nothing more to move")
        # with no card left to pause the field is not set
        self.record(notes=(("m1", "w1"),))
        self.one._pending = dict(entry)
        self.mine._pause_worked.clear()
        self.mine._pause_worked["demo"] = {"w9": {"m1"}}
        self.assertTrue(self.one._answered())
        self.assertNotIn("paused", self.mine.record.get("demo"), "a record that paused no card says nothing of it")

    def test_a_handoff_whose_stage_is_not_one_of_the_pause_stages_leaves_the_field_unset(self):
        self.record(stage="left")
        self.one._pending = {**{name: None for name in lanes.OWN_FIELDS}, "session": "s2", "workers": []}
        self.mine.fresh_done = lambda lane: None
        self.assertTrue(self.one._answered())
        self.assertNotIn("paused", self.mine.record.get("demo"))

    def test_the_first_turn_that_ends_clears_the_field_and_asks_for_a_new_list(self):
        self.record(stage=None, paused=["m1"])
        self.assertEqual(self.paused(), {"m1"})
        self.one._pause_over()
        self.assertIsNone(self.mine.record.get("demo")["paused"])
        self.assertEqual(self.wake, ["demo"])
        self.assertEqual(self.paused(), set())
        self.assertTrue(any("no longer paused" in n for n in self.notes), self.notes)
        # nothing to clear: no record write, no wake
        self.one._pause_over()
        self.assertEqual(self.wake, ["demo"])

    def test_the_field_is_kept_while_the_operator_is_ending(self):
        self.record(stage=None, paused=["m1"])
        self.one.stopping.set()
        self.one._pause_over()
        self.assertEqual(self.mine.record.get("demo")["paused"], ["m1"])
        self.assertEqual(self.wake, [])

    def test_a_conversation_brought_back_with_the_field_set_clears_it_at_the_next_turn_that_ends(self):
        source = (HERE.parent / "agent_operator" / "lanes.py").read_text()
        reload_ = source[source.index("    def reload(self, table, entry, top"):]
        reload_ = reload_[:reload_.index("    def _restore_ended")]
        self.assertIn('self._pause_stale = bool(entry.get("paused"))', reload_)
        self.assertFalse(self.one._pause_stale)
        # the turn of a card ends (_finish's end) and of a message with no card (_finish_told's end)
        for ender in ("_finish", "_finish_told"):
            body = source[source.index("    def %s(self" % ender):]
            body = body[:body.index("\n    def ", 10)]
            self.assertIn("if self._pause_stale:\n", body)
        self.record(stage=None, paused=["m1"])
        self.one._pause_stale = True
        self.one._pause_over()
        self.assertFalse(self.one._pause_stale)
        self.assertIsNone(self.mine.record.get("demo")["paused"])

    def test_a_card_that_was_asked_on_and_a_headless_ticket_are_not_paused_through_the_real_agent(self):
        self.record(notes=(("m1", "w1"), ("m2", "w2"), ("h5", "w3")))
        self.assertEqual(self.paused(), {"m1", "m2"})
        hand = lanes._Hand({"box": "m1"}, 1, "text")
        self.one._asking = lanes._Asking(SimpleNamespace(), "m1", hand)
        self.assertEqual(self.paused(), {"m2"})
        self.assertEqual(self.one.asking_card(), "m1")
        self.one._asking = None
        self.assertIsNone(self.one.asking_card())

    # -- where the pause ends (_finish_told), with the turn's waits and checks stood in for
    def told_turn(self, hand, stop="end_turn", ties=None, moved=True):
        """Run _finish_told for hand, whose turn ended as stop says; _answered says whether the record moved and
        _check_ties answers ties. The names of the calls made, in order."""
        one, order = self.one, []
        turn = SimpleNamespace(stop_reason=stop, last_message=lambda: "", folded_into=None)
        one._wait_turn = lambda hand_, turn_: turn
        one._unfold = lambda hand_, turn_: turn_
        one._answered = lambda: order.append("answered") or moved
        one._check_ties = lambda hand_, turn_=None: order.append("ties") or ties
        one._pause_over = lambda: order.append("over")
        one._finished = lambda hand_: None
        one._let_go = lambda hand_: None
        one._finish_told(hand, turn)
        return order

    def test_the_wake_turn_ends_the_pause_when_no_ties_message_follows_and_not_before_it_is_answered_when_one_does(self):
        self.hand.wake, self.hand.recorded = True, False
        self.assertEqual(self.told_turn(self.hand, ties=None), ["answered", "ties", "over"])
        self.assertEqual(self.told_turn(self.hand, ties="a message was sent"), ["answered", "ties"])
        # the ties message is a hand of its own: its answer ends the pause, whichever way its turn ended
        ties = lanes._Hand({"box": None}, None, "which workers are for which notes")
        ties.kind, ties.recorded = "ties", False
        self.assertEqual(self.told_turn(ties), ["answered", "over"])
        self.assertEqual(self.told_turn(ties, stop="cancelled"), ["over"])

    def test_a_message_with_no_card_that_moves_the_record_ends_the_pause_and_one_that_moves_nothing_does_not(self):
        other = lanes._Hand({"box": "m3"}, None, "a message that tells of work that ended")
        other.recorded = False
        self.assertEqual(self.told_turn(other, moved=True), ["answered", "over"])
        self.assertEqual(self.told_turn(other, moved=False), ["answered"])
        self.assertEqual(self.told_turn(other, stop="cancelled", moved=True), [])


# ---- end to end

class Scratch(unittest.TestCase):
    """The real operator and a scripted agent on a scratch board with its lock on: no test of this class starts a real
    claude, codex or node. The cards the test names are sampled every 0.1 second."""

    prefix = "operator-green-"

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix=cls.prefix)).resolve()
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

    def setUp(self):
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        Scratch.count = getattr(Scratch, "count", 0) + 1
        self.n = Scratch.count
        self.prompts = self.root / ("prompts-%d.log" % self.n)
        self.log = self.root / ("fake-%d.log" % self.n)
        self.sent = []          # (lane, [cards]) of each list the operator told the board, as the board took it
        real = getattr(cards, "send_live_work", None)

        def watch(board, lane, run, seq, ids, timeout=10, **more):
            said, known = real(board, lane, run, seq, ids, timeout, **more)
            if known:
                self.sent.append((lane, sorted(ids)))
            return said, known
        # an operator from before the list has no such call: its cards are told nothing, and the tests say what then
        none = lambda *args, **kw: (None, False)    # noqa: E731
        patch = mock.patch.object(cards, "send_live_work", watch if real is not None else none, create=True)
        patch.start()
        self.addCleanup(patch.stop)
        self.watchers = []
        self.addCleanup(lambda: [w.stop() for w in self.watchers])

    # -- the cards, sampled
    def watch(self, *ids):
        sampler = Sampler(self.board, ids)
        self.watchers.append(sampler)
        sampler.start()
        return sampler

    def named(self, card):
        """The lists the operator told the board that name the card."""
        return [lane_cards for lane, lane_cards in self.sent if card in lane_cards]

    # -- helpers
    def project(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"], folder

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40):
        return until(lambda: self.board.card(card).get("reply"), seconds)

    def rows(self, card):
        status, thread = self.board.call("GET", "/thread?box=%s&n=100" % card, page=True)
        self.assertEqual(status, 200, thread)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"]

    def rows_are(self, card, rows, seconds=30):
        self.assertTrue(until(lambda: self.rows(card) == rows, seconds), self.rows(card))

    def entry(self, lane):
        record = json.loads((self.folder / "agents.json").read_text())["agents"]
        return next((e for e in record if e["lane"] == lane), None)

    def settled(self, lane):
        entry = self.entry(lane) or {}
        return entry.get("working") == [] and not self.board.holds_claim(lane)

    def lines(self, path):
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def shown(self, card):
        return self.board.card(card)["state"]


class Sampler:
    """The cards' state as the board shows it, read every 0.1 second: (time, state, bg, writing, turnTs, reply, parked)."""

    def __init__(self, board, ids, every=0.1):
        self.board, self.ids, self.every = board, list(ids), every
        self.rows = {card: [] for card in ids}
        self.stopping = threading.Event()
        self.thread = threading.Thread(target=self._run, daemon=True)

    def start(self):
        self.thread.start()

    def stop(self):
        """Ends the sampling after a last look or two, so a state the board showed a moment ago is in the rows."""
        if self.thread.is_alive():
            time.sleep(self.every * 3)
        self.stopping.set()
        self.thread.join(5)

    def _run(self):
        while not self.stopping.is_set():
            try:
                status, state = self.board.call("GET", "/state")
            except Exception:
                status = None
            if status == 200:
                now = time.monotonic()
                for b in state["boxes"]:
                    if b["id"] in self.rows:
                        self.rows[b["id"]].append((now, b["state"], b["bg"], b["writing"], b["turnTs"],
                                                   b.get("reply"), b.get("parked")))
            self.stopping.wait(self.every)

    def states(self, card):
        """The states the card was shown in, one after another, with repeats left out."""
        out = []
        for _, state, *_ in self.rows[card]:
            if not out or out[-1] != state:
                out.append(state)
        return out

    def turns(self, card):
        """The values the card's turnTs took, one after another."""
        out = []
        for row in self.rows[card]:
            if not out or out[-1] != row[4]:
                out.append(row[4])
        return out

    def first(self, card, test):
        return next((row for row in self.rows[card] if test(row)), None)


class OperatorKit(Scratch):
    """The scripted Claude Code agent's helpers, for the classes below."""

    def setUp(self):
        super().setUp()
        self.ends = self.root / ("ends-%d" % self.n)
        self.ends.mkdir()
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume", "FAKE_ACP_SESSIONS": str(self.root / ("sessions-%d.json" % self.n)),
                    "FAKE_ACP_USAGE": str(self.root / ("usage-%d.json" % self.n)), "FAKE_ACP_WORKERS": str(self.ends),
                    "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)}
        for patch in (mock.patch.object(lanes, "QUIET_EVERY", 0.2), mock.patch.object(lanes, "WORKER_SETTLE", 2),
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

    def answered(self, lane, title, words="a plain question"):
        card = self.say(lane, title, words)
        self.assertEqual(self.reply_of(card), "ECHO: " + words)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        return card

    def worker(self, lane, name, title=None, words=None):
        """A card whose turn starts a background worker called name, with words after it. The turn's card, answered."""
        said = "please start a background worker called %s%s" % (name, words or "")
        card = self.say(lane, title or name.title(), said)
        self.assertEqual(self.reply_of(card), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        return card

    def end(self, name, **said):
        (self.ends / (name + ".end")).write_text(json.dumps(said))

    def logged(self, key):
        return [entry[key] for entry in self.lines(self.log) if key in entry]



class Operator(OperatorKit):
    # -- the three everyday cases
    def test_12_a_quick_answer_is_green_by_the_claim_alone_and_no_list_ever_names_its_card(self):
        mine, lane, _ = self.started("quick")
        card = self.board.new_card(lane, "Quick")
        sampler = self.watch(card)
        self.board.say(card, "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")
        self.assertTrue(until(lambda: self.settled(lane), 10))
        time.sleep(3)               # past the settle second and a round of the sender
        sampler.stop()
        self.assertEqual(self.shown(card), "yours")
        states = sampler.states(card)
        self.assertEqual(states[-1], "yours")
        self.assertEqual(states.count("yours"), 1, states)
        self.assertEqual(len(sampler.turns(card)), 2, sampler.turns(card))      # 0, then the one turn
        self.assertFalse(any(row[2] for row in sampler.rows[card]), "a flag was raised for a plain answer")
        self.assertTrue([one for one in self.sent if one[0] == lane], "the operator told the board nothing of the lane")
        self.assertEqual(self.named(card), [])
        self.assertEqual(self.rows(card), ["ECHO: a plain question"])

    def test_13_a_worker_on_the_same_card_keeps_it_green_under_the_note_and_hands_it_over_after_the_result(self):
        mine, lane, _ = self.started("same")
        card = self.board.new_card(lane, "Same")
        sampler = self.watch(card)
        said = "please start a background worker called beta"
        self.board.say(card, said)
        self.assertEqual(self.reply_of(card), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        time.sleep(2.5)
        # the turn's note landed under the green: no moment shown yellow, no push, the agent raised no flag
        self.assertEqual(self.shown(card), "working")
        self.assertNotIn("yours", sampler.states(card))
        self.assertEqual(len(sampler.turns(card)), 1, "the turn was handed over under the worker")
        note = sampler.first(card, lambda row: row[5] == "ECHO: " + said)
        self.assertTrue(note[2], "the note was posted before the card was on the list")
        self.assertIn([card], self.named(card), "no list told the board that this card has work running")
        self.end("beta", text="Beta found the bug.")
        self.rows_are(card, ["ECHO: " + said, "Beta found the bug."])
        self.assertTrue(until(lambda: self.shown(card) == "yours", 15))
        sampler.stop()
        posted = sampler.first(card, lambda row: row[5] == "Beta found the bug.")
        yours = sampler.first(card, lambda row: row[1] == "yours")
        self.assertEqual(yours[5], "Beta found the bug.")
        self.assertEqual(sampler.states(card)[-1], "yours")
        self.assertEqual(len(sampler.turns(card)), 2, "more than one turn in the end: " + repr(sampler.turns(card)))
        self.assertTrue(0.5 <= yours[0] - posted[0] <= 6, "the person's turn came %.1f s after the result" % (yours[0] - posted[0]))
        self.assertEqual(self.logged("worker_card"), [])

    def test_14_a_worker_tied_to_another_card_turns_that_card_green_and_leaves_the_turns_card_yellow(self):
        mine, lane, _ = self.started("tied")
        b = self.answered(lane, "Other")
        self.assertEqual(self.board.call("POST", "/park?box=%s&v=1" % b, "", page=True)[0], 200)
        self.assertTrue(self.board.card(b)["parked"])
        sampler = self.watch(b)
        said = "please start a background worker called beta for card " + b
        a = self.say(lane, "Start", said)
        sampler.ids.append(a)
        sampler.rows[a] = []
        self.assertEqual(self.reply_of(a), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.assertTrue(until(lambda: self.shown(b) == "working", 10), self.shown(b))
        self.assertFalse(self.board.card(b)["parked"], "the card did not come to Doing")
        time.sleep(2.5)
        self.assertEqual(self.shown(a), "yours", "the turn's own card was not left yellow")
        self.assertEqual(self.shown(b), "working")
        self.assertEqual(self.named(a), [], "the card of the turn was put on the list")
        self.end("beta", text="Beta's result.")
        self.rows_are(b, ["ECHO: a plain question", "Beta's result."])
        self.assertTrue(until(lambda: self.shown(b) == "yours", 15))
        sampler.stop()
        self.assertEqual(sampler.states(a).count("yours"), 1, sampler.states(a))
        self.assertEqual(len(sampler.turns(a)), 2)
        self.assertEqual(sampler.first(b, lambda row: row[1] == "yours" and row[6] is False)[5], "Beta's result.")

    # -- shorter
    def test_15_the_persons_words_on_a_card_while_its_worker_runs_keep_it_green_and_the_answer_lands_deferred(self):
        mine, lane, _ = self.started("words")
        card = self.worker(lane, "beta")
        sampler = self.watch(card)
        before = len(self.rows(card))
        self.board.say(card, "a second question")
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "ECHO: a second question", 30))
        self.assertTrue(until(lambda: self.settled(lane), 10))
        time.sleep(2.5)
        self.assertEqual(self.shown(card), "working")
        self.assertNotIn("yours", sampler.states(card), "the card went yellow under its worker")
        self.assertEqual(len(sampler.turns(card)), 1)
        self.end("beta", text="Beta's result.")
        self.assertTrue(until(lambda: "Beta's result." in self.rows(card), 30), self.rows(card))
        self.assertTrue(until(lambda: self.shown(card) == "yours", 15))
        sampler.stop()
        self.assertEqual(sampler.first(card, lambda row: row[1] == "yours")[5], "Beta's result.")
        self.assertEqual(before + 2, len(self.rows(card)))

    def test_16_a_worker_that_asks_for_an_ok_turns_its_card_yellow_with_the_question_and_green_again_on_the_answer(self):
        mine, lane, _ = self.started("asks", FAKE_ACP_PERMISSION="both", FAKE_ACP_WORKER_ASKS="beta")
        other = self.answered(lane, "Other")
        said = "please start a background worker called beta for card " + other
        turn = self.say(lane, "Start", said)
        self.assertEqual(self.reply_of(turn), "ECHO: " + said)
        self.assertTrue(until(lambda: self.settled(lane), 10))
        self.assertTrue(until(lambda: self.shown(other) == "working", 10), self.shown(other))
        sampler = self.watch(other)
        self.board.say(turn, "please let the worker ask")
        self.assertTrue(until(lambda: self.board.waiting(other, "wt2"), 30), self.board.card(other).get("replySteps"))
        # the question is the person's turn: yellow while the worker waits, with the card in Doing
        self.assertTrue(until(lambda: self.shown(other) == "yours", 10), self.shown(other))
        time.sleep(2.5)
        self.assertEqual(self.shown(other), "yours", "the card went back under the green while the request waited")
        self.assertFalse(self.board.card(other)["parked"])
        # the person's answer reaches the worker, which runs on: the card is green again
        self.board.press(other, "allow", "wt2")
        self.assertTrue(until(lambda: self.shown(other) == "working", 20), self.shown(other))
        answered = 'ECHO: This message answers your request for permission for the step "Worker step"'
        self.assertTrue(until(lambda: (self.board.card(other).get("reply") or "").startswith(answered), 30))
        time.sleep(2.5)
        self.assertEqual(self.shown(other), "working", "the card went yellow though the worker runs on")
        self.end("beta", text="Beta's result.")
        self.assertTrue(until(lambda: "Beta's result." in self.rows(other), 30), self.rows(other))
        self.assertTrue(until(lambda: self.shown(other) == "yours", 15))
        sampler.stop()

    def test_17_an_agent_that_still_calls_working_on_a_card_with_no_work_leaves_it_yellow_after_its_reply(self):
        mine, lane, _ = self.started("oldcall")
        card = self.board.new_card(lane, "Old call")
        self.assertTrue(until(lambda: self.board.call("POST", "/working?box=%s&v=1" % card, "")[1].get("ignored"), 15),
                        "the lane was never listed")
        status, said = self.board.call("POST", "/working?box=%s&v=1" % card, "")
        self.assertEqual((status, said["ok"], said["ignored"]), (200, True, True))
        self.board.say(card, "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")
        self.assertTrue(until(lambda: self.settled(lane), 10))
        time.sleep(3)
        self.assertEqual(self.shown(card), "yours")
        self.assertFalse(self.board.card(card)["bg"])

    def test_20_the_cards_with_work_running_are_told_through_the_workers_whole_life(self):
        mine, lane, _ = self.started("life")
        card = self.worker(lane, "beta")
        self.assertTrue(until(lambda: self.named(card), 10))
        self.assertEqual(self.named(card)[-1], [card])
        self.end("beta", text="Beta's result.")
        self.rows_are(card, ["ECHO: please start a background worker called beta", "Beta's result."])
        self.assertTrue(until(lambda: self.sent[-1] == (lane, []), 15), self.sent[-5:])
        mine.close_all()
        self.assertEqual(self.sent[-1], (lane, []))


class Restart(OperatorKit):
    prefix = "operator-green-restart-"

    def test_19_a_board_restart_with_a_worker_running_keeps_its_card_green_and_the_next_lists_keep_it_so(self):
        mine, lane, _ = self.started("again")
        card = self.worker(lane, "beta")
        self.assertEqual(self.shown(card), "working")
        sampler = self.watch(card)
        self.board.stop()
        self.board.start()
        self.assertTrue(until(lambda: self.board.call("GET", "/state")[0] == 200, 20))
        # the board forgot every list: the saved flag holds, and the operator tells it again as the poll does on
        # connecting
        self.assertEqual(self.shown(card), "working")
        mine.live_resend()
        self.assertTrue(until(lambda: self.board.call("POST", "/working?box=%s&v=0" % card, "")[1].get("ignored"), 20),
                        "the board was not told the lane's list again")
        time.sleep(2.5)
        self.assertEqual(self.shown(card), "working")
        self.assertNotIn("yours", sampler.states(card))
        self.end("beta", text="Beta's result.")
        self.assertTrue(until(lambda: "Beta's result." in self.rows(card), 40), self.rows(card))
        self.assertTrue(until(lambda: self.shown(card) == "yours", 20))
        sampler.stop()


class Codex(Scratch):
    """Codex's scripted agent: a subagent thread, and a command that runs on after its turn."""

    prefix = "operator-green-codex-"

    def setUp(self):
        super().setUp()
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log),
                    "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)}

    def running(self, name, **env):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file,
                           table={"codex": codex_entry(**self.env, **env)}, home=str(self.allowed), note=notes.append)
        mine.notes = notes
        self.addCleanup(mine.close_all)
        mine.start(made["id"], "codex", "", "", str(folder), name)
        return made["id"], mine

    def test_18_a_subagent_thread_tied_to_a_card_keeps_it_green_until_its_late_result_is_posted(self):
        lane, mine = self.running("subagent", FAKE_CODEX_LATE_DELAY="3", FAKE_CODEX_WAKE_SECONDS="3")
        other = self.say(lane, "Other", "another card")
        self.assertTrue(until(lambda: self.board.card(other).get("reply") == "ECHO: another card", 30))
        sampler = self.watch(other)
        card = self.say(lane, "Docs", "start a subagent for card " + other)
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "A subagent checks the docs.", 30))
        told = cards.late_text(other, [("Complete subagent worker", "completed")])
        answer = "ECHO: " + told.splitlines()[-1]
        self.assertTrue(until(lambda: self.rows(other) == ["ECHO: another card", answer], 40), self.rows(other))
        self.assertTrue(until(lambda: self.shown(other) == "yours", 15))
        sampler.stop()
        states = sampler.states(other)
        self.assertEqual(states[-1], "yours")
        self.assertEqual(states.count("yours"), 2, states)      # its own answer, then the subagent's result
        # green from the moment the subagent started until the told result was posted, with no yellow between
        started = sampler.first(other, lambda row: row[1] == "working" and row[2])
        self.assertIsNotNone(started)
        between = [row for row in sampler.rows[other] if row[0] >= started[0] and row[5] != answer]
        self.assertTrue(between)
        self.assertTrue(all(row[1] == "working" for row in between), [(row[1], row[5]) for row in between])
        self.assertEqual(self.shown(card), "yours")
        self.assertEqual(self.named(card), [], "the card of the turn that started it was put on the list")

    def test_18_a_command_still_running_after_its_turn_keeps_its_turns_card_green_until_the_told_result_is_posted(self):
        lane, mine = self.running("background", FAKE_CODEX_LATE_DELAY="2", FAKE_CODEX_WAKE_SECONDS="3")
        card = self.board.new_card(lane, "Tests")
        sampler = self.watch(card)
        self.board.say(card, "run the tests in the background")
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "The tests run in the background.", 30))
        told = cards.late_text(card, [("npm test", "completed")])
        answer = "ECHO: " + told.splitlines()[-1]
        self.assertTrue(until(lambda: self.rows(card) == ["The tests run in the background.", answer], 40),
                        self.rows(card))
        self.assertTrue(until(lambda: self.shown(card) == "yours", 15))
        sampler.stop()
        note = sampler.first(card, lambda row: row[5] == "The tests run in the background.")
        self.assertEqual(note[1], "working", "the turn's reply landed yellow")
        between = [row for row in sampler.rows[card] if row[5] != answer and row[0] >= note[0]]
        self.assertTrue(all(row[1] == "working" for row in between), [(row[1], row[5]) for row in between])
        self.assertEqual(len(sampler.turns(card)), 2, sampler.turns(card))


if __name__ == "__main__":
    unittest.main()
