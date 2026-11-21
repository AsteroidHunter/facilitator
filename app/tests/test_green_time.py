"""When a card turned green (server.py: _green_shown, _green_track, greenTs),
which the pages count a green card's time from once its spinner has had its
first two minutes (tests/green-time-pages.test.cts), driven through the board's
own application with the lane's clock in the test's hands.

  dated     a card the agent's flag turns green, and one its lane's claim turns
            green, is dated with the moment, in the board's reading and the
            phone's; a card that is not green reads 0
  kept      the date stands while the card stays green: a reply under the flag,
            a ping and a move the person makes to another section change nothing
  again     a card that drops out of green and turns green again is dated again
            from there, and one whose lane went quiet loses its date
  journal   a phone that names the reading it holds (held=) is sent the card
            whose date moved since, and only it
  saved     the date is in the saved board, comes back after a restart, and goes
            with a card put in the Bin

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_green_time.py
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
LOGS = Path(tempfile.mkdtemp(prefix="green-time-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_green_time", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PHONE = ("127.0.0.1", S.BRIDGE_PORT)


def scope_of(method, path, query="", headers=None, server=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": server or ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, server=None, until=None):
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

    await app(scope_of(method, path, query, headers, server), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class GreenTime(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="green-time-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "green time", "items": [
            {"id": "m1", "bucket": "meta", "title": "Working card", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Another card", "project": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json",
            TYPING_HOLD=0.0)   # a message sent here is free to go out at once
        self.paths.start()
        # the lane's clock is the test's: it moves only when the test moves it
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now
        S._lane_heard.clear()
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
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def agent(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, CURL))

    def page(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def wait(self):
        """What the lane's listener is handed, the connection held open until the board has answered."""
        async def listen():
            done = asyncio.Event()
            task = asyncio.ensure_future(ask(self.app, "GET", "/wait", "project=facilitator&timeout=2&agent=claude",
                                             b"", CURL, until=done))
            try:
                return await asyncio.wait_for(asyncio.shield(task), 5)
            finally:
                done.set()
        status, got = asyncio.run(listen())
        self.assertEqual(status, 200, got)
        return got

    def desk(self, bid="m1"):
        """The card as the Mac board's /state reads it."""
        status, board = self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in board["boxes"] if b["id"] == bid)

    def phone(self, bid="m1"):
        """The card as the phone's /m/state reads it."""
        status, board = asyncio.run(ask(self.app, "GET", "/m/state", "", headers=PAGE_READ, server=PHONE))
        self.assertEqual(status, 200)
        return next(b for b in board["boxes"] if b["id"] == bid)

    def stamps(self, bid="m1"):
        """The date in both readings, which must agree."""
        desk, phone = self.desk(bid)["greenTs"], self.phone(bid)["greenTs"]
        self.assertEqual(desk, phone, "the two readings dated the green differently")
        return desk

    def saved(self, bid="m1"):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == bid)

    def backdate(self, seconds_ago, bid="m1"):
        """Say the card turned green that long ago, the way a card that has been working a while stands."""
        with S._lock:
            S._box(bid)["green_ts"] = time.time() - seconds_ago
            S._save()
        self.assertAlmostEqual(self.stamps(bid), time.time() - seconds_ago, delta=5)

    def raise_flag(self, bid="m1"):
        self.assertEqual(self.agent("POST", "/working", f"box={bid}&v=1")[0], 200)

    def drop_flag(self, bid="m1"):
        self.assertEqual(self.agent("POST", "/working", f"box={bid}&v=0")[0], 200)

    # -- dated
    def test_a_card_not_green_reads_zero_in_both_readings(self):
        for bid in ("m1", "m2"):
            self.assertEqual(self.desk(bid)["greenTs"], 0)
            self.assertEqual(self.phone(bid)["greenTs"], 0)
            self.assertNotIn("green_ts", self.saved(bid))

    def test_the_flag_dates_the_card_with_the_moment_it_turned_green(self):
        before = time.time()
        self.raise_flag()
        after = time.time()
        stamp = self.stamps()
        self.assertTrue(before <= stamp <= after, f"{stamp} is not between {before} and {after}")
        self.assertEqual(self.desk()["state"], "working")
        # the other card, never green, is not dated
        self.assertEqual(self.stamps("m2"), 0)

    def test_the_lanes_claim_dates_the_card_too(self):
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Please do more.")[0], 200)
        claim = self.wait()
        self.assertEqual(claim["box"], "m1")
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        card = self.desk()
        self.assertEqual((card["state"], card["writing"]), ("working", True))
        self.assertAlmostEqual(card["greenTs"], time.time(), delta=5)
        # the reply ends the claim, and the card is not green, so the date goes
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done with it.")[0], 200)
        self.assertEqual(self.desk()["state"], "yours")
        self.assertEqual(self.stamps(), 0)

    # -- kept
    def test_the_date_stands_while_the_card_stays_green(self):
        self.raise_flag()
        self.backdate(47 * 60)
        # a note and a reply under the flag, a ping and the lane's other calls
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Halfway there")[0], 200)
        self.assertEqual(self.agent("POST", "/ping", "box=m1")[0], 200)
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=1")[0], 200)
        self.assertEqual(self.agent("POST", "/create", "project=facilitator", b"Another finding")[0], 200)
        self.assertEqual(self.desk()["state"], "working")
        self.assertAlmostEqual(self.stamps(), time.time() - 47 * 60, delta=5)

    def test_a_card_the_person_put_away_while_it_works_keeps_its_date_until_the_work_ends(self):
        self.raise_flag()
        self.backdate(10 * 60)
        # the person's own press moves it to Deferred at once, and it stays green there
        self.assertEqual(self.page("POST", "/park", "box=m1&v=1")[0], 200)
        card = self.desk()
        self.assertEqual((card["state"], card["bg"]), ("parked", True))
        self.assertAlmostEqual(card["greenTs"], time.time() - 10 * 60, delta=5)
        # and when the work ends it is green no more
        self.drop_flag()
        self.assertEqual(self.desk()["bg"], False)
        self.assertEqual(self.stamps(), 0)

    # -- again
    def test_a_card_that_drops_out_of_green_and_turns_green_again_counts_again(self):
        self.raise_flag()
        self.backdate(47 * 60)
        self.drop_flag()
        self.assertEqual(self.stamps(), 0, "a card out of green kept its date")
        self.assertNotIn("green_ts", self.saved())
        self.raise_flag()
        self.assertAlmostEqual(self.stamps(), time.time(), delta=5)

    def test_a_lane_gone_quiet_takes_the_green_and_its_date_with_it(self):
        self.raise_flag()
        self.assertGreater(self.stamps(), 0)
        self.now += S.LANE_QUIET
        card = self.desk()
        self.assertEqual((card["bg"], card["greenTs"]), (False, 0))
        self.assertNotIn("green_ts", self.saved())

    def test_a_card_that_turns_green_between_saves_is_dated_by_the_board_clock(self):
        """Nothing saves when the lane's claim changes in memory alone; the board clock's sweep dates it."""
        with S._lock:
            S._state["busy"]["facilitator"] = "m2"
            self.assertFalse(S._box("m2").get("green_ts"))
            moved = S._sweep()
            stamp = S._box("m2")["green_ts"]
        self.assertTrue(moved)
        self.assertAlmostEqual(stamp, time.time(), delta=5)
        self.assertEqual(self.saved("m2")["green_ts"], stamp, "the sweep dated the card and did not save it")

    def test_a_phone_holding_an_older_reading_is_sent_the_cards_whose_date_moved(self):
        """The change journal (held=) brings a phone the card the green was dated or cleared on, and only it."""
        def read(held=None):
            query = "" if held is None else f"held={held['rev']}&delta={held['epoch']}"
            status, board = asyncio.run(ask(self.app, "GET", "/m/state", query, headers=PAGE_READ, server=PHONE))
            self.assertEqual(status, 200)
            return board
        # this run's journal, not the one an earlier test's board left behind
        journal = mock.patch.object(S, "_phone_journal", S.PhoneJournal())
        journal.start()
        self.addCleanup(journal.stop)
        held = read()
        self.raise_flag()
        got = read(held)
        self.assertEqual(got["delta"], held["rev"], "the phone was not answered from the journal")
        self.assertEqual([b["id"] for b in got["boxes"]], ["m1"])
        self.assertAlmostEqual(got["boxes"][0]["greenTs"], time.time(), delta=5)
        # the date alone moving is enough
        with S._lock:
            S._box("m1")["green_ts"] = time.time() - 600
            S._save()
        dated = read(got)
        self.assertEqual([(b["id"], round(b["greenTs"])) for b in dated["boxes"]], [("m1", round(time.time() - 600))])
        got = dated
        self.drop_flag()
        again = read(got)
        self.assertEqual(again["delta"], got["rev"])
        self.assertEqual([(b["id"], b["greenTs"]) for b in again["boxes"]], [("m1", 0)])

    # -- saved
    def test_the_date_is_saved_and_comes_back_after_a_restart(self):
        self.raise_flag()
        self.backdate(65 * 60)
        stamp = self.saved()["green_ts"]
        self.assertAlmostEqual(stamp, time.time() - 65 * 60, delta=5)
        self.restart()
        self.assertEqual(self.stamps(), stamp, "a restart lost or moved the date")

    def test_a_restart_ends_a_claim_and_with_it_the_date_of_a_card_green_by_its_claim_alone(self):
        """A restart never resumes mid-claim (main), so a card the claim alone kept green turns
        grey with its messages queued again, and is dated again once it is claimed again."""
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Please do more.")[0], 200)
        claim = self.wait()
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        self.backdate(30 * 60)
        self.restart()
        self.assertEqual(self.desk()["state"], "queued")
        self.assertEqual(self.stamps(), 0)

    def restart(self):
        """What the board does to its state when it starts again (main): the saved board read
        back, every claim let go, and saved."""
        S._load()
        with S._lock:
            S._state["busy"] = {lane: None for lane in S.LANES}
            S._state["claimed"] = {lane: [] for lane in S.LANES}
            S._state["ack"] = {lane: None for lane in S.LANES}
            for b in S._state["boxes"]:
                if S._waiting(b) and b["id"] not in S._state["inbox"]:
                    S._state["inbox"].append(b["id"])
            S._save()

    def test_a_card_put_in_the_bin_loses_its_date(self):
        self.raise_flag()
        self.assertGreater(self.stamps(), 0)
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        entry = next(e for e in json.loads(S.STATE_PATH.read_text())["bin"] if e["card"]["id"] == "m1")
        self.assertNotIn("green_ts", entry["card"])

    def test_the_green_check_is_the_pages_own(self):
        """_green_shown says what ticketGreen says for each shape a card can have."""
        with S._lock:
            m1 = S._box("m1")
            for state, parked, done, flag, claimed, want in (
                    ("working", False, False, True, False, True),
                    ("note", False, False, True, False, True),
                    ("deferred", False, False, True, False, True),
                    ("yours", False, False, False, False, False),
                    ("queued", False, False, False, False, False),
                    ("yours", False, False, False, True, True),      # the lane holds it
                    ("working", True, False, True, False, True),     # put away while it works
                    ("working", False, True, True, False, True),
                    ("working", True, False, False, False, False),   # put away, its flag gone
                    ("note", False, True, False, False, False)):
                m1.update(state=state, parked=parked, done=done, flag=flag)
                S._state["busy"]["facilitator"] = "m1" if claimed else None
                self.assertEqual(S._green_shown(m1), want, (state, parked, done, flag, claimed))
            S._state["busy"]["facilitator"] = None


if __name__ == "__main__":
    unittest.main()
