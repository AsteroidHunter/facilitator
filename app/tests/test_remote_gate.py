"""The gate in front of every request that comes through the agent door
(operator_link.RemoteGate), with server.py's own answers to what it asks and
stand-ins for what lies behind it, so each case reads as let through,
answered by the gate, or refused.

  keys      a lane's key works only for its own lane: on the routes that name
            a lane by project=, and on the routes that name a card by box=; a
            missing, wrong or replaced key is 401, and so is the server's own
            key on an agent's route, and a lane's key that is not the server
            operator's; the lane's state route is gone
  magic     the magic box's routes (fill, close, reopen, read back) work on
            the key's own lane's cards alone, and the body reaches the route
            whole, past the box's largest picture, for the route to refuse
  routes    anything outside the agent's routes is 403, the board's reading,
            the Mac's files, the page's reading of a magic box, the folder
            routes and the Mac's own remote routes among them; a card's Done,
            Dock, Close, Bin, branch and status, earlier messages and links are
            the lane's own cards' alone, by box=; a Bin restore is for a card
            in the Bin of the lane, and the Bin's list is handed the lane; a
            link joins two cards of the lane, from= and to= each once; the
            lane's links and a search are handed the lane and answer it alone; an attachment, GET
            /uploads/NAME, is let through by box= alone, a card of the lane,
            and a refusal names it /uploads/, never the file
  door      the setup program needs no key and is the skill's own; a pairing
            code, proven over a challenge it asks for first and never sent,
            trades for a server key once, in an answer sealed with it, and a
            wrong one is 401; asking for a challenge is never a wrong code; a
            setup program that sends the code is refused and the code spent;
            the link's poll needs the server's key, and an agent's key or none
            is 401
  operator  the key the server's operator joins for reaches the routes marked
            as the operator's, lets its lane's claim go, says its agent is
            writing on its lane's card, and reads its lane's cards, which the
            gate answers itself
  update    the update program needs no key and is the skill's own; the
            server's operator, proving itself with its operator key as its join
            does, is answered the files again, sealed, with nothing of a key in
            them; no proof, a wrong or replayed one, a challenge made for another
            server, the server's key or a lane's key as a bearer, a server with
            no operator key and one the board does not know get no files; a
            server forgotten a moment ago is told so, sealed
  seal      the operator's poll and join prove themselves with its operator key
            over a challenge good once, for its own server alone, and never
            with the server's key as a bearer; every answer to a call that
            names its server is sealed with that key, the gate's refusals
            among them; a server forgotten a moment ago is told so, sealed
  join      only the server's operator joins, proving itself: its join gives
            the lane its path names a fresh key, also with a listener on the
            lane or a card held, and sees only its own server's lanes; a ready
            join carries the first word of the profile's name and nothing else
            of the profile, and a join without a key carries no name; a join
            with the server's key as a bearer is refused and gives nothing, and
            one with a wrong key is 401
  marks     a request through the door is never local and never the phone's;
            one on the board's own ports passes to the board's guards
            untouched and never straight to the routes; a connection on the
            door from outside the tailnet is cut before it is read
  logs      no key, server key, code or hash of one appears in the log, at debug

server.py is loaded, never run, with its log in a temporary folder.

    python3 -B -m unittest tests/test_remote_gate.py
"""

import asyncio
import importlib.util
import json
import logging
import os
import secrets
import shutil
import socket
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
CLONE = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))


# the setup program, as the server runs it, for its half of a pairing
_spec = importlib.util.spec_from_file_location("pair_under_test", HERE.parent / "agent_operator" / "pair.py")
PAIR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(PAIR)


def setUpModule():
    global server, operator_link, _logs
    _logs = tempfile.mkdtemp(prefix="facil-remote-log-")
    os.environ["FACILITATOR_LOG_DIR"] = _logs
    os.environ["FACILITATOR_LOG_LEVEL"] = "debug"
    spec = importlib.util.spec_from_file_location("facilitator_server_remote_gate", HERE.parent / "server.py")
    server = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(server)
    operator_link = server.operator_link
    assert operator_link is not None, "server.py did not find operator_link.py beside it"


def tearDownModule():
    for name in ("facilitator", "facilitator.client"):
        for handler in list(logging.getLogger(name).handlers):
            handler.close()
            logging.getLogger(name).removeHandler(handler)
    for name in ("FACILITATOR_LOG_DIR", "FACILITATOR_LOG_LEVEL"):
        os.environ.pop(name, None)
    shutil.rmtree(_logs, ignore_errors=True)


class Seen:
    """What lies behind the gate: whatever reaches it is answered 200 and
    kept, by name."""

    def __init__(self, name):
        self.name = name
        self.scopes = []

    async def __call__(self, scope, receive, send):
        self.scopes.append(scope)
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": json.dumps({"reached": self.name}).encode()})


def call(app, method, path, query="", key=None, body=b"", door=True, raw=False, headers=None, full=False):
    named = headers
    headers = [(b"host", b"100.101.102.103:8870")]
    if key is not None:
        headers.append((b"authorization", b"Bearer " + key.encode()))
    headers += [(k.lower().encode(), v.encode()) for k, v in (named or {}).items()]
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "headers": headers,
             "server": operator_link.SERVER_MARK if door else ("127.0.0.1", server.PORT)}
    sent = []
    given = [False]

    async def receive():
        if not given[0]:
            given[0] = True
            return {"type": "http.request", "body": body, "more_body": False}
        await asyncio.sleep(3600)

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    status = sent[0]["status"]
    data = b"".join(m.get("body", b"") for m in sent[1:])
    if full:
        return status, data, {k.decode().lower(): v.decode() for k, v in sent[0].get("headers") or []}
    if raw:
        return status, data
    return status, json.loads(data) if data else None


class Gate(unittest.TestCase):
    def setUp(self):
        self.data = Path(tempfile.mkdtemp(prefix="rg-", dir="/tmp"))
        self.server_key = operator_link.new_key()
        self.other_key = operator_link.new_key()
        # farm is paired with its operator's key; lab is a server paired before there was one
        self.farm_secret = secrets.token_hex(32)
        operator_link.Store(self.data).save_servers([
            {"id": "lab", "name": "lab", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(self.server_key)},
            {"id": "farm", "name": "farm", "home": "/home/you", "top": "/home/you",
             "key": operator_link.digest(self.other_key), "operator_key": self.farm_secret}])
        server._remote = operator_link.Remote(self.data, CLONE)
        server._remote.reload()
        server._state = {
            "projects": [
                {"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"},
                {"id": "notes", "name": "notes", "dir": "/home/you/notes", "server": "lab",
                 "git": "/home/you/notes/.git"},
                {"id": "crops", "name": "crops", "dir": "/home/you/demo", "server": "farm"},
                {"id": "mine", "name": "mine", "dir": "/Users/you/mine"}],
            "boxes": [{"id": "m1", "project": "demo"}, {"id": "m2", "project": "notes"},
                      {"id": "m3", "project": "mine"}, {"id": "m4", "project": "facilitator"},
                      {"id": "m5", "project": "crops"}, {"id": "m6", "project": "demo"}],
            "busy": {"demo": None, "notes": None, "crops": None, "mine": None, "facilitator": None},
            "ack": {},
        }
        for lane in ("demo", "notes", "crops", "mine"):
            server._register_lane(lane)
            server._waiters[lane] = 0
            server._last_wait[lane] = 0.0
        self.outer = Seen("guards")
        self.routes = Seen("routes")
        self.gate = operator_link.RemoteGate(self.outer, server._RemoteBoard(), routes=self.routes)
        self.demo = server._remote.mint("demo", "lab")
        self.notes = server._remote.mint("notes", "lab")
        self.profile_path = server.PROFILE_PATH
        server.PROFILE_PATH = self.data / "profile.json"

    def tearDown(self):
        server.PROFILE_PATH = self.profile_path
        if server._remote is not None:
            server._remote.stop()
        server._remote = None
        shutil.rmtree(self.data, ignore_errors=True)

    def reached(self, *args, **kw):
        before = len(self.routes.scopes)
        status, said = call(self.gate, *args, **kw)
        return status == 200 and said == {"reached": "routes"} and len(self.routes.scopes) == before + 1

    def nothing_behind(self):
        self.assertEqual((self.routes.scopes, self.outer.scopes), ([], []))

    # -- keys
    def test_a_key_works_its_own_lane_by_project(self):
        for method, path in (("GET", "/wait"), ("POST", "/ack"), ("GET", "/fresh"),
                             ("GET", "/unread"), ("POST", "/create"), ("GET", "/tags"), ("GET", "/tags/cards")):
            with self.subTest(route=path):
                self.assertTrue(self.reached(method, path, "project=demo&timeout=1", key=self.demo))
                self.assertEqual(call(self.gate, method, path, "project=notes", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "project=mine", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "project=facilitator", key=self.demo)[0], 403)
                # no lane named would be the facilitator lane's, and two would be read as the first
                self.assertEqual(call(self.gate, method, path, "", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "project=demo&project=notes", key=self.demo)[0], 403)

    def test_a_key_names_and_takes_a_worker_card_on_its_own_lane_only(self):
        for path, query in (("/worker-card", "project=demo&box=m1&agent=opus-abc"),
                            ("/worker-card/take", "project=demo&agent=opus-abc"),
                            ("/worker-card/move", "project=demo&box=m1&agent=opus-abc&worker=a1&also=1")):
            with self.subTest(route=path):
                self.assertTrue(self.reached("POST", path, query, key=self.demo))
                self.assertTrue(self.reached("POST", path, query.replace("demo", "notes").replace("m1", "m2"),
                                             key=self.notes))
                for lane in ("notes", "mine", "facilitator"):
                    self.assertEqual(call(self.gate, "POST", path, query.replace("project=demo", "project=" + lane),
                                          key=self.demo)[0], 403, lane)
                # no lane named would be the facilitator lane's, and two would be read as the first
                self.assertEqual(call(self.gate, "POST", path, query.replace("project=demo&", ""), key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, "POST", path, query + "&project=notes", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, "POST", path, query)[0], 401)
                self.assertEqual(call(self.gate, "GET", path, query, key=self.demo)[0], 403)
        # a card of another project reaches the route, which refuses it in words, as a missing one does:
        # the door's own refusal is for a key that names another project
        self.assertTrue(self.reached("POST", "/worker-card", "project=demo&box=m2&agent=x", key=self.demo))
        self.assertTrue(self.reached("POST", "/worker-card", "project=demo&box=nope&agent=x", key=self.demo))
        self.assertTrue(self.reached("POST", "/worker-card/move", "project=demo&box=m2&agent=x&worker=a1", key=self.demo))
        self.assertTrue(self.reached("POST", "/worker-card/move", "project=demo&box=nope&agent=x&worker=a1", key=self.demo))

    def test_the_move_reaches_the_board_with_its_worker_and_also_whole(self):
        # the door passes the call on as it was made: the worker and also are read by the route, not by the door
        query = "project=demo&box=m1&agent=opus-abc&worker=%2Froot%2Fbeta&also=1"
        self.assertTrue(self.reached("POST", "/worker-card/move", query, key=self.demo))
        door = self.routes.scopes[-1]
        self.assertEqual(door["query_string"], query.encode())
        self.assertEqual(door["facilitator.remote"], {"lane": "demo", "server": "lab", "operator": True})

    def test_an_old_call_that_still_says_owner_is_told_the_field_was_renamed(self):
        for method, path in (("GET", "/wait"), ("POST", "/ack"), ("GET", "/fresh"), ("GET", "/unread"),
                             ("POST", "/create"), ("GET", "/schedules/all"), ("GET", "/schedules/history")):
            with self.subTest(route=path):
                status, said = call(self.gate, method, path, "owner=demo&timeout=1", key=self.demo)
                self.assertEqual((status, said), (400, {"error": "owner= is now project=: ask again with project=demo"}))
        # the words name the key's own lane, whichever the call named, and not that the key is for another project
        status, said = call(self.gate, "GET", "/fresh", "owner=notes", key=self.demo)
        self.assertEqual((status, said), (400, {"error": "owner= is now project=: ask again with project=demo"}))
        status, said = call(self.gate, "GET", "/fresh", "owner=demo&project=demo", key=self.demo)
        self.assertEqual(status, 400)
        self.nothing_behind()

    def test_an_operator_of_the_version_before_project_is_sent_nothing_to_start(self):
        status, said, *_ = self.proving("/remote/link", {"answers": [], "version": str(operator_link.PROJECT_VERSION - 1)})
        self.assertEqual(status, 200, said)
        self.assertNotIn("wanted", said)
        self.assertFalse(server._remote.starts_agents("farm"))
        self.assertTrue(server._remote.status()["farm"]["outdated"])

    def test_a_key_works_its_own_lanes_cards_by_box(self):
        # /note and /progress go through only so the board itself can refuse
        # them in words that say to send progress as a normal /reply under /working
        # /doing keeps a card of the lane in Doing that the person put away; /done, /dock and /close
        # file it away as on the Mac, /props sets its branch and status, and /thread, /props read
        for method, path in (("POST", "/reply"), ("POST", "/note"), ("POST", "/working"),
                             ("POST", "/title"), ("POST", "/testing"), ("POST", "/park"), ("POST", "/progress"),
                             ("POST", "/context"), ("POST", "/doing"), ("POST", "/tag"), ("POST", "/untag"),
                             ("POST", "/done"), ("POST", "/dock"), ("POST", "/close"), ("POST", "/bin"),
                             ("POST", "/props"), ("GET", "/props"), ("GET", "/thread"), ("GET", "/links")):
            with self.subTest(route=path, method=method):
                self.assertTrue(self.reached(method, path, "box=m1", key=self.demo))
                for box in ("m2", "m3", "m4", "nope"):
                    self.assertEqual(call(self.gate, method, path, "box=" + box, key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "box=m1&box=m2", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "box=m1")[0], 401)
        self.assertTrue(self.reached("POST", "/reply", "box=m2", key=self.notes))
        # a card's own lane is the only one that answers, whichever lane's key asks
        for method, path in (("POST", "/done"), ("POST", "/dock"), ("POST", "/close"), ("POST", "/bin"), ("GET", "/props"),
                             ("POST", "/props"), ("GET", "/thread"), ("GET", "/links")):
            with self.subTest(route=path, method=method, key="notes"):
                self.assertTrue(self.reached(method, path, "box=m2", key=self.notes))
                self.assertEqual(call(self.gate, method, path, "box=m1", key=self.notes)[0], 403)

    def test_a_route_is_let_through_by_its_own_method_alone(self):
        for method, path in (("GET", "/done"), ("GET", "/dock"), ("GET", "/close"),
                             ("POST", "/thread"), ("PUT", "/props"), ("DELETE", "/props"),
                             ("GET", "/link"), ("GET", "/unlink"), ("POST", "/links"), ("POST", "/links/all"),
                             ("POST", "/search"), ("PUT", "/link"), ("GET", "/bin/restore"), ("PUT", "/bin"),
                             ("DELETE", "/bin"), ("POST", "/bin/restore/all"), ("POST", "/bin/delete")):
            with self.subTest(route=path, method=method):
                self.assertEqual(call(self.gate, method, path, "box=m1&from=m1&to=m6", key=self.demo)[0], 403)
        self.nothing_behind()

    def test_a_link_joins_two_cards_of_the_keys_own_lane(self):
        for path in ("/link", "/unlink"):
            with self.subTest(route=path):
                self.assertTrue(self.reached("POST", path, "from=m1&to=m6&agent=x", key=self.demo))
                self.assertTrue(self.reached("POST", path, "from=m6&to=m1", key=self.demo))
                # a card of another project of the same server, of another server, the Mac's, the facilitator
                # lane's, one that is not on the board: from either end
                for other in ("m2", "m3", "m4", "m5", "nope", ""):
                    self.assertEqual(call(self.gate, "POST", path, f"from=m1&to={other}", key=self.demo)[0], 403, other)
                    self.assertEqual(call(self.gate, "POST", path, f"from={other}&to=m1", key=self.demo)[0], 403, other)
                    self.assertEqual(call(self.gate, "POST", path, f"from={other}&to={other}", key=self.demo)[0], 403)
                # each end once, and both named
                for query in ("from=m1", "to=m1", "", "box=m1", "from=m1&from=m6&to=m1", "from=m1&to=m1&to=m6",
                              "from=m1&from=m2&to=m6", "from=m1&to=m6&to=m2", "from=m1&to=m6&to=m6"):
                    self.assertEqual(call(self.gate, "POST", path, query, key=self.demo)[0], 403, query)
                self.assertEqual(call(self.gate, "POST", path, "from=m1&to=m6")[0], 401)
                self.assertEqual(call(self.gate, "POST", path, "from=m1&to=m6", key=self.server_key)[0], 401)
        # a lane's own cards are the key's whichever lane asks
        self.assertTrue(self.reached("POST", "/link", "from=m2&to=m2", key=self.notes))
        self.assertEqual(call(self.gate, "POST", "/link", "from=m1&to=m6", key=self.notes)[0], 403)
        self.assertEqual(call(self.gate, "POST", "/unlink", "from=m2&to=m1", key=self.notes)[0], 403)
        self.assertEqual(len(self.routes.scopes), 5)

    def test_a_restore_is_the_keys_for_a_card_in_the_bin_of_its_lane_alone(self):
        # the "binned" rule: exactly one box=, and a card in the Bin whose project is the key's lane
        server._state["bin"] = [{"card": {"id": "m7", "project": "demo"}, "ts": 2.0, "at": 0},
                                {"card": {"id": "m8", "project": "notes"}, "ts": 1.0, "at": 0},
                                {"card": {"id": "m9", "project": "mine"}, "ts": 1.0, "at": 0},
                                {"card": {"id": "m10"}, "ts": 1.0, "at": 0}]
        self.assertTrue(self.reached("POST", "/bin/restore", "box=m7&agent=x", key=self.demo))
        self.assertTrue(self.reached("POST", "/bin/restore", "box=m8", key=self.notes))
        self.assertEqual(self.routes.scopes[-1]["facilitator.remote"], {"lane": "notes", "server": "lab", "operator": True})
        # a card on the board, another lane's card in the Bin, the Mac's, one with no project (the Mac's), a missing
        # card, none, two, and the same one twice
        for query in ("box=m1", "box=m2", "box=m8", "box=m9", "box=m10", "box=nope", "box=", "", "agent=x",
                      "box=m7&box=m8", "box=m8&box=m7", "box=m7&box=m7", "box=m7&box=nope", "box=m1&box=m7"):
            with self.subTest(query=query):
                self.assertEqual(call(self.gate, "POST", "/bin/restore", query, key=self.demo)[0], 403, query)
        self.assertEqual(call(self.gate, "POST", "/bin/restore", "box=m7", key=self.notes)[0], 403)
        self.assertEqual(call(self.gate, "POST", "/bin/restore", "box=m7")[0], 401)
        self.assertEqual(call(self.gate, "POST", "/bin/restore", "box=m7", key=self.server_key)[0], 401)
        self.assertEqual(len(self.routes.scopes), 2)
        # the question the gate asks: the project of a card in the Bin, and nothing for any other
        board = server._RemoteBoard()
        self.assertEqual([board.bin_lane(bid) for bid in ("m7", "m8", "m9", "m10", "m1", "nope", "")],
                         ["demo", "notes", "mine", "facilitator", None, None, None])
        # and a card in the Bin is no card on the board
        self.assertIsNone(board.box_lane("m7"))

    def test_the_bin_list_is_handed_the_lane_whatever_it_names(self):
        for query in ("", "project=notes", "box=m2", "box=m1&project=demo"):
            with self.subTest(query=query):
                self.assertTrue(self.reached("GET", "/bin", query, key=self.demo))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "demo", "server": "lab", "operator": True})
        self.assertEqual(call(self.gate, "GET", "/bin", "")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/bin", "", key=self.server_key)[0], 401)

    def test_every_links_reading_is_the_lanes_own(self):
        # /links by card (above, with the other by-box routes); all of a lane's links are handed the lane,
        # whatever the request names, and a card of another lane is no part of what it reads
        for query in ("", "project=notes", "box=m2", "box=m1&project=demo"):
            with self.subTest(query=query):
                self.assertTrue(self.reached("GET", "/links/all", query, key=self.demo))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "demo", "server": "lab", "operator": True})
        self.assertEqual(call(self.gate, "GET", "/links/all", "")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/links", "box=m2&box=m1", key=self.demo)[0], 403)

    def test_the_search_reaches_its_route_with_the_keys_own_lane_and_its_status_does_not(self):
        # the route refuses a lane= that names another and searches the key's own (test_remote_lane_routes.py)
        for query in ("q=mic", "q=mic&lane=notes", "q=mic&lane=demo", "lane=demo,notes&lane=crops"):
            with self.subTest(query=query):
                self.assertTrue(self.reached("GET", "/search", query, key=self.demo))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "demo", "server": "lab", "operator": True})
        self.assertEqual(call(self.gate, "GET", "/search", "q=mic")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/search", "q=mic", key=self.server_key)[0], 401)
        before = len(self.routes.scopes)
        self.assertEqual(call(self.gate, "GET", "/search/status", "", key=self.demo)[0], 403)
        self.assertEqual(call(self.gate, "GET", "/search/status", "project=demo&box=m1", key=self.demo)[0], 403)
        self.assertEqual(len(self.routes.scopes), before)
        self.assertEqual(self.outer.scopes, [])

    def test_links_and_the_search_open_nothing_for_another_servers_key_or_a_forgotten_one(self):
        crops = server._remote.mint("crops", "farm")
        # another server's lane: its own card answers, demo's do not, and its readings are handed crops
        self.assertTrue(self.reached("GET", "/links", "box=m5", key=crops))
        for method, path, query in (("POST", "/link", "from=m1&to=m6"), ("POST", "/unlink", "from=m1&to=m6"),
                                    ("POST", "/link", "from=m5&to=m1"), ("POST", "/unlink", "from=m1&to=m5"),
                                    ("GET", "/links", "box=m1")):
            with self.subTest(route=path, query=query):
                self.assertEqual(call(self.gate, method, path, query, key=crops)[0], 403)
        for path in ("/links/all", "/search"):
            with self.subTest(route=path):
                self.assertTrue(self.reached("GET", path, "q=mic&lane=demo", key=crops))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "crops", "server": "farm", "operator": True})
        # lab forgotten: its lanes' keys open none of them
        before = len(self.routes.scopes)
        self.assertTrue(server._remote.forget_server("lab"))
        for method, path, query in (("POST", "/link", "from=m1&to=m6"), ("POST", "/unlink", "from=m1&to=m6"),
                                    ("GET", "/links", "box=m1"), ("GET", "/links/all", ""), ("GET", "/search", "q=mic")):
            with self.subTest(route=path, forgotten=True):
                self.assertEqual(call(self.gate, method, path, query, key=self.demo)[0], 401)
        self.assertEqual(len(self.routes.scopes), before)
        self.assertEqual(self.outer.scopes, [])

    def test_the_title_search_reaches_its_route_with_the_keys_own_lane(self):
        # the route answers the lane it is handed and nothing else, whatever
        # lane the request names (test_checked_links.py)
        for query in ("q=mic", "q=mic&project=notes", "q=mic&project=demo"):
            with self.subTest(query=query):
                self.assertTrue(self.reached("GET", "/titles", query, key=self.demo))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "demo", "server": "lab", "operator": True})
        self.assertEqual(call(self.gate, "GET", "/titles", "q=mic")[0], 401)
        self.assertEqual(call(self.gate, "POST", "/titles", "q=mic", key=self.demo)[0], 403)

    def test_an_attachment_is_opened_by_the_card_of_the_keys_own_lane(self):
        # the address names the file and no card, so the card comes in box=; the route serves the file only
        # when that card's messages name it (test_remote_lane_routes.py)
        for name in ("x.png", "1761600000000-plan.pdf", "1761600000000-my plan.png", "1761600000000-\u2026.png"):
            with self.subTest(name=name):
                self.assertTrue(self.reached("GET", "/uploads/" + name, "box=m1", key=self.demo))
                self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                                 {"lane": "demo", "server": "lab", "operator": True})
                self.assertTrue(self.reached("GET", "/uploads/" + name, "box=m6&download=1", key=self.demo))
        # a card of another project of the same server, of another server, the Mac's, the facilitator lane's,
        # one that is not on the board, none, or two
        # one, two or none: each refusal says how to ask, with the card's id, never only that the key is for
        # another project, which an agent took for "a server cannot open the person's pictures"
        before = len(self.routes.scopes)
        for query in ("box=m2", "box=m3", "box=m4", "box=m5", "box=nope", "box=", "", "project=demo", "box=m1&box=m6",
                      "box=m1&box=m2", "box=m2&box=m1", "project=demo&box=m2"):
            with self.subTest(query=query):
                self.assertEqual(call(self.gate, "GET", "/uploads/x.png", query, key=self.demo),
                                 (403, {"error": "an attachment opens through the card whose message names it: ask "
                                                 "again with that card's id, as /uploads/NAME?box=ID, ID being a card "
                                                 "of your own project"}), query)
        # a card's route keeps its own words
        self.assertEqual(call(self.gate, "POST", "/reply", "box=m2", key=self.demo),
                         (403, {"error": "this key is for another project"}))
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1", key="wrong")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1", key=self.server_key)[0], 401)
        # a lane's own card is the only one that opens it, whichever lane's key asks
        self.assertTrue(self.reached("GET", "/uploads/x.png", "box=m2", key=self.notes))
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1", key=self.notes)[0], 403)
        crops = server._remote.mint("crops", "farm")
        self.assertTrue(self.reached("GET", "/uploads/x.png", "box=m5", key=crops))
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1", key=crops)[0], 403)
        # only a GET of a name under /uploads/, and no other path that starts alike
        for method, path in (("POST", "/uploads/x.png"), ("PUT", "/uploads/x.png"), ("DELETE", "/uploads/x.png"),
                             ("HEAD", "/uploads/x.png"), ("GET", "/uploads"), ("GET", "/uploadsx/x.png"),
                             ("GET", "/upload"), ("POST", "/upload"), ("GET", "/Uploads/x.png"),
                             ("GET", "/x/uploads/x.png"), ("GET", "/laneimg/demo/x.png"), ("GET", "/navimg/x.png")):
            with self.subTest(route=path, method=method):
                self.assertEqual(call(self.gate, method, path, "box=m1", key=self.demo)[0], 403)
        self.assertEqual(len(self.routes.scopes), before + 2)
        # lab forgotten: its lanes' keys open no file
        self.assertTrue(server._remote.forget_server("lab"))
        before = len(self.routes.scopes)
        self.assertEqual(call(self.gate, "GET", "/uploads/x.png", "box=m1", key=self.demo)[0], 401)
        self.assertEqual(len(self.routes.scopes), before)
        self.assertEqual(self.outer.scopes, [])

    def test_what_reaches_the_routes_names_the_lane(self):
        self.assertTrue(self.reached("GET", "/wait", "project=demo", key=self.demo))
        self.assertEqual(self.routes.scopes[-1]["facilitator.remote"], {"lane": "demo", "server": "lab", "operator": True})
        self.assertEqual(self.outer.scopes, [])   # never through the Mac's guard or the phone's gate

    def proving(self, path, asked, sid="farm", secret=None, proof=None):
        """A call of the server's operator that proves itself, as board.door_post
        makes it: first with no proof, for a challenge, then proven over it (a
        poll holds for no time). (status, answer, nonce, raw answer, headers,
        challenge, raw body) of the second."""
        from agent_operator import board as wire
        secret = secret or self.farm_secret
        raw = json.dumps(asked).encode()
        query = "hold=0" if path == "/remote/link" else ""
        target = path + ("?" + query if query else "")
        nonce = wire.new_nonce()
        status, data, head = call(self.gate, "POST", path, query, body=raw, full=True,
                                  headers={wire.SERVER_HEADER: sid, wire.NONCE_HEADER: nonce})
        self.assertEqual(status, 401, data)
        challenge = json.loads(data)["challenge"]
        nonce = wire.new_nonce()
        proof = proof or wire.door_proof(secret, challenge, nonce, "POST", target, raw)
        status, data, head = call(self.gate, "POST", path, query, body=raw, full=True,
                                  headers={wire.SERVER_HEADER: sid, wire.NONCE_HEADER: nonce,
                                           wire.PROOF_HEADER: challenge + " " + proof})
        return status, json.loads(data), nonce, data, head, challenge, raw

    def sealed(self, nonce, method, target, status, data, head, secret=None):
        from agent_operator import board as wire
        return wire.sealed(secret or self.farm_secret, nonce, method, target, status, data,
                           head.get("x-facilitator-seal"))

    def test_the_servers_operators_key_reaches_the_routes_marked_its_own(self):
        status, said, nonce, data, head, _, _ = self.proving("/remote/join", {"board": "crops", "operator": True})
        self.assertEqual((status, said["status"]), (200, "ready"))
        self.assertTrue(self.sealed(nonce, "POST", "/remote/join", status, data, head))
        self.assertTrue(self.reached("GET", "/wait", "project=crops", key=said["key"]))
        self.assertEqual(self.routes.scopes[-1]["facilitator.remote"],
                         {"lane": "crops", "server": "farm", "operator": True})
        # it lets its lane's claim go, by the card, and reads its lane's cards, which the gate answers itself
        self.assertTrue(self.reached("POST", "/release", "box=m5", key=said["key"]))
        self.assertEqual(call(self.gate, "POST", "/release", "box=m1", key=said["key"])[0], 403)
        # and says its agent is writing on its lane's card, by the card, as this Mac's operator does
        self.assertTrue(self.reached("POST", "/agent-typing", "box=m5&claim=a1", key=said["key"]))
        self.assertEqual(call(self.gate, "POST", "/agent-typing", "box=m1&claim=a1", key=said["key"])[0], 403)
        before = len(self.routes.scopes)
        asked = []
        reading = staticmethod(lambda lane: asked.append(lane) or {"busy": {lane: None}, "boxes": []})
        with mock.patch.object(server._RemoteBoard, "lane_cards", reading):
            status, cards = call(self.gate, "GET", "/remote/cards", key=said["key"])
        self.assertEqual((status, cards, asked), (200, {"busy": {"crops": None}, "boxes": []}, ["crops"]))
        self.assertEqual(len(self.routes.scopes), before)
        # a key an agent joined for by hand, before only the operator worked a lane, opens nothing
        old = operator_link.new_key()
        server._remote._keys["notes"] = {"hash": operator_link.digest(old), "server": "lab", "ts": 1}
        before = len(self.routes.scopes)
        self.assertEqual(call(self.gate, "GET", "/wait", "project=notes", key=old)[0], 401)
        self.assertEqual(call(self.gate, "POST", "/reply", "box=m2", key=old)[0], 401)
        self.assertEqual(len(self.routes.scopes), before)

    # -- seal
    def test_the_operator_proves_itself_and_never_with_the_servers_key(self):
        from agent_operator import board as wire
        poll = json.dumps({"answers": [], "version": str(operator_link.PROJECT_VERSION)}).encode()
        # the server's key as a bearer opens neither the poll nor a join of a server whose operator has a
        # key of its own, the operator's or an agent's own
        self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", key=self.other_key, body=poll)[0], 403)
        for asked in ({"board": "crops", "operator": True}, {"board": "crops"}):
            refused = call(self.gate, "POST", "/remote/join", key=self.other_key, body=json.dumps(asked).encode())
            self.assertEqual(refused[0], 403)
            self.assertNotIn("key", refused[1])
        # a proven poll is answered, sealed, with the next challenge
        status, said, nonce, data, head, challenge, raw = self.proving("/remote/link", {"answers": [], "version": str(operator_link.PROJECT_VERSION)})
        self.assertEqual(status, 200, said)
        self.assertTrue(operator_link.CHALLENGE_SHAPE.fullmatch(said["challenge"]))
        self.assertTrue(self.sealed(nonce, "POST", "/remote/link?hold=0", status, data, head))
        self.assertFalse(self.sealed(nonce, "POST", "/remote/link?hold=0", status, data, head, secret="f" * 64))
        self.assertTrue(server._remote.starts_agents("farm"))
        # the same call made again, challenge and proof and all, is refused: a challenge is good once
        again = call(self.gate, "POST", "/remote/link", "hold=0", body=raw, full=True,
                     headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce,
                              wire.PROOF_HEADER: challenge + " " + wire.door_proof(
                                  self.farm_secret, challenge, nonce, "POST", "/remote/link?hold=0", raw)})
        self.assertEqual(again[0], 401)
        # a wrong proof, a proof made with another key, and a challenge made for another server are refused
        for proof in ("0" * 64, None):
            with self.subTest(proof=proof):
                got = self.proving("/remote/join", {"board": "crops", "operator": True},
                                   secret=None if proof else "f" * 64, proof=proof)
                self.assertEqual(got[0], 401)
                self.assertNotIn("key", got[1])
        made_for_lab = server._remote.mac_challenge("lab")
        nonce = wire.new_nonce()
        body = json.dumps({"board": "crops", "operator": True}).encode()
        got = call(self.gate, "POST", "/remote/join", body=body, headers={
            wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce, wire.PROOF_HEADER: made_for_lab + " " + wire.door_proof(
                self.farm_secret, made_for_lab, nonce, "POST", "/remote/join", body)})
        self.assertEqual(got[0], 401)
        # lab has no operator key: nothing proves itself for it
        self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", body=poll,
                              headers={wire.SERVER_HEADER: "lab", wire.NONCE_HEADER: wire.new_nonce()})[0], 401)

    def test_every_answer_to_a_call_naming_the_server_is_sealed(self):
        from agent_operator import board as wire
        key = self.proving("/remote/join", {"board": "crops", "operator": True})[1]["key"]
        for method, path, query, used, status in (
                ("GET", "/wait", "project=crops", key, 200),           # a route's own answer
                ("GET", "/remote/lane", "", key, 403),               # the gate's own: a route that is gone
                ("GET", "/wait", "project=demo", key, 403),            # another lane
                ("GET", "/state", "", key, 403),                     # not an agent's
                ("GET", "/wait", "project=crops", "made-up-key", 401)):  # a key the board no longer takes
            with self.subTest(path=path, status=status):
                nonce = wire.new_nonce()
                got = call(self.gate, method, path, query, key=used, full=True,
                           headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce})
                self.assertEqual(got[0], status)
                target = path + ("?" + query if query else "")
                self.assertTrue(self.sealed(nonce, method, target, got[0], got[1], got[2]))
                # bound to its call: not good for another nonce or another path
                self.assertFalse(self.sealed(wire.new_nonce(), method, target, got[0], got[1], got[2]))
                self.assertFalse(self.sealed(nonce, method, target + "x", got[0], got[1], got[2]))
        # a lane's key named with another server is not taken
        nonce = wire.new_nonce()
        got = call(self.gate, "GET", "/wait", "project=crops", key=key, full=True,
                   headers={wire.SERVER_HEADER: "lab", wire.NONCE_HEADER: nonce})
        self.assertEqual(got[0], 401)
        # with no nonce, nothing is sealed
        got = call(self.gate, "GET", "/remote/lane", key=key, full=True, headers={wire.SERVER_HEADER: "farm"})
        self.assertEqual(got[0], 403)
        self.assertNotIn("x-facilitator-seal", got[2])

    def test_a_forgotten_server_is_told_so_sealed_until_it_is_paired_again(self):
        from agent_operator import board as wire

        def asked():
            nonce = wire.new_nonce()
            got = call(self.gate, "POST", "/remote/link", body=b"{}", full=True,
                       headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce})
            return got[0], json.loads(got[1]), self.sealed(nonce, "POST", "/remote/link", *got)

        self.assertTrue(server._remote.forget_server("farm"))
        self.assertEqual(asked(), (401, {"error": "this server was forgotten: pair it again", "forgotten": True}, True))
        kept = json.loads((self.data / "remote" / "forgotten.json").read_text())
        self.assertEqual(kept, {"servers": {"farm": self.farm_secret}})
        self.assertEqual(os.stat(self.data / "remote" / "forgotten.json").st_mode & 0o077, 0)
        # after the board restarts too
        server._remote.stop()
        server._remote = operator_link.Remote(self.data, CLONE)
        server._remote.reload()
        self.assertEqual(asked()[1].get("forgotten"), True)
        # a server forgotten with no operator key of its own is not kept
        self.assertTrue(server._remote.forget_server("lab"))
        self.assertEqual(json.loads((self.data / "remote" / "forgotten.json").read_text())["servers"],
                         {"farm": self.farm_secret})
        # paired again, it is a server again: its new key proves it, the old one is over
        code = server._remote.new_code("farm")
        status, paired = self.pairing(code, {"home": "/home/you", "top": "/home/you"})
        self.assertEqual((status, paired["server"]), (200, "farm"))
        self.assertEqual(json.loads((self.data / "remote" / "forgotten.json").read_text())["servers"], {})
        status, said, nonce, data, head, _, _ = self.proving("/remote/link", {"answers": []},
                                                             secret=paired["operator_key"])
        self.assertEqual(status, 200, said)
        self.assertNotIn("forgotten", said)

    def test_a_missing_wrong_or_replaced_key_is_refused(self):
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key="wrong")[0], 401)
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key=self.server_key)[0], 401)
        fresh = server._remote.mint("demo", "lab")
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key=self.demo)[0], 401)
        self.assertTrue(self.reached("GET", "/wait", "project=demo", key=fresh))
        self.assertEqual(len(self.routes.scopes), 1)

    def test_the_lanes_state_route_a_listener_by_hand_read_is_gone(self):
        server._state["busy"]["demo"] = "m1"
        status, said = call(self.gate, "GET", "/remote/lane", key=self.demo)
        self.assertEqual(status, 403)
        self.assertNotIn("busy", said)
        self.nothing_behind()

    # -- magic
    def test_a_key_works_its_own_lanes_magic_boxes(self):
        for method, path in (("POST", "/magic"), ("POST", "/magic/close"), ("POST", "/magic/reopen"),
                             ("GET", "/magic")):
            with self.subTest(route=(method, path)):
                self.assertTrue(self.reached(method, path, "box=m1&kind=text", key=self.demo, body=b"words"))
                for box in ("m2", "m3", "m4", "nope"):
                    self.assertEqual(call(self.gate, method, path, "box=" + box + "&kind=text", key=self.demo,
                                          body=b"words"),
                                     (403, {"error": "this key is for another project"}))
                self.assertEqual(call(self.gate, method, path, "box=m1&box=m2&kind=text", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "kind=text", key=self.demo)[0], 403)
                for key in (None, "wrong", self.server_key):
                    self.assertEqual(call(self.gate, method, path, "box=m1&kind=text", key=key),
                                     (401, {"error": "this key is not known: join again"}))
        self.assertTrue(self.reached("POST", "/magic", "box=m2&kind=text", key=self.notes, body=b"words"))
        self.assertEqual(self.outer.scopes, [])

    def test_a_lanes_list_with_waiting_and_green_reaches_its_route_whole_for_its_own_lane_only(self):
        got = []

        async def route(scope, receive, send):
            body = b""
            while True:
                event = await receive()
                body += event.get("body", b"")
                if not event.get("more_body"):
                    break
            got.append((scope.get("facilitator.remote"), json.loads(body)))
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"{}"})

        gate = operator_link.RemoteGate(self.outer, server._RemoteBoard(), routes=route)
        told = {"run": "a" * 16, "seq": 1, "cards": ["m1", "m6"], "waiting": ["m6"], "green": {"m1": 12.3, "m6": 700.0}}
        self.assertEqual(call(gate, "POST", "/live-work", "project=demo", key=self.demo,
                              body=json.dumps(told).encode())[0], 200)
        self.assertEqual(got, [({"lane": "demo", "server": "lab", "operator": True}, told)])
        # a key is for its own lane's list alone, and no key is no list
        self.assertEqual(call(gate, "POST", "/live-work", "project=notes", key=self.demo, body=b"{}")[0], 403)
        self.assertEqual(call(gate, "POST", "/live-work", "project=demo", body=b"{}")[0], 401)
        self.assertEqual(len(got), 1)

    def test_the_magic_box_body_reaches_its_route_whole(self):
        got = []

        async def route(scope, receive, send):
            body = b""
            while True:
                event = await receive()
                body += event.get("body", b"")
                if not event.get("more_body"):
                    break
            got.append(len(body))
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"{}"})

        gate = operator_link.RemoteGate(self.outer, server._RemoteBoard(), routes=route)
        for size in (server.MAX_TEXT_BODY + 1, server.MAGIC_IMAGE_MAX, server.MAGIC_IMAGE_MAX + 1):
            with self.subTest(size=size):
                self.assertEqual(call(gate, "POST", "/magic", "box=m1&kind=image", key=self.demo,
                                      body=b"\x00" * size)[0], 200)
                self.assertEqual(got[-1], size)

    # -- routes
    def test_nothing_outside_the_agents_routes(self):
        for method, path in (("GET", "/state"), ("GET", "/m/state"), ("GET", "/navfile"),
                             ("GET", "/navfiles"), ("GET", "/laneimg/demo/a.png"), ("GET", "/magic/body"),
                             ("GET", "/magic/img"), ("POST", "/magic/body"),
                             ("GET", "/dirs"), ("GET", "/machines"), ("POST", "/mkdir"), ("POST", "/project"),
                             ("POST", "/remote/pair/new"), ("POST", "/remote/forget"), ("GET", "/remote/servers"),
                             ("POST", "/send"), ("POST", "/typing"), ("POST", "/discard"),
                             ("GET", "/history"), ("GET", "/limits"), ("GET", "/search/status"),
                             ("GET", "/"), ("GET", "/m"), ("POST", "/settings"), ("GET", "/log"),
                             ("GET", "/remote/pair"), ("POST", "/remote/setup"),
                             ("GET", "/profile"), ("POST", "/profile")):
            with self.subTest(route=path):
                self.assertEqual(call(self.gate, method, path, "project=demo&box=m1", key=self.demo)[0], 403)
                self.assertEqual(call(self.gate, method, path, "project=demo&box=m1")[0], 401)
        self.nothing_behind()

    # -- the door's own routes
    def test_the_setup_program_needs_no_key_and_is_the_skills_own(self):
        status, body = call(self.gate, "GET", "/remote/setup", raw=True)
        self.assertEqual(status, 200)
        # pair.py, with the SHA-256 of the files a pairing hands out written in
        written = b'\nFILES_SHA256 = "' + operator_link.files_digest(operator_link.bundle(CLONE)).encode() + b'"\n'
        self.assertIn(written, body)
        self.assertEqual(body.replace(written, operator_link.FILES_LINE),
                         (CLONE / operator_link.SETUP).read_bytes())
        self.nothing_behind()

    # -- updating a server that is paired
    def test_the_update_program_needs_no_key_and_is_the_skills_own(self):
        status, body = call(self.gate, "GET", "/remote/update", raw=True)
        self.assertEqual(status, 200)
        written = b'\nFILES_SHA256 = "' + operator_link.files_digest(operator_link.bundle(CLONE)).encode() + b'"\n'
        self.assertIn(written, body)
        self.assertEqual(body.replace(written, operator_link.FILES_LINE), (CLONE / operator_link.UPDATER).read_bytes())
        # the setup program is another program, with the same files in it
        self.assertNotEqual(body, call(self.gate, "GET", "/remote/setup", raw=True)[1])
        self.assertIn("app/agent_operator/update.py", operator_link.bundle(CLONE))
        self.nothing_behind()

    def test_an_operator_that_proves_itself_is_given_the_files_again_sealed(self):
        status, said, nonce, data, head, _, _ = self.proving("/remote/update", {"operator": "58"})
        self.assertEqual(status, 200, said)
        self.assertTrue(self.sealed(nonce, "POST", "/remote/update", status, data, head))
        self.assertEqual(said["files"], operator_link.bundle(CLONE))
        self.assertEqual(said["files_sha256"], operator_link.files_digest(said["files"]))
        self.assertEqual(said["agents"], operator_link.chosen_agents(self.data))
        self.assertEqual(said["python"], list(operator_link.PYTHON_MIN))
        # the pairing's own files, and no key: neither of this server's, nor any lane's
        for secret in (self.farm_secret, self.other_key, self.server_key, self.demo):
            self.assertNotIn(secret.encode(), data)
        self.assertNotIn("remote.json", said["files"])
        self.assertEqual(set(said), {"files", "files_sha256", "agents", "python"})
        self.nothing_behind()

    def test_the_agents_the_mac_chose_go_with_an_update(self):
        (self.data / "operator" / "agents").mkdir(parents=True)
        (self.data / "operator" / "agents" / "chosen.json").write_text(json.dumps({"claude": False, "codex": True}))
        status, said, *_ = self.proving("/remote/update", {})
        self.assertEqual((status, said["agents"]), (200, {"claude": False, "codex": True}))

    def test_an_update_is_refused_with_no_proof_a_wrong_one_or_a_replayed_one(self):
        from agent_operator import board as wire
        # no proof: turned away with a challenge, in a sealed answer, before any body is read
        nonce = wire.new_nonce()
        status, data, head = call(self.gate, "POST", "/remote/update", body=b"{}", full=True,
                                  headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce})
        self.assertEqual(status, 401)
        self.assertTrue(self.sealed(nonce, "POST", "/remote/update", status, data, head))
        self.assertRegex(json.loads(data)["challenge"], operator_link.CHALLENGE_SHAPE.pattern)
        self.assertNotIn(b"files", data)
        # a proof made with another key, and one that is wrong
        for proof, secret in ((None, "f" * 64), ("0" * 64, None)):
            with self.subTest(proof=proof):
                got = self.proving("/remote/update", {}, secret=secret, proof=proof)
                self.assertEqual(got[0], 401)
                self.assertNotIn("files", got[1])
                self.assertIn("challenge", got[1])
        # a proven call made again, challenge and all, is refused
        status, said, nonce, data, head, challenge, raw = self.proving("/remote/update", {})
        self.assertEqual(status, 200)
        again = call(self.gate, "POST", "/remote/update", body=raw, full=True,
                     headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce,
                              wire.PROOF_HEADER: challenge + " " + wire.door_proof(
                                  self.farm_secret, challenge, nonce, "POST", "/remote/update", raw)})
        self.assertEqual(again[0], 401)
        self.assertNotIn(b"files", again[1])
        # a challenge made for another server is refused
        made_for_lab = server._remote.mac_challenge("lab")
        nonce = wire.new_nonce()
        got = call(self.gate, "POST", "/remote/update", body=b"{}", full=True, headers={
            wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce,
            wire.PROOF_HEADER: made_for_lab + " " + wire.door_proof(
                self.farm_secret, made_for_lab, nonce, "POST", "/remote/update", b"{}")})
        self.assertEqual(got[0], 401)
        # a proof over another path does not carry
        nonce = wire.new_nonce()
        challenge = server._remote.mac_challenge("farm")
        got = call(self.gate, "POST", "/remote/update", body=b"{}", full=True, headers={
            wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce,
            wire.PROOF_HEADER: challenge + " " + wire.door_proof(
                self.farm_secret, challenge, nonce, "POST", "/remote/link", b"{}")})
        self.assertEqual(got[0], 401)
        self.nothing_behind()

    def test_an_update_is_not_for_a_key_sent_as_a_bearer_or_a_server_that_cannot_prove_itself(self):
        from agent_operator import board as wire
        # the server's key, a lane's key or none sent as a bearer is no operator
        for key in (self.other_key, self.server_key, self.demo, None):
            with self.subTest(key=key):
                status, said = call(self.gate, "POST", "/remote/update", key=key, body=b"{}")
                self.assertEqual(status, 401)
                self.assertNotIn("files", said)
        # lab was paired before there was an operator key, and a server the board does not know has none
        for sid in ("lab", "nobody"):
            with self.subTest(server=sid):
                nonce = wire.new_nonce()
                got = call(self.gate, "POST", "/remote/update", body=b"{}", full=True,
                           headers={wire.SERVER_HEADER: sid, wire.NONCE_HEADER: nonce})
                self.assertEqual(got[0], 401)
                self.assertNotIn(b"files", got[1])
                self.assertNotIn("x-facilitator-seal", got[2])
        self.nothing_behind()

    def test_a_server_forgotten_a_moment_ago_is_told_so_sealed_and_given_nothing(self):
        from agent_operator import board as wire
        self.assertTrue(server._remote.forget_server("farm"))
        nonce = wire.new_nonce()
        status, data, head = call(self.gate, "POST", "/remote/update", body=b"{}", full=True,
                                  headers={wire.SERVER_HEADER: "farm", wire.NONCE_HEADER: nonce})
        self.assertEqual((status, json.loads(data)), (401, {"error": "this server was forgotten: pair it again",
                                                              "forgotten": True}))
        self.assertTrue(self.sealed(nonce, "POST", "/remote/update", status, data, head))
        self.assertNotIn(b"files", data)

    def test_a_board_whose_files_are_missing_says_so_sealed(self):
        with mock.patch.object(server._remote, "update_answer", side_effect=OSError("gone")):
            status, said, nonce, data, head, *_ = self.proving("/remote/update", {})
        self.assertEqual((status, said["error"]), (503, "the files an update hands out are missing from the board"))
        self.assertTrue(self.sealed(nonce, "POST", "/remote/update", status, data, head))

    def pairing(self, code, asked=None, challenge=None):
        """A pairing through the gate as the setup program makes it: a first call
        for a challenge, then the proof of the code over it. (status, the answer
        opened when it is 200, else as given); the answer's bytes in self.heard."""
        if challenge is None:
            status, said = call(self.gate, "POST", "/remote/pair")
            self.assertEqual(status, 401, said)
            challenge = said["challenge"]
        nonce = secrets.token_hex(16)
        mine = 2 + secrets.randbelow((PAIR.DH_P - 1) // 2 - 2)
        half = "%0512x" % pow(PAIR.DH_G, mine, PAIR.DH_P)
        raw = json.dumps({**(asked or {"host": "x", "home": "/home/you", "top": "/home/you"}),
                          "share": half}).encode()
        proof = PAIR.pairing_proof(PAIR.code_key(code), challenge, nonce, "POST", "/remote/pair", raw)
        status, data = call(self.gate, "POST", "/remote/pair", body=raw, raw=True,
                            headers={operator_link.PAIRING_HEADER: challenge + " " + proof,
                                     operator_link.NONCE_HEADER: nonce})
        self.heard = data
        if status != 200:
            return status, json.loads(data)
        plain = PAIR.opened(PAIR.code_key(code), mine, challenge, nonce, half, json.loads(data))
        self.assertIsNotNone(plain, "the answer does not open with the code")
        return status, json.loads(plain)

    def test_a_pairing_code_trades_for_a_server_key_once(self):
        code = server._remote.new_code("bench")
        self.assertEqual(self.pairing("WRONG-WRONG-WRNG")[0], 401)
        status, said = self.pairing(code)
        self.assertEqual(status, 200)
        self.assertEqual((said["server"], said["name"]), ("bench", "bench"))
        self.assertEqual(server._remote.server_of_key(said["key"])["id"], "bench")
        for secret in (code, code.replace("-", ""), said["key"], said["operator_key"]):
            self.assertNotIn(secret.encode(), self.heard)
        self.assertEqual(self.pairing(code)[0], 401)
        self.nothing_behind()

    def test_pairing_a_server_again_ends_every_key_it_held_at_the_door(self):
        from agent_operator import board as wire
        poll = json.dumps({"answers": [], "version": str(operator_link.PROJECT_VERSION)}).encode()
        # lab is paired, then paired again with its operator's key, which joins for a lane
        status, first = self.pairing(server._remote.new_code("lab"))
        self.assertEqual((status, first["server"]), (200, "lab"))
        status, said, *_ = self.proving("/remote/join", {"board": "demo", "operator": True}, sid="lab",
                                        secret=first["operator_key"])
        self.assertEqual((status, said["status"]), (200, "ready"))
        old_lane = said["key"]
        self.assertTrue(self.reached("GET", "/wait", "project=demo&timeout=1", key=old_lane))
        # the keys it held before the first pairing are over already; the second ends the first's
        for key in (self.server_key, self.demo):
            self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key=key)[0], 401)
        status, second = self.pairing(server._remote.new_code("lab"))
        self.assertEqual((status, second["server"]), (200, "lab"))
        self.assertNotEqual(second["key"], first["key"])
        self.assertNotEqual(second["operator_key"], first["operator_key"])
        before = len(self.routes.scopes)
        # the old server key is no bearer: not for the link's poll, not for a join
        for key in (first["key"], self.server_key):
            self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", key=key, body=poll)[0], 401)
            self.assertEqual(call(self.gate, "POST", "/remote/join", key=key,
                                  body=json.dumps({"board": "demo"}).encode())[0], 401)
        self.assertIsNone(server._remote.server_of_key(first["key"]))
        # the old operator key proves neither a join nor a poll, and what answers is not sealed with it
        for path, asked in (("/remote/join", {"board": "demo", "operator": True}),
                            ("/remote/link", {"answers": [], "version": str(operator_link.PROJECT_VERSION)})):
            with self.subTest(path=path):
                status, said, nonce, data, head, *_ = self.proving(path, asked, sid="lab",
                                                                   secret=first["operator_key"])
                self.assertEqual(status, 401)
                self.assertNotIn("key", said)
                query = "?hold=0" if path == "/remote/link" else ""
                self.assertFalse(self.sealed(nonce, "POST", path + query, status, data, head,
                                             secret=first["operator_key"]))
                self.assertTrue(self.sealed(nonce, "POST", path + query, status, data, head,
                                            secret=second["operator_key"]))
        # the lane key it joined for is refused everywhere
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo&timeout=1", key=old_lane)[0], 401)
        self.assertEqual(call(self.gate, "POST", "/reply", "box=m1", key=old_lane)[0], 401)
        self.assertIsNone(server._remote.lane_of(old_lane))
        self.assertEqual(len(self.routes.scopes), before)
        # the new ones work
        self.assertEqual(server._remote.server_of_key(second["key"])["id"], "lab")
        status, said, *_ = self.proving("/remote/link", {"answers": []}, sid="lab", secret=second["operator_key"])
        self.assertEqual(status, 200, said)
        status, said, *_ = self.proving("/remote/join", {"board": "demo", "operator": True}, sid="lab",
                                        secret=second["operator_key"])
        self.assertEqual((status, said["status"]), (200, "ready"))
        self.assertTrue(self.reached("GET", "/wait", "project=demo&timeout=1", key=said["key"]))
        self.assertNotEqual(said["key"], old_lane)

    def test_a_pairing_asks_for_its_challenge_first(self):
        # a call with no proof, or one over a challenge the board did not make, is answered with a
        # challenge before its body is read; asking for one is no wrong code, however often
        for _ in range(operator_link.PAIR_TRIES + 2):
            status, said = call(self.gate, "POST", "/remote/pair", body=b"{")
            self.assertEqual(status, 401)
            self.assertRegex(said["challenge"], operator_link.CHALLENGE_SHAPE.pattern)
            self.assertIn("run the line again", said["error"])
        made_up = "%d.%s.%s" % (int(time.monotonic()), "a" * 32, "b" * 32)
        status, said = self.pairing("ANY-CODE", challenge=made_up)
        self.assertEqual(status, 401)
        self.assertIn("challenge", said)
        code = server._remote.new_code("bench")
        self.assertEqual(self.pairing(code)[0], 200)
        self.nothing_behind()

    def test_an_old_setup_program_that_sends_the_code_is_refused_and_spends_it(self):
        code = server._remote.new_code("bench")
        body = json.dumps({"host": "x", "home": "/home/you", "top": "/home/you"}).encode()
        status, said = call(self.gate, "POST", "/remote/pair", key=code, body=body)
        self.assertEqual(status, 403)
        self.assertEqual(said["error"], "this setup program is older than the board and sent the code in the "
                                        "open, so that code no longer works: run facilitator remote pair "
                                        "--name NAME on the Mac and run the new line it prints")
        self.assertNotIn("key", said)
        self.assertEqual(server._remote._codes, {})
        # the code went in the open, so it pairs nothing now, proven or not
        self.assertEqual(self.pairing(code)[0], 401)
        self.assertEqual(call(self.gate, "POST", "/remote/pair", key="MADE-UPCO-DEXX", body=body)[0], 403)
        self.assertEqual(sorted(s["id"] for s in server._remote.store.servers()), ["farm", "lab"])
        self.nothing_behind()

    def test_the_board_keeps_the_version_a_poll_carries(self):
        self.assertIsNone(server._remote.version_of("lab"))
        plain = json.dumps({"answers": []}).encode()
        call(self.gate, "POST", "/remote/link", "hold=0", key=self.server_key, body=plain)
        self.assertIsNone(server._remote.version_of("lab"), "an old link sends none")
        for bad in ("", "x" * 33, "1 2", 7, ["1"]):
            body = json.dumps({"answers": [], "version": bad}).encode()
            call(self.gate, "POST", "/remote/link", "hold=0", key=self.server_key, body=body)
            self.assertIsNone(server._remote.version_of("lab"), repr(bad))
        body = json.dumps({"answers": [], "version": "1"}).encode()
        self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", key=self.server_key, body=body)[0], 200)
        self.assertEqual(server._remote.version_of("lab"), "1")

    def test_the_links_poll_needs_the_servers_key(self):
        body = json.dumps({"answers": []}).encode()
        status, said = call(self.gate, "POST", "/remote/link", "hold=0", key=self.server_key, body=body)
        self.assertEqual((status, said), (200, {"asks": []}))
        self.assertTrue(server._remote.is_up("lab"))
        for key in (None, "wrong", self.demo):
            with self.subTest(key=key):
                self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", key=key, body=body)[0], 401)
        self.assertEqual(call(self.gate, "POST", "/remote/link", "hold=0", key=self.server_key, body=b"[")[0], 400)
        self.nothing_behind()

    # -- join
    def join(self, body):
        """The server's operator's join, proven: (status, answer)."""
        return self.proving("/remote/join", {**body, "operator": True})[:2]

    def bearer_join(self, body, key):
        """A join with a key as a bearer, as an agent started by hand made one."""
        return call(self.gate, "POST", "/remote/join", key=key, body=json.dumps(body).encode())

    def test_a_join_gives_the_lane_its_path_names_a_new_key(self):
        before = server._remote.mint("crops", "farm")
        status, said = self.join({"path": "/home/you/demo/src"})
        self.assertEqual(status, 200)
        self.assertEqual((said["status"], said["project"], said["server"]), ("ready", "crops", "farm"))
        self.assertEqual(server._remote.lane_of(said["key"]), ("crops", "farm"))
        self.assertIsNone(server._remote.lane_of(before))   # the lane's old key is over

    def test_a_join_by_repository_and_by_name(self):
        server._state["projects"][2]["git"] = "/home/you/crops/.git"
        self.assertEqual(self.join({"path": "/home/you/wt/x", "git": "/home/you/crops/.git"})[1]["project"], "crops")
        self.assertEqual(self.join({"board": "crops"})[1]["project"], "crops")

    def test_a_join_sees_only_its_own_servers_lanes(self):
        for asked in ({"board": "demo"}, {"board": "mine"}):
            with self.subTest(asked=asked):
                said = self.join(asked)[1]
                self.assertEqual(said["status"], "project_unknown")
                self.assertNotIn("key", said)
                self.assertEqual(said["available"], ["crops"])

    def test_a_join_with_the_servers_key_is_refused_and_a_wrong_key_is_401(self):
        for key in (self.server_key, self.other_key):
            for asked in ({"path": "/home/you/demo"}, {"board": "demo"}, {"board": "crops"}):
                with self.subTest(asked=asked):
                    status, said = self.bearer_join(asked, key)
                    self.assertEqual(status, 403)
                    self.assertNotIn("key", said)
        self.assertEqual(server._remote.lane_of(self.demo), ("demo", "lab"), "a refused join ended a lane's key")
        self.assertEqual(self.bearer_join({"path": "/home/you/demo"}, "wrong")[0], 401)
        self.assertEqual(self.bearer_join({"path": "/home/you/demo"}, self.demo)[0], 401)
        self.assertEqual(call(self.gate, "POST", "/remote/join", body=b"{}")[0], 401)

    def test_the_operators_join_takes_a_lane_in_use(self):
        server._waiters["crops"] = 1
        said = self.join({"board": "crops"})[1]
        self.assertEqual(said["status"], "ready")
        self.assertTrue(said["key"])
        server._waiters["crops"] = 0
        server._state["busy"]["crops"] = "m5"
        said = self.join({"board": "crops"})[1]
        self.assertEqual(said["status"], "ready")
        self.assertTrue(said["key"])

    def profile(self, **fields):
        server.PROFILE_PATH.write_text(json.dumps({
            "email": "person@example.invalid", "email_yes": True, "work": "garden notes",
            "time_zone": "Europe/Madrid", "picture": 20, **fields}))

    def test_a_ready_join_carries_the_first_name_and_nothing_else_of_the_profile(self):
        for given, first in (("Ada", "Ada"), ("Ada Lovelace", "Ada"), ("  ada  ", "ada"),
                             ("María José García", "María"), ("Ада Лавлейс", "Ада")):
            with self.subTest(name=given):
                self.profile(name=given)
                status, said = self.join({"board": "crops"})
                self.assertEqual((status, said["status"], said["name"]), (200, "ready", first))
                self.assertEqual(sorted(said), ["key", "name", "project", "server", "status"])
        for given in ("", "   ", None, "A\x07da"):
            with self.subTest(name=given):
                self.profile(name=given)
                said = self.join({"board": "crops"})[1]
                self.assertEqual(said["status"], "ready")
                self.assertNotIn("name", said)
        self.profile()
        self.assertNotIn("name", self.join({"board": "crops"})[1])
        server.PROFILE_PATH.unlink()
        self.assertNotIn("name", self.join({"board": "crops"})[1])

    def test_a_join_that_gets_no_key_gets_no_name(self):
        self.profile(name="Ada Lovelace")
        self.assertNotIn("name", self.join({"board": "mine"})[1])
        self.assertNotIn("name", self.bearer_join({"path": "/home/you/demo"}, self.server_key)[1])
        self.assertEqual(self.bearer_join({"path": "/home/you/demo"}, "wrong")[0], 401)

    # -- marks
    def test_a_door_request_is_never_local_or_the_phones(self):
        scope = {"server": operator_link.SERVER_MARK,
                 "headers": [(b"host", b"127.0.0.1:%d" % server.PORT)]}
        self.assertEqual(server._local_request(scope), (False, False))
        self.assertFalse(server._via_gate(scope))

    def test_a_request_on_the_boards_own_ports_passes_to_its_guards(self):
        status, said = call(self.gate, "GET", "/state", door=False)
        self.assertEqual((status, said), (200, {"reached": "guards"}))
        self.assertEqual(self.routes.scopes, [])
        self.assertNotIn("facilitator.remote", self.outer.scopes[-1])
        # a key on the board's own port means nothing to the gate
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key=self.demo, door=False)[1],
                         {"reached": "guards"})

    def test_a_board_keeping_no_servers_refuses_the_door(self):
        server._remote.stop()
        server._remote = None
        self.assertEqual(call(self.gate, "GET", "/wait", "project=demo", key=self.demo)[0], 503)

    # -- logs
    def test_no_key_or_code_reaches_the_log(self):
        # the lines as the board's own formatter writes them, caught here: the
        # logger is shared by every test file loaded in one run, and another's
        # teardown may take the board's file handler away
        import io
        caught = io.StringIO()
        handler = logging.StreamHandler(caught)
        handler.setFormatter(server.JsonLineFormatter())
        log = logging.getLogger("facilitator")
        was = log.level
        log.addHandler(handler)
        log.setLevel(logging.DEBUG)
        server._remote.note = lambda kind, **fields: server._info(kind, **fields)
        code = server._remote.new_code("x")
        try:
            said = self.join({"path": "/home/you/demo"})[1]
            call(self.gate, "GET", "/wait", "project=notes", key=said["key"])
            call(self.gate, "GET", "/state", key=said["key"])
            call(self.gate, "GET", "/wait", "project=demo", key="made-up-key")
            self.bearer_join({"path": "/x"}, "made-up-server-key")
            self.bearer_join({"path": "/home/you/demo"}, self.server_key)
            body = json.dumps({"host": "x", "home": "/home/you", "top": "/home/you"}).encode()
            call(self.gate, "POST", "/remote/pair", key="MADE-UPCO-DEXX", body=body)
            self.pairing("MADE-UPCO-DEXY")
            paired = self.pairing(code)[1]
            call(self.gate, "POST", "/remote/link", "hold=0", key=paired["key"], body=b'{"answers": []}')
            self.proving("/remote/join", {"board": "crops", "operator": True})
            self.proving("/remote/join", {"board": "crops", "operator": True}, secret="f" * 64)
            server._remote.status()
        finally:
            log.removeHandler(handler)
            log.setLevel(was)
        for handler in logging.getLogger("facilitator").handlers:
            handler.flush()
        text = caught.getvalue() + "".join(p.read_text() for p in Path(_logs).glob("*") if p.is_file())
        self.assertIn("remoterefused", text)
        self.assertIn("remotejoin", text)
        self.assertIn("remotepaired", text)
        for secret in (self.server_key, self.other_key, self.demo, self.notes, said["key"], paired["key"],
                       "made-up-key", "made-up-server-key", code, code.replace("-", ""), "MADE-UPCO-DEXX",
                       self.farm_secret, paired["operator_key"]):
            self.assertNotIn(secret, text)
            self.assertNotIn(operator_link.digest(secret), text)

    def test_a_refused_attachment_is_named_by_its_prefix_and_never_by_its_file(self):
        import io
        caught = io.StringIO()
        handler = logging.StreamHandler(caught)
        handler.setFormatter(server.JsonLineFormatter())
        log = logging.getLogger("facilitator")
        was = log.level
        log.addHandler(handler)
        log.setLevel(logging.DEBUG)
        name = "1761600000000-plantedscan-of-the-clinic.pdf"
        try:
            for method, key, query in (("GET", self.demo, "box=m2"), ("GET", self.demo, ""), ("GET", self.demo, "box=nope"),
                                       ("GET", self.demo, "box=m1&box=m2"), ("POST", self.demo, "box=m1"),
                                       ("GET", None, "box=m1"), ("GET", "wrong", "box=m1"),
                                       ("GET", self.server_key, "box=m1")):
                call(self.gate, method, "/uploads/" + name, query, key=key)
        finally:
            log.removeHandler(handler)
            log.setLevel(was)
        for handler in logging.getLogger("facilitator").handlers:
            handler.flush()
        text = caught.getvalue() + "".join(p.read_text() for p in Path(_logs).glob("*") if p.is_file())
        lines = [json.loads(line) for line in caught.getvalue().splitlines() if "remoterefused" in line]
        # a refusal of the lane, of the route (POST) and of the key, each once in its window, all named /uploads/
        self.assertEqual(sorted((line["reason"], line["route"]) for line in lines),
                         [("key", "/uploads/"), ("lane", "/uploads/"), ("route", "/uploads/")])
        for part in (name, "plantedscan", "clinic", "1761600000000"):
            self.assertNotIn(part, text)


class FakeTransport:
    """Enough of a transport for the board's protocol to take a connection:
    its own end on a real socket, and a peer named here."""

    def __init__(self, sock, peer):
        self.sock, self.peer, self.aborted = sock, peer, False

    def get_extra_info(self, name, default=None):
        return {"socket": self.sock, "sockname": self.sock.getsockname(), "peername": self.peer}.get(name, default)

    def abort(self):
        self.aborted = True

    def close(self):
        self.aborted = True

    def is_closing(self):
        return self.aborted


class DoorConnections(unittest.TestCase):
    """BoardProtocol taking a connection on the door and on the board's own
    port, with the door's port set to a socket of this test's."""

    def setUp(self):
        import uvicorn
        from uvicorn.server import ServerState
        self.loop = asyncio.new_event_loop()
        config = uvicorn.Config(app=Seen("x"), http=server.BoardProtocol, lifespan="off")
        config.load()
        self.make = lambda: server.BoardProtocol(config=config, server_state=ServerState(), app_state={},
                                                 _loop=self.loop)
        self.door = socket.socket()
        self.door.bind(("127.0.0.1", 0))
        self.other = socket.socket()
        self.other.bind(("127.0.0.1", 0))
        self.saved = server.DOOR_PORT, server.DOOR_LOOPBACK
        server.DOOR_PORT, server.DOOR_LOOPBACK = self.door.getsockname()[1], False

    def tearDown(self):
        server.DOOR_PORT, server.DOOR_LOOPBACK = self.saved
        self.door.close()
        self.other.close()
        self.loop.close()

    def take(self, sock, peer):
        proto, transport = self.make(), FakeTransport(sock, peer)
        proto.connection_made(transport)
        if proto._first_timer is not None:
            proto._first_timer.cancel()
        return proto, transport

    def test_a_door_connection_from_the_tailnet_is_marked(self):
        proto, transport = self.take(self.door, ("100.64.1.2", 50000))
        self.assertFalse(transport.aborted)
        self.assertEqual(proto.server, operator_link.SERVER_MARK)

    def test_a_door_connection_from_outside_the_tailnet_is_cut_unread(self):
        for peer in ("192.168.1.30", "10.0.0.9", "8.8.8.8", "127.0.0.1"):
            with self.subTest(peer=peer):
                proto, transport = self.take(self.door, (peer, 50000))
                self.assertTrue(transport.aborted)
                self.assertNotEqual(proto.server, operator_link.SERVER_MARK)

    def test_a_loopback_door_is_for_a_test_board_alone(self):
        server.DOOR_LOOPBACK = True
        proto, transport = self.take(self.door, ("127.0.0.1", 50000))
        self.assertFalse(transport.aborted)
        self.assertEqual(proto.server, operator_link.SERVER_MARK)

    def test_only_a_door_connection_closes_in_stages(self):
        proto, transport = self.take(self.door, ("100.64.1.2", 50000))
        self.assertIsInstance(proto.transport, server._DoorTransport)
        self.assertEqual(proto.transport.get_extra_info("peername"), ("100.64.1.2", 50000))
        proto.transport.abort()
        self.assertTrue(transport.aborted)
        proto, transport = self.take(self.other, ("127.0.0.1", 50000))
        self.assertIs(proto.transport, transport)

    def test_a_close_after_the_caller_reset_ends_at_once(self):
        # the caller's reset came between the answer's last write and the close:
        # the half close fails as the system's shutdown does on a reset socket
        class Reset:
            closed = False

            def is_closing(self):
                return self.closed

            def resume_reading(self):
                pass

            def write_eof(self):
                raise OSError("Socket is not connected")

            def close(self):
                self.closed = True

        transport = Reset()
        stand_in = server._DoorTransport(transport, self.loop, lambda: True)
        stand_in.close()
        self.assertTrue(transport.closed)
        self.assertIsNone(stand_in._timer)

    def test_a_connection_on_another_port_is_the_boards_own(self):
        proto, transport = self.take(self.other, ("127.0.0.1", 50000))
        self.assertFalse(transport.aborted)
        self.assertEqual(proto.server, ("127.0.0.1", self.other.getsockname()[1]))


class DoorClose(unittest.TestCase):
    """The door's connections closing after an answer given before the call
    was all in: uvicorn run in this process on a loopback socket with the
    board's protocol and the real RemoteGate, raw sockets as the callers."""

    def setUp(self):
        import threading
        import uvicorn
        Gate.setUp(self)
        self.saved = server.DOOR_PORT, server.DOOR_LOOPBACK, server.DOOR_LINGER_BYTES, server.DOOR_LINGER_WAIT
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]
        server.DOOR_PORT, server.DOOR_LOOPBACK = self.port, True
        self.errors = []
        outer = self

        class Catch(logging.Handler):
            def emit(self, record):
                if record.levelno >= logging.ERROR:
                    outer.errors.append(record.getMessage())

        self.catch = Catch()
        self.watched = [logging.getLogger(n) for n in ("uvicorn", "uvicorn.error", "facilitator")]
        for log in self.watched:
            log.addHandler(self.catch)
        config = uvicorn.Config(app=self.gate, http=server.BoardProtocol, lifespan="off", log_level="critical")
        self.srv = server.BoardServer(config)
        self.thread = threading.Thread(target=lambda: self.srv.run(sockets=[self.sock]), daemon=True)
        self.thread.start()
        deadline = time.time() + 10
        while not self.srv.started and time.time() < deadline:
            time.sleep(0.01)
        self.assertTrue(self.srv.started)

    def tearDown(self):
        self.stop()
        for log in self.watched:
            log.removeHandler(self.catch)
        server.DOOR_PORT, server.DOOR_LOOPBACK, server.DOOR_LINGER_BYTES, server.DOOR_LINGER_WAIT = self.saved
        self.sock.close()
        Gate.tearDown(self)

    def stop(self):
        self.srv.should_exit = True
        self.thread.join(15)

    def connect(self):
        caller = socket.create_connection(("127.0.0.1", self.port))
        caller.settimeout(5)
        return caller

    def head(self, method, path, length, headers=None):
        lines = ["%s %s HTTP/1.1" % (method, path), "Host: 100.101.102.103:8870",
                 "Content-Type: application/json", "Content-Length: %d" % length]
        lines += ["%s: %s" % (k, v) for k, v in (headers or {}).items()]
        return ("\r\n".join(lines) + "\r\n\r\n").encode()

    def whole(self, got):
        """The status and whether the answer came whole: its head, and its
        content-length of body."""
        head, _, body = got.partition(b"\r\n\r\n")
        length = [int(line.split(b":")[1]) for line in head.split(b"\r\n") if line.lower().startswith(b"content-length")]
        return int(head.split()[1]), bool(length) and len(body) == length[0]

    def read_whole(self, caller):
        got = b""
        while not got or not self.whole(got)[1]:
            more = caller.recv(65536)
            self.assertTrue(more, got)
            got += more
        return got

    def read_to_end(self, caller):
        got = b""
        while True:
            more = caller.recv(65536)
            if not more:
                return got
            got += more

    def refused_calls(self):
        nonce = "a" * 32
        named = {"x-facilitator-server": "farm", "x-facilitator-nonce": nonce}
        return [("POST", operator_link.UPDATE_TARGET, named), ("POST", "/remote/link?hold=0", named),
                ("POST", "/remote/join", named), ("POST", "/remote/pair", {"x-facilitator-nonce": nonce}),
                ("POST", "/reply", {"Authorization": "Bearer " + "z" * 40})]

    def test_a_call_turned_away_before_its_body_came_is_answered_whole_and_closed_cleanly(self):
        body = b'{"answers": []}'
        for method, path, headers in self.refused_calls():
            for n in range(5):
                with self.subTest(path=path, n=n):
                    caller = self.connect()
                    caller.sendall(self.head(method, path, len(body), headers))
                    time.sleep(0.03)
                    caller.sendall(body)
                    got = self.read_to_end(caller)   # a reset raises ConnectionResetError
                    caller.close()
                    status, whole = self.whole(got)
                    self.assertIn(status, (401, 403))
                    self.assertTrue(whole, got)

    def test_a_call_all_in_before_its_answer_closes_at_once(self):
        method, path, headers = self.refused_calls()[0]
        body = b'{"answers": []}'
        caller = self.connect()
        caller.sendall(self.head(method, path, len(body), headers) + body)
        self.read_whole(caller)   # taken and answered, so an empty list below is the close, not a late accept
        deadline = time.time() + 1
        while self.srv.server_state.connections and time.time() < deadline:
            time.sleep(0.01)
        self.assertEqual(len(self.srv.server_state.connections), 0)
        caller.close()

    def test_a_caller_that_keeps_sending_is_cut_at_the_cap(self):
        server.DOOR_LINGER_BYTES = 64 * 1024
        method, path, headers = self.refused_calls()[0]
        caller = self.connect()
        caller.sendall(self.head(method, path, 100 * 1024 * 1024, headers))
        got, began, ended = b"", time.time(), None
        import select
        try:
            while time.time() - began < 8:
                caller.sendall(b"x" * 8192)
                if select.select([caller], [], [], 0)[0]:
                    more = caller.recv(65536)
                    if not more:
                        ended = time.time()
                        break
                    got += more
        except (ConnectionResetError, BrokenPipeError):
            ended = time.time()
        caller.close()
        self.assertIsNotNone(ended)
        self.assertLess(ended - began, 5)
        self.assertTrue(self.whole(got)[1], got)

    def test_a_caller_that_stops_sending_is_cut_at_the_wait(self):
        server.DOOR_LINGER_WAIT = 0.5
        method, path, headers = self.refused_calls()[0]
        caller = self.connect()
        began = time.time()
        caller.sendall(self.head(method, path, 1000, headers) + b"x" * 10)
        got = self.read_whole(caller)
        self.assertLess(time.time() - began, 0.2)
        self.assertEqual(self.read_to_end(caller), b"")   # the board's half close
        self.assertEqual(len(self.srv.server_state.connections), 1)
        while self.srv.server_state.connections and time.time() - began < 5:
            time.sleep(0.01)
        gone = time.time() - began
        self.assertGreater(gone, 0.4)
        self.assertLess(gone, 2)
        caller.close()

    def test_a_stop_ends_a_lingering_connection(self):
        method, path, headers = self.refused_calls()[0]
        caller = self.connect()
        caller.sendall(self.head(method, path, 1000, headers) + b"x" * 10)
        got = self.read_whole(caller)
        began = time.time()
        self.stop()
        self.assertFalse(self.thread.is_alive())
        self.assertEqual(len(self.srv.server_state.connections), 0)
        self.assertEqual(self.read_to_end(caller), b"")
        self.assertLess(time.time() - began, 5)
        caller.close()
        self.assertEqual(self.errors, [])


class DoorPort(unittest.TestCase):
    """Where the door listens, read once at the board's start."""

    def test_a_test_board_has_a_door_only_when_named_and_only_on_loopback(self):
        saved = {k: os.environ.get(k) for k in ("FACILITATOR_TEST_PORT", "FACILITATOR_TEST_AGENT_PORT")}
        try:
            os.environ["FACILITATOR_TEST_PORT"] = str(server.PORT)
            os.environ.pop("FACILITATOR_TEST_AGENT_PORT", None)
            self.assertEqual(server._door_port(), (None, True))
            os.environ["FACILITATOR_TEST_AGENT_PORT"] = "40123"
            self.assertEqual(server._door_port(), (40123, True))
            # never one of the board's own pair, which the door is told apart from
            for taken in (server.PORT, server.BRIDGE_PORT):
                os.environ["FACILITATOR_TEST_AGENT_PORT"] = str(taken)
                self.assertEqual(server._door_port(), (None, False))
        finally:
            for k, v in saved.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


if __name__ == "__main__":
    unittest.main()
