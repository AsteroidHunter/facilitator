"""The reminder history (server.py, "reminder history", and board_db.py):
every event of every reminder and follow-up kept for good in board.sqlite
beside state.json, and GET /schedules/history reading it back, on the board
tests/test_schedules.py sets up: m1 and m2 on the facilitator lane, m3 on
demo's, the Mac in Phoenix, the schedules' clock in the test's hands.

  once      a once reminder is set, goes off and ends, each an event with the
            reminder as it stood, its card and lane, when and who acted
  repeat    a repeat goes off late after the board was off, with the times it
            passed over as missed, skips while its last post waits, and runs out
  answered  the agent's reply to the claim that handed a post over is an
            event, with the post, the line handed over and the reply; a reply
            that answered none records none, nor does one whose save fails
  changes   an edit (what it changed and what it was, a rule's too), a pause, a
            resume, a snooze and a cancel, each with the agent that asked
  follow    a follow-up goes off when the work is marked done and ends with
            the agent that marked it; past its latest time it says it still
            waits; the card it waits on deleted ends it
  deleted   a card deleted for good ends the reminders on it
  save      a save that fails records nothing; a history that cannot be
            written never fails the save
  route     box= or project=, id=, limit= and before= pages, newest first, times
            in the person's zone, refusals in words, agents only
  door      a server's agent reads its own lane's history alone
  backfill  the posts an older board kept in the transcript and the reminders
            on the cards become events once, in time order, and a restart
            does not add them again
  file      the file is this account's alone and among the board's private files

    python3 -m unittest tests/test_reminder_history.py
"""

import json
import os
import stat
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
try:
    # the name unittest gives tests/test_schedules.py when run from app/, so a
    # run of both files loads the board once and its log folder stays that one
    from tests import test_schedules as ts
except ImportError:
    sys.path.insert(0, str(HERE))
    import test_schedules as ts  # noqa: E402

S = ts.S
MINUTE, HOUR, DAY = ts.MINUTE, ts.HOUR, ts.DAY


class Base(ts.Base):
    def history(self, query="box=m1"):
        status, said = self.agent("GET", "/schedules/history", query)
        self.assertEqual(status, 200, said)
        return said

    def events(self, query="box=m1"):
        """(event, outcome, by) of each, oldest first."""
        return [(e["event"], e["outcome"], e["by"]) for e in reversed(self.history(query)["events"])]

    def rows(self):
        return S.board_db.read(S._history_path(), limit=500)[0]


class Once(Base):
    def test_set_fired_and_ended_each_with_what_it_was(self):
        sid = self.schedule({"text": "Check the logs", "at": "2026-11-03T10:05"}, who="opus")[1]["id"]
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 1)
        said = self.history()
        self.assertEqual((said["box"], said["more"], said["before"]), ("m1", False, None))
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board"),
                                         ("ended", "ran out", "board")])
        ended, fired, made = said["events"]
        self.assertEqual((made["id"], made["kind"], made["box"], made["lane"], made["text"], made["source"]),
                         (sid, "once", "m1", "facilitator", "Check the logs", "live"))
        self.assertEqual((made["at"], made["reminder"]["next"], made["reminder"]["by"], made["reminder"]["once"]),
                         ("2026-11-03T10:00:00-07:00", "2026-11-03T10:05:00-07:00", "opus", True))
        self.assertEqual(fired["at"], "2026-11-03T10:05:00-07:00")
        post = S._box("m1")["reminder_pending"][0]
        self.assertEqual((fired["details"]["due"], fired["details"]["late"], fired["details"]["mid"],
                          fired["details"]["line"]),
                         ("2026-11-03T10:05:00-07:00", 0, post["mid"], post["line"]))
        self.assertGreater(fired["seq"], made["seq"])
        self.assertLess(fired["seq"], ended["seq"])


class Repeat(Base):
    def test_late_after_the_board_was_off_with_the_times_passed_over(self):
        self.schedule({"text": "Hourly", "every": "1 hour"})        # next 11:00
        self.later(5 * HOUR + 10 * MINUTE)                          # back at 15:10
        self.assertEqual(self.tick(), 1)
        events = self.history()["events"]
        self.assertEqual([(e["event"], e["outcome"]) for e in reversed(events)],
                         [("set", ""), ("fired", "missed"), ("fired", "late")])
        missed, late = events[1], events[0]
        self.assertEqual((missed["details"]["count"], missed["details"]["after"]), (4, "2026-11-03T11:00:00-07:00"))
        self.assertEqual((late["details"]["late"], late["details"]["missed"]), (int(4 * HOUR + 10 * MINUTE), 4))

    def test_a_time_skipped_while_its_last_post_waits_and_the_end(self):
        sid = self.schedule({"text": "Twice", "every": "1 hour", "count": 3})[1]["id"]
        self.later(HOUR)
        self.tick()
        post = S._box("m1")["reminder_pending"][0]["mid"]
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.answer()
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.events(f"box=m1&id={sid}"),
                         [("set", "", "opus"), ("fired", "on time", "board"), ("fired", "skipped", "board"),
                          ("answered", "", "claude"), ("fired", "on time", "board"), ("ended", "ran out", "board")])
        events = list(reversed(self.history()["events"]))
        self.assertTrue(events[1]["reminder"]["waiting"], "the repeat as it stood had its post waiting")
        self.assertEqual((events[2]["details"]["waiting"], events[2]["details"]["due"]),
                         (post, "2026-11-03T12:00:00-07:00"))
        self.assertEqual(events[3]["details"]["mid"], post)
        self.assertNotIn("waiting", events[3]["reminder"], "the repeat as it stood after the reply still waited")


class Answered(Base):
    def claim(self, agent="sonnet"):
        # the name the listener gives is the lane's from then on; later tests start without one
        self.addCleanup(S._agent_names.pop, "facilitator", None)
        status, got = self.wait(f"project=facilitator&timeout=2&agent={agent}")
        self.assertEqual((status, got.get("box")), (200, "m1"), got)
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        return got

    def test_the_reply_to_the_claim_that_handed_it_over_is_an_answered_event(self):
        sid = self.schedule({"text": "Check the logs", "every": "day at 10:30 AM"})[1]["id"]
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)
        post = S._box("m1")["reminder_pending"][0]
        got = self.claim()
        self.assertEqual([r["id"] for r in got["reminder_messages"]], [sid])
        self.later(MINUTE)
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Logs checked.")[0], 200)
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board"),
                                         ("answered", "", "sonnet")])
        answered = self.history()["events"][0]
        self.assertEqual((answered["id"], answered["kind"], answered["box"], answered["lane"], answered["text"],
                          answered["source"], answered["at"]),
                         (sid, "every", "m1", "facilitator", "Check the logs", "live", "2026-11-03T10:31:00-07:00"))
        self.assertEqual(answered["details"], {"mid": post["mid"], "due": "2026-11-03T10:30:00-07:00",
                                               "line": post["line"], "reply": S._box("m1")["reply_id"]})
        self.assertEqual((answered["reminder"]["id"], "waiting" in answered["reminder"]), (sid, False))

    def test_a_reminder_let_go_after_it_went_off_keeps_its_id_and_words(self):
        sid = self.schedule({"text": "Once only", "at": "2026-11-03T10:05"})[1]["id"]
        self.later(5 * MINUTE)
        self.tick()
        self.claim()
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done.")[0], 200)
        answered = self.history()["events"][0]
        self.assertEqual((answered["event"], answered["id"], answered["kind"], answered["text"], answered["reminder"]),
                         ("answered", sid, "once", "Once only", {"id": sid, "text": "Once only"}))

    def test_a_reply_that_answered_no_reminder_records_none(self):
        self.page("POST", "/send", "box=m1", b"Start on this")
        self.claim()
        self.schedule({"text": "Mid-work", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        went_off = [("set", "", "opus"), ("fired", "on time", "board"), ("ended", "ran out", "board")]
        self.assertEqual(self.events(), went_off)
        # it went off after the claim, so the reply answers the person's words alone
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Started.")[0], 200)
        self.assertEqual(self.events(), went_off)
        # the next claim hands it over, and the reply to that one answers it
        self.answer()
        self.assertEqual(self.events(), went_off + [("answered", "", "claude")])

    def test_a_reply_whose_save_fails_records_nothing(self):
        self.schedule({"text": "Careful", "at": "2026-11-03T10:05"})
        self.later(5 * MINUTE)
        self.tick()
        self.claim()
        with mock.patch.object(S, "_durable_fsync", side_effect=OSError(5, "disk")):
            self.assertNotEqual(self.agent("POST", "/reply", "box=m1", b"Done.")[0], 200)
        self.assertNotIn("answered", [event for event, _, _ in self.events()])


class Changes(Base):
    def test_each_change_with_the_agent_that_asked(self):
        sid = self.schedule({"text": "Old words", "every": "day at 9:00 AM"})[1]["id"]
        self.agent("POST", "/schedule/edit", f"id={sid}&box=m1&agent=sonnet", json.dumps({"text": "New words"}).encode())
        self.agent("POST", "/schedule/pause", f"id={sid}&box=m1&agent=sonnet")
        self.agent("POST", "/schedule/pause", f"id={sid}&box=m1&agent=sonnet")   # already paused: nothing new
        self.agent("POST", "/schedule/resume", f"id={sid}&box=m1")
        self.now = ts.local(2026, 11, 4, 9, 0)
        self.tick()
        status, said = self.agent("POST", "/schedule/snooze", f"id={sid}&box=m1&agent=haiku",
                                  json.dumps({"for": "2 hours"}).encode())
        self.assertEqual(status, 200, said)
        self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1&agent=opus")
        self.assertEqual(self.events(), [
            ("set", "", "opus"), ("changed", "edited", "sonnet"), ("changed", "paused", "sonnet"),
            ("changed", "resumed", "agent"), ("fired", "on time", "board"), ("changed", "snoozed", "haiku"),
            ("ended", "cancelled", "opus")])
        events = list(reversed(self.history()["events"]))
        edited = events[1]
        self.assertEqual((edited["text"], edited["details"]["fields"], edited["details"]["before"]["text"]),
                         ("New words", ["text"], "Old words"))
        self.assertTrue(events[2]["reminder"]["paused"])
        self.assertEqual(events[5]["details"]["snooze"]["at"], "2026-11-04T11:00:00-07:00")
        self.assertEqual(events[6]["reminder"]["text"], "New words")


class FollowUps(Base):
    def follow(self, box="m1", after="m2"):
        status, said = self.schedule({"text": "Start the dots build", "after": after, "latest": "2026-11-10T17:00"},
                                     box=box)
        self.assertEqual(status, 200, said)
        return said["id"]

    def test_done_goes_off_and_ends_with_the_event_that_came(self):
        sid = self.follow()
        self.later(HOUR)
        self.assertEqual(self.page("POST", "/done", "box=m2&v=1")[0], 200)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board"),
                                         ("ended", "event came", "board")])
        fired = self.history()["events"][1]
        self.assertEqual((fired["kind"], fired["id"], fired["details"]["followUp"], fired["details"]["on"],
                          fired["details"]["event"]["data"]["how"], fired["reminder"]["card"]),
                         ("on", sid, "event", "card.done", "moved", "m2"))

    def test_an_edit_is_an_event_with_its_fields_and_the_rule_as_it_was(self):
        sid = self.follow()
        status, said = self.agent("POST", "/rule/edit", f"id={sid}&box=m1&agent=sonnet",
                                  json.dumps({"text": "Start the other build", "latest": None}).encode())
        self.assertEqual((status, said["edited"]), (200, True), said)
        self.assertEqual(self.events(), [("set", "", "opus"), ("changed", "edited", "sonnet")])
        edited = self.history()["events"][0]
        self.assertEqual((edited["kind"], edited["id"], edited["text"], edited["details"]["fields"]),
                         ("on", sid, "Start the other build", ["latest", "text"]))
        self.assertEqual((edited["details"]["before"]["text"], edited["details"]["before"]["latest"]),
                         ("Start the dots build", "2026-11-10T17:00:00-07:00"))
        self.assertNotIn("latest", edited["reminder"])
        self.assertEqual(self.agent("GET", "/rules/history", "box=m1")[1]["events"][0]["outcome"], "edited")

    def test_the_work_done_mark_makes_no_history(self):
        self.follow()
        self.agent("POST", "/work-done", "box=m2&agent=codex")
        self.assertEqual(self.events(), [("set", "", "opus")])

    def test_past_its_latest_time_it_says_it_waits_and_goes_on(self):
        self.follow()
        self.now = ts.local(2026, 11, 10, 17, 0)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board")])
        self.assertEqual(self.history()["events"][0]["details"]["followUp"], "late")

    def test_the_card_it_waits_on_deleted_ends_it(self):
        self.follow(after="m2")
        status, said = self.page("POST", "/close", "box=m2")      # an empty card is removed for good
        self.assertEqual((status, said["action"]), (200, "deleted"))
        self.tick()
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board"),
                                         ("ended", "awaited card deleted", "board")])


class Deleted(Base):
    def test_a_card_deleted_for_good_ends_the_reminders_on_it(self):
        self.schedule({"text": "Gone", "every": "1 hour"}, box="m2")
        with S._lock:
            S._bin_box(S._box("m2"))
            S._save()
        with S._lock:
            self.assertEqual(S._bin_expire(time.time() + S.BIN_KEEP + 60), ["m2"])
            S._save()
        self.assertEqual(self.events("box=m2"), [("set", "", "opus"), ("ended", "card deleted", "board")])

    def test_a_card_deleted_for_good_by_the_pages_can_ends_the_reminders_on_it(self):
        self.schedule({"text": "Gone", "every": "1 hour"}, box="m2")
        self.assertEqual(self.page("POST", "/bin", "box=m2")[0], 200)
        self.assertEqual(self.agent("POST", "/bin/delete", "box=m2")[0], 403, "an agent cannot")
        self.assertEqual(self.events("box=m2"), [("set", "", "opus")])
        self.assertEqual(self.page("POST", "/bin/delete", "box=m2")[0], 200)
        self.assertEqual(self.events("box=m2"), [("set", "", "opus"), ("ended", "card deleted", "board")])


class Save(Base):
    def test_a_save_that_fails_records_nothing(self):
        self.schedule({"text": "Careful", "every": "1 hour"})
        self.later(HOUR)
        with mock.patch.object(S, "_durable_fsync", side_effect=OSError(5, "disk")):
            self.assertEqual(self.tick(), 0)
        self.assertEqual(self.events(), [("set", "", "opus")])
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.events(), [("set", "", "opus"), ("fired", "on time", "board")])

    def test_a_history_that_cannot_be_written_never_fails_the_save(self):
        with mock.patch.object(S.board_db, "record", side_effect=OSError(28, "No space left on device")):
            status, said = self.schedule({"text": "Still set", "every": "1 hour"})
        self.assertEqual(status, 200, said)
        self.assertEqual([r["text"] for r in self.listed()], ["Still set"])
        lines = [json.loads(line) for f in ts.LOGS.glob("server-*.log") for line in f.read_text().splitlines()]
        self.assertIn("historyfail", [l.get("kind") for l in lines])
        self.assertNotIn("Still set", "".join(f.read_text() for f in ts.LOGS.glob("server-*.log")))


class Route(Base):
    def test_box_project_one_reminder_and_pages(self):
        a = self.schedule({"text": "a", "every": "1 hour"})[1]["id"]
        b = self.schedule({"text": "b", "every": "2 hours"})[1]["id"]
        self.schedule({"text": "c", "every": "1 hour"}, box="m2")
        self.schedule({"text": "d", "every": "1 hour"}, box="m3")
        self.assertEqual([e["text"] for e in self.history()["events"]], ["b", "a"])
        self.assertEqual([e["text"] for e in self.history("project=facilitator")["events"]], ["c", "b", "a"])
        self.assertEqual([e["text"] for e in self.history("project=demo")["events"]], ["d"])
        self.assertEqual([e["id"] for e in self.history(f"box=m1&id={a}")["events"]], [a])
        first = self.history("project=facilitator&limit=2")
        self.assertEqual(([e["text"] for e in first["events"]], first["more"]), (["c", "b"], True))
        rest = self.history(f"project=facilitator&limit=2&before={first['before']}")
        self.assertEqual(([e["text"] for e in rest["events"]], rest["more"], rest["before"]), (["a"], False, None))
        self.assertEqual(self.history("box=m99")["events"], [])
        self.assertNotEqual(a, b)

    def test_refusals_in_words(self):
        for query, word in (("", "name the card"), ("box=m1&project=facilitator", "name the card"),
                            ("project=nobody", "unknown project"), ("box=m1&limit=0", "limit"),
                            ("box=m1&limit=501", "limit"), ("box=m1&limit=x", "limit"),
                            ("box=m1&before=x", "before")):
            with self.subTest(query=query):
                status, said = self.agent("GET", "/schedules/history", query)
                self.assertEqual(status, 400, said)
                self.assertIn(word, said["error"])
        self.assertEqual(self.page("GET", "/schedules/history", "box=m1")[0], 403)

    def test_a_board_with_no_history_yet_answers_none(self):
        self.assertFalse(S._history_path().exists())
        self.assertEqual(self.history(), {"ok": True, "box": "m1", "events": [], "more": False, "before": None})


class Door(ts.Lanes):
    def test_a_servers_agent_reads_its_own_lanes_history_alone(self):
        self.schedule({"text": "mine", "every": "1 hour"}, box="m3")
        self.schedule({"text": "theirs", "every": "1 hour"}, box="m1")
        status, said = self.door("GET", "/schedules/history", "project=demo")
        self.assertEqual((status, [e["text"] for e in said["events"]]), (200, ["mine"]))
        status, said = self.door("GET", "/schedules/history", "box=m3")
        self.assertEqual((status, [e["text"] for e in said["events"]]), (200, ["mine"]))
        self.assertEqual(self.door("GET", "/schedules/history", "project=facilitator")[0], 403)
        self.assertEqual(self.door("GET", "/schedules/history", "box=m1")[0], 403)
        # a card no longer kept answers only what the lane's own events say
        status, said = self.door("GET", "/schedules/history", "box=m99")
        self.assertEqual((status, said["events"]), (200, []))
        self.assertIn(("GET", "/schedules/history"), ts.operator_link.AGENT_ROUTES)


class Backfill(Base):
    # a method, not a class list: ts.local reads the clock zone, which setUp sets to
    # the board's zone; at import it would be the machine's (UTC on the CI runner)
    @staticmethod
    def old_posts():
        return [
            # a once reminder that went off, late, before the history: its end follows
            ("m1", ts.local(2026, 10, 1, 9, 5), "Reminder r1, due Thu Oct 1, 9:00 AM MST, posted 5 minutes late. "
                                                 "It does not repeat.", "Call the bank"),
            # a repeat that went off twice, the second time after skipping and missing
            ("m2", ts.local(2026, 10, 2, 9, 0), "Reminder r2, due Fri Oct 2, 9:00 AM MST. Repeats every day at "
                                                 "9:00 AM, next Sat Oct 3, 9:00 AM MST.", "Water the plants"),
            ("m2", ts.local(2026, 10, 5, 9, 0), "Reminder r2, due Mon Oct 5, 9:00 AM MST, skipped twice while its last "
                                                 "message waited for an answer, missed once while the board was off. "
                                                 "Repeats every day at 9:00 AM; that was the last time.", "Water the plants"),
            # a follow-up that went off on the work done
            ("m3", ts.local(2026, 10, 6, 12, 0), 'Follow-up r3: the work on "Second card" was marked done '
                                                  'Tue Oct 6, 12:00 PM MST.', "Start the dots build"),
        ]

    def write_old(self):
        rows = [{"ts": 1.0, "kind": "user", "box": "m1", "text": "the person's own words"},
                {"ts": 2.0, "kind": "user", "box": "m1", "text": "Reminder r9 sent by hand", "by": "agent",
                 "agent": "voice"}]
        rows += [{"ts": at, "kind": "user", "box": box, "text": line + "\n\n" + words, "by": "agent",
                  "agent": "reminder"} for box, at, line, words in self.old_posts()]
        with S.TRANSCRIPT_PATH.open("a") as f:
            f.write("".join(json.dumps(r) + "\n" for r in rows))

    def start(self):
        with S._lock:
            S._history_start()

    def test_old_posts_and_the_reminders_on_the_cards_become_events_once(self):
        self.write_old()
        live = self.schedule({"text": "Still to come", "every": "day at 9:00 AM"}, box="m2")[1]["id"]
        self.agent("POST", "/schedule/pause", f"id={live}&box=m2")
        # an older board had no history file: the live events above went nowhere
        if S._history_conn is not None:
            S._history_conn[1].close()
            S._history_conn = None
        for name in ("board.sqlite", "board.sqlite-wal", "board.sqlite-shm"):
            (self.dir / name).unlink(missing_ok=True)
        self.start()
        got = [(e["event"], e["outcome"], e["id"], e["box"], e["lane"], e["text"], e["source"])
               for e in reversed(self.history("project=facilitator&limit=500")["events"])]
        self.assertEqual(got, [
            ("fired", "late", "r1", "m1", "facilitator", "Call the bank", "backfill"),
            ("ended", "ran out", "r1", "m1", "facilitator", "Call the bank", "backfill"),
            ("fired", "on time", "r2", "m2", "facilitator", "Water the plants", "backfill"),
            ("fired", "skipped", "r2", "m2", "facilitator", "Water the plants", "backfill"),
            ("fired", "missed", "r2", "m2", "facilitator", "Water the plants", "backfill"),
            ("fired", "on time", "r2", "m2", "facilitator", "Water the plants", "backfill"),
            ("ended", "ran out", "r2", "m2", "facilitator", "Water the plants", "backfill"),
            ("set", "", live, "m2", "facilitator", "Still to come", "backfill"),
            ("changed", "paused", live, "m2", "facilitator", "Still to come", "backfill"),
        ])
        demo = self.history("project=demo")["events"]
        self.assertEqual([(e["event"], e["outcome"], e["details"].get("followUp")) for e in reversed(demo)],
                         [("fired", "on time", "done"), ("ended", "work done", None)])
        late = self.history("box=m1")["events"][1]
        self.assertEqual((late["at"], late["details"]["late"], late["reminder"]),
                         ("2026-10-01T09:05:00-07:00", "5 minutes", {"id": "r1", "text": "Call the bank"}))
        counts = {e["outcome"]: e["details"].get("count") for e in self.history("box=m2&limit=500")["events"]}
        self.assertEqual((counts["skipped"], counts["missed"]), (2, 1))
        total = len(self.rows())
        # again, and after a restart: nothing more
        self.start()
        S._state = {}
        S._load()
        self.start()
        self.assertEqual(len(self.rows()), total)
        # and what happens from here is kept as it happens
        self.agent("POST", "/schedule/resume", f"id={live}&box=m2")
        self.assertEqual(self.events(f"box=m2&id={live}")[-1], ("changed", "resumed", "agent"))

    def test_a_reminder_already_kept_is_not_set_again(self):
        sid = self.schedule({"text": "Kept live", "every": "1 hour"})[1]["id"]
        self.start()
        self.assertEqual(self.events(f"box=m1&id={sid}"), [("set", "", "opus")])

    def test_a_board_with_nothing_before_marks_it_done_all_the_same(self):
        self.start()
        self.assertEqual(self.rows(), [])
        db = S._history_db()
        self.assertEqual(json.loads(S.board_db.get_meta(db, "backfill"))["events"], 0)


class File(Base):
    def test_the_file_is_this_accounts_alone(self):
        self.schedule({"text": "x", "every": "1 hour"})
        path = S._history_path()
        self.assertEqual(path, self.dir / "board.sqlite")
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        for name in ("board.sqlite", "board.sqlite-wal", "board.sqlite-shm"):
            self.assertIn(name, S.PRIVATE_FILES)
        db = S._history_db()
        self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "wal")
        self.assertEqual(db.execute("PRAGMA user_version").fetchone()[0], len(S.board_db.STEPS))


if __name__ == "__main__":
    unittest.main()
