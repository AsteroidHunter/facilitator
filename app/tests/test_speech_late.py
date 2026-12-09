"""A second batch of finished words that AssemblyAI sends after the first one the
board answers a dictation at (speech_to_text.py: the end answers at the first
final words after the release; Dec 8, 3:00 PM: the first part of the words came
0.2 s after the person let go, the rest 0.7 s later, after the board had answered, and
those words reached no page; the board logged it as speechlate).

The real Sessions (the board's speech routes) and the real AssemblyAI adapter, in
this process, against the stand-in provider in its hearing mode (its audio says
which word is spoken: fixtures/heard_words.py). behind_ms makes the stand-in's
model lag the audio it was sent, as AssemblyAI's does when the release comes close
behind the last words: ForceEndpoint ends the phrase on the words it had heard
and the rest come as a second final after Terminate, force_delay later. Nothing
reaches the real service; the tokens are made up and handed to the stand-in.

  late        the second batch 0.2, 0.7 and 1.0 s after the first: the end's
              answer holds every word once, in order, nothing is logged as late
  normal      a dictation whose first final holds everything, its closing
              message 2 s away: answered at once, as before
  quiet tail  a tail of room noise, or of a short click, after the last word
              is no word: answered at once
  no words    sound after the last word that the provider never turns into words:
              the closing message is waited for (as it was before Dec 5), and
              within the end's own limit when it never comes
  other       a Cartesia end waits for its close and cannot be late

    python3 -B -m unittest tests/test_speech_late.py -v
"""

import array
import asyncio
import os
import secrets
import sys
import time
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

BYTES_PER_MS = speech_to_text.AUDIO_RATE * 2 // 1000
PIECE = 100 * BYTES_PER_MS
WORDS = [3001, 3002, 3003, 3004, 3005]
LAST_WORD_MS, GAP_MS = 300, 200


def numbers(text):
    return [int(word[1:]) for word in text.split()]


def noise(amplitude, ms):
    """Samples that swing from one sign to the other (no run of one value, so the stand-in hears no word in them)."""
    out = array.array("h")
    out.extend([amplitude, -amplitude] * (ms * heard_words.PER_MS // 2))
    return out.tobytes()


def silence(ms):
    return bytes(ms * BYTES_PER_MS)


def speech(words=WORDS):
    """The words, 300 ms each with 200 ms between, behind 300 ms of silence."""
    return heard_words.speak([words], word_ms=LAST_WORD_MS, gap_ms=GAP_MS, pause_ms=0)


class Late(unittest.TestCase):
    def setUp(self):
        self.far = FakeAssemblyAI("fake-assemblyai-key-for-tests-" + secrets.token_hex(8))
        self.far.start()
        self.far.hear = True
        self.addCleanup(self.far.stop)
        patch = mock.patch.dict(os.environ, {"FACILITATOR_SPEECH_ASSEMBLYAI_URL": self.far.url})
        patch.start()
        self.addCleanup(patch.stop)
        self.notes = []

    def note(self, level, kind, box, **fields):
        self.notes.append({"level": level, "kind": kind, "box": box, **fields})

    def lines(self, kind):
        return [note for note in self.notes if note["kind"] == kind]

    async def source(self, name):
        token = "made-up-token-" + secrets.token_hex(8)
        self.far.minted[token] = {"made": time.monotonic(), "life": 600}
        return token, None

    def dictate(self, audio, behind_ms=0, late_after=0.0, closing_after=0.0, provider="assemblyai", hold=True,
                give_up=None):
        """One dictation through the board's own end: the audio in pieces of 100 ms, then the end. Answers
        (the word numbers of the finals handed to the page in order, seconds the end took, the answer)."""
        self.far.behind_ms = behind_ms
        self.far.force_delay = late_after
        self.far.terminate_delay = closing_after

        async def go():
            sessions = speech_to_text.Sessions(self.note, lambda name: None)
            sid, busy = sessions.start(speech_to_text.PROVIDERS[provider], self.source, "m1", hold=hold)
            self.assertIsNone(busy)
            events, seq = [], 0
            for at in range(0, len(audio), PIECE):
                status, said = await sessions.audio(sid, seq, audio[at:at + PIECE])
                self.assertEqual(status, 200)
                events += said["events"]
                seq += 1
            began = time.monotonic()
            status, said = await sessions.end(sid, seq, b"")
            took = time.monotonic() - began
            self.assertEqual((status, said["done"]), (200, True))
            events += said["events"]
            await sessions.close_all()
            return events, took, said
        events, took, said = asyncio.run(go())
        finals = [n for event in events if event["kind"] == "final" for n in numbers(event["text"])]
        return finals, took, said

    def end_line(self):
        [line] = self.lines("speechend")
        return line

    # -- late ------------------------------------------------------------------

    def late_batch(self, after):
        # the release comes 100 ms after the last word, and the model has heard everything but the last 500 ms
        audio = speech() + silence(100)
        finals, took, said = self.dictate(audio, behind_ms=500, late_after=after)
        self.assertEqual(finals, WORDS, "every word, once, in order")
        self.assertEqual(self.lines("speechlate"), [], "nothing came after the answer")
        line = self.end_line()
        self.assertEqual(line["fin_finals"], 2)
        self.assertGreaterEqual(took, after - 0.05, "the answer waited for the second batch")
        self.assertLess(took, after + 1.0)
        self.assertEqual(line["fin_held"], 1)
        # the words reach the log nowhere
        self.assertNotIn("3001", repr(self.notes))

    def test_a_second_batch_0_2_seconds_after_the_first_is_in_the_answer(self):
        self.late_batch(0.2)

    def test_a_second_batch_0_7_seconds_after_the_first_is_in_the_answer(self):
        self.late_batch(0.7)

    def test_a_second_batch_1_0_seconds_after_the_first_is_in_the_answer(self):
        self.late_batch(1.0)

    # -- normal ----------------------------------------------------------------

    def test_a_dictation_whose_first_final_holds_everything_is_answered_at_once(self):
        # the closing message is 2 s away: the answer does not wait for it
        finals, took, said = self.dictate(speech() + silence(100), closing_after=2.0)
        self.assertEqual(finals, WORDS)
        self.assertLess(took, 1.0)
        line = self.end_line()
        self.assertLess(line["answer_ms"], 1000)
        self.assertGreaterEqual(line["drain_ms"], 1900)
        self.assertEqual(line["fin_finals"], 1)
        self.assertNotIn("fin_held", line)
        self.assertEqual(self.lines("speechlate"), [])

    def test_a_long_quiet_stretch_before_the_release_is_answered_at_once(self):
        finals, took, said = self.dictate(speech() + silence(1500), closing_after=2.0)
        self.assertEqual(finals, WORDS)
        self.assertLess(took, 1.0)
        self.assertNotIn("fin_held", self.end_line())

    def test_a_tail_of_room_noise_is_no_word(self):
        # a noise 40 dB under the speech, for half a second
        finals, took, said = self.dictate(speech() + noise(30, 500), closing_after=2.0)
        self.assertEqual(finals, WORDS)
        self.assertLess(took, 1.0)
        self.assertNotIn("fin_held", self.end_line())

    def test_a_short_click_at_the_release_is_no_word(self):
        # as loud as the speech, for 30 ms
        finals, took, said = self.dictate(speech() + silence(200) + noise(3000, 30), closing_after=2.0)
        self.assertEqual(finals, WORDS)
        self.assertLess(took, 1.0)
        self.assertNotIn("fin_held", self.end_line())

    def test_no_audio_at_all_after_the_words_changes_nothing(self):
        finals, took, said = self.dictate(speech(), closing_after=2.0)
        self.assertEqual(finals, WORDS)
        self.assertLess(took, 1.0)

    # -- sound the provider never turns into words ---------------------------------

    def test_sound_after_the_last_word_that_is_never_words_waits_for_the_closing_message(self):
        # a cough: 400 ms as loud as the speech that the stand-in hears no word in; the closing message is 1 s away
        finals, took, said = self.dictate(speech() + silence(100) + noise(3000, 400), closing_after=1.0)
        self.assertEqual(finals, WORDS)
        self.assertGreater(took, 0.9, "the closing message is waited for, as before Dec 5")
        self.assertLess(took, 2.0)
        self.assertEqual(self.end_line()["fin_held"], 1)
        self.assertEqual(self.lines("speechlate"), [])

    def test_a_closing_message_that_never_comes_ends_the_wait_at_the_existing_limit(self):
        # not a holding session: END_WAIT, 3 s
        finals, took, said = self.dictate(speech() + silence(100) + noise(3000, 400), closing_after=6.0, hold=False)
        self.assertEqual(finals, WORDS)
        self.assertGreater(took, 2.8)
        self.assertLess(took, 4.5)
        self.assertNotIn("error", said)

    # -- other ---------------------------------------------------------------------

    def test_a_late_batch_on_a_page_that_says_got_is_handed_once(self):
        # the same case as a page that numbers its words (the Mac page and the phone's): each word once, by number
        audio = speech() + silence(100)
        self.far.behind_ms, self.far.force_delay = 500, 0.5

        async def go():
            sessions = speech_to_text.Sessions(self.note, lambda name: None)
            sid, busy = sessions.start(speech_to_text.PROVIDERS["assemblyai"], self.source, "m1", hold=True)
            events, seq, got = [], 0, 0
            for at in range(0, len(audio), PIECE):
                status, said = await sessions.audio(sid, seq, audio[at:at + PIECE], got=got)
                fresh = [e for e in said["events"] if e["n"] > got]
                events += fresh
                got = max([got] + [e["n"] for e in fresh])
                seq += 1
            status, said = await sessions.end(sid, seq, b"", got=got)
            events += [e for e in said["events"] if e["n"] > got]
            # an end sent again after the answer is answered from what is kept: nothing the page does not have
            again = await sessions.end(sid, seq, b"", got=max([got] + [e["n"] for e in events]))
            await sessions.close_all()
            return events, again
        events, again = asyncio.run(go())
        finals = [n for event in events if event["kind"] == "final" for n in numbers(event["text"])]
        self.assertEqual(finals, WORDS)
        self.assertEqual([e["n"] for e in events], sorted({e["n"] for e in events}))
        self.assertEqual(again[0], 410)
        self.assertEqual(again[1].get("events", []), [])

    def test_a_cartesia_end_waits_for_its_close_so_a_second_batch_is_in_its_answer(self):
        far = FakeCartesia("fake-cartesia-key-for-tests-" + secrets.token_hex(8))
        far.start()
        self.addCleanup(far.stop)
        patch = mock.patch.dict(os.environ, {"FACILITATOR_SPEECH_CARTESIA_URL": far.url})
        patch.start()
        self.addCleanup(patch.stop)
        # two finished phrases after the release, the second 0.7 s after the first, then the close
        far.on_close = [{"type": "turn.end", "transcript": "w1 w2"}, {"type": "turn.end", "transcript": "w3"}]
        far.close_delay = 0.7

        async def source(name):
            token = "made-up-token-" + secrets.token_hex(8)
            far.minted[token] = {"made": time.monotonic(), "life": 600}
            return token, None

        async def go():
            sessions = speech_to_text.Sessions(self.note, lambda name: None)
            sid, busy = sessions.start(speech_to_text.PROVIDERS["cartesia"], source, "m1", hold=True)
            status, said = await sessions.audio(sid, 0, bytes(PIECE))
            began = time.monotonic()
            status, said = await sessions.end(sid, 1, b"")
            took = time.monotonic() - began
            await sessions.close_all()
            return said, took
        said, took = asyncio.run(go())
        self.assertEqual([e["text"] for e in said["events"] if e["kind"] == "final"], ["w1 w2", "w3"])
        self.assertGreaterEqual(took, 0.65)
        self.assertEqual(self.lines("speechlate"), [])

if __name__ == "__main__":
    unittest.main()
