"""The first proof, live: the operator starts one real Claude Code agent through
its ACP program on Haiku, hands it one message from a card on a scratch board,
and the agent's answer lands on that card. Then everything it started is gone.

This starts a real agent on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips, naming the install line, when Node 22 or the installed ACP
    program is missing

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its own home; HOME stays the real one for the agent, where
Claude Code's login is. The session asks Claude Code to load no user settings
(the adapter honours _meta.claudeCode.options.settingSources, which it builds
its SDK options from in dist/acp-agent.js), so the person's hooks, plugins and
connectors stay out and the turn stays small. The model is checked to be
Haiku before the prompt is sent. The turn's token use is printed.

Whatever happens, it ends the agent's process group, stops the board, deletes
the scratch folder, and deletes Claude Code's transcript folder for the
scratch project (named from the scratch folder, checked to hold its unique
part). Nothing else under ~/.claude is touched. The whole test has 180 seconds.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_claude_live.py -v

Install the program first, from the top of the checkout:
    npm ci --prefix app/agent_operator/agents/claude
"""

import json
import os
import re
import secrets
import shutil
import signal
import sys
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS = HERE.parent
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS.parent / "agent_operator"))

import acp  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
from scratch_board import ScratchBoard  # noqa: E402

TIME_LIMIT = 180
WITHOUT_USER_SETTINGS = {"claudeCode": {"options": {"settingSources": []}}}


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
class ClaudeLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.argv, cls.env = agents.launch("claude")
        except agents.AgentUnavailable as missing:
            raise unittest.SkipTest("%s To install the Claude Code ACP program, from the top of the checkout: %s"
                                    % (missing, agents.KNOWN["claude"]["install"]))

    def test_one_card_answered_by_claude_on_haiku(self):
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

        board = ScratchBoard(root)
        self.assertNotEqual(board.port, 8877)
        folder = board.home / "work"
        folder.mkdir()
        real_folder = folder.resolve()

        # whatever happens from here on, this runs: the transcript folder is dealt with after
        # the agent and the board are gone (cleanups run last in, first out)
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        self.addCleanup(board.stop)
        client = acp.Client(self.argv, real_folder, self.env)
        self.addCleanup(self.end_agent, client)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)

        # -- the board, a project on the scratch folder, a card, and the person's message
        board.start()
        lane = board.add_project("proof", real_folder)
        card = board.new_card(lane, "Tangerine")
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        board.say(card, "Reply with only this word and nothing else: " + word)

        # -- the agent, its session with no user settings, and Haiku chosen
        client.start()
        client.initialize()
        client.new_session(str(real_folder), meta=WITHOUT_USER_SETTINGS)
        client.set_model("haiku")

        timing = {}

        def ask(text):
            model = client.model()
            self.assertIsNotNone(model)
            self.assertIn("haiku", (model[0] + " " + model[1]).lower(),
                          "the model is not Haiku, so no prompt is sent")
            timing["from"] = time.monotonic()
            try:
                return client.prompt(text, timeout=150)
            finally:
                timing["took"] = time.monotonic() - timing["from"]

        # -- the operator's one-card step
        try:
            done = cards.serve_card(cards.Board(board.base, board.key_file), lane, "haiku", ask, wait_seconds=30)
        except acp.AcpError as problem:
            self.fail("%s\nthe program said: %s" % (problem, client.stderr_tail()))
        self.assertIsNotNone(done, "no card came")

        turn = done["turns"][-1]
        usage = turn.usage or {}
        print("\nmodel: %s | turn took %.1f s | whole test %.1f s" % (
            client.model()[1], timing.get("took", 0), time.monotonic() - started))
        print("token use (last usage_update): %s" % json.dumps(
            {k: usage[k] for k in ("used", "size", "cost") if k in usage}))
        if isinstance(turn.response, dict) and turn.response.get("usage"):
            print("token use (the prompt's answer): %s" % json.dumps(turn.response["usage"]))
        print("agent said: %r" % turn.last_message())

        self.assertIsNone(done["why"])
        self.assertEqual(turn.stop_reason, "end_turn")
        landed = board.card(card)
        self.assertIn(word, landed["reply"])
        self.assertEqual(landed["agent"], "haiku")
        self.assertFalse(board.holds_claim(lane))

    # -- cleanup
    def end_agent(self, client):
        client.close()
        if client.pgid is not None:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(client.pgid, 0)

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
