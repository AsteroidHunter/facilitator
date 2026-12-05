"""An agent hangs a card under another card of its project, moves it under a
different one and takes it out (server.py: POST /nest and POST /unnest, "nesting
by call"), with the real gate (operator_link.RemoteGate) in front of the board's
real routes for the agent on a server. The join is the one an agent's asks for::
makes (the link's asked time), so both readings, the Mac's and the phone's,
carry it as they carry a question card's.

  stored    /nest keeps what a question card's reply keeps, field for field,
            and a card hangs under one card at a time
  views     the Mac's reading and the phone's carry asks on the card after the
            call, and drop it after /unnest; the phone's changed-cards reading
            names the card
  move      a nested card under another parent: the old join lets go, its link
            stays as a plain one
  unnest    the card stands alone as one marked Done does, its links kept; one
            that hangs under none is answered as it stands
  same      the same parent again changes nothing: no revision, no row
  refused   a page, no card, no parent, a card under itself, a card or a parent
            that is not on the board or is in the Bin, a parent of another
            project, a project= that is not the card's, a card in Done, a
            parent that hangs under a card (a loop too), a card with cards
            under it, a name other than the lane's agent's: each is refused
            with its reason and the board is left as it was
  doing     a card in Docked or Deferred that is hung under a card in Doing is
            brought back to Doing by the same call, as /doing brings it, with
            its settled mark, tags and links kept; so is one that already hangs
            there and is asked for again; the answer says doing and wasIn
  apart     a card hung under a card in Docked, Deferred or Done stays where it
            is and the answer says apart, as before; a refusal moves nothing;
            Done ends the join as before; an asks for:: reply moves nothing
  question  an asks for:: reply nests as it did, one under the same card a
            second time, and /nest adds beside them
  server    through a server's door /nest and /unnest work on the lane's own
            cards and are 403 for the Mac's, another project's, another
            server's, one in the Bin or none, in either place a card is named,
            with the board left as it was; the Mac's own calls keep every lane

server.py is loaded, never run. No server is connected.

    python3 -B -m unittest tests/test_nest_cards.py
"""

import asyncio
import importlib.util
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="nest-cards-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_nest_cards", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()
operator_link = S.operator_link


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}


def scope_of(method, path, query="", headers=None, server=None, remote=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": server or ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in head.items()]}
    if remote is not None:
        scope["facilitator.remote"] = remote
    return scope


async def ask(app, method, path, query="", body=b"", headers=None, server=None, remote=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers, server, remote), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Base(unittest.TestCase):
    CARDS = [
        {"id": "m101", "bucket": "meta", "title": "Move invoices", "project": "facilitator"},
        {"id": "m102", "bucket": "meta", "title": "Which sender address", "project": "facilitator"},
        {"id": "m103", "bucket": "meta", "title": "Spare card", "project": "facilitator"},
        {"id": "m104", "bucket": "meta", "title": "Fourth card", "project": "facilitator"},
        {"id": "m111", "bucket": "meta", "title": "Fifth card", "project": "facilitator"},
        {"id": "m112", "bucket": "meta", "title": "Binned card", "project": "facilitator"},
        {"id": "m105", "bucket": "meta", "title": "Demo work", "project": "demo"},
        {"id": "m106", "bucket": "meta", "title": "Sensor wiring", "project": "demo"},
        {"id": "m107", "bucket": "meta", "title": "Demo third", "project": "demo"},
        {"id": "m110", "bucket": "meta", "title": "Demo binned", "project": "demo"},
        {"id": "m108", "bucket": "meta", "title": "Notes plan", "project": "notes"},
        {"id": "m109", "bucket": "meta", "title": "Crop rows", "project": "crops"},
    ]

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="nest-cards-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "nest cards", "items": self.CARDS}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json")
        self.paths.start()
        self.hold = mock.patch.object(S, "TYPING_HOLD", 0.0)
        self.hold.start()
        S._load()
        S._state["projects"] = [
            {"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"},
            {"id": "notes", "name": "notes", "dir": "/home/you/notes", "server": "lab"},
            {"id": "crops", "name": "crops", "dir": "/home/you/crops", "server": "farm"}]
        for lane in ("demo", "notes", "crops"):
            S._register_lane(lane)
            for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
                S._state[field].setdefault(lane, empty)
        S._save()
        self.app = S.build_app()
        remote_dir = self.dir / "remote"
        remote_dir.mkdir()
        keys = operator_link.new_key(), operator_link.new_key()
        operator_link.Store(remote_dir).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(keys[0])},
            {"id": "farm", "name": "farm", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(keys[1])}])
        S._remote = operator_link.Remote(remote_dir, ROOT.parent)
        S._remote.reload()
        self.key = S._remote.mint("demo", "lab")
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def tearDown(self):
        self.hold.stop()
        self.paths.stop()
        if S._remote is not None:
            S._remote.stop()
            S._remote = None
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- callers
    def mac(self, method, path, query="", body=b""):
        """An agent on the Mac, on the board's own port."""
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, CURL))

    def page(self, method, path, query="", body=b""):
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def door(self, method, path, query="", body=b""):
        """A call of demo's agent on the server, through the agent door."""
        headers = {"host": "board", "authorization": "Bearer " + self.key, **CURL}
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.gate, method, path, query, body, headers, server=operator_link.SERVER_MARK))

    def behind(self, method, path, query="", body=b""):
        """The call the gate let through for demo's key, with no gate in front of
        the routes: what the route itself answers, the second wall."""
        body = body.encode() if isinstance(body, str) else body
        door = {"lane": "demo", "server": "lab", "operator": True}
        return asyncio.run(ask(self.app, method, path, query, body, {"host": "board", **CURL},
                               server=operator_link.SERVER_MARK, remote=door))

    # -- helpers
    def nest(self, bid, under, extra="", caller=None):
        return (caller or self.mac)("POST", "/nest", f"box={bid}&under={under}&agent=opus{extra}")

    def unnest(self, bid, extra="", caller=None):
        return (caller or self.mac)("POST", "/unnest", f"box={bid}&agent=opus{extra}")

    def card(self, bid):
        return S._box(bid)

    def asks(self, bid):
        with S._lock:
            return S._asks_reading(S._box(bid))

    def parent(self, bid):
        """Where the card hangs, as the Mac's reading says it."""
        with S._lock:
            box = next(b for b in S._ui_state()["boxes"] if b["id"] == bid)
        return box.get("asks", {}).get("to")

    def links(self, bid):
        return [dict(l) for l in S._card_links(S._box(bid))]

    def question(self, bid, title):
        """A question card the way an agent makes one: its reply asks for the card."""
        status, said = self.mac("POST", "/reply", f"box={bid}&agent=opus", f"asks for:: [[{title}]]\nWhich address?")
        self.assertEqual(status, 200, said)

    def rows(self, kind):
        text = S.TRANSCRIPT_PATH.read_text() if S.TRANSCRIPT_PATH.exists() else ""
        return [r for r in (json.loads(line) for line in text.splitlines() if line) if r.get("kind") == kind]

    def board(self):
        """Everything a refused call must leave as it was."""
        with S._lock:
            kept = json.dumps({"boxes": S._state["boxes"], "bin": S._state.get("bin", []),
                               "rev": S._state.get("rev")}, sort_keys=True, default=str)
        text = S.TRANSCRIPT_PATH.read_text() if S.TRANSCRIPT_PATH.exists() else ""
        return kept, text

    def bin(self, bid):
        self.assertEqual(self.page("POST", "/bin", f"box={bid}")[0], 200)
        self.assertIsNone(S._box(bid))

    def done(self, bid):
        self.assertEqual(self.mac("POST", "/done", f"box={bid}&v=1")[0], 200)
        self.assertTrue(S._box(bid)["done"])

    def refuses(self, status, words, bid, under, extra="", caller=None):
        before = self.board()
        got, said = self.nest(bid, under, extra, caller)
        self.assertEqual(got, status, (bid, under, said))
        self.assertIn(words, said["error"])
        self.assertEqual(self.board(), before, f"/nest {bid} under {under} changed the board")
        return said["error"]


class Stored(Base):
    def test_nest_keeps_what_a_question_cards_reply_keeps(self):
        self.question("m102", "Move invoices")
        asked = self.links("m102")
        self.assertEqual(len(asked), 1)
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["ok"], said["nested"], said["under"], said["moved"], said["from"]),
                         (200, True, True, "m101", False, None), said)
        made = self.links("m103")
        self.assertEqual(len(made), 1)
        self.assertEqual(sorted(made[0]), sorted(asked[0]))
        self.assertEqual((made[0]["to"], made[0]["agent"]), ("m101", "opus"))
        self.assertGreater(made[0]["asked"], 1e9)
        self.assertEqual(sorted(self.asks("m103")["asks"]), sorted(self.asks("m102")["asks"]))
        self.assertEqual(self.asks("m103")["asks"]["to"], "m101")
        # on disk too: the saved state holds the join
        saved = json.loads(S.STATE_PATH.read_text())
        link = next(b for b in saved["boxes"] if b["id"] == "m103")["links"][0]
        self.assertEqual((link["to"], link["asked"] > 1e9), ("m101", True))

    def test_a_link_the_card_already_had_is_the_one_that_hangs(self):
        self.assertEqual(self.mac("POST", "/link", "from=m103&to=m101&agent=opus")[0], 200)
        plain = self.links("m103")[0]
        self.assertNotIn("asked", plain)
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        after = self.links("m103")
        self.assertEqual(len(after), 1, "one link, never a second")
        self.assertEqual((after[0]["to"], after[0]["ts"]), ("m101", plain["ts"]))
        self.assertIn("asked", after[0])

    def test_a_row_says_what_was_done(self):
        self.nest("m103", "m101")
        rows = self.rows("nest")
        self.assertEqual([(r["box"], r["to"], r["agent"], "was" in r) for r in rows], [("m103", "m101", "opus", False)])
        self.nest("m103", "m104")
        self.assertEqual(self.rows("nest")[-1]["was"], "m101")
        self.unnest("m103")
        self.assertEqual([(r["box"], r["to"]) for r in self.rows("unnest")], [("m103", "m104")])

    def test_the_card_hangs_under_one_card_at_a_time(self):
        self.question("m103", "Move invoices")
        with S._lock:   # a reply that asked about two cards leaves two joins; the pages draw the first
            S._link_refs(self.card("m103"), {"Fourth card": "m104"}, "opus", 1.0)
            S._ask_link(self.card("m103"), "m104", 2.0, "opus")
        self.assertEqual(sum("asked" in l for l in self.links("m103")), 2)
        status, said = self.nest("m103", "m111")
        self.assertEqual((status, said["moved"], said["from"]), (200, True, "m101"), said)
        self.assertEqual([(l["to"], "asked" in l) for l in self.links("m103")],
                         [("m101", False), ("m104", False), ("m111", True)])
        self.assertEqual(self.asks("m103")["asks"]["to"], "m111")


class Views(Base):
    def phone(self, since=None):
        """The phone's reading: the whole board, or the cards changed since a revision it holds."""
        with S._lock:
            return json.loads(S._phone_state(since, [], S.PHONE_EPOCH if since is not None else ""))

    def mac_box(self, bid):
        with S._lock:
            return next(b for b in S._ui_state()["boxes"] if b["id"] == bid)

    def test_the_mac_and_the_phone_carry_the_join_after_the_call_and_drop_it_after_unnest(self):
        with S._lock:
            before = S._state["rev"]
        self.phone()   # a phone that holds the board as it stands
        self.assertIsNone(self.parent("m103"))
        status, said = self.nest("m103", "m101")
        self.assertEqual(status, 200, said)
        self.assertGreater(S._state["rev"], before, "a save: the pages' live line rings")
        for reading in (self.parent("m103"), next(c for c in self.phone()["boxes"] if c["id"] == "m103").get("asks", {}).get("to")):
            self.assertEqual(reading, "m101")
        mac = self.mac_box("m103")
        phone = next(c for c in self.phone()["boxes"] if c["id"] == "m103")
        self.assertEqual(mac["asks"], phone["asks"])
        self.assertEqual(sorted(mac["asks"]), ["to", "ts"])
        self.assertNotIn("asks", self.mac_box("m101"))
        # a phone that holds the board from before is told this card changed
        self.assertIn("m103", [c["id"] for c in self.phone(before)["boxes"]])
        mid = S._state["rev"]
        self.assertEqual(self.unnest("m103")[0], 200)
        self.assertIsNone(self.parent("m103"))
        self.assertNotIn("asks", next(c for c in self.phone()["boxes"] if c["id"] == "m103"))
        self.assertIn("m103", [c["id"] for c in self.phone(mid)["boxes"]])

    def test_a_move_changes_both_readings_to_the_new_parent(self):
        self.nest("m103", "m101")
        self.nest("m103", "m104")
        mac = self.mac_box("m103")
        phone = next(c for c in self.phone()["boxes"] if c["id"] == "m103")
        self.assertEqual((mac["asks"]["to"], phone["asks"]["to"]), ("m104", "m104"))

    def test_the_card_stays_the_cards_own_in_every_other_reading(self):
        self.nest("m103", "m101")
        status, said = self.mac("GET", "/links", "box=m103")
        self.assertEqual((status, [l["id"] for l in said["links"]]), (200, ["m101"]))
        self.assertEqual([l["id"] for l in self.mac("GET", "/links", "box=m101")[1]["backlinks"]], ["m103"])
        row = next(l for l in self.mac("GET", "/links/all")[1]["links"] if l["from"] == "m103")
        self.assertEqual(sorted(row), ["agent", "agentShown", "from", "to", "ts"], "no asked time in /links/all")


class Move(Base):
    def test_a_nested_card_moves_under_another_and_the_old_link_stays_plain(self):
        self.nest("m103", "m101")
        first = self.links("m103")[0]
        status, said = self.nest("m103", "m104")
        self.assertEqual((status, said["moved"], said["from"], said["under"]), (200, True, "m101", "m104"), said)
        self.assertEqual(self.parent("m103"), "m104")
        old, new = self.links("m103")
        self.assertEqual((old["to"], old["ts"], "asked" in old), ("m101", first["ts"], False))
        self.assertEqual((new["to"], "asked" in new), ("m104", True))

    def test_it_moves_back_under_the_first_card(self):
        self.nest("m103", "m101")
        self.nest("m103", "m104")
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["moved"], said["from"]), (200, True, "m104"), said)
        self.assertEqual(self.parent("m103"), "m101")
        self.assertEqual(len(self.links("m103")), 2)

    def test_the_same_parent_again_changes_nothing(self):
        self.nest("m103", "m101")
        before = self.board()
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["unchanged"], said["nested"]), (200, True, True), said)
        self.assertNotIn("moved", said)
        self.assertEqual(self.board(), before)

    def test_a_card_moves_under_a_sibling_only_once_that_one_hangs_under_none(self):
        self.nest("m103", "m101")
        self.nest("m104", "m101")
        self.assertEqual(self.nest("m104", "m103")[0], 409, "a card that hangs under a card is no parent")
        self.assertEqual(self.unnest("m103")[0], 200)
        self.assertEqual(self.nest("m104", "m103")[0], 200)
        self.assertEqual(self.parent("m104"), "m103")


class Unnest(Base):
    def test_a_card_stands_alone_and_its_links_stay(self):
        self.nest("m103", "m101")
        status, said = self.unnest("m103")
        self.assertEqual((status, said["ok"], said["nested"], said["from"]), (200, True, False, "m101"), said)
        self.assertIsNone(self.parent("m103"))
        link = self.links("m103")
        self.assertEqual([(l["to"], "asked" in l) for l in link], [("m101", False)])
        self.assertEqual([l["id"] for l in self.mac("GET", "/links", "box=m103")[1]["links"]], ["m101"])

    def test_it_leaves_the_card_as_done_would_for_the_join(self):
        self.question("m102", "Move invoices")
        self.nest("m103", "m101")
        self.unnest("m103")
        self.done("m102")
        after = {bid: [{k: v for k, v in l.items() if k != "ts"} for l in self.links(bid)] for bid in ("m102", "m103")}
        self.assertEqual(after["m102"], after["m103"], "the same fields are left either way")
        self.assertNotIn("asked", after["m103"][0])

    def test_a_card_that_hangs_under_none_is_answered_as_it_stands(self):
        before = self.board()
        status, said = self.unnest("m103")
        self.assertEqual((status, said), (200, {"ok": True, "id": "m103", "nested": False, "unchanged": True}))
        self.assertEqual(self.board(), before)
        self.nest("m103", "m101")
        self.unnest("m103")
        before = self.board()
        self.assertEqual(self.unnest("m103")[1]["unchanged"], True)
        self.assertEqual(self.board(), before)

    def test_a_question_card_comes_out_the_same_way(self):
        self.question("m102", "Move invoices")
        self.assertEqual(self.parent("m102"), "m101")
        status, said = self.unnest("m102")
        self.assertEqual((status, said["from"]), (200, "m101"), said)
        self.assertIsNone(self.parent("m102"))
        self.assertEqual(self.card("m102")["state"], "yours", "the card still waits on the person")

    def test_the_card_hangs_again_after_it_comes_out(self):
        self.nest("m103", "m101")
        self.unnest("m103")
        status, said = self.nest("m103", "m104")
        self.assertEqual((status, said["moved"]), (200, False), said)
        self.assertEqual(self.parent("m103"), "m104")

    def test_a_join_to_a_card_in_the_bin_is_let_go(self):
        self.nest("m103", "m112")
        self.bin("m112")
        self.assertIsNone(self.parent("m103"), "no reading while the card it hangs under is in the Bin")
        status, said = self.unnest("m103")
        self.assertEqual((status, said["from"]), (200, None), said)
        self.assertNotIn("asked", self.links("m103")[0])


class Refused(Base):
    def test_a_page_may_not(self):
        before = self.board()
        for path, query in (("/nest", "box=m103&under=m101"), ("/unnest", "box=m103")):
            status, said = self.page("POST", path, query)
            self.assertEqual((status, said), (403, {"error": S.AGENT_ONLY}), path)
        self.assertEqual(self.board(), before)

    def test_names_are_needed(self):
        before = self.board()
        for path, query in (("/nest", ""), ("/nest", "box=m103"), ("/nest", "under=m101"), ("/unnest", "")):
            status, said = self.mac("POST", path, query + "&agent=opus")
            self.assertEqual(status, 400, (path, query, said))
            self.assertIn("box=ID", said["error"])
        self.assertEqual(self.board(), before)

    def test_a_card_under_itself(self):
        self.refuses(400, "cannot hang under itself", "m103", "m103")

    def test_a_card_or_a_parent_that_is_not_on_the_board(self):
        self.refuses(400, "no card nope on the board", "nope", "m101")
        self.refuses(400, "no card nope on the board", "m103", "nope")
        before = self.board()
        status, said = self.unnest("nope")
        self.assertEqual((status, said["error"]), (400, "no card nope on the board"))
        self.assertEqual(self.board(), before)

    def test_a_card_or_a_parent_in_the_bin(self):
        self.bin("m112")
        self.refuses(400, "no card m112 on the board", "m112", "m101")
        self.refuses(400, "no card m112 on the board", "m103", "m112")

    def test_a_parent_of_another_project(self):
        why = self.refuses(409, "is in project demo, not facilitator", "m103", "m105")
        self.assertIn("[[Demo work]]", why)
        self.refuses(409, "is in project facilitator, not demo", "m105", "m101")

    def test_a_project_that_is_not_the_cards(self):
        before = self.board()
        status, said = self.nest("m103", "m101", "&project=demo")
        self.assertEqual(status, 403, said)
        self.assertIn("belongs to project facilitator, not demo", said["error"])
        self.assertEqual(self.unnest("m103", "&project=demo")[0], 403)
        self.assertEqual(self.board(), before)
        self.assertEqual(self.nest("m103", "m101", "&project=facilitator")[0], 200)

    def test_a_card_in_done(self):
        self.done("m103")
        why = self.refuses(409, "is in Done", "m103", "m101")
        self.assertIn("[[Spare card]]", why)

    def test_a_card_marked_done_after_it_hung_is_let_go_and_cannot_hang_again(self):
        self.nest("m103", "m101")
        self.done("m103")
        self.assertIsNone(self.parent("m103"))
        self.assertNotIn("asked", self.links("m103")[0], "Done ended the join, as before")
        self.refuses(409, "is in Done", "m103", "m104")

    def test_a_parent_that_hangs_under_a_card(self):
        self.nest("m103", "m101")
        why = self.refuses(409, "itself hangs under [[Move invoices]]", "m104", "m103")
        self.assertIn("one level", why)

    def test_a_loop(self):
        self.nest("m103", "m101")
        why = self.refuses(409, "would make a loop", "m101", "m103")
        self.assertIn("[[Spare card]] already hangs under [[Move invoices]]", why)

    def test_a_card_with_cards_under_it(self):
        self.nest("m103", "m101")
        self.nest("m104", "m101")
        why = self.refuses(409, "has cards hung under it", "m101", "m111")
        self.assertIn("[[Spare card]]", why)
        self.assertIn("[[Fourth card]]", why)
        # once they are out, it hangs
        self.unnest("m103")
        self.unnest("m104")
        self.assertEqual(self.nest("m101", "m111")[0], 200)

    def test_a_card_in_done_does_not_count_as_hung_under(self):
        self.nest("m103", "m101")
        self.done("m103")
        self.assertEqual(self.nest("m101", "m111")[0], 200, "a Done card hangs under none")

    def test_a_name_other_than_the_lanes_agent(self):
        # as /settle: once the lane's listener has named its agent, another name (a worker's, an
        # old conversation's) is refused, and the lane's own name, or none, goes through
        with mock.patch.dict(S._agent_names, {"facilitator": "opus-lane", "demo": "opus-demo"}):
            why = self.refuses(403, "opus is not this project's agent, which is opus-lane", "m103", "m101")
            self.assertIn("code name the operator gave you", why)
            before = self.board()
            self.assertEqual(self.unnest("m103")[0], 403)
            self.assertEqual(self.board(), before)
            self.refuses(403, "opus is not this project's agent, which is opus-demo", "m106", "m105",
                         caller=self.door)
            self.assertEqual(self.mac("POST", "/nest", "box=m103&under=m101&agent=opus-lane")[0], 200)
            self.assertEqual(self.parent("m103"), "m101")
            self.assertEqual(self.mac("POST", "/unnest", "box=m103&agent=opus-lane")[0], 200)
            self.assertIsNone(self.parent("m103"))
            self.assertEqual(self.door("POST", "/nest", "box=m106&under=m105&agent=opus-demo")[0], 200)
            self.assertEqual(self.parent("m106"), "m105")

    def test_every_refusal_keeps_the_rows_clean(self):
        self.refuses(400, "cannot hang under itself", "m103", "m103")
        self.assertEqual(self.rows("nest") + self.rows("unnest") + self.rows("ask"), [])


class Doing(Base):
    """A nested card shows under its card only while both are in Doing, so the call brings a card
    out of Docked or Deferred back to Doing when its card is in Doing."""

    def answered(self, bid):
        """A card the agent has answered, so that it can be settled."""
        status, said = self.mac("POST", "/reply", f"box={bid}&agent=opus", "Done: nothing left for you.")
        self.assertEqual(status, 200, said)

    def settle(self, bid):
        self.answered(bid)
        status, said = self.mac("POST", "/settle", f"box={bid}&agent=opus")
        self.assertEqual((status, said["settled"]), (200, True), said)
        return self.card(bid)["settled"]["ts"]

    def shelve(self, bid, section):
        route = "/dock" if section == "docked" else "/park"
        self.assertEqual(self.mac("POST", route, f"box={bid}&v=1")[0], 200)
        self.assertEqual(S._section_of(self.card(bid)), section)

    def test_a_settled_card_in_deferred_comes_back_to_doing_under_its_card_and_stays_settled(self):
        mark = self.settle("m103")
        self.assertEqual(self.mac("POST", "/tag", "box=m103&tag=inbox/to-read&agent=opus")[0], 200)
        self.assertEqual(self.mac("POST", "/link", "from=m103&to=m104&agent=opus")[0], 200)
        self.shelve("m103", "deferred")
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said), (200, {"ok": True, "id": "m103", "nested": True, "under": "m101",
                                                "moved": False, "from": None, "apart": False,
                                                "doing": True, "wasIn": "deferred"}))
        card = self.card("m103")
        self.assertIsNone(S._section_of(card))
        self.assertEqual((card["parked"], card["docked"], card["done"]), (False, False, False))
        self.assertNotIn("parked_ts", card)
        self.assertEqual(card["settled"]["ts"], mark, "the settled mark is the card's own and stays")
        with S._lock:
            self.assertEqual(S._settled_now(card)["ts"], mark, "still settled, as the pages read it")
        self.assertEqual([t["tag"] for t in self.mac("GET", "/props", "box=m103&agent=opus")[1]["tags"]],
                         ["inbox/to-read"])
        self.assertEqual(sorted(l["to"] for l in self.links("m103")), ["m101", "m104"])
        self.assertEqual(self.parent("m103"), "m101")

    def test_a_card_in_docked_comes_back_to_doing_under_its_card(self):
        self.shelve("m103", "docked")
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["apart"], said["doing"], said["wasIn"]), (200, False, True, "docked"), said)
        card = self.card("m103")
        self.assertIsNone(S._section_of(card))
        self.assertNotIn("docked_ts", card)
        self.assertEqual(self.parent("m103"), "m101", "the join is kept, as a question card's is")

    def test_the_move_is_the_boards_own_one_with_its_row_and_both_readings(self):
        self.shelve("m103", "deferred")
        self.shelve("m104", "docked")
        with S._lock:
            before = S._state["rev"]
        self.nest("m103", "m101")
        self.nest("m104", "m101")
        self.assertEqual([r["box"] for r in self.rows("unpark")], ["m103"])
        self.assertEqual([r["box"] for r in self.rows("undock")], ["m104"])
        self.assertEqual([(r["box"], r["agent"]) for r in self.rows("keep")], [("m103", "opus"), ("m104", "opus")],
                         "the row /doing writes, naming the agent, so the move reads as the agent's")
        self.assertEqual([(r["box"], r["to"]) for r in self.rows("nest")], [("m103", "m101"), ("m104", "m101")])
        with S._lock:
            self.assertGreater(S._state["rev"], before)
            mac = {b["id"]: b for b in S._ui_state()["boxes"]}
            phone = {b["id"]: b for b in json.loads(S._phone_state(None, [], ""))["boxes"]}
            changed = [b["id"] for b in json.loads(S._phone_state(before, [], S.PHONE_EPOCH))["boxes"]]
        for bid in ("m103", "m104"):
            for reading in (mac[bid], phone[bid]):
                self.assertEqual((reading["asks"]["to"], reading.get("parked", False), reading.get("docked", False)),
                                 ("m101", False, False), (bid, reading))
            self.assertIn(bid, changed, "a phone that holds the board from before is told")

    def test_a_card_that_already_hangs_in_deferred_is_brought_back_by_asking_again(self):
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        self.shelve("m103", "deferred")   # the person put it away after it hung: it stood apart
        self.assertEqual(self.parent("m103"), "m101")
        links, nests = self.links("m103"), len(self.rows("nest"))
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said), (200, {"ok": True, "id": "m103", "nested": True, "under": "m101",
                                                "apart": False, "doing": True, "wasIn": "deferred"}))
        self.assertIsNone(S._section_of(self.card("m103")))
        self.assertEqual(self.links("m103"), links, "the join is the one it had")
        self.assertEqual(len(self.rows("nest")), nests, "no second nest row")
        self.assertEqual([r["agent"] for r in self.rows("keep")], ["opus"], "the agent's move is on record all the same")
        before = self.board()
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["unchanged"], "doing" in said), (200, True, False), said)
        self.assertEqual(self.board(), before, "and asked again it changes nothing")

    def test_a_card_moved_under_another_card_in_doing_comes_back_too(self):
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        self.shelve("m103", "docked")
        status, said = self.nest("m103", "m104")
        self.assertEqual((status, said["moved"], said["from"], said["doing"], said["wasIn"]),
                         (200, True, "m101", True, "docked"), said)
        self.assertEqual(self.parent("m103"), "m104")
        self.assertIsNone(S._section_of(self.card("m103")))

    def test_a_move_the_agent_held_for_the_claims_end_is_let_go_as_doing_lets_it_go(self):
        self.shelve("m103", "docked")
        self.card("m103")["move_after"] = {"to": "docked", "ts": 1.0}
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        self.assertNotIn("move_after", self.card("m103"))
        self.assertIsNone(S._section_of(self.card("m103")))

    def test_a_card_in_doing_stays_in_doing_and_its_answer_is_as_it_was(self):
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said), (200, {"ok": True, "id": "m103", "nested": True, "under": "m101",
                                                "moved": False, "from": None, "apart": False}))
        self.assertEqual(self.rows("unpark") + self.rows("undock"), [])

    def apart(self, parent_section, own):
        """A card in one section hung under a card in another that is not Doing."""
        if parent_section == "done":
            self.done("m101")
        else:
            self.shelve("m101", parent_section)
        self.shelve("m103", own)
        status, said = self.nest("m103", "m101")
        self.assertEqual((status, said["apart"], "doing" in said), (200, True, False), said)
        self.assertEqual(S._section_of(self.card("m103")), own, "the card stays where it is")
        self.assertEqual(self.parent("m103"), "m101", "the join is kept, as a question card's is")
        self.assertEqual(self.rows("unpark") + self.rows("undock"), [])

    def test_a_deferred_card_under_a_docked_card_stands_apart(self):
        self.apart("docked", "deferred")

    def test_a_docked_card_under_a_deferred_card_stands_apart(self):
        self.apart("deferred", "docked")

    def test_a_deferred_card_under_a_card_in_done_stands_apart(self):
        self.apart("done", "deferred")

    def test_a_refusal_leaves_a_card_out_of_doing_where_it_is(self):
        self.shelve("m103", "docked")
        self.assertEqual(self.nest("m104", "m103")[0], 200)   # a card hangs under it, apart
        self.refuses(409, "has cards hung under it", "m103", "m101")
        self.assertEqual(S._section_of(self.card("m103")), "docked")
        self.shelve("m111", "deferred")
        self.refuses(400, "cannot hang under itself", "m111", "m111")
        self.refuses(409, "not facilitator", "m111", "m105")
        self.assertEqual(self.nest("m101", "m102")[0], 200)   # m101 hangs under m102
        self.refuses(409, "itself hangs under", "m111", "m101")
        self.assertEqual(S._section_of(self.card("m111")), "deferred")

    def test_a_card_in_done_is_refused_and_stays_in_done(self):
        self.done("m103")
        self.refuses(409, "is in Done", "m103", "m101")
        self.assertTrue(self.card("m103")["done"])

    def test_unnest_moves_no_card(self):
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        self.shelve("m103", "deferred")
        self.assertEqual(self.unnest("m103")[0], 200)
        self.assertEqual(S._section_of(self.card("m103")), "deferred")

    def test_a_question_cards_reply_that_asks_moves_nothing(self):
        self.shelve("m102", "deferred")
        self.question("m102", "Move invoices")
        self.assertEqual(self.parent("m102"), "m101")
        self.assertEqual(S._section_of(self.card("m102")), "deferred", "a reply leaves a card where the person put it")

    def test_an_agent_on_a_server_brings_its_own_lanes_card_back_too(self):
        self.shelve("m106", "deferred")
        status, said = self.nest("m106", "m105", caller=self.door)
        self.assertEqual((status, said["apart"], said["doing"], said["wasIn"]), (200, False, True, "deferred"), said)
        self.assertIsNone(S._section_of(self.card("m106")))
        self.assertEqual(self.parent("m106"), "m105")
        self.shelve("m107", "docked")
        self.shelve("m105", "docked")
        status, said = self.nest("m107", "m105", caller=self.door)
        self.assertEqual((status, said["apart"], "doing" in said), (200, True, False), said)
        self.assertEqual(S._section_of(self.card("m107")), "docked")


class Apart(Base):
    def test_a_parent_out_of_doing_stands_apart(self):
        self.assertEqual(self.mac("POST", "/dock", "box=m101&v=1")[0], 200)
        self.assertEqual(self.nest("m103", "m101")[1]["apart"], True)

    def test_the_join_of_a_hung_card_ends_in_done_as_a_question_cards_does(self):
        self.nest("m103", "m101")
        self.question("m102", "Move invoices")
        self.done("m103")
        self.done("m102")
        for bid in ("m103", "m102"):
            self.assertIsNone(self.parent(bid))
            self.assertTrue(all("asked" not in l for l in self.links(bid)), bid)


class Question(Base):
    def test_an_asks_for_reply_nests_as_it_did(self):
        self.question("m102", "Move invoices")
        link = self.links("m102")[0]
        self.assertEqual((link["to"], link["agent"], link["asked"] > 1e9), ("m101", "opus", True))
        self.assertEqual(self.card("m102")["state"], "yours")
        self.assertEqual(self.parent("m102"), "m101")
        self.assertEqual([(r["box"], r["to"]) for r in self.rows("ask")], [("m102", "m101")])
        self.assertEqual(self.rows("nest"), [], "a reply writes no nest row")

    def test_a_second_question_hangs_under_the_same_card_and_a_nest_joins_them(self):
        self.question("m102", "Move invoices")
        self.question("m103", "Move invoices")
        self.assertEqual(self.nest("m104", "m101")[0], 200)
        self.assertEqual([self.parent(b) for b in ("m102", "m103", "m104")], ["m101"] * 3)

    def test_a_question_card_is_moved_with_nest_and_its_waiting_state_stays(self):
        self.question("m102", "Move invoices")
        status, said = self.nest("m102", "m104")
        self.assertEqual((status, said["from"]), (200, "m101"), said)
        self.assertEqual((self.card("m102")["state"], self.card("m102")["ball"]), ("yours", "you"))

    def test_a_reply_that_asks_after_a_nest_still_asks(self):
        self.nest("m103", "m101")
        self.question("m103", "Fourth card")
        self.assertEqual(self.parent("m103"), "m101", "the pages draw the first join a card holds")
        self.assertEqual(sum("asked" in l for l in self.links("m103")), 2)
        self.assertEqual(self.nest("m103", "m104")[1]["moved"], True)
        self.assertEqual(sum("asked" in l for l in self.links("m103")), 1)

    def test_the_same_call_with_an_operation_id_is_answered_once(self):
        op = "&op=nest-op-0001"
        first = self.nest("m103", "m101", op)
        rows = len(self.rows("nest"))
        again = self.nest("m103", "m101", op)
        self.assertEqual(again[0], 200)
        self.assertTrue(again[1].get("replayed"))
        self.assertEqual(len(self.rows("nest")), rows)
        self.assertEqual(first[0], 200)
        self.assertEqual(self.nest("m103", "m104", op)[0], 409, "an id reused for another call is refused")


class Server(Base):
    """demo is a project on the server lab; its agent's key is for demo's cards alone."""

    def test_the_gates_table_holds_both_routes(self):
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/nest")], "nest")
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/unnest")], "box")
        for path in ("/nest", "/unnest"):
            self.assertIn(path, operator_link.KNOWN_ROUTES)
            self.assertEqual(S.LANE_ROUTES[path], "box")
        self.assertNotIn(("GET", "/nest"), operator_link.AGENT_ROUTES)

    def test_a_demo_card_hangs_moves_and_comes_out_through_the_door(self):
        status, said = self.nest("m106", "m105", caller=self.door)
        self.assertEqual((status, said["ok"], said["under"], said["moved"]), (200, True, "m105", False), said)
        self.assertEqual(self.parent("m106"), "m105")
        status, said = self.nest("m106", "m107", caller=self.door)
        self.assertEqual((status, said["moved"], said["from"]), (200, True, "m105"), said)
        self.assertEqual(self.parent("m106"), "m107")
        status, said = self.unnest("m106", caller=self.door)
        self.assertEqual((status, said["from"]), (200, "m107"), said)
        self.assertIsNone(self.parent("m106"))

    def test_what_the_door_stores_is_what_the_mac_stores(self):
        self.nest("m106", "m105", caller=self.door)
        self.nest("m103", "m101")
        door, mac = self.links("m106")[0], self.links("m103")[0]
        self.assertEqual(sorted(door), sorted(mac))
        with S._lock:
            phone = {c["id"]: c for c in json.loads(S._phone_state(None, []))["boxes"]}
        self.assertEqual(phone["m106"]["asks"]["to"], "m105")

    def test_the_refusals_are_the_same_through_the_door(self):
        self.refuses(400, "cannot hang under itself", "m106", "m106", caller=self.door)
        self.assertEqual(self.nest("m106", "m105", caller=self.door)[0], 200)
        self.refuses(409, "itself hangs under", "m107", "m106", caller=self.door)
        self.refuses(409, "would make a loop", "m105", "m106", caller=self.door)
        self.done("m107")
        self.refuses(409, "is in Done", "m107", "m105", caller=self.door)

    def test_a_card_that_is_not_the_lanes_is_refused_in_either_place(self):
        self.bin("m110")
        others = ("m101", "m103", "m108", "m109", "m110", "nope")
        for other in others:
            for bid, under in (("m106", other), (other, "m106"), (other, other if other != "nope" else "m101")):
                with self.subTest(box=bid, under=under):
                    before = self.board()
                    status, said = self.door("POST", "/nest", f"box={bid}&under={under}&agent=opus")
                    self.assertEqual((status, said), (403, {"error": "this key is for another project"}))
                    self.assertEqual(self.board(), before)
        for other in others:
            with self.subTest(unnest=other):
                before = self.board()
                self.assertEqual(self.unnest(other, caller=self.door)[0], 403)
                self.assertEqual(self.board(), before)

    def test_a_call_that_names_a_card_twice_or_none_is_refused(self):
        before = self.board()
        for query in ("box=m106&box=m105&under=m107", "box=m106&under=m105&under=m107", "under=m105", "box=m106",
                      "box=m105&under=m101&under=m107"):
            self.assertEqual(self.door("POST", "/nest", query + "&agent=opus")[0], 403, query)
        for query in ("", "box=m106&box=m105", "box=m101&box=m105"):
            self.assertEqual(self.door("POST", "/unnest", query + "&agent=opus")[0], 403, query)
        self.assertEqual(self.board(), before)

    def test_the_route_itself_is_a_second_wall(self):
        before = self.board()
        for bid, under in (("m103", "m101"), ("m106", "m101"), ("m101", "m106"), ("m106", "m108"), ("m108", "m106")):
            status, said = self.behind("POST", "/nest", f"box={bid}&under={under}&agent=opus")
            self.assertEqual((status, said), (403, {"error": "this key is for another project"}), (bid, under))
        for bid in ("m101", "m108", "m109", "nope"):
            self.assertEqual(self.behind("POST", "/unnest", f"box={bid}&agent=opus")[0], 403, bid)
        self.assertEqual(self.board(), before)
        self.assertEqual(self.behind("POST", "/nest", "box=m106&under=m105&agent=opus")[0], 200)
        self.assertEqual(self.behind("POST", "/unnest", "box=m106&agent=opus")[0], 200)

    def test_the_gate_reads_the_lane_from_both_cards_of_a_nest(self):
        # a Mac card named in under= while the box is demo's, and the other way round, never reach the route
        self.nest("m103", "m101")
        before = self.board()
        for bid, under in (("m106", "m101"), ("m101", "m106"), ("m106", "m109"), ("m106", "m108")):
            self.assertEqual(self.door("POST", "/nest", f"box={bid}&under={under}&agent=opus")[0], 403, (bid, under))
        self.assertEqual(self.board(), before)

    def test_the_mac_hangs_cards_of_every_lane_but_not_across_them(self):
        self.assertEqual(self.nest("m103", "m101")[0], 200)
        self.assertEqual(self.nest("m106", "m105")[0], 200)
        self.assertEqual(self.nest("m108", "m105")[0], 409)
        self.assertEqual(self.nest("m108", "m109")[0], 409)

    def test_the_door_still_refuses_the_other_routes_it_did_not_have(self):
        for method, path in (("GET", "/nest"), ("POST", "/nested"), ("POST", "/nest/move")):
            before = self.board()
            self.assertEqual(self.door(method, path, "box=m106&under=m105")[0], 403, (method, path))
            self.assertEqual(self.board(), before)


if __name__ == "__main__":
    unittest.main()
