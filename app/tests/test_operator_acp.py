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
  prompt    a reminder or follow-up that went off on the card is in the
            agent's prompt, marked as the board's, with its line, its words
            and its details, after the person's words when there are any;
            words typed in the card's widget come before it, each marked
            with the widget's name and the item it is about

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

    def scratch(self, **env):
        """An environment and a root for / with no node anywhere but where env says
        (test_operator_agents.py covers where Node is looked for)."""
        return dict(env, PATH=str(self.dir / "empty"), HOME=str(self.dir)), self.dir / "root"

    def test_node_missing_or_too_old_is_refused_by_name(self):
        (self.dir / "p.js").write_text("")
        table = {"x": {"label": "Agent X", "node": 22, "program": str(self.dir / "p.js")}}
        with self.assertRaisesRegex(agents.AgentUnavailable, "Agent X needs Node 22 or newer, and there is no node"):
            environ, root = self.scratch(FACILITATOR_NODE=str(self.dir / "nowhere"))
            agents.launch("x", table, environ=environ, root=root)
        with self.assertRaisesRegex(agents.AgentUnavailable, "this machine has Node 18"):
            environ, root = self.scratch(FACILITATOR_NODE=self.node("v18.19.0"))
            agents.launch("x", table, environ=environ, root=root)
        environ, root = self.scratch(FACILITATOR_NODE=self.node("v22.1.0"))
        argv, _ = agents.launch("x", table, environ=environ, root=root)
        self.assertEqual(argv, [str(self.dir / "node"), str(self.dir / "p.js")])

    def test_a_program_not_installed_with_no_folder_to_install_it_into_is_refused(self):
        environ, root = self.scratch(FACILITATOR_NODE=self.node("v22.1.0"))
        with self.assertRaisesRegex(agents.AgentUnavailable, r"^Claude Code is not installed here\.$"):
            agents.launch("claude", environ=environ, base=self.dir, root=root)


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

    def test_a_follow_up_that_went_off_reaches_the_agent_and_its_reply_answers_it(self):
        card = self.board.new_card(self.lane, "Phone logs")
        work = self.board.new_card(self.lane, "Fix the freeze")
        latest = time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 30 * 86400))
        status, made = self.board.call("POST", "/schedule?box=%s&agent=opus" % card,
                                       json.dumps({"text": "Check the logs again", "after": work, "latest": latest}))
        self.assertEqual(status, 200, made)
        status, marked = self.board.call("POST", "/work-done?box=%s&agent=opus" % work, "")
        self.assertEqual((status, marked.get("posted")), (200, [made["id"]]), marked)
        client = self.agent()
        asked = []

        def ask(text):
            asked.append(text)
            return client.prompt(text)

        done = cards.serve_card(self.api, self.lane, "fake", ask, wait_seconds=20)
        self.assertEqual((done["card"], len(asked)), (card, 1), done)
        self.assertTrue(asked[0].startswith(
            'Card %s: Phone logs\n\nFollow-up from the board, not the person\'s words:\n'
            'Follow-up %s: the work on "Fix the freeze" was marked done ' % (card, made["id"])), asked[0])
        self.assertIn("\nCheck the logs again\nDetails: id: %s; " % made["id"], asked[0])
        self.assertIn("; followUp: done; after: box %s, title Fix the freeze; markedBy: opus; " % work, asked[0])
        self.assertTrue(done["reply"].startswith("ECHO: Details: id: "), done)
        self.assertEqual(self.board.card(card)["reply"], done["reply"])
        # the reply answered it: nothing waits for the lane, and the history says who answered
        self.assertFalse(self.board.holds_claim(self.lane))
        self.assertEqual(self.board.call("GET", "/unread?owner=" + self.lane)[1], {"queued": 0, "claimed": 0})
        status, history = self.board.call("GET", "/schedules/history?box=%s&id=%s" % (card, made["id"]))
        self.assertEqual(status, 200, history)
        answered = history["events"][0]
        self.assertEqual((answered["event"], answered["by"], answered["details"]["line"]),
                         ("answered", "fake", asked[0].split("\n")[3]))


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
                         'More came on card m12:\n\nMessage typed in the card\'s widget "tasks", '
                         'about item "task-7":\nsame bug as task 3?')

    def test_a_claim_without_reminders_reads_as_it_always_did(self):
        claim = {"box": "m1", "title": "Plain", "messages": ["hello"], "message_via": [None], "message_by": [None],
                 "message_agent": [None]}
        self.assertEqual(cards.prompt_text(claim), "Card m1: Plain\n\nMessage from the person:\nhello")


if __name__ == "__main__":
    unittest.main()
