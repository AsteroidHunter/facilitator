"""GET /agent-sign-ins: where the sign-in of each agent the board uses stands, for
Settings, Agents. Against a scratch copy of the board with its lock on, on a free
pair of ports, never 8877, with stand-in copies of Claude Code and Codex pinned
to the bundled lockfiles (as the board finds Facilitator's own copy) that answer
a status as the real programs do; no real claude or codex, no sign-in and no
network is touched.

  shape     the answer is {"agents": [{"name", "label", "state", "used"}]}, for
            every agent, Claude Code first, each state read by the operator's own
            sign-in command from the copy: ok, signed-out, api-key, other-way or
            unread; used says whether the board uses the agent (both when setup
            never asked); no environment and no program path
  one read  two requests at once run one read, both get its answer, and nothing
            is kept: the next request reads again
  broken    a read that fails (a non-zero exit, output not of that shape, no
            answer within 50 seconds) answers every agent as unread, with used
            as setup's answers say, and logs one error line with the reason,
            never what the operator printed; a copy of the board with no
            operator answers no agents
  who       the Mac's window, an agent and the signed-in phone are answered as
            /agent-models is, and a phone that is not signed in is refused as it
            is

    python3 -B -m unittest tests/test_agent_sign_ins.py -v
"""

import json
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import agents  # noqa: E402
import bridge_auth  # noqa: E402
from scratch_board import NO_PROXY, WindowBoard, until  # noqa: E402

PLATFORM = agents.platform_names()[0]
TRIPLE = agents.TRIPLES.get(PLATFORM)

# the stand-in programs: each answers a status as its control file says, and notes each run
STAND_IN = r'''#!%(python)s
import json, sys, time
control = json.loads(open(%(control)r).read())
with open(%(runs)r, "a") as log:
    log.write(" ".join(sys.argv[1:]) + "\n")
time.sleep(control.get("sleep", 0))
sys.stdout.write(control.get("out", ""))
sys.stderr.write(control.get("err", ""))
sys.exit(control.get("code", 0))
'''

# what the real programs say, as test_operator_agents.py stands them in
CLAUDE_STATES = {
    "ok": {"out": json.dumps({"loggedIn": True, "authMethod": "claude.ai"}), "code": 0},
    "signed-out": {"out": json.dumps({"loggedIn": False, "authMethod": "none"}), "code": 1},
    "other-way": {"out": json.dumps({"loggedIn": True, "authMethod": "api_key"}), "code": 0},
    "unread": {"out": "Welcome!\n{", "code": 0},
}
CODEX_STATES = {
    "ok": {"err": "Logged in using ChatGPT\n", "code": 0},
    "signed-out": {"err": "Not logged in\n", "code": 1},
    "api-key": {"err": "API key configured - Codex will use usage-based billing with your API key.\n", "code": 0},
    "other-way": {"err": "Logged in using access token\n", "code": 0},
    "unread": {"err": "Error checking login status: broken\n", "code": 1},
}
LABELS = {"claude": "Claude Code", "codex": "Codex"}
SECRET = "SECRET-OPERATOR-OUTPUT-4417"


def executable(path, text):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return path


class Board(unittest.TestCase):
    """The scratch board with its lock on, and a stand-in copy of each agent in its operator folder."""

    @classmethod
    def setUpClass(cls):
        if TRIPLE is None:
            raise unittest.SkipTest("no Codex program is bundled for this machine")
        cls.root = Path(tempfile.mkdtemp(prefix="agent-sign-ins-")).resolve()
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        cls.operator = cls.board.data / "operator"
        cls.program = cls.board.outer / "app" / "agent_operator" / "agent_operator.py"
        cls.original = cls.program.read_text()
        cls.controls = cls.root / "controls"
        cls.controls.mkdir()
        cls.runs = {name: cls.root / ("%s-runs.log" % name) for name in agents.CHOICE}
        cls.stand_in_copies()
        mock_env = mock.patch.dict("os.environ", {"FACILITATOR_TEST_LOCK": "1"})
        mock_env.start()
        try:
            cls.board.start()
        except BaseException:
            mock_env.stop()
            cls.tearDownClass()
            raise
        mock_env.stop()

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        shutil.rmtree(cls.root, ignore_errors=True)

    @classmethod
    def stand_in_copies(cls):
        """Facilitator's own copy of each agent, in the operator folder where the board's operator
        finds it: the pinned lockfile's folder, stamped with its SHA-256, holding the agent's program
        and the stand-in for Claude Code's and Codex's own."""
        for name in agents.CHOICE:
            entry = agents.KNOWN[name]
            sha = agents.lock_sha256(Path(agents.HERE) / entry["package"])
            pin = agents.pin_folder(name, cls.operator, sha)
            (pin / entry["program"]).parent.mkdir(parents=True, exist_ok=True)
            (pin / entry["program"]).write_text("// a stand-in\n")
            (pin / agents.STAMP).write_text(sha + "\n")
            own = (entry["claude_code"].format(platform=PLATFORM) if entry.get("claude_code")
                   else entry["codex_native"].format(platform=PLATFORM, triple=TRIPLE))
            executable(pin / own, STAND_IN % {"python": sys.executable, "control": str(cls.controls / (name + ".json")),
                                              "runs": str(cls.runs[name])})
            (cls.controls / (name + ".json")).write_text("{}")

    def setUp(self):
        self.addCleanup(self.restore)
        self.choose(claude=True, codex=True)
        for name in agents.CHOICE:
            self.runs[name].write_text("")
        self.says(CLAUDE_STATES["ok"], CODEX_STATES["ok"])
        (self.root / "argv.json").unlink(missing_ok=True)
        self.mark_log()

    def restore(self):
        """The board's copy of the operator as it was."""
        self.program.write_text(self.original)

    def mark_log(self):
        """Lines of the board's log from here on are this test's."""
        self.seen = 0
        self.seen = len(self.logged()[0])

    def choose(self, **answers):
        agents.write_chosen(self.operator, answers)

    def says(self, claude, codex):
        """What the stand-in copies answer to a status from now on."""
        (self.controls / "claude.json").write_text(json.dumps(claude))
        (self.controls / "codex.json").write_text(json.dumps(codex))

    def run_count(self, name):
        return len(self.runs[name].read_text().splitlines())

    def read(self, page=True):
        status, said = self.board.call("GET", "/agent-sign-ins", page=page)
        self.assertEqual(status, 200, said)
        return said

    def logged(self):
        """The error lines about this route the board wrote, and the whole text of its log."""
        lines, text = [], ""
        for log in sorted(self.board.logs.glob("*.log")):
            text += log.read_text()
        for line in text.splitlines():
            try:
                said = json.loads(line)
            except ValueError:
                continue
            if said.get("kind") == "agentsignin":
                lines.append(said)
        return lines[getattr(self, "seen", 0):], text

    def break_the_operator(self, body):
        """The board's own copy of the operator program replaced by a stand-in that notes how it was run
        (as argv) and then does body."""
        self.program.write_text("import json, sys\nopen(%r, 'w').write(json.dumps(sys.argv[1:]))\n%s\n"
                                % (str(self.root / "argv.json"), body))

    def unread(self, claude=True, codex=True):
        """The answer of a read that failed: every agent, each as setup's answers say it is used."""
        used = {"claude": claude, "codex": codex}
        return {"agents": [{"name": n, "label": LABELS[n], "state": "unread", "used": used[n]} for n in agents.CHOICE]}

    # -- the answer's shape

    def test_each_state_is_read_by_the_operator_from_the_copy(self):
        for claude in CLAUDE_STATES:
            for codex in CODEX_STATES:
                self.says(CLAUDE_STATES[claude], CODEX_STATES[codex])
                said = self.read()
                self.assertEqual(said, {"agents": [{"name": "claude", "label": "Claude Code", "state": claude, "used": True},
                                                   {"name": "codex", "label": "Codex", "state": codex, "used": True}]},
                                 (claude, codex))
        self.assertEqual(self.logged()[0], [])

    def test_the_operator_is_run_as_the_sign_in_command_asks_for_the_states(self):
        self.break_the_operator("sys.exit(1)")
        self.read()
        self.assertEqual(json.loads((self.root / "argv.json").read_text()),
                         ["sign-in", "--folder", str(self.operator), "--states"])

    def test_every_agent_is_listed_with_whether_the_board_uses_it(self):
        self.choose(claude=False, codex=True)
        self.says(CLAUDE_STATES["ok"], CODEX_STATES["signed-out"])
        self.assertEqual(self.read(), {"agents": [{"name": "claude", "label": "Claude Code", "state": "ok", "used": False},
                                                  {"name": "codex", "label": "Codex", "state": "signed-out", "used": True}]})
        self.choose(claude=True, codex=False)
        self.assertEqual([(a["name"], a["used"]) for a in self.read()["agents"]], [("claude", True), ("codex", False)])
        # with no record of setup's answers, both are used, Claude Code first
        (self.operator / "agents" / agents.CHOSEN_FILE).unlink()
        self.assertEqual([(a["name"], a["used"]) for a in self.read()["agents"]], [("claude", True), ("codex", True)])

    def test_the_answer_has_no_environment_and_no_path(self):
        said = json.dumps(self.read())
        for private in ("env", "argv", str(self.root), str(self.operator), "agents/claude", "node_modules"):
            self.assertNotIn(private, said)

    # -- one read at a time

    def test_two_requests_at_once_run_one_read_and_nothing_is_kept(self):
        self.says(dict(CLAUDE_STATES["signed-out"], sleep=2), CODEX_STATES["ok"])
        answers = []
        first = threading.Thread(target=lambda: answers.append(self.read()))
        first.start()
        self.assertTrue(until(lambda: self.run_count("claude") == 1, 20), "the read did not start")
        second = threading.Thread(target=lambda: answers.append(self.read()))
        second.start()             # it comes while the first read runs
        first.join(60)
        second.join(60)
        self.assertEqual(len(answers), 2)
        self.assertEqual(answers[0], answers[1])
        self.assertEqual([a["state"] for a in answers[0]["agents"]], ["signed-out", "ok"])
        self.assertEqual((self.run_count("claude"), self.run_count("codex")), (1, 1))
        # nothing was kept: a request after it reads again, and sees what the program says now
        self.says(CLAUDE_STATES["ok"], CODEX_STATES["signed-out"])
        self.assertEqual([a["state"] for a in self.read()["agents"]], ["ok", "signed-out"])
        self.assertEqual((self.run_count("claude"), self.run_count("codex")), (2, 2))

    # -- a read that fails

    def assert_unread_with_one_line(self, reason, **used):
        self.assertEqual(self.read(), self.unread(**used))
        lines, text = self.logged()
        self.assertEqual(len(lines), 1, lines)
        self.assertEqual(lines[0]["level"], "error")
        self.assertIn(reason, lines[0]["reason"])
        self.assertNotIn(SECRET, text)
        self.assertNotIn(str(self.root / "argv.json"), text)

    def test_a_read_that_exits_with_an_error_answers_unread_and_logs_the_reason_alone(self):
        self.break_the_operator("print(%r); print(%r, file=sys.stderr); sys.exit(3)" % (SECRET, SECRET))
        self.assert_unread_with_one_line("exited with status 3")

    def test_an_answer_not_of_the_shape_is_unread_and_what_it_said_is_never_logged(self):
        shapes = [SECRET,
                  json.dumps({"agents": [{"name": "claude", "label": "Claude Code", "state": SECRET, "used": True}]}),
                  json.dumps({"agents": [{"name": "claude", "label": "Claude Code", "state": "ok", "used": True,
                                          "env": SECRET}]}),
                  json.dumps({"agents": [{"name": SECRET, "label": "x", "state": "ok", "used": True}]}),
                  json.dumps({"agents": [{"name": "claude", "label": "Claude Code", "state": "ok"}]}),
                  json.dumps({"agents": [{"name": "claude", "label": "Claude Code", "state": "ok", "used": SECRET}]}),
                  json.dumps({"agents": SECRET}),
                  json.dumps({"env": {"HOME": SECRET}, "agents": []}),
                  json.dumps([SECRET]),
                  json.dumps({"agents": [{"name": "claude", "label": "Claude Code", "state": "ok", "used": True}] * 2})]
        for text in shapes:
            with self.subTest(text=text[:40]):
                self.mark_log()
                self.break_the_operator("print(%r)" % text)
                self.assert_unread_with_one_line("not of the shape")

    def test_a_failed_read_answers_every_agent_with_whether_the_board_uses_it(self):
        self.break_the_operator("sys.exit(1)")
        self.choose(claude=False, codex=True)
        self.assert_unread_with_one_line("exited with status 1", claude=False, codex=True)
        self.mark_log()
        self.choose(claude=True, codex=False)
        self.assert_unread_with_one_line("exited with status 1", claude=True, codex=False)
        # no record of setup's answers: both are used
        self.mark_log()
        (self.operator / "agents" / agents.CHOSEN_FILE).unlink()
        self.assert_unread_with_one_line("exited with status 1")

    def test_a_good_read_after_a_failed_one_is_a_good_answer(self):
        self.break_the_operator("sys.exit(1)")
        self.assertEqual(self.read(), self.unread())
        self.restore()
        self.assertEqual([a["state"] for a in self.read()["agents"]], ["ok", "ok"])

    def test_an_operator_answer_with_a_gemini_entry_is_accepted_and_its_new_states_are_known(self):
        for state in ("missing", "old", "unread"):
            answer = {"agents": [{"name": "claude", "label": "Claude Code", "state": "ok", "used": True},
                                 {"name": "codex", "label": "Codex", "state": "signed-out", "used": False},
                                 {"name": "gemini", "label": agents.GEMINI_NAME, "state": state, "used": True}]}
            self.break_the_operator("print(%r)" % json.dumps(answer))
            self.assertEqual(self.read(), answer, state)
        self.assertEqual(self.logged()[0], [])

    def test_the_fallback_lists_gemini_only_when_the_record_says_yes(self):
        self.break_the_operator("sys.exit(1)")
        record = self.operator / "agents" / agents.CHOSEN_FILE
        self.assertEqual([a["name"] for a in self.read()["agents"]], ["claude", "codex"])
        record.write_text(json.dumps({"claude": True, "codex": False}))
        self.assertEqual([a["name"] for a in self.read()["agents"]], ["claude", "codex"])
        record.write_text(json.dumps({"claude": True, "codex": False, "gemini": False}))
        self.assertEqual([a["name"] for a in self.read()["agents"]], ["claude", "codex"])
        record.write_text(json.dumps({"claude": True, "codex": False, "gemini": True}))
        self.assertEqual([(a["name"], a["label"], a["state"], a["used"]) for a in self.read()["agents"]],
                         [("claude", "Claude Code", "unread", True), ("codex", "Codex", "unread", False),
                          ("gemini", agents.GEMINI_NAME, "unread", True)])
        # no record at all: never Gemini
        record.unlink()
        self.assertEqual([a["name"] for a in self.read()["agents"]], ["claude", "codex"])

    def test_a_copy_of_the_board_with_no_operator_has_no_agent_to_ask_about(self):
        self.program.unlink()
        self.assertEqual(self.read(), {"agents": []})

    def test_no_answer_within_fifty_seconds_is_unread_for_the_waiting_too(self):
        self.break_the_operator("import time; print(%r); time.sleep(120)" % SECRET)
        answers = []
        first = threading.Thread(target=lambda: answers.append(self.read()))
        first.start()
        self.assertTrue(until(lambda: (self.root / "argv.json").exists(), 20), "the read did not start")
        started = time.monotonic()
        second = threading.Thread(target=lambda: answers.append(self.read()))
        second.start()
        first.join(90)
        second.join(90)
        self.assertEqual(answers, [self.unread(), self.unread()])
        self.assertLess(time.monotonic() - started, 55)
        lines, text = self.logged()
        self.assertEqual(len(lines), 1, lines)               # one read, one line
        self.assertIn("within 50 seconds", lines[0]["reason"])
        self.assertNotIn(SECRET, text)

    # -- who is answered

    def phone_call(self, route, token=None):
        """(status, JSON) of a GET on the phone's own port, signed in as token says."""
        phone = "http://127.0.0.1:%d" % (self.board.port + 1)
        headers = {"Origin": phone, "Sec-Fetch-Site": "same-origin"}
        if token:
            headers["Cookie"] = "%s=%s" % (bridge_auth.COOKIE, token)
        try:
            with NO_PROXY.open(urllib.request.Request(phone + route, headers=headers), timeout=90) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                try:
                    return refused.code, json.load(refused)
                except ValueError:
                    return refused.code, None

    def sign_in_the_phone(self):
        auth = self.board.data / "bridge-auth.json"
        with mock.patch.object(bridge_auth, "AUTH_FILE", auth), \
                mock.patch.object(bridge_auth, "LOCK_FILE", auth.with_suffix(".lock")):
            bridge_auth.set_password("Fixture-Bridge-7")
            verdict, token = bridge_auth.login("Fixture-Bridge-7")
        self.assertEqual(verdict, "ok")
        return token

    def test_the_signed_in_phone_gets_the_same_answer_as_the_window_and_as_agent_models_is_answered(self):
        self.says(CLAUDE_STATES["signed-out"], CODEX_STATES["api-key"])
        token = self.sign_in_the_phone()
        window = self.read()
        status, phone = self.phone_call("/agent-sign-ins", token)
        self.assertEqual((status, phone), (200, window))
        self.assertEqual([a["state"] for a in window["agents"]], ["signed-out", "api-key"])
        # the same callers are answered as /agent-models answers them
        self.assertEqual(self.phone_call("/agent-models", token)[0], 200)
        self.assertEqual(self.board.call("GET", "/agent-models", page=True)[0], 200)
        # an agent with the board's key, too
        self.assertEqual(self.board.call("GET", "/agent-models")[0], 200)
        self.assertEqual(self.read(page=False), window)

    def test_a_phone_that_is_not_signed_in_is_refused_as_agent_models_refuses_it(self):
        models, _ = self.phone_call("/agent-models")
        said, body = self.phone_call("/agent-sign-ins")
        self.assertNotEqual(models, 200)
        self.assertEqual(said, models)
        self.assertNotIn("agents", body or {})
        self.assertEqual(self.run_count("claude"), 0)        # nothing was read for it


if __name__ == "__main__":
    unittest.main()
