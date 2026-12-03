"""Headless tickets, the board's half (server.py, "headless tickets"; operator_link.py's
door), driven through the board's own application with the lane's clock in the
test's hands.

  list      a board from before has an empty list and its counter; the operator
            makes a turn ticket once for an operation, and only with its mark and
            for a project of this Mac (or through its own door)
  hidden    no reading, list, search, title, link, tag, schedule, push, rule event
            or count holds a ticket, and no agent route reaches one
  green     /live-work raises and lowers a turn ticket's flag, a lapsed list or a
            quiet lane takes it down, and the green time and rows follow
  events    the operator's events on a ticket are written on it and make no board
            event; an Omni ticket's are written on its request as well
  requests  the board's rule opens a request on an Omni ticket's message, the
            agent's call corrects it, the clock reads the request's time on the
            Mac and the phone
  thread    GET /thread reads a ticket: its rows and its request's messages
  life      a ticket's list is saved, follows its host into the Bin and out of it,
            goes with a card deleted for good, and is kept short

The server is loaded as a module, every file it writes moved into a temporary
folder.

    python3 -B -m unittest tests/test_headless_tickets.py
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
LOGS = Path(tempfile.mkdtemp(prefix="headless-tickets-logs-"))


def _load_server():
    os.environ["FACILITATOR_LOG_DIR"] = str(LOGS)
    spec = importlib.util.spec_from_file_location("facilitator_server_headless_tickets", ROOT / "server.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


S = _load_server()


def tearDownModule():
    shutil.rmtree(LOGS, ignore_errors=True)


PAGE_READ = {"sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
             "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141"}
PAGE_WRITE = {**PAGE_READ, "origin": f"http://127.0.0.1:{S.PORT}"}
CURL = {"user-agent": "curl/8.7.1", "accept": "*/*"}
OPERATOR = {**CURL, "x-facilitator-nonce": "ab" * 16}
PHONE = ("127.0.0.1", S.BRIDGE_PORT)
RUN = "9f2c4e1a7b3d5f60"
NAME = "claude"
OP = "op-0123456789abcdef"


def scope_of(method, path, query="", headers=None, server=None, remote=None):
    head = {"host": f"127.0.0.1:{S.PORT}", **(headers or {})}
    scope = {"type": "http", "method": method, "path": path, "query_string": query.encode(),
             "http_version": "1.1", "scheme": "http", "client": ("127.0.0.1", 50000),
             "server": server or ("127.0.0.1", S.PORT), "root_path": "",
             "headers": [(k.encode(), v.encode()) for k, v in head.items()]}
    if remote is not None:
        scope["facilitator.remote"] = remote
    return scope


async def ask(app, method, path, query="", body=b"", headers=None, server=None, until=None, remote=None):
    """One request through app: (status, answer). until, when given, holds the
    connection open until it is set, as a listener's long poll is held."""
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

    await app(scope_of(method, path, query, headers, server, remote), receive, send)
    status = next((m["status"] for m in sent if m["type"] == "http.response.start"), None)
    data = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    try:
        return status, json.loads(data) if data else None
    except ValueError:
        return status, data


class Tickets(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="headless-tickets-run-")).resolve()
        (self.dir / "seed.json").write_text(json.dumps({"title": "tickets", "items": [
            {"id": "m1", "bucket": "meta", "title": "Omni Ticket #1", "project": "facilitator"},
            {"id": "m2", "bucket": "meta", "title": "A plain card", "project": "facilitator"},
            {"id": "m3", "bucket": "meta", "title": "Omni Ticket #2", "project": "facilitator"},
        ]}))
        self.paths = mock.patch.multiple(
            S, STATE_PATH=self.dir / "state.json", TRANSCRIPT_PATH=self.dir / "transcript.jsonl",
            SEED_PATH=self.dir / "seed.json", MAGIC_DIR=self.dir / "magic-boxes",
            UPLOADS=self.dir / "uploads", OLD_UPLOADS=self.dir / "uploads-old",
            SETTINGS_PATH=self.dir / "settings.json", PROFILE_PATH=self.dir / "profile.json",
            TYPING_HOLD=0.0)
        self.paths.start()
        self.now = 1_000_000.0
        self.clock = mock.patch.object(S, "_lane_now", lambda: self.now)
        self.clock.start()
        self.start = S._lane_start
        S._lane_start = self.now
        S._lane_heard.clear()
        S._live_work.clear()
        S._load()
        S._state["projects"] = [{"id": "demo", "name": "demo", "dir": "/home/you/demo", "server": "lab"}]
        S._register_lane("demo")
        for field, empty in (("busy", None), ("claimed", []), ("busy_ts", 0.0), ("ack", None)):
            S._state[field].setdefault("demo", empty)
        for lane in S.LANES:
            S._waiters[lane] = 0
            S._last_wait[lane] = 0.0
        S._save()
        self.app = S.build_app()
        self.seq = 0

    def tearDown(self):
        self.clock.stop()
        self.paths.stop()
        S._lane_start = self.start
        S._lane_heard.clear()
        S._live_work.clear()
        shutil.rmtree(self.dir, ignore_errors=True)

    # -- callers
    def agent(self, method, path, query="", body=b"", headers=None, remote=None):
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, headers or CURL, remote=remote))

    def operator(self, method, path, query="", body=b"", remote=None):
        return self.agent(method, path, query, body, OPERATOR, remote)

    def page(self, method, path, query="", body=b""):
        body = body.encode() if isinstance(body, str) else body
        return asyncio.run(ask(self.app, method, path, query, body, PAGE_READ if method == "GET" else PAGE_WRITE))

    def phone_state(self):
        status, board = asyncio.run(ask(self.app, "GET", "/m/state", "", headers=PAGE_READ, server=PHONE))
        self.assertEqual(status, 200)
        return board

    def wait(self):
        """What the lane's listener is handed, the connection held open until the board has answered."""
        async def listen():
            done = asyncio.Event()
            task = asyncio.ensure_future(ask(self.app, "GET", "/wait", f"project=facilitator&timeout=2&agent={NAME}",
                                             b"", CURL, until=done))
            try:
                return await asyncio.wait_for(asyncio.shield(task), 5)
            finally:
                done.set()
        status, got = asyncio.run(listen())
        self.assertEqual(status, 200, got)
        return got

    # -- helpers
    def say(self, text="Please do more.", bid="m1"):
        """The person writes on a card."""
        status, said = self.page("POST", "/send", f"box={bid}", text)
        self.assertEqual(status, 200, said)
        time.sleep(0.005)
        return said

    def answer(self, text="Here is the answer.", bid="m1"):
        """The lane's agent is handed the card and replies, so the card is the person's turn."""
        claim = self.wait()
        self.assertEqual(claim["box"], bid)
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/reply", f"box={bid}", text)[0], 200)
        time.sleep(0.005)

    def live(self, cards=(), turns=None, events=None, project="facilitator", waiting=None, paused=None):
        self.seq += 1
        body = {"run": RUN, "seq": self.seq, "cards": list(cards)}
        if paused is not None:
            body["paused"] = list(paused)
        if turns is not None:
            body["turns"] = list(turns)
        if events is not None:
            body["events"] = events
        if waiting is not None:
            body["waiting"] = list(waiting)
        status, said = self.operator("POST", "/live-work", f"project={project}", json.dumps(body))
        self.assertEqual(status, 200, said)
        return said

    def make(self, kind="handoff", op=OP, project="facilitator"):
        status, said = self.operator("POST", "/headless", f"project={project}&kind={kind}&op={op}")
        self.assertEqual(status, 200, said)
        return said["id"]

    def ticket(self, tid):
        with S._lock:
            return json.loads(json.dumps(S._ticket(tid)))

    def card(self, bid):
        with S._lock:
            return json.loads(json.dumps(S._box(bid)))

    def rows(self, *kinds, box=None):
        rows = [json.loads(line) for line in S.TRANSCRIPT_PATH.read_text().splitlines() if line.strip()] \
            if S.TRANSCRIPT_PATH.exists() else []
        return [r for r in rows if (not kinds or r.get("kind") in kinds) and (box is None or r.get("box") == box)]

    def desk(self, bid="m1"):
        status, board = self.page("GET", "/state")
        self.assertEqual(status, 200)
        return next(b for b in board["boxes"] if b["id"] == bid)

    def phone(self, bid="m1"):
        return next(b for b in self.phone_state()["boxes"] if b["id"] == bid)

    def thread(self, tid, n=200, by=None):
        status, said = self.agent("GET", "/thread", f"box={tid}&n={n}")
        self.assertEqual(status, 200, said)
        return said

    def request_call(self, way, bid="m1", name=NAME):
        return self.agent("POST", "/request", f"box={bid}&as={way}&agent={name}")

    def backdate_green(self, tid, seconds):
        """Say the ticket's current green stretch began that long ago."""
        with S._lock:
            S._ticket(tid)["green_ts"] = time.time() - seconds
            S._save()

    def restart(self):
        S._load()
        with S._lock:
            S._state["busy"] = {lane: None for lane in S.LANES}
            S._state["claimed"] = {lane: [] for lane in S.LANES}
            S._state["ack"] = {lane: None for lane in S.LANES}
            S._save()

    # -- list
    def test_a_board_from_before_gets_an_empty_list_and_its_counter(self):
        state = json.loads(S.STATE_PATH.read_text())
        state.pop("headless", None)
        state.pop("next_hid", None)
        S.STATE_PATH.write_text(json.dumps(state))
        S._load()
        self.assertEqual((S._state["headless"], S._state["next_hid"]), ([], 1))
        # an entry that is no ticket is dropped, and the counter stays above every id kept
        state["headless"] = [{"id": "h7", "kind": "wake"}, "junk", {"id": "m3"}, {"kind": "wake"}, {"id": "h0"}]
        state["next_hid"] = "three"
        S.STATE_PATH.write_text(json.dumps(state))
        S._load()
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h7"])
        self.assertEqual(S._state["next_hid"], 8)

    def test_the_operators_ask_is_sealed_and_the_agents_call_is_not(self):
        """The operator acts on no ticket id it cannot check as the board's; the agent's own call is no operator's."""
        self.assertIn(("POST", "/headless"), S.operator_link.SEALED_ROUTES)
        self.assertNotIn(("POST", "/request"), S.operator_link.SEALED_ROUTES)
        self.assertEqual(S.LANE_ROUTES["/headless"], "project")
        self.assertEqual(S.LANE_ROUTES["/request"], "box")
        self.assertEqual(sorted(r.path for r in S.ROUTES if getattr(r, "path", None) in ("/headless", "/request")),
                         ["/headless", "/request"])

    def test_the_operator_makes_a_ticket_and_a_retry_under_the_same_op_makes_no_second(self):
        status, said = self.operator("POST", "/headless", f"project=facilitator&kind=handoff&op={OP}")
        self.assertEqual((status, said), (200, {"ok": True, "id": "h1"}))
        again = self.operator("POST", "/headless", f"project=facilitator&kind=handoff&op={OP}")
        self.assertEqual(again[0], 200)
        self.assertEqual((again[1]["id"], again[1].get("replayed")), ("h1", True))
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1"])
        self.assertEqual(self.make("wake", op="op-another-one-0001"), "h2")
        t = self.ticket("h1")
        self.assertEqual((t["kind"], t["project"], t["by"], t["green_sum"]), ("handoff", "facilitator", "operator", 0.0))
        self.assertEqual(S._state["next_hid"], 3)
        [row] = self.rows("ticket", box="h1")
        self.assertEqual((row["ticket"], row["by"], row["project"]), ("handoff", "operator", "facilitator"))
        # a ticket is never a card: it writes no create row and is on no card's lists
        self.assertEqual(self.rows("create", box="h1"), [])
        self.assertIsNone(S._box("h1"))

    def test_a_call_without_the_operators_mark_is_refused(self):
        self.assertEqual(self.agent("POST", "/headless", f"project=facilitator&kind=handoff&op={OP}")[0], 200,
                         "a copy of the board without its lock lets a caller with no mark through")
        with mock.patch.object(S, "_board_lock", True), mock.patch.object(S, "_keyed", lambda scope: True):
            status, said = self.agent("POST", "/headless", f"project=facilitator&kind=wake&op={OP}2")
            self.assertEqual(status, 403, said)
            self.assertIn("only Facilitator's operator", said["error"])
            self.assertEqual(self.operator("POST", "/headless", f"project=facilitator&kind=wake&op={OP}2")[0], 200)
        # a page is no agent
        self.assertEqual(self.page("POST", "/headless", f"project=facilitator&kind=wake&op={OP}3")[0], 403)
        self.assertEqual([t["kind"] for t in S._state["headless"]], ["handoff", "wake"])
        # the words of the other refusals
        for n, (query, status) in enumerate((("kind=wake&op={op}", 400), ("project=nowhere&kind=wake&op={op}", 400),
                                             ("project=facilitator&kind=wake", 400),
                                             ("project=facilitator&kind=Wake&op={op}", 400),
                                             ("project=facilitator&kind=request&op={op}", 400),
                                             ("project=facilitator&kind=&op={op}", 400))):
            query = query.format(op=f"op-refused-{n:04d}")
            self.assertEqual(self.operator("POST", "/headless", query)[0], status, query)

    def test_a_server_lanes_ticket_is_made_only_through_its_door(self):
        before = len(S._state["headless"])
        status, said = self.operator("POST", "/headless", f"project=demo&kind=handoff&op={OP}")
        self.assertEqual(status, 403, said)
        self.assertIn("its tickets come through the agent door", said["error"])
        door = {"lane": "demo", "server": "lab", "operator": True}
        status, said = self.operator("POST", "/headless", f"project=demo&kind=handoff&op={OP}", remote=door)
        self.assertEqual(status, 200, said)
        self.assertEqual(S._ticket(said["id"])["project"], "demo")
        status, said = self.operator("POST", "/headless", f"project=facilitator&kind=handoff&op={OP}x", remote=door)
        self.assertEqual((status, said), (403, {"error": "this key is for another project"}))
        self.assertEqual(len(S._state["headless"]), before + 1)

    # -- hidden
    def test_a_ticket_is_in_no_reading(self):
        self.say()
        tid = self.make()
        self.live([tid], turns=[tid])
        self.assertEqual(S._ticket(tid)["flag"], True)
        with S._lock:
            S._ticket("h1")["title"] = "findable ticket words"   # even a ticket that carried words never reads
        readings = {
            "/state": self.page("GET", "/state"),
            "/m/state": (200, self.phone_state()),
            "/unread": self.agent("GET", "/unread", "project=facilitator"),
            "/titles": self.agent("GET", "/titles", "project=facilitator&q=Omni+Ticket"),
            "/links/all": self.agent("GET", "/links/all", "project=facilitator"),
            "/tags/cards": self.agent("GET", "/tags/cards", "project=facilitator&tag=needs"),
            "/schedules/all": self.agent("GET", "/schedules/all", "project=facilitator"),
            "/remote/cards": (200, S._remote_lane_cards("facilitator")),
        }
        for route, (status, said) in readings.items():
            self.assertEqual(status, 200, (route, said))
            self.assertNotIn('"h1"', json.dumps(said), route)
        with S._lock:
            self.assertEqual([w["lane"] for w in S._wanted_lanes() if "h1" in json.dumps(w)], [])
        # the card readings keep their own cards only
        self.assertEqual({b["id"] for b in readings["/state"][1]["boxes"]}, {"m1", "m2", "m3"})

    def test_no_agent_route_reaches_a_ticket(self):
        tid = self.make()
        before = (S._state["rev"], S.STATE_PATH.read_text())
        calls = (("POST", "/reply", f"box={tid}", "an answer"), ("POST", "/send", f"box={tid}", "a message"),
                 ("POST", "/steps", f"box={tid}", "[]"), ("GET", "/props", f"box={tid}", ""),
                 ("POST", "/props", f"box={tid}&status=x", ""), ("POST", "/tag", f"box={tid}&tag=x", ""),
                 ("POST", "/rule", f"box={tid}&on=card.done&do=remind", "text"),
                 ("POST", "/nest", f"box={tid}&under=m1", ""), ("POST", "/link", f"from={tid}&to=m1", ""),
                 ("POST", "/bin", f"box={tid}", ""), ("POST", "/done", f"box={tid}&v=1", ""),
                 ("POST", "/dock", f"box={tid}&v=1", ""), ("POST", "/close", f"box={tid}", ""),
                 ("POST", "/worker-card", f"project=facilitator&box={tid}&agent={NAME}", ""),
                 ("POST", "/worker-card/move", f"project=facilitator&box={tid}&agent={NAME}&worker=w1", ""),
                 ("POST", "/magic", f"box={tid}", "<p>hi</p>"), ("POST", "/schedule", f"box={tid}&in=5m", "text"),
                 ("POST", "/request", f"box={tid}&as=new&agent={NAME}", ""))
        for method, path, query, body in calls:
            status, said = self.agent(method, path, query, body)
            self.assertGreaterEqual(status, 400, (path, status, said))
        self.assertEqual((S._state["rev"], S.STATE_PATH.read_text()), before, "a refused call saved the board")

    def test_no_push_no_sound_no_count_and_no_rule_event_for_a_ticket(self):
        made = []
        real = S._event_make

        def watch(kind, subject, *rest, **more):
            made.append((kind, subject))
            return real(kind, subject, *rest, **more)
        pushed = []
        with mock.patch.object(S, "_event_make", watch), mock.patch.object(S, "_push_turn", lambda bid: pushed.append(bid)):
            tid = self.make()
            self.live([tid], turns=[tid], events=[
                {"n": 1, "card": tid, "what": "worker", "state": "started", "id": "w1"},
                {"n": 2, "card": tid, "what": "turn", "state": "started"}])
            self.live([], turns=[], events=[{"n": 3, "card": tid, "what": "worker", "state": "ended", "id": "w1",
                                             "how": "finished"}])
        self.assertEqual([m for m in made if tid in m], [])
        self.assertEqual(pushed, [])
        self.assertEqual(S._push_due, [])
        self.assertEqual([r for r in self.rows() if r.get("box") == tid and r["kind"] in S.ROW_EVENTS], [])
        status, unread = self.agent("GET", "/unread", "project=facilitator")
        self.assertEqual((status, unread.get("count", 0) if isinstance(unread, dict) else 0), (200, 0))

    # -- green
    def test_live_work_raises_and_lowers_a_tickets_flag_and_keeps_its_time(self):
        tid = self.make()
        self.assertFalse(self.ticket(tid).get("green_ts"))
        self.live([tid])
        t = self.ticket(tid)
        self.assertEqual(t["flag"], True)
        self.assertAlmostEqual(t["green_ts"], time.time(), delta=5)
        self.assertNotIn("ended", t)
        self.assertEqual(S._box("m1").get("flag", False), False, "a card changed for a ticket")
        self.live([tid])          # the same list again changes nothing
        self.assertEqual(self.ticket(tid)["green_ts"], t["green_ts"])
        self.backdate_green(tid, 600)
        self.live([])
        t = self.ticket(tid)
        self.assertEqual(t["flag"], False)
        self.assertNotIn("green_ts", t)
        self.assertAlmostEqual(t["green_sum"], 600, delta=5)
        self.assertAlmostEqual(t["ended"], time.time(), delta=5)
        [row] = self.rows("ticket.time", box=tid)
        self.assertAlmostEqual(row["to"] - row["from"], 600, delta=5)
        # green again: it counts from there, its earlier time kept, and its end is let go
        self.live([tid])
        t = self.ticket(tid)
        self.assertNotIn("ended", t)
        self.assertAlmostEqual(t["green_sum"], 600, delta=5)
        self.assertAlmostEqual(t["green_ts"], time.time(), delta=5)

    def test_a_turn_ticket_the_list_names_waiting_holds_its_stretch_and_carries_on_when_listed_without_it(self):
        tid = self.make()
        self.live([tid])
        self.backdate_green(tid, 600)
        # its workers a dropped network stopped: green still, its clock held
        self.live([tid], waiting=[tid])
        t = self.ticket(tid)
        self.assertEqual(t["flag"], True)
        self.assertNotIn("green_ts", t)
        self.assertAlmostEqual(t["green_sum"], 600, delta=5)
        [row] = self.rows("ticket.time", box=tid)
        self.assertAlmostEqual(row["to"] - row["from"], 600, delta=5)
        # carried on: it counts again from there, its time kept
        self.live([tid])
        t = self.ticket(tid)
        self.assertAlmostEqual(t["green_ts"], time.time(), delta=5)
        self.assertAlmostEqual(t["green_sum"], 600, delta=5)
        self.assertNotIn("ended", t)

    def test_a_lapsed_list_and_a_quiet_lane_take_a_tickets_flag_down(self):
        tid = self.make()
        self.live([tid])
        self.assertTrue(self.ticket(tid)["flag"])
        self.now += S.LANE_QUIET            # the list lapses: the operator stopped without saying so
        with S._lock:
            self.assertTrue(S._sweep())
        t = self.ticket(tid)
        self.assertEqual((t["flag"], t.get("green_ts")), (False, None))
        self.assertIn("ended", t)
        # and the quiet lane's flags on a lane with no list at all
        with S._lock:
            S._ticket(tid)["flag"] = True
            S._live_work.clear()
            S._ticket(tid)["flag"] = True
            S._lane_heard.clear()
        self.now += S.LANE_QUIET
        with S._lock:
            S._sweep()
        self.assertFalse(self.ticket(tid)["flag"])

    def test_the_expiry_of_a_list_lowers_every_flag_of_its_lane_and_a_cards_with_them(self):
        tid = self.make()
        self.live(["m2", tid])
        self.assertTrue(S._box("m2").get("flag"))
        self.now += S.LANE_QUIET
        with S._lock:
            self.assertTrue(S._expire_lists())
        self.assertFalse(S._box("m2").get("flag"))
        self.assertFalse(self.ticket(tid)["flag"])

    def test_operator_events_on_a_ticket_write_rows_and_make_no_board_event(self):
        made = []
        real = S._event_make
        with mock.patch.object(S, "_event_make", lambda kind, subject, *a, **k: (made.append(subject), real(kind, subject, *a, **k))[1]):
            tid = self.make("wake")
            self.live([tid], events=[{"n": 1, "card": tid, "what": "worker", "state": "started", "id": "w-1"}])
            self.live([tid], events=[{"n": 2, "card": tid, "what": "worker", "state": "ended", "id": "w-1", "how": "stopped"}])
            # an event of another lane's ticket, and one for an id that is nothing, are let go
            other = self.operator("POST", "/headless", f"project=demo&kind=wake&op={OP}9",
                                  remote={"lane": "demo", "server": "lab", "operator": True})[1]["id"]
            self.live([], events=[{"n": 3, "card": other, "what": "worker", "state": "started", "id": "w-2"},
                                  {"n": 4, "card": "h99", "what": "worker", "state": "started", "id": "w-3"}])
        self.assertEqual(made, [])
        rows = self.rows("ticket.event", box=tid)
        self.assertEqual([(r["what"], r["state"], r["worker"], r.get("how")) for r in rows],
                         [("worker", "started", "w-1", None), ("worker", "ended", "w-1", "stopped")])
        self.assertEqual(self.rows("ticket.event", box=other), [])

    def test_a_ticket_entering_and_leaving_the_turns_writes_turn_rows(self):
        tid = self.make("handoff")
        self.live([tid], turns=[tid])
        self.live([tid], turns=[tid])           # no change, no row
        self.live([], turns=[])
        rows = [(r["what"], r["state"]) for r in self.rows("ticket.event", box=tid)]
        self.assertEqual(rows, [("turn", "started"), ("turn", "ended")])
        # a card in the turns is no ticket's row
        self.live(["m2"], turns=["m2"])
        self.assertEqual(self.rows("ticket.event", box="m2"), [])
        # a turn the operator's events name as well is written once
        self.live([tid], turns=[tid], events=[{"n": 1, "card": tid, "what": "turn", "state": "started"}])
        self.live([], turns=[], events=[{"n": 2, "card": tid, "what": "turn", "state": "ended"}])
        rows = [(r["what"], r["state"]) for r in self.rows("ticket.event", box=tid)]
        self.assertEqual(rows, [("turn", "started"), ("turn", "ended")] * 2)

    # -- requests
    def test_the_first_message_on_an_omni_ticket_opens_a_request(self):
        said = self.say("Plan the move.")
        host = self.card("m1")
        self.assertEqual(host["request"], "h1")
        t = self.ticket("h1")
        self.assertEqual((t["kind"], t["host"], t["by"], t["project"], t.get("prev")), ("request", "m1", "board", "facilitator", None))
        [user] = self.rows("user", box="m1")
        self.assertLessEqual(t["start"], user["ts"])
        self.assertEqual(t["start"], self.card("m1")["pending"][0]["ts"])
        [row] = self.rows("ticket", box="h1")
        self.assertEqual((row["ticket"], row["host"], row["start"], row["by"]), ("request", "m1", t["start"], "board"))
        self.assertEqual(said["mid"], 1)

    def test_a_message_after_the_answer_with_nothing_running_opens_a_new_request_and_ends_the_old(self):
        self.say("First.")
        self.answer()
        self.say("Something else.")
        host = self.card("m1")
        self.assertEqual(host["request"], "h2")
        old, new = self.ticket("h1"), self.ticket("h2")
        self.assertIn("ended", old)
        self.assertNotIn("ended", new)
        self.assertEqual(new["prev"], "h1")
        self.assertGreater(new["start"], old["start"])

    def test_a_message_while_the_card_is_held_or_green_joins_the_current_request(self):
        self.say("First.")
        claim = self.wait()                   # the lane holds the card
        self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")
        self.say("And one more while you work.")
        self.assertEqual(self.card("m1")["request"], "h1")
        self.agent("POST", "/reply", "box=m1", "Done.")
        time.sleep(0.005)
        self.live(["m1"])                     # work still runs on it: green
        self.say("A third, while it is green.")
        self.assertEqual(self.card("m1")["request"], "h1")
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1"])
        # a message that joins a request opens nothing, so the card has one request only

    def test_a_button_that_answers_a_waiting_step_joins_the_request_it_belongs_to(self):
        # found on a copy board with a real agent: the person's "Allow it" on the OK its turn asked for
        # opened a request of its own, so the agent's as=same joined that press and not the go it carried
        # (here only the press is checked: the board's reading of it, not the agent's call)
        self.say("Plan the move.")
        self.answer("Say go for phase two.")
        self.say("Go ahead with phase two.")
        self.assertEqual(self.card("m1")["request"], "h2")
        asked = json.dumps({"steps": [{"id": "t1", "name": "Run curl", "command": "curl localhost", "tool": "Bash",
                                       "reason": "Network", "state": "waiting", "explain": "Calls the board."}]})
        self.assertEqual(self.operator("POST", "/steps", "box=m1&stage=a", asked)[0], 200)
        claim = self.wait()
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/reply", "box=m1&steps=a&alone=1", b"")[0], 200)
        time.sleep(0.005)
        status, said = self.page("POST", "/send", "box=m1&via=allow&step=t1", "Allow it")
        self.assertEqual(status, 200, said)
        self.assertEqual(self.card("m1")["request"], "h2", "a button press is no new request")
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1", "h2"])
        # words after the answer still open one, as before
        self.answer("Phase two started.")
        self.say("A new thing.")
        self.assertEqual(self.card("m1")["request"], "h3")

    def test_a_request_for_the_persons_ok_before_the_agents_call_answers_nothing(self):
        # found on a copy board with a real agent: its curl for as=same asked the person's OK first, and that
        # request, a reply on the card, moved the time of the agent's last reply past the request the board
        # opened for the go, so the call changed nothing
        self.say("Plan the move.")
        self.answer("Say go for phase two.")
        self.say("Go ahead with phase two.")
        asked = json.dumps({"steps": [{"id": "t1", "name": "Run curl", "command": "curl localhost", "tool": "Bash",
                                       "reason": "Network", "state": "waiting", "explain": "Calls the board."}]})
        self.assertEqual(self.operator("POST", "/steps", "box=m1&stage=a", asked)[0], 200)
        claim = self.wait()
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/reply", "box=m1&steps=a&alone=1", b"")[0], 200)
        time.sleep(0.005)
        self.assertEqual(self.page("POST", "/send", "box=m1&via=allow&step=t1", "Allow it")[0], 200)
        self.assertNotIn("answered", self.ticket("h2"), "a request for an OK is no answer")
        self.assertEqual(self.request_call("new")[1]["unchanged"], True, "the go already has a request of its own")
        status, said = self.request_call("same")
        self.assertEqual(status, 200, said)
        self.assertEqual(said, {"ok": True, "request": "h1", "unchanged": False, "opened": None, "joined": "h2"})
        # the turn's answer lands on the request it joined, so the same call again changes nothing
        claim = self.wait()
        self.assertEqual(self.agent("POST", "/ack", f"project=facilitator&token={claim['ack']}")[0], 200)
        self.assertEqual(self.agent("POST", "/reply", "box=m1", "Phase two started.")[0], 200)
        self.assertIn("answered", self.ticket("h1"))
        self.assertEqual(self.request_call("same")[1]["unchanged"], True)

    def test_a_card_that_is_not_an_omni_ticket_opens_no_request(self):
        self.say("Hello.", "m2")
        self.answer(bid="m2")
        self.say("Hello again.", "m2")
        self.assertNotIn("request", self.card("m2"))
        self.assertEqual(S._state["headless"], [])
        # one renamed away from Omni names none of its requests either
        self.say("First.")
        self.assertEqual(self.card("m1")["request"], "h1")
        with S._lock:
            S._box("m1")["title"] = "No longer Omni"
            self.assertIsNone(S._current_request(S._box("m1")))
            self.assertFalse(S._request_due(S._box("m1")))

    def test_the_omni_ticket_reads_its_current_requests_total_on_the_mac_and_the_phone(self):
        self.say("Phase one.")
        self.live(["m1", "m2"])
        stamp = self.card("m1")["green_ts"]
        # a single stretch reads the host's own date, as before
        self.assertEqual((self.desk()["greenTs"], self.phone()["greenTs"]), (stamp, stamp))
        self.assertEqual(self.ticket("h1")["green_ts"], stamp)
        # three hours and five minutes worked on the request already: both readings carry it
        with S._lock:
            S._ticket("h1")["green_sum"] = 3 * 3600 + 5 * 60
            S._save()
        for reading in (self.desk(), self.phone()):
            self.assertAlmostEqual(reading["greenTs"], stamp - 11100, delta=0.001)
        self.assertAlmostEqual(time.time() - self.desk()["greenTs"], 11100, delta=10)
        # a plain card beside it reads its own date
        plain = self.card("m2")["green_ts"]
        self.assertEqual((self.desk("m2")["greenTs"], self.phone("m2")["greenTs"]), (plain, plain))
        # and a card that is not green reads 0, request or not
        self.live([])
        self.assertEqual((self.desk()["greenTs"], self.phone()["greenTs"]), (0, 0))

    def test_an_omni_tickets_request_clock_holds_with_its_paused_host_and_counts_on_when_it_is_listed_again(self):
        self.say("Phase one.")
        self.live(["m1"])
        stamp = self.card("m1")["green_ts"]
        self.assertEqual(self.ticket("h1")["green_ts"], stamp)
        with S._lock:
            S._ticket("h1")["green_sum"] = 3600
            S._save()
        # the host's workers were stopped for a handoff: the host stays green with its clock held, and so does the
        # request, whose stretch is closed into its total
        self.live([], paused=["m1"])
        host, request = self.card("m1"), self.ticket("h1")
        self.assertGreater(host["green_paused"], 0)
        self.assertNotIn("green_ts", request)
        self.assertAlmostEqual(request["green_sum"], 3600, delta=5)
        for reading in (self.desk(), self.phone()):
            self.assertEqual((reading["greenStop"], reading["greenPaused"]), (host["green_paused"], host["green_paused"]))
            self.assertAlmostEqual(reading["greenTs"], host["green_paused"] - 3600, delta=5, msg="the held request total")
        # the new conversation's worker is on it again
        self.live(["m1"])
        self.assertAlmostEqual(self.ticket("h1")["green_ts"], time.time(), delta=5)
        self.assertEqual((self.desk()["greenStop"], self.desk()["greenPaused"]), (0, 0))

    def test_a_turn_ticket_is_never_paused_and_a_ticket_named_paused_is_left_alone(self):
        tid = self.make()
        self.live([tid])
        self.live([], paused=[tid])
        t = self.ticket(tid)
        self.assertFalse(t.get("flag"), "a ticket in paused was kept green: notes name real cards only")
        self.assertEqual(self.card("m2").get("green_paused", 0), 0)

    def test_as_same_joins_the_request_the_board_opened_to_the_one_before(self):
        self.say("Phase one.")
        self.live(["m1"])
        self.backdate_green("h1", 3 * 3600)
        self.live([])
        self.answer("Phase one is done. Say go for phase two.")
        self.say("Go ahead with phase two.")
        self.assertEqual(self.card("m1")["request"], "h2")
        status, said = self.request_call("same")
        self.assertEqual(status, 200, said)
        self.assertEqual(said, {"ok": True, "request": "h1", "unchanged": False, "opened": None, "joined": "h2"})
        host, first, second = self.card("m1"), self.ticket("h1"), self.ticket("h2")
        self.assertEqual(host["request"], "h1")
        self.assertEqual((second["merged"], second["ended"] > 0), ("h1", True))
        self.assertEqual(first["joined"], ["h2"])
        self.assertNotIn("ended", first)
        self.assertAlmostEqual(first["green_sum"], 3 * 3600, delta=10)
        [merge] = self.rows("ticket.merge", box="h2")
        self.assertEqual((merge["into"], merge["agent"]), ("h1", NAME))
        # phase two's work runs: the clock reads the whole request's time
        self.live(["m1"])
        stamp = self.card("m1")["green_ts"]
        self.assertAlmostEqual(self.desk()["greenTs"], stamp - 3 * 3600, delta=10)
        self.assertEqual(self.desk()["greenTs"], self.phone()["greenTs"])

    def test_as_new_opens_a_request_while_work_of_the_earlier_one_runs(self):
        self.say("Long job.")
        self.live(["m1"])
        self.backdate_green("h1", 600)
        self.agent("POST", "/reply", "box=m1", "Started. It runs in the background.")
        time.sleep(0.005)
        self.say("Unrelated: what time is it in Tokyo?")
        self.assertEqual(self.card("m1")["request"], "h1", "a message while the card is green joins the request")
        status, said = self.request_call("new")
        self.assertEqual(status, 200, said)
        self.assertEqual((said["unchanged"], said["opened"], said["request"], said["joined"]), (False, "h2", "h2", None))
        first, second = self.ticket("h1"), self.ticket("h2")
        self.assertAlmostEqual(first["green_sum"], 600, delta=10)
        self.assertIn("ended", first)
        self.assertEqual((second["by"], second["agent"], second["prev"]), ("agent", NAME, "h1"))
        # its span starts at the message the agent had not answered, and its clock counts from the call
        self.assertEqual(second["start"], self.card("m1")["pending"][-1]["ts"])
        self.assertAlmostEqual(second["green_ts"], time.time(), delta=5)
        self.assertAlmostEqual(self.desk()["greenTs"], time.time(), delta=5)
        self.assertEqual(self.desk()["greenTs"], self.phone()["greenTs"])

    def test_the_agents_call_is_unchanged_when_it_already_holds_and_answers_the_request(self):
        self.say("Phase one.")
        self.answer()
        self.say("Phase two, a new request by the board's rule.")
        self.assertEqual(self.request_call("new")[1], {"ok": True, "request": "h2", "unchanged": True, "opened": None, "joined": None})
        self.assertEqual(self.request_call("new")[1]["unchanged"], True)
        self.assertEqual(self.card("m1")["request"], "h2")
        first = self.request_call("same")[1]
        second = self.request_call("same")[1]
        self.assertEqual((first["unchanged"], first["joined"], first["request"]), (False, "h2", "h1"))
        self.assertEqual((second["unchanged"], second["joined"], second["request"]), (True, None, "h1"))
        saved = S._state["rev"]
        self.request_call("same")
        self.assertEqual(S._state["rev"], saved, "a call that changed nothing saved")
        # a card with no request yet answers null and changes nothing
        self.assertEqual(self.request_call("same", "m3")[1], {"ok": True, "request": None, "unchanged": True,
                                                              "opened": None, "joined": None})

    def test_the_agents_call_is_refused_off_an_omni_ticket_and_for_another_agents_name(self):
        self.say("Phase one.")
        before = S.STATE_PATH.read_text()
        status, said = self.request_call("new", "m2")
        self.assertEqual(status, 400, said)
        self.assertIn("not an Omni ticket: requests are kept for Omni tickets only", said["error"])
        self.assertEqual(self.request_call("new", "nope")[0], 400)
        self.assertEqual(self.request_call("sideways")[0], 400)
        self.assertEqual(self.page("POST", "/request", f"box=m1&as=new&agent={NAME}")[0], 403)
        self.answer()                 # the lane's listener names itself
        status, said = self.request_call("new", "m1", "someone-else")
        self.assertEqual(status, 403, said)
        self.assertIn(f"which is {NAME}", said["error"])
        self.assertEqual(self.request_call("new", "m1", "")[0], 403)
        self.assertEqual(self.card("m1")["request"], "h1")
        self.assertEqual(len(S._state["headless"]), 1)

    def test_a_worker_on_an_omni_ticket_is_recorded_on_the_request_it_started_in(self):
        self.say("Phase one.")
        self.live(["m1"], events=[{"n": 1, "card": "m1", "what": "worker", "state": "started", "id": "w-a"},
                                  {"n": 2, "card": "m1", "what": "turn", "state": "started"}])
        self.assertEqual(self.ticket("h1")["workers"], ["w-a"])
        self.agent("POST", "/reply", "box=m1", "Started. It runs on.")
        time.sleep(0.005)
        self.say("A separate question, while w-a runs.")
        self.assertEqual(self.request_call("new")[1]["opened"], "h2")
        self.live(["m1"], events=[{"n": 3, "card": "m1", "what": "worker", "state": "started", "id": "w-b"},
                                  {"n": 4, "card": "m1", "what": "worker", "state": "ended", "id": "w-a", "how": "finished"}])
        self.live(["m1"], events=[{"n": 5, "card": "m1", "what": "turn", "state": "ended"},
                                  {"n": 6, "card": "m1", "what": "worker", "state": "ended", "id": "w-b", "how": "finished"}])
        rows = lambda tid: [(r["what"], r["state"], r.get("worker")) for r in self.rows("ticket.event", box=tid)]
        self.assertEqual(rows("h1"), [("worker", "started", "w-a"), ("turn", "started", None), ("worker", "ended", "w-a")])
        self.assertEqual(rows("h2"), [("worker", "started", "w-b"), ("turn", "ended", None), ("worker", "ended", "w-b")])
        self.assertEqual((self.ticket("h1")["workers"], self.ticket("h2")["workers"]), (["w-a"], ["w-b"]))
        # a request the board opened after a joined one carries the workers of both
        self.live([])
        self.answer("Both done.")
        self.say("Phase three.")
        self.assertEqual(self.request_call("same")[1]["joined"], "h3")
        self.assertEqual(self.ticket("h2")["workers"], ["w-b"])

    # -- thread
    def test_thread_of_a_request_reads_its_span_of_the_omni_tickets_messages_and_its_own_rows(self):
        self.say("A: phase one.")
        self.answer("A answered.")
        self.say("B: go ahead with phase two.")
        self.request_call("same")                       # B carries A on: h2 is joined into h1
        self.answer("B answered.")
        self.say("C: a separate thing.")                # h3
        self.assertEqual(self.card("m1")["request"], "h3")
        first = self.thread("h1")
        texts = [(m["kind"], m["text"]) for m in first["messages"] if m["kind"] in ("user", "agent", "note")]
        self.assertEqual(texts, [("user", "A: phase one."), ("agent", "A answered."),
                                 ("user", "B: go ahead with phase two."), ("agent", "B answered.")])
        kinds = [m["kind"] for m in first["messages"]]
        self.assertIn("ticket", kinds)
        self.assertEqual([m["ticket"] for m in first["messages"] if m["kind"] == "ticket"], ["request", "request"])
        self.assertEqual([m["into"] for m in first["messages"] if m["kind"] == "ticket.merge"], ["h1"])
        # in the order they were written
        stamps = [m["ts"] for m in first["messages"]]
        self.assertEqual(stamps, sorted(stamps))
        summary = first["ticket"]
        self.assertEqual((summary["id"], summary["kind"], summary["host"], summary["current"], summary["joined"],
                          summary["merged"]), ("h1", "request", "m1", False, ["h2"], None))
        third = self.thread("h3")
        self.assertEqual([(m["kind"], m["text"]) for m in third["messages"] if m["kind"] == "user"], [("user", "C: a separate thing.")])
        self.assertTrue(third["ticket"]["current"])
        # the card's own thread reads as it did, every message and no ticket row
        card = self.thread("m1")
        self.assertEqual([m["kind"] for m in card["messages"]], ["user", "agent", "user", "agent", "user"])
        self.assertNotIn("ticket", card)

    def test_thread_of_a_turn_ticket_reads_its_rows(self):
        tid = self.make("wake")
        self.live([tid], turns=[tid], events=[{"n": 1, "card": tid, "what": "worker", "state": "started", "id": "w-1"}])
        self.backdate_green(tid, 120)
        self.live([], turns=[])
        said = self.thread(tid)
        self.assertEqual(said["messages"][0]["kind"], "ticket")
        kinds = {m["kind"] for m in said["messages"]}
        self.assertEqual(kinds, {"ticket", "ticket.event", "ticket.time"})
        [time_row] = [m for m in said["messages"] if m["kind"] == "ticket.time"]
        self.assertAlmostEqual(time_row["to"] - time_row["from"], 120, delta=5)
        summary = said["ticket"]
        self.assertEqual((summary["id"], summary["kind"], summary["host"], summary["current"]), (tid, "wake", None, False))
        self.assertAlmostEqual(summary["seconds"], 120, delta=5)

    def test_thread_of_a_dropped_ticket_reads_its_own_rows_only(self):
        self.say("A.")
        self.answer()
        self.say("B.")
        with S._lock:
            S._ticket("h1")["ended"] = time.time() - S.HEADLESS_KEEP - 10
            self.assertTrue(S._tickets_expire())
            S._save()
        self.assertIsNone(self.ticket("h1"))
        said = self.thread("h1")
        self.assertEqual([m["kind"] for m in said["messages"]], ["ticket", "ticket.time"])
        self.assertEqual((said["messages"][0]["host"], said["messages"][0]["start"] > 0), ("m1", True))
        self.assertNotIn("ticket", said)
        self.assertEqual(self.thread("h77")["messages"], [])

    def test_props_of_an_omni_ticket_names_its_current_request(self):
        status, said = self.agent("GET", "/props", "box=m1")
        self.assertEqual((status, said["request"]), (200, None))
        self.say("Phase one.")
        self.assertEqual(self.agent("GET", "/props", "box=m1")[1]["request"], "h1")
        self.answer()
        self.say("Phase two.")
        self.assertEqual(self.agent("GET", "/props", "box=m1")[1]["request"], "h2")
        self.assertIsNone(self.agent("GET", "/props", "box=m2")[1]["request"])

    # -- life
    def test_tickets_and_the_current_request_survive_a_restart(self):
        self.say("Phase one.")
        tid = self.make("wake")
        self.live(["m1", tid])
        before = (self.ticket("h1"), self.ticket(tid), S._state["next_hid"])
        stop = time.time()
        S._running_note()    # the stop writes down the moment the board last ran
        self.restart()
        S._live_work.clear()
        after = (self.ticket("h1"), self.ticket(tid), S._state["next_hid"])
        # a restart saves the board, whose track keeps a stretch the card still has; the lists were memory
        self.assertEqual(after[2], before[2])
        self.assertEqual({k: v for k, v in after[0].items() if k not in ("green_ts", "green_sum")},
                         {k: v for k, v in before[0].items() if k not in ("green_ts", "green_sum")})
        # the start closed the ticket's stretch at the stop and the save opened it again: the total
        # gained the seconds the stretch had run, and one ticket.time row says when it ran
        self.assertGreaterEqual(after[0]["green_sum"], before[0]["green_sum"])
        self.assertLess(after[0]["green_sum"] - before[0]["green_sum"], time.time() - stop + 10)
        rows = self.rows("ticket.time", box="h1")
        self.assertEqual(len(rows), 1)
        self.assertAlmostEqual(rows[0]["to"], stop, delta=5)
        self.assertEqual(self.card("m1")["request"], "h1")
        self.assertEqual(self.make("handoff", op="op-after-restart-01"), "h3")
        self.say("Phase two, after the restart.")
        self.assertEqual(self.card("m1")["request"], "h1", "a green host joins")

    def test_a_host_in_the_bin_ends_its_requests_green_and_brought_back_working_counts_again(self):
        self.say("Phase one.")
        self.live(["m1"])
        self.backdate_green("h1", 900)
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        t = self.ticket("h1")
        self.assertNotIn("green_ts", t)
        self.assertAlmostEqual(t["green_sum"], 900, delta=10)
        self.assertEqual(S._box("m1"), None)
        self.assertEqual(self.card_in_bin("m1")["request"], "h1")
        self.assertIsNotNone(t)
        self.assertEqual(self.page("POST", "/bin/restore", "box=m1")[0], 200)
        self.live(["m1"])
        t = self.ticket("h1")
        self.assertAlmostEqual(t["green_ts"], time.time(), delta=5)
        self.assertAlmostEqual(t["green_sum"], 900, delta=10)
        self.assertAlmostEqual(self.desk()["greenTs"], time.time() - 900, delta=10)

    def card_in_bin(self, bid):
        with S._lock:
            return json.loads(json.dumps(S._binned(bid)["card"]))

    def test_a_hosts_deletion_for_good_drops_its_tickets_and_keeps_their_rows(self):
        self.say("Phase one.")
        self.answer()
        self.say("Phase two.")
        other = self.make("wake")
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1", "h2", other])
        with S._lock:
            gone = S._bin_expire(now=time.time() + S.BIN_KEEP + 10)
            S._save()
        self.assertEqual(gone, ["m1"])
        self.assertEqual([t["id"] for t in S._state["headless"]], [other])
        self.assertEqual(len(self.rows("ticket", box="h1")) + len(self.rows("ticket", box="h2")), 2)
        # an empty card that is closed goes the same way: its tickets leave with it
        with S._lock:
            S._new_ticket("request", "facilitator", "board", host="m2", start=time.time())
            S._save()
        self.assertEqual(self.agent("POST", "/close", "box=m2")[0], 200)
        self.assertIsNone(S._box("m2"))
        self.assertEqual([t["id"] for t in S._state["headless"]], [other])

    def test_a_hosts_deletion_for_good_from_the_pages_can_drops_its_tickets_and_keeps_their_rows(self):
        self.say("Phase one.")
        self.answer()
        self.say("Phase two.")
        other = self.make("wake")
        self.assertEqual(self.page("POST", "/bin", "box=m1")[0], 200)
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1", "h2", other])
        self.assertEqual(self.agent("POST", "/bin/delete", "box=m1")[0], 403, "an agent cannot")
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1", "h2", other])
        self.assertEqual(self.page("POST", "/bin/delete", "box=m1")[0], 200)
        self.assertEqual([t["id"] for t in S._state["headless"]], [other], "the card's tickets leave with it")
        self.assertEqual(len(self.rows("ticket", box="h1")) + len(self.rows("ticket", box="h2")), 2,
                         "and their rows stay in the transcript")
        self.assertIsNone(S._binned("m1"))

    def test_an_ended_ticket_past_the_keep_time_is_dropped_and_a_current_request_never(self):
        self.say("Phase one.")
        old, fresh, green, never = self.make("a-old", "op-old-000001"), self.make("b-fresh", "op-fresh-0001"), \
            self.make("c-green", "op-green-0001"), self.make("d-never", "op-never-0001")
        now = time.time()
        with S._lock:
            S._ticket(old)["ended"] = now - S.HEADLESS_KEEP - 5
            S._ticket(fresh)["ended"] = now - S.HEADLESS_KEEP + 3600
            S._ticket(green)["ended"] = now - S.HEADLESS_KEEP - 5
            S._ticket(green)["green_ts"] = now - 5           # a stretch open: never dropped
            S._ticket(never)["ts"] = now - S.HEADLESS_KEEP - 5   # never green: counts from when it was made
            S._ticket("h1")["ended"] = now - S.HEADLESS_KEEP - 5   # the host's current request
            self.assertTrue(S._tickets_expire(now))
        self.assertEqual({t["id"] for t in S._state["headless"]}, {"h1", fresh, green})
        # a request that is no longer current goes the same way
        self.answer()
        self.say("Phase two.")
        with S._lock:
            S._ticket("h1")["ended"] = now - S.HEADLESS_KEEP - 5
            self.assertTrue(S._tickets_expire(now))
        self.assertIsNone(self.ticket("h1"))
        self.assertIsNotNone(self.ticket(self.card("m1")["request"]))

    def test_an_operator_that_sends_no_tickets_still_gets_omni_request_tickets(self):
        """An operator from before headless tickets lists cards alone: the board opens requests by itself."""
        self.say("Phase one.")
        self.live(["m1"])                                # its list, with no ticket in it
        self.assertEqual(self.ticket("h1")["host"], "m1")
        self.assertTrue(self.ticket("h1")["green_ts"])
        self.live([])
        self.answer()
        self.say("Phase two.")
        self.assertEqual([t["id"] for t in S._state["headless"]], ["h1", "h2"])
        self.assertTrue(all(t["kind"] == "request" for t in S._state["headless"]))


if __name__ == "__main__":
    unittest.main()
