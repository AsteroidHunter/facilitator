"""Every agent is told which model its merge workers and its workers' helpers run on (the harness's cheaper
model), by the operator's table and the first message, and the runbook's Delegation section says once how reviews,
merges and worker models go. No program is started: the operator's table, its texts and functions, the Orchestrator
with a stand-in owner, and the files the texts are in.

  table      claude and codex name an agent_names.MODELS id the pinned version offers, and the classes it is cheaper
             than; the cheaper model's own class is not among them; gemini names neither
  for        Opus and Fable get Sonnet 5.5, Astra gets GPT-6.1 Sol; Sonnet, Haiku, Sol, Terra, Luna, an unknown word
             and the gemini entry get none
  line       the first message's line names the model and what to pass for it; with the program's subagent variable set
             it says so and names the agent's own model; Codex's says to name none; a conversation on the cheaper model
             or a lighter one, and gemini, get the line that says none is named; no line names Gemini
  intro      the line sits after the runbook's bullet and before the code name's lines, and intro_text with four
             arguments is the first message as it was
  example    a worker's name in the code name's rule is shown with the cheaper model, else the conversation's own
  launch     Claude Code's program is started with CLAUDE_CODE_SUBAGENT_MODEL=sonnet when it starts on Opus or Fable,
             on nothing else; Codex's gets nothing; the operator's own environment never passes one on
  told       a conversation told only its name and day is told the line once, a rename carries the line, a compaction
             brings it back with the names
  runbook    Delegation holds the rule, in one place, with no model named; the old lines are gone
  docs       settings.md names the cheaper model of each harness as the operator's table and the model list name them

    python3 -B -m unittest tests/test_cheaper_model.py -v
"""

import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
ROOT = APP.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))

import acp  # noqa: E402
import agent_names  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402
from test_gemini_hidden import WORDS  # noqa: E402

DAY = "irn-06"
NAME = "claude-opus-5-5-xhigh-irn-06-1"
TEXTS = (lanes.CHEAPER, lanes.CHEAPER_UNNAMED, lanes.CHEAPER_UNNAMED_SET, lanes.CHEAPER_NONE,
         lanes.CHEAPER_NONE_SET, lanes.TOLD_CHEAPER)


def line(agent, word, full_model, variable=None):
    """The line a conversation of the agent's table entry, on the class word, is told."""
    return lanes.cheaper_line(agents.KNOWN[agent], word, lanes.own_call(full_model, word), variable)


class Table(unittest.TestCase):
    def test_claude_and_codex_name_a_model_the_pinned_version_offers_and_the_classes_it_is_cheaper_than(self):
        classes = [word for word, _ in agent_names.CLASSES]
        for agent in ("claude", "codex"):
            entry = agents.KNOWN[agent]
            row = next((m for m in agent_names.MODELS if m[0] == entry["cheaper_model"]), None)
            self.assertIsNotNone(row, agent)
            self.assertEqual(row[1], agent)
            self.assertTrue(agent_names.offered(row), agent)
            self.assertTrue(entry["cheaper_than"], agent)
            for word in entry["cheaper_than"]:
                self.assertIn(word, classes)
            self.assertNotIn(agent_names.class_of(entry["cheaper_model"]), entry["cheaper_than"])
        self.assertEqual((agents.KNOWN["claude"]["cheaper_model"], agents.KNOWN["codex"]["cheaper_model"]),
                         ("claude-sonnet-5-5", "gpt-6.1-sol"))
        self.assertEqual((agents.KNOWN["claude"]["cheaper_than"], agents.KNOWN["codex"]["cheaper_than"]),
                         (("fable", "opus"), ("astra",)))

    def test_only_claude_code_names_the_variable_a_subagent_that_names_no_model_reads(self):
        self.assertEqual(agents.KNOWN["claude"]["subagent_env"], "CLAUDE_CODE_SUBAGENT_MODEL")
        self.assertNotIn("subagent_env", agents.KNOWN["codex"])
        for key in ("cheaper_model", "cheaper_than", "subagent_env"):
            self.assertNotIn(key, agents.KNOWN["gemini"])

    def test_the_entry_docstring_says_each_new_key(self):
        for key in ("cheaper_model", "cheaper_than", "subagent_env"):
            self.assertRegex(agents.__doc__, r"\n  %s " % key)


class For(unittest.TestCase):
    def test_opus_and_fable_get_sonnet_and_astra_gets_sol(self):
        for word in ("opus", "fable"):
            self.assertEqual(lanes.cheaper_for(agents.KNOWN["claude"], word)[:4],
                             ("claude-sonnet-5-5", "claude", "Sonnet 5.5", "sonnet"), word)
        self.assertEqual(lanes.cheaper_for(agents.KNOWN["codex"], "astra")[:4],
                         ("gpt-6.1-sol", "codex", "GPT-6.1 Sol", None))

    def test_the_cheaper_model_and_lighter_ones_get_none(self):
        for word in ("sonnet", "haiku", "agent", "", None):
            self.assertIsNone(lanes.cheaper_for(agents.KNOWN["claude"], word), word)
        for word in ("sol", "terra", "luna", "opus", "agent", None):
            self.assertIsNone(lanes.cheaper_for(agents.KNOWN["codex"], word), word)

    def test_an_entry_with_none_gets_none(self):
        self.assertIsNone(lanes.cheaper_for(agents.KNOWN["gemini"], "opus"))
        self.assertIsNone(lanes.cheaper_for({}, "opus"))
        self.assertIsNone(lanes.cheaper_for(None, "opus"))
        self.assertIsNone(lanes.cheaper_for({"cheaper_model": "claude-sonnet-5-5"}, "opus"))

    def test_a_model_the_pinned_version_does_not_offer_is_not_named(self):
        entry = dict(agents.KNOWN["claude"], cheaper_model="no-such-model")
        self.assertIsNone(lanes.cheaper_for(entry, "opus"))
        with mock.patch.object(lanes.agent_names, "offered", return_value=False):
            self.assertIsNone(lanes.cheaper_for(agents.KNOWN["claude"], "opus"))


class Line(unittest.TestCase):
    def test_a_claude_opus_conversation_is_told_sonnet_and_its_own_model(self):
        # started on Opus, so the program's subagent variable is set to sonnet
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        self.assertIn("Sonnet 5.5", said)
        self.assertIn('the model "sonnet"', said)
        self.assertIn('pass "opus", your own model, for builds, research and reviews', said)
        self.assertIn("The runbook's Delegation section says which workers run on it.", said)
        self.assertNotIn("name none", said)
        # the same for Fable
        self.assertIn('pass "fable", your own model', line("claude", "fable", "claude-fable-5-2", "sonnet"))

    def test_the_line_of_a_conversation_whose_program_was_not_started_with_the_variable_says_to_name_none(self):
        said = line("claude", "opus", "claude-opus-5-5", None)
        self.assertIn('the model "sonnet"', said)
        self.assertIn("name none for builds, research and reviews", said)
        self.assertNotIn("your own model, for builds", said)

    def test_a_codex_astra_conversation_is_told_sol_and_to_name_no_model_otherwise(self):
        said = line("codex", "astra", "gpt-6-astra")
        self.assertIn("GPT-6.1 Sol", said)
        self.assertIn('the model "gpt-6.1-sol"', said)
        self.assertIn("name none for builds, research and reviews", said)

    def test_a_conversation_on_the_cheaper_model_or_a_lighter_one_and_gemini_are_told_none_is_named(self):
        for agent, word, model in (("claude", "sonnet", "claude-sonnet-5-5"), ("claude", "haiku", "claude-haiku-5-5"),
                                   ("codex", "luna", "gpt-6-luna"), ("codex", "sol", "gpt-6.1-sol"),
                                   ("codex", "terra", "gpt-6.1-terra"), ("gemini", "gemini", "gemini-4-hydrogen")):
            self.assertEqual(line(agent, word, model), lanes.CHEAPER_NONE, (agent, word))

    def test_a_conversation_switched_to_a_lighter_model_after_a_start_that_set_the_variable_is_told_to_pass_its_own(self):
        said = line("claude", "sonnet", "claude-sonnet-5-5", "sonnet")
        self.assertTrue(said.startswith(lanes.CHEAPER_NONE), said)
        self.assertIn('Pass "sonnet" when you start one: a subagent that names no model starts on Sonnet 5.5.', said)
        said = line("claude", "haiku", "claude-haiku-5-5", "sonnet")
        self.assertIn('Pass "haiku" when you start one', said)

    def test_the_words_to_pass_for_a_model_are_its_short_id_else_its_id(self):
        self.assertEqual(lanes.own_call("claude-opus-5-5", "opus"), "opus")
        self.assertEqual(lanes.own_call("claude-fable-5-2", "fable"), "fable")
        self.assertEqual(lanes.own_call("gpt-6.1-sol", "sol"), "gpt-6.1-sol")
        self.assertEqual(lanes.own_call("some-new-model", "opus"), "opus")
        self.assertEqual(lanes.own_call(None, None), "your own model")

    def test_no_text_of_the_line_names_gemini(self):
        for text in TEXTS:
            self.assertNotRegex(text, WORDS)
        for agent, word, model in (("claude", "opus", "claude-opus-5-5"), ("codex", "astra", "gpt-6-astra"),
                                   ("gemini", "gemini", "gemini-4-hydrogen")):
            self.assertNotRegex(line(agent, word, model, "sonnet" if agent == "claude" else None), WORDS)


class Intro(unittest.TestCase):
    def test_the_line_comes_after_the_runbooks_bullet_and_before_the_code_names_lines(self):
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        text = lanes.intro_text("demo", "demo", NAME, DAY, said)
        runbook = text.index("The rules for a reply, and the two calls that post one yourself")
        self.assertLess(runbook, text.index(said))
        self.assertLess(text.index(said), text.index("- Your code name is "))
        self.assertTrue(text.index("\n" + said + "\n") > 0)
        self.assertTrue(text.endswith("The first card for you follows. Answer it by these rules."))

    def test_four_arguments_give_the_first_message_as_it_was(self):
        text = lanes.intro_text("demo", "demo", NAME, DAY)
        self.assertNotIn("cheaper", text)
        self.assertIn("key file.\n- Your code name is " + NAME + ": ", text)
        self.assertEqual(text, lanes.intro_text("demo", "demo", NAME, DAY, None, lanes.EXAMPLE_WORKER))

    def test_a_worker_is_shown_by_the_example_it_is_given(self):
        text = lanes.intro_text("demo", "demo", NAME, DAY, None, ("gpt-6.1-sol", "xhigh"))
        self.assertIn(NAME + "/gpt-6-1-sol-xhigh-" + DAY + "-1", text)
        self.assertNotIn("claude-sonnet-5-5", text)
        self.assertIn(NAME + "/claude-sonnet-5-5-xhigh-" + DAY + "-1", lanes.intro_text("demo", "demo", NAME, DAY))


class Example(unittest.TestCase):
    def worker(self, agent, word, full_model):
        return agent_names.joined(*lanes.example_worker(agents.KNOWN[agent], word, full_model), DAY, 1)

    def test_a_claude_opus_conversation_shows_a_worker_on_sonnet(self):
        self.assertEqual(self.worker("claude", "opus", "claude-opus-5-5"), "claude-sonnet-5-5-xhigh-" + DAY + "-1")

    def test_a_codex_conversation_shows_a_worker_on_its_own_models_not_a_claude_model(self):
        self.assertEqual(self.worker("codex", "astra", "gpt-6-astra"), "gpt-6-1-sol-xhigh-" + DAY + "-1")
        self.assertEqual(self.worker("codex", "luna", "gpt-6-luna"), "gpt-6-luna-xhigh-" + DAY + "-1")

    def test_a_conversation_with_no_model_known_shows_the_one_it_always_did(self):
        self.assertEqual(lanes.example_worker(agents.KNOWN["claude"], None, None), lanes.EXAMPLE_WORKER)
        self.assertEqual(lanes.example_worker(agents.KNOWN["claude"], "haiku", ""), lanes.EXAMPLE_WORKER)
        self.assertEqual(self.worker("claude", "haiku", "claude-haiku-5-5"), "claude-haiku-5-5-xhigh-" + DAY + "-1")

    def test_name_words_take_the_example(self):
        words = lanes.name_words(NAME, DAY, ("gpt-6.1-sol", "xhigh"))
        self.assertEqual(words["worker"], NAME + "/gpt-6-1-sol-xhigh-" + DAY + "-1")
        self.assertEqual(lanes.name_words(NAME, DAY), lanes.name_words(NAME, DAY, lanes.EXAMPLE_WORKER))


def orchestrator(agent, word, full_model, name=NAME, record=None, subagent_model=None):
    """An Orchestrator of the agent's table entry on a stand-in owner, as _lead and _launch need one."""
    owner = SimpleNamespace(environ={}, folder=tempfile.gettempdir(), coauthor=False, note=lambda text: None,
                            base="http://127.0.0.1:9", key_file=None, seal_file=None,
                            record=SimpleNamespace(get=lambda lane: record))
    mine = lanes.Orchestrator(owner, "lane", agent, name, "Model", tempfile.gettempdir(), "demo")
    mine.table = {agent: agents.KNOWN[agent]}
    mine.word, mine.full_model, mine.subagent_model = word, full_model, subagent_model
    return mine


class Launch(unittest.TestCase):
    def launch(self, agent, start):
        mine = orchestrator(agent, None, None)
        with mock.patch.object(agents, "launch_from", return_value=(["node", "program"], {"KEPT": "1"}, None)):
            argv, env = mine._launch({agent: agents.KNOWN[agent]}, start)
        return mine, env

    def test_claude_code_started_on_opus_or_fable_is_started_with_subagents_on_sonnet(self):
        for start in ("opus", "fable", "claude-opus-5-5", "claude-fable-5-2"):
            mine, env = self.launch("claude", start)
            self.assertEqual(env["CLAUDE_CODE_SUBAGENT_MODEL"], "sonnet", start)
            self.assertEqual(env["ANTHROPIC_MODEL"], start)
            self.assertEqual(mine.subagent_model, "sonnet")
            self.assertEqual(mine._started_on, start, "the start model is only what start_env was set to")

    def test_claude_code_started_on_the_cheaper_model_or_a_lighter_one_gets_no_variable(self):
        for start in ("sonnet", "haiku", "claude-sonnet-5-5", "claude-haiku-5-5"):
            mine, env = self.launch("claude", start)
            self.assertNotIn("CLAUDE_CODE_SUBAGENT_MODEL", env, start)
            self.assertEqual(env["ANTHROPIC_MODEL"], start)
            self.assertIsNone(mine.subagent_model)

    def test_a_start_that_names_no_model_gets_no_variable(self):
        mine, env = self.launch("claude", None)
        self.assertNotIn("CLAUDE_CODE_SUBAGENT_MODEL", env)
        self.assertNotIn("ANTHROPIC_MODEL", env)
        self.assertIsNone(mine.subagent_model)

    def test_codex_is_started_with_nothing_set(self):
        mine, env = self.launch("codex", None)
        self.assertIsNone(mine.subagent_model)
        self.assertEqual(set(env), {"KEPT", lanes.MARK_ENV})
        self.assertFalse([name for name in env if name.startswith("CODEX_CONFIG")])

    def test_the_subagent_model_is_set_again_by_each_start(self):
        mine, _ = self.launch("claude", "opus")
        self.assertEqual(mine.subagent_model, "sonnet")
        with mock.patch.object(agents, "launch_from", return_value=(["node", "program"], {}, None)):
            mine._launch({"claude": agents.KNOWN["claude"]}, "claude-haiku-5-5")
        self.assertIsNone(mine.subagent_model)

    def test_a_value_in_the_operators_own_environment_never_reaches_the_program(self):
        operator = {"CLAUDE_CODE_SUBAGENT_MODEL": "opus", "PATH": "/usr/bin", "HOME": "/home/x"}
        _, env = self.launch("claude", "claude-haiku-5-5")
        self.assertNotIn("CLAUDE_CODE_SUBAGENT_MODEL", acp.clean_environment(env, operator))
        _, env = self.launch("claude", "opus")
        self.assertEqual(acp.clean_environment(env, operator)["CLAUDE_CODE_SUBAGENT_MODEL"], "sonnet")
        self.assertNotIn("CLAUDE_CODE_SUBAGENT_MODEL", acp.KEEP)


class Told(unittest.TestCase):
    def lead(self, mine, intro=None, now=None):
        with mock.patch.object(lanes, "now", lambda: now or 1796000000):
            return mine._lead(intro)

    def day(self):
        return agent_names.date_code(lanes.local_time(1796000000))

    def opus(self, record=None):
        return orchestrator("claude", "opus", "claude-opus-5-5", record=record, subagent_model="sonnet")

    def test_the_first_message_carries_the_line_and_the_record_keeps_it(self):
        mine = self.opus()
        text, told = self.lead(mine, (None, None))
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        self.assertEqual(told, {"name": NAME, "day": self.day(), "cheaper": said})
        self.assertEqual(text, lanes.intro_text("demo", "lane", NAME, self.day(), said,
                                                lanes.example_worker(agents.KNOWN["claude"], "opus",
                                                                     "claude-opus-5-5")))
        self.assertIn(said, text)
        self.assertIn(NAME + "/claude-sonnet-5-5-xhigh-", text)

    def test_the_first_message_of_a_codex_conversation_shows_a_codex_worker(self):
        mine = orchestrator("codex", "astra", "gpt-6-astra", name="gpt-6-astra-xhigh-irn-06-1")
        text, told = self.lead(mine, (None, None))
        self.assertIn("GPT-6.1 Sol", text)
        self.assertIn("gpt-6-astra-xhigh-irn-06-1/gpt-6-1-sol-xhigh-", text)
        self.assertNotIn("claude-sonnet-5-5", text)

    def test_a_conversation_told_only_its_name_and_day_is_told_the_line_once(self):
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        record = {"told": {"name": NAME, "day": self.day()}}
        text, told = self.lead(self.opus(record))
        self.assertEqual(text, lanes.TOLD_CHEAPER + said)
        self.assertEqual(told["cheaper"], said)
        # told what it was last told: nothing
        record["told"] = told
        self.assertEqual(self.lead(self.opus(record)), (None, None))

    def test_a_new_day_and_a_new_line_are_told_together_each_once(self):
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        record = {"told": {"name": NAME, "day": "irn-05"}}
        text, _ = self.lead(self.opus(record))
        words = lanes.name_words(NAME, self.day(), lanes.example_worker(agents.KNOWN["claude"], "opus",
                                                                        "claude-opus-5-5"))
        self.assertEqual(text, lanes.TOLD_DAY.format(**words) + "\n" + lanes.TOLD_CHEAPER + said)
        record["told"] = {"name": NAME, "day": "irn-05", "cheaper": said}
        text, _ = self.lead(self.opus(record))
        self.assertEqual(text, lanes.TOLD_DAY.format(**words))

    def test_a_switch_from_opus_to_sonnet_is_told_the_rename_and_that_none_is_named(self):
        was = line("claude", "opus", "claude-opus-5-5", None)
        sonnet = "claude-sonnet-5-5-xhigh-irn-06-1"
        record = {"told": {"name": NAME, "day": self.day(), "cheaper": was}}
        mine = orchestrator("claude", "sonnet", "claude-sonnet-5-5", name=sonnet, record=record)
        text, told = self.lead(mine)
        words = lanes.name_words(sonnet, self.day(), lanes.example_worker(agents.KNOWN["claude"], "sonnet",
                                                                          "claude-sonnet-5-5"))
        self.assertEqual(text, lanes.TOLD_RENAMED.format(**words, model="Model") + "\n" + lanes.CHEAPER_NONE)
        self.assertEqual(told["cheaper"], lanes.CHEAPER_NONE)
        self.assertNotIn(lanes.TOLD_CHEAPER, text)

    def test_a_rename_that_leaves_the_line_as_it_was_is_told_the_rename_alone(self):
        # an effort change renames a Codex conversation, and the line it is told does not change
        said = line("codex", "astra", "gpt-6-astra")
        record = {"told": {"name": "gpt-6-astra-high-irn-06-1", "day": self.day(), "cheaper": said}}
        mine = orchestrator("codex", "astra", "gpt-6-astra", name="gpt-6-astra-xhigh-irn-06-1", record=record)
        text, _ = self.lead(mine)
        self.assertTrue(text.startswith("Your code name is now gpt-6-astra-xhigh-irn-06-1"), text)
        self.assertNotIn("cheaper", text)

    def test_a_compaction_brings_the_line_back_with_the_names(self):
        said = line("claude", "opus", "claude-opus-5-5", "sonnet")
        words = lanes.name_words(NAME, self.day(), lanes.example_worker(agents.KNOWN["claude"], "opus",
                                                                        "claude-opus-5-5"))
        for record in (None, {"told": None}, {"told": {"name": NAME}}):
            text, told = self.lead(self.opus(record))
            self.assertEqual(text, lanes.TOLD_NAMES.format(**words) + "\n" + said, record)
            self.assertEqual(told["cheaper"], said)


def runbook():
    return (APP / "RUNBOOK.md").read_text()


def section(text, heading):
    """The text of the runbook's "## heading" section, up to the next "## " heading."""
    start = text.index("\n## %s\n" % heading) + 1
    found = re.search(r"\n## ", text[start + 3:])
    return text[start:start + 3 + found.start()] if found else text[start:]


class Runbook(unittest.TestCase):
    def test_delegation_says_who_reviews_who_merges_and_which_model_each_worker_runs_on(self):
        delegation = section(runbook(), "Delegation")
        for words in ("Each worker runs on the model its job needs", "your harness's cheaper model",
                      "start merge workers on it", "merge worker", "When none has been named to you",
                      "every worker runs on your own model and the review agent also merges",
                      "Before approving, the review agent looks beyond", "without merging",
                      "start a merge worker for the same card in the turn its report reaches you",
                      "Make `Nothing to post` that turn's last message",
                      "its result is the done note"):
            self.assertIn(words, delegation)

    def test_the_old_lines_on_reviews_and_merges_are_gone(self):
        text = runbook()
        for old in ("merges it when it passes or reports what is wrong", "Before merging, the review agent looks beyond",
                    "starting a worker, merging or asking", "hand both to a separate review agent"):
            self.assertNotIn(old, text)
        self.assertIn("such as replying, starting a worker or asking", text)

    def test_the_cheaper_model_is_said_in_delegation_alone(self):
        text = runbook()
        delegation = section(text, "Delegation")
        self.assertEqual(text.count("cheaper model"), delegation.count("cheaper model"))
        self.assertGreaterEqual(delegation.count("cheaper model"), 1)

    def test_delegation_names_no_model(self):
        delegation = section(runbook(), "Delegation")
        for word in ("Sonnet", "Opus", "Haiku", "Fable", "GPT", "gpt-", "Astra", "Sol "):
            self.assertNotIn(word, delegation)

    def test_the_runbook_names_no_gemini_word(self):
        self.assertNotRegex(runbook(), WORDS)

    def test_the_hand_back_and_tie_mechanics_the_merge_worker_relies_on_are_still_there(self):
        text = runbook()
        self.assertIn("/worker-card?project=YOURLANE&box=ID&agent=YOURNAME&worker=WORKERNAME", text)
        self.assertIn("Agents the operator starts", text)
        self.assertIn("Nothing to post", section(text, "Agents the operator starts"))


class Docs(unittest.TestCase):
    def test_settings_names_the_cheaper_model_of_each_harness_as_the_table_and_the_model_list_do(self):
        text = (ROOT / "docs" / "settings.md").read_text()
        said = re.search(r"Whatever model you pick, .*? stay on the model you picked\.", text)
        self.assertIsNotNone(said)
        said = said.group(0)
        for agent, harness in (("claude", "Claude Code"), ("codex", "Codex")):
            entry = agents.KNOWN[agent]
            cheaper = next(m[2] for m in agent_names.MODELS if m[0] == entry["cheaper_model"])
            stronger = [m[2] for m in agent_names.MODELS
                        if m[1] == agent and agent_names.class_of(m[0]) in entry["cheaper_than"]]
            self.assertTrue(stronger, agent)
            self.assertIn("%s for %s (when you run " % (cheaper, harness), said)
            for name in stronger:
                self.assertIn(name, said)
        self.assertNotRegex(said, WORDS)

    def test_no_other_doc_says_the_cheaper_model(self):
        for path in sorted((ROOT / "docs").glob("*.md")):
            if path.name != "settings.md":
                self.assertNotIn("cheaper model", path.read_text(), path.name)
        self.assertNotIn("cheaper model", (ROOT / "README.md").read_text())


if __name__ == "__main__":
    unittest.main()
