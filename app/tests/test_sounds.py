"""A sound when a card's work is done (server.py: POST /sound, POST /work-done,
and the card turning to the person's turn), driven through the board's own
application on the board tests/test_schedules.py sets up: m1 and m2 on the
facilitator lane, m3 on demo's.

  set       a request is kept on its card and answered; no level is gentle; a
            different level changes the one kept (its made time stays); the
            same again is the one kept and saves nothing; off takes it away
  refused   a page, no card, a card not on the board and a level it does not
            know each answer in words
  rings     a mark while the lane holds the card rings at the reply, once; a
            mark under a live working flag with a reply posted under it rings
            when the flag drops; a mark when the done note is already the
            person's turn rings at once; a mark while the person's own words
            wait rings at the answer; no mark means no ring at the reply
  once      a second mark or reply rings nothing more, and a reply on a card
            with no sound changes nothing
  readings  /props, /links/all, /state and the phone's card carry sound and
            rang, and the transcript keeps a row of kind sound for each event
  restart   the request and the ring are read back from the file
  lanes     a server's agent asks for one on its own lane's cards only

    python3 -m unittest tests/test_sounds.py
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
operator_link = ts.operator_link


class Base(ts.Base):
    def sound(self, box="m1", level=None, who="opus"):
        more = "" if level is None else f"&level={level}"
        return self.agent("POST", "/sound", f"box={box}&agent={who}{more}")

    def mark(self, box="m1", who="opus"):
        return self.agent("POST", "/work-done", f"box={box}&agent={who}")

    def send(self, box="m1", words=b"Start on this"):
        self.assertEqual(self.page("POST", "/send", f"box={box}", words)[0], 200)

    def take(self, box="m1"):
        """The facilitator lane's agent takes the card: its claim is held,
        nothing posted yet. The lane is the board's default, so the call
        names no lane key."""
        status, got = self.wait("timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, box), got)
        self.assertEqual(self.agent("POST", "/ack", f"token={got['ack']}")[0], 200)

    def reply(self, box="m1", words=b"Done."):
        status, said = self.agent("POST", "/reply", f"box={box}", words)
        self.assertEqual(status, 200, said)

    def card(self, box="m1"):
        return S._box(box)

    def waiting(self, box="m1"):
        return S._sound_waiting(self.card(box))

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


class Set(Base):
    def test_a_request_is_kept_and_answered(self):
        status, said = self.sound(level="attention")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["box"], said["added"]), (True, "m1", True))
        self.assertEqual(said["sound"], {"level": "attention", "by": "opus", "made": said["sound"]["made"],
                                         "marked": None})
        self.assertEqual(self.saved_card()["sound"]["level"], "attention")
        self.assertNotIn("sound", self.saved_card("m2"))

    def test_no_level_is_gentle(self):
        self.assertEqual(self.sound()[1]["sound"]["level"], "gentle")

    def test_who_set_it_is_the_name_given_or_the_lanes_agent(self):
        S._agent_names["facilitator"] = "claude-opus-5.5"
        self.assertEqual(self.sound(box="m2", who="codex")[1]["sound"]["by"], "codex")
        status, said = self.agent("POST", "/sound", "box=m1")
        self.assertEqual((status, said["sound"]["by"]), (200, "claude-opus-5.5"))

    def test_a_different_level_changes_the_one_kept(self):
        first = self.sound(level="gentle")[1]["sound"]
        self.later(60)
        status, said = self.sound(level="urgent")
        self.assertEqual((status, said["added"], said["sound"]["level"]), (200, True, "urgent"))
        self.assertEqual(said["sound"]["made"], first["made"])
        self.assertEqual(self.waiting()["level"], "urgent")
        self.assertEqual([r["event"] for r in self.rows()], ["set", "changed"])

    def test_a_change_after_the_mark_keeps_the_mark(self):
        self.send()
        self.sound(level="gentle")
        self.mark()
        marked = self.waiting()["marked"]
        self.assertEqual(self.sound(level="attention")[1]["sound"]["marked"], marked)
        self.assertEqual(self.waiting()["marked"], marked)

    def test_the_same_request_again_is_the_one_kept(self):
        self.sound(level="attention")
        with mock.patch.object(S, "_save", wraps=S._save) as save:
            status, said = self.sound(level="attention")
        self.assertEqual((status, said["added"]), (200, False))
        self.assertEqual(said["sound"]["level"], "attention")
        save.assert_not_called()
        self.assertEqual([r["event"] for r in self.rows()], ["set"])

    def test_off_takes_it_away(self):
        self.sound(level="urgent")
        status, said = self.sound(level="off")
        self.assertEqual((status, said), (200, {"ok": True, "box": "m1", "sound": None, "removed": True}))
        self.assertIsNone(self.waiting())
        self.assertNotIn("sound", self.saved_card())
        status, said = self.sound(level="off")
        self.assertEqual((status, said["removed"]), (200, False))
        self.assertEqual([r["event"] for r in self.rows()], ["set", "off"])

    def test_a_card_is_asked_for_by_itself_and_one_card_does_not_hold_anothers(self):
        self.sound(box="m2", level="urgent")
        self.assertIsNone(self.waiting("m1"))
        self.assertEqual(self.waiting("m2")["level"], "urgent")


class Refused(Base):
    def test_a_page_is_refused(self):
        status, said = self.page("POST", "/sound", "box=m1&level=gentle")
        self.assertEqual((status, said["error"]), (403, S.AGENT_ONLY))
        self.assertIsNone(self.waiting())

    def test_no_card_named(self):
        status, said = self.agent("POST", "/sound", "level=gentle&agent=opus")
        self.assertEqual((status, said["error"]), (400, "name the card: box=ID"))

    def test_a_card_not_on_the_board(self):
        status, said = self.sound(box="m99")
        self.assertEqual((status, said["error"]), (400, "no card m99 on the board"))

    def test_a_level_it_does_not_know(self):
        for level in ("loud", "none", "3"):
            status, said = self.sound(level=level)
            self.assertEqual((status, said["error"]),
                             (400, "level is gentle, attention or urgent, or off to take the sound away"), level)
        self.assertIsNone(self.waiting())
        self.assertEqual(self.rows(), [])


class Rings(Base):
    def test_a_mark_while_the_lane_holds_the_card_rings_at_the_reply_once(self):
        self.send()
        self.sound(level="attention")
        self.take()
        status, said = self.mark()
        self.assertEqual((status, said["sound"]), (200, {"level": "attention", "rang": False}))
        self.assertIsNone(self.rang())
        self.assertIsNotNone(S._sound_waiting(self.card())["marked"])
        self.assertEqual(S._sound_reading(self.card()), {"sound": {"level": "attention", "marked": True}})
        self.reply()
        rang = self.rang()
        self.assertEqual((rang["level"], rang["at"]), ("attention", self.card()["turn_ts"]))
        self.assertIsNone(self.waiting())
        self.assertNotIn("sound", self.card())
        self.assertEqual(S._sound_reading(self.card()), {"rang": {"level": "attention", "at": rang["at"]}})
        self.assertEqual([(r["event"], r.get("level")) for r in self.rows()],
                         [("set", "attention"), ("rang", "attention")])

    def test_a_mark_under_a_live_flag_with_a_reply_under_it_rings_when_the_flag_drops(self):
        self.send()
        self.sound(level="urgent")
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=1&agent=opus")[0], 200)
        self.take()
        self.assertEqual(self.mark()[1]["sound"], {"level": "urgent", "rang": False})
        self.reply()
        self.assertIsNone(self.rang(), "the reply is held while the flag is up")
        self.assertEqual(self.waiting()["level"], "urgent")
        self.assertEqual(self.card()["state"], "deferred")
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=0&agent=opus")[0], 200)
        self.assertEqual(self.rang()["level"], "urgent")
        self.assertIsNone(self.waiting())

    def test_a_mark_when_the_done_note_is_already_the_persons_turn_rings_at_once(self):
        self.send()
        self.take()
        self.reply()
        self.sound(level="gentle")
        status, said = self.mark()
        self.assertEqual((status, said["sound"]), (200, {"level": "gentle", "rang": True}))
        self.assertEqual(self.rang()["level"], "gentle")
        self.assertIsNone(self.waiting())
        self.assertEqual([r["event"] for r in self.rows()], ["set", "rang"])

    def test_a_mark_on_a_card_that_is_the_persons_with_no_message_at_all_rings_at_once(self):
        self.sound()
        self.assertEqual(self.mark()[1]["sound"], {"level": "gentle", "rang": True})
        self.assertEqual(self.rang()["level"], "gentle")

    def test_a_mark_while_the_persons_own_words_wait_rings_at_the_answer(self):
        self.sound(level="attention")
        self.send(words=b"One more thing")
        self.assertEqual(self.mark()[1]["sound"], {"level": "attention", "rang": False})
        self.assertIsNone(self.rang())
        self.take()
        self.assertIsNone(self.rang(), "taking the card is not the answer")
        self.reply()
        self.assertEqual(self.rang()["level"], "attention")

    def test_a_mark_while_a_flag_is_up_and_nothing_replied_waits_for_the_reply(self):
        self.sound(level="gentle")
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=1&agent=opus")[0], 200)
        self.assertEqual(self.mark()[1]["sound"], {"level": "gentle", "rang": False})
        self.assertIsNone(self.rang())
        self.assertEqual(self.agent("POST", "/working", "box=m1&v=0&agent=opus")[0], 200)
        self.assertIsNone(self.rang(), "dropping the flag with no reply held turns nothing")
        self.send()
        self.take()
        self.reply()
        self.assertEqual(self.rang()["level"], "gentle")

    def test_no_mark_means_no_ring_at_the_reply(self):
        self.send()
        self.sound(level="urgent")
        self.take()
        self.reply()
        self.assertIsNone(self.rang())
        self.assertEqual(self.waiting()["level"], "urgent")
        self.assertEqual(S._sound_reading(self.card()), {"sound": {"level": "urgent", "marked": False}})
        # the work is marked done later, with the turn already the person's: it rings then
        self.assertEqual(self.mark()[1]["sound"], {"level": "urgent", "rang": True})

    def test_a_second_mark_or_reply_rings_nothing_more(self):
        self.send()
        self.sound(level="attention")
        self.take()
        self.mark()
        self.reply()
        rang = dict(self.rang())
        status, said = self.mark()
        self.assertEqual((status, said["sound"]), (200, None))
        self.send(words=b"And again")
        self.take()
        self.reply(words=b"Again.")
        self.mark()
        self.assertEqual(self.rang(), rang)
        self.assertEqual([r["event"] for r in self.rows()], ["set", "rang"])

    def test_asking_again_after_a_ring_is_a_new_request(self):
        self.sound(level="gentle")
        self.mark()
        first = dict(self.rang())
        self.later(30)
        status, said = self.sound(level="urgent")
        self.assertEqual((status, said["added"], said["sound"]["marked"]), (200, True, None))
        self.assertEqual(self.rang(), first, "the last ring is kept until the next one")
        self.mark()
        self.assertEqual(self.rang()["level"], "urgent")

    def test_a_reply_with_no_sound_changes_nothing(self):
        self.send()
        self.take()
        self.reply()
        card = self.card()
        for field in ("sound", "rang"):
            self.assertNotIn(field, card)
        self.assertEqual(S._sound_reading(card), {})
        self.assertEqual(self.mark()[1]["sound"], None)
        self.assertEqual(self.rows(), [])

    def test_a_sound_marked_then_taken_away_does_not_ring(self):
        self.send()
        self.sound(level="urgent")
        self.take()
        self.mark()
        self.sound(level="off")
        self.reply()
        self.assertIsNone(self.rang())
        self.assertEqual([r["event"] for r in self.rows()], ["set", "off"])

    def test_a_damaged_request_is_none_and_rings_nothing(self):
        self.card()["sound"] = {"level": "booming", "made": 1.0, "marked": 2.0}
        self.assertIsNone(self.waiting())
        self.assertFalse(S._sound_ring(self.card(), 5.0))
        self.card()["sound"] = {"level": "gentle", "made": "yesterday"}
        self.assertIsNone(self.waiting())
        self.card()["rang"] = {"level": "gentle", "at": None}
        self.assertIsNone(self.rang())
        self.assertEqual(S._sound_reading(self.card()), {})


class Readings(Base):
    def setUp(self):
        super().setUp()
        self.send()
        self.sound(level="attention")
        self.take()
        self.mark()

    def test_props_carries_the_request_then_the_ring(self):
        status, props = self.agent("GET", "/props", "box=m1")
        self.assertEqual(status, 200, props)
        self.assertEqual(props["sound"]["level"], "attention")
        self.assertEqual((props["sound"]["by"], props["sound"]["marked"] is not None), ("opus", True))
        self.assertIsNone(props["rang"])
        self.reply()
        props = self.agent("GET", "/props", "box=m1")[1]
        self.assertIsNone(props["sound"])
        self.assertEqual(props["rang"], {"level": "attention", "at": self.card()["turn_ts"]})
        self.assertEqual(self.agent("GET", "/props", "box=m2")[1]["rang"], None)

    def test_links_all_carries_them_on_the_cards_it_lists(self):
        self.assertEqual(self.agent("POST", "/link", "from=m1&to=m2&agent=opus")[0], 200)
        row = next(c for c in self.agent("GET", "/links/all")[1]["cards"] if c["id"] == "m1")
        self.assertEqual((row["sound"]["level"], row["rang"]), ("attention", None))
        self.reply()
        row = next(c for c in self.agent("GET", "/links/all")[1]["cards"] if c["id"] == "m1")
        self.assertEqual((row["sound"], row["rang"]["level"]), (None, "attention"))

    def test_the_boards_and_the_phones_readings_carry_them(self):
        def readings():
            state = self.page("GET", "/state")[1]
            phone = asyncio.run(ts.ask(self.app, "GET", "/m/state", "", b"", ts.PAGE_READ,
                                       server=("127.0.0.1", S.BRIDGE_PORT)))[1]
            return [next(b for b in r["boxes"] if b["id"] == "m1") for r in (state, phone)] + [
                S._phone_box(self.card())]
        for card in readings():
            self.assertEqual(card["sound"], {"level": "attention", "marked": True})
            self.assertNotIn("rang", card)
        self.reply()
        for card in readings():
            self.assertEqual(card["rang"], {"level": "attention", "at": self.card()["turn_ts"]})
            self.assertNotIn("sound", card)
        # a card with neither carries neither field
        for card in (next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m2"),
                     S._phone_box(self.card("m2"))):
            self.assertNotIn("sound", card)
            self.assertNotIn("rang", card)

    def test_the_readings_carry_the_level_and_whether_marked_and_nothing_more(self):
        card = next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m1")
        self.assertEqual(sorted(card["sound"]), ["level", "marked"])
        self.reply()
        card = next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m1")
        self.assertEqual(sorted(card["rang"]), ["at", "level"])

    def test_a_lean_reading_brings_the_card_when_it_rings(self):
        def read(path, query):
            if path == "/state":
                return self.page("GET", path, query)[1]
            return asyncio.run(ts.ask(self.app, "GET", path, query, b"", ts.PAGE_READ, server=("127.0.0.1", S.BRIDGE_PORT)))[1]
        held = {path: read(path, "since=") for path in ("/state", "/m/state")}
        self.reply()
        for path, first in held.items():
            lean = read(path, f"since={first['rev']}&delta={first['epoch']}")
            cards = {b["id"]: b for b in lean["boxes"]}
            self.assertEqual(list(cards), ["m1"], path)
            self.assertEqual(cards["m1"]["rang"]["level"], "attention", path)
            self.assertNotIn("sound", cards["m1"], path)

    def test_a_card_with_a_request_is_not_an_empty_card(self):
        self.assertIn("sound", S._DISCARD_KEEPS)


class Restart(Base):
    def test_the_request_and_the_ring_are_read_back(self):
        self.send()
        self.sound(level="urgent")
        self.take()
        self.mark()
        waiting = dict(self.waiting())
        S._state = {}
        S._load()
        self.assertEqual(self.waiting(), waiting)
        self.assertIsNone(self.rang())
        self.reply()
        rang = dict(self.rang())
        S._state = {}
        S._load()
        self.assertEqual(self.rang(), rang)
        self.assertIsNone(self.waiting())
        self.assertEqual(self.saved_card()["rang"], rang)


class Lanes(Base):
    def setUp(self):
        super().setUp()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        server_key = operator_link.new_key()
        operator_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(server_key)}])
        S._remote = operator_link.Remote(remote_dir, ts.ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    door = ts.Lanes.door

    def test_a_servers_agent_asks_for_a_sound_on_its_own_lanes_cards_only(self):
        status, said = self.door("POST", "/sound", "box=m3&level=attention&agent=claude")
        self.assertEqual((status, said["sound"]["level"]), (200, "attention"), said)
        self.assertEqual(self.waiting("m3")["level"], "attention")
        for box in ("m1", "m2", "nope"):
            self.assertEqual(self.door("POST", "/sound", f"box={box}&level=urgent")[0], 403, box)
            self.assertEqual(self.door("POST", "/sound", f"box={box}&level=off")[0], 403, box)
        self.assertEqual(self.door("POST", "/sound", "box=m3&box=m1")[0], 403)
        self.assertEqual(self.door("POST", "/sound", "level=gentle")[0], 403)
        self.assertIsNone(self.waiting("m1"))
        self.assertEqual(self.door("POST", "/sound", "box=m3&level=off")[0], 200)
        self.assertIsNone(self.waiting("m3"))

    def test_the_routes_are_on_both_tables(self):
        self.assertIn("/sound", S.LANE_ROUTES)
        self.assertIn(("POST", "/sound"), operator_link.AGENT_ROUTES)

    def test_the_lane_is_heard_when_its_agent_asks(self):
        S._lane_heard.pop("demo", None)
        self.door("POST", "/sound", "box=m3")
        self.assertIn("demo", S._lane_heard)

    def test_a_servers_agent_marks_its_card_and_it_rings(self):
        self.door("POST", "/sound", "box=m3&level=urgent&agent=claude")
        status, said = self.door("POST", "/work-done", "box=m3&agent=claude")
        self.assertEqual((status, said["sound"]), (200, {"level": "urgent", "rang": True}), said)
        self.assertEqual(self.rang("m3")["level"], "urgent")


if __name__ == "__main__":
    unittest.main()
