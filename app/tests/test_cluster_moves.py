"""A top card's cluster moves with it (server.py: "cluster moves", _cluster_riders,
_cluster_follow). The cards drawn under a top card go with it to Docked, Deferred
and Done, by any hand and any route, still nested, each with exactly the top
card's stamp for the section; a card moved on its own keeps a stamp of its own and
never re-attaches. In-process, as test_nest_cards.py is: server.py is loaded,
never run.

  move      /dock, /park, /done and /close on a top card with two nested cards
            move all three; the riders carry the top card's stamp exactly, their
            rows carry cluster, the answer lists nested
  done      Done keeps each rider's join and drops its settled mark, held mark,
            pin and ready-to-test corner; the top card's own join above ends
  reattach  a card docked on its own earlier stays in Docked when the cluster is
            docked and brought back
  back      every way back to Doing brings the cluster
  own       a rider moved on its own leaves its cluster and is not moved again
  second    a second level does not move
  events    a person's close makes card.done for a rider with no branch, an
            agent's done makes none, card.moved for every card
  green     an agent's held move moves the riders when it is made, a green rider
            moves at once on a person's press, a rider's pending move lets go
  migrate   a cluster in Done keeps its joins through _migrate
  bin       binning a top card moves nothing else, a restore makes it whole
  empty     /close on an empty top card with riders goes to Done
  props     /props parent and children for a rider in Done, /nest apart by the
            drawing rule, other projects and q never move

    python3 -B -m unittest tests/test_cluster_moves.py
"""

import json
import sys
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
try:
    from tests import test_nest_cards as nc
except ImportError:
    sys.path.insert(0, str(HERE))
    import test_nest_cards as nc

S = nc.S


class Cluster(nc.Base):
    def setUp(self):
        super().setUp()
        self.seen = []
        real = S._rules_match

        def spy():
            self.seen.extend(json.loads(json.dumps(S._events_due)))
            real()
        self.spy = mock.patch.object(S, "_rules_match", spy)
        self.spy.start()
        # m101 is the top card; m102 and m103 hang under it
        self.assertEqual(self.nest("m102", "m101")[0], 200)
        self.assertEqual(self.nest("m103", "m101")[0], 200)

    def tearDown(self):
        self.spy.stop()
        super().tearDown()

    def stamps(self, field, *ids):
        return [S._box(b).get(field) for b in ids]

    def where(self, *ids):
        with S._lock:
            return [S._section_name(S._box(b)) for b in ids]

    def drawn(self, bid):
        with S._lock:
            p = S._drawn_under(S._box(bid))
        return p["id"] if p else None

    def go(self, route, bid, v="1", caller=None):
        return (caller or self.page)("POST", route, f"box={bid}&v={v}")

    def cluster_rows(self, kind):
        return {r["box"]: r["cluster"] for r in self.rows(kind) if r.get("cluster")}

    def together(self, section_field):
        a, b, c = self.stamps(section_field, "m101", "m102", "m103")
        self.assertTrue(a and a == b == c, (a, b, c))


class Moves(Cluster):
    def test_dock_park_done_and_close_move_the_cluster(self):
        for route, kind, field, name in (("/dock", "dock", "docked_ts", "docked"),
                                         ("/park", "park", "parked_ts", "deferred")):
            with self.subTest(route):
                status, said = self.go(route, "m101")
                self.assertEqual((status, said["ok"], said["nested"]), (200, True, ["m102", "m103"]), said)
                self.assertEqual(self.where("m101", "m102", "m103"), [name] * 3)
                self.together(field)
                self.assertEqual(self.cluster_rows(kind), {"m102": "m101", "m103": "m101"})
                self.assertEqual([self.drawn(b) for b in ("m102", "m103")], ["m101", "m101"])
                status, said = self.go(route, "m101", "0")
                self.assertEqual(said["nested"], ["m102", "m103"])
                self.assertEqual(self.where("m101", "m102", "m103"), ["doing"] * 3)
                self.assertEqual(self.stamps(field, "m102"), [None])
        status, said = self.mac("POST", "/done", "box=m101&v=1")
        self.assertEqual((status, said["nested"]), (200, ["m102", "m103"]), said)
        self.assertEqual(self.where("m101", "m102", "m103"), ["done"] * 3)
        self.together("done_ts")
        self.assertEqual(self.cluster_rows("done"), {"m102": "m101", "m103": "m101"})
        self.assertEqual(self.go("/done", "m101", "0", self.mac)[1]["nested"], ["m102", "m103"])
        status, said = self.page("POST", "/close", "box=m101")
        self.assertEqual((status, said["action"], said["nested"]), (200, "done", ["m102", "m103"]), said)
        self.together("done_ts")
        self.assertEqual(self.where("m101", "m102", "m103"), ["done"] * 3)

    def test_an_answer_with_no_riders_reads_as_before(self):
        status, said = self.go("/dock", "m104")
        self.assertEqual(status, 200)
        self.assertNotIn("nested", said)

    def test_done_keeps_the_join_and_drops_the_marks(self):
        for bid in ("m102", "m103"):
            box = S._box(bid)
            box["settled"] = {"ts": 1.0, "agent": "opus", "was": "yours"}
            box["settle_after"] = {"ts": 1.0}
            box["pinned_ts"] = 5.0
            box["testing"] = True
        self.go("/done", "m101")
        for bid in ("m102", "m103"):
            box = S._box(bid)
            self.assertTrue(box["done"])
            for gone in ("settled", "settle_after", "pinned_ts"):
                self.assertNotIn(gone, box)
            self.assertFalse(box["testing"])
            self.assertEqual(self.parent(bid), "m101")
        # and the whole cluster comes back nested
        self.go("/done", "m101", "0")
        self.assertEqual([self.drawn(b) for b in ("m102", "m103")], ["m101", "m101"])

    def test_settled_marks_stay_through_docked_and_deferred(self):
        S._box("m102")["settled"] = {"ts": 1.0, "agent": "opus", "was": "yours"}
        self.go("/dock", "m101")
        self.assertIn("settled", S._box("m102"))
        self.go("/dock", "m101", "0")
        self.assertIn("settled", S._box("m102"))

    def test_the_top_cards_own_join_above_ends_on_done(self):
        # m104 hangs under m111 alone (no riders): Done ends its join as before
        self.assertEqual(self.nest("m104", "m111")[0], 200)
        self.go("/done", "m104")
        self.assertIsNone(self.parent("m104"))


class NoReattach(Cluster):
    def test_a_card_docked_on_its_own_stays_when_the_cluster_moves(self):
        self.go("/dock", "m102")
        self.assertEqual(self.where("m102"), ["docked"])
        self.assertIsNone(self.drawn("m102"))
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m103"])
        # the same section, but its own stamp: not part of the cluster
        self.assertNotEqual(self.stamps("docked_ts", "m101"), self.stamps("docked_ts", "m102"))
        self.assertIsNone(self.drawn("m102"))
        self.assertEqual(self.drawn("m103"), "m101")
        status, said = self.go("/dock", "m101", "0")
        self.assertEqual(said["nested"], ["m103"])
        self.assertEqual(self.where("m101", "m102", "m103"), ["doing", "docked", "doing"])

    def test_a_card_moved_on_its_own_to_doing_is_not_moved_again(self):
        self.go("/dock", "m101")
        self.go("/dock", "m102", "0")
        self.assertEqual(self.where("m101", "m102", "m103"), ["docked", "doing", "docked"])
        self.go("/dock", "m101", "0")
        self.assertEqual(self.where("m101", "m102", "m103"), ["doing"] * 3)
        self.assertEqual(self.drawn("m102"), "m101")

    def test_a_rider_moved_on_its_own_leaves_its_cluster(self):
        self.go("/park", "m102")
        self.assertEqual(self.where("m101", "m102", "m103"), ["doing", "deferred", "doing"])
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m103"])
        self.assertEqual(self.where("m102"), ["deferred"])


class Back(Cluster):
    def filed(self):
        self.go("/dock", "m101")
        self.assertEqual(self.where("m101", "m102", "m103"), ["docked"] * 3)

    def back(self):
        self.assertEqual(self.where("m101", "m102", "m103"), ["doing"] * 3)
        self.assertEqual([self.drawn(b) for b in ("m102", "m103")], ["m101", "m101"])

    def test_the_agents_doing(self):
        self.filed()
        status, said = self.mac("POST", "/doing", "box=m101")
        self.assertEqual((status, said["nested"]), (200, ["m102", "m103"]), said)
        self.back()

    def test_a_reply_with_doing(self):
        self.filed()
        self.assertEqual(self.mac("POST", "/reply", "box=m101&agent=opus&doing=1", "here you are")[0], 200)
        self.back()

    def test_a_working_flag_lights_the_top_card(self):
        self.filed()
        self.assertEqual(self.mac("POST", "/working", "box=m101&v=1")[0], 200)
        self.back()

    def test_a_message_without_stay(self):
        self.filed()
        self.assertEqual(self.page("POST", "/send", "box=m101", "back")[0], 200)
        self.back()

    def test_a_message_with_stay_leaves_the_cluster(self):
        self.filed()
        self.assertEqual(self.page("POST", "/send", "box=m101&stay=1", "filed after")[0], 200)
        self.assertEqual(self.where("m101", "m102", "m103"), ["docked"] * 3)

    def test_done_and_deferred_come_back_through_the_undo_routes(self):
        self.go("/park", "m101")
        self.go("/park", "m101", "0")
        self.back()
        self.go("/done", "m101")
        self.go("/done", "m101", "0")
        self.back()

    def test_a_reminders_claim_brings_the_cluster(self):
        self.filed()
        box = S._box("m101")
        with S._lock:
            box["reminder_pending"] = [{"ts": time.time(), "text": "again"}]
            S._state["ack"]["facilitator"] = {"box": "m101", "doing": True}
            S._state["busy"]["facilitator"] = "m101"
            S._to_doing(box)
        self.back()


class SecondLevel(Cluster):
    def test_a_second_level_does_not_move(self):
        # m104 asks about m102, which hangs under m101: drawn as an ordinary card
        with S._lock:
            S._add_link(S._box("m104"), "m102", "opus", time.time())
            S._ask_link(S._box("m104"), "m102", time.time(), "opus", log=False)
        self.assertIsNone(self.drawn("m104"))
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m102", "m103"])
        self.assertEqual(self.where("m104"), ["doing"])


class Events(Cluster):
    def test_a_persons_close_makes_card_done_for_a_rider_without_a_branch(self):
        branchy = {"m103"}
        with mock.patch.object(S, "_git_has_branch", lambda card: card["id"] in branchy):
            self.page("POST", "/close", "box=m101")
        done = sorted(e["subject"] for e in self.seen if e["type"] == "card.done")
        moved = sorted(e["subject"] for e in self.seen if e["type"] == "card.moved")
        self.assertEqual(done, ["m101", "m102"])
        self.assertEqual(moved, ["m101", "m102", "m103"])

    def test_an_agents_done_makes_no_card_done(self):
        self.mac("POST", "/done", "box=m101&v=1")
        self.assertEqual([e for e in self.seen if e["type"] == "card.done"], [])
        self.assertEqual(sorted(e["subject"] for e in self.seen if e["type"] == "card.moved"),
                         ["m101", "m102", "m103"])


class Green(Cluster):
    def green(self, bid):
        with S._lock:
            S._box(bid)["flag"] = True
            S._box(bid)["flag_ts"] = time.time()
        self.assertTrue(S._green_now(S._box(bid)))

    def test_an_agents_held_move_moves_the_riders_when_it_is_made(self):
        self.green("m101")
        status, said = self.mac("POST", "/dock", "box=m101&v=1")
        self.assertEqual(status, 409 if S._flag_live(S._box("m101")) else 200)
        with S._lock:
            S._box("m101")["flag"] = False
            S._box("m101")["move_after"] = {"to": "docked", "ts": time.time(), "at": 123.0}
            self.assertTrue(S._move_after(S._box("m101")))
        self.assertEqual(self.where("m101", "m102", "m103"), ["docked"] * 3)
        self.assertEqual(self.stamps("docked_ts", "m101", "m102", "m103"), [123.0] * 3)

    def test_a_green_rider_moves_at_once_on_a_persons_press(self):
        self.green("m102")
        S._box("m103")["move_after"] = {"to": "done", "ts": time.time()}
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m102", "m103"])
        self.assertEqual(self.where("m102"), ["docked"])
        self.assertTrue(S._green_now(S._box("m102")))
        self.assertNotIn("move_after", S._box("m103"))


class Migrate(Cluster):
    def test_a_cluster_in_done_keeps_its_joins_through_migrate(self):
        self.go("/done", "m101")
        S._state.pop("done_asks_version", None)
        S._migrate()
        # an older board's version is absent: the one run ends the joins, once
        self.assertEqual(S._state["done_asks_version"], S.DONE_ASKS_VERSION)
        self.assertEqual(self.where("m101", "m102", "m103"), ["done"] * 3)
        self.assertIsNone(self.parent("m102"))
        self.nest_back()
        S._migrate()
        self.assertEqual(self.parent("m102"), "m101")

    def nest_back(self):
        with S._lock:
            S._add_link(S._box("m102"), "m101", "opus", time.time())
            S._ask_link(S._box("m102"), "m101", time.time(), "opus", log=False)


class Bin(Cluster):
    def test_binning_a_top_card_moves_nothing_else_and_a_restore_makes_it_whole(self):
        self.go("/dock", "m101")
        self.bin("m101")
        self.assertEqual(self.where("m102", "m103"), ["docked", "docked"])
        self.assertEqual(self.parent("m102"), None)
        status, said = self.page("POST", "/bin/restore", "box=m101")
        self.assertEqual(status, 200, said)
        self.assertEqual([self.drawn(b) for b in ("m102", "m103")], ["m101", "m101"])


class Empty(Cluster):
    def test_close_on_an_empty_top_card_with_riders_goes_to_done(self):
        self.assertFalse(S._box_has_content(S._box("m101")))
        status, said = self.page("POST", "/close", "box=m101")
        self.assertEqual((status, said["action"]), (200, "done"), said)
        self.assertIsNotNone(S._box("m101"))
        self.assertTrue(S._box("m101")["done"])

    def test_a_card_with_no_riders_is_still_removed_when_empty(self):
        status, said = self.page("POST", "/close", "box=m104")
        self.assertEqual((status, said["action"]), (200, "deleted"), said)


class Reading(Cluster):
    def test_props_parent_and_children_for_a_rider_in_done(self):
        self.go("/done", "m101")
        self.assertEqual(self.parent("m102"), "m101")
        with S._lock:
            self.assertEqual(S._nest_parent(S._box("m102")), "m101")
        status, said = self.mac("GET", "/props", "box=m101")
        self.assertEqual(status, 200, said)
        self.assertEqual(sorted(c["id"] for c in said.get("children", [])), ["m102", "m103"], said)
        status, said = self.mac("GET", "/props", "box=m102")
        self.assertEqual(said["parent"]["id"], "m101", said)

    def test_a_card_in_done_is_not_nested_anew(self):
        self.go("/done", "m104")
        status, said = self.nest("m104", "m101")
        self.assertEqual(status, 409)
        self.assertIn("a card in Done hangs under no new card", said["error"])

    def test_nest_apart_follows_the_drawing_rule(self):
        self.go("/dock", "m104")
        status, said = self.nest("m111", "m104")
        self.assertEqual(status, 200, said)
        self.assertTrue(said["apart"], said)
        self.go("/dock", "m101")
        status, said = self.nest("m102", "m101")
        self.assertEqual((status, said["unchanged"], said["apart"]), (200, True, False), said)

    def test_other_projects_and_q_never_move(self):
        with S._lock:
            S._add_link(S._box("m105"), "m101", "opus", time.time())
            S._ask_link(S._box("m105"), "m101", time.time(), "opus", log=False)
        self.assertIsNone(self.drawn("m105"))
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m102", "m103"])
        self.assertEqual(self.where("m105"), ["doing"])

    def test_an_omni_ticket_moves_as_any_top_card(self):
        S._box("m101")["omni"] = True
        status, said = self.go("/dock", "m101")
        self.assertEqual(said["nested"], ["m102", "m103"])


if __name__ == "__main__":
    unittest.main()
