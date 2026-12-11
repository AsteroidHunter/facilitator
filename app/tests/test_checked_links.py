"""Checked card links (server.py, "checked titles"): an agent's [[title]] that
names no card but is close to a card's title is refused with a 409 that names
the close titles, and nothing is kept; new:: before a title marks a card still
to be made; GET /titles finds titles by their words. Driven through the board's
own application, every file it writes moved into a temporary folder.

  typo      a slip of a letter or two is refused, naming the card's title
  marks     capitals, quote and dash styles, extra spaces and end punctuation
            are set aside
  renamed   a card's earlier title is refused, naming the title it has now,
            also after the board reads its files again
  held      a title held whole in another, two words or more, is close; one
            word is not
  far       a new idea far from every title is kept waiting, as before
  new       new:: keeps the title waiting with no check and no kind; a title
            a card has links as any other
  person    the person's own words, from the pages, and a reminder going off
            are never refused
  send      an agent's POST /send is checked as its reply is
  bin       a card in the Bin counts; its exact title waits for the restore
  text      the 409's words, for one title and for two, and none in the log
  titles    GET /titles answers the best matches, words in any order, an old
            title too; no words is a 400 and a page is refused
  lanes     through a server's door /titles answers its lane's cards alone,
            and a refusal names only its lane's titles
  machines  a title written on a card on this Mac may name a card on a
            server, as long as the Mac side chose it: the words name the one
            card on a server that has it (no card on this Mac does, none in
            the Bin, no new:: mark), or the Mac card already links to it by
            id; a server's own words, renames, new cards and restores never
            link a card on this Mac, and a title on a server's card names
            only that server's cards; a title two machines' cards share names
            the one on the writer's own machine; links within this Mac,
            within one server's project and by id from the Mac are as they
            were
  brackets  a title with square brackets in it (facilitator-build[bot]) is read
            as any title is, by the board and by the pages, when its brackets
            come in pairs; a reply kept before that was read gets its ref
            when it is read back

    python3 -m unittest tests/test_checked_links.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="checked-links-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_checked_links", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
operator_link = S.operator_link

PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
HINT = "mark a new card's title with new:: in front."


def scope_of(method, path, query="", headers=None, server=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    return {"type": "http", "method": method, "path": path, "query_string": query.encode(),
            "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
            "server": server or ("127.0.0.1", S.PORT), "root_path": "",
            "headers": [(k.encode(), v.encode()) for k, v in head.items()]}


async def ask(app, method, path, query="", body=b"", headers=None, server=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers, server), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Base(unittest.TestCase):
    CARDS = [
        {"id": "m101", "bucket": "meta", "title": "Where we write", "project": "facilitator"},
        {"id": "m102", "bucket": "meta", "title": "Mic check", "project": "facilitator"},
        {"id": "m103", "bucket": "meta", "title": "Ann's plan - draft", "project": "facilitator"},
        {"id": "m104", "bucket": "meta", "title": "Mic", "project": "facilitator"},
        {"id": "m105", "bucket": "meta", "title": "Demo work", "project": "demo"},
        {"id": "m106", "bucket": "meta", "title": "Sensor wiring", "project": "demo"},
    ]

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="checked-links-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "checked links", "items": self.CARDS}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.hold = mock.patch.object(S, "TYPING_HOLD", 0.0)
        self.hold.start()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        S._save()
        self.app = S.build_app()

    def tearDown(self):
        self.hold.stop()
        self.paths.stop()
        if S._remote is not None:
            S._remote.stop()
            S._remote = None
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- helpers
    def agent(self, method, path, query="", body=b""):
        return asyncio.run(ask(self.app, method, path, query, body.encode() if isinstance(body, str) else body, CURL))

    def page(self, method, path, query="", body=b""):
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def reply(self, text, box="m101"):
        return self.agent("POST", "/reply", f"box={box}&agent=opus", text)

    def refused(self, text, box="m101"):
        """The 409's words for a reply that must be refused, after checking
        that nothing of it was kept."""
        before = json.loads(json.dumps(S._box(box)))
        status, said = self.reply(text, box)
        self.assertEqual(status, 409, said)
        self.assertEqual(S._box(box), before, "a refused reply changed the card")
        self.assertNotIn(text, S.TRANSCRIPT_PATH.read_text() if S.TRANSCRIPT_PATH.exists() else "")
        return said["error"]

    def kept(self, text, box="m101"):
        status, said = self.reply(text, box)
        self.assertEqual(status, 200, said)
        return S._box(box).get("reply_refs", {})


class Typo(Base):
    def test_a_slip_is_refused_naming_the_cards_title(self):
        self.assertEqual(self.refused("See [[Mic chek]] for the setup."),
                         "[[Mic chek]] names no card; close: [[Mic check]]. Fix it, or " + HINT)

    def test_the_exact_title_links_as_before(self):
        self.assertEqual(self.kept("See [[Mic check]]."), {"Mic check": "m102"})


class Marks(Base):
    def test_capitals_quotes_dashes_spaces_and_end_punctuation_are_set_aside(self):
        for written, card in (("mic CHECK", "Mic check"), ("Mic   check.", "Mic check"), ("Mic check!?", "Mic check"),
                              ("Ann\u2019s plan \u2013 draft", "Ann's plan - draft"),
                              ("ANN'S PLAN \u2014 DRAFT", "Ann's plan - draft")):
            with self.subTest(written=written):
                self.assertIn(f"close: [[{card}]]", self.refused(f"[[{written}]]"))

    def test_the_norm_reads_one_quote_one_dash_and_no_end_punctuation(self):
        self.assertEqual(S._title_norm("  Ann\u2019s  \u201cPlan\u201d \u2014 Draft\u2026 "), "ann's \"plan\" - draft")


class Renamed(Base):
    def test_an_earlier_title_names_the_title_the_card_has_now(self):
        self.assertEqual(self.agent("POST", "/title", "box=m106", "Sensor cabling")[0], 200)
        self.assertEqual(self.refused("[[Sensor wiring]]"),
                         "[[Sensor wiring]] names no card; close: [[Sensor cabling]]. Fix it, or " + HINT)

    def test_an_earlier_title_is_read_back_from_the_transcript(self):
        status, made = self.agent("POST", "/create", "project=facilitator", "Garden plan")
        self.assertEqual(status, 200, made)
        self.agent("POST", "/title", f"box={made['id']}", "Yard layout")
        S._load()   # the board read again: the titles come from the transcript's rows
        self.assertIn("close: [[Yard layout]]", self.refused("[[Garden plan]]"))


class Held(Base):
    def test_a_title_of_two_words_held_whole_is_close(self):
        self.assertIn("close: [[Mic check]]", self.refused("[[Mic check for the kitchen speakers]]"))
        self.assertIn("close: [[Where we write]]", self.refused("[[we write]]"))

    def test_one_word_held_whole_is_not(self):
        self.assertEqual(self.kept("[[Mic stand order]]"), {"Mic stand order": ""})

    def test_a_word_held_inside_another_word_is_not(self):
        self.assertEqual(self.kept("[[Demo works later]]"), {"Demo works later": ""})


class Far(Base):
    def test_a_new_idea_far_from_every_title_waits_as_before(self):
        self.assertEqual(self.kept("Next: [[Quarterly budget review]]"), {"Quarterly budget review": ""})
        self.assertEqual(S._box("m101")["waiting"], {"Quarterly budget review": "opus"})


class New(Base):
    def test_new_keeps_a_close_title_waiting_with_no_kind(self):
        self.assertEqual(self.kept("Splitting this off: new:: [[Mic chek]]"), {"Mic chek": ""})
        card = S._box("m101")
        self.assertEqual(card["waiting"], {"Mic chek": "opus"})
        self.assertNotIn("waiting_kinds", card)
        self.assertEqual(self.agent("POST", "/create", "project=facilitator", "Mic chek")[0], 200)
        link = S._card_links(S._box("m101"))[0]
        self.assertNotIn("kind", link)

    def test_new_in_any_case_and_spacing(self):
        self.assertEqual(self.kept("NEW::[[Mic chek]] and New::   [[Mic checks]]"), {"Mic chek": "", "Mic checks": ""})

    def test_new_on_a_title_a_card_has_links_as_any_other(self):
        self.assertEqual(self.kept("new:: [[Mic check]]"), {"Mic check": "m102"})
        self.assertEqual([(l["to"], l.get("kind")) for l in S._card_links(S._box("m101"))], [("m102", None)])

    def test_new_marks_only_the_title_right_after_it(self):
        error = self.refused("new:: [[Brand new thing]] and [[Mic chek]]")
        self.assertTrue(error.startswith("[[Mic chek]] names no card"), error)
        self.assertNotIn("Brand new thing", error)

    def test_new_after_a_letter_is_no_mark(self):
        self.refused("renew:: [[Mic chek]]")

    def test_new_is_no_kind_for_the_trajectory_forms(self):
        self.assertEqual(S._card_ref_scan("new:: [[A b]] continues:: [[C d]]", 20),
                         (["A b", "C d"], {"C d": "continues"}, {"A b"}, set()))
        self.assertEqual(S._card_ref_kinds("new:: [[A b]]"), {})


class Asks(Base):
    """asks for:: before a title (a question card, see question cards in server.py) is read as
    the three forms are, keeps no kind and is no new:: mark."""

    def test_asks_for_names_the_title_and_marks_it_asked(self):
        self.assertEqual(S._card_ref_scan("asks for:: [[A b]]", 20), (["A b"], {}, set(), {"A b"}))
        self.assertEqual(S._card_ref_asks("asks for:: [[A b]]"), {"A b"})
        self.assertEqual(S._card_ref_kinds("asks for:: [[A b]]"), {})
        self.assertEqual(S._card_ref_new("asks for:: [[A b]]"), set())

    def test_in_any_case_and_spacing_and_inside_other_words(self):
        for words in ("ASKS FOR::[[A b]]", "Asks   for::   [[A b]]", "asks\tfor:: [[A b]]",
                      "- **asks for:: [[A b]]**", "> asks for:: [[A b]]", "This asks for:: [[A b]] today"):
            self.assertEqual(S._card_ref_asks(words), {"A b"}, words)

    def test_only_the_title_right_after_it_is_marked(self):
        self.assertEqual(S._card_ref_scan("[[C d]] then asks for:: [[A b]] and [[E f]]", 20),
                         (["C d", "A b", "E f"], {}, set(), {"A b"}))

    def test_not_after_a_letter_not_split_from_its_title_and_not_the_other_forms_words(self):
        for words in ("masks for:: [[A b]]", "asks for: [[A b]]", "asks for [[A b]]", "asks:: [[A b]]",
                      "asks for:: and [[A b]]", "asks for:: *[[A b]]*", "asks for::\n[[A b]]"):
            self.assertEqual(S._card_ref_asks(words), set(), words)
        self.assertEqual(S._card_ref_scan("masks for:: [[A b]]", 20), (["A b"], {}, set(), set()))

    def test_inside_code_or_behind_a_backslash_it_names_nothing(self):
        for words in ("`asks for:: [[A b]]`", "asks for:: \\[[A b]]", "```\nasks for:: [[A b]]\n```",
                      "    asks for:: [[A b]]"):
            self.assertEqual(S._card_ref_scan(words, 20), ([], {}, set(), set()), words)

    def test_next_to_split_from_each_keeps_its_own(self):
        self.assertEqual(S._card_ref_scan("split from:: [[A b]] asks for:: [[C d]]", 20),
                         (["A b", "C d"], {"A b": "split"}, set(), {"C d"}))
        self.assertEqual(S._card_ref_scan("split from:: [[A b]]\nasks for:: [[A b]]", 20),
                         (["A b"], {"A b": "split"}, set(), {"A b"}))

    def test_a_title_no_other_card_has_is_refused_for_an_agent_even_when_far_from_every_title(self):
        error = self.refused("asks for:: [[Quarterly budget review]]")
        self.assertIn("[[Quarterly budget review]]", error)
        self.assertIn("names no other card of this project on the board", error)

    def test_a_title_from_another_project_is_refused_and_one_of_this_project_is_kept(self):
        self.assertIn("names no other card of this project", self.refused("asks for:: [[Demo work]]"))
        self.assertEqual(self.kept("asks for:: [[Mic check]]"), {"Mic check": "m102"})
        self.assertEqual(S._asks_reading(S._box("m101")), {"asks": {"to": "m102", "ts": S._box("m101")["links"][0]["asked"]}})


class Person(Base):
    def test_the_persons_own_message_is_never_refused(self):
        status, said = self.page("POST", "/send", "box=m101", "Look at [[Mic chek]]")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m101")["pending"][-1]["refs"], {"Mic chek": ""})

    def test_a_reminder_going_off_is_never_refused_and_puts_nothing_on_the_card(self):
        now = [time.time()]
        with mock.patch.object(S, "_sched_now", lambda: now[0]):
            when = time.strftime("%Y-%m-%dT%H:%M", time.localtime(now[0] + 120))
            status, said = self.agent("POST", "/schedule", "box=m101&agent=opus",
                                      json.dumps({"text": "Back to [[Mic chek]]", "at": when}))
            self.assertEqual(status, 200, said)
            now[0] += 300
            self.assertEqual(S._schedule_tick(), 1)
        # its words reach the card's agent as they were set, and none lands on the card
        self.assertEqual([m["text"] for m in S._box("m101")["reminder_pending"]], ["Back to [[Mic chek]]"])
        self.assertEqual(S._box("m101")["pending"], [])

    def test_an_agents_send_naming_itself_reminder_is_checked_like_any_other(self):
        status, said = self.agent("POST", "/send", "box=m101&by=agent&agent=reminder", "Back to [[Mic chek]]")
        self.assertEqual(status, 409, "an outside call naming itself reminder is checked like any other")
        self.assertEqual(S._box("m101")["pending"], [])


class Send(Base):
    def test_an_agents_send_is_checked_as_its_reply_is(self):
        status, said = self.agent("POST", "/send", "box=m101&agent=voice", "Look at [[Mic chek]]")
        self.assertEqual((status, said["error"]), (409, "[[Mic chek]] names no card; close: [[Mic check]]. Fix it, or " + HINT))
        self.assertEqual(S._box("m101")["pending"], [])
        self.assertEqual(self.agent("POST", "/send", "box=m101&agent=voice", "Look at new:: [[Mic chek]]")[0], 200)


class Bin(Base):
    def test_a_card_in_the_bin_counts_and_its_exact_title_waits(self):
        status, said = self.page("POST", "/bin", "box=m106")
        self.assertEqual(status, 200, said)
        self.assertIsNotNone(S._binned("m106"))
        self.assertIn("close: [[Sensor wiring]]", self.refused("[[Sensor wirin]]"))
        self.assertEqual(self.kept("[[Sensor wiring]]"), {"Sensor wiring": ""})


class Text(Base):
    def test_two_titles_are_named_in_one_refusal(self):
        self.assertEqual(self.refused("[[Mic chek]] then [[Anns plan draft]] then [[Quarterly budget review]]"),
                         "[[Mic chek]] names no card; close: [[Mic check]]. "
                         "[[Anns plan draft]] names no card; close: [[Ann's plan - draft]]. Fix them, or " + HINT)

    def test_the_close_titles_go_closest_first(self):
        self.agent("POST", "/create", "project=facilitator", "Mic checks")
        self.assertIn("close: [[Mic check]], [[Mic checks]].", self.refused("[[Mic check.]]"))

    def test_the_log_keeps_no_title(self):
        self.refused("[[Mic chek]]")
        logged = "".join(f.read_text() for f in LOGS.glob("server-*.log"))
        self.assertIn('"code": 409', logged)
        self.assertNotIn("Mic chek", logged)


class Titles(Base):
    def titles(self, q, call=None):
        status, said = (call or self.agent)("GET", "/titles", q)
        self.assertEqual(status, 200, said)
        return [c["title"] for c in said["cards"]]

    def test_the_best_matches_first_with_their_fields(self):
        status, said = self.agent("GET", "/titles", "q=mic+chek")
        self.assertEqual(status, 200, said)
        self.assertEqual(said["cards"][0], {"id": "m102", "title": "Mic check", "project": "facilitator", "section": "doing"})
        self.assertEqual(self.titles("q=check+mic")[0], "Mic check", "words in any order")
        self.assertEqual(self.titles("q=wiring")[0], "Sensor wiring", "one word of the title")
        self.assertEqual(self.titles("q=zzzz+qqqq"), [])

    def test_at_most_ten(self):
        for n in range(12):
            self.agent("POST", "/create", "project=facilitator", f"Release note {n}")
        self.assertEqual(len(self.titles("q=release+note")), 10)

    def test_an_earlier_title_finds_the_card(self):
        self.agent("POST", "/title", "box=m106", "Sensor cabling")
        self.assertEqual(self.titles("q=sensor+wiring")[0], "Sensor cabling")

    def test_too_many_words_or_characters_is_a_400(self):
        twelve = "+".join(f"word{n}" for n in range(12))
        self.assertEqual(self.agent("GET", "/titles", "q=" + twelve)[0], 200)
        status, said = self.agent("GET", "/titles", "q=" + twelve + "+more")
        self.assertEqual((status, said["error"]), (400, "look for 12 words and 200 characters at most"))
        self.assertEqual(self.agent("GET", "/titles", "q=" + "a" * 200)[0], 200)
        self.assertEqual(self.agent("GET", "/titles", "q=" + "a" * 201)[0], 400)
        self.assertEqual(self.agent("GET", "/titles", "q=" + "-".join("ab" * 13))[0], 400, "words by the letters, not the spaces")

    def test_the_lock_is_free_while_the_titles_are_weighed(self):
        held = []
        real = S._title_likeness

        def watch(*args, **kw):
            held.append(S._lock._is_owned())
            return real(*args, **kw)
        with mock.patch.object(S, "_title_likeness", watch):
            self.assertEqual(self.agent("GET", "/titles", "q=mic+check")[0], 200)
        self.assertTrue(held)
        self.assertFalse(any(held), "a title was weighed under the board's lock")

    def test_no_words_is_a_400_and_a_page_is_refused(self):
        for q in ("", "q=", "q=+++"):
            self.assertEqual(self.agent("GET", "/titles", q)[0], 400, q)
        self.assertEqual(self.page("GET", "/titles", "q=mic")[0], 403)

    def test_the_mac_searches_every_lane(self):
        self.assertIn("Demo work", self.titles("q=demo+work"))


class Door(Base):
    """The board with demo on the server "lab", and the agent door in front of
    it for that server's agent."""

    def setUp(self):
        super().setUp()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        server_key = operator_link.new_key()
        operator_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(server_key)}])
        S._remote = operator_link.Remote(remote_dir, ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def door(self, method, path, query="", body=b""):
        headers = {"host": "board", "authorization": "Bearer " + self.key, **CURL}
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.gate, method, path, query, body, headers, server=operator_link.SERVER_MARK))


class Lanes(Door):
    def test_titles_through_the_door_answer_the_lanes_cards_alone(self):
        self.assertIn(("GET", "/titles"), operator_link.AGENT_ROUTES)
        for q in ("q=mic+check", "q=mic+check&project=facilitator", "q=demo+work"):
            status, said = self.door("GET", "/titles", q)
            self.assertEqual(status, 200, said)
            self.assertEqual({c["project"] for c in said["cards"]} - {"demo"}, set(), q)
        self.assertEqual([c["title"] for c in self.door("GET", "/titles", "q=demo+work")[1]["cards"]][:1], ["Demo work"])
        self.assertEqual(self.door("GET", "/titles", "")[0], 400)

    def test_a_refusal_through_the_door_names_only_the_lanes_titles(self):
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "[[Sensor wirng]] and [[Mic chek]]")
        self.assertEqual((status, said["error"]),
                         (409, "[[Sensor wirng]] names no card; close: [[Sensor wiring]]. Fix it, or " + HINT))
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "[[Mic chek]]")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m105")["reply_refs"], {"Mic chek": ""})

    def test_a_create_with_content_through_the_door_lands_its_reply_and_counts_only_the_lanes_titles(self):
        status, said = self.door("POST", "/create", "project=demo&agent=claude", "Fresh plan\n[[Sensor wirng]] and [[Mic chek]]")
        self.assertEqual((status, said["error"], said["made"]),
                         (409, "[[Sensor wirng]] names no card; close: [[Sensor wiring]]. Fix it, or " + HINT, False))
        status, said = self.door("POST", "/create", "project=demo&agent=claude", "Fresh plan\n[[Mic chek]]")
        self.assertEqual(status, 200, said)
        self.assertTrue(said["replied"])
        self.assertEqual(S._box(said["id"])["reply_refs"], {"Mic chek": ""})


class PressedFrom(Door):
    """A page's press (POST /create once=1 from=ID) through the agent door: from= must be a card of the
    key's own project, as POST /link asks."""

    def links(self, bid):
        return [l["to"] for l in S._card_links(S._box(bid))]

    def test_a_server_key_cannot_link_a_mac_card_through_a_pressed_create(self):
        self.assertEqual(self.door("POST", "/link", "from=m101&to=m105", "")[0], 403)
        for title in ("Probe from server", "Sensor wiring"):
            before = self.links("m101")
            status, said = self.door("POST", "/create", "project=demo&once=1&from=m101", title)
            self.assertEqual((status, said), (403, {"error": "this key is for another project"}), title)
            self.assertEqual(self.links("m101"), before, title)
        self.assertEqual([b["id"] for b in S._state["boxes"] if b.get("title") == "Probe from server"], [])

    def test_a_server_key_still_presses_from_its_own_card(self):
        status, said = self.door("POST", "/create", "project=demo&once=1&from=m105", "Probe from server")
        self.assertEqual(status, 200, said)
        self.assertIn(said["id"], self.links("m105"))


class Machines(Door):
    NEW = "Probe plan"

    def links(self, bid):
        return [l["to"] for l in S._card_links(S._box(bid))]

    def read(self, bid, field="replyRefs"):
        """What the page's reading of /state says of a card's refs."""
        status, said = self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in said["boxes"] if b["id"] == bid).get(field)

    def rename(self, bid, title, door=False):
        status, said = (self.door if door else self.agent)("POST", "/title", f"box={bid}&agent=claude", title)
        self.assertEqual((status, said["title"]), (200, title))

    def add_card(self, bid, title, project):
        with S._lock:
            S._state["boxes"].append({**json.loads(json.dumps(S._box("m101"))), "id": bid, "title": title,
                                      "project": project})
            S._save()

    def add_project(self, pid, server=None):
        S._state["projects"].append({"id": pid, "name": pid, "dir": "/x/" + pid, **({"server": server} if server else {})})
        S._register_lane(pid)
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault(pid, empty)

    def bin_it(self, bid):
        status, said = self.page("POST", "/bin", f"box={bid}")
        self.assertEqual(status, 200, said)

    # a server's words
    def test_a_server_cards_reply_naming_a_mac_card_stays_waiting(self):
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "See [[Mic check]] for the setup.")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m105")["reply_refs"], {"Mic check": ""})
        self.assertEqual(S._box("m105")["waiting"], {"Mic check": "claude"})
        self.assertEqual((self.links("m105"), self.links("m102")), ([], []))

    def test_a_card_on_the_server_renamed_to_a_title_a_mac_card_waits_on_links_nothing(self):
        self.assertEqual(self.reply("Needs [[%s]] first." % self.NEW)[0], 200)
        self.assertEqual(S._box("m101")["reply_refs"], {self.NEW: ""})
        self.rename("m106", self.NEW, door=True)
        self.assertEqual((self.links("m101"), self.links("m106")), ([], []))
        self.assertEqual(self.read("m101"), {self.NEW: ""}, "the waiting title read as a card on the server")

    def test_a_mac_card_made_with_a_title_a_server_card_waits_on_links_nothing(self):
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "Needs [[%s]] first." % self.NEW)
        self.assertEqual(status, 200, said)
        self.rename("m104", self.NEW)
        self.assertEqual((self.links("m105"), self.links("m104")), ([], []))
        self.assertEqual(self.read("m105"), {self.NEW: ""}, "the waiting title read as a card on this Mac")

    # this Mac's words
    def test_a_mac_cards_reply_naming_a_server_card_links_it(self):
        status, said = self.reply("Blocked on [[Demo work]].")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m101")["reply_refs"], {"Demo work": "m105"})
        self.assertEqual((self.links("m101"), self.links("m105")), (["m105"], []))
        self.assertEqual(self.read("m101"), {"Demo work": "m105"})

    def test_a_message_the_mac_agent_sends_naming_a_server_card_links_it(self):
        self.assertEqual(self.agent("POST", "/send", "box=m101&agent=opus", "Wait for [[Demo work]].")[0], 200)
        self.assertEqual((self.links("m101"), self.links("m105")), (["m105"], []))
        self.assertEqual(self.read("m101", "pendingRefs"), [{"Demo work": "m105"}])

    def test_the_persons_message_from_the_page_naming_a_server_card_links_it(self):
        status, said = self.page("POST", "/send", "box=m101", "Wait for [[Demo work]].")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m101")["pending"][-1]["refs"], {"Demo work": "m105"})
        self.assertEqual(self.links("m101"), ["m105"])

    def test_lines_under_a_create_naming_a_server_card_link_it(self):
        status, said = self.agent("POST", "/create", "project=facilitator&agent=opus", "Fresh plan\nBlocked on [[Demo work]].")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box(said["id"])["reply_refs"], {"Demo work": "m105"})
        self.assertEqual(self.links(said["id"]), ["m105"])

    def test_a_server_card_waiting_on_a_title_a_mac_card_has_links_only_to_a_card_on_its_server(self):
        self.door("POST", "/reply", "box=m105&agent=claude", "Needs [[Mic check]].")
        self.assertEqual(self.links("m105"), [])
        self.rename("m106", "Mic check", door=True)
        self.assertEqual(self.links("m105"), ["m106"])
        self.assertEqual(self.links("m102"), [])

    # a title two machines' cards share
    def test_a_shared_title_names_the_card_on_the_writers_own_machine(self):
        self.add_card("m107", "Notes card", "notes")
        S._state["projects"].append({"id": "notes", "name": "notes", "dir": "/Users/you/notes"})
        S._register_lane("notes")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("notes", empty)
        with S._lock:
            first = S._box("m105")
            S._state["boxes"].remove(first)
            S._state["boxes"].insert(0, first)    # the server's card is first on the board
            S._save()
        self.rename("m105", "Shared title", door=True)
        self.rename("m104", "Shared title")
        self.assertEqual(S._state["boxes"][0]["id"], "m105")
        status, said = self.reply("Both want [[Shared title]].", box="m107")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m107")["reply_refs"], {"Shared title": "m104"})
        self.assertEqual(self.links("m107"), ["m104"])
        self.assertEqual(self.read("m107"), {"Shared title": "m104"})
        # and the server's own words name its own
        self.add_card("m108", "Second server card", "demo")
        status, said = self.door("POST", "/reply", "box=m108&agent=claude", "See [[Shared title]].")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m108")["reply_refs"], {"Shared title": "m105"})

    # the Mac side's choice
    def test_new_on_a_mac_card_keeps_a_server_cards_title_waiting(self):
        self.assertEqual(self.reply("Later: new:: [[Demo work]].")[0], 200)
        self.assertEqual(S._box("m101")["reply_refs"], {"Demo work": ""})
        self.assertEqual((self.links("m101"), self.links("m105")), ([], []))
        self.assertEqual(self.read("m101"), {"Demo work": ""})

    def test_a_title_a_mac_card_in_the_bin_has_stays_waiting_and_the_restore_connects_it(self):
        self.rename("m104", self.NEW)
        self.rename("m106", self.NEW, door=True)
        self.bin_it("m104")
        self.assertEqual(self.kept("Needs [[%s]]." % self.NEW), {self.NEW: ""})
        self.assertEqual(self.links("m101"), [])
        status, said = self.page("POST", "/bin/restore", "box=m104")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links("m101"), ["m104"])
        self.assertEqual(self.read("m101"), {self.NEW: "m104"})

    def test_a_title_two_servers_cards_share_is_refused_for_an_agent_and_kept_waiting_for_the_person(self):
        self.add_project("farm", "lab2")
        self.add_card("m107", self.NEW, "demo")
        self.add_card("m108", self.NEW, "farm")
        said = self.refused("Needs [[%s]] first." % self.NEW)
        self.assertEqual(said, "[[%s]] is the title of more than one card on your servers (in demo, farm): "
                               "link the one you mean with POST /link and write its title without the brackets." % self.NEW)
        self.assertNotIn("m10", said)
        status, said = self.agent("POST", "/send", "box=m101&agent=opus", "Needs [[%s]]." % self.NEW)
        self.assertEqual(status, 409, said)
        self.assertEqual(S._box("m101")["pending"], [])
        status, said = self.page("POST", "/send", "box=m101", "Needs [[%s]]." % self.NEW)
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m101")["pending"][-1]["refs"], {self.NEW: ""})
        self.assertEqual(S._box("m101")["waiting"], {self.NEW: ""})
        self.assertEqual(self.links("m101"), [])
        # a card made under it by link, and the reading follows the link alone
        self.assertEqual(self.agent("POST", "/link", "from=m101&to=m107&agent=opus")[0], 200)
        self.assertEqual(S._refs_out(S._box("m101")["pending"][-1], project="facilitator", linked={"m107"}),
                         {self.NEW: "m107"})
        self.assertEqual(S._refs_out(S._box("m101")["pending"][-1], project="facilitator", linked={"m107", "m108"}),
                         {self.NEW: ""}, "two linked cards with the title are no choice either")

    def test_a_server_making_or_restoring_a_card_with_a_title_a_mac_card_waits_on_links_nothing(self):
        self.assertEqual(self.reply("Needs [[%s]] first." % self.NEW)[0], 200)
        status, said = self.door("POST", "/create", "project=demo&agent=claude", self.NEW)
        self.assertEqual(status, 200, said)
        made = said["id"]
        self.assertEqual(self.links("m101"), [])
        self.assertEqual(self.read("m101"), {self.NEW: ""})
        self.bin_it(made)
        status, said = self.door("POST", "/bin/restore", f"box={made}&agent=claude")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box(made)["title"], self.NEW)
        self.assertEqual(self.links("m101"), [])
        self.assertEqual(self.read("m101"), {self.NEW: ""})
        # the Mac side restoring the same card is a choice of its own
        self.bin_it(made)
        status, said = self.page("POST", "/bin/restore", f"box={made}")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links("m101"), [made])
        self.assertEqual(self.read("m101"), {self.NEW: made})

    def test_a_mac_agent_titling_or_making_a_server_card_connects_the_mac_cards_waiting_on_it(self):
        self.assertEqual(self.reply("Needs [[%s]] first." % self.NEW)[0], 200)
        self.assertEqual(self.reply("Then [[Second probe]].", box="m102")[0], 200)
        self.rename("m106", self.NEW)
        self.assertEqual(self.links("m101"), ["m106"])
        self.assertEqual(self.read("m101"), {self.NEW: "m106"})
        status, said = self.agent("POST", "/create", "project=demo&agent=claude", "Second probe")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links("m102"), [said["id"]])
        self.assertEqual(self.read("m102"), {"Second probe": said["id"]})
        # another card on a server with the same title leaves no choice: nothing connects
        self.assertEqual(self.reply("And [[Third probe]].", box="m104")[0], 200)
        self.add_card("m109", "Third probe", "demo")
        self.add_project("farm", "lab2")
        self.add_card("m110", "Third probe", "farm")
        self.rename("m109", "Third probe")
        self.assertEqual(self.links("m104"), [])

    def test_a_mac_card_that_waits_reads_in_thread_and_history_the_server_card_it_links_to(self):
        self.assertEqual(self.reply("Later: new:: [[Demo work]].")[0], 200)
        self.assertEqual(self.agent("POST", "/link", "from=m101&to=m105&agent=opus")[0], 200)
        self.assertEqual(S._box("m101")["reply_refs"], {"Demo work": ""})
        self.assertEqual(self.read("m101"), {"Demo work": "m105"})
        self.assertEqual(self.reply("Done.")[0], 200)
        status, said = self.agent("GET", "/history", "box=m101")
        self.assertEqual(status, 200, said)
        self.assertEqual(said["replyMeta"][0]["refs"], {"Demo work": "m105"})
        status, said = self.agent("GET", "/thread", "box=m101&n=10")
        self.assertEqual(status, 200, said)
        self.assertEqual([m.get("refs") for m in said["messages"] if "Later" in m["text"]], [{"Demo work": "m105"}])

    def test_a_server_card_renamed_after_a_mac_card_named_it_keeps_its_id_and_shows_nothing_back(self):
        self.assertEqual(self.kept("Blocked on [[Demo work]]."), {"Demo work": "m105"})
        self.rename("m105", "Demo work two", door=True)
        self.assertEqual(S._box("m101")["reply_refs"], {"Demo work": "m105"})
        self.assertEqual(self.read("m101"), {"Demo work": "m105"})
        status, said = self.agent("GET", "/links", "box=m101")
        self.assertEqual(status, 200, said)
        self.assertEqual([l["title"] for l in said["links"]], ["Demo work two"])
        status, said = self.door("GET", "/links", "box=m105")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["links"], said["backlinks"]), ([], []))

    def test_a_server_renaming_a_card_to_a_title_a_mac_card_waits_on_catches_it_for_no_mac_card(self):
        self.assertEqual(self.reply("Needs [[%s]] first." % self.NEW)[0], 200)
        self.rename("m105", self.NEW, door=True)
        self.assertEqual((self.links("m101"), self.read("m101")), ([], {self.NEW: ""}))

    def test_a_record_at_the_old_limit_reads_a_server_card_the_mac_card_links_to(self):
        with S._lock:
            for i in range(S.CARD_REFS_OLD_MAX):
                S._state["boxes"].append({**json.loads(json.dumps(S._box("m101"))), "id": "m4%02d" % i,
                                          "title": "Limit title %d" % i})
            names = ["Limit title %d" % i for i in range(S.CARD_REFS_OLD_MAX)]
            record = {"reply_full": " ".join("[[%s]]" % n for n in names) + " [[Demo work]]",
                      "reply_refs": {n: "m4%02d" % i for i, n in enumerate(names)}}
            plain = S._refs_out(record, "reply_refs", "facilitator")
            linked = S._refs_out(record, "reply_refs", "facilitator", {"m105"})
        self.assertEqual(plain["Demo work"], "")
        self.assertEqual(linked["Demo work"], "m105")
        self.assertEqual({k: v for k, v in linked.items() if k != "Demo work"}, {k: v for k, v in plain.items() if k != "Demo work"})

    # a title on a server's card
    def test_a_mac_agents_words_on_a_server_card_naming_a_title_only_a_mac_card_has_are_refused(self):
        words = ("[[Mic check]] names a card on this Mac, and a title on a server's card names only that "
                 "server's cards: write it without the brackets.")
        status, said = self.agent("POST", "/send", "box=m105&agent=opus", "See [[Mic check]].")
        self.assertEqual((status, said["error"]), (409, words))
        self.assertEqual(S._box("m105")["pending"], [])
        status, said = self.agent("POST", "/reply", "box=m105&agent=opus", "See [[Mic check]].")
        self.assertEqual((status, said["error"]), (409, words))
        status, said = self.agent("POST", "/create", "project=demo&agent=opus", "Fresh plan\nSee [[Mic check]].")
        self.assertEqual((status, said["error"], said["made"]), (409, words, False))
        status, said = self.page("POST", "/send", "box=m105", "See [[Mic check]].")
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m105")["pending"][-1]["refs"], {"Mic check": ""})
        status, said = self.agent("POST", "/send", "box=m105&agent=opus", "See new:: [[Mic check]].")
        self.assertEqual(status, 200, said)
        # and a server's own agent is told what it always was
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "See [[Mic check]].")
        self.assertEqual(status, 200, said)

    # what did not change
    def test_this_mac_links_and_connects_waiting_titles_as_before(self):
        self.assertEqual(self.kept("See [[Mic check]].", "m101"), {"Mic check": "m102"})
        self.assertEqual(self.links("m101"), ["m102"])
        self.assertEqual(self.reply("Needs [[%s]] first." % self.NEW)[0], 200)
        self.rename("m104", self.NEW)
        self.assertEqual(self.links("m101"), ["m102", "m104"])
        self.assertEqual(self.read("m101"), {self.NEW: "m104"})

    def test_one_servers_project_links_and_connects_waiting_titles_as_before(self):
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "After [[Sensor wiring]]. Then [[%s]]." % self.NEW)
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m105")["reply_refs"], {"Sensor wiring": "m106", self.NEW: ""})
        self.assertEqual(self.links("m105"), ["m106"])
        self.add_card("m108", "Another", "demo")
        self.rename("m108", self.NEW, door=True)
        self.assertEqual(self.links("m105"), ["m106", "m108"])

    def test_the_mac_can_still_link_a_server_card_and_a_mac_card_by_id(self):
        status, said = self.agent("POST", "/link", "from=m101&to=m105&agent=opus")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links("m101"), ["m105"])
        status, said = self.agent("POST", "/link", "from=m105&to=m101&agent=opus")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links("m105"), ["m101"])
        self.assertEqual(self.agent("POST", "/unlink", "from=m101&to=m105&agent=opus")[0], 200)


class ManyTitles(Base):
    """A reply that names more than twenty cards links every one, and a reply
    stored when twenty was the most refs kept reads with the rest."""

    def test_a_reply_naming_thirty_cards_keeps_a_ref_for_every_title(self):
        names = ["Many title %d" % i for i in range(30)]
        with S._lock:
            for i, name in enumerate(names):
                S._state["boxes"].append({**json.loads(json.dumps(S._box("m101"))), "id": "m2%02d" % i,
                                          "title": name})
            S._save()
        status, said = self.reply(" ".join("[[%s]]" % n for n in names))
        self.assertEqual(status, 200, said)
        self.assertEqual(S._box("m101")["reply_refs"], {n: "m2%02d" % i for i, n in enumerate(names)})
        self.assertEqual(len(S._card_refs_reading(S._box("m101"))["replyRefs"]), 30)

    def test_titles_past_the_far_bound_are_left_as_typed(self):
        names = ["Wall %d" % i for i in range(S.CARD_REFS_MAX + 5)]
        titles = S._card_ref_titles(" ".join("[[%s]]" % n for n in names))
        self.assertEqual(titles, names[:S.CARD_REFS_MAX])

    def test_a_reply_stored_with_twenty_refs_reads_with_the_titles_past_them(self):
        with S._lock:
            for i in range(25):
                S._state["boxes"].append({**json.loads(json.dumps(S._box("m101"))), "id": "m3%02d" % i,
                                          "title": "Old title %d" % i})
            names = ["Old title %d" % i for i in range(25)]
            stored = {n: "m3%02d" % i for i, n in enumerate(names[:20])}
            record = {"reply_full": " ".join("[[%s]]" % n for n in names), "reply_refs": stored}
            read = S._refs_out(record, "reply_refs", "facilitator")
            self.assertEqual(read, {n: "m3%02d" % i for i, n in enumerate(names)})
            few = {"text": "[[Old title 0]] [[Old title 24]]", "refs": {"Old title 0": "m300"}}
            self.assertEqual(S._refs_out(few, "refs", "facilitator"), {"Old title 0": "m300"})


class Labels(Base):
    """[[Title|short words]]: the board reads the part before the first bar as
    the card's title everywhere it reads a title, and keeps the words as typed."""

    def test_the_title_before_the_bar_is_the_title_the_scan_reads(self):
        for inner, title in (("A b", "A b"), ("A b|words", "A b"), ("A b | words", "A b"), ("A b\\|words", "A b"),
                             ("A b \\| words", "A b"), ("A b|c|d", "A b"), ("A b|", "A b"), ("|words", ""),
                             (" |words", ""), ("\\|words", ""), (" A b ", " A b ")):
            self.assertEqual(S._card_ref_title(inner), title, inner)
        self.assertEqual(S._card_ref_titles("See [[A b|words]], [[A b | more]] and [[C d\\|e]] and [[|f]]."), ["A b", "C d"])

    def test_the_forms_read_the_title_before_the_bar(self):
        self.assertEqual(S._card_ref_scan("continues:: [[A b|first]] split from:: [[C d | second]]", 20),
                         (["A b", "C d"], {"A b": "continues", "C d": "split"}, set(), set()))
        self.assertEqual(S._card_ref_scan("merged into:: [[A b|x]] new:: [[E f|y]] asks for:: [[G h|z]]", 20),
                         (["A b", "E f", "G h"], {"A b": "merge"}, {"E f"}, {"G h"}))
        self.assertEqual(S._card_ref_scan("continues:: [[|x]] new:: [[ |y]]", 20), ([], {}, set(), set()))

    def test_code_a_backslash_and_a_fence_still_hide_a_labelled_link(self):
        for words in ("`[[A b|words]]`", "\\[[A b|words]]", "```\n[[A b|words]]\n```", "    [[A b|words]]"):
            self.assertEqual(S._card_ref_scan(words, 20), ([], {}, set(), set()), words)

    def test_a_labelled_link_to_a_card_links_it_and_keeps_the_ref_by_title(self):
        self.assertEqual(self.kept("See [[Mic check|the mic]]."), {"Mic check": "m102"})
        self.assertEqual([l["to"] for l in S._card_links(S._box("m101"))], ["m102"])
        self.assertEqual(S._box("m101")["reply_full"], "See [[Mic check|the mic]].", "the words are kept as typed")

    def test_a_labelled_link_in_a_table_row_links_the_same(self):
        self.assertEqual(self.kept("| a | b |\n| - | - |\n| [[Mic check|mic]] | [[Mic\\|x]] |"), {"Mic check": "m102", "Mic": "m104"})

    def test_a_near_miss_title_in_a_labelled_agent_reply_is_refused_by_its_title(self):
        self.assertEqual(self.refused("See [[Mic chek|the mic]] for the setup."),
                         "[[Mic chek]] names no card; close: [[Mic check]]. Fix it, or " + HINT)

    def test_a_labelled_title_no_card_has_waits_by_its_title_and_connects(self):
        status, said = self.page("POST", "/send", "box=m101", "Later [[Quarterly review|the review]]")
        self.assertEqual(status, 200, said)
        card = S._box("m101")
        self.assertEqual(list(card["waiting"]), ["Quarterly review"])
        self.assertEqual(self.agent("POST", "/create", "project=facilitator", "Quarterly review")[0], 200)
        made = next(b for b in S._state["boxes"] if b["title"] == "Quarterly review")
        self.assertEqual([l["to"] for l in S._card_links(S._box("m101"))], [made["id"]])

    def test_a_waiting_title_kept_with_its_words_connects_by_its_title(self):
        with S._lock:
            S._box("m101")["waiting"] = {"Quarterly review|the review": "opus"}
            S._box("m101")["waiting_kinds"] = {"Quarterly review|the review": "continues"}
            S._save()
        self.assertEqual(self.agent("POST", "/create", "project=facilitator", "Quarterly review")[0], 200)
        made = next(b for b in S._state["boxes"] if b["title"] == "Quarterly review")
        link = S._card_links(S._box("m101"))[0]
        self.assertEqual((link["to"], link.get("kind")), (made["id"], "continues"))

    def test_a_stored_ref_key_with_its_words_reads_by_its_title(self):
        record = {"text": "See [[Mic check|the mic]] and [[Nothing yet|soon]]",
                  "refs": {"Mic check|the mic": "", "Nothing yet|soon": ""}}
        read = S._refs_out(record, "refs", "facilitator")
        self.assertEqual(read["Mic check"], "m102")
        self.assertEqual(read["Nothing yet"], "")
        self.assertEqual(read["Mic check|the mic"], "", "the key as stored is left as it was")
        self.assertEqual(S._refs_out({"refs": {"Mic check": "m102"}}, "refs", "facilitator"), {"Mic check": "m102"},
                         "a record with no bar in a key reads as before")

    def test_a_title_with_no_bar_reads_exactly_as_it_did(self):
        self.assertEqual(S._card_ref_scan("[[A b]] [[ C d ]] continues:: [[E f]]", 20),
                         (["A b", " C d ", "E f"], {"E f": "continues"}, set(), set()))


class Brackets(Base):
    """A title with square brackets in it, as the card facilitator-build[bot] has: its brackets come
    in pairs (a [ and the ] after it, none inside another, none followed by "("), and then it is
    read between [[ and ]] as any title is. The pages read it by the same rule (card-markdown.ts)."""

    def add(self, title):
        """A card with this title, made as an agent makes one; its id."""
        status, made = self.agent("POST", "/create", "project=facilitator", title)
        self.assertEqual(status, 200, made)
        return made["id"]

    def test_a_title_with_pairs_of_brackets_is_read_where_the_board_read_nothing(self):
        for words, title in (("2. Builds, [[facilitator-build[bot]]]: the account isn't set up yet.", "facilitator-build[bot]"),
                             ("[[[WIP] draft]]", "[WIP] draft"), ("[[A [b] c [d]]]", "A [b] c [d]"),
                             ("[[facilitator-build[bot]|the bot]]", "facilitator-build[bot]"),
                             ("[[Plan|the [x] plan]]", "Plan"), ("[[A b|words [x]]]", "A b"), ("**[[a[b]]]**", "a[b]"),
                             ("| x |\n| - |\n| [[a[b]]] |", "a[b]"), ("> [[a[b]]]", "a[b]"), ("- [[a[b]]]", "a[b]")):
            self.assertEqual(S._card_ref_titles(words), [title], words)

    def test_the_forms_and_new_read_such_a_title(self):
        self.assertEqual(S._card_ref_scan("continues:: [[a[b]]] split from:: [[c [d]]] new:: [[e[f]]] asks for:: [[g[h]|x]]", 20),
                         (["a[b]", "c [d]", "e[f]", "g[h]"], {"a[b]": "continues", "c [d]": "split"}, {"e[f]"}, {"g[h]"}))
        self.assertEqual(S._card_ref_new("Later: new:: [[Fix [bot] sign-in]]"), {"Fix [bot] sign-in"})

    def test_brackets_that_do_not_pair_up_or_are_a_links_own_are_no_title(self):
        for words in ("[[Garden [plan]]", "[[a ]b]]", "[[a [b [c] d]]]", "[[a [b](http://e.com)]]", "[[a [b]]", "[[a\n[b]]]"):
            self.assertEqual(S._card_ref_titles(words), [], words)

    def test_code_a_backslash_and_a_fence_still_hide_it(self):
        for words in ("`[[a[b]]]`", "\\[[a[b]]]", "```\n[[a[b]]]\n```", "    [[a[b]]]"):
            self.assertEqual(S._card_ref_scan(words, 20), ([], {}, set(), set()), words)

    def test_every_title_with_no_bracket_reads_as_it_did(self):
        self.assertEqual(S._card_ref_titles("[see [[A b]]] [[A b]]] [[C d]] and [[a [[E f]] c]]"), ["A b", "C d", "E f"])
        self.assertEqual(S._card_ref_titles("[[A b|words]] and [[C d|more]] and [[A b | x]]"), ["A b", "C d"])

    def test_triple_brackets_stay_the_link_with_a_bracket_each_side_unless_a_card_has_the_title(self):
        self.assertEqual(S._card_ref_titles("[[[Mic check]]]"), ["Mic check"])
        self.assertEqual(S._card_ref_scan("continues:: [[[Mic check]]]", 20), (["Mic check"], {}, set(), set()),
                         "read as it always was: a link with no kind")
        card = self.add("[Mic check]")
        self.assertEqual(S._card_ref_titles("[[[Mic check]]]"), ["[Mic check]"])
        self.assertEqual(S._card_ref_scan("continues:: [[[Mic check]]]", 20),
                         (["[Mic check]"], {"[Mic check]": "continues"}, set(), set()))
        self.assertEqual(S._card_ref_titles("[[[Mic check] draft]]"), ["[Mic check] draft"], "no other reading to choose from")

    def test_a_reply_links_the_card_whose_title_has_brackets(self):
        card = self.add("facilitator-build[bot]")
        words = "2. Builds, [[facilitator-build[bot]]]: the account isn't set up yet."
        self.assertEqual(self.kept(words), {"facilitator-build[bot]": card})
        self.assertEqual([l["to"] for l in S._card_links(S._box("m101"))], [card])
        self.assertEqual(S._box("m101")["reply_full"] if "reply_full" in S._box("m101") else S._box("m101")["reply"], words,
                         "the words are kept as typed")
        self.assertEqual(S._card_refs_reading(S._box("m101"))["replyRefs"], {"facilitator-build[bot]": card})

    def test_a_title_with_brackets_is_checked_as_any_title_is(self):
        card = self.add("facilitator-build[bot]")
        self.assertEqual(self.refused("See [[facilitator-build[bt]]]."),
                         "[[facilitator-build[bt]]] names no card; close: [[facilitator-build[bot]]]. Fix it, or " + HINT)

    def test_a_title_no_card_has_waits_and_connects_when_a_card_has_it(self):
        status, said = self.page("POST", "/send", "box=m101", "Later [[Quarterly [review]]]")
        self.assertEqual(status, 200, said)
        self.assertEqual(list(S._box("m101")["waiting"]), ["Quarterly [review]"])
        self.assertEqual(self.agent("POST", "/create", "project=facilitator", "Quarterly [review]")[0], 200)
        made = next(b for b in S._state["boxes"] if b["title"] == "Quarterly [review]")
        self.assertEqual([l["to"] for l in S._card_links(S._box("m101"))], [made["id"]])

    def test_a_reply_kept_before_such_titles_were_read_gets_its_ref_when_read_back(self):
        card = self.add("facilitator-build[bot]")
        words = "2. Builds, [[facilitator-build[bot]]]: the account isn't set up yet. And [[Mic check]]."
        kept = {"Mic check": "m102"}      # what was kept then: no ref for the title with brackets
        for field, record in (("refs", {"text": words, "refs": kept}),
                              ("reply_refs", {"reply_full": words, "reply_refs": kept}),
                              ("reply_refs", {"reply": words, "reply_refs": kept})):
            self.assertEqual(S._refs_out(record, field, "facilitator"), {"Mic check": "m102", "facilitator-build[bot]": card})
        with S._lock:
            S._box("m101").update({"reply_full": words, "reply_refs": kept})
            self.assertEqual(S._card_refs_reading(S._box("m101"))["replyRefs"],
                             {"Mic check": "m102", "facilitator-build[bot]": card})
        many = {"T%d" % i: "m1" for i in range(19)}     # as many as the real reply held
        self.assertEqual(S._refs_out({"reply_full": words, "reply_refs": many}, "reply_refs", "facilitator")["facilitator-build[bot]"], card)

    def test_a_title_with_brackets_no_card_has_reads_back_waiting(self):
        read = S._refs_out({"text": "See [[Nothing [yet]]]", "refs": {}}, "refs", "facilitator")
        self.assertEqual(read, {"Nothing [yet]": ""})

    def test_a_record_with_no_pair_of_brackets_in_a_title_is_not_read_again(self):
        record = {"text": "[[Old title 0]] [[Mic check]] [[1]]", "refs": {"Old title 0": "m300"}}
        with mock.patch.object(S, "_card_ref_titles", side_effect=AssertionError("read again")):
            self.assertEqual(S._refs_out(record, "refs", "facilitator"), {"Old title 0": "m300"})


class MagicPins(Base):
    """What a box holds and hands out for a box that names no card (R2, R9): pinned before
    card links in boxes, and still true after."""

    def post(self, kind, text, query="", box="m101"):
        return self.agent("POST", "/magic", f"box={box}&kind={kind}" + query, text)

    def test_a_markdown_box_with_no_title_keeps_and_hands_out_no_refs(self):
        status, said = self.post("markdown", "# Plan\n\nNo card is named here.")
        self.assertEqual(status, 200, said)
        record = json.loads(S._magic_file("m101", said["rev"]).read_text())
        self.assertNotIn("refs", record)
        status, body = self.page("GET", "/magic/body", "box=m101")
        self.assertEqual(status, 200, body)
        self.assertNotIn("refs", body)
        status, shown = self.agent("GET", "/magic", "box=m101")
        self.assertEqual(status, 200, shown)
        self.assertNotIn("refs", shown)
        self.assertEqual(S._card_links(S._box("m101")), [])

    def test_a_text_box_naming_a_card_keeps_the_brackets_and_links_nothing(self):
        status, said = self.post("text", "See [[Mic check]] and [[Mic chek]].")
        self.assertEqual(status, 200, said)
        record = json.loads(S._magic_file("m101", said["rev"]).read_text())
        self.assertEqual(record["text"], "See [[Mic check]] and [[Mic chek]].")
        self.assertNotIn("refs", record)
        self.assertEqual(S._card_links(S._box("m101")), [])
        self.assertNotIn("waiting", S._box("m101"))
        status, body = self.page("GET", "/magic/body", "box=m101")
        self.assertNotIn("refs", body)

    def test_a_page_with_no_title_keeps_and_hands_out_no_refs(self):
        status, said = self.post("html", "<p>Hello</p>")
        self.assertEqual(status, 200, said)
        record = json.loads(S._magic_file("m101", said["rev"]).read_text())
        self.assertNotIn("refs", record)
        status, body = self.page("GET", "/magic/body", "box=m101")
        self.assertNotIn("refs", body)
        status, shown = self.agent("GET", "/magic", "box=m101")
        self.assertNotIn("refs", shown)
        self.assertEqual(S._card_links(S._box("m101")), [])

    def test_a_box_posted_with_an_agent_name_and_no_title_is_the_same(self):
        status, said = self.post("markdown", "plain words", "&agent=opus")
        self.assertEqual(status, 200, said)
        self.assertNotIn("refs", json.loads(S._magic_file("m101", said["rev"]).read_text()))


class PageScan(unittest.TestCase):
    """_page_ref_scan: the titles a magic box's page names, read from what the agent sent."""

    def scan(self, html):
        return S._page_ref_scan(html)

    def test_titles_in_the_pages_words_in_order_once_each(self):
        self.assertEqual(self.scan("<p>See [[Mic check]] and [[Where we write]], then [[Mic check]] again.</p>"),
                         (["Mic check", "Where we write"], set()))

    def test_short_words_name_the_title_before_the_first_bar(self):
        self.assertEqual(self.scan("<p>[[Mic check|the mic]] [[A|b|c]] [[Ann \\| plan]]</p>")[0], ["Mic check", "A", "Ann"])

    def test_entities_are_read_as_drawn(self):
        self.assertEqual(self.scan("<p>[[Tom &amp; Jerry]] and [[a &lt; b]]</p>")[0], ["Tom & Jerry", "a < b"])

    def test_a_title_split_across_elements_is_no_title(self):
        self.assertEqual(self.scan("<p>[[Mic <b>check]]</b> and [[Where</p><p>we write]]</p>"), ([], set()))

    def test_the_skipped_elements_hold_no_title(self):
        for tag in ("code", "pre", "textarea", "style", "title", "svg", "math"):
            with self.subTest(tag=tag):
                self.assertEqual(self.scan(f"<{tag}>[[Mic check]]</{tag}><p>[[Mic]]</p>"), (["Mic"], set()))
        self.assertEqual(self.scan("<pre><code>[[A b]]</code>\n[[C d]]</pre>[[E f]]")[0], ["E f"])
        self.assertEqual(self.scan("<svg><g><text>[[A b]]</text></g></svg>[[C d]]")[0], ["C d"])

    def test_data_box_links_off_skips_an_element_a_script_and_all_it_holds(self):
        page = ('<div data-box-links="off"><p>[[A b]]</p><div>[[C d]]</div></div>[[E f]]'
                '<script data-box-links="off">var x = "[[G h]]";</script><script>var y = "[[I j]]";</script>'
                '<p data-box-links=OFF>[[K l]]</p>[[M n]]')
        self.assertEqual(self.scan(page)[0], ["E f", "I j", "M n"])
        self.assertEqual(self.scan('<p data-box-links="on">[[A b]]</p>')[0], ["A b"])

    def test_a_void_element_marked_off_skips_nothing_after_it(self):
        self.assertEqual(self.scan('<br data-box-links="off">[[A b]]<img data-box-links="off">[[C d]]')[0], ["A b", "C d"])

    def test_comments_and_attributes_are_never_read(self):
        page = '<!-- [[A b]] --><a title="[[C d]]" href="#[[E f]]">[[G h]]</a><input value="[[I j]]">'
        self.assertEqual(self.scan(page)[0], ["G h"])

    def test_scripts_are_read_as_written_and_a_title_needs_a_letter(self):
        page = "<script>var a = ['[[Mic check]]', [[1, 2]], [[ ]], [[10]], [[x1]]]; var t = '&amp; [[Tom &amp; Jerry]]';</script>"
        self.assertEqual(self.scan(page)[0], ["Mic check", "x1", "Tom &amp; Jerry"])

    def test_a_script_title_with_escaped_quotes_keeps_its_backslashes(self):
        self.assertEqual(self.scan('<script>var a = "[[He said \\"hi\\"]]";</script>')[0], ['He said \\"hi\\"'])

    def test_a_backslash_is_no_escape_in_a_page(self):
        self.assertEqual(self.scan("<p>\\[[A b]]</p>")[0], ["A b"])

    def test_triple_brackets_read_as_a_reply_does(self):
        self.assertEqual(self.scan("<p>[[[Mic check]]]</p>")[0], ["Mic check"])

    def test_new_marks_the_title_after_it_and_only_new(self):
        self.assertEqual(self.scan("<p>new:: [[A b]] NEW::[[C d]] continues:: [[E f]] asks for:: [[G h]] renew:: [[I j]]</p>"),
                         (["A b", "C d", "E f", "G h", "I j"], {"A b", "C d"}))
        self.assertEqual(self.scan("<script>go('new:: [[A b]]')</script>"), (["A b"], {"A b"}))

    def test_an_unclosed_code_skips_to_the_end_and_a_stray_end_tag_is_ignored(self):
        self.assertEqual(self.scan("</div>[[A b]]<code>[[C d]]<p>[[E f]]"), (["A b"], set()))

    def test_empty_and_ellipsis_titles_and_the_cap(self):
        self.assertEqual(self.scan("<p>[[]] [[ ]] [[\u2026]] [[|x]]</p>"), ([], set()))
        many = "".join(f"<p>[[Card number {i}]]</p>" for i in range(S.CARD_REFS_MAX + 30))
        self.assertEqual(len(self.scan(many)[0]), S.CARD_REFS_MAX)

    def test_a_page_with_no_brackets_or_nothing_names_nothing(self):
        self.assertEqual(self.scan("<p>plain</p>"), ([], set()))
        self.assertEqual(self.scan(""), ([], set()))


class RefsTitles(Base):
    def test_card_refs_titles_answers_what_card_refs_did(self):
        text = "[[Mic check]] [[Mic chek]] new:: [[Brand new]] [[Demo work]] [[ ]]"
        with S._lock:
            for card in ("m101", "m105"):
                box = S._box(card)
                titles = S._card_ref_titles(text)
                self.assertEqual(S._card_refs_titles(box, titles, S._card_ref_new(text)), S._card_refs(box, text))


class MagicLinks(Base):
    """A markdown box or an html page that names cards: the titles are checked, kept with the
    revision, handed out live, and the card is linked to each card named (D2 to D6, D12, D13)."""

    def post(self, kind, text, query="", box="m101", via=None):
        send = via or self.agent
        return send("POST", "/magic", f"box={box}&kind={kind}" + query, text)

    def record(self, rev, box="m101"):
        return json.loads(S._magic_file(box, rev).read_text())

    def links(self, box="m101"):
        return [(l["to"], l.get("agent")) for l in S._card_links(S._box(box))]

    def test_a_markdown_box_keeps_its_refs_and_links_each_card_under_the_agents_name(self):
        status, said = self.post("markdown", "# List\n\n- [[Mic check]]\n- [[Mic check|the mic]] and [[Where we write]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Mic check": "m102", "Where we write": "m101"})
        self.assertEqual(self.links(), [("m102", "opus-x")])      # a card never links to itself
        self.assertNotIn("refs", said)

    def test_an_html_page_keeps_its_refs_from_its_words_and_its_scripts(self):
        page = "<p>[[Mic check]]</p><code>[[Mic]]</code><script>list = [\"[[Ann's plan - draft]]\"]</script>"
        status, said = self.post("html", page, "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Mic check": "m102", "Ann's plan - draft": "m103"})
        self.assertEqual(self.links(), [("m102", "opus-x"), ("m103", "opus-x")])

    def test_a_post_with_no_agent_name_links_under_box(self):
        status, said = self.post("markdown", "[[Mic check]]")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links(), [("m102", "box")])

    def test_a_title_no_card_has_yet_waits_on_the_card_and_connects_when_a_card_gets_it(self):
        status, said = self.post("markdown", "[[Quarterly budget review]] [[Mic check]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Quarterly budget review": "", "Mic check": "m102"})
        self.assertEqual(S._box("m101")["waiting"], {"Quarterly budget review": "opus-x"})
        status, made = self.agent("POST", "/create", "project=facilitator", "Quarterly budget review")
        self.assertEqual(status, 200, made)
        self.assertEqual(sorted(self.links()), sorted([("m102", "opus-x"), (made["id"], "opus-x")]))
        # read live: the waiting title now reads the card made since; the record keeps its "" for it
        status, body = self.page("GET", "/magic/body", "box=m101")
        self.assertEqual(body["refs"], {"Quarterly budget review": made["id"], "Mic check": "m102"})
        self.assertEqual(self.record(said["rev"])["refs"]["Quarterly budget review"], "")

    def test_a_near_miss_is_refused_with_the_close_titles_and_nothing_is_kept(self):
        self.post("markdown", "first words")
        before = json.loads(json.dumps(S._box("m101")))
        for kind, words in (("markdown", "See [[Mic chek]]."), ("html", "<p>See [[Mic chek]]</p><script>x</script>")):
            status, said = self.post(kind, words, "&agent=opus-x")
            self.assertEqual(status, 409, said)
            self.assertTrue(said["error"].startswith("[[Mic chek]] names no card; close: [[Mic check]]. Fix it, or " + HINT), said)
            self.assertEqual(said["error"].endswith('A script whose [[ ]] name no card takes data-box-links="off".'), kind == "html")
            self.assertEqual(S._box("m101"), before)
            self.assertEqual(S._box("m101")["magic"]["rev"], 1)
            self.assertFalse(S._magic_file("m101", 2).exists())

    def test_the_title_check_runs_before_the_page_check(self):
        with mock.patch.object(S, "_check_page", side_effect=AssertionError("the page was checked")):
            status, said = self.post("html", "<p>[[Mic chek]]</p>", "&agent=opus-x")
        self.assertEqual(status, 409, said)

    def test_new_lets_a_future_card_through_and_anyway_does_not_skip_the_title_check(self):
        status, said = self.post("markdown", "new:: [[Mic chek]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Mic chek": ""})
        status, said = self.post("html", "<p>[[Mic chek]]</p>", "&agent=opus-x&anyway=wide+on+purpose")
        self.assertEqual(status, 409, said)
        status, said = self.post("html", "<p>new:: [[Mic chek]]</p>", "&agent=opus-x&anyway=wide+on+purpose")
        self.assertEqual(status, 200, said)

    def test_a_far_title_waits_as_in_a_reply(self):
        status, said = self.post("markdown", "[[Quarterly budget review]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)

    def test_a_script_whose_brackets_are_no_titles_takes_the_mark(self):
        page = '<script data-box-links="off">x = "[[Mic chek]]"</script><p>[[Mic check]]</p>'
        status, said = self.post("html", page, "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Mic check": "m102"})

    def test_text_image_and_url_boxes_record_nothing(self):
        status, said = self.post("text", "[[Mic check]] [[Mic chek]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertNotIn("refs", self.record(said["rev"]))
        self.assertEqual(self.links(), [])
        status, said = self.post("image", "[[Mic check]]", "&agent=opus-x")
        self.assertEqual(status, 415, said)
        status, said = self.post("url", "https://127.0.0.1/[[Mic check]]", "&agent=opus-x")
        self.assertNotEqual(status, 200)
        self.assertEqual(self.links(), [])

    def test_the_other_forms_are_plain_links_in_a_box(self):
        status, said = self.post("markdown", "continues:: [[Mic check]] split from:: [[Where we write]] asks for:: [[Mic]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        links = S._card_links(S._box("m101"))
        self.assertEqual([(l["to"], l.get("kind")) for l in links], [("m102", None), ("m104", None)])
        self.assertNotIn("asks", S._asks_reading(S._box("m101")))

    def test_a_second_revision_that_drops_a_title_keeps_the_link(self):
        self.post("markdown", "[[Mic check]]", "&agent=opus-x")
        status, said = self.post("markdown", "[[Mic]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.links(), [("m102", "opus-x"), ("m104", "opus-x")])
        self.assertEqual(self.record(said["rev"])["refs"], {"Mic": "m104"})
        status, body = self.page("GET", "/magic/body", "box=m101")
        self.assertEqual(body["refs"], {"Mic": "m104"})

    def test_a_card_a_reply_already_linked_gains_no_second_link(self):
        self.reply("See [[Mic check]]")
        self.post("markdown", "[[Mic check]]", "&agent=opus-x")
        self.assertEqual(len(S._card_links(S._box("m101"))), 1)

    def test_body_and_show_hand_out_refs_live_after_a_rename(self):
        status, said = self.post("html", "<p>[[Mic check]]</p>", "&agent=opus-x")
        self.assertEqual(self.agent("POST", "/title", "box=m102", "Mic checked")[0], 200)
        for who, path in ((self.page, "/magic/body"), (self.agent, "/magic")):
            status, got = who("GET", path, "box=m101")
            self.assertEqual((status, got["refs"]), (200, {"Mic check": "m102"}), path)

    def test_a_failed_save_takes_the_links_back_with_the_box(self):
        self.post("markdown", "first words")
        with mock.patch.object(S, "_save", side_effect=S.SaveFailed("disk")):
            try:
                self.post("markdown", "[[Mic check]]", "&agent=opus-x")
            except Exception:
                pass
        self.assertEqual(self.links(), [])
        self.assertEqual(S._box("m101")["magic"]["rev"], 1)

    def test_a_box_on_a_cards_in_the_bin_title_waits_for_the_restore(self):
        self.assertEqual(self.page("POST", "/bin", "box=m106")[0], 200)
        status, said = self.post("markdown", "[[Sensor wiring]]", "&agent=opus-x")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.record(said["rev"])["refs"], {"Sensor wiring": ""})


class MagicLinksDoor(Door):
    def test_a_box_on_a_servers_card_names_only_that_servers_cards(self):
        status, said = self.door("POST", "/magic", "box=m105&kind=markdown&agent=claude", "[[Sensor wiring]] [[Mic check]]")
        self.assertEqual(status, 200, said)
        record = json.loads(S._magic_file("m105", said["rev"]).read_text())
        self.assertEqual(record["refs"], {"Sensor wiring": "m106", "Mic check": ""})
        self.assertEqual([(l["to"], l["agent"]) for l in S._card_links(S._box("m105"))], [("m106", "claude")])

    def test_a_near_miss_through_the_door_names_only_the_lanes_titles(self):
        status, said = self.door("POST", "/magic", "box=m105&kind=html&agent=claude", "<p>[[Sensor wirng]] [[Mic chek]]</p>")
        self.assertEqual(status, 409, said)
        self.assertIn("close: [[Sensor wiring]]", said["error"])
        self.assertNotIn("Mic check", said["error"])

    def test_the_mac_side_a_title_only_a_card_on_this_mac_has_is_refused_as_for_a_reply(self):
        status, said = self.agent("POST", "/magic", "box=m105&kind=markdown&agent=opus-x", "[[Mic check]]")
        self.assertEqual(status, 409, said)
        self.assertIn("names a card on this Mac", said["error"])


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
