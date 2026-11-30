"""A green card comes to Doing, and the person's press always works
(server.py: _green_now, _lit, _green_move): the moment a card in Deferred,
Docked or Done turns green on its own it moves to Doing, the way /park, /dock
and /done with v=0 take it out, on the Mac's reading and the phone's alike; a
press of the person's on a green card moves it at once, and it stays green in
its new section until the work ends.

  flag      the working flag raised (/working v=1) on a card in each section; a
            flag raised on a card already green leaves it where it is
  claim     the lane's claim on a card in each section: a reminder going off,
            and a message on a card in Done; the card moves when the claim
            turns it green, at /ack, so a claim not confirmed yet moves
            nothing, a press made before the ack is the newer move, and a
            claim never confirmed leaves the card where it was
  bin      a card that comes back from the Bin under a live flag
  stays     a card that is not green stays where it is, a reply with no flag
            included; a card whose green ends stays in Doing
  refused   the agent's own /park, /dock and /done with v=1, /close and /delete
            under a live flag are answered 409 with nothing changed; a card
            whose flag is off or expired, a move back to Doing and the Bin all
            go ahead
  pending   the agent's own move under its claim alone is held and made once,
            when its answer is posted or the claim ends without one
            (_move_after); a newer move, the person's included, a message from
            the person, a raised flag and the Bin let it go; a restart keeps
            it and makes it once
  pressed   the person's move of a green card, from the Mac board or the
            phone, under the claim and under a live flag alike, is made at
            once and answered with no pending: the card is in its section,
            green, with one transcript row; a press on Doing brings it back, a
            newer press replaces it, a message after it brings the card to
            Doing, a raised flag leaves it, a move already stale is judged
            first; a restart leaves it where it is
  empty     a card an agent made and raised its flag on before its first
            reply is empty and green: the cross puts it in Done, green, and
            the reply lands on it; an empty card that is not green is removed
  filed     a card the person put in Done, Docked or Deferred after writing to
            it stays there, green, when the claim takes it; the agent is told
            (filed, in /wait and /fresh, and in /reply's answer) and brings the
            card back to Doing with doing=1 on its reply or with /doing, under
            the claim or after; a reminder, a message written after the card
            was put away (in the card or its widget) bring it to Doing; a
            hand-off taken back leaves the card in its section; a message sent
            with stay is a message written before the filing
  restart   a move v0.4.126 to v0.4.137 saved for the person is made once at
            start, with the filing time given back; a board saved with a green
            card in a section starts with it still there, and the Bin untouched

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
ROWS = ("park", "dock", "done", *MOVES)
# the row a press into each section writes, and the press that brings a card back
ROW = {"parked": "park", "docked": "dock", "done": "done"}
BACK = {"parked": "/park", "docked": "/dock", "done": "/done"}
# the section the agent is told a card stands in (filed), by the route that put it there
FILED = {"park": "deferred", "dock": "docked", "done": "done"}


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

    def wait(self, ack=True):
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
        # a claim paints its card green once confirmed (server.py: _claim_paints)
        if ack and got.get("ack"):
            self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        return got

    def answer(self, got, words=b"Handled it."):
        """Acknowledge the claim and post the reply; what /reply answered."""
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        return self.agent("POST", "/reply", f"box={got['box']}", words)

    def claimed(self, bid, words=b"Put this one away"):
        """A message from the person, taken by the lane's claim and acknowledged."""
        self.page("POST", "/send", f"box={bid}", words)
        got = self.wait()
        self.assertEqual(got["box"], bid)
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        return got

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

    def rows(self, bid):
        """Every move row the card has in the transcript, in order."""
        if not S.TRANSCRIPT_PATH.exists():
            return []
        rows = [json.loads(line) for line in S.TRANSCRIPT_PATH.read_text().splitlines()]
        return [r["kind"] for r in rows if r.get("box") == bid and r["kind"] in ROWS]

    def desk(self, bid):
        return next(b for b in self.page("GET", "/state")["boxes"] if b["id"] == bid)

    def phone(self, bid):
        status, said = asyncio.run(ask(self.app, "GET", "/m/state", "", b"", PAGE_READ,
                                       server=("127.0.0.1", S.BRIDGE_PORT)))
        self.assertEqual(status, 200, said)
        return next(b for b in said["boxes"] if b["id"] == bid)

    def saved(self, bid):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == bid)

    def assertGreenIn(self, bid, flag):
        """The card stands in the section, green, on the Mac's reading and the
        phone's and as saved, with no move waiting on it."""
        self.assertEqual(self.section(bid), flag)
        for read in (self.desk, self.phone):
            card = read(bid)
            self.assertTrue(card[flag], read.__name__)
            self.assertTrue(card["writing"] or card["bg"], read.__name__)
        self.assertTrue(self.saved(bid)[flag])
        self.assertNotIn("move_after", self.saved(bid))

    def assertNotGreenIn(self, bid, flag):
        """The card stands in the section, not green and with no move, on the
        Mac's reading and the phone's and as saved."""
        self.assertEqual((self.section(bid), self.moves(bid)), (flag, []))
        for read in (self.desk, self.phone):
            card = read(bid)
            self.assertTrue(card[flag], read.__name__)
            self.assertFalse(card["writing"] or card["bg"], read.__name__)
            self.assertNotEqual(card["state"], "working", read.__name__)
            self.assertFalse(card["greenTs"], read.__name__)
        self.assertTrue(self.saved(bid)[flag])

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
            got = self.wait(ack=False)
            bid = got["box"]
            self.assertEqual(len(got["reminder_messages"]), 1)
            self.assertNotIn("filed", got)
            # the claim not confirmed yet has not turned the card green, so it
            # has not moved it either: the move lands with the green, at /ack
            self.assertNotGreenIn(bid, shelved[bid][1])
            self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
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
        # green in Deferred, where the person's press put it while it worked
        self.page("POST", "/park", "box=m1&v=1")
        self.assertGreenIn("m1", "parked")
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

    def test_a_flag_raised_on_a_card_already_green_in_a_section_leaves_it_there(self):
        # green under an earlier flag
        for (route, flag, stamp, _move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag, green="flag"):
                self.agent("POST", "/working", f"box={bid}&v=1")
                self.page("POST", f"/{route}", f"box={bid}&v=1")
                filed_at = self.saved(bid)[stamp]
                self.agent("POST", "/working", f"box={bid}&v=1")
                self.assertGreenIn(bid, flag)
                self.assertEqual((self.saved(bid)[stamp], self.rows(bid)), (filed_at, [ROW[flag]]))
        # and under the lane's claim
        self.claimed("m4")
        self.page("POST", "/dock", "box=m4&v=1")
        self.agent("POST", "/working", "box=m4&v=1")
        self.assertGreenIn("m4", "docked")
        self.assertEqual(self.rows("m4"), ["dock"])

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
    def test_the_agent_does_not_move_a_card_out_of_doing_under_its_working_flag(self):
        self.agent("POST", "/working", "box=m1&v=1")
        for route, query, _section in OUT:
            with self.subTest(route=route):
                status, said = self.move("agent", route, query, "m1")
                self.assertKept("m1", status, said, S.GREEN_FLAG_STAYS)
        self.assertEqual(self.desk("m1")["state"], "working")
        self.assertNotIn("move_after", self.saved("m1"))

    def test_the_agent_is_refused_on_a_card_the_person_put_away_under_the_flag_too(self):
        self.agent("POST", "/working", "box=m1&v=1")
        self.move("mac", "/park", "v=1", "m1")
        status, said = self.move("agent", "/dock", "v=1", "m1")
        self.assertEqual((status, said["green"], said["parked"], said["docked"]), (409, True, True, False), said)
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
        status, said = self.move("agent", "/park", "v=1", "m1")
        self.assertEqual(status, 409, said)
        # LANE_QUIET with no request from the lane: the green expires, the flag with it
        later = S._lane_now() + S.LANE_QUIET + 1
        with mock.patch.object(S, "_lane_now", lambda: later):
            with S._lock:
                self.assertFalse(S._flag_live(S._box("m1")))
            for who, (route, query, section) in zip(("agent", "phone", "mac"), (OUT[1], OUT[0], OUT[2])):
                with self.subTest(who=who, route=route):
                    status, said = self.move(who, route, query, "m1")
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertEqual(self.section("m1"), section)
                    self.assertNotIn("pending", said)
                    self.page("POST", BACK[section], "box=m1&v=0")

    def test_a_green_card_still_goes_back_to_doing_and_to_the_bin(self):
        self.agent("POST", "/working", "box=m1&v=1")
        # a green card outside Doing, where the person's press put it
        self.move("mac", "/park", "v=1", "m1")
        status, said = self.move("agent", "/dock", "v=1", "m1")
        self.assertEqual((status, said["green"], said["parked"]), (409, True, True), said)
        self.page("POST", "/park", "box=m1&v=0")
        self.assertEqual((self.section("m1"), self.moves("m1")), ("doing", ["unpark"]))
        self.page("POST", "/bin", "box=m1")
        self.assertIsNone(S._box("m1"))
        self.page("POST", "/bin/restore", "box=m1")
        self.assertEqual((self.section("m1"), self.desk("m1")["state"]), ("doing", "working"))


class Pressed(Moves):
    """The person's press always works: a green card moves at once and stays
    green in its new section while the work runs."""

    def test_a_press_under_the_claim_moves_the_card_at_once_from_the_mac_and_the_phone(self):
        for who in ("mac", "phone"):
            for route, query, flag in OUT:
                with self.subTest(who=who, route=route):
                    self.claimed("m1")
                    before = self.rows("m1")
                    status, said = self.move(who, route, query, "m1")
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertNotIn("pending", said)
                    self.assertGreenIn("m1", flag)
                    self.assertEqual(self.rows("m1"), [*before, ROW[flag]])
                    # the answer ends the claim and leaves the card where the person put it
                    self.agent("POST", "/reply", "box=m1", b"Looked at it.")
                    self.assertEqual((self.section("m1"), self.rows("m1")), (flag, [*before, ROW[flag]]))
                    self.assertFalse(self.desk("m1")["writing"])
                    self.page("POST", BACK[flag], "box=m1&v=0")

    def test_a_press_under_a_live_working_flag_moves_the_card_at_once_too(self):
        self.agent("POST", "/working", "box=m1&v=1")
        for who in ("mac", "phone"):
            for route, query, flag in OUT:
                with self.subTest(who=who, route=route):
                    before = self.rows("m1")
                    status, said = self.move(who, route, query, "m1")
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertNotIn("pending", said)
                    self.assertGreenIn("m1", flag)
                    self.assertTrue(self.desk("m1")["bg"])
                    self.assertEqual(self.rows("m1"), [*before, ROW[flag]])
                    self.page("POST", BACK[flag], "box=m1&v=0")
        # a reply under the flag and the flag dropping leave the card where it was put
        self.move("phone", "/park", "v=1", "m1")
        self.agent("POST", "/reply", "box=m1", b"Still on it.")
        self.assertGreenIn("m1", "parked")
        rows = self.rows("m1")
        self.agent("POST", "/working", "box=m1&v=0")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("parked", rows))
        self.assertFalse(self.desk("m1")["bg"])

    def test_a_press_on_doing_brings_the_card_back_at_once_still_green(self):
        undo = {"parked": "unpark", "docked": "undock", "done": "undone"}
        for who in ("mac", "phone"):
            for route, query, flag in OUT:
                with self.subTest(who=who, route=route):
                    self.claimed("m1")
                    before = self.rows("m1")
                    self.move(who, route, query, "m1")
                    status, said = self.move(who, BACK[flag], "v=0", "m1")
                    self.assertEqual((status, said["ok"]), (200, True), said)
                    self.assertEqual(self.section("m1"), "doing")
                    for read in (self.desk, self.phone):
                        card = read("m1")
                        self.assertEqual((card["parked"], card["docked"], card["done"]), (False, False, False))
                        self.assertTrue(card["writing"], read.__name__)
                    self.assertEqual(self.rows("m1"), [*before, ROW[flag], undo[flag]])
                    self.agent("POST", "/reply", "box=m1", b"Looked at it.")
                    self.assertEqual(self.section("m1"), "doing")

    def test_a_second_press_replaces_the_first(self):
        self.claimed("m1")
        self.move("mac", "/park", "v=1", "m1")
        status, said = self.move("phone", "/dock", "v=1", "m1")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertGreenIn("m1", "docked")
        self.assertFalse(self.saved("m1").get("parked"))
        self.agent("POST", "/reply", "box=m1", b"Docked it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("docked", ["park", "dock"]))

    def test_a_press_lets_go_of_a_move_the_agent_held(self):
        self.claimed("m1")
        status, said = self.move("agent", "/park", "v=1", "m1")
        self.assertEqual((status, said["pending"]), (200, "deferred"), said)
        self.assertEqual(self.saved("m1")["move_after"]["to"], "deferred")
        status, said = self.move("mac", "/dock", "v=1", "m1")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertGreenIn("m1", "docked")
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("docked", ["dock"]))

    def test_a_press_keeps_the_pages_order(self):
        # the stream's order is judged first, so a later command from the same
        # page still goes and an older one is still stale
        self.agent("POST", "/working", "box=m1&v=1")
        status, said = self.move("mac", "/park", "v=1&sid=pA&seq=5", "m1")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertGreenIn("m1", "parked")
        status, said = self.move("mac", "/park", "v=1&sid=pA&seq=4", "m1")
        self.assertEqual((status, said["ok"], said["stale"]), (200, False, "superseded"), said)
        status, said = self.move("mac", "/dock", "v=1&sid=pA&seq=6", "m1")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertGreenIn("m1", "docked")

    def test_a_move_the_message_overtook_is_judged_first(self):
        self.claimed("m1")
        before = time.time() - 5
        self.page("POST", "/send", "box=m1", b"Another thing")
        status, said = self.move("mac", "/park", f"v=1&after={before}", "m1")
        self.assertEqual((status, said["ok"], said["stale"]), (200, False, "message"), said)
        self.assertEqual((self.section("m1"), self.rows("m1")), ("doing", []))
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual(self.section("m1"), "doing")

    def test_a_message_after_the_press_brings_the_card_back_to_doing(self):
        self.claimed("m1")
        self.move("mac", "/park", "v=1", "m1")
        self.page("POST", "/send", "box=m1", b"Wait, one more thing")
        self.assertEqual(self.section("m1"), "doing")
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual(self.section("m1"), "doing")
        self.answer(self.wait())
        # a message held on the page for its last words, which lands after the press, leaves the card
        self.claimed("m2")
        self.move("mac", "/dock", "v=1", "m2")
        self.page("POST", "/send", "box=m2&stay=1", b"Thanks for all of it")
        self.assertGreenIn("m2", "docked")
        self.agent("POST", "/reply", "box=m2", b"Done.")
        self.assertEqual(self.section("m2"), "docked")

    def test_closing_a_green_card_with_messages_marks_it_done_and_keeps_the_claim(self):
        self.claimed("m1")
        status, said = self.move("mac", "/close", "", "m1")
        self.assertEqual((status, said["ok"], said["action"]), (200, True, "done"), said)
        self.assertGreenIn("m1", "done")
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual((self.section("m1"), S._state["busy"]["facilitator"]), ("done", None))

    def test_a_restart_leaves_a_pressed_card_where_it_is(self):
        self.claimed("m1")
        self.move("mac", "/done", "v=1", "m1")
        S._load()
        self.assertGreenIn("m1", "done")
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        self.agent("POST", "/reply", "box=m1", b"Done.")
        S._load()
        self.page("GET", "/state")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("done", ["done"]))


class Empty(Base):
    """A card an agent made for a finding of its own is empty until its first
    reply, and agents raise their flag on it before that reply. The person's
    cross on it is a press on a green card like any other: the card goes to
    Done and stays green there, and the reply lands on it, never on a card the
    board removed."""

    def test_closing_an_empty_card_an_agent_works_on_puts_it_in_done_and_its_reply_lands(self):
        # the seed's cards are empty, as a card /create made is until its first reply
        cards = iter(self.CARDS)
        for who in ("mac", "phone"):
            for route in ("/close", "/delete"):
                with self.subTest(who=who, route=route):
                    bid = next(cards)
                    self.assertFalse(S._box_has_content(S._box(bid)))
                    self.agent("POST", "/working", f"box={bid}&v=1")
                    headers, server = CALLERS[who]
                    status, said = asyncio.run(ask(self.app, "POST", route, f"box={bid}", b"", headers, server=server))
                    self.assertEqual((status, said.get("action")), (200, "done"), said)
                    self.assertGreenIn(bid, "done")
                    posted = self.agent("POST", "/reply", f"box={bid}", b"Here is the finding.")
                    self.assertEqual(posted.get("filed"), "done", posted)
                    self.assertEqual((self.section(bid), S._box(bid)["replies"]), ("done", 1))

    def test_an_empty_card_that_is_not_green_is_still_removed(self):
        bid = self.CARDS[-1]
        said = self.page("POST", "/close", f"box={bid}")
        self.assertEqual(said["action"], "deleted", said)
        self.assertIsNone(S._box(bid))


class Pending(Moves):
    """The agent answering a card moves it on the person's word: the card
    stays in Doing, green, until the answer is posted, and moves then."""

    held = Base.claimed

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

    def test_the_agent_asking_again_replaces_its_move_and_a_move_back_to_doing_lets_it_go(self):
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        status, said = self.move("agent", "/dock", "v=1", "m1")
        self.assertEqual(said["pending"], "docked")
        self.agent("POST", "/reply", "box=m1", b"Docked it.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("docked", ["dock"]))
        # the page's move back to Doing, from the phone, does the same
        self.held("m2")
        self.move("agent", "/done", "v=1", "m2")
        status, said = self.move("phone", "/done", "v=0", "m2")
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertNotIn("move_after", self.saved("m2"))
        self.agent("POST", "/reply", "box=m2", b"Looked at it.")
        self.assertEqual(self.section("m2"), "doing")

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

    def test_a_message_sent_with_stay_lets_it_go_too(self):
        # the person's press moves the card at once, so only the agent's move can be held
        self.held("m1")
        self.move("agent", "/park", "v=1", "m1")
        self.page("POST", "/send", "box=m1&stay=1", b"Thanks for all of it")
        self.assertNotIn("move_after", self.saved("m1"))
        self.agent("POST", "/reply", "box=m1", b"Done.")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("doing", []))

    def test_a_raised_flag_and_the_bin_let_it_go(self):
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


class Filed(Base):
    """A card the person put away after writing to it stays where it was put,
    green, while the agent answers; the agent decides whether its reply needs
    the person and brings the card back to Doing when it does."""

    def fresh(self):
        return self.agent("GET", "/fresh", "project=facilitator")

    def file_after_writing(self, bid, route, words=b"thanks, closing this"):
        self.page("POST", "/send", f"box={bid}", words)
        self.page("POST", f"/{route}", f"box={bid}&v=1")

    def test_the_claim_leaves_a_card_put_away_after_writing_where_it_is_and_green(self):
        for (route, flag, stamp, _move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.file_after_writing(bid, route)
                self.assertEqual(self.section(bid), flag)
                filed_at = self.saved(bid)[stamp]
                got = self.wait()
                self.assertEqual(got["box"], bid)
                # the agent is told which section the card stands in
                self.assertEqual(got["filed"], FILED[route])
                self.assertGreenIn(bid, flag)
                self.assertEqual(self.saved(bid)[stamp], filed_at)
                # the reply lands where the person put the card, and its answer says so
                said = self.answer(got, b"You're welcome.")
                self.assertEqual(said, {"ok": True, "filed": FILED[route]})
                self.assertEqual(self.section(bid), flag)
                self.assertEqual(self.saved(bid)[stamp], filed_at, "it keeps its place in the section's list")
                for read in (self.desk, self.phone):
                    self.assertTrue(read(bid)[flag], read.__name__)
                # no move was made: the press's own row is the card's only one
                self.assertEqual(self.rows(bid), [ROW[flag]])

    def test_the_agent_brings_the_card_back_with_doing_on_its_reply(self):
        for (route, flag, _stamp, move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.file_after_writing(bid, route, b"also fix the bubble")
                got = self.wait()
                self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
                said = self.agent("POST", "/reply", f"box={bid}&doing=1", b"Fixing the bubble now.")
                self.assertEqual(said, {"ok": True, "doing": True})
                self.assertEqual(self.section(bid), "doing")
                self.assertNotIn("move_after", self.saved(bid))
                self.assertEqual(self.rows(bid)[-1], move)
                self.assertEqual(self.desk(bid)["state"], "yours")

    def test_the_agent_brings_the_card_back_with_a_call_of_its_own(self):
        # under its claim: the one call, whichever section the card was put in
        for (route, flag, _stamp, move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.file_after_writing(bid, route, b"also fix the bubble")
                got = self.wait()
                self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
                said = self.agent("POST", "/doing", f"box={bid}")
                self.assertEqual((said["ok"], said["doing"], said["done"], said["parked"], said["docked"]),
                                 (True, True, False, False, False))
                self.assertEqual(self.agent("POST", "/reply", f"box={bid}", b"Fixing the bubble now."), {"ok": True})
                self.assertEqual(self.section(bid), "doing")
                self.assertEqual(self.rows(bid)[-1], move)
        # the move back to Doing from the section's own route does the same, as it always could
        self.file_after_writing("m4", "park", b"also fix the bubble")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.agent("POST", "/park", "box=m4&v=0")
        self.agent("POST", "/reply", "box=m4", b"Fixing the bubble now.")
        self.assertEqual(self.section("m4"), "doing")

    def test_the_agent_brings_the_card_back_to_doing_after_its_reply_too(self):
        for (route, flag, stamp, move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.file_after_writing(bid, route)
                self.assertEqual(self.answer(self.wait(), b"Here is the result."), {"ok": True, "filed": FILED[route]})
                self.assertEqual(self.section(bid), flag)
                said = self.agent("POST", "/doing", f"box={bid}")
                self.assertEqual((said["ok"], said["doing"]), (True, True))
                self.assertEqual((self.section(bid), self.rows(bid)[-1]), ("doing", move))
                self.assertNotIn(stamp, self.saved(bid))
                for read in (self.desk, self.phone):
                    self.assertEqual((read(bid)[flag], read(bid)["state"] == "done"), (False, False), read.__name__)

    def test_the_call_lets_go_of_a_move_the_agent_held_and_changes_nothing_on_a_card_in_doing(self):
        self.claimed("m1", b"Look at this")
        self.agent("POST", "/dock", "box=m1&v=1")
        self.assertEqual(self.saved("m1")["move_after"]["to"], "docked")
        self.agent("POST", "/doing", "box=m1")
        self.assertNotIn("move_after", self.saved("m1"))
        self.agent("POST", "/reply", "box=m1", b"Looked at it.")
        self.assertEqual(self.section("m1"), "doing")
        # a card that was never put away: nothing changes and nothing is written down
        before = json.loads(S.STATE_PATH.read_text())["boxes"]
        rows = self.rows("m2")
        said = self.agent("POST", "/doing", "box=m2")
        self.assertTrue(said["doing"])
        self.assertEqual(self.rows("m2"), rows)
        self.assertEqual(json.loads(S.STATE_PATH.read_text())["boxes"], before)

    def test_the_call_is_the_agents_and_names_a_card_on_the_board(self):
        status, said = asyncio.run(ask(self.app, "POST", "/doing", "box=m1", b"", PAGE_WRITE))
        self.assertEqual((status, said["error"]), (403, S.AGENT_ONLY), said)
        status, said = asyncio.run(ask(self.app, "POST", "/doing", "box=nowhere", b"", CURL))
        self.assertEqual((status, said["error"]), (400, "bad box"), said)
        self.assertIn("/doing", S.LANE_ROUTES)

    def test_a_reply_that_asks_for_something_else_than_doing_is_refused(self):
        self.file_after_writing("m1", "done")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        for value in ("0", "yes", "true", "11"):
            status, said = asyncio.run(ask(self.app, "POST", "/reply", f"box=m1&doing={value}", b"Fixing.", CURL))
            self.assertEqual(status, 400, said)
            self.assertIn("doing is 1", said["error"])
        self.assertEqual((S._box("m1")["replies"], S._state["busy"]["facilitator"]), (0, "m1"), "nothing stored")
        self.assertEqual(self.section("m1"), "done", "the card stands")

    def test_the_agent_is_told_when_the_person_files_the_card_during_the_claim(self):
        self.page("POST", "/send", "box=m1", b"Look at this")
        got = self.wait()
        self.assertNotIn("filed", got)
        self.assertNotIn("filed", self.fresh())
        self.page("POST", "/dock", "box=m1&v=1")
        self.assertGreenIn("m1", "docked")
        self.assertEqual(self.fresh()["filed"], "docked")
        # the reply lands in Docked and says so
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Here it is."), {"ok": True, "filed": "docked"})
        self.assertEqual(self.section("m1"), "docked")
        # the agent's own move is its own word: it is not told of it as a filing
        self.claimed("m2", b"Look at this too")
        self.agent("POST", "/park", "box=m2&v=1")
        self.assertNotIn("filed", self.fresh())
        self.assertEqual(self.agent("POST", "/reply", "box=m2", b"Here it is."), {"ok": True})
        self.assertEqual(self.section("m2"), "parked")
        # a close of the person's reads as Done
        self.claimed("m3", b"And this")
        self.page("POST", "/close", "box=m3")
        self.assertEqual(self.fresh()["filed"], "done")

    def test_the_answer_to_a_reply_with_an_operation_id_carries_filed_and_so_does_its_replay(self):
        self.file_after_writing("m1", "done")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        first = self.agent("POST", "/reply", "box=m1&op=op-reply-0001", b"Here is the result.")
        self.assertEqual((first["ok"], first["filed"]), (True, "done"))
        again = self.agent("POST", "/reply", "box=m1&op=op-reply-0001", b"Here is the result.")
        self.assertEqual((again["filed"], again["replayed"]), ("done", True))
        self.assertEqual(S._box("m1")["replies"], 1, "stored once")

    def test_a_reminder_brings_the_card_to_doing_for_good(self):
        self.agent("POST", "/schedule", "box=m1&agent=opus",
                   json.dumps({"text": "Come back to m1", "at": "2026-11-03T10:05"}).encode())
        self.page("POST", "/done", "box=m1&v=1")
        self.now += 5 * MINUTE
        self.assertEqual(S._schedule_tick(), 1)
        got = self.wait()
        self.assertNotIn("filed", got)
        self.assertEqual(self.section("m1"), "doing")
        self.answer(got)
        self.assertEqual((self.section("m1"), self.rows("m1")), ("doing", ["done", "undone"]))

    def test_a_reminder_comes_to_doing_even_when_the_card_is_green_in_a_section(self):
        self.agent("POST", "/schedule", "box=m1&agent=opus",
                   json.dumps({"text": "Come back to m1", "at": "2026-11-03T10:05"}).encode())
        # the person put the card away while a worker's flag kept it green
        self.agent("POST", "/working", "box=m1&v=1")
        self.page("POST", "/done", "box=m1&v=1")
        self.assertGreenIn("m1", "done")
        self.now += 5 * MINUTE
        self.assertEqual(S._schedule_tick(), 1)
        self.assertEqual(self.section("m1"), "done", "going off moves nothing")
        got = self.wait()
        self.assertEqual((got["box"], len(got["reminder_messages"])), ("m1", 1))
        self.assertNotIn("filed", got)
        self.assertEqual(self.section("m1"), "doing")
        self.assertEqual(self.rows("m1"), ["done", "undone"])

    def reminder_claimed_unconfirmed(self, route):
        """A reminder goes off on m1, put in the route's section, and the lane
        claims it without confirming the claim yet."""
        self.agent("POST", "/schedule", "box=m1&agent=opus",
                   json.dumps({"text": "Come back to m1", "at": "2026-11-03T10:05"}).encode())
        self.page("POST", f"/{route}", "box=m1&v=1")
        self.now += 5 * MINUTE
        self.assertEqual(S._schedule_tick(), 1)
        got = self.wait(ack=False)
        self.assertEqual((got["box"], len(got["reminder_messages"])), ("m1", 1))
        self.assertNotIn("filed", got)
        return got

    def test_a_press_before_the_ack_is_the_newer_move(self):
        got = self.reminder_claimed_unconfirmed("done")
        self.assertNotGreenIn("m1", "done")
        # the person files the card elsewhere between the claim and its ack: the
        # ack turns it green there and leaves their press standing
        self.page("POST", "/dock", "box=m1&v=1")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertGreenIn("m1", "docked")
        self.assertEqual(self.rows("m1"), ["done", "dock"])

    def test_a_claim_never_confirmed_moves_nothing_and_the_next_one_does(self):
        self.reminder_claimed_unconfirmed("park")
        with S._lock:
            S._state["ack"]["facilitator"]["ts"] -= S.ACK_GRACE + 1
            S._release_unacked()
            S._sweep()
        self.assertIsNone(S._state["busy"]["facilitator"])
        self.assertNotGreenIn("m1", "parked")
        self.assertIn("m1", S._state["inbox"], "the reminder waits for the next claim")
        got = self.wait()
        self.assertEqual((got["box"], len(got["reminder_messages"])), ("m1", 1))
        self.assertInDoingGreen("m1", "unpark")

    def test_a_message_written_after_the_card_was_put_away_brings_it_to_doing_for_good(self):
        self.page("POST", "/done", "box=m1&v=1")
        # the page reopens a done card once its message is in; if it never does, the card is still Done here
        self.page("POST", "/send", "box=m1", b"One more thing")
        got = self.wait()
        self.assertNotIn("filed", got)
        self.assertEqual(self.section("m1"), "doing")
        self.answer(got)
        self.assertEqual((self.section("m1"), self.rows("m1")), ("doing", ["done", "undone"]))

    def test_a_widget_message_counts_as_a_message_written_before_or_after_the_filing(self):
        def widget_message(bid, rev):
            self.page("POST", "/magic/send", f"box={bid}&rev={rev}",
                      json.dumps({"text": "Is t4 needed?", "about": "t4"}).encode())
        made = {bid: self.agent("POST", "/magic", f"box={bid}&kind=html&widget=tasks",
                                b"<!doctype html><p>a widget</p>") for bid in ("m1", "m2")}
        # typed in the widget of a card already put away: the card comes to Doing for good,
        # and the agent is not told the person put it away after writing to it
        self.page("POST", "/done", "box=m1&v=1")
        time.sleep(0.01)
        widget_message("m1", made["m1"]["rev"])
        got = self.wait()
        self.assertEqual((got["box"], [w["text"] for w in got["widget_messages"]]), ("m1", ["Is t4 needed?"]))
        self.assertNotIn("filed", got)
        self.assertEqual(self.section("m1"), "doing")
        self.answer(got)
        self.assertEqual(self.section("m1"), "doing")
        # typed before the card was put away: the filing stands
        widget_message("m2", made["m2"]["rev"])
        time.sleep(0.01)
        self.page("POST", "/done", "box=m2&v=1")
        got = self.wait()
        self.assertEqual((got["box"], got["filed"]), ("m2", "done"))
        self.answer(got)
        self.assertEqual(self.section("m2"), "done")

    def test_a_held_send_that_lands_after_the_filing_was_written_before_it(self):
        for (route, flag, _stamp, _move), bid in zip(SECTIONS, ("m1", "m2", "m3")):
            with self.subTest(section=flag):
                self.page("POST", f"/{route}", f"box={bid}&v=1")
                time.sleep(0.01)
                self.page("POST", "/send", f"box={bid}&stay=1", b"Thanks for all of it")
                self.assertEqual(self.section(bid), flag)
                got = self.wait()
                self.assertEqual(got["filed"], FILED[route])
                self.answer(got)
                self.assertEqual(self.section(bid), flag)

    def test_a_raised_working_flag_leaves_a_card_the_claim_left_in_its_section(self):
        self.file_after_writing("m1", "park")
        got = self.wait()
        self.agent("POST", "/working", "box=m1&v=1")
        self.assertGreenIn("m1", "parked")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.agent("POST", "/reply", "box=m1", b"Starting.")
        self.agent("POST", "/working", "box=m1&v=0")
        self.assertEqual(self.section("m1"), "parked")

    def test_another_message_after_the_filing_brings_the_card_to_doing(self):
        self.file_after_writing("m1", "done")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertEqual(self.section("m1"), "done")
        # the page reopens a done card with /done v=0 once its message is in
        self.page("POST", "/send", "box=m1", b"Actually, one more thing")
        self.page("POST", "/done", "box=m1&v=0")
        self.assertEqual(self.section("m1"), "doing")
        self.agent("POST", "/reply", "box=m1", b"Answered.")
        self.assertEqual(self.section("m1"), "doing")
        self.answer(self.wait())
        self.assertEqual(self.section("m1"), "doing")

    def test_filing_it_again_during_the_claim_is_the_newer_press(self):
        self.file_after_writing("m1", "done")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        status, said = asyncio.run(ask(self.app, "POST", "/dock", "box=m1&v=1", b"", PAGE_WRITE))
        self.assertEqual((status, said["ok"]), (200, True), said)
        self.assertNotIn("pending", said)
        self.assertGreenIn("m1", "docked")
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done."), {"ok": True, "filed": "docked"})
        self.assertEqual(self.section("m1"), "docked")

    def test_a_restart_leaves_the_card_where_it_was_put(self):
        self.file_after_writing("m1", "done")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        S._load()
        self.assertGreenIn("m1", "done")
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done."), {"ok": True, "filed": "done"})
        S._load()
        self.page("GET", "/state")
        self.assertEqual((self.section("m1"), self.rows("m1")), ("done", ["done"]))

    def test_a_hand_off_taken_back_leaves_the_card_where_it_was_put(self):
        self.file_after_writing("m1", "done")
        filed_at = self.saved("m1")["done_ts"]
        self.wait(ack=False)
        # the claim was never confirmed: after the grace the card goes back to the queue, in its section
        with S._lock:
            S._state["ack"]["facilitator"]["ts"] -= S.ACK_GRACE + 1
            S._release_unacked()
            S._sweep()
        self.assertEqual((self.section("m1"), self.saved("m1")["done_ts"]), ("done", filed_at))
        self.assertIn("m1", S._state["inbox"])
        got = self.wait()
        self.assertEqual((got["box"], got["filed"]), ("m1", "done"))
        self.answer(got)
        self.assertEqual((self.section("m1"), self.saved("m1")["done_ts"]), ("done", filed_at))

    def test_a_board_from_before_reads_a_move_with_no_mark_as_the_agents(self):
        self.page("POST", "/send", "box=m1", b"Put this away")
        got = self.wait()
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        with S._lock:
            S._box("m1")["move_after"] = {"to": "docked", "ts": time.time()}
            S._save()
        S._load()
        self.assertNotIn("filed", self.fresh())
        self.agent("POST", "/reply", "box=m1", b"Docked it.")
        self.assertEqual(self.section("m1"), "docked")


class Restart(Base):
    def test_a_move_saved_by_v0_4_126_for_the_person_is_made_once_at_start(self):
        self.agent("POST", "/reply", "box=m3", b"Here is what I found.")
        now = time.time()
        with S._lock:
            # m1 put in Done after writing to it, m2 pressed under a claim, m3 closed under a claim,
            # m4 an agent's own move, which waits for the first sweep
            S._box("m1")["move_after"] = {"to": "done", "ts": now, "by": "filed", "at": now - 100}
            S._box("m2")["move_after"] = {"to": "docked", "ts": now, "by": "person", "at": now - 50}
            S._box("m3")["move_after"] = {"to": "close", "ts": now, "by": "person", "at": now - 20}
            S._box("m4")["move_after"] = {"to": "deferred", "ts": now}
            S._save()
        S._load()
        self.assertEqual([self.section(bid) for bid in ("m1", "m2", "m3", "m4")], ["done", "docked", "done", "doing"])
        self.assertEqual([S._box(bid).get(stamp) for bid, stamp in
                          (("m1", "done_ts"), ("m2", "docked_ts"), ("m3", "done_ts"))], [now - 100, now - 50, now - 20])
        self.assertEqual([self.rows(bid) for bid in ("m1", "m2", "m3")], [["done"], ["dock"], ["done"]])
        self.assertEqual([("move_after" in S._box(bid)) for bid in ("m1", "m2", "m3", "m4")],
                         [False, False, False, True])
        self.page("GET", "/state")
        self.assertEqual((self.section("m4"), self.rows("m4")), ("parked", ["park"]))
        # a second start finds nothing left to make
        S._load()
        self.page("GET", "/state")
        self.assertEqual([self.rows(bid) for bid in ("m1", "m2", "m3", "m4")],
                         [["done"], ["dock"], ["done"], ["park"]])

    def test_a_saved_green_card_in_a_section_starts_still_there(self):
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
        for bid in ("m1", "m2", "m3", "m4"):
            flag, stamp = shelve[bid]
            was = next(b for b in before["boxes"] if b["id"] == bid)
            now_card = next(b for b in after["boxes"] if b["id"] == bid)
            self.assertEqual(self.rows(bid), [], bid)
            self.assertEqual((now_card[flag], now_card[stamp]), (True, now - 100), bid)
            # nothing on the card changes but its last changed time and its green stretch, closed at
            # the start and opened again
            for card in (was, now_card):
                for key in ("changed", "green_ts", "green_sum"):
                    card.pop(key, None)
            self.assertEqual(now_card, was, bid)
        self.assertEqual(S._state["busy"]["facilitator"], "m2", "the claim itself is kept")
        self.assertEqual(after["bin"], before["bin"], "the Bin is left alone")
        self.assertEqual((self.desk("m1")["state"], self.desk("m1")["bg"]), ("parked", True))
        self.assertTrue(self.phone("m2")["docked"])
        self.assertTrue(self.phone("m2")["writing"])
        # a second start finds the same
        S._load()
        self.assertEqual([self.section(bid) for bid in ("m1", "m2", "m3", "m4")], ["parked", "docked", "done", "parked"])


if __name__ == "__main__":
    unittest.main()
