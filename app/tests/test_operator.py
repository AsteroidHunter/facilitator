"""The server's operator (app/agent_operator/), with HOME a scratch
folder for the server's account and a stand-in for the board's agent door.

  questions the three questions in the folder picker's shape and with its
            refusals: home fenced, no link followed out of it, hidden folders
            left out, another account's ~name never looked up; a new folder by
            the picker's name rules; a folder's repository found without
            running git, a worktree's included
  only      a question that is not one of the three, or not in its shape, is
            refused, and nothing it carries is run
  operator  it connects out, answers the board's questions on the next poll,
            keeps trying while the board is away and connects again when it is
            back; it stops when the board says, sealed, that it forgot this
            server; a proxy in the account's settings is never used; its log
            holds no key
  seal      it sends no key: each poll proves it holds the operator key over the
            board's last challenge, and no key is in any request it sends; an
            answer with no seal, a seal made with another key, or a sealed
            answer replayed is acted on in no way, a forgetting among them
  one       start runs one operator in the background, a second start finds it,
            status says so and stop ends it

    python3 -B -m unittest tests/test_operator.py
"""

import hmac
import http.server
import importlib.util
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from scratch_board import operator_log, operator_log_files  # noqa: E402
CLONE = HERE.parent.parent
OPERATOR_DIR = CLONE / "app" / "agent_operator"
OPERATOR = OPERATOR_DIR / "agent_operator.py"
FOLDERS = OPERATOR_DIR / "folders.py"
SERVER_KEY = "s-" + "z" * 40
OPERATOR_KEY = "0123456789abcdef" * 4


def load_folders():
    spec = importlib.util.spec_from_file_location("folders_under_test", FOLDERS)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_wire():
    spec = importlib.util.spec_from_file_location("board_wire_under_test", OPERATOR_DIR / "board.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


WIRE = load_wire()


def until(check, seconds=20.0):
    ends = time.monotonic() + seconds
    while time.monotonic() < ends:
        found = check()
        if found:
            return found
        time.sleep(0.1)
    return None


class Questions(unittest.TestCase):
    """The answers, from folders.py loaded here, with HOME the scratch home."""

    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="sl-q-", dir="/tmp")).resolve()
        for name in ("alpha", "beta", "run-10", "run-9", ".secret", "beta/inner", "beta/two"):
            (self.home / name).mkdir(parents=True)
        (self.home / "afile").write_text("x")
        (self.home / "beta" / "note.txt").write_text("x")
        os.symlink("/", self.home / "outward")
        os.symlink(self.home / "alpha", self.home / "alias")
        self.saved = os.environ.get("HOME")
        os.environ["HOME"] = str(self.home)
        self.link = load_folders()

    def tearDown(self):
        os.environ["HOME"] = self.saved
        shutil.rmtree(self.home, ignore_errors=True)

    def ask(self, op, *args):
        out = self.link.answer({"id": "q1", "op": op, "args": list(args)})
        self.assertEqual(out.pop("id"), "q1")
        return out

    def test_the_home_listing_is_the_pickers_shape(self):
        out = self.ask("dirs", "", "")["answer"]
        self.assertEqual(set(out), {"path", "name", "short", "top", "parent", "trail", "dirs", "more", "cut", "unreadable"})
        self.assertFalse(out["cut"])
        self.assertEqual((out["path"], out["short"], out["parent"]), (str(self.home), "~", None))
        # a link that stays at home is listed, one out of it is not
        self.assertEqual([d["name"] for d in out["dirs"]], ["alias", "alpha", "beta", "run-9", "run-10"])
        beta = next(d for d in out["dirs"] if d["name"] == "beta")
        self.assertEqual(set(beta), {"name", "path", "modified", "items"})
        self.assertEqual(beta["items"], 3)

    def test_a_folder_below_has_its_trail(self):
        out = self.ask("dirs", "inner", str(self.home / "beta"))["answer"]
        self.assertEqual(out["short"], "~/beta/inner")
        self.assertEqual([t["name"] for t in out["trail"]], [self.home.name, "beta", "inner"])
        self.assertEqual(out["parent"], str(self.home / "beta"))

    def test_the_pickers_refusals_in_its_words(self):
        for path, said in (("/", "outside the home folder"), ("outward", "outside the home folder"),
                           ("/etc", "outside the home folder"), ("..", "outside the home folder"),
                           (".secret", "that folder is hidden"), ("nothing", "no folder there"),
                           ("afile", "that is a file, not a folder"),
                           # another account's home is never looked up
                           ("~root", "outside the home folder"), ("~nobody/x", "outside the home folder"),
                           ("a" * 5000, "that path is too long")):
            with self.subTest(path=path):
                self.assertEqual(self.ask("dirs", path, ""), {"error": said})

    def test_a_new_folder(self):
        out = self.ask("mkdir", str(self.home / "alpha"), "made")["answer"]
        self.assertEqual(out["path"], str(self.home / "alpha" / "made"))
        self.assertTrue((self.home / "alpha" / "made").is_dir())
        self.assertEqual(self.ask("mkdir", str(self.home / "alpha"), "made"),
                         {"error": "a folder by that name is already here"})
        for name, said in ((".dot", "a folder name cannot start with a dot"),
                           ("a/b", "a folder name cannot hold a slash"),
                           ("a‮b", "a folder name cannot hold an invisible character"),
                           ("", "a folder needs a name")):
            with self.subTest(name=name):
                self.assertEqual(self.ask("mkdir", str(self.home), name), {"error": said})
        self.assertEqual(self.ask("mkdir", "/tmp", "x"), {"error": "outside the home folder"})
        self.assertTrue(self.ask("mkdir", str(self.home), "a‍b")["answer"]["ok"])   # a joiner may stand

    def test_a_folders_repository_without_running_git(self):
        if shutil.which("git") is None:
            self.skipTest("no git here to make the repositories")
        repo = self.home / "alpha"
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
        (repo / "src").mkdir()
        subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                        "--allow-empty", "-m", "x"], check=True)
        subprocess.run(["git", "-C", str(repo), "worktree", "add", "-q", str(self.home / "beta" / "wt")], check=True)
        saved = os.environ.get("PATH", "")
        os.environ["PATH"] = ""   # no git to run, and none is
        try:
            self.assertEqual(self.ask("describe", str(repo))["answer"],
                             {"path": str(repo), "name": "alpha", "git": str(repo / ".git")})
            self.assertEqual(self.ask("describe", str(repo / "src"))["answer"]["git"], str(repo / ".git"))
            self.assertEqual(self.ask("describe", str(self.home / "beta" / "wt"))["answer"]["git"], str(repo / ".git"))
            self.assertIsNone(self.ask("describe", str(self.home / "run-9"))["answer"]["git"])
        finally:
            os.environ["PATH"] = saved
        self.assertEqual(self.ask("describe", "/"), {"error": "outside the home folder"})

    def test_only_the_three_questions_in_their_shape(self):
        for ask in ({"id": "q1", "op": "run", "args": ["touch /tmp/x"]}, {"id": "q1", "op": "dirs", "args": [""]},
                    {"id": "q1", "op": "dirs", "args": ["", 3]}, {"id": "q1", "op": "describe"},
                    {"id": "q1", "op": "__import__", "args": ["os"]}):
            with self.subTest(ask=ask):
                self.assertEqual(self.link.answer(ask), {"id": "q1", "error": "the server does not answer that"})
        self.assertIsNone(self.link.answer({"op": "dirs", "args": ["", ""]}))
        self.assertIsNone(self.link.answer("dirs"))


class Door(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class DoorHandler(http.server.BaseHTTPRequestHandler):
    """The board's door, as far as an operator sees it: a poll that proves it
    holds OPERATOR_KEY over a challenge handed out here takes the next question
    off the queue and leaves its answers here, and every answer is sealed with
    the key over the poll's nonce, as the board seals it. mode stands in for
    someone else at the board's address, who takes any poll as proven:
    "unsealed" answers with no seal, "wrong" seals with another key, and
    "replay" sends again, seal and all, the last sealed answer that carried a
    question. refuse says the server was forgotten. Every request is kept,
    head and body, in requests."""
    asks = []
    answers = []
    polls = 0
    versions = []
    refuse = False
    mode = "board"
    requests = []
    issued = set()
    kept = None

    def log_message(self, *args):
        pass

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        raw = self.rfile.read(length)
        DoorHandler.requests.append(str(self.headers) + raw.decode("latin-1"))
        if DoorHandler.mode == "replay" and DoorHandler.kept is not None:
            self.answer(*DoorHandler.kept)
            return
        body = json.loads(raw or b"{}")
        nonce = self.headers.get("x-facilitator-nonce") or ""
        challenge, _, proof = (self.headers.get("x-facilitator-operator") or "").partition(" ")
        proven = DoorHandler.mode != "board" or (
            self.path.split("?", 1)[0] == "/remote/link" and self.headers.get("x-facilitator-server") == "lab"
            and challenge in DoorHandler.issued and not self.headers.get("authorization")
            and hmac.compare_digest(WIRE.door_proof(OPERATOR_KEY, challenge, nonce, "POST", self.path, raw), proof))
        DoorHandler.issued.discard(challenge)
        fresh = "%d.%s.%s" % (int(time.time()), secrets.token_hex(16), secrets.token_hex(16))
        DoorHandler.issued.add(fresh)
        asks = []
        if DoorHandler.refuse:
            status, payload = 401, {"error": "this server was forgotten: pair it again", "forgotten": True}
        elif not proven:
            status, payload = 401, {"error": "this server's operator did not prove itself", "challenge": fresh}
        else:
            DoorHandler.polls += 1
            DoorHandler.versions.append(body.get("version"))
            DoorHandler.answers += body.get("answers") or []
            asks = DoorHandler.asks[:1]
            del DoorHandler.asks[:1]
            if not asks:
                time.sleep(0.2)
            status, payload = 200, {"asks": asks, "challenge": fresh}
        out = json.dumps(payload).encode()
        key = "f" * 64 if DoorHandler.mode == "wrong" else OPERATOR_KEY
        seal = None if DoorHandler.mode == "unsealed" else WIRE.answer_seal(key, nonce, "POST", self.path, status, out)
        if asks and DoorHandler.mode == "board":
            DoorHandler.kept = (status, out, seal)
        self.answer(status, out, seal)

    def answer(self, status, out, seal):
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(out)))
        if seal is not None:
            self.send_header("x-facilitator-seal", seal)
        self.end_headers()
        self.wfile.write(out)


class Running(unittest.TestCase):
    """agent_operator.py run as its own process, as the setup program starts it."""

    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="sl-run-", dir="/tmp")).resolve()
        (self.home / "work").mkdir()
        self.top = self.home / ".facilitator"
        folder = self.top / "operator"
        folder.mkdir(parents=True)
        for name in ("agent_operator.py", "board.py", "folders.py"):
            shutil.copy(OPERATOR_DIR / name, folder / name)
        self.script = folder / "agent_operator.py"
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        (folder / "remote.json").write_text(json.dumps({
            "server": "lab", "name": "lab", "home": str(self.top), "board": f"http://127.0.0.1:{self.port}"}))
        (self.top / "server.key").write_text(SERVER_KEY + "\n")
        (self.top / "operator.key").write_text(OPERATOR_KEY + "\n")
        DoorHandler.asks, DoorHandler.answers, DoorHandler.polls, DoorHandler.refuse = [], [], 0, False
        DoorHandler.versions, DoorHandler.mode, DoorHandler.requests, DoorHandler.kept = [], "board", [], None
        DoorHandler.issued = set()
        self.door = None
        self.env = {**os.environ, "HOME": str(self.home), "http_proxy": "http://127.0.0.1:9",
                    "HTTP_PROXY": "http://127.0.0.1:9", "PYTHONDONTWRITEBYTECODE": "1"}

    def tearDown(self):
        subprocess.run([sys.executable, "-B", str(self.script), "stop"], env=self.env, capture_output=True, timeout=30)
        if self.door is not None:
            self.door.shutdown()
            self.door.server_close()
        shutil.rmtree(self.home, ignore_errors=True)

    def open_door(self):
        self.door = Door(("127.0.0.1", self.port), DoorHandler)
        threading.Thread(target=self.door.serve_forever, daemon=True).start()

    def close_door(self):
        self.door.shutdown()
        self.door.server_close()
        self.door = None

    def operator(self, *words):
        return subprocess.run([sys.executable, "-B", str(self.script), *words], env=self.env,
                              capture_output=True, text=True, timeout=30)

    def state(self):
        try:
            return json.loads((self.top / "operator.state").read_text())
        except (OSError, ValueError):
            return {}

    def test_it_answers_through_a_drop_and_stops_when_refused(self):
        self.open_door()
        self.assertEqual(self.operator("start").returncode, 0)
        self.assertTrue(until(lambda: self.state().get("connected")), "the operator did not connect")
        DoorHandler.asks.append({"id": "a1", "op": "dirs", "args": ["", ""]})
        self.assertTrue(until(lambda: DoorHandler.answers), "the answer did not come back")
        got = DoorHandler.answers[0]
        self.assertEqual(got["id"], "a1")
        self.assertEqual(got["answer"]["path"], str(self.home))
        self.assertEqual([d["name"] for d in got["answer"]["dirs"]], ["work"])
        # the board goes away, and comes back
        self.close_door()
        self.assertTrue(until(lambda: self.state().get("connected") is False, 30), "the operator did not notice")
        self.assertIn("Not connected to your board right now", self.operator("status").stdout)
        time.sleep(3)
        self.open_door()
        self.assertTrue(until(lambda: self.state().get("connected"), 30), "the operator did not connect again")
        self.assertIn("Connected to your board", self.operator("status").stdout)
        # the board forgets this server
        DoorHandler.refuse = True
        self.assertTrue(until(lambda: self.state().get("refused"), 30), "the operator did not stop when refused")
        self.assertTrue(until(lambda: "not running" in self.operator("status").stdout, 10))
        log = operator_log(self.top)
        self.assertIn("connected to the board", log)
        self.assertIn("pair this server again", log)
        for secret in (SERVER_KEY, OPERATOR_KEY, str(self.port)):
            self.assertNotIn(secret, log)
        # no key went out with any call
        self.assertTrue(DoorHandler.requests)
        for request in DoorHandler.requests:
            self.assertNotIn(SERVER_KEY, request)
            self.assertNotIn(OPERATOR_KEY, request)
            self.assertNotIn("authorization", request.lower())

    def test_an_answer_it_cannot_check_is_not_acted_on(self):
        for mode in ("unsealed", "wrong"):
            with self.subTest(mode=mode):
                DoorHandler.mode, DoorHandler.refuse, DoorHandler.answers = mode, False, []
                DoorHandler.asks = [{"id": "a1", "op": "mkdir", "args": ["", "made-by-" + mode]}]
                self.open_door()
                self.assertEqual(self.operator("start").returncode, 0)
                self.assertTrue(until(lambda: len(DoorHandler.requests) >= 2, 20), "the operator did not call")
                time.sleep(2)
                self.assertFalse((self.home / ("made-by-" + mode)).exists(), "a question nobody sealed was answered")
                self.assertEqual(DoorHandler.answers, [])
                self.assertFalse(self.state().get("connected"))
                # a forgetting nobody sealed ends nothing
                DoorHandler.refuse = True
                n = len(DoorHandler.requests)
                self.assertTrue(until(lambda: len(DoorHandler.requests) > n + 1, 40), "the operator stopped calling")
                self.assertFalse(self.state().get("refused"))
                self.assertIn("Not connected to your board right now", self.operator("status").stdout)
                self.assertIn("could not be checked as your board's", operator_log(self.top))
                self.operator("stop")
                self.close_door()
                DoorHandler.requests, DoorHandler.asks = [], []

    def test_a_sealed_answer_sent_again_is_not_acted_on(self):
        DoorHandler.asks = [{"id": "a1", "op": "mkdir", "args": ["", "made-once"]}]
        self.open_door()
        self.assertEqual(self.operator("start").returncode, 0)
        self.assertTrue(until(lambda: DoorHandler.answers, 20), "the answer did not come back")
        self.assertEqual([a["id"] for a in DoorHandler.answers], ["a1"])
        self.assertTrue((self.home / "made-once").is_dir())
        (self.home / "made-once").rmdir()
        # someone at the board's address sends that sealed answer again, to every call
        DoorHandler.mode = "replay"
        n = len(DoorHandler.requests)
        self.assertTrue(until(lambda: len(DoorHandler.requests) > n + 2, 40), "the operator stopped calling")
        self.assertFalse((self.home / "made-once").exists(), "a replayed question was answered again")
        self.assertFalse(self.state().get("connected"))
        # and the board itself, back, is answered as before
        DoorHandler.mode, DoorHandler.answers = "board", []
        DoorHandler.asks = [{"id": "a2", "op": "dirs", "args": ["", ""]}]
        self.assertTrue(until(lambda: DoorHandler.answers, 40), "the operator did not come back to the board")
        self.assertEqual([a["id"] for a in DoorHandler.answers], ["a2"])

    def test_one_operator_per_account(self):
        self.open_door()
        first = self.operator("start")
        self.assertIn("Started.", first.stdout)
        self.assertIn("Already running", self.operator("start").stdout)
        self.assertTrue(until(lambda: self.state().get("connected")), "no connection")
        held = self.operator("status").stdout
        self.assertIn("Connected to your board", held)
        pid = int((self.top / "operator.lock").read_text())
        self.assertIn("Stopped.", self.operator("stop").stdout)
        self.assertTrue(until(lambda: subprocess.run(["kill", "-0", str(pid)], capture_output=True).returncode != 0, 5))
        self.assertIn("not running", self.operator("status").stdout)
        # what the operator writes; the key is the setup program's (test_remote_board)
        for name in ("operator.lock", "operator.state", *(p.name for p in operator_log_files(self.top))):
            self.assertEqual(os.stat(self.top / name).st_mode & 0o077, 0, name)
        self.assertTrue(operator_log_files(self.top), "the operator wrote no file of its log")

    def test_each_poll_carries_the_operator_version(self):
        self.open_door()
        self.assertEqual(self.operator("start").returncode, 0)
        self.assertTrue(until(lambda: DoorHandler.versions), "no poll arrived")
        self.assertEqual(set(DoorHandler.versions), {"103"})

    def test_without_a_record_it_says_so(self):
        (self.top / "operator" / "remote.json").unlink()
        r = self.operator("start")
        self.assertEqual(r.returncode, 1)
        self.assertIn("not paired yet", r.stdout)


if __name__ == "__main__":
    unittest.main()
