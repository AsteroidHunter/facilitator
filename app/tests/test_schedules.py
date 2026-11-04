"""Scheduled messages (server.py: POST /schedule, GET /schedules,
POST /schedule/cancel, and the board's clock that posts what is due), driven
through the board's own application with the schedules' clock in the test's
hands and the Mac's time zone fixed.

  set       a schedule for one time or a repeat is kept on its card and
            answered {ok, id, next}; asking the same again is the one already
            kept; the card's list and the pages' readings carry it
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
  idle      a post is not activity for the idle stop
  lanes     a page is refused; through the agent door a key works only its own
            lane's cards
  damaged   a schedule record that is not well formed is left alone and does
            not stop the others
  clock     the board's thread looks as it starts and posts what is due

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
remote_link = S.remote_link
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
            {"id": "m1", "bucket": "meta", "title": "First card", "owner": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Second card", "owner": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Demo card", "owner": "demo"},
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
        S._register_owner("demo")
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
        self.agent("POST", "/schedule/cancel", f"id={a}")
        b = self.schedule({"text": "a", "every": "1 hour"})[1]["id"]
        self.assertNotEqual(a, b)

    def test_who_set_it_is_the_name_given_or_the_lanes_agent(self):
        self.schedule({"text": "a", "every": "1 hour"}, who="opus-5.5")
        self.assertEqual(self.listed()[0]["by"], "opus-5.5")
        self.schedule({"text": "b", "every": "1 hour"}, who="x" * 40)
        self.assertEqual(self.listed()[1]["by"], "x" * 24)
        S._agent_names["facilitator"] = "claude-opus-5.5"
        status, said = self.agent("POST", "/schedule", "box=m2", json.dumps({"text": "c", "every": "1 hour"}).encode())
        self.assertEqual(status, 200)
        self.assertEqual(self.listed("m2")[0]["by"], S._agent_class("facilitator"))

    def test_the_readings_carry_what_the_chip_draws_and_nothing_an_agent_wrote(self):
        self.schedule({"text": "Secret words the chip must not show", "every": "3 days at 9:00 AM"}, who="opus")
        self.schedule({"text": "Once only", "at": "2026-11-03T12:00"}, who="opus")
        for status, board in (self.page("GET", "/state"),
                              asyncio.run(ask(self.app, "GET", "/m/state", "", b"", PAGE_READ,
                                              server=("127.0.0.1", S.BRIDGE_PORT)))):
            self.assertEqual(status, 200)
            card = next(b for b in board["boxes"] if b["id"] == "m1")
            rows = card["schedules"]
            self.assertEqual([r["next"] for r in rows],
                             [local(2026, 11, 3, 12, 0), local(2026, 11, 4, 9, 0)])
            once, repeat = rows
            self.assertEqual((once["once"], once["nextText"], once["by"]), (True, "Tue 12:00 PM", "opus"))
            self.assertEqual((repeat["once"], repeat["unit"], repeat["n"], repeat["nextText"]),
                             (False, "days", 3, "Wed 9:00 AM"))
            self.assertNotIn("Secret words", json.dumps(card))
            self.assertNotIn("schedules", next(b for b in board["boxes"] if b["id"] == "m2"))

    def test_when_the_chip_names_a_day(self):
        self.assertEqual(S._sched_when(local(2026, 11, 3, 15, 5), self.now), "Tue 3:05 PM")
        self.assertEqual(S._sched_when(local(2026, 11, 9, 0, 0), self.now), "Mon 12:00 AM")
        self.assertEqual(S._sched_when(local(2026, 11, 10, 9, 0), self.now), "Nov 10, 9:00 AM")
        self.assertEqual(S._sched_when(local(2026, 12, 25, 21, 30), self.now), "Dec 25, 9:30 PM")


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
        status, said = self.agent("POST", "/schedule/cancel", f"id={sid}")
        self.assertEqual((status, said), (200, {"ok": True, "id": sid, "cancelled": True}))
        self.assertEqual([r["id"] for r in self.listed()], [other])
        self.assertEqual([s["id"] for s in self.saved_card()["schedules"]], [other])
        self.agent("POST", "/schedule/cancel", f"id={other}&box=m1")
        self.assertEqual(self.listed(), [])
        self.assertNotIn("schedules", self.saved_card(), "an empty list was left on the card")

    def test_one_not_there_is_a_404_in_words(self):
        status, said = self.agent("POST", "/schedule/cancel", "id=r99")
        self.assertEqual(status, 404)
        self.assertIn("no schedule r99", said["error"])
        self.assertEqual(self.agent("POST", "/schedule/cancel", "")[0], 400)
        sid = self.schedule({"text": "x", "every": "1 hour"})[1]["id"]
        self.agent("POST", "/schedule/cancel", f"id={sid}")
        self.assertEqual(self.agent("POST", "/schedule/cancel", f"id={sid}")[0], 404, "cancelled twice")

    def test_one_named_under_another_card_is_refused_and_kept(self):
        sid = self.schedule({"text": "x", "every": "1 hour"}, box="m1")[1]["id"]
        status, said = self.agent("POST", "/schedule/cancel", f"id={sid}&box=m2")
        self.assertEqual(status, 400)
        self.assertIn("is not on card m2", said["error"])
        self.assertEqual([r["id"] for r in self.listed("m1")], [sid])

    def test_a_cancelled_one_does_not_post(self):
        sid = self.schedule({"text": "x", "at": "2026-11-03T11:00"})[1]["id"]
        self.agent("POST", "/schedule/cancel", f"id={sid}")
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(S._box("m1")["pending"], [])


class Fires(Base):
    def posted(self, bid="m1"):
        return [m["text"] for m in S._box(bid)["pending"]]

    def test_it_posts_when_its_time_comes_and_not_before(self):
        self.schedule({"text": "Check the logs", "at": "2026-11-03T10:01"})
        self.assertEqual(self.tick(), 0)
        self.later(59)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.posted(), [])
        self.later(1)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Check the logs"])
        msg = S._box("m1")["pending"][0]
        self.assertEqual((msg["by"], msg["agent"]), ("agent", "reminder"))
        self.assertIn("m1", S._state["inbox"])
        self.assertEqual(S._box("m1")["ball"], "me")
        self.assertEqual(self.saved_card()["pending"][0]["text"], "Check the logs")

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
        status, got = self.wait("owner=facilitator&timeout=2&agent=claude")
        self.assertEqual(status, 200, got)
        self.assertEqual(got["box"], "m1")
        self.assertEqual(got["messages"], ["Look at the logs from the last three days"])
        self.assertEqual((got["message_by"], got["message_agent"]), (["agent"], ["reminder"]))

    def test_each_card_posts_on_its_own_lane(self):
        self.schedule({"text": "for the demo lane", "at": "2026-11-03T10:05"}, box="m3")
        self.schedule({"text": "for the main lane", "at": "2026-11-03T10:05"}, box="m1")
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 2)
        self.assertEqual((self.posted("m1"), self.posted("m3"), self.posted("m2")),
                         (["for the main lane"], ["for the demo lane"], []))
        status, got = self.wait("owner=demo&timeout=2&agent=claude")
        self.assertEqual((got["box"], got["messages"]), ("m3", ["for the demo lane"]))

    def test_a_repeat_posts_and_moves_on(self):
        sid = self.schedule({"text": "Every two hours", "every": "2 hours"})[1]["id"]
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 1)
        row = self.listed()[0]
        self.assertEqual((row["id"], row["next"]), (sid, self.iso(self.now + 2 * HOUR)))
        self.assertEqual((row["last"], row["lastDue"]), (self.iso(self.now), self.iso(self.now)))
        self.assertNotIn("missed", row)
        self.assertEqual(self.tick(), 0, "the same time posted twice")
        self.later(2 * HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.posted(), ["Every two hours"] * 2)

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
        self.assertEqual(days, ["Wed", "Thu", "Fri", "Mon", "Tue", "Wed", "Thu", "Fri"])
        self.assertEqual(len(self.posted()), 8)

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
        self.assertEqual(len(S._box("m1")["pending"]), 1, "a burst")
        row = self.listed()[0]
        self.assertEqual(row["next"], self.iso(local(2026, 11, 3, 16, 0)))
        self.assertEqual((row["lastDue"], row["last"]), (self.iso(local(2026, 11, 3, 11, 0)), self.iso(self.now)))
        # the one it posted late and the four it passed over
        self.assertEqual(row["missed"], 5)
        self.assertEqual(self.tick(), 0)
        self.later(50 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.listed()[0]["missed"], 5, "an on-time post counted as a miss")

    def test_a_once_schedule_that_slept_through_its_time_posts_once_on_return(self):
        self.schedule({"text": "Missed", "at": "2026-11-03T12:00"})
        self.later(3 * DAY)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.tick(), 0)
        self.assertEqual([m["text"] for m in S._box("m1")["pending"]], ["Missed"])
        self.assertEqual(self.listed(), [])

    def test_a_daily_schedule_after_a_week_away_posts_once_and_lands_on_its_clock_time(self):
        self.schedule({"text": "Daily", "every": "day at 9:00 AM"})   # next Wed 9:00
        self.later(7 * DAY + 2 * HOUR)                               # Tue 11/10 12:00
        self.assertEqual(self.tick(), 1)
        row = self.listed()[0]
        self.assertEqual(row["next"], self.iso(local(2026, 11, 11, 9, 0)))
        self.assertEqual(row["missed"], 7)
        self.assertEqual(len(S._box("m1")["pending"]), 1)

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
                    if S._box("m1")["pending"]:
                        break
                    time.sleep(0.05)
            finally:
                S._STOPPING.set()
                worker.join(5)
                S._STOPPING.clear()
        self.assertFalse(worker.is_alive())
        self.assertEqual([m["text"] for m in S._box("m1")["pending"]], ["While it was down"])
        self.assertEqual(len(S._box("m1")["pending"]), 1)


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
        self.assertEqual(sorted(m["text"] for m in S._box("m1")["pending"]), ["New", "Once"])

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
        self.assertEqual(S._box("m1")["pending"], [])
        row = self.listed()[0]
        self.assertNotIn("last", row)
        self.assertEqual(row["next"], self.iso(self.now), "the schedule moved on without posting")
        self.assertEqual(self.tick(), 1)
        self.assertEqual([m["text"] for m in S._box("m1")["pending"]], ["Careful"])
        self.assertEqual(self.tick(), 0)

    def test_the_post_and_the_next_time_are_one_save(self):
        self.schedule({"text": "Together", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        saved = self.saved_card()
        self.assertEqual([m["text"] for m in saved["pending"]], ["Together"])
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
        self.assertEqual(entry["card"]["pending"], [])
        self.assertEqual(self.agent("GET", "/schedules", "box=m1")[0], 400, "a binned card answered")
        self.assertEqual(self.agent("POST", "/schedule", "box=m1", json.dumps({"text": "x", "every": "1 hour"}).encode())[0], 400)

    def test_a_restore_has_them_due_again_once(self):
        self.schedule({"text": "Paused", "every": "1 hour"})
        self.bin("m1")
        self.later(3 * HOUR + 10 * MINUTE)
        self.tick()
        self.restore("m1")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(len(S._box("m1")["pending"]), 1)
        self.assertEqual(self.tick(), 0)
        self.assertGreater(self.listed()[0]["missed"], 0)

    def test_a_card_deleted_for_good_takes_them_along(self):
        self.schedule({"text": "Gone", "every": "1 hour"})
        self.bin("m1")
        self.later(S.BIN_KEEP + 60)
        with S._lock:
            self.assertEqual(S._bin_expire(self.now_real()), ["m1"])
            S._save()
        self.assertNotIn("Gone", S.STATE_PATH.read_text())
        self.later(DAY)
        self.assertEqual(self.tick(), 0)

    def now_real(self):
        return time.time() + S.BIN_KEEP + 60

    def test_an_empty_card_removed_takes_its_schedules(self):
        self.schedule({"text": "Gone with the card", "every": "1 hour"})
        status, said = self.page("POST", "/close", "box=m2")
        self.assertEqual(status, 200, said)
        self.agent("POST", "/schedule/cancel", f"id={self.listed()[0]['id']}")
        self.assertEqual(self.page("POST", "/close", "box=m1")[1]["action"], "deleted")
        self.assertNotIn("Gone with the card", S.STATE_PATH.read_text())


class Idle(Base):
    def test_a_post_is_not_activity_for_the_idle_stop(self):
        self.schedule({"text": "Quiet", "every": "1 hour"})
        S._last_active = 1000.0
        try:
            self.later(HOUR)
            self.assertEqual(self.tick(), 1)
            self.assertEqual(S._last_active, 1000.0, "a schedule's post kept a forgotten board up")
            # while an agent's reply, the person's send and a page reading are
            self.agent("POST", "/send", "box=m2", b"hello")
            self.assertGreater(S._last_active, 1000.0)
        finally:
            S._last_active = None

    def test_a_board_that_has_not_started_its_timer_is_left_so(self):
        S._last_active = None
        self.schedule({"text": "Quiet", "every": "1 hour"})
        self.later(HOUR)
        self.tick()
        self.assertIsNone(S._last_active)

    def test_setting_one_is_activity(self):
        S._last_active = 1000.0
        try:
            self.schedule({"text": "An agent at work", "every": "1 hour"})
            self.assertGreater(S._last_active, 1000.0)
        finally:
            S._last_active = None


class Lanes(Base):
    def setUp(self):
        super().setUp()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        server_key = remote_link.new_key()
        remote_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": remote_link.digest(server_key)}])
        S._remote = remote_link.Remote(remote_dir, ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = remote_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def door(self, method, path, query="", body=b""):
        headers = {"host": "board", "authorization": "Bearer " + self.key, **CURL}
        return asyncio.run(ask(self.gate, method, path, query, body, headers, server=remote_link.SERVER_MARK))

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
        self.assertIn(("POST", "/schedule"), remote_link.AGENT_ROUTES)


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
        self.assertEqual([m["text"] for m in S._box("m1")["pending"]], ["Fine"])
        self.assertEqual(self.listed(), [])
        self.assertEqual(len(S._box("m1")["schedules"]), 6, "the board dropped records it could not read")
        self.assertEqual(self.page("GET", "/state")[0], 200)

    def test_a_damaged_list_reads_empty(self):
        for bad in ("soon", 5, {"a": 1}, None):
            S._box("m1")["schedules"] = bad
            self.assertEqual(S._card_schedules(S._box("m1")), [])
            self.assertEqual(S._card_schedules_reading(S._box("m1")), {})
        self.assertEqual(self.tick(), 0)


if __name__ == "__main__":
    unittest.main()
