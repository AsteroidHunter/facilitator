"""A lane's claim on a card is taken back after 15 minutes with no reply, except
while the lane's listener keeps listening through its agent's turn (server.py:
_wait_poll, _listener_in_touch, LISTENER_TOUCH), driven through the board's own
application with the lane's clock in the test's hands and the claim's age set
back by the test.

  held      a claim whose listener keeps listening (/wait keep=1, as the
            operator's does) is kept past 15 minutes while that /wait is open,
            and for LISTENER_TOUCH after it ends; then it is taken back
  none      a claim with no listener is taken back after 15 minutes, its card
            first in the lane's queue again, and not before
  terminal  a listener in a terminal holds no /wait while it works, so its
            claim is taken back after 15 minutes as before, even when a /wait of
            its own (no keep) is open on the lane again
  restart   after the board starts, a lane counts as in touch for
            LISTENER_TOUCH, so a long turn's claim is not taken back before the
            operator's listener comes back

    python3 -m unittest tests/test_claim_hold.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="claim-hold-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_claim_hold", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
MINUTE = 60.0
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
    """One request through app: (status, answer). until, when given, holds the
    connection open until it is set, as a listener's long poll is held."""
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


class ClaimHold(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="claim-hold-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "claim hold", "items": [
            {"id": "m1", "bucket": "meta", "title": "A long job", "owner": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Another card", "owner": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        # the lane's clock is the test's: it moves only when the test moves it
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now - 10 * MINUTE      # the board started a while ago
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        S._load()
        # a second lane, whose listen calls sweep the steal-back too
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo"}]
        S._register_owner("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        for ow in S.OWNERS:
            S._waiters[ow] = 0
            S._last_wait[ow] = 0.0
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b""):
        return self.run_(ask(self.app, method, path, query, body, CURL))

    def later(self, seconds):
        self.now += seconds

    def claimed(self, keep):
        """The person writes on m1 and the lane's listener claims it and confirms
        the claim, with keep=1 or without; the listen call has ended."""
        status, _ = self.run_(ask(self.app, "POST", "/send", "box=m1", b"please do the long job", PAGE_WRITE))
        self.assertEqual(status, 200)
        S._typed_at.clear()     # past the person's typing hold
        query = "owner=facilitator&timeout=0&agent=opus" + ("&keep=1" if keep else "")

        async def listen():
            stays = asyncio.Event()     # the listener stays on the line until it is answered
            return await ask(self.app, "GET", "/wait", query, headers=CURL, until=stays)

        status, claim = self.run_(listen())
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, said = self.agent("POST", "/ack", "owner=facilitator&token=" + claim["ack"])
        self.assertEqual((status, said.get("ok")), (200, True), said)
        self.assertEqual(S._state["busy"]["facilitator"], "m1")

    def aged(self, minutes):
        """The claim is this many minutes old."""
        S._state["busy_ts"]["facilitator"] = time.time() - minutes * MINUTE

    def sweep(self):
        """One pass of the steal-back, as another lane's /wait makes it."""
        with S._lock:
            S._wait_poll("demo")

    def held(self):
        return S._state["busy"]["facilitator"] == "m1"

    # -- held
    def test_a_claim_whose_listener_keeps_listening_is_kept_past_15_minutes(self):
        self.claimed(keep=True)

        async def listening():
            done = asyncio.Event()
            listen = asyncio.ensure_future(ask(self.app, "GET", "/wait", "owner=facilitator&timeout=60&agent=opus&keep=1",
                                               headers=CURL, until=done))
            while S._keepers.get("facilitator", 0) == 0:
                await asyncio.sleep(0.01)
            seen = []
            for minutes in (16, 60, 180):
                self.aged(minutes)
                self.later(30 * MINUTE)
                self.sweep()
                seen.append(self.held())
            done.set()      # the listener hangs up, as between two of the operator's listen calls
            await listen
            return seen

        self.assertEqual(self.run_(listening()), [True, True, True])
        self.assertEqual(S._keepers["facilitator"], 0)
        # its listener counts as in touch for LISTENER_TOUCH after its /wait ended
        self.later(S.LISTENER_TOUCH - 1)
        self.sweep()
        self.assertTrue(self.held())
        self.later(1)
        self.sweep()
        self.assertFalse(self.held())
        self.assertEqual(S._state["inbox"][0], "m1")

    # -- none
    def test_a_claim_with_no_listener_is_taken_back_after_15_minutes_and_not_before(self):
        self.claimed(keep=True)
        self.later(2 * MINUTE)      # its listener went away
        self.aged(14)
        self.sweep()
        self.assertTrue(self.held())
        self.aged(16)
        self.sweep()
        self.assertFalse(self.held())
        self.assertEqual(S._state["claimed"]["facilitator"], [])
        self.assertEqual(S._state["inbox"][0], "m1")

    # -- terminal
    def test_a_terminal_listeners_claim_is_taken_back_even_while_it_waits_again(self):
        self.claimed(keep=False)
        self.aged(16)
        # a /wait with no keep, open on the lane again (a new session in a terminal), keeps nothing
        S._wait_enter("facilitator", "opus")
        try:
            self.assertEqual(S._waiters["facilitator"], 1)
            self.sweep()
            self.assertFalse(self.held())
        finally:
            S._wait_leave("facilitator")
        self.assertEqual(S._keepers.get("facilitator", 0), 0)

    def test_a_terminal_listeners_claim_is_kept_for_15_minutes_as_before(self):
        self.claimed(keep=False)
        self.aged(14)
        self.sweep()
        self.assertTrue(self.held())

    # -- restart
    def test_after_the_board_starts_a_lane_counts_as_in_touch_for_a_moment(self):
        self.claimed(keep=True)
        self.aged(40)
        S._keep_ended.clear()
        S._lane_start = self.now        # the board has just started, with the claim saved from before
        self.later(S.LISTENER_TOUCH - 1)
        self.sweep()
        self.assertTrue(self.held())
        self.later(1)
        self.sweep()
        self.assertFalse(self.held())


if __name__ == "__main__":
    unittest.main()
