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

    python3 -B -m unittest tests/test_operator_handoff.py -v
"""

import calendar
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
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
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume", "FAKE_ACP_SESSIONS": str(self.sessions)}
        self.shift = 0.0
        real = time.monotonic
        patches = [mock.patch.object(acp, "clock", lambda: real() + self.shift),
                   mock.patch.object(lanes, "QUIET_EVERY", 0.2)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def generation(self, **env):
        """A Lanes on the shared record: the operator of one run of the program."""
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}}}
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

    def started(self, name, **env):
        """A running agent that has answered one card and is idle."""
        lane, folder = self.lane(name)
        mine = self.generation(**env)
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


if __name__ == "__main__":
    unittest.main()
