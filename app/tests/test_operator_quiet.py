"""An agent the operator runs goes off after QUIET_SECONDS with nothing running,
against a scratch copy of the board (its lock on, a free pair of ports, a /tmp
folder, never 8877) and a scripted agent that needs no model and no network
(fixtures/fake_acp_agent.py). The clock is moved (acp.clock), never waited for.

  off       an agent with nothing running for 33 minutes has session/close sent
            to it, its program's whole process group ended and the record say
            off, keeping its session, name, model and effort; nothing is posted
            on any card and the log says so
  stays     it does not go off with a turn open, a request for the person's OK
            waiting, a tool call started and not ended, a new process below it
            that a command started (in any session; for an agent whose entry
            says group_check), or an update within the 33 minutes; each one
            ending lets the clock run again
  own       a server it started after it was ready with no command (as Claude
            Code starts an MCP server), and the process that server starts a
            moment later, keep nothing on; only the head of a branch's start
            counts, and a program started again below the agent is no head
  again     the next wanted card picks the same conversation up, with the same
            name, and the agent is not told what it is a second time
  reload    when the operator starts, an agent recorded running with nothing
            open is recorded off and not started, and one with a turn cut off is
            brought back
  past      a new conversation for a lane keeps the ids of the old ones, ids only
  handoff   an agent whose handoff is due reaches its safe moment once, and with
            no handoff following it still goes off after 33 minutes, the mark
            kept for its next start
  (the board's side, a lane alive while the operator is connected, is in
  test_lane_green.py)

    python3 -B -m unittest tests/test_operator_quiet.py -v
"""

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
from scratch_board import WindowBoard, until, untimed  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
INTRO_WORDS = "You are the Facilitator orchestrator"
MINUTE = 60.0


class Quiet(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-quiet-", dir="/tmp")).resolve()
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
        Quiet.count = getattr(Quiet, "count", 0) + 1
        self.prompts = self.root / ("prompts-%d.log" % Quiet.count)
        self.log = self.root / ("fake-%d.log" % Quiet.count)
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_ACP_CLOSE": "1",
                    "FAKE_ACP_WAY": "resume"}
        self.shift = 0.0
        real = time.monotonic
        patches = [mock.patch.object(acp, "clock", lambda: real() + self.shift),
                   mock.patch.object(lanes, "QUIET_EVERY", 0.2)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def generation(self, entry=None, **env):
        table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE],
                          "env": {**self.env, **env}, **(entry or {})}}
        notes = []
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=table, home=str(self.allowed),
                           note=notes.append, session_meta={"marker": "meta"})
        mine.notes = notes
        mine.handoff_percent = lanes.agent_names.HANDOFF_DEFAULT     # the board's threshold has come: none saved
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

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [untimed(json.loads(line)["prompt"]) for line in self.prompts.read_text().splitlines()]

    def started(self, name, entry=None, **env):
        """A running agent that has answered one card and is idle."""
        lane, folder = self.lane(name)
        mine = self.generation(entry, **env)
        mine.start(lane, "fake", "", "haiku", str(folder), name)
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        return mine, lane, folder

    @staticmethod
    def end_process(pid):
        try:
            os.kill(pid, 9)
        except OSError:
            pass

    def move(self, minutes):
        self.shift += minutes * MINUTE

    def stays(self, mine, lane, seconds=1.5):
        """The agent is still running after the checks had their chance."""
        time.sleep(seconds)
        self.assertEqual(mine.running(), [lane], mine.notes)
        self.assertEqual(self.entry(lane)["state"], "running")

    def goes_off(self, mine, lane):
        self.assertTrue(until(lambda: mine.running() == [], 15), mine.notes)
        self.assertEqual(self.entry(lane)["state"], "off")

    # -- off
    def test_an_agent_with_nothing_running_for_33_minutes_goes_off_keeping_its_conversation(self):
        mine, lane, _ = self.started("goes-off")
        before = self.entry(lane)
        pgid = mine._running[lane].client.pgid
        replies = self.board.state()["boxes"]
        self.move(32)
        self.stays(mine, lane)
        self.move(2)
        self.goes_off(mine, lane)
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertEqual(self.logged("closed"), ["fake-session-1"])
        after = self.entry(lane)
        for field in ("session", "name", "model", "effort", "mode", "agent", "folder", "started", "cards"):
            self.assertEqual(after[field], before[field], field)
        self.assertEqual((after["working"], after["reason"]), ([], None))
        self.assertTrue(any("nothing running for 33 minutes" in n for n in mine.notes), mine.notes)
        # nothing was posted on any card for it
        self.assertEqual([(b["id"], b.get("reply")) for b in self.board.state()["boxes"]],
                         [(b["id"], b.get("reply")) for b in replies])

    def test_a_process_in_a_session_of_its_own_is_found_below_its_parent(self):
        import subprocess
        child = subprocess.Popen([sys.executable, "-c",
                                  "import subprocess,time;subprocess.Popen(['sleep','60'],start_new_session=True);time.sleep(60)"],
                                 start_new_session=True)
        try:
            self.assertTrue(until(lambda: len(acp.descendant_pids(child.pid)) >= 1, 10))
            found = acp.descendant_pids(child.pid)
            found[child.pid] = "S"
            # the sleeper is in neither the test's group nor the child's, so a group check sees nothing
            sleeper = [pid for pid in found if pid != child.pid and os.getpgid(pid) == pid]
            self.assertTrue(sleeper)
            self.assertNotIn(sleeper[0], (os.getpgrp(), child.pid))
        finally:
            below = acp.descendant_pids(child.pid) or {}
            for pid in list(below) + [child.pid]:
                try:
                    os.kill(pid, 9)
                except OSError:
                    pass
            child.wait()

    def test_the_33_minutes_are_a_constant(self):
        self.assertEqual(lanes.QUIET_SECONDS, 33 * 60)

    # -- stays on
    def test_an_agent_with_a_turn_open_does_not_go_off(self):
        mine, lane, folder = self.started("turn-open", FAKE_ACP_STALL="1")
        self.say(lane, "Stuck", "stall here")
        self.assertTrue(until(lambda: self.board.holds_claim(lane), 10))
        self.move(40)
        self.stays(mine, lane)

    def test_an_agent_with_a_request_for_the_persons_ok_waiting_does_not_go_off(self):
        mine, lane, _ = self.started("asking", FAKE_ACP_PERMISSION="both")
        self.say(lane, "Ask", "run something")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("asking"), 15))
        self.move(40)
        self.stays(mine, lane)

    def test_an_agent_with_a_tool_call_started_and_not_ended_does_not_go_off(self):
        mine, lane, _ = self.started("open-call", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Build", "open a call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.assertEqual(mine._running[lane].client.open_calls(), 1)
        self.move(40)
        self.stays(mine, lane)
        # its end is an update, which starts the quiet again
        card = self.say(lane, "End", "end the call")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: mine._running[lane].client.open_calls() == 0, 10))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        time.sleep(1)
        self.assertEqual(mine.running(), [lane])
        self.move(34)
        self.goes_off(mine, lane)

    def test_an_agent_with_a_new_process_in_its_group_does_not_go_off_when_its_entry_says_so(self):
        mine, lane, _ = self.started("new-process", {"group_check": True}, FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Spawn", "spawn a process")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        pid = self.logged("spawned")[0]
        self.addCleanup(self.end_process, pid)
        self.assertEqual(mine._running[lane].client.new_processes(), 1)
        self.move(40)
        self.stays(mine, lane)
        os.kill(pid, 9)
        self.assertTrue(until(lambda: mine._running[lane].client.new_processes() == 0, 10))
        self.goes_off(mine, lane)

    def test_a_server_started_after_it_was_ready_and_what_that_server_starts_keep_nothing_on(self):
        mine, lane, _ = self.started("own-server", {"group_check": True}, FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Server", "start a server")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        server = self.logged("server")[0]
        self.addCleanup(self.end_process, server)
        below = until(lambda: list(acp.descendant_pids(server) or {}), 10)
        self.assertTrue(below, "the server did not start its own process")
        for pid in below:
            self.addCleanup(self.end_process, pid)
        self.assertEqual(mine._running[lane].client.new_processes(), 0)
        self.move(40)
        self.goes_off(mine, lane)

    def test_only_a_branch_whose_head_a_command_started_is_work(self):
        # 101 the agent's own program, there when it was ready; 102 a server it started after, and
        # 103 what that server started while a command ran; 104 a command left running, and 105
        # below it; 106 a program started again below the agent, outside any command, and 107 a
        # command's shell below it; 108 a command's process that ended (a zombie); 109 one ps gave
        # no start for
        found = {101: (100, "S", 0.0), 102: (101, "S", 10.0), 103: (102, "S", 21.0), 104: (101, "Ss", 20.5),
                 105: (104, "S", 60.0), 106: (100, "S", 40.0), 107: (106, "S", 50.5), 108: (101, "Z", 20.5),
                 109: (101, "S", None)}
        spans = [(18.0, 24.0), (48.0, 53.0)]
        self.assertEqual(acp.work_below(found, {101: "S"}, 100, spans), 4)     # 104, 105, 107 and 109
        self.assertEqual(acp.work_below(found, {101: "S"}, 100, []), 1)        # 109 alone
        self.assertEqual(acp.work_below({}, {}, 100, spans), 0)

    def test_a_late_helper_in_the_programs_group_is_not_work_even_inside_a_commands_span(self):
        # 100 the program, in group 100; 101 Claude Code, there when it was ready; 102 a helper (an MCP
        # server) that came up in the program's group at 21.0, inside a command's span, and 103 what
        # it started; 104 a command's shell in a group of its own, 105 a process it left running
        found = {101: (100, "S", 0.0), 102: (101, "S", 21.0), 103: (102, "S", 22.0),
                 104: (101, "Ss", 20.5), 105: (104, "S", 21.5)}
        groups = {100: 100, 101: 100, 102: 100, 103: 100, 104: 104, 105: 104}
        spans = [(18.0, 24.0)]
        self.assertEqual(acp.work_pids(found, {101: "S"}, 100, spans, groups), [104, 105])
        self.assertEqual(acp.work_pids(found, {101: "S"}, 100, spans), [102, 103, 104, 105])
        self.assertEqual(acp.work_pids(found, {101: "S"}, 100, spans, {}), [102, 103, 104, 105])
        self.assertEqual(acp.work_pids(found, {101: "S"}, 100, [], groups), [])
        mine = acp.process_groups()
        self.assertEqual(mine[os.getpid()], os.getpgrp())

    def test_when_a_process_started_is_read_from_ps(self):
        self.assertEqual([acp._elapsed(t) for t in ("05:07", "01:02:03", "2-01:02:03", "1:2:3:4", "x", "a-01:02")],
                         [307, 3723, 2 * 86400 + 3723, None, None, None])
        import subprocess
        child = subprocess.Popen(["sleep", "30"])
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        at = time.time()
        found = acp.processes_below(os.getpid())
        self.assertEqual(found[child.pid][0], os.getpid())
        self.assertLess(abs(found[child.pid][2] - at), 2.5)
        self.assertEqual(acp.descendant_pids(os.getpid())[child.pid], found[child.pid][1])

    def test_the_group_is_not_looked_at_for_an_agent_whose_entry_does_not_say_so(self):
        mine, lane, _ = self.started("no-group-check", FAKE_ACP_BACKGROUND="1")
        card = self.say(lane, "Spawn", "spawn a process")
        self.assertTrue(self.reply_of(card))
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        pgid = mine._running[lane].client.pgid
        self.addCleanup(self.end_process, self.logged("spawned")[0])
        self.move(40)
        self.goes_off(mine, lane)
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)

    def test_an_update_within_the_33_minutes_starts_the_quiet_again(self):
        mine, lane, _ = self.started("update")
        self.move(20)
        card = self.say(lane, "Second", "words of the second card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 10))
        self.move(20)
        self.stays(mine, lane)
        self.move(14)
        self.goes_off(mine, lane)

    # -- the next card
    def test_the_next_card_picks_the_conversation_up_and_the_agent_is_not_told_what_it_is_again(self):
        mine, lane, folder = self.started("again")
        name = self.entry(lane)["name"]
        self.move(40)
        self.goes_off(mine, lane)
        card = self.say(lane, "Second", "words of the second card")
        wanted = [{"lane": lane, "folder": str(folder), "project": "Again", "since": time.time(), "trusted": True}]
        for thread in mine.want(wanted):
            thread.join(60)
        self.assertEqual(mine.running(), [lane], mine.notes)
        self.assertEqual(self.reply_of(card), "ECHO: words of the second card")
        picked = self.logged("picked_up")
        self.assertEqual([(p["how"], p["sessionId"]) for p in picked], [("resume", "fake-session-1")])
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["name"], entry["session"]), ("running", name, "fake-session-1"))
        self.assertEqual(sum(INTRO_WORDS in p for p in self.prompts_seen()), 1)

    # -- the operator starts
    def test_when_the_operator_starts_an_idle_agent_is_recorded_off_and_a_cut_off_one_is_brought_back(self):
        idle, folder_a = self.lane("idle-agent")
        cut, folder_b = self.lane("cut-off-agent")

        def entry(lane, folder, **more):
            return {"name": "helper-" + lane, "agent": "fake", "session": "fake-session-1", "lane": lane,
                    "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                    "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto", "usage": None,
                    "state": "running", "reason": None, **more}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [
            entry(idle, folder_a), entry(cut, folder_b, working=["m1"])]}))
        mine = self.generation()
        for thread in mine.reload():
            thread.join(60)
        self.assertEqual(mine.running(), [cut], mine.notes)
        self.assertEqual(self.entry(idle)["state"], "off")
        self.assertEqual(self.entry(idle)["session"], "fake-session-1")
        self.assertEqual(self.entry(idle)["name"], "helper-" + idle)
        self.assertEqual(len(self.logged("picked_up")), 1)

    # -- the record
    def test_a_new_conversation_keeps_the_ids_of_the_old_ones(self):
        lane, folder = self.lane("past-ids")
        entry = {"name": "helper", "agent": "fake", "session": "an-older-session", "lane": lane,
                 "folder": str(folder.resolve()), "program_folder": None, "cards": [], "working": [],
                 "started": 1793800000, "model": "Haiku", "effort": None, "mode": "auto", "usage": None,
                 "state": "off", "reason": None, "past_sessions": ["the-oldest"]}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [entry]}))
        mine = self.generation()
        mine.agent = "fake"     # the agent a new conversation is started with
        wanted = [{"lane": lane, "folder": str(folder), "project": "Past", "since": time.time(), "trusted": True}]
        for thread in mine.want(wanted):
            thread.join(60)
        self.assertEqual(mine.running(), [lane], mine.notes)
        kept = self.entry(lane)
        self.assertEqual(kept["session"], "fake-session-1")
        self.assertEqual(kept["past_sessions"], ["the-oldest", "an-older-session"])
        self.assertNotEqual(kept["name"], "helper")

    # -- handoff
    def test_a_due_agent_reaches_its_safe_moment_and_still_goes_off_when_no_handoff_follows(self):
        usage = self.root / ("usage-%d.json" % Quiet.count)
        usage.write_text(json.dumps({"used": 150000, "size": 200000}))     # 75 percent: due at the default, 33
        lane, folder = self.lane("due-quiet")
        mine = self.generation(FAKE_ACP_USAGE=str(usage))
        mine.wait_seconds = 1       # short listen calls, so the top of the listen loop, where the moment is taken, comes often
        mine.start(lane, "fake", "", "haiku", str(folder), "due-quiet")
        card = self.say(lane, "First", "words of the first card")
        self.assertEqual(self.reply_of(card), "ECHO: words of the first card")
        moment = "reached a safe moment for the due handoff of lane %s" % lane
        self.assertTrue(until(lambda: any(moment in n for n in mine.notes), 15), mine.notes)
        self.move(32)
        self.stays(mine, lane)
        self.move(2)
        self.goes_off(mine, lane)
        self.assertEqual(len([n for n in mine.notes if moment in n]), 1)
        self.assertEqual(self.entry(lane)["handoff"]["stage"], "due")      # kept for its next start
        self.assertEqual(self.logged("closed"), ["fake-session-1"])


if __name__ == "__main__":
    unittest.main()
