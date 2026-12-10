"""The operator's ACP client (app/agent_operator/acp.py), its table of agents
(agents.py) and its card hand-off (cards.py), against a scripted agent that
needs no model and no network (fixtures/fake_acp_agent.py), and a scratch copy
of the board on a free port in a /tmp folder, never 8877.

  table     an agent the table does not hold, Node missing or too old, and a
            program not installed are each refused in a plain sentence
  model     the model is chosen by a word in its id or name; no such model
            stops the session before any prompt; the default model is found
            in the live list by its family and version (Opus 5.5), the alias
            first
  mode      session/set_mode puts the session in a mode, which the client reads
            from the agent's updates: auto when it is offered, an error when it
            is not, acceptEdits when the agent swaps it in; the agent's own line
            saying auto mode is unavailable is kept out of every turn
  effort    the effort (thought_level) is set by its exact value, and one the
            model does not offer is refused before anything is sent
  set up    a session is set up model, then mode, then effort, after
            session/new and again after a resume and after a load; the default
            model is Opus 5.5 at xhigh, or the agent's own model and effort when
            it offers neither, each said in the log; a session the agent will
            not put in auto mode is put in Manual mode, never Accept edits, and
            one that takes neither is not started
  turn      a prompt returns the stop reason and the messages in order, the
            last one picked, every update passed on, the last usage kept
  asks      a permission request waits, held with its options in the agent's
            order, until it is answered by an option's id (never the first
            reject_once of its own accord); any other request from the agent is
            refused as not found (test_operator_permissions.py has the rest)
  clean     no API key and no CLAUDE_CODE_* variable reaches the agent; the
            entry's own variables do
  close     the agent's whole process group is gone after close()
  ends      a program that ends says why, with a tail of its error output, also
            when its output or input closes before it is reaped
  card      on the scratch board the answer lands on the card, credited to
            the agent's name, the lane's claim is released, and words that
            come meanwhile are handed over before anything is posted
  workers   a client that takes background subagents keeps each subagent by
            the exact id of the call that started it, from Claude Code's own
            task messages: a background command's end ends no subagent, and
            each worker's end names its own call; a cycle of the agent's own
            names the runs it answered, the placeholders' with it, a hand-back
            of a worker's report the run of that worker's end, and one a prompt
            took over says so; a prompt sent while a cycle runs takes nothing of
            it (words, a worker it starts, a request) until the cycle's result
            says Claude Code took the prompt in; words of a cycle that came
            first after a prompt was sent are the cycle's once its result names
            runs and not the prompt; the result that ends a model call takes
            the runs of the placeholders before it, a prompt's and a failed one
            too (a result flagged an error only because auto mode refused
            actions it could not check, and ran to its end, is no failed one),
            so no later cycle names them; a turn the agent answered with
            no result of its own while later prompts were open was folded into
            them; a worker's end while background work of its own runs is a
            pause, told once, and only a later run's end ends the worker; a
            worker's request and blocked step name the worker; a worker that
            failed is told with Claude Code's own words for it (its task_updated
            error, or its notification's summary), none for any other end; a
            client that does not take them keeps no cycle
  limit     a refused request keeps the error's data and its own message
            (AcpError.data, .said); only the plan's own usage-limit error is a
            used-up plan (plan_used_up): Claude Code's, code -32603 whose message
            starts "Internal error: " and one of the SDK's twelve usage-limit
            phrases (a pin of another SDK than the one the phrases were checked
            against fails until they are re-checked), and Codex's, code -32603 with usageLimitExceeded in the
            error's data; a rate limit, a near-miss sentence, another code, a
            closed program and an unknown agent are not, through the stand-ins'
            real answers too; a worker that failed because its own requests failed on
            a dropped network is told apart by Claude Code's words for it (worker_network_lost)
  history   a session/load hands each update of the history it sends back, in order, to the
            sink resume_session is given (and to nothing else, on_update and the limits file
            included), only while the load is under way and only for the loaded session; a
            sink that fails does not stop the load; a session/resume sends none; each stand-in
            replays the prompts it recorded, a tool call and its output, and Codex's offers
            session/close and gives each session its own id
  filed     a card the person put in Done, Docked or Deferred stays there while
            the agent answers: the claim's prompt says so and how to bring the
            card back to Doing, a reply posted on it says which section it
            landed in, so the operator tells the agent once when no line of
            the claim did, and a request for an OK always brings its card back
            to Doing
  steps     a blocked step and a request keep the whole step (steps.record): the full
            command (up to COMMAND_KEPT, then marked cut, secrets masked), the agent's
            description from rawInput or the AIR command title, the tool, the reason; a
            later update lacking a field never loses what an earlier one gave; a request
            takes the remembered call's, else its own toolCall's, and its reason from
            _meta.jetbrains.air.permission.description
  nothing   a turn whose whole last message is "Nothing to post" (trimmed, any case, no other word in
            it; code marks, bold or quotes around it and a full stop after it are read the same) has no
            message: Turn.last_message gives "", whether the turn answers a card, a
            reminder or a message about work that ended, from the Claude agent or Codex; any other
            text with those words in it is a message, and an earlier message is no answer
  prompt    a reminder or follow-up that went off on the card is in the
            agent's prompt, marked as the board's, with its line, its words
            and its details, after the person's words when there are any;
            words typed in the card's widget come before it, each marked
            with the widget's name and the item it is about; a message sent
            while turns on other cards are open names every card of the turn
            and says the last message goes only to the last card; a card or a
            message sent again after its turn was folded says so under its
            first lines

    python3 -B -m unittest tests/test_operator_acp.py -v
"""

import json
import os
import shutil
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))     # limits.py, the home page's reader of the limits file
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
FAKE_CODEX = str(HERE / "fixtures" / "fake_codex_agent.py")


def fake_table(**env):
    return {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE], "env": env}}


class FakeAgent(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-acp-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.clients = []
        self.addCleanup(self.close_all)

    def close_all(self):
        for client in self.clients:
            client.close()

    def client(self, on_update=None, limits_file=None, **env):
        argv, extra = agents.launch("fake", fake_table(**env))
        client = acp.Client(argv, self.dir, extra, on_update=on_update, limits_file=limits_file)
        self.clients.append(client)
        client.start()
        client.initialize()
        client.new_session(str(self.dir))
        return client

    def log(self):
        path = self.dir / "log"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


class Table(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-table-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)

    def node(self, version):
        path = self.dir / "node"
        path.write_text("#!/bin/sh\necho %s\n" % version)
        path.chmod(path.stat().st_mode | stat.S_IXUSR)
        return str(path)

    def test_the_default_table_holds_claude_codex_and_gemini_and_nothing_adds_to_it(self):
        # Gemini is in the table, but in no list a person sees or an operator tries until it is in agents.CHOICE
        self.assertEqual(sorted(agents.KNOWN), ["claude", "codex", "gemini"])
        entry = agents.KNOWN["claude"]
        self.assertEqual(entry["node"], 22)
        self.assertEqual(entry["env"], {"CLAUDE_AGENT_ACP_PROTOCOL": "v1"})
        with self.assertRaisesRegex(agents.AgentUnavailable, "does not know an agent called 'rm'"):
            agents.launch("rm")
        self.assertEqual(sorted(agents.KNOWN), ["claude", "codex", "gemini"])

    def scratch(self, **env):
        """An environment with no node anywhere but where env says (test_operator_agents.py
        covers which node is used)."""
        return dict(env, PATH=str(self.dir / "empty"), HOME=str(self.dir))

    def test_node_missing_or_too_old_is_refused_by_name(self):
        (self.dir / "p.js").write_text("")
        table = {"x": {"label": "Agent X", "node": 22, "program": str(self.dir / "p.js")}}
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    "Agent X needs Node 22 or newer, and no node is found where FACILITATOR_NODE"):
            agents.launch("x", table, environ=self.scratch(FACILITATOR_NODE=str(self.dir / "nowhere")))
        with self.assertRaisesRegex(agents.AgentUnavailable, "the node named in FACILITATOR_NODE is Node 18"):
            agents.launch("x", table, environ=self.scratch(FACILITATOR_NODE=self.node("v18.19.0")))
        argv, _ = agents.launch("x", table, environ=self.scratch(FACILITATOR_NODE=self.node("v22.1.0")))
        self.assertEqual(argv, [str(self.dir / "node"), str(self.dir / "p.js")])

    def test_a_program_not_installed_with_no_folder_to_install_it_into_is_refused(self):
        environ = self.scratch(FACILITATOR_NODE=self.node("v22.1.0"))
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Claude Code is not installed here\.$"):
            agents.launch("claude", environ=environ, base=self.dir)


class Model(unittest.TestCase):
    OPTIONS = [{"id": "mode", "category": "mode", "type": "select", "currentValue": "a",
                "options": [{"value": "a", "name": "Haiku mode"}]},
               {"id": "model", "category": "model", "type": "select", "currentValue": "default",
                "options": [{"value": "default", "name": "Default"},
                            {"group": "g", "options": [{"value": "claude-haiku-9", "name": "Haiku 9"},
                                                       {"value": "opus", "name": "Opus"}]}]}]

    def test_the_word_is_found_in_an_id_or_a_name_in_the_model_option_only(self):
        self.assertEqual(acp.choose_model(self.OPTIONS, "haiku"), ("model", "claude-haiku-9", "Haiku 9"))
        self.assertEqual(acp.choose_model(self.OPTIONS, "OPUS"), ("model", "opus", "Opus"))
        self.assertEqual(acp.choose_model(self.OPTIONS, "Default")[1], "default")

    def test_no_such_model_and_no_model_option_both_refuse(self):
        with self.assertRaisesRegex(acp.AcpError, "no model with 'sonnet'"):
            acp.choose_model(self.OPTIONS, "sonnet")
        with self.assertRaisesRegex(acp.AcpError, "offers no model option"):
            acp.choose_model([self.OPTIONS[0]], "haiku")


class Named(unittest.TestCase):
    OPTIONS = [{"id": "model", "category": "model", "type": "select", "currentValue": "default", "options": [
        {"value": "default", "name": "Default (recommended)", "description": "Opus 5.5"},
        {"value": "claude-opus-5", "name": "Opus 5"},
        {"value": "claude-opus-5-5[1m]", "name": "Opus 5.5 (1M context)"},
        {"value": "opus", "name": "Opus", "description": "Opus 5.5 for complex work"},
        {"value": "haiku", "name": "Haiku 5.5"}]}]

    def test_a_model_is_named_by_its_words_side_by_side(self):
        self.assertTrue(acp.names("Opus 5.5 (1M context)", "Opus 5.5"))
        self.assertTrue(acp.names("claude-opus-5-5", "Opus 5.5"))
        self.assertFalse(acp.names("Opus 5", "Opus 5.5"))
        self.assertFalse(acp.names("Opus 15.5", "Opus 5.5"))
        self.assertFalse(acp.names(None, "Opus 5.5"))

    def test_the_alias_comes_first_when_it_names_the_model_else_the_first_that_does(self):
        self.assertEqual(acp.model_named(self.OPTIONS, "Opus 5.5", "opus"), ("model", "opus", "Opus"))
        # an alias that does not name it, or none: the first whose id or name does
        other = [dict(self.OPTIONS[0], options=[o for o in self.OPTIONS[0]["options"] if o["value"] != "opus"]
                      + [{"value": "opus", "name": "Opus", "description": "Opus 6"}])]
        self.assertEqual(acp.model_named(other, "Opus 5.5", "opus")[1], "claude-opus-5-5[1m]")
        self.assertEqual(acp.model_named(self.OPTIONS, "Opus 5.5")[1], "claude-opus-5-5[1m]")
        self.assertIsNone(acp.model_named(self.OPTIONS, "Sonnet 5.5", "sonnet"))
        self.assertIsNone(acp.model_named([], "Opus 5.5", "opus"))


class Owner:
    """What an Orchestrator asks of the Lanes holding it while a session is set up."""

    def __init__(self, folder):
        self.base, self.key_file, self.seal_file, self.folder = "http://127.0.0.1:9", folder / "key", None, folder
        self.session_meta = self.environ = self.limits_file = None
        self.notes = []

    def note(self, words):
        self.notes.append(words)


CLAUDE_LIKE = {"model": "Opus 5.5", "model_alias": "opus", "effort": "xhigh", "mode": "auto",
               "manual_mode": "default"}


class Client(FakeAgent):
    def settings(self):
        path = self.dir / "settings"
        return [tuple(json.loads(line)["set"]) for line in path.read_text().splitlines()] if path.exists() else []

    def orchestrator(self, **env):
        import lanes
        owner = Owner(self.dir)
        mine = lanes.Orchestrator(owner, "demo-lane", "fake", None, "", str(self.dir), "Demo")
        mine.client = self.client(FAKE_ACP_SETTINGS=str(self.dir / "settings"), **env)
        return mine, owner

    def test_set_mode_reads_the_mode_back_from_the_agents_updates(self):
        client = self.client()
        self.assertEqual(client.mode(), "default")
        self.assertEqual(client.set_mode("auto"), "auto")
        self.assertEqual(client.mode(), "auto")
        self.assertEqual(client.option("mode"), "auto")

    def test_auto_not_offered_is_an_error_and_a_swapped_mode_is_read_back(self):
        client = self.client(FAKE_ACP_MODES="no-auto")
        with self.assertRaisesRegex(acp.AcpError, "Mode auto is not available"):
            client.set_mode("auto")
        self.assertEqual(client.mode(), "default")
        client.close()
        client = self.client(FAKE_ACP_MODES="accept-edits")
        self.assertEqual(client.set_mode("auto"), "acceptEdits")
        self.assertEqual(client.mode(), "acceptEdits")

    def test_the_agents_line_saying_auto_mode_is_unavailable_is_kept_out_of_the_turn(self):
        client = self.client(FAKE_ACP_MODES="accept-edits")
        client.set_mode("auto")
        turn = client.prompt("Card c1: a title\n\nMessage from the person:\nhello there")
        self.assertEqual([m["text"] for m in turn.messages], ["Let me look.", "ECHO: hello there"])
        self.assertNotIn("Auto mode unavailable", json.dumps(turn.messages))
        # the line as claude-agent-acp 0.102.0 writes it (session-notices.js, transcriptBlock): a
        # blockquote paragraph with blank lines around it; and a chunk with no id after it starts a
        # message of its own, never joined to the line
        turn = acp.Turn()
        for text in ("\n\n> **Auto mode unavailable:** the selected model does not support Auto mode; "
                     "using Accept edits instead.\n\n", "The answer"):
            turn.add({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text}})
        self.assertEqual([m["text"] for m in turn.messages], ["The answer"])

    def test_an_update_for_another_session_changes_nothing(self):
        client = self.client()
        client._on_update({"sessionId": "child-session", "update": {"sessionUpdate": "current_mode_update",
                                                                     "currentModeId": "plan"}})
        self.assertEqual(client.mode(), "default")
        client._on_update({"sessionId": client.session_id, "update": {"sessionUpdate": "current_mode_update",
                                                                       "currentModeId": "plan"}})
        self.assertEqual(client.mode(), "plan")

    def test_the_effort_is_set_by_its_exact_value_and_one_not_offered_is_refused(self):
        client = self.client(FAKE_ACP_SETTINGS=str(self.dir / "settings"))
        self.assertEqual(client.option("thought_level"), "default")
        self.assertIn("xhigh", client.offers("thought_level"))
        self.assertEqual(client.set_option("thought_level", "xhigh"), "xhigh")
        self.assertEqual(client.option("thought_level"), "xhigh")
        client.set_model("haiku")       # haiku offers no xhigh: the agent goes back to its default
        self.assertEqual(client.option("thought_level"), "default")
        with self.assertRaisesRegex(acp.AcpError, "offers no thought_level 'xhigh'"):
            client.set_option("thought_level", "xhigh")
        with self.assertRaisesRegex(acp.AcpError, "offers no colour option"):
            client.set_option("colour", "red")
        self.assertEqual(self.settings(), [("effort", "xhigh"), ("model", "haiku")])

    def test_a_session_is_set_up_model_then_mode_then_effort_on_opus_5_5_at_xhigh(self):
        mine, owner = self.orchestrator(FAKE_ACP_MODELS="named")
        self.assertEqual(mine._set_up(CLAUDE_LIKE, "", "xhigh", None), ("Opus 5.5", "xhigh", "auto"))
        self.assertEqual(self.settings(), [("model", "opus"), ("mode", "auto"), ("effort", "xhigh")])
        self.assertEqual((mine.word, mine.notice.line(), owner.notes), ("opus", "", []))
        # a model asked for by name is set as before, then the mode and effort again
        self.assertEqual(mine._set_up(CLAUDE_LIKE, "haiku", None, "auto"), ("Haiku 5.5", None, "auto"))
        self.assertEqual(mine.word, "haiku")

    def test_with_no_opus_5_5_and_no_xhigh_the_agents_own_stay_and_the_log_says_so(self):
        mine, owner = self.orchestrator(FAKE_ACP_MODELS="no-opus")
        self.assertEqual(mine._set_up(CLAUDE_LIKE, "", "xhigh", None), ("Sonnet 5.5", None, "auto"))
        self.assertEqual(self.settings(), [("mode", "auto")])
        self.assertEqual(mine.word, "sonnet")
        self.assertEqual(owner.notes, ['the agent offers no Opus 5.5 model, so it stays on its own default, '
                                       'sonnet "Sonnet 5.5" (lane demo-lane)',
                                       "the model offers no xhigh effort, so its own default stays (lane demo-lane)"])

    def test_a_session_not_put_in_auto_is_put_in_manual_and_the_first_reply_says_so(self):
        for how in ("accept-edits", "no-auto"):
            with self.subTest(how):
                if (self.dir / "settings").exists():
                    (self.dir / "settings").unlink()
                mine, owner = self.orchestrator(FAKE_ACP_MODES=how)
                self.assertEqual(mine._set_up(CLAUDE_LIKE, "opus", "xhigh", None), ("Opus", "xhigh", "default"))
                self.assertEqual(self.settings(), [("model", "opus"), ("mode", "auto"), ("mode", "default"),
                                                   ("effort", "xhigh")])
                self.assertEqual(mine.client.mode(), "default")
                self.assertEqual(mine.notice.line(), cards.MANUAL_LINE)
                self.assertTrue(owner.notes[0].startswith("the agent is in "), owner.notes)
                self.assertTrue(owner.notes[0].endswith(", not auto, so it is put in default mode (lane demo-lane)"))
                # brought back in Manual mode, as the record says: the line is not said again
                mine.notice = cards.Notice()
                mine._set_up(CLAUDE_LIKE, "opus", "xhigh", "default")
                self.assertEqual(mine.notice.line(), "")
                mine.client.close()

    def test_an_agent_that_takes_neither_mode_is_not_started(self):
        for how in ("refuse", "none"):
            with self.subTest(how):
                mine, _ = self.orchestrator(FAKE_ACP_MODES=how)
                with self.assertRaisesRegex(acp.AcpError, "could not be put in auto mode or default mode"):
                    mine._set_up(CLAUDE_LIKE, "opus", "xhigh", None)
                mine.client.close()

    def test_mode_and_effort_are_set_again_after_a_resume_and_after_a_load(self):
        for way in ("resume", "load"):
            with self.subTest(way):
                for left in ("settings", "prompts"):
                    if (self.dir / left).exists():
                        (self.dir / left).unlink()
                mine, _ = self.orchestrator(FAKE_ACP_WAY=way, FAKE_ACP_PROMPTS=str(self.dir / "prompts"))
                mine._set_up(CLAUDE_LIKE, "opus", "xhigh", None)
                mine.client.close()
                # a new program: it starts in default mode at the default effort
                argv, extra = agents.launch("fake", fake_table(FAKE_ACP_WAY=way, FAKE_ACP_PROMPTS=str(self.dir / "prompts"),
                                                               FAKE_ACP_SETTINGS=str(self.dir / "settings")))
                again = acp.Client(argv, self.dir, extra)
                self.clients.append(again)
                again.start()
                again.initialize()
                again.resume_session("fake-session-1", str(self.dir), way)
                self.assertEqual((again.mode(), again.option("thought_level")), ("default", "default"))
                mine.client = again
                mine._set_up(CLAUDE_LIKE, "Opus", "xhigh", "auto")
                self.assertEqual(self.settings(), [("model", "opus"), ("mode", "auto"), ("effort", "xhigh")] * 2)
                again.prompt("hello")
                seen = json.loads((self.dir / "prompts").read_text().splitlines()[-1])
                self.assertEqual((seen["model"], seen["mode"], seen["effort"]), ("opus", "auto", "xhigh"))
                again.close()

    def test_added_folders_go_with_a_new_session_and_a_pick_up_only_when_given(self):
        added = str(self.dir / "operator" / "handoffs" / "demo")
        for way in ("resume", "load"):
            with self.subTest(way):
                log = self.dir / ("log-%s" % way)
                argv, extra = agents.launch("fake", fake_table(FAKE_ACP_WAY=way, FAKE_ACP_LOG=str(log)))
                client = acp.Client(argv, self.dir, extra)
                self.clients.append(client)
                client.start()
                client.initialize()
                self.assertTrue(acp.offers_directories(client.capabilities))
                client.new_session(str(self.dir), directories=[added])
                client.new_session(str(self.dir))
                client.resume_session("fake-session-1", str(self.dir), way, directories=[added])
                with self.assertRaises(acp.AcpError):
                    client.new_session(str(self.dir), directories=["relative/folder"])
                seen = [json.loads(line) for line in log.read_text().splitlines()]
                self.assertEqual([entry["directories"] for entry in seen if "directories" in entry],
                                 [{"how": "new", "folders": [added]}, {"how": way, "folders": [added]}])
                client.close()
        self.assertFalse(acp.offers_directories({"sessionCapabilities": {"resume": {}}}))
        self.assertFalse(acp.offers_directories({"sessionCapabilities": {"additionalDirectories": True}}))
        self.assertFalse(acp.offers_directories(None))
        self.assertTrue(acp.offers_directories({"sessionCapabilities": {"additionalDirectories": {}}}))

    def test_the_model_is_chosen_and_an_unknown_one_stops_before_any_prompt(self):
        client = self.client()
        self.assertEqual(client.model(), ("opus", "Opus"))
        self.assertEqual(client.set_model("haiku"), ("haiku", "Haiku"))
        self.assertEqual(client.model(), ("haiku", "Haiku"))
        with self.assertRaisesRegex(acp.AcpError, "no model with 'sonnet'.*offers: haiku, opus"):
            client.set_model("sonnet")
        self.assertEqual(client.model(), ("haiku", "Haiku"))

    def test_a_turn_gives_the_stop_reason_the_messages_in_order_and_the_last_usage(self):
        seen = []
        client = self.client(on_update=lambda params: seen.append(params["update"]["sessionUpdate"]))
        turn = client.prompt("Card c1: a title\n\nMessage from the person:\nhello there")
        self.assertEqual(turn.stop_reason, "end_turn")
        self.assertEqual([m["text"] for m in turn.messages], ["Let me look.", "ECHO: hello there"])
        self.assertEqual(turn.last_message(), "ECHO: hello there")
        self.assertEqual((turn.usage["used"], turn.usage["size"]), (1234, 200000))
        self.assertEqual(seen, ["agent_message_chunk", "tool_call", "agent_message_chunk",
                                "agent_message_chunk", "usage_update"])

    def test_a_turns_whole_last_message_of_nothing_to_post_is_no_message(self):
        def turn(*texts, ids=True):
            made = acp.Turn()
            for n, text in enumerate(texts):
                update = {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text}}
                if ids:
                    update["messageId"] = "m%d" % n
                made.add(update)
            made.stop_reason = "end_turn"
            return made
        self.assertEqual(acp.NOTHING_TO_POST, "Nothing to post")
        for text in ("Nothing to post", "  nothing TO post\n", "NOTHING TO POST", "\n\nNothing to post  ",
                     "Nothing to post.", "`Nothing to post`", "**Nothing to post.**", '"Nothing to post"',
                     "Nothing to\npost"):
            with self.subTest(text):
                self.assertEqual(turn(text).last_message(), "")
        # an earlier message of the turn is no answer when the last says nothing
        self.assertEqual(turn("The study is done.", "Nothing to post").last_message(), "")
        # Codex's adapter sends its messages with no id too
        self.assertEqual(turn("Nothing to post", ids=False).last_message(), "")
        self.assertEqual(turn("Nothing to ", "post", ids=False).last_message(), "")     # chunks of one message
        # anything else in the message is a message, and it is posted as written
        for text in ("Nothing to post, the card shows it", "Nothing new to post", "Nothing to post!",
                     "Nothing to post\n\nThe result is on the card.", "Nothing", "Nothing to post Nothing to post",
                     "Nothing to posts", "No. Nothing to post", "The run was clean. Nothing to post."):
            with self.subTest(text):
                self.assertEqual(turn(text).last_message(), text)
        # the phrase earlier in the turn, and words after it, are the words after it
        self.assertEqual(turn("Nothing to post", "Found it.").last_message(), "Found it.")
        self.assertEqual(turn("Nothing to post", "  ").last_message(), "")
        self.assertEqual(turn().last_message(), "")
        # a cycle of the agent's own (the turn Claude Code runs to hand a worker's report back) is read the same
        cycle = acp.Cycle()
        cycle.add({"sessionUpdate": "agent_message_chunk", "messageId": "c1",
                   "content": {"type": "text", "text": "Nothing to post"}})
        self.assertEqual(cycle.last_message(), "")

    def test_a_stand_in_agent_that_answers_nothing_to_post_gives_a_turn_with_no_message(self):
        client = self.client(FAKE_ACP_REPLY="Nothing to post")
        turn = client.prompt("Card c1: a title\n\nMessage from the person:\nhello there")
        self.assertEqual(turn.stop_reason, "end_turn")
        self.assertEqual([m["text"] for m in turn.messages], ["Let me look.", "Nothing to post"])
        self.assertEqual(turn.last_message(), "")

    def limits(self, *infos, **env):
        """Run one turn that sends these rate_limit_info objects, with the limits file named, and say what it holds."""
        self.path = self.dir / "claude-limits.json"
        argv, extra = agents.launch("fake", fake_table(FAKE_ACP_RATE_LIMITS=json.dumps(list(infos)), **env))
        client = acp.Client(argv, self.dir, extra, limits_file=str(self.path))
        self.clients.append(client)
        client.start()
        client.initialize()
        client.new_session(str(self.dir))
        client.prompt("hello there")
        return json.loads(self.path.read_text()) if self.path.exists() else None

    @staticmethod
    def info(five=None, week=None, fable=None):
        """A rate_limit_info as Claude Code sends it: the windows only under unifiedWindows."""
        windows = {}
        if five is not None:
            windows["five_hour"] = five
        if week is not None:
            windows["seven_day"] = week
        if fable is not None:
            windows["seven_day_overage_included"] = fable
        return {"status": "allowed", "unifiedWindows": windows}

    F5 = {"utilization": 0.38, "resetsAt": 1788992400}
    F7 = {"utilization": 0.1, "resetsAt": 1789592400}
    FF = {"utilization": 0.215, "resetsAt": 1789592400}
    FIVE = info.__func__(F5)          # one window
    WEEK = info.__func__(None, F7)
    BOTH = info.__func__(F5, F7)
    ALL = info.__func__(F5, F7, FF)
    ULTRA = info.__func__(None, F7, FF)     # an Ultra plan has no five hour window

    def test_both_limit_windows_are_written_as_percents_and_seconds_in_the_shape_the_home_page_reads(self):
        # utilization is a fraction (0.23 and 0.38 in Claude Code's own session logs) and
        # resetsAt is in seconds (1788992400 is September 2026), the units the home page reads are
        # used_percentage from 0 to 100 and resets_at in seconds
        self.assertEqual(self.limits(self.BOTH), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        import limits       # what the home page reads from it
        self.assertEqual(limits.settle(limits.read_claude(self.path), 1788000000)["five_hour"],
                         {"used": 38, "resets": 1788992400})
        self.assertEqual(limits.read_claude(self.path)["five_hour"], {"used": 38, "resets": 1788992400})
        self.assertEqual([p.name for p in self.dir.iterdir() if p.name.startswith("claude-limits")], ["claude-limits.json"])

    def test_the_fable_window_is_written_beside_the_other_two(self):
        self.assertEqual(self.limits(self.ALL), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})
        import limits       # what the home page reads from it
        self.assertEqual(limits.read_claude(self.path)["fable"], {"used": 21.5, "resets": 1789592400})

    def test_a_window_an_update_with_the_weekly_window_leaves_out_is_marked_until_one_carries_it(self):
        # its reset time (September 2026) has passed when the update comes
        self.limits(self.BOTH)
        self.assertEqual(self.limits(self.ULTRA), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400, "left_out": True},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})
        # the Fable window too, and a mark stays through the next update that leaves it out
        self.assertEqual(self.limits(self.WEEK), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400, "left_out": True},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400, "left_out": True}})
        # an update that carries a window writes it afresh, with no mark
        self.assertEqual(self.limits(self.ALL), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})

    def test_an_update_that_lacks_a_window_still_running_marks_nothing_and_its_bar_stays_at_0_once_idle(self):
        live = {"utilization": 0.3, "resetsAt": 4102444800}     # the year 2100: still running
        self.limits(self.info(live, self.F7, live))
        # a stray update with the weekly window alone, the last before the account goes idle
        self.assertEqual(self.limits(self.WEEK), {
            "five_hour": {"used_percentage": 30, "resets_at": 4102444800},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 30, "resets_at": 4102444800}})
        import limits       # the home page, read once both resets have passed
        shown = limits.settle(limits.read_claude(self.path), 4102444801)
        self.assertEqual(shown["five_hour"], {"used": 0, "resets": 4102444800})
        self.assertEqual(shown["fable"], {"used": 0, "resets": 4102444800})

    def test_a_window_that_arrives_as_null_counts_as_one_left_out(self):
        self.limits(self.ALL)
        nulls = {"status": "allowed", "unifiedWindows": {
            "five_hour": None, "seven_day": self.F7, "seven_day_overage_included": None}}
        self.assertEqual(self.limits(nulls), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400, "left_out": True},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400, "left_out": True}})

    def test_only_an_update_carrying_the_weekly_window_marks_one_and_only_a_window_it_lacks(self):
        self.limits(self.BOTH)
        # no weekly window: nothing is marked
        self.assertEqual(self.limits(self.info(None, None, self.FF)), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})
        # a five hour window that is there but cannot be read is not one left out
        self.assertEqual(self.limits(self.info({"utilization": "0.4", "resetsAt": 1}, self.F7, self.FF)), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})
        # nor is a window the file never held: there is nothing to mark
        self.path.unlink()
        self.assertEqual(self.limits(self.WEEK), {"seven_day": {"used_percentage": 10, "resets_at": 1789592400}})

    def test_a_file_an_older_operator_wrote_is_read_and_kept(self):
        path = self.dir / "claude-limits.json"
        path.write_text(json.dumps({"five_hour": {"used_percentage": 7, "resets_at": 5},
                                    "seven_day": {"used_percentage": 9, "resets_at": 6}}))
        self.assertEqual(self.limits(self.info(None, None, self.FF)), {
            "five_hour": {"used_percentage": 7, "resets_at": 5},
            "seven_day": {"used_percentage": 9, "resets_at": 6},
            "seven_day_overage_included": {"used_percentage": 21.5, "resets_at": 1789592400}})

    def test_the_other_window_is_kept_when_one_updates(self):
        self.assertEqual(self.limits(self.BOTH)["seven_day"]["used_percentage"], 10)
        newer = self.info(dict(self.F5, utilization=0.5))
        self.assertEqual(self.limits(newer), {
            "five_hour": {"used_percentage": 50, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})

    def test_both_windows_are_written_from_a_record_with_no_top_level_utilization(self):
        info = self.info(self.F5, self.F7)
        self.assertNotIn("utilization", info)
        self.assertEqual(self.limits(info), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})

    def test_the_top_level_fields_alone_write_nothing(self):
        old = {"status": "allowed_warning", "rateLimitType": "five_hour", "utilization": 0.38, "resetsAt": 1788992400}
        self.assertIsNone(self.limits(old))

    def test_a_window_with_missing_or_out_of_range_values_is_left_alone(self):
        self.assertEqual(self.limits(self.BOTH), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})
        broken = self.info({"utilization": -0.5, "resetsAt": 1}, {"resetsAt": 2})
        self.assertEqual(self.limits(broken), {
            "five_hour": {"used_percentage": 38, "resets_at": 1788992400},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})
        past_cap = self.info({"utilization": 1.5, "resetsAt": 1}, {"resetsAt": 2})
        self.assertEqual(self.limits(past_cap), {
            "five_hour": {"used_percentage": 100, "resets_at": 1},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})
        mixed = self.info({"utilization": 0.5, "resetsAt": 1788999999}, {"utilization": -0.1, "resetsAt": 3})
        self.assertEqual(self.limits(mixed), {
            "five_hour": {"used_percentage": 50, "resets_at": 1788999999},
            "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})

    def test_malformed_values_write_nothing(self):
        bad_windows = [{"utilization": "0.4", "resetsAt": 1}, {"utilization": True, "resetsAt": 1},
                       {"utilization": -38, "resetsAt": 1}, {"utilization": -0.1, "resetsAt": 1},
                       {"utilization": 0.4, "resetsAt": "soon"}, {"utilization": float("nan"), "resetsAt": 1},
                       {"utilization": float("inf"), "resetsAt": 1},
                       {"resetsAt": 1}, {"utilization": 0.4}, "x", None]
        bad = [self.info(w, w) for w in bad_windows] + [
            {"status": "allowed"}, {"unifiedWindows": "x"}, {"unifiedWindows": {"overage": self.F5}}, "five_hour", None]
        self.assertIsNone(self.limits(*bad))
        for meta in ({"_claude/rateLimit": ["five_hour"]}, {"_claude/rateLimit": 5}, {"other": 1}, "text", None):
            self.assertEqual(acp.limit_window({"sessionUpdate": "usage_update", "_meta": meta}), {})
        self.assertEqual(acp.limit_window({"sessionUpdate": "usage_update"}), {})

    def test_the_temporary_file_has_a_unique_name_and_is_removed_on_failure(self):
        names = []
        real = os.replace
        def spy(src, dst):
            names.append(os.path.basename(src))
            return real(src, dst)
        path = self.dir / "claude-limits.json"
        update = {"sessionUpdate": "usage_update", "_meta": {"_claude/rateLimit": self.BOTH}}
        with mock.patch.object(os, "replace", spy):
            acp.write_limit(str(path), update)
            acp.write_limit(str(path), update)
        self.assertEqual(len(set(names)), 2)
        self.assertNotIn("claude-limits.json.tmp", names)
        with mock.patch.object(os, "replace", side_effect=OSError("no")):
            self.assertFalse(acp.write_limit(str(path), update))
        self.assertEqual([p.name for p in self.dir.iterdir() if p.name.startswith("claude-limits")], ["claude-limits.json"])

    def test_a_file_with_nonsense_in_it_is_replaced_and_one_window_of_it_that_is_there_is_kept(self):
        path = self.dir / "claude-limits.json"
        path.write_text("not json")
        self.assertEqual(self.limits(self.WEEK), {"seven_day": {"used_percentage": 10, "resets_at": 1789592400}})
        path.write_text(json.dumps({"five_hour": {"used_percentage": 7, "resets_at": 5}, "other": 1}))
        # kept, and marked: the update carried the weekly window and not this one
        self.assertEqual(self.limits(self.WEEK), {"five_hour": {"used_percentage": 7, "resets_at": 5, "left_out": True},
                                                  "seven_day": {"used_percentage": 10, "resets_at": 1789592400}})

    def test_the_limit_is_written_with_no_turn_open_and_not_for_another_session_or_a_replay(self):
        client = self.client(limits_file=str(self.dir / "claude-limits.json"))
        update = {"sessionUpdate": "usage_update", "used": 1, "size": 2, "_meta": {"_claude/rateLimit": self.FIVE}}
        client._on_update({"sessionId": "someone-else", "update": update})
        self.assertFalse((self.dir / "claude-limits.json").exists())
        client._replaying = True
        client._on_update({"sessionId": client.session_id, "update": update})
        self.assertFalse((self.dir / "claude-limits.json").exists())
        client._replaying = False
        self.assertEqual(client._turns, [])
        client._on_update({"sessionId": client.session_id, "update": update})
        self.assertEqual(json.loads((self.dir / "claude-limits.json").read_text()),
                         {"five_hour": {"used_percentage": 38, "resets_at": 1788992400}})

    def test_only_a_claude_agent_of_an_operator_that_names_a_limits_file_gets_one(self):
        import lanes
        owner = Owner(self.dir)
        claude = lanes.Orchestrator(owner, "a-lane", "claude", None, "", str(self.dir), "Demo")
        codex = lanes.Orchestrator(owner, "b-lane", "codex", None, "", str(self.dir), "Demo")
        self.assertEqual([claude._client(["x"], {}).limits_file, codex._client(["x"], {}).limits_file], [None, None])
        owner.limits_file = str(self.dir / "claude-limits.json")
        self.assertEqual([claude._client(["x"], {}).limits_file, codex._client(["x"], {}).limits_file],
                         [owner.limits_file, None])
        self.assertIsNone(lanes.Lanes(self.dir, "http://127.0.0.1:9", "k").limits_file)
        self.assertEqual(lanes.Lanes(self.dir, "http://127.0.0.1:9", "k", limits_file="f").limits_file, "f")

    def test_a_client_with_no_limits_file_writes_nothing(self):
        client = self.client()
        client._on_update({"sessionId": client.session_id, "update": {
            "sessionUpdate": "usage_update", "used": 1, "size": 2, "_meta": {"_claude/rateLimit": self.FIVE}}})
        self.assertEqual([p.name for p in self.dir.iterdir() if "limits" in p.name], [])

    def test_the_adapters_new_ways_post_nothing_and_add_no_blocked_steps(self):
        # 0.101.0's idle compaction reports with compaction_update and compaction_summary_chunk,
        # a notice with no capability is the agent message AUTO_UNAVAILABLE keeps out
        turn = acp.Turn()
        for kind in ("compaction_update", "compaction_summary_chunk", "notice", "plan"):
            turn.add({"sessionUpdate": kind, "content": {"type": "text", "text": "a summary"}, "title": "Compacting"})
        self.assertEqual((turn.messages, turn.blocked), ([], []))
        client = acp.Client(["x"], self.dir)
        for kind in ("compaction_update", "compaction_summary_chunk"):
            self.assertIsNone(client._step({"sessionUpdate": kind, "status": "failed", "title": "Compacting"}))

    def test_chunks_with_no_message_id_join_until_something_else_comes_between(self):
        turn = acp.Turn()
        for update in ({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "One "}},
                       {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "message"}},
                       {"sessionUpdate": "tool_call"},
                       {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Two"}}):
            turn.add(update)
        self.assertEqual([m["text"] for m in turn.messages], ["One message", "Two"])

    def test_a_permission_request_waits_and_is_answered_by_the_option_id(self):
        asked = []
        argv, extra = agents.launch("fake", fake_table(FAKE_ACP_PERMISSION="both", FAKE_ACP_LOG=str(self.dir / "log")))
        client = acp.Client(argv, self.dir, extra, on_permission=asked.append)
        self.clients.append(client)
        client.start()
        client.initialize()
        client.new_session(str(self.dir))
        turn = client.start_prompt("run something please", tag="mine")
        self.assertTrue(until(lambda: asked, 10))
        request = asked[0]
        # held, not answered: the turn waits
        time.sleep(0.5)
        self.assertFalse(turn.done.is_set())
        self.assertEqual(self.log(), [])
        self.assertEqual(client.asking(), [request])
        self.assertEqual(([o["optionId"] for o in request.options], request.title), (["allow", "reject"], "Run a command"))
        self.assertIs(request.turn, turn)
        self.assertEqual(request.turn.tag, "mine")
        with self.assertRaisesRegex(acp.AcpError, "offers no option 'maybe'"):
            client.answer_permission(request.id, "maybe")
        self.assertTrue(client.answer_permission(request.id, "allow"))
        self.assertFalse(client.answer_permission(request.id, "allow"))     # once only
        self.assertEqual(turn.wait(10).last_message(), "Picked allow. ECHO: run something please")
        self.assertEqual(self.log(), [{"permission": {"outcome": "selected", "optionId": "allow"}}])
        self.assertEqual((request.done.is_set(), request.ended, client.asking()), (True, "answered", []))

    def test_any_other_request_from_the_agent_is_not_found(self):
        client = self.client(FAKE_ACP_UNKNOWN_METHOD="1", FAKE_ACP_LOG=str(self.dir / "log"))
        client.prompt("hi")
        self.assertEqual(self.log(), [{"unknown_method": {"code": -32601, "message": "Method not found"}}])

    def test_no_key_and_no_claude_code_variable_reaches_the_agent(self):
        asked = {"ANTHROPIC_API_KEY": "k1", "ANTHROPIC_AUTH_TOKEN": "k2", "OPENAI_API_KEY": "k3",
                 "CODEX_API_KEY": "k4", "CLAUDECODE": "1", "CLAUDE_CODE_ENTRYPOINT": "cli",
                 "CLAUDE_CODE_SSE_PORT": "1", "SOME_OTHER": "x"}
        with mock.patch.dict(os.environ, asked):
            self.client(FAKE_ACP_ENV_FILE=str(self.dir / "env.json"), CLAUDE_AGENT_ACP_PROTOCOL="v1")
        got = json.loads((self.dir / "env.json").read_text())
        for name in asked:
            self.assertNotIn(name, got)
        self.assertEqual(got["CLAUDE_AGENT_ACP_PROTOCOL"], "v1")
        self.assertEqual(got["PATH"], os.environ["PATH"])
        self.assertEqual(got["HOME"], os.environ["HOME"])
        self.assertLessEqual(set(got), set(acp.KEEP) | {"FAKE_ACP_ENV_FILE", "CLAUDE_AGENT_ACP_PROTOCOL", "LC_CTYPE",
                                                          "__CF_USER_TEXT_ENCODING", "PWD", "SHLVL", "_"})

    def test_close_ends_the_whole_process_group(self):
        client = self.client(FAKE_ACP_CHILD="1", FAKE_ACP_LOG=str(self.dir / "log"))
        child = until(lambda: next((e["child"] for e in self.log() if "child" in e), None), 10)
        self.assertTrue(child)
        pgid = client.pgid
        os.killpg(pgid, 0)
        os.kill(child, 0)
        client.close()
        with self.assertRaises(ProcessLookupError):
            os.killpg(pgid, 0)
        self.assertTrue(until(lambda: _gone(child), 5))
        client.close()      # a second close does nothing

    # -- the order of a close: the agent's own program first (program_first)
    def order(self):
        path = self.dir / "order.log"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def ordered(self, program_first, **env):
        """A stand-in whose child records its end (FAKE_ACP_ORDER_LOG), closed as asked: (client, the log of
        what happened to the child and to the stand-in itself once both ended)."""
        client = self.client(FAKE_ACP_ORDER_LOG=str(self.dir / "order.log"), **env)
        self.assertTrue(until(lambda: any(e.get("program") == "up" for e in self.order()), 10))
        client.mark_ready()
        client.close(program_first=program_first)
        self.assertTrue(until(lambda: any("adapter" in e for e in self.order()), 10), self.order())
        return client, self.order()

    @staticmethod
    def at(log, **match):
        return next(e["at"] for e in log if all(e.get(k) == v for k, v in match.items()))

    @staticmethod
    def adapter_first(log):
        """The first sign the stand-in itself was ended: its input ending or its TERM, whichever came first."""
        return min((e for e in log if "adapter" in e), key=lambda e: e["at"])

    def test_with_program_first_the_child_gets_term_and_is_gone_before_the_input_ends(self):
        client, log = self.ordered(True)
        ended = self.adapter_first(log)
        self.assertFalse(ended["child_alive"], "the program's own child was still running when the adapter was ended")
        self.assertGreaterEqual(ended["at"] - self.at(log, program="term"), 0.2,
                                "the input ended at the same moment as the child's TERM, not after it")
        self.assertEqual(client.program_killed, [], "TERM was enough: nothing was killed")
        self.assertEqual(acp.PROGRAM_FIRST_GRACE, 3.0)

    def test_a_child_that_ignores_term_is_killed_after_the_grace_and_still_before_the_input_ends(self):
        with mock.patch.object(acp, "PROGRAM_FIRST_GRACE", 1.0):
            began = time.monotonic()
            client, log = self.ordered(True, FAKE_ACP_CHILD_STUBBORN="1")
        self.assertGreaterEqual(time.monotonic() - began, 1.0, "it waited the grace out")
        ended = self.adapter_first(log)
        self.assertFalse(ended["child_alive"], "the stubborn child was left running when the adapter was ended")
        self.assertEqual(len(client.program_killed), 1)
        self.assertGreaterEqual(ended["at"] - self.at(log, program="term"), 1.0)
        self.assertTrue(until(lambda: _ended(client.program_killed[0]), 5))

    def test_without_program_first_the_input_ends_and_everything_is_sent_term_together(self):
        client, log = self.ordered(False)
        ended = self.adapter_first(log)
        self.assertLess(abs(ended["at"] - self.at(log, program="term")), 0.2,
                        "the child was ended in a stage of its own, as program_first does")
        self.assertEqual(client.program_killed, [])

    def test_end_program_ends_the_child_and_nothing_else_for_the_adapter_the_record_names(self):
        client = self.client(FAKE_ACP_ORDER_LOG=str(self.dir / "order.log"))
        self.assertTrue(until(lambda: any(e.get("program") == "up" for e in self.order()), 10))
        pid, started = client.pgid, client.started_at()
        child = next(e["pid"] for e in self.order() if e.get("program") == "up")
        notes = []
        # a pid whose start time is not the record's is never touched
        self.assertFalse(acp.end_program(pid, started - 5000, note=notes.append))
        os.kill(child, 0)
        self.assertTrue(acp.end_program(pid, started, note=notes.append))
        self.assertTrue(until(lambda: _ended(child), 5), "the child was left running")
        self.assertEqual(notes, [], "nothing was killed, so nothing is logged")
        self.assertIsNone(client._proc.poll(), "the adapter was left alone")
        self.assertFalse([e for e in self.order() if "adapter" in e], "its input stayed open and it got no signal")
        # with nothing below it, there is nothing to end
        self.assertFalse(acp.end_program(pid, started))

    def test_end_program_kills_a_child_that_ignores_term_and_says_so_once(self):
        client = self.client(FAKE_ACP_ORDER_LOG=str(self.dir / "order.log"), FAKE_ACP_CHILD_STUBBORN="1")
        self.assertTrue(until(lambda: any(e.get("program") == "up" for e in self.order()), 10))
        child = next(e["pid"] for e in self.order() if e.get("program") == "up")
        notes = []
        self.assertTrue(acp.end_program(client.pgid, client.started_at(), grace=1.0, note=notes.append))
        self.assertTrue(until(lambda: _ended(child), 5))
        self.assertEqual(notes, [acp.KILLED_FIRST % 1.0])
        self.assertIsNone(client._proc.poll())

    def test_end_leftover_with_program_first_ends_the_child_before_the_adapter_and_never_a_reused_pid(self):
        client = self.client(FAKE_ACP_ORDER_LOG=str(self.dir / "order.log"))
        self.assertTrue(until(lambda: any(e.get("program") == "up" for e in self.order()), 10))
        pid, started = client.pgid, client.started_at()
        self.assertFalse(acp.end_leftover(pid, started - 5000, program_first=True))
        self.assertEqual([e for e in self.order() if "program" in e and e["program"] != "up"], [])
        self.assertTrue(acp.end_leftover(pid, started, program_first=True))
        log = self.order()
        term = next(e for e in log if e.get("adapter") == "term")
        self.assertFalse(term["child_alive"], "the adapter was sent TERM while its program still ran")
        self.assertLess(self.at(log, program="term"), term["at"])
        self.assertGreaterEqual(term["at"] - self.at(log, program="term"), 0.2)

    def test_a_close_with_program_first_of_a_program_that_has_ended_is_safe(self):
        client = self.client(FAKE_ACP_ORDER_LOG=str(self.dir / "order.log"))
        client.close()
        client.close(program_first=True)
        self.assertEqual(client.program_killed, [])

    def test_close_ends_a_process_the_program_started_in_a_session_of_its_own(self):
        """A shell an agent starts for a background command is outside the program's group, so the group's signal
        misses it: the processes below the program are read by parent pid before its input closes, and each is ended
        with it. Once with the program started directly (a server's operator, a test) and once with a Node in front
        of it (the Mac's operator, as the copy of Node the app puts in its folder is), as the program's own child."""
        node = self.dir / "node"
        node.write_text('#!/bin/sh\nexec %s "$@"\n' % sys.executable)
        node.chmod(0o755)
        for name, argv in (("directly", [sys.executable, FAKE]), ("with a Node in front", [str(node), FAKE])):
            with self.subTest(name):
                log = self.dir / ("spawned-%s.log" % name.split()[0])
                client = acp.Client(argv, self.dir, {"FAKE_ACP_BACKGROUND": "1", "FAKE_ACP_LOG": str(log)})
                self.clients.append(client)
                client.start()
                client.initialize()
                client.new_session(str(self.dir))
                client.mark_ready()
                client.prompt("spawn a process", timeout=30)
                sleeper = until(lambda: next((json.loads(l)["spawned"] for l in log.read_text().splitlines()
                                              if "spawned" in l), None) if log.exists() else None, 10)
                self.assertTrue(sleeper)
                self.assertNotEqual(os.getpgid(sleeper), client.pgid, "it is in a session of its own")
                os.kill(sleeper, 0)
                client.close()
                self.assertTrue(until(lambda: _gone(sleeper), 10), "the process in a session of its own survived")

    def test_a_program_that_ends_says_why(self):
        script = self.dir / "dies.py"
        script.write_text("import sys\nsys.stderr.write('boom: no login')\nsys.exit(3)\n")
        argv, extra = agents.launch("d", {"d": {"program": sys.executable, "args": [str(script)]}})
        client = acp.Client(argv, self.dir, extra)
        self.clients.append(client)
        client.start()
        with self.assertRaisesRegex(acp.AcpClosed, r"ended \(exit 3\): boom: no login"):
            client.initialize()

    def test_an_end_told_before_the_program_is_reaped_still_says_its_exit_and_last_words(self):
        # the order forced: the output closes first, the last words and the exit come half a second later
        script = self.dir / "slow-end.py"
        script.write_text("import os, sys, time\nos.close(1)\ntime.sleep(0.5)\nsys.stderr.write('boom: late')\n"
                          "sys.stderr.flush()\ntime.sleep(0.2)\nos._exit(3)\n")
        argv, extra = agents.launch("d", {"d": {"program": sys.executable, "args": [str(script)]}})
        client = acp.Client(argv, self.dir, extra)
        self.clients.append(client)
        client.start()
        with self.assertRaisesRegex(acp.AcpClosed, r"ended \(exit 3\): boom: late"):
            client.initialize()

    def test_a_broken_input_says_the_exit_of_a_program_that_has_not_been_reaped_yet(self):
        # the order forced: the input is closed and known to be before the send, and the exit comes later
        marker = self.dir / "input-closed"
        script = self.dir / "slow-exit.py"
        script.write_text("import os, sys, time\nos.close(0)\nopen(sys.argv[1], 'w').close()\ntime.sleep(0.5)\n"
                          "os._exit(3)\n")
        argv, extra = agents.launch("d", {"d": {"program": sys.executable, "args": [str(script), str(marker)]}})
        client = acp.Client(argv, self.dir, extra)
        self.clients.append(client)
        client.start()
        self.assertTrue(until(marker.exists, 10), "the program did not close its input")
        with self.assertRaisesRegex(acp.AcpClosed, r"ended \(exit 3\)"):
            client.initialize()


def _gone(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


# the twelve phrases the Claude SDK's usage-limit errors start with (USAGE_LIMIT_ERROR_PREFIXES, sdk.d.ts line
# 11129 of claude-agent-sdk 0.3.337), as the pinned adapter (claude-agent-acp 0.116.0) passes them after
# "Internal error: "
CLAUDE_PREFIXES = ("You've hit your", "You've reached your", "You're out of usage credits",
                   "Your org is out of usage \u00b7 add funds to continue",
                   "Your org is out of usage \u00b7 contact your admin",
                   "Your seat type doesn't include usage credits", "Your seat type doesn't include usage",
                   "Your usage allocation has been disabled by your admin", "Your group's usage limit is set to $0",
                   "Fable 5 requires usage credits", "You're out of extra usage",
                   "Your seat type doesn't include extra usage")
INTERNAL = "Internal error: "
WORKER_API = "Agent terminated early due to an API error: "


def refused(said, code=-32603, data=None):
    """The AcpError a refused request gives, built as the client builds it."""
    return acp.AcpError("the agent refused: %s" % said, code=code, data=data, said=said)


# the words Claude Code ends a worker with when its own requests failed on a dropped network: its task_updated's
# error, and its task_notification's summary, which starts with the worker's name (Nov 23 and Nov 25 records)
NET = ("Agent terminated early due to an API error: API Error: Can't reach the API server \u2014 check your "
       "internet or DNS (ENOTFOUND) (error type server_error)")


class PlanLimit(FakeAgent):
    """The signal that an agent's own plan has run out: its usage-limit error, and nothing else."""

    def codex_client(self, **env):
        argv, extra = agents.launch("fake", {"fake": {"label": "The fake Codex", "program": sys.executable,
                                                     "args": [FAKE_CODEX], "env": env}})
        client = acp.Client(argv, self.dir, extra)
        self.clients.append(client)
        client.start()
        client.initialize()
        client.new_session(str(self.dir))
        return client

    def handoff_error(self, client):
        """The error the handoff turn (a prompt asking for the skill and a doc's path) was refused with."""
        with self.assertRaises(acp.AcpError) as raised:
            client.prompt("Follow Facilitator's handoff instructions and write the doc to exactly this file:\n\n%s" % (self.dir / "doc.md"))
        return raised.exception

    def dispatched(self, error):
        """The AcpError the client makes of this JSON-RPC error object, with no program running."""
        client = acp.Client(["not-started"], self.dir)
        waiter = acp._Waiter()
        client._pending[7] = waiter
        client._dispatch({"jsonrpc": "2.0", "id": 7, "error": error})
        self.assertTrue(waiter.done.is_set())
        return waiter.error

    def test_a_refused_request_keeps_the_errors_data_and_its_own_message(self):
        error = self.handoff_error(self.client(FAKE_ACP_HANDOFF="out"))
        self.assertEqual(error.code, -32603)
        self.assertEqual(error.said, "Internal error: You've hit your limit \u00b7 resets 3pm")
        self.assertEqual(error.data, {"errorKind": "rate_limit"})
        self.assertEqual(str(error), "the agent refused: Internal error: You've hit your limit \u00b7 resets 3pm")

    def test_an_error_with_no_data_or_a_message_that_is_no_string_has_neither_and_reads_as_it_did(self):
        error = self.dispatched({"code": -32603, "message": "Internal error"})
        self.assertEqual((error.code, error.data, error.said), (-32603, None, "Internal error"))
        error = self.dispatched({"code": -32603, "message": 7, "data": "a string"})
        self.assertEqual((error.code, error.data, error.said, str(error)), (-32603, None, None, "the agent refused: 7"))
        error = self.dispatched({"code": -32603, "data": {"a": 1}})
        self.assertEqual((error.data, error.said, str(error)), ({"a": 1}, None, "the agent refused: -32603"))
        error = self.dispatched({"code": "x", "message": "words"})
        self.assertEqual((error.code, error.said, str(error)), (None, "words", "the agent refused: words"))

    def test_a_plain_error_and_a_closed_program_carry_no_data_and_no_said(self):
        for error in (acp.AcpError("a words"), acp.AcpClosed("the program ended")):
            self.assertEqual((error.code, error.data, error.said), (None, None, None))

    def test_the_twelve_phrases_are_the_sdks_exactly(self):
        self.assertEqual(tuple(acp.CLAUDE_LIMIT_PREFIXES), CLAUDE_PREFIXES)
        self.assertEqual(len(set(CLAUDE_PREFIXES)), 12)

    def test_the_phrases_were_last_checked_against_the_sdk_the_lockfile_pins(self):
        lock = json.loads((HERE.parent / "agent_operator" / "agents" / "claude" / "package-lock.json").read_text())
        pinned = lock["packages"]["node_modules/@anthropic-ai/claude-agent-sdk"]["version"]
        self.assertEqual(pinned, acp.CLAUDE_LIMIT_PREFIXES_CHECKED_SDK, (
            "The pinned @anthropic-ai/claude-agent-sdk is now %s, but the plan-ran-out phrases were last checked "
            "against %s. Open the new SDK's sdk.d.ts (node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts), find "
            "USAGE_LIMIT_ERROR_PREFIXES, and re-copy its list exactly into CLAUDE_LIMIT_PREFIXES in "
            "app/agent_operator/acp.py and into CLAUDE_PREFIXES in this test. Then set "
            "CLAUDE_LIMIT_PREFIXES_CHECKED_SDK in acp.py to %s."
            % (pinned, acp.CLAUDE_LIMIT_PREFIXES_CHECKED_SDK, pinned)))

    def test_each_of_the_twelve_phrases_after_internal_error_is_a_used_up_claude_plan(self):
        for phrase in CLAUDE_PREFIXES:
            for rest in ("", " limit \u00b7 resets 3pm", ". Try again later."):
                with self.subTest(phrase=phrase, rest=rest):
                    self.assertIs(acp.plan_used_up("claude", refused(INTERNAL + phrase + rest, data={"errorKind": "rate_limit"})), True)
                    self.assertIs(acp.plan_used_up("claude", refused(INTERNAL + phrase + rest)), True)

    def test_a_claude_error_that_is_not_the_sdks_usage_limit_is_not_a_used_up_plan(self):
        for said, code, data in (
                (INTERNAL + "the plan's usage limit was reached", -32603, None),                 # the near miss
                (INTERNAL + "API Error: 429", -32603, {"errorKind": "rate_limit"}),               # a passing 429
                (INTERNAL + "", -32603, {"errorKind": "rate_limit"}),
                (INTERNAL + "Overloaded", -32603, None),
                ("Internal error", -32603, None),
                ("You've hit your limit \u00b7 resets 3pm", -32603, None),                        # no "Internal error: "
                ("internal error: You've hit your limit", -32603, None),                         # another case
                (" " + INTERNAL + "You've hit your limit", -32603, None),
                (INTERNAL + "Oh no. You've hit your limit", -32603, None),                       # not at its start
                (INTERNAL + "you've hit your limit", -32603, None),
                (INTERNAL + "You've hit your limit", -32602, None),                              # another code
                (INTERNAL + "You've hit your limit", -32000, None),
                (INTERNAL + "You've hit your limit", None, None),
                (None, -32603, {"errorKind": "rate_limit"}),
                (None, -32603, {"codexErrorInfo": "usageLimitExceeded"}),                        # Codex's shape is not Claude's
        ):
            with self.subTest(said=said, code=code):
                self.assertIs(acp.plan_used_up("claude", refused(said, code=code, data=data) if said is not None
                                               else acp.AcpError("the agent refused: x", code=code, data=data)), False)

    def test_a_closed_program_is_never_a_used_up_plan_whatever_it_says(self):
        for kind in ("claude", "codex"):
            closed = acp.AcpClosed("the agent ended", code=-32603, data={"codexErrorInfo": "usageLimitExceeded"},
                                   said=INTERNAL + "You've hit your limit")
            self.assertIs(acp.plan_used_up(kind, closed), False)

    def test_a_codex_usage_limit_is_a_used_up_plan_and_a_rate_limit_or_no_data_is_not(self):
        data = {"message": "You've hit your usage limit.", "codexErrorInfo": "usageLimitExceeded"}
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", data=data)), True)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", data={"codexErrorInfo": "usageLimitExceeded"})), True)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", data={**data, "codexErrorInfo": "rateLimitExceeded"})), False)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", data={"message": "You've hit your usage limit."})), False)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error")), False)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", data={})), False)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", code=-32602, data=data)), False)
        self.assertIs(acp.plan_used_up("codex", refused("Internal error", code=None, data=data)), False)
        # Claude's words in Codex's error are not Codex's signal
        self.assertIs(acp.plan_used_up("codex", refused(INTERNAL + "You've hit your limit")), False)

    def test_no_kind_and_no_error_are_never_a_used_up_plan(self):
        good = refused(INTERNAL + "You've hit your limit", data={"codexErrorInfo": "usageLimitExceeded"})
        for kind in (None, "", "fake", "Claude", "CODEX", 7):
            with self.subTest(kind=kind):
                self.assertIs(acp.plan_used_up(kind, good), False)
        for error in (None, "You've hit your limit", RuntimeError(INTERNAL + "You've hit your limit"), {"code": -32603}):
            with self.subTest(error=error):
                self.assertIs(acp.plan_used_up("claude", error), False)
                self.assertIs(acp.plan_used_up("codex", error), False)

    def test_the_network_words_were_last_checked_against_the_sdk_the_lockfile_pins(self):
        lock = json.loads((HERE.parent / "agent_operator" / "agents" / "claude" / "package-lock.json").read_text())
        pinned = lock["packages"]["node_modules/@anthropic-ai/claude-agent-sdk"]["version"]
        self.assertEqual(pinned, acp.CLAUDE_NETWORK_WORDS_CHECKED_SDK, (
            "The pinned @anthropic-ai/claude-agent-sdk is now %s, but the dropped-network words were last checked "
            "against %s. Read Claude Code's list of errors (code.claude.com/docs/en/errors), update "
            "CLAUDE_NETWORK_WORDS in app/agent_operator/acp.py, and set CLAUDE_NETWORK_WORDS_CHECKED_SDK to %s."
            % (pinned, acp.CLAUDE_NETWORK_WORDS_CHECKED_SDK, pinned)))

    def test_a_claude_error_with_a_connection_phrase_is_a_dropped_network(self):
        for words in acp.CLAUDE_NETWORK_WORDS:
            with self.subTest(words=words):
                self.assertIs(acp.network_lost("claude", refused(INTERNAL + "API Error: " + words + " (ENOTFOUND)")), True)
        real = INTERNAL + "API Error: Can't reach the API server \u2014 check your internet or DNS (ENOTFOUND)"
        self.assertIs(acp.network_lost("claude", refused(real)), True)

    def test_a_usage_limit_and_every_other_error_are_not_a_dropped_network(self):
        for said, code in ((INTERNAL + "You've hit your limit \u00b7 resets 3pm", -32603),
                           (INTERNAL + "You've hit your limit. Connection lost", -32603),     # the limit comes first
                           (INTERNAL + "API Error: 529 Overloaded", -32603),
                           (INTERNAL + "SSL certificate verification failed", -32603),
                           (INTERNAL + "something broke", -32603),
                           ("API Error: Connection lost", -32603),                            # no "Internal error: "
                           (INTERNAL + "Connection lost", -32602)):                            # another code
            with self.subTest(said=said):
                self.assertIs(acp.network_lost("claude", refused(said, code=code)), False)
        for error in (None, "Connection lost", acp.AcpClosed("Connection lost"), acp.AcpError("Connection lost")):
            self.assertIs(acp.network_lost("claude", error), False)
        self.assertIs(acp.network_lost(None, refused(INTERNAL + "Connection lost")), False)
        self.assertIs(acp.network_lost("fake", refused(INTERNAL + "Connection lost")), False)

    def test_a_workers_own_words_for_a_failure_tell_a_dropped_network_by_what_follows_the_api_error_start(self):
        real = "Agent \"auto-block step 7\" failed: " + NET
        for words in (NET, real,
                      WORKER_API + "API Error: Connection refused \u2014 a firewall or proxy may be blocking it (ECONNREFUSED)"):
            with self.subTest(words=words):
                self.assertIs(acp.worker_network_lost(words), True)
        for words in acp.CLAUDE_NETWORK_WORDS:
            with self.subTest(phrase=words):
                self.assertIs(acp.worker_network_lost(WORKER_API + "API Error: " + words + " (ENOTFOUND)"), True)

    def test_a_usage_limit_and_every_other_worker_failure_are_not_a_dropped_network(self):
        for words in (None, "", 7, ["Connection refused"],
                      WORKER_API + "You've hit your limit \u00b7 resets 3pm",
                      WORKER_API + "API Error: 529 Overloaded",
                      WORKER_API + "something broke",
                      "Agent \"Connection refused bug\" failed: " + WORKER_API + "API Error: 400 Bad Request",
                      "Agent \"Can't reach the API server\" failed: " + WORKER_API + "something broke",
                      "Agent \"Connection refused bug\" failed: it ran out of room",
                      "API Error: Connection lost",                  # not a worker's ending: no API error start
                      "Connection lost",
                      "ENOTFOUND, then " + WORKER_API + "something broke"):     # words before the start never count
            with self.subTest(words=words):
                self.assertIs(acp.worker_network_lost(words), False)

    def test_a_codex_connection_error_is_a_dropped_network_and_its_usage_limit_is_not(self):
        # the object form is what Turn.cut_off gives (the retry notice's codexErrorInfo); the adapter sends no
        # JSON-RPC error with the string form for these, which is kept as harmless
        for name in ("httpConnectionFailed", "responseStreamConnectionFailed", "responseStreamDisconnected"):
            with self.subTest(name=name):
                self.assertIs(acp.network_lost("codex", refused("Internal error", data={"codexErrorInfo": name})), True)
                self.assertIs(acp.network_lost("codex", refused("Internal error", data={"codexErrorInfo": {name: {}}})), True)
                self.assertIs(acp.network_lost("claude", refused("Internal error", data={"codexErrorInfo": name})), False)
        for data in ({"codexErrorInfo": "usageLimitExceeded"}, {"codexErrorInfo": "other"},
                     {"codexErrorInfo": "responseTooManyFailedAttempts"}, {}, None):
            self.assertIs(acp.network_lost("codex", refused("Internal error", data=data)), False)
        self.assertIs(acp.network_lost("codex", refused("Internal error", code=-32602,
                                                        data={"codexErrorInfo": "httpConnectionFailed"})), False)

    def test_the_claude_stand_ins_usage_limit_answer_is_a_used_up_plan_and_its_near_miss_is_not(self):
        error = self.handoff_error(self.client(FAKE_ACP_HANDOFF="out"))
        self.assertIs(acp.plan_used_up("claude", error), True)
        self.assertIs(acp.plan_used_up("codex", error), False)
        near = self.handoff_error(self.client(FAKE_ACP_HANDOFF="limit"))
        self.assertEqual(near.said, "Internal error: the plan's usage limit was reached")
        self.assertIs(acp.plan_used_up("claude", near), False)

    def test_a_partial_doc_comes_with_the_same_error(self):
        doc = self.dir / "doc.md"
        client = self.client(FAKE_ACP_HANDOFF="out-partial")
        error = self.handoff_error(client)
        self.assertIs(acp.plan_used_up("claude", error), True)
        self.assertEqual(doc.read_text(), "PARTIAL")
        # the program goes on after the error, as it does at a plan's limit
        self.assertEqual(client.prompt("still here").last_message(), "ECHO: still here")

    # -- a Codex turn cut off after Codex's own retries (Turn.cut_off)
    def notice(self, n=1):
        return {"sessionUpdate": "session_info_update", "_meta": {"codex": {"error": {
            "message": "Reconnecting... %d/5" % n, "willRetry": True,
            "codexErrorInfo": {"responseStreamDisconnected": {"httpStatusCode": None}}}}}}

    def chunk(self, text, mid=None):
        update = {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text}}
        if mid:
            update["messageId"] = mid
        return update

    def turn(self, updates, stop="end_turn"):
        turn = acp.Turn()
        for update in updates:
            turn.add(update)
        turn.stop_reason = stop
        return turn

    def test_retry_notices_then_id_less_error_text_is_a_cut_off_turn_and_the_text_is_not_kept(self):
        client = self.codex_client(FAKE_CODEX_TURN_ERROR=str(self.dir / "te.json"))
        (self.dir / "te.json").write_text(json.dumps({"left": 1, "kind": "network"}))
        turn = client.start_prompt("please fail here")
        with self.assertRaises(acp.AcpError) as raised:
            turn.wait(30)
        self.assertEqual([m for m in turn.messages if "stream disconnected" in m["text"]], [])
        self.assertEqual(turn.last_message(), "")
        error = raised.exception
        self.assertEqual(error.code, -32603)
        self.assertIn("responseStreamDisconnected", error.data["codexErrorInfo"])
        self.assertIs(acp.network_lost("codex", error), True)
        self.assertIs(acp.plan_used_up("codex", error), False)
        self.assertIn("stream disconnected", error.said)
        self.assertEqual(client.prompt("please fail here").last_message(), "ECHO: please fail here")

    def test_a_reply_with_an_id_after_a_retry_notice_is_no_error_whatever_it_says(self):
        client = self.codex_client(FAKE_CODEX_TURN_ERROR=str(self.dir / "te.json"))
        (self.dir / "te.json").write_text(json.dumps({"left": 1, "kind": "recovered"}))
        done = client.prompt("please fail here")
        self.assertIn("A network error came up", done.last_message())
        self.assertIsNone(done.error)
        turn = self.turn([self.notice(), self.chunk("the stream disconnected", "m1")])
        self.assertIsNone(turn.cut_off())

    def test_a_tool_call_after_a_retry_notice_means_the_turn_got_going_again(self):
        turn = self.turn([self.notice(), {"sessionUpdate": "tool_call", "toolCallId": "c1", "title": "x"},
                          self.chunk("stream disconnected\n\n")])
        self.assertIsNone(turn.cut_off())
        turn = self.turn([self.notice(), {"sessionUpdate": "agent_thought_chunk",
                                          "content": {"type": "text", "text": "hm"}}, self.chunk("x\n\n")])
        self.assertIsNone(turn.cut_off())

    def test_id_less_text_with_no_retry_notice_is_no_error(self):
        self.assertIsNone(self.turn([self.chunk("stream disconnected before completion\n\n")]).cut_off())

    def test_a_notice_with_nothing_after_it_and_a_cancelled_turn_are_no_error(self):
        self.assertIsNone(self.turn([self.notice()]).cut_off())
        self.assertIsNone(self.turn([self.notice(), self.chunk("stream disconnected\n\n")], "cancelled").cut_off())
        self.assertIsNone(self.turn([self.notice(), self.chunk("   \n")]).cut_off())

    def test_a_turn_with_no_codex_notice_is_unchanged(self):
        turn = self.turn([self.chunk("hello", "m1"), {"sessionUpdate": "session_info_update", "title": "x"}])
        self.assertIsNone(turn.cut_off())
        self.assertEqual(turn.last_message(), "hello")

    def test_the_cut_off_signs_were_last_checked_against_the_codex_acp_the_lockfile_pins(self):
        lock = json.loads((HERE.parent / "agent_operator" / "agents" / "codex" / "package-lock.json").read_text())
        pinned = lock["packages"]["node_modules/@agentclientprotocol/codex-acp"]["version"]
        self.assertEqual(pinned, acp.CODEX_CUT_OFF_CHECKED_ACP, (
            "The pinned @agentclientprotocol/codex-acp is now %s, but the retry notice and the id-less error text "
            "were last checked against %s. Re-read createErrorEvent in its dist/index.js, update Turn.cut_off if "
            "needed, and set CODEX_CUT_OFF_CHECKED_ACP to %s." % (pinned, acp.CODEX_CUT_OFF_CHECKED_ACP, pinned)))

    def test_the_codex_stand_ins_usage_limit_answer_is_a_used_up_plan_and_its_rate_limit_is_not(self):
        client = self.codex_client(FAKE_CODEX_HANDOFF="out")
        error = self.handoff_error(client)
        self.assertEqual((error.code, error.said), (-32603, "Internal error"))
        self.assertEqual(error.data, {"message": "You've hit your usage limit.", "codexErrorInfo": "usageLimitExceeded"})
        self.assertIs(acp.plan_used_up("codex", error), True)
        self.assertIs(acp.plan_used_up("claude", error), False)
        self.assertEqual(client.prompt("still here").last_message(), "ECHO: still here")
        passing = self.handoff_error(self.codex_client(FAKE_CODEX_HANDOFF="ratelimit"))
        self.assertEqual(passing.data["codexErrorInfo"], "rateLimitExceeded")
        self.assertIs(acp.plan_used_up("codex", passing), False)

    def test_the_codex_stand_ins_usage_limit_modes_answer_only_the_turn_asking_for_the_handoff_skill(self):
        client = self.codex_client(FAKE_CODEX_HANDOFF="out")
        self.assertEqual(client.prompt("an ordinary card").last_message(), "ECHO: an ordinary card")


class History(FakeAgent):
    """What session/load sends back goes to the sink resume_session is given, and nowhere else."""

    def program(self, kind="claude", on_update=None, limits_file=None, **env):
        """A started, initialized client on a stand-in, with no session yet."""
        if kind == "claude":
            argv, extra = agents.launch("fake", fake_table(**env))
        else:
            argv, extra = agents.launch("fake", {"fake": {"label": "The fake Codex", "program": sys.executable,
                                                         "args": [FAKE_CODEX], "env": env}})
        client = acp.Client(argv, self.dir, extra, on_update=on_update, limits_file=limits_file)
        self.clients.append(client)
        client.start()
        client.initialize()
        return client

    def recorded(self, *prompts):
        """A file of prompts, as the stand-ins record them (FAKE_ACP_PROMPTS), which each replays on a load."""
        path = self.dir / "prompts"
        path.write_text("".join(json.dumps({"prompt": p}) + "\n" for p in prompts))
        return str(path)

    def replayed(self, kind, how="load", **env):
        """(the updates the sink got, the updates on_update got) for a conversation loaded or resumed."""
        seen, heard = [], []
        first = "fake-session-1" if kind == "claude" else "fake-codex-1"
        client = self.program(kind, on_update=heard.append, FAKE_ACP_WAY="resume",
                              FAKE_ACP_PROMPTS=self.recorded("first words\nthe first last line", "second words"),
                              **env)
        client.resume_session(first, str(self.dir), how, history=seen.append)
        return seen, heard, client

    def test_a_load_hands_every_replayed_update_in_order_to_the_sink_and_none_to_on_update(self):
        for kind in ("claude", "codex"):
            with self.subTest(kind):
                seen, heard, client = self.replayed(kind)
                self.assertEqual([u["sessionUpdate"] for u in seen],
                                 ["user_message_chunk", "agent_message_chunk", "usage_update",
                                  "user_message_chunk", "agent_message_chunk",
                                  "user_message_chunk", "agent_message_chunk", "tool_call", "tool_call_update"])
                self.assertEqual(seen[0]["content"]["text"], "HISTORY user words")
                self.assertEqual(seen[3]["content"]["text"], "first words\nthe first last line")
                self.assertEqual(seen[4]["content"]["text"], "ECHO: the first last line")
                self.assertEqual(seen[6]["content"]["text"], "ECHO: second words")
                self.assertEqual((seen[7]["title"], seen[7]["rawInput"]), ("Read a file", {"path": "x"}))
                self.assertEqual(seen[8]["content"][0]["content"]["text"], "FILE TEXT")
                self.assertEqual(heard, [])
                # the sink is let go once the load is over: what comes later is the session's own
                before = len(seen)
                client.prompt("a card after the load")
                self.assertEqual(len(seen), before)
                self.assertIsNone(client._history)
                self.assertFalse(client._replaying)

    def test_a_resume_sends_no_history_and_the_sink_is_never_called(self):
        seen, heard, client = self.replayed("claude", "resume")
        self.assertEqual((seen, heard), ([], []))
        self.assertIsNone(client._history)

    def test_a_load_with_no_sink_throws_the_history_away_as_before(self):
        heard = []
        client = self.program("claude", on_update=heard.append, FAKE_ACP_WAY="load")
        client.resume_session("fake-session-1", str(self.dir), "load")
        self.assertEqual(heard, [])

    def test_only_an_update_of_the_loaded_session_goes_to_the_sink_while_the_load_is_under_way(self):
        client = acp.Client(["not-started"], self.dir)
        seen = []
        client.session_id, client._history, client._replaying = "mine", seen.append, True
        update = {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "x"}}
        client._on_update({"sessionId": "another", "update": update})
        client._on_update({"sessionId": "mine", "update": update})
        client._on_update({"sessionId": "mine", "update": "not an update"})
        self.assertEqual(seen, [update])
        client._replaying = False
        client._on_update({"sessionId": "mine", "update": update})
        self.assertEqual(seen, [update])        # nothing outside a load

    def test_a_sink_that_fails_does_not_stop_the_load(self):
        calls = []

        def broken(update):
            calls.append(update["sessionUpdate"])
            raise RuntimeError("the sink broke")

        client = self.program("claude", FAKE_ACP_WAY="load")
        client.resume_session("fake-session-1", str(self.dir), "load", history=broken)
        self.assertEqual(calls[:3], ["user_message_chunk", "agent_message_chunk", "usage_update"])
        self.assertEqual(client.prompt("still here").last_message(), "ECHO: still here")

    def test_a_load_the_agent_refuses_lets_the_sink_go_too(self):
        client = self.program("claude", FAKE_ACP_WAY="load")
        with self.assertRaises(acp.AcpError) as raised:
            client.resume_session("fake-session-9", str(self.dir), "load", history=lambda update: None)
        self.assertTrue(acp.not_found(raised.exception))
        self.assertIsNone(client._history)
        self.assertFalse(client._replaying)

    def test_the_limits_file_is_never_fed_a_replayed_report_though_the_sink_gets_it(self):
        limits = self.dir / "claude-limits.json"
        seen = []
        client = self.program("claude", limits_file=str(limits), FAKE_ACP_WAY="load")
        client.session_id = "mine"
        client._history, client._replaying = seen.append, True
        five = {"utilization": 0.99, "resetsAt": 4000000000}
        update = {"sessionUpdate": "usage_update", "used": 1, "size": 2,
                  "_meta": {"_claude/rateLimit": {"rateLimitType": "five_hour", "status": "allowed",
                                                  "unifiedWindows": {"five_hour": five}}}}
        client._on_update({"sessionId": "mine", "update": update})
        self.assertEqual(seen, [update])
        self.assertFalse(limits.exists())
        client._history = client._replaying = None      # the same report outside a load is written
        client._on_update({"sessionId": "mine", "update": update})
        self.assertTrue(limits.exists())

    def test_codex_stand_in_offers_what_the_real_adapter_does_and_gives_each_session_its_own_id(self):
        log, sessions = self.dir / "log", self.dir / "codex-sessions"
        client = self.program("codex", FAKE_ACP_LOG=str(log), FAKE_CODEX_SESSIONS=str(sessions))
        self.assertEqual(client.capabilities["sessionCapabilities"], {"resume": {}, "close": {}, "additionalDirectories": {}})
        self.assertTrue(client.capabilities["loadSession"])
        added = str(self.dir / "handoffs")
        client.new_session(str(self.dir), directories=[added])
        self.assertEqual(client.session_id, "fake-codex-1")
        client.new_session(str(self.dir))
        self.assertEqual(client.session_id, "fake-codex-2")
        self.assertEqual(json.loads(sessions.read_text()), ["fake-codex-1", "fake-codex-2"])
        # a conversation a program before it opened is known to the next program
        again = self.program("codex", FAKE_ACP_LOG=str(log), FAKE_CODEX_SESSIONS=str(sessions))
        again.resume_session("fake-codex-1", str(self.dir), "resume")
        again.resume_session("fake-codex-2", str(self.dir), "load", directories=[added])
        self.assertTrue(again.close_session())
        with self.assertRaises(acp.AcpError) as raised:
            again.resume_session("fake-codex-3", str(self.dir), "load")
        self.assertTrue(acp.not_found(raised.exception))
        seen = [json.loads(line) for line in log.read_text().splitlines()]
        self.assertEqual([e["directories"] for e in seen if "directories" in e],
                         [{"how": "new", "folders": [added]}, {"how": "load", "folders": [added]}])
        self.assertEqual([(e["picked_up"]["how"], e["picked_up"]["sessionId"]) for e in seen if "picked_up" in e],
                         [("resume", "fake-codex-1"), ("load", "fake-codex-2")])
        self.assertEqual([e["closed"] for e in seen if "closed" in e], ["fake-codex-2"])

    def test_codex_stand_in_keeps_its_one_session_id_when_no_file_is_given(self):
        client = self.program("codex")
        client.new_session(str(self.dir))
        first = client.session_id
        client.new_session(str(self.dir))
        self.assertEqual((first, client.session_id), ("fake-codex-1", "fake-codex-1"))

    def test_the_claude_stand_in_can_offer_resume_and_no_load(self):
        client = self.program("claude", FAKE_ACP_WAY="resume-only")
        self.assertFalse(client.capabilities["loadSession"])
        self.assertEqual(acp.way_back(client.capabilities), "resume")
        client.resume_session("fake-session-1", str(self.dir), "resume")


def _ended(pid):
    """Whether pid is gone, a zombie its parent has not reaped yet counting as gone."""
    seen = acp.process_table()
    return seen is not None and (pid not in seen or seen[pid][1].startswith("Z"))


class OneCard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-acp-board-", dir="/tmp")).resolve()
        # the board with its lock on, as a real board runs, and the operator's calls with its mark
        # (the key it shares with the board, data/operator/operator.key): the operator asks the board
        # for its proof with no key at every call, and only the lock's answer keeps the connection the
        # call then goes on (a test board with its lock off ends every connection with its answer),
        # and on a locked board only the operator listens on a lane
        cls.board = WindowBoard(cls.root)
        cls.board.extra_env = {"FACILITATOR_TEST_LOCK": "1"}
        assert cls.board.port != 8877
        try:
            cls.board.start()
            folder = cls.board.data / "operator"
            folder.mkdir(mode=0o700)
            (folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            assert agent_operator.make_secret(folder / "operator.key")
        except BaseException:
            cls.board.stop()
            shutil.rmtree(cls.root, ignore_errors=True)
            raise
        (cls.board.home / "demo").mkdir()
        cls.lane = cls.board.add_project("demo", cls.board.home / "demo")
        cls.api = cards.Board(cls.board.base, cls.board.key_file, folder / "operator.key")

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    def agent(self):
        argv, extra = agents.launch("fake", fake_table())
        client = acp.Client(argv, self.board.home / "demo", extra)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.board.home / "demo"))
        return client

    def test_the_answer_lands_on_the_card_and_the_claim_is_released(self):
        card = self.board.new_card(self.lane, "A question")
        self.board.say(card, "hello there")
        client = self.agent()
        done = cards.serve_card(self.api, self.lane, "fake", client.prompt, wait_seconds=20)
        self.assertEqual((done["card"], done["reply"], done["why"]), (card, "ECHO: hello there", None))
        self.assertEqual(len(done["turns"]), 1)
        landed = self.board.card(card)
        self.assertEqual(landed["reply"], "ECHO: hello there")
        self.assertEqual(landed["agent"], "fake")
        self.assertFalse(self.board.holds_claim(self.lane))
        self.assertIsNone(cards.serve_card(self.api, self.lane, "fake", client.prompt, wait_seconds=1))

    def test_words_that_come_during_the_turn_are_handed_over_before_the_reply(self):
        card = self.board.new_card(self.lane, "Two thoughts")
        self.board.say(card, "first thought")
        client = self.agent()
        asked = []

        def ask(text):
            asked.append(text)
            if len(asked) == 1:
                self.board.say(card, "second thought")
                time.sleep(4)       # the board holds new words back while the person may still be typing
            return client.prompt(text)

        done = cards.serve_card(self.api, self.lane, "fake", ask, wait_seconds=20)
        self.assertEqual(len(asked), 2)
        self.assertIn("second thought", asked[1])
        self.assertEqual(done["reply"], "ECHO: second thought")
        self.assertEqual(self.board.card(card)["reply"], "ECHO: second thought")
        self.assertFalse(self.board.holds_claim(self.lane))

    def test_a_follow_up_that_went_off_reaches_the_agent_and_its_reply_answers_it(self):
        card = self.board.new_card(self.lane, "Phone logs")
        work = self.board.new_card(self.lane, "Fix the freeze")
        latest = time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 30 * 86400))
        status, made = self.board.call("POST", "/schedule?box=%s&agent=opus" % card,
                                       json.dumps({"text": "Check the logs again", "after": work, "latest": latest}))
        self.assertEqual(status, 200, made)
        # the work is done when the person moves its card, which has no branch, to Done: the board sees that itself
        status, pressed = self.board.call("POST", "/done?box=%s&v=1" % work, "", page=True)
        self.assertEqual(status, 200, pressed)
        client = self.agent()
        asked = []

        def ask(text):
            asked.append(text)
            return client.prompt(text)

        done = cards.serve_card(self.api, self.lane, "fake", ask, wait_seconds=20)
        self.assertEqual((done["card"], len(asked)), (card, 1), done)
        self.assertTrue(asked[0].startswith(
            'Card %s: Phone logs\n\nFollow-up from the board, not the person\'s words:\n'
            'Rule %s: card %s ("Fix the freeze") is done (moved).' % (card, made["id"], work)), asked[0])
        self.assertIn("\nCheck the logs again\nDetails: id: %s; " % made["id"], asked[0])
        self.assertIn("; followUp: event; on: card.done; card: %s; " % work, asked[0])
        self.assertTrue(done["reply"].startswith("ECHO: Details: id: "), done)
        self.assertEqual(self.board.card(card)["reply"], done["reply"])
        # the reply answered it: nothing waits for the lane, and the history says who answered
        self.assertFalse(self.board.holds_claim(self.lane))
        self.assertEqual(self.board.call("GET", "/unread?project=" + self.lane)[1], {"queued": 0, "claimed": 0})
        status, history = self.board.call("GET", "/schedules/history?box=%s&id=%s" % (card, made["id"]))
        self.assertEqual(status, 200, history)
        answered = history["events"][0]
        self.assertEqual((answered["event"], answered["by"], answered["details"]["line"]),
                         ("answered", "fake", asked[0].split("\n")[3]))


    def put_away(self, card, route="done"):
        status, said = self.board.call("POST", "/%s?box=%s&v=1" % (route, card), "", page=True)
        self.assertEqual(status, 200, said)

    def test_a_reply_that_lands_on_a_card_put_away_during_the_turn_is_named_for_the_operator_to_tell(self):
        card = self.board.new_card(self.lane, "Put away meanwhile")
        self.board.say(card, "look at this")
        client = self.agent()
        asked = []

        def ask(text):
            asked.append(text)
            self.put_away(card)         # the person files it while the agent works
            return client.prompt(text)

        done = cards.serve_card(self.api, self.lane, "fake", ask, wait_seconds=20)
        self.assertEqual((done["card"], done["reply"], done["filed"]), (card, "ECHO: look at this", "done"))
        self.assertNotIn("The person put this card in", asked[0])
        landed = self.board.card(card)
        self.assertEqual((landed["reply"], landed["done"]), (done["reply"], True), "it stays where it was put")

    def test_a_card_put_away_before_the_claim_is_told_in_the_claim_and_not_again_after_the_reply(self):
        card = self.board.new_card(self.lane, "Put away first")
        self.board.say(card, "thanks, closing this")
        self.put_away(card)
        client = self.agent()
        asked = []

        def ask(text):
            asked.append(text)
            return client.prompt(text)

        done = cards.serve_card(self.api, self.lane, "fake", ask, wait_seconds=20)
        self.assertEqual((done["card"], done["filed"]), (card, None))
        self.assertIn("The person put this card in Done after writing to it, and it stays there", asked[0])
        self.assertIn("POST /doing?box=%s" % card, asked[0])
        self.assertTrue(self.board.card(card)["done"])

    def test_a_request_for_an_ok_brings_its_card_back_to_doing(self):
        card = self.board.new_card(self.lane, "Asks while put away")
        self.put_away(card)
        self.assertTrue(self.board.card(card)["done"])
        posted = cards.post_ask(self.api, card, "May I run the tests?", op="a" * 16)
        self.assertEqual(posted["ok"], True)
        landed = self.board.card(card)
        self.assertEqual((landed["done"], landed["reply"]), (False, "May I run the tests?"))


# a reminder and a follow-up as /wait hands them over in reminder_messages
REMINDER = {"from": "reminder", "id": "r7", "due": "2026-11-05T09:00:00-08:00", "late": 0, "skipped": 0,
            "missed": 1, "every": "3 days at 9:00 AM", "words": "every 3 days at 9:00 AM",
            "next": "2026-11-08T09:00:00-08:00", "last": False, "zone": "America/Los_Angeles", "by": "opus",
            "made": "2026-11-01T10:00:00-08:00", "snoozed": None,
            "text": "Check 3 days of phone logs for freezes",
            "line": "Reminder r7, due Thu Nov 5, 9:00 AM PST, missed once while the board was off. "
                    "Repeats every 3 days at 9:00 AM, next Sun Nov 8, 9:00 AM PST.",
            "ts": 1793120400.0}
FOLLOW_UP = {"from": "reminder", "id": "r9", "due": "2026-11-05T11:00:00-08:00", "late": 0, "skipped": 0,
             "missed": 0, "followUp": "done", "after": {"box": "m3", "title": "Fix the freeze"}, "markedBy": "opus",
             "latest": "2026-11-20T17:00:00-08:00", "next": None, "last": True, "zone": "America/Los_Angeles",
             "by": "opus", "made": "2026-11-02T10:00:00-08:00", "snoozed": None,
             "text": "Check the phone logs again once the fix is in",
             "line": 'Follow-up r9: the work on "Fix the freeze" was marked done Thu Nov 5, 11:00 AM PST.',
             "ts": 1793127600.0}


class WholeStep(unittest.TestCase):
    """The step as data (steps.record), fed the messages the Claude and Codex agents send, with no program."""

    def setUp(self):
        self.steps, self.asked = [], []
        self.client = acp.Client(["x"], "/", on_permission=self.asked.append, on_blocked=self.steps.append)
        self.client.session_id = "s1"
        self.client._send = lambda message: None

    def update(self, **update):
        self.client._dispatch({"jsonrpc": "2.0", "method": "session/update",
                               "params": {"sessionId": "s1", "update": update}})

    def call(self, ident, title="Bash", command=None, description=None, tool="Bash", air=None, **more):
        raw = {}
        if command is not None:
            raw["command"] = command
        if description is not None:
            raw["description"] = description
        meta = {"claudeCode": {"toolName": tool}}
        if air:
            meta["jetbrains"] = {"air": air}
        self.update(sessionUpdate="tool_call", toolCallId=ident, title=title, status="pending", kind="execute",
                    rawInput=raw, _meta=meta, **more)

    def block(self, ident, reason="Risky"):
        self.update(sessionUpdate="tool_call_update", toolCallId=ident, status="failed",
                    content=[{"type": "content", "content": {"type": "text", "text": "Permission denied: " + reason}}],
                    _meta={"claudeCode": {"toolResponse": {"decisionReasonType": "classifier"}}})

    def request(self, ident, call, options=None, **params):
        options = options or [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]
        self.client._dispatch({"jsonrpc": "2.0", "id": ident, "method": "session/request_permission",
                               "params": dict({"sessionId": "s1", "toolCall": call, "options": options}, **params)})
        self.assertTrue(until(lambda: any(r.id == ident for r in self.asked), 5))
        return [r for r in self.asked if r.id == ident][0]

    def test_a_long_command_is_kept_whole_with_its_description_and_tool(self):
        command = "for i in $(seq 1 100); do echo line-%d; done; " % 7 + "echo " + "x" * 1200
        self.assertGreater(len(command), 1200)
        self.call("c1", title=command, command=command, description="Echo some lines")
        self.block("c1")
        (step,) = self.steps
        self.assertEqual((step["command"], step["name"], step["tool"], step["state"], step["reason"]),
                         (command, "Echo some lines", "Bash", "carried", "Risky"))
        self.assertNotIn("cut", step)
        self.assertEqual(step["title"], " ".join(command.split())[:299] + "\u2026")     # the old line is as before

    def test_the_description_comes_from_the_air_command_title_when_rawinput_has_none(self):
        self.call("c1", command="ls", air={"commandTitle": "List the folder"})
        self.block("c1")
        self.assertEqual(self.steps[0]["name"], "List the folder")
        self.call("c2", command="ls", description="From rawInput", air={"commandTitle": "From the title"})
        self.block("c2")
        self.assertEqual(self.steps[1]["name"], "From rawInput")

    def test_the_first_of_two_updates_is_not_lost_when_the_second_lacks_a_field(self):
        self.call("c1", title="Bash", command="rm -rf build", description="Clear the build")
        self.update(sessionUpdate="tool_call_update", toolCallId="c1", status="in_progress", title="Terminal")
        self.block("c1")
        step = self.steps[0]
        self.assertEqual((step["command"], step["name"], step["tool"]), ("rm -rf build", "Clear the build", "Bash"))
        # a later update that does carry a field replaces the earlier one
        self.call("c2", title="npm i", command=None)
        self.update(sessionUpdate="tool_call_update", toolCallId="c2", rawInput={"command": "npm install"})
        self.block("c2")
        self.assertEqual(self.steps[1]["command"], "npm install")

    def test_other_tools_use_the_call_title_as_the_command(self):
        self.update(sessionUpdate="tool_call", toolCallId="w1", title="Fetch https://example.com/page", status="pending",
                    kind="fetch", rawInput={"url": "https://example.com/page"}, _meta={"claudeCode": {"toolName": "WebFetch"}})
        self.update(sessionUpdate="tool_call", toolCallId="a1", title="Research the parser", status="pending",
                    kind="think", rawInput={"description": "Research the parser"}, _meta={"claudeCode": {"toolName": "Agent"}})
        self.block("w1")
        self.block("a1")
        web, agent = self.steps
        self.assertEqual((web["tool"], web["command"], web["name"]), ("WebFetch", "Fetch https://example.com/page", None))
        self.assertEqual((agent["tool"], agent["command"], agent["name"]), ("Agent", "Research the parser", "Research the parser"))

    def test_the_tool_is_the_kind_when_there_is_no_tool_name(self):
        self.update(sessionUpdate="tool_call", toolCallId="k1", title="ls", status="pending", kind="execute")
        self.block("k1")
        self.assertEqual(self.steps[0]["tool"], "execute")

    def test_a_codex_review_step_has_no_name_and_its_command_whole(self):
        long = "python3 -c '" + "print(1);" * 120 + "'"
        update = {"sessionUpdate": "tool_call_update", "toolCallId": "guardian_assessment:r1", "status": "failed",
                  "content": [{"type": "content", "content": {"type": "text", "text":
                               "Auto review denied\nAction: shell " + long + "\nRationale: It sends data out."}}]}
        self.update(**update)
        (step,) = self.steps
        self.assertEqual((step["command"], step["name"], step["reason"], step["state"]),
                         (long, None, "It sends data out", "carried"))
        self.assertEqual(len(step["title"]), acp.TITLE_SHOWN)

    def test_a_request_takes_its_step_from_the_remembered_call(self):
        self.call("c1", title="ls", command="ls -la ~", description="List home", tool="Bash")
        request = self.request(1, {"toolCallId": "c1", "title": "ls", "rawInput": {"command": "other"}})
        self.assertEqual(request.step, {"id": "c1", "name": "List home", "command": "ls -la ~", "tool": "Bash",
                                        "reason": None, "state": "waiting"})

    def test_a_request_takes_its_step_from_its_own_tool_call_when_none_is_remembered(self):
        request = self.request(2, {"toolCallId": "unseen", "title": "rm x", "rawInput": {"command": "rm -rf x",
                                                                                     "description": "Remove x"},
                                   "kind": "execute"})
        self.assertEqual((request.step["id"], request.step["command"], request.step["name"], request.step["tool"]),
                         ("unseen", "rm -rf x", "Remove x", "execute"))

    def test_a_request_with_no_tool_name_takes_the_remembered_calls(self):
        self.call("c1", command="make", tool="Monitor")
        request = self.request(3, {"toolCallId": "c1", "title": "make", "rawInput": {"command": "make"},
                                   "_meta": {"jetbrains": {"air": {"commandTitle": "Build"}}}})
        self.assertEqual((request.step["tool"], request.step["command"]), ("Monitor", "make"))
        # and the request's own call has the AIR title when the remembered call had none
        self.assertEqual(request.step["name"], "Build")

    def test_a_requests_reason_comes_from_the_air_permission_description(self):
        # the adapter (claude-agent-acp) puts the request's _meta on the request, beside toolCall, not inside it
        meta = {"jetbrains": {"air": {"permission": {"description": "Run a command. Reason: It writes outside the project."}}}}
        request = self.request(4, {"toolCallId": "r1", "title": "touch /etc/x", "rawInput": {"command": "touch /etc/x"}},
                               _meta=meta)
        self.assertEqual(request.step["reason"], "It writes outside the project.")
        other = self.request(5, {"toolCallId": "r2", "title": "ls"}, _meta={"jetbrains": {"air": {
            "permission": {"description": "No reason here"}}}})
        self.assertIsNone(other.step["reason"])
        self.assertIsNone(self.request(8, {"toolCallId": "r3", "title": "ls"}).step["reason"])

    def test_a_tool_call_id_that_is_not_text_is_still_asked(self):
        for number, ident in enumerate((["c1"], {"a": 1}, 7, None, "", True), start=60):
            request = self.request(number, {"toolCallId": ident, "title": "ls -la", "rawInput": {"command": "ls -la"}})
            self.assertEqual((request.step["command"], request.step["state"]), ("ls -la", "waiting"))
            self.assertIsInstance(request.step["id"], str)

    def test_a_command_of_9000_characters_is_kept_to_8000_and_marked(self):
        command = "echo " + "y" * 8995
        self.assertEqual(len(command), 9000)
        self.call("c1", command=command)
        self.block("c1")
        step = self.steps[0]
        self.assertEqual((step["command"], step["cut"]), (command[:acp.COMMAND_KEPT], True))
        self.assertEqual(acp.COMMAND_KEPT, 8000)
        request = self.request(6, {"toolCallId": "c1", "title": "echo", "rawInput": {"command": command}})
        self.assertEqual((len(request.step["command"]), request.step["cut"]), (8000, True))

    def test_secrets_are_masked_in_the_command_and_the_title_of_a_step_and_a_request(self):
        command = "curl -H 'Authorization: Bearer abcdef123456' https://x.test; export API_KEY=hunter2"
        self.call("c1", title=command, command=command)
        self.block("c1")
        step = self.steps[0]
        for text in (step["command"], step["title"]):
            self.assertNotIn("abcdef123456", text)
            self.assertNotIn("hunter2", text)
        self.assertIn("[hidden]", step["command"])
        request = self.request(7, {"toolCallId": "c1", "title": command})
        self.assertNotIn("hunter2", request.step["command"])

    def test_a_cut_never_shows_part_of_a_key_in_a_title_a_reason_or_a_request(self):
        key = "sk-ant-api03-abcdefghijklmnopqrstuvwx"
        for lead in (260, 275, 281, 290):       # the 300-character cut falls inside the key, or just after its start
            title = "x" * lead + " " + key + " and the rest of the line"
            self.call("c%d" % lead, title=title, command="ls")
            self.update(sessionUpdate="tool_call_update", toolCallId="c%d" % lead, title=title)
            self.block("c%d" % lead, "r" * (lead - 100) + " " + key + " is shown")
            step = self.steps[-1]
            for text in (step["title"], step["reason"], self.client.title("c%d" % lead)):
                self.assertNotIn("sk-ant", text)
                self.assertNotIn("sk-a", text)
                self.assertLessEqual(len(text), 300)
            self.assertIn("[hidden]", step["title"])
            request = self.request(20 + lead, {"toolCallId": "q%d" % lead, "title": title})
            self.assertNotIn("sk-a", request.title)
            self.assertIn("[hidden]", request.title)
            self.assertLessEqual(len(request.title), acp.TITLE_SHOWN)
        # a short title and a plain one are as they were
        request = self.request(40, {"toolCallId": "q1", "title": "Run  ls\n-la"})
        self.assertEqual(request.title, "Run ls -la")

    def test_a_codex_reviews_step_and_reason_are_masked_before_they_are_cut(self):
        key = "ghp_" + "abcdefghij" * 4
        update = {"sessionUpdate": "tool_call_update", "toolCallId": "guardian_assessment:r2", "status": "failed",
                  "content": [{"type": "content", "content": {"type": "text", "text":
                               "Auto review denied\nAction: shell echo " + "x" * 285 + " " + key
                               + " now\nRationale: " + "r" * 190 + " " + key + " goes out."}}]}
        self.update(**update)
        (step,) = self.steps
        for text in (step["title"], step["reason"], step["command"]):
            self.assertNotIn("ghp_", text)
        self.assertIn("[hidden]", step["title"])
        self.assertIn("[hidden]", step["command"])
        self.assertLessEqual((len(step["title"]), len(step["reason"])), (acp.TITLE_SHOWN, 300))

    def test_a_step_seen_again_only_gains_its_reason(self):
        self.call("c1", command="ls")
        self.update(sessionUpdate="tool_call_update", toolCallId="c1", status="failed",
                    _meta={"claudeCode": {"nonExecutionKind": "automode_denied"}})
        self.block("c1", "Late reason")
        self.assertEqual(len(self.steps), 1)
        self.assertEqual(self.steps[0]["reason"], "Late reason")


class Prompt(unittest.TestCase):
    def test_a_claim_holding_only_a_reminder_gives_its_line_words_and_details(self):
        claim = {"box": "m12", "title": "Phone logs", "messages": [], "message_via": [], "message_by": [],
                 "message_agent": [], "reminder_messages": [REMINDER]}
        self.assertEqual(cards.prompt_text(claim), (
            "Card m12: Phone logs\n\n"
            "Reminder from the board, not the person's words:\n"
            "Reminder r7, due Thu Nov 5, 9:00 AM PST, missed once while the board was off. "
            "Repeats every 3 days at 9:00 AM, next Sun Nov 8, 9:00 AM PST.\n"
            "Check 3 days of phone logs for freezes\n"
            "Details: id: r7; due: 2026-11-05T09:00:00-08:00; late: 0; skipped: 0; missed: 1; "
            "every: 3 days at 9:00 AM; words: every 3 days at 9:00 AM; next: 2026-11-08T09:00:00-08:00; last: no; "
            "zone: America/Los_Angeles; by: opus; made: 2026-11-01T10:00:00-08:00; snoozed: none"))
        self.assertNotIn("Message from", cards.prompt_text(claim))

    def test_a_claim_holding_both_gives_the_persons_words_then_each_reminder(self):
        claim = {"box": "m12", "title": "Phone logs", "messages": ["and look at the battery too"],
                 "message_via": ["mini"], "message_by": [None], "message_agent": [None],
                 "reminder_messages": [REMINDER, FOLLOW_UP]}
        text = cards.prompt_text(claim)
        person, reminder, follow_up = text.split("\n\n")[1:]
        self.assertEqual(person, "Message from the person, typed in the small card:\nand look at the battery too")
        self.assertTrue(reminder.startswith("Reminder from the board, not the person's words:\nReminder r7, due "))
        self.assertIn("\nCheck 3 days of phone logs for freezes\nDetails: id: r7;", reminder)
        self.assertEqual(follow_up.split("\n")[:3], [
            "Follow-up from the board, not the person's words:",
            'Follow-up r9: the work on "Fix the freeze" was marked done Thu Nov 5, 11:00 AM PST.',
            "Check the phone logs again once the fix is in"])
        self.assertIn("; followUp: done; after: box m3, title Fix the freeze; markedBy: opus; "
                      "latest: 2026-11-20T17:00:00-08:00; next: none; last: yes;", follow_up)

    def test_dictated_messages_come_marked_as_dictated_and_never_as_spoken(self):
        claim = {"box": "m12", "title": "Phone logs",
                 "messages": ["check the battery", "and the logs", "and the fan", "say it out loud"],
                 "message_via": ["dictation", "mini-dictation", None, "voice"],
                 "message_by": [None, None, None, None], "message_agent": [None, None, None, None]}
        dictated, small, typed, spoken = cards.prompt_text(claim).split("\n\n")[1:]
        self.assertEqual(dictated, "Message from the person, dictated with speech to text:\ncheck the battery")
        # the small card's mark stays at its head, which is what keeps its answer short
        self.assertEqual(small, "Message from the person, typed in the small card, dictated with speech to text:\n"
                                "and the logs")
        self.assertEqual(typed, "Message from the person:\nand the fan")
        self.assertEqual(spoken, "Message from the person, spoken:\nsay it out loud")

    def test_words_typed_in_the_widget_come_marked_with_the_widget_and_item_after_the_cards_words(self):
        claim = {"box": "m12", "title": "Issue review", "messages": ["the third one is a duplicate"],
                 "message_via": [None], "message_by": [None], "message_agent": [None],
                 "widget_messages": [{"from": "widget", "widget": "tasks", "about": "task-7",
                                      "text": "same bug as task 3?", "ts": 1793814111.3},
                                     {"from": "widget", "widget": "tasks", "about": "task-9",
                                      "text": "file this one", "ts": 1793814120.0}],
                 "reminder_messages": [REMINDER]}
        text = cards.prompt_text(claim)
        person, first, second, reminder = text.split("\n\n")[1:]
        self.assertEqual(person, "Message from the person:\nthe third one is a duplicate")
        self.assertEqual(first, 'Message typed in the card\'s widget "tasks", about item "task-7":\nsame bug as task 3?')
        self.assertEqual(second, 'Message typed in the card\'s widget "tasks", about item "task-9":\nfile this one')
        self.assertTrue(reminder.startswith("Reminder from the board, not the person's words:"))

    def test_a_claim_holding_only_widget_words_hands_them_over(self):
        claim = {"box": "m12", "title": "Issue review", "messages": [], "message_via": [], "message_by": [],
                 "message_agent": [], "widget_messages": [{"from": "widget", "widget": "tasks", "about": "task-7",
                                                           "text": "same bug as task 3?", "ts": 1793814111.3}]}
        self.assertEqual(cards.prompt_text(claim), 'Card m12: Issue review\n\nMessage typed in the card\'s widget '
                                                   '"tasks", about item "task-7":\nsame bug as task 3?')
        # words that come later on the card read the same way
        self.assertEqual(cards.more_text("m12", {"widget_messages": claim["widget_messages"]}),
                         'More came on card m12:\n\n' + cards.HELD_BACK + '\n\nMessage typed in the card\'s widget "tasks", '
                         'about item "task-7":\nsame bug as task 3?')

    def test_new_words_open_with_the_persons_exact_line(self):
        text = cards.more_text("m1", {"messages": ["Words seem great"], "message_via": [None],
                                      "message_by": [None], "message_agent": [None]})
        self.assertTrue(text.startswith(
            "More came on card m1:\n\nThe user sent additional messages after you read and replied, so your last "
            "reply was not posted. Review the new message alongside the previous ones and modify the previous "
            "response or draft a new, better response.\n\n"))
        self.assertTrue(text.endswith("Words seem great"))

    def test_a_claim_without_reminders_reads_as_it_always_did(self):
        claim = {"box": "m1", "title": "Plain", "messages": ["hello"], "message_via": [None], "message_by": [None],
                 "message_agent": [None]}
        self.assertEqual(cards.prompt_text(claim), "Card m1: Plain\n\nMessage from the person:\nhello")

    def test_a_card_the_person_put_away_after_writing_says_where_it_stays_and_how_to_bring_it_back(self):
        for filed, section in (("done", "Done"), ("docked", "Docked"), ("deferred", "Deferred")):
            claim = {"box": "m12", "title": "Phone logs", "messages": ["thanks, closing this"], "message_via": [None],
                     "message_by": [None], "message_agent": [None], "filed": filed}
            person, note = cards.prompt_text(claim).split("\n\n")[1:]
            self.assertEqual(person, "Message from the person:\nthanks, closing this")
            self.assertEqual(note, (
                "The person put this card in %s after writing to it, and it stays there while you answer, so your "
                "answer is posted in %s. A reply there is easy for them to miss: if your answer needs them, such as "
                "a question, a result to look at or a failure, or their message needs work now, bring the card back "
                "to Doing with POST /doing?box=m12, as the runbook's Replies rules say. If it needs nothing from "
                "them, such as an answer to a thanks or a goodbye, leave it." % (section, section)))
        # what comes later on the card says it the same way, and a card not put away says nothing
        later = cards.more_text("m12", {"messages": ["also fix the bubble"], "message_via": [None],
                                        "message_by": [None], "message_agent": [None], "filed": "docked"})
        self.assertTrue(later.endswith("The person put this card in Docked after writing to it, and it stays there "
                                       "while you answer, so your answer is posted in Docked. A reply there is easy "
                                       "for them to miss: if your answer needs them, such as a question, a result "
                                       "to look at or a failure, or their message needs work now, bring the card "
                                       "back to Doing with POST /doing?box=m12, as the runbook's Replies rules say. "
                                       "If it needs nothing from them, such as an answer to a thanks or a goodbye, "
                                       "leave it."), later)
        for filed in (None, "", "elsewhere", 7):
            claim = {"box": "m1", "title": "Plain", "messages": ["hello"], "message_via": [None],
                     "message_by": [None], "message_agent": [None], "filed": filed}
            self.assertEqual(cards.prompt_text(claim), "Card m1: Plain\n\nMessage from the person:\nhello")

    def test_the_message_for_a_reply_that_landed_on_a_card_put_away_names_the_card_and_the_section(self):
        for filed, section in (("done", "Done"), ("docked", "Docked"), ("deferred", "Deferred")):
            self.assertEqual(cards.filed_after_text("m12", filed), (
                "What you wrote for card m12 was posted on it, and the card is in %s: the person put it there while "
                "you were working on it, and it stays there. A reply there is easy for them to miss: if what you "
                "wrote needs them, such as a question, a result to look at or a failure, bring the card back to "
                "Doing with POST /doing?box=m12, as the runbook's Replies rules say. If it needs nothing from them, "
                "leave it. Nothing you write in answer to this message is posted." % section))
        for filed in (None, "", "elsewhere", 7):
            self.assertEqual(cards.filed_after_text("m12", filed), "")


    def test_a_message_sent_while_turns_on_other_cards_are_open_names_every_card_and_where_the_last_goes(self):
        self.assertEqual(cards.bundle_text(["m1"], "m2"), (
            "This message came while your turn on card m1 was still open, so they can reach you in one turn. The "
            "cards in this turn, in order: m1, m2. Your last message in the turn is posted only on card m2, the last "
            "one. Answer each other card with its own reply call (the runbook's \"Agents the operator starts\"), "
            "unless you answered it already. A card you leave unanswered comes back to you after this turn, in a turn "
            "of its own."))
        self.assertTrue(cards.bundle_text(["m1", "m2", "m3"], "m4").startswith(
            "This message came while your turns on cards m1, m2 and m3 were still open, so they can reach you in one "
            "turn. The cards in this turn, in order: m1, m2, m3, m4. Your last message in the turn is posted only on "
            "card m4, the last one."))

    def test_a_message_sent_while_a_turn_with_no_card_or_a_hand_back_is_open_says_where_the_last_goes(self):
        joined = ("This message came while another turn of yours was still open, so they can reach you in one turn. "
                  "Your last message in the turn is posted only on card m2, this one: make it your answer to this "
                  "card alone.")
        self.assertEqual(cards.bundle_text([], "m2"), joined)
        self.assertEqual(cards.bundle_text([], "m2", loose=True), joined + (
            " That turn holds a message from Facilitator's operator with no card attached: what you do for it "
            "needs no words in your last message, and what it says about nothing being posted holds only for what "
            "you wrote before this message came."))
        self.assertEqual(cards.bundle_text([], "m2", cycle=True), joined + (
            " A report on work you started for another card may come into this turn too: keep it out of your last "
            "message. Post it on that card with its own reply call, or leave it, and a message about it comes after "
            "this turn."))
        both = cards.bundle_text(["m1"], "m2", loose=True, cycle=True)
        self.assertTrue(both.startswith(cards.bundle_text(["m1"], "m2")))
        self.assertTrue(both.endswith("and a message about it comes after this turn."))

    def test_a_card_or_a_message_sent_again_after_its_turn_was_folded_says_so_under_its_first_lines(self):
        note = ("This comes to you again: your turn on it ended when the next message was taken into the same turn, "
                "and card m3 got no answer from you there, since only a turn's last message is posted, on its last "
                "card. Answer it now; your last message in this turn is posted on card m3. If you have nothing new "
                "for the person, such as a result the card already shows, answer with exactly Nothing to post and "
                "nothing else: nothing is posted.")
        self.assertEqual(cards.folded_text("Card m3: Title\n\nMessage from the person:\nhi", "m3"),
                         "Card m3: Title\n\n" + note + "\n\nMessage from the person:\nhi")
        late = cards.late_text("m3", [("alpha", "completed")])
        first, _, rest = late.partition("\n\n")
        self.assertEqual(cards.folded_text(late, "m3"), first + "\n\n" + note + "\n\n" + rest)


class Workers(unittest.TestCase):
    """The client's own bookkeeping of subagents and cycles, fed the messages
    the Claude agent sends, with no program."""

    def client(self, background=True):
        self.started, self.ended, self.cycles, self.asked, self.steps = [], [], [], [], []
        self.infos = []         # (key, the whole info) of each worker told as started
        self.end_infos = []     # (key, the whole info, status) of each worker end told
        self.order = []         # "end" for each worker end told and "cycle" for each cycle, in the order told
        client = acp.Client(["x"], "/", background_subagents=background, on_permission=self.asked.append,
                            on_blocked=self.steps.append,
                            on_cycle=lambda cycle: (self.cycles.append(cycle), self.order.append("cycle")),
                            on_worker=lambda key, info: (self.started.append((key, info["name"], info["tag"])),
                                                         self.infos.append((key, dict(info)))),
                            on_worker_end=lambda key, info, status: (
                                self.ended.append((key, info["run"], status)),
                                self.end_infos.append((key, dict(info), status)), self.order.append("end")))
        client.session_id = "s1"
        client._send = lambda message: None
        return client

    @staticmethod
    def raw(client, **message):
        client._dispatch({"jsonrpc": "2.0", "method": acp.RAW_SDK, "params": {"sessionId": "s1", "message": message}})

    @staticmethod
    def update(client, **update):
        client._dispatch({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1",
                                                                                    "update": update}})

    def start(self, client, call, task, run, name, kind="local_agent", background=True):
        self.update(client, sessionUpdate="tool_call", toolCallId=call, title=name, status="in_progress",
                    _meta={"claudeCode": {"toolName": "Bash" if kind == "local_bash" else "Agent"}})
        extra = {} if kind == "local_bash" else {"subagent_type": "general-purpose"}
        self.raw(client, type="system", subtype="task_started", task_id=task, tool_use_id=call, run_id=run,
                 description=name, task_type=kind, is_backgrounded=background, **extra)

    def end(self, client, call, task, run, status="completed"):
        self.raw(client, type="system", subtype="task_notification", task_id=task, tool_use_id=call, run_id=run,
                 status=status, output_file="/nowhere", summary="done")

    def live(self, client, *tasks):
        """Claude Code's list of live tasks: each task is (task id, run, parent task id or None, task type)."""
        self.raw(client, type="system", subtype="background_tasks_changed", tasks=[
            {"task_id": task, "run_id": run, "task_type": kind, "description": task,
             **({"subagent_type": "general-purpose"} if kind == "local_agent" else {}),
             **({"parent_task_id": parent} if parent else {})} for task, run, parent, kind in tasks])

    def result(self, client, run=None, turns=1, error=False):
        origin = {"kind": "task-notification"}
        if run is not None:
            origin["runId"] = run
        self.raw(client, type="result", subtype="success", is_error=error, num_turns=turns, origin=origin, result="")

    def test_a_commands_end_never_ends_a_subagent_and_each_workers_end_names_its_own_call(self):
        client = self.client()
        with client._lock:
            first = acp.Turn(tag="card one")
            client._turns.append(first)
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.start(client, "toolu_C", "c1", "r2", "npm test", kind="local_bash")
        with client._lock:
            client._turns.remove(first)
            second = acp.Turn(tag="card two")
            client._turns.append(second)
        self.start(client, "toolu_B", "b1", "r3", "Fix the docs")
        with client._lock:
            client._turns.remove(second)
        self.assertEqual(self.started, [("toolu_A", "Build the parser", "card one"),
                                        ("toolu_B", "Fix the docs", "card two")])
        # the command ends first: no subagent's entry goes
        self.end(client, "toolu_C", "c1", "r2")
        self.assertEqual(self.ended, [])
        self.assertEqual([one["name"] for one in client.subagents()], ["Build the parser", "Fix the docs"])
        # the second worker ends before the first: each end names its own call, and the card it was started for
        self.end(client, "toolu_B", "b1", "r3")
        self.end(client, "toolu_A", "a1", "r1", status="failed")
        self.assertEqual(self.ended, [("toolu_B", "r3", "completed"), ("toolu_A", "r1", "failed")])
        self.assertEqual(client.subagents(), [])
        # an end told twice (its task_updated, then its notification) is told once
        self.raw(client, type="system", subtype="task_updated", task_id="b1", run_id="r3", patch={"status": "completed"})
        self.assertEqual(len(self.ended), 2)

    def handback(self, client, task, turns=1):
        """The result of the turn Claude Code runs to hand a finished subagent's report back: its origin
        names the subagent's task, and no run."""
        self.raw(client, type="result", subtype="success", is_error=False, num_turns=turns, result="",
                 origin={"kind": "peer", "from": task, "senderTaskId": task, "name": "general-purpose",
                         "body": "[Subagent hand-back] The final report.", "handback": True})

    def answered(self, client, ident, prompt_result=True):
        """The answer to the prompt ident (end_turn), after its turn's own result when prompt_result."""
        if prompt_result:
            self.raw(client, type="result", subtype="success", is_error=False, num_turns=1, result="",
                     origin={"kind": "human"})
        client._dispatch({"jsonrpc": "2.0", "id": ident, "result": {"stopReason": "end_turn"}})

    def test_a_cycle_names_the_runs_it_answered_and_one_a_prompt_took_over_says_so(self):
        client = self.client()
        for call, task, run in (("toolu_A", "a1", "r1"), ("toolu_B", "b1", "r2"), ("toolu_D", "d1", "r4")):
            self.start(client, call, task, run, call)
            self.end(client, call, task, run)
        # two ends answered by one model call: the first's result is a placeholder that comes before the cycle
        self.result(client, run="r1", turns=0)
        self.update(client, sessionUpdate="agent_message_chunk", messageId="c1",
                    content={"type": "text", "text": "Both are done."})
        self.assertTrue(client.cycle_open())
        self.result(client, run="r2")
        self.assertFalse(client.cycle_open())
        [cycle] = self.cycles
        self.assertEqual((cycle.runs, cycle.last_message(), cycle.taken), (["r1", "r2"], "Both are done.", None))
        self.assertIsNone(cycle.handed)
        # a cycle whose result names no run attributes nothing to any run
        self.update(client, sessionUpdate="agent_message_chunk", messageId="c2",
                    content={"type": "text", "text": "Something ended."})
        self.result(client)
        self.assertEqual(self.cycles[-1].runs, [])
        # a prompt sent while a cycle runs waits in Claude Code's queue: what the cycle writes after it is still
        # the cycle's, and a result that does not say it took the prompt in ends the cycle on its own
        self.update(client, sessionUpdate="agent_thought_chunk", messageId="c3", content={"type": "text", "text": "."})
        turn = client.start_prompt("Card m1: words", tag="m1")
        ident = client._next_id
        self.update(client, sessionUpdate="agent_message_chunk", messageId="c4",
                    content={"type": "text", "text": "D is done."})
        self.result(client, run="r4")
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.taken, cycle.last_message()), (["r4"], None, "D is done."))
        self.assertEqual(turn.messages, [])
        # then Claude Code takes the prompt in: what comes now is the turn's
        self.update(client, sessionUpdate="agent_message_chunk", messageId="m1",
                    content={"type": "text", "text": "The answer."})
        self.answered(client, ident)
        self.assertEqual((turn.last_message(), turn.resulted, turn.folded_into), ("The answer.", True, []))
        # a prompt Claude Code folds into a cycle: the cycle's result names it taken in (user_message_uuids), so
        # the cycle's words are the turn's, and the cycle says the turn took it over
        self.start(client, "toolu_E", "e1", "r5", "toolu_E")
        self.end(client, "toolu_E", "e1", "r5")
        self.update(client, sessionUpdate="agent_thought_chunk", messageId="c5", content={"type": "text", "text": "."})
        second = client.start_prompt("Card m2: words", tag="m2")
        self.update(client, sessionUpdate="agent_message_chunk", messageId="c6",
                    content={"type": "text", "text": "E is done, and here is your answer."})
        self.raw(client, type="result", subtype="success", is_error=False, num_turns=2, result="",
                 origin={"kind": "task-notification", "runId": "r5"}, user_message_uuid="u-m2",
                 user_message_uuids=["u-m2"])
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.taken, cycle.last_message()), (["r5"], second, ""))
        self.assertEqual((second.last_message(), second.resulted), ("E is done, and here is your answer.", True))

    UNCHECKED = [{"tool_name": "Bash", "tool_use_id": "toolu_X", "tool_input": {"command": "ls"},
                  "auto_mode_unchecked": "no_verdict"}]

    def flagged(self, client, run, **fields):
        """The result of a cycle that answers the end of run, flagged is_error: by default as Claude Code 2.1.337
        flags a call that ran to its end while auto mode refused actions it could not check; fields change it."""
        message = dict(type="result", subtype="success", is_error=True, terminal_reason="completed",
                       permission_denials=self.UNCHECKED, num_turns=1, result="The words.",
                       origin={"kind": "task-notification", "runId": run})
        message.update(fields)
        self.raw(client, **message)

    def test_a_result_flagged_an_error_only_because_auto_mode_refused_unchecked_actions_is_a_normal_end(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.end(client, "toolu_A", "a1", "r1")
        self.update(client, sessionUpdate="agent_message_chunk", messageId="c1",
                    content={"type": "text", "text": "The parser is built."})
        # the call ran to its end (terminal_reason completed) and auto mode refused actions it could not check: the
        # cycle names the run it answered, as for a result with no flag, so its words are posted on the worker's card
        self.flagged(client, "r1")
        [cycle] = self.cycles
        self.assertEqual((cycle.runs, cycle.last_message(), cycle.taken), (["r1"], "The parser is built.", None))
        # either kind of refusal, and the refusal among others that were checked
        for index, denials in enumerate((
                [dict(self.UNCHECKED[0], auto_mode_unchecked="no_check_in_session")],
                [{"tool_name": "Edit", "tool_use_id": "toolu_Y", "tool_input": {}}, self.UNCHECKED[0]])):
            with self.subTest(denials=denials):
                run = "r%d" % (index + 2)
                self.start(client, "toolu_B%d" % index, "b%d" % index, run, "Fix the docs")
                self.end(client, "toolu_B%d" % index, "b%d" % index, run)
                self.update(client, sessionUpdate="agent_message_chunk", messageId="d%d" % index,
                            content={"type": "text", "text": "The docs are fixed."})
                self.flagged(client, run, permission_denials=denials)
                self.assertEqual((self.cycles[-1].runs, self.cycles[-1].last_message()), ([run], "The docs are fixed."))

    def test_a_result_that_failed_its_model_call_still_ends_its_cycle_with_no_runs(self):
        client = self.client()
        failures = (
            ("an API error ends the turn", dict(terminal_reason="api_error", result="API Error: 529")),
            ("an error with no denial at all", dict(permission_denials=[])),
            ("an error with no list of denials", dict(permission_denials=None)),
            ("a denial that is no auto mode refusal", dict(permission_denials=[
                {"tool_name": "Bash", "tool_use_id": "toolu_X", "tool_input": {}}])),
            ("a call that stopped early", dict(terminal_reason="max_turns")),
            ("an error subtype", dict(subtype="error_during_execution")),
        )
        for index, (why, fields) in enumerate(failures):
            with self.subTest(why):
                run = "r%d" % (index + 1)
                self.start(client, "toolu_A%d" % index, "a%d" % index, run, "Build the parser")
                self.end(client, "toolu_A%d" % index, "a%d" % index, run)
                self.update(client, sessionUpdate="agent_message_chunk", messageId="c%d" % index,
                            content={"type": "text", "text": "Words."})
                self.flagged(client, run, **fields)
                self.assertEqual((self.cycles[-1].runs, len(self.cycles)), ([], index + 1))
        # the same cycle's result with no error flag names its run
        self.start(client, "toolu_Z", "z1", "rz", "Check the docs")
        self.end(client, "toolu_Z", "z1", "rz")
        self.update(client, sessionUpdate="agent_message_chunk", messageId="cz", content={"type": "text", "text": "Ok."})
        self.flagged(client, "rz", is_error=False)
        self.assertEqual(self.cycles[-1].runs, ["rz"])

    def test_failed_result_reads_a_result_as_the_claude_agents_isfailedresult_does(self):
        unchecked = {"auto_mode_unchecked": "no_verdict"}
        ended = {"subtype": "success", "terminal_reason": "completed", "permission_denials": [unchecked]}
        self.assertFalse(acp.failed_result(dict(ended, is_error=False)))
        self.assertFalse(acp.failed_result(dict(ended)))
        self.assertFalse(acp.failed_result(dict(ended, is_error=True)))
        self.assertFalse(acp.failed_result(dict(ended, is_error=True, permission_denials=[{}, unchecked])))
        for fields in ({"subtype": "error_during_execution"}, {"terminal_reason": "api_error"}, {"terminal_reason": None},
                       {"permission_denials": []}, {"permission_denials": [{}]}, {"permission_denials": None},
                       {"permission_denials": "auto_mode_unchecked"}, {"permission_denials": ["auto_mode_unchecked"]}):
            with self.subTest(fields=fields):
                self.assertTrue(acp.failed_result(dict(ended, is_error=True, **fields)))
        self.assertTrue(acp.failed_result({"is_error": True}))
        self.assertFalse(acp.failed_result({}))

    def test_a_hand_back_turn_names_the_run_of_the_worker_whose_report_it_answers(self):
        client = self.client()
        for call, task, run in (("toolu_A", "a1", "r1"), ("toolu_B", "b1", "r2"), ("toolu_C", "c1", "r3")):
            self.start(client, call, task, run, call)
            self.end(client, call, task, run)
        # Claude Code hands a finished worker's report back in a turn of its own, whose result names the
        # worker's task and no run: the turn answered that task's end
        self.update(client, sessionUpdate="agent_message_chunk", messageId="h1",
                    content={"type": "text", "text": "A is done."})
        self.handback(client, "a1")
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].last_message()), (["r1"], "A is done."))
        # the cycle says which worker's report it hands back
        self.assertEqual(self.cycles[-1].handed, "a1")
        # two reports one model call answers: the first's result is a placeholder that comes before the turn
        self.handback(client, "b1", turns=0)
        self.update(client, sessionUpdate="agent_message_chunk", messageId="h2",
                    content={"type": "text", "text": "B and C are done."})
        self.handback(client, "c1")
        self.assertEqual(self.cycles[-1].runs, ["r2", "r3"])
        # a report of a task the client never kept names no run
        self.update(client, sessionUpdate="agent_message_chunk", messageId="h3",
                    content={"type": "text", "text": "Something else."})
        self.handback(client, "zz9")
        self.assertEqual(self.cycles[-1].runs, [])
        # a report Claude Code took into a turn that is open: a cycle that turn took over, naming the run
        turn = client.start_prompt("Card m1: words", tag="m1")
        self.start(client, "toolu_D", "d1", "r4", "toolu_D")
        self.end(client, "toolu_D", "d1", "r4")
        self.handback(client, "d1")
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].taken), (["r4"], turn))

    def card_turn(self, client, tag, *workers):
        """A card's turn that starts workers, each (call, task, run, name), and is answered."""
        client.start_prompt("Card %s: words" % tag, tag=tag)
        ident = client._next_id
        for worker in workers:
            self.start(client, *worker)
        self.answered(client, ident)

    def words(self, client, ident, text):
        self.update(client, sessionUpdate="agent_message_chunk", messageId=ident, content={"type": "text", "text": text})

    def test_a_report_whose_words_come_after_a_cards_message_was_sent_is_the_workers_and_its_end_left_over_for_none(
            self):
        client = self.client()
        self.card_turn(client, "m5", ("toolu_A", "a1", "r1", "Write up the study"))
        self.card_turn(client, "m6", ("toolu_B", "b1", "r2", "Write up the app"))
        self.end(client, "toolu_A", "a1", "r1")
        # Claude Code starts the model call that answers the first report, and a card's message is sent before
        # anything of that call came: its words come while the card's turn is the oldest open
        turn = client.start_prompt("Card m7: words", tag="m7")
        ident = client._next_id
        self.words(client, "h1", "The study's write-up.")
        self.handback(client, "a1")
        # its result names the report's run and not the card's message: those words are the report's, for the
        # worker's card, and the card's turn holds none of them
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.taken, cycle.last_message()), (["r1"], None, "The study's write-up."))
        self.assertEqual(turn.messages, [])
        # the next model call answers the end's own notice (a placeholder, which comes first) and the card: the
        # card's result ends that call, so the card's turn took that end in, and nothing of it is left over
        self.result(client, run="r1", turns=0)
        self.words(client, "c1", "The card's answer.")
        self.answered(client, ident)
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].taken), (["r1"], turn))
        self.assertEqual((turn.last_message(), turn.resulted), ("The card's answer.", True))
        # the second worker's report names its own run alone
        self.end(client, "toolu_B", "b1", "r2")
        self.words(client, "h2", "The app's write-up.")
        self.handback(client, "b1")
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.taken, cycle.last_message()), (["r2"], None, "The app's write-up."))

    def test_an_end_a_cards_result_took_in_is_never_named_by_the_next_workers_report(self):
        client = self.client()
        self.card_turn(client, "m5", ("toolu_R", "r1", "rx", "Review the change"))
        self.card_turn(client, "m6", ("toolu_Z", "z1", "rz", "Build the picker"))
        # the reviewer ends; its report is handed back with no turn open
        self.end(client, "toolu_R", "r1", "rx")
        self.words(client, "h1", "The review's result.")
        self.handback(client, "r1")
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].taken), (["rx"], None))
        # a message carries the reviewer on: a later run of its task, which ends too
        self.end(client, "toolu_R", "r1", "ry")
        # one model call answers the first run's notice (a placeholder) and the second report, and a card's message
        # is sent before anything of that call came
        self.result(client, run="rx", turns=0)
        turn = client.start_prompt("Card m7: words", tag="m7")
        ident = client._next_id
        self.words(client, "h2", "Nothing changed in the review.")
        self.handback(client, "r1")
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.taken, cycle.last_message()),
                         (["rx", "ry"], None, "Nothing changed in the review."))
        self.assertEqual(turn.messages, [])
        # the next model call answers the later run's notice (a placeholder) and the card: the card's turn took
        # that end in
        self.result(client, run="ry", turns=0)
        self.words(client, "c1", "The card's answer.")
        self.answered(client, ident)
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].taken), (["ry"], turn))
        self.assertEqual(turn.last_message(), "The card's answer.")
        # the builder ends: its report names its own run, never the reviewer's
        self.end(client, "toolu_Z", "z1", "rz")
        self.words(client, "h3", "The builder stopped at a clean point.")
        self.handback(client, "z1")
        self.assertEqual((self.cycles[-1].runs, self.cycles[-1].taken), (["rz"], None))
        # a result that failed leaves nothing over either: the placeholder's run before it is named by no later one
        self.card_turn(client, "m8", ("toolu_C", "c1", "rc", "Check the docs"), ("toolu_D", "d1", "rd", "Fix a test"))
        self.end(client, "toolu_C", "c1", "rc")
        self.end(client, "toolu_D", "d1", "rd")
        self.result(client, run="rc", turns=0)
        self.raw(client, type="result", subtype="error_during_execution", is_error=True, num_turns=1, result="",
                 origin={"kind": "coordinator"})
        self.words(client, "h4", "The fix is in.")
        self.handback(client, "d1")
        self.assertEqual(self.cycles[-1].runs, ["rd"])

    def test_a_worker_a_cycle_starts_while_a_prompt_waits_is_the_cycles(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.end(client, "toolu_A", "a1", "r1")
        # the cycle that answers the end runs; a card's prompt is sent meanwhile, and waits in Claude Code's queue
        self.update(client, sessionUpdate="agent_thought_chunk", messageId="c1", content={"type": "text", "text": "."})
        turn = client.start_prompt("Card m1: words", tag="m1")
        # a tenth of a second later the cycle starts a worker, and asks for an OK: both are the cycle's, not the
        # waiting prompt's
        self.start(client, "toolu_G", "g1", "r2", "Gamma")
        client._dispatch({"jsonrpc": "2.0", "id": 7, "method": "session/request_permission",
                          "params": {"sessionId": "s1", "toolCall": {"toolCallId": "x1", "title": "Run it"},
                                     "options": [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]}})
        self.assertTrue(until(lambda: self.asked, 5))
        self.result(client, run="r1")
        cycle = self.cycles[-1]
        self.assertEqual(self.started[-1], ("toolu_G", "Gamma", cycle))
        self.assertIsNone(self.asked[-1].turn)
        self.assertIsNone(cycle.taken)
        # once the cycle ended, a worker started belongs to the turn
        self.start(client, "toolu_H", "h1", "r3", "Eta")
        self.assertEqual(self.started[-1], ("toolu_H", "Eta", "m1"))
        self.assertIs(turn.tag, "m1")

    def test_a_turn_handed_off_with_no_result_of_its_own_was_folded_into_the_turns_open_after_it(self):
        client = self.client()
        first = client.start_prompt("Card m1: one", tag="m1")
        one = client._next_id
        second = client.start_prompt("Card m2: two", tag="m2")
        two = client._next_id
        third = client.start_prompt("Card m3: three", tag="m3")
        three = client._next_id
        # Claude Code takes the second prompt into the first's model turn: the Claude agent answers the first
        # end_turn as it does, with no result for it
        self.answered(client, one, prompt_result=False)
        self.assertEqual(first.folded_into, [second, third])
        # a turn with a result of its own was answered, whatever is open after it
        self.answered(client, two)
        self.assertEqual((second.resulted, second.folded_into), (True, []))
        # and the last one, with nothing open after it, never was
        self.answered(client, three, prompt_result=False)
        self.assertEqual(third.folded_into, [])
        # a client that takes no background subagents asks for no results, and says nothing of the kind
        plain = self.client(background=False)
        first = plain.start_prompt("Card m1: one", tag="m1")
        one = plain._next_id
        plain.start_prompt("Card m2: two", tag="m2")
        plain._dispatch({"jsonrpc": "2.0", "id": one, "result": {"stopReason": "end_turn"}})
        self.assertEqual(first.folded_into, [])
        # the tags of the turns open, oldest first
        self.assertEqual(plain.open_tags(), ["m2"])

    def test_a_workers_end_while_background_work_of_its_own_runs_is_a_pause(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Land the move")
        # the worker starts a build in the background, a task of its own
        self.live(client, ("a1", "r1", None, "local_agent"), ("bb1", "rb1", "a1", "local_bash"))
        self.raw(client, type="system", subtype="task_started", task_id="bb1", tool_use_id="toolu_X", run_id="rb1",
                 description="npm run build", task_type="local_bash", is_backgrounded=True, owned_by_subagent=True,
                 parent_task_id="a1")
        # Claude Code reports the worker completed while it only waits on that build: a pause, not an end
        self.end(client, "toolu_A", "a1", "r1")
        self.assertEqual(self.ended, [("toolu_A", "r1", acp.PAUSED)])
        # the build ends; the worker goes on in a later run and ends for good, which is its end
        self.raw(client, type="system", subtype="task_notification", task_id="bb1", tool_use_id="toolu_X",
                 run_id="rb1", status="completed", output_file="", summary="build")
        self.live(client)
        self.live(client, ("a1", "r2", None, "local_agent"))
        self.end(client, "toolu_A", "a1", "r2")
        self.assertEqual(self.ended[-1], ("toolu_A", "r2", "completed"))
        # a worker whose own step in the foreground had ended, or never ran in the background, simply ends
        self.start(client, "toolu_B", "b1", "r3", "Fix the docs")
        self.raw(client, type="system", subtype="task_started", task_id="bf1", tool_use_id="toolu_Y", run_id="rf1",
                 description="ls", task_type="local_bash", is_backgrounded=False, owned_by_subagent=True,
                 parent_task_id="b1")
        self.raw(client, type="system", subtype="task_updated", task_id="b1", run_id="r3",
                 patch={"status": "completed"})
        self.assertEqual(self.ended[-1], ("toolu_B", "r3", "completed"))

    def test_a_pause_told_twice_is_one_pause_and_only_a_later_run_ends_the_worker(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Land the move")
        self.live(client, ("a1", "r1", None, "local_agent"), ("bb1", "rb1", "a1", "local_bash"))
        self.raw(client, type="system", subtype="task_started", task_id="bb1", tool_use_id="toolu_X", run_id="rb1",
                 description="npm run build", task_type="local_bash", is_backgrounded=True, parent_task_id="a1")
        # Claude Code tells an end twice, its task_updated and then its notification; the build may end between
        self.raw(client, type="system", subtype="task_updated", task_id="a1", run_id="r1",
                 patch={"status": "completed"})
        self.raw(client, type="system", subtype="task_notification", task_id="bb1", tool_use_id="toolu_X",
                 run_id="rb1", status="completed", output_file="", summary="build")
        self.end(client, "toolu_A", "a1", "r1")
        self.assertEqual(self.ended, [("toolu_A", "r1", acp.PAUSED)])
        # the build ends, and the run that goes on after it is the worker's end
        self.live(client)
        self.live(client, ("a1", "r2", None, "local_agent"))
        self.end(client, "toolu_A", "a1", "r2")
        self.assertEqual(self.ended, [("toolu_A", "r1", acp.PAUSED), ("toolu_A", "r2", "completed")])

    def test_a_workers_failed_end_carries_claude_codes_words_for_it_and_any_other_end_none(self):
        client = self.client()
        # failed, told by its task_updated: the patch's error
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.raw(client, type="system", subtype="task_updated", task_id="a1", run_id="r1",
                 patch={"status": "failed", "error": NET})
        self.assertEqual(self.ended, [("toolu_A", "r1", "failed")])
        self.assertEqual(self.end_infos[-1][1]["error"], NET)
        # the notification that follows repeats it: told once
        self.raw(client, type="system", subtype="task_notification", task_id="a1", tool_use_id="toolu_A",
                 run_id="r1", status="failed", output_file="/nowhere", summary='Agent "Build the parser" failed: ' + NET)
        self.assertEqual(len(self.ended), 1)
        # failed, told by its notification alone: the summary
        self.start(client, "toolu_B", "b1", "r2", "Fix the docs")
        summary = 'Agent "Fix the docs" failed: ' + NET
        self.raw(client, type="system", subtype="task_notification", task_id="b1", tool_use_id="toolu_B",
                 run_id="r2", status="failed", output_file="/nowhere", summary=summary)
        self.assertEqual(self.end_infos[-1][1]["error"], summary)
        self.assertIs(acp.worker_network_lost(self.end_infos[-1][1]["error"]), True)
        # failed with no words, or words that are no string: none
        self.start(client, "toolu_C", "c1", "r3", "Write the docs")
        self.raw(client, type="system", subtype="task_updated", task_id="c1", run_id="r3", patch={"status": "failed"})
        self.assertIsNone(self.end_infos[-1][1]["error"])
        self.start(client, "toolu_D", "d1", "r4", "Check the docs")
        self.raw(client, type="system", subtype="task_updated", task_id="d1", run_id="r4",
                 patch={"status": "failed", "error": {"message": NET}})
        self.assertIsNone(self.end_infos[-1][1]["error"])
        # a completed end, whatever its summary says, and a stop, hold none
        self.start(client, "toolu_E", "e1", "r5", "Land the move")
        self.end(client, "toolu_E", "e1", "r5")
        self.assertEqual(self.ended[-1], ("toolu_E", "r5", "completed"))
        self.assertIsNone(self.end_infos[-1][1]["error"])
        self.start(client, "toolu_F", "f1", "r6", "Stop it")
        self.raw(client, type="system", subtype="task_notification", task_id="f1", tool_use_id="toolu_F",
                 run_id="r6", status="stopped", output_file="/nowhere", summary="Stopped: " + NET)
        self.assertEqual(self.ended[-1], ("toolu_F", "r6", "stopped"))
        self.assertIsNone(self.end_infos[-1][1]["error"])
        # every worker told as started carries the key too, empty
        self.assertTrue(all(info["error"] is None for _, info in self.infos), self.infos)

    def test_a_worker_that_failed_while_it_waited_on_work_of_its_own_carries_its_words_too(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Land the move")
        self.live(client, ("a1", "r1", None, "local_agent"), ("bb1", "rb1", "a1", "local_bash"))
        self.raw(client, type="system", subtype="task_started", task_id="bb1", tool_use_id="toolu_X", run_id="rb1",
                 description="npm run build", task_type="local_bash", is_backgrounded=True, owned_by_subagent=True,
                 parent_task_id="a1")
        # it only waits: a pause, with no words
        self.end(client, "toolu_A", "a1", "r1")
        self.assertEqual(self.ended, [("toolu_A", "r1", acp.PAUSED)])
        self.assertIsNone(self.end_infos[-1][1]["error"])
        # its next end is a failure of the same run's later one: its words come with it
        self.raw(client, type="system", subtype="task_updated", task_id="a1", run_id="r2",
                 patch={"status": "failed", "error": NET})
        self.assertEqual(self.ended[-1], ("toolu_A", "r2", "failed"))
        self.assertEqual(self.end_infos[-1][1]["error"], NET)

    def test_a_hand_back_that_comes_before_the_end_message_is_the_workers_end_and_the_message_is_a_repeat(self):
        client = self.client()
        self.card_turn(client, "m5", ("toolu_A", "a1", "r1", "Write up the study"))
        self.words(client, "h1", "The study's write-up.")
        opened = client._cycle.opened
        # Claude Code hands the report back first: the worker ends there, told before the cycle, which names its run
        self.handback(client, "a1")
        self.assertEqual(self.ended, [("toolu_A", "r1", "completed")])
        self.assertEqual(self.order, ["end", "cycle"])
        self.assertEqual(self.end_infos[0][1]["handed"], opened)
        cycle = self.cycles[-1]
        self.assertEqual((cycle.runs, cycle.last_message()), (["r1"], "The study's write-up."))
        self.assertEqual(client.subagents(), [])
        # its end message comes after, in each form Claude Code sends it: nothing more is told
        self.raw(client, type="system", subtype="task_updated", task_id="a1", run_id="r1",
                 patch={"status": "completed"})
        self.end(client, "toolu_A", "a1", "r1")
        self.raw(client, type="system", subtype="task_notification", task_id="a1", tool_use_id="toolu_A",
                 status="completed", output_file="/nowhere", summary="done")
        self.assertEqual(self.ended, [("toolu_A", "r1", "completed")])
        # with no cycle open (a report with no words) the end is told all the same, with the time it came
        self.card_turn(client, "m6", ("toolu_B", "b1", "r2", "Write up the app"))
        before = time.time()
        self.handback(client, "b1")
        self.assertEqual(self.ended[-1], ("toolu_B", "r2", "completed"))
        self.assertGreaterEqual(self.end_infos[-1][1]["handed"], before)
        self.end(client, "toolu_B", "b1", "r2")
        self.assertEqual(len(self.ended), 2)
        # a worker carried on later is a new run, whose end is told as any end
        self.raw(client, type="system", subtype="task_started", task_id="a1", tool_use_id="toolu_S", run_id="r3",
                 description="Write up the study", subagent_type="general-purpose", task_type="local_agent",
                 is_backgrounded=True)
        self.end(client, "toolu_S", "a1", "r3")
        self.assertEqual(self.ended[-1], ("toolu_S", "r3", "completed"))
        self.assertIsNone(self.end_infos[-1][1]["handed"])

    def test_a_hand_back_while_a_task_of_the_workers_own_is_listed_is_a_pause(self):
        client = self.client()
        self.card_turn(client, "m5", ("toolu_A", "a1", "r1", "Land the move"))
        self.live(client, ("a1", "r1", None, "local_agent"), ("bb1", "rb1", "a1", "local_bash"))
        self.words(client, "h1", "The move waits on its build.")
        self.handback(client, "a1")
        # a pause, which names its run to the cycle as any end does
        self.assertEqual(self.ended, [("toolu_A", "r1", acp.PAUSED)])
        self.assertEqual(self.order, ["end", "cycle"])
        self.assertEqual(self.cycles[-1].runs, ["r1"])
        self.assertIsNotNone(self.end_infos[0][1]["handed"])
        # the end message that follows repeats it, and a later run ends the worker for good
        self.end(client, "toolu_A", "a1", "r1")
        self.assertEqual(len(self.ended), 1)
        self.live(client)
        self.live(client, ("a1", "r2", None, "local_agent"))
        self.end(client, "toolu_A", "a1", "r2")
        self.assertEqual(self.ended[-1], ("toolu_A", "r2", "completed"))

    def test_a_workers_request_and_blocked_step_name_the_worker(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.start(client, "toolu_F", "f1", "r2", "Read", background=False)
        # a step of the worker's own, and one of a subagent below it, stamped with their starters' calls
        self.update(client, sessionUpdate="tool_call", toolCallId="w1", title="npm install", status="pending",
                    kind="execute", _meta={"claudeCode": {"toolName": "Bash", "parentToolUseId": "toolu_A"}})
        self.update(client, sessionUpdate="tool_call", toolCallId="toolu_N", title="Inner", status="in_progress",
                    _meta={"claudeCode": {"toolName": "Agent", "parentToolUseId": "toolu_A"}})
        self.update(client, sessionUpdate="tool_call", toolCallId="n1", title="rm -rf build", status="pending",
                    kind="execute", _meta={"claudeCode": {"toolName": "Bash", "parentToolUseId": "toolu_N"}})
        self.update(client, sessionUpdate="tool_call", toolCallId="f2", title="ls", status="pending",
                    kind="execute", _meta={"claudeCode": {"toolName": "Bash", "parentToolUseId": "toolu_F"}})
        for ident, call in ((1, "w1"), (2, "n1"), (3, "f2")):
            client._dispatch({"jsonrpc": "2.0", "id": ident, "method": "session/request_permission",
                              "params": {"sessionId": "s1", "toolCall": {"toolCallId": call, "title": call},
                                         "options": [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]}})
        self.assertTrue(until(lambda: len(self.asked) == 3, 5))
        self.assertEqual([request.worker for request in self.asked], ["toolu_A", "toolu_A", None])
        # a later update of the step comes without the stamp: it is the worker's all the same
        self.update(client, sessionUpdate="tool_call_update", toolCallId="n1", status="failed",
                    content=[{"type": "content", "content": {"type": "text", "text": "Permission denied: Risky"}}],
                    _meta={"claudeCode": {"toolName": "Bash", "toolResponse": {"decisionReasonType": "classifier"}}})
        self.assertEqual(self.steps, [{"id": "n1", "title": "rm -rf build", "reason": "Risky", "worker": "toolu_A",
                                       "name": None, "command": "rm -rf build", "tool": "Bash", "state": "carried"}])
        # a worker's words are not the agent's
        turn = acp.Turn()
        self.assertFalse(turn.add({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "x"},
                                   "_meta": {"claudeCode": {"parentToolUseId": "toolu_A"}}}))
        self.assertEqual(turn.messages, [])

    def test_each_subagent_start_is_told_before_its_worker(self):
        told = []
        client = acp.Client(["x"], "/", background_subagents=True,
                            on_subagent=lambda key, info: told.append(("subagent", key, info["name"], info["task"], info["tag"])),
                            on_worker=lambda key, info: told.append(("worker", key, info["name"])))
        client.session_id = "s1"
        client._send = lambda message: None
        with client._lock:
            turn = acp.Turn(tag="card one")
            client._turns.append(turn)
        # a subagent that runs in the background: told as it starts, then as a worker
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        # one that starts in the foreground is told too, and is no worker
        self.start(client, "toolu_F", "f1", "r2", "Read the docs", background=False)
        # a background command is no subagent, and neither is one a subagent started
        self.start(client, "toolu_C", "c1", "r3", "npm test", kind="local_bash")
        self.raw(client, type="system", subtype="task_started", task_id="n1", tool_use_id="toolu_N", run_id="r4",
                 description="Inner", task_type="local_agent", subagent_type="general-purpose", is_backgrounded=True,
                 parent_task_id="a1")
        self.assertEqual(told, [("subagent", "toolu_A", "Build the parser", "a1", "card one"),
                                ("worker", "toolu_A", "Build the parser"),
                                ("subagent", "toolu_F", "Read the docs", "f1", "card one")])
        # a foreground subagent that moves to the background is told as a worker, and not as a start again
        self.raw(client, type="system", subtype="task_updated", task_id="f1", run_id="r2",
                 patch={"is_backgrounded": True})
        self.assertEqual(told[3:], [("worker", "toolu_F", "Read the docs")])
        # a listener that throws does not stop the client
        broken = acp.Client(["x"], "/", background_subagents=True, on_subagent=lambda key, info: 1 / 0,
                            on_worker=lambda key, info: told.append(("worker", key, info["name"])))
        broken.session_id = "s1"
        broken._send = lambda message: None
        self.start(broken, "toolu_B", "b1", "r5", "Fix the docs")
        self.assertEqual(told[-1], ("worker", "toolu_B", "Fix the docs"))

    def test_a_codex_subagents_start_is_told_before_its_worker(self):
        told = []
        client = acp.Client(["x"], "/", on_subagent=lambda key, info: told.append(("subagent", key, info["id"])),
                            on_worker=lambda key, info: told.append(("worker", key, info["id"])))
        client.session_id = "s1"
        client._send = lambda message: None
        with client._lock:
            client._turns.append(acp.Turn(tag="card one"))
        self.update(client, sessionUpdate="tool_call", toolCallId="call_1", kind="other", title="Start subagent counter",
                    status="in_progress", rawInput={"agentThreadId": "T1", "agentPath": "/root/counter",
                                                    "activityKind": "started"})
        self.assertEqual(told, [("subagent", "thread T1", "T1"), ("worker", "thread T1", "T1")])

    # -- what the record keeps of each worker, and a run resumed later
    def resumed(self, client, call, task, run, name, tool="toolu_S"):
        """A worker resumed: the SendMessage call, and the new run's start, which names that call."""
        self.update(client, sessionUpdate="tool_call", toolCallId=call, title="SendMessage", status="completed",
                    _meta={"claudeCode": {"toolName": "SendMessage"}})
        self.raw(client, type="system", subtype="task_started", task_id=task, tool_use_id=call, run_id=run,
                 description=name, subagent_type="general-purpose", is_backgrounded=True, task_type="local_agent")

    def step_of(self, client, ident, parent, request):
        """A step stamped with the call that first started its worker, and its request for an OK."""
        self.update(client, sessionUpdate="tool_call", toolCallId=ident, title="npm test", status="pending",
                    kind="execute", _meta={"claudeCode": {"toolName": "Bash", "parentToolUseId": parent}})
        client._dispatch({"jsonrpc": "2.0", "id": request, "method": "session/request_permission",
                          "params": {"sessionId": "s1", "toolCall": {"toolCallId": ident, "title": ident},
                                     "options": [{"optionId": "allow", "name": "Allow", "kind": "allow_once"}]}})

    def test_a_worker_is_told_with_its_id_and_the_agent_call_that_started_it(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        [(key, info)] = self.infos
        self.assertEqual(key, "toolu_A")
        self.assertEqual({k: info[k] for k in ("name", "task", "run", "call", "id", "path", "kind")},
                         {"name": "Build the parser", "task": "a1", "run": "r1", "call": "toolu_A", "id": "a1",
                          "path": None, "kind": "task"})
        [one] = client.subagents()
        self.assertEqual({k: one[k] for k in ("name", "id", "path")}, {"name": "Build the parser", "id": "a1", "path": None})
        self.assertIs(one["tag"], info["tag"])

    def test_a_run_resumed_in_the_same_client_is_the_same_worker_and_its_steps_name_the_first_call(self):
        client = self.client()
        self.start(client, "toolu_A", "a1", "r1", "Build the parser")
        self.end(client, "toolu_A", "a1", "r1")
        self.resumed(client, "toolu_S", "a1", "r2", "Build the parser")
        # told as a worker of its own key, which still names the call that first started it
        self.assertEqual([(key, info["call"], info["id"]) for key, info in self.infos],
                         [("toolu_A", "toolu_A", "a1"), ("toolu_S", "toolu_A", "a1")])
        # its steps are stamped with the first call: they are the resumed run's all the same
        self.step_of(client, "w1", "toolu_A", 1)
        self.assertTrue(until(lambda: len(self.asked) == 1, 5))
        self.assertEqual(self.asked[0].worker, "toolu_S")
        self.assertEqual(client.open_calls(workers=False), 0, "its steps are a worker's, not the agent's")
        self.end(client, "toolu_S", "a1", "r2")
        self.assertEqual(self.ended[-1], ("toolu_S", "r2", "completed"))
        # resumed again: still the first call
        self.resumed(client, "toolu_T", "a1", "r3", "Build the parser")
        self.assertEqual(self.infos[-1][1]["call"], "toolu_A")
        self.step_of(client, "w2", "toolu_A", 2)
        self.assertTrue(until(lambda: len(self.asked) == 2, 5))
        self.assertEqual(self.asked[1].worker, "toolu_T")

    def test_a_run_resumed_in_a_new_client_is_found_by_the_call_the_record_kept(self):
        client = self.client()
        client.set_resumed_calls({"a1": "toolu_A", 5: "x", "b1": ""})
        # Claude Code reports each worker the quit cut off as stopped, which names a task this client never started
        self.raw(client, type="system", subtype="task_notification", task_id="a1", status="stopped",
                 summary="Background agent didn't finish before the previous session ended")
        self.assertEqual((self.started, self.ended, client.subagents()), ([], [], []))
        self.resumed(client, "toolu_S", "a1", "r2", "Build the parser")
        self.assertEqual([(key, info["call"], info["id"]) for key, info in self.infos],
                         [("toolu_S", "toolu_A", "a1")])
        self.step_of(client, "w1", "toolu_A", 1)
        self.assertTrue(until(lambda: len(self.asked) == 1, 5))
        self.assertEqual(self.asked[0].worker, "toolu_S")
        # a task the record did not name is its own worker, with its own call
        self.resumed(client, "toolu_U", "z1", "r9", "Other", )
        self.assertEqual(self.infos[-1][1]["call"], "toolu_U")

    def test_a_codex_subagent_the_adapters_activity_starts_is_kept_told_and_ended(self):
        client = self.client()
        with client._lock:
            client._turns.append(acp.Turn(tag="card one"))
        raw = {"agentThreadId": "T1", "agentPath": "/root/counter", "activityKind": "started"}
        self.update(client, sessionUpdate="tool_call", toolCallId="call_1", kind="other", title="Start subagent counter",
                    status="in_progress", rawInput=raw)
        # its start is one subagent, which is the turn's: kept by its thread, named by the last part of its path
        [(key, info)] = self.infos
        self.assertEqual(key, "thread T1")
        self.assertEqual({k: info[k] for k in ("name", "tag", "id", "path", "kind", "call", "task", "run")},
                         {"name": "counter", "tag": "card one", "id": "T1", "path": "/root/counter", "kind": "thread",
                          "call": None, "task": None, "run": None})
        self.assertEqual(client.subagents(), [{"name": "counter", "tag": "card one", "id": "T1",
                                               "path": "/root/counter"}])
        # the update that completes the call that started it is not the subagent's end
        self.update(client, sessionUpdate="tool_call_update", toolCallId="call_1", status="completed")
        self.assertEqual((len(self.infos), self.ended), (1, []))
        with client._lock:
            client._turns.clear()
        # its end, with no turn open: told once, and the subagent is gone
        done = {"agentThreadId": "T1", "agentPath": "/root/counter", "activityKind": "completed"}
        self.update(client, sessionUpdate="tool_call", toolCallId="call_2", kind="other",
                    title="Complete subagent counter", status="in_progress", rawInput=done)
        self.assertEqual(self.ended, [])
        self.update(client, sessionUpdate="tool_call_update", toolCallId="call_2", status="completed", rawInput=done)
        self.assertEqual(self.ended, [("thread T1", None, "completed")])
        self.assertEqual(client.subagents(), [])
        # a late repeat of the start's own update does not start it again
        self.update(client, sessionUpdate="tool_call_update", toolCallId="call_1", status="completed", rawInput=raw)
        self.assertEqual((len(self.infos), client.subagents()), (1, []))

    def test_a_codex_subagent_carried_on_after_a_pick_up_is_started_by_the_interaction(self):
        client = self.client()
        with client._lock:
            client._turns.append(acp.Turn(tag="card two"))
        self.update(client, sessionUpdate="tool_call", toolCallId="call_3", kind="other",
                    title="Interact with subagent counter", status="in_progress",
                    rawInput={"agentThreadId": "T1", "agentPath": "/root/counter", "activityKind": "interacted"})
        self.assertEqual([(key, info["tag"], info["path"]) for key, info in self.infos],
                         [("thread T1", "card two", "/root/counter")])
        # a second interaction while it runs starts nothing new
        self.update(client, sessionUpdate="tool_call", toolCallId="call_4", kind="other",
                    title="Interact with subagent counter", status="in_progress",
                    rawInput={"agentThreadId": "T1", "agentPath": "/root/counter", "activityKind": "interacted"})
        self.assertEqual(len(self.infos), 1)
        # its end with no turn open names the card of the turn that carried it on
        with client._lock:
            client._turns.clear()
        self.assertEqual(client._late({"sessionUpdate": "tool_call_update", "toolCallId": "call_5", "status": "completed",
                                       "rawInput": {"agentThreadId": "T1", "activityKind": "completed"}}, None),
                         ("card two",))

    def test_a_codex_subagent_in_the_older_shape_is_kept_and_told_too_and_a_replayed_one_is_not(self):
        client = self.client()
        self.update(client, sessionUpdate="tool_call", toolCallId="spawn1", title="spawnAgent", status="in_progress",
                    rawInput={"receiverThreadIds": ["T9"], "prompt": "check the docs"})
        self.assertEqual([(key, info["name"], info["id"], info["path"], info["kind"]) for key, info in self.infos],
                         [("thread T9", "check the docs", "T9", None, "thread")])
        # the history of a conversation being loaded is read and thrown away
        with client._lock:
            client._replaying = True
        self.update(client, sessionUpdate="tool_call", toolCallId="call_7", kind="other", title="Start subagent old",
                    status="in_progress",
                    rawInput={"agentThreadId": "T8", "agentPath": "/root/old", "activityKind": "started"})
        self.assertEqual(len(self.infos), 1)
        self.assertEqual([one["id"] for one in client.subagents()], ["T9"])

    def test_a_client_that_does_not_take_background_subagents_keeps_no_cycle(self):
        client = self.client(background=False)
        self.update(client, sessionUpdate="tool_call", toolCallId="x1", title="Complete subagent worker",
                    status="in_progress")
        self.update(client, sessionUpdate="agent_message_chunk", content={"type": "text", "text": "Done."})
        self.assertFalse(client.cycle_open())


if __name__ == "__main__":
    unittest.main()
