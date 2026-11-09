"""The operator's agents run by the Mac app's agent host, against a stand-in host:
a Python socket server that speaks the host's lines (desktop/electron/ts/agent-host.ts)
and runs the scripted agent (fixtures/fake_acp_agent.py) as the program, which can
crash (its connections cut with no end said and its socket gone) or quit (each agent
ended, with the end said as the app's own). It answers only a start proved with the
operator's key, and seals its answer with it, as the app's host does. Boards are
scratch copies on a free pair of ports in a /tmp folder, never 8877.

  client    acp.Client through the host: the start answers the host's challenge
            with the operator's key and names the agent, its folder, the working
            folder and the clean environment; an answer without the host's seal
            is taken as no host; a turn is answered, a request
            for an OK goes and comes back, the standard error's tail is kept, the
            quiet check walks the processes below the pid the host gave, and close
            asks the host to end the program, which it does
  gone      a host that does not answer refuses the start as away (HostGone); the
            host going mid-turn ends the turn with the client told the host went, as
            does the app's quit; a program that ends on its own is not taken for that
  no app    on a Mac whose app names no host no agent starts, on no Node of the
            Mac's, and nothing is posted: the card waits, and once the app names
            its host its agent starts through it and answers it
  lanes     an agent the host's going cut off mid-turn is not failed: nothing is
            posted, the record keeps its card, and no agent starts while the host is
            away, a wanted lane included; once the host answers again the agent is
            brought back on its conversation and the card answered; an idle agent the
            app's quit ended is recorded off
  layout    the operator finds the host in mac.json, which the facilitator command
            writes whenever the board's app runs the agents (a downloaded app's
            folder, or a checkout whose installed app was built with the host), so an
            operator started from a terminal with the app closed uses it too; else in
            FACILITATOR_AGENT_HOST; a clone with no app, or with an app built before
            the host, gets neither. On the host's path no Node is looked for. The
            host's own table matches the operator's

    python3 -B -m unittest tests/test_operator_host.py -v
"""

import importlib.machinery
import importlib.util
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import board  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402

FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
HOST_SOURCE = HERE.parents[1] / "desktop" / "electron" / "ts" / "agent-host.ts"
CLI = HERE.parent / "facilitator"


def _gone(pid):
    try:
        os.waitpid(pid, os.WNOHANG)
    except ChildProcessError:
        pass
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    return False


class StandInHost:
    """The app's agent host as the operator sees it: one connection per agent, the
    first line the request, then {"pid"}, {"out"}, {"err"} and {"exit"} (with
    "closing" when the app's quit ended it) one way, and {"in"} and {"end"} the
    other. programs maps an agent's name to the program run for it."""

    def __init__(self, path, programs, key):
        self.path = str(path)
        self.programs = programs
        self.key = key              # the operator's key; another stands for a program that is not this board's host
        self.requests = []
        self.children = []
        self.conns = []
        self.closing = False
        self.server = None
        self.listen()

    def listen(self):
        self.closing = False
        if os.path.exists(self.path):
            os.unlink(self.path)
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(self.path)
        self.server.listen(16)
        threading.Thread(target=self._accept, args=(self.server,), daemon=True).start()

    def _accept(self, server):
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            threading.Thread(target=self._serve, args=(conn,), daemon=True).start()

    def _serve(self, conn):
        reader = conn.makefile("rb")
        lock = threading.Lock()

        def send(message):
            with lock:
                try:
                    conn.sendall((json.dumps(message) + "\n").encode())
                except OSError:
                    pass

        challenge = os.urandom(16).hex()
        send({"challenge": challenge})
        first = reader.readline()
        if not first:
            conn.close()
            return
        request = json.loads(first)
        nonce = request.get("nonce") or ""
        if request.get("proof") != acp.host_mac(self.key, "facilitator-agent-host-start", challenge, nonce):
            send({"refused": "the request did not prove it comes from this board's operator"})
            conn.close()
            return
        self.requests.append(request)
        seal = acp.host_mac(self.key, "facilitator-agent-host-answer", nonce, challenge)
        argv = self.programs.get(request.get("agent"))
        if argv is None:
            send({"refused": "it names an agent the app does not run", "seal": seal})
            conn.close()
            return
        child = subprocess.Popen(argv, cwd=request["cwd"], env=request["env"], stdin=subprocess.PIPE,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.children.append(child)
        self.conns.append(conn)
        send({"pid": child.pid, "seal": seal})
        send({"err": "stand-in host: the agent started\n"})

        def out():
            for raw in iter(child.stdout.readline, b""):
                send({"out": raw.decode().rstrip("\n")})

        def err():
            for raw in iter(child.stderr.readline, b""):
                send({"err": raw.decode()})

        readers = [threading.Thread(target=t, daemon=True) for t in (out, err)]
        for t in readers:
            t.start()

        def finish():
            child.wait()
            for t in readers:
                t.join(2)
            send({"exit": child.returncode, **({"closing": True} if self.closing else {})})
            try:
                conn.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            conn.close()

        threading.Thread(target=finish, daemon=True).start()
        try:
            for raw in reader:
                said = json.loads(raw)
                if isinstance(said.get("in"), str):
                    child.stdin.write((said["in"] + "\n").encode())
                    child.stdin.flush()
                elif said.get("end") is True:
                    break
        except (OSError, ValueError):
            pass
        self.end(child)

    @staticmethod
    def end(child):
        try:
            child.stdin.close()
        except OSError:
            pass
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(4)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()

    def stop_listening(self):
        try:
            self.server.close()
        except OSError:
            pass
        if os.path.exists(self.path):
            os.unlink(self.path)

    def crash(self):
        """As the app crashing: no more connections, every one cut with no end said."""
        self.stop_listening()
        for conn in self.conns:
            try:
                conn.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        for child in self.children:
            if child.poll() is None:
                child.kill()
                child.wait()

    def quit(self):
        """As the app's quit: no more connections, and every agent ended with the end said."""
        self.closing = True
        self.stop_listening()
        for child in list(self.children):
            self.end(child)

    def cleanup(self):
        self.stop_listening()
        for child in self.children:
            if child.poll() is None:
                child.kill()
                child.wait()


class HostClient(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-host-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)
        self.socket = self.root / "agent-host.sock"
        self.key = os.urandom(32).hex()
        self.host = StandInHost(self.socket, {"fake": [sys.executable, FAKE]}, self.key)
        self.addCleanup(self.host.cleanup)
        self.log = self.root / "fake.log"

    def at(self, agent="fake", folder=None, key=None):
        return {"socket": str(self.socket), "agent": agent, "folder": folder if folder is not None else str(self.root / "pin"),
                "key": key or self.key}

    def client(self, **env):
        client = acp.Client([], str(self.root), {"FAKE_ACP_LOG": str(self.log), lanes.MARK_ENV: "1", **env},
                            host=self.at())
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.root))
        return client

    def test_a_turn_a_request_and_close_go_through_the_host(self):
        asked = []
        client = acp.Client([], str(self.root), {"FAKE_ACP_PERMISSION": "both", "FAKE_ACP_BACKGROUND": "1",
                                                 "FAKE_ACP_LOG": str(self.log)},
                            host=self.at(), on_permission=asked.append)
        self.addCleanup(client.close)
        client.start()
        request = self.host.requests[0]
        self.assertEqual((request["agent"], request["folder"], request["cwd"]), ("fake", str(self.root / "pin"), str(self.root)))
        self.assertEqual(set(request["env"]) - set(acp.KEEP),
                         {"FAKE_ACP_PERMISSION", "FAKE_ACP_BACKGROUND", "FAKE_ACP_LOG"})
        self.assertNotIn(self.key, json.dumps(request), "the key is never sent")
        self.assertIsNone(client.pgid, "no process group of the client's own")
        client.initialize()
        client.new_session(str(self.root))
        self.assertEqual(client.prompt("hello there", timeout=30).last_message(), "ECHO: hello there")
        turn = client.start_prompt("please run something")
        self.assertTrue(until(lambda: asked, 20))
        self.assertTrue(client.answer_permission(asked[0].id, asked[0].options[0]["optionId"]))
        self.assertTrue(turn.wait(30).last_message().startswith("Picked "))
        self.assertIn("stand-in host: the agent started", client.stderr_tail())
        # the quiet check walks the processes below the pid the host gave
        client.mark_ready()
        self.assertEqual(client.new_processes(), 0)
        client.prompt("spawn a process", timeout=30)
        spawned = until(lambda: [json.loads(l)["spawned"] for l in self.log.read_text().splitlines() if "spawned" in l], 20)
        self.assertEqual(client.new_processes(), 1)
        program = self.host.children[0]
        client.close()
        self.assertIsNotNone(program.poll(), "the host ended the program")
        self.assertFalse(client.host_gone)
        os.kill(spawned[0], signal.SIGKILL)     # a sleep in a session of its own, which only the real host's walk ends

    def test_a_host_that_does_not_answer_refuses_the_start_as_away(self):
        self.host.stop_listening()
        client = acp.Client([], str(self.root), {}, host=self.at(folder=""))
        with self.assertRaises(acp.HostGone):
            client.start()
        self.assertFalse(acp.host_answers(self.socket))
        self.host.listen()
        self.assertTrue(acp.host_answers(self.socket))

    def test_a_refusal_says_the_hosts_reason(self):
        client = acp.Client([], str(self.root), {}, host=self.at(agent="opencode", folder=""))
        with self.assertRaisesRegex(acp.AcpError, "would not start it: it names an agent the app does not run") as got:
            client.start()
        self.assertNotIsInstance(got.exception, acp.HostGone)

    def test_a_program_that_does_not_hold_the_key_is_not_taken_for_the_host(self):
        # the operator's proof fails with a host of another key, whose refusal carries no seal
        client = acp.Client([], str(self.root), {}, host=self.at(key=os.urandom(32).hex()))
        with self.assertRaisesRegex(acp.HostGone, "did not answer as this board's agent host"):
            client.start()
        self.assertEqual(self.host.requests, [], "nothing was started")
        # a host that answers with a seal of another key is not acted on either
        self.host.cleanup()
        impostor = StandInHost(self.socket, {"fake": [sys.executable, FAKE]}, os.urandom(32).hex())
        self.addCleanup(impostor.cleanup)
        with self.assertRaises(acp.HostGone):
            acp.Client([], str(self.root), {}, host=self.at()).start()

    def test_the_host_going_mid_turn_is_told_apart_from_the_program_ending(self):
        for how in ("crash", "quit"):
            with self.subTest(how=how):
                client = self.client(FAKE_ACP_STALL="1")
                turn = client.start_prompt("please stall here")
                time.sleep(0.5)
                getattr(self.host, how)()
                with self.assertRaises(acp.AcpClosed):
                    turn.wait(20)
                self.assertTrue(client.host_gone)
                self.assertIn("the Facilitator app closed", str(turn.error))
                client.close()
                self.host.listen()
        client = self.client(FAKE_ACP_CRASH="1")
        with self.assertRaises(acp.AcpClosed):
            client.prompt("crash here", timeout=20)
        self.assertFalse(client.host_gone, "a program that ended on its own is not the host going")


class HostLanes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="op-host-lanes-", dir="/tmp")).resolve()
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
        record = self.folder / "agents.json"
        if record.exists():
            record.unlink()
        self.socket = self.folder / "agent-host.sock"
        self.host = StandInHost(self.socket, {"fake": [sys.executable, FAKE]},
                                board.read_secret(self.folder / "operator.key"))
        self.addCleanup(self.host.cleanup)
        self.prompts = self.root / ("prompts-%s.log" % self.id().rsplit(".", 1)[-1])
        self.env = {"FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_WAY": "resume"}
        self.notes = []
        self.table = {"fake": {"label": "The fake agent", "program": sys.executable, "args": [FAKE], "env": self.env,
                               "node": 22}}
        # no Node anywhere: on the host's path none is looked for
        self.mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=self.table,
                                home=str(self.allowed), note=self.notes.append, host=str(self.socket),
                                environ={"PATH": "", "HOME": os.environ["HOME"], "FACILITATOR_NODE": "/nowhere/node"},
                                agent="fake", model="haiku")
        self.addCleanup(self.mine.close_all)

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

    def test_a_mac_with_no_app_host_starts_no_agent_and_the_card_waits(self):
        named = {"socket": None}
        mine = lanes.Lanes(self.folder, self.board.base, self.board.key_file, table=self.table, home=str(self.allowed),
                           note=self.notes.append, host=lambda: named["socket"], need_host=True,
                           environ={"PATH": "", "HOME": os.environ["HOME"]}, agent="fake", model="haiku")
        self.addCleanup(mine.close_all)
        self.assertEqual(mine.reload(), [])
        lane, folder = self.lane("no-app")
        card = self.say(lane, "First", "first words")
        wanted = [{"lane": lane, "folder": str(folder), "project": "No app", "since": time.time(), "trusted": True}]
        self.assertEqual(mine.want(wanted), [])
        with self.assertRaises(lanes.Refusal) as got:
            mine.start(lane, "fake", "helper", "haiku", str(folder), "No app")
        self.assertEqual(got.exception.kind, lanes.HOST_KIND)
        time.sleep(2)
        self.assertFalse(self.board.card(card).get("reply"), "nothing is posted: the card waits")
        self.assertEqual(self.host.requests, [])
        self.assertFalse(self.prompts.exists(), "no agent program ran")
        self.assertIsNone(self.entry(lane))
        self.assertEqual(sum("no Facilitator app with an agent host" in n for n in self.notes), 1, self.notes)
        # the current app is opened, and names its host: the waiting card's agent starts through it
        named["socket"] = str(self.socket)
        threads = mine.want(wanted)
        self.assertEqual(len(threads), 1, self.notes)
        threads[0].join(40)
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: first words")
        self.assertEqual(len(self.host.requests), 1)

    def test_a_turn_the_hosts_going_cut_off_waits_for_the_app_and_is_answered_then(self):
        lane, folder = self.lane("host-cut")
        self.env["FAKE_ACP_STALL"] = "1"
        self.mine.start(lane, "fake", "helper", "haiku", str(folder), "Host cut")
        request = self.host.requests[0]
        self.assertEqual((request["agent"], request["cwd"], request["env"].get(lanes.MARK_ENV)),
                         ("fake", str(folder.resolve()), "1"))
        card = self.say(lane, "A long job", "please stall here")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [card], 40))
        self.host.crash()
        self.assertTrue(until(lambda: lane not in self.mine.running(), 20), self.notes)
        time.sleep(1)
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["working"], entry.get("failures")), ("running", [card], None))
        self.assertFalse(self.board.card(card).get("reply"), "nothing is posted for a turn the app cut off")
        self.assertTrue(any("agent host went" in n for n in self.notes), self.notes)
        # the app is closed: no agent starts, a wanted lane's included, and nothing is posted
        other, other_folder = self.lane("host-away")
        waiting = self.say(other, "Waits", "words that wait")
        wanted = [{"lane": other, "folder": str(other_folder), "project": "Host away", "since": time.time(),
                   "trusted": True}]
        self.assertEqual(self.mine.want(wanted), [])
        with self.assertRaises(lanes.Refusal) as got:
            self.mine.start(other, "fake", "helper", "haiku", str(other_folder), "Host away")
        self.assertEqual(got.exception.kind, lanes.HOST_KIND)
        self.assertEqual(self.mine.reload(), [])
        time.sleep(2)
        self.assertFalse(self.board.card(waiting).get("reply"))
        self.assertIsNone(self.entry(other))
        self.assertEqual(sum("does not answer" in n for n in self.notes), 1, self.notes)
        # the app is open again: the cut-off agent is brought back, and its card answered
        del self.env["FAKE_ACP_STALL"]
        self.host.listen()
        self.mine.want([])
        self.assertTrue(until(lambda: lane in self.mine.running(), 40), self.notes)
        reply = until(lambda: self.board.card(card).get("reply"), 40)
        self.assertEqual(reply, "ECHO: " + cards.AGAIN_NOTE)
        self.assertTrue(any("answers again" in n for n in self.notes))
        entry = self.entry(lane)
        self.assertEqual((entry["state"], entry["session"]), ("running", "fake-session-1"))
        threads = self.mine.want(wanted)
        self.assertEqual(len(threads), 1, self.notes)
        threads[0].join(40)
        self.assertEqual(until(lambda: self.board.card(waiting).get("reply"), 40), "ECHO: words that wait")

    def test_an_idle_agent_the_apps_quit_ended_is_recorded_off(self):
        lane, folder = self.lane("host-quit")
        self.mine.start(lane, "fake", "helper", "haiku", str(folder), "Host quit")
        card = self.say(lane, "Quick", "quick words")
        self.assertEqual(until(lambda: self.board.card(card).get("reply"), 40), "ECHO: quick words")
        self.assertTrue(until(lambda: self.entry(lane)["working"] == [], 20))
        self.host.quit()
        self.assertTrue(until(lambda: self.entry(lane)["state"] == "off", 20), self.notes)
        self.assertIsNone(self.entry(lane).get("failures"))
        self.assertTrue(until(lambda: lane not in self.mine.running(), 10))
        self.assertTrue(any("agent host went" in n and "next card" in n for n in self.notes), self.notes)


class HostLayout(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="op-host-layout-", dir="/tmp")).resolve()
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_the_operator_reads_the_host_from_mac_json_then_from_its_environment(self):
        folder = self.root / "operator"
        folder.mkdir()
        mac = {"board": "http://127.0.0.1:9", "key": "/k"}
        with mock.patch.object(agent_operator, "FOLDER", folder), mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("FACILITATOR_AGENT_HOST", None)
            (folder / "mac.json").write_text(json.dumps(mac))
            self.assertIsNone(agent_operator.record()["agent_host"])
            os.environ["FACILITATOR_AGENT_HOST"] = "/from/the/guard.sock"
            self.assertEqual(agent_operator.record()["agent_host"], "/from/the/guard.sock")
            # started from a terminal with the app closed: no variable, and mac.json names it
            os.environ.pop("FACILITATOR_AGENT_HOST")
            (folder / "mac.json").write_text(json.dumps({**mac, "agent_host": "/board/data/operator/agent-host.sock"}))
            self.assertEqual(agent_operator.record()["agent_host"], "/board/data/operator/agent-host.sock")
            (folder / "mac.json").write_text(json.dumps({**mac, "agent_host": "relative.sock"}))
            self.assertIsNone(agent_operator.record()["agent_host"])
        lanes_with = lanes.Lanes(folder, "http://127.0.0.1:9", "/k", host=lambda: "/a/b.sock", environ={})
        self.assertEqual(lanes_with.host_socket(), "/a/b.sock")
        self.assertIsNone(lanes.Lanes(folder, "http://127.0.0.1:9", "/k", environ={}).host_socket())
        self.assertEqual(lanes.Lanes(folder, "http://127.0.0.1:9", "/k",
                                     environ={"FACILITATOR_AGENT_HOST": "/c.sock"}).host_socket(), "/c.sock")

    def cli(self):
        loader = importlib.machinery.SourceFileLoader("facilitator_cli_host_test", str(CLI))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        module = importlib.util.module_from_spec(spec)
        loader.exec_module(module)
        return module

    def test_mac_json_names_the_host_whenever_the_board_has_an_app(self):
        cli = self.cli()
        board = self.root / "board"
        data = board / "data"
        operator = data / "operator"
        data.mkdir(parents=True)
        patches = {"CLONE": board, "DATA": data, "OPERATOR_FOLDER": operator, "AGENT_KEY": data / "agent.key",
                   "DESKTOP_APP": data / "desktop-app.json"}
        with mock.patch.multiple(cli, **patches):
            socket_path = cli.agent_host_socket()

            def written():
                cli.operator_set_up(8123)
                return json.loads((operator / "mac.json").read_text())

            # a clone with no app
            self.assertNotIn("agent_host", written())
            # a checkout whose app is installed, built before the host came: the operator keeps
            # starting the agents' programs itself until the app is built again
            bundle = self.root / "Facilitator.app"
            (bundle / "Contents" / "MacOS").mkdir(parents=True)
            (bundle / "Contents" / "Resources").mkdir()
            asar = bundle / "Contents" / "Resources" / "app.asar"
            asar.write_bytes(b'\x04\x00\x00\x00{"files":{"src":{"files":{"main.js":{"size":1}}}}}main')
            (data / "desktop-app.json").write_text(json.dumps({"engine": "electron", "bundle": str(bundle)}))
            self.assertNotIn("agent_host", written())
            # built with the host
            asar.write_bytes(b'\x04\x00\x00\x00{"files":{"src":{"files":{"agent-host.js":{"size":1},'
                             b'"main.js":{"size":1}}}}}main')
            self.assertEqual(written()["agent_host"], socket_path)
            # its app gone from where the record says
            shutil.rmtree(bundle)
            self.assertNotIn("agent_host", written())
            # a downloaded app's board folder
            (board / "program.json").write_text(json.dumps({"layout": "app"}))
            self.assertEqual(written()["agent_host"], socket_path)
            (board / "program.json").unlink()
            # the app's guard names it
            cli.operator_set_up(8123, "/guard/named.sock")
            self.assertEqual(json.loads((operator / "mac.json").read_text())["agent_host"], "/guard/named.sock")
            self.assertEqual(oct((operator / "mac.json").stat().st_mode & 0o777), "0o600")
            # short enough for a socket, in a folder of its own under the per-user temporary folder,
            # and the same path the app works out (agent-host.ts, socketFor)
            temp = subprocess.run(["/usr/bin/getconf", "DARWIN_USER_TEMP_DIR"], capture_output=True, text=True).stdout.strip()
            self.assertTrue(socket_path.startswith(os.path.join(temp, "facilitator-")), socket_path)
            self.assertRegex(os.path.basename(os.path.dirname(socket_path)), r"^facilitator-[0-9a-f]{12}$")
            self.assertLessEqual(len(socket_path.encode()), 103)
            # the host's own working out, run on a node the test is named (never one looked up on PATH);
            # desktop/electron/tests/unit/agent-host.test.cts compares the other way, through
            # FACILITATOR_TEST_PYTHON
            node = os.environ.get("FACILITATOR_TEST_NODE") or ""
            if os.path.isabs(node) and os.access(node, os.X_OK):
                host = HERE.parents[1] / "desktop" / "electron" / "src" / "agent-host.js"
                said = subprocess.run([node, "-e", "process.stdout.write(require(process.argv[1]).socketFor(process.argv[2]))",
                                       str(host), str(operator)], capture_output=True, text=True, timeout=30)
                self.assertEqual(said.stdout, socket_path, said.stderr)

    def test_on_the_hosts_path_no_node_is_looked_for(self):
        source = self.root / "package"
        source.mkdir()
        (source / "package-lock.json").write_text('{"lockfileVersion": 3}')
        sha = agents.lock_sha256(source)
        folder = self.root / "operator"
        pin = agents.pin_folder("claude", folder, sha)
        (pin / "dist").mkdir(parents=True)
        (pin / "dist" / "index.js").write_text("")
        (pin / agents.STAMP).write_text(sha + "\n")
        table = {"claude": {"label": "The fake agent", "node": 22, "package": str(source), "program": "dist/index.js",
                            "env": {"A": "1"}}}
        environ = {"PATH": "", "HOME": str(self.root), "FACILITATOR_NODE": str(self.root / "no-node")}
        with mock.patch.object(agents, "find_node", side_effect=AssertionError("Node was looked for")):
            argv, env, where = agents.launch_from("claude", table, environ, folder=folder, host=True)
            self.assertEqual(agents.choose(table, environ, folder=folder, host=True), "claude")
        self.assertEqual((argv, env, where), ([str(pin / "dist" / "index.js")], {"A": "1"}, pin))
        with self.assertRaises(agents.AgentUnavailable) as got:
            agents.launch_from("claude", table, environ, folder=folder, root=str(self.root))
        self.assertEqual(got.exception.kind, "node")

    def test_the_hosts_table_matches_the_operators(self):
        text = HOST_SOURCE.read_text()
        keep = re.search(r"^const KEEP = \[([^\]]*)\];", text, re.M)
        self.assertEqual(tuple(re.findall(r'"([A-Z_]+)"', keep.group(1))), acp.KEEP)
        self.assertIn('const MARK = "%s";' % lanes.MARK_ENV, text)
        table = text[text.index("const AGENTS"):text.index("};", text.index("const AGENTS"))]
        for name, entry in agents.KNOWN.items():
            block = re.search(r"^  %s: \{(.*?)\},?$" % name, table, re.M | re.S)
            self.assertIsNotNone(block, name)
            self.assertIn('entry: "%s"' % entry["program"], block.group(1))
            self.assertIn('package: "app/agent_operator/%s"' % entry["package"], block.group(1))
            named = set(re.findall(r'"([A-Z_]+)"', block.group(1)))
            self.assertLessEqual(set(entry.get("env") or {}), named, name)
            if entry.get("codex_native"):
                self.assertLessEqual({"CODEX_PATH", "CODEX_MANAGED_BY_NPM", "CODEX_MANAGED_PACKAGE_ROOT"}, named)
        self.assertIn('stdio: ["ignore", "pipe", "pipe"]', text)
        self.assertNotRegex(text, r"(allowLoadingUnsignedLibraries|disclaim)\s*:\s*true")


if __name__ == "__main__":
    unittest.main()
