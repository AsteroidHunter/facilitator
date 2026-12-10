"""A line to the speech provider that dies mid-dictation (speech_to_text.py, the
lines; Dec 8: a Wi-Fi drop left the socket to AssemblyAI open with nothing
coming back, and the words of the last 76 seconds of a hold were lost with
nothing said). Each provider's real adapter and the real WebSocket client, in
this process, against the stand-in provider in its hearing mode (its audio says
which word is spoken: fixtures/heard_words.py) through a relay that can go
silent without closing (fixtures/silent_relay.py). The audio goes faster than
real time, the stand-in hears it as it comes, and LINE_QUIET is a second.
Nothing reaches the real services; the tokens are made up and handed to the
stand-in.

  cut         the line going silent mid-phrase, just before the finish and as
              the finish reaches the provider, and one that drops: every word
              comes, in order (once; without word times one may come twice),
              on a second line that was sent the audio
              held since the last finished phrase, and the finish again when it
              had gone; speechlost and speechback say so, with counts and times
  times       the audio sent again starts at the end of the last finished
              phrase's last word (AssemblyAI in ms, Cartesia's ink-preview in
              seconds); without times (ink-2, or none given), on the first line
              at the audio sent less what the far end has not acknowledged and
              the provider's lead, and nothing on a later line; a cut never goes
              back, past what is kept, or off a sample
  tries       a provider that cannot be reached after the line is lost is tried
              again after the pauses: back within them, every word comes; five
              tries in a row with no words fail the stream as unreachable
  end         after a lost line the end waits for the closing message, not the
              first final; the first line's first final after the finish still
              answers it; an end whose wait runs out with no line open fails the
              stream as unreachable (give_up), and one with nothing lost does not
  let go      a dead line is cut at once when the stream closes, and a live one
              that does not answer its goodbye within LET_GO is cut then
  normal      a dictation with nothing wrong runs one line, sends nothing again,
              logs nothing new and ends as soon as the provider's last words are in

    python3 -B -m unittest tests/test_speech_lines.py -v
"""

import asyncio
import os
import secrets
import sys
import time
import types
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
APP = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "fixtures"))
sys.path.insert(0, str(APP))

import heard_words  # noqa: E402
import speech_to_text  # noqa: E402
from fake_assemblyai import FakeAssemblyAI  # noqa: E402
from fake_cartesia import FakeCartesia  # noqa: E402
from silent_relay import SilentRelay  # noqa: E402

BYTES_PER_MS = speech_to_text.AUDIO_RATE * 2 // 1000
QUIET = 1.0             # LINE_QUIET in these tests, so a dead line is seen in about a second
WORD_MS, GAP_MS, LEAD_MS = 300, 200, 300        # heard_words.speak's defaults


def numbers(text):
    return [int(word[1:]) for word in text.split()]


class Lines:
    """One provider's stand-in behind a silent relay, and dictations through its
    adapter. A subclass names the provider, its stand-in, its model and whether
    its finals carry word times."""

    provider = None
    model = None
    env = None
    timed = True
    pause_ms = 1000         # the pause between phrases in the audio: past the stand-in's own phrase end

    def setUp(self):
        self.far = self.make_far()
        self.far.start()
        self.far.hear = True
        self.relay = SilentRelay(self.far.port)
        self.notes = []
        patches = [mock.patch.dict(os.environ, {self.env: self.relay.url}),
                   mock.patch.object(speech_to_text, "LINE_QUIET", QUIET),
                   mock.patch.object(speech_to_text, "LINE_PAUSES", (0.0, 0.05, 0.05, 0.05, 0.05)),
                   mock.patch.object(speech_to_text, "LET_GO", 0.5)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(self.far.stop)
        self.addCleanup(self.relay.close)

    async def source(self, name):
        """A made-up token, handed to the stand-in as one it made."""
        token = "made-up-token-" + secrets.token_hex(8)
        self.far.minted[token] = {"made": time.monotonic(), "life": 600}
        return token, None

    @staticmethod
    def phrases(count=6, size=8):
        return [[p * size + w + 1 for w in range(size)] for p in range(count)]

    def audio(self, phrases):
        return heard_words.speak(phrases, pause_ms=self.pause_ms)

    def phrase_ends(self, phrases):
        """The byte, in the dictation's audio, where each phrase's last word ends."""
        ends, at = [], LEAD_MS
        for phrase in phrases:
            at += len(phrase) * WORD_MS + (len(phrase) - 1) * GAP_MS
            ends.append(at * BYTES_PER_MS)
            at += self.pause_ms
        return ends

    def dictate(self, phrases, cut_at=None, drop_at=None, finish_cut=False, before=None, every=0.004, wait=20.0,
                mid_phrase=False):
        """One dictation of phrases: its audio in pieces of 100 ms, one every `every` seconds, then the finish.
        cut_at: the fraction of the audio after which the line goes silent (by bytes on the wire), drop_at
        the same for a line that drops; finish_cut: it goes silent as the finish reaches the provider.
        before(stream) runs once the stream is open; mid_phrase: the release comes as the last word ends,
        so the last phrase is still being heard. Answers (the finals' word numbers in order, the events, the
        stream, seconds from the finish to the stream's end)."""
        audio = self.audio(phrases)
        if mid_phrase:
            audio = audio[:len(audio) - self.pause_ms * BYTES_PER_MS]
        step = 100 * BYTES_PER_MS
        at = cut_at if cut_at is not None else drop_at
        if at is not None:
            # the bytes of audio before the cut, and the frames' heads (8 bytes a piece)
            self.relay.cut_after(int(len(audio) * at) + 8 * int(len(audio) * at / step), drop=drop_at is not None)
        if finish_cut:
            def on_text(record, said):
                if said.get("type") in ("ForceEndpoint", "close") and len(self.far.sessions) == 1:
                    self.relay.cut()
            self.far.on_text = on_text

        async def go():
            stream = speech_to_text.PROVIDERS[self.provider].open(self.source, self.model)
            stream.on_line = lambda kind, fields: self.notes.append((kind, fields))
            if before is not None:
                before(stream)
            for start in range(0, len(audio), step):
                stream.send(audio[start:start + step])
                await asyncio.sleep(every)
            stream.finish()
            finished = time.monotonic()
            try:
                async with asyncio.timeout(wait):
                    await stream.ended.wait()
            except TimeoutError:
                pass
            took = time.monotonic() - finished
            await stream.close()
            events = []
            while not stream.events.empty():
                events.append(stream.events.get_nowait())
            return events, stream, took
        events, stream, took = asyncio.run(go())
        finals = [n for kind, text in events if kind == "final" for n in numbers(text)]
        return finals, events, stream, took

    def kinds(self, kind):
        return [fields for said, fields in self.notes if said == kind]

    def assert_every_word_once_in_order(self, phrases, finals, events):
        expected = [n for phrase in phrases for n in phrase]
        if self.timed or not self.kinds("speechlost"):
            # word times, or no line lost: every word exactly once
            self.assertEqual(finals, expected)
        else:
            # no word times and a line lost: the audio sent again starts a little early, so a word may show
            # twice (a jump back, never a jump forward) but none is lost
            self.assertEqual(list(dict.fromkeys(finals)), expected)
            self.assertFalse([1 for a, b in zip(finals, finals[1:]) if b > a + 1], finals)
        self.assertNotIn("error", [kind for kind, _ in events])

    def assert_sent_again_from_a_phrase_end(self, phrases, record):
        """The audio a later line was sent starts where a phrase's last word ended, and is the dictation's
        audio from there."""
        audio, got = self.audio(phrases), bytes(record["audio"])
        starts = [end for end in self.phrase_ends(phrases) if audio[end:end + len(got)] == got[:len(audio) - end]]
        self.assertTrue(starts, "the audio sent again does not start at the end of a phrase")

    # -- cut -------------------------------------------------------------------

    def test_a_line_that_goes_silent_mid_phrase_loses_no_word(self):
        phrases = self.phrases()
        finals, events, stream, took = self.dictate(phrases, cut_at=0.37)
        self.assert_every_word_once_in_order(phrases, finals, events)
        self.assertEqual(len(self.far.sessions), 2)
        [lost], [back] = self.kinds("speechlost"), self.kinds("speechback")
        self.assertEqual((lost["why"], lost["line"], back["line"]), ("quiet", 1, 2))
        self.assertGreaterEqual(lost["quiet_ms"], QUIET * 1000)
        self.assertGreater(back["resent_ms"], 0)
        self.assertGreaterEqual(back["took_ms"], 0)
        self.assertEqual(stream.lines(), {"lines": 2, "resent_ms": round(stream.resent * 1000 / (16000 * 2))})
        if self.timed:
            self.assert_sent_again_from_a_phrase_end(phrases, self.far.sessions[1])

    def test_a_line_that_goes_silent_just_before_the_finish_loses_no_word(self):
        phrases = self.phrases()
        finals, events, stream, took = self.dictate(phrases, cut_at=0.97)
        self.assert_every_word_once_in_order(phrases, finals, events)
        self.assertEqual(len(self.far.sessions), 2)
        self.assertEqual([f["line"] for f in self.kinds("speechback")], [2])
        if self.timed:
            self.assert_sent_again_from_a_phrase_end(phrases, self.far.sessions[1])

    def test_a_line_that_goes_silent_as_the_finish_reaches_the_provider_has_the_finish_sent_again(self):
        phrases = self.phrases()
        finals, events, stream, took = self.dictate(phrases, finish_cut=True)
        self.assert_every_word_once_in_order(phrases, finals, events)
        first, second = self.far.sessions
        self.assertTrue(self.finish_went(first) and self.finish_went(second))
        self.assertEqual(self.kinds("speechlost")[0]["why"], "quiet")
        # the end took the watchdog's second and the new line's moment, and no more
        self.assertLess(took, QUIET * 3 + 2)
        if self.timed:
            self.assert_sent_again_from_a_phrase_end(phrases, second)

    def test_a_line_that_goes_silent_as_the_finish_reaches_the_provider_mid_phrase_has_the_phrase_heard_again(self):
        phrases = self.phrases()
        finals, events, stream, took = self.dictate(phrases, finish_cut=True, mid_phrase=True)
        self.assert_every_word_once_in_order(phrases, finals, events)
        first, second = self.far.sessions
        # the first line had heard the last phrase but its final never came back: the second heard it again
        self.assertEqual(second["finals"][-1], phrases[-1])
        self.assertLess(took, QUIET * 3 + 2)
        if self.timed:
            self.assert_sent_again_from_a_phrase_end(phrases, second)

    def test_a_line_that_drops_is_replaced_the_same_way(self):
        phrases = self.phrases(4)
        finals, events, stream, took = self.dictate(phrases, drop_at=0.6)
        self.assert_every_word_once_in_order(phrases, finals, events)
        self.assertEqual([f["why"] for f in self.kinds("speechlost")], ["dropped"])
        self.assertEqual(len(self.far.sessions), 2)

    # -- tries -----------------------------------------------------------------

    def unreachable_once_lost(self, stream, tries=None):
        """The provider cannot be reached once the first line is lost, and can again after tries tries."""
        notes = stream.on_line

        def on_line(kind, fields):
            notes(kind, fields)
            if kind == "speechlost" and fields["line"] == 1:
                self.relay.refusing = True
            elif tries is not None and kind == "speechlost" and fields["line"] == 1 + tries:
                self.relay.refusing = False
        stream.on_line = on_line

    def test_a_provider_that_cannot_be_reached_after_the_loss_fails_the_stream_after_five_tries(self):
        phrases = self.phrases(3)
        finals, events, stream, took = self.dictate(phrases, cut_at=0.5, before=self.unreachable_once_lost)
        self.assertIn(("error", "unreachable"), events)
        self.assertEqual([f["why"] for f in self.kinds("speechlost")], ["quiet"] + ["connect"] * 5)
        self.assertEqual([f["line"] for f in self.kinds("speechlost")], [1, 2, 3, 4, 5, 6])
        self.assertEqual(self.kinds("speechback"), [])
        self.assertEqual(stream.failure, ("unreachable", {"reason": "lost", "lines": 6}))

    def test_a_provider_back_within_the_tries_keeps_every_word(self):
        phrases = self.phrases(3)
        finals, events, stream, took = self.dictate(phrases, cut_at=0.5,
                                                     before=lambda s: self.unreachable_once_lost(s, 2))
        self.assert_every_word_once_in_order(phrases, finals, events)
        self.assertEqual([f["why"] for f in self.kinds("speechlost")], ["quiet", "connect", "connect"])
        self.assertEqual([f["line"] for f in self.kinds("speechback")], [4])

    # -- end -------------------------------------------------------------------

    def test_after_a_lost_line_the_end_waits_for_the_closing_message(self):
        finals, events, stream, took = self.dictate(self.phrases(3), finish_cut=True)
        self.assertEqual(stream.line, 2)
        self.assertFalse(stream.words_after.is_set())
        self.assertTrue(stream.ended.is_set())

    def test_an_end_whose_wait_runs_out_with_no_line_open_fails_as_unreachable(self):
        stream = speech_to_text.Stream()
        stream.give_up()
        self.assertIsNone(stream.failure)       # nothing lost: nothing to say
        stream._down, stream.line = True, 3
        stream.give_up()
        self.assertEqual(stream.failure, ("unreachable", {"reason": "lost", "lines": 3}))
        self.assertEqual(stream.events.get_nowait(), ("error", "unreachable"))

    # -- let go ----------------------------------------------------------------

    def test_a_dead_line_is_cut_at_once_when_the_stream_closes(self):
        async def go():
            stream = speech_to_text.PROVIDERS[self.provider].open(self.source, self.model)
            audio = self.audio(self.phrases(2))
            for start in range(0, len(audio), 3200):
                stream.send(audio[start:start + 3200])
            await asyncio.sleep(0.3)
            self.relay.cut()
            # the line is open and dead, and not yet seen to be: closing it waits on nothing
            began = time.monotonic()
            await stream.close()
            return time.monotonic() - began
        self.assertLess(asyncio.run(go()), speech_to_text.LET_GO + 0.3)

    # -- normal ----------------------------------------------------------------

    def test_a_dictation_with_nothing_wrong_runs_one_line_and_sends_nothing_again(self):
        phrases = self.phrases(3)
        finals, events, stream, took = self.dictate(phrases)
        self.assert_every_word_once_in_order(phrases, finals, events)
        self.assertEqual(len(self.far.sessions), 1)
        self.assertEqual((self.notes, stream.lines(), stream.resent, stream.line), ([], {}, 0, 1))
        self.assertLess(took, 1.0)
        audio = self.audio(phrases)
        self.assertEqual(bytes(self.far.sessions[0]["audio"][:len(audio)]), audio)


class AssemblyAILines(Lines, unittest.TestCase):
    provider = "assemblyai"
    env = "FACILITATOR_SPEECH_ASSEMBLYAI_URL"

    def make_far(self):
        return FakeAssemblyAI("fake-assemblyai-key-for-tests-" + secrets.token_hex(8))

    @staticmethod
    def finish_went(record):
        return [t["type"] for t in record["texts"]][-2:] == ["ForceEndpoint", "Terminate"]

    def test_the_first_final_after_the_finish_answers_the_end_on_the_first_line(self):
        async def go():
            stream = speech_to_text.PROVIDERS[self.provider].open(self.source, self.model)
            # released mid-phrase: its final is the one ForceEndpoint brings
            stream.send(self.audio([[1, 2, 3]])[:(LEAD_MS + 2 * WORD_MS + GAP_MS) * BYTES_PER_MS])
            stream.finish()
            async with asyncio.timeout(10):
                await stream.last_words()
            said, line = stream.words_after.is_set(), stream.line
            await stream.close()
            return said, line
        self.assertEqual(asyncio.run(go()), (True, 1))

    def test_a_live_line_that_does_not_answer_its_terminate_is_cut_after_let_go(self):
        self.far.terminate_delay = 3

        async def go():
            stream = speech_to_text.PROVIDERS[self.provider].open(self.source, self.model)
            stream.send(self.audio([[1, 2]]))
            await asyncio.sleep(0.3)
            began = time.monotonic()
            await stream.close()            # Terminate goes, and nothing comes back
            return time.monotonic() - began
        took = asyncio.run(go())
        self.assertLess(took, speech_to_text.LET_GO + 0.5)
        self.assertEqual([t["type"] for t in self.far.sessions[0]["texts"]], ["Terminate"])


class AssemblyAIWithoutTimesLines(AssemblyAILines):
    """A final with no word times: the audio sent again starts half a second before what was sent."""
    timed = False

    def setUp(self):
        super().setUp()
        self.far.hear_times = False


class CartesiaLines(Lines, unittest.TestCase):
    """Cartesia's ink-preview, whose finals carry word times in seconds."""
    provider = "cartesia"
    model = "ink-preview"
    env = "FACILITATOR_SPEECH_CARTESIA_URL"
    pause_ms = 2500         # past Cartesia's 2 s turn end

    def make_far(self):
        return FakeCartesia("fake-cartesia-key-for-tests-" + secrets.token_hex(8))

    @staticmethod
    def finish_went(record):
        return record["close_command"]


class CartesiaInk2Lines(CartesiaLines):
    """ink-2 gives no word times: the audio sent again starts 3 s before what was sent."""
    model = "ink-2"
    timed = False


class Cuts(unittest.TestCase):
    """Where the audio sent again starts, from what a finished phrase says (no network)."""

    @staticmethod
    def line(start=1000, sent=64000, finish_sent=False, number=1, waiting=0):
        stream = speech_to_text.Stream()
        stream._kept = bytearray(b"\x01\x00" * 100000)
        line = speech_to_text._Line(number, start)
        line.sent, line.finish_sent = sent, finish_sent
        line.connection = types.SimpleNamespace(waiting=lambda: waiting)   # the acknowledged count is mocked
        return stream, line

    def test_assemblyai_cuts_at_its_last_words_end_in_ms_on_the_line(self):
        stream, line = self.line()
        speech_to_text.PROVIDERS["assemblyai"]._heard(stream, line, {"words": [{"end": 100}, {"end": 1234}]})
        self.assertEqual(stream._kept_at, 1000 + 1234 * 32)

    def test_cartesia_cuts_at_its_last_words_end_in_seconds_on_the_line(self):
        stream, line = self.line()
        speech_to_text.PROVIDERS["cartesia"]._heard(stream, line, {"words": [{"word": "w1", "end": 1.25}]})
        self.assertEqual(stream._kept_at, 1000 + 1250 * 32)

    def test_without_times_the_cut_on_the_first_line_is_the_audio_sent_less_what_is_unacknowledged_and_the_lead(self):
        for name, lead in (("assemblyai", 0.5), ("cartesia", 3.0)):
            with self.subTest(provider=name):
                stream, line = self.line(sent=200000)
                speech_to_text.PROVIDERS[name]._heard(stream, line, {"words": []})
                self.assertEqual(stream._kept_at, 1000 + 200000 - int(lead * 16000) * 2)
                stream, line = self.line(sent=150000, waiting=20000)
                speech_to_text.PROVIDERS[name]._heard(stream, line, {"words": []})
                self.assertEqual(stream._kept_at, 1000 + 150000 - 20000 - int(lead * 16000) * 2)
                stream, line = self.line(sent=200000, finish_sent=True, waiting=30000)
                speech_to_text.PROVIDERS[name]._heard(stream, line, {"words": [{"end": "soon"}]})
                self.assertEqual(stream._kept_at, 1000 + 200000 - 30000 - int(lead * 16000) * 2)
                stream, line = self.line(waiting=10 ** 9)
                speech_to_text.PROVIDERS[name]._heard(stream, line, {"words": []})
                self.assertEqual(stream._kept_at, 1000)

    def test_without_times_a_line_after_the_first_cuts_nothing(self):
        for name in ("assemblyai", "cartesia"):
            for finish_sent in (False, True):
                with self.subTest(provider=name, finish_sent=finish_sent):
                    stream, line = self.line(number=2, finish_sent=finish_sent)
                    speech_to_text.PROVIDERS[name]._heard(stream, line, {"words": []})
                    self.assertEqual((stream._kept_at, len(stream._kept)), (0, 200000))

    def test_a_cut_never_goes_back_or_past_the_audio_kept_and_stays_on_a_sample(self):
        stream = speech_to_text.Stream()
        stream._kept, stream._kept_at = bytearray(b"\x00" * 1000), 5000
        stream._heard_to(4000)
        self.assertEqual((stream._kept_at, len(stream._kept)), (5000, 1000))
        stream._heard_to(5301)
        self.assertEqual((stream._kept_at, len(stream._kept)), (5300, 700))
        stream._heard_to(99999)
        self.assertEqual((stream._kept_at, len(stream._kept)), (6000, 0))

    def test_the_audio_a_line_takes_is_kept_up_to_held_max_and_the_finish_is_marked_taken(self):
        async def go(pcm):
            stream = speech_to_text.Stream()
            stream.send(pcm)
            stream.finish()
            await stream._next_out()
            return stream, await stream._next_out()
        stream, last = asyncio.run(go(b"\x01\x00" * 10))
        self.assertEqual((bytes(stream._kept), stream._kept_at, last, stream._finish_taken),
                         (b"\x01\x00" * 10, 0, speech_to_text.FINISH, True))

        async def over():
            stream = speech_to_text.Stream()
            stream.send(b"\x02\x00" * 10)
            with mock.patch.object(speech_to_text, "HELD_MAX", 8):
                await stream._next_out()
            return stream
        stream = asyncio.run(over())
        self.assertEqual((len(stream._kept), stream._kept_at), (8, 12))

    def test_the_numbers(self):
        self.assertEqual((speech_to_text.LINE_QUIET, speech_to_text.LINE_PAUSES, speech_to_text.LET_GO),
                         (8.0, (0.0, 1.0, 2.0, 4.0, 8.0), 2.0))


if __name__ == "__main__":
    unittest.main()
