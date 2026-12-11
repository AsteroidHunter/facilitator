"""A reminder set silent: on its card the board posts no agent reply that
answers none of the person's words. The core case: the reminder's own
turn, a worker's result posted after the turn (the operator's post_result
shape: op, last, idle=1) and an agent's own post are let go unposted, the
reminder counts as handled and its next time goes off as set; the person's
own words on the card still get their answer; a reminder not set silent posts
as before; an edit turns it on and off.

    python3 -B -m unittest tests/test_silent_reminder.py
"""
import unittest

from tests import test_schedules as T

S, HOUR, local = T.S, T.HOUR, T.local
LINE = "I've started the nightly check; per the reminder, nothing goes on this card."


class Silent(T.Base):
    def fire(self, bid="m1"):
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((status, got["box"]), (200, bid), got)
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        return got["ack"]

    def thread(self, bid="m1"):
        return [m for m in self.page("GET", "/thread", f"box={bid}")[1]["messages"] if m["kind"] == "agent"]

    def test_the_reminder_turn_posts_nothing_and_counts_as_handled(self):
        said = self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})[1]
        self.assertEqual(said["silent"], True)
        self.assertEqual(self.listed()[0]["silent"], True)
        token = self.fire()
        status, said = self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())
        self.assertEqual((status, said), (200, {"ok": True, "posted": False, "silent": True}))
        card = S._box("m1")
        self.assertEqual((self.thread(), card["replies"], card.get("reminder_pending"),
                          S._state["busy"]["facilitator"]), ([], 0, None, None))
        # the reminder's next time goes off as set, nothing skipped
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.listed()[0].get("skipped", 0), 0)

    def test_a_worker_result_after_the_turn_posts_nothing(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        self.agent("POST", "/release", f"box=m1&claim={token}")
        status, said = self.agent("POST", "/reply", "box=m1&op=result-0001-abcdef&last=&idle=1",
                                  b"The nightly check found five things. They're on [[Second card]].")
        self.assertEqual((status, said["posted"]), (200, False))
        status, said = self.agent("POST", "/reply", "box=m1", b"The result was already posted.")
        self.assertEqual((status, said["posted"]), (200, False))
        self.assertEqual((self.thread(), S._box("m1")["replies"]), ([], 0))

    def test_the_persons_own_words_on_the_card_still_get_their_answer(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        self.assertEqual(self.page("POST", "/send", "box=m1", b"What is this card for?")[0], 200)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        status, said = self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", b"Here is why.")
        self.assertEqual(status, 200, said)
        self.assertNotIn("posted", said)
        self.assertEqual([m["text"] for m in self.thread()], ["Here is why."])

    def test_a_reminder_not_set_silent_posts_as_before(self):
        self.schedule({"text": "Reflect", "every": "1 hour"})
        self.assertNotIn("silent", self.listed()[0])
        token = self.fire()
        status, said = self.agent("POST", "/reply", f"box=m1&claim={token}", b"Time to reflect.")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertEqual([m["text"] for m in self.thread()], ["Time to reflect."])

    def test_another_card_is_not_touched(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        status, said = self.agent("POST", "/reply", "box=m2", b"A line on another card.")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertEqual([m["text"] for m in self.thread("m2")], ["A line on another card."])

    def test_an_edit_turns_it_on_and_off(self):
        sid = self.schedule({"text": "Nightly check", "every": "1 hour"})[1]["id"]
        status, said = self.agent("POST", "/rule/edit", f"id={sid}&box=m1", b'{"silent": true}')
        self.assertEqual(status, 200, said)
        self.assertEqual((self.listed()[0]["id"], self.listed()[0]["silent"]), (sid, True))
        token = self.fire()
        self.assertEqual(self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())[1]["posted"], False)
        self.assertEqual(self.thread(), [])
        status, said = self.agent("POST", "/rule/edit", f"id={sid}&box=m1", b'{"silent": false}')
        self.assertEqual(status, 200, said)
        self.assertNotIn("silent", self.listed()[0])
        token = self.fire()
        self.assertEqual(self.agent("POST", "/reply", f"box=m1&claim={token}", b"Posted again.")[0], 200)
        self.assertEqual([m["text"] for m in self.thread()], ["Posted again."])

    def test_a_line_written_while_the_worker_runs_never_reaches_the_person(self):
        # the evening shape: the worker is tied first (the flag goes up), the
        # turn's line comes under it, and the worker ends later. Not set silent,
        # the line waits under the flag and turns the card to the person (with a
        # phone push) when the flag drops; set silent, nothing is kept to hand over
        for silent, bid in ((False, "m2"), (True, "m1")):
            self.schedule({"text": "Nightly check", "every": "1 hour", **({"silent": True} if silent else {})}, box=bid)
            token = self.fire(bid)
            self.assertEqual(self.agent("POST", "/working", f"box={bid}&v=1")[0], 200)
            status, said = self.agent("POST", "/reply", f"box={bid}&claim={token}", LINE.encode())
            self.assertEqual(status, 200, said)
            self.assertEqual(S._box(bid)["state"] == "deferred", not silent)
            self.assertEqual(self.agent("POST", "/working", f"box={bid}&v=0")[0], 200)
            card = S._box(bid)
            self.assertEqual((card["replies"], bool(card.get("turn_ts"))), (0, False) if silent else (1, True))
            self.assertEqual(len(self.thread(bid)), 0 if silent else 1)
            self.later(-HOUR)   # the next card's reminder goes off at the same time

    def test_a_report_that_the_agent_could_not_start_still_lands(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        status, said = self.agent("POST", "/reply", f"box=m1&claim={token}&report=start&error=exit+1",
                                  b"Your agent for facilitator could not start.")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertEqual(len(self.thread()), 1)

    def section(self, bid):
        card = S._box(bid)
        return ("done" if card["done"] else "parked" if card.get("parked") else "docked" if card.get("docked")
                else "doing")

    def put_away_and_fire(self, silent):
        """A Done card (m1) and a Docked one (m2), each holding a reminder that goes off."""
        for bid, route in (("m1", "done"), ("m2", "dock")):
            self.schedule({"text": "Nightly check", "every": "1 hour", **({"silent": True} if silent else {})}, box=bid)
            self.assertEqual(self.page("POST", f"/{route}", f"box={bid}&v=1")[0], 200)
        self.later(HOUR)
        self.assertEqual(self.tick(), 2)
        for bid in ("m1", "m2"):
            status, got = self.wait("project=facilitator&timeout=2&agent=claude")
            self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
            status, said = self.agent("POST", "/reply", f"box={got['box']}&claim={got['ack']}", LINE.encode())
            self.assertEqual(status, 200, said)

    def test_a_silent_reminder_leaves_a_put_away_card_where_it_is(self):
        self.put_away_and_fire(True)
        self.assertEqual((self.section("m1"), self.section("m2")), ("done", "docked"))

    def test_a_reminder_not_set_silent_still_brings_a_put_away_card_to_doing(self):
        self.put_away_and_fire(False)
        self.assertEqual((self.section("m1"), self.section("m2")), ("doing", "doing"))

    def test_a_silent_reminder_alongside_another_one_still_brings_the_card(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        self.schedule({"text": "Reflect", "every": "1 hour"})
        self.assertEqual(self.page("POST", "/dock", "box=m1&v=1")[0], 200)
        self.later(HOUR)
        self.assertEqual(self.tick(), 2)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertEqual(self.section("m1"), "doing")

    def test_a_request_for_the_persons_ok_on_the_silent_card_posts(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        self.agent("POST", "/release", f"box=m1&claim={token}")
        status, said = self.agent("POST", "/reply", "box=m1&doing=1", b"May I delete the old exports?")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["May I delete the old exports?"])

    def test_a_worker_result_for_the_persons_own_request_posts(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())
        self.page("POST", "/send", "box=m1", b"What is this card for?")
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertEqual(self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", b"Here is why.")[0], 200)
        last = S._box("m1")["reply_id"]
        status, said = self.agent("POST", "/reply", f"box=m1&op=result-0002-abcdef&last={last}&idle=1", b"The worker found it.")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["Here is why.", "The worker found it."])

    def ask_and_answer(self, text=b"What is this card for?"):
        self.page("POST", "/send", "box=m1", text)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.assertEqual(self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", b"Here is why.")[0], 200)

    def result(self, n, text):
        last = S._box("m1")["reply_id"]
        return self.agent("POST", "/reply", f"box=m1&op=result-{n:04d}-abcdef&last={last}&idle=1", text)

    def test_a_result_for_the_persons_question_posts_after_a_nothing_to_post_run(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        self.agent("POST", "/release", f"box=m1&claim={token}")
        self.ask_and_answer()
        status, said = self.result(1, b"The worker found it.")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["Here is why.", "The worker found it."])

    def test_a_runs_own_result_stays_off_after_text_then_an_exchange_then_nothing_to_post(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        token = self.fire()
        self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())
        self.ask_and_answer()
        token = self.fire()
        self.agent("POST", "/release", f"box=m1&claim={token}")
        status, said = self.result(2, b"The nightly check found five things.")
        self.assertEqual((status, said.get("posted")), (200, False), said)
        self.assertEqual([m["text"] for m in self.thread()], ["Here is why."])

    def last_run_result(self, ending):
        self.schedule({"text": "Once", "every": "1 hour", "count": 1, "silent": True})
        token = self.fire()
        if ending == "text":
            self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())
        else:
            self.agent("POST", "/release", f"box=m1&claim={token}")
        status, said = self.result(1, b"The run found five things.")
        self.assertEqual((status, said.get("posted")), (200, False), said)
        self.assertEqual(self.thread(), [])

    def test_the_last_runs_result_stays_off_after_text(self):
        self.last_run_result("text")

    def test_the_last_runs_result_stays_off_after_nothing_to_post(self):
        self.last_run_result("release")

    def test_a_one_time_runs_result_stays_off_after_nothing_to_post(self):
        self.schedule({"text": "Once", "at": "2026-11-03T12:00", "silent": True})
        self.later(24 * HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        self.agent("POST", "/release", f"box=m1&claim={got['ack']}")
        status, said = self.result(1, b"The run found five things.")
        self.assertEqual((status, said.get("posted")), (200, False), said)

    def test_a_result_for_the_persons_question_posts_on_the_last_run_card(self):
        self.schedule({"text": "Twice", "every": "1 hour", "count": 1, "silent": True})
        token = self.fire()
        self.agent("POST", "/release", f"box=m1&claim={token}")
        self.ask_and_answer()
        status, said = self.result(1, b"The worker found it.")
        self.assertEqual((status, said.get("posted")), (200, None), said)

    def test_a_one_time_silent_reminder_is_quiet_and_leaves_the_card(self):
        self.assertEqual(self.schedule({"text": "Once", "at": "2026-11-03T12:00", "silent": True})[0], 200)
        self.assertEqual(self.page("POST", "/dock", "box=m1&v=1")[0], 200)
        self.later(24 * HOUR)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.section("m1"), "docked")
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        status, said = self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", LINE.encode())
        self.assertEqual((status, said), (200, {"ok": True, "posted": False, "silent": True}))
        self.assertEqual((self.thread(), self.section("m1")), ([], "docked"))

    def test_the_last_run_of_a_repeat_with_a_count_is_quiet(self):
        self.schedule({"text": "Twice", "every": "1 hour", "count": 1, "silent": True})
        token = self.fire()
        status, said = self.agent("POST", "/reply", f"box=m1&claim={token}", LINE.encode())
        self.assertEqual((status, said), (200, {"ok": True, "posted": False, "silent": True}))
        self.assertEqual(self.thread(), [])

    def test_a_normal_reminder_due_with_a_silent_one_keeps_its_reply(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        self.schedule({"text": "Reflect", "every": "1 hour"})
        self.later(HOUR)
        self.assertEqual(self.tick(), 2)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        status, said = self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", b"Reflected on it.")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["Reflected on it."])

    def run_then_own_post(self, end):
        self.later(HOUR)
        self.assertEqual(self.tick(), 1)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")
        if end == "text":
            self.agent("POST", "/reply", f"box=m1&claim={got['ack']}", LINE.encode())
        else:
            self.agent("POST", "/release", f"box=m1&claim={got['ack']}")

    def test_taking_quiet_away_by_an_edit_lets_an_own_post_land(self):
        sid = self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})[1]["id"]
        self.run_then_own_post("release")
        status, said = self.agent("POST", "/rule/edit", f"id={sid}&box=m1", b'{"silent": false}')
        self.assertEqual(status, 200, said)
        self.assertNotIn("silent", self.listed()[0])
        status, said = self.agent("POST", "/reply", "box=m1", b"A line about this card.")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["A line about this card."])

    def test_taking_quiet_away_by_the_same_request_lets_an_own_post_land(self):
        self.schedule({"text": "Nightly check", "every": "1 hour", "silent": True})
        self.run_then_own_post("text")
        status, said = self.schedule({"text": "Nightly check", "every": "1 hour", "silent": False})
        self.assertEqual((status, said.get("added")), (200, False), said)
        status, said = self.agent("POST", "/reply", "box=m1", b"A line about this card.")
        self.assertEqual((status, said.get("posted")), (200, None), said)
        self.assertEqual([m["text"] for m in self.thread()], ["A line about this card."])

    def test_a_follow_up_with_silent_is_refused(self):
        status, said = self.schedule({"text": "x", "after": "m2", "latest": "2026-12-15T17:00", "silent": True})
        self.assertEqual(status, 400, said)
        self.assertIn("silent", said["error"])

    def test_silent_is_true_or_false(self):
        status, said = self.schedule({"text": "x", "every": "1 hour", "silent": "yes"})
        self.assertEqual(status, 400, said)
        self.assertIn("silent is true", said["error"])


if __name__ == "__main__":
    unittest.main()
