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
  lanes    each of those on a Mac card, on a card of another project on the
           same server, on a card of another server's project, on a card in
           the Bin or on none is 403, and the board is left as it was
  refused  /history, /delete and /discard stay refused through the door, a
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
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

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


class StillRefused(Lane):
    def test_the_pages_history_and_the_card_removals_stay_refused(self):
        self.said("m105")
        self.refused("GET", "/history", "box=m105")
        self.refused("POST", "/delete", "box=m105")
        self.refused("POST", "/discard", "box=m105")
        self.refused("POST", "/bin", "box=m105")
        self.refused("GET", "/state", "")
        self.assertIsNotNone(self.card("m105"))

    def test_the_new_routes_are_the_lanes_by_card(self):
        for key in (("POST", "/done"), ("POST", "/dock"), ("POST", "/close"), ("GET", "/props"),
                    ("POST", "/props"), ("GET", "/thread")):
            with self.subTest(route=key):
                self.assertEqual(operator_link.AGENT_ROUTES[key], "box")
                self.assertIn(key[1], operator_link.KNOWN_ROUTES)


if __name__ == "__main__":
    unittest.main()
