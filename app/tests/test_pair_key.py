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
  line      the pairing line runs the program curl fetched only when its
            SHA-256 is the one after it, in sh, bash and zsh: another program
            says so in one line and runs nothing; the right one runs with the
            board's address as its one argument

    python3 -B -m unittest tests/test_pair_key.py
"""

import contextlib
import hashlib
import http.server
import importlib.machinery
import importlib.util
import io
import json
import os
import secrets
import shutil
import socket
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


class Handler(http.server.BaseHTTPRequestHandler):
    key = None
    operator_key = "0123456789abcdef" * 4
    seen = []
    files = FILES
    program = b""

    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response(200)
        self.send_header("content-length", str(len(Handler.program)))
        self.end_headers()
        self.wfile.write(Handler.program)

    def do_POST(self):
        length = int(self.headers.get("content-length") or 0)
        self.rfile.read(length)
        Handler.seen.append((self.command, self.path, self.headers.get("authorization")))
        raw = json.dumps({"server": "lab", "name": "lab", "key": Handler.key, "files": Handler.files,
                          **({"operator_key": Handler.operator_key} if Handler.operator_key is not None else {})}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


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

    def tearDown(self):
        self.board.shutdown()
        self.board.server_close()
        shutil.rmtree(self.home, ignore_errors=True)
        shutil.rmtree(self.work, ignore_errors=True)

    def pair(self):
        """The setup program as the door hands it out and the owner runs it,
        the code on standard input since there is no terminal: a session of
        its own has none."""
        program = self.work / "pair.py"
        program.write_bytes(filled())
        return subprocess.run([sys.executable, "-B", str(program), self.door], input="CODE-1234\n",
                              env={**os.environ, "HOME": str(self.home)}, capture_output=True, text=True,
                              timeout=60, start_new_session=True)

    def test_trade_stops_on_a_key_this_server_cannot_use(self):
        spec = importlib.util.spec_from_file_location("pair_under_test", PAIR)
        pair = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(pair)
        for kind, bad in BAD_KEYS:
            with self.subTest(key=kind):
                Handler.key = bad
                with contextlib.redirect_stdout(io.StringIO()) as printed, self.assertRaises(SystemExit) as stopped:
                    pair.trade(self.door, "CODE-1234")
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
        self.assertEqual(len(Handler.seen), len(BAD_KEYS))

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
        self.assertEqual(Handler.seen, [("POST", "/remote/pair", "Bearer CODE-1234")])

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
        unfilled = subprocess.run([sys.executable, "-B", str(PAIR), self.door], input="CODE-1234\n",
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


if __name__ == "__main__":
    unittest.main()
