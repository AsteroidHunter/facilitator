"""The Mac's operator runs its agents itself (replacing the Mac app's agent host), against
stand-in agents only: each agent's adapter is the operator's own child process, started on
the copy of Node the Facilitator app puts in the operator folder (node/v<version>/bin/node,
stamped with the pinned tarball's SHA-256, as a paired server's downloaded Node is), so a
restart, an update of the app and a crash of the app end no agent, and the operator's own end
ends all of them. The Node is a stand-in script that logs what it was asked to run and runs
the scripted agent (fixtures/fake_acp_agent.py), or the real Node on a small JavaScript
adapter (fixtures/node_standin_adapter.cts) where a test needs the real thing in front. Boards
are scratch copies on a free pair of ports, never 8877; nothing here starts a real agent.

  wiring    the Mac's Lanes run on the operator folder's own Node and wait for it; mac.json's
            old agent_host is ignored; a Mac card never gets a server's Node words
  client    acp.Client ends a process the program started in a session of its own, with the
            adapter's tree read before its input closes, on the real Node and without it
  lanes     the operator starts the stand-in as its own child on the copied Node, answers a
            card, and ends it with the operator, the record left running with the program's
            pid, its start and its Node folder; with no copy nothing starts, nothing is posted
            and the log says why once; once the copy is there the agents left running come back
            and a wanted lane starts; the copies of Node the pin moved past are removed once no
            agent runs from them
  leftovers a program a dead operator left running is ended with everything below it at the
            next start; one whose pid now belongs to another process is left alone
  stop      an operator that ignores SIGTERM is killed after STOP_WAIT and its recorded agents
            are ended
  command   the facilitator command: mac.json names no agent_host; stop with
            FACILITATOR_KEEP_OPERATOR=1 leaves the operator, without it stops it; restart with an
            app installed starts no operator from the terminal; uninstall and cleanup remove
            data/operator/node

    python3 -B -m unittest tests/test_operator_mac_node.py -v
"""

import importlib.machinery
import importlib.util
import inspect
import io
import json
import os
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import fetch  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, operator_log, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
STANDIN = str(HERE / "fixtures" / "node_standin_adapter.cts")
CLI = HERE.parent / "facilitator"
PRODUCTION_NODE = os.environ.get("FACILITATOR_TEST_NODE") or ""


def gone(pid):
    """Whether the process pid is gone: not there, or only a zombie left."""
    seen = acp.process_table()
    return seen is not None and (pid not in seen or seen[pid][1].startswith("Z"))


def stamped_node(operator, script=None, program=None):
    """The copy of Node the app puts in operator/node/v<version>, with the stamp of this machine's
    pinned tarball, as a paired server's downloaded Node is (fetch.node_program finds both alike).
    script is a stand-in for bin/node; program, a real Node to hard link in place of it, else copied.
    Returns bin/node."""
    version, sums = fetch.node_pin()
    folder = fetch.node_folder(operator, version)
    (folder / "bin").mkdir(parents=True, exist_ok=True)
    node = folder / "bin" / "node"
    if program is not None:
        try:
            os.link(program, node)
        except OSError:
            shutil.copyfile(program, node)
    else:
        node.write_text(script)
    node.chmod(0o755)
    (folder / fetch.NODE_STAMP).write_text(sums["%s-%s" % fetch.this_machine()] + "\n")
    return node


def logging_node(log):
    """A stand-in for Node: says v22.23.4, and otherwise logs its arguments and runs them as Python,
    so the scripted agent runs as the operator's child on a program the operator named."""
    return '#!/bin/sh\nif [ "$1" = "--version" ]; then echo v22.23.4; exit 0; fi\necho "$@" >> %s\nexec %s "$@"\n' % (
        log, sys.executable)


def program_left():
    """The pid of a program a dead operator left running: Python in a session of its own with a sleep below
    it in another, started by a shell that has gone, so it is no child of this test (as an agent whose
    operator died is the init process's)."""
    code = "import os, subprocess, time; os.setsid(); subprocess.Popen(['sleep', '300'], start_new_session=True); time.sleep(300)"
    done = subprocess.run(["/bin/sh", "-c", '"$0" -c "$1" </dev/null >/dev/null 2>&1 & echo $!',
                           sys.executable, code], capture_output=True, text=True, stdin=subprocess.DEVNULL)
    return int(done.stdout.strip())


def below(pid, seconds=10):
    """The pids below pid once there are some."""
    return until(lambda: list((acp.processes_below(pid) or {}).keys()), seconds) or []


class Wiring(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-mac-node-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        self.rec = {"mac": True, "home": str(self.folder), "board": "http://127.0.0.1:9", "key": str(self.root / "k")}
        agent_operator.LIVE["rec"] = self.rec
        self.addCleanup(agent_operator.LIVE.clear)

    def test_the_macs_lanes_run_on_the_operator_folders_own_node_and_wait_for_it(self):
        mine = agent_operator.mac_lanes(self.rec)
        self.assertEqual((mine.node_from, mine.door), (str(self.folder), None))
        self.assertFalse(hasattr(mine, "host_socket"), "the app's agent host is gone")
        self.assertTrue(mine._waiting(), "no copy of Node is there yet")
        self.assertTrue(agent_operator.mac_node_missing(self.rec))
        node = stamped_node(self.folder, "#!/bin/sh\necho v22.23.4\n")
        self.assertFalse(mine._waiting())
        self.assertEqual(agents.node_places({}, node_from=str(self.folder)), [str(node)])
        # a copy whose stamp is not the pinned tarball's counts as none
        (node.parent.parent / fetch.NODE_STAMP).write_text("f" * 64 + "\n")
        self.assertTrue(agent_operator.mac_node_missing(self.rec))
        self.assertEqual(mine._waiting_words, lanes.MAC_WAITING_WORDS)
        self.assertNotIn("server", " ".join(lanes.MAC_WAITING_WORDS))

    def test_mac_json_is_read_with_no_agent_host_and_an_old_one_is_ignored(self):
        (self.folder / "mac.json").write_text(json.dumps({"board": "http://127.0.0.1:9", "key": "/k",
                                                           "agent_host": "/old/agent-host.sock"}))
        with mock.patch.object(agent_operator, "FOLDER", self.folder), \
                mock.patch.dict(os.environ, {"FACILITATOR_AGENT_HOST": "/from/the/old/guard.sock"}):
            self.assertEqual(agent_operator.record(), {"board": "http://127.0.0.1:9", "home": str(self.folder),
                                                        "key": "/k", "mac": True})

    def test_a_mac_card_never_gets_a_servers_node_words(self):
        table = {"fake": {"label": "The fake agent", "program": FAKE, "node": 22, "env": {}}}
        # no copy there: the Mac's own words, never "this server" or a download
        with self.assertRaises(agents.AgentUnavailable) as none:
            agents.launch_from("fake", table, environ={}, folder=self.folder, node_from=str(self.folder))
        self.assertEqual((str(none.exception), none.exception.kind), (agents.NODE_NOT_PLACED, "node"))
        stamped_node(self.folder, "#!/bin/sh\nexit 1\n")
        with self.assertRaises(agents.AgentUnavailable) as broken:
            agents.launch_from("fake", table, environ={}, folder=self.folder, node_from=str(self.folder))
        self.assertEqual(str(broken.exception), agents.NODE_COPY_DOES_NOT_RUN % "it did not say its version")
        with self.assertRaises(agents.AgentUnavailable) as chose:
            agents.choose({"claude": {**table["fake"], "label": "Claude Code"}}, environ={}, folder=self.folder,
                          node_from=str(self.folder))
        self.assertEqual(str(chose.exception), agents.NODE_COPY_DOES_NOT_RUN % "it did not say its version")
        for said in (none, broken, chose):
            self.assertNotIn("server", str(said.exception))
            self.assertNotIn("downloaded", str(said.exception))
        # and a Lanes with no door says every refusal as it is
        mine = lanes.Lanes(self.folder, "http://127.0.0.1:9", "/k", table=table, node_from=str(self.folder))
        refused = lanes.Refusal(agents.NODE_COPY_DOES_NOT_RUN % "it did not say its version", "node")
        self.assertIs(mine._on_server(refused), refused)


@unittest.skipUnless(shutil.which("node"), "no node on PATH")
class Client(unittest.TestCase):
    """acp.Client ends everything the program started, below it and in sessions of its own."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-mac-node-client-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.log = self.root / "fake.log"

    def client(self, argv, **env):
        client = acp.Client(argv, str(self.root), {"FAKE_ACP_LOG": str(self.log), "FAKE_ACP_BACKGROUND": "1",
                                                   "STANDIN_PYTHON": sys.executable, **env})
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.root))
        client.mark_ready()
        return client

    def spawned(self):
        return until(lambda: self.log.exists() and [json.loads(line)["spawned"] for line in self.log.read_text().splitlines()
                                                     if "spawned" in line], 20)

    def test_close_ends_a_process_the_program_started_in_a_session_of_its_own(self):
        client = self.client([sys.executable, FAKE])
        client.prompt("spawn a process", timeout=30)
        sleeper = self.spawned()[0]
        self.assertNotEqual(os.getpgid(sleeper), client.pgid, "it is in a session of its own: the group's signal misses it")
        self.assertEqual(client.new_processes(), 1)
        client.close()
        self.assertTrue(until(lambda: gone(sleeper), 10), "the process in a session of its own survived the close")

    def test_close_ends_what_is_below_a_real_node_adapter_too(self):
        # node, then the scripted agent beneath it, then the process that agent started in a session of its own
        client = self.client([shutil.which("node"), STANDIN, FAKE])
        self.assertEqual(client.prompt("hello", timeout=60).last_message(), "ECHO: hello")
        client.prompt("spawn a process", timeout=30)
        sleeper = self.spawned()[0]
        agent = client._proc.pid
        python = below(agent)
        self.assertTrue(python, "the scripted agent runs below the adapter")
        client.close()
        for pid in [agent, sleeper, *python]:
            self.assertTrue(until(lambda pid=pid: gone(pid), 10), "pid %d outlived the close" % pid)

    def test_close_is_safe_to_call_twice_and_after_the_program_ended(self):
        client = self.client([sys.executable, FAKE])
        client.close()
        client.close()
        self.assertIsNone(client._proc)
        ended = acp.Client([sys.executable, FAKE], str(self.root), {"FAKE_ACP_CRASH": "1"})
        ended.start()
        ended.initialize()
        ended.new_session(str(self.root))
        with self.assertRaises(acp.AcpClosed):
            ended.prompt("crash here", timeout=20)
        ended.close()

    def test_the_tree_is_read_below_the_program_by_parent_pid_and_a_reused_pid_is_not_taken(self):
        client = self.client([sys.executable, FAKE])
        client.prompt("spawn a process", timeout=30)
        sleeper = self.spawned()[0]
        found = acp.processes_below_any([client._proc.pid])
        self.assertIn(sleeper, found)
        table = acp.process_table()
        self.assertTrue(acp.same_process(table[sleeper][2], table[sleeper]))
        # another start time is another process: a pid the system handed on is never signalled
        self.assertFalse(acp.same_process(table[sleeper][2] + 100, table[sleeper]))
        self.assertFalse(acp.same_process(None, None))
        self.assertEqual(acp.still_running({sleeper: table[sleeper][2] - 100}), [])
        self.assertEqual(acp.still_running({sleeper: table[sleeper][2]}), [sleeper])
        client.close()


class Mac(unittest.TestCase):
    """The operator's lanes on a Mac operator folder, against a scratch board."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="op-mac-node-lanes-")).resolve()
        os.environ["FACILITATOR_TEST_LOCK"] = "1"
        cls.board = WindowBoard(cls.root)
        assert cls.board.port != 8877
        try:
            cls.board.start()
            cls.allowed = cls.board.home / "allowed"
            cls.allowed.mkdir()
            cls.folder = cls.board.data / "operator"
            cls.folder.mkdir(mode=0o700)
            (cls.folder / "mac.json").write_text(json.dumps({"board": cls.board.base, "key": str(cls.board.key_file)}))
            assert agent_operator.make_secret(cls.folder / "operator.key")
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    def setUp(self):
        for name in ("agents.json", "quiet.json"):
            if (self.folder / name).exists():
                (self.folder / name).unlink()
        if (self.folder / "node").exists():
            shutil.rmtree(self.folder / "node")
        self.rec = {"mac": True, "home": str(self.folder), "board": self.board.base, "key": str(self.board.key_file)}
        self.prompts = self.root / ("prompts-%s.log" % self.id().rsplit(".", 1)[-1])
        self.node_log = self.root / ("node-%s.log" % self.id().rsplit(".", 1)[-1])
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_WAY": "resume"}
        self.notes = []
        self.table = {"fake": {"label": "The fake agent", "program": FAKE, "args": [], "env": self.env, "node": 22}}
        self.generation = []

    def tearDown(self):
        for one in self.generation:
            one.close_all()

    def operator(self, **extra):
        """A Lanes built as the Mac's operator builds its own (agent_operator.mac_lanes), with the agent table
        and the board of this test: the operator folder's own Node, and waiting for it."""
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=self.table, home=str(self.allowed),
                           note=self.notes.append, node_from=str(self.folder),
                           waiting=lambda: agent_operator.mac_node_missing(self.rec),
                           waiting_words=lanes.MAC_WAITING_WORDS, agent="fake", model="haiku", **extra)
        self.generation.append(mine)
        return mine

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, said = self.board.call("POST", "/trust", str(folder), page=True)
        self.assertEqual(status, 200, said)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        return made["id"], folder

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def entry(self, lane):
        path = self.folder / "agents.json"
        record = json.loads(path.read_text())["agents"] if path.exists() else []
        return next((e for e in record if e["lane"] == lane), None)

    def wanted(self, lane, folder, project):
        return [{"lane": lane, "folder": str(folder), "project": project, "since": time.time(), "trusted": True}]

    def ppid(self, pid):
        return int(subprocess.run(["ps", "-o", "ppid=", "-p", str(pid)], capture_output=True, text=True).stdout.strip())

    # -- the operator starts, answers and ends the agent itself
    def test_the_operator_starts_the_stand_in_as_its_own_child_on_the_copied_node_answers_a_card_and_ends_it_at_stop(self):
        node = stamped_node(self.folder, logging_node(self.node_log))
        mine = self.operator()
        self.assertEqual(mine.reload(), [])
        lane, folder = self.lane("own-child")
        mine.start(lane, "fake", "helper", "haiku", str(folder), "Own child")
        card = self.say(lane, "First", "first words")
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: first words")
        self.assertEqual(self.node_log.read_text().split(), [FAKE], "the program the copied Node ran")
        entry = self.entry(lane)
        pid = entry["pid"]
        self.assertEqual(self.ppid(pid), os.getpid(), "the operator's own child, not the app's and not a relay's")
        self.assertEqual(entry["node_folder"], str(node.parent.parent))
        self.assertEqual(os.getpgid(pid), pid, "in a process group of its own")
        seen = acp.process_table()[pid]
        self.assertLessEqual(abs(entry["pid_start"] - seen[2]), acp.SAME_START)
        self.assertFalse([n for n in self.notes if "agent host" in n], self.notes)
        # the operator's end ends the agent with it, and leaves the record as it is
        mine.close_all()
        self.assertTrue(until(lambda: gone(pid), 10), "the agent's program outlived the operator's end")
        left = self.entry(lane)
        self.assertEqual((left["state"], left["pid"], left.get("failures")), ("running", pid, None))

    def test_with_no_copy_of_node_nothing_starts_nothing_is_posted_and_the_log_says_why_once(self):
        mine = self.operator()
        self.assertEqual(mine.reload(), [])
        lane, folder = self.lane("no-copy")
        card = self.say(lane, "First", "first words")
        wanted = self.wanted(lane, folder, "No copy")
        self.assertEqual(mine.want(wanted), [])
        self.assertEqual(mine.want(wanted), [])
        time.sleep(2)
        self.assertFalse(self.board.card(card).get("reply"), "nothing is posted: the card waits")
        self.assertFalse(self.prompts.exists(), "no agent program ran")
        self.assertIsNone(self.entry(lane))
        self.assertEqual(self.notes.count(lanes.MAC_WAITING_WORDS[0]), 1, self.notes)
        # the app puts the copy there: the waiting card's agent starts, and the log says so once
        stamped_node(self.folder, logging_node(self.node_log))
        threads = mine.want(wanted)
        self.assertEqual(len(threads), 1, self.notes)
        threads[0].join(40)
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: first words")
        self.assertEqual(self.notes.count(lanes.MAC_WAITING_WORDS[1]), 1, self.notes)

    def test_the_agents_left_running_in_the_record_come_back_once_the_copy_is_there(self):
        stamped_node(self.folder, logging_node(self.node_log))
        first = self.operator()
        lane, folder = self.lane("comes-back")
        self.env["FAKE_ACP_STALL"] = "1"
        first.start(lane, "fake", "helper", "haiku", str(folder), "Comes back")
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: (self.entry(lane) or {}).get("working") == [card], 40))
        first.close_all()       # the operator ended in the middle of the turn, as Quit or an update does
        shutil.rmtree(self.folder / "node")
        # the next operator finds no copy: nothing is brought back, nothing is posted
        del self.env["FAKE_ACP_STALL"]
        second = self.operator()
        self.assertEqual(second.reload(), [])
        time.sleep(1)
        self.assertEqual(second.running(), [])
        self.assertFalse(self.board.card(card).get("reply"))
        self.assertEqual((self.entry(lane)["state"], self.entry(lane)["working"]), ("running", [card]))
        # the copy is put there: the agent is brought back on its conversation, and the card answered
        stamped_node(self.folder, logging_node(self.node_log))
        second.want([])
        self.assertTrue(until(lambda: lane in second.running(), 40), self.notes)
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: " + cards.AGAIN_NOTE)
        self.assertEqual(self.entry(lane)["session"], "fake-session-1")

    def test_a_copy_of_node_the_pin_moved_past_goes_once_no_agent_runs_from_it(self):
        old = self.folder / "node" / "v22.1.0"
        (old / "bin").mkdir(parents=True)
        (old / "bin" / "node").write_text("#!/bin/sh\necho v22.1.0\n")
        stamped_node(self.folder, logging_node(self.node_log))
        current = fetch.node_folder(self.folder, fetch.node_pin()[0])
        mine = self.operator()
        lane, folder = self.lane("tidy-node")
        # an agent running from the old copy keeps it
        record = {"lane": lane, "state": "running", "node_folder": str(old), "agent": "fake"}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [record]}))
        mine.record.entries = mine.record._load()
        mine.tidy()
        self.assertTrue(old.is_dir(), "an agent runs from it")
        mine.record.update(lane, state="off")
        mine.tidy()
        self.assertFalse(old.exists(), self.notes)
        self.assertTrue(current.is_dir(), "the pinned copy stays")
        self.assertTrue([n for n in self.notes if "removed an unused copy of Node" in n], self.notes)
        # a link, a staging folder and a name that is no release are never touched
        (self.folder / "node" / ".v22.99.0-new").mkdir()
        (self.folder / "node" / "vlink").symlink_to(self.root)
        mine.tidy()
        self.assertTrue((self.folder / "node" / ".v22.99.0-new").is_dir())
        self.assertTrue((self.folder / "node" / "vlink").is_symlink())
        self.assertTrue(self.root.is_dir())

    # -- the program a dead operator left running
    def test_a_program_a_dead_operator_left_running_is_ended_with_everything_below_it_at_the_next_start(self):
        pid = program_left()
        self.addCleanup(lambda: os.killpg(pid, signal.SIGKILL) if not gone(pid) else None)
        sleepers = below(pid)
        self.assertTrue(sleepers, "the program started a sleep below it")
        started = acp.process_table()[pid][2]
        lane, _ = self.lane("left-over")
        other = subprocess.Popen(["sleep", "300"])
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        unrecorded = subprocess.Popen(["sleep", "300"])
        self.addCleanup(unrecorded.wait)
        self.addCleanup(unrecorded.kill)
        entries = [{"lane": lane, "state": "running", "agent": "fake", "pid": pid, "pid_start": round(started)},
                   # the pid is a live process that is not the one the record's start names: left alone
                   {"lane": "reused-pid", "state": "running", "agent": "fake", "pid": other.pid,
                    "pid_start": round(time.time()) - 5000},
                   # no start time was recorded, so the pid alone cannot say it is the program: left alone
                   {"lane": "no-start", "state": "running", "agent": "fake", "pid": unrecorded.pid}]
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": entries}))
        stamped_node(self.folder, logging_node(self.node_log))
        mine = self.operator()
        self.assertEqual(mine.reload(), [])
        self.assertTrue(until(lambda: gone(pid), 10), "the program a dead operator left was not ended")
        for sleeper in sleepers:
            self.assertTrue(until(lambda sleeper=sleeper: gone(sleeper), 10), "what it started was left")
        self.assertIsNone(other.poll(), "a process that is not the recorded one was touched")
        self.assertIsNone(unrecorded.poll(), "a process with no recorded start was touched")
        self.assertEqual(sum("a dead operator left running" in n for n in self.notes), 1, self.notes)
        self.assertEqual((self.entry(lane)["pid"], self.entry("reused-pid")["pid"]), (None, None),
                         "what the record held of them is cleared")

    def test_a_leftover_claude_code_agent_has_its_own_program_ended_first(self):
        first, other = program_left(), program_left()
        for pid in (first, other):
            self.addCleanup(lambda pid=pid: os.killpg(pid, signal.SIGKILL) if not gone(pid) else None)
        lane_a, _ = self.lane("left-claude")
        lane_b, _ = self.lane("left-codex")
        self.table["claude-like"] = {**self.table["fake"], "end_program_first": True}
        entries = [{"lane": lane, "state": "running", "agent": agent, "pid": pid,
                    "pid_start": round(acp.process_table()[pid][2])}
                   for lane, agent, pid in ((lane_a, "claude-like", first), (lane_b, "fake", other))]
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": entries}))
        mine = self.operator()
        calls = []
        real = acp.end_leftover
        with mock.patch.object(acp, "end_leftover", lambda *a, **k: calls.append((a[0], k.get("program_first")))
                               or real(*a, **k)):
            self.assertEqual(mine.end_leftovers(), 2)
        self.assertEqual(sorted(calls), sorted([(first, True), (other, False)]))
        for pid in (first, other):
            self.assertTrue(until(lambda pid=pid: gone(pid), 10))

    def test_end_leftover_ends_nothing_for_a_pid_that_is_not_running_or_is_another_process(self):
        self.assertFalse(acp.end_leftover(2 ** 22 + 12345, time.time()))
        other = subprocess.Popen(["sleep", "300"])
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        self.assertFalse(acp.end_leftover(other.pid, time.time() - 5000))
        self.assertIsNone(other.poll())


class Stop(unittest.TestCase):
    """stop: SIGTERM ends the operator, which ends its agents; when it does not end in STOP_WAIT it is killed and
    each program the record names is ended."""

    STUBBORN = """
import fcntl, os, signal, sys, time
signal.signal(signal.SIGTERM, signal.SIG_IGN)
fd = os.open(sys.argv[1], os.O_RDWR | os.O_CREAT, 0o600)
fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
os.ftruncate(fd, 0)
os.pwrite(fd, str(os.getpid()).encode(), 0)
print("holding", flush=True)
time.sleep(300)
"""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-mac-node-stop-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.folder = self.root / "operator"
        self.folder.mkdir(mode=0o700)
        self.rec = {"mac": True, "home": str(self.folder), "board": "http://127.0.0.1:9", "key": str(self.root / "k")}

    def quietly(self, call, *args, **kw):
        with redirect_stdout(io.StringIO()):
            return call(*args, **kw)

    def test_an_operator_that_ignores_sigterm_is_killed_after_stop_wait_and_its_recorded_agents_are_ended(self):
        proc = subprocess.Popen([sys.executable, "-c", self.STUBBORN, str(self.folder / "operator.lock")],
                                stdout=subprocess.PIPE)
        self.addCleanup(proc.wait)
        self.addCleanup(proc.kill)
        self.addCleanup(proc.stdout.close)
        self.assertEqual(proc.stdout.readline().strip(), b"holding")
        self.assertEqual(agent_operator.holder(self.rec), proc.pid)
        pid = program_left()
        self.addCleanup(lambda: os.killpg(pid, signal.SIGKILL) if not gone(pid) else None)
        sleepers = below(pid)
        record = {"lane": "busy", "state": "running", "agent": "fake", "pid": pid,
                  "pid_start": round(acp.process_table()[pid][2])}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [record]}))
        with mock.patch.object(agent_operator, "STOP_WAIT", 1):
            began = time.monotonic()
            self.assertEqual(self.quietly(agent_operator.stop, self.rec), 0)
        self.assertGreaterEqual(time.monotonic() - began, 1, "it waited the whole STOP_WAIT first")
        self.assertEqual(proc.wait(10), -signal.SIGKILL)
        self.assertIsNone(agent_operator.holder(self.rec))
        self.assertTrue(until(lambda: gone(pid), 10), "the recorded agent's program was left running")
        for sleeper in sleepers:
            self.assertTrue(until(lambda sleeper=sleeper: gone(sleeper), 10))
        log = operator_log(self.folder)
        self.assertIn("did not end within 1 seconds, so it is killed and its agents are ended", log)
        self.assertIn("ended the program of an agent the operator left running (lane busy)", log)

    def test_the_stop_ends_a_recorded_claude_code_agents_own_program_before_it_kills_the_operator(self):
        proc = subprocess.Popen([sys.executable, "-c", self.STUBBORN, str(self.folder / "operator.lock")],
                                stdout=subprocess.PIPE)
        self.addCleanup(proc.wait)
        self.addCleanup(proc.kill)
        self.addCleanup(proc.stdout.close)
        self.assertEqual(proc.stdout.readline().strip(), b"holding")
        # one agent whose entry says its own program goes first (Claude Code), and one that does not (Codex)
        first, other = program_left(), program_left()
        for pid in (first, other):
            self.addCleanup(lambda pid=pid: os.killpg(pid, signal.SIGKILL) if not gone(pid) else None)
        first_below, other_below = below(first), below(other)
        records = [{"lane": lane, "state": "running", "agent": agent, "pid": pid,
                    "pid_start": round(acp.process_table()[pid][2])}
                   for lane, agent, pid in (("claude-lane", "fake-first", first), ("codex-lane", "fake-other", other))]
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": records}))
        seen = []
        real = acp.end_program

        def watched(pid, started, *args, **kw):
            before = proc.poll() is None
            result = real(pid, started, *args, **kw)
            seen.append((pid, before, proc.poll() is None, [p for p in first_below if not gone(p)]))
            return result

        with mock.patch.dict(agents.KNOWN, {"fake-first": {"end_program_first": True}, "fake-other": {}}), \
                mock.patch.object(acp, "end_program", watched), mock.patch.object(agent_operator, "STOP_WAIT", 1):
            self.assertEqual(self.quietly(agent_operator.stop, self.rec), 0)
        # only the agent whose entry says so, with the operator still running before and after, the program gone
        self.assertEqual(seen, [(first, True, True, [])])
        self.assertEqual(proc.wait(10), -signal.SIGKILL)
        for pid in (first, other, *first_below, *other_below):
            self.assertTrue(until(lambda pid=pid: gone(pid), 10), "pid %d was left running" % pid)
        log = operator_log(self.folder)
        self.assertIn("did not end within 1 seconds, so it is killed", log)
        self.assertNotIn(acp.KILLED_FIRST % acp.PROGRAM_FIRST_GRACE, log, "TERM was enough, so nothing was logged")

    def test_an_operator_that_ends_on_sigterm_is_not_killed_and_its_record_is_not_acted_on(self):
        script = self.STUBBORN.replace("signal.signal(signal.SIGTERM, signal.SIG_IGN)",
                                       "signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))")
        proc = subprocess.Popen([sys.executable, "-c", script, str(self.folder / "operator.lock")], stdout=subprocess.PIPE)
        self.addCleanup(proc.wait)
        self.addCleanup(proc.kill)
        self.addCleanup(proc.stdout.close)
        self.assertEqual(proc.stdout.readline().strip(), b"holding")
        other = subprocess.Popen(["sleep", "300"])
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        record = {"lane": "busy", "state": "running", "agent": "fake", "pid": other.pid,
                  "pid_start": round(acp.process_table()[other.pid][2])}
        (self.folder / "agents.json").write_text(json.dumps({"version": 1, "agents": [record]}))
        self.assertEqual(self.quietly(agent_operator.stop, self.rec), 0)
        self.assertEqual(proc.wait(10), 0)
        self.assertIsNone(other.poll(), "a program the operator would have ended itself is not this stop's to end")


def load_cli():
    loader = importlib.machinery.SourceFileLoader("facilitator_cli_mac_node_test", str(CLI))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


class Command(unittest.TestCase):
    """The facilitator command's side: the operator it starts, stops and removes."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-mac-node-cli-")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.cli = load_cli()
        self.board = self.root / "board"
        self.data = self.board / "data"
        self.operator = self.data / "operator"
        self.data.mkdir(parents=True)
        patch = mock.patch.multiple(self.cli, CLONE=self.board, DATA=self.data, OPERATOR_FOLDER=self.operator,
                                    AGENT_KEY=self.data / "agent.key", DESKTOP_APP=self.data / "desktop-app.json")
        patch.start()
        self.addCleanup(patch.stop)
        self.addCleanup(lambda: os.environ.pop(self.cli.KEEP_OPERATOR, None))

    def test_mac_json_names_no_agent_host_in_any_layout(self):
        cli = self.cli
        for name in ("agent_host_socket", "app_runs_agents", "AGENT_HOST_PREFIX", "AGENT_HOST_MARK", "ASAR_HEAD"):
            self.assertFalse(hasattr(cli, name), name)
        for function in (cli.operator_command.__wrapped__ if hasattr(cli.operator_command, "__wrapped__") else cli.operator_command,
                         cli.operator_set_up, cli.start_operator):
            self.assertNotIn("agent_host", inspect.signature(function).parameters, function.__name__)
        for layout in ("a clone", "a downloaded app's board folder"):
            if layout != "a clone":
                (self.board / "program.json").write_text(json.dumps({"layout": "app"}))
            cli.operator_set_up(8123)
            written = json.loads((self.operator / "mac.json").read_text())
            self.assertEqual(sorted(written), ["board", "key"], layout)
            self.assertEqual(written["board"], "http://127.0.0.1:8123")
            self.assertEqual(stat.S_IMODE((self.operator / "mac.json").stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(self.operator.stat().st_mode), 0o700)

    def stopped(self, keep):
        """stop_directly for a board that is not running, with the operator's stop recorded."""
        cli = self.cli
        calls = []
        if keep:
            os.environ[cli.KEEP_OPERATOR] = "1"
        else:
            os.environ.pop(cli.KEEP_OPERATOR, None)
        out = io.StringIO()
        with mock.patch.multiple(cli, stop_target=lambda port: (port, None, None),
                                 stop_operator=lambda: calls.append("stopped") or True,
                                 bridge_set_up=lambda: False), redirect_stdout(out):
            cli.stop_directly({"port": 8123}, [])
        return calls, out.getvalue()

    def test_stop_with_the_keep_flag_leaves_the_operator_and_without_it_stops_it(self):
        calls, said = self.stopped(keep=False)
        self.assertEqual(calls, ["stopped"])
        self.assertIn("The program that keeps your agents running stopped too.", said)
        calls, said = self.stopped(keep=True)
        self.assertEqual(calls, [], "an update that changed no Python leaves the operator and its agents")
        self.assertNotIn("keeps your agents running", said)

    def test_a_dry_run_says_the_operator_would_not_be_stopped_with_the_keep_flag(self):
        (self.operator).mkdir()
        (self.operator / "mac.json").write_text("{}")
        out = io.StringIO()
        with redirect_stdout(out):
            self.cli.stop_dry_run({"port": 8123}, 8123, None, False)
        self.assertIn("would be stopped too", out.getvalue())
        os.environ[self.cli.KEEP_OPERATOR] = "1"
        out = io.StringIO()
        with redirect_stdout(out):
            self.cli.stop_dry_run({"port": 8123}, 8123, None, False)
        self.assertNotIn("would be stopped too", out.getvalue())

    def restarted(self, installed):
        """cmd_restart for a board that is down and a closed app, with every step stood in for: what it
        started, and what it opened."""
        cli = self.cli
        calls = []
        app = {"installed": installed, "running": False, "bundle": "/Applications/Facilitator.app" if installed else None,
               "app_pid": None, "guard_pid": None}
        program = self.root / "agent_operator.py"
        program.write_text("")
        out = io.StringIO()
        with mock.patch.multiple(
                cli, load_config=lambda: {"port": 8123}, desktop_app=lambda: app,
                bring_in_new_copy=lambda a, port, dry, always=False: a, lift_env=lambda *a, **k: None,
                stage=lambda *a, **k: None, server_process=lambda port: (None, None), board_elsewhere=lambda port: None,
                port_free=lambda port: True, start_and_confirm=lambda port: (True, None), OPERATOR_PROGRAM=program,
                start_operator=lambda port: calls.append(("operator", port)) or True,
                open_desktop_app=lambda bundle, dry, background=False: calls.append(("app", bundle)),
                UNO_CHECKOUT=None), redirect_stdout(out):
            cli.cmd_restart(["restart"])
        return calls, out.getvalue()

    def test_restart_with_an_app_installed_starts_no_operator_from_the_terminal_and_without_one_it_does(self):
        calls, said = self.restarted(installed=True)
        self.assertEqual(calls, [("app", "/Applications/Facilitator.app")],
                         "the app's own guard starts the operator once it has adopted the board")
        self.assertIn("Board started.", said)
        calls, said = self.restarted(installed=False)
        self.assertEqual(calls, [("operator", 8123)])

    def test_uninstall_and_cleanup_remove_the_copy_of_node_whatever_is_asked_about_the_data(self):
        cli = self.cli
        node = self.operator / "node" / "v22.23.4" / "bin"
        node.mkdir(parents=True)
        (node / "node").write_text("x")
        out = io.StringIO()
        with redirect_stdout(out):
            cli.remove_operator_node()
        self.assertFalse((self.operator / "node").exists())
        self.assertIn("Removed the copy of Node the app made for your agents.", out.getvalue())
        with redirect_stdout(io.StringIO()):
            cli.remove_operator_node()      # nothing there: nothing said, nothing broken
        # both commands call it after the operator is stopped, and each does so with the data kept too
        for command, stopped_by in ((cli.cmd_uninstall, "uninstall"), (cli.cmd_cleanup, "cleanup")):
            source = inspect.getsource(command)
            self.assertLess(source.index("stop_operator()"), source.index("remove_operator_node()"), stopped_by)
            self.assertNotIn("if not keep", source[source.index("remove_operator_node()") - 40:source.index("remove_operator_node()")])

    def test_uninstall_and_cleanup_remove_the_co_author_hooks_whatever_is_asked_about_the_data(self):
        cli = self.cli
        hooks = self.operator / "coauthor-hooks"
        hooks.mkdir(parents=True)
        (hooks / "dispatch").write_text("x")
        (hooks / "pre-commit").symlink_to("dispatch")
        out = io.StringIO()
        with redirect_stdout(out):
            cli.remove_coauthor_hooks()
        self.assertFalse(hooks.exists())
        self.assertIn("Removed the hooks folder", out.getvalue())
        with redirect_stdout(io.StringIO()):
            cli.remove_coauthor_hooks()     # nothing there: nothing said, nothing broken
        for command, stopped_by in ((cli.cmd_uninstall, "uninstall"), (cli.cmd_cleanup, "cleanup")):
            source = inspect.getsource(command)
            self.assertLess(source.index("stop_operator()"), source.index("remove_coauthor_hooks()"), stopped_by)
            self.assertNotIn("if not keep", source[source.index("remove_coauthor_hooks()") - 40:source.index("remove_coauthor_hooks()")])


if __name__ == "__main__":
    unittest.main()
