"""The skill's helper (scripts/onboard.py) on one of the owner's servers,
against a stand-in for the board's agent door over TCP, and on the Mac,
where it must never take a server lane's path for a folder there.

  operator  inspect for an agent the server's operator started names the curl
            config the operator keeps for its lane, the board's base and the
            runbook, with the first word of the name the operator was given,
            and calls nothing; with no key file there yet, or no lane named, it
            says so
  by hand   an agent the operator did not start is told so: it joins nothing,
            calls nothing, keeps no key and starts nothing
  mac       on the Mac the helper resolves only lanes whose folders are here

    python3 -B -m unittest tests/test_onboard_remote.py
"""

import http.server
import importlib.util
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLONE = HERE.parent.parent
HELPER = CLONE / ".agents" / "skills" / "facilitator" / "scripts" / "onboard.py"
KEY = "k-" + "x" * 40
SERVER_KEY = "s-" + "y" * 40
class Board(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class Handler(http.server.BaseHTTPRequestHandler):
    answers = {}     # route without query -> (status, body); a status of None cuts the call
    seen = []

    def log_message(self, *args):
        pass

    def answer(self):
        route = self.path.split("?", 1)[0]
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length) if length else b""
        Handler.seen.append((self.command, self.path, self.headers.get("authorization"), body))
        status, payload = Handler.answers.get(route, (404, {"error": "not found"}))
        if status is None:
            return      # the call is cut: the connection closes with no answer
        raw = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    do_GET = do_POST = answer


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class OnAServer(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="ob-", dir="/tmp")).resolve()
        self.top = self.home / ".facilitator"
        skill = self.top / "skill"
        scripts = skill / ".agents" / "skills" / "facilitator" / "scripts"
        scripts.mkdir(parents=True)
        shutil.copy(HELPER, scripts / "onboard.py")
        # the operator, stood in for: it notes how it was started and ends
        (self.top / "operator").mkdir()
        (self.top / "operator" / "agent_operator.py").write_text(
            "import sys, pathlib\n"
            f"pathlib.Path({str(self.home / 'operator-started')!r}).write_text(' '.join(sys.argv[1:]))\n")
        (skill / "app").mkdir()
        (skill / "app" / "RUNBOOK.md").write_text("runbook")
        self.port = free_port()
        (skill / "remote.json").write_text(json.dumps({"server": "lab", "name": "lab", "home": str(self.top),
                                                       "board": f"http://127.0.0.1:{self.port}"}))
        (self.top / "server.key").write_text(SERVER_KEY + "\n")
        self.script = scripts / "onboard.py"
        self.project = self.home / "demo"
        self.project.mkdir()
        self.board = None
        Handler.answers, Handler.seen = {}, []

    def tearDown(self):
        if self.board is not None:
            self.board.shutdown()
            self.board.server_close()
        shutil.rmtree(self.home, ignore_errors=True)

    def serve(self):
        self.board = Board(("127.0.0.1", self.port), Handler)
        threading.Thread(target=self.board.serve_forever, daemon=True).start()

    def run_helper(self, *words, timeout=60, stdin=None, blocked=False, **env):
        start = [sys.executable, "-B", "-c", BLOCKED_RUN] if blocked else [sys.executable, "-B"]
        r = subprocess.run([*start, str(self.script), *words], cwd=self.project,
                           env={**os.environ, "HOME": str(self.home), **env}, capture_output=True, text=True,
                           timeout=timeout, input=stdin)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout, json.loads(r.stdout.strip().splitlines()[-1])

    def operator_key(self, lane="demo", name=None):
        room = self.top / "operator" / "lanes"
        room.mkdir(mode=0o700, parents=True, exist_ok=True)
        (room / (lane + ".key")).write_text(KEY + "\n")
        (room / (lane + ".curl")).write_text('header = "Authorization: Bearer %s"\n' % KEY)
        (room / (lane + ".json")).write_text(json.dumps({"name": name}) + "\n")
        return room / (lane + ".curl")

    def started(self):
        return (self.home / "operator-started").exists()

    def test_an_agent_the_operator_started_is_named_the_operators_key_file_and_calls_nothing(self):
        self.serve()
        config = self.operator_key(name="Robin Example")
        out, said = self.run_helper("inspect", FACILITATOR_OPERATOR_AGENT="1", FACILITATOR_OPERATOR_LANE="demo")
        self.assertEqual(said, {"status": "ready", "owner": "demo", "curl": f"-K {config}", "base": "http://board",
                                "runbook": str(self.top / "skill" / "app" / "RUNBOOK.md"), "name": "Robin",
                                "remote": True, "server": "lab"})
        self.assertNotIn(KEY, out)
        self.assertEqual(Handler.seen, [], "inspect called the board")
        self.assertFalse(self.started(), "inspect started the operator")

    def test_no_key_file_yet_or_no_lane_named_says_so(self):
        self.serve()
        _, said = self.run_helper("inspect", FACILITATOR_OPERATOR_AGENT="1", FACILITATOR_OPERATOR_LANE="demo")
        self.assertEqual((said["status"], said["owner"]), ("key_refused", "demo"))
        self.assertIn("try again in a minute", said["detail"])
        for lane in ("", "../demo", "Demo"):
            with self.subTest(lane=lane):
                _, said = self.run_helper("inspect", FACILITATOR_OPERATOR_AGENT="1", FACILITATOR_OPERATOR_LANE=lane)
                self.assertEqual(said["status"], "project_unknown")
        self.assertEqual(Handler.seen, [])

    def test_an_agent_the_operator_did_not_start_joins_nothing(self):
        self.serve()
        self.operator_key()
        for words in (["inspect"], ["inspect", "--board", "demo"], ["inspect", "--path", str(self.project)]):
            with self.subTest(words=words):
                env = {k: v for k, v in os.environ.items() if k not in ("FACILITATOR_OPERATOR_AGENT",
                                                                         "FACILITATOR_OPERATOR_LANE")}
                r = subprocess.run([sys.executable, "-B", str(self.script), *words], cwd=self.project,
                                   env={**env, "HOME": str(self.home)}, capture_output=True, text=True, timeout=60)
                self.assertEqual(r.returncode, 0, r.stderr)
                said = json.loads(r.stdout.strip().splitlines()[-1])
                self.assertEqual(said["status"], "operator_only")
                self.assertNotIn(KEY, r.stdout)
        self.assertEqual(Handler.seen, [], "a join reached the board")
        self.assertFalse((self.top / "agents").exists(), "a key folder for agents started by hand was made")
        self.assertFalse(self.started(), "inspect started the operator")


class OnTheMac(unittest.TestCase):
    def test_a_server_lanes_path_is_never_a_folder_here(self):
        spec = importlib.util.spec_from_file_location("onboard_helper_mac", HELPER)
        helper = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(helper)
        here = Path(tempfile.mkdtemp(prefix="ob-mac-", dir="/tmp")).resolve()
        try:
            (here / "local").mkdir()
            state = {"pwds": {"far": str(here), "near": str(here / "local")},
                     "busy": {"far": None, "near": None},
                     "projects": [{"id": "far", "server": "lab", "dir": str(here)},
                                  {"id": "near", "dir": str(here / "local")}]}
            self.assertEqual(helper.resolve_path(state, str(here / "local")), (["near"], None))
            self.assertEqual(helper.resolve_path(state, str(here))[1], "project_unknown")
        finally:
            shutil.rmtree(here, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
