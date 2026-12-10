"""The first proof, live: the operator starts one real Claude Code agent through
its ACP program on Haiku 5.5, hands it one message from a card on a scratch
board, and the agent's answer lands on that card. Then everything it started is
gone.

Before that, the start goes the way the Mac app's operator goes, with PATH set to
the app guard's fixed PATH (desktop/shared/board_guard.py, FIXED_PATH), which
holds no keg-only Homebrew Node: Node 22 is found by the operator's own lookup,
the pinned ACP program is installed by the operator into a scratch operator
folder (downloaded from the npm registry by fetch.py, with no npm and nothing run
by hand), into the folder of its pin, the install is checked to hold the SDK's own Claude Code for this machine (an
optional package with no install script), and the sign-in is read from that
Claude Code before any prompt.

The session is set up the way the operator sets up every agent it starts
(lanes.Orchestrator._set_up): model, then mode, then effort. The model is Haiku,
the effort the lowest the model offers (or none, when it offers no effort), and
the mode must read auto before the prompt is sent. The agent's name is made
from the live model's class and checked for its shape. The plan limits the
agent reports are written by the client to a limits file in the scratch folder
(acp.write_limit, as the Mac's operator writes the board's
data/claude-limits.json), and every window that file holds must be sane. A
second session in the same program is then set up with the operator's
defaults (Opus 5.5 at xhigh, in auto mode) and its name read back, with no
prompt, so the default model is proven at no token cost.

This starts a real agent on the person's own Claude login and spends a few
tokens of their plan, so it never runs by itself:

  - it skips unless FACILITATOR_LIVE_AGENTS=1 is set
  - it skips whenever CI is set, so GitHub's CI can never run it (CI also
    lists only the files directly in app/tests, and this one is a folder below)
  - it skips when no Node 22 or newer is found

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
part). Nothing else under ~/.claude is touched. The download is in the scratch
operator folder, so it goes with it. The whole test has 180 seconds after the install, which has no time
limit of its own (it is given up only when nothing arrives for 60 seconds); the alarm allows the install
agents.INSTALL_SECONDS on top, so a line slower than that ends the test.

A second case proves the cheaper model for a worker's helpers (agents.py, subagent_env): the program is
started through the Orchestrator's own _launch on Opus 5.5, which sets CLAUDE_CODE_SUBAGENT_MODEL to sonnet, a
session at the lowest effort is asked for two general-purpose subagents, the first with no model named and the
second naming opus, and the Claude Code messages the adapter passes on (acp.RAW_SDK) must name Sonnet as well as
Opus; the first must say it runs on Sonnet and the second on Opus, so the variable never moves a subagent that is
named a model. It runs twice, the second time with a Settings pick (the session opened with
ANTHROPIC_CUSTOM_MODEL_OPTION in _meta.claudeCode.options.env, which must not hide the program's own environment).
It starts no board, so its scratch folder is in the temporary folder (TMPDIR) rather than /tmp. It spends a few
tokens on each of Opus and Sonnet.

    cd app && FACILITATOR_LIVE_AGENTS=1 python3 -B -m unittest tests/live/test_operator_claude_live.py -v
"""

import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import sys
import tempfile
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
from scratch_board import CLAUDE_PRIVACY_ENV, ScratchBoard  # noqa: E402

TIME_LIMIT = 180
WITHOUT_USER_SETTINGS = {"claudeCode": {"options": {"settingSources": [], "env": dict(CLAUDE_PRIVACY_ENV)}}}
GUARD = TESTS.parent.parent / "desktop" / "shared" / "board_guard.py"
EFFORTS = ("minimal", "low", "medium", "high", "xhigh", "max")     # lowest first
NAME_SHAPE = r"^%s-%s-\d{8}_\d{6}Z$"


class Owner:
    """What an Orchestrator asks of the Lanes holding it while a session is set up."""

    def __init__(self, environ=None, folder=None):
        self.base, self.key_file, self.seal_file = "http://127.0.0.1:9", "/nowhere", None
        self.notes = []
        # what _launch and _meta ask of it: the environment and the operator folder the program is started from, the
        # co-author switch and what each session is opened with (no user settings)
        self.environ, self.folder, self.coauthor = environ, folder, False
        self.session_meta = WITHOUT_USER_SETTINGS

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


class TookTooLong(Exception):
    pass


def transcript_folder_name(real_path):
    """The folder name Claude Code keeps a project's transcripts under: the
    project's real path with each / made -. Exact for paths of letters, digits,
    hyphens and slashes, which is all a scratch folder in /tmp has."""
    return str(real_path).replace("/", "-")


@unittest.skipUnless(os.environ.get("FACILITATOR_LIVE_AGENTS") == "1",
                     "live test: set FACILITATOR_LIVE_AGENTS=1 to run it (it starts a real agent on your login)")
@unittest.skipIf(os.environ.get("CI"), "live test: never run in CI")
class ClaudeLive(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.environ = guard_environment()
        node, _ = agents.find_node(agents.KNOWN["claude"]["node"], cls.environ)
        if node is None:
            raise unittest.SkipTest("Claude Code's ACP program needs Node %s or newer: name one in FACILITATOR_NODE"
                                    % agents.KNOWN["claude"]["node"])

    def test_one_card_answered_by_claude_on_haiku(self):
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

        board = ScratchBoard(root)
        self.assertNotEqual(board.port, 8877)
        folder = board.home / "work"
        folder.mkdir()
        real_folder = folder.resolve()

        # -- the operator's start, up to the program: Node found on the guard's PATH, the
        # program installed into the scratch operator folder, the sign-in read. The pinned
        # package files are copied to a scratch checkout.
        entry = agents.KNOWN["claude"]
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
            argv, env = agents.launch("claude", environ=self.environ, base=checkout, folder=operator_folder)
        except agents.AgentUnavailable as refused:
            self.fail("the operator did not start Claude Code: %s" % refused)
        pinned = hashlib.sha256((package / "package-lock.json").read_bytes()).hexdigest()
        installed = operator_folder / "agents" / "claude" / pinned[:agents.PIN_CHARS]
        print("\nnode: %s (PATH was %s)" % (argv[0], self.environ["PATH"]))
        print("installed by the operator in %.1f s" % (time.monotonic() - installing))
        self.assertEqual(argv[1], str(installed / entry["program"]))
        self.assertEqual((installed / agents.STAMP).read_text().strip(), pinned)
        for left in agents.OLD_NPM_FOLDERS:
            self.assertFalse((operator_folder / "agents" / left).exists(), "npm's %s was made" % left)
        claude = agents.claude_code(entry, installed)
        self.assertIsNotNone(claude, "the install holds no Claude Code for %s" % agents.platform_names())
        self.assertIn(str(claude), agents._signed_in, "the sign-in was not read before the start")
        self.assertIsNone(agents._signed_in[str(claude)][1])
        signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)

        # whatever happens from here on, this runs: the transcript folder is dealt with after
        # the agent and the board are gone (cleanups run last in, first out)
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        self.addCleanup(board.stop)
        limits = root / "claude-limits.json"
        sent_limits = []    # every plan limit the adapter sends, as it sends it

        def heard(params):
            update = params.get("update") if isinstance(params.get("update"), dict) else {}
            meta = update.get("_meta") if isinstance(update.get("_meta"), dict) else {}
            if update.get("sessionUpdate") == "usage_update" and acp.RATE_LIMIT_META in meta:
                sent_limits.append(meta[acp.RATE_LIMIT_META])

        client = acp.Client(argv, real_folder, env, environ=self.environ, limits_file=limits, on_update=heard)
        self.addCleanup(self.end_agent, client)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)

        # -- the board, a project on the scratch folder, a card, and the person's message
        board.start()
        lane = board.add_project("proof", real_folder)
        card = board.new_card(lane, "Tangerine")
        word = "tangerine-%d" % (1000 + secrets.randbelow(9000))
        board.say(card, "Reply with only this word and nothing else: " + word)

        # -- the agent, its session with no user settings, set up as the operator sets one
        # up: Haiku, then auto mode, then the lowest effort it offers
        client.start()
        client.initialize()
        client.new_session(str(real_folder), meta=WITHOUT_USER_SETTINGS)
        print("\nsession: %s" % client.session_id)
        owner = Owner()
        mine = lanes.Orchestrator(owner, lane, "claude", None, "haiku", str(real_folder), "proof")
        mine.client = client
        client.set_model("haiku")
        lowest = next((e for e in EFFORTS if e in client.offers("thought_level")), None)
        print("\nefforts offered on %s: %s; using %s" % (client.model()[1], client.offers("thought_level"), lowest))
        model_name, effort, mode = mine._set_up(dict(entry, effort=None), "haiku", lowest, None)
        name = lanes.agent_name(lane, mine.word, int(lanes.now()))
        print("set up: model %s, effort %s, mode %s; name %s" % (model_name, effort, mode, name))
        self.assertEqual((mode, client.mode()), ("auto", "auto"), "Haiku 5.5 was not put in auto mode")
        self.assertEqual(effort, lowest)
        self.assertEqual(client.option("thought_level"), lowest)
        self.assertEqual(mine.word, "haiku")
        self.assertRegex(name, NAME_SHAPE % (lane, "haiku"))
        self.assertEqual(mine.notice.line(), "")

        timing = {}

        def ask(text):
            model = client.model()
            self.assertIsNotNone(model)
            self.assertIn("haiku", (model[0] + " " + model[1]).lower(),
                          "the model is not Haiku, so no prompt is sent")
            self.assertIn("5.5", model[1], "the model is not Haiku 5.5, so no prompt is sent")
            self.assertEqual(client.mode(), "auto", "the session is not in auto mode, so no prompt is sent")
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
        print("plan limits as the adapter sent them: %s" % json.dumps(sent_limits))
        written = json.loads(limits.read_text()) if limits.is_file() else None
        print("plan limits as the operator wrote them (mode %s): %s" % (
            oct(limits.stat().st_mode & 0o777) if limits.is_file() else "-", json.dumps(written)))

        self.assertIsNone(done["why"])
        self.assertEqual(turn.stop_reason, "end_turn")
        landed = board.card(card)
        self.assertIn(word, landed["reply"])
        self.assertNotIn("Auto mode unavailable", landed["reply"])
        self.assertEqual(landed["agent"], "haiku")
        self.assertFalse(board.holds_claim(lane))

        # -- a second session, set up with the operator's defaults, and no prompt
        client.new_session(str(real_folder), meta=WITHOUT_USER_SETTINGS)
        print("models offered: %s" % json.dumps([
            {k: o.get(k) for k in ("value", "name", "description")}
            for option in acp.model_options(client.config_options) for o in acp._items(option)]))
        mine.notice = cards.Notice()
        model_name, effort, mode = mine._set_up(entry, "", entry["effort"], None)
        name = lanes.agent_name(lane, mine.word, int(lanes.now()))
        print("default set up: model %s (%s), effort %s, mode %s; name %s"
              % (model_name, client.model()[0], effort, mode, name))
        self.assertTrue(acp.names(model_name, "Opus 5.5") or acp.names(
            (acp.current_item(client.config_options, "model") or {}).get("description"), "Opus 5.5"),
            "the default model is not Opus 5.5")
        self.assertEqual((effort, client.option("thought_level")), ("xhigh", "xhigh"))
        self.assertEqual((mode, client.mode()), ("auto", "auto"))
        self.assertEqual(mine.word, "opus")
        self.assertRegex(name, NAME_SHAPE % (lane, "opus"))
        self.assertEqual(owner.notes, [])

        # the plan limits, written by the client as the board's operator writes them. Claude Code
        # builds each window from the API's headers for that window alone, so an event can carry
        # one window without the other: each window written must be sane, and one at least
        self.assertIsNotNone(written, "no plan limits were written")
        self.assertEqual(limits.stat().st_mode & 0o777, 0o600)
        self.assertTrue(set(written) & {"five_hour", "seven_day"}, written)
        for window, longest in (("five_hour", 5 * 3600), ("seven_day", 7 * 86400)):
            got = written.get(window)
            if got is None:
                continue
            self.assertTrue(0 <= got["used_percentage"] <= 100, got)
            self.assertTrue(time.time() - 60 < got["resets_at"] <= time.time() + longest + 60, got)

    def test_a_subagent_that_names_no_model_runs_on_sonnet_when_the_program_starts_on_opus(self):
        # -- the whole test has a time limit, as the first has
        # the install has no time limit of its own (it is given up only when nothing arrives for 60 seconds);
        # the alarm allows it agents.INSTALL_SECONDS on top, and a slower line ends the test
        def too_long(*_):
            raise TookTooLong("the live test took more than %d seconds" % (2 * TIME_LIMIT))

        signal.signal(signal.SIGALRM, too_long)
        signal.setitimer(signal.ITIMER_REAL, 2 * TIME_LIMIT + agents.INSTALL_SECONDS)
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)

        # -- the scratch place: in the temporary folder (TMPDIR), since no board needs a short path here
        unique = secrets.token_hex(4)
        root = Path(tempfile.gettempdir()) / ("acp-proof-" + unique)
        self.assertRegex(root.name, r"^[A-Za-z0-9-]+$")
        os.mkdir(str(root), 0o700)
        self.addCleanup(shutil.rmtree, str(root), True)
        folder = root / "work"
        folder.mkdir()
        real_folder = folder.resolve()
        operator_folder = root / "operator"
        operator_folder.mkdir(mode=0o700)
        self.addCleanup(self.remove_transcripts, real_folder, unique)
        entry = agents.KNOWN["claude"]
        table = {"claude": entry}
        agents._signed_in.clear()
        # the Settings pick of the second run: Opus again, which opens the session naming it (pick_env)
        picked = lanes.agent_names.picked("claude-opus-5-5")
        self.assertIsNotNone(picked)
        # the second subagent is started naming "opus", as the first message tells an orchestrator to start its
        # builds, research and reviews: it must stay on Opus (code.claude.com/docs/en/sub-agents, Choose a model)
        question = ("Start exactly two subagents now, one after the other, each of type general-purpose and in the "
                    "foreground. Do not name a model for the first. Pass the model \"opus\" for the second. Ask each "
                    "to answer with the exact id of the model it runs on, in one line. Then reply with two lines "
                    "alone: \"first: \" followed by the first one's answer, then \"second: \" followed by the second "
                    "one's answer.")
        for pick in (None, picked):
            with self.subTest(pick=pick[0] if pick else "Default"):
                owner = Owner(self.environ, str(operator_folder))
                mine = lanes.Orchestrator(owner, "proof", "claude", None, "", str(real_folder), "proof")
                start = mine._start_model(entry, pick)
                self.assertEqual(start, pick[0] if pick else entry["model_alias"])
                # the operator's own start: the first run installs the pinned program into the scratch folder
                try:
                    argv, env = mine._launch(table, start)
                except lanes.Refusal as refused:
                    self.fail("the operator did not start Claude Code: %s" % refused)
                signal.setitimer(signal.ITIMER_REAL, TIME_LIMIT)
                self.assertEqual(env["CLAUDE_CODE_SUBAGENT_MODEL"], "sonnet")
                self.assertEqual(mine.subagent_model, "sonnet")
                self.assertEqual(env["ANTHROPIC_MODEL"], start)
                seen = []      # every one of Claude Code's own messages the adapter passes on
                client = acp.Client(argv, real_folder, env, environ=self.environ, on_update=lambda params: None,
                                    background_subagents=bool(entry.get("background_subagents")))
                kept = client._raw

                def spy(params, kept=kept, seen=seen):
                    if isinstance(params.get("message"), dict):
                        seen.append(params["message"])
                    kept(params)

                client._raw = spy
                self.addCleanup(self.end_agent, client)
                client.start()
                client.initialize()
                client.new_session(str(real_folder), meta=mine._meta(entry, pick))
                mine.client = client
                lowest = next((e for e in EFFORTS if e in client.offers("thought_level")), None)
                model_name, effort, mode = mine._set_up(dict(entry, effort=None), "", lowest, None, pick)
                self.assertEqual((mine.word, mode), ("opus", "auto"))
                self.assertEqual(effort, lowest)
                print("\nstarted on %s (%s), effort %s; the program's subagent variable is %s"
                      % (model_name, "pick" if pick else "Default", effort, mine.subagent_model))
                try:
                    turn = client.prompt(question, timeout=150)
                except acp.AcpError as problem:
                    self.fail("%s\nthe program said: %s" % (problem, client.stderr_tail()))
                said = turn.last_message() or ""
                print("the agent said: %r" % said)
                named = set()      # the models Claude Code's messages name, in any result's modelUsage or model field
                for message in seen:
                    usage = message.get("modelUsage")
                    named.update(usage if isinstance(usage, dict) else ())
                    if isinstance(message.get("model"), str):
                        named.add(message["model"])
                print("models Claude Code's messages name: %s (%d messages)" % (sorted(named), len(seen)))
                self.assertTrue(any("sonnet" in model.lower() for model in named),
                                "no message named Sonnet for the subagent: %s" % sorted(named))
                self.assertTrue(any("opus" in model.lower() for model in named), sorted(named))
                lines = [line.strip().lower() for line in said.splitlines()]
                first = next((line for line in lines if line.startswith("first:")), "")
                second = next((line for line in lines if line.startswith("second:")), "")
                self.assertIn("sonnet", first, "the subagent that named no model did not say it runs on Sonnet")
                self.assertIn("opus", second, "the subagent started naming opus did not say it runs on Opus")
                self.end_agent(client)

    # -- cleanup
    def end_agent(self, client):
        client.close()
        if client.pgid is not None:
            with self.assertRaises(ProcessLookupError, msg="the agent's process group is still there"):
                os.killpg(client.pgid, 0)
            print("the agent's process group %d is gone" % client.pgid)

    def remove_transcripts(self, real_folder, unique):
        """Claude Code's transcript folders for the scratch project, each deleted when its name
        holds the scratch folder's unique part, and said so when there is none. The part,
        acp-proof-<hex>, holds only letters, digits and hyphens, so a folder name keeps it
        whatever is made of the rest of the path (the temporary folder's may hold underscores)."""
        projects = Path.home() / ".claude" / "projects"
        part = "acp-proof-" + unique
        found = [other for other in sorted(projects.glob("*" + part + "*"))
                 if other.is_dir() and not other.is_symlink() and other.parent == projects and part in other.name]
        if not found:
            print("no transcript folder %s under ~/.claude/projects to remove" % transcript_folder_name(real_folder))
        for other in found:
            for kept in sorted(other.rglob("*")):
                print("  ~/.claude/projects/%s/%s" % (other.name, kept.relative_to(other)))
            shutil.rmtree(str(other))
            print("removed ~/.claude/projects/%s" % other.name)


if __name__ == "__main__":
    unittest.main()
