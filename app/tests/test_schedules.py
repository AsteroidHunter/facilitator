"""Scheduled messages (server.py: POST /schedule, GET /schedules,
POST /schedule/cancel, and the board's clock that posts what is due), driven
through the board's own application with the schedules' clock in the test's
hands and the Mac's time zone fixed.

  set       a schedule for one time or a repeat is kept on its card and
            answered {ok, id, next}; asking the same again is the one already
            kept; the card's list carries it
  rules     each kind of repeat, its first time and the ones after it,
            weekends skipped, clock times held through the clock change, and
            the board's own words for a rule read back as the same rule
  refused   a body that is not JSON, an unknown field, no text, no time, a
            time past or far off, a rule it does not know, a repeat under five
            minutes, and a card that is not there each answer 400 in words
  cancel    a schedule taken away is gone; one not there is a 404; one named
            under another card is refused
  fires     a schedule posts when its time comes, not before, as the agent
            "reminder", and reaches the lane's listener through /wait; a once
            schedule is let go, a repeat moves on
  gap       a time that went by with the board down posts once, never a burst,
            and the miss is written on the schedule
  restart   the schedules and their next times are read back from the file
  save      a save that fails posts nothing and leaves the schedule due
  bin       a card in the Bin keeps its schedules and posts nothing; a restore
            has them due again; a card deleted for good takes them along
  lanes     a page is refused; through the agent door a key works only its own
            lane's cards
  damaged   a schedule record that is not well formed is left alone and does
            not stop the others
  clock     the board's thread looks as it starts and posts what is due
  pile-up   a repeat whose last post still waits unanswered (handed to an
            agent or not) skips its time, counted, and its next post says so
  empty     a turn that ends with no reply lets the card go (POST /release):
            the reminder's post leaves the card's queue and the repeat's
            next time goes off as set, never skipped; only a post that
            still waits (a claim that bounced or was taken back, or one
            still held) holds the next time back
  ends      a repeat until a day or for a number of times ends there, an end
            written into a calendar rule is kept the same way, and an end that
            cannot be kept is refused
  upcoming  a set answers the next few times; a listing takes a number, a
            window and pages, up to 1000 years ahead and as quickly far ahead
            as near, a window past that refused; the lane's listing has every
            card
  rules     calendar rules (RFC 5545 RRULE), the last Friday of each month
            among them, read, put in words, posted and refused with a reason,
            one that can never come due refused within a second, all worked
            out with the board's lock free; a board without the library
            refuses them and runs the rest
  details   a reminder that went off reaches the agent in reminder_messages, in
            /wait and never /fresh, with its words, a line on it and its
            details; /fresh with held=1 gives again the ones the claim handed
            over, and nothing new; other answers keep their shape
  pause     pause, resume and edit, on the reminder's own card only
  done      a reminder going off leaves its card in its section, in Done too;
            the claim that carries one turns the card green and so brings it
            from Done, Docked or Deferred to Doing (test_green_to_doing.py),
            the agent's reply to that claim brings it back if it was moved
            out meanwhile, and a reply to the person's own words alone leaves
            it where it is
  nobubble  nothing of it reaches the card's thread or the readings, and the
            transcript keeps it as a row of its own; with no listener it
            waits; a claim nobody confirms, or a widget answer, leaves it
            held; a dismissal drops it; a post an older board kept among the
            card's messages moves to the reminder queue
  zones     the Mac's page and the phone report their zone, the latest wins,
            reminders are worked out in it through clock changes, and move
            with it keeping their local time, but for steps of minutes and
            hours and a once time given with its own offset
  before    a reminder saved before zones and rules keeps working
  snooze    a reminder's latest unanswered post put off: it counts as handled,
            posts again at the snooze's time saying what it was snoozed from,
            a repeat keeps its times, a once reminder is kept again for it,
            it keeps the board up, and each snooze that cannot be kept is
            refused with the reason, on the reminder's own card only

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_schedules.py
"""

import asyncio
import datetime
import importlib.util
import json
import os
import shutil
import tempfile
import threading
import time
import unittest
import zoneinfo
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="schedules-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_schedules", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
operator_link = S.operator_link
MINUTE, HOUR, DAY = 60.0, 3600.0, 86400.0

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}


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


def body(text: str) -> str:
    """A reminder's post past its opening line: the words it was set with."""
    head, gap, rest = text.partition("\n\n")
    return rest if gap and head.startswith("Reminder r") else text


def local(year, month, day, hour=0, minute=0) -> float:
    """A time on the Mac's clock, as seconds since 1970."""
    return datetime.datetime(year, month, day, hour, minute).timestamp()


class Base(unittest.TestCase):
    ZONE = "America/Phoenix"   # no clock changes; the clock-change case sets its own

    def setUp(self):
        self.zone = os.environ.get("TZ")
        os.environ["TZ"] = self.ZONE
        time.tzset()
        self.dir = Path(tempfile.mkdtemp(prefix="schedules-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "schedules", "items": [
            {"id": "m1", "bucket": "meta", "title": "First card", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Second card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Demo card", "project": "demo"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        # a Tuesday, ten in the morning on the Mac's clock
        self.now = local(2026, 11, 3, 10, 0)
        self.clock = mock.patch.object(S, "_sched_now", lambda: self.now)
        self.clock.start()
        self.hold = mock.patch.object(S, "TYPING_HOLD", 0.0)
        self.hold.start()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.hold.stop()
        self.clock.stop()
        self.paths.stop()
        if S._remote is not None:
            S._remote.stop()
            S._remote = None
        shutil.rmtree(self.dir, ignore_errors=True)
        if self.zone is None:
            os.environ.pop("TZ", None)
        else:
            os.environ["TZ"] = self.zone
        time.tzset()

    # -- helpers
    def agent(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, CURL))

    def wait(self, query):
        """What a listener's /wait is handed, the connection held open until
        the board has answered."""
        async def listen():
            done = asyncio.Event()
            task = asyncio.ensure_future(ask(self.app, "GET", "/wait", query, b"", CURL, until=done))
            try:
                return await asyncio.wait_for(asyncio.shield(task), 5)
            finally:
                done.set()
        return asyncio.run(listen())

    def page(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def schedule(self, body, box="m1", who="opus"):
        raw = body if isinstance(body, (bytes, str)) else json.dumps(body)
        raw = raw.encode() if isinstance(raw, str) else raw
        return self.agent("POST", "/schedule", f"box={box}&agent={who}", raw)

    def listed(self, box="m1"):
        status, said = self.agent("GET", "/schedules", f"box={box}")
        self.assertEqual(status, 200, said)
        return said["schedules"]

    def later(self, seconds):
        self.now += seconds

    def tick(self):
        return S._schedule_tick()

    def saved_card(self, bid="m1"):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == bid)

    def iso(self, ts):
        return S._sched_iso(ts)

    def posted(self, bid="m1"):
        """The words of each reminder that went off on the card and waits for
        its agent, in the order they went off."""
        return [m["text"] for m in S._box(bid).get("reminder_pending") or []]

    def said(self, bid="m1"):
        """Each of those as the agent reads it: the board's line, then the words."""
        return [m["line"] + "\n\n" + m["text"] for m in S._box(bid).get("reminder_pending") or []]

    def answer(self, bid="m1", project="facilitator"):
        """The lane's agent takes the card and replies, which is what takes a
        reminder's post out of the card's reminder queue."""
        status, got = self.wait(f"project={project}&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, bid), got)
        self.assertEqual(self.agent("POST", "/ack", f"project={project}&token={got['ack']}")[0], 200)
        status, said = self.agent("POST", "/reply", f"box={bid}", b"Done.")
        self.assertEqual(status, 200, said)
        self.assertEqual((S._box(bid)["pending"], S._box(bid).get("reminder_pending")), ([], None))


class Set(Base):
    def test_a_once_schedule_is_kept_and_answered(self):
        at = self.now + 2 * HOUR
        status, said = self.schedule({"text": "Check the logs", "at": "2026-11-03T12:00"})
        self.assertEqual(status, 200, said)
        self.assertEqual(said["ok"], True)
        self.assertEqual(said["next"], "2026-11-03T12:00:00-07:00")
        sid = said["id"]
        kept = self.saved_card()["schedules"]
        self.assertEqual(len(kept), 1)
        self.assertEqual((kept[0]["id"], kept[0]["kind"], kept[0]["text"], kept[0]["by"], kept[0]["next"]),
                         (sid, "once", "Check the logs", "opus", at))
        row = self.listed()[0]
        self.assertEqual((row["id"], row["text"], row["by"], row["once"], row["next"]),
                         (sid, "Check the logs", "opus", True, "2026-11-03T12:00:00-07:00"))
        self.assertNotIn("every", row)

    def test_a_time_with_its_own_offset_is_that_moment(self):
        # noon in Phoenix is 19:00 at +00:00
        status, said = self.schedule({"text": "x", "at": "2026-11-03T19:00:00+00:00"})
        self.assertEqual((status, said["next"]), (200, "2026-11-03T12:00:00-07:00"))
        status, said = self.schedule({"text": "y", "at": "2026-11-03T19:30:00Z"})
        self.assertEqual((status, said["next"]), (200, "2026-11-03T12:30:00-07:00"))

    def test_the_same_request_again_is_the_schedule_already_kept(self):
        body = {"text": "Look at the logs", "every": "3 days"}
        first = self.schedule(body)[1]
        again = self.schedule(body)[1]
        self.assertEqual((first["added"], again["added"], again["id"]), (True, False, first["id"]))
        self.assertEqual(len(self.listed()), 1)
        # other words, another rule or another card are other schedules
        self.schedule({"text": "Look at the logs", "every": "4 days"})
        self.schedule({"text": "Look at the logs, please", "every": "3 days"})
        self.schedule(body, box="m2")
        self.assertEqual(len(self.listed()), 3)
        self.assertEqual(len(self.listed("m2")), 1)

    def test_ids_are_not_reused(self):
        a = self.schedule({"text": "a", "every": "1 hour"})[1]["id"]
        self.agent("POST", "/schedule/cancel", f"id={a}&box=m1")
        b = self.schedule({"text": "a", "every": "1 hour"})[1]["id"]
        self.assertNotEqual(a, b)

    def test_who_set_it_is_the_name_given_or_the_lanes_agent(self):
        self.schedule({"text": "a", "every": "1 hour"}, who="opus-5.5")
        self.assertEqual(self.listed()[0]["by"], "opus-5.5")
        self.schedule({"text": "b", "every": "1 hour"}, who="x" * 230)
        self.assertEqual(self.listed()[1]["by"], "x" * 200)
        S._agent_names["facilitator"] = "claude-opus-5.5"
        status, said = self.agent("POST", "/schedule", "box=m2", json.dumps({"text": "c", "every": "1 hour"}).encode())
        self.assertEqual(status, 200)
        self.assertEqual(self.listed("m2")[0]["by"], "claude-opus-5.5")

    def test_the_readings_carry_nothing_of_the_schedules(self):
        self.schedule({"text": "Secret words for the agent", "every": "3 days at 9:00 AM"}, who="opus")
        for status, board in (self.page("GET", "/state"),
                              asyncio.run(ask(self.app, "GET", "/m/state", "", b"", PAGE_READ,
                                              server=("127.0.0.1", S.BRIDGE_PORT)))):
            self.assertEqual(status, 200)
            card = next(b for b in board["boxes"] if b["id"] == "m1")
            self.assertNotIn("schedules", card)
            self.assertNotIn("Secret words", json.dumps(card))


class Rules(Base):
    def first(self, every, **more):
        status, said = self.schedule({"text": "x", "every": every, **more})
        self.assertEqual(status, 200, said)
        return said["next"]

    def test_the_first_time_of_each_kind_of_repeat(self):
        for every, expected in (
            ("15 minutes", "2026-11-03T10:15:00-07:00"),
            ("every 2 hours", "2026-11-03T12:00:00-07:00"),
            ("3 days", "2026-11-06T10:00:00-07:00"),
            ("daily", "2026-11-04T10:00:00-07:00"),
            ("day at 9:00 AM", "2026-11-04T09:00:00-07:00"),
            ("day at 11:30 AM", "2026-11-03T11:30:00-07:00"),
            ("3 days at 9am", "2026-11-04T09:00:00-07:00"),
            ("weekdays at 9:00 AM", "2026-11-04T09:00:00-07:00"),
            ("weekdays at 5:00 PM", "2026-11-03T17:00:00-07:00"),
            ("weekends at noon", "2026-11-07T12:00:00-07:00"),
            ("monday, thursday at 2:30 PM", "2026-11-05T14:30:00-07:00"),
            ("Tuesdays at 10:00", "2026-11-10T10:00:00-07:00"),
            ("Tuesday at 11:00", "2026-11-03T11:00:00-07:00"),
        ):
            with self.subTest(every=every):
                S._state["boxes"][0].pop("schedules", None)
                self.assertEqual(self.first(every), expected)

    def test_a_first_time_named_is_where_a_repeat_starts(self):
        self.assertEqual(self.first("2 hours", at="2026-11-03T16:30"), "2026-11-03T16:30:00-07:00")
        self.assertEqual(self.first("day at 9:00 AM", at="2026-11-10T00:00"), "2026-11-10T09:00:00-07:00")
        self.assertEqual(self.first("3 days", at="2026-11-12T08:15"), "2026-11-12T08:15:00-07:00")
        self.assertEqual(self.first("weekdays at 9:00 AM", at="2026-11-07T00:00"), "2026-11-09T09:00:00-07:00")
        row = next(r for r in self.listed() if r["every"].startswith("3 days"))
        self.assertEqual(row["every"], "3 days at 8:15 AM")

    def test_a_repeat_keeps_step_with_its_first_time(self):
        rule = S._sched_rule("3 days at 9:00 AM")
        first = local(2026, 11, 4, 9, 0)
        got = []
        t = first
        for _ in range(4):
            t = S._sched_after(rule, first, t)
            got.append(S.datetime.datetime.fromtimestamp(t).strftime("%m-%d %H:%M"))
        self.assertEqual(got, ["11-07 09:00", "11-10 09:00", "11-13 09:00", "11-16 09:00"])
        # asked from anywhere in a step, the next time is the one that follows
        self.assertEqual(S._sched_after(rule, first, local(2026, 11, 8, 23, 59)), local(2026, 11, 10, 9, 0))
        self.assertEqual(S._sched_after(rule, first, local(2026, 11, 7, 9, 0)), local(2026, 11, 10, 9, 0))

    def test_weekdays_skip_the_weekend(self):
        rule = S._sched_rule("weekdays at 9:00 AM")
        friday = local(2026, 11, 6, 9, 0)
        self.assertEqual(S._sched_after(rule, friday, friday), local(2026, 11, 9, 9, 0))
        self.assertEqual(S._sched_after(rule, friday, local(2026, 11, 7, 12, 0)), local(2026, 11, 9, 9, 0))
        self.assertEqual(S._sched_after(rule, friday, local(2026, 11, 9, 8, 59)), local(2026, 11, 9, 9, 0))

    def test_minutes_and_hours_run_in_steps_from_the_first_time(self):
        rule = S._sched_rule("90 minutes")
        first = local(2026, 11, 3, 10, 0)
        self.assertEqual(S._sched_after(rule, first, first), first + 90 * MINUTE)
        self.assertEqual(S._sched_after(rule, first, first + 90 * MINUTE), first + 180 * MINUTE)
        self.assertEqual(S._sched_after(rule, first, first - HOUR), first)

    def test_a_clock_time_holds_through_the_clock_change(self):
        os.environ["TZ"] = "America/New_York"
        time.tzset()
        rule = S._sched_rule("day at 9:00 AM")
        saturday = local(2026, 3, 7, 9, 0)
        sunday = S._sched_after(rule, saturday, saturday)   # the clocks went forward in the night
        monday = S._sched_after(rule, saturday, sunday)
        for ts in (sunday, monday):
            self.assertEqual(S.datetime.datetime.fromtimestamp(ts).strftime("%H:%M"), "09:00")
        self.assertEqual((sunday - saturday) / HOUR, 23)
        self.assertEqual((monday - sunday) / HOUR, 24)
        autumn = local(2026, 10, 31, 9, 0)
        sunday = S._sched_after(rule, autumn, autumn)       # the clocks went back
        self.assertEqual((sunday - autumn) / HOUR, 25)
        self.assertEqual(S.datetime.datetime.fromtimestamp(sunday).strftime("%H:%M"), "09:00")

    def test_the_boards_words_for_a_rule_read_back_as_the_same_rule(self):
        for said in ("15 minutes", "1 hour", "2 hours", "3 days", "daily", "day at 9am", "3 days at 9:00 AM",
                     "weekdays at 9:00 AM", "weekends at 12:00 PM", "monday, thursday at 2:30 PM",
                     "Mon and Wed at 21:15", "every friday at midnight"):
            with self.subTest(said=said):
                rule = S._sched_rule(said)
                if rule.get("time", 1) is None:
                    rule = {**rule, "time": [9, 0]}
                self.assertEqual(S._sched_rule(S._sched_words(rule)), rule)

    def test_the_words_a_schedule_is_listed_by(self):
        self.schedule({"text": "x", "every": "weekdays at 9am"})
        self.schedule({"text": "y", "every": "daily at 6:30 pm"})
        self.assertEqual(sorted(r["every"] for r in self.listed()), ["1 day at 6:30 PM", "weekdays at 9:00 AM"])


class Refused(Base):
    def refused(self, body, word, box="m1"):
        status, said = self.schedule(body, box=box)
        self.assertEqual(status, 400, (body, said))
        self.assertIn(word, said["error"], body)
        self.assertEqual(self.listed("m1"), [], "a refused schedule was kept")

    def test_a_body_that_is_not_the_two_shapes(self):
        self.refused(b"not json", "the body is JSON")
        self.refused(b"[1]", "the body is JSON")
        self.refused(b"", "the body is JSON")
        self.refused({"text": "x", "when": "tomorrow"}, "unknown field when")
        self.refused({"text": "x"}, 'say when')
        self.refused({"at": "2026-11-04T09:00"}, "text is the message")
        self.refused({"text": "   \n", "at": "2026-11-04T09:00"}, "text is the message")
        self.refused({"text": 5, "at": "2026-11-04T09:00"}, "text is the message")
        self.refused({"text": "x" * (S.SCHEDULE_TEXT_MAX + 1), "at": "2026-11-04T09:00"}, "at most")

    def test_a_time_that_cannot_be_kept(self):
        for at, word in (("tomorrow", "at is a date and time"), ("2026-11-04", "at is a date and time"),
                         ("2026-13-04T09:00", "at is a date and time"), (20261104, "at is a date and time"),
                         ("2026-11-03T09:59", "already past"), ("2026-11-03T10:00", "already past"),
                         ("2026-11-03T10:00:00-07:00", "already past"),
                         ("2028-11-04T09:00", "more than a year away")):
            with self.subTest(at=at):
                self.refused({"text": "x", "at": at}, word)

    def test_a_rule_it_does_not_know(self):
        for every, word in (("", "every is a step"), ("fortnightly", "every is a step"), (5, "every is a step"),
                            ("1 minute", "at least 5 minutes"), ("4 minutes", "at least 5 minutes"),
                            ("0 days", "at least 1"), ("400 days", "at most a year"),
                            ("weekdays", "needs a time of day"), ("monday", "needs a time of day"),
                            ("friday at 3", "not a time of day"), ("3 days at 25:00", "not a time of day"),
                            ("2 hours at 9:00 AM", "goes with days and weekdays"),
                            ("someday at 9:00 AM", "every is a step")):
            with self.subTest(every=every):
                self.refused({"text": "x", "every": every}, word)

    def test_a_card_that_is_not_there(self):
        status, said = self.agent("POST", "/schedule", "box=nope", json.dumps({"text": "x", "every": "1 hour"}).encode())
        self.assertEqual((status, said["error"]), (400, "no card nope on the board"))
        status, said = self.agent("POST", "/schedule", "", json.dumps({"text": "x", "every": "1 hour"}).encode())
        self.assertEqual((status, said["error"]), (400, "name the card: box=ID"))
        self.assertEqual(self.agent("GET", "/schedules", "box=nope")[0], 400)
        self.assertEqual(self.agent("GET", "/schedules", "")[0], 400)

    def test_how_many_a_card_and_the_board_hold(self):
        for i in range(S.SCHEDULE_PER_CARD):
            self.assertEqual(self.schedule({"text": f"n{i}", "every": "1 hour"})[0], 200)
        status, said = self.schedule({"text": "one more", "every": "1 hour"})
        self.assertEqual(status, 400)
        self.assertIn("at most 20", said["error"])
        with mock.patch.object(S, "SCHEDULE_PER_BOARD", S.SCHEDULE_PER_CARD):
            status, said = self.schedule({"text": "other card", "every": "1 hour"}, box="m2")
        self.assertEqual(status, 400)
        self.assertIn("the board holds", said["error"])

    def test_a_page_may_not_ask(self):
        body = json.dumps({"text": "x", "every": "1 hour"}).encode()
        self.assertEqual(self.page("POST", "/schedule", "box=m1", body)[0], 403)
        self.assertEqual(self.page("GET", "/schedules", "box=m1")[0], 403)
        self.assertEqual(self.page("POST", "/schedule/cancel", "id=r1")[0], 403)
        self.assertEqual(self.listed(), [])


class Cancel(Base):
    def test_a_schedule_taken_away_is_gone(self):
        sid = self.schedule({"text": "x", "every": "1 hour"})[1]["id"]
        other = self.schedule({"text": "y", "every": "2 hours"})[1]["id"]
        status, said = self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1")
        self.assertEqual((status, said), (200, {"ok": True, "id": sid, "cancelled": True}))
        self.assertEqual([r["id"] for r in self.listed()], [other])
        self.assertEqual([s["id"] for s in self.saved_card()["schedules"]], [other])
        self.agent("POST", "/schedule/cancel", f"id={other}&box=m1")
        self.assertEqual(self.listed(), [])
        self.assertNotIn("schedules", self.saved_card(), "an empty list was left on the card")

    def test_one_not_there_is_a_404_in_words(self):
        status, said = self.agent("POST", "/schedule/cancel", "id=r99&box=m1")
        self.assertEqual(status, 404)
        self.assertIn("no schedule r99", said["error"])
        self.assertEqual(self.agent("POST", "/schedule/cancel", "")[0], 400)
        sid = self.schedule({"text": "x", "every": "1 hour"})[1]["id"]
        self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1")
        self.assertEqual(self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1")[0], 404, "cancelled twice")

    def test_one_named_under_another_card_is_refused_and_kept(self):
        sid = self.schedule({"text": "x", "every": "1 hour"}, box="m1")[1]["id"]
        status, said = self.agent("POST", "/schedule/cancel", f"id={sid}&box=m2")
        self.assertEqual(status, 400)
        self.assertIn("is not on card m2", said["error"])
        self.assertEqual([r["id"] for r in self.listed("m1")], [sid])

    def test_a_cancel_must_name_the_card(self):
        sid = self.schedule({"text": "x", "every": "1 hour"}, box="m1")[1]["id"]
        status, said = self.agent("POST", "/schedule/cancel", f"id={sid}")
        self.assertEqual(status, 400)
        self.assertIn("box=ID", said["error"])
        self.assertEqual([r["id"] for r in self.listed("m1")], [sid])

    def test_a_cancelled_one_does_not_post(self):
        sid = self.schedule({"text": "x", "at": "2026-11-03T11:00"})[1]["id"]
        self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1")
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), [])


class Fires(Base):
    def test_it_posts_when_its_time_comes_and_not_before(self):
        self.schedule({"text": "Check the logs", "at": "2026-11-03T10:01"})
        self.assertEqual(self.tick(), 0)
        self.later(59)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), [])
        self.later(1)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Check the logs"])
        # nothing on the card: its messages, its turn and its colour are as they were
        card = S._box("m1")
        self.assertEqual((card["pending"], card["ball"], card["state"]), ([], "you", "new"))
        self.assertIn("m1", S._state["inbox"])
        saved = self.saved_card()
        self.assertEqual((saved["pending"], [m["text"] for m in saved["reminder_pending"]]), ([], ["Check the logs"]))

    def test_the_log_line_keeps_its_kind_and_carries_no_words(self):
        self.schedule({"text": "Words that must stay out of the log", "at": "2026-11-03T10:01"})
        self.later(MINUTE)
        self.tick()
        lines = [json.loads(line) for f in LOGS.glob("server-*.log") for line in f.read_text().splitlines()]
        ours = [l for l in lines if l.get("kind") == "schedule"]
        self.assertIn(("set", False), [(l["outcome"], l.get("repeat")) for l in ours])
        posted = [l for l in ours if l["outcome"] == "posted"]
        self.assertEqual([(l["box"], l["repeat"]) for l in posted][-1:], [("m1", False)])
        self.assertNotIn("Words that must stay out", "".join(f.read_text() for f in LOGS.glob("server-*.log")))

    def test_a_once_schedule_posts_once_and_is_let_go(self):
        self.schedule({"text": "Once", "at": "2026-11-03T10:30"})
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)
        for _ in range(3):
            self.later(HOUR)
            self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), ["Once"])
        self.assertEqual(self.listed(), [])
        self.assertNotIn("schedules", self.saved_card())

    def test_the_lanes_listener_is_handed_it_through_wait_as_the_reminder(self):
        self.schedule({"text": "Look at the logs from the last three days", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual(status, 200, got)
        self.assertEqual(got["box"], "m1")
        self.assertEqual((got["messages"], got["message_by"], got["message_agent"]), ([], [], []))
        self.assertEqual([(r["from"], r["text"]) for r in got["reminder_messages"]],
                         [("reminder", "Look at the logs from the last three days")])

    def test_each_card_posts_on_its_own_lane(self):
        self.schedule({"text": "for the demo lane", "at": "2026-11-03T10:05"}, box="m3")
        self.schedule({"text": "for the main lane", "at": "2026-11-03T10:05"}, box="m1")
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 2)
        self.assertEqual((self.posted("m1"), self.posted("m3"), self.posted("m2")),
                         (["for the main lane"], ["for the demo lane"], []))
        status, got = self.wait("project=demo&timeout=2&agent=claude")
        self.assertEqual((got["box"], [r["text"] for r in got["reminder_messages"]]), ("m3", ["for the demo lane"]))

    def test_a_repeat_posts_and_moves_on(self):
        sid = self.schedule({"text": "Every two hours", "every": "2 hours"})[1]["id"]
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 1)
        row = self.listed()[0]
        self.assertEqual((row["id"], row["next"]), (sid, self.iso(self.now + 2 * HOUR)))
        self.assertEqual((row["last"], row["lastDue"]), (self.iso(self.now), self.iso(self.now)))
        self.assertNotIn("missed", row)
        self.assertEqual(self.tick(), 0, "the same time posted twice")
        self.assertEqual(self.posted(), ["Every two hours"])
        self.answer()
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Every two hours"])

    def test_a_late_look_within_the_grace_is_not_a_miss(self):
        self.schedule({"text": "x", "every": "1 hour"})
        self.later(HOUR + 45)   # the board's look came 45 seconds after the time
        self.tick()
        row = self.listed()[0]
        self.assertNotIn("missed", row)
        self.assertEqual(row["next"], self.iso(local(2026, 11, 3, 12, 0)), "the repeat slipped off its step")

    def test_a_weekday_schedule_posts_on_weekdays_only(self):
        self.schedule({"text": "Standup", "every": "weekdays at 9:00 AM"})
        days = []
        for _ in range(8):
            self.now = S._sched_after(S._sched_rule("weekdays at 9:00 AM"), self.now, self.now)
            self.assertEqual(self.tick(), 1)
            days.append(datetime.datetime.fromtimestamp(self.now).strftime("%a"))
            self.assertEqual(self.posted(), ["Standup"])
            self.answer()
        self.assertEqual(days, ["Wed", "Thu", "Fri", "Mon", "Tue", "Wed", "Thu", "Fri"])

    def test_two_due_at_once_post_earliest_first(self):
        self.schedule({"text": "second", "at": "2026-11-03T10:20"})
        self.schedule({"text": "first", "at": "2026-11-03T10:10"})
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 2)
        self.assertEqual(self.posted(), ["first", "second"])


class Gap(Base):
    def test_a_repeat_that_slept_through_many_times_posts_once(self):
        self.schedule({"text": "Hourly", "every": "1 hour"})   # next 11:00
        self.later(5 * HOUR + 10 * MINUTE)                     # the board comes back at 15:10
        self.assertEqual(self.tick(), 1)
        self.assertEqual(len(self.posted()), 1, "a burst")
        row = self.listed()[0]
        self.assertEqual(row["next"], self.iso(local(2026, 11, 3, 16, 0)))
        self.assertEqual((row["lastDue"], row["last"]), (self.iso(local(2026, 11, 3, 11, 0)), self.iso(self.now)))
        # the one it posted late and the four it passed over
        self.assertEqual(row["missed"], 5)
        self.assertEqual(self.tick(), 0)
        self.answer()
        self.later(50 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.listed()[0]["missed"], 5, "an on-time post counted as a miss")

    def test_a_once_schedule_that_slept_through_its_time_posts_once_on_return(self):
        self.schedule({"text": "Missed", "at": "2026-11-03T12:00"})
        self.later(3 * DAY)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), ["Missed"])
        self.assertEqual(self.listed(), [])

    def test_a_daily_schedule_after_a_week_away_posts_once_and_lands_on_its_clock_time(self):
        self.schedule({"text": "Daily", "every": "day at 9:00 AM"})   # next Wed 9:00
        self.later(7 * DAY + 2 * HOUR)                               # Tue 11/10 12:00
        self.assertEqual(self.tick(), 1)
        row = self.listed()[0]
        self.assertEqual(row["next"], self.iso(local(2026, 11, 11, 9, 0)))
        self.assertEqual(row["missed"], 7)
        self.assertEqual(len(self.posted()), 1)

    def test_a_year_of_five_minute_steps_does_not_spin(self):
        self.schedule({"text": "Often", "every": "5 minutes"})
        self.later(360 * DAY)
        started = time.monotonic()
        self.assertEqual(self.tick(), 1)
        self.assertLess(time.monotonic() - started, 5)
        row = self.listed()[0]
        self.assertGreater(S._sched_at(row["next"][:19]), self.now)
        self.assertLessEqual(S._sched_at(row["next"][:19]) - self.now, 300)
        self.assertGreaterEqual(row["missed"], 10000)

    def test_the_boards_clock_thread_posts_what_went_by_as_it_starts(self):
        self.schedule({"text": "While it was down", "at": "2026-11-03T10:30"})
        self.later(DAY)
        with mock.patch.object(S, "SCHEDULE_CHECK_EVERY", 0.05):
            worker = threading.Thread(target=S._schedule_clock, daemon=True)
            worker.start()
            try:
                for _ in range(100):
                    if self.posted():
                        break
                    time.sleep(0.05)
            finally:
                S._STOPPING.set()
                worker.join(5)
                S._STOPPING.clear()
        self.assertFalse(worker.is_alive())
        self.assertEqual(self.posted(), ["While it was down"])


class Restart(Base):
    def test_the_schedules_are_read_back_and_still_due(self):
        a = self.schedule({"text": "Once", "at": "2026-11-03T12:00"})[1]
        b = self.schedule({"text": "Often", "every": "weekdays at 9:00 AM"})[1]
        before = self.listed()
        S._state = {}
        S._load()     # the board starts again from state.json
        self.assertEqual(self.listed(), before)
        self.assertEqual({r["id"] for r in self.listed()}, {a["id"], b["id"]})
        # a start never reuses an id
        c = self.schedule({"text": "New", "every": "1 hour"})[1]["id"]
        self.assertNotIn(c, (a["id"], b["id"]))
        self.later(3 * HOUR)
        self.assertEqual(self.tick(), 2)
        self.assertEqual(sorted(self.posted()), ["New", "Once"])

    def test_what_a_repeat_has_run_survives_too(self):
        self.schedule({"text": "Often", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        self.later(3 * HOUR)
        self.tick()
        before = self.listed()
        S._state = {}
        S._load()
        self.assertEqual(self.listed(), before)
        self.assertIn("missed", before[0])


class Save(Base):
    def test_a_save_that_fails_posts_nothing_and_leaves_it_due(self):
        self.schedule({"text": "Careful", "every": "1 hour"})
        self.later(HOUR)
        with mock.patch.object(S, "_durable_fsync", side_effect=OSError(5, "disk")):
            self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), [])
        row = self.listed()[0]
        self.assertNotIn("last", row)
        self.assertEqual(row["next"], self.iso(self.now), "the schedule moved on without posting")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Careful"])
        self.assertEqual(self.tick(), 0)

    def test_the_post_and_the_next_time_are_one_save(self):
        self.schedule({"text": "Together", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        saved = self.saved_card()
        self.assertEqual([m["text"] for m in saved["reminder_pending"]], ["Together"])
        self.assertEqual(saved["schedules"][0]["next"], self.now + HOUR)
        self.assertEqual(saved["schedules"][0]["last"], self.now)


class Bin(Base):
    def bin(self, bid):
        with S._lock:
            S._bin_box(S._box(bid))
            S._save()

    def restore(self, bid):
        with S._lock:
            S._restore_binned(S._binned(bid))
            S._save()

    def test_a_card_in_the_bin_keeps_its_schedules_and_posts_nothing(self):
        self.schedule({"text": "Paused", "every": "1 hour"})
        self.bin("m1")
        self.later(3 * HOUR)
        self.assertEqual(self.tick(), 0)
        entry = S._binned("m1")
        self.assertEqual(len(entry["card"]["schedules"]), 1)
        self.assertNotIn("reminder_pending", entry["card"])
        self.assertEqual(self.agent("GET", "/schedules", "box=m1")[0], 400, "a binned card answered")
        self.assertEqual(self.agent("POST", "/schedule", "box=m1", json.dumps({"text": "x", "every": "1 hour"}).encode())[0], 400)

    def test_a_restore_has_them_due_again_once(self):
        self.schedule({"text": "Paused", "every": "1 hour"})
        self.bin("m1")
        self.later(3 * HOUR + 10 * MINUTE)
        self.tick()
        self.restore("m1")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(len(self.posted()), 1)
        self.assertEqual(self.tick(), 0)
        self.assertGreater(self.listed()[0]["missed"], 0)

    def test_a_card_deleted_for_good_takes_them_along(self):
        self.schedule({"text": "Gone", "every": "1 hour"})
        self.bin("m1")
        self.later(S.BIN_KEEP + 60)
        with S._lock:
            self.assertEqual(S._bin_expire(self.now_real()), ["m1"])
            S._save()
        kept = json.loads(S.STATE_PATH.read_text())
        # the save's own rows ride in its file (ROWS_DUE): the reminder's ended event, which its history keeps
        self.assertEqual([r["event"] for r in kept.pop(S.ROWS_DUE)["history"]], ["ended"])
        self.assertNotIn("Gone", json.dumps(kept))
        self.later(DAY)
        self.assertEqual(self.tick(), 0)

    def now_real(self):
        return time.time() + S.BIN_KEEP + 60

    def test_an_empty_card_removed_takes_its_schedules(self):
        self.schedule({"text": "Gone with the card", "every": "1 hour"})
        status, said = self.page("POST", "/close", "box=m2")
        self.assertEqual(status, 200, said)
        self.agent("POST", "/schedule/cancel", f"id={self.listed()[0]['id']}&box=m1")
        self.assertEqual(self.page("POST", "/close", "box=m1")[1]["action"], "deleted")
        self.assertNotIn("Gone with the card", S.STATE_PATH.read_text())


class Lanes(Base):
    def setUp(self):
        super().setUp()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        server_key = operator_link.new_key()
        operator_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(server_key)}])
        S._remote = operator_link.Remote(remote_dir, ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def door(self, method, path, query="", body=b""):
        headers = {"host": "board", "authorization": "Bearer " + self.key, **CURL}
        return asyncio.run(ask(self.gate, method, path, query, body, headers, server=operator_link.SERVER_MARK))

    def test_a_servers_agent_works_its_own_lanes_cards_only(self):
        body = json.dumps({"text": "From the server", "every": "1 hour"}).encode()
        status, said = self.door("POST", "/schedule", "box=m3&agent=claude", body)
        self.assertEqual(status, 200, said)
        sid = said["id"]
        self.assertEqual([r["id"] for r in self.door("GET", "/schedules", "box=m3")[1]["schedules"]], [sid])
        for box in ("m1", "m2", "nope"):
            self.assertEqual(self.door("POST", "/schedule", f"box={box}", body)[0], 403, box)
            self.assertEqual(self.door("GET", "/schedules", f"box={box}")[0], 403, box)
        self.assertEqual(self.door("POST", "/schedule", "box=m3&box=m1", body)[0], 403)
        self.assertEqual(self.door("POST", "/schedule", "", body)[0], 403)
        self.assertEqual(self.listed("m1"), [])

    def test_cancelling_through_the_door_names_the_card_and_cannot_reach_another_lanes(self):
        mine = self.door("POST", "/schedule", "box=m3", json.dumps({"text": "mine", "every": "1 hour"}).encode())[1]["id"]
        theirs = self.schedule({"text": "theirs", "every": "1 hour"}, box="m1")[1]["id"]
        self.assertEqual(self.door("POST", "/schedule/cancel", f"id={mine}")[0], 403, "no card named")
        self.assertEqual(self.door("POST", "/schedule/cancel", f"id={theirs}&box=m1")[0], 403, "another lane's card")
        status, said = self.door("POST", "/schedule/cancel", f"id={theirs}&box=m3")
        self.assertEqual(status, 400, "another lane's schedule named under its own card")
        self.assertEqual([r["id"] for r in self.listed("m1")], [theirs])
        self.assertEqual(self.door("POST", "/schedule/cancel", f"id={mine}&box=m3")[0], 200)
        self.assertEqual(self.listed("m3"), [])

    def test_the_lane_is_heard_when_its_agent_sets_one(self):
        S._lane_heard.pop("demo", None)
        self.door("POST", "/schedule", "box=m3", json.dumps({"text": "x", "every": "1 hour"}).encode())
        self.assertIn("demo", S._lane_heard)
        self.assertIn("/schedule", S.LANE_ROUTES)
        self.assertIn(("POST", "/schedule"), operator_link.AGENT_ROUTES)


class Damaged(Base):
    def test_a_record_that_is_not_well_formed_is_left_alone_and_the_rest_post(self):
        self.schedule({"text": "Fine", "at": "2026-11-03T10:30"})
        with S._lock:
            S._box("m1")["schedules"] += [
                5, "x", {"id": 7}, {"id": "r500", "kind": "every", "text": "bad rule", "next": 1.0, "rule": {"unit": "weeks"},
                                    "anchor": 1.0},
                {"id": "r501", "kind": "once", "text": "", "next": 1.0}, {"id": "r502", "kind": "once", "text": "x", "next": "soon"}]
            S._save()
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Fine"])
        self.assertEqual(self.listed(), [])
        self.assertEqual(len(S._box("m1")["schedules"]), 6, "the board dropped records it could not read")
        self.assertEqual(self.page("GET", "/state")[0], 200)

    def test_a_damaged_list_reads_empty(self):
        for bad in ("soon", 5, {"a": 1}, None):
            S._box("m1")["schedules"] = bad
            self.assertEqual(S._card_schedules(S._box("m1")), [])
        self.assertEqual(self.tick(), 0)


def iso_in(zone, *when) -> str:
    """A wall clock time in an IANA zone, as the board writes it back."""
    return datetime.datetime(*when, tzinfo=zoneinfo.ZoneInfo(zone)).isoformat(timespec="seconds")


def in_zone(zone, *when) -> float:
    return datetime.datetime(*when, tzinfo=zoneinfo.ZoneInfo(zone)).timestamp()


class Zoned(Base):
    """A board whose person reported a zone: the profile holds it."""
    def report(self, zone, phone=False):
        raw = json.dumps({"timeZone": zone}).encode()
        if phone:
            return asyncio.run(ask(self.app, "POST", "/timezone", "", raw, PAGE_WRITE,
                                   server=("127.0.0.1", S.BRIDGE_PORT)))
        return self.page("POST", "/timezone", "", raw)

    def kept_zone(self):
        return json.loads(S.PROFILE_PATH.read_text())["time_zone"]


class PileUp(Base):
    def test_a_repeat_does_not_post_again_while_its_last_message_waits(self):
        sid = self.schedule({"text": "Check the logs", "every": "1 hour"})[1]["id"]   # 11:00
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.listed()[0]["waiting"])
        for _ in range(2):                                      # 12:00 and 13:00 come with it unanswered
            self.later(HOUR)
            self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), ["Check the logs"], "a second copy piled up")
        row = self.listed()[0]
        self.assertEqual((row["skipped"], row["next"]), (2, self.iso(local(2026, 11, 3, 14, 0))))
        self.assertNotIn("missed", row)
        self.answer()
        self.assertNotIn("waiting", self.listed()[0])
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        text = self.said()[0]
        self.assertTrue(text.startswith(f"Reminder {sid}, due Tue Nov 3, 2:00 PM MST, skipped twice while the last "
                                        "one waited for an answer."), text)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["reminder_messages"][0]["skipped"], got["reminder_messages"][0]["missed"]), (2, 0))
        # the count since the last post starts again; the whole count stays
        self.assertEqual(self.listed()[0]["skipped"], 2)

    def test_a_message_handed_to_an_agent_and_not_yet_answered_still_waits(self):
        self.schedule({"text": "Sweep", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")   # taken, not replied to
        self.assertEqual(got["box"], "m1")
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.listed()[0]["skipped"], 1)

    def test_each_reminder_waits_on_its_own_message(self):
        self.schedule({"text": "first", "every": "1 hour"})
        self.schedule({"text": "second", "every": "1 hour", "at": "2026-11-03T11:30"})
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)                     # first, 11:00
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)                     # second, 11:30, though first's still waits
        self.assertEqual(self.posted(), ["first", "second"])

    def test_a_person_message_after_it_does_not_answer_it(self):
        self.schedule({"text": "Ping", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"I saw it")[0], 200)
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)

    def test_a_skip_is_saved(self):
        self.schedule({"text": "Ping", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.saved_card()["schedules"][0]["skipped"], 1)


class EmptyTurn(Base):
    """What the operator does when an agent's turn on a reminder ends with no
    message: the lane's claim is confirmed (/wait, /ack) and then let go with
    POST /release. The reminder counts as handled, so a repeat's next time is
    not held back for a reply, which is the difference from a post that still
    waits (PileUp)."""

    def hand_over(self, text="Check the logs"):
        """A repeat goes off and the lane's agent takes and confirms it: the
        post and the claim's receipt."""
        sid = self.schedule({"text": text, "every": "1 hour"})[1]["id"]
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((status, got["box"], [r["text"] for r in got["reminder_messages"]]), (200, "m1", [text]))
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        self.assertEqual((self.posted(), S._state["busy"]["facilitator"]), ([text], "m1"))
        return sid, got["ack"]

    def empty_turn(self, with_receipt):
        sid, token = self.hand_over()
        self.assertTrue(self.listed()[0]["waiting"], "the post is not waiting while the claim holds it")
        query = f"box=m1&claim={token}" if with_receipt else "box=m1"
        status, said = self.agent("POST", "/release", query)
        self.assertEqual((status, said), (200, {"ok": True}))
        # the post left the card's queue with the claim, and the lane is free
        self.assertEqual((self.posted(), "reminder_held" in S._box("m1"), S._state["busy"]["facilitator"]),
                         ([], False, None))
        self.assertNotIn("waiting", self.listed()[0])
        # nothing was posted on the card for it
        self.assertEqual(self.page("GET", "/thread", "box=m1")[1]["messages"], [])
        # the next time goes off as set, and nothing was counted as skipped
        self.later(HOUR)
        self.assertEqual(self.tick(), 1, "the next time was skipped after an empty turn")
        row = self.listed()[0]
        self.assertEqual((row.get("skipped", 0), row["next"]), (0, self.iso(local(2026, 11, 3, 13, 0))))
        self.assertEqual(self.posted(), ["Check the logs"])
        self.assertTrue(self.said()[0].startswith(f"Reminder {sid}, due Tue Nov 3, 12:00 PM MST."), self.said()[0])
        # and the one after it, once that one is let go the same way
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/release", f"box=m1&claim={got['ack']}")[0], 200)
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.listed()[0].get("skipped", 0), 0)

    def test_an_empty_turn_lets_the_post_go_and_the_next_time_goes_off_as_set(self):
        self.empty_turn(with_receipt=True)

    def test_a_release_naming_no_claim_lets_the_post_go_the_same_way(self):
        self.empty_turn(with_receipt=False)

    def test_a_post_the_turn_still_holds_keeps_the_next_time_back(self):
        # the contrast: before the release (the turn is still open) or with a
        # claim that the board did not let go, the post waits and the time is skipped
        sid, token = self.hand_over()
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        row = self.listed()[0]
        self.assertEqual((row["waiting"], row["skipped"]), (True, 1))
        # a release naming another claim is refused and lets nothing go
        status, said = self.agent("POST", "/release", "box=m1&claim=not-this-claim")
        self.assertEqual(status, 409, said)
        self.assertEqual((self.posted(), S._state["busy"]["facilitator"]), (["Check the logs"], "m1"))
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.listed()[0]["skipped"], 2)

    def test_a_release_after_the_claim_ended_changes_nothing_and_a_waiting_post_stays(self):
        # the lane's claim was taken back (the 15 minute steal-back) before the
        # operator's release came: the release finds no claim (409), and the
        # post still waits on the card, so the next time is skipped
        sid, token = self.hand_over()
        with S._lock:
            S._state["busy_ts"]["facilitator"] -= 901
            with mock.patch.object(S, "_listener_in_touch", lambda lane: False):
                S._steal_back()
        self.assertEqual((S._state["busy"]["facilitator"], self.posted()), (None, ["Check the logs"]))
        status, said = self.agent("POST", "/release", f"box=m1&claim={token}")
        self.assertEqual((status, said["held"]), (409, False))
        self.assertTrue(self.listed()[0]["waiting"])
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.listed()[0]["skipped"], 1)

    def test_a_claim_that_bounced_leaves_the_post_waiting_and_the_next_time_is_skipped(self):
        self.schedule({"text": "Bounce", "every": "1 hour"})
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")   # never confirmed
        with S._lock:
            S._state["ack"]["facilitator"]["ts"] -= S.ACK_GRACE + 1
            S._release_unacked()
        self.assertEqual((self.posted(), S._state["busy"]["facilitator"]), (["Bounce"], None))
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.listed()[0]["skipped"], 1)


class Ends(Base):
    def test_a_repeat_until_a_day_ends_after_that_day(self):
        status, said = self.schedule({"text": "Daily", "every": "day at 9:00 AM", "until": "2026-11-05"})
        self.assertEqual(status, 200, said)
        self.assertEqual(said["upcoming"], [self.iso(local(2026, 11, 4, 9, 0)), self.iso(local(2026, 11, 5, 9, 0))])
        self.assertEqual((said["more"], said["until"]), (False, self.iso(local(2026, 11, 5, 23, 59) + 59)))
        self.now = local(2026, 11, 4, 9, 0)
        self.assertEqual(self.tick(), 1)
        self.assertIn("Repeats every day at 9:00 AM until Thu Nov 5, next Thu Nov 5, 9:00 AM MST.",
                      self.said()[0])
        self.answer()
        self.now = local(2026, 11, 5, 9, 0)
        self.assertEqual(self.tick(), 1)
        text = self.said()[0]
        self.assertIn("Repeats every day at 9:00 AM; that was the last time.", text)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        meta = got["reminder_messages"][0]
        self.assertEqual((meta["next"], meta["last"]), (None, True))
        self.assertEqual(self.listed(), [], "an ended repeat was kept")
        self.later(DAY)
        self.assertEqual(self.tick(), 0)

    def test_a_repeat_for_a_number_of_times(self):
        sid = self.schedule({"text": "Three", "every": "2 hours", "count": 3})[1]["id"]
        row = self.listed()[0]
        self.assertEqual((row["count"], row["left"], len(row["upcoming"]), row["more"]), (3, 3, 3, False))
        posts = []
        for _ in range(4):
            self.later(2 * HOUR)
            posts.append(self.tick())
            if self.posted():
                self.answer()
        self.assertEqual(posts, [1, 1, 1, 0])
        self.assertNotIn(sid, [r["id"] for r in self.listed()])

    def test_skipped_and_passed_over_times_count_toward_the_number(self):
        self.schedule({"text": "Three", "every": "1 hour", "count": 3})
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)          # the first
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)          # the second, skipped: the first still waits
        self.assertEqual(self.listed()[0]["left"], 1)
        self.answer()
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)          # the third and last
        self.assertEqual(self.listed(), [])

    def test_the_end_written_into_a_calendar_rule_is_kept_as_until_or_count(self):
        status, said = self.schedule({"text": "x", "every": "FREQ=DAILY;COUNT=2;BYHOUR=9;BYMINUTE=0"})
        self.assertEqual((status, said["every"], said["count"], len(said["upcoming"])),
                         (200, "FREQ=DAILY;BYHOUR=9;BYMINUTE=0", 2, 2))
        status, said = self.schedule({"text": "y", "every": "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20261105"})
        self.assertEqual((status, said["until"], len(said["upcoming"])),
                         (200, self.iso(local(2026, 11, 5, 23, 59) + 59), 2))
        status, said = self.schedule({"text": "z", "every": "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20261105T160000Z"})
        self.assertEqual(said["upcoming"], [self.iso(local(2026, 11, 4, 9, 0)), self.iso(local(2026, 11, 5, 9, 0))])

    def test_ends_that_cannot_be_kept_are_refused(self):
        for body, word in (({"text": "x", "every": "1 hour", "until": "2026-11-05", "count": 2}, "not both"),
                           ({"text": "x", "at": "2026-11-04T09:00", "count": 2}, "go with \"every\""),
                           ({"text": "x", "every": "1 hour", "count": 0}, "count is how many"),
                           ({"text": "x", "every": "1 hour", "count": "3"}, "count is how many"),
                           ({"text": "x", "every": "1 hour", "count": True}, "count is how many"),
                           ({"text": "x", "every": "1 hour", "until": "soon"}, "until is a date"),
                           ({"text": "x", "every": "day at 9:00 AM", "until": "2026-11-03"}, "before the first time"),
                           ({"text": "x", "every": "FREQ=DAILY;COUNT=2", "count": 3}, "give the end once"),
                           ({"text": "x", "every": "FREQ=DAILY;COUNT=2;UNTIL=20261201"}, "COUNT or UNTIL"),
                           ({"text": "x", "every": "FREQ=DAILY;UNTIL=2026"}, "UNTIL is a date"),
                           ({"text": "x", "every": "FREQ=DAILY;UNTIL=20261302"}, "not a real date"),
                           ({"text": "x", "every": "1 hour", "until": "3100-01-01"}, "until is more than 1000 years"),
                           ({"text": "x", "every": "FREQ=DAILY;UNTIL=99991231"}, "until is more than 1000 years")):
            with self.subTest(body=body):
                status, said = self.schedule(body)
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])
        self.assertEqual(self.listed(), [])


class Upcoming(Base):
    def test_a_set_answers_the_next_few_times(self):
        status, said = self.schedule({"text": "Standup", "every": "weekdays at 9:00 AM"})
        self.assertEqual(said["upcoming"], [self.iso(local(2026, 11, d, 9, 0)) for d in (4, 5, 6, 9, 10)])
        self.assertEqual((said["more"], said["words"], said["every"], said["zone"]),
                         (True, "on weekdays at 9:00 AM", "weekdays at 9:00 AM", "America/Phoenix"))
        status, said = self.schedule({"text": "Once", "at": "2026-11-04T09:00"})
        self.assertEqual((said["upcoming"], said["more"], said["once"]), ([self.iso(local(2026, 11, 4, 9, 0))], False, True))

    def test_a_listing_takes_a_count_and_a_window_and_pages(self):
        self.schedule({"text": "Daily", "every": "day at 9:00 AM"})
        status, said = self.agent("GET", "/schedules", "box=m1&upcoming=3")
        row = said["schedules"][0]
        self.assertEqual((row["upcoming"], row["more"]),
                         ([self.iso(local(2026, 11, d, 9, 0)) for d in (4, 5, 6)], True))
        # the next page asks from just past the last time it has
        status, said = self.agent("GET", "/schedules", "box=m1&upcoming=3&from=2026-11-06T09:01")
        self.assertEqual(said["schedules"][0]["upcoming"], [self.iso(local(2026, 11, d, 9, 0)) for d in (7, 8, 9)])
        status, said = self.agent("GET", "/schedules", "box=m1&upcoming=50&from=2026-12-30&to=2027-01-02")
        self.assertEqual((said["schedules"][0]["upcoming"], said["schedules"][0]["more"]),
                         ([self.iso(local(2026, 12, 30, 9, 0)), self.iso(local(2026, 12, 31, 9, 0)),
                           self.iso(local(2027, 1, 1, 9, 0)), self.iso(local(2027, 1, 2, 9, 0))], False))

    def test_far_ahead_is_as_quick_as_near(self):
        self.schedule({"text": "Often", "every": "FREQ=MINUTELY;INTERVAL=5"})
        self.schedule({"text": "Fortnight", "every": "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;BYHOUR=9;BYMINUTE=0"}, box="m2")
        for box, start, expected in (
                ("m1", "2046-11-03T10:02", [self.iso(local(2046, 11, 3, 10, 5)), self.iso(local(2046, 11, 3, 10, 10))]),
                ("m1", "2926-01-01", [self.iso(local(2926, 1, 1, 0, 0)), self.iso(local(2926, 1, 1, 0, 5))]),
                ("m2", "2900-03-01", None)):
            with self.subTest(start=start):
                started = time.monotonic()
                status, said = self.agent("GET", "/schedules", f"box={box}&upcoming=2&from={start}")
                self.assertLess(time.monotonic() - started, 1)
                self.assertEqual(status, 200, said)
                if expected:
                    self.assertEqual(said["schedules"][0]["upcoming"], expected)
        # the fortnightly rule keeps its weeks: the time far on is the one a walk from its first finds
        first = datetime.datetime.fromisoformat(self.listed("m2")[0]["next"]).replace(tzinfo=None)
        walked = S._rrule_lib.rrulestr("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;BYHOUR=9;BYMINUTE=0",
                                       dtstart=first).after(datetime.datetime(2900, 3, 1), inc=True)
        far = self.agent("GET", "/schedules", "box=m2&upcoming=1&from=2900-03-01")[1]["schedules"][0]["upcoming"][0]
        self.assertEqual(far, self.iso(walked.timestamp()))
        status, said = self.agent("GET", "/schedules", "box=m1&upcoming=500&from=2500-01-01")
        self.assertEqual((status, len(said["schedules"][0]["upcoming"])), (200, 500))

    def test_no_cap_on_how_far_ahead(self):
        self.schedule({"text": "Often", "every": "5 minutes"})
        self.schedule({"text": "Monthly", "every": "FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0"}, box="m2")
        status, said = self.agent("GET", "/schedules", "box=m1&upcoming=2&from=2040-01-01")
        self.assertEqual(said["schedules"][0]["upcoming"],
                         [self.iso(local(2040, 1, 1, 0, 0)), self.iso(local(2040, 1, 1, 0, 5))])
        status, said = self.agent("GET", "/schedules", "box=m2&upcoming=1&from=2061-01-01")
        self.assertEqual(said["schedules"][0]["upcoming"], [self.iso(local(2061, 1, 28, 9, 0))])

    def test_a_listing_refuses_a_window_it_cannot_read(self):
        self.schedule({"text": "x", "every": "1 hour"})
        for query, word in (("upcoming=x", "upcoming is how many"), ("upcoming=501", "upcoming is how many"),
                            ("from=soon", "from is a date"), ("to=later", "to is a date"),
                            ("from=9999-01-01", "from is more than 1000 years away"),
                            ("from=1969-06-01", "from is before 1970"),
                            ("to=9999-12-31", "to is more than 1000 years away")):
            with self.subTest(query=query):
                status, said = self.agent("GET", "/schedules", "box=m1&" + query)
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])

    def test_the_lane_listing_has_every_card_soonest_first(self):
        self.schedule({"text": "later", "at": "2026-11-05T09:00"}, box="m1")
        self.schedule({"text": "sooner", "at": "2026-11-04T09:00"}, box="m2")
        self.schedule({"text": "other lane", "at": "2026-11-04T08:00"}, box="m3")
        status, said = self.agent("GET", "/schedules/all", "project=facilitator")
        self.assertEqual(status, 200, said)
        self.assertEqual([(r["box"], r["title"], r["text"]) for r in said["schedules"]],
                         [("m2", "Second card", "sooner"), ("m1", "First card", "later")])
        self.assertEqual([r["text"] for r in self.agent("GET", "/schedules/all", "project=demo")[1]["schedules"]],
                         ["other lane"])
        self.assertEqual(self.agent("GET", "/schedules/all", "project=nobody")[0], 400)
        self.assertEqual(self.page("GET", "/schedules/all", "project=facilitator")[0], 403)


class CalendarRules(Base):
    def test_the_last_friday_of_each_month(self):
        status, said = self.schedule({"text": "Month end", "every": "FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0"})
        self.assertEqual(status, 200, said)
        self.assertEqual(said["upcoming"], [self.iso(local(*day, 9, 0)) for day in
                                            ((2026, 11, 27), (2026, 12, 25), (2027, 1, 29), (2027, 2, 26), (2027, 3, 26))])
        self.assertEqual((said["every"], said["words"]),
                         ("FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0", "every month on the last Friday at 9:00 AM"))
        self.now = local(2026, 11, 27, 9, 0)
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.said()[0].startswith(
            "Reminder r1, due Fri Nov 27, 9:00 AM MST. Repeats every month on the last Friday at 9:00 AM, "
            "next Fri Dec 25, 9:00 AM MST.\n\nMonth end"))
        kept = S._box("m1")["schedules"][0]
        self.assertEqual((kept["next"], kept["rule"]["from"]), (local(2026, 12, 25, 9, 0), "2026-12-25T09:00:00"))

    def test_rules_are_read_as_calendars_write_them(self):
        for every, first, words in (
                ("RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;BYHOUR=8;BYMINUTE=30", (2026, 11, 4, 8, 30),
                 "every 2 weeks on Monday and Wednesday at 8:30 AM"),
                ("freq=daily;byhour=18;byminute=0", (2026, 11, 3, 18, 0), "every day at 6:00 PM"),
                ("FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=25;BYHOUR=7;BYMINUTE=0", (2026, 12, 25, 7, 0),
                 "every year in December on the 25th at 7:00 AM"),
                ("FREQ=MONTHLY;BYMONTHDAY=-1;BYHOUR=17;BYMINUTE=0", (2026, 11, 30, 17, 0),
                 "every month on the last day at 5:00 PM"),
                ("FREQ=HOURLY;INTERVAL=2", (2026, 11, 3, 12, 0), "every 2 hours"),
                ("FREQ=MINUTELY;INTERVAL=15", (2026, 11, 3, 10, 15), "every 15 minutes"),
                ("FREQ=WEEKLY", (2026, 11, 10, 10, 0), "every week on Tuesday at 10:00 AM"),
                ("FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;BYHOUR=9;BYMINUTE=0", (2026, 12, 7, 9, 0),
                 "by the calendar rule FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1;BYHOUR=9;BYMINUTE=0")):
            with self.subTest(every=every):
                S._state["boxes"][0].pop("schedules", None)
                status, said = self.schedule({"text": "x", "every": every})
                self.assertEqual(status, 200, said)
                self.assertEqual((said["next"], said["words"]), (self.iso(local(*first)), words))

    def test_a_first_time_named_is_where_a_rule_starts(self):
        status, said = self.schedule({"text": "x", "every": "FREQ=WEEKLY;BYDAY=FR;BYHOUR=9;BYMINUTE=0",
                                      "at": "2026-11-20T00:00"})
        self.assertEqual(said["upcoming"][:2], [self.iso(local(2026, 11, 20, 9, 0)), self.iso(local(2026, 11, 27, 9, 0))])

    def test_rules_that_cannot_be_kept_are_refused_with_the_reason(self):
        for every, word in (("FREQ=FORTNIGHTLY", "FREQ is one of"),
                            ("BYDAY=MO", "needs FREQ"),
                            ("FREQ=DAILY;FOO=1", "FOO is not a part"),
                            ("FREQ=DAILY;FREQ=WEEKLY", "given twice"),
                            ("FREQ=DAILY;BYHOUR", "is not NAME=VALUE"),
                            ("FREQ=DAILY;BYHOUR=25", "BYHOUR takes whole numbers from 0 to 23"),
                            ("FREQ=DAILY;BYHOUR=-1", "BYHOUR takes whole numbers"),
                            ("FREQ=DAILY;INTERVAL=0", "INTERVAL is a whole number"),
                            ("FREQ=WEEKLY;BYDAY=XX", "BYDAY takes days"),
                            ("FREQ=MONTHLY;BYDAY=60FR", "BYDAY takes days"),
                            ("FREQ=MONTHLY;BYMONTHDAY=0", "BYMONTHDAY takes whole numbers from 1 to 31"),
                            ("FREQ=WEEKLY;WKST=MO,TU", "WKST is one day"),
                            ("FREQ=SECONDLY", "at least 5 minutes"),
                            ("FREQ=MINUTELY", "at least 5 minutes"),
                            ("FREQ=MINUTELY;INTERVAL=4", "at least 5 minutes"),
                            ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0,1", "at least 5 minutes"),
                            ("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30", "does not come due"),
                            ("FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30", "can all be true on one day"),
                            ("FREQ=HOURLY;BYMONTH=2;BYMONTHDAY=30", "does not come due"),
                            ("FREQ=MINUTELY;INTERVAL=5;BYMONTH=2;BYMONTHDAY=30", "does not come due"),
                            ("FREQ=WEEKLY;BYMONTH=4;BYMONTHDAY=31", "does not come due"),
                            ("FREQ=DAILY;BYYEARDAY=366;BYMONTH=1", "does not come due"),
                            ("FREQ=YEARLY;INTERVAL=150;BYMONTH=12;BYMONTHDAY=1",
                             "comes due on 2026-12-01 and then not again within 100 years"),
                            ("FREQ=MONTHLY;BYDAY=6FR", "does not come due")):
            with self.subTest(every=every):
                started = time.monotonic()
                status, said = self.schedule({"text": "x", "every": every})
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])
                self.assertLess(time.monotonic() - started, 1)
        self.assertEqual(self.listed(), [])
        sid = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]["id"]
        started = time.monotonic()
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1",
                                  b'{"every": "FREQ=MINUTELY;INTERVAL=5;BYMONTH=2;BYMONTHDAY=30"}')
        self.assertLess(time.monotonic() - started, 1)
        self.assertEqual(status, 400, said)
        self.assertIn("does not come due", said["error"])

    def test_a_rule_is_checked_with_the_board_unlocked(self):
        sid = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]["id"]
        real = S._rrule_first
        for path, query, body in (("/schedule", "box=m1&agent=opus", {"text": "y", "every": "FREQ=DAILY;BYHOUR=7"}),
                                  ("/schedule/edit", f"id={sid}&box=m1", {"every": "FREQ=DAILY;BYHOUR=8"})):
            with self.subTest(path=path):
                inside, go_on, done = threading.Event(), threading.Event(), []

                def held_up(*args):
                    inside.set()
                    go_on.wait(5)
                    return real(*args)

                with mock.patch.object(S, "_rrule_first", held_up):
                    worker = threading.Thread(target=lambda: done.append(
                        self.agent("POST", path, query, json.dumps(body).encode())))
                    worker.start()
                    self.assertTrue(inside.wait(5))
                    free = S._lock.acquire(timeout=1)
                    if free:
                        S._lock.release()
                    go_on.set()
                    worker.join(5)
                self.assertTrue(free, "the board's lock was held while the rule was checked")
                self.assertEqual(done[0][0], 200, done)

    def test_an_edit_that_lost_a_race_is_worked_out_again(self):
        sid = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]["id"]
        real, raced = S._schedule_change, []

        def meanwhile(*args):
            if not raced:
                raced.append(1)
                with S._lock:
                    S._box("m1")["schedules"][0]["text"] = "changed meanwhile"
            return real(*args)

        with mock.patch.object(S, "_schedule_change", meanwhile):
            status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", b'{"every": "day at 10:00 AM"}')
        self.assertEqual((status, said["next"]), (200, self.iso(local(2026, 11, 4, 10, 0))))
        self.assertEqual(self.listed()[0]["text"], "changed meanwhile")

    def test_a_board_without_the_library_refuses_rules_in_words_and_keeps_the_rest(self):
        self.schedule({"text": "rule", "every": "FREQ=DAILY;BYHOUR=9;BYMINUTE=0"})
        self.schedule({"text": "words", "every": "day at 9:00 AM"})
        with mock.patch.object(S, "_rrule_lib", None):
            status, said = self.schedule({"text": "x", "every": "FREQ=WEEKLY"})
            self.assertEqual(status, 400)
            self.assertIn("facilitator update", said["error"])
            self.assertEqual([r["text"] for r in self.listed()], ["words"])
            self.now = local(2026, 11, 4, 9, 0)
            self.assertEqual(self.tick(), 1)
        self.assertEqual(len(S._box("m1")["schedules"]), 2, "the rule's record was dropped")


class Details(Base):
    def test_the_post_carries_its_details_in_wait_and_in_its_first_line(self):
        sid = self.schedule({"text": "Look at the logs", "every": "weekdays at 9:00 AM"}, who="opus")[1]["id"]
        self.now = local(2026, 11, 6, 15, 0)       # Wed, Thu and Fri at 9:00 went by with the board off
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["messages"], got["message_agent"]), ([], []))
        entry = dict(got["reminder_messages"][0])
        self.assertIsInstance(entry.pop("ts"), float)
        self.assertEqual(entry, {
            "from": "reminder", "id": sid, "due": self.iso(local(2026, 11, 4, 9, 0)), "late": int(2 * DAY + 6 * HOUR),
            "skipped": 0, "missed": 2, "every": "weekdays at 9:00 AM", "words": "on weekdays at 9:00 AM",
            "next": self.iso(local(2026, 11, 9, 9, 0)), "last": False, "zone": "America/Phoenix",
            "by": "opus", "made": self.iso(local(2026, 11, 3, 10, 0)), "snoozed": None,
            "text": "Look at the logs",
            "line": f"Reminder {sid}, due Wed Nov 4, 9:00 AM MST, went off 2 days late, missed twice while the board "
                    "was off. Repeats on weekdays at 9:00 AM, next Mon Nov 9, 9:00 AM MST."})

    def test_a_once_post_says_it_does_not_repeat(self):
        sid = self.schedule({"text": "Once", "at": "2026-11-03T10:30"})[1]["id"]
        self.later(30 * MINUTE)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        meta = got["reminder_messages"][0]
        self.assertEqual((meta["once"], meta["next"], meta["last"], meta["late"]), (True, None, True, 0))
        self.assertEqual((meta["line"], meta["text"]), (f"Reminder {sid}, due Tue Nov 3, 10:30 AM MST. It does not repeat.", "Once"))

    def test_fresh_never_hands_one_over_and_the_next_wait_does(self):
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Start on this")[0], 200)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertNotIn("reminder_messages", got, "a claim with no reminder in it changed shape")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.schedule({"text": "Mid-work", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, fresh = self.agent("GET", "/fresh", "project=facilitator")
        self.assertEqual(fresh, {"box": "m1", "messages": [], "message_via": [], "message_by": [], "message_agent": []})
        self.assertEqual(self.agent("GET", "/unread", "project=facilitator")[1], {"queued": 1, "claimed": 1})
        # the reply answers the person's words alone; the reminder waits for the next claim
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Started.")[0], 200)
        self.assertEqual(self.posted(), ["Mid-work"])
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["box"], got["messages"], [r["text"] for r in got["reminder_messages"]]),
                         ("m1", [], ["Mid-work"]))
        self.assertEqual(self.agent("GET", "/unread", "project=facilitator")[1], {"queued": 0, "claimed": 1})

    def test_fresh_with_held_gives_again_what_the_claim_handed_over_and_nothing_new(self):
        self.schedule({"text": "Handed", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.schedule({"text": "After the claim", "at": "2026-11-03T10:10"})
        self.later(5 * MINUTE)
        self.tick()
        plain = {"box": "m1", "messages": [], "message_via": [], "message_by": [], "message_agent": []}
        self.assertEqual(self.agent("GET", "/fresh", "project=facilitator")[1], plain)
        status, again = self.agent("GET", "/fresh", "project=facilitator&held=1")
        # with the claim's receipt, which the operator names on its listen calls once it hands the card over again
        self.assertEqual((status, again), (200, {**plain, "reminder_messages": got["reminder_messages"],
                                                 "ack": got["ack"]}))
        # asking again hands nothing over: the reply answers the one handed over, and the other waits
        self.assertEqual(self.agent("GET", "/fresh", "project=facilitator&held=1")[1], again)
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Handled.")[0], 200)
        self.assertEqual(self.posted(), ["After the claim"])
        self.assertEqual(self.agent("GET", "/fresh", "project=facilitator&held=1")[1],
                         {"messages": [], "message_via": [], "message_by": [], "message_agent": []})

    def test_a_reminder_beside_a_person_message_comes_in_its_own_list(self):
        # a first answer, so the card's answered batches are its own from here
        self.page("POST", "/send", "box=m1", b"hello")
        self.answer()
        self.schedule({"text": "Due", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"and mine")[0], 200)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["messages"], [r["text"] for r in got["reminder_messages"]]), (["and mine"], ["Due"]))
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Both done.")[0], 200)
        card = S._box("m1")
        self.assertEqual((card["pending"], "reminder_pending" in card, "reminder_held" in card), ([], False, False))
        # what the reply answered is the person's message alone, as the pages draw it
        self.assertEqual([m["text"] for m in card["answered"]], ["and mine"])

    def test_the_readings_carry_nothing_of_the_details(self):
        self.schedule({"text": "Due", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, board = self.page("GET", "/state")
        self.assertNotIn('"reminder"', json.dumps(next(b for b in board["boxes"] if b["id"] == "m1")))


class PauseEdit(Base):
    def test_a_paused_reminder_posts_nothing_and_resumes_after_now(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour", "count": 10})[1]["id"]
        status, said = self.agent("POST", "/schedule/pause", f"id={sid}&box=m1")
        self.assertEqual((status, said["paused"]), (200, True))
        self.assertTrue(self.listed()[0]["paused"])
        self.assertTrue(self.saved_card()["schedules"][0]["paused"])
        self.later(3 * HOUR + 30 * MINUTE)
        self.assertEqual(self.tick(), 0)
        status, said = self.agent("POST", "/schedule/resume", f"id={sid}&box=m1")
        self.assertEqual((status, said["paused"], said["next"]), (200, False, self.iso(local(2026, 11, 3, 14, 0))))
        self.assertEqual(self.tick(), 0, "a time from while it was paused posted")
        self.assertEqual(self.listed()[0]["left"], 7)
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)

    def test_a_paused_once_reminder_whose_time_went_by_posts_on_resume(self):
        sid = self.schedule({"text": "Once", "at": "2026-11-03T11:00"})[1]["id"]
        self.agent("POST", "/schedule/pause", f"id={sid}&box=m1")
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 0)
        self.agent("POST", "/schedule/resume", f"id={sid}&box=m1")
        self.assertEqual(self.tick(), 1)
        self.assertIn("went off 60 minutes late", self.said()[0])

    def test_pause_and_resume_twice_change_nothing_more(self):
        sid = self.schedule({"text": "x", "every": "1 hour"})[1]["id"]
        for path, paused in (("pause", True), ("pause", True), ("resume", False), ("resume", False)):
            status, said = self.agent("POST", f"/schedule/{path}", f"id={sid}&box=m1")
            self.assertEqual((status, said["paused"]), (200, paused))

    def test_an_edit_of_the_text_keeps_its_times(self):
        sid = self.schedule({"text": "Old words", "every": "weekdays at 9:00 AM"})[1]["id"]
        before = self.listed()[0]
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", json.dumps({"text": "New words"}).encode())
        self.assertEqual((status, said["edited"], said["id"]), (200, True, sid))
        after = self.listed()[0]
        self.assertEqual((after["text"], after["next"], after["upcoming"]), ("New words", before["next"], before["upcoming"]))

    def test_an_edit_of_the_repeat_or_the_time_works_it_out_again(self):
        sid = self.schedule({"text": "x", "every": "weekdays at 9:00 AM", "count": 5})[1]["id"]
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1",
                                  json.dumps({"every": "FREQ=WEEKLY;BYDAY=MO;BYHOUR=8;BYMINUTE=0"}).encode())
        self.assertEqual(status, 200, said)
        self.assertEqual((said["next"], said["count"], said["left"]), (self.iso(local(2026, 11, 9, 8, 0)), 5, 5))
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1",
                                  json.dumps({"at": "2026-11-23T00:00", "count": None, "until": "2026-12-01"}).encode())
        self.assertEqual(status, 200, said)
        self.assertEqual((said["upcoming"], said["more"]),
                         ([self.iso(local(2026, 11, 23, 8, 0)), self.iso(local(2026, 11, 30, 8, 0))], False))
        self.assertNotIn("count", said)
        # a repeat made a once reminder
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1",
                                  json.dumps({"every": None, "until": None, "at": "2026-11-04T12:00"}).encode())
        self.assertEqual((status, said.get("once"), said["next"]), (200, True, self.iso(local(2026, 11, 4, 12, 0))))
        self.assertEqual([r["id"] for r in self.listed()], [sid], "an edit made a second schedule")

    def test_an_edit_of_the_end_alone_keeps_its_times(self):
        sid = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]["id"]
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", json.dumps({"count": 2}).encode())
        self.assertEqual((status, said["upcoming"]), (200, [self.iso(local(2026, 11, 4, 9, 0)), self.iso(local(2026, 11, 5, 9, 0))]))
        for body, word in (({"until": "2026-11-03", "count": None}, "before its next time"),
                           ({"until": "2026-11-20"}, "not both"),
                           ({"every": "fortnightly"}, "every is a step"), ({"text": ""}, "text is the message"),
                           ({"colour": "red"}, "unknown field"), ({}, "say what to change"),
                           ({"at": "2026-11-01T09:00"}, "already past")):
            with self.subTest(body=body):
                status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", json.dumps(body).encode())
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])
        self.assertEqual(self.listed()[0]["count"], 2)

    def test_pause_resume_and_edit_name_the_card_as_cancel_does(self):
        sid = self.schedule({"text": "x", "every": "1 hour"}, box="m1")[1]["id"]
        for path, body in (("pause", b""), ("resume", b""), ("edit", b'{"text": "y"}')):
            with self.subTest(path=path):
                self.assertEqual(self.agent("POST", f"/schedule/{path}", f"id={sid}&box=m2", body)[0], 400)
                self.assertEqual(self.agent("POST", f"/schedule/{path}", f"id={sid}", body)[0], 400)
                self.assertEqual(self.agent("POST", f"/schedule/{path}", "id=r99&box=m1", body)[0], 404)
                self.assertEqual(self.page("POST", f"/schedule/{path}", f"id={sid}&box=m1", body)[0], 403)
        self.assertEqual(self.listed()[0]["text"], "x")


class DoneCards(Base):
    FIELDS = ("done", "docked", "parked", "state", "ball", "pending", "testing")

    def test_a_reminder_going_off_leaves_the_card_where_it_is(self):
        for bid, route in (("m1", "done"), ("m2", "dock")):
            self.schedule({"text": f"Come back to {bid}", "at": "2026-11-03T10:05"}, box=bid)
            self.assertEqual(self.page("POST", f"/{route}", f"box={bid}&v=1")[0], 200)
        self.schedule({"text": "Come back to m3", "at": "2026-11-03T10:05"}, box="m3")
        self.assertEqual(self.page("POST", "/park", "box=m3&v=1")[0], 200)
        before = {bid: [S._box(bid).get(f) for f in self.FIELDS] for bid in ("m1", "m2", "m3")}
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 3)
        self.assertEqual({bid: [S._box(bid).get(f) for f in self.FIELDS] for bid in ("m1", "m2", "m3")}, before)
        self.assertTrue(self.saved_card()["done"])
        status, board = self.page("GET", "/state")
        self.assertTrue(next(b for b in board["boxes"] if b["id"] == "m1")["done"])
        # and the agent is handed it all the same
        self.assertIn("m1", S._state["inbox"])
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual([r["text"] for r in got["reminder_messages"]], [f"Come back to {got['box']}"])

    def section(self, bid):
        card = S._box(bid)
        return ("done" if card["done"] else "parked" if card.get("parked") else "docked" if card.get("docked")
                else "doing")

    def moves(self, bid):
        rows = [json.loads(line) for line in S.TRANSCRIPT_PATH.read_text().splitlines()]
        return [r["kind"] for r in rows if r.get("box") == bid and r["kind"] in ("undone", "undock", "unpark")]

    def reply(self, bid, project="facilitator"):
        status, got = self.wait(f"project={project}&timeout=2&agent=claude")
        self.assertEqual(got["box"], bid)
        self.agent("POST", "/ack", f"project={project}&token={got['ack']}")
        self.assertEqual(self.agent("POST", "/reply", f"box={bid}", b"Handled it.")[0], 200)
        return got

    def test_the_reply_to_a_reminder_brings_a_deferred_card_to_doing(self):
        self.schedule({"text": "Come back to this", "at": "2026-11-03T10:05"})
        self.assertEqual(self.page("POST", "/park", "box=m1&v=1")[0], 200)
        self.later(5 * MINUTE)
        self.tick()
        self.assertEqual(self.section("m1"), "parked", "the card moved as the reminder went off")
        self.reply("m1")
        self.assertEqual((self.section("m1"), self.moves("m1")), ("doing", ["unpark"]))
        self.assertNotIn("parked_ts", self.saved_card())
        status, board = self.page("GET", "/state")
        self.assertFalse(next(b for b in board["boxes"] if b["id"] == "m1")["parked"])

    def test_done_and_docked_cards_come_back_the_same_way(self):
        for bid, route, flag, move in (("m1", "done", "done", "undone"), ("m2", "dock", "docked", "undock")):
            with self.subTest(route=route):
                self.schedule({"text": "x", "at": "2026-11-03T10:05"}, box=bid)
                self.assertEqual(self.page("POST", f"/{route}", f"box={bid}&v=1")[0], 200)
        self.later(5 * MINUTE)
        self.tick()
        for bid, move in (("m1", "undone"), ("m2", "undock")):
            self.reply(bid)
            self.assertEqual((self.section(bid), self.moves(bid)), ("doing", [move]))

    def test_a_claim_with_a_reminder_and_the_persons_words_counts_as_a_reminders(self):
        self.schedule({"text": "Due", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"and mine")[0], 200)
        self.assertEqual(self.page("POST", "/dock", "box=m1&v=1")[0], 200)
        got = self.reply("m1")
        self.assertEqual((got["messages"], len(got["reminder_messages"])), (["and mine"], 1))
        self.assertEqual(self.section("m1"), "doing")

    def test_a_reply_to_the_persons_words_alone_leaves_a_deferred_card_where_it_is(self):
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Look into this later")[0], 200)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        # the claim keeps the card green, and the person's defer is made at once, green
        # as it is; the agent's own move is held and made once its reply is posted
        status, said = self.page("POST", "/park", "box=m1&v=1")
        self.assertEqual((status, said["ok"], "pending" in said, self.section("m1")), (200, True, False, "parked"))
        self.assertEqual(self.agent("POST", "/park", "box=m1&v=1")[0], 200)
        # a reminder going off meanwhile is not in this claim
        self.schedule({"text": "Due meanwhile", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Looked.")[0], 200)
        self.assertEqual((self.section("m1"), self.moves("m1")), ("parked", []))
        self.assertEqual(self.posted(), ["Due meanwhile"], "the reminder the claim never carried was answered")

    def test_a_card_in_doing_is_left_as_it_is(self):
        self.schedule({"text": "Due", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        before = S._box("m1").get("done_ts"), S._box("m1").get("docked_ts"), S._box("m1").get("parked_ts")
        self.reply("m1")
        self.assertEqual((self.section("m1"), self.moves("m1")), ("doing", []))
        self.assertEqual((S._box("m1").get("done_ts"), S._box("m1").get("docked_ts"), S._box("m1").get("parked_ts")),
                         before)


class NoBubble(Base):
    """A reminder going off reaches the card's agent and puts nothing on the card."""

    def test_nothing_reaches_the_cards_thread_or_the_readings(self):
        sid = self.schedule({"text": "Words only the agent reads", "at": "2026-11-03T10:05"})[1]["id"]
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 1)
        status, thread = self.page("GET", "/thread", "box=m1")
        self.assertEqual((status, thread["messages"]), (200, []))
        status, board = self.page("GET", "/state")
        card = next(b for b in board["boxes"] if b["id"] == "m1")
        self.assertEqual((card["pending"], card["pendingTexts"]), (0, []))
        status, phone = asyncio.run(ask(self.app, "GET", "/m/state", "", b"", PAGE_READ,
                                        server=("127.0.0.1", S.BRIDGE_PORT)))
        self.assertNotIn("Words only the agent reads", json.dumps(phone))
        self.assertNotIn("Words only the agent reads", json.dumps(board))
        # the transcript keeps it whole, as a row of its own kind
        rows = [json.loads(line) for line in S.TRANSCRIPT_PATH.read_text().splitlines()]
        row = next(r for r in rows if r["kind"] == "reminder")
        self.assertEqual((row["box"], row["text"], row["reminder"]["id"]), ("m1", "Words only the agent reads", sid))
        self.assertTrue(row["line"].startswith(f"Reminder {sid}, due Tue Nov 3, 10:05 AM MST."), row["line"])
        self.assertEqual(row["mid"], S._box("m1")["reminder_pending"][0]["mid"])

    def test_one_that_goes_off_with_no_listener_waits_and_is_handed_over_later(self):
        self.schedule({"text": "Wait for me", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(S._waiters["facilitator"], 0)
        self.assertEqual(self.agent("GET", "/unread", "project=facilitator")[1], {"queued": 1, "claimed": 0})
        self.later(3 * HOUR)
        self.assertEqual(self.tick(), 0)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["box"], [r["text"] for r in got["reminder_messages"]]), ("m1", ["Wait for me"]))
        self.assertEqual(self.agent("GET", "/unread", "project=facilitator")[1], {"queued": 0, "claimed": 1})

    def test_a_claim_nobody_confirms_leaves_it_waiting(self):
        self.schedule({"text": "Bounce", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        with S._lock:
            S._state["ack"]["facilitator"]["ts"] -= S.ACK_GRACE + 1
            S._release_unacked()
        self.assertEqual((self.posted(), "reminder_held" in S._box("m1")), (["Bounce"], True))
        status, again = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual([r["text"] for r in again["reminder_messages"]], ["Bounce"])

    def test_a_dismissal_drops_it_and_the_repeat_goes_on(self):
        self.schedule({"text": "Hourly", "every": "1 hour"})
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        status, said = self.agent("POST", "/dismiss", "box=m1")
        self.assertEqual((status, said["dropped"]), (200, 1))
        self.assertEqual((self.posted(), "reminder_held" in S._box("m1")), ([], False))
        self.assertNotIn("m1", S._state["inbox"])
        self.later(HOUR)
        self.assertEqual(self.tick(), 1, "the next time was skipped though nothing waited")

    def test_a_widget_answer_does_not_let_go_a_claim_holding_one(self):
        status, made = self.agent("POST", "/magic", "box=m1&kind=html&widget=tasks",
                                  b"<!doctype html><p>a widget</p>")
        self.assertEqual(status, 200, made)
        status, said = self.page("POST", "/magic/send", f"box=m1&rev={made['rev']}",
                                 json.dumps({"text": "Is t4 needed?", "about": "t4"}).encode())
        self.assertEqual(status, 200, said)
        self.schedule({"text": "Held", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual(([w["text"] for w in got["widget_messages"]], [r["text"] for r in got["reminder_messages"]]),
                         (["Is t4 needed?"], ["Held"]))
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        status, said = self.agent("POST", "/magic/answer", "box=m1&about=t4&agent=opus", b"Yes.")
        self.assertEqual((status, said["answered"], said["released"]), (200, 1, False))
        self.assertEqual(S._state["busy"]["facilitator"], "m1")
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done the held work.")[0], 200)
        self.assertEqual((self.posted(), S._state["busy"]["facilitator"]), ([], None))

    def test_a_post_saved_among_the_messages_by_an_older_board_moves_to_the_queue(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour"})[1]["id"]
        self.later(HOUR)
        self.tick()
        with S._lock:
            box = S._box("m1")
            post = box.pop("reminder_pending")[0]
            box.pop("reminder_held", None)
            # the shape an older board saved it in, and the card as that left it
            box["pending"] = [{"mid": post["mid"], "text": post["line"] + "\n\n" + post["text"], "ts": post["ts"],
                               "by": "agent", "agent": "reminder", "reminder": post["reminder"]},
                              {"mid": 999, "text": "the person's own", "ts": post["ts"] + 1}]
            box["state"], box["ball"] = "queued", "me"
            S._save()
        S._state = {}
        S._load()
        card = S._box("m1")
        self.assertEqual([m["text"] for m in card["pending"]], ["the person's own"])
        self.assertEqual([(m["mid"], m["id"], m["text"], m["line"]) for m in card["reminder_pending"]],
                         [(post["mid"], sid, "Hourly", post["line"])])
        self.assertEqual(card["state"], "queued", "the person's message still waits")
        # the repeat still waits on it
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((got["messages"], [r["text"] for r in got["reminder_messages"]]),
                         (["the person's own"], ["Hourly"]))
        self.assertNotIn("message_reminder", got)


class TimeZones(Zoned):
    def test_the_mac_page_and_the_phone_report_and_the_latest_wins(self):
        status, said = self.report("America/Los_Angeles")
        self.assertEqual((status, said["changed"]), (200, True))
        self.assertEqual(self.kept_zone(), "America/Los_Angeles")
        self.assertEqual(self.report("America/Los_Angeles")[1]["changed"], False)
        status, said = self.report("America/New_York", phone=True)
        self.assertEqual((status, said["changed"]), (200, True))
        self.assertEqual(self.kept_zone(), "America/New_York")
        self.assertEqual(self.page("GET", "/profile")[1]["timeZone"], "America/New_York")
        self.assertTrue(S._profile_needed(), "a reported zone counted as the onboarding done")

    def test_a_report_that_is_not_a_zone_or_not_a_pages_is_refused(self):
        for raw in (b"", b"[]", b'{"timeZone": "Mars/Olympus"}', b'{"timeZone": "../etc"}', b'{"timeZone": 5}',
                    b'{"timeZone": "UTC", "more": 1}'):
            with self.subTest(raw=raw):
                self.assertEqual(self.page("POST", "/timezone", "", raw)[0], 400)
        self.assertEqual(self.agent("POST", "/timezone", "", b'{"timeZone": "UTC"}')[0], 403)
        self.assertFalse(S.PROFILE_PATH.exists())

    def test_reminders_are_worked_out_in_the_reported_zone(self):
        self.report("America/Los_Angeles")
        status, said = self.schedule({"text": "x", "every": "day at 9:00 AM"})
        self.assertEqual((said["zone"], said["next"]), ("America/Los_Angeles", iso_in("America/Los_Angeles", 2026, 11, 4, 9, 0)))
        status, said = self.schedule({"text": "y", "at": "2026-11-03T18:00"})
        self.assertEqual(said["next"], "2026-11-03T18:00:00-08:00")
        self.now = in_zone("America/Los_Angeles", 2026, 11, 4, 9, 0)
        self.assertEqual(self.tick(), 2)
        self.assertTrue(self.said()[1].startswith("Reminder r1, due Wed Nov 4, 9:00 AM PST."))

    def test_a_zone_change_moves_every_reminder_to_the_same_local_time(self):
        self.report("America/Los_Angeles")
        daily = self.schedule({"text": "daily", "every": "weekdays at 9:00 AM"})[1]["id"]
        monthly = self.schedule({"text": "monthly", "every": "FREQ=MONTHLY;BYDAY=-1FR;BYHOUR=9;BYMINUTE=0"})[1]["id"]
        once = self.schedule({"text": "once", "at": "2026-11-05T18:00"})[1]["id"]
        moment = self.schedule({"text": "moment", "at": "2026-11-05T18:00:00-08:00"})[1]["id"]
        hourly = self.schedule({"text": "hourly", "every": "2 hours"})[1]["id"]
        ended = self.schedule({"text": "ended", "every": "day at 8:00 AM", "until": "2026-11-06"})[1]["id"]
        before = {r["id"]: r for r in self.listed()}
        status, said = self.report("America/New_York", phone=True)
        self.assertEqual((status, said["changed"]), (200, True))
        rows = {r["id"]: r for r in self.listed()}
        self.assertEqual({r["zone"] for r in rows.values()}, {"America/New_York"})
        ny = lambda *when: iso_in("America/New_York", *when)   # noqa: E731
        self.assertEqual((rows[daily]["next"], rows[daily]["upcoming"][1]), (ny(2026, 11, 4, 9, 0), ny(2026, 11, 5, 9, 0)))
        self.assertEqual(rows[monthly]["next"], ny(2026, 11, 27, 9, 0))
        self.assertEqual(rows[once]["next"], ny(2026, 11, 5, 18, 0))
        self.assertEqual((rows[ended]["next"], rows[ended]["until"]), (ny(2026, 11, 4, 8, 0), ny(2026, 11, 6, 23, 59, 59)))
        # a time given with its own offset, and a step of hours, are moments and stay
        self.assertEqual(rows[moment]["next"], ny(2026, 11, 5, 21, 0))
        self.assertEqual(datetime.datetime.fromisoformat(rows[hourly]["next"]),
                         datetime.datetime.fromisoformat(before[hourly]["next"]))
        # kept so in the file, and posted at the new local time
        self.assertEqual({s["zone"] for s in self.saved_card()["schedules"]}, {"America/New_York"})
        self.now = in_zone("America/New_York", 2026, 11, 4, 8, 59)
        self.assertEqual(self.tick(), 2)                       # the hourly one and the 8:00 AM one
        self.answer()
        self.later(MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.said()[0].startswith(f"Reminder {daily}, due Wed Nov 4, 9:00 AM EST."))

    def test_an_edit_and_a_new_reminder_are_worked_out_in_the_zone_now(self):
        self.report("America/Los_Angeles")
        sid = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]["id"]
        self.report("America/New_York")
        said = self.schedule({"text": "z", "every": "day at 9:00 AM"})[1]
        self.assertEqual((said["zone"], said["next"]), ("America/New_York", iso_in("America/New_York", 2026, 11, 4, 9, 0)))
        said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", b'{"every": "day at 9:30 AM"}')[1]
        self.assertEqual((said["zone"], said["next"]), ("America/New_York", iso_in("America/New_York", 2026, 11, 4, 9, 30)))

    def test_a_zone_changed_without_a_report_is_followed_at_the_next_look(self):
        self.report("America/Los_Angeles")
        self.schedule({"text": "x", "every": "day at 9:00 AM"})
        profile = json.loads(S.PROFILE_PATH.read_text())
        S.PROFILE_PATH.write_text(json.dumps({**profile, "time_zone": "Europe/London"}))
        self.assertEqual(self.listed()[0]["next"], iso_in("Europe/London", 2026, 11, 4, 9, 0))
        self.assertEqual(self.saved_card()["schedules"][0]["zone"], "America/Los_Angeles")
        self.tick()
        kept = self.saved_card()["schedules"][0]
        self.assertEqual((kept["zone"], kept["next"]), ("Europe/London", in_zone("Europe/London", 2026, 11, 4, 9, 0)))

    def test_clock_times_hold_through_the_change_in_the_persons_zone(self):
        self.report("America/New_York")
        self.now = in_zone("America/New_York", 2026, 3, 6, 12, 0)    # a Friday; the clocks go forward on Sunday
        said = self.schedule({"text": "x", "every": "day at 9:00 AM"})[1]
        self.assertEqual(said["upcoming"][:3], ["2026-03-07T09:00:00-05:00", "2026-03-08T09:00:00-04:00",
                                                "2026-03-09T09:00:00-04:00"])
        said = self.schedule({"text": "y", "every": "FREQ=DAILY;BYHOUR=9;BYMINUTE=0"})[1]
        self.assertEqual(said["upcoming"][:2], ["2026-03-07T09:00:00-05:00", "2026-03-08T09:00:00-04:00"])
        # a time the change skips lands where the clock put it
        said = self.schedule({"text": "z", "every": "FREQ=DAILY;BYHOUR=2;BYMINUTE=30"})[1]
        self.assertEqual(said["upcoming"][:3], ["2026-03-07T02:30:00-05:00", "2026-03-08T03:30:00-04:00",
                                                "2026-03-09T02:30:00-04:00"])
        # minutes and hours in words step in real time
        said = self.schedule({"text": "w", "every": "2 hours", "at": "2026-03-08T00:00"})[1]
        self.assertEqual(said["upcoming"][:3], ["2026-03-08T00:00:00-05:00", "2026-03-08T03:00:00-04:00",
                                                "2026-03-08T05:00:00-04:00"])

    def test_an_hour_the_clocks_repeat_posts_once(self):
        self.report("America/New_York")
        self.now = in_zone("America/New_York", 2026, 10, 30, 12, 0)   # the clocks go back on Sunday Nov 1
        said = self.schedule({"text": "x", "every": "FREQ=DAILY;BYHOUR=1;BYMINUTE=30"})[1]
        self.assertEqual(said["upcoming"][:4], ["2026-10-31T01:30:00-04:00", "2026-11-01T01:30:00-04:00",
                                                "2026-11-02T01:30:00-05:00", "2026-11-03T01:30:00-05:00"])
        said = self.schedule({"text": "y", "every": "FREQ=HOURLY;BYMINUTE=30", "at": "2026-11-01T00:00"})[1]
        self.assertEqual(said["upcoming"][:4], ["2026-11-01T00:30:00-04:00", "2026-11-01T01:30:00-04:00",
                                                "2026-11-01T02:30:00-05:00", "2026-11-01T03:30:00-05:00"])
        self.now = in_zone("America/New_York", 2026, 11, 1, 1, 30)
        self.assertEqual(self.tick(), 2)
        self.answer()
        for _ in range(4):                                     # the second 1:30 comes and goes
            self.later(15 * MINUTE)
            self.assertEqual(self.tick(), 0)
        self.assertEqual(next(r["next"] for r in self.listed() if r["text"] == "y"), "2026-11-01T02:30:00-05:00")


class Before(Zoned):
    """A reminder as the board before zones and calendar rules wrote it."""
    def test_a_reminder_from_before_keeps_working_and_follows_the_persons_zone(self):
        with S._lock:
            S._box("m1")["schedules"] = [{"id": "r7", "kind": "every", "text": "Old", "by": "opus",
                                          "made": local(2026, 11, 1, 8, 0), "next": local(2026, 11, 4, 9, 0),
                                          "said": "1 day at 9:00 AM", "start": None,
                                          "rule": {"unit": "days", "n": 1, "time": [9, 0]},
                                          "anchor": local(2026, 11, 2, 9, 0), "last": local(2026, 11, 3, 9, 0),
                                          "lastDue": local(2026, 11, 3, 9, 0)}]
            S._state["next_schedule"] = 8
            S._save()
        S._state = {}
        S._load()
        # on this machine's clock until the person reports a zone
        row = self.listed()[0]
        self.assertEqual((row["next"], row["zone"], row["every"]), (self.iso(local(2026, 11, 4, 9, 0)),
                                                                    "America/Phoenix", "1 day at 9:00 AM"))
        self.assertEqual(row["upcoming"][1], self.iso(local(2026, 11, 5, 9, 0)))
        self.now = local(2026, 11, 4, 9, 0)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Old"])
        self.answer()
        # then at the same local time in the person's
        self.report("America/New_York")
        row = self.listed()[0]
        self.assertEqual((row["next"], row["zone"]), (iso_in("America/New_York", 2026, 11, 5, 9, 0), "America/New_York"))
        self.now = in_zone("America/New_York", 2026, 11, 5, 9, 0)
        self.assertEqual(self.tick(), 1)
        # asked again, the same request is the one kept
        said = self.schedule({"text": "Old", "every": "day at 9:00 AM"})[1]
        self.assertEqual((said["added"], said["id"]), (False, "r7"))


class DoorRoutes(Lanes):
    def test_a_servers_agent_pauses_edits_and_lists_its_own_lanes_only(self):
        mine = self.door("POST", "/schedule", "box=m3", json.dumps({"text": "mine", "every": "1 hour"}).encode())[1]["id"]
        theirs = self.schedule({"text": "theirs", "every": "1 hour"}, box="m1")[1]["id"]
        for path, body in (("pause", b""), ("resume", b""), ("edit", b'{"text": "z"}')):
            with self.subTest(path=path):
                self.assertEqual(self.door("POST", f"/schedule/{path}", f"id={mine}&box=m3", body)[0], 200)
                self.assertEqual(self.door("POST", f"/schedule/{path}", f"id={theirs}&box=m1", body)[0], 403)
                self.assertIn(("POST", f"/schedule/{path}"), operator_link.AGENT_ROUTES)
                self.assertIn(f"/schedule/{path}", S.LANE_ROUTES)
        status, said = self.door("GET", "/schedules/all", "project=demo")
        self.assertEqual((status, [r["id"] for r in said["schedules"]]), (200, [mine]))
        self.assertEqual(self.door("GET", "/schedules/all", "project=facilitator")[0], 403)
        self.assertEqual(self.door("POST", "/timezone", "", b'{"timeZone": "UTC"}')[0], 403)
        self.assertEqual(self.listed("m1")[0]["text"], "theirs")


class Snooze(Zoned):
    def snooze(self, sid, body, box="m1"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        return self.agent("POST", "/schedule/snooze", f"id={sid}&box={box}&agent=opus", raw)

    def test_a_snoozed_post_posts_again_and_the_repeat_keeps_its_times(self):
        sid = self.schedule({"text": "Standup notes", "every": "weekdays at 9:00 AM", "count": 5})[1]["id"]
        self.now = local(2026, 11, 4, 9, 0)
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.listed()[0]["waiting"])
        self.later(10 * MINUTE)
        status, said = self.snooze(sid, {"for": "2 hours"})
        self.assertEqual(status, 200, said)
        self.assertEqual(said, {"ok": True, "id": sid, "next": self.iso(local(2026, 11, 5, 9, 0)), "snooze": {
            "at": self.iso(local(2026, 11, 4, 11, 10)), "from": self.iso(local(2026, 11, 4, 9, 0)),
            "made": self.iso(self.now), "by": "opus"}})
        row = self.listed()[0]
        self.assertEqual((row["snooze"], row["next"], row["left"]),
                         (said["snooze"], self.iso(local(2026, 11, 5, 9, 0)), 4))
        self.assertNotIn("waiting", row, "the snoozed post still counts as waiting")
        self.answer()
        self.now = local(2026, 11, 4, 11, 10)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.said()[0],
                         f"Reminder {sid}, due Wed Nov 4, 11:10 AM MST, snoozed from Wed Nov 4, 9:00 AM MST. Repeats "
                         "on weekdays at 9:00 AM, 4 more times, next Thu Nov 5, 9:00 AM MST.\n\nStandup notes")
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        meta = got["reminder_messages"][0]
        self.assertEqual((meta["due"], meta["next"], meta["last"], meta["snoozed"]),
                         (self.iso(local(2026, 11, 4, 11, 10)), self.iso(local(2026, 11, 5, 9, 0)), False,
                          {"from": self.iso(local(2026, 11, 4, 9, 0)), "made": self.iso(local(2026, 11, 4, 9, 10)),
                           "by": "opus"}))
        row = self.listed()[0]
        self.assertNotIn("snooze", row)
        self.assertEqual((row["next"], row["left"], row["waiting"]), (self.iso(local(2026, 11, 5, 9, 0)), 4, True))
        # the post it made is the one the next time waits on
        self.now = local(2026, 11, 5, 9, 0)
        self.assertEqual(self.tick(), 0)

    def test_a_snooze_again_keeps_the_time_first_due(self):
        sid = self.schedule({"text": "Once", "at": "2026-11-03T10:30"})[1]["id"]
        self.later(30 * MINUTE)
        self.tick()
        self.snooze(sid, {"for": "1 hour"})
        self.answer()
        self.later(HOUR)
        self.tick()
        self.assertEqual(self.snooze(sid, {"for": "30 minutes"})[1]["snooze"]["from"], self.iso(local(2026, 11, 3, 10, 30)))
        self.later(30 * MINUTE)
        self.tick()
        self.assertIn("snoozed from Tue Nov 3, 10:30 AM MST", self.said()[-1])

    def test_a_once_reminder_is_kept_again_for_its_snooze(self):
        sid = self.schedule({"text": "Call back", "at": "2026-11-03T10:30"})[1]["id"]
        self.later(30 * MINUTE)
        self.tick()
        self.assertEqual(self.listed(), [])
        status, said = self.snooze(sid, {"until": "2026-11-03T15:00"})
        self.assertEqual((status, said["next"], said["snooze"]["at"]), (200, None, self.iso(local(2026, 11, 3, 15, 0))))
        row = self.listed()[0]
        self.assertEqual((row["id"], row["text"], row["once"], row["snooze"]["at"]),
                         (sid, "Call back", True, self.iso(local(2026, 11, 3, 15, 0))))
        self.answer()
        self.now = local(2026, 11, 3, 15, 0)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.said()[0], f"Reminder {sid}, due Tue Nov 3, 3:00 PM MST, snoozed from "
                                                             "Tue Nov 3, 10:30 AM MST. It does not repeat.\n\nCall back")
        self.assertEqual(self.listed(), [])

    def test_a_repeats_last_post_snoozed_says_its_repeat_has_ended(self):
        sid = self.schedule({"text": "Twice", "every": "1 hour", "count": 1})[1]["id"]
        self.later(HOUR)
        self.tick()
        self.assertEqual(self.listed(), [])
        self.assertEqual(self.snooze(sid, {"for": "15 minutes"})[0], 200)
        self.answer()
        self.later(15 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.said()[0].endswith("Its repeat has ended.\n\nTwice"))

    def test_snoozes_that_cannot_be_kept_are_refused_with_the_reason(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour"})[1]["id"]
        later = self.schedule({"text": "Not yet", "at": "2026-11-04T09:00"})[1]["id"]
        self.assertIn("has not posted yet", self.snooze(sid, {"for": "5 minutes"})[1]["error"])
        self.later(HOUR)
        self.tick()
        for body, word in ((b"soon", "the body is JSON"), ({}, "the body is JSON"), ({"at": "x"}, "the body is JSON"),
                           ({"for": "1 hour", "until": "2026-11-03T12:30"}, "the body is JSON"),
                           ({"for": "soon"}, "for is a length"), ({"for": "0 minutes"}, "for is a length"),
                           ({"for": 5}, "for is a length"), ({"until": "later"}, "until is a date and time"),
                           ({"until": "2026-11-03T10:30"}, "until is already past"),
                           ({"for": "400 days"}, "a snooze is at most a year"),
                           ({"for": "1 hour"}, "at or after its next time"),
                           ({"until": "2026-11-03T12:30"}, "at or after its next time")):
            with self.subTest(body=body):
                status, said = self.snooze(sid, body)
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])
        self.assertEqual(self.snooze(sid, {"for": "1 hour"}, box="m2")[1]["error"], f"schedule {sid} is not on card m2")
        self.assertEqual(self.snooze("r99", {"for": "1 hour"})[0], 404)
        self.assertIn("has not posted yet", self.snooze(later, {"for": "1 hour"})[1]["error"])
        self.assertEqual(self.page("POST", "/schedule/snooze", f"id={sid}&box=m1", b'{"for": "5 minutes"}')[0], 403)
        self.answer()
        status, said = self.snooze(sid, {"for": "5 minutes"})
        self.assertEqual(status, 400)
        self.assertIn("was answered already", said["error"])
        self.assertNotIn("snooze", self.listed()[0])

    def test_a_snooze_until_a_local_time_follows_the_zone_and_a_length_stays(self):
        self.report("America/Los_Angeles")
        first = self.schedule({"text": "a", "at": "2026-11-03T09:30"})[1]["id"]
        second = self.schedule({"text": "b", "at": "2026-11-03T09:30"}, box="m2")[1]["id"]
        self.now = in_zone("America/Los_Angeles", 2026, 11, 3, 9, 30)
        self.assertEqual(self.tick(), 2)
        at = self.snooze(first, {"until": "2026-11-03T15:00"})[1]["snooze"]["at"]
        moment = self.snooze(second, {"for": "2 hours"}, box="m2")[1]["snooze"]["at"]
        self.report("America/New_York")
        self.assertEqual(self.listed("m1")[0]["snooze"]["at"], iso_in("America/New_York", 2026, 11, 3, 15, 0))
        self.assertEqual(datetime.datetime.fromisoformat(self.listed("m2")[0]["snooze"]["at"]),
                         datetime.datetime.fromisoformat(moment))
        self.assertNotEqual(at, self.listed("m1")[0]["snooze"]["at"])

    def test_a_paused_reminder_holds_its_snooze_too(self):
        sid = self.schedule({"text": "x", "every": "1 hour"})[1]["id"]
        self.later(HOUR)
        self.tick()
        self.snooze(sid, {"for": "30 minutes"})
        self.answer()
        self.agent("POST", "/schedule/pause", f"id={sid}&box=m1")
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 0)
        self.agent("POST", "/schedule/resume", f"id={sid}&box=m1")
        self.assertEqual(self.tick(), 1)


class DoorSnooze(Lanes):
    def test_a_servers_agent_snoozes_its_own_lanes_reminders_only(self):
        mine = self.door("POST", "/schedule", "box=m3", json.dumps({"text": "mine", "at": "2026-11-03T10:05"}).encode())[1]["id"]
        theirs = self.schedule({"text": "theirs", "at": "2026-11-03T10:05"}, box="m1")[1]["id"]
        self.later(5 * MINUTE)
        self.tick()
        self.assertEqual(self.door("POST", "/schedule/snooze", f"id={mine}&box=m3", b'{"for": "1 hour"}')[0], 200)
        self.assertEqual(self.door("POST", "/schedule/snooze", f"id={theirs}&box=m1", b'{"for": "1 hour"}')[0], 403)
        self.assertIn(("POST", "/schedule/snooze"), operator_link.AGENT_ROUTES)
        self.assertIn("/schedule/snooze", S.LANE_ROUTES)


if __name__ == "__main__":
    unittest.main()
