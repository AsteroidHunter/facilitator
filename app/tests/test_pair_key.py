"""The setup program (app/agent_operator/pair.py) on a server, against a stand-in for
the board's agent door over TCP: the server's key the board answers is kept
only when it is the shape of the board's keys.

  refused   a key with a quote and a line break, one too short, one too long
            and one with a space each stop with the line that nothing was
            changed, before anything is written here, and are never printed
  kept      a key as the board makes them is kept in ~/.facilitator/server.key
            for the account alone, as before, and the operator's key beside it
            in operator.key; an answer with no operator key, or one of another
            shape, stops with the same line and writes nothing
  moved     a server set up by the old pairing, its link program running from
            the skill with its link.* files, is moved over by pairing again:
            the old program is stopped and removed with its files, and the
            operator is put in ~/.facilitator/operator and started
  files     files that are not the ones whose SHA-256 the door wrote in the
            program stop with one line, before anything is written here
  proof     the code is in no byte the program sends, in any spelling, nor is
            the SHA-256 the board keeps of it, and no call carries a bearer:
            the first asks for a challenge, the second proves the code over it
  sealed    an answer nobody sealed (the keys as plain JSON, to the first call
            or to the proof), one sealed with another code, one whose sealed
            bytes or seal were changed, and a sealed answer of an earlier
            pairing sent again over the same challenge each stop with the line
            that it did not come from the board, and write nothing
  listener  what crosses the wire in a pairing that works holds neither key
            nor the files, and the answer does not open with the code alone
  line      the pairing line runs the program curl fetched only when its
            SHA-256 is the one after it, in sh, bash and zsh: another program
            says so in one line and runs nothing; the right one runs with the
            board's address as its one argument

    python3 -B -m unittest tests/test_pair_key.py
"""

import base64
import contextlib
import hashlib
import hmac
import http.server
import importlib.machinery
import importlib.util
import io
import json
import os
import secrets
import shutil
import socket
import struct
import stat
import subprocess
import sys
import tempfile
import time
import threading
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLONE = HERE.parent.parent
PAIR = CLONE / "app" / "agent_operator" / "pair.py"
UNREADABLE = "The board's answer could not be read; nothing was changed here."
NOT_THE_FILES = "The files that came back did not match the ones on your Mac, so nothing was changed here."
NOT_THE_PROGRAM = "The setup program did not match the one on your Mac, so nothing was run."
NOT_SEALED = ("The answer was not sealed with your pairing code, so it did not come from your board,\n"
              "and nothing was changed here. Check that Tailscale is on here, then run\n"
              "facilitator remote pair --name NAME on the Mac for a new code and run its line again.")
CODE = "CODE-1234"
sys.path.insert(0, str(CLONE / "app"))
import operator_link  # noqa: E402

# the operator, stood in for: started, it says it is connected
LINK = ("import json, os, sys\n"
        "if sys.argv[1:2] == ['start']:\n"
        "    top = os.path.join(os.path.expanduser('~'), '.facilitator')\n"
        "    with open(os.path.join(top, 'operator.state'), 'w') as f:\n"
        "        json.dump({'connected': True}, f)\n")

# the link program an earlier pairing left, stood in for: run holds the lock
# with its pid in it, as the real one did, and stop ends it
OLD_LINK = ("import fcntl, os, signal, sys, time\n"
            "top = os.path.join(os.path.expanduser('~'), '.facilitator')\n"
            "lock = os.path.join(top, 'link.lock')\n"
            "if sys.argv[1:2] == ['run']:\n"
            "    fd = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)\n"
            "    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)\n"
            "    os.pwrite(fd, str(os.getpid()).encode(), 0)\n"
            "    time.sleep(120)\n"
            "if sys.argv[1:2] == ['stop']:\n"
            "    os.kill(int(open(lock).read()), signal.SIGTERM)\n")

BAD_KEYS = (
    ("a quote and a line break", "k-" + "x" * 40 + '"\nheader = "X: y'),
    ("too short", "short-" + "q" * 13),
    ("too long", "long-" + "q" * 96),
    ("a space", "spaced " + "q" * 30),
)


class Board(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


# the files the stand-in board sends with the key, whose SHA-256 the door
# writes in the program it hands out
FILES = {"app/agent_operator/agent_operator.py": [LINK, 0o700]}


def filled(files=FILES):
    """The setup program as the door hands it out with those files."""
    text = PAIR.read_bytes()
    assert operator_link.FILES_LINE in text
    return text.replace(operator_link.FILES_LINE,
                        b'\nFILES_SHA256 = "' + operator_link.files_digest(files).encode() + b'"\n', 1)


def new_challenge():
    return "%d.%s.%s" % (int(time.monotonic()), secrets.token_hex(16), secrets.token_hex(16))


class Handler(http.server.BaseHTTPRequestHandler):
    """The board's door, stood in for with the board's own pairing (operator_link):
    a call with no proof gets a challenge, a proof of CODE gets the answer
    sealed with it. answer says how it answers instead: plain, the keys as
    plain JSON to the proof; plain-first, the same to the first call;
    other-code, sealed with another code; changed, a byte of the sealed answer
    changed; reseal, the seal changed; again, the first sealed answer it gave,
    sent again."""
    key = None
    operator_key = "0123456789abcdef" * 4
    seen = []
    calls = []
    sent = []
    files = FILES
    program = b""
    answer = "sealed"
    challenge = None

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("content-length", str(len(Handler.program)))
        self.end_headers()
        self.wfile.write(Handler.program)

    def reply(self, status, said):
        raw = said if isinstance(said, bytes) else json.dumps(said).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(length)
        said = self.headers.get(operator_link.PAIRING_HEADER) or ""
        nonce = self.headers.get(operator_link.NONCE_HEADER) or ""
        Handler.seen.append((self.command, self.path, self.headers.get("authorization"), bool(said)))
        Handler.calls.append((said, nonce, body))
        plain = json.dumps({"server": "lab", "name": "lab", "key": Handler.key, "files": Handler.files,
                            **({"operator_key": Handler.operator_key} if Handler.operator_key is not None else {})
                            }).encode()
        if Handler.answer == "plain-first" or (Handler.answer == "plain" and said):
            return self.reply(200, plain)
        if not said:
            return self.reply(401, {"error": "a challenge", "challenge": Handler.challenge or new_challenge()})
        challenge, _, proof = said.partition(" ")
        key = operator_link.code_key(CODE)
        if not hmac.compare_digest(operator_link.pairing_proof(key, challenge, nonce, "POST", self.path, body), proof):
            return self.reply(401, {"error": "that code is not known"})
        if Handler.answer == "again":
            return self.reply(200, Handler.sent[0])
        sealer = operator_link.code_key("OTHER-CODE") if Handler.answer == "other-code" else key
        sealed = operator_link.seal_pairing(sealer, challenge, nonce, json.loads(body)["share"], plain)
        if Handler.answer == "changed":
            box = bytearray(base64.b64decode(sealed["sealed"]))
            box[len(box) // 2] ^= 1
            sealed["sealed"] = base64.b64encode(bytes(box)).decode()
        if Handler.answer == "reseal":
            sealed["seal"] = ("0" if sealed["seal"][0] != "0" else "1") + sealed["seal"][1:]
        Handler.sent.append(sealed)
        self.reply(200, sealed)


class Wire:
    """A listener on the wire between the program and the board: forwards
    every connection and keeps every byte each way."""

    def __init__(self, target_port):
        self.target = target_port
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(16)
        self.port = self.listener.getsockname()[1]
        self.sent, self.answered = bytearray(), bytearray()
        self.lock = threading.Lock()
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                near, _ = self.listener.accept()
            except OSError:
                return
            threading.Thread(target=self._carry, args=(near,), daemon=True).start()

    def _carry(self, near):
        with near, socket.create_connection(("127.0.0.1", self.target), timeout=10) as far:
            back = threading.Thread(target=self._pump, args=(far, near, self.answered), daemon=True)
            back.start()
            self._pump(near, far, self.sent)
            back.join(10)

    def _pump(self, a, b, kept):
        try:
            while True:
                data = a.recv(65536)
                if not data:
                    break
                with self.lock:
                    kept.extend(data)
                b.sendall(data)
        except OSError:
            pass
        finally:
            for s in (a, b):
                try:
                    s.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def close(self):
        self.listener.close()


def load_pair():
    spec = importlib.util.spec_from_file_location("pair_under_test", PAIR)
    pair = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pair)
    return pair


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ServerKey(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp(prefix="pk-", dir="/tmp")).resolve()
        self.work = Path(tempfile.mkdtemp(prefix="pk-work-", dir="/tmp")).resolve()
        self.board = Board(("127.0.0.1", free_port()), Handler)
        self.door = f"http://127.0.0.1:{self.board.server_address[1]}"
        threading.Thread(target=self.board.serve_forever, daemon=True).start()
        Handler.key, Handler.seen, Handler.files, Handler.program = None, [], FILES, b""
        Handler.operator_key = "0123456789abcdef" * 4
        Handler.calls, Handler.sent, Handler.answer, Handler.challenge = [], [], "sealed", None

    def tearDown(self):
        self.board.shutdown()
        self.board.server_close()
        shutil.rmtree(self.home, ignore_errors=True)
        shutil.rmtree(self.work, ignore_errors=True)

    def pair(self, door=None, home=None):
        """The setup program as the door hands it out and the person runs it,
        the code on standard input since there is no terminal: a session of
        its own has none."""
        program = self.work / "pair.py"
        program.write_bytes(filled())
        return subprocess.run([sys.executable, "-B", str(program), door or self.door], input=CODE + "\n",
                              env={**os.environ, "HOME": str(home or self.home)}, capture_output=True, text=True,
                              timeout=60, start_new_session=True)

    def test_trade_stops_on_a_key_this_server_cannot_use(self):
        pair = load_pair()
        for kind, bad in BAD_KEYS:
            with self.subTest(key=kind):
                Handler.key = bad
                with contextlib.redirect_stdout(io.StringIO()) as printed, self.assertRaises(SystemExit) as stopped:
                    pair.trade(self.door, CODE)
                self.assertEqual(stopped.exception.code, 1)
                self.assertEqual(printed.getvalue(), UNREADABLE + "\n")

    def test_a_key_this_server_cannot_use_writes_nothing(self):
        for kind, bad in BAD_KEYS:
            with self.subTest(key=kind):
                Handler.key = bad
                r = self.pair()
                self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                self.assertEqual(r.stdout.strip().splitlines()[-1], UNREADABLE)
                self.assertNotIn(bad, r.stdout + r.stderr)
                self.assertFalse((self.home / ".facilitator" / "server.key").exists())
                self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])
        self.assertEqual(len(Handler.seen), 2 * len(BAD_KEYS))

    def test_a_key_as_the_board_makes_them_is_kept(self):
        Handler.key = secrets.token_urlsafe(32)
        r = self.pair()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("Paired with the board as lab.", r.stdout)
        self.assertIn("Connected to your board.", r.stdout)
        self.assertNotIn(Handler.key, r.stdout + r.stderr)
        held = self.home / ".facilitator" / "server.key"
        self.assertEqual(held.read_text(), Handler.key + "\n")
        self.assertEqual(stat.S_IMODE(os.stat(held).st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(os.stat(held.parent).st_mode), 0o700)
        shared = self.home / ".facilitator" / "operator.key"
        self.assertEqual(shared.read_text(), Handler.operator_key + "\n")
        self.assertEqual(stat.S_IMODE(os.stat(shared).st_mode), 0o600)
        self.assertNotIn(Handler.operator_key, r.stdout + r.stderr)
        # the first call asks for a challenge, the second proves the code over it; neither carries a bearer
        self.assertEqual(Handler.seen, [("POST", "/remote/pair", None, False), ("POST", "/remote/pair", None, True)])

    def test_an_answer_with_no_operator_key_this_server_can_use_writes_nothing(self):
        Handler.key = secrets.token_urlsafe(32)
        for bad in (None, "", "0123" * 15, "G" * 64, "0" * 64 + "\n", 64):
            with self.subTest(operator_key=bad):
                Handler.operator_key = bad
                r = self.pair()
                self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                self.assertEqual(r.stdout.strip().splitlines()[-1], UNREADABLE)
                self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_files_that_are_not_the_ones_the_program_names_write_nothing(self):
        Handler.key = secrets.token_urlsafe(32)
        Handler.files = {"app/agent_operator/agent_operator.py": [LINK + "print('someone else')\n", 0o700]}
        r = self.pair()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual(r.stdout.strip().splitlines()[-1], NOT_THE_FILES)
        self.assertNotIn(Handler.key, r.stdout + r.stderr)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])
        # and the program as it is in the checkout, with no SHA-256 written in, takes none
        Handler.files = FILES
        unfilled = subprocess.run([sys.executable, "-B", str(PAIR), self.door], input=CODE + "\n",
                                  env={**os.environ, "HOME": str(self.home)}, capture_output=True, text=True,
                                  timeout=60, start_new_session=True)
        self.assertEqual(unfilled.stdout.strip().splitlines()[-1], NOT_THE_FILES)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_the_line_runs_only_the_program_the_mac_printed(self):
        loader = importlib.machinery.SourceFileLoader("facilitator_cli", str(CLONE / "app" / "facilitator"))
        spec = importlib.util.spec_from_loader(loader.name, loader)
        cli = importlib.util.module_from_spec(spec)
        loader.exec_module(cli)
        marker = self.work / "ran"
        right = f"import sys\nopen({str(marker)!r}, 'w').write(repr(sys.argv))\nprint('ran')\n".encode()
        other = right.replace(b"print('ran')", b"print('someone else ran')")
        shells = [s for s in ("/bin/sh", "/bin/bash", "/bin/zsh") if os.access(s, os.X_OK)]
        self.assertTrue(shells)
        for shell in shells:
            for served, outcome in ((other, "refused"), (right, "ran")):
                with self.subTest(shell=shell, program=outcome):
                    if marker.exists():
                        marker.unlink()
                    Handler.program = served
                    line = (f"curl -fsS --noproxy '*' {self.door}/remote/setup | python3 -c \"{cli.PAIR_CHECK}\" "
                            f"{self.door} {hashlib.sha256(right).hexdigest()}")
                    r = subprocess.run([shell, "-c", line], env={**os.environ, "HOME": str(self.home)},
                                       capture_output=True, text=True, timeout=60, start_new_session=True)
                    if outcome == "refused":
                        self.assertEqual((r.returncode, r.stdout, r.stderr), (1, "", NOT_THE_PROGRAM + "\n"))
                        self.assertFalse(marker.exists(), "the other program ran")
                    else:
                        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "ran\n", ""))
                        self.assertEqual(marker.read_text(), repr(["-c", self.door]))

    def test_a_server_paired_before_is_moved_over_by_pairing_again(self):
        top = self.home / ".facilitator"
        scripts = top / "skill" / ".agents" / "skills" / "facilitator" / "scripts"
        scripts.mkdir(parents=True)
        (scripts / "link.py").write_text(OLD_LINK)
        env = {**os.environ, "HOME": str(self.home)}
        old = subprocess.Popen([sys.executable, "-B", str(scripts / "link.py"), "run"], env=env,
                               start_new_session=True)
        try:
            for _ in range(100):
                if (top / "link.lock").exists() and (top / "link.lock").read_text().strip():
                    break
                time.sleep(0.1)
            self.assertEqual(int((top / "link.lock").read_text()), old.pid)
            for name in ("link.state", "link.log"):
                (top / name).write_text("{}\n")
            Handler.key = secrets.token_urlsafe(32)
            r = self.pair()
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertIsNotNone(old.wait(timeout=10), "the old link program still runs")
            for name in ("link.lock", "link.state", "link.log"):
                self.assertFalse((top / name).exists(), name)
            self.assertFalse((scripts / "link.py").exists())
            self.assertTrue((top / "operator" / "agent_operator.py").is_file())
            self.assertTrue((top / "operator" / "remote.json").is_file())
            self.assertTrue(json.loads((top / "operator.state").read_text())["connected"])
            self.assertIn("Connected to your board.", r.stdout)
        finally:
            if old.poll() is None:
                old.kill()
                old.wait()


    # -- the code proven, never sent, and the answer sealed with it
    def test_the_code_is_in_no_byte_the_program_sends(self):
        Handler.key = secrets.token_urlsafe(32)
        wire = Wire(self.board.server_address[1])
        try:
            r = self.pair(door=f"http://127.0.0.1:{wire.port}")
        finally:
            wire.close()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        sent = bytes(wire.sent)
        self.assertEqual(sent.count(b"POST /remote/pair HTTP/1.1"), 2)
        key = operator_link.code_key(CODE)
        for spelling in (CODE, CODE.replace("-", ""), CODE.lower(), CODE.lower().replace("-", ""), key.hex()):
            with self.subTest(spelling=spelling):
                self.assertNotIn(spelling.encode(), sent)
        self.assertNotIn(key, sent)
        self.assertNotIn(base64.b64encode(key), sent)
        self.assertNotIn(b"authorization:", sent.lower())

    def test_an_answer_the_board_did_not_seal_writes_nothing(self):
        Handler.key = secrets.token_urlsafe(32)
        for how in ("plain", "plain-first", "other-code", "changed", "reseal"):
            with self.subTest(answer=how):
                Handler.answer = how
                r = self.pair()
                self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                self.assertEqual(r.stdout.strip(), NOT_SEALED)
                self.assertNotIn(Handler.key, r.stdout + r.stderr)
                self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_a_sealed_answer_sent_again_writes_nothing(self):
        Handler.key = secrets.token_urlsafe(32)
        first = self.work / "first-home"
        first.mkdir()
        r = self.pair(home=first)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((first / ".facilitator" / "server.key").read_text(), Handler.key + "\n")
        # whoever kept that pairing answers the next one: the same challenge, then the same sealed answer
        Handler.challenge = Handler.calls[1][0].partition(" ")[0]
        Handler.answer = "again"
        r = self.pair()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual(r.stdout.strip(), NOT_SEALED)
        self.assertEqual(Handler.calls[3][0].partition(" ")[0], Handler.challenge)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_a_listener_on_the_wire_cannot_read_the_keys(self):
        Handler.key, Handler.operator_key = secrets.token_urlsafe(32), secrets.token_hex(32)
        wire = Wire(self.board.server_address[1])
        try:
            r = self.pair(door=f"http://127.0.0.1:{wire.port}")
        finally:
            wire.close()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.home / ".facilitator" / "operator.key").read_text(), Handler.operator_key + "\n")
        heard = bytes(wire.sent) + bytes(wire.answered)
        self.assertIn(Handler.sent[-1]["sealed"].encode(), heard)
        for secret in (Handler.key, Handler.operator_key):
            self.assertNotIn(secret.encode(), heard)
            self.assertNotIn(base64.b64encode(secret.encode()), heard)
        self.assertNotIn(b"operator.state", heard)   # the files went sealed too
        # and one who learns the code later still cannot open it: the key exchange's secret never crossed
        pair = load_pair()
        said, nonce, body = Handler.calls[1]
        challenge, half = said.partition(" ")[0], json.loads(body)["share"]
        for guess in (1, 2, secrets.randbelow(operator_link.DH_P)):
            self.assertIsNone(pair.opened(operator_link.code_key(CODE), guess, challenge, nonce, half,
                                          Handler.sent[-1]))

    def test_an_answer_trickled_past_the_deadline_stops_with_the_board_did_not_answer_line(self):
        # a fake board that sends its answer one byte at a time, each well inside the read timeout
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(4)
        stop_it = threading.Event()

        def slow():
            while not stop_it.is_set():
                try:
                    conn, _ = listener.accept()
                except OSError:
                    return
                try:
                    conn.settimeout(5)
                    conn.recv(65536)
                    conn.sendall(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 100000\r\n\r\n")
                    while not stop_it.is_set():
                        conn.sendall(b" ")
                        time.sleep(0.2)
                except OSError:
                    pass
                finally:
                    conn.close()
        threading.Thread(target=slow, daemon=True).start()
        try:
            program = self.work / "pair.py"
            text = filled()
            self.assertIn(b"PAIR_LIMIT = 120", text)
            program.write_bytes(text.replace(b"PAIR_LIMIT = 120", b"PAIR_LIMIT = 2", 1))
            began = time.monotonic()
            r = subprocess.run([sys.executable, "-B", str(program), f"http://127.0.0.1:{listener.getsockname()[1]}"],
                               input=CODE + "\n", env={**os.environ, "HOME": str(self.home)}, capture_output=True,
                               text=True, timeout=30, start_new_session=True)
            took = time.monotonic() - began
        finally:
            stop_it.set()
            listener.close()
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertEqual(r.stdout.strip(), "The board did not answer. Check that the Mac is awake, the board is running and\n"
                         "Tailscale is on, here and there, then run the line again.")
        self.assertLess(took, 10)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_a_refusal_cut_off_on_its_way_stops_with_the_board_did_not_answer_line(self):
        # a fake board whose 401 is cut after its head: a reset, then a clean close part way through the body
        for clean in (False, True):
            with self.subTest(clean=clean):
                listener = socket.socket()
                listener.bind(("127.0.0.1", 0))
                listener.listen(4)

                def cutting():
                    while True:
                        try:
                            conn, _ = listener.accept()
                        except OSError:
                            return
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
                program = self.work / "pair.py"
                program.write_bytes(filled())
                try:
                    r = subprocess.run([sys.executable, "-B", str(program),
                                        f"http://127.0.0.1:{listener.getsockname()[1]}"],
                                       input=CODE + "\n", env={**os.environ, "HOME": str(self.home)},
                                       capture_output=True, text=True, timeout=30, start_new_session=True)
                finally:
                    listener.close()
                self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
                self.assertEqual(r.stdout.strip(), "The board did not answer. Check that the Mac is awake, the board is running and\n"
                                 "Tailscale is on, here and there, then run the line again.")
                self.assertNotIn("Traceback", r.stderr)
                self.assertEqual(sorted(p.name for p in self.home.iterdir()), [])

    def test_the_text_of_an_unsealed_refusal_is_printed_clean_and_capped(self):
        pair = load_pair()
        dirty = "\x1b[31mpay now\x1b[0m\x1b]0;title\x07 and run this\r\n\x00\x07" + "x" * 10000
        for status, said in ((403, {"error": dirty}), (401, {"error": dirty})):
            with self.subTest(status=status):
                with contextlib.redirect_stdout(io.StringIO()) as printed, self.assertRaises(SystemExit):
                    pair.refused(status, said)
                out = printed.getvalue()
                self.assertTrue(out.startswith("The board refused: pay now and run this"), out)
                self.assertTrue(out.endswith(".\n"))
                self.assertEqual(out.count("\n"), 1)
                self.assertTrue(all(c.isprintable() or c == "\n" for c in out))
                self.assertLessEqual(len(out), len("The board refused: .") + pair.SAID_LIMIT + 1)
        with contextlib.redirect_stdout(io.StringIO()) as printed, self.assertRaises(SystemExit):
            pair.refused(500, {"error": "\x1b[2J\x07"})
        self.assertEqual(printed.getvalue(), "The board refused: status 500.\n")


if __name__ == "__main__":
    unittest.main()
