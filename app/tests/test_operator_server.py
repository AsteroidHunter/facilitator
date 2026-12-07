"""Agents on a paired server: the board names a server's wanted lanes to that
server's operator alone, and the operator there starts each project's agent
through the agent door, with a key of its own for each lane, on the Node it
downloaded and no other, by the same rules as on the Mac.

The board's side, driven through the board's own application and the door's
gate in this process (server.py is loaded, never run):

  wanted    a card waiting on a server's project makes its lane wanted for that
            server alone, trusted by the board's record kept for that server and
            never by Claude Code's record on the Mac; never for this Mac
  gate      an operator of version PROJECT_VERSION or later whose poll proves
            itself is answered with its server's wanted lanes, sealed; an older
            one, one that sends no version, or a poll with the server's key as a
            bearer, is never sent wanted, and shows as one to pair again
            (outdated) in the servers' list and in the pages' reading
  keys      the operator's join proves itself, never with the server's key, and
            gives a key marked as its own and bound to the pairing, whose /wait
            is the operator's; pairing the server again ends it and its
            operator key; the operator's join takes the lane's claim; an
            agent's own join with the server's key is refused, and a lane's key
            that is not the operator's opens nothing
  claim     a /wait through the door that names its claim's receipt keeps the
            claim past the board's 15 minutes, as on the Mac
  cards     the lane's own cards through the door in /state's shape, nothing of
            another lane, with /state itself still refused; /release lets the
            lane's own claim go and no other lane's

The operator's side, with no board:

  node      on a server a start finds only the stamped Node it downloaded:
            none, one that does not run, a download that failed, each in the
            server's own words (drafts), never the words of a node named off a server, and choose
            passes the same rule on
  words     a start's refusal names the server, and a sign-in's fix says to log in
            there and run Facilitator's copy by its path; a start refused for want
            of Node starts the downloads again
  wiring    the server's lanes go through the door, on the operator folder's Node,
            never the Mac app's agent host, with a limits file of its own (the
            operator folder's claude-limits.json, kept from the plan limits the
            server's Claude Code reports, for the stops at 98 and 99 percent);
            pairing again keeps the record of the agents but not the lanes'
            keys; forgetting
            ends the agents first and then removes the keys and downloads;
            magic.py finds the operator's lane keys
  seal      an answer at the board's address with no seal, a seal made with
            another key, or a sealed answer sent again, wanted lanes and a
            forgetting among them, does nothing, and no request carries a key
            of the server's

End to end, against a scratch copy of the board with its agent door on loopback,
a relay standing in for the tailnet that can drop, a scratch home for the server,
and that server's operator in a thread of this test with a scripted agent
(fixtures/fake_acp_agent.py) on a stamped stand-in for the downloaded Node, a
failing node first on PATH:

  card      a waiting card starts the server's agent in the project's folder, on
            the operator folder's Node, with the operator's mark and its lane,
            on the defaults (Opus, auto, xhigh), told what it is; the card is
            answered; the lane's key is kept for the account alone; the plan
            window the agent reported is in the server's own limits file (mode
            600), and the lane's stops at 98 and 99 percent read it; the next
            card starts nothing new and is answered at once
  inspect   onboard.py's inspect, for an agent the operator started, names the
            operator's own key file for the lane and joins nothing
  drop      the relay drops: what is sent meanwhile is answered once it is back
  request   a step that needs the person's OK is asked on the card as the Stopped
            box, and "Allow it" picks it
  trust     a card on a project whose folder the board does not trust starts no
            agent and gets nothing posted
  keys      neither the server's key nor its operator key is in any byte the
            server's side sent through the relay

Nothing here runs the person's claude, codex or node, touches ~/.claude, ~/.codex
or ~/.facilitator, or reaches the internet.

    python3 -B -m unittest tests/test_operator_server.py -v
"""

import asyncio
import hashlib
import http.server
import importlib.util
import json
import os
import secrets
import shutil
import socket
import stat
import struct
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
import attachments  # noqa: E402
import board as wire  # noqa: E402
import cards  # noqa: E402
import door  # noqa: E402
import fetch  # noqa: E402
import lanes  # noqa: E402
import operator_link  # noqa: E402
import pair  # noqa: E402
from scratch_board import operator_log  # noqa: E402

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


def paired_by(remote, code, asked):
    """A pairing as the setup program makes it, against the board's Remote: its
    proof of the code over a challenge, never the code. (status, the answer
    opened with the code when it is 200, else as given)."""
    challenge = remote.pair_challenge()["challenge"]
    nonce = secrets.token_hex(16)
    mine = 2 + secrets.randbelow((pair.DH_P - 1) // 2 - 2)
    half = "%0512x" % pow(pair.DH_G, mine, pair.DH_P)
    raw = json.dumps({**asked, "share": half}).encode()
    proof = pair.pairing_proof(pair.code_key(code), challenge, nonce, "POST", pair.PAIR_TARGET, raw)
    status, answer = remote.pair(challenge + " " + proof, nonce, raw)
    if status != 200:
        return status, answer
    return status, json.loads(pair.opened(pair.code_key(code), mine, challenge, nonce, half, answer))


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


def door_scope(method, path, query="", key=None, headers=None):
    head = [(b"host", b"100.101.102.103:8870")]
    if key is not None:
        head.append((b"authorization", b"Bearer " + key.encode()))
    head += [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("100.101.102.104", 50000),
            "server": operator_link.SERVER_MARK, "root_path": "", "headers": head}


async def through(app, method, path, query="", key=None, body=b"", until_set=None, page=False, headers=None,
                  full=False):
    """One request through the agent door, or with page as the board's own page
    on its own port: (status, answer), or with full (status, the raw answer,
    its headers)."""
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

    await app(board_scope(method, path, query, PAGE_WRITE) if page else door_scope(method, path, query, key, headers),
              receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    if full:
        head = next((m.get("headers") or [] for m in sent if m["type"] == "http.response.start"), [])
        return status, data, {k.decode().lower(): v.decode() for k, v in head}
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


# ---- the board's side ---------------------------------------------------------------------

class Board(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="operator-server-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "servers", "items": [
            {"id": "m1", "bucket": "meta", "title": "On the server", "project": "demo"},
            {"id": "m2", "bucket": "meta", "title": "On the other", "project": "crops"},
            {"id": "m3", "bucket": "meta", "title": "On this Mac", "project": "mine"},
            {"id": "m4", "bucket": "meta", "title": "Another on the server", "project": "demo"},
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
        self.start = S._lane_start
        S._lane_start = self.now - 60 * MINUTE
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._typed_at):
            kept.clear()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "Demo", "dir": "/home/you/demo", "server": "lab"},
                                {"id": "crops", "name": "Crops", "dir": "/home/you/crops", "server": "farm"},
                                {"id": "mine", "name": "Mine", "dir": "/Users/you/mine"}]
        for lane in ("demo", "crops", "mine"):
            S._register_lane(lane)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(lane, empty)
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._state["agents_since"] = time.time() - 60
        S._state["listeners"], S._state["ever_listened"] = {}, {}
        S._trust("lab", "/home/you/demo", "accepted")
        S._trust("", "/Users/you/mine", "accepted")
        S._save()
        self.data = self.dir / "data"
        self.data.mkdir()
        self.server_key, self.farm_key = operator_link.new_key(), operator_link.new_key()
        # lab paired with its operator's key, farm before there was one
        self.secret = secrets.token_hex(32)
        operator_link.Store(self.data).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(self.server_key), "operator_key": self.secret},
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
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        for kept in (S._lane_heard, S._keepers, S._keep_ended, S._typed_at):
            kept.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_(self, coro):
        return asyncio.run(coro)

    def say(self, box, words=b"what do you think"):
        status, said = self.run_(through(self.app, "POST", "/send", "box=" + box, body=words, page=True))
        self.assertEqual(status, 200, said)
        S._typed_at.clear()     # past the person's typing hold

    def poll(self, key, version, hold="0"):
        """A poll of before the proofs, with the server's key as a bearer."""
        body = json.dumps({"answers": [], **({"version": version} if version is not None else {})}).encode()
        return self.run_(through(self.gate, "POST", "/remote/link", "hold=" + hold, key=key, body=body))

    async def proving(self, path, asked, sid="lab", secret=None, query="", until_set=None):
        """A call of the server's operator that proves itself, as board.door_post
        makes it: one with no proof, turned away with a challenge in a sealed
        answer, then the call proven over it. (status, answer, nonce, the raw
        answer, its headers) of the second, its seal checked as the operator
        checks it."""
        secret = secret or self.secret
        raw = json.dumps(asked).encode()
        target = path + ("?" + query if query else "")
        nonce = wire.new_nonce()
        status, data, head = await through(self.gate, "POST", path, query, body=raw, full=True,
                                           headers={wire.SERVER_HEADER: sid, wire.NONCE_HEADER: nonce})
        self.assertEqual(status, 401, data)
        self.assertTrue(wire.sealed(secret, nonce, "POST", target, status, data, head.get("x-facilitator-seal")))
        challenge = json.loads(data)["challenge"]
        nonce = wire.new_nonce()
        proof = wire.door_proof(secret, challenge, nonce, "POST", target, raw)
        status, data, head = await through(self.gate, "POST", path, query, body=raw, full=True, until_set=until_set,
                                           headers={wire.SERVER_HEADER: sid, wire.NONCE_HEADER: nonce,
                                                    wire.PROOF_HEADER: challenge + " " + proof})
        self.assertTrue(wire.sealed(secret, nonce, "POST", target, status, data, head.get("x-facilitator-seal")),
                        "the board's answer to the operator carried no seal of its own")
        return status, json.loads(data), nonce, data, head

    def proven_poll(self, version, hold="0", sid="lab", secret=None):
        body = {"answers": [], **({"version": version} if version is not None else {})}
        return self.run_(self.proving("/remote/link", body, sid, secret, "hold=" + hold))[:2]

    def join(self, body, key=None):
        """A join: the server's operator's, proven, when the body says it is the
        operator's, else one with the server's key, as an agent's own was."""
        if body.get("operator") is True and key is None:
            return self.run_(self.proving("/remote/join", body))[:2]
        return self.run_(through(self.gate, "POST", "/remote/join", key=key or self.server_key,
                                 body=json.dumps(body).encode()))

    def listen(self, key, lane="demo", keep=None):
        """One listen call through the door that answers at once; its connection
        is held open, as a listener's is, so the board does not take it for gone."""
        query = "project=%s&timeout=0&agent=opus" % lane + ("&keep=" + keep if keep else "")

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

    def test_a_lane_held_is_not_wanted(self):
        self.say("m1")
        S._state["busy"]["demo"] = "m4"
        with S._lock:
            self.assertEqual(S._wanted_lanes("lab"), [])
        S._state["busy"]["demo"] = None
        with S._lock:
            self.assertEqual([w["lane"] for w in S._wanted_lanes("lab")], ["demo"])

    # -- gate
    def test_only_an_operator_that_starts_agents_is_sent_wanted(self):
        self.say("m1")
        for version in (None, "15", "16", "x17", "1.7", str(operator_link.PROJECT_VERSION - 1)):
            with self.subTest(version=version):
                status, said = self.proven_poll(version)
                self.assertEqual(status, 200, said)
                self.assertNotIn("wanted", said)
                self.assertTrue(S._remote.status()["lab"]["outdated"])
                listed = next(s for s in S._remote.listing() if s["id"] == "lab")
                self.assertTrue(listed["outdated"])
        status, said = self.proven_poll(str(operator_link.PROJECT_VERSION))
        self.assertEqual([w["lane"] for w in said["wanted"]], ["demo"])
        self.assertNotIn("outdated", S._remote.status()["lab"])
        self.assertFalse(next(s for s in S._remote.listing() if s["id"] == "lab")["outdated"])
        # a poll with the server's key as a bearer, of a server paired before its operator had a key of its
        # own, is never sent wanted, whatever version it says, and that server is to be paired again
        self.say("m2")
        status, said = self.poll(self.farm_key, "18")
        self.assertEqual(status, 200, said)
        self.assertNotIn("wanted", said)
        self.assertTrue(S._remote.status()["farm"]["outdated"])
        self.assertEqual(S._remote.agents_on(), ["lab"])

    def test_a_server_not_heard_since_the_board_started_is_not_called_outdated(self):
        self.assertNotIn("outdated", S._remote.status()["lab"])
        self.assertFalse(next(s for s in S._remote.listing() if s["id"] == "lab")["outdated"])

    # -- keys
    def test_the_operators_key_is_its_own_and_only_it_opens_the_lane(self):
        # the operator's join proves itself: with the server's key as a bearer it gives nothing
        refused = self.join({"board": "demo", "operator": True}, key=self.server_key)
        self.assertEqual(refused[0], 403)
        self.assertNotIn("key", refused[1])
        status, said = self.join({"board": "demo", "operator": True})
        self.assertEqual((status, said["status"], said["project"]), (200, "ready", "demo"))
        entry = json.loads((self.data / "remote" / "keys.json").read_text())["lanes"]["demo"]
        self.assertEqual((entry["by"], entry["pairing"]), ("operator", operator_link.digest(self.server_key)))
        self.assertNotIn(said["key"], json.dumps(entry))
        self.assertEqual(S._remote.lane_of(said["key"]), ("demo", "lab"))
        self.assertEqual(self.listen(said["key"]), (200, {"idle": True}))
        self.assertEqual(S._state["listeners"]["demo"], "operator")
        # an agent's own join with the server's key, as one started by hand there made it, is refused
        for asked in ({"board": "demo"}, {"path": "/home/you/demo"}):
            with self.subTest(asked=asked):
                status, mine = self.join(asked)
                self.assertEqual(status, 403, mine)
                self.assertNotIn("key", mine)
        self.assertEqual(S._remote.lane_of(said["key"]), ("demo", "lab"), "a refused join ended the operator's key")
        # a lane's key an agent was given by hand before only the operator worked a lane opens nothing
        old = operator_link.new_key()
        S._remote._keys["demo"] = {"hash": operator_link.digest(old), "server": "lab", "ts": 1}
        self.assertIsNone(S._remote.lane_of(old))
        for method, path, query in (("GET", "/wait", "project=demo&timeout=0"), ("POST", "/reply", "box=m1"),
                                    ("GET", "/fresh", "project=demo")):
            with self.subTest(path=path):
                status, _ = self.run_(through(self.gate, method, path, query, key=old))
                self.assertEqual(status, 401)

    def test_pairing_the_server_again_ends_the_operators_lane_key(self):
        said = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual(self.listen(said["key"])[0], 200)
        code = S._remote.new_code("lab")
        status, paired = paired_by(S._remote, code, {"home": "/home/you", "top": "/home/you"})
        self.assertEqual((status, paired["server"]), (200, "lab"))
        self.assertIsNone(S._remote.lane_of(said["key"]))
        self.assertEqual(self.listen(said["key"]), (401, {"error": "this key is not known: join again"}))
        # the old operator key proves nothing now; the operator joins again with the new one, and works
        # the lane with the new lane key
        self.assertNotEqual(paired["operator_key"], self.secret)
        nonce = wire.new_nonce()
        refused = self.run_(through(self.gate, "POST", "/remote/join", body=b'{"board": "demo"}', full=True,
                                    headers={wire.SERVER_HEADER: "lab", wire.NONCE_HEADER: nonce}))
        self.assertFalse(wire.sealed(self.secret, nonce, "POST", "/remote/join", refused[0], refused[1],
                                     refused[2].get("x-facilitator-seal")))
        self.secret = paired["operator_key"]
        again = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual(again["status"], "ready")
        self.assertEqual(self.listen(again["key"])[0], 200)

    def test_the_operators_join_takes_the_lanes_claim(self):
        # a claim the lane holds is the operator's own, from before a restart or a pairing again
        S._state["busy"]["demo"] = "m1"
        S._state["ack"]["demo"] = {"box": "m1", "token": "t1", "ts": time.time(), "confirmed": True}
        S._last_wait["demo"] = time.time()
        said = self.join({"board": "demo", "operator": True})[1]
        self.assertEqual(said["status"], "ready")
        self.assertTrue(said["key"])
        # and it joins only its own server's lanes
        self.assertEqual(self.join({"board": "crops", "operator": True})[1]["status"], "project_unknown")

    # -- claim
    def test_a_listen_through_the_door_that_names_its_claim_keeps_it(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1")
        status, claim = self.listen(key)
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, _ = self.run_(through(self.gate, "POST", "/ack", "project=demo&token=" + claim["ack"], key=key))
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

    # -- cards
    def test_the_lanes_own_cards_through_the_door_and_nothing_of_another(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1", b"the person's words")
        S._state["busy"]["demo"] = "m4"
        S._state["busy_ts"]["demo"] = time.time()      # claimed just now, so no clock takes it back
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
        api = door.Door("http://board", "lab", Path("/nowhere"), self.dir).board("demo")
        self.assertEqual(door.READINGS[("GET", "/state")], "/remote/cards")
        self.assertIsInstance(api, cards.Board)

    def test_release_through_the_door_lets_its_own_lanes_claim_go_only(self):
        key = self.join({"board": "demo", "operator": True})[1]["key"]
        self.say("m1")
        claim = self.listen(key)[1]
        self.run_(through(self.gate, "POST", "/ack", "project=demo&token=" + claim["ack"], key=key))
        self.assertEqual(self.run_(through(self.gate, "POST", "/release", "box=m3", key=key))[0], 403)
        status, said = self.run_(through(self.gate, "POST", "/release", "box=m1&claim=" + claim["ack"], key=key))
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertIsNone(S._state["busy"]["demo"])

    def test_the_lanes_operator_holds_it_while_its_agent_is_off(self):
        self.proven_poll(str(operator_link.PROJECT_VERSION), hold="0")
        S._state["listeners"]["demo"] = "operator"
        with S._remote._lock:
            S._remote.channels["lab"].seen = time.time() - 2 * operator_link.GRACE     # its poll ended a while ago
        with S._lock:
            self.assertFalse(S._operator_holds("demo", False), "the server is not connected now")

        async def held():
            stays = asyncio.Event()
            body = {"answers": [], "version": str(operator_link.PROJECT_VERSION)}
            polling = asyncio.ensure_future(self.proving("/remote/link", body, query="hold=5", until_set=stays))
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
            agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder, server=True)
        self.assertEqual((str(none.exception), none.exception.kind), (agents.NODE_NOT_DOWNLOADED, "node"))
        with self.assertRaises(agents.AgentUnavailable) as chose:
            agents.choose({**self.table, "codex": {**self.table["claude"], "label": "Codex"}}, environ=env,
                          folder=self.folder, node_from=self.folder, server=True)
        self.assertEqual(str(chose.exception), agents.NODE_NOT_DOWNLOADED)
        self.assertNotIn("FACILITATOR_NODE", str(chose.exception))
        stamped_node(self.folder, "#!/bin/sh\nexit 1\n")
        with self.assertRaises(agents.AgentUnavailable) as broken:
            agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder, server=True)
        self.assertEqual(str(broken.exception), agents.NODE_DOES_NOT_RUN % ("this server", "it did not say its version",
                                                                            "this server"))
        self.assertEqual(agents.server_words(str(broken.exception), "lab"),
                         "The Node 22 Facilitator downloaded on lab does not run there (it did not say its version), "
                         "so no agent can start on lab.")
        node = stamped_node(self.folder, "#!/bin/sh\necho v22.23.4\n")
        argv, _, _ = agents.launch_from("claude", self.table, environ=env, folder=self.folder, node_from=self.folder, server=True)
        self.assertEqual(argv, [str(node), FAKE])
        self.assertEqual(agents.choose(self.table, environ=env, folder=self.folder, node_from=self.folder, server=True),
                         "claude")
        self.assertFalse(marker.exists(), "a node of the server's own was run")

    def test_a_refusal_names_the_server_and_a_missing_node_downloads_again(self):
        fetched = []
        mine = lanes.Lanes(self.folder, None, None, table=self.table, door=door.Door("http://127.0.0.1:9", "lab",
                           self.top / "operator.key", self.folder), node_from=self.folder, machine="lab",
                           node_failed=lambda: "the Node download did not match its pinned SHA-256, so it was deleted",
                           fetch=lambda: fetched.append(1) or True)
        out = mine._on_server(lanes.Refusal(agents.NODE_NOT_DOWNLOADED, "node"))
        self.assertEqual(str(out), "Node 22 could not be downloaded on lab: the Node download did not match its pinned "
                                   "SHA-256, so it was deleted.")
        self.assertTrue(out.again)
        self.assertEqual(fetched, [1])
        # a sign-in's fix names Facilitator's own copy there by its path, since it is on no PATH there
        claude = self.folder / "agents" / "claude" / "0123456789abcdef" / "node_modules" / "claude"
        with mock.patch.dict(os.environ, {"HOME": str(self.dir)}):
            signed = mine._on_server(lanes.Refusal("Claude Code is not signed in on this machine. Sign in with a "
                                                   "Claude plan in Settings, under Agents.", "sign-in",
                                                   programs={"claude": str(claude)}))
            codex = mine._on_server(lanes.Refusal("Codex is not signed in on this machine. Sign in with ChatGPT in "
                                                  "Settings, under Agents.", "sign-in",
                                                  programs={"codex": "/opt/my tools/codex"}))
        self.assertEqual(str(signed), "Claude Code is not signed in on lab. Log in to lab and sign in there with a "
                                      "Claude plan: run ~/.facilitator/operator/agents/claude/0123456789abcdef/"
                                      "node_modules/claude auth login.")
        self.assertNotIn("Settings", str(signed) + str(codex))      # a server has no Settings to sign in from
        self.assertFalse(getattr(signed, "again", False))
        self.assertEqual(str(codex), "Codex is not signed in on lab. Log in to lab and sign in there with ChatGPT: run "
                                     "'/opt/my tools/codex' login.")
        self.assertEqual(fetched, [1])
        # on the Mac nothing changes
        mac = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.folder / "agent.key", table=self.table)
        same = lanes.Refusal("Claude Code is not signed in on this machine.", "sign-in")
        self.assertIs(mac._on_server(same), same)

    def test_a_sign_in_refusal_carries_the_copy_it_read(self):
        where = self.folder / "agents" / "pin"
        claude, codex = where / "claude", where / "codex"
        entries = {"claude": {"label": "Claude Code", "package": "x", "program": "index.js", "claude_code": "claude",
                              "node": 22},
                   "codex": {"label": "Codex", "package": "x", "program": "index.js", "codex_native": "codex",
                             "node": 22}}
        with mock.patch.object(agents, "find_node", lambda *a, **k: ("/bin/node-stand-in", [])), \
                mock.patch.object(agents, "installed", lambda *a, **k: where), \
                mock.patch.object(agents, "claude_code", lambda e, w: claude), \
                mock.patch.object(agents, "codex_native", lambda e, w: codex), \
                mock.patch.object(agents, "read_sign_in", lambda p, env=None: "Not signed in. " + agents.CLAUDE_FIX), \
                mock.patch.object(agents, "read_codex_sign_in", lambda p, env=None: "Not signed in. " + agents.CODEX_FIX):
            with self.assertRaises(agents.AgentUnavailable) as refused:
                agents.launch_from("claude", entries, folder=self.folder)
            with self.assertRaises(agents.AgentUnavailable) as both:
                agents.choose(entries, folder=self.folder)
        self.assertEqual((refused.exception.kind, refused.exception.programs), ("sign-in", {"claude": str(claude)}))
        self.assertEqual(both.exception.programs, {"claude": str(claude), "codex": str(codex)})
        with mock.patch.dict(os.environ, {"HOME": str(self.dir)}):
            said = agents.server_words(str(both.exception), "lab", both.exception.programs)
        self.assertIn("run ~/.facilitator/operator/agents/pin/claude auth login.", said)
        self.assertIn("run ~/.facilitator/operator/agents/pin/codex login.", said)
        self.assertNotIn("run claude", said)
        self.assertNotIn("run codex", said)

    # -- wiring
    def test_the_servers_lanes_go_through_the_door_on_its_own_node(self):
        (self.top / "operator.key").write_text("f" * 64 + "\n")
        mine = agent_operator.server_lanes(self.rec)
        self.assertIsInstance(mine.door, door.Door)
        self.assertEqual((mine.door.base, mine.door.room), ("http://127.0.0.1:9", self.folder / "lanes"))
        self.assertEqual((mine.door.server, mine.door.secret_file), ("lab", self.top / "operator.key"))
        self.assertEqual((mine.node_from, mine.machine, mine.limits_file),
                         (str(self.folder), "lab", str(self.folder / "claude-limits.json")))
        self.assertEqual(mine.folder, self.folder)
        self.assertEqual(mine.wait_seconds, lanes.DOOR_WAIT_SECONDS)
        self.assertEqual(mine.lane_env("demo"), {door.LANE_ENV: "demo"})
        self.assertIsInstance(mine.board_for("demo"), door.DoorBoard)
        mac = lanes.Lanes(self.folder, "http://127.0.0.1:9", self.folder / "agent.key")
        self.assertEqual(mac.lane_env("demo"), {})
        self.assertNotIsInstance(mac.board_for("demo"), door.DoorBoard)

    def test_the_door_joins_once_and_again_when_its_key_is_refused(self):
        (self.top / "operator.key").write_text("e" * 64 + "\n")
        keys = iter(["a" * 43, "b" * 43])
        joins, calls = [], []

        def proven_post(base, target, server, secret, body, seconds):
            joins.append((base, target, server, secret, body))
            return 200, {"status": "ready", "project": "demo", "server": "lab", "key": next(keys),
                         "name": "Ada Lovelace"}, True

        def call(self_, method, route, query=None, body=None, timeout=30):
            calls.append((route, self_._key(), self_._seal_file, self_._headers))
            return (401, None) if len(calls) == 2 else (200, {"ok": True})

        gate = door.Door("http://100.64.0.1:8870", "lab", self.top / "operator.key", self.folder)
        with mock.patch.object(door, "proven_post", proven_post), mock.patch.object(cards.Board, "call", call):
            api = gate.board("demo")
            self.assertEqual(api.call("GET", "/state"), (200, {"ok": True}))
            self.assertEqual(api.call("POST", "/reply", {"box": "m1"}), (200, {"ok": True}))
        self.assertEqual(joins, [("http://100.64.0.1:8870", "/remote/join", "lab", "e" * 64,
                                  {"board": "demo", "operator": True})] * 2)
        # every lane call is sealed with the operator's key and names the server
        self.assertEqual({(c[2], json.dumps(c[3])) for c in calls},
                         {(self.top / "operator.key", json.dumps({wire.SERVER_HEADER: "lab"}))})
        calls[:] = [c[:2] for c in calls]
        self.assertEqual(calls, [("/remote/cards", "a" * 43), ("/reply", "a" * 43), ("/reply", "b" * 43)])
        room = self.folder / "lanes"
        self.assertEqual(stat.S_IMODE(room.stat().st_mode), 0o700)
        for name in ("demo.key", "demo.curl", "demo.json"):
            self.assertEqual(stat.S_IMODE((room / name).stat().st_mode), 0o600, name)
        self.assertEqual((room / "demo.key").read_text().strip(), "b" * 43)
        self.assertIn('connect-to = "::100.64.0.1:8870"', (room / "demo.curl").read_text())
        self.assertIn('noproxy = "*"', (room / "demo.curl").read_text())
        self.assertEqual(json.loads((room / "demo.json").read_text()), {"name": "Ada"})

    def test_a_join_that_gives_no_key_is_the_board_out_of_reach_for_now(self):
        (self.top / "operator.key").write_text("e" * 64 + "\n")
        gate = door.Door("http://100.64.0.1:8870", "lab", self.top / "operator.key", self.folder)
        with mock.patch.object(door, "proven_post",
                               lambda *a: (200, {"status": "project_unknown", "project": "demo"}, True)):
            with self.assertRaises(cards.BoardError):
                cards.take_card(gate.board("demo"), "demo", "opus", 1)
            with self.assertRaises(cards.BoardError):
                cards.holding(gate.board("demo"), "demo")
        with mock.patch.object(door, "proven_post", lambda *a: (401, {"error": "no"}, True)):
            with self.assertRaises(cards.BoardError):
                gate.join("demo")
        # an answer whose seal does not check gives no key, whatever it says
        with mock.patch.object(door, "proven_post", lambda *a: (200, None, False)):
            with self.assertRaises(cards.BoardError) as unchecked:
                gate.join("demo")
        self.assertIn("could not be checked", str(unchecked.exception))
        self.assertFalse((self.folder / "lanes").exists())
        for bad in ("", "../x", "A"):
            with self.assertRaises(cards.BoardError):
                gate.join(bad)

    def impostor(self, secret):
        """A stand-in for whatever answers at the board's address: it answers
        every poll with a wanted lane, or with forget a forgetting, sealed as
        mode says: "board" as the board seals it, "unsealed" with no seal,
        "wrong" with another key, "replay" with the last answer "board" gave.
        (the record of a server polling it, its mode holder, every request it heard)."""
        wanted = [{"lane": "demo", "folder": str(self.dir), "project": "Demo", "since": 1, "trusted": True}]
        heard, kept = [], {}

        class Impostor(http.server.BaseHTTPRequestHandler):
            mode, forget = "unsealed", False

            def log_message(self, *args):
                pass

            def do_POST(self):
                raw = self.rfile.read(int(self.headers.get("content-length") or 0))
                heard.append(str(self.headers) + raw.decode("latin-1"))
                nonce = self.headers.get("x-facilitator-nonce") or ""
                if Impostor.mode == "replay":
                    status, out, seal = kept["answer"]
                else:
                    status, out = 200, json.dumps({"asks": [], "wanted": wanted}).encode()
                    if Impostor.forget:
                        status, out = 401, json.dumps({"error": "forgotten", "forgotten": True}).encode()
                    key = "f" * 64 if Impostor.mode == "wrong" else secret
                    seal = None if Impostor.mode == "unsealed" else wire.answer_seal(key, nonce, "POST", self.path,
                                                                                     status, out)
                    if Impostor.mode == "board":
                        kept["answer"] = (status, out, seal)
                self.send_response(status)
                self.send_header("content-length", str(len(out)))
                if seal is not None:
                    self.send_header("x-facilitator-seal", seal)
                self.end_headers()
                self.wfile.write(out)

        door_ = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Impostor)
        threading.Thread(target=door_.serve_forever, daemon=True).start()
        self.addCleanup(door_.server_close)
        self.addCleanup(door_.shutdown)
        quiet = mock.patch.dict(os.environ, {"FACILITATOR_TEST_NO_DOWNLOADS": "1"})
        quiet.start()
        self.addCleanup(quiet.stop)
        return {**self.rec, "board": "http://127.0.0.1:%d" % door_.server_address[1]}, Impostor, heard, wanted

    def cutting_board(self, clean):
        """A board whose refusal is cut off on its way: a 401's head, then a
        reset, or a 401's head and part of its body and then a clean close.
        (its address, the connections it took, what ends it)"""
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(8)
        taken, over = [], threading.Event()

        def cutting():
            while not over.is_set():
                try:
                    conn, _ = listener.accept()
                except OSError:
                    return
                taken.append(1)
                try:
                    conn.settimeout(5)
                    conn.recv(65536)
                    if clean:
                        conn.sendall(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 100\r\n\r\n{\"error")
                    else:
                        conn.sendall(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 100\r\n\r\n")
                        conn.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
                except OSError:
                    pass
                finally:
                    conn.close()
        threading.Thread(target=cutting, daemon=True).start()

        def end():
            over.set()
            listener.close()
        self.addCleanup(end)
        return "http://127.0.0.1:%d" % listener.getsockname()[1], taken

    def test_a_refusal_cut_off_on_its_way_is_the_board_out_of_reach(self):
        key = "a1" * 32
        for clean in (False, True):
            with self.subTest(clean=clean):
                board, taken = self.cutting_board(clean)
                with self.assertRaises(wire.Unreachable):
                    wire.door_post(board, "/remote/link", "lab", key, None, {"answers": []}, 5)
        # and the poll loop takes it as a board out of reach and polls again
        (self.top / "operator.key").write_text(key + "\n")
        for clean in (False, True):
            with self.subTest(loop=clean):
                board, taken = self.cutting_board(clean)
                stopping, done = threading.Event(), []
                with mock.patch.object(agent_operator, "BACKOFF", (0.1,)):
                    thread = threading.Thread(target=lambda: done.append(agent_operator.poll_loop(
                        {**self.rec, "board": board}, False, None, stopping, threading.Event())), daemon=True)
                    thread.start()
                    time.sleep(1.5)
                    stopping.set()
                    thread.join(10)
                self.assertEqual(done, [0])
                self.assertGreaterEqual(len(taken), 2)

    def test_an_answer_nobody_sealed_for_this_poll_does_nothing(self):
        """Someone else at the board's address while this server's Tailscale is
        down: whatever it answers, wanted lanes and a forgetting among them, the
        operator starts nothing, removes nothing and sends no key."""
        secret = "a1" * 32
        (self.top / "operator.key").write_text(secret + "\n")
        (self.top / "server.key").write_text("server-key-" + "s" * 32 + "\n")
        (self.folder / "node").mkdir()
        rec, impostor, heard, wanted = self.impostor(secret)

        class Wanting:
            def __init__(self):
                self.wanted = []

            def follow_folders(self, folders):
                pass

            def live_resend(self):   # once connected, the loop has every lane's work list told again (818a59ad)
                pass

            def want(self, lanes_):
                self.wanted.append(lanes_)

            def carry_handoffs(self, folders=None):
                return []

        def poll_for(mode, forget, seconds):
            impostor.mode, impostor.forget = mode, forget
            mine, stopping, forgotten = Wanting(), threading.Event(), threading.Event()
            done = []
            with mock.patch.object(agent_operator, "BACKOFF", (0.2,)):
                thread = threading.Thread(target=lambda: done.append(
                    agent_operator.poll_loop(rec, False, mine, stopping, forgotten)), daemon=True)
                thread.start()
                time.sleep(seconds)
                stopping.set()
                thread.join(10)
            return mine.wanted, forgotten.is_set(), done

        for mode in ("unsealed", "wrong"):
            for forget in (False, True):
                with self.subTest(mode=mode, forget=forget):
                    self.assertEqual(poll_for(mode, forget, 1.0), ([], False, [0]))
        # the board's own answer, sealed for the poll it answers, is acted on, and that same answer sent
        # again is not
        got, _, _ = poll_for("board", False, 0.5)
        self.assertTrue(got and got[0] == wanted)
        self.assertEqual(poll_for("replay", False, 1.0), ([], False, [0]))
        self.assertTrue((self.folder / "node").is_dir(), "something nobody sealed removed the downloads")
        self.assertIn("could not be checked as your board's", operator_log(self.top))
        # a forgetting the board sealed ends the loop, to remove what was downloaded
        self.assertEqual(poll_for("board", True, 1.0), ([], True, [1]))
        self.assertTrue(heard)
        for request in heard:
            self.assertNotIn(secret, request)
            self.assertNotIn("server-key-", request)
            self.assertNotIn("authorization", request.lower())
            self.assertIn("x-facilitator-server: lab", request.lower())

    def test_a_forgotten_server_ends_its_agents_before_it_removes_their_files(self):
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        secret = "b2" * 32
        (self.top / "operator.key").write_text(secret + "\n")
        for name in ("node", "agents", "lanes"):
            (self.folder / name).mkdir()
        rec, impostor, _, _ = self.impostor(secret)
        impostor.mode, impostor.forget = "board", True
        order = []

        class Agents:
            def reload(self):
                pass

            def want(self, wanted):
                pass

            def carry_handoffs(self, folders=None):
                return []

            def close_all(self):
                order.append(("closed", (self_.folder / "node").is_dir()))

        self_ = self
        removing = agent_operator.remove_downloads
        with mock.patch.object(agent_operator, "remove_downloads",
                               lambda *a: order.append(("removed", None)) or removing(*a)):
            self.assertEqual(agent_operator.run(rec, Agents(), threading.Event()), 1)
        self.assertEqual(order, [("closed", True), ("removed", None)])
        for name in ("node", "agents", "lanes"):
            self.assertFalse((self.folder / name).exists(), name)
        self.assertTrue(json.loads((self.top / "operator.state").read_text())["refused"])

    def test_pairing_again_keeps_the_record_and_the_handoff_docs_and_drops_the_lanes_keys(self):
        held, fresh = self.dir / "held", self.dir / "fresh"
        (held / "lanes").mkdir(parents=True)
        (held / "lanes" / "demo.key").write_text("old\n")
        (held / "agents.json").write_text('{"version": 1, "agents": []}\n')
        (held / "handoffs" / "demo").mkdir(parents=True)
        (held / "handoffs" / "demo" / "handoff-20261113-demo-opus-auto-1200.md").write_text("the doc\n")
        fresh.mkdir()
        pair.keep_installed(held, fresh)
        self.assertEqual((fresh / "agents.json").read_text(), '{"version": 1, "agents": []}\n')
        self.assertFalse((fresh / "lanes").exists())
        self.assertEqual((fresh / "handoffs" / "demo" / "handoff-20261113-demo-opus-auto-1200.md").read_text(),
                         "the doc\n")

    def test_forgetting_removes_the_lanes_keys_and_attachments_and_keeps_the_handoff_docs(self):
        self.addCleanup(agent_operator.FORGOTTEN.clear)
        (self.folder / "lanes").mkdir()
        (self.folder / "lanes" / "demo.key").write_text("x\n")
        (self.folder / "handoffs" / "demo").mkdir(parents=True)
        (self.folder / "handoffs" / "demo" / "handover.md").write_text("the list\n")
        (self.folder / "coauthor-hooks").mkdir()
        (self.folder / "coauthor-hooks" / "on").write_text("")
        (self.folder / "attachments" / "demo").mkdir(parents=True)
        (self.folder / "attachments" / "demo" / "1700-shot.png").write_bytes(b"a picture")
        agent_operator.remove_downloads(self.folder)
        self.assertFalse((self.folder / "lanes").exists())
        self.assertFalse((self.folder / "coauthor-hooks").exists())
        self.assertFalse((self.folder / "attachments").exists())
        self.assertEqual((self.folder / "handoffs" / "demo" / "handover.md").read_text(), "the list\n")

    def test_magic_finds_the_operators_lane_keys(self):
        spec = importlib.util.spec_from_file_location("magic_for_servers", CLONE / ".agents" / "skills" / "facilitator"
                                                      / "scripts" / "magic.py")
        magic = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(magic)
        # a key an agent started by hand there kept, before only the operator worked a lane, is not one
        (self.top / "agents").mkdir()
        (self.top / "agents" / "notes.key").write_text("joined-key\n")
        (self.folder / "lanes").mkdir()
        (self.folder / "lanes" / "demo.key").write_text("operator-key\n")
        self.assertEqual(magic.lane_keys({"home": str(self.top)}), ["operator-key"])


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
        self.sent = bytearray()     # every byte the server's side sent on, for a test to look through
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
            for a, b, kept in ((near, far, True), (far, near, False)):
                threading.Thread(target=self._pump, args=(a, b, kept), daemon=True).start()

    def _pump(self, a, b, kept=False):
        try:
            while True:
                data = a.recv(65536)
                if not data:
                    break
                if kept:
                    with self.lock:
                        self.sent += data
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
               "PYTHONDONTWRITEBYTECODE": "1", "FACILITATOR_TEST_NO_DOWNLOADS": "1"}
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
            for name in ("demo", "talk", "asks", "doubt", "keys"):
                (cls.home / name).mkdir(parents=True)
            cls.top = cls.home / ".facilitator"
            cls.folder = cls.top / "operator"
            (cls.folder / "agents").mkdir(parents=True)
            status, made = cls.call("POST", "/remote/pair/new?name=lab", b"")
            assert status == 200, made
            # as pair.py pairs: the code proven over a challenge, never sent, and the answer opened with
            # it, with the SHA-256 of the board's files the door writes in the program
            with mock.patch.object(pair, "FILES_SHA256", operator_link.files_digest(operator_link.bundle(outer))):
                paired = pair.pair_with(cls.door_url, made["code"], {"host": "x", "home": str(cls.home),
                                                                     "top": str(cls.home)})
            (cls.top / "server.key").write_text(paired["key"] + "\n")
            (cls.top / "operator.key").write_text(paired["operator_key"] + "\n")
            cls.keys = (paired["key"], paired["operator_key"])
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
            # each turn also reports a plan window nearly full, as Claude Code does, for the server's limits file
            cls.window = {"utilization": 0.99, "resetsAt": int(time.time()) + 3600}
            cls.lanes.table = {"claude": {**TABLE_ENTRY, "program": FAKE,
                                          "env": {"FAKE_ACP_PROMPTS": str(cls.prompts),
                                                  "FAKE_ACP_ENV_FILE": str(cls.env_file),
                                                  "FAKE_ACP_PERMISSION": "both",
                                                  "FAKE_ACP_RATE_LIMITS": json.dumps(
                                                      [{"status": "allowed",
                                                        "unifiedWindows": {"five_hour": cls.window}}])}}}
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
        status, made = self.call("POST", "/create?project=" + lane, title, page=True)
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
        return operator_log(self.top)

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
        self.assertRegex(entry["name"], r"^claude-opus-5-5-xhigh-[0-9a-z]{3}-\d{2}-[1-9]$")
        # the lane's key, for this account alone, marked as the operator's on the board
        room = self.folder / "lanes"
        self.assertEqual(stat.S_IMODE(room.stat().st_mode), 0o700)
        self.assertEqual(stat.S_IMODE((room / (lane + ".key")).stat().st_mode), 0o600)
        key = (room / (lane + ".key")).read_text().strip()
        kept = json.loads((self.data / "remote" / "keys.json").read_text())["lanes"][lane]
        self.assertEqual((kept["by"], kept["hash"]), ("operator", hashlib.sha256(key.encode()).hexdigest()))
        self.assertNotIn(key, self.log())
        # the server keeps its own record of the plan window its Claude Code reported, in the operator folder, for
        # this account alone, and the lane's stops read it: the handoff stop at 98 sees the 99 percent
        limits = self.folder / "claude-limits.json"
        self.assertEqual(self.lanes.limits_file, str(limits))
        self.assertEqual(json.loads(limits.read_text()),
                         {"five_hour": {"used_percentage": 99, "resets_at": self.window["resetsAt"]}})
        self.assertEqual(stat.S_IMODE(limits.stat().st_mode), 0o600)
        self.assertEqual([p.name for p in self.folder.iterdir() if p.name.startswith("claude-limits")],
                         ["claude-limits.json"])
        with self.lanes._lock:
            orchestrator = self.lanes._running[lane]
        self.assertEqual(orchestrator._limit_near(), ("five_hour", 99))
        self.assertEqual(orchestrator._limit_near(lanes.HANDOFF_LIMIT_STOP), ("five_hour", 99))
        self.assertIsNone(orchestrator._limit_near(100))
        self.assertNotIn(key, limits.read_text())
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
        self.assertEqual((said["status"], said["project"], said["curl"], said["base"], said["remote"]),
                         ("ready", lane, "-K %s" % config, "http://board", True))
        self.assertEqual(json.loads((self.data / "remote" / "keys.json").read_text())["lanes"][lane], kept)
        fresh = subprocess.run(["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "-K", str(config),
                                "http://board/fresh?project=" + lane], capture_output=True, text=True, timeout=30)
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
        # the request is the box a step to take gets, posted through the door's /steps and /reply
        asked = self.reply_of(card)
        self.assertEqual(asked, "1 step blocked, work stopped", self.log())
        self.assertEqual([(s["command"], s["state"]) for s in self.box(card)["replySteps"]["steps"]],
                         [("Run a command", "waiting")], self.log())
        status, said = self.call("POST", "/send?box=%s&via=allow&step=t2" % card, "Allow it", page=True)
        self.assertEqual(status, 200, said)
        self.assertTrue(self.reply_of(card, 60, other_than=asked).startswith("Picked allow. "), self.log())

    def test_the_servers_keys_never_go_out_with_its_operators_calls(self):
        lane = self.project("keys")
        card = self.card(lane, "Keys", "is anything sent in the clear")
        self.assertEqual(self.reply_of(card), "ECHO: is anything sent in the clear", self.log())
        with self.relay.lock:
            sent = bytes(self.relay.sent)
        # the operator's poll, its join and its lane's calls all went through, and named the server
        for call in (b"POST /remote/link", b"POST /remote/join", b"GET /wait?", b"POST /reply?"):
            self.assertIn(call, sent)
        self.assertIn(b"x-facilitator-server: lab", sent.lower())
        for key in self.keys:
            self.assertNotIn(key.encode(), sent, "a key of the server's went out on the wire")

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

    PNG = b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 8

    def upload(self, name, body):
        """A file the person attached on the board: its address, /uploads/NAME."""
        status, said = self.call("POST", "/upload?name=" + name, body, page=True)
        self.assertEqual(status, 200, said)
        return said["url"]

    def test_a_card_naming_a_picture_reaches_the_servers_agent_with_the_file_on_the_server(self):
        (self.home / "attached").mkdir(exist_ok=True)
        lane = self.project("attached")
        address = self.upload("shot.png", self.PNG)
        card = self.card(lane, "Look", "see this\n" + address)
        place = os.path.realpath(self.folder / "attachments" / lane / address[len("/uploads/"):])
        self.assertEqual(self.reply_of(card), "ECHO: Attached file: `%s` (picture, 2 KB)" % place, self.log())
        self.assertTrue(place.startswith(os.path.realpath(self.top) + os.sep + "operator" + os.sep + "attachments"), place)
        self.assertEqual(Path(place).read_bytes(), self.PNG)
        self.assertEqual(stat.S_IMODE(os.lstat(place).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(os.lstat(os.path.dirname(place)).st_mode), 0o700)
        self.assertNotIn(address, self.prompts_seen()[-1])
        # the board keeps the person's words
        _, thread = self.call("GET", "/thread?box=" + card + "&n=20", page=True)
        self.assertTrue(any(address in m["text"] for m in thread["messages"] if m["kind"] == "user"))

    def test_a_file_the_card_does_not_name_is_not_given_to_the_servers_agent(self):
        (self.home / "unnamed").mkdir(exist_ok=True)
        lane = self.project("unnamed")
        address = self.upload("other.png", self.PNG)
        named = self.card(lane, "Names it", "here\n" + address)
        self.assertTrue(self.reply_of(named), self.log())
        unnamed = self.card(lane, "Does not", "no file here")
        self.assertTrue(self.reply_of(unnamed), self.log())
        # the operator's own source, with the card that never named the file: the board answers as for a file that
        # is not there, and nothing is kept
        source = self.lanes.attachment_source(lane)
        part = str(self.folder / "attachments" / lane / ".try.part")
        why = source.fetch(unnamed, address[len("/uploads/"):], part, time.monotonic() + 60)
        self.assertEqual(why, attachments.WHY_NOT_ON_CARD)
        self.assertFalse(os.path.exists(part))


if __name__ == "__main__":
    unittest.main()
