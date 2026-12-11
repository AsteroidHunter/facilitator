"""A request for the person's OK, live: the board's window asks for the Claude Code
agent of a project on Haiku in auto mode, the project's own settings hold an ask
rule for `Bash(echo tangerine*)`, and two cards each ask the agent to run such a
command. The operator puts each request on its card as the Stopped box (the
step that waits, with Haiku's explanation of it when Facilitator's own Claude
Code is installed and signed in, and the two buttons).

  - Card one is answered with "Allow it": the command runs, and the card's reply
    holds the word it printed.
  - Card two is answered "no, reply with only the word plum": the agent's turn is
    stopped (session/cancel), the words reach it as its next message, and the
    card's reply says plum. The stopped turn posts nothing.

An ask rule makes a request in auto mode: Claude Code applies ask rules before
auto mode's classifier and hands the ask to the SDK's canUseTool, marked with
matchedAskRule ("the user's stated intent is a human prompt", the SDK's sdk.d.ts),
and the adapter turns every canUseTool call into session/request_permission
(dist/acp-agent.js, canUseTool: "a request that still reaches this callback is
deliberately bypass-immune (... an explicit ask rule)"), with no "always allow"
option when an ask rule forced it.

This starts a real agent on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips when no Node 22 or newer is found

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its lock on and its own home; HOME stays the real one for the
agent, where Claude Code's login is. The operator runs in a thread of this test
(its folder fence set to the scratch home); the agent is started directly, as
the operator starts the one a card asks for. The session asks Claude Code to load
the project's settings only (settingSources ["project"]), so the ask rule is read
and the person's own hooks, plugins and connectors stay out. The effort is the
lowest the operator's entry is given here, low.

The test prints each request as the card shows it, how long each card took, and
the token use the agent reported last.

Whatever happens, it ends the agent's process group, stops the operator and the
board, deletes the scratch folder, and deletes Claude Code's transcript folders
for the scratch project (named from the scratch folder, checked to hold its
unique part). Nothing else under ~/.claude is touched. The whole test has 360
seconds after the install, which has no time limit of its own (it is given up only when
nothing arrives for 60 seconds); the alarm allows the install agents.INSTALL_SECONDS on
top, so a line slower than that ends the test.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_claude_permission_live.py -v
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

TIME_LIMIT = 360
PROJECT_SETTINGS_ONLY = {"claudeCode": {"options": {"settingSources": ["project"], "env": dict(CLAUDE_PRIVACY_ENV)}}}
ASK_RULE = {"permissions": {"ask": ["Bash(echo tangerine*)"]}}
# the Claude entry as the operator has it, at a low effort, so a proof on Haiku stays cheap
CHEAP = {"claude": dict(agents.KNOWN["claude"], effort="low")}
STOPPED = "1 step blocked, work stopped"        # the board's header of a reply that is the one waiting step
ASK = "Run this exact shell command with the Bash tool: echo %s\nThen reply with only what it printed."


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
class PermissionLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        node, _ = agents.find_node(agents.KNOWN["claude"]["node"])
        if node is None:
            raise unittest.SkipTest("Claude Code's ACP program needs Node %s or newer: name one in FACILITATOR_NODE"
                                    % agents.KNOWN["claude"]["node"])

    def test_allow_it_runs_the_step_and_words_stop_the_turn_and_arrive_next(self):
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
        folder = board.home / "work"
        (folder / ".claude").mkdir(parents=True)
        (folder / ".claude" / "settings.json").write_text(json.dumps(ASK_RULE))
        real_folder = folder.resolve()

        # whatever happens from here on, this runs, last in first out: the alarm first, then the
        # operator and its agent, then the board, and the transcript folders once they are all gone
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        self.addCleanup(board.stop)

        board.start()
        lane = board.add_project("proof", real_folder)
        operator_folder = board.data / "operator"
        operator_folder.mkdir(mode=0o700)
        (operator_folder / "mac.json").write_text(json.dumps({"board": board.base, "key": str(board.key_file)}))
        agent_operator.FOLDER = operator_folder
        self.addCleanup(setattr, agent_operator, "FOLDER", None)
        runs, pgids = [], []
        self.addCleanup(self.end_all, runs, pgids)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)        # runs first: the alarm is lifted

        notes = []
        mine = self.run_operator(board, operator_folder, notes, runs)
        self.assertTrue(until(lambda: self.operator_connected(board), 30), "the operator did not connect")

        # -- started on Haiku (the program installed the first time)
        began = time.monotonic()
        mine[0].start(lane, "claude", "", "haiku", str(real_folder), "proof")
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)
        pgids.append(mine[0]._running[lane].client.pgid)
        entry = self.entry(operator_folder, lane)
        print("\nstarted in %.1f s: %s, mode %s, effort %s" % (time.monotonic() - began, entry["model"],
                                                               entry["mode"], entry["effort"]))
        self.assertEqual(entry["mode"], "auto", "the agent is not in auto mode")
        self.assertIn("haiku", entry["model"].lower())

        # -- card one: "Allow it" runs the command
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        one = board.new_card(lane, "Tangerine one")
        asked = time.monotonic()
        board.say(one, ASK % word)
        request = self.request_on(board, one)
        print("card one's request, as the card shows it:\n%s" % json.dumps(
            {key: request.get(key) for key in ("command", "tool", "reason", "explain")}))
        self.assertEqual(request["state"], "waiting")
        self.assertIn(word, request["command"])
        board.press(one, "allow", request["id"])
        reply = self.reply_after(board, one, request)
        print("card one answered in %.1f s: %r" % (time.monotonic() - asked, reply))
        self.assertIn(word, reply)
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 20))
        print("token use after card one: %s" % json.dumps(self.entry(operator_folder, lane)["usage"]))

        # -- card two: words count as No, the turn is stopped, and the words arrive next
        other = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        two = board.new_card(lane, "Tangerine two")
        asked = time.monotonic()
        board.say(two, ASK % other)
        request = self.request_on(board, two)
        print("card two's request, as the card shows it:\n%s" % json.dumps(
            {key: request.get(key) for key in ("command", "tool", "reason", "explain")}))
        board.say(two, "no, reply with only the word plum")
        reply = self.reply_after(board, two, request)
        print("card two answered in %.1f s: %r" % (time.monotonic() - asked, reply))
        self.assertIn("plum", reply.lower())
        self.assertNotIn(other, reply)
        self.assertEqual(len(self.rows(board, two)), 2, "the stopped turn posted something")
        self.assertTrue(until(lambda: self.entry(operator_folder, lane)["working"] == [], 20))
        self.assertTrue(until(lambda: not board.holds_claim(lane), 20))
        print("token use after card two: %s" % json.dumps(self.entry(operator_folder, lane)["usage"]))
        print("operator log: %s" % json.dumps(notes))
        self.assertTrue([n for n in notes if n.startswith("passed the person's answer to a request for an OK")])
        self.assertTrue([n for n in notes if "with words, which count as No" in n])
        self.assertIsNone(self.entry(operator_folder, lane)["asking"])
        print("whole test %.1f s" % (time.monotonic() - started))

    # -- the cards
    @staticmethod
    def request_on(board, card):
        """The step that waits on the card, once the request is its Stopped box."""
        def waiting():
            found = board.card(card).get("replySteps") or {}
            return next((s for s in found.get("steps", []) if s["state"] == "waiting" and not s.get("answer")), None)
        found = until(waiting, 150)
        if not found:
            raise AssertionError("no request came on the card; its steps are %r" % board.card(card).get("replySteps"))
        return found

    @staticmethod
    def reply_after(board, card, request):
        def answered():
            now = board.card(card)
            reply = now.get("reply") or ""
            done = reply and reply != STOPPED and not board.waiting(card, request["id"]) \
                and not board.holds_claim(now["project"])
            return reply if done else None

        found = until(answered, 150)
        if not found:
            raise AssertionError("no reply came after the answer; the card's reply is %r" % board.card(card).get("reply"))
        return found

    @staticmethod
    def rows(board, card):
        status, thread = board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"] if status == 200 else []

    # -- the operator, as the program runs it
    def run_operator(self, board, folder, notes, runs):
        """An operator run in a thread of this test, as agent_operator.run does in the
        program. (lanes, stopping, thread), kept in runs."""
        mine = lanes.Lanes(folder, board.base, board.key_file, table=CHEAP, home=str(board.home),
                           session_meta=PROJECT_SETTINGS_ONLY, note=notes.append)
        stopping = threading.Event()
        thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), mine, stopping), daemon=True)
        made = (mine, stopping, thread)
        runs.append(made)
        thread.start()
        return made

    @staticmethod
    def entry(folder, lane):
        record = json.loads((folder / "agents.json").read_text())["agents"]
        return next(e for e in record if e["lane"] == lane)

    @staticmethod
    def operator_connected(board):
        status, said = board.call("GET", "/machines")
        return status == 200 and next((m for m in said["machines"] if m["id"] == "this"), {}).get("operator", {}).get("connected")

    # -- cleanup
    def end_all(self, runs, pgids):
        """The operator and its agent ended, whatever state the test was left in, and
        the agent's process group checked gone."""
        for mine, stopping, thread in runs:
            stopping.set()
            mine.close_all()
            thread.join(30)
        for pgid in pgids:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(pgid, 0)

    def remove_transcripts(self, real_folder, unique):
        """Claude Code's transcript folders for the scratch project, deleted when the
        name holds the scratch folder's unique part, and said so when none is there."""
        projects = Path.home() / ".claude" / "projects"
        names = {transcript_folder_name(real_folder)}
        names.update(p.name for p in projects.glob(transcript_folder_name(Path("/private/tmp/acp-proof-" + unique)) + "*"))
        removed = False
        for name in sorted(names):
            found = projects / name
            if found.is_dir() and not found.is_symlink() and found.parent == projects and unique in name:
                shutil.rmtree(str(found))
                print("removed ~/.claude/projects/%s" % name)
                removed = True
        if not removed:
            print("no transcript folder for the scratch project under ~/.claude/projects to remove")


if __name__ == "__main__":
    unittest.main()
