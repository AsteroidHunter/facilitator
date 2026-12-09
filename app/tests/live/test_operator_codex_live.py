"""Codex through ACP, live: the operator installs the pinned Codex adapter
(@agentclientprotocol/codex-acp 2.13.0, which runs its own Codex 0.172.0) into a
scratch operator folder, reads Codex's sign-in from that Codex, starts one real
Codex agent on gpt-6-luna at the lowest effort it offers, hands it one message
from a card on a scratch board, and the agent's answer lands on that card. Then
everything it started is gone.

The start goes the way the Mac app's operator goes, with PATH set to the app
guard's fixed PATH (desktop/shared/board_guard.py, FIXED_PATH): Node 22 is found
by the operator's own lookup, the package is downloaded from the npm registry by
fetch.py (no npm, nothing run by hand) into the scratch operator folder, the
install is checked to hold Codex's own binary for
this machine (an optional package with no install script), and the sign-in
(`codex login status`, ChatGPT only) is read before any prompt.

The session is set up the way the operator sets up every agent it starts
(lanes.Orchestrator._set_up): model, then mode (through the session's mode
option, since Codex answers session/set_mode with nothing), then effort. Before
the prompt the model must read gpt-6-luna and the mode agent (Auto review), and
gpt-6-astra, the operator's default, must be in the live list. The agent's name
is made from the live model's class and checked for its shape. A second session
in the same program is then set up with the operator's defaults (gpt-6-astra at
xhigh, in Auto review) and its name read back, with no prompt, so the defaults
are proven at no token cost.

After the turn the adapter runs one more turn of its own on gpt-5.6-luna, in a
thread that keeps no history, to title the new session: the test waits a little
for the title it sets and prints it.

This starts a real agent on the person's own Codex sign-in and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set
  - it skips when no Node 22 or newer is found

The board is a scratch copy on a free port in /tmp/acp-proof-<8 hex digits>,
never 8877, with its own home; HOME stays the real one for the agent, where
Codex's sign-in is. The turn's token use is printed.

Whatever happens, it ends the agent's process group, stops the board, deletes
the scratch folder, and deletes Codex's session files of the sessions it opened
(sessions/**/rollout-*-<session id>.jsonl in CODEX_HOME, ~/.codex by default),
nothing else. Codex's session_index.jsonl and its SQLite files are only
reported, never edited.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_codex_live.py -v
"""

import hashlib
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
import lanes  # noqa: E402
from scratch_board import ScratchBoard  # noqa: E402

TIME_LIMIT = 240
MODEL = "gpt-6-luna"
GUARD = TESTS.parent.parent / "desktop" / "shared" / "board_guard.py"
EFFORTS = ("minimal", "low", "medium", "high", "xhigh", "max")     # lowest first
NAME_SHAPE = r"^%s-%s-\d{8}_\d{6}Z$"
TITLE_WAIT = 45             # seconds the title turn is waited for after the card's turn


class Owner:
    """What an Orchestrator asks of the Lanes holding it while a session is set up."""

    def __init__(self):
        self.base, self.key_file, self.seal_file = "http://127.0.0.1:9", "/nowhere", None
        self.notes = []

    def note(self, words):
        self.notes.append(words)
        print("operator log: %s" % words)


def guard_environment():
    """This process's environment as the app's guard gives it to the operator:
    PATH is the guard's fixed one. The only Node is the one FACILITATOR_NODE names,
    which a live run names."""
    fixed = re.search(r'^FIXED_PATH = "([^"]+)"$', GUARD.read_text(), re.M).group(1)
    environ = dict(os.environ)
    environ["PATH"] = fixed
    return environ


def codex_home():
    return Path(os.environ.get("CODEX_HOME") or (Path.home() / ".codex"))


class TookTooLong(Exception):
    pass


@unittest.skipUnless(os.environ.get("FACILITATOR_LIVE_AGENTS") == "1",
                     "live test: set FACILITATOR_LIVE_AGENTS=1 to run it (it starts a real agent on your sign-in)")
@unittest.skipIf(os.environ.get("CI"), "live test: never run in CI")
class CodexLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.environ = guard_environment()
        node, _ = agents.find_node(agents.KNOWN["codex"]["node"], cls.environ)
        if node is None:
            raise unittest.SkipTest("Codex's ACP program needs Node %s or newer: name one in FACILITATOR_NODE"
                                    % agents.KNOWN["codex"]["node"])

    def test_one_card_answered_by_codex_on_luna(self):
        # -- the whole test has a time limit, lifted first when it is cleaned up
        # the install has no time limit of its own (it is given up only when nothing arrives for 60 seconds);
        # the alarm allows it agents.INSTALL_SECONDS on top, and a slower line ends the test
        def too_long(*_):
            raise TookTooLong("the live test took more than %d seconds" % TIME_LIMIT)

        signal.signal(signal.SIGALRM, too_long)
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT + agents.INSTALL_SECONDS)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)
        started = time.monotonic()

        # -- the scratch place: letters, digits and hyphens only, for this account alone
        unique = secrets.token_hex(4)
        root = Path("/tmp") / ("acp-proof-" + unique)
        self.assertRegex(root.name, r"^[A-Za-z0-9-]+$")
        os.mkdir(str(root), 0o700)
        self.addCleanup(shutil.rmtree, str(root), True)
        sessions = []
        self.addCleanup(self.remove_session_files, sessions)

        board = ScratchBoard(root)
        self.assertNotEqual(board.port, 8877)
        folder = board.home / "work"
        folder.mkdir()
        real_folder = folder.resolve()

        # -- the operator's start, up to the program, from a scratch copy of the pinned package files
        entry = agents.KNOWN["codex"]
        checkout = root / "checkout"
        package = checkout / entry["package"]
        package.mkdir(parents=True)
        for part in agents.PACKAGE_FILES:
            shutil.copyfile(str(agents.HERE / entry["package"] / part), str(package / part))
        operator_folder = root / "operator"
        operator_folder.mkdir(mode=0o700)
        agents._signed_in.clear()
        installing = time.monotonic()
        try:
            argv, env = agents.launch("codex", environ=self.environ, base=checkout, folder=operator_folder)
        except agents.AgentUnavailable as refused:
            self.fail("the operator did not start Codex: %s" % refused)
        pinned = hashlib.sha256((package / "package-lock.json").read_bytes()).hexdigest()
        installed = operator_folder / "agents" / "codex" / pinned[:agents.PIN_CHARS]
        print("\nnode: %s (PATH was %s)" % (argv[0], self.environ["PATH"]))
        print("installed by the operator in %.1f s" % (time.monotonic() - installing))
        self.assertEqual(argv[1], str(installed / entry["program"]))
        self.assertEqual((installed / agents.STAMP).read_text().strip(), pinned)
        for left in agents.OLD_NPM_FOLDERS:
            self.assertFalse((operator_folder / "agents" / left).exists(), "npm's %s was made" % left)
        binaries = list((installed / "node_modules" / "@openai").glob("codex-*/vendor/*/bin/codex"))
        self.assertTrue(binaries, "the install holds no Codex binary for %s" % agents.platform_names())
        codex = agents.codex_native(entry, installed)
        self.assertIsNotNone(codex, "the install holds no Codex program for %s" % agents.platform_names())
        self.assertIn(str(codex), agents._signed_in, "the sign-in was not read before the start")
        self.assertIsNone(agents._signed_in[str(codex)][1])
        self.assertEqual(env["CODEX_PATH"], str(codex))
        self.assertEqual((env["INITIAL_AGENT_MODE"], env["NO_BROWSER"]), ("agent", "1"))
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)

        self.addCleanup(board.stop)
        titles = []

        def seen(params):
            update = params.get("update") or {}
            if update.get("sessionUpdate") == "session_info_update" and update.get("title"):
                titles.append(update["title"])

        client = acp.Client(argv, real_folder, env, environ=self.environ, on_update=seen)
        self.addCleanup(self.end_agent, client)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)

        # -- the board, a project on the scratch folder, a card, and the person's message
        board.start()
        lane = board.add_project("proof", real_folder)
        card = board.new_card(lane, "Tangerine")
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        board.say(card, "Reply with only this word and nothing else: " + word)

        # -- the agent, its session set up as the operator sets one up: luna, then Auto review,
        # then the lowest effort it offers
        client.start()
        client.initialize()
        client.new_session(str(real_folder))
        sessions.append(client.session_id)
        offered = [o.get("value") for option in acp.model_options(client.config_options) for o in acp._items(option)]
        print("models offered: %s" % offered)
        self.assertIn("gpt-6-astra", offered, "the operator's default model is not in the live list")
        self.assertIn(MODEL, offered)
        owner = Owner()
        mine = lanes.Orchestrator(owner, lane, "codex", None, MODEL, str(real_folder), "proof")
        mine.client = client
        client.set_model(MODEL)
        lowest = next((e for e in EFFORTS if e in client.offers("thought_level")), None)
        print("efforts offered on %s: %s; using %s" % (client.model()[1], client.offers("thought_level"), lowest))
        model_name, effort, mode = mine._set_up(dict(entry, effort=None), MODEL, lowest, None)
        name = lanes.agent_name(lane, mine.word, int(lanes.now()))
        print("set up: model %s, effort %s, mode %s; name %s" % (model_name, effort, mode, name))
        self.assertEqual((mode, client.mode(), client.option("mode")), ("agent", "agent", "agent"))
        self.assertEqual((effort, client.option("thought_level")), (lowest, lowest))
        self.assertEqual(mine.word, "codex")
        self.assertRegex(name, NAME_SHAPE % (lane, "codex"))
        self.assertEqual(mine.notice.line(), "")

        timing = {}

        def ask(text):
            self.assertEqual(client.model()[0], MODEL, "the model is not %s, so no prompt is sent" % MODEL)
            self.assertEqual(client.option("mode"), "agent", "the session is not in Auto review, so no prompt is sent")
            timing["from"] = time.monotonic()
            try:
                return client.prompt(text, timeout=180)
            finally:
                timing["took"] = time.monotonic() - timing["from"]

        try:
            done = cards.serve_card(cards.Board(board.base, board.key_file), lane, mine.word, ask, wait_seconds=30)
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
        self.assertEqual(landed["agent"], "codex")
        self.assertFalse(board.holds_claim(lane))
        self.assertEqual(turn.blocked, [])

        # -- the adapter's own title turn on gpt-5.6-luna, after the session's first turn: the
        # adapter sets a stand-in title from the prompt at once, and the one the title turn
        # wrote replaces it when that turn ends
        ends = time.monotonic() + TITLE_WAIT
        while len(titles) < 2 and time.monotonic() < ends:
            time.sleep(0.5)
        print("titles set: %s" % json.dumps(titles))
        print("title turn: %s" % ("ran, and set the title %r" % titles[-1] if len(titles) > 1 else
                                  "no title from it within %d s" % TITLE_WAIT))

        # -- a second session, set up with the operator's defaults, and no prompt
        client.new_session(str(real_folder))
        sessions.append(client.session_id)
        mine.notice = cards.Notice()
        model_name, effort, mode = mine._set_up(entry, "", entry["effort"], None)
        name = lanes.agent_name(lane, mine.word, int(lanes.now()))
        print("default set up: model %s (%s), effort %s, mode %s; name %s"
              % (model_name, client.model()[0], effort, mode, name))
        self.assertEqual(client.model()[0], "gpt-6-astra")
        self.assertEqual((effort, client.option("thought_level")), ("xhigh", "xhigh"))
        self.assertEqual((mode, client.option("mode")), ("agent", "agent"))
        self.assertEqual(mine.word, "astra")
        self.assertRegex(name, NAME_SHAPE % (lane, "astra"))
        self.assertEqual(owner.notes, [])

    # -- cleanup
    def end_agent(self, client):
        client.close()
        if client.pgid is not None:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(client.pgid, 0)

    def remove_session_files(self, sessions):
        """Codex's session files of the sessions this test opened, found by their
        ids, deleted; its index and databases are only reported."""
        home = codex_home()
        for session in sessions:
            if not re.fullmatch(r"[0-9A-Za-z-]{8,64}", session or ""):
                continue
            found = [p for p in (home / "sessions").glob("**/rollout-*-%s.jsonl" % session)
                     if p.is_file() and not p.is_symlink()]
            for path in found:
                path.unlink()
                print("removed %s" % path.relative_to(home))
            if not found:
                print("no session file for %s" % session)
            index = home / "session_index.jsonl"
            if index.is_file() and session in index.read_text(errors="replace"):
                print("session_index.jsonl names %s (left as it is)" % session)
        print("Codex's SQLite files are left as they are")


if __name__ == "__main__":
    unittest.main()
