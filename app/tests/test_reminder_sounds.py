"""A sound when a reminder goes off (server.py: the "sound" field of POST
/schedule and POST /schedule/edit, the reminder's post carrying it, and the
card turning to the person's turn when the reply to that post lands), driven
through the board's own application on the board tests/test_schedules.py sets
up: m1 and m2 on the facilitator lane, m3 on demo's.

  set       a reminder or a repeat is kept with gentle, attention or urgent;
            null and off, and no sound at all, keep none; every listing and
            answer that shows the reminder shows it; the same request again
            with another sound changes the one kept and makes no second one
  refused   a level it does not know answers 400 in words and keeps nothing; a
            follow-up (a rule on card.done) may carry a sound as a reminder does
  edit      a sound is set, changed and taken away by an edit, alone or with
            other fields; a follow-up's (a rule's) is edited the same way
  post      the post a reminder makes carries its sound, a snoozed one too,
            and the agent's own reading of the post does not
  rings     the reply to the claim that handed the post over rings it, once, in
            place of the reply chime (rang {level, at}), at the turn; under a
            live flag it rings when the flag drops; a repeat rings for each of
            its answered posts; a note, a dismissal, a claim let go and a
            reminder with no sound ring nothing
  louder    the loudest of the posts answered together rings, once; a finish
            sound (a card.settled rule) at the turn a reminder's reply already
            rang for rings only if it is louder
  held      the person's own message sent under a live flag ends the held turn
            and the sound with it
  restart   the sound, and the one waiting for a turn, are read back from the
            file

    python3 -m unittest tests/test_reminder_sounds.py
"""

import asyncio
import json
import sys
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
LEVELS = ("gentle", "attention", "urgent")
# the query key that names a lane: owner= until the board renamed it project=
# (the board that did answers a call still saying owner= with _renamed_field_words)
LANE_KEY = "project" if hasattr(S, "_renamed_field_words") else "owner"


class Base(ts.Base):
    def once(self, sound="attention", text="Check the logs", box="m1", **more):
        """A reminder for five minutes from now, with a sound unless sound is
        None."""
        body = {"text": text, "at": self.iso(self.now + 5 * MINUTE), **more}
        if sound is not None:
            body["sound"] = sound
        status, said = self.schedule(body, box=box)
        self.assertEqual(status, 200, said)
        return said

    def go_off(self):
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 1)

    def take(self, box="m1"):
        """The facilitator lane's agent takes the card: its claim is held and
        nothing is posted yet."""
        status, got = self.wait("timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, box), got)
        self.assertEqual(self.agent("POST", "/ack", f"token={got['ack']}")[0], 200)
        return got

    def reply(self, box="m1", words=b"Done."):
        status, said = self.agent("POST", "/reply", f"box={box}", words)
        self.assertEqual(status, 200, said)

    def flag(self, up, box="m1"):
        self.assertEqual(self.agent("POST", "/working", f"box={box}&v={int(up)}&agent=opus")[0], 200)

    def card(self, box="m1"):
        return S._box(box)

    def rang(self, box="m1"):
        return S._sound_rang(self.card(box))

    def rows(self, box="m1"):
        """Each transcript row of kind sound on the card, oldest first."""
        out = []
        for line in S.TRANSCRIPT_PATH.read_text().splitlines():
            row = json.loads(line)
            if row.get("kind") == "sound" and row.get("box") == box:
                out.append(row)
        return out

    def edit(self, sid, body, box="m1"):
        return self.agent("POST", "/schedule/edit", f"id={sid}&box={box}&agent=opus", json.dumps(body).encode())

    def kept(self, box="m1"):
        return self.saved_card(box).get("schedules") or []


class Set(Base):
    def test_each_level_is_kept_and_shown(self):
        for level in LEVELS:
            said = self.once(sound=level, text=f"Words for {level}")
            self.assertEqual((said["added"], said["sound"]), (True, level))
        self.assertEqual([k["sound"] for k in self.kept()], list(LEVELS))
        self.assertEqual([r["sound"] for r in self.listed()], list(LEVELS))

    def test_a_repeat_carries_one_too(self):
        said = self.schedule({"text": "Look at the logs", "every": "3 days", "sound": "urgent"})[1]
        self.assertEqual((said["added"], said["sound"]), (True, "urgent"))
        self.assertTrue(said["every"].startswith("3 days"))
        self.assertEqual(self.listed()[0]["sound"], "urgent")
        self.assertEqual(self.kept()[0]["sound"], "urgent")

    def test_the_level_is_read_whatever_its_case_or_spacing(self):
        self.assertEqual(self.once(sound=" Urgent ")["sound"], "urgent")
        self.assertEqual(self.kept()[0]["sound"], "urgent")

    def test_the_lanes_listing_shows_it(self):
        self.once(sound="gentle", text="One")
        self.once(sound=None, text="Two")
        # the facilitator lane is the board's default, so the call names no lane key
        status, said = self.agent("GET", "/schedules/all", "")
        self.assertEqual(status, 200, said)
        by_text = {r["text"]: r for r in said["schedules"]}
        self.assertEqual(by_text["One"]["sound"], "gentle")
        self.assertNotIn("sound", by_text["Two"])

    def test_no_sound_is_none_and_no_key_anywhere(self):
        said = self.once(sound=None)
        self.assertNotIn("sound", said)
        self.assertNotIn("sound", self.listed()[0])
        self.assertNotIn("sound", self.kept()[0])

    def test_null_and_off_keep_none(self):
        for text, sound in (("a", None), ("b", "off"), ("c", "OFF")):
            status, said = self.schedule({"text": text, "at": "2026-11-03T10:05", "sound": sound})
            self.assertEqual(status, 200, said)
            self.assertNotIn("sound", said)
        self.assertEqual([r.get("sound") for r in self.listed()], [None, None, None])
        self.assertTrue(all("sound" not in k for k in self.kept()))

    def test_the_history_record_of_the_set_shows_it(self):
        self.once(sound="attention")
        status, said = self.agent("GET", "/schedules/history", "box=m1")
        self.assertEqual(status, 200, said)
        self.assertEqual(said["events"][0]["reminder"]["sound"], "attention")

    def test_the_readings_carry_nothing_of_it(self):
        self.once(sound="urgent")
        card = next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m1")
        self.assertNotIn("sound", card)
        self.assertNotIn("sound_due", card)
        self.assertNotIn("sound", S._phone_box(self.card()))

    def test_the_same_request_again_with_another_sound_changes_the_one_kept(self):
        first = self.once(sound="gentle")
        again = self.once(sound="urgent")
        self.assertEqual((again["added"], again["id"], again["sound"]), (False, first["id"], "urgent"))
        self.assertEqual(len(self.listed()), 1)
        self.assertEqual(self.kept()[0]["sound"], "urgent")
        status, said = self.agent("GET", "/schedules/history", "box=m1")
        edited = [e for e in said["events"] if e["event"] == "changed"]
        self.assertEqual(len(edited), 1)
        self.assertEqual((edited[0]["outcome"], edited[0]["details"]["fields"]), ("edited", ["sound"]))
        self.assertEqual(edited[0]["details"]["before"]["sound"], "gentle")
        self.assertEqual(edited[0]["reminder"]["sound"], "urgent")

    def test_the_same_request_again_with_null_takes_the_sound_away(self):
        first = self.once(sound="attention")
        status, again = self.schedule({"text": "Check the logs", "at": self.iso(self.now + 5 * MINUTE), "sound": None})
        self.assertEqual((status, again["added"], again["id"]), (200, False, first["id"]))
        self.assertNotIn("sound", again)
        self.assertEqual(len(self.listed()), 1)
        self.assertNotIn("sound", self.kept()[0])

    def test_the_same_request_again_naming_no_sound_keeps_the_one_kept(self):
        first = self.once(sound="attention")
        again = self.once(sound=None)
        self.assertEqual((again["added"], again["id"], again["sound"]), (False, first["id"], "attention"))
        self.assertEqual(self.kept()[0]["sound"], "attention")

    def test_the_same_request_again_with_the_same_sound_saves_nothing_more(self):
        self.once(sound="attention")
        with mock.patch.object(S, "_save", wraps=S._save) as save:
            self.assertFalse(self.once(sound="attention")["added"])
            self.assertFalse(self.once(sound=None)["added"])
        save.assert_not_called()
        events = self.agent("GET", "/schedules/history", "box=m1")[1]["events"]
        self.assertEqual([e["event"] for e in events], ["set"])

    def test_another_sound_on_another_reminder_is_another_reminder(self):
        self.once(sound="gentle", text="One")
        self.once(sound="gentle", text="Two")
        self.assertEqual(len(self.listed()), 2)


class Refused(Base):
    def test_a_level_it_does_not_know(self):
        for sound in ("loud", "", "3", 3, True, False, ["urgent"], {"level": "urgent"}):
            status, said = self.schedule({"text": "x", "at": "2026-11-03T10:05", "sound": sound})
            self.assertEqual(
                (status, said["error"]),
                (400, "sound is gentle, attention or urgent, or null to take the sound away"), sound)
        self.assertEqual(self.listed(), [])
        self.assertEqual(self.kept(), [])

    def test_a_follow_up_carries_a_sound_as_a_rule_does_and_one_it_does_not_know_is_refused(self):
        status, said = self.schedule({"text": "x", "after": "m2", "latest": "2026-11-10T17:00", "sound": "bogus"})
        self.assertEqual(status, 400, said)
        self.assertEqual(said["error"], S.SCHEDULE_SOUND_WORDS)
        self.assertEqual(self.listed(), [])
        status, said = self.schedule({"text": "x", "after": "m2", "latest": "2026-11-10T17:00", "sound": "gentle"})
        self.assertEqual((status, said["sound"]), (200, "gentle"), said)
        self.assertEqual(self.kept()[0]["sound"], "gentle")

    def test_a_follow_up_set_without_one_is_as_it_was(self):
        status, said = self.schedule({"text": "x", "after": "m2", "latest": "2026-11-10T17:00"})
        self.assertEqual((status, said["added"]), (200, True))
        self.assertNotIn("sound", said)

    def test_an_edit_with_a_level_it_does_not_know(self):
        sid = self.once(sound="gentle")["id"]
        for sound in ("loud", "", 7, True):
            status, said = self.edit(sid, {"sound": sound})
            self.assertEqual(
                (status, said["error"]),
                (400, "sound is gentle, attention or urgent, or null to take the sound away"), sound)
        self.assertEqual(self.kept()[0]["sound"], "gentle")

    def test_an_edit_with_nothing_names_the_fields_including_sound(self):
        sid = self.once()["id"]
        status, said = self.edit(sid, {})
        self.assertEqual(status, 400)
        self.assertIn("sound", said["error"])


class Edit(Base):
    def test_a_sound_is_set_changed_and_taken_away(self):
        sid = self.once(sound=None)["id"]
        status, said = self.edit(sid, {"sound": "attention"})
        self.assertEqual((status, said["edited"], said["sound"]), (200, True, "attention"))
        self.assertEqual(self.kept()[0]["sound"], "attention")
        self.assertEqual(self.listed()[0]["sound"], "attention")
        status, said = self.edit(sid, {"sound": "urgent"})
        self.assertEqual((status, said["sound"]), (200, "urgent"))
        status, said = self.edit(sid, {"sound": None})
        self.assertEqual(status, 200, said)
        self.assertNotIn("sound", said)
        self.assertNotIn("sound", self.kept()[0])
        self.edit(sid, {"sound": "gentle"})
        self.assertEqual(self.edit(sid, {"sound": "off"})[0], 200)
        self.assertNotIn("sound", self.kept()[0])

    def test_an_edit_that_names_no_sound_leaves_it(self):
        sid = self.once(sound="urgent")["id"]
        status, said = self.edit(sid, {"text": "Check the logs twice"})
        self.assertEqual((status, said["sound"]), (200, "urgent"))
        self.assertEqual(self.kept()[0]["sound"], "urgent")
        status, said = self.edit(sid, {"at": "2026-11-03T11:00"})
        self.assertEqual((status, said["sound"]), (200, "urgent"))

    def test_a_sound_beside_other_fields_and_the_history_row(self):
        sid = self.once(sound=None)["id"]
        status, said = self.edit(sid, {"text": "New words", "sound": "gentle"})
        self.assertEqual((status, said["sound"]), (200, "gentle"))
        self.assertEqual((self.kept()[0]["text"], self.kept()[0]["sound"]), ("New words", "gentle"))
        said = self.agent("GET", "/schedules/history", "box=m1")[1]
        edited = [e for e in said["events"] if e["outcome"] == "edited"][0]
        self.assertEqual(edited["details"]["fields"], ["sound", "text"])

    def test_a_repeats_sound_is_edited_the_same_way(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour", "count": 5})[1]["id"]
        self.assertEqual(self.edit(sid, {"sound": "attention"})[0], 200)
        row = self.listed()[0]
        self.assertEqual((row["sound"], row["left"]), ("attention", 5))

    def test_a_follow_ups_sound_is_edited_as_a_rules_is(self):
        sid = self.schedule({"text": "x", "after": "m2", "latest": "2026-11-10T17:00"})[1]["id"]
        status, said = self.edit(sid, {"sound": "gentle"})
        self.assertEqual((status, said["sound"], said["edited"]), (200, "gentle", True), said)
        self.assertEqual(self.kept()[0]["sound"], "gentle")
        status, said = self.edit(sid, {"sound": None})
        self.assertEqual((status, "sound" in said), (200, False), said)
        self.assertNotIn("sound", self.kept()[0])

    def test_a_once_reminder_let_go_as_it_posts_has_nothing_to_edit_and_its_post_keeps_its_sound(self):
        sid = self.once(sound="attention")["id"]
        self.go_off()
        self.assertEqual(self.card()["reminder_pending"][0]["sound"], "attention")
        self.assertEqual(self.edit(sid, {"sound": "urgent"})[0], 404)
        self.assertEqual(self.card()["reminder_pending"][0]["sound"], "attention")


class Post(Base):
    def test_the_post_carries_the_sound(self):
        self.once(sound="urgent")
        self.go_off()
        post = self.card()["reminder_pending"][0]
        self.assertEqual(post["sound"], "urgent")
        self.assertEqual(self.saved_card()["reminder_pending"][0]["sound"], "urgent")

    def test_a_post_with_no_sound_carries_no_key(self):
        self.once(sound=None)
        self.go_off()
        self.assertNotIn("sound", self.card()["reminder_pending"][0])

    def test_the_agents_reading_of_the_post_does_not_carry_it(self):
        self.once(sound="urgent")
        self.go_off()
        status, got = self.wait("timeout=2&agent=claude")
        self.assertEqual(status, 200, got)
        self.assertNotIn("urgent", json.dumps(got["reminder_messages"]))
        self.assertNotIn("sound", json.dumps(got["reminder_messages"]))

    def test_a_post_waiting_on_the_card_changes_nothing_on_the_board_yet(self):
        self.once(sound="urgent")
        self.go_off()
        self.assertIsNone(self.rang())
        self.assertNotIn("sound_due", self.card())
        self.assertEqual(S._sound_reading(self.card()), {})

    def test_a_repeats_posts_each_carry_the_sound_it_has_then(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour", "sound": "gentle"})[1]["id"]
        self.later(HOUR)
        self.tick()
        self.answer()
        self.edit(sid, {"sound": "urgent"})
        self.later(HOUR)
        self.tick()
        self.assertEqual([m["sound"] for m in self.card()["reminder_pending"]], ["urgent"])

    def test_a_snoozed_post_goes_off_again_with_the_sound_still_carried(self):
        sid = self.schedule({"text": "Hourly", "every": "1 hour", "sound": "attention"})[1]["id"]
        self.later(HOUR)
        self.tick()
        status, said = self.agent("POST", "/schedule/snooze", f"id={sid}&box=m1&agent=opus",
                                  json.dumps({"for": "20 minutes"}).encode())
        self.assertEqual(status, 200, said)
        self.answer()
        self.assertIsNone(self.rang(), "the reply that says when it comes back rings nothing")
        self.assertNotIn("sound_due", self.card())
        self.later(20 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertEqual([m["sound"] for m in self.card()["reminder_pending"]], ["attention"])
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "attention", "it rings when it comes back and is answered")
        self.assertEqual([r["event"] for r in self.rows()], ["rang"])

    def test_a_snoozed_once_reminder_kept_again_for_the_snooze_carries_it_from_the_post(self):
        sid = self.once(sound="urgent")["id"]
        self.go_off()
        self.assertEqual(self.listed(), [], "a once reminder is let go as it posts")
        status, said = self.agent("POST", "/schedule/snooze", f"id={sid}&box=m1&agent=opus",
                                  json.dumps({"for": "30 minutes"}).encode())
        self.assertEqual(status, 200, said)
        self.assertEqual(self.kept()[0]["sound"], "urgent")
        self.assertEqual(self.listed()[0]["sound"], "urgent")
        self.answer()
        self.assertIsNone(self.rang(), "the reply that says when it comes back rings nothing")
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.assertEqual([m["sound"] for m in self.card()["reminder_pending"]], ["urgent"])
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "urgent")

    def test_a_follow_ups_post_with_no_sound_carries_none(self):
        self.schedule({"text": "Start the build", "after": "m2", "latest": "2026-11-10T17:00"})
        self.assertEqual(self.page("POST", "/done", "box=m2&v=1")[0], 200)
        self.assertEqual(self.tick(), 1)
        self.assertNotIn("sound", self.card()["reminder_pending"][0])
        self.take()
        self.reply()
        self.assertIsNone(self.rang())

    def test_a_follow_ups_post_with_a_sound_rings_at_the_reply(self):
        self.schedule({"text": "Start the build", "after": "m2", "latest": "2026-11-10T17:00", "sound": "urgent"})
        self.assertEqual(self.page("POST", "/done", "box=m2&v=1")[0], 200)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.card()["reminder_pending"][0]["sound"], "urgent")
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "urgent")


class Rings(Base):
    def test_the_reply_to_the_claim_rings_it_once_at_the_turn(self):
        self.once(sound="attention")
        self.go_off()
        self.take()
        self.assertIsNone(self.rang(), "taking the card is not the reply")
        self.reply()
        rang = self.rang()
        self.assertEqual((rang["level"], rang["at"]), ("attention", self.card()["turn_ts"]))
        self.assertNotIn("sound_due", self.card())
        self.assertEqual(S._sound_reading(self.card()), {"rang": {"level": "attention", "at": rang["at"]}})
        self.assertEqual([(r["event"], r["level"], r.get("why")) for r in self.rows()],
                         [("rang", "attention", "reminder")])
        self.assertEqual(self.card()["ball"], "you")

    def test_each_level_rings_as_itself(self):
        for level in LEVELS:
            self.once(sound=level, text=f"For {level}")
            self.go_off()
            self.take()
            self.reply()
            self.assertEqual(self.rang()["level"], level)

    def test_the_ring_is_in_every_reading_a_page_plays_from(self):
        self.once(sound="urgent")
        self.go_off()
        self.take()
        self.reply()
        state = self.page("GET", "/state")[1]
        phone = asyncio.run(ts.ask(self.app, "GET", "/m/state", "", b"", ts.PAGE_READ,
                                   server=("127.0.0.1", S.BRIDGE_PORT)))[1]
        for reading in (state, phone):
            card = next(b for b in reading["boxes"] if b["id"] == "m1")
            self.assertEqual(card["rang"], {"level": "urgent", "at": self.card()["turn_ts"]})
            self.assertNotIn("sound", card)
            self.assertNotIn("sound_due", card)
        self.assertEqual(S._phone_box(self.card())["rang"]["level"], "urgent")
        props = self.agent("GET", "/props", "box=m1")[1]
        self.assertEqual(props["rang"], {"level": "urgent", "at": self.card()["turn_ts"]})
        self.assertIsNone(props["sound"], "nothing asked of the card's own work")

    def test_a_reminder_with_no_sound_rings_nothing(self):
        self.once(sound=None)
        self.go_off()
        self.take()
        self.reply()
        self.assertIsNone(self.rang())
        self.assertNotIn("rang", self.card())
        self.assertEqual(self.rows(), [])
        self.assertEqual(S._sound_reading(self.card()), {})

    def test_a_reply_that_answers_no_reminder_rings_nothing(self):
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Start on this")[0], 200)
        self.take()
        self.reply()
        self.assertIsNone(self.rang())
        self.assertNotIn("sound_due", self.card())

    def test_it_rings_when_the_working_flag_drops_under_a_reply_already_posted(self):
        self.once(sound="urgent")
        self.go_off()
        self.flag(True)
        self.take()
        self.reply()
        self.assertIsNone(self.rang(), "the reply is held while the flag is up")
        self.assertEqual(self.card()["sound_due"], "urgent")
        self.assertEqual(self.card()["state"], "deferred")
        self.flag(False)
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertNotIn("sound_due", self.card())
        self.assertEqual([r["event"] for r in self.rows()], ["rang"])

    def test_it_rings_when_the_flag_runs_out_with_the_reply_held(self):
        self.once(sound="gentle")
        self.go_off()
        self.flag(True)
        self.take()
        self.reply()
        self.assertIsNone(self.rang())
        with S._lock:
            S._state["boxes"][0]["flag"] = False
            S._sweep()
        self.assertEqual(self.rang()["level"], "gentle")

    def test_a_note_rings_nothing_and_changes_nothing(self):
        self.once(sound="urgent")
        self.go_off()
        self.take()
        status, said = self.agent("POST", "/note", "box=m1", b"Working on it")
        self.assertEqual(status, 400, said)
        self.assertIsNone(self.rang())
        self.assertNotIn("sound_due", self.card())

    def test_a_dismissal_rings_nothing_and_the_sound_is_dropped_with_the_post(self):
        self.once(sound="urgent")
        self.go_off()
        self.take()
        status, said = self.agent("POST", "/dismiss", "box=m1")
        self.assertEqual((status, said["dropped"]), (200, 1))
        self.assertIsNone(self.rang())
        self.assertNotIn("sound_due", self.card())
        self.assertEqual(self.rows(), [])
        # a later reply answers nothing the dismissal left, so it rings nothing either
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Another thing")[0], 200)
        self.take()
        self.reply()
        self.assertIsNone(self.rang())

    def test_a_claim_let_go_unanswered_rings_nothing_and_the_reminder_is_not_answered(self):
        self.once(sound="urgent")
        self.go_off()
        self.take()
        status, said = self.agent("POST", "/release", "box=m1")
        self.assertEqual(status, 200, said)
        self.assertIsNone(self.rang())
        self.assertNotIn("sound_due", self.card())
        self.assertEqual(self.rows(), [])

    def test_a_reply_that_comes_without_the_claim_rings_nothing(self):
        self.once(sound="urgent")
        self.go_off()
        self.reply()
        self.assertIsNone(self.rang(), "no claim handed the post over, so this reply answers nothing of it")
        self.assertEqual([m["sound"] for m in self.card()["reminder_pending"]], ["urgent"])

    def test_it_rings_once_and_not_for_the_replies_after_it(self):
        self.once(sound="attention")
        self.go_off()
        self.take()
        self.reply()
        first = dict(self.rang())
        self.assertEqual(self.page("POST", "/send", "box=m1", b"One more thing")[0], 200)
        self.take()
        self.reply(words=b"Again.")
        self.assertEqual(self.rang(), first)
        self.assertEqual([r["event"] for r in self.rows()], ["rang"])

    def test_a_repeat_rings_again_for_each_post_that_is_answered(self):
        self.schedule({"text": "Hourly", "every": "1 hour", "sound": "gentle"})
        stamps = []
        for _ in range(3):
            self.later(HOUR)
            self.assertEqual(self.tick(), 1)
            self.take()
            self.reply()
            stamps.append(self.rang()["at"])
        self.assertEqual(stamps, sorted(set(stamps)))
        self.assertEqual([r["event"] for r in self.rows()], ["rang"] * 3)

    def test_a_repeat_post_that_is_skipped_rings_nothing(self):
        self.schedule({"text": "Hourly", "every": "1 hour", "sound": "gentle"})
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.later(HOUR)
        self.assertEqual(self.tick(), 0, "its last post is still waiting, so this time is skipped")
        self.assertIsNone(self.rang())
        self.assertEqual(self.rows(), [])

    def test_a_card_that_was_done_comes_back_and_rings_at_the_reply(self):
        self.once(sound="attention")
        self.assertEqual(self.page("POST", "/done", "box=m1")[0], 200)
        self.go_off()
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "attention")
        self.assertFalse(self.card()["done"], "the reply brought the card back to Doing")

    def test_a_reminder_on_another_lanes_card_rings_at_that_cards_reply(self):
        self.once(sound="urgent", box="m3", text="For demo")
        self.go_off()
        status, got = self.wait(f"{LANE_KEY}=demo&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, "m3"), got)
        self.assertEqual(self.agent("POST", "/ack", f"{LANE_KEY}=demo&token={got['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/reply", "box=m3", b"Done.")[0], 200)
        self.assertEqual(self.rang("m3")["level"], "urgent")
        self.assertIsNone(self.rang("m1"))


class Louder(Base):
    def test_the_loudest_of_the_posts_answered_together_rings_once(self):
        self.once(sound="gentle", text="Soft")
        self.once(sound="urgent", text="Loud")
        self.once(sound=None, text="Quiet")
        self.once(sound="attention", text="Middle")
        self.later(5 * MINUTE)
        self.assertEqual(self.tick(), 4)
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertEqual([(r["event"], r["level"]) for r in self.rows()], [("rang", "urgent")])

    RUN = "9f2c4e1a7b3d5f60"

    def live(self, cards=(), turns=(), *facts):
        """The operator's list for the lane, with the facts it tells in the same call: (what, state, card[, how])."""
        events = []
        for fact in facts:
            self.n = getattr(self, "n", 0) + 1
            what, state, card, *how = fact
            events.append({"n": self.n, "card": card, "what": what, "state": state, **({"how": how[0]} if how else {})})
        self.seq = getattr(self, "seq", 0) + 1
        body = {"run": self.RUN, "seq": self.seq, "cards": list(cards), "turns": list(turns), "events": events}
        status, said = self.agent("POST", "/live-work", "project=facilitator", json.dumps(body).encode())
        self.assertEqual(status, 200, said)

    def reminder_turn(self):
        """The turn that answers a reminder's post, as the operator tells it, up to its end."""
        self.live()
        self.take()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.reply()
        self.live((), (), ("turn", "ended", "m1"))

    def test_a_finish_sound_no_louder_than_the_ring_the_reminders_reply_made_adds_none(self):
        S._live_work.clear()
        self.assertEqual(self.agent("POST", "/sound", "box=m1&level=gentle&agent=opus")[0], 200)
        self.once(sound="urgent")
        self.go_off()
        self.reminder_turn()
        self.assertEqual(self.tick(), 1, "the settled rule went off")
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertNotIn("sound_due", self.card())
        self.assertEqual([(r["event"], r.get("level")) for r in self.rows()],
                         [("set", "gentle"), ("rang", "urgent")], "one ring served both")
        S._live_work.clear()

    def test_a_louder_finish_sound_rings_after_the_reminders_and_the_last_ring_is_the_louder(self):
        S._live_work.clear()
        self.assertEqual(self.agent("POST", "/sound", "box=m1&level=urgent&agent=opus")[0], 200)
        self.once(sound="gentle")
        self.go_off()
        self.reminder_turn()
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertEqual([r.get("level") for r in self.rows() if r["event"] == "rang"], ["gentle", "urgent"])
        S._live_work.clear()

    def test_the_finish_sound_alone_rings_at_the_turns_end(self):
        S._live_work.clear()
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Start on this")[0], 200)
        self.assertEqual(self.agent("POST", "/sound", "box=m1&level=attention&agent=opus")[0], 200)
        self.reminder_turn()
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.rang()["level"], "attention")
        self.assertEqual([(r["event"], r.get("level"), r.get("why")) for r in self.rows()],
                         [("set", "attention", None), ("rang", "attention", "reminder")])
        S._live_work.clear()

    def test_the_ring_function_with_nothing_due_changes_nothing(self):
        card = self.card()
        self.assertFalse(S._sound_ring(card, 5.0))
        self.assertNotIn("rang", card)
        card["sound_due"] = "booming"
        self.assertFalse(S._sound_ring(card, 5.0))
        self.assertNotIn("sound_due", card, "a damaged one is spent too")
        self.assertNotIn("rang", card)
        self.assertEqual(S._sound_louder(None, "gentle", "loud", "attention"), "attention")
        self.assertIsNone(S._sound_louder(None, "loud", 3))


class Held(Base):
    def test_the_persons_message_under_a_live_flag_ends_the_held_turn_and_the_sound(self):
        self.once(sound="urgent")
        self.go_off()
        self.flag(True)
        self.take()
        self.reply()
        self.assertEqual(self.card()["sound_due"], "urgent")
        self.assertEqual(self.page("POST", "/send", "box=m1", b"Wait, one more thing")[0], 200)
        self.assertNotIn("sound_due", self.card())
        self.flag(False)
        self.assertIsNone(self.rang(), "the held reply's turn died with the message")

    def test_replies_under_one_flag_keep_the_loudest_sound(self):
        self.once(sound="gentle", text="Soft")
        self.go_off()
        self.flag(True)
        self.take()
        self.reply(words=b"Working.")
        self.assertEqual(self.card()["sound_due"], "gentle")
        self.once(sound="attention", text="Middle", at="2026-11-03T10:30")
        self.later(30 * MINUTE)
        self.assertEqual(self.tick(), 1)
        self.take()
        self.reply(words=b"Still working.")
        self.assertEqual(self.card()["sound_due"], "attention")
        self.flag(False)
        self.assertEqual(self.rang()["level"], "attention")
        self.assertEqual([r["event"] for r in self.rows()], ["rang"])


class Restart(Base):
    def test_the_sound_on_the_reminder_and_on_its_post_are_read_back(self):
        self.schedule({"text": "Hourly", "every": "1 hour", "sound": "urgent"})
        S._state = {}
        S._load()
        self.assertEqual(self.listed()[0]["sound"], "urgent")
        self.later(HOUR)
        self.tick()
        S._state = {}
        S._load()
        self.assertEqual(self.card()["reminder_pending"][0]["sound"], "urgent")
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "urgent")

    def test_the_sound_waiting_for_a_turn_and_then_the_ring_are_read_back(self):
        self.once(sound="attention")
        self.go_off()
        self.flag(True)
        self.take()
        self.reply()
        self.assertEqual(self.saved_card()["sound_due"], "attention")
        S._state = {}
        S._load()
        self.assertEqual(self.card()["sound_due"], "attention")
        self.flag(False)
        rang = dict(self.rang())
        self.assertEqual(rang["level"], "attention")
        self.assertNotIn("sound_due", self.saved_card())
        S._state = {}
        S._load()
        self.assertEqual(self.rang(), rang)


if __name__ == "__main__":
    unittest.main()
