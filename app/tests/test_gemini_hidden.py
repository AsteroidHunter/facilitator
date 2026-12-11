"""Gemini is built but out of sight: nothing a person can see or an operator can try names it until
it is turned on. The switch is two lines (agents.CHOICE, and OFFER_GEMINI in install.sh), which this
file keeps in step: it fails when they disagree, or when anything below shows Gemini while they are off.

  together   "gemini" is not in agents.CHOICE and install.sh says OFFER_GEMINI=0, and the agent names
             (harness, model, default) hold no Gemini; the two disagreeing fails
  row        the Settings row for Gemini is in the Mac and phone pages with `hidden`, and the sheet
             makes hidden win over the row's display
  words      the docs, the runbook, the skill and the onboarding page and its source say nothing of
             Gemini, Antigravity or agy; the pages hold the drafted name once each, in the hidden row
  listed     the sign-in --states answer lists no Gemini, with agy there or not
  asked      setup's question is asked only when OFFER_GEMINI is 1, and its answer goes to
             _agents only then

    python3 -B -m unittest tests/test_gemini_hidden.py -v
"""

import contextlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
ROOT = APP.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))

import agent_names  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402

WORDS = re.compile(r"gemini|antigravity|\bagy\b", re.I)


def offered():
    """OFFER_GEMINI as install.sh sets it."""
    found = re.findall(r"^OFFER_GEMINI=(\d)\s*(?:#.*)?$", (ROOT / "install.sh").read_text(), re.M)
    assert len(found) == 1, "install.sh must set OFFER_GEMINI once"
    return int(found[0])


class Hidden(unittest.TestCase):
    def test_the_two_switches_are_off_together_and_the_agent_names_hold_no_gemini(self):
        self.assertEqual(offered(), 1 if "gemini" in agents.CHOICE else 0,
                         "agents.CHOICE and OFFER_GEMINI in install.sh must be turned on together")
        self.assertNotIn("gemini", agents.CHOICE)
        self.assertEqual(offered(), 0)
        self.assertEqual(agents.REQUIRED, ("claude", "codex"))
        self.assertNotIn("gemini", [v for v, _ in agent_names.HARNESSES])
        # no harness, model or default of Gemini, whatever the list is asked for
        said = json.dumps(agent_names.choices(["claude", "codex", "gemini"]))
        self.assertNotRegex(said, WORDS)
        self.assertNotRegex((APP / "agent_names.py").read_text(), WORDS)
        self.assertEqual(agent_names.choices(["claude", "codex", "gemini"]), agent_names.choices(["claude", "codex"]))

    def test_the_gemini_row_is_hidden_in_both_pages_and_the_sheet_makes_hidden_win(self):
        for page in ("index.html", "m.html"):
            text = (APP / page).read_text()
            self.assertEqual(len(re.findall(r'id="setagent-gemini"', text)), 1, page)
            self.assertRegex(text, r'<div class="setrow agentrow" id="setagent-gemini" data-agent="gemini" data-optional hidden>',
                             page)
        css = (APP / "card-tokens.css").read_text()
        self.assertIn(".sp-pane .setrow.agentrow[hidden]{display:none}", css)
        self.assertLess(css.index(".sp-pane .setrow.agentrow{display:block}"),
                        css.index(".sp-pane .setrow.agentrow[hidden]{display:none}"))

    def test_the_pages_name_gemini_only_inside_the_hidden_row_and_there_only_by_the_drafted_name(self):
        for page in ("index.html", "m.html"):
            text = (APP / page).read_text()
            row = text.index('<div class="setrow agentrow" id="setagent-gemini"')
            end = text.index('<div class="setrow setpickrow">', row)
            self.assertIsNone(WORDS.search(text[:row] + text[end:]), page)
            self.assertEqual(len(re.findall(r">%s</span>" % re.escape(agents.GEMINI_NAME), text[row:end])), 1, page)

    def test_no_doc_runbook_skill_or_onboarding_says_gemini_antigravity_or_agy(self):
        files = sorted((ROOT / "docs").glob("*.md")) + [APP / "RUNBOOK.md", ROOT / ".agents" / "skills" / "facilitator" / "SKILL.md",
                                                       APP / "onboarding.html"]
        files += sorted((APP / "ts" / "pages" / "onboarding").glob("*.ts"))
        files += sorted((ROOT / ".agents" / "skills" / "facilitator" / "scripts").glob("onboard*"))
        self.assertGreater(len(files), 10)
        for path in files:
            self.assertTrue(path.is_file(), path)
            self.assertIsNone(WORDS.search(path.read_text(errors="replace")), str(path.relative_to(ROOT)))

    def test_uninstall_never_names_agy_or_gemini_folders(self):
        # `facilitator uninstall` takes away what install made: never ~/.local/bin/agy or ~/.gemini
        for source in (APP / "facilitator", APP / "shell_integration.py"):
            self.assertIsNone(re.search(r"\.gemini|\bagy\b|antigravity", source.read_text(), re.I), source.name)

    def test_setups_question_is_asked_only_when_offered_and_passed_on_only_then(self):
        text = (ROOT / "install.sh").read_text()
        self.assertIn('if [ "$OFFER_GEMINI" -eq 1 ]; then', text)
        self.assertEqual(len(re.findall(r"--gemini", text)), 1)
        self.assertIn('${GEMINI_ASKED:+--gemini "$USE_GEMINI"}', text)
        self.assertIn("USE_GEMINI=n", text)
        # the question is inside the OFFER_GEMINI branch
        start = text.index('if [ "$OFFER_GEMINI" -eq 1 ]; then')
        branch = text[start:text.index("\nfi\n", start)]
        self.assertIn("Do you have a Google AI plan? (y / n) ", branch)
        self.assertIn("GEMINI_ASKED=1", branch)
        self.assertEqual(len(re.findall(r"Google AI plan", text)), 1)


class Listed(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gemini-hidden-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)
        (self.root / "home").mkdir()
        (self.root / "bin").mkdir()
        (self.root / "operator").mkdir()
        # nothing of the person's own is found or run: PATH is the scratch bin, HOME a scratch folder
        env = mock.patch.dict(os.environ, {"HOME": str(self.root / "home"), "PATH": str(self.root / "bin")})
        env.start()
        self.addCleanup(env.stop)
        places = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin",))
        places.start()
        self.addCleanup(places.stop)

    def states(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = agent_operator.sign_in_command(["--folder", str(self.root / "operator"), "--states"])
        self.assertEqual(code, 0, out.getvalue())
        return json.loads(out.getvalue())["agents"]

    def test_the_states_list_no_gemini_with_agy_there_or_not_and_whatever_the_record_says(self):
        self.assertEqual([a["name"] for a in self.states()], ["claude", "codex"])
        agy = self.root / "bin" / "agy"
        agy.write_text("#!/bin/sh\necho agy 1.5.20\n")
        agy.chmod(0o755)
        self.assertEqual([a["name"] for a in self.states()], ["claude", "codex"])
        (self.root / "operator" / "agents").mkdir()
        (self.root / "operator" / "agents" / "chosen.json").write_text('{"claude": true, "codex": true, "gemini": true}')
        self.assertEqual([a["name"] for a in self.states()], ["claude", "codex"])
        self.assertEqual(agents.wanted_names(agents.KNOWN, self.root / "operator"), ["claude", "codex"])

    def test_a_record_written_now_has_two_keys_whatever_the_answers_hold(self):
        agents.write_chosen(self.root / "operator", {"claude": True, "codex": True, "gemini": True})
        self.assertEqual(json.loads((self.root / "operator" / "agents" / "chosen.json").read_text()),
                         {"claude": True, "codex": True})

    def test_the_operators_own_start_never_reaches_gemini_while_it_is_off(self):
        # the default pick, the Harness pick and a board with no record all go through lists without Gemini
        self.assertEqual(agents.unanswered(agents.KNOWN), ["claude", "codex"])
        self.assertEqual(agents.wanted_names(agents.KNOWN, self.root / "operator"), ["claude", "codex"])
        self.assertEqual(agents.wanted_names(agents.KNOWN, None), ["claude", "codex"])


class Trial(unittest.TestCase):
    """The one switch that reaches Gemini while it is off for everyone: a project id listed in
    agents/gemini-trial.json of the operator folder. Nothing writes the file."""

    class Reached(Exception):
        pass

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gemini-trial-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)

    def listing(self, text):
        (self.root / "agents").mkdir(exist_ok=True)
        (self.root / "agents" / "gemini-trial.json").write_text(text)

    def started_as(self, lane, agent=None):
        """The agent the start asks its copies for (the first thing Lanes._start does with it)."""
        seen = []
        holder = mock.Mock()
        holder.folder = self.root

        def await_copies(named):
            seen.append(named)
            raise self.Reached()
        holder._await_copies = await_copies
        with self.assertRaises(self.Reached):
            lanes.Lanes._start(holder, lane, agent, "", str(self.root), None)
        return seen[0]

    def test_a_listed_project_starts_on_gemini_and_no_other_does(self):
        self.listing('["abc", "def"]')
        self.assertEqual(agents.gemini_trial(self.root), ["abc", "def"])
        self.assertEqual(self.started_as("abc"), "gemini")
        self.assertEqual(self.started_as("def"), "gemini")
        self.assertIsNone(self.started_as("other"))

    def test_a_named_agent_is_kept_even_for_a_listed_project(self):
        self.listing('["abc"]')
        self.assertEqual(self.started_as("abc", "claude"), "claude")

    def test_with_no_file_or_an_odd_one_nothing_changes(self):
        self.assertEqual(agents.gemini_trial(self.root), [])
        self.assertEqual(agents.gemini_trial(None), [])
        self.assertIsNone(self.started_as("abc"))
        for odd in ("", "not json", "{}", '"abc"', "null", "7", '{"abc": true}'):
            self.listing(odd)
            self.assertEqual(agents.gemini_trial(self.root), [], odd)
            self.assertIsNone(self.started_as("abc"), odd)
        self.listing('["abc", 7, null, "", ["x"]]')
        self.assertEqual(agents.gemini_trial(self.root), ["abc"])

    def test_it_changes_nothing_else_while_gemini_is_off(self):
        self.listing('["abc"]')
        self.assertNotIn("gemini", agents.CHOICE)
        self.assertEqual(agents.wanted_names(agents.KNOWN, self.root), ["claude", "codex"])


if __name__ == "__main__":
    unittest.main()
