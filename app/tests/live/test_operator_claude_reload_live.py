"""An orchestrator brought back when the operator starts again, live: the board's
window asks for the Claude Code agent of a project on Haiku, the agent is given a
word on one card, the operator ends (its programs are ended, as Quit ends them) and
starts again, and the agent is asked for the word on another card.

This starts a real agent on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips when no Node 22 or newer is found

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its lock on and its own home; HOME stays the real one for the
agent, where Claude Code's login is. The operator runs in a thread of this test
(its folder fence set to the scratch home, since the agent's home is the real
one); the request to start comes through the board's route with the window's
cookie. The session asks Claude Code to load no user settings, so the person's
hooks, plugins and connectors stay out and the turns stay small, and the
operator asks for the same when it picks the conversation up again. The model is
Haiku before the agent's first message, and again before it is asked anything
after the restart: the operator sets the model recorded and refuses to go on when
the agent does not show it as the current one.

Three short turns are spent in all: the agent's first message (what it is), the
card that gives it the word, and the card that asks for it. The test prints which
way the operator picked the conversation up (session/resume or session/load), how
long the agent took to come back, and the token use each turn ended with.

Whatever happens, it ends the agent's process group, stops the operator and the
board, deletes the scratch folder, and deletes Claude Code's transcript folder
for the scratch project (named from the scratch folder, checked to hold its
unique part). Nothing else under ~/.claude is touched. The whole test has 300
seconds.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_claude_reload_live.py -v

The operator installs the Claude Code ACP program into the scratch operator
folder the first time it starts the agent, unless the checkout holds one
installed by hand, which it uses.
"""

import json
import os
import secrets
import shutil
import signal
import sys
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS.parent / "agent_operator"))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

TIME_LIMIT = 300
WITHOUT_USER_SETTINGS = {"claudeCode": {"options": {"settingSources": []}}}
# the Claude entry as the operator has it, at the lowest effort, so a proof on Haiku stays cheap
CHEAP = {"claude": dict(agents.KNOWN["claude"], effort="low")}


class TookTooLong(Exception):
    pass


def transcript_folder_name(real_path):
    """The folder name Claude Code keeps a project's transcripts under: the
    project's real path with each / made -. Exact for paths of letters, digits,
    hyphens and slashes, which is all a scratch folder here has."""
    return str(real_path).replace("/", "-")


@unittest.skipUnless(os.environ.get("FACILITATOR_LIVE_AGENTS") == "1",
                     "live test: set FACILITATOR_LIVE_AGENTS=1 to run it (it starts a real agent on your login)")
@unittest.skipIf(os.environ.get("CI"), "live test: never run in CI")
class ReloadLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        node, _ = agents.find_node(agents.KNOWN["claude"]["node"])
        if node is None:
            raise unittest.SkipTest("Claude Code's ACP program needs Node %s or newer, and none was found"
                                    % agents.KNOWN["claude"]["node"])

    def test_an_agent_brought_back_after_the_operator_restarts_remembers_its_conversation(self):
        # -- the whole test has a time limit, lifted first when it is cleaned up
        def too_long(*_):
            raise TookTooLong("the live test took more than %d seconds" % TIME_LIMIT)

        signal.signal(signal.SIGALRM, too_long)
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)
        started = time.monotonic()

        # -- the scratch place: letters, digits and hyphens only, for the owner alone
        unique = secrets.token_hex(4)
        root = Path("/tmp") / ("acp-proof-" + unique)
        self.assertRegex(root.name, r"^[A-Za-z0-9-]+$")
        os.mkdir(str(root), 0o700)
        self.addCleanup(shutil.rmtree, str(root), True)

        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        self.addCleanup(os.environ.pop, "FACILITATOR_TEST_LOCK", None)
        board = WindowBoard(root)
        self.assertNotEqual(board.port, 8877)
        folder = board.home / "work"
        folder.mkdir()
        real_folder = folder.resolve()

        # whatever happens from here on, this runs, last in first out: the alarm first, then the
        # operators and their agents, then the board, and the transcript folder once they are all gone
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        self.addCleanup(board.stop)

        # -- the board, a project on the scratch folder, the first operator in a thread of this test
        board.start()
        lane = board.add_project("proof", real_folder)
        operator_folder = board.data / "operator"
        operator_folder.mkdir(mode=0o700)
        (operator_folder / "mac.json").write_text(json.dumps({"board": board.base, "key": str(board.key_file)}))
        agent_operator.FOLDER = operator_folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        pgids, runs = [], []
        self.addCleanup(self.end_all, runs, pgids)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)        # runs first: the alarm is lifted

        notes = []
        first = self.run_operator(board, operator_folder, notes, runs)
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the operator did not connect")

        # -- started through the route on Haiku, given a word on one card
        began = time.monotonic()
        status, said = board.call("POST", "/orchestrator/start?owner=" + lane,
                                  json.dumps({"agent": "claude", "name": "haiku", "model": "haiku"}), page=True)
        self.assertEqual(status, 200, "%s\nthe operator's log: %s" % (said, notes))
        print("\nstarted through the route in %.1f s: %s" % (time.monotonic() - began, json.dumps(said)))
        self.assertIn("haiku", said["model"].lower(), "the model is not Haiku")
        self.assertRegex(said["name"], r"^%s-haiku-\d{8}_\d{6}Z$" % lane)
        before = first[0]._running[lane]
        pgids.append(before.client.pgid)
        session = before.client.session_id

        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        card = board.new_card(lane, "A word to remember")
        asked = time.monotonic()
        board.say(card, "Remember this word for later: %s. Reply with only the word: noted" % word)
        reply = until(lambda: board.card(card).get("reply"), 120)
        self.assertTrue(reply, "no reply came on the first card; the operator's log: %s" % notes)
        print("first card answered in %.1f s: %r" % (time.monotonic() - asked, reply))
        self.assertTrue(until(lambda: not board.holds_claim(lane), 10))
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 10))
        entry = self.entry(operator_folder, lane)
        print("token use after the first card: %s" % json.dumps(entry["usage"]))
        self.assertIsNotNone(entry["usage"])
        self.assertEqual((entry["state"], entry["session"], entry["cards"]), ("running", session, [card]))

        # -- the operator ends, as Quit ends it: its programs are ended and its record says it ran
        self.end_run(first)
        with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
            os.killpg(pgids[0], 0)
        self.assertEqual(self.entry(operator_folder, lane)["state"], "running")
        print("the operator ended; the record says the agent was running (conversation %s)" % session)

        # -- the operator starts again: the agent comes back by itself, on the same conversation
        came = time.monotonic()
        second = self.run_operator(board, operator_folder, notes, runs)
        self.assertTrue(until(lambda: second[0].running() == [lane], 120),
                        "the agent did not come back; the operator's log: %s" % notes)
        after = second[0]._running[lane]
        pgids.append(after.client.pgid)
        print("the agent came back in %.1f s, picked up by session/%s" % (time.monotonic() - came, after.reloaded_by))
        self.assertIn(after.reloaded_by, ("resume", "load"))
        self.assertEqual(after.client.session_id, session)
        model = after.client.model()
        self.assertIsNotNone(model)
        self.assertIn("haiku", model[1].lower(), "the model after the restart is not Haiku")
        entry = self.entry(operator_folder, lane)
        self.assertEqual((entry["state"], entry["session"], entry["name"]), ("running", session, said["name"]))
        self.assertEqual((entry["mode"], after.client.mode()), ("auto", "auto"))

        # -- asked for the word on another card
        card2 = board.new_card(lane, "The word")
        asked = time.monotonic()
        board.say(card2, "What was the word I asked you to remember? Reply with only that word.")
        reply2 = until(lambda: board.card(card2).get("reply"), 120)
        self.assertTrue(reply2, "no reply came on the second card; the operator's log: %s" % notes)
        print("second card answered in %.1f s: %r" % (time.monotonic() - asked, reply2))
        self.assertIn(word, reply2)
        landed = board.card(card2)
        self.assertEqual(landed["agent"], "haiku")
        self.assertTrue(until(lambda: not board.holds_claim(lane), 10))
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 10))
        entry = self.entry(operator_folder, lane)
        print("token use after the second card: %s" % json.dumps(entry["usage"]))
        self.assertEqual((entry["cards"], entry["state"]), ([card, card2], "running"))

        # -- stopped through the route
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the second operator did not connect")
        status, said = board.call("POST", "/orchestrator/stop?owner=" + lane, "", page=True)
        self.assertEqual((status, said), (200, {"ok": True, "state": "stopped"}))
        with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
            os.killpg(pgids[1], 0)
        self.assertEqual(self.entry(operator_folder, lane)["state"], "stopped")
        print("whole test %.1f s" % (time.monotonic() - started))

    # -- the operator, as the program runs it
    def run_operator(self, board, folder, notes, runs):
        """An operator run in a thread of this test, as agent_operator.run does in the
        program: a Lanes on the record in folder, which run brings the agents back on.
        (lanes, stopping, thread), kept in runs."""
        mine = lanes.Lanes(folder, board.base, board.key_file, table=CHEAP, home=str(board.home),
                           session_meta=WITHOUT_USER_SETTINGS, note=notes.append)
        stopping = threading.Event()
        thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), mine, stopping), daemon=True)
        made = (mine, stopping, thread)
        runs.append(made)
        thread.start()
        return made

    @staticmethod
    def end_run(made):
        mine, stopping, thread = made
        stopping.set()
        mine.close_all()
        thread.join(30)

    @staticmethod
    def entry(folder, lane):
        record = json.loads((folder / "agents.json").read_text())["agents"]
        return next(e for e in record if e["lane"] == lane)

    # -- cleanup
    @staticmethod
    def operator_connected(board):
        status, said = board.call("GET", "/machines")
        return status == 200 and next((m for m in said["machines"] if m["id"] == "this"), {}).get("operator", {}).get("connected")

    def end_all(self, runs, pgids):
        """Every operator and its agent ended, whatever state the test was left in, and
        each agent's process group checked gone."""
        for made in runs:
            self.end_run(made)
        for pgid in pgids:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(pgid, 0)

    def remove_transcripts(self, real_folder, unique):
        """Claude Code's transcript folder for the scratch project, deleted when its name
        holds the scratch folder's unique part, and said so when it is not there."""
        name = transcript_folder_name(real_folder)
        projects = Path.home() / ".claude" / "projects"
        found = projects / name
        if not found.is_dir() or found.is_symlink() or found.parent != projects or unique not in name:
            print("no transcript folder %s under ~/.claude/projects to remove" % name)
            return
        shutil.rmtree(str(found))
        print("removed ~/.claude/projects/%s" % name)


if __name__ == "__main__":
    unittest.main()
