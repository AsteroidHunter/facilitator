"""A board stopped between installing a save and writing that save's rows
(server.py: ROWS_DUE, _rows_recover). The save's file carries its own
transcript and reminder history rows, and the next start writes whichever are
missing, once, before anything else is appended.

  stopped before  the rows were not written: the start writes each once
  stopped half    the last row was cut short: the start finishes it
  stopped after   the rows were written: the start writes nothing
  twice           a second start writes nothing more
  memory          the field is the file's alone: never in _state or /state
  killed          a real board process, SIGKILLed between the two writes

The server is loaded as a module, every file it writes moved into a temporary
folder; the last class starts a copy board (usage reporting, the update check
and the startup sound off before it starts) and kills it by its pid.

    python3 -m unittest tests/test_mid_save_rows.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="mid-save-logs-"))
TOKEN = "zqmidsave"


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_mid_save", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}


async def ask(app, method, path, query="", body=b""):
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in {"host": f"127.0.0.1:{S.PORT}", **CURL}.items()]}
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


# what writes a row: (method, path, query, body, the row's kind in the transcript, or None for board.sqlite)
WRITES = {
    "send": ("POST", "/send", "box=m1&agent=claude", f"a message {TOKEN}", "user"),
    "reply": ("POST", "/reply", "box=m1&agent=claude", f"a reply {TOKEN}", "agent"),
    "title": ("POST", "/title", "box=m1&agent=claude", f"A title {TOKEN}", "title"),
    "reminder": ("POST", "/schedule", "box=m1&agent=claude",
                 json.dumps({"text": f"look again {TOKEN}", "at": "2027-03-05T09:00"}), None),
}


class Stopped(Exception):
    """The board stopped dead inside a save, after its file was installed."""


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="mid-save-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "mid save", "items": [
            {"id": "m1", "bucket": "meta", "title": "Card m1", "project": "facilitator"}]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.start()
        self.app = S.build_app()

    def start(self):
        """What the board does with its files as it starts: the state read,
        then the reminder history opened and filled once (server.py, main)."""
        S._load()
        with S._lock:
            S._history_start()

    def tearDown(self):
        if S._history_conn is not None:
            S._history_conn[1].close()
            S._history_conn = None
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def call(self, method, path, query="", body=""):
        return asyncio.run(ask(self.app, method, path, query, body.encode()))

    def restart(self):
        """The board as the disk has it after a hard stop: nothing in memory survives."""
        S._discard_side_effects()
        if S._history_conn is not None:
            S._history_conn[1].close()
            S._history_conn = None
        self.start()

    def transcript(self):
        return (self.dir / "transcript.jsonl").read_bytes()

    def rows(self, kind):
        found = 0
        for line in self.transcript().splitlines():
            row = json.loads(line)
            found += row.get("kind") == kind and TOKEN in str(row.get("text", ""))
        return found

    def history(self):
        db = sqlite3.connect(str(self.dir / "board.sqlite"))
        try:
            return db.execute("SELECT COUNT(*) FROM reminder_events WHERE event = 'set' AND text LIKE ?",
                              (f"%{TOKEN}%",)).fetchone()[0]
        finally:
            db.close()

    def kept(self, kind):
        return self.rows(kind) if kind else self.history()

    def stop_inside(self, how):
        """Stop the next save at one point after its rename: before its rows
        ("before"), half way through the transcript bytes ("half") or after
        them ("after")."""
        real = S._commit_side_effects

        def commit(*args, **kwargs):
            if how == "half":
                encoded = "".join(json.dumps(item[0]) + "\n" for item in S._transcript_due).encode()
                with open(S.TRANSCRIPT_PATH, "ab") as f:
                    f.write(encoded[:len(encoded) // 2])
            if how == "after":
                real(*args, **kwargs)
            raise Stopped()

        return mock.patch.object(S, "_commit_side_effects", commit)


class StoppedMidSave(Base):
    def test_each_write_is_kept_once_wherever_the_stop_lands(self):
        for how in ("before", "half", "after"):
            for name, (method, path, query, body, kind) in WRITES.items():
                with self.subTest(stop=how, write=name):
                    self.tearDown()
                    self.setUp()
                    op = f"op-{name}-{how}-0001"
                    with self.stop_inside(how):
                        status, _ = self.call(method, path, f"{query}&op={op}", body)
                    self.assertEqual(status, 500)
                    self.assertIn(S.ROWS_DUE, json.loads((self.dir / "state.json").read_text()))
                    self.restart()
                    self.assertEqual(self.kept(kind), 1)
                    # every line of the transcript reads as a row: a cut row was finished
                    for line in self.transcript().splitlines():
                        json.loads(line)
                    # the sender asks again under the same id: answered from the receipt, nothing more
                    status, again = self.call(method, path, f"{query}&op={op}", body)
                    self.assertEqual((status, again.get("replayed")), (200, True), again)
                    self.assertEqual(self.kept(kind), 1)

    def test_a_second_start_writes_nothing_more(self):
        with self.stop_inside("before"):
            self.call("POST", "/send", "box=m1&agent=claude&op=op-twice-0001", f"words {TOKEN}")
        self.restart()
        size = len(self.transcript())
        with mock.patch.object(S, "_save"):   # a start stopped again before its first save
            self.restart()
        self.assertEqual((len(self.transcript()), self.rows("user")), (size, 1))

    def test_the_readers_have_the_message(self):
        with self.stop_inside("before"):
            self.call("POST", "/send", "box=m1&agent=claude&op=op-readers-01", f"words {TOKEN}")
        self.restart()
        status, thread = self.call("GET", "/thread", "box=m1")
        self.assertEqual(status, 200)
        self.assertEqual(sum(TOKEN in m["text"] for m in thread["messages"]), 1)

    def test_a_history_file_lost_too_is_filled_from_the_cards_once(self):
        status, made = self.call("POST", "/schedule", "box=m1&agent=claude", WRITES["reminder"][3])
        self.assertEqual(status, 200, made)
        with self.stop_inside("before"):
            self.call("POST", "/schedule/pause", f"id={made['id']}&box=m1&agent=claude")
        S._history_conn[1].close()
        S._history_conn = None
        for name in ("board.sqlite", "board.sqlite-wal", "board.sqlite-shm"):
            (self.dir / name).unlink(missing_ok=True)

        def events():
            db = sqlite3.connect(str(self.dir / "board.sqlite"))
            try:
                return sorted(db.execute("SELECT event, outcome, source FROM reminder_events WHERE reminder = ?",
                                         (made["id"],)).fetchall())
            finally:
                db.close()

        # the fill makes the reminder from its card, paused; the carried pause is not put in ahead of it
        self.restart()
        kept = [("changed", "paused", "backfill"), ("set", "", "backfill")]
        self.assertEqual(events(), kept)
        # a start stopped again before its first save: the fill came from this very file, nothing more
        with mock.patch.object(S, "_save"):
            self.restart()
        self.assertEqual(events(), kept)


class TheFieldIsTheFiles(Base):
    def test_never_in_memory_or_a_reading(self):
        status, _ = self.call("POST", "/send", "box=m1&agent=claude", f"words {TOKEN}")
        self.assertEqual(status, 200)
        on_disk = json.loads((self.dir / "state.json").read_text())
        self.assertIn(TOKEN, on_disk[S.ROWS_DUE]["transcript"])
        self.assertNotIn(S.ROWS_DUE, S._state)
        status, reading = self.call("GET", "/state")
        self.assertNotIn(S.ROWS_DUE, json.dumps(reading))
        # a save that fails puts memory back to the file, and the field stays out of it
        with mock.patch.object(S.os, "replace", side_effect=OSError(28, "No space left on device")):
            self.call("POST", "/send", "box=m1&agent=claude", "more words")
        self.assertNotIn(S.ROWS_DUE, S._state)
        S._load()
        self.assertNotIn(S.ROWS_DUE, S._state)
        self.assertEqual(self.rows("user"), 1)

    def test_a_save_with_no_rows_carries_none(self):
        self.call("POST", "/send", "box=m1&agent=claude", f"words {TOKEN}")
        with S._lock:
            S._save()
        self.assertNotIn(S.ROWS_DUE, json.loads((self.dir / "state.json").read_text()))


LAUNCHER = """
import importlib.util, json, os, signal, sys
sys.path.insert(0, os.path.dirname(sys.argv[1]))
spec = importlib.util.spec_from_file_location("server", sys.argv[1])
S = importlib.util.module_from_spec(spec)
sys.modules["server"] = S
spec.loader.exec_module(S)
real = S._commit_side_effects
def commit(*args, **kwargs):
    said = " ".join(str(i[0].get("text", "")) for i in S._transcript_due) + " ".join(
        str(r.get("text", "")) for r in S._history_due)
    if "KILLNOW" in said:
        os.kill(os.getpid(), signal.SIGKILL)
    if "KILLHALF" in said:
        encoded = "".join(json.dumps(i[0]) + "\\n" for i in S._transcript_due).encode()
        with open(S.TRANSCRIPT_PATH, "ab") as f:
            f.write(encoded[:max(1, len(encoded) // 2)])
        os.kill(os.getpid(), signal.SIGKILL)
    real(*args, **kwargs)
    if "KILLAFTER" in said:
        os.kill(os.getpid(), signal.SIGKILL)
S._commit_side_effects = commit
S.main()
"""


class KilledBetweenTheWrites(unittest.TestCase):
    """A copy board run as a process, killed with SIGKILL inside a save."""

    def setUp(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from scratch_board import free_pair
        self.root = Path(tempfile.mkdtemp(prefix="mid-save-kill-")).resolve()
        self.port = free_pair()
        self.base = "http://127.0.0.1:%d" % self.port
        self.app = self.root / "board" / "app"
        shutil.copytree(ROOT, self.app, ignore=shutil.ignore_patterns("tests", "runner", "__pycache__", "node_modules"))
        self.data = self.root / "board" / "data"
        self.data.mkdir(mode=0o700)
        (self.data / "run.config.json").write_text(json.dumps({"port": self.port, "lanes": []}))
        (self.data / "seed.json").write_text(json.dumps({"title": "killed", "items": [
            {"id": "m1", "bucket": "meta", "title": "Card m1", "project": "facilitator"}]}))
        # off before it ever starts: usage reporting, the update check, the chime and the startup sound
        (self.data / "settings.json").write_text(json.dumps(
            {"rev": 1, "values": {"usagecounts": "0", "updatecheck": "0", "chimemuted": "1"}, "spotify": {}}))
        (self.data / "startup-sound.json").write_text('{"played": "test", "by": "page"}\n')
        (self.root / "home").mkdir()
        (self.root / "launch.py").write_text(LAUNCHER)
        self.proc = None

    def tearDown(self):
        if self.proc is not None and self.proc.poll() is None:
            os.kill(self.proc.pid, signal.SIGKILL)
            self.proc.wait()
        shutil.rmtree(self.root, ignore_errors=True)

    def call(self, method, route, body=""):
        request = urllib.request.Request(self.base + route, method=method, data=body.encode())
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(request, timeout=15) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as refused:
            with refused:
                return refused.code, None
        except (OSError, ValueError):
            return None, None

    def start(self):
        env = {**os.environ, "HOME": str(self.root / "home"), "FACILITATOR_TEST_PORT": str(self.port),
               "FACILITATOR_LOG_DIR": str(self.root / "logs"), "PYTHONDONTWRITEBYTECODE": "1"}
        self.proc = subprocess.Popen([sys.executable, "-B", str(self.root / "launch.py"), str(self.app / "server.py")],
                                     cwd=str(self.app), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        ends = time.monotonic() + 30
        while time.monotonic() < ends:
            if self.call("GET", "/state")[0] == 200:
                return
            time.sleep(0.1)
        self.fail("the copy board did not start")

    def test_nothing_is_lost_or_doubled(self):
        self.start()
        sent = []
        for i, point in enumerate(("KILLNOW", "KILLHALF", "KILLAFTER") * 2):
            route = "/send" if i % 2 == 0 else "/reply"
            words = f"{point} {i} {TOKEN}"
            query = f"?box=m1&agent=claude&op=op-killed-{i:04d}"
            status, _ = self.call("POST", route + query, words)
            self.assertIsNone(status)          # the board died inside the save
            self.proc.wait(timeout=20)
            self.start()
            status, again = self.call("POST", route + query, words)
            self.assertEqual((status, again.get("replayed")), (200, True))
            sent.append(("user" if route == "/send" else "agent", words))
        os.kill(self.proc.pid, signal.SIGTERM)
        self.proc.wait(timeout=15)
        rows, cut = Counter(), 0
        for line in (self.data / "transcript.jsonl").read_bytes().splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                cut += 1                 # a row a stop left cut short
                continue
            rows[(row.get("kind"), row.get("text"))] += 1
        self.assertEqual({"cut rows": cut, "rows of each write": [rows[s] for s in sent]},
                         {"cut rows": 0, "rows of each write": [1] * len(sent)})


if __name__ == "__main__":
    unittest.main()
