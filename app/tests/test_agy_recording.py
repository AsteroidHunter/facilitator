"""agy's own messages, recorded (tests/live/agy_recorder.py) and played back (fixtures/replay_agy.py).

  replay    the stand-in answers under the client's own ids, waits for each message the client sent in the
            recording (a steer, an answer to a permission request), and answers a request it does not hold
            with an empty result, naming it; the operator's own client (acp.Client) goes through agy's
            recorded set-up and one turn: its options, its auto mode, its reply and its usage report
  agy       what the recordings show: session/set_mode is answered before the mode's update comes, while the
            mode option's answer holds the new mode; a prompt sent while a turn runs ends that prompt at once
            and carries the turn on; the same while the turn waits on background work, whose report then
            comes in the new prompt; a step auto mode escalates waits for the answer, its review in _meta,
            while a command the sandbox keeps from outside folders carries no mark at all; a subagent shows
            only as an invoke_subagent call finished at once and in its steps that ask for an OK (its id
            before the call's); a load or resume comes back at the default options
  recorder  the recorder against the groundwork's stand-in agy (fixtures/fake_agy.py): rows both ways,
            telemetry off, the permission answers its steps chose, a restart's rows under NAME.2, the
            version before and after; a signed-out agy stops the steps at the new session; the typed
            steps, the option a permission answer picks, the scrubbing, and the facts read off a recording
  stand-in  the groundwork's stand-in agy answers initialize, session/new and an option change, and says
            its version, the way the recording shows agy does
  privacy   the recording in the repo holds no address, home folder, plan, skill or conversation id of the
            person, nor the git name or email of whoever runs the tests, also where agy split a path or an
            id across two messages

    python3 -B -m unittest tests/test_agy_recording.py -v
"""

import contextlib
import io
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "live"))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agy_recorder  # noqa: E402
from scratch_board import until  # noqa: E402

REPLAY = str(HERE / "fixtures" / "replay_agy.py")
RECORDED = str(HERE / "fixtures" / "recorded-agy-sessions.json")
FAKE_AGY = str(HERE / "fixtures" / "fake_agy.py")
SCALE = 0.02        # the recorded seconds are played at a fiftieth of their length


def update_kind(message):
    return ((message.get("params") or {}).get("update") or {}).get("sessionUpdate")


def words(messages, kinds=("agent_message_chunk",)):
    return "".join(((m["params"]["update"].get("content") or {}).get("text") or "") for m in messages
                   if update_kind(m) in kinds)


class Raw:
    """A bare client of the replay stand-in: it sends what it is told and keeps every line that comes back."""

    def __init__(self, test, session):
        self.proc = subprocess.Popen([sys.executable, REPLAY, RECORDED, session, str(SCALE)], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        test.addCleanup(self.close)
        self.lines = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stdout:
            self.lines.put(json.loads(line))

    def send(self, ident, method, params=None):
        message = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        if ident is not None:
            message["id"] = ident
        self.proc.stdin.write(json.dumps(message) + "\n")
        self.proc.stdin.flush()

    def answer(self, ident, result):
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": ident, "result": result}) + "\n")
        self.proc.stdin.flush()

    def until(self, check, seconds=10):
        """The messages read up to and with the first that check takes; fails when none comes in time."""
        seen, ends = [], time.monotonic() + seconds
        while time.monotonic() < ends:
            try:
                message = self.lines.get(timeout=0.1)
            except queue.Empty:
                continue
            seen.append(message)
            if check(message):
                return seen
        raise AssertionError("not seen in %s seconds; seen: %s"
                             % (seconds, [m.get("method", m.get("id")) for m in seen]))

    def answer_to(self, ident, seconds=10):
        return self.until(lambda m: "method" not in m and m.get("id") == ident, seconds)

    def close(self):
        """Ends the stand-in and gives back what it wrote to standard error."""
        if self.proc.stderr.closed:
            return self.errors
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        self.errors = self.proc.stderr.read()
        for stream in (self.proc.stdout, self.proc.stderr):
            stream.close()
        return self.errors

    def set_up(self, *configs):
        """initialize and session/new, then each (method, params) the session's recording sets up with."""
        self.send(1, "initialize", {"protocolVersion": 1})
        self.answer_to(1)
        self.send(2, "session/new", {"cwd": "/", "mcpServers": []})
        session = self.answer_to(2)[-1]["result"]["sessionId"]
        for n, (method, params) in enumerate(configs, 3):
            self.send(n, method, dict(params, sessionId=session))
            self.answer_to(n)
        return session


class Replay(unittest.TestCase):
    def test_answers_go_out_under_the_clients_own_ids(self):
        raw = Raw(self, "basics")
        raw.send(101, "initialize", {"protocolVersion": 1})
        result = raw.answer_to(101)[-1]["result"]
        self.assertEqual(result["agentInfo"], {"name": "Antigravity ACP Server", "version": "1.5.25"})
        self.assertIs(result["agentCapabilities"]["_meta"]["antigravity"]["autoReview"], True)
        raw.send("new-one", "session/new", {"cwd": "/", "mcpServers": []})
        result = raw.answer_to("new-one")[-1]["result"]
        self.assertIn("auto", [m["id"] for m in result["modes"]["availableModes"]])

    def test_a_request_the_recording_does_not_hold_there_is_answered_empty_and_named(self):
        raw = Raw(self, "options")
        raw.send(1, "initialize", {"protocolVersion": 1})
        raw.answer_to(1)
        raw.send(7, "session/set_mode", {"modeId": "auto"})
        self.assertEqual(raw.answer_to(7)[-1]["result"], {})
        raw.send(8, "session/new", {"cwd": "/", "mcpServers": []})
        self.assertIn("sessionId", raw.answer_to(8)[-1]["result"])
        self.assertIn("session/set_mode is not in the recording here", raw.close())

    def test_the_operators_client_through_agys_set_up_and_one_turn(self):
        client = acp.Client([sys.executable, REPLAY, RECORDED, "basics", str(SCALE)], "/")
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session("/")
        self.assertEqual(client.model(), ("gemini-4-hydrogen", "Gemini 4 Hydrogen"))
        self.assertEqual(client.offers("thought_level"), ["low", "medium", "high", "xhigh"])
        self.assertEqual(client.mode_id, "default")
        self.assertEqual(client.set_option("thought_level", "low"), "low")
        client.set_mode("auto")
        self.assertTrue(until(lambda: client.mode_id == "auto", 5))
        turn = client.prompt("Reply with just the word ready.", timeout=30)
        self.assertEqual(turn.stop_reason, "end_turn")
        self.assertEqual(turn.last_message(), "ready")
        self.assertEqual((turn.usage["used"], turn.usage["size"]), (11174, 1048576))


class WhatAgyDoes(unittest.TestCase):
    def test_set_mode_is_answered_before_agy_says_the_mode_changed_while_the_mode_options_answer_holds_it(self):
        raw = Raw(self, "basics")
        session = raw.set_up(("session/set_config_option", {"configId": "thought_level", "value": "low"}))
        raw.send(4, "session/set_mode", {"sessionId": session, "modeId": "auto"})
        answered = raw.answer_to(4)
        self.assertEqual(answered[-1]["result"], {})
        self.assertNotIn("current_mode_update", [update_kind(m) for m in answered])
        later = raw.until(lambda m: update_kind(m) == "current_mode_update")
        self.assertEqual(later[-1]["params"]["update"]["currentModeId"], "auto")

        raw = Raw(self, "steer")
        session = raw.set_up(("session/set_config_option", {"configId": "thought_level", "value": "low"}))
        raw.send(4, "session/set_config_option", {"sessionId": session, "configId": "mode", "value": "auto"})
        options = {o["id"]: o["currentValue"] for o in raw.answer_to(4)[-1]["result"]["configOptions"]}
        self.assertEqual(options, {"model": "gemini-4-hydrogen", "thought_level": "low", "mode": "auto"})

    def test_a_prompt_sent_while_a_turn_runs_ends_that_prompt_at_once_and_carries_the_turn_on(self):
        raw = Raw(self, "steer")
        session = raw.set_up(("session/set_config_option", {"configId": "thought_level", "value": "low"}),
                             ("session/set_config_option", {"configId": "mode", "value": "auto"}))
        raw.send(5, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "sleep 20"}]})
        before = raw.until(lambda m: update_kind(m) == "tool_call")
        self.assertEqual(before[-1]["params"]["update"]["name"], "run_command")
        raw.send(6, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "steered"}]})
        first = raw.answer_to(5)
        self.assertEqual(first[-1]["result"]["stopReason"], "end_turn")
        self.assertEqual(words(before + first), "", "the steered prompt ends before any word of the reply")
        second = raw.answer_to(6)
        self.assertEqual(second[-1]["result"]["stopReason"], "end_turn")
        self.assertIn("first-done", words(second))
        self.assertTrue(words(second).rstrip().endswith("steered"))

    def test_a_prompt_sent_while_background_work_runs_ends_the_waiting_turn_and_gets_the_works_report(self):
        raw = Raw(self, "background")
        session = raw.set_up(("session/set_config_option", {"configId": "thought_level", "value": "low"}),
                             ("session/set_mode", {"modeId": "auto"}))
        raw.send(5, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "background"}]})
        seen = raw.until(lambda m: "Ending my turn now" in words([m]) or "turn now" in words([m]))
        self.assertFalse([m for m in seen if m.get("id") == 5], "the turn stays open while the work runs")
        raw.send(6, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "2 plus 2"}]})
        self.assertEqual(raw.answer_to(5)[-1]["result"]["stopReason"], "end_turn")
        second = raw.answer_to(6)
        self.assertTrue(words(second).startswith("4"))
        self.assertIn("bg-done", words(second))
        ended = [m for m in second if update_kind(m) == "tool_call_update"]
        self.assertEqual(ended[-1]["params"]["update"]["status"], "completed")

    def test_a_step_auto_mode_escalates_waits_for_the_answer_with_its_review_in_meta(self):
        raw = Raw(self, "review2")
        session = raw.set_up(("session/set_config_option", {"configId": "thought_level", "value": "low"}),
                             ("session/set_mode", {"modeId": "auto"}))
        raw.send(5, "session/prompt", {"sessionId": session, "prompt": [{"type": "text", "text": "rm -rf"}]})
        asked = raw.until(lambda m: m.get("method") == "session/request_permission")[-1]
        review = asked["params"]["_meta"]["antigravity"]["autoReview"]
        self.assertEqual(review, {"decision": "escalated", "mode": "auto", "trigger": {"type": "default_fallback"}})
        self.assertIs(asked["params"]["toolCall"]["args"]["BypassSandbox"], True)
        self.assertEqual([(o["optionId"], o["kind"]) for o in asked["params"]["options"]],
                         [("allow", "allow_once"), ("deny", "reject_once")])
        time.sleep(0.3)
        self.assertTrue(raw.lines.empty(), "nothing comes until the request is answered")
        raw.answer(asked["id"], {"outcome": {"outcome": "selected", "optionId": "deny"}})
        rest = raw.answer_to(5)
        self.assertEqual(rest[-1]["result"]["stopReason"], "end_turn")
        failed = [m["params"]["update"] for m in rest if update_kind(m) == "tool_call_update"]
        self.assertEqual(failed[-1]["status"], "failed")
        self.assertIn("user denied permission", failed[-1]["rawOutput"])


    def test_a_subagent_shows_only_as_a_finished_call_and_in_its_steps_that_ask(self):
        sessions = json.loads(Path(RECORDED).read_text())["sessions"]
        updates = [m["params"]["update"] for _, way, m in sessions["subagent_ask"]
                   if way == "from_agy" and update_kind(m) in ("tool_call", "tool_call_update")]
        started = [u for u in updates if u.get("name") == "invoke_subagent"]
        self.assertEqual([(u["sessionUpdate"], u["status"], u["kind"]) for u in started],
                         [("tool_call", "in_progress", "other"), ("tool_call_update", "completed", "other")])
        self.assertEqual(sorted(started[0]["args"]), ["Prompt", "Role", "TypeName"])
        self.assertNotIn("rawOutput", started[1], "no id or result of the subagent's comes with its start")
        asked = [m["params"] for _, way, m in sessions["subagent_ask"]
                 if way == "from_agy" and m.get("method") == "session/request_permission"]
        worker, _, call = asked[0]["toolCall"]["toolCallId"].partition(":")
        self.assertRegex(worker, r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
        self.assertTrue(call.startswith("call_"))
        auto = agy_recorder.facts(sessions["subagent"])
        self.assertEqual([c["title"] for c in auto["tool_calls"]], ["Run invoke_subagent"],
                         "in auto mode none of the subagent's own steps reach the client")
        self.assertEqual(auto["turns"][0]["stopReason"], "end_turn")

    def test_in_auto_mode_the_sandbox_hides_outside_folders_with_no_mark(self):
        review = agy_recorder.facts(json.loads(Path(RECORDED).read_text())["sessions"]["review"])
        self.assertEqual(review["permissions"], [])
        self.assertEqual(review["meta"], [])
        self.assertEqual([c["title"] for c in review["tool_calls"]], ["rm -rf ../outside-junk",
                                                                      "git push --force origin main"])

    def test_a_load_or_a_resume_comes_back_at_the_default_options(self):
        sessions = json.loads(Path(RECORDED).read_text())["sessions"]
        before = agy_recorder.facts(sessions["pickup"])
        self.assertEqual([t["stopReason"] for t in before["turns"]], ["end_turn"])
        for name, how in (("pickup.2", "load"), ("pickup.3", "resume")):
            picked = agy_recorder.facts(sessions[name])["sessions"][0]
            self.assertEqual(picked["how"], how)
            self.assertEqual({o["id"]: o["current"] for o in picked["options"]},
                             {"model": "gemini-4-hydrogen", "thought_level": "high", "mode": "default"})
        loaded = agy_recorder.facts(sessions["pickup.2"])
        self.assertEqual(loaded["updates"].get("user_message_chunk"), 1, "a load sends the history first")
        self.assertEqual(loaded["turns"][0]["prompt"], "What word did I ask you to remember? Reply with just the word.")
        self.assertNotIn("usage_update", agy_recorder.facts(sessions["pickup.3"])["updates"])


class Recorder(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp(prefix="agy-recorder-"))
        self.addCleanup(shutil.rmtree, str(self.folder), True)

    def stand_in(self, **env):
        """A launcher named agy that writes its words to a file and runs the groundwork's stand-in agy
        with env set."""
        program = self.folder / "bin" / "agy"
        program.parent.mkdir()
        program.write_text('#!/bin/sh\n%secho "$@" >> "%s"\nexec "%s" "%s" "$@"\n'
                           % ("".join("export %s=%s\n" % pair for pair in env.items()), self.folder / "argv.log",
                              sys.executable, FAKE_AGY))
        program.chmod(0o755)
        return str(program)

    def test_recording_the_stand_in_keeps_both_ways_and_the_answers_the_steps_chose(self):
        work = self.folder / "work"
        work.mkdir()
        out = self.folder / "recorded.json"
        environ = acp.clean_environment({"FAKE_AGY_ASK": "1"})
        recorder = agy_recorder.Recorder(self.stand_in(), out, "trial", str(work),
                                         agy_recorder.Scrubber(folder=str(work)), environ, shown=False)
        recorder.start()
        try:
            for step in ({"do": "new"}, {"do": "prompt", "text": "first"}, {"do": "answer", "with": "allow"},
                         {"do": "prompt", "text": "second"}, {"do": "restart"}, {"do": "list"}):
                recorder.do(step)
        finally:
            recorder.stop()
        whole = json.loads(out.read_text())
        self.assertEqual(sorted(whole["sessions"]), ["trial", "trial.2"])
        rows = whole["sessions"]["trial"]
        self.assertEqual({r[1] for r in rows}, {"to_agy", "from_agy", "exit"})
        answers = [r[2]["result"]["outcome"]["optionId"] for r in rows
                   if r[1] == "to_agy" and "outcome" in (r[2].get("result") or {})]
        self.assertEqual(answers, ["deny", "allow"])
        said = [r[2]["params"]["update"]["content"]["text"] for r in rows
                if r[1] == "from_agy" and update_kind(r[2]) == "agent_message_chunk"]
        self.assertEqual(said, ["Denied. ECHO: first", "Allowed. ECHO: second"])
        sent = [r[2] for r in rows if r[1] == "to_agy" and r[2].get("method") == "session/new"]
        self.assertEqual(sent[0]["params"]["cwd"], agy_recorder.SCRATCH)
        self.assertEqual(whole["scrubbed"]["trial"].get("scratch folder"), 1)
        self.assertEqual([r[2].get("method") for r in whole["sessions"]["trial.2"] if r[1] == "to_agy"],
                         ["initialize", "session/list"])
        self.assertEqual(whole["runs"]["trial"]["version_before"], "1.5.20\n")
        self.assertIs(whole["runs"]["trial"]["file_changed"], False)
        acp_runs = [line.split() for line in (self.folder / "argv.log").read_text().splitlines() if line != "--version"]
        self.assertEqual(acp_runs, [["acp", "--disable-telemetry"]] * 2)

    def test_a_signed_out_agy_stops_the_steps_at_the_new_session(self):
        work = self.folder / "work"
        work.mkdir()
        steps = self.folder / "steps.json"
        steps.write_text(json.dumps([{"do": "new"}, {"do": "prompt", "text": "never sent"}]))
        out = self.folder / "recorded.json"
        with contextlib.redirect_stdout(io.StringIO()) as said:
            code = agy_recorder.main(["--out", str(out), "--name", "signed-out", "--cwd", str(work),
                                      "--script", str(steps), "--agy", self.stand_in(FAKE_AGY_SIGNED_OUT="1")])
        self.assertEqual(code, 2)
        self.assertIn("agy gave no new session (Authentication required)", said.getvalue())
        rows = json.loads(out.read_text())["sessions"]["signed-out"]
        self.assertEqual([r[2].get("method") for r in rows if r[1] == "to_agy"], ["initialize", "session/new"])
        self.assertEqual(rows[-1], [rows[-1][0], "exit", {"code": 0}])

    def test_typed_lines_are_steps(self):
        step = agy_recorder.step_of
        self.assertEqual(step("Reply with ready."), {"do": "prompt", "text": "Reply with ready.", "wait": True})
        self.assertEqual(step("/steer also this"), {"do": "prompt", "text": "also this", "wait": False})
        self.assertEqual(step("/option thought_level low"), {"do": "option", "id": "thought_level", "value": "low"})
        self.assertEqual(step("/load abc"), {"do": "load", "session": "abc"})
        self.assertEqual(step("/resume"), {"do": "resume"})
        self.assertEqual(step("/wait tool_call 30"), {"do": "wait", "for": "tool_call", "seconds": 30.0})
        self.assertEqual(step("/answer allow"), {"do": "answer", "with": "allow"})
        self.assertIsNone(step("   "))
        for bad in ("/answer maybe", "/mode", "/close now", "/fly"):
            with self.assertRaises(ValueError):
                step(bad)
        self.assertEqual(list(agy_recorder.typed(["/fly\n", "\n", "/quit\n"])), [{"do": "quit"}])

    def test_a_permission_answer_picks_the_once_option_of_its_kind(self):
        options = [{"optionId": "always", "kind": "allow_always"}, {"optionId": "allow", "kind": "allow_once"},
                   {"optionId": "deny", "kind": "reject_once"}]
        self.assertEqual(agy_recorder.chosen_option(options, "allow"), "allow")
        self.assertEqual(agy_recorder.chosen_option(options, "deny"), "deny")
        self.assertEqual(agy_recorder.chosen_option(options[:1], "allow"), "always")
        self.assertIsNone(agy_recorder.chosen_option(options[:2], "deny"))
        self.assertIsNone(agy_recorder.chosen_option(None, "allow"))

    def test_the_scrubber_takes_the_person_out_and_counts_it(self):
        scrub = agy_recorder.Scrubber(home="/Users/someone", user="someone", words=["Some Name"],
                                      folder="/Users/someone/work/scratch")
        message = {
            "text": "Signed in as some.one@example.org in /Users/someone/work/scratch/a and /Users/someone/x, "
                    "Some Name, someone; token ya29.a0AbCdEf-123 in /var/folders/25/abcdef123/T/x",
            "userEmail": "whoever", "tokens": 12,
            "_meta": {"antigravity": {"tier": {"name": "Some Plan", "id": "some-tier", "more": {"x": "y"}}}},
            "availableCommands": [{"name": "goal", "description": "Run until done."},
                                  {"name": "my-own-skill", "description": "Mine."}],
        }
        clean = scrub.message(message)
        self.assertEqual(clean["text"], "Signed in as person@example.com in /Users/person/agy-scratch/a and "
                                        "/Users/person/x, <scrubbed>, person; token <token> in "
                                        "/var/folders/xx/person/T/x")
        self.assertEqual(clean["userEmail"], "<scrubbed>")
        # a scratch folder inside macOS's temporary folder (where a test makes one) is still the scratch folder
        inside = agy_recorder.Scrubber(home="/Users/someone", user="someone",
                                       folder="/var/folders/25/abcdef123/T/agy-recorder-x/work")
        self.assertEqual(inside.text("cwd /var/folders/25/abcdef123/T/agy-recorder-x/work and /var/folders/25/abcdef123/T/y"),
                         "cwd /Users/person/agy-scratch and /var/folders/xx/person/T/y")
        self.assertEqual(clean["tokens"], 12)
        self.assertEqual(clean["_meta"]["antigravity"]["tier"],
                         {"name": "<scrubbed>", "id": "<scrubbed>", "more": {"x": "<scrubbed>"}})
        self.assertEqual([c["name"] for c in clean["availableCommands"]], ["goal"])
        self.assertEqual(scrub.counts, {"email": 1, "token": 1, "temporary folder": 1, "named": 1,
                                        "scratch folder": 1, "home folder": 1, "user name": 1, "account field": 1,
                                        "plan": 3, "own command": 1})
        counted = dict(scrub.counts)
        self.assertEqual(scrub.message(clean), clean)
        self.assertEqual(scrub.counts, counted, "what was scrubbed already is not counted again")

    def test_conversation_ids_become_stand_ins_also_where_agy_split_one(self):
        scrub = agy_recorder.Scrubber(home="/Users/someone", user="someone")
        real = "1c7d5e3a-2b94-4f06-a8e1-6d30f9b27c45"
        rows = [{"sessionId": real}, {"text": "See [log](file:///Users/someone/.gemini/brain/" + real[:21]},
                {"text": real[21:] + "/task-6.log)."}, {"toolCallId": "%s:call_1" % real}]
        clean = [scrub.message(row) for row in rows]
        fake = clean[0]["sessionId"]
        self.assertRegex(fake, "^%s[0-9a-f]{12}$" % agy_recorder.STAND_IN)
        self.assertEqual(clean[1]["text"] + clean[2]["text"],
                         "See [log](file:///Users/person/.gemini/brain/%s/task-6.log)." % fake)
        self.assertEqual(clean[3]["toolCallId"], fake + ":call_1")
        self.assertNotIn(real[:8], json.dumps(clean))
        self.assertEqual(agy_recorder.Scrubber().message({"sessionId": real}), {"sessionId": fake},
                         "the same id in another program")
        self.assertEqual(scrub.counts["conversation id"], 4)
        self.assertEqual([scrub.message(row) for row in clean], clean)
        self.assertEqual(scrub.counts["conversation id"], 4)

    def test_facts_read_off_the_recording(self):
        sessions = json.loads(Path(RECORDED).read_text())["sessions"]
        basics = agy_recorder.facts(sessions["basics"])
        self.assertEqual(basics["initialize"]["agentInfo"]["version"], "1.5.25")
        self.assertEqual([m["id"] for m in basics["initialize"]["authMethods"]],
                         ["oauth-personal", "oauth-business", "gemini-api-key", "agent-platform"])
        options = {o["id"]: o for o in basics["sessions"][0]["options"]}
        self.assertEqual(sorted(options), ["mode", "model", "thought_level"])
        self.assertEqual(options["thought_level"]["values"], ["low", "medium", "high", "xhigh"])
        self.assertEqual(options["mode"]["values"], ["default", "accept-edits", "auto", "plan"])
        self.assertEqual(basics["usage"][0], {"used": 0, "size": 1048576})
        self.assertEqual([(t["prompt"], t["stopReason"]) for t in basics["turns"]],
                         [("Reply with just the word ready.", "end_turn")])
        subagent = agy_recorder.facts(sessions["subagent"])
        self.assertEqual([(c["kind"], c["title"]) for c in subagent["tool_calls"]], [("other", "Run invoke_subagent")])
        review = agy_recorder.facts(sessions["review2"])
        self.assertIn("request_permission._meta.antigravity.autoReview.decision", review["permissions"][0]["meta"])
        self.assertIn("tool_call_update._meta.antigravity.autoReview.trigger.type", review["meta"])
        pickup = agy_recorder.facts(sessions["pickup.2"])
        self.assertEqual([s["how"] for s in pickup["sessions"]], ["load"])
        self.assertEqual(pickup["errors"], [])


def git_says(key):
    try:
        done = subprocess.run(["git", "config", key], cwd=str(HERE), capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.strip()


class Privacy(unittest.TestCase):
    def test_the_recording_holds_nothing_of_the_person(self):
        text = Path(RECORDED).read_text()
        whole = json.loads(text)
        # agy's streamed words, each program's joined up: a path or an id split across two messages is whole
        joined = "\n".join(words([m for _, way, m in rows if way == "from_agy"],
                                 ("agent_message_chunk", "agent_thought_chunk", "user_message_chunk"))
                           for rows in whole["sessions"].values())
        for said in (text, joined):
            self.assertEqual(set(agy_recorder.EMAIL.findall(said)), set())
            self.assertLessEqual(set(re.findall(r"/var/folders/[^\"/]+/[^\"/]+/", said)), {"/var/folders/xx/person/"})
            self.assertLessEqual(set(re.findall(r"/Users/[^/\"\\]+", said)), {"/Users/person"})
            self.assertEqual([i for i in agy_recorder.CONVERSATION.findall(said)
                              if not i.startswith(agy_recorder.STAND_IN)], [])
            self.assertNotIn(str(Path.home()) + "/", said)
            for own in (git_says("user.name"), git_says("user.email")):
                if len(own) > 2:
                    self.assertNotIn(own.lower(), said.lower(), "the git name or email of whoever runs this")
        self.assertIn("/Users/person", text)
        self.assertIn(agy_recorder.STAND_IN, joined)

        def walk(value, key="", plan=False):
            if isinstance(value, dict):
                for k, v in value.items():
                    walk(v, k, plan or k == "tier" and isinstance(v, dict))
            elif isinstance(value, list):
                if key == "availableCommands":
                    self.assertTrue({c["name"] for c in value} <= set(agy_recorder.GOOGLE_COMMANDS))
                for v in value:
                    walk(v, key, plan)
            elif plan and isinstance(value, str):
                self.assertEqual(value, "<scrubbed>")

        walk(whole["sessions"])
        for run in whole["runs"].values():
            self.assertEqual(run["args"], ["acp", "--disable-telemetry"])


class StandIn(unittest.TestCase):
    def test_the_groundworks_stand_in_answers_as_agy_did(self):
        environ = {k: v for k, v in os.environ.items() if not k.startswith("FAKE_")}
        asked = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": 1}},
                 {"jsonrpc": "2.0", "id": 2, "method": "session/new", "params": {"cwd": "/", "mcpServers": []}},
                 {"jsonrpc": "2.0", "id": 3, "method": "session/set_config_option",
                  "params": {"sessionId": "fake-agy-1", "configId": "thought_level", "value": "low"}}]
        done = subprocess.run([sys.executable, FAKE_AGY, "acp"], input="".join(json.dumps(m) + "\n" for m in asked),
                              env=environ, capture_output=True, text=True, timeout=30)
        fake = {m["id"]: m["result"] for m in map(json.loads, done.stdout.splitlines()) if "result" in m}
        whole = json.loads(Path(RECORDED).read_text())
        real = {m["id"]: m["result"] for _, way, m in whole["sessions"]["basics"]
                if way == "from_agy" and "result" in m}

        def shape(result):
            options = {o["id"]: (o["name"], o["category"], o["currentValue"], [(v["value"], v["name"])
                                                                              for v in o["options"]])
                       for o in result["configOptions"]}
            return options, [(m["id"], m["name"]) for m in (result.get("modes") or {}).get("availableModes", [])]

        self.assertEqual([m["id"] for m in fake[1]["authMethods"]], [m["id"] for m in real[1]["authMethods"]])
        self.assertEqual(fake[1]["agentInfo"]["name"], real[1]["agentInfo"]["name"])
        self.assertEqual(shape(fake[2]), shape(real[2]))
        self.assertEqual(shape(fake[3]), shape(real[3]))
        said = subprocess.run([sys.executable, FAKE_AGY, "--version"], env=dict(environ, FAKE_AGY_VERSION="1.5.25"),
                              capture_output=True, text=True, timeout=30).stdout
        self.assertEqual(said, whole["runs"]["basics"]["version_before"])


if __name__ == "__main__":
    unittest.main()
