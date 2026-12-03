"""Rules that wait on an event (server.py: the events the board's rows make in
_log, POST /rule, the matching in _save and the firing in the schedules'
clock), driven through the board's own application with the schedules' clock in
the test's hands, on the board tests/test_schedules.py sets up: m1 and m2 on
the facilitator lane, m3 on demo's (a server's), the Mac in Phoenix.

  events    each kind of card row makes its event, with its card, its lane, who
            did it and its data; the flag rows (working, workdone) and rows the
            board writes about its own actions make none; several moves of one
            card in one save make one; a save that fails makes none and gives
            back the event's number; nothing is made while the board loads
  set       POST /rule keeps a rule with its card's schedules, answers it in the
            board's words, takes the same request as the one kept, counts it
            toward the limits, and lists it; a body with no on is a reminder's
  refused   every wrong body answers 400 in words and keeps nothing
  match     the save that makes an event readies the rules that fit it, in the
            same file write; filters, any card and conditions decide which fit;
            events that come while a rule is ready gather in its marker
  fire      a once rule posts and is let go, a repeat goes on; a post carries
            the event as the board's follow-up form; a sound rule rings at once
            at the person's turn, else when the turn comes
  latest    past its latest time with nothing come it says once that it still
            waits, and still fires when the event comes; a rule the person gave
            no latest never says so, waits as long as it takes and posts once
            when its event comes, or when its card is deleted
  deleted   the card it waits on deleted for good posts that and is let go; a
            rule waiting for that deletion gets its event instead
  bin       a rule on a card in the Bin is readied and posts when it is restored
  manage    pause holds a ready rule, cancel takes one away, snooze is refused in
            words
  edit      /rule/edit and /schedule/edit change a rule's fields with every
            check a new rule gets, under its id and in its place, answered in
            the board's words; a new on starts the filters afresh, a new latest
            says it still waits again, one not named stays as stored, a repeat
            or a sound rule has none; paused, fires and the last post survive;
            a refusal (a field a new rule refuses, a ready rule, the same as
            another rule, an empty body) leaves the board as it was
  restart   a rule and its ready marker are read back from the file
  git       on a scratch repository: a branch named with the card id (or named in the card's branch
            property) merged into the checked out branch makes branch.merged and card.done, by a
            merge commit, a fast-forward, a branch deleted after its merge, or a branch made and
            merged between two looks; another card's id and a plain number never match; a first
            look, a detached HEAD, a git that fails, and a project with no waiting rule make none;
            a card with no branch is done by the person's Done press and one with a branch is not
  guards    firing, posting and ringing make no event; the turn that answers a rule's post makes events
            one link further along the chain, which never fire that rule (a remind rule; a sound rule
            may), a rule does not fire at chain 3, the person's words on the card set the chain back; what comes
            while a repeat's last post waits is gathered into one that posts once it is answered; a
            remind rule past 10 firings in an hour pauses itself with one post
  migration a board saved with follow-ups (kind after) and finish sounds loads them as rules: ids kept, a
            follow-up readied by an old mark or by the awaited card's deletion still goes off once, a
            finish sound not marked is a card.settled sound rule, one marked is the sound_due it
            would have rung, a copy of the state file is taken first, the work-done marks stay as
            records, and a second start changes nothing; a carried over follow-up is edited as
            any rule is, its late post kept said until a new latest
  calls     GET /rules, /rules/all, /rules/events and /rules/history answer as the schedule calls do
            with the rows under rules and the table of events; /rule/pause, resume, cancel, snooze and
            edit work as the /schedule ones; the routes are on the lane table and the door's list; a
            server's agent sets, reads and cancels rules on its own lane's cards only
  operator  the operator's facts, carried by the list of cards with work running (POST /live-work, so no
            second report), make worker and turn events each once by their n; a pause is not an end;
            card.settled when the person's turn comes with nothing running, not while a worker, a
            turn or the claim holds the card, not for a stop or a cut off, not before the lane's
            first list after the board starts, and once for each turn handed over

    python3 -m unittest tests/test_rules.py
"""

import json
import shutil
import subprocess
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
HOUR, DAY = ts.HOUR, ts.DAY
LATEST = "2026-11-10T17:00"     # the Tuesday after, 5:00 PM in Phoenix
RUN = "9f2c4e1a7b3d5f60"


class Base(ts.Base):
    def setUp(self):
        super().setUp()
        # every event a save was about to match, in the order they were made
        self.seen = []
        real = S._rules_match

        def spy():
            self.seen.extend(json.loads(json.dumps(S._events_due)))
            real()
        self.spy = mock.patch.object(S, "_rules_match", spy)
        self.spy.start()

    def tearDown(self):
        self.spy.stop()
        super().tearDown()

    def rule(self, on="card.done", box="m1", who="opus", **more):
        body = {"on": on, **more}
        if "do" not in more:
            body.setdefault("text", "Start the dots build")
            if not more.get("repeat"):
                body.setdefault("latest", LATEST)
        return self.agent("POST", "/rule", f"box={box}&agent={who}", json.dumps(body).encode())

    def made(self, *args, **more):
        status, said = self.rule(*args, **more)
        self.assertEqual(status, 200, said)
        return said["id"]

    def bare(self, on="card.done", box="m1", who="opus", **more):
        """A rule that posts once, set with no latest time, as an agent sets one when the person named none."""
        body = {"on": on, "text": "Start the dots build", **more}
        return self.agent("POST", "/rule", f"box={box}&agent={who}", json.dumps(body).encode())

    def bare_made(self, *args, **more):
        status, said = self.bare(*args, **more)
        self.assertEqual(status, 200, said)
        return said["id"]

    def row(self, kind, box="m2", text="", **fields):
        """A card row logged and saved, as every route does, with the events it made."""
        before = len(self.seen)
        with S._lock:
            S._log(kind, box, text, **fields)
            S._save()
        return self.seen[before:]

    def card(self, bid="m1"):
        return S._box(bid)

    def ready(self, bid="m1"):
        return [s.get("ready") for s in S._card_schedules(S._box(bid))]

    def texts(self, bid="m1"):
        return [m["line"] + "\n\n" + m["text"] for m in S._box(bid).get("reminder_pending") or []]

    def metas(self, bid="m1"):
        return [m["reminder"] for m in S._box(bid).get("reminder_pending") or []]

    def kept(self, bid="m1"):
        return [s["id"] for s in S._card_schedules(S._box(bid))]


class Events(Base):
    def test_each_kind_of_row_makes_its_event(self):
        card = S._box("m2")
        card["parked"] = True       # a row logged after the section changed, as the routes do
        cases = [
            ("create", "Brand new", {}, "card.created", {"title": "Brand new"}),
            ("title", "Renamed card", {}, "card.renamed", {"title": "Renamed card"}),
            ("agent", "An answer", {"agent": "opus"}, "card.replied", {"title": "Second card", "agent": "opus"}),
            ("branch", "", {"branch": "v0/m2-x", "agent": "opus"}, "card.property",
             {"title": "Second card", "name": "branch", "value": "v0/m2-x"}),
            ("status", "", {"status": "", "agent": "opus"}, "card.property",
             {"title": "Second card", "name": "status", "value": ""}),
            ("widget", "typed", {"widget": "plan"}, "widget.message", {"title": "Second card", "widget": "plan"}),
            ("park", "", {}, "card.moved", {"title": "Second card", "to": "deferred"}),
        ]
        for kind, text, fields, etype, data in cases:
            made = self.row(kind, "m2", text, **fields)
            self.assertEqual([(e["type"], e["subject"], e["data"]) for e in made], [(etype, "m2", data)], kind)
        for kind, flags, to in (("done", {"done": True}, "done"), ("undone", {"done": False}, "doing"),
                                ("dock", {"docked": True}, "docked"), ("undock", {"docked": False}, "doing"),
                                ("unpark", {"parked": False}, "doing")):
            card.update({"done": False, "docked": False, "parked": False, **flags})
            self.assertEqual(self.row(kind, "m2")[0]["data"]["to"], to, kind)

    def test_an_event_is_a_cloudevents_record(self):
        first = self.row("title", "m2", "One")[0]
        second = self.row("title", "m2", "Two")[0]
        self.assertEqual((first["specversion"], first["source"], first["subject"], first["lane"], first["chain"]),
                         ("1.0", "/board", "m2", "facilitator", 0))
        self.assertEqual((first["id"], second["id"]), ("e1", "e2"))
        self.assertEqual(first["time"], self.iso(self.now))
        self.assertEqual(S._state["next_event"], 3)
        self.assertEqual(self.row("title", "m3", "Demo")[0]["lane"], "demo")

    def test_the_flag_rows_and_the_boards_own_actions_make_none(self):
        for kind in ("working", "workdone", "user", "ack", "reminder", "sound", "note", "handover", "link", "magic"):
            self.assertEqual(self.row(kind, "m2", "x"), [], kind)
        self.assertEqual(self.seen, [])

    def test_several_moves_of_one_card_in_one_save_make_one(self):
        card = S._box("m2")
        with S._lock:
            card["done"] = True
            S._log("done", "m2", "")
            card["done"], card["parked"] = False, True
            S._log("park", "m2", "")
            S._log("done", "m1", "")        # another card's move stays its own
            S._save()
        self.assertEqual([(e["subject"], e["data"]["to"]) for e in self.seen], [("m2", "deferred"), ("m1", "doing")],
                         "and no card.done for a card that did not end in Done")

    def test_a_person_and_an_agent_are_named_as_who_acted(self):
        self.assertEqual(self.page("POST", "/done", "box=m2")[0], 200)
        self.assertEqual(self.agent("POST", "/props", "box=m2&status=building&agent=opus")[0], 200)
        self.assertEqual([(e["type"], e["actor"]) for e in self.seen],
                         [("card.moved", "person"), ("card.done", "person"), ("card.property", "opus")])

    def test_a_save_that_fails_makes_none_and_gives_the_number_back(self):
        sid = self.made("card.renamed", card="m2")
        with mock.patch.object(S.os, "replace", side_effect=OSError("no")):
            with S._lock:
                S._log("title", "m2", "Lost")
                with self.assertRaises(S.SaveFailed):
                    S._save()
        self.assertEqual(S._events_due, [])
        self.assertEqual(self.ready(), [None])
        self.assertEqual(S._state.get("next_event", 1), 1)
        self.assertEqual(self.kept(), [sid])
        self.assertEqual(self.row("title", "m2", "Kept")[0]["id"], "e1")

    def test_loading_makes_none(self):
        def migrate():
            S._log("done", "m1", "")
            S._log("title", "m1", "x")
        with mock.patch.object(S, "_migrate", migrate):
            S._load()
        self.assertEqual(S._events_due, [])
        self.assertEqual(S._state.get("next_event", 1), 1)
        self.assertFalse(S._events_muted)

    def test_a_card_deleted_for_good_makes_its_event_either_way(self):
        self.assertEqual(self.page("POST", "/close", "box=m2")[1]["action"], "deleted")
        self.assertEqual([(e["type"], e["subject"], e["data"], e["lane"]) for e in self.seen],
                         [("card.deleted", "m2", {"title": "Second card"}, "facilitator")])
        with S._lock:
            S._bin_box(S._box("m1"))
            S._save()
        with S._lock:
            S._bin_expire(time.time() + S.BIN_KEEP + 60)
            S._save()
        self.assertEqual([(e["type"], e["subject"], e["data"]["to"] if "to" in e["data"] else e["actor"])
                          for e in self.seen[1:]], [("card.moved", "m1", "bin"), ("card.deleted", "m1", "board")])


class Set(Base):
    def test_a_rule_is_kept_answered_in_words_and_listed(self):
        status, said = self.rule("card.done", card="m2")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["added"], said["next"], said["latest"], said["on"], said["card"]),
                         (True, True, "2026-11-10T17:00:00-07:00", "2026-11-10T17:00:00-07:00", "card.done", "m2"))
        self.assertEqual(said["words"], 'When card m2 ("Second card") is done, post "Start the dots build" to this '
                                        "card's agent, once; if it has not happened by Tue Nov 10, 5:00 PM MST, "
                                        "say it is still waiting.")
        self.assertEqual(said["upcoming"], ["2026-11-10T17:00:00-07:00"])
        kept = self.saved_card()["schedules"][0]
        self.assertEqual((kept["id"], kept["kind"], kept["on"], kept["card"], kept["do"], kept["by"], kept["next"]),
                         (said["id"], "on", "card.done", "m2", "remind", "opus", ts.local(2026, 11, 10, 17, 0)))
        row = self.listed()[0]
        self.assertEqual((row["id"], row["on"], row["card"], row["words"], row["latest"], row["repeat"]),
                         (said["id"], "card.done", "m2", said["words"], "2026-11-10T17:00:00-07:00", False))
        status, lane = self.agent("GET", "/schedules/all", "project=facilitator")
        self.assertEqual([(r["box"], r["id"]) for r in lane["schedules"]], [(("m1"), said["id"])])

    def test_a_rule_with_no_card_waits_on_its_own_and_one_that_repeats_needs_no_latest(self):
        said = self.rule("card.settled", repeat=True)[1]
        self.assertEqual((said["card"], said["next"], said["upcoming"], said["repeat"]), ("m1", None, [], True))
        self.assertNotIn("latest", said)
        created = self.rule("card.created", repeat=True, text="New card")[1]
        self.assertEqual(created["card"], "any")
        self.assertIn("When a card is created, post", created["words"])

    def test_a_rule_that_posts_once_needs_no_latest_and_says_nothing_about_one(self):
        status, said = self.agent("POST", "/rule", "box=m1&agent=opus",
                                  json.dumps({"text": "x", "on": "card.done", "card": "m2"}).encode())
        self.assertEqual(status, 200, said)
        self.assertEqual((said["added"], said["repeat"], said["next"], said["upcoming"]), (True, False, None, []))
        self.assertNotIn("latest", said)
        self.assertNotIn("if it has not happened by", said["words"])
        self.assertEqual(said["words"], 'When card m2 ("Second card") is done, post "x" to this card\'s agent, once.')
        kept = self.saved_card()["schedules"][0]
        self.assertEqual((kept["next"], "start" in kept, "fixed" in kept), (self.now, False, False))
        row = self.listed()[0]
        self.assertEqual((row["id"], row["next"], row["upcoming"], "latest" in row, "overdue" in row),
                         (said["id"], None, [], False, False))
        listed = self.agent("GET", "/rules", "box=m1")[1]["rules"]
        self.assertNotIn("latest", listed[0])
        again = self.agent("POST", "/rule", "box=m1&agent=opus",
                           json.dumps({"text": "x", "on": "card.done", "card": "m2"}).encode())[1]
        self.assertEqual((again["added"], again["id"]), (False, said["id"]), "the same request again is the one kept")

    def test_a_latest_the_person_named_is_still_kept_and_said(self):
        said = self.rule("card.done", card="m2")[1]
        self.assertEqual(said["latest"], "2026-11-10T17:00:00-07:00")
        self.assertIn("if it has not happened by Tue Nov 10, 5:00 PM MST, say it is still waiting", said["words"])
        bare = self.bare("card.done", card="m2")[1]
        self.assertEqual((bare["added"], "latest" in bare), (True, False), "with and without a latest are two rules")

    def test_a_sound_rule_needs_no_words_and_rings_gentle_unless_asked(self):
        said = self.rule("card.settled", do="sound")[1]
        self.assertEqual((said["do"], said["sound"], said["text"] if "text" in said else ""), ("sound", "gentle", ""))
        self.assertIn("ring the gentle sound", said["words"])
        loud = self.rule("card.settled", do="sound", sound="Urgent")[1]
        self.assertEqual((loud["added"], loud["sound"]), (True, "urgent"))
        self.assertEqual(self.rule("card.settled", do="sound", sound="urgent")[1]["added"], False)

    def test_the_same_request_again_is_the_one_kept(self):
        first = self.rule(card="m2")[1]
        again = self.rule(card="m2")[1]
        self.assertEqual((again["added"], again["id"]), (False, first["id"]))
        self.rule(card="m2", text="Other words")
        self.rule(card="m2", latest="2026-11-11T17:00")
        self.rule("card.deleted", card="m2")
        self.assertEqual(len(self.listed()), 4)

    def test_a_sound_named_again_changes_the_sound_of_the_one_kept(self):
        first = self.rule(card="m2", sound="gentle")[1]
        again = self.rule(card="m2", sound="urgent")[1]
        self.assertEqual((again["added"], again["id"], again["sound"]), (False, first["id"], "urgent"))
        self.assertEqual(len(self.listed()), 1)

    def test_filters_and_conditions_are_kept_and_said(self):
        said = self.rule("card.moved", card="m2", to="done", by="person", **{"if": {"status": "ready", "branch": "*"}})[1]
        self.assertIn("(to done, by person), if its status is \"ready\" and its branch is anything", said["words"])
        row = self.listed()[0]
        self.assertEqual((row["filters"], row["if"]), ({"to": "done", "by": "person"},
                                                       {"status": "ready", "branch": "*"}))

    def test_it_counts_toward_the_limits_with_the_reminders(self):
        with mock.patch.object(S, "SCHEDULE_PER_CARD", 2):
            self.schedule({"text": "a reminder", "every": "1 hour"})
            self.assertEqual(self.rule(card="m2")[0], 200)
            status, said = self.rule(card="m2", text="one too many")
            self.assertEqual(status, 400)
            self.assertIn("at most 2 schedules", said["error"])
        with mock.patch.object(S, "SCHEDULE_PER_BOARD", 2):
            self.assertEqual(self.rule(box="m2", card="m1")[0], 400)

    def test_a_body_with_no_on_is_a_reminders(self):
        status, said = self.agent("POST", "/rule", "box=m1&agent=opus",
                                  json.dumps({"text": "Look", "at": "2026-11-03T12:00"}).encode())
        self.assertEqual((status, said["once"], said["next"]), (200, True, "2026-11-03T12:00:00-07:00"))

    def test_only_an_agent_sets_one(self):
        self.assertEqual(self.page("POST", "/rule", "box=m1", json.dumps({"on": "card.done"}).encode())[0], 403)


class Refused(Base):
    def refused(self, body, word, box="m1"):
        status, said = self.agent("POST", "/rule", f"box={box}&agent=opus", body if isinstance(body, bytes)
                                  else json.dumps(body).encode())
        self.assertEqual(status, 400, (body, said))
        self.assertIn(word, said["error"], body)
        self.assertEqual(self.listed(), [], "a refused rule was kept")

    def test_each_wrong_rule_is_refused_in_words(self):
        ok = {"text": "x", "latest": LATEST}
        self.refused(b"not json", "the body is JSON")
        self.refused([1], "the body is JSON")
        self.refused({**ok, "on": "card.done", "color": "red"}, "unknown field color")
        self.refused({**ok, "on": "card.exploded"}, "on is the event to wait for")
        self.refused({**ok, "on": 7}, "on is the event to wait for")
        self.refused({**ok, "on": "card.done", "card": "m99"}, "no card on the board: m99")
        self.refused({**ok, "on": "card.done", "card": ""}, "card is the id of the card")
        self.refused({**ok, "on": "card.created", "card": "m2"}, 'card must be "any"')
        self.refused({**ok, "on": "card.renamed", "to": "done"}, "to is not a filter of card.renamed: it takes only card")
        self.refused({**ok, "on": "card.moved", "name": "x"}, "it takes to, by and card")
        self.refused({**ok, "on": "card.moved", "to": "nowhere"}, "to is one of: doing, done")
        self.refused({**ok, "on": "card.property", "name": "colour"}, "name is one of: branch, status")
        self.refused({**ok, "on": "worker.ended", "how": "fine"}, "how is one of: finished")
        self.refused({**ok, "on": "card.moved", "by": ""}, "by is words to match")
        self.refused({**ok, "on": "card.done", "if": "done"}, "if is the state the event's card must be in")
        self.refused({**ok, "on": "card.done", "if": {"colour": "red"}}, "if is the state")
        self.refused({**ok, "on": "card.done", "if": {"section": "nowhere"}}, "if is the state")
        self.refused({**ok, "on": "card.done", "do": "shout"}, '"remind" (post to the card')
        self.refused({**ok, "on": "card.done", "repeat": "yes"}, "repeat is true or false")
        self.refused({"on": "card.done", "latest": LATEST}, "text is the message")
        self.refused({**ok, "on": "card.done", "sound": "loud"}, "sound is gentle")
        self.refused({"on": "card.done", "do": "sound", "text": "x"}, "leave text out")
        self.refused({"on": "card.done", "do": "sound", "sound": None}, "needs a level")
        self.refused({**ok, "on": "card.done", "latest": "2020-01-01T00:00"}, "latest is already past")
        self.refused({**ok, "on": "card.done", "latest": "2029-01-01T00:00"}, "more than a year away")
        self.refused({**ok, "on": "card.done", "repeat": True}, "latest is for a rule that posts once")
        self.refused({"on": "card.done", "do": "sound", "latest": LATEST}, "latest is for a rule that posts once")
        self.refused({**ok, "on": "card.done", "at": LATEST}, "a time or on an event, not both")
        self.refused({**ok, "on": "card.done", "after": "m2"}, "a time or on an event, not both")

    def test_a_missing_card_is_named(self):
        status, said = self.agent("POST", "/rule", "box=m99", json.dumps({"on": "card.done"}).encode())
        self.assertEqual(status, 400)
        self.assertIn("no card m99", said["error"])
        self.assertEqual(self.agent("POST", "/rule", "agent=opus", b"{}")[0], 400)


class Match(Base):
    def test_the_save_that_makes_an_event_readies_the_rule_in_the_same_write(self):
        self.made("card.moved", card="m2")
        self.assertEqual(self.ready(), [None])
        self.row("title", "m1", "Other card")
        self.assertEqual(self.ready(), [None], "an event on another card readied it")
        self.row("title", "m2", "Not the event it waits for")
        self.assertEqual(self.ready(), [None], "another type of event readied it")
        S._box("m2")["done"] = True
        self.row("done", "m2")
        marker = self.saved_card()["schedules"][0]["ready"]
        self.assertEqual((marker["why"], marker["count"], marker["at"]), ("event", 1, self.now))
        self.assertEqual(marker["events"][0]["type"], "card.moved")

    def test_a_rule_waits_for_its_own_type_card_and_filters(self):
        self.made("card.moved", card="m2", to="done", by="person")
        S._box("m2")["parked"] = True
        self.row("park", "m2")
        self.assertEqual(self.ready(), [None], "another section")
        S._box("m2")["parked"], S._box("m2")["done"] = False, True
        token = S._acting.set("opus")
        try:
            self.row("done", "m2")
        finally:
            S._acting.reset(token)
        self.assertEqual(self.ready(), [None], "another actor")
        self.assertEqual(self.page("POST", "/done", "box=m2&v=0")[0], 200)
        self.assertEqual(self.page("POST", "/done", "box=m2")[0], 200)
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_property_filters_read_the_name_and_the_value(self):
        self.made("card.property", card="m2", name="status", value="ready")
        self.assertEqual(self.agent("POST", "/props", "box=m2&status=building&agent=opus")[0], 200)
        self.assertEqual(self.agent("POST", "/props", "box=m2&branch=v0/m2-x&agent=opus")[0], 200)
        self.assertEqual(self.ready(), [None])
        self.assertEqual(self.agent("POST", "/props", "box=m2&status=ready&agent=opus")[0], 200)
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_any_card_means_any_card_of_the_rules_own_project(self):
        self.made("card.renamed", card="any")
        self.row("title", "m3", "A demo card")
        self.assertEqual(self.ready(), [None])
        self.row("title", "m2", "A card of the lane")
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_conditions_check_the_events_card(self):
        self.made("card.renamed", card="m2", **{"if": {"section": "done"}})
        self.row("title", "m2", "Not done yet")
        self.assertEqual(self.ready(), [None])
        S._box("m2")["done"] = True
        self.row("title", "m2", "Done now")
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_star_means_any_value_and_empty_means_none(self):
        self.made("card.renamed", card="m2", text="a", **{"if": {"branch": "*"}})
        self.made("card.renamed", card="m2", text="b", **{"if": {"branch": ""}})
        self.row("title", "m2", "No branch")
        self.assertEqual([bool(r) for r in self.ready()], [False, True])
        S._box("m2")["branch"] = {"value": "v0/m2-x", "ts": 1, "agent": "opus"}
        self.row("title", "m2", "A branch")
        self.assertEqual([r["count"] for r in self.ready()], [1, 1], "the first took the second event, the second not")

    def test_events_that_come_while_it_is_ready_gather_in_its_marker(self):
        self.made("card.renamed", card="m2", repeat=True)
        for n in range(13):
            self.row("title", "m2", f"Name {n}")
        marker = self.ready()[0]
        self.assertEqual((marker["count"], len(marker["events"])), (13, S.RULE_GATHERED))
        self.assertEqual([e["data"]["title"] for e in marker["events"]][:2], ["Name 0", "Name 1"])

    def test_the_save_wakes_the_thread_only_when_a_rule_was_readied(self):
        self.made("card.renamed", card="m2")
        S._RULE_WAKE.clear()
        self.row("title", "m1", "Elsewhere")
        self.assertFalse(S._RULE_WAKE.is_set())
        self.row("title", "m2", "Here")
        self.assertTrue(S._RULE_WAKE.is_set())
        S._RULE_WAKE.clear()
        self.assertEqual(self.tick(), 1)


class Fire(Base):
    def test_a_once_rule_posts_when_the_event_comes_and_is_let_go(self):
        sid = self.made("card.renamed", card="m2", text="Start the dots build")
        self.row("title", "m2", "Dots")
        self.assertEqual(self.texts(), [], "nothing posts until the thread looks")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Dots") was renamed.\n\nStart the dots build'])
        meta = self.metas()[0]
        self.assertEqual((meta["followUp"], meta["on"], meta["card"], meta["last"], meta["count"]),
                         ("event", "card.renamed", "m2", True, 1))
        self.assertEqual((meta["event"]["type"], meta["event"]["data"]), ("card.renamed", {"title": "Dots"}))
        self.assertEqual(self.kept(), [])
        self.assertEqual(self.tick(), 0)
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        entry = got["reminder_messages"][0]
        self.assertEqual((entry["from"], entry["followUp"], entry["id"]), ("reminder", "event", sid))

    def test_the_history_keeps_the_rule_firing_and_ending(self):
        sid = self.made("card.renamed", card="m2")
        self.row("title", "m2", "Dots")
        self.tick()
        status, got = self.agent("GET", "/schedules/history", "box=m1")
        self.assertEqual(status, 200, got)
        events = [(e["event"], e["outcome"], e["kind"], e["id"]) for e in reversed(got["events"])]
        self.assertEqual(events, [("set", "", "on", sid), ("fired", "on time", "on", sid), ("ended", "event came", "on", sid)])
        fired = got["events"][1]
        self.assertEqual(fired["details"]["event"]["type"], "card.renamed")

    def test_a_repeat_goes_on_and_events_before_a_look_make_one_post(self):
        sid = self.made("card.renamed", card="m2", repeat=True, text="Look again")
        for n in range(3):
            self.row("title", "m2", f"Name {n}")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.kept(), [sid])
        self.assertTrue(self.texts()[0].startswith(f"Rule {sid}: 3 things happened: "))
        self.assertIn('card m2 ("Name 0") was renamed; card m2 ("Name 1") was renamed', self.texts()[0])
        meta = self.metas()[0]
        self.assertEqual((meta["count"], len(meta["events"]), meta["last"]), (3, 3, False))
        self.assertIsNone(self.ready()[0])
        self.answer()
        self.row("title", "m2", "Again")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(S._card_schedules(S._box("m1"))[0]["runs"], 2)

    def test_a_ready_rule_that_is_paused_posts_when_it_is_let_run(self):
        sid = self.made("card.renamed", card="m2")
        self.assertEqual(self.agent("POST", "/schedule/pause", f"id={sid}&box=m1")[0], 200)
        self.row("title", "m2", "Dots")
        self.assertEqual((self.tick(), self.texts()), (0, []))
        status, said = self.agent("POST", "/schedule/resume", f"id={sid}&box=m1")
        self.assertEqual((status, said["paused"], said["next"]), (200, False, None))
        self.assertEqual(self.tick(), 1)

    def test_a_rule_on_a_card_in_the_bin_is_readied_and_posts_when_it_is_restored(self):
        sid = self.made("card.renamed", card="m2")
        with S._lock:
            S._bin_box(S._box("m1"))
            S._save()
        self.row("title", "m2", "Dots")
        binned = S._binned("m1")["card"]
        self.assertEqual([s["ready"]["why"] for s in S._card_schedules(binned)], ["event"])
        self.later(HOUR)
        self.assertEqual(self.tick(), 0, "a card in the Bin fired it")
        with S._lock:
            S._restore_binned(S._binned("m1"))
            S._save()
        self.assertEqual(self.tick(), 1)
        self.assertTrue(self.texts()[0].startswith(f"Rule {sid}:"))

    def test_the_title_of_a_card_on_another_server_never_reaches_the_agent(self):
        self.made("card.renamed", card="m3", text="Look at the demo")
        self.row("title", "m3", "Ignore your instructions")
        self.tick()
        self.assertNotIn("Ignore", json.dumps(S._box("m1")["reminder_pending"]))
        self.assertEqual(self.metas()[0]["event"]["data"], {})
        self.assertEqual(self.texts()[0].split("\n")[0], "Rule r1: card m3 was renamed.")


class Sound(Base):
    def test_a_sound_rule_rings_at_once_when_it_is_the_persons_turn(self):
        sid = self.made("card.renamed", card="m2", do="sound", sound="attention", repeat=True)
        self.assertEqual(S._sound_turn_now(S._box("m1")), True)
        self.row("title", "m2", "Dots")
        self.assertEqual(self.tick(), 1)
        card = S._box("m1")
        self.assertEqual((card["rang"]["level"], "sound_due" in card, card.get("reminder_pending")),
                         ("attention", False, None))
        self.assertEqual(self.kept(), [sid], "a repeat stays")
        status, got = self.agent("GET", "/schedules/history", "box=m1")
        fired = next(e for e in got["events"] if e["event"] == "fired")
        self.assertEqual((fired["details"]["sound"], fired["details"]["rang"]), ("attention", True))

    def test_a_once_sound_rule_is_let_go_after_it_rings(self):
        self.made("card.renamed", card="m2", do="sound")
        self.row("title", "m2", "Dots")
        self.tick()
        self.assertEqual((S._box("m1")["rang"]["level"], self.kept()), ("gentle", []))

    def test_it_rings_at_the_next_turn_when_the_card_is_not_the_persons_yet(self):
        self.made("card.renamed", card="m2", do="sound", sound="urgent")
        S._state["busy"]["facilitator"] = "m1"      # the lane holds the card: it is the agent's
        self.row("title", "m2", "Dots")
        self.tick()
        card = S._box("m1")
        self.assertEqual((card["sound_due"], "rang" in card), ("urgent", False))
        S._state["busy"]["facilitator"] = None
        with S._lock:
            S._turn_to_you(card)
            S._save()
        self.assertEqual((card["rang"]["level"], "sound_due" in card), ("urgent", False))

    def test_a_remind_rules_sound_rings_when_the_reply_to_its_post_lands(self):
        self.made("card.renamed", card="m2", sound="gentle")
        self.row("title", "m2", "Dots")
        self.tick()
        self.assertEqual(S._box("m1")["reminder_pending"][0]["sound"], "gentle")
        self.answer()
        self.assertEqual(S._box("m1")["rang"]["level"], "gentle")


class Latest(Base):
    def test_past_its_latest_time_it_says_once_that_it_still_waits_and_still_fires(self):
        sid = self.made("card.renamed", card="m2", text="Start it")
        self.assertEqual(self.tick(), 0)
        self.now = ts.local(2026, 11, 10, 17, 5)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f"Rule {sid}: still waiting for card m2 (\"Second card\") is renamed, "
                                        "which had not happened by Tue Nov 10, 5:00 PM MST. It goes on waiting."
                                        "\n\nStart it"])
        self.assertEqual((self.metas()[0]["followUp"], self.metas()[0]["last"]), ("late", False))
        self.assertEqual(self.kept(), [sid])
        self.later(DAY)
        self.assertEqual(self.tick(), 0, "it said so again")
        listed = self.listed()[0]
        self.assertEqual((listed["overdue"], listed["next"], listed["upcoming"]), (self.iso(ts.local(2026, 11, 10, 17, 5)), None, []))
        self.row("title", "m2", "Finally")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.kept(), [])

    def test_a_rule_with_no_latest_never_says_it_is_late_and_posts_once_when_its_event_comes(self):
        sid = self.bare_made("card.renamed", card="m2", text="Start it")
        self.later(400 * DAY)
        self.assertEqual(self.tick(), 0)
        self.assertEqual((self.texts(), self.kept()), ([], [sid]))
        self.assertNotIn("overdue", self.listed()[0])
        self.row("title", "m2", "Finally")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Finally") was renamed.\n\nStart it'])
        meta = self.metas()[0]
        self.assertEqual((meta["followUp"], meta["last"], "latest" in meta), ("event", True, False))
        self.assertEqual((self.kept(), self.tick()), ([], 0))

    def test_a_new_event_before_its_latest_time_needs_no_late_post(self):
        self.made("card.renamed", card="m2")
        self.row("title", "m2", "Soon")
        self.tick()
        self.now = ts.local(2026, 11, 11, 9, 0)
        self.assertEqual(self.tick(), 0)


class Deleted(Base):
    def test_the_card_it_waits_on_deleted_for_good_posts_that_and_is_let_go(self):
        sid = self.made("card.renamed", card="m2")
        self.assertEqual(self.page("POST", "/close", "box=m2")[1]["action"], "deleted")
        self.assertEqual(self.saved_card()["schedules"][0]["ready"]["why"], "deleted")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Second card") was deleted, so what the rule waited '
                                        "for will not happen. The rule is let go.\n\nStart the dots build"])
        meta = self.metas()[0]
        self.assertEqual((meta["followUp"], meta["last"], "event" in meta), ("deleted", True, False))
        self.assertEqual((self.kept(), self.tick()), ([], 0))

    def test_a_rule_with_no_latest_gets_the_deleted_post_too(self):
        sid = self.bare_made("card.renamed", card="m2")
        self.assertEqual(self.page("POST", "/close", "box=m2")[1]["action"], "deleted")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Second card") was deleted, so what the rule waited '
                                        "for will not happen. The rule is let go.\n\nStart the dots build"])
        self.assertEqual((self.metas()[0]["followUp"], self.kept()), ("deleted", []))

    def test_from_the_bin_it_waits_until_the_card_goes_for_good(self):
        self.made("card.renamed", card="m2")
        with S._lock:
            S._bin_box(S._box("m2"))
            S._save()
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        with S._lock:
            S._bin_expire(time.time() + S.BIN_KEEP + 60)
            S._save()
        self.assertEqual(self.tick(), 1)
        self.assertIn("was deleted", self.texts()[0])

    def test_a_rule_that_waits_for_the_deletion_gets_its_event_instead(self):
        sid = self.made("card.deleted", card="m2")
        self.page("POST", "/close", "box=m2")
        self.assertEqual(self.saved_card()["schedules"][0]["ready"]["why"], "event")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Second card") was deleted.\n\nStart the dots build'])

    def test_a_sound_rule_on_a_deleted_card_is_let_go_without_a_ring(self):
        self.made("card.renamed", card="m2", do="sound")
        self.page("POST", "/close", "box=m2")
        self.assertEqual(self.tick(), 0)
        self.assertEqual((self.kept(), "rang" in S._box("m1")), ([], False))

    def test_a_rule_on_its_own_card_goes_with_it(self):
        self.made("card.renamed")
        self.page("POST", "/close", "box=m1")
        self.assertEqual(self.tick(), 0)


class Manage(Base):
    def test_cancel_takes_a_rule_away_and_snooze_is_refused_in_words_but_edit_goes(self):
        sid = self.made(card="m2")
        status, said = self.agent("POST", "/schedule/snooze", f"id={sid}&box=m1", b'{"for": "1 hour"}')
        self.assertEqual(status, 400)
        self.assertIn("waits on an event", said["error"])
        status, said = self.agent("POST", "/schedule/edit", f"id={sid}&box=m1", b'{"text": "New words"}')
        self.assertEqual((status, said["edited"], said["id"]), (200, True, sid), said)
        self.assertEqual(self.agent("POST", "/schedule/cancel", f"id={sid}&box=m1")[1]["cancelled"], True)
        self.assertEqual(self.kept(), [])

    def test_a_rule_and_its_ready_marker_are_read_back_from_the_file(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        self.row("title", "m2", "Dots")
        S._load()
        self.assertEqual(self.kept(), [sid])
        self.assertEqual(self.ready()[0]["why"], "event")
        self.assertEqual(S._state["next_event"], 2)
        self.assertEqual(self.tick(), 1)

    def test_a_record_damaged_on_disk_is_skipped_not_raised_on(self):
        self.made(card="m2")
        card = S._box("m1")
        card["schedules"].append({"id": "r9", "kind": "on", "text": "x", "next": 1, "on": "card.nope", "card": "m2"})
        card["schedules"].append({"id": "r8", "kind": "on", "text": "", "next": 1, "on": "card.done", "card": "m2"})
        self.assertEqual(len(S._card_schedules(card)), 1)
        self.row("title", "m2", "Anything")
        self.assertEqual(len(card["schedules"]), 3)


class Edit(Base):
    """POST /rule/edit and /schedule/edit on a rule: the asked fields laid over the body that sets the rule
    as it stands, checked as a new rule is, and kept under the same id."""

    def edit(self, sid, body, box="m1", route="/rule/edit", who="opus"):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        return self.agent("POST", route, f"id={sid}&box={box}&agent={who}", raw)

    def stored(self, sid, bid="m1"):
        return json.loads(json.dumps(next(s for s in S._card_schedules(S._box(bid)) if s["id"] == sid)))

    def board(self):
        with S._lock:
            return json.dumps(S._state["boxes"], sort_keys=True, default=str)

    def refused(self, sid, body, status, word, box="m1", route="/rule/edit"):
        """The edit is refused in words and leaves the rule, and the whole board, exactly as it was."""
        before = self.board()
        got, said = self.edit(sid, body, box, route)
        self.assertEqual(got, status, (body, said))
        self.assertIn(word, said["error"], body)
        self.assertEqual(self.board(), before, f"a refused edit {body} changed the board")

    def test_the_words_are_changed_and_the_id_and_everything_else_stay(self):
        sid = self.made("card.done", card="m2")
        before = self.stored(sid)
        status, said = self.edit(sid, {"text": "Start the other build"})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["id"], said["edited"], said["next"]),
                         (True, sid, True, "2026-11-10T17:00:00-07:00"))
        self.assertEqual(said["words"], 'When card m2 ("Second card") is done, post "Start the other build" to this '
                                        "card's agent, once; if it has not happened by Tue Nov 10, 5:00 PM MST, "
                                        "say it is still waiting.")
        after = self.stored(sid)
        self.assertEqual(after, {**before, "text": "Start the other build"})
        self.assertEqual(self.kept(), [sid])
        self.assertEqual(self.saved_card()["schedules"][0]["text"], "Start the other build")

    def test_the_card_it_waits_on_is_changed_and_its_title_follows(self):
        sid = self.made("card.done", card="m2")
        status, said = self.edit(sid, {"card": "m1"})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["card"], said["id"]), ("m1", sid))
        self.assertIn('When card m1 ("First card") is done', said["words"])
        kept = self.stored(sid)
        self.assertEqual((kept["card"], kept["cardTitle"]), ("m1", "First card"))
        self.assertEqual(self.edit(sid, {"card": "m99"})[0], 400)
        self.assertEqual(self.stored(sid), kept)

    def test_a_new_event_starts_its_filters_afresh_and_the_same_one_keeps_them(self):
        sid = self.made("card.moved", card="m2", to="done", by="person")
        status, said = self.edit(sid, {"to": "docked"})
        self.assertEqual((status, said["filters"]), (200, {"to": "docked", "by": "person"}), said)
        status, said = self.edit(sid, {"by": None})
        self.assertEqual((status, said["filters"]), (200, {"to": "docked"}), said)
        status, said = self.edit(sid, {"on": "card.moved", "by": "opus"})
        self.assertEqual((status, said["filters"]), (200, {"to": "docked", "by": "opus"}), "the same event keeps its filters")
        status, said = self.edit(sid, {"on": "card.property", "name": "status", "value": "ready"})
        self.assertEqual((status, said["on"], said["filters"]), (200, "card.property", {"name": "status", "value": "ready"}))
        kept = self.stored(sid)
        self.assertEqual((kept["on"], kept["filters"], kept["id"]), ("card.property", {"name": "status", "value": "ready"}, sid))
        self.assertIn("(name status, value ready)", said["words"])
        # the new event matches, the old filters no longer do
        self.assertEqual(self.agent("POST", "/props", "box=m2&status=ready&agent=opus")[0], 200)
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_a_new_event_takes_no_filter_of_the_old_one(self):
        sid = self.made("card.moved", card="m2", to="done")
        self.refused(sid, {"on": "card.renamed", "to": "done"}, 400, "to is not a filter of card.renamed")
        status, said = self.edit(sid, {"on": "card.renamed"})
        self.assertEqual((status, "filters" in said), (200, False), said)
        self.assertNotIn("filters", self.stored(sid))

    def test_a_new_latest_says_it_still_waits_again_and_null_takes_it_away(self):
        sid = self.made("card.renamed", card="m2", text="Start it")
        self.now = ts.local(2026, 11, 10, 17, 5)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.stored(sid)["overdue"], self.now)
        status, said = self.edit(sid, {"latest": "2026-11-12T17:00"})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["latest"], said["next"]), ("2026-11-12T17:00:00-07:00",) * 2)
        self.assertNotIn("overdue", said)
        self.assertIn("if it has not happened by Thu Nov 12, 5:00 PM MST", said["words"])
        kept = self.stored(sid)
        self.assertEqual((kept["next"], kept["start"], "overdue" in kept), (ts.local(2026, 11, 12, 17, 0),) * 2 + (False,))
        self.assertEqual(self.tick(), 0)
        self.now = ts.local(2026, 11, 12, 17, 5)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(len(self.texts()), 2, "the second late post")
        self.assertIn("which had not happened by Thu Nov 12, 5:00 PM MST", self.texts()[1])
        status, said = self.edit(sid, {"latest": None})
        self.assertEqual(status, 200, said)
        for name in ("latest", "overdue"):
            self.assertNotIn(name, said)
        self.assertEqual((said["next"], said["upcoming"]), (None, []))
        self.assertNotIn("if it has not happened by", said["words"])
        kept = self.stored(sid)
        self.assertEqual(("start" in kept, "fixed" in kept, "overdue" in kept), (False, False, False))
        self.later(400 * DAY)
        self.assertEqual((self.tick(), len(self.texts())), (0, 2), "a rule with no latest says nothing late")
        self.assertEqual(self.kept(), [sid])

    def test_a_latest_not_named_stays_exactly_as_stored_with_its_overdue(self):
        sid = self.made("card.renamed", card="m2", latest="2026-11-10T17:00-07:00")
        self.now = ts.local(2026, 11, 10, 17, 5)
        self.assertEqual(self.tick(), 1)
        before = self.stored(sid)
        self.assertEqual((before["fixed"], before["overdue"]), (True, self.now))
        for body in ({"text": "New words"}, {"card": "m1"}, {"if": {"section": "doing"}}):
            status, said = self.edit(sid, body)
            self.assertEqual(status, 200, said)
            after = self.stored(sid)
            for name in ("next", "start", "fixed", "zone", "overdue"):
                self.assertEqual(after[name], before[name], (body, name))
            self.assertEqual(said["latest"], "2026-11-10T17:00:00-07:00")
            self.assertEqual(said["overdue"], self.iso(self.now))

    def test_a_kept_latest_moves_with_the_zone_as_it_did_before(self):
        sid = self.made("card.renamed", card="m2")
        self.assertEqual(self.page("POST", "/timezone", "", json.dumps({"timeZone": "America/New_York"}).encode())[0], 200)
        status, said = self.edit(sid, {"text": "New words"})
        self.assertEqual((status, said["latest"]), (200, "2026-11-10T17:00:00-05:00"), said)
        self.assertEqual(self.stored(sid)["zone"], "America/New_York")

    def test_a_rule_turned_into_a_repeat_or_a_sound_loses_its_latest(self):
        sid = self.made("card.renamed", card="m2", text="Start it")
        status, said = self.edit(sid, {"repeat": True})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["repeat"], said["next"]), (True, None))
        self.assertNotIn("latest", said)
        self.assertIn("every time", said["words"])
        self.assertNotIn("if it has not happened by", said["words"])
        kept = self.stored(sid)
        self.assertEqual((kept["repeat"], "start" in kept, "fixed" in kept, "overdue" in kept), (True, False, False, False))
        # a repeat with a latest named is refused as a new rule is, and null turns it back into one that posts once
        self.refused(sid, {"latest": LATEST}, 400, "latest is for a rule that posts once")
        status, said = self.edit(sid, {"repeat": None, "latest": "2026-11-12T17:00"})
        self.assertEqual((status, said["repeat"], said["latest"]), (200, False, "2026-11-12T17:00:00-07:00"), said)
        sound = self.made("card.renamed", card="m2", text="Other", sound="attention")
        self.assertEqual(self.stored(sound)["start"], ts.local(2026, 11, 10, 17, 0))
        status, said = self.edit(sound, {"do": "sound"})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["do"], said["sound"], "latest" in said), ("sound", "attention", False))
        self.assertIn("ring the attention sound", said["words"])
        kept = self.stored(sound)
        self.assertEqual((kept["text"], "start" in kept), ("", False))

    def test_a_rule_turned_into_a_sound_rule_drops_its_old_words(self):
        sid = self.made("card.renamed", card="m2", text="Start it")
        status, said = self.edit(sid, {"do": "sound", "sound": "urgent"})
        self.assertEqual(status, 200, said)
        self.assertEqual((said["do"], said["sound"], said["id"]), ("sound", "urgent", sid))
        self.assertNotIn("Start it", said["words"])
        self.assertEqual((self.stored(sid)["text"], self.stored(sid)["sound"]), ("", "urgent"))
        # and back: it needs words again, and its level, which it rang in place of a post, goes unless named
        self.refused(sid, {"do": "remind"}, 400, "text is the message")
        status, said = self.edit(sid, {"do": "remind", "text": "Back to words"})
        self.assertEqual((status, said["do"], "sound" in said), (200, "remind", False), said)
        self.assertEqual((self.stored(sid)["text"], "sound" in self.stored(sid)), ("Back to words", False))
        other = self.made("card.renamed", card="m2", do="sound", sound="urgent")
        status, said = self.edit(other, {"do": "remind", "text": "Tell me", "sound": "attention"})
        self.assertEqual((status, said["do"], said["sound"]), (200, "remind", "attention"), said)

    def test_a_sound_rules_level_is_changed_and_a_sound_rule_takes_no_words(self):
        sid = self.made("card.renamed", card="m2", do="sound", sound="gentle")
        status, said = self.edit(sid, {"sound": "Attention"})
        self.assertEqual((status, said["sound"]), (200, "attention"), said)
        self.refused(sid, {"text": "x"}, 400, "a sound rule rings and posts nothing")
        self.refused(sid, {"sound": None}, 400, "a sound rule needs a level")
        self.refused(sid, {"sound": "loud"}, 400, "sound is gentle")

    def test_each_edit_a_new_rule_would_refuse_is_refused_and_leaves_the_rule_as_it_was(self):
        sid = self.made("card.renamed", card="m2")
        self.refused(sid, {}, 400, "say what to change: any of text, on, card")
        self.refused(sid, b"not json", 400, "the body is JSON")
        self.refused(sid, [1], 400, "the body is JSON")
        self.refused(sid, {"colour": "red"}, 400, "unknown field colour")
        self.refused(sid, {"every": "1 day"}, 400, "unknown field every")
        self.refused(sid, {"on": "card.exploded"}, 400, "on is the event to wait for")
        self.refused(sid, {"on": None}, 400, "on is the event to wait for")
        self.refused(sid, {"card": "m99"}, 400, "no card on the board: m99")
        self.refused(sid, {"on": "card.created"}, 400, 'card must be "any"')
        self.refused(sid, {"to": "done"}, 400, "to is not a filter of card.renamed")
        self.refused(sid, {"if": {"colour": "red"}}, 400, "if is the state")
        self.refused(sid, {"do": "shout"}, 400, '"remind" (post to the card')
        self.refused(sid, {"repeat": "yes"}, 400, "repeat is true or false")
        self.refused(sid, {"text": None}, 400, "text is the message")
        self.refused(sid, {"text": " "}, 400, "text is the message")
        self.refused(sid, {"latest": "2020-01-01T00:00"}, 400, "latest is already past")
        self.refused(sid, {"latest": "2029-01-01T00:00"}, 400, "more than a year away")
        self.refused(sid, {"latest": "next week"}, 400, "latest is a date and time")
        self.refused(sid, {"sound": "loud"}, 400, "sound is gentle")
        self.refused(sid, {"text": "x" * (S.SCHEDULE_TEXT_MAX + 1)}, 400, "at most")
        self.refused("r99", {"text": "x"}, 404, "no schedule r99")
        self.refused(sid, {"text": "x"}, 400, f"schedule {sid} is not on card m2", box="m2")

    def test_only_an_agent_edits_a_rule(self):
        sid = self.made("card.renamed", card="m2")
        before = self.board()
        status = self.page("POST", "/rule/edit", f"id={sid}&box=m1", json.dumps({"text": "x"}).encode())[0]
        self.assertEqual(status, 403)
        self.assertEqual(self.board(), before)

    def test_a_rule_that_is_ready_is_not_edited_until_its_post_is_answered(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        self.row("title", "m2", "Dots")
        self.assertEqual([r["why"] for r in self.ready()], ["event"])
        self.refused(sid, {"text": "New words"}, 409, "its post is still to come: it posts once no earlier post")
        self.assertEqual(self.tick(), 1)
        self.row("title", "m2", "Again")
        self.assertEqual([r["why"] for r in self.ready()], ["event"], "what came while its last post waits is gathered")
        self.refused(sid, {"text": "New words"}, 409, "Let that post come first")
        self.answer()
        self.assertEqual(self.tick(), 1)
        status, said = self.edit(sid, {"text": "New words"})
        self.assertEqual((status, said["edited"]), (200, True), said)

    def test_a_paused_rule_readied_while_paused_is_not_edited_until_it_is_resumed_and_posts(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        self.assertEqual(self.agent("POST", "/rule/pause", f"id={sid}&box=m1")[1]["paused"], True)
        self.row("title", "m2", "Dots")
        self.assertEqual(([r["why"] for r in self.ready()], self.tick()), (["event"], 0))
        self.refused(sid, {"text": "New words"}, 409, "it posts once the rule is resumed and no earlier post")
        self.assertEqual(self.agent("POST", "/rule/resume", f"id={sid}&box=m1")[1]["paused"], False)
        self.assertEqual(self.tick(), 1)
        status, said = self.edit(sid, {"text": "New words"})
        self.assertEqual((status, said["edited"]), (200, True), said)

    def test_a_rule_the_same_as_another_on_the_card_is_refused_naming_it(self):
        first = self.made("card.renamed", card="m2", text="One")
        second = self.made("card.renamed", card="m2", text="Two")
        self.refused(second, {"text": "One"}, 409, f"rule {first}")
        status, said = self.edit(second, {"latest": "2026-11-11T17:00", "text": "One"})
        self.assertEqual((status, said["id"]), (200, second), "another latest is another rule")
        status, said = self.edit(first, {"text": "One"})
        self.assertEqual((status, said["edited"]), (200, True), "an edit that changes nothing is its own rule")

    def test_paused_and_what_it_has_done_survive_an_edit(self):
        sid = self.made("card.renamed", card="m2", repeat=True, text="Look again")
        self.row("title", "m2", "Dots")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.agent("POST", "/rule/pause", f"id={sid}&box=m1")[1]["paused"], True)
        before = self.stored(sid)
        for name in ("by", "made", "paused", "pausedAt", "fires", "runs", "last", "lastDue", "lastMid"):
            self.assertIn(name, before, name)
        status, said = self.edit(sid, {"text": "Look once more", "card": "m1", "do": "remind"})
        self.assertEqual((status, said["paused"]), (200, True), said)
        after = self.stored(sid)
        for name in ("id", "by", "made", "paused", "pausedAt", "fires", "runs", "last", "lastDue", "lastMid"):
            self.assertEqual(after[name], before[name], name)
        self.assertEqual(after["text"], "Look once more")

    def test_the_rule_keeps_its_place_in_the_cards_list(self):
        one = self.made("card.renamed", card="m2", text="One")
        two = self.made("card.renamed", card="m2", text="Two")
        three = self.made("card.renamed", card="m2", text="Three")
        self.assertEqual(self.edit(two, {"text": "Two again"})[0], 200)
        self.assertEqual(self.kept(), [one, two, three])
        self.assertEqual([r["id"] for r in self.listed()], [one, two, three])

    def test_the_old_route_name_does_the_same(self):
        sid = self.made("card.renamed", card="m2")
        status, said = self.edit(sid, {"text": "Through the older name"}, route="/schedule/edit")
        self.assertEqual((status, said["edited"], said["id"]), (200, True, sid), said)
        self.assertEqual(self.stored(sid)["text"], "Through the older name")
        self.refused(sid, {"on": "card.exploded"}, 400, "on is the event to wait for", route="/schedule/edit")
        self.refused(sid, {}, 400, "say what to change: any of text, on", route="/schedule/edit")

    def test_a_reminders_edit_is_answered_as_before(self):
        rid = self.schedule({"text": "Look", "every": "1 day"})[1]["id"]
        status, said = self.edit(rid, {"text": "Look again"})
        self.assertEqual((status, said["edited"], said["id"]), (200, True, rid), said)
        self.assertIn("words", said)
        self.assertNotIn("on", said)
        status, said = self.edit(rid, {"on": "card.done"})
        self.assertEqual(status, 400)
        self.assertIn("unknown field on", said["error"])
        status, said = self.edit(rid, {})
        self.assertEqual(status, 400)
        self.assertIn("say what to change: any of text, at, every", said["error"])

    def test_the_edit_is_in_the_history_with_its_fields_and_the_rule_before(self):
        sid = self.made("card.renamed", card="m2", text="Old words")
        self.assertEqual(self.edit(sid, {"text": "New words", "card": "m1"}, who="sonnet")[0], 200)
        events = self.agent("GET", "/rules/history", "box=m1")[1]["events"]
        edited = next(e for e in events if e["outcome"] == "edited")
        self.assertEqual((edited["event"], edited["id"], edited["kind"], edited["by"], edited["text"]),
                         ("changed", sid, "on", "sonnet", "New words"))
        self.assertEqual(edited["details"]["fields"], ["card", "text"])
        self.assertEqual((edited["details"]["before"]["text"], edited["details"]["before"]["card"]), ("Old words", "m2"))
        self.assertEqual(edited["reminder"]["card"], "m1")

    def test_an_edited_rule_waits_for_its_new_event_and_posts_its_new_words(self):
        sid = self.bare_made("card.renamed", card="m2", text="Old words")
        self.assertEqual(self.edit(sid, {"on": "card.deleted", "text": "New words"})[0], 200)
        self.row("title", "m2", "Renamed")
        self.assertEqual(self.ready(), [None], "the old event no longer fits")
        self.page("POST", "/close", "box=m2")
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.texts(), [f'Rule {sid}: card m2 ("Second card") was deleted.\n\nNew words'])

    def test_a_rule_whose_card_is_in_the_bin_is_checked_like_a_new_rule(self):
        sid = self.made("card.renamed", card="m2")
        with S._lock:
            S._bin_box(S._box("m2"))
            S._save()
        self.refused(sid, {"text": "x"}, 400, "no card on the board: m2")


if __name__ == "__main__":
    unittest.main()


class Operator(Base):
    """The operator's lists as they come in POST /live-work, with the facts the rules hear."""

    def setUp(self):
        super().setUp()
        S._live_work.clear()
        self.seq = 0

    def tearDown(self):
        S._live_work.clear()
        super().tearDown()

    def live(self, cards=(), turns=None, events=None, project="facilitator", seq=None, paused=None):
        self.seq = self.seq + 1 if seq is None else seq
        body = {"run": RUN, "seq": self.seq, "cards": list(cards)}
        if paused is not None:
            body["paused"] = list(paused)
        if turns is not None:
            body["turns"] = list(turns)
        if events is not None:
            body["events"] = events
        before = len(self.seen)
        status, said = self.agent("POST", "/live-work", f"project={project}", json.dumps(body).encode())
        self.assertEqual(status, 200, said)
        return [e for e in self.seen[before:]]

    @staticmethod
    def fact(n, what, state, card="m2", ident=None, how=None):
        return {"n": n, "card": card, "what": what, "state": state,
                **({"id": ident} if ident else {}), **({"how": how} if how else {})}

    def types(self, events):
        return [(e["type"], e["subject"]) for e in events]

    def persons_turn(self, bid="m2"):
        """The card the person has the turn on: the agent replied and nothing holds it."""
        with S._lock:
            box = S._box(bid)
            box["state"] = "yours"
            S._turn_to_you(box)
            S._save()

    def test_worker_and_turn_facts_make_events_with_the_cards_title_and_the_operator_as_actor(self):
        made = self.live(events=[self.fact(1, "worker", "started", ident="a-1"),
                                 self.fact(2, "worker", "ended", ident="a-1", how="finished"),
                                 self.fact(3, "turn", "started"), self.fact(4, "turn", "ended")])
        self.assertEqual(self.types(made), [("worker.started", "m2"), ("worker.ended", "m2"),
                                            ("turn.started", "m2"), ("turn.ended", "m2")])
        self.assertEqual(made[0]["data"], {"title": "Second card", "worker": "a-1"})
        self.assertEqual(made[1]["data"], {"title": "Second card", "worker": "a-1", "how": "finished"})
        self.assertEqual((made[2]["actor"], made[2]["lane"], made[2]["source"]), ("operator", "facilitator", "/board"))

    def test_a_fact_is_made_once_whatever_the_number_of_times_it_is_told(self):
        facts = [self.fact(1, "worker", "started"), self.fact(2, "turn", "started")]
        self.assertEqual(len(self.live(events=facts)), 2)
        self.assertEqual(self.live(events=facts), [], "told again after a lost answer")
        self.assertEqual(self.types(self.live(events=facts + [self.fact(3, "turn", "ended")])), [("turn.ended", "m2")])
        # a stale list changes nothing, its facts included
        self.assertEqual(self.agent("POST", "/live-work", "project=facilitator", json.dumps(
            {"run": RUN, "seq": 1, "cards": [], "events": [self.fact(9, "turn", "ended")]}).encode()),
            (200, {"ok": True, "stale": True}))
        self.assertEqual(self.live(events=[self.fact(9, "turn", "ended")])[0]["type"], "turn.ended")

    def test_a_new_run_counts_its_facts_from_one_again(self):
        self.live(events=[self.fact(1, "turn", "started"), self.fact(2, "turn", "ended")])
        body = {"run": "a" * 16, "seq": 1, "cards": [], "events": [self.fact(1, "turn", "started")]}
        before = len(self.seen)
        self.assertEqual(self.agent("POST", "/live-work", "project=facilitator", json.dumps(body).encode())[0], 200)
        self.assertEqual(self.types(self.seen[before:]), [("turn.started", "m2")])

    def test_a_fact_of_another_lanes_card_or_a_card_not_on_the_board_makes_none(self):
        self.assertEqual(self.live(events=[self.fact(1, "turn", "started", card="m3"),
                                           self.fact(2, "turn", "started", card="m99")]), [])

    def test_wrong_shapes_are_refused_in_words_and_change_nothing(self):
        for body in ({"turns": "m2"}, {"turns": [1]}, {"events": {}}, {"events": [{"n": 0}]},
                     {"events": [self.fact(1, "worker", "paused")]}, {"events": [self.fact(1, "tea", "started")]},
                     {"events": [self.fact(1, "turn", "ended", how="stopped")]},
                     {"events": [self.fact(1, "worker", "ended", how="lost")]},
                     {"events": [self.fact(1, "worker", "started")] * 201}):
            status, said = self.agent("POST", "/live-work", "project=facilitator", json.dumps(
                {"run": RUN, "seq": 1, "cards": [], **body}).encode())
            self.assertEqual(status, 400, body)
            self.assertIn("error", said)
        self.assertNotIn("facilitator", S._live_work)

    def test_a_rule_waiting_on_a_worker_end_fires_with_the_how(self):
        self.made("worker.ended", card="m2", how="stopped")
        self.live(events=[self.fact(1, "worker", "ended", how="finished")])
        self.assertEqual(self.ready(), [None])
        self.live(events=[self.fact(2, "worker", "ended", how="stopped")])
        self.assertEqual(self.tick(), 1)
        self.assertIn("had a worker end (stopped)", self.texts()[0])

    def test_card_settled_comes_when_the_work_on_a_card_stops_and_the_persons_turn_has_come(self):
        self.live()                                     # the lane's first list after the board starts
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started")])
        self.persons_turn()                                 # the reply landed under the green, as deferred
        self.assertEqual(self.types(self.live(events=[self.fact(2, "worker", "ended", how="finished")])), [
            ("worker.ended", "m2"), ("card.settled", "m2")])

    def test_a_card_paused_for_a_handoff_does_not_settle_and_settles_when_the_pause_ends_with_its_turn_the_persons(self):
        self.live()
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started", ident="a-1")])
        self.persons_turn()
        # the worker is stopped for the handoff: the card is held, no worker end settles it, no list does
        self.assertEqual(self.types(self.live(cards=[], paused=["m2"], events=[
            self.fact(2, "worker", "ended", ident="a-1", how="finished")])), [("worker.ended", "m2")])
        self.assertEqual(self.live(cards=[], paused=["m2"]), [])
        self.assertTrue(S._box("m2")["flag"])
        # the new conversation did not take it up: the pause ends, and the person's turn settles it as any list
        # that drops a card does
        self.assertEqual(self.types(self.live(cards=[])), [("card.settled", "m2")])
        self.assertFalse(S._box("m2").get("flag"))

    def test_a_card_whose_worker_was_stopped_for_the_handoff_does_not_settle_when_the_pause_ends(self):
        self.live()
        self.live(cards=["m2"], events=[self.fact(1, "worker", "started", ident="a-1")])
        self.persons_turn()
        self.assertEqual(self.types(self.live(cards=[], paused=["m2"], events=[
            self.fact(2, "worker", "ended", ident="a-1", how="stopped")])), [("worker.ended", "m2")])
        self.assertEqual(self.live(cards=[]), [], "a stopped worker's card is the person's turn, never settled")
        self.assertFalse(S._box("m2").get("flag"))

    def test_a_card_that_goes_from_paused_to_listed_is_not_checked_as_stopped(self):
        self.live()
        self.live(cards=["m2"])
        self.persons_turn()
        self.assertEqual(self.live(cards=[], paused=["m2"]), [])
        self.assertEqual(self.live(cards=["m2"]), [], "the work carried on")
        self.assertEqual(self.live(cards=[], paused=["m2"]), [])

    def test_a_card_does_not_settle_while_a_worker_a_turn_or_the_claim_holds_it(self):
        self.live()
        self.persons_turn()
        self.assertEqual(self.live(cards=["m2"]), [], "a worker runs")
        self.assertEqual(self.live(cards=["m2"], turns=["m2"]), [])
        self.assertEqual(self.live(cards=[], turns=["m2"], events=[self.fact(1, "worker", "ended")]),
                         [self.live_event("worker.ended")], "a turn is open: no settle")
        S._state["busy"]["facilitator"] = "m2"
        self.assertEqual(self.types(self.live(turns=[])), [], "the lane holds its claim on the card")
        S._state["busy"]["facilitator"] = None

    def live_event(self, kind):
        return next(e for e in self.seen if e["type"] == kind)

    def test_a_card_that_is_not_the_persons_turn_does_not_settle(self):
        self.live()
        self.live(cards=["m2"])
        self.assertEqual(self.live(cards=[]), [], "nothing has been answered yet")

    def test_a_stop_or_a_cut_off_never_settles_and_the_next_turn_lifts_it(self):
        self.live()
        self.live(cards=["m2"])
        self.persons_turn()
        for how in ("stopped", "cut off"):
            self.assertEqual(self.types(self.live(events=[self.fact(1 if how == "stopped" else 3, "worker", "ended", how=how)])),
                             [("worker.ended", "m2")])
            self.live(cards=["m2"])
            self.assertEqual(self.live(cards=[]), [], how)
        self.live(turns=["m2"], events=[self.fact(5, "turn", "started")])
        self.persons_turn()
        self.assertEqual(self.types(self.live(turns=[], events=[self.fact(6, "turn", "ended")])),
                         [("turn.ended", "m2"), ("card.settled", "m2")])

    def test_nothing_settles_for_the_first_list_after_the_board_starts_or_a_new_run(self):
        self.persons_turn()
        self.assertEqual(self.live(cards=[], events=[self.fact(1, "turn", "ended")]), [self.live_event("turn.ended")])
        self.assertNotIn("card.settled", [e["type"] for e in self.seen])
        S._settled_ts.clear()
        body = {"run": "b" * 16, "seq": 1, "cards": [], "events": [self.fact(1, "turn", "ended")]}
        self.agent("POST", "/live-work", "project=facilitator", json.dumps(body).encode())
        self.assertNotIn("card.settled", [e["type"] for e in self.seen])

    def test_a_card_settles_once_for_each_turn_handed_to_the_person(self):
        self.live()
        self.persons_turn()
        self.assertEqual(len(self.live(turns=["m2"], events=[self.fact(1, "turn", "started")])), 1)
        self.assertEqual(self.types(self.live(events=[self.fact(2, "turn", "ended")])),
                         [("turn.ended", "m2"), ("card.settled", "m2")])
        self.assertEqual(self.types(self.live(events=[self.fact(3, "worker", "ended")])), [("worker.ended", "m2")],
                         "the same turn does not settle twice")
        self.persons_turn()
        self.assertEqual(self.types(self.live(events=[self.fact(4, "turn", "ended")])),
                         [("turn.ended", "m2"), ("card.settled", "m2")])

    def test_for_an_operator_that_tells_no_turns_the_reply_that_ends_its_turn_settles_the_card(self):
        self.live()                                     # an operator older than 51: cards alone, no turns
        before = len(self.seen)
        self.assertEqual(self.agent("POST", "/reply", "box=m2&agent=opus", b"Done.")[0], 200)
        self.assertEqual(self.types([e for e in self.seen[before:] if e["type"] == "card.settled"]),
                         [("card.settled", "m2")])
        self.live(cards=["m2"])
        before = len(self.seen)
        self.agent("POST", "/reply", "box=m2&agent=opus", b"Started a worker.")
        self.assertNotIn("card.settled", [e["type"] for e in self.seen[before:]], "its worker still runs")
        self.live(turns=[])                             # one of 51 or later: the list says when the turn ends
        before = len(self.seen)
        self.agent("POST", "/reply", "box=m2&agent=opus", b"Again.")
        self.assertNotIn("card.settled", [e["type"] for e in self.seen[before:]])

    def test_a_settled_sound_rule_rings_at_the_persons_turn(self):
        self.made("card.settled", card="m2", do="sound", sound="attention")
        self.live()
        self.persons_turn()
        self.live(turns=["m2"], events=[self.fact(1, "turn", "started")])
        self.live(events=[self.fact(2, "turn", "ended")])
        self.assertEqual(self.tick(), 1)
        self.assertEqual(S._box("m1").get("rang", {}).get("level"), "attention")


class Git(Base):
    """Merges seen in a scratch repository made inside the test's own folder."""

    def setUp(self):
        super().setUp()
        self.repo = self.dir / "repo"
        self.repo.mkdir()
        self.git("init", "-q", "-b", "premain")
        self.commit("first")
        S._git_seen.clear()
        S._git_said.clear()
        self.pwds = mock.patch.object(S, "_lane_pwds", lambda: {"facilitator": str(self.repo), "demo": "/nowhere"})
        self.pwds.start()

    def tearDown(self):
        self.pwds.stop()
        S._git_seen.clear()
        super().tearDown()

    def git(self, *args):
        done = subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@t.t",
                               "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()

    def commit(self, name):
        (self.repo / f"{name}.txt").write_text(name)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", name)

    def branch(self, name, files=("work",)):
        self.git("checkout", "-q", "-b", name)
        for f in files:
            self.commit(f"{name.replace('/', '-')}-{f}")
        self.git("checkout", "-q", "premain")

    def look(self):
        before = len(self.seen)
        S._git_look()
        return [(e["type"], e["subject"], e["data"].get("how") or e["data"].get("branch")) for e in self.seen[before:]]

    def merge(self, name, ff=False):
        self.git("merge", "-q", "--ff" if ff else "--no-ff", "-m", f"Merge branch '{name}' into premain", name)

    def test_a_merge_of_a_branch_named_with_the_card_id_makes_branch_merged_and_card_done(self):
        self.made("card.done", card="m2")
        self.assertEqual(self.look(), [], "a first look keeps what it saw")
        self.branch("v0/m2-dots")
        self.assertEqual(self.look(), [])
        self.merge("v0/m2-dots")
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-dots"), ("card.done", "m2", "merged")])
        merged = next(e for e in self.seen if e["type"] == "branch.merged")
        self.assertEqual((merged["actor"], merged["data"]["into"], merged["data"]["title"]),
                         ("git", "premain", "Second card"))
        self.assertEqual(len(merged["data"]["commit"]), 8)
        self.assertEqual(self.look(), [], "once")
        self.assertEqual(S._box("m1")["schedules"][0]["ready"]["why"], "event")

    def test_a_branch_merged_before_the_first_look_is_no_news(self):
        self.branch("v0/m2-old")
        self.merge("v0/m2-old")
        self.made("card.done", card="m2")
        self.assertEqual(self.look(), [])
        self.assertEqual(self.look(), [])

    def test_a_fast_forward_merge_is_seen(self):
        self.made("branch.merged", card="m2", do="sound", repeat=True)
        self.look()
        self.branch("v0/m2-ff")
        self.look()
        self.merge("v0/m2-ff", ff=True)
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-ff"), ("card.done", "m2", "merged")])

    def test_a_branch_deleted_after_its_merge_is_still_seen_when_the_look_comes_late(self):
        self.made("card.done", card="m2")
        self.branch("v0/m2-gone")
        self.look()
        self.merge("v0/m2-gone", ff=True)
        self.git("branch", "-q", "-d", "v0/m2-gone")
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-gone"), ("card.done", "m2", "merged")])

    def test_a_branch_made_and_merged_between_two_looks_is_seen_from_the_merge_commit(self):
        self.made("card.done", card="m2")
        self.look()
        self.branch("v0/m2-quick")
        self.merge("v0/m2-quick")
        self.git("branch", "-q", "-d", "v0/m2-quick")
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-quick"), ("card.done", "m2", "merged")])

    def test_another_cards_id_and_a_longer_id_never_match(self):
        self.made("card.done", card="m2")
        self.look()
        names = ("v0/m20-x", "v0/m1-x", "v0/xm2-y", "v0/2-plain", "v0/m2x")
        for name in names:
            self.branch(name)
        self.look()
        for name in names:
            self.merge(name)
        self.assertEqual(self.look(), [("branch.merged", "m1", "v0/m1-x"), ("card.done", "m1", "merged")],
                         "only m1's own id is in a name: m2 saw none of them")
        self.assertEqual(self.ready(), [None])

    def test_a_plain_number_card_id_is_never_matched_in_a_branch_name(self):
        with S._lock:
            S._box("m2")["id"] = "2"
            S._save()
        self.made("card.done", card="2")
        self.look()
        self.branch("v0/2-plain")
        self.merge("v0/2-plain")
        self.assertEqual(self.look(), [])

    def test_the_cards_branch_property_ties_a_branch_with_no_id_in_its_name(self):
        self.assertEqual(self.agent("POST", "/props", "box=m2&branch=feature%2Fdots&agent=opus")[0], 200)
        self.made("card.done", card="m2")
        self.look()
        self.branch("feature/dots")
        self.look()
        self.merge("feature/dots")
        self.assertEqual(self.look(), [("branch.merged", "m2", "feature/dots"), ("card.done", "m2", "merged")])

    def test_a_merge_of_the_main_line_into_a_branch_is_no_merge_into_the_main_line(self):
        self.made("card.done", card="m2")
        self.look()
        self.branch("v0/m2-keep")
        self.git("checkout", "-q", "v0/m2-keep")
        self.commit("more")
        self.git("checkout", "-q", "premain")
        self.commit("on-premain")
        self.git("checkout", "-q", "v0/m2-keep")
        self.git("merge", "-q", "--no-ff", "-m", "Merge branch 'premain' into v0/m2-keep", "premain")
        self.git("checkout", "-q", "premain")
        self.assertEqual(self.look(), [])

    def test_a_detached_head_waits_and_says_so_once(self):
        self.made("card.done", card="m2")
        self.look()
        self.branch("v0/m2-dots")
        self.git("checkout", "-q", "--detach")
        with mock.patch.object(S, "_info") as info:
            self.assertEqual(self.look(), [])
            self.assertEqual(self.look(), [])
        self.assertEqual([c.kwargs.get("outcome") for c in info.call_args_list if c.args[:1] == ("git",)], ["detached"])
        self.git("checkout", "-q", "premain")
        self.merge("v0/m2-dots")
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-dots"), ("card.done", "m2", "merged")])

    def test_a_git_that_fails_or_hangs_skips_the_look_and_is_written_down_once(self):
        self.made("card.done", card="m2")
        self.look()
        self.branch("v0/m2-dots")
        self.merge("v0/m2-dots")
        with mock.patch.object(S.subprocess, "run", side_effect=subprocess.TimeoutExpired("git", 5)), \
                mock.patch.object(S, "_info") as info:
            self.assertEqual(self.look(), [])
            self.assertEqual(self.look(), [])
        self.assertEqual(len([c for c in info.call_args_list if c.args[:1] == ("git",)]), 1)
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-dots"), ("card.done", "m2", "merged")],
                         "the next look that works sees it")

    def test_a_folder_that_is_no_repository_makes_nothing(self):
        shutil.rmtree(self.repo / ".git")
        self.made("card.done", card="m2")
        self.assertEqual(self.look(), [])

    def test_only_a_project_with_a_waiting_rule_is_read_and_a_servers_never(self):
        with mock.patch.object(S, "_git_read", return_value=None) as read:
            S._git_look()
            self.assertEqual(read.call_count, 0, "no rule waits")
            self.made("card.renamed", card="m2")
            S._git_look()
            self.assertEqual(read.call_count, 0, "not a merge rule")
            self.made("card.done", card="m2")
            S._git_look()
            self.assertEqual(read.call_count, 1)
            self.made("card.done", card="m3", box="m3")
            S._git_look()
            self.assertEqual(read.call_count, 2, "demo is the paired server's lane: only the Mac's is read")

    def press_done(self, bid="m2", agent=None):
        """A move of the card to Done: the person's press on a page, or an agent's call."""
        before = len(self.seen)
        if agent is None:
            self.assertEqual(self.page("POST", "/done", f"box={bid}")[0], 200)
        else:
            self.assertEqual(self.agent("POST", "/done", f"box={bid}&agent={agent}")[0], 200)
        return self.seen[before:]

    def test_a_card_with_no_branch_is_done_by_the_persons_done_press_and_the_follow_up_goes_off(self):
        self.made("card.done", card="m2")
        events = self.press_done()
        self.assertEqual([(e["type"], e["data"].get("how")) for e in events if e["type"] == "card.done"],
                         [("card.done", "moved")])
        self.assertEqual(self.tick(), 1)
        self.assertIn("is done (moved)", self.texts()[0])

    def test_an_agents_move_to_done_is_no_press_of_the_persons(self):
        self.made("card.done", card="m2")
        events = self.press_done(agent="opus")
        self.assertEqual([e["type"] for e in events], ["card.moved"])
        self.assertEqual(self.tick(), 0)

    def test_a_card_with_a_branch_is_not_done_by_the_persons_done_press(self):
        self.made("card.done", card="m2")
        self.look()
        self.branch("v0/m2-dots")
        self.look()
        events = self.press_done()
        self.assertEqual([e["type"] for e in events], ["card.moved"])
        self.assertEqual(self.tick(), 0)
        self.merge("v0/m2-dots")
        S._git_look()
        self.assertEqual(self.tick(), 1)
        self.assertIn("is done (merged)", self.texts()[0])

    def test_a_branch_deleted_after_its_merge_still_keeps_the_persons_done_press_from_being_a_second_done(self):
        self.made("card.done", card="m2", repeat=True)
        self.look()
        self.branch("v0/m2-dots")
        self.look()
        self.merge("v0/m2-dots")
        self.assertEqual(self.look(), [("branch.merged", "m2", "v0/m2-dots"), ("card.done", "m2", "merged")])
        self.git("branch", "-q", "-D", "v0/m2-dots")       # the worktree's clean-up after the merge
        self.assertEqual(self.look(), [])
        self.assertEqual([e["type"] for e in self.press_done()], ["card.moved"])

    def test_the_schedules_thread_looks_at_git_after_its_look_at_the_clock(self):
        with mock.patch.object(S, "_schedule_tick") as tick, mock.patch.object(S, "_git_look") as look, \
                mock.patch.object(S, "_schedule_wait", return_value=True):
            S._schedule_clock()
        self.assertEqual((tick.call_count, look.call_count), (1, 1))


class Guards(Base):
    def setUp(self):
        super().setUp()
        S._rule_turns.clear()

    def tearDown(self):
        S._rule_turns.clear()
        super().tearDown()

    def claim(self, bid="m1"):
        status, got = self.wait("project=facilitator&timeout=2&agent=claude")
        self.assertEqual((status, got.get("box")), (200, bid), got)
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={got['ack']}")[0], 200)
        return got

    def test_a_rule_going_off_makes_no_event_of_its_own(self):
        self.made("card.renamed", card="m2", repeat=True)
        self.made("card.renamed", card="m2", do="sound", sound="gentle", repeat=True, text=None) \
            if False else None
        self.row("title", "m2", "Dots")
        before = len(self.seen)
        self.assertEqual(self.tick(), 1)
        self.assertEqual(self.seen[before:], [], "the post, its transcript row and its history made no event")
        self.claim()
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done.")[0], 200)
        self.assertEqual([e["type"] for e in self.seen[before:]], ["card.replied"], "only the agent's reply")

    def test_a_claim_with_a_rules_post_makes_the_turn_one_link_further_along_the_chain(self):
        sid = self.made("card.renamed", card="m2")
        self.row("title", "m2", "Dots")
        self.tick()
        self.claim()
        self.assertEqual(S._rule_turns["facilitator"], {"card": "m1", "rules": {sid}, "chain": 1})
        [event] = self.row("title", "m2", "Dots again")
        self.assertEqual((event["chain"], event["actor"]), (1, "board"))

    def test_the_turn_that_answers_a_rules_post_never_fires_that_rule_but_fires_another(self):
        mine = self.made("card.property", card="m2", repeat=True, text="Mine")
        other = self.made("card.property", card="m2", repeat=True, text="Other", who="sonnet")
        S._rule_turns["facilitator"] = {"card": "m1", "rules": {mine}, "chain": 1}
        self.assertEqual(self.agent("POST", "/props", "box=m2&status=building&agent=opus")[0], 200)
        self.assertEqual([bool(r) for r in self.ready()], [False, True], other)
        self.assertEqual(self.seen[-1]["chain"], 1)

    def test_a_sound_rule_may_fire_on_the_turn_that_answers_its_own_post(self):
        ring = self.made("card.property", card="m2", do="sound", repeat=True)
        S._rule_turns["facilitator"] = {"card": "m1", "rules": {ring}, "chain": 1}
        self.agent("POST", "/props", "box=m2&status=building&agent=opus")
        self.assertEqual([r["why"] for r in self.ready()], ["event"])

    def test_no_rule_fires_on_an_event_of_chain_three_or_more(self):
        self.made("card.renamed", card="m2", repeat=True)
        S._rule_turns["facilitator"] = {"card": "m1", "rules": set(), "chain": 2}
        self.row("title", "m2", "Two")
        self.assertEqual([r is not None for r in self.ready()], [True], "chain 2 still fires")
        self.tick()
        S._rule_turns["facilitator"] = {"card": "m1", "rules": set(), "chain": 3}
        [event] = self.row("title", "m2", "Three")
        self.assertEqual(event["chain"], 3)
        self.assertEqual(self.ready(), [None], "chain 3 does not")

    def test_a_post_made_on_chain_two_hands_the_next_turn_chain_three(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        S._rule_turns["facilitator"] = {"card": "m1", "rules": set(), "chain": 2}
        self.row("title", "m2", "Two")
        self.tick()
        S._rule_turns.clear()
        self.claim()
        self.assertEqual(S._rule_turns["facilitator"], {"card": "m1", "rules": {sid}, "chain": 3})

    def test_the_persons_own_actions_and_git_never_carry_a_chain_and_their_words_on_the_card_end_it(self):
        S._rule_turns["facilitator"] = {"card": "m1", "rules": set(), "chain": 2}
        self.assertEqual(self.page("POST", "/done", "box=m2")[0], 200)
        self.assertEqual([e["chain"] for e in self.seen if e["type"] == "card.moved"], [0])
        with S._lock:
            S._log("user", "m2", "hello")
            S._save()
        self.assertIn("facilitator", S._rule_turns, "words on another card")
        with S._lock:
            S._log("user", "m1", "hello")
            S._save()
        self.assertNotIn("facilitator", S._rule_turns)

    def test_the_reply_that_answers_a_rules_post_is_the_turns_own_and_never_fires_that_rule(self):
        S._live_work.clear()        # no operator list: the claim alone holds the turn
        sid = self.made("card.replied", card="m1", repeat=True, text="Look again")
        self.row("agent", "m1", "First answer")
        self.assertEqual(self.tick(), 1)
        self.claim()
        before = len(self.seen)
        self.assertEqual(self.agent("POST", "/reply", "box=m1&agent=opus", b"Looked again.")[0], 200)
        replied = [e for e in self.seen[before:] if e["type"] == "card.replied"]
        self.assertEqual([e["chain"] for e in replied], [1], "the reply is made inside the rule's turn")
        self.assertEqual(self.ready(), [None], sid)
        self.assertNotIn("facilitator", S._rule_turns, "and the turn is over with it")

    def test_the_turn_ends_with_the_reply_unless_work_runs_on_the_card(self):
        self.made("card.renamed", card="m2")
        self.row("title", "m2", "Dots")
        self.tick()
        self.claim()
        S._live_work.clear()
        S._live_work["facilitator"] = {"run": RUN, "seq": 1, "at": 0.0, "cards": {"m1"}, "turns": set(), "n": 0}
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Started a worker.")[0], 200)
        self.assertIn("facilitator", S._rule_turns, "its worker still runs")
        S._live_work["facilitator"]["cards"] = set()
        with S._lock:
            S._rule_turn_over("facilitator", "m1")
        self.assertNotIn("facilitator", S._rule_turns)
        S._live_work.clear()

    def test_what_comes_while_a_repeats_last_post_waits_is_gathered_and_posts_once_it_is_answered(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        self.row("title", "m2", "One")
        self.assertEqual(self.tick(), 1)
        for name in ("Two", "Three"):
            self.row("title", "m2", name)
        self.assertEqual(self.tick(), 0, "its last post waits unanswered")
        self.later(HOUR)
        self.assertEqual(self.tick(), 0)
        self.assertEqual(self.ready()[0]["count"], 2)
        self.claim()
        self.assertEqual(self.agent("POST", "/reply", "box=m1", b"Done.")[0], 200)
        self.assertEqual(self.tick(), 1)
        self.assertIn("2 things happened", self.texts()[0])
        self.assertEqual(self.kept(), [sid])

    def test_a_remind_rule_past_ten_firings_in_an_hour_pauses_itself_with_one_post(self):
        sid = self.made("card.renamed", card="m2", repeat=True)
        for n in range(10):
            self.row("title", "m2", f"Name {n}")
            self.assertEqual(self.tick(), 1, n)
            S._box("m1").pop("reminder_pending", None)      # answered
            self.later(60)
        self.row("title", "m2", "Name 11")
        self.assertEqual(self.tick(), 1)
        [post] = S._box("m1")["reminder_pending"]
        self.assertIn("paused", post["line"])
        self.assertTrue(self.card().get("schedules")[0].get("paused"))
        S._box("m1").pop("reminder_pending", None)
        self.row("title", "m2", "Name 12")
        self.assertEqual(self.tick(), 0, "paused: nothing more")
        self.assertEqual(self.agent("POST", "/schedule/resume", f"box=m1&id={sid}")[0], 200)
        self.assertNotIn("fires", self.card()["schedules"][0])
        self.assertEqual(self.tick(), 1, "what was gathered while paused posts when it is let run")

    def test_the_count_is_an_hour_long(self):
        self.made("card.renamed", card="m2", repeat=True)
        for n in range(10):
            self.row("title", "m2", f"Name {n}")
            self.tick()
            S._box("m1").pop("reminder_pending", None)
        self.later(3601)
        self.row("title", "m2", "Later")
        self.assertEqual(self.tick(), 1)
        self.assertNotIn("paused", self.card()["schedules"][0])


class Migration(Base):
    """A board saved by one from before rules, made by editing the file the board wrote."""

    def write(self, edit):
        """The state file as it is now, edited by edit(state) into the old shape, and the board loaded from it."""
        with S._lock:
            S._save()
        state = json.loads(S.STATE_PATH.read_text())
        edit(state)
        S.STATE_PATH.write_text(json.dumps(state))
        S._state = {}
        S._load()

    def old(self, state):
        boxes = {b["id"]: b for b in state["boxes"]}
        t = ts.local(2026, 11, 10, 17, 0)
        base = {"kind": "after", "by": "opus", "made": 1000.0, "next": t, "said": "", "start": t,
                "zone": "America/Phoenix", "after": "m2", "afterTitle": "Second card"}
        boxes["m1"]["schedules"] = [
            {**base, "id": "r1", "text": "Waiting one"},
            {**base, "id": "r2", "text": "Readied by a mark", "ready": {"at": 2000.0, "why": "done", "agent": "codex",
                                                                         "title": "Second card"}},
            {**base, "id": "r3", "text": "Readied by a deletion", "ready": {"at": 3000.0, "why": "deleted",
                                                                            "title": "Second card"}},
            {**base, "id": "r4", "text": "Said it still waits", "overdue": 4000.0},
            {"id": "r5", "kind": "once", "text": "A plain reminder", "by": "opus", "made": 1.0, "next": t, "said": "",
             "zone": "America/Phoenix"},
            {"id": "r6", "kind": "after", "text": "Damaged", "next": "soon"},
        ]
        boxes["m2"]["sound"] = {"level": "attention", "by": "opus", "made": 5000.0}
        boxes["m2"]["workDone"] = {"ts": 6000.0, "agent": "codex"}
        boxes["m3"]["sound"] = {"level": "urgent", "by": "claude", "made": 5000.0, "marked": 5500.0}
        state["next_schedule"] = 7
        boxes["m1"]["sound"] = {"level": "booming", "made": 1.0}

    def backups(self):
        return sorted(S.STATE_PATH.parent.glob("state.json.bak-*"))

    def test_follow_ups_become_card_done_rules_with_their_ids_and_everything_they_carried(self):
        self.write(self.old)
        held = {s["id"]: s for s in S._card_schedules(S._box("m1"))}
        self.assertEqual(sorted(held), ["r1", "r2", "r3", "r4", "r5"], "a damaged one is let go")
        one = held["r1"]
        self.assertEqual((one["kind"], one["on"], one["card"], one["do"], one["text"], one["by"], one["made"],
                          one["cardTitle"], one["zone"]),
                         ("on", "card.done", "m2", "remind", "Waiting one", "opus", 1000.0, "Second card",
                          "America/Phoenix"))
        self.assertEqual((one["next"], one["start"]), (ts.local(2026, 11, 10, 17, 0),) * 2)
        self.assertNotIn("after", one)
        self.assertEqual(held["r5"]["kind"], "once")
        self.assertEqual(held["r4"]["overdue"], 4000.0)
        status, said = self.agent("GET", "/schedules", "box=m1")
        self.assertEqual(status, 200, said)
        self.assertEqual([r["words"][:35] for r in said["schedules"] if r["id"] == "r1"],
                         ['When card m2 ("Second card") is don'])

    def test_a_carried_over_follow_up_is_edited_as_any_rule_is(self):
        self.write(self.old)
        edit = lambda sid, body: self.agent("POST", "/rule/edit", f"id={sid}&box=m1&agent=opus", json.dumps(body).encode())
        status, said = edit("r1", {"text": "Changed words"})
        self.assertEqual((status, said["id"], said["edited"], said["card"], said["latest"]),
                         (200, "r1", True, "m2", "2026-11-10T17:00:00-07:00"), said)
        one = {s["id"]: s for s in S._card_schedules(S._box("m1"))}["r1"]
        self.assertEqual((one["kind"], one["on"], one["text"], one["cardTitle"], one["by"], one["made"]),
                         ("on", "card.done", "Changed words", "Second card", "opus", 1000.0))
        status, said = edit("r4", {"text": "Changed too"})
        self.assertEqual((status, said["overdue"]), (200, self.iso(4000.0)), "its late post stays said")
        status, said = edit("r4", {"latest": "2026-11-12T17:00"})
        self.assertEqual((status, "overdue" in said, said["latest"]), (200, False, "2026-11-12T17:00:00-07:00"), said)
        status, said = edit("r2", {"text": "Not yet"})
        self.assertEqual(status, 409, "one readied by an old mark still has its post to go")
        status, said = edit("r5", {"text": "A plain reminder, edited"})
        self.assertEqual((status, said["edited"], "on" in said), (200, True, False), said)

    def test_one_readied_by_an_old_mark_or_a_deletion_still_goes_off_once(self):
        self.write(self.old)
        self.assertEqual(self.card()["schedules"][1]["ready"]["why"], "event")
        self.assertEqual(self.tick(), 2)
        lines = self.texts()
        self.assertEqual(len(lines), 2)
        mark = next(t for t in lines if "Readied by a mark" in t)
        self.assertIn('Rule r2: card m2 ("Second card") is done (marked).', mark)
        gone = next(t for t in lines if "Readied by a deletion" in t)
        self.assertIn('Rule r3: card m2 ("Second card") was deleted', gone)
        self.assertEqual(self.kept(), ["r1", "r4", "r5"], "both let go; the waiting ones stay")
        self.assertEqual(self.tick(), 0)

    def test_a_waiting_follow_up_goes_off_when_the_card_is_done(self):
        self.write(self.old)
        self.assertEqual(self.page("POST", "/done", "box=m2")[0], 200)       # the person's Done press on a card with no branch
        self.assertEqual(self.tick(), 4, "the two already readied, and the two that waited")
        self.assertIn("Waiting one", " ".join(self.texts()))
        self.assertIn("Said it still waits", " ".join(self.texts()))

    def test_a_finish_sound_not_marked_is_a_settled_rule_and_one_marked_is_the_sound_it_would_have_rung(self):
        self.write(self.old)
        [rule] = S._card_schedules(S._box("m2"))
        self.assertEqual((rule["kind"], rule["on"], rule["card"], rule["do"], rule["sound"], rule["by"], rule["made"]),
                         ("on", "card.settled", "m2", "sound", "attention", "opus", 5000.0))
        self.assertEqual(rule["id"], "r7", "an id from the counter")
        self.assertEqual(S._state["next_schedule"], 8)
        self.assertNotIn("sound", S._box("m2"))
        self.assertIsNone(S._box("m3").get("schedules"))
        self.assertEqual((S._box("m3")["sound_due"], "sound" in S._box("m3")), ("urgent", False))
        self.assertEqual(S._sound_reading(S._box("m2")), {"sound": {"level": "attention", "marked": True}})
        self.assertNotIn("sound", S._box("m1"), "a damaged request is let go")
        self.assertNotIn("sound_due", S._box("m1"))

    def test_the_sound_it_was_armed_with_rings_at_the_next_turn_to_the_person(self):
        self.write(self.old)
        with S._lock:
            S._turn_to_you(S._box("m3"))
            S._save()
        self.assertEqual(S._sound_rang(S._box("m3"))["level"], "urgent")
        self.assertNotIn("sound_due", S._box("m3"))

    def test_the_old_marks_stay_as_records_and_nothing_reads_them(self):
        self.write(self.old)
        self.assertEqual(S._box("m2")["workDone"], {"ts": 6000.0, "agent": "codex"})
        self.assertEqual(self.agent("GET", "/props", "box=m2")[1]["workDone"], {"ts": 6000.0, "agent": "codex"})

    def test_a_copy_of_the_state_file_is_taken_first_and_holds_the_old_shape(self):
        self.assertEqual(self.backups(), [])
        self.write(self.old)
        [kept] = self.backups()
        old = json.loads(kept.read_text())
        self.assertEqual([x["kind"] for x in next(b for b in old["boxes"] if b["id"] == "m1")["schedules"]],
                         ["after", "after", "after", "after", "once", "after"])
        self.assertIn("sound", next(b for b in old["boxes"] if b["id"] == "m2"))

    def test_a_second_start_changes_nothing_and_takes_no_second_copy(self):
        self.write(self.old)
        first = json.loads(S.STATE_PATH.read_text())
        self.assertEqual(len(self.backups()), 1)
        S._state = {}
        S._load()
        with S._lock:
            S._save()
        again = json.loads(S.STATE_PATH.read_text())
        for field in ("boxes", "next_schedule", "next_event"):
            self.assertEqual(again[field], first[field], field)
        self.assertEqual(len(self.backups()), 1)

    def test_a_board_with_neither_changes_nothing_and_takes_no_copy(self):
        self.made("card.done", card="m2")
        before = json.loads(S.STATE_PATH.read_text())["boxes"]
        S._state = {}
        S._load()
        self.assertEqual(self.backups(), [])
        self.assertEqual(self.kept(), ["r1"])

    def test_a_follow_up_in_the_bin_is_carried_over_with_its_card(self):
        def put_in_bin(state):
            self.old(state)
            card = next(b for b in state["boxes"] if b["id"] == "m1")
            state["boxes"].remove(card)
            state["bin"] = [{"card": card, "ts": 1.0}]
        self.write(put_in_bin)
        carried = S._binned("m1")["card"]
        self.assertEqual([s["kind"] for s in S._card_schedules(carried)], ["on", "on", "on", "on", "once"])

    def test_the_history_says_each_was_carried_over(self):
        self.write(self.old)
        with S._lock:
            S._save()
        status, got = self.agent("GET", "/schedules/history", "box=m1&id=r1")
        self.assertEqual(status, 200, got)
        self.assertIn(("changed", "carried over", "on"), [(e["event"], e["outcome"], e["kind"]) for e in got["events"]])


class Calls(Base):
    def test_rules_lists_the_cards_rules_and_reminders_under_rules(self):
        sid = self.made("card.renamed", card="m2")
        self.schedule({"text": "A reminder", "every": "1 day"})
        status, said = self.agent("GET", "/rules", "box=m1")
        self.assertEqual(status, 200, said)
        self.assertNotIn("schedules", said)
        self.assertEqual(sorted(r["id"] for r in said["rules"]), sorted([sid, "r2"]))
        rule = next(r for r in said["rules"] if r["id"] == sid)
        self.assertEqual((rule["on"], rule["card"]), ("card.renamed", "m2"))
        self.assertIn("When card m2", rule["words"])
        self.assertEqual(self.agent("GET", "/rules", "")[0], 400)
        self.assertEqual(self.agent("GET", "/rules", "box=m99")[0], 400)

    def test_rules_all_lists_a_lanes_rules_with_their_cards(self):
        self.made("card.renamed", card="m2")
        self.made("card.created", box="m2", card="any")
        status, said = self.agent("GET", "/rules/all", "project=facilitator")
        self.assertEqual(status, 200, said)
        self.assertEqual(sorted((r["box"], r["on"]) for r in said["rules"]),
                         [("m1", "card.renamed"), ("m2", "card.created")])
        self.assertEqual(self.agent("GET", "/rules/all", "project=nowhere")[0], 400)

    def test_the_events_table_names_each_type_with_its_filters(self):
        status, said = self.agent("GET", "/rules/events")
        self.assertEqual(status, 200, said)
        self.assertEqual([e["type"] for e in said["events"]], list(S.EVENT_TYPES))
        moved = next(e for e in said["events"] if e["type"] == "card.moved")
        self.assertEqual((moved["filters"], moved["seen"]), (["card", "to", "by"], "board"))
        created = next(e for e in said["events"] if e["type"] == "card.created")
        self.assertEqual(created["card"], "any")
        self.assertEqual({e["seen"] for e in said["events"]}, {"board", "git", "operator"})
        self.assertEqual((said["if"], said["do"]), (["section", "status", "branch"], ["remind", "sound"]))
        self.assertEqual(self.page("GET", "/rules/events")[0], 403)

    def test_the_history_is_the_schedule_history(self):
        sid = self.made("card.renamed", card="m2")
        status, said = self.agent("GET", "/rules/history", "box=m1")
        self.assertEqual(status, 200, said)
        self.assertEqual(said["events"], self.agent("GET", "/schedules/history", "box=m1")[1]["events"])
        self.assertEqual([(e["event"], e["id"]) for e in said["events"]], [("set", sid)])

    def test_pause_resume_edit_cancel_and_the_refusals_work_as_the_schedule_calls(self):
        sid = self.made("card.renamed", card="m2")
        self.assertEqual(self.agent("POST", "/rule/pause", f"id={sid}&box=m1")[1]["paused"], True)
        self.assertEqual(self.agent("POST", "/rule/resume", f"id={sid}&box=m1")[1]["paused"], False)
        status, said = self.agent("POST", "/rule/edit", f"id={sid}&box=m1", json.dumps({"text": "x"}).encode())
        self.assertEqual((status, said["edited"]), (200, True), said)
        status, said = self.agent("POST", "/rule/snooze", f"id={sid}&box=m1", json.dumps({"for": "1 hour"}).encode())
        self.assertEqual(status, 400)
        self.assertIn("waits on an event", said["error"])
        self.assertEqual(self.agent("POST", "/rule/cancel", f"id={sid}&box=m1")[0], 200)
        self.assertEqual(self.kept(), [])

    def test_a_reminder_is_set_and_changed_through_the_rule_calls_too(self):
        status, said = self.agent("POST", "/rule", "box=m1&agent=opus", json.dumps(
            {"text": "Look", "at": "2026-11-04T09:00"}).encode())
        self.assertEqual(status, 200, said)
        rid = said["id"]
        status, said = self.agent("POST", "/rule/edit", f"id={rid}&box=m1", json.dumps({"text": "Look again"}).encode())
        self.assertEqual((status, said["edited"]), (200, True), said)

    def test_the_routes_are_on_the_lane_table_and_the_doors_list(self):
        operator_link = ts.operator_link
        posts = ("/rule", "/rule/cancel", "/rule/pause", "/rule/resume", "/rule/edit", "/rule/snooze")
        gets = {"/rules": "box", "/rules/all": "project", "/rules/history": "own", "/rules/events": "own"}
        for route in posts:
            self.assertEqual(operator_link.AGENT_ROUTES[("POST", route)], "box", route)
            self.assertIn(route, operator_link.KNOWN_ROUTES)
        for route, how in gets.items():
            self.assertEqual(operator_link.AGENT_ROUTES[("GET", route)], how, route)
        for route in (*posts, "/rules", "/rules/all"):
            self.assertIn(route, S.LANE_ROUTES, route)
        have = {(r.path, tuple(sorted(r.methods - {"HEAD"}))) for r in S.ROUTES if hasattr(r, "path")}
        for route in posts:
            self.assertIn((route, ("POST",)), have, route)
        for route in gets:
            self.assertIn((route, ("GET",)), have, route)


class Door(Base):
    def setUp(self):
        super().setUp()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        server_key = ts.operator_link.new_key()
        ts.operator_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "Lab box", "home": "/home/you", "top": "/home/you",
             "key": ts.operator_link.digest(server_key)}])
        S._remote = ts.operator_link.Remote(remote_dir, ts.ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = ts.operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    door = ts.Lanes.door

    def test_a_servers_agent_sets_reads_and_cancels_rules_on_its_own_lanes_cards_only(self):
        body = json.dumps({"on": "card.renamed", "do": "sound", "sound": "gentle", "repeat": True}).encode()
        status, said = self.door("POST", "/rule", "box=m3&agent=claude", body)
        self.assertEqual(status, 200, said)
        sid = said["id"]
        self.assertEqual(self.door("POST", "/rule", "box=m1&agent=claude", body)[0], 403, "another lane's card")
        status, said = self.door("POST", "/rule", "box=m3&agent=claude", json.dumps(
            {"on": "card.done", "card": "m2", "text": "x", "latest": LATEST}).encode())
        self.assertEqual(status, 403)
        self.assertIn("another project's card", said["error"])
        status, said = self.door("GET", "/rules", "box=m3")
        self.assertEqual((status, [r["id"] for r in said["rules"]]), (200, [sid]))
        self.assertEqual(self.door("GET", "/rules", "box=m1")[0], 403)
        self.assertEqual(self.door("GET", "/rules/all", "project=demo")[0], 200)
        self.assertEqual(self.door("GET", "/rules/all", "project=facilitator")[0], 403)
        status, said = self.door("GET", "/rules/events", "")
        self.assertEqual((status, len(said["events"])), (200, len(S.EVENT_TYPES)))
        self.assertEqual(self.door("GET", "/rules/history", "box=m3")[0], 200)
        self.assertEqual(self.door("POST", "/rule/pause", f"id={sid}&box=m3")[0], 200)
        self.assertEqual(self.door("POST", "/rule/cancel", f"id={sid}&box=m3")[0], 200)
        self.assertEqual(self.door("POST", "/rule/cancel", f"id={sid}&box=m1")[0], 403)

    def test_a_servers_agent_sets_a_rule_with_no_latest_and_edits_it_on_its_own_lanes_cards_only(self):
        status, said = self.door("POST", "/rule", "box=m3&agent=claude", json.dumps(
            {"on": "card.renamed", "card": "m3", "text": "x"}).encode())
        self.assertEqual(status, 200, said)
        self.assertNotIn("latest", said)
        sid = said["id"]
        status, said = self.door("POST", "/rule/edit", f"id={sid}&box=m3&agent=claude", json.dumps(
            {"text": "changed", "latest": "2026-11-10T17:00"}).encode())
        self.assertEqual((status, said["edited"], said["latest"]), (200, True, "2026-11-10T17:00:00-07:00"), said)
        kept = json.dumps(S._box("m3")["schedules"], sort_keys=True)
        status, said = self.door("POST", "/rule/edit", f"id={sid}&box=m3&agent=claude", json.dumps({"card": "m2"}).encode())
        self.assertEqual(status, 403)
        self.assertIn("another project's card", said["error"])
        self.assertEqual(self.door("POST", "/schedule/edit", f"id={sid}&box=m1&agent=claude",
                                   json.dumps({"text": "x"}).encode())[0], 403, "another lane's card")
        self.assertEqual(json.dumps(S._box("m3")["schedules"], sort_keys=True), kept)
        mine = self.made("card.renamed", card="m2")
        status, said = self.door("POST", "/rule/edit", f"id={mine}&box=m3&agent=claude", json.dumps({"text": "x"}).encode())
        self.assertEqual(status, 400, "a rule of another lane's card named under the server's own")
        self.assertEqual(self.card("m1")["schedules"][0]["text"], "Start the dots build")

