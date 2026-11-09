"""Agents start by themselves: the board names the lanes whose agent this Mac's
operator is to start (server.py: _wanted_lanes, "agents started by
themselves"), and the operator starts each one's agent, picks its conversation
up again, or answers a card with why it could not (lanes.py: Lanes.want).

The board's rule, driven through the board's own application in this process
with the lane's clock in the test's hands:

  switch    as the board ships (AUTOSTART off, until starting agents by hand
            is retired), no lane is wanted and no lane whose last listener was
            the operator's agent is kept alive for it; the tests below turn it on
  wanted    a card waiting on a project of this Mac makes its lane wanted, with
            its folder, its project's name, when the newest of what waits
            came and whether the board trusts its folder; so does a reminder
            that went off on a card with no messages
  not       no lane is wanted with a claim held, a /wait open, only cards from
            before autostart_since, only a card passed over for typing, or for
            a project on a paired server
  terminal  a /wait or a reply without the operator's mark is a listener in a
            terminal, which keeps its lane from being wanted for 15 minutes;
            one with the mark is not; a claim handed to a listener in a
            terminal and taken back counts it on the lane until then; after a
            restart, a lane whose last listener was in a terminal (or, before
            the board saved that, any lane that ever had one) counts from the
            board's start, and one whose last listener was the operator's does
            not; the operator's /wait claims nothing on such a lane and says so,
            at once when one joins while it is held, and still keeps the claim
            it names past the board's 15 minutes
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
  terminal  a card on a lane where an agent in a terminal listens goes to that
            agent, and the operator starts none; an agent in a terminal that
            joins a lane the operator's agent listens on keeps it, and the
            operator's agent stands down and is ended; a turn open then keeps
            its claim (each listen call names it) and posts its reply first; a
            request for an OK open then is answered cancelled and its turn
            stopped, so the agent ends; a failed start takes no card from a lane
            an agent in a terminal joined while it started
  failing   an agent that fails on a card is counted on it and its claim stays;
            the second failure on the same card answers it with what the agent
            wrote, lets the claim go, and nothing starts until a newer message;
            the count goes on into a new conversation
  pick-up   a pick-up that fails with anything but the agent's Resource not
            found is tried again with a new program; one that never answers
            fails the start and keeps the name and conversation for the next
  mark      the board keeps a key file with the operator's mark, the agent's
            program is started with the variable that names it, and a reply
            posted with it leaves the lane free to start at once; the
            facilitator command takes the mark from that file, and puts it on
            no listen call or confirmation
  nine      nine projects' agents listen at once, and each answers its card
  off       on a scratch board with AUTOSTART off, a card waiting on a project
            with no agent starts none, the poll wants nothing, and the card
            stays unanswered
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
import re
import secrets
import shutil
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
from scratch_board import WindowBoard, until  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="autostart-logs-"))
FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
MINUTE = 60.0
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_autostart", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
SHIPPED = S.AUTOSTART       # the switch as this process loaded it, a test's copy of the board or not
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
            {"id": "m1", "bucket": "meta", "title": "A question", "owner": "demo"},
            {"id": "m2", "bucket": "meta", "title": "Another", "owner": "other"},
            {"id": "m3", "bucket": "meta", "title": "On the server", "owner": "lab"},
            {"id": "m4", "bucket": "meta", "title": "No words yet", "owner": "demo"},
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
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._terminal_heard, S._typed_at):
            kept.clear()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "Demo", "dir": "/home/you/demo"},
                                {"id": "other", "name": "Other", "dir": "/home/you/other"},
                                {"id": "lab", "name": "Lab", "dir": "/home/me/lab", "server": "lab"}]
        for ow in ("demo", "other", "lab"):
            S._register_owner(ow)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(ow, empty)
        for ow in S.OWNERS:
            S._waiters[ow] = 0
            S._last_wait[ow] = 0.0
        S._state["autostart_since"] = time.time() - 60
        S._state["listeners"], S._state["ever_listened"] = {}, {}
        for folder in ("/home/you/demo", "/home/you/other"):     # trusted in the folder picker
            S._trust("", folder, "accepted")
        S._save()
        self.app = S.build_app()
        self.switch = mock.patch.object(S, "AUTOSTART", True)    # as once starting agents by hand is retired
        self.switch.start()

    def tearDown(self):
        self.switch.stop()
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._terminal_heard, S._typed_at):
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
        query = "owner=%s&timeout=0&agent=opus" % lane + ("&keep=" + keep if keep else "")

        async def listen():
            stays = asyncio.Event()
            return await ask(self.app, "GET", "/wait", query, headers=headers, until_set=stays)

        return self.run_(listen())

    # -- switch
    @unittest.skipIf(os.environ.get("FACILITATOR_TEST_PORT"), "this process is a test's copy of the board")
    def test_as_the_board_ships_no_lane_is_wanted_and_no_operator_lane_is_kept_alive(self):
        self.assertIs(SHIPPED, False)
        self.say("m1")
        S._state["listeners"]["other"] = "operator"
        with mock.patch.object(S, "AUTOSTART", SHIPPED):
            with S._lock:
                self.assertEqual(S._wanted_lanes(), [])
                self.assertFalse(S._operator_holds("other", True))
            self.assertEqual(S._wanted_now(), [])
        with S._lock:
            self.assertEqual([w["lane"] for w in S._wanted_lanes()], ["demo"])
            self.assertTrue(S._operator_holds("other", True))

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
        S._state["boxes"].append({**S._box("m4"), "id": "m9", "owner": "facilitator", "pending": []})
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
        S._state["autostart_since"] = time.time() + 5
        self.assertEqual(self.lanes(), [])
        with mock.patch.object(S.time, "time", return_value=time.time() + 10):
            self.say("m2")
        self.assertEqual(self.lanes(), ["other"])
        # the stamp is written once and kept: a board that has one keeps it, one with none gets now
        kept = S._state["autostart_since"]
        S._migrate()
        self.assertEqual(S._state["autostart_since"], kept)
        del S._state["autostart_since"]
        S._migrate()
        self.assertAlmostEqual(S._state["autostart_since"], time.time(), delta=5)

    def test_a_project_on_a_paired_server_is_never_wanted(self):
        self.say("m3")
        self.assertEqual(self.lanes(), [])

    # -- terminal
    def test_a_listener_in_a_terminal_keeps_its_lane_for_15_minutes_and_the_operators_does_not(self):
        self.assertEqual(self.listen("demo", CURL), (200, {"idle": True}))         # no mark: in a terminal
        self.assertEqual(self.listen("other", OPERATOR), (200, {"idle": True}))    # the operator's mark
        self.assertEqual(S._state["listeners"], {"demo": "terminal", "other": "operator"})
        self.say("m1")
        self.say("m2")
        self.assertEqual(self.lanes(), ["other"])
        self.later(S.TERMINAL_WINDOW - 1)
        self.assertEqual(self.lanes(), ["other"])
        self.later(1)
        self.assertEqual(self.lanes(), ["demo", "other"])
        # a reply without the mark counts the same; with it, it does not
        S._state["ever_listened"]["demo"] = True
        for headers, held in ((OPERATOR, False), (CURL, True)):
            with self.subTest(marked=headers is OPERATOR):
                S._terminal_heard.pop("other", None)
                S._state["listeners"]["other"] = "operator"
                self.say("m2")
                status, _ = self.run_(ask(self.app, "POST", "/reply", "box=m2", b"an answer", headers))
                self.assertEqual(status, 200)
                self.say("m2", b"and one more")
                self.assertEqual("other" not in self.lanes(), held)

    def test_a_claim_taken_back_from_a_listener_in_a_terminal_counts_it_on_the_lane_until_then(self):
        for headers, lane, box in ((CURL, "demo", "m1"), (OPERATOR, "other", "m2")):
            with self.subTest(lane=lane):
                self.say(box)
                status, claim = self.listen(lane, headers)
                self.assertEqual((status, claim.get("box")), (200, box), claim)
                status, _ = self.run_(ask(self.app, "POST", "/ack", "owner=%s&token=%s" % (lane, claim["ack"]),
                                          headers=headers))
                self.assertEqual(status, 200)
        self.later(S.TERMINAL_WINDOW + 1)       # both listeners went quiet long ago
        S._state["busy_ts"]["demo"] = S._state["busy_ts"]["other"] = time.time() - 16 * MINUTE
        with S._lock:
            S._wait_poll("facilitator")         # the steal-back, as any listen call makes it
        self.assertEqual((S._state["busy"]["demo"], S._state["busy"]["other"]), (None, None))
        self.assertEqual(self.lanes(), ["other"])
        self.later(S.TERMINAL_WINDOW)
        self.assertEqual(self.lanes(), ["demo", "other"])

    def test_after_a_restart_a_lane_whose_last_listener_was_in_a_terminal_counts_from_the_start(self):
        self.say("m1")
        self.say("m2")
        S._state["boxes"].append({**S._box("m4"), "id": "m8", "owner": "facilitator", "pending": []})
        self.say("m8")
        S._lane_start = self.now        # the board has just started
        S._state["listeners"] = {"demo": "terminal", "other": "operator"}
        S._state["ever_listened"] = {"demo": True, "other": True, "facilitator": True}
        # facilitator listened before the board kept the kind: taken as a terminal's
        self.assertEqual(self.lanes(), ["other"])
        self.later(S.TERMINAL_WINDOW)
        self.assertEqual(self.lanes(), ["demo", "facilitator", "other"])
        # the kind is saved as it changes, and read back as it was saved
        S._wait_enter("other", "opus")
        S._wait_leave("other")
        saved = json.loads((self.dir / "state.json").read_text())
        self.assertEqual(saved["listeners"]["other"], "terminal")
        self.assertIsInstance(saved["autostart_since"], float)

    def test_the_operators_listen_claims_nothing_where_an_agent_in_a_terminal_was(self):
        self.assertEqual(self.listen("demo", CURL), (200, {"idle": True}))         # an agent in a terminal
        self.say("m1")
        with mock.patch.object(S, "STAND_DOWN_HOLD", 0.05):
            self.assertEqual(self.listen("demo", OPERATOR), (200, {"idle": True, "terminal": True}))
        self.assertIsNone(S._state["busy"]["demo"])
        self.assertIn("m1", S._state["inbox"])
        # it was not counted as a listener, so the lane's last listener is still the terminal's
        self.assertEqual(S._state["listeners"]["demo"], "terminal")
        self.later(S.TERMINAL_WINDOW)
        status, claim = self.listen("demo", OPERATOR)
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)

    def test_the_operators_listen_that_stands_down_still_keeps_the_claim_it_names(self):
        self.say("m1")
        status, claim = self.listen("demo", OPERATOR)
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, _ = self.run_(ask(self.app, "POST", "/ack", "owner=demo&token=" + claim["ack"], headers=OPERATOR))
        self.assertEqual(status, 200)
        self.assertEqual(self.listen("demo", CURL), (200, {"idle": True}))         # an agent in a terminal joins
        S._state["busy_ts"]["demo"] = time.time() - 16 * MINUTE                    # the turn has run 16 minutes
        with mock.patch.object(S, "STAND_DOWN_HOLD", 0.05):
            self.assertEqual(self.listen("demo", OPERATOR, keep=claim["ack"]), (200, {"idle": True, "terminal": True}))
        self.later(S.LISTENER_TOUCH - 1)
        with S._lock:
            S._wait_poll("facilitator")         # the steal-back, as any listen call makes it
        self.assertEqual(S._state["busy"]["demo"], "m1", "the claim the operator's agent named was taken back")
        # one that names another receipt keeps nothing, and once none names it the claim is taken back
        with mock.patch.object(S, "STAND_DOWN_HOLD", 0.05):
            self.assertEqual(self.listen("demo", OPERATOR, keep="0123456789ab"), (200, {"idle": True, "terminal": True}))
        self.later(2)
        with S._lock:
            S._wait_poll("facilitator")
        self.assertIsNone(S._state["busy"]["demo"])
        self.assertIn("m1", S._state["inbox"])

    def test_a_held_operator_listen_stands_down_when_an_agent_in_a_terminal_joins(self):
        async def joined():
            stays = asyncio.Event()
            held = asyncio.ensure_future(ask(self.app, "GET", "/wait", "owner=demo&timeout=30&agent=opus",
                                             headers=OPERATOR, until_set=stays))
            while S._waiters.get("demo", 0) < 1 and not held.done():
                await asyncio.sleep(0.01)
            S._wait_enter("demo", "claude-code")        # an agent in a terminal listens too
            S._wait_leave("demo")
            status, said = await ask(self.app, "POST", "/send", "box=m1", b"for whoever listens", PAGE_WRITE)
            self.assertEqual(status, 200, said)
            S._typed_at.clear()
            answer = await asyncio.wait_for(held, 10)
            stays.set()
            return answer

        self.assertEqual(self.run_(joined()), (200, {"idle": True, "terminal": True}))
        self.assertIsNone(S._state["busy"]["demo"], "the operator's listen claimed a card beside a terminal's")
        self.assertIn("m1", S._state["inbox"])

    def test_the_operators_listen_with_no_name_clears_the_lanes_name(self):
        S._wait_enter("demo", "opus")
        S._wait_leave("demo")
        self.assertEqual(S._agent_names["demo"], "opus")
        S._wait_enter("demo", None, None, True)
        S._wait_leave("demo", None, True)
        self.assertIsNone(S._agent_names["demo"])
        # a listener in a terminal that gives no name leaves the one given before
        S._wait_enter("demo", "haiku", None, True)
        S._wait_enter("demo", None)
        self.assertEqual(S._agent_names["demo"], "haiku")

    # -- routes and slots
    def test_the_routes_that_started_and_stopped_an_agent_are_gone(self):
        for path in ("/orchestrator/start", "/orchestrator/stop"):
            with self.subTest(path):
                status, _ = self.run_(ask(self.app, "POST", path, "owner=demo",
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
            S._register_owner(n)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(n, empty)

        async def all_at_once():
            done = asyncio.Event()
            calls = [asyncio.ensure_future(ask(self.app, "GET", "/wait", "owner=%s&timeout=30&agent=opus" % n,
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

        def fake(source, target, machine=None, registry=None, seconds=0):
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


class StoodDown(unittest.TestCase):
    """The operator's side of standing down, with a stand-in for the agent."""

    class Agent:
        def __init__(self, lane):
            self.lane, self.agent, self.failed = lane, "fake", None
            self.standing_down, self.stopping = threading.Event(), threading.Event()
            self.listened = self.ended = 0

        def listen_again(self):
            self.standing_down.clear()
            self.listened += 1

        def end(self, state=None):
            self.stopping.set()
            self.ended += 1

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="autostart-stood-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.lanes = lanes.Lanes(self.root, "http://127.0.0.1:9", self.root / "agent.key")
        self.lanes.record.put({"lane": "demo", "state": "running", "working": []})

    def test_a_wanted_lane_has_an_agent_that_stood_down_listen_again_and_starts_nothing(self):
        mine = self.lanes._running["demo"] = self.Agent("demo")
        mine.standing_down.set()
        threads = self.lanes.want([{"lane": "demo", "folder": str(self.root), "project": "Demo", "since": 5.0,
                                    "trusted": True}])
        self.assertEqual((threads, mine.listened, mine.ended), ([], 1, 0))
        # one that listens is left alone
        self.assertEqual(self.lanes.want([{"lane": "demo", "folder": str(self.root), "project": "Demo",
                                           "since": 6.0, "trusted": True}]), [])
        self.assertEqual(mine.listened, 1)

    def test_an_agent_with_nothing_open_that_stood_down_is_ended_and_recorded_stopped(self):
        mine = self.lanes._running["demo"] = self.Agent("demo")
        self.assertFalse(self.lanes.stood_down(mine), "one that listens again was ended")
        mine.standing_down.set()
        self.assertTrue(self.lanes.stood_down(mine))
        self.assertEqual((mine.ended, self.lanes.running(), self.lanes.record.get("demo")["state"]),
                         (1, [], "stopped"))
        self.assertFalse(self.lanes.stood_down(mine), "it was ended twice")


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
        self.table["fake"].update(program=sys.executable, args=[FAKE], env={})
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
        return [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]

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
        intro = lanes.INTRO.format(project="by-card", lane=lane)
        self.assertEqual(told[0], intro + "\n\nCard %s: First\n\nMessage from the person:\nwords of the first card"
                         % card)
        self.assertIn("You never listen to the board", told[0])
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["agent"], entry["state"], entry["model"], entry["mode"],
                          entry["introduced"], entry["started"]),
                         (lane + "-haiku-20261106_221351Z", "fake", "running", "Haiku", "auto", True, FIXED))
        self.assertEqual(self.board.card(card)["agent"], "haiku")
        # the next card goes to the same agent, with nothing on top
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
        first = self.say(lane, "First", "hello there")
        self.assertTrue(self.reply_of(first))
        self.lanes.stop(lane)
        # the record names a conversation the agent never had
        self.lanes.record.update(lane, session="a-conversation-it-forgot")
        with mock.patch.object(lanes, "now", lambda: FIXED):
            second = self.say(lane, "Second", "are you there")
            self.assertEqual(self.reply_of(second), "ECHO: are you there")
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["session"], entry["state"]),
                         (lane + "-haiku-20261106_221351Z", "fake-session-1", "running"))
        self.assertTrue(self.prompts_seen()[-1].startswith(lanes.INTRO.format(project="forgot", lane=lane)))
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

    # -- terminal
    def test_a_card_on_a_lane_where_an_agent_in_a_terminal_listens_goes_to_that_agent(self):
        lane = self.lane("terminal")
        got = []
        listener = threading.Thread(target=lambda: got.append(self.board.call(
            "GET", "/wait?owner=%s&timeout=30&agent=claude-code" % lane)), daemon=True)
        listener.start()
        self.assertTrue(until(lambda: self.board.state()["listening"].get(lane), 10))
        card = self.say(lane, "For the terminal", "you take this one")
        listener.join(40)
        self.assertEqual(got[0][1].get("box"), card, got)
        time.sleep(3)
        self.assertEqual(self.prompts_seen(), [])
        self.assertIsNone(self.entry(lane))
        self.assertNotIn(lane, self.lanes.running())
        # the claim stays with the terminal's agent, which answers it as before
        status, _ = self.board.call("POST", "/ack?owner=%s&token=%s" % (lane, got[0][1]["ack"]))
        self.assertEqual(status, 200)
        status, _ = self.board.call("POST", "/reply?box=" + card, "Answered in the terminal.")
        self.assertEqual(status, 200)
        another = self.say(lane, "And another", "within the quarter hour")
        time.sleep(3)
        self.assertEqual(self.prompts_seen(), [])
        self.assertFalse(self.board.card(another).get("reply"))

    def test_the_operators_agent_stands_down_when_an_agent_in_a_terminal_joins_its_lane(self):
        lane = self.lane("joined")
        first = self.say(lane, "First", "the operator's agent takes this")
        self.assertEqual(self.reply_of(first), "ECHO: the operator's agent takes this")
        self.assertTrue(until(lambda: self.board.state()["listening"].get(lane), 10))
        got = []
        listener = threading.Thread(target=lambda: got.append(self.board.call(
            "GET", "/wait?owner=%s&timeout=40&agent=claude-code" % lane)), daemon=True)
        listener.start()
        # the operator's agent stands down: no more cards, then its program is ended and recorded stopped
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("state") == "stopped", 20), self.entry(lane))
        self.assertNotIn(lane, self.lanes.running())
        self.assertTrue([n for n in self.notes if "terminal is on lane %s" % lane in n])
        second = self.say(lane, "Second", "for the terminal's agent")
        listener.join(45)
        self.assertEqual(got[0][1].get("box"), second, got)
        self.assertEqual(len(self.prompts_seen()), 1, "the operator's agent was handed a card beside a terminal's")
        status, _ = self.board.call("POST", "/ack?owner=%s&token=%s" % (lane, got[0][1]["ack"]))
        self.assertEqual(status, 200)

    def terminal_listens(self, lane):
        """An agent in a terminal listens on the lane (a /wait without the
        operator's mark, held 60 seconds): the list its answer goes in, and the
        thread."""
        got = []
        listener = threading.Thread(target=lambda: got.append(self.board.call(
            "GET", "/wait?owner=%s&timeout=60&agent=claude-code" % lane)), daemon=True)
        listener.start()
        return got, listener

    def test_a_turn_open_when_an_agent_in_a_terminal_joins_keeps_its_claim_and_posts_its_reply(self):
        lane = self.lane("kept")
        self.use_env(FAKE_ACP_TAKES="10")
        first = self.say(lane, "First", "the operator's agent takes this")
        self.assertEqual(self.reply_of(first), "ECHO: the operator's agent takes this")
        named, real = [], cards.take_card

        def take_card(api, on, *rest, **given):
            if on == lane:
                named.append((given.get("keep"), time.monotonic()))
            return real(api, on, *rest, **given)

        with mock.patch.object(lanes, "KEEP_EVERY", 1), mock.patch.object(lanes.cards, "take_card", take_card):
            slow = self.say(lane, "Slow", "take your time")
            self.assertTrue(until(lambda: len(self.prompts_seen()) == 2, 15), "the slow card was not handed over")
            receipt = self.lanes._running[lane]._kept[1]
            got, listener = self.terminal_listens(lane)
            self.assertTrue(until(lambda: [n for n in self.notes if "terminal is on lane %s" % lane in n], 10),
                            "the operator's agent did not stand down")
            stood = time.monotonic()
            # the turn's reply is posted on its own claim, and the agent is ended after
            self.assertEqual(self.reply_of(slow, 30), "ECHO: take your time")
            self.assertTrue(until(lambda: (self.entry(lane) or {}).get("state") == "stopped", 20), self.entry(lane))
        # while it stood down, its listen calls kept naming the claim of the open turn
        kept = [keep for keep, at in named if at > stood]
        self.assertGreaterEqual(kept.count(receipt), 2, named)
        self.assertEqual(set(kept), {receipt}, named)
        # the card waits for the terminal's agent, which gets the next one
        self.assertEqual(got, [], "the terminal's agent was handed a card the operator's agent held")
        last = self.say(lane, "Last", "for the terminal's agent")
        listener.join(70)
        self.assertEqual(got[0][1].get("box"), last, got)
        status, _ = self.board.call("POST", "/ack?owner=%s&token=%s" % (lane, got[0][1]["ack"]))
        self.assertEqual(status, 200)
        self.assertEqual(len(self.prompts_seen()), 2)

    def test_a_request_for_an_ok_open_when_an_agent_in_a_terminal_joins_is_cancelled_and_the_agent_ends(self):
        lane = self.lane("asking")
        self.use_env(FAKE_ACP_PERMISSION="both")
        card = self.say(lane, "Asks", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 20), "the request was not asked")
        asked = self.board.card(card).get("reply")
        got, listener = self.terminal_listens(lane)
        # the request is answered cancelled and its turn stopped: what the turn wrote is posted, and the agent ends
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("state") == "stopped", 30), self.entry(lane))
        self.assertTrue([n for n in self.notes if "request(s) for an OK there were answered cancelled" in n
                         and lane in n])
        self.assertEqual(self.reply_of(card, 10, other_than=asked), "Let me look.")
        self.assertIn({"permission": "withdrawn"}, [json.loads(line) for line in self.log.read_text().splitlines()])
        self.assertNotIn(lane, self.lanes.running())
        # the person's answer on the card goes to the terminal's agent
        self.board.say(card, "1")
        listener.join(70)
        self.assertEqual(got[0][1].get("box"), card, got)
        status, _ = self.board.call("POST", "/ack?owner=%s&token=%s" % (lane, got[0][1]["ack"]))
        self.assertEqual(status, 200)

    def test_a_failed_start_takes_no_card_from_a_lane_an_agent_in_a_terminal_joined(self):
        lane = self.lane("joined-late")
        self.table["fake"]["args"] = ["-c", "import sys, time; time.sleep(4); sys.exit(3)"]
        other = self.board.new_card(lane, "The terminal's own card")
        card = self.say(lane, "Will not start", "anyone there")
        self.assertTrue(until(lambda: lane in self.lanes._starting, 15), "no start began")
        # an agent in a terminal on the lane while the start goes on: it posts on a card of its own
        status, _ = self.board.call("POST", "/reply?box=" + other, "From the terminal.")
        self.assertEqual(status, 200)
        self.assertTrue(until(lambda: [n for n in self.notes if "no card was taken" in n and lane in n], 30),
                        self.notes[-5:])
        self.assertFalse(self.board.card(card).get("reply"), "the failed start answered a card the terminal keeps")
        self.assertFalse(self.board.holds_claim(lane))

    # -- a card the agent keeps failing on
    def test_an_agent_that_fails_twice_on_a_card_answers_it_with_what_it_wrote_and_waits_for_newer(self):
        self.use_env(FAKE_ACP_WAY="resume", FAKE_ACP_CRASH="1")
        # the first time: counted, and the claim stays for the board to take back after 15 minutes
        lane = self.lane("crashing")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        card = self.say(lane, "Breaks it", "please crash here")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("state") == "failed", 20), self.entry(lane))
        self.assertEqual(self.entry(lane)["failures"], {"card": card, "count": 1})
        time.sleep(3)
        self.assertFalse(self.board.card(card).get("reply"))
        self.assertEqual(self.board.state()["busy"].get(lane), card)
        # the second time on the same card (the board took it back and handed it over again)
        lane = self.lane("crashing-again")
        fine = self.say(lane, "Fine", "hello")
        self.assertEqual(self.reply_of(fine), "ECHO: hello")
        self.lanes.stop(lane)
        card = self.board.new_card(lane, "Breaks it")
        self.lanes.record.update(lane, failures={"card": card, "count": 1})
        self.board.say(card, "please crash here")
        self.assertEqual(self.reply_of(card, 30), "Partial words.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["failures"]), ("failed", {"card": card, "count": 2}))
        self.assertTrue([n for n in self.notes if "failed 2 times on the same card (lane %s)" % lane in n])

        def starts():
            return len([n for n in self.notes if "lane %s" % lane in n and "picked an agent's conversation" in n])

        self.assertEqual(starts(), 1)
        time.sleep(12)          # past the board's next answers: nothing newer came, so nothing is started
        self.assertEqual(starts(), 1)
        self.board.say(fine, "are you back")
        self.assertEqual(self.reply_of(fine, 30, other_than="ECHO: hello"), "ECHO: are you back")
        self.assertEqual(starts(), 2)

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
    def test_the_agents_own_calls_carry_the_operators_mark(self):
        # the board keeps the key with the mark for the agents the operator starts
        marked = self.board.data / "operator-agent.curl"
        self.assertEqual(oct(marked.stat().st_mode & 0o777), "0o600")
        head = marked.read_text()
        self.assertIn('header = "Authorization: Bearer %s"\n' % self.board.key(), head)
        self.assertRegex(head, r'header = "X-Facilitator-Nonce: [0-9a-f]{32}"\n')
        # the operator starts its agent's program with the variable that names it
        lane = self.lane("marked")
        seen = self.root / ("env-%s.json" % secrets.token_hex(3))
        self.use_env(FAKE_ACP_ENV_FILE=str(seen))
        first = self.say(lane, "First", "hello")
        self.assertEqual(self.reply_of(first), "ECHO: hello")
        self.assertEqual(json.loads(seen.read_text()).get(lanes.MARK_ENV), "1")
        self.lanes.stop(lane)
        # a reply the agent posts with that key file does not count it as an agent in a terminal
        posted = subprocess.run(["curl", "-sS", "-K", str(marked), "-X", "POST", "--data-binary", "@-",
                                 "%s/reply?box=%s" % (self.board.base, first)],
                                input=b"Posted by the agent itself.", capture_output=True, timeout=30)
        self.assertEqual(json.loads(posted.stdout).get("ok"), True, posted)
        second = self.say(lane, "Second", "start again at once")
        self.assertEqual(self.reply_of(second, 20), "ECHO: start again at once")
        # the facilitator command, which answers in a widget, carries the mark for such an agent alone
        loader = importlib.machinery.SourceFileLoader("autostart_facilitator",
                                                      str(self.board.outer / "app" / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)
        file_mark = re.search(r'X-Facilitator-Nonce: ([0-9a-f]{32})', head).group(1)
        routes = ("/magic/answer?box=%s&about=x" % first, "/reply?box=%s" % first,
                  "/wait?owner=%s&timeout=1" % lane, "/ack?owner=%s&token=abc" % lane)
        for value in (None, "1"):
            for route in routes:
                with mock.patch.dict(os.environ, {}, clear=False):
                    os.environ.pop(lanes.MARK_ENV, None)
                    if value:
                        os.environ[lanes.MARK_ENV] = value
                    asked = cli.local_request(self.board.port, route, b"words", "POST")
                with self.subTest(marked=value, route=route.split("?")[0]):
                    self.assertEqual(asked.get_header("Authorization"), "Bearer " + self.board.key())
                    # the mark comes from the key file, for an agent the operator started, on no listen or confirmation
                    carried = value == "1" and route.split("?")[0] not in ("/wait", "/ack")
                    self.assertEqual(asked.get_header("X-facilitator-nonce"), file_mark if carried else None)

    # -- nine
    def test_nine_projects_agents_listen_at_once_and_each_answers_its_card(self):
        made = [self.lane("many-%d" % i) for i in range(9)]
        asked = {lane: self.say(lane, "Card", "hello from %s" % lane) for lane in made}
        for lane, card in asked.items():
            self.assertEqual(self.reply_of(card, 60), "ECHO: hello from %s" % lane)
        self.assertTrue(until(lambda: all(self.board.state()["listening"].get(lane) for lane in made), 20),
                        {lane: self.board.state()["listening"].get(lane) for lane in made})
        self.assertEqual(sorted(set(made) & set(self.lanes.running())), sorted(made))


class Off(unittest.TestCase):
    """The operator against a scratch board with AUTOSTART off, as the board ships."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-off-", dir="/tmp")).resolve()
        cls.board = WindowBoard(cls.root)
        cls.stopping = None
        try:
            with mock.patch.dict(os.environ, {"FACILITATOR_TEST_LOCK": "1", "FACILITATOR_TEST_AUTOSTART": "0"}):
                cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            cls.prompts = cls.root / "prompts.log"
            table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                              "env": {"FAKE_ACP_PROMPTS": str(cls.prompts)}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=table,
                                    home=str(cls.allowed), note=cls.notes.append, agent="fake", model="haiku")
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                         cls.stopping), daemon=True)
            cls.thread.start()
            assert until(cls.connected, 30), "the operator did not connect"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def connected(cls):
        status, said = cls.board.call("GET", "/machines")
        return status == 200 and next(m for m in said["machines"] if m["id"] == "this")["operator"].get("connected")

    @classmethod
    def tearDownClass(cls):
        if cls.stopping is not None:
            cls.stopping.set()
            cls.thread.join(30)
            cls.lanes.close_all()
        agent_operator.FOLDER = None
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def test_a_waiting_card_starts_no_agent_and_the_poll_wants_nothing(self):
        folder = self.allowed / "paused"
        folder.mkdir()
        self.assertEqual(self.board.call("POST", "/trust", str(folder), page=True)[0], 200)
        status, made = self.board.call("POST", "/project?name=paused", str(folder), page=True)
        self.assertEqual(status, 200, made)
        card = self.board.new_card(made["id"], "Waits")
        self.board.say(card, "an agent in a terminal answers this later")
        secret = (self.folder / wire.KEY_FILE).read_text().strip()
        status, said, _ = wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret, None, {"answers": []}, 30)
        status, said, sealed = wire.sealed_post(self.board.base, "/operator/poll?hold=0", secret, said["challenge"],
                                                {"answers": [], "version": agent_operator.VERSION}, 30)
        self.assertEqual((status, sealed, said["wanted"]), (200, True, []))
        time.sleep(4)       # the operator polled meanwhile, and its held poll is woken by a wanted lane
        self.assertEqual(self.lanes.running(), [], self.notes)
        self.assertFalse(self.prompts.exists(), "an agent was started and handed a card")
        self.assertFalse((self.folder / "agents.json").exists())
        self.assertFalse(self.board.card(card).get("reply"))


if __name__ == "__main__":
    unittest.main()
