"""Streams v0 (app/streams.py, and server.py's stream clock and quiet post): a timed one-sentence update of
what happens across the person's work, posted quietly on the card titled streams-v0.

  tiers     three cards with work running or more is the 30 minute tier, one or two the 60 minute one, none no
            update at all; the update's time counts from the later of the last update and the moment work
            began again; nothing is due with no line waiting
  facts     the board writes a plain line by itself for a worker that starts or ends, a card that turns to the
            person, a merge and a card done, and none for the rest or for the stream card's own doings
  packet    the model is given the cards that run, the lines with their ages and the earlier updates
  sentence  the model's words are one line, a title that names no card loses its [[ ]], a long or empty
            answer, or "nothing", is no update
  quiet     the update lands as a reply that leaves the card's turn, colour, links and push as they were, and
            no chime or unread mark rises; a card held by its lane or with words waiting is tried again
  clock     the board's look makes no call while nothing runs or nothing happened, one call per update, and
            posts only on the stream card of a lane in streams.LANES
  operator  the operator's side: the board's question is answered on a later poll, and the writer is the
            explanation's call with its own prompt

Driven through the board's own application with the clock in the test's hands, on the board
tests/test_schedules.py sets up: m1 (the stream card here), m2 on the facilitator lane, m3 on demo's.

    python3 -m unittest tests/test_streams.py
"""

import json
import sys
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
try:
    from tests import test_schedules as ts
except ImportError:
    sys.path.insert(0, str(HERE))
    import test_schedules as ts  # noqa: E402

S = ts.S
MINUTE = 60
RUN = "9f2c4e1a7b3d5f60"
sys.path.insert(0, str(HERE.parent))
import streams  # noqa: E402


def lines(*words, at=0.0):
    state = streams.fresh()
    for n, one in enumerate(words):
        streams.add_line(state, at + n, one)
    return state


class Tiers(unittest.TestCase):
    def test_the_tier_goes_by_how_many_cards_have_work_running(self):
        self.assertEqual([streams.tier(n) for n in (0, 1, 2, 3, 7)], ["none", "sparse", "sparse", "lots", "lots"])
        self.assertEqual([streams.gap(n) for n in (0, 1, 2, 3, 7)], [None, 3600, 3600, 1800, 1800])

    def test_nothing_is_due_while_nothing_runs_however_long_the_lines_wait(self):
        state = lines("A worker started on [[A]].")
        self.assertFalse(streams.due(state, 10 * 3600, 0))

    def test_nothing_is_due_with_no_line_waiting(self):
        self.assertFalse(streams.due(streams.fresh(), 10 * 3600, 5))

    def test_the_lots_tier_is_due_after_thirty_minutes_and_the_sparse_one_after_sixty(self):
        state = lines("A worker started on [[A]].")
        state["last"] = 1000.0
        self.assertFalse(streams.due(state, 1000 + 29 * MINUTE, 3))
        self.assertTrue(streams.due(state, 1000 + 30 * MINUTE, 3))
        self.assertFalse(streams.due(state, 1000 + 59 * MINUTE, 1))
        self.assertTrue(streams.due(state, 1000 + 60 * MINUTE, 2))

    def test_the_tier_bends_at_once_when_the_work_changes(self):
        state = lines("x")
        state["last"] = 0.0
        self.assertFalse(streams.due(state, 45 * MINUTE, 1))
        self.assertTrue(streams.due(state, 45 * MINUTE, 3))

    def test_work_that_begins_after_a_quiet_stretch_says_nothing_for_one_gap(self):
        state = lines("x")
        state["last"] = 0.0
        t = 5 * 3600
        streams.look(state, t, 0)
        self.assertIsNone(state["since"])
        streams.look(state, t + 10, 1)
        self.assertEqual(state["since"], t + 10)
        self.assertFalse(streams.due(state, t + 10 + 59 * MINUTE, 1))
        self.assertTrue(streams.due(state, t + 10 + 60 * MINUTE, 1))
        streams.look(state, t + 20, 0)      # work ended: the next start counts again
        self.assertIsNone(state["since"])

    def test_a_copy_boards_speed_divides_the_gap(self):
        state = lines("x")
        state["last"] = 0.0
        self.assertTrue(streams.due(state, 31, 3, speed=60))
        self.assertFalse(streams.due(state, 29, 3, speed=60))


class Facts(unittest.TestCase):
    def test_each_thing_that_matters_is_a_plain_line_naming_its_card_by_title(self):
        t = {"title": "Dock icon"}
        self.assertEqual(streams.fact("worker.started", t), "A worker started on [[Dock icon]].")
        self.assertEqual(streams.fact("worker.ended", {**t, "how": "finished"}), "A worker on [[Dock icon]] finished.")
        self.assertEqual(streams.fact("worker.ended", {**t, "how": "stopped"}), "A worker on [[Dock icon]] was stopped.")
        self.assertEqual(streams.fact("worker.ended", {**t, "how": "cut off"}), "A worker on [[Dock icon]] was cut off.")
        self.assertEqual(streams.fact("waits", t), "[[Dock icon]] waits on the person.")
        self.assertEqual(streams.fact("branch.merged", {**t, "into": "premain"}),
                         "The work on [[Dock icon]] was merged into premain.")
        self.assertEqual(streams.fact("card.done", {**t, "how": "moved"}), "[[Dock icon]] was marked done.")

    def test_a_merge_makes_one_line_not_two(self):
        self.assertIsNone(streams.fact("card.done", {"title": "A", "how": "merged"}))

    def test_the_rest_makes_no_line(self):
        for kind in ("turn.started", "turn.ended", "card.replied", "card.created", "card.moved", "card.settled"):
            self.assertIsNone(streams.fact(kind, {"title": "A"}), kind)

    def test_a_title_cannot_break_out_of_its_marks(self):
        self.assertEqual(streams.mark("A ]] and [[ B\n  c"), "[[A and B c]]")
        self.assertEqual(streams.mark(""), "[[an untitled card]]")

    def test_a_line_that_repeats_the_one_before_is_kept_once(self):
        state = streams.fresh()
        for t in (1, 2, 3):
            streams.add_line(state, t, "A worker started on [[A]].")
        self.assertEqual(len(state["lines"]), 1)

    def test_old_and_surplus_lines_go(self):
        state = streams.fresh()
        streams.add_line(state, 0, "old")
        streams.add_line(state, streams.LINES_KEEP + 5, "new")
        self.assertEqual([x["w"] for x in state["lines"]], ["new"])
        for n in range(streams.LINES_MAX + 20):
            streams.add_line(state, streams.LINES_KEEP + 10 + n, "line %d" % n)
        self.assertEqual(len(state["lines"]), streams.LINES_MAX)

    def test_a_damaged_record_is_made_fresh(self):
        self.assertEqual(streams.clean("x"), streams.fresh())
        got = streams.clean({"lines": [{"t": 1, "w": "ok"}, {"t": "x", "w": 3}, 5], "last": "a", "said": ["a", 3]})
        self.assertEqual((got["lines"], got["last"], got["said"]), ([{"t": 1.0, "w": "ok"}], 0.0, ["a"]))


class Packet(unittest.TestCase):
    def test_the_packet_names_what_runs_the_lines_with_their_ages_and_the_earlier_updates(self):
        state = lines("A worker started on [[A]].", "[[B]] waits on the person.", at=600.0)
        state["said"] = ["Two builds finished."]
        text = streams.packet(state, 600.0 + 12 * MINUTE, ["A", "C"])
        self.assertEqual(text.splitlines(), [
            "Work is running on 2 cards: [[A]], [[C]].",
            "Since the last update:",
            "- A worker started on [[A]]. (12 min ago)",
            "- [[B]] waits on the person. (11 min ago)",
            "Earlier updates, which you must not repeat:",
            "- Two builds finished."])

    def test_the_packet_is_small(self):
        state = streams.fresh()
        for n in range(200):
            streams.add_line(state, 1000.0 + n, "A worker on [[A very long card title number %d]] finished." % n)
        text = streams.packet(state, 5000.0, ["t%d" % n for n in range(30)])
        self.assertLessEqual(text.count("\n- "), streams.PACKET_LINES)
        self.assertLess(len(text), 6000)

    def test_with_nothing_running_it_says_so(self):
        self.assertTrue(streams.packet(lines("x"), 5.0, []).startswith("No work is running."))


class Sentence(unittest.TestCase):
    def test_the_models_words_become_one_line(self):
        self.assertEqual(streams.sentence('  "[[A]] waits on you,\n and two builds finished." ', {"A"}),
                         "[[A]] waits on you, and two builds finished.")

    def test_a_title_that_names_no_card_loses_its_marks(self):
        self.assertEqual(streams.sentence("[[A]] and [[Made up]] finished.", {"A"}), "[[A]] and Made up finished.")

    def test_nothing_and_empty_are_no_update(self):
        for words in ("nothing", "Nothing.", "  ", "", None, 5, "none"):
            self.assertIsNone(streams.sentence(words, set()), words)

    def test_an_em_dash_outside_a_title_becomes_a_comma(self):
        self.assertEqual(streams.sentence("[[A \u2014 B]] finished \u2014 two others run.", {"A \u2014 B"}),
                         "[[A \u2014 B]] finished, two others run.")

    def test_a_long_answer_is_cut_at_a_full_stop_or_dropped(self):
        long = "One thing happened. " * 40
        got = streams.sentence(long, set())
        self.assertLessEqual(len(got), streams.SENTENCE_MAX)
        self.assertTrue(got.endswith("."))
        self.assertIsNone(streams.sentence("x" * 900, set()))

    def test_posted_keeps_the_lines_that_came_while_the_model_wrote(self):
        state = lines("a", "b", at=10.0)
        streams.add_line(state, 50.0, "c")
        streams.posted(state, 40.0, "Said.", upto=40.0)
        self.assertEqual(([x["w"] for x in state["lines"]], state["last"], state["said"]), (["c"], 40.0, ["Said."]))
        for n in range(5):
            streams.posted(state, 41.0 + n, "s%d" % n, upto=0)
        self.assertEqual(len(state["said"]), streams.SAID_KEPT)


class Board(ts.Base):
    """The board's own side: a card titled streams-v0 (m1), the clock in the test's hands, no model."""

    def setUp(self):
        super().setUp()
        S._live_work.clear()
        self.seq = 0
        with S._lock:
            S._box("m1")["title"] = "streams-v0"
            S._save()
        self.asked = []
        self.answer = "[[Second card]] finished and two others are running."
        self.write = mock.patch.object(S, "_stream_v0_write", self.fake)
        self.write.start()
        S._stream_v0_retry_at = 0.0
        S._stream_v0_calling = False

    def tearDown(self):
        self.write.stop()
        S._live_work.clear()
        super().tearDown()

    def fake(self, packet):
        self.asked.append(packet)
        return self.answer

    def live(self, cards=(), events=None, project="facilitator"):
        self.seq += 1
        body = {"run": RUN, "seq": self.seq, "cards": list(cards)}
        if events is not None:
            body["events"] = events
        status, said = self.agent("POST", "/live-work", f"project={project}", json.dumps(body).encode())
        self.assertEqual(status, 200, said)

    @staticmethod
    def fact(n, what, state, card="m2", how=None):
        return {"n": n, "card": card, "what": what, "state": state, "id": "w-%d" % n, **({"how": how} if how else {})}

    def stream(self):
        with S._lock:
            return json.loads(json.dumps(S._stream_v0_state()))

    def running(self, titles):
        return mock.patch.object(S, "_stream_v0_running", lambda card: list(titles))

    def thread(self):
        status, said = self.agent("GET", "/thread", "box=m1")
        self.assertEqual(status, 200, said)
        return said

    def replies(self):
        return S._box("m1")["replies"]


class FactLines(Board):
    def test_the_boards_events_make_the_lines_with_no_model(self):
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started"), self.fact(2, "worker", "ended", how="finished"),
                                        self.fact(3, "turn", "started")])
        self.assertEqual([x["w"] for x in self.stream()["lines"]],
                         ["A worker started on [[Second card]].", "A worker on [[Second card]] finished."])
        self.assertEqual(self.asked, [])

    def test_a_card_turning_to_the_person_makes_a_line_and_a_settled_one_does_not(self):
        with S._lock:
            box = S._box("m2")
            box["state"] = "yours"
            S._turn_to_you(box)
            other = S._box("m3")
            other["settle_after"] = {"ts": 1, "agent": "x"}
            S._turn_to_you(other)
            S._save()
        self.assertEqual([x["w"] for x in self.stream()["lines"]], ["[[Second card]] waits on the person."])

    def test_the_person_pressing_done_on_a_card_with_no_branch_makes_a_line(self):
        self.assertEqual(self.page("POST", "/done", "box=m2&v=1")[0], 200)
        self.assertEqual([x["w"] for x in self.stream()["lines"]], ["[[Second card]] was marked done."])

    def test_the_stream_cards_own_doings_make_none(self):
        self.live(cards=["m1"], events=[self.fact(1, "worker", "started", card="m1")])
        with S._lock:
            S._turn_to_you(S._box("m1"))
            S._save()
        self.assertEqual(self.stream()["lines"], [])

    def test_no_card_titled_streams_v0_in_a_listed_lane_no_lines(self):
        with S._lock:
            S._box("m1")["title"] = "First card"
            S._save()
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started")])
        self.assertEqual(self.stream()["lines"], [])
        self.assertEqual(S._stream_v0_tick(self.now), "off")
        # a card of that title in a lane that is not listed is no stream either
        with S._lock:
            S._box("m3")["title"] = "streams-v0"
            S._save()
        self.assertEqual(S._stream_v0_tick(self.now), "off")

    def test_a_failure_keeping_a_line_never_stops_the_event(self):
        with mock.patch.object(streams, "add_line", side_effect=RuntimeError("broken")):
            self.live(cards=["m2"], events=[self.fact(1, "worker", "started")])
        self.assertEqual(self.stream()["lines"], [])

    def test_the_lines_are_kept_across_a_restart(self):
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started")])
        saved = json.loads(S.STATE_PATH.read_text())["streams"]
        self.assertEqual(saved["lines"][0]["w"], "A worker started on [[Second card]].")


class Clock(Board):
    def start_work(self, cards=("m2",), note=True):
        self.live(cards=list(cards), events=[self.fact(1, "worker", "started")] if note else [])

    def test_with_nothing_running_the_clock_makes_no_call_and_posts_nothing(self):
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started"), self.fact(2, "worker", "ended", how="finished")])
        self.live(cards=[])
        before = self.replies()
        for hours in (1, 3, 9):
            self.later(hours * 3600)
            self.assertEqual(S._stream_v0_tick(self.now), "none")
        self.assertEqual((self.asked, self.replies()), ([], before))

    def test_with_work_running_but_nothing_that_happened_it_posts_nothing(self):
        self.start_work(note=False)
        self.later(3 * 3600)
        S._stream_v0_tick(self.now)
        self.later(3 * 3600)
        self.assertEqual(S._stream_v0_tick(self.now), "wait")
        self.assertEqual(self.asked, [])

    def test_one_running_card_posts_after_sixty_minutes_and_not_before(self):
        self.start_work()
        self.assertEqual(S._stream_v0_tick(self.now), "wait")      # the look that sees work begin
        self.later(59 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "wait")
        self.later(1 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "posted")
        self.assertEqual(len(self.asked), 1)
        self.assertEqual(self.replies(), 1)
        self.assertEqual(S._box("m1")["reply_full"], self.answer)
        self.assertEqual(self.stream()["lines"], [])

    def test_three_running_cards_post_every_thirty_minutes(self):
        self.start_work()
        with self.running(["a", "b", "c"]):
            S._stream_v0_tick(self.now)
            posts = []
            for step in range(6):
                self.later(10 * MINUTE)
                with S._lock:
                    S._stream_v0_see("worker.started", {"title": "Second card"}, "facilitator")
                posts.append(S._stream_v0_tick(self.now))
        self.assertEqual(posts, ["wait", "wait", "posted", "wait", "wait", "posted"])
        self.assertEqual(len(self.asked), 2)

    def test_the_tier_drops_to_sixty_when_work_thins_out(self):
        self.start_work()
        with self.running(["a", "b", "c"]):
            S._stream_v0_tick(self.now)
            self.later(30 * MINUTE)
            self.assertEqual(S._stream_v0_tick(self.now), "posted")
        with self.running(["a"]):
            with S._lock:
                S._stream_v0_see("worker.started", {"title": "Second card"}, "facilitator")
            self.later(40 * MINUTE)
            self.assertEqual(S._stream_v0_tick(self.now), "wait")
            self.later(20 * MINUTE)
            self.assertEqual(S._stream_v0_tick(self.now), "posted")

    def test_work_that_comes_back_after_a_quiet_stretch_waits_a_gap_before_it_posts(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.live(cards=[], events=[self.fact(2, "worker", "ended", how="finished")])
        self.later(5 * 3600)
        self.assertEqual(S._stream_v0_tick(self.now), "none")
        self.live(cards=["m2"], events=[self.fact(3, "worker", "started")])
        self.assertEqual(S._stream_v0_tick(self.now), "wait")
        self.later(59 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "wait")
        self.later(1 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "posted")
        # the packet carries the lines from before the quiet stretch too
        self.assertEqual(self.asked[0].count("\n- A worker"), 3)

    def test_a_failed_call_posts_nothing_keeps_the_lines_and_tries_again_later(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.answer = None
        self.later(60 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "failed")
        self.assertEqual((len(self.asked), self.replies(), len(self.stream()["lines"])), (1, 0, 1))
        self.later(2 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "wait")
        self.assertEqual(len(self.asked), 1, "a failure was asked again at once")
        self.answer = "[[Second card]] is still running."
        self.later(5 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "posted")

    def test_the_model_saying_nothing_posts_nothing_and_the_lines_are_done(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.answer = "nothing"
        self.later(60 * MINUTE)
        self.assertEqual(S._stream_v0_tick(self.now), "nothing")
        self.assertEqual((self.replies(), self.stream()["lines"], self.stream()["said"]), (0, [], []))

    def test_a_card_held_by_its_lane_is_tried_again_at_the_next_look(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.later(60 * MINUTE)
        with S._lock:
            S._state["busy"]["facilitator"] = "m1"
        self.assertEqual(S._stream_v0_tick(self.now), "held")
        self.assertEqual(S._stream_v0_tick(self.now), "held")
        self.assertEqual((self.asked, self.replies(), len(self.stream()["lines"])), ([], 0, 1), "a held card was asked")
        with S._lock:
            S._state["busy"]["facilitator"] = None
        self.assertEqual(S._stream_v0_tick(self.now), "posted")

    def test_a_reply_not_read_yet_holds_the_update_with_no_call_until_it_is_read(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.later(60 * MINUTE)
        with S._lock:
            box = S._box("m1")
            box["replies"], box["seen"] = 2, 1
        self.assertEqual(S._stream_v0_tick(self.now), "held")
        self.assertEqual((self.asked, self.replies()), ([], 2))
        with S._lock:
            S._box("m1")["seen"] = 2
        self.assertEqual(S._stream_v0_tick(self.now), "posted")
        self.assertEqual((self.replies(), S._box("m1")["seen"]), (3, 3))

    def test_the_packet_asked_for_carries_the_titles_the_lines_and_the_earlier_update(self):
        self.start_work()
        S._stream_v0_tick(self.now)
        self.later(60 * MINUTE)
        S._stream_v0_tick(self.now)
        with S._lock:
            S._stream_v0_see("worker.started", {"title": "Second card"}, "facilitator")
        self.later(60 * MINUTE)
        S._stream_v0_tick(self.now)
        self.assertIn("Work is running on 1 card: [[Second card]].", self.asked[1])
        self.assertIn("Earlier updates, which you must not repeat:\n- " + self.answer, self.asked[1])


class Quiet(Board):
    def post(self, words="[[Second card]] finished."):
        with S._lock:
            ok = S._stream_v0_post("m1", words, self.now)
            S._save()
        return ok

    def test_the_update_is_a_reply_that_moves_nothing_else_on_the_card(self):
        before = json.loads(json.dumps(S._box("m1")))
        S._push_due.clear()
        self.assertTrue(self.post())
        after = S._box("m1")
        for key in ("state", "ball", "turn_ts", "settled", "done", "docked", "parked", "flag", "links", "ts", "pending"):
            self.assertEqual(after.get(key), before.get(key), key)
        self.assertEqual(S._push_due, [], "a push was queued")
        self.assertEqual((after["replies"], after["full_replies"], after["reply_full"], after["reply_short"]),
                         (before["replies"] + 1, before.get("full_replies", 0) + 1,
                          "[[Second card]] finished.", "[[Second card]] finished."))
        self.assertEqual(after["reply_refs"], {"Second card": "m2"})
        self.assertNotEqual(after["reply_id"], before.get("reply_id"))

    def test_a_card_read_up_to_date_has_no_unread_mark_after_it(self):
        self.post()
        self.post("[[Second card]] is done.")
        box = S._box("m1")
        self.assertEqual(box["seen"], box["replies"])

    def test_a_reply_the_person_had_not_read_is_not_covered(self):
        with S._lock:
            box = S._box("m1")
            box["replies"], box["seen"] = 3, 1
        self.assertFalse(self.post())
        self.assertEqual((S._box("m1")["replies"], S._box("m1")["seen"]), (3, 1))

    def test_the_messages_the_last_answer_was_given_are_not_shown_above_the_update(self):
        with S._lock:
            S._box("m1")["answered"] = [{"text": "Is the stream on?", "ts": 1.0}]
        self.post()
        self.assertEqual(S._box("m1")["answered"], [])
        status, state = self.page("GET", "/state")
        self.assertEqual(next(b for b in state["boxes"] if b["id"] == "m1")["answered"], [])

    def test_the_other_card_it_names_is_not_linked(self):
        self.post()
        self.assertFalse(S._box("m2").get("links"))
        self.assertFalse(S._box("m1").get("links"))

    def test_it_is_in_the_cards_history_as_a_reply(self):
        self.post()
        rows = [json.loads(x) for x in S.TRANSCRIPT_PATH.read_text().splitlines()]
        row = [r for r in rows if r.get("kind") == "agent" and r.get("box") == "m1"][-1]
        self.assertEqual((row["text"], row["reply_full"]), ("[[Second card]] finished.",) * 2)
        said = self.thread()
        self.assertIn("[[Second card]] finished.", json.dumps(said))

    def test_a_card_with_words_waiting_or_held_takes_no_post(self):
        with S._lock:
            S._box("m1")["pending"] = [{"mid": "x", "text": "hello", "ts": 1}]
        self.assertFalse(self.post())
        self.assertEqual(S._box("m1")["replies"], 0)

    def test_a_title_that_names_no_card_is_not_a_ref(self):
        self.post("[[Nothing like it]] finished.")
        self.assertFalse(S._box("m1").get("reply_refs"))


class Real(Board):
    """Without the test's stand-in for the model: what the board asks for and from whom."""

    def test_with_no_operator_to_ask_the_write_gives_none(self):
        self.write.stop()
        try:
            with mock.patch.object(S, "_remote", None):
                self.assertIsNone(S._stream_v0_write("x"))
            ask = mock.Mock()
            ask.stream_line.return_value = (200, {"text": "A sentence."})
            with mock.patch.object(S, "_remote", ask):
                self.assertEqual(S._stream_v0_write("packet"), "A sentence.")
            ask.stream_line.assert_called_once_with("packet")
            ask.stream_line.return_value = (400, {"error": "no operator"})
            with mock.patch.object(S, "_remote", ask):
                self.assertIsNone(S._stream_v0_write("packet"))
        finally:
            self.write.start()

    def test_the_copy_boards_fake_writes_a_sentence_from_the_packet(self):
        with mock.patch.dict("os.environ", {"FACILITATOR_TEST_STREAM": "fake"}):
            self.write.stop()
            try:
                words = S._stream_v0_write(streams.packet(lines("A worker started on [[A]]."), 100.0, ["A"]))
            finally:
                self.write.start()
        self.assertTrue(words.startswith("Fake update: 1 thing happened."), words)


if __name__ == "__main__":
    unittest.main()
