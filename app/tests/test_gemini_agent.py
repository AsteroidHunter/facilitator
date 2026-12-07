"""The groundwork for Gemini (Google's Antigravity CLI, agy), the part that needs no Gemini
sign-in, against a stand-in agy (fixtures/fake_agy.py) written from Google's pages. The real agy is
never installed, run or signed in to here, and Gemini stays out of agents.CHOICE: each case that
needs it on patches CHOICE inside the test only. Every word a person could see is a draft, each in
one named constant.

  records    chosen.json takes a third answer: an old two-key record reads as it always did (gemini
             no), an odd answer is no and the record is kept, a record without both claude and codex
             is no record; write_chosen writes exactly two keys while Gemini is off; a board with
             no record never tries Gemini, and detect asks no program about it; a three-key file
             read by what pairing and a remote update send gives exactly two keys
  agy        the person's own agy is found on PATH or in ~/.local/bin, never downloaded; missing,
             too old (1.5.15), silent about its version and hanging each are one refusal of kind
             "own" in the drafted words; the version is read with the clean environment and
             AGY_CLI_DISABLE_AUTO_UPDATE only; the start line is agy acp --disable-telemetry, with no Node
  commands   setup's agents command, the app's sign-in forms and facilitator _agents take the
             third answer when Gemini is on and refuse it when it is off
  turn       a card on the stand-in gets "ECHO: ..." back, the session is put in agy's Auto mode and
             xhigh by its options (in Default with the one line on the first reply when agy offers no
             Auto), a permission request with Allow and Deny is answered; a signed-out
             stand-in answers the card once, in the drafted sign-in words (kind "sign-in"); more words on
             a card while agy works are answered after the first turn and never steer it; max effort is
             set as xhigh; mode and effort are set again after a pick-up; a usage report over the
             threshold makes the conversation due for a handoff (the client's own checks are in
             test_gemini_conversation.py)

    python3 -B -m unittest tests/test_gemini_agent.py -v
"""

import contextlib
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))

import acp  # noqa: E402
import agent_names  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
import limits  # noqa: E402
import operator_link  # noqa: E402
import pair  # noqa: E402
import update  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_agy.py")
ON = ("claude", "codex", "gemini")
# the drafted words, as the constants hold them (every one waits for approval)
NAME = agents.GEMINI_NAME


def agy_in(folder, **env):
    """An `agy` in folder that runs the stand-in with this Python, with env set first."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "agy"
    path.write_text("#!%s\nimport os, runpy, sys\nos.environ.update(%r)\nsys.argv = [%r] + sys.argv[1:]\n"
                    "runpy.run_path(%r, run_name='__main__')\n" % (sys.executable, env, FAKE, FAKE))
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


def said(function, *args):
    """(exit code, what it printed) of a command function."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = function(*args)
    return code, out.getvalue()


class Scratch(unittest.TestCase):
    """A scratch home and PATH, so no program of the person's own is ever found or run: PATH holds
    only the scratch bin, HOME is a scratch folder, and the places looked in beside PATH are only
    that home's ~/.local/bin."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gemini-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)
        self.home = self.root / "home"
        self.bin = self.root / "bin"
        self.operator = self.root / "operator"
        for folder in (self.home, self.bin, self.operator):
            folder.mkdir()
        env = mock.patch.dict(os.environ, {"HOME": str(self.home), "PATH": str(self.bin)})
        env.start()
        self.addCleanup(env.stop)
        places = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin",))
        places.start()
        self.addCleanup(places.stop)
        agents._signed_in.clear()

    def gemini_on(self):
        on = mock.patch.object(agents, "CHOICE", ON)
        on.start()
        self.addCleanup(on.stop)

    def record(self, text):
        (self.operator / "agents").mkdir(exist_ok=True)
        (self.operator / "agents" / "chosen.json").write_text(text)

    def recorded(self):
        return json.loads((self.operator / "agents" / "chosen.json").read_text())


class Records(Scratch):
    def test_a_two_key_record_reads_as_before_and_gemini_is_no_when_it_is_on(self):
        self.record('{"claude": true, "codex": false}')
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False})
        self.gemini_on()
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False, "gemini": False})

    def test_a_three_key_record_with_gemini_on_gives_gemini_yes(self):
        self.gemini_on()
        self.record('{"claude": true, "codex": true, "gemini": true}')
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": True, "gemini": True})
        self.assertEqual(agents.wanted_names(agents.KNOWN, self.operator), ["claude", "codex", "gemini"])

    def test_an_odd_gemini_answer_is_no_and_the_record_is_kept(self):
        self.gemini_on()
        text = '{"claude": true, "codex": false, "gemini": "yes"}'
        self.record(text)
        self.assertEqual(agents.chosen(self.operator), {"claude": True, "codex": False, "gemini": False})
        self.assertEqual((self.operator / "agents" / "chosen.json").read_text(), text)

    def test_a_record_without_codex_is_no_record(self):
        self.gemini_on()
        self.record('{"claude": true, "gemini": true}')
        self.assertIsNone(agents.chosen(self.operator))

    def test_a_record_is_two_keys_while_gemini_is_off_and_three_when_it_is_on(self):
        agents.write_chosen(self.operator, {"claude": True, "codex": False, "gemini": True})
        self.assertEqual(self.recorded(), {"claude": True, "codex": False})
        self.gemini_on()
        agents.write_chosen(self.operator, {"claude": True, "codex": False, "gemini": True})
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": True})
        agents.write_chosen(self.operator, {"claude": True, "codex": False})
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": False})
        self.assertEqual(stat.S_IMODE((self.operator / "agents" / "chosen.json").stat().st_mode), 0o600)

    def test_a_board_with_no_record_never_tries_gemini_even_with_agy_on_path(self):
        self.gemini_on()
        agy_in(self.bin)
        self.assertEqual(agents.unanswered(agents.KNOWN), ["claude", "codex"])
        self.assertEqual(agents.wanted_names(agents.KNOWN, self.operator), ["claude", "codex"])

    def test_an_old_board_with_agy_on_path_records_gemini_no_and_asks_no_program_about_it(self):
        self.gemini_on()
        seen = self.root / "env.json"
        agy_in(self.bin, FAKE_ACP_ENV_FILE=str(seen))
        asked = []

        def sign_in(name, entry, environ=None, base=None, folder=None):
            asked.append(name)
            return name == "claude", None

        with mock.patch.object(agents, "sign_in_of", side_effect=sign_in):
            found = agents.detect(folder=self.operator)
        self.assertEqual(found, {"claude": True, "codex": False, "gemini": False})
        self.assertEqual(asked, ["claude", "codex"])
        self.assertFalse(seen.exists(), "agy was run")

    def test_a_board_signed_in_to_neither_required_agent_is_still_no_answers(self):
        self.gemini_on()
        with mock.patch.object(agents, "sign_in_of", return_value=(False, None)):
            self.assertIsNone(agents.detect(folder=self.operator))

    def test_the_readers_of_older_code_still_get_exactly_two_keys(self):
        data = self.root / "data"
        (data / "operator" / "agents").mkdir(parents=True)
        (data / "operator" / "agents" / "chosen.json").write_text('{"claude": true, "codex": false, "gemini": true}')
        two = operator_link.chosen_agents(data)
        self.assertEqual(two, {"claude": True, "codex": False})
        self.assertEqual(operator_link.chosen_here(data), {"claude": True, "codex": False, "gemini": True})
        self.assertTrue(pair.chosen_shape(two))
        self.assertFalse(pair.chosen_shape(operator_link.chosen_here(data)))
        self.assertFalse(limits.uses_codex(data / "operator"))
        (data / "operator" / "agents" / "chosen.json").write_text('{"claude": true, "codex": true}')
        self.assertTrue(limits.uses_codex(data / "operator"))
        # a remote update's check of the board's answer accepts the two keys it carries
        files = {rel: ["#\n", 0o600] for rel in update.REQUIRED}
        digest = hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()
        checker = object.__new__(update.Update)
        with mock.patch.object(update, "FILES_SHA256", ""):
            kept, agents_said = checker.check({"files": files, "files_sha256": digest, "agents": two,
                                               "python": [3, 0]})
        self.assertEqual(agents_said, {"claude": True, "codex": False})
        self.assertEqual(sorted(kept), sorted(update.REQUIRED))

    def test_chosen_here_reads_a_missing_or_odd_gemini_as_no_and_no_record_as_none(self):
        data = self.root / "data"
        self.assertIsNone(operator_link.chosen_here(data))
        (data / "operator" / "agents").mkdir(parents=True)
        path = data / "operator" / "agents" / "chosen.json"
        for text in ('{"claude": true, "codex": false}', '{"claude": true, "codex": false, "gemini": "yes"}'):
            path.write_text(text)
            self.assertEqual(operator_link.chosen_here(data), {"claude": True, "codex": False, "gemini": False})

    def test_an_entry_with_no_package_is_not_installed(self):
        self.assertIsNone(agents.installed("gemini", agents.KNOWN["gemini"], folder=self.operator))


class Finding(Scratch):
    """The person's own agy: found, read for its version, refused in words, started as agy acp --disable-telemetry."""

    def entry(self):
        return agents.KNOWN["gemini"]

    def refusal(self):
        with self.assertRaises(agents.AgentUnavailable) as refused:
            agents.launch("gemini", folder=self.operator)
        self.assertEqual(refused.exception.kind, "own")
        return str(refused.exception)

    def test_agy_on_path_is_found_and_its_version_read(self):
        path = agy_in(self.bin)
        self.assertEqual(agents.own_check(self.entry()), ("found", path, (1, 5, 20)))

    def test_agy_only_in_the_local_bin_is_found_with_path_without_it(self):
        path = agy_in(self.home / ".local" / "bin")
        self.assertEqual(agents.own_check(self.entry()), ("found", path, (1, 5, 20)))

    def test_no_agy_is_a_refusal_of_kind_own_in_the_drafted_words(self):
        said = self.refusal()
        self.assertEqual(said, agents.OWN_MISSING.format(name=NAME))
        self.assertIn("antigravity.google/docs/install", said)

    def test_agy_1_5_15_is_too_old_and_the_words_name_both_versions(self):
        agy_in(self.bin, FAKE_AGY_VERSION="1.5.15")
        said = self.refusal()
        self.assertEqual(said, agents.OWN_OLD.format(name=NAME, found="1.5.15", floor="1.5.16"))
        self.assertIn("1.5.15", said)
        self.assertIn("1.5.16", said)

    def test_versions_compare_as_numbers_not_as_words(self):
        for version, state in (("1.5.16", "found"), ("1.5.9", "old"), ("1.10.0", "found"), ("2.0", "found"),
                               ("1.5", "old")):
            agy_in(self.bin, FAKE_AGY_VERSION=version)
            self.assertEqual(agents.own_check(self.entry())[0], state, version)

    def test_an_agy_that_prints_no_version_is_the_silent_refusal(self):
        agy_in(self.bin, FAKE_AGY_VERSION="none")
        self.assertEqual(self.refusal(), agents.OWN_SILENT.format(name=NAME))
        self.assertEqual(agents.own_check(self.entry())[0], "silent")

    def test_a_hanging_version_read_is_refused_after_the_limit(self):
        agy_in(self.bin, FAKE_AGY_HANG="1")
        with mock.patch.object(agents, "OWN_SECONDS", 1):
            began = time.monotonic()
            self.assertEqual(self.refusal(), agents.OWN_SILENT.format(name=NAME))
        self.assertLess(time.monotonic() - began, 20)

    def test_a_version_read_that_exits_with_an_error_is_silent(self):
        path = self.bin / "agy"
        path.write_text("#!/bin/sh\necho 'agy 9.9.9'\nexit 1\n")
        path.chmod(0o755)
        self.assertEqual(agents.own_check(self.entry())[0], "silent")

    def test_the_version_is_read_in_the_clean_environment_plus_the_updater_switch_only(self):
        seen = self.root / "env.json"
        agy_in(self.bin, FAKE_ACP_ENV_FILE=str(seen))
        with mock.patch.dict(os.environ, {"GEMINI_API_KEY": "x", "GOOGLE_CLOUD_PROJECT": "x", "AGY_FOO": "x"}):
            self.assertEqual(agents.own_check(self.entry())[0], "found")
        env = json.loads(seen.read_text())
        # what Python itself adds on a Mac, and the stand-in's own switches, are not the operator's
        mine = {k for k in env if not k.startswith(("FAKE_", "__PYVENV", "__CF_", "LC_"))}
        self.assertEqual(env["AGY_CLI_DISABLE_AUTO_UPDATE"], "true")
        self.assertLessEqual(mine, set(acp.KEEP) | {"AGY_CLI_DISABLE_AUTO_UPDATE"}, sorted(mine))
        self.assertEqual({k for k in agents.OWN_ENV}, {"AGY_CLI_DISABLE_AUTO_UPDATE"})

    def test_the_start_line_is_agy_acp_with_no_node_and_nothing_is_downloaded(self):
        path = agy_in(self.bin)
        with mock.patch.object(agents, "install", side_effect=AssertionError("downloaded")), \
                mock.patch.object(agents, "find_node", side_effect=AssertionError("looked for Node")):
            argv, env, where = agents.launch_from("gemini", None, folder=self.operator)
        self.assertEqual(argv, [str(path), "acp", "--disable-telemetry"])
        # telemetry off for agy alone: Claude Code and Codex start as before, with no arguments added
        self.assertEqual([agents.KNOWN[name].get("args") for name in ("claude", "codex")], [None, None])
        self.assertEqual(env, {})
        self.assertIsNone(where)
        self.assertFalse((self.operator / "agents" / "gemini").exists())
        self.assertEqual(list(self.operator.iterdir()), [])

    def test_an_agent_that_is_not_gemini_is_started_as_before(self):
        # an entry with neither a package nor an own program still names a program file
        known = {"x": {"label": "X", "program": str(self.bin / "x"), "args": ["go"]}}
        (self.bin / "x").write_text("")
        argv, _, _ = agents.launch_from("x", known)
        self.assertEqual(argv, [str(self.bin / "x"), "go"])

    def test_the_entry_leaves_out_everything_that_waits_for_the_recording(self):
        entry = self.entry()
        for key in ("node", "package", "claude_code", "codex_native", "limit_error", "server", "server_settings",
                    "plan", "model", "late_work", "background_subagents", "group_check"):
            self.assertNotIn(key, entry)
        self.assertEqual((entry["own"], entry["args"], entry["own_floor"], entry["mode"], entry["manual_mode"]),
                         ("agy", ["acp", "--disable-telemetry"], "1.5.16", "auto", "default"))
        self.assertEqual((entry["mode_by"], entry["effort"], entry["effort_as"], entry["one_turn"]),
                         ("option", "xhigh", {"max": "xhigh"}, True))

    def test_gemini_starts_in_auto_while_claude_code_and_codex_start_as_before(self):
        table = agents.KNOWN
        self.assertEqual((table["gemini"]["mode"], table["gemini"]["manual_mode"]), ("auto", "default"))
        self.assertEqual((table["claude"]["mode"], table["claude"]["manual_mode"]), ("auto", "default"))
        self.assertEqual((table["codex"]["mode"], table["codex"]["manual_mode"]), ("agent", "workspace-write"))
        self.assertEqual(table["gemini"]["args"], ["acp", "--disable-telemetry"])

    def test_when_no_agent_can_start_the_sentence_names_three(self):
        self.gemini_on()
        self.record('{"claude": false, "codex": false, "gemini": true}')
        known = dict(agents.KNOWN)
        with self.assertRaises(agents.AgentUnavailable) as refused:
            agents.choose(known, folder=self.operator)
        self.assertEqual(refused.exception.kind, "own")
        self.assertEqual(str(refused.exception), agents.OWN_MISSING.format(name=NAME))
        # with every agent answered yes and none able to start, the three are named
        self.record('{"claude": true, "codex": true, "gemini": true}')
        with mock.patch.object(agents, "launch_from", side_effect=agents.AgentUnavailable("no", "sign-in")):
            with self.assertRaises(agents.AgentUnavailable) as refused:
                agents.choose(known, folder=self.operator)
        first = str(refused.exception).splitlines()[0]
        self.assertEqual(first, "Neither Claude Code, Codex nor %s can start on this machine. One of them is enough:" % NAME)


class Commands(Scratch):
    """setup's agents command, the sign-in forms and facilitator _agents."""

    def agents(self, *words):
        return said(agent_operator.agents_command, list(words) + ["--folder", str(self.operator)])

    def sign_in(self, *words):
        return said(agent_operator.sign_in_command, ["--folder", str(self.operator)] + list(words))

    def downloads(self):
        calls = []

        def copy(name, entry, folder):
            calls.append(name)
            return 0

        patch = mock.patch.object(agent_operator, "download_copy", side_effect=copy)
        patch.start()
        self.addCleanup(patch.stop)
        read = mock.patch.object(agents, "sign_in_of", return_value=(True, None))
        self.signs = read.start()
        self.addCleanup(read.stop)
        return calls

    def test_the_two_flag_form_is_unchanged_and_writes_two_keys(self):
        calls = self.downloads()
        code, out = self.agents("--claude", "y", "--codex", "n")
        self.assertEqual((code, out), (0, ""))
        self.assertEqual(self.recorded(), {"claude": True, "codex": False})
        self.assertEqual(calls, ["claude"])

    def test_gemini_while_it_is_off_is_refused_and_nothing_is_written(self):
        self.downloads()
        code, out = self.agents("--claude", "y", "--codex", "n", "--gemini", "y")
        self.assertEqual(code, 2)
        self.assertTrue(out.startswith("usage:"))
        self.assertFalse((self.operator / "agents").exists())

    def test_three_answers_are_recorded_and_agy_is_checked_not_downloaded(self):
        self.gemini_on()
        calls = self.downloads()
        agy_in(self.bin)
        code, out = self.agents("--claude", "y", "--codex", "n", "--gemini", "y")
        self.assertEqual((code, out), (0, ""))
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": True})
        self.assertEqual(calls, ["claude"])
        self.assertNotIn("gemini", [c[0][0] for c in self.signs.call_args_list])
        self.assertFalse((self.operator / "agents" / "gemini").exists())

    def test_no_agy_prints_the_setup_line_after_the_warning_sign_and_exits_1(self):
        self.gemini_on()
        self.downloads()
        code, out = self.agents("--claude", "y", "--codex", "n", "--gemini", "y")
        self.assertEqual(code, 1)
        self.assertEqual(out, "\N{WARNING SIGN} " + agents.OWN_SETUP_MISSING.format(name=NAME) + "\n")
        self.assertIn("antigravity.google/docs/install", out)
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": True})     # written first

    def test_agy_1_5_15_prints_the_too_old_line_and_exits_1(self):
        self.gemini_on()
        self.downloads()
        agy_in(self.bin, FAKE_AGY_VERSION="1.5.15")
        code, out = self.agents("--claude", "y", "--codex", "n", "--gemini", "y")
        self.assertEqual(code, 1)
        self.assertEqual(out, "\N{WARNING SIGN} " + agents.OWN_SETUP_OLD.format(name=NAME) + "\n")
        self.assertIn("agy update", out)

    def test_gemini_answered_no_is_not_checked_at_all(self):
        self.gemini_on()
        self.downloads()
        seen = self.root / "env.json"
        agy_in(self.bin, FAKE_AGY_VERSION="1.0.0", FAKE_ACP_ENV_FILE=str(seen))
        code, out = self.agents("--claude", "y", "--codex", "n", "--gemini", "n")
        self.assertEqual((code, out), (0, ""))
        self.assertFalse(seen.exists())
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": False})

    def test_gemini_twice_is_refused(self):
        self.gemini_on()
        self.downloads()
        code, _ = self.agents("--claude", "y", "--codex", "n", "--gemini", "y", "--gemini", "n")
        self.assertEqual(code, 2)
        self.assertFalse((self.operator / "agents").exists())

    def test_claude_and_codex_are_still_both_needed_with_gemini_on(self):
        self.gemini_on()
        self.downloads()
        self.assertEqual(self.agents("--claude", "y", "--gemini", "y")[0], 2)
        self.assertEqual(self.agents("--claude", "n", "--codex", "n", "--gemini", "n")[0], 2)

    def test_unsigned_skips_an_agent_with_its_own_program(self):
        self.gemini_on()
        with mock.patch.object(agents, "sign_in_of", return_value=(True, None)) as read:
            self.assertEqual(agent_operator.unsigned({"claude": False, "codex": False, "gemini": True}, self.operator), [])
        read.assert_not_called()

    # -- the app's sign-in forms
    def sign_in_record(self, gemini, claude=True, codex=False):
        self.gemini_on()
        self.record(json.dumps({"claude": claude, "codex": codex, "gemini": gemini}))

    def test_the_setup_form_never_lists_gemini(self):
        self.sign_in_record(True)
        with mock.patch.object(agent_operator, "own_program", return_value=Path("/nowhere/claude")), \
                mock.patch.object(agents, "read_sign_in", return_value=None):
            code, out = self.sign_in()
        self.assertEqual(code, 0, out)
        self.assertEqual([a["name"] for a in json.loads(out)["agents"]], ["claude"])

    def test_without_gemini_records_a_no(self):
        self.sign_in_record(True)
        with mock.patch.object(agent_operator, "own_program", return_value=Path("/nowhere/claude")), \
                mock.patch.object(agents, "read_sign_in", return_value=None):
            code, out = self.sign_in("--without", "gemini")
        self.assertEqual(code, 0, out)
        self.assertEqual(self.recorded(), {"claude": True, "codex": False, "gemini": False})

    def test_download_gemini_is_one_line_and_exit_1(self):
        self.sign_in_record(True)
        with mock.patch.object(agents, "install", side_effect=AssertionError("downloaded")):
            code, out = self.sign_in("--download", "gemini")
        self.assertEqual(code, 1)
        self.assertEqual(len(out.splitlines()), 1)
        self.assertIn(NAME, out)
        self.assertIn("does not download", out)

    def test_agent_gemini_gives_argv_null_and_records_nothing(self):
        self.sign_in_record(False)
        agy_in(self.bin)
        before = (self.operator / "agents" / "chosen.json").read_bytes()
        code, out = self.sign_in("--agent", "gemini")
        self.assertEqual(code, 0, out)
        entry = json.loads(out)["agents"][0]
        self.assertEqual((entry["name"], entry["label"], entry["argv"], entry["state"], entry["used"]),
                         ("gemini", NAME, None, "unread", False))
        self.assertEqual((self.operator / "agents" / "chosen.json").read_bytes(), before)

    def test_states_with_gemini_on_gives_missing_old_or_unread(self):
        self.sign_in_record(True)
        got = {}
        for version in (None, "1.5.15", "none", "1.5.20"):
            if version is not None:
                agy_in(self.bin, FAKE_AGY_VERSION=version)
            code, out = self.sign_in("--states")
            self.assertEqual(code, 0, out)
            found = json.loads(out)["agents"]
            self.assertEqual([a["name"] for a in found], ["claude", "codex", "gemini"])
            got[version] = {a["name"]: (a["state"], a["used"]) for a in found}["gemini"]
        self.assertEqual(got, {None: ("missing", True), "1.5.15": ("old", True), "none": ("old", True),
                               "1.5.20": ("unread", True)})
        self.assertNotIn(self.home.as_posix(), out)     # never a path

    def test_states_with_gemini_off_lists_no_gemini_even_with_agy_there(self):
        agy_in(self.bin)
        code, out = self.sign_in("--states")
        self.assertEqual(code, 0, out)
        self.assertEqual([a["name"] for a in json.loads(out)["agents"]], ["claude", "codex"])
        code, out = self.sign_in("--agent", "gemini")
        self.assertEqual(code, 1)

    # -- facilitator _agents
    def test_the_facilitator_command_takes_four_words_or_six_and_refuses_odd_forms(self):
        loader = importlib.machinery.SourceFileLoader("gemini_facilitator", str(APP / "facilitator"))
        cli = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
        loader.exec_module(cli)
        sent = []

        class Child:
            stdout = []

            def wait(self):
                return 0

        def popen(argv, **kwargs):
            sent.append(argv[4:])
            return Child()

        mine = self.root / "operator-folder"
        with mock.patch.object(cli, "OPERATOR_FOLDER", mine), mock.patch.object(cli, "server_python", return_value="py"), \
                mock.patch.object(cli.subprocess, "Popen", side_effect=popen):
            cli.cmd_agents(["_agents", "--claude", "y", "--codex", "n"])
            cli.cmd_agents(["_agents", "--codex", "n", "--claude", "y"])
            cli.cmd_agents(["_agents", "--claude", "y", "--codex", "n", "--gemini", "y"])
            for odd in (["--claude", "y"], ["--claude", "y", "--codex", "n", "--gemini"],
                        ["--claude", "y", "--codex", "n", "--gemini", "maybe"],
                        ["--claude", "y", "--codex", "n", "--claude", "y"],
                        ["--claude", "y", "--codex", "n", "--gemini", "y", "--x", "y"],
                        ["--gemini", "y", "--claude", "y", "--codex", "n"],
                        ["--claude", "y", "--claude", "n", "--gemini", "y"]):
                with self.assertRaises(SystemExit, msg=odd) as stop:
                    cli.cmd_agents(["_agents"] + odd)
                self.assertIn("usage: facilitator _agents --claude y|n --codex y|n", str(stop.exception))
        self.assertEqual(sent, [["--claude", "y", "--codex", "n", "--folder", str(mine)],
                                ["--codex", "n", "--claude", "y", "--folder", str(mine)],
                                ["--claude", "y", "--codex", "n", "--gemini", "y", "--folder", str(mine)]])


class Turn(unittest.TestCase):
    """A card answered through the stand-in, by the operator running against a scratch copy of the
    board with its lock on (as test_operator_autostart.py runs it), with the entry the operator
    carries for Gemini (agents.KNOWN) and the person's agy found on PATH."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-gemini-")).resolve()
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
            cls.bin = cls.root / "bin"
            cls.bin.mkdir()
            cls.home = cls.root / "person"
            cls.home.mkdir()
            agy_in(cls.bin)
            entry = dict(agents.KNOWN["gemini"])
            entry["env"] = {}
            cls.table = {"gemini": entry}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append, agent="gemini",
                                    environ={"HOME": str(cls.home), "PATH": str(cls.bin)},
                                    uploads=[cls.board.data / "uploads", cls.board.data / "uploads-old"])
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                         cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.this_mac()["operator"]["connected"], 30), "the operator did not connect"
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

    @classmethod
    def this_mac(cls):
        status, said = cls.board.call("GET", "/machines")
        return next(m for m in said["machines"] if m["id"] == "this") if status == 200 else {"operator": {}}

    def setUp(self):
        self.n = getattr(Turn, "count", 0) + 1
        Turn.count = self.n
        self.prompts = self.root / ("prompts-%d.log" % self.n)
        self.log = self.root / ("fake-%d.log" % self.n)
        self.settings = self.root / ("settings-%d.log" % self.n)
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log),
                     FAKE_ACP_SETTINGS=str(self.settings))
        places = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin",))
        places.start()
        self.addCleanup(places.stop)

    def use_env(self, **env):
        """The stand-in's switches, in the entry's env, which reaches `agy acp` only: a version read never
        sees it."""
        self.table["gemini"]["env"] = dict(env)

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, said = self.board.call("POST", "/trust", str(folder), page=True)
        self.assertEqual(status, 200, said)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        self.addCleanup(self.stop_quietly, made["id"])
        return made["id"]

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def reply_of(self, card, seconds=40, other_than=None):
        return until(lambda: (lambda r: r if r and r != other_than else None)(self.board.card(card).get("reply")),
                     seconds)

    def lines(self, path):
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def logged(self, key):
        return [entry[key] for entry in self.lines(self.log) if key in entry]

    def entry(self, lane):
        try:
            found = json.loads((self.folder / "agents.json").read_text())["agents"]
        except (OSError, ValueError):
            return None
        return next((e for e in found if e["lane"] == lane), None)

    def test_a_card_gets_the_echo_back_and_the_session_is_put_in_auto_mode_and_xhigh_by_its_options(self):
        lane = self.lane("echo")
        card = self.say(lane, "Hello", "hello there")
        self.assertEqual(self.reply_of(card, 40), "ECHO: hello there", self.notes[-6:])
        self.assertEqual(self.entry(lane)["agent"], "gemini")
        changes = [(e["set"][0], e["set"][1], e["by"]) for e in self.lines(self.settings)]
        self.assertIn(("mode", "auto", "option"), changes)
        self.assertIn(("thought_level", "xhigh", "option"), changes)
        self.assertEqual(self.lines(self.prompts)[-1]["mode"], "auto")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 15))
        self.assertFalse((self.folder / "agents" / "gemini").exists())

    def test_a_message_naming_an_uploaded_file_reaches_agy_as_a_line_with_the_files_place(self):
        """The file is put in the lane's attachments folder before the message goes, and the session was
        opened with the handoffs and attachments folders (the stand-in offers added folders when asked to)."""
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log), FAKE_AGY_DIRECTORIES="1")
        lane = self.lane("attached")
        uploads = self.board.data / "uploads"
        uploads.mkdir(exist_ok=True)
        (uploads / "m1-shot.png").write_bytes(b"\x89PNG" + b"x" * 1996)
        card = self.say(lane, "Look", "see this\n/uploads/m1-shot.png")
        place = os.path.realpath(self.folder / "attachments" / lane / "m1-shot.png")
        self.assertEqual(self.reply_of(card, 40), "ECHO: Attached file: `%s` (picture, 2 KB)" % place, self.notes[-6:])
        self.assertEqual(Path(place).read_bytes(), b"\x89PNG" + b"x" * 1996)
        given = [f for d in self.logged("directories") for f in d["folders"]]
        self.assertEqual(given, [os.path.realpath(self.folder / "handoffs" / lane),
                                 os.path.realpath(self.folder / "attachments" / lane)])
        self.assertNotIn("/uploads/m1-shot.png", self.lines(self.prompts)[-1]["prompt"])

    def test_an_agy_without_auto_starts_in_default_and_the_first_reply_says_so(self):
        """Auto is not offered on business or enterprise Google accounts (Google's modes page): the
        session is put in agy's Default by its mode option, and the first reply carries the one line."""
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log),
                     FAKE_ACP_SETTINGS=str(self.settings), FAKE_AGY_NO_AUTO="1")
        lane = self.lane("no-auto")
        card = self.say(lane, "Hello", "hello there")
        self.assertEqual(self.reply_of(card, 40), "ECHO: hello there\n\n" + cards.MANUAL_LINE, self.notes[-6:])
        changes = [(e["set"][0], e["set"][1], e["by"]) for e in self.lines(self.settings)]
        self.assertIn(("mode", "default", "option"), changes)
        self.assertNotIn(("mode", "auto", "option"), changes)
        self.assertEqual(self.lines(self.prompts)[-1]["mode"], "default")
        self.assertTrue(any("not auto, so it is put in default mode (lane %s)" % lane in n for n in self.notes),
                        self.notes[-6:])
        self.assertEqual(self.entry(lane)["mode"], "default")

    def test_a_permission_request_with_allow_and_deny_is_answered(self):
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log), FAKE_AGY_ASK="1")
        lane = self.lane("ask")
        card = self.say(lane, "Install", "run something please")

        def waiting():
            found = self.board.card(card).get("replySteps") or {}
            return next((s["id"] for s in found.get("steps", []) if s["state"] == "waiting" and not s.get("answer")), None)

        self.assertTrue(until(waiting, 40), (self.board.card(card).get("replySteps"), self.notes[-6:]))
        self.board.press(card, "allow", waiting())
        self.assertTrue(until(lambda: "ECHO: run something please" in (self.board.card(card).get("reply") or ""), 30),
                        (self.board.card(card).get("reply"), self.notes[-6:]))
        self.assertEqual(self.logged("permission"), [{"outcome": "selected", "optionId": "allow"}])
        self.assertTrue(self.board.card(card)["reply"].startswith("Allowed. "))

    def test_a_signed_out_agy_gives_the_card_one_answer(self):
        """The finding the scope asks for: session/new says Authentication required. The card gets one
        answer, in the operator's words for a start that failed, and the operator does not start agy
        again on its own while nothing newer is said on the card (it prints what it saw, for the report)."""
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log), FAKE_AGY_SIGNED_OUT="1")
        lane = self.lane("signed-out")
        card = self.say(lane, "Hello", "hello there")
        first = self.reply_of(card, 40)
        self.assertTrue(first, self.notes[-6:])

        def tries():
            return len([n for n in self.notes if "did not start an agent (lane %s)" % lane in n])

        self.assertEqual(tries(), 1)
        time.sleep(12)          # past the board's next answers
        self.assertEqual(tries(), 1, "the operator started agy again by itself")
        self.assertEqual(self.board.card(card)["reply"], first)
        self.assertIsNone(self.entry(lane))
        self.assertFalse(self.board.card(card).get("agent"))
        # the sign-in problem, in the drafted words and no others (cards.SIGNED_OUT)
        self.assertEqual(first, cards.SIGNED_OUT % NAME)
        self.assertNotIn("did not start", first)
        print("\nSIGNED-OUT reply: %r" % first)
        print("SIGNED-OUT starts tried by itself after the answer: %d" % (tries() - 1))

    def test_a_refusal_for_want_of_a_sign_in_is_of_kind_sign_in_and_any_other_start_failure_is_stopped(self):
        """lanes.Orchestrator._start_refusal: agy's "Authentication required" (-32000) is kind "sign-in" in the
        drafted words, with no retry; an error with another code or other words is a program that did not start."""
        orchestrator = object.__new__(lanes.Orchestrator)
        orchestrator.agent = "gemini"
        table = {"gemini": agents.KNOWN["gemini"]}
        signed_out = acp.AcpError("the agent refused: Authentication required", code=-32000,
                                  said="Authentication required")
        refusal = orchestrator._start_refusal(table, signed_out)
        self.assertEqual((refusal.kind, str(refusal)), ("sign-in", cards.SIGNED_OUT % NAME))
        for other in (acp.AcpError("the agent refused: Internal error", code=-32603, said="Internal error"),
                      acp.AcpError("the agent refused: Something else", code=-32000, said="Something else")):
            refusal = orchestrator._start_refusal(table, other)
            self.assertEqual(refusal.kind, "stopped")
            self.assertTrue(str(refusal).startswith(cards.START_STOPPED % (NAME, "")))
        # Claude Code's and Codex's adapters answer with the same -32000 "Authentication required" (a gateway or
        # organisation sign-in, a login gone since the read): theirs stays a program that did not start, as before
        for agent in ("claude", "codex"):
            orchestrator.agent = agent
            table = {agent: agents.KNOWN[agent]}
            refusal = orchestrator._start_refusal(table, signed_out)
            self.assertEqual((refusal.kind, str(refusal)),
                             ("stopped", cards.START_STOPPED % (agents.KNOWN[agent]["label"],
                                                                "the agent refused: Authentication required")))
            self.assertFalse(lanes.Orchestrator._signed_out(agents.KNOWN[agent], signed_out))

    # -- a conversation: the second message, the settings, a pick-up, the usage
    def test_more_words_on_a_card_while_agy_works_are_answered_after_the_first_turn_and_never_steer_it(self):
        """The person writes more on a card while agy is still working on it: both are answered, in order, and agy
        is sent nothing while its turn runs (it would take that as a steer). The operator itself waits for the
        turn's end before it sends the new words (the log says the reply was held back); the client's hold
        (test_gemini_conversation.py) is what keeps any other path from steering agy."""
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log), FAKE_AGY_SLOW="4")
        lane = self.lane("held")
        card = self.say(lane, "First", "first words")
        self.assertTrue(until(lambda: len(self.lines(self.prompts)) >= 1, 40), self.notes[-6:])
        self.board.say(card, "second words")
        self.assertTrue(until(lambda: "ECHO: second words" in (self.board.card(card).get("reply") or ""), 60),
                        (self.board.card(card).get("reply"), self.notes[-6:]))
        self.assertEqual(self.logged("steered"), [], "agy took a prompt while its turn ran")
        sent = [p["prompt"].splitlines()[-1] for p in self.lines(self.prompts)]
        self.assertEqual(sent, ["first words", "second words"])

    def test_max_effort_is_set_as_xhigh_because_agy_has_no_max(self):
        entry = self.table["gemini"]
        entry["effort"] = "max"
        self.addCleanup(entry.__setitem__, "effort", "xhigh")
        lane = self.lane("max")
        card = self.say(lane, "Hello", "hello there")
        self.assertEqual(self.reply_of(card, 40), "ECHO: hello there", self.notes[-6:])
        changes = [(e["set"][0], e["set"][1]) for e in self.lines(self.settings)]
        self.assertIn(("thought_level", "xhigh"), changes)
        self.assertNotIn(("thought_level", "max"), changes)
        self.assertEqual(self.lines(self.prompts)[-1]["thinking"], "xhigh")
        self.assertTrue([n for n in self.notes if "offers no max effort, so it is set to xhigh (lane %s)" % lane in n])

    def test_the_settings_are_made_again_after_a_pick_up_since_agy_comes_back_at_its_defaults(self):
        sessions = self.root / ("sessions-%d.json" % self.n)
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log),
                     FAKE_ACP_SETTINGS=str(self.settings), FAKE_AGY_SESSIONS=str(sessions))
        lane = self.lane("pickup")
        card = self.say(lane, "Hello", "hello there")
        self.assertEqual(self.reply_of(card, 40), "ECHO: hello there", self.notes[-6:])
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 15))
        first = [(e["set"][0], e["set"][1]) for e in self.lines(self.settings)]
        self.assertIn(("mode", "auto"), first)
        self.assertIn(("thought_level", "xhigh"), first)
        self.lanes.stop(lane)           # the program ends, the conversation stays in agy
        again = self.say(lane, "Again", "again words")
        self.assertEqual(self.reply_of(again, 60), "ECHO: again words", self.notes[-6:])
        picked = self.logged("picked_up")
        self.assertEqual(len(picked), 1, (picked, self.notes[-6:]))
        self.assertIn(picked[0]["how"], ("load", "resume"))
        changes = [(e["set"][0], e["set"][1], e["by"]) for e in self.lines(self.settings)]
        self.assertEqual(changes.count(("mode", "auto", "option")), 2, changes)
        self.assertEqual(changes.count(("thought_level", "xhigh", "option")), 2, changes)
        self.assertEqual(self.lines(self.prompts)[-1]["thinking"], "xhigh")
        self.assertEqual(self.lines(self.prompts)[-1]["mode"], "auto")

    def test_a_usage_report_over_the_threshold_makes_the_conversation_due_for_a_handoff(self):
        self.use_env(FAKE_ACP_PROMPTS=str(self.prompts), FAKE_ACP_LOG=str(self.log), FAKE_AGY_USED="900000")
        for patch in (mock.patch.object(lanes, "HANDOFF_GOES_AHEAD", False),
                      mock.patch.object(self.lanes, "handoff_percent", agent_names.HANDOFF_DEFAULT, create=True)):
            patch.start()
            self.addCleanup(patch.stop)
        lane = self.lane("due")
        card = self.say(lane, "Hello", "hello there")
        self.assertEqual(self.reply_of(card, 40), "ECHO: hello there", self.notes[-6:])
        self.assertTrue(until(lambda: ((self.entry(lane) or {}).get("handoff") or {}).get("stage") == "due", 15),
                        (self.entry(lane), self.notes[-6:]))
        self.assertEqual(self.entry(lane)["usage"], {"used": 900000, "size": 1048576})


if __name__ == "__main__":
    unittest.main()
