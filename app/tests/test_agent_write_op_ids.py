"""An operation id on every agent write (server.py: _with_op). Each write that
took no `op` before takes one now, as /send and /reply do: the first try
applies and answers as it always did, a retry under the same id answers from
the receipt with replayed: true and stores nothing (no new revision, no new
transcript row), the same id under another payload is refused 409, a bad id
is 400, and the phone's ops reading (GET /m/state?ops=) answers applied for
the id. A call with no op is untouched.

  families   a representative write of each route family, by table
  nothing    a call with no op answers as before and leaves no receipt
  same id    one id on two different routes is a mismatch, not a replay

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_agent_write_op_ids.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="agent-op-logs-"))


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
    "worker-card": ("POST", "/worker-card", "project=facilitator&agent=claude&box=m1", b"", ("project=facilitator&agent=claude&box=m2", b"")),
}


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
