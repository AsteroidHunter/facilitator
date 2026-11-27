"""An operation id on every agent write (server.py: _with_op). Each write that
took no `op` before takes one now, as /send and /reply do: the first try
applies and answers as it always did, a retry under the same id answers from
the receipt with replayed: true and stores nothing (no new revision, no new
transcript row), the same id under another payload is refused 409, a bad id
is 400, and the phone's ops reading (GET /m/state?ops=) answers applied for
the id. A call with no op is untouched.

  families   a representative write of each route family, by table
  one save   the effect and its receipt reach the disk in the same save, so a
             board stopped right after that save answers the retry from it
  the lock   a slow write (/magic waiting for its page check) holds no lock,
             and a retry sent meanwhile waits for it and lands nothing
  nothing    a call with no op answers as before and leaves no receipt
  same id    one id on two different routes is a mismatch, not a replay

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_agent_write_op_ids.py
"""

import asyncio
import contextlib
import importlib.util
import json
import os
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="agent-op-logs-"))


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_agent_op", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PAGE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
        "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}


def scope_of(method, path, query=""):
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in {"host": f"127.0.0.1:{S.PORT}", **CURL}.items()]}


async def ask(app, method, path, query="", body=b"", headers=None):
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    scope = scope_of(method, path, query)
    if headers:
        scope["headers"] = [(k.encode(), v.encode()) for k, v in {"host": f"127.0.0.1:{S.PORT}", **headers}.items()]
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


# route family -> (method, path, query, body, a changed body or query for the mismatch)
FAMILIES = {
    "working": ("POST", "/working", "box=m1&v=1&agent=claude", b"", ("box=m1&v=0&agent=claude", b"")),
    "title": ("POST", "/title", "box=m1&agent=claude", b"A new title", ("box=m1&agent=claude", b"Another title")),
    "props": ("POST", "/props", "box=m1&agent=claude&status=one+line", b"", ("box=m1&agent=claude&status=two+lines", b"")),
    "tag": ("POST", "/tag", "box=m1&agent=claude&tag=one", b"", ("box=m1&agent=claude&tag=two", b"")),
    "context": ("POST", "/context", "box=m1&agent=claude", b"what this card is", ("box=m1&agent=claude", b"something else")),
    "link": ("POST", "/link", "from=m1&to=m2&agent=claude", b"", ("from=m1&to=m3&agent=claude", b"")),
    "testing": ("POST", "/testing", "box=m1&v=0&agent=claude", b"", ("box=m1&v=0&agent=claude&again=1", b"")),
    "park": ("POST", "/park", "box=m1&agent=claude", b"", ("box=m2&agent=claude", b"")),
    "doing": ("POST", "/doing", "box=m1&agent=claude", b"", ("box=m2&agent=claude", b"")),
    "sound": ("POST", "/sound", "box=m1&level=attention&agent=claude", b"", ("box=m1&level=urgent&agent=claude", b"")),
    "magic": ("POST", "/magic", "box=m1&kind=text&agent=claude", b"a page", ("box=m1&kind=text&agent=claude", b"another page")),
    "work-done": ("POST", "/work-done", "box=m1&agent=claude", b"the work ended", ("box=m1&agent=claude", b"it ended some other way")),
    "crash": ("POST", "/crash", "box=m1&agent=claude", b'{"restartable": false, "text": "it died"}',
              ("box=m1&agent=claude", b'{"restartable": false, "text": "it died again"}')),
    "schedule": ("POST", "/schedule", "box=m1&agent=claude", b'{"text": "look again", "at": "2027-03-05T09:00"}',
                 ("box=m1&agent=claude", b'{"text": "look again", "at": "2027-03-05T10:00"}')),
    "worker-card": ("POST", "/worker-card", "project=facilitator&agent=claude&box=m1&worker=alpha", b"",
                    ("project=facilitator&agent=claude&box=m2&worker=alpha", b"")),
}

# the families whose write, as the table makes it, changes nothing on the disk
SAVES_NOTHING = {"testing", "doing", "work-done", "crash", "worker-card"}


class Base(unittest.TestCase):
    CARDS = ("m1", "m2", "m3")

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="agent-op-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "op ids", "items": [
            {"id": bid, "bucket": "meta", "title": f"Card {bid}", "project": "facilitator"} for bid in self.CARDS]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        S._load()
        self.app = S.build_app()

    def tearDown(self):
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    def fresh(self):
        """The board as it was seeded, for a route that must not meet what the one before left."""
        (self.dir / "state.json").unlink(missing_ok=True)
        S._load()

    def call(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body))

    def rev(self):
        return S._state["rev"]

    def rows(self):
        p = self.dir / "transcript.jsonl"
        return p.read_text().count("\n") if p.exists() else 0


class Families(Base):
    def test_a_replay_answers_from_the_receipt_and_stores_nothing(self):
        for name, (method, path, query, body, _other) in FAMILIES.items():
            with self.subTest(route=name):
                self.fresh()
                op = f"op-{name}-0000001"
                status, first = self.call(method, path, f"{query}&op={op}", body)
                self.assertEqual(status, 200, (path, first))
                self.assertNotIn("replayed", first)
                rev, rows = self.rev(), self.rows()
                status, again = self.call(method, path, f"{query}&op={op}", body)
                self.assertEqual(status, 200, again)
                self.assertTrue(again["replayed"])
                self.assertEqual({k: v for k, v in again.items() if k != "replayed"}, first)
                self.assertEqual((self.rev(), self.rows()), (rev, rows))
                # the receipt is what the phone's ops reading answers from
                status, read = asyncio.run(ask(self.app, "GET", "/m/state", f"ops={op}", headers=PAGE))
                self.assertEqual(status, 200, read)
                self.assertEqual(read["ops"][op]["status"], "applied")
                self.assertEqual(read["ops"][op]["kind"], name)

    def test_an_id_reused_with_another_payload_is_refused(self):
        for name, (method, path, query, body, (other_query, other_body)) in FAMILIES.items():
            with self.subTest(route=name):
                self.fresh()
                op = f"op-{name}-0000002"
                self.assertEqual(self.call(method, path, f"{query}&op={op}", body)[0], 200)
                rev = self.rev()
                status, said = self.call(method, path, f"{other_query}&op={op}", other_body)
                self.assertEqual(status, 409, said)
                self.assertIn("different payload", said["error"])
                self.assertEqual(self.rev(), rev)

    def test_a_bad_id_is_refused_and_nothing_is_applied(self):
        rev = self.rev()
        status, said = self.call("POST", "/title", "box=m1&agent=claude&op=short", b"Nope")
        self.assertEqual((status, said["error"]), (400, "bad operation id"))
        self.assertEqual(self.rev(), rev)
        self.assertEqual(S._box("m1")["title"], "Card m1")

    def test_a_refused_write_leaves_no_receipt_so_the_retry_can_apply(self):
        op = "op-refused-0000003"
        status, _ = self.call("POST", "/context", f"box=m1&agent=claude&op={op}", b"word " * 60)
        self.assertEqual(status, 400)
        self.assertNotIn(op, S._state.get("ops", {}))
        status, said = self.call("POST", "/context", f"box=m1&agent=claude&op={op}", b"word " * 60)
        self.assertEqual(status, 400)
        self.assertNotIn("replayed", said)

    def test_a_replay_never_applies_again(self):
        op = "op-title-0000004"
        self.call("POST", "/title", f"box=m1&agent=claude&op={op}", b"First title")
        S._box("m1")["title"] = "Changed by hand"
        status, said = self.call("POST", "/title", f"box=m1&agent=claude&op={op}", b"First title")
        self.assertTrue(said["replayed"])
        self.assertEqual(S._box("m1")["title"], "Changed by hand")

    def test_the_receipt_survives_a_restart(self):
        op = "op-title-0000005"
        self.call("POST", "/title", f"box=m1&agent=claude&op={op}", b"Kept title")
        S._load()
        status, said = self.call("POST", "/title", f"box=m1&agent=claude&op={op}", b"Kept title")
        self.assertTrue(said["replayed"])


class Stopped(Exception):
    """The board stopped dead right after a save, before anything else ran."""


class OneSave(Base):
    @contextlib.contextmanager
    def stopping(self):
        """Every save installs its file and then stops the request, as if the
        board had died there; the board answers such a request 500. Yields the
        list of saves made."""
        real, saves = S._save, []

        def save():
            real()
            saves.append(1)
            raise Stopped()

        with mock.patch.object(S, "_save", save):
            yield saves

    def test_every_save_a_write_makes_carries_its_receipt(self):
        for name, (method, path, query, body, _other) in FAMILIES.items():
            with self.subTest(route=name):
                self.fresh()
                op = f"op-{name}-0000008"
                real, carried = S._save, []

                def save():
                    real()
                    carried.append(op in json.loads((self.dir / "state.json").read_text()).get("ops", {}))

                with mock.patch.object(S, "_save", save):
                    status, said = self.call(method, path, f"{query}&op={op}", body)
                self.assertEqual(status, 200, said)
                if name in SAVES_NOTHING:
                    # its receipt waits in memory for the board's next save, as anything it changed would
                    self.assertEqual(carried, [])
                    self.assertIn(op, S._state["ops"])
                else:
                    self.assertTrue(carried and all(carried), carried)

    def test_a_board_stopped_right_after_the_effect_answers_the_retry_from_its_receipt(self):
        stopped = set()
        for name, (method, path, query, body, _other) in FAMILIES.items():
            with self.subTest(route=name):
                self.fresh()
                op = f"op-{name}-0000009"
                with self.stopping() as saves:
                    self.call(method, path, f"{query}&op={op}", body)
                if not saves:
                    continue   # this write saves nothing: there is nothing on the disk to stop after
                stopped.add(name)
                S._load()   # the board as the disk has it after the stop
                rev, rows = self.rev(), self.rows()
                status, again = self.call(method, path, f"{query}&op={op}", body)
                self.assertEqual(status, 200, again)
                self.assertTrue(again.get("replayed"), again)
                self.assertEqual((self.rev(), self.rows()), (rev, rows))
        self.assertEqual(stopped, set(FAMILIES) - SAVES_NOTHING)

    def test_a_page_posted_again_after_the_stop_is_not_posted_twice(self):
        op = "op-magic-0000010"
        with self.stopping() as saves:
            status, _ = self.call("POST", "/magic", f"box=m1&kind=text&agent=claude&op={op}", b"a page")
        self.assertEqual((status, saves), (500, [1]))
        S._load()
        self.assertEqual(S._box("m1")["magic"]["rev"], 1)
        status, said = self.call("POST", "/magic", f"box=m1&kind=text&agent=claude&op={op}", b"a page")
        self.assertEqual((status, said["replayed"]), (200, True))
        self.assertEqual(S._box("m1")["magic"]["rev"], 1)


class TheLock(Base):
    def test_a_page_check_waits_with_the_lock_free(self):
        free = []

        def take():
            got = S._lock.acquire(timeout=2)
            if got:
                S._lock.release()
            free.append(got)

        def check(bid, html, design, widget):
            # another request's thread, as a board page asking for the page to draw would be
            t = threading.Thread(target=take)
            t.start()
            t.join()
            return {"ran": False, "refuse": [], "warn": []}

        with mock.patch.object(S, "_check_page", check):
            status, said = self.call("POST", "/magic", "box=m1&kind=html&agent=claude&op=op-check-0000011",
                                     b"<p>a page</p>")
        self.assertEqual(status, 200, said)
        self.assertEqual(free, [True])

    def test_a_retry_sent_while_the_first_try_works_waits_and_lands_nothing(self):
        op = "op-retry-0000012"
        go, inside = threading.Event(), threading.Event()

        def check(bid, html, design, widget):
            inside.set()
            go.wait(5)
            return {"ran": False, "refuse": [], "warn": []}

        answers = {}

        def post(key):
            answers[key] = self.call("POST", "/magic", f"box=m1&kind=html&agent=claude&op={op}", b"<p>a page</p>")

        with mock.patch.object(S, "_check_page", check):
            first = threading.Thread(target=post, args=("first",))
            first.start()
            self.assertTrue(inside.wait(5))
            second = threading.Thread(target=post, args=("second",))
            second.start()
            time.sleep(0.3)
            self.assertNotIn("second", answers)   # it waits for the first
            go.set()
            first.join(10)
            second.join(10)
        self.assertEqual(answers["first"][0], 200)
        self.assertNotIn("replayed", answers["first"][1])
        self.assertEqual(answers["second"][0], 200)
        self.assertTrue(answers["second"][1]["replayed"])
        self.assertEqual(S._box("m1")["magic"]["rev"], 1)


class Untouched(Base):
    def test_a_call_with_no_op_answers_as_before_and_leaves_no_receipt(self):
        for name, (method, path, query, body, _other) in FAMILIES.items():
            with self.subTest(route=name):
                self.fresh()
                status, said = self.call(method, path, query, body)
                self.assertEqual(status, 200, (path, said))
                self.assertNotIn("replayed", said)
            self.assertEqual(S._state.get("ops", {}), {})

    def test_the_same_id_on_two_routes_is_a_mismatch_not_a_replay(self):
        op = "op-shared-0000006"
        self.assertEqual(self.call("POST", "/working", f"box=m1&v=1&agent=claude&op={op}")[0], 200)
        status, said = self.call("POST", "/testing", f"box=m1&v=1&agent=claude&op={op}")
        self.assertEqual(status, 409, said)

    def test_the_routes_that_took_an_id_before_still_do(self):
        op = "op-send-00000007"
        a = self.call("POST", "/send", f"box=m1&op={op}", b"hello")
        b = self.call("POST", "/send", f"box=m1&op={op}", b"hello")
        self.assertEqual(a[0], 200)
        self.assertTrue(b[1]["replayed"])


if __name__ == "__main__":
    unittest.main()
