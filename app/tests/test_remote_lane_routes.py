"""What an agent on a server can do through the agent door, with the real gate
(operator_link.RemoteGate) in front of the board's real routes: the board's
state in a temporary folder, project demo on the server "lab" beside two more
projects of other lanes (notes, on the same server, and crops, on the server
"farm") and the Mac's own, and demo's own key. That is the production wiring
(server.py, where the gate wraps the application) without the network;
test_remote_gate.py has the gate alone, in front of stand-in routes.

  done     /done, /dock and /close work on a demo card as on the Mac: the card
           goes to Done or Docked and comes back, and /close ends it in Done, or
           removes an empty one; on a card held green they answer pending, in
           the Mac's own words, and make the move when the green ends
  props    /props sets, reads and clears a demo card's branch and status
  thread   /thread answers a demo card's messages, oldest first, the last
           n of them
  links    /link and /unlink join and part two demo cards, and /links and
           /links/all read them back both ways; a link the Mac made by id
           between a Mac card, or a card of another project, and a demo card
           shows on neither of demo's readings, and stays on the Mac's
  search   /search runs on demo's cards alone: with lane= naming demo or none
           it is handed demo, with one that names another lane, even beside
           demo, or with section=bin, it is 403, and a real index finds no
           word of another lane's card or of a card in the Bin by any mode;
           the Mac's own search is handed lane= and section= as it sent them
  uploads  a file the person attached to a demo card, as an /uploads/NAME line
           in a message waiting or answered, is served through the door with
           its bytes and headers when box= is that card; a name that card's
           messages do not hold (an agent's own words never count), a Mac
           card's file, another project's file and a file no card names are
           404, as a file that is not there; the Mac's own GET /uploads/NAME
           is unchanged
  nesting  /props and every card of /links/all say which card a card hangs
           under (parent), which cards hang under it (children) and whether it
           is pinned (pinnedTs), for the lane's cards alone: a join the Mac
           holds between a demo card and a card of another project, put there
           by hand, shows on the Mac's reading and on neither of demo's
  bin      /bin puts a demo card in the Bin when the person asks, /bin/restore
           brings back a demo card that is in the Bin, and GET /bin lists the
           demo cards in the Bin and no other project's; a card of another
           project, the Mac's, one missing or, for a restore, one not in the
           Bin is 403 and the board is left as it was; a card held green is 409
           and stays on the board; the Mac's own Bin is unchanged
  lanes    each of those on a Mac card, on a card of another project on the
           same server, on a card of another server's project, on a card in
           the Bin or on none is 403, and the board is left as it was; so is
           each route, reached with no gate in front, with a key for demo
  rules    a server's agent sets a rule that posts once with no latest time, and
           edits its own rules (/rule/edit, /schedule/edit), on its own
           project's cards only: a card of another project, a rule on another
           lane's card, and the second wall behind the gate are each refused and
           leave the board as it was
  refused  /history and /discard stay refused through the door, a
           demo card kept
  mac      the Mac's own calls to the same routes answer as they did, every
           lane's cards included

server.py is loaded, never run. No server is connected.

    python3 -B -m unittest tests/test_remote_lane_routes.py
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
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
LOGS = Path(tempfile.mkdtemp(prefix="remote-lane-routes-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_remote_lane_routes", ROOT / "server.py")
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
        scope["facilitator.remote"] = remote   # what the gate adds to a call it lets through
    return scope


async def ask(app, method, path, query="", body=b"", headers=None, server=None, remote=None):
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        # as a real server does, say nothing more until the caller is gone: a file answer waits on this while it
        # streams (starlette 1.10 stops it at once on a disconnect)
        await asyncio.Event().wait()

    async def send(message):
        sent.append(message)

    await app(scope_of(method, path, query, headers, server, remote), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    ask.headers = {k.decode().lower(): v.decode() for m in sent if m["type"] == "http.response.start"
                   for k, v in m.get("headers") or []}   # the last answer's, for a test that reads a file's
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Lane(unittest.TestCase):
    CARDS = [
        {"id": "m101", "bucket": "meta", "title": "Where we write", "project": "facilitator"},
        {"id": "m102", "bucket": "meta", "title": "Mic check", "project": "facilitator"},
        {"id": "m105", "bucket": "meta", "title": "Demo work", "project": "demo"},
        {"id": "m106", "bucket": "meta", "title": "Sensor wiring", "project": "demo"},
        {"id": "m107", "bucket": "meta", "title": "Demo held", "project": "demo"},
        {"id": "m108", "bucket": "meta", "title": "Notes plan", "project": "notes"},
        {"id": "m109", "bucket": "meta", "title": "Crop rows", "project": "crops"},
        {"id": "m110", "bucket": "meta", "title": "Demo binned", "project": "demo"},
    ]

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="remote-lane-routes-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "lane routes", "items": self.CARDS}))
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
        # the production wiring: the gate in front of the board's own routes
        self.gate = operator_link.RemoteGate(self.app, S._RemoteBoard(), routes=self.app)

    def tearDown(self):
        self.hold.stop()
        self.paths.stop()
        if S._remote is not None:
            S._remote.stop()
            S._remote = None
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- callers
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

    def mac(self, method, path, query="", body=b""):
        """An agent on the Mac, on the board's own port."""
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, CURL))

    def page(self, method, path, query="", body=b""):
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    # -- helpers
    def said(self, box, text="Can you look at this?"):
        """The person writes on a card, which gives it content."""
        status, said = self.page("POST", "/send", f"box={box}", text)
        self.assertEqual(status, 200, said)

    def card(self, bid):
        return S._box(bid)

    def section(self, bid):
        with S._lock:
            return S._section_name(S._box(bid))

    def held(self, lane, bid):
        """The lane's agent holds the card: it is green, so an agent's move of it waits."""
        with S._lock:
            S._state["busy"][lane] = bid

    def board(self):
        """Everything a refused call must leave as it was."""
        with S._lock:
            kept = json.dumps({"boxes": S._state["boxes"], "bin": S._state.get("bin", []),
                               "busy": S._state["busy"]}, sort_keys=True, default=str)
        rows = S.TRANSCRIPT_PATH.read_text() if S.TRANSCRIPT_PATH.exists() else ""
        return kept, rows

    def bin(self, bid):
        self.assertEqual(self.page("POST", "/bin", f"box={bid}")[0], 200)
        self.assertIsNone(S._box(bid))

    def refused(self, method, path, query, body=b""):
        """The call through the door is 403, and the board is as it was."""
        before = self.board()
        status, said = self.door(method, path, query, body)
        self.assertEqual(status, 403, (method, path, query, said))
        self.assertEqual(self.board(), before, f"{method} {path}?{query} changed the board")

    OTHERS = ("m101", "m102", "m108", "m109", "nope")


class Done(Lane):
    def test_done_puts_a_demo_card_in_done_and_v0_brings_it_back(self):
        self.said("m105")
        status, said = self.door("POST", "/done", "box=m105&v=1&agent=claude")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertTrue(self.card("m105")["done"])
        self.assertEqual(self.section("m105"), "done")
        self.assertGreater(self.card("m105").get("done_ts", 0), 0)
        status, said = self.door("POST", "/done", "box=m105&v=0&agent=claude")
        self.assertEqual((status, said), (200, {"ok": True}))
        self.assertFalse(self.card("m105")["done"])
        self.assertEqual(self.section("m105"), "doing")

    def test_dock_puts_a_demo_card_in_docked_and_v0_brings_it_back(self):
        self.said("m105")
        status, said = self.door("POST", "/dock", "box=m105&v=1&agent=claude")
        self.assertEqual((status, said["ok"], said["docked"], said["done"]), (200, True, True, False))
        self.assertEqual(self.section("m105"), "docked")
        status, said = self.door("POST", "/dock", "box=m105&v=0&agent=claude")
        self.assertEqual((status, said["ok"], said["docked"]), (200, True, False))
        self.assertEqual(self.section("m105"), "doing")

    def test_close_ends_a_demo_card_in_done_and_removes_an_empty_one(self):
        self.said("m105")
        status, said = self.door("POST", "/close", "box=m105&agent=claude")
        self.assertEqual((status, said), (200, {"ok": True, "action": "done"}))
        self.assertEqual(self.section("m105"), "done")
        # a card with nothing on it is removed, as on the Mac (_close_box)
        status, said = self.door("POST", "/close", "box=m106&agent=claude")
        self.assertEqual((status, said), (200, {"ok": True, "action": "deleted"}))
        self.assertIsNone(self.card("m106"))

    def test_a_demo_card_held_green_waits_for_its_move_as_a_mac_card_does(self):
        # the same card state on a Mac card and on a demo card, the same call: the same answer
        for lane, bid, ask in (("facilitator", "m101", self.mac), ("demo", "m107", self.door)):
            self.said(bid)
            self.held(lane, bid)
        for path, query, pending in (("/done", "v=1", "done"), ("/dock", "v=1", "docked"), ("/close", "", "done")):
            with self.subTest(route=path):
                answers = []
                for bid, ask in (("m101", self.mac), ("m107", self.door)):
                    status, said = ask("POST", path, f"box={bid}&agent=claude&" + query)
                    self.assertEqual(status, 200, said)
                    self.assertEqual(said["pending"], pending)
                    self.assertFalse(self.card(bid)["done"] or self.card(bid).get("docked"))
                    self.assertEqual(self.card(bid)["move_after"]["to"], "close" if path == "/close" else pending)
                    answers.append({k: v for k, v in said.items() if k not in ("rev", "doneTs", "dockedTs", "parkedTs")})
                self.assertEqual(answers[0], answers[1])

    def test_the_held_move_is_made_when_the_green_ends(self):
        self.said("m107")
        self.held("demo", "m107")
        self.assertEqual(self.door("POST", "/done", "box=m107&agent=claude&v=1")[1]["pending"], "done")
        with S._lock:
            S._state["busy"]["demo"] = None
            S._move_after(self.card("m107"))
            S._save()
        self.assertEqual(self.section("m107"), "done")

    def test_the_move_back_to_doing_still_works(self):
        self.said("m105")
        self.assertEqual(self.door("POST", "/done", "box=m105&v=1&agent=claude")[0], 200)
        status, said = self.door("POST", "/doing", "box=m105&agent=claude")
        self.assertEqual((status, said["ok"], said["doing"]), (200, True, True))
        self.assertEqual(self.section("m105"), "doing")

    def test_a_card_that_is_not_the_lanes_is_refused_and_left_as_it_is(self):
        for bid in self.OTHERS:
            for path, query in (("/done", "v=1"), ("/done", "v=0"), ("/dock", "v=1"), ("/dock", "v=0"), ("/close", "")):
                with self.subTest(card=bid, route=path, query=query):
                    self.said("m101")
                    self.refused("POST", path, f"box={bid}&agent=claude&{query}")
        # no card and two cards
        self.refused("POST", "/done", "v=1")
        self.refused("POST", "/dock", "box=m105&box=m101&v=1")
        self.refused("POST", "/close", "box=m101&box=m105")

    def test_a_card_in_the_bin_is_refused(self):
        self.bin("m110")
        for path, query in (("/done", "v=1"), ("/dock", "v=1"), ("/close", "")):
            with self.subTest(route=path):
                self.refused("POST", path, f"box=m110&agent=claude&{query}")

    def test_the_mac_files_every_lanes_cards_as_before(self):
        self.said("m101")
        self.said("m105")
        self.assertEqual(self.mac("POST", "/done", "box=m101&v=1")[0], 200)
        self.assertEqual(self.section("m101"), "done")
        self.assertEqual(self.mac("POST", "/dock", "box=m105&v=1")[0], 200)
        self.assertEqual(self.section("m105"), "docked")
        self.assertEqual(self.page("POST", "/close", "box=m105")[0], 200)
        self.assertEqual(self.section("m105"), "done")


class Props(Lane):
    def test_a_demo_cards_branch_and_status_are_set_and_read_back(self):
        status, said = self.door("POST", "/props", "box=m105&branch=v0%2Fm9-demo&status=building&agent=claude")
        self.assertEqual((status, said["ok"], said["saved"]), (200, True, True))
        status, said = self.door("GET", "/props", "box=m105")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["id"], said["project"], said["title"], said["section"]),
                         ("m105", "demo", "Demo work", "doing"))
        self.assertEqual((said["branch"]["value"], said["branch"]["agent"]), ("v0/m9-demo", "claude"))
        self.assertEqual((said["status"]["value"], said["status"]["agent"]), ("building", "claude"))
        # the same words on the Mac's reading, and on the card as kept
        self.assertEqual(self.mac("GET", "/props", "box=m105")[1]["status"]["value"], "building")
        self.assertEqual(self.card("m105")["branch"]["value"], "v0/m9-demo")
        # the same value again changes nothing; an empty one clears
        self.assertFalse(self.door("POST", "/props", "box=m105&status=building&agent=claude")[1]["saved"])
        status, said = self.door("POST", "/props", "box=m105&branch=&status=&agent=claude")
        self.assertEqual((status, said["saved"], said["branch"], said["status"]), (200, True, None, None))
        self.assertNotIn("branch", self.card("m105"))
        self.assertEqual(self.door("GET", "/props", "box=m105")[1]["branch"], None)

    def test_the_boards_own_limits_still_answer_through_the_door(self):
        self.assertEqual(self.door("POST", "/props", "box=m105&status=" + "x" * 201)[0], 400)
        self.assertEqual(self.door("POST", "/props", "box=m105&status=two%0Alines")[0], 400)
        self.assertEqual(self.door("POST", "/props", "box=m105")[0], 400)
        self.assertNotIn("status", self.card("m105"))

    def test_a_server_never_makes_the_mac_run_git(self):
        # a branch set on a server's card is a word kept on the card; a rule on the card that waits
        # for it to be done reads no git here, though the lane has a folder to read, as one on a Mac card does
        later = time.strftime("%Y-%m-%dT%H:%M", time.localtime(time.time() + 30 * 86400))
        self.assertEqual(self.door("POST", "/props", "box=m105&branch=v0%2Fm9-demo&agent=claude")[0], 200)
        for ask, bid in ((self.door, "m105"), (self.mac, "m101")):
            status, said = ask("POST", "/rule", f"box={bid}&agent=claude",
                               json.dumps({"text": "tell me", "on": "card.done", "card": bid, "latest": later}))
            self.assertEqual(status, 200, said)
        folders = {"demo": "/home/you/demo", "facilitator": "/Users/you/facilitator"}
        with S._lock, mock.patch.object(S, "_lane_pwds", return_value=folders):
            self.assertEqual(list(S._git_watched()), ["facilitator"])

    def test_a_card_that_is_not_the_lanes_is_refused_and_left_as_it_is(self):
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                self.refused("POST", "/props", f"box={bid}&branch=x&status=y&agent=claude")
                self.refused("GET", "/props", f"box={bid}")
        self.refused("GET", "/props", "")
        self.refused("POST", "/props", "box=m105&box=m101&status=y")

    def test_a_card_in_the_bin_is_refused(self):
        self.bin("m110")
        self.refused("POST", "/props", "box=m110&status=y&agent=claude")
        self.refused("GET", "/props", "box=m110")

    def test_the_mac_reads_and_sets_every_lanes_cards_as_before(self):
        self.assertEqual(self.mac("POST", "/props", "box=m101&status=mine&agent=claude")[1]["saved"], True)
        self.assertEqual(self.mac("GET", "/props", "box=m105")[0], 200)
        self.assertEqual(self.mac("POST", "/props", "box=m108&status=theirs&agent=claude")[1]["saved"], True)


class Nesting(Lane):
    """What /props and /links/all say of a card's nesting and pin."""
    FIELDS = ("parent", "children", "pinnedTs")

    def hang(self, child, parent, ask=None):
        """One card hung under another, by the agent route, through the door unless asked otherwise."""
        status, said = (ask or self.door)("POST", "/nest", f"box={child}&under={parent}&agent=claude")
        self.assertEqual(status, 200, said)

    def hang_by_hand(self, child, parent):
        """What a Mac with nesting across projects would hold: the join, put on the card as it keeps one."""
        with S._lock:
            card = S._box(child)
            S._add_link(card, parent, "claude", time.time())
            self.assertTrue(S._ask_link(card, parent, time.time(), "claude", log=False))
            S._save()

    def test_a_demo_cards_nesting_and_pin_are_read_through_the_door(self):
        self.hang("m106", "m105")
        self.assertEqual(self.page("POST", "/pin", "box=m105&v=1")[0], 200)
        status, said = self.door("GET", "/props", "box=m105")
        self.assertEqual(status, 200, said)
        self.assertEqual(list(said)[-3:], list(self.FIELDS))
        self.assertIsNone(said["parent"])
        self.assertEqual(said["children"], [{"id": "m106", "title": "Sensor wiring", "section": "doing"}])
        self.assertGreater(said["pinnedTs"], 0)
        status, said = self.door("GET", "/props", "box=m106")
        self.assertEqual(said["parent"], {"id": "m105", "title": "Demo work", "section": "doing"})
        self.assertEqual((said["children"], said["pinnedTs"]), ([], 0))
        # the same reading on the Mac's, which holds the same two cards
        self.assertEqual(self.mac("GET", "/props", "box=m106")[1], said)
        # /links/all carries the same three fields as /props for each of its cards
        status, every = self.door("GET", "/links/all")
        self.assertEqual(status, 200, every)
        self.assertEqual([c["id"] for c in every["cards"]], ["m105", "m106"])
        for card in every["cards"]:
            self.assertEqual(card, self.door("GET", "/props", f"box={card['id']}")[1])
        self.assertEqual(every["cards"][0]["children"], [{"id": "m106", "title": "Sensor wiring", "section": "doing"}])

    def test_a_join_across_projects_is_the_macs_alone_and_shows_on_none_of_demos_readings(self):
        # a demo card under a Mac card, and a Mac card and another project's card under a demo card, by hand
        self.hang("m106", "m105")
        self.hang_by_hand("m107", "m101")
        self.hang_by_hand("m102", "m105")
        self.hang_by_hand("m108", "m105")
        door = self.door("GET", "/props", "box=m105")[1]
        self.assertEqual([c["id"] for c in door["children"]], ["m106"], "the lane's own cards alone")
        mac = self.mac("GET", "/props", "box=m105")[1]
        self.assertEqual([c["id"] for c in mac["children"]], ["m102", "m106", "m108"], "the Mac reads them all, in board order")
        self.assertIsNone(self.door("GET", "/props", "box=m107")[1]["parent"], "its parent is another project's")
        self.assertEqual(self.mac("GET", "/props", "box=m107")[1]["parent"]["id"], "m101")
        every = self.door("GET", "/links/all")[1]
        for card in every["cards"]:
            self.assertEqual(card, self.door("GET", "/props", f"box={card['id']}")[1])
        self.assertNotIn("Where we write", json.dumps([door, every, self.door("GET", "/props", "box=m107")[1]]))
        for title in ("Mic check", "Notes plan"):
            self.assertNotIn(title, json.dumps([door, every]))
        # with no gate in front of the routes the same, for the key's lane
        self.assertEqual(self.behind("GET", "/props", "box=m105")[1], door)
        self.assertEqual(self.behind("GET", "/links/all")[1]["cards"], every["cards"])

    def test_a_card_that_is_not_the_lanes_is_still_not_read(self):
        for bid in self.OTHERS:
            self.refused("GET", "/props", f"box={bid}")

    def test_a_card_in_done_hangs_under_none_and_a_binned_one_is_on_no_list(self):
        self.said("m106")
        self.hang("m106", "m105")
        self.assertEqual(self.door("POST", "/done", "box=m106&v=1&agent=claude")[0], 200)
        self.assertIsNone(self.door("GET", "/props", "box=m106")[1]["parent"])
        self.assertEqual(self.door("GET", "/props", "box=m105")[1]["children"], [])
        self.assertEqual(self.door("POST", "/done", "box=m106&v=0&agent=claude")[0], 200)
        self.hang("m106", "m105")
        self.bin("m106")
        self.assertEqual(self.door("GET", "/props", "box=m105")[1]["children"], [])

    def test_a_board_saved_before_nesting_reads_no_parent_no_children_and_no_pin(self):
        status, said = self.door("GET", "/props", "box=m105")
        self.assertEqual((status, said["parent"], said["children"], said["pinnedTs"]), (200, None, [], 0))
        self.assertNotIn("links", self.card("m105"))
        self.assertEqual(self.door("GET", "/links/all")[1]["cards"], [])


class Thread(Lane):
    def test_a_demo_cards_messages_come_back_oldest_first(self):
        self.said("m105", "Please check the sensor wiring.")
        status, said = self.door("POST", "/reply", "box=m105&agent=claude", "The wiring is fine.")
        self.assertEqual(status, 200, said)
        status, said = self.door("GET", "/thread", "box=m105")
        self.assertEqual(status, 200, said)
        rows = said["messages"]
        self.assertEqual([r["kind"] for r in rows], ["user", "agent"])
        self.assertEqual([r["text"] for r in rows], ["Please check the sensor wiring.", "The wiring is fine."])
        self.assertLessEqual(rows[0]["ts"], rows[1]["ts"])
        # the same rows as the Mac reads
        self.assertEqual(self.mac("GET", "/thread", "box=m105")[1], said)

    def test_n_asks_for_the_last_few_and_none_means_the_last_sixty(self):
        for n in range(3):
            self.said("m105", f"message {n}")
        rows = self.door("GET", "/thread", "box=m105&n=2")[1]["messages"]
        self.assertEqual([r["text"] for r in rows], ["message 1", "message 2"])
        self.assertEqual(len(self.door("GET", "/thread", "box=m105")[1]["messages"]), 3)
        self.assertEqual(self.door("GET", "/thread", "box=m105&n=x")[0], 400)

    def test_a_card_with_no_messages_answers_none(self):
        self.assertEqual(self.door("GET", "/thread", "box=m106"), (200, {"messages": []}))

    def test_the_rows_of_other_cards_never_come_back(self):
        self.said("m101", "mac secret")
        self.said("m108", "notes secret")
        self.said("m105", "demo words")
        rows = self.door("GET", "/thread", "box=m105")[1]["messages"]
        self.assertEqual([r["text"] for r in rows], ["demo words"])
        self.assertNotIn("secret", json.dumps(rows))

    def test_a_card_that_is_not_the_lanes_is_refused(self):
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                self.said("m101", "mac words")
                self.refused("GET", "/thread", f"box={bid}")
        self.refused("GET", "/thread", "")
        self.refused("GET", "/thread", "box=m105&box=m101")

    def test_a_card_in_the_bin_is_refused(self):
        self.said("m110", "binned words")
        self.bin("m110")
        self.refused("GET", "/thread", "box=m110")

    def test_the_mac_reads_every_lanes_cards_as_before(self):
        self.said("m101", "mac words")
        self.said("m108", "notes words")
        self.assertEqual([r["text"] for r in self.mac("GET", "/thread", "box=m101")[1]["messages"]], ["mac words"])
        self.assertEqual([r["text"] for r in self.mac("GET", "/thread", "box=m108")[1]["messages"]], ["notes words"])
        self.assertEqual(self.page("GET", "/thread", "box=m101")[0], 200)


def link_of(rows, bid):
    return [row for row in rows if row["id"] == bid]


class Links(Lane):
    def link(self, ask, src, dst, path="/link"):
        return ask("POST", path, f"from={src}&to={dst}&agent=claude")

    def test_two_demo_cards_are_linked_and_read_both_ways(self):
        status, said = self.link(self.door, "m105", "m106")
        self.assertEqual((status, said["ok"], said["added"], said["from"], said["to"]), (200, True, True, "m105", "m106"))
        # the same link again is the one already kept
        self.assertEqual(self.link(self.door, "m105", "m106")[1]["added"], False)
        status, said = self.door("GET", "/links", "box=m105")
        self.assertEqual(status, 200, said)
        self.assertEqual([(r["id"], r["title"], r["project"], r["section"], r["agent"]) for r in said["links"]],
                         [("m106", "Sensor wiring", "demo", "doing", "claude")])
        self.assertEqual(said["backlinks"], [])
        status, said = self.door("GET", "/links", "box=m106")
        self.assertEqual((status, [r["id"] for r in said["backlinks"]], said["links"]), (200, ["m105"], []))
        # the same reading as the Mac's, for a lane whose links are all its own
        self.assertEqual(self.door("GET", "/links", "box=m105")[1], self.mac("GET", "/links", "box=m105")[1])
        status, said = self.door("GET", "/links/all")
        self.assertEqual(status, 200, said)
        self.assertEqual([(l["from"], l["to"]) for l in said["links"]], [("m105", "m106")])
        self.assertEqual([c["id"] for c in said["cards"]], ["m105", "m106"])
        self.assertEqual(said, {**self.mac("GET", "/links/all")[1], "now": said["now"]})

    def test_a_link_is_taken_away_and_one_that_is_not_there_is_already_gone(self):
        self.link(self.door, "m105", "m106")
        status, said = self.link(self.door, "m105", "m106", "/unlink")
        self.assertEqual((status, said), (200, {"ok": True, "removed": True}))
        self.assertEqual(self.door("GET", "/links", "box=m105")[1]["links"], [])
        self.assertEqual(self.link(self.door, "m105", "m106", "/unlink")[1], {"ok": True, "removed": False})
        self.assertEqual(self.door("GET", "/links/all")[1]["links"], [])

    def test_the_boards_own_refusals_still_answer_through_the_door(self):
        self.assertEqual(self.link(self.door, "m105", "m105")[0], 400)
        self.assertEqual(self.door("POST", "/link", "from=m105&agent=claude")[0], 403)   # the gate: both cards named
        self.assertEqual(self.behind("POST", "/link", "from=m105")[0], 400)
        self.assertEqual(self.behind("POST", "/unlink", "to=m105")[0], 400)

    def test_what_the_mac_linked_to_a_demo_card_by_id_is_hidden_from_the_server(self):
        self.link(self.door, "m105", "m106")
        # from the Mac's cards, and from another project of the same server, in both directions
        for bid in ("m101", "m108"):
            self.assertEqual(self.link(self.mac, bid, "m105")[0], 200)
            self.assertEqual(self.link(self.mac, "m105", bid)[0], 200)
        # an agent of another server's project links its own cards, which the Mac's reading shows
        self.assertEqual(self.link(self.mac, "m109", "m105")[0], 200)
        shown = self.door("GET", "/links", "box=m105")[1]
        self.assertEqual([r["id"] for r in shown["links"]], ["m106"])
        self.assertEqual(shown["backlinks"], [])
        self.assertEqual([r["id"] for r in self.door("GET", "/links", "box=m106")[1]["backlinks"]], ["m105"])
        every = self.door("GET", "/links/all")[1]
        self.assertEqual([(l["from"], l["to"]) for l in every["links"]], [("m105", "m106")])
        self.assertEqual([c["id"] for c in every["cards"]], ["m105", "m106"])
        for title in ("Where we write", "Notes plan", "Crop rows", "m101", "m108", "m109"):
            self.assertNotIn(title, json.dumps([shown, every, self.door("GET", "/links", "box=m106")[1]]))
        # all of it is still there on the Mac's own readings
        mac = self.mac("GET", "/links", "box=m105")[1]
        self.assertEqual(sorted(r["id"] for r in mac["links"]), ["m101", "m106", "m108"])
        self.assertEqual(sorted(r["id"] for r in mac["backlinks"]), ["m101", "m108", "m109"])
        self.assertEqual(len(self.mac("GET", "/links/all")[1]["links"]), 6)
        self.assertEqual({c["id"] for c in self.mac("GET", "/links/all")[1]["cards"]},
                         {"m101", "m105", "m106", "m108", "m109"})

    def test_a_link_naming_a_card_that_is_not_the_lanes_is_refused_and_nothing_is_kept(self):
        # a link the Mac made to the demo card stays when the server asks to take it away
        self.assertEqual(self.link(self.mac, "m101", "m105")[0], 200)
        for bid in self.OTHERS:
            for path in ("/link", "/unlink"):
                with self.subTest(card=bid, route=path):
                    self.refused("POST", path, f"from=m105&to={bid}&agent=claude")
                    self.refused("POST", path, f"from={bid}&to=m105&agent=claude")
                    self.refused("POST", path, f"from={bid}&to={bid}")
        for path in ("/link", "/unlink"):
            self.refused("POST", path, "from=m105&to=m106&to=m101")
            self.refused("POST", path, "from=m105&from=m101&to=m106")
            self.refused("POST", path, "from=m105")
            self.refused("POST", path, "to=m105")
            self.refused("POST", path, "")
        self.assertEqual([r["id"] for r in self.mac("GET", "/links", "box=m105")[1]["backlinks"]], ["m101"])
        self.assertEqual(self.door("GET", "/links", "box=m105")[1]["backlinks"], [])

    def test_a_card_that_is_not_the_lanes_is_not_read(self):
        self.assertEqual(self.link(self.mac, "m101", "m108")[0], 200)
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                self.refused("GET", "/links", f"box={bid}")
        self.refused("GET", "/links", "")
        self.refused("GET", "/links", "box=m105&box=m101")

    def test_a_card_in_the_bin_is_refused(self):
        self.bin("m110")
        self.refused("POST", "/link", "from=m105&to=m110&agent=claude")
        self.refused("POST", "/link", "from=m110&to=m105&agent=claude")
        self.refused("POST", "/unlink", "from=m105&to=m110")
        self.refused("GET", "/links", "box=m110")

    def test_the_routes_refuse_a_card_that_is_not_the_lanes_with_no_gate_in_front(self):
        # the second wall: the routes themselves, handed demo's lane, answer 403 and keep nothing
        self.assertEqual(self.link(self.mac, "m101", "m105")[0], 200)
        self.assertEqual(self.link(self.mac, "m108", "m105")[0], 200)
        before = self.board()
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                for path in ("/link", "/unlink"):
                    self.assertEqual(self.behind("POST", path, f"from=m105&to={bid}")[0], 403)
                    self.assertEqual(self.behind("POST", path, f"from={bid}&to=m105")[0], 403)
                self.assertEqual(self.behind("GET", "/links", f"box={bid}")[0], 403)
        self.assertEqual(self.behind("GET", "/links", "")[0], 403)
        self.assertEqual(self.board(), before)
        # the same calls on demo's own cards answer as through the gate, and hide the others'
        self.assertEqual(self.behind("POST", "/link", "from=m105&to=m106")[0], 200)
        shown = self.behind("GET", "/links", "box=m105")[1]
        self.assertEqual(([r["id"] for r in shown["links"]], shown["backlinks"]), (["m106"], []))
        every = self.behind("GET", "/links/all")[1]
        self.assertEqual([(l["from"], l["to"]) for l in every["links"]], [("m105", "m106")])
        self.assertEqual(self.behind("POST", "/unlink", "from=m105&to=m106")[1]["removed"], True)

    def test_the_mac_links_and_reads_every_lanes_cards_as_before(self):
        self.assertEqual(self.link(self.mac, "m101", "m108")[0], 200)
        self.assertEqual(self.link(self.mac, "m105", "m109")[0], 200)
        self.assertEqual([r["id"] for r in self.mac("GET", "/links", "box=m101")[1]["links"]], ["m108"])
        self.assertEqual([r["id"] for r in self.mac("GET", "/links", "box=m109")[1]["backlinks"]], ["m105"])
        every = self.page("GET", "/links/all")[1]
        self.assertEqual(sorted((l["from"], l["to"]) for l in every["links"]), [("m101", "m108"), ("m105", "m109")])
        self.assertEqual(self.link(self.mac, "m101", "m108", "/unlink")[1]["removed"], True)
        self.assertEqual(self.mac("GET", "/links", "box=nope")[0], 400)


class Bin(Lane):
    """The Bin, for an agent on a server: its lane's cards alone, when the person asks."""
    MINE = ("m105", "m106", "m107", "m110")

    def in_bin(self):
        with S._lock:
            return [e["card"]["id"] for e in S._bin_entries()]

    def test_a_demo_card_goes_in_the_bin_and_the_lane_lists_it_and_brings_it_back(self):
        self.said("m105", "a message that stays queued")
        order = [b["id"] for b in S._state["boxes"]]
        status, said = self.door("POST", "/bin", "box=m105&agent=claude")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["box"]), (True, "m105"))
        self.assertIsNone(self.card("m105"))
        self.assertEqual(self.in_bin(), ["m105"])
        status, listed = self.door("GET", "/bin")
        self.assertEqual(status, 200, listed)
        self.assertEqual([(c["id"], c["title"], c["project"], c["section"]) for c in listed["cards"]],
                         [("m105", "Demo work", "demo", "doing")])
        self.assertEqual(list(listed["cards"][0]), ["id", "title", "project", "section", "ts", "until"])
        self.assertEqual(listed["keepDays"], S.BIN_KEEP_DAYS)
        status, said = self.door("POST", "/bin/restore", "box=m105&agent=claude")
        self.assertEqual(status, 200, said)
        self.assertEqual([b["id"] for b in S._state["boxes"]], order, "back in its own place")
        self.assertEqual(self.in_bin(), [])
        self.assertEqual(self.door("GET", "/bin")[1]["cards"], [])
        self.assertEqual(self.card("m105")["pending"][0]["text"], "a message that stays queued")

    def test_the_lane_lists_its_own_cards_in_the_bin_and_the_mac_lists_them_all(self):
        for bid in ("m110", "m101", "m108", "m109", "m105"):
            self.bin(bid)
        shown = self.door("GET", "/bin")[1]
        self.assertEqual(sorted(c["id"] for c in shown["cards"]), ["m105", "m110"])
        self.assertEqual([c["id"] for c in shown["cards"]], ["m105", "m110"], "newest first")
        for title in ("Where we write", "Notes plan", "Crop rows"):
            self.assertNotIn(title, json.dumps(shown))
        # a query that names another project hands the route the key's lane all the same
        self.assertEqual(self.door("GET", "/bin", "project=notes&box=m108")[1], shown)
        self.assertEqual(self.behind("GET", "/bin")[1], shown)
        self.assertEqual(sorted(c["id"] for c in self.mac("GET", "/bin")[1]["cards"]),
                         ["m101", "m105", "m108", "m109", "m110"])

    def test_a_card_that_is_not_the_lanes_is_refused_and_left_as_it_is(self):
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                self.refused("POST", "/bin", f"box={bid}&agent=claude")
        self.refused("POST", "/bin", "")
        self.refused("POST", "/bin", "box=m105&box=m101")
        self.refused("POST", "/bin", "box=m101&box=m105")
        self.assertEqual(self.in_bin(), [])

    def test_a_restore_is_the_lanes_for_a_card_in_the_bin_of_the_lane_alone(self):
        for bid in ("m110", "m101", "m108", "m109"):
            self.bin(bid)
        for bid in ("m101", "m108", "m109", "nope"):
            with self.subTest(card=bid):
                self.refused("POST", "/bin/restore", f"box={bid}&agent=claude")
        # a card on the board is no card in the Bin, and one box named once
        for query in ("box=m105", "", "box=m110&box=m101", "box=m101&box=m110", "box=m110&box=m110"):
            with self.subTest(query=query):
                self.refused("POST", "/bin/restore", query)
        self.assertEqual(sorted(self.in_bin()), ["m101", "m108", "m109", "m110"], "the Bin is as it was")
        status, said = self.door("POST", "/bin/restore", "box=m110&agent=claude")
        self.assertEqual(status, 200, said)
        self.assertIsNotNone(self.card("m110"))
        self.assertEqual(sorted(self.in_bin()), ["m101", "m108", "m109"])

    def test_a_card_held_green_is_refused_with_409_and_stays_on_the_board(self):
        self.said("m107")
        self.held("demo", "m107")
        before = self.board()
        status, said = self.door("POST", "/bin", "box=m107&agent=claude")
        self.assertEqual(status, 409, said)
        self.assertEqual(said, {"error": S.GREEN_BIN_STAYS, "green": True})
        self.assertEqual(self.board(), before, "nothing changed")
        self.assertIsNotNone(self.card("m107"))
        # the same answer with no gate in front, which is the route's own
        self.assertEqual(self.behind("POST", "/bin", "box=m107")[0], 409)
        self.assertEqual(self.board(), before)
        # a live working flag holds a card as the lane's claim does
        with S._lock:
            S._state["busy"]["demo"] = None
            S._box("m106")["flag"] = True
            S._lane_heard["demo"] = S._lane_now()
        self.assertEqual(self.door("POST", "/bin", "box=m106&agent=claude")[0], 409)
        self.assertIsNotNone(self.card("m106"))
        # once the green ends the same bin goes
        with S._lock:
            S._box("m106")["flag"] = False
        self.assertEqual(self.door("POST", "/bin", "box=m106&agent=claude")[0], 200)
        self.assertEqual(self.door("POST", "/bin", "box=m107&agent=claude")[0], 200)
        self.assertEqual(sorted(self.in_bin()), ["m106", "m107"])

    def test_an_agents_bin_counts_as_its_lane_heard(self):
        with S._lock:
            S._lane_heard.pop("demo", None)
        self.assertEqual(self.door("POST", "/bin", "box=m105&agent=claude")[0], 200)
        self.assertIn("demo", S._lane_heard, "a call on LANE_ROUTES is the lane's agent heard")

    def test_the_person_bins_a_card_held_green_as_before(self):
        self.said("m107")
        self.held("demo", "m107")
        self.assertEqual(self.page("POST", "/bin", "box=m107")[0], 200)
        self.assertIsNone(self.card("m107"))

    def test_the_routes_refuse_a_card_that_is_not_the_lanes_with_no_gate_in_front(self):
        # the second wall: the routes themselves, handed demo's lane, answer 403 and keep nothing
        for bid in ("m101", "m108", "m109"):
            self.bin(bid)
        before = self.board()
        for bid in self.OTHERS:
            with self.subTest(card=bid):
                for path in ("/bin", "/bin/restore"):
                    self.assertEqual(self.behind("POST", path, f"box={bid}")[0], 403, (path, bid))
        self.assertEqual(self.behind("POST", "/bin/restore", "box=m105")[0], 403,
                         "a lane's own card on the board is no card in the Bin")
        self.assertEqual(self.behind("POST", "/bin", "")[0], 403)
        self.assertEqual(self.board(), before)
        self.assertEqual(sorted(c["id"] for c in self.behind("GET", "/bin")[1]["cards"]), [])
        self.assertEqual(self.behind("POST", "/bin", "box=m105")[0], 200)
        self.assertEqual(self.behind("POST", "/bin/restore", "box=m105")[0], 200)

    def test_a_card_in_the_bin_is_deleted_for_good_by_the_page_alone(self):
        for bid in ("m105", "m101"):
            self.bin(bid)
        before = self.board()
        # through the door: no rule for it, so the gate refuses it, whatever card it names
        for bid in ("m105", "m101", "nope"):
            with self.subTest(card=bid):
                self.refused("POST", "/bin/delete", f"box={bid}&agent=claude")
        # past the gate, the route itself refuses an agent the door vouched for
        self.assertEqual(self.behind("POST", "/bin/delete", "box=m105")[0], 403)
        # and an agent on the Mac, on the board's own port
        self.assertEqual(self.mac("POST", "/bin/delete", "box=m105&agent=claude")[0], 403)
        self.assertEqual(self.mac("POST", "/bin/delete", "box=m101")[0], 403)
        self.assertEqual(self.board(), before, "the board is as it was after every refusal")
        self.assertEqual(sorted(self.in_bin()), ["m101", "m105"])
        status, said = self.page("POST", "/bin/delete", "box=m105")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["ok"], said["box"]), (True, "m105"))
        self.assertEqual(self.in_bin(), ["m101"])
        self.assertIsNone(self.card("m105"))
        self.assertEqual(self.page("POST", "/bin/restore", "box=m105")[0], 400, "it cannot come back")
        self.assertEqual(self.page("POST", "/bin/delete", "box=m105")[0], 400, "nor be deleted twice")
        self.assertEqual(self.page("POST", "/bin/delete", "box=m102")[0], 400, "a card on the board is no card in the Bin")
        self.assertIsNotNone(self.card("m102"))
        self.assertEqual(self.in_bin(), ["m101"])

    def test_the_mac_bins_lists_and_restores_every_lanes_cards_as_before(self):
        self.assertEqual(self.mac("POST", "/bin", "box=m101&agent=claude")[0], 200)
        self.assertEqual(self.mac("POST", "/bin", "box=m108&agent=claude")[0], 200)
        self.assertEqual(sorted(c["id"] for c in self.mac("GET", "/bin")[1]["cards"]), ["m101", "m108"])
        self.assertEqual(self.mac("POST", "/bin/restore", "box=m108&agent=claude")[0], 200)
        self.assertEqual(self.mac("POST", "/bin/restore", "box=m101")[0], 200)
        self.assertEqual(self.mac("POST", "/bin", "box=nope")[0], 400)
        self.assertEqual(self.in_bin(), [])


class Search(Lane):
    class Stub:
        """A search index that keeps what it was asked and finds nothing."""
        def __init__(self):
            self.asked = []

        def search(self, args):
            self.asked.append(dict(args))
            return 200, {"results": [], "total": 0}

        def status(self):
            return {"ready": True}

    def setUp(self):
        super().setUp()
        self.stub = self.Stub()
        patch = mock.patch.object(S, "_card_search", self.stub)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_search_through_the_door_runs_on_the_lane_alone(self):
        for query in ("q=wiring", "q=wiring&lane=demo", "q=wiring&lane=demo,demo", "q=wiring&lane=demo&lane=demo",
                      "q=wiring&lane=+demo+", "q=wiring&lane=", "q=wiring&lane=demo,", "q=wiring&section=done&mode=keyword"):
            with self.subTest(query=query):
                self.stub.asked.clear()
                status, said = self.door("GET", "/search", query)
                self.assertEqual((status, said), (200, {"results": [], "total": 0}))
                self.assertEqual(len(self.stub.asked), 1)
                asked = self.stub.asked[0]
                self.assertEqual(asked["lane"], ["demo"])
                self.assertEqual(asked["q"], ["wiring"])
                self.assertEqual({k: v for k, v in asked.items() if k not in ("lane", "q")},
                                 {"section": ["done"], "mode": ["keyword"]} if "section" in query else {})

    def test_a_lane_that_is_not_the_keys_is_refused_and_nothing_is_searched(self):
        for query in ("q=wiring&lane=facilitator", "q=wiring&lane=demo,facilitator", "q=wiring&lane=facilitator,demo",
                      "q=wiring&lane=demo&lane=notes", "q=wiring&lane=notes", "q=wiring&lane=crops",
                      "q=wiring&lane=DEMO", "q=wiring&lane=demo2", "lane=notes&lane=demo&lane=demo"):
            with self.subTest(query=query):
                status, said = self.door("GET", "/search", query)
                self.assertEqual((status, said), (403, {"error": "this key is for another project"}))
        self.assertEqual(self.stub.asked, [])

    def test_the_bin_is_refused_and_nothing_is_searched(self):
        for query in ("q=wiring&section=bin", "q=wiring&section=doing,bin", "q=wiring&section=done&section=+bin+",
                      "section=bin", "q=wiring&lane=demo&section=bin"):
            with self.subTest(query=query):
                status, said = self.door("GET", "/search", query)
                self.assertEqual((status, said), (403, {"error": "the Bin is searched on the Mac alone"}))
                self.assertEqual(self.behind("GET", "/search", query)[0], 403)
        self.assertEqual(self.stub.asked, [])

    def test_the_search_status_stays_refused(self):
        self.refused("GET", "/search/status", "")
        self.assertEqual(self.mac("GET", "/search/status")[0], 200)

    def test_the_routes_refuse_another_lane_with_no_gate_in_front(self):
        self.assertEqual(self.behind("GET", "/search", "q=wiring&lane=notes")[0], 403)
        self.assertEqual(self.behind("GET", "/search", "q=wiring&lane=demo,notes")[0], 403)
        self.assertEqual(self.stub.asked, [])
        self.assertEqual(self.behind("GET", "/search", "q=wiring&lane=demo")[0], 200)
        self.assertEqual(self.stub.asked[0]["lane"], ["demo"])

    def test_the_search_that_is_not_running_answers_as_it_did(self):
        with mock.patch.object(S, "_card_search", None):
            self.assertEqual(self.door("GET", "/search", "q=wiring")[0], 503)
            self.assertEqual(self.door("GET", "/search", "q=wiring&lane=notes")[0], 503)
            self.assertEqual(self.mac("GET", "/search", "q=wiring")[0], 503)

    def test_the_macs_own_search_is_handed_lane_as_it_sent_it(self):
        self.mac("GET", "/search", "q=wiring&lane=facilitator&lane=notes,demo&section=done")
        self.page("GET", "/search", "q=wiring")
        self.mac("GET", "/search", "q=wiring&section=bin")
        self.assertEqual(self.stub.asked, [{"q": ["wiring"], "lane": ["facilitator", "notes,demo"], "section": ["done"]},
                                           {"q": ["wiring"]}, {"q": ["wiring"], "section": ["bin"]}])
        self.assertEqual(self.mac("GET", "/search", "q=x&lane=crops")[0], 200)


class SearchIndex(Lane):
    """The real index, built from the board's cards, behind the same route."""

    def setUp(self):
        super().setUp()
        sys.path.insert(0, str(ROOT))
        self.addCleanup(sys.path.remove, str(ROOT))
        try:
            import card_search
        except ImportError:
            self.skipTest("card_search.py is not loadable here")
        for bid, words in (("m101", "calibration secret of the mac"), ("m105", "calibration of the demo sensor"),
                           ("m108", "calibration plan of the notes"), ("m109", "calibration of the crop rows")):
            self.said(bid, words)
        self.said("m110", "calibration of a demo card that went to the bin")
        self.bin("m110")
        index = card_search.Index(self.dir / "search-index.sqlite", S.TRANSCRIPT_PATH, S._search_cards,
                                  row_text=S._row_reply_full, is_boundary=S._is_reply_schema_boundary)
        index.open()
        self.addCleanup(lambda: index._db and index._db.close())
        index._pass()
        patch = mock.patch.object(S, "_card_search", index)
        patch.start()
        self.addCleanup(patch.stop)

    def found(self, ask, query):
        status, said = ask("GET", "/search", query)
        self.assertEqual(status, 200, said)
        return sorted({r["card"] for r in said["results"]}), said

    def test_the_mac_finds_every_lanes_cards_and_the_door_finds_the_lanes_alone(self):
        self.assertEqual(self.found(self.mac, "q=calibration")[0], ["m101", "m105", "m108", "m109"])
        self.assertEqual(self.found(self.door, "q=calibration")[0], ["m105"])

    def test_every_way_of_searching_stays_on_the_lane(self):
        for query in ("q=calibration&mode=keyword", "q=calibration&mode=auto", "q=calibration&mode=hybrid",
                      "q=calibration&prefix=1", "q=calibration&lane=demo", "q=calibration&lane=",
                      "q=calibration+secret", "q=calibration+of+the", "q=calibration&sort=changed",
                      "q=calibration&date=message&from=2000-01-01", "q=calibration&date=changed&from=2000-01-01",
                      "q=calibration&section=doing", "q=calibration&section=doing,docked,deferred,done"):
            with self.subTest(query=query):
                found, said = self.found(self.door, query)
                self.assertEqual(found, ["m105"], said)
                self.assertEqual({r["lane"] for r in said["results"]}, {"demo"})
                self.assertNotIn("of the mac", json.dumps(said))
                self.assertNotIn("went to the bin", json.dumps(said))
        # the Bin, even the lane's own card there, is the Mac's to search
        for query in ("q=calibration&section=bin", "q=calibration&section=doing,docked,deferred,done,bin", "section=bin"):
            self.assertEqual(self.door("GET", "/search", query)[0], 403)
        self.assertIn("m110", self.found(self.mac, "q=calibration&section=bin")[0])

    def test_a_search_with_no_words_lists_the_lanes_cards_alone(self):
        found, said = self.found(self.door, "")
        self.assertEqual(found, ["m105", "m106", "m107"])
        self.assertEqual(said["total"], 3)
        self.assertEqual(self.found(self.door, "section=doing&lane=demo")[0], ["m105", "m106", "m107"])
        self.assertEqual(self.found(self.door, "date=message&from=2000-01-01")[0], ["m105"])
        every = self.found(self.mac, "")[0]
        self.assertTrue({"m101", "m102", "m105", "m108", "m109"} <= set(every))

    def test_another_lane_by_name_is_refused_and_the_cards_of_other_lanes_never_come_back(self):
        for lane in ("facilitator", "notes", "crops", "notes,demo"):
            self.assertEqual(self.door("GET", "/search", f"q=calibration&lane={lane}")[0], 403)
        self.assertEqual(self.found(self.door, "q=mac")[0], [])
        self.assertEqual(self.found(self.door, "q=secret")[0], [])


class Uploads(Lane):
    PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 24
    WIRING = "1761600000001-wiring.png"          # named in demo card m105's message
    SPACED = "1761600000002-my plan.png"         # named there as 1761600000002-my%20plan.png
    DOTS = "1761600000003-caf\u00e9 \u2026.png"     # named there quoted too
    SECRET = "1761600000004-mac-secret.png"      # named in Mac card m101's message
    NOTES = "1761600000005-notes-scan.png"       # named in notes card m108's message
    ORPHAN = "1761600000006-orphan.png"          # named in no message
    OLD = "1761600000007-older.png"              # in the old folder, named in m105's message
    CROPS = "1761600000008-rows.png"             # named in crops card m109's message
    ALL = (WIRING, SPACED, DOTS, SECRET, NOTES, ORPHAN, OLD, CROPS)

    def setUp(self):
        super().setUp()
        for base in (S.UPLOADS, S.OLD_UPLOADS):
            base.mkdir(parents=True, exist_ok=True)
        for name in self.ALL:
            (S.OLD_UPLOADS if name == self.OLD else S.UPLOADS).joinpath(name).write_bytes(self.PNG + name.encode())

    def line(self, name):
        return "/uploads/" + quote(name)

    def attach(self, bid, *names, words="Can you look at this?"):
        """The person sends a message on the card with these files ahead of their words."""
        self.said(bid, "\n".join([*(self.line(n) for n in names), words]))

    def get(self, caller, name, query=""):
        status, said = caller("GET", "/uploads/" + name, query)
        return status, said, dict(ask.headers)

    def served(self, name, bid="m105"):
        status, said, heads = self.get(self.door, name, f"box={bid}")
        self.assertEqual(status, 200, (name, bid, said))
        self.assertEqual(said, self.PNG + name.encode())
        return heads

    def gone(self, name, bid="m105", caller=None):
        """A name the card does not hold answers as a file that is not there."""
        status, said, _ = self.get(caller or self.door, name, f"box={bid}")
        self.assertEqual((status, said), (404, {"error": "not found"}), name)

    def test_a_file_a_demo_card_names_is_served_with_its_bytes_and_headers(self):
        self.attach("m105", self.WIRING)
        heads = self.served(self.WIRING)
        self.assertEqual(heads["content-type"], "image/png")
        self.assertEqual(heads["cache-control"], "no-store")
        self.assertEqual(heads["x-content-type-options"], "nosniff")
        self.assertEqual(heads["content-security-policy"], "sandbox")
        self.assertEqual(heads["content-disposition"], 'inline; filename="wiring.png"')
        # the Mac's own call for the same file answers the same bytes and headers
        status, said, mine = self.get(self.page, self.WIRING)
        self.assertEqual((status, said), (200, self.PNG + self.WIRING.encode()))
        for name in ("content-type", "cache-control", "x-content-type-options", "content-security-policy",
                     "content-disposition", "content-length"):
            self.assertEqual(heads[name], mine[name], name)
        status, said, heads = self.get(self.door, self.WIRING, "box=m105&download=1")
        self.assertEqual(status, 200)
        self.assertEqual(heads["content-disposition"], 'attachment; filename="wiring.png"')

    def test_a_file_in_a_message_still_waiting_is_served(self):
        self.attach("m105", self.WIRING)
        S.TRANSCRIPT_PATH.write_text("")      # only the card's waiting message names it now
        self.assertIn(self.WIRING, json.dumps(self.card("m105")["pending"]))
        self.served(self.WIRING)

    def test_a_file_in_a_message_already_answered_is_served(self):
        self.attach("m105", self.WIRING)
        self.assertIn(self.WIRING, S.TRANSCRIPT_PATH.read_text())
        with S._lock:
            self.card("m105")["pending"] = []     # answered: the card no longer holds the message, the transcript does
        self.served(self.WIRING)
        # one of several files in one message, and the words after them
        self.attach("m105", self.SPACED, self.OLD, words="Both of these, please")
        with S._lock:
            self.card("m105")["pending"] = []
        self.served(self.SPACED)
        self.served(self.OLD)

    def test_a_name_is_read_as_the_pages_quote_it(self):
        self.attach("m105", self.SPACED, self.DOTS)
        self.assertIn("my%20plan", json.dumps(self.card("m105")["pending"]))
        self.served(self.SPACED)
        self.served(self.DOTS)

    def test_the_older_folder_still_serves_a_file_a_card_names(self):
        self.attach("m105", self.OLD)
        self.served(self.OLD)

    def test_a_name_the_card_does_not_hold_is_404_as_a_file_that_is_not_there(self):
        self.attach("m105", self.WIRING)
        self.attach("m101", self.SECRET)
        self.attach("m108", self.NOTES)
        self.attach("m109", self.CROPS)
        # a file of the Mac's, one of another project of the same server, one of another server's, one no card
        # names, one that is not on the disk, and a name that is only part of the one the card holds
        for name in (self.SECRET, self.NOTES, self.CROPS, self.ORPHAN, "1761600000099-nothing.png", "nothing.png",
                     self.WIRING[:-4], self.WIRING[:-1], self.WIRING + "x", self.WIRING.upper(), "wiring.png",
                     "1761600000001-wiring.PNG"):
            with self.subTest(name=name):
                self.gone(name)
        self.served(self.WIRING)

    def test_a_name_in_part_of_a_word_does_not_count(self):
        self.said("m105", f"see the file{self.line(self.ORPHAN)} and {self.line(self.ORPHAN)}.bak or "
                          f"[{self.line(self.ORPHAN)}] or http://x{self.line(self.ORPHAN)}")
        self.gone(self.ORPHAN)
        self.said("m105", f"here it is:\n{self.line(self.ORPHAN)}\nthe words")
        self.served(self.ORPHAN)

    def test_the_agents_own_words_name_no_file(self):
        # an agent that learned or guessed a name and wrote it down opens nothing: only the person's
        # messages count, a reply, a note, a reminder and the card's other fields never do
        self.said("m105", "Hello")
        for kind in ("agent", "note", "reminder"):
            with S.TRANSCRIPT_PATH.open("a") as f:
                f.write(json.dumps({"kind": kind, "box": "m105", "text": "look: " + self.line(self.ORPHAN),
                                    "ts": time.time()}) + "\n")
        with S._lock:
            self.card("m105")["reminder_pending"] = [{"mid": 90, "text": self.line(self.ORPHAN), "ts": 1.0}]
            self.card("m105")["widget_pending"] = [{"wid": "w1", "text": self.line(self.ORPHAN), "ts": 1.0}]
        for path, query, body in (("/context", "box=m105&agent=claude", self.line(self.ORPHAN)),
                                  ("/title", "box=m105&agent=claude", self.line(self.ORPHAN))):
            self.assertEqual(self.door("POST", path, query, body)[0], 200, path)
        self.gone(self.ORPHAN)
        # a user row that is a different card's does not count either
        with S.TRANSCRIPT_PATH.open("a") as f:
            f.write(json.dumps({"kind": "user", "box": "m106", "text": self.line(self.ORPHAN), "ts": time.time()}) + "\n")
        self.gone(self.ORPHAN)
        # while the person's own message on m106 opens it through m106, and still not through m105
        self.said("m106", self.line(self.ORPHAN))
        self.served(self.ORPHAN, "m106")
        self.gone(self.ORPHAN)

    def test_a_card_that_is_not_the_lanes_is_refused_and_the_board_is_left_as_it_is(self):
        self.attach("m105", self.WIRING)
        self.attach("m101", self.SECRET)
        self.attach("m108", self.NOTES)
        self.attach("m109", self.CROPS)
        for bid, name in (("m101", self.SECRET), ("m108", self.NOTES), ("m109", self.CROPS), ("m101", self.WIRING),
                          ("m108", self.WIRING), ("nope", self.WIRING), ("m102", self.ORPHAN)):
            with self.subTest(card=bid, name=name):
                self.refused("GET", "/uploads/" + name, f"box={bid}")
        # no card and two cards, named or not
        for query in ("", "box=", "project=demo", "box=m105&box=m101", "box=m101&box=m105", "download=1"):
            with self.subTest(query=query):
                self.refused("GET", "/uploads/" + self.WIRING, query)

    def test_the_address_alone_is_told_to_name_its_card_and_then_opens(self):
        # the line the person's message gives, asked for with no card (the path as the server reads it, the
        # name unquoted): refused in words that say how to ask, and the same address with that card's id opens it
        self.attach("m105", self.SPACED)
        address = "/uploads/" + self.SPACED
        self.assertEqual(self.door("GET", address, ""),
                         (403, {"error": "an attachment opens through the card whose message names it: ask again "
                                         "with that card's id, as /uploads/NAME?box=ID, ID being a card of your own "
                                         "project"}))
        self.assertEqual(self.door("GET", address, "box=m105"), (200, self.PNG + self.SPACED.encode()))

    def test_a_card_in_the_bin_is_refused_and_its_file_is_gone_to_the_lane(self):
        self.attach("m110", self.ORPHAN)
        self.served(self.ORPHAN, "m110")
        self.bin("m110")
        self.refused("GET", "/uploads/" + self.ORPHAN, "box=m110")
        self.assertEqual(self.behind("GET", "/uploads/" + self.ORPHAN, "box=m110")[0], 403)
        self.gone(self.ORPHAN)
        self.attach("m105", self.WIRING)
        self.served(self.WIRING)
        self.assertEqual(self.mac("GET", "/uploads/" + self.ORPHAN)[0], 200)

    def test_the_route_refuses_a_card_that_is_not_the_lanes_with_no_gate_in_front(self):
        self.attach("m105", self.WIRING)
        self.attach("m101", self.SECRET)
        self.attach("m108", self.NOTES)
        before = self.board()
        for bid in self.OTHERS:
            for name in (self.WIRING, self.SECRET, self.NOTES):
                with self.subTest(card=bid, name=name):
                    status, said, _ = self.get(self.behind, name, f"box={bid}")
                    self.assertEqual((status, said), (403, {"error": "this key is for another project"}))
        for query in ("", "box=", "download=1"):
            self.assertEqual(self.get(self.behind, self.WIRING, query)[0], 403)
        self.assertEqual(self.board(), before)
        # the lane's own card answers as through the gate
        self.assertEqual(self.get(self.behind, self.WIRING, "box=m105")[:2], (200, self.PNG + self.WIRING.encode()))
        self.assertEqual(self.get(self.behind, self.SECRET, "box=m105")[:2], (404, {"error": "not found"}))

    def test_another_servers_key_and_a_forgotten_server_open_no_file_of_the_lane(self):
        self.attach("m105", self.WIRING)
        self.attach("m109", self.CROPS)
        crops = S._remote.mint("crops", "farm")
        own = self.key
        try:
            self.key = crops
            self.refused("GET", "/uploads/" + self.WIRING, "box=m105")
            self.served(self.CROPS, "m109")
            self.gone(self.WIRING, "m109")
            self.key = own
            self.gone(self.CROPS, "m105")
        finally:
            self.key = own
        self.assertTrue(S._remote.forget_server("lab"))
        self.assertEqual(self.get(self.door, self.WIRING, "box=m105")[0], 401)
        self.assertEqual(self.get(self.door, self.WIRING, "box=m105")[1], {"error": "this key is not known: join again"})

    def test_a_name_that_is_not_a_plain_file_name_is_404(self):
        self.attach("m105", self.WIRING)
        for path in ("/uploads/", "/uploads/..", "/uploads/.", "/uploads/../state.json", "/uploads/a/b.png",
                     "/uploads/..%2Fstate.json", "/uploads/a\\b.png"):
            with self.subTest(path=path):
                self.assertEqual(self.door("GET", path, "box=m105"), (404, {"error": "not found"}))
        # a file the card names that is not a kind of attachment stays unserved
        (S.UPLOADS / "1761600000009-notes.exe").write_bytes(b"MZ")
        self.attach("m105", "1761600000009-notes.exe")
        self.gone("1761600000009-notes.exe")

    def test_the_mac_opens_any_file_by_name_as_before(self):
        self.attach("m101", self.SECRET)
        self.attach("m105", self.WIRING)
        for caller in (self.page, self.mac):
            for name in (self.SECRET, self.WIRING, self.NOTES, self.ORPHAN, self.OLD):
                with self.subTest(caller=caller.__name__, name=name):
                    self.assertEqual(self.get(caller, name)[:2], (200, self.PNG + name.encode()))
        # box= means nothing to its own route, named or not, a card that is there or not
        for query in ("box=m101", "box=m105", "box=nope", "box=m101&box=m105", "box="):
            self.assertEqual(self.get(self.page, self.ORPHAN, query)[0], 200, query)
        self.assertEqual(self.get(self.page, "nothing.png")[:2], (404, {"error": "not found"}))
        self.assertEqual(self.get(self.page, "")[:2], (404, {"error": "not found"}))


class Rules(Lane):
    def rule(self, ask, bid, body, route="/rule"):
        return ask("POST", route, f"box={bid}&agent=claude", json.dumps(body))

    def edit(self, ask, sid, bid, body, route="/rule/edit"):
        return ask("POST", route, f"id={sid}&box={bid}&agent=claude", json.dumps(body))

    def test_a_server_sets_a_rule_that_posts_once_with_no_latest_on_its_own_projects_cards_only(self):
        once = {"text": "tell me", "on": "card.done", "card": "m106"}
        status, said = self.rule(self.door, "m105", once)
        self.assertEqual(status, 200, said)
        self.assertNotIn("latest", said)
        self.assertNotIn("if it has not happened by", said["words"])
        self.assertEqual((said["next"], said["upcoming"]), (None, []))
        self.assertEqual(self.card("m105")["schedules"][0]["id"], said["id"])
        before = self.board()
        for other in ("m101", "m108", "m109"):
            status, said = self.rule(self.door, "m105", {**once, "card": other})
            self.assertEqual(status, 403, (other, said))
            self.assertIn("another project's card", said["error"])
        self.assertEqual(self.board(), before)

    def test_a_server_edits_its_own_rule_and_never_reaches_another_projects_card_or_rule(self):
        sid = self.rule(self.door, "m105", {"text": "tell me", "on": "card.done", "card": "m106"})[1]["id"]
        status, said = self.edit(self.door, sid, "m105", {"text": "tell me again", "card": "m107"})
        self.assertEqual((status, said["edited"], said["id"], said["card"]), (200, True, sid, "m107"), said)
        self.assertEqual(self.card("m105")["schedules"][0]["text"], "tell me again")
        status, said = self.edit(self.door, sid, "m105", {"latest": None, "text": "and once more"}, "/schedule/edit")
        self.assertEqual((status, said["edited"]), (200, True), said)
        mine = self.board()
        for other in ("m101", "m108", "m109"):
            for route in ("/rule/edit", "/schedule/edit"):
                status, said = self.edit(self.door, sid, "m105", {"card": other}, route)
                self.assertEqual(status, 403, (other, route, said))
                self.assertIn("another project's card", said["error"])
        self.assertEqual(self.board(), mine, "a refused edit changed the board")
        # the second wall: what the route itself answers when the gate has let the call through
        status, said = self.edit(self.behind, sid, "m105", {"card": "m101"})
        self.assertEqual(status, 403, said)
        self.assertEqual(self.board(), mine)

    def test_a_server_cannot_edit_a_rule_on_another_lanes_card(self):
        theirs = self.rule(self.mac, "m101", {"text": "mine", "on": "card.done", "card": "m102"})[1]["id"]
        before = self.board()
        for bid in ("m101", "m108", "nope"):
            self.refused("POST", "/rule/edit", f"id={theirs}&box={bid}&agent=claude", json.dumps({"text": "taken"}))
        status, said = self.edit(self.door, theirs, "m105", {"text": "taken"})
        self.assertEqual(status, 400, "the rule is not on the card named")
        self.assertIn("is not on card m105", said["error"])
        self.assertEqual(self.board(), before)

    def test_the_mac_edits_a_rule_with_no_latest_on_any_projects_card(self):
        sid = self.rule(self.mac, "m101", {"text": "mine", "on": "card.done", "card": "m102"})[1]["id"]
        status, said = self.edit(self.mac, sid, "m101", {"card": "m105"})
        self.assertEqual((status, said["card"], "latest" in said), (200, "m105", False), said)


class Tickets(Lane):
    CARDS = Lane.CARDS + [
        {"id": "m111", "bucket": "meta", "title": "Omni Ticket #1", "project": "demo"},
        {"id": "m112", "bucket": "meta", "title": "Omni Ticket #2", "project": "facilitator"},
    ]

    def ticket_of(self, lane, op):
        """A headless ticket of the lane, made by its operator the way the lane's own door lets it."""
        door = {"lane": lane, "server": "lab", "operator": True}
        body = asyncio.run(ask(self.app, "POST", "/headless", f"project={lane}&kind=handoff&op={op}", b"",
                               {"host": "board", **CURL}, server=operator_link.SERVER_MARK, remote=door))
        self.assertEqual(body[0], 200, body)
        return body[1]["id"]

    def test_the_door_lets_a_lanes_operator_make_a_ticket_and_read_its_thread_and_refuses_another_lanes(self):
        status, said = self.door("POST", "/headless", "project=demo&kind=handoff&op=door-op-0000001")
        self.assertEqual((status, said), (200, {"ok": True, "id": "h1"}), said)
        self.assertEqual(S._ticket("h1")["project"], "demo")
        # another lane's key, or none named, is the gate's refusal, and the board is as it was
        self.refused("POST", "/headless", "project=notes&kind=handoff&op=door-op-0000002")
        self.refused("POST", "/headless", "project=facilitator&kind=handoff&op=door-op-0000003")
        self.refused("POST", "/headless", "kind=handoff&op=door-op-0000004")
        mine = self.door("GET", "/thread", "box=h1")
        self.assertEqual(mine[0], 200, mine)
        self.assertEqual([r["kind"] for r in mine[1]["messages"]], ["ticket"])
        # a ticket of the Mac's lane, and one of another server's, are not read through demo's key
        with S._lock:
            S._new_ticket("wake", "facilitator", "operator")
            S._new_ticket("wake", "crops", "operator")
            S._save()
        for tid in ("h2", "h3", "h99"):
            with self.subTest(ticket=tid):
                self.refused("GET", "/thread", f"box={tid}")
        # a card of the lane reads as it did, and the Mac reads every ticket
        self.said("m105", "demo words")
        self.assertEqual([r["text"] for r in self.door("GET", "/thread", "box=m105")[1]["messages"]], ["demo words"])
        self.assertEqual(self.mac("GET", "/thread", "box=h2")[0], 200)

    def test_a_request_is_the_lanes_by_the_card_and_a_ticket_never_passes_for_any_write(self):
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/request")], "box")
        self.assertEqual(operator_link.AGENT_ROUTES[("POST", "/headless")], "project")
        self.assertIn("/request", operator_link.KNOWN_ROUTES)
        self.said("m111", "Phase one.")
        status, said = self.door("POST", "/request", "box=m111&as=same&agent=claude")
        self.assertEqual((status, said["request"], said["unchanged"]), (200, "h1", True), said)
        self.refused("POST", "/request", "box=m101&as=same&agent=claude")
        self.refused("POST", "/request", "box=m112&as=new&agent=claude")
        self.assertEqual(self.card("m111")["request"], "h1")
        # the request ticket of a demo card is read by demo's key, and a Mac card's by none of its
        self.assertEqual(self.door("GET", "/thread", "box=h1")[0], 200)
        self.said("m112", "Mac words.")
        self.assertEqual(self.card("m112")["request"], "h2")
        self.refused("GET", "/thread", "box=h2")
        # a ticket's id is a card for no other route: nothing is posted on it, nothing steered by it
        for method, path, query in (("POST", "/reply", "box=h1&agent=claude"), ("POST", "/steps", "box=h1"),
                                    ("POST", "/props", "box=h1&status=x"), ("POST", "/bin", "box=h1"),
                                    ("POST", "/done", "box=h1&v=1"), ("POST", "/tag", "box=h1&tag=x")):
            with self.subTest(route=path):
                self.refused(method, path, query, "words")

    def test_a_board_that_cannot_say_a_tickets_lane_refuses_its_thread_as_before(self):
        self.ticket_of("demo", "door-op-0000005")
        old = type("Old", (S._RemoteBoard,), {"ticket_lane": None})
        gate = operator_link.RemoteGate(self.app, old(), routes=self.app)
        headers = {"host": "board", "authorization": "Bearer " + self.key, **CURL}
        refused = asyncio.run(ask(gate, "GET", "/thread", "box=h1", b"", headers, server=operator_link.SERVER_MARK))
        self.assertEqual((refused[0], refused[1]), (403, {"error": "this key is for another project"}))
        # and a card of the lane is read as before
        self.said("m105", "demo words")
        ok = asyncio.run(ask(gate, "GET", "/thread", "box=m105", b"", headers, server=operator_link.SERVER_MARK))
        self.assertEqual(ok[0], 200)


class StillRefused(Lane):
    def test_the_pages_history_and_the_card_removals_stay_refused(self):
        self.said("m105")
        self.refused("GET", "/history", "box=m105")
        self.refused("POST", "/discard", "box=m105")
        self.refused("GET", "/state", "")
        self.assertIsNotNone(self.card("m105"))

    def test_the_bin_routes_are_the_lanes_by_their_rules(self):
        for key, rule in ((("POST", "/bin"), "box"), (("GET", "/bin"), "own"), (("POST", "/bin/restore"), "binned")):
            with self.subTest(route=key):
                self.assertEqual(operator_link.AGENT_ROUTES[key], rule)
                self.assertIn(key[1], operator_link.KNOWN_ROUTES)
        # the phone's gate is its own and still has no Bin
        if str(ROOT) not in sys.path:
            sys.path.insert(0, str(ROOT))
        import bridge_gate
        self.assertIn("/bin", bridge_gate.LOCAL_ONLY)
        self.assertIn("/bin/restore", bridge_gate.LOCAL_ONLY)
        self.assertEqual(S.LANE_ROUTES["/bin"], "box")
        # deleting for good is the board's own page's alone: no rule at a server's door,
        # no lane route, and the phone's gate refuses it
        self.assertIn("/bin/delete", bridge_gate.LOCAL_ONLY)
        self.assertNotIn(("POST", "/bin/delete"), operator_link.AGENT_ROUTES)
        self.assertNotIn("/bin/delete", S.LANE_ROUTES)

    def test_the_new_routes_are_the_lanes_by_card(self):
        for key in (("POST", "/done"), ("POST", "/dock"), ("POST", "/close"), ("GET", "/props"),
                    ("POST", "/props")):
            with self.subTest(route=key):
                self.assertEqual(operator_link.AGENT_ROUTES[key], "box")
                self.assertIn(key[1], operator_link.KNOWN_ROUTES)
        # a thread is read by the card, or by a headless ticket of the lane (the "thread" rule)
        self.assertEqual(operator_link.AGENT_ROUTES[("GET", "/thread")], "thread")
        self.assertIn("/thread", operator_link.KNOWN_ROUTES)

    def test_the_links_and_the_search_are_the_lanes_by_their_rules(self):
        for key, rule in ((("POST", "/link"), "link"), (("POST", "/unlink"), "link"), (("GET", "/links"), "box"),
                          (("GET", "/links/all"), "own"), (("GET", "/search"), "own")):
            with self.subTest(route=key):
                self.assertEqual(operator_link.AGENT_ROUTES[key], rule)
                self.assertIn(key[1], operator_link.KNOWN_ROUTES)
        self.assertNotIn(("GET", "/search/status"), operator_link.AGENT_ROUTES)
        self.assertNotIn("/search/status", operator_link.KNOWN_ROUTES)


if __name__ == "__main__":
    unittest.main()
