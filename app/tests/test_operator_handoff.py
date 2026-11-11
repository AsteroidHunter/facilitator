"""A lane's conversation ends and the lane's next card starts a new one from a
handoff text (Lanes.start_fresh, the operator's own step), against a scratch
copy of the board (its lock on, a free pair of ports, a /tmp folder, never
8877) and a scripted agent that needs no model and no network
(fixtures/fake_acp_agent.py, each session/new giving a new id). The clock is
moved (acp.clock), never waited for.

  fresh     after start_fresh on an idle agent, its session is closed, its
            program's group ended and the record says off with the mark and
            no text; the next card opens session/new, and its first prompt is
            what the agent is, the line saying the text comes from the previous
            conversation, the text, then the card; the agent's name is new
  commit    while the new conversation's first turn runs, the record is the
            previous conversation's (session, name, past_sessions) and names the
            new one only in fresh, and the board counts both, each once; once
            the turn ends, the record moves to the new one, the old id goes to
            past_sessions and the mark is cleared
  running   nothing ends and nothing is marked while a turn, a tool call or a
            request for the person's OK is open, and the agent takes cards after
  off       an agent that went off gets the mark alone, and its next card starts
            the new conversation
  restart   an operator restart during the new conversation's first turn picks
            the previous conversation up again and keeps the mark; one between
            the end and the next card starts the new conversation from the
            mark's file, or, with no file, clears the mark and picks the
            previous conversation up
  fails     a new conversation that cannot start has the previous one picked up
            for the card, with the mark kept; one that fails on its card counts
            the failure on the card, and the record stays on the previous one
  unset     a record whose fresh is not a mark picks its conversation up as before
  refused   an empty text, a file path that is not absolute and a lane with no
            record are turned down, with nothing changed

When a handoff is due, and the safe moment (the stand-in's usage reports set
with FAKE_ACP_USAGE):

  due       a conversation at or above the threshold (67 percent of the window
            its agent reports by default) is due, written once while it stays
            so; a report with no positive size makes nothing due; one already
            above the threshold when the operator starts is due at its next
            report, not before its card
  tuned     lowering the threshold makes a running conversation due at once and
            raising it clears the mark; one raised while the agent is off clears
            it before the agent's next card; any whole percent from 1 to 99 is
            followed, and a value outside that range is the default
  compact   a report under the threshold clears a due handoff, with a line in the
            log saying the agent compacted the conversation
  moment    the safe moment comes once nothing of the agent runs: the lane takes
            no card from it, the board keeps the cards and the reminders that
            come meanwhile waiting, no second agent starts for the lane, and
            when no handoff goes ahead the old conversation takes them all;
            cards that come before the moment go to the old conversation
  running   no safe moment while a turn, a turn held for a worker, a background
            command's tool call, a process a command started or a request for
            the person's OK is open; nor, with a scripted client, while a card
            is being handed over or claimed, a cut-off card waits, an answer or
            blocked steps are owed, or late work is being gathered
  alone     with no handoff step built, a due lane at its safe moment takes and
            answers its next card, and no listen call is cut for it
  setting   the threshold is a board setting only the board's pages and the
            signed-in phone save, and it reaches the operator in its poll's
            answer, this Mac's and a paired server's

    python3 -B -m unittest tests/test_operator_handoff.py -v
"""

import calendar
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_names  # noqa: E402
import agent_operator  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
FIXED = calendar.timegm((2026, 11, 6, 22, 13, 51))      # the clock at the first conversation's start
LATER = FIXED + 3600                                    # and at the new conversation's
MINUTE = 60.0
HANDOFF = ("Handoff from the previous conversation.\n\nThe release checklist is half done; the person approved "
           "the new icon on Tuesday. Nothing is running.")
SERVER = {}


def server():
    """The board's server.py, loaded once, its logs in a /tmp folder."""
    if "module" not in SERVER:
        logs = tempfile.mkdtemp(prefix="operator-handoff-logs-", dir="/tmp")
        SERVER["logs"] = logs
        before = os.environ.get("FACILITATOR_LOG_DIR")
        os.environ["FACILITATOR_LOG_DIR"] = logs
        try:
            spec = importlib.util.spec_from_file_location("facilitator_server_handoff", HERE.parent / "server.py")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        finally:
            if before is None:
                os.environ.pop("FACILITATOR_LOG_DIR", None)
            else:
                os.environ["FACILITATOR_LOG_DIR"] = before
        SERVER["module"] = module
    return SERVER["module"]


class Handoff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-handoff-", dir="/tmp")).resolve()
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
        if SERVER.get("logs"):
            shutil.rmtree(SERVER["logs"], ignore_errors=True)

    # -- helpers
    def setUp(self):
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        Handoff.count = getattr(Handoff, "count", 0) + 1
        self.prompts = self.root / ("prompts-%d.log" % Handoff.count)
        self.log = self.root / ("fake-%d.log" % Handoff.count)
        self.sessions = self.root / ("sessions-%d.json" % Handoff.count)
        self.usage = self.root / ("usage-%d.json" % Handoff.count)
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume", "FAKE_ACP_SESSIONS": str(self.sessions),
                    "FAKE_ACP_USAGE": str(self.usage)}
        self.shift = 0.0
        real = time.monotonic
        patches = [mock.patch.object(acp, "clock", lambda: real() + self.shift),
                   mock.patch.object(lanes, "QUIET_EVERY", 0.2)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def generation(self, entry=None, **env):
        """A Lanes on the shared record: the operator of one run of the program."""
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}, **(entry or {})}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"})
        mine.notes = notes
        self.addCleanup(mine.close_all)
        return mine

    def lane(self, name):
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

    def entry(self, lane):
        record = json.loads((self.folder / "agents.json").read_text())["agents"]
        return next((e for e in record if e["lane"] == lane), None)

    def logged(self, key):
        if not self.log.exists():
            return []
        return [json.loads(line)[key] for line in self.log.read_text().splitlines() if key in json.loads(line)]

    def picked_up(self):
        return [(p["how"], p["sessionId"]) for p in self.logged("picked_up")]

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]

    def started(self, name, entry=None, wait=None, **env):
        """A running agent that has answered one card and is idle. wait, when
        given, is how long each of its listen calls waits."""
        lane, folder = self.lane(name)
        mine = self.generation(entry, **env)
        if wait is not None:
            mine.wait_seconds = wait
        with mock.patch.object(lanes, "now", lambda: FIXED):
            mine.start(lane, "fake", "", "haiku", str(folder), name)
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        return mine, lane, folder

    def next_card(self, mine, lane, folder, words, title="Second"):
        """A card on the lane, which the board wants started: the lane's next start."""
        card = self.say(lane, title, words)
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(),
                   "trusted": True}]
        with mock.patch.object(lanes, "now", lambda: LATER):
            for thread in mine.want(wanted):
                thread.join(60)
        return card

    def first_prompt(self, lane, folder, card, title="Second"):
        """The first prompt of a conversation started from HANDOFF, up to the card's words."""
        return (lanes.INTRO.format(project=folder.name, lane=lane) + "\n\n" + lanes.PREVIOUS_LINE + "\n\n"
                + HANDOFF + "\n\nCard %s: %s\n\n" % (card, title))

    def move(self, minutes):
        self.shift += minutes * MINUTE

    def stays(self, mine, lane, seconds=1.0):
        time.sleep(seconds)
        self.assertEqual(mine.running(), [lane], mine.notes)
        self.assertEqual(self.entry(lane)["state"], "running")

    def use(self, used, size=200000):
        """The stand-in's usage reports from now on: used of size tokens."""
        self.usage.write_text(json.dumps({"used": used, "size": size}))

    def stage(self, lane):
        return ((self.entry(lane) or {}).get("handoff") or {}).get("stage")

    def said(self, mine, words):
        """How many lines of the operator's log hold words."""
        return len([n for n in list(mine.notes) if words in n])

    def unread(self, lane):
        status, said = self.board.call("GET", "/unread?owner=" + lane)
        self.assertEqual(status, 200, said)
        return said["queued"]

    def hook(self, mine, hold=None):
        """What comes after the safe moment, recorded: for each call, whether
        the agent took no card then, the turns open and the prompts sent so
        far. It waits for hold (an Event) when given, then answers that no
        handoff went ahead, as the operator's own step does."""
        calls = []

        def hand_off(one):
            calls.append({"off_now": one._off_now, "open": one.client.turns_open(), "prompts": len(self.prompts_seen())})
            if hold is not None:
                hold.wait(90)
            return False

        mine.hand_off = hand_off
        return calls

    # -- fresh
    def test_the_next_card_after_start_fresh_opens_a_new_conversation_with_the_text_first(self):
        mine, lane, folder = self.started("fresh")
        before = self.entry(lane)
        pgid = mine._running[lane].client.pgid
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        self.assertEqual(mine.running(), [])
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertEqual(self.logged("closed"), ["fake-session-1"])
        ended = self.entry(lane)
        self.assertEqual((ended["state"], ended["session"], ended["name"]), ("off", "fake-session-1", before["name"]))
        self.assertEqual((ended["fresh"]["doc"], ended["fresh"]["session"]), (None, None))
        self.assertNotIn("release checklist", (self.folder / "agents.json").read_text())       # no message text
        self.assertTrue(any("starts a new conversation from the previous one's handoff" in n for n in mine.notes))

        card = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertEqual(self.logged("new_session"), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.picked_up(), [])
        first = self.prompts_seen()[-1]
        self.assertTrue(first.startswith(self.first_prompt(lane, folder, card)), first)
        self.assertTrue(first.endswith("words of the second card"))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        moved = self.entry(lane)
        self.assertEqual(moved["past_sessions"], ["fake-session-1"])
        self.assertIsNone(moved["fresh"])
        self.assertEqual(moved["name"], lanes.agent_name(lane, "opus", LATER))
        self.assertNotEqual(moved["name"], before["name"])
        self.assertEqual((moved["state"], moved["introduced"], moved["started"]), ("running", True, LATER))
        self.assertNotIn("release checklist", (self.folder / "agents.json").read_text())
        # the next card goes on in the new conversation, and nothing is said again
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))
        self.assertEqual(sum(lanes.PREVIOUS_LINE in p for p in self.prompts_seen()), 1)

    # -- commit
    def test_the_record_moves_to_the_new_conversation_only_once_its_first_turn_ends(self):
        mine, lane, folder = self.started("commit", FAKE_ACP_TAKES="3")
        before = self.entry(lane)
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        during = self.entry(lane)
        self.assertEqual((during["session"], during["name"], during.get("past_sessions")),
                         ("fake-session-1", before["name"], None))
        self.assertEqual(during["fresh"]["session"], "fake-session-2")
        self.assertEqual(during["started"], FIXED)
        board = server()
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-1", "fake-session-2"])
        self.assertEqual(self.reply_of(card), "ECHO: take your time")
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        after = self.entry(lane)
        self.assertEqual((after["past_sessions"], after["fresh"]), (["fake-session-1"], None))
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-2", "fake-session-1"])
        self.assertTrue(any("the record moved to it" in n for n in mine.notes), mine.notes)

    def test_the_board_counts_each_conversation_once(self):
        board = server()
        data = Path(tempfile.mkdtemp(prefix="operator-handoff-data-", dir="/tmp"))
        self.addCleanup(shutil.rmtree, data, True)
        (data / "operator").mkdir()
        entries = [{"lane": "a", "session": "s2", "past_sessions": ["s1", "s2"], "fresh": {"session": "s2"}},
                   {"lane": "b", "session": "s3", "fresh": {"doc": None, "since": 1, "session": None}},
                   {"lane": "c", "session": "s4", "fresh": "not a mark"}]
        (data / "operator" / "agents.json").write_text(json.dumps({"version": 1, "agents": entries}))
        with mock.patch.object(board, "DATA", data):
            self.assertEqual(board._operator_session_ids(), ["s2", "s1", "s3", "s4"])

    # -- running
    def test_nothing_ends_while_a_turn_is_open(self):
        mine, lane, _ = self.started("turn-open", FAKE_ACP_STALL="1")
        self.say(lane, "Stuck", "stall here")
        self.assertTrue(until(lambda: self.board.holds_claim(lane), 10))
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))
        self.assertEqual(self.logged("closed"), [])

    def test_nothing_ends_while_a_tool_call_is_open_and_the_agent_takes_cards_after(self):
        mine, lane, _ = self.started("call-open", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: mine._running[lane].client.open_calls() == 0, 10))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        self.assertEqual(mine.running(), [])

    def test_nothing_ends_while_a_request_for_the_persons_ok_waits(self):
        mine, lane, _ = self.started("asking", FAKE_ACP_PERMISSION="both")
        self.say(lane, "Ask", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15))
        self.assertFalse(mine.start_fresh(lane, HANDOFF))
        self.stays(mine, lane)
        self.assertNotIn("fresh", self.entry(lane))

    # -- off
    def test_an_agent_that_went_off_gets_the_mark_alone(self):
        mine, lane, folder = self.started("went-off")
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.entry(lane)["state"], "off")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        marked = self.entry(lane)
        self.assertEqual((marked["state"], marked["session"]), ("off", "fake-session-1"))
        self.assertIsInstance(marked["fresh"], dict)
        self.assertEqual(self.logged("closed"), ["fake-session-1"])      # going off closed it, nothing else
        card = self.next_card(mine, lane, folder, "words after the quiet")
        self.assertEqual(self.reply_of(card), "ECHO: words after the quiet")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card)))
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))
        self.assertEqual(self.entry(lane)["past_sessions"], ["fake-session-1"])

    # -- restart
    def test_a_restart_during_the_first_turn_picks_the_old_conversation_up_and_keeps_the_mark(self):
        mine, lane, folder = self.started("restart-mid", FAKE_ACP_STALL="1")
        doc = self.root / "handoff-restart-mid.md"
        doc.write_text(HANDOFF)
        self.assertTrue(mine.start_fresh(lane, HANDOFF, str(doc)))
        card = self.next_card(mine, lane, folder, "stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 10))
        self.assertEqual(self.entry(lane)["fresh"]["session"], "fake-session-2")
        mine.close_all()        # the operator ends in the middle of the new conversation's first turn
        left = self.entry(lane)
        self.assertEqual((left["state"], left["session"], left["working"]), ("running", "fake-session-1", [card]))

        again = self.generation(FAKE_ACP_STALL="1")
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [lane], again.notes)
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept["name"], kept.get("past_sessions")),
                         ("fake-session-1", left["name"], None))
        self.assertEqual((kept["fresh"]["doc"], kept["fresh"]["session"]), (str(doc), "fake-session-2"))
        # the card the restart cut off goes to the previous conversation, which is not told what it is again
        self.assertTrue(until(lambda: len(self.prompts_seen()) == 3, 10))
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))

    def test_a_restart_before_the_next_card_starts_the_new_conversation_from_the_marks_file(self):
        mine, lane, folder = self.started("restart-doc")
        doc = self.root / "handoff-restart-doc.md"
        doc.write_text(HANDOFF)
        self.assertTrue(mine.start_fresh(lane, HANDOFF, str(doc)))
        mine.close_all()
        again = self.generation()
        for thread in again.reload():
            thread.join(60)
        self.assertEqual(again.running(), [])
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertTrue(self.prompts_seen()[-1].startswith(self.first_prompt(lane, folder, card)))
        self.assertEqual(self.picked_up(), [])
        self.assertTrue(until(lambda: self.entry(lane)["session"] == "fake-session-2", 10))

    def test_a_restart_before_the_next_card_with_no_file_goes_on_with_the_old_conversation(self):
        mine, lane, folder = self.started("restart-no-doc")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        mine.close_all()
        again = self.generation()
        card = self.next_card(again, lane, folder, "words after the restart")
        self.assertEqual(self.reply_of(card), "ECHO: words after the restart")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept["fresh"], kept.get("past_sessions")), ("fake-session-1", None, None))
        self.assertTrue(any("did not start a new conversation from a handoff" in n for n in again.notes), again.notes)
        self.assertNotIn(lanes.PREVIOUS_LINE, self.prompts_seen()[-1])

    # -- fails
    def test_a_new_conversation_that_cannot_start_has_the_old_one_picked_up(self):
        mine, lane, folder = self.started("start-fails")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        mine.table["fake"]["env"]["FAKE_ACP_NEW_SESSION"] = "fail"
        card = self.next_card(mine, lane, folder, "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        kept = self.entry(lane)
        self.assertEqual((kept["state"], kept["session"], kept.get("past_sessions")), ("running", "fake-session-1", None))
        self.assertIsInstance(kept["fresh"], dict)      # kept for the next try
        self.assertTrue(any("could not start a new conversation" in n for n in mine.notes), mine.notes)
        self.assertTrue(self.prompts_seen()[-1].startswith("Card %s:" % card))

    def test_a_new_conversation_that_fails_on_its_card_leaves_the_record_on_the_old_one(self):
        mine, lane, folder = self.started("turn-fails", FAKE_ACP_CRASH="1")
        self.assertTrue(mine.start_fresh(lane, HANDOFF))
        card = self.next_card(mine, lane, folder, "crash here")
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "failed", 20), mine.notes)
        kept = self.entry(lane)
        self.assertEqual((kept["session"], kept.get("past_sessions")), ("fake-session-1", None))
        self.assertEqual(kept["failures"], {"card": card, "count": 1})
        self.assertEqual(kept["fresh"]["session"], "fake-session-2")
        board = server()
        with mock.patch.object(board, "DATA", self.board.data):
            self.assertEqual(board._operator_session_ids(), ["fake-session-1", "fake-session-2"])

    # -- the record
    def test_a_record_whose_fresh_is_not_a_mark_picks_its_conversation_up(self):
        lane, folder = self.lane("unset")
        self.sessions.write_text(json.dumps(["fake-session-1"]))
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                 "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto", "usage": None,
                 "state": "off", "reason": None, "introduced": True, "fresh": "not a mark"}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        mine = self.generation()
        card = self.next_card(mine, lane, folder, "words of a card")
        self.assertEqual(self.reply_of(card), "ECHO: words of a card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertEqual(self.logged("new_session"), [])

    def test_an_empty_text_a_relative_path_and_an_unknown_lane_are_turned_down(self):
        mine, lane, _ = self.started("refused")
        before = self.entry(lane)
        self.assertFalse(mine.start_fresh(lane, "  \n"))
        self.assertFalse(mine.start_fresh(lane, HANDOFF, "handoffs/relative.md"))
        self.assertFalse(mine.start_fresh("no-such-lane", HANDOFF))
        self.assertEqual(self.entry(lane), before)
        self.assertEqual(mine.running(), [lane])

    # -- due
    def test_a_conversation_at_or_above_the_threshold_is_due_once_while_it_stays_so(self):
        self.use(133999)        # just under 67 percent of 200000
        mine, lane, _ = self.started("due-once")
        self.assertIsNone(self.entry(lane).get("handoff"))
        self.use(134000)        # 67 percent
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        marked = self.entry(lane)["handoff"]
        self.assertEqual((marked["doc"], marked["tries"]), (None, 0))
        self.assertIsInstance(marked["since"], int)
        self.use(150000)
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(until(lambda: self.entry(lane)["usage"] == {"used": 150000, "size": 200000}, 10))
        self.assertEqual(self.entry(lane)["handoff"], marked)       # written once
        self.assertEqual(self.said(mine, "a handoff is due for lane %s" % lane), 1)
        self.assertEqual(self.said(mine, "at 67% of its context window (134000 of 200000 tokens), at or above "
                                         "the auto-handoff threshold of 67%"), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])       # nothing else changed
        self.assertNotIn("words of the", (self.folder / "agents.json").read_text())

    def test_a_report_with_no_positive_size_makes_nothing_due(self):
        self.use(1000)
        mine, lane, _ = self.started("no-size")
        for report in ({"used": 190000}, {"used": 190000, "size": 0}, {"used": 190000, "size": -5}):
            self.usage.write_text(json.dumps(report))
            card = self.say(lane, "Card", "words")
            self.assertEqual(self.reply_of(card), "ECHO: words")
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertIsNone(self.entry(lane).get("handoff"))
        self.assertEqual(self.said(mine, "a handoff is due"), 0)

    def test_a_conversation_already_above_the_threshold_is_due_at_its_next_report(self):
        lane, folder = self.lane("above")
        self.sessions.write_text(json.dumps(["fake-session-1"]))
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                 "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto",
                 "usage": {"used": 700000, "size": 1000000}, "state": "off", "reason": None, "introduced": True}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        self.use(700000, 1000000)
        mine = self.generation()
        calls = self.hook(mine)
        card = self.say(lane, "Card", "words of a card")
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(), "trusted": True}]
        for thread in mine.want(wanted):
            thread.join(60)
        # the card goes to the conversation as before; its report makes it due
        self.assertEqual(self.reply_of(card), "ECHO: words of a card")
        self.assertEqual(self.picked_up(), [("resume", "fake-session-1")])
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.assertEqual(calls, [])
        self.assertEqual(self.said(mine, "at 70% of its context window (700000 of 1000000 tokens)"), 1)

    # -- tuned
    def test_lowering_the_threshold_makes_a_conversation_due_and_raising_it_clears_the_mark(self):
        self.use(140000)        # 70 percent
        mine, lane, _ = self.started("tuned")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))      # at the default, 67
        mine.follow_handoff(80)
        self.assertIsNone(self.entry(lane)["handoff"])
        self.assertEqual(self.said(mine, "the auto-handoff threshold is now 80%, above the conversation's 70%"), 1)
        mine.follow_handoff("75")       # a saved value's digits
        self.assertEqual(mine.handoff_percent, 75)
        self.assertIsNone(self.entry(lane)["handoff"])
        mine.follow_handoff(70)
        self.assertEqual(self.stage(lane), "due")       # 70 of 70: at it
        mine.follow_handoff("33")       # any whole percent from 1 to 99 is followed
        self.assertEqual(mine.handoff_percent, 33)
        self.assertEqual(self.stage(lane), "due")
        mine.follow_handoff("150")      # outside the range: the default
        self.assertEqual(mine.handoff_percent, agent_names.HANDOFF_DEFAULT)
        self.assertEqual(self.stage(lane), "due")
        self.assertEqual(self.said(mine, "the auto-handoff threshold is 67% of a conversation's context window"), 1)
        self.assertEqual(mine.running(), [lane])

    def test_a_threshold_raised_while_the_agent_is_off_clears_the_mark_before_its_next_card(self):
        self.use(140000)
        mine, lane, folder = self.started("raised-off")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.move(34)
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.stage(lane), "due")       # the record keeps it while the agent is off
        mine.follow_handoff(80)
        self.assertEqual(self.stage(lane), "due")       # judged at its next look
        calls = self.hook(mine)
        card = self.next_card(mine, lane, folder, "words after the quiet")
        self.assertEqual(self.reply_of(card), "ECHO: words after the quiet")
        self.assertIsNone(self.entry(lane)["handoff"])
        self.assertEqual(calls, [])
        self.assertEqual(self.said(mine, "the auto-handoff threshold is now 80%"), 1)

    # -- compact
    def test_the_agents_own_compaction_clears_a_due_handoff(self):
        self.use(150000)
        mine, lane, _ = self.started("compacted")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.use(20000)
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.entry(lane)["handoff"] is None, 10))
        self.assertEqual(self.said(mine, "a handoff is no longer due for lane %s: its agent compacted the conversation "
                                         "to 10%% of its context window, under the auto-handoff threshold of 67%%"
                                   % lane), 1)
        # due again once it fills again
        self.use(160000)
        card = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the third card")
        self.assertTrue(until(lambda: self.stage(lane) == "due", 10))
        self.assertEqual(self.said(mine, "a handoff is due for lane %s" % lane), 2)

    # -- moment
    def test_from_the_safe_moment_the_lane_takes_no_card_and_cards_and_reminders_wait_on_the_board(self):
        self.use(1000)
        mine, lane, folder = self.started("moment", wait=2)
        hold = threading.Event()
        self.addCleanup(hold.set)
        calls = self.hook(mine, hold)
        self.goes_ahead()
        self.use(150000)
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: calls, 10), mine.notes)
        # nothing of the agent runs, and it takes no card
        self.assertEqual((calls[0]["off_now"], calls[0]["open"]), (True, 0))
        told = len(self.prompts_seen())
        waiting = self.say(lane, "Third", "words that wait")
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 2))
        status, said = self.board.call("POST", "/schedule?box=" + card,
                                       json.dumps({"text": "Check the build", "at": at}))
        self.assertEqual(status, 200, said)
        # the board wants the lane, and no second agent starts for it
        wanted = [{"lane": lane, "folder": str(folder), "project": folder.name, "since": time.time(),
                   "trusted": True}]
        self.assertEqual(mine.want(wanted), [])
        # the card and the reminder wait on the board (it looks at its schedules every 30 seconds)
        self.assertTrue(until(lambda: self.unread(lane) >= 2, 45))
        self.assertFalse(self.board.holds_claim(lane))
        self.assertEqual(len(self.prompts_seen()), told)
        self.assertEqual(len(calls), 1)
        self.assertEqual(self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane), 1)
        hold.set()
        # no handoff went ahead, so the old conversation takes both
        self.assertEqual(self.reply_of(waiting), "ECHO: words that wait")
        self.assertTrue(until(lambda: any("Check the build" in p for p in self.prompts_seen()), 20))
        self.assertTrue(until(lambda: self.unread(lane) == 0, 10))
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(self.picked_up(), [])
        self.assertEqual(mine.running(), [lane])
        self.assertEqual(self.stage(lane), "due")

    def test_cards_that_come_before_the_safe_moment_go_to_the_old_conversation(self):
        self.use(150000)
        mine, lane, _ = self.started("before", wait=2, FAKE_ACP_TAKES="2")
        self.assertTrue(until(lambda: self.said(mine, "reached a safe moment") == 1, 10), mine.notes)
        self.goes_ahead()
        calls = self.hook(mine)
        first = self.say(lane, "Long", "take your time")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [first], 10))
        second = self.say(lane, "Meanwhile", "words that came meanwhile")
        self.assertEqual(self.reply_of(first), "ECHO: take your time")
        self.assertEqual(self.reply_of(second), "ECHO: words that came meanwhile")
        self.assertTrue(until(lambda: calls, 10), mine.notes)
        # the moment came only after both were handed to the same conversation
        self.assertEqual(calls[0]["open"], 0)
        self.assertGreaterEqual(calls[0]["prompts"], 3)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])

    # -- running
    def nothing_comes(self, calls, count, seconds=1.5):
        time.sleep(seconds)
        self.assertEqual(len(calls), count)

    def goes_ahead(self):
        """For this test, a handoff can go ahead (HANDOFF_GOES_AHEAD), and a due
        conversation's listen calls wait a second."""
        for patch in (mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True),
                      mock.patch.object(lanes, "HANDOFF_LISTEN", 1)):
            patch.start()
            self.addCleanup(patch.stop)

    def due_and_idle(self, name, entry=None, **env):
        """A running agent whose handoff is due and whose first safe moment has
        come and gone, the recorded step in place, a handoff able to go ahead."""
        self.goes_ahead()
        self.use(1000)
        mine, lane, folder = self.started(name, entry, wait=2, **env)
        calls = self.hook(mine)
        self.use(150000)
        card = self.say(lane, "Due", "words that make it due")
        self.assertEqual(self.reply_of(card), "ECHO: words that make it due")
        self.assertTrue(until(lambda: len(calls) == 1, 10), mine.notes)
        return mine, lane, calls

    def test_no_safe_moment_while_a_turn_is_open(self):
        mine, lane, calls = self.due_and_idle("moment-turn", FAKE_ACP_STALL="1")
        self.say(lane, "Stuck", "stall here")
        self.assertTrue(until(lambda: self.board.holds_claim(lane), 10))
        self.nothing_comes(calls, 1)

    def test_no_safe_moment_while_a_turn_is_held_for_a_worker(self):
        mine, lane, calls = self.due_and_idle("moment-worker", FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base,
                                              FAKE_ACP_KEY_FILE=str(self.board.key_file))
        held = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(held), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(mine._running[lane].client.turns_open(), 1)
        self.nothing_comes(calls, 1)
        # the next card ends the held turn; once the worker's result is in, the moment comes
        card = self.say(lane, "Short one", "a plain question")
        self.assertEqual(self.reply_of(card), "ECHO: a plain question")
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)
        self.assertEqual(calls[1]["open"], 0)

    def test_no_safe_moment_while_a_background_commands_tool_call_is_open(self):
        mine, lane, calls = self.due_and_idle("moment-call", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        self.nothing_comes(calls, 1)
        card = self.say(lane, "End", "end the call")
        self.assertEqual(self.reply_of(card), "ECHO: end the call")
        self.assertTrue(until(lambda: len(calls) == 2, 10), mine.notes)

    def test_no_safe_moment_while_a_process_a_command_started_runs(self):
        mine, lane, calls = self.due_and_idle("moment-process", {"group_check": True}, FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Spawn", "spawn a process")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        pid = self.logged("spawned")[0]
        self.addCleanup(self.end_process, pid)
        self.assertEqual(mine._running[lane].client.new_processes(), 1)
        self.nothing_comes(calls, 1)
        os.kill(pid, 9)
        self.assertTrue(until(lambda: len(calls) == 2, 15), mine.notes)

    def test_no_safe_moment_while_a_request_for_the_persons_ok_waits(self):
        mine, lane, calls = self.due_and_idle("moment-asking", FAKE_ACP_PERMISSION="both")
        self.say(lane, "Ask", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15))
        self.nothing_comes(calls, 1)

    @staticmethod
    def end_process(pid):
        try:
            os.kill(pid, 9)
        except OSError:
            pass

    # -- alone
    def test_with_no_handoff_step_a_due_lane_at_its_safe_moment_takes_and_answers_its_next_card(self):
        self.assertFalse(lanes.HANDOFF_GOES_AHEAD)
        self.use(150000)
        # short listen calls, so the top of the listen loop, where the safe moment is taken, comes often
        mine, lane, _ = self.started("alone", wait=1)
        one = mine._running[lane]
        cuts = []
        cut = one.api.cut
        one.api.cut = lambda route: (cuts.append(route), cut(route))
        self.assertTrue(until(lambda: self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane),
                              15), mine.notes)
        for words in ("words after the safe moment", "and more words"):
            card = self.say(lane, "Next", words)
            self.assertEqual(self.reply_of(card), "ECHO: " + words)
            self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
            time.sleep(2.5)     # past more listen calls, each with the safe moment at its top
        self.assertEqual(cuts, [])
        self.assertTrue(until(lambda: not one._off_now, 5))
        self.assertEqual(self.stage(lane), "due")
        self.assertEqual(self.said(mine, "reached a safe moment for the due handoff of lane %s" % lane), 1)
        self.assertEqual(self.logged("new_session"), ["fake-session-1"])
        self.assertEqual(mine.running(), [lane])


# -- the safe moment's test, with a scripted client -------------------------------------

class Client:
    """What the safe moment asks of an agent's client: nothing open, unless set."""

    def __init__(self):
        self.turns = self.calls = self.asks = self.processes = 0

    def turns_open(self):
        return self.turns

    def open_calls(self):
        return self.calls

    def asking(self):
        return self.asks

    def new_processes(self):
        return self.processes


class Owner:
    """The few parts of the Lanes the safe moment and the rule reach."""

    def __init__(self, folder):
        self.base, self.key_file, self.seal_file = "http://127.0.0.1:9", Path(folder) / "agent.key", None
        self.record = lanes.Record(folder)
        self.notes = []
        self.handoff_percent = None
        self.calls = []

    def note(self, words):
        self.notes.append(words)

    def hand_off(self, mine):
        self.calls.append(mine._off_now)
        return False


class Moment(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-handoff-moment-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.owner = Owner(self.root)
        self.mine = lanes.Orchestrator(self.owner, "demo", "fake", "demo-opus-20261110_000000Z", "", "/tmp", "demo")
        self.mine.client, self.mine.table, self.mine._listening = Client(), {"fake": {"group_check": True}}, True
        self.owner.record.put({"lane": "demo", "name": self.mine.name, "agent": "fake", "state": "running",
                               "usage": None})

    def report(self, used, size=200000):
        self.mine._usage({"sessionUpdate": "usage_update", "used": used, "size": size})

    def due(self):
        return ((self.owner.record.get("demo") or {}).get("handoff") or {}).get("stage") == "due"

    def test_the_rule_is_at_or_above_the_threshold_of_a_positive_size(self):
        self.report(133999)
        self.assertFalse(self.due())
        with mock.patch.object(lanes, "now", lambda: LATER):
            self.report(134000)
        self.assertEqual(self.owner.record.get("demo")["handoff"],
                         {"stage": "due", "since": LATER, "doc": None, "tries": 0})
        for used, size in ((10, 0), (10, -1), (10, True), (True, 200000), (-1, 200000)):
            self.mine._judge({"used": used, "size": size}, "compacted")
            self.assertTrue(self.due(), (used, size))       # such a report says nothing
        self.assertFalse(lanes._over(None, 67) or lanes._over({"used": 1}, 67))

    def test_a_handoff_further_on_than_due_is_left_to_its_own_steps(self):
        self.owner.record.update("demo", handoff={"stage": "writing", "since": 1, "doc": None, "tries": 1})
        self.report(1000)
        self.report(190000)
        self.assertEqual(self.owner.record.get("demo")["handoff"]["stage"], "writing")
        self.assertEqual(self.owner.notes, [])

    def test_the_safe_moment_when_nothing_runs_takes_no_card_while_it_lasts(self):
        self.report(150000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True])      # the step after it saw the agent taking no card
        self.assertFalse(self.mine._off_now)            # and it takes cards again at once
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [True, True])
        self.assertEqual(len([n for n in self.owner.notes if "reached a safe moment" in n]), 1)
        # due anew after a compaction, it is said again
        self.report(1000)
        self.report(150000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(len([n for n in self.owner.notes if "reached a safe moment" in n]), 2)

    def test_no_safe_moment_when_nothing_is_due(self):
        self.report(1000)
        self.assertTrue(self.mine._moment())
        self.assertEqual(self.owner.calls, [])
        self.assertFalse(self.mine._off_now)

    def test_no_safe_moment_while_any_work_of_the_agent_runs(self):
        self.report(150000)
        hand = lanes._Hand({"box": "m1"}, 1, "words")
        work = {
            "a turn open": lambda m: setattr(m.client, "turns", 1),
            "a tool call open": lambda m: setattr(m.client, "calls", 1),
            "a request in the client": lambda m: setattr(m.client, "asks", 1),
            "a process a command started": lambda m: setattr(m.client, "processes", 1),
            "a card being handed over": lambda m: setattr(m, "_claiming", True),
            "a claim kept for an open turn": lambda m: setattr(m, "_kept", (1, "receipt")),
            "a hand-over not finished": lambda m: m._open_hands.add(hand),
            "a cut-off card": lambda m: m._cut_off.append("m1"),
            "a request asked on a card": lambda m: setattr(m, "_asking", object()),
            "a request waiting to be asked": lambda m: m._requests.append(object()),
            "an answer owed its claim": lambda m: m._early.setdefault("m1", []).append(object()),
            "blocked steps owed a card": lambda m: m._owed.setdefault("m1", []).append({}),
            "blocked steps being gathered": lambda m: setattr(m, "_gathering", True),
            "late work ended": lambda m: m._late_work.append(("m1", "a build", "completed")),
            "late work being gathered": lambda m: setattr(m, "_late_gathering", True),
        }
        for name, start in work.items():
            with self.subTest(name):
                self.setUp()
                self.report(150000)
                start(self.mine)
                self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False))
                self.assertTrue(self.mine._moment())
                self.assertEqual(self.owner.calls, [])
                self.assertFalse(self.mine._off_now)

    def test_a_due_handoff_asks_the_board_at_its_moment_and_never_shortens_a_wait_with_no_step(self):
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False))      # nothing is due
        self.report(150000)
        self.assertEqual(self.mine._listen_wait(), (0, True))       # the moment may have come: the board is asked
        self.assertFalse(self.mine._off_now)                        # and looking takes no card away
        self.mine._moment()
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False))      # taken: not again yet
        self.mine.client.turns = 1
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False))      # no handoff step: as any
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False))
        self.mine.client.turns = 0
        self.assertEqual(self.mine._listen_wait(), (0, True))       # something ran since: looked for again

    def test_after_a_look_that_found_a_card_waiting_the_next_listen_call_waits_for_it(self):
        self.report(150000)
        self.mine._held_back = True
        self.assertEqual(self.mine._listen_wait(), (lanes.WAIT_SECONDS, False))
        self.assertEqual(self.mine._listen_wait(), (0, True))
        self.mine._held_back = True
        with mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", True):
            self.assertEqual(self.mine._listen_wait(), (lanes.HANDOFF_LISTEN, False))

    def test_what_waits_for_the_lane_is_read_off_the_boards_unread_count(self):
        class Api:
            def __init__(self, answer):
                self.answer, self.asked = answer, []

            def call(self, method, route, query=None, timeout=30):
                self.asked.append((method, route, query))
                if isinstance(self.answer, Exception):
                    raise self.answer
                return self.answer

        for answer, waits in (((200, {"queued": 0, "claimed": 0}), False), ((200, {"queued": 2, "claimed": 0}), True),
                              ((403, {"error": "no"}), True), ((200, None), True),
                              (lanes.cards.BoardError("the board did not answer"), True)):
            with self.subTest(answer=answer):
                self.mine.api = Api(answer)
                self.assertEqual(self.mine._lane_waits(), waits)
                self.assertEqual(self.mine.api.asked, [("GET", "/unread", {"owner": "demo"})])

    def test_going_off_and_the_safe_moment_are_never_decided_together(self):
        self.report(150000)
        self.assertTrue(self.mine._settling.acquire(blocking=False))     # the quiet watch is deciding
        try:
            self.assertTrue(self.mine._moment())
            self.assertEqual(self.owner.calls, [])
        finally:
            self.mine._settling.release()
        self.mine._moment()
        self.assertEqual(self.owner.calls, [True])


# -- the setting: on the board, and in the operator's poll ------------------------------

class Setting(unittest.TestCase):
    """The threshold as Settings saves it, on the board with its lock on, and as
    the operator hears it in its poll's answer."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-handoff-setting-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table={},
                                    home=str(cls.board.home), note=cls.notes.append)
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                           cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.lanes.handoff_percent is not None, 30), "the operator heard no poll answer"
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
        if SERVER.get("logs"):
            shutil.rmtree(SERVER["logs"], ignore_errors=True)

    def values(self):
        status, said = self.board.call("GET", "/settings", page=True)
        self.assertEqual(status, 200)
        return said["values"]

    def save(self, value):
        """The threshold saved as the board's window saves it, put back afterwards."""
        status, said = self.board.call("POST", "/settings", json.dumps({"autohandoff": value}), page=True)
        self.assertEqual(status, 200, said)
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"autohandoff": None}), page=True)
        return said

    def test_any_whole_percent_from_1_to_99_is_a_threshold_and_anything_else_the_default(self):
        self.assertEqual((agent_names.HANDOFF_LOWEST, agent_names.HANDOFF_HIGHEST), (1, 99))
        for value, percent in (("1", 1), ("7", 7), ("07", 7), ("56", 56), ("99", 99), (1, 1), (56, 56), (99, 99),
                               ("0", 67), ("100", 67), ("150", 67), (0, 67), (100, 67), (-5, 67), ("-5", 67),
                               ("7.5", 67), (7.5, 67), (33.0, 67), ("", 67), (" 50", 67), ("abc", 67),
                               (None, 67), (True, 67)):
            with self.subTest(value=value):
                self.assertEqual(agent_names.handoff_percent(value), percent)

    def test_the_default_is_67_percent_of_the_window(self):
        self.assertEqual(agent_names.HANDOFF_DEFAULT, 67)
        self.assertNotIn("autohandoff", self.values())
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 67, 20), self.notes[-5:])

    def test_the_threshold_is_kept_as_a_board_setting_and_reaches_the_operator_at_once(self):
        said = self.save("50")
        self.assertEqual(said["values"]["autohandoff"], "50")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 50, 20), self.notes[-5:])
        self.save("90")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 90, 20), self.notes[-5:])
        # any whole percent from 1 to 99 is followed
        self.save("33")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 33, 20), self.notes[-5:])
        # a value outside the range is kept as it is, and the operator hears the default
        self.save("150")
        self.assertEqual(self.values()["autohandoff"], "150")
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 67, 20), self.notes[-5:])

    def test_an_agents_call_naming_the_threshold_is_refused_and_changes_nothing(self):
        self.save("45")
        before = self.values()
        for changes in ({"autohandoff": "80"}, {"autohandoff": None}, {"autohandoff": "80", "expletives": "1"}):
            with self.subTest(changes=changes):
                status, said = self.board.call("POST", "/settings", json.dumps(changes))
                self.assertEqual(status, 403, said)
                self.assertEqual(said["error"], "the board's pages choose the auto-handoff threshold, not an agent")
                self.assertEqual(self.values(), before)

    def test_the_signed_in_phone_saves_the_threshold(self):
        import bridge_auth
        auth = self.board.data / "bridge-auth.json"
        with mock.patch.object(bridge_auth, "AUTH_FILE", auth), \
                mock.patch.object(bridge_auth, "LOCK_FILE", auth.with_suffix(".lock")):
            bridge_auth.set_password("Fixture-Bridge-7")
            verdict, token = bridge_auth.login("Fixture-Bridge-7")
        self.assertEqual(verdict, "ok")
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"autohandoff": None}), page=True)
        phone = "http://127.0.0.1:%d" % (self.board.port + 1)
        request = urllib.request.Request(phone + "/settings", method="POST",
                                         data=json.dumps({"autohandoff": "55"}).encode(),
                                         headers={"Cookie": "%s=%s" % (bridge_auth.COOKIE, token),
                                                  "Origin": phone, "Sec-Fetch-Site": "same-origin"})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as r:
            self.assertEqual((r.status, json.load(r)["values"]["autohandoff"]), (200, "55"))
        self.assertTrue(until(lambda: self.lanes.handoff_percent == 55, 20), self.notes[-5:])

    def test_a_paired_servers_poll_answer_carries_the_same_threshold(self):
        board = server()
        for saved, sent in (({"autohandoff": "45"}, 45), ({"autohandoff": "33"}, 33), ({"autohandoff": "1"}, 1),
                            ({"autohandoff": "99"}, 99), ({"autohandoff": "0"}, 67), ({"autohandoff": "100"}, 67), ({}, 67)):
            with self.subTest(saved=saved), \
                    mock.patch.object(board, "_settings", {"rev": 1, "values": saved, "spotify": {}}):
                self.assertEqual(board._handoff_now(), sent)
                self.assertEqual(board._RemoteBoard().handoff_percent(), sent)


if __name__ == "__main__":
    unittest.main()
