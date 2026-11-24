"""The operator brings its agents back when it starts again, against a scratch copy
of the board with its lock on (the agent key and the window's cookie asked for, as
on a real board) on a free pair of ports in a /tmp folder, never 8877, and a
scripted agent that needs no model and no network (fixtures/fake_acp_agent.py).
The operator's end is the operator's own (Lanes.close_all, which a SIGTERM to the
real process runs); its start again is a new Lanes on the same record.

  resume    an agent that offers session/resume is picked up with it, in the
            project's folder, asked for the model recorded again (it starts on
            another model, as a new program does) before any message, and not
            told what it is a second time; the operator's own run brings it back,
            and the agent keeps the name it was given at its start
  set up    a reloaded agent is set up again, model, then mode, then effort (a
            new program starts in default mode at its default effort), and the
            record says so; a record an earlier operator wrote, with the person's
            name for the agent and no effort or mode, is brought back with that
            name, at the default effort, in auto mode, and listens by its model's
            class
  load      an agent that offers only session/load is picked up with that, and the
            history it sends back is read and thrown away: no turn and no token
            use in the record takes any of it
  neither   an agent that offers neither is recorded as failed, with the reason,
            its program ended, and the project can be started again
  unknown   a conversation the agent no longer knows, a folder that is gone and a
            record that names an agent the operator does not know are each
            recorded as failed, with the reason, and start nothing
  again     a card whose turn the end cut off, while the lane still holds it, is
            handed to the reloaded agent again with all the words waiting on it,
            the reminders its claim handed over, and a line saying its earlier turn
            was lost, and answered once
  later     an operator that ends while its agent's reply waits for the board (as
            when one of a later version replaces it) has kept the turn open in the
            record, so the operator that comes back hands the card to the agent
            again, naming the claim's receipt so the board keeps it, and the card
            is answered once
  worker    a card the agent answered itself and then held its turn open on for a
            worker, which the restart ended: the agent is told so in a message with
            no card attached, the operator posts nothing for it, and the turn stays
            open in the record until it ends
  board     a card the lane no longer holds with new words waiting on it is left to
            the board, which hands it out on its own: the agent is told nothing more
  record    the record names the cards whose turns are open, and holds no key and
            no message text
  words     which way back an agent offers (resume before load), a model found again
            by the name it was recorded under, and the line a card handed over again
            ends with
  moved     a project's folder renamed (the board names the new one, folders): an
            agent that is off is picked up in the new folder on the same
            conversation, and its first message says so, once, and again after
            a second rename only if the first was never told; an agent that is
            running is ended and brought back in the new folder, its cut card
            handed again with the line and its worker named as stopped; a lane
            the board stops naming is ended and held until it names it again; an
            agent whose folder is gone when the operator starts waits for the
            board's first answer, and is recorded failed as before when none is
            named; an answer with no folders changes nothing
  version   an operator of an earlier version is not replaced while one of its
            agents is in the middle of a turn, or writing its handoff note (the
            record's handoff says writing): a process waits, and replaces it
            when none is; stopping ends the wait, and nothing is started after

    python3 -B -m unittest tests/test_operator_reload.py -v
"""

import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agent_operator  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, free_pair, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
INTRO_WORDS = "You are the Facilitator orchestrator"


def _gone(pid):
    try:
        os.waitpid(pid, os.WNOHANG)     # a child of this test that has ended is reaped here
    except ChildProcessError:
        pass
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


class Reload(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-reload-", dir="/tmp")).resolve()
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
        self.n = getattr(Reload, "count", 0) + 1
        Reload.count = self.n
        self.prompts = self.root / ("prompts-%d.log" % self.n)
        self.log = self.root / ("fake-%d.log" % self.n)
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log)}
        self.made = []

    def generation(self, entry=None, **env):
        """A Lanes on the shared record, with the scripted agent started with env
        besides the test's own, and entry's fields in its table entry: the
        operator of one run of the program."""
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}, **(entry or {})}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"})
        mine.notes = notes
        self.made.append(mine)
        self.addCleanup(mine.close_all)
        return mine

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, said = self.board.call("POST", "/trust", str(folder), page=True)     # as the folder picker does
        self.assertEqual(status, 200, said)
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

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [untimed(json.loads(line)["prompt"]) for line in self.prompts.read_text().splitlines()]

    def models_seen(self, what="model"):
        """The model (or mode, or effort) the agent was set to at each message, in order."""
        if not self.prompts.exists():
            return []
        return [json.loads(line)[what] for line in self.prompts.read_text().splitlines()]

    def logged(self, key):
        if not self.log.exists():
            return []
        return [json.loads(line)[key] for line in self.log.read_text().splitlines() if key in json.loads(line)]

    def ended(self, mine, lane):
        """The generation ends as the operator does: every program ended, the record left alone."""
        pgid = mine._running[lane].client.pgid
        mine.close_all()
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        # an agent recorded running with nothing open is recorded off when the operator starts (it
        # starts on its next card), so the ways back are tried on one whose turn the end cut off
        path = self.folder / "agents.json"
        record = json.loads(path.read_text())
        for item in record["agents"]:
            if item["lane"] == lane and item["state"] == "running" and not item["working"]:
                item["working"] = ["m0"]
        path.write_text(json.dumps(record))

    def bring_back(self, mine):
        for thread in mine.reload():
            thread.join(60)

    # -- the ways back
    def test_an_agent_offering_resume_is_picked_up_by_resume_and_not_told_again(self):
        lane, folder = self.lane("resume")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Resume")
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        started, name = self.entry(lane)["started"], self.entry(lane)["name"]
        self.assertRegex(name, r"^haiku-default-[0-9a-z]{3}-\d{2}-[1-9]$")
        self.ended(first, lane)
        self.assertEqual(self.entry(lane)["state"], "running")

        # the operator runs again: its own run brings the agent back
        agent_operator.FOLDER = self.folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        second = self.generation(FAKE_ACP_WAY="resume")
        stopping = threading.Event()
        thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), second, stopping), daemon=True)
        thread.start()
        self.addCleanup(thread.join, 30)
        self.addCleanup(stopping.set)
        self.assertTrue(until(lambda: second.running() == [lane], 30), second.notes)

        picked = self.logged("picked_up")
        self.assertEqual(len(picked), 1)
        self.assertEqual((picked[0]["how"], picked[0]["sessionId"]), ("resume", "fake-session-1"))
        self.assertEqual(picked[0]["cwd"], str(folder.resolve()))
        self.assertEqual(picked[0]["meta"], {"marker": "meta"})
        self.assertEqual(second._running[lane].reloaded_by, "resume")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["model"], entry["session"], entry["agent"], entry["name"]),
                         ("running", "Haiku", "fake-session-1", "fake", name))
        self.assertEqual(entry["started"], started)
        # nothing was said to the agent yet
        self.assertEqual(len(self.prompts_seen()), 1)       # the first card, with what it is on top

        card2 = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card2), "ECHO: words of the second card")
        self.assertEqual(self.board.card(card2)["agent"], name)      # the whole code name, kept through the reload
        self.assertEqual(self.models_seen(), ["haiku", "haiku"])      # never on the model it starts on
        self.assertEqual(self.models_seen("mode"), ["auto", "auto"])   # nor in the mode it starts in
        seen = self.prompts_seen()
        self.assertEqual(len(seen), 2)
        self.assertEqual(sum(INTRO_WORDS in p for p in seen), 1)         # told what it is once only
        self.assertTrue(seen[0].startswith(INTRO_WORDS) and seen[1].startswith("Card %s:" % card2))
        self.assertEqual(self.entry(lane)["cards"], [card, card2])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))

    def test_an_agent_offering_only_load_is_picked_up_by_load_and_its_history_is_dropped(self):
        lane, folder = self.lane("load")
        first = self.generation(FAKE_ACP_WAY="load")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Load")
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["usage"] == {"used": 1234, "size": 200000}, 10))
        self.ended(first, lane)

        second = self.generation(FAKE_ACP_WAY="load")
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        self.assertEqual(self.logged("picked_up")[0]["how"], "load")
        self.assertEqual(second._running[lane].reloaded_by, "load")
        time.sleep(0.5)
        # the history the agent sent back (a usage report of 99999 among it) was read and thrown away
        self.assertEqual(self.entry(lane)["usage"], {"used": 1234, "size": 200000})
        card2 = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card2), "ECHO: words of the second card")
        self.assertEqual(self.entry(lane)["usage"], {"used": 1234, "size": 200000})
        self.assertEqual(self.models_seen()[-1], "haiku")

    def test_a_reloaded_agent_is_set_up_again_and_keeps_its_name(self):
        lane, folder = self.lane("set-up-again")
        settings = self.root / ("settings-%d.log" % self.n)
        first = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume", FAKE_ACP_SETTINGS=str(settings))
        first.start(lane, "fake", "", "haiku", str(folder), "Set up")
        before = self.entry(lane)
        self.assertEqual((before["effort"], before["mode"]), ("high", "auto"))
        self.ended(first, lane)

        second = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume", FAKE_ACP_SETTINGS=str(settings))
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        sets = [tuple(json.loads(line)["set"]) for line in settings.read_text().splitlines()]
        self.assertEqual(sets, [("model", "haiku"), ("mode", "auto"), ("effort", "high")] * 2)
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["started"], entry["effort"], entry["mode"]),
                         (before["name"], before["started"], "high", "auto"))
        card = self.say(lane, "After", "words after the reload")
        self.assertEqual(self.reply_of(card), "ECHO: words after the reload")
        self.assertEqual((self.models_seen()[-1], self.models_seen("mode")[-1], self.models_seen("effort")[-1]),
                         ("haiku", "auto", "high"))

    def test_a_record_an_earlier_operator_wrote_is_brought_back_and_given_its_code_name(self):
        lane, folder = self.lane("older-record")
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": ["m0"],
                 "started": 1793800000, "model": "Haiku", "usage": None, "state": "running", "reason": None}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        second = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        kept = self.entry(lane)
        # the person's name for the agent is replaced, once it is picked up, by a code name from the class its
        # set-up found and the day its record says it started; the record had no names and was never told them
        code = "haiku-high-%s-1" % lanes.agent_names.date_code(1793800000)
        self.assertEqual((kept["name"], kept["names"], kept["started"], kept["model"], kept["effort"], kept["mode"]),
                         (code, [code], 1793800000, "Haiku", "high", "auto"))
        card = self.say(lane, "Older", "words for the older agent")
        self.assertEqual(self.reply_of(card), "ECHO: words for the older agent")
        self.assertIn("Your code name is %s:" % code, json.loads(self.prompts.read_text().splitlines()[-1])["prompt"])
        self.assertEqual(self.board.card(card)["agent"], code)

    def test_a_record_with_the_models_id_is_brought_back_on_that_row_when_its_name_is_gone(self):
        # the name "Opus 5.5" is no row of the agent's list now (the fake agent's default list names it "Opus"),
        # but the id the model was recorded under is: the pick-up finds the row by it
        lane, folder = self.lane("model-id")
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": ["m0"],
                 "started": 1793800000, "model": "Opus 5.5", "model_id": "opus", "usage": None,
                 "state": "running", "reason": None}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        settings = self.root / ("settings-%d.log" % self.n)
        second = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume", FAKE_ACP_SETTINGS=str(settings))
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        kept = self.entry(lane)
        self.assertEqual((kept["model"], kept["model_id"]), ("Opus", "opus"))
        sets = [tuple(json.loads(line)["set"]) for line in settings.read_text().splitlines()]
        self.assertEqual([one for one in sets if one[0] == "model"][-1], ("model", "opus"))
        card = self.say(lane, "Id", "words after the id")
        self.assertEqual(self.reply_of(card), "ECHO: words after the id")
        self.assertEqual(self.models_seen()[-1], "opus")

    def test_a_record_without_the_models_id_is_still_found_by_its_name_alone(self):
        # a record saved before the id was kept: the name that no row has is refused, as it always was
        lane, folder = self.lane("no-model-id")
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": ["m0"],
                 "started": 1793800000, "model": "Opus 5.5", "usage": None, "state": "running", "reason": None}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        second = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [])
        kept = self.entry(lane)
        self.assertEqual(kept["state"], "failed")
        self.assertIn("the agent offers no model with 'Opus 5.5' in its id or name", kept["reason"])
        # a record whose id is no string, or holds a control character, is no reason to refuse it: the name is used
        for bad in (7, ["opus"], "", "o\x00pus", "x" * 65):
            entry = {**entry, "model": "Haiku", "model_id": bad, "state": "running", "reason": None}
            (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
            third = self.generation({"effort": "high"}, FAKE_ACP_WAY="resume")
            self.bring_back(third)
            self.assertEqual(third.running(), [lane], (bad, third.notes))
            self.assertEqual((self.entry(lane)["model"], self.entry(lane)["model_id"]), ("Haiku", "haiku"), bad)
            third.close_all()

    def test_an_agent_offering_neither_is_recorded_as_failed_with_the_reason(self):
        lane, folder = self.lane("neither")
        first = self.generation(FAKE_ACP_CHILD="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Neither")
        self.ended(first, lane)

        second = self.generation(FAKE_ACP_CHILD="1")
        self.bring_back(second)
        self.assertEqual(second.running(), [])
        entry = self.entry(lane)
        self.assertEqual(entry["state"], "failed")
        why = "The fake agent offers neither session/resume nor session/load"
        self.assertEqual(entry["reason"], why)
        self.assertEqual(entry["working"], [])
        self.assertIn("could not reload an agent (lane %s): %s" % (lane, why), second.notes)
        # its program was ended, with whatever it had started
        children = self.logged("child")
        self.assertEqual(len(children), 2)
        self.assertTrue(until(lambda: _gone(children[-1]), 10))
        # and the project can be started again
        second.start(lane, "fake", "helper", "haiku", str(folder), "Neither")
        self.assertEqual(self.entry(lane)["state"], "running")

    # -- what cannot come back
    def test_a_conversation_the_agent_no_longer_knows_is_recorded_as_failed(self):
        lane, folder = self.lane("unknown-session")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Unknown")
        self.ended(first, lane)
        record = json.loads((self.folder / "agents.json").read_text())
        record["agents"][0]["session"] = "another-session"
        (self.folder / "agents.json").write_text(json.dumps(record))

        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [])
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["reason"]),
                         ("failed", "session/resume failed: the agent refused: Session not found"))
        self.assertEqual(self.prompts_seen()[1:], [])        # nothing was said to it after its first message

    def test_a_folder_that_is_gone_or_an_agent_not_known_is_recorded_as_failed_and_starts_nothing(self):
        gone, gone_folder = self.lane("folder-gone")
        unknown, unknown_folder = self.lane("agent-unknown")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(gone, "fake", "helper", "haiku", str(gone_folder), "Gone")
        first.start(unknown, "fake", "other", "haiku", str(unknown_folder), "Unknown")
        first.close_all()
        shutil.rmtree(str(gone_folder))
        record = json.loads((self.folder / "agents.json").read_text())
        next(e for e in record["agents"] if e["lane"] == unknown)["agent"] = "rm"
        for item in record["agents"]:
            item["working"] = ["m0"]        # a turn the end cut off, which is what a reload brings back
        (self.folder / "agents.json").write_text(json.dumps(record))
        before = len(self.logged("picked_up"))

        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [])
        # a folder that is gone waits for the board's first answer, which may name where it is now
        self.assertEqual(self.entry(gone)["state"], "running")
        for thread in second.follow_folders({}):        # the board names no folder for it
            thread.join(60)
        self.assertEqual(second.running(), [])
        self.assertEqual(self.entry(gone)["state"], "failed")
        self.assertEqual(self.entry(gone)["reason"], "project folder unavailable: no folder there")
        self.assertEqual(self.entry(unknown)["state"], "failed")
        self.assertEqual(self.entry(unknown)["reason"], 'this operator does not know an agent called "rm"')
        self.assertEqual(len(self.logged("picked_up")), before)

    def test_agents_not_running_in_the_record_are_left_alone(self):
        stopped, stopped_folder = self.lane("was-stopped")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(stopped, "fake", "helper", "haiku", str(stopped_folder), "Stopped")
        first.stop(stopped)
        second = self.generation(FAKE_ACP_WAY="resume")
        self.assertEqual(second.reload(), [])
        self.assertEqual(self.entry(stopped)["state"], "stopped")
        self.assertEqual(second.running(), [])

    # -- the cards cut off
    def test_a_card_cut_off_mid_turn_is_handed_over_again_with_everything_waiting_on_it(self):
        lane, folder = self.lane("cut-off")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Cut off")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        self.board.say(card, "and one more thing")
        time.sleep(4.5)         # the board holds new words for the reader's typing; past it they are handed on
        self.ended(first, lane)
        # the operator's end cut the turn off: the record still says so, and the lane still holds the card
        self.assertEqual(self.entry(lane)["working"], [card])
        self.assertEqual(self.entry(lane)["state"], "running")
        self.assertTrue(self.board.holds_claim(lane))
        self.assertFalse(self.board.card(card).get("reply"))

        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        reply = self.reply_of(card)
        self.assertTrue(reply, second.notes)
        self.assertEqual(reply, "ECHO: " + cards.AGAIN_NOTE)
        again = self.prompts_seen()[-1]
        self.assertTrue(again.startswith("Card %s: A long job\n\n" % card), again)
        self.assertIn("please stall here", again)
        self.assertIn("and one more thing", again)
        self.assertTrue(again.endswith(cards.AGAIN_NOTE))
        self.assertEqual(sum("please stall here" in p for p in self.prompts_seen()), 2)
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["cards"], entry["working"]), ("running", [card, card], []))
        # answered once
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"], [reply])

    def test_an_operator_ended_while_a_reply_waits_for_the_board_leaves_the_card_to_the_next(self):
        lane, folder = self.lane("post-later")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Later")
        mine = first._running[lane]
        mine.api = NoReply(mine.api)
        card = self.say(lane, "A question", "what is the answer")
        # finish_card's reply and the later post's first found no board
        self.assertTrue(until(lambda: mine.api.tried >= 2, 40), first.notes)
        self.assertTrue(any("posting once the board answers" in n for n in first.notes), first.notes)
        # the reply waits for the board: the turn is open in the record, so an operator of a later
        # version waits for it (agent_operator.in_a_turn), and the lane still holds the card
        self.assertEqual(self.entry(lane)["working"], [card])
        self.assertEqual(agent_operator.in_a_turn({"home": str(self.folder), "mac": True}), [lane])
        self.assertTrue(self.board.holds_claim(lane))
        # it ends anyway, with the reply still waiting, as a stop or a crash ends it
        self.ended(first, lane)
        self.assertEqual(self.entry(lane)["working"], [card])
        self.assertTrue(self.board.holds_claim(lane))
        self.assertFalse(self.board.card(card).get("reply"))
        status, fresh = self.board.call("GET", "/fresh?project=%s&held=1" % lane)
        self.assertEqual((status, fresh.get("box")), (200, card))
        receipt = fresh["ack"]

        handed = []
        real = lanes.Orchestrator._hand_over

        def hand_over(orchestrator, claim, text=None):
            handed.append((claim["box"], claim.get("ack")))
            return real(orchestrator, claim, text)

        second = self.generation(FAKE_ACP_WAY="resume")
        with mock.patch.object(lanes.Orchestrator, "_hand_over", hand_over):
            self.bring_back(second)
            reply = self.reply_of(card)
        self.assertEqual(reply, "ECHO: " + cards.AGAIN_NOTE, second.notes)
        # handed to the agent again with the claim's receipt, which its listen calls name
        self.assertEqual(handed, [(card, receipt)])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"], [reply])

    def test_a_card_the_board_hands_out_on_its_own_is_not_sent_again_by_the_operator(self):
        lane, folder = self.lane("board-hands-out")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Board")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        self.ended(first, lane)
        # the card is answered with the operator's mark, as by the agent itself, which lets the lane's claim go
        # (without the mark that is an agent in a terminal, whose lane the operator's agent leaves), and the
        # person writes again
        status, said = self.board.call("POST", "/reply?box=" + card, "answered by someone else",
                                       headers={**self.board.agent(), "X-Facilitator-Nonce": "ab" * 16})
        self.assertEqual((status, said.get("ok")), (200, True), said)
        self.assertFalse(self.board.holds_claim(lane))
        self.board.say(card, "one more question")
        seen = len(self.prompts_seen())

        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        # the board hands the card out on its own, as a card, once; the operator sent nothing besides
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "ECHO: one more question", 40), second.notes)
        new = self.prompts_seen()[seen:]
        self.assertEqual(len(new), 1, new)
        self.assertTrue(new[0].startswith("Card %s: A long job\n\n" % card), new[0])
        self.assertNotIn(cards.AGAIN_NOTE, new[0])
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertIn("did not re-send interrupted cards (lane %s): already answered or left to the board" % lane,
                      second.notes)

    def test_an_agent_whose_turn_was_held_for_a_worker_is_told_the_cards_workers_were_cut_off(self):
        lane, folder = self.lane("worker-ended")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base,
                                FAKE_ACP_KEY_FILE=str(self.board.key_file))
        first.start(lane, "fake", "helper", "haiku", str(folder), "Worker")
        card = self.say(lane, "Long job", "please start a worker for me")
        # the agent posts its note that work went to a worker, which lets the claim go, and holds its turn open
        self.assertEqual(self.reply_of(card), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(self.entry(lane)["working"], [card])
        self.ended(first, lane)
        self.assertEqual(self.entry(lane)["working"], [card])       # the worker died with the agent's program
        seen = len(self.prompts_seen())

        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], second.notes)
        self.assertTrue(until(lambda: len(self.prompts_seen()) > seen, 20), second.notes)
        told = self.prompts_seen()[seen:]
        # the worker was not recorded (the agent holds its turn open for it, as a client that takes no background
        # subagents does), so the message names no worker and says where its ID is; the agent's own turn on the
        # card was cut off too, and whatever it was still doing there itself it is told to finish, as before
        self.assertIn("A turn of yours on card %s was still open when Facilitator quit, so it was cut off too. If "
                      "in that turn you were doing something for the card yourself" % card, told[0] if told else "")
        self.assertEqual(told, [cards.workers_cut_off_text(card, [], "fake", held_open=True)])
        self.assertTrue(told[0].startswith("This message is from Facilitator's operator, not from a card. Facilitator "
                                           "quit while workers you started for card %s were running" % card), told[0])
        self.assertIn("the workers you started for it (each one's agent ID is in the result of the call that "
                      "started it)", told[0])
        self.assertIn("Nothing you write in answer to this message is posted", told[0])
        self.assertNotIn("The operator restarted, so any worker", told[0])
        # no card is attached and the operator posts nothing for it: the card keeps the agent's own note
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        time.sleep(1)
        self.assertEqual(self.board.card(card)["reply"], "Dispatched. The worker is running.")
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"],
                         ["Dispatched. The worker is running."])
        self.assertEqual(self.entry(lane)["cards"], [card])
        self.assertFalse(any("not sent to the agent again" in n for n in second.notes), second.notes)
        # and the lane goes on
        card2 = self.say(lane, "Next", "a plain question")
        self.assertEqual(self.reply_of(card2), "ECHO: a plain question")

    def test_workers_cut_off_by_a_failure_are_told_what_stopped_the_agent_not_that_facilitator_quit(self):
        lane, folder = self.lane("worker-failed")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base,
                                FAKE_ACP_KEY_FILE=str(self.board.key_file))
        first.start(lane, "fake", "helper", "haiku", str(folder), "Worker")
        card = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(card), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.ended(first, lane)
        seen = len(self.prompts_seen())
        # the record as a failed turn leaves it (lanes.py _fail): state failed, with the reason
        path = self.folder / "agents.json"
        record = json.loads(path.read_text())
        for item in record["agents"]:
            if item["lane"] == lane:
                item["state"] = "failed"
                item["reason"] = ("the agent refused: Internal error: API Error: Can't reach the API server "
                                  "\u2014 check your internet or DNS (ENOTFOUND)")
        path.write_text(json.dumps(record))
        second = self.generation(FAKE_ACP_WAY="resume")
        self.assertIsNone(second._reload_one(self.entry(lane)), second.notes)
        self.assertTrue(until(lambda: len(self.prompts_seen()) > seen, 20), second.notes)
        told = self.prompts_seen()[seen]
        cause = "the agent stopped because the connection to Anthropic's server was lost"
        self.assertEqual(told, cards.workers_cut_off_text(card, [], "fake", held_open=True, cause=cause))
        self.assertTrue(told.startswith("This message is from Facilitator's operator, not from a card. The agent "
                                        "stopped because the connection to Anthropic's server was lost while workers "
                                        "you started for card %s were running" % card), told)
        self.assertNotIn("Facilitator quit", told)
        self.assertEqual(self.entry(lane)["state"], "running")

    # -- a folder renamed
    def renamed(self, folder, name):
        """folder renamed to name beside it: its real path now."""
        new = folder.parent / name
        folder.rename(new)
        return str(new.resolve())

    def want(self, mine, lane, folder, project="Moved"):
        for thread in mine.want([{"lane": lane, "folder": folder, "project": project, "since": time.time() + 1,
                                  "trusted": True}]):
            thread.join(60)

    def test_the_line_for_a_renamed_folder_names_both_paths(self):
        text = cards.moved_text("/Users/robin/work/atlaslibrary", "/Users/robin/work/Atlas stacks")
        self.assertEqual(text, "This project's folder was renamed: it is now /Users/robin/work/Atlas stacks. "
                               "/Users/robin/work/atlaslibrary no longer exists, so use the new path, also for any "
                               "path earlier in this conversation.")

    def test_an_agent_that_is_off_is_picked_up_in_the_renamed_folder_on_the_same_conversation_and_told_once(self):
        lane, folder = self.lane("off-rename")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Off")
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        before = self.entry(lane)
        old = before["folder"]
        first.stop(lane)
        new = self.renamed(folder, "off-renamed")
        second = self.generation(FAKE_ACP_WAY="resume")
        self.want(second, lane, new, "Off")
        self.assertEqual(second.running(), [lane], second.notes)
        picked = self.logged("picked_up")[-1]
        self.assertEqual((picked["how"], picked["sessionId"], picked["cwd"]), ("resume", before["session"], new))
        entry = self.entry(lane)
        self.assertEqual((entry["name"], entry["session"], entry["folder"], entry["state"]),
                         (before["name"], before["session"], new, "running"))
        self.assertEqual(entry["moved_from"], old, "the move waits in the record for the agent's next message")
        self.assertEqual(len(self.prompts_seen()), 1, "nothing is said to the agent before a card comes")
        card2 = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card2), "ECHO: words of the second card")
        line = cards.moved_text(old, new)
        told = self.prompts_seen()
        self.assertEqual(told[-1], line + "\n\nCard %s: Second\n\nMessage from the person:\nwords of the second card" % card2)
        self.assertTrue(until(lambda: self.entry(lane)["moved_from"] is None, 10), "told, so not told again")
        card3 = self.say(lane, "Third", "words of the third card")
        self.assertEqual(self.reply_of(card3), "ECHO: words of the third card")
        self.assertEqual(sum(line in p for p in self.prompts_seen()), 1)
        self.assertEqual(self.entry(lane)["name"], before["name"])

    def test_the_move_is_told_with_the_first_card_after_the_operator_ended_and_a_second_rename_keeps_the_first_path(self):
        lane, folder = self.lane("twice")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Twice")
        self.assertTrue(self.reply_of(self.say(lane, "First", "words of the first card")))
        old = self.entry(lane)["folder"]
        first.stop(lane)
        middle = self.renamed(folder, "twice-middle")
        second = self.generation(FAKE_ACP_WAY="resume")
        self.want(second, lane, middle, "Twice")
        self.assertEqual(self.entry(lane)["moved_from"], old)
        second.close_all()          # the operator ends before a card came
        final = self.renamed(Path(middle), "twice-final")
        third = self.generation(FAKE_ACP_WAY="resume")
        self.want(third, lane, final, "Twice")
        self.assertEqual(third.running(), [lane], third.notes)
        self.assertEqual(self.entry(lane)["moved_from"], old, "the agent was never told of the middle name")
        card = self.say(lane, "After", "words after")
        self.assertEqual(self.reply_of(card), "ECHO: words after")
        told = self.prompts_seen()[-1]
        self.assertTrue(told.startswith(cards.moved_text(old, final) + "\n\nCard %s" % card), told)
        self.assertNotIn(middle, told)

    def test_the_folder_named_again_where_it_was_is_not_a_move(self):
        lane, folder = self.lane("same")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Same")
        self.assertTrue(self.reply_of(self.say(lane, "First", "words of the first card")))
        old = str(folder.resolve())
        first.stop(lane)
        second = self.generation(FAKE_ACP_WAY="resume")
        self.want(second, lane, old, "Same")
        self.assertEqual(second.running(), [lane])
        self.assertIsNone(self.entry(lane).get("moved_from"))
        card = self.say(lane, "After", "words after")
        self.assertEqual(self.reply_of(card), "ECHO: words after")
        self.assertNotIn("was renamed", self.prompts_seen()[-1])

    def test_a_running_agent_given_a_new_folder_is_ended_and_brought_back_there_with_its_card_and_the_line(self):
        lane, folder = self.lane("running-rename")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Running")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        before = self.entry(lane)
        old, pgid = before["folder"], first._running[lane].client.pgid
        first.table["fake"]["env"]["FAKE_ACP_STALL"] = ""          # the program brought back does not stall
        new = self.renamed(folder, "running-renamed")
        threads = first.follow_folders({lane: new})
        self.assertEqual(len(threads), 1)
        for thread in threads:
            thread.join(60)
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertEqual(first.running(), [lane], first.notes)
        self.assertNotEqual(first._running[lane].client.pgid, pgid)
        picked = self.logged("picked_up")[-1]
        self.assertEqual((picked["sessionId"], picked["cwd"]), (before["session"], new))
        reply = self.reply_of(card)
        self.assertEqual(reply, "ECHO: " + cards.AGAIN_NOTE)
        again = self.prompts_seen()[-1]
        self.assertTrue(again.startswith(cards.moved_text(old, new) + "\n\nCard %s: A long job\n\n" % card), again)
        self.assertTrue(again.endswith(cards.AGAIN_NOTE))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["folder"], entry["name"]), ("running", new, before["name"]))
        self.assertTrue(until(lambda: self.entry(lane)["moved_from"] is None and self.entry(lane)["working"] == [], 10))
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual([m["text"] for m in thread["messages"] if m["kind"] == "agent"], [reply], "answered once")
        # the same folder named again changes nothing
        self.assertEqual(first.follow_folders({lane: new}), [])

    def test_a_running_agent_whose_worker_ended_with_it_is_told_the_move_and_the_worker_is_named_as_stopped(self):
        lane, folder = self.lane("worker-rename")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_HOLD="1", FAKE_ACP_BOARD=self.board.base,
                                FAKE_ACP_KEY_FILE=str(self.board.key_file))
        first.start(lane, "fake", "helper", "haiku", str(folder), "Worker")
        card = self.say(lane, "Long job", "please start a worker for me")
        self.assertEqual(self.reply_of(card), "Dispatched. The worker is running.")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual(self.entry(lane)["working"], [card])
        old = self.entry(lane)["folder"]
        seen = len(self.prompts_seen())
        new = self.renamed(folder, "worker-renamed")
        for thread in first.follow_folders({lane: new}):
            thread.join(60)
        self.assertEqual(first.running(), [lane], first.notes)
        self.assertTrue(until(lambda: len(self.prompts_seen()) > seen, 20), first.notes)
        told = self.prompts_seen()[seen:]
        # the worker was not recorded with an ID, so the message names none, and the turn held open on the card was
        # cut off too
        cut_off = cards.workers_cut_off_text(card, [], "fake", held_open=True)
        self.assertEqual(told, [cards.moved_text(old, new) + "\n\n" + cut_off])
        self.assertEqual(self.logged("picked_up")[-1]["cwd"], new)

    def test_a_lane_the_board_stops_naming_is_ended_and_held_until_it_names_a_folder_again(self):
        lane, folder = self.lane("question")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Question")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        pgid = first._running[lane].client.pgid
        first.table["fake"]["env"]["FAKE_ACP_STALL"] = ""
        for thread in first.follow_folders({}):         # the board's folder for it is in question
            thread.join(60)
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertEqual(first.running(), [])
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["working"]), ("running", [card]),
                         "the record keeps what it was doing")
        self.assertEqual(first.follow_folders({}), [], "still held")
        self.assertEqual(len(self.logged("picked_up")), 0)
        new = self.renamed(folder, "question-renamed")
        for thread in first.follow_folders({lane: new}):
            thread.join(60)
        self.assertEqual(first.running(), [lane], first.notes)
        self.assertEqual(self.logged("picked_up")[-1]["cwd"], new)
        self.assertEqual(self.reply_of(card), "ECHO: " + cards.AGAIN_NOTE)

    def test_with_the_folder_gone_a_reload_waits_for_the_boards_first_answer_and_brings_the_agent_back_where_it_names_it(self):
        lane, folder = self.lane("restart-rename")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Restart")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        old = self.entry(lane)["folder"]
        self.ended(first, lane)
        new = self.renamed(folder, "restart-renamed")
        second = self.generation(FAKE_ACP_WAY="resume")
        self.assertEqual(second.reload(), [], "nothing is brought back before the board has answered")
        self.assertEqual((second.running(), self.entry(lane)["state"]), ([], "running"))
        for thread in second.follow_folders({lane: new}):
            thread.join(60)
        self.assertEqual(second.running(), [lane], second.notes)
        self.assertEqual(self.logged("picked_up")[-1]["cwd"], new)
        self.assertEqual(self.reply_of(card), "ECHO: " + cards.AGAIN_NOTE)
        self.assertTrue(self.prompts_seen()[-1].startswith(cards.moved_text(old, new)), self.prompts_seen()[-1])
        self.assertEqual(self.entry(lane)["folder"], new)

    def test_an_agent_whose_folder_is_still_there_is_brought_back_at_once(self):
        lane, folder = self.lane("there")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "There")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        self.ended(first, lane)
        second = self.generation(FAKE_ACP_WAY="resume")
        self.bring_back(second)
        self.assertEqual(second.running(), [lane], "its folder is there: no wait for the board")
        self.assertEqual(second.follow_folders({lane: str(folder.resolve())}), [])

    def test_an_answer_with_no_folders_changes_nothing_for_a_running_agent_and_lets_a_waiting_one_go_as_before(self):
        lane, folder = self.lane("old-board")
        first = self.generation(FAKE_ACP_WAY="resume")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Old")
        pgid = first._running[lane].client.pgid
        for value in (None, [], "no", 3):
            with self.subTest(folders=value):
                self.assertEqual(first.follow_folders(value), [])
        self.assertEqual(first.running(), [lane])
        self.assertEqual(first._running[lane].client.pgid, pgid)
        os.killpg(pgid, 0)
        # an agent held for a folder that is gone is let go as it always was, by an answer that names none
        gone, gone_folder = self.lane("old-board-gone")
        first.start(gone, "fake", "helper", "haiku", str(gone_folder), "Gone")
        first.close_all()
        shutil.rmtree(str(gone_folder))
        record = json.loads((self.folder / "agents.json").read_text())
        for item in record["agents"]:
            item["working"] = ["m0"]
        (self.folder / "agents.json").write_text(json.dumps(record))
        second = self.generation(FAKE_ACP_WAY="resume")
        for thread in second.reload():
            thread.join(60)
        self.assertEqual(self.entry(gone)["state"], "running", "held")
        for thread in second.follow_folders(None):
            thread.join(60)
        self.assertEqual(self.entry(gone)["state"], "failed")
        self.assertEqual(self.entry(gone)["reason"], "project folder unavailable: no folder there")

    # -- the record
    def test_the_record_names_the_open_turns_and_holds_no_key_and_no_text(self):
        lane, folder = self.lane("private")
        first = self.generation(FAKE_ACP_WAY="resume", FAKE_ACP_STALL="1")
        first.start(lane, "fake", "helper", "haiku", str(folder), "Private")
        self.assertEqual(self.entry(lane)["working"], [])
        card = self.say(lane, "A private title", "please stall here, words nobody should find in the record")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        raw = (self.folder / "agents.json").read_text()
        for secret in (self.board.key(), self.board.value, "words nobody should find", "A private title", "ECHO"):
            self.assertNotIn(secret, raw)
        # a turn that ends is taken out; one cut off by the end of the operator stays
        self.ended(first, lane)
        self.assertEqual(lanes.mid_turn(self.folder), [lane])
        first.record.update(lane, state="stopped")
        self.assertEqual(lanes.mid_turn(self.folder), [])


class NoReply:
    """The board's calls for one agent, with every reply finding no board."""

    def __init__(self, api):
        self.api, self.tried = api, 0

    def call(self, method, route, query=None, body=None, timeout=30):
        if route == "/reply":
            self.tried += 1
            raise cards.BoardError("the board did not answer /reply")
        return self.api.call(method, route, query, body, timeout)

    def abort(self):
        self.api.abort()


class Words(unittest.TestCase):
    def test_which_way_back_an_agent_offers(self):
        import acp
        self.assertEqual(acp.way_back({"loadSession": True, "sessionCapabilities": {"resume": {}}}), "resume")
        self.assertEqual(acp.way_back({"sessionCapabilities": {"resume": {}}}), "resume")
        self.assertEqual(acp.way_back({"loadSession": True, "sessionCapabilities": {"list": {}}}), "load")
        self.assertEqual(acp.way_back({"loadSession": True, "sessionCapabilities": {"resume": None}}), "load")
        self.assertEqual(acp.way_back({"loadSession": False}), None)
        self.assertEqual(acp.way_back({"loadSession": "yes"}), None)
        self.assertEqual(acp.way_back({}), None)
        self.assertEqual(acp.way_back(None), None)

    def test_a_recorded_model_is_found_again_by_its_name(self):
        import acp
        options = [{"id": "model", "category": "model", "currentValue": "opus", "options": [
            {"value": "claude-haiku-4-5", "name": "Haiku 4.5"}, {"value": "haiku", "name": "Haiku 5.5"},
            {"value": "claude-sonnet-5", "name": "Sonnet 5"}, {"value": "sonnet", "name": "Sonnet 5.5"}]}]
        self.assertEqual(acp.choose_model(options, "haiku")[1], "haiku")             # an exact id first
        self.assertEqual(acp.choose_model(options, "Haiku 5.5")[1], "haiku")         # then an exact name
        self.assertEqual(acp.choose_model(options, "Sonnet 5")[1], "claude-sonnet-5")
        self.assertEqual(acp.choose_model(options, "Sonnet 5.5")[1], "sonnet")
        self.assertEqual(acp.choose_model(options, "4.5")[1], "claude-haiku-4-5")    # then a word inside
        with self.assertRaises(acp.AcpError):
            acp.choose_model(options, "fable")

    def test_a_recorded_model_is_found_again_by_its_id_after_its_name_and_before_a_word_inside(self):
        import acp
        options = [{"id": "model", "category": "model", "currentValue": "default", "options": [
            {"value": "claude-opus-5-5[1m]", "name": "Opus 5.5 (1M context)"},
            {"value": "opus", "name": "Claude Opus 5.5"}]}]
        # the recorded id finds its row, where the word "Opus 5.5" is inside the first one's name
        self.assertEqual(acp.choose_model(options, "Opus 5.5", "opus"), ("model", "opus", "Claude Opus 5.5"))
        # with no id, as a record from before it, the word inside is what it was
        self.assertEqual(acp.choose_model(options, "Opus 5.5")[1], "claude-opus-5-5[1m]")
        self.assertEqual(acp.choose_model(options, "Opus 5.5", None)[1], "claude-opus-5-5[1m]")
        # an id the agent does not offer, or one that is no string, leaves it as it was
        self.assertEqual(acp.choose_model(options, "Opus 5.5", "gone")[1], "claude-opus-5-5[1m]")
        self.assertEqual(acp.choose_model(options, "Opus 5.5", "")[1], "claude-opus-5-5[1m]")
        self.assertEqual(acp.choose_model(options, "Opus 5.5", 5)[1], "claude-opus-5-5[1m]")
        # an exact name still comes before the id
        renamed = [{"id": "model", "category": "model", "currentValue": "default", "options": [
            {"value": "opus", "name": "Opus 5.6"}, {"value": "claude-opus-5-5", "name": "Opus 5.5"}]}]
        self.assertEqual(acp.choose_model(renamed, "Opus 5.5", "opus")[1], "claude-opus-5-5")
        # and with the name gone too, the id finds the row, not the first row whose id or name holds the word
        later = [{"id": "model", "category": "model", "currentValue": "default", "options": [
            {"value": "claude-opus-5-5", "name": "Opus 5.5"}, {"value": "opus", "name": "Opus 5.6"}]}]
        self.assertEqual(acp.choose_model(later, "Opus 5", "opus")[1], "opus")
        self.assertEqual(acp.choose_model(later, "Opus 5")[1], "claude-opus-5-5")
        with self.assertRaises(acp.AcpError):
            acp.choose_model(options, "fable", "gone")

    def test_the_card_handed_over_again_ends_with_the_line_saying_so(self):
        claim = {"box": "m7", "title": "A job", "messages": ["first", "second"], "message_via": [],
                 "message_by": [None, "agent"], "message_agent": [],
                 "widget_messages": [{"text": "from the widget"}]}
        text = cards.again_text(claim)
        self.assertTrue(text.startswith("Card m7: A job\n\nMessage from the person:\nfirst"))
        self.assertIn("Message from an agent sending for the person:\nsecond", text)
        self.assertIn("Message typed in the card's widget:\nfrom the widget", text)
        self.assertTrue(text.endswith(
            "The operator restarted while you were working on this card, so your earlier turn on it was lost. "
            "Answer it again, in full."))


class Cut(unittest.TestCase):
    """cards.cut_off_cards against a board that answers from a script: which card is
    handed over again and which the agent is told about."""

    class Board:
        def __init__(self, held, boxes, widget=None, reminders=None):
            self.held, self.boxes, self.widget, self.reminders = held, boxes, widget, reminders
            self.asked = []

        def call(self, method, route, query=None, body=None, timeout=30):
            self.asked.append(route)
            if route == "/fresh":
                # the reminders the claim handed over come back only when held=1 asks for them
                held = (query or {}).get("held") == "1"
                again = self.reminders if held else None
                return 200, {"box": self.held, "widget_messages": self.widget or [],
                             **({"reminder_messages": again} if again else {}),
                             **({"ack": "receipt-1"} if held and self.held else {})}
            return 200, {"boxes": self.boxes}

    def test_the_held_card_is_handed_again_and_a_card_with_nothing_waiting_is_told_about(self):
        boxes = [{"id": "m1", "title": "Held", "pendingTexts": ["first", "second"], "pendingBy": [None, "agent"]},
                 {"id": "m2", "title": "Answered", "pendingTexts": []},
                 {"id": "m3", "title": "Waiting", "pendingTexts": ["new words"]},
                 {"id": "m5", "title": "Another", "pendingTexts": []}]
        board = self.Board("m1", boxes)
        claim, told = cards.cut_off_cards(board, "lane", ["m1", "m2", "m3", "m4", "m2", "m5"])
        self.assertEqual((claim["box"], claim["title"], claim["messages"], claim["message_by"], claim["ack"]),
                         ("m1", "Held", ["first", "second"], [None, "agent"], "receipt-1"))
        self.assertEqual(told, ["m2", "m5"])        # m3 is handed out by the board, m4 is not on it, m2 once

    def test_a_lane_holding_nothing_or_another_card_hands_nothing_again(self):
        boxes = [{"id": "m1", "title": "Cut off", "pendingTexts": []}, {"id": "m9", "pendingTexts": ["x"]}]
        for held in (None, "m9"):
            claim, told = cards.cut_off_cards(self.Board(held, boxes), "lane", ["m1"])
            self.assertEqual((claim, told), (None, ["m1"]))

    def test_a_held_card_with_nothing_waiting_is_neither_handed_again_nor_told_about(self):
        boxes = [{"id": "m1", "title": "Cut off", "pendingTexts": []}]
        self.assertEqual(cards.cut_off_cards(self.Board("m1", boxes), "lane", ["m1"]), (None, []))
        claim, told = cards.cut_off_cards(self.Board("m1", boxes, [{"text": "typed in the widget"}]), "lane", ["m1"])
        self.assertEqual((claim["messages"], claim["widget_messages"], told), ([], [{"text": "typed in the widget"}], []))

    def test_the_reminders_the_claim_handed_over_are_handed_again(self):
        reminder = {"from": "reminder", "id": "r7", "due": "2026-11-05T09:00:00-08:00", "late": 0, "once": True,
                    "text": "Check 3 days of phone logs for freezes",
                    "line": "Reminder r7, due Thu Nov 5, 9:00 AM PST. It does not repeat.", "ts": 1793120400.0}
        # a card with nothing but a reminder waiting on it, and one with the person's words beside it
        for texts in ([], ["and the battery"]):
            boxes = [{"id": "m1", "title": "Phone logs", "pendingTexts": texts, "pendingBy": [None] * len(texts)}]
            claim, told = cards.cut_off_cards(self.Board("m1", boxes, reminders=[reminder]), "lane", ["m1"])
            self.assertEqual((claim["box"], claim["messages"], claim["reminder_messages"], told),
                             ("m1", texts, [reminder], []))
            text = cards.again_text(claim)
            self.assertTrue(text.startswith("Card m1: Phone logs\n\n"), text)
            self.assertIn("Reminder from the board, not the person's words:\n"
                          "Reminder r7, due Thu Nov 5, 9:00 AM PST. It does not repeat.\n"
                          "Check 3 days of phone logs for freezes\n"
                          "Details: id: r7; due: 2026-11-05T09:00:00-08:00; late: 0; once: yes", text)
            self.assertEqual("Message from the person:\nand the battery" in text, bool(texts))
            self.assertTrue(text.endswith(cards.AGAIN_NOTE))


class Plainly(unittest.TestCase):
    def test_a_record_entry_missing_something_is_refused_in_plain_words(self):
        folder = Path(tempfile.mkdtemp(prefix="operator-plain-", dir="/tmp"))
        self.addCleanup(shutil.rmtree, str(folder), True)
        mine = lanes.Lanes(folder, "http://127.0.0.1:1", folder / "agent.key", table={"fake": {"label": "Fake"}})
        whole = {"lane": "demo", "agent": "fake", "name": "helper", "model": "Haiku", "folder": "/tmp/demo",
                 "session": "s1"}
        self.assertIsNone(mine._unusable(whole))
        self.assertIsNone(mine._unusable({**whole, "effort": None, "mode": "auto"}))
        for key in ("lane", "name", "model", "folder", "session"):
            self.assertEqual(mine._unusable({**whole, key: None}), "agent record field missing or invalid: " + key)
        for effort in ("", 3, "x\ny"):
            self.assertEqual(mine._unusable({**whole, "effort": effort}), "agent record field missing or invalid: effort")


LAUNCH_OLD = """
import signal, sys
from pathlib import Path
sys.path.insert(0, %(agent)r)
import agent_operator
agent_operator.FOLDER = Path(%(folder)r)
agent_operator.VERSION = %(version)r
agent_operator.QUIET_PUBLISH = 10 ** 6      # its word is written once, at its start; a test writes the later ones
signal.signal(signal.SIGTERM, agent_operator.terminated)
try:
    agent_operator.run(agent_operator.record())
except KeyboardInterrupt:
    pass
"""


# a replacement (succeed) that loaded code of an old version, as one started by an earlier restart did
LAUNCH_WAITING = """
import signal, sys
from pathlib import Path
sys.path.insert(0, %(agent)r)
import agent_operator
agent_operator.FOLDER = Path(%(folder)r)
agent_operator.VERSION = %(version)r
signal.signal(signal.SIGTERM, agent_operator.terminated)
try:
    agent_operator.succeed(agent_operator.record())
except KeyboardInterrupt:
    pass
"""


# an operator one version after the build under test: it is outdated, and it ran its own agents, so it is
# replaced only once none of them is at work. An operator before FIRST_OWN_NODE kept its agents in the
# app's host and is replaced at once
LATER_VERSION = str(int(agent_operator.VERSION) + 1)


class Version(unittest.TestCase):
    """An operator of an earlier version is replaced when none of its agents is in
    the middle of a turn. Real operator processes, in a folder of their own, polling
    a port nothing answers on."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="operator-version-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), True)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        # both agents answered no: the operator has nothing to detect or download, and never
        # asks a real Claude Code or Codex for anything
        (self.folder / "agents").mkdir(mode=0o700)
        (self.folder / "agents" / "chosen.json").write_text('{"claude": false, "codex": false}\n')
        port = free_pair()
        self.assertNotEqual(port, 8877)
        (self.folder / "mac.json").write_text(json.dumps({"board": "http://127.0.0.1:%d" % port,
                                                           "key": str(self.root / "agent.key")}))
        agent_operator.FOLDER = self.folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        self.rec = agent_operator.record()
        self.procs = []
        self.addCleanup(self.clear)

    def clear(self):
        for proc in self.procs:
            if proc.poll() is None:
                proc.kill()
            proc.wait()
            proc.stdout.close()
            proc.stderr.close()
        with open(os.devnull, "w") as quiet:
            old, sys.stdout = sys.stdout, quiet
            try:
                agent_operator.stop(self.rec)
            finally:
                sys.stdout = old

    def record_with(self, working, stage=None):
        """The record the running operator keeps: one agent, with the turns open on cards (working) and,
        when stage is given, its handoff at that stage."""
        entry = {"name": "helper", "agent": "fake", "session": "fake-session-1", "lane": "busy-lane",
                 "folder": str(self.root), "cards": ["m1"], "working": working, "started": 1, "model": "Haiku",
                 "usage": None, "state": "running", "reason": None}
        if stage is not None:
            entry["handoff"] = {"stage": stage, "since": 1, "doc": None, "tries": 1}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))

    def old_operator(self, version=LATER_VERSION):
        import subprocess
        script = LAUNCH_OLD % {"agent": str(HERE.parent / "agent_operator"), "folder": str(self.folder),
                               "version": version}
        proc = subprocess.Popen([sys.executable, "-B", "-c", script], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.procs.append(proc)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec) and
                              agent_operator.read_state(self.rec).get("version") == version, 20),
                        proc.stderr.read1(2000) if proc.poll() is not None else "the old operator did not start")
        return agent_operator.holder(self.rec)

    def quietly(self, call, *args, **kw):
        with open(os.devnull, "w") as quiet:
            old, sys.stdout = sys.stdout, quiet
            try:
                return call(*args, **kw)
            finally:
                sys.stdout = old

    def test_it_waits_while_an_agent_is_in_the_middle_of_a_turn_and_replaces_it_after(self):
        old = self.old_operator()
        self.record_with(["m1"])        # written once it runs, which would otherwise have read it
        self.assertEqual(self.quietly(agent_operator.start, self.rec, quiet=True), 0)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor"), 10), "no replacement waits")
        time.sleep(agent_operator.SUCCEED_POLL * 2 + 1)
        self.assertEqual(agent_operator.holder(self.rec), old)            # still the old one, mid-turn
        self.assertTrue(agent_operator.outdated(self.rec, old))
        # a second start ends the waiting replacement and sets up a fresh one in its place
        waiting = agent_operator.holder(self.rec, "successor")
        self.quietly(agent_operator.start, self.rec, quiet=True)
        self.assertTrue(until(lambda: _gone(waiting), 10), "the waiting replacement was kept")
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor") not in (None, waiting), 10),
                        "no fresh replacement waits")
        # the agent's turn ends
        self.record_with([])
        self.assertTrue(until(lambda: agent_operator.holder(self.rec) not in (None, old) and
                              agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 40),
                        "the operator of the earlier version was not replaced")
        self.assertTrue(until(lambda: _gone(old), 10))
        now = agent_operator.holder(self.rec)
        self.assertEqual(agent_operator.read_state(self.rec).get("pid"), now)
        self.assertFalse(agent_operator.outdated(self.rec, now))
        self.assertTrue(until(lambda: not agent_operator.holder(self.rec, "successor"), 10))
        log = (self.folder / "operator.log").read_text()
        self.assertIn("deferring replacement of outdated operator (pid %d): 1 agent(s) at work" % old, log)
        self.assertIn("replacing outdated operator (pid %d): none of its agents is at work" % old, log)

    def test_a_restart_ends_a_waiting_replacement_of_old_code_and_the_operator_that_takes_over_is_current(self):
        import subprocess
        old = self.old_operator(version=str(int(agent_operator.VERSION) - 1))
        self.record_with(["m1"])
        script = LAUNCH_WAITING % {"agent": str(HERE.parent / "agent_operator"), "folder": str(self.folder),
                                   "version": "1"}
        proc = subprocess.Popen([sys.executable, "-B", "-c", script], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.procs.append(proc)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor"), 20), "no replacement waits")
        stale = agent_operator.holder(self.rec, "successor")
        self.quietly(agent_operator.start, self.rec, quiet=True)
        self.assertTrue(until(lambda: _gone(stale), 10), "the waiting replacement of old code was kept")
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor") not in (None, stale), 10),
                        "no fresh replacement waits")
        self.assertEqual(agent_operator.holder(self.rec), old)
        self.record_with([])
        self.assertTrue(until(lambda: agent_operator.holder(self.rec) not in (None, old) and
                              agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 40),
                        "the operator that took over is not of the current version")
        self.assertTrue(until(lambda: _gone(old), 10))
        self.assertIn("ending a waiting replacement (pid %d)" % stale, (self.folder / "operator.log").read_text())

    def test_it_waits_while_an_agent_writes_its_handoff_note_and_replaces_it_after(self):
        old = self.old_operator()
        self.record_with([], "writing")     # the card's turn ended: only the handoff turn is under way
        self.assertEqual(self.quietly(agent_operator.start, self.rec, quiet=True), 0)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor"), 10), "no replacement waits")
        time.sleep(agent_operator.SUCCEED_POLL * 2 + 1)
        self.assertEqual(agent_operator.holder(self.rec), old)            # still the old one, writing its note
        self.assertTrue(agent_operator.outdated(self.rec, old))
        # the note is kept
        self.record_with([], "written")
        self.assertTrue(until(lambda: agent_operator.holder(self.rec) not in (None, old) and
                              agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 40),
                        "the operator of the earlier version was not replaced")
        self.assertTrue(until(lambda: _gone(old), 10))
        self.assertTrue(until(lambda: not agent_operator.holder(self.rec, "successor"), 10))
        log = (self.folder / "operator.log").read_text()
        self.assertIn("deferring replacement of outdated operator (pid %d): 1 agent(s) at work" % old, log)
        self.assertIn("replacing outdated operator (pid %d): none of its agents is at work" % old, log)

    def test_it_is_replaced_at_once_when_no_agent_is_in_the_middle_of_a_turn(self):
        old = self.old_operator()
        self.record_with([])
        self.assertEqual(self.quietly(agent_operator.start, self.rec, quiet=True), 0)
        now = agent_operator.holder(self.rec)
        self.assertNotIn(now, (None, old))
        self.assertTrue(until(lambda: _gone(old), 10))
        self.assertFalse(agent_operator.holder(self.rec, "successor"))
        self.assertTrue(until(lambda: agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 10))

    def test_an_operator_from_before_the_apps_own_node_is_replaced_at_once_whatever_its_record_says(self):
        old = self.old_operator(str(agent_operator.FIRST_OWN_NODE - 1))       # its agents ran in the app's host: it holds none and can start none
        self.record_with(["m1"])             # a cut-off turn in the record, which waiting on would wait for ever
        self.assertEqual(self.quietly(agent_operator.start, self.rec, quiet=True), 0)
        now = agent_operator.holder(self.rec)
        self.assertNotIn(now, (None, old))
        self.assertTrue(until(lambda: _gone(old), 10))
        self.assertFalse(agent_operator.holder(self.rec, "successor"))
        self.assertTrue(until(lambda: agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 10))
        self.assertNotIn("deferring", (self.folder / "operator.log").read_text())

    def test_it_waits_for_the_operators_own_fresh_word_that_something_runs_and_goes_by_the_record_otherwise(self):
        old = self.old_operator()
        self.record_with([])                 # no turn open in the record
        quiet = self.folder / "quiet.json"
        self.assertTrue(until(quiet.exists, 20), "the old operator wrote no word")

        def said(quiet_now, age=0, pid=None):
            quiet.write_text(json.dumps({"t": time.time() - age, "quiet": quiet_now, "pid": pid or old}))

        # a stale word, another operator's word and a word that nothing runs are no reason to wait
        for word in ((False, agent_operator.QUIET_FRESH + 5, None), (False, 0, old + 1), (True, 0, None)):
            said(*word)
            self.assertEqual(agent_operator.at_work(self.rec, old), [], word)
        quiet.unlink()
        self.assertEqual(agent_operator.at_work(self.rec, old), [])
        # the operator's own fresh word that something runs (a background command, a request for the person's
        # OK) holds the replacement back though the record names no turn
        said(False)
        self.assertEqual(len(agent_operator.at_work(self.rec, old)), 1)
        self.assertEqual(self.quietly(agent_operator.start, self.rec, quiet=True), 0)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor"), 10), "no replacement waits")
        time.sleep(agent_operator.SUCCEED_POLL * 2 + 1)
        self.assertEqual(agent_operator.holder(self.rec), old)
        said(True)                           # the work ends
        self.assertTrue(until(lambda: agent_operator.holder(self.rec) not in (None, old) and
                              agent_operator.read_state(self.rec).get("version") == agent_operator.VERSION, 40),
                        "the operator of the earlier version was not replaced")
        self.assertTrue(until(lambda: _gone(old), 10))

    def test_stopping_ends_the_wait_and_nothing_is_started_after(self):
        old = self.old_operator()
        self.record_with(["m1"])
        self.quietly(agent_operator.start, self.rec, quiet=True)
        self.assertTrue(until(lambda: agent_operator.holder(self.rec, "successor"), 10))
        waiting = agent_operator.holder(self.rec, "successor")
        self.assertEqual(self.quietly(agent_operator.stop, self.rec), 0)
        self.assertTrue(until(lambda: _gone(waiting), 10))
        self.assertTrue(until(lambda: _gone(old), 20))
        self.record_with([])
        time.sleep(agent_operator.SUCCEED_POLL * 2 + 1)
        self.assertIsNone(agent_operator.holder(self.rec))
        self.assertIsNone(agent_operator.holder(self.rec, "successor"))


if __name__ == "__main__":
    unittest.main()
