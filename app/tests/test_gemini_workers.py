"""A Gemini orchestrator's subagents (agy's invoke_subagent) as the operator's client and lane keep them.

agy tells no start or end of a subagent of its own (the recording of Dec 6): a tool call named invoke_subagent,
completed at once, with no id, and no end message; a turn stays open until the subagent reports back. So:

  start     the call starts a subagent, kept by the call's id, named by the code name its brief opens with
  end       the answer to the last prompt open ends every subagent: completed, killed for a cancel
  steps     the steps a subagent asks an OK for carry "<its uuid>:<call id>"; the uuid is learned only when one
            subagent is without one, so a request is the subagent's own when it can be told, else the agent's
  others    a client of an agent without subagent_call keeps none; a call a worker makes is its starter's
  replay    the recorded sessions of agy 1.5.25 (subagent, subagent_ask) through the client
  lane      the table's entry names the call, and an agy worker's end posts nothing more (lanes._worker_ended)

    python3 -B -m unittest tests/test_gemini_workers.py -v
"""

import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(APP / "agent_operator"))

import acp  # noqa: E402
import agent_operator  # noqa: E402
import agents  # noqa: E402
import lanes  # noqa: E402
from scratch_board import WindowBoard, until  # noqa: E402
from test_gemini_agent import agy_in  # noqa: E402

REPLAY = str(HERE / "fixtures" / "replay_agy.py")
RECORDED = str(HERE / "fixtures" / "recorded-agy-sessions.json")
SCALE = 0.02
WORKER = "11111111-1111-4111-8111-111111111111"

AGENT = r'''
import json, sys, time
SID = "00000000-0000-4000-8000-000000000001"
def send(m):
    sys.stdout.write(json.dumps(m) + "\n"); sys.stdout.flush()
def read():
    line = sys.stdin.readline()
    if not line:
        sys.exit(0)
    return json.loads(line)
def update(u):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": SID, "update": u}})
def invoke(ident, brief, role="Worker"):
    raw = {"Prompt": brief, "Role": role, "TypeName": "self"}
    update({"sessionUpdate": "tool_call", "toolCallId": ident, "name": "invoke_subagent", "args": raw,
            "status": "in_progress", "kind": "other", "title": "Run invoke_subagent", "rawInput": raw})
    update({"sessionUpdate": "tool_call_update", "toolCallId": ident, "name": "invoke_subagent", "args": raw,
            "status": "completed", "kind": "other", "title": "Run invoke_subagent", "rawInput": raw})
def done(ident, why="end_turn"):
    send({"jsonrpc": "2.0", "id": ident, "result": {"stopReason": why}})
def ask(call):
    send({"jsonrpc": "2.0", "id": "ask-1", "method": "session/request_permission", "params": {
        "sessionId": SID, "toolCall": {"toolCallId": call, "name": "run_command", "title": "echo hi", "kind": "execute",
                                       "status": "pending", "rawInput": {"CommandLine": "echo hi"}},
        "options": [{"optionId": "allow", "name": "Allow", "kind": "allow_once"},
                    {"optionId": "deny", "name": "Deny", "kind": "reject_once"}]}})
    while True:
        got = read()
        if got.get("id") == "ask-1":
            return
while True:
    m = read()
    method = m.get("method")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": m["id"], "result": {"protocolVersion": 1, "agentCapabilities": {}}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": m["id"], "result": {"sessionId": SID}})
    elif method == "session/prompt":
        text = m["params"]["prompt"][0]["text"]
        if text == "one":
            invoke("call_A", "Your code name is worker-one/helper. Count the files.", "Counter")
            time.sleep(0.2)
            update({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "it is 3"}})
            done(m["id"])
        elif text == "two":
            invoke("call_A", "Your code name is worker-a. Job A.")
            invoke("call_B", "No code name here, so its role names it.", "Reader")
            time.sleep(0.2)
            done(m["id"])
        elif text == "ask":
            invoke("call_A", "Your code name is worker-a. Job A.")
            ask(WORKER + ":call_9")
            done(m["id"])
        elif text == "ask-two":
            invoke("call_A", "Your code name is worker-a. Job A.")
            invoke("call_B", "Your code name is worker-b. Job B.")
            ask(WORKER + ":call_9")
            done(m["id"])
        elif text == "nested":
            invoke("call_A", "Your code name is worker-a. Job A.")
            invoke(WORKER + ":call_5", "Your code name is below. Job.")
            done(m["id"])
        elif text == "hang":
            invoke("call_A", "Your code name is worker-a. Job A.")
            while read().get("method") != "session/cancel":
                pass
            done(m["id"], "cancelled")
        elif text == "steered":
            invoke("call_A", "Your code name is worker-a. Job A.")
            held = m["id"]
            second = read()      # the next prompt: agy ends the first at once and goes on under the second
            done(held)
            time.sleep(0.3)
            done(second["id"])
        else:
            done(m["id"])
    elif "id" in m:
        send({"jsonrpc": "2.0", "id": m["id"], "result": {}})
'''.replace("WORKER", repr(WORKER))


class Told:
    """What a client told of its subagents, in order, with whether the turn was over when each end came."""

    def __init__(self):
        self.lines = []
        self.turn = None
        self.lock = threading.Lock()

    def subagent(self, key, info):
        with self.lock:
            self.lines.append(("subagent", key, info["name"], info["kind"], info["id"]))

    def worker(self, key, info):
        with self.lock:
            self.lines.append(("worker", key, info["name"]))

    def ended(self, key, info, status):
        with self.lock:
            self.lines.append(("ended", key, info["name"], status, self.turn is not None and self.turn.done.is_set()))

    def kinds(self):
        with self.lock:
            return [line[0] for line in self.lines]


class StandIn(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="gemini-workers-")).resolve()
        self.addCleanup(shutil.rmtree, str(self.root), ignore_errors=True)
        (self.root / "agent.py").write_text(AGENT)

    def client(self, call="invoke_subagent", **more):
        self.told = Told()
        client = acp.Client([sys.executable, str(self.root / "agent.py")], str(self.root), on_subagent=self.told.subagent,
                            on_worker=self.told.worker, on_worker_end=self.told.ended, subagent_call=call, **more)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session(str(self.root))
        return client

    def test_the_call_starts_a_subagent_named_by_its_code_name_and_the_turns_answer_ends_it(self):
        client = self.client()
        turn = client.start_prompt("one", tag="t1")
        self.told.turn = turn
        turn.wait(10)
        self.assertEqual(self.told.lines, [
            ("subagent", "call_A", "worker-one/helper", "agy", "call_A"), ("worker", "call_A", "worker-one/helper"),
            ("ended", "call_A", "worker-one/helper", "completed", False)])
        self.assertEqual(client.subagents(), [])

    def test_the_end_is_told_before_the_turn_is_over_so_the_lane_never_sees_a_running_worker_after_it(self):
        client = self.client()
        turn = client.start_prompt("one", tag="t1")
        self.told.turn = turn
        turn.wait(10)
        self.assertIs(self.told.lines[-1][-1], False, "the end came while the turn was still open")

    def test_the_worker_is_listed_while_its_turn_runs_with_the_turns_tag(self):
        client = self.client()
        turn = client.start_prompt("hang", tag="card-7")
        self.assertTrue(until(lambda: client.subagents(), 10))
        self.assertEqual(client.subagents(), [{"name": "worker-a", "tag": "card-7", "id": "call_A", "path": None}])
        client.cancel()
        turn.wait(10)
        self.assertEqual(self.told.lines[-1][:4], ("ended", "call_A", "worker-a", "killed"))
        self.assertEqual(client.subagents(), [])

    def test_two_subagents_end_together_and_one_with_no_code_name_is_named_by_its_role(self):
        client = self.client()
        client.prompt("two", timeout=10)
        names = [line[2] for line in self.told.lines if line[0] == "subagent"]
        self.assertEqual(names, ["worker-a", "Reader"])
        self.assertEqual(sorted(line[1] for line in self.told.lines if line[0] == "ended"), ["call_A", "call_B"])

    def test_a_request_from_the_only_subagent_without_a_uuid_is_its_own(self):
        seen = []
        client = self.client(on_permission=lambda request: (seen.append(request),
                                                          client.answer_permission(request.id, "allow")))
        client.prompt("ask", timeout=10)
        self.assertTrue(until(lambda: seen, 5))
        self.assertEqual(seen[0].worker, "call_A")

    def test_with_two_subagents_that_could_own_a_request_it_stays_the_agents_own(self):
        seen = []
        client = self.client(on_permission=lambda request: (seen.append(request),
                                                          client.answer_permission(request.id, "allow")))
        client.prompt("ask-two", timeout=10)
        self.assertTrue(until(lambda: seen, 5))
        self.assertIsNone(seen[0].worker)

    def test_a_call_a_subagent_makes_is_its_starters_business(self):
        client = self.client()
        client.prompt("nested", timeout=10)
        self.assertEqual([line[1] for line in self.told.lines if line[0] == "subagent"], ["call_A"])

    def test_an_answer_while_a_later_prompt_is_open_ends_none_and_the_last_answer_ends_it(self):
        client = self.client()
        first = client.start_prompt("steered", tag="a")
        second = client.start_prompt("again", tag="b")
        first.wait(10)
        self.assertEqual(self.told.kinds(), ["subagent", "worker"], "the first answer ended nothing")
        self.assertEqual([one["id"] for one in client.subagents()], ["call_A"])
        second.wait(10)
        self.assertEqual(self.told.kinds(), ["subagent", "worker", "ended"])
        self.assertEqual(client.subagents(), [])

    def test_a_client_of_an_agent_without_the_call_keeps_none(self):
        client = self.client(call=None)
        client.prompt("one", timeout=10)
        self.assertEqual(self.told.lines, [])
        self.assertEqual(client.subagents(), [])

    def test_a_program_that_ends_with_a_subagent_running_ends_none_of_them(self):
        client = self.client()
        client.start_prompt("hang", tag="t")
        self.assertTrue(until(lambda: client.subagents(), 10))
        client.close()
        self.assertEqual(self.told.kinds(), ["subagent", "worker"], "a crash cuts workers off; it does not finish them")


class Recorded(unittest.TestCase):
    def client(self, session, **more):
        self.told = Told()
        client = acp.Client([sys.executable, REPLAY, RECORDED, session, str(SCALE)], "/", on_subagent=self.told.subagent,
                            on_worker=self.told.worker, on_worker_end=self.told.ended, subagent_call="invoke_subagent",
                            **more)
        self.addCleanup(client.close)
        client.start()
        client.initialize()
        client.new_session("/")
        return client

    def test_agys_recorded_subagent_starts_one_and_the_answer_ends_it(self):
        client = self.client("subagent")
        client.set_option("thought_level", "low")
        client.set_mode("auto")
        turn = client.prompt("Start one subagent and ask it to count the files in this folder.", timeout=30, tag="card")
        self.assertEqual(turn.stop_reason, "end_turn")
        self.assertEqual(self.told.kinds(), ["subagent", "worker", "ended"])
        started, ended = self.told.lines[0], self.told.lines[-1]
        self.assertEqual((started[1], started[2], started[3]), ("call_16754561328119481541", "File Counter", "agy"))
        self.assertEqual(ended[3], "completed")

    def test_the_recorded_request_of_a_subagents_step_is_the_subagents(self):
        seen = []
        client = self.client("subagent_ask", on_permission=lambda request: (seen.append(request),
                                                                          client.answer_permission(request.id, "allow")))
        client.set_option("thought_level", "low")
        turn = client.prompt("Start one subagent and ask it to run the shell command `echo from-subagent`.",
                             timeout=30, tag="card")
        self.assertEqual(turn.stop_reason, "end_turn")
        self.assertEqual([r.worker for r in seen], ["call_15459067542486926417"])
        self.assertEqual(self.told.kinds(), ["subagent", "worker", "ended"])


class Lane(unittest.TestCase):
    """A card answered by the operator's own Gemini entry against a scratch copy of the board, the stand-in agy
    (fixtures/fake_agy.py, FAKE_AGY_WORKER) starting a subagent in the turn."""

    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="gemini-workers-lane-")).resolve()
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
            cls.bin = cls.root / "bin"
            cls.home = cls.root / "person"
            cls.home.mkdir()
            agy_in(cls.bin)
            entry = dict(agents.KNOWN["gemini"])
            entry["env"] = {}
            cls.table = {"gemini": entry}
            cls.notes = []
            cls.lanes = lanes.Lanes(cls.folder, cls.board.base, cls.board.key_file, table=cls.table,
                                    home=str(cls.allowed), note=cls.notes.append, agent="gemini",
                                    environ={"HOME": str(cls.home), "PATH": str(cls.bin)},
                                    uploads=[cls.board.data / "uploads", cls.board.data / "uploads-old"])
            agent_operator.FOLDER = cls.folder
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(agent_operator.record(), cls.lanes,
                                                                         cls.stopping), daemon=True)
            cls.thread.start()
            assert until(lambda: cls.this_mac()["operator"]["connected"], 30), "the operator did not connect"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(30)
        agent_operator.FOLDER = None
        cls.board.stop()
        os.environ.pop("FACILITATOR_TEST_LOCK", None)
        shutil.rmtree(cls.root, ignore_errors=True)

    @classmethod
    def this_mac(cls):
        status, said = cls.board.call("GET", "/machines")
        return next(m for m in said["machines"] if m["id"] == "this") if status == 200 else {"operator": {}}

    def setUp(self):
        self.n = getattr(Lane, "count", 0) + 1
        Lane.count = self.n
        self.prompts = self.root / ("prompts-%d.log" % self.n)
        self.log = self.root / ("fake-%d.log" % self.n)
        self.table["gemini"]["env"] = {
            "FAKE_ACP_PROMPTS": str(self.prompts), "FAKE_ACP_LOG": str(self.log), "FAKE_AGY_WORKER": "6",
            "FAKE_ACP_BOARD": self.board.base, "FAKE_ACP_KEY_FILE": str(self.board.key_file)}
        places = mock.patch.object(agents, "PERSON_PLACES", ("~/.local/bin",))
        places.start()
        self.addCleanup(places.stop)

    def lane(self, name):
        folder = self.allowed / name
        folder.mkdir(exist_ok=True)
        status, said = self.board.call("POST", "/trust", str(folder), page=True)
        self.assertEqual(status, 200, said)
        status, made = self.board.call("POST", "/project?name=" + name, str(folder), page=True)
        self.assertEqual(status, 200, made)
        self.addCleanup(self.stop_quietly, made["id"])
        return made["id"]

    def stop_quietly(self, lane):
        try:
            self.lanes.stop(lane)
        except lanes.Refusal:
            pass

    def say(self, lane, title, words):
        card = self.board.new_card(lane, title)
        self.board.say(card, words)
        return card

    def lines(self, path):
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def entry(self, lane):
        try:
            found = json.loads((self.folder / "agents.json").read_text())["agents"]
        except (OSError, ValueError):
            return None
        return next((e for e in found if e["lane"] == lane), None)

    def rows(self, card):
        status, thread = self.board.call("GET", "/thread?box=" + card + "&n=50", page=True)
        self.assertEqual(status, 200)
        return [m["text"] for m in thread["messages"] if m["kind"] == "agent"]

    def workers(self, lane):
        return [(one["card"], one["id"], one["name"]) for one in (self.entry(lane) or {}).get("workers") or []]

    def test_a_subagent_keeps_its_card_green_while_it_runs_and_the_turns_reply_is_the_report(self):
        lane = self.lane("agy-worker")
        card = self.say(lane, "Count", "start a subagent counter")
        self.assertTrue(until(lambda: self.workers(lane) == [(card, "call_sub1", "counter")], 30),
                        (self.workers(lane), self.notes[-8:]))
        orchestrator = self.lanes._running[lane]
        self.assertEqual(orchestrator.live_cards(), {card})
        self.assertEqual(self.board.card(card).get("reply") or "", "", "the turn's reply is posted when the turn ends")
        # the turn ends when the subagent has reported: the reply is posted once on the card, the card is no longer
        # green, the record holds no worker, and nothing was sent to agy about the end
        self.assertTrue(until(lambda: self.board.card(card).get("reply") == "A subagent runs. ECHO: start a subagent counter", 40),
                        (self.board.card(card).get("reply"), self.notes[-8:]))
        self.assertTrue(until(lambda: self.workers(lane) == [] and orchestrator.live_cards() == set(), 15),
                        (self.workers(lane), orchestrator.live_cards()))
        self.assertEqual(self.rows(card), ["A subagent runs. ECHO: start a subagent counter"])
        self.assertEqual(len(self.lines(self.prompts)), 1, "only the card's prompt: no message about the end")

    def test_a_subagent_the_agent_tied_to_another_card_keeps_that_card_green_and_its_report_is_posted_on_it(self):
        lane = self.lane("agy-worker-other")
        other = self.say(lane, "Other", "hello")
        self.assertTrue(until(lambda: self.board.card(other).get("reply"), 40))
        card = self.say(lane, "Count", "start a subagent counter for card " + other)
        self.assertTrue(until(lambda: self.workers(lane) == [(other, "call_sub2", "counter")], 30),
                        (self.workers(lane), self.notes[-8:]))
        self.assertIn({"status": 200, "answer": {"ok": True, "box": other}},
                      [entry["worker_card"] for entry in self.lines(self.log) if "worker_card" in entry])
        orchestrator = self.lanes._running[lane]
        self.assertIn(other, orchestrator.live_cards())
        self.assertTrue(until(lambda: (self.board.card(card).get("reply") or "").endswith("start a subagent counter for card " + other), 40))
        # the helper's card is not the turn's: its end is told to the agent as any worker's is, and the answer is
        # posted on the helper's own card (before the fix the report was posted nowhere on it)
        self.assertTrue(until(lambda: len(self.rows(other)) == 2, 120), (self.rows(other), self.notes[-8:]))
        self.assertEqual(len([p for p in self.lines(self.prompts) if "Work you started for card " + other in p["prompt"]]), 1)
        self.assertEqual(len(self.rows(card)), 1, "the turn's card keeps its one reply")
        self.assertTrue(until(lambda: self.workers(lane) == [] and orchestrator.live_cards() == set(), 30),
                        (self.workers(lane), orchestrator.live_cards()))


    def test_a_crash_with_a_subagent_running_hands_the_card_back_telling_it_to_start_the_subagent_again(self):
        import signal
        self.table["gemini"]["env"]["FAKE_AGY_SESSIONS"] = str(self.root / "sessions.json")   # kept across its programs
        lane = self.lane("agy-worker-crash")
        card = self.say(lane, "Count", "start a subagent counter")
        self.assertTrue(until(lambda: self.workers(lane) == [(card, "call_sub1", "counter")], 30), self.notes[-8:])
        client = self.lanes._running[lane].client
        os.killpg(client.pgid, signal.SIGKILL)
        told = lambda: [p["prompt"] for p in self.lines(self.prompts) if "invoke_subagent" in p["prompt"]]
        self.assertTrue(until(told, 60), (self.lines(self.prompts)[-1:], self.notes[-8:]))
        words = told()[0]
        self.assertIn("- counter", words)
        self.assertIn("start a new subagent with invoke_subagent", words)
        self.assertNotIn("SendMessage", words)
        self.assertNotIn("followup_task", words)
        self.assertNotIn("agent ID", words)


class Words(unittest.TestCase):
    def test_the_message_about_cut_off_workers_names_a_gemini_worker_alone_and_has_it_started_again(self):
        import cards
        workers = [{"name": "counter", "id": "call_A"}, {"name": "reader"}]
        for text in (cards.workers_cut_off_text("c1", workers, "gemini"), cards.workers_paragraph(workers, "gemini")):
            self.assertIn("- counter\n- reader", text)
            self.assertIn("start a new subagent with invoke_subagent on the same job", text)
            self.assertNotIn("call_A", text)
            for other in ("SendMessage", "followup_task", "agent ID", "path"):
                self.assertNotIn(other, text)
        self.assertIn("the workers you started for it", cards.workers_cut_off_text("c1", [], "gemini"))

    def test_claude_and_codex_words_are_as_they_were(self):
        import cards
        workers = [{"name": "counter", "id": "agent-1", "path": "/root/counter"}]
        self.assertIn("- counter (agent ID agent-1)", cards.workers_cut_off_text("c1", workers, "claude"))
        self.assertIn("SendMessage", cards.workers_cut_off_text("c1", workers, "claude"))
        self.assertIn("- counter (path /root/counter)", cards.workers_cut_off_text("c1", workers, "codex"))
        self.assertIn("followup_task", cards.workers_cut_off_text("c1", workers, "codex"))


class Entry(unittest.TestCase):
    def test_the_table_names_the_call_only_for_gemini(self):
        self.assertEqual(agents.KNOWN["gemini"]["subagent_call"], "invoke_subagent")
        self.assertFalse([name for name, entry in agents.KNOWN.items() if name != "gemini" and "subagent_call" in entry])

    def test_gemini_stays_hidden(self):
        self.assertNotIn("gemini", agents.CHOICE)


if __name__ == "__main__":
    unittest.main()
