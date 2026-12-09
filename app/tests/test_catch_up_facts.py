"""The facts a card's agent is handed about time on the card, so it can tell
when the person comes back after a while (server.py: the claim's message_ts,
said_ts, replies_since, last_reply_ts, opened_ts, opened_new, opened_before_ts
and unread, _note_said, _note_opened, _catch_up; agent_operator/cards.py:
prompt_text, catch_up_line, ago).

  claim     a claim gives when each message was sent; once the person's words
            have been answered, the next claim gives when they last wrote,
            how many replies were posted since and when the last one was
  agent     a message an agent sent for the person is not the person writing
  release   words let go unanswered do not count as the person's last words
  opened    a claim gives when the person last opened the card with unread
            replies, how many, and the time before that, and how many of its
            replies they have still not opened
  prompt    the card's message holds one line of those facts under its first
            line and the time each message was sent, and reads as it always
            did when the board gives none of them; answers the operator takes
            off the front of a claim take their send times with them

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -m unittest tests/test_catch_up_facts.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="catch-up-logs-"))
sys.path.insert(0, str(ROOT / "tests"))
sys.path.insert(0, str(ROOT / "agent_operator"))

import cards  # noqa: E402
import lanes  # noqa: E402
from scratch_board import untimed  # noqa: E402


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_catch_up", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
MINUTE = 60.0
HOUR = 60 * MINUTE
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PAGE_WRITE = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
              "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141", "origin": f"http://127.0.0.1:{S.PORT}"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, until=None):
    """One request through app: (status, answer)."""
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        if until is not None:
            await until.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Claim(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="catch-up-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "catch up", "items": [
            {"id": "m1", "bucket": "meta", "title": "Windows!", "project": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        S._load()
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.paths.stop()
        S._lane_heard.clear()
        S._keepers.clear()
        S._keep_ended.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b""):
        return self.run_(ask(self.app, method, path, query, body, CURL))

    def write(self, words):
        """The person writes on the card from the board's page."""
        status, said = self.run_(ask(self.app, "POST", "/send", "box=m1", words, PAGE_WRITE))
        self.assertEqual(status, 200, said)

    def claim(self):
        """The lane's listener claims the card and confirms it: the claim."""
        S._typed_at.clear()     # past the person's typing hold

        async def listen():
            stays = asyncio.Event()
            return await ask(self.app, "GET", "/wait", "project=facilitator&timeout=0&agent=opus", headers=CURL,
                             until=stays)

        status, claim = self.run_(listen())
        self.assertEqual((status, claim.get("box")), (200, "m1"), claim)
        status, said = self.agent("POST", "/ack", "project=facilitator&token=" + claim["ack"])
        self.assertEqual((status, said.get("ok")), (200, True), said)
        return claim

    def reply(self, words, claim=None):
        query = "box=m1" + ("&claim=" + claim["ack"] if claim else "")
        status, said = self.agent("POST", "/reply", query, words)
        self.assertEqual(status, 200, said)

    # -- claim
    def test_a_first_claim_gives_when_each_message_was_sent_and_nothing_about_earlier_words(self):
        before = time.time()
        self.write(b"Windows build, where are we?")
        self.write(b"and how long is left?")
        after = time.time()
        claim = self.claim()
        self.assertEqual(len(claim["message_ts"]), 2)
        for ts in claim["message_ts"]:
            self.assertTrue(before <= ts <= after, claim["message_ts"])
        self.assertLessEqual(claim["message_ts"][0], claim["message_ts"][1])
        for field in ("said_ts", "replies_since", "last_reply_ts"):
            self.assertNotIn(field, claim)

    def test_the_next_claim_gives_when_the_person_last_wrote_and_the_replies_since(self):
        self.write(b"Why isn't the whole fence getting painted yet?")
        first = self.claim()
        said_at = first["message_ts"][-1]
        self.reply(b"Because the builders were stopped.", first)
        # two progress replies while the work runs, with no word from the person
        self.reply(b"Windows progress: 20 of 25 pieces merged.")
        self.reply(b"Windows progress: the help pages are merged.")
        last = S._box("m1")["reply_ts"]
        self.write(b"Now?")
        claim = self.claim()
        self.assertEqual(claim["said_ts"], said_at)
        self.assertEqual(claim["replies_since"], 3)
        self.assertEqual(claim["last_reply_ts"], last)
        self.assertEqual(claim["messages"], ["Now?"])

    # -- opened
    def test_a_claim_gives_when_the_person_last_opened_the_card_with_unread_replies(self):
        self.write(b"first words")
        first = self.claim()
        self.reply(b"first answer", first)
        self.assertNotIn("opened_ts", first)
        # they open the card and read that answer
        early = time.time()
        self.seen(1)
        self.reply(b"progress one")
        self.reply(b"progress two")
        # a mark that does not raise the count is not an opening with unread replies
        self.seen(1)
        later = time.time()
        self.seen(3)
        self.write(b"Now?")
        claim = self.claim()
        self.assertNotIn("unread", claim)
        self.assertEqual(claim["opened_new"], 2)
        self.assertTrue(later <= claim["opened_ts"] <= time.time(), claim)
        self.assertTrue(early <= claim["opened_before_ts"] <= later, claim)

    def test_a_claim_gives_how_many_replies_the_person_has_not_opened(self):
        self.write(b"first words")
        first = self.claim()
        self.reply(b"first answer", first)
        self.seen(1)
        self.reply(b"progress one")
        self.reply(b"progress two")
        # spoken from somewhere else, with the card not opened since
        status, said = self.run_(ask(self.app, "POST", "/send", "box=m1&via=voice", b"how is it going", PAGE_WRITE))
        self.assertEqual(status, 200, said)
        claim = self.claim()
        self.assertEqual(claim["unread"], 2)

    def seen(self, n):
        status, said = self.run_(ask(self.app, "POST", "/seen", "", json.dumps({"m1": n}).encode(), PAGE_WRITE))
        self.assertEqual(status, 200, said)

    # -- agent
    def test_a_message_an_agent_sent_for_the_person_is_not_the_person_writing(self):
        self.write(b"first words")
        first = self.claim()
        self.reply(b"first answer", first)
        self.write(b"second words")
        second = self.claim()
        said_at = second["message_ts"][-1]
        self.reply(b"second answer", second)
        status, said = self.agent("POST", "/send", "box=m1&by=agent&agent=voice-assistant", b"said for the person")
        self.assertEqual(status, 200, said)
        third = self.claim()
        self.assertEqual(third["message_by"], ["agent"])
        self.assertEqual((third["said_ts"], third["replies_since"]), (said_at, 1))
        self.reply(b"third answer", third)
        self.write(b"third words")
        fourth = self.claim()
        self.assertEqual((fourth["said_ts"], fourth["replies_since"]), (said_at, 2))

    # -- release
    def test_words_let_go_unanswered_are_not_the_persons_last_words(self):
        self.write(b"first words")
        first = self.claim()
        said_at = first["message_ts"][-1]
        self.reply(b"first answer", first)
        self.write(b"words nobody answers")
        dropped = self.claim()
        status, said = self.agent("POST", "/release", "box=m1&claim=" + dropped["ack"])
        self.assertEqual((status, said), (200, {"ok": True}))
        self.write(b"hello?")
        claim = self.claim()
        self.assertEqual((claim["said_ts"], claim["replies_since"]), (said_at, 1))


class Prompt(unittest.TestCase):
    NOW = 1_794_905_000.0

    def card(self, **more):
        claim = {"box": "m1843", "title": "Windows!", "messages": ["Now?"], "message_via": ["mini"],
                 "message_by": [None], "message_agent": [None]}
        claim.update(more)
        return claim

    def test_a_card_after_a_long_gap_says_when_the_person_last_wrote_and_what_came_since(self):
        claim = self.card(message_ts=[self.NOW - 20], said_ts=self.NOW - 13 * HOUR - 4 * MINUTE,
                          replies_since=17, last_reply_ts=self.NOW - 9 * HOUR - 44 * MINUTE,
                          opened_ts=self.NOW - 30, opened_new=8, opened_before_ts=self.NOW - 11 * HOUR - 42 * MINUTE)
        self.assertEqual(cards.prompt_text(claim, now=self.NOW),
                         "Card m1843: Windows!\n"
                         "Before these messages, the person last wrote on this card 13 hours and 4 minutes ago. "
                         "17 replies were posted on it since then, the last one 9 hours and 44 minutes ago. "
                         "The person last opened the card with unread replies under a minute ago, 8 of them; before that, "
                         "11 hours and 42 minutes ago.\n\n"
                         "Message from the person, typed in the small card, sent under a minute ago:\nNow?")

    def test_replies_still_unread_are_counted(self):
        one = self.card(last_reply_ts=self.NOW - HOUR, unread=1)
        self.assertTrue(cards.prompt_text(one, now=self.NOW).startswith(
            "Card m1843: Windows!\nThe last reply on this card was posted 1 hour ago. 1 reply on it is still unread."
            "\n\n"))
        many = self.card(said_ts=self.NOW - 13 * HOUR, replies_since=12, last_reply_ts=self.NOW - 9 * HOUR, unread=8)
        self.assertIn("the last one 9 hours ago. 8 replies on it are still unread.\n\n",
                      cards.prompt_text(many, now=self.NOW))

    def test_an_opening_with_no_earlier_one_says_only_when(self):
        claim = self.card(opened_ts=self.NOW - 5 * MINUTE, opened_new=1)
        self.assertTrue(cards.prompt_text(claim, now=self.NOW).startswith(
            "Card m1843: Windows!\nThe person last opened the card with unread replies 5 minutes ago, 1 of them.\n\n"))

    def test_one_reply_since_and_none_since_read_as_such(self):
        one = self.card(said_ts=self.NOW - 3 * MINUTE, replies_since=1, last_reply_ts=self.NOW - 2 * MINUTE)
        self.assertIn("Before these messages, the person last wrote on this card 3 minutes ago. "
                      "1 reply was posted on it since then, 2 minutes ago.\n\n", cards.prompt_text(one, now=self.NOW))
        none = self.card(said_ts=self.NOW - 2 * 24 * HOUR - 5 * HOUR, replies_since=0, last_reply_ts=self.NOW - 3 * 24 * HOUR)
        self.assertIn("Before these messages, the person last wrote on this card 2 days and 5 hours ago. "
                      "Nothing was posted on it since then.\n\n", cards.prompt_text(none, now=self.NOW))

    def test_a_card_with_replies_and_no_record_of_the_persons_words_gives_the_last_reply(self):
        claim = self.card(last_reply_ts=self.NOW - HOUR)
        self.assertTrue(cards.prompt_text(claim, now=self.NOW).startswith(
            "Card m1843: Windows!\nThe last reply on this card was posted 1 hour ago.\n\n"))

    def test_a_claim_without_the_facts_reads_as_it_always_did(self):
        self.assertEqual(cards.prompt_text(self.card(), now=self.NOW),
                         "Card m1843: Windows!\n\nMessage from the person, typed in the small card:\nNow?")

    def test_each_message_says_when_it_was_sent(self):
        claim = self.card(messages=["first", "second"], message_via=[None, "voice"], message_by=[None, None],
                          message_agent=[None, None], message_ts=[self.NOW - 10 * HOUR, self.NOW - 30])
        self.assertTrue(cards.prompt_text(claim, now=self.NOW).endswith(
            "Message from the person, sent 10 hours ago:\nfirst\n\n"
            "Message from the person, spoken, sent under a minute ago:\nsecond"))

    def test_a_held_result_note_goes_under_the_facts(self):
        claim = self.card(last_reply_ts=self.NOW - HOUR)
        text = cards.result_held_text(cards.prompt_text(claim, now=self.NOW))
        self.assertTrue(text.startswith("Card m1843: Windows!\nThe last reply on this card was posted 1 hour ago.\n\n"
                                        + cards.RESULT_HELD + "\n\n"))

    def test_answers_taken_off_the_front_of_a_claim_take_their_send_times_with_them(self):
        claim = self.card(messages=["1", "and fix the fan"], message_via=[None, None], message_by=[None, None],
                          message_agent=[None, None], message_ts=[self.NOW - 60, self.NOW - 10 * HOUR])
        rest = lanes._after(claim, 1)
        self.assertEqual((rest["messages"], rest["message_ts"]), (["and fix the fan"], [self.NOW - 10 * HOUR]))
        self.assertTrue(cards.prompt_text(rest, now=self.NOW).endswith(
            "Message from the person, sent 10 hours ago:\nand fix the fan"))

    def test_the_other_tests_take_the_time_facts_off_word_for_word(self):
        timed = self.card(message_ts=[self.NOW - 20], said_ts=self.NOW - 13 * HOUR, replies_since=12,
                          last_reply_ts=self.NOW - 9 * HOUR - 44 * MINUTE, opened_ts=self.NOW - 30, opened_new=8,
                          opened_before_ts=self.NOW - 11 * HOUR, unread=3)
        self.assertEqual(untimed(cards.prompt_text(timed, now=self.NOW)), cards.prompt_text(self.card(), now=self.NOW))

    def test_ages_read_in_plain_words(self):
        for seconds, words in ((0, "under a minute ago"), (59, "under a minute ago"), (60, "1 minute ago"),
                               (119, "1 minute ago"), (45 * MINUTE, "45 minutes ago"), (HOUR, "1 hour ago"),
                               (HOUR + MINUTE, "1 hour and 1 minute ago"), (23 * HOUR + 59 * MINUTE,
                                                                             "23 hours and 59 minutes ago"),
                               (24 * HOUR, "1 day ago"), (3 * 24 * HOUR + 2 * HOUR, "3 days and 2 hours ago"),
                               (-5, "under a minute ago")):
            self.assertEqual(cards.ago(seconds), words, seconds)


if __name__ == "__main__":
    unittest.main()
