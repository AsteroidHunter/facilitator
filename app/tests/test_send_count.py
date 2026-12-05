"""The board counts the messages the person sends on each card (server.py:
_post_send, box["sends"]), the count the pages work the grey line in a card's empty
typing box out from (composeLine in card-logic.js), so the line moves at the person's
send, never at an agent's reply, and is the same on the Mac and the phone.

  counted   each message the person sends on a card adds one, on that card alone, and
            the Mac's reading (/state), the phone's (/m/state) and the saved state agree
  not       an agent's message, an agent's reply, a button's answer to a waiting step, a
            send that was refused and one sent again under its operation id add nothing
  kept      a restart keeps the count, and a card from before the count starts at none

The server is loaded as a module, every file it writes moved into a temporary folder.

    python3 -B -m unittest tests/test_send_count.py -v
"""

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

import test_block_steps_board as B  # noqa: E402

S = B.S


class Sends(B.Board):
    async def mac(self, box="m1"):
        status, state = await self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in state["boxes"] if b["id"] == box)["sends"]

    async def phone(self, box="m1"):
        status, state = await self.page("GET", "/m/state")
        self.assertEqual(status, 200)
        return next(b for b in state["boxes"] if b["id"] == box)["sends"]

    async def counts(self, box="m1"):
        return (await self.mac(box), await self.phone(box), self.saved_card(box).get("sends", 0))

    def saved_card(self, box="m1"):
        return next(b for b in self.saved()["boxes"] if b["id"] == box)

    def test_each_message_the_person_sends_adds_one_on_its_card_alone(self):
        async def go():
            self.assertEqual(await self.counts("m1"), (0, 0, 0))
            for n, words in enumerate((b"first", b"second", b"third"), start=1):
                self.assertEqual((await self.page("POST", "/send", "box=m1", words))[0], 200)
                self.assertEqual(await self.counts("m1"), (n, n, n))
            self.assertEqual((await self.page("POST", "/send", "box=m2&via=mini", b"from the small card"))[0], 200)
            self.assertEqual((await self.page("POST", "/send", "box=m2&via=dictation", b"spoken"))[0], 200)
            self.assertEqual(await self.counts("m2"), (2, 2, 2))
            self.assertEqual(await self.counts("m1"), (3, 3, 3))
            self.assertEqual(await self.counts("m3"), (0, 0, 0))
        self.run_(go())

    def test_an_agents_message_and_an_agents_replies_add_none(self):
        async def go():
            self.assertEqual((await self.page("POST", "/send", "box=m1", b"mine"))[0], 200)
            self.assertEqual((await self.agent("POST", "/send", "box=m1", b"from an agent"))[0], 200)
            self.assertEqual((await self.page("POST", "/send", "box=m1&by=agent&agent=claude", b"for me"))[0], 200)
            for words in (b"first answer", b"second answer", b"third answer"):
                self.assertEqual((await self.reply(words))[0], 200)
            card = await self.card()
            self.assertEqual(card["replies"], 3)   # the reply count moves with every answer, the send count does not
            self.assertEqual(card["sends"], 1)
            self.assertEqual(await self.counts("m1"), (1, 1, 1))
        self.run_(go())

    def test_a_button_answer_adds_none_and_the_words_after_it_add_one(self):
        async def go():
            await self.waiting()
            self.assertEqual((await self.send(b"Allow it", "allow", "t1"))[0], 200)
            self.assertEqual(await self.counts("m1"), (0, 0, 0))
            self.assertEqual((await self.page("POST", "/send", "box=m1", b"and carry on"))[0], 200)
            self.assertEqual(await self.counts("m1"), (1, 1, 1))
        self.run_(go())

    def test_a_refused_send_and_a_send_sent_again_add_nothing(self):
        async def go():
            self.assertEqual((await self.page("POST", "/send", "box=m1", b""))[0], 400)
            self.assertEqual((await self.page("POST", "/send", "box=m9", b"no such card"))[0], 400)
            self.assertEqual(await self.counts("m1"), (0, 0, 0))
            first = await self.page("POST", "/send", "box=m1&op=count-op-0001", b"once")
            again = await self.page("POST", "/send", "box=m1&op=count-op-0001", b"once")
            self.assertEqual((first[0], again[0], again[1].get("replayed")), (200, 200, True))
            self.assertEqual(await self.counts("m1"), (1, 1, 1))
            self.assertEqual((await self.page("POST", "/send", "box=m1&op=count-op-0001", b"other words"))[0], 409)
            self.assertEqual(await self.counts("m1"), (1, 1, 1))
        self.run_(go())

    def test_a_restart_keeps_the_count_and_a_card_from_before_it_starts_at_none(self):
        async def go():
            for words in (b"one", b"two"):
                await self.page("POST", "/send", "box=m1", words)
            self.assertEqual(await self.counts("m1"), (2, 2, 2))
        self.run_(go())
        # a board saved before the count was kept: the card has no field at all
        state = self.saved()
        for box in state["boxes"]:
            if box["id"] == "m3":
                self.assertNotIn("sends", box)
        S._load()
        self.app = S.build_app()

        async def after():
            self.assertEqual(await self.counts("m1"), (2, 2, 2))
            self.assertEqual(await self.counts("m3"), (0, 0, 0))
            await self.page("POST", "/send", "box=m3", b"first on an old card")
            self.assertEqual(await self.counts("m3"), (1, 1, 1))
        self.run_(after())


if __name__ == "__main__":
    unittest.main()
