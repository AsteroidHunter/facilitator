"""The operator's ACP client (app/agent_operator/acp.py), its table of agents
(agents.py) and its card hand-off (cards.py), against a scripted agent that
needs no model and no network (fixtures/fake_acp_agent.py), and a scratch copy
of the board on a free port in a /tmp folder, never 8877.

  table     an agent the table does not hold, Node missing or too old, and a
            program not installed are each refused in a plain sentence
  model     the model is chosen by a word in its id or name; no such model
            stops the session before any prompt
  turn      a prompt returns the stop reason and the messages in order, the
            last one picked, every update passed on, the last usage kept
  asks      a permission request is refused with the agent's reject_once
            option, or cancelled when it has none; any other request from the
            agent is refused as not found
  clean     no API key and no CLAUDE_CODE_* variable reaches the agent; the
            entry's own variables do
  close     the agent's whole process group is gone after close()
  ends      a program that ends says why, with a tail of its error output
  card      on the scratch board the answer lands on the card, credited to
            the agent's name, the lane's claim is released, and words that
            come meanwhile are handed over before anything is posted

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
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
from scratch_board import ScratchBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")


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

    def client(self, on_update=None, **env):
        argv, extra = agents.launch("fake", fake_table(**env))
        client = acp.Client(argv, self.dir, extra, on_update=on_update)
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

    def test_the_default_table_holds_claude_and_nothing_adds_to_it(self):
        self.assertEqual(sorted(agents.KNOWN), ["claude"])
        entry = agents.KNOWN["claude"]
        self.assertEqual(entry["node"], 22)
        self.assertEqual(entry["env"], {"CLAUDE_AGENT_ACP_PROTOCOL": "v1"})
        with self.assertRaisesRegex(agents.AgentUnavailable, "does not know an agent called 'rm'"):
            agents.launch("rm")
        self.assertEqual(sorted(agents.KNOWN), ["claude"])

    def test_node_missing_or_too_old_is_refused_by_name(self):
        (self.dir / "p.js").write_text("")
        table = {"x": {"label": "Agent X", "node": 22, "program": str(self.dir / "p.js")}}
        with self.assertRaisesRegex(agents.AgentUnavailable, "Agent X needs Node 22 or newer, and there is no node"):
            agents.launch("x", table, environ={"FACILITATOR_NODE": str(self.dir / "nowhere")})
        with self.assertRaisesRegex(agents.AgentUnavailable, "this machine has Node 18"):
            agents.launch("x", table, environ={"FACILITATOR_NODE": self.node("v18.19.0")})
        argv, _ = agents.launch("x", table, environ={"FACILITATOR_NODE": self.node("v22.1.0")})
        self.assertEqual(argv, [str(self.dir / "node"), str(self.dir / "p.js")])

    def test_a_program_not_installed_names_the_install_line(self):
        with self.assertRaisesRegex(agents.AgentUnavailable,
                                    r"Claude Code is not installed here.*npm ci --prefix app/agent_operator/agents/claude"):
            agents.launch("claude", environ={"FACILITATOR_NODE": self.node("v22.1.0")}, base=self.dir)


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


class Client(FakeAgent):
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

    def test_chunks_with_no_message_id_join_until_something_else_comes_between(self):
        turn = acp.Turn()
        for update in ({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "One "}},
                       {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "message"}},
                       {"sessionUpdate": "tool_call"},
                       {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Two"}}):
            turn.add(update)
        self.assertEqual([m["text"] for m in turn.messages], ["One message", "Two"])

    def test_a_permission_request_is_refused_with_reject_once_or_cancelled(self):
        for offered, outcome in (("both", {"outcome": "selected", "optionId": "reject"}),
                                 ("allow-only", {"outcome": "cancelled"})):
            with self.subTest(offered):
                if (self.dir / "log").exists():
                    (self.dir / "log").unlink()
                client = self.client(FAKE_ACP_PERMISSION=offered, FAKE_ACP_LOG=str(self.dir / "log"))
                self.assertEqual(client.prompt("hi").stop_reason, "end_turn")
                self.assertEqual(self.log(), [{"permission": outcome}])
                client.close()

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

    def test_a_program_that_ends_says_why(self):
        script = self.dir / "dies.py"
        script.write_text("import sys\nsys.stderr.write('boom: no login')\nsys.exit(3)\n")
        argv, extra = agents.launch("d", {"d": {"program": sys.executable, "args": [str(script)]}})
        client = acp.Client(argv, self.dir, extra)
        self.clients.append(client)
        client.start()
        with self.assertRaisesRegex(acp.AcpClosed, r"ended \(exit 3\): boom: no login"):
            client.initialize()


def _gone(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


class OneCard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="operator-acp-board-", dir="/tmp")).resolve()
        cls.board = ScratchBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
        except BaseException:
            shutil.rmtree(cls.root, ignore_errors=True)
            raise
        (cls.board.home / "demo").mkdir()
        cls.lane = cls.board.add_project("demo", cls.board.home / "demo")
        cls.api = cards.Board(cls.board.base, cls.board.key_file)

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


if __name__ == "__main__":
    unittest.main()
