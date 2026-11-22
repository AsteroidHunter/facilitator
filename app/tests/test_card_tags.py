"""Tags on cards (server.py: _tag_form, _post_tag, _post_untag, _get_tags,
_get_tags_cards): any number of short words on a card, put on and taken off one
at a time by an agent or the person, no interface.

  form      Obsidian's tag rules (one leading # dropped, no spaces, no character
            that ends a tag there: the other ASCII marks and the punctuation
            blocks; letters of any script, digits, _ - /, emoji and other
            symbols; not ASCII digits alone; no leading /; case-insensitive,
            first spelling shown, a parent counts and finds its nested tags);
            250 characters and 100 per card are the board's own limits; what
            breaks a rule is refused with words, and nothing is stored
  add       a tag is added once, kept with when and by whom, with a transcript
            row that moves the card's changed time; adding it again changes nothing
  remove    one tag at a time; one not there is answered as already gone
  by whom   the key with agent= is an agent; the window's cookie and the
            phone's sign-in are the person; no key and no sign-in is refused
  reads     GET /props, GET /tags (counts, lane-scoped) and GET /tags/cards
  keeping   restarts, renames, the Bin and deletion for good, as the branch has
  servers   a server's key reaches only its own lane's cards and tags
  op        both writes take op= like other agent writes

The board's application is driven in-process, every file it writes moved into a
temporary folder.

    python3 -B -m unittest tests/test_card_tags.py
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
LOGS = Path(tempfile.mkdtemp(prefix="card-tags-logs-"))
sys.path.insert(0, str(ROOT))
import bridge_auth  # noqa: E402
from bridge_gate import BridgeGate  # noqa: E402


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_card_tags", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
operator_link = S.operator_link
PASS = "Fixture-Bridge-7"
KEY = "k" * 43
WINDOW = "w" * 43
PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
PHONE = ("127.0.0.1", S.BRIDGE_PORT)


async def ask(app, method, path, query="", body=b"", headers=None, server=None, extra=None):
    sent, given = [], [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or CURL)}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": server or ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in head.items()], **(extra or {})}
    await app(scope, receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Tags(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="card-tags-run-")).resolve()
        self.addCleanup(shutil.rmtree, self.dir, True)
        (self.dir / "seed.json").write_text(json.dumps({"title": "tags", "items": [
            {"id": "m1", "bucket": "meta", "title": "First card", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "Second card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Demo card", "project": "demo"},
        ]}))
        patches = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        patches.start()
        self.addCleanup(patches.stop)
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        S._save()
        self.app = S.build_app()
        self.addCleanup(lambda: setattr(S, "_remote", None) if S._remote is None else None)

    def run_(self, coro):
        return asyncio.run(coro)

    def agent(self, method, path, query="", body=b""):
        return self.run_(ask(self.app, method, path, query, body, CURL))

    def tag(self, box, tag, who="claude"):
        return self.agent("POST", "/tag", f"box={box}&tag={tag}&agent={who}")

    def rows(self):
        path = S.TRANSCRIPT_PATH
        return [json.loads(l) for l in path.read_text().splitlines() if l] if path.exists() else []

    def kept(self, box):
        return next(b for b in json.loads(S.STATE_PATH.read_text())["boxes"] if b["id"] == box)

    def names(self, box):
        return [t["tag"] for t in self.agent("GET", "/props", f"box={box}")[1]["tags"]]

    # -- the form (Obsidian's rules, obsidian.md/help/tags)
    def test_the_form_follows_obsidian(self):
        for given, kept in (("bug", "bug"), ("#bug", "bug"), ("  Needs_Review  ", "Needs_Review"),
                            ("kebab-case", "kebab-case"), ("PascalCase", "PascalCase"), ("y1984", "y1984"),
                            ("inbox/to-read", "inbox/to-read"), ("a/b/c", "a/b/c"), ("🔥", "🔥"), ("bug🔥", "bug🔥"),
                            ("👨\u200d👩\u200d👧", "👨\u200d👩\u200d👧"), ("日本語", "日本語"), ("Ünï", "Ünï"),
                            ("हिंदी", "हिंदी"), ("עִבְרִית", "עִבְרִית"), ("a1/2", "a1/2"), ("x" * 250, "x" * 250),
                            # what Obsidian takes into a tag beyond letters: a middle dot, a full-width
                            # sign, a currency sign, a symbol, a skin tone, a flag, an emoji newer than
                            # this Python's Unicode tables, Arabic digits, digits with a /, a trailing /
                            ("a·b", "a·b"), ("日本・語", "日本・語"), ("Coffee＆Tea", "Coffee＆Tea"), ("q9€euro", "q9€euro"),
                            ("exam❋ple", "exam❋ple"), ("👍🏽", "👍🏽"), ("🇯🇵", "🇯🇵"),
                            ("🏴\U000e0067\U000e0062\U000e0073\U000e0063\U000e0074\U000e007f",
                             "🏴\U000e0067\U000e0062\U000e0073\U000e0063\U000e0074\U000e007f"),
                            ("\U0001faea", "\U0001faea"), ("١٢٣", "١٢٣"), ("2024/12", "2024/12"), ("inbox/", "inbox/"),
                            ("a//b", "a//b"), ("e\u0301", "é")):
            with self.subTest(given=given):
                self.assertEqual(S._tag_form(given), (kept, ""))
        for bad in ("", "   ", "#", "1984", "#1984", "Needs Review", "a b", "a\tb", "two\nlines", "a\u00a0b", "##bug",
                    "a#b", "a,b", "a.b", "a+b", "a$b", "a&b", "a=b", "a~b", "a^b", "a|b", "a`b", "a<b", "a'b", "a(b)",
                    "a—b", "a–b", "“a”", "a‼", "a\u200bb", "a\u00adb", "a\u200cb", "bug\u200d", "\u200dbug", "a\u200d/b",
                    "/a", "/", "x" * 251):
            with self.subTest(bad=bad):
                self.assertNotEqual(S._tag_form(bad)[1], "")
        self.assertIn("not a number", S._tag_form("1984")[1])
        self.assertIn("no spaces", S._tag_form("a b")[1])
        self.assertIn("'+'", S._tag_form("a+b")[1])
        # a reading or a removal is not held to the digits rule: 2024 is the parent of 2024/12
        self.assertEqual(S._tag_form("2024", False), ("2024", ""))

    def test_case_folds_in_every_script(self):
        for a, b in (("Straße", "STRASSE"), ("STRAẞE", "straße"), ("ΟΔΟΣ", "οδος"), ("Σίσυφος", "ΣΊΣΥΦΟΣ"),
                     ("ISTANBUL", "istanbul"), ("İstanbul", "i\u0307stanbul"), ("Ϊ\u0301", "ΐ"), ("ÉTÉ", "e\u0301te\u0301")):
            with self.subTest(a=a, b=b):
                self.assertEqual(S._tag_key(S._tag_form(a)[0]), S._tag_key(S._tag_form(b)[0]))
        # Unicode's own folding, not Turkish: a dotless ı is a letter of its own
        self.assertNotEqual(S._tag_key("ırmak"), S._tag_key("IRMAK"))

    def test_a_tag_that_breaks_the_form_is_refused_with_words_and_nothing_is_kept(self):
        for tag in ("%231984", "a%2Cb", "x" * 251, "", "%20", "line%0Atwo", "needs%20review", "%2Fa", "a%2Bb"):
            with self.subTest(tag=tag):
                status, said = self.agent("POST", "/tag", f"box=m1&tag={tag}&agent=claude")
                self.assertEqual(status, 400)
                self.assertTrue(said["error"])
        self.assertEqual(self.agent("POST", "/tag", "box=m1&agent=claude")[0], 400)
        self.assertEqual(self.agent("POST", "/tag", "tag=bug&agent=claude")[0], 400)
        self.assertEqual(self.agent("POST", "/tag", "box=m1&tag=a&tag=b&agent=claude")[0], 400)
        self.assertEqual(self.agent("POST", "/tag", "box=nope&tag=bug&agent=claude")[0], 400)
        self.assertNotIn("tags", self.kept("m1"))
        self.assertEqual([r for r in self.rows() if r["kind"] == "tag"], [])

    def test_a_leading_hash_is_not_part_of_the_tag_and_a_y1984_and_an_emoji_are_kept(self):
        self.assertEqual(self.tag("m1", "%23y1984")[1]["tag"], "y1984")
        self.assertEqual(self.tag("m1", "%F0%9F%94%A5")[1]["tag"], "🔥")
        self.assertEqual(self.tag("m1", "%231984")[0], 400)
        self.assertEqual(self.names("m1"), ["y1984", "🔥"])
        self.assertEqual(self.agent("POST", "/untag", "box=m1&tag=%23Y1984&agent=claude")[1]["removed"], True)

    def test_a_card_holds_the_safety_limit_of_tags_and_the_next_is_refused(self):
        for n in range(S.TAGS_PER_CARD):
            self.assertEqual(self.tag("m1", f"t{n}")[0], 200)
        status, said = self.tag("m1", "one-more")
        self.assertEqual(status, 400)
        self.assertIn(f"at most {S.TAGS_PER_CARD}", said["error"])
        self.assertEqual(self.tag("m1", "t3")[1]["added"], False)   # one already there is no addition
        self.assertEqual(self.agent("POST", "/untag", "box=m1&tag=t0&agent=claude")[0], 200)
        self.assertEqual(self.tag("m1", "one-more")[0], 200)

    def test_case_does_not_matter_and_the_first_spelling_is_shown(self):
        self.assertEqual(self.tag("m1", "Tag")[1]["added"], True)
        again = self.tag("m1", "TAG")
        self.assertEqual((again[1]["added"], again[1]["tags"][0]["tag"]), (False, "Tag"), "one tag, first spelling kept")
        time.sleep(0.02)
        self.assertEqual(self.tag("m2", "TAG")[1]["tag"], "TAG")   # a second card may spell it its own way
        self.assertEqual(self.agent("GET", "/tags", "project=facilitator")[1]["tags"], [{"tag": "Tag", "count": 2}])
        found = self.agent("GET", "/tags/cards", "project=facilitator&tag=tAg")[1]["cards"]
        self.assertEqual([c["id"] for c in found], ["m1", "m2"])
        self.assertEqual(self.agent("POST", "/untag", "box=m1&tag=tag&agent=claude")[1]["removed"], True)
        self.assertEqual(self.names("m1"), [])

    def test_a_parent_tag_finds_its_nested_tags_and_counts_them(self):
        S._state["boxes"].append({**S._box("m2"), "id": "m9", "title": "Ninth", "bucket": "meta"})
        self.tag("m1", "inbox/to-read")
        self.tag("m2", "Inbox/processing")
        self.tag("m2", "inbox/to-read")
        self.tag("m9", "inbox")
        self.tag("m3", "inbox/other-lane")
        self.tag("m1", "phonebook")
        # as Obsidian's Tags view, a count is of the times a tag is used: m2's two nested
        # tags add two to inbox, and the parent shows in the spelling first used
        tags = self.agent("GET", "/tags", "project=facilitator")[1]["tags"]
        self.assertEqual(tags, [{"tag": "inbox", "count": 4}, {"tag": "inbox/to-read", "count": 2},
                                {"tag": "Inbox/processing", "count": 1}, {"tag": "phonebook", "count": 1}])
        for tag, ids in (("inbox", ["m1", "m2", "m9"]), ("INBOX", ["m1", "m2", "m9"]), ("inbox%2Fto-read", ["m1", "m2"]),
                         ("inbox%2Fprocessing", ["m2"]), ("inb", []), ("to-read", []), ("phone", []),
                         ("phonebook", ["m1"])):
            with self.subTest(tag=tag):
                found = self.agent("GET", "/tags/cards", f"project=facilitator&tag={tag}")[1]["cards"]
                self.assertEqual([c["id"] for c in found], ids)
        self.assertEqual(self.agent("GET", "/tags", "project=demo")[1]["tags"],
                         [{"tag": "inbox", "count": 1}, {"tag": "inbox/other-lane", "count": 1}])

    def test_a_trailing_slash_is_a_tag_of_its_own_and_digits_can_be_a_parent(self):
        self.tag("m1", "text%2F")
        self.tag("m2", "text")
        self.tag("m2", "2024%2F12")
        self.assertEqual(self.names("m1"), ["text/"])
        for tag, ids in (("text", ["m1", "m2"]), ("text%2F", ["m1"]), ("2024", ["m2"]), ("2024%2F12", ["m2"])):
            with self.subTest(tag=tag):
                found = self.agent("GET", "/tags/cards", f"project=facilitator&tag={tag}")
                self.assertEqual([c["id"] for c in found[1]["cards"]], ids)
        counts = {t["tag"]: t["count"] for t in self.agent("GET", "/tags", "project=facilitator")[1]["tags"]}
        self.assertEqual(counts, {"text": 2, "text/": 1, "2024": 1, "2024/12": 1})

    def test_a_tag_kept_before_obsidian_rules_is_still_valid(self):
        S._box("m1")["tags"] = [{"tag": "exemplar", "ts": 1, "by": "agent", "agent": "claude"}]
        S._save()
        self.assertEqual(self.names("m1"), ["exemplar"])
        self.assertEqual(self.tag("m1", "Exemplar")[1]["added"], False)
        self.assertEqual(self.agent("GET", "/tags/cards", "project=facilitator&tag=exemplar")[1]["cards"][0]["id"], "m1")
        # the old form let a tag be digits alone; one kept that way still reads and comes off
        S._box("m2")["tags"] = [{"tag": "1984", "ts": 1, "by": "person", "agent": ""}]
        S._save()
        self.assertEqual([c["id"] for c in self.agent("GET", "/tags/cards", "project=facilitator&tag=1984")[1]["cards"]], ["m2"])
        self.assertEqual(self.agent("POST", "/untag", "box=m2&tag=1984&agent=claude")[1]["removed"], True)
        self.assertNotIn("tags", self.kept("m2"))

    # -- add and remove
    def test_add_keeps_when_and_by_whom_and_adding_again_changes_nothing(self):
        status, said = self.tag("m1", "Needs-Review")
        self.assertEqual((status, said["added"], said["tag"]), (200, True, "Needs-Review"))
        entry = self.kept("m1")["tags"][0]
        self.assertEqual((entry["tag"], entry["by"], entry["agent"]), ("Needs-Review", "agent", "claude"))
        self.assertAlmostEqual(entry["ts"], time.time(), delta=5)
        rows_before, rev = len(self.rows()), S._committed_rev
        again = self.tag("m1", "needs-review", who="codex")
        self.assertEqual((again[0], again[1]["added"]), (200, False))
        self.assertEqual(self.kept("m1")["tags"][0], entry, "the first time and agent stay")
        self.assertEqual((len(self.rows()), S._committed_rev), (rows_before, rev), "nothing saved, no row")

    def test_a_card_holds_any_number_of_tags_oldest_first(self):
        for t in ("b", "a", "c"):
            self.tag("m1", t)
        self.assertEqual(self.names("m1"), ["b", "a", "c"])
        self.assertEqual(self.names("m2"), [])

    def test_remove_takes_one_tag_and_one_not_there_is_already_gone(self):
        for t in ("a", "b", "c"):
            self.tag("m1", t)
        status, said = self.agent("POST", "/untag", "box=m1&tag=B&agent=claude")
        self.assertEqual((status, said["removed"]), (200, True))
        self.assertEqual(self.names("m1"), ["a", "c"])
        rows, rev = len(self.rows()), S._committed_rev
        status, said = self.agent("POST", "/untag", "box=m1&tag=b&agent=claude")
        self.assertEqual((status, said["removed"]), (200, False))
        self.assertEqual((len(self.rows()), S._committed_rev), (rows, rev))
        self.assertEqual(self.agent("POST", "/untag", "box=m1&tag=a%20b&agent=claude")[0], 400)
        for t in ("a", "c"):
            self.agent("POST", "/untag", f"box=m1&tag={t}&agent=claude")
        self.assertNotIn("tags", self.kept("m1"), "a card with none carries no field")

    def test_each_change_is_a_transcript_row_and_moves_the_changed_time(self):
        before = self.agent("GET", "/props", "box=m1")[1]["changed"]
        time.sleep(0.02)
        self.tag("m1", "bug", who="claude-opus-1")
        self.agent("POST", "/untag", "box=m1&tag=BUG&agent=claude-opus-1")   # the row names it as the card had it
        rows = [r for r in self.rows() if r["kind"] in ("tag", "untag")]
        self.assertEqual([(r["kind"], r["box"], r["tag"], r["by"], r["agent"]) for r in rows],
                         [("tag", "m1", "bug", "agent", "claude-opus-1"), ("untag", "m1", "bug", "agent", "claude-opus-1")])
        after = self.agent("GET", "/props", "box=m1")[1]["changed"]
        self.assertGreater(after, before)
        self.assertEqual(after, rows[-1]["ts"])

    # -- by whom
    def test_the_person_tags_through_the_window_and_the_phone_and_it_is_stored_as_the_persons(self):
        stack = S._make_server(BridgeGate).config.app
        auth_file = self.dir / "bridge-auth.json"
        for target, name, value in ((bridge_auth, "AUTH_FILE", auth_file),
                                    (bridge_auth, "LOCK_FILE", auth_file.with_suffix(".lock")),
                                    (S, "_BRIDGE_AUTH", bridge_auth), (S, "_board_lock", True),
                                    (S, "_agent_key", KEY),
                                    (S, "_window_keys", [{"hash": S._key_digest(WINDOW), "made": 0}])):
            patcher = mock.patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        bridge_auth.set_password(PASS)
        verdict, token = bridge_auth.login(PASS)
        self.assertEqual(verdict, "ok")
        window = {**PAGE_WRITE, "cookie": f"{S.WINDOW_COOKIE}={WINDOW}"}
        phone = {**PAGE_WRITE, "cookie": f"{bridge_auth.COOKIE}={token}"}
        keyed = {**CURL, "authorization": "Bearer " + KEY}

        def go(method, path, query, headers, server=None):
            return self.run_(ask(stack, method, path, query, b"", headers, server))
        # an agent with the key, named by agent=
        self.assertEqual(go("POST", "/tag", "box=m1&tag=from-agent&agent=claude-opus-1", keyed)[0], 200)
        # the window, whatever agent= it sends
        self.assertEqual(go("POST", "/tag", "box=m1&tag=from-window&agent=claude-opus-1", window)[0], 200)
        # the phone's signed-in session
        self.assertEqual(go("POST", "/tag", "box=m1&tag=from-phone", phone, PHONE)[0], 200)
        by = {t["tag"]: (t["by"], t["agent"]) for t in self.kept("m1")["tags"]}
        self.assertEqual(by, {"from-agent": ("agent", "claude-opus-1"), "from-window": ("person", ""),
                              "from-phone": ("person", "")})
        # each can take one off, and read
        self.assertEqual(go("POST", "/untag", "box=m1&tag=from-phone", window)[1]["removed"], True)
        self.assertEqual(go("POST", "/untag", "box=m1&tag=from-window", phone, PHONE)[1]["removed"], True)
        self.assertEqual(go("GET", "/tags", "project=facilitator", {**PAGE_READ, "cookie": f"{S.WINDOW_COOKIE}={WINDOW}"})[1]["tags"],
                         [{"tag": "from-agent", "count": 1}])
        # nobody without the key or a sign-in, and the key does nothing on the phone's door
        for method, path, query in (("POST", "/tag", "box=m1&tag=x&agent=claude"), ("POST", "/untag", "box=m1&tag=from-agent"),
                                    ("GET", "/tags", "project=facilitator"), ("GET", "/tags/cards", "project=facilitator&tag=x")):
            with self.subTest(path=path):
                self.assertEqual(go(method, path, query, CURL)[0], 401)
                self.assertEqual(go(method, path, query, {**PAGE_WRITE})[0], 401)
                self.assertEqual(go(method, path, query, keyed, PHONE)[0], 401)
        self.assertEqual(self.names("m1"), ["from-agent"])

    # -- reading
    def test_props_and_the_links_reading_carry_the_tags(self):
        self.tag("m1", "bug")
        self.agent("POST", "/link", "from=m1&to=m2&agent=claude")
        props = self.agent("GET", "/props", "box=m1")[1]
        self.assertEqual([(t["tag"], t["by"], t["agent"]) for t in props["tags"]], [("bug", "agent", "claude")])
        self.assertEqual(self.agent("GET", "/props", "box=m2")[1]["tags"], [])
        cards = {c["id"]: c for c in self.agent("GET", "/links/all")[1]["cards"]}
        self.assertEqual(cards["m1"], props)

    def test_the_tags_in_use_are_listed_with_counts_and_the_cards_carrying_one(self):
        S._state["boxes"].append({**S._box("m2"), "id": "m9", "title": "Ninth", "bucket": "meta"})
        for box, tags in (("m1", ("bug", "ui")), ("m2", ("bug",)), ("m9", ("bug", "ui", "later")), ("m3", ("demo-only", "bug"))):
            for t in tags:
                self.tag(box, t)
        status, said = self.agent("GET", "/tags", "project=facilitator")
        self.assertEqual((status, said["project"]), (200, "facilitator"))
        self.assertEqual(said["tags"], [{"tag": "bug", "count": 3}, {"tag": "ui", "count": 2}, {"tag": "later", "count": 1}])
        demo = self.agent("GET", "/tags", "project=demo")[1]["tags"]
        self.assertEqual(demo, [{"tag": "bug", "count": 1}, {"tag": "demo-only", "count": 1}])
        status, said = self.agent("GET", "/tags/cards", "project=facilitator&tag=UI")
        self.assertEqual((status, said["tag"]), (200, "UI"))
        self.assertEqual([c["id"] for c in said["cards"]], ["m1", "m9"])
        self.assertEqual(said["cards"][0]["title"], "First card")
        self.assertEqual(self.agent("GET", "/tags/cards", "project=facilitator&tag=nothing")[1]["cards"], [])
        self.assertEqual(self.agent("GET", "/tags/cards", "project=facilitator&tag=bad%20one")[0], 400)
        self.assertEqual(self.agent("GET", "/tags")[0], 400)
        self.assertEqual(self.agent("GET", "/tags", "project=nowhere")[0], 400)

    # -- keeping
    def test_tags_survive_a_restart_a_rename_and_a_move(self):
        self.tag("m1", "bug")
        self.agent("POST", "/title", "box=m1&agent=claude", b"A new title")
        self.agent("POST", "/park", "box=m1&agent=claude")
        S._load()
        self.assertEqual(self.names("m1"), ["bug"])
        self.assertEqual(self.agent("GET", "/tags", "project=facilitator")[1]["tags"], [{"tag": "bug", "count": 1}])

    def test_tags_wait_in_the_bin_with_the_card_and_go_when_it_is_deleted_for_good(self):
        self.tag("m1", "bug")
        self.assertEqual(self.agent("POST", "/bin", "box=m1")[0], 200)
        self.assertEqual(self.agent("GET", "/props", "box=m1")[0], 400)
        self.assertEqual(self.tag("m1", "other")[0], 400, "none is put on a card in the Bin")
        self.assertEqual(self.agent("GET", "/tags", "project=facilitator")[1]["tags"], [], "not counted while binned")
        waiting = json.loads(S.STATE_PATH.read_text())["bin"][0]["card"]
        self.assertEqual([t["tag"] for t in waiting["tags"]], ["bug"])
        S._load()
        self.assertEqual(self.agent("POST", "/bin/restore", "box=m1")[0], 200)
        self.assertEqual(self.names("m1"), ["bug"])
        self.agent("POST", "/bin", "box=m1")
        with S._lock:
            S._bin_expire(time.time() + S.BIN_KEEP + 10)
            S._save()
        saved = json.loads(S.STATE_PATH.read_text())
        self.assertFalse(saved["bin"])
        self.assertNotIn("bug", json.dumps(saved["boxes"]))
        self.assertEqual(self.agent("GET", "/tags", "project=facilitator")[1]["tags"], [])

    def test_a_page_never_discards_a_card_that_carries_a_tag(self):
        def discard(box):
            return self.run_(ask(self.app, "POST", "/discard", f"box={box}", b"", PAGE_WRITE))[1]["action"]
        for box in ("m1", "m2"):   # each as a page's card made by hand and left untitled
            S._box(box).update(by_hand=True, title="")
        self.tag("m1", "bug")
        self.assertEqual(discard("m1"), "kept")
        self.assertEqual(self.names("m1"), ["bug"])
        self.assertEqual(discard("m2"), "deleted")

    def test_a_board_saved_before_tags_reads_as_it_was(self):
        state = json.loads(S.STATE_PATH.read_text())
        self.assertTrue(all("tags" not in b for b in state["boxes"]))
        self.assertEqual(self.agent("GET", "/props", "box=m1")[1]["tags"], [])
        self.kept("m1")
        S._box("m1")["tags"] = "garbage"
        self.assertEqual(self.agent("GET", "/props", "box=m1")[1]["tags"], [])
        self.assertEqual(self.tag("m1", "ok")[0], 200)

    # -- operation ids
    def test_both_writes_take_an_operation_id(self):
        first = self.agent("POST", "/tag", "box=m1&tag=bug&agent=claude&op=tag-op-0001")
        retry = self.agent("POST", "/tag", "box=m1&tag=bug&agent=claude&op=tag-op-0001")
        self.assertEqual((first[0], first[1]["added"]), (200, True))
        self.assertEqual((retry[0], retry[1]["replayed"]), (200, True))
        self.assertEqual(len([r for r in self.rows() if r["kind"] == "tag"]), 1)
        self.assertEqual(self.agent("POST", "/tag", "box=m1&tag=other&agent=claude&op=tag-op-0001")[0], 409)
        gone = self.agent("POST", "/untag", "box=m1&tag=bug&agent=claude&op=untag-op-0001")
        again = self.agent("POST", "/untag", "box=m1&tag=bug&agent=claude&op=untag-op-0001")
        self.assertEqual((gone[1]["removed"], again[1]["replayed"]), (True, True))
        self.assertEqual(self.names("m1"), [])

    # -- a server's lane
    def test_a_servers_lane_reaches_only_its_own_cards_and_tags(self):
        self.assertIn(("POST", "/tag"), operator_link.AGENT_ROUTES)
        door = {"facilitator.remote": {"lane": "demo", "server": "lab", "operator": True}}

        def lane(method, path, query):
            return self.run_(ask(self.app, method, path, query, b"", CURL, extra=door))
        self.assertEqual(lane("POST", "/tag", "box=m3&tag=bug&agent=a")[0], 200)
        self.assertEqual(lane("GET", "/tags", "project=demo")[1]["tags"], [{"tag": "bug", "count": 1}])
        self.assertEqual(lane("GET", "/tags/cards", "project=demo&tag=bug")[1]["cards"][0]["id"], "m3")
        self.assertEqual(lane("GET", "/tags", "project=facilitator")[0], 403)
        self.assertEqual(lane("GET", "/tags/cards", "project=facilitator&tag=bug")[0], 403)
        self.tag("m1", "mine")
        self.assertEqual(lane("GET", "/tags", "project=demo")[1]["tags"], [{"tag": "bug", "count": 1}])

    def test_the_servers_door_lets_the_four_routes_through_on_its_own_lane_only(self):
        rules = operator_link.AGENT_ROUTES
        self.assertEqual([rules[k] for k in (("POST", "/tag"), ("POST", "/untag"), ("GET", "/tags"), ("GET", "/tags/cards"))],
                         ["box", "box", "project", "project"])
        self.assertTrue({"/tag", "/untag", "/tags", "/tags/cards"} <= set(S.LANE_ROUTES))


if __name__ == "__main__":
    unittest.main()
