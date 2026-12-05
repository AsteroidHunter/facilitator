"""A sound when a card's work is done (server.py: POST /sound, and the card turning to the person's turn), driven
through the board's own application on the board tests/test_schedules.py sets up: m1 and m2 on the facilitator
lane, m3 on demo's. A finish sound is a rule now, {"on": "card.settled", "do": "sound"} on the card (see events
and rules, and tests/test_rules.py for the engine): it rings, once, when work on the card has stopped and the
agent's reply has made it the person's turn, as the operator's lists tell the board (POST /live-work). POST
/sound is its alias; the agent's /work-done mark arms nothing.

  set       a request is kept on its card as that rule and answered; no level is gentle; a different level
            changes the one kept (its made time stays); the same again is the one kept and saves nothing;
            off takes it away
  refused   a page, no card, a card not on the board and a level it does not know each answer in words
  rings     it rings once, at the reply, when the turn ends with nothing running; a reply under a worker's
            green rings when the worker's end hands the turn over; a stopped or cut off worker, a turn
            with no reply and a card that is not the person's turn ring nothing; /work-done rings nothing
  once      a second settle rings nothing more, and a reply on a card with no sound changes nothing
  readings  /props, /links/all, /state and the phone's card carry sound and rang, and the transcript keeps a
            row of kind sound for each event
  restart   the rule and the ring are read back from the file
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
RUN = "9f2c4e1a7b3d5f60"


class Base(ts.Base):
    def setUp(self):
        super().setUp()
        S._live_work.clear()
        S._settled_ts.clear()
        S._unsettled.clear()
        self.seq, self.n = 0, 0

    def tearDown(self):
        S._live_work.clear()
        super().tearDown()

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

    def live(self, cards=(), turns=(), *facts):
        """The operator's list for the lane, with the facts it tells in the same call: each fact is (what, state,
        card[, how])."""
        events = []
        for fact in facts:
            self.n += 1
            what, state, card, *how = fact
            events.append({"n": self.n, "card": card, "what": what, "state": state, **({"how": how[0]} if how else {})})
        self.seq += 1
        body = {"run": RUN, "seq": self.seq, "cards": list(cards), "turns": list(turns), "events": events}
        status, said = self.agent("POST", "/live-work", "project=facilitator", json.dumps(body).encode())
        self.assertEqual(status, 200, said)

    def turn(self, box="m1", reply=True):
        """A turn on the card as the operator tells it: it starts, the agent answers it and it ends."""
        self.take(box)
        self.live((), (box,), ("turn", "started", box))
        if reply:
            self.reply(box)
        self.live((), (), ("turn", "ended", box))

    def card(self, box="m1"):
        return S._box(box)

    def waiting(self, box="m1"):
        return S._sound_rule(self.card(box))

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

    def settle(self):
        """The board's look at the rules that are ready."""
        return self.tick()


class Set(Base):
    def test_a_request_is_kept_as_a_rule_and_answered(self):
        status, said = self.sound(level="attention")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["box"], said["added"]), (True, "m1", True))
        self.assertEqual(said["sound"], {"level": "attention", "by": "opus", "made": said["sound"]["made"],
                                         "marked": None, "rule": said["sound"]["rule"]})
        [rule] = self.saved_card()["schedules"]
        self.assertEqual((rule["kind"], rule["on"], rule["do"], rule["sound"], rule["card"]),
                         ("on", "card.settled", "sound", "attention", "m1"))
        self.assertNotIn("sound", self.saved_card())
        self.assertNotIn("schedules", self.saved_card("m2"))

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
        self.assertEqual((said["sound"]["made"], said["sound"]["rule"]), (first["made"], first["rule"]))
        self.assertEqual(len(self.card()["schedules"]), 1)
        self.assertEqual(S._sched_sound(self.waiting()), "urgent")
        self.assertEqual([r["event"] for r in self.rows()], ["set", "changed"])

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
        self.assertNotIn("schedules", self.saved_card())
        status, said = self.sound(level="off")
        self.assertEqual((status, said["removed"]), (200, False))
        self.assertEqual([r["event"] for r in self.rows()], ["set", "off"])

    def test_a_card_is_asked_for_by_itself_and_one_card_does_not_hold_anothers(self):
        self.sound(box="m2", level="urgent")
        self.assertIsNone(self.waiting("m1"))
        self.assertEqual(S._sched_sound(self.waiting("m2")), "urgent")

    def test_a_sound_rule_of_another_kind_is_not_the_cards_finish_sound(self):
        self.agent("POST", "/rule", "box=m1&agent=opus", json.dumps(
            {"on": "card.renamed", "card": "m2", "do": "sound", "sound": "urgent"}).encode())
        self.assertIsNone(self.waiting())
        self.assertEqual(self.sound(level="gentle")[1]["added"], True)
        self.assertEqual(len(self.card()["schedules"]), 2)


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
    def test_it_rings_at_the_reply_once_the_turn_ends_with_nothing_running(self):
        self.send()
        self.sound(level="attention")
        self.live()                                     # the lane's first list
        self.take()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.reply()
        self.assertIsNone(self.rang(), "the turn has not ended: no ring at the reply")
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.card()["schedules"][0]["ready"]["why"], "event")
        self.assertEqual(self.settle(), 1)
        rang = self.rang()
        self.assertEqual(rang["level"], "attention")
        self.assertIsNone(self.waiting(), "a once rule is let go after it rings")
        self.assertEqual(S._sound_reading(self.card()), {"rang": {"level": "attention", "at": rang["at"]}})
        self.assertEqual([(r["event"], r.get("level")) for r in self.rows()],
                         [("set", "attention"), ("rang", "attention")])

    def test_a_reply_under_a_workers_green_rings_when_the_workers_end_hands_the_turn_over(self):
        self.send()
        self.sound(level="urgent")
        self.live()
        self.take()
        self.live(("m1",), ("m1",), ("turn", "started", "m1"), ("worker", "started", "m1"))
        self.reply()
        self.assertEqual(self.card()["state"], "deferred", "the reply lands under the green")
        self.live(("m1",), (), ("turn", "ended", "m1"))
        self.assertEqual(self.settle(), 0)
        self.assertIsNone(self.rang(), "the worker still runs")
        self.live((), (), ("worker", "ended", "m1", "finished"))
        self.assertEqual(self.settle(), 1)
        self.assertEqual(self.rang()["level"], "urgent")

    def test_a_card_that_already_is_the_persons_turn_waits_for_its_next_answer(self):
        self.send()
        self.live()
        self.turn()
        self.sound(level="gentle")
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.settle(), 0)
        self.assertIsNone(self.rang(), "a turn with no new answer settles nothing")
        self.send(words=b"One more")
        self.turn()
        self.assertEqual(self.settle(), 1)
        self.assertEqual(self.rang()["level"], "gentle")

    def test_a_stopped_or_cut_off_worker_a_turn_with_no_reply_and_the_work_done_mark_ring_nothing(self):
        self.send()
        self.sound(level="attention")
        self.live()
        self.take()
        self.live(("m1",), ("m1",), ("turn", "started", "m1"), ("worker", "started", "m1"))
        self.assertEqual(self.mark()[1]["ignored"], True)
        self.live((), ("m1",), ("worker", "ended", "m1", "stopped"))
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.settle(), 0)
        self.assertIsNone(self.rang(), "a turn that ended with no reply and a worker stopped")
        self.assertEqual(S._sched_sound(self.waiting()), "attention", "the rule waits for the next answer")

    def test_a_second_settle_rings_nothing_more_and_a_reply_with_no_sound_changes_nothing(self):
        self.send()
        self.sound(level="attention")
        self.live()
        self.turn()
        self.assertEqual(self.settle(), 1)
        rang = dict(self.rang())
        self.send(words=b"And again")
        self.turn()
        self.assertEqual(self.settle(), 0)
        self.assertEqual(self.rang(), rang)
        self.assertEqual([r["event"] for r in self.rows()], ["set", "rang"])
        card = self.card("m2")
        for field in ("sound", "rang", "schedules"):
            self.assertNotIn(field, card)
        self.assertEqual(S._sound_reading(card), {})

    def test_asking_again_after_a_ring_is_a_new_request(self):
        self.send()
        self.sound(level="gentle")
        self.live()
        self.turn()
        self.settle()
        first = dict(self.rang())
        self.later(30)
        status, said = self.sound(level="urgent")
        self.assertEqual((status, said["added"], said["sound"]["marked"]), (200, True, None))
        self.assertEqual(self.rang(), first, "the last ring is kept until the next one")
        self.send(words=b"More")
        self.turn()
        self.settle()
        self.assertEqual(self.rang()["level"], "urgent")

    def test_a_sound_taken_away_before_the_turn_ends_does_not_ring(self):
        self.send()
        self.sound(level="urgent")
        self.live()
        self.take()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.reply()
        self.sound(level="off")
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.settle(), 0)
        self.assertIsNone(self.rang())
        self.assertEqual([r["event"] for r in self.rows()], ["set", "off"])

    def test_a_damaged_request_is_none_and_rings_nothing(self):
        self.card()["sound_due"] = "booming"
        self.assertFalse(S._sound_ring(self.card(), 5.0))
        self.card()["schedules"] = [{"id": "r1", "kind": "on", "on": "card.settled", "do": "sound", "text": "",
                                     "card": "m1", "sound": "booming", "next": 1.0}]
        self.assertIsNone(self.waiting())
        self.card()["rang"] = {"level": "gentle", "at": None}
        self.assertIsNone(self.rang())
        self.assertEqual(S._sound_reading(self.card()), {})


class Readings(Base):
    def setUp(self):
        super().setUp()
        self.send()
        self.sound(level="attention")
        self.live()
        self.take()
        self.live((), ("m1",), ("turn", "started", "m1"))
        self.reply()

    def ring(self):
        self.live((), (), ("turn", "ended", "m1"))
        self.assertEqual(self.settle(), 1)

    def test_props_carries_the_request_then_the_ring(self):
        status, props = self.agent("GET", "/props", "box=m1")
        self.assertEqual(status, 200, props)
        self.assertEqual(props["sound"]["level"], "attention")
        self.assertEqual((props["sound"]["by"], props["sound"]["marked"]), ("opus", None))
        self.assertIsNone(props["rang"])
        self.ring()
        props = self.agent("GET", "/props", "box=m1")[1]
        self.assertIsNone(props["sound"])
        self.assertEqual(props["rang"], {"level": "attention", "at": self.rang()["at"]})
        self.assertEqual(self.agent("GET", "/props", "box=m2")[1]["rang"], None)

    def test_links_all_carries_them_on_the_cards_it_lists(self):
        self.assertEqual(self.agent("POST", "/link", "from=m1&to=m2&agent=opus")[0], 200)
        row = next(c for c in self.agent("GET", "/links/all")[1]["cards"] if c["id"] == "m1")
        self.assertEqual((row["sound"]["level"], row["rang"]), ("attention", None))
        self.ring()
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
        self.ring()
        for card in readings():
            self.assertEqual(card["rang"], {"level": "attention", "at": self.rang()["at"]})
            self.assertNotIn("sound", card)
        # a card with neither carries neither field
        for card in (next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m2"),
                     S._phone_box(self.card("m2"))):
            self.assertNotIn("sound", card)
            self.assertNotIn("rang", card)

    def test_the_readings_carry_the_level_and_whether_marked_and_nothing_more(self):
        card = next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m1")
        self.assertEqual(sorted(card["sound"]), ["level", "marked"])
        self.ring()
        card = next(b for b in self.page("GET", "/state")[1]["boxes"] if b["id"] == "m1")
        self.assertEqual(sorted(card["rang"]), ["at", "level"])

    def test_a_lean_reading_brings_the_card_when_it_rings(self):
        def read(path, query):
            if path == "/state":
                return self.page("GET", path, query)[1]
            return asyncio.run(ts.ask(self.app, "GET", path, query, b"", ts.PAGE_READ, server=("127.0.0.1", S.BRIDGE_PORT)))[1]
        held = {path: read(path, "since=") for path in ("/state", "/m/state")}
        self.ring()
        for path, first in held.items():
            lean = read(path, f"since={first['rev']}&delta={first['epoch']}")
            cards = {b["id"]: b for b in lean["boxes"]}
            self.assertEqual(list(cards), ["m1"], path)
            self.assertEqual(cards["m1"]["rang"]["level"], "attention", path)
            self.assertNotIn("sound", cards["m1"], path)

    def test_a_card_with_a_request_is_not_an_empty_card(self):
        self.assertIn("schedules", S._DISCARD_KEEPS)


class Restart(Base):
    def test_the_rule_and_the_ring_are_read_back(self):
        self.send()
        self.sound(level="urgent")
        self.live()
        waiting = json.loads(json.dumps(self.waiting()))
        S._state = {}
        S._load()
        self.assertEqual(self.waiting(), waiting)
        self.assertIsNone(self.rang())
        S._live_work.clear()
        self.seq = 0
        self.live()
        self.turn()
        self.assertEqual(self.settle(), 1)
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
        self.assertEqual(S._sched_sound(self.waiting("m3")), "attention")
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

    def test_a_servers_agents_mark_rings_nothing(self):
        self.door("POST", "/sound", "box=m3&level=urgent&agent=claude")
        status, said = self.door("POST", "/work-done", "box=m3&agent=claude")
        self.assertEqual((status, said["ignored"]), (200, True), said)
        self.assertIsNone(self.rang("m3"))


if __name__ == "__main__":
    unittest.main()
