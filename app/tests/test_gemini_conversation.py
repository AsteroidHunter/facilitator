"""What the operator's client (acp.Client) does for agy, the part of a Gemini conversation on a card that needs
no board: against the stand-in agy (fixtures/fake_agy.py) and the recorded real one (fixtures/replay_agy.py).
Gemini stays out of agents.CHOICE; nothing here is run through the person's own agy.

  hold      a second prompt sent while a turn is open waits (Client one_turn) and goes out when that turn has
            ended, so agy never takes it as a steer: no "steered" line in the stand-in's log, both turns answered
            in the order sent; the same stand-in with the hold off is steered (the negative control), and a
            client with no one_turn never holds anything (what Claude Code and Codex get)
  options   the mode set through agy's mode option and read back; the thinking level set by its option;
            a load and a resume each come back at agy's defaults, so the settings can be made again
  usage     a turn's usage report is kept (used of size), from the recording and from the stand-in
  sign-in   agy's "Authentication required" (-32000) is a sign-in problem and no other refusal is
  version   clientInfo carries the version of the app's page, "unknown" when it cannot be read

    python3 -B -m unittest tests/test_gemini_conversation.py -v
"""

import json
import os
import re
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))

import acp  # noqa: E402
import agents  # noqa: E402
from scratch_board import until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_agy.py")
REPLAY = str(HERE / "fixtures" / "replay_agy.py")
RECORDED = str(HERE / "fixtures" / "recorded-agy-sessions.json")
SCALE = 0.02
RECORDED_ID = "00000000-0000-4000-8000-67aacd4ed0d3"     # the stand-in id the recording holds for its conversation


class Stand_in(unittest.TestCase):
    """A client of the stand-in agy, with its switches set in the environment it is started with."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gemini-conversation-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)
        self.log = self.root / "fake.log"
        self.prompts = self.root / "prompts.log"
        self.settings = self.root / "settings.log"

    def client(self, one_turn=True, **env):
        env = dict({"FAKE_ACP_LOG": str(self.log), "FAKE_ACP_PROMPTS": str(self.prompts),
                    "FAKE_ACP_SETTINGS": str(self.settings)}, **env)
        client = acp.Client([sys.executable, FAKE, "acp"], str(self.root), env_extra=env, one_turn=one_turn)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.root))
        return client

    def lines(self, path):
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def logged(self, key):
        return [entry[key] for entry in self.lines(self.log) if key in entry]


class Holding(Stand_in):
    def test_a_second_prompt_waits_for_the_turn_and_is_never_a_steer(self):
        client = self.client(FAKE_AGY_SLOW="1.5")
        first = client.start_prompt("first words")
        until(lambda: self.lines(self.prompts), 10)
        second = client.start_prompt("second words")
        self.assertEqual(client.turns_open(), 2, "the held prompt's turn is open from the moment it is sent")
        self.assertFalse(second.done.is_set())
        one = first.wait(30)
        self.assertEqual(one.last_message(), "ECHO: first words")
        two = second.wait(30)
        self.assertEqual(two.last_message(), "ECHO: second words")
        self.assertEqual(self.logged("steered"), [], "agy was sent no prompt while its turn ran")
        self.assertEqual([p["prompt"] for p in self.lines(self.prompts)], ["first words", "second words"])
        self.assertEqual(client.turns_open(), 0)

    def test_the_same_two_prompts_without_the_hold_are_a_steer(self):
        """The negative control: what agy does with a prompt sent while its turn runs (the recording)."""
        client = self.client(one_turn=False, FAKE_AGY_SLOW="1.5")
        first = client.start_prompt("first words")
        until(lambda: self.lines(self.prompts), 10)
        second = client.start_prompt("second words")
        one = first.wait(30)
        two = second.wait(30)
        self.assertEqual(self.logged("steered"), ["second words"])
        self.assertEqual(one.last_message(), "", "the steered turn ends with no word of its own")
        self.assertEqual(two.last_message(), "ECHO: second words")

    def test_three_prompts_go_out_one_by_one_in_the_order_sent(self):
        client = self.client(FAKE_AGY_SLOW="0.6")
        turns = [client.start_prompt(word) for word in ("one", "two", "three")]
        self.assertEqual(client.turns_open(), 3)
        got = [turn.wait(60).last_message() for turn in turns]
        self.assertEqual(got, ["ECHO: one", "ECHO: two", "ECHO: three"])
        self.assertEqual(self.logged("steered"), [])
        self.assertEqual([p["prompt"] for p in self.lines(self.prompts)], ["one", "two", "three"])

    def test_a_prompt_sent_with_no_turn_open_goes_out_at_once(self):
        client = self.client()
        turn = client.prompt("alone", timeout=30)
        self.assertEqual(turn.last_message(), "ECHO: alone")
        again = client.prompt("again", timeout=30)
        self.assertEqual(again.last_message(), "ECHO: again")

    def test_held_prompts_fail_with_the_program_when_it_ends(self):
        client = self.client(FAKE_AGY_SLOW="30")
        first = client.start_prompt("first words")
        until(lambda: self.lines(self.prompts), 10)
        second = client.start_prompt("second words")
        client.close()
        for turn in (first, second):
            with self.assertRaises(acp.AcpError):
                turn.wait(10)

    def test_a_client_with_no_one_turn_holds_nothing(self):
        """What Claude Code and Codex are started with: the default is no hold."""
        self.assertFalse(acp.Client([sys.executable, FAKE, "acp"], str(self.root)).one_turn)
        client = self.client(one_turn=False, FAKE_AGY_SLOW="1")
        client.start_prompt("a")
        until(lambda: self.lines(self.prompts), 10)
        client.start_prompt("b")
        self.assertEqual(client._prompts_held, [])
        self.assertTrue(until(lambda: self.logged("steered") == ["b"], 10))


class Settings(Stand_in):
    def test_the_mode_is_set_through_the_mode_option_and_read_back_from_its_answer(self):
        client = self.client()
        self.assertEqual(client.mode(), "default")
        client.set_option("mode", "accept-edits")
        self.assertEqual(client.mode(), "accept-edits")
        self.assertEqual([(s["set"][0], s["set"][1], s["by"]) for s in self.lines(self.settings)],
                         [("mode", "accept-edits", "option")])

    def test_the_thinking_level_is_set_by_its_option_and_agy_offers_no_max(self):
        client = self.client()
        self.assertEqual(client.offers("thought_level"), ["low", "medium", "high", "xhigh"])
        self.assertEqual(client.set_option("thought_level", "xhigh"), "xhigh")
        with self.assertRaises(acp.AcpError):
            client.set_option("thought_level", "max")

    def test_a_load_and_a_resume_come_back_at_the_defaults(self):
        sessions = self.root / "sessions.json"
        env = {"FAKE_AGY_SESSIONS": str(sessions)}
        client = self.client(**env)
        client.set_option("thought_level", "xhigh")
        client.set_option("mode", "plan")
        opened = client.session_id
        client.close()
        for how in ("load", "resume"):
            again = acp.Client([sys.executable, FAKE, "acp"], str(self.root), env_extra=dict(
                env, FAKE_ACP_LOG=str(self.log)), one_turn=True)
            self.addCleanup(again.close)
            again.start()
            again.initialize()
            again.resume_session(opened, str(self.root), how)
            self.assertEqual((again.option("thought_level"), again.mode()), ("high", "default"), how)
            again.set_option("thought_level", "xhigh")
            again.set_option("mode", "plan")
            self.assertEqual((again.option("thought_level"), again.mode()), ("xhigh", "plan"), how)
            again.close()
        self.assertEqual([p["how"] for p in self.logged("picked_up")], ["load", "resume"])

    def test_the_usage_report_of_a_turn_is_kept(self):
        client = self.client(FAKE_AGY_USED="777000")
        turn = client.prompt("count me", timeout=30)
        self.assertEqual((turn.usage["used"], turn.usage["size"]), (777000, 1048576))


class Recorded(unittest.TestCase):
    """The same, against what the real agy 1.5.25 sent (the recording), played back."""

    def client(self, session, **more):
        client = acp.Client([sys.executable, REPLAY, RECORDED, session, str(SCALE)], "/", **more)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        return client

    def test_the_mode_option_answers_with_the_mode_it_holds(self):
        client = self.client("steer", one_turn=True)
        client.new_session("/")
        self.assertEqual(client.mode(), "default")
        client.set_option("thought_level", "low")
        client.set_option("mode", "auto")
        self.assertEqual(client.mode(), "auto")
        self.assertEqual(client.option("mode"), "auto")

    def test_a_load_comes_back_at_the_defaults_and_its_history_is_dropped(self):
        client = self.client("pickup.2", one_turn=True)
        client.request("session/list", {})          # the recording lists the sessions first
        seen = []
        client.resume_session(RECORDED_ID, "/", "load", history=seen.append)
        self.assertEqual((client.option("thought_level"), client.mode()), ("high", "default"))
        self.assertEqual(client.offers("thought_level"), ["low", "medium", "high", "xhigh"])
        self.assertTrue(seen, "a load sends the history first")

    def test_a_resume_comes_back_at_the_defaults_too(self):
        client = self.client("pickup.3", one_turn=True)
        client.resume_session(RECORDED_ID, "/", "resume")
        self.assertEqual((client.option("thought_level"), client.mode()), ("high", "default"))
        self.assertEqual(client.offers("thought_level"), ["low", "medium", "high", "xhigh"])

    def test_a_turns_usage_report_is_read_as_used_of_size(self):
        client = self.client("basics", one_turn=True)
        client.new_session("/")
        client.set_option("thought_level", "low")
        client.set_mode("auto")
        turn = client.prompt("Reply with just the word ready.", timeout=30)
        self.assertEqual((turn.usage["used"], turn.usage["size"]), (11174, 1048576))


class SignIn(unittest.TestCase):
    def test_agys_answer_without_a_sign_in_is_a_sign_in_problem(self):
        said = acp.AcpError("the agent refused: Authentication required", code=-32000,
                            said="Authentication required")
        self.assertTrue(acp.sign_in_refused(said))
        self.assertTrue(acp.sign_in_refused(acp.AcpError("x", code=-32000, said="authentication required: oauth")))

    def test_no_other_refusal_is_one(self):
        for error in (acp.AcpError("x", code=-32000, said="Something else broke"),
                      acp.AcpError("x", code=-32603, said="Authentication required"),
                      acp.AcpError("x", code=None, said="Authentication required"),
                      acp.AcpError("session/new failed"),
                      acp.AcpClosed("the agent's program ended"),
                      acp.AcpClosed("x", code=-32000, said="Authentication required"),
                      RuntimeError("Authentication required"), "Authentication required", None):
            self.assertFalse(acp.sign_in_refused(error), repr(error))

    def test_a_signed_out_stand_in_refuses_session_new_that_way(self):
        root = Path(tempfile.mkdtemp(prefix="gemini-signed-out-")).resolve()
        self.addCleanup(shutil.rmtree, str(root), ignore_errors=True)
        client = acp.Client([sys.executable, FAKE, "acp"], str(root), env_extra={"FAKE_AGY_SIGNED_OUT": "1"},
                            one_turn=True)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        with self.assertRaises(acp.AcpError) as refused:
            client.new_session(str(root))
        self.assertTrue(acp.sign_in_refused(refused.exception), repr(refused.exception))


class Version(unittest.TestCase):
    def test_the_label_is_read_from_a_page_that_shows_it(self):
        root = Path(tempfile.mkdtemp(prefix="gemini-version-")).resolve()
        self.addCleanup(shutil.rmtree, str(root), ignore_errors=True)
        page = root / "index.html"
        page.write_text('<html><span id="npversion">v1.23.456</span></html>')
        self.assertEqual(acp.client_version(str(page)), "1.23.456")

    def test_an_unreadable_page_or_one_with_no_label_gives_unknown_never_a_number(self):
        root = Path(tempfile.mkdtemp(prefix="gemini-version-")).resolve()
        self.addCleanup(shutil.rmtree, str(root), ignore_errors=True)
        self.assertEqual(acp.client_version(str(root / "missing.html")), "unknown")
        page = root / "index.html"
        page.write_text("<html>no label here</html>")
        self.assertEqual(acp.client_version(str(page)), "unknown")
        page.write_text('<span id="npversion">vNext</span>')
        self.assertEqual(acp.client_version(str(page)), "unknown")

    def test_the_apps_own_page_gives_its_own_label(self):
        page = (APP / "index.html").read_bytes()
        label = re.search(rb'id="npversion">v(\d+\.\d+\.\d+)<', page)
        self.assertIsNotNone(label, "the page shows its version")
        self.assertEqual(acp.client_version(), label.group(1).decode())

    def test_initialize_sends_it_as_the_clients_version(self):
        root = Path(tempfile.mkdtemp(prefix="gemini-version-")).resolve()
        self.addCleanup(shutil.rmtree, str(root), ignore_errors=True)
        log = root / "fake.log"
        client = acp.Client([sys.executable, FAKE, "acp"], str(root), env_extra={"FAKE_ACP_LOG": str(log)})
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        sent = [json.loads(line)["client"] for line in log.read_text().splitlines() if '"client"' in line][0]
        self.assertEqual(sent, {"name": "facilitator-operator", "title": "Facilitator operator",
                                "version": acp.client_version()})
        self.assertNotEqual(sent["version"], "0")


class Other_agents(unittest.TestCase):
    """Claude Code and Codex are started as before: nothing of Gemini's keys is on their entries."""

    def test_their_entries_hold_no_hold_and_no_stand_in_level_and_say_what_they_said(self):
        for name in ("claude", "codex"):
            for key in ("one_turn", "effort_as"):
                self.assertNotIn(key, agents.KNOWN[name], "%s %s" % (name, key))
        claude, codex = agents.KNOWN["claude"], agents.KNOWN["codex"]
        self.assertEqual((claude["mode"], claude["manual_mode"], claude["effort"]), ("auto", "default", "xhigh"))
        self.assertNotIn("mode_by", claude)
        self.assertTrue(claude.get("cancel_ends_queued", True))
        self.assertEqual((codex["mode_by"], codex["cancel_ends_queued"], codex["effort"]), ("option", False, "xhigh"))

    def test_the_client_keeps_its_own_held_task_check_beside_the_held_prompts(self):
        """The list of held prompts once took the name of the method that says whether a background task is
        held, so a Claude Code worker's list failed with "'list' object is not callable"."""
        client = acp.Client(["none"], "/", one_turn=True)
        self.assertTrue(callable(client._held))
        self.assertEqual(client._prompts_held, [])

    def test_the_one_turn_entry_is_gemini_alone(self):
        self.assertEqual([name for name, entry in agents.KNOWN.items() if entry.get("one_turn")], ["gemini"])


if __name__ == "__main__":
    unittest.main()
