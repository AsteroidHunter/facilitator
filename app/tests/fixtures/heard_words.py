"""Words a stand-in provider hears in made-up audio, for the speech to text tests
of a line that dies mid-dictation (fake_assemblyai.py and fake_cartesia.py, with
hear set). No real speech is used: a test's audio says which word is spoken by
the value of its samples.

  a word      a run of samples all holding the word's number (1 to 32767), at
              least WORD_LEAST samples long; its times on the connection are the
              run's first and last sample, from the start of the audio sent on it
  silence     samples of 0
  a phrase    words with less than pause_ms of silence between them; pause_ms
              of silence after a word ends the phrase

Ear.feed(pcm) takes the audio as it comes in, in pieces of any size, and answers
the phrases it heard, as dicts {order, words, end}: words is [(number, start_ms,
end_ms)], end False for a phrase still being heard (each new word makes one) and
True once the pause has ended it. Ear.flush() ends the phrase being heard at once,
a word still being spoken included, as a provider does when told no more audio
comes, and answers it (None when no word was heard since the last phrase ended).

speak(numbers, ...) makes the audio of a dictation: each phrase's words, a gap
between words and a pause between phrases.

    ear = Ear(pause_ms=600)
    for phrase in ear.feed(pcm): ...
"""

from __future__ import annotations

import array
import sys

RATE = 16000                # samples a second, as the board sends
WORD_LEAST = 800            # samples (50 ms): a shorter run is no word, only the edge of one
PER_MS = RATE // 1000


def text_of(words) -> str:
    """A phrase's words as the stand-ins say them: w1 w2 w3."""
    return " ".join("w%d" % number for number, _, _ in words)


def samples(pcm: bytes) -> array.array:
    out = array.array("h")
    out.frombytes(pcm[:len(pcm) - len(pcm) % 2])
    if sys.byteorder == "big":
        out.byteswap()
    return out


class Ear:
    def __init__(self, pause_ms: int = 600) -> None:
        self.pause = pause_ms * PER_MS
        self.at = 0                 # samples heard so far on this connection
        self.value = 0              # the value of the run being heard
        self.run_from = 0           # where that run began
        self.words: list = []       # the phrase being heard
        self.order = 0              # the number of the phrase being heard
        self.quiet = 0              # samples of silence since the last word

    def _word_ended(self, out: list) -> None:
        if self.value and self.at - self.run_from >= WORD_LEAST:
            self.words.append((self.value, self.run_from // PER_MS, self.at // PER_MS))
            out.append({"order": self.order, "words": list(self.words), "end": False})

    def _phrase_ended(self, out: list) -> None:
        if self.words:
            out.append({"order": self.order, "words": list(self.words), "end": True})
            self.words = []
            self.order += 1

    def feed(self, pcm: bytes) -> list:
        out: list = []
        for value in samples(pcm):
            if value != self.value:
                self._word_ended(out)
                self.value, self.run_from = value, self.at
                if value:
                    self.quiet = 0
            self.at += 1
            if not self.value:
                self.quiet += 1
                if self.quiet == self.pause:
                    self._phrase_ended(out)
        return out

    def flush(self) -> dict | None:
        """The phrase being heard, ended now, with a word still being spoken
        counted when it is long enough; None when no word is waiting."""
        out: list = []
        self._word_ended(out)
        self.value, self.run_from = 0, self.at
        self._phrase_ended(out)
        return out[-1] if out and out[-1]["end"] else None


def speak(phrases, word_ms: int = 300, gap_ms: int = 200, pause_ms: int = 1000, lead_ms: int = 300) -> bytes:
    """The audio of a dictation: lead_ms of silence, then each phrase (a list of
    word numbers) with gap_ms between its words and pause_ms after it."""
    out = array.array("h")
    out.extend([0] * (lead_ms * PER_MS))
    for phrase in phrases:
        for at, number in enumerate(phrase):
            if at:
                out.extend([0] * (gap_ms * PER_MS))
            out.extend([number] * (word_ms * PER_MS))
        out.extend([0] * (pause_ms * PER_MS))
    if sys.byteorder == "big":
        out.byteswap()
    return out.tobytes()
