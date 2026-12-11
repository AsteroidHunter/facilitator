/*
 * Speech to text in a card's reply box, the same on the Mac's board page and
 * the phone page.
 *
 * There is no button to start it. On a hardware keyboard a held space bar
 * listens; on the Mac a held paperclip in the reply box does, and on the phone
 * a finger held on the reply box itself while the keyboard is down. A press
 * held for HOLD_MS is a hold; anything shorter is a tap and does what it has
 * always done. While the board listens, the words heard so far in the phrase
 * stand faint at the caret (ComposeFormat.listening), and each phrase the
 * provider finishes goes into the box as ordinary text
 * (ComposeFormat.insertWords), so it is undone, kept as a draft and holds the
 * card back from the agents exactly as typed words are. Letting go stops it,
 * and so do two minutes with no sound as loud as a voice and no new words
 * (SILENT_MS, VOICE_LEVEL), and an hour of listening at most (CAP_MS).
 * A press made while the last listening is still ending (its microphone closed,
 * its last words not yet in), by Space, a finger or the paperclip (its ring then),
 * is a hold that waits for it: its microphone opens at once, with the record
 * button and the on sound, what it hears is kept, and it listens once that
 * listening has closed, its words after the ones before, so a press made right
 * after letting go is never one nothing comes of and loses nothing said while it
 * waits (wire, begin, early).
 * Nothing is ever sent by itself. While the microphone is open the box's
 * paperclip is the record button, a microphone that fills with red as loud as
 * the voice is (FILL_BASE), and a tap on it stops the listening (record).
 * From letting go until the last words land the record button shows a turning
 * ring where the microphone was, and while a piece of voice is stuck on the way
 * to the board the same ring turns around the microphone (loading).
 * A send pressed while the box listens, or while the last words of a
 * listening that has just ended have not come, does not take the box as it
 * stands: the listening ends there as a letting go ends it, so a send never
 * leaves the microphone on, and the page draws the message at once with the
 * words as they stand (heard, read at the press), and takes the words
 * (takeWords, wait): the message goes as one once the last words are in,
 * which take the place of what its bubble shows, with every one of them in it
 * and none left to land in the box afterwards. Last words that come after the
 * page stopped waiting for them (END_MS) go into the box once, unless a send
 * took them (late). Each phrase lands right after the one before it, so words
 * typed after the dictated ones, which a hold's end is often followed by, never
 * come between them (ComposeFormat.placeOf, insertWords).
 *
 * It is armed only while the board's reading says a speech to text key is
 * kept (speech, on /state and /m/state). Until then not one listener of this
 * file is on the page, and the space bar, the paperclip and the reply box
 * behave exactly as they did before it existed (wire, setOn).
 *
 * The microphone opens at each hold and closes at its end, and at no other time: a page
 * that has just loaded never asks for it. The first hold after a load may bring the
 * browser's question about it (the iPhone's Home Screen app asks again at every load), and
 * answering it ends that hold, so the page says the microphone is allowed and the next hold
 * talks (LINES.allowed, open). While it is open, an
 * audio context that has stopped drawing, or has not been let start, is started
 * again (WAKE_MS). Its audio is turned
 * into 16 kHz 16-bit mono here (resampler, toPcm16) and posted to the board
 * about every PIECE_MS (/speech/audio); the board streams it on to the
 * provider with a token the Facilitator app makes for that one listening
 * (the keys are kept in the app; neither a key nor a token reaches a page).
 * Each answer
 * carries the words heard since the post before it. The board names a problem
 * by its kind, and this file turns each kind into one line for the person
 * (LINES).
 *
 * The phone's audio may go as Opus, about a tenth the size, so that the rest of
 * what it sends is not left waiting behind it. A page whose browser has an Opus
 * encoder that passed its self-test (opusEncoder, checked once, when the page
 * is first armed) asks for it at the start (audio=opus), and the board answers
 * audio: "opus" when it agrees and can decode it: it is the phone's door that
 * is answered yes, so the Mac's own pages, on the same computer as the board,
 * keep sending 16-bit audio, as does any page the board does not answer. The
 * pieces then carry packets, each led by its length in two bytes, in place of
 * samples, with every rule of the pieces below unchanged: kept until answered,
 * sent again with the same bytes, in order, two at a time, the end last, after
 * the encoder's last packets (FLUSH_MS). The encoder a listening uses is made
 * before it, while no microphone is open, and has already encoded a little
 * silence (WARM_MS), so the browser builds its encoder with the microphone off:
 * on an iPhone, an encoder built while the microphone was open left the hold
 * with no sound at all. A hold that comes before one is ready asks for no Opus.
 *
 * The page keeps every piece until the board has answered it, so a connection
 * that drops for a while makes the words arrive late, not never: each post has
 * a time limit and is sent again (POST_MS), the pieces go in order, two at a
 * time, the end last, and a board that says it holds (hold, in its start
 * answer) is waited for up to two minutes, where an older one is given up on
 * after 15 and 20 seconds (OFFLINE_MS, END_MS).
 *
 * A soft sound plays when the microphone turns on, the moment it listens, and
 * another when it turns off, however the listening ends (cues, playCue). The
 * page's sound switch, the one that mutes its reply chime, silences both.
 *
 * The box's caret is not shown while it listens. It stands where the listening began,
 * behind the faint words drawn at it, and jumps to the end of each phrase as it lands, so
 * from the moment the record button comes up until the last words are in, the box's row
 * wears data-caret="away" and each page's css, or script, fades the caret out with the
 * record button's own fade (CARET_FADE_MS), and wears "back" for CARET_BACK_MS after
 * it, the caret fading in again where the last words left it (caretAway, caretHome).
 * A phone page that holds its own caret back as the row returns to its typing look
 * (.nocaret) lets it fade in as that ends.
 */
(function installDictation(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Dictation = api;
})(typeof globalThis === "object" ? globalThis : this, function dictationFactory(): DictationApi {
  "use strict";

  // a press held this long is a hold; a shorter one is a tap
  const HOLD_MS = 400;
  // The Space key's trail of a hold (spaceKeys), for the hold's report: how long after the hold ended
  // the report waits, so the next press is in it, how many runs of events it keeps, and the gap in ms
  // between two events of one kind past which they are two runs
  const KEYS_TAIL_MS = 3000;
  const KEYS_RUNS = 16;
  const KEYS_GAP_MS = 600;
  // a finger on the reply box that moves farther than this before HOLD_MS is
  // a scroll, not a hold
  const MOVE_PX = 10;
  // after a hold on the reply box ends, the mouse events the phone makes for
  // the press come this soon after it, and are kept from the box until then
  const TAIL_MS = 350;
  // a listening ends by itself after an hour, so a key whose release never arrives, in a
  // room that never falls quiet (SILENT_MS ends it in a quiet one), cannot keep the
  // provider's meter running
  const CAP_MS = 60 * 60 * 1000;
  // a listening ends by itself when, for this long, no piece of audio was as loud as a voice
  // (VOICE_LEVEL) and the provider heard no new words. The loudness is the page's own number
  // for each piece of about 100 ms (loudness, the one that fills the record button), compared
  // here and nothing more: no audio is kept for it, and nothing about it is sent or written
  const SILENT_MS = 2 * 60 * 1000;
  // a piece of audio at this loudness or over (0 to 1, loudness), about -44 dB, counts as a
  // voice, and so does any new word the provider heard, however soft
  const VOICE_LEVEL = 0.3;
  // once a hold ends, with a board that does not hold (an older one), the board's
  // answer to the end, which carries the last words, is waited for this long. That
  // board itself waits up to 8 seconds for the pieces before the end and then up to
  // 3 for the provider's last words (GAP_WAIT and END_WAIT in speech_to_text.py), so
  // this runs out only on an answer that a frozen link holds back for most of that,
  // or loses; words arriving after it are put in the box by late, within KEEP_MS.
  // A board that holds is waited for with no clock of its own: the listening closes
  // when the end is answered, or when the give-up clock (OFFLINE_MS, below) runs out
  const END_MS = 20000;
  // the board keeps the words a page may not have (the last words of a listening
  // it ended for want of audio, and the words of an end whose answer may have
  // been lost) this long (STALL_KEEP in speech_to_text.py), and answers each
  // post on that session with them: words that come after it are dropped. A board
  // that holds keeps them for the seconds it said (hold, in its start answer), and
  // late waits as long
  const KEEP_MS = 30 * 1000;
  // a post that got no answer, or one a gateway answered 408, 502, 503 or 504 for the
  // board, is sent again, the same piece with the same number, after this long
  const RETRY_MS = 1000;
  // a post the board has not answered, its words included, within POST_MS is given up
  // on and sent again; each try of the same piece is given twice the last one's time,
  // up to POST_MAX_MS, the board's own limit for a body to arrive (BODY_READ_TIMEOUT in
  // server.py). A 64 KiB piece at the slowest upload measured, 9 KB a second, needs about
  // 7 seconds, so a link that is slow but moving gets through, and one that is dead is
  // let go of in POST_MS
  const POST_MS = 10000;
  const POST_MAX_MS = 30000;
  // posts that failed without a break for this long end the listening as the device being
  // offline does: a link that froze for a few seconds loses nothing, one that is gone says
  // so. A board that holds (it says so in its start answer) has a longer clock of its own:
  // the seconds it waits for audio, less POST_MAX_MS, so the page gives up inside the
  // board's wait
  const OFFLINE_MS = 15000;
  // a piece the board has not answered for this long is stuck: the record button
  // shows it (loading)
  const STUCK_MS = 2000;
  // a hold that ended while the microphone and the board's session were still
  // opening waits this long for them: one still opening after it is waiting on
  // the person's answer to the browser's question, or on a board that does not
  // answer
  const OPEN_MS = 3000;
  // a hold that ended before the microphone opened, the microphone taking this long or more
  // to answer: the browser's question about it was on screen (a microphone that is allowed
  // opens in well under a second, at most 0.9 s on the phone; the quickest question took
  // 1.27 s). On the phone page a Space hold still held when the microphone answers after this
  // long met the question and ends there (wire)
  const ASK_MS = 1200;
  // how long the browser's answer to whether it would ask is waited for, once the microphone has
  // answered: past it the answer is unknown
  const PERMISSION_MS = 500;
  // a page that has had no hold for this long is idle (the hold's report says so). WebKit forgets
  // an Allow this long after the microphone last closed (InactiveMediaCaptureStreamRepromptIntervalInMinutes,
  // ten), and the iPhone's Home Screen app forgets it at every page load
  const IDLE_MS = 10 * 60 * 1000;
  // the storage key an earlier page kept the wall time of a hold's microphone in, for the ask it
  // made as it loaded (gone: a page takes the key away, wire)
  const OLD_MIC_USED_KEY = "facilitator-mic-used";
  // the session storage key a page sets as it loads itself again for a microphone refused without
  // the question (wire, unasked), which the page that loads takes away
  const MIC_RELOAD_KEY = "facilitator-mic-reload";
  // how often that page looks whether the hold it loads itself again for has been let go of (wire, unasked)
  const RELOAD_LOOK_MS = 50;
  // what the microphone is asked for, by a hold (openMic)
  const MIC_AUDIO = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  // while the microphone is open, its audio context's clock is looked at this often:
  // a clock that has not moved since the last look is a context that draws nothing,
  // so no audio reaches the worklet, and it is started again (openMic)
  const WAKE_MS = 500;
  // how often the audio gathered is posted to the board, the most one post
  // carries (the board's own limit), and how many posts may be on their way
  const PIECE_MS = 200;
  const PIECE_MAX = 64 * 1024;
  const IN_FLIGHT = 2;
  // the one audio format every provider takes: 16 kHz, 16-bit, one channel, which is also what the
  // Opus encoder is fed
  const RATE = 16000;
  // the phone's audio as Opus (opusEncoder): 24 kbit/s at 16 kHz, packets of the encoder's own 20 ms,
  // at most 3,000 bytes of audio a second and 100 of lengths. PACKET_MAX is the largest packet Opus
  // has (RFC 6716), and FLUSH_MS how long the end waits for the encoder's last packets
  const OPUS = { codec: "opus", sampleRate: RATE, numberOfChannels: 1, bitrate: 24000 };
  const PACKET_MAX = 1275;
  const FLUSH_MS = 100;
  // the encoder's self-test is given this long to give its first packet
  const CHECK_MS = 2000;
  // the encoder a listening takes is made while the page is idle and fed this much silence, which
  // has the browser build its encoder then (opusEncoder); the next is made this long after a
  // listening is over
  const WARM_MS = 100;
  const SPARE_MS = 1000;
  // the box's caret fades out and back in as the record button's own two do (.18s, on
  // --gentle, in each page's css). Its row keeps data-caret="back" for CARET_BACK_MS after
  // the last words have landed, and the fade home is declared for as long as it does: a
  // rule that takes the fade away takes a running fade with it, and the phone holds its
  // own caret back for about half a second as the row goes back to its typing look
  // (.nocaret), a release that fades only while the row still wears the mark
  const CARET_FADE_MS = 180;
  const CARET_BACK_MS = 1000;
  // the audio thread's half (dictation-worklet.js), and the name it registers
  const WORKLET_URL = "/dictation-worklet.js";
  const WORKLET_NAME = "dictation-capture";

  // ---- the lines the person sees ---------------------------------------------
  // One line per kind, shown for a few seconds where each page already shows a
  // short note. A kind with the page's name after it is that page's own line, and
  // one with a provider's name after it (assemblyai) is that provider's own, for
  // the kinds that name the provider; the lines without one are Cartesia's.
  // The page's own kinds beside the board's: offline (the board could not be
  // reached: from the phone, the Mac; on the Mac, the board itself), dropped (a
  // listening the board ended with no kind of its own), blocked, cap and silence.
  const LINES: Record<string, string> = {
    "blocked-phone": "The microphone is off for Facilitator. Turn it on in the iPhone's Settings.",
    "blocked-mac": "The microphone is off for Facilitator. Turn it on in System Settings, Privacy and Security, Microphone.",
    "offline-phone": "Can't reach your Mac.",
    "offline-mac": "Can't reach the board.",
    unreachable: "Can't reach Cartesia.",
    refused: "Cartesia refused the key. Check it in Settings.",
    "no-credit": "Your Cartesia credits have run out.",
    "no-key": "Add a Cartesia key in Settings first.",
    failed: "Cartesia couldn't transcribe that. Hold again.",
    "unreachable-assemblyai": "Can't reach AssemblyAI.",
    "refused-assemblyai": "AssemblyAI refused the key. Check it in Settings.",
    "no-credit-assemblyai": "Your AssemblyAI credits have run out.",
    "no-key-assemblyai": "Add an AssemblyAI key in Settings first.",
    "failed-assemblyai": "AssemblyAI couldn't transcribe that. Hold again.",
    busy: "Already listening on another screen.",
    // the Facilitator app, which holds the keys and makes each listening's token, did not answer the board
    // (the app is not open): the same words on the Mac and on the phone
    "no-app": "Open Facilitator on your Mac to use speech to text.",
    dropped: "Stopped listening: the connection dropped.",
    cap: "Listening stops after an hour.",
    silence: "Stopped listening after 2 minutes of silence.",
    allowed: "Microphone allowed. Hold again to talk.",
    // a hold let go before the microphone turned on, so nothing was recorded
    early: "The microphone wasn't on yet. Hold a little longer.",
  };
  // The words of the Speech to text item in Settings that change as it is used;
  // the item's name, its help, its field and its buttons are in each page's
  // markup.
  const SETTINGS_WORDS: Record<string, string> = {
    checking: "Checking the key...",
    added: "Key added",
    noCredit: "Key added, but your Cartesia credits have run out.",
    refused: "Cartesia did not accept this key.",
    unreachable: "Could not reach Cartesia to check the key. Try again.",
    refusedLater: "Cartesia no longer accepts this key. Add a new one.",
    // a key is added or removed through the Facilitator app, which holds it: with the app not open the board
    // cannot do either, and the item says so
    noApp: "Open Facilitator on your Mac to add a key.",
    noAppRemove: "Open Facilitator on your Mac to remove the key.",
    // the provider's name in the item's help, which is swapped for the name of
    // the provider in use
    service: "Cartesia",
    "service-assemblyai": "AssemblyAI",
    "placeholder-assemblyai": "AssemblyAI API key",
    "noCredit-assemblyai": "Key added, but your AssemblyAI credits have run out.",
    "refused-assemblyai": "AssemblyAI did not accept this key.",
    "unreachable-assemblyai": "Could not reach AssemblyAI to check the key. Try again.",
    "refusedLater-assemblyai": "AssemblyAI no longer accepts this key. Add a new one.",
  };
  // The record button's name, for a screen reader; it is never shown. The second is
  // its name from the hold's end until the last words have landed
  const RECORD_LABEL = "Stop listening";
  const COMING_LABEL = "Getting your last words";
  // the record button's ring: the attachment tray's own ring (card-tokens.css, .recring),
  // laid over the button, added to it once
  const RECORD_RING = '<svg class="recring" viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle class="track" cx="12" cy="12" r="10.5"/><circle class="arc" cx="12" cy="12" r="10.5"/></svg>';
  // how long the ring keeps turning once .stuck or .coming is off it: its fade out (.18s,
  // card-tokens.css), and a little over. After that it stands still, where nobody sees it
  const RING_OUT_MS = 200;

  // The record button's red. While a reply box listens its record button is
  // a microphone in black, with red filling it from its lowest point up to a
  // level, 0 to 1, that the page's css reads as --fill. The level is FILL_BASE
  // and the voice over it, FILL_BASE + (1 - FILL_BASE) x voice, and each frame
  // the voice moves FILL_RISE of the way toward how loud the newest piece of
  // audio is when that is louder, and FILL_FALL of the way when it is quieter.
  // How loud a piece is comes from the audio speech to text already takes, a
  // piece of about 100 ms (dictation-worklet.js): its root mean square in
  // decibels, from QUIET_DB (0) to LOUD_DB (1), so ordinary speech reaches near
  // the top. No piece for HEARD_MS is no voice, and the red settles to the
  // base. With reduced motion the red stands still at FILL_STILL.
  const FILL_BASE = 0;
  const FILL_RISE = 0.1;
  const FILL_FALL = 0.1;
  const FILL_STILL = 0.5;
  const QUIET_DB = -55;
  const LOUD_DB = -20;
  const HEARD_MS = 300;
  // how loud a piece's root mean square is, 0 to 1
  function loudness(rms: number) {
    if (!(rms > 0)) return 0;
    const db = 20 * Math.log10(rms);
    return Math.max(0, Math.min(1, (db - QUIET_DB) / (LOUD_DB - QUIET_DB)));
  }
  // one frame of the voice, toward how loud the audio is
  function fillStep(voice: number, target: number) {
    return voice + (target - voice) * (target > voice ? FILL_RISE : FILL_FALL);
  }
  // the red's level for a voice
  function fillLevel(voice: number) {
    return FILL_BASE + (1 - FILL_BASE) * voice;
  }

  // The two lines that go with "Report to developer" (the board's pages,
  // reportNote in card-logic.js): the provider could not transcribe, and a
  // listening that ended for a reason the person cannot act on. A note with one
  // of them names its kind as the third argument, which the page reports
  const REPORTED = new Set([LINES.failed, LINES["failed-assemblyai"], LINES.dropped]);
  function reported(said: string | null, kind: string) {
    return said && REPORTED.has(said) ? kind || "dropped" : "";
  }

  // The line for a kind. quiet (a microphone that failed for any reason but a
  // refusal) shows nothing; a kind with no line of its own (ended, for a
  // session the board no longer has, or one the board may add later) is a
  // listening that ended for a reason the person cannot act on, and says so.
  // The provider in use, when it is not Cartesia, has lines of its own for the
  // kinds that name it.
  function line(kind: string, platform: DictationPlatform, provider?: string) {
    if (!kind || kind === "quiet") return null;
    return (provider && LINES[kind + "-" + provider]) || LINES[kind + "-" + platform] || LINES[kind] || LINES.dropped;
  }

  // whether opening the microphone will ask the person first: "prompt", "granted" or
  // "denied", and "unknown" where the browser cannot say. WebKit answers from the page's own
  // grants: it turns the browser's "prompt" into "granted" while the page holds an Allow
  function micPermission(win: Window & typeof globalThis): Promise<string> {
    try {
      const permissions = win.navigator.permissions;
      if (!permissions || typeof permissions.query !== "function") return Promise.resolve("unknown");
      return permissions.query({ name: "microphone" as PermissionName })
        .then(status => (status.state === "prompt" || status.state === "granted" || status.state === "denied" ? status.state : "unknown"),
          () => "unknown");
    } catch (error) {
      return Promise.resolve("unknown");
    }
  }
  // whether the browser's question about the microphone met a hold: the microphone took ASK_MS or
  // more to answer, and the browser did not say it already had an Allow (granted: a slow
  // microphone then is only slow). A browser that cannot say (unknown) keeps the time alone
  function questionMet(took: number, permission: string | undefined) {
    return took >= ASK_MS && permission !== "granted";
  }
  // n random bytes as hex, from the browser's own random numbers where it has them: the name a page
  // gives itself at load, for its starts (session)
  function randomHex(n: number) {
    const bytes = new Uint8Array(n);
    if (typeof crypto === "object" && crypto && typeof crypto.getRandomValues === "function") crypto.getRandomValues(bytes);
    else for (let i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  }

  // ---- the audio --------------------------------------------------------------
  // A windowed sinc low-pass of n taps cutting at `cut`, in cycles per sample
  // of the rate it runs at, its taps summing to one.
  function lowPass(cut: number, n: number) {
    const taps = new Float32Array(n), mid = (n - 1) / 2;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const t = i - mid;
      const sinc = t === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * t) / (Math.PI * t);
      const blackman = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (n - 1));
      taps[i] = sinc * blackman;
      sum += taps[i];
    }
    for (let i = 0; i < n; i++) taps[i] /= sum;
    return taps;
  }

  // A resampler from the microphone's rate to `to`, fed the audio a piece at a
  // time: each call takes the next piece and answers the samples it completes.
  // Going down, the audio is low-passed under the new rate's half first, then
  // read between its samples on a straight line, which is enough for speech.
  // Both steps carry what they need across the joins, so the pieces join with
  // no click and a second of audio gives `to` samples whatever the pieces were.
  function resampler(from: number, to = RATE) {
    const step = from / to;
    if (!(step > 0) || !Number.isFinite(step)) throw new RangeError("a sample rate must be a positive number");
    const taps = step > 1 ? lowPass(0.45 / step, 47) : null;
    let history = new Float32Array(taps ? taps.length - 1 : 0);   // the input's last samples
    let base = 0;      // where the piece being read starts, in samples since the first piece
    let made = 0;      // samples answered so far
    let last = 0;      // the filtered sample just before the piece being read
    const filter = (input: Float32Array) => {
      if (!taps) return input;
      const n = taps.length, out = new Float32Array(input.length);
      for (let i = 0; i < input.length; i++) {
        let acc = 0;
        for (let j = 0; j < n; j++) {
          const at = i - j;
          acc += taps[j] * (at >= 0 ? input[at] : history[history.length + at]);
        }
        out[i] = acc;
      }
      const keep = n - 1;
      if (input.length >= keep) history = input.slice(input.length - keep);
      else {
        const next = new Float32Array(keep);
        next.set(history.subarray(input.length));
        next.set(input, keep - input.length);
        history = next;
      }
      return out;
    };
    return (input: Float32Array) => {
      if (!input.length) return new Float32Array(0);
      const y = filter(input), end = base + y.length - 1;
      const out: number[] = [];
      for (let at = made * step; at < end; at = made * step) {
        const whole = Math.floor(at), i = whole - base, frac = at - whole;
        const a = i < 0 ? last : y[i], b = y[i + 1];
        out.push(a + (b - a) * frac);
        made++;
      }
      last = y[y.length - 1];
      base += y.length;
      return Float32Array.from(out);
    };
  }

  // Samples from -1 to 1 as 16-bit integers, a sample past either end held at it.
  function toPcm16(samples: Float32Array) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      out[i] = s >= 1 ? 32767 : s <= -1 ? -32768 : s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
    return out;
  }

  // How loud a piece is: the root of its mean square, 0 to 1.
  function level(samples: Float32Array) {
    if (!samples.length) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return Math.min(1, Math.sqrt(sum / samples.length));
  }

  // ---- the two holds ----------------------------------------------------------
  // Both are small machines with the clock handed in, so a test runs them
  // without a page: idle, armed (pressed, not yet a hold) and held.
  const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn", "OS"]);
  function isSpace(event: HoldKey) { return event.key === " " || event.key === "Spacebar"; }
  // plain Space: no modifier held and no input method composing
  function plainSpace(event: HoldKey) {
    return isSpace(event) && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey &&
      !event.isComposing && event.keyCode !== 229;
  }

  // The space hold, on hardware keyboards. The first Space types its space at
  // once, so typing is never slowed. While it is held its repeats are kept from
  // typing. Let go before HOLD_MS it was a tap and nothing else happens; another
  // key before then is fast typing over the space and ends the hold there. At
  // HOLD_MS it is a hold (onHold, where the page takes the space back); while
  // held, letting go of Space ends it, and so does any other key, which still
  // does what it does.
  function spaceHold(o: SpaceHoldOptions): SpaceHold {
    let state: HoldState = "idle", timer = 0, target: DictationTarget | null = null;
    const reset = () => {
      if (timer) o.clock.cancel(timer);
      timer = 0;
      state = "idle";
      target = null;
    };
    return {
      state: () => state,
      keydown(event) {
        if (state === "held") {
          if (isSpace(event)) { event.preventDefault(); return; }
          if (MODIFIERS.has(event.key)) return;
          reset();
          o.onEnd("key");
          return;
        }
        if (state === "armed") {
          if (isSpace(event) && event.repeat) { event.preventDefault(); return; }
          reset();
        }
        if (!plainSpace(event) || event.repeat) return;
        const to = o.armed(event);
        if (!to) return;
        state = "armed";
        target = to;
        timer = o.clock.wait(HOLD_MS, () => {
          timer = 0;
          if (state !== "armed" || !target) return;
          state = "held";
          o.onHold(target);
        });
      },
      keyup(event) {
        if (!isSpace(event)) return;
        if (state === "armed") { reset(); return; }
        if (state === "held") { reset(); o.onEnd("release"); }
      },
      stop(why) {
        const held = state === "held";
        reset();
        if (held) o.onEnd(why);
      },
    };
  }

  // The Space key's own trail, for the report of a hold a Space press began, to show what the
  // key did around it (the iPhone may not hand the page a key up for a Space let go of while its
  // question about the microphone was on screen). Only the Space key, its keydowns with their repeat
  // flags and its key ups, each with its time: no other key, no letter and no audio. A trail begins
  // with the press that may begin a hold (down, begins) and is taken by the hold (adopt), and each
  // Space event after it goes into every trail still open, so the press after a hold is in that
  // hold's trail until its report is made (shut). Events of one kind not more than KEYS_GAP_MS
  // apart make one run, so a held key's repeats are one entry; past KEYS_RUNS runs only a count is
  // kept. It only records: nothing here changes what a press or a hold does.
  function spaceKeys(clock: DictationClock): SpaceKeys {
    let pending: SpaceTrail | null = null;
    const adopted: SpaceTrail[] = [];
    const make = (): SpaceTrail => {
      const trail: SpaceTrail = {
        t0: clock.now(), heldAt: null, runs: [], cut: 0, shut: false,
        fields() {
          const at = (ms: number) => Math.min(999999999, Math.max(0, Math.round(ms)));
          const part = (run: SpaceRun) =>
            run.k + at(run.from) + (run.n > 1 ? "-" + at(run.to) + "-" + Math.min(99999, run.n) : "");
          const out: Pick<DictationHoldReport, "keys" | "keys_lead" | "keys_cut"> = { keys: trail.runs.map(part).join(".") };
          if (trail.heldAt !== null) out.keys_lead = at(trail.heldAt - trail.t0);
          if (trail.cut > 0) out.keys_cut = trail.cut;
          return out;
        },
      };
      return trail;
    };
    const note = (trail: SpaceTrail, k: SpaceRun["k"], at: number) => {
      const t = at - trail.t0, last = trail.runs[trail.runs.length - 1];
      if (k !== "u" && last && last.k === k && t - last.to <= KEYS_GAP_MS) { last.to = t; last.n++; return; }
      if (trail.runs.length >= KEYS_RUNS) { trail.cut++; return; }
      trail.runs.push({ k, from: t, to: t, n: 1 });
    };
    const see = (k: SpaceRun["k"]) => {
      const at = clock.now();
      if (pending) note(pending, k, at);
      for (const trail of adopted) note(trail, k, at);
    };
    return {
      down(repeat, begins) {
        if (begins) pending = make();
        see(repeat ? "r" : "d");
      },
      up() { see("u"); },
      adopt() {
        const trail = pending;
        pending = null;
        if (!trail) return null;
        adopted.push(trail);
        // a trail whose report never came is not kept for ever
        while (adopted.length > 4) adopted.shift()!.shut = true;
        return trail;
      },
      shut(trail) {
        trail.shut = true;
        const at = adopted.indexOf(trail);
        if (at >= 0) adopted.splice(at, 1);
      },
      open: () => adopted.length,
    };
  }

  // A press held on something: the Mac's paperclip, with a mouse, or the
  // phone's reply box, with a finger. A press that stays for HOLD_MS is a
  // hold, and letting go ends it. Before then, letting go, or moving off what
  // was pressed (inside) or farther than slop from where it came down, leaves
  // the press a tap, which does what it has always done: the paperclip's click
  // opens the file picker, a tap in the reply box puts the caret there. The
  // click that follows a hold is kept from what was pressed (click answers
  // true for it), so a hold never opens the picker. onPress and onLetGo
  // bracket a press that has not become a hold; onLetGo is told why it did not
  // (tap: let go of, moved: moved off or past slop, cancel: the browser took the
  // touch for itself) and how long after the press that was.
  function pressHold(o: PressHoldOptions): PressHold {
    let state: HoldState = "idle", timer = 0, target: DictationTarget | null = null;
    let pressed: Element | null = null, pointer = -1, fromX = 0, fromY = 0, swallow = false, downAt = 0;
    const reset = () => {
      if (timer) o.clock.cancel(timer);
      timer = 0;
      state = "idle";
      target = null;
      pressed = null;
      pointer = -1;
    };
    const letGo = (why: string) => {
      const was = target;
      reset();
      if (was && o.onLetGo) o.onLetGo(was, why, o.clock.now() - downAt);
    };
    const over = (why: string, cancelled = false) => {
      if (state === "armed") { letGo(cancelled ? "cancel" : "tap"); return; }
      if (state !== "held") return;
      reset();
      o.onEnd(why);
    };
    return {
      state: () => state,
      down(event, on) {
        swallow = false;   // a new press: a click held back for the last hold is not this press's
        if (state !== "idle" || event.button !== 0 || event.isPrimary === false) return;
        const to = o.armed(on, event);
        if (!to) return;
        state = "armed";
        target = to;
        pressed = on;
        pointer = event.pointerId;
        fromX = event.clientX;
        fromY = event.clientY;
        downAt = o.clock.now();
        if (o.onPress) o.onPress(to);
        timer = o.clock.wait(HOLD_MS, () => {
          timer = 0;
          if (state !== "armed" || !target) return;
          state = "held";
          swallow = true;
          o.onHold(target);
        });
      },
      move(event) {
        if (state !== "armed" || event.pointerId !== pointer || !pressed) return;
        const x = event.clientX, y = event.clientY;
        if ((o.inside && !o.inside(pressed, x, y)) ||
            (o.slop != null && Math.hypot(x - fromX, y - fromY) > o.slop)) letGo("moved");
      },
      up(event) {
        if (event.pointerId === pointer) over("release");
      },
      cancel(event) {
        if (event.pointerId !== pointer) return;
        // the browser took a press that was already a hold for itself: it ends as a release does
        if (state === "held" && o.onCancel) o.onCancel();
        over("release", true);
      },
      click(event) {
        if (!swallow) return false;
        swallow = false;
        event.preventDefault();
        event.stopImmediatePropagation();
        return true;
      },
      stop(why) { over(why); },
    };
  }

  // ---- one listening ----------------------------------------------------------
  // The words of `words` that come after `landed`, when `landed` is how they
  // begin, and "" when they are no more than it: a phrase the provider finished
  // reads as its faint words did with a capital and a full stop added, so the
  // two are compared word by word without case or punctuation. null when
  // `landed` is not the beginning of `words`, which cannot be put after it
  function after(words: string, landed: string) {
    const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const split = (text: string) => text.split(/\s+/).filter(word => key(word));
    const said = split(words), had = split(landed);
    if (had.length > said.length || had.some((word, at) => key(word) !== key(said[at]))) return null;
    return said.slice(had.length).join(" ");
  }

  // From the hold to the last words: the microphone and the board's session
  // are asked for together; the words are listened for once both are open,
  // and only on a hold: nothing listens without one. A hold that brings the
  // browser's question about the microphone waits for its answer: allowed
  // while the hold is still on, it listens on that hold. Answering the phone's
  // question means lifting the finger, which ends the hold: a hold that ended before the
  // microphone opened, by the question or by letting go, listened for
  // nothing, so its Allow closes the microphone as it arrives, and the next hold
  // talks. When the question ended it (the microphone took ASK_MS or more), one line says
  // the microphone is allowed and to hold again (LINES.allowed). Refused, the line says the microphone is off,
  // however late the answer came. From the moment it listens until the
  // microphone closes, the page is told so (recording), which shows the
  // record button. While
  // listening, the audio is posted in order, at most IN_FLIGHT at
  // a time. The board numbers the words it hands out (n) in the order it heard
  // them, and two posts on their way may be answered in either order, so the
  // words are applied by their numbers, never by the order their answers came
  // in: an update replaces the faint words, a final goes into the box. At the
  // end the microphone is closed at once and the rest of the audio goes on as it
  // did, in pieces of at most PIECE_MAX, two at a time, the end last. No piece goes
  // out further than IN_FLIGHT numbers past the oldest one the board has not answered,
  // so the board is never handed audio far ahead of a piece still on its way. A post is
  // kept until the board has answered it and is sent again, with the same number and
  // the same piece, after RETRY_MS when it got no answer or a gateway's 408, 502, 503
  // or 504, or when it got none within its time limit (POST_MS: a post that hangs is
  // aborted and counted as no answer), so a link that freezes for a while loses no
  // words. Posts that fail without a break for OFFLINE_MS end the listening as the
  // network dropping does; a board that said it holds (hold, in its start answer: it
  // waits that many seconds for audio) is given that long less POST_MAX_MS, and the
  // window going offline stops nothing then: the microphone stays on and the pieces are
  // kept (holds). Each post carries
  // the highest word number applied in unbroken order (got), and the board hands
  // every word again until it is acknowledged, so an answer lost on the way loses
  // none either. The listening lasts until the board has answered the end and
  // every post before it, or, with a board that does not hold, END_MS has passed; from
  // the end of a hold until it closes the record button shows its ring (loading).
  // Every way out goes through
  // close, once, which puts in every final that has come, and then the words
  // heard so far in a phrase the provider did not finish, so no way of ending
  // takes away words that stood faint. The page is told a listening is open
  // (listens) from its start until close has put its words in.
  // When the audio stopped reaching the board for 30 seconds (for a board that holds,
  // the seconds it said) and it ended the session, it asked the provider for its last
  // words and answers the next post on that session with them (410 ended, words, or
  // the word events above got): the
  // whole phrase, which stands in place of the faint words (finished), so what was
  // heard is in the box once. Where an answer comes after the listening is over (an
  // end answered after END_MS, or the board's kept words for a page whose answer was
  // lost), the faint words have already gone into the box (landed), and what the
  // words it carries add to them is put in after them (late), never the same words
  // again, and never for a listening a send took.
  // The words land after one another: the first phrase of a listening where its caret
  // stood as it began, each phrase after it right after the one before it while the
  // words before that place are as they were (place). Typing after the dictated words,
  // as is usual once a hold ends, does not move where the last words land; a phrase
  // that finds the words before its place changed lands at the caret.
  // A listening the board agreed to take as Opus (audio: "opus" in its start answer, to a page
  // that asked, o.opus, which it does only while an encoder made beforehand is ready) is fed to
  // that encoder (take), and its pieces are whole packets, oldest first, as
  // many as stand for at most PIECE_MAX bytes of 16-bit audio (r.queued counts that size in both
  // formats, so every rule above is the same): at the end the encoder is flushed, for at most
  // FLUSH_MS, before the end is posted, so the end still goes last with every packet. An encoder
  // that fails ends the listening as a dropped connection does (the words that came stay), and
  // so does the board saying it could not decode (kind audio); from then on this page asks for
  // no more Opus (opusOff).
  function session(o: DictationSessionOptions): DictationSession {
    let cur: DictationRun | null = null;
    // set when an encoder failed or the board could not decode: the rest of the page's life is 16-bit audio
    let opusOff = false;
    // the page's own name for itself, new at each load, and the number of its presses: each start says
    // both (page, press), and the board ends every session this page started with a lower number, since
    // a page listens once at a time. A start whose answer the link lost, so that this page never learned
    // its session, and a press whose end with skip never reached the board, then hold no place past this
    // page's next press, which they would otherwise turn away as busy (speech_to_text.py, Sessions.start)
    const pageName = randomHex(16);
    let presses = 0;
    // when the page last had a hold end (its load, until the first), on the wall clock
    const wall = () => (o.clock.wall ? o.clock.wall() : o.clock.now());
    let lastHold = wall();
    // when the page's last microphone closed, on the page's clock (null before its first): a hold's
    // report says how long before it that was (since), which tells whether fast second presses
    // carry the fault of a hold that hears nothing
    let lastMicClosed: number | null = null;

    // one step of a listening, for the page's own record (trail): the step's fixed word, the ms
    // since the hold began, and a fixed word of what it was (a kind, a state's name), never a word
    // heard or typed. Never allowed to break a listening
    function mark(r: DictationRun, step: string, why?: string) {
      if (!o.trail) return;
      try { o.trail(step, Math.max(0, Math.round(o.clock.now() - r.startedAt)), why); } catch (error) {}
    }

    // a POST, answered or not: null for a request that got no answer, whether the
    // link failed, or the limit (when one is given) passed with the answer, its body
    // included, not in. Aborting the request is what stops it, and the answer is not
    // waited for past the limit whether or not the page's fetch honours the abort
    async function ask(path: string, body: ArrayBuffer | null, limit = 0): Promise<SpeechAnswer | null> {
      const control = limit > 0 && typeof AbortController === "function" ? new AbortController() : null;
      let timer = 0;
      const answer = (async (): Promise<SpeechAnswer | null> => {
        let response: Response;
        try { response = await o.fetch(path, control ? { method: "POST", body, signal: control.signal } : { method: "POST", body }); }
        catch (error) { return null; }
        let data: SpeechReply | null = null;
        try { data = await response.json(); } catch (error) { data = null; }
        if (control && control.signal.aborted) return null;
        return { ok: response.ok, status: response.status, data };
      })();
      if (!control) return answer;
      const given = new Promise<null>(resolve => {
        timer = o.clock.wait(limit, () => { timer = 0; control.abort(); resolve(null); });
      });
      try { return await Promise.race([answer, given]); }
      finally { if (timer) o.clock.cancel(timer); }
    }
    // the kind a refusal names; one that names none is a listening the board
    // ended for a reason it did not give
    const kindOf = (answer: SpeechAnswer) =>
      answer.data && typeof answer.data.kind === "string" ? answer.data.kind : "dropped";
    // a post names the highest word number applied in unbroken order (got), so the board
    // hands each word again until the page has it, and an answer lost on the way loses none
    const route = (r: DictationRun, name: string, seq: number) =>
      "/speech/" + name + "?session=" + encodeURIComponent(r.id) + "&got=" + (r.next - 1) + "&seq=" + seq;
    const RETRY_STATUS = new Set([408, 502, 503, 504]);
    // the words of a look, said to the page once each time it changes (loading)
    function look(r: DictationRun, to: DictationLook) {
      if (r.look === to) return;
      r.look = to;
      if (o.loading) o.loading(r.target, to);
    }
    // the record button's stuck look: the oldest piece the board has not answered has waited STUCK_MS
    function stuck(r: DictationRun) {
      if (cur !== r || r.state !== "listening") return;
      const now = o.clock.now();
      let old = false;
      for (const sent of r.sent.values()) if (now - sent.at >= STUCK_MS) { old = true; break; }
      // the board has not said go, and what was heard has waited STUCK_MS since the microphone opened;
      // or a try of the start got no answer (open: go), so what is heard is not getting through yet
      // and may not: the ring says so at once, not the plain record button, while the start is asked again
      if (!r.id && ((r.queued > 0 && now - r.micAt >= STUCK_MS) || r.retrying)) old = true;
      // or no sound at all has come from the microphone STUCK_MS after it opened: an iPhone's audio that
      // stood still right after the microphone question's Allow heard nothing for whole holds of 10 and
      // 15 s (Dec 5 6:39 PM, Dec 7 5:06 PM) under the plain record button; the ring says nothing is heard
      if (!r.frames && now - r.micAt >= STUCK_MS) old = true;
      look(r, old ? "stuck" : null);
    }

    // whether the box's caret is still where this listening's last words went in (or
    // where it began, before any did): the faint words are drawn at the caret, and the
    // words that land after the hold ended land at that place, so they are drawn only
    // while the two are the same. A box that cannot say where its caret is has it there
    function atPlace(r: DictationRun) {
      if (!r.place || !o.compose.placeOf) return true;
      const now = o.compose.placeOf(r.target.ta);
      return !now || now.at === r.place.at;
    }
    function show(r: DictationRun) {
      // the words of a listening a send has taken are no longer the box's to draw
      if (cur !== r || r.claim) return;
      // once the hold has ended, the person may have put the caret elsewhere, or typed: the
      // words coming land at the place they were heard for, not where the caret now is
      const drawn = r.state === "ending" && !atPlace(r) ? null : { words: r.words, level: r.level };
      o.compose.listening(r.target.ta, drawn);
    }
    // the place a phrase landed or is to land at, for the next one: the box's answer
    // to insertWords, which says where the phrase ended and the words before it
    function placed(r: DictationRun, put: boolean | ComposePlace) {
      if (put && typeof put === "object") r.place = put;
    }
    // a finished phrase, put where it belongs: into the box as the reader's own
    // words, after the phrase before it, or, once a send has taken the listening's
    // words, among the words that send is waiting for
    function land(r: DictationRun, text: string) {
      if (String(text || "").trim()) r.phrases++;
      if (r.claim) {
        const words = String(text || "").trim();
        if (words) r.taken.push(words);
      } else placed(r, o.compose.insertWords(r.target.ta, String(text || ""), r.place));
    }
    // a sound for the microphone: the page's, which never breaks a listening
    function cue(kind: DictationCue) {
      if (!o.cue) return;
      try { o.cue(kind); } catch (error) {}
    }
    // the microphone closed, and the page's step after it taken, once each. The
    // microphone's off sound is made here, once, for a listening that opened
    // (rec says it did, and is put away as the sound is made): after the page's
    // own step, so a phone plays it with its audio back on playback
    function closeMic(r: DictationRun) {
      if (r.mic) {
        const mic = r.mic;
        r.mic = null;
        mic.close();
        // what the microphone read of the hold, taken as it closed, for the hold's report
        try { r.stats = mic.stats ? mic.stats() : null; } catch (error) { r.stats = null; }
        lastMicClosed = o.clock.now();
      }
      const listened = r.rec;
      if (r.rec) {
        r.rec = false;
        if (o.recording) o.recording(r.target, false);
      }
      if (!r.micDone) {
        r.micDone = true;
        if (o.afterMic) o.afterMic();
      }
      if (listened) cue("off");
    }
    function clear(r: DictationRun) {
      for (const timer of [r.pump, r.cap, r.tail]) if (timer) o.clock.cancel(timer);
      r.pump = r.cap = r.tail = 0;
    }
    // the encoder of an Opus listening, closed once, wherever the listening ends
    function closeEnc(r: DictationRun) {
      const enc = r.enc;
      r.enc = null;
      if (enc) enc.close();
    }
    // one of the words the board heard, applied: an update stands faint, a
    // final goes into the box
    function put(r: DictationRun, event: SpeechEvent) {
      // any new words are a voice heard, so the silence end (SILENT_MS) starts again
      if ((event.kind === "update" || event.kind === "final") && String(event.text || "").trim()) r.voiceAt = o.clock.now();
      if (event.kind === "update") {
        r.words = String(event.text || "");
        show(r);
      } else if (event.kind === "final") {
        land(r, String(event.text || ""));
        r.words = "";
        show(r);
      }
    }
    // the one way out: every word that has come is applied, in the board's
    // order and past a number that never came, and the words heard so far in a
    // phrase the provider did not finish go in as a phrase does. Words past a
    // missing number are newer than the faint ones, so the newest heard stand
    // for the phrase, and nothing heard is put in twice: whatever comes for
    // this listening after it is over is dropped. The box is left with the
    // words that landed, the board is told the session is over unless it has
    // said so itself, and the page that its listening is over. A listening a
    // send has taken (takeWords) puts none of its words in the box: they are handed
    // to that send, in the order they came, before the page is told
    // the hold ended, by what: the first thing that ends it counts
    function ended(r: DictationRun, why: string) {
      if (r.endedAt) return;
      r.endedAt = o.clock.now();
      r.endBy = why;
      mark(r, "end", why);
    }

    // One report of how the hold ended, when the listening closes, whatever closed it: the
    // board's log then says why a hold sent no sound, where it had only said that a
    // listening began and ended. Nothing in it is audio, words or anything the person
    // typed: an outcome, two names, times and counts. Never allowed to break a listening.
    function holdReport(r: DictationRun, kind: string) {
      const now = o.clock.now();
      lastHold = wall();
      if (!o.report) return;
      let end: DictationHoldReport["end"];
      if (kind === "blocked") end = "denied";
      else if (r.err) end = "error";
      else if (!r.spoke) {
        // never listened: a hold that ended while the microphone was not open or the board
        // had not answered, or a listening the board or the link ended
        end = !r.endedAt ? "error" : (!r.micAt || r.micAt >= r.endedAt) && questionMet((r.micAt || now) - r.micAskedAt, r.ask) ? "asked" : "early";
      } else if (!r.id && kind) end = "error";
      else end = r.pieces > 0 ? "sent" : "opened";
      try {
        const report: DictationHoldReport = {
          device: "board", end, by: r.endBy, kind, err: r.err,
          held: Math.max(0, Math.round((r.endedAt || now) - r.startedAt)),
          mic: r.micReady ? Math.max(0, Math.round(r.micAt - r.micAskedAt)) : -1,
          idle: r.idle, pieces: r.pieces,
        };
        // what is known of why a hold heard nothing, each left out where it is not: how long after the
        // page's last microphone and its coming on screen the hold began, what the microphone read, the
        // encoder's count (an Opus hold's), and the phrases (counted for a microphone that read, else
        // only once there is one)
        if (r.since !== undefined) report.since = r.since;
        if (r.shown !== undefined) report.shown = r.shown;
        if (r.stats) Object.assign(report, r.stats);
        if (r.opus) {
          report.enc_in = r.encIn;
          report.enc_out = r.encOut;
        }
        if (r.stats || r.phrases > 0) report.phrases = r.phrases;
        // what the browser said it would ask, and where the page stood, each where known
        if (r.ask === "prompt" || r.ask === "granted" || r.ask === "denied") report.ask = r.ask;
        if (r.doc === "front" || r.doc === "blurred" || r.doc === "hidden") report.doc = r.doc;
        // a Space hold's report also waits until KEYS_TAIL_MS after the hold ended, so the key's next
        // press is in its trail
        const wait = r.keys ? Math.max(0, Math.round((r.endedAt || now) + KEYS_TAIL_MS - now)) : 0;
        o.report(report, r.keys, wait);
      } catch (error) {}
    }

    // the one way out: kind is what ended it, and says: the line of its own, or of the kind
    // says (allowed, early) where the kind is none. A press says at most one line
    function close(r: DictationRun, kind: string, says = kind) {
      if (cur !== r) return;
      r.seen = r.next - 1;
      for (const n of [...r.ahead.keys()].sort((a, b) => a - b)) {
        const event = r.ahead.get(n)!;
        if (event.kind === "update") r.words = String(event.text || "");
        else if (event.kind === "final") {
          land(r, String(event.text || ""));
          r.words = "";
        }
        r.seen = Math.max(r.seen, n);
      }
      r.ahead.clear();
      // the board's last words are newer than every word that came before
      // them, and stand in place of the faint ones
      if (r.finished) r.words = r.finished;
      r.landed = r.claim ? null : r.words;
      r.closedAt = o.clock.now();
      if (r.words) land(r, r.words);
      r.words = "";
      cur = null;
      clear(r);
      if (r.alive) o.clock.cancel(r.alive);
      r.alive = 0;
      if (r.goTimer) o.clock.cancel(r.goTimer);
      r.goTimer = 0;
      for (const sent of r.sent.values()) if (sent.timer) o.clock.cancel(sent.timer);
      look(r, null);
      closeMic(r);
      closeEnc(r);
      // nothing more comes: the end says so (skip), so the board does not wait for the pieces
      // this page no longer holds
      if (kind !== "ended") skipEnd(r);
      o.compose.listening(r.target.ta, null);
      // the box as this listening left it: an answer that comes later adds to it
      // only while it still reads so
      if (r.id && r.landed !== null) r.left = o.compose.shownText(r.target.ta);
      // a listening let go with no sound at all heard nothing: it says so
      if (!says && r.spoke && !r.frames && r.endBy === "release") says = "early";
      const said = line(says, o.platform, o.provider ? o.provider() : "");
      if (said) o.note(r.target, said, reported(said, says));
      mark(r, "close", kind || says || "done");
      holdReport(r, kind);
      const claim = r.claim;
      r.claim = null;
      if (claim) claim(r.taken.join(" "));
      // the encoder for the next listening is made once this one is over
      if (o.opus) o.opus.listening(false);
      if (o.listens) o.listens(false);
    }

    // the words an answer that comes after the listening is over has for it: the
    // board's last words for a session it ended for want of audio (410 ended,
    // words), or the words of the events it carries numbered above the highest the
    // listening applied (r.seen), as the board's own last words are made: each
    // finished phrase in order, then the phrase heard after the last of them. An
    // answer that does not carry them from the next number on, unbroken, has none
    function lateWords(r: DictationRun, answer: SpeechAnswer) {
      const data = answer.ok || answer.status === 410 ? answer.data : null;
      if (!data) return "";
      if (answer.status === 410 && typeof data.words === "string" && data.words.trim()) return data.words.trim();
      const fresh = (data.events || []).filter(event => typeof event.n === "number" && event.n > r.seen)
        .sort((a, b) => a.n! - b.n!);
      const said: string[] = [];
      let heard = "", at = r.seen;
      for (const event of fresh) {
        if (event.n !== at + 1) break;
        at = event.n!;
        const text = String(event.text || "").trim();
        if (event.kind === "final") {
          if (text) said.push(text);
          heard = "";
        } else if (event.kind === "update") heard = text;
      }
      if (heard) said.push(heard);
      return said.join(" ");
    }

    // an answer that comes after the listening is over, from a post that was
    // still on its way or from the end that closing sent: the board's last words,
    // for a session it ended for want of audio, or the words of an end that came
    // after the page stopped waiting for it. What the faint words that went into
    // the box did not already hold is put in after them, once (what is put in is
    // part of what the box then holds, so a second answer with the same words adds
    // nothing), while the box has no listening of its own, still reads as the
    // listening left it (a send that emptied it, typing or another listening
    // since leave the words out) and the board still keeps the words
    function late(r: DictationRun, answer: SpeechAnswer | null) {
      if (cur || r.landed === null || !answer) return;
      // as long as the board keeps the words: the seconds it said it holds, else KEEP_MS
      if (o.clock.now() - r.closedAt > (r.hold ? r.hold * 1000 : KEEP_MS)) return;
      const words = lateWords(r, answer);
      if (!words) return;
      // the box still reads as the listening left it: the words before the place the
      // listening's last words went in are as they were, whatever was typed after them
      // (the whole box, for a listening that had no place)
      const text = o.compose.shownText(r.target.ta);
      if (r.place ? text.slice(0, r.place.at) !== r.place.before : text !== r.left) { r.landed = null; return; }
      const rest = after(words, r.landed);
      if (!rest) return;
      placed(r, o.compose.insertWords(r.target.ta, rest, r.place));
      r.landed = r.landed ? r.landed + " " + rest : rest;
      r.left = o.compose.shownText(r.target.ta);
    }

    function start(to: DictationTarget) {
      if (cur) return;
      const r: DictationRun = {
        state: "opening", why: "", target: to, id: "", mic: null, micReady: false, waits: false,
        shownAt: o.shown ? o.shown(to) : null,
        queue: [], queued: 0, seq: 0, inFlight: 0, next: 1, ahead: new Map(), over: null,
        words: "", level: 0, voiceAt: 0, pump: 0, cap: 0, tail: 0, endSent: false, micDone: false, rec: false,
        spoke: false, claim: null, taken: [], finished: "", landed: null, closedAt: 0, left: "",
        hold: 0, sent: new Map(), alive: 0, look: null, seen: 0, place: null,
        opus: false, enc: null, packets: [], flushing: false,
        went: false, goTimer: 0, retrying: false, wantsOpus: false, audio: false, frames: 0, ask: "unknown", doc: "",
        startedAt: o.clock.now(), micAskedAt: 0, micAt: 0, endedAt: 0, endBy: "", err: "", pieces: 0, cued: false,
        idle: wall() - lastHold >= IDLE_MS,
        stats: null, since: undefined, shown: undefined, encIn: 0, encOut: 0, phrases: 0,
        keys: null,
      };
      // the microphone's time to answer is counted from when it is asked for, which is the hold's start
      // unless the page's on sound goes first (lead)
      r.micAskedAt = r.startedAt;
      // the Space key's trail, when a Space press began this hold
      try { r.keys = o.keys ? o.keys() : null; } catch (error) {}
      // how long before this hold the page's last microphone closed, and the page last came on
      // screen, each left out where unknown
      if (lastMicClosed !== null) r.since = Math.max(0, Math.round(r.startedAt - lastMicClosed));
      try {
        const on = o.shownAt ? o.shownAt() : null;
        if (typeof on === "number" && Number.isFinite(on)) r.shown = Math.max(0, Math.round(r.startedAt - on));
      } catch (error) {}
      cur = r;
      // no encoder is made while a listening is open
      if (o.opus) o.opus.listening(true);
      if (o.listens) o.listens(true);
      // A phone makes the on sound before the page's audio goes to recording, which plays a page's
      // sounds at call volume or from the earpiece (lead), and asks for the microphone once the sound
      // is over, the page's step before it (beforeMic) with it
      let led: Promise<void> | null = null;
      try { led = o.lead ? o.lead() : null; } catch (error) {}
      r.cued = !!led;
      if (!led && o.beforeMic) o.beforeMic();
      open(r, led);
    }

    function open(r: DictationRun, led: Promise<void> | null) {
      // hold=1 says this page keeps every piece until the board has answered it and sends
      // them in order, which a board that holds (a newer one) answers by waiting for them
      // audio=opus says this page can send its audio as Opus (the board answers it, or not)
      // page and press say which page this is and which of its presses, so the board ends what this
      // page started before (pageName)
      r.wantsOpus = !!(o.opus && o.opus.ok() && !opusOff);
      // the board's answer (the go) and the microphone's are two answers on the same press, each
      // dealt with where the press is as it lands: the press listens as soon as the microphone
      // opens, and what it hears before the go is kept and goes once the go has come. The wait for
      // the go is bounded: a go that does not come in OFFLINE_MS closes the press, and a late one is
      // ended with skip (went). The start's request is not aborted, so that late answer is seen
      r.goTimer = o.clock.wait(OFFLINE_MS, () => { r.goTimer = 0; if (cur === r && !r.went) close(r, "offline"); });
      // A start that got no answer at all (the link failed under it: a phone's mobile data drops
      // several requests at once) is asked again after RETRY_MS, inside that bound, as a piece of
      // audio is: each try with the next press's number, so a try that did reach the board, its answer
      // lost, is ended there by the one after it (the board ends what this page started with a lower
      // number), and holds no place. While it is asked again the record button wears its ring (stuck),
      // not the plain microphone, since what is heard is not getting through yet. A press let go of
      // before it listened has nothing to send: it is not asked again, also when it is let go of
      // while the next try waits, and it closes as it did, the device offline
      const wanted = () => cur === r && !r.went && (r.state !== "ending" || r.spoke);
      const go = () => {
        ask("/speech/start?box=" + encodeURIComponent(r.target.box) + "&hold=1" + (r.wantsOpus ? "&audio=opus" : "") +
            "&page=" + pageName + "&press=" + ++presses, null)
          .then(answer => {
            if (!answer && wanted()) {
              mark(r, "go", "retry");
              r.retrying = true;
              stuck(r);
              o.clock.wait(RETRY_MS, () => {
                if (wanted()) { go(); return; }
                // let go of before it listened while this try waited: closed now, as a start that got no
                // answer closes it, not left for the give-up
                if (cur === r && !r.went) went(r, null);
              });
              return;
            }
            went(r, answer);
          });
      };
      go();
      const microphone = () => {
        let heard: Promise<DictationMic>;
        try { heard = o.mic(); } catch (error) { heard = Promise.reject(error); }
        heard.then(mic => opened(r, mic), error => refused(r, error));
      };
      if (!led) { microphone(); return; }
      const after = () => {
        // the press was closed while the sound played (the board refused it, say): its audio is not
        // switched to recording and the microphone is not asked for, nothing being left to switch it back
        if (cur !== r) return;
        r.micAskedAt = o.clock.now();
        if (o.beforeMic) o.beforeMic();
        microphone();
      };
      led.then(after, after);
    }

    // a press that sent nothing and will send nothing is ended with skip, once, as soon as the page
    // knows its session: the board frees its place at once and does not wait for pieces that are
    // not coming. An end the link loses is not sent again: this page's next start frees the place
    // all the same (pageName)
    function skipEnd(r: DictationRun) {
      if (!r.id || r.endSent) return;
      r.endSent = true;
      ask(route(r, "end", r.seq) + "&skip=1", null).then(answer => late(r, answer));
    }

    // the board's answer to the start, whenever it comes
    function went(r: DictationRun, answer: SpeechAnswer | null) {
      const id = answer && answer.ok && answer.data && typeof answer.data.session === "string" ? answer.data.session : "";
      if (cur !== r) {
        // the press is over (given up on, closed): a session that came late is put away, with skip
        // since nothing was sent to it
        if (id) ask("/speech/end?session=" + encodeURIComponent(id) + "&seq=0&skip=1", null);
        return;
      }
      r.went = true;
      r.retrying = false;
      if (r.goTimer) o.clock.cancel(r.goTimer);
      r.goTimer = 0;
      mark(r, "go", id ? "ok" : answer ? kindOf(answer) : "offline");
      if (!id) { close(r, answer ? kindOf(answer) : "offline"); return; }
      r.id = id;
      // the seconds the board waits for audio, when it holds; none from an older board
      const held = answer && answer.data ? answer.data.hold : 0;
      r.hold = typeof held === "number" && Number.isFinite(held) && held > 0 ? held : 0;
      r.audio = !!(r.wantsOpus && answer!.data!.audio === "opus");
      if (r.state === "opening") return;
      if (!r.spoke) {
        // the hold ended before the microphone opened: this press will never listen
        skipEnd(r);
        return;
      }
      // the press listened before the go: what it kept goes now, in order, then the rest
      if (!takeEncoder(r)) return;
      if (r.state === "listening") {
        // what was heard before the go goes now; with nothing heard yet the next piece's turn does it
        if (r.frames) send(r);
        stuck(r);
        return;
      }
      // the hold ended before the go: what finish put off is done now
      if (!r.hold) r.tail = o.clock.wait(END_MS, () => { r.tail = 0; close(r, r.over || ""); });
      drain(r);
    }

    // the board takes Opus: the audio goes through the encoder made for it beforehand, the audio
    // kept before the go fed to it first, in order. Not having it ends the listening, the board
    // having agreed to what this page cannot send
    function takeEncoder(r: DictationRun) {
      if (!r.audio || r.enc) return true;
      // the packets the encoder made before it was taken, from silence, come as it is taken: not
      // counted among those it gave (encOut)
      let taken = false;
      const kept = r.queue;
      r.queue = [];
      r.queued = 0;
      try {
        r.enc = o.opus!.take(
          (bytes, pcm) => {
            if (cur !== r || r.endSent) return;
            r.packets.push({ bytes, pcm });
            r.queued += pcm;
            if (taken) r.encOut++;
          },
          () => {
            opusOff = true;
            if (cur === r) close(r, "dropped");
          });
        r.opus = true;
        taken = true;
        for (const pcm of kept) { r.encIn++; r.enc.encode(pcm); }
      } catch (error) {
        opusOff = true;
        close(r, "dropped");
        return false;
      }
      return true;
    }

    // the microphone refused, or none opened
    function refused(r: DictationRun, error: unknown) {
      const name = error && (error as Error).name;
      const blocked = name === "NotAllowedError" || name === "SecurityError";
      if (cur !== r) {
        // given up on while opening. A refusal is still said: the person has just
        // answered the browser's question
        const said = blocked ? line("blocked", o.platform) : null;
        if (said) o.note(r.target, said);
        return;
      }
      r.micAt = o.clock.now();
      r.err = typeof name === "string" && /^[A-Za-z]{1,40}$/.test(name) ? name : "Error";
      // what the browser said it would ask, and where the page stood, as the page's microphone call
      // put them on its refusal (wire, openHeard)
      const said = error as { ask?: unknown; doc?: unknown } | null;
      if (said && typeof said.ask === "string") r.ask = said.ask;
      if (said && typeof said.doc === "string") r.doc = said.doc;
      // refused without the question: in under ASK_MS, the browser saying it would still ask
      // (prompt), as an iPhone refuses every hold of a page load after its question was
      // cancelled three times in it. The page may take it in hand, loading itself again
      // (wire, unasked), and then the line that the microphone is off is not said
      const unasked = blocked && r.micAt - r.micAskedAt < ASK_MS && r.ask === "prompt" && !!o.unasked && o.unasked(r.target);
      mark(r, "nomic", unasked ? "unasked" : blocked ? "blocked" : "quiet");
      close(r, blocked ? "blocked" : "quiet", unasked ? "" : undefined);
    }

    // the microphone opened
    function opened(r: DictationRun, heard: DictationMic) {
      if (cur !== r) {
        // given up on while opening: what arrived late is put away
        heard.close();
        lastMicClosed = o.clock.now();
        return;
      }
      r.micReady = true;
      r.micAt = o.clock.now();
      r.ask = typeof heard.ask === "string" ? heard.ask : "unknown";
      r.doc = typeof heard.doc === "string" ? heard.doc : "";
      mark(r, "mic", r.ask);
      if (r.state !== "opening") {
        // The hold ended before the microphone opened: nothing is listened for, so the microphone is
        // closed as it arrives, not when the board's session has answered, and no record button
        // or sound comes of it, and the press closes with its one line. When the hold ended by the
        // question (the finger lifted to answer it, the window's focus taken, a Space held through
        // it), which took ASK_MS or more, the microphone arriving is its Allow, and the person is
        // told it is and that the next hold talks, since this one was lost to the question. A hold
        // let go before the microphone was on says so
        const question = (r.endBy === "release" || r.endBy === "blur" || r.endBy === "question") &&
          questionMet(r.micAt - r.micAskedAt, r.ask);
        r.mic = heard;
        closeMic(r);
        close(r, "", question ? "allowed" : r.endBy === "release" ? "early" : "");
        return;
      }
      r.mic = heard;
      // the go has come: its Opus is taken as it listens
      if (r.id && !takeEncoder(r)) return;
      listen(r, heard);
    }

    // still held: this listens
    function listen(r: DictationRun, heard: DictationMic) {
      clear(r);
      r.state = "listening";
      r.spoke = true;
      r.voiceAt = o.clock.now();
      // the first phrase goes in where the caret stands as the listening begins, and so
      // does every one after it, each after the one before: typing after the hold ends
      // does not send the last words behind what was typed
      if (o.compose.placeOf) r.place = o.compose.placeOf(r.target.ta);
      show(r);
      // a microphone the page opened for a hold that waited for the last listening (wire, early) has
      // had its record button and its on sound already, which are not made again; one let go of while
      // it waited has had them taken away again (over), and its off sound
      r.rec = !heard.over;
      if (!heard.early && o.recording) o.recording(r.target, true);
      mark(r, "listen");
      if (!heard.early && !heard.cued && !r.cued) cue("on");
      heard.frames((pcm, loud) => {
        if (cur !== r || r.state !== "listening") return;
        r.frames++;
        r.level = loud;
        if (loudness(loud) >= VOICE_LEVEL) r.voiceAt = o.clock.now();
        if (o.sound) o.sound(loud);
        if (r.enc) { r.encIn++; r.enc.encode(pcm); return; }
        r.queue.push(pcm);
        r.queued += pcm.byteLength;
      });
      r.pump = o.clock.wait(PIECE_MS, () => tick(r));
      r.cap = o.clock.wait(CAP_MS, () => { r.cap = 0; finish(r, "cap"); });
      // a start already asked again shows its ring from the first moment (stuck)
      stuck(r);
      // a hold let go of while it waited: what it heard, kept and taken above, goes now, then the end
      if (heard.over) finish(r, heard.over);
    }

    function tick(r: DictationRun) {
      r.pump = 0;
      if (cur !== r || r.state !== "listening") return;
      // another card opened: the hold was for the card that was on screen
      if (o.shown && o.shown(r.target) !== r.shownAt) { finish(r, "card"); return; }
      // no voice and no new words for SILENT_MS: the hold is over, as the hour's cap would end it
      if (o.clock.now() - r.voiceAt >= SILENT_MS) { finish(r, "silence"); return; }
      send(r);
      stuck(r);
      r.pump = o.clock.wait(PIECE_MS, () => tick(r));
    }

    // up to PIECE_MAX bytes of the audio gathered, oldest first. An Opus listening's piece is
    // whole packets, oldest first, as many as stand for at most PIECE_MAX bytes of 16-bit audio
    // (one at least), their bytes joined
    function piece(r: DictationRun) {
      if (r.opus) return opusPiece(r);
      const size = Math.min(r.queued, PIECE_MAX);
      const out = new Int16Array(size / 2);
      let at = 0;
      while (at < out.length) {
        const head = r.queue[0], room = out.length - at;
        if (head.length <= room) { out.set(head, at); at += head.length; r.queue.shift(); }
        else { out.set(head.subarray(0, room), at); r.queue[0] = head.subarray(room); at += room; }
      }
      r.queued -= size;
      return out.buffer;
    }

    function opusPiece(r: DictationRun) {
      let count = 0, audio = 0, size = 0;
      while (count < r.packets.length && (count === 0 || audio + r.packets[count].pcm <= PIECE_MAX)) {
        audio += r.packets[count].pcm;
        size += r.packets[count].bytes.length;
        count++;
      }
      const out = new Uint8Array(size);
      let at = 0;
      for (const packet of r.packets.splice(0, count)) { out.set(packet.bytes, at); at += packet.bytes.length; }
      r.queued -= audio;
      return out.buffer as ArrayBuffer;
    }

    // whether another post may go: fewer than IN_FLIGHT are out, and none of them is
    // IN_FLIGHT numbers behind it or more (r.sent holds them in the order they were
    // numbered, so its first is the oldest the board has not answered). The board is then
    // never more than one piece ahead of one still on its way, and a piece that is stuck
    // holds the audio after it here, in order, until it is through
    function room(r: DictationRun) {
      if (r.inFlight >= IN_FLIGHT) return false;
      for (const seq of r.sent.keys()) return r.seq - seq < IN_FLIGHT;
      return true;
    }
    // posts what there is room for: audio while listening, and once the hold
    // has ended the rest of the audio, in pieces of at most PIECE_MAX, and then the
    // end itself, last; nothing once the board has said the listening is over
    function send(r: DictationRun) {
      if (r.over !== null || !r.id) return;
      while (cur === r && room(r) && r.queued > 0 &&
             (r.state === "listening" || r.queued > PIECE_MAX)) post(r, "audio", piece(r));
      // the end goes last, and for an Opus listening after the encoder's last packets (finish)
      if (cur === r && r.state === "ending" && !r.endSent && !r.flushing && room(r) && r.queued <= PIECE_MAX)
        post(r, "end", r.queued ? piece(r) : null);
    }
    // a post is kept until the board has answered it, so that a link that froze can be
    // gone through: it stays in flight, and is sent again with the same number and the
    // same piece (the board ignores a piece it has taken)
    function post(r: DictationRun, name: string, body: ArrayBuffer | null) {
      const seq = r.seq++;
      const sent: DictationPost = { name, seq, body, at: o.clock.now(), timer: 0, tries: 0 };
      r.sent.set(seq, sent);
      r.inFlight++;
      if (name === "end") r.endSent = true;
      // a piece of audio for the hold's report, the end's own last piece too: a short hold's
      // sound may all go with the end
      if (body) r.pieces++;
      // each piece of audio posted while the person talks is activity (the page's active minutes)
      if (name === "audio" && o.talked) o.talked();
      go(r, sent);
    }
    // each try of a post is given a time of its own, longer on each try of the same
    // piece: POST_MS, twice that, and so on up to POST_MAX_MS
    function go(r: DictationRun, sent: DictationPost) {
      sent.tries++;
      const limit = Math.min(POST_MS * 2 ** (sent.tries - 1), POST_MAX_MS);
      ask(route(r, sent.name, sent.seq), sent.body, limit).then(answer => answered(r, sent, answer));
    }
    // the give-up clock: posts that fail without a break for this long end the listening
    // as the device being offline does. OFFLINE_MS; for a board that holds, the seconds it
    // waits for audio less POST_MAX_MS, so that the page gives up inside the board's wait,
    // which runs from the last piece it took, and that came before the first failure that
    // starts this clock. An answer of any other kind stops it (a post that hangs fails when
    // its time limit passes). It is not stopped when the hold ends, and is cancelled by close
    function giveUp(r: DictationRun) {
      return r.hold ? Math.max(r.hold * 1000 - POST_MAX_MS, OFFLINE_MS) : OFFLINE_MS;
    }
    // a post that got no answer, or a gateway's 408, 502, 503 or 504, is sent again
    // after RETRY_MS, until the give-up clock runs out
    function answered(r: DictationRun, sent: DictationPost, answer: SpeechAnswer | null) {
      if (cur !== r) { late(r, answer); return; }
      if (!answer || RETRY_STATUS.has(answer.status)) {
        if (!r.alive) r.alive = o.clock.wait(giveUp(r), () => { r.alive = 0; close(r, "offline"); });
        sent.timer = o.clock.wait(RETRY_MS, () => { sent.timer = 0; if (cur === r) go(r, sent); });
        return;
      }
      if (r.alive) o.clock.cancel(r.alive);
      r.alive = 0;
      r.sent.delete(sent.seq);
      r.inFlight--;
      take(r, answer);
      send(r);
      stuck(r);
    }

    // When the answers say different things about how the listening ended, the
    // strongest stands: an error's kind over a finished end, and a finished end
    // over a session the board no longer had (a piece that came after the end
    // had closed it).
    const OVER_RANK: Record<string, number> = { ended: 1, "": 2 };
    const overRank = (kind: string | null) => (kind === null ? 0 : OVER_RANK[kind] || 3);

    // One answer, whichever post it is for (answered has dealt with a post the board
    // did not answer). Its words wait for their turn by number, one the page has
    // applied already is ignored (the board hands a word again until the page says it
    // has it), and an answer saying the listening is over (the end's, an error's kind,
    // a session gone) stops the microphone at once, and the listening ends once no post
    // is on its way, since one may still carry words heard before it. A 410 with done
    // is the board's answer to an end sent again: the end was done, not dropped.
    function take(r: DictationRun, answer: SpeechAnswer) {
      // a session the board ended for want of audio says so with the last words
      // its provider had (410 ended, words), or with the events above the page's got;
      // no other refusal's body is read
      const data = answer.ok || answer.status === 410 ? answer.data || {} : {};
      if (typeof data.words === "string" && data.words.trim()) r.finished = data.words.trim();
      for (const event of data.events || []) {
        if (typeof event.n === "number") { if (event.n >= r.next) r.ahead.set(event.n, event); }
        else put(r, event);
      }
      const over = answer.status === 410 && !data.done ? "ended" : !answer.ok && answer.status !== 410 ? kindOf(answer)
        : data.error ? data.error : data.done ? "" : null;
      if (over !== null && overRank(over) > overRank(r.over)) r.over = over;
      // the board could not decode the packets (kind audio), or refused a piece of them as not
      // whole: from the next hold this page sends 16-bit audio
      if (over === "audio" || (r.opus && answer.status === 400)) opusOff = true;
      if (r.over !== null && r.state === "listening") {
        r.state = "ending";
        clear(r);
        closeMic(r);
        closeEnc(r);
        r.tail = o.clock.wait(END_MS, () => { r.tail = 0; close(r, r.over || ""); });
      }
      // the words in the board's order, as far as they run unbroken
      while (cur === r && r.ahead.has(r.next)) {
        const event = r.ahead.get(r.next)!;
        r.ahead.delete(r.next);
        r.next++;
        put(r, event);
      }
      if (cur === r && r.over !== null && r.inFlight === 0) close(r, r.over);
    }

    // the hold is over, or a stop that keeps what has landed: the microphone
    // closes now, the board's answer to the end is waited for, and the hour's cap
    // and the two minutes of silence say so
    function finish(r: DictationRun, why: string) {
      if (cur !== r || r.state !== "listening") return;
      r.state = "ending";
      r.why = why;
      ended(r, why);
      clear(r);
      closeMic(r);
      // the last words are coming: the record button says so until they land
      look(r, "coming");
      if (why === "cap" || why === "silence") o.note(r.target, line(why, o.platform)!);
      // nothing was heard (no sound came from the microphone: a hold let go of as it opened): no
      // words can come, so nothing is waited for. It closes now, its end saying skip, so the board
      // lets its place go at once and the page is free for the next press, which would otherwise
      // wait for the provider's last answer about nothing (seconds, on the phone). A send that took
      // the listening is handed its words as it always was, once the end is answered
      if (!r.frames && !r.claim) { close(r, r.over || ""); return; }
      // before the go nothing goes, and whether the board holds is not known: the go's give-up
      // bounds the wait, and the go does what is put off here (went)
      if (!r.id) {
        // nothing was heard: nothing is waited for
        if (!r.frames && !r.queued) close(r, r.over || "");
        return;
      }
      // a board that holds is waited for until it answers the end or the give-up clock runs out
      if (!r.hold) r.tail = o.clock.wait(END_MS, () => { r.tail = 0; close(r, r.over || ""); });
      drain(r);
    }

    // the rest of the audio and the end, last: an Opus listening's last packets come from the
    // encoder, which is flushed before the end is posted (send holds it back until then): the
    // end must carry them
    function drain(r: DictationRun) {
      if (r.enc) {
        r.flushing = true;
        r.enc.flush().then(() => {
          r.flushing = false;
          closeEnc(r);
          send(r);
        });
        return;
      }
      send(r);
    }

    function end(why: string) {
      const r = cur;
      if (!r) return;
      ended(r, why);
      // the device lost its network: from the phone, the Mac is out of reach;
      // on the Mac the board itself still answers, so the line is the
      // connection's, not the board's
      if (why === "offline") { close(r, o.platform === "mac" ? "dropped" : "offline"); return; }
      // the page out of sight while a send waits for this listening's words
      // (takeWords): that send is in the page's memory alone until it goes, and a
      // phone may put a page in the background away for good, so it goes now, with
      // the words as they stand, faint ones included, as at the end of the wait
      if (why === "hidden" && r.claim) { close(r, r.over || ""); return; }
      // the hold let go of, or the window's focus lost, perhaps to the browser's
      // question about the microphone
      const asking = why === "release" || why === "blur";
      if (r.state === "opening") {
        // open() closes it once the microphone and the board have answered,
        // having listened for nothing. A microphone not yet open when the hold
        // ended by its release or a lost focus may be waiting on the person's
        // answer to the browser's question, which is waited for however long it
        // takes, so that a refusal is said and an Allow's microphone is closed.
        // Otherwise one still waiting after OPEN_MS is waiting on a board that
        // does not answer
        r.state = "ending";
        r.why = why;
        // the board has answered already: this press will never listen
        skipEnd(r);
        if (!r.micReady && asking) { r.waits = true; return; }
        r.tail = o.clock.wait(OPEN_MS, () => { r.tail = 0; close(r, ""); });
        return;
      }
      if (r.state === "ending" && r.waits) {
        // while that answer is waited for, a lost focus is the question's own;
        // any other stop (a hidden page, another card, a key), or any stop
        // once the microphone is open, closes it now
        if (asking && !r.micReady) return;
        close(r, "");
        return;
      }
      finish(r, why);
    }

    // Whether a reply box has words speech to text has not put in it yet: the
    // words heard so far stand faint there, or words came ahead of one still on
    // its way, or it listens, or the listening ended after it had listened and its
    // last words have not come. A listening still open is pending with nothing
    // faint, every word heard so far already in the box, since the words still on
    // their way are its own: a send takes it, which ends it, so a send never leaves
    // the microphone on. One still opening has listened for nothing, and one a send
    // has already taken has none left to take
    function pending(ta: unknown) {
      const r = cur;
      return !!r && r.target.ta === ta && !r.claim && !!(r.words || r.ahead.size || r.spoke);
    }
    // A send takes the listening's words for itself: the faint words leave the
    // box at once, a listening still open ends as a letting go does, and from
    // now on none of its words go into the box. fn is called once, with every
    // word the listening has, joined, when its last words are in: when the
    // board has answered the end (the board waits for the pieces before it and then
    // for the provider's last words), or the page has given up on the board (END_MS
    // after the hold ended for a board that does not hold, or the give-up clock for one
    // that does) or has gone out of sight, with the words as they stand, faint ones
    // included. False, and nothing taken, where nothing is pending
    function takeWords(ta: unknown, fn: (words: string) => void) {
      const r = cur;
      if (!r || !pending(ta)) return false;
      r.claim = fn;
      o.compose.listening(r.target.ta, null);
      if (r.state === "listening") finish(r, "send");
      return true;
    }

    return {
      state: () => (cur ? cur.state : "idle"),
      start, end, pending, takeWords,
      // whether the open listening's board holds: it waits for the audio this page keeps
      holds: () => !!cur && cur.hold > 0,
      // the faint words standing in a reply box now, which a send takes at its press
      faintWords: (ta: unknown) => {
        const r = cur;
        return r && r.target.ta === ta && !r.claim ? r.words : "";
      },
    };
  }

  // ---- the microphone ---------------------------------------------------------
  // The page's audio processing, made at the first press and kept. A press that
  // may become a hold, on the paperclip or the reply box, starts it at once,
  // inside the press, since a phone may refuse to start audio later on a
  // timer; a tap puts it back to rest.
  //
  // But not the press after a microphone that closed before any sound came from it, as the
  // Allow's does: a hold the iPhone's question ended listens for nothing, so the microphone
  // its Allow opens is closed the moment it arrives (session, opened). The next press then
  // leaves the context at rest, and the hold's microphone starts it once it is open
  // (openMic, forMic), which a phone lets happen with no tap while the page records. In the
  // records, of 1,569 holds that counted their sound up to Dec 8, three heard none for the
  // whole hold, and each was the hold right after an Allow whose press (or a held Space's
  // repeats) had started the context before its microphone opened, a few tenths of a second
  // after the Allow's microphone closed: the context said it ran, its clock never moved and
  // its audio thread never ran, through 11 to 29 restarts. Of the holds after an Allow whose
  // context was still at rest as the microphone opened, 16 of 16 heard sound. Which of the
  // two the phone did not take, the context started so soon after a microphone that was
  // open for 3 ms or the audio session turned to ambient and back to record under it, the
  // records cannot tell apart, and the simulator's stand-in microphone does neither.
  function audioPrime(win: Window & typeof globalThis): DictationAudio {
    let context: AudioContext | null = null, loaded: Promise<void> | null = null;
    // the starts asked of the context, and those it answered: every one goes through start, so
    // a hold's report can say that the phone was asked and never answered (openMic, starts)
    let asked = 0, answered = 0;
    // a microphone closed before any sound came from it: the context is left for the next one
    let waiting = false;
    const made = () => {
      if (!context) context = new win.AudioContext();
      return context;
    };
    // a start, counted as it is asked and again as it is answered; the caller's own promise is the
    // browser's, so each caller still deals with a refusal as it did
    const start = (c: AudioContext): Promise<void> => {
      asked++;
      const done = c.resume();
      done.then(() => { answered++; }, () => {});
      return done;
    };
    return {
      prime() {
        if (waiting) return;
        try {
          const c = made();
          if (c.state !== "running") start(c).catch(() => {});
        } catch (error) {}
      },
      // left for the next microphone to start (true, a microphone that closed before any sound
      // came from it), or a press may start it again (false, a microphone has opened)
      forMic(on) { waiting = on; },
      // put to rest whatever its state reads: a start asked for while the microphone
      // was open (openMic) may still be on its way, and the browser takes the two in
      // the order asked
      rest() {
        if (context && context.state !== "closed") context.suspend().catch(() => {});
      },
      // whether it has been made and reads running: a press or a listening has it going
      running: () => !!context && context.state === "running",
      context: made,
      worklet(c) {
        if (!loaded) loaded = c.audioWorklet.addModule(WORKLET_URL).catch(error => { loaded = null; throw error; });
        return loaded;
      },
      resume: start,
      starts: () => ({ asked, answered }),
    };
  }

  // The microphone, one channel with the browser's echo, noise and level
  // handling, fed through the worklet into 16 kHz 16-bit pieces. Every track
  // is stopped on close, and on any failure while opening.
  //
  // The context is kept drawing while the microphone is open. On an iPhone with
  // Bluetooth earphones in, the microphone turning on moves the earphones from
  // their music profile to their headset one: WebKit records in the play and
  // record category with Bluetooth hands-free allowed (AudioSessionIOS.mm), and
  // iOS routes a device that has both profiles to hands-free (AVAudioSession,
  // allowBluetoothA2DP). A context that draws hands the worklet its input,
  // silent or not (AudioWorkletNode.cpp), so a hold that sends no audio at all
  // is one whose context did not draw: the board's log has such holds of up to
  // 22 seconds, nearly all the first after the app came back on screen, each
  // followed by a hold that was heard. The context the press started can stop
  // drawing as the route changes under it, whatever its state reads, and one
  // asked to run once as the microphone opened may not have been let start. So
  // every WAKE_MS the context's clock is looked at: one that has not moved is
  // stopped and started again when it reads running, as the next hold's press
  // and microphone start it anew, and asked to run when it does not. Neither
  // needs a tap while the page records (AudioContext.cpp,
  // shouldDocumentAllowWebAudioToAutoPlay).
  //
  // Stopping and starting the same context never brought one back in the records (the three
  // holds after an Allow that heard nothing, 11 to 29 times each), while the hold after each,
  // its microphone closed and a new one opened, was heard. So a context that still reads
  // running with its clock standing at the look after it was stopped and started again has its
  // microphone opened anew, once in a hold (renew): the old one's tracks stopped, the context
  // put to rest, a new microphone asked for, and the context started once it is open, as the
  // press after an Allow now leaves it (audioPrime). The same node takes its sound, so the
  // listening goes on as it was. A hold whose report has wakes of 2 or more and woke 1 is one
  // this brought back.
  //
  // The cause of a hold that hears nothing is not proved, so the microphone reads what it can
  // of its own hold and hands it over once it has closed (stats), for the hold's report: the
  // context's state and clock, the restarts and the starts the phone answered, the sound
  // frames that came and how loud, what the audio thread says of its calls, the track's state
  // and the phone's audio session, as numbers and names of states only. It only reads.
  async function openMic(win: Window & typeof globalThis, audio: DictationAudio, clock: DictationClock): Promise<DictationMic> {
    const media = win.navigator.mediaDevices;
    if (!media || typeof media.getUserMedia !== "function") {
      const none = new Error("no microphone");
      none.name = "NotFoundError";
      throw none;
    }
    // the hold's microphone: a new one in its place once, when the context will not draw (renew)
    let stream = await media.getUserMedia({ audio: MIC_AUDIO });
    const stopTracks = () => { for (const track of stream.getTracks()) track.stop(); };
    // the listeners the hold's report adds (below), taken off at close, or here when the
    // microphone fails to open, so none is left on the context kept for the next hold
    const unlisten: (() => void)[] = [];
    try {
      // What the hold read of itself, for its report (stats): numbers and the names of
      // states, never audio, words, a track's label or a device's id. Every read is in try
      // and an unreadable field is left out, so none of it can break a listening. The
      // listeners it adds (the context's, the audio session's, the track's mutes and the
      // node's errors) are removed at close, before the context, kept for the next hold, is
      // put to rest
      const said: DictationMicStats = {};
      const read = <T>(fn: () => T): T | undefined => { try { return fn(); } catch (error) { return undefined; } };
      const whole = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined);
      const word = (value: unknown) => (typeof value === "string" && /^[a-z-]{1,16}$/.test(value) ? value : undefined);
      // a name and its value into the stats, left out when the value is not known
      const put = <K extends keyof DictationMicStats>(name: K, value: DictationMicStats[K] | undefined) => {
        if (value !== undefined) said[name] = value;
      };
      const listen = (target: Partial<EventTarget> | null | undefined, type: string, fn: () => void) => {
        try {
          if (!target || typeof target.addEventListener !== "function") return false;
          target.addEventListener(type, fn);
          unlisten.push(() => { try { target.removeEventListener!(type, fn); } catch (error) {} });
          return true;
        } catch (error) { return false; }
      };
      let ctxInt: number | undefined, sessInt: number | undefined, mutes: number | undefined, perr = 0;
      let track = read(() => stream.getAudioTracks()[0]);
      const trackState = (t: MediaStreamTrack) => (t.readyState === "ended" ? "ended" : t.readyState === "live" ? (t.muted ? "muted" : "live") : undefined);
      const muted = () => { mutes = (mutes || 0) + 1; };
      if (track) {
        const first = track;
        put("track", word(read(() => trackState(first))));
        put("mic_rate", whole(read(() => first.getSettings().sampleRate)));
        if (listen(first, "mute", muted)) mutes = 0;
      }
      const context = audio.context();
      // the state it is in as the microphone answers, before the page asks it to run
      put("ctx", word(read(() => String(context.state))));
      put("rate", whole(read(() => context.sampleRate)));
      if (listen(context, "statechange", () => { if (read(() => String(context.state)) === "interrupted") ctxInt = (ctxInt || 0) + 1; })) ctxInt = 0;
      // the phone's audio session, only read, never set (the page's own steps set it)
      const session = read(() => win.navigator.audioSession as unknown as ({ type?: unknown; state?: unknown } & Partial<EventTarget>) | undefined);
      if (session) {
        put("sess_type", word(read(() => session.type)));
        put("sess", word(read(() => session.state)));
        // a browser that gives only the type never says its state turned
        if (said.sess !== undefined && listen(session, "statechange", () => { if (read(() => session.state) === "interrupted") sessInt = (sessInt || 0) + 1; })) sessInt = 0;
      }
      // not waited for: a phone that holds a start back until the next press
      // would hold this hold back with it (wire starts it again on a repeat). A press may start
      // the context again from here on (audioPrime)
      audio.forMic(false);
      if (context.state !== "running") audio.resume(context).catch(() => {});
      await audio.worklet(context);
      let source = context.createMediaStreamSource(stream);
      const node = new win.AudioWorkletNode(context, WORKLET_NAME, {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers",
      });
      try { node.onprocessorerror = () => { perr++; }; } catch (error) {}
      const shrink = resampler(context.sampleRate, RATE);
      let take: ((pcm: Int16Array, loud: number) => void) | null = null;
      // the sound frames that came: how many, when the first did, the longest time with none, the
      // loudest, and those of pure silence; and what the audio thread last said of itself (calls)
      let openedAt = 0, lastAt = 0, frames = 0, first = -1, gap = 0, loud = 0, still = 0;
      let calls: number | undefined, bare: number | undefined;
      const tally = (rms: number) => {
        const now = clock.now();
        if (!frames) first = now - openedAt;
        gap = Math.max(gap, now - lastAt);
        lastAt = now;
        frames++;
        loud = Math.max(loud, Math.round(loudness(rms) * 100));
        if (rms === 0) still++;
      };
      node.port.onmessage = event => {
        const frame = event.data;
        if (frame instanceof Float32Array) {
          const rms = level(frame);
          try { tally(rms); } catch (error) {}
          if (take) take(toPcm16(shrink(frame)), rms);
          return;
        }
        // not a frame: the audio thread's own word, how many times it ran and how many with no input
        try {
          if (frame && typeof frame === "object" && typeof frame.calls === "number" && typeof frame.bare === "number") {
            calls = whole(frame.calls);
            bare = whole(frame.bare);
          }
        } catch (error) {}
      };
      source.connect(node);
      // the node is drawn by the graph only while it reaches the output; it
      // writes nothing, so what reaches it is silence
      node.connect(context.destination);
      // where the clock and the starts stood as the microphone opened
      const startedWith = read(() => audio.starts());
      const startedAt = read(() => context.currentTime);
      openedAt = lastAt = clock.now();
      let open = true, was = context.currentTime, watch = 0, restarting = false, wakes = 0, woke = 0, waking = false;
      const wake = () => {
        if (context.state !== "running") { audio.resume(context).catch(() => {}); return; }
        if (restarting) return;
        restarting = true;
        context.suspend().then(() => (open ? audio.resume(context) : undefined))
          .catch(() => {}).then(() => { restarting = false; });
      };
      // The microphone opened anew, once in a hold (above): the old one's source taken off the node
      // and its tracks stopped, the context put to rest, a new microphone asked for, its source put
      // on the same node and the context started. While that goes on the clock is not looked at, so
      // nothing starts the context before the new microphone is open. One that does not come leaves
      // the hold hearing nothing, as it was, until it ends; one that comes after the hold has ended
      // is closed as it comes
      let renewed = false, renewing = false, standing = 0;
      const renew = () => {
        renewed = renewing = true;
        try { source.disconnect(); } catch (error) {}
        stopTracks();
        Promise.resolve().then(() => context.suspend()).catch(() => {})
          .then(() => (open ? media.getUserMedia({ audio: MIC_AUDIO }) : null))
          .then(fresh => {
            if (!fresh) return undefined;
            if (!open) { for (const t of fresh.getTracks()) t.stop(); return undefined; }
            stream = fresh;
            const now = read(() => fresh.getAudioTracks()[0]);
            if (now) { track = now; listen(now, "mute", muted); }
            source = context.createMediaStreamSource(fresh);
            source.connect(node);
            return audio.resume(context);
          })
          .catch(() => {})
          .then(() => { renewing = false; });
      };
      const look = () => {
        watch = 0;
        if (!open) return;
        if (renewing) { watch = clock.wait(WAKE_MS, look); return; }
        const now = context.currentTime;
        if (now === was) {
          wakes++;
          waking = true;
          // the looks in a row that found the clock standing while the context read running: at the
          // second, the stop and start the first made has not brought it back
          standing = context.state === "running" ? standing + 1 : 0;
          if (standing >= 2 && !renewed && !restarting) renew();
          else wake();
        } else {
          standing = 0;
          if (waking) {
            woke++;
            waking = false;
          }
        }
        was = now;
        watch = clock.wait(WAKE_MS, look);
      };
      watch = clock.wait(WAKE_MS, look);
      // the end values, read before anything is stopped or put to rest, and the listeners taken off
      let counted = false;
      const count = () => {
        if (counted) return;
        counted = true;
        put("ctx_end", word(read(() => String(context.state))));
        put("ctx_int", ctxInt);
        const moved = read(() => context.currentTime - startedAt!);
        put("clock", startedAt === undefined ? undefined : whole(moved === undefined ? undefined : moved * 1000));
        put("wakes", wakes);
        put("woke", woke);
        const now = read(() => audio.starts());
        if (now && startedWith) {
          put("resumes", whole(now.asked - startedWith.asked));
          put("resumed", whole(now.answered - startedWith.answered));
        }
        put("frames", frames);
        if (frames) put("first", whole(first));
        put("gap", whole(Math.max(gap, clock.now() - lastAt)));
        if (frames) put("loud", loud);
        put("still", still);
        put("calls", calls);
        put("bare", bare);
        put("perr", perr);
        // the track it holds now: a new one once the microphone was opened anew (renew)
        const last = track;
        if (last) put("track_end", word(read(() => trackState(last))));
        put("mutes", mutes);
        if (session) put("sess_end", word(read(() => session.state)));
        put("sess_int", sessInt);
        for (const off of unlisten) off();
        try { node.onprocessorerror = null; } catch (error) {}
      };
      return {
        frames(fn) { take = fn; },
        stats: () => ({ ...said }),
        close() {
          try { count(); } catch (error) {}
          open = false;
          if (watch) clock.cancel(watch);
          watch = 0;
          take = null;
          node.port.onmessage = null;
          try { node.port.postMessage("stop"); } catch (error) {}
          try { source.disconnect(); node.disconnect(); } catch (error) {}
          stopTracks();
          // closed before any sound came from it (the Allow's, closed as it arrives): the next press
          // leaves the context at rest for its microphone to start (audioPrime)
          if (!frames) audio.forMic(true);
          audio.rest();
        },
      };
    } catch (error) {
      for (const off of unlisten) off();
      stopTracks();
      throw error;
    }
  }

  // ---- the audio as Opus ---------------------------------------------------------
  // The browser's own Opus encoder (WebCodecs AudioEncoder: Safari 26 and later, Chrome), fed the
  // 16 kHz audio the page makes anyway. It answers packets of its own 20 ms, each as bytes led by
  // its length in two bytes, little-endian, with the size in bytes of the 16-bit audio it stands for
  // (640 for 20 ms), which the pieces and their limit are counted in (session). The encoding runs
  // in the browser's own code, not in this page's script.
  //
  // check, run once for the page and by the page's wiring when it is first armed (never at load),
  // says whether the browser has the encoder, takes the configuration and passes a self-test: 60 ms
  // of silence encoded and flushed must give at least one packet of 1 to PACKET_MAX bytes and no
  // error. Whatever throws is no.
  //
  // A listening never makes its own encoder: it takes one made beforehand (take), while the page
  // is idle (no listening open and, as idle says, the microphone's audio at rest), and fed WARM_MS
  // of silence, from which the browser builds its encoder (WebKit builds it from the first audio it
  // is fed, AudioEncoderCocoa); an iPhone whose encoder was built while its microphone was open
  // heard nothing for the whole hold. One is made once the check passes, and the next SPARE_MS
  // after each listening is over (listening), or SPARE_MS later again while the page is not idle;
  // one that failed is put away and made anew. It is ready once it has given a packet, and the
  // packets it gives before it is taken are handed over with it, so the board decodes the stream
  // from its first packet. ok says the check passed and one is ready, false until then, so a hold
  // that comes first asks for no Opus.
  function opusEncoder(win: Window & typeof globalThis, clock: DictationClock, idle?: () => boolean): DictationOpus {
    let checked: Promise<boolean> | null = null, good = false;
    let spare: DictationOpusSpare | null = null, spareTimer = 0;
    function make(onPacket: (bytes: Uint8Array, pcm: number) => void, onError: (error: unknown) => void): DictationOpusRun {
      let fed = 0, closed = false;
      const fail = (error: unknown) => { if (!closed) onError(error); };
      const encoder = new win.AudioEncoder({
        output: chunk => {
          if (closed) return;
          let bytes: Uint8Array;
          try {
            const size = chunk.byteLength;
            if (size < 1 || size > PACKET_MAX) throw new RangeError("an Opus packet of " + size + " bytes");
            bytes = new Uint8Array(2 + size);
            bytes[0] = size & 255;
            bytes[1] = size >> 8;
            chunk.copyTo(bytes.subarray(2));
          } catch (error) { fail(error); return; }
          // the 16-bit audio the packet stands for: its length in microseconds at 2 bytes a sample
          const span = typeof chunk.duration === "number" && chunk.duration > 0 ? chunk.duration : 20000;
          onPacket(bytes, Math.round(span * RATE * 2 / 1e6));
        },
        error: error => fail(error),
      });
      encoder.configure(OPUS);
      return {
        encode(pcm) {
          if (closed || !pcm.length) return;
          try {
            const data = new win.AudioData({
              format: "s16", sampleRate: RATE, numberOfFrames: pcm.length, numberOfChannels: 1,
              timestamp: Math.round(fed * 1e6 / RATE), data: pcm as Int16Array<ArrayBuffer>,
            });
            fed += pcm.length;
            try { encoder.encode(data); } finally { data.close(); }
          } catch (error) { fail(error); }
        },
        // resolves once the encoder has given every packet for what it was fed, or after ms (a
        // flush that never answers, or an encoder already closed or failed, never holds the end back)
        flush(ms = FLUSH_MS) {
          return new Promise<void>(resolve => {
            let timer = 0, done = false;
            const end = () => {
              if (done) return;
              done = true;
              if (timer) clock.cancel(timer);
              timer = 0;
              resolve();
            };
            timer = clock.wait(ms, () => { timer = 0; end(); });
            if (closed) { end(); return; }
            try { encoder.flush().then(end, end); } catch (error) { end(); }
          });
        },
        close() {
          if (closed) return;
          closed = true;
          try { if (encoder.state !== "closed") encoder.close(); } catch (error) {}
        },
      };
    }
    // whether there is an encoder that is not failed, ready or still warming
    const kept = () => !!spare && !spare.failed;
    // the next listening's encoder, made now when the page is idle, and otherwise SPARE_MS later
    function warm() {
      if (!good || kept()) return;
      if (idle && !idle()) { later(SPARE_MS); return; }
      if (spare && spare.run) spare.run.close();
      const s: DictationOpusSpare = { run: null, ready: false, failed: false, packets: [], onPacket: null, onError: null };
      spare = s;
      try {
        s.run = make(
          (bytes, pcm) => {
            if (s.onPacket) { s.onPacket(bytes, pcm); return; }
            s.packets.push({ bytes, pcm });
            s.ready = true;
          },
          error => {
            s.failed = true;
            if (s.onError) s.onError(error);
          });
        s.run.encode(new Int16Array(RATE * WARM_MS / 1000));
      } catch (error) { s.failed = true; }
    }
    function later(ms: number) {
      if (spareTimer) clock.cancel(spareTimer);
      spareTimer = clock.wait(ms, () => { spareTimer = 0; warm(); });
    }
    // a listening opens (on), when none is made, or is over, and the next is made SPARE_MS later
    function listening(on: boolean) {
      if (spareTimer) clock.cancel(spareTimer);
      spareTimer = 0;
      if (!on && good && !kept()) later(SPARE_MS);
    }
    // the ready encoder, handed to a listening with the packets it has given: throws when none is
    function take(onPacket: (bytes: Uint8Array, pcm: number) => void, onError: (error: unknown) => void): DictationOpusRun {
      const s = spare;
      if (!s || !s.run || !s.ready || s.failed) throw new Error("no Opus encoder is ready");
      spare = null;
      s.onPacket = onPacket;
      s.onError = onError;
      for (const packet of s.packets.splice(0)) onPacket(packet.bytes, packet.pcm);
      return s.run;
    }
    function check() {
      if (checked) return checked;
      checked = (async () => {
        try {
          if (typeof win.AudioEncoder !== "function" || typeof win.AudioData !== "function") return false;
          const support = await win.AudioEncoder.isConfigSupported(OPUS);
          if (!support || !support.supported) return false;
          const sizes: number[] = [];
          let failed = false;
          const probe = make(bytes => { sizes.push(bytes.length - 2); }, () => { failed = true; });
          probe.encode(new Int16Array(RATE * 60 / 1000));
          await probe.flush(CHECK_MS);
          probe.close();
          good = !failed && sizes.length > 0 && sizes.every(n => n >= 1 && n <= PACKET_MAX);
        } catch (error) { good = false; }
        warm();
        return good;
      })();
      return checked;
    }
    return { ok: () => good && !!spare && spare.ready && !spare.failed, check, make, take, listening };
  }

  // ---- the microphone's two sounds ---------------------------------------------
  // A soft sound when the microphone turns on and another when it turns off:
  // three sine tones each, a breath apart, each in the reply chime's shape, a
  // short linear rise and then a fall to nothing, at the chime's output level
  // (CUE_LEVEL). On blooms upward, C5, E5 and G5, and is over in 0.24 s; off
  // fades downward, G5, E5 and C5, and is over in 0.38 s.
  const CUE_LEVEL = 0.6;
  const CUE_NOTES: Record<DictationCue, CueNote[]> = {
    on: [
      { f: 523.25, t: 0, peak: 0.075, attack: 0.03, len: 0.16 },
      { f: 659.26, t: 0.03, peak: 0.075, attack: 0.03, len: 0.16 },
      { f: 783.99, t: 0.06, peak: 0.075, attack: 0.03, len: 0.16 },
    ],
    off: [
      { f: 783.99, t: 0, peak: 0.07, attack: 0.025, len: 0.28 },
      { f: 659.26, t: 0.04, peak: 0.07, attack: 0.025, len: 0.28 },
      { f: 523.25, t: 0.08, peak: 0.07, attack: 0.025, len: 0.28 },
    ],
  };
  // a sound asked for while its context is still starting is played if the context
  // runs within this long, and dropped after it, never held for later
  const CUE_WAIT_MS = 250;
  // the phone's sound switch is read before its on sound (wire, leadCue), and waited for this long at
  // most
  const CUE_READ_MS = 150;
  // a sound's start is this far ahead of the context's clock, and its context is
  // left running this long past its end before the page puts it to rest
  const CUE_LEAD = 0.01;
  const CUE_LINGER = 0.3;

  // One sound from `when` on `ctx`: each of its tones starts its own offset
  // after `when`, rises from silence to its peak and falls to nothing, 20 ms
  // later silent. Answers its length in seconds, to the last tone's silence.
  function playCue(ctx: BaseAudioContext, kind: DictationCue, when: number) {
    const out = ctx.createGain();
    out.gain.value = CUE_LEVEL;
    out.connect(ctx.destination);
    let end = 0;
    for (const n of CUE_NOTES[kind]) {
      const start = when + n.t;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.f, start);
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(n.peak, start + n.attack);
      g.gain.exponentialRampToValueAtTime(0.0001, start + n.len);
      g.gain.linearRampToValueAtTime(0, start + n.len + 0.02);
      osc.connect(g); g.connect(out);
      osc.start(start); osc.stop(start + n.len + 0.03);
      end = Math.max(end, n.t + n.len + 0.02);
    }
    return end;
  }

  // The page's two sounds. They play on the audio context the page keeps for its
  // reply chime (page.chimeContext), where it has one, and on a context of their
  // own where it has not; the own one is started inside the press that may become
  // a hold (prime), since a phone plays nothing from a context started later, and
  // is put to rest once nothing plays (settle). The page's sound switch (muted)
  // silences them, and a muted page starts no audio for them. Whatever goes wrong
  // with a sound is let go: a listening never depends on one.
  // A phone's audio is taken for a sound only as it plays (take), so it is heard
  // through the phone's silent mode, and handed back once it is over (handBack), so
  // other apps' audio, music, plays on beside the page the rest of the time (the page
  // says where its audio goes back to, soundOver: "playback" while a card's video plays): a
  // context merely started inside a press takes nothing. A sound made while the
  // microphone is open plays in the recording's session, which is left as it is.
  function cues(win: Window & typeof globalThis, clock: DictationClock, page: DictationPage): DictationCues {
    let own: AudioContext | null = null, restTimer = 0, busyUntil = 0, backTimer = 0, took = false, starting = 0, restAsked = false;
    const muted = () => {
      try { return !!(page.muted && page.muted()); } catch (error) { return false; }
    };
    const context = (): AudioContext | null => {
      try {
        const shared = page.chimeContext ? page.chimeContext() : null;
        if (shared) return shared;
        if (!own) own = new win.AudioContext();
        return own;
      } catch (error) { return null; }
    };
    const unrest = () => {
      if (restTimer) clock.cancel(restTimer);
      restTimer = 0;
    };
    const started = (c: AudioContext) => {
      try { if (c.state !== "running") Promise.resolve(c.resume()).catch(() => {}); } catch (error) {}
    };
    function take() {
      try {
        const session = win.navigator.audioSession;
        if (!session || session.type === "play-and-record") return;
        session.type = "playback";
        took = true;
      } catch (error) {}
    }
    function handBack() {
      if (backTimer) clock.cancel(backTimer);
      backTimer = 0;
      if (!took) return;
      const rest = busyUntil - clock.now();
      if (rest > 0) { backTimer = clock.wait(rest, handBack); return; }
      took = false;
      try {
        if (page.soundOver) { page.soundOver(); return; }
        const session = win.navigator.audioSession;
        if (session && session.type === "playback") session.type = "ambient";
      } catch (error) {}
    }
    // the own context is put to rest whatever its state reads, as the microphone's is (audioPrime):
    // a start the press asked for may still be on its way, and the browser takes the two in the
    // order asked. One left running is started again by the phone itself the moment the app comes
    // back to the front (WebKit, MediaSessionManagerInterface.cpp, applicationWillEnterForeground),
    // which takes the phone's audio from other apps' music as the app opens. A sound still waiting
    // for its context to start is let play first, and a rest asked meanwhile is kept (restAsked) and
    // made once the last start is over, so the context that sound woke is put to rest after it, too
    function settle() {
      unrest();
      if (!own || own.state === "closed") return;
      if (starting) { restAsked = true; return; }
      restAsked = false;
      const rest = busyUntil - clock.now();
      if (rest > 0) { restTimer = clock.wait(rest, () => { restTimer = 0; settle(); }); return; }
      try { own.suspend().catch(() => {}); } catch (error) {}
    }
    // a start a sound waited for is over, whether it played or was dropped: the rest asked while it
    // was on its way is made now, unless a press or a newer sound has voided it
    const startOver = () => {
      starting--;
      if (!starting && restAsked) settle();
    };
    return {
      prime() {
        if (muted()) return;
        unrest();
        restAsked = false;
        const c = context();
        if (c) started(c);
      },
      // answers once the sound is over, or at once where none is made or the context did not start in
      // time (CUE_WAIT_MS): a step that follows the sound waits for it (wire, leadCue)
      play(kind) {
        if (muted()) return Promise.resolve();
        const c = context();
        if (!c) return Promise.resolve();
        restAsked = false;
        let over = () => {};
        const done = new Promise<void>(resolve => { over = resolve; });
        let played = false;
        const go = () => {
          let len = 0;
          played = true;
          try {
            unrest();
            take();
            len = playCue(c, kind, c.currentTime + CUE_LEAD);
            busyUntil = clock.now() + (CUE_LEAD + len + CUE_LINGER) * 1000;
          } catch (error) {}
          handBack();
          clock.wait(Math.round((CUE_LEAD + len) * 1000), over);
        };
        if (c.state === "running") { go(); return done; }
        const asked = clock.now();
        starting++;
        // a start that is not here by then is too late for the sound (below), and nothing waits for it
        clock.wait(CUE_WAIT_MS, () => { if (!played) over(); });
        try {
          Promise.resolve(c.resume()).then(() => {
            if (c.state === "running" && clock.now() - asked < CUE_WAIT_MS) go();
            else over();
          }).catch(() => { over(); }).then(startOver);
        } catch (error) { over(); startOver(); }
        return done;
      },
      settle,
    };
  }

  // ---- how a hold ended, to the board's log -----------------------------------------
  // One POST /speech/hold per hold, its fields in the query (a body would only be more to
  // parse), sent when the listening closes. Kept alive past a page that is going away, and
  // never waited for: a board that does not know the route (an older one) answers 404, and
  // nothing is said of it.
  // The fields past those, each optional, in this order: whole numbers and the names of states
  // (the board checks each against its own shape, HOLD_EXTRA in server.py), so that none can carry
  // audio, words, a track's label or a device's id
  const HOLD_EXTRA: [string, "number" | "word"][] = [
    ["since", "number"], ["shown", "number"],
    ["ctx", "word"], ["ctx_end", "word"], ["ctx_int", "number"],
    ["clock", "number"], ["rate", "number"], ["mic_rate", "number"],
    ["wakes", "number"], ["woke", "number"], ["resumes", "number"], ["resumed", "number"],
    ["frames", "number"], ["first", "number"], ["gap", "number"], ["loud", "number"], ["still", "number"],
    ["calls", "number"], ["bare", "number"], ["perr", "number"],
    ["track", "word"], ["track_end", "word"], ["mutes", "number"],
    ["sess_type", "word"], ["sess", "word"], ["sess_end", "word"], ["sess_int", "number"],
    ["enc_in", "number"], ["enc_out", "number"], ["phrases", "number"],
    ["keys", "word"], ["keys_lead", "number"], ["keys_cut", "number"],
    ["ask", "word"], ["doc", "word"],
  ];
  function holdReportUrl(held: DictationHoldReport) {
    const text = (name: string, value: string) => (value ? "&" + name + "=" + encodeURIComponent(value) : "");
    let more = "";
    for (const [name, kind] of HOLD_EXTRA) {
      const value: unknown = (held as unknown as Record<string, unknown>)[name];
      // a number that is not a whole number of 0 or more is left out, and so is one past the nine
      // digits the board takes (HOLD_NUMBER), which would lose the whole report, and anything that
      // is not the kind of word the field is
      if (kind === "number") {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0 && Math.round(value) <= 999999999) more += "&" + name + "=" + Math.round(value);
      } else if (typeof value === "string") more += text(name, value);
    }
    return "/speech/hold?device=" + held.device + "&end=" + held.end + text("by", held.by) + text("kind", held.kind)
      + text("err", held.err) + "&held=" + held.held + (held.mic >= 0 ? "&mic=" + held.mic : "")
      + (held.idle ? "&idle=1" : "") + "&pieces=" + held.pieces + more;
  }
  function reportHold(win: Window & typeof globalThis, held: DictationHoldReport) {
    try { Promise.resolve(win.fetch(holdReportUrl(held), { method: "POST", keepalive: true })).catch(() => {}); } catch (error) {}
  }

  // ---- a page's wiring ----------------------------------------------------------
  // The holds and the listening put on a page, off until the board's reading
  // turns them on (setOn). On, the page's document carries the listeners in its
  // capture pass, ahead of every listener of the page's own: the keys for the
  // space hold; the presses for the paperclip hold (.clipbtn) on a page that
  // has one (clipBox), for the reply box hold on a page that has one
  // (pressBox) and for the record button; the click after a hold, and the
  // mouse events and the menu that follow a hold on the reply box; and the
  // window losing the focus (but for a finger held on the reply box), the page
  // hidden or the device losing its network, which each stop a listening. Off,
  // none of them is on the page at all.
  function wire(page: DictationPage, env?: DictationEnv): DictationWiring {
    const doc = env ? env.doc : document, win = env ? env.win : window;
    const clock: DictationClock = {
      now: () => win.performance.now(),
      wall: () => Date.now(),
      wait: (ms, fn) => win.setTimeout(fn, ms),
      cancel: timer => win.clearTimeout(timer),
    };
    const compose = () => win.ComposeFormat;
    // the provider the board's reading names (use), whose own lines a failure is said in
    let using = "";
    const audio = audioPrime(win);
    // when the page last came on screen, on the clock's time (null until it is known): the page
    // armed while on screen, a hidden page shown again, or one shown from the back-forward cache.
    // A hold's report says how long before it that was (shown): every silent hold so far came
    // soon after the page came on screen
    let shownAt: number | null = null;
    const sounds = cues(win, clock, page);
    // The phone's on sound, made before the page's audio goes to recording (beforeMic) and the
    // microphone is asked for. As the microphone takes the phone's audio it plays a page's sounds at call
    // volume, or from the earpiece (WebKit bugs 236219 and 218012), so an on sound made as the microphone
    // answers is not heard; made first, in the session the off sound plays in, it is, and the microphone
    // is asked for once it is over (session, start; early), about a quarter of a second later. Answers
    // when the sound is over, or at once where none is made (the page's sounds are muted). A page that
    // reads its sound switch from the board (beforeCue) has it read first, waited for CUE_READ_MS at
    // most, so a switch turned a moment ago already counts. Only where the browser has an audio session to
    // switch (Safari's): the Mac's narrow window and other browsers make the sound as the microphone answers
    const leadCue = (): Promise<void> | null => {
      if (page.platform !== "phone") return null;
      try { if (!win.navigator.audioSession) return null; } catch (error) { return null; }
      if (!page.beforeCue) return sounds.play("on");
      let read: Promise<unknown>;
      try { read = Promise.resolve(page.beforeCue()); } catch (error) { read = Promise.resolve(); }
      const bound = new Promise<void>(done => { clock.wait(CUE_READ_MS, done); });
      return Promise.race([read.catch(() => {}), bound]).then(() => sounds.play("on"));
    };
    // the page's own sound context rests once no dictation is on: not while a hold waits for the last
    // listening to end (it listens next, on that context), and not while a press that may become a hold
    // is down (it started the context itself, in the press)
    const restSounds = () => {
      if (pendingHold || (box && box.state() === "armed") || (clip && clip.state() === "armed")) return;
      sounds.settle();
    };
    // an earlier page kept the time of its last microphone here, to ask for the microphone as it
    // loaded; this one asks only at a hold, so the key is taken away
    try { win.localStorage.removeItem(OLD_MIC_USED_KEY); } catch (error) {}
    // A microphone refused without the question (session, refused): an iPhone whose question was
    // cancelled three times in one page load refuses every hold after them, at once and without
    // asking, until the page loads again, and then asks again (the simulator, Dec 8; on Dec 5 seven
    // holds in a row failed so until a reload). A page that can load itself again (reload: the phone
    // page, not the Mac's narrow view) does so then, once, keeping what is typed and the open card,
    // so the next hold brings the question back, and says nothing first. Not twice in a row: a page
    // that has just loaded for it (MIC_RELOAD_KEY) says the refusal's line, as one the person chose
    // in Settings is, until a microphone of its opens or the question comes back. A reload that
    // cannot happen says the line too
    let reloadedForMic = false;
    try {
      if (win.sessionStorage.getItem(MIC_RELOAD_KEY)) {
        reloadedForMic = true;
        win.sessionStorage.removeItem(MIC_RELOAD_KEY);
      }
    } catch (error) {}
    const unasked = (to: DictationTarget) => {
      if (!page.reload || reloadedForMic) return false;
      try { win.sessionStorage.setItem(MIC_RELOAD_KEY, "1"); } catch (error) { return false; }
      reloadedForMic = true;
      // nothing held: the box, the paperclip and Space let go of, and the box's quiet over
      const free = () => !((box && box.state() !== "idle") || (clip && clip.state() !== "idle") || space.state() !== "idle" || quiet);
      const letGo = (then: () => void) => {
        if (!free()) {
          clock.wait(RELOAD_LOOK_MS, () => letGo(then));
          return;
        }
        then();
      };
      const failed = () => {
        reloadedForMic = false;
        try { win.sessionStorage.removeItem(MIC_RELOAD_KEY); } catch (error) {}
        page.note(to, line("blocked", page.platform)!);
      };
      const load = () => {
        // The page's load asks the board for the page first, and on a phone away from the Mac that takes
        // a while, in which a hold can start. The page's reload looks again (still) at the moment it
        // reloads, and says no while something is held; the page has the fetched page by then, so the
        // load waits for the hold to be let go and reloads itself at once (win.location.reload), once
        let held = false;
        const still = () => {
          if (free()) return true;
          held = true;
          return false;
        };
        let going: Promise<boolean>;
        try { going = Promise.resolve(page.reload!(still)); } catch (error) { going = Promise.resolve(false); }
        going.then(done => done, () => false).then(done => {
          if (!done) { failed(); return; }
          if (held) letGo(() => { try { win.location.reload(); } catch (error) { failed(); } });
        });
      };
      // once the hold has closed and its report has gone, and the finger or key that held it has been
      // let go of, with the reply box's quiet after it (TAIL_MS). The refusal comes as the hold starts,
      // with the finger still on the box, and a page loaded under that finger never got its next press:
      // the iPhone took it for its own long press, picking words and bringing the keyboard up (the
      // simulator, Dec 8: 20 of 20 next holds started nothing)
      clock.wait(0, () => letGo(load));
      return true;
    };
    // the browser's Opus encoder, looked at once, when the page is first armed (setOn). The page is
    // idle for making a listening's encoder while none is open and the microphone's audio is at
    // rest, so neither a listening nor a press that may become one has it going
    const opus = opusEncoder(win, clock, () => talk.state() === "idle" && !audio.running());
    // the page says which it is where it knows better than its platform: the Mac's narrow view runs
    // the phone page (platform "phone") inside the Mac's own window
    const device = () => page.device || (page.platform === "phone" ? "phone" : win.facilitatorApp ? "app" : "board");
    // the Space key's trail (spaceKeys): the one a hold being started takes, and the reports waiting
    // for their trail to take in what the key does after the hold
    const keys = spaceKeys(clock);
    let heldTrail: SpaceTrail | null = null;
    const waiting = new Set<() => void>();
    // what became of a press that may start a listening, and each step of a listening, for the page's
    // own record of where the keys and presses went (trail: the phone's input trail, kept only in
    // developer mode): a step's fixed word, the way it was pressed (space, finger or clip), a time in
    // ms and a fixed word of what it was, never a word heard or typed. Never allowed to break a press
    const step = (s: string, way?: string, ms?: number, why?: string) => {
      if (!page.trail) return;
      try { page.trail(s, way, ms === undefined ? undefined : Math.max(0, Math.round(ms)), why); } catch (error) {}
    };
    // A hold that began while the last listening was still ending (its microphone closed, its last
    // words not yet in: talk's state "ending") waits for it, and listens the moment that listening
    // has closed (listens, below), so the last words of the one before land first and nothing is put
    // in out of order. Its microphone does not wait: it opens at once, as any hold's does (early),
    // with the record button and the on sound, and what it hears meanwhile is kept and goes first
    // once the hold listens, so nothing said while it waits is lost. Let go of while it waits, its
    // microphone closes then, with the off sound, and what it heard still goes once the last
    // listening has closed (settleWait); let go of before it heard anything, it is put away, with
    // the line any such hold says. One waits at a time
    let pendingHold: DictationWaiting | null = null;
    // the waiting hold whose microphone the next start takes (resume, and the session's mic below)
    let handing: DictationWaiting | null = null;
    const begin = (to: DictationTarget, way: string) => {
      if (talk.state() === "idle") { step("held", way); talk.start(to); return; }
      const p: DictationWaiting = { to, way, at: clock.now(), opening: null, mic: null, kept: [], take: null,
        shown: false, cued: false, over: "", failed: null, closed: false, handed: false };
      pendingHold = p;
      step("held", way, 0, "wait");
      // only once the last listening's own microphone is closed: one still open (another way's hold
      // that began meanwhile) is not joined by a second, and this one opens when it starts
      if (talk.state() === "ending") early(p);
    };
    const refusedMic = (error: unknown) => {
      const name = error && (error as Error).name;
      return name === "NotAllowedError" || name === "SecurityError";
    };
    // The waiting hold's microphone, opened at its press. Open while the hold still waits: what it
    // hears is kept, the record button shows in place of the last listening's ring, and the on
    // sound plays, as for any hold. Put away meanwhile: closed as it comes, with the line a hold let
    // go of before the microphone was on says. Handed to its listening meanwhile: that listening
    // takes it as it takes any microphone (handOver). On a phone with an audio session the on sound is
    // made first, before the page's audio goes to recording, and the microphone is asked for once it is
    // over (leadCue), so the sound is not made again as the microphone answers (cued)
    const early = (p: DictationWaiting) => {
      const led = leadCue();
      p.cued = !!led;
      const ask = (): Promise<DictationMic> => {
        // handed to a listening that closed while the sound played (the board refused it, say): nothing
        // takes this microphone, so the page's audio is not switched to recording and none is asked for,
        // as nothing would switch it back
        if (led && p.handed && talk.state() === "idle") return Promise.resolve({ frames() {}, close() {} });
        if (page.beforeMic) page.beforeMic();
        return openHeard();
      };
      try { p.opening = led ? led.then(ask, ask) : ask(); } catch (error) { p.opening = Promise.reject(error); }
      p.opening.then(mic => {
        if (p.handed) return;
        if (pendingHold !== p) {
          mic.close();
          if (page.afterMic) page.afterMic();
          if (p.over === "release") page.note(p.to, line("early", page.platform)!);
          return;
        }
        p.mic = mic;
        mic.frames((pcm, loud) => {
          heardRms = loud;
          heardAt = clock.now();
          if (p.take) p.take(pcm, loud);
          else p.kept.push([pcm, loud]);
        });
        step("mic", p.way, clock.now() - p.at, "early");
        const el = page.recordButton ? page.recordButton(p.to) : null;
        if (el && el === comeButton) unCome();
        record(p.to, true);
        p.shown = true;
        if (!p.cued) sounds.play("on");
      }, error => {
        if (p.handed) return;
        if (pendingHold !== p) {
          if (page.afterMic) page.afterMic();
          if (refusedMic(error)) page.note(p.to, line("blocked", page.platform)!);
          return;
        }
        p.failed = error || new Error("no microphone");
        step("nomic", p.way, clock.now() - p.at, refusedMic(error) ? "blocked" : "quiet");
      });
    };
    // the waiting hold's microphone closed, once, with the off sound for one whose record button showed
    const closeEarly = (p: DictationWaiting) => {
      if (!p.mic || p.closed) return;
      p.closed = true;
      p.mic.close();
      if (page.afterMic) page.afterMic();
      if (p.shown) { record(p.to, false); sounds.play("off"); }
    };
    // the last listening's ring, put back on its button for its last words, where a waiting hold's
    // record button had taken its place
    const comeBack = () => {
      if (comingTo && !comeButton && talk.state() === "ending") loading(comingTo, "coming");
    };
    // the waiting hold put away: its microphone closed, nothing of it goes anywhere
    const forget = (p: DictationWaiting) => {
      if (pendingHold === p) pendingHold = null;
      if (p.way === "space" && heldTrail) { keys.shut(heldTrail); heldTrail = null; }
      closeEarly(p);
      if (p.failed && !p.mic) {
        if (page.afterMic) page.afterMic();
        if (refusedMic(p.failed)) page.note(p.to, line("blocked", page.platform)!);
      }
      comeBack();
    };
    // the waiting hold let go of, or stopped (why). What it heard is kept, and goes once the last
    // listening has closed (resume), but not when speech is turned off or the device is offline; one
    // that heard nothing is put away, and nothing of it reaches the listening still ending
    const settleWait = (p: DictationWaiting, why: string) => {
      const ms = clock.now() - p.at;
      p.over = why;
      if (p.mic && p.kept.length && why !== "off" && why !== "offline") {
        step("end", p.way, ms, why);
        closeEarly(p);
        comeBack();
        return;
      }
      step("unwait", p.way, ms, why);
      const heardNothing = !!p.mic && why === "release";
      forget(p);
      if (heardNothing) page.note(p.to, line("early", page.platform)!);
    };
    // the waiting hold of this way, let go of or stopped. True when there was one (its way's end is its
    // own, and the listening still ending is not told of it)
    const drop = (way: string, why: string) => {
      const p = pendingHold;
      if (!p || p.way !== way) return false;
      if (!p.over) settleWait(p, why);
      return true;
    };
    const resume = () => {
      const was = pendingHold;
      if (!was || !on || talk.state() !== "idle") {
        // nothing starts after all (put away meanwhile, or speech turned off): the page is told now
        // that nothing listens, as listens held it back
        if (was && !on) forget(was);
        if (talk.state() === "idle") { restSounds(); caretHome(); if (page.listens) page.listens(false); }
        return;
      }
      pendingHold = null;
      was.handed = true;
      step("start", was.way, clock.now() - was.at);
      handing = was.opening ? was : null;
      talk.start(was.to);
      handing = null;
      // the Space trail the hold took is the listening's now (keys, below): one it did not take is of no hold
      if (was.way === "space" && heldTrail) { keys.shut(heldTrail); heldTrail = null; }
    };
    // the waiting hold's microphone, for the listening it starts (resume): the sound it heard while it
    // waited first, in order, then the rest as it comes; or, opened only after it was handed over, as
    // any microphone is
    const handOver = async (p: DictationWaiting): Promise<DictationMic> => {
      const mic = await p.opening!;
      const handed: DictationMic = {
        ask: mic.ask, early: p.shown, cued: p.cued,
        frames(fn) {
          if (!p.mic) { mic.frames(fn); return; }
          p.take = fn;
          for (const [pcm, loud] of p.kept.splice(0)) fn(pcm, loud);
        },
        close() {
          if (p.closed) return;
          p.closed = true;
          mic.close();
        },
      };
      if (mic.stats) handed.stats = () => mic.stats!();
      if (p.over) handed.over = p.over;
      return handed;
    };
    // the hold's microphone calls made so far: only the newest one's answer can end a Space hold
    let micCalls = 0;
    // A Space hold that met the browser's question (the microphone took ASK_MS or more to answer)
    // ends when the question is answered, as the Mac's does by the window's lost focus (blur).
    // The iPhone's question takes no focus and may not hand the page the key up of a Space let go
    // of while it was on screen, so the hold stayed on, listening by itself from the Allow, and
    // took the next press as one of its own repeats until that press was let go of. The microphone
    // then closes at the Allow, and the next Space press, which clears the stopper, is a new hold.
    // The phone page only: the Mac hands the page its key up (its 3.9 s first microphone of Nov 28
    // ended by release), so a Space still held there as a slow microphone opens is held, and listens
    const openHeard = async (): Promise<DictationMic> => {
      const call = ++micCalls, asked = clock.now();
      // on the phone the browser is asked whether it would ask the person (without waiting for
      // the answer before the microphone is asked for), and its answer goes with the microphone
      const said = device() === "phone" ? micPermission(win) : Promise.resolve("unknown");
      // where the page stood as it asked: on screen with the window's focus, without it, or hidden
      let stood = "";
      try { stood = doc.hidden ? "hidden" : typeof doc.hasFocus === "function" && !doc.hasFocus() ? "blurred" : "front"; } catch (error) {}
      const answered = async () => {
        let timer = 0;
        const permission = await Promise.race([said, new Promise<string>(resolve => { timer = clock.wait(PERMISSION_MS, () => { timer = 0; resolve("unknown"); }); })]);
        if (timer) clock.cancel(timer);
        return permission;
      };
      let heard: DictationMic;
      try { heard = await openMic(win, audio, clock); }
      catch (error) {
        // a refusal says the same two things, for the hold's report (refused)
        const permission = await answered();
        try { if (error && typeof error === "object") Object.assign(error, { ask: permission, doc: stood }); } catch (failed) {}
        // the question came back (a refusal that took ASK_MS or more): a load for the next refusal
        // without it may come again (unasked)
        if (clock.now() - asked >= ASK_MS) reloadedForMic = false;
        throw error;
      }
      reloadedForMic = false;
      const permission = await answered();
      heard.ask = permission;
      heard.doc = stood;
      if (page.platform === "phone" && call === micCalls && space.state() === "held" && questionMet(clock.now() - asked, permission)) {
        stopper = true;
        space.stop("question");
      }
      return heard;
    };
    const talk = session({
      fetch: (url, init) => win.fetch(url, init),
      clock,
      platform: page.platform,
      // the hold's microphone: a waiting hold's own, opened at its press (handOver), or a new one
      mic: () => {
        const p = handing;
        handing = null;
        return p ? handOver(p) : openHeard();
      },
      opus,
      // the newest piece's loudness, for the record button's red (record)
      sound: loud => { heardRms = loud; heardAt = clock.now(); },
      compose: {
        listening: (ta, state) => compose().listening(ta, state),
        insertWords: (ta, text, place) => compose().insertWords(ta, text, place),
        placeOf: ta => { const c = compose(); return typeof c.placeOf === "function" ? c.placeOf(ta) : null; },
        shownText: ta => compose().shownText(ta),
      },
      note: (to, text, report) => page.note(to, text, report),
      shown: to => page.shown(to),
      // the page's step before the microphone, taken already for a waiting hold's own (early)
      beforeMic: () => { if (page.beforeMic && !handing) page.beforeMic(); },
      afterMic: () => { if (page.afterMic) page.afterMic(); },
      unasked,
      talked: page.talked,
      recording: (to, rec) => record(to, rec),
      // the microphone's two sounds; the page's own context rests once a listening is over
      cue: kind => sounds.play(kind),
      // the on sound made ahead of the microphone, where a phone's audio session would mute it (leadCue):
      // not for a waiting hold's microphone, which made it at its press (early)
      lead: () => (handing ? null : leadCue()),
      // the record button's ring, while a piece is stuck and while the last words come
      loading: (to, look) => loading(to, look),
      listens: now => {
        if (!now) {
          restSounds();
          // a hold that waited for it starts now, once the listening that closed is wholly done, and the
          // page is not told in between that nothing listens (its caret stays away, a reload of the page
          // waits): resume tells it if nothing starts after all
          if (pendingHold) { clock.wait(0, resume); return; }
          // the listening is over, its words in the box and its faint ones gone: the caret
          // comes back, where they left it
          caretHome();
        }
        if (page.listens) page.listens(now);
      },
      // each step of a listening, for the page's record
      trail: (s, ms, why) => step(s, undefined, ms, why),
      provider: () => using,
      report: (held, trail, wait) => {
        if (!trail) { reportHold(win, { ...held, device: device() }); return; }
        // a Space hold's report goes once its trail has taken in the key's events up to a few seconds
        // after the hold (the page going away sends it at once), and the hold itself is over by now
        let sent = false;
        const send = () => {
          if (sent) return;
          sent = true;
          waiting.delete(send);
          keys.shut(trail);
          reportHold(win, { ...held, ...trail.fields(), device: device() });
        };
        if (!wait || wait <= 0) { send(); return; }
        waiting.add(send);
        clock.wait(wait, send);
      },
      keys: () => { const t = heldTrail; heldTrail = null; return t; },
      shownAt: () => shownAt,
    });
    // the page's sounds started inside a press, or a held key's repeat
    const primeSounds = () => sounds.prime();
    const space = spaceHold({
      clock,
      // a Space pressed while the last listening is ending may be a hold, which waits for it (begin)
      armed: () => {
        if ((talk.state() !== "idle" && talk.state() !== "ending") || pendingHold) return null;
        const to = page.focusedBox();
        if (!to) return null;
        const field = to.ta as HTMLTextAreaElement;
        return field.selectionStart === field.selectionEnd ? to : null;
      },
      onHold: to => {
        compose().unType(to.ta, " ");
        primeSounds();
        heldTrail = keys.adopt();
        if (heldTrail) heldTrail.heldAt = clock.now();
        begin(to, "space");
        // not taken (a listening was already open): the trail is of no hold. A hold that waits keeps it
        // for its listening
        if (heldTrail && !pendingHold) { keys.shut(heldTrail); heldTrail = null; }
      },
      onEnd: why => { if (!drop("space", why)) talk.end(why); },
    });
    // the paperclip hold, on the Mac
    const clip = page.clipBox ? pressHold({
      clock,
      armed: el => ((talk.state() === "idle" || talk.state() === "ending") && !pendingHold && page.clipBox ? page.clipBox(el) : null),
      inside: (el, x, y) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      },
      onPress: () => { audio.prime(); primeSounds(); },
      onLetGo: () => { audio.rest(); sounds.settle(); },
      onHold: to => begin(to, "clip"),
      onEnd: why => { if (!drop("clip", why)) talk.end(why); },
    }) : null;
    // The reply box hold, on the phone: a finger held on a reply box the page
    // says may listen now (pressBox), one without the caret while the keyboard
    // is down. Only a finger, since a mouse puts the caret in the box as it
    // comes down. From the hold until TAIL_MS after its press is over (quiet)
    // the page is told (holdBox), so it can keep the box from taking the press
    // as its own, and the mouse events that follow the press are kept from the
    // page: a mousedown that would put the caret in the box and bring the
    // keyboard up, its click, and the menu of a long press. A new press ends
    // the quiet at once.
    let quiet: DictationTarget | null = null, quietTimer = 0;
    const hush = (to: DictationTarget) => {
      unhush();
      quiet = to;
      if (page.holdBox) page.holdBox(to, true);
    };
    const unhush = () => {
      if (quietTimer) clock.cancel(quietTimer);
      quietTimer = 0;
      const was = quiet;
      quiet = null;
      if (was && page.holdBox) page.holdBox(was, false);
    };
    // A finger on the reply box while a listening is still on (opening or listening) is no hold, and
    // the page's record says so (busy); one while the last listening is ending is a hold that waits
    // for it (begin). Each press that does not become a hold says why in the record: let go of (tap),
    // moved (a scroll), or taken by the browser for itself (cancel)
    const box = page.pressBox ? pressHold({
      clock,
      armed: (el, event) => {
        if (event.pointerType !== "touch" || !page.pressBox) return null;
        const now = talk.state();
        if ((now !== "idle" && now !== "ending") || pendingHold) {
          if (page.pressBox(el)) step("busy", "finger", 0, pendingHold ? "wait" : now);
          return null;
        }
        const to = page.pressBox(el);
        if (to) step("press", "finger", 0, now === "ending" ? "ending" : undefined);
        return to;
      },
      slop: MOVE_PX,
      onPress: () => { audio.prime(); primeSounds(); },
      onLetGo: (to, why, ms) => { audio.rest(); sounds.settle(); step(why || "tap", "finger", ms); },
      onCancel: () => step("cancel", "finger"),
      onHold: to => {
        hush(to);
        begin(to, "finger");
      },
      onEnd: why => {
        if (quiet && !quietTimer) quietTimer = clock.wait(TAIL_MS, () => { quietTimer = 0; unhush(); });
        if (!drop("finger", why)) talk.end(why);
      },
    }) : null;
    const stopAll = (why: string) => {
      space.stop(why);
      if (clip) clip.stop(why);
      if (box) box.stop(why);
      // a hold let go of while it waited, still to go once the last listening closes, goes nowhere
      // once speech is turned off or the device is offline
      if (pendingHold && (why === "off" || why === "offline")) forget(pendingHold);
      talk.end(why);
    };

    // The record button: while the microphone is open, the paperclip of the
    // reply box that listens (recordButton) wears .rec, and the page's css
    // fades the paperclip out and the microphone in at its place. Its label
    // says what a tap on it does, and the tooltip and hover label that name the
    // paperclip are taken off it, each put back as it was once the microphone
    // closes. A press on it stops the listening (pointerdown), and its click
    // is kept from the paperclip, so it never opens the file picker.
    // Its red (FILL_BASE) is set on it as --fill: at the base as it fades in,
    // then each frame from the newest piece of audio heard (heardRms, at
    // heardAt), or still at FILL_STILL with reduced motion. Once the microphone
    // closes the frames stop, and the red it has fades out with it.
    let recButton: Element | null = null, recNames: Record<string, string | null> = {};
    let heardRms = 0, heardAt = -Infinity, voice = 0, fillFrame = 0;
    const paintFill = (el: Element, level: number) => {
      const style = (el as HTMLElement).style;
      if (style && typeof style.setProperty === "function") style.setProperty("--fill", level.toFixed(3));
    };
    const still = () => {
      try { return typeof win.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches; }
      catch (error) { return false; }
    };
    const fillOn = (el: Element) => {
      heardRms = 0;
      heardAt = -Infinity;
      voice = 0;
      if (still()) { paintFill(el, FILL_STILL); return; }
      paintFill(el, fillLevel(voice));
      if (typeof win.requestAnimationFrame === "function") fillFrame = win.requestAnimationFrame(fillNext);
    };
    function fillNext() {
      fillFrame = 0;
      if (!recButton) return;
      voice = fillStep(voice, clock.now() - heardAt < HEARD_MS ? loudness(heardRms) : 0);
      paintFill(recButton, fillLevel(voice));
      fillFrame = win.requestAnimationFrame(fillNext);
    }
    // The caret: the row of the box that listens (the large card's and the phone's .compose,
    // the small card's .mcompose) wears data-caret="away" from the moment the record button
    // comes up until the listening is over and the last words are in, then "back" for
    // CARET_BACK_MS, then nothing. What it hides, and how it fades, is each page's own
    // (the css beside the record button's, the Mac's block in its script): this file only
    // says when. A box with no row to mark (a test's) is left as it is
    let caretRow: Element | null = null, caretTimer = 0;
    function caretClear() {
      if (caretTimer) clock.cancel(caretTimer);
      caretTimer = 0;
      if (caretRow) caretRow.removeAttribute("data-caret");
      caretRow = null;
    }
    function caretAway(to: DictationTarget) {
      caretClear();
      const row = to.ta && typeof to.ta.closest === "function" ? to.ta.closest(".compose, .mcompose") : null;
      if (!row) return;
      caretRow = row;
      row.setAttribute("data-caret", "away");
    }
    function caretHome() {
      if (!caretRow) return;
      caretRow.setAttribute("data-caret", "back");
      if (caretTimer) clock.cancel(caretTimer);
      caretTimer = clock.wait(CARET_BACK_MS, () => { caretTimer = 0; caretClear(); });
    }
    function record(to: DictationTarget, rec: boolean) {
      if (rec) caretAway(to);
      if (fillFrame) { win.cancelAnimationFrame(fillFrame); fillFrame = 0; }
      if (recButton) {
        recButton.classList.remove("rec");
        ringOff(recButton, "stuck");
        for (const name of Object.keys(recNames)) {
          const value = recNames[name];
          if (value === null) recButton.removeAttribute(name);
          else recButton.setAttribute(name, value);
        }
        recButton = null;
      }
      const el = rec && page.recordButton ? page.recordButton(to) : null;
      if (!el) return;
      recNames = { "aria-label": el.getAttribute("aria-label"), title: el.getAttribute("title"),
                   "data-tip": el.getAttribute("data-tip") };
      el.classList.add("rec");
      el.setAttribute("aria-label", RECORD_LABEL);
      el.removeAttribute("title");
      el.removeAttribute("data-tip");
      recButton = el;
      withRing(el);
      fillOn(el);
    }

    // The ring, in two places. While the hold goes on and a piece of audio has not been
    // answered for STUCK_MS the microphone stays, still filling with red, and the button
    // wears .stuck, which turns the ring around it. From the hold's end until the last words
    // have landed the button wears .coming: the paperclip and the microphone are both out and
    // the ring turns alone in their place. While .coming is on its label says what it waits
    // for (COMING_LABEL, for a screen reader, never shown), its tooltip and hover label are
    // taken off, and each is put back as it was when the listening closes; a press on it does
    // nothing, and its click is kept from the file picker (pointerdown, click)
    let comeButton: Element | null = null, comeNames: Record<string, string | null> = {};
    function withRing(el: Element) {
      if (typeof el.querySelector === "function" && !el.querySelector(".recring") && typeof el.insertAdjacentHTML === "function")
        el.insertAdjacentHTML("beforeend", RECORD_RING);
    }
    // The ring turns only while it shows: while the button wears .stuck or .coming, and for its
    // fade out after the last of them is off, which .ringout keeps it turning for (RING_OUT_MS).
    // A ring turning where nobody sees it keeps the page drawing 60 frames a second until it
    // reloads
    const ringTimers = new Map<Element, number>();
    function ringOff(el: Element, name: string) {
      if (!el.classList.contains(name)) return;
      el.classList.remove(name);
      if (el.classList.contains("stuck") || el.classList.contains("coming")) return;
      el.classList.add("ringout");
      const old = ringTimers.get(el);
      if (old) clock.cancel(old);
      ringTimers.set(el, clock.wait(RING_OUT_MS, () => { ringTimers.delete(el); el.classList.remove("ringout"); }));
    }
    // A send pressed while the last words are coming draws its bubble, and the bubble carries the
    // wait from then on (its Transcribing sign, card-logic.js), so the record button's ring stops at
    // the press: its button wears .sentout, which shows the paperclip dimmed in the ring's place until
    // the words have landed. sentOut names the cards whose button does (the page says it once the
    // bubble is drawn); a send that drew no bubble leaves the ring turning, as it is the only sign
    const sentBoxes = new Set<string>();
    function sentBack(box: string) {
      sentBoxes.delete(box);
      if (comeButton) comeButton.classList.remove("sentout");
    }
    function sentOut(to: DictationTarget) {
      if (!held(to.box)) return;   // nothing waits for words: there is nothing to stop the ring for
      sentBoxes.add(to.box);
      if (comeButton && page.recordButton && page.recordButton(to) === comeButton) comeButton.classList.add("sentout");
    }
    // the ring taken off its button, and the button's names put back as they were
    function unCome() {
      if (!comeButton) return;
      ringOff(comeButton, "coming");
      comeButton.classList.remove("sentout");
      for (const name of Object.keys(comeNames)) {
        const value = comeNames[name];
        if (value === null) comeButton.removeAttribute(name);
        else comeButton.setAttribute(name, value);
      }
      comeButton = null;
    }
    // the box whose last words are coming (a waiting hold's record button may take the ring's place
    // for a while: comeBack puts it back)
    let comingTo: DictationTarget | null = null;
    function loading(to: DictationTarget, look: DictationLook) {
      if (look === "stuck") {
        if (recButton) recButton.classList.add("stuck");
        return;
      }
      if (look === "coming") comingTo = to;
      else comingTo = null;
      if (recButton) ringOff(recButton, "stuck");
      if (look === null) sentBack(to.box);
      if (comeButton && look === null) unCome();
      if (look !== "coming" || comeButton) return;
      const el = page.recordButton ? page.recordButton(to) : null;
      if (!el) return;
      comeNames = { "aria-label": el.getAttribute("aria-label"), title: el.getAttribute("title"),
                    "data-tip": el.getAttribute("data-tip") };
      el.classList.add("coming");
      if (sentBoxes.has(to.box)) el.classList.add("sentout");
      el.setAttribute("aria-label", COMING_LABEL);
      el.removeAttribute("title");
      el.removeAttribute("data-tip");
      comeButton = el;
      withRing(el);
    }

    // a Space still held when the window's lost focus ended its hold (the
    // Mac's question about the microphone takes the focus as it comes up), or when
    // the question's answer did on the phone (mic, above): its repeats come back until it
    // is let go, and type nothing; a new press clears it
    let stopper = false, lateTimer = 0;
    const keydown = (event: KeyboardEvent) => {
      // the Space key's trail: only Space, before anything below can return
      if (isSpace(event)) keys.down(event.repeat === true, space.state() === "idle" && plainSpace(event) && !event.repeat);
      if (stopper && isSpace(event)) {
        if (event.repeat) { event.preventDefault(); return; }
        stopper = false;
      }
      // a plain Space pressed while the last listening is ending goes to the space hold as any press
      // does: held, it waits for that listening to close and then listens (begin)
      const waits = talk.state() === "ending" && !pendingHold && plainSpace(event) && !event.repeat;
      if (space.state() === "idle" && talk.state() !== "idle" && !waits) {
        // a hold of the paperclip or the reply box is on: another key typed stops it
        if (!MODIFIERS.has(event.key)) stopAll("key");
        // a plain Space pressed into a reply box while a listening is still on (opening or listening,
        // or another hold already waits for one ending) cannot start a hold, and its repeats would
        // type a space each: they type nothing until it is let go, and the press's own first space is
        // taken back once it is held past HOLD_MS, as a hold does. a quick tap keeps its one space
        if (plainSpace(event) && !event.repeat) {
          const to = page.focusedBox();
          const field = to ? to.ta as HTMLTextAreaElement : null;
          if (to && field && field.selectionStart === field.selectionEnd) {
            step("busy", "space", 0, pendingHold ? "wait" : talk.state());
            stopper = true;
            if (lateTimer) clock.cancel(lateTimer);
            lateTimer = clock.wait(HOLD_MS, () => {
              lateTimer = 0;
              if (stopper) compose().unType(to.ta, " ");
            });
          }
        }
        return;
      }
      // a held space's repeat is a fresh press, where the audio can be started
      // if the hold's own start was held back
      if (space.state() === "held" && isSpace(event)) { audio.prime(); primeSounds(); }
      space.keydown(event);
    };
    const keyup = (event: KeyboardEvent) => {
      if (isSpace(event)) { keys.up(); stopper = false; if (lateTimer) clock.cancel(lateTimer); lateTimer = 0; }
      space.keyup(event);
    };
    const clipOf = (event: Event) => {
      const at = event.target as Element | null;
      return at && typeof at.closest === "function" ? at.closest(".clipbtn") : null;
    };
    const keep = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    let stopped = false;   // the press was on the record button: its click is kept
    const pointerdown = (event: PointerEvent) => {
      const on = clipOf(event), at = event.target as Element | null;
      stopped = false;
      if (on && on === recButton && event.button === 0) {
        stopped = true;
        // the record button of a hold that waits for the last listening stops that hold
        const p = pendingHold;
        if (p && p.shown && !p.over) settleWait(p, "stop");
        else talk.end("stop");
        return;
      }
      // the last words are coming: the ring is still the paperclip, and a press on it is a paperclip
      // hold like any other, which waits for them (clip, begin). Its click is kept from the paperclip's
      // file picker, so a tap on it does nothing
      if (on && on === comeButton && event.button === 0) {
        stopped = true;
        if (clip) clip.down(event, on);
        return;
      }
      if (quiet && (!box || box.state() === "idle")) unhush();
      if (clip && on) clip.down(event, on);
      if (box && at) box.down(event, at);
    };
    const pointermove = (event: PointerEvent) => {
      if (clip) clip.move(event);
      if (box) box.move(event);
    };
    const pointerup = (event: PointerEvent) => {
      if (clip) clip.up(event);
      if (box) box.up(event);
    };
    const pointercancel = (event: PointerEvent) => {
      if (clip) clip.cancel(event);
      if (box) box.cancel(event);
    };
    const click = (event: MouseEvent) => {
      if (quiet) { keep(event); return; }
      if (!clipOf(event)) return;
      if (stopped) { stopped = false; keep(event); return; }
      if (clip) clip.click(event);
    };
    const follow = (event: Event) => { if (quiet) keep(event); };
    // A finger on the reply box is let go of by its own touch (pointerup, pointercancel),
    // the page going out of sight, or a key, never by the window's focus: an iPhone takes
    // the window's focus for a moment as a hold opens the microphone after it has been off
    // a while (a blur and its focus 0.02 to 3 seconds apart, the finger still on the box,
    // lifted by a touchend after it), and a hold that ended there heard nothing. The
    // phone's question about the microphone is answered by lifting the finger, which ends
    // the hold as before
    const blur = () => {
      if (space.state() === "held") stopper = true;
      if (box && box.state() !== "idle") return;
      stopAll("blur");
    };
    // the reports waiting for a Space trail go at once when the page goes out of sight
    const flushReports = () => { for (const send of [...waiting]) send(); };
    const hidden = () => {
      if (doc.hidden) { stopAll("hidden"); flushReports(); }
      else shownAt = clock.now();
    };
    const pagehide = () => { stopAll("hidden"); flushReports(); };
    const pageshow = () => { shownAt = clock.now(); };
    // the window says it is offline: with a board that holds, the pieces are kept and sent
    // when the link is back, so the microphone stays on and the give-up clock decides. This
    // is looked at before stopAll, which also stops the space, paperclip and reply box
    // holds: one stopped while the listening goes on would never see the person let go
    const offline = () => { if (!talk.holds()) stopAll("offline"); };

    // each listener with where it goes and whether it is in the capture pass
    const hooks: [EventTarget, string, EventListener, boolean][] = [
      [doc, "keydown", keydown as EventListener, true],
      [doc, "keyup", keyup as EventListener, true],
      [doc, "pointerdown", pointerdown as EventListener, true],
      [doc, "pointermove", pointermove as EventListener, true],
      [doc, "pointerup", pointerup as EventListener, true],
      [doc, "pointercancel", pointercancel as EventListener, true],
      [doc, "click", click as EventListener, true],
      [doc, "visibilitychange", hidden, false],
      [win, "blur", blur, false],
      [win, "pagehide", pagehide, false],
      [win, "pageshow", pageshow, false],
      [win, "offline", offline, false],
    ];
    if (box) for (const type of ["mousedown", "mouseup", "contextmenu"]) hooks.push([doc, type, follow, true]);
    let on = false;

    function setOn(want: boolean) {
      want = !!want;
      if (want === on) return;
      on = want;
      for (const [target, type, fn, capture] of hooks) {
        if (want) target.addEventListener(type, fn, capture);
        else target.removeEventListener(type, fn, capture);
      }
      // the page's own rules that hold only while it is armed (the phone's
      // reply box keeps its long press to itself while the keyboard is down)
      if (doc.body) doc.body.classList.toggle("speechon", want);
      if (want && !doc.hidden) shownAt = clock.now();
      if (want) opus.check();
      if (!want) stopAll("off");
    }

    // ---- a send that waits for the last words -----------------------------------
    // A page's send, pressed while speech to text has words for its reply box
    // (pending: faint words in it, or a listening just ended whose last words
    // have not come) takes the box's words and files at the press and hands the
    // rest to wait: go is called once, with the words the listening has, when
    // they are all in. A send pressed while an earlier send of the same card is
    // still waiting waits behind it, with no words of its own, so a card's
    // messages go in the order they were pressed. waits says whether a press must
    // wait, and wait is called only after it said so. held says whether a card has
    // a send waiting: a message the board has not got yet, which the page counts
    // before it takes a card it made away as empty
    const lines = new Map<string, { words: string | null; go: (words: string) => void }[]>();
    const held = (box: string) => (lines.get(box) || []).length > 0;
    const behind = (to: DictationTarget) => held(to.box);
    function drain(box: string) {
      const line = lines.get(box);
      while (line && line.length && line[0].words !== null) {
        const next = line.shift()!;
        // a send that fails to start must not stop the listening from closing or
        // the sends behind it from going; the error is left to the page
        try { next.go(next.words!); } catch (error) { clock.wait(0, () => { throw error; }); }
      }
      if (line && !line.length) { lines.delete(box); sentBack(box); }
    }
    function wait(to: DictationTarget, go: (words: string) => void) {
      const line = lines.get(to.box) || [];
      const entry: { words: string | null; go: (words: string) => void } = { words: null, go };
      if (talk.pending(to.ta)) {
        line.push(entry);
        lines.set(to.box, line);
        return talk.takeWords(to.ta, words => { entry.words = words; drain(to.box); });
      }
      if (!line.length) return false;
      entry.words = "";
      line.push(entry);
      return true;
    }

    return {
      setOn, use: name => { using = name || ""; }, on: () => on, stop: why => stopAll(why),
      pending: to => talk.pending(to.ta),
      waits: to => talk.pending(to.ta) || behind(to),
      heard: to => talk.faintWords(to.ta),
      wait, held, sentOut,
    };
  }

  // ---- Settings, Editor: the Speech to text item -------------------------------
  // The key is typed into the field and handed by the board to the Facilitator
  // app, which checks it with the provider and keeps it (POST /speech/key); the
  // field is emptied whatever the answer, and the key is never shown back: the
  // item says only whether one is kept (GET /speech), with a way to take it away.
  // With the app not open the board can neither add nor remove a key, and the
  // item says to open it (noApp, noAppRemove). A key the provider took
  // on an account with no credit left is kept, and said so as it is added. A
  // key the provider refused after it was kept is said so, and a new one can
  // be added over it. The field is a password field on both pages, so the key
  // is hidden as it is typed and the system treats its typing as a password's;
  // the Mac's block caret takes only text and search fields (trackable, in the
  // board page), so this field keeps the system's own caret.
  // The item is for one provider at a time, the one its choice (pick) shows:
  // the field, the buttons and the lines are that provider's, and each
  // provider's key is kept apart from the others' (the board's, GET /speech).
  // Choosing a provider a key is kept for puts it in use (POST /speech/provider);
  // one with none shows its field, and the board puts it in use once it keeps
  // the key. The page's own help line and field name are Cartesia's, and a
  // provider with words of its own (SETTINGS_WORDS) has them put in their place.
  // Under the choice of provider is the choice of its model (pickModel), a list that
  // is the provider's own (GET /speech, each provider's models) and so changes with
  // the provider chosen, with the model picked for it shown. A model chosen is kept by
  // the board for that provider (POST /speech/model), with or without a key, and is
  // the one a typing box listens with; a pick the board did not take is put back.
  // Nothing about a model is written here: a provider added to the board shows its
  // own list with no change to a page.
  function settings(parts: SpeechSettingsParts, options?: SpeechSettingsOptions) {
    const ask = options && options.fetch ? options.fetch : (url: string, init?: RequestInit) => fetch(url, init);
    const W = SETTINGS_WORDS;
    const helpBase = parts.help ? parts.help.textContent || "" : "";
    const fieldBase = parts.input.placeholder || "";
    let provider = "cartesia", asked = 0;
    let listed: SpeechProviders["providers"] = [];
    let picking: SettingsPickApi | null = null;
    let pickingModel: SettingsPickApi | null = null;
    // a line of the item: the provider's own when it has one, the page's otherwise
    const word = (name: string) => W[name + "-" + provider] || W[name];
    const show = (kept: boolean, refused: boolean, said: string) => {
      parts.input.hidden = parts.add.hidden = kept && !refused;
      parts.remove.hidden = !kept;
      parts.note.textContent = said || (kept ? (refused ? word("refusedLater") : W.added) : "");
      if (parts.help) parts.help.textContent = helpBase.replace(W.service, word("service"));
      parts.input.placeholder = W["placeholder-" + provider] || fieldBase;
    };
    // the models of the provider shown, with the one picked, in the choice under the provider's
    // (its row is put away when the board lists none for it)
    const showModels = () => {
      const entry = listed.find(p => p.value === provider);
      const models = entry && Array.isArray(entry.models)
        ? entry.models.filter(m => m && typeof m.value === "string" && typeof m.name === "string") : [];
      if (parts.modelRow) parts.modelRow.hidden = !models.length;
      if (pickingModel) pickingModel.show(models.map(m => ({ value: m.value, name: m.name })), entry ? entry.model : "");
    };
    // what the board keeps, shown, with what to say in place of the usual line
    const readSaying = (said: string) => {
      const mine = ++asked;
      return ask("/speech", { cache: "no-store" })
        .then(r => (r.ok ? r.json() : null))
        .then((answer: SpeechProviders | null) => {
          if (mine !== asked || !answer || !Array.isArray(answer.providers)) return;
          if (typeof answer.provider === "string" && answer.provider) provider = answer.provider;
          listed = answer.providers;
          if (picking) picking.show(listed.map(p => ({ value: p.value, name: p.title })), provider);
          showModels();
          const entry = listed.find(p => p.value === provider);
          show(!!(entry && entry.key), !!(entry && entry.refused), said);
        }, () => {});
    };
    const read = () => readSaying("");
    const keep = (key: string | null) => {
      const mine = ++asked;
      return ask("/speech/key", { method: "POST", body: JSON.stringify({ provider, key }) })
        .then(r => r.json().catch(() => null).then((data: SpeechReply | null) => ({ ok: r.ok, data })), () => null)
        .then(answer => ({ mine, answer }));
    };
    // a provider chosen
    const choose = (value: string) => {
      asked++;
      provider = value;
      const entry = listed.find(p => p.value === value);
      show(!!(entry && entry.key), !!(entry && entry.refused), "");
      showModels();
      if (!(entry && entry.key)) return;
      ask("/speech/provider", { method: "POST", body: JSON.stringify({ provider: value }) })
        .then(r => r.ok, () => false)
        .then(ok => {
          if (ok && options && options.changed) options.changed();
          read();
        });
    };
    if (parts.pick) picking = parts.pick(choose);
    // a model chosen: shown at once, kept by the board for the provider shown (the board is not read
    // again, which would put back the provider in use over one shown without a key), and put back
    // when the board does not take it
    const chooseModel = (value: string) => {
      const name = provider;
      const entry = listed.find(p => p.value === name);
      if (!entry) return;
      const before = entry.model;
      entry.model = value;
      ask("/speech/model", { method: "POST", body: JSON.stringify({ provider: name, model: value }) })
        .then(r => r.ok, () => false)
        .then(ok => {
          if (ok) return;
          entry.model = before;
          if (provider === name) showModels();
        });
    };
    if (parts.pickModel) pickingModel = parts.pickModel(chooseModel);
    const add = () => {
      const key = parts.input.value.trim();
      if (!key || parts.add.disabled) return;
      parts.add.disabled = parts.input.disabled = true;
      parts.note.textContent = W.checking;
      keep(key).then(({ mine, answer }) => {
        parts.input.value = "";
        parts.add.disabled = parts.input.disabled = false;
        if (mine !== asked) return;
        if (answer && answer.ok) {
          if (options && options.changed) options.changed();
          readSaying(answer.data && answer.data.kind === "no-credit" ? word("noCredit") : "");
          return;
        }
        const said = answer && answer.data ? answer.data.kind : "";
        parts.note.textContent = said === "no-app" ? word("noApp") : said === "refused" ? word("refused") : word("unreachable");
      });
    };
    parts.add.addEventListener("click", add);
    parts.input.addEventListener("keydown", event => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      add();
    });
    const remove = () => {
      parts.remove.disabled = true;
      keep(null).then(({ answer }) => {
        parts.remove.disabled = false;
        if (answer && answer.ok && options && options.changed) options.changed();
        // a key the app holds cannot be removed while the app is not open: said, and still shown as kept
        readSaying(answer && !answer.ok && answer.data && answer.data.kind === "no-app" ? word("noAppRemove") : "");
      });
    };
    // the saved key is not taken away by one press: the page's own question box is asked first
    // (parts.ask), and only its Remove goes on; a page with no box removes at once, as it always did
    parts.remove.addEventListener("click", () => {
      if (parts.remove.disabled) return;
      if (!parts.ask) { remove(); return; }
      parts.remove.disabled = true;
      parts.ask("Remove your saved key?", "Remove").then(ok => {
        parts.remove.disabled = false;
        if (ok) remove();
      });
    });
    show(false, false, "");
    return { read };
  }

  return {
    HOLD_MS, KEYS_TAIL_MS, KEYS_RUNS, KEYS_GAP_MS, MOVE_PX, TAIL_MS, CAP_MS, SILENT_MS, VOICE_LEVEL, END_MS, KEEP_MS, RETRY_MS, POST_MS, POST_MAX_MS, OFFLINE_MS, STUCK_MS, OPEN_MS, ASK_MS, PERMISSION_MS, IDLE_MS, PIECE_MS, PIECE_MAX,
    holdReportUrl, WAKE_MS, CARET_FADE_MS, CARET_BACK_MS, IN_FLIGHT, RATE, OPUS, FLUSH_MS, CHECK_MS, WARM_MS, SPARE_MS, PACKET_MAX, LINES, SETTINGS_WORDS, RECORD_LABEL, COMING_LABEL, FILL_BASE, FILL_RISE, FILL_FALL, FILL_STILL, QUIET_DB, LOUD_DB, HEARD_MS, CUE_LEVEL, CUE_NOTES,
    line, playCue, resampler, toPcm16, level, loudness, fillStep, fillLevel, spaceHold, spaceKeys, pressHold, opusEncoder, session, wire, settings,
  };
});
