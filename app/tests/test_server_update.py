"""Bringing a server that is paired already up to date from the board, with no new
pairing (app/agent_operator/update.py, the board's side in operator_link.py).

The updater's own work, against the board's real gate (RemoteGate, Remote) in
this process with the network stood in for, and a scratch home for the server's
~/.facilitator that holds an install as pairing puts it:

  quiet     every file as the board has it: "Up to date", nothing touched
  skill     only the skill, the runbook or the docs differ: swapped at once,
            the running operator left alone
  waits     the operator differs: it waits while agents.json in the OPERATOR's
            folder says an agent is in a turn, runs a worker or holds a turn
            open for the person's OK, or while the running operator's own
            fresh word (quiet.json) says a background command or a request
            runs, says what it waits on once, and then stops the operator,
            swaps and starts the new one; a record in the wrong folder, and a
            stale word or another operator's, are not read
  keeps     both keys, lanes/, handoffs/, attachments/, agents.json, green.json (a server's count
            of the time its agents worked on each card), Node and the agent copy
            of the pin the new files name stay; a copy of an old pin goes
  refuses   a board that does not answer, an answer with no seal or another
            key's, a forgotten server, a board with no update, files that do
            not match their SHA-256 or the line's, a file that does not
            compile or does not import, a python3 older than the files need
            (naming both versions), a download that fails while the old copy
            worked: each in plain words, nothing changed
  puts back a new operator that does not start leaves the old one in place and
            running
  one       a second update while one runs says so and does nothing
  gone      the terminal ending in the middle does not end the update
  rules     the mid-turn rule is the operator's own (lanes.mid_turn), the
            server's check reads its own folder (agent_operator.in_a_turn), a
            server's operator writes the word (publish_quiet) and the update
            reads it by the Mac's rule (agent_operator.not_quiet), the proof
            and the seal are the operator's own (board.py), and every
            file the operator and the skill hold parses as python 3.7

The line, the door and the whole run against a real board are in
test_remote_gate.py, test_remote_cli.py and test_remote_board.py.

    python3 -B -m unittest tests/test_server_update.py -v
"""

import ast
import asyncio
import contextlib
import hashlib
import io
import json
import os
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
CLONE = APP.parent
OPERATOR = APP / "agent_operator"
sys.path.insert(0, str(APP))
sys.path.insert(0, str(OPERATOR))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import board as wire  # noqa: E402
import fetch  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import pair  # noqa: E402
import update  # noqa: E402

REAL_POST = update.post   # the program's own call, before a test puts the in-process board in its place

os.environ["FACILITATOR_TEST_NO_DOWNLOADS"] = "1"
NEW = operator_link.bundle(CLONE)
RUNNING = 4242


def digest_of(files):
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


def answer_of(files, agents_said=None, python=(3, 7)):
    return {"files": files, "files_sha256": digest_of(files), "agents": agents_said, "python": list(python)}


class StubBoard:
    def __init__(self, remote):
        self.remote = remote

    def log(self, *args, **fields):
        pass


async def _nothing(scope, receive, send):
    await send({"type": "http.response.start", "status": 404, "headers": []})
    await send({"type": "http.response.body", "body": b"{}"})


def gate_post(gate):
    """update.post, with the call going through the board's gate in this process instead of the network."""
    def post(board, server, secret, challenge, body, seconds):
        data = json.dumps(body).encode()
        nonce = secrets.token_hex(16)
        headers = [(b"host", b"100.101.102.103:8870"), (b"x-facilitator-server", server.encode()),
                   (b"x-facilitator-nonce", nonce.encode())]
        if challenge:
            proof = update.door_proof(secret, challenge, nonce, "POST", "/remote/update", data)
            headers.append((b"x-facilitator-operator", (challenge + " " + proof).encode()))
        scope = {"type": "http", "method": "POST", "path": "/remote/update", "query_string": b"",
                 "headers": headers, "server": operator_link.SERVER_MARK}
        sent, given = [], [False]

        async def receive():
            if not given[0]:
                given[0] = True
                return {"type": "http.request", "body": data, "more_body": False}
            await asyncio.sleep(3600)

        async def send(message):
            sent.append(message)

        asyncio.run(gate(scope, receive, send))
        status = sent[0]["status"]
        head = {k.decode().lower(): v.decode() for k, v in sent[0].get("headers") or []}
        raw = b"".join(m.get("body", b"") for m in sent[1:])
        ok = update.sealed(secret, nonce, "POST", "/remote/update", status, raw, head.get("x-facilitator-seal"))
        return status, (json.loads(raw) if ok else None), ok
    return post


def tree(top):
    """Everything under a folder, by path, with what each file holds: to see that nothing changed."""
    found = {}
    for path in sorted(Path(top).rglob("*")):
        if path.is_symlink():
            found[str(path.relative_to(top))] = "link " + os.readlink(str(path))
        elif path.is_file():
            found[str(path.relative_to(top))] = hashlib.sha256(path.read_bytes()).hexdigest()
        else:
            found[str(path.relative_to(top))] = "dir"
    return found


class Server(unittest.TestCase):
    """A server's ~/.facilitator as pairing leaves it, and the board that paired it."""

    OLD_VERSION = "57"

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="su-")).resolve()
        self.top = self.root / "home" / ".facilitator"
        self.top.mkdir(parents=True, mode=0o700)
        self.data = self.root / "data"
        self.data.mkdir()
        self.secret = secrets.token_hex(32)
        operator_link.Store(self.data).save_servers([
            {"id": "lab", "name": "lab", "home": str(self.top.parent), "top": str(self.top.parent),
             "key": operator_link.digest("server-key"), "operator_key": self.secret}])
        self.remote = operator_link.Remote(self.data, CLONE)
        self.remote.reload()
        self.board = StubBoard(self.remote)
        self.gate = operator_link.RemoteGate(_nothing, self.board)
        self.agents_said = {"claude": True, "codex": False}
        self.install({})
        (self.top / "operator.key").write_text(self.secret + "\n")
        (self.top / "server.key").write_text("the-servers-own-key-0123456789\n")
        # what runs: one operator at a time, ended by its stop and started by its start
        self.events, self.running, self.start_gives = [], False, "connected"
        self.sleeps = []
        self.patches = [
            mock.patch.object(update, "post", gate_post(self.gate)),
            mock.patch.object(update, "holder", lambda top: RUNNING if self.running else None),
            mock.patch.object(update.Update, "stop_operator", self.fake_stop),
            mock.patch.object(update.Update, "start_operator", self.fake_start),
            mock.patch.object(update.time, "sleep", self.fake_sleep),
        ]
        for patch in self.patches:
            patch.start()
        self.hangup = signal.getsignal(signal.SIGHUP)
        self.terminate = signal.getsignal(signal.SIGTERM)

    def tearDown(self):
        for patch in self.patches:
            patch.stop()
        signal.signal(signal.SIGHUP, self.hangup)
        signal.signal(signal.SIGTERM, self.terminate)
        self.remote.stop()
        shutil.rmtree(self.root, ignore_errors=True)

    # -- stand-ins
    def fake_stop(self, *this):
        self.events.append("stop")
        self.running = False
        return True

    def fake_start(self, *this):
        self.events.append("start")
        self.running = self.start_gives != "down"
        return self.start_gives

    def fake_sleep(self, seconds):
        self.sleeps.append(seconds)
        if self.on_sleep is not None:
            self.on_sleep(len(self.sleeps))

    on_sleep = None

    def install(self, changes):
        """The server holds what pairing put there, from the board's bundle with changes ({rel: text, or None to
        leave out}) made to it."""
        files = {rel: list(entry) for rel, entry in NEW.items()}
        for rel, text in changes.items():
            if text is None:
                files.pop(rel, None)
            else:
                files[rel] = [text, files[rel][1] if rel in files else 0o600]
        shutil.rmtree(str(self.top / "skill"), ignore_errors=True)
        shutil.rmtree(str(self.top / "operator"), ignore_errors=True)
        said = {"files": files, "server": "lab", "name": "lab", "agents": self.agents_said}
        pair.put_skill(self.top, said, "http://100.101.102.103:8870")

    def old_version(self):
        """The operator's file with another VERSION, for an install one version behind."""
        text = NEW["app/agent_operator/agent_operator.py"][0]
        return text.replace('VERSION = "%s"' % agent_operator.VERSION, 'VERSION = "%s"' % self.OLD_VERSION, 1)

    def give_copies(self):
        """The Node and the agent copy the new files pin, downloaded into the old operator folder, so that no
        download is needed."""
        old = self.top / "operator"
        version, sums = fetch.node_pin()
        system, chip = fetch.this_machine()
        folder = fetch.node_folder(old, version)
        (folder / "bin").mkdir(parents=True)
        (folder / "bin" / "node").write_text("#!/bin/sh\n")
        (folder / fetch.NODE_STAMP).write_text(sums["%s-%s" % (system, chip)] + "\n")
        entry = agents.KNOWN["claude"]
        wanted = agents.lock_sha256(OPERATOR / entry["package"])
        pin = agents.pin_folder("claude", old, wanted)
        (pin / entry["program"]).parent.mkdir(parents=True)
        (pin / entry["program"]).write_text("//\n")
        (pin / agents.STAMP).write_text(wanted + "\n")
        old_pin = agents.pin_folder("claude", old, "0" * 64)
        old_pin.mkdir(parents=True)
        (old_pin / "marker").write_text("an older pin\n")
        return pin

    def lay_state(self):
        """What a running operator holds besides its code: a lane's key, a handoff doc, the agents' record."""
        old = self.top / "operator"
        (old / "lanes").mkdir()
        (old / "lanes" / "app.key").write_text("a-lanes-key-0123456789abcdef\n")
        (old / "handoffs" / "app").mkdir(parents=True)
        (old / "handoffs" / "app" / "doc.md").write_text("a handoff\n")
        (old / "attachments" / "app").mkdir(parents=True)
        (old / "attachments" / "app" / "shot.png").write_bytes(b"\x89PNG a picture")
        (old / "green.json").write_text(json.dumps({"version": 1, "lanes": {"app": {"m1": 130.0}}}) + "\n")
        self.record([])

    def record(self, entries, folder=None):
        (Path(folder) if folder else self.top / "operator").joinpath("agents.json").write_text(
            json.dumps({"version": 1, "agents": entries}) + "\n")

    def run_update(self, board=None, expect=None):
        """update.main as the person runs it: (exit status, the lines it said)."""
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = update.main(["update"] + ([board] if board else []), top=self.top)
        lines = out.getvalue().splitlines()
        if expect is not None:
            self.assertEqual(code, expect, "\n".join(lines))
        return code, lines

    def board_has(self, files=None, **kw):
        """The board hands out these files (the real bundle by default), as its update answer."""
        got = answer_of(files if files is not None else NEW, kw.pop("agents_said", self.agents_said), **kw)
        return mock.patch.object(self.remote, "update_answer", lambda: got)


class Imports(Server):
    def test_the_update_program_imports_the_operator_a_server_holds_in_a_python_of_its_own(self):
        done = subprocess.run([sys.executable, "-B", "-I", str(self.top / "operator" / "update.py"), "--check-imports"],
                              capture_output=True, text=True, timeout=120)
        self.assertEqual((done.returncode, done.stdout), (0, ""), done.stderr)
        self.assertFalse(list((self.top / "operator").rglob("__pycache__")), "it left bytecode in the operator's folder")


class Quiet(Server):
    def test_every_file_as_the_board_has_it_is_up_to_date_and_nothing_is_touched(self):
        before = tree(self.top)
        code, lines = self.run_update(expect=0)
        self.assertEqual(lines[0], "Checking your board for updates")
        self.assertEqual(lines[1], "✓ Up to date (operator %s)." % agent_operator.VERSION)
        self.assertEqual(self.events, [])
        after = tree(self.top)
        # only the update's own lock and log are new
        self.assertEqual({k: v for k, v in after.items() if k not in ("update.lock", "update.log")}, before)
        self.assertFalse((self.top / "operator.new").exists() or (self.top / "skill.new").exists())

    def test_a_stopped_operator_is_said_not_started_when_all_is_up_to_date(self):
        code, lines = self.run_update(expect=0)
        self.assertIn("The operator is not running here. Start it with: python3 ", lines[-1])
        self.assertEqual(self.events, [])

    def test_the_terminal_hangup_is_ignored_while_it_runs_and_the_lock_is_let_go(self):
        self.run_update(expect=0)
        self.assertEqual(signal.getsignal(signal.SIGHUP), signal.SIG_IGN)
        fd, pid = update.take_lock(self.top)
        self.assertIsNotNone(fd, "the update left its lock held")
        os.close(fd)


class SkillOnly(Server):
    def test_a_newer_runbook_and_docs_are_swapped_at_once_and_the_operator_is_left_alone(self):
        self.install({"app/RUNBOOK.md": "an older runbook\n", "docs/servers.md": None})
        self.running = True
        self.record([{"lane": "app", "state": "running", "working": ["c1"]}])
        code, lines = self.run_update(expect=0)
        self.assertEqual(self.events, [], "the operator was stopped or started for a change of the skill alone")
        self.assertEqual(self.sleeps, [], "it waited for a turn that the skill's swap does not touch")
        self.assertEqual((self.top / "skill" / "app" / "RUNBOOK.md").read_text(), NEW["app/RUNBOOK.md"][0])
        self.assertTrue((self.top / "skill" / "docs" / "servers.md").is_file())
        self.assertEqual(lines[-1], "✓ Updated 2 files: the skill, the runbook and the docs. The operator needed no change.")
        self.assertFalse((self.top / "skill.new").exists() or (self.top / "skill.old").exists())
        self.assertEqual(json.loads((self.top / "skill" / "remote.json").read_text())["server"], "lab")
        # the links the agents find the skill by still point at it
        self.assertEqual(oct((self.top / "skill" / ".agents/skills/facilitator/scripts/onboard.py").stat().st_mode & 0o777),
                         oct(0o700))


class OperatorChange(Server):
    def setUp(self):
        super().setUp()
        # the import check and the download step run in python3s of their own, for real, in the tests that name them
        for name in ("smoke", "downloads"):
            patch = mock.patch.object(update.Update, name, lambda this: None)
            patch.start()
            self.addCleanup(patch.stop)
        self.install({"app/agent_operator/agent_operator.py": self.old_version()})
        self.give_copies()
        self.lay_state()
        self.running = True

    def test_it_waits_for_a_turn_in_the_operators_folder_and_names_the_project_once(self):
        busy = [{"lane": "app", "state": "running", "working": ["c1"]}]
        self.record(busy)

        def later(n):
            self.assertNotIn("stop", self.events, "the operator was stopped in the middle of a turn")
            if n == 3:
                self.record([{"lane": "app", "state": "running", "working": []}])
        self.on_sleep = later
        code, lines = self.run_update(expect=0)
        self.assertEqual(lines.count("Waiting for the agent of app to finish its turn"), 1)
        self.assertEqual(len(self.sleeps), 3)
        self.assertEqual(self.events, ["stop", "start"])
        self.assertTrue(any(line.startswith("You can log out") for line in lines))
        self.assertEqual(lines[-1], "✓ Updated from operator %s to %s (1 file changed)." % (self.OLD_VERSION, agent_operator.VERSION))
        self.assertIn("✓ The operator is back and connected to your board.", lines)
        self.assertEqual(agent_operator.VERSION, update.version_of(self.top / "operator"))

    def test_a_worker_a_cut_off_worker_and_a_handoff_turn_each_hold_it(self):
        for held in ({"workers": [{"card": "c1", "name": "w"}]}, {"cut_off_workers": [{"card": "c1", "name": "w"}]},
                     {"handoff": {"stage": "writing"}}, {"handoff": {"stage": "winding"}}, {"working": ["c1"]}):
            with self.subTest(held=sorted(held)):
                self.events, self.sleeps, self.running = [], [], True
                self.install({"app/agent_operator/agent_operator.py": self.old_version()})
                self.give_copies()
                self.record([{"lane": "docs", "state": "running", **held}])
                self.on_sleep = lambda n: self.record([])
                self.run_update(expect=0)
                self.assertGreaterEqual(len(self.sleeps), 1, "it did not wait")

    def test_two_projects_are_named_together_and_a_stopped_agent_is_no_reason_to_wait(self):
        self.record([{"lane": "b", "state": "running", "working": ["c"]}, {"lane": "a", "state": "running", "working": ["d"]},
                     {"lane": "idle", "state": "running", "working": []}, {"lane": "off", "state": "stopped", "working": ["e"]}])
        self.on_sleep = lambda n: self.record([])
        code, lines = self.run_update(expect=0)
        self.assertIn("Waiting for the agents of a and b to finish their turns", lines)
        self.assertNotIn("idle", " ".join(lines))

    def word(self, quiet, pid=RUNNING, age=0):
        """The running operator's word in ~/.facilitator, as agent_operator.write_quiet makes it."""
        (self.top / "quiet.json").write_text(json.dumps({"t": time.time() - age, "quiet": quiet, "pid": pid}) + "\n")

    def test_a_background_command_the_operators_word_names_holds_it(self):
        # no turn in the record, but the running operator says something of its agents runs
        self.record([{"lane": "app", "state": "running", "working": []}])
        self.word(False)

        def later(n):
            self.assertNotIn("stop", self.events, "the operator was stopped while a background command ran")
            if n == 2:
                self.word(True)
        self.on_sleep = later
        code, lines = self.run_update(expect=0)
        self.assertEqual(lines.count("Waiting for a background command or a request for your OK on this server to finish"), 1)
        self.assertEqual(len(self.sleeps), 2)
        self.assertEqual(self.events, ["stop", "start"])

    def test_a_stale_word_or_another_operators_is_no_reason_to_wait(self):
        for pid, age in ((RUNNING, update.QUIET_FRESH + 5), (RUNNING + 1, 0)):
            with self.subTest(pid=pid, age=age):
                self.events, self.sleeps, self.running = [], [], True
                self.install({"app/agent_operator/agent_operator.py": self.old_version()})
                self.give_copies()
                self.record([])
                self.word(False, pid=pid, age=age)
                self.run_update(expect=0)
                self.assertEqual(self.sleeps, [])
                self.assertEqual(self.events, ["stop", "start"])

    def test_a_record_in_the_wrong_folder_is_not_what_it_reads(self):
        # the record of the Mac's place (the record's home), where a server keeps none
        self.record([{"lane": "app", "state": "running", "working": ["c1"]}], folder=self.top)
        self.record([])
        code, lines = self.run_update(expect=0)
        self.assertEqual(self.sleeps, [])
        self.assertEqual(self.events, ["stop", "start"])

    def test_the_keys_lanes_handoffs_attachments_record_node_and_the_current_pin_stay_and_an_old_pin_goes(self):
        self.record([{"lane": "app", "state": "stopped"}])
        before = {k: v for k, v in tree(self.top).items() if k.startswith("operator/")}
        keys = {name: (self.top / name).read_bytes() for name in ("operator.key", "server.key")}
        self.run_update(expect=0)
        op = self.top / "operator"
        for name in ("operator.key", "server.key"):
            self.assertEqual((self.top / name).read_bytes(), keys[name])
        self.assertEqual((op / "lanes" / "app.key").read_text(), "a-lanes-key-0123456789abcdef\n")
        self.assertEqual((op / "handoffs" / "app" / "doc.md").read_text(), "a handoff\n")
        self.assertEqual((op / "attachments" / "app" / "shot.png").read_bytes(), b"\x89PNG a picture")
        self.assertEqual(json.loads((op / "agents.json").read_text())["agents"][0]["lane"], "app")
        self.assertEqual(json.loads((op / "green.json").read_text()), {"version": 1, "lanes": {"app": {"m1": 130.0}}})
        version, _ = fetch.node_pin()
        self.assertTrue((op / "node" / ("v" + version) / "bin" / "node").is_file())
        wanted = agents.lock_sha256(OPERATOR / agents.KNOWN["claude"]["package"])
        self.assertTrue((op / "agents" / "claude" / wanted[:16] / agents.STAMP).is_file())
        self.assertFalse((op / "agents" / "claude" / ("0" * 16)).exists(), "an old pin's copy was kept")
        self.assertEqual(json.loads((op / "agents" / "chosen.json").read_text()), self.agents_said)
        self.assertEqual(json.loads((op / "remote.json").read_text())["board"], "http://100.101.102.103:8870")
        self.assertTrue(all(not k.startswith("operator.old") for k in tree(self.top)))
        self.assertEqual(oct((op / "agent_operator.py").stat().st_mode & 0o777), oct(0o700))
        self.assertEqual(oct(op.stat().st_mode & 0o777), oct(0o700))
        self.assertGreater(len(before), 5)

    def test_a_stopped_operator_is_switched_at_once_and_started(self):
        self.running = False
        self.record([{"lane": "app", "state": "running", "working": ["c1"]}])    # a record the stopped operator left
        code, lines = self.run_update(expect=0)
        self.assertEqual(self.sleeps, [])
        self.assertEqual(self.events, ["start"])
        self.assertTrue(self.running)

    def test_a_new_operator_that_has_not_reached_the_board_is_a_warning_not_a_failure(self):
        self.record([])
        self.start_gives = "running"
        code, lines = self.run_update(expect=0)
        self.assertTrue(any(line.startswith("⚠ The new operator runs but has not reached your board yet") for line in lines))
        self.assertTrue(lines[-1].startswith("✓ Updated from operator"))

    def test_a_new_operator_that_does_not_start_puts_the_old_one_back(self):
        self.record([])
        self.start_gives = "down"
        before = tree(self.top)
        code, lines = self.run_update(expect=1)
        self.assertEqual(self.events, ["stop", "start", "stop", "start"], "the old operator was not brought back")
        self.assertIn("did not start", " ".join(lines))
        self.assertIn("so your old copy is back and running", " ".join(lines))
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, before)

    def test_a_turn_that_begins_between_the_look_and_the_stop_is_waited_for_again(self):
        self.record([])
        real = update.Update.at_work
        calls = []

        def at_work(this):
            calls.append(1)
            if len(calls) == 2:
                return ["app"]      # the look inside the switch finds a turn that began
            return real(this)
        with mock.patch.object(update.Update, "at_work", at_work):
            code, lines = self.run_update(expect=0)
        self.assertEqual(self.events, ["stop", "start"])
        self.assertGreaterEqual(len(calls), 3)

    def test_files_changed_while_it_waited_stop_it_with_nothing_switched(self):
        self.record([{"lane": "app", "state": "running", "working": ["c1"]}])

        def later(n):
            (self.top / "operator" / "board.py").write_text("# another update was here\n")
            self.record([])     # the turn ends, and the files are not as they were when it began
        self.on_sleep = later
        before_events = list(self.events)
        code, lines = self.run_update(expect=1)
        self.assertEqual(self.events, before_events)
        self.assertIn("The files here changed while this waited", " ".join(lines))
        self.assertFalse((self.top / "operator.new").exists())

    def test_ending_it_while_it_waits_changes_nothing(self):
        self.record([{"lane": "app", "state": "running", "working": ["c1"]}])

        def later(n):
            raise KeyboardInterrupt
        self.on_sleep = later
        before = tree(self.top)
        code, lines = self.run_update(expect=1)
        self.assertEqual(lines[-1], "Stopped. Nothing was changed here.")
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, before)
        self.assertEqual(self.events, [])


class Refuses(Server):
    """Each of these changes nothing on the server."""

    def setUp(self):
        super().setUp()
        self.install({"app/agent_operator/agent_operator.py": self.old_version(), "app/RUNBOOK.md": "old\n"})
        self.running = True
        self.record([])
        self.before = tree(self.top)

    def refused(self, *words, answer=None, key=None, expect_lines=None):
        if key is not None:
            (self.top / "operator.key").write_text(key + "\n")
            self.before = tree(self.top)
        if answer is not None:
            patch = mock.patch.object(self.remote, "update_answer", lambda: answer)
        else:
            patch = contextlib.nullcontext()
        with patch:
            code, lines = self.run_update(expect=1)
        said = " ".join(lines)
        for word in words:
            self.assertIn(word, said)
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, self.before,
                         "something on the server changed")
        self.assertEqual(self.events, [])
        self.assertFalse((self.top / "operator.new").exists() or (self.top / "skill.new").exists())
        return lines

    def test_a_board_that_does_not_answer(self):
        def unreachable(*args):
            raise update.Unreachable("Connection refused")
        with mock.patch.object(update, "post", unreachable):
            code, lines = self.run_update(expect=1)
        said = " ".join(lines)
        self.assertIn("The board did not answer. Check that the Mac is awake, the board is running and", said)
        self.assertIn("Tailscale is on", said)
        self.assertIn("Nothing was changed here.", said)
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, self.before)

    def test_an_answer_cut_off_on_its_way_says_the_board_did_not_answer(self):
        # a board whose refusal is cut after its head: a 401's head, then a reset
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(4)
        stop_it = threading.Event()

        def cutting():
            while not stop_it.is_set():
                try:
                    conn, _ = listener.accept()
                except OSError:
                    return
                try:
                    conn.settimeout(5)
                    conn.recv(65536)
                    conn.sendall(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 100\r\n\r\n")
                    conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                except OSError:
                    pass
                finally:
                    conn.close()
        threading.Thread(target=cutting, daemon=True).start()
        try:
            with mock.patch.object(update, "post", REAL_POST):
                code, lines = self.run_update("http://127.0.0.1:%d" % listener.getsockname()[1], expect=1)
        finally:
            stop_it.set()
            listener.close()
        said = " ".join(lines)
        self.assertIn("The board did not answer. Check that the Mac is awake, the board is running and", said)
        self.assertIn("Nothing was changed here.", said)
        self.assertNotIn("Traceback", said)
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, self.before)

    def test_an_answer_that_is_not_sealed_with_this_servers_key_did_not_come_from_the_board(self):
        # the key this server holds is not the one the board holds: nothing the board says can be checked
        self.refused("did not come from your board", "pair it again", key=secrets.token_hex(32))

    def test_someone_else_answering_with_no_seal_is_not_the_board(self):
        def anyone(board, server, secret, challenge, body, seconds):
            return 200, None, False
        with mock.patch.object(update, "post", anyone):
            code, lines = self.run_update(expect=1)
        self.assertIn("did not come from your board", " ".join(lines))
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, self.before)

    def test_a_server_the_board_forgot_is_told_to_pair_again(self):
        self.remote.forget_server("lab")
        self.refused("forgot this server", "facilitator remote pair --name lab")

    def test_a_board_with_no_update_is_too_old(self):
        def old_board(board, server, secret, challenge, body, seconds):
            return 401, {"error": "this key is not known: join again"}, True
        with mock.patch.object(update, "post", old_board):
            code, lines = self.run_update(expect=1)
        self.assertIn("Your board is too old to update a server", " ".join(lines))
        self.assertEqual({k: v for k, v in tree(self.top).items() if k not in ("update.lock", "update.log")}, self.before)

    def test_files_that_do_not_match_their_sha256(self):
        answer = answer_of(NEW, self.agents_said)
        answer["files"] = dict(NEW, **{"app/RUNBOOK.md": ["a different runbook\n", 0o600]})
        self.refused("did not match their SHA-256", answer=answer)

    def test_files_that_are_not_the_ones_the_line_was_made_for(self):
        with mock.patch.object(update, "FILES_SHA256", "0" * 64):
            self.refused("not the ones the line on your Mac was made for", "facilitator remote update --name lab")

    def test_a_file_that_does_not_compile_names_the_file_and_this_python(self):
        files = dict(NEW)
        files["app/agent_operator/lanes.py"] = ["def broken(:\n", 0o700]
        lines = self.refused("app/agent_operator/lanes.py does not compile on python3 %d.%d" % sys.version_info[:2],
                             "Nothing was changed here.", answer=answer_of(files, self.agents_said))
        self.assertIn("(line 1)", " ".join(lines))

    def test_a_python_older_than_the_files_need_names_both_versions(self):
        self.refused("This server has python3 %d.%d.%d" % tuple(sys.version_info[:3]),
                     "this update needs python3 3.99 or newer", answer=answer_of(NEW, self.agents_said, python=(3, 99)))

    def test_files_missing_from_what_the_board_sent(self):
        files = {rel: entry for rel, entry in NEW.items() if rel != "app/agent_operator/lanes.py"}
        self.refused("The board sent no app/agent_operator/lanes.py", answer=answer_of(files, self.agents_said))

    def test_a_path_that_climbs_out_or_is_the_servers_own_record_is_not_taken(self):
        for rel in ("../escape.py", "/etc/x", "remote.json", "a/../../b"):
            with self.subTest(rel=rel):
                files = dict(NEW, **{rel: ["x\n", 0o600]})
                self.refused("a file this update does not take", answer=answer_of(files, self.agents_said))
        self.assertFalse((self.root / "escape.py").exists())

    def test_a_file_that_compiles_but_cannot_be_imported_stops_before_anything_is_switched(self):
        files = dict(NEW)
        files["app/agent_operator/door.py"] = ["import no_such_module_anywhere\n", 0o700]
        self.refused("The new operator's files do not run on python3", "door: ModuleNotFoundError",
                     answer=answer_of(files, self.agents_said))

    def test_a_download_that_fails_while_the_old_copy_worked_keeps_it_and_changes_nothing(self):
        # the old folder holds a working Node of an older pin; the new files pin another, which cannot be downloaded
        old = self.top / "operator"
        version, sums = fetch.node_pin()
        system, chip = fetch.this_machine()
        (old / "node.json").write_text(json.dumps({"version": "22.1.0", "sha256": {"%s-%s" % (system, chip): "a" * 64}}))
        folder = fetch.node_folder(old, "22.1.0")
        (folder / "bin").mkdir(parents=True)
        (folder / "bin" / "node").write_text("#!/bin/sh\n")
        (folder / fetch.NODE_STAMP).write_text("a" * 64 + "\n")
        self.before = tree(self.top)
        lines = self.refused("Node 22 could not be downloaded: downloads are switched off.",
                             "Your copy is still in place and nothing was changed here.")
        self.assertIn("Downloading Node 22", lines)

    def test_a_download_that_fails_where_nothing_worked_before_is_a_warning(self):
        code, lines = self.run_update(expect=0)
        self.assertTrue(any(line.startswith("⚠ Node 22 could not be downloaded now") for line in lines), lines)
        self.assertTrue(any("tries again by itself" in line for line in lines))
        self.assertEqual(self.events, ["stop", "start"])

    def test_it_is_not_for_a_server_that_was_never_paired(self):
        shutil.rmtree(str(self.top / "operator"))
        code, lines = self.run_update(expect=1)
        self.assertIn("This server is not paired, so there is nothing to update.", " ".join(lines))

    def test_a_server_with_no_key_is_told_to_pair_again(self):
        (self.top / "operator.key").unlink()
        code, lines = self.run_update(expect=1)
        self.assertIn("holds no key for your board", " ".join(lines))
        self.assertIn("facilitator remote pair --name lab", " ".join(lines))

    def test_the_address_a_line_names_must_be_an_address(self):
        code, lines = self.run_update(board="not an address", expect=1)
        self.assertIn("That is not the board's address", " ".join(lines))


class OneAtATime(Server):
    def test_a_second_update_while_one_runs_says_so_and_does_nothing(self):
        fd, pid = update.take_lock(self.top)
        try:
            before = tree(self.top)
            code, lines = self.run_update(expect=0)
            self.assertIn("An update is already running on this server.", " ".join(lines))
            self.assertIn("kill %d" % os.getpid(), " ".join(lines))
            self.assertEqual({k: v for k, v in tree(self.top).items() if k != "update.log"}, before)
        finally:
            os.close(fd)


class Terminal(Server):
    def test_a_terminal_that_goes_away_does_not_end_it_and_the_log_has_what_was_said(self):
        self.install({"app/RUNBOOK.md": "old\n"})
        real = print
        gone = []

        def dying(*args, **kw):
            gone.append(1)
            raise OSError(5, "Input/output error")
        with mock.patch.object(update, "print", dying, create=True), mock.patch.object(update.os, "dup2"):
            code = update.main(["update"], top=self.top)
        self.assertEqual(code, 0)
        log = (self.top / "update.log").read_text()
        self.assertIn("Checking your board for updates", log)
        self.assertIn("✓ Updated 1 file: the skill, the runbook and the docs.", log)
        self.assertEqual(oct((self.top / "update.log").stat().st_mode & 0o777), oct(0o600))
        self.assertGreater(len(gone), 1)
        self.assertEqual((self.top / "skill" / "app" / "RUNBOOK.md").read_text(), NEW["app/RUNBOOK.md"][0])


class Rules(unittest.TestCase):
    def test_what_the_update_reads_as_a_turn_is_what_the_operators_own_rule_does(self):
        records = [
            [],
            [{"lane": "a", "state": "running", "working": ["c"]}],
            [{"lane": "a", "state": "running", "working": []}, {"lane": "b", "state": "running", "workers": [{"card": "c"}]}],
            [{"lane": "a", "state": "running", "cut_off_workers": [{"card": "c", "name": "n"}]}],
            [{"lane": "a", "state": "running", "workers": [{"card": "c", "name": "n", "ended": "completed"}]}],
            [{"lane": "a", "state": "running", "handoff": {"stage": "writing"}}],
            [{"lane": "a", "state": "running", "handoff": {"stage": "winding"}}],
            [{"lane": "a", "state": "running", "handoff": {"stage": "due"}}],
            [{"lane": "a", "state": "running", "handoff": {"stage": "done"}}],
            [{"lane": "a", "state": "running", "no_card_turns": 1}],
            [{"lane": "a", "state": "off", "no_card_turns": 1}],
            [{"lane": "a", "state": "stopped", "working": ["c"]}, {"lane": 3, "state": "running", "working": ["c"]}, "odd"],
        ]
        for entries in records:
            with self.subTest(entries=entries):
                folder = Path(tempfile.mkdtemp(prefix="su-rule-"))
                try:
                    (folder / "agents.json").write_text(json.dumps({"version": 1, "agents": entries}))
                    self.assertEqual(update.mid_turn(folder), lanes.mid_turn(folder))
                finally:
                    shutil.rmtree(str(folder), ignore_errors=True)
        folder = Path(tempfile.mkdtemp(prefix="su-rule-"))
        try:
            self.assertEqual(update.mid_turn(folder), [])
            (folder / "agents.json").write_text("not json")
            self.assertEqual(update.mid_turn(folder), lanes.mid_turn(folder))
        finally:
            shutil.rmtree(str(folder), ignore_errors=True)

    def test_a_servers_check_for_a_turn_reads_the_operators_own_folder(self):
        # on a server the record's home is ~/.facilitator, and agents.json is beside the operator's code
        root = Path(tempfile.mkdtemp(prefix="su-turn-")).resolve()
        try:
            home, operator = root / "top", root / "operator"
            home.mkdir()
            operator.mkdir()
            (home / "agents.json").write_text(json.dumps({"agents": []}))
            (operator / "agents.json").write_text(json.dumps(
                {"agents": [{"lane": "app", "state": "running", "working": ["c1"]}]}))
            server = {"server": "lab", "name": "lab", "board": "http://100.101.102.103:8870", "home": str(home)}
            with mock.patch.object(agent_operator, "HERE", operator):
                self.assertEqual(agent_operator.in_a_turn(server), ["app"])
            # on the Mac it is the record's home, as before
            (home / "agents.json").write_text(json.dumps(
                {"agents": [{"lane": "mac", "state": "running", "working": ["c1"]}]}))
            with mock.patch.object(agent_operator, "HERE", operator):
                self.assertEqual(agent_operator.in_a_turn({**server, "mac": True}), ["mac"])
        finally:
            shutil.rmtree(str(root), ignore_errors=True)

    def test_a_lane_whose_record_holds_only_an_ended_worker_whose_result_waits_counts_as_at_work(self):
        folder = Path(tempfile.mkdtemp(prefix="su-rule-"))
        try:
            ended = {"card": "c", "name": "n", "id": "a1", "ended": "completed"}
            (folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [
                {"lane": "a", "state": "running", "working": [], "workers": [ended], "cut_off_workers": []}]}))
            self.assertEqual(update.mid_turn(folder), ["a"])
            self.assertEqual(lanes.mid_turn(folder), ["a"])
        finally:
            shutil.rmtree(str(folder), ignore_errors=True)

    def test_the_update_reads_the_word_by_the_macs_own_rule(self):
        root = Path(tempfile.mkdtemp(prefix="su-word-")).resolve()
        try:
            rec = {"server": "lab", "name": "lab", "board": "http://100.101.102.103:8870", "home": str(root)}
            words = [None, "not json", {"t": time.time(), "quiet": False, "pid": 7},
                     {"t": time.time(), "quiet": True, "pid": 7}, {"t": time.time(), "quiet": False, "pid": 8},
                     {"t": time.time() - 60, "quiet": False, "pid": 7}, {"t": True, "quiet": False, "pid": 7},
                     {"t": time.time(), "quiet": 0, "pid": 7}]
            for said in words:
                with self.subTest(said=said):
                    path = root / update.QUIET_FILE
                    if said is None:
                        path.unlink() if path.exists() else None
                    else:
                        path.write_text(said if isinstance(said, str) else json.dumps(said))
                    self.assertEqual(update.not_quiet(root, 7), agent_operator.not_quiet(rec, 7))
            self.assertEqual(update.QUIET_FRESH, agent_operator.QUIET_FRESH)
            self.assertEqual(agent_operator.files(rec)["quiet"], root / update.QUIET_FILE)
        finally:
            shutil.rmtree(str(root), ignore_errors=True)

    def test_a_servers_operator_writes_its_word_while_it_runs_and_removes_it_as_it_ends(self):
        root = Path(tempfile.mkdtemp(prefix="su-run-")).resolve()
        try:
            (root / "operator.key").write_text(secrets.token_hex(32) + "\n")
            rec = {"server": "lab", "name": "lab", "board": "http://100.101.102.103:8870", "home": str(root)}
            word = root / update.QUIET_FILE
            seen = []

            class Agents:
                def reload(self):
                    return []

                def nothing_running(self):
                    return False     # an agent runs a background command

                def close_all(self):
                    pass

            def poll_loop(rec, mac, lanes, stopping, forgotten=None):
                ends = time.monotonic() + 5
                while not word.exists() and time.monotonic() < ends:
                    time.sleep(0.02)
                seen.append(json.loads(word.read_text()) if word.exists() else None)
                return 0
            with mock.patch.object(agent_operator, "poll_loop", poll_loop), \
                    mock.patch.dict(agent_operator.LIVE, clear=False):
                agent_operator.run(rec, lanes=Agents())
            self.assertIsNotNone(seen[0], "a server's operator wrote no word")
            self.assertEqual((seen[0]["quiet"], seen[0]["pid"]), (False, os.getpid()))
            ends = time.monotonic() + 3      # the word's own thread removes it once the operator ends
            while word.exists() and time.monotonic() < ends:
                time.sleep(0.02)
            self.assertFalse(word.exists(), "the word outlived the operator")
        finally:
            shutil.rmtree(str(root), ignore_errors=True)

    def test_the_proof_and_the_seal_are_the_operators_own(self):
        secret = secrets.token_hex(32)
        args = ("c.1.2", "n" * 32, "POST", "/remote/update", b'{"a": 1}')
        self.assertEqual(update.door_proof(secret, *args), wire.door_proof(secret, *args))
        seal_args = ("n" * 32, "POST", "/remote/update", 200, b"body")
        self.assertEqual(update.answer_seal(secret, *seal_args), wire.answer_seal(secret, *seal_args))
        good = wire.answer_seal(secret, *seal_args)
        self.assertTrue(update.sealed(secret, *seal_args, good))
        self.assertFalse(update.sealed(secret, *seal_args, "0" * 64))
        self.assertFalse(update.sealed("", *seal_args, good))
        self.assertFalse(update.sealed(secret, *seal_args, None))

    def test_the_download_step_fetches_what_the_old_folder_lacks_and_skips_what_it_has(self):
        root = Path(tempfile.mkdtemp(prefix="su-copies-")).resolve()
        old = root / "old"
        new = root / "new"
        try:
            old.mkdir()
            shutil.copytree(str(OPERATOR), str(new), ignore=shutil.ignore_patterns("__pycache__", "tests"))
            (new / "agents" / "chosen.json").write_text(json.dumps({"claude": True, "codex": True}))
            os.environ.pop("FACILITATOR_TEST_NO_DOWNLOADS", None)
            fetched = []
            wanted = agents.lock_sha256(new / "agents" / "claude")
            held = agents.pin_folder("claude", old, wanted)
            (held / agents.KNOWN["claude"]["program"]).parent.mkdir(parents=True)
            (held / agents.KNOWN["claude"]["program"]).write_text("//\n")
            (held / agents.STAMP).write_text(wanted + "\n")
            out = io.StringIO()
            with mock.patch.dict(os.environ), mock.patch.object(fetch, "install_node", lambda folder, **kw: fetched.append(("node", folder))), \
                    mock.patch.object(agents, "install", lambda name, entry, folder, **kw: fetched.append((name, folder))), \
                    contextlib.redirect_stdout(out):
                self.assertEqual(update.copies(str(old), str(new)), 0)
            result = json.loads(out.getvalue().strip().splitlines()[-1][len("RESULT "):])
            self.assertEqual(fetched, [("node", new), ("codex", new)], "Claude Code was held already, Codex was not")
            self.assertEqual(result, {"downloaded": ["Node 22", "Facilitator's copy of Codex"], "failed": []})
            self.assertIn("Downloading Node 22", out.getvalue())
            self.assertNotIn("Downloading Facilitator's copy of Claude Code", out.getvalue())
        finally:
            shutil.rmtree(str(root), ignore_errors=True)


class Python37(unittest.TestCase):
    """The docs promise python3 3.7 and newer on a server: the files the operator and the skill are made of must
    parse as 3.7 (ast, feature_version): no assignment expression, no positional-only parameter, no match."""

    def test_every_python_file_a_server_gets_parses_as_python_3_7(self):
        failed = []
        files = operator_link.bundle(CLONE)
        for rel, (text, _mode) in sorted(files.items()):
            if not rel.endswith(".py"):
                continue
            try:
                ast.parse(text, rel, feature_version=(3, 7))
            except SyntaxError as problem:
                failed.append("%s line %s: %s" % (rel, problem.lineno, problem.msg))
        self.assertEqual(failed, [], "these do not parse as python3 3.7, which the docs promise a server")
        for rel in (".agents/skills/facilitator/scripts/onboard.py", "app/agent_operator/update.py",
                    "app/agent_operator/pair.py"):
            self.assertIn(rel, files)

    def test_the_updater_uses_nothing_newer_than_3_7_from_the_standard_library(self):
        text = (OPERATOR / "update.py").read_text()
        for newer in ("removeprefix", "removesuffix", "missing_ok", "waitstatus_to_exitcode", "shlex.join",
                      "is_relative_to", "capture_output", ":= "):
            self.assertNotIn(newer, text, newer)


if __name__ == "__main__":
    unittest.main()
