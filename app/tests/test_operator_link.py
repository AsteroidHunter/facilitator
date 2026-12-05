"""operator_link.py on its own: the records and keys it keeps, where the agent
door may listen, the fade's timing, pairing codes, and the questions the
board asks a server's link and the answers it takes back.

  records   servers.json and keys.json are the person's alone, hold hashes and
            never a key, and a record without a server key (as the ssh link
            kept them) is not read
  addresses the door takes this Mac's tailnet addresses from Tailscale's
            status and nothing else: no wildcard, no network the Mac is on,
            loopback only for a test board, and a peer only from the tailnet
  fade      unheard for 29.9 seconds is not faded, 30 is; a poll held is up,
            one that ended is up for GRACE more; before any poll the count
            starts with the board
  pairing   a code works once, runs out, is refused when wrong, and ten wrong
            codes in a minute shut pairing for the rest of it; a refused body
            leaves the code alone; the code is proven over a challenge good
            once, for a pairing alone, for its minute, and for that call, body
            and nonce; the answer is sealed with the code and this pairing's
            key exchange, and both sides make the same proof, keys and stream;
            no code is made without a name from the Mac, the host name a
            server sends is never its name, and pairing a name again keeps
            its record and replaces its key
  link      a question reaches a poll and its answer comes back; a server that
            is not connected, a question past its time and a question that is
            not one of the three are refused; an answer not in the picker's
            shape never reaches it
  moves     the agent's call to move a running worker to another card
            (Remote.move_worker) reaches the operator of the lane's machine, a
            server's or this Mac's, over the same poll and comes back in its
            words; an operator older than WORKER_MOVE_VERSION or not heard from
            is told of in plain words and never asked; an answer out of shape
            never reaches the agent; one server's poll cannot answer another's
  keys      a minted key names its lane and server, a new key ends the lane's
            old one, a removed server's keys go
  lanes     which lane a join means
  update    a server paired already is handed the pairing's files again, with
            their SHA-256, the agents the Mac chose and the oldest python3 they
            run on, and no key; the update program is the bundle's own with the
            SHA-256 of those files written in, and is itself one of them; a
            server is found by its name in any case

    python3 -B -m unittest tests/test_operator_link.py
"""

import asyncio
import importlib.util
import json
import os
import secrets
import shutil
import socket
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
CLONE = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))
import operator_link  # noqa: E402

# the setup program, as the server runs it, for its half of a pairing
_spec = importlib.util.spec_from_file_location("pair_under_test", HERE.parent / "agent_operator" / "pair.py")
PAIR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(PAIR)


def scratch(prefix):
    return Path(tempfile.mkdtemp(prefix=prefix, dir="/tmp")).resolve()


def record(sid="lab", key="k", name=None, home="/home/you"):
    return {"id": sid, "name": name or sid, "home": home, "top": home, "key": operator_link.digest(key),
            "added": 1, "paired": 1}


STATUS = {"BackendState": "Running",
          "Self": {"TailscaleIPs": ["100.101.102.103", "fd7a:115c:a1e0::1234", "192.168.1.20", "0.0.0.0", "::"]},
          "TailscaleIPs": ["100.1.1.1"]}


class Records(unittest.TestCase):
    def setUp(self):
        self.data = scratch("rl-data-")
        self.store = operator_link.Store(self.data)

    def tearDown(self):
        shutil.rmtree(self.data, ignore_errors=True)

    def test_servers_are_kept_for_the_owner_alone_and_checked_on_read(self):
        good = record()
        ssh_era = {"id": "old", "name": "old", "dest": "you@old", "home": "/home/you", "python": "/usr/bin/python3",
                   "join": "ab" * 32}
        self.store.save_servers([good, {"id": "Bad Id", "name": "x"}, {**good, "id": "rel", "home": "home/you"},
                                 {**good, "id": "nokey", "key": "not-a-hash"}, ssh_era])
        self.assertEqual([s["id"] for s in self.store.servers()], ["lab"])
        self.assertEqual(stat.S_IMODE(os.stat(self.store.servers_file).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(os.stat(self.store.dir).st_mode), 0o700)

    def test_the_bundle_is_the_skill_the_runbook_and_the_docs(self):
        files = operator_link.bundle(CLONE)
        for rel in operator_link.BUNDLE:
            self.assertIn(rel, files)
        self.assertIn("docs/servers.md", files)
        for rel in ("agent_operator.py", "board.py", "folders.py", "pair.py"):
            self.assertEqual(files["app/agent_operator/" + rel][1], 0o700, rel)
        self.assertNotIn(".agents/skills/facilitator/scripts/link.py", files)
        self.assertEqual(files[".agents/skills/facilitator/scripts/magic.py"][1], 0o700)
        self.assertEqual(files[".agents/skills/facilitator/scripts/onboard"][1], 0o700, "the wrapper can be run on a server")
        self.assertEqual(files["app/RUNBOOK.md"][1], 0o600)
        self.assertFalse([rel for rel in files if rel.startswith("data") or "/data/" in rel])
        # the update program goes to a server at pairing, flat beside the operator, so the command is there next time
        self.assertEqual(files["app/agent_operator/update.py"][1], 0o700)
        self.assertIn(operator_link.UPDATER, operator_link.OPERATOR_FILES)

    def operator_folder(self) -> Path:
        """The bundle as a server holds it: laid out by the setup program's own put_skill,
        the operator's files flat in ~/.facilitator/operator with agent_names.py beside
        them, and every other file in the skill's folder, where the operator never looks."""
        home = Path(tempfile.mkdtemp(prefix="operator-link-bundle-")).resolve()
        self.addCleanup(shutil.rmtree, home, ignore_errors=True)
        said = {"server": "lab", "name": "lab", "files": operator_link.bundle(CLONE), "agents": None}
        PAIR.put_skill(home, said, "http://127.0.0.1:1")
        return home / "operator"

    def test_every_module_the_operator_imports_is_in_its_folder_on_a_server(self):
        """Every module a file of the operator's folder imports, at its top or inside a function,
        is the standard library's or one of that folder's own files: one of this checkout's it
        lacks (a new file beside lanes.py, or the board's own, as streams.py is) stops the
        operator there, and so does one installed only on a Mac."""
        import ast
        folder = self.operator_folder()
        own = {p.stem for p in folder.glob("*.py")}
        checkout = {p.stem for d in ("app/agent_operator", "app") for p in (CLONE / d).glob("*.py")}
        standard = getattr(sys, "stdlib_module_names", frozenset())     # python 3.10 and later
        missing = set()
        for path in sorted(folder.glob("*.py")):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Import):
                    tops = [a.name.split(".")[0] for a in node.names]
                elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
                    tops = [node.module.split(".")[0]]
                else:
                    continue
                for top in tops:
                    if top not in own and (top in checkout or (standard and top not in standard)):
                        missing.add("%s (imported by %s)" % (top, path.name))
        self.assertFalse(missing, "not in the operator's folder on a server: " + ", ".join(sorted(missing)))

    def test_every_module_of_the_operator_s_folder_on_a_server_imports_from_it_alone(self):
        import subprocess
        folder = self.operator_folder()
        names = sorted(p.stem for p in folder.glob("*.py"))
        self.assertIn("lanes", names)
        code = "import sys; sys.path.insert(0, sys.argv[1])\nfor name in sys.argv[2:]: __import__(name)"
        done = subprocess.run([sys.executable, "-B", "-I", "-c", code, str(folder)] + names,
                              capture_output=True, text=True, cwd=str(folder.parent), timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)


class Addresses(unittest.TestCase):
    def test_tailscales_ranges_and_nothing_else(self):
        for good in ("100.64.0.0", "100.101.102.103", "100.127.255.255", "fd7a:115c:a1e0::1",
                     "fd7a:115c:a1e0:ab12:4843:cd96:6258:b240", "::ffff:100.64.0.1"):
            with self.subTest(address=good):
                self.assertTrue(operator_link.on_tailnet(good))
        for bad in ("100.63.255.255", "100.128.0.0", "0.0.0.0", "::", "127.0.0.1", "::1", "192.168.1.20",
                    "10.0.0.4", "172.16.0.1", "8.8.8.8", "fd7a:115c:a1e1::1", "fe80::1", "", "lab", None):
            with self.subTest(address=bad):
                self.assertFalse(operator_link.on_tailnet(bad))

    def test_the_door_takes_only_the_macs_own_tailnet_addresses_while_tailscale_runs(self):
        self.assertEqual(operator_link.tailnet_addresses(STATUS), ["100.101.102.103", "fd7a:115c:a1e0::1234"])
        self.assertEqual(operator_link.tailnet_addresses({**STATUS, "BackendState": "Stopped"}), [])
        self.assertEqual(operator_link.tailnet_addresses({"BackendState": "Running", "TailscaleIPs": ["100.100.1.1"]}),
                         ["100.100.1.1"])
        self.assertEqual(operator_link.tailnet_addresses({"BackendState": "Running",
                                                        "Self": {"TailscaleIPs": ["192.168.1.2", "0.0.0.0"]}}), [])
        for junk in (None, [], "Running", {"BackendState": "Running", "Self": {"TailscaleIPs": "100.64.0.1"}}):
            with self.subTest(status=junk):
                self.assertEqual(operator_link.tailnet_addresses(junk), [])

    def test_the_door_never_listens_on_anything_but_the_tailnet(self):
        for bad in ("0.0.0.0", "::", "192.168.1.20", "10.0.0.4", "127.0.0.1", "::1", "100.128.0.1"):
            with self.subTest(address=bad):
                with self.assertRaises(ValueError):
                    operator_link.listen_door(bad, 0)
        # loopback, for a test board alone, and then exactly loopback
        sock = operator_link.listen_door("127.0.0.1", 0, loopback=True)
        try:
            self.assertEqual(sock.getsockname()[0], "127.0.0.1")
        finally:
            sock.close()
        with self.assertRaises(ValueError):
            operator_link.listen_door("0.0.0.0", 0, loopback=True)

    def test_where_the_door_wants_to_be(self):
        self.assertEqual(operator_link.Door(8870, loopback=True).wanted(), ["127.0.0.1"])
        self.assertEqual(operator_link.Door(8870, read_status=lambda: STATUS).wanted(),
                         ["100.101.102.103", "fd7a:115c:a1e0::1234"])
        self.assertIsNone(operator_link.Door(8870, read_status=lambda: None).wanted())   # keep what is open
        self.assertEqual(operator_link.Door(8870, read_status=lambda: {}).wanted(), [])  # no Tailscale here
        # with nothing to pair and nothing paired, nowhere at all
        asked = []
        idle = operator_link.Door(8870, read_status=lambda: asked.append(1) or STATUS, needed=lambda: False)
        self.assertEqual(idle.wanted(), [])
        self.assertEqual(asked, [])
        self.assertEqual(operator_link.Door(8870, loopback=True, needed=lambda: False).wanted(), [])

    def test_the_door_is_needed_while_a_server_is_paired_or_a_code_waits(self):
        data = scratch("rl-door-")
        try:
            remote = operator_link.Remote(data, CLONE)
            remote.reload()
            self.assertFalse(remote.needs_door())
            remote.new_code("lab")
            self.assertTrue(remote.needs_door())
            for entry in remote._codes.values():
                entry["ends"] = time.monotonic() - 1
            self.assertFalse(remote.needs_door())
            operator_link.Store(data).save_servers([record()])
            remote.reload()
            self.assertTrue(remote.needs_door())
            remote.forget_server("lab")
            self.assertTrue(remote.needs_door())    # a while yet, for that server's link to hear it
            remote._forgot_until = time.monotonic() - 1
            self.assertFalse(remote.needs_door())
        finally:
            shutil.rmtree(data, ignore_errors=True)

    def test_a_peer_is_read_only_from_the_tailnet(self):
        self.assertTrue(operator_link.door_peer_ok("100.64.3.4"))
        self.assertTrue(operator_link.door_peer_ok("fd7a:115c:a1e0::9"))
        for bad in ("192.168.1.30", "10.1.2.3", "8.8.8.8", "127.0.0.1", None, ""):
            with self.subTest(peer=bad):
                self.assertFalse(operator_link.door_peer_ok(bad))
        self.assertTrue(operator_link.door_peer_ok("127.0.0.1", loopback=True))
        self.assertFalse(operator_link.door_peer_ok("192.168.1.30", loopback=True))


class Fade(unittest.TestCase):
    def test_a_server_fades_thirty_seconds_after_it_was_last_heard(self):
        ch = operator_link.Channel(record(), 1000.0)
        # before any poll, counted from the board's start, and never up
        self.assertEqual(ch.state(1001.0), {"name": "lab", "up": False, "faded": False})
        self.assertFalse(ch.state(1029.9)["faded"])
        self.assertTrue(ch.state(1030.0)["faded"])
        # a poll held is up, however long (its operator one that starts agents, so not to be paired again)
        ch.heard, ch.held, ch.seen, ch.version = True, 1, 2000.0, str(operator_link.PROJECT_VERSION)
        ch.proven = True
        self.assertEqual(ch.state(2100.0), {"name": "lab", "up": True, "faded": False})
        # a link of before the operator, an operator too old to start agents or to name a card's project as
        # project=, or one whose poll did not prove itself, is to be paired again
        for old, proven in ((None, True), (str(operator_link.AGENTS_VERSION - 1), True),
                            (str(operator_link.PROJECT_VERSION - 1), True), (str(operator_link.PROJECT_VERSION), False)):
            ch.version, ch.proven = old, proven
            self.assertEqual(ch.state(2100.0), {"name": "lab", "up": True, "faded": False, "outdated": True})
        ch.version, ch.proven = str(operator_link.PROJECT_VERSION), True
        # one that ended is up for GRACE more, then down, then faded at 30
        ch.held, ch.seen = 0, 3000.0
        self.assertTrue(ch.state(3000.0 + operator_link.GRACE - 0.1)["up"])
        self.assertEqual(ch.state(3000.0 + operator_link.GRACE), {"name": "lab", "up": False, "faded": False})
        self.assertFalse(ch.state(3029.9)["faded"])
        self.assertTrue(ch.state(3030.0)["faded"])


class Loop:
    """An asyncio loop on a thread of its own, as the board's is, for polls."""

    def __init__(self):
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)
        self.thread.start()

    def run(self, coro):
        return asyncio.run_coroutine_threadsafe(coro, self.loop)

    def close(self):
        async def drain():
            # every poll still out ends with the Remote's stop; it is let finish
            others = [t for t in asyncio.all_tasks() if t is not asyncio.current_task()]
            await asyncio.wait(others, timeout=5) if others else None
        self.run(drain()).result(timeout=10)
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(timeout=5)
        self.loop.close()


class Board(unittest.TestCase):
    """A Remote with one server, as a board keeps it."""

    def setUp(self):
        self.data = scratch("rl-board-")
        operator_link.Store(self.data).save_servers([record("lab", "server-key")])
        self.remote = operator_link.Remote(self.data, CLONE)
        self.remote.reload()
        self.loop = Loop()

    def tearDown(self):
        self.remote.stop()
        self.loop.close()
        shutil.rmtree(self.data, ignore_errors=True)

    def poll(self, answers=None, hold=operator_link.HOLD, gone=None):
        async def one():
            return await self.remote.poll("lab", answers or [], gone or asyncio.Event(), hold)
        return self.loop.run(one())


class Pairing(Board):
    ASKED = {"host": "bob.example.org", "home": "/home/you", "top": "/data/home/you"}

    def trade(self, typed, asked=None, raw=None, challenge=None, nonce=None, target="/remote/pair"):
        """A pairing as the setup program makes it, against the board's Remote:
        (status, the answer opened when it is 200, else as given). What the call
        carried, (said, nonce, raw), is kept in self.last."""
        challenge = challenge or self.remote.pair_challenge()["challenge"]
        nonce = nonce or secrets.token_hex(16)
        mine = 2 + secrets.randbelow((PAIR.DH_P - 1) // 2 - 2)
        half = "%0512x" % pow(PAIR.DH_G, mine, PAIR.DH_P)
        if raw is None:
            raw = json.dumps({**(self.ASKED if asked is None else asked), "share": half}).encode()
        said = challenge + " " + PAIR.pairing_proof(PAIR.code_key(typed), challenge, nonce, "POST", target, raw)
        self.last = (said, nonce, raw)
        status, answer = self.remote.pair(said, nonce, raw)
        if status != 200:
            return status, answer
        self.sealed = answer
        plain = PAIR.opened(PAIR.code_key(typed), mine, challenge, nonce, half, answer)
        self.assertIsNotNone(plain, "the answer does not open with the code")
        return status, json.loads(plain)

    def test_a_code_works_once(self):
        code = self.remote.new_code("bench")
        self.assertRegex(code, r"^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$")
        status, said = self.trade(code.lower().replace("-", " "))   # however it is typed
        self.assertEqual(status, 200, said)
        self.assertEqual((said["server"], said["name"]), ("bench", "bench"))
        self.assertEqual(self.remote.server_of_key(said["key"])["id"], "bench")
        self.assertIn("app/agent_operator/agent_operator.py", said["files"])
        saved = self.remote.store.servers_file.read_text()
        self.assertNotIn(said["key"], saved)
        rec = next(s for s in self.remote.store.servers() if s["id"] == "bench")
        self.assertEqual((rec["home"], rec["top"]), ("/home/you", "/data/home/you"))
        # used: refused over a new challenge too
        self.assertEqual(self.trade(code)[0], 401)

    def test_a_wrong_or_spent_code_is_refused(self):
        self.assertEqual(self.trade("")[0], 401)
        self.assertEqual(self.trade("AAAA-BBBB-CCCC")[0], 401)
        code = self.remote.new_code("bench")
        for entry in self.remote._codes.values():
            entry["ends"] = time.monotonic() - 1   # its ten minutes are over
        status, said = self.trade(code)
        self.assertEqual(status, 401)
        self.assertIn("has run out", said["error"])
        self.assertEqual(self.remote._codes, {})

    def test_ten_wrong_codes_shut_pairing_for_the_minute(self):
        code = self.remote.new_code("bench")
        for _ in range(operator_link.PAIR_TRIES):
            self.assertEqual(self.trade("WRONG-CODE-HERE")[0], 401)
        status, said = self.trade(code)
        self.assertEqual(status, 429)
        self.assertIn("wait a minute", said["error"])
        self.remote._wrong = [t - 61 for t in self.remote._wrong]
        self.assertEqual(self.trade(code)[0], 200)   # the code was never spent

    def test_a_refused_body_leaves_the_code(self):
        code = self.remote.new_code("bench")
        good = {"home": "/h", "top": "/h", "share": "%0512x" % pow(2, 12345, operator_link.DH_P)}
        for bad in (None, [], {"home": "home/you", "top": "/x"}, {"home": "/h"}, {"home": "/h\n", "top": "/h"},
                    {**good, "share": None}, {**good, "share": "00"}, {**good, "share": "0" * 511 + "1"},
                    {**good, "share": "%0512x" % (operator_link.DH_P - 1)}, {**good, "share": "F" * 512}):
            with self.subTest(body=bad):
                self.assertEqual(self.trade(code, raw=json.dumps(bad).encode())[0], 400)
        self.assertEqual(self.trade(code, raw=b"[")[0], 400)
        self.assertEqual(self.trade(code)[0], 200)
        self.assertEqual(self.remote._wrong, [])

    def test_a_proof_is_good_once_for_its_own_call_and_challenge(self):
        code = self.remote.new_code("bench")
        # a challenge that is not one the board made for a pairing (the Mac operator's, a server's, one
        # with another mark) or one past its minute is turned away with a new one, and no code is checked
        challenge = self.remote.pair_challenge()["challenge"]
        made, _, mark = challenge.rpartition(".")
        old = "%d.%s" % (int(time.monotonic()) - int(operator_link.CHALLENGE_LIFE) - 2, secrets.token_hex(16))
        for other in (self.remote.mac_challenge(), self.remote.mac_challenge("lab"),
                      made + "." + ("0" if mark[0] != "0" else "1") + mark[1:],
                      old + "." + self.remote._mark(old, operator_link.PAIRING)):
            with self.subTest(challenge=other):
                status, said = self.trade(code, challenge=other)
                self.assertEqual(status, 401)
                self.assertTrue(self.remote.pair_live(said["challenge"] + " " + "0" * 64, "0" * 32))
        self.assertEqual(self.remote._wrong, [])
        # a proof over another body, nonce or call is a wrong code
        raw = json.dumps({**self.ASKED, "share": "%0512x" % pow(2, 99991, operator_link.DH_P)}).encode()
        other = json.dumps({**json.loads(raw), "home": "/elsewhere"}).encode()
        for sent, nonce, target in ((other, None, "/remote/pair"), (raw, secrets.token_hex(16), "/remote/pair"),
                                    (raw, None, "/remote/pair?again=1")):
            challenge, proven = self.remote.pair_challenge()["challenge"], secrets.token_hex(16)
            said = challenge + " " + PAIR.pairing_proof(PAIR.code_key(code), challenge, proven, "POST", target, raw)
            self.assertEqual(self.remote.pair(said, nonce or proven, sent)[0], 401)
        self.assertEqual(len(self.remote._wrong), 3)
        # the right one works once; made again, it is refused, and so is its challenge with a new proof
        status, _ = self.trade(code)
        self.assertEqual(status, 200)
        said, nonce, raw = self.last
        self.assertEqual(self.remote.pair(said, nonce, raw)[0], 401)
        again = self.remote.new_code("bench")
        self.assertEqual(self.trade(again, challenge=said.partition(" ")[0])[0], 401)
        self.assertEqual(self.trade(again)[0], 200)

    def test_the_answer_is_sealed_with_the_code(self):
        code = self.remote.new_code("bench")
        status, said = self.trade(code)
        self.assertEqual(status, 200)
        self.assertEqual(sorted(self.sealed), ["nonce", "seal", "sealed", "share"])
        heard = json.dumps(self.sealed)
        for secret in (said["key"], said["operator_key"], "agent_operator.py"):
            self.assertNotIn(secret, heard)
        # whoever answers for the board without the code cannot seal it: another code's seal does not open
        _, nonce, raw = self.last
        challenge = self.last[0].partition(" ")[0]
        half = json.loads(raw)["share"]
        forged = operator_link.seal_pairing(operator_link.code_key("OTHER-CODE-HERE"), challenge, nonce, half,
                                            b'{"key": "x"}')
        for exponent in (1, 2, secrets.randbelow(operator_link.DH_P)):
            self.assertIsNone(PAIR.opened(PAIR.code_key(code), exponent, challenge, nonce, half, forged))
        # and the code alone, without this pairing's half of the exchange, opens nothing
        self.assertIsNone(PAIR.opened(PAIR.code_key(code), 2, challenge, nonce, half, self.sealed))
        # both sides make the same keys and stream
        key, secret = operator_link.code_key(code), 7 ** 300 % operator_link.DH_P
        self.assertEqual(operator_link.pairing_keys(key, secret, challenge, nonce, "a" * 32, half, half),
                         PAIR.pairing_keys(key, secret, challenge, nonce, "a" * 32, half, half))
        self.assertEqual(operator_link.pairing_stream(b"k" * 32, b"x" * 100), PAIR.pairing_stream(b"k" * 32, b"x" * 100))
        self.assertEqual(operator_link.pairing_proof(key, challenge, nonce, "POST", "/remote/pair", raw),
                         PAIR.pairing_proof(key, challenge, nonce, "POST", "/remote/pair", raw))
        self.assertEqual(operator_link.DH_P, PAIR.DH_P)

    def test_no_code_without_a_name_from_the_mac(self):
        before = self.remote.store.servers_file.read_text()
        for missing in (None, "", "   ", "\n\t"):
            with self.subTest(name=missing):
                with self.assertRaises(ValueError) as refused:
                    self.remote.new_code(missing)
                self.assertIn("facilitator remote pair --name NAME", str(refused.exception))
        with self.assertRaises(TypeError):
            self.remote.new_code()
        # nothing was made or saved, and the paired server is as it was
        self.assertEqual(self.remote._codes, {})
        self.assertEqual(self.remote.store.servers_file.read_text(), before)
        self.assertEqual(self.remote.server_of_key("server-key")["id"], "lab")

    def test_the_host_name_a_server_sends_is_never_its_name(self):
        # a server that calls itself lab, the name of one already paired,
        # pairs under the name the Mac gave its code and leaves lab alone
        said = self.trade(self.remote.new_code("bench"), {**self.ASKED, "host": "lab"})[1]
        self.assertEqual((said["server"], said["name"]), ("bench", "bench"))
        self.assertEqual(self.remote.server_of_key("server-key")["id"], "lab")
        self.assertEqual(sorted(s["id"] for s in self.remote.store.servers()), ["bench", "lab"])

    def test_a_name_given_on_the_mac_and_pairing_it_again(self):
        # a new name pairs a new server
        first = self.trade(self.remote.new_code("Lab box"))[1]
        self.assertEqual((first["server"], first["name"]), ("lab-box", "Lab box"))
        self.assertEqual(self.remote.server_of_key("server-key")["id"], "lab")
        # the same name again, in any case, is that server paired again
        again = self.trade(self.remote.new_code("lab BOX"), {**self.ASKED, "host": "elsewhere"})[1]
        self.assertEqual(again["server"], "lab-box")
        self.assertIsNone(self.remote.server_of_key(first["key"]))   # the old key is over
        self.assertEqual(self.remote.server_of_key(again["key"])["id"], "lab-box")
        self.assertEqual([s["id"] for s in self.remote.store.servers()].count("lab-box"), 1)
        # and so is the name of a server paired before, given on the Mac
        lab = next(s for s in self.remote.store.servers() if s["id"] == "lab")
        other = self.trade(self.remote.new_code("lab"), {**self.ASKED, "host": "bob.example.org"})[1]
        self.assertEqual((other["server"], other["name"]), ("lab", "lab"))
        self.assertIsNone(self.remote.server_of_key("server-key"))
        self.assertEqual(self.remote.server_of_key(other["key"])["id"], "lab")
        rec = next(s for s in self.remote.store.servers() if s["id"] == "lab")
        self.assertEqual(rec["added"], lab["added"])
        self.assertEqual(sorted(s["id"] for s in self.remote.store.servers()), ["lab", "lab-box"])

    def test_only_a_few_codes_wait_at_once(self):
        codes = [self.remote.new_code(f"bench {n}") for n in range(operator_link.CODES_HELD + 3)]
        self.assertEqual(len(self.remote._codes), operator_link.CODES_HELD)
        self.assertEqual(self.trade(codes[0])[0], 401)   # the oldest went first
        self.assertEqual(self.trade(codes[-1])[0], 200)


LISTING = {"path": "/home/you", "name": "you", "short": "~", "top": "/home/you", "parent": None,
           "trail": [{"name": "you", "path": "/home/you"}],
           "dirs": [{"name": "app", "path": "/home/you/app", "modified": 1.5, "items": 3}],
           "more": 0, "cut": False, "unreadable": False}


class Questions(Board):
    def test_a_question_reaches_a_poll_and_its_answer_comes_back(self):
        held = self.poll()
        time.sleep(0.2)   # the poll is waiting now
        got = {}
        asker = threading.Thread(target=lambda: got.update(r=self.remote.list_dirs("lab", "", "")))
        asker.start()
        asks = held.result(timeout=5)
        self.assertEqual([(a["op"], a["args"]) for a in asks], [("dirs", ["", ""])])
        # the next poll carries the answer, with a field no page should see
        nxt = self.poll([{"id": asks[0]["id"], "answer": {**LISTING, "html": "<b>x</b>"}}], hold=0)
        asker.join(timeout=5)
        self.assertEqual(nxt.result(timeout=5), [])
        status, answer = got["r"]
        self.assertEqual(status, 200)
        self.assertEqual(answer["machine"], "lab")
        self.assertEqual(answer["dirs"], LISTING["dirs"])
        self.assertNotIn("html", answer)

    def test_a_server_that_is_not_connected_is_not_asked(self):
        self.assertEqual(self.remote.list_dirs("lab", "", ""), (400, {"error": "lab is not connected"}))
        self.assertEqual(self.remote.list_dirs("nope", "", ""), (400, {"error": "no such machine"}))
        self.assertFalse(self.remote.machines()[0]["online"])

    def test_a_question_past_its_time(self):
        held = self.poll(hold=3)
        time.sleep(0.2)
        status, said = self.remote.ask("lab", "dirs", "", "", timeout=0.5)
        self.assertEqual((status, said), (400, {"error": "lab took too long to answer"}))
        held.result(timeout=5)

    def test_only_the_three_questions(self):
        self.poll(hold=2)
        time.sleep(0.2)
        self.assertEqual(self.remote.ask("lab", "run", "rm -rf ~")[0], 400)

    def test_an_error_from_the_server_and_an_answer_out_of_shape(self):
        for answer, want in (({"id": None, "error": "outside the home folder"}, (400, {"error": "outside the home folder"})),
                             ({"id": None, "answer": {"path": 3}}, (400, {"error": "the server's answer could not be read"}))):
            with self.subTest(answer=answer):
                held = self.poll()
                time.sleep(0.2)
                got = {}
                asker = threading.Thread(target=lambda: got.update(r=self.remote.list_dirs("lab", "/", "")))
                asker.start()
                asks = held.result(timeout=5)
                self.poll([{**answer, "id": asks[0]["id"]}], hold=0).result(timeout=5)
                asker.join(timeout=5)
                self.assertEqual(got["r"], want)

    def test_one_servers_poll_cannot_answer_anothers_question(self):
        operator_link.Store(self.data).save_servers([record("lab", "server-key"), record("farm", "farm-key")])
        self.remote.reload()
        held = self.poll()
        time.sleep(0.2)
        got = {}
        asker = threading.Thread(target=lambda: got.update(r=self.remote.describe("lab", "/home/you/app")))
        asker.start()
        asks = held.result(timeout=5)

        async def farm():
            return await self.remote.poll("farm", [{"id": asks[0]["id"], "answer": {"path": "/x", "name": "x"}}],
                                          asyncio.Event(), 0)
        self.loop.run(farm()).result(timeout=5)
        self.assertNotIn("r", got)
        self.poll([{"id": asks[0]["id"], "answer": {"path": "/home/you/app", "name": "app", "git": None}}],
                  hold=0).result(timeout=5)
        asker.join(timeout=5)
        self.assertEqual(got["r"], (200, {"path": "/home/you/app", "name": "app", "git": None}))

    def test_a_poll_goes_home_when_its_peer_does_or_the_board_stops(self):
        gone = asyncio.Event()
        held = self.poll(gone=gone)
        time.sleep(0.2)
        self.assertTrue(self.remote.is_up("lab"))
        self.loop.loop.call_soon_threadsafe(gone.set)
        self.assertEqual(held.result(timeout=3), [])
        held = self.poll()
        time.sleep(0.2)
        began = time.monotonic()
        self.remote.stop()
        self.assertEqual(held.result(timeout=3), [])
        self.assertLess(time.monotonic() - began, 2)


class StreamQuestion(Board):
    """The board's question to this Mac's operator for the stream's sentence (Remote.stream_line), answered on a later poll."""

    def poll_of(self, answers=None, hold=operator_link.HOLD, version=operator_link.STREAM_VERSION):
        async def one():
            return await self.remote.poll_mac(answers or [], asyncio.Event(), hold, str(version))
        return self.loop.run(one())

    def ask(self, packet="Work is running on 1 card: [[A]].", answer=None, **told):
        held = self.poll_of(**told)
        time.sleep(0.2)
        got = {}
        asker = threading.Thread(target=lambda: got.update(r=self.remote.stream_line(packet)))
        asker.start()
        asks = held.result(timeout=5)
        if answer is not None:
            self.poll_of([{**answer, "id": asks[0]["id"]}], hold=0).result(timeout=5)
        asker.join(timeout=5)
        return asks, got.get("r")

    def test_the_packet_reaches_the_poll_and_the_sentence_comes_back(self):
        asks, said = self.ask(answer={"answer": {"text": "[[A]] finished.", "extra": 1}})
        self.assertEqual([(a["op"], a["args"]) for a in asks], [("stream-line", ["Work is running on 1 card: [[A]]."])])
        self.assertEqual(said, (200, {"text": "[[A]] finished."}))

    def test_an_error_or_an_answer_out_of_shape_is_no_sentence(self):
        for answer, want in (({"error": "the stream's sentence could not be written"},
                              (400, {"error": "the stream's sentence could not be written"})),
                             ({"answer": {"text": 5}}, (400, {"error": "the operator's answer could not be read"})),
                             ({"answer": {"text": "x" * 3000}}, (400, {"error": "the operator's answer could not be read"})),
                             ({"answer": "text"}, (400, {"error": "the operator's answer could not be read"}))):
            with self.subTest(answer=answer):
                self.assertEqual(self.ask(answer=answer)[1], want)

    def test_an_operator_older_than_the_question_or_not_heard_from_is_never_asked(self):
        status, said = self.remote.stream_line("a packet")
        self.assertEqual(status, 400, said)
        held = self.poll_of(version=operator_link.STREAM_VERSION - 1)
        time.sleep(0.2)
        status, said = self.remote.stream_line("a packet")
        self.assertEqual(status, 400)
        self.assertIn("older", said["error"])
        self.assertEqual(held.result(timeout=15), [])

    def test_a_packet_that_is_empty_or_too_long_is_not_sent(self):
        for packet in ("", None, "x" * (operator_link.STREAM_PACKET_MAX + 1)):
            self.assertEqual(self.remote.stream_line(packet)[0], 400)

    def test_the_version_that_answers_it(self):
        self.assertFalse(operator_link.writes_streams(None))
        self.assertFalse(operator_link.writes_streams(str(operator_link.STREAM_VERSION - 1)))
        self.assertTrue(operator_link.writes_streams(str(operator_link.STREAM_VERSION)))


class WorkerMoves(Board):
    """The agent's call to move a running worker, put to the operator of the lane's machine over its poll."""

    def poll_of(self, sid, answers=None, hold=operator_link.HOLD, version=operator_link.WORKER_MOVE_VERSION):
        """One poll of the operator of the server sid, this Mac's when sid is None, that says which version it is."""
        async def one():
            if sid is None:
                return await self.remote.poll_mac(answers or [], asyncio.Event(), hold, str(version))
            return await self.remote.poll(sid, answers or [], asyncio.Event(), hold, str(version), True)
        return self.loop.run(one())

    def move(self, sid, also=False, answer=None, **told):
        """A call made on a thread of its own while the operator holds a poll, and answered by the poll after: the
        questions the operator took, and what the call answered."""
        held = self.poll_of(sid)
        time.sleep(0.2)
        got = {}
        asker = threading.Thread(target=lambda: got.update(r=self.remote.move_worker(sid, "demo", "opus-irm-15-1",
                                                                                    "a1", "m2", also)))
        asker.start()
        asks = held.result(timeout=5)
        if answer is not None:
            self.poll_of(sid, [{**answer, "id": asks[0]["id"]}], hold=0).result(timeout=5)
        asker.join(timeout=5)
        return asks, got.get("r")

    def test_a_move_reaches_a_servers_poll_and_its_answer_comes_back_in_the_shape_the_agent_is_told(self):
        asks, said = self.move("lab", answer={"answer": {"ok": True, "from": "m1", "html": "<b>x</b>"}})
        self.assertEqual([(a["op"], a["args"]) for a in asks],
                         [("worker-card", ["demo", "opus-irm-15-1", "a1", "m2", ""])])
        self.assertEqual(said, (200, {"from": "m1"}))
        asks, said = self.move("lab", also=True, answer={"answer": {"ok": True, "from": None, "unchanged": True}})
        self.assertEqual(asks[0]["args"][-1], "1")
        self.assertEqual(said, (200, {"from": None, "unchanged": True}))

    def test_a_move_reaches_this_macs_poll_the_same_way(self):
        asks, said = self.move(None, answer={"answer": {"ok": True, "from": "m1"}})
        self.assertEqual([(a["op"], a["args"]) for a in asks],
                         [("worker-card", ["demo", "opus-irm-15-1", "a1", "m2", ""])])
        self.assertEqual(said, (200, {"from": "m1"}))

    def test_the_operators_refusal_comes_back_in_its_own_words_and_an_answer_out_of_shape_is_dropped(self):
        for sid in ("lab", None):
            for answer, want in (({"error": "no worker of this project's agent runs under that ID"},
                                  (400, {"error": "no worker of this project's agent runs under that ID"})),
                                 ({"error": "x" * 500}, (400, {"error": "x" * 200})),
                                 ({"answer": {"ok": False}}, (400, {"error": "the operator's answer could not be read"})),
                                 ({"answer": {"ok": True, "from": 5}}, (400, {"error": "the operator's answer could not be read"})),
                                 ({"answer": {"ok": True, "from": "x" * 300}}, (400, {"error": "the operator's answer could not be read"})),
                                 ({"answer": "moved"}, (400, {"error": "the operator's answer could not be read"}))):
                with self.subTest(sid=sid, answer=answer):
                    self.assertEqual(self.move(sid, answer=answer)[1], want)

    def test_an_operator_older_than_the_question_or_not_heard_from_is_told_of_and_never_asked(self):
        # never polled: no version is known, so it is not connected
        self.assertEqual(self.remote.move_worker("lab", "demo", "a", "a1", "m2", False),
                         (400, {"error": "lab's operator is not connected, so no worker can be moved now: try again in "
                                         "a moment"}))
        self.assertEqual(self.remote.move_worker(None, "demo", "a", "a1", "m2", False),
                         (400, {"error": "This Mac's operator is not connected, so no worker can be moved now: try "
                                         "again in a moment"}))
        for sid in ("lab", None):
            for version in (operator_link.WORKER_MOVE_VERSION - 1, 36):
                with self.subTest(sid=sid, version=version):
                    self.poll_of(sid, version=version, hold=0).result(timeout=5)
                    status, said = self.remote.move_worker(sid, "demo", "a", "a1", "m2", False)
                    name = "lab" if sid else "This Mac"
                    self.assertEqual((status, said), (400, {"error": name + "'s operator is older than this board and "
                                                                     "cannot move a worker: it keeps the card the "
                                                                     "worker was started for until it ends"}))
                    # nothing was put to its poll
                    ch = self.remote.channels["lab"] if sid else self.remote.mac
                    self.assertEqual(ch.asks, [])
                    self.assertEqual(ch.waiting, {})

    def test_a_server_that_went_quiet_a_question_past_its_time_and_a_machine_that_is_not_one_are_refused(self):
        held = self.poll_of("lab", hold=0)
        held.result(timeout=5)
        time.sleep(0.1)
        ch = self.remote.channels["lab"]
        ch.seen -= operator_link.GRACE + 1            # its last poll ended some time ago
        self.assertEqual(self.remote.move_worker("lab", "demo", "a", "a1", "m2", False),
                         (400, {"error": "lab is not connected"}))
        self.assertEqual(self.remote.move_worker("nope", "demo", "a", "a1", "m2", False),
                         (400, {"error": "no such machine"}))
        held = self.poll_of("lab", hold=3)
        time.sleep(0.2)
        with mock.patch.object(operator_link, "ASK_TIMEOUT", 0.4):
            self.assertEqual(self.remote.move_worker("lab", "demo", "a", "a1", "m2", False),
                             (400, {"error": "lab took too long to answer"}))
        held.result(timeout=5)

    def test_one_servers_poll_cannot_answer_anothers_move(self):
        operator_link.Store(self.data).save_servers([record("lab", "server-key"), record("farm", "farm-key")])
        self.remote.reload()
        held = self.poll_of("lab")
        time.sleep(0.2)
        got = {}
        asker = threading.Thread(target=lambda: got.update(r=self.remote.move_worker("lab", "demo", "a", "a1", "m2", False)))
        asker.start()
        asks = held.result(timeout=5)

        async def farm():
            return await self.remote.poll("farm", [{"id": asks[0]["id"], "answer": {"ok": True, "from": "m5"}}],
                                          asyncio.Event(), 0, str(operator_link.WORKER_MOVE_VERSION), True)
        self.loop.run(farm()).result(timeout=5)
        self.assertNotIn("r", got)
        self.poll_of("lab", [{"id": asks[0]["id"], "answer": {"ok": True, "from": "m1"}}], hold=0).result(timeout=5)
        asker.join(timeout=5)
        self.assertEqual(got["r"], (200, {"from": "m1"}))


class Shapes(unittest.TestCase):
    def test_the_pickers_shape_only(self):
        self.assertEqual(operator_link.clean_listing(LISTING), LISTING)
        for bad in (None, [], {**LISTING, "path": 3}, {**LISTING, "dirs": "x"},
                    {**LISTING, "dirs": [{"name": "a", "path": "/a", "modified": "x", "items": 1}]},
                    {**LISTING, "dirs": [{"name": "a", "path": "/a", "modified": 1, "items": -1}]},
                    {**LISTING, "trail": [{"name": 1, "path": "/"}]}, {**LISTING, "more": True},
                    {**LISTING, "dirs": [{**LISTING["dirs"][0]}] * (operator_link.ROWS_MAX + 1)}):
            with self.subTest(answer=str(bad)[:60]):
                self.assertIsNone(operator_link.clean_listing(bad))
        self.assertEqual(operator_link.clean_made({"ok": True, "name": "n", "path": "/p", "x": 1}),
                         {"ok": True, "name": "n", "path": "/p"})
        self.assertIsNone(operator_link.clean_described({"path": "rel", "name": "x"}))
        self.assertIsNone(operator_link.clean_described({"path": "/p", "name": "x", "git": "rel"}))


class Keys(unittest.TestCase):
    def setUp(self):
        self.data = scratch("rl-keys-")
        operator_link.Store(self.data).save_servers([record("lab", "server-key", home="/home/you")])
        self.remote = operator_link.Remote(self.data, CLONE)
        self.remote.reload()

    def tearDown(self):
        shutil.rmtree(self.data, ignore_errors=True)

    def test_a_server_key_names_its_server(self):
        self.assertEqual(self.remote.server_of_key("server-key")["id"], "lab")
        self.assertIsNone(self.remote.server_of_key("not it"))
        self.assertIsNone(self.remote.server_of_key(""))

    def test_a_minted_key_names_its_lane_and_the_file_holds_only_its_hash(self):
        key = self.remote.mint("demo", "lab")
        self.assertEqual(self.remote.lane_of(key), ("demo", "lab"))
        self.assertIsNone(self.remote.lane_of(key + "x"))
        self.assertIsNone(self.remote.lane_of("server-key"))
        held = self.remote.store.keys_file.read_text()
        self.assertNotIn(key, held)
        self.assertIn(operator_link.digest(key), held)
        self.assertEqual(stat.S_IMODE(os.stat(self.remote.store.keys_file).st_mode), 0o600)

    def test_a_new_key_ends_the_lanes_old_one(self):
        first = self.remote.mint("demo", "lab")
        second = self.remote.mint("demo", "lab")
        self.assertIsNone(self.remote.lane_of(first))
        self.assertEqual(self.remote.lane_of(second), ("demo", "lab"))

    def test_a_server_is_listed_for_the_picker_at_its_real_home(self):
        recs = self.remote.store.servers()
        self.remote.store.save_servers([{**recs[0], "home": "/home/you", "top": "/data/home/you"}])
        self.remote.reload()
        machine = self.remote.machines()[0]
        self.assertEqual((machine["id"], machine["kind"], machine["online"]), ("lab", "server", False))
        self.assertEqual((machine["top"], machine["home"]), ("/data/home/you", "/data/home/you"))
        self.assertEqual(machine["places"], [{"id": "home", "name": "you", "path": "/data/home/you"}])

    def test_a_forgotten_servers_keys_go(self):
        key = self.remote.mint("demo", "lab")
        self.assertTrue(self.remote.forget_server("lab"))
        self.assertFalse(self.remote.forget_server("lab"))
        self.assertIsNone(self.remote.lane_of(key))
        self.assertIsNone(self.remote.server_of_key("server-key"))
        self.assertEqual(self.remote.store.keys(), {})
        self.assertEqual(self.remote.status(), {})


class Updates(Board):
    def test_what_an_update_hands_out_is_the_pairings_files_and_no_key(self):
        said = self.remote.update_answer()
        self.assertEqual(set(said), {"files", "files_sha256", "agents", "python"})
        self.assertEqual(said["files"], operator_link.bundle(CLONE))
        self.assertEqual(said["files_sha256"], operator_link.files_digest(said["files"]))
        self.assertIsNone(said["agents"])
        self.assertEqual(said["python"], [3, 7])
        (self.data / "operator" / "agents").mkdir(parents=True)
        (self.data / "operator" / "agents" / "chosen.json").write_text(json.dumps({"claude": True, "codex": False}))
        self.assertEqual(self.remote.update_answer()["agents"], {"claude": True, "codex": False})
        text = json.dumps(said)
        self.assertNotIn("server-key", text)
        self.assertNotIn(operator_link.digest("server-key"), text)

    def test_a_missing_file_is_an_error_not_a_short_bundle(self):
        scratch_clone = scratch("rl-clone-")
        try:
            remote = operator_link.Remote(self.data, scratch_clone)
            with self.assertRaises(OSError):
                remote.update_answer()
            with self.assertRaises(OSError):
                remote.updater_program()
        finally:
            shutil.rmtree(scratch_clone, ignore_errors=True)

    def test_the_update_program_is_the_bundles_own_with_its_files_digest_written_in(self):
        program = self.remote.updater_program()
        written = b'\nFILES_SHA256 = "' + operator_link.files_digest(operator_link.bundle(CLONE)).encode() + b'"\n'
        self.assertEqual(program.replace(written, operator_link.FILES_LINE), (CLONE / operator_link.UPDATER).read_bytes())
        # the program a server later runs from its own folder is the bundle's, with no digest written in
        self.assertEqual(operator_link.bundle(CLONE)[operator_link.UPDATER][0].encode(),
                         (CLONE / operator_link.UPDATER).read_bytes())
        self.assertNotEqual(program, self.remote.setup_program())
        self.assertIn(operator_link.UPDATE_TARGET, operator_link.DOOR_ROUTES)
        self.assertIn(operator_link.UPDATE_TARGET, operator_link.KNOWN_ROUTES)

    def test_a_server_is_found_by_its_name_in_any_case(self):
        self.assertEqual(self.remote.server_named("LAB")["id"], "lab")
        self.assertEqual(self.remote.server_named(" lab ")["id"], "lab")
        for name in ("", "lab2", None):
            self.assertIsNone(self.remote.server_named(name))
        # what it hands back is the name and the id and no key, and changing it changes nothing
        self.assertEqual(self.remote.server_named("lab"), {"id": "lab", "name": "lab"})
        self.remote.server_named("lab")["name"] = "other"
        self.assertEqual(self.remote.server_named("lab")["name"], "lab")


class Lanes(unittest.TestCase):
    PROJECTS = [{"id": "app", "name": "App", "dir": "/home/you/app", "git": "/home/you/app/.git"},
                {"id": "app-web", "name": "Web", "dir": "/home/you/app/web"},
                {"id": "notes", "name": "Notes", "dir": "/home/you/notes"}]

    def test_the_deepest_folder_holding_the_path_wins(self):
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, "/home/you/app/web/src")[0], ["app-web"])
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, "/home/you/app/api")[0], ["app"])
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, "/home/you/application")[0], [])

    def test_a_worktree_finds_its_project_by_repository(self):
        found, _ = operator_link.resolve_lane(self.PROJECTS, "/home/you/wt/app-fix", git="/home/you/app/.git")
        self.assertEqual(found, ["app"])

    def test_a_named_board_by_id_or_name(self):
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, name="notes")[0], ["notes"])
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, name="web")[0], ["app-web"])
        self.assertEqual(operator_link.resolve_lane(self.PROJECTS, name="nope"), ([], "project_unknown"))



if __name__ == "__main__":
    unittest.main()
