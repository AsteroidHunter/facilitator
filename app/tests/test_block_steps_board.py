"""The board keeps the steps auto mode blocked, whole, as data.

  stage     POST /steps?stage=NAME keeps a list for the reply that says
            steps=NAME to take; the reply holds it, with the board's header
            words, in the card's reading (replySteps) and on its transcript row
  alone     alone=1 is a reply that is the steps: its stored text is the header
  owed      POST /steps?attach=1 shows under the current reply at once and moves
            into the card's next reply, the agent's own included; nothing on the
            card moves (time, place, colour, reply id)
  refused   an unknown stage (nothing stored), sizes, shapes, and who asks
  reads     history and thread carry the steps; a card without steps reads as
            before
  picks     /send via=allow|another&step=ID answers the one waiting step, once,
            from the person alone; any other words of theirs mark it words
  restart   steps and answers come back from the saved state
  doors     /steps is on the agent door, the seal list and the lane's list;
            pendingVia carries the buttons to a server's operator

    python3 -B -m unittest tests/test_block_steps_board.py -v
"""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import operator_link  # noqa: E402
import test_events_stream as E  # noqa: E402

S = E.S


def step(ident="t1", state="carried", **fields):
    one = {"id": ident, "name": "Delete the build folder", "command": "rm -rf build", "tool": "Bash",
           "reason": "Destructive action", "state": state}
    if state == "waiting":
        one["explain"] = "Deletes the build folder for good."
    one.update(fields)
    return one


def body(*steps):
    return json.dumps({"steps": list(steps)}).encode()


class Board(E.Board):
    async def stage(self, name, *steps, box="m1"):
        return await self.agent("POST", "/steps", f"box={box}&stage={name}", body(*steps))

    async def attach(self, *steps, box="m1"):
        return await self.agent("POST", "/steps", f"box={box}&attach=1", body(*steps))

    async def reply(self, words=b"The answer.", extra="", box="m1"):
        return await self.agent("POST", "/reply", "box=" + box + extra, words)

    async def card(self, box="m1"):
        status, state = await self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in state["boxes"] if b["id"] == box)

    async def send(self, words=b"Allow it", via="allow", step="t1", op="", box="m1"):
        query = f"box={box}&via={via}" + (f"&step={step}" if step else "") + (f"&op={op}" if op else "")
        return await self.page("POST", "/send", query, words)

    def waiting(self):
        """A stopped reply holding one waiting step, alone."""
        async def make():
            self.assertEqual((await self.stage("a", step("t1", "waiting")))[0], 200)
            self.assertEqual((await self.reply(b"", "&steps=a&alone=1"))[0], 200)
        return make()


class Stage(Board):
    def test_staged_steps_ride_on_the_reply_that_names_them(self):
        async def go():
            self.assertEqual(await self.stage("a", step("t1"), step("t2")), (200, {"ok": True, "steps": 2}))
            before = await self.card()
            self.assertNotIn("replySteps", before)
            self.assertEqual((await self.reply(b"Done, with two blocks.", "&steps=a"))[0], 200)
            card = await self.card()
            self.assertEqual(card["reply"], "Done, with two blocks.")
            seen = card["replySteps"]
            self.assertEqual((seen["head"], seen["alone"]), ("2 steps blocked, work carried on", False))
            self.assertEqual([s["id"] for s in seen["steps"]], ["t1", "t2"])
            self.assertEqual(seen["steps"][0]["command"], "rm -rf build")
            # the stage is used up: asking for it again is refused
            self.assertEqual((await self.reply(b"Again.", "&steps=a"))[0], 409)
        self.run_(go())

    def test_a_waiting_step_gives_the_stopped_header_and_one_step_is_singular(self):
        async def go():
            await self.stage("a", step("t1"))
            await self.reply(b"x", "&steps=a")
            self.assertEqual((await self.card())["replySteps"]["head"], "1 step blocked, work carried on")
            await self.stage("b", step("t1"), step("t2", "waiting"))
            await self.reply(b"y", "&steps=b")
            self.assertEqual((await self.card())["replySteps"]["head"], "2 steps blocked, work stopped")
        self.run_(go())

    def test_an_alone_reply_stores_the_header_as_its_text(self):
        async def go():
            await self.stage("a", step("t1"), step("t2"), step("t3"))
            self.assertEqual((await self.reply(b"", "&steps=a&alone=1"))[0], 200)
            card = await self.card()
            head = "3 steps blocked, work carried on"
            self.assertEqual((card["reply"], card["replyFull"] if "replyFull" in card else head), (head, head))
            self.assertTrue(card["replySteps"]["alone"])
            saved = self.saved()["boxes"][0]
            self.assertEqual(saved["reply_full"], head)
            self.assertNotIn("reply_short", saved)
            self.assertNotIn("reply", saved)
            # words with alone=1, or alone with no steps, are refused
            self.assertEqual((await self.reply(b"Words", "&alone=1"))[0], 400)
            self.assertEqual((await self.reply(b"", "&alone=1"))[0], 400)
            self.assertEqual((await self.reply(b"", "&alone=2"))[0], 400)
        self.run_(go())

    def test_an_unknown_stage_is_refused_and_nothing_is_stored(self):
        async def go():
            await self.reply(b"First.")
            before = self.saved()["boxes"][0]
            status, said = await self.reply(b"Second.", "&steps=nope")
            self.assertEqual((status, said["steps"]), (409, False))
            after = self.saved()["boxes"][0]
            self.assertEqual((after["reply_full"], after["replies"]), ("First.", 1))
            self.assertEqual(after["reply_id"], before["reply_id"])
            self.assertEqual((await self.reply(b"Third.", "&steps=bad%20name"))[0], 400)
        self.run_(go())

    def test_a_reply_sent_again_under_its_operation_id_is_answered_as_the_first(self):
        async def go():
            await self.stage("a", step("t1"))
            first = await self.reply(b"Words.", "&steps=a&op=reply-op-0001")
            again = await self.reply(b"Words.", "&steps=a&op=reply-op-0001")
            self.assertEqual(first[0], 200)
            self.assertEqual((again[0], again[1].get("replayed")), (200, True))
            self.assertEqual((await self.card())["replies"], 1)
            # the same id with other steps is another payload
            self.assertEqual((await self.reply(b"Words.", "&op=reply-op-0001"))[0], 409)
        self.run_(go())

    def test_stages_are_the_newest_four(self):
        async def go():
            for n in range(5):
                await self.stage(f"s{n}", step(f"t{n}"))
            self.assertEqual((await self.reply(b"x", "&steps=s0"))[0], 409)
            self.assertEqual((await self.reply(b"x", "&steps=s4"))[0], 200)
            # a stage sent again replaces its list
            await self.stage("r", step("old"))
            await self.stage("r", step("new"))
            await self.reply(b"y", "&steps=r")
            self.assertEqual([s["id"] for s in (await self.card())["replySteps"]["steps"]], ["new"])
        self.run_(go())

    def test_a_card_without_steps_reads_as_it_did(self):
        async def go():
            await self.reply(b"Plain.")
            card = await self.card()
            for key in ("replySteps", "steps_owed", "reply_steps"):
                self.assertNotIn(key, card)
            saved = self.saved()["boxes"][0]
            for key in ("steps_owed", "steps_staged", "reply_steps"):
                self.assertNotIn(key, saved)
            # a reply with no steps takes the last one's away
            await self.stage("a", step("t1"))
            await self.reply(b"With.", "&steps=a")
            await self.reply(b"Without.")
            self.assertNotIn("replySteps", await self.card())
        self.run_(go())


class Owed(Board):
    def test_owed_steps_show_at_once_and_join_the_next_reply_of_any_kind(self):
        async def go():
            await self.reply(b"The answer.")
            await self.attach(step("t1"))
            card = await self.card()
            self.assertEqual(card["replySteps"]["head"], "1 step blocked, work carried on")
            self.assertFalse(card["replySteps"]["alone"])      # under the card's reply
            await self.attach(step("t2"))
            self.assertEqual([s["id"] for s in (await self.card())["replySteps"]["steps"]], ["t1", "t2"])
            # the agent's own plain reply takes them
            await self.reply(b"Next.")
            card = await self.card()
            self.assertEqual([s["id"] for s in card["replySteps"]["steps"]], ["t1", "t2"])
            self.assertNotIn("steps_owed", self.saved()["boxes"][0])
            # staged steps come after the owed ones
            await self.attach(step("t3"))
            await self.stage("a", step("t4"))
            await self.reply(b"Last.", "&steps=a")
            self.assertEqual([s["id"] for s in (await self.card())["replySteps"]["steps"]], ["t3", "t4"])
        self.run_(go())

    def test_steps_for_a_card_with_no_reply_stand_where_the_reply_goes(self):
        async def go():
            await self.attach(step("t1"))
            seen = (await self.card())["replySteps"]
            self.assertTrue(seen["alone"])
            self.assertEqual(seen["steps"][0]["id"], "t1")
            await self.reply(b"First.")
            self.assertEqual((await self.card())["replySteps"]["alone"], False)
        self.run_(go())

    def test_the_same_step_again_replaces_it_and_only_the_newest_hundred_are_kept(self):
        async def go():
            await self.attach(step("t1", command="one"))
            await self.attach(step("t1", command="two"))
            [only] = (await self.card())["replySteps"]["steps"]
            self.assertEqual(only["command"], "two")
            for start in (0, 60):
                await self.attach(*[step(f"n{start + k}") for k in range(60)])
            ids = [s["id"] for s in (await self.card())["replySteps"]["steps"]]
            self.assertEqual((len(ids), ids[-1]), (100, "n119"))
        self.run_(go())

    def test_an_attach_leaves_the_card_as_it_was(self):
        async def go():
            await self.send(b"A question", via="", step="")
            await self.agent("GET", "/wait", "project=facilitator&timeout=2&agent=claude")
            await self.reply(b"The answer.")
            before = await self.card()
            rows = len(S.TRANSCRIPT_PATH.read_text().splitlines()) if S.TRANSCRIPT_PATH.exists() else 0
            self.assertEqual((await self.attach(step("t1")))[0], 200)
            after = await self.card()
            after.pop("replySteps")
            self.assertEqual(after, before)
            self.assertEqual(len(S.TRANSCRIPT_PATH.read_text().splitlines()), rows)
        self.run_(go())


class Refused(Board):
    def test_what_is_refused_on_the_way_in(self):
        async def go():
            long = lambda n: "x" * n          # noqa: E731
            wrong = [
                ("101 steps", [step(f"t{n}") for n in range(101)]),
                ("command", [step(command=long(8001))]),
                ("name", [step(name=long(301))]),
                ("reason", [step(reason=long(301))]),
                ("id", [step(ident=long(201))]),
                ("no id", [step(ident="")]),
                ("explain", [step("t1", "waiting", explain=long(2001))]),
                ("explain on a carried step", [step(explain="Words.")]),
                ("state", [step(state="stopped")]),
                ("same id twice", [step("t1"), step("t1")]),
                ("not text", [step(command=5)]),
                ("not an object", ["rm"]),
            ]
            for name, steps in wrong:
                with self.subTest(name):
                    status, said = await self.stage("a", *steps)
                    self.assertEqual(status, 400, said)
            # the limits themselves are fine, and answer is never taken from a caller
            ok = step("t1", "waiting", command=long(8000), name=long(300), reason=long(300), explain=long(2000))
            ok["answer"] = "allow"
            ok["cut"] = True
            self.assertEqual((await self.stage("a", ok, *[step(f"t{n}") for n in range(2, 100)]))[0], 200)
            await self.reply(b"x", "&steps=a")
            first = (await self.card())["replySteps"]["steps"][0]
            self.assertNotIn("answer", first)
            self.assertTrue(first["cut"])
            for query, raw in (("box=m1", body(step())), ("box=m1&stage=a&attach=1", body(step())),
                               ("box=m1&stage=a%20b", body(step())), ("box=m1&attach=2", body(step())),
                               ("box=zz&stage=a", body(step())), ("box=m1&stage=a", b"not json"),
                               ("box=m1&stage=a", b'{"steps": "no"}')):
                with self.subTest(query=query):
                    self.assertEqual((await self.agent("POST", "/steps", query, raw))[0], 400)
            # the board's own pages are not the lane's agent
            self.assertEqual((await self.page("POST", "/steps", "box=m1&stage=a", body(step())))[0], 403)
            self.assertEqual((await self.page("POST", "/reply", "box=m1&steps=a", b"x"))[0], 403)
        self.run_(go())


class LongTool(Board):
    def test_a_long_tool_name_never_refuses_the_call(self):
        async def go():
            name61 = "mcp__" + "a" * 56
            name250 = "mcp__" + "b" * 245
            status, _ = await self.stage("a", step("t1", tool=name61), step("t2", tool=name250), step("t3"))
            self.assertEqual(status, 200)
            await self.reply(b"x", "&steps=a")
            one, two, three = (await self.card())["replySteps"]["steps"]
            self.assertEqual((one["tool"], one.get("cut")), (name61, None))
            self.assertEqual((two["tool"], two["cut"]), (name250[:200], True))
            self.assertNotIn("cut", three)
        self.run_(go())


class Reads(Board):
    def test_history_and_thread_carry_the_steps(self):
        async def go():
            await self.stage("a", step("t1"), step("t2", "waiting"))
            await self.reply(b"", "&steps=a&alone=1")
            await self.reply(b"A plain reply.")
            status, hist = await self.page("GET", "/history", "box=m1")
            self.assertEqual(status, 200)
            [meta] = hist["replyMeta"]
            self.assertEqual(meta["head"], "2 steps blocked, work stopped")
            self.assertEqual((meta["alone"], [s["id"] for s in meta["steps"]]), (True, ["t1", "t2"]))
            self.assertEqual(hist["replies"], ["2 steps blocked, work stopped"])
            status, thread = await self.page("GET", "/thread", "box=m1")
            items = [i for i in thread["messages"] if i["kind"] == "agent"]
            self.assertEqual([i.get("steps") and len(i["steps"]) for i in items], [2, None])
            # a page that took none carries no steps field
            await self.reply(b"Third.")
            _, hist = await self.page("GET", "/history", "box=m1")
            self.assertNotIn("steps", hist["replyMeta"][1])
        self.run_(go())


class Picks(Board):
    def test_a_button_answers_the_waiting_step_once(self):
        async def go():
            await self.waiting()
            self.assertEqual((await self.send(b"Allow it", "allow", "t9"))[0], 409)       # wrong step
            self.assertEqual((await self.send(b"Allow it", "allow", ""))[0], 400)         # no step named
            self.assertEqual((await self.agent("POST", "/send", "box=m1&via=allow&step=t1", b"Allow it"))[0], 403)
            self.assertEqual((await self.page("POST", "/send", "box=m1&via=allow&step=t1&by=agent", b"Allow it"))[0], 403)
            self.assertEqual(len((await self.card())["pendingTexts"]), 0)                  # nothing was stored
            status, said = await self.send(b"Allow it", "allow", "t1")
            self.assertEqual((status, said["ok"]), (200, True))
            [one] = (await self.card())["replySteps"]["steps"]
            self.assertEqual(one["answer"], "allow")
            self.assertEqual((await self.send(b"Ask for another way", "another", "t1"))[0], 409)   # a second pick
            self.assertEqual((await self.card())["pendingTexts"], ["Allow it"])
        self.run_(go())

    def test_another_way_marks_it_and_no_waiting_step_refuses_a_pick(self):
        async def go():
            self.assertEqual((await self.send(b"Allow it", "allow", "t1"))[0], 409)        # nothing waiting at all
            await self.stage("c", step("t1"))
            await self.reply(b"x", "&steps=c")
            self.assertEqual((await self.send(b"Allow it", "allow", "t1"))[0], 409)        # a carried step does not wait
            await self.waiting()
            self.assertEqual((await self.send(b"Ask for another way", "another", "t1"))[0], 200)
            self.assertEqual((await self.card())["replySteps"]["steps"][0]["answer"], "another")
        self.run_(go())

    def test_typed_words_mark_it_words_and_an_agents_message_does_not(self):
        async def go():
            await self.waiting()
            self.assertEqual((await self.agent("POST", "/send", "box=m1", b"A note from an agent"))[0], 200)
            self.assertNotIn("answer", (await self.card())["replySteps"]["steps"][0])
            self.assertEqual((await self.send(b"Do it differently", "", ""))[0], 200)
            self.assertEqual((await self.card())["replySteps"]["steps"][0]["answer"], "words")
            self.assertEqual((await self.send(b"Allow it", "allow", "t1"))[0], 409)        # words closed it
        self.run_(go())

    def test_a_pick_sent_again_under_its_operation_id_is_answered_as_the_first(self):
        async def go():
            await self.waiting()
            first = await self.send(b"Allow it", "allow", "t1", op="pick-op-0001")
            again = await self.send(b"Allow it", "allow", "t1", op="pick-op-0001")
            self.assertEqual(first[0], 200)
            self.assertEqual((again[0], again[1]["replayed"], again[1]["mid"]), (200, True, first[1]["mid"]))
            self.assertEqual(len((await self.card())["pendingTexts"]), 1)
            self.assertEqual((await self.send(b"Allow it", "allow", "t2", op="pick-op-0001"))[0], 409)
        self.run_(go())

    def test_steps_and_answers_survive_a_restart(self):
        async def go():
            await self.waiting()
            await self.attach(step("t2"))
            await self.send(b"Allow it", "allow", "t1")
        self.run_(go())
        S._load()

        async def after():
            seen = (await self.card())["replySteps"]
            self.assertEqual([(s["id"], s.get("answer")) for s in seen["steps"]], [("t1", "allow"), ("t2", None)])
        self.run_(after())

    def test_pendingvia_carries_the_buttons_and_still_only_dictation_besides(self):
        async def go():
            await self.waiting()
            await self.send(b"Allow it", "allow", "t1")
            await self.send(b"Some spoken words", "dictation", "")
            await self.send(b"Mini words", "mini", "")
            card = await self.card()
            self.assertEqual(card["pendingVia"], ["allow", "dictation", None])
            lane = S._remote_lane_cards("facilitator")
            [mine] = [b for b in lane["boxes"] if b["id"] == "m1"]
            self.assertEqual(mine["pendingVia"], ["allow", "dictation", None])
            self.assertIn("pendingVia", S.LANE_CARD_FIELDS)
        self.run_(go())


class Doors(unittest.TestCase):
    def test_steps_is_on_the_agent_door_the_seal_list_and_the_lanes_list(self):
        self.assertIn(("POST", "/steps"), operator_link.SEALED_ROUTES)
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/steps")], "box")
        self.assertEqual(S.LANE_ROUTES["/steps"], "box")
        self.assertIn("/steps", operator_link.KNOWN_ROUTES)
        [route] = [r for r in S.ROUTES if getattr(r, "path", None) == "/steps"]
        self.assertEqual(sorted(route.methods), ["OPTIONS", "POST"] if "OPTIONS" in route.methods else ["POST"])


if __name__ == "__main__":
    unittest.main()
