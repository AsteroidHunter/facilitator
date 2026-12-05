"""The explanation of a step that waits for an OK (app/agent_operator/explain.py), with a
stand-in program that records its arguments, environment, folder and input, so no real
Claude Code or network is used.

  call       the exact flags, the system prompt as the call's own argument with the board's
             address (no prompt file, so calls at once share none), no key or Claude Code
             variable in the environment, an empty folder of the operator's own, the masked
             command, the note, the reason, the folders and the cut line in the input; a step
             with no tool name has no Tool line
  answer     a 300-character answer comes back whole; is_error, bad JSON, an empty answer and
             a non-text result give none; an answer another model wrote (a plan or organization
             without Haiku) or with no model named gives none, logged without the command
  hung       a program that does not answer is killed by its own pid after the limit
  log        a failure's log line holds no command
  start      no sign-in or no program starts nothing; the helper in agents.py gives the pinned
             program only when installed and signed in
  repeats    the same step twice runs once, also while the first is running; a changed
             command runs again; only the newest 200 answers are kept
  parallel   two run together and a third waits

    python3 -B -m unittest tests/test_operator_explain.py -v
"""

import json
import os
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agents  # noqa: E402
import explain  # noqa: E402

STAND_IN = r'''#!%(python)s
import json, os, sys, time
control = json.loads(open(%(control)r).read())
data = sys.stdin.read()
with open(%(runs)r, "a") as log:
    log.write(json.dumps({"argv": sys.argv[1:], "env": dict(os.environ), "cwd": os.getcwd(),
                          "listing": sorted(os.listdir(".")), "input": data,
                          "prompt": sys.argv[sys.argv.index("--system-prompt") + 1] if "--system-prompt" in sys.argv else "",
                          "pid": os.getpid(), "time": time.time()}) + "\n")
time.sleep(control.get("sleep", 0))
sys.stdout.write(control.get("out", ""))
sys.exit(control.get("code", 0))
'''

STEP = {"tool": "Bash", "command": "rm -rf ~/Downloads/old-tests [hidden]", "name": "Clean up test files",
        "reason": "Destructive action", "cut": False}
FOLDER = "/Users/someone/project"
SECRET_ENV = {"HOME": "/Users/someone", "PATH": "/usr/bin", "ANTHROPIC_API_KEY": "sk-ant-secret",
              "CLAUDECODE": "1", "CLAUDE_CODE_OAUTH_TOKEN": "tok", "SSH_AUTH_SOCK": "/x"}


def answer(text, error=False, models=None):
    used = {name: {"inputTokens": 2, "outputTokens": 30, "cacheReadInputTokens": 1500, "cacheCreationInputTokens": 0}
            for name in (models or ["claude-haiku-5-5"])}
    return {"out": json.dumps({"type": "result", "is_error": error, "result": text, "modelUsage": used}), "code": 0}


class Setup(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="explain-test-"))
        self.runs = self.root / "runs.jsonl"
        self.control = self.root / "control.json"
        self.program = self.root / "claude"
        self.control.write_text(json.dumps(answer("Deletes a folder of old test files for good.")))
        self.program.write_text(STAND_IN % {"python": sys.executable, "control": str(self.control),
                                            "runs": str(self.runs)})
        self.program.chmod(self.program.stat().st_mode | stat.S_IXUSR)
        self.notes = []

    def tearDown(self):
        import shutil
        shutil.rmtree(self.root, ignore_errors=True)

    def explainer(self, **kw):
        kw.setdefault("signed_in", lambda: None)
        kw.setdefault("environ", SECRET_ENV)
        kw.setdefault("home", "/Users/someone")
        return explain.Explainer(kw.pop("program", self.program), self.root / "operator", note=self.notes.append, **kw)

    def set(self, control):
        self.control.write_text(json.dumps(control))

    def ran(self):
        if not self.runs.exists():
            return []
        return [json.loads(line) for line in self.runs.read_text().splitlines()]


class CallTest(Setup):
    def test_flags_prompt_environment_folder_and_input(self):
        text = self.explainer(board="127.0.0.1:9123").explain(STEP, FOLDER)
        self.assertEqual(text, "Deletes a folder of old test files for good.")
        (run,) = self.ran()
        argv = run["argv"]
        self.assertEqual(argv[:-2], ["-p", "--model", "claude-haiku-5-5", "--tools", "", "--strict-mcp-config",
                                     "--setting-sources", "user,project", "--disable-slash-commands", "--safe-mode",
                                     "--no-session-persistence", "--output-format", "json"])
        self.assertEqual(argv[-2], "--system-prompt")
        self.assertEqual(run["prompt"], explain.prompt_text("127.0.0.1:9123"))
        self.assertIn("http://127.0.0.1:9123 go to", run["prompt"])
        self.assertNotIn("{port}", run["prompt"])
        self.assertTrue(run["prompt"].startswith("You explain one step"))
        # no key, no variable of Claude Code's own, nothing but the few the clean environment keeps
        self.assertEqual(set(run["env"]) - {"PWD", "SHLVL", "_", "LC_CTYPE", "__CF_USER_TEXT_ENCODING"},
                         {"HOME", "PATH"})
        # the operator's own folder, empty, not the project's
        self.assertEqual(Path(run["cwd"]).resolve(), (self.root / "operator" / "explain" / "empty").resolve())
        self.assertEqual(run["listing"], [])
        self.assertEqual(run["input"], "\n".join([
            "Tool: Bash", "Command:", "rm -rf ~/Downloads/old-tests [hidden]", "Agent's note: Clean up test files",
            "Auto mode's reason: Destructive action", "Project folder: " + FOLDER, "Home folder: /Users/someone"]))

    def test_cut_line_only_when_cut_and_note_and_reason_only_when_there(self):
        self.explainer().explain({"tool": "WebFetch", "command": "https://example.com/a", "cut": True}, FOLDER)
        (run,) = self.ran()
        self.assertIn("(The command was cut here; it goes on.)", run["input"])
        self.assertNotIn("Agent's note", run["input"])
        self.assertNotIn("Auto mode's reason", run["input"])
        self.assertTrue(run["input"].startswith("Tool: WebFetch\nCommand:\nhttps://example.com/a\n(The command"))

    def test_no_tool_name_leaves_the_tool_line_out(self):
        self.explainer().explain({"command": "something the agent ran", "name": "Do a thing"}, FOLDER)
        (run,) = self.ran()
        self.assertTrue(run["input"].startswith("Command:\nsomething the agent ran\nAgent's note: Do a thing\n"))
        self.assertNotIn("Tool:", run["input"])
        self.assertNotIn("Bash", run["input"])

    def test_calls_at_once_share_no_prompt_file(self):
        self.set(dict(answer("Words."), sleep=1))
        one = self.explainer(board="127.0.0.1:9001")
        two = self.explainer(board="127.0.0.1:9002")
        jobs = [one.start(STEP, FOLDER), two.start(STEP, FOLDER)]
        self.assertEqual([job.wait(20) for job in jobs], ["Words.", "Words."])
        prompts = sorted(run["prompt"] for run in self.ran())
        self.assertEqual(prompts, sorted([explain.prompt_text("127.0.0.1:9001"), explain.prompt_text("127.0.0.1:9002")]))
        # nothing is written but the empty folder the calls run in
        self.assertEqual(sorted(path.name for path in (self.root / "operator" / "explain").iterdir()), ["empty"])
        self.assertEqual(list((self.root / "operator" / "explain" / "empty").iterdir()), [])

    def test_long_answer_comes_back_whole(self):
        long = ("Deletes " + "a very long folder name " * 12).strip() + "."
        self.assertGreater(len(long), 280)
        self.set(answer(long))
        self.assertEqual(self.explainer().explain(STEP, FOLDER), long)

    def test_a_long_command_goes_in_whole(self):
        step = dict(STEP, command="echo " + "x" * 7900)
        self.explainer().explain(step, FOLDER)
        self.assertIn("x" * 7900, self.ran()[0]["input"])


class AnswerTest(Setup):
    def check_none(self, control):
        self.set(control)
        self.assertIsNone(self.explainer().explain(STEP, FOLDER))

    def test_is_error_gives_none(self):
        self.check_none(answer("API Error: nope", error=True))

    def test_bad_json_gives_none(self):
        self.check_none({"out": "not json at all", "code": 0})

    def test_empty_gives_none(self):
        self.check_none(answer("   \n"))
        self.check_none({"out": "", "code": 1})

    def test_result_that_is_not_text_gives_none(self):
        self.check_none({"out": json.dumps({"is_error": False, "result": 5}), "code": 0})
        self.check_none({"out": json.dumps([1]), "code": 0})

    def test_an_answer_another_model_wrote_gives_none(self):
        self.check_none(answer("Deletes old test files.", models=["claude-sonnet-5-5"]))
        self.check_none(answer("Deletes old test files.", models=["claude-haiku-5-5", "claude-opus-5-5"]))
        self.assertEqual(len(self.notes), 2)
        self.assertIn("came from claude-sonnet-5-5, not claude-haiku-5-5", self.notes[0])
        self.assertIn("claude-opus-5-5", self.notes[1])

    def test_an_answer_with_no_model_named_gives_none(self):
        self.check_none({"out": json.dumps({"type": "result", "is_error": False, "result": "Deletes files."}), "code": 0})
        self.check_none({"out": json.dumps({"is_error": False, "result": "Deletes files.", "modelUsage": {}}), "code": 0})
        self.assertEqual(len(self.notes), 2)
        self.assertIn("an unnamed model", self.notes[0])

    def test_haiku_with_a_model_that_wrote_nothing_counts(self):
        out = json.loads(answer("Deletes old test files.")["out"])
        out["modelUsage"]["claude-opus-5-5"] = {"inputTokens": 0, "outputTokens": 0}
        self.set({"out": json.dumps(out), "code": 0})
        self.assertEqual(self.explainer().explain(STEP, FOLDER), "Deletes old test files.")

    def test_another_model_is_not_remembered(self):
        explainer = self.explainer()
        self.set(answer("Deletes old test files.", models=["claude-sonnet-5-5"]))
        self.assertIsNone(explainer.explain(STEP, FOLDER))
        self.set(answer("Deletes old test files."))
        self.assertEqual(explainer.explain(STEP, FOLDER), "Deletes old test files.")
        self.assertEqual(len(self.ran()), 2)

    def test_failures_are_not_remembered(self):
        explainer = self.explainer()
        self.set(answer("", error=True))
        self.assertIsNone(explainer.explain(STEP, FOLDER))
        self.set(answer("Deletes old test files."))
        self.assertEqual(explainer.explain(STEP, FOLDER), "Deletes old test files.")


class HungTest(Setup):
    def test_killed_by_its_pid_after_the_limit(self):
        self.set(dict(answer("late"), sleep=30))
        explainer = self.explainer(seconds=3)
        started = time.monotonic()
        self.assertIsNone(explainer.explain(STEP, FOLDER, seconds=20))
        self.assertLess(time.monotonic() - started, 12)
        (pid,) = explainer.killed
        self.assertEqual(pid, self.ran()[0]["pid"])
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)
        self.assertEqual(len(self.notes), 1)
        self.assertIn("within 3 seconds", self.notes[0])

    def test_a_late_job_gives_none_to_a_short_wait(self):
        self.set(dict(answer("slow"), sleep=2))
        job = self.explainer().start(STEP, FOLDER)
        self.assertIsNone(job.wait(0.2))
        self.assertEqual(job.wait(10), "slow")


class LogTest(Setup):
    def test_no_failure_line_holds_the_command(self):
        command = "curl https://secret-host.example/very-private-path"
        step = dict(STEP, command=command, name="a private note", reason="a private reason")
        for control in (answer("x", error=True), {"out": "garbage", "code": 3}, dict(answer("x"), sleep=30),
                        answer("Fetches a page from secret-host.", models=["claude-sonnet-5-5"])):
            self.set(control)
            self.explainer(seconds=1).explain(step, FOLDER, seconds=10)
        self.explainer(program=self.root / "missing").explain(step, FOLDER)
        self.assertEqual(len(self.notes), 5)
        for line in self.notes:
            for private in ("secret-host", "private", "curl"):
                self.assertNotIn(private, line)


class StartTest(Setup):
    def test_not_signed_in_starts_nothing(self):
        explainer = self.explainer(signed_in=lambda: "Claude Code is signed out.")
        self.assertIsNone(explainer.explain(STEP, FOLDER))
        self.assertEqual(self.ran(), [])
        self.assertFalse((self.root / "operator").exists())
        self.assertNotIn("signed out", " ".join(self.notes))

    def test_no_program_starts_nothing(self):
        self.assertIsNone(self.explainer(program=None).explain(STEP, FOLDER))
        self.assertEqual(self.ran(), [])

    def test_a_program_that_is_not_there_gives_none(self):
        self.assertIsNone(self.explainer(program=self.root / "gone").explain(STEP, FOLDER))

    def test_the_sign_in_is_read_from_the_program_by_default(self):
        explainer = explain.Explainer(self.program, self.root / "operator", environ=SECRET_ENV)
        self.assertIsNone(explainer.explain(STEP, FOLDER))   # the stand-in's answer to auth status is not JSON
        self.assertEqual([run["argv"][:2] for run in self.ran()], [["auth", "status"]])

    def test_the_helper_gives_the_pinned_program_only_when_installed(self):
        entry = dict(agents.KNOWN["claude"])
        program, why = agents.signed_in_claude(entry, self.root / "none")
        self.assertIsNone(program)
        self.assertIn("not installed", why)


class RepeatTest(Setup):
    def test_the_same_step_twice_runs_once(self):
        explainer = self.explainer()
        first = explainer.explain(STEP, FOLDER)
        self.assertEqual(explainer.explain(dict(STEP), FOLDER), first)
        self.assertEqual(len(self.ran()), 1)

    def test_the_same_step_while_running_runs_once(self):
        self.set(dict(answer("Slow words."), sleep=1))
        explainer = self.explainer()
        one, two = explainer.start(STEP, FOLDER), explainer.start(STEP, FOLDER)
        self.assertEqual((one.wait(10), two.wait(10)), ("Slow words.", "Slow words."))
        self.assertEqual(len(self.ran()), 1)

    def test_a_changed_command_folder_or_reason_runs_again(self):
        explainer = self.explainer()
        explainer.explain(STEP, FOLDER)
        explainer.explain(dict(STEP, command="rm -rf ~/Downloads/other"), FOLDER)
        explainer.explain(STEP, "/Users/someone/other")
        explainer.explain(dict(STEP, reason="Another reason"), FOLDER)
        self.assertEqual(len(self.ran()), 4)

    def test_only_the_newest_two_hundred_are_remembered(self):
        # the explainer's own start and _run keep and drop the answers; only the program is
        # left out (_call stands in for it), so 201 steps run in a moment
        explainer = self.explainer()
        calls = []
        explainer._call = lambda step, folder: calls.append(step["command"]) or "Words for %s." % step["command"]
        steps = [dict(STEP, command="echo %d" % number) for number in range(explain.REMEMBERED + 1)]
        for step in steps:
            self.assertEqual(explainer.explain(step, FOLDER), "Words for %s." % step["command"])
        self.assertEqual(len(calls), explain.REMEMBERED + 1)
        self.assertEqual(len(explainer._kept), explain.REMEMBERED)
        # the newest 200 cost nothing; the oldest, dropped, runs again
        for step in steps[1:]:
            explainer.explain(step, FOLDER)
        self.assertEqual(len(calls), explain.REMEMBERED + 1)
        self.assertEqual(explainer.explain(steps[0], FOLDER), "Words for echo 0.")
        self.assertEqual(calls[-1], "echo 0")
        self.assertEqual(len(calls), explain.REMEMBERED + 2)
        self.assertEqual(len(explainer._kept), explain.REMEMBERED)


class ParallelTest(Setup):
    def test_two_run_together_and_a_third_waits(self):
        self.set(dict(answer("Words."), sleep=1.5))
        explainer = self.explainer()
        jobs = [explainer.start(dict(STEP, command="echo %d" % n), FOLDER) for n in range(3)]
        for job in jobs:
            self.assertEqual(job.wait(20), "Words.")
        times = sorted(run["time"] for run in self.ran())
        self.assertEqual(len(times), 3)
        self.assertLess(times[1] - times[0], 1.0)      # the first two started together
        self.assertGreater(times[2] - times[0], 1.2)   # the third waited for one of them


if __name__ == "__main__":
    unittest.main()
