"""Agents start by themselves: the board names the lanes whose agent this Mac's
operator is to start (server.py: _wanted_lanes, "agents started by
themselves"), and the operator starts each one's agent, picks its conversation
up again, or answers a card with why it could not (lanes.py: Lanes.want).

The board's rule, driven through the board's own application in this process
with the lane's clock in the test's hands:

  switch    the board has no switch for it: a waiting card's lane is wanted, and
            a lane whose last listener was the operator's agent is kept alive
            for it
  wanted    a card waiting on a project of this Mac makes its lane wanted, with
            its folder, its project's name, when the newest of what waits
            came and whether the board trusts its folder; so does a reminder
            that went off on a card with no messages
  not       no lane is wanted with a claim held, a /wait open, only cards from
            before agents_since, only a card passed over for typing, or for a
            project on a paired server; the stamp of the time agents in a
            terminal worked lanes (autostart_since) is dropped and agents_since
            written afresh, so cards left waiting from then start nothing
  operator  on a board with its lock on a /wait without the operator's mark is
            refused and claims nothing, and one with it is let through; a lane
            whose last listener was in a terminal is wanted like any other once
            the board has run this; the operator's /wait keeps the claim it
            names past the board's 15 minutes, and a claim no listen names is
            taken back
  not found only the agent's Resource not found counts as a conversation it no
            longer knows
  nudge     the operator's held poll goes home at once when nudged, and the
            next one does when none was held
  routes    /orchestrator/start and /orchestrator/stop answer 404
  slots     more than eight listen calls are held at once

The operator against a scratch copy of the board with its lock on, on a free
pair of ports in a /tmp folder, never 8877, and a scripted agent that needs no
model and no network (fixtures/fake_acp_agent.py), the operator in a thread of
this test:

  answer    a proven poll is answered with the wanted lanes, an unproven one
            with none
  card      a card on a project with no agent starts one at once (the poll is
            woken), which is told what it is on top of that card and answers it
  one       a slow first start is one start, however many cards and polls come
  again     a stopped agent's next card picks the same conversation up, with
            the same name, and it is not told what it is again; an agent that
            no longer knows the conversation gets a new one with a new name
  reminder  a reminder going off on a card of a project with no agent starts
            it, and the reminder is answered
  failed    a start that fails answers one card with the reason, credited to no
            agent, and starts nothing more until a newer message, which tries
            again; a folder outside the home folder is refused the same way
  trust     a card on a project whose folder the board does not trust starts no
            agent and gets nothing posted, and the log says so once; once the
            person trusts the folder, the next message starts it
  failing   an agent whose program stops on a card (a crash) is told to the
            board at once and started again at once on the same conversation,
            handed the card straight back with why and the subagent that
            stopped with it; one that cannot be started again answers the card
            with why; the second crash on the same card answers it with what the
            agent wrote, lets the claim go, and nothing starts until a newer
            message; the count goes on into a new conversation
  pick-up   a pick-up that fails with anything but the agent's Resource not
            found is tried again with a new program; one that never answers
            fails the start and keeps the name and conversation for the next
  mark      the board keeps no key file with the operator's mark for its
            agents and removes one an earlier board left, the agent's program
            is started with the variable that names it, a reply it posts with
            the board's key file leaves the lane free to start at once, and the
            facilitator command puts the mark on no call
  nine      nine projects' agents listen at once, and each answers its card
  chosen    a start that names no agent never tries one setup's answers say no
            to; the operator, when it starts, downloads the current copy of each
            agent answered yes whose pin is missing; a board with no answers that
            has run agents before is told which the person is signed in to, and
            that is recorded, with nothing asked; one that never has downloads
            nothing ahead; and a start of one that failed to download tries
            again

    python3 -B -m unittest tests/test_operator_autostart.py -v
"""

import asyncio
import calendar
import importlib.machinery
import importlib.util
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import board as wire  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
from scratch_board import WindowBoard, answering, until, untimed  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="autostart-logs-"))
FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")


def fake_intro(project, lane, name, day):
    """The first message the operator gives the scripted agent: its table entry names no cheaper model, so the line
    says so, and the worker its code name is shown with is on the model the agent lists, haiku."""
    return lanes.intro_text(project, lane, name, day, lanes.CHEAPER_NONE, ("haiku", "xhigh"))
MINUTE = 60.0
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_autostart", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
OPERATOR = {**CURL, "x-facilitator-nonce": "0123456789abcdef0123456789abcdef"}
PAGE_WRITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
              "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141", "origin": f"http://127.0.0.1:{S.PORT}"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, until_set=None):
    """One request through app: (status, answer). until_set, when given, holds the
    connection open until it is set, as a listener's long poll is held."""
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until_set is not None:
            await until_set.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


# ---- the board's rule ---------------------------------------------------------------------

class Wanted(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="autostart-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "autostart", "items": [
            {"id": "m1", "bucket": "meta", "title": "A question", "project": "demo"},
            {"id": "m2", "bucket": "meta", "title": "Another", "project": "other"},
            {"id": "m3", "bucket": "meta", "title": "On the server", "project": "lab"},
            {"id": "m4", "bucket": "meta", "title": "No words yet", "project": "demo"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now - 60 * MINUTE      # the board started a while ago
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._typed_at):
            kept.clear()
        S._folder_trouble.clear()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "Demo", "dir": "/home/you/demo"},
                                {"id": "other", "name": "Other", "dir": "/home/you/other"},
                                {"id": "lab", "name": "Lab", "dir": "/home/me/lab", "server": "lab"}]
        for lane in ("demo", "other", "lab"):
            S._register_lane(lane)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(lane, empty)
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._state["agents_since"] = time.time() - 60
        S._state["listeners"], S._state["ever_listened"] = {}, {}
        for folder in ("/home/you/demo", "/home/you/other"):     # trusted in the folder picker
            S._trust("", folder, "accepted")
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.clock.stop()
        self.paths.stop()
        S._folder_trouble.clear()
        S._lane_start = self.start
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._typed_at):
            kept.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def run_(self, coro):
        return asyncio.run(coro)

    def say(self, box, words=b"what do you think"):
        status, said = self.run_(ask(self.app, "POST", "/send", "box=" + box, words, PAGE_WRITE))
        self.assertEqual(status, 200, said)
        S._typed_at.clear()     # past the person's typing hold

    def wanted(self):
        with S._lock:
            return S._wanted_lanes()

    def lanes(self):
        return [w["lane"] for w in self.wanted()]

    def later(self, seconds):
        self.now += seconds

    def listen(self, lane, headers, keep_open=False, keep=None):
        """One listen call on the lane: (status, answer) of one that answers at
        once, or with keep_open, a coroutine runner that holds it open. keep is
        the receipt of the claim it names, if any."""
        query = "project=%s&timeout=0&agent=opus" % lane + ("&keep=" + keep if keep else "")

        async def listen():
            stays = asyncio.Event()
            return await ask(self.app, "GET", "/wait", query, headers=headers, until_set=stays)

        return self.run_(listen())

    # -- switch
    def test_the_board_has_no_switch_and_a_waiting_cards_lane_is_wanted(self):
        self.assertFalse(hasattr(S, "AUTOSTART"))
        self.say("m1")
        S._state["listeners"]["other"] = "operator"
        with S._lock:
            self.assertEqual([w["lane"] for w in S._wanted_lanes()], ["demo"])
            self.assertTrue(S._operator_holds("other", True))
            self.assertFalse(S._operator_holds("demo", True), "a lane the operator never listened on is kept alive")
        # the folders of this fixture are not on the disk, which the board's look at a wanted lane's folder
        # (the folder watch) would take for folders gone
        with mock.patch.object(S, "_folder_look", lambda only=None: False):
            self.assertEqual([w["lane"] for w in S._wanted_now()], ["demo"])

    # -- wanted
    def test_a_waiting_card_makes_its_lane_wanted_with_its_folder_and_project(self):
        self.assertEqual(self.wanted(), [])
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1", b"what do you think", PAGE_WRITE))
        self.assertEqual(status, 200)
        self.assertEqual(self.wanted(), [], "a card the person is still typing on was taken as waiting")
        S._typed_at.clear()
        came = S._box("m1")["pending"][-1]["ts"]
        self.assertEqual(self.wanted(), [{"lane": "demo", "folder": "/home/you/demo", "project": "Demo", "since": came,
                                          "trusted": True}])
        # a built-in lane sits in the checkout, and is named for itself
        S._state["boxes"].append({**S._box("m4"), "id": "m9", "project": "facilitator", "pending": []})
        self.say("m9")
        found = {w["lane"]: w for w in self.wanted()}
        self.assertEqual((found["facilitator"]["folder"], found["facilitator"]["project"]),
                         (str(S.CLONE), "facilitator"))

    def test_a_reminder_that_went_off_on_a_card_with_no_messages_makes_its_lane_wanted(self):
        box = S._box("m4")
        with S._lock:
            box.setdefault("reminder_pending", []).append(
                {"mid": 99, "id": "r1", "text": "Check the build", "line": "Reminder set by the agent, on time.",
                 "ts": time.time(), "reminder": {"id": "r1"}})
            S._state["inbox"].append("m4")
        self.assertEqual(box["pending"], [])
        self.assertEqual(self.lanes(), ["demo"])

    # -- not
    def test_no_lane_is_wanted_with_a_claim_held_or_a_listen_call_open(self):
        self.say("m1")
        self.assertEqual(self.lanes(), ["demo"])
        S._state["busy"]["demo"] = "m4"
        self.assertEqual(self.lanes(), [])
        S._state["busy"]["demo"] = None
        S._waiters["demo"] = 1
        self.assertEqual(self.lanes(), [])
        S._waiters["demo"] = 0
        self.assertEqual(self.lanes(), ["demo"])

    def test_cards_from_before_the_stamp_start_nothing_and_a_newer_message_does(self):
        self.say("m1")
        S._state["agents_since"] = time.time() + 5
        self.assertEqual(self.lanes(), [])
        with mock.patch.object(S.time, "time", return_value=time.time() + 10):
            self.say("m2")
        self.assertEqual(self.lanes(), ["other"])
        # the stamp is written once and kept: a board that has one keeps it, one with none gets now
        kept = S._state["agents_since"]
        S._migrate()
        self.assertEqual(S._state["agents_since"], kept)
        del S._state["agents_since"]
        S._migrate()
        self.assertAlmostEqual(S._state["agents_since"], time.time(), delta=5)

    def test_a_board_from_when_agents_in_a_terminal_worked_lanes_starts_its_stamp_afresh(self):
        # its stamp is from before, and cards waiting since then start no agent
        self.say("m1")
        del S._state["agents_since"]
        S._state["autostart_since"] = time.time() - 3 * 86400
        S._state["listeners"] = {"demo": "terminal", "other": "operator"}
        with mock.patch.object(S.time, "time", return_value=time.time() + 1):
            S._migrate()
        self.assertNotIn("autostart_since", S._state)
        self.assertEqual(S._state["listeners"], {"other": "operator"})
        self.assertEqual(self.lanes(), [], "a card left waiting from before started an agent")
        with mock.patch.object(S.time, "time", return_value=time.time() + 10):
            self.say("m1", b"and now")
        self.assertEqual(self.lanes(), ["demo"], "a lane whose last listener was in a terminal is not wanted")

    def test_a_project_on_a_paired_server_is_never_wanted(self):
        self.say("m3")
        self.assertEqual(self.lanes(), [])

    # -- operator
    def test_on_a_locked_board_only_the_operators_listen_is_let_through(self):
        self.say("m1")
        with mock.patch.object(S, "_board_lock", True), mock.patch.object(S, "_keyed", lambda scope: True):
            status, said = self.listen("demo", CURL)
            self.assertEqual((status, said), (403, {"error": S.OPERATOR_ONLY}))
            self.assertIsNone(S._state["busy"]["demo"], "a listen without the mark claimed the card")
            self.assertIn("m1", S._state["inbox"])
            self.assertEqual((S._waiters["demo"], S._state["listeners"], S._state["ever_listened"]), (0, {}, {}))
            status, claim = self.listen("demo", OPERATOR)
            self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        self.assertEqual(S._state["listeners"], {"demo": "operator"})

    def test_a_key_file_with_the_mark_an_earlier_board_left_is_removed_at_the_start(self):
        held = {name: self.dir / name for name in ("agent.key", "agent.curl", "operator-agent.curl", "window-keys.json")}
        held["operator-agent.curl"].write_text('header = "Authorization: Bearer %s"\nheader = "X-Facilitator-Nonce: %s"\n'
                                               % ("k" * 43, "0" * 32))
        with mock.patch.multiple(S, AGENT_KEY_PATH=held["agent.key"], AGENT_CURL_PATH=held["agent.curl"],
                                 OLD_OPERATOR_CURL_PATH=held["operator-agent.curl"],
                                 WINDOW_KEYS_PATH=held["window-keys.json"], _board_lock=S._board_lock,
                                 _agent_key=S._agent_key, _window_keys=S._window_keys):
            S._lock_up()
        self.assertFalse(held["operator-agent.curl"].exists())
        self.assertTrue(held["agent.curl"].exists())

    def test_the_operators_listen_keeps_the_claim_it_names_and_no_other(self):
        self.say("m1")
        status, claim = self.listen("demo", OPERATOR)
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, _ = self.run_(ask(self.app, "POST", "/ack", "project=demo&token=" + claim["ack"], headers=OPERATOR))
        self.assertEqual(status, 200)
        S._state["busy_ts"]["demo"] = time.time() - 16 * MINUTE                    # the turn has run 16 minutes
        self.assertEqual(self.listen("demo", OPERATOR, keep=claim["ack"]), (200, {"idle": True}))
        self.later(S.LISTENER_TOUCH - 1)
        with S._lock:
            S._wait_poll("facilitator")         # the steal-back, as any listen call makes it
        self.assertEqual(S._state["busy"]["demo"], "m1", "the claim the operator's listen named was taken back")
        # one that names another receipt keeps nothing, and once none names it the claim is taken back
        self.assertEqual(self.listen("demo", OPERATOR, keep="0123456789ab"), (200, {"idle": True}))
        self.later(2)
        with S._lock:
            S._wait_poll("facilitator")
        self.assertIsNone(S._state["busy"]["demo"])
        self.assertIn("m1", S._state["inbox"])

    def test_the_operators_listen_with_no_name_clears_the_lanes_name(self):
        S._wait_enter("demo", "opus")
        S._wait_leave("demo")
        self.assertEqual(S._agent_names["demo"], "opus")
        S._wait_enter("demo", None, None, True)
        S._wait_leave("demo", None)
        self.assertIsNone(S._agent_names["demo"])
        # a listen without the mark (only a test's copy of the board without the lock takes one)
        # that gives no name leaves the one given before
        S._wait_enter("demo", "haiku", None, True)
        S._wait_enter("demo", None)
        self.assertEqual(S._agent_names["demo"], "haiku")

    # -- routes and slots
    def test_the_routes_that_started_and_stopped_an_agent_are_gone(self):
        for path in ("/orchestrator/start", "/orchestrator/stop"):
            with self.subTest(path):
                status, _ = self.run_(ask(self.app, "POST", path, "project=demo",
                                          json.dumps({"agent": "claude", "model": "opus"}).encode(), PAGE_WRITE))
                self.assertEqual(status, 404)
        self.assertFalse(hasattr(S, "ORCHESTRATOR_WHO"))
        self.assertFalse(hasattr(operator_link, "MAC_OPS"))
        self.assertFalse(hasattr(operator_link.Remote, "ask_mac"))

    def test_more_than_eight_listen_calls_are_held_at_once(self):
        self.assertEqual(S.WAIT_SLOTS, 32)
        names = ["lane-%d" % i for i in range(12)]
        S._state["projects"] += [{"id": n, "name": n, "dir": "/home/you/" + n} for n in names]
        for n in names:
            S._register_lane(n)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(n, empty)

        async def all_at_once():
            done = asyncio.Event()
            calls = [asyncio.ensure_future(ask(self.app, "GET", "/wait", "project=%s&timeout=30&agent=opus" % n,
                                               headers=OPERATOR, until_set=done)) for n in names]
            while sum(S._waiters.get(n, 0) for n in names) < len(names) and not any(c.done() for c in calls):
                await asyncio.sleep(0.01)
            held = sum(S._waiters.get(n, 0) for n in names)
            done.set()
            answers = await asyncio.gather(*calls)
            return held, answers

        held, answers = self.run_(all_at_once())
        self.assertEqual(held, len(names))
        self.assertNotIn(503, [status for status, _ in answers])

    def _lanes(self, count):
        names = ["lane-%d" % i for i in range(count)]
        S._state["projects"] += [{"id": n, "name": n, "dir": "/home/you/" + n} for n in names]
        for n in names:
            S._register_lane(n)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(n, empty)
        return names

    def _hold(self, plan):
        """plan: list of project names, one listen call each, all opened together; the answers
        that came at once (503s) and the number of seats held, before the rest are let go."""
        async def go():
            done = asyncio.Event()
            calls = [asyncio.ensure_future(ask(self.app, "GET", "/wait", "project=%s&timeout=30&agent=opus" % n,
                                               headers=OPERATOR, until_set=done)) for n in plan]
            for _ in range(200):
                await asyncio.sleep(0.01)
                if S._waits_open + sum(c.done() for c in calls) >= len(plan):
                    break
            held = S._waits_open
            refused = [i for i, c in enumerate(calls) if c.done() and c.result()[0] == 503]
            done.set()
            await asyncio.gather(*calls)
            return held, refused
        return self.run_(go())

    def test_a_third_listen_on_one_project_is_refused_while_another_project_still_gets_a_seat(self):
        a, b = self._lanes(2)
        held, refused = self._hold([a, a, a, b])
        self.assertEqual(S.WAITS_PER_PROJECT, 2)
        self.assertEqual(refused, [2])          # only the third listen on a
        self.assertEqual(held, 3)               # two on a, one on b
        self.assertEqual(S._waits_by_project, {})    # every seat given back

    def test_the_shared_limit_still_refuses_above_its_number(self):
        names = self._lanes(8)
        with mock.patch.object(S, "WAIT_SLOTS", 3):
            with mock.patch.object(S, "_wait_slots", lambda: 3):
                held, refused = self._hold(names[:5])
        self.assertEqual(held, 3)
        self.assertEqual(len(refused), 2)

    def test_a_refused_listen_changes_nothing_and_every_end_gives_the_seat_back(self):
        (lane,) = self._lanes(1)
        seats = lambda: (S._waits_open, dict(S._waits_by_project))

        async def refused_while_two_are_held():
            done = asyncio.Event()
            calls = [asyncio.ensure_future(ask(self.app, "GET", "/wait", "project=%s&timeout=30&agent=opus" % lane,
                                               headers=OPERATOR, until_set=done)) for _ in range(2)]
            while S._waiters.get(lane, 0) < 2 and not any(c.done() for c in calls):
                await asyncio.sleep(0.01)
            self.now += 5       # a listen that was heard would move the lane's clock
            lane_state = lambda: (S._waiters.get(lane), S._lane_heard.get(lane), S._agent_names.get(lane),
                                  dict(S._keepers.get(lane, {})), dict(S._state["listeners"]),
                                  dict(S._state["ever_listened"]), seats())
            before = lane_state()
            third = await ask(self.app, "GET", "/wait", "project=%s&timeout=30&agent=someone&keep=r1" % lane,
                              headers=OPERATOR)
            after = lane_state()
            done.set()
            await asyncio.gather(*calls)
            return third, before, after

        third, before, after = self.run_(refused_while_two_are_held())
        self.assertEqual(third, (503, {"error": "too many listeners waiting"}))
        self.assertEqual(after, before)
        self.assertEqual(seats(), (0, {}))

        def save_failed(*_):
            raise S.SaveFailed("the disk is full")

        def broke(*_):
            raise ValueError("broke")

        for why, name, fn in (("the first save failed", "_wait_enter", save_failed),
                              ("a claim's save failed", "_wait_poll", save_failed),
                              ("a claim broke", "_wait_poll", broke)):
            with self.subTest(why), mock.patch.object(S, name, fn):
                try:
                    self.run_(ask(self.app, "GET", "/wait", "project=%s&timeout=30&agent=opus" % lane,
                                  headers=OPERATOR, until_set=asyncio.Event()))
                except ValueError:
                    pass
                self.assertEqual(seats(), (0, {}))

        async def runs_out():
            return await ask(self.app, "GET", "/wait", "project=%s&timeout=0&agent=opus" % lane,
                             headers=OPERATOR, until_set=asyncio.Event())

        self.assertEqual(self.run_(runs_out()), (200, {"idle": True}))
        self.assertEqual(seats(), (0, {}))

    def test_the_shared_limit_grows_with_the_number_of_projects(self):
        self.assertEqual(S._wait_slots(), max(32, 2 * len(S.LANES) + 8))
        self._lanes(40)
        self.assertEqual(S._wait_slots(), 2 * len(S.LANES) + 8)
        self.assertGreater(S._wait_slots(), 32)
        self.assertGreaterEqual(S._wait_slots(), S.WAITS_PER_PROJECT * len(S.LANES))


class NotFound(unittest.TestCase):
    def test_only_the_agents_resource_not_found_says_it_no_longer_knows_a_conversation(self):
        self.assertTrue(acp.not_found(acp.AcpError("the agent refused: Resource not found", code=acp.NOT_FOUND)))
        for problem in (acp.AcpError("the agent refused: Internal error", code=-32603),
                        acp.AcpError("the agent did not answer session/resume within 120 seconds"),
                        acp.AcpClosed("the agent's program ended (exit 1)"), ValueError("other")):
            with self.subTest(problem=str(problem)):
                self.assertFalse(acp.not_found(problem))


class Chosen(unittest.TestCase):
    """Setup's answers, and the copies the operator finishes, with a stand-in for the download."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="autostart-chosen-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.package = self.root / "package"
        self.package.mkdir()
        (self.root / "operator").mkdir()
        (self.package / "package.json").write_text("{}")
        (self.package / "package-lock.json").write_text('{"lockfileVersion": 3}')
        entry = {"node": 22, "package": str(self.package), "program": "node_modules/x/index.js"}
        self.table = {"claude": dict(entry, label="Claude Code"), "codex": dict(entry, label="Codex")}
        self.notes, self.fetched, self.fail = [], [], False
        self.lanes = lanes.Lanes(self.root / "operator", "http://127.0.0.1:9", self.root / "agent.key",
                                 table=self.table, home=str(self.root), note=self.notes.append)

        def fake(source, target, machine=None, registry=None, seconds=0, progress=None):
            self.fetched.append(Path(target).parent.name)
            if self.fail:
                raise agents.fetch.FetchError("it was cut off")
            (Path(target) / "node_modules/x").mkdir(parents=True)
            (Path(target) / "node_modules/x/index.js").write_text("//")

        patch = mock.patch.object(agents.fetch, "install_pin", side_effect=fake)
        patch.start()
        self.addCleanup(patch.stop)

    def answer(self, claude, codex):
        agents.write_chosen(self.root / "operator", {"claude": claude, "codex": codex})

    def test_a_start_that_names_no_agent_never_tries_one_answered_no(self):
        self.answer(False, True)
        tried = []

        def refuse(name, *args, **kwargs):
            tried.append(name)
            raise agents.AgentUnavailable("%s cannot start" % name, "sign-in")

        with mock.patch.object(agents, "launch_from", side_effect=refuse):
            with self.assertRaisesRegex(lanes.Refusal, r"^codex cannot start$"):
                self.lanes.start("work", "", "", "", str(self.root), "Work")
        self.assertEqual(tried, ["codex"])

    def test_the_operator_downloads_the_missing_copy_of_each_agent_answered_yes(self):
        self.answer(True, False)
        self.lanes.finish_installs().join(20)
        self.assertEqual(self.fetched, ["claude"])
        self.assertEqual(self.notes, ["downloaded the current copy of claude"])
        self.fetched.clear()
        self.lanes.finish_installs().join(20)       # already there: nothing more
        self.assertEqual(self.fetched, [])

    def test_with_no_answers_and_no_agent_ever_run_nothing_is_downloaded_ahead(self):
        self.lanes.finish_installs().join(20)
        self.assertEqual((self.fetched, self.notes), ([], []))

    def test_with_no_answers_and_agents_run_before_the_signed_in_ones_are_recorded_and_nothing_is_asked(self):
        self.table["claude"]["claude_code"] = "node_modules/x/claude"
        self.table["codex"]["codex_native"] = "node_modules/x/codex"
        self.lanes.record.put({"lane": "old", "state": "off", "working": []})       # it has run agents
        asked = []

        def claude(program, *args, **kwargs):
            asked.append(str(program))
            return None

        def codex(program, *args, **kwargs):
            asked.append(str(program))
            return "Codex is not signed in on this machine."

        with mock.patch.object(agents, "persons_own", side_effect=lambda name, env=None: Path("/own") / name), \
                mock.patch.object(agents, "read_sign_in", side_effect=claude), \
                mock.patch.object(agents, "read_codex_sign_in", side_effect=codex):
            self.lanes.finish_installs().join(20)
        self.assertEqual(agents.chosen(self.root / "operator"), {"claude": True, "codex": False})
        self.assertEqual(self.notes[0], "recorded the agents this person is signed in to: claude")
        self.assertEqual(asked, ["/own/claude", "/own/codex"])      # the persons' own programs were asked
        self.assertEqual(self.fetched, ["claude"])      # only the one they use was downloaded

    def test_setup_answering_meanwhile_is_not_overwritten(self):
        self.lanes.record.put({"lane": "old", "state": "off", "working": []})
        with mock.patch.object(agents, "detect", side_effect=lambda *a, **k: (
                agents.write_chosen(self.root / "operator", {"claude": False, "codex": True}),
                {"claude": True, "codex": True})[1]):
            self.lanes.finish_installs().join(20)
        self.assertEqual(agents.chosen(self.root / "operator"), {"claude": False, "codex": True})

    def test_a_download_that_fails_is_logged_and_the_next_start_tries_again(self):
        self.answer(True, True)
        self.fail = True
        self.lanes.finish_installs().join(20)
        self.assertEqual(self.fetched, ["claude", "codex"])
        self.assertEqual(self.notes, ["could not download the current copy of claude: Facilitator's copy of Claude "
                                      "Code could not be downloaded: it was cut off.",
                                      "could not download the current copy of codex: Facilitator's copy of Codex "
                                      "could not be downloaded: it was cut off."])
        self.fail = False
        self.fetched.clear()
        where = agents.install("claude", self.table["claude"], self.root / "operator")       # what a start does
        self.assertEqual(self.fetched, ["claude"])
        self.assertTrue((where / "node_modules/x/index.js").is_file())

    def test_the_operator_starts_the_downloads_when_it_runs(self):
        self.answer(True, False)
        stop = threading.Event()
        rec = {"mac": True, "home": str(self.root), "board": "http://127.0.0.1:9", "key": "k"}
        with mock.patch.object(agent_operator, "take_lock", return_value=os.open(os.devnull, os.O_RDONLY)), \
                mock.patch.object(agent_operator, "poll_loop",
                                    side_effect=lambda *a: until(lambda: self.fetched == ["claude"], 20) and 0), \
                mock.patch.object(agent_operator, "write_state"), mock.patch.object(agent_operator, "note"):
            agent_operator.run(rec, lanes=self.lanes, stopping=stop)
        self.assertEqual(self.fetched, ["claude"])


class Nudge(unittest.TestCase):
    """The board's side of the wake, without a board running."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="autostart-nudge-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.remote = operator_link.Remote(self.root / "data", self.root)

    def test_a_nudge_sends_the_held_poll_home_and_the_next_one_when_none_is_held(self):
        async def held_then_nudged():
            gone = asyncio.Event()
            began = time.monotonic()
            poll = asyncio.ensure_future(self.remote.poll_mac([], gone, hold=10))
            await asyncio.sleep(0.2)
            self.assertFalse(poll.done())
            self.remote.nudge_mac()
            asks = await asyncio.wait_for(poll, 5)
            took = time.monotonic() - began
            # nudged with no poll held: the next one goes home at once, and the one after it is held
            self.remote.nudge_mac()
            began = time.monotonic()
            await self.remote.poll_mac([], gone, hold=10)
            soon = time.monotonic() - began
            began = time.monotonic()
            await self.remote.poll_mac([], gone, hold=0.5)
            return asks, took, soon, time.monotonic() - began

        asks, took, soon, held = asyncio.run(held_then_nudged())
        self.assertEqual(asks, [])
        self.assertLess(took, 2)
        self.assertLess(soon, 1)
        self.assertGreaterEqual(held, 0.4)


# ---- the operator against a scratch board -------------------------------------------------

class Autostart(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-autostart-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            (cls.board.home / "outside").mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            cls.table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE], "env": {}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append, agent="fake", model="haiku")
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                         cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.this_mac()["operator"]["connected"], 30), "the operator did not connect"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(30)
        agent_operator.FOLDER = None
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    @classmethod
    def this_mac(cls):
        status, said = cls.board.call("GET", "/machines")
        return next(m for m in said["machines"] if m["id"] == "this") if status == 200 else {"operator": {}}

    # -- helpers
    def setUp(self):
        # the date code in an agent's name reads the local day: fix the zone, so a clock fixed at a moment gives one date
        zone = mock.patch.object(lanes, "local_time", time.gmtime)
        zone.start()
        self.addCleanup(zone.stop)
        self.table["fake"].update(program=sys.executable, args=[FAKE], env={})
        self.table["fake"].pop("background_subagents", None)
        self.prompts = self.root / ("prompts-%s.log" % secrets.token_hex(3))
        self.log = self.root / ("agent-%s.log" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log))

    def use_env(self, **env):
        self.table["fake"]["env"] = {**self.table["fake"]["env"], **env}

    def lane(self, name, inside=True, trusted=True):
        """A project on a new folder, made as the folder picker makes one: its
        folder trusted first (POST /trust), unless trusted is False."""
        folder = (self.allowed if inside else self.board.home / "outside") / name
        folder.mkdir(exist_ok=True)
        if trusted:
            status, said = self.board.call("POST", "/trust", str(folder), page=True)
            self.assertEqual(status, 200, said)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        self.addCleanup(self.stop_quietly, made["id"])
        return made["id"]

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40, other_than=None):
        return until(lambda: (lambda r: r if r and r != other_than else None)(self.board.card(card).get("reply")),
                     seconds)

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [untimed(json.loads(line)["prompt"]) for line in self.prompts.read_text().splitlines()]

    def entry(self, lane):
        try:
            found = json.loads((self.folder / "agents.json").read_text())["agents"]
        except (OSError, ValueError):
            return None
        return next((e for e in found if e["lane"] == lane), None)

    def agent_rows(self, card):
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"]

    def picked_up(self):
        if not self.log.exists():
            return []
        return [json.loads(line)["picked_up"] for line in self.log.read_text().splitlines() if "picked_up" in line]

    # -- answer
    def test_a_proven_poll_is_answered_with_the_wanted_lanes_and_an_unproven_one_with_none(self):
        lane = self.lane("answered")
        self.lanes._held_off[lane] = time.time() + 3600      # this operator leaves it be, for the look below
        card = self.say(lane, "Waits", "nobody starts this one")
        secret = (self.folder / wire.KEY_FILE).read_text().strip()
        status, said, sealed = wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret, None, {"answers": []}, 30)
        self.assertEqual((status, sealed), (401, True))
        self.assertNotIn("wanted", said or {})
        found = until(lambda: next((w for w in self.poll(secret) if w["lane"] == lane), None), 10)
        self.assertEqual(found, {"lane": lane, "folder": str((self.allowed / "answered").resolve()),
                                 "project": "answered", "since": found["since"], "trusted": True})
        self.assertFalse(self.board.card(card).get("reply"))
        del self.lanes._held_off[lane]
        self.assertTrue(self.reply_of(card), "the card was not answered once the operator could start its agent")

    def poll(self, secret):
        status, said, _ = wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret, None, {"answers": []}, 30)
        status, said, sealed = wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret, said["challenge"],
                                                {"answers": [], "version": agent_operator.VERSION}, 30)
        self.assertEqual((status, sealed), (200, True))
        return said["wanted"]

    # -- card
    def test_a_card_starts_the_agent_at_once_which_is_told_what_it_is_on_top_of_it(self):
        lane = self.lane("by-card")
        began = time.monotonic()
        with mock.patch.object(lanes, "now", lambda: FIXED + 0.7):
            card = self.say(lane, "First", "words of the first card")
            self.assertTrue(until(lambda: self.prompts_seen(), 15), "the agent was not started")
        took = time.monotonic() - began
        # the board woke the operator's held poll (held 10 seconds otherwise), past the typing hold
        self.assertLess(took, 8)
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        told = self.prompts_seen()
        self.assertEqual(len(told), 1, "what the agent is went in a turn of its own")
        intro = fake_intro("by-card", lane, "haiku-default-irm-06-1", "irm-06")
        # the project has no lessons file yet, which the first message says, between what the agent is and the card
        none = cards.lessons_standing(os.path.join(self.lanes._running[lane].handoffs, lanes.LESSONS), None, 0)
        self.assertEqual(told[0], intro + "\n\n" + none + "\n\nCard %s: First\n\nMessage from the person:\nwords of "
                         "the first card" % card)
        self.assertIn("You never listen to the board", told[0])
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["agent"], entry["state"], entry["model"], entry["mode"],
                          entry["introduced"], entry["started"]),
                         ("haiku-default-irm-06-1", "fake", "running", "Haiku", "auto", True, FIXED))
        self.assertEqual(self.board.card(card)["agent"], "haiku-default-irm-06-1")
        # the next card goes to the same agent, with nothing on top (the same day: a later one is told its date code)
        with mock.patch.object(lanes, "now", lambda: FIXED + 60):
            second = self.say(lane, "Second", "words of the second card")
            self.assertEqual(self.reply_of(second), "ECHO: words of the second card")
        self.assertEqual(self.prompts_seen()[1], "Card %s: Second\n\nMessage from the person:\nwords of the second card"
                         % second)
        self.assertEqual(len([n for n in self.notes if "started an agent (fake, lane %s," % lane in n]), 1)

    def test_a_slow_first_start_is_one_start_however_many_cards_and_polls_come(self):
        lane = self.lane("slow")
        self.use_env(FAKE_ACP_SLOW="6")
        cards_made = [self.say(lane, "Card %d" % i, "words %d" % i) for i in range(3)]
        for card in cards_made:
            self.assertTrue(self.reply_of(card, 60), "a card was left unanswered after a slow start")
        self.assertEqual(len([n for n in self.notes if "started an agent (fake, lane %s," % lane in n]), 1)
        self.assertFalse([n for n in self.notes if "lane %s" % lane in n and "did not start" in n])

    # -- again
    def test_the_next_card_after_a_stop_picks_the_same_conversation_up_with_the_same_name(self):
        lane = self.lane("again")
        self.use_env(FAKE_ACP_WAY="resume")
        first = self.say(lane, "First", "remember the word plum")
        self.assertEqual(self.reply_of(first), "ECHO: remember the word plum")
        name, session = self.entry(lane)["name"], self.entry(lane)["session"]
        self.lanes.stop(lane)
        self.assertEqual(self.entry(lane)["state"], "stopped")
        second = self.say(lane, "Second", "what was the word")
        self.assertEqual(self.reply_of(second), "ECHO: what was the word")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["name"], entry["session"], entry["cards"]),
                         ("running", name, session, [first, second]))
        self.assertEqual([(p["how"], p["sessionId"]) for p in self.picked_up()], [("resume", session)])
        self.assertEqual(self.prompts_seen()[-1], "Card %s: Second\n\nMessage from the person:\nwhat was the word"
                         % second)

    def test_an_agent_that_no_longer_knows_its_conversation_gets_a_new_one_with_a_new_name(self):
        lane = self.lane("forgot")
        self.use_env(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes, "now", lambda: FIXED - 86400):        # Nov 5: irm05
            first = self.say(lane, "First", "hello there")
            self.assertTrue(self.reply_of(first))
        self.assertEqual(self.entry(lane)["name"], "haiku-default-irm-05-1")
        self.lanes.stop(lane)
        # the record names a conversation the agent never had
        self.lanes.record.update(lane, session="a-conversation-it-forgot")
        with mock.patch.object(lanes, "now", lambda: FIXED):
            second = self.say(lane, "Second", "are you there")
            self.assertEqual(self.reply_of(second), "ECHO: are you there")
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["names"], entry["session"], entry["state"]),
                         ("haiku-default-irm-06-1", ["haiku-default-irm-05-1", "haiku-default-irm-06-1"], "fake-session-1", "running"))
        self.assertTrue(self.prompts_seen()[-1].startswith(fake_intro("forgot", lane, "haiku-default-irm-06-1", "irm-06")))
        self.assertTrue([n for n in self.notes if "no longer knows its conversation" in n and lane in n])

    # -- reminder
    def test_a_reminder_going_off_on_a_project_with_no_agent_starts_it_and_is_answered(self):
        lane = self.lane("reminded")
        card = self.board.new_card(lane, "Remind me")
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3))
        status, said = self.board.call("POST", "/schedule?box=" + card, json.dumps({"text": "Check the build", "at": at}))
        self.assertEqual(status, 200, said)
        self.assertEqual(self.prompts_seen(), [])
        # the board looks at its schedules every 30 seconds
        reply = self.reply_of(card, 60)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        told = self.prompts_seen()
        self.assertEqual(len(told), 1)
        self.assertIn("Card %s: Remind me\n\nReminder from the board, not the person's words:" % card, told[0])
        self.assertIn("\nCheck the build\n", told[0])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))

    # -- failed
    def test_a_start_that_fails_answers_one_card_and_tries_again_on_a_newer_message(self):
        lane = self.lane("broken")
        self.table["fake"]["args"] = ["-c", "import sys; sys.stderr.write('no luck'); sys.exit(3)"]
        card = self.say(lane, "Will not start", "anyone there")
        reply = self.reply_of(card, 30)
        self.assertTrue(reply and reply.startswith("The fake agent did not start: the agent's program ended"), reply)
        self.assertTrue(reply.endswith("\n\n" + cards.START_AGAIN), reply)
        self.assertFalse(self.board.card(card).get("agent"), "the reply was credited to an agent")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))

        def tries():
            return len([n for n in self.notes if "did not start an agent (lane %s)" % lane in n])

        self.assertEqual(tries(), 1)
        # a second card is newer than what waited at the failed start, so it is tried, and answered the same way
        other = self.say(lane, "Still nothing", "hello")
        self.assertTrue(self.reply_of(other, 30))
        self.assertEqual(tries(), 2)
        time.sleep(12)          # past the board's next answers: nothing newer came, so nothing more is tried
        self.assertEqual(tries(), 2)
        self.assertEqual(self.agent_rows(card), [reply])
        self.assertIsNone(self.entry(lane))
        # once it can start, the next message starts it
        self.table["fake"]["args"] = [FAKE]
        self.board.say(card, "and now")
        self.assertEqual(self.reply_of(card, 30, other_than=reply), "ECHO: and now")

    def test_a_folder_outside_the_home_folder_is_refused_on_the_card(self):
        lane = self.lane("away", inside=False)
        card = self.say(lane, "Outside", "start please")
        reply = self.reply_of(card, 30)
        folder = next(p["dir"] for p in self.board.state()["projects"] if p["id"] == lane)
        self.assertEqual(reply, cards.plain(cards.START_FOLDER % (folder, "outside the home folder")))
        self.assertEqual(self.prompts_seen(), [])

    # -- trust
    def test_a_folder_the_board_does_not_trust_starts_no_agent_until_the_person_trusts_it(self):
        lane = self.lane("untrusted", trusted=False)
        folder = next(p["dir"] for p in self.board.state()["projects"] if p["id"] == lane)
        card = self.say(lane, "Waits", "start please")
        said = "did not start an agent (lane %s): the board does not trust the project's folder" % lane
        self.assertTrue(until(lambda: said in self.notes, 15), self.notes)
        time.sleep(2)       # polls come and go meanwhile
        self.assertEqual(self.notes.count(said), 1, "said more than once for what waits")
        self.assertEqual(self.prompts_seen(), [])
        self.assertIsNone(self.entry(lane))
        self.assertFalse(self.board.card(card).get("reply"), "something was posted on the card")
        self.assertFalse(self.board.holds_claim(lane), "the operator took the card")
        # the person trusts the folder in the picker; the next message starts the agent
        status, trusted = self.board.call("POST", "/trust", folder, page=True)
        self.assertEqual((status, trusted), (200, {"ok": True, "path": folder}))
        self.board.say(card, "and now")
        self.assertTrue(until(lambda: self.prompts_seen(), 15), "the agent was not started once the folder was trusted")
        self.assertTrue(self.reply_of(card), "the card was not answered")

    # -- an agent whose program stops on a card, and a card the agent keeps failing on
    def crashes(self, card):
        return [c for c in self.board.state().get("crashes") or [] if c["box"] == card]

    def test_a_crash_starts_the_agent_again_at_once_and_hands_the_card_straight_back(self):
        once = self.root / ("crashed-%s" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1", FAKE_ACP_CRASH_ONCE=str(once),
                     FAKE_ACP_CRASH_SUBAGENT="1")
        # as the Claude agent's entry: its sessions ask for Claude Code's own messages, which name each subagent
        self.table["fake"]["background_subagents"] = True
        lane = self.lane("crash-once")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        name, session = self.entry(lane)["name"], self.entry(lane)["session"]
        card = self.say(lane, "Breaks once", "please crash here")
        began = time.monotonic()
        # answered by the agent started again, well inside the board's 15 minutes, on the same conversation
        reply = self.reply_of(card, 40)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        self.assertLess(time.monotonic() - began, 60)
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["name"], entry["session"]), ("running", name, session))
        self.assertIsNone(entry.get("crash"))
        self.assertIsNone(entry.get("failures"), "the turn that went through did not clear the count")
        # the card came back with what happened and the subagent that stopped with it
        told = self.prompts_seen()[-1]
        self.assertTrue(told.startswith("Card %s: Breaks once" % card), told)
        self.assertIn("Your last turn on this card ended because the agent's program stopped (exit 1: Error: the "
                      "fake agent broke). Check what you already did", told)
        self.assertIn("These workers were running when it stopped, and stopped with it:\n\n"
                      "- Check the docs (agent ID asub1)\n\n", told)
        # the workers' words name what stopped them, the program, never "Facilitator quit"
        self.assertTrue(told.endswith(cards._worker_rules("claude", "the agent's program stopped (exit 1: Error: the "
                                                                   "fake agent broke)")), told)
        self.assertNotIn("Facilitator quit", told)
        self.assertEqual([p["sessionId"] for p in self.picked_up()], [session], "not picked up again once")
        # the pop-up, the moment it was confirmed
        [notice] = self.crashes(card)
        self.assertTrue(notice["restartable"])
        self.assertEqual(notice["text"], 'Your agent for crash-once stopped unexpectedly while working on "Breaks once". '
                                         "Facilitator is restarting it, and it will pick up where it left off. You "
                                         "don't need to do anything.")
        self.assertIn("Error: the fake agent broke", notice["report"]["lines"])

    def test_a_crash_while_the_lane_is_starting_is_told_at_once_and_restarted_once_the_start_ends(self):
        once = self.root / ("crashed-%s" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1", FAKE_ACP_CRASH_ONCE=str(once))
        lane = self.lane("crash-starting")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        session = self.entry(lane)["session"]
        with self.lanes._lock:
            self.lanes._starting.add(lane)      # a start is in progress on the lane
        card = self.say(lane, "Breaks once", "please crash here")
        self.assertTrue(until(lambda: self.crashes(card), 30), "no pop-up while the start was in progress")
        self.assertTrue(self.crashes(card)[0]["restartable"])
        time.sleep(2)
        self.assertEqual(self.entry(lane)["state"], "failed", "started again before the start in progress ended")
        self.assertFalse(self.board.card(card).get("reply"))
        with self.lanes._lock:
            self.lanes._starting.discard(lane)      # the start ends
        reply = self.reply_of(card, 40)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["session"]), ("running", session))
        self.assertEqual(len(self.crashes(card)), 1, "told again once restarted")

    def test_a_program_that_is_gone_when_the_person_stops_its_turn_is_a_crash(self):
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        lane = self.lane("crash-on-stop")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Stalls", "stall here")
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 2, 30), self.prompts_seen())
        mine = self.lanes._running[lane]
        # the program ended as the stop reached it
        with mock.patch.object(mine.client, "cancel", side_effect=acp.AcpClosed("the agent's program ended (exit 1)")):
            mine._stop(None)
        self.assertTrue(until(lambda: self.crashes(card), 30), "a crash on a stop was not told")
        self.assertTrue(self.crashes(card)[0]["restartable"])
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 3, 30), "not started again and handed the card")
        self.assertIn("Your last turn on this card ended because the agent's program stopped", self.prompts_seen()[-1])

    def test_a_second_crash_on_the_card_answers_it_with_what_it_wrote_and_waits_for_newer(self):
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1")
        lane = self.lane("crashing")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Breaks it", "please crash here")
        # started again at once and handed the card, which it breaks on again: the second time gives up on it
        self.assertEqual(self.reply_of(card, 40), "Partial words.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["failures"]), ("failed", {"card": card, "count": 2}))
        self.assertTrue([n for n in self.notes if "failed 2 times on the same card (lane %s)" % lane in n])
        # the later notice replaced the first one, which "restarting" it made untrue
        [notice] = self.crashes(card)
        self.assertFalse(notice["restartable"])
        self.assertEqual(notice["text"], "Your agent for crashing stopped and couldn't be restarted: it stopped a "
                                         'second time while working on "Breaks it". Send a new message on the '
                                         "card, and Facilitator will start it again.")

        def starts(how):
            return len([n for n in self.notes if "lane %s" % lane in n and how in n])

        self.assertEqual(starts("reloaded an agent"), 1, "started again more than once")
        time.sleep(12)          # past the board's next answers: nothing newer came, so nothing is started
        self.assertEqual(starts("picked an agent's conversation"), 0)
        self.board.say(fine, "are you back")
        self.assertEqual(self.reply_of(fine, 30, other_than="ECHO: hello"), "ECHO: are you back")
        self.assertEqual(starts("picked an agent's conversation"), 1)

    def test_an_agent_that_cannot_be_started_again_says_why_on_the_card_and_in_the_pop_up(self):
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1")
        lane = self.lane("crash-for-good")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        # its program is gone once it runs: the start after the crash cannot run it
        self.table["fake"]["program"] = str(self.root / "no-such-program")
        card = self.say(lane, "Breaks it", "please crash here")
        reply = self.reply_of(card, 40)
        said = "The fake agent is not installed here: %s is missing." % self.table["fake"]["program"]
        # the card shows the reason with its markdown escaped (cards.plain, as for an underscore in the folder's
        # random name); the report holds the raw words
        self.assertEqual(reply, cards.plain(said))
        self.assertEqual(self.board.card(card).get("replyReport"), {"step": "agent start: other", "error": said})
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        [notice] = self.crashes(card)      # replacing the "restarting" notice that came first
        self.assertFalse(notice["restartable"])
        self.assertEqual(notice["text"], "Your agent for crash-for-good stopped and couldn't be restarted: the "
                                         "agent's program won't start. Send a new message on the card, and "
                                         "Facilitator will try to start it again.")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry.get("working"), entry.get("crash")), ("failed", [], None))

    def test_a_new_conversation_keeps_the_failures_counted_on_a_card(self):
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1")
        lane = self.lane("crashing-forgot")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        self.lanes.stop(lane)
        card = self.board.new_card(lane, "Breaks it")
        # the agent failed on the card once, and no longer knows its conversation
        self.lanes.record.update(lane, session="a-conversation-it-forgot", failures={"card": card, "count": 1})
        self.board.say(card, "please crash here")
        self.assertEqual(self.reply_of(card, 30), "Partial words.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertTrue([n for n in self.notes if "no longer knows its conversation" in n and lane in n])
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["failures"]), ("failed", {"card": card, "count": 2}))

    # -- a turn that failed because the network dropped, and any other failure the agent answers a turn with
    def failing_turn(self, kind, left, server=None):
        """The agent's next `left` prompts that hold "fail here" are answered with this kind of error (the
        fake agent's FAKE_ACP_TURN_ERROR); its entry says it is a Claude agent and names server, a local
        (host, port), as its own server."""
        trouble = self.root / ("turn-error-%s.json" % secrets.token_hex(3))
        trouble.write_text(json.dumps({"left": left, "kind": kind}))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_TURN_ERROR=str(trouble))
        self.table["fake"]["limit_error"] = "claude"
        self.addCleanup(self.table["fake"].pop, "limit_error", None)
        if server is not None:
            self.table["fake"]["server"] = server
            self.addCleanup(self.table["fake"].pop, "server", None)
        quick = mock.patch.object(lanes, "BACKOFF", (0.2,))
        quick.start()
        self.addCleanup(quick.stop)

    def local_port(self, listening):
        """A port of this machine, with something answering on it when listening (scratch_board.answering), else one
        nothing listens on."""
        if listening:
            port, stop = answering()
            self.addCleanup(stop)
            return port
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        return port

    def test_a_turn_cut_off_by_a_network_drop_is_sent_again_when_the_connection_is_back(self):
        port = self.local_port(False)
        self.failing_turn("network", 1, ("127.0.0.1", port))
        lane = self.lane("net-drop")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Cut off", "please fail here")
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 2, 20), self.prompts_seen())
        time.sleep(1.5)     # the network is still down: the turn waits, the agent is not ended, nothing is sent
        self.assertEqual(len(self.prompts_seen()), 2)
        self.assertEqual(self.entry(lane)["state"], "running")
        self.assertTrue(self.board.holds_claim(lane), "the claim was let go while the network was down")
        self.addCleanup(answering(port)[1])       # the network is back
        reply = self.reply_of(card, 30)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        sent = self.prompts_seen()
        self.assertEqual(len(sent), 3)
        self.assertEqual(sent[2], cards.network_text(sent[1]))
        self.assertIn("cut off because the network dropped, and the connection is back", sent[2])
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry.get("failures")), ("running", None), "it counted as a failure")
        self.assertEqual(self.crashes(card), [])
        self.assertTrue([n for n in self.notes if "cut off by a network drop" in n])

    def test_a_turn_cut_off_while_connections_open_but_get_no_answer_waits_and_is_sent_again_once_its_server_answers(self):
        quick = mock.patch.object(lanes, "ANSWER_TRY", 0.5)
        quick.start()
        self.addCleanup(quick.stop)
        stalled = socket.socket()       # connections open, nothing comes back: a link that carries no answer
        stalled.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        stalled.bind(("127.0.0.1", 0))
        stalled.listen(5)
        self.addCleanup(stalled.close)
        port = stalled.getsockname()[1]
        self.failing_turn("network", 1, ("127.0.0.1", port))
        lane = self.lane("net-stall")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Cut off", "please fail here")
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 2, 20), self.prompts_seen())
        time.sleep(2.5)     # connections open but no answer: the turn waits, the agent is not ended, nothing is sent
        self.assertEqual(len(self.prompts_seen()), 2)
        self.assertEqual(self.entry(lane)["state"], "running")
        self.assertTrue(self.board.holds_claim(lane), "the claim was let go while the link carried no answer")
        self.assertFalse([n for n in self.notes if "an agent failed (lane %s)" % lane in n])
        stalled.close()
        self.addCleanup(answering(port)[1])       # the server answers again
        reply = self.reply_of(card, 30)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        sent = self.prompts_seen()
        self.assertEqual(len(sent), 3)
        self.assertEqual(sent[2], cards.network_text(sent[1]))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry.get("failures")), ("running", None), "it counted as a failure")
        self.assertEqual(self.crashes(card), [])
        self.assertTrue([n for n in self.notes if "cut off by a network drop" in n])

    def test_a_network_failure_with_the_connection_already_back_is_an_ordinary_failure(self):
        self.failing_turn("network", 1, ("127.0.0.1", self.local_port(True)))
        lane = self.lane("net-back")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Failed", "please fail here")
        reply = self.reply_of(card, 40)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        told = self.prompts_seen()[-1]
        self.assertIn("Your last turn on this card ended because the agent stopped because the connection to "
                      "Anthropic's server was lost. Check what you already did", told)
        self.assertEqual(self.crashes(card), [], "a pop-up for a failure that is no crash")
        self.assertEqual(self.entry(lane)["state"], "running")

    def test_any_other_failure_starts_the_agent_again_at_once_with_no_pop_up_and_keeps_the_card(self):
        self.failing_turn("other", 1)
        lane = self.lane("other-fail")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        session = self.entry(lane)["session"]
        card = self.say(lane, "Failed", "please fail here")
        began = time.monotonic()
        reply = self.reply_of(card, 40)
        self.assertTrue(reply and reply.startswith("ECHO: "), reply)
        self.assertLess(time.monotonic() - began, 60, "it waited for the board's 15 minutes")
        told = self.prompts_seen()[-1]
        self.assertTrue(told.startswith("Card %s: Failed" % card), told)
        self.assertIn("ended because the agent failed (the agent refused: Internal error: something broke)", told)
        self.assertNotIn("Facilitator quit", told)
        self.assertEqual(self.crashes(card), [], "a pop-up for a failure that is no crash")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["session"], entry.get("failures")), ("running", session, None))
        self.assertTrue([n for n in self.notes if "an agent failed (lane %s)" % lane in n])

    def test_a_second_failure_on_the_card_posts_why_on_it_instead_of_letting_it_go_silently(self):
        self.failing_turn("other", 5)
        lane = self.lane("other-fail-twice")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Failed", "please fail here")
        reply = self.reply_of(card, 40)
        self.assertEqual(reply, "The agent stopped on this card 2 times in a row, so Facilitator stopped handing it "
                                "over. The last time, the agent failed (the agent refused: Internal error: something "
                                "broke). Write on the card to try again.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(self.crashes(card), [])

    def test_a_used_up_plan_is_not_started_again_and_the_card_stays_held(self):
        self.failing_turn("limit", 1)
        lane = self.lane("limit-fail")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Failed", "please fail here")
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "failed", 20), self.entry(lane))
        time.sleep(2)
        self.assertEqual(len(self.prompts_seen()), 2, "the agent was started again after a used-up plan")
        self.assertTrue(self.board.holds_claim(lane))
        self.assertEqual(self.crashes(card), [])

    # -- picking a conversation up again
    def test_a_pick_up_that_fails_for_a_moment_is_tried_again_on_the_same_conversation(self):
        lane = self.lane("flaky")
        trouble = self.root / ("trouble-%s.json" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_RESUME_TROUBLE=str(trouble))
        first = self.say(lane, "First", "hello")
        self.assertEqual(self.reply_of(first), "ECHO: hello")
        name, session = self.entry(lane)["name"], self.entry(lane)["session"]
        # an error that is not the agent saying it does not know the conversation: tried again
        self.lanes.stop(lane)
        trouble.write_text(json.dumps({"left": 1, "how": "error"}))
        second = self.say(lane, "Second", "still there")
        self.assertEqual(self.reply_of(second), "ECHO: still there")
        self.assertEqual((self.entry(lane)["name"], self.entry(lane)["session"]), (name, session))
        self.assertTrue([n for n in self.notes if "session/resume failed (lane %s, try 1 of 3)" % lane in n])
        # no answer in time, every try: the start fails, and the name and conversation are kept for the next one
        self.lanes.stop(lane)
        trouble.write_text(json.dumps({"left": lanes.PICK_UP_TRIES, "how": "stall"}))
        with mock.patch.object(lanes.acp, "PICK_UP_SECONDS", 1):
            third = self.say(lane, "Third", "and now")
            reply = self.reply_of(third, 40)
        self.assertTrue(reply and reply.startswith("The fake agent did not start: the agent did not answer "
                                                   "session/resume within 1 seconds"), reply)
        self.assertTrue(reply.endswith("\n\n" + cards.START_AGAIN), reply)
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["name"], entry["session"]), ("failed", name, session))
        self.assertFalse([n for n in self.notes if "no longer knows its conversation" in n and lane in n])
        self.board.say(third, "once more")
        self.assertEqual(self.reply_of(third, 30, other_than=reply), "ECHO: once more")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["name"], entry["session"]), ("running", name, session))
        self.assertEqual(self.prompts_seen()[-1], "Card %s: Third\n\nMessage from the person:\nonce more" % third)

    # -- the agent's own calls
    def test_the_agents_own_calls_carry_the_boards_key_and_no_mark(self):
        # the board keeps no key file with the operator's mark for its agents
        self.assertFalse((self.board.data / "operator-agent.curl").exists())
        keyed = self.board.data / "agent.curl"
        self.assertEqual(keyed.read_text(), 'header = "Authorization: Bearer %s"\nnoproxy = "*"\nconnect-to = "::127.0.0.1:%d"\n'
                         % (self.board.key(), self.board.port))
        # the operator starts its agent's program with the variable that names it
        lane = self.lane("marked")
        seen = self.root / ("env-%s.json" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_ENV_FILE=str(seen))
        first = self.say(lane, "First", "hello")
        self.assertEqual(self.reply_of(first), "ECHO: hello")
        self.assertEqual(json.loads(seen.read_text()).get(lanes.MARK_ENV), "1")
        self.lanes.stop(lane)
        # a reply the agent posts itself with the board's key file leaves the lane free to start at once
        posted = subprocess.run(["curl", "-sS", "-K", str(keyed), "-X", "POST", "--data-binary", "@-",
                                 "%s/reply?box=%s" % (self.board.base, first)],
                                input=b"Posted by the agent itself.", capture_output=True, timeout=30)
        self.assertEqual(json.loads(posted.stdout).get("ok"), True, posted)
        second = self.say(lane, "Second", "start again at once")
        self.assertEqual(self.reply_of(second, 20), "ECHO: start again at once")
        # the facilitator command, which answers in a widget, carries the key and never the mark
        loader = importlib.machinery.SourceFileLoader("autostart_facilitator",
                                                      str(self.board.outer / "app" / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)
        routes = ("/magic/answer?box=%s&about=x" % first, "/reply?box=%s" % first,
                  "/wait?project=%s&timeout=1" % lane, "/ack?project=%s&token=abc" % lane)
        for value in (None, "1"):
            for route in routes:
                with mock.patch.dict(os.environ, {}, clear=False):
                    os.environ.pop(lanes.MARK_ENV, None)
                    if value:
                        os.environ[lanes.MARK_ENV] = value
                    asked = cli.local_request(self.board.port, route, b"words", "POST")
                with self.subTest(marked=value, route=route.split("?")[0]):
                    self.assertEqual(asked.get_header("Authorization"), "Bearer " + self.board.key())
                    self.assertIsNone(asked.get_header("X-facilitator-nonce"))

    # -- nine
    def test_nine_projects_agents_listen_at_once_and_each_answers_its_card(self):
        made = [self.lane("many-%d" % i) for i in range(9)]
        asked = {lane: self.say(lane, "Card", "hello from %s" % lane) for lane in made}
        for lane, card in asked.items():
            self.assertEqual(self.reply_of(card, 60), "ECHO: hello from %s" % lane)
        self.assertTrue(until(lambda: all(self.board.state()["listening"].get(lane) for lane in made), 20),
                        {lane: self.board.state()["listening"].get(lane) for lane in made})
        self.assertEqual(sorted(set(made) & set(self.lanes.running())), sorted(made))


if __name__ == "__main__":
    unittest.main()
