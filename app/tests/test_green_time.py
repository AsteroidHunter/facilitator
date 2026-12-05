"""When a card turned green (server.py: _green_shown, _green_track, greenTs),
which the pages count a green card's time from once its spinner has had its
first two minutes (tests/green-time-pages.test.cts), driven through the board's
own application with the lane's clock in the test's hands.

  dated     a card the agent's flag turns green, and one its lane's claim turns
            green, is dated with the moment, in the board's reading and the
            phone's; a card that is not green reads 0
  kept      the date stands while the card stays green: a reply under the flag
            and a move the person makes to another section change nothing
  again     a card that drops out of green and turns green again carries on from
            its total (green_sum), and one whose lane went quiet loses its date
  journal   a phone that names the reading it holds (held=) is sent the card
            whose date moved since, and only it
  saved     the date and the total are in the saved board and come back after a
            restart, the time the board was down never added, and the stretch goes
            into the total a card put in the Bin keeps

GreenTotal drives the same board with the wall clock and the lane's clock both
in the test's hands: the total across a build's phases and its handoffs, a
board restart or crash, a Mac asleep, the Bin, an Omni ticket's own request
clock, and the figures the faces show.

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
import threading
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


def scope_of(method, path, query="", headers=None, server=None, remote=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": server or ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in head.items()]}
    if remote:
        scope["facilitator.remote"] = dict(remote)   # a call through a server's agent door
    return scope


async def ask(app, method, path, query="", body=b"", headers=None, server=None, until=None, remote=None):
    """One request through app: (status, answer). until, when given, holds the
    connection open until it is set, as a listener's long poll is held. remote,
    when given, is the door the call came through (a server's operator)."""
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

    await app(scope_of(method, path, query, headers, server, remote), receive, send)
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
        # a note and a reply under the flag and the lane's other calls
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Halfway there")[0], 200)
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
    def test_a_card_that_drops_out_of_green_and_turns_green_again_starts_from_zero(self):
        self.raise_flag()
        self.backdate(47 * 60)
        self.drop_flag()
        self.assertEqual(self.stamps(), 0, "a card out of green kept its date")
        self.assertNotIn("green_ts", self.saved())
        self.assertEqual(self.saved().get("green_sum", 0), 0, "the work ended and its total stayed")
        self.raise_flag()
        # a new stretch: dated by the moment it turned green, nothing of the 47 minutes before it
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
    def test_the_total_is_saved_and_survives_a_restart_without_the_down_time(self):
        self.raise_flag()
        self.backdate(65 * 60)
        stamp = self.saved()["green_ts"]
        self.assertAlmostEqual(stamp, time.time() - 65 * 60, delta=5)
        S._running_note()    # the stop writes down the moment the board was last running
        later = time.time() + 2 * 3600    # and the board is down two hours
        with mock.patch.object(S.time, "time", lambda: later):
            self.restart()
            self.assertAlmostEqual(later - self.stamps(), 65 * 60, delta=5, msg="a restart lost the total or added the down time")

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
            S._green_let_go.clear()
            S._green_let_go.update(bid for bid in S._state["busy"].values() if bid)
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


MIN = 60.0
DOOR = {"lane": "facilitator", "server": "bob", "operator": True}   # a server's operator, through its agent door


class GreenTotal(unittest.TestCase):
    """The time a card has worked in all (server.py: green_sum, _stretch_close,
    _green_since), with the wall clock and the lane's clock both in the test's
    hands, so a restart, a sleep and a gap in the operator's list each take the
    seconds they take for real. Every number is minutes: what the two faces
    show (now less greenTs), beside what the card's work really ran."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="green-total-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "green total", "items": [
            {"id": "m1", "bucket": "meta", "title": "Build card", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Second card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Third card", "project": "facilitator"},
        ]}))
        self.wall = 1_795_800_000.0
        self.mono = 1_000_000.0
        self.run_id, self.seq, self.waiting, self.paused, self.remote = "a" * 32, 0, [], [], None
        self.patches = [
            mock.patch.multiple(
                S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
                SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
                UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
                SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json",
                TYPING_HOLD=0.0),
            mock.patch.object(S, "_lane_now", lambda: self.mono),
            mock.patch.object(S.time, "time", lambda: self.wall),
            mock.patch.object(S, "_green_clocks", None, create=True),
        ]
        for p in self.patches:
            p.start()
        self.lane_start, self.heard = S._lane_start, dict(S._lane_heard)
        self.boot()
        self.app = S.build_app()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        S._lane_start = self.lane_start
        S._lane_heard.clear()
        S._lane_heard.update(self.heard)
        S._live_work.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- the process and its clocks
    def boot(self):
        """A process starting (main): its runtime memory empty, the saved board
        read, every claim let go, saved."""
        S._lane_start = self.mono
        S._lane_heard.clear()
        S._live_work.clear()
        S._green_clocks = None
        self.waiting, self.paused = [], []
        S._load()
        with S._lock:
            S._green_let_go.clear()
            S._green_let_go.update(bid for bid in S._state["busy"].values() if bid)
            S._state["busy"] = {lane: None for lane in S.LANES}
            S._state["claimed"] = {lane: [] for lane in S.LANES}
            S._state["ack"] = {lane: None for lane in S.LANES}
            for b in S._state["boxes"]:
                if S._waiting(b) and b["id"] not in S._state["inbox"]:
                    S._state["inbox"].append(b["id"])
            for lane in S.LANES:
                S._waiters[lane] = 0
                S._last_wait[lane] = 0.0
            S._save()

    def stop(self, note=True):
        """The process stopping: a clean stop writes down the moment, a crash does not."""
        if note and hasattr(S, "_running_note"):
            S._running_note()

    def restart(self, down=120, note=True):
        """The board stopped and started again after down minutes, on a new process's own clock."""
        self.stop(note)
        self.wall += down * MIN
        self.mono += 7 * MIN
        self.boot()

    def tick(self, minutes, slept=False):
        """Time passes, the board clock sweeping each minute and the operator's same list
        sent again with it (a sleep: one jump of the wall clock, the lane's clock standing still)."""
        if slept:
            self.wall += minutes * MIN
            with S._lock:
                S._sweep_clocks()
            return
        for _ in range(int(minutes)):
            self.wall += MIN
            self.mono += MIN
            held = S._live_work.get("facilitator")
            if held is not None:
                self.live(*sorted(held["cards"]), waiting=self.waiting, paused=self.paused)
            with S._lock:
                S._sweep_clocks()

    # -- calls
    def agent(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, CURL, remote=self.remote))

    def page(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def listen(self):
        """An agent with a /wait open on the lane: the lane is in touch, so its flags count."""
        S._waiters["facilitator"] = 1

    def flag(self, bid, v):
        status, got = self.agent("POST", "/working", f"box={bid}&v={v}")
        self.assertEqual(status, 200, got)

    def live(self, *cards, run=None, waiting=(), green=None, expect=200, paused=()):
        """The operator's whole list of the cards with work running."""
        if run is not None and run != self.run_id:
            self.run_id, self.seq = run, 0
        self.seq += 1
        told = {"run": self.run_id, "seq": self.seq, "cards": list(cards)}
        if waiting:
            told["waiting"] = list(waiting)
        if paused:
            told["paused"] = list(paused)
        if green is not None:
            told["green"] = green
        self.waiting, self.paused = list(waiting), list(paused)
        status, got = self.agent("POST", "/live-work", "project=facilitator", json.dumps(told).encode())
        self.assertEqual(status, expect, got)
        return got

    def claim(self, bid):
        """The lane's agent takes the card on a message (the claim), confirmed."""
        self.assertEqual(self.page("POST", "/send", f"box={bid}", b"Please do more.")[0], 200)

        async def listen():
            done = asyncio.Event()
            task = asyncio.ensure_future(ask(self.app, "GET", "/wait", "project=facilitator&timeout=2&agent=claude",
                                             b"", CURL, until=done))
            try:
                return await asyncio.wait_for(asyncio.shield(task), 5)
            finally:
                done.set()
        status, got = asyncio.run(listen())
        self.assertEqual((status, got.get("box")), (200, bid), got)
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)

    def reply(self, bid, words=b"Done with it."):
        self.assertEqual(self.agent("POST", "/reply", f"box={bid}", words)[0], 200)

    # -- what the faces show
    def readings(self, bid):
        """The card in the Mac board's /state and in the phone's /m/state."""
        status, desk = self.page("GET", "/state")
        self.assertEqual(status, 200)
        status, phone = asyncio.run(ask(self.app, "GET", "/m/state", "", headers=PAGE_READ, server=PHONE))
        self.assertEqual(status, 200)
        return (next(b for b in desk["boxes"] if b["id"] == bid), next(b for b in phone["boxes"] if b["id"] == bid))

    def total(self, bid):
        """Minutes a face shows (now, or the held moment, less greenTs), or None when the card shows no
        green clock; both readings must say the same."""
        desk, phone = self.readings(bid)
        self.assertEqual((desk["greenTs"], desk.get("greenStop", 0)), (phone["greenTs"], phone.get("greenStop", 0)))
        if not desk["greenTs"]:
            return None
        return round(((desk.get("greenStop") or self.wall) - desk["greenTs"]) / MIN, 1)

    def kept(self, bid):
        """Minutes the card has in its saved total once no stretch is open, None while it has none."""
        with S._lock:
            box = S._box(bid)
            return round(box["green_sum"] / MIN, 1) if "green_sum" in box else None

    def saved(self, bid="m1"):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == bid)

    # -- the total, across the work's phases
    def test_a_list_opens_a_stretch_and_the_empty_list_closes_it_into_the_total(self):
        """A card the operator lists turns green and counts; the empty list ends the stretch into the
        card's total, and the readings send 0 while it is not green (the time since the last message)."""
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 5.0)
        self.assertIn("green_ts", self.saved())
        self.live()
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        card = self.saved()
        self.assertNotIn("green_ts", card)
        self.assertEqual(card.get("green_sum", 0), 0, "the work ended and its total stayed")

    def test_each_stretch_of_work_starts_from_zero_and_reads_only_its_own_time(self):
        self.live("m1")
        self.tick(47)
        self.live()
        self.tick(10)
        self.live("m1")
        self.tick(30)
        self.live()
        self.tick(5)
        self.live("m1")
        self.tick(20)
        self.assertEqual(self.total("m1"), 20.0)
        self.live()
        self.tick(3)
        self.assertIsNone(self.total("m1"))

    def test_the_agents_own_flag_starts_the_next_stretch_from_zero(self):
        self.listen()
        self.flag("m1", 1)
        self.tick(12)
        self.flag("m1", 0)
        self.tick(4)
        self.assertIsNone(self.total("m1"))
        self.flag("m1", 1)
        self.assertEqual(self.total("m1"), 0.0, "the card carried its earlier stretch into the next")
        self.tick(3)
        self.assertEqual(self.total("m1"), 3.0)

    def test_a_turn_that_touches_a_worker_is_one_stretch_saved_as_47(self):
        """The agent's turn on the card (the claim), a worker it started, then its reply: the card
        stays green throughout, one stretch."""
        self.claim("m1")
        self.tick(6)
        self.live("m1")
        self.tick(1)
        self.reply("m1", b"Started the build.")
        self.tick(40)
        self.assertEqual(self.total("m1"), 47.0)
        self.live()
        self.tick(2)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.kept("m1"), 0.0)

    def test_several_cards_in_one_turn_each_keep_their_own_total(self):
        self.claim("m3")
        self.live("m1", "m2")
        self.tick(10)
        self.live("m2")
        self.tick(5)
        self.reply("m3")
        self.tick(5)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.total("m2"), 20.0)
        self.live("m1", "m2")
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0)

    def test_a_worker_moved_to_another_card_closes_the_old_card_and_opens_the_new_one(self):
        self.live("m1")
        self.tick(10)
        self.live("m2")        # /worker-card/move: the worker is on the other card now
        self.tick(5)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.total("m2"), 5.0)
        self.assertEqual(self.kept("m1"), 0.0)
        self.live("m1")
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0)
        self.assertEqual(self.kept("m2"), 0.0)

    def test_a_silent_lanes_flag_adds_ten_minutes_as_green_does(self):
        self.listen()
        self.flag("m1", 1)
        self.tick(5)
        S._waiters["facilitator"] = 0
        self.tick(12)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.kept("m1"), 10.0)

    # -- the board's own down time
    def test_a_clean_restart_leaves_out_the_time_the_board_was_down(self):
        self.listen()
        self.live("m1")
        self.tick(20)
        self.restart(down=120)
        self.assertTrue((self.dir / "running.json").exists(), "the stop did not write the board's note into its own folder")
        self.tick(1)
        self.assertEqual(self.total("m1"), 21.0)

    def test_a_restart_while_the_claim_holds_the_card_reads_11(self):
        self.claim("m1")
        self.tick(10)
        self.restart(down=120)
        self.claim("m1")
        self.tick(1)
        self.assertEqual(self.total("m1"), 11.0)

    def test_a_crash_ends_the_stretch_at_the_last_note_the_clock_wrote(self):
        """A crash writes nothing at the stop: the stretch ends at the board clock's last once-a-minute
        note, here 40 seconds before it."""
        self.live("m1")
        self.tick(20)
        self.wall -= 40
        self.stop()
        self.wall += 40
        self.restart(down=120, note=False)
        self.tick(1)
        self.assertEqual(self.total("m1"), 20.3)

    def test_the_apps_quit_with_the_flag_saved_and_open_the_next_day(self):
        self.live("m1")
        self.tick(30)
        self.restart(down=10 * 60)
        self.tick(1)
        self.assertEqual(self.total("m1"), 31.0)
        self.live(run="b" * 32)          # the new operator's first list leaves the card off
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.live("m1")                  # a worker names it again: a new stretch
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0)

    def test_the_first_start_after_the_update_closes_at_the_start(self):
        """A card saved green on the old board (its stamp, no total) and no note: the stretch
        is closed at the start, which counts that restart's seconds, as today, and it carries on."""
        self.live("m1")
        self.tick(25)
        with S._lock:
            S._box("m1").pop("green_sum", None)
        S._running_path().unlink(missing_ok=True)
        self.wall += MIN
        self.mono += MIN
        self.boot()
        self.tick(1)
        self.assertEqual(self.total("m1"), 27.0)

    def test_the_board_clock_writes_the_note_into_the_boards_own_folder(self):
        stop = threading.Event()
        with mock.patch.object(S, "BOARD_TICK", 0.02), mock.patch.object(S, "_STOPPING", stop):
            clock = threading.Thread(target=S._board_clock, daemon=True)
            clock.start()
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline and not (self.dir / "running.json").exists():
                time.sleep(0.02)
            stop.set()
            clock.join(2)
        self.assertFalse(clock.is_alive())
        self.assertEqual(S._running_path(), self.dir / "running.json")
        self.assertEqual(json.loads((self.dir / "running.json").read_text()), {"at": self.wall})
        self.assertEqual(oct((self.dir / "running.json").stat().st_mode & 0o777), "0o600")

    # -- a Mac asleep
    def test_an_eight_hour_sleep_moves_the_stamp_forward_and_the_move_is_saved(self):
        self.live("m1")
        self.tick(10)
        stamp = self.saved()["green_ts"]
        self.tick(8 * 60, slept=True)
        self.assertEqual(self.saved()["green_ts"], stamp + 8 * 60 * MIN, "the sleep moved nothing, or did not save it")
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)

    def test_a_clock_set_back_never_counts_a_stretch_below_zero(self):
        self.live("m1")
        self.tick(5)
        self.wall -= 3 * 60 * MIN          # the person sets the clock three hours back
        self.live()
        self.tick(1)
        self.assertGreaterEqual(self.saved()["green_sum"], 0)

    # -- an Omni ticket keeps its per-request clock
    def test_an_omni_requests_clock_leaves_out_a_restart_and_a_sleep(self):
        with S._lock:
            S._box("m1")["title"] = "Omni Ticket #4"
            S._save()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Please look at the logs.")[0], 200)
        self.live("m1")
        self.tick(20)
        self.assertEqual(self.total("m1"), 20.0)
        self.restart(down=120)
        self.tick(1)
        self.assertEqual(self.total("m1"), 21.0)
        self.tick(8 * 60, slept=True)
        self.tick(2)
        self.assertEqual(self.total("m1"), 23.0)

    def test_an_omni_card_with_no_current_request_shows_the_bare_stretch_never_its_own_total(self):
        with S._lock:
            card = S._box("m1")
            card["title"] = "Omni Ticket #4"
            card["green_sum"] = 3600.0
            S._save()
        self.live("m1")
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0)

    # -- a server's own count (bob): its figure, through the door, sets the total after any gap
    def test_a_servers_card_after_an_eight_hour_sleep_reads_the_servers_figure_20(self):
        """The Mac sleeps 8 hours while bob's worker runs 10 more minutes; the first list after the wake
        carries bob's count, 20, and the card reads 20, never the night."""
        self.remote = DOOR
        self.live("m1", green={"m1": 0.0})
        self.tick(10)
        self.assertEqual(self.total("m1"), 10.0)
        self.tick(8 * 60, slept=True)
        self.live("m1", green={"m1": 20 * MIN})
        self.assertEqual(self.total("m1"), 20.0)
        self.live(green={"m1": 20 * MIN})
        self.assertEqual(self.kept("m1"), 0.0, "the work ended and the server's figure kept its total")

    def test_a_servers_card_after_a_forty_minute_link_drop_reads_46(self):
        """The link drops for 40 minutes with the Mac awake: the board's list lapses at ten minutes and
        its own count stops, while bob counts on; bob's next list sets the card to 45 and it carries on."""
        self.remote = DOOR
        self.live("m1", green={"m1": 0.0})
        self.tick(5)
        for _ in range(40):
            self.wall += MIN
            self.mono += MIN
            with S._lock:
                S._sweep_clocks()
        self.live("m1", green={"m1": 45 * MIN})
        self.tick(1)
        self.assertEqual(self.total("m1"), 46.0)

    def test_the_first_figure_keeps_the_boards_earlier_count_and_the_same_list_again_saves_nothing(self):
        """A server updated mid-work sends its first figure small: the board keeps the 30 minutes it
        counted before (green_base) and adds what the server counts from there; the list sent again every
        30 seconds with a matching figure changes nothing, and the board's revision stands."""
        self.remote = DOOR
        self.live("m1")
        self.tick(30)
        self.live("m1", green={"m1": 60.0})
        self.tick(5)
        self.assertEqual(self.total("m1"), 35.0)
        rev = S._state["rev"]
        self.live("m1", green={"m1": 60.0 + 5 * MIN})
        self.assertEqual(S._state["rev"], rev, "a figure that matches the board's own count saved the board")
        self.assertEqual(self.total("m1"), 35.0)

    def test_a_lower_figure_starts_a_new_base_and_the_total_never_goes_back(self):
        """A server whose count began again (a lower figure than its last) puts the board's total under
        the new count, never below what it had."""
        self.remote = DOOR
        self.live("m1")
        self.tick(30)
        self.live("m1", green={"m1": 60.0})
        self.tick(5)
        self.live("m1", green={"m1": 60.0 + 5 * MIN})
        self.live("m1", green={"m1": 30.0})
        self.tick(2)
        self.assertEqual(self.total("m1"), 37.0)

    def test_a_list_with_no_green_changes_nothing_and_a_green_of_another_shape_is_a_400(self):
        self.remote = DOOR
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 5.0)
        card = self.saved()
        self.assertTrue(all(k not in card for k in ("green_base", "green_srv")), card)
        for told in ({"green": 5}, {"green": [["m1", 5]]}, {"green": "m1"}, {"green": {"m1": "5"}},
                     {"green": {"m1": -1}}, {"green": {"m1": True}}, {"green": {"m1": float("inf")}},
                     {"green": {"": 5}}, {"green": {"x" * (S.LIVE_ID_MAX + 1): 5}},
                     {"green": {f"m{n}": 1 for n in range(S.LIVE_WORK_MAX + 1)}}):
            with self.subTest(told=str(told)[:40]):
                self.seq += 1
                body = json.dumps({"run": self.run_id, "seq": self.seq, "cards": ["m1"], **told}).encode()
                status, said = self.agent("POST", "/live-work", "project=facilitator", body)
                self.assertEqual(status, 400, said)
                self.assertIn("green", said["error"])
        self.assertEqual(self.total("m1"), 5.0)

    def test_green_on_this_macs_own_port_changes_nothing(self):
        """Only a server's operator, through the door, gives the board a count: on the board's own port
        the figure is ignored and the board's own count stands."""
        self.live("m1", green={"m1": 99 * MIN})
        self.tick(5)
        self.assertEqual(self.total("m1"), 5.0)
        card = self.saved()
        self.assertTrue(all(k not in card for k in ("green_base", "green_srv")), card)

    def test_a_figure_for_an_id_that_is_not_on_the_board_or_is_in_the_bin_is_ignored(self):
        self.remote = DOOR
        self.live("m1", green={"m1": 0.0, "nope": 50.0})
        self.tick(5)
        self.live("m1", green={"m1": 5 * MIN, "nope": 50.0})
        self.assertEqual(self.total("m1"), 5.0)
        self.assertEqual(self.page("POST", "/bin", "box=m2")[0], 200)
        self.live("m1", green={"m1": 5 * MIN, "m2": 90 * MIN})
        entry = next(e for e in json.loads(S.STATE_PATH.read_text())["bin"] if e["card"]["id"] == "m2")
        self.assertTrue(all(k not in entry["card"] for k in ("green_base", "green_sum")), entry["card"])

    def test_an_omni_hosts_correction_moves_its_current_request_by_the_same_step(self):
        """A server's figure for an Omni-titled card moves the card's own total and its current
        request's by the same step, so the ticket (the request's clock) shows the correction too."""
        with S._lock:
            S._box("m1")["title"] = "Omni Ticket #4"
            S._save()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Please look at the logs.")[0], 200)
        self.remote = DOOR
        self.live("m1")
        self.tick(10)
        self.live("m1", green={"m1": 0.0})
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)
        self.live("m1", green={"m1": 8 * MIN})
        self.assertEqual(self.total("m1"), 18.0)
        self.assertEqual(self.saved()["green_sum"] + (self.wall - self.saved()["green_ts"]), 18 * MIN)

    # -- an outage: work a dropped network stopped
    def test_a_card_the_list_names_waiting_stays_green_with_its_clock_held(self):
        """A worker a dropped network stopped (the operator lists its card as waiting): the card stays
        green, both readings carry the same moment it was held, and the faces show the total standing still;
        once the worker is carried on the clock counts again from there."""
        self.live("m1")
        self.tick(10)
        self.live("m1", waiting=["m1"])
        self.tick(30)
        desk, phone = self.readings("m1")
        self.assertGreater(desk["greenStop"], 0)
        self.assertEqual(desk["greenStop"], phone["greenStop"])
        self.assertTrue(desk["bg"], "a card held for the internet is still green")
        self.assertEqual(self.total("m1"), 10.0)
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)
        self.assertEqual(self.readings("m1")[0]["greenStop"], 0)

    def test_a_held_card_stays_held_across_a_board_restart_until_the_operators_first_list(self):
        self.live("m1")
        self.tick(10)
        self.live("m1", waiting=["m1"])
        self.tick(5)
        self.restart(down=2)
        self.tick(1)
        self.assertEqual(self.total("m1"), 10.0, "the board counted the outage before the operator's first list")
        self.live("m1", waiting=["m1"])
        self.tick(3)
        self.assertEqual(self.total("m1"), 10.0)

    def test_the_agents_turn_on_a_held_card_counts(self):
        """The message that tells the agent of its cut-off workers is the agent's own work: the card
        counts again while the lane holds it."""
        self.live("m1")
        self.tick(10)
        self.live("m1", waiting=["m1"])
        self.tick(5)
        self.claim("m1")
        self.tick(4)
        self.assertEqual(self.total("m1"), 14.0)

    # -- a handoff: the workers were stopped for it, the card is not on the list and is not the person's turn
    def test_a_card_the_list_names_paused_stays_green_with_its_clock_held_on_both_faces_and_counts_on_when_listed(self):
        self.live("m1")
        self.tick(10)
        self.live(paused=["m1"])
        self.tick(30)
        desk, phone = self.readings("m1")
        self.assertGreater(desk["greenPaused"], 0)
        self.assertEqual((desk["greenPaused"], desk["greenStop"]), (phone["greenPaused"], phone["greenStop"]))
        self.assertEqual(desk["greenPaused"], desk["greenStop"], "paused and held at one moment")
        self.assertTrue(desk["bg"], "a paused card is still green underneath")
        self.assertEqual(self.total("m1"), 10.0)
        self.assertEqual(self.kept("m1"), 10.0, "the stretch was closed into the card's total")
        # the new conversation's worker is tied to it: the clock counts on from the time it had
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)
        desk, phone = self.readings("m1")
        self.assertEqual((desk["greenPaused"], desk["greenStop"], phone["greenPaused"]), (0, 0, 0))

    def test_a_paused_card_that_the_pause_leaves_closes_no_second_time_and_a_waiting_one_is_not_paused(self):
        self.live("m1", "m2")
        self.tick(4)
        self.live("m2", waiting=["m2"], paused=["m1"])
        self.tick(6)
        one, two = self.readings("m1")[0], self.readings("m2")[0]
        self.assertGreater(one["greenPaused"], 0)
        self.assertEqual((two["greenPaused"], two["greenStop"] > 0), (0, True), "a waiting card is held, not paused")
        self.assertEqual((self.total("m1"), self.total("m2")), (4.0, 4.0))

    def test_a_card_paused_stays_paused_across_a_board_restart_until_the_operators_first_list(self):
        self.live("m1")
        self.tick(10)
        self.live(paused=["m1"])
        self.tick(5)
        self.restart(down=2)
        self.tick(1)
        self.assertEqual(self.total("m1"), 10.0, "the board counted the outage before the operator's first list")
        self.assertGreater(self.readings("m1")[0]["greenPaused"], 0)
        self.live(paused=["m1"])
        self.tick(3)
        self.assertEqual(self.total("m1"), 10.0)
        self.assertGreater(self.readings("m1")[0]["greenPaused"], 0)
        # the first list that holds no card: the pause is over and the clock is gone with the green
        self.live()
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.readings("m1")[0]["greenPaused"], 0)

    def test_the_agents_turn_on_a_paused_card_counts_and_it_is_paused_again_after_its_reply(self):
        self.live("m1")
        self.tick(10)
        self.live(paused=["m1"])
        self.tick(5)
        self.claim("m1")
        self.tick(4)
        self.assertEqual(self.total("m1"), 14.0)
        self.assertEqual(self.readings("m1")[0]["greenPaused"], 0)
        self.reply("m1")
        self.tick(3)
        self.assertEqual(self.total("m1"), 14.0)
        self.assertGreater(self.readings("m1")[0]["greenPaused"], 0)

    def test_a_waiting_id_that_is_not_on_the_list_is_ignored_and_one_of_another_shape_is_a_400(self):
        self.live("m1", waiting=["m2", "nope"])
        self.tick(5)
        self.assertEqual(self.total("m1"), 5.0, "a waiting id that is not a listed card held another card")
        self.assertIsNone(self.total("m2"))
        for told in ({"waiting": "m1"}, {"waiting": [1]}, {"waiting": [""]}, {"waiting": ["x" * (S.LIVE_ID_MAX + 1)]},
                     {"waiting": ["m1"] * (S.LIVE_WORK_MAX + 1)}, {"waiting": {"m1": 1}}):
            with self.subTest(told=str(told)[:40]):
                self.seq += 1
                body = json.dumps({"run": self.run_id, "seq": self.seq, "cards": ["m1"], **told}).encode()
                status, said = self.agent("POST", "/live-work", "project=facilitator", body)
                self.assertEqual(status, 400, said)
                self.assertIn("waiting", said["error"])

    # -- sections and the Bin
    def test_green_through_doing_deferred_and_done_reads_30_and_ends_there(self):
        self.live("m1")
        self.tick(10)
        self.assertEqual(self.page("POST", "/park", "box=m1&v=1")[0], 200)
        self.tick(10)
        self.assertEqual(self.page("POST", "/done", "box=m1&v=1")[0], 200)
        self.tick(10)
        self.assertEqual(self.total("m1"), 30.0)
        self.live()
        self.tick(1)
        self.assertIsNone(self.total("m1"))

    def test_the_bin_keeps_the_stretch_and_a_card_brought_back_after_its_work_ended_starts_from_zero(self):
        self.live("m1")
        self.tick(30)
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        entry = next(e for e in json.loads(S.STATE_PATH.read_text())["bin"] if e["card"]["id"] == "m1")
        self.assertEqual(entry["card"].get("green_sum"), 30 * MIN)
        for key in ("green_ts", "green_held"):
            self.assertNotIn(key, entry["card"])
        self.tick(5)
        self.assertEqual(self.page("POST", "/bin/restore", "box=m1")[0], 200)
        self.live()
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 5.0, "the work ended in the Bin and the next stretch carried its total")

    # -- the faces
    def test_under_two_minutes_the_start_is_under_120_seconds_back_and_over_it_the_clock_reads_at_once(self):
        self.live("m1")
        self.tick(1)
        self.live()
        self.tick(1)
        self.live("m1")
        desk, _ = self.readings("m1")
        self.assertLess(self.wall - desk["greenTs"], 120, "the spinner's first two minutes were lost")
        self.tick(3)
        desk, _ = self.readings("m1")
        self.assertGreaterEqual(self.wall - desk["greenTs"], 120, "a stretch worked three minutes shows the spinner")
        self.assertEqual(self.total("m1"), 3.0)

    def test_a_phone_holding_an_older_reading_is_sent_the_card_whose_total_moved(self):
        def read(held=None):
            query = "" if held is None else f"held={held['rev']}&delta={held['epoch']}"
            status, board = asyncio.run(ask(self.app, "GET", "/m/state", query, headers=PAGE_READ, server=PHONE))
            self.assertEqual(status, 200)
            return board
        journal = mock.patch.object(S, "_phone_journal", S.PhoneJournal())
        journal.start()
        self.addCleanup(journal.stop)
        self.live("m1")
        self.tick(5)
        self.live()
        held = read()
        self.live("m1")
        got = read(held)
        self.assertEqual(got["delta"], held["rev"], "the phone was not answered from the journal")
        self.assertEqual([b["id"] for b in got["boxes"]], ["m1"])
        self.assertEqual(round((self.wall - got["boxes"][0]["greenTs"]) / MIN, 1), 0.0)

    # -- one stretch of work per go: the total starts over when the card comes back to the person
    def test_each_go_reads_only_its_own_stretch_and_the_time_between_is_the_last_message(self):
        self.live("m1")
        self.tick(30)
        self.assertEqual(self.total("m1"), 30.0)
        self.live()
        self.tick(5)
        self.assertIsNone(self.total("m1"), "between stretches the ticket shows the time since the last message")
        self.assertEqual(self.kept("m1"), 0.0)
        self.live("m1")
        self.assertEqual(self.total("m1"), 0.0)
        self.tick(7)
        self.assertEqual(self.total("m1"), 7.0)
        self.assertEqual(self.kept("m1"), 0.0, "the first stretch stayed in the total")

    def test_a_handoff_that_is_picked_up_is_one_stretch_and_one_the_new_conversation_drops_is_two(self):
        self.live("m1")
        self.tick(10)
        self.live(paused=["m1"])
        self.tick(30)
        self.live("m1")                # the fresh worker is tied: the same stretch carries on
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)
        self.live(paused=["m1"])
        self.tick(20)
        self.live()                    # the new conversation's first turn ended with no worker tied
        self.tick(3)
        self.assertIsNone(self.total("m1"))
        self.live("m1")
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0, "a dropped handoff carried its stretch into the next")

    def test_work_that_ended_while_the_board_was_down_starts_the_next_stretch_from_zero(self):
        self.live("m1")
        self.tick(20)
        self.restart(down=120)
        self.live()                    # the operator's first list after the start: the work is over
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.live("m1")
        self.tick(4)
        self.assertEqual(self.total("m1"), 4.0)

    def test_a_restart_and_a_sleep_inside_one_stretch_never_end_it(self):
        self.live("m1")
        self.tick(10)
        self.restart(down=5)
        self.tick(1)                   # the lane is not heard from yet: nothing ends
        self.assertEqual(self.total("m1"), 11.0)
        self.live("m1")
        self.tick(8 * 60, slept=True)
        self.tick(4)
        self.assertEqual(self.total("m1"), 15.0)

    def test_a_dropped_connection_holds_the_stretch_and_the_work_after_it_carries_on(self):
        self.live("m1")
        self.tick(10)
        self.live("m1", waiting=["m1"])
        self.tick(40)
        self.assertEqual(self.total("m1"), 10.0)
        self.live("m1")
        self.tick(5)
        self.assertEqual(self.total("m1"), 15.0)

    def test_work_that_ends_while_a_message_waits_starts_the_next_stretch_from_zero(self):
        """A message written while the work runs and still unanswered when it ends: the card has
        come back all the same, so the turn on that message reads from zero."""
        self.live("m1")
        self.tick(30)
        self.assertEqual(self.page("POST", "/send", "box=m1", b"And the phone too.")[0], 200)
        self.live()
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.kept("m1"), 0.0, "the ended work stayed in the total while a message waited")
        self.claim("m1")
        self.tick(2)
        self.assertEqual(self.total("m1"), 2.0)

    def test_a_claim_the_start_let_go_keeps_its_stretch_only_until_the_card_is_green_again(self):
        self.claim("m1")
        self.tick(10)
        self.restart(down=120)
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.kept("m1"), 10.0, "the start let the claim go and ended the turn's stretch")
        self.claim("m1")
        self.tick(1)
        self.assertEqual(self.total("m1"), 11.0)
        self.assertEqual(self.page("POST", "/send", "box=m1", b"One more thing.")[0], 200)
        self.reply("m1")               # the newer message still waits: the card has come back
        self.tick(1)
        self.assertIsNone(self.total("m1"))
        self.assertEqual(self.kept("m1"), 0.0, "a message left waiting kept the total past the restart's claim")


if __name__ == "__main__":
    unittest.main()
