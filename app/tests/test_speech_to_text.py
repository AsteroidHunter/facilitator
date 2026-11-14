"""Speech to text, the board's side: the key, the routes, the sessions and the
Cartesia adapter, against a scratch copy of the board (scratch_board.py, a free
pair of ports and a /tmp data folder, never 8877) pointed at a stand-in
Cartesia on 127.0.0.1 (fixtures/fake_cartesia.py). Nothing reaches the real
Cartesia, and the key is an obviously fake one made for the run.

  key        a key is checked with the provider (an access token for the stt
             grant, Cartesia-Version 2026-08-14) and kept in settings.json,
             readable only by this account; a refused key and a check that cannot reach the
             provider keep nothing; removal takes the section out whole
  secret     the key is in no answer of any test, no reading (/state, /m/state,
             /settings, /board-settings.js, GET /speech), no log line, not on
             the server's command line and not in what it wrote to stderr
  who        an agent's request is refused on every route, the agent door lets
             none of them through, the phone's door without a sign-in is
             refused, and so is a page on this Mac that does not name its own
             origin when it writes
  sessions   start with no key; a third at once; pieces give update and final
             events; pieces out of order, held and given up on; end returns the
             last final, and waits no more than 3 s for it; the idle cap and the
             total cap; every session closed when the board stops
  stall      a session with no audio for 5 s is ended as a release ends it: its
             provider is asked for its last words, up to 3 s, and the page's next
             post gets them (410 ended, words), once the keep of 30 s is over
             they are gone
  failures   the provider dropping mid-session, refusing the key, and out of
             credit, each answered as its kind, and refused marked only for a
             refusal, with the flag kept so the next hold says why
  file       a settings.json with a malformed speech section reads as no key and
             keeps everything else; an old one without it reads as no key
  missing    a board without wsproto starts as before, with speech to text off
             and one warning line

    python3 -B -m unittest tests/test_speech_to_text.py -v

with the worktree's own .venv first on PATH, which has wsproto.
"""

import asyncio
import json
import os
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
import importlib.util
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(APP))

import speech_to_text  # noqa: E402
from fake_cartesia import FakeCartesia  # noqa: E402
from scratch_board import NO_PROXY, ScratchBoard, until  # noqa: E402

KEY = "fake-cartesia-key-for-tests-" + secrets.token_hex(8)
PIECE = 3200            # bytes: 100 ms of 16 kHz 16-bit mono
ROUTES = (("GET", "/speech"), ("POST", "/speech/key"), ("POST", "/speech/start"),
          ("POST", "/speech/audio"), ("POST", "/speech/end"))


def tone(n, size=PIECE):
    """A piece of audio told apart from the others by its bytes."""
    return bytes([n % 256, 0]) * (size // 2)


class Board:
    """The scratch board and the stand-in for one test class. Every answer
    any test gets is checked for the key before the test sees it."""

    def __init__(self, env=None):
        self.fake = FakeCartesia(KEY)
        self.fake.start()
        self.root = Path(tempfile.mkdtemp(prefix="speech-test-", dir="/tmp")).resolve()
        self.board = ScratchBoard(self.root)
        self.env = {"FACILITATOR_SPEECH_CARTESIA_URL": self.fake.url, **(env or {})}

    def start(self):
        with mock.patch.dict(os.environ, self.env):
            self.board.start()

    def stop(self):
        """Stops the board, and answers what it wrote to stderr."""
        proc, self.board.proc = self.board.proc, None
        said = b""
        if proc is not None:
            proc.terminate()
            try:
                said = proc.stderr.read()
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            proc.stderr.close()
        self.fake.stop()
        return said

    def remove(self):
        shutil.rmtree(self.root, True)

    @property
    def page(self):
        return {"Origin": self.board.base, "Sec-Fetch-Site": "same-origin"}

    def raw(self, method, route, body=b"", headers=None, port=None):
        head = self.page if headers is None else headers
        if isinstance(body, str):
            body = body.encode()
        request = urllib.request.Request(f"http://127.0.0.1:{port or self.board.port}{route}", method=method,
                                         headers=head, data=body if method == "POST" else None)
        try:
            with NO_PROXY.open(request, timeout=30) as answer:
                status, said = answer.status, answer.read()
        except urllib.error.HTTPError as refused:
            with refused:
                status, said = refused.code, refused.read()
        assert KEY.encode() not in said, f"{route} answered the key"
        return status, said

    def call(self, method, route, body=b"", headers=None, port=None):
        status, said = self.raw(method, route, body, headers, port)
        try:
            return status, json.loads(said)
        except ValueError:
            return status, said

    def add_key(self, key=KEY):
        return self.call("POST", "/speech/key", json.dumps({"provider": "cartesia", "key": key}))

    def remove_key(self):
        return self.call("POST", "/speech/key", json.dumps({"provider": "cartesia", "key": None}))

    def settings(self):
        path = self.board.data / "settings.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def log(self):
        return "".join(p.read_text() for p in sorted(self.board.logs.glob("*")) if p.is_file())

    def lines(self, kind):
        return [json.loads(line) for line in self.log().splitlines() if f'"kind": "{kind}"' in line]


class OnTheBoard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b = Board()
        cls.b.start()

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        cls.b.remove()
        assert KEY.encode() not in said, "the board wrote the key to stderr"
        assert KEY not in log, "the board wrote the key to its log"

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))

    # -- helpers ---------------------------------------------------------------

    def start(self, box="m1"):
        status, said = self.b.call("POST", f"/speech/start?box={box}")
        self.assertEqual(status, 200, said)
        self.assertRegex(said["session"], r"^[0-9a-f]{32}$")
        return said["session"]

    def piece(self, sid, seq, pcm=b""):
        return self.b.call("POST", f"/speech/audio?session={sid}&seq={seq}", pcm)

    def end(self, sid, seq, pcm=b""):
        return self.b.call("POST", f"/speech/end?session={sid}&seq={seq}", pcm)

    def heard(self, count):
        """Waits for the stand-in to have count bytes of audio on its latest socket."""
        return until(lambda: self.b.fake.sessions and len(self.b.fake.sessions[-1]["audio"]) >= count, 10)

    def listen(self, sid, seq, until_said, seconds=10):
        """Empty pieces until the answers' events and error satisfy until_said:
        (events, error, the next seq)."""
        events, error = [], None
        ends = time.monotonic() + seconds
        while time.monotonic() < ends:
            status, said = self.piece(sid, seq)
            seq += 1
            self.assertEqual(status, 200, said)
            events += said["events"]
            error = said.get("error", error)
            if until_said(events, error):
                break
            time.sleep(0.1)
        return events, error, seq

    # -- the key ---------------------------------------------------------------

    def test_a_key_is_checked_with_the_provider_and_kept_owner_only(self):
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        [check] = self.b.fake.checks
        self.assertEqual(check, {"key_ok": True, "version": "2026-08-14",
                                 "asked": {"grants": {"stt": True}, "expires_in": 10}})
        path = self.b.board.data / "settings.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(self.b.settings()["speech"], {"provider": "cartesia", "keys": {"cartesia": KEY},
                                                       "refused": {}})
        self.assertEqual(self.b.call("GET", "/speech"), (200, {"provider": "cartesia", "providers": [
            {"value": "cartesia", "title": "Cartesia", "key": True, "refused": False}]}))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.call("GET", "/m/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.lines("speechkey")[-1]["change"], "added")

    def test_a_refused_key_and_a_check_that_cannot_reach_the_provider_keep_nothing(self):
        self.assertEqual(self.b.add_key("wrong-fake-key-0000"), (422, {"kind": "refused"}))
        self.b.fake.check_answer = (503, None)
        self.assertEqual(self.b.add_key(), (502, {"kind": "unreachable"}))
        self.b.fake.check_answer = (400, None)
        self.assertEqual(self.b.add_key(), (502, {"kind": "failed"}))
        self.b.fake.check_answer = None
        self.b.fake.down()
        try:
            self.assertEqual(self.b.add_key(), (502, {"kind": "unreachable"}))
        finally:
            self.b.fake.up()
        self.assertNotIn("speech", self.b.settings())
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        self.assertNotIn("speech", self.b.call("GET", "/m/state")[1])
        self.assertEqual([line["result"] for line in self.b.lines("speechkey")[-4:]],
                         ["refused", "unreachable", "failed", "unreachable"])

    def test_a_key_whose_account_has_no_credit_is_kept_and_says_so(self):
        self.b.fake.check_answer = (402, "quota_exceeded")
        self.assertEqual(self.b.add_key(), (200, {"ok": True, "kind": "no-credit"}))
        self.assertIn("speech", self.b.settings())

    def test_removal_takes_the_section_out_whole(self):
        self.b.add_key()
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))
        self.assertNotIn("speech", self.b.settings())
        self.assertFalse(self.b.call("GET", "/speech")[1]["providers"][0]["key"])
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))      # nothing kept: still fine
        self.assertEqual(self.b.lines("speechkey")[-1]["change"], "removed")

    def test_removing_the_key_ends_its_sessions(self):
        self.b.add_key()
        sid = self.start()
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.b.remove_key()
        self.assertEqual(self.piece(sid, 1, tone(1)), (410, {"kind": "ended"}))
        self.assertEqual(self.b.lines("speechend")[-1]["why"], "key-removed")

    def test_bad_bodies_are_refused_with_nothing_kept(self):
        for body in (b"", b"not json", b"[]", json.dumps({"provider": "cartesia"}).encode(),
                     json.dumps({"provider": "cartesia", "key": KEY, "more": 1}).encode(),
                     json.dumps({"provider": "nobody", "key": KEY}).encode(),
                     json.dumps({"provider": "cartesia", "key": 5}).encode(),
                     json.dumps({"provider": "cartesia", "key": "has a space"}).encode(),
                     json.dumps({"provider": "cartesia", "key": "line\nbreak"}).encode(),
                     json.dumps({"provider": "cartesia", "key": ""}).encode()):
            with self.subTest(body=body):
                self.assertEqual(self.b.call("POST", "/speech/key", body)[0], 400)
        self.assertEqual(self.b.call("POST", "/speech/key", b"x" * 4097), (413, {"error": "body too large"}))
        self.assertEqual(self.b.fake.checks, [])
        self.assertNotIn("speech", self.b.settings())

    # -- the key stays secret --------------------------------------------------

    def test_the_key_is_in_no_reading_no_log_line_and_not_on_the_command_line(self):
        self.b.add_key()
        sid = self.start()
        self.b.fake.script = [(PIECE, {"type": "turn.update", "transcript": "so the quokka"})]
        self.piece(sid, 0, tone(0))
        _, _, seq = self.listen(sid, 1, lambda events, error: events)
        self.end(sid, seq)
        self.b.add_key("wrong-fake-key-0000")
        for route in ("/state", "/state?since=", "/m/state", "/settings", "/board-settings.js", "/speech"):
            with self.subTest(route=route):
                status, said = self.b.raw("GET", route)
                self.assertEqual(status, 200)
                self.assertNotIn(KEY.encode(), said)
        self.assertIn(KEY, (self.b.board.data / "settings.json").read_text())     # where it is kept, and only there
        self.assertNotIn(KEY, self.b.log())
        command = subprocess.run(["ps", "-o", "command=", "-p", str(self.b.board.proc.pid)],
                                 capture_output=True, text=True).stdout
        self.assertIn("server.py", command)
        self.assertNotIn(KEY, command)
        self.assertNotIn(KEY, "".join(os.environ.values()))

    # -- who may ask -----------------------------------------------------------

    def test_an_agents_request_is_refused_on_every_route(self):
        self.b.add_key()
        piece = "?session=" + "0" * 32 + "&seq=0"
        asks = {"/speech": "", "/speech/key": "", "/speech/start": "?box=m1", "/speech/audio": piece,
                "/speech/end": piece}
        for method, route in ROUTES:
            with self.subTest(route=route):
                body = json.dumps({"provider": "cartesia", "key": None}) if route == "/speech/key" else b""
                status, said = self.b.call(method, route + asks[route], body, headers={})
                self.assertEqual(status, 403, said)
        self.assertIn("speech", self.b.settings())      # the removal an agent asked for did nothing
        self.assertEqual(self.b.fake.sessions, [])

    def test_the_phones_door_without_a_sign_in_is_refused(self):
        self.b.add_key()
        for method, route in ROUTES:
            with self.subTest(route=route):
                status, _ = self.b.call(method, route, b"", headers={"Origin": "https://mac.example.ts.net"},
                                        port=self.b.board.port + 1)
                self.assertEqual(status, 401)
        self.assertEqual(self.b.fake.sessions, [])

    def test_a_page_on_this_mac_names_its_own_origin_to_write(self):
        self.b.add_key()
        no_origin = {"Sec-Fetch-Site": "same-origin"}
        self.assertEqual(self.b.call("GET", "/speech", headers=no_origin)[0], 200)
        for route in ("/speech/key", "/speech/start"):
            with self.subTest(route=route):
                self.assertEqual(self.b.call("POST", route, json.dumps({"provider": "cartesia", "key": None}),
                                             headers=no_origin), (403, {"error": "origin refused"}))
        other = {"Origin": "http://127.0.0.1:9", "Sec-Fetch-Site": "same-site"}
        self.assertEqual(self.b.call("POST", "/speech/start", headers=other)[0], 403)
        self.assertIn("speech", self.b.settings())
        self.assertEqual(self.b.fake.sessions, [])

    # -- sessions --------------------------------------------------------------

    def test_start_with_no_key(self):
        self.assertEqual(self.b.call("POST", "/speech/start?box=m1"), (409, {"kind": "no-key"}))
        self.assertEqual(self.b.fake.sessions, [])

    def test_a_third_session_at_once_is_refused(self):
        self.b.add_key()
        first, second = self.start("m1"), self.start("m2")
        self.assertEqual(self.b.call("POST", "/speech/start?box=m3"), (429, {"kind": "busy"}))
        self.assertEqual(self.end(first, 0)[0], 200)
        third = self.start("m3")
        for sid in (second, third):
            self.assertEqual(self.end(sid, 0)[0], 200)

    def test_pieces_give_update_and_final_events_and_end_returns_the_last_final(self):
        self.b.add_key()
        self.b.fake.script = [(PIECE, {"type": "turn.start"}),
                              (PIECE, {"type": "turn.update", "transcript": "so the quokka"}),
                              (2 * PIECE, {"type": "turn.update", "transcript": "so the quokka sings"}),
                              (2 * PIECE, {"type": "turn.eager_end", "transcript": "so the quokka sings"}),
                              (3 * PIECE, {"type": "turn.end", "transcript": "So the quokka sings."})]
        self.b.fake.on_close = [{"type": "turn.update", "transcript": "and"},
                                {"type": "turn.end", "transcript": "And the last marmot."}]
        self.b.fake.close_delay = 0.5
        sid = self.start()
        events = []
        for seq in range(3):
            status, said = self.piece(sid, seq, tone(seq))
            self.assertEqual(status, 200)
            events += said["events"]
        more, error, seq = self.listen(sid, 3, lambda got, error: any(e["kind"] == "final" for e in events + got))
        events += more
        self.assertIsNone(error)
        texts = [(e["kind"], e["text"]) for e in events]
        self.assertEqual(texts[-1], ("final", "So the quokka sings."))
        self.assertTrue(set(texts[:-1]) <= {("update", "so the quokka"), ("update", "so the quokka sings")}, texts)
        self.assertEqual([e["n"] for e in events], list(range(1, len(events) + 1)))
        began = time.monotonic()
        status, said = self.end(sid, seq, tone(9))
        self.assertLess(time.monotonic() - began, 3)
        self.assertEqual(status, 200)
        self.assertTrue(said["done"])
        self.assertNotIn("error", said)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]],
                         [("update", "and"), ("final", "And the last marmot.")])
        record = self.b.fake.sessions[-1]
        self.assertTrue(record["key_ok"])
        self.assertEqual(record["query"], {"model": ["ink-2"], "encoding": ["pcm_s16le"], "sample_rate": ["16000"],
                                           "cartesia_version": ["2026-08-14"], "turn_end_timeout_ms": ["2000"]})
        self.assertEqual(bytes(record["audio"]), tone(0) + tone(1) + tone(2) + tone(9))
        self.assertTrue(record["close_command"])
        self.assertEqual(self.piece(sid, seq + 1), (410, {"kind": "ended"}))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["box"], line["provider"], line["bytes"], line["why"]), ("m1", "cartesia", 4 * PIECE,
                                                                                      "released"))
        self.assertGreaterEqual(line["drain_ms"], 400)
        # nothing heard is in the log
        self.assertNotIn("quokka", self.b.log())
        self.assertNotIn("marmot", self.b.log())

    def test_end_waits_three_seconds_and_no_longer_for_the_last_words(self):
        self.b.add_key()
        self.b.fake.on_close = [{"type": "turn.end", "transcript": "Too late."}]
        self.b.fake.close_delay = 5
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        began = time.monotonic()
        status, said = self.end(sid, 1)
        took = time.monotonic() - began
        self.assertEqual((status, said["done"], said["events"]), (200, True, []))
        self.assertGreater(took, 2.8)
        self.assertLess(took, 4.5)
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["why"], line["drained"]), ("released", False))

    def test_pieces_out_of_order_are_put_in_order_and_a_missing_one_is_given_up_on(self):
        self.b.add_key()
        sid = self.start()
        for seq in (1, 0, 2, 0, 1):         # the last two are pieces already taken, sent again
            self.assertEqual(self.piece(sid, seq, tone(seq)), (200, {"events": []}))
        self.assertTrue(self.heard(3 * PIECE))
        # 3 never comes: 4 and 5 are held, and with 6 the session goes on without it
        for seq in (4, 5):
            self.piece(sid, seq, tone(seq))
        time.sleep(0.3)
        self.assertEqual(len(self.b.fake.sessions[-1]["audio"]), 3 * PIECE)
        self.piece(sid, 6, tone(6))
        self.assertTrue(self.heard(6 * PIECE))
        for seq in (3, 6):          # too late, and again
            self.piece(sid, seq, tone(seq))
        self.end(sid, 7)
        self.assertEqual(bytes(self.b.fake.sessions[-1]["audio"]),
                         tone(0) + tone(1) + tone(2) + tone(4) + tone(5) + tone(6))

    def test_end_waits_for_pieces_still_on_their_way(self):
        self.b.add_key()
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.piece(sid, 2, tone(2))      # 1 is late
        ended = {}
        import threading
        thread = threading.Thread(target=lambda: ended.update(answer=self.end(sid, 3, tone(3))))
        thread.start()
        time.sleep(0.3)
        self.piece(sid, 1, tone(1))
        thread.join(10)
        self.assertEqual(ended["answer"][0], 200)
        self.assertEqual(bytes(self.b.fake.sessions[-1]["audio"]), tone(0) + tone(1) + tone(2) + tone(3))

    def test_pieces_are_refused_when_they_are_not_pieces(self):
        self.b.add_key()
        sid = self.start()
        for query in ("session=zz&seq=0", f"session={sid}&seq=-1", f"session={sid}&seq=x",
                      f"session={sid}", "seq=0", f"session={sid}&seq=1000001"):
            with self.subTest(query=query):
                self.assertEqual(self.b.call("POST", "/speech/audio?" + query, tone(0))[0], 400)
        self.assertEqual(self.b.call("POST", f"/speech/audio?session={sid}&seq=0", b"\x00\x01\x02")[0], 400)
        self.assertEqual(self.b.call("POST", f"/speech/audio?session={sid}&seq=0", b"\x00" * (64 * 1024 + 2))[0],
                         413)
        self.assertEqual(self.b.call("POST", f"/speech/audio?session={'0' * 32}&seq=0", tone(0)),
                         (410, {"kind": "ended"}))
        self.end(sid, 0)

    def test_a_session_with_no_audio_for_five_seconds_is_ended(self):
        self.b.add_key()
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        time.sleep(6.5)
        self.assertEqual(self.piece(sid, 1, tone(1)), (410, {"kind": "ended"}))
        self.assertEqual(self.b.lines("speechend")[-1]["why"], "idle")
        self.assertTrue(until(lambda: self.b.fake.sessions[-1]["ended"], 5))

    def test_audio_that_stalls_for_five_seconds_still_gets_the_last_words_to_the_page(self):
        # the example: the words so far stand faint, the stand-in has the rest finished
        # and not sent (it sends it when told no more audio comes), and the audio stops
        self.b.add_key()
        self.b.fake.script = [(PIECE, {"type": "turn.update", "transcript": "let's ship the globe"})]
        self.b.fake.on_close = [{"type": "turn.update", "transcript": "let's ship the globe today"},
                                {"type": "turn.end", "transcript": "Let's ship the globe today."}]
        sid = self.start()
        events = []
        for seq in range(2):
            status, said = self.piece(sid, seq, tone(seq))
            self.assertEqual(status, 200)
            events += said["events"]
        more, error, seq = self.listen(sid, 2, lambda got, error: any(e["text"] == "let's ship the globe"
                                                                       for e in events + got))
        events += more
        self.assertEqual([(e["kind"], e["text"]) for e in events][-1], ("update", "let's ship the globe"))
        time.sleep(6.5)                 # past the five seconds with no audio
        began = time.monotonic()
        self.assertEqual(self.piece(sid, seq, tone(seq)),
                         (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        self.assertLess(time.monotonic() - began, 3)
        self.assertTrue(self.b.fake.sessions[-1]["close_command"], "Cartesia was told no more audio comes")
        # kept for the next post too, so an answer that was lost does not lose them
        self.assertEqual(self.end(sid, seq + 1),
                         (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["why"], line["bytes"]), ("idle", 2 * PIECE))
        self.assertIn("drain_ms", line)
        self.assertNotIn("globe", self.b.log())

    # -- failures --------------------------------------------------------------

    def test_the_provider_dropping_mid_session_is_unreachable_and_not_a_refusal(self):
        self.b.add_key()
        self.b.fake.drop_after = 2 * PIECE
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.piece(sid, 1, tone(1))
        _, error, seq = self.listen(sid, 2, lambda events, error: error)
        self.assertEqual(error, "unreachable")
        self.assertEqual(self.piece(sid, seq), (410, {"kind": "ended"}))
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.assertFalse(self.b.call("GET", "/speech")[1]["providers"][0]["refused"])
        self.assertEqual(self.b.lines("speechfail")[-1]["result"], "unreachable")

    def test_a_key_refused_mid_session_is_marked_refused_and_keeps_the_flag(self):
        self.b.add_key()
        self.b.fake.error_after = (PIECE, {"status_code": 401, "error_code": None, "title": "Unauthorized",
                                           "message": "Invalid API key."})
        sid = self.start()
        self.piece(sid, 0, tone(0))
        _, error, _ = self.listen(sid, 1, lambda events, error: error)
        self.assertEqual(error, "refused")
        self.assertTrue(until(lambda: self.b.call("GET", "/speech")[1]["providers"][0]["refused"], 5))
        self.assertRegex(self.b.settings()["speech"]["refused"]["cartesia"], r"^\d{8}T\d{6}$")
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.lines("speechkey")[-1]["change"], "refused")
        # a key added again is no longer marked
        self.b.fake.error_after = None
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["refused"], {})

    def test_a_key_refused_at_the_handshake_is_refused(self):
        self.b.add_key()
        self.b.fake.key = "another-fake-key-0000"
        sid = self.start()
        _, error, _ = self.listen(sid, 0, lambda events, error: error)
        self.assertEqual(error, "refused")
        self.assertEqual(self.b.lines("speechfail")[-1]["status"], 401)
        self.assertTrue(until(lambda: self.b.settings()["speech"]["refused"], 5))

    def test_no_credit_mid_session_is_no_credit_and_not_a_refusal(self):
        self.b.add_key()
        self.b.fake.error_after = (PIECE, {"status_code": 402, "error_code": "quota_exceeded",
                                           "title": "Quota exceeded", "message": "No credits left."})
        sid = self.start()
        self.piece(sid, 0, tone(0))
        _, error, _ = self.listen(sid, 1, lambda events, error: error)
        self.assertEqual(error, "no-credit")
        line = self.b.lines("speechfail")[-1]
        self.assertEqual((line["result"], line["code"]), ("no-credit", "quota_exceeded"))
        time.sleep(0.3)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})


class AgentDoor(unittest.TestCase):
    def test_the_agent_door_lets_none_of_the_routes_through(self):
        import operator_link
        for method, route in ROUTES:
            with self.subTest(route=route):
                self.assertNotIn((method, route), operator_link.AGENT_ROUTES)
                self.assertNotIn(route, operator_link.KNOWN_ROUTES)


class Stopping(unittest.TestCase):
    def test_every_session_is_closed_when_the_board_stops(self):
        b = Board()
        try:
            b.start()
            self.assertEqual(b.add_key(), (200, {"ok": True}))
            status, said = b.call("POST", "/speech/start?box=m1")
            self.assertEqual(status, 200)
            b.call("POST", f"/speech/audio?session={said['session']}&seq=0", tone(0))
            self.assertTrue(until(lambda: b.fake.sessions and len(b.fake.sessions[-1]["audio"]) == PIECE, 10))
            fake = b.fake
            stderr = b.stop()
            self.assertTrue(fake.sessions[-1]["ended"])
            self.assertTrue(fake.sessions[-1]["closed_by_client"])
            self.assertEqual(b.lines("speechend")[-1]["why"], "stop")
            self.assertNotIn(KEY.encode(), stderr)
            self.assertNotIn(KEY, b.log())
        finally:
            b.stop()
            b.remove()


class WithoutWsproto(unittest.TestCase):
    """A board whose .venv has not been synced since wsproto was added."""

    def test_the_board_starts_as_before_with_speech_to_text_off_and_one_warning_line(self):
        blocker = Path(tempfile.mkdtemp(prefix="speech-test-no-wsproto-", dir="/tmp"))
        (blocker / "wsproto").mkdir()
        (blocker / "wsproto" / "__init__.py").write_text('raise ImportError("wsproto is not installed here")\n')
        b = Board(env={"PYTHONPATH": str(blocker)})
        try:
            # a key kept from before: still not on without wsproto
            (b.board.data / "settings.json").write_text(json.dumps({"rev": 3, "values": {"bgcolor": "#101010"},
                "spotify": {}, "speech": {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}}))
            os.chmod(b.board.data / "settings.json", 0o600)
            b.start()
            status, state = b.call("GET", "/state")
            self.assertEqual(status, 200)
            self.assertNotIn("speech", state)
            self.assertNotIn("speech", b.call("GET", "/m/state")[1])
            self.assertEqual(b.call("GET", "/settings")[1]["values"], {"bgcolor": "#101010"})
            self.assertTrue(b.call("GET", "/speech")[1]["providers"][0]["key"])
            status, said = b.call("POST", "/speech/start?box=m1")
            self.assertEqual(status, 503)
            warnings = [line for line in b.log().splitlines() if '"level": "warning"' in line]
            self.assertEqual(len(warnings), 1, warnings)
            self.assertEqual(json.loads(warnings[0]), {**json.loads(warnings[0]), "kind": "speechoff",
                                                       "reason": "wsproto is not installed"})
            self.assertEqual(b.fake.sessions, [])
        finally:
            b.stop()
            b.remove()
            shutil.rmtree(blocker, True)


# -- with no board: the sessions' own caps, and the settings file -----------------

class Notes:
    def __init__(self):
        self.lines, self.refusals = [], []

    def note(self, level, kind, box="", **fields):
        self.lines.append((level, kind, box, fields))

    def refused(self, name, mark):
        self.refusals.append((name, mark))


class StandInStream(speech_to_text.Stream):
    """A provider's stream with no network: it takes the audio, and once told no
    more comes (finish) it sends the words it had finished and not yet sent, after
    `delay` seconds, and ends. A provider with another way of finishing
    would be written the same way: the board only calls finish."""

    def __init__(self, last, delay):
        super().__init__()
        self.last, self.delay = last, delay
        self.heard = bytearray()
        self._task = asyncio.ensure_future(self._run())

    async def _run(self):
        try:
            while True:
                item = await self._next_out()
                if item is speech_to_text.FINISH:
                    await asyncio.sleep(self.delay)
                    for kind, text in self.last:
                        self._event(kind, text)
                    return
                self.heard += item
        finally:
            self._ended()


class StandIn:
    name = "stand-in"
    title = "Stand-in"

    def __init__(self, last=(), delay=0.0):
        self.last, self.delay, self.streams = list(last), delay, []

    def open(self, key):
        self.streams.append(StandInStream(self.last, self.delay))
        return self.streams[-1]


class Stalls(unittest.TestCase):
    """Audio that stops reaching the board: after IDLE_END the session is ended
    as a release ends it, and the words the provider had finished and not sent
    wait, for STALL_KEEP seconds, for the page's next post. The clock is made-up
    (it only moves when a test moves it) and the provider is a stand-in."""

    def run_stall(self, last, body, keep=30.0, delay=0.0, end_wait=1.0):
        """body(sessions, provider, sid, advance) runs once a first piece has been
        answered with the faint words; advance(seconds) moves the clock and gives
        the reaper a look. Answers body's result and the notes."""
        notes = Notes()

        async def go():
            now = [0.0]
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.01, end_wait=end_wait,
                                               keep=keep, clock=lambda: now[0])
            provider = StandIn(last, delay)
            sid, _ = sessions.start(provider, KEY, "m1")
            provider.streams[0]._event("update", "let's ship the globe")
            status, said = await sessions.audio(sid, 0, tone(0))
            self.assertEqual((status, [(e["kind"], e["text"]) for e in said["events"]]),
                             (200, [("update", "let's ship the globe")]))

            async def advance(seconds):
                now[0] += seconds
                await asyncio.sleep(0.1)
            try:
                return await body(sessions, provider, sid, advance)
            finally:
                await sessions.close_all()
        result = asyncio.run(asyncio.wait_for(go(), 20))
        return result, notes

    def test_the_example_the_last_word_the_provider_had_finished_reaches_the_page(self):
        # "let's ship the globe" is faint; "today" is finished and not sent; the audio stalls
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            self.assertTrue(provider.streams[0]._finishing, "the provider was told no more audio comes")
            return await sessions.audio(sid, 1, tone(1))
        answer, notes = self.run_stall([("update", "let's ship the globe today"),
                                        ("final", "Let's ship the globe today.")], body)
        self.assertEqual(answer, (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        ends = [fields for _, kind, _, fields in notes.lines if kind == "speechend"]
        self.assertEqual([f["why"] for f in ends], ["idle"])
        self.assertIn("drain_ms", ends[0])
        self.assertNotIn("globe", repr(notes.lines))

    def test_words_the_provider_has_not_finished_come_as_the_phrase_heard_so_far(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            return await sessions.audio(sid, 1, tone(1))
        answer, _ = self.run_stall([("update", "let's ship the globe today")], body)
        self.assertEqual(answer, (410, {"kind": "ended", "words": "let's ship the globe today"}))

    def test_a_finished_phrase_and_the_next_one_heard_come_in_order(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            return await sessions.audio(sid, 1, tone(1))
        answer, _ = self.run_stall([("final", "Let's ship the globe."), ("update", "and then"),
                                    ("update", "and then the rest")], body)
        self.assertEqual(answer, (410, {"kind": "ended", "words": "Let's ship the globe. and then the rest"}))

    def test_words_already_sent_are_not_sent_again_and_nothing_to_add_keeps_the_plain_answer(self):
        async def body(sessions, provider, sid, advance):
            provider.streams[0]._event("final", "Let's ship the globe.")
            self.assertEqual((await sessions.audio(sid, 1, tone(1)))[1]["events"][0]["text"], "Let's ship the globe.")
            await advance(5.1)
            return await sessions.audio(sid, 2, tone(2))
        answer, _ = self.run_stall([], body)
        self.assertEqual(answer, (410, {"kind": "ended"}))

    def test_the_end_is_answered_with_them_too_and_so_is_every_post_while_they_are_kept(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            return [await sessions.audio(sid, 1, tone(1)), await sessions.end(sid, 2, b""),
                    await sessions.audio(sid, 3, tone(3))]
        answers, _ = self.run_stall([("final", "Let's ship the globe today.")], body)
        self.assertEqual(answers, [(410, {"kind": "ended", "words": "Let's ship the globe today."})] * 3)

    def test_a_post_made_while_the_provider_is_still_asked_waits_for_its_words(self):
        async def body(sessions, provider, sid, advance):
            now = asyncio.get_running_loop().time()
            await advance(5.1)
            answer = await sessions.audio(sid, 1, tone(1))
            return answer, asyncio.get_running_loop().time() - now
        (answer, took), notes = self.run_stall([("final", "Let's ship the globe today.")], body, delay=0.5,
                                               end_wait=2.0)
        self.assertEqual(answer, (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        self.assertGreaterEqual(took, 0.45)

    def test_a_provider_slower_than_the_wait_is_not_waited_for_longer(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            began = asyncio.get_running_loop().time()
            answer = await sessions.audio(sid, 1, tone(1))
            return answer, asyncio.get_running_loop().time() - began
        (answer, took), notes = self.run_stall([("final", "Too late.")], body, delay=5.0, end_wait=0.4)
        self.assertEqual(answer, (410, {"kind": "ended"}))
        self.assertLess(took, 1.5)
        ends = [fields for _, kind, _, fields in notes.lines if kind == "speechend"]
        self.assertEqual((ends[0]["why"], ends[0]["drained"]), ("idle", False))

    def test_the_words_are_let_go_after_the_keep(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            first = await sessions.audio(sid, 1, tone(1))
            await asyncio.sleep(0.5)
            return first, await sessions.audio(sid, 2, tone(2)), dict(sessions.stalled)
        (first, later, kept), _ = self.run_stall([("final", "Let's ship the globe today.")], body, keep=0.3)
        self.assertEqual(first, (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        self.assertEqual(later, (410, {"kind": "ended"}))
        self.assertEqual(kept, {}, "nothing of the words is held once the keep is over")

    def test_a_released_session_keeps_nothing_and_a_session_with_audio_is_not_stalled(self):
        async def body(sessions, provider, sid, advance):
            await advance(3)
            self.assertEqual((await sessions.audio(sid, 1, tone(1)))[0], 200)
            await advance(3)            # 6 s in all, but 3 s since the last audio
            self.assertEqual((await sessions.audio(sid, 2, tone(2)))[0], 200)
            ended = await sessions.end(sid, 3, b"")
            return ended, await sessions.end(sid, 4, b""), dict(sessions.stalled)
        (ended, again, kept), _ = self.run_stall([("final", "Let's ship the globe today.")], body)
        self.assertEqual(ended[0], 200)
        self.assertEqual([(e["kind"], e["text"]) for e in ended[1]["events"]],
                         [("final", "Let's ship the globe today.")])
        self.assertEqual(again, (410, {"kind": "ended"}))
        self.assertEqual(kept, {})

    def test_the_board_stopping_ends_a_session_still_asked_for_its_words(self):
        async def body(sessions, provider, sid, advance):
            await advance(5.1)
            began = asyncio.get_running_loop().time()
            await sessions.close_all()
            return asyncio.get_running_loop().time() - began, dict(sessions.stalled), provider.streams[0].ended.is_set()
        (took, kept, ended), notes = self.run_stall([("final", "Slow.")], body, delay=5.0, end_wait=4.0)
        self.assertLess(took, 2)
        self.assertEqual((kept, ended), ({}, True))


class SessionCaps(unittest.TestCase):
    def setUp(self):
        self.fake = FakeCartesia(KEY)
        self.fake.start()
        self.addCleanup(self.fake.stop)
        patched = mock.patch.dict(os.environ, {"FACILITATOR_SPEECH_CARTESIA_URL": self.fake.url})
        patched.start()
        self.addCleanup(patched.stop)

    def test_a_session_open_past_its_total_is_ended_and_so_is_every_one_at_the_stop(self):
        notes = Notes()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, total=1.0, idle=100, reap_every=0.1)
            cartesia = speech_to_text.PROVIDERS["cartesia"]
            capped, _ = sessions.start(cartesia, KEY, "m1")
            for seq in range(3):
                self.assertEqual((await sessions.audio(capped, seq, tone(seq)))[0], 200)
                await asyncio.sleep(0.2)
            await asyncio.sleep(1.2)
            gone = await sessions.audio(capped, 3, tone(3))
            one, _ = sessions.start(cartesia, KEY, "m2")
            two, _ = sessions.start(cartesia, KEY, "m3")
            self.assertEqual(sessions.start(cartesia, KEY, "m4"), (None, "busy"))
            await sessions.audio(one, 0, tone(0))
            await sessions.audio(two, 0, tone(0))
            await asyncio.sleep(0.3)
            await sessions.close_all()
            return gone, sessions.open
        gone, still_open = asyncio.run(asyncio.wait_for(go(), 20))
        self.assertEqual(gone, (410, {"kind": "ended"}))
        self.assertEqual(still_open, {})
        ends = [(box, fields["why"]) for _, kind, box, fields in notes.lines if kind == "speechend"]
        self.assertEqual(sorted(ends), [("m1", "cap"), ("m2", "stop"), ("m3", "stop")])
        self.assertTrue(until(lambda: all(s["ended"] for s in self.fake.sessions), 5))
        self.assertEqual(len(self.fake.sessions), 3)
        self.assertEqual(notes.refusals, [])
        self.assertNotIn(KEY, repr(notes.lines))

    def test_the_kinds_follow_cartesias_status_and_error_codes(self):
        kind = speech_to_text._kind
        self.assertEqual([kind(401, None), kind(403, None), kind(402, None), kind(429, "quota_exceeded"),
                          kind(500, None), kind(503, None), kind(None, None), kind(429, "concurrency_limited"),
                          kind(400, "model_not_found")],
                         ["refused", "refused", "no-credit", "no-credit", "unreachable", "unreachable",
                          "unreachable", "failed", "failed"])

    def test_the_key_check_follows_no_redirect(self):
        cartesia = speech_to_text.PROVIDERS["cartesia"]
        self.fake.check_answer = (307, None)        # pointing at /elsewhere on the stand-in
        self.assertEqual(asyncio.run(cartesia.check_key(KEY)), "failed")
        self.assertEqual(self.fake.elsewhere, [])


def _load_server(logs):
    """The server as a module, its log folder logs."""
    with mock.patch.dict(os.environ, {"FACILITATOR_LOG_DIR": str(logs)}):
        spec = importlib.util.spec_from_file_location("facilitator_server_speech_test", APP / "server.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    return module


class SettingsFile(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.logs = Path(tempfile.mkdtemp(prefix="speech-test-logs-", dir="/tmp"))
        cls.S = _load_server(cls.logs)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.logs, True)

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="speech-test-settings-", dir="/tmp"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.path = self.dir / "settings.json"
        patched = mock.patch.object(self.S, "SETTINGS_PATH", self.path)
        patched.start()
        self.addCleanup(patched.stop)
        self.S._settings = None
        self.addCleanup(setattr, self.S, "_settings", None)

    def read(self, speech, with_section=True):
        self.S._settings = None
        kept = {"rev": 4, "values": {"bgcolor": "#202020"}, "spotify": {"access": "a", "refresh": "r"}}
        if with_section:
            kept["speech"] = speech
        self.path.write_text(json.dumps(kept))
        with self.S._settings_lock:
            return self.S._settings_file()

    def test_an_old_file_without_the_section_reads_as_no_key(self):
        store = self.read(None, with_section=False)
        self.assertNotIn("speech", store)
        self.assertIsNone(self.S._speech_reading())

    def test_a_malformed_section_reads_as_no_key_and_keeps_everything_else(self):
        good = {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}
        for speech in ("text", [], 5, None, {}, {**good, "provider": "nobody"}, {**good, "keys": []},
                       {**good, "keys": {"cartesia": 5}}, {**good, "keys": {"cartesia": "has a space"}},
                       {**good, "keys": {"cartesia": ""}}, {**good, "keys": {"nobody": KEY}},
                       {**good, "refused": []}, {**good, "refused": {"cartesia": 1}},
                       {**good, "refused": {"nobody": "20261113T101500"}}):
            with self.subTest(speech=speech):
                store = self.read(speech)
                self.assertNotIn("speech", store)
                self.assertEqual((store["rev"], store["values"], store["spotify"]),
                                 (4, {"bgcolor": "#202020"}, {"access": "a", "refresh": "r"}))
                self.assertTrue(self.path.exists(), "a malformed section moved the whole file aside")
        self.assertEqual(self.read(good)["speech"], good)
        self.assertEqual(self.read({k: v for k, v in good.items() if k != "refused"})["speech"], good)

    def test_the_answers_pages_get_never_hold_the_section(self):
        store = self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertEqual(self.S._settings_answer(store), {"rev": 4, "values": {"bgcolor": "#202020"}})

    def test_keep_and_forget_write_the_file_owner_only_and_forget_takes_the_section_out(self):
        self.read(None, with_section=False)
        self.S._speech_keep("cartesia", KEY)
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        kept = json.loads(self.path.read_text())
        self.assertEqual(kept["speech"], {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertEqual((kept["values"], kept["spotify"]), ({"bgcolor": "#202020"}, {"access": "a", "refresh": "r"}))
        self.S._speech_mark_refused("cartesia", speech_to_text.key_mark("some-other-fake-key"))
        self.assertEqual(json.loads(self.path.read_text())["speech"]["refused"], {})     # not the key kept
        self.S._speech_mark_refused("cartesia", speech_to_text.key_mark(KEY))
        self.assertIn("cartesia", json.loads(self.path.read_text())["speech"]["refused"])
        self.assertTrue(self.S._speech_forget("cartesia"))
        self.assertNotIn("speech", json.loads(self.path.read_text()))
        self.assertFalse(self.S._speech_forget("cartesia"))


if __name__ == "__main__":
    unittest.main()
