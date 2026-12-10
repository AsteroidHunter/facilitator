"""Agents start by themselves, live: a card on a project with no agent starts the
project's Claude Code agent on Haiku and is answered; the test ends the agent; a
reminder set a few seconds out on the card starts it again, on the same
conversation and with the same name, and is answered. Between the two, a second
card has the agent print FACILITATOR_OPERATOR_AGENT from its own shell, which
shows the variable that has its own calls to the board carry the operator's
mark reaches the commands it runs. Then one more card, on a
second project whose agent loads the person's own Claude Code settings (their
hooks and plugins, as every session of theirs runs them), starts that agent and
is answered, which shows the person's setup does not stop an agent the operator
starts.

This starts real agents on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips when no Node 22 or newer is found

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its lock on and its own home; HOME stays the real one for the
agents, where Claude Code's login is. The operator runs in a thread of this test
(its folder fence set to the scratch home), with the agent it chooses as the
operator does (Claude Code, when it is signed in) and the model given to it as
a test's (Haiku), at the lowest effort. Nothing starts the agents but the cards
and the reminder. The first project's sessions load no user settings; the
second's load them all.

The operator installs the Claude Code ACP program into the scratch operator
folder the first time it starts an agent, unless the checkout holds one
installed by hand, which it uses; that first start is timed and printed.

Whatever happens, it ends the agents' process groups, stops the operator and the
board, deletes the scratch folder, and deletes Claude Code's transcript folders
for the scratch projects (named from the scratch folder, checked to hold its
unique part). Nothing else under ~/.claude is touched.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_autostart_live.py -v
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
from scratch_board import CLAUDE_PRIVACY_ENV, WindowBoard, until  # noqa: E402

TIME_LIMIT = 420
WITHOUT_USER_SETTINGS = {"claudeCode": {"options": {"settingSources": [], "env": dict(CLAUDE_PRIVACY_ENV)}}}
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
class AutostartLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        node, _ = agents.find_node(agents.KNOWN["claude"]["node"])
        if node is None:
            raise unittest.SkipTest("Claude Code's ACP program needs Node %s or newer: name one in FACILITATOR_NODE"
                                    % agents.KNOWN["claude"]["node"])

    def test_a_card_and_then_a_reminder_start_the_agent_on_one_conversation(self):
        # -- the whole test has a time limit, lifted first when it is cleaned up
        # the install has no time limit of its own (it is given up only when nothing arrives for 60 seconds);
        # the alarm allows it agents.INSTALL_SECONDS on top, and a slower line ends the test
        def too_long(*_):
            raise TookTooLong("the live test took more than its time limit")

        signal.signal(signal.SIGALRM, too_long)
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT + agents.INSTALL_SECONDS)
        started = time.monotonic()

        # -- the scratch place: letters, digits and hyphens only, for this account alone
        unique = secrets.token_hex(4)
        root = Path("/tmp") / ("acp-proof-" + unique)
        self.assertRegex(root.name, r"^[A-Za-z0-9-]+$")
        os.mkdir(str(root), 0o700)
        self.addCleanup(shutil.rmtree, str(root), True)

        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        self.addCleanup(os.environ.pop, "FACILITATOR_TEST_LOCK", None)
        board = WindowBoard(root)
        self.assertNotEqual(board.port, 8877)
        work, mine_too = board.home / "work", board.home / "settings"
        work.mkdir()
        mine_too.mkdir()

        # whatever happens from here on, this runs, last in first out: the alarm first, then the
        # operator and its agents, then the board, and the transcript folders once they are all gone
        self.addCleanup(self.remove_transcripts, unique)
        self.addCleanup(board.stop)

        board.start()
        lane = board.add_project("proof", work.resolve())
        other = board.add_project("proof-settings", mine_too.resolve())
        operator_folder = board.data / "operator"
        operator_folder.mkdir(mode=0o700)
        (operator_folder / "mac.json").write_text(json.dumps({"board": board.base, "key": str(board.key_file)}))
        agent_operator.FOLDER = operator_folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        runs, pgids, notes, usage = [], [], [], []
        self.addCleanup(self.end_all, runs, pgids)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)        # runs first: the alarm is lifted

        first = self.run_operator(board, operator_folder, notes, runs, WITHOUT_USER_SETTINGS)
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the operator did not connect")

        # -- 1. a card starts the agent by itself, and is answered
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        card = board.new_card(lane, "Tangerine")
        asked = time.monotonic()
        board.say(card, "Remember this word for later: %s. Reply with only this word and nothing else: %s"
                  % (word, word))
        # the install, when the first start needs one, has no time limit of its own; this waits for it for
        # 60 seconds plus agents.INSTALL_SECONDS (11 minutes), so on a slower line it fails here, before the alarm
        self.assertTrue(until(lambda: lane in first[0].running(), 60 + agents.INSTALL_SECONDS),
                        "no agent started; the operator's log: %s" % notes)
        print("\nthe card started the agent in %.1f s (its program installed first when it was not)"
              % (time.monotonic() - asked))
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)
        pgids.append(first[0]._running[lane].client.pgid)
        reply = until(lambda: board.card(card).get("reply"), 120)
        self.assertTrue(reply, "no reply came on the card; the operator's log: %s" % notes)
        print("card answered %.1f s after it was sent: %r" % (time.monotonic() - asked, reply))
        self.assertIn(word, reply)
        self.assertEqual(board.card(card)["agent"], "haiku")
        self.assertTrue(until(lambda: not board.holds_claim(lane), 10))
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 20))
        entry = self.entry(operator_folder, lane)
        usage.append(entry["usage"])
        print("token use after the card: %s" % json.dumps(entry["usage"]))
        self.assertEqual((entry["state"], entry["agent"], entry["mode"], entry["introduced"]),
                         ("running", "claude", "auto", True))
        self.assertIn("haiku", entry["model"].lower())
        self.assertRegex(entry["name"], r"^%s-haiku-\d{8}_\d{6}Z$" % lane)
        name, session = entry["name"], entry["session"]

        # -- 1b. the agent's own commands see the variable that has its calls to the board carry the operator's mark
        marked = board.new_card(lane, "Mark")
        board.say(marked, "Run the shell command `printenv %s` and reply with only what it printed, or with the "
                          "single word none if it printed nothing." % lanes.MARK_ENV)
        seen = until(lambda: board.card(marked).get("reply"), 120)
        print("the agent's shell sees %s=%r" % (lanes.MARK_ENV, seen))
        self.assertEqual((seen or "").strip().strip("`").strip(), "1", "the operator's agent did not get the "
                         "variable; the operator's log: %s" % notes)
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 20))

        # -- 2. the test ends the agent
        self.assertEqual(first[0].stop(lane), {"state": "stopped"})
        with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
            os.killpg(pgids[-1], 0)
        self.assertEqual(self.entry(operator_folder, lane)["state"], "stopped")

        # -- 3. a reminder a few seconds out on the card starts it again, on the same conversation
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3))
        status, said = board.call("POST", "/schedule?box=" + card, json.dumps(
            {"text": "What was the word I asked you to remember? Reply with only that word.", "at": at}))
        self.assertEqual(status, 200, said)
        set_at = time.monotonic()
        # the board looks at its schedules every 30 seconds
        self.assertTrue(until(lambda: lane in first[0].running(), 90),
                        "the reminder started no agent; the operator's log: %s" % notes)
        print("the reminder started the agent again %.1f s after it was set" % (time.monotonic() - set_at))
        pgids.append(first[0]._running[lane].client.pgid)
        # the answer may be the same word as the card's first reply: the card's replies are counted
        answers = until(lambda: (lambda rows: rows if len(rows) >= 2 else None)(self.rows(board, card)), 120)
        self.assertTrue(answers, "the reminder was not answered; the operator's log: %s" % notes)
        again = answers[1]
        print("reminder answered: %r" % again)
        self.assertIn(word, again)
        self.assertTrue(until(lambda: not board.holds_claim(lane), 10))
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 20))
        entry = self.entry(operator_folder, lane)
        usage.append(entry["usage"])
        print("token use after the reminder: %s; picked up by session/%s"
              % (json.dumps(entry["usage"]), first[0]._running[lane].reloaded_by))
        self.assertEqual((entry["state"], entry["name"], entry["session"]), ("running", name, session))
        self.assertIn(first[0]._running[lane].reloaded_by, ("resume", "load"))
        self.assertEqual(first[0].stop(lane), {"state": "stopped"})

        # -- 4. a card on a project whose agent loads the person's own settings
        self.end_run(first)
        second = self.run_operator(board, operator_folder, notes, runs, None)
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the second operator did not connect")
        self.assertEqual(second[0].running(), [])
        mine = board.new_card(other, "With your settings")
        asked = time.monotonic()
        board.say(mine, "Reply with only this word and nothing else: plum")
        self.assertTrue(until(lambda: other in second[0].running(), 90),
                        "no agent started with the person's settings; the operator's log: %s" % notes)
        pgids.append(second[0]._running[other].client.pgid)
        answered = until(lambda: board.card(mine).get("reply"), 180)
        self.assertTrue(answered, "no reply came with the person's settings; the operator's log: %s" % notes)
        print("with the person's own settings, answered in %.1f s: %r" % (time.monotonic() - asked, answered))
        self.assertIn("plum", answered.lower())
        self.assertTrue(until(lambda: self.entry(operator_folder, other)["working"] == [], 20))
        entry = self.entry(operator_folder, other)
        usage.append(entry["usage"])
        print("token use with the person's settings: %s, mode %s" % (json.dumps(entry["usage"]), entry["mode"]))
        self.assertEqual(entry["agent"], "claude")
        print("whole test %.1f s; the operator's log: %s" % (time.monotonic() - started, json.dumps(notes)))

    # -- the operator, as the program runs it
    def run_operator(self, board, folder, notes, runs, meta):
        """An operator run in a thread of this test, as agent_operator.run does in
        the program, the agent it starts chosen as the operator chooses, on Haiku.
        (lanes, stopping, thread), kept in runs."""
        mine = lanes.Lanes(folder, board.base, board.key_file, table=CHEAP, home=str(board.home),
                           session_meta=meta, note=notes.append, model="haiku")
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
    def rows(board, card):
        """The agent's replies on the card, oldest first."""
        status, thread = board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"] if status == 200 else []

    @staticmethod
    def entry(folder, lane):
        record = json.loads((folder / "agents.json").read_text())["agents"]
        return next(e for e in record if e["lane"] == lane)

    @staticmethod
    def operator_connected(board):
        status, said = board.call("GET", "/machines")
        return status == 200 and next((m for m in said["machines"] if m["id"] == "this"), {}).get("operator", {}).get(
            "connected")

    # -- cleanup
    def end_all(self, runs, pgids):
        """The operators and their agents ended, whatever state the test was left
        in, and the agents' process groups checked gone."""
        for made in runs:
            self.end_run(made)
        for pgid in pgids:
            with self.assertRaises(ProcessLookupError, msg="an agent's process group is still there"):
                os.killpg(pgid, 0)

    def remove_transcripts(self, unique):
        """Claude Code's transcript folders for the scratch projects, deleted when the
        name holds the scratch folder's unique part, and said so when none is there."""
        projects = Path.home() / ".claude" / "projects"
        removed = False
        for found in sorted(projects.glob(transcript_folder_name(Path("/private/tmp/acp-proof-" + unique)) + "*")):
            if found.is_dir() and not found.is_symlink() and found.parent == projects and unique in found.name:
                shutil.rmtree(str(found))
                print("removed ~/.claude/projects/%s" % found.name)
                removed = True
        if not removed:
            print("no transcript folder for the scratch projects under ~/.claude/projects to remove")


if __name__ == "__main__":
    unittest.main()
