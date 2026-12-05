"""A claimed card turns green only once its claim is confirmed (server.py:
_claim_paints, _shown, the reading's writing), so the green and Delivered's flip
to read change in the same /ack save.

  unconfirmed  after /wait hands a card over and before /ack, the card is shown
               queued (grey), not writing, and has no green stamp
  confirmed    after /ack it is shown working, writing, in /state and in the
               phone's reading
  listed       a card the operator's list keeps green stays green through a
               new claim, confirmed or not
  never        a claim never confirmed goes back and the card is as it was

    python3 -m unittest tests/test_green_with_read.py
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
LOGS = Path(tempfile.mkdtemp(prefix="green-read-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_green_read", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PAGE_WRITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
              "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141", "origin": f"http://127.0.0.1:{S.PORT}"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, until=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until is not None:
            await until.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class GreenWithRead(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="green-read-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "green read", "items": [
            {"id": "m1", "bucket": "meta", "title": "A card", "project": "facilitator"},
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
        S._lane_start = self.now - 600
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        S._live_work.clear()
        S._load()
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        S._lane_heard.clear()
        S._live_work.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    def call(self, method, path, query="", body=b"", headers=CURL, until=None):
        return asyncio.run(ask(self.app, method, path, query, body, headers, until))

    def send_and_claim(self):
        status, _ = self.call("POST", "/send", "box=m1", b"please do it", PAGE_WRITE)
        self.assertEqual(status, 200)
        S._typed_at.clear()

        async def listen():
            return await ask(self.app, "GET", "/wait", "project=facilitator&timeout=0&agent=opus",
                             headers=CURL, until=asyncio.Event())

        status, claim = asyncio.run(listen())
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        return claim["ack"]

    def card(self):
        with S._lock:
            return S._box("m1")

    def readings(self):
        """What the Mac's reading and the phone's reading say of the card."""
        with S._lock:
            ui = S._ui_state()
            mine = next(b for b in ui["boxes"] if b["id"] == "m1")
            return (S._shown(S._box("m1")), mine["state"], mine["writing"], S._green_shown(S._box("m1")))

    def test_a_card_is_not_green_after_wait_and_before_ack(self):
        self.send_and_claim()
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        self.assertEqual(self.readings(), ("queued", "queued", False, False))
        self.assertFalse(self.card().get("green_ts"))

    def test_a_card_is_green_after_ack(self):
        token = self.send_and_claim()
        status, said = self.call("POST", "/ack", "project=facilitator&token=" + token)
        self.assertEqual((status, said.get("ok")), (200, True), said)
        self.assertEqual(self.readings(), ("working", "working", True, True))
        self.assertTrue(self.card().get("green_ts"))

    def test_a_card_on_the_operators_list_stays_green_through_a_new_claim(self):
        with S._lock:
            S._live_work["facilitator"] = {"at": self.now}
            S._raise_flag(S._box("m1"))
            S._save()
        self.assertEqual(self.readings(), ("working", "working", False, True))
        self.send_and_claim()
        self.assertEqual(self.readings(), ("working", "working", True, True))

    def test_a_claim_never_confirmed_leaves_the_card_as_it_was(self):
        self.send_and_claim()
        S._state["ack"]["facilitator"]["ts"] -= S.ACK_GRACE + 1
        with S._lock:
            S._release_unacked()
        self.assertIsNone(S._state["busy"]["facilitator"])
        self.assertEqual(self.readings(), ("queued", "queued", False, False))


if __name__ == "__main__":
    unittest.main()
