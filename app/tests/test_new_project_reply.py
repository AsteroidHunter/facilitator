"""A new project's Omni Ticket #1 starts with a reply that is a greeting and a tip,
picked at random; writing on the card starts the project's agent (server.py:
_first_omni_reply, _post_project, _create_box_record),
driven through the board's own application.

  first     the card added with a project holds a greeting and a tip as its reply, full
            and small, on the board's reading and the phone's, and nothing
            else in the lane holds them
  starting  the reply is a starting one, as a seeded card's context is: no
            reply counted, no agent stamp or name, the card still new, nothing
            queued, and the lane's listener is handed nothing
  later     an Omni card made later in the project starts empty
  old       a project added before the steps existed gains nothing, across a
            restart and another project being added
  closed    a card whose only words are a starting reply goes to Done when it is
            closed, never deleted as an empty card, saved in one copy or three

The server is loaded as a module, every file it writes moved into a temporary
folder, and its home is a temporary folder too.

    python3 -m unittest tests/test_new_project_reply.py
"""

import asyncio
import copy
import importlib.util
import json
import os
import re
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="new-project-reply-logs-"))

TIPS = (
    "Pro-tip: **Command + T** is the niftiest way to create a new card!",
    "Pro-tip: **Control + Shift + Left and Right arrows** move to the previous or next card, even while you type.",
    "Pro-tip: **Control + Shift + Backspace** marks a card Done, even while you type.",
)
GREETINGS = (
    "So, what is {name} all about?",
    "Hi, how can I help you today?",
    "Welcome to {name}. What are we building?",
    "A fresh project. Where would you like to start?",
    "Hello! Tell me about {name}, and we can get going.",
)
# a card's reply is its greeting, a blank line and one pro-tip
SHAPE = re.compile(r"\A(?P<greeting>[^\n]+)\n\n" + "(?P<tip>" + "|".join(re.escape(t) for t in TIPS) + r")\Z")


def starts_like_first_reply(text, name):
    found = SHAPE.match(text)
    return bool(found) and found["greeting"] in [g.replace("{name}", name) for g in GREETINGS]


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_new_project_reply", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}


def scope_of(method, path, query="", headers=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return status, json.loads(data) if data else None


class NewProjectReply(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="new-project-reply-run-")).resolve()
        self.home = self.dir / "home"
        for name in ("older", "newer", "newer-still"):
            (self.home / name).mkdir(parents=True)
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.env = mock.patch.dict(os.environ, {"HOME": str(self.home)})
        self.env.start()
        S._load()
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.env.stop()
        self.paths.stop()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def page(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body,
                               PAGE_READ if method == "GET" else PAGE_WRITE))

    def add_project(self, name):
        status, answer = self.page("POST", "/project", f"name={name}", str(self.home / name).encode())
        self.assertEqual(status, 200, answer)
        return answer["id"]

    def board_lane(self, project):
        status, board = self.page("GET", "/state")
        self.assertEqual(status, 200)
        return [b for b in board["boxes"] if b["project"] == project]

    def saved_lane(self, project):
        return [b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b.get("project") == project]

    def restart(self):
        S._load()
        self.app = S.build_app()

    # -- cases
    def test_the_first_card_holds_the_steps_as_a_starting_reply(self):
        lane = self.add_project("newer")
        cards = self.board_lane(lane)
        self.assertEqual([b["title"] for b in cards], ["Omni Ticket #1"])
        card = cards[0]
        steps = card["replyFull"]
        self.assertTrue(starts_like_first_reply(steps, "newer"), steps)
        self.assertEqual((card["reply"], card["replyShort"]), (steps, steps))
        # a starting reply, which no agent wrote
        self.assertEqual((card["replies"], card["olderReplies"], card["agentTs"], card["agent"]), (0, 0, 0, ""))
        self.assertEqual((card["replyKind"], card["state"], card["pending"]), ("", "new", 0))
        saved = self.saved_lane(lane)[0]
        self.assertEqual(saved["reply_full"], steps)
        self.assertNotIn("reply", saved)
        self.assertNotIn("reply_short", saved)
        self.assertEqual((saved["full_replies"], saved["seen"], saved["ball"]), (0, 0, "me"))
        # the phone reads the same reply
        with S._lock:
            self.assertEqual(S._phone_box(S._box(card["id"]))["replyFull"], steps)
        # the lane's listener has nothing to take and nothing unread
        self.assertNotIn(card["id"], S._state["inbox"])
        self.assertEqual(S._wait_poll(lane), (None, None))
        self.assertEqual(self.page("GET", "/unread", f"project={lane}"), (200, {"queued": 0, "claimed": 0}))
        # and a restart keeps it as it is
        self.restart()
        self.assertEqual(self.board_lane(lane)[0]["replyFull"], steps)

    def test_every_greeting_and_every_tip_can_be_picked(self):
        self.assertEqual(S.FIRST_OMNI_TIPS, TIPS)
        self.assertEqual(S.FIRST_OMNI_GREETINGS, GREETINGS)
        for n, greeting in enumerate(GREETINGS):
            for m, tip in enumerate(TIPS):
                got = S._first_omni_reply("Atlas", pick=lambda pool, n=n: pool[n],
                                          pick_tip=lambda pool, m=m: pool[m])
                self.assertEqual(got, greeting.replace("{name}", "Atlas") + "\n\n" + tip)
                self.assertNotIn("{", got)
        for tip in TIPS:
            self.assertTrue(tip.startswith("Pro-tip: **") and "—" not in tip and not tip.endswith("..."))

    def test_the_random_picks_stay_among_the_five_and_three(self):
        seen = {S._first_omni_reply("Atlas") for _ in range(2000)}
        self.assertEqual(seen, {g.replace("{name}", "Atlas") + "\n\n" + t for g in GREETINGS for t in TIPS})

    def test_a_project_with_no_usable_name_gets_no_greeting_that_needs_one(self):
        free = [g for g in GREETINGS if "{name}" not in g]
        for name in ("", "   ", None):
            for n in range(len(free)):
                got = S._first_omni_reply(name, pick=lambda pool, n=n: pool[n], pick_tip=lambda pool: pool[0])
                self.assertEqual(got, free[n] + "\n\n" + TIPS[0])
            seen = {S._first_omni_reply(name) for _ in range(500)}
            self.assertEqual(seen, {g + "\n\n" + t for g in free for t in TIPS})

    def test_a_later_omni_card_starts_empty(self):
        lane = self.add_project("newer")
        status, made = self.page("POST", "/create", f"project={lane}", b"omni")
        self.assertEqual(status, 200, made)
        cards = {b["id"]: b for b in self.board_lane(lane)}
        self.assertEqual(len(cards), 2)
        later = cards[made["id"]]
        self.assertIsNotNone(S._omni_number(later["title"]), "the later card is not an Omni card")
        self.assertEqual(later["replyFull"], "")
        firsts = [b["replyFull"] for b in cards.values() if b["id"] != made["id"]]
        self.assertTrue(starts_like_first_reply(firsts[0], "newer"), firsts)
        status, made = self.page("POST", "/create", "project=facilitator", b"omni")
        self.assertEqual(status, 200, made)
        self.assertEqual([b["replyFull"] for b in self.board_lane("facilitator")], [""])

    def close_from_page(self, box_id):
        status, answer = self.page("POST", "/close", f"box={box_id}")
        self.assertEqual(status, 200, answer)
        return answer

    def test_a_card_whose_only_words_are_a_starting_reply_goes_to_done_when_closed(self):
        # a card with no reply counted and only a starting reply holds words: closing
        # it files it in Done with them, and never deletes it as an empty card
        lane = self.add_project("newer")
        self.restart()
        first = self.board_lane(lane)[0]
        steps = first["replyFull"]
        self.assertTrue(starts_like_first_reply(steps, "newer"), steps)
        self.assertEqual(self.close_from_page(first["id"])["action"], "done")
        closed = [b for b in self.board_lane(lane) if b["id"] == first["id"]]
        self.assertEqual(len(closed), 1, "the closed card is gone from the board")
        self.assertTrue(closed[0]["done"])
        self.assertEqual(closed[0]["replyFull"], steps)

        # the same card saved in the three-field shape every board wrote until now,
        # with no reply counted: the start trims it and it still holds its words
        status, made = self.page("POST", "/create", f"project={lane}", b"Old shape card")
        self.assertEqual(status, 200, made)
        words = "Words of an old shape card\n---\nbelow the line"
        with S._lock:
            card = S._box(made["id"])
            card["reply"] = card["reply_full"] = card["reply_short"] = words
            card["replies"] = 0
            S._save()
        self.restart()
        saved = [b for b in self.saved_lane(lane) if b["id"] == made["id"]][0]
        self.assertEqual(saved["reply_full"], words)
        self.assertNotIn("reply", saved)
        self.assertNotIn("reply_short", saved)
        self.assertEqual(self.close_from_page(made["id"])["action"], "done")
        closed = [b for b in self.board_lane(lane) if b["id"] == made["id"]]
        self.assertEqual(len(closed), 1, "the old shape card was deleted as if it were empty")
        self.assertTrue(closed[0]["done"])
        self.assertEqual(closed[0]["replyFull"], words)

        # and one that still holds its words in reply alone (an older helper's card,
        # before any start has trimmed it) is no more empty than the others
        status, made = self.page("POST", "/create", f"project={lane}", b"Reply only card")
        self.assertEqual(status, 200, made)
        with S._lock:
            card = S._box(made["id"])
            card.pop("reply_full", None)
            card["reply"] = "Only in reply"
            card["replies"] = 0
            self.assertTrue(S._box_has_content(card))
        self.assertEqual(self.close_from_page(made["id"])["action"], "done")
        self.assertEqual([b["done"] for b in self.board_lane(lane) if b["id"] == made["id"]], [True])

        # a card with no words at all is still deleted when closed
        status, made = self.page("POST", "/create", f"project={lane}", b"")
        self.assertEqual(status, 200, made)
        self.assertEqual(self.close_from_page(made["id"])["action"], "deleted")

    def test_a_project_added_before_gains_nothing(self):
        # the project as it was added before the steps existed: the same route
        # with an empty starting reply, and a card of its own made later
        with mock.patch.object(S, "_first_omni_reply", lambda name: ""):
            older = self.add_project("older")
        status, made = self.page("POST", "/create", f"project={older}", b"omni")
        self.assertEqual(status, 200, made)
        # taken after a restart, once the board's own migrations have run on it
        self.restart()
        before = copy.deepcopy([b for b in S._state["boxes"] if b.get("project") == older])
        self.assertEqual([b["reply_full"] for b in before], ["", ""])
        newer = self.add_project("newer")
        self.restart()
        self.add_project("newer-still")
        self.assertEqual(self.saved_lane(older), before)
        self.assertEqual([b["replyFull"] for b in self.board_lane(older)], ["", ""])
        self.assertTrue(starts_like_first_reply(self.board_lane(newer)[0]["replyFull"], "newer"))


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
