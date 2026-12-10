"""Speech to text: the providers the board hears through, and the listening
sessions its pages open (the speech routes in server.py).

While a page listens it sends the board its microphone's audio in short
pieces, and the board streams them to the provider with a token the
Facilitator app makes for that one session, good for 60 seconds (the board
holds no key: the keys are in the app, speech_line.py is the board's end of
the line the app opens to it); the words the provider sends back go to the
page in the answers to those pieces. The key never reaches the board, and
nothing heard is kept: no audio and no words are written anywhere, and a
log line says only the provider, the card, how long, how many bytes and how a
session ended. The one thing held at all is in the board's memory alone: the
words a page has not said it has (a stall's last words, and the words of an end
whose answer may have been lost), for STALL_KEEP seconds (HOLD_END for a page
that keeps every piece, below), then gone; and the audio since the provider's
last finished phrase, so that it can be sent again on a new connection when the
one it went on dies (the lines, below), let go of as each phrase is finished and
with the session.

Audio is always 16 kHz, 16-bit little-endian, mono PCM (AUDIO_RATE), which
every provider takes, so the pages make one format whatever the provider. The
providers are sent exactly that. A phone may send its audio as Opus, about a
tenth the size, when the board agrees at the start (audio=opus, answered
audio: "opus"); the board then turns each piece back into PCM before it goes on
(opus_audio.py, with the decoder macOS already has), in order, once, so the
provider gets what it would get from a page that sent PCM.

A provider is one entry in PROVIDERS, with

  name, title       its name in settings.json and on the routes, and the
                    name a page shows for it
  models            its live speech to text models, as ((value, name), ...):
                    the value its connection is opened with, in the
                    provider's own words, and the name a page shows for it.
                    The first is the one used until a person picks another
                    (the model the board used before there was a choice), so
                    a provider's list is the only place its models are named:
                    the routes, the Mac page and the phone's drawer all read it
                    (GET /speech), and model_of gives the one a session runs
  open(source, model[, languages])
                    a Stream, its connection already being made, on the model
                    (a value of models, never anything else). source(provider
                    name) is awaited for the session's token, as (token, None)
                    or (None, kind): the Stream asks it first, then opens the
                    socket with the token in its address and no key anywhere.
                    languages, handed only when the device said some (the
                    languages, below), are the ones the provider is told to
                    expect, as a hint that never stops another language

A Stream takes audio (send) from the moment it is made, holding what comes
before its connection is open; it is told when no more is coming (finish, its
"finish now": it then sends its last words and ends, and a release and a stall
both use it) or dropped (close), and puts its events on its queue: ("update",
text), the phrase heard so far, which replaces the one before it; ("final",
text), a finished phrase; ("error", kind); and ("done", None) once it has
ended.

The kinds a provider's failure is answered as, which the pages turn into their
own words: refused (the provider does not take the key), no-credit (the
account has run out), unreachable (the provider could not be reached, answered
with a server error or dropped the connection), no-app (the Facilitator app
that holds the keys did not answer within speech_line.NO_APP_WAIT) and failed (anything
else).

Adding a provider is one adapter class here (an Adapter subclass: its address, its
models, how it sends audio and the finish, and how it reads what comes back),
its token call in the app (desktop/electron/ts/pure/speech-mint.ts), its
stand-in in the tests, and one row in PROVIDERS.

The lines: a Stream's connection to the provider is one line, and every
provider runs its lines the same way (the Adapter class). A line can die without
closing: a Wi-Fi drop leaves the socket open with nothing ever coming back (Dec
8: the words of the last 76 seconds of a six-minute hold never reached
AssemblyAI, and nothing said so). So a write the provider does not take within
ws_client.WRITE_WAIT lets the line go, and a watchdog looks at it every
LINE_QUIET/16 seconds: once nothing has come from the provider for LINE_QUIET/4 it
pings it (a far end must answer), and once nothing has come for LINE_QUIET and
nothing written has moved on for as long (ws_client's look: a backlog that is
still going out is a slow line, not a dead one) it lets the line go. A line that
ends with no close of its own (1006: a drop, the watchdog, the write limit) is
lost, not failed: the stream logs speechlost, opens a new line with a new token,
sends on it the audio held since the last finished phrase (cut at the end of that
phrase's last word, from the times the provider gives its words; without them,
nothing on a line after the first, and on the first the audio written less what
the far end has not acknowledged and the provider's lead), the finish again if
it had gone, and logs
speechback. The page sees the words come as they would have. The first line
failing to open fails at once, as it always did; a new line that cannot get a
token or connect (the provider unreachable) is tried again after 0, 1, 2, 4 and
8 seconds, and five tries in a row with no words fail the stream as unreachable.
After a line was lost the end waits for the provider's closing message, not its
first final words, since the first may be one sent again; and so does an end
whose first final words leave sound after their last word in the audio kept (the
provider may be behind the audio it was sent, and give the rest as final words
after them: Dec 8, 3:00 PM, an end answered at the first, 0.7 s before the rest;
the end then waits for the words after them or the closing message, as before
Dec 5; a quiet stretch, room noise or a click after the last word is not sound,
see has_sound_after); and an end whose wait
runs out while no line is open fails the stream as unreachable, so the page says
it could not reach the provider rather than nothing. Every line is let go of
within LET_GO seconds: a dead one at once.

The languages: every provider here hears many languages and, told none,
guesses the language of each phrase, so a short phrase can come back in a
language nobody spoke (English heard as Hebrew, Dec 7). The page's own request
says the languages its device is set to, most preferred first (the
Accept-Language every browser and the app send by themselves), and the board
hands those the provider takes to it as a hint (languages_of): AssemblyAI is
told them in its contextual prompt, Cartesia's ink-preview in its language
hints. Both providers document these as a bias that keeps every other
language: a person may still dictate in any language the provider hears. A
device language the provider does not take is not sent, and no languages at
all is the session as before. Chinese set for Hong Kong or Macau is hinted as
Cantonese (yue), which both providers list apart from Mandarin (zh); no other
region of a device's language is read.
"""

from __future__ import annotations

import array
import asyncio
import contextlib
import json
import operator
import os
import re
import secrets
import sys
import time
import urllib.parse

import ws_client

try:
    import opus_audio
except ImportError:
    opus_audio = None

AUDIO_RATE = 16000                  # samples a second, 16-bit, one channel
TOTAL_END = 3610.0                  # seconds of a session: the pages stop at an hour (the sessions, below)
HELD_AHEAD = 30 * AUDIO_RATE * 2    # bytes of audio a session holds ahead of a piece still on its way (the sessions, below)
BACKLOG_SECONDS = 310               # seconds of audio a stream holds before the provider takes them; its own number, not
                                    # tied to TOTAL_END, which is the length of a whole dictation
HELD_MAX = BACKLOG_SECONDS * AUDIO_RATE * 2     # bytes a stream holds before the provider takes them: a backlog
                                    # that comes faster than this Mac's own upload can pass it on (a phone that kept
                                    # its pieces through a bad link, and sends them all at once) is never dropped; about
                                    # 9.9 MB, two sessions at most
CONNECT_TIMEOUT = 10.0              # seconds to open the provider's connection
ERROR_CODE = re.compile(r"[a-z0-9_]{1,64}")
FINISH = object()                   # the mark, in a stream's outgoing queue, that no more audio comes
UNDECODED_END = 50                  # Opus packets in a row that give no sound (1 s of audio) before the session is
                                    # ended as an audio error: the page then sends PCM from its next hold


def _seconds(name: str, default: float) -> float:
    """Seconds from the environment variable name, which only tests set; default otherwise."""
    try:
        seconds = float(os.environ.get(name) or default)
    except ValueError:
        return default
    return seconds if seconds > 0 else default


# the lines (see above)
LINE_QUIET = _seconds("FACILITATOR_SPEECH_LINE_QUIET", 8.0)    # seconds with nothing from the provider and nothing
                                    # written moving on before a line is let go; a ping goes after a quarter of it
LINE_PAUSES = (0.0, 1.0, 2.0, 4.0, 8.0)     # seconds before each try at a new line; this many tries in a row with
                                    # no words and the stream fails as unreachable
LET_GO = 2.0                        # seconds a line that is ending is given to say goodbye before it is cut
RESEND_PIECE = AUDIO_RATE * 2 // 10     # bytes of the held audio sent again at a time (100 ms)
# the sound left (Stream.sound_after): the audio is read in windows of SOUND_WINDOW samples (20 ms), and the audio
# after a final's last word holds sound when SOUND_RUN windows in a row (100 ms: a word is longer, a click shorter)
# are each at least SOUND_LEVEL of the amplitude (0.1: 20 dB under) of the loudest SOUND_RUN windows of the up to
# SOUND_LOOK windows (10 s) before it, the audio the final's words were made from
SOUND_WINDOW = AUDIO_RATE // 50
SOUND_RUN = 5
SOUND_LEVEL = 0.1
SOUND_LOOK = 500


def _error_code(body) -> str | None:
    """The machine-readable code in an error a provider sent, when it is one:
    a short lowercase word, never any of its other words."""
    try:
        said = json.loads(body) if isinstance(body, (bytes, str)) else body
    except ValueError:
        return None
    code = said.get("error_code") if isinstance(said, dict) else None
    return code if isinstance(code, str) and ERROR_CODE.fullmatch(code) else None


def default_model(provider) -> str | None:
    """The model a provider's sessions run until a person picks another: the
    first its models name. None for a provider that lists none."""
    models = getattr(provider, "models", ())
    return models[0][0] if models else None


def model_of(provider, saved) -> str | None:
    """The model a session on provider runs: the one saved when the provider
    still lists it, and otherwise its default, so a model a provider has
    retired (or one never saved) is never opened."""
    for value, _ in getattr(provider, "models", ()):
        if value == saved:
            return value
    return default_model(provider)


LANGUAGES_MOST = 6                  # languages a session is hinted at most: Cartesia's own limit on hints
LANGUAGE_TAG = re.compile(r"([A-Za-z]{2,3})((?:[-_][A-Za-z0-9]{1,8})*)", re.ASCII)
# a device's older or other codes for a language the providers name otherwise: Hebrew's old code, Norwegian
# Bokmal (the providers' Norwegian) and Filipino (Cartesia's Tagalog)
LANGUAGE_ALIASES = {"iw": "he", "nb": "no", "fil": "tl"}
# Chinese set for Hong Kong or Macau (zh-HK, zh-MO, zh-Hant-HK, which iPhones, browsers and the app send for
# Traditional Chinese there) is spoken as Cantonese, which both providers list as its own language (yue), and
# not as Mandarin (zh), which is what the bare code means to them
CANTONESE_REGIONS = frozenset(("hk", "mo"))


def _region_of(subtags: str) -> str:
    """The region a language tag names, lower case ("hk" for the "-Hant-HK" of zh-Hant-HK), or "" for none: its
    first two-letter subtag, before any single-letter one that starts an extension or private use."""
    for subtag in re.split(r"[-_]", subtags)[1:]:
        if len(subtag) == 1:
            break
        if len(subtag) == 2 and subtag.isalpha():
            return subtag.lower()
    return ""


def languages_of(header) -> tuple[str, ...]:
    """The languages a page's device is set to, from its request's
    Accept-Language: base codes in lower case (en for en-US), most preferred
    first, each once, at most LANGUAGES_MOST. Chinese set for Hong Kong or
    Macau is yue (Cantonese), and a bare Chinese beside it (zh, zh-Hant: the
    base a browser adds after a regional tag) is left out, so a device there
    is not taken for Mandarin; a Chinese set for any other place stays zh. A
    range with q=0 (not wanted), *, and anything not shaped as a language is
    left out; () for none."""
    if not isinstance(header, str):
        return ()
    weighed, bare, cantonese = [], [], False
    for place, part in enumerate(header.split(",")[:32]):
        tag, _, params = part.partition(";")
        shaped = LANGUAGE_TAG.fullmatch(tag.strip())
        if not shaped:
            continue
        weight = 1.0
        for param in params.split(";"):
            name, _, value = param.partition("=")
            if name.strip().lower() == "q":
                try:
                    weight = float(value)
                except ValueError:
                    weight = 0.0
        if not 0 < weight <= 1:
            continue
        code = shaped.group(1).lower()
        region = _region_of(shaped.group(0))
        if code == "zh" and region in CANTONESE_REGIONS:
            code, cantonese = "yue", True
        elif code == "zh" and not region:
            bare.append(len(weighed))
        weighed.append((-weight, place, LANGUAGE_ALIASES.get(code, code)))
    if cantonese:       # the bare Chinese a browser adds after zh-HK is the same setting, not a Mandarin one
        weighed = [entry for at, entry in enumerate(weighed) if at not in bare]
    found: list[str] = []
    for _, _, code in sorted(weighed):
        if code not in found:
            found.append(code)
    return tuple(found[:LANGUAGES_MOST])


def _powers(pcm):
    """The mean square of the 16-bit samples in each whole SOUND_WINDOW of pcm, one at a time."""
    samples = array.array("h")
    samples.frombytes(pcm[:len(pcm) - len(pcm) % 2])
    if sys.byteorder == "big":
        samples.byteswap()
    for at in range(0, len(samples) - SOUND_WINDOW + 1, SOUND_WINDOW):
        window = samples[at:at + SOUND_WINDOW]
        yield sum(map(operator.mul, window, window)) // SOUND_WINDOW


def has_sound_after(pcm, cut: int) -> bool:
    """Whether the audio of pcm after byte cut holds sound: SOUND_RUN windows in a row
    each at least SOUND_LEVEL of the amplitude of the loudest SOUND_RUN windows of the
    SOUND_LOOK before the cut (the audio a provider's words were made from). Quiet,
    room noise and a click are not sound; no audio before the cut, or none loud, says
    nothing is left (False)."""
    before = list(_powers(pcm[max(0, cut - SOUND_LOOK * SOUND_WINDOW * 2):cut]))
    spans = [sum(before[at:at + SOUND_RUN]) // SOUND_RUN for at in range(max(1, len(before) - SOUND_RUN + 1))]
    loudest = max(spans, default=0)
    if not loudest:
        return False
    floor, run = loudest * SOUND_LEVEL ** 2, 0
    for power in _powers(pcm[cut:]):
        run = run + 1 if power >= floor else 0
        if run >= SOUND_RUN:
            return True
    return False


class Stream:
    """One provider connection, as the sessions see it. A provider's own
    class runs the connection (_run) and calls _event and _fail."""

    def __init__(self) -> None:
        self.events: asyncio.Queue = asyncio.Queue()
        self.ended = asyncio.Event()
        self.failure: tuple[str, dict] | None = None     # (kind, fields for the log line)
        self.on_fail = None                              # called with (kind, fields) when it fails
        self.dropped = 0                                 # bytes of audio past HELD_MAX, not sent
        self._out: asyncio.Queue = asyncio.Queue()
        self._queued = 0
        self._finishing = False
        self._task: asyncio.Task | None = None
        self._finish_at: float | None = None             # when finish() was called (monotonic)
        self._marks: dict[str, float] = {}               # monotonic times of the end's steps, see mark()
        self._finals = 0                                 # final phrases that came after finish()
        self.answers_on_final = False                    # the end is answered at the first final words after finish() that leave no sound after them (AssemblyAI)
        self.words_after = asyncio.Event()               # set by those final words, see words_arrived()
        self.closing = asyncio.Event()                   # set by the provider's closing message (AssemblyAI's Termination), see closing_message()
        self._answered_at: float | None = None           # when the board answered the end (monotonic), see answered()
        self._late: list[float] = []                     # seconds after the answer each late final words came
        self._held = 0                                   # final words after finish() whose last word left sound after it (words_arrived)
        # the lines (see the module's header)
        self.line = 0                                    # the number of the line open or being opened, from 1
        self.resent = 0                                  # bytes of audio sent again on later lines
        self.on_line = None                              # called with (kind, fields) for speechlost and speechback
        self._kept = bytearray()                         # audio taken for the provider since its last finished phrase
        self._kept_at = 0                                # where _kept starts in the stream's audio, in bytes
        self._finish_taken = False                       # the finish has been taken for a line
        self._down = False                               # a line was lost and no new one has opened since

    def send(self, pcm: bytes) -> None:
        if self._finishing or self.ended.is_set():
            return
        if self._queued + len(pcm) > HELD_MAX:
            self.dropped += len(pcm)
            return
        self._queued += len(pcm)
        self._out.put_nowait(pcm)

    def finish(self) -> None:
        if not self._finishing:
            self._finishing = True
            self._finish_at = time.monotonic()
            self._out.put_nowait(FINISH)

    def mark(self, step: str, last: bool = False) -> None:
        """Notes when a step of the end happened, for the log only: nothing reads
        it to decide anything. Only steps after finish() are kept; the first
        time of a step stays unless last is set (the last final phrase)."""
        if self._finish_at is None:
            return
        if last or step not in self._marks:
            self._marks[step] = time.monotonic()
        if step == "final":
            self._finals += 1

    def timing(self) -> dict:
        """The end's times in milliseconds from finish(), for the end's log line:
        fin_sent_ms the finish went to the provider (ForceEndpoint and Terminate,
        or close), fin_final_ms the last final phrase after it, fin_term_ms the
        provider's Termination, fin_end_ms the stream counted as ended, and
        fin_finals how many final phrases came after the finish, and fin_held how
        many of them the answer went on waiting past for the words after them
        (words_arrived). Times and counts only; a step that did not happen is
        left out."""
        if self._finish_at is None:
            return {}
        out = {}
        for step, name in (("sent", "fin_sent_ms"), ("final", "fin_final_ms"),
                           ("term", "fin_term_ms"), ("end", "fin_end_ms")):
            if step in self._marks:
                out[name] = round((self._marks[step] - self._finish_at) * 1000)
        out["fin_finals"] = self._finals
        if self._held:
            out["fin_held"] = self._held
        return out

    def words_arrived(self, sound_left: bool = False) -> None:
        """Final words with text came. After finish() they end the wait for the
        provider's closing message, for a stream that answers on them, on its
        first line only: on a later one they may be words sent again, not the
        last; after the board has answered, they are only counted, for the log.
        sound_left: the audio after their last word holds sound the provider has
        not turned into words (sound_after), so these are not its last words:
        the wait goes on for the words after them, and ends at those, or at the
        closing message."""
        if self._answered_at is not None:
            self._late.append(time.monotonic() - self._answered_at)
        elif self._finish_at is not None and self.line <= 1:
            if sound_left:
                self._held += 1
            else:
                self.words_after.set()

    def closing_message(self) -> None:
        """The provider's closing message came, the last it sends: the end that
        waits for its last words has them all, without waiting for the socket
        to close."""
        self.closing.set()

    def sound_after(self, at: int) -> bool:
        """Whether the audio taken for the provider after byte at (of the stream's
        audio) holds sound, as has_sound_after reads it, against the audio kept before it."""
        cut = min(max(at - at % 2, self._kept_at), self._kept_at + len(self._kept)) - self._kept_at
        return has_sound_after(self._kept, cut)

    @property
    def lost_line(self) -> bool:
        """A line of this stream was lost (speechlost) and the audio is being sent
        again on a new one, or the new one is still being opened: the stream is
        behind, as a backlog handed to a provider all at once is (the sessions'
        HOLD_LOST_WAIT)."""
        return self._down or self.line > 1

    def give_up(self) -> None:
        """The end's wait is over: a stream that lost its line and has opened no
        new one since fails as unreachable, so the page says the provider could
        not be reached rather than nothing."""
        if self._down and not self.ended.is_set():
            self._fail("unreachable", reason="lost", lines=self.line)

    def lines(self) -> dict:
        """For the end's log line, when the stream ran more than one line: how
        many, and the milliseconds of audio sent again on them."""
        if self.line <= 1:
            return {}
        return {"lines": self.line, "resent_ms": round(self.resent * 1000 / (AUDIO_RATE * 2))}

    def _heard_to(self, at: int) -> None:
        """The provider has finished every phrase in the audio before byte at
        (of the stream's audio): what is kept before it is let go."""
        at = min(at - at % 2, self._kept_at + len(self._kept))
        if at > self._kept_at:
            del self._kept[:at - self._kept_at]
            self._kept_at = at

    def answered(self) -> None:
        """The board answered the end: later final words are late (late())."""
        if self._answered_at is None:
            self._answered_at = time.monotonic()

    def late(self) -> list[int]:
        """Milliseconds after the answer each final words with text came,
        for the log: counts and times only."""
        return [round(t * 1000) for t in self._late]

    async def last_words(self) -> None:
        """Returns when the provider's last words are in: the closing message
        (the stream ended), or for a stream that answers on them, the first
        final words after finish() that leave no sound after them (words_arrived),
        or its closing message, which is the last it sends (closing_message).
        No timer: the caller's own limit stays."""
        if not self.answers_on_final:
            await self.ended.wait()
            return
        waits = [asyncio.ensure_future(self.ended.wait()), asyncio.ensure_future(self.words_after.wait()),
                 asyncio.ensure_future(self.closing.wait())]
        try:
            await asyncio.wait(waits, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for wait in waits:
                wait.cancel()

    async def close(self) -> None:
        task = self._task
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._ended()

    async def _next_out(self):
        """The next audio, or FINISH, for the line open. Audio taken is kept
        until the provider has finished the phrase it is in (_heard_to), up to
        HELD_MAX, so a line that dies can have it sent again on the next."""
        item = await self._out.get()
        if item is FINISH:
            self._finish_taken = True
        else:
            self._queued -= len(item)
            self._kept += item
            if len(self._kept) > HELD_MAX:
                over = len(self._kept) - HELD_MAX
                del self._kept[:over]
                self._kept_at += over
        return item

    def _note_line(self, kind: str, **fields) -> None:
        """A line lost (speechlost) or a new one open (speechback), for the log: counts and times only."""
        if self.on_line is not None:
            self.on_line(kind, {k: v for k, v in fields.items() if v is not None})

    def _event(self, kind: str, text: str) -> None:
        if not self.ended.is_set():
            self.events.put_nowait((kind, text))

    def _fail(self, kind: str, **fields) -> None:
        if self.failure is not None or self.ended.is_set():
            return
        self.failure = (kind, {k: v for k, v in fields.items() if v is not None})
        self.events.put_nowait(("error", kind))
        if self.on_fail is not None:
            self.on_fail(kind, self.failure[1])

    def _ended(self) -> None:
        if not self.ended.is_set():
            self.mark("end")
            self.ended.set()
            self.events.put_nowait(("done", None))


# ---- Cartesia ------------------------------------------------------------------------
# The turn endpoint (Cartesia's Realtime STT, Auto): the model ends each
# phrase itself after a pause, sends the phrase as it grows in turn.update
# (the whole phrase so far, never revising what it already sent), and the
# finished phrase in turn.end. turn.start, turn.eager_end, turn.resume and
# connected say nothing the pages draw. Once the audio is all sent the board
# sends {"type": "close"} and reads until Cartesia closes the socket, since
# the last of the audio is only heard then.
# https://docs.cartesia.ai/api-reference/stt/turns/websocket.md
#
# The models this endpoint takes are ink-2 (stable) and ink-preview (Cartesia's
# newest, a preview that "can change without notice"), and both send the
# same turn events, the words in the same transcript field (ink-preview adds
# word timestamps and detected languages, which are not read), so the one
# adapter runs either, on the same query. ink-whisper is not listed: it is
# not a model of this endpoint but of the manual one (/stt/websocket), which
# sends transcript deltas and wants a finalize command, and so would need a
# reading loop of its own.
# https://docs.cartesia.ai/build-with-cartesia/stt/latest.md
# https://docs.cartesia.ai/build-with-cartesia/stt/older-models.md
# https://docs.cartesia.ai/use-the-api/stt/compare-endpoints.md
#
# The board holds no key. The app makes the session's access token (POST
# /access-token, the stt grant, 60 seconds: desktop/electron/ts/pure/speech-mint.ts),
# and the socket takes it as access_token in its query, the way Cartesia
# documents for a short-lived token, with no key header. A token call needs a key
# Cartesia takes, makes no audio, and is none of the things Cartesia charges credits
# for (model usage: text to speech, speech to text, infill, agents).
# https://docs.cartesia.ai/api-reference/auth/access-token.md
# https://docs.cartesia.ai/pricing.md
#
# What comes back on a failure (https://docs.cartesia.ai/use-the-api/api-errors.md):
# an HTTP status, with JSON naming an error_code (quota_exceeded when the
# credits have run out, concurrency_limited, ...) on a refused request or
# handshake, and on the socket an error event with status_code and
# error_code. 401 and 403 are a key Cartesia does not take; quota_exceeded
# (or a 402) is no credit; a 5xx, or no answer at all, is unreachable;
# anything else failed.
CARTESIA_URL = "https://api.cartesia.ai"    # FACILITATOR_SPEECH_CARTESIA_URL replaces it; only tests set it
CARTESIA_VERSION = "2026-08-14"
# the pause, in milliseconds, after which Cartesia ends a phrase. Each phrase
# comes back finished, with its own capital and full stop, so its least, 640,
# cut sentences up at every short pause; about 2 seconds keeps a sentence
# whole. Cartesia allows 640 to 11200 and defaults to 5600. A release does
# not wait out the pause: the close command flushes the phrase being heard.
CARTESIA_TURN_END_MS = 2000
# The languages (https://docs.cartesia.ai/use-the-api/stt/languages.md): both models
# detect the language by themselves. ink-preview takes language_hint, once per
# language, up to 6, base codes from its list of 44: "Language hints bias the
# model toward the languages you expect. The model can still transcribe other
# languages", and "Hints don't limit detection to the hinted languages". A code
# off the list closes the connection, so only listed ones are sent. ink-2 (English,
# French, Hindi, Japanese and Spanish) takes no hint and answers one with an
# error, so it is sent none.
CARTESIA_HINT_MODELS = ("ink-preview",)
CARTESIA_HINT_LANGUAGES = frozenset((
    "ar", "bg", "bn", "cs", "da", "de", "el", "en", "es", "fi", "fr", "gu", "he", "hi", "hu",
    "id", "it", "ja", "ka", "kn", "ko", "ml", "mr", "ms", "nl", "no", "or", "pa", "pl", "pt",
    "ro", "ru", "sk", "sv", "ta", "te", "th", "tl", "tr", "uk", "ur", "vi", "yue", "zh"))


def _kind(status: int | None, code: str | None) -> str:
    """The kind a provider's refusal is answered as, from its HTTP status and
    its error code."""
    if code == "quota_exceeded" or status == 402:
        return "no-credit"
    if status in (401, 403):
        return "refused"
    if status is None or status >= 500:
        return "unreachable"
    return "failed"


async def _token(source, name: str) -> tuple[str | None, str | None, dict]:
    """The session's token from source (awaited for the provider's name), as
    (token, None, {}), or (None, kind, fields for the log) with the kind the
    source gave: refused, no-credit, unreachable, no-app or failed. A source
    that raises, or that gives neither a token nor a kind, is failed. The
    token is held no longer than the connect step that follows, and written
    nowhere."""
    try:
        token, kind = await source(name)
    except asyncio.CancelledError:
        raise
    except Exception as error:
        return None, "failed", {"step": "token", "error": type(error).__name__}
    if isinstance(token, str) and token:
        return token, None, {}
    return None, kind if kind in ("refused", "no-credit", "unreachable", "no-app") else "failed", {"step": "token"}


class _Line:
    """One connection of a stream to its provider (the lines, in the module's
    header): its number from 1, where its audio starts in the stream's
    audio, and what has gone on it."""

    def __init__(self, number: int, start: int) -> None:
        self.number, self.start = number, start
        self.connection = None
        self.sent = 0               # bytes of audio written on it
        self.finish_sent = False    # the finish went on it
        self.words = False          # it handed out words (a phrase with text, heard so far or finished)
        self.lost: str | None = None    # why it was lost: quiet, write or dropped; None while it is not
        self.state: dict = {}       # the provider's own


class Adapter:
    """What every provider shares: a Stream run as a run of lines (the lines, in
    the module's header). A provider's class gives its name, title, models and
    socket_url, and

      _audio(connection, line, pcm)   sends audio (counting line.sent)
      _finish(connection, line)       sends what says no more audio comes
      _take(stream, line, event)      reads one JSON message from the provider,
                                      True once the line is done (its closing
                                      message, or a failure)
      _closed_kind(code)              the kind a close the provider made is
      _goodbye(connection, line)      says goodbye before the socket is closed
      _word_end(word)                 the end of one of a final's words, in ms
                                      on the line's audio; None without a time
      lead                            seconds of a provider's pause a final
                                      comes after, for a final with no times"""

    answers_on_final = False
    lead = 0.5

    def open(self, source, model: str | None = None, languages=()) -> Stream:
        stream = Stream()
        stream.answers_on_final = self.answers_on_final
        stream._task = asyncio.ensure_future(self._run(stream, source, model, tuple(languages)))
        return stream

    async def _run(self, stream: Stream, source, model: str | None = None, languages=()) -> None:
        tries = 0               # tries at a new line since a line last handed out words
        lost_at = None          # when the line that was open was lost (monotonic), for speechback
        try:
            while stream.failure is None:
                line = _Line(stream.line + 1, stream._kept_at)
                stream.line = line.number
                why = await self._line(stream, source, model, languages, line, lost_at)
                if why is None or stream.failure is not None:
                    return
                stream._down = True
                fields = {"why": why, "line": line.number,
                          "held_ms": round(len(stream._kept) * 1000 / (AUDIO_RATE * 2))}
                if line.connection is not None:
                    lost_at = time.monotonic()
                    fields["quiet_ms"] = round((lost_at - line.connection.heard_at) * 1000)
                stream._note_line("speechlost", **fields)
                if line.words:
                    tries = 0
                if tries >= len(LINE_PAUSES):
                    stream._fail("unreachable", reason="lost", lines=line.number)
                    return
                await asyncio.sleep(LINE_PAUSES[tries])
                tries += 1
        except asyncio.CancelledError:
            raise
        except Exception as error:
            stream._fail("failed", error=type(error).__name__)
        finally:
            stream._ended()

    async def _line(self, stream: Stream, source, model, languages, line: _Line, lost_at) -> str | None:
        """One line, from its token to its end: None once the stream is done
        with it (its closing message came, or it failed), or why it was lost.
        A line after the first that cannot get its token or connect for want of
        the provider is lost (token, connect) and tried again; any other
        refusal fails the stream, as does the first line's."""
        again = line.number > 1
        token, kind, fields = await _token(source, self.name)
        if token is None:
            if again and kind == "unreachable":
                return "token"
            stream._fail(kind, **fields)
            return None
        try:
            connection = await ws_client.connect(self.socket_url(model, token, languages), (),
                                                 timeout=CONNECT_TIMEOUT)
        except ws_client.Refused as refused:
            code = _error_code(refused.body)
            kind = _kind(refused.status, code)
            if again and kind == "unreachable":
                return "connect"
            stream._fail(kind, status=refused.status, code=code)
            return None
        except ws_client.Failed as failed:
            if again:
                return "connect"
            stream._fail("unreachable", reason=failed.reason)
            return None
        except ws_client.Unavailable:
            stream._fail("failed", reason="wsproto")
            return None
        del token
        line.connection = connection
        if stream.failure is not None:
            # the end gave up on it while it was being opened (give_up): nothing more goes on it
            connection.abort()
            return None
        if again:
            stream._down = False
            stream._note_line("speechback", line=line.number,
                              resent_ms=round(len(stream._kept) * 1000 / (AUDIO_RATE * 2)),
                              took_ms=round((time.monotonic() - lost_at) * 1000) if lost_at is not None else None)
        sending = asyncio.ensure_future(self._send(stream, line))
        watching = asyncio.ensure_future(self._watch(line))
        try:
            await self._read(stream, line)
        finally:
            for task in (sending, watching):
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
            await self._let_go(line)
        return line.lost

    async def _send(self, stream: Stream, line: _Line) -> None:
        """The audio held since the last finished phrase (none on a first
        line), then the audio as it comes, then the finish, which goes again on
        a new line if it had gone on the one before."""
        connection = line.connection
        with contextlib.suppress(ws_client.WebSocketError):
            line.start = stream._kept_at
            again = bytes(stream._kept)
            if again and line.number > 1:
                stream.resent += len(again)
            for at in range(0, len(again), RESEND_PIECE):
                await self._audio(connection, line, again[at:at + RESEND_PIECE])
            del again
            if not stream._finish_taken:
                while True:
                    item = await stream._next_out()
                    if item is FINISH:
                        break
                    await self._audio(connection, line, item)
            await self._finish(connection, line)
            line.finish_sent = True
            stream.mark("sent")

    async def _read(self, stream: Stream, line: _Line) -> None:
        connection = line.connection
        while True:
            message = await connection.recv()
            if message is None:
                code = connection.close_code
                if code == 1006:
                    # no close of its own: a drop, the watchdog or the write limit. Lost, not failed
                    line.lost = connection.lost or "dropped"
                elif not stream._finishing or code not in (1000, 1005):
                    # closed under a session nobody had finished, or with an error code
                    stream._fail(self._closed_kind(code), close=code)
                return
            if not isinstance(message, str):
                continue
            try:
                event = json.loads(message)
            except ValueError:
                continue
            if isinstance(event, dict) and self._take(stream, line, event):
                return

    @staticmethod
    async def _watch(line: _Line) -> None:
        """Lets the line go once nothing has come from the provider for
        LINE_QUIET and nothing written has moved on for as long, pinging the
        provider once nothing has come for a quarter of it."""
        connection = line.connection
        pinged = 0.0
        while connection.open:
            await asyncio.sleep(LINE_QUIET / 16)
            connection.look()
            now = time.monotonic()
            quiet = now - connection.heard_at
            if quiet >= LINE_QUIET and now - connection.moved_at >= LINE_QUIET:
                connection.abort("quiet")
                return
            if quiet >= LINE_QUIET / 4 and now - pinged >= LINE_QUIET / 4:
                connection.ping()
                pinged = now

    async def _let_go(self, line: _Line) -> None:
        """A dead line is cut at once; any other says goodbye and is closed,
        within LET_GO seconds, and cut after."""
        connection = line.connection
        if line.lost is not None or connection.close_code == 1006:
            connection.abort()
            return
        try:
            async with asyncio.timeout(LET_GO):
                with contextlib.suppress(ws_client.WebSocketError):
                    await self._goodbye(connection, line)
                await connection.close(wait=0)
        except asyncio.CancelledError:
            connection.abort()
            raise
        except Exception:
            connection.abort()

    def _heard(self, stream: Stream, line: _Line, event: dict) -> bool:
        """A finished phrase came: the audio kept before the end of its last
        word is let go. Without times, nothing is let go on a line after the
        first (its audio went in one burst, so what was written says nothing of
        what was heard; a second drop may then send a phrase again rather than
        lose one), and on the first line the audio written, less what the far
        end has not acknowledged and the provider's lead. Answers whether sound
        is left after the last word, once the end is under way and the board
        has not answered it: on the first line, cut by the final's own word
        times (has_sound_after), since the provider may still have words in
        audio it was sent and has not got to; False otherwise."""
        words = event.get("words")
        end = self._word_end(words[-1]) if isinstance(words, list) and words and isinstance(words[-1], dict) else None
        if end is not None:
            at = line.start + int(end * AUDIO_RATE * 2 / 1000)
        elif line.number > 1:
            return False
        else:
            waiting = line.connection.waiting() if line.connection is not None else 0
            at = line.start + max(0, line.sent - waiting - int(self.lead * AUDIO_RATE) * 2)
        left = (self.answers_on_final and end is not None and line.number <= 1 and stream._finish_at is not None
                and stream._answered_at is None and stream.sound_after(at))
        stream._heard_to(at)
        return left

    @staticmethod
    def _word_end(word: dict) -> float | None:
        return None

    async def _goodbye(self, connection, line: _Line) -> None:
        return None


def _number(value) -> float | None:
    """A time a provider gave, when it is a number that is not negative."""
    if isinstance(value, (int, float)) and not isinstance(value, bool) and value >= 0:
        return float(value)
    return None


class Cartesia(Adapter):
    name = "cartesia"
    title = "Cartesia"
    # (value, name): ink-2 first, which is what the board used before there was a choice
    models = (("ink-2", "Ink 2"), ("ink-preview", "Ink Preview"))
    # a phrase ends after CARTESIA_TURN_END_MS of quiet, so its turn.end comes that long after its last word:
    # without word times (ink-2) the audio sent again on a new line starts this far before what was sent,
    # and a little more, since a line that is slow to answer (the audio acknowledged late, the final's trip
    # back late) lets a final pass the last phrase's audio: a delay of 3 s on the line was proven with this value
    lead = 3.0

    @staticmethod
    def base() -> str:
        return (os.environ.get("FACILITATOR_SPEECH_CARTESIA_URL") or CARTESIA_URL).rstrip("/")

    def socket_url(self, model: str | None = None, token: str | None = None, languages=()) -> str:
        """The socket's address on a model, with the session's token in its
        query when one is given (never logged: only the connect step has it),
        and on ink-preview a language_hint for each of the device's languages
        it lists."""
        base = self.base()
        scheme, _, rest = base.partition("://")
        model = model_of(self, model)
        hints = [code for code in languages if code in CARTESIA_HINT_LANGUAGES] if model in CARTESIA_HINT_MODELS else []
        return (("wss" if scheme == "https" else "ws") + "://" + rest + "/stt/turns/websocket"
                + f"?model={model}&encoding=pcm_s16le&sample_rate={AUDIO_RATE}"
                + f"&cartesia_version={CARTESIA_VERSION}&turn_end_timeout_ms={CARTESIA_TURN_END_MS}"
                + "".join(f"&language_hint={code}" for code in hints[:LANGUAGES_MOST])
                + (f"&access_token={urllib.parse.quote(token, safe='')}" if token else ""))

    @staticmethod
    async def _audio(connection, line: _Line, pcm: bytes) -> None:
        await connection.send_bytes(pcm)
        line.sent += len(pcm)

    @staticmethod
    async def _finish(connection, line: _Line) -> None:
        await connection.send_text('{"type": "close"}')

    @staticmethod
    def _closed_kind(code) -> str:
        return "failed"

    @staticmethod
    def _word_end(word: dict) -> float | None:
        end = _number(word.get("end"))         # seconds, on ink-preview
        return None if end is None else end * 1000

    def _take(self, stream: Stream, line: _Line, event: dict) -> bool:
        kind, text = event.get("type"), event.get("transcript")
        if kind == "turn.update" and isinstance(text, str):
            stream._event("update", text)
            line.words = line.words or bool(text.strip())
        elif kind == "turn.end" and isinstance(text, str):
            stream.mark("final", last=True)
            self._heard(stream, line, event)
            if text.strip():
                stream._event("final", text)
                line.words = True
            else:
                stream._event("update", "")
        elif kind == "error":
            status = event.get("status_code")
            status = status if isinstance(status, int) and not isinstance(status, bool) else None
            code = _error_code(event)
            stream._fail(_kind(status, code), status=status, code=code)
            return True
        return False


# ---- AssemblyAI ----------------------------------------------------------------------
# The v3 streaming socket, on the model the person picked (speech_model; the
# three models it lists are below). A Turn message holds the phrase heard so
# far in its transcript, each one replacing the one before for the same
# turn_order; end_of_turn marks the phrase finished, and the final comes
# formatted (turn_is_formatted always matches end_of_turn), with its own
# capitals and punctuation, so format_turns, which is for the older Universal
# Streaming model, is not sent. Begin, SpeechStarted and Heartbeat say nothing
# the pages draw. When the audio is all sent the board sends ForceEndpoint,
# which ends the phrase being heard at once with its final, then Terminate,
# which flushes what is left and is answered by Termination, after which
# AssemblyAI closes the socket with 1000; the board reads until Termination,
# since closing sooner drops the last words. A session is billed for as long
# as its socket is open, so one dropped before that (the key removed, the
# board stopping) is sent Terminate too.
# https://www.assemblyai.com/docs/streaming/select-the-speech-model.md
# https://assemblyai.com/docs/streaming/api-spec/streaming-websocket.md
# https://www.assemblyai.com/docs/streaming/message-sequence
#
# The models are the three AssemblyAI's documentation lists for this socket
# (select-the-speech-model): universal-3-6-pro, the one the board used before
# there was a choice; assemblyai-stt-3-7-realtime-agent, "the most accurate
# model for voice agents"; and assemblyai-stt-3-7-realtime, for notetakers and
# ambient transcription. All three take the same query, the same audio pieces,
# the same Turn, ForceEndpoint, Terminate and Termination messages and the same
# error codes, so the one adapter runs any of them with no change in what it
# sends; the differences AssemblyAI documents do nothing here
# (https://assemblyai.com/docs/streaming/turn-detection.md): manual mode, which
# only the agent model takes, is not asked for; on assemblyai-stt-3-7-realtime a
# ForceEndpoint sent with no turn in progress gets no reply and, as on any
# model, Terminate ends the session, which is what the board waits for; an
# empty final (background noise on that model, or the empty final a
# ForceEndpoint gets on the agent model when no word was said since the last
# final) is read as no words; and its first partial comes later (about 0.8 s
# after speech starts). The older Universal-Streaming models are not listed:
# AssemblyAI replaced them with assemblyai-stt-3-7-realtime, and they used
# format_turns, which this adapter does not send.
#
# Audio goes in pieces of 20 to 1000 ms (50 to 100 ms recommended): a piece
# outside that closes the session with 3007, so the audio the board is handed
# in pieces of any size is sent on in ASSEMBLYAI_CHUNK bytes, with a last
# piece of at least ASSEMBLYAI_CHUNK_LEAST bytes. Audio may come faster than
# real time (a backlog once the connection opens): AssemblyAI throttles it to
# about 1.25 times real time and ends the session with 3007 only once more than
# five minutes of audio are buffered ahead of it, which the pages' pieces never
# reach, so this adapter does not pace what it sends.
#
# The board holds no key. The app makes the session's temporary streaming token
# (POST /v1/token on the token host, the key in Authorization, 60 seconds:
# desktop/electron/ts/pure/speech-mint.ts), and the socket takes it as token in
# its query, with no key header. A token call needs a key AssemblyAI takes,
# opens no session and so sends no audio, and streaming is billed by how long a
# session's socket is open.
# https://assemblyai.com/docs/temporary-tokens.md
# https://www.assemblyai.com/pricing
#
# What comes back on a failure
# (https://www.assemblyai.com/docs/streaming/common-session-errors-and-closures):
# an Error message {type, error_code, error} and then the socket closed with
# error_code as its close code. 1008 is a connection AssemblyAI will not take:
# "Insufficient funds" is no credit, "Too many concurrent sessions" (its limit
# on sessions started in a minute) is failed, and every other 1008 (a missing,
# invalid or disabled key, billing not set up) is a key it does not take.
# 1011 and 3005 are errors of its own, so unreachable; 3006 (a message it
# could not read or an inactivity timeout), 3007 and 3008 (a session past three
# hours) are failed. A handshake it refuses with an HTTP status is answered as
# Cartesia's is, and a connection that simply stops is replaced, its audio since
# the last finished phrase sent again (the lines, in the module's header), and
# unreachable only once a new one cannot be had.
ASSEMBLYAI_STREAM_URL = "https://streaming.assemblyai.com"   # FACILITATOR_SPEECH_ASSEMBLYAI_URL replaces it; only tests set it
ASSEMBLYAI_CHUNK = AUDIO_RATE * 2 // 10         # bytes in 100 ms of audio
ASSEMBLYAI_CHUNK_LEAST = AUDIO_RATE * 2 // 20   # bytes in 50 ms: the shortest last piece sent
ASSEMBLYAI_FORCE = '{"type": "ForceEndpoint"}'
ASSEMBLYAI_TERMINATE = '{"type": "Terminate"}'
# The languages (https://assemblyai.com/docs/streaming/multilingual-transcription.md):
# "Streaming is multilingual by default", every model here hearing 32 languages,
# Hebrew among them, and a session told no language "code-switches natively
# across all supported languages", which is how English came back as Hebrew. Its
# language_codes is not used: it is the one to pass "when you know the session is
# in one language", and "If a session could be in any of several languages,
# omit language_codes instead of listing them", since "With more than one code,
# speech in one listed language can come out in another, sometimes translated".
# A dictation may be in any language. The device's languages go instead in the
# contextual prompt, the way the docs give for naming the languages to expect
# (https://assemblyai.com/docs/streaming/prompting-and-keyterms.md, "Specifying
# the language": "For multilingual audio, name all expected languages", the
# prompt written in English, saying only what the language is). The prompt is
# context, not a rule: "context that turns out to be irrelevant or only partially
# applicable does not cause the model to insert words that weren't spoken", so
# another language is still heard as itself. A code off the 32 is not named.
ASSEMBLYAI_LANGUAGES = {
    "af": "Afrikaans", "ar": "Arabic", "yue": "Cantonese", "ca": "Catalan", "da": "Danish", "nl": "Dutch",
    "en": "English", "et": "Estonian", "fi": "Finnish", "fr": "French", "gl": "Galician", "de": "German",
    "he": "Hebrew", "hi": "Hindi", "it": "Italian", "ja": "Japanese", "ko": "Korean", "zh": "Mandarin",
    "mr": "Marathi", "no": "Norwegian", "nn": "Norwegian Nynorsk", "fa": "Persian", "pt": "Portuguese",
    "ro": "Romanian", "ru": "Russian", "es": "Spanish", "sv": "Swedish", "tr": "Turkish", "ur": "Urdu",
    "vi": "Vietnamese", "xh": "Xhosa", "zu": "Zulu"}


def assemblyai_prompt(languages) -> str:
    """The contextual prompt that names the device's languages AssemblyAI
    hears, most preferred first ("Dictated message, usually in English."), or
    "" when it hears none of them."""
    names = [ASSEMBLYAI_LANGUAGES[code] for code in languages if code in ASSEMBLYAI_LANGUAGES][:LANGUAGES_MOST]
    if not names:
        return ""
    said = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " or " + names[-1]
    return f"Dictated message, usually in {said}."


def _assemblyai_kind(code, said) -> str:
    """The kind an AssemblyAI close or Error message is answered as, from its
    code and, for a 1008, the fixed words of its error."""
    if code == 1008:
        said = said.lower() if isinstance(said, str) else ""
        if "insufficient funds" in said:
            return "no-credit"
        if "too many concurrent sessions" in said:
            return "failed"
        return "refused"
    if code in (1011, 3005):
        return "unreachable"
    return "failed"


class AssemblyAI(Adapter):
    name = "assemblyai"
    title = "AssemblyAI"
    # (value, name), the names as AssemblyAI's documentation gives them; the one the board used
    # before there was a choice first
    models = (("universal-3-6-pro", "Universal-3.6 Pro Realtime"),
              ("assemblyai-stt-3-7-realtime-agent", "AssemblyAI-STT-3.7-Realtime-Agent"),
              ("assemblyai-stt-3-7-realtime", "AssemblyAI-STT-3.7-Realtime"))
    answers_on_final = True
    # a final with no word times (it gives them on every model) is taken to come this long after its last word
    lead = 0.5

    @staticmethod
    def _host() -> str:
        """The address of the streaming socket."""
        return (os.environ.get("FACILITATOR_SPEECH_ASSEMBLYAI_URL") or ASSEMBLYAI_STREAM_URL).rstrip("/")

    def socket_url(self, model: str | None = None, token: str | None = None, languages=()) -> str:
        """The socket's address on a model, with the session's token in its
        query when one is given (never logged: only the connect step has it),
        and a prompt naming the device's languages it hears (assemblyai_prompt)."""
        scheme, _, rest = self._host().partition("://")
        prompt = assemblyai_prompt(languages)
        return (("wss" if scheme == "https" else "ws") + "://" + rest + "/v3/ws"
                + f"?speech_model={model_of(self, model)}&encoding=pcm_s16le&sample_rate={AUDIO_RATE}"
                + (f"&prompt={urllib.parse.quote(prompt, safe='')}" if prompt else "")
                + (f"&token={urllib.parse.quote(token, safe='')}" if token else ""))

    @staticmethod
    async def _audio(connection, line: _Line, pcm: bytes) -> None:
        held = line.state.setdefault("held", bytearray())
        held += pcm
        while len(held) >= ASSEMBLYAI_CHUNK:
            await connection.send_bytes(bytes(held[:ASSEMBLYAI_CHUNK]))
            del held[:ASSEMBLYAI_CHUNK]
            line.sent += ASSEMBLYAI_CHUNK

    @staticmethod
    async def _finish(connection, line: _Line) -> None:
        held = line.state.get("held")
        if held:
            await connection.send_bytes(bytes(held).ljust(ASSEMBLYAI_CHUNK_LEAST, b"\0"))
            line.sent += len(held)
            held.clear()
        await connection.send_text(ASSEMBLYAI_FORCE)
        line.state["terminate"] = True
        await connection.send_text(ASSEMBLYAI_TERMINATE)

    @staticmethod
    async def _goodbye(connection, line: _Line) -> None:
        # billed while the socket is open: a line ended before its finish is told to terminate
        if not line.state.get("terminate"):
            await connection.send_text(ASSEMBLYAI_TERMINATE)

    @staticmethod
    def _closed_kind(code) -> str:
        return _assemblyai_kind(code, None)

    @staticmethod
    def _word_end(word: dict) -> float | None:
        return _number(word.get("end"))         # ms from the start of the line's audio

    def _take(self, stream: Stream, line: _Line, event: dict) -> bool:
        kind = event.get("type")
        if kind == "Turn":
            text, order = event.get("transcript"), event.get("turn_order")
            if not isinstance(text, str):
                return False
            if event.get("end_of_turn") is True and event.get("turn_is_formatted") is True:
                if order is not None and order == line.state.get("finished", object()):
                    return False        # a phrase already handed out, said again
                line.state["finished"] = order
                stream.mark("final", last=True)     # after the repeat check: a repeat is no new phrase
                left = self._heard(stream, line, event)
                if text.strip():
                    stream._event("final", text)
                    stream.words_arrived(left)
                    line.words = True
                else:
                    stream._event("update", "")
            else:
                stream._event("update", text)
                line.words = line.words or bool(text.strip())
        elif kind == "Termination":
            stream.mark("term")
            stream.closing_message()
            return True
        elif kind == "Error":
            code = event.get("error_code")
            code = code if isinstance(code, int) and not isinstance(code, bool) else None
            stream._fail(_assemblyai_kind(code, event.get("error")), close=code)
            return True
        return False


PROVIDERS = {"cartesia": Cartesia(), "assemblyai": AssemblyAI()}


# ---- the sessions ----------------------------------------------------------------------
# One session is one hold of the space bar or the paperclip: one connection
# to the provider, opened at /speech/start and closed after the last words.
# The page numbers its pieces of audio (seq, from 0) and sends each again until
# the board has answered it, so a link that freezes for seconds loses nothing: a
# piece that comes ahead of one still on its way is held, up to HELD_AHEAD bytes
# of audio, and past that the missing piece is given up on. A session ends when
# the page says so (end), the provider fails, no audio has come for IDLE_END (a
# page that went away for good), or it has run TOTAL_END in all (a key held down
# that nobody let go of); and every one ends when the board stops. The end waits
# up to GAP_WAIT for the pieces before it, then up to END_WAIT for the
# provider's last words.
#
# A page that keeps every piece until it is answered, and sends them in order
# with a time limit and a resend, says so when it starts one (hold=1), and its
# session holds: the end waits for the pieces before it for as long as audio
# keeps coming within HOLD_END (an end that says skip, which a page sends when it
# has given up, waits for none), the provider's last words are waited for up to
# HOLD_LAST_WAIT (HOLD_LOST_WAIT when the line to the provider was lost and the
# audio sent again on a new one: that backlog takes longer to be heard), the
# session is ended for want of audio after HOLD_END and not
# IDLE_END, its words are kept HOLD_END and not STALL_KEEP, and TOTAL_END caps
# the audio it has taken, not the time it has been open (a link that carries half
# of real time takes twice as long to carry a dictation, and the session ends as
# a stall ends, its last words kept, never dropped). The page's own give-up is
# inside that wait, and it is told the seconds. A session without it is
# handled as it always was.
#
# A page that asks for it (audio=opus at the start) and is answered audio: "opus" sends
# each piece as Opus packets, every packet led by its length in two bytes, in place of
# PCM. The pieces keep their numbers and their order, and are decoded in that order, once,
# when they are taken in order (_flush): the audio a piece stands for is counted in the
# PCM it makes, so HELD_AHEAD, the cap and the log's bytes mean seconds of audio whatever
# the format. A piece that cannot be decoded gives nothing and the packets after it
# decode as they do; UNDECODED_END of them in a row end the session with the error kind
# audio.
#
# A page that says which words it has (got, the highest word number it has
# applied in unbroken order) is handed every word above it in each answer, so an
# answer lost on the way loses no words: the page applies them by number and
# ignores one it has. For such a page the words of an end are kept, in memory
# only, for STALL_KEEP seconds, and an end or a piece sent again after the
# session is gone is answered 410 {kind: ended, events, done: true} with the
# events above its got. A page that does not say got is answered as it always
# was.
#
# A session ended for want of audio is ended as a release ends it, so its
# provider's last words are not lost with it: the provider is told no more audio
# comes and its last words are waited for, up to END_WAIT, and kept for
# STALL_KEEP seconds, in memory only. The page's next post on that session, an
# audio piece or the end, whichever it makes first, is answered 410 {kind: ended}
# with them (for a page that says got, the events above its got; for one that
# does not, the words the page has not been handed, the whole phrase in place of
# the faint words it shows), and so is every later one until they are let go, so
# a lost answer does not lose them.
#
# A page listens once at a time, and a page that says who it is at the start (page,
# its own name for itself, new at each load, and press, the number of this press on
# it, counting up) has every session it started with a lower number ended there,
# before the start is counted against MOST_SESSIONS (_replace): whatever it was going
# to send them has come or never will. One whose end is already running stays counted
# until that end answers, which is right after. A link that drops the start's answer leaves a
# session the page never learned of, and one that drops the end a page sends for a
# press that recorded nothing leaves one the board was never told of, and either
# would otherwise hold its place until HOLD_END had passed with no audio, turning the
# page's own next presses away as busy. A start that comes late, after one with a
# higher number from the same page, ends nothing of the newer one's. A page that says
# nothing of itself is handled as it always was.

MOST_SESSIONS = 2        # at once: the Mac and the phone
IDLE_END = 30.0          # seconds without audio before a session is ended
END_WAIT = 3.0           # seconds the provider is waited for at the end, for its last words
GAP_WAIT = 8.0           # seconds /speech/end waits first for pieces still on their way
STALL_KEEP = 30.0        # seconds the words a page may not have are kept
HOLD_END = 120.0         # a holding session: seconds without audio before it is ended, and seconds its words are
                         # kept. Cartesia reportedly hangs up a socket idle for about 3 minutes, and
                         # a session that waits longer would end with its provider failing
HOLD_LAST_WAIT = 30.0    # a holding session: seconds the provider is waited for at the end, for its last words,
                         # in place of END_WAIT. A provider that was handed a backlog all at once (AssemblyAI
                         # takes audio faster than real time at about 1.25 times it) is catching up when the
                         # end comes, and answers with its last words later than usual; one that is healthy
                         # answers in about half a second, so only a slow one is waited for
HOLD_LOST_WAIT = 45.0    # the same wait for a holding session whose line to the provider was lost (the lines,
                         # above): the new line is handed the audio held since the last finished phrase all at
                         # once, and at about 1.25 times real time a dictation of half a minute needs most of
                         # half a minute more (Dec 9, 8:20 PM: 31.3 s of sound sent again 7.8 s after the loss,
                         # and the 30 s ran out before its final words came). Counted, like HOLD_LAST_WAIT,
                         # from the moment the provider is told no more audio comes; a line lost during the
                         # wait counts too. Every other end keeps HOLD_LAST_WAIT
REAP_EVERY = 1.0         # seconds between the reaper's looks


class Session:
    def __init__(self, sid: str, provider, box: str, stream: Stream, now: float, hold: bool = False,
                 decoder=None, page: str = "", press: int = 0) -> None:
        self.id, self.provider, self.box, self.stream = sid, provider, box, stream
        self.hold = hold                 # the page keeps every piece until it is answered (see above)
        self.page, self.press = page, press     # the page that started it and its press there ("" for one that does not say)
        self.decoder = decoder           # turns Opus pieces into PCM, for a session that takes Opus
        self.audio = "opus" if decoder is not None else "pcm"      # the format of the pieces the page sends
        self.wire = 0                    # bytes of Opus taken, for a session that takes it
        self.next = 0                    # the seq of the piece wanted next
        self.skipped = 0                 # pieces never received, given up on
        self.gap_ms = 0                  # how long the end waited for the pieces before it
        self.end_seq: int | None = None  # the seq of the end, once it has come
        self.gave_up = False             # a holding end gave up waiting for the pieces before it
        self.held: dict[int, bytes] = {}
        self.span: dict[int, int] = {}   # the bytes of PCM each held piece stands for
        self.started = self.heard = now
        self.bytes = 0
        self.count = 0                   # events handed out, which numbers them
        self.got: int | None = None      # the highest word number the page says it has; None for a page that does not say
        self.unacked: list[dict] = []    # events handed out past got, repeated until the page has them
        self.error: str | None = None
        self.ending = False
        self.release: asyncio.Task | None = None    # the end, while it runs
        self.taken = asyncio.Event()     # set whenever pieces are taken in order


class Stalled:
    """What is kept of a session that is gone, for a page that may not have
    all its words: the provider's last words of a session ended for want of
    audio, once the wait for them is over (done), and for a page that says got
    the events above it (events), of a session ended by the page's end as well
    (released), until the keep runs out."""

    def __init__(self) -> None:
        self.words = ""
        self.events: list[dict] = []
        self.tracks = False              # the page said got: events, not words
        self.released = False
        self.error: str | None = None    # why the provider could not be reached, for the page's retried end
        self.done = asyncio.Event()
        self.task: asyncio.Task | None = None
        self.timer: asyncio.TimerHandle | None = None


def _words(events: list[dict]) -> str:
    """The words of events not yet handed out, as one run of text: each
    finished phrase, then the phrase being heard when the last of them is an
    update. Every event stands in place of the phrase heard so far, so these
    words stand in place of the faint words a page shows."""
    said: list[str] = []
    heard = ""
    for event in events:
        text = str(event.get("text") or "").strip()
        if event["kind"] == "final":
            if text:
                said.append(text)
            heard = ""
        else:
            heard = text
    if heard:
        said.append(heard)
    return " ".join(said)


class Sessions:
    """The open sessions, on the board's loop. note(level, kind, box,
    **fields) writes a log line ("info" or "error"); refused(provider name)
    is told when the app's token call for a session says the provider no longer
    takes the key it holds (a refusal at the socket is not that: the token was
    made a moment before)."""

    def __init__(self, note, refused, *, most: int = MOST_SESSIONS, held_ahead: int = HELD_AHEAD,
                 idle: float = IDLE_END, total: float = TOTAL_END, end_wait: float = END_WAIT,
                 gap_wait: float = GAP_WAIT, reap_every: float = REAP_EVERY, keep: float = STALL_KEEP,
                 hold_end: float = HOLD_END, hold_last_wait: float = HOLD_LAST_WAIT,
                 hold_lost_wait: float = HOLD_LOST_WAIT, clock=time.monotonic) -> None:
        self.note, self.refused = note, refused
        self.most, self.held_ahead, self.idle, self.total = most, held_ahead, idle, total
        self.end_wait, self.gap_wait, self.reap_every, self.clock = end_wait, gap_wait, reap_every, clock
        self.keep = keep
        self.hold_end, self.hold_last_wait, self.hold_lost_wait = hold_end, hold_last_wait, hold_lost_wait
        self.open: dict[str, Session] = {}
        self.stalled: dict[str, Stalled] = {}
        self._releases: set = set()
        self._reaper: asyncio.Task | None = None
        self._closing: set = set()

    def start(self, provider, source, box: str, hold: bool = False,
              audio: str = "pcm", model: str | None = None,
              page: str = "", press: int = 0, languages=()) -> tuple[str | None, str | None]:
        """(the new session's id, None), or (None, busy) with MOST_SESSIONS open.
        source: awaited by the session's own connect step for its token, as
        (token, None) or (None, kind) (see the adapters), so each session, and
        each connection it ever opens, asks for a token of its own.
        model: the provider's model the session runs on (model_of), and the
        provider's default when none is given.
        hold: the page keeps every piece until it is answered (see above).
        audio: "opus" when the page sends Opus packets; the session takes them
        only if a decoder can be made, and otherwise takes PCM, which the page
        is told (the session's audio).
        page, press: the page's own name for itself and the number of this press
        on it; the sessions the same page started with a lower number are ended
        first (_replace), so they hold no place, except one whose end is already running:
        it stays counted until that end answers. "" for a page that does not say.
        languages: the page's device's languages (languages_of), handed to the
        provider as a hint only when there are some, so a provider that takes
        none is opened as before."""
        if page:
            for older in [s for s in self.open.values() if s.page == page and s.press < press]:
                self._replace(older)
        if len(self.open) >= self.most:
            return None, "busy"
        decoder = None
        if audio == "opus" and opus_audio is not None:
            try:
                decoder = opus_audio.Decoder()
            except Exception:
                decoder = None
        sid = secrets.token_hex(16)
        model = model_of(provider, model)
        try:
            stream = provider.open(source, model, tuple(languages)) if languages else provider.open(source, model)
        except BaseException:
            if decoder is not None:
                decoder.close()
            raise
        session = Session(sid, provider.name, box, stream, self.clock(), hold, decoder, page, press)
        stream.on_fail = lambda kind, fields, s=session: self._failed(s, kind, fields)
        # a line to the provider lost and a new one open (the lines, above): counts and times only
        stream.on_line = lambda kind, fields, s=session: self.note("info", kind, s.box, provider=s.provider, **fields)
        self.open[sid] = session
        self.note("info", "speechstart", box, provider=provider.name,
                  **({"model": model} if model else {}),
                  **({"audio": "opus"} if decoder is not None else {}),
                  **({"languages": list(languages)} if languages else {}))
        if self._reaper is None or self._reaper.done():
            self._reaper = asyncio.ensure_future(self._reap())
        return sid, None

    def fits(self, sid: str, body: bytes) -> bool:
        """Whether a body is whole audio for the session it is sent to: 16-bit
        samples (an even length) for one that takes PCM, whole length-led
        packets for one that takes Opus. A session that is not open is answered
        as it always is (410), whatever the body."""
        session = self.open.get(sid)
        if session is None:
            return True
        if session.decoder is not None:
            return opus_audio.split(body) is not None
        return len(body) % 2 == 0

    async def audio(self, sid: str, seq: int, pcm: bytes, got: int | None = None) -> tuple[int, dict]:
        """One piece of audio (PCM, or Opus packets for a session that takes
        them), and the words heard since the last answer (got:
        the highest word number the page has applied in unbroken order, when it
        says; the answer then carries every word above it). For a session that is
        gone: 410 {kind: ended}, with what is kept for the page (_gone)."""
        session = self.open.get(sid)
        if session is None:
            return await self._gone(sid, got)
        self._take(session, seq, pcm)
        return 200, self._answer(session, got=got)

    async def end(self, sid: str, seq: int, pcm: bytes, got: int | None = None,
                  skip: bool = False) -> tuple[int, dict]:
        """The last piece (perhaps empty), then the provider's last words,
        waited for up to END_WAIT after the pieces before it (up to GAP_WAIT),
        and the session closed; for a holding session, up to HOLD_LAST_WAIT after
        the pieces before it (HOLD_LOST_WAIT once its provider's line was lost),
        waited for until none has come for HOLD_END. skip:
        nothing more comes, the pieces before it are not waited for. An end with
        no audio for a session that has taken none frees it at once (why: skipped). An end sent
        again while the first is still being answered waits for it and is then
        answered from what is kept (_gone)."""
        session = self.open.get(sid)
        if session is None:
            return await self._gone(sid, got)
        if session.release is not None:
            # the page's own repeat of an end still running: its words are
            # the first's, handed out again from what is kept
            await asyncio.shield(session.release)
            return await self._gone(sid, got)
        # an end that brings no audio, for a session that has taken none and is waiting for none
        # (skip, or the end is the first piece: an older page's give-up), has nothing to wait for:
        # the place is free the moment it arrives. The provider's connection, or the wait for the
        # token under it, is cancelled in the background
        if not pcm and session.next == 0 and not session.held and (skip or seq == 0):
            self._drop(session, "skipped")
            return 200, {"events": [], "done": True}
        # the end runs in a task of its own: a page that hangs up on its end
        # (a frozen link) and sends it again must find it finished, not cut short
        session.release = task = asyncio.ensure_future(self._release(session, seq, pcm, got, skip))
        self._releases.add(task)
        task.add_done_callback(self._releases.discard)
        return await asyncio.shield(task)

    async def close_provider(self, name: str, why: str) -> None:
        for session in [s for s in self.open.values() if s.provider == name]:
            self._drop(session, why)
        await self.settle()

    async def close_all(self, why: str = "stop") -> None:
        for session in list(self.open.values()):
            self._drop(session, why)
        for kept in self.stalled.values():
            if kept.task is not None and not kept.task.done():
                kept.task.cancel()
            if kept.timer is not None:
                kept.timer.cancel()
        self.stalled.clear()
        for task in list(self._releases):
            task.cancel()
        if self._releases:
            await asyncio.gather(*list(self._releases), return_exceptions=True)
        if self._reaper is not None:
            self._reaper.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._reaper
            self._reaper = None
        await self.settle()

    async def settle(self) -> None:
        """Waits for the sessions being closed to finish closing."""
        while self._closing:
            # a task already finished is let go here, not waited for: gathering
            # only finished tasks never yields, and the loop would spin for the
            # callback that lets them go
            finished = {task for task in self._closing if task.done()}
            self._closing -= finished
            if self._closing:
                await asyncio.gather(*list(self._closing), return_exceptions=True)

    # -- inside --------------------------------------------------------------

    async def _release(self, session: Session, seq: int, pcm: bytes, got: int | None,
                       skip: bool = False) -> tuple[int, dict]:
        """The end, run to its answer: the last piece taken, the pieces before it
        waited for (GAP_WAIT; a holding session's, until none has come for
        HOLD_END, as the reaper sees it; none, when the end says skip), the
        provider told no more audio comes and its last words waited for (END_WAIT;
        HOLD_LAST_WAIT for a holding session, HOLD_LOST_WAIT once its line was
        lost), the session closed. For a page that
        says got the events it was handed are kept, so an answer lost on the way
        can be answered again (_gone)."""
        session.ending = True
        session.end_seq = seq
        self._take(session, seq, pcm)
        # pieces before this one still on their way get a moment to land
        waited = self.clock()
        if not skip:
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(None if session.hold else self.gap_wait):
                    while session.next <= seq and session.stream.failure is None and not session.gave_up:
                        session.taken.clear()
                        await session.taken.wait()
        session.gap_ms = round((self.clock() - waited) * 1000)
        self._flush_held(session)
        began = self.clock()
        began_at = asyncio.get_running_loop().time()
        session.stream.finish()
        ends = await self._wait_last_words(session, began_at)
        # a stream still without a line to its provider fails now, so the answer says so
        session.stream.give_up()
        # the end is answered when the provider's last words are in: its final
        # words after the release, and with none, its closing message (or the
        # limit above). How long that took goes in the end's log line (answer_ms)
        answer_ms = round((self.clock() - began) * 1000)
        session.stream.answered()
        answer = self._answer(session, ending=True, got=got)
        if self.open.get(session.id) is session:
            del self.open[session.id]
            if session.got is not None:
                kept = self.stalled[session.id] = Stalled()
                kept.tracks = kept.released = True
                kept.events = list(session.unacked)
                kept.error = answer.get("error")
                self._keep(session, kept)
                kept.done.set()
            self._later_close(session, session.error or "released", began, ends, answer_ms)
        return 200, {**answer, "done": True}

    def _later_close(self, session: Session, why: str, began: float, ends: float, answer_ms: int) -> None:
        """Closes a session that has just been answered, after its provider's
        closing message (or the end's limit): the board has answered already, so
        nothing waits on this, and final words that come in the meantime are
        counted for the log (speechlate) and given to nobody."""
        task = asyncio.ensure_future(self._close_when_ended(session, why, began, ends, answer_ms))
        self._closing.add(task)
        task.add_done_callback(self._closing.discard)

    async def _close_when_ended(self, session: Session, why: str, began: float, ends: float,
                                answer_ms: int) -> None:
        if not session.stream.ended.is_set():
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout_at(ends):
                    await session.stream.ended.wait()
        # how long the provider took to close after the release, or that it had
        # not when the limit ran out
        drained = session.stream.ended.is_set()
        await self._close(session, why, drain_ms=round((self.clock() - began) * 1000),
                          answer_ms=answer_ms, drained=None if drained else False)

    def _take(self, session: Session, seq: int, pcm: bytes) -> None:
        session.heard = self.clock()
        if seq < session.next or seq in session.held:
            return      # a piece already taken, sent again
        session.held[seq] = pcm
        session.span[seq] = self._span(session, pcm)
        if seq > session.next:
            if sum(session.span.values()) <= self.held_ahead:
                return
            # more audio is held ahead of the missing piece than is kept: it
            # is not coming, and the session goes on without it
            session.skipped += min(session.held) - session.next
            session.next = min(session.held)
        self._flush(session)

    @staticmethod
    def _span(session: Session, piece: bytes) -> int:
        """The bytes of PCM a piece stands for: its own length, or for Opus the
        16-bit samples its packets hold, so a time held ahead is counted in
        audio whatever the format."""
        if session.decoder is None:
            return len(piece)
        return 2 * sum(opus_audio.samples(packet) for packet in opus_audio.split(piece) or ())

    def _flush_held(self, session: Session) -> None:
        """Every piece held behind one that never came goes on to the provider."""
        while session.held:
            session.skipped += min(session.held) - session.next
            session.next = min(session.held)
            self._flush(session)

    def _last_wait(self, session: Session) -> float:
        """Seconds the provider is waited for at the end, for its last words: END_WAIT;
        HOLD_LAST_WAIT for a holding session; and HOLD_LOST_WAIT for a holding session
        whose provider's line was lost, which was handed the audio again all at once
        and is catching up. A session that does not hold keeps END_WAIT, line lost or not."""
        if not session.hold:
            return self.end_wait
        if session.stream.lost_line:
            return max(self.hold_last_wait, self.hold_lost_wait)
        return self.hold_last_wait

    async def _wait_last_words(self, session: Session, began_at: float) -> float:
        """Waits for the provider's last words (Stream.last_words) until _last_wait
        seconds after began_at (the loop's time, when the provider was told no more
        audio comes), and answers the time the wait ran to. The limit is looked at
        again each time it is reached: a line is often lost during the wait (Dec 9,
        8:20 PM: ten seconds after the release), and the wait then runs on to the
        longer limit of a stream that lost its line."""
        loop = asyncio.get_running_loop()
        waiting = asyncio.ensure_future(session.stream.last_words())
        try:
            while True:
                ends = began_at + self._last_wait(session)
                if waiting.done() or loop.time() >= ends:
                    return ends
                await asyncio.wait({waiting}, timeout=ends - loop.time())
        finally:
            if not waiting.done():
                waiting.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await waiting

    async def _gone(self, sid: str, got: int | None = None) -> tuple[int, dict]:
        """The answer for a session that is not open: 410 {kind: ended}, and for
        one whose words are kept, those it has for this page: for a page that
        says got, the events above it (and done: true when the page's own end
        closed the session, so its repeat is an end that was done, not a
        connection that dropped); for one that does not, the last words its
        provider had when the board ended the session for want of audio."""
        kept = self.stalled.get(sid)
        if kept is None:
            return 410, {"kind": "ended"}
        await kept.done.wait()
        out: dict = {"kind": "ended"}
        if kept.tracks:
            events = [e for e in kept.events if e["n"] > (got or 0)]
            if events:
                out["events"] = events
            if kept.released:
                out["done"] = True
        elif kept.words:
            out["words"] = kept.words
        if kept.error:
            out["error"] = kept.error
        return 410, out

    def _replace(self, session: Session) -> None:
        """The page that started this session has started another (see above): one
        that has taken no audio and holds none is let go at once, as an end with skip
        lets it go; one that took audio ends as a stall ends it, its provider's last
        words asked for and kept for the page; one whose end is running goes on
        without the pieces it still waits for, as the reaper has it do after HOLD_END,
        and its line says how its end ended. The others' lines say why: replaced."""
        if session.ending:
            session.gave_up = True
            session.taken.set()
        elif session.next == 0 and not session.held:
            self._drop(session, "replaced")
        else:
            self._stall(session, "replaced")

    def _stall(self, session: Session, why: str = "idle") -> None:
        """No audio has come for IDLE_END (HOLD_END, for a holding session), or a
        holding session has taken the most audio it may (why: cap): the session
        ends as a release ends it, so that its provider's last words are asked
        for and kept."""
        if self.open.get(session.id) is session:
            del self.open[session.id]
        session.ending = True
        kept = self.stalled[session.id] = Stalled()
        kept.task = asyncio.ensure_future(self._finish_stalled(session, kept, why))
        self._closing.add(kept.task)
        kept.task.add_done_callback(self._closing.discard)

    async def _finish_stalled(self, session: Session, kept: Stalled, why: str = "idle") -> None:
        began = self.clock()
        began_at = asyncio.get_running_loop().time()
        ends = began_at + self._last_wait(session)
        answer_ms = None
        try:
            self._flush_held(session)
            session.stream.finish()
            ends = await self._wait_last_words(session, began_at)
            session.stream.give_up()
            answer_ms = round((self.clock() - began) * 1000)
            session.stream.answered()
            answer = self._answer(session, ending=True, got=session.got)
            if session.got is None:
                kept.words = _words(answer["events"])
            else:
                kept.tracks, kept.events = True, answer["events"]
            kept.error = answer.get("error")
        finally:
            # the words are kept from here, and let go after STALL_KEEP
            self._keep(session, kept)
            kept.done.set()
            if (answer_ms is not None and not session.stream.ended.is_set()
                    and asyncio.get_running_loop().time() < ends):
                with contextlib.suppress(TimeoutError):
                    async with asyncio.timeout_at(ends):
                        await session.stream.ended.wait()
            await self._close(session, why, drain_ms=round((self.clock() - began) * 1000),
                              answer_ms=answer_ms, drained=None if session.stream.ended.is_set() else False)

    def _keep(self, session: Session, kept: Stalled) -> None:
        """Starts the keep of a session's words: they are let go after STALL_KEEP,
        or HOLD_END for a holding session, whose page may keep sending its end
        again for as long as it is willing to wait."""
        if self.stalled.get(session.id) is kept:
            kept.timer = asyncio.get_running_loop().call_later(
                self.hold_end if session.hold else self.keep, self._let_go, session.id, kept)

    def _let_go(self, sid: str, kept: Stalled) -> None:
        if self.stalled.get(sid) is kept:
            del self.stalled[sid]

    def _flush(self, session: Session) -> None:
        while session.next in session.held:
            piece = session.held.pop(session.next)
            session.span.pop(session.next, None)
            session.next += 1
            if piece and session.decoder is not None:
                # Opus carries state from packet to packet: each piece is decoded once, here, in order
                session.wire += len(piece)
                piece = session.decoder.decode(opus_audio.split(piece) or [])
                if session.decoder.streak >= UNDECODED_END:
                    session.error = session.error or "audio"
            if piece:
                session.stream.send(piece)
                session.bytes += len(piece)
        session.taken.set()

    def _drain(self, session: Session) -> list[dict]:
        """The provider's new events, numbered in the order heard: each update
        stands for the phrase so far, so one that follows another in this batch
        replaces it."""
        events: list[dict] = []
        while True:
            try:
                kind, text = session.stream.events.get_nowait()
            except asyncio.QueueEmpty:
                break
            if kind == "error":
                session.error = session.error or text
            elif kind in ("update", "final"):
                if kind == "update" and events and events[-1]["kind"] == "update":
                    events[-1]["text"] = text       # each update holds the whole phrase so far
                    continue
                session.count += 1
                events.append({"kind": kind, "text": text, "n": session.count})
        return events

    def _answer(self, session: Session, ending: bool = False, got: int | None = None) -> dict:
        """The answer to a post: the new events, and for a page that says got,
        every event above it (the ones handed out before and not yet had by
        the page come again, and the page ignores a number it has). Events
        are kept for such a page until its got passes them."""
        events = self._drain(session)
        if got is not None:
            session.got = got if session.got is None else max(session.got, got)
        if session.got is not None:
            session.unacked = [e for e in session.unacked if e["n"] > session.got] + events
            events = [e for e in session.unacked if e["n"] > (got if got is not None else session.got)]
        out: dict = {"events": events}
        if session.error:
            out["error"] = session.error
            if not ending and self.open.get(session.id) is session:
                self._drop(session, session.error)
        return out

    def _failed(self, session: Session, kind: str, fields: dict) -> None:
        # result, not kind: a field named kind would stand in for the line's own
        self.note("error" if kind == "failed" else "info", "speechfail", session.box,
                  provider=session.provider, result=kind, **fields)
        if kind == "refused" and fields.get("step") == "token":
            self.refused(session.provider)

    def _drop(self, session: Session, why: str) -> None:
        if self.open.get(session.id) is session:
            del self.open[session.id]
        task = asyncio.ensure_future(self._close(session, why))
        self._closing.add(task)
        task.add_done_callback(self._closing.discard)

    async def _close(self, session: Session, why: str, **extra) -> None:
        if session.decoder is not None:
            extra = {"audio": "opus", "wire": session.wire, "undecoded": session.decoder.bad or None, **extra}
            session.decoder.close()
        await session.stream.close()
        extra = {**session.stream.timing(), **session.stream.lines(), **extra}
        late = session.stream.late()
        if late:
            # final words that came after the board had answered: they reach no page.
            # Counts and times only, never the words
            self.note("info", "speechlate", session.box, provider=session.provider,
                      finals=len(late), first_ms=late[0], last_ms=late[-1],
                      answer_ms=extra.get("answer_ms"))
        if session.hold:
            # how long the end waited for the pieces before it, and how many never came:
            # a study of the audio that reached the board takes the wait off the seconds
            extra = {"hold": True, "gap_ms": session.gap_ms, "skipped": session.skipped, **extra}
        self.note("info", "speechend", session.box, provider=session.provider,
                  seconds=round(self.clock() - session.started, 1), bytes=session.bytes,
                  dropped=session.stream.dropped or None, why=why,
                  **{k: v for k, v in extra.items() if v is not None})

    async def _reap(self) -> None:
        while self.open:
            await asyncio.sleep(self.reap_every)
            now = self.clock()
            for session in list(self.open.values()):
                if session.hold:
                    # capped by the audio it has taken, not by the time it has been open: a
                    # link that carries half of real time takes twice as long, and the
                    # session is ended as a stall ends it, its last words kept
                    if not session.ending and session.bytes >= self.total * AUDIO_RATE * 2:
                        self._stall(session, "cap")
                    elif not session.ending and now - session.heard >= self.hold_end:
                        self._stall(session)
                    elif (session.ending and not session.gave_up and session.end_seq is not None
                          and session.next <= session.end_seq and now - session.heard >= self.hold_end):
                        # the end has waited for pieces that have not come for HOLD_END: it
                        # goes on without them
                        session.gave_up = True
                        session.taken.set()
                elif now - session.started >= self.total:
                    self._drop(session, "cap")
                elif not session.ending and now - session.heard >= self.idle:
                    self._stall(session)
