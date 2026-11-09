"""Agents on a paired server: the board names a server's wanted lanes to that
server's operator alone, and the operator there starts each project's agent
through the agent door, with a key of its own for each lane, on the Node it
downloaded and no other, by the same rules as on the Mac.

The board's side, driven through the board's own application and the door's
gate in this process (server.py is loaded, never run):

  wanted    a card waiting on a server's project makes its lane wanted for that
            server alone, trusted by the board's record kept for that server and
            never by Claude Code's record on the Mac; never for this Mac
  gate      an operator of version AGENTS_VERSION or later is answered with its
            server's wanted lanes; an older one, or one that sends no version, is
            never sent wanted, and shows as one to pair again (outdated) in the
            servers' list and in the pages' reading
  keys      the operator's join gives a key marked as its own and bound to the
            pairing: its /wait counts as the operator's and never as an agent's
            in a terminal, and pairing the server again ends it; the operator's
            join takes a claim handed to an operator's listen, and keeps away
            from an agent in a terminal; an agent's own join keeps the old rule
  claim     a /wait through the door that names its claim's receipt keeps the
            claim past the board's 15 minutes, as on the Mac
  cards     the lane's own cards through the door in /state's shape, nothing of
            another lane, with /state itself still refused; /release lets the
            lane's own claim go and no other lane's

The operator's side, with no board:

  node      on a server a start finds only the stamped Node it downloaded:
            none, one that does not run, a download that failed, each in the
            server's own words (drafts), never the Mac's brew line, and choose
            passes the same rule on
  words     a start's refusal names the server, and a sign-in's fix says to log in
            there; a start refused for want of Node starts the downloads again
  wiring    the server's lanes go through the door, on the operator folder's Node,
            with no limits file; pairing again keeps the record of the agents but
            not the lanes' keys; forgetting removes the keys; magic.py finds the
            operator's lane keys

End to end, against a scratch copy of the board with its agent door on loopback,
a relay standing in for the tailnet that can drop, a scratch home for the server,
and that server's operator in a thread of this test with a scripted agent
(fixtures/fake_acp_agent.py) on a stamped stand-in for the downloaded Node, a
failing node first on PATH:

  card      a waiting card starts the server's agent in the project's folder, on
            the operator folder's Node, with the operator's mark and its lane,
            on the defaults (Opus, auto, xhigh), told what it is; the card is
            answered; the lane's key is kept for the account alone; the next card
            starts nothing new and is answered at once
  inspect   onboard.py's inspect, for an agent the operator started, names the
            operator's own key file for the lane and joins nothing
  drop      the relay drops: what is sent meanwhile is answered once it is back
  request   a step that needs the person's OK is asked on the card as numbered
            text, and the number picks it
  trust     a card on a project whose folder the board does not trust starts no
            agent and gets nothing posted

Nothing here runs the person's claude, codex or node, touches ~/.claude, ~/.codex
or ~/.facilitator, or reaches the internet.

    python3 -B -m unittest tests/test_operator_server.py -v
"""

import asyncio
import hashlib
import importlib.util
import json
import os
import shutil
import socket
import stat
import subprocess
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
APP = HERE.parent
CLONE = APP.parent
OPERATOR = APP / "agent_operator"
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(APP))
sys.path.insert(0, str(OPERATOR))

import agent_operator  # noqa: E402
import agents  # noqa: E402
import cards  # noqa: E402
import door  # noqa: E402
import fetch  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import pair  # noqa: E402

LOGS = Path(tempfile.mkdtemp(prefix="operator-server-logs-"))
FAKE = str(HERE / "fixtures" / "fake_acp_agent.py")
NO_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))
MINUTE = 60.0


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_operator_server", APP / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def until(check, seconds=20.0):
    ends = time.monotonic() + seconds
    while time.monotonic() < ends:
        found = check()
        if found:
            return found
        time.sleep(0.2)
    return None


def board_scope(method, path, query="", headers=None):
    head = {"host": "127.0.0.1:%d" % S.PORT, **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


PAGE_WRITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
              "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141", "origin": "http://127.0.0.1:%d" % S.PORT}


def door_scope(method, path, query="", key=None):
    head = [(b"host", b"100.101.102.103:8870")]
    if key is not None:
        head.append((b"authorization", b"Bearer " + key.encode()))
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("100.101.102.104", 50000),
            "server": operator_link.SERVER_MARK, "root_path": "", "headers": head}


async def through(app, method, path, query="", key=None, body=b"", until_set=None, page=False):
    """One request through the agent door, or with page as the board's own page
    on its own port: (status, answer)."""
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until_set is not None:
            await until_set.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(board_scope(method, path, query, PAGE_WRITE) if page else door_scope(method, path, query, key),
              receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


# ---- the board's side ---------------------------------------------------------------------

class Board(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-server-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "servers", "items": [
            {"id": "m1", "bucket": "meta", "title": "On the server", "owner": "demo"},
            {"id": "m2", "bucket": "meta", "title": "On the other", "owner": "crops"},
            {"id": "m3", "bucket": "meta", "title": "On this Mac", "owner": "mine"},
            {"id": "m4", "bucket": "meta", "title": "Another on the server", "owner": "demo"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.autostart = mock.patch.object(S, "AUTOSTART", True, create=True)    # a premain board's switch
        self.autostart.start()
        self.start = S._lane_start
        S._lane_start = self.now - 60 * MINUTE
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._terminal_heard, S._typed_at):
            kept.clear()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "Demo", "dir": "/home/you/demo", "server": "lab"},
                                {"id": "crops", "name": "Crops", "dir": "/home/you/crops", "server": "farm"},
                                {"id": "mine", "name": "Mine", "dir": "/Users/you/mine"}]
        for ow in ("demo", "crops", "mine"):
            S._register_owner(ow)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(ow, empty)
        for ow in S.OWNERS:
            S._waiters[ow] = 0
            S._last_wait[ow] = 0.0
        S._state["autostart_since"] = time.time() - 60
        S._state["listeners"], S._state["ever_listened"] = {}, {}
        S._trust("lab", "/home/you/demo", "accepted")
        S._trust("", "/Users/you/mine", "accepted")
        S._save()
        self.data = self.dir / "data"
        self.data.mkdir()
        self.server_key, self.farm_key = operator_link.new_key(), operator_link.new_key()
        operator_link.Store(self.data).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(self.server_key)},
            {"id": "farm", "name": "farm", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(self.farm_key)}])
        self.remote_was = S._remote
        S._remote = operator_link.Remote(self.data, CLONE)
        S._remote.reload()
        self.app = S.build_app()
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def tearDown(self):
        S._remote.stop()
        S._remote = self.remote_was
        self.autostart.stop()
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._terminal_heard, S._typed_at):
            kept.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_(self, coro):
        return asyncio.run(coro)

    def say(self, box, words=b"what do you think"):
        status, said = self.run_(through(self.app, "POST", "/send", "box=" + box, body=words, page=True))
        self.assertEqual(status, 200, said)
        S._typed_at.clear()     # past the person's typing hold

    def poll(self, key, version, hold="0"):
        body = json.dumps({"answers": [], **({"version": version} if version is not None else {})}).encode()
        return self.run_(through(self.gate, "POST", "/remote/link", "hold=" + hold, key=key, body=body))

    def join(self, body, key=None):
        return self.run_(through(self.gate, "POST", "/remote/join", key=key or self.server_key,
                                 body=json.dumps(body).encode()))

    def listen(self, key, lane="demo", keep=None):
        """One listen call through the door that answers at once; its connection
        is held open, as a listener's is, so the board does not take it for gone."""
        query = "owner=%s&timeout=0&agent=opus" % lane + ("&keep=" + keep if keep else "")

        async def listen():
            return await through(self.gate, "GET", "/wait", query, key=key, until_set=asyncio.Event())
        return self.run_(listen())

    # -- wanted
    def test_a_card_on_a_servers_project_is_wanted_for_that_server_alone(self):
        self.say("m1")
        self.say("m2")
        self.say("m3")
        with S._lock:
            lab, farm, mac = S._wanted_lanes("lab"), S._wanted_lanes("farm"), S._wanted_lanes()
        self.assertEqual([(w["lane"], w["folder"], w["project"], w["trusted"]) for w in lab],
                         [("demo", "/home/you/demo", "Demo", True)])
        # the other server's project is its own, and not trusted for it: only lab's record says so
        self.assertEqual([(w["lane"], w["trusted"]) for w in farm], [("crops", False)])
        self.assertEqual([w["lane"] for w in mac], ["mine"])
        # Claude Code's record on this Mac is never asked about a folder on a server
        with mock.patch.object(S, "_claude_trusts", side_effect=AssertionError("asked about a server's folder")):
            self.assertEqual([w["trusted"] for w in S._wanted_now("farm")], [False])

    def test_a_lane_held_or_with_a_terminal_agent_is_not_wanted(self):
        self.say("m1")
        S._state["busy"]["demo"] = "m4"
        with S._lock:
            self.assertEqual(S._wanted_lanes("lab"), [])
        S._state["busy"]["demo"] = None
        S._terminal_seen("demo")
        with S._lock:
            self.assertEqual(S._wanted_lanes("lab"), [])

    # -- gate
    def test_only_an_operator_that_starts_agents_is_sent_wanted(self):
        self.say("m1")
        for version in (None, "15", "16", "x17", "1.7"):
            with self.subTest(version=version):
                status, said = self.poll(self.server_key, version)
                self.assertEqual(status, 200, said)
                self.assertNotIn("wanted", said)
                self.assertTrue(S._remote.status()["lab"]["outdated"])
                listed = next(s for s in S._remote.listing() if s["id"] == "lab")
                self.assertTrue(listed["outdated"])
        status, said = self.poll(self.server_key, str(operator_link.AGENTS_VERSION))
        self.assertEqual([w["lane"] for w in said["wanted"]], ["demo"])
        self.assertNotIn("outdated", S._remote.status()["lab"])
        self.assertFalse(next(s for s in S._remote.listing() if s["id"] == "lab")["outdated"])
        # the other server's operator is sent its own lanes, never lab's
        status, said = self.poll(self.farm_key, "18")
        self.assertEqual([w["lane"] for w in said["wanted"]], [])
        # both heard just now, and both start agents: the board looks for their wanted lanes
        self.assertEqual(S._remote.agents_on(), ["farm", "lab"])

    def test_a_server_not_heard_since_the_board_started_is_not_called_outdated(self):
        self.assertNotIn("outdated", S._remote.status()["lab"])
        self.assertFalse(next(s for s in S._remote.listing() if s["id"] == "lab")["outdated"])

    # -- keys
    def test_the_operators_key_is_its_own_and_counts_as_the_operators(self):
        status, said = self.join({"board": "demo", "operator": True})
        self.assertEqual((status, said["status"], said["owner"]), (200, "ready", "demo"))
        entry = json.loads((self.data / "remote" / "keys.json").read_text())["lanes"]["demo"]
        self.assertEqual((entry["by"], entry["pairing"]), ("operator", operator_link.digest(self.server_key)))
        self.assertNotIn(said["key"], json.dumps(entry))
        self.assertEqual(S._remote.lane_entry(said["key"]), ("demo", "lab", True))
        self.assertEqual(self.listen(said["key"]), (200, {"idle": True}))
        self.assertEqual(S._state["listeners"]["demo"], "operator")
        with S._lock:
            self.assertFalse(S._terminal_on_lane("demo"))
        # an agent's own join, from a terminal there, keeps the old rule and is one in a terminal
        S._last_wait["demo"] = 0.0
        status, mine = self.join({"board": "demo"})
        self.assertEqual(mine["status"], "ready")
        self.assertEqual(S._remote.lane_entry(mine["key"]), ("demo", "lab", False))
        self.assertIsNone(S._remote.lane_entry(said["key"]), "the operator's key outlived a newer join")
        self.assertEqual(self.listen(mine["key"]), (200, {"idle": True}))
        self.assertEqual(S._state["listeners"]["demo"], "terminal")
        with S._lock:
            self.assertTrue(S._terminal_on_lane("demo"))

    def test_pairing_the_server_again_ends_the_operators_lane_key(self):
        said = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual(self.listen(said["key"])[0], 200)
        code = S._remote.new_code("lab")
        status, paired = S._remote.pair(code, {"home": "/home/you", "top": "/home/you"})
        self.assertEqual((status, paired["server"]), (200, "lab"))
        self.assertIsNone(S._remote.lane_entry(said["key"]))
        self.assertEqual(self.listen(said["key"]), (401, {"error": "this key is not known: join again"}))
        # the operator joins again with the new server key, and works the lane with the new lane key
        again = self.join({"board": "demo", "operator": True}, key=paired["key"])[1]
        self.assertEqual(again["status"], "ready")
        self.assertEqual(self.listen(again["key"])[0], 200)

    def test_the_operators_join_takes_its_own_claim_and_keeps_away_from_a_terminal(self):
        # a claim handed to an operator's listen: its own, from before a restart or a pairing again
        S._state["busy"]["demo"] = "m1"
        S._state["ack"]["demo"] = {"box": "m1", "token": "t1", "ts": time.time(), "confirmed": True, "by": "operator"}
        S._last_wait["demo"] = time.time()
        self.assertEqual(self.join({"board": "demo"})[1]["status"], "claim_held")
        self.assertEqual(self.join({"board": "demo", "operator": True})[1]["status"], "ready")
        # one handed to an agent in a terminal is that agent's
        S._state["ack"]["demo"] = {"box": "m1", "token": "t1", "ts": time.time(), "confirmed": True}
        said = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual((said["status"], said["box"]), ("claim_held", "m1"))
        self.assertNotIn("key", said)
        S._state["busy"]["demo"], S._state["ack"]["demo"] = None, None
        S._terminal_seen("demo")
        said = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual(said["status"], "listener_present")
        self.assertNotIn("key", said)
        # and it joins only its own server's lanes
        self.assertEqual(self.join({"board": "crops", "operator": True})[1]["status"], "project_unknown")

    # -- claim
    def test_a_listen_through_the_door_that_names_its_claim_keeps_it(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1")
        status, claim = self.listen(key)
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, _ = self.run_(through(self.gate, "POST", "/ack", "owner=demo&token=" + claim["ack"], key=key))
        self.assertEqual(status, 200)
        S._state["busy_ts"]["demo"] = time.time() - 16 * MINUTE     # the turn has run 16 minutes
        self.assertEqual(self.listen(key, keep=claim["ack"]), (200, {"idle": True}))
        self.now += S.LISTENER_TOUCH - 1
        with S._lock:
            S._wait_poll("mine")        # the steal-back, as any listen call makes it
        self.assertEqual(S._state["busy"]["demo"], "m1", "the claim the operator's listen named was taken back")
        self.now += 2
        with S._lock:
            S._wait_poll("mine")
        self.assertIsNone(S._state["busy"]["demo"])
        # taken back from the operator's listen: no agent in a terminal counted on the lane
        with S._lock:
            self.assertFalse(S._terminal_on_lane("demo"))

    # -- cards
    def test_the_lanes_own_cards_through_the_door_and_nothing_of_another(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1", b"the person's words")
        S._state["busy"]["demo"] = "m4"
        S._state["ack"]["demo"] = {"box": "m4", "token": "t4", "ts": time.time(), "confirmed": True, "by": "operator"}
        status, said = self.run_(through(self.gate, "GET", "/remote/cards", key=key))
        self.assertEqual(status, 200, said)
        self.assertEqual(said["busy"], {"demo": "m4"})
        self.assertEqual(sorted(b["id"] for b in said["boxes"]), ["m1", "m4"])
        for box in said["boxes"]:
            self.assertLessEqual(set(box), set(S.LANE_CARD_FIELDS))
        self.assertEqual(next(b for b in said["boxes"] if b["id"] == "m1")["pendingTexts"], ["the person's words"])
        self.assertEqual(self.run_(through(self.gate, "GET", "/state", key=key))[0], 403)
        # the door's reading stands in for /state on the operator's own calls
        api = door.Door("http://board", Path("/nowhere"), self.dir).board("demo")
        self.assertEqual(door.READINGS[("GET", "/state")], "/remote/cards")
        self.assertIsInstance(api, cards.Board)

    def test_release_through_the_door_lets_its_own_lanes_claim_go_only(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1")
        claim = self.listen(key)[1]
        self.run_(through(self.gate, "POST", "/ack", "owner=demo&token=" + claim["ack"], key=key))
        self.assertEqual(self.run_(through(self.gate, "POST", "/release", "box=m3", key=key))[0], 403)
        status, said = self.run_(through(self.gate, "POST", "/release", "box=m1&claim=" + claim["ack"], key=key))
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertIsNone(S._state["busy"]["demo"])
        with S._lock:
            self.assertFalse(S._terminal_on_lane("demo"))

    def test_the_lanes_operator_holds_it_while_its_agent_is_off(self):
        self.poll(self.server_key, str(operator_link.AGENTS_VERSION), hold="0")
        S._state["listeners"]["demo"] = "operator"
        with S._remote._lock:
            S._remote.channels["lab"].seen = time.time() - 2 * operator_link.GRACE     # its poll ended a while ago
        with S._lock:
            self.assertFalse(S._operator_holds("demo", False), "the server is not connected now")

        async def held():
            stays = asyncio.Event()
            body = json.dumps({"answers": [], "version": str(operator_link.AGENTS_VERSION)}).encode()
            polling = asyncio.ensure_future(through(self.gate, "POST", "/remote/link", "hold=5", key=self.server_key,
                                                    body=body, until_set=stays))
            while not S._remote.is_up("lab"):
                await asyncio.sleep(0.01)
            with S._lock:
                on = S._operator_holds("demo", False), S._operator_holds("mine", False)
            stays.set()
            S._remote.nudge("lab")
            await polling
            return on

        self.assertEqual(self.run_(held()), (True, False))


# ---- the operator's side ------------------------------------------------------------------

def stamped_node(operator, script):
    """A stand-in for the Node a server downloaded, in operator/node/v<version>, with the
    stamp of this machine's pinned tarball: script is its bin/node."""
    version, sums = fetch.node_pin()
    folder = fetch.node_folder(operator, version)
    (folder / "bin").mkdir(parents=True, exist_ok=True)
    program = folder / "bin" / "node"
    program.write_text(script)
    program.chmod(0o755)
    (folder / fetch.NODE_STAMP).write_text(sums["%s-%s" % fetch.this_machine()] + "\n")
    return program


TABLE_ENTRY = {k: v for k, v in agents.KNOWN["claude"].items()
               if k not in ("package", "program", "claude_code", "env")}


class Operator(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-server-op-")).resolve()
        self.top = self.dir / ".facilitator"
        self.folder = self.top / "operator"
        self.folder.mkdir(parents=True)
        self.rec = {"server": "lab", "name": "lab", "board": "http://127.0.0.1:9", "home": str(self.top)}
        self.table = {"claude": {**TABLE_ENTRY, "program": FAKE}}
        patch = mock.patch.object(agent_operator, "HERE", self.folder)
        patch.start()
        self.addCleanup(patch.stop)

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- node
    def test_a_server_finds_only_its_own_node_and_says_so_in_its_own_words(self):
        bin_dir = self.dir / "bin"
        bin_dir.mkdir()
        marker = self.dir / "path-node-ran"
        (bin_dir / "node").write_text("#!/bin/sh\ntouch %s\necho v22.99.0\n" % marker)
        (bin_dir / "node").chmod(0o755)
        env = {**os.environ, "PATH": str(bin_dir) + os.pathsep + os.environ.get("PATH", ""),
               "FACILITATOR_NODE": str(bin_dir / "node")}
        with self.assertRaises(agents.AgentUnavailable) as none:
            agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder)
        self.assertEqual((str(none.exception), none.exception.kind), (agents.NODE_NOT_DOWNLOADED, "node"))
        with self.assertRaises(agents.AgentUnavailable) as chose:
            agents.choose({**self.table, "codex": {**self.table["claude"], "label": "Codex"}}, environ=env,
                          folder=self.folder, node_from=self.folder)
        self.assertEqual(str(chose.exception), agents.NODE_NOT_DOWNLOADED)
        self.assertNotIn("brew", str(chose.exception))
        stamped_node(self.folder, "#!/bin/sh\nexit 1\n")
        with self.assertRaises(agents.AgentUnavailable) as broken:
            agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder)
        self.assertEqual(str(broken.exception), agents.NODE_DOES_NOT_RUN % ("this server", "it did not say its version",
                                                                            "this server"))
        self.assertEqual(agents.server_words(str(broken.exception), "lab"),
                         "The Node 22 Facilitator downloaded on lab does not run there (it did not say its version), "
                         "so no agent can start on lab.")
        node = stamped_node(self.folder, "#!/bin/sh\necho v22.23.4\n")
        argv, _, _ = agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder)
        self.assertEqual(argv, [str(node), FAKE])
        self.assertEqual(agents.choose(self.table, environ=env, folder=self.folder, node_from=self.folder), "claude")
        self.assertFalse(marker.exists(), "a node of the server's own was run")

    def test_a_refusal_names_the_server_and_a_missing_node_downloads_again(self):
        fetched = []
        mine = lanes.Lanes(self.folder, None, None, table=self.table, door=door.Door("http://127.0.0.1:9",
                           self.top / "server.key", self.folder), node_from=self.folder, machine="lab",
                           node_failed=lambda: "the Node download did not match its pinned SHA-256, so it was deleted",
                           fetch=lambda: fetched.append(1) or True)
        out = mine._on_server(lanes.Refusal(agents.NODE_NOT_DOWNLOADED, "node"))
        self.assertEqual(str(out), "Node 22 could not be downloaded on lab: the Node download did not match its pinned "
                                   "SHA-256, so it was deleted.")
        self.assertTrue(out.again)
        self.assertEqual(fetched, [1])
        signed = mine._on_server(lanes.Refusal("Claude Code is not signed in on this machine. Sign in with a Claude "
                                               "plan: run claude auth login.", "sign-in"))
        self.assertEqual(str(signed), "Claude Code is not signed in on lab. Log in to lab and sign in there with a "
                                      "Claude plan: run claude auth login.")
        self.assertFalse(getattr(signed, "again", False))
        codex = mine._on_server(lanes.Refusal("Codex is not signed in on this machine. Sign in with ChatGPT: run codex "
                                              "login.", "sign-in"))
        self.assertEqual(str(codex), "Codex is not signed in on lab. Log in to lab and sign in there with ChatGPT: run "
                                     "codex login.")
        self.assertEqual(fetched, [1])
        # on the Mac nothing changes
        mac = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.folder / "agent.key", table=self.table)
        same = lanes.Refusal("Claude Code is not signed in on this machine.", "sign-in")
        self.assertIs(mac._on_server(same), same)

    # -- wiring
    def test_the_servers_lanes_go_through_the_door_on_its_own_node(self):
        (self.top / "server.key").write_text("k" * 43 + "\n")
        mine = agent_operator.server_lanes(self.rec)
        self.assertIsInstance(mine.door, door.Door)
        self.assertEqual((mine.door.base, mine.door.room), ("http://127.0.0.1:9", self.folder / "lanes"))
        self.assertEqual((mine.node_from, mine.machine, mine.limits_file, mine.need_host),
                         (str(self.folder), "lab", None, False))
        self.assertEqual(mine.folder, self.folder)
        self.assertEqual(mine.wait_seconds, lanes.DOOR_WAIT_SECONDS)
        self.assertEqual(mine.lane_env("demo"), {door.LANE_ENV: "demo"})
        self.assertIsInstance(mine.board_for("demo"), door.DoorBoard)
        mac = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.folder / "agent.key")
        self.assertEqual(mac.lane_env("demo"), {})
        self.assertNotIsInstance(mac.board_for("demo"), door.DoorBoard)

    def test_the_door_joins_once_and_again_when_its_key_is_refused(self):
        (self.top / "server.key").write_text("server-key-" + "s" * 32 + "\n")
        keys = iter(["a" * 43, "b" * 43])
        joins, calls = [], []

        def post(url, key, body, seconds):
            joins.append((url, key, body))
            return 200, {"status": "ready", "owner": "demo", "server": "lab", "key": next(keys), "name": "Ada Lovelace"}

        def call(self_, method, route, query=None, body=None, timeout=30):
            calls.append((route, self_._key()))
            return (401, None) if len(calls) == 2 else (200, {"ok": True})

        gate = door.Door("http://100.64.0.1:8870", self.top / "server.key", self.folder)
        with mock.patch.object(door, "post", post), mock.patch.object(cards.Board, "call", call):
            api = gate.board("demo")
            self.assertEqual(api.call("GET", "/state"), (200, {"ok": True}))
            self.assertEqual(api.call("POST", "/reply", {"box": "m1"}), (200, {"ok": True}))
        self.assertEqual(joins, [("http://100.64.0.1:8870/remote/join", "server-key-" + "s" * 32,
                                  {"board": "demo", "operator": True})] * 2)
        self.assertEqual(calls, [("/remote/cards", "a" * 43), ("/reply", "a" * 43), ("/reply", "b" * 43)])
        room = self.folder / "lanes"
        self.assertEqual(stat.S_IMODE(room.stat().st_mode), 0o700)
        for name in ("demo.key", "demo.curl", "demo.json"):
            self.assertEqual(stat.S_IMODE((room / name).stat().st_mode), 0o600, name)
        self.assertEqual((room / "demo.key").read_text().strip(), "b" * 43)
        self.assertIn('connect-to = "::100.64.0.1:8870"', (room / "demo.curl").read_text())
        self.assertIn('noproxy = "*"', (room / "demo.curl").read_text())
        self.assertEqual(json.loads((room / "demo.json").read_text()), {"name": "Ada"})

    def test_a_lane_a_terminal_agent_holds_gives_no_key_and_the_listen_stands_down(self):
        (self.top / "server.key").write_text("server-key\n")
        gate = door.Door("http://100.64.0.1:8870", self.top / "server.key", self.folder)
        with mock.patch.object(door, "post", lambda *a: (200, {"status": "listener_present", "owner": "demo"})):
            with self.assertRaises(cards.TerminalOnLane):
                cards.take_card(gate.board("demo"), "demo", "opus", 1)
            with self.assertRaises(cards.BoardError):
                cards.holding(gate.board("demo"), "demo")
        with mock.patch.object(door, "post", lambda *a: (401, {"error": "no"})):
            with self.assertRaises(cards.BoardError):
                gate.join("demo")
        self.assertFalse((self.folder / "lanes").exists())
        for bad in ("", "../x", "A"):
            with self.assertRaises(cards.BoardError):
                gate.join(bad)

    def test_pairing_again_keeps_the_record_and_drops_the_lanes_keys(self):
        held, fresh = self.dir / "held", self.dir / "fresh"
        (held / "lanes").mkdir(parents=True)
        (held / "lanes" / "demo.key").write_text("old\n")
        (held / "agents.json").write_text('{"version": 1, "agents": []}\n')
        fresh.mkdir()
        pair.keep_installed(held, fresh)
        self.assertEqual((fresh / "agents.json").read_text(), '{"version": 1, "agents": []}\n')
        self.assertFalse((fresh / "lanes").exists())

    def test_forgetting_removes_the_lanes_keys(self):
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        (self.folder / "lanes").mkdir()
        (self.folder / "lanes" / "demo.key").write_text("x\n")
        agent_operator.remove_downloads(self.folder)
        self.assertFalse((self.folder / "lanes").exists())

    def test_magic_finds_the_operators_lane_keys(self):
        spec = importlib.util.spec_from_file_location("magic_for_servers", CLONE / ".agents" / "skills" / "facilitator"
                                                      / "scripts" / "magic.py")
        magic = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(magic)
        (self.top / "agents").mkdir()
        (self.top / "agents" / "notes.key").write_text("joined-key\n")
        (self.folder / "lanes").mkdir()
        (self.folder / "lanes" / "demo.key").write_text("operator-key\n")
        self.assertEqual(magic.lane_keys({"home": str(self.top)}), ["joined-key", "operator-key"])


# ---- end to end -----------------------------------------------------------------------------

def free_port(*avoid):
    while True:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port not in avoid and port + 1 not in avoid and port not in (8877, 8878, 8870):
            with socket.socket() as s:
                try:
                    s.bind(("127.0.0.1", port + 1))
                except OSError:
                    continue
            return port


class Relay:
    """A stand-in tailnet between the server's side and the door, which can drop
    everything it holds and every new connection, as a tailnet that went away."""

    def __init__(self, target):
        self.target = target
        self.listener = socket.socket()
        self.listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(64)
        self.port = self.listener.getsockname()[1]
        self.up = True
        self.held = []
        self.lock = threading.Lock()
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                near, _ = self.listener.accept()
            except OSError:
                return
            if not self.up:
                near.close()
                continue
            try:
                far = socket.create_connection(("127.0.0.1", self.target), timeout=5)
                far.settimeout(None)
            except OSError:
                near.close()
                continue
            with self.lock:
                self.held += [near, far]
            for a, b in ((near, far), (far, near)):
                threading.Thread(target=self._pump, args=(a, b), daemon=True).start()

    def _pump(self, a, b):
        try:
            while True:
                data = a.recv(65536)
                if not data:
                    break
                b.sendall(data)
        except OSError:
            pass
        for s in (a, b):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def drop(self):
        self.up = False
        with self.lock:
            held, self.held = self.held, []
        for s in held:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            s.close()

    def restore(self):
        self.up = True

    def close(self):
        self.drop()
        self.listener.close()


class EndToEnd(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(tempfile.mkdtemp(prefix="os-", dir="/tmp")).resolve()
        outer = cls.root / "board"
        shutil.copytree(APP, outer / "app", ignore=shutil.ignore_patterns("tests", "__pycache__", "node_modules"))
        shutil.copytree(CLONE / ".agents", outer / ".agents", ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(CLONE / "docs", outer / "docs")
        data = outer / "data"
        data.mkdir(mode=0o700)
        cls.port = free_port()
        cls.door = free_port(cls.port, cls.port + 1)
        (data / "run.config.json").write_text(json.dumps({"port": cls.port, "lanes": []}))
        (data / "seed.json").write_text(json.dumps({"title": "server agents", "items": []}))
        (cls.root / "mac-home").mkdir()
        cls.logs = cls.root / "logs"
        cls.data = data
        env = {**os.environ, "HOME": str(cls.root / "mac-home"), "FACILITATOR_TEST_PORT": str(cls.port),
               "FACILITATOR_TEST_AGENT_PORT": str(cls.door), "FACILITATOR_LOG_DIR": str(cls.logs),
               "PYTHONDONTWRITEBYTECODE": "1", "FACILITATOR_TEST_NO_DOWNLOADS": "1",
               "FACILITATOR_TEST_AUTOSTART": "1"}
        cls.board = subprocess.Popen([sys.executable, "-B", str(outer / "app" / "server.py")], cwd=outer / "app",
                                     env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        cls.patches = []
        try:
            if not until(lambda: cls.call("GET", "/state")[0] == 200, 20):
                raise AssertionError("the board did not start: " + cls.board.stderr.read().decode()[-2000:])
            cls.relay = Relay(cls.door)
            cls.door_url = "http://127.0.0.1:%d" % cls.relay.port
            # the server: a home of its own, paired as pair.py pairs it, with its operator's folder
            cls.home = cls.root / "server"
            for name in ("demo", "talk", "asks", "doubt"):
                (cls.home / name).mkdir(parents=True)
            cls.top = cls.home / ".facilitator"
            cls.folder = cls.top / "operator"
            (cls.folder / "agents").mkdir(parents=True)
            status, made = cls.call("POST", "/remote/pair/new?name=lab", b"")
            assert status == 200, made
            status, paired = cls.door_call("POST", "/remote/pair", made["code"],
                                           {"host": "x", "home": str(cls.home), "top": str(cls.home)})
            assert status == 200, paired
            (cls.top / "server.key").write_text(paired["key"] + "\n")
            (cls.folder / "agents" / "chosen.json").write_text(json.dumps({"claude": True, "codex": False}))
            cls.node_log = cls.root / "node-ran.log"
            stamped_node(cls.folder, '#!/bin/sh\nif [ "$1" = "--version" ]; then echo v22.23.4; exit 0; fi\n'
                                     'echo "$@" >> %s\nexec %s "$@"\n' % (cls.node_log, sys.executable))
            # the skill, as pairing puts it, for inspect
            skill = cls.top / "skill"
            shutil.copytree(CLONE / ".agents", skill / ".agents", ignore=shutil.ignore_patterns("__pycache__"))
            (skill / "app").mkdir()
            shutil.copy(APP / "RUNBOOK.md", skill / "app" / "RUNBOOK.md")
            cls.rec = {"server": "lab", "name": "lab", "board": cls.door_url, "home": str(cls.top)}
            (skill / "remote.json").write_text(json.dumps(cls.rec))
            # a node first on PATH that says when it runs: none may
            cls.path_bin = cls.root / "path-bin"
            cls.path_bin.mkdir()
            cls.path_node = cls.root / "path-node-ran"
            (cls.path_bin / "node").write_text("#!/bin/sh\ntouch %s\nexit 97\n" % cls.path_node)
            (cls.path_bin / "node").chmod(0o755)
            cls.patches = [mock.patch.dict(os.environ, {"HOME": str(cls.home), "FACILITATOR_TEST_NO_DOWNLOADS": "1",
                                                        "PATH": str(cls.path_bin) + os.pathsep + os.environ["PATH"]}),
                           mock.patch.object(agent_operator, "HERE", cls.folder)]
            for p in cls.patches:
                p.start()
            cls.prompts = cls.root / "prompts.log"
            cls.env_file = cls.root / "env.json"
            cls.lanes = agent_operator.server_lanes(cls.rec)
            cls.lanes.table = {"claude": {**TABLE_ENTRY, "program": FAKE,
                                          "env": {"FAKE_ACP_PROMPTS": str(cls.prompts),
                                                  "FAKE_ACP_ENV_FILE": str(cls.env_file),
                                                  "FAKE_ACP_PERMISSION": "both"}}}
            cls.stopping = threading.Event()
            cls.thread = threading.Thread(target=agent_operator.run, args=(cls.rec, cls.lanes, cls.stopping),
                                          daemon=True)
            cls.thread.start()
            assert until(cls.online, 30), "the server's operator did not connect"
        except BaseException:
            cls.tearDownClass()
            raise

    @classmethod
    def tearDownClass(cls):
        if getattr(cls, "stopping", None) is not None:
            cls.stopping.set()
            cls.thread.join(40)
        for p in reversed(cls.patches):
            p.stop()
        if getattr(cls, "relay", None) is not None:
            cls.relay.close()
        cls.board.terminate()
        try:
            cls.board.wait(timeout=10)
        except subprocess.TimeoutExpired:
            cls.board.kill()
        cls.board.stderr.close()
        shutil.rmtree(cls.root, ignore_errors=True)

    # -- calls
    @classmethod
    def call(cls, method, route, body=None, page=False):
        headers = {"Origin": "http://127.0.0.1:%d" % cls.port, "Sec-Fetch-Site": "same-origin"} if page else {}
        request = urllib.request.Request("http://127.0.0.1:%d%s" % (cls.port, route), method=method, headers=headers,
                                         data=body.encode() if isinstance(body, str) else body)
        try:
            with NO_PROXY.open(request, timeout=60) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, json.load(refused)
        except (OSError, ValueError):
            return None, None

    @classmethod
    def door_call(cls, method, route, key, body):
        request = urllib.request.Request(cls.door_url + route, method=method, data=json.dumps(body).encode(),
                                         headers={"Authorization": "Bearer " + key,
                                                  "Content-Type": "application/json"})
        try:
            with NO_PROXY.open(request, timeout=30) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, json.load(refused)

    @classmethod
    def online(cls, want=True):
        _, said = cls.call("GET", "/remote/servers")
        hit = [s for s in (said or {}).get("servers", []) if s["id"] == "lab"]
        return bool(hit) and hit[0]["up"] == want

    def project(self, name, trusted=True):
        folder = str(self.home / name)
        if trusted:
            status, said = self.call("POST", "/trust?machine=lab", folder, page=True)
            self.assertEqual(status, 200, said)
        status, made = self.call("POST", "/project?name=%s&machine=lab" % name, folder)
        self.assertEqual(status, 200, made)
        return made["id"]

    def card(self, lane, title, words):
        status, made = self.call("POST", "/create?owner=" + lane, title, page=True)
        self.assertEqual(status, 200, made)
        self.say(made["id"], words)
        return made["id"]

    def say(self, card, words):
        status, said = self.call("POST", "/send?box=" + card, words, page=True)
        self.assertEqual(status, 200, said)

    def box(self, card):
        _, st = self.call("GET", "/state")
        return next(b for b in st["boxes"] if b["id"] == card)

    def reply_of(self, card, seconds=60, other_than=None):
        return until(lambda: (lambda r: r if r and r != other_than else None)(self.box(card).get("reply")), seconds)

    def log(self):
        try:
            return (self.top / "operator.log").read_text()
        except OSError:
            return ""

    def prompts_seen(self):
        if not self.prompts.exists():
            return []
        return [json.loads(line)["prompt"] for line in self.prompts.read_text().splitlines()]

    # -- the cases, each on a project of its own
    def test_a_waiting_card_starts_the_servers_agent_which_answers_it(self):
        lane = self.project("demo")
        card = self.card(lane, "First", "hello from the board")
        reply = self.reply_of(card)
        self.assertEqual(reply, "ECHO: hello from the board", self.log())
        self.assertTrue(self.prompts_seen()[0].startswith("You are the Facilitator orchestrator for the project"))
        # on the operator folder's Node, and never a node of the server's own
        self.assertIn(FAKE, self.node_log.read_text())
        self.assertFalse(self.path_node.exists(), "a node on the server's PATH was run")
        started = json.loads(self.env_file.read_text())
        self.assertEqual((started.get("FACILITATOR_OPERATOR_AGENT"), started.get("FACILITATOR_OPERATOR_LANE")),
                         ("1", lane))
        self.assertEqual(started.get("HOME"), str(self.home))
        # the defaults, as on the Mac: Opus, in auto mode, at xhigh, set before the first prompt
        first = json.loads(self.prompts.read_text().splitlines()[0])
        self.assertEqual((first["model"], first["mode"], first["effort"]), ("opus", "auto", "xhigh"))
        entry = next(e for e in json.loads((self.folder / "agents.json").read_text())["agents"] if e["lane"] == lane)
        self.assertEqual((entry["state"], entry["folder"], entry["mode"], entry["effort"]),
                         ("running", str(self.home / "demo"), "auto", "xhigh"))
        self.assertTrue(entry["name"].startswith(lane + "-opus-"))
        # the lane's key, for this account alone, marked as the operator's on the board
        room = self.folder / "lanes"
        self.assertEqual(stat.S_IMODE(room.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((room / (lane + ".key")).stat().st_mode), 0o600)
        key = (room / (lane + ".key")).read_text().strip()
        kept = json.loads((self.data / "remote" / "keys.json").read_text())["lanes"][lane]
        self.assertEqual((kept["by"], kept["hash"]), ("operator", hashlib.sha256(key.encode()).hexdigest()))
        self.assertNotIn(key, self.log())
        self.assertIsNone(self.lanes.limits_file)
        # its next card goes to the same agent, which answers it
        second = self.card(lane, "Second", "and another")
        self.assertEqual(self.reply_of(second, 30), "ECHO: and another", self.log())
        self.assertEqual(self.lanes.running().count(lane), 1)

    def test_inspect_names_the_operators_key_file_and_joins_nothing(self):
        lane = self.project("talk")
        card = self.card(lane, "Talk", "are you there")
        self.assertEqual(self.reply_of(card), "ECHO: are you there", self.log())
        kept = json.loads((self.data / "remote" / "keys.json").read_text())["lanes"][lane]
        script = self.top / "skill" / ".agents" / "skills" / "facilitator" / "scripts" / "onboard.py"
        env = {**os.environ, "FACILITATOR_OPERATOR_AGENT": "1", "FACILITATOR_OPERATOR_LANE": lane}
        run = subprocess.run([sys.executable, "-B", str(script), "inspect"], cwd=self.home / "talk", env=env,
                             capture_output=True, text=True, timeout=60)
        said = json.loads(run.stdout.strip().splitlines()[-1])
        config = self.folder / "lanes" / (lane + ".curl")
        self.assertEqual((said["status"], said["owner"], said["curl"], said["base"], said["remote"]),
                         ("ready", lane, "-K %s" % config, "http://board", True))
        self.assertEqual(json.loads((self.data / "remote" / "keys.json").read_text())["lanes"][lane], kept)
        fresh = subprocess.run(["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "-K", str(config),
                                "http://board/fresh?owner=" + lane], capture_output=True, text=True, timeout=30)
        self.assertEqual(fresh.stdout, "200")

    def test_a_drop_and_back(self):
        lane = self.project("doubt")
        card = self.card(lane, "Before", "before the drop")
        self.assertEqual(self.reply_of(card), "ECHO: before the drop", self.log())
        self.relay.drop()
        try:
            self.assertTrue(until(lambda: self.online(False), 30), "the server did not go offline")
            self.say(card, "sent while it was down")
            time.sleep(3)
        finally:
            self.relay.restore()
        self.assertTrue(until(self.online, 40), "the server's operator did not come back by itself")
        self.assertEqual(self.reply_of(card, 150, other_than="ECHO: before the drop"), "ECHO: sent while it was down",
                         self.log())

    def test_a_request_for_the_persons_ok_goes_round_the_card(self):
        lane = self.project("asks")
        card = self.card(lane, "Asks", "please run something")
        asked = self.reply_of(card)
        self.assertEqual(asked, "Claude Code asks before going on: Run a command\n\n1. Allow\n2. Reject\n\n"
                                "Reply with a number, or write what to do instead.", self.log())
        self.say(card, "1")
        self.assertTrue(self.reply_of(card, 60, other_than=asked).startswith("Picked allow. "), self.log())

    def test_an_untrusted_folder_starts_nothing(self):
        (self.home / "loose").mkdir(exist_ok=True)
        lane = self.project("loose", trusted=False)
        card = self.card(lane, "Untrusted", "start here please")
        self.assertTrue(until(lambda: "did not start an agent (lane %s): the board does not trust" % lane in self.log(),
                              30), self.log())
        time.sleep(2)
        self.assertFalse(self.box(card).get("reply"))
        self.assertNotIn(lane, self.lanes.running())
        self.assertFalse((self.folder / "lanes" / (lane + ".key")).exists())


if __name__ == "__main__":
    unittest.main()
