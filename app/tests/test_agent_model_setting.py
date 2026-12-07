"""The agent model setting: the harness, model and effort the agents the board
starts run on, picked in Settings, Default orchestrator, Harness, Model and
Effort (agentharness, agentmodel, agenteffort), and followed by the operator
(lanes.py). Against a scratch copy of the board with its lock on, on a free pair
of ports in a /tmp folder, never 8877, and the scripted agent that needs no
model and no network (fixtures/fake_acp_agent.py) standing in for both Claude
Code and Codex; no real claude, codex or node is started.

  default   Default is Opus 5.5 for a person who uses Claude Code alone or both,
            gpt-6-astra for one who uses Codex alone (agents/chosen.json), each
            at xhigh; a pick of an agent the person said no to, and a value not
            in the list, are Default
  names     the board's list holds Default and the models of the agents chosen
            at setup, and the ticket's class follows each model
  offered   a model is offered only when the agent's pinned version knows it
            (agent_names.MODELS), so Fable 5.2 comes in by itself with a pin on
            Claude Code 2.1.321 or later; a saved value naming a model not
            offered is Default, on the board and the operator, and an agent that
            does not offer a model its pin should know refuses the set-up
  fable     on the lists the pinned Claude agent gives (fixtures/fake_acp_agent.py,
            "catalog" and "no-catalog"), Fable 5.2 runs at xhigh and never as
            Fable 5.1: as fable where the list holds it, and by its id,
            claude-fable-5-2, where it does not (Claude Code's model catalog
            off), the session being opened naming it (Claude Code's custom model
            option); a running agent whose list lacks it is ended, and the next
            card picks its conversation up naming it; a model the agent refuses
            answers that card once, with the reason, and nothing more is tried
            until a newer message
  harness   the harness is board-wide (no project has one of its own): one
            picked names the agent every project runs on, with Default for its
            model the agent's own default model, and a model of the other
            harness is Default; with none picked a model names its harness, as
            it did before the setting existed, and the setting is the text it
            always was (agent_names.setting_text)
  effort    the levels each model accepts (agent_names.EFFORT_LEVELS, from the
            harnesses' documentation), Default being xhigh; a pick reaches the
            agent when a conversation starts and takes hold from the next card
            in the same conversation; a level the model does not accept is Default
  page      the rows follow each agent's sign-in row in its own section, Default
            orchestrator, after Editor, on the Mac and the phone, with the
            robot as the section's mark
  start     a picked model reaches the agent's start, and the card's ticket names it
  switch    a change takes hold from the next card in the same conversation; a
            turn open when it comes is not touched
  other     a pick of the other agent ends this one, and the next card starts
            that one, on the picked model
  unknown   a saved value not in the list is Default
  who       only the board's window and the signed-in phone save it: an agent's
            call that names it is refused and changes nothing, and one that
            does not is kept as before

    python3 -B -m unittest tests/test_agent_model_setting.py -v
"""

import calendar
import json
import os
import shutil
import sys
import importlib.util
import re
import tempfile
import threading
import time
import unittest
import urllib.parse
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_names  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import ScratchBoard, WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
SDK = "node_modules/@anthropic-ai/claude-agent-sdk"
FABLE_PIN = "0.3.321"       # the SDK carrying Claude Code 2.1.321, the first that knows Fable 5.2


def _fake_agent():
    """The scripted agent's module, for the model lists it gives as the pinned Claude agent does."""
    spec = importlib.util.spec_from_file_location("fake_acp_agent", FAKE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


FAKE_AGENT = _fake_agent()


def knows_fable():
    """The operator's copy of agent_names (lanes.py loads its own) as on a pin
    whose Claude Code knows Fable 5.2."""
    real = lanes.agent_names.pinned
    return mock.patch.object(lanes.agent_names, "pinned",
                             lambda agent: (0, 3, 321) if agent == "claude" else real(agent))


# -- the Default and the picks, with no board ------------------------------------------

class Default(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="agent-model-default-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.mine = lanes.Lanes(self.root, "http://127.0.0.1:9", self.root / "agent.key")   # the real table

    def chose(self, claude, codex):
        agents.write_chosen(self.root, {"claude": claude, "codex": codex})

    def test_default_is_claude_code_for_claude_alone_or_both_and_codex_for_codex_alone(self):
        self.chose(True, False)
        self.assertEqual(self.mine.wanted(""), ("claude", None))
        self.chose(False, True)
        self.assertEqual(self.mine.wanted(""), ("codex", None))
        self.chose(True, True)
        self.assertEqual(self.mine.wanted(""), ("claude", None))
        (self.root / "agents" / agents.CHOSEN_FILE).unlink()     # setup never asked: both are tried, Claude first
        self.assertEqual(self.mine.wanted(""), ("claude", None))

    def test_defaults_model_and_effort_are_facilitators_own(self):
        self.assertEqual((agents.KNOWN["claude"]["model"], agents.KNOWN["claude"]["effort"]), ("Opus 5.5", "xhigh"))
        self.assertEqual((agents.KNOWN["codex"]["model"], agents.KNOWN["codex"]["effort"]), ("gpt-6-astra", "xhigh"))

    def test_a_pick_names_its_agent_unless_the_person_said_no_to_it(self):
        self.chose(True, True)
        self.assertEqual(self.mine.wanted("claude-sonnet-5-5"), ("claude", agent_names.picked("claude-sonnet-5-5")))
        self.assertEqual(self.mine.wanted("gpt-6.1-sol"), ("codex", agent_names.picked("gpt-6.1-sol")))
        self.chose(False, True)
        self.assertEqual(self.mine.wanted("claude-sonnet-5-5"), ("codex", None))
        self.chose(True, False)
        self.assertEqual(self.mine.wanted("gpt-6-astra"), ("claude", None))
        self.assertIsNone(self.mine.pick_for("codex", "gpt-6-astra"))

    def test_a_value_not_in_the_list_is_default(self):
        self.chose(True, True)
        for value in ("claude-made-up-9", "", 7, "GPT-6 Astra"):
            self.assertEqual(self.mine.wanted(value), ("claude", None), value)
        self.mine.follow("claude-made-up-9")
        self.assertEqual(self.mine.setting, "")
        self.mine.follow("claude-sonnet-5-5")
        self.assertEqual(self.mine.setting, "claude-sonnet-5-5")
        self.mine.follow(None)
        self.assertEqual(self.mine.setting, "")


class Harness(unittest.TestCase):
    """The harness picked beside the model: board-wide, and an agent of every project."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="agent-harness-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.mine = lanes.Lanes(self.root, "http://127.0.0.1:9", self.root / "agent.key")   # the real table
        agents.write_chosen(self.root, {"claude": True, "codex": True})

    def test_a_harness_names_its_agent_with_default_for_its_model(self):
        for harness in ("claude", "codex"):
            self.assertEqual(self.mine.wanted(agent_names.setting_text("", harness)), (harness, None), harness)
            self.assertEqual(self.mine.harness_of(agent_names.setting_text("", harness)), harness)
        # Default harness: the first the person said yes to, and no harness the operator holds to
        self.assertEqual((self.mine.wanted(""), self.mine.harness_of("")), (("claude", None), None))

    def test_a_model_of_the_other_harness_is_default_and_a_model_of_its_own_is_kept(self):
        sonnet, sol = "claude-sonnet-5-5", "gpt-6.1-sol"
        self.assertEqual(self.mine.wanted(agent_names.setting_text(sol, "claude")), ("claude", None))
        self.assertEqual(self.mine.wanted(agent_names.setting_text(sonnet, "codex")), ("codex", None))
        self.assertEqual(self.mine.wanted(agent_names.setting_text(sol, "codex")), ("codex", agent_names.picked(sol)))
        self.assertEqual(self.mine.wanted(agent_names.setting_text(sonnet, "claude")),
                         ("claude", agent_names.picked(sonnet)))
        self.assertEqual(self.mine.pick_for("codex", agent_names.setting_text(sol, "codex")), agent_names.picked(sol))
        self.assertIsNone(self.mine.pick_for("codex", agent_names.setting_text(sonnet, "codex")))

    def test_with_no_harness_a_model_names_its_own_as_it_did_before(self):
        self.assertEqual(self.mine.wanted("gpt-6.1-sol"), ("codex", agent_names.picked("gpt-6.1-sol")))
        self.assertEqual(self.mine.wanted(agent_names.setting_text("gpt-6.1-sol", "", "low")),
                         ("codex", agent_names.picked("gpt-6.1-sol")))

    def test_a_harness_the_person_said_no_to_is_default(self):
        agents.write_chosen(self.root, {"claude": True, "codex": False})
        self.assertEqual(self.mine.wanted(agent_names.setting_text("", "codex")), ("claude", None))
        self.assertIsNone(self.mine.harness_of(agent_names.setting_text("", "codex")))
        agents.write_chosen(self.root, {"claude": False, "codex": True})
        self.assertEqual(self.mine.wanted(agent_names.setting_text("", "claude")), ("codex", None))
        self.assertIsNone(self.mine.harness_of(agent_names.setting_text("", "claude")))

    def test_what_the_operator_keeps_is_the_text_of_the_three_picks_and_a_model_alone_as_before(self):
        self.mine.follow("claude-sonnet-5-5")
        self.assertEqual(self.mine.setting, "claude-sonnet-5-5")          # a setting kept before harness and effort existed
        self.mine.follow("claude-sonnet-5-5", "", "")
        self.assertEqual(self.mine.setting, "claude-sonnet-5-5")
        self.mine.follow("", "codex", "")
        self.assertEqual(self.mine.setting, "|codex|")
        self.mine.follow("gpt-6.1-sol", "codex", "high")
        self.assertEqual(self.mine.setting, "gpt-6.1-sol|codex|high")
        self.mine.follow("", "", "low")
        self.assertEqual(self.mine.setting, "||low")
        # a part that is not one of its kind is Default, and an older board's answer has no harness or effort
        self.mine.follow("claude-made-up-9", "bard", "ultra")
        self.assertEqual(self.mine.setting, "")
        self.mine.follow("claude-sonnet-5-5", None, None)
        self.assertEqual(self.mine.setting, "claude-sonnet-5-5")

    def test_every_project_follows_the_one_setting(self):
        # there is one harness for the board: the setting the operator keeps is the same text whichever lane asks
        self.mine.follow("", "codex", "")
        self.assertEqual({lane: self.mine.wanted() for lane in ("a", "b", "c")}, {lane: ("codex", None) for lane in "abc"})


class Names(unittest.TestCase):
    def test_the_harness_list_holds_default_and_the_chosen_agents(self):
        self.assertEqual(agent_names.harness_choices(["claude", "codex"]),
                         [{"value": "", "name": "Default"}, {"value": "claude", "name": "Claude Code"},
                          {"value": "codex", "name": "Codex"}])
        self.assertEqual([h["name"] for h in agent_names.harness_choices(["codex"])], ["Default", "Codex"])
        self.assertEqual([h["name"] for h in agent_names.harness_choices([])], ["Default"])

    def test_the_effort_list_holds_default_first_and_the_levels_the_model_accepts(self):
        def names(agent, model=None):
            return [e["name"] for e in agent_names.effort_choices(agent, model)]
        every = ["Default", "Low", "Medium", "High", "Extra high", "Max"]
        for model in ("claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", None):
            self.assertEqual(names("claude", model), every, model)          # Claude Code's docs: low to max
        # Codex's docs name Max for GPT-6 Luna alone; the others get the levels the page gives the models together
        self.assertEqual(names("codex", "gpt-6-luna"), every)
        for model in ("gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", None):
            self.assertEqual(names("codex", model), every[:-1], model)
        self.assertEqual([e["value"] for e in agent_names.effort_choices("claude")],
                         ["", "low", "medium", "high", "xhigh", "max"])
        self.assertEqual(agent_names.effort_choices("nobody"), [{"value": "", "name": "Default"}])
        # Ultra runs subagents and is not a level of one agent's: no model has it
        self.assertFalse(any("ultra" in levels for levels in agent_names.EFFORT_LEVELS.values()))

    def test_every_model_has_its_levels_and_every_harness_its_default_model(self):
        self.assertEqual(set(agent_names.EFFORT_LEVELS), {m[0] for m in agent_names.MODELS})
        for agent, value in agent_names.DEFAULT_MODELS.items():
            model = next(m for m in agent_names.MODELS if m[0] == value)
            self.assertEqual(model[1], agent)
            # Facilitator's own default model and effort (agents.py), which Default is
            known = agents.KNOWN[agent]
            self.assertIn(known["model"], (model[2], model[0]))
            self.assertEqual(agent_names.EFFORT_DEFAULT, known["effort"])
            self.assertIn(known["effort"], agent_names.effort_levels(agent))

    def test_an_effort_is_picked_only_when_the_model_accepts_it(self):
        self.assertEqual(agent_names.effort_picked("max", "claude"), "max")
        self.assertIsNone(agent_names.effort_picked("max", "codex"))                       # Astra, Codex's default
        self.assertEqual(agent_names.effort_picked("max", "codex", "gpt-6-luna"), "max")
        self.assertIsNone(agent_names.effort_picked("max", "codex", "gpt-6.1-sol"))
        for value in ("", None, 3, "ultra", "XHIGH", "default"):
            self.assertIsNone(agent_names.effort_picked(value, "claude"), value)

    def test_the_boards_choices_hold_the_three_lists_for_the_chosen_agents(self):
        both = agent_names.choices(["claude", "codex"], {"claude": FABLE_PIN, "codex": "0.165.0"})
        self.assertEqual(both["first"], "claude")
        self.assertEqual([h["value"] for h in both["harnesses"]], ["", "claude", "codex"])
        self.assertEqual({m["harness"] for m in both["models"][1:]}, {"claude", "codex"})
        self.assertNotIn("harness", both["models"][0])
        # an effort list for each harness's default model and for each model offered
        self.assertEqual(set(both["efforts"]), {"claude", "codex"} | {m["value"] for m in both["models"][1:]})
        self.assertEqual(both["efforts"]["codex"], agent_names.effort_choices("codex"))
        self.assertEqual(both["efforts"]["gpt-6-luna"], agent_names.effort_choices("codex", "gpt-6-luna"))
        only = agent_names.choices(["codex"])
        self.assertEqual((only["first"], [h["value"] for h in only["harnesses"]]), ("codex", ["", "codex"]))
        self.assertTrue(all(m["harness"] == "codex" for m in only["models"][1:]))
        self.assertNotIn("claude", only["efforts"])

    def test_the_three_picks_are_one_text_and_a_model_alone_is_the_text_it_always_was(self):
        for value in ("", "claude-sonnet-5-5", "gpt-6.1-sol"):
            self.assertEqual(agent_names.setting_text(value), value)
            self.assertEqual(agent_names.setting_parts(value), (value, "", ""))
        for parts in (("", "codex", ""), ("gpt-6-luna", "codex", "max"), ("", "", "low"), ("claude-opus-5-5", "claude", "xhigh")):
            self.assertEqual(agent_names.setting_parts(agent_names.setting_text(*parts)), parts)
        for text in (None, 7, "a|b|c|d", "x|codex|y"):
            self.assertEqual(agent_names.setting_parts(text), ("", "codex" if text == "x|codex|y" else "", ""), text)

    def test_the_list_holds_default_and_the_chosen_agents_models_by_name(self):
        both = agent_names.model_choices(["claude", "codex"], {"claude": FABLE_PIN, "codex": "0.165.0"})
        self.assertEqual(both[0], {"value": "", "name": "Default"})
        self.assertEqual([m["name"] for m in both[1:]],
                         ["Fable 5.2", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5",
                          "GPT-6 Astra", "GPT-6.1 Sol", "GPT-6.1 Terra", "GPT-6 Luna"])
        self.assertEqual([m["value"] for m in agent_names.model_choices(["codex"])],
                         ["", "gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-luna"])
        self.assertEqual(len({m[0] for m in agent_names.MODELS}), len(agent_names.MODELS))

    def test_the_tickets_class_follows_each_model(self):
        self.assertEqual([lanes.model_class({"value": v, "name": n}) for v, n in (
            ("fable", "Fable 5.2"), ("claude-fable-5-2", "Custom"), ("opus", "Opus 5.5"), ("sonnet", "Sonnet 5.5"),
            ("haiku", "Haiku 5.5"), ("gpt-6-astra", "6 Astra"), ("gpt-6.1-sol", "6.1 Sol"),
            ("gpt-6.1-terra", "6.1 Terra"), ("gpt-6-luna", "6 Luna"))],
            ["fable", "fable", "opus", "sonnet", "haiku", "astra", "sol", "terra", "luna"])
        for name in ("fable", "sol", "terra", "luna"):
            self.assertEqual(agent_names.agent_kind(name), "claude" if name == "fable" else "codex", name)
        # whole words only: these stay as they are, and count as no agent
        for name in ("console", "terraform", "lunar", "solver"):
            self.assertEqual((agent_names.agent_class(name), agent_names.agent_kind(name)), (name, "other"), name)


class Offered(unittest.TestCase):
    """Which models each pinned version knows, said in agent_names.MODELS alone."""

    def test_fable_5_2_comes_in_with_the_claude_code_that_first_knows_it(self):
        for pin, knows in (("0.3.318", False), ("0.3.320", False), (FABLE_PIN, True), ("0.3.400", True), ("0.4.0", True)):
            names = [m["name"] for m in agent_names.model_choices(["claude"], {"claude": pin})]
            self.assertEqual(names, ["Default"] + ["Fable 5.2"] * knows + ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5"], pin)
            self.assertEqual(agent_names.picked("claude-fable-5-2", {"claude": pin}) is not None, knows, pin)

    def test_the_versions_are_the_pinned_lockfiles_own(self):
        for agent, package in agent_names.PROGRAMS.items():
            lock = json.loads((HERE.parent / "agent_operator" / "agents" / agent / "package-lock.json").read_text())
            said = lock["packages"]["node_modules/" + package]["version"]
            self.assertEqual(agent_names.pinned(agent), tuple(int(n) for n in said.split(".")), agent)
        # the list follows the pin as it stands, with nothing else to change when it moves
        self.assertEqual(agent_names.picked("claude-fable-5-2") is not None, agent_names.pinned("claude") >= (0, 3, 321))
        self.assertEqual([m["value"] for m in agent_names.model_choices(["codex"])],
                         ["", "gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-luna"])

    def test_on_a_paired_server_the_pin_beside_the_file_is_read(self):
        # pairing puts agent_names.py flat in the operator's folder, beside agents/
        root = Path(tempfile.mkdtemp(prefix="agent-model-flat-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, root, True)
        shutil.copy(HERE.parent / "agent_names.py", root / "agent_names.py")
        spec = importlib.util.spec_from_file_location("flat_agent_names", str(root / "agent_names.py"))
        flat = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(flat)
        self.assertIsNone(flat.pinned("claude"))       # no lockfile: only the models every pin knows
        self.assertEqual([m["name"] for m in flat.model_choices(["claude"])], ["Default", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"])
        (root / "agents" / "claude").mkdir(parents=True)
        (root / "agents" / "claude" / "package-lock.json").write_text(
            json.dumps({"packages": {SDK: {"version": FABLE_PIN}}}))
        self.assertEqual(flat.pinned("claude"), (0, 3, 321))
        self.assertEqual(flat.model_choices(["claude"])[1],
                         {"value": "claude-fable-5-2", "name": "Fable 5.2", "harness": "claude"})

    def test_a_saved_model_the_pin_does_not_know_is_default_for_the_operator(self):
        root = Path(tempfile.mkdtemp(prefix="agent-model-offered-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, root, True)
        agents.write_chosen(root, {"claude": True, "codex": True})
        mine = lanes.Lanes(root, "http://127.0.0.1:9", root / "agent.key")
        with mock.patch.object(lanes.agent_names, "pinned", lambda agent: (0, 3, 318)):
            mine.follow("claude-fable-5-2")
            self.assertEqual((mine.setting, mine.wanted()), ("", ("claude", None)))
        with knows_fable():
            mine.follow("claude-fable-5-2")
            self.assertEqual(mine.setting, "claude-fable-5-2")
            self.assertEqual(mine.wanted()[1][2], "Fable 5.2")


class Page(unittest.TestCase):
    """The rows in Settings: their own section, Agents, after Editor."""

    PAGES = (("index.html", '<div id="setsrc"', '<div id="appframe"',
              ["general", "profile", "appearance", "editor", "agents", "improvements", "experimental", "bin"]),
             ("m.html", '<div id="setsrc">', '<div id="setfoot">',
              ["general", "profile", "appearance", "editor", "agents", "notifications", "improvements", "experimental", "diagnostics"]))

    def test_the_harness_model_and_effort_rows_follow_the_agents_sign_in_rows_in_the_section_after_editor(self):
        for page, start, end, order in self.PAGES:
            text = (HERE.parent / page).read_text()
            source = text[text.index(start):text.index(end, text.index(start))]
            found = list(re.finditer(r'<div data-section="([^"]+)" data-label="([^"]+)">', source))
            groups = {m.group(1): (m.group(2), source[m.start():found[i + 1].start() if i + 1 < len(found) else None])
                      for i, m in enumerate(found)}
            self.assertEqual([m.group(1) for m in found], order, page)
            label, html = groups["agents"]
            self.assertEqual(label, "Agents", page)
            self.assertNotIn(">Default orchestrator<", html, page)
            # each agent's sign-in row (2345588e), Gemini's among them and hidden (test_gemini_hidden.py),
            # then Harness, Model and Effort, then Auto-handoff (auto-handoff-setting.test.cts)
            self.assertEqual(len(re.findall(r'class="setrow', html)), 7, page)
            self.assertLess(html.index('id="setagent-claude"'), html.index('id="setagent-codex"'), page)
            self.assertLess(html.index('id="setagent-codex"'), html.index('id="setagent-gemini"'), page)
            self.assertLess(html.index('id="setagent-gemini"'), html.index('id="setharness"'), page)
            self.assertLess(html.index('id="setharness"'), html.index('id="setmodel"'), page)
            self.assertLess(html.index('id="setmodel"'), html.index('id="seteffort"'), page)
            self.assertLess(html.index('id="seteffort"'), html.index('id="sethandoff"'), page)
            for key, name in (("harness", "Agent"), ("model", "Model"), ("effort", "Effort")):
                self.assertIn('<div class="setlabel" id="set%slabel"><span>%s</span></div>' % (key, name), html, page)
                self.assertIn('id="set%s" class="setfield setpick" aria-labelledby="set%slabel set%sname"' % (key, key, key),
                              html, page)
            self.assertEqual(len(re.findall(r'class="setfield setpick"', html)), 3, page)
            self.assertNotIn("sethelp", html, page)
            self.assertNotIn('id="setmodel"', groups["editor"][1], page)
            self.assertNotRegex(html, r"#432BFF|\u2014|\u2026|\.\.\.")
        phone = (HERE.parent / "m.html").read_text()
        self.assertIn('.sp-item[data-section="agents"]\')?.addEventListener("click", read);\n  read();\n}', phone)

    def test_the_agents_mark_is_the_robot_an_agents_message_wears(self):
        code = (HERE.parent / "card-logic.js").read_text()
        icons = code[code.index("const SETTINGS_ICONS"):code.index("};", code.index("const SETTINGS_ICONS"))]
        mark = "".join(re.findall(r"'([^']*)'", icons[icons.index("  agents:"):icons.index("  bin:")]))
        css = (HERE.parent / "card-tokens.css").read_text()
        robot = re.search(r'\.answmsg\.agent > :first-child::before\{[^}]*url\("data:image/svg\+xml,([^"]*)"\)', css)
        robot = urllib.parse.unquote(robot.group(1)).replace("'", '"').split(">", 1)[1]    # its drawing, after <svg ...>

        def shape(svg):
            return re.findall(r'\s(d|x|y|width|height|rx|cx|cy|r)="([^"]*)"', svg)

        self.assertEqual(len(shape(mark)), 15)      # a path, a rect and three dots
        self.assertEqual(shape(mark), shape(robot))
        self.assertIn('<g fill="currentColor" stroke="none">', mark)     # the eyes and the knob, in the section's own ink

# -- set-up and the switch, with a scripted client --------------------------------------

class Client:
    """The few calls a set-up and a switch make, on a list of models."""

    def __init__(self, models, current, efforts=("low", "high", "xhigh"), turns=0):
        self.config_options = [{"id": "model", "category": "model", "currentValue": current,
                                "options": [dict(m) for m in models]}]
        self.efforts, self.turns, self.sets, self._mode = list(efforts), turns, [], "default"

    def set_model(self, wanted, value=None):
        self.sets.append(("model", wanted))
        self.config_options[0]["currentValue"] = wanted

    def set_mode(self, mode_id):
        self._mode = mode_id
        return mode_id

    def mode(self):
        return self._mode

    def offers(self, category):
        return self.efforts if category == "thought_level" else []

    def set_option(self, category, value):
        self.sets.append((category, value))
        if category == "mode":
            self._mode = value

    def turns_open(self):
        return self.turns

    def asking(self):
        return 0


class Owner:
    def __init__(self, folder, setting, table):
        self.folder, self.setting, self.table = Path(folder), setting, table
        self.base, self.key_file, self.seal_file = "http://127.0.0.1:9", Path(folder) / "agent.key", None
        self.record = lanes.Record(folder)
        self.notes = []
        self.agent = None
        self.session_meta = None

    def note(self, words):
        self.notes.append(words)

    wanted = lanes.Lanes.wanted
    pick_for = lanes.Lanes.pick_for


CLAUDE_LIST = [{"value": "default", "name": "Default (recommended)", "description": "Opus 5.5"},
               {"value": "opus", "name": "Opus 5.5"}, {"value": "sonnet", "name": "Sonnet 5.5"},
               {"value": "haiku", "name": "Haiku 5.5"}, {"value": "fable", "name": "Fable 5.1"}]
CODEX_LIST = [{"value": "gpt-6-astra", "name": "6 Astra"}, {"value": "gpt-6.1-sol", "name": "6.1 Sol"}]


class SetUp(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="agent-model-setup-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        agents.write_chosen(self.root, {"claude": True, "codex": True})

    def orchestrator(self, agent, setting, client, follows="", name="claude-opus-5-5-xhigh-irm-15-1"):
        owner = Owner(self.root, setting, agents.KNOWN)
        mine = lanes.Orchestrator(owner, "demo", agent, name, "", "/tmp", "demo")
        mine.client, mine.table, mine._follows = client, agents.KNOWN, follows
        owner.record.put({"lane": "demo", "name": mine.name, "agent": agent, "started": 1794200000, "mode": "auto",
                          "model": "Opus 5.5", "effort": "xhigh", "follows": follows, "state": "running"})
        return owner, mine

    def test_the_lines_above_a_card_say_each_change_of_name_and_day_once(self):
        owner, mine = self.orchestrator("claude", "", Client(CLAUDE_LIST, "default"))
        fable = "claude-fable-5-2-xhigh-irm-15-1"
        mine.name, mine.model = fable, "Fable 5.2"
        nov15, nov16 = calendar.timegm((2026, 11, 15, 12, 0, 0)), calendar.timegm((2026, 11, 16, 12, 0, 0))
        # the whole worker rule, in each text that gives it
        rule = ("count from 1, never reuse a number, and carry on from the highest number used that day "
                "(a worker you started earlier today counts, in whatever form its name has)")
        # no model of the conversation is known here, so the line about the cheaper model says none is named
        none = lanes.CHEAPER_NONE

        def lead(at, intro=None, **told):
            owner.record.update("demo", **told)
            with mock.patch.object(lanes, "now", lambda: at), mock.patch.object(lanes, "local_time", time.gmtime):
                return mine._lead(intro)

        # a conversation set up before the names (no told), or one a compaction cleared: the name, the day and the rule
        for told in (None, "nonsense", {"name": 5, "day": "irm-15"}, {"name": fable}):
            text, now_told = lead(nov15, told=told)
            self.assertEqual(text, lanes.TOLD_NAMES.format(**lanes.name_words(fable, "irm-15")) + "\n" + none, told)
            self.assertEqual(now_told, {"name": fable, "day": "irm-15", "cheaper": none})
            self.assertTrue(text.startswith("Facilitator's operator now gives each conversation a code name.\n"
                                            "- Your code name is claude-fable-5-2-xhigh-irm-15-1:"))
            self.assertIn("It is fable-15-1 for you and fable-15-1/sonnet-15-1 for the worker below", text)
            self.assertIn("its number among the workers you started, " + rule + ": "
                          "claude-fable-5-2-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-1.", text)
        # told it all: nothing above the card, and nothing to record
        self.assertEqual(lead(nov15, told={"name": fable, "day": "irm-15", "cheaper": none}), (None, None))
        # a rename, then a new day, then both: each said once, in a line, with the worker rule and the shown form
        renamed_text = ("Your code name is now claude-fable-5-2-xhigh-irm-15-1 (shown to the person as fable-15-1), "
                        "since this conversation's model or effort changed: it runs on Fable 5.2 now. A worker you "
                        "start now is named claude-fable-5-2-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-15-1 "
                        "(fable-15-1/sonnet-15-1 to the person), its number among the workers you started: "
                        + rule + ".")
        self.assertEqual(lead(nov15, told={"name": "claude-opus-5-5-xhigh-irm-15-1", "day": "irm-15", "cheaper": none}),
                         (renamed_text, {"name": fable, "day": "irm-15", "cheaper": none}))
        day_text = ("Today's date code is irm-16: use it in the names of workers you start today, written as "
                    "claude-fable-5-2-xhigh-irm-15-1/claude-sonnet-5-5-xhigh-irm-16-1 "
                    "(fable-15-1/sonnet-16-1 to the person), the number among the workers you started: "
                    + rule + ". In words the person reads, such as a reply or a note, name yourself and your workers "
                    "by the shown form (fable-15-1 for you); the code name is for the board's calls, your briefs "
                    "and file names.")
        self.assertEqual(lead(nov16, told={"name": fable, "day": "irm-15", "cheaper": none}),
                         (day_text, {"name": fable, "day": "irm-16", "cheaper": none}))
        # the old rule left out never reusing a number: a worker's number counts from 1, carries on from the highest
        # one already used that day and is never taken twice, and the day's line says so
        self.assertIn("never reuse a number", day_text)
        self.assertIn("carry on from the highest number used that day", day_text)
        both = lead(nov16, told={"name": "opus-irm-15-1", "day": "irm-15", "cheaper": none})
        self.assertEqual(both[0], renamed_text.replace("claude-sonnet-5-5-xhigh-irm-15-1", "claude-sonnet-5-5-xhigh-irm-16-1")
                         .replace("fable-15-1/sonnet-15-1", "fable-15-1/sonnet-16-1") + " " + day_text)
        # a conversation told before the form of the date code changed (irm15, and a name like opus-irm15.2) is told
        # the day once, in the form it has now, and its old name is kept as it is and shown short (opus-15-2)
        mine.name = "opus-irm15.2"
        self.assertEqual(lead(nov15, told={"name": "opus-irm15.2", "day": "irm15", "cheaper": none}),
                         ("Today's date code is irm-15: use it in the names of workers you start today, written as "
                          "opus-irm15.2/claude-sonnet-5-5-xhigh-irm-15-1 "
                          "(opus-15-2/sonnet-15-1 to the person), the number among the workers you started: "
                          + rule + ". In words the person reads, such as a reply or a note, name yourself and your "
                          "workers by the shown form (opus-15-2 for you); the code name is for the board's calls, "
                          "your briefs and file names.",
                          {"name": "opus-irm15.2", "day": "irm-15", "cheaper": none}))
        mine.name = fable
        # a conversation not yet introduced gets what it is, named, with the date code of the day, and the line
        # naming the conversation it continues when that one has a code name
        text, now_told = lead(nov16, intro=("The handoff text.", "claude-opus-5-5-xhigh-irm-15-1"), told=None)
        self.assertEqual(text, lanes.intro_text("demo", "demo", fable, "irm-16", none) + "\n\n"
                         + lanes.previous_line("claude-opus-5-5-xhigh-irm-15-1") + "\n\nThe handoff text.")
        self.assertEqual(now_told, {"name": fable, "day": "irm-16", "cheaper": none})
        text, _ = lead(nov16, intro=(None, None), told=None)
        self.assertEqual(text, lanes.intro_text("demo", "demo", fable, "irm-16", none))

    def test_default_sets_opus_5_5_at_xhigh_on_claude_and_gpt_6_astra_at_xhigh_on_codex(self):
        owner, mine = self.orchestrator("claude", "", Client(CLAUDE_LIST, "default"))
        self.assertEqual(mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude")),
                         ("Opus 5.5", "xhigh", "auto"))
        self.assertEqual(mine.client.sets, [("model", "opus"), ("thought_level", "xhigh")])
        owner, mine = self.orchestrator("codex", "", Client(CODEX_LIST, "gpt-6.1-sol"))
        self.assertEqual(mine._set_up(agents.KNOWN["codex"], "", "xhigh", None, owner.pick_for("codex"))[:2],
                         ("6 Astra", "xhigh"))
        self.assertEqual(mine.client.sets[0], ("model", "gpt-6-astra"))

    def test_a_picked_model_is_asked_for_by_its_id_or_its_name_and_short_id(self):
        owner, mine = self.orchestrator("codex", "gpt-6.1-sol", Client(CODEX_LIST, "gpt-6-astra"))
        mine._set_up(agents.KNOWN["codex"], "", "xhigh", None, owner.pick_for("codex"))
        self.assertEqual(mine.client.sets[0], ("model", "gpt-6.1-sol"))
        self.assertEqual(mine.word, "sol")
        listed = CLAUDE_LIST[:-1] + [{"value": "fable", "name": "Fable 5.2"}]
        with knows_fable():
            owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(listed, "default"))
            mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
        self.assertEqual((mine.client.sets[0], mine.word), (("model", "fable"), "fable"))

    def test_a_picked_model_the_pin_does_not_know_is_default(self):
        # the Claude Code pinned at 2.1.318 knows Fable 5.1, not 5.2: the pick is not one
        with mock.patch.object(lanes.agent_names, "pinned", lambda agent: (0, 3, 318)):
            owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(CLAUDE_LIST, "default"))
            self.assertIsNone(owner.pick_for("claude"))
            name, _, _ = mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
        self.assertEqual((name, mine.client.sets[0]), ("Opus 5.5", ("model", "opus")))
        self.assertEqual(owner.notes, [])

    def test_a_picked_model_the_agent_does_not_offer_is_refused_not_replaced(self):
        # the pin is said to know Fable 5.2, and the agent lists only Fable 5.1: no other model is set
        with knows_fable():
            owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(CLAUDE_LIST, "default"))
            with self.assertRaisesRegex(acp.AcpError, "^the agent offers no Fable 5.2 model$"):
                mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
        self.assertEqual(mine.client.sets, [])
        self.assertEqual(owner.notes, ['the agent offers no Fable 5.2 model (lane demo); it offers default '
                                       '"Default (recommended)", opus "Opus 5.5", sonnet "Sonnet 5.5", '
                                       'haiku "Haiku 5.5", fable "Fable 5.1"'])

    def test_fable_5_2_is_found_on_the_claude_agents_own_lists_and_never_as_fable_5_1(self):
        # Claude Code's model catalog on: Fable 5.2 is fable, beside Fable 5.1 and Fable 5, and runs at xhigh
        owner, mine = self.orchestrator("claude", "claude-fable-5-2",
                                        Client(FAKE_AGENT.CATALOG, "opus", efforts=("low", "high", "xhigh", "max")))
        self.assertEqual(mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude")),
                         ("Fable 5.2", "xhigh", "auto"))
        self.assertEqual((mine.client.sets, mine.word, owner.notes),
                         ([("model", "fable"), ("thought_level", "xhigh")], "fable", []))
        # the catalog off: Fable 5.1 alone, which is not taken in its place
        owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(FAKE_AGENT.NO_CATALOG, "opus"))
        with self.assertRaisesRegex(acp.AcpError, "^the agent offers no Fable 5.2 model$"):
            mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
        self.assertEqual(mine.client.sets, [])
        self.assertEqual(len(owner.notes), 1)
        self.assertIn('claude-fable-5-1[1m] "Fable 5.1"', owner.notes[0])
        # the catalog off, the session opened naming it: Claude Code lists it by its id, as it did live
        named = FAKE_AGENT.NO_CATALOG + [{"value": "claude-fable-5-2", "name": "Fable 5.2",
                                          "description": "Custom model (claude-fable-5-2)"}]
        owner, mine = self.orchestrator("claude", "claude-fable-5-2",
                                        Client(named, "opus", efforts=("low", "high", "xhigh", "max")))
        self.assertEqual(mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude")),
                         ("Fable 5.2", "xhigh", "auto"))
        self.assertEqual((mine.client.sets, mine.word, owner.notes),
                         ([("model", "claude-fable-5-2"), ("thought_level", "xhigh")], "fable", []))
        # the other picks are found on both lists by their short id and name
        for listed in (FAKE_AGENT.CATALOG, FAKE_AGENT.NO_CATALOG):
            for value, short in (("claude-opus-5-5", "opus"), ("claude-sonnet-5-5", "sonnet"),
                                 ("claude-haiku-5-5", "haiku")):
                owner, mine = self.orchestrator("claude", value, Client(listed, "default"))
                mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
                self.assertEqual(mine.client.sets[0], ("model", short), value)

    def test_a_session_a_model_is_picked_for_is_opened_naming_it_by_its_id(self):
        owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(CLAUDE_LIST, "opus"))
        self.assertEqual(agents.KNOWN["claude"]["pick_env"], "ANTHROPIC_CUSTOM_MODEL_OPTION")
        pick = owner.pick_for("claude")
        # the Claude agent's every session also asks for Claude Code's own messages naming its subagents' tasks
        raw = {"emitRawSDKMessages": acp.SDK_MESSAGES}
        self.assertEqual(mine._meta(agents.KNOWN["claude"], pick),
                         {"claudeCode": {**raw, "options": {"env": {"ANTHROPIC_CUSTOM_MODEL_OPTION": "claude-fable-5-2"}}}})
        self.assertEqual(mine._named, "claude-fable-5-2")
        # what the Lanes open every session with is kept, and left as it is
        owner.session_meta = {"claudeCode": {"options": {"settingSources": [], "env": {"KEEP": "1"}}}}
        self.assertEqual(mine._meta(agents.KNOWN["claude"], pick), {"claudeCode": {**raw, "options": {
            "settingSources": [], "env": {"KEEP": "1", "ANTHROPIC_CUSTOM_MODEL_OPTION": "claude-fable-5-2"}}}})
        self.assertEqual(owner.session_meta, {"claudeCode": {"options": {"settingSources": [], "env": {"KEEP": "1"}}}})
        # Default opens the Claude agent's session with those messages alone, and an agent with no such
        # variable and no subagent messages (Codex) is opened as before
        self.assertEqual(mine._meta(agents.KNOWN["claude"], None),
                         {"claudeCode": {**raw, "options": {"settingSources": [], "env": {"KEEP": "1"}}}})
        self.assertIsNone(mine._named)
        self.assertIs(mine._meta(agents.KNOWN["codex"], agent_names.picked("gpt-6.1-sol")), owner.session_meta)
        self.assertIsNone(mine._named)

    def test_a_new_name_is_made_of_the_model_id_and_the_effort_the_session_runs_on(self):
        at = calendar.timegm((2026, 11, 15, 12, 0, 0))
        made = lambda mine: agent_names.code_name(mine.full_model, mine.effort_set, time.gmtime(at))   # noqa: E731
        # Claude Code on Default: its default model and effort, claude-opus-5-5 at xhigh
        owner, mine = self.orchestrator("claude", "", Client(CLAUDE_LIST, "default"))
        mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude"))
        self.assertEqual((mine.full_model, mine.effort_set, made(mine)), ("claude-opus-5-5", "xhigh",
                                                                          "claude-opus-5-5-xhigh-irm-15-1"))
        self.assertEqual(agent_names.shown_name(made(mine)), "opus-15-1")
        # a model picked in Settings and a lower effort picked there
        text = agent_names.setting_text("claude-sonnet-5-5", "", "low")
        owner, mine = self.orchestrator("claude", text, Client(CLAUDE_LIST, "default", efforts=("low", "high")))
        mine._set_up(agents.KNOWN["claude"], "", "low", None, owner.pick_for("claude", text))
        self.assertEqual((mine.full_model, mine.effort_set, made(mine)), ("claude-sonnet-5-5", "low",
                                                                          "claude-sonnet-5-5-low-irm-15-1"))
        # a model with no effort of its own to set keeps its own: the word default stands for it
        owner, mine = self.orchestrator("claude", "claude-haiku-5-5", Client(CLAUDE_LIST, "default", efforts=()))
        mine._set_up(agents.KNOWN["claude"], "", "xhigh", None, owner.pick_for("claude", "claude-haiku-5-5"))
        self.assertEqual((mine.full_model, mine.effort_set, made(mine)), ("claude-haiku-5-5", None,
                                                                          "claude-haiku-5-5-default-irm-15-1"))
        # a taken number is never given again, whatever the effort: the shown names stay apart
        self.assertEqual(agent_names.code_name("claude-opus-5-5", "high", time.gmtime(at),
                                               ["claude-opus-5-5-xhigh-irm-15-1"]), "claude-opus-5-5-high-irm-15-2")

    def test_a_codex_conversation_is_named_from_its_own_model_id(self):
        at = calendar.timegm((2026, 11, 15, 12, 0, 0))
        # Codex on Default: gpt-6-astra at xhigh
        owner, mine = self.orchestrator("codex", agent_names.setting_text("", "codex"), Client(CODEX_LIST, "gpt-6.1-sol"))
        mine._set_up(agents.KNOWN["codex"], "", "xhigh", None, owner.pick_for("codex", agent_names.setting_text("", "codex")))
        self.assertEqual((mine.full_model, mine.effort_set), ("gpt-6-astra", "xhigh"))
        self.assertEqual(agent_names.code_name(mine.full_model, mine.effort_set, time.gmtime(at)),
                         "gpt-6-astra-xhigh-irm-15-1")
        # a model with a dot in its id has a hyphen in the name, and is shown by its class
        sol = agent_names.setting_text("gpt-6.1-sol", "codex", "high")
        owner, mine = self.orchestrator("codex", sol, Client(CODEX_LIST, "gpt-6-astra"))
        mine._set_up(agents.KNOWN["codex"], "", "high", None, owner.pick_for("codex", sol))
        name = agent_names.code_name(mine.full_model, mine.effort_set, time.gmtime(at))
        self.assertEqual((mine.full_model, name, agent_names.shown_name(name)),
                         ("gpt-6.1-sol", "gpt-6-1-sol-high-irm-15-1", "sol-15-1"))

    def test_a_running_agent_whose_list_lacks_the_pick_is_ended_for_the_next_card(self):
        owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(FAKE_AGENT.NO_CATALOG, "opus"))
        ended = []
        owner.moved_off = lambda orchestrator, asked: ended.append(asked) or True
        mine._nothing_running = lambda: True
        self.assertFalse(mine._follow())
        self.assertEqual((ended, mine.client.sets), (["Fable 5.2"], []))
        # one opened naming it is switched in place; one that lists it under its short id too
        for listed, named in ((FAKE_AGENT.NO_CATALOG, "claude-fable-5-2"), (FAKE_AGENT.CATALOG, None)):
            owner, mine = self.orchestrator("claude", "claude-fable-5-2", Client(listed + ([{
                "value": "claude-fable-5-2", "name": "Fable 5.2"}] if named else []), "opus"))
            mine._named = named
            self.assertTrue(mine._follow())
            self.assertEqual(mine.client.sets[0], ("model", named or "fable"))

    def test_a_change_waits_while_a_turn_is_open_and_then_switches_in_place(self):
        owner, mine = self.orchestrator("claude", "claude-sonnet-5-5",
                                        Client(CLAUDE_LIST, "opus", efforts=("low", "high"), turns=1))
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets, [])                       # the open turn is not touched
        mine.client.turns = 0
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets, [("model", "sonnet")])    # sonnet offers no xhigh here: its own stays
        entry = owner.record.get("demo")
        # the code name's model part follows the switch, its date part stays, and the new name is kept in the names
        self.assertEqual((entry["model"], entry["follows"], entry["name"], entry["effort"]),
                         ("Sonnet 5.5", "claude-sonnet-5-5", "claude-sonnet-5-5-default-irm-15-1", None))
        self.assertEqual((entry["model_id"], mine.model_id), ("sonnet", "sonnet"))   # the row's id, kept with its name
        self.assertEqual((mine.name, entry["names"]),
                         ("claude-sonnet-5-5-default-irm-15-1", ["claude-sonnet-5-5-default-irm-15-1"]))
        self.assertEqual(mine.word, "sonnet")
        self.assertTrue(mine._follow())                              # taken: nothing more to do
        self.assertEqual(len(mine.client.sets), 1)

    def test_a_switch_records_the_new_rows_id_beside_its_name(self):
        owner, mine = self.orchestrator("claude", "claude-fable-5-2",
                                        Client(FAKE_AGENT.CATALOG, "opus", efforts=("low", "high", "xhigh", "max")))
        with knows_fable():
            self.assertTrue(mine._follow())
        entry = owner.record.get("demo")
        self.assertEqual((entry["model"], entry["model_id"], mine.model_id), ("Fable 5.2", "fable", "fable"))

    def test_default_after_a_pick_switches_back_to_facilitators_default(self):
        owner, mine = self.orchestrator("claude", "", Client(CLAUDE_LIST, "haiku"), follows="claude-haiku-5-5")
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets, [("model", "opus"), ("thought_level", "xhigh")])
        self.assertEqual(owner.record.get("demo")["follows"], "")


    def test_an_effort_picked_is_set_in_place_of_xhigh(self):
        text = agent_names.setting_text("", "", "low")
        owner, mine = self.orchestrator("claude", text, Client(CLAUDE_LIST, "default"))
        effort = mine._effort(agents.KNOWN["claude"], text, owner.pick_for("claude", text))
        self.assertEqual(effort, "low")
        self.assertEqual(mine._set_up(agents.KNOWN["claude"], "", effort, None, None)[:2], ("Opus 5.5", "low"))
        self.assertEqual(mine.client.sets, [("model", "opus"), ("thought_level", "low")])
        # none picked: the entry's own xhigh, as before
        owner, mine = self.orchestrator("claude", "", Client(CLAUDE_LIST, "default"))
        self.assertEqual(mine._effort(agents.KNOWN["claude"], "", None), "xhigh")

    def test_an_effort_the_model_does_not_accept_is_default(self):
        # Max is named for GPT-6 Luna alone of the Codex models (agent_names.EFFORT_LEVELS)
        text = agent_names.setting_text("", "codex", "max")
        owner, mine = self.orchestrator("codex", text, Client(CODEX_LIST, "gpt-6.1-sol"))
        self.assertEqual(mine._effort(agents.KNOWN["codex"], text, owner.pick_for("codex", text)), "xhigh")
        sol = agent_names.setting_text("gpt-6.1-sol", "codex", "max")
        self.assertEqual(mine._effort(agents.KNOWN["codex"], sol, owner.pick_for("codex", sol)), "xhigh")
        luna = agent_names.setting_text("gpt-6-luna", "codex", "max")
        self.assertEqual(mine._effort(agents.KNOWN["codex"], luna, owner.pick_for("codex", luna)), "max")
        # and one the agent itself does not offer keeps its own, with a line in the log, as it did
        owner, mine = self.orchestrator("codex", luna, Client(CODEX_LIST + [{"value": "gpt-6-luna", "name": "6 Luna"}],
                                                              "gpt-6.1-sol", efforts=("low", "high")))
        mine._set_up(agents.KNOWN["codex"], "", "max", None, owner.pick_for("codex", luna))
        self.assertEqual(owner.notes, ["the model offers no max effort, so its own default stays (lane demo)"])

    def test_a_change_of_the_effort_alone_sets_it_again_and_takes_the_next_number_of_the_class(self):
        text = agent_names.setting_text("", "", "high")
        owner, mine = self.orchestrator("claude", text, Client(CLAUDE_LIST, "opus"))
        owner.record.update("demo", names=["claude-opus-5-5-xhigh-irm-15-1"])   # given at the start, as the operator does
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets, [("model", "opus"), ("thought_level", "high")])
        entry = owner.record.get("demo")
        # the effort is in the name, so it is a new name: the next number of the class that day, so the shown names
        # (opus-15-1, opus-15-2) stay apart
        self.assertEqual((entry["effort"], entry["follows"], entry["name"]),
                         ("high", text, "claude-opus-5-5-high-irm-15-2"))
        self.assertEqual((mine.name, entry["names"], agent_names.shown_name(mine.name)),
                         ("claude-opus-5-5-high-irm-15-2",
                          ["claude-opus-5-5-xhigh-irm-15-1", "claude-opus-5-5-high-irm-15-2"], "opus-15-2"))
        self.assertTrue(mine._follow())                                   # taken: nothing more to do
        self.assertEqual(len(mine.client.sets), 2)
        # and back to Default: xhigh, not the level that was recorded, under the next free number
        owner.setting = ""
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets[2:], [("model", "opus"), ("thought_level", "xhigh")])
        self.assertEqual((owner.record.get("demo")["effort"], owner.record.get("demo")["follows"]), ("xhigh", ""))
        self.assertEqual(mine.name, "claude-opus-5-5-xhigh-irm-15-3")

    def test_a_change_of_the_effort_alone_keeps_a_name_of_the_form_with_no_effort(self):
        text = agent_names.setting_text("", "", "high")
        owner, mine = self.orchestrator("claude", text, Client(CLAUDE_LIST, "opus"), name="opus-irm-15-1")
        self.assertTrue(mine._follow())
        entry = owner.record.get("demo")
        # the effort an older name had is not known, and its class is the same: it keeps its name
        self.assertEqual((entry["effort"], entry["follows"], entry["name"]), ("high", text, "opus-irm-15-1"))
        self.assertEqual(mine.name, "opus-irm-15-1")

    def test_a_harness_of_the_other_agent_ends_this_one_for_the_next_card(self):
        owner, mine = self.orchestrator("claude", agent_names.setting_text("", "codex"), Client(CLAUDE_LIST, "opus"))
        gone = []
        owner.switch_off = lambda orchestrator, agent: gone.append(agent) or True
        mine._nothing_running = lambda: True
        self.assertFalse(mine._follow())
        self.assertEqual((gone, mine.client.sets), (["codex"], []))
        # its own harness is no move at all but the model and effort set again
        owner, mine = self.orchestrator("claude", agent_names.setting_text("", "claude"), Client(CLAUDE_LIST, "opus"))
        owner.switch_off = lambda orchestrator, agent: self.fail("moved to " + agent)
        self.assertTrue(mine._follow())
        self.assertEqual(mine.client.sets, [("model", "opus"), ("thought_level", "xhigh")])


# -- the board's list and the operator's poll -------------------------------------------

class Board(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="agent-model-board-", dir="/tmp")).resolve()
        cls.board = ScratchBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def test_the_list_holds_the_models_of_the_agents_chosen_at_setup(self):
        status, said = self.board.call("GET", "/agent-models")
        self.assertEqual(status, 200)
        self.assertEqual(said["models"], agent_names.model_choices(["claude", "codex"]))     # setup never asked
        agents.write_chosen(self.board.data / "operator", {"claude": False, "codex": True})
        self.addCleanup((self.board.data / "operator" / "agents" / agents.CHOSEN_FILE).unlink)
        self.assertEqual(self.board.call("GET", "/agent-models")[1]["models"], agent_names.model_choices(["codex"]))

    def test_the_lists_are_the_same_for_a_three_key_record(self):
        record = self.board.data / "operator" / "agents" / agents.CHOSEN_FILE
        record.parent.mkdir(parents=True, exist_ok=True)
        self.addCleanup(lambda: record.unlink() if record.exists() else None)
        for text, names in (('{"claude": true, "codex": true, "gemini": true}', ["claude", "codex"]),
                            ('{"claude": false, "codex": true, "gemini": true}', ["codex"]),
                            ('{"claude": true, "codex": false, "gemini": "yes"}', ["claude"])):
            record.write_text(text)
            status, said = self.board.call("GET", "/agent-models")
            self.assertEqual(status, 200)
            self.assertEqual(said, agent_names.choices(names), text)
            self.assertNotIn("gemini", json.dumps(said).lower())

    def test_the_lists_hold_the_harnesses_and_efforts_with_the_models(self):
        status, said = self.board.call("GET", "/agent-models")
        self.assertEqual(status, 200)
        self.assertEqual(said, agent_names.choices(["claude", "codex"]))     # setup never asked
        self.assertEqual([h["name"] for h in said["harnesses"]], ["Default", "Claude Code", "Codex"])
        self.assertEqual(said["first"], "claude")
        self.assertEqual([e["name"] for e in said["efforts"]["claude-opus-5-5"]],
                         ["Default", "Low", "Medium", "High", "Extra high", "Max"])
        self.assertEqual([e["name"] for e in said["efforts"]["gpt-6.1-sol"]],
                         ["Default", "Low", "Medium", "High", "Extra high"])
        agents.write_chosen(self.board.data / "operator", {"claude": False, "codex": True})
        self.addCleanup((self.board.data / "operator" / "agents" / agents.CHOSEN_FILE).unlink)
        only = self.board.call("GET", "/agent-models")[1]
        self.assertEqual(only, agent_names.choices(["codex"]))
        self.assertEqual(([h["name"] for h in only["harnesses"]], only["first"]), (["Default", "Codex"], "codex"))

    def test_the_setting_is_kept_as_a_board_setting(self):
        status, said = self.board.call("POST", "/settings", json.dumps({"agentmodel": "gpt-6-astra"}), page=True)
        self.assertEqual((status, said["values"]["agentmodel"]), (200, "gpt-6-astra"))
        status, said = self.board.call("POST", "/settings", json.dumps({"agentmodel": None}), page=True)
        self.assertNotIn("agentmodel", said["values"])

    def test_the_harness_and_the_effort_are_kept_as_board_settings_too(self):
        picks = {"agentharness": "codex", "agentmodel": "gpt-6-luna", "agenteffort": "max"}
        status, said = self.board.call("POST", "/settings", json.dumps(picks), page=True)
        self.assertEqual((status, {k: said["values"].get(k) for k in picks}), (200, picks))
        self.assertEqual(self.board.call("GET", "/settings", page=True)[1]["values"]["agentharness"], "codex")
        status, said = self.board.call("POST", "/settings", json.dumps(dict.fromkeys(picks)), page=True)
        self.assertEqual(status, 200)
        self.assertFalse(set(picks) & set(said["values"]))


class BoardPin(unittest.TestCase):
    """The board's list on its own copy's pin, moved in the copy alone."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="agent-model-pin-", dir="/tmp")).resolve()
        cls.board = ScratchBoard(cls.root)
        assert cls.board.port != 8877
        cls.lock = cls.board.outer / "app" / "agent_operator" / "agents" / "claude" / "package-lock.json"
        try:
            cls.board.start()
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def pin(self, version):
        was = self.lock.read_text()
        self.addCleanup(self.lock.write_text, was)
        lock = json.loads(was)
        lock["packages"][SDK]["version"] = version
        self.lock.write_text(json.dumps(lock))

    def names(self):
        status, said = self.board.call("GET", "/agent-models")
        self.assertEqual(status, 200)
        return [m["name"] for m in said["models"]]

    def test_fable_5_2_is_offered_only_on_a_pin_that_knows_it(self):
        self.pin("0.3.318")
        self.assertNotIn("Fable 5.2", self.names())
        self.pin(FABLE_PIN)
        self.assertEqual(self.names()[:3], ["Default", "Fable 5.2", "Opus 5.5"])

    def test_a_saved_model_no_longer_offered_is_kept_and_listed_as_nothing(self):
        self.pin(FABLE_PIN)
        status, said = self.board.call("POST", "/settings", json.dumps({"agentmodel": "claude-fable-5-2"}), page=True)
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"agentmodel": None}), page=True)
        self.assertEqual((status, said["values"]["agentmodel"]), (200, "claude-fable-5-2"))
        self.pin("0.3.318")
        # the page shows its list's first entry, Default, for a value the list does not hold
        self.assertNotIn("claude-fable-5-2", [m["value"] for m in self.board.call("GET", "/agent-models")[1]["models"]])
        self.assertEqual(self.board.call("GET", "/settings")[1]["values"]["agentmodel"], "claude-fable-5-2")


class WhoChooses(unittest.TestCase):
    """Who may save the setting, on the board with its lock on: the board's
    window and the signed-in phone, never an agent's call with the board's key."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="agent-model-who-", dir="/tmp")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
        except BaseException:
            cls.tearDownClass()
            raise
        finally:
            os.environ.pop("FACILITATOR_TEST_LOCK", None)

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def values(self):
        status, said = self.board.call("GET", "/settings", page=True)
        self.assertEqual(status, 200)
        return said["values"]

    def save(self, changes):
        """changes saved as the board's window saves them, put back afterwards."""
        status, said = self.board.call("POST", "/settings", json.dumps(changes), page=True)
        self.assertEqual(status, 200, said)
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps(dict.fromkeys(changes)), page=True)

    def test_an_agents_call_naming_the_model_is_refused_and_changes_nothing(self):
        self.save({"agentmodel": "claude-opus-5-5"})
        before = self.values()
        for changes in ({"agentmodel": "claude-haiku-5-5"}, {"agentmodel": None},
                        {"agentmodel": "claude-haiku-5-5", "expletives": "1"}):
            with self.subTest(changes=changes):
                status, said = self.board.call("POST", "/settings", json.dumps(changes))
                self.assertEqual(status, 403, said)
                self.assertEqual(said["error"], "the board's pages choose the agent model, not an agent")
                self.assertEqual(self.values(), before)

    def test_an_agents_call_naming_the_harness_or_the_effort_is_refused_and_changes_nothing(self):
        self.save({"agentharness": "claude", "agenteffort": "low"})
        before = self.values()
        for changes in ({"agentharness": "codex"}, {"agenteffort": None}, {"agenteffort": "max", "expletives": "1"}):
            with self.subTest(changes=changes):
                status, said = self.board.call("POST", "/settings", json.dumps(changes))
                self.assertEqual(status, 403, said)
                self.assertEqual(said["error"], "the board's pages choose the agent model, not an agent")
                self.assertEqual(self.values(), before)

    def test_an_agents_call_without_the_model_is_kept_as_before(self):
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"expletives": None}), page=True)
        status, said = self.board.call("POST", "/settings", json.dumps({"expletives": "1"}))
        self.assertEqual((status, said["values"].get("expletives")), (200, "1"))
        self.assertEqual(self.values().get("expletives"), "1")

    def test_the_signed_in_phone_saves_the_model(self):
        import bridge_auth
        auth = self.board.data / "bridge-auth.json"
        with mock.patch.object(bridge_auth, "AUTH_FILE", auth), \
                mock.patch.object(bridge_auth, "LOCK_FILE", auth.with_suffix(".lock")):
            bridge_auth.set_password("Fixture-Bridge-7")
            verdict, token = bridge_auth.login("Fixture-Bridge-7")
        self.assertEqual(verdict, "ok")
        self.addCleanup(self.board.call, "POST", "/settings", json.dumps({"agentmodel": None}), page=True)
        phone = "http://127.0.0.1:%d" % (self.board.port + 1)
        request = urllib.request.Request(phone + "/settings", method="POST",
                                         data=json.dumps({"agentmodel": "claude-fable-5-2"}).encode(),
                                         headers={"Cookie": "%s=%s" % (bridge_auth.COOKIE, token),
                                                  "Origin": phone, "Sec-Fetch-Site": "same-origin"})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=30) as r:
            self.assertEqual((r.status, json.load(r)["values"]["agentmodel"]), (200, "claude-fable-5-2"))
        self.assertEqual(self.values()["agentmodel"], "claude-fable-5-2")


# -- the operator itself, against the board -------------------------------------------

class Operator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="agent-model-operator-", dir="/tmp")).resolve()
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
            agents.write_chosen(cls.folder, {"claude": True, "codex": True})
            cls.prompts = {"claude": cls.root / "claude-prompts.log", "codex": cls.root / "codex-prompts.log"}
            cls.table = {
                "claude": {"label": "Claude Code", "program": sys.executable, "args": [FAKE], "model": "Opus 5.5",
                           "model_alias": "opus", "effort": "xhigh", "pick_env": agents.KNOWN["claude"]["pick_env"],
                           "start_env": agents.KNOWN["claude"]["start_env"],
                           "env": {"FAKE_ACP_MODELS": "named", "FAKE_ACP_PROMPTS": str(cls.prompts["claude"])}},
                "codex": {"label": "Codex", "program": sys.executable, "args": [FAKE], "model": "gpt-6-astra",
                          "effort": "xhigh",
                          "env": {"FAKE_ACP_MODELS": "codex", "FAKE_ACP_PROMPTS": str(cls.prompts["codex"])}}}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append)
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                           cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.lanes.setting is not None, 30), "the operator heard no poll answer"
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

    # -- helpers
    def pick(self, value):
        """The setting saved as Settings saves it, and heard by the operator."""
        status, said = self.board.call("POST", "/settings", json.dumps({"agentmodel": value}), page=True)
        self.assertEqual(status, 200, said)
        heard = value if agent_names.picked(value) is not None else ""
        self.assertTrue(until(lambda: self.lanes.setting == heard, 20), self.notes[-5:])

    def pick_all(self, model=None, harness=None, effort=None):
        """The three picks saved as Settings saves them, together, and heard by the operator; with none
        given, the way they stand when nothing is picked (a test that picks one puts them back after)."""
        picks = {"agentmodel": model, "agentharness": harness, "agenteffort": effort}
        status, said = self.board.call("POST", "/settings", json.dumps(picks), page=True)
        self.assertEqual(status, 200, said)
        heard = agent_names.setting_text(model, harness, effort)
        self.assertTrue(until(lambda: self.lanes.setting == heard, 20), (heard, self.lanes.setting, self.notes[-5:]))

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir()
        self.assertEqual(self.board.call("POST", "/trust", str(folder), page=True)[0], 200)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        self.addCleanup(self.stop_quietly, made["id"])
        return made["id"]

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    # why the old agent wrote no handoff doc for a switch here (its stand-in writes no file), which the other agent's
    # first reply ends with, in one plain line
    NO_DOC = lanes.cards.no_doc_line("no file was written at the path its turn named")

    def answered(self, lane, title, line=None):
        """A card the agent answers, with line (if any) ending its reply."""
        card = self.board.new_card(lane, title)
        self.board.say(card, "words of " + title)
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40),
                         "ECHO: words of " + title + ("\n\n" + line if line else ""), self.notes[-8:])
        return card

    def model_seen(self, agent, card):
        """The model the agent was on when the card was handed to it."""
        return self.seen(agent, card).get("model")

    def seen(self, agent, card):
        """What the agent was set to (model, mode, effort) when the card was handed to it."""
        path = self.prompts[agent]
        lines = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        return next((line for line in lines if "Card %s:" % card in line["prompt"]), {})

    def entry(self, lane):
        return self.lanes.record.get(lane) or {}

    def use_env(self, agent, **env):
        """The agent's program is started with these too, for this test alone."""
        was = dict(self.table[agent]["env"])
        self.table[agent]["env"] = {**was, **env}
        self.addCleanup(self.table[agent].__setitem__, "env", was)

    def count(self, said):
        """How many lines of the operator's log hold said."""
        return len([n for n in list(self.notes) if said in n])

    def models_set(self, path):
        """The models the agent was asked to switch to, in order (FAKE_ACP_SETTINGS)."""
        lines = [json.loads(line)["set"] for line in path.read_text().splitlines()] if path.exists() else []
        return [value for what, value in lines if what == "model"]

    # -- the tests
    def test_a_change_takes_hold_from_the_next_card_in_the_same_conversation(self):
        self.pick(None)
        lane = self.lane("switch")
        first = self.answered(lane, "First")
        before = self.entry(lane)
        self.assertEqual((self.model_seen("claude", first), self.board.card(first)["agent"], before["model"],
                          before["effort"], before["follows"]), ("opus", before["name"], "Opus 5.5", "xhigh", ""))
        self.pick("claude-haiku-5-5")
        # taken at once with nothing open: no card is needed for it
        self.assertTrue(until(lambda: self.entry(lane).get("follows") == "claude-haiku-5-5", 20), self.notes[-5:])
        second = self.answered(lane, "Second")
        after = self.entry(lane)
        self.assertEqual((self.model_seen("claude", second), self.board.card(second)["agent"], after["model"]),
                         ("haiku", after["name"], "Haiku 5.5"))
        self.assertEqual((after["agent"], after["session"], after["started"]),
                         (before["agent"], before["session"], before["started"]))
        day = agent_names.date_of(before["name"])
        self.assertEqual(before["name"], "claude-opus-5-5-xhigh-%s-1" % day)
        # the model id and effort of the new model, the same day, the first number of its class (Haiku lists no effort)
        self.assertEqual(after["name"], "claude-haiku-5-5-default-%s-1" % day)
        self.assertEqual(agent_names.shown_name(after["name"]), "haiku-%s-1" % day[-2:])
        self.assertEqual(after["names"], before["names"] + [after["name"]])
        self.assertEqual(self.board.card(first)["agent"], before["name"])       # an earlier ticket keeps its own
        # the next card tells the agent its new name once
        said = self.seen("claude", second)["prompt"]
        self.assertTrue(said.startswith("Your code name is now %s (shown to the person as haiku-%s-1), since this "
                                        "conversation's model or effort changed: it runs on Haiku 5.5 now. A worker "
                                        "you start now is named %s/claude-haiku-5-5-xhigh-%s-1 (haiku-%s-1/haiku-%s-1 "
                                        "to the person), its number among the workers you started: count from 1, "
                                        "never reuse a number, and carry on from the highest number used that day"
                                        % (after["name"], day[-2:], after["name"], day, day[-2:], day[-2:])), said)
        self.assertIn("\n\nCard %s: Second" % second, said)
        # this agent's table entry names no cheaper model: the line it was told, and keeps, says so
        self.assertEqual(after["told"], {"name": after["name"], "day": before["told"]["day"],
                                         "cheaper": lanes.CHEAPER_NONE})
        self.assertNotIn(lanes.CHEAPER_NONE, said)
        third = self.answered(lane, "Third")
        self.assertTrue(self.seen("claude", third)["prompt"].startswith("Card %s:" % third))

    def test_a_pick_of_the_other_agent_ends_this_one_and_the_next_card_starts_that_one(self):
        self.pick(None)
        lane = self.lane("other")
        first = self.answered(lane, "First")
        self.assertEqual(self.entry(lane)["agent"], "claude")
        before_name = self.entry(lane)["name"]
        self.pick("gpt-6-astra")
        self.assertTrue(until(lambda: lane not in self.lanes.running(), 20), self.notes[-5:])
        self.assertEqual(self.entry(lane)["state"], "off")
        second = self.answered(lane, "Second", self.NO_DOC)
        after = self.entry(lane)
        self.assertEqual((after["agent"], after["model"], after["follows"], after["effort"]),
                         ("codex", "6 Astra", "gpt-6-astra", "xhigh"))
        self.assertEqual((self.model_seen("codex", second), self.board.card(second)["agent"]), ("gpt-6-astra", after["name"]))
        self.assertIsNone(self.model_seen("codex", first))
        # a new conversation, so a new name with the other agent's class, and the project's names keep both
        self.assertRegex(after["name"], r"^gpt-6-astra-xhigh-[0-9a-z]{3}-\d{2}-[1-9]$")
        self.assertRegex(agent_names.shown_name(after["name"]), r"^astra-\d{2}-[1-9]$")
        self.assertEqual(after["names"], [before_name, after["name"]])

    def test_a_picked_model_reaches_the_agents_start(self):
        self.pick("claude-haiku-5-5")
        lane = self.lane("start")
        card = self.answered(lane, "First")
        entry = self.entry(lane)
        self.assertEqual((entry["agent"], entry["model"], entry["follows"]), ("claude", "Haiku 5.5", "claude-haiku-5-5"))
        self.assertEqual((self.model_seen("claude", card), self.board.card(card)["agent"]), ("haiku", entry["name"]))

    def test_a_picked_codex_model_starts_codex_though_claude_code_comes_first(self):
        self.pick("gpt-6.1-sol")
        lane = self.lane("codex-first")
        card = self.answered(lane, "First")
        self.assertEqual(self.entry(lane)["agent"], "codex")
        self.assertEqual((self.model_seen("codex", card), self.board.card(card)["agent"]),
                         ("gpt-6.1-sol", self.entry(lane)["name"]))

    def test_a_harness_picked_with_default_for_its_model_starts_that_agent_on_its_default_model(self):
        self.addCleanup(self.pick_all)
        self.pick_all(harness="codex")
        # one harness for the board: every project's agent is Codex, on Codex's own default model at xhigh
        for name in ("harness-a", "harness-b"):
            lane = self.lane(name)
            card = self.answered(lane, "First")
            entry = self.entry(lane)
            self.assertEqual((entry["agent"], entry["model"], entry["effort"], entry["follows"]),
                             ("codex", "6 Astra", "xhigh", "|codex|"), name)
            self.assertEqual((self.model_seen("codex", card), self.board.card(card)["agent"]),
                             ("gpt-6-astra", entry["name"]), name)

    def test_a_harness_picked_takes_a_model_of_the_other_harness_as_default(self):
        self.addCleanup(self.pick_all)
        self.pick_all(model="claude-haiku-5-5", harness="codex")
        lane = self.lane("harness-wins")
        card = self.answered(lane, "First")
        entry = self.entry(lane)
        self.assertEqual((entry["agent"], entry["model"]), ("codex", "6 Astra"))
        self.assertEqual(self.model_seen("codex", card), "gpt-6-astra")

    def test_a_harness_and_model_of_it_start_that_agent_on_that_model_at_the_effort_picked(self):
        self.addCleanup(self.pick_all)
        self.pick_all(model="gpt-6.1-sol", harness="codex", effort="low")
        lane = self.lane("harness-model-effort")
        card = self.answered(lane, "First")
        entry = self.entry(lane)
        self.assertEqual((entry["agent"], entry["model"], entry["effort"], entry["follows"]),
                         ("codex", "6.1 Sol", "low", "gpt-6.1-sol|codex|low"))
        seen = self.seen("codex", card)
        self.assertEqual((seen["model"], seen["effort"]), ("gpt-6.1-sol", "low"))

    def test_changing_the_harness_moves_a_project_as_picking_a_model_of_the_other_agent_does(self):
        self.addCleanup(self.pick_all)
        self.pick_all()
        lane = self.lane("harness-moves")
        self.answered(lane, "First")
        self.assertEqual(self.entry(lane)["agent"], "claude")
        self.pick_all(harness="codex")
        self.assertTrue(until(lambda: lane not in self.lanes.running(), 20), self.notes[-5:])
        self.assertEqual(self.entry(lane)["state"], "off")
        second = self.answered(lane, "Second", self.NO_DOC)
        after = self.entry(lane)
        self.assertEqual((after["agent"], after["model"], after["follows"]), ("codex", "6 Astra", "|codex|"))
        self.assertEqual(self.model_seen("codex", second), "gpt-6-astra")

    def test_an_effort_picked_reaches_the_agent_and_a_change_takes_hold_from_the_next_card(self):
        self.addCleanup(self.pick_all)
        self.pick_all(effort="low")
        lane = self.lane("effort-picked")
        first = self.answered(lane, "First")
        before = self.entry(lane)
        self.assertEqual((before["agent"], before["effort"], before["follows"]), ("claude", "low", "||low"))
        self.assertEqual((self.seen("claude", first)["model"], self.seen("claude", first)["effort"]), ("opus", "low"))
        self.pick_all(effort="high")
        self.assertTrue(until(lambda: self.entry(lane).get("follows") == "||high", 20), self.notes[-5:])
        second = self.answered(lane, "Second")
        after = self.entry(lane)
        self.assertEqual((after["session"], after["started"], after["effort"]), (before["session"], before["started"], "high"))
        self.assertEqual(self.seen("claude", second)["effort"], "high")
        # Default is xhigh, not the level that was kept
        self.pick_all()
        self.assertTrue(until(lambda: self.entry(lane).get("follows") == "", 20), self.notes[-5:])
        third = self.answered(lane, "Third")
        self.assertEqual((self.seen("claude", third)["effort"], self.entry(lane)["effort"]), ("xhigh", "xhigh"))

    def test_an_effort_the_model_does_not_accept_is_not_set(self):
        # Max is not a level of GPT-6 Astra, Codex's default (the fake agent would take it)
        self.addCleanup(self.pick_all)
        self.pick_all(harness="codex", effort="max")
        lane = self.lane("effort-refused")
        card = self.answered(lane, "First")
        self.assertEqual((self.entry(lane)["agent"], self.seen("codex", card)["effort"]), ("codex", "xhigh"))

    def test_fable_5_2_runs_at_xhigh_where_the_agent_lists_it_and_a_pick_up_takes_the_setting(self):
        # the Claude agent's list with its model catalog on; the agent goes off, then Fable 5.2 is picked
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_WAY="resume")
        self.pick(None)
        lane = self.lane("fable-listed")
        first = self.answered(lane, "First")
        before = self.entry(lane)
        self.assertEqual((self.model_seen("claude", first), before["model"], before["follows"]), ("opus", "Opus 5.5", ""))
        self.lanes.stop(lane)
        self.pick("claude-fable-5-2")
        second = self.answered(lane, "Second")
        after = self.entry(lane)
        self.assertEqual((after["session"], after["state"], after["model"], after["effort"], after["follows"]),
                         (before["session"], "running", "Fable 5.2", "xhigh", "claude-fable-5-2"))
        self.assertEqual(after["name"], "claude-fable-5-2-xhigh-%s-1" % agent_names.date_of(before["name"]))
        seen = self.seen("claude", second)
        self.assertEqual((seen["model"], seen["effort"], seen["mode"], self.board.card(second)["agent"]),
                         ("fable", "xhigh", "auto", after["name"]))
        self.assertEqual(self.count("picked an agent's conversation up again (claude, lane %s," % lane), 1)

    def test_fable_5_2_runs_by_its_id_where_the_agents_own_list_leaves_it_out(self):
        # the Claude agent's list with its model catalog off: Fable 5.1 and no Fable 5.2 of its own
        settings = self.root / "by-id-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="no-catalog", FAKE_ACP_WAY="resume", FAKE_ACP_SETTINGS=str(settings))
        failed = self.count("an agent failed")
        self.pick(None)
        lane = self.lane("fable-by-id")
        first = self.answered(lane, "First")
        before = self.entry(lane)
        self.assertEqual(self.model_seen("claude", first), "opus")
        # the agent runs, opened naming no model: it is ended, with nothing posted and nothing failed
        self.pick("claude-fable-5-2")
        self.assertTrue(until(lambda: self.entry(lane).get("state") == "off", 20), self.notes[-5:])
        self.assertEqual(self.count("ended an agent (claude, lane %s), as the agent model setting asks for Fable 5.2"
                                    % lane), 1)
        # the next card picks the same conversation up opened naming it, and it runs by its id at xhigh
        second = self.answered(lane, "Second")
        after = self.entry(lane)
        self.assertEqual((after["session"], after["state"], after["model"], after["effort"], after["follows"]),
                         (before["session"], "running", "Fable 5.2", "xhigh", "claude-fable-5-2"))
        self.assertEqual(after["name"], "claude-fable-5-2-xhigh-%s-1" % agent_names.date_of(before["name"]))
        seen = self.seen("claude", second)
        self.assertEqual((seen["model"], seen["effort"], seen["mode"], self.board.card(second)["agent"]),
                         ("claude-fable-5-2", "xhigh", "auto", after["name"]))
        # a new conversation is opened naming it as well
        other = self.lane("fable-by-id-new")
        card = self.answered(other, "First")
        self.assertEqual((self.model_seen("claude", card), self.entry(other)["model"], self.entry(other)["effort"]),
                         ("claude-fable-5-2", "Fable 5.2", "xhigh"))
        self.assertNotIn("claude-fable-5-1[1m]", self.models_set(settings), "Fable 5.1 was set in its place")
        self.assertEqual(self.count("an agent failed"), failed)

    def test_a_model_the_agent_refuses_answers_one_card_and_waits_for_a_newer_message(self):
        # Claude Code lists the model it is told of, and refuses it, as for an account without it
        settings = self.root / "refused-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="no-catalog", FAKE_ACP_WAY="resume", FAKE_ACP_SETTINGS=str(settings),
                     FAKE_ACP_REFUSE_MODEL="claude-fable-5-2")
        self.pick(None)
        lane = self.lane("fable-refused")
        first = self.answered(lane, "First")
        session = self.entry(lane)["session"]
        self.pick("claude-fable-5-2")
        self.assertTrue(until(lambda: self.entry(lane).get("state") == "off", 20), self.notes[-5:])
        # the next message: its pick-up is refused, and that card is answered once with why
        card = self.board.new_card(lane, "Second")
        self.board.say(card, "words of Second")
        reply = until(lambda: self.board.card(card).get("reply"), 40)
        why = "the agent refused: Fable 5.2 isn't available for your account yet. Switch to a different model."
        self.assertEqual(reply, cards.plain(cards.START_STOPPED % ("Claude Code", why)) + "\n\n" + cards.START_AGAIN)
        self.assertFalse(self.board.card(card).get("agent"), "the reply was credited to an agent")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        refused = "did not start an agent (lane %s)" % lane
        picked_up = "picked an agent's conversation up again (claude, lane %s," % lane
        self.assertEqual((self.count(refused), self.count(picked_up)), (1, 0))
        time.sleep(12)          # past the board's next answers: nothing newer came, so nothing more is tried
        self.assertEqual((self.count(refused), self.count(picked_up)), (1, 0))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["session"], entry["model"], entry["follows"]),
                         ("failed", session, "Opus 5.5", ""))
        self.assertEqual(set(self.models_set(settings)), {"opus"}, "another model was set")
        # back on Default, a newer message picks the same conversation up on Opus 5.5
        self.pick(None)
        self.board.say(card, "and now")
        self.assertEqual(until(lambda: (lambda r: r if r and r != reply else None)(self.board.card(card).get("reply")),
                               40), "ECHO: and now")
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["session"], entry["model"]), ("running", session, "Opus 5.5"))
        self.assertEqual(self.model_seen("claude", card), "opus")
        self.assertEqual(self.board.card(first)["agent"], entry["name"])

    def test_an_unknown_saved_value_is_default(self):
        self.pick("claude-made-up-9")
        lane = self.lane("unknown")
        card = self.answered(lane, "First")
        self.assertEqual((self.entry(lane)["agent"], self.entry(lane)["follows"]), ("claude", ""))
        self.assertEqual(self.model_seen("claude", card), "opus")


    def test_a_saved_model_the_boards_pin_does_not_know_goes_to_the_operator_as_default(self):
        # the board's copy is on the pin as it stands (Claude Code 2.1.318), the operator is
        # told Fable 5.2 is known: the board alone turns the pick to Default
        if agent_names.picked("claude-fable-5-2") is not None:
            self.skipTest("the pinned Claude Code knows Fable 5.2 now")
        self.pick("claude-haiku-5-5")
        with knows_fable():
            status, _ = self.board.call("POST", "/settings", json.dumps({"agentmodel": "claude-fable-5-2"}), page=True)
            self.assertEqual(status, 200)
            self.assertTrue(until(lambda: self.lanes.setting == "", 20), self.notes[-5:])
            lane = self.lane("not-offered")
            card = self.answered(lane, "First")
        self.assertEqual((self.entry(lane)["follows"], self.model_seen("claude", card)), ("", "opus"))
    # -- the program starts on the model the session is to be set up on (start_env)
    def opened_log(self, path):
        """What the scripted agent reported at each session it opened (FAKE_ACP_OPENED_LOG)."""
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def without_start_model(self):
        """The agent's table with no start_env, which is how the operator started it before."""
        return mock.patch.dict(self.table["claude"], {"start_env": None})

    def test_a_new_conversation_starts_on_the_default_model_and_is_not_switched_through_the_persons(self):
        # the person's own Claude Code settings name haiku: the program is told the model it is set up on
        opened, settings, seen_env = self.root / "s1-opened.log", self.root / "s1-settings.log", self.root / "s1-env.json"
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_PERSON_MODEL="haiku",
                     FAKE_ACP_OPENED_LOG=str(opened), FAKE_ACP_SETTINGS=str(settings), FAKE_ACP_ENV_FILE=str(seen_env))
        self.pick(None)
        lane = self.lane("start-default")
        card = self.answered(lane, "First")
        self.assertEqual(self.opened_log(opened), [{"opened": "new", "model": "opus"}])
        self.assertEqual(json.loads(seen_env.read_text()).get("ANTHROPIC_MODEL"), "opus")
        self.assertEqual((self.models_set(settings), self.model_seen("claude", card)), (["opus"], "opus"))
        # before: no variable, so the session began on the person's model and was switched off it
        with self.without_start_model():
            other = self.lane("start-default-before")
            before = self.answered(other, "First")
        self.assertEqual(self.opened_log(opened)[-1], {"opened": "new", "model": "haiku"})
        self.assertNotIn("ANTHROPIC_MODEL", json.loads(seen_env.read_text()))
        self.assertEqual(self.model_seen("claude", before), "opus")

    def test_a_pick_up_is_not_switched_through_the_persons_model_either(self):
        opened, settings = self.root / "s2-opened.log", self.root / "s2-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_WAY="resume", FAKE_ACP_PERSON_MODEL="haiku",
                     FAKE_ACP_OPENED_LOG=str(opened), FAKE_ACP_SETTINGS=str(settings))
        self.pick(None)
        lane = self.lane("start-pick-up")
        self.answered(lane, "First")
        session = self.entry(lane)["session"]
        self.lanes.stop(lane)
        second = self.answered(lane, "Second")
        self.assertEqual((self.entry(lane)["session"], self.model_seen("claude", second)), (session, "opus"))
        self.assertEqual(self.opened_log(opened), [{"opened": "new", "model": "opus"},
                                                   {"opened": "resume", "model": "opus"}])
        self.assertEqual(set(self.models_set(settings)), {"opus"}, "the person's model was set")
        # before: the program re-asserted the person's model on the pick-up, and the operator set it back
        settings.unlink()
        with self.without_start_model():
            other = self.lane("start-pick-up-before")
            self.answered(other, "First")
            self.lanes.stop(other)
            self.answered(other, "Second")
        self.assertIn("haiku", self.models_set(settings))

    def test_a_pick_starts_the_program_on_the_picked_model_and_a_pick_up_on_the_recorded_one(self):
        opened, settings, seen_env = self.root / "s3-opened.log", self.root / "s3-settings.log", self.root / "s3-env.json"
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_WAY="resume", FAKE_ACP_PERSON_MODEL="opus",
                     FAKE_ACP_OPENED_LOG=str(opened), FAKE_ACP_SETTINGS=str(settings), FAKE_ACP_ENV_FILE=str(seen_env))
        self.addCleanup(self.pick, None)
        self.pick("claude-haiku-5-5")
        lane = self.lane("start-pick")
        self.answered(lane, "First")
        self.assertEqual(json.loads(seen_env.read_text()).get("ANTHROPIC_MODEL"), "claude-haiku-5-5")
        self.lanes.stop(lane)
        second = self.answered(lane, "Second")
        self.assertEqual(self.model_seen("claude", second), "haiku")
        self.assertEqual(json.loads(seen_env.read_text()).get("ANTHROPIC_MODEL"), "claude-haiku-5-5")
        # the session lists the model it was opened naming by its id, and starts on that row
        self.assertEqual(self.opened_log(opened), [{"opened": "new", "model": "claude-haiku-5-5"},
                                                   {"opened": "resume", "model": "claude-haiku-5-5"}])
        self.assertEqual(set(self.models_set(settings)), {"haiku", "claude-haiku-5-5"}, "the person's model was set")

    def test_with_no_opus_5_5_the_agent_stays_on_its_own_default_row_never_the_persons_model(self):
        # an account whose list has no Opus 5.5: the program is started on opus all the same, the agent makes up a row
        # for it, and it is set to the agent's own default row (before, it stayed on the person's model)
        opened, settings = self.root / "s4-opened.log", self.root / "s4-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="no-opus-default", FAKE_ACP_PERSON_MODEL="haiku",
                     FAKE_ACP_OPENED_LOG=str(opened), FAKE_ACP_SETTINGS=str(settings))
        self.pick(None)
        said = "the agent offers no Opus 5.5 model, so it stays on its own default"
        lane = self.lane("start-no-opus")
        card = self.answered(lane, "First")
        self.assertEqual((self.models_set(settings), self.model_seen("claude", card)), (["default"], "default"))
        self.assertEqual(self.count(said), 1)
        # the log names the model the session runs on: the default row and the model it stands for
        self.assertEqual(self.count(said + ', default "Default (recommended)" (Sonnet 5.5) (lane %s)' % lane), 1)
        with self.without_start_model():
            other = self.lane("start-no-opus-before")
            before = self.answered(other, "First")
        self.assertEqual((self.opened_log(opened)[-1], self.model_seen("claude", before)),
                         ({"opened": "new", "model": "haiku"}, "haiku"))
        self.assertEqual(self.count(said), 2)

    def test_a_pick_up_whose_model_the_agent_no_longer_lists_is_refused_as_before(self):
        # the conversation was set up on opus; the agent now lists no opus, so the program's made-up row for it is
        # refused, as an unlisted model was: the card is answered once with why, and nothing runs on another model
        settings = self.root / "s5-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_WAY="resume", FAKE_ACP_PERSON_MODEL="haiku",
                     FAKE_ACP_SETTINGS=str(settings))
        self.pick(None)
        lane = self.lane("start-gone")
        self.answered(lane, "First")
        session = self.entry(lane)["session"]
        self.lanes.stop(lane)
        self.use_env("claude", FAKE_ACP_MODELS="no-opus-default")
        card = self.board.new_card(lane, "Second")
        self.board.say(card, "words of Second")
        reply = until(lambda: self.board.card(card).get("reply"), 40)
        why = "the agent offers no opus model"
        self.assertEqual(reply, cards.plain(cards.START_STOPPED % ("Claude Code", why)) + "\n\n" + cards.START_AGAIN)
        self.assertFalse(self.board.card(card).get("agent"), "the reply was credited to an agent")
        self.assertTrue(until(lambda: not self.board.holds_claim(lane), 10))
        self.assertEqual((self.entry(lane)["session"], self.entry(lane)["model"]), (session, "Opus 5.5"))
        self.assertEqual(set(self.models_set(settings)), {"opus"}, "another model was set")

    def test_a_new_conversation_on_a_picked_model_the_account_lacks_never_runs_a_turn(self):
        # the program is started on the picked model, which the agent takes at its start without a check, as Claude
        # Code does; the set-up then sets it, which the agent checks and refuses: the start fails, the card is answered
        # once with why, and no turn runs on a model whose every request would fail
        settings, seen_env = self.root / "s6-settings.log", self.root / "s6-env.json"
        self.use_env("claude", FAKE_ACP_MODELS="no-catalog", FAKE_ACP_SETTINGS=str(settings),
                     FAKE_ACP_REFUSE_MODEL="claude-fable-5-2", FAKE_ACP_ENV_FILE=str(seen_env))
        self.addCleanup(self.pick, None)
        self.pick("claude-fable-5-2")
        lane = self.lane("start-refused")
        card = self.board.new_card(lane, "First")
        self.board.say(card, "words of First")
        reply = until(lambda: self.board.card(card).get("reply"), 40)
        why = "the agent refused: Fable 5.2 isn't available for your account yet. Switch to a different model."
        self.assertEqual(reply, cards.plain(cards.START_STOPPED % ("Claude Code", why)) + "\n\n" + cards.START_AGAIN)
        self.assertFalse(self.board.card(card).get("agent"), "the reply was credited to an agent")
        self.assertEqual(self.seen("claude", card), {}, "a turn ran")
        self.assertEqual(json.loads(seen_env.read_text()).get("ANTHROPIC_MODEL"), "claude-fable-5-2")
        self.assertEqual(self.models_set(settings), [], "a model was set")

    def test_a_conversation_read_back_is_loaded_on_its_own_model_never_the_persons(self):
        # the program that reads a conversation back loads it on the model recorded for it: the agent's re-assert on
        # the load is that model, not the person's saved one (before, the load was switched to the person's)
        opened, settings = self.root / "s7-opened.log", self.root / "s7-settings.log"
        self.use_env("claude", FAKE_ACP_MODELS="catalog", FAKE_ACP_WAY="resume", FAKE_ACP_PERSON_MODEL="haiku",
                     FAKE_ACP_OPENED_LOG=str(opened), FAKE_ACP_SETTINGS=str(settings))
        self.pick(None)
        lane = self.lane("start-read-back")
        self.answered(lane, "First")
        self.lanes.stop(lane)
        entry = self.entry(lane)
        self.assertEqual(entry["model_id"], "opus")
        settings.unlink()
        helper = lanes._Helper(self.lanes, lane, "claude", None, "", entry["folder"], lane)
        _, _, why = helper.read_back(entry, str(self.root / "s7-read-back.txt"))
        self.assertIsNone(why)
        self.assertEqual(self.opened_log(opened)[-1], {"opened": "load", "model": "opus"})
        self.assertEqual(self.models_set(settings), ["opus"])

    def test_the_model_a_program_is_started_on(self):
        owner, mine = SetUp.orchestrator(self, "claude", "", Client(CLAUDE_LIST, "default"))
        entry = agents.KNOWN["claude"]
        haiku = agent_names.picked("claude-haiku-5-5")
        self.assertEqual(mine._start_model(entry, None), "opus")                       # Default: the entry's alias
        self.assertEqual(mine._start_model(entry, haiku), "claude-haiku-5-5")          # a pick: its id
        self.assertEqual(mine._start_model(entry, None, "claude-fable-5-2"), "claude-fable-5-2")   # recorded
        self.assertEqual(mine._start_model(entry, haiku, "opus"), "claude-haiku-5-5")  # a pick above the record
        self.assertEqual(mine._start_model(entry, None, "default"), "opus")            # the default row is no model
        self.assertEqual(mine._start_model(entry, None, "x" * 65), "opus")             # a bad record is not used
        self.assertEqual(mine._start_model(entry, None, "opus\nX=1"), "opus")
        self.assertIsNone(mine._start_model(agents.KNOWN["codex"], agent_names.picked("gpt-6.1-sol")))
        self.assertIsNone(mine._start_model({"model": "Opus 5.5"}, None))


if __name__ == "__main__":
    unittest.main()
