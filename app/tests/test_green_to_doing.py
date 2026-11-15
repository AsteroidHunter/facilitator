"""A green card is in Doing (server.py: _green_now, _lit): the moment a card in
Deferred, Docked or Done turns green it moves to Doing, the way /park, /dock
and /done with v=0 take it out, on the Mac's reading and the phone's alike.

  flag      the working flag raised (/working v=1) on a card in each section
  claim     the lane's claim on a card in each section: a reminder going off,
            and a message on a card in Done
  bin       a card that comes back from the Bin under a live flag
  stays     a card that is not green stays where it is, a reply with no flag
            included; a card whose green ends stays in Doing
  refused   while a card is green no move takes it out of Doing (_green_move):
            /park, /dock and /done with v=1, /close and /delete, from the Mac
            board, the phone and an agent under a live flag, and from the
            pages under the lane's claim, are answered 409 with nothing
            changed; a card whose flag is off or expired, a move back to Doing
            and the Bin all go ahead
  pending   the agent's own move under its claim alone keeps the card in Doing
            and is made once, when its answer is posted or the claim ends
            without one (_move_after); a newer move, the person's included, a
            message from the person, a raised flag and the Bin let it go; a
            restart keeps it and makes it once
  old data  a board saved with a green card in a section starts with it in
            Doing, nothing else on the card changed, and the Bin untouched

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_green_to_doing.py
"""

import asyncio
import copy
import datetime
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
LOGS = Path(tempfile.mkdtemp(prefix="green-doing-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_green_doing", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
MINUTE = 60.0

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}

# each section: the route that puts a card there, the flag it sets, its stamp,
# and the transcript row a move back to Doing writes
SECTIONS = (("park", "parked", "parked_ts", "unpark"),
            ("dock", "docked", "docked_ts", "undock"),
            ("done", "done", "done_ts", "undone"))
MOVES = ("undone", "undock", "unpark")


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


class Base(unittest.TestCase):
    CARDS = ("m1", "m2", "m3", "m4", "m5")

    def setUp(self):
        self.zone = os.environ.get("TZ")
        os.environ["TZ"] = "America/Phoenix"
        time.tzset()
        self.dir = Path(tempfile.mkdtemp(prefix="green-doing-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "green to doing", "items": [
            {"id": bid, "bucket": "meta", "title": f"Card {bid}", "project": "facilitator"} for bid in self.CARDS]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.now = datetime.datetime(2026, 11, 3, 10, 0).timestamp()
        self.clock = mock.patch.object(S, "_sched_now", lambda: self.now)
        self.clock.start()
        self.hold = mock.patch.object(S, "TYPING_HOLD", 0.0)
        self.hold.start()
        S._load()
        self.app = S.build_app()

    def tearDown(self):
        self.hold.stop()
        self.clock.stop()
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)
        if self.zone is None:
            os.environ.pop("TZ", None)
        else:
            os.environ["TZ"] = self.zone
        time.tzset()

    # -- requests
    def agent(self, method, path, query="", body=b""):
        status, said = asyncio.run(ask(self.app, method, path, query, body, CURL))
        self.assertEqual(status, 200, (path, query, said))
        return said

    def page(self, method, path, query="", body=b""):
        status, said = asyncio.run(ask(self.app, method, path, query, body,
                                       PAGE_READ if method == "GET" else PAGE_WRITE))
        self.assertEqual(status, 200, (path, query, said))
        return said

    def wait(self):
        """What the lane's listener is handed, the connection held open until
        the board has answered."""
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

    def answer(self, got, words=b"Handled it."):
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.agent("POST", "/reply", f"box={got['box']}", words)

    # -- what the board holds
    def section(self, bid):
        card = S._box(bid)
        return ("done" if card["done"] else "parked" if card.get("parked") else "docked" if card.get("docked")
                else "doing")

    def moves(self, bid):
        if not S.TRANSCRIPT_PATH.exists():
            return []
        rows = [json.loads(line) for line in S.TRANSCRIPT_PATH.read_text().splitlines()]
        return [r["kind"] for r in rows if r.get("box") == bid and r["kind"] in MOVES]

    def desk(self, bid):
        return next(b for b in self.page("GET", "/state")["boxes"] if b["id"] == bid)

    def phone(self, bid):
        status, said = asyncio.run(ask(self.app, "GET", "/m/state", "", b"", PAGE_READ,
                                       server=("127.0.0.1", S.BRIDGE_PORT)))
        self.assertEqual(status, 200, said)
        return next(b for b in said["boxes"] if b["id"] == bid)

    def saved(self, bid):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == bid)

    def assertInDoingGreen(self, bid, move):
        self.assertEqual((self.section(bid), self.moves(bid)), ("doing", [move]))
        for read in (self.desk, self.phone):
            card = read(bid)
            self.assertEqual((card["parked"], card["docked"], card["done"]), (False, False, False), read.__name__)
            self.assertEqual((card["parkedTs"], card["dockedTs"], card["doneTs"]), (0, 0, 0), read.__name__)
            self.assertEqual(card["state"], "working", read.__name__)
        kept = self.saved(bid)
        self.assertEqual((kept["parked"], kept["docked"], kept["done"]), (False, False, False))
        for _route, _flag, stamp, _move in SECTIONS:
            self.assertNotIn(stamp, kept)


class TurnsGreen(Base):
    def test_a_raised_flag_brings_a_card_to_doing_from_each_section(self):
        for (route, flag, stamp, move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.page("POST", f"/{route}", f"box={bid}&v=1")
                self.assertEqual(self.section(bid), flag)
                self.assertIn(stamp, self.saved(bid))
                self.agent("POST", "/working", f"box={bid}&v=1")
                self.assertInDoingGreen(bid, move)
                self.assertTrue(self.desk(bid)["bg"])

    def test_the_lanes_claim_brings_a_card_to_doing_from_each_section(self):
        # a reminder going off is what hands a card out while it rests in a section
        shelved = dict(zip(("m1", "m2", "m3"), SECTIONS))
        for bid, (route, _flag, _stamp, _move) in shelved.items():
            self.agent("POST", "/schedule", f"box={bid}&agent=opus",
                       json.dumps({"text": f"Come back to {bid}", "at": "2026-11-03T10:05"}).encode())
            self.page("POST", f"/{route}", f"box={bid}&v=1")
        self.now += 5 * MINUTE
        self.assertEqual(S._schedule_tick(), 3)
        # going off moves nothing: the card is not green until it is handed out
        self.assertEqual([self.section(bid) for bid in shelved], ["parked", "docked", "done"])
        for _ in shelved:
            got = self.wait()
            bid = got["box"]
            self.assertEqual(len(got["reminder_messages"]), 1)
            self.assertInDoingGreen(bid, shelved[bid][3])
            self.assertTrue(self.desk(bid)["writing"])
            self.answer(got)
            # the reply finds it in Doing already and writes no second move
            self.assertEqual((self.section(bid), self.moves(bid)), ("doing", [shelved[bid][3]]))

    def test_a_message_handed_out_on_a_done_card_brings_it_to_doing(self):
        self.page("POST", "/done", "box=m3&v=1")
        # the board leaves done set on a message; the page lifts it after
        self.page("POST", "/send", "box=m3", b"One more thing")
        self.assertEqual(self.section("m3"), "done")
        got = self.wait()
        self.assertEqual((got["box"], got["messages"]), ("m3", ["One more thing"]))
        self.assertInDoingGreen("m3", "undone")

    def test_a_card_back_from_the_bin_under_a_live_flag_comes_to_doing(self):
        self.agent("POST", "/working", "box=m1&v=1")
        # green in Deferred, as a board saved before the rule could hold it,
        # since no move takes a green card there now
        with S._lock:
            S._box("m1").update(parked=True, parked_ts=time.time())
            S._save()
        self.page("POST", "/bin", "box=m1")
        self.page("POST", "/bin/restore", "box=m1")
        self.assertInDoingGreen("m1", "unpark")
        # one that is not green comes back to its own section
        self.page("POST", "/dock", "box=m2&v=1")
        self.page("POST", "/bin", "box=m2")
        self.page("POST", "/bin/restore", "box=m2")
        self.assertEqual((self.section("m2"), self.moves("m2")), ("docked", []))


class Stays(Base):
    def test_a_card_that_is_not_green_stays_where_it_is(self):
        for (route, flag, _stamp, _move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.page("POST", f"/{route}", f"box={bid}&v=1")
                # an agent's reply with no flag up turns the card yellow, not green
                self.agent("POST", "/reply", f"box={bid}", b"Here is what I found.")
                self.assertEqual((self.section(bid), self.moves(bid)), (flag, []))
                self.assertEqual(self.desk(bid)["state"], "done" if flag == "done" else
                                 "parked" if flag == "parked" else "yours")

    def test_a_card_whose_green_ends_stays_in_doing(self):
        self.page("POST", "/park", "box=m1&v=1")
        self.agent("POST", "/working", "box=m1&v=1")
        self.agent("POST", "/reply", "box=m1", b"Still on it.")
        self.assertEqual(S._box("m1")["state"], "deferred")
        self.agent("POST", "/working", "box=m1&v=0")
        self.assertEqual((self.section("m1"), self.moves("m1")), ("doing", ["unpark"]))
        self.assertEqual(self.desk("m1")["state"], "yours")

    def test_a_card_in_doing_turning_green_writes_no_move(self):
        self.agent("POST", "/working", "box=m1&v=1")
        self.page("POST", "/send", "box=m2", b"Look at this")
        self.answer(self.wait())
        self.assertEqual((self.moves("m1"), self.moves("m2")), ([], []))


# every move out of Doing: its route, its query and the section it takes a card to
OUT = (("/park", "v=1", "parked"), ("/dock", "v=1", "docked"), ("/done", "v=1", "done"),
       ("/close", "", "done"), ("/delete", "", "done"))
CALLERS = {"mac": (PAGE_WRITE, None), "phone": (PAGE_WRITE, ("127.0.0.1", S.BRIDGE_PORT)),
           "agent": (CURL, None)}


class Moves(Base):
    def setUp(self):
        super().setUp()
        S._PARK_ORDER.clear()
        # a reply on each card, so /close and /delete mark it done and never remove it
        for bid in self.CARDS:
            self.agent("POST", "/reply", f"box={bid}", b"Here is what I found.")

    def move(self, who, route, query, bid):
        headers, server = CALLERS[who]
        return asyncio.run(ask(self.app, "POST", route, f"box={bid}" + (f"&{query}" if query else ""),
                               b"", headers, server=server))

    def assertKept(self, bid, status, said, why):
        self.assertEqual(status, 409, said)
        self.assertEqual(said["error"], why)
        self.assertTrue(said["green"])
        self.assertEqual((said["parked"], said["docked"], said["done"]), (False, False, False))
        self.assertEqual((self.section(bid), self.moves(bid)), ("doing", []))
        rows = [json.loads(line)["kind"] for line in S.TRANSCRIPT_PATH.read_text().splitlines()
                if json.loads(line).get("box") == bid]
        self.assertFalse({"park", "dock", "done"} & set(rows), rows)
        kept = self.saved(bid)
        self.assertFalse(kept.get("parked") or kept.get("docked") or kept["done"], kept)


class Refused(Moves):
    def test_no_one_moves_a_card_out_of_doing_under_its_working_flag(self):
        self.agent("POST", "/working", "box=m1&v=1")
        for who in CALLERS:
            for route, query, _section in OUT:
                with self.subTest(who=who, route=route):
                    status, said = self.move(who, route, query, "m1")
                    self.assertKept("m1", status, said, S.GREEN_FLAG_STAYS)
        self.assertEqual(self.desk("m1")["state"], "working")

    def test_the_pages_keep_a_card_in_doing_under_its_lanes_claim(self):
        self.page("POST", "/send", "box=m1", b"Look at this")
        got = self.wait()
        self.assertEqual(got["box"], "m1")
        self.assertTrue(self.desk("m1")["writing"])
        for who in ("mac", "phone"):
            for route, query, _section in OUT:
                with self.subTest(who=who, route=route):
                    status, said = self.move(who, route, query, "m1")
                    self.assertKept("m1", status, said, S.GREEN_CLAIM_STAYS)
        # once the reply ends the claim the card moves as any card does
        self.answer(got)
        self.page("POST", "/park", "box=m1&v=1")
        self.assertEqual(self.section("m1"), "parked")

    def test_an_agent_that_drops_its_flag_then_moves_the_card(self):
        for (route, query, section), bid in zip(OUT, self.CARDS):
            with self.subTest(route=route):
                self.agent("POST", "/working", f"box={bid}&v=1")
                self.agent("POST", "/reply", f"box={bid}", b"Finished.")
                self.agent("POST", "/working", f"box={bid}&v=0")
                status, said = self.move("agent", route, query, bid)
                self.assertEqual((status, said["ok"]), (200, True), said)
                self.assertEqual(self.section(bid), section)

    def test_a_card_that_is_not_green_moves_as_before(self):
        for who in CALLERS:
            for (route, query, section), bid in zip(OUT, self.CARDS):
                with self.subTest(who=who, route=route):
                    status, said = self.move(who, route, query, bid)
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertEqual(self.section(bid), section)
                    self.page("POST", "/done", f"box={bid}&v=0")
                    self.page("POST", "/park", f"box={bid}&v=0")
                    self.page("POST", "/dock", f"box={bid}&v=0")
                    self.assertEqual(self.section(bid), "doing")

    def test_a_card_whose_flag_expired_moves(self):
        self.agent("POST", "/working", "box=m1&v=1")
        status, said = self.move("mac", "/park", "v=1", "m1")
        self.assertEqual(status, 409, said)
        # LANE_QUIET with no request from the lane: the green expires, the flag with it
        later = S._lane_now() + S.LANE_QUIET + 1
        with mock.patch.object(S, "_lane_now", lambda: later):
            with S._lock:
                self.assertFalse(S._flag_live(S._box("m1")))
            for who, (route, query, section) in zip(("phone", "mac"), (OUT[0], OUT[2])):
                with self.subTest(who=who, route=route):
                    status, said = self.move(who, route, query, "m1")
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertEqual(self.section("m1"), section)

    def test_a_green_card_still_goes_back_to_doing_and_to_the_bin(self):
        self.agent("POST", "/working", "box=m1&v=1")
        # a green card outside Doing, as a board saved before the rule could hold one
        with S._lock:
            S._box("m1").update(parked=True, parked_ts=time.time())
            S._save()
        status, said = self.move("mac", "/dock", "v=1", "m1")
        self.assertEqual((status, said["green"], said["parked"]), (409, True, True), said)
        self.page("POST", "/park", "box=m1&v=0")
        self.assertEqual((self.section("m1"), self.moves("m1")), ("doing", ["unpark"]))
        self.page("POST", "/bin", "box=m1")
        self.assertIsNone(S._box("m1"))
        self.page("POST", "/bin/restore", "box=m1")
        self.assertEqual((self.section("m1"), self.desk("m1")["state"]), ("doing", "working"))

    def test_a_refused_move_keeps_the_pages_order(self):
        # the refusal comes after the stream's order is judged, so a later
        # command from the same page still goes and an older one is still stale
        self.agent("POST", "/working", "box=m1&v=1")
        status, said = self.move("mac", "/park", "v=1&sid=pA&seq=5", "m1")
        self.assertEqual(status, 409, said)
        self.agent("POST", "/working", "box=m1&v=0")
        status, said = self.move("mac", "/park", "v=1&sid=pA&seq=4", "m1")
        self.assertEqual((status, said["ok"], said["stale"]), (200, False, "superseded"), said)
        status, said = self.move("mac", "/park", "v=1&sid=pA&seq=6", "m1")
        self.assertEqual((status, said["ok"], self.section("m1")), (200, True, "parked"), said)


class Pending(Moves):
    """The agent answering a card moves it on the person's word: the card
    stays in Doing, green, until the answer is posted, and moves then."""

    def held(self, bid, words=b"Put this one away"):
        self.page("POST", "/send", f"box={bid}", words)
        got = self.wait()
        self.assertEqual(got["box"], bid)
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        return got

    def rows(self, bid):
        return [json.loads(line)["kind"] for line in S.TRANSCRIPT_PATH.read_text().splitlines()
                if json.loads(line).get("box") == bid and json.loads(line)["kind"] in ("park", "dock", "done")]

    def test_the_move_is_made_when_the_answer_is_posted(self):
        # each route: what the agent is told is pending, what is kept on the
        # card, and the transcript row the move writes once it is made
        made = {"/park": ("deferred", "deferred", "park"), "/dock": ("docked", "docked", "dock"),
                "/done": ("done", "done", "done"), "/close": ("done", "close", "done"),
                "/delete": ("done", "close", "done")}
        for (route, query, section), bid in zip(OUT, self.CARDS):
            pending, kept, row = made[route]
            with self.subTest(route=route):
                self.held(bid)
                status, said = self.move("agent", route, query, bid)
                self.assertEqual((status, said["ok"], said["pending"]), (200, True, pending), said)
                self.assertIn("when your answer is posted", said["note"])
                self.assertEqual((said["parked"], said["docked"], said["done"]), (False, False, False))
                # the card stays in Doing, green, on the Mac's reading and the phone's
                self.assertEqual(self.section(bid), "doing")
                for read in (self.desk, self.phone):
                    card = read(bid)
                    self.assertEqual((card["parked"], card["docked"], card["done"], card["state"]),
                                     (False, False, False, "working"), read.__name__)
                self.assertEqual((self.saved(bid)["move_after"]["to"], self.rows(bid)), (kept, []))
                self.agent("POST", "/reply", f"box={bid}", b"Done as asked.")
                self.assertEqual((self.section(bid), self.rows(bid)), (section, [row]))
                self.assertNotIn("move_after", self.saved(bid))
                self.assertNotEqual(self.desk(bid)["state"], "working")

    def test_a_turn_that_ends_with_no_answer_makes_it_too(self):
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        self.agent("POST", "/release", "box=m1")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("parked", ["park"]))
        # and a claim the board takes back, at the board clock's next sweep
        self.held("m2")
        self.move("agent", "/dock", "v=1", "m2")
        with S._lock:
            S._state["busy"]["facilitator"] = None
            S._state["claimed"]["facilitator"] = []
            self.assertEqual(self.section("m2"), "doing")
            S._sweep_clocks()
        self.assertEqual((self.section("m2"), self.rows("m2")), ("docked", ["dock"]))
        self.assertNotIn("move_after", self.saved("m2"))

    def test_the_person_moving_the_card_first_lets_it_go(self):
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        # the person's dock is refused, the card being green, and is newer all the same
        status, said = self.move("mac", "/dock", "v=1", "m1")
        self.assertEqual((status, said["green"]), (409, True), said)
        self.assertNotIn("move_after", self.saved("m1"))
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("doing", []))
        # from the phone, a move back to Doing does the same
        self.held("m2")
        self.move("agent", "/done", "v=1", "m2")
        status, said = self.move("phone", "/done", "v=0", "m2")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.agent("POST", "/reply", "box=m2", b"Looked at it.")
        self.assertEqual((self.section("m2"), self.rows("m2")), ("doing", []))

    def test_a_message_from_the_person_lets_it_go(self):
        # a message takes a card back to Doing, so one written while the move
        # waits keeps the card there with the message waiting, from the Mac
        # and the phone alike, whichever section the move asked for
        for (route, query, _section), bid in zip(OUT, self.CARDS):
            for who in ("mac", "phone"):
                with self.subTest(route=route, who=who):
                    self.held(bid)
                    status, said = self.move("agent", route, query, bid)
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    headers, server = CALLERS[who]
                    status, said = asyncio.run(ask(self.app, "POST", "/send", f"box={bid}",
                                                   b"One more thing", headers, server=server))
                    self.assertEqual(status, 200, said)
                    self.assertNotIn("move_after", self.saved(bid))
                    self.agent("POST", "/reply", f"box={bid}", b"Looked at it.")
                    self.assertEqual((self.section(bid), self.rows(bid)), ("doing", []))
                    self.assertEqual(self.desk(bid)["state"], "queued")
                    self.answer(self.wait())

    def test_a_newer_move_a_raised_flag_and_the_bin_let_it_go(self):
        # the agent's next move replaces the first
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        status, said = self.move("agent", "/dock", "v=1", "m1")
        self.assertEqual(said["pending"], "docked")
        self.agent("POST", "/reply", "box=m1", b"Docked it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("docked", ["dock"]))
        # the flag raised over the claim keeps the card green, and in Doing
        self.held("m2")
        self.move("agent", "/park", "v=1", "m2")
        self.agent("POST", "/working", "box=m2&v=1")
        self.assertNotIn("move_after", self.saved("m2"))
        self.agent("POST", "/reply", "box=m2", b"Progress so far.")
        self.agent("POST", "/working", "box=m2&v=0")
        self.assertEqual((self.section("m2"), self.rows("m2")), ("doing", []))
        # the Bin: a restored card is back in Doing, and nothing waits on it
        self.held("m3")
        self.move("agent", "/park", "v=1", "m3")
        self.page("POST", "/bin", "box=m3")
        self.page("POST", "/bin/restore", "box=m3")
        self.assertNotIn("move_after", self.saved("m3"))
        with S._lock:
            S._sweep()
        self.assertEqual((self.section("m3"), self.rows("m3")), ("doing", []))

    def test_a_restart_keeps_it_and_makes_it_once(self):
        # the claim kept through the restart: the move waits for the answer
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        S._load()
        self.assertEqual((self.section("m1"), S._box("m1")["move_after"]["to"]), ("doing", "deferred"))
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        self.agent("POST", "/reply", "box=m1", b"Deferred it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("parked", ["park"]))
        S._load()
        self.page("GET", "/state")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("parked", ["park"]))
        # a board saved after the claim ended and before the move was made
        self.held("m2")
        self.move("agent", "/done", "v=1", "m2")
        with S._lock:
            S._state["busy"]["facilitator"] = None
            S._state["claimed"]["facilitator"] = []
            S._state["ack"]["facilitator"] = None
            S._save()
        S._load()
        self.assertEqual(self.section("m2"), "doing")
        self.page("GET", "/state")
        self.assertEqual((self.section("m2"), self.rows("m2")), ("done", ["done"]))
        S._load()
        self.page("GET", "/state")
        self.assertEqual((self.section("m2"), self.rows("m2")), ("done", ["done"]))
        self.assertEqual([b["id"] for b in S._state["boxes"]], list(self.CARDS), "no card lost")


class OldData(Base):
    def test_a_saved_green_card_in_a_section_starts_in_doing(self):
        now = time.time()
        shelve = {"m1": ("parked", "parked_ts"), "m2": ("docked", "docked_ts"), "m3": ("done", "done_ts"),
                  "m4": ("parked", "parked_ts"), "m5": ("parked", "parked_ts")}
        with S._lock:
            for bid, (flag, stamp) in shelve.items():
                S._box(bid)[flag] = True
                S._box(bid)[stamp] = now - 100
            # m1 and m3 under a raised flag, m2 held by its lane's claim, m4 not green
            S._box("m1").update(flag=True, state="working")
            S._box("m3").update(flag=True, state="deferred")
            S._state["busy"]["facilitator"] = "m2"
            S._state["claimed"]["facilitator"] = []
            S._state["busy_ts"]["facilitator"] = now
            # and m5 green in the Bin, which is in no section
            S._box("m5").update(flag=True, state="working")
            S._bin_box(S._box("m5"))
            S._save()
        before = json.loads(S.STATE_PATH.read_text())
        S._load()
        after = json.loads(S.STATE_PATH.read_text())
        for bid, move in (("m1", "unpark"), ("m2", "undock"), ("m3", "undone")):
            flag, stamp = shelve[bid]
            was = next(b for b in before["boxes"] if b["id"] == bid)
            now_card = next(b for b in after["boxes"] if b["id"] == bid)
            self.assertEqual((self.section(bid), self.moves(bid)), ("doing", [move]))
            self.assertNotIn(stamp, now_card)
            # nothing else on the card changes but its last changed time
            for card in (was, now_card):
                for key in (flag, stamp, "changed"):
                    card.pop(key, None)
            self.assertEqual(now_card, was, bid)
        self.assertEqual(S._state["busy"]["facilitator"], "m2", "the claim itself is kept")
        self.assertEqual((self.section("m4"), self.moves("m4")), ("parked", []))
        self.assertEqual(next(b for b in after["boxes"] if b["id"] == "m4")["parked_ts"], now - 100)
        self.assertEqual(after["bin"], before["bin"], "the Bin is left alone")
        self.assertEqual(self.desk("m1")["state"], "working")
        self.assertFalse(self.phone("m2")["docked"])
        # a second start finds nothing left to move
        S._load()
        self.assertEqual([self.moves(bid) for bid in ("m1", "m2", "m3")], [["unpark"], ["undock"], ["undone"]])


if __name__ == "__main__":
    unittest.main()
