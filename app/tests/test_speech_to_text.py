"""Speech to text, the board's side: the keys' way in, the routes, the sessions
and the Cartesia and AssemblyAI adapters, against a scratch copy of the board
(scratch_board.py, a free pair of ports and a data folder in the run's TMPDIR,
never 8877) pointed at a stand-in Cartesia and a stand-in AssemblyAI on
127.0.0.1 (fixtures/fake_cartesia.py, fixtures/fake_assemblyai.py) and joined
by a stand-in for the Facilitator app (fixtures/fake_minter.py), which holds
the keys and opens the line to the board as the app does. The board holds no
key: it gets a token for each session down the line. Nothing reaches the real
services, and each key is an obviously fake one made for the run.

  key        a key goes down the line to the app, which checks it with the
             provider (an access token for the stt grant, 10 seconds,
             Cartesia-Version 2026-08-14) and holds it only when the provider
             takes it; the board's settings.json then says only that the
             provider is held (readable only by this account, no key in it); a
             refused key and a check that cannot reach the provider hold
             nothing; removal takes the section out whole; with no app the
             answer is no-app and nothing is kept
  token      one token for each session and two for two at once, each made when
             the session's socket is about to open; the stand-in providers take
             a socket only with a token they made, in the query, and never
             with a key header; each token call's failure is answered as its
             kind; no-app after the wait, and a session saved by a line that
             opens within it; a provider that no longer takes the key is marked
             refused at the token call
  line       the agent key, the phone's door and a second line are refused; the
             app's answers and its report of what it holds are read only from
             its kind of caller
  move       the keys an earlier board's settings file holds are handed to the
             app when its line first opens and taken out of the file, its other
             copies in the board's folder and the old folder a move into the app
             left only after the app stored them, the old folder's record keeping
             its 7-day check true; a key the app could not take is tried again;
             the one-time scan names any file that still holds a key by its path
             (test_speech_move.py has the file-level cases, and
             test_speech_app_line.py runs the app's own built code against a board)
  secret     no key and no token is in any answer of any test, no reading
             (/state, /m/state, /settings, /board-settings.js, GET /speech), no
             log line, not on the server's command line, in settings.json or in
             what it wrote to stderr
  who        an agent's request is refused on every route, the agent door lets
             none of them through, the phone's door without a sign-in is
             refused, and so is a page on this Mac that does not name its own
             origin when it writes
  sessions   start with no key; a third at once; pieces give update and final
             events; pieces out of order, held and given up on; end returns the
             last final, and waits no more than 3 s for it; the idle cap and the
             total cap; every session closed when the board stops
  presses    a start that says its page and press ends every session the same
             page started with a lower press before it is counted: the presses
             whose start's answer and whose end with skip the link lost (the
             phone on LTE, Dec 7) no longer turn its next press away as busy; an
             earlier press that took audio keeps its last words for the page, and
             an end still waiting for pieces that never come goes on without
             them; another page's session, a late start with a lower press and a
             start that says nothing of its page, or says it in another shape,
             end nothing, and a third page is still turned away
  stall      a session with no audio for 30 s (IDLE_END; the board-level tests set
             FACILITATOR_SPEECH_IDLE_END, which only tests set) is ended as a
             release ends it: its provider is asked for its last words, up to 3 s,
             and the page's next post gets them (410 ended, words; or, for a page
             that says got, events), once the keep of 30 s is over they are gone
  freeze     a page whose link froze for 13 s loses nothing: the session stays open,
             pieces ahead of a missing one are held up to 30 s of audio, an end waits
             up to 8 s for the pieces before it, the words are repeated until the
             page says it has them (got), and a lost answer to the end is answered
             again, once, from what is kept for 30 s
  holds      a page that keeps every piece until it is answered (hold=1 at the start,
             answered hold: 120) is waited for as long as audio keeps coming: open
             without audio for 120 s, an end that waits for the pieces before it until
             none has come for 120 s (one that says skip waits for none), the
             provider's last words waited for up to 30 s (45 s once the line to the
             provider was lost and its sound sent again: the new line is handed a
             backlog, so a lost-line dictation of half a minute gets its final words
             and a normal end still stops at 30 s, a lost line that does not finish in
             45 s answers with the rough words, and a session that does not hold keeps
             3 s), the words kept 120 s, the
             cap counted in audio taken, a stream that holds a 310 s backlog, and
             the end's log line saying hold, gap_ms and skipped; a page without it is
             handled as it always was
  failures   the provider dropping mid-session is no failure: a new line is
             opened and sent the audio again, and the words come as they would
             have (test_speech_lines.py has the line going silent and a provider
             that does not come back); refusing the token and out of credit are
             each answered as their kind, and refused marked only for a token the
             provider refused, with the flag kept so the next hold says why
  file       each entry of a settings.json speech section is read on its own: the
             keys that read work beside one that does not (a service this board
             does not list, a stray space), the service in use whose own key does
             not read keeps speech on so a hold is told no-key, a held that is not
             a list of listed services reads as none held, the section is held
             as the file has it and every save writes it back as it was except
             the entry the change set or removed, a key the app now holds for one
             service leaves every other entry, a section that cannot hold entries
             is carried whole until a key the app holds replaces it, and one
             warning line at start names the services and never a key; an old
             file without a section reads as no key
  missing    a board without wsproto starts as before, with speech to text off
             and one warning line
  opus       a phone that asks for its audio as Opus (audio=opus at the start) is
             answered audio: "opus" when it comes through the phone's door, and a
             page on this Mac, or one that does not ask, is not; the pieces are
             length-led Opus packets, turned back into the same PCM, in order and
             once each, before Cartesia or AssemblyAI gets them; a body that is not
             whole packets is refused; a time held ahead of a missing piece is
             counted in audio, not bytes; 1 s of packets that give no sound ends
             the session with the error kind audio; the end's log line says audio,
             wire and bytes, and a PCM session's line says nothing new
  provider   AssemblyAI beside Cartesia: its key checked with a temporary
             token and held beside Cartesia's, the provider in use chosen by
             name, Cartesia the default; its socket opened with the token,
             Universal-3.6 Pro and 16 kHz audio in pieces of 50 to 100 ms; a
             turn in progress an update and a formatted final a final; a
             release sending ForceEndpoint and then Terminate, with the last
             words a final; each of its failure codes answered as its kind
  model      each provider lists its own live models (the first is the one used
             until a pick) and GET /speech carries the list and the pick; a pick
             (POST /speech/model, no key needed) is kept per provider beside the
             keys and reaches the provider's connection address for every model
             listed, and never the other provider's; a pick the list lacks, an
             unknown provider or any other body is refused and saves nothing; a
             saved model a provider no longer lists, or none saved (an older
             install), reads and connects as the first; a file with no pick has
             no models field; a bad entry costs the keys nothing
  language   a dictation that is not in the device's language still comes out in
             its own language (English heard as Hebrew, Dec 7, a short phrase the
             provider had no language for): the board reads the languages of the
             start request's Accept-Language (languages_of: base codes, most
             preferred first, q=0 and * left out, at most 6) and hints them to
             the provider as a bias, never a limit, so no language is pinned.
             AssemblyAI gets them in its contextual prompt ("Dictated message,
             usually in English or Hebrew.") and never language_codes; ink-preview
             gets a language_hint for each it lists, and ink-2, which errors on a
             hint, none; a device that names no language, or none the provider
             hears, connects exactly as before; the stand-ins take the prompt and
             the hints as the providers document them and refuse the rest; the
             start's log line names the languages, a Hebrew phrase from a device
             set to English reaches the page as spoken, and the phone's door
             hints them as a page on this Mac does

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
import threading
import time
import unittest
import importlib.util
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(APP))

import bridge_auth  # noqa: E402
import fake_cartesia  # noqa: E402
import opus_audio  # noqa: E402
import opus_packets  # noqa: E402
import speech_to_text  # noqa: E402
import ws_client  # noqa: E402
from fake_assemblyai import FakeAssemblyAI  # noqa: E402
from fake_cartesia import FakeCartesia  # noqa: E402
from fake_minter import FakeMinter  # noqa: E402
from scratch_board import NO_PROXY, ScratchBoard, WindowBoard, until  # noqa: E402

KEY = "fake-cartesia-key-for-tests-" + secrets.token_hex(8)
ASSEMBLY_KEY = "fake-assemblyai-key-for-tests-" + secrets.token_hex(8)
THIRD_KEY = "fake-third-service-key-for-tests-" + secrets.token_hex(8)       # a service this board does not list
PIECE = 3200            # bytes: 100 ms of 16 kHz 16-bit mono
ROUTES = (("GET", "/speech"), ("POST", "/speech/key"), ("POST", "/speech/provider"), ("POST", "/speech/model"),
          ("POST", "/speech/start"), ("POST", "/speech/audio"), ("POST", "/speech/end"),
          ("GET", "/speech/line"), ("POST", "/speech/answer"), ("POST", "/speech/held"))
# each provider's live models as its own documentation names them (value, the name a page shows), the first the
# one used until a person picks another. Written out here and not read from the board, so a change to a list
# is a change to this test too (the stand-ins in fixtures/ keep the same lists, to refuse any other value)
CARTESIA_MODELS = [("ink-2", "Ink 2"), ("ink-preview", "Ink Preview")]
ASSEMBLY_MODELS = [("universal-3-6-pro", "Universal-3.6 Pro Realtime"),
                   ("assemblyai-stt-3-7-realtime-agent", "AssemblyAI-STT-3.7-Realtime-Agent"),
                   ("assemblyai-stt-3-7-realtime", "AssemblyAI-STT-3.7-Realtime")]


def speech_answer(provider, keys=(), picks=None, refused=()):
    """What GET /speech answers (status, body): the provider in use, and for each provider whether a key is
    held, whether it was refused, its models and the one picked (the first with no pick)."""
    picks = picks or {}
    rows = [{"value": value, "title": title, "key": value in keys, "refused": value in refused,
             "model": picks.get(value, models[0][0]),
             "models": [{"value": v, "name": n} for v, n in models]}
            for value, title, models in (("cartesia", "Cartesia", CARTESIA_MODELS),
                                         ("assemblyai", "AssemblyAI", ASSEMBLY_MODELS))]
    return 200, {"provider": provider, "providers": rows}


def cartesia_query(model, hints=()):
    """The query a Cartesia connection is made with, as the stand-in records it, with a language_hint for each
    of the hints given (none: the query as it was before the device's languages were hinted)."""
    return {"model": [model], "encoding": ["pcm_s16le"], "sample_rate": ["16000"],
            "cartesia_version": ["2026-08-14"], "turn_end_timeout_ms": ["2000"],
            **({"language_hint": list(hints)} if hints else {})}


def assembly_query(model, prompt=None):
    """The query an AssemblyAI connection is made with, as the stand-in records it, with the contextual prompt
    given (none: the query as it was before the device's languages were hinted)."""
    return {"speech_model": [model], "encoding": ["pcm_s16le"], "sample_rate": ["16000"],
            **({"prompt": [prompt]} if prompt else {})}


async def TOKEN_SOURCE(name):
    """A token source for the no-network stand-in providers, which never open a socket."""
    return "a-token-nothing-takes", None


def tone(n, size=PIECE):
    """A piece of audio told apart from the others by its bytes."""
    return bytes([n % 256, 0]) * (size // 2)


class Board:
    """The scratch board, the stand-in providers and the stand-in app for one test class. Every answer any test
    gets is checked for a key and for a token before the test sees it, and so is every file under the board's
    folder once the keys have moved (see the move tests)."""

    def __init__(self, env=None, app=True, lock=False):
        self.fake = FakeCartesia(KEY)
        self.fake.start()
        self.assembly = FakeAssemblyAI(ASSEMBLY_KEY)
        self.assembly.start()
        self.root = Path(tempfile.mkdtemp(prefix="speech-test-")).resolve()
        self.board = (WindowBoard if lock else ScratchBoard)(self.root)
        self.env = {"FACILITATOR_SPEECH_CARTESIA_URL": self.fake.url,
                    "FACILITATOR_SPEECH_ASSEMBLYAI_URL": self.assembly.url, **(env or {})}
        self.minter = FakeMinter(self.board.base, self.fake.url, self.assembly.url,
                                 headers=self.app_headers() if lock else {"Origin": self.board.base})
        self.app = app

    def app_headers(self):
        """What the app's line carries on a board with its lock on: the window cookie and the board's own origin."""
        return {"Cookie": "facilitator_window_%d=%s" % (self.board.port, self.board.value), "Origin": self.board.base}

    def start(self):
        with mock.patch.dict(os.environ, self.env):
            self.board.start()
        if self.app:
            self.open_the_line()

    def open_the_line(self):
        self.minter.start()
        assert self.minter.connected.wait(15), "the stand-in app's line never opened"

    def stop(self):
        """Stops the board, and answers what it wrote to stderr."""
        self.minter.stop()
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
        self.assembly.stop()
        return said

    def remove(self):
        shutil.rmtree(self.root, True)

    @property
    def page(self):
        """What a page of the board sends: its origin, and the window cookie on a board with its lock on."""
        if isinstance(self.board, WindowBoard):
            return self.board.window()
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
        assert ASSEMBLY_KEY.encode() not in said, f"{route} answered the AssemblyAI key"
        assert THIRD_KEY.encode() not in said, f"{route} answered a key it does not list"
        for fake in (self.fake, self.assembly):
            for token in list(fake.minted):
                assert token.encode() not in said, f"{route} answered a token"
        return status, said

    def call(self, method, route, body=b"", headers=None, port=None):
        status, said = self.raw(method, route, body, headers, port)
        try:
            return status, json.loads(said)
        except ValueError:
            return status, said

    def sign_in_the_phone(self):
        """The cookie of a phone signed in to this board's gate."""
        auth = self.board.data / "bridge-auth.json"
        with mock.patch.object(bridge_auth, "AUTH_FILE", auth), \
                mock.patch.object(bridge_auth, "LOCK_FILE", auth.with_suffix(".lock")):
            bridge_auth.set_password("Fixture-Bridge-7")
            verdict, token = bridge_auth.login("Fixture-Bridge-7")
        assert verdict == "ok", verdict
        return "%s=%s" % (bridge_auth.COOKIE, token)

    def phone(self, method, route, body=b"", cookie=""):
        """A call through the phone's door, signed in as cookie says."""
        base = f"http://127.0.0.1:{self.board.port + 1}"
        return self.call(method, route, body, port=self.board.port + 1,
                         headers={"Origin": base, "Sec-Fetch-Site": "same-origin", "Cookie": cookie})

    def add_key(self, key=KEY, provider="cartesia"):
        return self.call("POST", "/speech/key", json.dumps({"provider": provider, "key": key}))

    def remove_key(self, provider="cartesia"):
        return self.call("POST", "/speech/key", json.dumps({"provider": provider, "key": None}))

    def use(self, provider):
        return self.call("POST", "/speech/provider", json.dumps({"provider": provider}))

    def settings(self):
        path = self.board.data / "settings.json"
        return json.loads(path.read_text()) if path.exists() else {}

    def log(self):
        return "".join(p.read_text() for p in sorted(self.board.logs.glob("*")) if p.is_file())

    def lines(self, kind):
        return [json.loads(line) for line in self.log().splitlines() if f'"kind": "{kind}"' in line]

    def holders(self):
        """Every file under the board's folder that holds a key or a token (relative paths), which the tests
        say is none."""
        needles = [KEY.encode(), ASSEMBLY_KEY.encode()]
        for fake in (self.fake, self.assembly):
            needles += [token.encode() for token in fake.minted]
        found = []
        for base in (self.board.outer, self.board.logs):
            for path in sorted(base.rglob("*")):
                if path.is_file() and not path.is_symlink():
                    data = path.read_bytes()
                    if any(needle in data for needle in needles):
                        found.append(str(path.relative_to(self.root)))
        return found


class Helpers:
    """What a test of a session on the scratch board does, for any provider."""

    def start(self, box="m1", hold=False):
        status, said = self.b.call("POST", f"/speech/start?box={box}" + ("&hold=1" if hold else ""))
        self.assertEqual(status, 200, said)
        self.assertRegex(said["session"], r"^[0-9a-f]{32}$")
        return said["session"]

    def piece(self, sid, seq, pcm=b""):
        return self.b.call("POST", f"/speech/audio?session={sid}&seq={seq}", pcm)

    def end(self, sid, seq, pcm=b""):
        return self.b.call("POST", f"/speech/end?session={sid}&seq={seq}", pcm)

    def heard(self, count, fake=None):
        """Waits for the stand-in to have count bytes of audio on its latest socket."""
        fake = fake or self.b.fake
        return until(lambda: fake.sessions and len(fake.sessions[-1]["audio"]) >= count, 10)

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


IDLE = "2"      # the idle end the board-level tests set (FACILITATOR_SPEECH_IDLE_END), so none sleeps 30 s


class OnTheBoard(Helpers, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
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
        self.b.minter.fail.clear()
        self.b.minter.silent.clear()
        self.b.minter.delay = 0.0
        self.b.minter.come_back()
        self.assertTrue(self.b.minter.connected.wait(15))
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))

    # -- the key ---------------------------------------------------------------

    def test_a_key_goes_down_the_line_to_the_app_which_checks_it_and_holds_it_and_the_file_holds_none(self):
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        [check] = self.b.fake.checks
        self.assertEqual(check, {"key_ok": True, "version": "2026-08-14",
                                 "asked": {"grants": {"stt": True}, "expires_in": 10}})
        path = self.b.board.data / "settings.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(self.b.settings()["speech"], {"provider": "cartesia", "keys": {}, "refused": {},
                                                       "held": ["cartesia"]})
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})
        self.assertEqual(self.b.minter.seen[-1], {"op": "add", "provider": "cartesia"})
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia",)))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.call("GET", "/m/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.lines("speechkey")[-1]["change"], "added")
        self.assertEqual(self.b.holders(), [])

    def test_a_refused_key_and_a_check_that_cannot_reach_the_provider_hold_nothing(self):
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
        self.assertEqual(self.b.minter.keys, {})
        self.assertNotIn("speech", self.b.settings())
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        self.assertNotIn("speech", self.b.call("GET", "/m/state")[1])
        self.assertEqual([line["result"] for line in self.b.lines("speechkey")[-4:]],
                         ["refused", "unreachable", "failed", "unreachable"])

    def test_a_key_whose_account_has_no_credit_is_held_and_says_so(self):
        self.b.fake.check_answer = (402, "quota_exceeded")
        self.assertEqual(self.b.add_key(), (200, {"ok": True, "kind": "no-credit"}))
        self.assertIn("speech", self.b.settings())
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})

    def test_removal_has_the_app_delete_the_key_and_takes_the_section_out_whole(self):
        self.b.add_key()
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))
        self.assertEqual(self.b.minter.seen[-1], {"op": "remove", "provider": "cartesia"})
        self.assertEqual(self.b.minter.keys, {})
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

    def test_no_key_and_no_token_is_in_any_reading_log_line_file_or_the_command_line(self):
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
        self.assertNotIn(KEY, (self.b.board.data / "settings.json").read_text())      # the app holds it, and only the app
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})
        self.assertNotIn(KEY, self.b.log())
        self.assertTrue(self.b.fake.minted)
        for token in self.b.fake.minted:
            self.assertNotIn(token, self.b.log())
        self.assertEqual(self.b.holders(), [])
        command = subprocess.run(["ps", "-o", "command=", "-p", str(self.b.board.proc.pid)],
                                 capture_output=True, text=True).stdout
        self.assertIn("server.py", command)
        self.assertNotIn(KEY, command)
        self.assertNotIn(KEY, "".join(os.environ.values()))

    # -- who may ask -----------------------------------------------------------

    def test_an_agents_request_is_refused_on_every_route(self):
        self.b.add_key()
        piece = "?session=" + "0" * 32 + "&seq=0"
        asks = {"/speech": "", "/speech/key": "", "/speech/provider": "", "/speech/model": "",
                "/speech/start": "?box=m1", "/speech/audio": piece, "/speech/end": piece,
                "/speech/line": "", "/speech/answer": "", "/speech/held": ""}
        for method, route in ROUTES:
            with self.subTest(route=route):
                body = json.dumps({"provider": "cartesia", "key": None}) if route == "/speech/key" else b""
                status, said = self.b.call(method, route + asks[route], body, headers={})
                self.assertEqual(status, 403, said)
        self.assertIn("speech", self.b.settings())      # the removal an agent asked for did nothing
        self.assertEqual(self.b.fake.sessions, [])
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})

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
        for route in ("/speech/key", "/speech/provider", "/speech/start"):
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

    # -- a page's own earlier presses ------------------------------------------------

    def page_start(self, page, press, box="m1"):
        """A start as the pages make one: holding, and saying which page and which of its presses."""
        return self.b.call("POST", f"/speech/start?box={box}&hold=1&page={page}&press={press}")

    def replaced(self, count):
        """Waits for count speechend lines that say the board ended a session for its page's next press."""
        return until(lambda: len([line for line in self.b.lines("speechend") if line["why"] == "replaced"]) >= count, 5)

    def test_a_page_whose_start_answer_and_skip_end_were_lost_is_not_turned_away_by_its_own_sessions(self):
        # the phone on LTE, Dec 7: one press whose start's answer the link lost, so the page never
        # learned its session, and one let go before the microphone opened whose end with skip never
        # arrived. Each holding session waits two minutes for audio, and the page's next presses were
        # turned away as busy ("Already listening on another screen.") with no other screen listening
        self.b.add_key()
        phone = secrets.token_hex(16)
        status, lost_answer = self.page_start(phone, 1)
        self.assertEqual(status, 200, lost_answer)
        status, lost_end = self.page_start(phone, 2)
        self.assertEqual(status, 200, lost_end)
        status, said = self.page_start(phone, 3)
        self.assertEqual(status, 200, f"the page's own earlier presses held both places: {said}")
        # both earlier ones are over, at once, and say why; the newest listens
        self.assertTrue(self.replaced(2))
        for earlier in (lost_answer, lost_end):
            self.assertEqual(self.piece(earlier["session"], 0, tone(0)), (410, {"kind": "ended"}))
        self.assertEqual(self.piece(said["session"], 0, tone(0))[0], 200)
        line = [line for line in self.b.lines("speechend") if line["why"] == "replaced"][-1]
        self.assertEqual((line["bytes"], line["hold"]), (0, True))
        self.assertLess(line["seconds"], 5)
        self.assertEqual(self.end(said["session"], 1)[0], 200)

    def test_a_start_ends_only_its_own_pages_earlier_presses_and_the_places_stay_two(self):
        self.b.add_key()
        mac, phone = secrets.token_hex(16), secrets.token_hex(16)
        status, listening = self.page_start(mac, 1)
        self.assertEqual(status, 200, listening)
        mac_sid = listening["session"]
        self.assertEqual(self.piece(mac_sid, 0, tone(0))[0], 200)
        status, first = self.page_start(phone, 7)
        self.assertEqual(status, 200, first)
        # a third page is turned away while two listen, as before
        self.assertEqual(self.page_start(secrets.token_hex(16), 1), (429, {"kind": "busy"}))
        # and so is a start of the phone's that comes late, after its newer one: it ends none of it
        self.assertEqual(self.page_start(phone, 6), (429, {"kind": "busy"}))
        # a page that says nothing of itself, or says it in another shape, ends nothing either
        for query in ("", f"&page={phone}", "&press=8", f"&page={phone.upper()}&press=8", f"&page={phone[:-1]}&press=8",
                      f"&page={phone}&press=x", f"&page={phone}&press=1000001"):
            with self.subTest(query=query):
                self.assertEqual(self.b.call("POST", "/speech/start?box=m3&hold=1" + query), (429, {"kind": "busy"}))
        self.assertEqual(self.piece(mac_sid, 1, tone(1))[0], 200)
        self.assertEqual(self.piece(first["session"], 0, tone(0))[0], 200)
        # the phone's next press takes its place from its own earlier one, and the Mac's listening goes on
        status, second = self.page_start(phone, 8)
        self.assertEqual(status, 200, second)
        self.assertTrue(self.replaced(1))
        self.assertEqual(self.piece(first["session"], 1, tone(1))[0], 410)
        self.assertEqual(self.piece(mac_sid, 2, tone(2))[0], 200)
        self.assertEqual(self.end(mac_sid, 3)[0], 200)
        self.assertEqual(self.end(second["session"], 0)[0], 200)

    def test_an_earlier_press_that_took_audio_keeps_its_last_words_for_its_page(self):
        self.b.add_key()
        self.b.fake.script = [(PIECE, {"type": "turn.update", "transcript": "let's ship the globe"})]
        self.b.fake.on_close = [{"type": "turn.update", "transcript": "let's ship the globe today"},
                                {"type": "turn.end", "transcript": "Let's ship the globe today."}]
        phone = secrets.token_hex(16)
        status, first = self.page_start(phone, 1)
        self.assertEqual(status, 200, first)
        sid = first["session"]
        events = []
        for seq in range(2):
            status, said = self.piece(sid, seq, tone(seq))
            self.assertEqual(status, 200)
            events += said["events"]
        more, error, seq = self.listen(sid, 2, lambda got, error: any(e["text"] == "let's ship the globe"
                                                                       for e in events + got))
        self.assertEqual([(e["kind"], e["text"]) for e in events + more][-1], ("update", "let's ship the globe"))
        heard_by = self.b.fake.sessions[-1]
        # the link went, and the page gave up on this press; its next one ends it as a stall ends one
        status, second = self.page_start(phone, 2)
        self.assertEqual(status, 200, second)
        self.assertEqual(self.piece(sid, seq, tone(seq)), (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        self.assertTrue(heard_by["close_command"], "Cartesia was told no more audio comes")
        self.assertTrue(self.replaced(1))
        line = [line for line in self.b.lines("speechend") if line["why"] == "replaced"][-1]
        self.assertEqual(line["bytes"], 2 * PIECE)      # the two pieces of sound; the listening ones were empty
        self.assertNotIn("globe", self.b.log())
        self.assertEqual(self.end(second["session"], 0)[0], 200)

    def test_an_end_still_waiting_for_pieces_that_never_come_is_let_go_by_its_pages_next_press(self):
        # the page sent its end and gave up on it before the board answered: the end waits for the
        # missing piece for as long as two minutes, and the page's next press does not wait with it
        self.b.add_key()
        phone = secrets.token_hex(16)
        status, first = self.page_start(phone, 1)
        self.assertEqual(status, 200, first)
        sid = first["session"]
        self.piece(sid, 0, tone(0))
        self.piece(sid, 2, tone(2))      # 1 never comes
        ended = {}
        thread = threading.Thread(target=lambda: ended.update(answer=self.end(sid, 3, tone(3))))
        thread.start()
        time.sleep(0.5)
        self.assertNotIn("answer", ended, "the end waits for the missing piece")
        status, second = self.page_start(phone, 2)
        self.assertEqual(status, 200, second)
        thread.join(10)
        self.assertEqual(ended["answer"][0], 200, "the end went on without the missing piece")
        self.assertTrue(ended["answer"][1]["done"])
        self.assertTrue(until(lambda: self.b.lines("speechend") and self.b.lines("speechend")[-1].get("skipped") == 1, 5))
        self.assertEqual(self.end(second["session"], 0)[0], 200)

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
        self.assertTrue(record["token_ok"])
        self.assertFalse(record["key_header"])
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

    def test_the_end_line_carries_the_times_of_the_end_for_cartesia_too(self):
        self.b.add_key()
        self.b.fake.on_close = [{"type": "turn.end", "transcript": "And the last marmot."}]
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said = self.end(sid, 1)
        self.assertEqual((status, said["done"], [(e["kind"], e["text"]) for e in said["events"]]),
                         (200, True, [("final", "And the last marmot.")]))
        line = self.b.lines("speechend")[-1]
        for field in ("fin_sent_ms", "fin_final_ms", "fin_end_ms"):
            self.assertIsInstance(line[field], int, field)
        self.assertEqual(line["fin_finals"], 1)
        self.assertNotIn("fin_term_ms", line)

    def test_end_waits_three_seconds_and_no_longer_for_the_last_words(self):
        self.b.add_key()
        self.b.fake.on_close = [{"type": "turn.end", "transcript": "Too late."}]
        self.b.fake.close_delay = 5
        before = len(self.b.lines("speechend"))
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        began = time.monotonic()
        status, said = self.end(sid, 1)
        took = time.monotonic() - began
        self.assertEqual((status, said["done"], said["events"]), (200, True, []))
        self.assertGreater(took, 2.8)
        self.assertLess(took, 4.5)
        # the session is closed just after the answer, so the line follows it
        self.assertTrue(until(lambda: len(self.b.lines("speechend")) > before, 10))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["why"], line["drained"]), ("released", False))

    def test_pieces_out_of_order_are_put_in_order_and_a_late_one_is_waited_for(self):
        self.b.add_key()
        sid = self.start()
        for seq in (1, 0, 2, 0, 1):         # the last two are pieces already taken, sent again
            self.assertEqual(self.piece(sid, seq, tone(seq)), (200, {"events": []}))
        self.assertTrue(self.heard(3 * PIECE))
        # 3 is late: 4, 5 and 6 are held behind it however many come (the page sends every piece until
        # the board has taken it), and the provider hears nothing past 2 until 3 comes
        for seq in (4, 5, 6):
            self.piece(sid, seq, tone(seq))
        time.sleep(0.3)
        self.assertEqual(len(self.b.fake.sessions[-1]["audio"]), 3 * PIECE)
        self.piece(sid, 3, tone(3))
        self.assertTrue(self.heard(7 * PIECE))
        for seq in (3, 6):          # taken, and sent again
            self.piece(sid, seq, tone(seq))
        self.end(sid, 7)
        self.assertEqual(bytes(self.b.fake.sessions[-1]["audio"]), b"".join(tone(seq) for seq in range(7)))

    def test_the_start_answer_says_pieces_are_sent_again_and_got_is_read_as_a_number(self):
        self.b.add_key()
        status, said = self.b.call("POST", "/speech/start?box=m1")
        self.assertEqual((status, said["resend"]), (200, True))
        self.assertRegex(said["session"], r"^[0-9a-f]{32}$")
        sid = said["session"]
        for query in (f"session={sid}&seq=9&got=x", f"session={sid}&seq=9&got=-1", f"session={sid}&seq=9&got=1000001"):
            with self.subTest(query=query):
                self.assertEqual(self.b.call("POST", "/speech/audio?" + query, tone(9))[0], 400)
        self.assertEqual(self.b.call("POST", f"/speech/audio?session={sid}&seq=0&got=0", tone(0)), (200, {"events": []}))
        self.end(sid, 1)

    def test_a_page_that_asks_for_hold_is_told_the_seconds_the_session_waits_and_one_that_does_not_is_answered_as_before(self):
        self.b.add_key()
        status, said = self.b.call("POST", "/speech/start?box=m1&hold=1")
        self.assertEqual((status, set(said), said["resend"], said["hold"]), (200, {"session", "resend", "hold"}, True, 120))
        self.assertEqual(said["hold"], int(speech_to_text.HOLD_END))
        status, plain = self.b.call("POST", "/speech/start?box=m2")
        self.assertEqual((status, set(plain), plain["resend"]), (200, {"session", "resend"}, True))
        # only the value 1 asks
        for sid in (said["session"], plain["session"]):
            self.end(sid, 0)
        status, other = self.b.call("POST", "/speech/start?box=m1&hold=0")
        self.assertEqual((status, set(other)), (200, {"session", "resend"}))
        self.end(other["session"], 0)

    def test_an_end_that_says_skip_does_not_wait_for_missing_pieces_and_a_holding_sessions_line_says_so(self):
        self.b.add_key()
        for hold in (True, False):
            sid = self.start("m1", hold=hold)
            self.piece(sid, 0, tone(0))
            self.piece(sid, 2, tone(2))      # 1 never comes
            began = time.monotonic()
            status, said = self.b.call("POST", f"/speech/end?session={sid}&seq=3&skip=1", tone(3))
            self.assertEqual(status, 200, said)
            self.assertLess(time.monotonic() - began, 5.0, "no wait for the missing piece (a holding session would wait 2 minutes)")
            self.assertTrue(until(lambda: self.b.fake.sessions[-1]["ended"], 5))
            self.assertEqual(bytes(self.b.fake.sessions[-1]["audio"]), tone(0) + tone(2) + tone(3))
            line = self.b.lines("speechend")[-1]
            if hold:
                self.assertEqual((line["hold"], line["skipped"], line["gap_ms"]), (True, 1, 0))
            else:
                self.assertNotIn("hold", line)

    def test_words_are_repeated_until_the_page_says_it_has_them(self):
        self.b.add_key()
        self.b.fake.script = [(PIECE, {"type": "turn.update", "transcript": "so the quokka"})]
        sid = self.start()
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.heard(PIECE)
        seen = []
        for seq in range(1, 80):
            status, said = self.b.call("POST", f"/speech/audio?session={sid}&seq={seq}&got=0", tone(seq))
            self.assertEqual(status, 200, said)
            seen = said["events"]
            if seen:
                break
            time.sleep(0.1)
        self.assertEqual([(e["kind"], e["text"], e["n"]) for e in seen], [("update", "so the quokka", 1)])
        # the page did not say it has them: they come again; saying it has them, they do not
        again = self.b.call("POST", f"/speech/audio?session={sid}&seq=90&got=0", tone(90))[1]
        self.assertEqual([e["n"] for e in again["events"]], [1])
        done = self.b.call("POST", f"/speech/audio?session={sid}&seq=91&got=1", tone(91))[1]
        self.assertEqual(done["events"], [])
        self.end(sid, 92)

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

    def test_a_session_with_no_audio_for_the_idle_end_is_ended(self):
        self.b.add_key()
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        time.sleep(3.5)
        self.assertEqual(self.piece(sid, 1, tone(1)), (410, {"kind": "ended"}))
        self.assertEqual(self.b.lines("speechend")[-1]["why"], "idle")
        self.assertTrue(until(lambda: self.b.fake.sessions[-1]["ended"], 5))

    def test_audio_that_stalls_for_the_idle_end_still_gets_the_last_words_to_the_page(self):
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
        time.sleep(3.5)                 # past the idle end with no audio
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

    def test_the_provider_dropping_mid_session_is_replaced_its_audio_sent_again_and_not_a_refusal(self):
        # a line that drops with no close of its own is lost, not failed: a new one, with a token of its own,
        # is sent the audio since the last finished phrase (here all of it) and the words come as they would
        # have (test_speech_lines.py has the line going silent, and a provider that does not come back)
        self.b.add_key()
        self.b.fake.drop_after = 2 * PIECE
        self.b.fake.script = [(4 * PIECE, {"type": "turn.end", "transcript": "So the quokka sings."})]
        fails = len(self.b.lines("speechfail"))
        sid = self.start()
        self.assertTrue(until(lambda: self.b.fake.sessions, 5))
        self.b.fake.drop_after = None           # only the first line drops
        for seq in range(4):
            self.assertEqual(self.piece(sid, seq, tone(seq))[0], 200)
        events, error, seq = self.listen(sid, 4, lambda events, error: error or any(e["kind"] == "final" for e in events))
        self.assertIsNone(error)
        self.assertEqual([(e["kind"], e["text"]) for e in events], [("final", "So the quokka sings.")])
        first, second = self.b.fake.sessions
        self.assertEqual(bytes(first["audio"]), tone(0) + tone(1))
        self.assertEqual(bytes(second["audio"]), tone(0) + tone(1) + tone(2) + tone(3))
        self.assertTrue(first["token_ok"] and second["token_ok"])
        status, said = self.end(sid, seq)
        self.assertEqual((status, said["done"]), (200, True))
        self.assertNotIn("error", said)
        self.assertTrue(until(lambda: self.b.lines("speechend")[-1:] and self.b.lines("speechend")[-1].get("lines"), 10))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["lines"], line["resent_ms"]), (2, 200))
        lost, back = self.b.lines("speechlost")[-1], self.b.lines("speechback")[-1]
        self.assertEqual((lost["provider"], lost["why"], lost["line"], back["line"], back["resent_ms"]),
                         ("cartesia", "dropped", 1, 2, 200))
        self.assertEqual(len(self.b.lines("speechfail")), fails)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.assertFalse(self.b.call("GET", "/speech")[1]["providers"][0]["refused"])
        self.assertNotIn("quokka", self.b.log())

    def test_a_key_the_provider_no_longer_takes_is_refused_at_the_token_call_and_marked_so_and_keeps_the_flag(self):
        self.b.add_key()
        self.b.fake.key = "another-fake-key-0000"       # the provider no longer takes the key the app holds
        sid = self.start()
        _, error, _ = self.listen(sid, 0, lambda events, error: error)
        self.assertEqual(error, "refused")
        self.assertTrue(until(lambda: self.b.call("GET", "/speech")[1]["providers"][0]["refused"], 5))
        self.assertRegex(self.b.settings()["speech"]["refused"]["cartesia"], r"^\d{8}T\d{6}$")
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertIn("refused", [line["change"] for line in self.b.lines("speechkey")])
        line = self.b.lines("speechfail")[-1]
        self.assertEqual((line["result"], line["step"]), ("refused", "token"))
        self.assertEqual(self.b.fake.sessions, [])          # no socket was opened: the token was never made
        self.assertEqual(self.b.minter.held(), {"cartesia": "refused"})
        # a key added again is no longer marked
        self.b.fake.key = KEY
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.assertEqual(self.b.minter.held(), {"cartesia": "ok"})

    def test_a_token_the_provider_does_not_know_is_refused_at_the_handshake(self):
        self.b.add_key()
        self.b.minter.bad_token = True
        try:
            sid = self.start()
            _, error, _ = self.listen(sid, 0, lambda events, error: error)
        finally:
            self.b.minter.bad_token = False
        self.assertEqual(error, "refused")
        self.assertEqual(self.b.lines("speechfail")[-1]["status"], 401)
        self.assertFalse(self.b.fake.sessions[-1]["token_ok"])
        time.sleep(0.3)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})        # the key was not what failed

    def test_a_token_the_socket_refuses_is_refused_and_does_not_mark_the_key(self):
        self.b.add_key()
        self.b.fake.error_after = (PIECE, {"status_code": 401, "error_code": None, "title": "Unauthorized",
                                           "message": "Invalid token."})
        sid = self.start()
        self.piece(sid, 0, tone(0))
        _, error, _ = self.listen(sid, 1, lambda events, error: error)
        self.assertEqual(error, "refused")
        time.sleep(0.3)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.assertFalse(self.b.call("GET", "/speech")[1]["providers"][0]["refused"])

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


class AssemblyAIOnTheBoard(Helpers, unittest.TestCase):
    """AssemblyAI beside Cartesia, on the same scratch board and its stand-ins."""

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
        cls.b.start()

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        cls.b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"
        for word in ("quokka", "marmot"):
            assert word not in log, "the board wrote what was heard to its log"

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.b.assembly.reset()
        self.b.assembly.key = ASSEMBLY_KEY
        self.b.minter.fail.clear()
        self.b.minter.silent.clear()
        self.b.minter.come_back()
        self.assertTrue(self.b.minter.connected.wait(15))
        for provider in ("cartesia", "assemblyai"):
            self.assertEqual(self.b.remove_key(provider), (200, {"ok": True}))

    def heard(self, count, fake=None):
        return super().heard(count, fake or self.b.assembly)

    def add(self, key=ASSEMBLY_KEY):
        return self.b.add_key(key, "assemblyai")

    def turn(self, text, order=0, end=False, formatted=False):
        return {"type": "Turn", "turn_order": order, "end_of_turn": end, "turn_is_formatted": formatted,
                "end_of_turn_confidence": 0.5, "transcript": text, "words": []}

    # -- the key and the choice of provider -------------------------------------

    def test_a_key_is_checked_with_a_temporary_token_and_held_beside_cartesias(self):
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        self.assertEqual(self.add(), (200, {"ok": True}))
        [check] = self.b.assembly.checks
        self.assertEqual(check, {"key_ok": True, "asked": {"product": "streaming", "expires_in_seconds": 10}})
        self.assertEqual(self.b.fake.checks[-1]["key_ok"], True)
        path = self.b.board.data / "settings.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(self.b.settings()["speech"], {"provider": "assemblyai", "refused": {}, "keys": {},
                                                       "held": ["cartesia", "assemblyai"]})
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.holders(), [])
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("assemblyai", keys=("cartesia", "assemblyai")))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "assemblyai"})
        self.assertEqual(self.b.call("GET", "/m/state")[1]["speech"], {"provider": "assemblyai"})
        line = self.b.lines("speechkey")[-1]
        self.assertEqual((line["provider"], line["change"]), ("assemblyai", "added"))

    def test_cartesia_is_the_provider_when_none_is_held_and_the_key_alone_is_still_the_first_of_a_kind(self):
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia"))
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        # a Cartesia key alone is the provider in use and starts a Cartesia session
        self.b.add_key()
        self.assertEqual(self.b.settings()["speech"]["provider"], "cartesia")
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.assertTrue(self.heard(PIECE, self.b.fake))
        self.assertEqual(self.b.assembly.sessions, [])
        self.end(sid, 1)

    def test_entering_an_assemblyai_key_never_removes_the_cartesia_key_and_removal_leaves_the_other(self):
        self.b.add_key()
        self.add()
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia", "assemblyai"])
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        # a new AssemblyAI key replaces only AssemblyAI's
        self.assertEqual(self.add("some-other-key"), (422, {"kind": "refused"}))
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia", "assemblyai"])
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.remove_key("assemblyai"), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"], {"provider": "cartesia", "keys": {}, "refused": {},
                                                       "held": ["cartesia"]})
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.remove_key("assemblyai"), (200, {"ok": True}))      # nothing held: still fine
        self.add()
        self.assertEqual(self.b.remove_key("cartesia"), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["held"], ["assemblyai"])
        self.assertEqual(self.b.minter.keys, {"assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.settings()["speech"]["provider"], "assemblyai")
        self.assertEqual(self.b.remove_key("assemblyai"), (200, {"ok": True}))
        self.assertNotIn("speech", self.b.settings())

    def test_the_provider_in_use_is_chosen_by_name_and_the_session_goes_to_it(self):
        self.b.add_key()
        self.add()
        self.assertEqual(self.b.use("cartesia"), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["provider"], "cartesia")
        self.assertEqual(self.b.call("GET", "/speech")[1]["provider"], "cartesia")
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.call("GET", "/m/state")[1]["speech"], {"provider": "cartesia"})
        line = self.b.lines("speechkey")[-1]
        self.assertEqual((line["provider"], line["change"]), ("cartesia", "selected"))
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.assertTrue(self.heard(PIECE, self.b.fake))
        self.assertEqual(self.b.assembly.sessions, [])
        self.end(sid, 1)
        # and back: the next session is AssemblyAI's, and Cartesia's key is still kept
        self.assertEqual(self.b.use("assemblyai"), (200, {"ok": True}))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "assemblyai"})
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.assertTrue(self.heard(PIECE))
        self.end(sid, 1)
        self.assertEqual(self.b.minter.keys["cartesia"], KEY)
        # choosing the one in use again changes nothing and logs nothing more
        before = len(self.b.lines("speechkey"))
        self.assertEqual(self.b.use("assemblyai"), (200, {"ok": True}))
        self.assertEqual(len(self.b.lines("speechkey")), before)

    def test_a_provider_with_no_key_held_cannot_be_chosen_and_bad_bodies_are_refused(self):
        self.b.add_key()
        self.assertEqual(self.b.use("assemblyai"), (409, {"kind": "no-key"}))
        self.assertEqual(self.b.settings()["speech"]["provider"], "cartesia")
        self.b.remove_key()
        self.assertEqual(self.b.use("cartesia"), (409, {"kind": "no-key"}))
        for body in (b"", b"not json", b"[]", json.dumps({"provider": "assemblyai", "key": ASSEMBLY_KEY}).encode(),
                     json.dumps({"provider": "nobody"}).encode(), json.dumps({"provider": 5}).encode(),
                     json.dumps({}).encode()):
            with self.subTest(body=body):
                self.assertEqual(self.b.call("POST", "/speech/provider", body)[0], 400)
        self.assertEqual(self.b.call("POST", "/speech/provider", b"x" * 4097), (413, {"error": "body too large"}))
        self.assertNotIn("speech", self.b.settings())

    def test_a_refused_key_and_a_check_that_cannot_reach_the_provider_hold_nothing(self):
        self.assertEqual(self.add("wrong-fake-key-0000"), (422, {"kind": "refused"}))
        self.b.assembly.check_answer = 503
        self.assertEqual(self.add(), (502, {"kind": "unreachable"}))
        self.b.assembly.check_answer = 400
        self.assertEqual(self.add(), (502, {"kind": "failed"}))
        self.b.assembly.check_answer = 307          # pointing at /elsewhere on the stand-in
        self.assertEqual(self.add(), (502, {"kind": "failed"}))
        self.assertEqual(self.b.assembly.elsewhere, [])
        self.b.assembly.check_answer = None
        self.b.assembly.down()
        try:
            self.assertEqual(self.add(), (502, {"kind": "unreachable"}))
        finally:
            self.b.assembly.up()
        self.assertNotIn("speech", self.b.settings())
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        self.assertEqual([line["result"] for line in self.b.lines("speechkey")[-5:]],
                         ["refused", "unreachable", "failed", "failed", "unreachable"])
        self.assertTrue(all(line["provider"] == "assemblyai" for line in self.b.lines("speechkey")[-5:]))

    # -- sessions --------------------------------------------------------------

    def test_a_session_opens_with_the_token_and_model_and_turns_become_updates_and_finals(self):
        self.add()
        final = self.turn("So the quokka sings.", end=True, formatted=True)
        self.b.assembly.script = [
            ({"type": "SpeechStarted", "timestamp": 100, "confidence": 0.99}),
            (PIECE, self.turn("so the quokka")),
            (2 * PIECE, self.turn("so the quokka sings")),
            (3 * PIECE, self.turn("so the quokka sings", end=True, formatted=False)),    # ended, not yet formatted
            (3 * PIECE, final),
            (3 * PIECE, final),                    # the same final said again: handed out once
            (3 * PIECE, self.turn("", order=1, end=True, formatted=True)),             # a phrase of nothing
        ]
        self.b.assembly.script[0] = (PIECE, self.b.assembly.script[0])
        self.b.assembly.on_force = [self.turn("And the last marmot.", order=2, end=True, formatted=True)]
        sid = self.start()
        events = []
        for seq in range(3):
            status, said = self.piece(sid, seq, tone(seq))
            self.assertEqual(status, 200)
            events += said["events"]
        more, error, seq = self.listen(sid, 3, lambda got, error: any(e["text"] == "" for e in events + got))
        events += more
        self.assertIsNone(error)
        texts = [(e["kind"], e["text"]) for e in events if e["text"] or e["kind"] == "final"]
        self.assertEqual(texts.count(("final", "So the quokka sings.")), 1, texts)
        self.assertTrue(set(texts) <= {("update", "so the quokka"), ("update", "so the quokka sings"),
                                       ("final", "So the quokka sings.")}, texts)
        # the unformatted end of the turn was an update, and the final replaced it
        self.assertLess(texts.index(("update", "so the quokka sings")), texts.index(("final", "So the quokka sings.")))
        self.assertEqual([e["n"] for e in events], list(range(1, len(events) + 1)))
        began = time.monotonic()
        status, said = self.end(sid, seq, tone(9))
        self.assertLess(time.monotonic() - began, 2, "ForceEndpoint answers at once, so the release does not wait")
        self.assertEqual(status, 200)
        self.assertTrue(said["done"])
        self.assertNotIn("error", said)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "And the last marmot.")])
        record = self.b.assembly.sessions[-1]
        self.assertTrue(record["token_ok"])
        self.assertFalse(record["key_header"])
        self.assertEqual(record["query"], {"speech_model": ["universal-3-6-pro"], "encoding": ["pcm_s16le"],
                                           "sample_rate": ["16000"]})
        self.assertNotIn("authorization", record["headers"])
        self.assertNotIn("x-api-key", record["headers"])
        self.assertEqual(bytes(record["audio"]), tone(0) + tone(1) + tone(2) + tone(9))
        # released: ForceEndpoint first, then Terminate, and nothing else said
        self.assertEqual(record["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])
        self.assertTrue(until(lambda: record["ended"], 5))
        self.assertEqual(self.piece(sid, seq + 1), (410, {"kind": "ended"}))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["box"], line["provider"], line["bytes"], line["why"]),
                         ("m1", "assemblyai", 4 * PIECE, "released"))
        self.assertNotIn("quokka", self.b.log())
        self.assertNotIn("marmot", self.b.log())

    def test_audio_goes_on_in_pieces_of_50_to_100_ms_and_a_short_last_piece_is_padded(self):
        # the stand-in ends the session with 3007 for a piece under 20 ms or over 1000 ms, as AssemblyAI does
        self.add()
        sid = self.start()
        two_seconds = b"".join(tone(n) for n in range(20))
        self.assertEqual(self.piece(sid, 0, two_seconds)[0], 200)
        self.assertEqual(self.piece(sid, 1, tone(30, 3520))[0], 200)         # 110 ms
        self.assertTrue(self.heard(len(two_seconds) + PIECE))
        status, said = self.end(sid, 2)
        self.assertEqual(status, 200)
        self.assertNotIn("error", said)
        record = self.b.assembly.sessions[-1]
        self.assertEqual(record["chunks"], [PIECE] * 21 + [1600])
        self.assertEqual(bytes(record["audio"]), two_seconds + tone(30, 3520) + bytes(1280))
        self.assertEqual(record["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])
        # a last piece of 50 ms or more goes as it is
        sid = self.start()
        self.piece(sid, 0, tone(1, 1920))
        self.end(sid, 1)
        self.assertEqual(self.b.assembly.sessions[-1]["chunks"], [1920])
        # none heard at all: only the two messages (an empty piece before the end, since an end that is
        # the first thing a session gets is freed without the provider's last words)
        sid = self.start()
        self.piece(sid, 0, b"")
        self.end(sid, 1)
        self.assertEqual(self.b.assembly.sessions[-1]["chunks"], [])
        self.assertEqual(self.b.assembly.sessions[-1]["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])

    def test_end_waits_three_seconds_and_no_longer_for_the_last_words(self):
        self.add()
        self.b.assembly.on_terminate = [self.turn("Too late.", end=True, formatted=True)]
        self.b.assembly.terminate_delay = 5
        before = len(self.b.lines("speechend"))
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        began = time.monotonic()
        status, said = self.end(sid, 1)
        took = time.monotonic() - began
        self.assertEqual((status, said["done"], said["events"]), (200, True, []))
        self.assertGreater(took, 2.8)
        self.assertLess(took, 4.5)
        # the end's line is written once the session is let go of, a moment after the answer
        self.assertTrue(until(lambda: len(self.b.lines("speechend")) > before, 10))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["why"], line["drained"]), ("released", False))

    # -- the end is answered at the finished words, not at the closing message ----

    def end_timed(self, sid, seq):
        began = time.monotonic()
        status, said = self.end(sid, seq)
        return status, said, time.monotonic() - began

    def test_finished_words_after_the_release_answer_before_the_closing_message(self):
        self.add()
        before, late_before = len(self.b.lines("speechend")), len(self.b.lines("speechlate"))
        self.b.assembly.on_force = [self.turn("Flushed words.", end=True, formatted=True)]
        self.b.assembly.terminate_delay = 2
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said, took = self.end_timed(sid, 1)
        self.assertEqual((status, said["done"], [(e["kind"], e["text"]) for e in said["events"]]),
                         (200, True, [("final", "Flushed words.")]))
        self.assertLess(took, 1.5, "the answer did not wait for the closing message, 2 s away")
        self.assertTrue(until(lambda: len(self.b.lines("speechend")) > before, 10))
        line = self.b.lines("speechend")[-1]
        self.assertLess(line["answer_ms"], 1500)
        self.assertGreaterEqual(line["drain_ms"], 1900)
        self.assertLess(line["answer_ms"], line["drain_ms"])
        self.assertEqual(line["why"], "released")
        self.assertNotIn("Flushed", self.b.log())

    def test_no_finished_words_after_the_release_still_waits_for_the_closing_message(self):
        self.add()
        before, late_before = len(self.b.lines("speechend")), len(self.b.lines("speechlate"))
        self.b.assembly.terminate_delay = 1.2
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said, took = self.end_timed(sid, 1)
        self.assertEqual((status, said["done"], said["events"]), (200, True, []))
        self.assertGreater(took, 1.1, "with no finished words the closing message is still waited for")
        self.assertLess(took, 2.5)
        line = self.b.lines("speechend")[-1]
        self.assertGreaterEqual(line["answer_ms"], 1100)
        self.assertEqual(len(self.b.lines("speechlate")), late_before)

    def test_a_closing_message_that_never_comes_ends_the_wait_at_the_existing_limit(self):
        self.add()
        before, late_before = len(self.b.lines("speechend")), len(self.b.lines("speechlate"))
        self.b.assembly.terminate_delay = 6
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said, took = self.end_timed(sid, 1)
        self.assertEqual((status, said["done"], said["events"]), (200, True, []))
        self.assertGreater(took, 2.8)
        self.assertLess(took, 4.5)
        self.assertTrue(until(lambda: len(self.b.lines("speechend")) > before, 10))
        self.assertIs(self.b.lines("speechend")[-1]["drained"], False)
        line = self.b.lines("speechend")[-1]
        self.assertGreaterEqual(line["answer_ms"], 2800)

    def test_finished_words_after_the_answer_give_one_late_line_with_no_words(self):
        self.add()
        before, late_before = len(self.b.lines("speechend")), len(self.b.lines("speechlate"))
        self.b.assembly.on_force = [self.turn("Answered words.", end=True, formatted=True)]
        self.b.assembly.on_terminate = [self.turn("Marmot after the answer.", order=1, end=True, formatted=True)]
        self.b.assembly.terminate_delay = 1.0
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said, took = self.end_timed(sid, 1)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "Answered words.")])
        self.assertLess(took, 0.9)
        self.assertTrue(until(lambda: len(self.b.lines("speechlate")) > late_before, 10))
        late = self.b.lines("speechlate")[-1]
        self.assertEqual(len(self.b.lines("speechlate")), late_before + 1)
        self.assertEqual((late["provider"], late["finals"]), ("assemblyai", 1))
        self.assertGreaterEqual(late["first_ms"], 500)
        self.assertEqual(late["first_ms"], late["last_ms"])
        self.assertIsInstance(late["answer_ms"], int)
        self.assertNotIn("marmot", self.b.log().lower())
        self.assertNotIn("Answered", self.b.log())

    def test_a_holding_session_answers_the_same_way(self):
        self.add()
        before, late_before = len(self.b.lines("speechend")), len(self.b.lines("speechlate"))
        self.b.assembly.on_force = [self.turn("Flushed words.", end=True, formatted=True)]
        self.b.assembly.terminate_delay = 2
        sid = self.start(hold=True)
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        status, said, took = self.end_timed(sid, 1)
        self.assertEqual((status, said["done"], [(e["kind"], e["text"]) for e in said["events"]]),
                         (200, True, [("final", "Flushed words.")]))
        self.assertLess(took, 1.5)

    def test_words_flushed_by_terminate_arrive_as_the_last_final(self):
        self.add()
        self.b.assembly.on_terminate = [self.turn("Flushed words.", end=True, formatted=True)]
        sid = self.start()
        self.piece(sid, 0, tone(0))
        status, said = self.end(sid, 1)
        self.assertEqual((status, [(e["kind"], e["text"]) for e in said["events"]]), (200, [("final", "Flushed words.")]))

    def test_the_end_line_carries_the_times_of_the_end_and_the_answer_is_the_same(self):
        self.add()
        self.b.assembly.on_force = [self.turn("Flushed words.", end=True, formatted=True)]
        sid = self.start()
        self.piece(sid, 0, tone(0))
        status, said = self.end(sid, 1)
        # the same answer as without the times
        self.assertEqual((status, said["done"], [(e["kind"], e["text"]) for e in said["events"]]),
                         (200, True, [("final", "Flushed words.")]))
        self.assertEqual(self.b.assembly.sessions[-1]["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])
        line = self.b.lines("speechend")[-1]
        for field in ("fin_sent_ms", "fin_final_ms", "fin_term_ms", "fin_end_ms"):
            self.assertIsInstance(line[field], int, field)
        self.assertEqual(line["fin_finals"], 1)
        # in order: sent, then the final, then Termination, then the stream ended
        self.assertLessEqual(line["fin_sent_ms"], line["fin_final_ms"])
        self.assertLessEqual(line["fin_final_ms"], line["fin_term_ms"])
        self.assertLessEqual(line["fin_term_ms"], line["fin_end_ms"])
        self.assertLessEqual(line["fin_end_ms"], line["drain_ms"] + 5)
        self.assertNotIn("Flushed", self.b.log())

    def test_a_final_said_again_before_termination_is_not_a_new_final_on_the_end_line(self):
        self.add()
        self.b.assembly.on_force = [self.turn("Flushed words.", end=True, formatted=True)]
        self.b.assembly.on_terminate = [self.turn("Flushed words.", end=True, formatted=True)]
        before = len(self.b.lines("speechend"))
        sid = self.start()
        self.piece(sid, 0, tone(0))
        status, said = self.end(sid, 1)
        self.assertEqual((status, [(e["kind"], e["text"]) for e in said["events"]]), (200, [("final", "Flushed words.")]))
        self.assertTrue(until(lambda: len(self.b.lines("speechend")) > before, 10))
        line = self.b.lines("speechend")[-1]
        self.assertEqual(line["fin_finals"], 1)
        self.assertLessEqual(line["fin_final_ms"], line["fin_term_ms"])

    def test_audio_that_stalls_for_the_idle_end_ends_the_session_as_a_release_does(self):
        # the board ends a session whose audio stopped by the stream's own finish, as a release does:
        # AssemblyAI is told ForceEndpoint and then Terminate, and its last words go to the page
        self.add()
        self.b.assembly.script = [(PIECE, self.turn("let's ship the globe"))]
        self.b.assembly.on_force = [self.turn("Let's ship the globe today.", end=True, formatted=True)]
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
        time.sleep(3.5)                 # past the idle end with no audio
        began = time.monotonic()
        self.assertEqual(self.piece(sid, seq, tone(seq)),
                         (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        self.assertLess(time.monotonic() - began, 3)
        record = self.b.assembly.sessions[-1]
        self.assertEqual(record["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])
        self.assertTrue(until(lambda: record["ended"], 5))
        # kept for the next post too, so an answer that was lost does not lose them
        self.assertEqual(self.end(sid, seq + 1), (410, {"kind": "ended", "words": "Let's ship the globe today."}))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["provider"], line["why"], line["bytes"]), ("assemblyai", "idle", 2 * PIECE))
        self.assertIn("drain_ms", line)
        self.assertNotIn("globe", self.b.log())

    def test_a_session_ended_before_its_release_is_told_to_terminate(self):
        # a session is billed while its socket is open, so one dropped for another reason is told too
        self.add()
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.heard(PIECE)
        self.b.remove_key("assemblyai")
        record = self.b.assembly.sessions[-1]
        self.assertTrue(until(lambda: record["ended"], 5))
        self.assertEqual(record["texts"], [{"type": "Terminate"}])
        self.assertEqual(self.b.lines("speechend")[-1]["why"], "key-removed")

    # -- failures --------------------------------------------------------------

    def fail_with(self, code, text):
        self.b.assembly.error_after = (PIECE, code, text)
        sid = self.start()
        self.piece(sid, 0, tone(0))
        _, error, seq = self.listen(sid, 1, lambda events, error: error)
        self.assertEqual(self.piece(sid, seq), (410, {"kind": "ended"}))
        return error

    def test_each_failure_code_is_answered_as_its_kind(self):
        self.add()
        cases = [(1008, "Unauthorized Connection: Invalid API key", "refused"),
                 (1008, "Unauthorized Connection: API key is disabled", "refused"),
                 (1008, "Unauthorized Connection: Missing Authorization header", "refused"),
                 (1008, "Unauthorized Connection: No metronome account found", "refused"),
                 (1008, "Unauthorized Connection: Insufficient funds", "no-credit"),
                 (1008, "Unauthorized Connection: Too many concurrent sessions", "failed"),
                 (1011, "Error authenticating connection", "unreachable"),
                 (3005, "Session Cancelled: An error occurred", "unreachable"),
                 (3006, "Invalid Message Type: Nope", "failed"),
                 (3007, "Input duration violation: 5 ms. Expected between 20 and 1000 ms", "failed"),
                 (3007, "Audio Transmission Rate Exceeded: faster than real time", "failed"),
                 (3008, "Session Expired: Maximum session duration exceeded", "failed")]
        for code, text, kind in cases:
            with self.subTest(code=code, text=text):
                self.assertEqual(self.fail_with(code, text), kind)
                line = self.b.lines("speechfail")[-1]
                self.assertEqual((line["provider"], line["result"], line["close"]), ("assemblyai", kind, code))
                self.assertNotIn("error", line)
                self.assertNotIn(text, self.b.log())        # only the code is logged, never its words
        # a refusal at the socket is only that: the token was made a moment before, so the key is not marked
        time.sleep(0.3)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.assertFalse(self.b.call("GET", "/speech")[1]["providers"][1]["refused"])
        # the provider refusing the key at the token call is what marks it, and no other kind does
        self.b.assembly.check_answer = 401
        sid = self.start()
        _, error, _ = self.listen(sid, 0, lambda events, error: error)
        self.assertEqual(error, "refused")
        self.b.assembly.check_answer = None
        self.assertTrue(until(lambda: self.b.call("GET", "/speech")[1]["providers"][1]["refused"], 5))
        self.assertRegex(self.b.settings()["speech"]["refused"]["assemblyai"], r"^\d{8}T\d{6}$")
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "assemblyai"})
        self.assertEqual(self.b.lines("speechkey")[-1]["change"], "refused")
        # a key added again is no longer marked
        self.assertEqual(self.add(), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["refused"], {})

    def test_a_token_the_socket_does_not_take_and_a_handshake_refused_are_answered_as_their_kinds(self):
        self.add()
        self.b.minter.bad_token = True       # a token AssemblyAI never made
        try:
            sid = self.start()
            _, error, _ = self.listen(sid, 0, lambda events, error: error)
        finally:
            self.b.minter.bad_token = False
        self.assertEqual(error, "refused")
        self.assertEqual(self.b.lines("speechfail")[-1]["close"], 1008)
        for status, kind in ((401, "refused"), (403, "refused"), (402, "no-credit"), (503, "unreachable"),
                             (410, "failed")):
            with self.subTest(status=status):
                self.b.assembly.refuse_status = status
                sid = self.start()
                _, error, _ = self.listen(sid, 0, lambda events, error: error)
                self.assertEqual(error, kind)
                self.assertEqual(self.b.lines("speechfail")[-1]["status"], status)

    def test_the_provider_dropping_mid_session_is_replaced_its_audio_sent_again_and_not_a_refusal(self):
        # as for Cartesia: the same path for both. The final ends the phrase at its last word's end (1 s, in
        # its words' times), so a second drop after it would send again only the audio from there
        self.add()
        self.b.assembly.drop_after = 2 * PIECE
        final = {**self.turn("So the quokka sings.", end=True, formatted=True),
                 "words": [{"text": "sings.", "start": 300, "end": 350, "confidence": 0.9, "word_is_final": True}]}
        self.b.assembly.script = [(4 * PIECE, final)]
        fails = len(self.b.lines("speechfail"))
        sid = self.start()
        self.assertTrue(until(lambda: self.b.assembly.sessions, 5))
        self.b.assembly.drop_after = None
        for seq in range(4):
            self.assertEqual(self.piece(sid, seq, tone(seq))[0], 200)
        events, error, seq = self.listen(sid, 4, lambda events, error: error or any(e["kind"] == "final" for e in events))
        self.assertIsNone(error)
        self.assertEqual([(e["kind"], e["text"]) for e in events], [("final", "So the quokka sings.")])
        first, second = self.b.assembly.sessions
        self.assertEqual(bytes(first["audio"]), tone(0) + tone(1))
        self.assertEqual(bytes(second["audio"]), tone(0) + tone(1) + tone(2) + tone(3))
        status, said = self.end(sid, seq)
        self.assertEqual((status, said["done"]), (200, True))
        self.assertNotIn("error", said)
        self.assertEqual([t["type"] for t in second["texts"]], ["ForceEndpoint", "Terminate"])
        self.assertTrue(until(lambda: self.b.lines("speechend")[-1:] and self.b.lines("speechend")[-1].get("lines"), 10))
        self.assertEqual(self.b.lines("speechend")[-1]["lines"], 2)
        self.assertEqual(self.b.lines("speechlost")[-1]["why"], "dropped")
        self.assertEqual(len(self.b.lines("speechfail")), fails)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})

    def test_the_provider_unreachable_at_the_start_is_unreachable(self):
        self.add()
        self.b.assembly.down()
        try:
            sid = self.start()
            _, error, _ = self.listen(sid, 0, lambda events, error: error)
        finally:
            self.b.assembly.up()
        self.assertEqual(error, "unreachable")

    def test_a_third_session_at_once_is_refused_whatever_the_provider(self):
        self.add()
        first, second = self.start("m1"), self.start("m2")
        self.assertEqual(self.b.call("POST", "/speech/start?box=m3"), (429, {"kind": "busy"}))
        for sid in (first, second):
            self.assertEqual(self.end(sid, 0)[0], 200)


def framed_pieces(packets, per):
    """packets as the bodies of pieces of per packets each, every packet led by its length."""
    return [opus_packets.framed(packets[i:i + per]) for i in range(0, len(packets), per)]


def decoded(packets):
    """What the board's own decoder makes of packets, all at once."""
    decoder = opus_audio.Decoder()
    try:
        return decoder.decode(packets)
    finally:
        decoder.close()


class CompressedAudio(Helpers, unittest.TestCase):
    """A phone that sends its audio as Opus (audio=opus at the start, answered audio: "opus"),
    on the scratch board and its stand-ins: what the providers get is the same PCM a page that
    sent PCM would have sent."""

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
        cls.b.start()
        cls.cookie = cls.b.sign_in_the_phone()
        cls.packets = opus_packets.packets(2)           # 2 s of made-up voice, 100 packets
        cls.pcm = decoded(cls.packets)

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        cls.b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.b.assembly.reset()
        self.b.assembly.key = ASSEMBLY_KEY
        for provider in ("cartesia", "assemblyai"):
            self.assertEqual(self.b.remove_key(provider), (200, {"ok": True}))
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))

    def phone_start(self, box="m1", query="&hold=1&audio=opus"):
        status, said = self.b.phone("POST", f"/speech/start?box={box}{query}", cookie=self.cookie)
        self.assertEqual(status, 200, said)
        return said

    def phone_piece(self, sid, seq, body=b""):
        return self.b.phone("POST", f"/speech/audio?session={sid}&seq={seq}", body, cookie=self.cookie)

    def phone_end(self, sid, seq, body=b""):
        return self.b.phone("POST", f"/speech/end?session={sid}&seq={seq}", body, cookie=self.cookie)

    # -- who is answered Opus --------------------------------------------------------

    def test_the_phones_door_is_answered_opus_and_a_page_on_this_mac_or_one_that_does_not_ask_is_not(self):
        phone = self.phone_start("m1")
        self.assertEqual((phone["audio"], phone["hold"], phone["resend"]), ("opus", 120, True))
        mac = self.b.call("POST", "/speech/start?box=m2&hold=1&audio=opus")[1]
        self.assertEqual(mac["hold"], 120)
        self.assertNotIn("audio", mac)
        for sid in (phone["session"], mac["session"]):
            self.assertEqual(self.end(sid, 0)[0], 200)
        # the phone that does not ask, or asks for something else, is on PCM as it always was
        for query in ("&hold=1", "", "&hold=1&audio=pcm", "&hold=1&audio=opus%20", "&hold=1&audio=OPUS"):
            with self.subTest(query=query):
                said = self.phone_start("m1", query)
                self.assertNotIn("audio", said)
                self.assertEqual(self.end(said["session"], 0)[0], 200)
        # the log says which sessions are Opus
        starts = self.b.lines("speechstart")
        self.assertEqual([s.get("audio") for s in starts[-7:]], ["opus", None, None, None, None, None, None])

    # -- the providers get the audio they always got --------------------------------

    def test_an_opus_sessions_pieces_reach_cartesia_as_the_pcm_they_stand_for_and_the_words_come_back(self):
        self.b.fake.script = [(3000, {"type": "turn.update", "transcript": "so the quokka"}),
                              (30000, {"type": "turn.end", "transcript": "So the quokka sings."})]
        self.b.fake.on_close = [{"type": "turn.end", "transcript": "And the last marmot."}]
        sid = self.phone_start()["session"]
        pieces = framed_pieces(self.packets, 20)
        self.assertEqual(len(pieces), 5)
        events = []
        for seq, body in enumerate(pieces[:4]):
            status, said = self.phone_piece(sid, seq, body)
            self.assertEqual(status, 200, said)
            events += said["events"]
        self.assertTrue(self.heard(len(decoded(self.packets[:80]))))
        # words come back in the answers to the empty pieces that follow, as with PCM
        seq = 4
        for _ in range(100):
            status, said = self.phone_piece(sid, seq)
            seq += 1
            self.assertEqual(status, 200, said)
            events += said["events"]
            if any(e["kind"] == "final" for e in events):
                break
            time.sleep(0.1)
        self.assertEqual([(e["kind"], e["text"]) for e in events][-1], ("final", "So the quokka sings."))
        status, said = self.phone_end(sid, seq, pieces[4])
        self.assertEqual(status, 200, said)
        self.assertTrue(said["done"])
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "And the last marmot.")])
        record = self.b.fake.sessions[-1]
        # the format Cartesia was opened for is the one it always is, and what it was sent is PCM
        self.assertEqual(record["query"], {"model": ["ink-2"], "encoding": ["pcm_s16le"], "sample_rate": ["16000"],
                                           "cartesia_version": ["2026-08-14"], "turn_end_timeout_ms": ["2000"]})
        self.assertEqual(bytes(record["audio"]), self.pcm)
        self.assertAlmostEqual(len(record["audio"]) / 32000, 2.0, delta=0.01)
        self.assertTrue(record["close_command"])
        self.assertNotIn("quokka", self.b.log())

    def test_the_same_for_assemblyai_whose_100_ms_chunks_are_cut_from_the_decoded_audio(self):
        self.assertEqual(self.b.add_key(ASSEMBLY_KEY, "assemblyai"), (200, {"ok": True}))
        sid = self.phone_start()["session"]
        pieces = framed_pieces(self.packets, 25)
        for seq, body in enumerate(pieces[:-1]):
            self.assertEqual(self.phone_piece(sid, seq, body)[0], 200)
        status, said = self.phone_end(sid, len(pieces) - 1, pieces[-1])
        self.assertEqual((status, said["done"]), (200, True))
        record = self.b.assembly.sessions[-1]
        self.assertEqual(record["query"], {"speech_model": ["universal-3-6-pro"], "encoding": ["pcm_s16le"],
                                           "sample_rate": ["16000"]})
        self.assertEqual(bytes(record["audio"]), self.pcm)
        self.assertEqual(record["chunks"][:-1], [PIECE] * (len(self.pcm) // PIECE))
        self.assertEqual(sum(record["chunks"]), len(self.pcm))
        self.assertEqual(record["texts"], [{"type": "ForceEndpoint"}, {"type": "Terminate"}])

    def test_the_phone_on_opus_is_answered_at_the_finished_words_too(self):
        self.assertEqual(self.b.add_key(ASSEMBLY_KEY, "assemblyai"), (200, {"ok": True}))
        self.b.assembly.on_force = [{"type": "Turn", "turn_order": 0, "end_of_turn": True, "turn_is_formatted": True,
                                     "end_of_turn_confidence": 0.5, "transcript": "Flushed words.", "words": []}]
        self.b.assembly.terminate_delay = 2
        sid = self.phone_start()["session"]
        pieces = framed_pieces(self.packets, 25)
        for seq, body in enumerate(pieces[:-1]):
            self.assertEqual(self.phone_piece(sid, seq, body)[0], 200)
        began = time.monotonic()
        status, said = self.phone_end(sid, len(pieces) - 1, pieces[-1])
        took = time.monotonic() - began
        self.assertEqual((status, said["done"], [(e["kind"], e["text"]) for e in said["events"]]),
                         (200, True, [("final", "Flushed words.")]))
        self.assertLess(took, 1.5)

    def test_pieces_that_come_late_or_twice_are_decoded_in_order_and_once(self):
        sid = self.phone_start()["session"]
        pieces = framed_pieces(self.packets, 25)
        self.assertEqual(self.phone_piece(sid, 1, pieces[1])[0], 200)       # ahead of 0: held
        time.sleep(0.2)
        self.assertEqual(len(self.b.fake.sessions[-1]["audio"]) if self.b.fake.sessions else 0, 0)
        self.assertEqual(self.phone_piece(sid, 0, pieces[0])[0], 200)
        self.assertEqual(self.phone_piece(sid, 1, pieces[1])[0], 200)       # sent again: taken once
        self.assertEqual(self.phone_piece(sid, 0, pieces[0])[0], 200)
        self.assertEqual(self.phone_piece(sid, 3, pieces[3])[0], 200)
        self.assertEqual(self.phone_piece(sid, 2, pieces[2])[0], 200)
        self.assertEqual(self.phone_end(sid, 4)[0], 200)
        self.assertEqual(self.phone_end(sid, 4)[0], 410)                    # an end sent again: answered from what is kept
        self.assertEqual(bytes(self.b.fake.sessions[-1]["audio"]), self.pcm)

    # -- whole packets ---------------------------------------------------------------

    def test_a_body_of_whole_packets_is_taken_whatever_its_length_and_one_that_is_not_is_refused(self):
        sid = self.phone_start()["session"]
        body = next(opus_packets.framed(self.packets[:n]) for n in range(1, 30)
                    if len(opus_packets.framed(self.packets[:n])) % 2)
        self.assertEqual(len(body) % 2, 1)
        self.assertEqual(self.phone_piece(sid, 0, body)[0], 200)             # odd: the packets' own lengths
        whole = "audio comes in whole Opus packets"
        for name, bad in (("a length past the end", b"\x09\x00abc"), ("a zero length", b"\x00\x00"),
                          ("a stray last byte", opus_packets.framed(self.packets[:2]) + b"\x07"),
                          ("a packet over 1,275 bytes", b"\xfc\x04" + b"q" * 1276),
                          ("PCM", tone(0))):
            with self.subTest(name):
                self.assertEqual(self.phone_piece(sid, 1, bad), (400, {"error": whole}))
                self.assertEqual(self.phone_end(sid, 1, bad), (400, {"error": whole}))
        self.assertEqual(self.phone_piece(sid, 1, opus_packets.framed(self.packets[:2]))[0], 200)
        self.assertEqual(self.phone_end(sid, 2)[0], 200)

    def test_a_session_on_pcm_keeps_its_rule_of_whole_samples(self):
        sid = self.start()
        whole = "audio comes in whole 16-bit samples"
        self.assertEqual(self.piece(sid, 0, b"\x00\x01\x02"), (400, {"error": whole}))
        self.assertEqual(self.end(sid, 0, b"\x00"), (400, {"error": whole}))
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        # a phone that asked for no Opus is on PCM with the same rule
        other = self.phone_start("m2", "&hold=1")["session"]
        self.assertEqual(self.phone_piece(other, 0, b"\x01"), (400, {"error": whole}))
        self.assertEqual(self.phone_piece(other, 0, tone(1))[0], 200)
        for sid in (sid, other):
            self.assertEqual(self.end(sid, 1)[0], 200)

    # -- logs ------------------------------------------------------------------------

    def test_speechend_for_an_opus_session_says_audio_wire_and_the_decoded_bytes_and_a_pcm_sessions_line_says_nothing_new(self):
        sid = self.phone_start()["session"]
        pieces = framed_pieces(self.packets, 50)
        self.assertEqual(self.phone_piece(sid, 0, pieces[0])[0], 200)
        self.assertEqual(self.phone_end(sid, 1, pieces[1])[0], 200)
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["audio"], line["bytes"], line["wire"], line["why"]),
                         ("opus", len(self.pcm), sum(map(len, pieces)), "released"))
        self.assertNotIn("undecoded", line)
        self.assertLess(line["wire"], line["bytes"] / 10)
        # the study divides bytes by 32,000 for the seconds the provider got
        self.assertAlmostEqual(line["bytes"] / 32000, 2.0, delta=0.01)
        raw = self.start(hold=True)
        self.assertEqual(self.piece(raw, 0, tone(0))[0], 200)
        self.assertEqual(self.end(raw, 1, tone(1))[0], 200)
        line = self.b.lines("speechend")[-1]
        self.assertEqual(line["bytes"], 2 * PIECE)
        for field in ("audio", "wire", "undecoded"):
            self.assertNotIn(field, line)
        self.assertNotIn("audio", self.b.lines("speechstart")[-1])

    def test_one_second_of_packets_that_give_no_sound_is_answered_as_the_error_audio_and_ends_the_session(self):
        sid = self.phone_start()["session"]
        bad = b"\x06\x00\x49" + b"\x00" * 5            # code 1 with an odd length: no two equal frames
        status, said = self.phone_piece(sid, 0, bad * 49)
        self.assertEqual((status, said.get("error")), (200, None))       # 0.98 s: not yet
        status, said = self.phone_piece(sid, 1, bad)
        self.assertEqual((status, said["error"]), (200, "audio"))
        self.assertEqual(self.phone_piece(sid, 2, bad)[0], 410)           # the session is over
        self.assertTrue(until(lambda: (self.b.lines("speechend") or [{}])[-1].get("why") == "audio", 10))
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["audio"], line["undecoded"], line["bytes"]), ("opus", 50, 0))
        # the provider heard nothing: the session may have ended before its token was made, and then there is no socket
        self.assertTrue(all(not session["audio"] for session in self.b.fake.sessions))

    def test_packets_that_gave_no_sound_in_a_row_are_counted_from_the_last_one_that_did(self):
        sid = self.phone_start()["session"]
        bad = b"\x06\x00\x49" + b"\x00" * 5
        good = opus_packets.framed(self.packets[:1])
        for seq, body in enumerate([bad * 49, good, bad * 49, good, bad * 49]):
            status, said = self.phone_piece(sid, seq, body)
            self.assertEqual((status, said.get("error")), (200, None), seq)
        self.assertEqual(self.phone_end(sid, 5)[0], 200)
        line = self.b.lines("speechend")[-1]
        self.assertEqual((line["why"], line["undecoded"]), ("released", 147))


class OpusSessions(unittest.TestCase):
    """The sessions' Opus side with no network: the provider a stand-in, the clock made-up."""

    def run_session(self, body, last=(), delay=0.0, audio="opus", **options):
        """body(sessions, provider, sid, advance, notes) runs on a session just started (holding, taking
        Opus unless audio says otherwise). Answers body's result and the notes."""
        notes = Notes()

        async def go():
            now = [0.0]
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.01, clock=lambda: now[0],
                                               **options)
            provider = StandIn(last, delay)
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1", hold=True, audio=audio)

            async def advance(seconds):
                now[0] += seconds
                await asyncio.sleep(0.1)
            try:
                return await body(sessions, provider, sid, advance, notes)
            finally:
                await sessions.close_all()
        return asyncio.run(asyncio.wait_for(go(), 30)), notes

    def second(self):
        """One second of made-up voice as a piece: 50 packets, led by their lengths."""
        packets = opus_packets.packets(1)
        return packets, opus_packets.framed(packets)

    def test_the_time_held_ahead_of_a_missing_piece_counts_audio_not_bytes(self):
        packets, piece = self.second()
        self.assertLess(len(piece), speech_to_text.HELD_AHEAD // 100)       # 30 s of it is a few KB in bytes

        def run(last_seq):
            async def body(sessions, provider, sid, advance, notes):
                await sessions.audio(sid, 0, piece)
                for seq in range(2, last_seq + 1):
                    self.assertEqual((await sessions.audio(sid, seq, piece))[0], 200)
                await asyncio.sleep(0.05)
                held = bytes(provider.streams[0].heard)
                await sessions.audio(sid, 1, piece)                            # sent again: it comes
                await asyncio.sleep(0.05)
                return held, bytes(provider.streams[0].heard)
            return self.run_session(body)[0]
        # 29 s ahead of the missing 1 (pieces 2 to 30): held, and all of it goes in order when 1 comes
        held, filled = run(30)
        self.assertEqual(held, decoded(packets))
        self.assertEqual(filled, decoded(packets * 31))
        # 31 s ahead (2 to 32): the missing piece is given up on, and what came after it went on in order
        held, filled = run(32)
        self.assertEqual(held, decoded(packets * 32))
        self.assertEqual(filled, held)                          # 1 came too late and is ignored

    def test_pieces_are_decoded_once_in_order_and_a_missing_one_is_skipped(self):
        packets, piece = self.second()

        async def body(sessions, provider, sid, advance, notes):
            session = sessions.open[sid]
            for seq in (0, 2, 2, 1, 3, 0):
                await sessions.audio(sid, seq, piece)
            await asyncio.sleep(0.05)
            ended = await sessions.end(sid, 4, b"")
            return bytes(provider.streams[0].heard), session, ended
        (heard, session, ended), notes = self.run_session(body)
        self.assertEqual(ended[0], 200)
        self.assertEqual(heard, decoded(packets * 4))
        self.assertIsNone(session.decoder._ref.value or None)           # the decoder was disposed with the session
        [line] = [f for _, kind, _, f in notes.lines if kind == "speechend"]
        self.assertEqual((line["audio"], line["bytes"], line["wire"]), ("opus", len(heard), 4 * len(piece)))

    def test_a_session_whose_decoder_cannot_be_made_is_on_pcm(self):
        async def body(sessions, provider, sid, advance, notes):
            self.assertEqual(sessions.open[sid].audio, "pcm")
            self.assertTrue(sessions.fits(sid, b"\x00\x00"))
            self.assertFalse(sessions.fits(sid, b"\x00"))
            await sessions.audio(sid, 0, tone(0))
            await asyncio.sleep(0.05)
            return bytes(provider.streams[0].heard)
        with mock.patch.object(speech_to_text.opus_audio, "Decoder", side_effect=OSError("no decoder")):
            heard, notes = self.run_session(body)
        self.assertEqual(heard, tone(0))
        self.assertNotIn("audio", [f for _, kind, _, f in notes.lines if kind == "speechstart"][0])

    def test_the_numbers(self):
        self.assertEqual(speech_to_text.UNDECODED_END, 50)          # 50 packets of 20 ms: 1 s
        self.assertEqual(opus_audio.PACKET_MAX, 1275)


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
        blocker = Path(tempfile.mkdtemp(prefix="speech-test-no-wsproto-"))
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

    def refused(self, name):
        self.refusals.append(name)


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

    def open(self, source, model=None):
        self.streams.append(StandInStream(self.last, self.delay))
        return self.streams[-1]


class LineLostStream(StandInStream):
    """A stream whose line to its provider is lost, as the sessions see it (the
    stream's own marks: down at the loss, then line 2 open, and the audio held is
    being sent again). lost_after: seconds after the finish the line is lost, so
    the end's wait is running when it happens (Dec 9, 8:20 PM: ten seconds after
    the release); None, lost already when the end comes; NEVER, a line that is
    never lost. rough: [(seconds after the finish, words)], faint words the
    provider hands out while the end waits."""

    NEVER = "never"

    def __init__(self, last, delay, lost_after=None, rough=()):
        super().__init__(last, delay)
        self.lost_after, self.rough = lost_after, list(rough)
        if lost_after is None:
            self._lose()

    def _lose(self):
        self._down = True
        asyncio.get_running_loop().call_later(0.5, self._back)

    def _back(self):
        self.line, self._down = 2, False

    def finish(self):
        super().finish()
        loop = asyncio.get_running_loop()
        if self.lost_after not in (None, self.NEVER):
            loop.call_later(self.lost_after, self._lose)
        for seconds, words in self.rough:
            loop.call_later(seconds, self._event, "update", words)


class LosesItsLine(StandIn):
    def __init__(self, last=(), delay=0.0, lost_after=None, rough=()):
        super().__init__(last, delay)
        self.lost_after, self.rough = lost_after, rough

    def open(self, source, model=None):
        self.streams.append(LineLostStream(self.last, self.delay, self.lost_after, self.rough))
        return self.streams[-1]


class VirtualLoop(asyncio.SelectorEventLoop):
    """An event loop whose time moves only when every task waits: the sleep the loop
    would make is skipped and the time put forward by it, so a wait of 45 seconds
    takes no time and the board's real numbers (30 s, 45 s) are what is tested."""

    def __init__(self):
        super().__init__()
        self._now = 0.0
        select = self._selector.select

        def skipping(timeout=None):
            events = select(0)
            if not events:
                if timeout is None:
                    raise RuntimeError("nothing is scheduled: the test would wait for ever")
                self._now += timeout
            return events
        self._selector.select = skipping

    def time(self):
        return self._now


class Listed(StandIn):
    """A provider that lists models (a new one needs only its list and open) and notes the model
    it is opened on."""
    name = "listed"
    title = "Listed"
    models = (("slow", "Slow"), ("quick", "Quick"))

    def __init__(self):
        super().__init__()
        self.opened = []

    def open(self, source, model=None):
        self.opened.append(model)
        return super().open(source, model)


class Hears(Listed):
    """A provider whose open takes the device's languages (the way Cartesia's and AssemblyAI's do), noting
    each one it is opened on and the languages it is given."""
    name = "hears"
    title = "Hears"

    def __init__(self):
        super().__init__()
        self.languages = []         # for each open: the languages handed, None when none were

    def open(self, source, model=None, languages=None):
        self.languages.append(languages)
        return super().open(source, model)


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
                                               keep=keep, idle=5.0, clock=lambda: now[0])
            provider = StandIn(last, delay)
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1")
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


class Freezes(unittest.TestCase):
    """A page whose link to the board freezes for seconds: the audio it sent
    stops coming and then comes all at once, in order or not, with the end
    behind it, and an answer may be lost. Nothing the page said is lost: the
    session waits IDLE_END (30 s) for audio, holds pieces ahead of a missing one
    up to HELD_AHEAD, waits for a late piece at the end, repeats words until the
    page says it has them (got) and answers a lost answer again from what it keeps.
    The clock is made-up and the provider a stand-in: no audio, no provider."""

    def run_session(self, body, last=(), delay=0.0, **options):
        """body(sessions, provider, sid, advance) runs on a session just started;
        advance(seconds) moves the clock and gives the reaper a look. Answers
        body's result and the notes."""
        notes = Notes()

        async def go():
            now = [0.0]
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.01, clock=lambda: now[0],
                                               **options)
            provider = StandIn(last, delay)
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1")

            async def advance(seconds):
                now[0] += seconds
                await asyncio.sleep(0.1)
            try:
                return await body(sessions, provider, sid, advance)
            finally:
                await sessions.close_all()
        return asyncio.run(asyncio.wait_for(go(), 30)), notes

    def test_the_numbers(self):
        self.assertEqual((speech_to_text.IDLE_END, speech_to_text.GAP_WAIT, speech_to_text.END_WAIT,
                          speech_to_text.STALL_KEEP, speech_to_text.TOTAL_END), (30.0, 8.0, 3.0, 30.0, 3610.0))
        self.assertEqual(speech_to_text.HELD_AHEAD, 30 * speech_to_text.AUDIO_RATE * 2)
        # a holding session (hold=1): two minutes for audio and to keep its words, up to 30 s for the
        # provider's last words, and a stream that holds a backlog of 310 s of audio
        self.assertEqual((speech_to_text.HOLD_END, speech_to_text.HOLD_LAST_WAIT), (120.0, 30.0))
        self.assertEqual(speech_to_text.BACKLOG_SECONDS, 310)
        self.assertEqual(speech_to_text.HELD_MAX, 310 * speech_to_text.AUDIO_RATE * 2)

    def test_the_listening_at_5_05_58_a_freeze_of_13_seconds_mid_hold_loses_no_audio(self):
        # the phone's link froze 13 s while the finger was down: the board gave up at 5 s and threw
        # away every piece that came after it
        async def body(sessions, provider, sid, advance):
            for seq in range(3):
                self.assertEqual((await sessions.audio(sid, seq, tone(seq)))[0], 200)
            await advance(13)
            answers = [await sessions.audio(sid, seq, tone(seq)) for seq in range(3, 9)]
            await asyncio.sleep(0.05)
            heard, still_open = bytes(provider.streams[0].heard), sid in sessions.open
            await advance(31)               # and then no audio for the idle end
            return answers, heard, still_open, await sessions.audio(sid, 9, tone(9))
        (answers, heard, still_open, gone), notes = self.run_session(body)
        self.assertEqual([status for status, _ in answers], [200] * 6)
        self.assertEqual(heard, b"".join(tone(seq) for seq in range(9)))
        self.assertTrue(still_open)
        self.assertEqual(gone, (410, {"kind": "ended"}))
        self.assertEqual([f["why"] for _, kind, _, f in notes.lines if kind == "speechend"], ["idle"])

    def test_the_listenings_at_5_06_44_and_5_08_15_an_end_14_seconds_after_the_last_piece_gets_the_last_words(self):
        async def body(sessions, provider, sid, advance):
            for seq in range(2):
                await sessions.audio(sid, seq, tone(seq))
            await advance(14)
            return await sessions.end(sid, 2, tone(2))
        (status, said), _ = self.run_session(body, last=[("final", "Let's ship the globe.")])
        self.assertEqual(status, 200)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "Let's ship the globe.")])
        self.assertTrue(said["done"])

    def test_pieces_ahead_of_a_missing_one_are_held_up_to_thirty_seconds_of_audio(self):
        second = 32000      # bytes in one second of audio

        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0, second))
            for seq in range(2, 32):        # 30 s ahead of the missing 1
                await sessions.audio(sid, seq, tone(seq, second))
            await asyncio.sleep(0.05)
            held = bytes(provider.streams[0].heard)
            await sessions.audio(sid, 1, tone(1, second))   # sent again, it comes
            await asyncio.sleep(0.05)
            return held, bytes(provider.streams[0].heard)
        (held, filled), _ = self.run_session(body)
        self.assertEqual(held, tone(0, second))
        self.assertEqual(filled, b"".join(tone(seq, second) for seq in range(32)))

    def test_a_missing_piece_is_given_up_on_only_past_thirty_seconds_of_audio(self):
        second = 32000

        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0, second))
            for seq in range(2, 33):        # 31 s ahead of the missing 1
                await sessions.audio(sid, seq, tone(seq, second))
            await asyncio.sleep(0.05)
            await sessions.audio(sid, 1, tone(1, second))   # too late
            await asyncio.sleep(0.05)
            return bytes(provider.streams[0].heard)
        heard, _ = self.run_session(body)
        self.assertEqual(heard, tone(0, second) + b"".join(tone(seq, second) for seq in range(2, 33)))

    def test_an_end_waits_up_to_eight_seconds_for_a_piece_still_on_its_way(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await sessions.audio(sid, 2, tone(2))           # 1 is on its way
            ending = asyncio.ensure_future(sessions.end(sid, 3, tone(3)))
            await asyncio.sleep(2.5)                        # the second it used to wait is long past
            waiting = not ending.done()
            await sessions.audio(sid, 1, tone(1))
            status, said = await ending
            return waiting, status, bytes(provider.streams[0].heard)
        (waiting, status, heard), _ = self.run_session(body)
        self.assertTrue(waiting)
        self.assertEqual(status, 200)
        self.assertEqual(heard, b"".join(tone(seq) for seq in range(4)))

    def test_an_end_gives_the_provider_its_three_seconds_after_the_wait_for_a_piece(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            began = asyncio.get_running_loop().time()
            answer = await sessions.end(sid, 2, tone(2))    # 1 never comes
            return answer, asyncio.get_running_loop().time() - began
        ((status, said), took), _ = self.run_session(body, last=[("final", "The last of it.")], delay=0.3,
                                                     gap_wait=1.5, end_wait=1.0)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "The last of it.")])
        self.assertGreaterEqual(took, 1.7)      # the wait for the piece, then the provider's 0.3 s

    def test_without_got_the_answers_are_what_they_always_were(self):
        async def body(sessions, provider, sid, advance):
            stream = provider.streams[0]
            stream._event("update", "so the")
            first = await sessions.audio(sid, 0, tone(0))
            stream._event("final", "So the quokka.")
            second = await sessions.audio(sid, 1, tone(1))
            return first, second, sessions.open[sid].unacked
        (first, second, kept), _ = self.run_session(body)
        self.assertEqual(first, (200, {"events": [{"kind": "update", "text": "so the", "n": 1}]}))
        self.assertEqual(second, (200, {"events": [{"kind": "final", "text": "So the quokka.", "n": 2}]}))
        self.assertEqual(kept, [], "a page that does not say got has nothing kept for it")

    def test_with_got_every_answer_repeats_the_words_above_it_until_the_page_has_them(self):
        async def body(sessions, provider, sid, advance):
            stream = provider.streams[0]
            stream._event("update", "so the")
            one = await sessions.audio(sid, 0, tone(0), got=0)
            stream._event("update", "so the quokka")
            stream._event("update", "so the quokka sings")      # one batch: the update stands for the phrase so far
            stream._event("final", "So the quokka sings.")
            two = await sessions.audio(sid, 1, tone(1), got=0)  # the answer to the first post was lost
            stream._event("update", "and")
            three = await sessions.audio(sid, 2, tone(2), got=3)
            four = await sessions.audio(sid, 3, tone(3), got=4)
            return one, two, three, four
        (one, two, three, four), _ = self.run_session(body)
        numbers = lambda answer: [(e["kind"], e["n"]) for e in answer[1]["events"]]
        self.assertEqual(numbers(one), [("update", 1)])
        self.assertEqual(numbers(two), [("update", 1), ("update", 2), ("final", 3)])
        self.assertEqual(two[1]["events"][1]["text"], "so the quokka sings")
        self.assertEqual(numbers(three), [("update", 4)])
        self.assertEqual(numbers(four), [])

    def test_a_lost_answer_to_the_end_is_answered_again_once_and_a_repeat_while_it_runs_waits(self):
        # the end is answered and the answer lost: the page sends the end again
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            first = await sessions.end(sid, 1, tone(1), got=0)
            again = await sessions.end(sid, 1, tone(1), got=0)
            acknowledged = await sessions.audio(sid, 2, tone(2), got=1)
            return first, again, acknowledged, sid in sessions.stalled
        (first, again, acknowledged, kept), _ = self.run_session(body, last=[("final", "Let's ship it.")])
        said = [{"kind": "final", "text": "Let's ship it.", "n": 1}]
        self.assertEqual(first, (200, {"events": said, "done": True}))
        self.assertEqual(again, (410, {"kind": "ended", "events": said, "done": True}))
        self.assertEqual(acknowledged, (410, {"kind": "ended", "done": True}))
        self.assertTrue(kept)

    def test_an_end_whose_line_never_came_back_says_so_again_when_the_page_asks_for_its_answer(self):
        class Lost(StandInStream):
            """A stream whose line was lost and never replaced: the end's wait runs out, and it fails as unreachable."""
            async def _run(self):
                await asyncio.sleep(3600)

            def give_up(self):
                self._fail("unreachable", reason="lost", lines=3)

        class LostProvider(StandIn):
            def open(self, source, model=None):
                self.streams.append(Lost(self.last, self.delay))
                return self.streams[-1]

        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            first = await sessions.end(sid, 1, tone(1), got=0)
            again = await sessions.end(sid, 1, tone(1), got=0)      # the page's first post had given up
            return first, again
        notes = Notes()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.01, end_wait=0.2,
                                               hold_last_wait=0.2)
            provider = LostProvider()
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1")
            try:
                return await body(sessions, provider, sid, None)
            finally:
                await sessions.close_all()
        (first, again) = asyncio.run(asyncio.wait_for(go(), 30))
        self.assertEqual(first[0], 200)
        self.assertEqual(first[1].get("error"), "unreachable")
        self.assertEqual(again, (410, {"kind": "ended", "done": True, "error": "unreachable"}))

    def test_an_end_sent_again_while_the_first_is_still_running_waits_and_gets_the_same_words(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            first = asyncio.ensure_future(sessions.end(sid, 1, tone(1), got=0))
            await asyncio.sleep(0.1)
            again = await sessions.end(sid, 1, tone(1), got=0)      # the first has not been answered
            return await first, again
        (first, again), _ = self.run_session(body, last=[("final", "Let's ship it.")], delay=0.5)
        said = [{"kind": "final", "text": "Let's ship it.", "n": 1}]
        self.assertEqual(first, (200, {"events": said, "done": True}))
        self.assertEqual(again, (410, {"kind": "ended", "events": said, "done": True}))

    def test_what_is_kept_for_a_lost_answer_is_let_go_after_the_keep_and_nothing_is_kept_without_got(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            await sessions.end(sid, 1, tone(1), got=0)
            await asyncio.sleep(0.5)
            return await sessions.end(sid, 1, tone(1), got=0), dict(sessions.stalled)
        (later, kept), _ = self.run_session(body, last=[("final", "Let's ship it.")], keep=0.3)
        self.assertEqual(later, (410, {"kind": "ended"}))
        self.assertEqual(kept, {})

    def test_a_stall_for_a_page_that_says_got_hands_it_the_words_above_got_not_the_whole_phrase(self):
        async def body(sessions, provider, sid, advance):
            provider.streams[0]._event("update", "let's ship the globe")
            await sessions.audio(sid, 0, tone(0), got=0)        # its answer was lost
            await advance(31)
            return await sessions.audio(sid, 1, tone(1), got=0)
        answer, _ = self.run_session(body, last=[("update", "let's ship the globe today"),
                                                 ("final", "Let's ship the globe today.")])
        self.assertEqual(answer, (410, {"kind": "ended", "events": [
            {"kind": "update", "text": "let's ship the globe", "n": 1},
            {"kind": "update", "text": "let's ship the globe today", "n": 2},
            {"kind": "final", "text": "Let's ship the globe today.", "n": 3}]}))


class Holds(unittest.TestCase):
    """A session the page started with hold=1: it keeps every piece until it is
    answered and sends them in order, so the board waits for it as long as audio
    keeps coming: no audio for HOLD_END (120 s) ends it as a stall, the end waits
    for the pieces before it until none has come for HOLD_END (an end that says
    skip waits for none), the provider's last words are waited for up to
    HOLD_LAST_WAIT, its words are kept HOLD_END, and the cap counts the audio it
    has taken, not the time it has been open. A session without it is handled as
    it always was. The clock is made-up and the provider a stand-in."""

    def run_hold(self, body, last=(), delay=0.0, hold=True, **options):
        """body(sessions, provider, sid, advance) runs on a session just started
        (holding, unless hold is False); advance(seconds) moves the clock and
        gives the reaper a look. Answers body's result and the notes."""
        notes = Notes()

        async def go():
            now = [0.0]
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.01, clock=lambda: now[0],
                                               **options)
            provider = StandIn(last, delay)
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1", hold=hold)

            async def advance(seconds):
                now[0] += seconds
                await asyncio.sleep(0.1)
            try:
                return await body(sessions, provider, sid, advance)
            finally:
                await sessions.close_all()
        return asyncio.run(asyncio.wait_for(go(), 30)), notes

    def ends(self, notes):
        return [fields for _, kind, _, fields in notes.lines if kind == "speechend"]

    def test_a_holding_session_is_open_after_thirty_one_seconds_without_audio_and_is_ended_as_a_stall_after_hold_end(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await advance(31)
            open_at_31 = sid in sessions.open
            piece = await sessions.audio(sid, 1, tone(1))       # the page's pieces still come
            await advance(speech_to_text.HOLD_END - 1)
            open_before = sid in sessions.open
            await advance(2)
            return open_at_31, piece[0], open_before, sid in sessions.open, await sessions.audio(sid, 2, tone(2))
        (open_at_31, piece, open_before, open_after, gone), notes = self.run_hold(body, last=[("final", "The last.")])
        self.assertEqual((open_at_31, piece, open_before, open_after), (True, 200, True, False))
        self.assertEqual(gone[0], 410)
        self.assertEqual([f["why"] for f in self.ends(notes)], ["idle"])
        # a session that does not hold is ended at IDLE_END, as it always was
        async def old(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await advance(31)
            return sid in sessions.open
        still_open, _ = self.run_hold(old, hold=False)
        self.assertFalse(still_open)

    def test_the_end_of_a_holding_session_waits_for_a_missing_piece_past_gap_wait_while_pieces_still_come(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await sessions.audio(sid, 2, tone(2))               # 1 is on its way
            ending = asyncio.ensure_future(sessions.end(sid, 3, tone(3)))
            await asyncio.sleep(1.0)                            # past the gap_wait of this test
            waiting = not ending.done()
            await advance(60)                                   # a minute of the made-up clock
            still_waiting = not ending.done()
            await sessions.audio(sid, 1, tone(1))
            status, said = await ending
            return waiting, still_waiting, status, bytes(provider.streams[0].heard)
        (waiting, still_waiting, status, heard), notes = self.run_hold(body, gap_wait=0.3)
        self.assertEqual((waiting, still_waiting, status), (True, True, 200))
        self.assertEqual(heard, b"".join(tone(seq) for seq in range(4)), "the provider heard every piece, in order")
        line = self.ends(notes)[-1]
        self.assertEqual((line["hold"], line["skipped"]), (True, 0))
        self.assertGreaterEqual(line["gap_ms"], 60000, "the wait for the pieces before it is on the line")
        # a session that does not hold gives up on the piece at gap_wait, as it did
        async def old(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await sessions.audio(sid, 2, tone(2))
            began = asyncio.get_running_loop().time()
            await sessions.end(sid, 3, tone(3))
            return asyncio.get_running_loop().time() - began, bytes(provider.streams[0].heard)
        (took, heard), _ = self.run_hold(old, hold=False, gap_wait=0.3)
        self.assertLess(took, 2.0)
        self.assertEqual(heard, tone(0) + tone(2) + tone(3))

    def test_an_end_that_waited_hold_end_for_pieces_that_never_came_goes_on_without_them(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await sessions.audio(sid, 2, tone(2))
            ending = asyncio.ensure_future(sessions.end(sid, 3, tone(3)))
            await asyncio.sleep(0.05)                           # the end is running, at the made-up time 0
            await advance(speech_to_text.HOLD_END - 1)
            waiting = not ending.done()
            await advance(2)
            await asyncio.wait_for(ending, 5)
            return waiting, bytes(provider.streams[0].heard)
        (waiting, heard), notes = self.run_hold(body)
        self.assertTrue(waiting)
        self.assertEqual(heard, tone(0) + tone(2) + tone(3))
        line = self.ends(notes)[-1]
        self.assertEqual((line["hold"], line["skipped"], line["why"]), (True, 1, "released"))

    def test_an_end_with_skip_answers_at_once_without_waiting_for_missing_pieces(self):
        for hold in (True, False):
            async def body(sessions, provider, sid, advance):
                await sessions.audio(sid, 0, tone(0))
                await sessions.audio(sid, 2, tone(2))
                began = asyncio.get_running_loop().time()
                answer = await sessions.end(sid, 3, tone(3), skip=True)
                return answer[0], asyncio.get_running_loop().time() - began, bytes(provider.streams[0].heard)
            (status, took, heard), notes = self.run_hold(body, hold=hold, gap_wait=5.0)
            self.assertEqual(status, 200, hold)
            self.assertLess(took, 2.0, hold)
            self.assertEqual(heard, tone(0) + tone(2) + tone(3), hold)
            if hold:
                self.assertEqual(self.ends(notes)[-1]["skipped"], 1)
                self.assertEqual(self.ends(notes)[-1]["gap_ms"], 0)

    def test_an_end_with_skip_and_no_audio_on_a_session_that_took_none_frees_its_place_at_once(self):
        # a provider whose last words take five seconds: nothing waits for them, since nothing was heard
        async def body(sessions, provider, sid, advance):
            began = asyncio.get_running_loop().time()
            answer = await sessions.end(sid, 0, b"", skip=True)
            took = asyncio.get_running_loop().time() - began
            gone = sid in sessions.open
            again, busy = sessions.start(provider, TOKEN_SOURCE, "m1", hold=True)
            return answer, took, gone, again, busy
        for hold in (True, False):
            (answer, took, still_open, again, busy), notes = self.run_hold(body, delay=5.0, hold=hold, most=1)
            self.assertEqual(answer, (200, {"events": [], "done": True}), hold)
            self.assertLess(took, 1.0, hold)
            self.assertFalse(still_open, hold)
            self.assertIsNotNone(again, "a start right after is not busy")
            self.assertIsNone(busy)
            first = self.ends(notes)[0]
            self.assertEqual((first["why"], first["bytes"]), ("skipped", 0), hold)

    def test_an_older_pages_give_up_end_at_seq_0_with_no_body_and_no_skip_is_freed_the_same_way(self):
        async def body(sessions, provider, sid, advance):
            answer = await sessions.end(sid, 0, b"")
            again, busy = sessions.start(provider, TOKEN_SOURCE, "m1", hold=True)
            return answer, sid in sessions.open, again, busy
        (answer, still_open, again, busy), notes = self.run_hold(body, delay=5.0, most=1)
        self.assertEqual(answer, (200, {"events": [], "done": True}))
        self.assertFalse(still_open)
        self.assertIsNotNone(again)
        self.assertEqual(self.ends(notes)[0]["why"], "skipped")

    def test_an_end_with_skip_on_a_session_that_took_audio_still_waits_for_the_providers_last_words(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            began = asyncio.get_running_loop().time()
            answer = await sessions.end(sid, 1, b"", skip=True)
            return answer, asyncio.get_running_loop().time() - began
        (answer, took), notes = self.run_hold(body, last=[("final", "The last.")], delay=0.5)
        self.assertEqual(answer[0], 200)
        self.assertEqual([e["text"] for e in answer[1]["events"]], ["The last."])
        self.assertGreaterEqual(took, 0.4)
        self.assertEqual(self.ends(notes)[0]["why"], "released")

    def test_the_presses_of_a_phone_that_sent_no_audio_leave_the_second_place_free(self):
        # two presses that never sent a byte (the page's skip ends) and a third that is not refused,
        # with a provider that takes five seconds to finish, as the board's log showed on Dec 3
        async def body(sessions, provider, sid, advance):
            second, _ = sessions.start(provider, TOKEN_SOURCE, "m1", hold=True)
            began = asyncio.get_running_loop().time()
            first_end = await sessions.end(sid, 0, b"", skip=True)
            second_end = await sessions.end(second, 0, b"", skip=True)
            third, busy = sessions.start(provider, TOKEN_SOURCE, "m1", hold=True)
            return first_end, second_end, third, busy, asyncio.get_running_loop().time() - began
        (first_end, second_end, third, busy, took), notes = self.run_hold(body, delay=5.0, most=2)
        self.assertEqual((first_end[0], second_end[0]), (200, 200))
        self.assertIsNotNone(third)
        self.assertIsNone(busy)
        self.assertLess(took, 1.0)
        self.assertEqual([f["why"] for f in self.ends(notes)][:2], ["skipped", "skipped"])

    def test_a_holding_sessions_words_are_kept_for_hold_end_not_for_the_keep(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            first = await sessions.end(sid, 1, tone(1), got=0)
            await asyncio.sleep(0.6)                            # past the keep of 0.3, inside hold_end of 2
            again = await sessions.end(sid, 1, tone(1), got=0)
            await asyncio.sleep(2.0)
            return first, again, await sessions.end(sid, 1, tone(1), got=0)
        for hold, kept_at_0_6 in ((True, True), (False, False)):
            (first, again, gone), _ = self.run_hold(body, last=[("final", "The last.")], hold=hold, keep=0.3, hold_end=2.0)
            self.assertEqual([e["text"] for e in first[1]["events"]], ["The last."])
            if kept_at_0_6:
                self.assertEqual((again[0], again[1]["done"], [e["text"] for e in again[1]["events"]]), (410, True, ["The last."]))
            else:
                self.assertEqual(again, (410, {"kind": "ended"}))
            self.assertEqual(gone, (410, {"kind": "ended"}))

    def test_a_holding_session_is_capped_by_the_audio_it_has_taken_not_by_the_time_it_is_open(self):
        second = 32000
        async def body(sessions, provider, sid, advance):
            for seq in range(8):                                 # 8 s open, a second of audio each: past total=5
                await sessions.audio(sid, seq, tone(seq, second // 2))
                await advance(1)
            open_late = sid in sessions.open
            for seq in range(8, 12):                             # 4 s more of audio: 8 s in all, past it
                await sessions.audio(sid, seq, tone(seq, second))
            await advance(1)
            return open_late, sid in sessions.open, await sessions.audio(sid, 12, tone(12))
        (open_late, open_after, gone), notes = self.run_hold(body, last=[("final", "The last.")], total=5.0)
        self.assertTrue(open_late, "open past total seconds while audio still comes")
        self.assertFalse(open_after, "ended once it has taken total seconds of audio")
        self.assertEqual(gone[0], 410)
        line = self.ends(notes)[-1]
        self.assertEqual(line["why"], "cap")
        self.assertIsNone(line["dropped"])
        # a session that does not hold is dropped at the time it has been open, as it was
        async def old(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            await advance(6)
            return await sessions.audio(sid, 1, tone(1))
        gone_old, notes_old = self.run_hold(old, hold=False, total=5.0, idle=100.0)
        self.assertEqual(gone_old, (410, {"kind": "ended"}))
        self.assertEqual([f["why"] for f in self.ends(notes_old)], ["cap"])

    def test_the_last_words_of_a_cap_are_kept(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0, 64000), got=0)         # 2 s of audio, total=2
            await advance(1)
            return await sessions.audio(sid, 1, tone(1), got=0)
        gone, _ = self.run_hold(body, last=[("final", "The last.")], total=2.0)
        self.assertEqual((gone[0], [e["text"] for e in gone[1]["events"]]), (410, ["The last."]))

    def test_a_stream_holds_a_310_second_backlog_and_a_two_minute_one_is_not_dropped(self):
        second = 32000
        stream = speech_to_text.Stream()
        for _ in range(120):
            stream.send(bytes(second))
        self.assertEqual((stream.dropped, stream._queued), (0, 120 * second))
        for _ in range(190):
            stream.send(bytes(second))                      # 310 s in all: the most a stream holds at once
        self.assertEqual(stream.dropped, 0)
        stream.send(bytes(second))
        self.assertEqual(stream.dropped, second, "past it, as before, the excess is dropped")

    def test_a_slow_provider_is_waited_for_up_to_hold_last_wait_and_an_old_session_stops_at_end_wait(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0))
            began = asyncio.get_running_loop().time()
            answer = await sessions.end(sid, 1, tone(1))
            return answer, asyncio.get_running_loop().time() - began
        ((status, said), took), notes = self.run_hold(body, last=[("final", "The slow last.")], delay=1.2,
                                                      end_wait=0.4, hold_last_wait=3.0)
        self.assertEqual([(e["kind"], e["text"]) for e in said["events"]], [("final", "The slow last.")])
        self.assertGreaterEqual(took, 1.2)
        self.assertNotIn("drained", self.ends(notes)[-1], "the provider finished: nothing was cut")
        ((status, said), took), notes = self.run_hold(body, last=[("final", "The slow last.")], delay=1.2,
                                                      end_wait=0.4, hold_last_wait=3.0, hold=False)
        self.assertEqual(said["events"], [], "an old session's wait is END_WAIT: the words are cut off")
        self.assertLess(took, 1.0)
        self.assertEqual(self.ends(notes)[-1]["drained"], False)

    def test_a_holding_stall_waits_for_the_providers_last_words_as_the_end_does(self):
        async def body(sessions, provider, sid, advance):
            await sessions.audio(sid, 0, tone(0), got=0)
            await advance(speech_to_text.HOLD_END + 1)
            await asyncio.sleep(1.5)
            return await sessions.audio(sid, 1, tone(1), got=0)
        gone, _ = self.run_hold(body, last=[("final", "The slow last.")], delay=1.0, end_wait=0.3, hold_last_wait=3.0)
        self.assertEqual((gone[0], [e["text"] for e in gone[1]["events"]]), (410, ["The slow last."]))

    def run_virtual(self, body, provider, hold=True, **options):
        """body(sessions, provider, sid) runs on a session just started, on an event loop whose
        time is made-up (VirtualLoop), the board's own numbers in force. Answers body's result
        and the notes."""
        notes = Notes()
        loop = VirtualLoop()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, clock=loop.time, **options)
            sid, _ = sessions.start(provider, TOKEN_SOURCE, "m1", hold=hold)
            try:
                return await body(sessions, provider, sid)
            finally:
                await sessions.close_all()
        try:
            return loop.run_until_complete(asyncio.wait_for(go(), 600)), notes
        finally:
            loop.close()

    @staticmethod
    async def release(sessions, provider, sid):
        """A first piece, then the end: its answer and the seconds the end took."""
        await sessions.audio(sid, 0, tone(0), got=0)
        began = asyncio.get_running_loop().time()
        answer = await sessions.end(sid, 1, tone(1), got=0)
        return answer, asyncio.get_running_loop().time() - began

    @staticmethod
    def said(answer):
        return [(e["kind"], e["text"]) for e in answer[1].get("events", [])]

    def test_a_lost_line_whose_resent_sound_needs_more_than_30_seconds_still_gets_its_final_words_within_45(self):
        # the line is lost 10 s after the release, the sound is sent again on a new one, and the
        # provider has the final words 38 s after the release (the limit ran out at 30 s on Dec 9)
        for lost_after in (10.0, None):
            with self.subTest(lost_after=lost_after):
                provider = LosesItsLine([("final", "The cleaned up words.")], delay=38.0, lost_after=lost_after,
                                        rough=[(5.0, "the rough words")])
                (answer, took), notes = self.run_virtual(self.release, provider)
                self.assertEqual(answer[0], 200)
                self.assertEqual(self.said(answer)[-1], ("final", "The cleaned up words."))
                self.assertTrue(38.0 <= took < 39.0, took)
                self.assertNotIn("drained", self.ends(notes)[-1], "the provider finished: nothing was cut")

    def test_a_normal_end_still_stops_at_30_seconds_with_the_words_it_has(self):
        # the same provider, 38 s to its final words, and no line lost
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=38.0, lost_after=LineLostStream.NEVER,
                                rough=[(5.0, "the rough words")])
        (answer, took), notes = self.run_virtual(self.release, provider)
        self.assertEqual(answer[0], 200)
        self.assertEqual(self.said(answer), [("update", "the rough words")], "the rough words land, the final ones are late")
        self.assertTrue(30.0 <= took < 31.0, took)
        self.assertEqual(self.ends(notes)[-1]["drained"], False)
        self.assertEqual(provider.streams[0].line, 0, "no line was lost")

    def test_a_lost_line_that_does_not_finish_in_45_seconds_answers_at_45_with_the_rough_words(self):
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=60.0, lost_after=10.0,
                                rough=[(5.0, "the rough"), (30.0, "the rough words so far")])
        (answer, took), notes = self.run_virtual(self.release, provider)
        self.assertEqual(answer[0], 200)
        self.assertEqual(self.said(answer), [("update", "the rough words so far")], "each update stands for the phrase so far")
        self.assertTrue(45.0 <= took < 46.0, took)
        self.assertEqual(self.ends(notes)[-1]["drained"], False)
        self.assertTrue(answer[1]["done"])

    def test_a_line_lost_after_the_30_seconds_ran_out_does_not_move_the_answer(self):
        # the answer went at 30 s with nothing lost; a line lost at 35 s changes nothing for it
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=60.0, lost_after=35.0)
        (answer, took), notes = self.run_virtual(self.release, provider)
        self.assertTrue(30.0 <= took < 31.0, took)

    def test_a_session_that_does_not_hold_keeps_the_end_wait_whether_its_line_was_lost_or_not(self):
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=20.0, lost_after=1.0)
        (answer, took), notes = self.run_virtual(self.release, provider, hold=False)
        self.assertEqual(self.said(answer), [])
        self.assertTrue(speech_to_text.END_WAIT <= took < speech_to_text.END_WAIT + 1, took)
        self.assertEqual(self.ends(notes)[-1]["drained"], False)

    def test_a_holding_stall_whose_line_was_lost_waits_for_the_final_words_as_the_end_does(self):
        async def body(sessions, provider, sid):
            await sessions.audio(sid, 0, tone(0), got=0)
            await asyncio.sleep(speech_to_text.HOLD_END + 1)        # the stall has begun: its wait runs
            began = asyncio.get_running_loop().time()
            gone = await sessions.audio(sid, 1, tone(1), got=0)     # the page's next post is answered when it is over
            return gone, asyncio.get_running_loop().time() - began
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=40.0, lost_after=5.0)
        (gone, left), notes = self.run_virtual(body, provider)
        self.assertEqual((gone[0], self.said(gone)), (410, [("final", "The cleaned up words.")]))
        self.assertLess(left, 45.0)
        normal = LosesItsLine([("final", "The cleaned up words.")], delay=40.0, lost_after=LineLostStream.NEVER)
        (gone, left), notes = self.run_virtual(body, normal)
        self.assertEqual((gone[0], self.said(gone)), (410, []), "a stall that lost nothing stops at 30 s")

    def test_the_limit_a_line_lost_during_the_wait_moves_is_the_one_the_wait_ends_at(self):
        # the stream ends 41 s after the release; the end's own limit is then 45 s, which is what the log's
        # drain waits to (the closing message after the answer): nothing is cut
        provider = LosesItsLine([("final", "The cleaned up words.")], delay=41.0, lost_after=12.0)
        (answer, took), notes = self.run_virtual(self.release, provider)
        self.assertTrue(41.0 <= took < 42.0, took)
        self.assertEqual(notes.refusals, [])

    def test_the_numbers_a_holding_session_waits_by(self):
        self.assertEqual((speech_to_text.HOLD_END, speech_to_text.HOLD_LAST_WAIT), (120.0, 30.0))
        self.assertEqual(speech_to_text.HOLD_LOST_WAIT, 45.0, "a lost line's wait: 45 s from the release")
        sessions = speech_to_text.Sessions(lambda *a, **k: None, lambda name: None)
        self.assertEqual((sessions.hold_last_wait, sessions.hold_lost_wait), (30.0, 45.0))
        # the backlog bound has a constant of its own: it does not grow with the length of a dictation
        self.assertEqual(speech_to_text.HELD_MAX, int(speech_to_text.BACKLOG_SECONDS * speech_to_text.AUDIO_RATE * 2))
        self.assertGreater(speech_to_text.HELD_MAX, 120 * speech_to_text.AUDIO_RATE * 2)
        self.assertLess(speech_to_text.HELD_MAX, 400 * speech_to_text.AUDIO_RATE * 2)
        # the pages stop a listening at an hour, so the board's own total is at least that
        self.assertGreaterEqual(speech_to_text.TOTAL_END, 3600)


class SessionCaps(unittest.TestCase):
    def setUp(self):
        self.fake = FakeCartesia(KEY)
        self.fake.start()
        self.addCleanup(self.fake.stop)
        patched = mock.patch.dict(os.environ, {"FACILITATOR_SPEECH_CARTESIA_URL": self.fake.url})
        patched.start()
        self.addCleanup(patched.stop)
        self.minter = FakeMinter("http://127.0.0.1:9", self.fake.url, self.fake.url)

    async def source(self, name):
        """What the app does for a session: a token from the provider, made with the key it holds."""
        kind, token = await asyncio.to_thread(self.minter._mint, name, KEY, 60)
        return (token, None) if kind == "ok" else (None, kind)

    def test_a_session_open_past_its_total_is_ended_and_so_is_every_one_at_the_stop(self):
        notes = Notes()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, total=1.0, idle=100, reap_every=0.1)
            cartesia = speech_to_text.PROVIDERS["cartesia"]
            capped, _ = sessions.start(cartesia, self.source, "m1")
            for seq in range(3):
                self.assertEqual((await sessions.audio(capped, seq, tone(seq)))[0], 200)
                await asyncio.sleep(0.2)
            await asyncio.sleep(1.2)
            gone = await sessions.audio(capped, 3, tone(3))
            one, _ = sessions.start(cartesia, self.source, "m2")
            two, _ = sessions.start(cartesia, self.source, "m3")
            self.assertEqual(sessions.start(cartesia, self.source, "m4"), (None, "busy"))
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
        self.assertEqual([m["life"] for m in self.fake.minted.values()], [60, 60, 60])     # one token for each session
        self.assertTrue(all(s["token_ok"] and not s["key_header"] for s in self.fake.sessions))

    def test_the_kinds_follow_cartesias_status_and_error_codes(self):
        kind = speech_to_text._kind
        self.assertEqual([kind(401, None), kind(403, None), kind(402, None), kind(429, "quota_exceeded"),
                          kind(500, None), kind(503, None), kind(None, None), kind(429, "concurrency_limited"),
                          kind(400, "model_not_found")],
                         ["refused", "refused", "no-credit", "no-credit", "unreachable", "unreachable",
                          "unreachable", "failed", "failed"])

    def test_the_providers_have_no_key_check_and_the_board_has_no_key_mark(self):
        for provider in speech_to_text.PROVIDERS.values():
            self.assertFalse(hasattr(provider, "check_key"))
        self.assertFalse(hasattr(speech_to_text, "key_mark"))

    def test_a_token_source_that_fails_is_answered_as_its_kind_and_a_source_that_raises_as_failed(self):
        notes = Notes()
        cartesia = speech_to_text.PROVIDERS["cartesia"]

        async def refuses(name):
            return None, "refused"

        async def breaks(name):
            raise RuntimeError("no")

        async def nothing(name):
            return None, None

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, reap_every=0.05)
            kinds = []
            for source in (refuses, breaks, nothing):
                sid, _ = sessions.start(cartesia, source, "m1")
                await sessions.audio(sid, 0, tone(0))
                await asyncio.sleep(0.1)
                kinds.append((await sessions.audio(sid, 1, tone(1)))[1].get("error"))
                await sessions.close_all()
            return kinds
        self.assertEqual(asyncio.run(asyncio.wait_for(go(), 20)), ["refused", "failed", "failed"])
        self.assertEqual(notes.refusals, ["cartesia"])      # a token the provider refused marks the key, no other
        self.assertEqual(self.fake.sessions, [])


class AssemblyAIAdapter(unittest.TestCase):
    """The adapter on its own, with no board."""

    def test_the_kinds_follow_assemblyais_close_and_error_codes(self):
        kind = speech_to_text._assemblyai_kind
        self.assertEqual(
            [kind(1008, "Unauthorized Connection: Invalid API key"), kind(1008, None), kind(1008, 5),
             kind(1008, "Unauthorized Connection: Insufficient funds"),
             kind(1008, "unauthorized connection: INSUFFICIENT FUNDS"),
             kind(1008, "Unauthorized Connection: Too many concurrent sessions"),
             kind(1011, "Error authenticating connection"), kind(3005, None), kind(3006, None),
             kind(3007, None), kind(3008, None), kind(None, None), kind(1000, None), kind(4001, "Not Authorized")],
            ["refused", "refused", "refused", "no-credit", "no-credit", "failed", "unreachable", "unreachable",
             "failed", "failed", "failed", "failed", "failed", "failed"])

    def test_the_addresses_are_assemblyais_own_and_carry_a_token_only_when_given_one(self):
        provider = speech_to_text.PROVIDERS["assemblyai"]
        with mock.patch.dict(os.environ):
            os.environ.pop("FACILITATOR_SPEECH_ASSEMBLYAI_URL", None)
            self.assertEqual(provider._host(), "https://streaming.assemblyai.com")
            self.assertEqual(provider.socket_url(),
                             "wss://streaming.assemblyai.com/v3/ws?speech_model=universal-3-6-pro"
                             "&encoding=pcm_s16le&sample_rate=16000")
            self.assertEqual(provider.socket_url(token="a token/+="),
                             "wss://streaming.assemblyai.com/v3/ws?speech_model=universal-3-6-pro"
                             "&encoding=pcm_s16le&sample_rate=16000&token=a%20token%2F%2B%3D")
            os.environ["FACILITATOR_SPEECH_ASSEMBLYAI_URL"] = "http://127.0.0.1:9/"
            self.assertEqual(provider._host(), "http://127.0.0.1:9")
            self.assertEqual(provider.socket_url(), "ws://127.0.0.1:9/v3/ws?speech_model=universal-3-6-pro"
                                                    "&encoding=pcm_s16le&sample_rate=16000")
        self.assertNotIn("format_turns", provider.socket_url())

    def test_the_providers_are_cartesia_first_and_then_assemblyai(self):
        self.assertEqual(list(speech_to_text.PROVIDERS), ["cartesia", "assemblyai"])
        self.assertEqual([p.title for p in speech_to_text.PROVIDERS.values()], ["Cartesia", "AssemblyAI"])


class SettingsKeptWhole(unittest.TestCase):
    """A settings.json with a speech entry this board cannot read, on a scratch board that starts from it: the keys
    that read work, the saves a page and a person make leave every other entry in the file, and once the app's line
    opens only the keys this board reads move into the app."""

    MARK = "20261113T101500"

    def setUp(self):
        self.b = Board(app=False)
        self.addCleanup(self.b.remove)
        self.path = self.b.board.data / "settings.json"
        self.addCleanup(self.finish)

    def finish(self):
        said = self.b.stop()
        log = self.b.log()
        for secret in (KEY, ASSEMBLY_KEY, THIRD_KEY):
            assert secret.encode() not in said, "the board wrote a key to stderr"
            assert secret not in log, "the board wrote a key to its log"

    def begin(self, speech, app=False):
        """The board started on a file whose section is speech; with app, the stand-in app's line opens too and the
        keys the file holds that this board reads are moved into it."""
        self.path.write_text(json.dumps({"rev": 3, "values": {"bgcolor": "#202020"}, "spotify": {}, "speech": speech}))
        os.chmod(self.path, 0o600)
        self.b.start()
        if app:
            self.moved()

    def moved(self):
        """The line opened and the move done: the one-time scan has written its line."""
        self.b.open_the_line()
        self.assertTrue(until(lambda: [line for line in self.b.lines("speechmove") if line.get("step") == "scanned"],
                              30), "the move never finished")

    def test_a_page_save_after_a_start_with_a_third_service_keeps_every_key(self):
        # S1: a key for a service this board does not list, beside the keys it does
        wide = {"provider": "cartesia", "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY},
                "refused": {"deepgram": self.MARK}, "models": {"deepgram": "nova-9"}, "later": {"x": "kept"}}
        self.begin(wide)
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia", "assemblyai")))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.settings()["speech"], wide)
        self.assertEqual(self.b.call("POST", "/settings", json.dumps({"bgcolor": "#ffffff"}))[0], 200)
        self.assertEqual(self.b.call("POST", "/spotify/session", json.dumps({"access": "a2", "refresh": "r2"}))[0], 200)
        kept = self.b.settings()
        self.assertEqual(kept["speech"], wide)
        self.assertEqual((kept["values"], kept["spotify"]), ({"bgcolor": "#ffffff"}, {"access": "a2", "refresh": "r2"}))
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        # one warning line named the service and no key
        [line] = self.b.lines("speechunread")
        self.assertEqual(line["unlisted"], ["deepgram"])
        # the app's line opens: the two keys this board reads move into the app, and every other entry stays
        self.moved()
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.settings()["speech"],
                         {**wide, "keys": {"deepgram": THIRD_KEY}, "held": ["cartesia", "assemblyai"]})
        self.assertEqual(self.b.holders(), [])
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})

    def test_pasting_one_key_again_replaces_only_that_service_and_leaves_the_others(self):
        # S6: the Cartesia key was edited by hand, so it does not read; the other keys do
        stale = {"provider": "cartesia", "keys": {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY,
                                                 "deepgram": THIRD_KEY}, "refused": {}}
        self.begin(stale, app=True)
        # the AssemblyAI key moved into the app; the Cartesia key that does not read stays in the file, still in use
        self.assertEqual(self.b.minter.keys, {"assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.settings()["speech"],
                         {"provider": "cartesia", "keys": {"cartesia": KEY + " ", "deepgram": THIRD_KEY},
                          "refused": {}, "held": ["assemblyai"]})
        self.assertEqual(self.b.call("GET", "/speech")[1]["provider"], "cartesia")
        self.assertEqual(self.b.call("GET", "/speech")[1]["providers"][0]["key"], False)
        self.assertEqual(self.b.call("GET", "/speech")[1]["providers"][1]["key"], True)
        # the service in use with the unread key: speech stays on, and a hold is told to add the key (no-key)
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.call("GET", "/m/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.b.call("POST", "/speech/start?box=m1"), (409, {"kind": "no-key"}))
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))
        # the app holds the key pasted again, and the file keeps only the entry this board does not list
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.b.settings()["speech"],
                         {"provider": "cartesia", "keys": {"deepgram": THIRD_KEY}, "refused": {},
                          "held": ["assemblyai", "cartesia"]})
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia", "assemblyai")))
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})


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
        cls.logs = Path(tempfile.mkdtemp(prefix="speech-test-logs-"))
        cls.S = _load_server(cls.logs)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.logs, True)

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="speech-test-settings-"))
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

    def reading(self, speech):
        """What the board reads of a section the file holds (_speech_store)."""
        self.read(speech)
        return self.S._speech_store()

    def test_an_old_file_without_the_section_reads_as_no_key(self):
        store = self.read(None, with_section=False)
        self.assertNotIn("speech", store)
        self.assertIsNone(self.S._speech_reading())

    def test_a_section_with_something_unreadable_reads_what_it_can_and_keeps_the_file_whole(self):
        good = {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}
        whole = {**good, "held": [], "models": {}}
        nothing = None
        # the service in use stays in use with its key unread, so a hold says to add the key rather than nothing
        unread = {**whole, "keys": {}}
        for speech, reads in (("text", nothing), ([], nothing), (5, nothing), ({}, nothing),
                              ({**good, "keys": []}, nothing),
                              ({**good, "keys": {"cartesia": 5}}, unread),
                              ({**good, "keys": {"cartesia": "has a space"}}, unread),
                              ({**good, "keys": {"cartesia": ""}}, unread),
                              ({**good, "keys": {"nobody": KEY}}, nothing),
                              # one entry that does not read costs the others nothing
                              ({**good, "provider": "nobody"}, whole),
                              ({**good, "refused": []}, whole),
                              ({**good, "refused": {"cartesia": 1}}, whole),
                              ({**good, "refused": {"nobody": "20261113T101500"}}, whole),
                              ({**good, "keys": {"cartesia": KEY, "nobody": THIRD_KEY}}, whole),
                              ({**good, "keys": {"cartesia": KEY, "assemblyai": "has a space"}}, whole)):
            with self.subTest(speech=speech):
                store = self.read(speech)
                # the section is held exactly as the file has it, and the rest of the file is read as before
                self.assertEqual(store["speech"], speech)
                self.assertEqual((store["rev"], store["values"], store["spotify"]),
                                 (4, {"bgcolor": "#202020"}, {"access": "a", "refresh": "r"}))
                self.assertTrue(self.path.exists(), "an unreadable entry moved the whole file aside")
                self.assertEqual(self.S._speech_store(), reads)
                self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"} if reads else None)
        self.assertEqual(self.read(good)["speech"], good)
        self.assertEqual(self.S._speech_store(), whole)
        no_marks = {k: v for k, v in good.items() if k != "refused"}
        self.assertEqual(self.read(no_marks)["speech"], no_marks)           # held as it is, read with no marks
        self.assertEqual(self.S._speech_store(), whole)
        # a held that is not a list of provider names reads as none held and costs the section nothing
        for held in ("cartesia", 5, {"cartesia": 1}, [5], ["nobody"], [None], [[]], [{}]):
            with self.subTest(held=held):
                self.assertEqual(self.read({**good, "held": held})["speech"], {**good, "held": held})
                self.assertEqual(self.S._speech_store(), whole)
        self.assertEqual(self.reading({**good, "held": ["cartesia", "cartesia", "nobody", 5]}),
                         {**whole, "held": ["cartesia"]})

    def test_the_answers_pages_get_never_hold_the_section(self):
        store = self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertEqual(self.S._settings_answer(store), {"rev": 4, "values": {"bgcolor": "#202020"}})

    def test_each_providers_key_is_held_apart_and_a_provider_is_chosen_only_with_its_key_held(self):
        both = {"provider": "assemblyai", "keys": {}, "refused": {}, "held": ["cartesia", "assemblyai"]}
        self.assertEqual(self.read(both)["speech"], both)
        self.assertEqual(self.S._speech_reading(), {"provider": "assemblyai"})
        self.assertTrue(self.S._speech_use("cartesia"))
        kept = json.loads(self.path.read_text())["speech"]
        self.assertEqual(kept, {**both, "provider": "cartesia"})
        self.assertFalse(self.S._speech_use("cartesia"))            # already in use
        self.assertFalse(self.S._speech_use("nobody"))
        self.assertTrue(self.S._speech_forget("cartesia"))          # the one in use goes: the one left is in use
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "assemblyai", "keys": {}, "refused": {}, "held": ["assemblyai"]})
        self.assertFalse(self.S._speech_use("cartesia"))            # no key held for it
        self.assertEqual(json.loads(self.path.read_text())["speech"]["provider"], "assemblyai")
        self.S._speech_hold("cartesia")                             # a key held for one leaves the other
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["assemblyai", "cartesia"]})
        self.assertTrue(self.S._speech_forget("assemblyai"))
        self.assertEqual(json.loads(self.path.read_text())["speech"]["held"], ["cartesia"])

    def test_a_file_with_only_a_cartesia_key_still_reads_as_it_always_did_beside_the_new_provider(self):
        old = {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}
        self.assertEqual(self.read(old)["speech"], old)
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        self.assertEqual(self.S._speech_store()["keys"], {"cartesia": KEY})
        self.assertEqual(self.S._speech_store()["held"], [])
        # a provider named in the section that this board does not know is not in use, and the key beside it is
        named = {**old, "provider": "assemblyai2"}
        self.assertEqual(self.read(named)["speech"], named)                 # the file keeps what it has
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        self.assertEqual(self.S._speech_store()["keys"], {"cartesia": KEY})

    def test_hold_and_forget_write_the_file_owner_only_with_no_key_in_it_and_forget_takes_the_section_out(self):
        self.read(None, with_section=False)
        self.S._speech_hold("cartesia")
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        kept = json.loads(self.path.read_text())
        self.assertEqual(kept["speech"], {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia"]})
        self.assertEqual((kept["values"], kept["spotify"]), ({"bgcolor": "#202020"}, {"access": "a", "refresh": "r"}))
        self.S._speech_mark_refused("assemblyai")                   # no key held for it: nothing marked
        self.assertEqual(json.loads(self.path.read_text())["speech"]["refused"], {})
        self.S._speech_mark_refused("cartesia")
        self.assertRegex(json.loads(self.path.read_text())["speech"]["refused"]["cartesia"], r"^\d{8}T\d{6}$")
        self.S._speech_hold("cartesia")                             # a key held again is no longer marked
        self.assertEqual(json.loads(self.path.read_text())["speech"]["refused"], {})
        self.assertTrue(self.S._speech_forget("cartesia"))
        self.assertNotIn("speech", json.loads(self.path.read_text()))
        self.assertFalse(self.S._speech_forget("cartesia"))

    def test_what_the_app_reports_is_what_is_held_and_a_refused_one_is_marked_and_a_file_key_is_left_alone(self):
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertTrue(self.S._speech_adopt({"assemblyai": "ok"}))         # the app holds one the file has no key for
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}, "held": ["assemblyai"]})
        self.assertFalse(self.S._speech_adopt({"assemblyai": "ok"}))        # the same report changes nothing
        self.assertTrue(self.S._speech_adopt({"assemblyai": "refused"}))
        stamp = json.loads(self.path.read_text())["speech"]["refused"]["assemblyai"]
        self.assertRegex(stamp, r"^\d{8}T\d{6}$")
        self.assertFalse(self.S._speech_adopt({"assemblyai": "refused"}))   # the time is kept while it stays refused
        self.assertEqual(json.loads(self.path.read_text())["speech"]["refused"]["assemblyai"], stamp)
        self.assertTrue(self.S._speech_adopt({"assemblyai": "ok", "cartesia": "ok"}))
        self.assertEqual(json.loads(self.path.read_text())["speech"]["refused"], {})
        self.assertTrue(self.S._speech_adopt({}))                           # the app lost its keys: none is held
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertFalse(self.S._speech_adopt({}))

    def test_a_key_the_app_stored_leaves_the_file_only_while_the_file_still_holds_that_key(self):
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY}, "refused": {}})
        self.assertFalse(self.S._speech_moved("cartesia", "another-fake-key-0000"))     # the key changed since
        self.assertEqual(self.S._speech_store()["keys"], {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertTrue(self.S._speech_moved("cartesia", KEY))
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {"assemblyai": ASSEMBLY_KEY}, "refused": {},
                          "held": ["cartesia"]})
        self.assertFalse(self.S._speech_moved("cartesia", KEY))                         # no longer there
        self.assertTrue(self.S._speech_moved("assemblyai", ASSEMBLY_KEY))
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia", "assemblyai"]})
        self.assertNotIn(KEY, self.path.read_text())
        self.assertNotIn(ASSEMBLY_KEY, self.path.read_text())

    # -- the model pick ----------------------------------------------------------

    def test_a_pick_is_kept_beside_the_keys_owner_only_and_a_file_with_no_pick_has_no_models_field(self):
        old = {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia"]}
        self.assertEqual(self.read(old)["speech"], old)
        self.assertEqual(self.S._speech_store()["models"], {})
        self.S._speech_hold("assemblyai")                       # nothing picked: nothing added to the file
        self.assertNotIn("models", json.loads(self.path.read_text())["speech"])
        self.assertTrue(self.S._speech_pick_model("cartesia", "ink-preview"))
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)
        kept = json.loads(self.path.read_text())
        self.assertEqual(kept["speech"], {"provider": "assemblyai", "refused": {}, "models": {"cartesia": "ink-preview"},
                                          "keys": {}, "held": ["cartesia", "assemblyai"]})
        self.assertEqual((kept["values"], kept["spotify"]), ({"bgcolor": "#202020"}, {"access": "a", "refresh": "r"}))
        self.assertFalse(self.S._speech_pick_model("cartesia", "ink-preview"))      # already the pick
        self.assertTrue(self.S._speech_pick_model("assemblyai", "assemblyai-stt-3-7-realtime"))
        self.assertEqual(json.loads(self.path.read_text())["speech"]["models"],
                         {"cartesia": "ink-preview", "assemblyai": "assemblyai-stt-3-7-realtime"})
        # a pick is no key: the answers pages get never hold the section, and the reading names the provider only
        self.assertEqual(self.S._settings_answer(self.S._settings_file()), {"rev": 4, "values": {"bgcolor": "#202020"}})
        self.assertEqual(self.S._speech_reading(), {"provider": "assemblyai"})

    def test_a_pick_made_with_no_key_is_kept_and_the_keys_added_or_forgotten_later_leave_it(self):
        self.read(None, with_section=False)
        self.assertTrue(self.S._speech_pick_model("assemblyai", "assemblyai-stt-3-7-realtime-agent"))
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "", "keys": {}, "refused": {},
                          "models": {"assemblyai": "assemblyai-stt-3-7-realtime-agent"}})
        self.assertIsNone(self.S._speech_reading())                 # no key: speech to text is not on
        self.S._settings = None                                     # and it reads back the same from the file
        with self.S._settings_lock:
            self.assertEqual(self.S._settings_file()["speech"]["models"],
                             {"assemblyai": "assemblyai-stt-3-7-realtime-agent"})
        self.S._speech_hold("cartesia")
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia"],
                          "models": {"assemblyai": "assemblyai-stt-3-7-realtime-agent"}})
        self.assertTrue(self.S._speech_forget("cartesia"))          # the last key goes, the pick stays
        self.assertEqual(json.loads(self.path.read_text())["speech"],
                         {"provider": "", "keys": {}, "refused": {},
                          "models": {"assemblyai": "assemblyai-stt-3-7-realtime-agent"}})
        self.assertFalse(self.S._speech_use("cartesia"))

    def test_a_malformed_models_entry_costs_the_section_and_its_keys_nothing(self):
        good = {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}, "held": []}
        for models in ("text", [], 5, None, {}, {"nobody": "ink-2"}, {"cartesia": 5}, {"cartesia": None},
                       {"cartesia": "has space"}, {"cartesia": ""}, {"cartesia": "x" * 65}, {"cartesia": "ink/2"}):
            with self.subTest(models=models):
                self.assertEqual(self.read({**good, "models": models})["speech"], {**good, "models": models})
                self.assertEqual(self.S._speech_store(), {**good, "models": {}})
                self.assertTrue(self.path.exists())
        # an entry that is fine is kept beside one that is not, and the file keeps all three
        mixed = {**good, "models": {"cartesia": "ink-preview", "nobody": "x", "assemblyai": 7}}
        self.assertEqual(self.read(mixed)["speech"], mixed)
        self.assertEqual(self.S._speech_store(), {**good, "models": {"cartesia": "ink-preview"}})
        # and a value the provider no longer lists is kept as it is, in case a later release lists it again
        self.read({**good, "models": {"cartesia": "ink-retired"}})
        self.assertEqual(self.S._speech_store()["models"], {"cartesia": "ink-retired"})
        self.assertEqual(speech_to_text.model_of(speech_to_text.PROVIDERS["cartesia"], "ink-retired"), "ink-2")

    def test_a_section_of_picks_alone_is_kept_with_no_provider_and_nothing_else_reads_without_a_key(self):
        only = {"provider": "", "keys": {}, "refused": {}, "models": {"cartesia": "ink-preview"}}
        self.assertEqual(self.read(only)["speech"], only)
        self.assertEqual(self.S._speech_store(), {**only, "held": []})
        self.assertIsNone(self.S._speech_reading())
        # a section with no key and no pick that reads is read as none; the file still holds it as it is
        for speech in ({"provider": "", "keys": {}, "refused": {}},
                       {"provider": "", "keys": {}, "refused": {}, "models": {"cartesia": 5}},
                       {"provider": "", "keys": {}, "refused": {}, "models": "ink-2"},
                       {"provider": "", "keys": {}, "refused": {}, "held": ["nobody"]}):
            with self.subTest(speech=speech):
                self.assertEqual(self.read(speech)["speech"], speech)
                self.assertIsNone(self.S._speech_store())
                self.assertIsNone(self.S._speech_reading())
        # a key that reads with no service named is the service in use, as Remove picks one
        keyed = {"provider": "", "keys": {"cartesia": KEY}, "refused": {}, "models": {"cartesia": "ink-2"}}
        self.assertEqual(self.reading(keyed), {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {},
                                               "held": [], "models": {"cartesia": "ink-2"}})
        # and so is a service the app holds a key for
        held = {"provider": "", "keys": {}, "refused": {}, "held": ["cartesia"], "models": {"cartesia": "ink-2"}}
        self.assertEqual(self.reading(held), {"provider": "cartesia", "keys": {}, "refused": {},
                                              "held": ["cartesia"], "models": {"cartesia": "ink-2"}})
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        # a service named that is not listed leaves the picks that read
        unlisted = {"provider": "nobody", "keys": {}, "refused": {}, "models": {"cartesia": "ink-2"}}
        self.assertEqual(self.reading(unlisted), {"provider": "", "keys": {}, "refused": {},
                                                  "held": [], "models": {"cartesia": "ink-2"}})

    def test_every_listed_value_is_a_word_the_route_takes(self):
        for name, provider in speech_to_text.PROVIDERS.items():
            for value, label in provider.models:
                with self.subTest(provider=name, model=value):
                    self.assertTrue(self.S.SPEECH_MODEL.fullmatch(value))
                    self.assertTrue(label.strip())

    # -- a section the board cannot fully read: every entry is read on its own, and a save writes back
    #    only what it changed (a service this release does not list, a stray space, the module missing)

    MARK = "20261113T101500"

    def wide(self):
        """A section with every kind of entry in it: keys for both listed services and for a third this board does
        not list, a mark for a listed one and for the third, picks for a listed one and the third, and a field a
        later release may add."""
        return {"provider": "cartesia",
                "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY},
                "refused": {"assemblyai": self.MARK, "deepgram": self.MARK},
                "models": {"cartesia": "ink-preview", "deepgram": "nova-9"},
                "later": {"cartesia": "kept-by-a-later-release"}}

    def on_disk(self):
        return json.loads(self.path.read_text())

    def a_page(self, **fields):
        """A request as a page on this Mac makes it, the way the routes read one."""
        q = self.S.Query()
        q.local = q.same_origin = True
        return q

    def test_a_page_save_and_a_spotify_save_write_the_section_back_as_it_was(self):
        wide = self.wide()
        self.read(wide)
        status, said = self.S._post_settings(self.a_page(), json.dumps({"bgcolor": "#ffffff", "chimemuted": "1"}))
        self.assertEqual(status, 200, said)
        kept = self.on_disk()
        self.assertEqual(kept["speech"], wide)
        self.assertEqual(kept["values"], {"bgcolor": "#ffffff", "chimemuted": "1"})
        self.assertEqual(kept["rev"], 5)
        status, said = self.S._post_spotify_session(self.a_page(), json.dumps({"access": "a2", "refresh": "r2"}))
        self.assertEqual(status, 200, said)
        kept = self.on_disk()
        self.assertEqual(kept["speech"], wide)
        self.assertEqual(kept["spotify"], {"access": "a2", "refresh": "r2"})
        # a page's setting taken out leaves it too, and so does a board that starts again from the file
        status, _ = self.S._post_settings(self.a_page(), json.dumps({"bgcolor": None}))
        self.assertEqual(status, 200)
        self.S._settings = None
        with self.S._settings_lock:
            self.assertEqual(self.S._settings_file()["speech"], wide)
        self.assertEqual(self.on_disk()["speech"], wide)
        self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o600)

    def test_a_model_pick_a_service_choice_remove_and_a_refused_mark_keep_every_other_entry(self):
        wide = self.wide()
        self.read(wide)
        want = json.loads(json.dumps(wide))
        # a model pick for a listed service: the other picks stay, the unlisted service's too
        self.assertTrue(self.S._speech_pick_model("assemblyai", "assemblyai-stt-3-7-realtime"))
        want["models"]["assemblyai"] = "assemblyai-stt-3-7-realtime"
        self.assertEqual(self.on_disk()["speech"], want)
        # the service in use chosen: only that field moves
        self.assertTrue(self.S._speech_use("assemblyai"))
        want["provider"] = "assemblyai"
        self.assertEqual(self.on_disk()["speech"], want)
        # a refused mark for a key that still stands: the other marks keep their values
        self.S._speech_mark_refused("cartesia")
        marked = self.on_disk()["speech"]
        self.assertEqual(sorted(marked["refused"]), ["assemblyai", "cartesia", "deepgram"])
        self.assertEqual({k: v for k, v in marked["refused"].items() if k != "cartesia"}, want["refused"])
        want["refused"] = marked["refused"]
        self.assertEqual(marked, want)
        # Remove for a listed service takes its key and its mark and nothing else; the service in use moves to
        # the first key that reads
        self.assertTrue(self.S._speech_forget("assemblyai"))
        del want["keys"]["assemblyai"], want["refused"]["assemblyai"]
        want["provider"] = "cartesia"
        self.assertEqual(self.on_disk()["speech"], want)
        self.assertEqual(want["keys"]["deepgram"], THIRD_KEY)
        self.assertEqual(want["later"], {"cartesia": "kept-by-a-later-release"})

    def test_a_key_the_app_now_holds_for_one_service_leaves_every_other_entry_even_one_that_does_not_read(self):
        # S6: the Cartesia key was edited by hand (a stray space) beside a good AssemblyAI key and a third service's
        stale = {**self.wide(), "keys": {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY},
                 "refused": {"cartesia": self.MARK, "assemblyai": self.MARK}, "provider": "assemblyai"}
        self.read(stale)
        self.S._speech_hold("cartesia")
        kept = self.on_disk()["speech"]
        # the app holds the Cartesia key now, so its unread entry leaves the file; the others stay as they were
        self.assertEqual(kept["keys"], {"assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY})
        self.assertEqual(kept["held"], ["cartesia"])
        self.assertEqual(kept["refused"], {"assemblyai": self.MARK})        # the new key's own mark is gone
        self.assertEqual(kept["provider"], "cartesia")
        self.assertEqual(kept["models"], stale["models"])
        self.assertEqual(kept["later"], stale["later"])
        self.assertNotIn(KEY, self.path.read_text())

    def test_keys_that_read_work_beside_one_that_does_not(self):
        # S1: a key under a service this board does not list
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY},
                   "refused": {}})
        self.assertEqual(self.S._speech_store()["keys"], {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        # S2: a key with a stray space, the other service in use
        self.read({"provider": "assemblyai", "keys": {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY}, "refused": {}})
        self.assertEqual(self.S._speech_store()["keys"], {"assemblyai": ASSEMBLY_KEY})
        self.assertEqual(self.S._speech_reading(), {"provider": "assemblyai"})
        # and the service in use is one whose key does not read: it stays the one in use and speech stays on, so a
        # hold says to add its key in Settings (the start answers no-key), until a person adds it or picks the other
        # (a key that reads), which the file then holds
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY}, "refused": {}})
        self.assertEqual(self.S._speech_store()["provider"], "cartesia")
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        self.assertFalse(self.S._speech_use("cartesia"))                    # no key that reads for it
        self.assertTrue(self.S._speech_use("assemblyai"))
        self.assertEqual(self.S._speech_reading(), {"provider": "assemblyai"})
        self.assertEqual(self.on_disk()["speech"]["keys"], {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY})

    def test_the_service_in_use_the_file_names_stays_until_a_person_picks_another(self):
        # S3: a service in use this board does not list (renamed in a later release), both keys good
        both = {"provider": "cartesia-ink", "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY}, "refused": {}}
        self.read(both)
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})        # the first key that reads
        self.S._post_settings(self.a_page(), json.dumps({"bgcolor": "#ffffff"}))
        self.assertTrue(self.S._speech_pick_model("assemblyai", "assemblyai-stt-3-7-realtime"))
        self.assertEqual(self.on_disk()["speech"], {**both, "models": {"assemblyai": "assemblyai-stt-3-7-realtime"}})
        self.assertTrue(self.S._speech_use("assemblyai"))
        self.assertEqual(self.on_disk()["speech"]["provider"], "assemblyai")
        self.assertEqual(self.S._speech_reading(), {"provider": "assemblyai"})

    def test_a_section_goes_back_unchanged_when_the_module_is_missing_and_reads_again_when_it_is_back(self):
        # S5: speech_to_text.py missing from the program: the list of services is empty
        wide = self.wide()
        self.read(wide)
        with mock.patch.object(self.S, "speech_to_text", None):
            self.assertIsNone(self.S._speech_reading())
            self.assertIsNone(self.S._speech_store())
            status, _ = self.S._post_settings(self.a_page(), json.dumps({"bgcolor": "#ffffff"}))
            self.assertEqual(status, 200)
            self.S._post_spotify_session(self.a_page(), json.dumps({"access": "a2"}))
            self.assertEqual(self.on_disk()["speech"], wide)
        self.S._settings = None
        self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
        self.assertEqual(self.S._speech_store()["keys"], {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})

    def test_a_service_in_use_that_is_not_text_does_not_move_the_whole_file_aside(self):
        # S7: it used to raise inside the check and take every setting with it
        for provider in ([], {}, 5, True):
            with self.subTest(provider=provider):
                self.read({"provider": provider, "keys": {"cartesia": KEY}, "refused": {}})
                self.assertTrue(self.path.exists())
                self.assertEqual(self.S._settings_file()["values"], {"bgcolor": "#202020"})
                self.assertEqual(self.S._speech_reading(), {"provider": "cartesia"})
                self.assertEqual([p.name for p in self.dir.iterdir()], ["settings.json"])
                self.assertEqual(self.on_disk()["speech"]["provider"], provider)

    def test_a_section_that_cannot_hold_entries_is_carried_whole_and_only_a_key_the_app_holds_replaces_it(self):
        good = {"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}
        held = {"provider": "cartesia", "keys": {}, "refused": {}, "held": ["cartesia"]}
        for speech in ("text", [], 5, {**good, "keys": []}, {**good, "keys": "text"}):
            with self.subTest(speech=speech):
                self.read(speech)
                self.S._post_settings(self.a_page(), json.dumps({"bgcolor": "#ffffff"}))
                self.assertEqual(self.on_disk()["speech"], speech)
                self.assertFalse(self.S._speech_pick_model("cartesia", "ink-preview"))
                self.assertFalse(self.S._speech_use("cartesia"))
                self.assertFalse(self.S._speech_forget("cartesia"))
                self.S._speech_mark_refused("cartesia")
                self.assertEqual(self.on_disk()["speech"], speech)
                self.S._speech_hold("cartesia")
                self.assertEqual(self.on_disk()["speech"], held)

    def test_an_empty_or_forgotten_section_still_goes_from_the_file_whole(self):
        # Remove for the last key takes the section out, as it always did; an entry this board does not read keeps it
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {"nobody": self.MARK}})
        self.assertTrue(self.S._speech_forget("cartesia"))
        self.assertEqual(self.on_disk()["speech"], {"provider": "", "keys": {}, "refused": {"nobody": self.MARK}})
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertTrue(self.S._speech_forget("cartesia"))
        self.assertNotIn("speech", self.on_disk())
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}, "held": {"x": "y"}})
        self.assertTrue(self.S._speech_forget("cartesia"))
        self.assertEqual(self.on_disk()["speech"], {"provider": "", "keys": {}, "refused": {}, "held": {"x": "y"}})

    def warnings(self):
        text = "".join(p.read_text() for p in sorted(self.logs.glob("**/*")) if p.is_file())
        return text, [json.loads(line) for line in text.splitlines() if '"kind": "speechunread"' in line]

    def test_the_warning_line_at_start_names_the_services_and_the_kind_of_fault_and_never_a_key(self):
        _, before = self.warnings()
        self.read({"provider": "cartesia-ink", "refused": {"nobody": self.MARK, "assemblyai": 7},
                   "keys": {"cartesia": KEY + " ", "assemblyai": ASSEMBLY_KEY, "deepgram": THIRD_KEY,
                            THIRD_KEY: "x", "Some Name": "y"},
                   "models": {"nova": "n"}})
        text, found = self.warnings()
        self.assertEqual(len(found), len(before) + 1)
        line = found[-1]
        self.assertEqual((line["in_use"], line["unreadable_keys"], line["unreadable_marks"]),
                         ("not a listed provider", ["cartesia"], ["assemblyai"]))
        self.assertEqual(line["unlisted"], ["deepgram", "nobody", "nova", "other"])
        for secret in (KEY, ASSEMBLY_KEY, THIRD_KEY):
            self.assertNotIn(secret, text)
        # a section that is not an object, and the module missing, are said too
        self.read("text")
        self.assertEqual(self.warnings()[1][-1]["section"], "not an object")
        with mock.patch.object(self.S, "speech_to_text", None):
            self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.assertEqual(self.warnings()[1][-1]["module"], "speech_to_text.py is missing")
        # a section that reads whole says nothing, and a save writes no second line
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}, "models": {"cartesia": "ink-2"}})
        self.assertEqual(self.read(None, with_section=False).get("speech"), None)
        count = len(self.warnings()[1])
        self.read({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}})
        self.S._post_settings(self.a_page(), json.dumps({"bgcolor": "#ffffff"}))
        self.S._speech_hold("assemblyai")
        self.assertEqual(len(self.warnings()[1]), count)
        for secret in (KEY, ASSEMBLY_KEY, THIRD_KEY):
            self.assertNotIn(secret, self.warnings()[0])


class ModelLists(unittest.TestCase):
    """What each provider lists and the connection address it makes, with no board."""

    def setUp(self):
        patched = mock.patch.dict(os.environ)
        patched.start()
        self.addCleanup(patched.stop)
        for name in ("FACILITATOR_SPEECH_CARTESIA_URL", "FACILITATOR_SPEECH_ASSEMBLYAI_URL"):
            os.environ.pop(name, None)
        self.cartesia = speech_to_text.PROVIDERS["cartesia"]
        self.assembly = speech_to_text.PROVIDERS["assemblyai"]

    @staticmethod
    def query(url):
        return urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)

    def test_each_provider_lists_its_live_models_and_the_first_is_the_one_used_until_a_pick(self):
        self.assertEqual(list(self.cartesia.models), CARTESIA_MODELS)
        self.assertEqual(list(self.assembly.models), ASSEMBLY_MODELS)
        self.assertEqual(speech_to_text.default_model(self.cartesia), "ink-2")
        self.assertEqual(speech_to_text.default_model(self.assembly), "universal-3-6-pro")
        # the models of another endpoint, and the older ones a provider replaced, are not listed
        self.assertTrue({"ink-whisper", "ink-whisper-2025-06-04"}.isdisjoint(v for v, _ in self.cartesia.models))
        self.assertTrue({"universal-streaming-english", "universal-streaming-multilingual"}.isdisjoint(
            v for v, _ in self.assembly.models))

    def test_the_connection_address_carries_the_model_for_every_model_listed(self):
        for value, _ in CARTESIA_MODELS:
            with self.subTest(provider="cartesia", model=value):
                self.assertEqual(self.query(self.cartesia.socket_url(value)),
                                 cartesia_query(value))
                self.assertTrue(self.cartesia.socket_url(value).startswith(
                    "wss://api.cartesia.ai/stt/turns/websocket?model=" + value + "&"))
        for value, _ in ASSEMBLY_MODELS:
            with self.subTest(provider="assemblyai", model=value):
                self.assertEqual(self.query(self.assembly.socket_url(value)), assembly_query(value))
                self.assertTrue(self.assembly.socket_url(value).startswith(
                    "wss://streaming.assemblyai.com/v3/ws?speech_model=" + value + "&"))

    def test_no_model_a_retired_one_and_another_providers_give_the_first(self):
        for value in (None, "", "ink-retired", "INK-2", 5, "universal-3-6-pro", "ink-whisper"):
            with self.subTest(provider="cartesia", saved=value):
                self.assertEqual(speech_to_text.model_of(self.cartesia, value), "ink-2")
                self.assertEqual(self.query(self.cartesia.socket_url(value)), cartesia_query("ink-2"))
        for value in (None, "", "universal-retired", 5, "ink-2", "universal-streaming-english"):
            with self.subTest(provider="assemblyai", saved=value):
                self.assertEqual(speech_to_text.model_of(self.assembly, value), "universal-3-6-pro")
                self.assertEqual(self.query(self.assembly.socket_url(value)), assembly_query("universal-3-6-pro"))
        self.assertEqual(self.query(self.cartesia.socket_url()), cartesia_query("ink-2"))
        self.assertEqual(self.query(self.assembly.socket_url()), assembly_query("universal-3-6-pro"))
        # a listed one is kept as it is
        for value, _ in CARTESIA_MODELS:
            self.assertEqual(speech_to_text.model_of(self.cartesia, value), value)
        for value, _ in ASSEMBLY_MODELS:
            self.assertEqual(speech_to_text.model_of(self.assembly, value), value)

    def test_a_provider_that_lists_no_model_has_none_and_is_opened_as_before(self):
        self.assertIsNone(speech_to_text.default_model(StandIn()))
        self.assertIsNone(speech_to_text.model_of(StandIn(), "anything"))

    def test_a_provider_with_only_its_models_and_open_is_run_on_the_model_a_session_names(self):
        notes = Notes()
        provider, plain = Listed(), StandIn()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, most=4, idle=100, reap_every=0.1)
            ids = [sessions.start(provider, TOKEN_SOURCE, "m1", model="quick")[0],
                   sessions.start(provider, TOKEN_SOURCE, "m2")[0],                      # none named: the first listed
                   sessions.start(provider, TOKEN_SOURCE, "m3", model="retired")[0],     # not listed: the first listed
                   sessions.start(plain, TOKEN_SOURCE, "m1")[0]]                         # lists none: opened as before
            await sessions.close_all()
            return ids
        ids = asyncio.run(asyncio.wait_for(go(), 20))
        self.assertTrue(all(ids))
        self.assertEqual(provider.opened, ["quick", "slow", "slow"])
        self.assertEqual(len(plain.streams), 1)
        starts = [(box, fields.get("model")) for _, kind, box, fields in notes.lines if kind == "speechstart"]
        self.assertEqual(starts, [("m1", "quick"), ("m2", "slow"), ("m3", "slow"), ("m1", None)])


class DeviceLanguages(unittest.TestCase):
    """The languages a start request's Accept-Language names, and what each provider's connection address and a
    session make of them, with no board. They are hinted, never pinned: a person may dictate in any language
    the provider hears (English heard as Hebrew, Dec 7, when the provider was told none)."""

    # each provider's own list, as its documentation gives it, written out here and not read from the board
    # (https://assemblyai.com/docs/streaming/multilingual-transcription.md and
    # https://docs.cartesia.ai/use-the-api/stt/languages.md)
    ASSEMBLY_LANGUAGES = {
        "af": "Afrikaans", "ar": "Arabic", "yue": "Cantonese", "ca": "Catalan", "zh": "Mandarin", "da": "Danish",
        "nl": "Dutch", "en": "English", "et": "Estonian", "fi": "Finnish", "fr": "French", "gl": "Galician",
        "de": "German", "he": "Hebrew", "hi": "Hindi", "it": "Italian", "ja": "Japanese", "ko": "Korean",
        "mr": "Marathi", "no": "Norwegian", "nn": "Norwegian Nynorsk", "fa": "Persian", "pt": "Portuguese",
        "ro": "Romanian", "ru": "Russian", "es": "Spanish", "sv": "Swedish", "tr": "Turkish", "ur": "Urdu",
        "vi": "Vietnamese", "xh": "Xhosa", "zu": "Zulu"}
    CARTESIA_HINTS = frozenset((
        "ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fi", "fr", "gu", "he", "hi", "hu", "id", "it", "ja",
        "ka", "kn", "ko", "ml", "mr", "ms", "nl", "no", "or", "pa", "pl", "pt", "ro", "ru", "sk", "sv", "ta", "te",
        "th", "tl", "tr", "uk", "ur", "vi", "yue", "zh"))

    def setUp(self):
        patched = mock.patch.dict(os.environ)
        patched.start()
        self.addCleanup(patched.stop)
        for name in ("FACILITATOR_SPEECH_CARTESIA_URL", "FACILITATOR_SPEECH_ASSEMBLYAI_URL"):
            os.environ.pop(name, None)
        self.cartesia = speech_to_text.PROVIDERS["cartesia"]
        self.assembly = speech_to_text.PROVIDERS["assemblyai"]

    @staticmethod
    def query(url):
        return urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)

    # -- the header ----------------------------------------------------------------

    def test_the_languages_are_base_codes_most_preferred_first_each_once(self):
        cases = (("en-US,en;q=0.9,he;q=0.8", ("en", "he")),
                 ("he;q=0.5, en;q=0.9", ("en", "he")),              # the weight orders them, not the place
                 ("fr, de", ("fr", "de")),                           # equal weights keep the header's order
                 ("en-US, en-GB;q=0.9, en;q=0.8", ("en",)),         # a language once, whatever its region
                 ("EN-us", ("en",)),
                 ("zh-Hant-TW,es-419;q=0.5", ("zh", "es")),
                 ("en_US", ("en",)),
                 ("en ; q=0.8 , fr ;Q=0.9", ("fr", "en")),
                 ("en;q=0.9;level=1", ("en",)),
                 ("yue-HK", ("yue",)),
                 ("en, ;;;, q=1, \xe9\xe8", ("en",)))               # junk beside a language costs it nothing
        for header, expected in cases:
            with self.subTest(header=header):
                self.assertEqual(speech_to_text.languages_of(header), expected)

    def test_a_range_that_is_not_wanted_or_is_not_a_language_is_left_out(self):
        for header in ("", "*", ",,", "en;q=0", "en;q=0.0", "en;q=abc", "en;q=1.5", "en;q=-1", "en;q=nan",
                       "en;q=inf", "123", "e", "english", "en-", "*;q=0.5"):
            with self.subTest(header=header):
                self.assertEqual(speech_to_text.languages_of(header), ())
        self.assertEqual(speech_to_text.languages_of("en;q=0, fr;q=0.5, *;q=0.1"), ("fr",))

    def test_a_device_that_says_no_header_at_all_names_no_language(self):
        for header in (None, 5, b"en", ["en"], {}, 1.5):
            with self.subTest(header=header):
                self.assertEqual(speech_to_text.languages_of(header), ())

    def test_a_languages_older_code_is_the_one_the_providers_use(self):
        self.assertEqual(speech_to_text.languages_of("iw"), ("he",))
        self.assertEqual(speech_to_text.languages_of("iw-IL,nb-NO,fil-PH"), ("he", "no", "tl"))
        self.assertEqual(speech_to_text.languages_of("he,iw"), ("he",))          # the same language once
        self.assertEqual(speech_to_text.languages_of("nn-NO"), ("nn",))          # Nynorsk is AssemblyAI's own

    def test_chinese_set_for_hong_kong_or_macau_is_cantonese_not_mandarin(self):
        # iPhones, browsers and the app send zh-HK or zh-MO (or with the script, zh-Hant-HK) for Traditional
        # Chinese there, where speech is mostly Cantonese, which both providers list as yue, apart from zh
        for header in ("zh-HK", "zh-MO", "zh-Hant-HK", "zh-Hant-MO", "zh-Hans-HK", "zh_HK", "ZH-hk", "zh-mo",
                       "zh-HK-x-private", "zh-yue-HK"):
            with self.subTest(header=header):
                self.assertEqual(speech_to_text.languages_of(header), ("yue",))
        # a browser adds the base Chinese after the regional one (Chrome: zh-HK,zh;q=0.9), which is the same
        # setting and not a Mandarin one
        self.assertEqual(speech_to_text.languages_of("zh-HK,zh;q=0.9,en-US;q=0.8,en;q=0.7"), ("yue", "en"))
        self.assertEqual(speech_to_text.languages_of("zh-Hant-HK,zh-Hant;q=0.9,zh;q=0.8,en;q=0.5"), ("yue", "en"))
        self.assertEqual(speech_to_text.languages_of("en,zh;q=0.8,zh-MO;q=0.9"), ("en", "yue"))

    def test_chinese_set_for_any_other_place_stays_mandarin_and_a_second_chinese_is_kept(self):
        for header in ("zh", "zh-CN", "zh-TW", "zh-SG", "zh-Hant", "zh-Hans-CN", "zh-Hant-TW", "zh-x-hk",
                       "zh-1996", "zh-419", "zh-Latn-pinyin"):
            with self.subTest(header=header):
                self.assertEqual(speech_to_text.languages_of(header), ("zh",))
        self.assertEqual(speech_to_text.languages_of("zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7"), ("zh", "en"))
        # a person who sets Hong Kong and mainland Chinese both is hinted both; so is one who lists Cantonese
        # itself beside Chinese; and only Chinese is read by its region: a place never changes another language
        self.assertEqual(speech_to_text.languages_of("zh-HK,zh-CN;q=0.8"), ("yue", "zh"))
        self.assertEqual(speech_to_text.languages_of("zh-HK,zh;q=0.9,zh-CN;q=0.8"), ("yue", "zh"))
        self.assertEqual(speech_to_text.languages_of("yue,zh;q=0.8"), ("yue", "zh"))
        self.assertEqual(speech_to_text.languages_of("yue-HK,zh;q=0.8"), ("yue", "zh"))
        self.assertEqual(speech_to_text.languages_of("en-HK,en-MO;q=0.9,pt-MO;q=0.8"), ("en", "pt"))

    def test_at_most_six_languages_and_only_the_first_32_ranges_are_read(self):
        self.assertEqual(speech_to_text.languages_of("en,fr,de,es,it,pt,nl,ja"), ("en", "fr", "de", "es", "it", "pt"))
        self.assertEqual(speech_to_text.languages_of(",".join(["9"] * 31 + ["en"])), ("en",))
        self.assertEqual(speech_to_text.languages_of(",".join(["9"] * 32 + ["en"])), ())

    # -- what each provider is told -------------------------------------------------

    def test_the_lists_are_the_ones_the_providers_document(self):
        self.assertEqual(dict(speech_to_text.ASSEMBLYAI_LANGUAGES), self.ASSEMBLY_LANGUAGES)
        self.assertEqual(len(self.ASSEMBLY_LANGUAGES), 32)
        self.assertEqual(set(speech_to_text.CARTESIA_HINT_LANGUAGES), self.CARTESIA_HINTS)
        self.assertEqual(len(self.CARTESIA_HINTS), 44)
        self.assertEqual(speech_to_text.CARTESIA_HINT_MODELS, ("ink-preview",))
        self.assertEqual(speech_to_text.LANGUAGES_MOST, 6)

    def test_assemblyais_prompt_names_the_languages_it_hears_most_preferred_first_and_never_limits_one(self):
        prompt = speech_to_text.assemblyai_prompt
        self.assertEqual(prompt(("en",)), "Dictated message, usually in English.")
        self.assertEqual(prompt(("en", "he")), "Dictated message, usually in English or Hebrew.")
        self.assertEqual(prompt(("he", "en", "fr")), "Dictated message, usually in Hebrew, English or French.")
        self.assertEqual(prompt(("th", "en")), "Dictated message, usually in English.")      # Thai is not one it hears
        self.assertEqual(prompt(("th", "tl", "xx")), "")
        self.assertEqual(prompt(()), "")
        self.assertEqual(prompt(("en", "fr", "de", "es", "it", "pt", "nl", "ja")),
                         "Dictated message, usually in English, French, German, Spanish, Italian or Portuguese.")
        for languages in (("en",), ("en", "he"), tuple(self.ASSEMBLY_LANGUAGES)):
            with self.subTest(languages=languages):
                said = prompt(languages)
                # only what the language is: AssemblyAI's documentation warns a note of what it is not makes
                # that language likelier, and a prompt is context, never an instruction
                for word in (" not", " only", " never", "must", "translate", "always"):
                    self.assertNotIn(word, said)
                self.assertLessEqual(len(said), 1750)

    def test_a_hong_kong_device_is_hinted_cantonese_by_both_providers_and_never_mandarin(self):
        languages = speech_to_text.languages_of("zh-HK,zh;q=0.9,en-US;q=0.8,en;q=0.7")
        self.assertEqual(languages, ("yue", "en"))
        self.assertEqual(speech_to_text.assemblyai_prompt(languages), "Dictated message, usually in Cantonese or English.")
        self.assertEqual(speech_to_text.assemblyai_prompt(speech_to_text.languages_of("zh-MO")),
                         "Dictated message, usually in Cantonese.")
        for value, _ in ASSEMBLY_MODELS:
            with self.subTest(model=value):
                prompt = self.query(self.assembly.socket_url(value, None, languages))["prompt"]
                self.assertEqual(prompt, ["Dictated message, usually in Cantonese or English."])
                self.assertNotIn("Mandarin", prompt[0])
        self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, languages)),
                         cartesia_query("ink-preview", ("yue", "en")))
        self.assertEqual(self.query(self.cartesia.socket_url("ink-2", None, languages)), cartesia_query("ink-2"))
        for url in (self.cartesia.socket_url("ink-preview", None, languages),
                    self.assembly.socket_url("assemblyai-stt-3-7-realtime", None, languages)):
            self.assertNotIn("language_hint=zh", url)
            self.assertNotIn("Mandarin", urllib.parse.unquote(url))

    def test_a_provider_that_lists_no_cantonese_is_sent_no_hint_for_it_and_never_a_mandarin_one(self):
        # if a provider's list had no Cantonese, a Hong Kong device would be hinted nothing for it, not zh
        without_assembly = {code: name for code, name in self.ASSEMBLY_LANGUAGES.items() if code != "yue"}
        without_cartesia = frozenset(self.CARTESIA_HINTS - {"yue"})
        with mock.patch.object(speech_to_text, "ASSEMBLYAI_LANGUAGES", without_assembly), \
                mock.patch.object(speech_to_text, "CARTESIA_HINT_LANGUAGES", without_cartesia):
            for header, said, hints in (("zh-HK", "", ()),
                                        ("zh-HK,zh;q=0.9,en;q=0.8", "Dictated message, usually in English.", ("en",))):
                with self.subTest(header=header):
                    languages = speech_to_text.languages_of(header)
                    self.assertEqual(speech_to_text.assemblyai_prompt(languages), said)
                    self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, languages)),
                                     cartesia_query("ink-preview", hints))
                    self.assertNotIn("language_hint=zh", self.cartesia.socket_url("ink-preview", None, languages))

    def test_assemblyais_address_carries_the_prompt_for_every_model_listed_and_no_language_option(self):
        for value, _ in ASSEMBLY_MODELS:
            with self.subTest(model=value):
                for url in (self.assembly.socket_url(value), self.assembly.socket_url(value, None, ())):
                    self.assertEqual(self.query(url), assembly_query(value))        # no languages: as it always was
                    self.assertNotIn("prompt", url)
                self.assertEqual(self.query(self.assembly.socket_url(value, None, ("th",))), assembly_query(value))
                self.assertEqual(self.query(self.assembly.socket_url(value, None, ("en",))),
                                 assembly_query(value, "Dictated message, usually in English."))
                url = self.assembly.socket_url(value, "tok", ("en", "he"))
                self.assertEqual(self.query(url),
                                 {**assembly_query(value, "Dictated message, usually in English or Hebrew."),
                                  "token": ["tok"]})
                self.assertTrue(url.endswith("&token=tok"), url)
                # the one option AssemblyAI says to leave out when a session may be in several languages, and the
                # detection report, which changes nothing about how the model hears
                for name in ("language_codes", "language_detection", "language"):
                    self.assertNotIn(name, self.query(url))
        # a model that is not listed falls back to the first, with the prompt
        self.assertEqual(self.query(self.assembly.socket_url("retired", None, ("en",))),
                         assembly_query("universal-3-6-pro", "Dictated message, usually in English."))

    def test_cartesias_ink_preview_gets_a_hint_for_each_language_it_lists_and_ink_2_none(self):
        hinted = self.cartesia.socket_url("ink-preview", None, ("en", "he"))
        self.assertEqual(self.query(hinted), cartesia_query("ink-preview", ("en", "he")))
        self.assertIn("&language_hint=en&language_hint=he", hinted)
        self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, ("he", "en")))["language_hint"],
                         ["he", "en"])
        # ink-2 answers a hint with an error, so it is sent none
        self.assertEqual(self.query(self.cartesia.socket_url("ink-2", None, ("en", "he"))), cartesia_query("ink-2"))
        for saved in (None, "", "retired", "universal-3-6-pro", 5):
            with self.subTest(saved=saved):
                self.assertEqual(self.query(self.cartesia.socket_url(saved, None, ("en",))), cartesia_query("ink-2"))

    def test_cartesia_is_sent_only_codes_it_lists_at_most_six_and_none_makes_the_address_as_before(self):
        # a code off its list closes the connection, so an unlisted one is not sent
        self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, ("af", "en", "xx")))["language_hint"],
                         ["en"])
        for languages in ((), ("af",), ("ca", "gl", "nn")):
            with self.subTest(languages=languages):
                self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, languages)),
                                 cartesia_query("ink-preview"))
        self.assertEqual(self.query(self.cartesia.socket_url("ink-preview"))["model"], ["ink-preview"])
        self.assertNotIn("language_hint", self.cartesia.socket_url("ink-preview"))
        # a seventh hint closes the connection too
        seven = ("en", "fr", "de", "es", "it", "pt", "nl", "ja")
        self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, seven))["language_hint"],
                         list(seven[:6]))
        # every code on its list is taken
        for code in sorted(self.CARTESIA_HINTS):
            with self.subTest(code=code):
                self.assertEqual(self.query(self.cartesia.socket_url("ink-preview", None, (code,)))["language_hint"],
                                 [code])
        url = self.cartesia.socket_url("ink-preview", "tok", ("en",))
        self.assertTrue(url.endswith("&language_hint=en&access_token=tok"), url)

    def test_a_session_hands_its_provider_the_languages_only_when_the_device_said_some(self):
        notes = Notes()
        provider, plain = Hears(), StandIn()

        async def go():
            sessions = speech_to_text.Sessions(notes.note, notes.refused, most=6, idle=100, reap_every=0.1)
            ids = [sessions.start(provider, TOKEN_SOURCE, "m1", languages=("en", "he"))[0],
                   sessions.start(provider, TOKEN_SOURCE, "m2", languages=["he"])[0],          # a list is handed as a tuple
                   sessions.start(provider, TOKEN_SOURCE, "m3")[0],
                   sessions.start(provider, TOKEN_SOURCE, "m1", languages=())[0],
                   sessions.start(plain, TOKEN_SOURCE, "m2")[0]]     # a provider that takes none: as before
            await sessions.close_all()
            return ids
        ids = asyncio.run(asyncio.wait_for(go(), 20))
        self.assertTrue(all(ids))
        self.assertEqual(provider.languages, [("en", "he"), ("he",), None, None])
        self.assertEqual(len(plain.streams), 1)
        starts = [(box, fields.get("languages")) for _, kind, box, fields in notes.lines if kind == "speechstart"]
        self.assertEqual(starts, [("m1", ["en", "he"]), ("m2", ["he"]), ("m3", None), ("m1", None), ("m2", None)])


class Models(Helpers):
    """What the tests of a pick on the scratch board share."""

    def listen_once(self, fake):
        """A session that hears one piece and is released: the stand-in's record of its connection."""
        sid = self.start()
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.assertTrue(self.heard(PIECE, fake))
        self.end(sid, 1)
        return fake.sessions[-1]

    def pick(self, provider, model):
        return self.b.call("POST", "/speech/model", json.dumps({"provider": provider, "model": model}))


class ModelPick(Models, unittest.TestCase):
    """The model pick on the scratch board, with both stand-ins."""

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
        cls.b.start()

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        cls.b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.b.assembly.reset()
        self.b.assembly.key = ASSEMBLY_KEY
        for provider in ("cartesia", "assemblyai"):
            self.assertEqual(self.b.remove_key(provider), (200, {"ok": True}))
        # every test starts with each provider on its first model, as picked
        self.assertEqual(self.pick("cartesia", "ink-2"), (200, {"ok": True}))
        self.assertEqual(self.pick("assemblyai", "universal-3-6-pro"), (200, {"ok": True}))

    def heard(self, count, fake=None):
        return super().heard(count, fake or self.b.fake)

    def test_the_listing_gives_each_providers_models_and_the_one_picked(self):
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia"))
        self.assertEqual(self.pick("cartesia", "ink-preview"), (200, {"ok": True}))
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia", picks={"cartesia": "ink-preview"}))
        for value, _ in ASSEMBLY_MODELS:
            with self.subTest(model=value):
                self.assertEqual(self.pick("assemblyai", value), (200, {"ok": True}))
                self.assertEqual(self.b.call("GET", "/speech"),
                                 speech_answer("cartesia", picks={"cartesia": "ink-preview", "assemblyai": value}))

    def test_the_list_follows_the_provider_so_a_page_that_switches_provider_shows_the_other_list(self):
        self.b.add_key()
        self.b.add_key(ASSEMBLY_KEY, "assemblyai")
        self.assertEqual(self.b.use("cartesia"), (200, {"ok": True}))
        rows = {row["value"]: row for row in self.b.call("GET", "/speech")[1]["providers"]}
        self.assertEqual([m["value"] for m in rows["cartesia"]["models"]], ["ink-2", "ink-preview"])
        self.assertEqual([m["value"] for m in rows["assemblyai"]["models"]],
                         ["universal-3-6-pro", "assemblyai-stt-3-7-realtime-agent", "assemblyai-stt-3-7-realtime"])
        self.assertTrue(set(rows["cartesia"]["models"][0]) == {"value", "name"})

    def test_a_pick_is_kept_per_provider_with_no_key_is_no_secret_and_leaves_speech_to_text_as_it_was(self):
        self.assertEqual(self.pick("assemblyai", "assemblyai-stt-3-7-realtime-agent"), (200, {"ok": True}))
        path = self.b.board.data / "settings.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(self.b.settings()["speech"],
                         {"provider": "", "keys": {}, "refused": {},
                          "models": {"cartesia": "ink-2", "assemblyai": "assemblyai-stt-3-7-realtime-agent"}})
        # no key kept, so speech to text is not on, and nothing starts
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        self.assertNotIn("speech", self.b.call("GET", "/m/state")[1])
        self.assertEqual(self.b.call("POST", "/speech/start?box=m1"), (409, {"kind": "no-key"}))
        status, said = self.b.call("GET", "/speech")
        self.assertEqual((status, said["provider"]), (200, "cartesia"))
        self.assertEqual([(row["value"], row["key"], row["model"]) for row in said["providers"]],
                         [("cartesia", False, "ink-2"), ("assemblyai", False, "assemblyai-stt-3-7-realtime-agent")])
        # the keys added after it, and removed, leave it where it is
        self.b.add_key(ASSEMBLY_KEY, "assemblyai")
        self.assertEqual(self.b.settings()["speech"]["models"]["assemblyai"], "assemblyai-stt-3-7-realtime-agent")
        self.assertEqual(self.b.remove_key("assemblyai"), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["models"]["assemblyai"], "assemblyai-stt-3-7-realtime-agent")
        self.assertEqual(self.b.call("GET", "/speech")[1]["providers"][1]["model"], "assemblyai-stt-3-7-realtime-agent")
        # the log names the change and the model, and a pick already made logs nothing more
        line = self.b.lines("speechkey")[-1]
        self.assertEqual((line["provider"], line["change"]), ("assemblyai", "removed"))
        lines = [l for l in self.b.lines("speechkey") if l["change"] == "model"]
        self.assertEqual((lines[-1]["provider"], lines[-1]["model"]), ("assemblyai", "assemblyai-stt-3-7-realtime-agent"))
        before = len(self.b.lines("speechkey"))
        self.assertEqual(self.pick("assemblyai", "assemblyai-stt-3-7-realtime-agent"), (200, {"ok": True}))
        self.assertEqual(len(self.b.lines("speechkey")), before)

    def test_a_pick_the_list_lacks_an_unknown_provider_and_any_other_body_are_refused_and_save_nothing(self):
        before = self.b.settings()
        bodies = (b"", b"not json", b"[]", b"null", json.dumps({"provider": "cartesia"}).encode(),
                  json.dumps({"model": "ink-2"}).encode(),
                  json.dumps({"provider": "cartesia", "model": "ink-preview", "key": "x"}).encode(),
                  json.dumps({"provider": "nobody", "model": "ink-2"}).encode(),
                  json.dumps({"provider": 5, "model": "ink-2"}).encode(),
                  json.dumps({"provider": None, "model": "ink-2"}).encode(),
                  json.dumps({"provider": "cartesia", "model": 5}).encode(),
                  json.dumps({"provider": "cartesia", "model": None}).encode(),
                  json.dumps({"provider": "cartesia", "model": ""}).encode(),
                  json.dumps({"provider": "cartesia", "model": "INK-2"}).encode(),
                  json.dumps({"provider": "cartesia", "model": "universal-3-6-pro"}).encode(),     # the other's
                  json.dumps({"provider": "assemblyai", "model": "ink-preview"}).encode(),
                  json.dumps({"provider": "cartesia", "model": "ink-whisper"}).encode(),           # left out
                  json.dumps({"provider": "assemblyai", "model": "universal-streaming-english"}).encode())
        for body in bodies:
            with self.subTest(body=body):
                self.assertEqual(self.b.call("POST", "/speech/model", body)[0], 400)
        self.assertEqual(self.b.call("POST", "/speech/model", b"x" * 4097), (413, {"error": "body too large"}))
        self.assertEqual(self.b.settings(), before)
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia"))

    def test_the_picked_model_reaches_cartesias_connection_address(self):
        self.b.add_key()
        for value, _ in CARTESIA_MODELS:
            with self.subTest(model=value):
                self.assertEqual(self.pick("cartesia", value), (200, {"ok": True}))
                record = self.listen_once(self.b.fake)
                self.assertTrue(record["token_ok"])
                self.assertFalse(record["key_header"])
                self.assertEqual(record["query"], cartesia_query(value))
                self.assertEqual(self.b.lines("speechstart")[-1]["model"], value)
        self.assertEqual(self.b.assembly.sessions, [])

    def test_the_picked_model_reaches_assemblyais_connection_address_for_each_of_its_three(self):
        self.b.add_key(ASSEMBLY_KEY, "assemblyai")
        for value, _ in ASSEMBLY_MODELS:
            with self.subTest(model=value):
                self.assertEqual(self.pick("assemblyai", value), (200, {"ok": True}))
                record = self.listen_once(self.b.assembly)
                self.assertTrue(record["token_ok"])
                self.assertFalse(record["key_header"])
                self.assertEqual(record["query"], assembly_query(value))
                self.assertEqual(self.b.lines("speechstart")[-1]["model"], value)
        self.assertEqual(self.b.fake.sessions, [])

    def test_one_providers_pick_never_reaches_the_other(self):
        self.b.add_key()
        self.b.add_key(ASSEMBLY_KEY, "assemblyai")
        self.pick("cartesia", "ink-preview")
        self.pick("assemblyai", "assemblyai-stt-3-7-realtime")
        self.assertEqual(self.b.use("cartesia"), (200, {"ok": True}))
        self.assertEqual(self.listen_once(self.b.fake)["query"], cartesia_query("ink-preview"))
        self.assertEqual(self.b.assembly.sessions, [])
        self.assertEqual(self.b.use("assemblyai"), (200, {"ok": True}))
        self.assertEqual(self.listen_once(self.b.assembly)["query"], assembly_query("assemblyai-stt-3-7-realtime"))
        # a pick for the one not in use changes the one in use for nothing
        self.pick("cartesia", "ink-2")
        self.assertEqual(self.listen_once(self.b.assembly)["query"], assembly_query("assemblyai-stt-3-7-realtime"))
        self.assertEqual(len(self.b.fake.sessions), 1)
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia", "assemblyai"])
        self.assertEqual(self.b.settings()["speech"]["keys"], {})

    def test_a_session_already_open_goes_on_with_the_model_it_began_with(self):
        self.b.add_key()
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.assertTrue(self.heard(PIECE))
        self.assertEqual(self.pick("cartesia", "ink-preview"), (200, {"ok": True}))
        self.assertEqual(self.piece(sid, 1, tone(1))[0], 200)
        self.end(sid, 2)
        self.assertEqual([s["query"]["model"] for s in self.b.fake.sessions], [["ink-2"]])
        self.assertEqual(self.listen_once(self.b.fake)["query"], cartesia_query("ink-preview"))

    def test_the_phones_signed_in_door_lists_and_saves_a_pick_and_the_door_without_a_sign_in_does_not(self):
        cookie = self.b.sign_in_the_phone()
        status, said = self.b.phone("GET", "/speech", cookie=cookie)
        self.assertEqual((status, [m["value"] for m in said["providers"][0]["models"]]), (200, ["ink-2", "ink-preview"]))
        body = json.dumps({"provider": "cartesia", "model": "ink-preview"})
        self.assertEqual(self.b.phone("POST", "/speech/model", body, cookie=cookie), (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["models"]["cartesia"], "ink-preview")
        self.assertEqual(self.b.phone("GET", "/speech", cookie=cookie)[1]["providers"][0]["model"], "ink-preview")
        before = self.b.settings()
        status, _ = self.b.phone("POST", "/speech/model", json.dumps({"provider": "cartesia", "model": "ink-2"}))
        self.assertEqual(status, 401)
        self.assertEqual(self.b.settings(), before)

    def test_a_page_on_this_mac_names_its_own_origin_to_pick_a_model(self):
        body = json.dumps({"provider": "cartesia", "model": "ink-preview"})
        self.assertEqual(self.b.call("POST", "/speech/model", body, headers={"Sec-Fetch-Site": "same-origin"}),
                         (403, {"error": "origin refused"}))
        other = {"Origin": "http://127.0.0.1:9", "Sec-Fetch-Site": "same-site"}
        self.assertEqual(self.b.call("POST", "/speech/model", body, headers=other)[0], 403)
        self.assertEqual(self.b.settings()["speech"]["models"]["cartesia"], "ink-2")


class OlderFiles(Models, unittest.TestCase):
    """A board started on a settings.json that is already written: one an older release wrote (a key and
    no model), and one naming a model its provider no longer lists. The file is written before the board starts."""

    def board(self, speech, held=None):
        """held: what the stand-in app holds, {provider: key}, from before the board's file was written."""
        b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE}, app=False)
        self.path = b.board.data / "settings.json"
        self.path.write_text(json.dumps({"rev": 3, "values": {}, "spotify": {}, "speech": speech}, indent=1))
        self.path.chmod(0o600)
        for provider, key in (held or {}).items():
            b.minter.hold(provider, key)
        b.start()
        b.open_the_line()
        self.b = b
        self.addCleanup(self.finish, b)
        return b

    def finish(self, b):
        said = b.stop()
        log = b.log()
        b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"

    def test_an_older_install_with_a_cartesia_key_and_no_model_saved_listens_on_the_first_model(self):
        b = self.board({"provider": "cartesia", "keys": {"cartesia": KEY}, "refused": {}}, {"cartesia": KEY})
        self.assertEqual(b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia",)))
        self.assertEqual(b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})
        self.assertEqual(self.listen_once(b.fake)["query"], cartesia_query("ink-2"))
        self.assertNotIn("models", b.settings()["speech"])      # nothing added to the file for a model

    def test_an_older_install_with_an_assemblyai_key_and_no_model_saved_listens_on_the_first_model(self):
        b = self.board({"provider": "assemblyai", "keys": {"assemblyai": ASSEMBLY_KEY}, "refused": {}},
                       {"assemblyai": ASSEMBLY_KEY})
        self.assertEqual(b.call("GET", "/speech"), speech_answer("assemblyai", keys=("assemblyai",)))
        self.assertEqual(self.listen_once(b.assembly)["query"], assembly_query("universal-3-6-pro"))
        self.assertNotIn("models", b.settings()["speech"])

    def test_a_saved_model_its_provider_no_longer_lists_reads_as_the_first_and_connects_with_it(self):
        b = self.board({"provider": "cartesia", "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY}, "refused": {},
                        "models": {"cartesia": "ink-retired", "assemblyai": "universal-retired"}},
                       {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia", "assemblyai")))
        self.assertEqual(self.listen_once(b.fake)["query"], cartesia_query("ink-2"))
        self.assertEqual(b.use("assemblyai"), (200, {"ok": True}))
        self.assertEqual(self.listen_once(b.assembly)["query"], assembly_query("universal-3-6-pro"))
        # the retired values are still in the file, and a pick made now replaces only its own provider's
        self.assertEqual(b.settings()["speech"]["models"], {"cartesia": "ink-retired", "assemblyai": "universal-retired"})
        self.assertEqual(self.pick("assemblyai", "assemblyai-stt-3-7-realtime"), (200, {"ok": True}))
        self.assertEqual(b.settings()["speech"]["models"],
                         {"cartesia": "ink-retired", "assemblyai": "assemblyai-stt-3-7-realtime"})
        self.assertEqual(b.call("GET", "/speech")[1]["providers"][0]["model"], "ink-2")


class LanguageHints(Models, unittest.TestCase):
    """The device's languages on the scratch board, with both stand-ins: a start that carries an Accept-Language
    (the one every browser and the app send by themselves) reaches the provider as a hint, a page on this Mac and
    the phone's door alike, and a person may still dictate in any other language."""

    HE_EN = "en-US,en;q=0.9,he;q=0.8"
    PROMPT = "Dictated message, usually in English or Hebrew."

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
        cls.b.start()
        cls.cookie = cls.b.sign_in_the_phone()

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        cls.b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"
        assert "\u05e9\u05dc\u05d5\u05dd" not in log, "the board wrote what was heard to its log"

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.b.assembly.reset()
        self.b.assembly.key = ASSEMBLY_KEY
        for provider in ("cartesia", "assemblyai"):
            self.assertEqual(self.b.remove_key(provider), (200, {"ok": True}))
        self.assertEqual(self.pick("cartesia", "ink-2"), (200, {"ok": True}))
        self.assertEqual(self.pick("assemblyai", "universal-3-6-pro"), (200, {"ok": True}))

    def heard(self, count, fake=None):
        return super().heard(count, fake or self.b.fake)

    def begin(self, languages=None, phone=False, box="m1", expect=200):
        """A start as a page sends it: on this Mac, or through the phone's door, with the Accept-Language the
        device says (None: the request says none). The answer's body, its session when it is 200."""
        port = self.b.board.port + (1 if phone else 0)
        if phone:
            base = f"http://127.0.0.1:{port}"
            headers = {"Origin": base, "Sec-Fetch-Site": "same-origin", "Cookie": self.cookie}
        else:
            headers = dict(self.b.page)
        if languages is not None:
            headers["Accept-Language"] = languages
        status, said = self.b.call("POST", f"/speech/start?box={box}", headers=headers, port=port)
        self.assertEqual(status, expect, said)
        return said

    def listen_in(self, fake, languages=None, phone=False):
        """A session that hears one piece and is released, started as a device with those languages starts it:
        the stand-in's record of its connection."""
        sid = self.begin(languages, phone)["session"]
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.assertTrue(self.heard(PIECE, fake))
        self.end(sid, 1)
        return fake.sessions[-1]

    def hold(self, provider):
        """The provider's key held and the provider in use."""
        key = KEY if provider == "cartesia" else ASSEMBLY_KEY
        self.assertEqual(self.b.add_key(key, provider), (200, {"ok": True}))
        self.assertEqual(self.b.use(provider), (200, {"ok": True}))

    # -- AssemblyAI ----------------------------------------------------------------

    def test_assemblyai_is_told_the_devices_languages_in_its_prompt_for_each_model_on_both_doors(self):
        self.hold("assemblyai")
        for value, _ in ASSEMBLY_MODELS:
            self.assertEqual(self.pick("assemblyai", value), (200, {"ok": True}))
            for phone in (False, True):
                with self.subTest(model=value, phone=phone):
                    record = self.listen_in(self.b.assembly, self.HE_EN, phone)
                    self.assertTrue(record["token_ok"])
                    self.assertFalse(record["key_header"])
                    self.assertEqual(record["query"], assembly_query(value, self.PROMPT))
                    line = self.b.lines("speechstart")[-1]
                    self.assertEqual((line["provider"], line["model"], line["languages"]),
                                     ("assemblyai", value, ["en", "he"]))
        self.assertEqual(self.b.fake.sessions, [])
        self.assertEqual(self.b.holders(), [])

    def test_a_device_that_names_no_language_the_provider_hears_connects_as_it_always_did(self):
        self.hold("assemblyai")
        # Thai is a language AssemblyAI does not hear, so a device set to it is named in the log and not sent
        for languages, logged in ((None, None), ("", None), ("*", None), ("en;q=0", None), ("123", None),
                                  ("th-TH", ["th"])):
            for phone in (False, True):
                with self.subTest(languages=languages, phone=phone):
                    record = self.listen_in(self.b.assembly, languages, phone)
                    self.assertEqual(record["query"], assembly_query("universal-3-6-pro"))
                    self.assertEqual(self.b.lines("speechstart")[-1].get("languages"), logged)

    def test_a_start_is_answered_the_same_with_the_header_or_without(self):
        self.hold("assemblyai")
        plain = self.begin()
        hinted = self.begin(self.HE_EN, box="m2")
        self.assertEqual(set(plain), set(hinted))
        for said in (plain, hinted):
            self.assertRegex(said["session"], r"^[0-9a-f]{32}$")
            self.end(said["session"], 0)

    def test_a_device_set_to_english_still_gets_a_hebrew_phrase_as_it_was_spoken(self):
        # the hint is a bias and no limit: nothing here makes the board or the provider turn a language into
        # the device's, and the prompt is not AssemblyAI's language_codes, which can
        self.hold("assemblyai")
        said = "\u05e9\u05dc\u05d5\u05dd, \u05d6\u05d4 \u05de\u05d1\u05d7\u05df."
        self.b.assembly.on_force = [{"type": "Turn", "turn_order": 0, "end_of_turn": True, "turn_is_formatted": True,
                                     "end_of_turn_confidence": 0.9, "transcript": said, "words": []}]
        sid = self.begin("en-US,en;q=0.9")["session"]
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.assertTrue(self.heard(PIECE, self.b.assembly))
        status, answer = self.end(sid, 1)
        self.assertEqual(status, 200)
        self.assertEqual([(e["kind"], e["text"]) for e in answer["events"]], [("final", said)])
        record = self.b.assembly.sessions[-1]
        self.assertEqual(record["query"], assembly_query("universal-3-6-pro", "Dictated message, usually in English."))
        for option in ("language_codes", "language_detection", "language"):
            self.assertNotIn(option, record["query"])

    def test_a_header_of_junk_costs_the_start_nothing(self):
        self.hold("assemblyai")
        record = self.listen_in(self.b.assembly, "en, ;;;, q=1, \xe9\xe8, " + "x" * 600)
        self.assertEqual(record["query"], assembly_query("universal-3-6-pro", "Dictated message, usually in English."))
        self.assertEqual(self.listen_in(self.b.assembly, ";" * 500)["query"], assembly_query("universal-3-6-pro"))

    def test_a_hong_kong_device_is_told_cantonese_and_not_mandarin_on_both_doors(self):
        # Chrome and the app send the base Chinese after the regional one (zh-HK,zh;q=0.9)
        self.hold("assemblyai")
        for value, _ in ASSEMBLY_MODELS:
            self.assertEqual(self.pick("assemblyai", value), (200, {"ok": True}))
            for header, prompt, logged in (("zh-HK,zh;q=0.9,en-US;q=0.8,en;q=0.7",
                                            "Dictated message, usually in Cantonese or English.", ["yue", "en"]),
                                           ("zh-Hant-MO", "Dictated message, usually in Cantonese.", ["yue"])):
                for phone in (False, True):
                    with self.subTest(model=value, header=header, phone=phone):
                        record = self.listen_in(self.b.assembly, header, phone)
                        self.assertEqual(record["query"], assembly_query(value, prompt))
                        self.assertNotIn("Mandarin", record["query"]["prompt"][0])
                        self.assertEqual(self.b.lines("speechstart")[-1]["languages"], logged)

    def test_a_mainland_or_taiwan_device_is_still_told_mandarin(self):
        self.hold("assemblyai")
        for header in ("zh-CN,zh;q=0.9", "zh-TW,zh;q=0.9,en;q=0.8"):
            with self.subTest(header=header):
                record = self.listen_in(self.b.assembly, header)
                self.assertIn("Mandarin", record["query"]["prompt"][0])
                self.assertNotIn("Cantonese", record["query"]["prompt"][0])

    # -- Cartesia ------------------------------------------------------------------

    def test_ink_preview_is_hinted_the_devices_languages_on_both_doors_and_ink_2_none(self):
        self.hold("cartesia")
        for phone in (False, True):
            with self.subTest(phone=phone, model="ink-preview"):
                self.assertEqual(self.pick("cartesia", "ink-preview"), (200, {"ok": True}))
                record = self.listen_in(self.b.fake, self.HE_EN, phone)
                self.assertTrue(record["token_ok"])
                self.assertFalse(record["key_header"])
                self.assertFalse(record["hint_refused"])
                self.assertEqual(record["query"], cartesia_query("ink-preview", ("en", "he")))
                self.assertEqual(self.b.lines("speechstart")[-1]["languages"], ["en", "he"])
            with self.subTest(phone=phone, model="ink-2"):
                self.assertEqual(self.pick("cartesia", "ink-2"), (200, {"ok": True}))
                record = self.listen_in(self.b.fake, self.HE_EN, phone)
                self.assertFalse(record["hint_refused"])      # ink-2 answers a hint with an error
                self.assertEqual(record["query"], cartesia_query("ink-2"))
        self.assertEqual(self.b.assembly.sessions, [])
        self.assertEqual(self.b.holders(), [])

    def test_ink_preview_is_hinted_cantonese_for_a_hong_kong_device_and_ink_2_none(self):
        self.hold("cartesia")
        for phone in (False, True):
            for header, hints in (("zh-HK,zh;q=0.9,en-US;q=0.8,en;q=0.7", ("yue", "en")), ("zh-MO", ("yue",)),
                                  ("zh-CN,zh;q=0.9", ("zh",))):
                with self.subTest(phone=phone, header=header, model="ink-preview"):
                    self.assertEqual(self.pick("cartesia", "ink-preview"), (200, {"ok": True}))
                    record = self.listen_in(self.b.fake, header, phone)
                    self.assertFalse(record["hint_refused"])
                    self.assertEqual(record["query"], cartesia_query("ink-preview", hints))
            with self.subTest(phone=phone, model="ink-2"):
                self.assertEqual(self.pick("cartesia", "ink-2"), (200, {"ok": True}))
                record = self.listen_in(self.b.fake, "zh-HK,zh;q=0.9", phone)
                self.assertFalse(record["hint_refused"])
                self.assertEqual(record["query"], cartesia_query("ink-2"))

    def test_ink_preview_is_sent_only_what_it_lists_at_most_six_and_none_as_before(self):
        self.hold("cartesia")
        self.assertEqual(self.pick("cartesia", "ink-preview"), (200, {"ok": True}))
        cases = (("af-ZA,en;q=0.5,gl;q=0.4", ("en",)),                          # Afrikaans and Galician are not on its list
                 ("en,fr,de,es,it,pt,nl,ja,ko,zh", ("en", "fr", "de", "es", "it", "pt")),
                 ("iw-IL", ("he",)),
                 ("fil", ("tl",)),
                 ("af", ()), ("ca", ()), ("", ()), ("*", ()))
        for languages, hints in cases:
            with self.subTest(languages=languages):
                record = self.listen_in(self.b.fake, languages)
                self.assertFalse(record["hint_refused"])
                self.assertEqual(record["query"], cartesia_query("ink-preview", hints))
        record = self.listen_in(self.b.fake, None)
        self.assertEqual(record["query"], cartesia_query("ink-preview"))


class StandInsTakeLanguages(unittest.TestCase):
    """The stand-ins the language tests are judged by, tried with queries of their own, so each takes what its
    provider documents and refuses the rest: AssemblyAI an optional prompt of up to 1750 characters and no
    language_codes, Cartesia a language_hint per language on ink-preview only, up to 6, each on its list."""

    @classmethod
    def setUpClass(cls):
        cls.cartesia = FakeCartesia(KEY)
        cls.cartesia.start()
        cls.assembly = FakeAssemblyAI(ASSEMBLY_KEY)
        cls.assembly.start()
        for fake in (cls.cartesia, cls.assembly):
            fake.minted["a-token-made-here"] = {"made": time.monotonic(), "life": 600}

    @classmethod
    def tearDownClass(cls):
        cls.cartesia.stop()
        cls.assembly.stop()

    @staticmethod
    def said(url):
        """What the stand-in sends in the half second after a connection is made to url, parsed."""
        async def go():
            connection = await ws_client.connect(url, (), timeout=10)
            got = []
            try:
                while True:
                    message = await asyncio.wait_for(connection.recv(), 0.5)
                    if message is None:
                        break
                    got.append(json.loads(message))
            except asyncio.TimeoutError:
                pass
            finally:
                await connection.close()
            return got
        return asyncio.run(go())

    def cartesia_says(self, model, *hints):
        query = urllib.parse.urlencode([("model", model), ("encoding", "pcm_s16le"), ("sample_rate", "16000"),
                                        ("cartesia_version", "2026-08-14"), ("turn_end_timeout_ms", "2000"),
                                        *[("language_hint", hint) for hint in hints],
                                        ("access_token", "a-token-made-here")])
        got = self.said(f"ws://127.0.0.1:{self.cartesia.port}/stt/turns/websocket?{query}")
        return [message["type"] for message in got], self.cartesia.sessions[-1]["hint_refused"]

    def assembly_says(self, *extra, model="assemblyai-stt-3-7-realtime"):
        query = urllib.parse.urlencode([("speech_model", model), ("encoding", "pcm_s16le"), ("sample_rate", "16000"),
                                        *extra, ("token", "a-token-made-here")])
        return [message["type"] for message in self.said(f"ws://127.0.0.1:{self.assembly.port}/v3/ws?{query}")]

    def test_cartesia_takes_hints_on_ink_preview_only_up_to_six_each_on_its_list(self):
        self.assertEqual(self.cartesia_says("ink-preview"), (["connected"], False))
        self.assertEqual(self.cartesia_says("ink-2"), (["connected"], False))
        self.assertEqual(self.cartesia_says("ink-preview", "en", "he"), (["connected"], False))
        self.assertEqual(self.cartesia_says("ink-preview", "en", "fr", "de", "es", "it", "pt"), (["connected"], False))
        # as Cartesia answers a hint it does not take: an error event, and the connection closes
        for model, hints in (("ink-2", ("en",)), ("ink-preview", ("af",)), ("ink-preview", ("en", "xx")),
                             ("ink-preview", ("en", "fr", "de", "es", "it", "pt", "nl")),
                             ("ink-preview", ("pt-BR",)), ("ink-preview", ("EN",))):
            with self.subTest(model=model, hints=hints):
                self.assertEqual(self.cartesia_says(model, *hints), (["connected", "error"], True))
        self.assertEqual(set(fake_cartesia.HINT_LANGUAGES), DeviceLanguages.CARTESIA_HINTS)
        self.assertEqual(fake_cartesia.HINT_MODELS, ("ink-preview",))
        self.assertEqual(fake_cartesia.HINT_MOST, 6)

    def test_cartesia_still_refuses_a_query_that_is_not_its_own(self):
        url = (f"ws://127.0.0.1:{self.cartesia.port}/stt/turns/websocket?model=ink-preview&encoding=pcm_s16le"
               "&sample_rate=16000&cartesia_version=2026-08-14&turn_end_timeout_ms=2000&language=en"
               "&access_token=a-token-made-here")
        with self.assertRaises(ws_client.Refused) as refused:
            self.said(url)
        self.assertEqual(refused.exception.status, 400)

    def test_assemblyai_takes_an_optional_prompt_of_up_to_1750_characters_and_no_language_codes(self):
        self.assertEqual(self.assembly_says(), ["Begin"])
        self.assertEqual(self.assembly_says(("prompt", "Dictated message, usually in English or Hebrew.")), ["Begin"])
        self.assertEqual(self.assembly_says(("prompt", "x" * 1750)), ["Begin"])
        for extra in ((("prompt", "x" * 1751),), (("prompt", "a"), ("prompt", "b")),
                      (("language_codes", '["en"]'),), (("language_detection", "true"),),
                      (("prompt", "Dictated message, usually in English."), ("language_codes", '["en"]'))):
            with self.subTest(extra=extra):
                self.assertEqual(self.assembly_says(*extra), ["Begin", "Error"])
        for model, _ in ASSEMBLY_MODELS:
            with self.subTest(model=model):
                self.assertEqual(self.assembly_says(("prompt", "Dictated message, usually in English."), model=model),
                                 ["Begin"])


class TheLine(Helpers, unittest.TestCase):
    """The line to the app: a token for each session, the waits, adding and removing keys through it, and what the
    board writes of what the app holds. The stand-in app (fixtures/fake_minter.py) is on the other end."""

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE, "FACILITATOR_SPEECH_NO_APP_WAIT": "2",
                       "FACILITATOR_SPEECH_ANSWER_WAIT": "2"})
        cls.b.start()

    @classmethod
    def tearDownClass(cls):
        said = cls.b.stop()
        log = cls.b.log()
        holders = cls.b.holders()
        cls.b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"
        assert holders == [], holders

    def setUp(self):
        self.b.fake.reset()
        self.b.fake.key = KEY
        self.b.assembly.reset()
        self.b.assembly.key = ASSEMBLY_KEY
        self.b.minter.fail.clear()
        self.b.minter.silent.clear()
        self.b.minter.bad_token = False
        self.b.minter.seen.clear()
        self.b.minter.come_back()
        self.assertTrue(self.b.minter.connected.wait(15))
        for provider in ("cartesia", "assemblyai"):
            self.assertEqual(self.b.remove_key(provider), (200, {"ok": True}))
        self.b.minter.seen.clear()

    def away(self):
        """The stand-in app goes away, and the board has seen its line close."""
        self.b.minter.go_away()
        self.assertTrue(until(lambda: self.b.call("POST", "/speech/key", json.dumps(
            {"provider": "cartesia", "key": "x"}))[0] == 409, 10))

    def test_each_session_gets_a_token_of_its_own_made_for_60_seconds_and_two_at_once_get_two(self):
        self.b.add_key()
        self.assertEqual([m["life"] for m in self.b.fake.minted.values()], [10])        # the key's own check
        first, second = self.start("m1"), self.start("m2")
        self.piece(first, 0, tone(0))
        self.piece(second, 0, tone(1))
        self.assertTrue(until(lambda: len(self.b.fake.sessions) == 2 and all(
            len(s["audio"]) == PIECE for s in self.b.fake.sessions), 10))
        self.assertEqual(sorted(m["life"] for m in self.b.fake.minted.values()), [10, 60, 60])
        self.assertEqual([seen for seen in self.b.minter.seen if seen["op"] == "token"],
                         [{"op": "token", "provider": "cartesia"}] * 2)
        self.assertTrue(all(s["token_ok"] and not s["key_header"] for s in self.b.fake.sessions))
        self.end(first, 1)
        self.end(second, 1)
        third = self.start("m3")        # and a session after them has one more
        self.piece(third, 0, tone(2))
        self.assertTrue(until(lambda: len(self.b.fake.sessions) == 3 and len(self.b.fake.sessions[-1]["audio"]), 10))
        self.assertEqual(sorted(m["life"] for m in self.b.fake.minted.values()), [10, 60, 60, 60])
        self.end(third, 1)

    def test_a_session_for_assemblyai_gets_its_token_the_same_way(self):
        self.b.add_key(ASSEMBLY_KEY, "assemblyai")
        sid = self.start()
        self.piece(sid, 0, tone(0))
        self.assertTrue(self.heard(PIECE, self.b.assembly))
        self.assertEqual(sorted(m["life"] for m in self.b.assembly.minted.values()), [10, 60])
        self.assertEqual(self.b.minter.seen[-1], {"op": "token", "provider": "assemblyai"})
        self.end(sid, 1)

    def test_each_token_request_failure_is_answered_as_its_kind(self):
        self.b.add_key()
        cases = [((401, None), "refused"), ((403, None), "refused"), ((402, None), "no-credit"),
                 ((400, "quota_exceeded"), "no-credit"), ((500, None), "unreachable"), ((503, None), "unreachable"),
                 ((400, None), "failed"), ((404, None), "failed")]
        for answer, kind in cases:
            with self.subTest(answer=answer):
                self.b.fake.check_answer = answer
                sid = self.start()
                _, error, _ = self.listen(sid, 0, lambda events, error: error)
                self.assertEqual(error, kind)
                line = self.b.lines("speechfail")[-1]
                self.assertEqual((line["result"], line["step"]), (kind, "token"))
        self.b.fake.check_answer = None
        self.b.fake.down()
        try:
            sid = self.start()
            _, error, _ = self.listen(sid, 0, lambda events, error: error)
        finally:
            self.b.fake.up()
        self.assertEqual(error, "unreachable")
        self.assertEqual(self.b.fake.sessions, [])          # no socket was opened for any of them
        # and a failure the app itself answers with
        for kind in ("no-credit", "unreachable", "failed"):
            with self.subTest(app=kind):
                self.b.minter.fail["token"] = kind
                sid = self.start()
                self.assertEqual(self.listen(sid, 0, lambda events, error: error)[1], kind)

    def test_a_token_refused_marks_the_key_and_no_other_failure_does(self):
        self.b.add_key()
        self.b.fake.check_answer = (503, None)
        sid = self.start()
        self.listen(sid, 0, lambda events, error: error)
        time.sleep(0.3)
        self.assertEqual(self.b.settings()["speech"]["refused"], {})
        self.b.fake.check_answer = (403, None)
        sid = self.start()
        self.listen(sid, 0, lambda events, error: error)
        self.assertTrue(until(lambda: self.b.settings()["speech"]["refused"], 5))
        self.assertEqual(self.b.call("GET", "/speech"), speech_answer("cartesia", keys=("cartesia",),
                                                                      refused=("cartesia",)))
        self.assertEqual(self.b.minter.held(), {"cartesia": "refused"})

    def test_a_session_started_with_no_app_waits_the_wait_and_fails_as_no_app(self):
        self.b.add_key()
        self.away()
        began = time.monotonic()
        sid = self.start()
        _, error, _ = self.listen(sid, 0, lambda events, error: error, seconds=15)
        self.assertEqual(error, "no-app")
        self.assertGreaterEqual(time.monotonic() - began, 1.8)
        self.assertLess(time.monotonic() - began, 8)
        line = self.b.lines("speechfail")[-1]
        self.assertEqual((line["result"], line["step"]), ("no-app", "token"))
        self.assertEqual(self.b.fake.sessions, [])
        self.assertEqual(self.b.settings()["speech"]["refused"], {})        # no app is nobody's refusal

    def test_a_session_started_while_the_app_restarts_is_saved_by_a_line_that_opens_within_the_wait(self):
        self.b.add_key()
        self.away()
        sid = self.start()
        timer = threading.Timer(0.7, self.b.minter.come_back)
        timer.start()
        self.addCleanup(timer.cancel)
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.assertTrue(self.heard(PIECE))
        self.assertTrue(self.b.fake.sessions[-1]["token_ok"])
        events, error, _ = self.listen(sid, 1, lambda got, error: False, seconds=0.5)
        self.assertIsNone(error)
        self.end(sid, 5)

    def test_an_app_that_does_not_answer_in_time_is_no_app(self):
        self.b.add_key()
        self.b.minter.silent["token"] = True
        sid = self.start()
        _, error, _ = self.listen(sid, 0, lambda events, error: error, seconds=15)
        self.assertEqual(error, "no-app")
        self.assertEqual(self.b.fake.sessions, [])

    def test_a_line_that_closes_under_a_token_request_has_it_asked_again_on_the_next_line(self):
        self.b.add_key()
        self.b.minter.silent["token"] = True
        sid = self.start()
        self.assertTrue(until(lambda: any(seen["op"] == "token" for seen in self.b.minter.seen), 10))
        self.b.minter.silent["token"] = False
        self.b.minter.go_away()
        time.sleep(0.3)
        self.b.minter.come_back()
        self.assertEqual(self.piece(sid, 0, tone(0))[0], 200)
        self.assertTrue(self.heard(PIECE))
        self.assertEqual([seen["op"] for seen in self.b.minter.seen].count("token"), 2)
        self.end(sid, 1)

    def test_adding_a_key_with_no_app_says_so_and_keeps_nothing(self):
        self.away()
        self.assertEqual(self.b.add_key(), (409, {"kind": "no-app"}))
        self.assertNotIn("speech", self.b.settings())
        self.assertEqual(self.b.minter.keys, {})
        self.assertEqual(self.b.lines("speechkey")[-1]["result"], "no-app")
        self.assertEqual(self.b.holders(), [])
        self.b.minter.come_back()
        self.assertTrue(self.b.minter.connected.wait(10))
        self.assertEqual(self.b.add_key(), (200, {"ok": True}))     # the app back, the same key goes in

    def test_removing_a_key_the_app_holds_with_no_app_changes_nothing_and_works_when_it_is_back(self):
        self.b.add_key()
        self.away()
        self.assertEqual(self.b.remove_key(), (409, {"kind": "no-app"}))
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia"])
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})
        self.b.minter.come_back()
        self.assertTrue(self.b.minter.connected.wait(10))
        self.assertEqual(self.b.remove_key(), (200, {"ok": True}))
        self.assertEqual(self.b.minter.keys, {})
        self.assertNotIn("speech", self.b.settings())

    def test_a_removal_the_app_fails_keeps_the_key_held(self):
        self.b.add_key()
        self.b.minter.fail["remove"] = "failed"
        self.assertEqual(self.b.remove_key(), (502, {"kind": "failed"}))
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia"])
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})

    def test_what_the_app_holds_is_told_to_the_board_when_its_line_opens_and_the_board_saves_it_with_no_key(self):
        self.b.minter.hold("assemblyai", ASSEMBLY_KEY)      # kept in an earlier run of the app
        self.b.minter.go_away()
        self.b.minter.come_back()
        self.assertTrue(until(lambda: self.b.call("GET", "/speech")[1]["providers"][1]["key"], 10))
        self.assertEqual(self.b.settings()["speech"], {"provider": "assemblyai", "keys": {}, "refused": {},
                                                       "held": ["assemblyai"]})
        self.assertEqual(self.b.call("GET", "/state")[1]["speech"], {"provider": "assemblyai"})
        # a key the app lost (it could not be unlocked) is no longer held, and Settings asks for it again
        self.b.minter.forget("assemblyai")
        self.b.minter.go_away()
        self.b.minter.come_back()
        self.assertTrue(until(lambda: not self.b.call("GET", "/speech")[1]["providers"][1]["key"], 10))
        self.assertNotIn("speech", self.b.settings())
        self.assertNotIn("speech", self.b.call("GET", "/state")[1])
        # one it holds refused is told so
        self.b.minter.hold("cartesia", KEY, refused=True)
        self.b.minter.go_away()
        self.b.minter.come_back()
        self.assertTrue(until(lambda: self.b.call("GET", "/speech")[1]["providers"][0]["refused"], 10))
        self.assertEqual(self.b.holders(), [])

    def test_the_apps_answers_and_reports_of_the_wrong_shape_are_refused(self):
        for body in (b"", b"not json", b"[]", b"5"):
            with self.subTest(body=body):
                self.assertEqual(self.b.call("POST", "/speech/answer", body)[0], 400)
        for rec in ({"id": "0" * 16, "token": "a-token"}, {"id": "0" * 16, "kind": "ok"}, {"id": "0" * 16, "kind": "nope"},
                    {"id": "x", "kind": "ok"}, {"id": "0" * 16}, {"id": "0" * 16, "token": 5},
                    {"id": "0" * 16, "token": "has a space"}, {"id": "0" * 16, "kind": "ok", "token": "t"}):
            with self.subTest(rec=rec):
                self.assertEqual(self.b.call("POST", "/speech/answer", json.dumps(rec)),
                                 (404, {"error": "no request waits for that"}))
        for body in (b"", b"[]", json.dumps({"keys": []}).encode(), json.dumps({"keys": {"cartesia": "maybe"}}).encode(),
                     json.dumps({"keys": {"Cartesia": "ok"}}).encode(), json.dumps({"keys": {}, "more": 1}).encode(),
                     json.dumps({"keys": {"a%d" % n: "ok" for n in range(17)}}).encode()):
            with self.subTest(body=body):
                self.assertEqual(self.b.call("POST", "/speech/held", body)[0], 400)
        self.assertNotIn("speech", self.b.settings())
        # a report with no line open is not taken
        self.away()
        self.assertEqual(self.b.call("POST", "/speech/held", json.dumps({"keys": {"cartesia": "ok"}})),
                         (409, {"error": "no line is open"}))
        self.assertNotIn("speech", self.b.settings())

    def test_a_report_names_only_the_providers_the_board_has(self):
        self.assertEqual(self.b.call("POST", "/speech/held", json.dumps({"keys": {"nobody": "ok", "cartesia": "ok"}})),
                         (200, {"ok": True}))
        self.assertEqual(self.b.settings()["speech"]["held"], ["cartesia"])


class TheMove(unittest.TestCase):
    """The keys an earlier board's settings file holds, handed to the app when its line first opens and taken out of
    every file only after the app has stored them: the file, its other copies in the board's folder, and the old
    folder a move into the app left behind, whose record keeps the 7-day check true. The settings file and its copies
    are planted before the board starts, as an update finds them."""

    COPY = {"rev": 2, "values": {}, "spotify": {}, "speech": {"provider": "cartesia", "refused": {},
                                                               "keys": {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY}}}

    def make(self, env=None, start_app=True, keys=None, plant_old=True):
        b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE, "FACILITATOR_SPEECH_NO_APP_WAIT": "2",
                   "FACILITATOR_SPEECH_ANSWER_WAIT": "5", **(env or {})}, app=False)
        self.b = b
        self.addCleanup(self.finish, b)
        data = b.board.data
        speech = {"provider": "cartesia", "refused": {}, "keys": keys or {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY}}
        file = {**self.COPY, "speech": speech}
        text = json.dumps(file, indent=1)
        (data / "settings.json").write_text(text)
        os.chmod(data / "settings.json", 0o600)
        (data / "settings.json.bad-20261101T010101").write_text(text)
        # a copy that is not whole JSON still holds the key as text
        (data / "settings.json.bad-20261102T020202").write_text(text[:text.index(ASSEMBLY_KEY) + 10])
        for where in ("backups/before-a", "backups/before-a/checkout"):
            (data / where).mkdir(parents=True, exist_ok=True)
            (data / where / "settings.json").write_text(text)
        (data / "backups" / "before-a" / "note.txt").write_text("nothing secret here")
        self.old = b.root / "old"
        if plant_old:
            self.plant_old(text)
        if start_app:
            b.minter.start()
        b.start()
        if start_app:
            assert b.minter.connected.wait(15)
        return b

    def plant_old(self, text):
        """The old folder, as a move into the app left it: its data/ with the settings file and a copy, the marker, and
        the record in the board's data/ that names it with the hash of every file copied."""
        import app_move
        b = self.b
        (self.old / "data").mkdir(parents=True)
        (self.old / "data" / "settings.json").write_text(text)
        (self.old / "data" / "settings.json.bad-20261001T000000").write_text(text)
        (self.old / "data" / "state.json").write_text(json.dumps({"boxes": [], "bin": []}))
        (self.old / "data" / "backups" / "x").mkdir(parents=True)
        (self.old / "data" / "backups" / "x" / "settings.json").write_text(text)
        files, _ = app_move.data_files(self.old)
        when = time.time() - 86400
        record = {"version": 1, "old": str(self.old), "board": str(b.board.outer), "moved_at": when,
                  "moved": "2026-11-30T00:00:00", "files": files}
        (b.board.data / ".moved-from.json").write_text(json.dumps(record, indent=2) + "\n")
        (self.old / "data" / app_move.MARKER).write_text(json.dumps(
            {"version": 1, "board": str(b.board.outer), "moved_at": when, "moved": record["moved"]}))

    def finish(self, b):
        said = b.stop()
        log = b.log()
        b.remove()
        for key in (KEY, ASSEMBLY_KEY):
            assert key.encode() not in said, "the board wrote a key to stderr"
            assert key not in log, "the board wrote a key to its log"

    def check(self):
        import app_move
        return app_move.move_check(self.b.board.outer)["answer"]

    def move_lines(self, step):
        return [line for line in self.b.lines("speechmove") if line.get("step") == step]

    def test_every_key_leaves_every_file_once_the_app_holds_it_and_the_move_check_still_passes(self):
        b = self.make()
        self.assertEqual(self.check(), "ok", app_move_problems(b))
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))
        self.assertEqual(b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})        # the app holds them
        self.assertEqual(b.settings()["speech"], {"provider": "cartesia", "keys": {}, "refused": {},
                                                  "held": ["cartesia", "assemblyai"]})
        self.assertEqual(b.holders(), [])                      # no file under the board's folder, and no log line
        for path in (self.old / "data").rglob("*"):
            if path.is_file():
                self.assertNotIn(KEY, path.read_text(), str(path))
                self.assertNotIn(ASSEMBLY_KEY, path.read_text(), str(path))
        self.assertEqual(self.check(), "ok", app_move_problems(b))        # the old folder is still the one the record names
        [line] = self.move_lines("scanned")
        self.assertEqual((line["moved"], line["holding"]), (["assemblyai", "cartesia"], []))
        self.assertGreater(line["files"], 20)
        self.assertEqual(b.lines("speechmove")[-1]["level"], "info")
        moves = {line["provider"]: line for line in self.move_lines("moved")}
        # the copies each key was taken out of: in the board's folder the two copies moved aside (one not whole JSON, which
        # holds only the first key whole) and the two in backups, and in the old folder its file, a copy and a backup's
        self.assertEqual({name: (line["copies"], line["old"]) for name, line in moves.items()},
                         {"cartesia": (4, 3), "assemblyai": (3, 3)})
        self.assertEqual(stat.S_IMODE((b.board.data / "settings.json").stat().st_mode), 0o600)
        # the app's answers to the moves carry the keys down the line and nowhere else
        self.assertEqual([seen["op"] for seen in b.minter.seen if seen["op"] == "move"], ["move", "move"])
        # nothing left to move: a line that opens again moves and scans nothing more
        b.minter.go_away()
        b.minter.come_back()
        self.assertTrue(b.minter.connected.wait(10))
        time.sleep(1.0)
        self.assertEqual(len(self.move_lines("scanned")), 1)

    def test_a_key_the_scan_finds_in_a_file_nothing_knows_of_is_named_by_path_and_never_quoted(self):
        b = self.make(start_app=False)
        (b.board.data / "somewhere").mkdir()
        (b.board.data / "somewhere" / "notes.txt").write_text("remember " + KEY + " for later")
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))
        [line] = self.move_lines("scanned")
        self.assertEqual(line["holding"], ["data/somewhere/notes.txt"])
        self.assertEqual(line["level"], "error")
        self.assertNotIn(KEY, b.log())
        self.assertEqual(b.settings()["speech"]["keys"], {})        # the file the board keeps is clean all the same

    def test_a_key_stays_in_the_file_when_the_app_cannot_take_it_and_goes_on_a_later_try(self):
        b = self.make(env={"FACILITATOR_SPEECH_MOVE_RETRY": "1"}, start_app=False)
        b.minter.fail["move"] = "unreachable"
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("kept"), 15))
        self.assertEqual(self.move_lines("kept")[0]["result"], "unreachable")
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))          # the next try took it
        self.assertEqual(b.minter.keys, {"cartesia": KEY, "assemblyai": ASSEMBLY_KEY})
        self.assertEqual(b.settings()["speech"]["keys"], {})
        self.assertEqual(b.holders(), [])
        self.assertEqual(b.minter.seen.count({"op": "move", "provider": "cartesia"}), 2)

    def old_holders(self, *keys):
        """The files of the old folder that still hold one of keys (relative paths)."""
        return sorted(str(p.relative_to(self.old)) for p in (self.old / "data").rglob("*")
                      if p.is_file() and any(key in p.read_text() for key in keys))

    def test_a_key_still_in_the_file_that_settings_removes_leaves_every_copy_too(self):
        # the Cartesia key's move could not go through (the provider was out of reach), and before the next try the
        # key is removed in Settings: it leaves the file, its copies and the old folder all the same
        b = self.make(env={"FACILITATOR_SPEECH_MOVE_RETRY": "600"}, start_app=False)
        b.minter.fail["move"] = "unreachable"
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("kept") and self.move_lines("moved"), 15))
        self.assertIn(KEY, (b.board.data / "settings.json").read_text())
        self.assertEqual(self.old_holders(ASSEMBLY_KEY), [])          # the moved one is out of the old folder
        self.assertNotEqual(self.old_holders(KEY), [])
        self.assertEqual(b.remove_key("cartesia"), (200, {"ok": True}))
        self.assertEqual(b.holders(), [])
        self.assertEqual(self.old_holders(KEY), [])
        [line] = self.move_lines("cleaned")
        self.assertEqual((line["provider"], line["copies"], line["old"]), ("cartesia", 4, 3))
        self.assertEqual(self.check(), "ok", app_move_problems(b))

    def test_a_key_still_in_the_file_that_settings_replaces_leaves_every_copy_too(self):
        b = self.make(env={"FACILITATOR_SPEECH_MOVE_RETRY": "600"}, start_app=False)
        b.minter.fail["move"] = "unreachable"
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("kept") and self.move_lines("moved"), 15))
        new = "fake-cartesia-key-made-new-" + secrets.token_hex(8)
        b.fake.key = new
        self.assertEqual(b.add_key(new), (200, {"ok": True}))
        self.assertEqual(b.minter.keys["cartesia"], new)
        self.assertEqual(b.holders(), [])
        self.assertEqual(self.old_holders(KEY, new), [])
        self.assertNotIn(new, (b.board.data / "settings.json").read_text())
        self.assertEqual(self.check(), "ok", app_move_problems(b))

    def test_with_no_app_the_keys_stay_in_the_file_and_a_session_fails_as_no_app_until_the_app_opens(self):
        b = self.make(start_app=False)
        self.assertEqual(b.call("GET", "/state")[1]["speech"], {"provider": "cartesia"})       # the pages still see a key
        self.assertTrue(b.call("GET", "/speech")[1]["providers"][0]["key"])
        sid = b.call("POST", "/speech/start?box=m1")[1]["session"]
        error = None
        for seq in range(60):
            status, said = b.call("POST", f"/speech/audio?session={sid}&seq={seq}", b"")
            error = said.get("error")
            if error:
                break
            time.sleep(0.2)
        self.assertEqual(error, "no-app")
        self.assertIn(KEY, (b.board.data / "settings.json").read_text())       # nothing moved without an app
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))
        self.assertNotIn(KEY, (b.board.data / "settings.json").read_text())
        # and a session now has a token
        sid = b.call("POST", "/speech/start?box=m1")[1]["session"]
        self.assertEqual(b.call("POST", f"/speech/audio?session={sid}&seq=0", tone(0))[0], 200)
        self.assertTrue(until(lambda: b.fake.sessions and len(b.fake.sessions[-1]["audio"]) >= PIECE, 10))
        self.assertTrue(b.fake.sessions[-1]["token_ok"])
        b.call("POST", f"/speech/end?session={sid}&seq=1", b"")

    def test_a_key_in_the_file_wins_over_the_one_the_app_already_holds(self):
        b = self.make(start_app=False)
        b.minter.hold("cartesia", "an-older-fake-key-the-app-held")
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))
        self.assertEqual(b.minter.keys["cartesia"], KEY)

    def test_a_key_the_provider_no_longer_takes_is_moved_all_the_same_and_marked_refused(self):
        b = self.make(start_app=False)
        b.fake.key = "another-fake-key-0000"        # Cartesia takes no longer the key the file holds
        b.minter.start()
        self.assertTrue(b.minter.connected.wait(15))
        self.assertTrue(until(lambda: self.move_lines("scanned"), 30))
        self.assertEqual(b.settings()["speech"]["keys"], {})
        self.assertEqual(b.minter.held(), {"cartesia": "refused", "assemblyai": "ok"})
        self.assertTrue(until(lambda: b.call("GET", "/speech")[1]["providers"][0]["refused"], 10))
        self.assertEqual(b.holders(), [])

    def test_a_board_with_nothing_to_move_scans_nothing_and_leaves_every_file_as_it_was(self):
        b = Board({"FACILITATOR_SPEECH_IDLE_END": IDLE})
        self.addCleanup(self.finish, b)
        b.start()
        self.assertEqual(b.add_key(), (200, {"ok": True}))
        copy = b.board.data / "settings.json.bad-20261103T030303"
        copy.write_text(json.dumps({"speech": {"keys": {"cartesia": "an-unrelated-fake-key"}}}))
        before = copy.read_bytes()
        b.minter.go_away()
        b.minter.come_back()
        self.assertTrue(b.minter.connected.wait(10))
        time.sleep(1.5)
        self.assertEqual(b.lines("speechmove"), [])
        self.assertEqual(copy.read_bytes(), before)


def app_move_problems(b):
    """What the move check says is wrong, for a failed assertion's message."""
    import app_move
    return app_move.move_check(b.board.outer)


class TheLineWithTheLock(unittest.TestCase):
    """The line on a board with its lock on, as a real board runs: the window cookie opens it, and the agent key, the
    phone's door and a second line do not."""

    @classmethod
    def setUpClass(cls):
        cls.b = Board({"FACILITATOR_TEST_LOCK": "1"}, lock=True)
        cls.b.start()

    @classmethod
    def tearDownClass(cls):
        cls.b.stop()
        cls.b.remove()

    def test_the_window_cookie_opens_the_line_and_the_app_adds_a_key_through_it(self):
        self.assertEqual(self.b.minter.refusal, None)
        self.assertTrue(self.b.minter.connected.is_set())
        self.assertEqual(self.b.call("POST", "/speech/key", json.dumps({"provider": "cartesia", "key": KEY}),
                                     headers=self.b.app_headers()), (200, {"ok": True}))
        self.assertEqual(self.b.minter.keys, {"cartesia": KEY})
        self.assertEqual(self.b.call("POST", "/speech/key", json.dumps({"provider": "cartesia", "key": None}),
                                     headers=self.b.app_headers()), (200, {"ok": True}))

    def test_a_second_line_while_one_is_open_is_refused(self):
        status, said = self.b.call("GET", "/speech/line", headers=self.b.app_headers())
        self.assertEqual((status, said), (409, {"kind": "busy"}))
        self.assertTrue(self.b.minter.connected.is_set())       # the first goes on

    def test_the_agent_key_does_not_open_the_line_or_answer_or_report(self):
        agent = {**self.b.board.agent(), "Origin": self.b.board.base}
        self.assertTrue(agent["Authorization"])
        for method, route in (("GET", "/speech/line"), ("POST", "/speech/answer"), ("POST", "/speech/held")):
            with self.subTest(route=route):
                status, said = self.b.call(method, route, json.dumps({"keys": {"cartesia": "ok"}}), headers=agent)
                self.assertEqual(status, 403, said)
        # the cookie and the key together are the agent's, as everywhere
        both = {**self.b.app_headers(), **self.b.board.agent()}
        self.assertEqual(self.b.call("GET", "/speech/line", headers=both)[0], 403)
        self.assertEqual(self.b.call("POST", "/speech/held", json.dumps({"keys": {}}), headers=both)[0], 403)
        self.assertNotIn("speech", self.b.settings())

    def test_a_request_with_neither_cookie_nor_key_is_turned_away_by_the_lock(self):
        for method, route in (("GET", "/speech/line"), ("POST", "/speech/answer"), ("POST", "/speech/held")):
            with self.subTest(route=route):
                self.assertEqual(self.b.call(method, route, b"", headers={"Origin": self.b.board.base})[0], 401)

    def test_the_phones_door_does_not_open_the_line_even_signed_in(self):
        cookie = self.b.sign_in_the_phone()
        for method, route in (("GET", "/speech/line"), ("POST", "/speech/answer"), ("POST", "/speech/held")):
            with self.subTest(route=route):
                self.assertEqual(self.b.phone(method, route, b"{}", cookie="")[0], 401)
                status, said = self.b.phone(method, route, b"{}", cookie=cookie)
                self.assertEqual((status, said), (403, {"error": "origin refused"}))
        self.assertTrue(self.b.minter.connected.is_set())

    def test_a_page_that_names_another_origin_does_not_open_the_line(self):
        other = {**{k: v for k, v in self.b.app_headers().items() if k != "Origin"}, "Origin": "http://127.0.0.1:9"}
        self.assertEqual(self.b.call("GET", "/speech/line", headers=other)[0], 403)
        nameless = {k: v for k, v in self.b.app_headers().items() if k != "Origin"}
        self.assertEqual(self.b.call("GET", "/speech/line", headers=nameless)[0], 403)


if __name__ == "__main__":
    unittest.main()
