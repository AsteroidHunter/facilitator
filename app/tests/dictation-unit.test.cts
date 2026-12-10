// Speech to text in the reply box, without a browser (dictation.js, and the
// two calls compose-format.js gained for it): the space hold, the Mac's
// paperclip hold, the phone's reply box hold, the record button and every way
// a listening stops, the microphone's audio
// turned into the board's format (and, on a phone with the browser's Opus encoder, into Opus
// when the board agrees), the posts and the order their answers land
// in, how the words land, the line for each kind the board or the microphone
// answers, the Settings item, and that with no speech flag not one listener
// is on the page. A made-up page, clock, microphone and board stand in for
// the real ones: no browser starts, no microphone opens, nothing leaves this
// machine.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const D: DictationApi = require(path.join(ROOT, "dictation.js"));
const CF: ComposeFormatApi = require(path.join(ROOT, "compose-format.js"));
const WORKLET = fs.readFileSync(path.join(ROOT, "dictation-worklet.js"), "utf8");

// the words as drafted for the person, each kind's own
const DRAFTS = {
  blockedPhone: "The microphone is off for Facilitator. Turn it on in the iPhone's Settings.",
  blockedMac: "The microphone is off for Facilitator. Turn it on in System Settings, Privacy and Security, Microphone.",
  offlinePhone: "Can't reach your Mac.",
  offlineMac: "Can't reach the board.",
  unreachable: "Can't reach Cartesia.",
  refused: "Cartesia refused the key. Check it in Settings.",
  noCredit: "Your Cartesia credits have run out.",
  noKey: "Add a Cartesia key in Settings first.",
  failed: "Cartesia couldn't transcribe that. Hold again.",
  busy: "Already listening on another screen.",
  noApp: "Open Facilitator on your Mac to use speech to text.",
  dropped: "Stopped listening: the connection dropped.",
  cap: "Listening stops after an hour.",
  silence: "Stopped listening after 2 minutes of silence.",
  allowed: "Microphone allowed. Hold again to talk.",
  early: "The microphone wasn't on yet. Hold a little longer.",
};
// the kinds that name the provider, in AssemblyAI's words: the same lines with the name swapped
const ASSEMBLYAI_DRAFTS = {
  unreachable: "Can't reach AssemblyAI.",
  refused: "AssemblyAI refused the key. Check it in Settings.",
  noCredit: "Your AssemblyAI credits have run out.",
  noKey: "Add an AssemblyAI key in Settings first.",
  failed: "AssemblyAI couldn't transcribe that. Hold again.",
};
// and the Settings item's, as the page's script sets them
const SETTINGS_DRAFTS = {
  checking: "Checking the key...",
  added: "Key added",
  noCredit: "Key added, but your Cartesia credits have run out.",
  refused: "Cartesia did not accept this key.",
  unreachable: "Could not reach Cartesia to check the key. Try again.",
  refusedLater: "Cartesia no longer accepts this key. Add a new one.",
  noApp: "Open Facilitator on your Mac to add a key.",
  noAppRemove: "Open Facilitator on your Mac to remove the key.",
  service: "Cartesia",   // the name the help line carries, swapped for the provider in use
};
// and the same lines for AssemblyAI, which take the place of Cartesia's while it is the provider
const ASSEMBLYAI_SETTINGS_DRAFTS = {
  "service-assemblyai": "AssemblyAI",
  "placeholder-assemblyai": "AssemblyAI API key",
  "noCredit-assemblyai": "Key added, but your AssemblyAI credits have run out.",
  "refused-assemblyai": "AssemblyAI did not accept this key.",
  "unreachable-assemblyai": "Could not reach AssemblyAI to check the key. Try again.",
  "refusedLater-assemblyai": "AssemblyAI no longer accepts this key. Add a new one.",
};

// ---- the stand-ins ------------------------------------------------------------

// a clock whose time moves only when a test moves it, running each timer as it falls due
function fakeClock() {
  let now = 0, next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    wait: (ms: number, fn: () => void) => { const id = next++; timers.set(id, { at: now + ms, fn }); return id; },
    cancel: (id: number) => { timers.delete(id); },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        let due: [number, { at: number; fn: () => void }] | null = null;
        for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}
// every promise waiting on another settles
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
// the clock moves in steps, each followed by the promises it set going, so every retry and the
// answer it got happen as they would in time
async function passing(clock: any, ms: number, step = 500) {
  for (let at = 0; at < ms; at += step) { clock.advance(step); await settle(); }
}

// the same, for exactly ms: the last step is as short as it needs to be
async function passingExactly(clock: any, ms: number, step = 500) {
  for (let left = ms; left > 0; left -= step) { clock.advance(Math.min(step, left)); await settle(); }
}

function deferred() {
  let resolve: (value: any) => void = () => {};
  let reject: (error: any) => void = () => {};
  const promise = new Promise<any>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// a key as the page hears it
function key(name: string, extra: any = {}) {
  return { key: name, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
    isComposing: false, keyCode: name === " " ? 32 : 65, prevented: false,
    preventDefault() { this.prevented = true; }, ...extra };
}
// a pointer as the page hears it, over the paperclip unless moved
function point(extra: any = {}) {
  return { pointerId: 1, button: 0, isPrimary: true, clientX: 5, clientY: 5, ...extra };
}
// a finger, as the page hears it
function touch(extra: any = {}) {
  return point({ pointerType: "touch", ...extra });
}
// a button as the page holds it: its place, its classes, its attributes and the
// properties set in its style
function fakeButton(attrs: Record<string, string> = {}) {
  const classes = new Set<string>(), kept: Record<string, string> = { ...attrs };
  const props: Record<string, string> = {};
  const el: any = {
    rect: { left: 0, top: 0, right: 20, bottom: 20 }, getBoundingClientRect() { return el.rect; },
    closest: (sel: string) => (sel === ".clipbtn" ? el : null),
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name),
                 contains: (name: string) => classes.has(name) },
    getAttribute: (name: string) => (name in kept ? kept[name] : null),
    setAttribute: (name: string, value: string) => { kept[name] = String(value); },
    removeAttribute: (name: string) => { delete kept[name]; },
    style: { props, setProperty: (name: string, value: string) => { props[name] = String(value); } },
    // the markup added to the button (the record button's ring), each piece as it came
    inserted: [] as string[],
    querySelector: (sel: string) => (sel === ".recring" && el.inserted.length ? {} : null),
    insertAdjacentHTML: (where: string, html: string) => { el.inserted.push(html); },
  };
  return el;
}
function clickEvent(target: any) {
  return { target, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
}

// the board's speech routes: each request written down, and answered by `reply`
// (or by default: a session, no words, and an end with nothing more to come). an
// answer is {status, data}, "network" for a request that never got one, "hang" for one
// that is never answered, {status, data, hangBody: true} for one whose body never
// arrives, or a promise of any of them, which a test settles when it likes. a request
// whose signal aborts fails with an AbortError, as a fetch does: whatever it was
// waiting for, the answer, its body or the test's promise, is let go of
// (now, the test's clock, says when each request began and was aborted; live is how many are
// waiting for an answer, and peak the most that were at once)
function fakeBoard(reply?: (url: string, entry: any) => any, now: () => number = () => 0) {
  const asked: any[] = [];
  const board: any = { asked, live: 0, peak: 0 };
  board.fetch = async (url: string, init?: any) => {
    const entry: any = { url, body: init && init.body, signal: init && init.signal, aborted: false, at: now(), abortedAt: -1 };
    asked.push(entry);
    const aborted = new Promise<never>((resolve, reject) => {
      if (!entry.signal) return;
      const fail = () => { entry.aborted = true; entry.abortedAt = now(); reject(Object.assign(new Error("The operation was aborted."), { name: "AbortError" })); };
      if (entry.signal.aborted) fail();
      else entry.signal.addEventListener("abort", fail);
    });
    aborted.catch(() => {});
    board.peak = Math.max(board.peak, ++board.live);
    try {
      let out = reply ? reply(url, entry) : undefined;
      if (out === undefined) {
        if (url.startsWith("/speech/start")) out = { status: 200, data: { session: "s1" } };
        else if (url.startsWith("/speech/end")) out = { status: 200, data: { events: [], done: true } };
        else out = { status: 200, data: { events: [] } };
      }
      out = await Promise.race([out === "hang" ? new Promise(() => {}) : out, aborted]);
      if (out === "network") throw new TypeError("Failed to fetch");
      return { ok: out.status >= 200 && out.status < 300, status: out.status,
        json: () => (out.hangBody ? Promise.race([new Promise(() => {}), aborted]) : Promise.resolve(out.data)) } as any;
    } finally { board.live--; }
  };
  // each start ends with the page's own name and its press's number (page, press), which the tests of
  // them read from asked: the rest read the addresses without them
  board.urls = () => asked.map(entry => entry.url.replace(/&page=[0-9a-f]{32}&press=\d+$/, ""));
  return board as { asked: any[]; fetch: (url: string, init?: any) => Promise<any>; urls: () => string[]; live: number; peak: number };
}

// whether a url is the audio post numbered seq (which also says how many words the page has: got)
const audioSeq = (url: string, seq: number) => url.startsWith("/speech/audio?session=s1&got=") && url.endsWith("&seq=" + seq);

// the reply box's two calls, written down
function fakeCompose() {
  const calls: any[] = [];
  // the box's words: what insertWords put in, a space apart, or what a test set (set)
  let box = "";
  return {
    calls,
    listening: (ta: any, state: any) => { calls.push(["listening", state ? state.words : null]); },
    insertWords: (ta: any, text: string) => { calls.push(["insert", text]); box = box ? box + " " + text : text; return true; },
    shownText: (ta: any) => box,
    set: (text: string) => { box = text; },
    unType: (ta: any, ch: string) => { calls.push(["untype", ch]); return true; },
    words: () => calls.filter(c => c[0] === "insert").map(c => c[1]),
    faint: () => calls.filter(c => c[0] === "listening").map(c => c[1]),
  };
}

// the sounds an audio context is asked for: every gain and oscillator remembers what was
// asked of it (its values, and the points in time they are set for), and which context made it
function soundRecorder() {
  const tones: any[] = [], gains: any[] = [];
  const param = (value: number) => {
    const p: any = { value, calls: [] };
    for (const name of ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime"])
      p[name] = (v: number, at: number) => { p.calls.push([name, v, at]); };
    return p;
  };
  return {
    tones, gains,
    // the oscillators grouped by the sound they belong to: those that reach one output gain
    get sounds() {
      const by = new Map<any, any[]>();
      for (const tone of tones) {
        const out = tone.to[0] && tone.to[0].to[0];
        by.set(out, (by.get(out) || []).concat([tone]));
      }
      return [...by.values()];
    },
    gain(context: any) {
      const g: any = { context, gain: param(1), to: [], connect(node: any) { g.to.push(node); return node; }, disconnect() {} };
      gains.push(g);
      return g;
    },
    tone(context: any) {
      const o: any = { context, type: "", frequency: param(440), to: [], started: null, stopped: null,
        connect(node: any) { o.to.push(node); return node; }, disconnect() {},
        start(at: number) { o.started = at; }, stop(at: number) { o.stopped = at; } };
      tones.push(o);
      return o;
    },
  };
}
// which sound some oscillators made: the one whose notes climb from C5 to G5 is on, the one
// whose notes fall from G5 to C5 off
function cueKind(sound: any[]) {
  const [first, last] = [sound[0].frequency.calls[0][1], sound[sound.length - 1].frequency.calls[0][1]];
  return first < last ? "on" : "off";
}

// a microphone a test feeds by hand
function fakeMic() {
  let take: ((pcm: Int16Array, level: number) => void) | null = null;
  const mic = { closed: 0, frames(fn: any) { take = fn; }, close() { mic.closed++; } };
  // level is the frame's root mean square: 0.2 is a voice (loudness 1), 0.001 is a quiet room (loudness 0)
  return { mic, push: (samples: number, level = 0.2) => take && take(new Int16Array(samples), level) };
}

// one listening without a page, on the stand-ins
function oneSession(over: any = {}) {
  const clock: any = fakeClock(), board = fakeBoard(over.reply, clock.now), compose = over.compose || fakeCompose();
  // over.wall: a wall clock that moves apart from the page's own (the report's idle time)
  if (over.wall) clock.wall = () => over.wall.at;
  const { mic, push } = fakeMic();
  const notes: string[] = [], steps: string[] = [], cues: string[] = [], looks: (string | null)[] = [];
  let shown = "b1";
  // over.opus: the browser's Opus encoder (fakeOpus), which the page checks with s.opus.check()
  const opus = over.opus ? D.opusEncoder({ AudioEncoder: over.opus.AudioEncoder, AudioData: over.opus.AudioData } as any, clock) : undefined;
  const talk = D.session({
    fetch: board.fetch, clock, platform: over.platform || "mac",
    mic: over.mic || (async () => mic),
    compose, note: (to, text) => notes.push(text), shown: () => shown,
    beforeMic: () => steps.push("before"), afterMic: () => steps.push("after"),
    cue: over.cue || (kind => cues.push(kind)),
    loading: (to, look) => looks.push(look),
    provider: over.provider === undefined ? undefined : () => over.provider,
    opus,
    report: over.report,
    // over.shownAt: when the page last came on screen, on the clock's time
    shownAt: over.shownAt,
  });
  const ta = {};
  return { clock, board, compose, mic, push, notes, steps, cues, looks, talk, ta, opus,
    start: () => talk.start({ box: "b1", ta: ta as any }), show: (id: string) => { shown = id; } };
}

// a page around wire: a document and a window that keep their listeners and fire
// them, a card with its reply box and paperclip, the browser's audio stand-ins,
// and the board
function fakePage(over: any = {}) {
  const clock = fakeClock(), board = fakeBoard(over.reply, clock.now), compose = over.compose || fakeCompose();
  const notes: string[] = [], audio: any = { contexts: [], nodes: [], tracks: [], opened: 0, startedAs: [], locationReloads: [] };
  // the sounds every context of the page is asked for
  const heard = soundRecorder();
  audio.heard = heard;
  const target = () => {
    const kept: any[] = [];
    return {
      kept,
      addEventListener(type: string, fn: any, capture?: boolean) { kept.push({ type, fn, capture: !!capture }); },
      removeEventListener(type: string, fn: any, capture?: boolean) {
        const at = kept.findIndex(k => k.type === type && k.fn === fn && k.capture === !!capture);
        if (at >= 0) kept.splice(at, 1);
      },
      fire(type: string, event: any) { for (const k of [...kept]) if (k.type === type) k.fn(event); return event; },
    };
  };
  const classes = new Set<string>();
  const doc: any = Object.assign(target(), { hidden: false,
    body: { classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } } } });
  class Context {
    state = "suspended"; sampleRate = 48000; destination = {}; resumes = 0; suspends = 0;
    // the context's clock: 4 s as it is made, moving with the page's clock while it draws.
    // A stalled one (stalled) says it runs and draws nothing, its clock standing still, as
    // an iPhone can leave it when the route changes under it, until it is stopped (suspend)
    clockAt = 4; since = 0; stalled = false;
    get currentTime() { return this.draws() ? this.clockAt + (clock.now() - this.since) / 1000 : this.clockAt; }
    draws() { return this.state === "running" && !this.stalled; }
    stall() { this.clockAt = this.currentTime; this.stalled = true; }
    audioWorklet = { addModule: async () => {} };
    // the board's own context for its reply chime is not one the page makes (own: false)
    constructor(own = true) { if (own) audio.contexts.push(this); }
    // the page's listeners: kept as they are added and taken off (over.contextEventsThrow: a context
    // that refuses them), and a change of state the browser reports, its event after it (turn)
    kept: { type: string; fn: () => void }[] = [];
    addEventListener(type: string, fn: () => void) {
      if (over.contextEventsThrow) throw new Error("no events here");
      this.kept.push({ type, fn });
    }
    removeEventListener(type: string, fn: () => void) {
      const at = this.kept.findIndex(k => k.type === type && k.fn === fn);
      if (at >= 0) this.kept.splice(at, 1);
    }
    turn(state: string) {
      this.clockAt = this.currentTime;
      this.state = state;
      this.stalled = false;
      for (const k of [...this.kept]) if (k.type === "statechange") k.fn();
    }
    // the phone's audio session type each start came under (audio.startedAs), where the page has one.
    // over.neverStarts: a phone that keeps every start back and never answers it, the state as it was
    resume() {
      this.resumes++;
      try { if (win.navigator.audioSession) audio.startedAs.push(win.navigator.audioSession.type); } catch (error) {}
      if (over.neverStarts) return new Promise<void>(() => {});
      if (this.state !== "running") this.since = clock.now();
      this.state = "running";
      return Promise.resolve();
    }
    suspend() {
      this.suspends++;
      this.clockAt = this.currentTime;
      this.state = "suspended";
      this.stalled = false;
      return Promise.resolve();
    }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createGain() { return heard.gain(this); }
    createOscillator() { return heard.tone(this); }
  }
  // the Mac's reply chime context, running as the board's key and click listeners leave it
  // (over.chime: its state); the page's sound switch is muted while mute.on is true (over.muted)
  const chime = new Context(false);
  chime.state = over.chime || "running";
  audio.chime = chime;
  const mute = { on: !!over.muted };
  // the page's localStorage, which a page has only when a test gives it one (over.storage): true
  // for an empty one, a Map for one the test reads and writes, "throws" for one whose getItem and
  // setItem and removeItem throw. An earlier page kept the wall time a hold's microphone last closed in it
  // (MIC_USED), which the page takes away; it keeps nothing of its own
  const kept: Map<string, string> = over.storage instanceof Map ? over.storage : new Map<string, string>();
  const storage = over.storage === "throws" ? {
    getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); },
    removeItem() { throw new Error("SecurityError"); },
  } : {
    getItem: (name: string) => (kept.has(name) ? kept.get(name)! : null),
    setItem: (name: string, value: string) => { kept.set(name, String(value)); },
    removeItem: (name: string) => { kept.delete(name); },
  };
  class Node {
    port: any = { onmessage: null, postMessage() {} };
    onprocessorerror: any = null;
    context: any;
    constructor(context: any) { this.context = context; audio.nodes.push(this); }
    connect() {}
    disconnect() {}
  }
  // the page's animation frames, with over.frames: each one waits until a test runs
  // the frame (win.paint, which says how many it ran; win.painting, how many wait), and
  // with over.reduced the person asks for reduced motion
  const painting = new Map<number, () => void>();
  let painted = 0;
  const frames = over.frames ? {
    requestAnimationFrame: (fn: () => void) => { const id = ++painted; painting.set(id, fn); return id; },
    cancelAnimationFrame: (id: number) => { painting.delete(id); },
    paint: () => { const due = [...painting.values()]; painting.clear(); for (const fn of due) fn(); return due.length; },
    painting: () => painting.size,
  } : {};
  const motion = over.reduced !== undefined ? {
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" && !!over.reduced }),
  } : {};
  const win: any = Object.assign(target(), frames, motion, {
    performance: { now: clock.now },
    setTimeout: (fn: () => void, ms: number) => clock.wait(ms, fn),
    clearTimeout: (id: number) => clock.cancel(id),
    fetch: board.fetch,
    // the page's own load of itself (location.reload), each call written down with the page's clock
    location: { reload: () => { audio.locationReloads.push(clock.now()); } },
    AudioContext: Context, AudioWorkletNode: Node, ComposeFormat: compose,
    // over.opus: the browser's Opus encoder (fakeOpus)
    ...(over.opus ? { AudioEncoder: over.opus.AudioEncoder, AudioData: over.opus.AudioData } : {}),
    ...(over.storage ? { localStorage: storage } : {}),
    // over.sessionStore: the tab's session storage, a Map a test reads and writes, kept past a reload
    ...(over.sessionStore ? { sessionStorage: {
      getItem: (name: string) => (over.sessionStore.has(name) ? over.sessionStore.get(name) : null),
      setItem: (name: string, value: string) => { over.sessionStore.set(name, String(value)); },
      removeItem: (name: string) => { over.sessionStore.delete(name); },
    } } : {}),
    navigator: {
      // over.permissions: the browser's permissions (null: a browser that has none)
      permissions: "permissions" in over ? over.permissions : { query: async () => ({ state: over.permission || "granted" }) },
      // over.mediaDevices: the browser's microphone door (null: a browser that has none)
      mediaDevices: "mediaDevices" in over ? over.mediaDevices : { getUserMedia: over.getUserMedia || (async () => {
        audio.opened++;
        // the microphone's track as the browser gives it: with a label and a device id that no report
        // may carry, its state, its sample rate (over.trackRate) and its mute events
        const kept: { type: string; fn: () => void }[] = [];
        const track: any = { stopped: false, muted: false, readyState: "live", label: "Test Microphone (Built-in)", kept,
          stop() { track.stopped = true; track.readyState = "ended"; },
          getSettings: () => ({ sampleRate: over.trackRate === undefined ? 48000 : over.trackRate, deviceId: "device-id-0123456789" }),
          addEventListener(type: string, fn: () => void) { kept.push({ type, fn }); },
          removeEventListener(type: string, fn: () => void) {
            const at = kept.findIndex(k => k.type === type && k.fn === fn);
            if (at >= 0) kept.splice(at, 1);
          },
          mute() { track.muted = true; for (const k of [...kept]) if (k.type === "mute") k.fn(); },
        };
        audio.tracks.push(track);
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      }) },
    },
  });
  const ta = over.ta || { selectionStart: 4, selectionEnd: 4, value: "abc " };
  // the reply box's paperclip, and the reply box's field as a finger presses it
  const clip = fakeButton({ "aria-label": "attach a file", title: "attach a file", "data-tip": "Attach File" });
  const field = { closest: () => null };
  const elsewhere = { closest: () => null };
  const state = { focused: true, titleEdited: false, shown: "b1", kb: false };
  // the page's own step while a finger holds the reply box, each call written down
  const holds: boolean[] = [];
  // the page's own step while a listening is open, each call written down with the
  // words in the box and the faint words at the caret as it came
  const listens: { on: boolean; words: string[]; faint: (string | null)[] }[] = [];
  const listensStep = (on: boolean) => { listens.push({ on, words: compose.words(), faint: compose.faint() }); };
  const to = { box: "b1", ta: ta as any };
  // the Mac holds its paperclip, the phone its reply box while its keyboard is down
  const page: DictationPage = (over.platform || "mac") === "phone" ? {
    platform: "phone",
    focusedBox: () => (state.focused && !state.kb ? to : null),
    pressBox: el => (el === (field as any) && !state.kb && !state.titleEdited ? to : null),
    holdBox: (target, on) => { holds.push(on); },
    recordButton: () => clip,
    shown: () => state.shown,
    note: (target, text) => notes.push(text),
    listens: listensStep,
    muted: () => mute.on,
  } : {
    platform: "mac",
    focusedBox: () => (state.focused && !state.kb ? to : null),
    clipBox: el => (el === clip && !state.titleEdited ? to : null),
    recordButton: () => clip,
    shown: () => state.shown,
    note: (target, text) => notes.push(text),
    listens: listensStep,
    chimeContext: () => chime as any,
    muted: () => mute.on,
  };
  // over.hooks: steps of the page's own laid over the made-up ones (the phone page's microphone steps)
  const wiring = D.wire(over.page || Object.assign(page, over.hooks), { doc, win });
  // the frames the worklet would hand the page: 100 ms of the microphone's own rate, from a
  // context that draws
  const frame = () => {
    for (const node of audio.nodes)
      if (node.port.onmessage && node.context.draws()) node.port.onmessage({ data: new Float32Array(4800) });
  };
  return { clock, board, compose, notes, audio, doc, win, ta, clip, field, elsewhere, state, holds, listens, wiring, frame, classes, mute, kept,
    keydown: (event: any) => doc.fire("keydown", event), keyup: (event: any) => doc.fire("keyup", event),
    listeners: () => doc.kept.length + win.kept.length };
}

// a page with a hold on, listening: the space bar held to the hold, then the microphone and the session open
async function listeningPage(over: any = {}) {
  const page = fakePage(over);
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  return page;
}

// ---- the space hold -----------------------------------------------------------

function spaceMachine(target: any = { box: "b1", ta: {} }) {
  const clock = fakeClock(), seen: string[] = [];
  const hold = D.spaceHold({ clock, armed: () => target, onHold: () => seen.push("hold"), onEnd: why => seen.push("end " + why) });
  return { clock, seen, hold };
}

test("a tapped space types its one space and nothing else", () => {
  const { clock, seen, hold } = spaceMachine();
  const down = key(" ");
  hold.keydown(down);
  assert.equal(down.prevented, false, "the space types itself at once");
  clock.advance(D.HOLD_MS - 1);
  hold.keyup(key(" "));
  clock.advance(1000);
  assert.deepEqual(seen, []);
  assert.equal(hold.state(), "idle");
});

test("a space held for HOLD_MS is a hold, and its repeats never type", () => {
  const { clock, seen, hold } = spaceMachine();
  hold.keydown(key(" "));
  const early = key(" ", { repeat: true });
  hold.keydown(early);
  assert.equal(early.prevented, true, "a repeat before the hold is kept from typing");
  clock.advance(D.HOLD_MS - 1);
  assert.deepEqual(seen, []);
  clock.advance(1);
  assert.deepEqual(seen, ["hold"]);
  const late = key(" ", { repeat: true });
  hold.keydown(late);
  assert.equal(late.prevented, true, "and so is every repeat while held");
  hold.keyup(key(" "));
  assert.deepEqual(seen, ["hold", "end release"]);
});

test("another key before HOLD_MS is fast typing and ends the hold there", () => {
  const { clock, seen, hold } = spaceMachine();
  hold.keydown(key(" "));
  clock.advance(120);
  const next = key("a");
  hold.keydown(next);
  assert.equal(next.prevented, false, "the key still types");
  clock.advance(1000);
  assert.deepEqual(seen, []);
  assert.equal(hold.state(), "idle");
});

test("a modifier or an input method composing leaves the space bar as it is", () => {
  for (const extra of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true },
                       { isComposing: true }, { keyCode: 229 }]) {
    const { clock, seen, hold } = spaceMachine();
    const down = key(" ", extra);
    hold.keydown(down);
    clock.advance(1000);
    assert.equal(down.prevented, false);
    assert.deepEqual(seen, [], JSON.stringify(extra));
  }
});

test("with no reply box to listen into the space bar is left as it is", () => {
  const { clock, seen, hold } = spaceMachine(null);
  const down = key(" "), again = key(" ", { repeat: true });
  hold.keydown(down);
  hold.keydown(again);
  clock.advance(1000);
  assert.equal(down.prevented, false);
  assert.equal(again.prevented, false, "a repeat with nothing armed types as it always did");
  assert.deepEqual(seen, []);
});

test("while held, another key stops listening and still does what it does, a modifier alone does not", () => {
  const { clock, seen, hold } = spaceMachine();
  hold.keydown(key(" "));
  clock.advance(D.HOLD_MS);
  hold.keydown(key("Shift"));
  assert.equal(hold.state(), "held");
  const typed = key("k");
  hold.keydown(typed);
  assert.equal(typed.prevented, false);
  assert.deepEqual(seen, ["hold", "end key"]);
  // and a stop from outside (the window losing the focus) ends a hold the same way
  const other = spaceMachine();
  other.hold.keydown(key(" "));
  other.clock.advance(D.HOLD_MS);
  other.hold.stop("blur");
  assert.deepEqual(other.seen, ["hold", "end blur"]);
});

// ---- the paperclip hold ------------------------------------------------------

function clipMachine(armedTo: any = { box: "b1", ta: {} }) {
  const clock = fakeClock(), seen: string[] = [], clip = {};
  const inside = (el: any, x: number, y: number) => x >= 0 && x <= 20 && y >= 0 && y <= 20;
  const hold = D.pressHold({ clock, armed: () => armedTo, inside, onPress: () => seen.push("press"),
    onLetGo: () => seen.push("let go"), onHold: () => seen.push("hold"), onEnd: why => seen.push("end " + why) });
  return { clock, seen, hold, clip };
}

test("a tapped paperclip lets its click through to open the picker", () => {
  const { clock, seen, hold, clip } = clipMachine();
  hold.down(point(), clip as any);
  clock.advance(150);
  hold.up(point());
  const click = clickEvent(clip);
  assert.equal(hold.click(click), false);
  assert.equal(click.prevented, false);
  assert.equal(click.stopped, false);
  assert.deepEqual(seen, ["press", "let go"]);
});

test("a held paperclip listens, and the click after it never opens the picker", () => {
  const { clock, seen, hold, clip } = clipMachine();
  hold.down(point(), clip as any);
  clock.advance(D.HOLD_MS);
  assert.deepEqual(seen, ["press", "hold"]);
  hold.up(point());
  const click = clickEvent(clip);
  assert.equal(hold.click(click), true);
  assert.equal(click.prevented, true);
  assert.equal(click.stopped, true);
  assert.deepEqual(seen, ["press", "hold", "end release"]);
  // the next tap is a tap again
  hold.down(point(), clip as any);
  hold.up(point());
  assert.equal(hold.click(clickEvent(clip)), false);
});

test("moving off the paperclip before HOLD_MS leaves the press a tap", () => {
  const { clock, seen, hold, clip } = clipMachine();
  hold.down(point(), clip as any);
  hold.move(point({ clientX: 10, clientY: 10 }));
  assert.equal(hold.state(), "armed", "moving on it is still a press");
  hold.move(point({ clientX: 60, clientY: 10 }));
  clock.advance(1000);
  assert.deepEqual(seen, ["press", "let go"]);
  assert.equal(hold.click(clickEvent(clip)), false);
});

test("a paperclip the page holds back (its title being typed) is left as it is", () => {
  const { clock, seen, hold, clip } = clipMachine(null);
  hold.down(point(), clip as any);
  clock.advance(1000);
  hold.up(point());
  assert.deepEqual(seen, []);
  assert.equal(hold.click(clickEvent(clip)), false);
  // and only the main button of the main pointer presses at all
  const other = clipMachine();
  other.hold.down(point({ button: 2 }), other.clip as any);
  other.hold.down(point({ isPrimary: false }), other.clip as any);
  other.clock.advance(1000);
  assert.deepEqual(other.seen, []);
});

// ---- the reply box hold -------------------------------------------------------

function boxMachine() {
  const clock = fakeClock(), seen: string[] = [], field = {};
  const hold = D.pressHold({ clock, slop: D.MOVE_PX,
    armed: (el, event) => (event.pointerType === "touch" ? { box: "b1", ta: {} as any } : null),
    onPress: () => seen.push("press"), onLetGo: () => seen.push("let go"),
    onHold: () => seen.push("hold"), onEnd: why => seen.push("end " + why) });
  return { clock, seen, hold, field };
}

test("a finger held still on the reply box is a hold, and one that moves past MOVE_PX is a scroll and stays a tap", () => {
  const still = boxMachine();
  still.hold.down(touch(), still.field as any);
  still.hold.move(touch({ clientX: 5 + D.MOVE_PX - 3, clientY: 7 }));
  still.clock.advance(D.HOLD_MS);
  assert.deepEqual(still.seen, ["press", "hold"], "a finger that wobbles a little still holds");
  still.hold.up(touch());
  assert.deepEqual(still.seen, ["press", "hold", "end release"]);
  const scroll = boxMachine();
  scroll.hold.down(touch(), scroll.field as any);
  scroll.hold.move(touch({ clientY: 5 + D.MOVE_PX + 1 }));
  scroll.clock.advance(1000);
  assert.deepEqual(scroll.seen, ["press", "let go"]);
  // the browser taking the press for its own scroll cancels it
  const cancelled = boxMachine();
  cancelled.hold.down(touch(), cancelled.field as any);
  cancelled.hold.cancel(touch());
  cancelled.clock.advance(1000);
  assert.deepEqual(cancelled.seen, ["press", "let go"]);
  // a mouse is not a finger
  const mouse = boxMachine();
  mouse.hold.down(point({ pointerType: "mouse" }), mouse.field as any);
  mouse.clock.advance(1000);
  assert.deepEqual(mouse.seen, []);
});

// ---- with no speech flag -------------------------------------------------------

test("with no speech flag not one listener is on the page, and on and off again takes every one away", () => {
  const page = fakePage();
  assert.equal(page.listeners(), 0, "nothing at all until the reading says a key is kept");
  const down = key(" "), again = key(" ", { repeat: true });
  page.keydown(down);
  page.keydown(again);
  page.clock.advance(1000);
  assert.equal(down.prevented || again.prevented, false);
  // a press held on the paperclip is a press, and its click opens the picker
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(1000);
  page.doc.fire("pointerup", point());
  const click = page.doc.fire("click", clickEvent(page.clip));
  assert.equal(click.stopped || click.prevented, false);
  assert.equal(page.audio.contexts.length, 0, "no audio is started");
  assert.deepEqual(page.board.asked, []);
  assert.deepEqual(page.compose.calls, []);
  page.wiring.setOn(true);
  assert.equal(page.wiring.on(), true);
  assert.ok(page.classes.has("speechon"));
  assert.equal(page.doc.kept.filter((k: any) => k.capture).length, 7, "keys, presses and the click, in the capture pass");
  assert.deepEqual(page.win.kept.map((k: any) => k.type).sort(), ["blur", "offline", "pagehide", "pageshow"]);
  page.wiring.setOn(false);
  assert.equal(page.listeners(), 0);
  assert.ok(!page.classes.has("speechon"));
  // the phone's page adds the mouse events and the menu that follow a hold on the reply box
  const phone = fakePage({ platform: "phone" });
  phone.doc.fire("pointerdown", { ...touch(), target: phone.field });
  phone.clock.advance(1000);
  phone.doc.fire("pointerup", touch());
  assert.equal(phone.doc.fire("mousedown", clickEvent(phone.field)).prevented, false);
  assert.deepEqual(phone.holds, []);
  phone.wiring.setOn(true);
  assert.deepEqual(phone.doc.kept.filter((k: any) => k.capture).map((k: any) => k.type).slice(7), ["mousedown", "mouseup", "contextmenu"]);
  phone.wiring.setOn(false);
  assert.equal(phone.listeners(), 0);
});

// ---- a whole listening, through a page --------------------------------------------

test("a held space takes back its space and listens; the words land; letting go ends it", async () => {
  const page = fakePage({
    reply: (url: string) => {
      if (url.startsWith("/speech/audio") && url.endsWith("seq=0")) return { status: 200, data: { events: [{ kind: "update", text: "so the" }] } };
      if (url.startsWith("/speech/audio") && url.endsWith("seq=1")) return { status: 200, data: { events: [{ kind: "final", text: "So the build." }] } };
      if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "Ship it." }], done: true } };
      return undefined;
    },
  });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS - 1);
  assert.deepEqual(page.compose.calls, [], "nothing before the hold");
  page.clock.advance(1);
  assert.deepEqual(page.compose.calls[0], ["untype", " "], "the space the hold typed is taken back first");
  await settle();
  assert.deepEqual(page.board.urls(), ["/speech/start?box=b1&hold=1"]);
  assert.equal(page.audio.opened, 1, "the microphone opens at the hold");
  page.frame();
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(page.board.asked[1].url, "/speech/audio?session=s1&got=0&seq=0");
  assert.equal(page.board.asked[1].body.byteLength, 2 * 1600 * 2, "200 ms at 16 kHz, two bytes a sample");
  assert.deepEqual(page.compose.faint().slice(-1), ["so the"], "an update stands faint");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(page.compose.words(), ["So the build."], "a final lands");
  assert.equal(page.compose.faint().at(-1), "", "and the faint words go with it");
  const repeat = key(" ", { repeat: true });
  page.keydown(repeat);
  assert.equal(repeat.prevented, true);
  page.frame();
  page.keyup(key(" "));
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "the microphone closes at the release");
  await settle();
  // the hold's report, sent as the listening closes, comes after the end
  const posted = page.board.asked.filter((e: any) => !e.url.startsWith("/speech/hold"));
  assert.equal(posted.at(-1).url, "/speech/end?session=s1&got=0&seq=2");
  assert.equal(posted.at(-1).body.byteLength, 1600 * 2, "the rest of the audio goes with the end");
  assert.deepEqual(page.compose.words(), ["So the build.", "Ship it."], "the last words land");
  assert.equal(page.compose.faint().at(-1), null, "and the box stops listening");
  assert.deepEqual(page.notes, []);
});

// a page's microphone fed a frame as loud as a voice (loudness 1) or a quiet room (loudness 0), the way the
// worklet hands them: 100 ms of the microphone's own rate
const voiceFrame = () => new Float32Array(4800).fill(0.2);
const roomFrame = () => new Float32Array(4800).fill(0.001);
// a page's listening run for ms with a frame handed to it every step (a voice unless level says a quiet room)
async function runPage(page: any, ms: number, level: "voice" | "room" = "voice", step = 10000) {
  for (let left = ms; left > 0; left -= step) {
    for (const node of page.audio.nodes)
      if (node.port.onmessage && node.context.draws()) node.port.onmessage({ data: level === "voice" ? voiceFrame() : roomFrame() });
    page.clock.advance(Math.min(step, left));
    await settle();
  }
}

test("blur, a hidden page, another card, another key, two minutes of silence and the hour's cap each stop a listening", async () => {
  const stops: [string, (page: any) => Promise<void> | void][] = [
    ["blur", page => page.win.fire("blur", {})],
    ["hidden", page => { page.doc.hidden = true; page.doc.fire("visibilitychange", {}); }],
    ["pagehide", page => page.win.fire("pagehide", {})],
    ["card", page => { page.state.shown = "b2"; page.clock.advance(D.PIECE_MS); }],
    ["key", page => page.keydown(key("x"))],
    ["silence", page => page.clock.advance(D.SILENT_MS)],
    ["cap", page => runPage(page, D.CAP_MS)],
  ];
  for (const [name, stop] of stops) {
    const page = await listeningPage();
    assert.ok(page.compose.faint().length, name + ": listening");
    await stop(page);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is closed");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), name + ": the board is told");
    assert.equal(page.compose.faint().at(-1), null, name + ": the box stops listening");
    assert.deepEqual(page.notes, name === "cap" ? [DRAFTS.cap] : name === "silence" ? [DRAFTS.silence] : [], name);
  }
});

// ---- the silence end and the hour's cap ----------------------------------------------------

// a listening on the stand-ins run for ms, a frame at the given root mean square handed to the microphone at
// every step: 0.2 is a voice (loudness 1), QUIET a quiet room (loudness 0)
const QUIET = 0.001;
async function runSession(s: any, ms: number, level = 0.2, step = 10000) {
  for (let left = ms; left > 0; left -= step) {
    s.push(3200, level);
    s.clock.advance(Math.min(step, left));
    await settle();
  }
}
// the board answering each audio post with the words a test has put in the list, once each
function wordsFrom(list: any[]) {
  return (url: string) => (url.startsWith("/speech/audio") ? { status: 200, data: { events: list.splice(0) } } : undefined);
}
const endsPosted = (s: any) => s.board.urls().filter((u: string) => u.startsWith("/speech/end")).length;

test("the cap is an hour and the silence end two minutes at a loudness of 0.3: no five minute cap is left", () => {
  assert.equal(D.CAP_MS, 60 * 60 * 1000);
  assert.equal(D.SILENT_MS, 2 * 60 * 1000);
  assert.equal(D.VOICE_LEVEL, 0.3);
  // the page's own scale, 0 at -55 dB to 1 at -20 dB: 0.3 is about -44 dB, a soft voice
  assert.ok(Math.abs(20 * Math.log10(Math.pow(10, (D.QUIET_DB + D.VOICE_LEVEL * (D.LOUD_DB - D.QUIET_DB)) / 20)) - -44.5) < 0.01);
  assert.ok(D.loudness(0.0065) >= D.VOICE_LEVEL, "a frame just over the level is a voice");
  assert.ok(D.loudness(0.0055) < D.VOICE_LEVEL, "one just under is not");
  assert.ok(D.loudness(0.001) < D.VOICE_LEVEL, "a quiet room is not");
  assert.ok(D.loudness(0.2) >= D.VOICE_LEVEL, "a voice is");
});

test("a listening fed voice-level frames runs past five minutes and past thirty, with nothing ended and no line", async () => {
  const s: any = oneSession();
  s.start();
  await settle();
  await runSession(s, 5 * 60 * 1000 + 10000);
  assert.equal(s.talk.state(), "listening", "past five minutes");
  assert.deepEqual(s.notes, []);
  await runSession(s, 26 * 60 * 1000);
  assert.equal(s.talk.state(), "listening", "past thirty minutes");
  assert.ok(s.clock.now() > 31 * 60 * 1000);
  assert.deepEqual(s.notes, []);
  assert.equal(s.mic.closed, 0, "the microphone is still open");
  assert.equal(endsPosted(s), 0, "the board was not told it ended");
});

test("frames under VOICE_LEVEL and no new words end a listening SILENT_MS after the last of either: what was heard lands, the silence line shows once, the report says silence", async () => {
  for (const platform of ["mac", "phone"]) {
    const list: any[] = [];
    const s: any = reporting({ platform, reply: wordsFrom(list) });
    s.start();
    await settle();
    // a voice and some words, then a quiet room
    list.push({ kind: "final", text: "So the build." }, { kind: "update", text: "Ship it" });
    await runSession(s, 10000);
    const quietFrom = s.clock.now();
    await runSession(s, D.SILENT_MS - 10000, QUIET);
    assert.equal(s.talk.state(), "listening", platform + ": a minute and fifty seconds of quiet is not an end");
    assert.deepEqual(s.notes, [], platform);
    await runSession(s, 10000, QUIET);
    await settle();
    assert.ok(s.clock.now() - quietFrom >= D.SILENT_MS - 1000, platform + ": it took the two minutes");
    assert.equal(s.talk.state(), "idle", platform + ": the listening is over");
    assert.equal(s.mic.closed, 1, platform + ": the microphone is closed once");
    assert.equal(endsPosted(s), 1, platform + ": the board is told once");
    assert.deepEqual(s.compose.words(), ["So the build.", "Ship it"], platform + ": the words heard land, the faint ones too");
    assert.deepEqual(s.notes, [DRAFTS.silence], platform + ": the silence line is shown once");
    assert.deepEqual(s.cues, ["on", "off"], platform);
    assert.equal(s.reports.length, 1, platform);
    assert.equal(s.reports[0].by, "silence", platform);
  }
});

test("quiet frames with new words arriving keep a listening going, and it ends SILENT_MS after the last words; blank words count for nothing", async () => {
  const list: any[] = [];
  const s: any = oneSession({ reply: wordsFrom(list) });
  s.start();
  await settle();
  for (let i = 0; i < 9; i++) {
    list.push({ kind: "final", text: "Word " + i + "." });
    await runSession(s, 60000, QUIET);
  }
  // the last words come in the first step, so the time they came is the end of it
  list.push({ kind: "final", text: "Word 9." });
  await runSession(s, 10000, QUIET);
  assert.equal(s.talk.state(), "listening", "ten minutes of quiet frames, each minute with words");
  assert.deepEqual(s.notes, []);
  // an update with nothing in it is no voice
  list.push({ kind: "update", text: "   " });
  await runSession(s, D.SILENT_MS - 20000, QUIET);
  assert.equal(s.talk.state(), "listening", "a minute and forty seconds after the last words");
  await runSession(s, 30000, QUIET);
  await settle();
  assert.equal(s.talk.state(), "idle", "two minutes after the last words, the blank ones not counted");
  assert.deepEqual(s.notes, [DRAFTS.silence]);
  assert.deepEqual(s.compose.words().filter((words: string) => words.trim()), Array.from({ length: 10 }, (_, i) => "Word " + i + "."));
});

test("one frame as loud as a voice a second before the two minutes are up starts them again", async () => {
  const s: any = oneSession();
  s.start();
  await settle();
  await runSession(s, D.SILENT_MS - 1000, QUIET, 1000);
  assert.equal(s.talk.state(), "listening", "one second short of the end");
  s.push(3200, 0.2);
  await runSession(s, D.SILENT_MS - 2000, QUIET, 1000);
  assert.equal(s.talk.state(), "listening", "the clock began again at the loud frame");
  assert.deepEqual(s.notes, []);
  await runSession(s, 3000, QUIET, 1000);
  await settle();
  assert.equal(s.talk.state(), "idle", "and runs out SILENT_MS after it");
  assert.deepEqual(s.notes, [DRAFTS.silence]);
});

test("a frame just over VOICE_LEVEL is a voice and one just under is not", async () => {
  const over: any = oneSession(), under: any = oneSession();
  for (const s of [over, under]) { s.start(); await settle(); }
  await runSession(over, D.SILENT_MS * 3, 0.0065, 5000);
  assert.equal(over.talk.state(), "listening", "frames over the level keep it going");
  await runSession(under, D.SILENT_MS + 10000, 0.0055, 5000);
  await settle();
  assert.equal(under.talk.state(), "idle", "frames under it do not");
  assert.deepEqual(under.notes, [DRAFTS.silence]);
});

test("voice-level frames end a listening at CAP_MS with the hour's line, not the silence line", async () => {
  const s: any = reporting();
  s.start();
  await settle();
  await runSession(s, D.CAP_MS - 10000);
  assert.equal(s.talk.state(), "listening", "ten seconds before the hour");
  assert.deepEqual(s.notes, []);
  await runSession(s, 10000);
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.notes, [DRAFTS.cap]);
  assert.equal(s.mic.closed, 1);
  assert.equal(endsPosted(s), 1);
  assert.equal(s.reports[0].by, "cap");
});

test("a cover that holds the page stops a listening as letting go does (stop with its reason): what was heard lands, nothing more is heard, no line is shown", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = await listeningPage({ platform });
    assert.ok(page.compose.faint().length, platform + ": listening");
    page.wiring.stop("cover");
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), platform + ": the microphone is closed");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), platform + ": the board is told, and its last words are waited for");
    assert.equal(page.compose.faint().at(-1), null, platform + ": the box stops listening");
    assert.deepEqual(page.notes, [], platform + ": a line was shown for it");
    // a key the cover has held never reached the page, and one that does after the cover is gone starts nothing: no listening runs
    page.keydown(key("x"));
    await settle();
    assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 1, platform + ": the listening ended twice");
  }
});

test("the device losing its network stops a listening: the phone says the Mac is out of reach, the Mac that the connection dropped", async () => {
  for (const [platform, said] of [["phone", DRAFTS.offlinePhone], ["mac", DRAFTS.dropped]]) {
    const page = await listeningPage({ platform });
    page.win.fire("offline", {});
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), platform);
    assert.deepEqual(page.notes, [said], platform);
  }
});

test("on the phone a finger held on the reply box listens, shows the record button, and its press's mouse events never reach the box", async () => {
  const page = fakePage({ platform: "phone",
    reply: (url: string) => (audioSeq(url, 0)
      ? { status: 200, data: { events: [{ kind: "final", text: "So the build." }] } } : undefined) });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  assert.equal(page.audio.contexts[0].state, "running", "the audio is started at the press itself");
  page.clock.advance(D.HOLD_MS - 1);
  assert.deepEqual(page.holds, [], "nothing before the hold");
  page.clock.advance(1);
  assert.deepEqual(page.holds, [true], "the page keeps the box from the press");
  assert.ok(!page.clip.classList.contains("rec"), "no record button before the microphone is open");
  await settle();
  assert.deepEqual(page.board.urls(), ["/speech/start?box=b1&hold=1"]);
  assert.ok(page.clip.classList.contains("rec"), "the paperclip is the record button");
  assert.equal(page.clip.getAttribute("aria-label"), D.RECORD_LABEL);
  assert.equal(page.clip.getAttribute("title"), null, "no tooltip names the paperclip");
  assert.equal(page.clip.getAttribute("data-tip"), null);
  // the long press's menu is kept from the page
  assert.equal(page.doc.fire("contextmenu", clickEvent(page.field)).prevented, true);
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(page.compose.words(), ["So the build."], "the words land in the box");
  page.doc.fire("pointerup", touch());
  // the mouse events the phone makes for the press come after it, and are kept from the box
  for (const type of ["mousedown", "mouseup", "click"]) {
    const event = page.doc.fire(type, clickEvent(page.field));
    assert.ok(event.prevented && event.stopped, type + " after the hold is kept from the box");
  }
  await settle();
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "letting go closes the microphone");
  assert.ok(!page.clip.classList.contains("rec"), "the record button is the paperclip again");
  assert.equal(page.clip.getAttribute("aria-label"), "attach a file");
  assert.equal(page.clip.getAttribute("title"), "attach a file");
  assert.equal(page.clip.getAttribute("data-tip"), "Attach File");
  assert.deepEqual(page.holds, [true], "the box is kept still a little past the press");
  page.clock.advance(D.TAIL_MS);
  assert.deepEqual(page.holds, [true, false], "and is then the box it was");
  assert.equal(page.doc.fire("mousedown", clickEvent(page.field)).prevented, false, "a mouse event after that is the page's");
  // a tap: the audio is put back to rest, and its mousedown and click reach the box
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  for (const type of ["mousedown", "click"])
    assert.equal(page.doc.fire(type, clickEvent(page.field)).prevented, false, "the " + type + " of a tap");
  assert.equal(page.audio.contexts[0].state, "suspended");
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 1, "a tap never listens");
  assert.deepEqual(page.holds, [true, false]);
  // a new press ends the box's quiet at once
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.doc.fire("pointerup", touch());
  page.clock.advance(50);
  page.doc.fire("pointerdown", { ...touch(), target: page.elsewhere });
  assert.deepEqual(page.holds, [true, false, true, false]);
  assert.equal(page.doc.fire("click", clickEvent(page.elsewhere)).prevented, false);
  assert.deepEqual(page.notes, []);
});

test("on the phone the paperclip only attaches files, and a scroll, a mouse or the keyboard up leave the reply box as it is", async () => {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  // the paperclip held: a press like any other, and its click opens the picker
  page.doc.fire("pointerdown", { ...touch(), target: page.clip });
  page.clock.advance(1000);
  page.doc.fire("pointerup", touch());
  const click = page.doc.fire("click", clickEvent(page.clip));
  assert.equal(click.stopped || click.prevented, false, "the paperclip's click opens the picker");
  // a finger that scrolls
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.doc.fire("pointermove", touch({ clientY: 5 + D.MOVE_PX + 1 }));
  page.clock.advance(1000);
  page.doc.fire("pointerup", touch());
  // a finger the browser took for its own scroll
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.doc.fire("pointercancel", touch());
  page.clock.advance(1000);
  // a mouse held on the box
  page.doc.fire("pointerdown", { ...point({ pointerType: "mouse" }), target: page.field });
  page.clock.advance(1000);
  page.doc.fire("pointerup", point({ pointerType: "mouse" }));
  // the keyboard up, and the card's name being typed
  page.state.kb = true;
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(1000);
  page.doc.fire("pointerup", touch());
  page.state.kb = false;
  page.state.titleEdited = true;
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(1000);
  page.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(page.board.asked, []);
  assert.deepEqual(page.holds, []);
  assert.deepEqual(page.compose.calls, []);
});

test("on the Mac the paperclip is the record button while a held space listens, and a click on it stops the listening and opens no picker", async () => {
  const page = await listeningPage();
  page.frame();
  assert.ok(page.clip.classList.contains("rec"));
  assert.equal(page.clip.getAttribute("aria-label"), D.RECORD_LABEL);
  assert.equal(page.clip.getAttribute("data-tip"), null, "no hover label names the paperclip");
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "the press closes the microphone");
  assert.ok(!page.clip.classList.contains("rec"), "and the microphone is out");
  assert.ok(page.clip.classList.contains("coming"), "the ring stands in its place until the last words land");
  page.doc.fire("pointerup", point());
  const click = page.doc.fire("click", clickEvent(page.clip));
  assert.ok(click.stopped && click.prevented, "its click opens no picker");
  await settle();
  assert.ok(!page.clip.classList.contains("coming"), "and the record button is the paperclip again once they have");
  assert.equal(page.clip.getAttribute("data-tip"), "Attach File");
  // the space still held types nothing, and letting it go ends nothing more
  assert.equal(page.keydown(key(" ", { repeat: true })).prevented, true);
  page.keyup(key(" "));
  await settle();
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 1);
  assert.deepEqual(page.notes, []);
  // the next click is the paperclip's
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(80);
  page.doc.fire("pointerup", point());
  assert.equal(page.doc.fire("click", clickEvent(page.clip)).stopped, false);
});

test("a paperclip hold listens through the page, and its click is held back from the picker", async () => {
  const page = fakePage();
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  assert.equal(page.audio.contexts.length, 1, "the audio is started at the press itself");
  assert.equal(page.audio.contexts[0].state, "running");
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.board.urls(), ["/speech/start?box=b1&hold=1"]);
  assert.ok(page.clip.classList.contains("rec"), "the paperclip under the pointer is the record button");
  page.doc.fire("pointerup", point());
  const click = page.doc.fire("click", clickEvent(page.clip));
  assert.equal(click.stopped, true);
  await settle();
  assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")));
  assert.ok(!page.clip.classList.contains("rec"), "and the paperclip again once it ends");
  // a tap: the audio is put back to rest and the click goes through
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(100);
  page.doc.fire("pointerup", point());
  const tap = page.doc.fire("click", clickEvent(page.clip));
  assert.equal(tap.stopped, false);
  assert.equal(tap.prevented, false);
  assert.equal(page.audio.contexts[0].state, "suspended");
  // a key typed during a paperclip hold stops it
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(D.HOLD_MS);
  await settle();
  const ends = page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length;
  page.keydown(key("a"));
  await settle();
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, ends + 1);
});

test("a selection, the title being typed and the phone's on-screen keyboard each leave the holds as they are", async () => {
  const picked = fakePage();
  picked.wiring.setOn(true);
  picked.ta.selectionStart = 1;
  picked.keydown(key(" "));
  picked.clock.advance(1000);
  await settle();
  assert.deepEqual(picked.compose.calls, []);
  assert.deepEqual(picked.board.asked, []);
  const titled = fakePage();
  titled.wiring.setOn(true);
  titled.state.titleEdited = true;
  titled.doc.fire("pointerdown", { ...point(), target: titled.clip });
  titled.clock.advance(1000);
  const click = titled.doc.fire("click", clickEvent(titled.clip));
  assert.equal(click.stopped, false);
  assert.deepEqual(titled.board.asked, []);
  const keyboard = fakePage({ platform: "phone" });
  keyboard.wiring.setOn(true);
  keyboard.state.kb = true;
  keyboard.keydown(key(" "));
  keyboard.clock.advance(1000);
  await settle();
  assert.deepEqual(keyboard.board.asked, []);
  // the phone page's own rule: no box to listen into while the on-screen keyboard is up
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.match(phone, /focusedBox: \(\) => \{\n\s*if \(document\.body\.classList\.contains\("kb"\)\) return null;/);
});

// ---- the Mac page's reply boxes ----------------------------------------------------

test("on the Mac a small card's reply box arms the space hold as a large card's does, and its line goes in the bar's note", async () => {
  const vm: typeof import("node:vm") = require("node:vm");
  // the Mac page's own wiring, as the page runs it
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const from = mac.indexOf("const miniTarget = ");
  const code = mac.slice(from, mac.indexOf("function speechWatch(", from));
  assert.ok(from > 0 && code.includes("Dictation.wire("));
  const field = () => ({ selectionStart: 0, selectionEnd: 0 });
  const card = () => ({ ta: field(), clip: {}, titleEl: { isContentEditable: false }, metaNote: { textContent: "" } });
  // a large card, and a card of the facilitator lane shown both large and in the small card
  const large = card(), twin = card(), small = { ta: field() };
  let focused: any = null;
  const said: string[] = [];
  const context: any = vm.createContext({
    els: { b1: large, f1: twin }, miniEls: { f1: small },
    ComposeFormat: { focused: (ta: any) => ta === focused },
    // a card's line is a small notice, asked for under the card's name (showNotice, card-logic.js)
    showNotice: (text: string, opts: { source: string }) => said.push("card " + opts.source.replace("flag:", "") + ": " + text),
    projNote: (text: string) => said.push("bar: " + text),
    shownId: "b1", miniId: "f1", setTimeout: () => 0,
    // the page's restart cover, which waits while a reply box listens
    restart: { listens() {} },
    // and the update's ready box, which waits for speech to text to end (the update section)
    handsNote() {},
    Dictation: { wire: (page: any) => { context.page = page; return { setOn() {} }; } },
  });
  vm.runInContext(code, context);
  const page: DictationPage = context.page;
  // a target made inside the page's own context, read as its card and its field
  const seen = (to: DictationTarget | null) => (to ? [to.box, to.ta] : null);
  focused = small.ta;
  assert.deepEqual(seen(page.focusedBox()), ["f1", small.ta], "the small card's reply box");
  focused = twin.ta;
  assert.deepEqual(seen(page.focusedBox()), ["f1", twin.ta], "the same card's large reply box");
  focused = large.ta;
  assert.deepEqual(seen(page.focusedBox()), ["b1", large.ta]);
  focused = null;
  assert.equal(page.focusedBox(), null);
  assert.deepEqual(seen(page.clipBox!(large.clip as any)), ["b1", large.ta], "the large card's paperclip, in either layout");
  // the large card's paperclip is its record button; the small card has none
  assert.equal(page.recordButton!({ box: "b1", ta: large.ta as any }), large.clip);
  assert.equal(page.recordButton!({ box: "f1", ta: small.ta as any }), null);
  assert.equal(page.pressBox, undefined, "the Mac's reply box is not held");
  // the card on show is the small card's own for its reply box, the board's for the large one
  assert.equal(page.shown({ box: "f1", ta: small.ta as any }), "f1");
  assert.equal(page.shown({ box: "f1", ta: twin.ta as any }), "b1");
  page.note({ box: "f1", ta: small.ta as any }, DRAFTS.busy);
  page.note({ box: "b1", ta: large.ta as any }, DRAFTS.busy);
  assert.deepEqual(said, ["bar: " + DRAFTS.busy, "card b1: " + DRAFTS.busy]);
  // a whole hold in the small card
  focused = small.ta;
  const run = fakePage({ page });
  run.wiring.setOn(true);
  run.keydown(key(" "));
  run.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(run.board.urls(), ["/speech/start?box=f1&hold=1"]);
  assert.deepEqual(run.compose.calls[0], ["untype", " "]);
  // the large card changing leaves the small card's hold alone; the small card walking ends it
  context.shownId = "b2";
  run.clock.advance(D.PIECE_MS * 2);
  await settle();
  assert.ok(!run.board.urls().some((u: string) => u.startsWith("/speech/end")));
  context.miniId = "f2";
  run.clock.advance(D.PIECE_MS);
  await settle();
  assert.ok(run.board.urls().some((u: string) => u.startsWith("/speech/end")), "another small card shown ends it");
});

test("a hold on the phone lays nothing over the card above the reply row: the words go into the reply box alone", () => {
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const from = phone.indexOf("const phoneDictation");
  const wiring = phone.slice(from, phone.indexOf("function speechWatch(", from));
  assert.ok(from > 0);
  assert.doesNotMatch(wiring, /clipWords|heardStrip/, "the page is handed no words of its own to draw");
  assert.doesNotMatch(phone, /heardstrip|heardwords|\.bottombar\{position:relative\}/, "no strip, and the row is laid out as before it");
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "dictation.js"), "utf8"), /clipWords|\.heard\b/);
});

test("on the phone every card's reply box arms the holds, the paperclip none, and none while the on-screen keyboard is up", () => {
  const vm: typeof import("node:vm") = require("node:vm");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const from = phone.indexOf("let stillBox");
  const code = phone.slice(from, phone.indexOf("function speechWatch(", from));
  assert.ok(from > 0 && code.includes("Dictation.wire("));
  class TextArea { readOnly = false; selectionStart = 0; selectionEnd = 0; blur() { context.document.activeElement = null; } }
  // a card: its plain field, the field a finger presses, the send square and the paperclip in its bar
  const card = () => {
    const ta = new TextArea(), field: any = { closest: () => field }, send = { closest: () => null }, clip = { closest: () => null };
    const bottombar = { contains: (el: any) => el === field || el === send || el === clip };
    return { ta, field, send, clip, bottombar, titleEl: { isContentEditable: false } };
  };
  const first = card(), second = card();
  let focused: any = null, kb = false;
  const toasts: string[] = [], told: string[] = [];
  // the second card wears the editor: its caret goes in the editor's content
  const content: any = { attrs: { contenteditable: "true" }, getAttribute: (n: string) => content.attrs[n] ?? null,
    setAttribute: (n: string, v: string) => { content.attrs[n] = v; }, removeAttribute: (n: string) => { delete content.attrs[n]; },
    blur() { context.document.activeElement = null; } };
  const context: any = vm.createContext({
    els: { a1: first, a2: second }, pickPhase: "", HTMLTextAreaElement: TextArea, macHost: null,
    document: { activeElement: null, body: { classList: { contains: (name: string) => name === "kb" && kb } } },
    ComposeFormat: { focused: (ta: any) => ta === focused,
                     fieldOf: (ta: any) => ({ focusEl: () => (ta === second.ta ? content : ta) }) },
    toastNote: (text: string) => toasts.push(text), shownId: "a2", navigator: {},
    // the page's own letting go of a field (the caret stays in the box through a send)
    letGo: (el: { blur(): void }) => el.blur(),
    // the page's reload, and the typing row, each told of a listening
    pageListens: (on: boolean) => told.push("reload " + on), replyListening: (on: boolean) => told.push("row " + on),
    Dictation: { wire: (page: any) => { context.page = page; return { setOn() {} }; } },
  });
  vm.runInContext(code, context);
  const page: DictationPage = context.page;
  const seen = (to: DictationTarget | null) => (to ? [to.box, to.ta] : null);
  assert.equal(page.clipBox, undefined, "the paperclip is not held: it only attaches files");
  // a listening is told to the page's reload, which waits for it, and to the typing row, which keeps
  // the paperclip, the record button then, in its place
  page.listens!(true);
  page.listens!(false);
  assert.deepEqual(told, ["row true", "reload true", "row false", "reload false"]);
  for (const [id, el] of [["a1", first], ["a2", second]] as const) {
    focused = el.ta;
    assert.deepEqual(seen(page.focusedBox()), [id, el.ta], id + "'s reply box, for the space bar");
    assert.equal(page.pressBox!(el.field as any), null, id + ": a finger in a box with the caret is the phone's");
    focused = null;
    assert.deepEqual(seen(page.pressBox!(el.field as any)), [id, el.ta], id + "'s reply box, for a finger");
    assert.equal(page.pressBox!(el.send as any), null, id + ": the send square is not the box");
    assert.equal(page.pressBox!(el.clip as any), null, id + ": nor is the paperclip");
    assert.equal(page.recordButton!({ box: id, ta: el.ta as any }), el.clip, id + "'s paperclip is its record button");
  }
  first.titleEl.isContentEditable = true;
  assert.equal(page.pressBox!(first.field as any), null, "the card's name being typed");
  first.titleEl.isContentEditable = false;
  kb = true;
  assert.equal(page.focusedBox(), null);
  assert.equal(page.pressBox!(first.field as any), null, "the keyboard up");
  kb = false;
  // held, the plain field cannot be typed in, and is as it was once the press is over
  const one = { box: "a1", ta: first.ta as any };
  page.holdBox!(one, true);
  assert.equal(first.ta.readOnly, true);
  context.document.activeElement = first.ta;
  page.holdBox!(one, false);
  assert.equal(first.ta.readOnly, false);
  assert.equal(context.document.activeElement, null, "a caret the phone put in it all the same is taken out");
  // and the editor's content the same way
  const two = { box: "a2", ta: second.ta as any };
  page.holdBox!(two, true);
  assert.equal(content.attrs.contenteditable, "false");
  assert.equal(second.ta.readOnly, false, "the editor's hidden field is left alone");
  page.holdBox!(two, false);
  assert.equal(content.attrs.contenteditable, "true");
  page.note({ box: "a1", ta: first.ta as any }, DRAFTS.busy);
  assert.deepEqual(toasts, [DRAFTS.busy]);
});

test("the phone page shown in the Mac's narrow window (mac=1) keeps the Mac's holds: the paperclip with the mouse, no reply box hold, the Mac's Settings line", async () => {
  const vm: typeof import("node:vm") = require("node:vm");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const from = phone.indexOf("let stillBox");
  const code = phone.slice(from, phone.indexOf("function speechWatch(", from));
  assert.ok(from > 0 && code.includes("Dictation.wire("));
  const field: any = { closest: () => field }, clip = {}, other = {}, ta = { selectionStart: 0, selectionEnd: 0 };
  const card: any = { ta, clip, bottombar: { contains: () => true }, titleEl: { isContentEditable: false } };
  let focused: any = null, kb = false;
  const context: any = vm.createContext({
    els: { a1: card }, pickPhase: "", macHost: {},
    document: { activeElement: null, body: { classList: { contains: (name: string) => name === "kb" && kb } } },
    ComposeFormat: { focused: (t: any) => t === focused }, toastNote() {}, shownId: "a1", navigator: {}, pageListens() {},
    replyListening() {},
    // the page's reading of the board's sound switch, which a hold's start asks for, and its audio session code
    soundRead() {}, soundMuted: false, phoneAudio: { record() {}, recorded() {}, settle() {} },
    Dictation: { wire: (page: any) => { context.page = page; return { setOn() {} }; } },
  });
  vm.runInContext(code, context);
  const page: DictationPage = context.page;
  const seen = (to: DictationTarget | null) => (to ? [to.box, to.ta] : null);
  assert.equal(page.platform, "phone");
  assert.equal(page.device, "app", "its holds are logged as the Mac app's, not the iPhone's");
  // the same page on an iPhone has no host around it, and names no device of its own: it is the phone
  const iphone: any = vm.createContext({
    els: {}, pickPhase: "", macHost: null,
    document: { activeElement: null, body: { classList: { contains: () => false } } },
    ComposeFormat: { focused: () => false }, toastNote() {}, shownId: "", navigator: {}, pageListens() {},
    replyListening() {}, soundRead() {}, soundMuted: false, phoneAudio: { record() {}, recorded() {}, settle() {} },
    Dictation: { wire: (own: any) => { iphone.page = own; return { setOn() {} }; } },
  });
  vm.runInContext(code, iphone);
  assert.equal(iphone.page.platform, "phone");
  assert.equal(iphone.page.device, undefined, "the iPhone's page leaves its device to the platform");
  assert.equal(typeof iphone.page.pressBox, "function", "and its reply box is held by a finger");
  assert.deepEqual(seen(page.clipBox!(clip as any)), ["a1", ta], "the paperclip is held, as the Mac's is");
  assert.equal(page.clipBox!(other as any), null, "nothing else is");
  card.titleEl.isContentEditable = true;
  assert.equal(page.clipBox!(clip as any), null, "not while the card's name is being typed");
  card.titleEl.isContentEditable = false;
  context.pickPhase = "closing";
  assert.equal(page.clipBox!(clip as any), null, "not while the last picker is taken down");
  context.pickPhase = "";
  assert.equal(page.pressBox, undefined, "the reply box is not held: a mouse could not hold it");
  assert.equal(page.holdBox, undefined);
  focused = ta;
  assert.deepEqual(seen(page.focusedBox()), ["a1", ta], "the space bar, with the caret in the box");
  kb = true;
  assert.equal(page.focusedBox(), null);
  // the paperclip is the record button there too, the same microphone as on the phone and the Mac page
  assert.equal(page.recordButton!({ box: "a1", ta: ta as any }), clip);
  // wired, a mouse held on the paperclip listens and a finger held on the box does not
  focused = null;
  kb = false;
  const run = fakePage({ page });
  card.clip = run.clip;
  run.wiring.setOn(true);
  run.doc.fire("pointerdown", { ...touch(), target: run.field });
  run.clock.advance(1000);
  run.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(run.board.asked, [], "a finger on the reply box is not a hold here");
  run.doc.fire("pointerdown", { ...point({ pointerType: "mouse" }), target: run.clip });
  run.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(run.board.urls(), ["/speech/start?box=a1&hold=1"], "the paperclip held with the mouse listens");
  assert.ok(run.clip.classList.contains("rec"), "and is the record button");
  // the Settings line is the Mac page's own words
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const macLine = "Hold Space or the paperclip to talk. Audio goes from your Mac to Cartesia.";
  assert.ok(mac.includes('<small class="sethelp">' + macLine + "</small>"));
  assert.ok(phone.includes('if (macHost) document.querySelector(".setspeech .sethelp").textContent =\n  "' + macLine + '";'));
});

// ---- the order of the posts ------------------------------------------------------

test("posts go in order, at most IN_FLIGHT at a time, and words wait for the ones the board numbered before them", async () => {
  const held: Record<string, any> = {};
  const s = oneSession({
    reply: (url: string) => {
      if (!url.startsWith("/speech/audio")) return undefined;
      const d = deferred();
      held[url.split("seq=")[1]] = d;
      return d.promise;
    },
  });
  s.start();
  await settle();
  assert.equal(s.talk.state(), "listening");
  for (let piece = 0; piece < 3; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  assert.deepEqual(Object.keys(held), ["0", "1"], "two on their way and no third");
  held["1"].resolve({ status: 200, data: { events: [{ kind: "final", text: "two", n: 2 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), [], "words numbered after ones still on their way wait for them");
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "one", n: 1 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["one", "two"]);
  assert.deepEqual(Object.keys(held), ["0", "1", "2"], "a slot came free and the next piece went");
  const seqs = s.board.urls().filter((u: string) => u.startsWith("/speech/audio")).map((u: string) => u.split("seq=")[1]);
  assert.deepEqual(seqs, ["0", "1", "2"]);
});

// a listening whose audio posts are each answered when the test says
async function heldPosts(pieces: number) {
  const held: Record<string, any> = {};
  const s = oneSession({
    reply: (url: string) => {
      if (!url.startsWith("/speech/audio")) return undefined;
      const d = deferred();
      held[url.split("seq=")[1]] = d;
      return d.promise;
    },
  });
  s.start();
  await settle();
  for (let piece = 0; piece < pieces; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  return { s, held };
}

test("words go in by the board's numbers, not by the order of the posts their answers came to", async () => {
  // the board took the second post first: its answer holds the first words
  const { s, held } = await heldPosts(2);
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 3 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), [], "the second phrase waits for the first");
  held["1"].resolve({ status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }, { kind: "update", text: "tw", n: 2 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["One.", "Two."], "two finished phrases never land out of order");
  assert.deepEqual(s.compose.faint().slice(-2), ["tw", ""], "the update between them stood, then went with the phrase");
});

test("an older update never replaces a newer one, whichever answer comes first", async () => {
  const { s, held } = await heldPosts(2);
  // the second post was answered with the newer words, the first with older ones
  held["1"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 3 }] } });
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }, { kind: "update", text: "the plan", n: 2 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["First."]);
  assert.equal(s.compose.faint().at(-1), "the plan works");
  // and the other way round: the newer answer last
  const other = await heldPosts(2);
  other.held["0"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 2 }] } });
  other.held["1"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } });
  await settle();
  assert.deepEqual(other.s.compose.faint().slice(-2), ["the plan", "the plan works"],
    "the older words stood only before the newer ones, never after them");
});

test("an error's answer waits for the post still on its way, whose words were heard before it", async () => {
  const { s, held } = await heldPosts(2);
  held["1"].resolve({ status: 200, data: { events: [], error: "refused" } });
  await settle();
  assert.equal(s.mic.closed, 1, "the microphone closes at once");
  assert.equal(s.talk.state(), "ending");
  assert.deepEqual(s.notes, []);
  s.push(3200);
  s.clock.advance(D.PIECE_MS * 3);
  await settle();
  assert.equal(s.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length, 2, "nothing more is posted");
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "Heard first.", n: 1 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["Heard first."]);
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.notes, [DRAFTS.refused]);
});

test("a piece never carries more than PIECE_MAX, and a backlog goes in order before the end", async () => {
  const s = oneSession();
  s.start();
  await settle();
  s.push(D.PIECE_MAX / 2 + 1000);   // more than one piece's worth, gathered before the first post
  s.clock.advance(D.PIECE_MS);
  await settle();
  const sizes = s.board.asked.filter((e: any) => e.url.startsWith("/speech/audio")).map((e: any) => e.body.byteLength);
  assert.deepEqual(sizes, [D.PIECE_MAX, 2000]);
});

// ---- the words, and the last of them -----------------------------------------------

test("updates replace the faint words, and the last words land whenever the end's answer brings them", async () => {
  const end = deferred();
  const s = oneSession({
    reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [
        { kind: "update", text: "the" }, { kind: "update", text: "the plan" }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    },
  });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(s.compose.faint().slice(-2), ["the", "the plan"]);
  s.talk.end("release");
  assert.equal(s.mic.closed, 1, "the microphone closes at once");
  // the board waits up to 3 seconds for the last words, then the answer travels
  // back: past 3 seconds the listening is still waiting for it
  s.clock.advance(4500);
  assert.equal(s.talk.state(), "ending");
  assert.notEqual(s.compose.faint().at(-1), null, "the box is still listening");
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 3 }], done: true } });
  await settle();
  assert.deepEqual(s.compose.words(), ["The plan works."], "a final that came after 3 seconds goes in");
  assert.equal(s.talk.state(), "idle");
  assert.equal(s.compose.faint().at(-1), null);
  assert.ok(D.END_MS > 3000 + 2000, "the page waits clearly longer than the board's own 3 seconds");
});

test("the end's answer and the audio answer still on its way both land before the listening ends", async () => {
  const audio = deferred(), end = deferred();
  const s = oneSession({
    reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return audio.promise;
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    },
  });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.talk.end("release");
  await settle();
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Second.", n: 2 }], done: true } });
  await settle();
  assert.equal(s.talk.state(), "ending", "the end came back first, with a post before it still out");
  assert.deepEqual(s.compose.words(), []);
  audio.resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["First.", "Second."]);
  assert.equal(s.talk.state(), "idle");
});

test("past END_MS the finals that came go in, and words arriving later are dropped", async () => {
  const audio = deferred(), end = deferred();
  const s = oneSession({
    reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return audio.promise;
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    },
  });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.talk.end("release");
  await settle();
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Kept.", n: 2 }], done: true } });
  await settle();
  // the audio post's answer never comes
  s.clock.advance(D.END_MS);
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.compose.words(), ["Kept."], "a final held for one that never came still goes in");
  audio.resolve({ status: 200, data: { events: [{ kind: "final", text: "too late", n: 1 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["Kept."]);
});

test("words arriving after END_MS are dropped", async () => {
  const end = deferred();
  const s = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  s.start();
  await settle();
  s.push(3200);
  s.talk.end("release");
  s.clock.advance(D.END_MS - 1);
  assert.equal(s.talk.state(), "ending");
  s.clock.advance(1);
  assert.equal(s.talk.state(), "idle");
  assert.equal(s.compose.faint().at(-1), null);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "too late" }], done: true } });
  await settle();
  assert.deepEqual(s.compose.words(), []);
});

// ---- the words heard so far, when a listening ends early ---------------------------

// a listening whose first post brings faint words, and whose second post the board
// answers with `answer`
async function heardThenAnswered(answer: any, over: any = {}) {
  const s = oneSession({ ...over, reply: (url: string) => {
    if (audioSeq(url, 0))
      return { status: 200, data: { events: [{ kind: "update", text: "So the build is green and the", n: 1 }] } };
    if (audioSeq(url, 1)) return answer;
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(s.compose.faint().at(-1), "So the build is green and the", "the words stand faint");
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  return s;
}

test("when the board ends a listening early, the words heard so far go into the box instead of going away", async () => {
  const cases: [string, any, string, string[]][] = [
    // the board ended the session as idle after the audio stalled: the next post is told so
    ["the session ended as idle", { status: 410, data: { kind: "ended" } }, "So the build is green and the", [DRAFTS.dropped]],
    ["Cartesia failed", { status: 200, data: { events: [], error: "failed" } }, "So the build is green and the", [DRAFTS.failed]],
    ["Cartesia unreachable, with newer words", { status: 200, data: {
      events: [{ kind: "update", text: "So the build is green and the tests", n: 2 }], error: "unreachable" } },
     "So the build is green and the tests", [DRAFTS.unreachable]],
    ["the board out of reach", "network", "So the build is green and the", [DRAFTS.offlineMac]],
  ];
  for (const [name, answer, landed, lines] of cases) {
    const s = await heardThenAnswered(answer);
    // a post the board does not answer is sent again: the listening ends when posts have failed for OFFLINE_MS
    if (answer === "network") {
      await passing(s.clock, D.OFFLINE_MS - D.RETRY_MS);
      assert.equal(s.talk.state(), "listening", name + ": still trying");
      await passing(s.clock, 2 * D.RETRY_MS);
    }
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.compose.words(), [landed], name + ": the words heard so far are in the box");
    assert.equal(s.compose.faint().at(-1), null, name + ": and no longer faint");
    const order = s.compose.calls.map((c: any[]) => c[0]);
    assert.ok(order.lastIndexOf("insert") < order.lastIndexOf("listening"), name + ": they land before the faint words go");
    assert.deepEqual(s.notes, lines, name);
  }
});

// ---- the board ended the session for want of audio ----------------------------------
// the board asks the provider for its last words and keeps them 30 s; the next post
// on the session is answered 410 ended with them (words), the whole phrase

const STALL_WORDS = "Let's ship the globe today.";
// a listening whose first post brings the faint words "let's ship the globe", and which
// the board answers with `then` on every later post and on the end
async function stalledListening(then: any, over: any = {}) {
  const s = oneSession({ ...over, reply: (url: string) => {
    if (audioSeq(url, 0))
      return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
    if (url.startsWith("/speech/audio") || url.startsWith("/speech/end")) return typeof then === "function" ? then(url) : then;
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(s.compose.faint().at(-1), "let's ship the globe", "the words so far stand faint");
  return s;
}

test("the audio stalls with a word finished and not sent: the whole phrase lands in the box once, on the Mac and the phone", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = fakePage({ platform, reply: (url: string) => {
      if (audioSeq(url, 0))
        return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
      if (url.startsWith("/speech/audio")) return { status: 410, data: { kind: "ended", words: STALL_WORDS } };
      return undefined;
    } });
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(page.compose.faint().at(-1), "let's ship the globe", platform + ": the words so far stand faint");
    // the audio stalls; the next post is told so, with the rest
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.deepEqual(page.compose.words(), [STALL_WORDS], platform + ": the whole phrase, in place of the faint words, once");
    assert.equal(page.compose.faint().at(-1), null, platform + ": and the faint words are gone");
    const over = page.listens.at(-1)!;
    assert.deepEqual([over.on, over.words, over.faint.at(-1)], [false, [STALL_WORDS], null], platform + ": landed before the page was told");
    assert.deepEqual(page.notes, [DRAFTS.dropped], platform + ": the line a listening the board ended always had");
    page.clock.advance(D.END_MS * 2);
    await settle();
    assert.deepEqual(page.compose.words(), [STALL_WORDS], platform + ": nothing is added afterwards");
  }
});

test("the last words come with the board's answer to the end too: the hold let go of while the audio is stalled", async () => {
  const s = await stalledListening({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  s.talk.end("release");
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.compose.words(), [STALL_WORDS], "in place of the faint words, once");
  assert.equal(s.compose.faint().at(-1), null);
});

test("words the board hands back go in place of finished phrases already in the box only for the phrase being heard", async () => {
  // a phrase already finished stays; the phrase heard so far is the one the words replace
  const s = oneSession({ reply: (url: string) => {
    if (audioSeq(url, 0)) return { status: 200, data: { events: [
      { kind: "final", text: "First one.", n: 1 }, { kind: "update", text: "and the second", n: 2 }] } };
    if (url.startsWith("/speech/audio")) return { status: 410, data: { kind: "ended", words: "And the second one." } };
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(s.compose.words(), ["First one.", "And the second one."]);
});

test("the faint words already in the box when the board's last words come are not added twice", async () => {
  const cases: [string, string, string[]][] = [
    // the phrase finished, with its capital and full stop: only what the faint words lacked is put in
    ["the phrase, finished", STALL_WORDS, ["let's ship the globe", "today."]],
    ["the same words", "Let's ship the globe", ["let's ship the globe"]],
    ["words that are not the faint words' continuation", "Ship the globe today.", ["let's ship the globe"]],
    ["shorter words", "Let's ship", ["let's ship the globe"]],
  ];
  for (const [name, words, landed] of cases) {
    // two posts on their way when the hold ends and the page gives up waiting: the faint words
    // land, and the answers come afterwards, both carrying the words
    const audio = deferred(), end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
      if (audioSeq(url, 1)) return audio.promise;
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await settle();
    // the posts are given up on at POST_MS and sent again, so it is the second try that the answers come to
    await passingExactly(s.clock, D.END_MS);
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.compose.words(), ["let's ship the globe"], name + ": the faint words went in when the wait ran out");
    audio.resolve({ status: 410, data: { kind: "ended", words } });
    end.resolve({ status: 410, data: { kind: "ended", words } });
    await settle();
    assert.deepEqual(s.compose.words(), landed, name);
  }
});

test("the board's last words that come after the listening are not put in once the board has let them go, or into another listening", async () => {
  // given up on while listening, the page's closing sends the end, which has no time limit and
  // is answered whenever the link lets it be; or the hold ended and its end's answer did not come
  // within END_MS (the posts are given up on and sent again, so the answer comes to the second try)
  const late = async (gaveUp = false) => {
    const end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    if (gaveUp) s.talk.end("offline");
    else {
      s.talk.end("release");
      await settle();
      await passingExactly(s.clock, D.END_MS);
    }
    await settle();
    assert.deepEqual(s.compose.words(), ["let's ship the globe"]);
    return { s, end };
  };
  const kept = await late(true);
  kept.s.clock.advance(D.KEEP_MS);
  kept.end.resolve({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  await settle();
  assert.deepEqual(kept.s.compose.words(), ["let's ship the globe", "today."], "within the keep: put in");
  const gone = await late(true);
  gone.s.clock.advance(D.KEEP_MS + 1);
  gone.end.resolve({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  await settle();
  assert.deepEqual(gone.s.compose.words(), ["let's ship the globe"], "past the keep: the board has let them go, and they are dropped");
  const busy = await late();
  busy.s.start();
  await settle();
  busy.end.resolve({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  await settle();
  assert.deepEqual(busy.s.compose.words(), ["let's ship the globe"], "another listening is open in the box: nothing lands in it");
});

test("the board's last words that come after the listening are not put in a box changed since: a send emptied it, or typing went on", async () => {
  const cases: [string, string][] = [
    ["the faint words were sent, and the box emptied", ""],
    ["more was typed after the faint words", "let's ship the globe and then"],
  ];
  for (const [name, box] of cases) {
    const end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await settle();
    s.clock.advance(D.END_MS);
    await settle();
    assert.deepEqual(s.compose.words(), ["let's ship the globe"], name + ": the faint words went in when the wait ran out");
    s.compose.set(box);
    end.resolve({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
    await settle();
    assert.deepEqual(s.compose.words(), ["let's ship the globe"], name + ": nothing more lands in the box");
  }
});

test("a send waiting for a listening's last words is handed the board's whole phrase once, and a send that has gone is not amended", async () => {
  const s = await stalledListening({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  const got: string[] = [];
  assert.equal(s.talk.takeWords(s.ta, w => got.push(w)), true);
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.clock.advance(D.END_MS);
  await settle();
  assert.deepEqual(got, [STALL_WORDS], "in place of the faint words, handed once");
  assert.deepEqual(s.compose.words(), [], "none went into the box");
  // the send went with the words as they stood: a late answer does not put the rest in the box
  const end = deferred();
  const gone = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
    if (url.startsWith("/speech/end")) return end.promise;
    return undefined;
  } });
  gone.start();
  await settle();
  gone.push(3200);
  gone.clock.advance(D.PIECE_MS);
  await settle();
  const sent: string[] = [];
  assert.equal(gone.talk.takeWords(gone.ta, w => sent.push(w)), true);
  gone.clock.advance(D.END_MS);
  await settle();
  assert.deepEqual(sent, ["let's ship the globe"]);
  end.resolve({ status: 410, data: { kind: "ended", words: STALL_WORDS } });
  await settle();
  assert.deepEqual(gone.compose.words(), [], "nothing lands in the box after a send took the words");
});

test("a 410 that brings no words, or other refusals that bring some, change nothing", async () => {
  const same = await stalledListening({ status: 410, data: { kind: "ended" } });
  same.push(3200);
  same.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(same.compose.words(), ["let's ship the globe"], "the faint words land as before");
  const other = await stalledListening({ status: 500, data: { kind: "failed", words: "not these" } });
  other.push(3200);
  other.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(other.compose.words(), ["let's ship the globe"], "only the 410 for a stalled session carries words");
});

test("the words heard so far land however a listening ends with no finished phrase for them", async () => {
  for (const why of ["release", "stop", "hidden", "blur", "card", "key", "off"]) {
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
      if (url.startsWith("/speech/end")) return { status: 200, data: { events: [], done: true } };
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end(why);
    await settle();
    assert.equal(s.talk.state(), "idle", why);
    assert.deepEqual(s.compose.words(), ["the plan"], why + ": the faint words land");
    assert.equal(s.compose.faint().at(-1), null, why);
  }
  // the end's answer brings newer words, still not a finished phrase: those land
  const newer = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 2 }], done: true } };
    return undefined;
  } });
  newer.start();
  await settle();
  newer.push(3200);
  newer.clock.advance(D.PIECE_MS);
  await settle();
  newer.talk.end("release");
  await settle();
  assert.deepEqual(newer.compose.words(), ["the plan works"]);
  // the end's answer never comes: past END_MS the faint words land
  const end = deferred();
  const stalled = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
    if (url.startsWith("/speech/end")) return end.promise;
    return undefined;
  } });
  stalled.start();
  await settle();
  stalled.push(3200);
  stalled.clock.advance(D.PIECE_MS);
  await settle();
  stalled.talk.end("release");
  await settle();
  await passingExactly(stalled.clock, D.END_MS - 1);
  assert.deepEqual(stalled.compose.words(), [], "nothing lands while the end's answer may still bring the phrase");
  stalled.clock.advance(1);
  assert.deepEqual(stalled.compose.words(), ["the plan"]);
  assert.equal(stalled.compose.faint().at(-1), null);
  // the phrase the provider finishes after that is put in after its faint words, once: what it adds
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 2 }], done: true } });
  await settle();
  assert.deepEqual(stalled.compose.words(), ["the plan", "works."], "only what the finished phrase adds is put in");
});

test("faint words never land beside the phrase they became, and past a missing number the newest words stand for it", async () => {
  // the end's answer finishes the phrase: only the finished phrase goes in
  const s = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [
      { kind: "update", text: "the plan works", n: 2 }, { kind: "final", text: "The plan works.", n: 3 }], done: true } };
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.talk.end("release");
  await settle();
  assert.deepEqual(s.compose.words(), ["The plan works."]);
  // the answer to the second post never comes, and the third brought newer words of
  // the same phrase: those land, once, and the older ones do not land beside them
  const { s: gap, held } = await heldPosts(3);
  held["0"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the", n: 1 }] } });
  await settle();
  assert.ok(held["2"], "the third piece went once a slot came free");
  held["2"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 3 }] } });
  await settle();
  assert.equal(gap.compose.faint().at(-1), "the", "words past the missing number wait for it");
  gap.talk.end("release");
  await settle();
  gap.clock.advance(D.END_MS);
  assert.equal(gap.talk.state(), "idle");
  assert.deepEqual(gap.compose.words(), ["the plan works"]);
});

// ---- a link that freezes: nothing is lost --------------------------------------------
// the posts are kept until the board has answered them and sent again, the end goes at once, the
// board's words come again until the page says it has them, and what comes after the wait lands

// the audio posts a session made, as {seq, got, body}
function audioPosts(s: any) {
  return s.board.asked.filter((e: any) => e.url.startsWith("/speech/audio")).map((e: any) => ({
    seq: Number(e.url.split("seq=")[1]), got: Number(e.url.split("got=")[1].split("&")[0]), body: e.body }));
}

test("a post the board does not answer is sent again, the same piece with the same number, and the listening goes on", async () => {
  let down = true;
  const s = oneSession({ reply: (url: string) => (down && url.startsWith("/speech/audio") ? "network" : undefined) });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(s).length, 1);
  assert.equal(s.talk.state(), "listening", "one post with no answer no longer ends the listening");
  assert.deepEqual(s.notes, []);
  await passing(s.clock, D.RETRY_MS * 3);
  const tries = audioPosts(s);
  assert.ok(tries.length >= 3, "sent again after each RETRY_MS");
  assert.deepEqual([...new Set(tries.map((t: any) => t.seq))], [0], "always the same number");
  assert.ok(tries.every((t: any) => t.body === tries[0].body), "and the same piece");
  // audio gathered meanwhile goes in the posts' free slot, and no more than IN_FLIGHT are out
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual([...new Set(audioPosts(s).map((t: any) => t.seq))], [0, 1], "two in flight and no third");
  down = false;
  await passing(s.clock, D.RETRY_MS * 3);
  const tried = audioPosts(s).length;
  await passing(s.clock, D.RETRY_MS * 3);
  assert.equal(audioPosts(s).length, tried, "once the board answers, a post is not sent again");
  assert.equal(s.talk.state(), "listening");
  assert.deepEqual(s.notes, []);
});

test("a gateway's 408, 502, 503 and 504 are sent again, and any other answer is taken as it always was", async () => {
  for (const status of [408, 502, 503, 504]) {
    let answers = 0;
    const s = oneSession({ reply: (url: string) => {
      if (!url.startsWith("/speech/audio")) return undefined;
      return ++answers < 3 ? { status, data: { error: "gateway" } } : undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    await passing(s.clock, D.RETRY_MS * 4);
    assert.equal(s.talk.state(), "listening", status + ": still listening");
    assert.equal(audioPosts(s).filter((t: any) => t.seq === 0).length, 3, status + ": sent until answered");
    assert.deepEqual(s.notes, [], String(status));
  }
  for (const [status, line] of [[500, DRAFTS.dropped], [410, DRAFTS.dropped], [400, DRAFTS.dropped]] as [number, string][]) {
    const s = oneSession({ reply: (url: string) => (url.startsWith("/speech/audio") ? { status, data: { kind: "failed" } } : undefined) });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(s.talk.state(), "idle", status + ": taken as it always was");
    assert.equal(audioPosts(s).length, 1, status + ": not sent again");
    assert.equal(s.notes.length, 1, String(status));
    void line;
  }
});

test("posts that fail for OFFLINE_MS without a break end the listening as being offline does, with the words as they stand in the box", async () => {
  for (const platform of ["mac", "phone"]) {
    const s = oneSession({ platform, reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "update", text: "So the build is green and the", n: 1 }] } };
      if (url.startsWith("/speech/audio")) return "network";
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    await passing(s.clock, D.OFFLINE_MS - D.RETRY_MS * 2);
    assert.equal(s.talk.state(), "listening", platform + ": a freeze shorter than OFFLINE_MS loses nothing");
    await passing(s.clock, D.RETRY_MS * 4);
    assert.equal(s.talk.state(), "idle", platform);
    assert.deepEqual(s.notes, [platform === "mac" ? DRAFTS.offlineMac : DRAFTS.offlinePhone], platform);
    assert.deepEqual(s.compose.words(), ["So the build is green and the"], platform + ": the words as they stand are in the box");
    const tries = audioPosts(s).length;
    await passing(s.clock, D.RETRY_MS * 4);
    assert.equal(audioPosts(s).length, tries, platform + ": nothing is sent after it ended");
  }
});

test("a post that failed and then went through starts the failing count over", async () => {
  let down = true;
  const s = oneSession({ reply: (url: string) => (down && url.startsWith("/speech/audio") ? "network" : undefined) });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  await passing(s.clock, D.OFFLINE_MS - 2 * D.RETRY_MS);
  down = false;
  await passing(s.clock, D.RETRY_MS * 2);          // goes through
  down = true;
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  await passing(s.clock, D.OFFLINE_MS - 2 * D.RETRY_MS);
  assert.equal(s.talk.state(), "listening", "the time before the break does not count");
});

test("every post carries the words the page has, and a word that comes again lands once", async () => {
  const s = oneSession({ reply: (url: string) => {
    if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }] } };
    // the answer to the first post was lost on its way once: the board hands the word again
    if (audioSeq(url, 1)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }, { kind: "update", text: "tw", n: 2 }] } };
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "tw", n: 2 }, { kind: "final", text: "Two.", n: 3 }] } };
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "Two.", n: 3 }], done: true } };
    return undefined;
  } });
  s.start();
  await settle();
  for (let piece = 0; piece < 3; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  s.talk.end("release");
  await settle();
  assert.deepEqual(audioPosts(s).map((t: any) => [t.seq, t.got]), [[0, 0], [1, 1], [2, 2]], "each post says how far the words have come");
  assert.equal(s.board.urls().at(-1), "/speech/end?session=s1&got=3&seq=3");
  assert.deepEqual(s.compose.words(), ["One.", "Two."], "a word that came again landed once");
});

test("5:22:44 PM: the end's answer comes 7 seconds after the release and its words land, as one at 14 seconds does", async () => {
  for (const wait of [7000, 14000, D.END_MS - 1]) {
    const end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    // the end is given up on at POST_MS and sent again: its answer, whenever it comes, is the second try's
    await passingExactly(s.clock, wait);
    assert.equal(s.talk.state(), "ending", wait + ": still waiting");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 2 }], done: true } });
    await settle();
    assert.equal(s.talk.state(), "idle", String(wait));
    assert.deepEqual(s.compose.words(), ["The plan works."], wait + ": the words that came after 6 seconds are not thrown away");
  }
});

test("an end answered after the page stopped waiting puts what its words add into the box, once", async () => {
  const run = async () => {
    const end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    return { s, end };
  };
  const late = { status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 2 }, { kind: "final", text: "The plan works.", n: 3 },
    { kind: "update", text: "and then", n: 4 }], done: true } };
  // past END_MS: the faint words land when the wait ends, and what the answer adds after them lands once
  // (the end is given up on at POST_MS and sent again, so it is the second try that the answer comes to)
  const a = await run();
  a.s.talk.end("release");
  await passingExactly(a.s.clock, D.END_MS + 1000);
  assert.deepEqual(a.s.compose.words(), ["the plan"]);
  a.end.resolve(late);
  await settle();
  assert.deepEqual(a.s.compose.words(), ["the plan", "works. and then"], "finished phrase, then the phrase being heard");
  // the same answer again (the post that closing sent) adds nothing
  a.s.clock.advance(1000);
  a.end.resolve(late);
  await settle();
  assert.deepEqual(a.s.compose.words(), ["the plan", "works. and then"], "never twice");
  // a box changed since is left alone
  const b = await run();
  b.s.talk.end("release");
  await passingExactly(b.s.clock, D.END_MS + 1000);
  b.s.compose.set("typed since");
  b.end.resolve(late);
  await settle();
  assert.deepEqual(b.s.compose.words(), ["the plan"]);
  // past the board's keep (the end the page sent as it gave up is answered that late)
  const c = await run();
  c.s.talk.end("offline");
  c.s.clock.advance(D.KEEP_MS + 1);
  c.end.resolve(late);
  await settle();
  assert.deepEqual(c.s.compose.words(), ["the plan"]);
  // not after a send took the words: they went with the message
  const d = await run();
  const sent: string[] = [];
  assert.equal(d.s.talk.takeWords(d.s.ta, w => sent.push(w)), true);
  await passingExactly(d.s.clock, D.END_MS + 1000);
  assert.deepEqual(sent, ["the plan"]);
  d.end.resolve(late);
  await settle();
  assert.deepEqual(d.s.compose.words(), [], "words that come after a send never land in the box");
  // a number the listening has applied is not words it lacks
  const e = await run();
  e.s.talk.end("release");
  await passingExactly(e.s.clock, D.END_MS + 1000);
  e.end.resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }], done: true } });
  await settle();
  assert.deepEqual(e.s.compose.words(), ["the plan"]);
});

test("a stall's 410 for a page that says got brings the events above it, once, and an end sent again is a finished end", async () => {
  // the board ended the session for want of audio: its answer carries the events the page lacks, not words
  const s = oneSession({ reply: (url: string) => {
    if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "update", text: "let's ship the globe", n: 1 }] } };
    if (url.startsWith("/speech/audio")) return { status: 410, data: { kind: "ended", events: [
      { kind: "update", text: "let's ship the globe today", n: 2 }, { kind: "final", text: STALL_WORDS, n: 3 }] } };
    return undefined;
  } });
  s.start();
  await settle();
  for (let piece = 0; piece < 2; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.compose.words(), [STALL_WORDS], "the whole phrase once, in place of the faint words");
  assert.deepEqual(s.notes, [DRAFTS.dropped], "the line a listening the board ended always had");
  // the end sent again after its answer was lost: the board says it was done, and the words come with it
  const t = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/end")) return { status: 410, data: { kind: "ended", events: [{ kind: "final", text: "The plan works.", n: 1 }], done: true } };
    return undefined;
  } });
  t.start();
  await settle();
  t.push(3200);
  t.talk.end("release");
  await settle();
  assert.equal(t.talk.state(), "idle");
  assert.deepEqual(t.compose.words(), ["The plan works."]);
  assert.deepEqual(t.notes, [], "no line: nothing dropped");
});

// ---- a connection that drops for a while: words arrive late, not never --------------
// every piece is kept until the board has answered it: each post has a time limit and is sent
// again, the pieces go in order two at a time with the end last, and a board that says it holds
// (hold, in its start answer: the seconds it waits for audio) is waited for far longer than
// one that does not

// a board that holds, as its start answer says; `reply` answers the rest
const holding = (reply?: (url: string, entry: any) => any) => (url: string, entry: any) =>
  (url.startsWith("/speech/start") ? { status: 200, data: { session: "s1", resend: true, hold: 120 } } : reply ? reply(url, entry) : undefined);

test("the start asks for hold=1, and a post the board leaves hanging is aborted after POST_MS and sent again, the same piece with the same number", async () => {
  const s = oneSession({ reply: (url: string) => (url.startsWith("/speech/audio") ? "hang" : undefined) });
  s.start();
  await settle();
  assert.equal(s.board.urls()[0], "/speech/start?box=b1&hold=1", "the page says it keeps every piece until it is answered");
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(s).length, 1);
  assert.ok(s.board.asked[1].signal, "the post can be aborted");
  await passingExactly(s.clock, D.POST_MS - 1);
  assert.equal(s.board.asked[1].aborted, false, "not before its time");
  await passingExactly(s.clock, 1);
  assert.equal(s.board.asked[1].aborted, true, "aborted at POST_MS");
  await passingExactly(s.clock, D.RETRY_MS);
  const tries = audioPosts(s);
  assert.equal(tries.length, 2, "sent again");
  assert.deepEqual(tries.map((t: any) => t.seq), [0, 0], "the same number");
  assert.equal(tries[1].body, tries[0].body, "and the same piece");
});

test("each try of the same piece is given a longer time, up to POST_MAX_MS", async () => {
  // a board that answers after 15 seconds: aborted at 10, answered on the second try
  let tries = 0;
  const slow: any = oneSession({ reply: holding((url: string) => {
    if (!audioSeq(url, 0)) return undefined;
    tries++;
    return new Promise(resolve => slow.clock.wait(15000, () => resolve({ status: 200, data: { events: [{ kind: "final", text: "Slow.", n: 1 }] } })));
  }) });
  slow.start();
  await settle();
  slow.push(3200);
  slow.clock.advance(D.PIECE_MS);
  await settle();
  await passingExactly(slow.clock, 30000);
  assert.equal(tries, 2, "aborted at 10 seconds, answered on the second try");
  assert.deepEqual(slow.compose.words(), ["Slow."]);
  assert.equal(slow.talk.state(), "listening");
  // a board that never answers: 10, 20, then 30 seconds for each try after
  const dead = oneSession({ reply: holding((url: string) => (url.startsWith("/speech/audio") ? "hang" : undefined)) });
  dead.start();
  await settle();
  dead.push(3200);
  dead.clock.advance(D.PIECE_MS);
  await settle();
  await passingExactly(dead.clock, 100000);
  const given = dead.board.asked.filter((e: any) => e.url.startsWith("/speech/audio") && e.aborted).map((e: any) => e.abortedAt - e.at);
  assert.deepEqual(given.slice(0, 4), [D.POST_MS, D.POST_MS * 2, D.POST_MAX_MS, D.POST_MAX_MS]);
});

test("an answer whose body hangs is aborted by the same limit and sent again", async () => {
  let tries = 0;
  const s = oneSession({ reply: (url: string) => {
    if (!audioSeq(url, 0)) return undefined;
    return ++tries === 1 ? { status: 200, data: { events: [] }, hangBody: true } : { status: 200, data: { events: [{ kind: "final", text: "Got it.", n: 1 }] } };
  } });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  await passingExactly(s.clock, D.POST_MS + D.RETRY_MS + 500);
  assert.equal(audioPosts(s).length, 2, "the answer's body is not waited for past the limit");
  assert.equal(s.board.asked[1].aborted, true);
  assert.deepEqual(s.compose.words(), ["Got it."], "and the second try's words land");
});

test("a stuck piece holds back no audio for good: after a minute of hanging posts with the microphone still sending, every byte is posted once, in an unbroken run", async () => {
  let sent = 0;
  const s: any = oneSession({ reply: holding((url: string) => {
    if (url.startsWith("/speech/audio") && s.clock.now() < 60000) return "hang";
    return undefined;
  }) });
  s.start();
  await settle();
  for (let at = 0; at < 60000; at += D.PIECE_MS) {
    s.push(3200);
    sent += 6400;
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  assert.ok(s.board.peak <= D.IN_FLIGHT, "never more than IN_FLIGHT out at once");
  await passingExactly(s.clock, 60000);
  const posts = audioPosts(s), seqs: number[] = [...new Set<number>(posts.map((t: any) => t.seq))];
  assert.deepEqual(seqs, seqs.map((_, i) => i), "numbered in an unbroken run");
  const bodies = new Map<number, number>(posts.map((t: any) => [t.seq, t.body.byteLength]));
  assert.equal([...bodies.values()].reduce((a, b) => a + b, 0), sent, "every byte pushed was posted, once");
  assert.ok(s.board.peak <= D.IN_FLIGHT, "never more than IN_FLIGHT out at once, after it too");
  assert.equal(s.talk.state(), "listening");
});

test("no piece goes further than IN_FLIGHT numbers past the oldest one the board has not answered", async () => {
  const { s, held } = await heldPosts(2);
  assert.deepEqual(Object.keys(held), ["0", "1"]);
  held["1"].resolve({ status: 200, data: { events: [] } });
  await settle();
  for (let piece = 0; piece < 5; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  assert.deepEqual(Object.keys(held), ["0", "1"], "the piece after the answered one waits behind the stuck one, in the page's queue");
  held["0"].resolve({ status: 200, data: { events: [] } });
  await settle();
  assert.ok(held["2"], "once it is through the audio goes");
});

test("with a board that holds, failed posts for longer than OFFLINE_MS do not end the listening; the board's 90 seconds do, and say so", async () => {
  const s = oneSession({ platform: "phone", reply: holding((url: string) => {
    if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
    return url.startsWith("/speech/audio") ? "network" : undefined;
  }) });
  s.start();
  await settle();
  for (let piece = 0; piece < 2; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  await passingExactly(s.clock, D.OFFLINE_MS * 3);
  assert.equal(s.talk.state(), "listening", "a link down for three times OFFLINE_MS loses nothing");
  assert.deepEqual(s.notes, []);
  await passingExactly(s.clock, 90000 - D.OFFLINE_MS * 3 - 1);
  assert.equal(s.talk.state(), "listening", "still, a second before the board's wait less POST_MAX_MS");
  s.clock.advance(1);
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.notes, [DRAFTS.offlinePhone], "Can't reach your Mac.");
  assert.deepEqual(s.compose.words(), ["the plan"], "the words as they stand");
});

test("a board without hold gets today's 15 seconds of failed posts and 20 seconds for the end", async () => {
  for (const start of [{ session: "s1" }, { session: "s1", resend: true }]) {
    const startAnswer = (url: string) => (url.startsWith("/speech/start") ? { status: 200, data: start } : undefined);
    const down = oneSession({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/audio") ? "network" : startAnswer(url)) });
    down.start();
    await settle();
    down.push(3200);
    down.clock.advance(D.PIECE_MS);
    await settle();
    await passingExactly(down.clock, D.OFFLINE_MS - 1);
    assert.equal(down.talk.state(), "listening", JSON.stringify(start) + ": not before OFFLINE_MS");
    await passingExactly(down.clock, 1);
    assert.equal(down.talk.state(), "idle", JSON.stringify(start) + ": at OFFLINE_MS");
    assert.deepEqual(down.notes, [DRAFTS.offlinePhone]);
    // the hold ends and the end's answer never comes: END_MS
    const end = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? "hang" : startAnswer(url)) });
    end.start();
    await settle();
    end.push(3200);
    end.clock.advance(D.PIECE_MS);
    await settle();
    end.talk.end("release");
    await passingExactly(end.clock, D.END_MS - 1);
    assert.equal(end.talk.state(), "ending", JSON.stringify(start) + ": still waiting just before END_MS");
    assert.ok(end.board.asked.filter((e: any) => e.url.startsWith("/speech/end")).length >= 2, "the end was given up on at POST_MS and sent again");
    await passingExactly(end.clock, 1);
    assert.equal(end.talk.state(), "idle", JSON.stringify(start) + ": at END_MS");
  }
});

test("with a board that holds, the window going offline leaves the microphone open and the audio kept, and a release after it still ends the listening", async () => {
  for (const platform of ["phone", "mac"]) {
    const page = await listeningPage({ platform, reply: holding() });
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    page.win.fire("offline", {});
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => !t.stopped), platform + ": the microphone stays open");
    assert.deepEqual(page.notes, [], platform);
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.ok(audioPosts(page).length >= 2, platform + ": the audio goes on being kept and sent");
    page.keyup(key(" "));
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), platform + ": the release closes the microphone");
    assert.deepEqual(page.notes, [], platform + ": and nothing is said");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), platform + ": the end went");
  }
  // a board that does not hold is stopped by it, as it was
  const old = await listeningPage({ platform: "phone" });
  old.win.fire("offline", {});
  await settle();
  assert.ok(old.audio.tracks.every((t: any) => t.stopped));
  assert.deepEqual(old.notes, [DRAFTS.offlinePhone]);
});

test("with a board that holds, a release with pieces still held keeps the listening open past END_MS while they go: in order, then the end, then the last words land", async () => {
  let down = true;
  const s: any = oneSession({ reply: holding((url: string) => {
    if (down && (url.startsWith("/speech/audio") || url.startsWith("/speech/end"))) return "hang";
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "Last words.", n: 1 }], done: true } };
    return undefined;
  }) });
  s.start();
  await settle();
  for (let piece = 0; piece < 3; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  s.push(160000);                  // 10 seconds more, not yet posted: the two slots are taken
  s.talk.end("release");
  await settle();
  assert.deepEqual(s.looks.filter((l: any) => l), ["coming"], "the ring turns");
  await passingExactly(s.clock, D.END_MS + 6000);
  assert.equal(s.talk.state(), "ending", "past END_MS the listening waits on");
  assert.deepEqual(s.notes, []);
  down = false;
  await passingExactly(s.clock, 40000);
  assert.equal(s.talk.state(), "idle", "closed once the end was answered");
  assert.deepEqual(s.compose.words(), ["Last words."]);
  const posts = s.board.asked.filter((e: any) => e.url.startsWith("/speech/audio") || e.url.startsWith("/speech/end"));
  const first: string[] = [];
  for (const e of posts) {
    const name = e.url.split("?")[0].replace("/speech/", "") + e.url.split("seq=")[1];
    if (!first.includes(name)) first.push(name);
  }
  assert.deepEqual(first, ["audio0", "audio1", "audio2", "audio3", "audio4", "audio5", "end6"], "in order, the end last");
  assert.ok(s.board.peak <= D.IN_FLIGHT, "never more than IN_FLIGHT at once");
  assert.ok(!s.board.urls().some((u: string) => u.includes("skip=1")), "an end the page sends itself carries no skip");
});

test("the end goes behind the pieces, never more than IN_FLIGHT posts at once, with every board", async () => {
  for (const start of [{ session: "s1" }, { session: "s1", resend: true }, { session: "s1", resend: true, hold: 120 }]) {
    const held: Record<string, any> = {};
    const s: any = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/start")) return { status: 200, data: start };
      if (!url.startsWith("/speech/audio") && !url.startsWith("/speech/end")) return undefined;
      held[url.split("?")[0].replace("/speech/", "") + url.split("seq=")[1]] = deferred();
      return held[url.split("?")[0].replace("/speech/", "") + url.split("seq=")[1]].promise;
    } });
    s.start();
    await settle();
    s.push(160000);                  // 10 seconds of audio gathered and not yet posted
    s.talk.end("release");
    await settle();
    const name = JSON.stringify(start);
    assert.deepEqual(Object.keys(held), ["audio0", "audio1"], name + ": two at a time, the end not yet");
    const ok = { status: 200, data: { events: [] } };
    held.audio0.resolve(ok);
    await settle();
    assert.deepEqual(Object.keys(held), ["audio0", "audio1", "audio2"], name);
    held.audio1.resolve(ok);
    await settle();
    assert.deepEqual(Object.keys(held), ["audio0", "audio1", "audio2", "audio3"], name);
    held.audio2.resolve(ok);
    await settle();
    assert.deepEqual(Object.keys(held), ["audio0", "audio1", "audio2", "audio3", "end4"], name + ": the end last");
    assert.ok(s.board.peak <= D.IN_FLIGHT, name + ": never more than IN_FLIGHT out");
    const sizes = s.board.asked.filter((e: any) => !e.url.startsWith("/speech/start")).map((e: any) => e.body.byteLength);
    assert.ok(sizes.every((size: number) => size <= D.PIECE_MAX));
    assert.equal(sizes.reduce((a: number, b: number) => a + b, 0), 320000, name + ": every byte went");
    held.audio3.resolve(ok);
    held.end4.resolve({ status: 200, data: { events: [], done: true } });
    await settle();
    assert.equal(s.talk.state(), "idle", name);
  }
});

// A page listens once at a time, so the board ends every session a page started before its newest start
// (speech_to_text.py, Sessions.start): each start says which page it is, by a name the page gives itself at
// load, and which of its presses, counting up. Dec 7, the phone on LTE: a start whose answer the link lost,
// and an end with skip that never arrived, left the phone's own two sessions holding both of the board's
// places, and its next presses were told "Already listening on another screen."
test("each start says the page's own name, the same all its life, and its press, counting up; a page loaded again has another name", async () => {
  const names: string[] = [];
  for (const load of [1, 2]) {
    // the link loses every start's answer, as LTE did: each start is asked again until the press gives
    // up (OFFLINE_MS), every try a press number of its own, and the next press starts again
    const s = oneSession({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/start") ? "network" : undefined) });
    for (let press = 1; press <= 3; press++) {
      s.start();
      await settle();
      await passingExactly(s.clock, D.OFFLINE_MS);
      assert.equal(s.talk.state(), "idle", "load " + load + ", press " + press + ": closed, the start's answer lost");
    }
    const starts = s.board.asked.map((entry: any) => entry.url as string).filter((u: string) => u.startsWith("/speech/start"));
    assert.ok(starts.length > 3, "load " + load + ": each press asked more than once");
    const said = starts.map((u: string) => /^\/speech\/start\?box=b1&hold=1&page=([0-9a-f]{32})&press=(\d+)$/.exec(u));
    assert.ok(said.every(Boolean), "each start says both, after what it always said: " + starts.join(" "));
    assert.deepEqual(said.map((m: any) => m[2]), starts.map((u: string, at: number) => String(at + 1)), "load " + load + ": the presses count up, every try one more");
    assert.equal(new Set(said.map((m: any) => m[1])).size, 1, "load " + load + ": one name all the page's life");
    names.push(said[0]![1]);
    assert.deepEqual(s.board.urls().filter((u: string) => u.startsWith("/speech/end")), [], "no session was learned, so none is ended");
  }
  assert.notEqual(names[0], names[1], "a page loaded again names itself anew");
});

test("a page that gives up sends its end with skip=1, on every board", async () => {
  for (const start of [{ session: "s1" }, { session: "s1", resend: true, hold: 120 }]) {
    const s = oneSession({ platform: "phone", reply: (url: string) => {
      if (url.startsWith("/speech/start")) return { status: 200, data: start };
      return url.startsWith("/speech/audio") ? "network" : undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    await passingExactly(s.clock, 100000);
    assert.equal(s.talk.state(), "idle", JSON.stringify(start));
    const ends = s.board.urls().filter((u: string) => u.startsWith("/speech/end"));
    assert.equal(ends.length, 1, "the one end");
    assert.ok(ends[0].endsWith("&skip=1"), JSON.stringify(start) + ": nothing more comes, so the board does not wait for pieces");
  }
});

test("with a board that holds, words from an answer that comes 60 seconds after the close still go in; with one that does not, the keep is 30", async () => {
  for (const [name, start, want] of [
    ["holds", { session: "s1", resend: true, hold: 120 }, ["the plan", "works."]],
    ["does not", { session: "s1", resend: true }, ["the plan"]],
  ] as [string, any, string[]][]) {
    const end = deferred();
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/start")) return { status: 200, data: start };
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("offline");           // the page gave up: closing sends the end
    await settle();
    assert.deepEqual(s.compose.words(), ["the plan"], name);
    s.clock.advance(60000);
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(s.compose.words(), want, name);
  }
});

// ---- the words land one after another ---------------------------------------------------
// a phrase heard after the hold ended lands right after the one before it, whatever the reader
// typed after those: the first where the caret stood as the listening began

// a plain reply box as the page holds it: a value and a caret, a write that keeps or moves the
// caret as setRangeText does, and the reader's typing
function textField(value = "") {
  const el: any = { value, selectionStart: value.length, selectionEnd: value.length, heard: [] as Event[],
    setRangeText(text: string, from: number, to: number, mode = "preserve") {
      const shift = (at: number) => (at > to ? at + text.length - (to - from) : at > from ? from : at);
      const [a, b] = [el.selectionStart, el.selectionEnd];
      el.value = el.value.slice(0, from) + text + el.value.slice(to);
      if (mode === "end") el.selectionStart = el.selectionEnd = from + text.length;
      else { el.selectionStart = shift(a); el.selectionEnd = shift(b); }
    },
    dispatchEvent(event: Event) { el.heard.push(event); return true; },
    // the reader types at the caret
    type(text: string) {
      el.value = el.value.slice(0, el.selectionEnd) + text + el.value.slice(el.selectionEnd);
      el.selectionStart = el.selectionEnd = el.selectionEnd + text.length;
    },
  };
  return el;
}
function withPlainBox(run: (box: any) => Promise<void>) {
  const saved = (globalThis as any).document;
  (globalThis as any).document = { activeElement: null };
  return run(textField()).finally(() => { (globalThis as any).document = saved; });
}
const placeCompose = () => {
  const fake = fakeCompose();
  return { ...fake, shownText: CF.shownText,
    insertWords: (ta: any, text: string, place?: any) => { fake.calls.push(["insert", text]); return CF.insertWords(ta, text, place); },
    placeOf: CF.placeOf };
};

test("a phrase that lands after the release goes right after the listening's last phrase when the reader typed after it, and the reader's caret stays after what the reader typed", async () => {
  await withPlainBox(async box => {
    const end = deferred();
    const s = oneSession({ compose: placeCompose(), reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.talk.start({ box: "b1", ta: box });
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(box.value, "One.");
    s.talk.end("release");
    await settle();
    box.type(" hi");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 2 }], done: true } });
    await settle();
    assert.equal(box.value, "One. Two. hi", "right after the phrase before it, not after what was typed");
    assert.equal(box.selectionEnd, box.value.length, "the caret stays after what the reader typed");
  });
  // typing before the dictated words changes the place: the phrase goes at the caret, as it did
  await withPlainBox(async box => {
    const end = deferred();
    const s = oneSession({ compose: placeCompose(), reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.talk.start({ box: "b1", ta: box });
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await settle();
    box.selectionStart = box.selectionEnd = 0;
    box.type("Intro: ");
    box.selectionStart = box.selectionEnd = box.value.length;
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 2 }], done: true } });
    await settle();
    assert.equal(box.value, "Intro: One. Two.", "at the caret");
  });
  // no phrase had landed when the reader let go: the first goes where the caret stood as the listening began
  await withPlainBox(async box => {
    box.type("Dear team,");
    const end = deferred();
    const s = oneSession({ compose: placeCompose(), reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
    s.talk.start({ box: "b1", ta: box });
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await settle();
    box.type(" ship it");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "I think so.", n: 1 }], done: true } });
    await settle();
    assert.equal(box.value, "Dear team, I think so. ship it");
  });
});

test("last words that come after the page stopped waiting land after the listening's own words, whatever the reader typed after them", async () => {
  await withPlainBox(async box => {
    const end = deferred();
    const s = oneSession({ compose: placeCompose(), reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.talk.start({ box: "b1", ta: box });
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await passingExactly(s.clock, D.END_MS + 1000);
    assert.equal(s.talk.state(), "idle");
    box.type(" hi");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 2 }], done: true } });
    await settle();
    assert.equal(box.value, "One. Two. hi");
    assert.equal(box.selectionEnd, box.value.length);
  });
});

test("in the editor a phrase put in right after the one before it leaves the reader's caret where it is, and a place whose words changed is the caret", () => {
  const vm: typeof import("node:vm") = require("node:vm");
  const context = vm.createContext({ navigator: { platform: "MacIntel", vendor: "", userAgent: "Macintosh", maxTouchPoints: 0 },
    console, localStorage: { getItem: () => "0", setItem() {} } });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "cm-markdown.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "compose-format.js"), "utf8"), context);
  const C: any = vm.runInContext("CM6", context), api: ComposeFormatApi = vm.runInContext("ComposeFormat", context);
  const ta: any = { spellcheck: false, getAttribute: () => null };
  const field: any = api.attach(ta);
  let state = api.freshState(C, field, "", 0);
  const view: any = { get state() { return state; }, dispatch(spec: any) { state = state.update(spec).state; } };
  field.view = view;
  const one = api.insertWords(ta, "One.") as ComposePlace;
  assert.deepEqual({ ...one }, { at: 4, before: "One." });
  // typed after it
  view.dispatch({ changes: { from: 4, insert: " hi" }, selection: { anchor: 7 } });
  const two = api.insertWords(ta, "Two.", one) as ComposePlace;
  assert.equal(state.doc.toString(), "One. Two. hi");
  assert.equal(state.selection.main.head, state.doc.length, "the reader's caret is carried through the change, after what the reader typed");
  assert.deepEqual({ ...two }, { at: 9, before: "One. Two." });
  // the reader's caret before the place: it stays where it is
  view.dispatch({ selection: { anchor: 2 } });
  const three = api.insertWords(ta, "Three.", two) as ComposePlace;
  assert.equal(state.doc.toString(), "One. Two. Three. hi");
  assert.equal(state.selection.main.head, 2, "a caret before the phrase stays");
  assert.deepEqual({ ...three }, { at: 16, before: "One. Two. Three." });
  // the words before the place changed: at the caret, as before
  view.dispatch({ changes: { from: 0, to: 3, insert: "Won" }, selection: { anchor: state.doc.length } });
  api.insertWords(ta, "Four.", three);
  assert.equal(state.doc.toString(), "Won. Two. Three. hi Four.");
  assert.deepEqual({ ...api.placeOf(ta)! }, { at: state.doc.length, before: state.doc.toString() });
  // undo still takes back a phrase put at the caret
  const undo = C.historyKeymap.find((binding: any) => binding.key === "Mod-z");
  assert.equal(undo.run(view), true);
  field.view = null;
  field.detach();
});

test("the faint words after the release stand only while the caret is where the words will land", async () => {
  await withPlainBox(async box => {
    const compose = placeCompose();
    const end = deferred();
    const s = oneSession({ compose, reply: (url: string) => {
      if (audioSeq(url, 0)) return { status: 200, data: { events: [{ kind: "final", text: "One.", n: 1 }, { kind: "update", text: "tw", n: 2 }] } };
      if (audioSeq(url, 1)) return { status: 200, data: { events: [{ kind: "update", text: "two", n: 3 }] } };
      if (audioSeq(url, 2)) return { status: 200, data: { events: [{ kind: "update", text: "two three", n: 4 }] } };
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    } });
    s.talk.start({ box: "b1", ta: box });
    await settle();
    for (let piece = 0; piece < 2; piece++) {
      s.push(3200);
      s.clock.advance(D.PIECE_MS);
      await settle();
    }
    assert.equal(compose.faint().at(-1), "two", "standing while the reader holds");
    s.talk.end("release");
    await settle();
    box.type(" hi");                // the caret is no longer where the words land
    s.push(3200);                   // (the microphone is closed: nothing more is posted)
    end.resolve({ status: 200, data: { events: [{ kind: "update", text: "two three", n: 4 }, { kind: "final", text: "Two three.", n: 5 }], done: true } });
    await settle();
    assert.equal(box.value, "One. Two three. hi");
  });
});

test("the faint words standing in a reply box are the page's to take at the press, and only for that box", async () => {
  const page = await listeningPage({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "so the plan", n: 1 }] } };
    return undefined;
  } });
  const to = { box: "b1", ta: page.ta };
  assert.equal(page.wiring.heard(to), "", "nothing heard yet");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(page.wiring.heard(to), "so the plan");
  assert.equal(page.wiring.heard({ box: "b2", ta: {} as any }), "", "another box's listening is not this one's");
  page.keyup(key(" "));
  await settle();
  assert.equal(page.wiring.heard(to), "", "none once the listening has closed");
});

// ---- the record button's ring ----------------------------------------------------------
// while a piece holds the words up the ring turns around the microphone (stuck); from the hold's end
// until the last words land it turns alone in the microphone's place (coming)

test("the session says when the words are held up, when the last words are coming and when they are not", async () => {
  // stuck once the oldest piece the board has not answered has waited STUCK_MS, and not when it is answered
  const answer = deferred();
  const s = oneSession({ reply: (url: string) => (audioSeq(url, 0) ? answer.promise : undefined) });
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.clock.advance(D.STUCK_MS - D.PIECE_MS * 2);
  assert.deepEqual(s.looks, [], "not yet");
  s.push(3200);
  s.clock.advance(D.PIECE_MS * 2);
  await settle();
  assert.deepEqual(s.looks, ["stuck"], "the piece has waited STUCK_MS");
  answer.resolve({ status: 200, data: { events: [] } });
  await settle();
  assert.deepEqual(s.looks, ["stuck", null], "it goes as soon as the board answers");
  // the hold ends: the last words are coming, until they land
  const end = deferred();
  const t = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  t.start();
  await settle();
  t.push(3200);
  t.clock.advance(D.PIECE_MS);
  await settle();
  t.talk.end("release");
  assert.deepEqual(t.looks, ["coming"]);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Done.", n: 1 }], done: true } });
  await settle();
  assert.deepEqual(t.looks, ["coming", null], "and not after the words landed");
  // the wait ran out
  const slow = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? deferred().promise : undefined) });
  slow.start();
  await settle();
  slow.talk.end("release");
  slow.clock.advance(D.END_MS);
  assert.deepEqual(slow.looks, ["coming", null]);
});

test("a hold that never listened shows no ring", async () => {
  const cases: [string, any, (s: any) => void][] = [
    ["the microphone refused", { mic: async () => { const e = new Error("no"); e.name = "NotAllowedError"; throw e; } }, () => {}],
    ["no key", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) }, () => {}],
    // let go of before the microphone came on: a start that is asked again shows its ring only once
    // the hold listens (a start out of reach while it listens: the test after these)
    ["the board out of reach", { reply: (u: string) => (u.startsWith("/speech/start") ? "network" : undefined), mic: () => new Promise(() => {}) },
      (s: any) => s.talk.end("release")],
    ["the hold let go while the microphone opened", { mic: () => new Promise(() => {}) }, (s: any) => s.talk.end("release")],
  ];
  for (const [name, over, then] of cases) {
    const s = oneSession(over);
    s.start();
    then(s);
    await settle();
    s.clock.advance(D.END_MS);
    await settle();
    assert.deepEqual(s.looks, [], name);
  }
});

// a page whose record button is the paperclip, for the Mac and the phone
async function ringPage(platform: string, reply?: (url: string) => any) {
  const page = fakePage({ platform, reply });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  return page;
}
const has = (el: any, name: string) => el.classList.contains(name);

test("the record button wears the ring while a piece is stuck and from the release until the last words land, on the Mac and the phone", async () => {
  for (const platform of ["mac", "phone"]) {
    const answer = deferred(), end = deferred();
    const page = await ringPage(platform, (url: string) => {
      if (audioSeq(url, 0)) return answer.promise;
      if (url.startsWith("/speech/end")) return end.promise;
      return undefined;
    });
    const clip = page.clip;
    assert.deepEqual([has(clip, "rec"), has(clip, "stuck"), has(clip, "coming")], [true, false, false], platform + ": the microphone");
    assert.equal(clip.inserted.length, 1, platform + ": the ring is added to the button once");
    assert.ok(clip.inserted[0].includes('class="recring"') && clip.inserted[0].includes("track") && clip.inserted[0].includes("arc"),
      platform + ": the tray ring's markup");
    // a piece the board has not answered
    page.clock.advance(D.PIECE_MS);
    await settle();
    page.clock.advance(D.STUCK_MS + D.PIECE_MS);
    await settle();
    assert.deepEqual([has(clip, "rec"), has(clip, "stuck")], [true, true], platform + ": the microphone stays and the ring turns around it");
    answer.resolve({ status: 200, data: { events: [{ kind: "update", text: "so the plan", n: 1 }] } });
    await settle();
    assert.deepEqual([has(clip, "rec"), has(clip, "stuck")], [true, false], platform + ": gone once the board answers");
    // let go: the microphone's off sound plays once, and the ring stands in the microphone's place
    // a sound is three notes now, so what is counted is the sounds, not the tones
    const sounds = () => page.audio.heard.sounds.length;
    const before = sounds();
    page.keyup(key(" "));
    await settle();
    assert.equal(sounds() - before, 1, platform + ": the off sound plays once at the release");
    assert.deepEqual([has(clip, "rec"), has(clip, "stuck"), has(clip, "coming")], [false, false, true], platform + ": the ring alone");
    assert.equal(clip.getAttribute("aria-label"), D.COMING_LABEL, platform);
    assert.equal(clip.getAttribute("title"), null, platform + ": no tooltip");
    assert.equal(clip.getAttribute("data-tip"), null, platform + ": no hover label");
    assert.equal(clip.inserted.length, 1, platform + ": and the ring is the one that was added");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "So the plan works.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual([has(clip, "rec"), has(clip, "stuck"), has(clip, "coming")], [false, false, false], platform + ": the paperclip is back");
    assert.equal(clip.getAttribute("aria-label"), "attach a file", platform);
    assert.equal(clip.getAttribute("title"), "attach a file", platform);
    assert.equal(clip.getAttribute("data-tip"), "Attach File", platform);
    assert.equal(page.wiring.on(), true);
  }
});

test("a tap on the ring starts nothing and its click opens no picker; held, the ring is a paperclip hold that waits for the last words", async () => {
  const end = deferred();
  const page = await ringPage("mac", (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined));
  page.keyup(key(" "));
  await settle();
  assert.ok(has(page.clip, "coming"));
  const asked = page.board.urls().length, opened = page.audio.opened;
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(100);
  page.doc.fire("pointerup", point());
  await settle();
  assert.equal(page.board.urls().length, asked, "a tap on the ring starts no listening and posts nothing");
  assert.equal(page.audio.opened, opened, "and opens no microphone");
  const click = clickEvent(page.clip);
  page.doc.fire("click", click);
  assert.deepEqual([click.prevented, click.stopped], [true, true], "its click is kept from the file picker");
  assert.ok(has(page.clip, "coming"), "the ring turns on");
  // held, the paperclip waits for the last words as a held space does: its microphone on at once,
  // the record button in the ring's place, and nothing more asked of the board until they land
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 1, "it waits for the last words");
  assert.equal(page.audio.opened, opened + 1, "its microphone is on");
  assert.ok(has(page.clip, "rec") && !has(page.clip, "coming"), "the record button shows");
  page.frame();
  const held = clickEvent(page.clip);
  end.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  page.clock.advance(0);
  await settle();
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 2, "the held paperclip listens once they have");
  assert.ok(has(page.clip, "rec"));
  page.frame();
  page.doc.fire("pointerup", point());
  page.doc.fire("click", held);
  await settle();
  assert.equal(held.prevented, true, "the hold's click opens no picker");
  assert.ok(!has(page.clip, "rec"), "let go of, it is over");
  assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/audio") || u.startsWith("/speech/end")), "what it heard went");
  assert.deepEqual(page.notes, []);
  await settle();
  assert.ok(!has(page.clip, "coming"), "its own last words are in");
  // a space held while the last words are coming does not start another listening until they land,
  // and then it listens; let go of, it ends as any hold does
  const end2 = deferred();
  const spaced = await ringPage("mac", (url: string) => (url.startsWith("/speech/end") ? end2.promise : undefined));
  spaced.keyup(key(" "));
  await settle();
  spaced.keydown(key(" "));
  spaced.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(spaced.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 1);
  end2.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  assert.ok(!has(spaced.clip, "coming"));
  spaced.clock.advance(0);
  await settle();
  assert.equal(spaced.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 2, "the held space listens once they have");
  assert.ok(has(spaced.clip, "rec"));
  spaced.frame();
  spaced.keyup(key(" "));
  await settle();
  assert.ok(!has(spaced.clip, "rec") && !has(spaced.clip, "coming"), "let go of, it ends as any hold does");
  // and a tap on the paperclip once it is back is the paperclip's own
  const tap = clickEvent(page.clip);
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.doc.fire("pointerup", point());
  page.doc.fire("click", tap);
  assert.equal(tap.prevented, false, "the paperclip's click is its own again");
});

test("a card with no record button, the Mac's small card, shows no ring", async () => {
  const to = { box: "f1", ta: { selectionStart: 0, selectionEnd: 0 } as any };
  const notes: string[] = [];
  const page: DictationPage = {
    platform: "mac", focusedBox: () => to, clipBox: () => null, recordButton: () => null,
    shown: () => "f1", note: (target, text) => notes.push(text),
  };
  const run = fakePage({ page });
  run.wiring.setOn(true);
  run.keydown(key(" "));
  run.clock.advance(D.HOLD_MS);
  await settle();
  run.keyup(key(" "));
  await settle();
  assert.equal(run.clip.inserted.length, 0, "nothing was added to any button");
  assert.deepEqual([has(run.clip, "coming"), has(run.clip, "stuck"), has(run.clip, "rec")], [false, false, false]);
  run.clock.advance(D.END_MS);
  await settle();
});

test("the ring's markup and rules are in both pages and the shared sheet, and the paperclip's rules leave it alone", () => {
  const tokens = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.match(tokens, /\.clipbtn:is\(\.stuck, \.coming, \.ringout\) svg\.recring\{animation:tsqturn \.8s linear infinite\}/, "it turns as the tray's ring does, while it shows and while it fades out");
  assert.doesNotMatch(tokens, /\.clipbtn svg\.recring\{[^}]*animation:/, "and never turns at rest, where it keeps the page drawing");
  assert.match(tokens, /\.clipbtn svg\.recring\{[^}]*width:calc\(22 \* var\(--u\)\)/, "22 wide");
  assert.match(tokens, /\.clipbtn:is\(\.stuck, \.coming\) svg\.recring\{opacity:1\}/);
  assert.match(mac, /body\.focus \.box\.sel \.clipbtn:is\(\.rec, \.coming\) svg:not\(\.recring\)\{opacity:0\}/, "the Mac, in both layouts");
  assert.match(phone, /\.clipbtn:is\(\.rec, \.coming\) svg:not\(\.recring\)\{opacity:0\}/, "the phone and the Mac's narrow window");
  for (const page of [mac, phone]) assert.doesNotMatch(page, /\.clipbtn\.rec svg\{opacity:0\}/, "no rule hides every svg of the button");
});

test("the page is told a listening is open from its hold until its words have landed and the faint words have gone", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = fakePage({ platform, reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
      if (url.startsWith("/speech/end")) return { status: 410, data: { kind: "ended" } };
      return undefined;
    } });
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    assert.deepEqual(page.listens.map(l => l.on), [true], platform + ": told at the hold");
    await settle();
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    page.keyup(key(" "));
    await settle();
    assert.deepEqual(page.listens.map(l => l.on), [true, false], platform);
    const over = page.listens[1];
    assert.deepEqual(over.words, ["the plan"], platform + ": the words had landed when the page was told");
    assert.equal(over.faint.at(-1), null, platform + ": and the faint words had gone");
    // a hold that listened for nothing is told too
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    page.keyup(key(" "));
    await settle();
    page.clock.advance(D.OPEN_MS);
    assert.deepEqual(page.listens.map(l => l.on), [true, false, true, false], platform);
  }
});

// the row of a reply box, as the page holds it: only its data-caret mark
function fakeRow() {
  let mark: string | null = null;
  const row: any = {
    setAttribute: (name: string, value: string) => { if (name === "data-caret") mark = String(value); },
    removeAttribute: (name: string) => { if (name === "data-caret") mark = null; },
    getAttribute: (name: string) => (name === "data-caret" ? mark : null),
    get: () => mark,
  };
  return row;
}
// a reply box that can say which row it is in, the large card's .compose or the small card's .mcompose
function boxIn(row: any) {
  return { selectionStart: 4, selectionEnd: 4, value: "abc ",
    closest: (sel: string) => (sel === ".compose, .mcompose" ? row : null) };
}

test("the caret fades out as the record button comes up, stays out while the words land, and fades back in once the last words are in", async () => {
  for (const platform of ["mac", "phone"]) {
    const row = fakeRow();
    let posts = 0;
    const seen: [boolean, string | null, string[]][] = [];
    const page: any = fakePage({ platform, ta: boxIn(row),
      reply: (url: string) => {
        if (url.startsWith("/speech/audio")) {
          posts++;
          if (posts === 1) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
          if (posts === 2) return { status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 2 }] } };
          return { status: 200, data: { events: [] } };
        }
        if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "And the rest.", n: 3 }], done: true } };
        return undefined;
      },
      hooks: { listens: (on: boolean) => { seen.push([on, row.get(), page.compose.words()]); } } });
    page.wiring.setOn(true);
    assert.equal(row.get(), null, platform + ": a box that is not listening has its caret");
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    assert.deepEqual(seen, [[true, null, []]], platform + ": the hold itself has not brought the record button up");
    await settle();
    assert.ok(has(page.clip, "rec"), platform + ": the record button is up");
    assert.equal(row.get(), "away", platform + ": and the caret is out");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(page.compose.faint().at(-1), "the plan", platform + ": the faint words stand at the box");
    assert.equal(row.get(), "away", platform + ": still out while words stream in");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.deepEqual(page.compose.words(), ["The plan works."], platform + ": a phrase landed");
    assert.equal(row.get(), "away", platform + ": a phrase landing does not bring the caret back");
    // let go: the ring turns while the last words come, and the caret stays out
    page.keyup(key(" "));
    assert.equal(row.get(), "away", platform + ": the caret is not back before the last words are in");
    assert.deepEqual(page.compose.words(), ["The plan works."], platform + ": which have not come");
    await settle();
    // the last words are in and the faint words gone when the caret is let back, then it keeps its fade
    assert.deepEqual(page.compose.words(), ["The plan works.", "And the rest."], platform);
    assert.deepEqual(seen.map(s => s[0]), [true, false], platform + ": the page was told once at each end");
    assert.deepEqual(seen[1], [false, "back", ["The plan works.", "And the rest."]],
      platform + ": the caret is let back once the last words have landed, where they left it");
    assert.equal(page.compose.faint().at(-1), null, platform + ": the faint words are gone");
    assert.ok(!has(page.clip, "rec") && !has(page.clip, "coming"), platform + ": and so is the record button's ring");
    page.clock.advance(D.CARET_BACK_MS - 1);
    assert.equal(row.get(), "back", platform + ": the fade home takes CARET_BACK_MS");
    page.clock.advance(1);
    assert.equal(row.get(), null, platform + ": then the row wears no mark");
  }
});

test("a hold that listened for nothing, or a microphone refused, takes the caret away from nothing", async () => {
  // refused: the record button never came up
  const row = fakeRow();
  const refused = fakePage({ ta: boxIn(row), getUserMedia: async () => { throw Object.assign(new Error("no"), { name: "NotAllowedError" }); } });
  refused.wiring.setOn(true);
  refused.keydown(key(" "));
  refused.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(row.get(), null, "refused: the caret was never taken");
  refused.clock.advance(D.CARET_BACK_MS * 2);
  assert.equal(row.get(), null);
  // a hold that ended while the microphone opened
  const quick = fakeRow();
  const opening = fakePage({ ta: boxIn(quick) });
  opening.wiring.setOn(true);
  opening.keydown(key(" "));
  opening.clock.advance(D.HOLD_MS);
  opening.keyup(key(" "));
  await settle();
  opening.clock.advance(D.OPEN_MS);
  await settle();
  assert.equal(quick.get(), null, "a hold that heard nothing: the caret is as it was");
});

test("a new listening takes the caret before the last one's fade home is over, and the small card's row is marked too", async () => {
  const row = fakeRow();
  const page = fakePage({ ta: boxIn(row) });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(row.get(), "away");
  page.keyup(key(" "));
  await settle();
  assert.equal(row.get(), "back");
  page.clock.advance(D.CARET_BACK_MS / 2);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(row.get(), "away", "the second hold has the caret out again");
  // the old fade's timer does not clear the new listening's mark
  page.clock.advance(D.CARET_BACK_MS);
  assert.equal(row.get(), "away");
  page.keyup(key(" "));
  await settle();
  assert.equal(row.get(), "back");
  page.clock.advance(D.CARET_BACK_MS);
  assert.equal(row.get(), null);
  // the Mac's small card has no record button and its row is its own class: the mark is the same
  const mini = fakeRow(), to = { box: "f1", ta: boxIn(mini) as any };
  const small: DictationPage = {
    platform: "mac", focusedBox: () => to, clipBox: () => null, recordButton: () => null,
    shown: () => "f1", note: () => {},
  };
  const run = fakePage({ page: small });
  run.wiring.setOn(true);
  run.keydown(key(" "));
  run.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(mini.get(), "away", "the small card's caret is out while it listens");
  run.keyup(key(" "));
  await settle();
  assert.equal(mini.get(), "back");
});

test("both pages fade the caret with the record button's own fade, the phone's css only for a row that wears the mark, the Mac's block by script", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const fade = "." + String(D.CARET_FADE_MS / 1000).replace(/^0\./, "") + "s";
  assert.equal(fade, ".18s", "the record button's fade");
  assert.ok(phone.includes(".clipbtn svg:not(.recring){transition:opacity " + fade + " var(--gentle)}"), "the record button's own fade");
  assert.ok(phone.includes(".compose[data-caret] textarea, .compose[data-caret] .cm-content{transition:caret-color " + fade + " var(--gentle)}"),
    "the phone's caret fades on the same time and curve, in the field and in the editor");
  assert.ok(phone.includes('.compose[data-caret="away"] textarea, .compose[data-caret="away"] .cm-content{caret-color:transparent}'),
    "and is clear while the row is away");
  assert.equal(phone.split("transition:caret-color").length, 2, "no other rule of the phone's gives the caret a transition, so the keyboard's .nocaret is as it was");
  assert.match(phone, /\.bottombar\.nocaret \.compose textarea, \.bottombar\.nocaret \.compose \.cm-content\{caret-color:transparent\}/);
  assert.match(phone, /@media \(prefers-reduced-motion: reduce\)\{ \.compose\[data-caret\] textarea, \.compose\[data-caret\] \.cm-content\{transition:none\} \}/);
  // the Mac's block: both layers faded as an animation on the record button's time and curve
  assert.match(mac, /const FADE_MS = 180, GENTLE = "cubic-bezier\(\.42,\.06,\.38,1\)";/);
  assert.ok(mac.includes("--gentle:cubic-bezier(.42,.06,.38,1)") || fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8").includes("--gentle:cubic-bezier(.42,.06,.38,1)"),
    "the curve is --gentle's");
  assert.ok(mac.includes("const away = !!cur && cur.isConnected && !!cur.closest('[data-caret=\"away\"]');"), "the block reads the row's mark");
  assert.ok(mac.includes('{ duration: still ? 0 : FADE_MS, easing: GENTLE, fill: away ? "forwards" : "none" }'), "out holds, in ends in the block's own opacity");
  assert.ok(mac.includes('attributeFilter: ["data-caret"]'), "the block is laid again when the mark changes");
});

test("the phrase goes in a space apart from a word before it, through the field, as the reader's own change", () => {
  const saved = (globalThis as any).document;
  (globalThis as any).document = { activeElement: null };
  try {
    const field = (value: string, at = value.length) => {
      const heard: any[] = [];
      const el: any = { value, selectionStart: at, selectionEnd: at,
        setRangeText(text: string, from: number, to: number) {
          el.value = el.value.slice(0, from) + text + el.value.slice(to);
          el.selectionStart = el.selectionEnd = from + text.length;
        },
        dispatchEvent(event: Event) { heard.push(event); return true; } };
      return { el, heard };
    };
    const after = field("Look at");
    assert.ok(CF.insertWords(after.el, "the board."));
    assert.equal(after.el.value, "Look at the board.");
    assert.equal(after.el.selectionEnd, after.el.value.length, "the caret stands after the words");
    assert.equal(after.heard.length, 1);
    assert.equal(CF.readerInput(after.heard[0]), true, "the page hears it as the reader's typing");
    const spaced = field("Look at ");
    CF.insertWords(spaced.el, "it.");
    assert.equal(spaced.el.value, "Look at it.");
    const empty = field("");
    CF.insertWords(empty.el, "  Hello.  ");
    assert.equal(empty.el.value, "Hello.");
    const lined = field("First\n");
    CF.insertWords(lined.el, "second");
    assert.equal(lined.el.value, "First\nsecond");
    const nothing = field("Same");
    assert.equal(CF.insertWords(nothing.el, "   "), false);
    assert.equal(nothing.el.value, "Same");
    // the space a held space bar typed is taken back only while it is the character before the caret
    const typed = field("Hello ");
    assert.equal(CF.unType(typed.el, " "), true);
    assert.equal(typed.el.value, "Hello");
    const moved = field("Hello", 5);
    assert.equal(CF.unType(moved.el, " "), false);
    assert.equal(moved.el.value, "Hello");
  } finally {
    (globalThis as any).document = saved;
  }
});

test("in the editor the faint words stand at the caret, and a phrase lands as the reader's own undoable change", () => {
  const vm: typeof import("node:vm") = require("node:vm");
  const context = vm.createContext({ navigator: { platform: "MacIntel", vendor: "", userAgent: "Macintosh", maxTouchPoints: 0 },
    console, localStorage: { getItem: () => "0", setItem() {} } });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "cm-markdown.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "compose-format.js"), "utf8"), context);
  const C: any = vm.runInContext("CM6", context), api: ComposeFormatApi = vm.runInContext("ComposeFormat", context);
  const ta: any = { spellcheck: false, getAttribute: () => null };
  const field: any = api.attach(ta);
  // the editor's own state for the row, carried by a view that only applies what it is handed
  let state = api.freshState(C, field, "Look at", 7);
  const view: any = { get state() { return state; }, dispatch(spec: any) { state = state.update(spec).state; } };
  field.view = view;
  const faint = () => {
    const out: [number, string][] = [];
    for (const set of state.facet(C.EditorView.decorations) as any[])
      if (typeof set !== "function") set.between(0, state.doc.length, (from: number, to: number, deco: any) => {
        if (deco.spec.widget && deco.spec.widget.words != null) out.push([from, deco.spec.widget.words]);
      });
    return out;
  };
  api.listening(ta, { words: "the board" });
  assert.deepEqual(faint(), [[7, " the board"]], "at the caret, a space apart from the word before it");
  assert.equal(state.doc.toString(), "Look at", "and never in the row's text");
  assert.ok(api.insertWords(ta, "the board."));
  assert.equal(state.doc.toString(), "Look at the board.");
  assert.equal(state.selection.main.head, state.doc.length, "the caret stands after the words");
  assert.deepEqual(faint(), [[18, " the board"]], "the faint words follow the caret");
  api.listening(ta, null);
  assert.deepEqual(faint(), []);
  const undo = C.historyKeymap.find((binding: any) => binding.key === "Mod-z");
  assert.equal(undo.run(view), true);
  assert.equal(state.doc.toString(), "Look at", "undo takes the phrase back");
  state = api.freshState(C, field, "Hello ", 6);
  assert.equal(api.unType(ta, " "), true);
  assert.equal(state.doc.toString(), "Hello");
  assert.equal(api.unType(ta, " "), false, "only while it is still the character before the caret");
  field.view = null;
  field.detach();
});

// ---- which words came from speech to text ------------------------------------------
// a message counts as dictated when any words speech to text put in the box are
// still in it at the send (ComposeFormat.dictated): every change made to the
// box since is carried through them, so words deleted or typed back by hand no
// longer count, and words typed around or inside them are not theirs

test("the plain field knows whether words speech to text put in it are still there, through every change", () => {
  const saved = (globalThis as any).document;
  (globalThis as any).document = { activeElement: null };
  try {
    const box = (value: string) => {
      const el: any = { value, selectionStart: value.length, selectionEnd: value.length,
        setRangeText(text: string, from: number, to: number) {
          el.value = el.value.slice(0, from) + text + el.value.slice(to);
          el.selectionStart = el.selectionEnd = from + text.length;
        },
        dispatchEvent() { return true; } };
      // the reader's change: [from, to) replaced by text, the caret after it, read
      // as the field's own input reads it (dictated looks at the row the same way)
      const edit = (from: number, to: number, text: string) => { el.setRangeText(text, from, to); return CF.dictated(el); };
      return { el, edit };
    };
    assert.equal(CF.dictated(box("Typed words").el), false, "typed words alone count as dictated");
    // a phrase heard after typed words, then words typed after it and before it
    const a = box("Look at");
    CF.insertWords(a.el, "the board.");
    assert.equal(CF.dictated(a.el), true);
    assert.equal(a.edit(a.el.value.length, a.el.value.length, " Typed after."), true);
    assert.equal(a.edit(0, 0, "Typed before. "), true);
    // a word of it fixed by hand leaves the rest dictated
    const word = a.el.value.indexOf("board");
    assert.equal(a.edit(word, word + 5, "boat"), true);
    // the whole phrase deleted, the space before it left: not dictated
    const b = box("Look at");
    CF.insertWords(b.el, "the board.");
    assert.equal(b.edit(8, 18, ""), false, "the space put before the phrase counts as dictated");
    assert.equal(b.el.value, "Look at ");
    // deleted and typed back by hand: not dictated
    const c = box("");
    CF.insertWords(c.el, "hello there");
    assert.equal(c.edit(0, 11, ""), false);
    assert.equal(c.edit(0, 0, "hello there"), false, "words typed back by hand count as dictated");
    // words typed inside the phrase are not its own: with the phrase's own gone, not dictated
    const d = box("");
    CF.insertWords(d.el, "ab");
    assert.equal(d.edit(1, 1, "XYZ"), true);
    assert.equal(d.edit(0, 1, ""), true);
    assert.equal(d.edit(3, 4, ""), false, "words typed inside the phrase were taken for dictated ones");
    assert.equal(d.el.value, "XYZ");
    // a change among repeated characters is placed by the caret
    const e = box("");
    CF.insertWords(e.el, "aaa");
    assert.equal(e.edit(0, 0, "a"), true);
    assert.equal(e.edit(1, 4, ""), false, "the typed a was taken for one of the dictated ones");
    // the page's own writes, which tell nobody: a send emptying the box, a draft put back
    const f = box("");
    CF.insertWords(f.el, "hello");
    f.el.value = "";
    assert.equal(CF.dictated(f.el), false);
    f.el.value = "hello";
    assert.equal(CF.dictated(f.el), false, "a draft put back counts as dictated");
    // a second phrase after the first, each its own
    const g = box("");
    CF.insertWords(g.el, "one");
    CF.insertWords(g.el, "two");
    assert.equal(g.el.value, "one two");
    assert.equal(g.edit(0, 3, ""), true);
    assert.equal(g.edit(0, 4, ""), false);
  } finally {
    (globalThis as any).document = saved;
  }
});

// where the dictation begins: the first character of the words speech to text put in the box
// that is not a space, among the words a send takes of the box (outgoing), through every
// change made since. the pages send it beside the yes or no, and the bubble puts its
// microphone there

test("the plain field knows where the dictation begins, through every change", () => {
  const saved = (globalThis as any).document;
  (globalThis as any).document = { activeElement: null };
  try {
    const box = (value: string) => {
      const el: any = { value, selectionStart: value.length, selectionEnd: value.length,
        setRangeText(text: string, from: number, to: number) {
          el.value = el.value.slice(0, from) + text + el.value.slice(to);
          el.selectionStart = el.selectionEnd = from + text.length;
        },
        dispatchEvent() { return true; } };
      const edit = (from: number, to: number, text: string) => { el.setRangeText(text, from, to); return CF.dictatedFrom(el); };
      return { el, edit };
    };
    assert.equal(CF.dictatedFrom(box("Typed words").el), -1, "typed words alone have a place");
    // typed words, then spoken ones: the place is the start of the first spoken word, past the space put before it
    const a = box("About the timer,");
    CF.insertWords(a.el, "I think so.");
    assert.equal(a.el.value, "About the timer, I think so.");
    assert.equal(CF.dictatedFrom(a.el), 17);
    assert.equal(a.el.value.slice(CF.dictatedFrom(a.el)), "I think so.");
    // words typed before it move it along, and words typed after it leave it
    assert.equal(a.edit(0, 0, "Well, "), 23);
    assert.equal(a.edit(a.el.value.length, a.el.value.length, " Typed after."), 23);
    // a quote with blank lines before it, which a send cuts, and a quote line: the place is in what is sent
    const quote = box("\n\n> The number on a ticket.\n\n");
    CF.insertWords(quote.el, "One small thing that bugs me.");
    const sent = CF.outgoing(quote.el.value);
    assert.equal(sent.startsWith("> The number"), true);
    assert.equal(sent.slice(CF.dictatedFrom(quote.el)), "One small thing that bugs me.", "the place is not among the words a send takes");
    // two phrases, the first deleted: the place is the second's
    const b = box("");
    CF.insertWords(b.el, "one");
    b.edit(3, 3, " typed ");
    CF.insertWords(b.el, "two");
    assert.equal(b.el.value, "one typed two");
    assert.equal(CF.dictatedFrom(b.el), 0);
    assert.equal(b.edit(0, 3, ""), 7, "the first spoken words were deleted and the place did not move to the second phrase");
    assert.equal(b.el.value.slice(7), "two");
    // words typed inside a spoken span are not its own, the rest of the span is
    const c = box("");
    CF.insertWords(c.el, "ab");
    assert.equal(c.edit(1, 1, "XYZ"), 0);
    assert.equal(c.edit(0, 1, ""), 3, "the place stayed on the words typed inside the span");
    assert.equal(c.el.value, "XYZb");
    assert.equal(c.edit(3, 4, ""), -1, "nothing dictated is left");
    // the whole phrase deleted, the space put before it left: no place, as no dictation
    const d = box("Look at");
    CF.insertWords(d.el, "the board.");
    assert.equal(d.edit(8, 18, ""), -1);
    assert.equal(CF.dictated(d.el), false);
    // a phrase that is only a space stands nowhere, and the page's own writes tell nobody (a draft put back)
    const e = box("");
    CF.insertWords(e.el, "hello");
    e.el.value = "";
    assert.equal(CF.dictatedFrom(e.el), -1);
    e.el.value = "hello";
    assert.equal(CF.dictatedFrom(e.el), -1, "a draft put back has a place");
    // it holds exactly when the box counts as dictated
    for (const row of [a, b, c, d, e, quote]) assert.equal(CF.dictatedFrom(row.el) >= 0, CF.dictated(row.el));
  } finally {
    (globalThis as any).document = saved;
  }
});

test("a place among the box's words is carried into what a send takes, and through the last words a held send waits for", () => {
  // outgoingAt: the blank lines before the first line and the ends after the last are cut, the first line's indent is not
  assert.equal(CF.outgoingAt("\n\nabc def", 2), 0);
  assert.equal(CF.outgoingAt("\n  \n  indented words", 6), 2, "the first line's indent stays");
  assert.equal(CF.outgoingAt("abc def  \n", 4), 4);
  assert.equal(CF.outgoingAt("abc def  \n", 9), -1, "a place in the cut end is gone");
  assert.equal(CF.outgoingAt("\n\n   ", 3), -1);
  assert.equal(CF.outgoingAt("abc", -1), -1);
  // wordsFrom: where the dictation begins once last words landed at `at` (withWords), given where the box's spoken words began
  assert.equal(CF.wordsFrom("typed ", 6, "More words", -1), 6, "no spoken words before: where the last words went in");
  assert.equal(CF.wordsFrom("Dear team,", 10, "I think", -1), 11, "past the space put before them");
  assert.equal(CF.wordsFrom("typed spoken", 12, "more", 6), 6, "the earlier spoken start when the last words came after it");
  assert.equal(CF.wordsFrom("typed spoken", 0, "new", 6), 0, "the last words before the spoken ones begin the dictation");
  assert.equal(CF.wordsFrom("a spoken", 2, "lead", 2), 2, "the last words at the spoken words' own start");
  assert.equal(CF.wordsFrom("typed  ", 7, "   ", -1), -1, "words that are only spaces begin nothing");
  assert.equal(CF.wordsFrom("typed", 5, "", -1), -1);
  assert.equal(CF.wordsFrom("typed", 5, "", 0), 0, "no last words keeps the box's own place");
  assert.equal(CF.wordsFrom("\n\nspoken", 8, "and more", 2), 0, "among the words a send takes, which cut the blank lines");
  assert.equal(CF.wordsFrom("\n\n", 2, "first words", -1), 0);
});

// a reply box as a browser drives it, and as both pages keep it: the plain
// field, with the field's own listeners. The reader's keys reach it the way the
// browser sends them (a beforeinput, the change, then an input), and a send
// empties it with a write the page makes without any event at all
function liveBox(run: (box: any) => void, options: ComposeOptions = { held: true }) {
  const saved = { document: (globalThis as any).document, Element: (globalThis as any).Element,
    boardSettings: (globalThis as any).boardSettings };
  class FakeElement {
    listeners: Record<string, ((event: Event) => void)[]> = {};
    addEventListener(type: string, fn: (event: Event) => void) { (this.listeners[type] ||= []).push(fn); }
    removeEventListener(type: string, fn: (event: Event) => void) {
      this.listeners[type] = (this.listeners[type] || []).filter(other => other !== fn);
    }
    dispatchEvent(event: Event) { for (const fn of this.listeners[event.type] || []) fn(event); return true; }
  }
  (globalThis as any).document = { activeElement: null };
  (globalThis as any).Element = FakeElement;
  (globalThis as any).boardSettings = { getItem: () => "0" };
  try {
    const el: any = Object.assign(new FakeElement(), { value: "", selectionStart: 0, selectionEnd: 0, spellcheck: false,
      getAttribute: () => null,
      setRangeText(text: string, from: number, to: number) {
        el.value = el.value.slice(0, from) + text + el.value.slice(to);
        el.selectionStart = el.selectionEnd = from + text.length;
      } });
    const field = CF.attach(el, options);
    run({
      el,
      // the reader's change: [from, to) replaced by text, the caret after it
      type(from: number, to: number, text: string) {
        el.dispatchEvent(new Event("beforeinput", { bubbles: true }));
        el.setRangeText(text, from, to);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return CF.dictated(el);
      },
      // the reader's keys one by one at the end of the words
      keys(text: string) {
        let now = false;
        for (const ch of text) now = this.type(el.value.length, el.value.length, ch);
        return now;
      },
      // what a send does to the box: the words leave it and nobody is told
      send() { el.value = ""; el.selectionStart = el.selectionEnd = 0; },
    });
    field.detach();
  } finally {
    Object.assign(globalThis as any, saved);
  }
}

test("a message typed by hand after a dictated send is not marked, on the phone and on the Mac", () => {
  const desk = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const pages: [string, string, string, ComposeOptions][] = [
    ["the phone", phone, "const dictated = ComposeFormat.dictated(", { held: true, newline: () => false }],
    ["the Mac", desk, "const dictated = said ? said.dictated : ComposeFormat.dictated(", { held: true, newline: (e: KeyboardEvent) => e.shiftKey }],
  ];
  for (const [page, source, ask, options] of pages) {
    // the page empties the box at a send with no input event, which is why its
    // record of the dictated words can only be brought up to date by what comes after
    const at = source.indexOf(ask, source.indexOf("function doSend("));
    const emptied = source.indexOf('el.ta.value = "";', at);
    assert.ok(at > 0 && emptied > at, `${page} does not empty the box after asking it`);
    assert.doesNotMatch(source.slice(at, emptied), /dispatchEvent|\.input\b/, `${page} tells the box it was emptied`);
    liveBox(box => {
      CF.insertWords(box.el, "I think we should ship it");
      assert.equal(CF.dictated(box.el), true, `${page}: the dictated message at its press`);
      box.send();
      // the next message, typed by hand, starts with the letters the last began with
      assert.equal(box.type(0, 0, "I"), false, `${page}: the first key typed after the send was taken for dictated`);
      assert.equal(box.keys(" want lunch"), false, `${page}: a message typed by hand after a dictated one was marked`);
      assert.equal(box.el.value, "I want lunch");
      // and as one change rather than key by key, a word typed over the same letters
      box.send();
      assert.equal(box.type(0, 0, "I think"), false, `${page}: words typed over the last message's own were marked`);
      assert.equal(CF.dictated(box.el), false);
    }, options);
  }
});

test("a dictated message after a typed one is marked, and typing around a dictated phrase keeps it", () => {
  liveBox(box => {
    // a typed message, sent, then a dictated one starting with the same letters
    assert.equal(box.keys("I want lunch"), false);
    box.send();
    CF.insertWords(box.el, "I want pizza");
    assert.equal(CF.dictated(box.el), true, "words dictated after a typed message at its press");
    // typing before it, inside the box's other words, and after it leaves them dictated
    assert.equal(box.type(0, 0, "Please: "), true);
    assert.equal(box.keys(" Thanks."), true, "typed words after the dictated phrase took its mark away");
    assert.equal(box.el.value, "Please: I want pizza Thanks.");
    // the dictated words fixed by hand one by one: dictated until the last is gone
    const word = box.el.value.indexOf("pizza");
    assert.equal(box.type(word, word + 5, "tea"), true);
    box.send();
    // a dictated phrase kept after the box was emptied and typed in again
    assert.equal(box.keys("Dear team"), false);
    CF.insertWords(box.el, "the plan holds");
    assert.equal(CF.dictated(box.el), true);
    assert.equal(box.type(0, 0, "Hi. "), true, "typing in front of a dictated phrase took its mark away");
    box.send();
    assert.equal(CF.dictated(box.el), false, "an empty box after a send counts as dictated");
  });
});

test("in the editor the words speech to text put in are carried through each change it makes, exactly", () => {
  const vm: typeof import("node:vm") = require("node:vm");
  const context = vm.createContext({ navigator: { platform: "MacIntel", vendor: "", userAgent: "Macintosh", maxTouchPoints: 0 },
    console, localStorage: { getItem: () => "0", setItem() {} }, Event: class { type: string; constructor(type: string) { this.type = type; } } });
  vm.runInContext(fs.readFileSync(path.join(ROOT, "cm-markdown.js"), "utf8"), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "compose-format.js"), "utf8"), context);
  const C: any = vm.runInContext("CM6", context), api: ComposeFormatApi = vm.runInContext("ComposeFormat", context);
  const ta: any = { spellcheck: false, getAttribute: () => null };
  const field: any = api.attach(ta);
  // a view that applies what it is handed and tells the editor's update listeners, as a real one does
  let state = api.freshState(C, field, "Look at", 7);
  const view: any = { dom: { dispatchEvent: () => true }, get state() { return state; },
    dispatch(spec: any) {
      const tr = state.update(spec), startState = state;
      state = tr.state;
      for (const fn of state.facet(C.EditorView.updateListener) as any[])
        fn({ docChanged: tr.docChanged, startState, state, changes: tr.changes, transactions: [tr] });
    } };
  field.view = view;
  assert.equal(api.dictated(ta), false);
  assert.ok(api.insertWords(ta, "the board."));
  assert.equal(api.dictated(ta), true);
  // one change in two pieces: the first word typed over, and words typed at the end
  view.dispatch({ changes: [{ from: 0, to: 4, insert: "Peek" }, { from: state.doc.length, insert: " Typed." }] });
  assert.equal(state.doc.toString(), "Peek at the board. Typed.");
  assert.equal(api.dictated(ta), true);
  // the phrase typed back over itself in one change, the words the same: no longer dictated
  const at = state.doc.toString().indexOf("the board.");
  view.dispatch({ changes: { from: at, to: at + 10, insert: "the board." } });
  assert.equal(state.doc.toString(), "Peek at the board. Typed.");
  assert.equal(api.dictated(ta), false, "words typed over the phrase still count as dictated");
  // undo of a phrase takes it back with its mark
  assert.ok(api.insertWords(ta, "More."));
  assert.equal(api.dictated(ta), true);
  const undo = C.historyKeymap.find((binding: any) => binding.key === "Mod-z");
  assert.equal(undo.run(view), true);
  assert.equal(api.dictated(ta), false);
  field.view = null;
  field.detach();
});

test("both pages ask the box at the press and tell the board, the small card keeping its own mark", () => {
  const desk = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  // each asks before the words leave the row, and sends what it found. a send that waits
  // for the last spoken words asks at its own press too, in the words it takes
  // (wordsHeldTake), before it empties the row, and sends what that found with the words
  // that send is drawn at the press with the mark found then (press.dictated), and its finished words,
  // which the page gives it later, carry the mark again (said.dictated, where `finished` is searched from)
  const before = (text: string, start: string, ask: string, empty: string, send: string, finished = start) => {
    const at = text.indexOf(start), asked = text.indexOf(ask, at), emptied = text.indexOf(empty, asked), sent = text.indexOf(send, at);
    assert.ok(at >= 0 && asked > at && emptied > asked && sent > asked, `${start} does not ask the box before its words leave it`);
    const took = text.indexOf("wordsHeldTake(", at), tookEmptied = text.indexOf(empty, took);
    assert.ok(took > at && tookEmptied > took, `${start} does not take the box's words before emptying it for a send that waits`);
    assert.ok(text.indexOf("press.dictated", took) > took, `${start} does not mark the message it draws at the press`);
    assert.ok(text.indexOf("said.dictated", text.indexOf(finished)) > 0, `${start} does not send what the waiting send found`);
  };
  // the large card
  before(desk, "async function doSend(", "const dictated = said ? said.dictated : ComposeFormat.dictated(el.ta);", 'el.ta.value = "";',
    '"/send?box=" + encodeURIComponent(id) + (dictated ? "&via=dictation" + sentFromQuery(from) : "")');
  // the small card, which keeps its own mark
  before(desk, "const fire = async (", "const dictated = said ? said.dictated : ComposeFormat.dictated(ta);", 'ta.value = "";',
    '"&via=" + (dictated ? "mini-dictation" + sentFromQuery(from) : "mini")');
  // the phone, on the operation every try sends
  before(phone, "function doSend(", "const dictated = ComposeFormat.dictated(el.ta);", 'el.ta.value = "";',
    '...(dictated ? { via: "dictation", ...sentPlaceOf(', "function fillHeldSend(");
  assert.ok(phone.includes('encodeURIComponent(op.id) + (op.via === "dictation" ? "&via=dictation" + sentFromQuery(op.viaFrom) : "")'),
    "a try of the phone's send does not tell the board it was dictated");
});

// ---- the lines -------------------------------------------------------------------

test("each kind gives its drafted line, on each page", () => {
  const both = (kind: string) => [D.line(kind, "mac"), D.line(kind, "phone")];
  assert.deepEqual(both("blocked"), [DRAFTS.blockedMac, DRAFTS.blockedPhone]);
  assert.deepEqual(both("offline"), [DRAFTS.offlineMac, DRAFTS.offlinePhone]);
  assert.deepEqual(both("unreachable"), [DRAFTS.unreachable, DRAFTS.unreachable]);
  assert.deepEqual(both("refused"), [DRAFTS.refused, DRAFTS.refused]);
  assert.deepEqual(both("no-credit"), [DRAFTS.noCredit, DRAFTS.noCredit]);
  assert.deepEqual(both("no-key"), [DRAFTS.noKey, DRAFTS.noKey]);
  assert.deepEqual(both("failed"), [DRAFTS.failed, DRAFTS.failed]);
  assert.deepEqual(both("busy"), [DRAFTS.busy, DRAFTS.busy]);
  assert.deepEqual(both("no-app"), [DRAFTS.noApp, DRAFTS.noApp], "the same words on the Mac and on the phone");
  assert.deepEqual(both("ended"), [DRAFTS.dropped, DRAFTS.dropped]);
  assert.deepEqual(both("a-kind-from-later"), [DRAFTS.dropped, DRAFTS.dropped]);
  assert.deepEqual(both("cap"), [DRAFTS.cap, DRAFTS.cap]);
  assert.deepEqual(both("silence"), [DRAFTS.silence, DRAFTS.silence]);
  assert.deepEqual(both("early"), [DRAFTS.early, DRAFTS.early], "the same words on the Mac and on the phone");
  assert.deepEqual(both("quiet"), [null, null], "a missing or busy microphone says nothing, as before");
  assert.deepEqual(both(""), [null, null]);
  // every line in the table is one of the drafts, character for character, and none is missing
  assert.deepEqual(Object.values(D.LINES).sort(), [...Object.values(DRAFTS), ...Object.values(ASSEMBLYAI_DRAFTS)].sort());
  assert.deepEqual(D.SETTINGS_WORDS, { ...SETTINGS_DRAFTS, ...ASSEMBLYAI_SETTINGS_DRAFTS });
  for (const text of [...Object.values(D.LINES), ...Object.values(D.SETTINGS_WORDS)]) assert.doesNotMatch(text, /—/, "no em dash");
});

test("with AssemblyAI the provider, the kinds that name it have its own lines and the rest are the same", () => {
  const A = ASSEMBLYAI_DRAFTS;
  const own: [string, string][] = [["unreachable", A.unreachable], ["refused", A.refused], ["no-credit", A.noCredit],
    ["no-key", A.noKey], ["failed", A.failed]];
  for (const [kind, want] of own) {
    for (const platform of ["mac", "phone"] as const) assert.equal(D.line(kind, platform, "assemblyai"), want, kind + " on " + platform);
  }
  for (const kind of ["blocked", "offline", "busy", "no-app", "ended", "cap", "silence", "a-kind-from-later"]) {
    assert.deepEqual([D.line(kind, "mac", "assemblyai"), D.line(kind, "phone", "assemblyai")],
      [D.line(kind, "mac"), D.line(kind, "phone")], kind + " does not name the provider");
  }
  // Cartesia, a provider with no lines of its own and none named all give Cartesia's lines
  for (const provider of ["cartesia", "nobody", ""]) assert.equal(D.line("failed", "mac", provider), DRAFTS.failed, provider);
  assert.equal(D.line("no-key", "mac"), DRAFTS.noKey);
  assert.equal(D.line("quiet", "mac", "assemblyai"), null);
});

test("a failure is said in the words of the provider the board's reading names, and the two Report lines are reported", async () => {
  const A = ASSEMBLYAI_DRAFTS;
  const cases: [string, string, string][] = [["unreachable", A.unreachable, ""], ["refused", A.refused, ""],
    ["no-credit", A.noCredit, ""], ["failed", A.failed, "failed"]];
  for (const [kind, line, reported] of cases) {
    const clock = fakeClock(), board = fakeBoard((u: string) => (u.startsWith("/speech/audio") ? { status: 200, data: { events: [], error: kind } } : undefined));
    const { mic, push } = fakeMic();
    const notes: [string, string | undefined][] = [];
    let using = "assemblyai";
    const talk = D.session({
      fetch: board.fetch, clock, platform: "mac", mic: async () => mic, compose: fakeCompose(),
      note: (to, text, report) => notes.push([text, report]), shown: () => "b1", provider: () => using,
    });
    talk.start({ box: "b1", ta: {} as any });
    await settle();
    push(3200);
    clock.advance(D.PIECE_MS);
    await settle();
    assert.deepEqual(notes, [[line, reported]], kind);
    // the reading names another provider before the next listening: that one's words
    using = "cartesia";
    talk.start({ box: "b1", ta: {} as any });
    await settle();
    push(3200);
    clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(notes[1][0], D.line(kind, "mac"), kind + " in Cartesia's words after the reading changed");
  }
  // the key gone, said when the session cannot open
  const s = oneSession({ provider: "assemblyai", reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) });
  s.start();
  await settle();
  assert.deepEqual(s.notes, [A.noKey]);
});

test("the wiring hands the reading's provider to the lines, and a page that names none says Cartesia's", async () => {
  for (const [named, want] of [["assemblyai", ASSEMBLYAI_DRAFTS.unreachable], ["", DRAFTS.unreachable], ["cartesia", DRAFTS.unreachable]]) {
    const page = fakePage({ reply: (u: string) => (u.startsWith("/speech/audio") ? { status: 200, data: { events: [], error: "unreachable" } } : undefined) });
    page.wiring.use(named);
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.deepEqual(page.notes, [want], "provider " + JSON.stringify(named));
  }
});

test("a listening that cannot start says why, and the microphone is closed in every path", async () => {
  const cases: [string, any, string[]][] = [
    ["two already listening", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 429, data: { kind: "busy" } } : undefined) }, [DRAFTS.busy]],
    ["the key gone", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) }, [DRAFTS.noKey]],
    ["the phone cannot reach the Mac", { platform: "phone", reply: (u: string) => (u.startsWith("/speech/start") ? "network" : undefined) }, [DRAFTS.offlinePhone]],
    ["the Mac cannot reach its board", { reply: (u: string) => (u.startsWith("/speech/start") ? "network" : undefined) }, [DRAFTS.offlineMac]],
    ["a board without its packages", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 503, data: { error: "speech to text is off: wsproto is not installed" } } : undefined) }, [DRAFTS.dropped]],
    ["the microphone refused on the Mac", { mic: async () => { const e = new Error("no"); e.name = "NotAllowedError"; throw e; } }, [DRAFTS.blockedMac]],
    ["the microphone refused on the phone", { platform: "phone", mic: async () => { const e = new Error("no"); e.name = "NotAllowedError"; throw e; } }, [DRAFTS.blockedPhone]],
    ["no microphone", { mic: async () => { const e = new Error("no"); e.name = "NotFoundError"; throw e; } }, []],
  ];
  for (const [name, over, lines] of cases) {
    const s = oneSession(over);
    s.start();
    await settle();
    // a start that got no answer at all is asked again until the press gives up on it
    if (/cannot reach/.test(name)) {
      assert.equal(s.talk.state(), "listening", name + ": still asking");
      await passingExactly(s.clock, D.OFFLINE_MS);
    }
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.notes, lines, name);
    assert.deepEqual(s.steps, ["before", "after"], name + ": the sound setting is put back once");
    assert.equal(s.mic.closed, over.mic ? 0 : 1, name + ": the microphone is closed");
    assert.equal(s.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length, 0, name + ": no audio went");
    if (over.mic) assert.equal(s.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing was listened for");
    // a refused start is answered after the microphone opened, which listens as it opens: it is let go of
    else assert.equal(s.compose.faint().at(-1), null, name + ": and the listening is over");
  }
});

test("only the two lines Report to developer goes with name their kind beside the note", async () => {
  const cases: [string, any, string][] = [
    ["any other error from Cartesia", { status: 200, data: { events: [], error: "failed" } }, "failed"],
    ["the session gone", { status: 410, data: { kind: "ended" } }, "ended"],
    ["the key refused", { status: 200, data: { events: [], error: "refused" } }, ""],
    ["no credit left", { status: 200, data: { events: [], error: "no-credit" } }, ""],
    ["the board out of reach", "network", ""],
  ];
  for (const [name, answer, kind] of cases) {
    const clock = fakeClock(), board = fakeBoard((u: string) => (u.startsWith("/speech/audio") ? answer : undefined));
    const { mic, push } = fakeMic();
    const reports: (string | undefined)[] = [];
    const talk = D.session({
      fetch: board.fetch, clock, platform: "mac", mic: async () => mic, compose: fakeCompose(),
      note: (to, text, report) => reports.push(report), shown: () => "b1",
    });
    talk.start({ box: "b1", ta: {} as any });
    await settle();
    push(3200);
    clock.advance(D.PIECE_MS);
    await settle();
    if (answer === "network") await passing(clock, D.OFFLINE_MS + D.RETRY_MS);
    assert.deepEqual(reports, [kind], name);
  }
});

test("a listening the board or the provider ends says why", async () => {
  const cases: [string, any, string[]][] = [
    ["Cartesia unreachable", { status: 200, data: { events: [], error: "unreachable" } }, [DRAFTS.unreachable]],
    ["the key refused", { status: 200, data: { events: [], error: "refused" } }, [DRAFTS.refused]],
    ["no credit left", { status: 200, data: { events: [], error: "no-credit" } }, [DRAFTS.noCredit]],
    ["any other error from Cartesia", { status: 200, data: { events: [], error: "failed" } }, [DRAFTS.failed]],
    ["the session gone", { status: 410, data: { kind: "ended" } }, [DRAFTS.dropped]],
    ["the board out of reach", "network", [DRAFTS.offlineMac]],
  ];
  for (const [name, answer, lines] of cases) {
    const s = oneSession({ reply: (u: string) => (u.startsWith("/speech/audio") ? answer : undefined) });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    if (answer === "network") await passing(s.clock, D.OFFLINE_MS + D.RETRY_MS);
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.notes, lines, name);
    assert.equal(s.mic.closed, 1, name);
    assert.deepEqual(s.steps, ["before", "after"], name);
    const ends = s.board.urls().filter((u: string) => u.startsWith("/speech/end")).length;
    assert.equal(ends, name === "the session gone" ? 0 : 1, name + ": the board is told unless it said so itself");
  }
});

// a page whose browser asks the person about the microphone at the hold, as the phone
// does at least once after each launch, and waits until the test answers for them
function askingPage(over: any = {}) {
  const question = deferred();
  // once allowed, the browser keeps the Allow, and the next hold's microphone opens at once
  let allowed = false;
  const opened = async () => {
    page.audio.opened++;
    const track = { stopped: false, stop() { track.stopped = true; } };
    page.audio.tracks.push(track);
    return { getTracks: () => [track] };
  };
  // what each microphone asked for, in the order asked
  const asks: any[] = [];
  const page = fakePage({ permission: "prompt", getUserMedia: (constraints: any) => { asks.push(constraints); return allowed ? opened() : question.promise; }, ...over });
  // a hold by the space bar, the Mac's paperclip or a finger on the phone's reply box
  const hold = (by: string) => {
    if (by === "space") page.keydown(key(" "));
    else if (by === "box") page.doc.fire("pointerdown", { ...touch(), target: page.field });
    else page.doc.fire("pointerdown", { ...point(), target: page.clip });
  };
  const letGo = (by: string) => {
    if (by === "space") page.keyup(key(" "));
    else if (by === "box") { page.doc.fire("pointerup", touch()); page.doc.fire("click", clickEvent(page.field)); }
    else { page.doc.fire("pointerup", point()); page.doc.fire("click", clickEvent(page.clip)); }
  };
  const allow = () => {
    allowed = true;
    page.audio.opened++;
    const track = { stopped: false, stop() { track.stopped = true; } };
    page.audio.tracks.push(track);
    question.resolve({ getTracks: () => [track] });
  };
  const refuse = () => { const e = new Error("no"); e.name = "NotAllowedError"; question.reject(e); };
  return Object.assign(page, { hold, letGo, allow, refuse, asks });
}

test("the microphone allowed while the paperclip, the reply box or the Mac's space is still held listens on that hold", async () => {
  // a Space held through the question on the phone is not here: it ends at the Allow (the tests below)
  for (const [platform, by] of [["phone", "box"], ["mac", "space"], ["mac", "paperclip"]]) {
    const page = askingPage({ platform });
    page.wiring.setOn(true);
    page.hold(by);
    page.clock.advance(D.HOLD_MS);
    await settle();
    // the question is read and answered a few seconds into the hold
    page.clock.advance(4000);
    page.allow();
    await settle();
    assert.deepEqual(page.notes, [], by + ": nothing asks to hold again");
    assert.equal(page.compose.faint().at(-1), "", by + ": listening");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.ok(page.board.urls().includes("/speech/audio?session=s1&got=0&seq=0"), by + ": the audio goes to the board");
    page.letGo(by);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), by + ": letting go closes the microphone");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), by + ": the board is told");
    assert.deepEqual(page.notes, [], by);
  }
});

// The fault on the phone: the first hold after the microphone had been off a while lost
// the window's focus for a moment as the microphone opened (a blur and its focus 0.02 to
// 3 seconds apart, the finger still on the reply box and lifted by a touchend after it),
// and the blur ended the hold, which heard nothing. A finger on the reply box is let go of
// by its own touch: a blur while it opens or listens leaves it listening
test("on the phone a window blur under a finger held on the reply box keeps the hold listening until the finger lifts", async () => {
  const page = askingPage({ platform: "phone", permission: "granted" });
  page.wiring.setOn(true);
  page.hold("box");
  page.clock.advance(D.HOLD_MS);
  await settle();
  // the microphone is still opening when the window loses its focus and gets it back
  page.win.fire("blur", {});
  page.win.fire("focus", {});
  page.clock.advance(1500);
  page.allow();
  await settle();
  assert.equal(page.compose.faint().at(-1), "", "the hold listens once the microphone is open");
  assert.ok(page.clip.classList.contains("rec"), "the paperclip is the record button");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.ok(page.board.urls().includes("/speech/audio?session=s1&got=0&seq=0"), "the audio goes to the board");
  // a blur while it listens leaves it listening too
  page.win.fire("blur", {});
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 0, "the blur ends nothing");
  assert.ok(page.audio.tracks.every((t: any) => !t.stopped), "the microphone stays open");
  assert.ok(page.board.urls().includes("/speech/audio?session=s1&got=0&seq=1"), "and its audio still goes");
  page.letGo("box");
  await settle();
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "the finger's lift closes the microphone");
  assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 1, "and tells the board");
  assert.deepEqual(page.notes, []);
});

// the phone's question about the microphone comes up over the page, and the finger comes
// off the reply box to answer it, which the phone may hand the page as a cancelled touch
function questionEndsTheHold(page: any, by: string) {
  page.hold(by);
  page.clock.advance(D.HOLD_MS);
  if (by === "box") {
    page.win.fire("blur", {});
    page.doc.fire("pointercancel", touch());
  } else page.letGo(by);
}

// The fault on the phone: a long press on the reply box of the freshly opened app
// brought the question about the microphone, the finger lifted to tap Allow, and the
// microphone stayed on and listened by itself, with nothing touched, until it was tapped.
// Nothing listens without a hold: the Allow of a hold the question ended closes the
// microphone at once, nothing is heard, the box takes no caret, one line says the microphone
// is allowed and to hold again, and the next hold talks, on the phone and on the Mac alike
test("the microphone allowed after the question ended the hold listens to nothing: it closes at once, says so, and the next hold talks", async () => {
  for (const [platform, by] of [["phone", "box"], ["phone", "space"], ["mac", "space"], ["mac", "paperclip"]]) {
    for (const wait of [1000, D.OPEN_MS + 5000]) {
      const name = platform + ", " + by + ", allowed " + wait + " ms after the hold ended";
      // the line is for a microphone that took as long as a question does (ASK_MS); one quicker had no
      // question, and a hold let go before it opened says so
      const said = wait >= D.ASK_MS ? [DRAFTS.allowed] : [DRAFTS.early];
      const page = askingPage({ platform,
        reply: (url: string) => (url.startsWith("/speech/audio") ? { status: 200, data: { events: [{ kind: "update", text: "so the", n: 1 }] } } : undefined) });
      page.wiring.setOn(true);
      questionEndsTheHold(page, by);
      await settle();
      page.clock.advance(wait);
      await settle();
      assert.deepEqual(page.notes, [], name + ": nothing while the question is up");
      assert.equal(page.compose.faint().length, 0, name + ": nothing listened for before the answer");
      assert.ok(!page.clip.classList.contains("rec"), name + ": no record button while the question is up");
      if (by === "box") assert.deepEqual(page.holds, [true, false], name + ": the box is as it was once the question ended the hold");
      page.allow();
      await settle();
      page.frame();
      page.clock.advance(D.PIECE_MS);
      await settle();
      assert.equal(page.audio.tracks.length, 1, name);
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the Allow's microphone is closed at once");
      assert.ok(!page.clip.classList.contains("rec"), name + ": no record button from the Allow");
      assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for from the Allow");
      assert.deepEqual(page.compose.words(), [], name + ": nothing was put in the box");
      assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length, 0, name + ": no audio goes to the board");
      assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 1, name + ": the session the board opened is closed");
      assert.deepEqual(page.audio.heard.sounds.map(cueKind), [], name + ": no sound plays");
      assert.deepEqual(page.notes, said, name + ": the Allow says the microphone is allowed, when a question was up");
      if (by === "box") assert.deepEqual(page.holds, [true, false], name + ": the box takes no caret, so the keyboard stays down");
      // long after the Allow, still nothing listens
      page.clock.advance(D.END_MS + D.OPEN_MS);
      await settle();
      assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 1, name + ": no listening starts by itself");
      // the next hold talks: it listens on that hold, and letting go closes it
      if (by === "space") page.keyup(key(" "));
      page.hold(by);
      page.clock.advance(D.HOLD_MS);
      await settle();
      assert.equal(page.compose.faint().at(-1), "", name + ": the next hold listens");
      assert.ok(page.clip.classList.contains("rec"), name + ": the paperclip is the record button on the next hold");
      page.frame();
      page.clock.advance(D.PIECE_MS);
      await settle();
      assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 2, name + ": the next hold opens a session of its own");
      assert.ok(page.board.urls().includes("/speech/audio?session=s1&got=0&seq=0"), name + ": the next hold's audio goes to the board");
      assert.equal(page.compose.faint().at(-1), "so the", name + ": the words heard stand faint at the caret");
      page.letGo(by);
      await settle();
      assert.equal(page.audio.tracks.length, 2, name);
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": letting go closes the microphone");
      assert.ok(!page.clip.classList.contains("rec"), name + ": the record button is the paperclip again");
      assert.deepEqual(page.notes, said, name + ": and the next hold says nothing more");
    }
  }
});

// The Mac's question about the microphone takes the window's focus as it comes up, and
// the hold with it (the board's own window says the microphone is allowed, so only the
// lost focus tells the question was up). A Space held through the question comes back
// with the focus as a repeat about every 35 ms until it is let go, before the Allow or
// after it, and types nothing; let go, the next Space is a press of its own
test("a Space held through the question types nothing however long it is held, and listens to nothing", async () => {
  // a Space held for `ms`, from its repeats alone, the board answering between them: each
  // keydown that would type, by when it came
  const holdSpace = async (page: any, ms: number) => {
    const typed: string[] = [];
    for (let at = 35; at <= ms; at += 35) {
      page.clock.advance(35);
      await settle();
      if (!page.keydown(key(" ", { repeat: true })).prevented) typed.push("repeat at " + at + " ms");
    }
    return typed;
  };
  const asked = async () => {
    const page = askingPage({ platform: "mac", permission: "granted" });
    page.wiring.setOn(true);
    page.hold("space");
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.win.fire("blur", {});
    page.clock.advance(2000);
    return page;
  };
  const stopped = (page: any, name: string) => {
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is closed");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for");
    assert.deepEqual(page.compose.words(), [], name + ": nothing was put in the box");
    assert.ok(!page.clip.classList.contains("rec"), name + ": no record button");
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": the Allow says the microphone is allowed");
    // let go, the next Space is a press of its own and types as ever
    page.keyup(key(" "));
    assert.equal(page.keydown(key(" ")).prevented, false, name + ": the next Space types");
    page.keyup(key(" "));
  };
  {
    const name = "mac, Space held through the question and its Allow";
    const page = await asked();
    page.allow();
    await settle();
    assert.deepEqual(await holdSpace(page, 1500), [], name + ": no repeat of the held Space types");
    stopped(page, name);
  }
  {
    const name = "mac, Space held through the question, its repeats back before the microphone opens";
    const page = await asked();
    assert.deepEqual(await holdSpace(page, 300), [], name + ": no repeat types while the answer is waited for");
    page.allow();
    await settle();
    assert.deepEqual(await holdSpace(page, 1000), [], name + ": nor any repeat after it");
    stopped(page, name);
  }
});

test("a hold that ended while the microphone opened with no question up listened for nothing and says it was let go too soon", async () => {
  for (const by of ["space", "box"]) {
    // the browser said it would not ask, and the window kept its focus
    const page = askingPage({ platform: "phone", permission: "granted" });
    page.wiring.setOn(true);
    page.hold(by);
    page.clock.advance(D.HOLD_MS);
    page.letGo(by);
    await settle();
    page.clock.advance(50);
    page.allow();
    await settle();
    page.clock.advance(D.END_MS);
    await settle();
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, by + ": nothing was listened for");
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), by + ": the microphone is closed at once");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), by + ": the session the board opened is closed");
    assert.deepEqual(page.notes, [DRAFTS.early], by);
  }
  // a question that was up, given up on for a hidden page before it was answered
  const hidden = askingPage({ platform: "phone" });
  hidden.wiring.setOn(true);
  questionEndsTheHold(hidden, "box");
  await settle();
  hidden.doc.hidden = true;
  hidden.doc.fire("visibilitychange", {});
  hidden.doc.hidden = false;
  hidden.allow();
  await settle();
  assert.equal(hidden.compose.faint().filter((w: any) => w !== null).length, 0, "hidden: nothing was listened for");
  assert.ok(hidden.audio.tracks.every((t: any) => t.stopped), "hidden: the microphone is closed at once");
});

test("the microphone refused says it is off, whenever the question is answered", async () => {
  const cases: [string, boolean, number][] = [
    ["still held", false, 4000],
    ["let go just before", true, 1000],
    ["let go long before", true, D.OPEN_MS + 5000],
  ];
  for (const [name, letGo, wait] of cases) {
    const page = askingPage({ platform: "phone" });
    page.wiring.setOn(true);
    page.hold("space");
    page.clock.advance(D.HOLD_MS);
    await settle();
    if (letGo) page.letGo("space");
    page.clock.advance(wait);
    await settle();
    page.refuse();
    await settle();
    assert.deepEqual(page.notes, [DRAFTS.blockedPhone], name);
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), name + ": the session the board opened is closed");
  }
});

// ---- the page never asks for the microphone as it loads ------------------------------------
// The iPhone's Home Screen app asks about the microphone again at every page load. A page once asked for
// it as it loaded, when a hold's microphone had closed within ten minutes, which opened the microphone with
// nothing on the page to show it: the iPhone's light came on and went out by itself, and a press near it
// was misread. Now the microphone opens at a hold and at no other time. The first hold after a load meets
// the question, answering it ends that hold, and the page says the microphone is allowed and that the next
// hold talks.

// where an earlier page kept the wall time a hold's microphone last closed
const MIC_USED = "facilitator-mic-used";
// the time an earlier page kept, for a page that loads this many minutes after its hold's microphone closed
const usedAgo = (minutes: number) => String(Date.now() - minutes * 60 * 1000);
// a page whose browser would ask about the microphone (askingPage), loaded this many minutes after an
// earlier page's hold's microphone closed (null: no time is kept)
function loadedPage(minutes: number | null, over: any = {}) {
  const storage = new Map<string, string>();
  if (minutes !== null) storage.set(MIC_USED, usedAgo(minutes));
  return askingPage({ storage, ...over });
}
// the page's own microphone steps, written down
function micSteps() {
  const steps: string[] = [];
  return { steps, hooks: { beforeMic: () => { steps.push("before"); }, afterMic: () => { steps.push("after"); } } };
}
const HOLDS: [string, string][] = [["phone", "box"], ["phone", "space"], ["mac", "space"], ["mac", "paperclip"]];

test("a page that has just loaded never opens the microphone: not within ten minutes of a hold, not when the browser would ask, not as it comes back on screen", async () => {
  for (const platform of ["phone", "mac"]) {
    for (const minutes of [0, 3, 9.9, null]) {
      for (const permission of ["prompt", "granted"]) {
        const name = platform + ", " + (minutes === null ? "no time kept" : "loaded " + minutes + " minutes after a hold") + ", the browser says " + permission;
        const m = micSteps();
        const page = loadedPage(minutes, { platform, permission, hooks: m.hooks });
        page.wiring.setOn(true);
        await settle();
        page.clock.advance(D.END_MS);
        // the page goes out of sight and comes back, and speech is turned off and on
        page.doc.hidden = true;
        page.doc.fire("visibilitychange", {});
        page.doc.hidden = false;
        page.doc.fire("visibilitychange", {});
        page.wiring.setOn(false);
        page.wiring.setOn(true);
        await settle();
        assert.deepEqual(page.asks, [], name + ": the microphone is not asked for");
        assert.equal(page.audio.opened, 0, name);
        assert.deepEqual(page.board.urls(), [], name + ": nothing is posted, the board's log included");
        assert.deepEqual(m.steps, [], name + ": the phone's audio session is not touched");
        assert.deepEqual(page.audio.contexts, [], name + ": no audio context is made");
        assert.deepEqual(page.notes, [], name);
        assert.ok(!page.clip.classList.contains("rec"), name + ": no record button");
      }
    }
    // a page that loads out of sight asks nothing when it is first shown either
    const hidden = loadedPage(3, { platform });
    hidden.doc.hidden = true;
    hidden.wiring.setOn(true);
    await settle();
    hidden.doc.hidden = false;
    hidden.doc.fire("visibilitychange", {});
    await settle();
    assert.deepEqual(hidden.asks, [], platform + ": nothing is asked as it is first shown");
    assert.deepEqual(hidden.board.urls(), [], platform);
  }
});

test("the time an earlier page kept for its ask at load is taken away as the page starts, and a hold's microphone keeps nothing", async () => {
  for (const [platform, by] of HOLDS) {
    const name = platform + ", " + by;
    const page = loadedPage(3, { platform });
    assert.equal(page.kept.has(MIC_USED), false, name + ": gone as the page starts, before speech is armed");
    page.wiring.setOn(true);
    page.hold(by);
    page.clock.advance(D.HOLD_MS);
    page.allow();
    await settle();
    assert.ok(page.audio.tracks.some((t: any) => !t.stopped), name + ": the hold listens");
    page.letGo(by);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": letting go closes the microphone");
    assert.equal(page.kept.size, 0, name + ": nothing is kept in the page's storage");
  }
  // storage that throws, and a page with none, start all the same
  for (const over of [{ storage: "throws" }, {}]) {
    const page = askingPage({ platform: "phone", ...over });
    page.wiring.setOn(true);
    await settle();
    assert.deepEqual(page.asks, []);
    assert.equal(page.wiring.on(), true);
  }
});

test("a hold let go before its microphone opens closes the microphone as it arrives, the board's session unanswered, with no record button and no sound", async () => {
  for (const [platform, by] of HOLDS) {
    const name = platform + ", " + by;
    const session = deferred();
    const m = micSteps();
    const page = askingPage({ platform, hooks: m.hooks,
      reply: (url: string) => (url.startsWith("/speech/start") ? session.promise : undefined) });
    page.wiring.setOn(true);
    questionEndsTheHold(page, by);
    await settle();
    // the microphone opens 300 ms in: an Allow already given, no question up
    page.clock.advance(300);
    page.allow();
    await settle();
    assert.equal(page.audio.tracks.length, 1, name);
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": closed as it arrived, while the board has not answered");
    assert.deepEqual(m.steps, ["before", "after"], name + ": the phone's audio is handed back at once");
    assert.ok(!page.clip.classList.contains("rec"), name + ": no record button");
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), [], name + ": no sound");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for");
    assert.deepEqual(page.notes, [DRAFTS.early], name + ": a microphone that opened as quickly as an Allow does was not on when the hold ended: one line says so");
    assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 0, name + ": the board's session has not come");
    // the board's session comes, and is closed unused, with skip
    session.resolve({ status: 200, data: { session: "s1" } });
    await settle();
    const ends = page.board.urls().filter((u: string) => u.startsWith("/speech/end"));
    assert.deepEqual(ends, ["/speech/end?session=s1&seq=0&skip=1"], name + ": the session is closed, with skip");
    assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length, 0, name + ": no audio goes");
    assert.deepEqual(m.steps, ["before", "after"], name + ": and nothing more is touched");
    assert.deepEqual(page.notes, [DRAFTS.early], name + ": and still one line");
  }
});

test("the line that the microphone is allowed comes only when the question ended the hold: at ASK_MS and after, not before, not for a refusal, not for a hold ended by the page going away", async () => {
  for (const [platform, by] of HOLDS) {
    const name = platform + ", " + by;
    // the microphone's wait, and what is said: a microphone quicker than the question can be answered is not one
    for (const [wait, said] of [[D.ASK_MS - 1, [DRAFTS.early]], [D.ASK_MS, [DRAFTS.allowed]], [D.OPEN_MS + 30000, [DRAFTS.allowed]]] as [number, string[]][]) {
      const page = askingPage({ platform });
      page.wiring.setOn(true);
      questionEndsTheHold(page, by);
      await settle();
      page.clock.advance(wait);
      page.allow();
      await settle();
      assert.deepEqual(page.notes, said, name + ": allowed after " + wait + " ms");
      // said once: the board's answers, the listening's close and the clock add nothing
      page.clock.advance(D.END_MS);
      await settle();
      assert.deepEqual(page.notes, said, name + ": allowed after " + wait + " ms, still once");
    }
    // refused: the microphone is off, and the page does not say it is allowed
    const refused = askingPage({ platform });
    refused.wiring.setOn(true);
    questionEndsTheHold(refused, by);
    await settle();
    refused.clock.advance(3000);
    refused.refuse();
    await settle();
    assert.deepEqual(refused.notes, [platform === "phone" ? DRAFTS.blockedPhone : DRAFTS.blockedMac], name + ": refused says it is off");
    // a hold the page going out of sight ended, and a microphone that comes after the page gave it up
    const gone = askingPage({ platform });
    gone.wiring.setOn(true);
    questionEndsTheHold(gone, by);
    await settle();
    gone.doc.hidden = true;
    gone.doc.fire("visibilitychange", {});
    gone.doc.hidden = false;
    gone.clock.advance(5000);
    gone.allow();
    await settle();
    assert.ok(gone.audio.tracks.every((t: any) => t.stopped), name + ": a late Allow's microphone is closed");
    assert.deepEqual(gone.notes, [], name + ": no line for a hold the page's going away ended");
  }
  // a hold still held when the question is answered is the person's own: it listens, and nothing is said
  for (const [platform, by] of [["phone", "box"], ["mac", "space"], ["mac", "paperclip"]]) {
    const page = askingPage({ platform });
    page.wiring.setOn(true);
    page.hold(by);
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.clock.advance(4000);
    page.allow();
    await settle();
    assert.equal(page.compose.faint().at(-1), "", platform + ", " + by + ": listens");
    assert.deepEqual(page.notes, [], platform + ", " + by + ": nothing is said");
    page.frame();
    await settle();
    page.letGo(by);
    await settle();
    assert.deepEqual(page.notes, [], platform + ", " + by + ": nor when it is let go");
  }
});

// ---- the audio ---------------------------------------------------------------------

// how many times a run of samples crosses zero going up, per second
function rising(samples: Float32Array, rate: number) {
  let n = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] < 0 && samples[i] >= 0) n++;
  return n * rate / samples.length;
}
function tone(hz: number, rate: number, seconds: number) {
  const out = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin(2 * Math.PI * hz * i / rate);
  return out;
}

test("the resampler keeps a tone's pitch, and a second of audio is a second at 16 kHz", () => {
  for (const rate of [48000, 44100, 16000, 8000]) {
    for (const size of [128, 4800, 997]) {
      const input = tone(1000, rate, 1);
      const shrink = D.resampler(rate);
      const parts: Float32Array[] = [];
      for (let at = 0; at < input.length; at += size) parts.push(shrink(input.subarray(at, at + size)));
      const out = Float32Array.from(parts.flatMap(p => Array.from(p)));
      // the last sample or two wait for the next piece, which they need to be read between
      const held = Math.ceil(D.RATE / rate);
      assert.ok(out.length <= D.RATE && D.RATE - out.length <= held, rate + " Hz in pieces of " + size + ": " + out.length + " samples");
      const pitch = rising(out.subarray(200), D.RATE);
      assert.ok(Math.abs(pitch - 1000) < 10, rate + " Hz in pieces of " + size + ": " + pitch + " Hz");
      // the pieces join with no click: no sample jumps further than the tone itself moves
      const most = 0.5 * 2 * Math.PI * 1000 / D.RATE * 1.05;
      for (let i = 201; i < out.length; i++) assert.ok(Math.abs(out[i] - out[i - 1]) <= most, rate + "/" + size + " at " + i);
    }
  }
  // a tone above the new rate's half is taken out rather than folded back down
  const high = D.resampler(48000)(tone(12000, 48000, 0.5));
  assert.ok(D.level(high.subarray(100)) < 0.02, "12 kHz is gone: " + D.level(high.subarray(100)));
});

test("samples clip at 16 bits, and the level is the root mean square", () => {
  assert.deepEqual(Array.from(D.toPcm16(Float32Array.from([0, 1, -1, 2, -2, 0.5, -0.5, NaN]))),
    [0, 32767, -32768, 32767, -32768, 16384, -16384, 0]);
  assert.equal(D.level(new Float32Array(0)), 0);
  assert.ok(Math.abs(D.level(Float32Array.from([0.5, -0.5, 0.5, -0.5])) - 0.5) < 1e-9);
});

// ---- the record button's red ---------------------------------------------------------

test("the record button's red is the base and the voice over it, the voice moving its share of the way each frame, and a piece's loudness its decibels", () => {
  // no red when it is quiet, a tenth of the way a frame up and down, and half full held still
  assert.equal(D.FILL_BASE, 0);
  assert.equal(D.FILL_RISE, 0.1);
  assert.equal(D.FILL_FALL, 0.1);
  assert.equal(D.FILL_STILL, 0.5);
  for (const voice of [0, 0.25, 1]) assert.equal(D.fillLevel(voice), D.FILL_BASE + (1 - D.FILL_BASE) * voice);
  assert.ok(Math.abs(D.fillStep(0, 1) - D.FILL_RISE) < 1e-12, "rising");
  assert.ok(Math.abs(D.fillStep(1, 0) - (1 - D.FILL_FALL)) < 1e-12, "falling");
  assert.equal(D.fillStep(0.5, 0.5), 0.5);
  // a piece's root mean square in decibels from full scale, QUIET_DB at 0 and LOUD_DB at 1
  const rms = (db: number) => Math.pow(10, db / 20);
  assert.equal(D.loudness(0), 0);
  assert.equal(D.loudness(NaN), 0);
  assert.equal(D.loudness(rms(D.QUIET_DB - 10)), 0, "a quiet room");
  assert.ok(Math.abs(D.loudness(rms((D.QUIET_DB + D.LOUD_DB) / 2)) - 0.5) < 1e-9);
  assert.equal(D.loudness(rms(D.LOUD_DB)), 1);
  assert.equal(D.loudness(1), 1);
  // ordinary speech, about 26 dB under full scale over a piece, comes near the top
  assert.ok(D.loudness(rms(-26)) > 0.8);
});

test("while a reply box listens its record button's red follows the audio speech to text already takes, frame by frame, and settles to the base with none", async () => {
  const LOUD = 2 * Math.pow(10, D.LOUD_DB / 20), HALF = Math.pow(10, (D.QUIET_DB + D.LOUD_DB) / 40);
  // a piece the worklet hands the page, 100 ms of a square wave whose root mean square is loud
  const piece = (page: any, loud: number) => {
    const data = new Float32Array(4800);
    for (let i = 0; i < data.length; i++) data[i] = i % 2 ? -loud : loud;
    for (const node of page.audio.nodes) if (node.port.onmessage) node.port.onmessage({ data });
  };
  for (const platform of ["mac", "phone"]) {
    const page = await listeningPage({ platform, frames: true, reduced: false });
    const fill = () => Number(page.clip.style.props["--fill"]);
    assert.ok(page.clip.classList.contains("rec"), platform);
    assert.equal(page.clip.style.props["--fill"], D.fillLevel(0).toFixed(3), platform + ": it comes in at the base");
    assert.equal(page.win.painting(), 1, platform + ": and is painted each frame");
    // a loud piece: each frame the voice rises its share of the way to it
    piece(page, LOUD);
    let voice = 0;
    for (let i = 0; i < 85; i++) {
      assert.equal(page.win.paint(), 1);
      voice = D.fillStep(voice, 1);
      assert.equal(page.clip.style.props["--fill"], D.fillLevel(voice).toFixed(3), platform + ": frame " + i);
    }
    assert.ok(fill() > 0.99, platform + ": a loud voice fills it: " + fill());
    // a piece half way up the scale, and the voice falls its share of the way to it each frame
    piece(page, HALF);
    page.win.paint();
    assert.ok(Math.abs(fill() - D.fillLevel(D.fillStep(voice, 0.5))) < 0.002, platform + ": " + fill());
    for (let i = 0; i < 80; i++) page.win.paint();
    assert.ok(Math.abs(fill() - D.fillLevel(0.5)) < 0.005, platform + ": half: " + fill());
    // silent pieces, and the red goes down to the base
    piece(page, 0);
    for (let i = 0; i < 80; i++) page.win.paint();
    assert.ok(fill() - D.FILL_BASE < 0.005, platform + ": silence: " + fill());
    // loud again, then no piece at all for HEARD_MS: no voice, and the red settles to the base
    piece(page, LOUD);
    for (let i = 0; i < 40; i++) page.win.paint();
    assert.ok(fill() > 0.95);
    page.clock.advance(D.HEARD_MS);
    await settle();
    for (let i = 0; i < 80; i++) page.win.paint();
    assert.ok(fill() - D.FILL_BASE < 0.005, platform + ": no audio: " + fill());
    // the listening ends: the frames stop, and the red it had fades out with it
    piece(page, LOUD);
    page.win.paint();
    const last = page.clip.style.props["--fill"];
    page.keyup(key(" "));
    await settle();
    assert.ok(!page.clip.classList.contains("rec"));
    assert.equal(page.win.painting(), 0, platform + ": no frames once the microphone is closed");
    assert.equal(page.clip.style.props["--fill"], last);
    // the next listening starts again at the base
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.ok(page.clip.classList.contains("rec"));
    assert.equal(page.clip.style.props["--fill"], D.fillLevel(0).toFixed(3));
    assert.equal(page.win.painting(), 1);
    page.keyup(key(" "));
    await settle();
    // the audio is the one microphone and worklet speech to text opens, and nothing goes
    // anywhere but the board's speech routes it already posts to
    assert.equal(page.audio.opened, 2, platform + ": one microphone a listening");
    assert.equal(page.audio.nodes.length, 2, platform + ": and one worklet");
    assert.ok(page.board.urls().every((u: string) => /^\/speech\/(start|audio|end|hold)\?/.test(u)), platform + ": " + page.board.urls().join(" "));
  }
  // with reduced motion the red stands still, half way up, and no frame paints it
  const still = await listeningPage({ frames: true, reduced: true });
  assert.ok(still.clip.classList.contains("rec"));
  assert.equal(still.clip.style.props["--fill"], D.FILL_STILL.toFixed(3));
  assert.equal(still.win.painting(), 0);
  piece(still, LOUD);
  assert.equal(still.win.paint(), 0);
  assert.equal(still.clip.style.props["--fill"], D.FILL_STILL.toFixed(3));
  // and a page with no frames to paint on keeps its record button as it was
  const plain = await listeningPage();
  assert.ok(plain.clip.classList.contains("rec"));
  assert.equal(plain.clip.style.props["--fill"], D.fillLevel(0).toFixed(3));
});

// The audio thread's half (dictation-worklet.js) on a stand-in of the audio thread, at
// the rate the microphone runs at. Its port hands each piece to the page as the
// browser does, by moving the piece's memory to the page, which leaves the worklet's
// own copy of it empty.
// What it says of itself (a plain object, {calls, bare}, never transferred) is kept apart in status,
// with how many arguments each came with (said), so the pieces are only the microphone's audio.
function worklet(rate: number) {
  const pieces: Float32Array[] = [];
  const status: { calls: number; bare: number }[] = [], said: number[] = [];
  class Processor {
    port = {
      onmessage: null,
      postMessage(piece: Float32Array | { calls: number; bare: number }, transfer?: Transferable[]) {
        if (!(piece instanceof Float32Array)) {
          status.push(structuredClone(piece));
          said.push(arguments.length);
          if (status.length > 1000) throw new Error(rate + " Hz: the worklet says what it is without end, " + status.length + " so far");
          return;
        }
        pieces.push(structuredClone(piece, { transfer }));
        if (pieces.length > 1000) throw new Error(rate + " Hz: the worklet posts piece after piece without end, " + pieces.length + " so far");
      },
    };
  }
  let Capture: any = null;
  vm.runInNewContext(WORKLET, {
    AudioWorkletProcessor: Processor, sampleRate: rate, Float32Array, Math,
    registerProcessor: (name: string, made: any) => { Capture = made; },
  });
  return { capture: new Capture(), pieces, status, said };
}

test("the audio thread hands the page every 100 ms of the microphone, not only the first", () => {
  for (const rate of [48000, 44100, 24000, 16000]) {
    const { capture, pieces } = worklet(rate);
    // one second of audio, in the audio thread's quanta of 128 samples
    const input = tone(440, rate, 1);
    for (let at = 0; at < input.length; at += 128) assert.equal(capture.process([[input.slice(at, at + 128)]]), true);
    const size = Math.round(rate / 10);
    assert.equal(pieces.length, Math.floor(input.length / size), rate + " Hz: a piece every 100 ms");
    for (const piece of pieces) assert.equal(piece.length, size, rate + " Hz: every piece is 100 ms long");
    // the pieces join with nothing lost or doubled
    const joined = Float32Array.from(pieces.flatMap(p => Array.from(p)));
    assert.deepEqual(joined, input.subarray(0, joined.length), rate + " Hz: the pieces are the microphone's audio in order");
    // and through the page's half, a second of the microphone is a second for the board,
    // 32000 bytes, not the 3200 of the first piece alone
    const shrink = D.resampler(rate);
    const bytes = pieces.reduce((sum, piece) => sum + D.toPcm16(shrink(piece)).byteLength, 0);
    assert.ok(bytes >= 2 * (D.RATE - Math.ceil(D.RATE / rate)) && bytes <= 2 * D.RATE, rate + " Hz: " + bytes + " bytes for the board");
  }
  // a stop from the page ends it
  const { capture } = worklet(48000);
  capture.port.onmessage();
  assert.equal(capture.process([[new Float32Array(128)]]), false);
});

// ---- Settings, Editor: the Speech to text item -------------------------------------------

function settingsParts() {
  const control = () => {
    const kept: Record<string, any[]> = {};
    return { value: "", hidden: false, disabled: false, textContent: "",
      addEventListener(type: string, fn: any) { (kept[type] ||= []).push(fn); },
      fire(type: string, event: any = {}) { for (const fn of kept[type] || []) fn({ preventDefault() {}, ...event }); } };
  };
  return { input: control(), add: control(), remove: control(), note: control() };
}

test("the Settings item says to open the app when a key cannot be added or removed with no app, and keeps what it showed", async () => {
  let kept = false, refused = false, verdict: any = null;
  const parts = settingsParts();
  const item = D.settings(parts as any, {
    fetch: async (url: string, init?: any) => {
      if (url === "/speech") return { ok: true, json: async () => ({ provider: "cartesia",
        providers: [{ value: "cartesia", title: "Cartesia", key: kept, refused }] }) } as any;
      const body = JSON.parse(init.body);
      if (verdict.status === 200 && body.key !== null) kept = true;
      return { ok: verdict.status === 200, status: verdict.status, json: async () => verdict.data } as any;
    },
  });
  await item.read();
  verdict = { status: 409, data: { kind: "no-app" } };
  parts.input.value = "a-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Open Facilitator on your Mac to add a key.");
  assert.equal(parts.input.value, "", "the key is never left on the page");
  assert.equal(parts.input.hidden, false, "the field stays, to try again once the app is open");
  assert.equal(parts.remove.hidden, true);
  // the app is back: the same key goes in, and a removal with the app away says so and still shows the key as kept
  verdict = { status: 200, data: { ok: true } };
  parts.input.value = "a-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Key added");
  verdict = { status: 409, data: { kind: "no-app" } };
  parts.remove.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Open Facilitator on your Mac to remove the key.");
  assert.equal(parts.remove.hidden, false);
  assert.equal(parts.input.hidden, true);
  assert.equal(parts.remove.disabled, false);
});

test("Remove asks first when the page has a question box: nothing is sent until its Remove is chosen", async () => {
  let kept = true;
  const sent: string[] = [];
  const parts: any = settingsParts();
  const asked: [string, string][] = [];
  let answer: (ok: boolean) => void = () => {};
  parts.ask = (question: string, yes: string) => { asked.push([question, yes]); return new Promise<boolean>(resolve => { answer = resolve; }); };
  const item = D.settings(parts, {
    fetch: async (url: string, init?: any) => {
      if (url === "/speech") return { ok: true, json: async () => ({ provider: "cartesia", providers: [{ value: "cartesia", title: "Cartesia", key: kept }] }) } as any;
      sent.push(url + " " + init.body);
      if (JSON.parse(init.body).key === null) kept = false;
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as any;
    },
  });
  await item.read();
  assert.equal(parts.remove.hidden, false);
  // one press asks, and the key stays
  parts.remove.fire("click");
  await settle();
  assert.deepEqual(asked, [["Remove your saved key?", "Remove"]]);
  assert.deepEqual([...sent], [], "the key went before the question was answered");
  assert.equal(parts.remove.disabled, true, "a second press while the question is up");
  parts.remove.fire("click");
  assert.equal(asked.length, 1, "a second question stacked on the first");
  // Cancel or Escape: nothing sent, the button back
  answer(false);
  await settle();
  assert.deepEqual([...sent], []);
  assert.equal(parts.remove.disabled, false);
  assert.equal(parts.remove.hidden, false);
  // the question again, and Remove: now the key goes
  parts.remove.fire("click");
  await settle();
  assert.equal(asked.length, 2);
  answer(true);
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(sent[0].split(" ").slice(1).join(" ")).key, null);
  assert.equal(parts.remove.hidden, true);
});

test("the Settings item checks a key with the board, never shows it back, and says what the board said", async () => {
  let kept = false, refused = false, verdict: any = null;
  const asked: any[] = [];
  const parts = settingsParts();
  const item = D.settings(parts as any, {
    fetch: async (url: string, init?: any) => {
      asked.push({ url, body: init && init.body });
      if (url === "/speech") return { ok: true, json: async () => ({ provider: "cartesia",
        providers: [{ value: "cartesia", title: "Cartesia", key: kept, refused }] }) } as any;
      const body = JSON.parse(init.body);
      if (body.key === null) { kept = false; return { ok: true, json: async () => ({ ok: true }) } as any; }
      if (verdict.status === 200) { kept = true; refused = false; }
      return { ok: verdict.status === 200, status: verdict.status, json: async () => verdict.data } as any;
    },
  });
  await item.read();
  assert.equal(parts.input.hidden, false);
  assert.equal(parts.add.hidden, false);
  assert.equal(parts.remove.hidden, true);
  assert.equal(parts.note.textContent, "");
  // refused, and then not reached
  verdict = { status: 422, data: { kind: "refused" } };
  parts.input.value = "  wrong-key  ";
  parts.add.fire("click");
  assert.equal(parts.note.textContent, "Checking the key...");
  assert.equal(parts.add.disabled, true);
  await settle();
  const sent = JSON.parse(asked.filter(a => a.url === "/speech/key").at(-1).body);
  assert.deepEqual(sent, { provider: "cartesia", key: "wrong-key" });
  assert.equal(parts.note.textContent, "Cartesia did not accept this key.");
  assert.equal(parts.input.value, "", "the key is never left on the page");
  assert.equal(parts.add.disabled, false);
  verdict = { status: 502, data: { kind: "unreachable" } };
  parts.input.value = "a-key";
  parts.input.fire("keydown", { key: "Enter" });
  await settle();
  assert.equal(parts.note.textContent, "Could not reach Cartesia to check the key. Try again.");
  // accepted: the item says it is added and offers to take it away
  verdict = { status: 200, data: { ok: true } };
  parts.input.value = "good-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Key added");
  assert.equal(parts.input.hidden, true);
  assert.equal(parts.add.hidden, true);
  assert.equal(parts.remove.hidden, false);
  assert.equal(parts.input.value, "");
  // a key Cartesia takes on an account with no credit left is kept, and said so
  parts.remove.fire("click");
  await settle();
  verdict = { status: 200, data: { ok: true, kind: "no-credit" } };
  parts.input.value = "spent-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Key added, but your Cartesia credits have run out.");
  assert.equal(parts.remove.hidden, false);
  // a check that failed for another reason keeps the line it had
  parts.remove.fire("click");
  await settle();
  verdict = { status: 502, data: { kind: "failed" } };
  parts.input.value = "a-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Could not reach Cartesia to check the key. Try again.");
  verdict = { status: 200, data: { ok: true } };
  parts.input.value = "good-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Key added");
  // refused by the provider since: said so, with a way to add a new one
  refused = true;
  await item.read();
  assert.equal(parts.note.textContent, "Cartesia no longer accepts this key. Add a new one.");
  assert.equal(parts.input.hidden, false);
  assert.equal(parts.remove.hidden, false);
  // removed
  parts.remove.fire("click");
  await settle();
  assert.equal(JSON.parse(asked.filter(a => a.url === "/speech/key").at(-1).body).key, null);
  assert.equal(parts.remove.hidden, true);
  assert.equal(parts.note.textContent, "");
});

// the same item with its choice of provider and the help line, as the pages lay it out: the
// choice's own list is settingsPick's, so here it is a stand-in that records what it was shown
function pickingParts(helpText: string) {
  const parts: any = settingsParts();
  parts.input.placeholder = "Cartesia API key";
  parts.help = { textContent: helpText };
  const shown: any[] = [];
  let choose: any = null;
  parts.pick = (fn: any) => { choose = fn; return { show: (entries: any, value: any) => shown.push([entries, value]), close() {} }; };
  // the choice of the provider's model under it, the same stand-in, and its row
  const shownModels: any[] = [];
  let chooseModel: any = null;
  parts.pickModel = (fn: any) => { chooseModel = fn; return { show: (entries: any, value: any) => shownModels.push([entries, value]), close() {} }; };
  parts.modelRow = { hidden: false };
  return { parts, shown, choose: (value: string) => choose(value), shownModels, chooseModel: (value: string) => chooseModel(value) };
}

test("the Settings item chooses the provider, keeps each provider's key apart and shows each its own words", async () => {
  const MAC = "Hold Space or the paperclip to talk. Audio goes from your Mac to Cartesia.";
  const kept: Record<string, boolean> = { cartesia: true, assemblyai: false };
  let using = "cartesia", verdict: any = { status: 200, data: { ok: true } };
  const asked: any[] = [];
  let changed = 0;
  const { parts, shown, choose } = pickingParts(MAC);
  const item = D.settings(parts, {
    changed: () => { changed++; },
    fetch: async (url: string, init?: any) => {
      asked.push({ url, body: init && init.body && JSON.parse(init.body) });
      if (url === "/speech") {
        return { ok: true, json: async () => ({ provider: using, providers: [
          { value: "cartesia", title: "Cartesia", key: kept.cartesia, refused: false },
          { value: "assemblyai", title: "AssemblyAI", key: kept.assemblyai, refused: false }] }) } as any;
      }
      const body = JSON.parse(init.body);
      if (url === "/speech/provider") { using = body.provider; return { ok: true, status: 200, json: async () => ({ ok: true }) } as any; }
      if (verdict.status === 200 && body.key !== null) { kept[body.provider] = true; using = body.provider; }
      if (body.key === null) kept[body.provider] = false;
      return { ok: verdict.status === 200, status: verdict.status, json: async () => verdict.data } as any;
    },
  });
  const posts = () => asked.filter(a => a.url !== "/speech").map(a => a.url + " " + JSON.stringify(a.body));
  // Cartesia kept and in use: the choice lists both and shows Cartesia, with the page's own words
  await item.read();
  assert.deepEqual(shown.at(-1), [[{ value: "cartesia", name: "Cartesia" }, { value: "assemblyai", name: "AssemblyAI" }], "cartesia"]);
  assert.equal(parts.help.textContent, MAC);
  assert.equal(parts.input.placeholder, "Cartesia API key");
  assert.equal(parts.remove.hidden, false);
  // AssemblyAI chosen with no key kept: nothing is posted, its field and its words are shown
  choose("assemblyai");
  assert.deepEqual(posts(), []);
  assert.equal(parts.input.hidden, false);
  assert.equal(parts.add.hidden, false);
  assert.equal(parts.remove.hidden, true);
  assert.equal(parts.input.placeholder, "AssemblyAI API key");
  assert.equal(parts.help.textContent, MAC.replace("Cartesia.", "AssemblyAI."));
  assert.equal(parts.note.textContent, "");
  // its key is refused, and not reached, in AssemblyAI's words
  verdict = { status: 422, data: { kind: "refused" } };
  parts.input.value = "wrong-key";
  parts.add.fire("click");
  await settle();
  assert.deepEqual(posts(), ['/speech/key {"provider":"assemblyai","key":"wrong-key"}']);
  assert.equal(parts.note.textContent, "AssemblyAI did not accept this key.");
  verdict = { status: 502, data: { kind: "unreachable" } };
  parts.input.value = "a-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Could not reach AssemblyAI to check the key. Try again.");
  assert.equal(kept.cartesia, true, "Cartesia's key is untouched");
  // taken, with no credit left
  verdict = { status: 200, data: { ok: true, kind: "no-credit" } };
  parts.input.value = "spent-key";
  parts.add.fire("click");
  await settle();
  assert.equal(parts.note.textContent, "Key added, but your AssemblyAI credits have run out.");
  assert.equal(changed, 1, "the board's reading is asked for");
  // taken: it is the provider in use and the choice shows it, and Cartesia's key is still kept
  assert.deepEqual(shown.at(-1)![1], "assemblyai");
  assert.equal(parts.remove.hidden, false);
  assert.equal(kept.cartesia, true);
  assert.equal(parts.help.textContent, MAC.replace("Cartesia.", "AssemblyAI."));
  // Cartesia chosen again, its key being kept: the board is told, and the reading asked for
  asked.length = 0;
  choose("cartesia");
  await settle();
  assert.deepEqual(posts(), ['/speech/provider {"provider":"cartesia"}']);
  assert.equal(changed, 2);
  assert.deepEqual(shown.at(-1)![1], "cartesia");
  assert.equal(parts.help.textContent, MAC);
  assert.equal(parts.input.placeholder, "Cartesia API key");
  // taking AssemblyAI's key away leaves Cartesia's
  choose("assemblyai");
  await settle();
  parts.remove.fire("click");
  await settle();
  assert.deepEqual(asked.filter(a => a.url === "/speech/key").at(-1).body, { provider: "assemblyai", key: null });
  assert.equal(kept.cartesia, true);
  assert.equal(kept.assemblyai, false);
});

// the choice of model under the provider's: each provider's own list, whatever the board answers
const MODEL_LISTS: Record<string, { value: string; name: string }[]> = {
  cartesia: [{ value: "ink-2", name: "Ink 2" }, { value: "ink-preview", name: "Ink Preview" }],
  assemblyai: [{ value: "universal-3-6-pro", name: "Universal-3.6 Pro Realtime" },
    { value: "assemblyai-stt-3-7-realtime-agent", name: "AssemblyAI-STT-3.7-Realtime-Agent" },
    { value: "assemblyai-stt-3-7-realtime", name: "AssemblyAI-STT-3.7-Realtime" }],
};

function modelBoard(options: { models?: boolean } = {}) {
  const board = {
    using: "cartesia", picked: { cartesia: "ink-2", assemblyai: "universal-3-6-pro" } as Record<string, string>,
    kept: { cartesia: true, assemblyai: false } as Record<string, boolean>,
    refuse: false, down: false, reads: 0, asked: [] as { url: string; body: any }[],
  };
  const fetch = async (url: string, init?: any) => {
    board.asked.push({ url, body: init && init.body && JSON.parse(init.body) });
    if (url === "/speech") {
      board.reads++;
      return { ok: true, json: async () => ({ provider: board.using, providers: ["cartesia", "assemblyai"].map(value => ({
        value, title: value === "cartesia" ? "Cartesia" : "AssemblyAI", key: board.kept[value], refused: false,
        ...(options.models === false ? {} : { model: board.picked[value], models: MODEL_LISTS[value] }) })) }) } as any;
    }
    const body = JSON.parse(init.body);
    if (board.down) throw new Error("offline");
    if (url === "/speech/model" && !board.refuse) board.picked[body.provider] = body.model;
    if (url === "/speech/provider") board.using = body.provider;
    return { ok: !board.refuse, status: board.refuse ? 400 : 200, json: async () => ({ ok: !board.refuse }) } as any;
  };
  const posts = () => board.asked.filter(a => a.url !== "/speech").map(a => a.url + " " + JSON.stringify(a.body));
  return { board, fetch, posts };
}

test("the Settings item lists the model choice from the board's own list for the provider shown, and the list changes with the provider", async () => {
  const { board, fetch, posts } = modelBoard();
  const { parts, shown, choose, shownModels } = pickingParts("Hold Space or the paperclip to talk. Audio goes from your Mac to Cartesia.");
  const item = D.settings(parts, { fetch });
  await item.read();
  // Cartesia in use: its two models, the first picked, and the row there
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"]);
  assert.equal(parts.modelRow.hidden, false);
  // AssemblyAI chosen in the provider's choice, with no key kept: its three, the first picked, and nothing posted
  choose("assemblyai");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.assemblyai, "universal-3-6-pro"]);
  assert.deepEqual(posts(), []);
  // and back (Cartesia has its key kept, so the board is told and read)
  choose("cartesia");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"]);
  await settle();
  // a board that picked another model for the provider shows that one
  board.picked.assemblyai = "assemblyai-stt-3-7-realtime";
  await item.read();
  choose("assemblyai");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.assemblyai, "assemblyai-stt-3-7-realtime"]);
});

test("a model chosen is sent to the board for the provider shown, with or without a key, and each provider's pick is kept apart on the page", async () => {
  const { board, fetch, posts } = modelBoard();
  const { parts, shownModels, choose, chooseModel } = pickingParts("");
  const item = D.settings(parts, { fetch });
  await item.read();
  const reads = board.reads;
  // AssemblyAI shown with no key kept: the pick is posted and kept all the same, and the board is not read again
  choose("assemblyai");
  chooseModel("assemblyai-stt-3-7-realtime-agent");
  await settle();
  assert.deepEqual(posts(), ['/speech/model {"provider":"assemblyai","model":"assemblyai-stt-3-7-realtime-agent"}']);
  assert.equal(board.picked.assemblyai, "assemblyai-stt-3-7-realtime-agent");
  assert.equal(board.reads, reads, "a pick is not followed by a read, which would put back the provider in use over the one shown");
  // Cartesia's pick is its own, and AssemblyAI's is still the one chosen when it is shown again
  choose("cartesia");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"]);
  chooseModel("ink-preview");
  await settle();
  assert.equal(posts().at(-1), '/speech/model {"provider":"cartesia","model":"ink-preview"}');
  assert.deepEqual(board.picked, { cartesia: "ink-preview", assemblyai: "assemblyai-stt-3-7-realtime-agent" });
  choose("assemblyai");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.assemblyai, "assemblyai-stt-3-7-realtime-agent"]);
  choose("cartesia");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-preview"]);
  await settle();
  // read again, the board's own pick is what is shown
  await item.read();
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-preview"]);
});

test("a model the board does not take, or that it cannot be asked about, is put back", async () => {
  const { board, fetch } = modelBoard();
  const { parts, shownModels, chooseModel } = pickingParts("");
  const item = D.settings(parts, { fetch });
  await item.read();
  board.refuse = true;
  chooseModel("ink-preview");
  await settle();
  assert.equal(board.picked.cartesia, "ink-2");
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"], "the choice shows the model the board kept");
  board.refuse = false;
  board.down = true;
  chooseModel("ink-preview");
  await settle();
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"], "and the same when the board could not be reached");
  board.down = false;
  chooseModel("ink-preview");
  await settle();
  assert.equal(board.picked.cartesia, "ink-preview");
  await item.read();
  assert.deepEqual(shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-preview"]);
});

test("a board that lists no models for the provider shown has the model row put away, and shows it again when it does", async () => {
  const old = modelBoard({ models: false });
  const { parts, shownModels } = pickingParts("");
  const item = D.settings(parts, { fetch: old.fetch });
  await item.read();
  assert.equal(parts.modelRow.hidden, true);
  assert.deepEqual(shownModels.at(-1)![0], []);
  // a board that lists them (the page on a newer board) shows the row
  const current = modelBoard();
  const again = pickingParts("");
  await D.settings(again.parts, { fetch: current.fetch }).read();
  assert.equal(again.parts.modelRow.hidden, false);
  assert.deepEqual(again.shownModels.at(-1), [MODEL_LISTS.cartesia, "ink-2"]);
  // a page laid out with no model row at all (an older page) works as it did
  const bare = pickingParts("");
  delete bare.parts.pickModel;
  delete bare.parts.modelRow;
  await D.settings(bare.parts, { fetch: current.fetch }).read();
  assert.deepEqual(bare.shownModels, []);
});

test("the speech help line names the provider once, in the one word the swap changes, on each page", () => {
  const word = D.SETTINGS_WORDS.service, other = D.SETTINGS_WORDS["service-assemblyai"];
  assert.deepEqual([word, other], ["Cartesia", "AssemblyAI"]);
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const lines: [string, string][] = [
    ["Mac", /<small class="sethelp">(Hold Space[^<]*)<\/small>/.exec(mac)![1]],
    ["phone", /<small class="sethelp">(Hold a reply box to talk[^<]*)<\/small>/.exec(phone)![1]],
  ];
  for (const [name, line] of lines) {
    assert.equal(line.split(word).length, 2, name + ": the line does not name " + word + " exactly once");
    assert.equal(line.replace(word, other).split(other).length, 2, name + ": the swap does not leave " + other + " once");
    assert.ok(line.endsWith(word + "."), name + ": the provider is not the end of the line");
  }
  // the Mac says where the voice leaves from, the phone where it goes through
  assert.match(lines[0][1], /Audio goes from your Mac to /);
  assert.match(lines[1][1], /Audio goes through your Mac to /);
  // the old sentence is gone from the words the item swaps
  assert.equal(D.SETTINGS_WORDS.sentTo, undefined);
});

// ---- the pages ------------------------------------------------------------------------

test("both pages arm the holds from the board's reading alone, and lay out the same Settings item", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.match(mac, /dictation\.setOn\(!!state\.speech\)/);
  assert.match(phone, /phoneDictation\.setOn\(!!data\.speech\)/);
  // the help under the item's name: the phone's names its own hold
  const help = new Map([
    [mac, "Hold Space or the paperclip to talk. Audio goes from your Mac to Cartesia."],
    [phone, "Hold a reply box to talk. Audio goes through your Mac to Cartesia."],
  ]);
  for (const page of [mac, phone]) {
    assert.equal((page.match(/\.setOn\(/g) || []).length, 1, "nothing else turns them on");
    assert.match(page, /<script src="\/compose-format\.js"><\/script>\n<script src="\/dictation\.js"><\/script>/);
    const item = page.slice(page.indexOf('<div class="setrow setspeech">'), page.indexOf('id="setspeechremove"'));
    assert.match(item, /<span>Speech to text<\/span>/);
    assert.ok(item.includes('<small class="sethelp">' + help.get(page) + "</small>"));
    assert.match(item, /placeholder="Cartesia API key"/);
    // the key is hidden as it is typed, and kept from the password managers
    assert.match(item, /<input type="password" id="setspeechkey" [^>]*autocomplete="off"[^>]*data-1p-ignore/);
    assert.match(item, />Add Key<\/button>/);
    assert.match(page, /id="setspeechremove" class="sp-btn" hidden>Remove<\/button>/);
    // the item sits in the Editor section
    const editor = page.indexOf('data-section="editor"'), agents = page.indexOf('data-section="agents"');
    assert.ok(editor < page.indexOf("setspeech") && page.indexOf("setspeech") < agents);
  }
  // the phone view the Mac frames may use the microphone, as the phone does
  assert.match(fs.readFileSync(path.join(ROOT, "mac-phone-view.js"), "utf8"), /"clipboard-read; clipboard-write; microphone"/);
});

test("both pages lay the choice of provider above the key's field and hand the reading's provider to the lines", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  for (const [name, page, watch] of [["mac", mac, /dictation\.use\(state\.speech \? state\.speech\.provider : ""\);\n\s*dictation\.setOn\(!!state\.speech\);/],
      ["phone", phone, /phoneDictation\.use\(data\.speech \? data\.speech\.provider : ""\);\n\s*phoneDictation\.setOn\(!!data\.speech\);/]] as const) {
    assert.match(page, watch, name + ": the reading's provider goes to the lines before the holds are armed");
    const row = page.slice(page.indexOf('<div class="setrow setpickrow">\n', page.indexOf('id="setcurses"')), page.indexOf('<div class="setrow setspeech">'));
    assert.match(row, /<span>Speech service<\/span>/, name);
    assert.match(row, /<button type="button" id="setspeechprov" class="setfield setpick" aria-labelledby="setspeechprovlabel setspeechprovname"><\/button>/, name);
    // it is in the Editor section, directly above the Speech to text item, which is as it was
    const editor = page.indexOf('data-section="editor"'), agents = page.indexOf('data-section="agents"');
    assert.ok(editor < page.indexOf('id="setspeechprov"') && page.indexOf('id="setspeechprov"') < page.indexOf('<div class="setrow setspeech">') && page.indexOf('<div class="setrow setspeech">') < agents, name);
    // the script hands Dictation.settings the item's help line and builds the choice with settingsPick
    assert.match(page, /help: document\.querySelector\("\.setspeech \.sethelp"\),\s*pick: choose => settingsPick\(document\.getElementById\("setspeechprov"\), \{ choose \}\),/, name);
  }
});

test("both pages lay the choice of model directly under the choice of provider, made the same way, and the board's hidden row stays away", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
  for (const [name, page] of [["mac", mac], ["phone", phone]] as const) {
    const service = page.indexOf('<div class="setrow setpickrow">\n', page.indexOf('id="setcurses"'));
    const model = page.indexOf('<div class="setrow setpickrow" id="setspeechmodelrow">');
    const key = page.indexOf('<div class="setrow setspeech">');
    assert.ok(service > 0 && service < model && model < key, name + ": the model row is between the service row and the key's");
    // nothing sits between the two rows
    assert.match(page.slice(service, model), /^<div class="setrow setpickrow">\n\s*<div class="setlabel" id="setspeechprovlabel"><span>Speech service<\/span><\/div>\n\s*<button [^>]*><\/button>\n\s*<\/div>\n\s*$/, name);
    const row = page.slice(model, key);
    assert.match(row, /^<div class="setrow setpickrow" id="setspeechmodelrow">\n\s*<div class="setlabel" id="setspeechmodellabel"><span>Speech model<\/span><\/div>\n\s*<button type="button" id="setspeechmodel" class="setfield setpick" aria-labelledby="setspeechmodellabel setspeechmodelname"><\/button>\n\s*<\/div>\n\s*$/, name);
    // the same classes as the service's row and button, so the two are the same size, alignment and style
    const classes = (html: string) => [...html.matchAll(/class="([^"]+)"/g)].map(m => m[1]).filter(c => /^set(row|field)/.test(c));
    assert.deepEqual(classes(row), classes(page.slice(service, model)), name + ": the classes are the service row's");
    // the editor section holds both
    const editor = page.indexOf('data-section="editor"'), agents = page.indexOf('data-section="agents"');
    assert.ok(editor < model && model < agents, name);
    // the script builds it with settingsPick, as the service's, and hands its row to Dictation.settings
    assert.match(page, /pick: choose => settingsPick\(document\.getElementById\("setspeechprov"\), \{ choose \}\),\s*pickModel: choose => settingsPick\(document\.getElementById\("setspeechmodel"\), \{ choose \}\),\s*modelRow: document\.getElementById\("setspeechmodelrow"\),/, name);
    // no model is named on a page: the list is the board's
    for (const word of ["ink-2", "ink-preview", "universal-3-6-pro", "stt-3-7-realtime"]) assert.ok(!page.includes(word), name + ": " + word);
  }
  assert.ok(css.includes(".sp-page .sp-box > .setrow.setpickrow[hidden]{display:none}"), "a row put away stays away");
  // the models' names are long (up to 33 characters): the words keep room beside a field, and a name wraps inside
  // its field, in the wide layout and in the narrow one, where a name cut short would lose the word that tells
  // AssemblyAI-STT-3.7-Realtime-Agent from AssemblyAI-STT-3.7-Realtime
  // the words keep 140px, and give the field the 182px its longest name needs on two lines (with the 20px gap, 202px)
  // when the box has less than 342px, which the Mac's page has in a window of 1143 to 1260px
  assert.ok(css.includes(".sp-page:not([data-narrow]) .sp-box:has(> .setpickrow){display:grid;\n  grid-template-columns:minmax(min(140px, 100% - 202px), 1fr) auto; column-gap:20px}"), "the words keep their room, until the field needs it");
  assert.ok(css.includes(".setpickname{grid-area:1 / 1; visibility:hidden; white-space:normal; overflow-wrap:break-word}"), "a long name wraps");
  assert.ok(css.includes(".setpicknames{display:grid; align-items:center}"), "and stands in the middle of its field");
});

test("the record button is the paperclip faded out and the microphone faded in at its place, on both pages, and nothing else moves", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  // Phosphor's microphone-fill, its path as the set publishes it
  const PHOSPHOR = "M80,128V64a48,48,0,0,1,96,0v64a48,48,0,0,1-96,0Zm128,0a8,8,0,0,0-16,0,64,64,0,0,1-128,0," +
    "8,8,0,0,0-16,0,80.11,80.11,0,0,0,72,79.6V240a8,8,0,0,0,16,0V207.6A80.11,80.11,0,0,0,208,128Z";
  // the paperclip's own drawing in its 24 unit box, as the browser draws it at 1.9: 0.44 to
  // 22.95 down and 1.05 to 22.39 across. at the paperclip's 17 the microphone is as tall as
  // that drawing, its width from its own 160 by 232, and its middle where that drawing's is
  const tall = 17 * (22.95 - 0.44) / 24, wide = tall * 160 / 232;
  const down = 17 * ((0.44 + 22.95) / 2 - 12) / 24, across = 17 * ((1.05 + 22.39) / 2 - 12) / 24;
  const near = (got: string, want: number, what: string) =>
    assert.ok(Math.abs(Number(got) - want) < 0.01, what + ": " + got + ", not " + want.toFixed(3));
  for (const [name, page, at, size] of [
    ["mac", mac, "body.focus .box.sel .clipbtn", /width:([\d.]+)px; height:([\d.]+)px; margin:(-[\d.]+)px 0 0 (-[\d.]+)px;/],
    ["phone", phone, ".clipbtn",
      /width:calc\(([\d.]+) \* var\(--u\)\); height:calc\(([\d.]+) \* var\(--u\)\);\s*margin:calc\((-[\d.]+) \* var\(--u\)\) 0 0 calc\((-[\d.]+) \* var\(--u\)\);/],
  ] as const) {
    const rules = (sel: string) => {
      const found: string[] = [];
      for (let i = page.indexOf(sel); i >= 0; i = page.indexOf(sel, i + 1)) {
        const open = page.indexOf("{", i), close = page.indexOf("}", open);
        if (page.slice(i + sel.length, open).trim() === "") found.push(page.slice(open + 1, close));
      }
      return found.join(";");
    };
    const mic = rules(at + "::after"), on = rules(at + ".rec::after"), clipOn = rules(at + ":is(.rec, .coming) svg:not(.recring)");
    // one solid shape with no outline, cut to its own bounds, so the red runs from its lowest
    // point to its highest
    const shape = decodeURIComponent(/--micshape:url\("data:image\/svg\+xml,([^"]+)"\);/.exec(mic)![1]);
    assert.equal(shape, "<svg xmlns='http://www.w3.org/2000/svg' viewBox='48 16 160 232' preserveAspectRatio='none'>" +
      "<path d='" + PHOSPHOR + "'/></svg>", name + ": Phosphor's microphone, unchanged");
    assert.ok(mic.includes("-webkit-mask:var(--micshape) center / 100% 100% no-repeat; mask:var(--micshape) center / 100% 100% no-repeat;"),
      name + ": the shape is the whole box");
    // red from the foot up to --fill, with a hard edge, and black over it
    assert.ok(mic.includes("background:linear-gradient(to top, #ff3b30 calc(var(--fill, 0) * 100%), #000 0);"), name + ": red under black");
    assert.doesNotMatch(mic, /border|stroke|radius|transform|animation|#432BFF/i, name + ": it never moves and has no outline");
    const [, w, h, top, left] = size.exec(mic)!;
    near(h, tall, name + ": as tall as the paperclip's drawing");
    near(w, wide, name + ": as wide as its own shape makes it");
    near(top, -tall / 2 + down, name + ": its middle where the paperclip's is, down");
    near(left, -wide / 2 + across, name + ": and across");
    assert.match(mic, /position:absolute; left:50%; top:50%;/, name + ": over the button, taking no room");
    assert.match(mic, /opacity:0/, name + ": out of sight until it records");
    assert.match(mic, /pointer-events:none/, name + ": the press is the button's");
    assert.match(mic, /transition:opacity \.18s/, name + ": a short fade");
    assert.match(rules(at + " svg:not(.recring)"), /(^|;)transition:opacity \.18s var\(--gentle\)(;|$)/, name + ": the paperclip fades the same");
    assert.equal(on, "opacity:1", name);
    assert.equal(clipOn, "opacity:0", name);
    // with reduced motion the two swap at once
    assert.ok(page.includes("@media (prefers-reduced-motion: reduce){ " + at + " svg:not(.recring), " + at + "::after{transition:none} }"), name);
  }
  // the paperclip it stands in for is drawn at 17 on both pages
  assert.match(phone, /\.clipbtn svg\{width:calc\(17 \* var\(--u\)\); height:calc\(17 \* var\(--u\)\)\}/);
  for (const page of [mac, phone]) assert.match(page, /const CLIP_ICON = '<svg width="17" height="17" viewBox="0 0 24 24"/);
  // the red dot and the line microphone are gone, and the Mac's narrow window, which kept the
  // dot, has the phone's microphone with nothing of its own
  for (const page of [mac, phone]) {
    assert.doesNotMatch(page, /border-radius:50%; background:#ff3b30/);
    assert.doesNotMatch(page, /stroke='%23ff3b30'/);
    assert.doesNotMatch(page, /machost/);
  }
  // Phosphor is credited with its licence line
  const notices = fs.readFileSync(path.join(ROOT, "..", "THIRD-PARTY-NOTICES.md"), "utf8");
  assert.match(notices, /## Phosphor icons/);
  assert.ok(notices.includes("`assets/fill/microphone-fill.svg`") && notices.includes("`https://github.com/phosphor-icons/core`"));
  assert.match(notices, /Phosphor is distributed under the MIT License, whose text is given above, with\nthis copyright notice: Copyright \(c\) 2023 Phosphor Icons\./);
  // the phone's paperclip is no longer held: its long press rule is gone. the box keeps its menu
  // to itself only while the caret is not in it, and nothing in it can be picked only while a
  // finger holds it (holdBox), so a tap still puts the caret under the finger
  assert.doesNotMatch(phone, /body\.speechon \.clipbtn/);
  assert.ok(phone.includes("body.speechon .compose > textarea:not(.twin):not(:focus),\n" +
    "  body.speechon .compose > .cffield:not(:focus-within){-webkit-touch-callout:none}\n"));
  assert.ok(phone.includes("body.speechon .compose > textarea[readonly]:not(.twin),\n" +
    "  body.speechon .compose .cm-content[contenteditable=\"false\"]{-webkit-user-select:none; user-select:none}\n"));
});

// ---- a send waits for the last spoken words ----------------------------------------
// The order that went wrong: the reader let go of the hold with the last sentences still
// faint, and sent a second later. The send took only the black words and emptied the
// box; the last sentences then landed in the empty box and went as a second message.
// Now the box empties at the press, and the message waits for the last words and goes
// as one. The pages' own doSend runs here from the built pages, with the stand-ins of
// everything around it, on the real wiring of dictation.js and the real compose-format.js.

const PHONE_PAGE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const MAC_PAGE = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
// a top level function of a page, whole
const wholeFunction = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";

// a reply box as a browser keeps it: the plain field, with the caret and the value
// the compose-format.js calls read, and what a reader's typing does to it
async function plainBox(run: (box: any) => Promise<void>) {
  const saved = { document: (globalThis as any).document, Element: (globalThis as any).Element,
    boardSettings: (globalThis as any).boardSettings };
  class FakeElement {
    listeners: Record<string, ((event: Event) => void)[]> = {};
    addEventListener(type: string, fn: (event: Event) => void) { (this.listeners[type] ||= []).push(fn); }
    removeEventListener() {}
    dispatchEvent(event: Event) { for (const fn of this.listeners[event.type] || []) fn(event); return true; }
  }
  (globalThis as any).document = { activeElement: null };
  (globalThis as any).Element = FakeElement;
  (globalThis as any).boardSettings = { getItem: () => "0" };
  try {
    const el: any = Object.assign(new FakeElement(), { value: "", selectionStart: 0, selectionEnd: 0, spellcheck: false,
      getAttribute: () => null,
      setRangeText(text: string, from: number, to: number) {
        el.value = el.value.slice(0, from) + text + el.value.slice(to);
        el.selectionStart = el.selectionEnd = from + text.length;
      },
      // the reader types at the end of the words, the caret after what was typed
      type(text: string) { el.value += text; el.selectionStart = el.selectionEnd = el.value.length; } });
    await run(el);
  } finally {
    Object.assign(globalThis as any, saved);
  }
}

// the page's compose-format.js: the real one, except that the faint words are
// written down instead of drawn, and every phrase that lands in the box is too
function realCompose() {
  const fake = fakeCompose();
  return { ...fake, outgoing: CF.outgoing, dictated: CF.dictated, caretOf: CF.caretOf, withWords: CF.withWords,
    dictatedAt: CF.dictatedAt, dictatedFrom: CF.dictatedFrom, outgoingAt: CF.outgoingAt, wordsFrom: CF.wordsFrom,
    shownText: CF.shownText, insertWords: (ta: any, text: string, place?: any) => { fake.calls.push(["insert", text]); return CF.insertWords(ta, text, place); },
    placeOf: CF.placeOf };
}

// a reply box listening on a page of the real wiring: the board answers the audio with
// the faint words `faint`, and the end only when the test lets it. After the hold the
// board holds the last words back, as it does for up to 3 seconds
async function fadingPage(box: any, faint: string, platform = "phone") {
  const end = deferred();
  const compose = realCompose();
  const page = fakePage({ platform, compose, ta: box, reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: faint, n: 1 }] } };
    if (url.startsWith("/speech/end")) return end.promise;
    return undefined;
  } });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(compose.faint().at(-1), faint, "the words stand faint");
  return { page, compose, end, let: async () => { page.keyup(key(" ")); await settle(); } };
}

// where the reader has put a card, as the page shows it (flagShown, which reads a tap still
// travelling before the board has answered it): the sections a card can stand in
type Shelf = { place: string };
const SHELF_KIND: Record<string, string> = { done: "done", deferred: "park", docked: "dock" };
const shown = (shelf: Shelf) => (_id: string, kind: string) => SHELF_KIND[shelf.place] === kind;

// the phone's doSend, cut out of m.html, around stand-ins for the card and the drawing. The page's own
// operation store (mintOp, saveOps, loadOps) and sending loop (runOps, which stops at a held operation)
// run here; the one try at the board (tryOp) is a stand-in that writes down what it was asked to post.
// What the page does to the stand-ins is written down
const maybeFunction = (source: string, start: string) => (source.includes(start) ? wholeFunction(source, start) : "");
function phoneSender(box: any, page: any, compose: any, over: any = {}) {
  const log: string[] = [], posted: any[] = [], drawn: string[][] = [], stored = new Map<string, string>();
  const shelf: Shelf = over.shelf || { place: "doing" };
  let made = 0;
  const els: any = { b1: { ta: box, meta: { textContent: "" }, trayItems: over.files || [],
    tick: () => log.push("tick") }, b2: { ta: {}, meta: { textContent: "" }, trayItems: [], tick() {} } };
  const ctx: any = vm.createContext({
    els, ComposeFormat: compose, phoneDictation: page.wiring,
    // the card's line is a small notice (flagNote, card-logic.js); the fixture keeps the words on the card's entry
    flagNote: (id: string, text: string) => { els[id].meta.textContent = text; },
    tracePhone: () => null, endPhoneTrace() {},
    ensureCard: (id: string) => els[id] || null,
    traySendable: (el: any) => el.trayItems.some((it: any) => it.state === "done"),
    trayBusy: (el: any) => el.trayItems.some((it: any) => it.state === "up"),
    trayOwed: (el: any) => el.trayItems.some((it: any) => it.state === "up"),
    outboxAhead: () => false, outboxWhenClear: (_id: string, run: () => void) => run(),
    trayHoldSend: (id: string) => log.push("tray held " + id),
    trayTake: (el: any) => { log.push("tray taken"); el.trayItems = el.trayItems.filter((it: any) => it.state !== "done"); },
    composeTurn: () => log.push("next line"), composeBack() {}, draftClear: () => log.push("draft cleared"),
    boxDone: () => shelf.place === "done", flagShown: shown(shelf), sentCurseFree: () => null, sentRefsFor: () => null, sentCurseFrom: () => -1,
    captureSentView: () => () => false, holdListOrder() {}, sendHoldPress() {}, sendHoldDone() {},   // the card's grey while a send is out (send-grey-hold.test.cts)
    armSentMotion: () => ({ play: () => log.push("motion") }),
    // the bubbles as they stand in the card's panel after each drawing: the words of this card's operations
    drawSent: (_el: any, id: string, arrival?: boolean) => {
      log.push(arrival ? "drawn" : "redrawn");
      drawn.push(ctx.ops.filter((o: any) => o.box === id).map((o: any) => o.text));
    },
    hist: null, histExit() {}, note: (line: string) => log.push(line),
    // a send's record and the box's hand-back (phone-keyboard-stays.test.cts)
    sendNoted() {},
    laneOf: (op: any) => "send:" + op.box,
    isStandIn: () => false, createOf: () => undefined, standId: (op: string) => "p~" + op, standForget() {},   // no card here waits for the board to make it (new-card-instant.test.cts)
    ops: [], opWorkers: {}, OPS_KEY: "pendops", OPS_MAX: over.full ? 0 : 50,
    OP_STATES: new Set(["pending", "unsure", "failed"]), OP_GIVE_UP_MS: 15 * 60 * 1000,
    newOpId: () => "op" + ++made, drawOpState() {}, clearTimeout() {},
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } },
    tryOp: async (op: any) => {
      posted.push({ op: op.id, box: op.box, text: op.text, via: op.via, stay: op.stay, reopen: op.reopen });
      op.state = "done";
      return "done";
    },
  });
  vm.runInContext("let phoneEnterAgain = null;\n" + between(PHONE_PAGE, "const SEND_HELD =", "\n") + "\n" + wholeFunction(PHONE_PAGE, "function clearPhoneEnterAgain(") +
    wholeFunction(LOGIC, "function trayMessage(") + wholeFunction(LOGIC, "function wordsHeldTake(") +
    wholeFunction(LOGIC, "function wordsHeldMessage(") + wholeFunction(LOGIC, "function sectionShown(") +
    wholeFunction(LOGIC, "function sentPlaceOf(") + wholeFunction(LOGIC, "function sentFromQuery(") +
    wholeFunction(PHONE_PAGE, "function speechHeard(") + wholeFunction(PHONE_PAGE, "function saveOps(") +
    wholeFunction(PHONE_PAGE, "function loadOps(") + wholeFunction(PHONE_PAGE, "function mintOp(") +
    wholeFunction(PHONE_PAGE, "function stepPick(") +
    // the page's sending loop, called for the lane as the page does, and written down
    wholeFunction(PHONE_PAGE, "function runOps(").replace("function runOps(", "function loopOps(") +
    "function runOps(lane){ note('run ' + lane); loopOps(lane); }\n" +
    maybeFunction(PHONE_PAGE, "function fillHeldSend(") + wholeFunction(PHONE_PAGE, "function doSend("), ctx);
  return { get ops() { return [...ctx.ops] as any[]; }, posted, drawn, log, els, ctx, stored,
    // the page opened again: the operations are read back from the store, as loadOps does at its start
    reload: () => ctx.loadOps(),
    doSend: (id: string, opts?: any) => ctx.doSend(id, opts) as any };
}

// a listening let go of with nothing faint in the box and its last words still on their
// way: the box holds typed words only, so nothing dictated is in it at the press. The
// message is drawn dictated from the press all the same, since the words it waits for
// are dictated: drawn plain, its bubble took the microphone on when they came, in the
// air, and the first line's words slid over it
async function finishingPage(box: any, platform: string) {
  const end = deferred();
  const compose = realCompose();
  const page = fakePage({ platform, compose, ta: box, reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [] } };
    if (url.startsWith("/speech/end")) return end.promise;
    return undefined;
  } });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  page.keyup(key(" "));
  await settle();
  const to = { box: "b1", ta: box };
  assert.equal(page.wiring.heard(to), "", "nothing stands faint");
  assert.equal(page.wiring.pending(to), true, "the last words are still on their way");
  assert.equal(compose.dictated(box), false, "nothing dictated is in the box");
  return { page, compose, end };
}
test("a Space held into the reply box while a listening ends types nothing, and a quick tap types its one space", async () => {
  for (const platform of ["phone", "mac"]) {
    await plainBox(async box => {
      const { page, compose } = await finishingPage(box, platform);
      const was = compose.calls.filter((c: any) => c[0] === "untype").length;   // the first hold took its own back
      const untyped = () => compose.calls.filter((c: any) => c[0] === "untype").length - was;
      // held: the press types its space (the browser's doing), its repeats are kept, and past HOLD_MS the space is taken back
      const down = key(" ");
      page.keydown(down);
      assert.equal(down.prevented, false, platform + ": the press itself types as any press does");
      box.type(" ");
      page.clock.advance(100);
      for (let i = 0; i < 9; i++) {
        const again = key(" ", { repeat: true });
        page.keydown(again);
        assert.equal(again.prevented, true, platform + ": a held Space's repeat types nothing");
        page.clock.advance(100);
      }
      assert.equal(untyped(), 1, platform + ": past HOLD_MS the press's own space is taken back, once");
      page.keyup(key(" "));
      await settle();
      // a tap: let go before HOLD_MS, its one space stays
      page.keydown(key(" "));
      box.type(" ");
      page.clock.advance(D.HOLD_MS / 2);
      page.keyup(key(" "));
      page.clock.advance(D.HOLD_MS);
      assert.equal(untyped(), 1, platform + ": a quick tap keeps its one space");
    });
  }
});
test("a send pressed while the last words are on their way, with nothing dictated in the box, is dictated from the press", async () => {
  await plainBox(async box => {
    box.type("typed first ");
    const { page, compose, end } = await finishingPage(box, "phone");
    const phone = phoneSender(box, page, compose);
    const op = phone.doSend("b1", { advance: false });
    assert.equal(op && op.hold, true, "the message waits for its last words");
    assert.equal(op && op.via, "dictation", "the phone's message is drawn plain at the press and takes the microphone on in the air");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the rest.", n: 1 }], done: true } });
    await settle();
    assert.deepEqual(phone.posted.map(p => [p.text, p.via]), [["typed first And the rest.", "dictation"]]);
    assert.equal(phone.ops[0].viaFrom, 12, "the operation keeps where the dictation begins, which is where the last words went in");
  });
  await plainBox(async box => {
    box.type("typed first ");
    const { page, compose, end } = await finishingPage(box, "mac");
    const desk = deskSender(box, page, compose);
    await desk.doSend("b1", { advance: false });
    assert.deepEqual(desk.sent.map(m => [m.text, m.held, m.via]), [["typed first", true, "dictation"]],
      "the Mac's message is drawn plain at the press and takes the microphone on in the air");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the rest.", n: 1 }], done: true } });
    await settle();
    assert.deepEqual(desk.tried.map(m => [m.text, m.route, m.dictated]), [["typed first And the rest.", "/send?box=b1&via=dictation&from=12", true]]);
  });
});

test("letting go and sending a second later, with the last words still faint, goes as one message and leaves the box empty", async () => {
  await plainBox(async box => {
    box.type("here are my pictures and the first part ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and then the rest of what I said");
    const files = [{ state: "done", kind: "image", url: "/uploads/one.jpg" }];
    const phone = phoneSender(box, page, compose, { files });
    await letGo();
    // a second later, with the last sentences still faint, the send is pressed
    page.clock.advance(1000);
    const held = phone.doSend("b1", { advance: false });
    assert.equal(held && held.hold, true, "the message has its operation at the press, held for its last words");
    assert.equal(box.value, "", "the box clears at once");
    assert.deepEqual(phone.posted, [] as any[], "nothing is sent while the last words are awaited");
    assert.equal(compose.faint().at(-1), null, "the faint words leave the box at the press");
    assert.deepEqual(phone.log.slice(0, 4), ["next line", "tray taken", "draft cleared", "tick"], "the box is left as any send leaves it");
    assert.equal(phone.els.b1.trayItems.length, 0, "and the pictures leave the tray with the words");
    // the speech service finishes
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And then the rest of what I said.", n: 2 }], done: true } });
    await settle();
    assert.equal(phone.ops.length, 1, "one message goes");
    assert.equal(phone.posted.length, 1, "and is posted once");
    assert.deepEqual(phone.ops.map(o => [o.box, o.text, o.via]), [[
      "b1", "/uploads/one.jpg\n\nhere are my pictures and the first part And then the rest of what I said.", "dictation"]],
      "with the pictures, the black words, the last words in place of the faint ones, and the dictation mark");
    assert.equal(box.value, "", "the last words never land in the box");
    assert.deepEqual(compose.words(), [], "nothing was put in the box at all");
    assert.ok(phone.log.includes("run send:b1"), "and it goes through the phone's own sending loop, which retries it");
    assert.equal(page.wiring.waits({ box: "b1", ta: box }), false, "nothing is waited for afterwards");
  });
});

test("a send with no speech pending goes at the press, exactly as it did", async () => {
  await plainBox(async box => {
    box.type("an ordinary typed message");
    const compose = realCompose();
    const page = fakePage({ platform: "phone", compose, ta: box });
    page.wiring.setOn(true);
    const files = [{ state: "done", kind: "image", url: "/uploads/two.jpg" }];
    const phone = phoneSender(box, page, compose, { files });
    const op = phone.doSend("b1", { advance: false });
    assert.equal(op && op.text, "/uploads/two.jpg\n\nan ordinary typed message", "the message went inside the press");
    assert.equal(op && op.via, undefined, "typed words carry no mark");
    assert.equal(box.value, "");
    assert.deepEqual(phone.log, ["next line", "tray taken", "draft cleared", "tick", "drawn", "motion", "run send:b1"],
      "the steps a send always ran: the row's next line, the tray, the draft, the row, the bubble, the words' flight, the sending loop");
  });
});

test("a send at a listening with nothing heard yet stops it and goes once its end is answered, and another card's takes nothing", async () => {
  await plainBox(async box => {
    const compose = realCompose();
    const page = fakePage({ platform: "phone", compose, ta: box, reply: (url: string) => (url.startsWith("/speech/audio") ? { status: 200, data: { events: [] } } : undefined) });
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    const to = { box: "b1", ta: box };
    assert.equal(page.wiring.pending({ box: "b2", ta: {} as any }), false, "another reply box");
    assert.equal(page.wiring.wait({ box: "b2", ta: {} as any }, () => { throw new Error("went"); }), false, "another card's send takes nothing");
    assert.equal(page.wiring.pending(to), true, "listening, nothing heard yet: a send takes the listening");
    assert.equal(page.wiring.waits(to), true);
    box.type("typed");
    const phone = phoneSender(box, page, compose);
    const op = phone.doSend("b1", { advance: false });
    assert.equal(op && op.hold, true, "the message waits for the listening's last words");
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), "the send closes the microphone");
    await settle();
    assert.deepEqual(phone.posted.map(p => p.text), ["typed"], "the typed words go once the board has answered the end, with nothing more");
    assert.deepEqual(compose.words(), [], "nothing lands in the box");
    assert.equal(page.wiring.pending(to), false, "nothing is left to take");
    assert.equal(page.wiring.on(), true);
    // Space, still held, is let go of afterwards: nothing more happens
    page.keyup(key(" "));
    await settle();
    assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length, 1);
    assert.equal(page.board.urls().filter((u: string) => u.startsWith("/speech/end")).length, 1);
  });
});

// The fault on the phone: every word spoken had landed in the box by the time send was
// pressed, and the microphone stayed on after the message went. A send never
// leaves the microphone on: it ends the listening as a letting go does, and the
// message goes once its last words are in
test("a send stops a listening still held, though every word heard is already in the box", async () => {
  for (const platform of ["phone", "mac"]) {
    await plainBox(async box => {
      const compose = realCompose(), end = deferred();
      const page = askingPage({ platform, compose, ta: box, reply: (url: string) => {
        if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 1 }] } };
        if (url.startsWith("/speech/end")) return end.promise;
        return undefined;
      } });
      page.wiring.setOn(true);
      page.hold(platform === "phone" ? "box" : "space");
      page.clock.advance(D.HOLD_MS);
      await settle();
      page.allow();
      await settle();
      page.frame();
      page.clock.advance(D.PIECE_MS);
      await settle();
      assert.equal(page.wiring.on() && page.clip.classList.contains("rec"), true, platform + ": listening on the hold");
      assert.deepEqual(compose.words(), ["The plan works."], platform + ": the words heard went into the box");
      assert.equal(compose.faint().at(-1), "", platform + ": and none stand faint");
      const phone = platform === "phone" ? phoneSender(box, page, compose) : null;
      const desk = platform === "mac" ? deskSender(box, page, compose) : null;
      if (phone) phone.doSend("b1", { advance: false });
      else await desk!.doSend("b1", { advance: false });
      await settle();
      assert.equal(box.value, "", platform + ": the box clears at the press");
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), platform + ": the send closes the microphone");
      assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), platform + ": the board is told the listening is over");
      assert.ok(!page.clip.classList.contains("rec"), platform + ": the record button is the paperclip again");
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And then some.", n: 2 }], done: true } });
      await settle();
      const went = phone ? phone.posted.map(p => p.text) : desk!.tried.map(m => m.text);
      assert.deepEqual(went, ["The plan works. And then some."], platform + ": one message, its last words in it");
      assert.deepEqual(compose.words(), ["The plan works."], platform + ": nothing more lands in the box");
      assert.equal(box.value, "", platform);
      // the next hold is an ordinary hold again
      assert.equal(page.wiring.pending({ box: "b1", ta: box }), false, platform + ": nothing is left to take");
    });
  }
});

test("when the last words have not come by the end of the wait, the message goes with the words as they stand", async () => {
  // the board's own wait is 3 seconds and it then answers with nothing more
  await plainBox(async box => {
    box.type("first part ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "the rest");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    page.clock.advance(3000);
    assert.equal(phone.posted.length, 0, "still waiting at 3 seconds, while the answer travels");
    end.resolve({ status: 200, data: { events: [], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => o.text), ["first part the rest"], "the faint words stand in the message, nothing dropped");
    assert.equal(box.value, "");
  });
  // the board's answer never comes: the page's own limit ends the wait
  await plainBox(async box => {
    box.type("first part ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "the rest");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    page.clock.advance(D.END_MS - 1);
    assert.equal(phone.posted.length, 0);
    page.clock.advance(1);
    assert.deepEqual(phone.posted.map(o => o.text), ["first part the rest"]);
    // and the phrase it finishes after that is neither sent again nor dropped into the box
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The rest of it.", n: 2 }], done: true } });
    await settle();
    assert.equal(phone.posted.length, 1, "nothing is sent twice");
    assert.equal(box.value, "", "and nothing lands in the box afterwards");
    assert.deepEqual(compose.words(), []);
  });
});

test("the last words land in place of the faint ones, at the caret, spaced as typed words are", async () => {
  await plainBox(async box => {
    box.type("Dear team, ship it on Friday.");
    box.selectionStart = box.selectionEnd = "Dear team,".length;
    const { page, compose, end, let: letGo } = await fadingPage(box, "I think");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "I think so.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => o.text), ["Dear team, I think so. ship it on Friday."]);
  });
  // only the faint words, with no black words at all, still go
  await plainBox(async box => {
    const { page, compose, end, let: letGo } = await fadingPage(box, "just this");
    const phone = phoneSender(box, page, compose);
    await letGo();
    assert.ok(phone.doSend("b1", { advance: false }), "the message has its operation at the press");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Just this.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => [o.text, o.via]), [["Just this.", "dictation"]]);
  });
  // a listening with nothing in the end, and nothing else in the message, sends nothing
  await plainBox(async box => {
    const compose = realCompose();
    const end = deferred();
    const page = fakePage({ platform: "phone", compose, ta: box, reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    page.keyup(key(" "));
    await settle();
    const phone = phoneSender(box, page, compose);
    phone.doSend("b1", { advance: false });
    end.resolve({ status: 200, data: { events: [], done: true } });
    await settle();
    assert.equal(phone.ops.length, 0, "a silent listening is no message");
  });
});

test("typing in the cleared box during the wait is a new message that goes after the held one, never mixed into it", async () => {
  await plainBox(async box => {
    box.type("the first message ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and its last words");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    // typed in the emptied box while the last words are awaited, and sent
    box.type("a new message");
    assert.equal(page.wiring.pending({ box: "b1", ta: box }), false, "the held message owns the faint words now");
    assert.ok(phone.doSend("b1", { advance: false }), "behind the held one, it has its operation at its press and waits its turn");
    assert.equal(box.value, "", "and the box clears again");
    assert.equal(phone.posted.length, 0);
    box.type("a third, typed and not sent");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And its last words.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => [o.text, o.via]), [
      ["the first message And its last words.", "dictation"], ["a new message", undefined]],
      "the held message first, with all its words; the new one after it, with none of them");
    assert.equal(box.value, "a third, typed and not sent", "what is typed after the last press stays in the box");
  });
});

test("switching cards during the wait still sends the held message to the card it was written on", async () => {
  await plainBox(async box => {
    box.type("written on the first card ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and finished");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    page.state.shown = "b2";   // the reader moves to another card
    page.clock.advance(500);
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And finished.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => [o.box, o.text]), [["b1", "written on the first card And finished."]]);
    assert.ok(phone.log.includes("run send:b1"));
  });
  // and a card switched away from before the press, which ended the listening, is just as pending
  await plainBox(async box => {
    box.type("kept ");
    const { page, compose, end } = await fadingPage(box, "last bit");
    const phone = phoneSender(box, page, compose);
    page.state.shown = "b2";
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(page.wiring.pending({ box: "b1", ta: box }), true, "the listening ended with its words still to come");
    phone.doSend("b1", { advance: false });
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Last bit.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => [o.box, o.text]), [["b1", "kept Last bit."]]);
  });
});

test("a send the phone cannot take at the press, with fifty already unconfirmed, takes nothing and says why", async () => {
  // the operation is made at the press now, so the store's room is known then: the row, the faint
  // words and the listening stay as they are, and the last words land in the box as ever
  await plainBox(async box => {
    box.type("a message with a full store ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and its end");
    const phone = phoneSender(box, page, compose, { full: true });
    await letGo();
    assert.equal(phone.doSend("b1", { advance: false }), undefined, "nothing is made");
    assert.equal(box.value, "a message with a full store ", "the black words stay in the row");
    assert.equal(compose.faint().at(-1), "and its end", "and so do the faint ones");
    assert.deepEqual(phone.log, [], "nothing of the send was done: no next line, tray, draft, bubble or flight");
    assert.match(phone.els.b1.meta.textContent, /^send held: fifty messages/, "the card says why");
    assert.equal(phone.ops.length, 0);
    assert.equal(page.wiring.waits({ box: "b1", ta: box }), true, "the listening still has its last words to bring");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And its end.", n: 2 }], done: true } });
    await settle();
    assert.equal(box.value, "a message with a full store And its end.", "the last words land in the box, to be sent when there is room");
    assert.equal(phone.posted.length, 0);
  });
});

test("a send pressed while the last words are coming stops the ring and dims the paperclip until they land", async () => {
  await plainBox(async box => {
    box.type("words ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and more");
    const phone = phoneSender(box, page, compose);
    await letGo();
    assert.ok(has(page.clip, "coming") && !has(page.clip, "sentout"), "the ring turns before the send: it is the only sign");
    phone.doSend("b1", { advance: false });
    assert.ok(has(page.clip, "coming") && has(page.clip, "sentout"), "the send's bubble carries the wait, so the ring stops and the paperclip is dimmed");
    // a press on it does nothing, as on the ring
    const asked = page.board.urls().length;
    page.doc.fire("pointerdown", { ...point(), target: page.clip });
    page.clock.advance(D.HOLD_MS + 100);
    await settle();
    assert.equal(page.board.urls().length, asked, "a press on the dimmed paperclip starts nothing");
    const click = clickEvent(page.clip);
    page.doc.fire("click", click);
    assert.deepEqual([click.prevented, click.stopped], [true, true], "and its click is kept from the file picker");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And more.", n: 2 }], done: true } });
    await settle();
    assert.ok(!has(page.clip, "coming") && !has(page.clip, "sentout"), "the paperclip is back at full ink once the words have landed");
    assert.equal(page.clip.getAttribute("aria-label"), "attach a file", "with its own label");
  });
});

test("a send with no bubble drawn leaves the ring turning, and a send with nothing waiting stops no ring", async () => {
  await plainBox(async box => {
    const { page, end, let: letGo } = await fadingPage(box, "only faint");
    await letGo();
    assert.ok(has(page.clip, "coming"));
    // nothing waits on this card: the call is ignored
    page.wiring.sentOut({ box: "b9", ta: box });
    assert.ok(!has(page.clip, "sentout"), "no send waits on that card");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Only faint.", n: 2 }], done: true } });
    await settle();
    assert.ok(!has(page.clip, "coming") && !has(page.clip, "sentout"));
  });
  // the page says it only once a bubble is drawn: the board's and the phone's source, in both places
  const tokens = fs.readFileSync(path.join(__dirname, "..", "card-tokens.css"), "utf8");
  assert.match(tokens, /\.clipbtn\.coming\.sentout svg\.recring\{opacity:0; animation-play-state:paused\}/, "the ring stops where it stands and fades");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8"),
    /body\.focus \.box\.sel \.clipbtn\.coming\.sentout svg:not\(\.recring\)\{opacity:\.35\}/, "the Mac's paperclip is dimmed as the send square is");
  assert.match(fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8"),
    /\.clipbtn\.coming\.sentout svg:not\(\.recring\)\{opacity:\.35\}/, "the phone's too");
});

test("the press while files are still on their way is held for them, and the faint words land in the box as ever", async () => {
  await plainBox(async box => {
    box.type("words ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and more");
    const phone = phoneSender(box, page, compose, { files: [{ state: "up", kind: "image" }] });
    await letGo();
    assert.equal(phone.doSend("b1", { advance: false }), undefined);
    assert.deepEqual(phone.log, ["tray held b1"], "nothing leaves the row before it can go");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And more.", n: 2 }], done: true } });
    await settle();
    assert.equal(box.value, "words And more.", "the words land in the box, to go with their files");
    assert.equal(phone.ops.length, 0);
  });
});

test("a live listening with faint words ends when the send takes them, and the record button goes", async () => {
  await plainBox(async box => {
    box.type("said ");
    const { page, compose, end } = await fadingPage(box, "so far");
    const phone = phoneSender(box, page, compose);
    // sent with the hold still on, as a tap on the send arrow can be
    phone.doSend("b1", { advance: false });
    assert.equal(page.audio.tracks.every((t: any) => t.stopped), true, "the microphone is closed");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), "the board is told to end it");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "So far.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => o.text), ["said So far."]);
    // the Space still held ends nothing more, and types nothing into the empty box
    page.keyup(key(" "));
    await settle();
    assert.equal(box.value, "");
  });
});

// ---- the Mac's large card ----------------------------------------------------------

// the card logic every send of the Mac's page runs through, from card-logic.js: a send's bubble
// (launched at the press, given its finished words in place, or taken away) is the page's own, around
// stand-ins for the drawing
const MAC_SEND_LOGIC = () => ["function wordsHeldTake(", "function wordsHeldMessage(", "function sectionShown(", "function sentLaunch(",
  "function sentSettled(", "function sentPlace(", "function sentPlaceOf(", "function sentFromQuery("].map(start => wholeFunction(LOGIC, start)).join("") +
  ["function sentFill(", "function sentAway("].map(start => maybeFunction(LOGIC, start)).join("");
function sendStandIns(log: string[]) {
  let made = 0;
  return {
    newOpId: () => "op" + ++made, draftSave() {}, draftCardOf: () => "b1", sentCurseFree: () => null, sentRefsFor: () => null,
    sentCurseFrom: () => -1, sentBox: () => null, sendHoldPress() {}, sendHoldDone() {},   // the card's grey while a send is out (send-grey-hold.test.cts)
    composeMark() {}, composeBack() {},   // the line a send moved at the press, stepped back (compose-lines-unit.test.cts)
    syncSent: (_el: any, _items: any[], arrival?: boolean) => log.push(arrival ? "bubble drawn" : "bubble changed"),
    // a send pressed with no words yet had no bubble: the one its words draw rises in (transcribing-sign.test.cts)
    sentBlank: (m: any) => !m.pend && !/\S/.test(m.text || ""), sentArrived() {},
  };
}
// what a try was asked to post: the message as the bubble holds it then
const triedOf = (item: any) => ({ card: item.card, text: item.text, route: item.route, dictated: item.via === "dictation", held: !!item.held });

function deskSender(box: any, page: any, compose: any, shelf: Shelf = { place: "doing" }) {
  const tried: any[] = [], log: string[] = [], armed: any[] = [];
  const card: any = { ta: box, send: { disabled: false }, trayItems: [], sentItems: [], sendsOut: 0, tick: () => log.push("tick") };
  const ctx: any = vm.createContext({
    els: { b1: card }, ComposeFormat: compose, dictation: page.wiring, document: { hidden: false },
    traySendable: () => false, trayBusy: () => false, trayOwed: () => false, trayHoldSend() {},
    outboxAhead: () => false, outboxWhenClear: (_id: string, run: () => void) => run(),
    trayTake: () => log.push("tray taken"), composeTurn: () => log.push("next line"), draftClear: () => log.push("draft cleared"),
    queueFatCaret: () => log.push("caret laid"),
    boxDone: () => shelf.place === "done", flagShown: shown(shelf),
    captureSentView: () => { log.push("view kept"); return () => false; }, holdListOrder: () => log.push("order held"),
    armSentMotion: () => { log.push("motion armed"); armed.push(compose.faint().at(-1)); return { play: () => log.push("motion") }; },
    ...sendStandIns(log),
    sentTry: async (item: any) => { tried.push(triedOf(item)); return "landed"; },
    sentLanded() {}, sentFailed() {}, scheduleDesktopAdvance() {}, cancelAutoNext() {},
    clearEnterAgain() {}, renderCarousel() {}, lastState: {}, hist: null, histExit() {}, undone: (id: string) => log.push("undone " + id), poll() {},
  });
  vm.runInContext(wholeFunction(MAC_PAGE, "function deskMessage(") + MAC_SEND_LOGIC() +
    wholeFunction(MAC_PAGE, "function speechHeard(") + wholeFunction(MAC_PAGE, "async function doSend("), ctx);
  return { tried, log, armed, card, ctx, get sent() { return [...card.sentItems] as any[]; },
    doSend: (id: string, opts?: any) => ctx.doSend(id, opts) as Promise<void> };
}

test("on the Mac's large card a send with the last words still faint goes as one message too, and a press with no speech pending is unchanged", async () => {
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    page.clock.advance(1000);
    await desk.doSend("b1", { advance: false });
    assert.equal(box.value, "", "the box clears at once");
    assert.deepEqual(desk.tried, [] as any[], "nothing is sent yet");
    assert.deepEqual(desk.sent.map(m => [m.text, m.held]), [["the part in black and the part still grey", true]],
      "the message stands in its bubble at the press, as it stands, the faint words as black ones");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the part still grey.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(desk.tried.map(m => [m.text, m.route, m.dictated]), [[
      "the part in black And the part still grey.", "/send?box=b1&via=dictation&from=18", true]]);
    assert.equal(box.value, "");
    assert.deepEqual(compose.words(), []);
  });
  await plainBox(async box => {
    box.type("typed only");
    const compose = realCompose();
    const page = fakePage({ platform: "mac", compose, ta: box });
    page.wiring.setOn(true);
    const desk = deskSender(box, page, compose);
    await desk.doSend("b1", { advance: false });
    assert.deepEqual(desk.tried.map(m => [m.text, m.route, m.dictated]), [["typed only", "/send?box=b1", false]]);
    assert.equal(box.value, "");
    assert.ok(desk.log.includes("motion"));
  });
});

test("the Mac's small card takes the same wait, and its click and keys call it with no argument", () => {
  const source = between(MAC_PAGE, "const fire = async (", 'send.addEventListener("click", () => { fire(); });');
  // the words are taken before the row empties, then waited for, then sent as the small card's own dictated message
  // and the faint words are read before the wait takes them; the message is drawn at the press, with the words
  // as they stand, and the late call finds that bubble again
  const took = source.indexOf("wordsHeldTake(ta"), heard = source.indexOf("dictation.heard(to)", took), waited = source.indexOf("dictation.wait(to", heard),
    emptied = source.indexOf('ta.value = "";', waited), launched = source.indexOf("sentLaunch(stands", emptied);
  assert.ok(took > 0 && heard > took && waited > heard && emptied > waited && launched > emptied,
    "the small card does not take, read, wait, empty, then draw the message");
  assert.match(source, /resolve\(fire\(\{ held, words, place, item \}\)\)/, "it does not send the held message once the words are in");
  assert.match(source, /"&via=" \+ \(dictated \? "mini-dictation" \+ sentFromQuery\(from\) : "mini"\)/, "it loses its own mark or the place its dictation begins");
  // the click is not the late send's argument
  assert.ok(MAC_PAGE.includes('send.addEventListener("click", () => { fire(); });'));
  assert.doesNotMatch(MAC_PAGE, /send\.addEventListener\("click", fire\)/);
  // a pressed send of the large card, the arrow and the Enter key count the faint words as something to send
  assert.equal(MAC_PAGE.match(/!speechHeard\(id\)/g)!.length, 3, "the arrow, Enter and the send itself do not count the faint words");
  assert.ok(PHONE_PAGE.includes("|| speechHeard(b.id);") && PHONE_PAGE.includes("!speechHeard(id)"));
});

// ---- the wiring's wait, and compose-format's two calls -----------------------------

test("what a send may take: a listening still open, faint words, words ahead of one on its way, and the last words of a listening that ended", async () => {
  const end = deferred();
  const s = oneSession({ reply: (url: string) => {
    if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "the plan", n: 1 }] } };
    if (url.startsWith("/speech/end")) return end.promise;
    return undefined;
  } });
  assert.equal(s.talk.pending(s.ta), false, "no listening");
  s.start();
  assert.equal(s.talk.pending(s.ta), false, "still opening: nothing listened for");
  await settle();
  assert.equal(s.talk.pending(s.ta), true, "listening, nothing heard yet: its words still to come are a send's");
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(s.talk.pending(s.ta), true, "faint words");
  assert.equal(s.talk.pending({}), false, "another box's");
  const got: string[] = [];
  assert.equal(s.talk.takeWords({}, w => got.push(w)), false, "another box's words are not taken");
  assert.equal(s.talk.takeWords(s.ta, w => got.push(w)), true);
  assert.equal(s.talk.pending(s.ta), false, "taken once");
  assert.equal(s.talk.takeWords(s.ta, w => got.push(w)), false);
  assert.equal(s.compose.faint().at(-1), null, "the faint words leave the box when they are taken");
  assert.equal(s.talk.state(), "ending", "a listening still open ends as a letting go does");
  assert.equal(s.mic.closed, 1);
  assert.deepEqual(got, []);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works.", n: 2 }], done: true } });
  await settle();
  assert.deepEqual(got, ["The plan works."], "handed once, when the last words are in");
  assert.deepEqual(s.compose.words(), [], "and none went into the box");
  assert.equal(s.talk.state(), "idle");
  // an ended listening that never listened has nothing pending
  const quiet = oneSession();
  quiet.start();
  quiet.talk.end("release");
  assert.equal(quiet.talk.pending(quiet.ta), false);
  await settle();
  quiet.clock.advance(D.OPEN_MS);
  assert.equal(quiet.talk.state(), "idle");
});

test("a send's words are every final in order and the newest faint words, and a listening closed any way hands them over", async () => {
  for (const why of ["release", "stop", "hidden", "blur", "card", "key", "off", "offline"]) {
    const s = oneSession({ reply: (url: string) => {
      if (url.startsWith("/speech/audio")) return { status: 200, data: { events: [{ kind: "update", text: "second part", n: 1 }] } };
      if (url.startsWith("/speech/end")) return { status: 200, data: { events: [
        { kind: "final", text: "Second part done.", n: 2 }, { kind: "update", text: "and a tail", n: 3 }], done: true } };
      return undefined;
    } });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    const got: string[] = [];
    assert.equal(s.talk.takeWords(s.ta, w => got.push(w)), true, why);
    s.talk.end(why);
    await settle();
    assert.equal(s.talk.state(), "idle", why);
    // a dropped connection, or the page going out of sight, ends it at once with the words
    // as they stand; any other end waits for the board's last words
    const atOnce = why === "offline" || why === "hidden";
    assert.deepEqual(got, [atOnce ? "second part" : "Second part done. and a tail"], why + ": handed over once, the finals and then the newest faint words");
    assert.deepEqual(s.compose.words(), [], why + ": none in the box");
  }
});

test("a card's sends go in the order pressed: one pressed behind a waiting send waits for it", async () => {
  await plainBox(async box => {
    box.type("one ");
    const { page, end, let: letGo } = await fadingPage(box, "two");
    const to = { box: "b1", ta: box };
    await letGo();
    const order: string[] = [];
    assert.equal(page.wiring.waits(to), true);
    assert.equal(page.wiring.wait(to, w => order.push("first:" + w)), true);
    assert.equal(page.wiring.waits(to), true, "a later send must wait behind it, though nothing is pending");
    assert.equal(page.wiring.wait(to, w => order.push("second:" + w)), true);
    assert.equal(page.wiring.wait({ box: "b2", ta: {} as any }, () => order.push("other")), false, "another card's send does not wait");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(order, ["first:Two.", "second:"]);
    assert.equal(page.wiring.waits(to), false);
    // a send that throws as it starts does not hold the ones behind it, and the error is not swallowed
    assert.equal(page.wiring.wait(to, () => {}), false);
  });
});

test("a send that throws when the words come cannot stop the listening closing or the sends behind it going", async () => {
  await plainBox(async box => {
    box.type("one ");
    const { page, end, let: letGo } = await fadingPage(box, "two");
    const to = { box: "b1", ta: box };
    await letGo();
    const order: string[] = [];
    page.wiring.wait(to, () => { throw new Error("the first send broke"); });
    page.wiring.wait(to, w => order.push("second:" + w));
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Two.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(order, ["second:"], "the one behind it went");
    assert.deepEqual(page.listens.map((l: any) => l.on), [true, false], "and the page was told the listening is over");
    assert.throws(() => page.clock.advance(1), /the first send broke/, "the error is left to the page");
  });
});

test("compose-format puts words in a row's text as insertWords would, and says where", async () => {
  assert.equal(CF.withWords("Dear team,", 10, "I think"), "Dear team, I think");
  assert.equal(CF.withWords("Dear team, ", 11, "I think"), "Dear team, I think", "no second space after one");
  assert.equal(CF.withWords("Dear team, ship it", 10, " I think "), "Dear team, I think ship it");
  assert.equal(CF.withWords("", 0, "Just this."), "Just this.");
  assert.equal(CF.withWords("kept", 4, "  "), "kept", "no words, no change");
  assert.equal(CF.withWords("kept", 99, "more"), "kept more", "a caret past the end stands at the end");
  assert.equal(CF.withWords("kept", -3, "more"), "morekept", "a caret before the start stands at it");
  await plainBox(async box => {
    box.value = "abc def";
    box.selectionStart = box.selectionEnd = 3;
    assert.equal(CF.caretOf(box), 3);
    box.selectionEnd = null as any;
    assert.equal(CF.caretOf(box), 7, "with no caret it is the end, as insertWords reads it");
    // the same place insertWords lands a phrase
    box.selectionStart = box.selectionEnd = 3;
    const was = box.value;
    CF.insertWords(box, "xyz");
    assert.equal(box.value, CF.withWords(was, 3, "xyz"));
  });
});

// ---- a waiting send is never lost ---------------------------------------------------

test("a send waiting for the last words goes at once, with the words as they stand, when the page is put away", async () => {
  // a phone may put a page in the background away for good, and the waiting send is in the
  // page's memory alone until it goes: it goes when the page leaves sight, into the phone's
  // kept store of sends, and the last words that come after are neither sent again nor put in the box
  for (const leave of ["hidden", "pagehide"]) {
    await plainBox(async box => {
      box.type("the part in black ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey");
      const phone = phoneSender(box, page, compose);
      await letGo();
      phone.doSend("b1", { advance: false });
      assert.deepEqual(phone.posted, [] as any[], leave + ": the send waits");
      if (leave === "hidden") { page.doc.hidden = true; page.doc.fire("visibilitychange", {}); }
      else page.win.fire("pagehide", {});
      assert.deepEqual(phone.posted.map(o => [o.box, o.text, o.via]), [["b1", "the part in black and the part still grey", "dictation"]],
        leave + ": the message goes as the page leaves, faint words and all");
      assert.equal(phone.ops[0].hold, undefined, leave + ": and its hold is let go of");
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the part still grey.", n: 2 }], done: true } });
      await settle();
      assert.equal(phone.posted.length, 1, leave + ": nothing is sent twice");
      assert.equal(box.value, "", leave + ": and nothing lands in the box afterwards");
      assert.deepEqual(compose.words(), []);
    });
  }
  // a page put away with no send waiting is left to its listening's own end, as before
  await plainBox(async box => {
    box.type("kept ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "still to come");
    await letGo();
    page.doc.hidden = true;
    page.doc.fire("visibilitychange", {});
    assert.deepEqual(compose.words(), [], "the faint words wait for the board's answer");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Still to come.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(compose.words(), ["Still to come."]);
  });
});

// the small card's send, cut out of the Mac's page, with the large card's own doSend
// beside it, around stand-ins for both cards
function miniSender(miniBox: any, page: any, compose: any, shelf: Shelf = { place: "doing" }) {
  const sent: any[] = [], tried: any[] = [], log: string[] = [];
  const large: any = { ta: { value: "" }, send: { disabled: false }, trayItems: [], sentItems: [], sendsOut: 0, tick() {} };
  const els: any = { b1: large };
  const miniEls: any = { b1: { ta: miniBox, tick: () => log.push("mini tick"), sentItems: [], sendsOut: 0 } };
  const ctx: any = vm.createContext({
    els, miniEls, ComposeFormat: compose, dictation: page.wiring, document: { hidden: false },
    traySendable: () => false, trayBusy: () => false, trayOwed: () => false, trayHoldSend() {},
    outboxAhead: () => false, outboxWhenClear: (_id: string, run: () => void) => run(),
    trayTake() {}, composeTurn: () => log.push("next line"), draftClear() {},
    queueFatCaret: () => log.push("caret laid"),
    boxDone: () => shelf.place === "done", flagShown: shown(shelf),
    captureSentView: () => { log.push("view kept"); return () => false; }, holdListOrder: () => log.push("order held"),
    armSentMotion: () => ({ play: () => log.push("motion") }),
    ...sendStandIns(log),
    sentTry: async (item: any) => { tried.push(triedOf(item)); return "landed"; },
    sentLanded() {}, sentFailed() {}, scheduleDesktopAdvance() {}, cancelAutoNext() {},
    clearEnterAgain() {}, renderCarousel() {}, lastState: {}, hist: null, histExit() {}, undone: (id: string) => log.push("undone " + id), poll() {},
  });
  vm.runInContext(wholeFunction(MAC_PAGE, "function deskMessage(") + MAC_SEND_LOGIC() +
    wholeFunction(MAC_PAGE, "function speechHeard(") + wholeFunction(MAC_PAGE, "async function doSend("), ctx);
  // every bubble launched, told apart by the card it stands in
  const launch = ctx.sentLaunch;
  ctx.sentLaunch = (el: any, ...rest: any[]) => {
    const item = launch(el, ...rest);
    item.card = el === large ? "large" : "small";
    sent.push(item);
    return item;
  };
  const fire = between(MAC_PAGE, "const fire = async (", 'send.addEventListener("click", () => { fire(); });');
  const made = vm.runInContext("(function (b, ta, send) {\n" + fire + "\nreturn fire;\n})", ctx);
  return { sent, tried, log, miniEls, large, fire: made({ id: "b1" }, miniBox, { disabled: false }) as (late?: any) => Promise<boolean | null> };
}

test("a small card's waiting send still goes when the small card leaves its list before the last words come", async () => {
  await plainBox(async box => {
    box.type("sent from the small card ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and done", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    assert.equal(box.value, "", "the small card's row clears at once");
    assert.deepEqual(mini.tried, [] as any[]);
    assert.deepEqual(mini.sent.map(m => [m.card, m.text, m.held]), [["small", "sent from the small card and done", true]],
      "the message stands in the small card's panel from the press");
    // the card leaves Doing (its done cross, its moon), and the small card goes with it
    delete mini.miniEls.b1;
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And done.", n: 2 }], done: true } });
    await settle();
    await going;
    assert.deepEqual(mini.tried.map(m => [m.card, m.text, m.route, m.dictated]), [
      ["large", "sent from the small card And done.", "/send?box=b1&via=dictation&from=25", true]],
      "the message goes from the card's large card, whole and marked, as a bubble of its own there");
  });
  // with the small card still there, it goes from the small card with its own mark, as built
  await plainBox(async box => {
    box.type("sent from the small card ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and kept", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And kept.", n: 2 }], done: true } });
    await settle();
    assert.equal(await going, true, "it answers once the board has it");
    assert.deepEqual(mini.tried.map(m => [m.card, m.text, m.route]), [
      ["small", "sent from the small card And kept.", "/send?box=b1&via=mini-dictation&from=25"]]);
    assert.equal(mini.sent.length, 1, "from the bubble it drew at the press, which took the finished words");
  });
});

test("a card made by hand is not taken away as empty while its send waits for the last words", async () => {
  // a new card is removed when it is left with nothing in it (handMadeLeave, card-logic.js);
  // a send waiting for its last words is a message the board has not got yet, and each
  // page's own test for what the record cannot see counts it, as the phone counts a send
  // not yet confirmed
  for (const [name, source] of [["phone", PHONE_PAGE], ["mac", MAC_PAGE]] as const) {
    await plainBox(async box => {
      box.type("the first message on a new card ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "and its end", name === "mac" ? "mac" : "phone");
      const ctx: any = vm.createContext({ localSends: () => [], shelf: {}, miniEls: {}, phoneDictation: page.wiring,
        dictation: page.wiring, handMadeView: null });
      vm.runInContext(between(source, "handMadeView = {", "\n};\n") + "\n};\n", ctx);
      const more = (id: string) => ctx.handMadeView.more(id);
      assert.equal(more("b1"), false, name + ": a card with nothing sent holds nothing the record cannot see");
      await letGo();
      page.wiring.wait({ box: "b1", ta: box }, () => {});
      assert.equal(more("b1"), true, name + ": a card whose send waits for its last words is not empty");
      assert.equal(more("b2"), false, name + ": another card is judged as ever");
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And its end.", n: 2 }], done: true } });
      await settle();
      assert.equal(more("b1"), false, name + ": once it has gone it is the page's own sends that count it");
      assert.ok(compose, name);
    });
  }
});

test("on the Mac, the board's block caret is laid again when a waiting send empties the row", async () => {
  // the caret stood among the words, with the grey words after it, often lines up in a
  // tall box; the row is emptied with no input event, so the block is laid again at once
  // and does not hang where the words were
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    await desk.doSend("b1", { advance: false });
    const emptied = desk.log.indexOf("tick");
    assert.ok(emptied >= 0 && desk.log.indexOf("caret laid", emptied) > emptied, "the large card's caret is laid again after the row empties");
    end.resolve({ status: 200, data: { events: [], done: true } });
    await settle();
  });
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    const emptied = mini.log.indexOf("mini tick");
    assert.ok(emptied >= 0 && mini.log.indexOf("caret laid", emptied) > emptied, "the small card's caret is laid again after the row empties");
    end.resolve({ status: 200, data: { events: [], done: true } });
    await settle();
    await going;
  });
});

// the phone's send arrow and its second press, cut out of m.html around the phone's doSend,
// on the page's own clock
function phoneArrow(box: any, page: any, compose: any) {
  const phone = phoneSender(box, page, compose);
  const moves: string[] = [];
  Object.assign(phone.ctx, {
    lastState: { boxes: [{ id: "b1" }] }, activeProject: "facilitator", curView: () => "todo", autoNext: null,
    Date: { now: () => page.clock.now() },
    setTimeout: (fn: () => void, ms: number) => page.clock.wait(ms, fn), clearTimeout: (id: number) => page.clock.cancel(id),
    schedulePhoneAdvance: (op: any) => moves.push("move after " + op.id),
  });
  const cut = (start: string) => wholeFunction(PHONE_PAGE, start);
  vm.runInContext("const ENTER_AGAIN_MS = " + D_ENTER_AGAIN + ";\n" +
    cut("function phoneEnterViewKey(") + cut("function phoneArrowAgainFor(") +
    cut("function cancelAutoNext(") + cut("function armPhoneEnterAgain(") + cut("function askPhoneEnterAdvance(") +
    (PHONE_PAGE.includes("function phoneAgainOn(") ? cut("function phoneAgainOn(") : "") +
    cut("function composerArrow("), phone.ctx);
  return Object.assign(phone, { moves, arrow: (id: string) => phone.ctx.composerArrow(id), intent: () => vm.runInContext("phoneEnterAgain", phone.ctx) });
}
const D_ENTER_AGAIN = Number(/const ENTER_AGAIN_MS = (\d+);/.exec(PHONE_PAGE)![1]);

test("on the phone and the Mac's narrow window, the second press of a waiting send counts from the first, as on the Mac", async () => {
  // a second tap on the send arrow while the last words are awaited is the move to the next
  // card, once the message is in, as it is on the Mac's board
  await plainBox(async box => {
    box.type("first part ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "the rest");
    const phone = phoneArrow(box, page, compose);
    await letGo();
    phone.arrow("b1");
    assert.equal(phone.posted.length, 0, "the send waits");
    page.clock.advance(200);
    phone.arrow("b1");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The rest.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops.map(o => [o.text, o.advance]), [["first part The rest.", true]],
      "one message, which moves on once it is in");
    assert.equal(phone.intent() && phone.intent().op, phone.ops[0], "the second press waits for that message");
  });
  // with no second press in time, the message that goes later arms nothing: a tap then,
  // with new words typed in the wait, sends them
  await plainBox(async box => {
    box.type("first part ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "the rest");
    const phone = phoneArrow(box, page, compose);
    await letGo();
    phone.arrow("b1");
    page.clock.advance(D_ENTER_AGAIN + 1);
    box.type("a new message");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The rest.", n: 2 }], done: true } });
    await settle();
    assert.equal(phone.intent(), null, "no second press is waited for after the message goes");
    phone.arrow("b1");
    assert.deepEqual(phone.ops.map(o => [o.text, o.advance]), [["first part The rest.", false], ["a new message", false]],
      "the tap sent the new words");
  });
});


// ---- the microphone's two sounds -----------------------------------------------
// A soft sound when the microphone turns on, one when it turns off, and the page's
// sound switch silencing both. The audio context is a stand-in that writes down what it
// is asked to play: no sound is ever made.

// the tones of one sound and its output, as playCue asked for them from `when`: for each
// oscillator its frequency's points, its gain's points, where it starts and stops, and
// what it is wired to, and the output's level
function describeCue(kind: "on" | "off", when: number) {
  const heard = soundRecorder();
  const ctx: any = { destination: { destination: true }, createGain: () => heard.gain(ctx), createOscillator: () => heard.tone(ctx) };
  const length = D.playCue(ctx, kind, when);
  const [out, ...envs] = heard.gains;
  return { length, level: out.gain.value, toDestination: out.to[0] === ctx.destination,
    tones: heard.tones.map((tone: any, i: number) => ({ type: tone.type, frequency: tone.frequency.calls, envelope: envs[i].gain.calls,
      started: tone.started, stopped: tone.stopped, wired: tone.to[0] === envs[i] && envs[i].to[0] === out })) };
}
// what one sine tone of a sound is asked for: it starts at `start`, sits at pitch f, rises
// linearly to `peak` over `attack` seconds, falls to 0.0001 by `len` seconds, and is silent
// 20 ms after that
function toneOf(f: number, start: number, peak: number, attack: number, len: number) {
  return { type: "sine", frequency: [["setValueAtTime", f, start]],
    envelope: [["setValueAtTime", 0, start], ["linearRampToValueAtTime", peak, start + attack],
      ["exponentialRampToValueAtTime", 0.0001, start + len], ["linearRampToValueAtTime", 0, start + len + 0.02]],
    started: start, stopped: start + len + 0.03, wired: true };
}

test("on is C, E and G a breath apart and off is G, E and C, each in the reply chime's shape at its output level", () => {
  const on = describeCue("on", 0);
  assert.deepEqual(on.tones, [
    toneOf(523.25, 0 + 0, 0.075, 0.03, 0.16),
    toneOf(659.26, 0 + 0.03, 0.075, 0.03, 0.16),
    toneOf(783.99, 0 + 0.06, 0.075, 0.03, 0.16),
  ]);
  assert.equal(on.level, 0.6);
  assert.ok(on.toDestination, "every tone reaches the speaker through the one output");
  assert.ok(Math.abs(on.length - 0.24) < 1e-9, "on is over in 0.24 s, when its last tone is silent");

  const off = describeCue("off", 0);
  assert.deepEqual(off.tones, [
    toneOf(783.99, 0 + 0, 0.07, 0.025, 0.28),
    toneOf(659.26, 0 + 0.04, 0.07, 0.025, 0.28),
    toneOf(523.25, 0 + 0.08, 0.07, 0.025, 0.28),
  ]);
  assert.equal(off.level, 0.6);
  assert.ok(off.toDestination);
  assert.ok(Math.abs(off.length - 0.38) < 1e-9, "off is over in 0.38 s");

  // a sound starts where it is asked to, each tone its own offset after that
  const later = describeCue("on", 2.5);
  assert.deepEqual(later.tones.map((t: any) => t.started), [2.5 + 0, 2.5 + 0.03, 2.5 + 0.06]);
  assert.deepEqual(later.tones[2].frequency, [["setValueAtTime", 783.99, 2.5 + 0.06]]);

  // the output level is the reply chime's, on the Mac's page and the phone's
  assert.equal(D.CUE_LEVEL, 0.6);
  const board = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(board.includes("const CHIME_VOLUME = 0.6;"), "the chime's level is the one the sounds use");
});

test("on plays once, the moment the microphone listens: not at the hold, and not for a microphone still opening", async () => {
  const gate = deferred();
  const s = oneSession({ mic: () => gate.promise });
  s.start();
  await settle();
  assert.deepEqual(s.board.urls(), ["/speech/start?box=b1&hold=1"], "the board's session is open, the microphone is not");
  assert.deepEqual(s.cues, [], "nothing at the hold");
  gate.resolve(s.mic);
  await settle();
  assert.equal(s.talk.state(), "listening");
  assert.deepEqual(s.cues, ["on"], "on, once, as it listens");
  s.push(3200);
  s.clock.advance(D.PIECE_MS * 5);
  await settle();
  assert.deepEqual(s.cues, ["on"], "and never again while it listens");
});

test("off plays the moment the microphone closes, once, before the board has answered the end", async () => {
  const end = deferred();
  const s = oneSession({ reply: (u: string) => (u.startsWith("/speech/end") ? end.promise : undefined) });
  s.start();
  await settle();
  s.push(3200);
  s.talk.end("release");
  await settle();
  assert.equal(s.mic.closed, 1, "the microphone is closed");
  assert.equal(s.talk.state(), "ending", "the listening waits for the board's last words");
  assert.deepEqual(s.cues, ["on", "off"], "off came with the microphone closing");
  end.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  s.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.cues, ["on", "off"], "and the end of the listening plays nothing more");
});

test("off plays exactly once however a listening ends", async () => {
  const stalled = { status: 410, data: { kind: "ended" } };
  const ways: [string, (s: any) => void | Promise<void>, any?][] = [
    ["letting go", s => s.talk.end("release")],
    ["another key", s => s.talk.end("key")],
    ["a tap on the record button", s => s.talk.end("stop")],
    ["the window losing its focus", s => s.talk.end("blur")],
    ["the page hidden", s => s.talk.end("hidden")],
    ["the page turned off", s => s.talk.end("off")],
    ["the network dropping", s => s.talk.end("offline")],
    ["another card shown", s => { s.show("b2"); s.clock.advance(D.PIECE_MS); }],
    ["two minutes of silence", s => s.clock.advance(D.SILENT_MS)],
    ["the hour's cap", async s => { for (let at = 0; at < D.CAP_MS; at += 10000) { s.push(3200); s.clock.advance(10000); await settle(); } }],
    ["the board ending a stalled session", s => s.clock.advance(D.PIECE_MS), stalled],
    ["the provider's error", s => s.clock.advance(D.PIECE_MS), { status: 200, data: { events: [], error: "failed" } }],
    ["the board saying it is done", s => s.clock.advance(D.PIECE_MS), { status: 200, data: { events: [], done: true } }],
    ["the board out of reach", s => s.clock.advance(D.PIECE_MS), "network"],
  ];
  for (const [name, stop, answer] of ways) {
    const s = oneSession({ reply: answer ? (u: string) => (u.startsWith("/speech/audio") ? answer : undefined) : undefined });
    s.start();
    await settle();
    s.push(3200);
    assert.deepEqual(s.cues, ["on"], name + ": listening");
    await stop(s);
    await settle();
    s.clock.advance(D.END_MS * 2);
    await settle();
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.cues, ["on", "off"], name);
    assert.equal(s.mic.closed, 1, name);
  }
});

test("the Allow of a hold the browser's question ended plays nothing, and the next hold plays on and off", async () => {
  const page = askingPage({ platform: "phone" });
  page.wiring.setOn(true);
  page.hold("box");
  page.clock.advance(D.HOLD_MS);
  page.win.fire("blur", {});
  page.doc.fire("pointercancel", touch());
  await settle();
  assert.deepEqual(page.audio.heard.tones, [], "nothing while the question is up");
  page.allow();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), [], "nothing at the Allow");
  page.hold("box");
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"], "on as the next hold listens");
  page.letGo("box");
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "off as it is let go");
});

test("nothing plays for a microphone refused or a hold that ended before it listened, and a start refused after the microphone opened plays on and then off", async () => {
  const refuse = (name: string) => async () => { const e = new Error("no"); e.name = name; throw e; };
  const cases: [string, any][] = [
    ["two already listening", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 429, data: { kind: "busy" } } : undefined) }],
    ["the key gone", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) }],
    ["the Mac out of reach", { platform: "phone", reply: (u: string) => (u.startsWith("/speech/start") ? "network" : undefined) }],
    ["a board without its packages", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 503, data: { error: "speech to text is off" } } : undefined) }],
    ["the microphone refused", { mic: refuse("NotAllowedError") }],
    ["no microphone", { mic: refuse("NotFoundError") }],
  ];
  for (const [name, over] of cases) {
    const s = oneSession(over);
    s.start();
    await settle();
    s.clock.advance(D.END_MS * 2);
    await settle();
    assert.equal(s.talk.state(), "idle", name);
    // the microphone listens as it opens, before the board's answer: a refusal that comes after it ends that
    // listening, which the off sound says
    assert.deepEqual(s.cues, over.mic ? [] : ["on", "off"], name);
  }
  // the hold let go of while the microphone was still opening, with no question up
  const gate = deferred();
  const s = oneSession({ mic: () => gate.promise });
  s.start();
  s.talk.end("release");
  gate.resolve(s.mic);
  await settle();
  s.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.cues, [], "a hold that listened for nothing");
  assert.equal(s.mic.closed, 1);
});

test("a sound that fails never stops a listening", async () => {
  const s = oneSession({ cue: () => { throw new Error("no sound"); } });
  s.start();
  await settle();
  assert.equal(s.talk.state(), "listening");
  s.push(3200);
  s.talk.end("release");
  await settle();
  s.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.equal(s.mic.closed, 1);
  assert.deepEqual(s.steps, ["before", "after"]);
});

test("on the Mac a held space plays on then off on the reply chime's own context, and no second context is made", async () => {
  const page = await listeningPage();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"], "on as it listens");
  page.keyup(key(" "));
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "off as it lets go");
  assert.ok(page.audio.heard.tones.every((t: any) => t.context === page.audio.chime), "every sound is on the chime's context");
  assert.equal(page.audio.contexts.length, 1, "the page made one context, the microphone's");
  const [on] = page.audio.heard.tones;
  assert.equal(on.started, page.audio.chime.currentTime + 0.01, "a hair after now");
  assert.equal(page.audio.heard.gains.find((g: any) => g.to.includes(page.audio.chime.destination)).gain.value, 0.6);
});

test("a tap on the paperclip or the reply box, and a space typed, play nothing", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = fakePage({ platform });
    page.wiring.setOn(true);
    if (platform === "mac") {
      page.doc.fire("pointerdown", { ...point(), target: page.clip });
      page.clock.advance(150);
      page.doc.fire("pointerup", point());
      page.doc.fire("click", clickEvent(page.clip));
    } else {
      page.doc.fire("pointerdown", { ...touch(), target: page.field });
      page.clock.advance(150);
      page.doc.fire("pointerup", touch());
    }
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS - 1);
    page.keyup(key(" "));
    await settle();
    page.clock.advance(5000);
    assert.deepEqual(page.audio.heard.tones, [], platform);
    assert.deepEqual(page.board.urls(), [], platform + ": and nothing listened");
  }
});

test("the page's sound switch silences both sounds, and a muted page starts no audio for them", async () => {
  // muted from the start
  const page = fakePage({ muted: true, chime: "suspended" });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.ok(page.clip.classList.contains("rec"), "it listens all the same");
  page.doc.fire("pointerup", point());
  await settle();
  assert.deepEqual(page.audio.heard.tones, [], "no on, no off");
  assert.equal(page.audio.chime.resumes, 0, "the chime's context was not woken for them");
  // the phone's own context is not even made
  const phone = fakePage({ platform: "phone", muted: true });
  phone.wiring.setOn(true);
  phone.doc.fire("pointerdown", { ...touch(), target: phone.field });
  phone.clock.advance(D.HOLD_MS);
  await settle();
  phone.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(phone.audio.heard.tones, []);
  assert.equal(phone.audio.contexts.length, 1, "only the microphone's context");
  // muted while it listens: on was heard, off is not
  const mid = await listeningPage();
  assert.deepEqual(mid.audio.heard.sounds.map(cueKind), ["on"]);
  mid.mute.on = true;
  mid.keyup(key(" "));
  await settle();
  assert.deepEqual(mid.audio.heard.sounds.map(cueKind), ["on"], "off stays silent");
  // unmuted again, the next listening plays both
  mid.mute.on = false;
  mid.keydown(key(" "));
  mid.clock.advance(D.HOLD_MS);
  await settle();
  mid.keyup(key(" "));
  await settle();
  assert.deepEqual(mid.audio.heard.sounds.map(cueKind), ["on", "on", "off"]);
});

test("a phone with no reply chime plays them on a context of its own, started inside the press and put to rest when they are over", async () => {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  page.win.navigator.audioSession = { type: "auto" };
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  assert.equal(page.audio.contexts.length, 2, "the microphone's context and the sounds' own");
  const [mic, own] = page.audio.contexts;
  assert.equal(own.state, "running", "started inside the press");
  assert.equal(page.win.navigator.audioSession.type, "auto", "a press leaves the phone's audio as it was");
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"], "the on sound is made as the hold begins");
  page.clock.advance(PHONE_LEAD_MS);
  await settle();
  assert.ok(page.audio.heard.tones.every((t: any) => t.context === own), "on the sounds' own context, not the microphone's");
  assert.equal(own.state, "running", "kept running while it listens");
  // a listening is on record: the audio is not set to playback while it listens
  page.win.navigator.audioSession.type = "play-and-record";
  page.state.kb = false;
  page.keydown(key(" ", { repeat: true }));
  assert.equal(page.win.navigator.audioSession.type, "play-and-record");
  page.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"]);
  assert.ok(page.audio.heard.tones.every((t: any) => t.context === own));
  assert.equal(own.state, "running", "still running while off plays");
  assert.equal(mic.state, "suspended", "the microphone's own is at rest at once");
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "at rest once off has been heard");
  // a tap starts it for the press and puts it back to rest
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  assert.equal(own.state, "running");
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  assert.equal(own.state, "suspended", "a tap leaves nothing running");
  assert.equal(page.audio.heard.sounds.length, 2, "and plays nothing");
  assert.equal(page.audio.contexts.length, 2, "and the same context serves each press");
});

// a start of the phone's own context that comes when the test says (land), as a phone's can come
// late when its audio has to be woken first. The browser takes a start and a rest in the order
// they were asked, so a start asked before a rest ends at rest
function slowStart(own: any) {
  const starts: (() => void)[] = [];
  own.resume = function () {
    this.resumes++;
    const rests = this.suspends;
    return new Promise<void>(done => { starts.push(() => { this.state = this.suspends > rests ? "suspended" : "running"; done(); }); });
  };
  return { land() { for (const start of starts.splice(0)) start(); } };
}

test("a tap whose start has not come as the finger lifts still leaves the phone's own context at rest", async () => {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  await settle();
  const own = page.audio.contexts[1];
  assert.equal(own.state, "suspended");
  const slow = slowStart(own);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  assert.equal(own.state, "suspended", "the start has not come as the finger lifts");
  slow.land();
  await settle();
  // one left running would be started again by the phone as the app comes back to the front
  assert.equal(own.state, "suspended", "the tap left the sounds' context running");
  assert.deepEqual(page.audio.heard.tones, [], "and a tap plays nothing");
});

test("an off sound still waiting for the phone's own context to start plays before the context is put to rest", async () => {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"]);
  // long past the on sound, so nothing it left holds the rest back
  page.clock.advance(1000);
  await settle();
  const own = page.audio.contexts[1];
  // the context stopped while it listened, and its start again is slow
  own.state = "suspended";
  const slow = slowStart(own);
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(100);
  await settle();
  slow.land();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "the rest dropped the off sound");
});

// a phone whose own context has stopped while it listens, and whose start again is slow: the finger
// lifts, the off sound waits for the context, and the start lands (slow) a moment later
async function offWaitingForOwn() {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  // long past the on sound, so nothing it left holds the rest back
  page.clock.advance(1000);
  await settle();
  const own = page.audio.contexts[1];
  own.state = "suspended";
  const slow = slowStart(own);
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(100);
  await settle();
  return { page, own, slow };
}

test("an off sound that waited for the phone's own context leaves it at rest once it has played", async () => {
  const { page, own, slow } = await offWaitingForOwn();
  slow.land();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"]);
  assert.equal(own.state, "running", "running while the off sound plays");
  page.clock.advance(100);
  await settle();
  assert.equal(own.state, "running", "the sound is not cut off");
  // the sound's end and the short linger after it, then the context is put to rest again: one left
  // running is started again by the phone as the app comes back to the front
  page.clock.advance(3000);
  await settle();
  assert.equal(own.state, "suspended", "the context the off sound woke is put to rest");
  page.clock.advance(60000);
  await settle();
  assert.equal(own.state, "suspended", "and stays at rest");
});

test("a hold that starts while an off sound waits for the phone's own context keeps it running until that listening ends", async () => {
  const { page, own, slow } = await offWaitingForOwn();
  // the finger comes down again before the context's start has landed
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  slow.land();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"]);
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on"], "the new hold's on sound plays");
  page.clock.advance(3000);
  await settle();
  assert.equal(own.state, "running", "the rest the last listening asked for does not reach the one that follows");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "and the new listening's end puts it to rest");
});

test("a hold whose on sound waits for the phone's own context beside an off sound still waiting is not put to rest while it listens", async () => {
  const { page, own, slow } = await offWaitingForOwn();
  // the finger comes down again and becomes a hold before the context's start has landed, so the
  // off sound is too late and the new hold's on sound is the one the start plays
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  slow.land();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "on"], "the late off sound is dropped, the on sound plays");
  page.clock.advance(3000);
  await settle();
  assert.equal(own.state, "running", "the rest the last listening asked for does not reach the one that follows");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "and the new listening's end puts it to rest");
});

test("a listening that never opened leaves the phone's own context at rest too", async () => {
  const page = fakePage({ platform: "phone", reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(page.audio.heard.tones, []);
  assert.equal(page.audio.contexts[1].state, "suspended");
});

// On an iPhone with Bluetooth earphones in, the microphone turning on moves the earphones
// from their music profile to their headset one, under the context the press started, and
// a hold can send not one piece of audio however long it is held, while the next is heard
test("a microphone whose context stops drawing though it says it runs is stopped and started again, and the hold is heard", async () => {
  const page = fakePage({ platform: "phone" });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  const mic = page.audio.contexts[0];
  assert.equal(mic.state, "running", "started for the hold");
  const audioPosts = () => page.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length;
  mic.stall();
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(), 0, "a context that draws nothing hands nothing on");
  page.clock.advance(D.WAKE_MS);
  await settle();
  assert.equal(mic.suspends, 1, "it is stopped");
  assert.equal(mic.state, "running", "and started again");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(), 1, "and the hold's audio reaches the board");
  page.clock.advance(D.WAKE_MS * 10);
  await settle();
  assert.equal(mic.suspends, 1, "a context that draws is left as it is");
  page.doc.fire("pointerup", touch());
  await settle();
  assert.equal(mic.state, "suspended", "at rest once the hold ends");
  const resumes = mic.resumes;
  page.clock.advance(D.WAKE_MS * 4);
  await settle();
  assert.equal(mic.resumes, resumes, "and nothing starts it once the microphone is closed");
});

// A phone lets a context start with no tap once the page records, and counts the page as
// recording only once the microphone gives audio (WebKit's AudioContext.cpp and
// MediaStreamTrack.cpp), which with earphones changing profile can come after the one ask
// made as the microphone opened
test("a microphone whose context the phone has not let run yet is asked again while the microphone is open", async () => {
  const page = fakePage();
  const Made = page.win.AudioContext;
  let refused = 0;
  page.win.AudioContext = class extends Made {
    resume() {
      if (refused < 2) { refused++; this.resumes++; return new Promise<void>(() => {}); }
      return super.resume();
    }
  };
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  const mic = page.audio.contexts[0];
  assert.equal(mic.state, "suspended", "the ask as the microphone opened was not let through");
  const audioPosts = () => page.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length;
  page.clock.advance(D.WAKE_MS);
  await settle();
  assert.equal(mic.state, "suspended", "nor the next");
  page.clock.advance(D.WAKE_MS);
  await settle();
  assert.equal(mic.state, "running", "asked until it runs");
  assert.equal(mic.suspends, 0, "one that never ran is only asked, never stopped");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(), 1, "and the hold's audio reaches the board");
  page.keyup(key(" "));
  await settle();
});

// ---- the phone's audio and other apps' music -----------------------------------
// A phone's audio session decides whether other apps' audio (music) plays on beside the
// page. "playback", "play-and-record" and "transient-solo" are exclusive types: a page
// whose audio starts under one of them stops the music. "auto" (where Safari plays the
// page's Web Audio as ambient sound), "ambient" and "transient" mix with it.
const EXCLUSIVE = new Set(["playback", "play-and-record", "transient-solo"]);
// a stand-in for navigator.audioSession that writes down every type set on it, starting
// on the type an earlier page left (from)
function audioSessionStandIn(from = "auto") {
  const sets: string[] = [];
  let type = from;
  return {
    sets,
    get type() { return type; },
    set type(value: string) { type = value; sets.push(value); },
  };
}
// the phone page's own audio session code, as m.html holds it: phoneAudio, and the steps the
// page's DictationWire call takes around the microphone and after an off sound (beforeMic, afterMic
// and soundOver), run against the stand-in session (null: a browser with no audio session), and a
// document that keeps the media listeners the page adds to it, so a test plays and pauses clips
// the way the browser tells the page. The page's own timers are stood in: each second's look at
// what plays runs when a test says (tick)
function phoneAudioRealm(session: { type: string } | null) {
  const html = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const from = html.indexOf("\nconst phoneAudio = (() => {");
  assert.ok(from >= 0, "m.html has no phoneAudio");
  const block = html.slice(from, html.indexOf("\n})();\n", from) + "\n})();".length);
  const step = (name: string) => {
    const at = html.indexOf("\n  " + name + ": () => {");
    assert.ok(at >= 0, "m.html has no " + name);
    const open = html.indexOf("{", at);
    let depth = 0, end = open;
    for (; end < html.length; end++) {
      if (html[end] === "{") depth++;
      else if (html[end] === "}" && --depth === 0) break;
    }
    return html.slice(html.indexOf("() =>", at), end + 1);
  };
  const listeners: { type: string; fn: (e: { target: unknown }) => void; capture: boolean }[] = [];
  const timers = new Map<number, () => void>();
  let timerId = 0;
  class Clip {
    paused = true; ended = false; error = null; muted = false; volume = 1; isConnected = true;
  }
  const make = new Function("navigator", "document", "HTMLMediaElement", "setInterval", "clearInterval", "soundRead",
    block + "\nreturn { phoneAudio, beforeMic: " + step("beforeMic") + ", afterMic: " + step("afterMic") + ", soundOver: " + step("soundOver") + " };");
  const made = make(session ? { audioSession: session } : {},
    { addEventListener: (type: string, fn: (e: { target: unknown }) => void, capture: boolean) => listeners.push({ type, fn, capture }) },
    Clip, (fn: () => void) => { timers.set(++timerId, fn); return timerId; }, (id: number) => { timers.delete(id); }, () => {});
  const fire = (type: string, target: unknown) => { for (const l of [...listeners]) if (l.type === type) l.fn({ target }); };
  return {
    hooks: { beforeMic: made.beforeMic, afterMic: made.afterMic, soundOver: made.soundOver },
    phoneAudio: made.phoneAudio as { settle(): void; box(on: boolean): void },
    listeners, timers,
    clip: () => new Clip(),
    // the browser's events on a clip: its play, its pause, its end (a pause, then ended), its volume's change
    play: (c: Clip) => { c.paused = false; c.ended = false; fire("play", c); },
    pause: (c: Clip) => { c.paused = true; fire("pause", c); },
    end: (c: Clip) => { c.paused = true; c.ended = true; fire("pause", c); fire("ended", c); },
    mute: (c: Clip, on: boolean) => { c.muted = on; fire("volumechange", c); },
    // a clip taken out of the page while it plays: its pause reaches no one in the page
    remove: (c: Clip) => { c.isConnected = false; c.paused = true; },
    tick: () => { for (const fn of [...timers.values()]) fn(); },
  };
}
// the steps alone, for a test of the microphone
function phoneMicSteps(session: { type: string }) {
  return phoneAudioRealm(session).hooks;
}

// the line that sets the phone's audio to ambient as the phone page starts
const LOAD_HAND_BACK = 'try { if (navigator.audioSession) navigator.audioSession.type = "ambient"; } catch (_) {}';

test("the phone page sets the phone's audio session in two places only: ambient as it starts, and phoneAudio's one write", () => {
  const html = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const sets = html.match(/audioSession\.type\s*=[^=]/g) || [];
  assert.equal(sets.length, 1, "the page sets the audio session's type somewhere else too, as it loads or while it is idle");
  assert.deepEqual([...html.matchAll(/audioSession\.type\s*=\s*"([^"]*)"/g)].map(m => m[1]), ["ambient"],
    "as the page starts it sets the phone's audio to ambient");
  const from = html.indexOf("\nconst phoneAudio = (() => {");
  const block = html.slice(from, html.indexOf("\n})();\n", from));
  assert.equal((block.match(/session\.type = /g) || []).length, 1, "phoneAudio writes the type in one place");
  assert.deepEqual([...block.matchAll(/\bput\((\"[^"]*\"|going\.size \|\| boxPlays \? \"playback\" : \"ambient\")\)/g)].map(m => m[1]),
    ["going.size || boxPlays ? \"playback\" : \"ambient\"", "\"play-and-record\""],
    "it asks for playback or ambient, and for record while a hold's microphone is open");
  const session = audioSessionStandIn();
  phoneMicSteps(session);
  assert.deepEqual(session.sets, [], "loading the steps sets nothing");
});

test("a phone page started where an earlier page left the phone's audio on playback hands it back as it starts", () => {
  // WebKit keeps the last type set in the app's web process past a reload, so the type an
  // earlier copy of the page set ("playback" as it loaded) still holds when the new one starts
  const html = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const at = html.indexOf("\n" + LOAD_HAND_BACK + "\n");
  assert.ok(at >= 0, "the page does not hand the phone's audio back as it starts");
  assert.ok(at < html.indexOf("const phoneDictation"), "the hand back comes after the page's presses can start audio");
  const session = audioSessionStandIn("playback");
  new Function("navigator", LOAD_HAND_BACK)({ audioSession: session });
  assert.deepEqual(session.sets, ["ambient"]);
  assert.equal(session.type, "ambient");
});

test("a phone that only reads and types leaves other apps' music playing", async () => {
  for (const muted of [false, true]) {
    const session = audioSessionStandIn();
    const page = fakePage({ platform: "phone", muted, hooks: phoneMicSteps(session) });
    page.win.navigator.audioSession = session;
    page.wiring.setOn(true);
    // a tap in the reply box to type, twice, and a space typed
    for (let i = 0; i < 2; i++) {
      page.doc.fire("pointerdown", { ...touch(), target: page.field });
      page.clock.advance(150);
      page.doc.fire("pointerup", touch());
      await settle();
    }
    page.keydown(key(" "));
    page.clock.advance(100);
    page.keyup(key(" "));
    await settle();
    page.clock.advance(5000);
    await settle();
    assert.ok(page.audio.startedAs.length > 0, "the press started the page's audio");
    assert.deepEqual(page.audio.startedAs.filter((t: string) => EXCLUSIVE.has(t)), [],
      "the page's audio started under a type that stops the music");
    assert.deepEqual(session.sets.filter(t => EXCLUSIVE.has(t)), [], "muted " + muted + ": the page took the phone's audio");
    assert.equal(session.type, "auto");
  }
});

test("a listening takes the phone's audio to record, its off sound plays through silent mode, and both hand it back", async () => {
  for (const muted of [false, true]) {
    const session = audioSessionStandIn();
    const atMic: string[] = [];
    const page = fakePage({ platform: "phone", muted, hooks: phoneMicSteps(session), getUserMedia: async () => {
      atMic.push(session.type);
      return { getTracks: () => [{ stop() {} }] };
    } });
    page.win.navigator.audioSession = session;
    page.wiring.setOn(true);
    page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), muted ? [] : ["on"]);
    if (!muted) {
      // the on sound is made first, in the session the off sound plays in, and the microphone is not
      // asked for until it is over
      assert.deepEqual(session.sets, ["playback"], "the on sound plays before the audio goes to recording");
      assert.deepEqual(atMic, [], "the microphone is not asked for while it plays");
      page.clock.advance(PHONE_LEAD_MS);
      await settle();
    }
    assert.deepEqual(atMic, ["play-and-record"], "the microphone opens on record");
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), muted ? [] : ["on"], "and the on sound is not made again as it answers");
    assert.deepEqual(session.sets, muted ? ["play-and-record"] : ["playback", "play-and-record"],
      "the audio goes to recording once the on sound is over");
    page.doc.fire("pointerup", touch());
    await settle();
    if (!muted) {
      assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"]);
      assert.equal(session.type, "playback", "the off sound plays through a phone's silent mode");
    }
    page.clock.advance(D.END_MS * 2);
    await settle();
    assert.equal(session.type, "ambient", "muted " + muted + ": the phone's audio is not handed back once the sounds are over");
    assert.deepEqual(session.sets, muted ? ["play-and-record", "ambient"] : ["playback", "play-and-record", "ambient", "playback", "ambient"]);
    // and a tap afterwards takes nothing
    page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.clock.advance(100);
    page.doc.fire("pointerup", touch());
    await settle();
    assert.equal(session.type, "ambient");
    assert.equal(session.sets.length, muted ? 2 : 5);
  }
});

test("after a dictation the phone's audio is ambient, a later tap sets nothing exclusive, and the next dictation still takes record", async () => {
  const session = audioSessionStandIn();
  const page = fakePage({ platform: "phone", hooks: phoneMicSteps(session) });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  // a tap with no dictation ahead of it: no type set at all
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  await settle();
  assert.equal(session.sets.length, 0, "a tap alone sets no type");
  // a dictation: exclusive while it runs
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.type, "play-and-record", "dictating still stops other apps' music");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(session.type, "ambient", "after the dictation the audio mixes with music");
  assert.ok(!session.sets.includes("auto"), "never handed back as auto");
  // a tap afterwards leaves it ambient
  const before = session.sets.length;
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(100);
  page.doc.fire("pointerup", touch());
  await settle();
  assert.equal(session.type, "ambient");
  assert.equal(session.sets.length, before);
  // and a second dictation takes record again
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.type, "play-and-record");
});

// ---- audio and video on the phone page play through the silent switch ----------------
// "ambient" follows the silent switch, so a clip that plays on a card or in the box would be
// muted by it, where it always played: while any clip plays the phone's audio is on "playback",
// which plays through the switch (and pauses other apps' music, as starting any video does)

test("audio or video playing on the phone page takes the phone's audio to playback, and its pause or end hands it back to ambient", () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  assert.ok(["play", "pause", "ended", "volumechange"].every(t => r.listeners.some(l => l.type === t && l.capture)),
    "media events do not bubble: the page hears them in capture, from every clip the cards draw");
  assert.deepEqual(session.sets, [], "a page with nothing playing sets nothing");
  const song = r.clip(), film = r.clip();
  r.play(song);
  assert.equal(session.type, "playback", "a card's audio plays through the silent switch");
  r.pause(song);
  assert.equal(session.type, "ambient", "and gives the phone's audio back when it is paused");
  r.play(film);
  assert.equal(session.type, "playback", "a card's video too");
  r.end(film);
  assert.equal(session.type, "ambient", "and when it ends");
  assert.deepEqual(session.sets, ["playback", "ambient", "playback", "ambient"]);
  assert.equal(r.timers.size, 0, "nothing is watched once nothing plays");
});

test("with two clips playing, one stopping leaves the phone's audio on playback until the last one stops", () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  const a = r.clip(), b = r.clip();
  r.play(a);
  r.play(b);
  assert.deepEqual(session.sets, ["playback"], "the second clip asks for what is already set");
  r.pause(a);
  assert.equal(session.type, "playback", "one is still playing");
  r.end(b);
  assert.equal(session.type, "ambient");
  assert.deepEqual(session.sets, ["playback", "ambient"]);
});

test("a muted clip or one with its volume down takes nothing, one taken out of the page while it plays gives it back, and an unmuted one takes it", () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  const quiet = r.clip(), low = r.clip(), gone = r.clip();
  quiet.muted = true;
  r.play(quiet);
  low.volume = 0;
  r.play(low);
  assert.deepEqual(session.sets, [], "a clip that makes no sound takes none of the phone's audio, as a muted video never did");
  r.mute(quiet, false);
  assert.equal(session.type, "playback", "unmuted, it is heard");
  r.mute(quiet, true);
  assert.equal(session.type, "ambient", "muted again, it is not");
  // a clip removed from the page while it plays sends its pause to no one in the page: the look
  // at what plays, each second while any does, gives the audio back
  r.play(gone);
  assert.equal(session.type, "playback");
  assert.equal(r.timers.size, 1, "what plays is looked at again each second");
  r.remove(gone);
  assert.equal(session.type, "playback", "no event told the page");
  r.tick();
  assert.equal(session.type, "ambient");
  assert.equal(r.timers.size, 0);
});

test("the box's page playing takes the phone's audio to playback as a card's clip does, and each lets go on its own", () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  const clip = r.clip();
  r.phoneAudio.box(true);
  assert.equal(session.type, "playback");
  r.play(clip);
  r.phoneAudio.box(false);
  assert.equal(session.type, "playback", "the card's clip is still playing");
  r.pause(clip);
  assert.equal(session.type, "ambient");
  r.play(clip);
  r.phoneAudio.box(true);
  r.pause(clip);
  assert.equal(session.type, "playback", "and the box's page still is");
  r.phoneAudio.box(false);
  assert.equal(session.type, "ambient");
  // the box tells it: the phone's drawer passes what the view says to phoneAudio
  const html = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.ok(html.includes("sounding: on => phoneBoxSounds(on),"), "the box's view says it through its hook");
  assert.ok(html.includes("function phoneBoxSounds(on){ phoneAudio.box(on); }"));
});

test("a dictation hold during playback keeps its own session, and the right type is set once the hold and its off sound end", async () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  const page = fakePage({ platform: "phone", hooks: r.hooks });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  const song = r.clip(), film = r.clip();
  r.play(song);
  assert.equal(session.type, "playback");
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.type, "play-and-record", "the hold takes the session for the recording, as ever");
  // what plays meanwhile never changes it: the hold has the session
  const during = session.sets.length;
  r.play(film);
  r.pause(song);
  r.mute(film, true);
  r.mute(film, false);
  assert.equal(session.type, "play-and-record");
  assert.equal(session.sets.length, during, "nothing is set while the hold runs");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(session.type, "playback", "the film still plays: playback, not ambient, once the off sound is over");
  r.end(film);
  assert.equal(session.type, "ambient", "and ambient once it is not");
  // a hold with nothing playing ends on ambient, as it did
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.type, "play-and-record");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(session.type, "ambient");
  // a clip that starts after the hold has ended is heard again at once
  r.play(song);
  assert.equal(session.type, "playback");
});

test("a clip that ends during a hold is not left holding the phone's audio on playback once the hold is over", async () => {
  const session = audioSessionStandIn("ambient");
  const r = phoneAudioRealm(session);
  const page = fakePage({ platform: "phone", hooks: r.hooks });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  const song = r.clip();
  r.play(song);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  r.end(song);
  assert.equal(session.type, "play-and-record");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(session.type, "ambient");
});

test("where the browser has no audio session (Chrome, the Mac app's narrow window) no type is set and nothing is watched", async () => {
  const r = phoneAudioRealm(null);
  const clip = r.clip();
  r.play(clip);
  r.phoneAudio.box(true);
  r.hooks.beforeMic();
  r.pause(clip);
  r.mute(clip, true);
  r.hooks.afterMic();
  r.hooks.soundOver();
  r.phoneAudio.box(false);
  r.play(clip);
  r.end(clip);
  assert.equal(r.timers.size, 0, "no look at what plays is begun");
  // a browser whose session is there but refuses the type is let be, never thrown at
  const refusing = { get type(): string { return "ambient"; }, set type(value: string) { throw new Error("no " + value); } };
  const s = phoneAudioRealm(refusing);
  s.play(s.clip());
  s.hooks.beforeMic();
  s.hooks.afterMic();
});

test("a sound's hand back leaves a listening that started meanwhile on record", async () => {
  const session = audioSessionStandIn();
  const page = fakePage({ platform: "phone", hooks: phoneMicSteps(session) });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  page.doc.fire("pointerup", touch());
  await settle();
  assert.equal(session.type, "playback", "off plays");
  // a new hold while off is still sounding
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.type, "play-and-record");
  page.clock.advance(2000);
  await settle();
  assert.equal(session.type, "play-and-record", "the off sound's hand back ended a recording");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(session.type, "ambient");
});

// ---- the phone's start sound goes before the audio is switched to recording (irn-09-80) --------
// On an iPhone the recording session plays a page's sounds at call volume or from the earpiece, so the
// on sound that was made as the microphone answered was not heard, while the off sound, made once the
// audio is back on playback, was. The on sound is now made as the hold begins, in the session the off
// sound plays in, and the microphone is asked for once it is over (about 0.25 s later). Only where the
// browser has an audio session to switch: the Mac and a phone browser with none make it as the
// microphone answers, as they did.

// a phone page whose audio session writes down each type set on it with how many tones had been made by
// then, and whose microphone writes down the type it was asked for under. over.hooks: more page steps
function phoneSoundPage(over: any = {}) {
  const log: string[] = [];
  let type = "ambient";
  let page: any = null;
  const stand: any = { get type() { return type; }, set type(value: string) { type = value; log.push(value + " after " + page.audio.heard.tones.length + " tones"); } };
  const steps = phoneMicSteps(stand);
  page = fakePage({ platform: "phone", ...over, hooks: { ...steps, ...(over.hooks || {}) }, getUserMedia: async () => {
    log.push("microphone asked under " + type);
    page.audio.opened++;
    return { getTracks: () => [{ stop() {} }] };
  } });
  page.win.navigator.audioSession = stand;
  page.wiring.setOn(true);
  return { page, log, stand };
}

test("on the phone the on sound is made as the hold begins, before the audio goes to recording, and the microphone is asked for once it is over", async () => {
  const { page, log, stand } = phoneSoundPage();
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"], "heard as the hold begins");
  assert.deepEqual(log, ["playback after 0 tones"], "in the session the off sound plays in, the audio not yet on record");
  assert.equal(page.audio.opened, 0, "the microphone is not asked for while the sound plays");
  page.clock.advance(200);
  await settle();
  assert.equal(page.audio.opened, 0, "the sound is 0.25 s long: still playing");
  page.clock.advance(100);
  await settle();
  assert.deepEqual(log, ["playback after 0 tones", "play-and-record after 3 tones", "microphone asked under play-and-record"],
    "the audio goes to recording once the whole sound has been made, and the microphone is asked for on record");
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on"], "and the on sound is not made again as the microphone answers");
  assert.equal(stand.type, "play-and-record");
  // let go: the off sound, as it was
  page.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"]);
});

test("a muted phone asks for the microphone at once, and where there is no audio session or no phone nothing waits for the sound", async () => {
  // the page's sounds muted: no sound, nothing to wait for
  const muted = phoneSoundPage({ muted: true });
  muted.page.doc.fire("pointerdown", { ...touch(), target: muted.page.field });
  muted.page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(muted.page.audio.heard.sounds, []);
  assert.equal(muted.page.audio.opened, 1, "no sound, so no quarter second");
  assert.deepEqual(muted.log, ["play-and-record after 0 tones", "microphone asked under play-and-record"]);
  // a phone browser with no audio session (Chrome on Android, the Mac's narrow window): as the microphone answers
  const none = fakePage({ platform: "phone" });
  none.wiring.setOn(true);
  none.doc.fire("pointerdown", { ...touch(), target: none.field });
  none.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(none.audio.opened, 1, "the microphone is asked for at once");
  assert.deepEqual(none.audio.heard.sounds.map(cueKind), ["on"], "and the sound is made as it answers, once");
  // the Mac, with a space held: the same
  const mac = await listeningPage();
  assert.equal(mac.audio.opened, 1);
  assert.deepEqual(mac.audio.heard.sounds.map(cueKind), ["on"]);
});

test("the phone's sound switch is read before the on sound, a moment at most, so a switch turned a moment ago counts", async () => {
  // read, and the switch found muted: no sound, and the microphone is asked for at once
  for (const found of [true, false]) {
    const read = deferred();
    let seen: any = null;
    const { page } = phoneSoundPage({ hooks: { beforeCue: () => read.promise.then(() => { seen.mute.on = found; }) } });
    seen = page;
    page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.deepEqual(page.audio.heard.sounds, [], "nothing is made before the switch has been read");
    read.resolve(undefined);
    await settle();
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), found ? [] : ["on"], "found muted: " + found);
    page.clock.advance(PHONE_LEAD_MS);
    await settle();
    assert.equal(page.audio.opened, 1);
  }
  // a read that does not answer is waited for 150 ms, then the sound is made, and the microphone after it
  const never = phoneSoundPage({ hooks: { beforeCue: () => new Promise(() => {}) } });
  never.page.doc.fire("pointerdown", { ...touch(), target: never.page.field });
  never.page.clock.advance(D.HOLD_MS + 140);
  await settle();
  assert.deepEqual(never.page.audio.heard.sounds, []);
  never.page.clock.advance(20);
  await settle();
  assert.deepEqual(never.page.audio.heard.sounds.map(cueKind), ["on"]);
  assert.equal(never.page.audio.opened, 0);
  never.page.clock.advance(PHONE_LEAD_MS);
  await settle();
  assert.equal(never.page.audio.opened, 1);
  // and one that throws or is refused is let go
  for (const beforeCue of [() => { throw new Error("no"); }, () => Promise.reject(new Error("no"))]) {
    const bad = phoneSoundPage({ hooks: { beforeCue } });
    bad.page.doc.fire("pointerdown", { ...touch(), target: bad.page.field });
    bad.page.clock.advance(D.HOLD_MS);
    await settle();
    assert.deepEqual(bad.page.audio.heard.sounds.map(cueKind), ["on"]);
    bad.page.clock.advance(PHONE_LEAD_MS);
    await settle();
    assert.equal(bad.page.audio.opened, 1);
  }
  // the phone page hands the sounds the read: its sound switch
  const html = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.ok(html.includes("beforeCue: () => soundRead(),"), "the phone page reads its sound switch before the on sound");
});

test("a sound context that does not start holds the microphone back no longer than a start is waited for", async () => {
  const { page } = phoneSoundPage({ neverStarts: true });
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(page.audio.opened, 0);
  page.clock.advance(240);
  await settle();
  assert.equal(page.audio.opened, 0, "the start is waited for 250 ms");
  page.clock.advance(20);
  await settle();
  assert.equal(page.audio.opened, 1, "then the microphone is asked for, with no sound: one that came too late is dropped, not held");
  assert.deepEqual(page.audio.heard.sounds, []);
});

test("a press the board refused while the on sound played switches nothing to recording and asks for no microphone", async () => {
  const { page, log, stand } = phoneSoundPage({ reply: (url: string) => (url.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) });
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.clock.advance(PHONE_LEAD_MS);
  await settle();
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.END_MS);
  await settle();
  assert.equal(page.audio.opened, 0, "no microphone");
  assert.ok(!log.some(l => l.startsWith("play-and-record")), "the audio was never switched to recording, so nothing is left on record: " + log.join("; "));
  assert.equal(stand.type, "ambient", "the phone's audio is back where it was");
});

test("the hold's report counts the microphone's time from when it was asked for, not from the sound before it", async () => {
  const page = await openHold({ platform: "phone", session: sessionStandIn("ambient") });
  await letGo(page);
  const r = reportOf(page);
  assert.ok(r.mic >= 0 && r.mic < 100, "the microphone took " + r.mic + " ms, the on sound's 250 ms not among them");
  assert.ok(r.held >= 250, "and the hold's own time still counts from its start, the sound's 250 ms in it");
});

// a phone whose last dictation's last words are still coming (the ring), and a finger pressed on the reply box
// meanwhile: the new hold waits for the old one, with its own microphone open (early). wake: how long the
// phone's own sound context takes to start again once asked, where a test slows it
async function spinnerPhone(over: any = {}) {
  const end = deferred();
  let ends = 0, starts = 0;
  const made = phoneSoundPage({ ...over, reply: (url: string) => {
    if (url.startsWith("/speech/start")) { starts++; return over.start ? over.start(starts) : undefined; }
    if (!url.startsWith("/speech/end")) return undefined;
    ends++;
    return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Then this.", n: 1 }], done: true } };
  } });
  const { page } = made;
  const press = () => page.doc.fire("pointerdown", { ...touch(), target: page.field });
  const lift = () => page.doc.fire("pointerup", touch());
  press();
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  page.frame();
  lift();
  await settle();
  page.clock.advance(1000);
  const land = async () => {
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First this.", n: 1 }], done: true } });
    await settle();
    page.clock.advance(0);
    await settle();
  };
  return { ...made, press, lift, land, own: page.audio.contexts[1] };
}

test("a hold pressed during the spinner makes its on sound at its press, ahead of its microphone, and the listening it becomes does not make it again", async () => {
  const { page, log, press, lift, land } = await spinnerPhone();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "the first dictation's two");
  const opened = page.audio.opened;
  press();
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on"], "the waiting hold's on sound is made as it begins");
  assert.equal(page.audio.opened, opened, "its microphone is not asked for while the sound plays");
  const before = log.length;
  page.clock.advance(PHONE_LEAD_MS);
  await settle();
  assert.equal(page.audio.opened, opened + 1, "asked for once it is over");
  assert.deepEqual(log.slice(before), ["play-and-record after 9 tones", "microphone asked under play-and-record"],
    "the audio goes to recording after the whole on sound (the third sound's tones are the ninth)");
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on"], "and the microphone's answer makes none");
  page.frame();
  // the first dictation's last words land, the finger still down: the hold listens, and makes no sound
  await land();
  page.clock.advance(1000);
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on"], "taking over makes no sound");
  lift();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on", "off"], "and letting go makes the end sound");
});

test("a hold pressed during the spinner and held as those words land keeps the phone's sound context awake, so its end sound plays even if the context is slow to start", async () => {
  const { page, press, lift, land, own } = await spinnerPhone();
  press();
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  page.frame();
  page.clock.advance(2000);
  await settle();
  const suspends = own.suspends;
  await land();
  page.clock.advance(1000);
  await settle();
  assert.equal(own.state, "running", "the first dictation's end did not put the context to rest under the hold that waited for it");
  assert.equal(own.suspends, suspends, "nothing suspended it");
  // the phone is slow to start a context that is at rest: 600 ms, past the 250 ms a sound waits for one
  const slow = slowStart(own);
  page.frame();
  lift();
  await settle();
  page.clock.advance(600);
  await settle();
  slow.land();
  await settle();
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on", "off"], "the end sound plays");
  // and once no dictation is on the context is put to rest
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "at rest at the end of the last one");
});

test("a finger down on the reply box as the last words land keeps the context awake for the hold it may become, and a tap puts it to rest", async () => {
  const { page, press, lift, land, own } = await spinnerPhone();
  press();
  page.clock.advance(150);
  await settle();
  const suspends = own.suspends;
  await land();
  assert.equal(own.state, "running", "a press that may become a hold started it, and it stays");
  assert.equal(own.suspends, suspends);
  // let go before it is a hold: a tap, and nothing is on any more
  lift();
  await settle();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "a tap leaves nothing running");
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "and makes no sound");
});

test("a waiting hold put away before the last listening ends leaves the context to rest, and so does one that never listened", async () => {
  // the finger lifts before the last words land and nothing was said: put away, so the first dictation's end rests the context
  const { page, press, lift, land, own } = await spinnerPhone();
  press();
  page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  lift();
  await settle();
  await land();
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(own.state, "suspended", "nothing is on any more");
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off", "on", "off"], "the put away hold said so with its own end sound");
});

test("a waiting hold handed to a listening the board refused while its sound played asks for no microphone and switches nothing to recording", async () => {
  const { page, log, stand, press, land } = await spinnerPhone({ start: (n: number) => (n === 2 ? { status: 409, data: { kind: "no-key" } } : undefined) });
  const opened = page.audio.opened;
  press();
  page.clock.advance(D.HOLD_MS);
  await settle();
  const before = log.length;
  // the last listening's words land, the hold takes over, the board refuses it, all inside the sound
  await land();
  page.clock.advance(PHONE_LEAD_MS);
  await settle();
  assert.equal(page.audio.opened, opened, "no microphone was asked for: nothing takes it");
  assert.ok(!log.slice(before).some(l => l.startsWith("play-and-record")), "nothing was switched to recording: " + log.slice(before).join("; "));
  page.clock.advance(D.END_MS * 2);
  await settle();
  assert.equal(stand.type, "ambient", "the phone's audio is back where it was");
});

test("a sound asked for while its context is still starting plays if it runs in time, and is dropped if not", async () => {
  // a context that starts at once: played
  const quick = fakePage({ chime: "suspended" });
  quick.wiring.setOn(true);
  quick.keydown(key(" "));
  quick.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(quick.audio.heard.sounds.map(cueKind), ["on"]);
  // a context that is slow to start: the sound that came before it ran is dropped, never held
  const slow = fakePage({ chime: "suspended" });
  const late = deferred();
  slow.audio.chime.resume = () => { slow.audio.chime.resumes++; return late.promise; };
  slow.wiring.setOn(true);
  slow.keydown(key(" "));
  slow.clock.advance(D.HOLD_MS);
  await settle();
  slow.clock.advance(1000);
  slow.audio.chime.state = "running";
  late.resolve(undefined);
  await settle();
  assert.deepEqual(slow.audio.heard.tones, [], "a sound that came too late is not played");
});

test("both pages hand the sounds their context and their switch", () => {
  const board = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(board.includes("chimeContext: () => { chimeEnsure(); return chimeCtx; },"), "the Mac plays on the reply chime's context");
  assert.ok(board.includes("muted: () => chimeMuted(),"), "and its speaker silences them");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.ok(phone.includes("muted: () => soundMuted,"), "the phone follows the board's switch");
  assert.ok(phone.includes('answer.values.chimemuted === "1"'), "which it reads from the board's settings");
  assert.ok(!phone.includes("chimeContext"), "and plays on a context of its own");
});

// ---- a send held for its last words leaves the card where the reader put it ---------
// A send pressed with words still faint empties the box and lands only once the last words
// are in. The reader may mark the card Done, Docked or Deferred in that wait, and the message
// landing after the move must not send the card back to Doing: the page does not reopen a
// done card, and says stay=1 so the board does not undo a Docked or Deferred one. A card put
// in one of them before the press is reopened by the send as ever, and every send pressed
// after a move is the ordinary send.

const PUT_AWAY = ["done", "docked", "deferred"];
const LAST_WORDS = { status: 200, data: { events: [{ kind: "final", text: "Thanks for all of it.", n: 2 }], done: true } };

test("the section the page shows a card in is read off the taps it holds, done first, then deferred, then docked", () => {
  const shelf: any = {};
  const ctx: any = vm.createContext({ flagShown: (_id: string, kind: string) => !!shelf[kind] });
  vm.runInContext(wholeFunction(LOGIC, "function sectionShown("), ctx);
  const at = (flags: Record<string, boolean>) => { for (const k of ["done", "park", "dock"]) shelf[k] = !!flags[k]; return ctx.sectionShown("b1"); };
  assert.equal(at({}), "doing");
  assert.equal(at({ dock: true }), "docked");
  assert.equal(at({ park: true }), "deferred");
  assert.equal(at({ done: true }), "done");
  assert.equal(at({ done: true, park: true, dock: true }), "done", "done outranks the rest, as the board's sections do");
  assert.equal(at({ park: true, dock: true }), "deferred");
});

test("on the Mac's large card a card put away while its send waits for the last words stays there", async () => {
  for (const place of PUT_AWAY) {
    await plainBox(async box => {
      box.type("closing this one off ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it", "mac");
      const shelf: Shelf = { place: "doing" };
      const desk = deskSender(box, page, compose, shelf);
      await letGo();
      page.clock.advance(1000);
      await desk.doSend("b1", { advance: false });
      assert.equal(desk.tried.length, 0, place + ": the message waits");
      shelf.place = place;   // the reader puts the card away while the last words are awaited
      end.resolve(LAST_WORDS);
      await settle();
      assert.deepEqual(desk.tried.map(m => [m.text, m.route, m.dictated]),
        [["closing this one off Thanks for all of it.", "/send?box=b1&via=dictation&from=21&stay=1", true]],
        place + ": one message, and the board is told to leave the card where it is");
      assert.ok(!desk.log.includes("undone b1"), place + ": and nothing reopens it");
    });
  }
});

test("on the Mac's large card a send held for the last words, with the card not moved, goes as it always went", async () => {
  // pressed on a card in Doing, and left there
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    await desk.doSend("b1", { advance: false });
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual(desk.tried.map(m => m.route), ["/send?box=b1&via=dictation&from=15"], "no stay on a card nobody moved");
    assert.ok(!desk.log.includes("undone b1"));
  });
  // pressed on a card in Done, and left there: the message reopens it, as any send to a done card does
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it", "mac");
    const desk = deskSender(box, page, compose, { place: "done" });
    await letGo();
    await desk.doSend("b1", { advance: false });
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual(desk.tried.map(m => m.route), ["/send?box=b1&via=dictation&from=15"], "no stay: the send is meant to reopen it");
    assert.ok(desk.log.includes("undone b1"), "the done card is reopened once the message is in");
  });
  // pressed on a card in Done and put in Docked in the wait: it stays where it was last put
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it", "mac");
    const shelf: Shelf = { place: "done" };
    const desk = deskSender(box, page, compose, shelf);
    await letGo();
    await desk.doSend("b1", { advance: false });
    shelf.place = "docked";
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual(desk.tried.map(m => m.route), ["/send?box=b1&via=dictation&from=15&stay=1"]);
    assert.ok(!desk.log.includes("undone b1"));
  });
});

test("a send pressed after the card was put away is the ordinary send: a done card reopens, the board brings a docked one back", async () => {
  for (const place of PUT_AWAY) {
    // typed, with no speech pending
    await plainBox(async box => {
      box.type("a typed message");
      const compose = realCompose();
      const page = fakePage({ platform: "mac", compose, ta: box });
      page.wiring.setOn(true);
      const desk = deskSender(box, page, compose, { place });
      await desk.doSend("b1", { advance: false });
      assert.deepEqual(desk.tried.map(m => m.route), ["/send?box=b1"], place + ": no stay");
      assert.equal(desk.log.includes("undone b1"), place === "done", place + ": a done card reopens, the others are the board's to bring back");
    });
    // dictated, the last words already in at the press
    await plainBox(async box => {
      box.type("a dictated message");
      const compose = realCompose();
      const page = fakePage({ platform: "mac", compose, ta: box });
      page.wiring.setOn(true);
      const desk = deskSender(box, page, compose, { place });
      await desk.doSend("b1", { advance: false });
      assert.deepEqual(desk.tried.map(m => m.route), ["/send?box=b1"], place + ": no stay");
    });
  }
});

test("the small card's send held for the last words leaves a card put away where it is, from the small card or the large one", async () => {
  for (const place of PUT_AWAY) {
    // the small card is still there when the words come
    await plainBox(async box => {
      box.type("sent from the small card ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "and done", "mac");
      const shelf: Shelf = { place: "doing" };
      const mini = miniSender(box, page, compose, shelf);
      await letGo();
      const going = mini.fire();
      shelf.place = place;
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And done.", n: 2 }], done: true } });
      await settle();
      await going;
      assert.deepEqual(mini.tried.map(m => [m.card, m.route]),
        [["small", "/send?box=b1&via=mini-dictation&from=25&stay=1"]], place + ": from the small card, with its own mark");
    });
    // the small card left its list with the card, and the large card sends it
    await plainBox(async box => {
      box.type("sent from the small card ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "and done", "mac");
      const shelf: Shelf = { place: "doing" };
      const mini = miniSender(box, page, compose, shelf);
      await letGo();
      const going = mini.fire();
      shelf.place = place;
      delete mini.miniEls.b1;
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And done.", n: 2 }], done: true } });
      await settle();
      await going;
      assert.deepEqual(mini.tried.map(m => [m.card, m.route]),
        [["large", "/send?box=b1&via=dictation&from=25&stay=1"]], place + ": from the large card");
      assert.ok(!mini.log.includes("undone b1"), place + ": and nothing reopens it");
    });
  }
  // the card not moved: the small card sends as it did
  await plainBox(async box => {
    box.type("sent from the small card ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and kept", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And kept.", n: 2 }], done: true } });
    await settle();
    await going;
    assert.deepEqual(mini.tried.map(m => m.route), ["/send?box=b1&via=mini-dictation&from=25"]);
  });
});

test("on the phone a card put away while its send waits for the last words stays there, and the try says so", async () => {
  for (const place of PUT_AWAY) {
    await plainBox(async box => {
      box.type("closing this one off ");
      const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it");
      const shelf: Shelf = { place: "doing" };
      const phone = phoneSender(box, page, compose, { shelf });
      await letGo();
      phone.doSend("b1", { advance: false });
      assert.equal(phone.posted.length, 0, place + ": the message waits");
      shelf.place = place;
      end.resolve(LAST_WORDS);
      await settle();
      assert.equal(phone.ops.length, 1, place + ": one message goes");
      assert.deepEqual([phone.ops[0].reopen, phone.ops[0].stay], [false, true], place + ": it reopens nothing and says stay");
      assert.equal(await phoneTry(phone.ops[0]), "/send?box=b1&op=op1&via=dictation&from=21&stay=1", place + ": every try carries it");
    });
  }
});

test("on the phone a held send with the card not moved, or pressed on a done card, or sent after the move, is the ordinary send", async () => {
  // pressed in Doing and left there
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it");
    const phone = phoneSender(box, page, compose);
    await letGo();
    phone.doSend("b1", { advance: false });
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual([phone.ops[0].reopen, phone.ops[0].stay], [false, undefined]);
    assert.equal(await phoneTry(phone.ops[0]), "/send?box=b1&op=op1&via=dictation&from=15");
  });
  // pressed on a done card and left there: it reopens once the message is in
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it");
    const phone = phoneSender(box, page, compose, { shelf: { place: "done" } });
    await letGo();
    phone.doSend("b1", { advance: false });
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual([phone.ops[0].reopen, phone.ops[0].stay], [true, undefined]);
    assert.equal(await phoneTry(phone.ops[0]), "/send?box=b1&op=op1&via=dictation&from=15");
  });
  // pressed on a done card and put in Docked in the wait: it stays where it was last put
  await plainBox(async box => {
    box.type("one more thing ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "thanks for all of it");
    const shelf: Shelf = { place: "done" };
    const phone = phoneSender(box, page, compose, { shelf });
    await letGo();
    phone.doSend("b1", { advance: false });
    shelf.place = "docked";
    end.resolve(LAST_WORDS);
    await settle();
    assert.deepEqual([phone.ops[0].reopen, phone.ops[0].stay], [false, true]);
  });
  // a typed send pressed after the card was put away
  for (const place of PUT_AWAY) {
    await plainBox(async box => {
      box.type("a typed message");
      const compose = realCompose();
      const page = fakePage({ platform: "phone", compose, ta: box });
      page.wiring.setOn(true);
      const phone = phoneSender(box, page, compose, { shelf: { place } });
      const op = phone.doSend("b1", { advance: false });
      assert.deepEqual([op.reopen, op.stay], [place === "done", undefined], place);
      assert.equal(await phoneTry(op), "/send?box=b1&op=op1", place);
    });
  }
});

// the phone's own try at a send, cut out of m.html: the address it posts to. it tries a copy, so the
// page's own sending loop, which may still hold the operation, does not meet it half way
async function phoneTry(sent: any) {
  const op = { ...sent };
  const posted: string[] = [];
  const ctx: any = vm.createContext({
    drawOpState() {}, tracePhone: () => null, endPhoneTrace() {}, macHost: false, OP_TRY_MS: 1000,
    AbortSignal, fetch: async (url: string) => { posted.push(url); return { ok: false, status: 500 }; },
  });
  vm.runInContext(wholeFunction(LOGIC, "function sentFromQuery(") + wholeFunction(PHONE_PAGE, "function stepPick(") +
    wholeFunction(PHONE_PAGE, "async function tryOp("), ctx);
  op.state = "pending";
  op.tries = 0;
  assert.equal(await ctx.tryOp(op), "retry");
  return posted[0];
}

// ---- a send with its last words still to come is drawn at the press ------------------
// A send pressed while words are still faint used to show nothing until the last words were in.
// Now the message stands in its bubble at the press with the words as they stand, the faint ones
// as black ones; the last words take their place in the bubble, and only then is it posted. On
// the phone the operation is made at the press and held, and its lane waits for it.

test("on the phone a send pressed with the last words faint is an operation at the press, drawn as it stands, and goes once they are in", async () => {
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey");
    const phone = phoneSender(box, page, compose);
    await letGo();
    const op = phone.doSend("b1", { advance: false });
    assert.equal(phone.ops.length, 1, "the operation is made at the press");
    assert.equal(phone.ops[0], op);
    assert.deepEqual([op.box, op.text, op.via, op.hold, op.state], ["b1", "the part in black and the part still grey", "dictation", true, "pending"],
      "with the words as they stand, the faint ones as black ones, the dictation mark, and held");
    assert.deepEqual(phone.drawn, [["the part in black and the part still grey"]], "its bubble is drawn at the press");
    assert.ok(phone.log.indexOf("drawn") > phone.log.indexOf("tick") && phone.log.indexOf("motion") > phone.log.indexOf("drawn"),
      "after the row emptied, with the words' flight after it");
    assert.deepEqual(phone.posted, [] as any[], "nothing is posted: the lane stops at the held operation");
    assert.equal(JSON.parse(phone.stored.get("pendops")!)[0].hold, true, "and the store keeps it held");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the part still grey.", n: 2 }], done: true } });
    await settle();
    assert.equal(phone.ops.length, 1, "still the one operation");
    assert.equal(phone.ops[0], op);
    assert.deepEqual(phone.drawn.at(-1), ["the part in black And the part still grey."], "its bubble's words are changed in place");
    assert.equal(op.hold, undefined, "it is let go of");
    assert.equal(JSON.parse(phone.stored.get("pendops")!)[0].hold, undefined, "in the store too");
    assert.deepEqual(phone.posted.map(p => [p.op, p.text, p.via]), [[op.id, "the part in black And the part still grey.", "dictation"]],
      "posted once, under the operation made at the press, marked dictated");
  });
});

test("on the phone a send pressed behind a held one is drawn at its press and is posted after it", async () => {
  await plainBox(async box => {
    box.type("the first message ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and its last words");
    const phone = phoneSender(box, page, compose);
    await letGo();
    const first = phone.doSend("b1", { advance: false });
    box.type("a new message");
    const second = phone.doSend("b1", { advance: false });
    assert.ok(first && second && first !== second, "each press has its operation");
    assert.deepEqual(phone.ops.map(o => [o.text, o.hold]), [["the first message and its last words", true], ["a new message", true]]);
    assert.deepEqual(phone.drawn.at(-1), ["the first message and its last words", "a new message"], "both bubbles stand, in the order pressed");
    assert.deepEqual(phone.posted, [] as any[], "neither is posted: the lane waits for the first one's last words");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And its last words.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.posted.map(p => [p.op, p.text, p.via]), [
      [first.id, "the first message And its last words.", "dictation"], [second.id, "a new message", undefined]],
      "the first goes first, with its words, and the one behind it after it");
    assert.deepEqual(phone.drawn.at(-1), ["the first message And its last words.", "a new message"]);
  });
});

test("on the phone a reload puts the hold down, and the message goes with the words it holds, once", async () => {
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey");
    const phone = phoneSender(box, page, compose);
    await letGo();
    const op = phone.doSend("b1", { advance: false });
    assert.equal(op.hold, true);
    // the page is opened again: its operations are read back from the store, and its first reading starts the lanes
    phone.reload();
    assert.equal(phone.ops.length, 1);
    assert.notEqual(phone.ops[0], op, "an operation read back is a new one");
    assert.equal(phone.ops[0].hold, undefined, "the hold is put down: the listening went with the page");
    assert.deepEqual(phone.posted, [] as any[]);
    phone.ctx.runOps("send:b1");
    await settle();
    assert.deepEqual(phone.posted.map(p => [p.text, p.via]), [["the part in black and the part still grey", "dictation"]],
      "it goes with the words it holds, the faint ones included");
    // the last words of the old listening, if they come, are not sent again nor put in the box
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the part still grey.", n: 2 }], done: true } });
    await settle();
    assert.equal(phone.posted.length, 1, "nothing is sent twice");
    assert.equal(box.value, "");
  });
});

test("on the phone a held send whose finished message is empty takes its bubble away and sends nothing", async () => {
  await plainBox(async box => {
    const { page, compose, end, let: letGo } = await fadingPage(box, "um");
    const phone = phoneSender(box, page, compose);
    await letGo();
    const op = phone.doSend("b1", { advance: false });
    assert.equal(op.text, "um", "the bubble stands at the press with what was heard");
    assert.deepEqual(phone.drawn.at(-1), ["um"]);
    // the provider takes back what it heard: the finished message has no words
    end.resolve({ status: 200, data: { events: [{ kind: "update", text: "", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(phone.ops, [] as any[], "the operation is gone");
    assert.deepEqual(phone.drawn.at(-1), [], "and its bubble with it");
    assert.deepEqual(phone.posted, [] as any[], "nothing is sent");
    assert.deepEqual(JSON.parse(phone.stored.get("pendops")!), [], "nor kept");
  });
});

test("on the Mac's large card the message is drawn at the press, takes its last words in place, and is tried only then", async () => {
  await plainBox(async box => {
    box.type("the part in black ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and the part still grey", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    await desk.doSend("b1", { advance: false });
    const bubble = desk.sent[0];
    const at = (what: string) => desk.log.indexOf(what);
    assert.equal(desk.sent.length, 1, "one bubble at the press");
    assert.deepEqual([bubble.text, bubble.route, bubble.via, bubble.held], ["the part in black and the part still grey",
      "/send?box=b1&via=dictation&from=18", "dictation", true], "with the words as they stand and the microphone mark");
    assert.equal(bubble.viaFrom, 18, "the microphone stands where the faint words begin, after the words typed in black");
    assert.deepEqual(desk.armed, ["and the part still grey"], "the flight was armed while the row still showed its faint words");
    assert.ok(at("motion armed") < at("tick") && at("tick") < at("bubble drawn") && at("bubble drawn") < at("motion"),
      "armed, then the row emptied, the bubble drawn, the words' flight played");
    assert.ok(at("view kept") >= 0 && at("order held") >= 0, "the card list's place is kept at the press, where the bubble appears");
    assert.equal(desk.card.sendsOut, 1, "the held message counts as out from the press, so the board's readings leave it");
    assert.deepEqual(desk.tried, [] as any[], "and it is not tried");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And the part still grey.", n: 2 }], done: true } });
    await settle();
    assert.equal(desk.sent.length, 1, "no second bubble");
    assert.equal(desk.sent[0], bubble, "the same bubble took the finished words in place");
    assert.deepEqual([bubble.text, bubble.via, bubble.held], ["the part in black And the part still grey.", "dictation", undefined]);
    assert.equal(bubble.viaFrom, 18, "the finished message keeps where the dictation begins");
    assert.ok(desk.log.includes("bubble changed"), "and it was redrawn");
    assert.deepEqual(desk.tried.map(m => [m.text, m.route, m.held]), [["the part in black And the part still grey.", "/send?box=b1&via=dictation&from=18", false]],
      "tried once, with its finished words, after them");
    for (const once of ["view kept", "order held", "motion armed", "bubble drawn", "motion"]) {
      assert.equal(desk.log.filter(line => line === once).length, 1, once + " happens once, at the press");
    }
  });
  // a bubble that left the card's list before the words came is launched as a send of its own
  await plainBox(async box => {
    box.type("kept ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "last bit", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    await desk.doSend("b1", { advance: false });
    desk.card.sentItems = [];
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "Last bit.", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(desk.sent.map(m => [m.text, m.held]), [["kept Last bit.", undefined]], "a bubble of its own");
    assert.deepEqual(desk.tried.map(m => m.text), ["kept Last bit."]);
  });
});

test("on the Mac's small card the message is drawn at the press, takes its last words in place, and is tried only then", async () => {
  await plainBox(async box => {
    box.type("sent from the small card ");
    const { page, compose, end, let: letGo } = await fadingPage(box, "and kept", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    assert.equal(box.value, "", "the small card's row clears at once");
    assert.equal(mini.sent.length, 1);
    const bubble = mini.sent[0];
    assert.deepEqual([bubble.card, bubble.text, bubble.route, bubble.held], ["small", "sent from the small card and kept",
      "/send?box=b1&via=mini-dictation&from=25", true], "its bubble stands in the small card's panel with the words as they stand");
    assert.equal(bubble.viaFrom, 25, "and its microphone stands where the faint words begin");
    assert.ok(mini.log.includes("order held"), "the card list's place is kept at the press");
    assert.deepEqual(mini.tried, [] as any[], "not tried");
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "And kept.", n: 2 }], done: true } });
    await settle();
    assert.equal(await going, true);
    assert.equal(mini.sent.length, 1, "no second bubble");
    assert.deepEqual([bubble.text, bubble.held], ["sent from the small card And kept.", undefined], "the finished words are in place in it");
    assert.deepEqual(mini.tried.map(m => [m.card, m.text, m.route]), [["small", "sent from the small card And kept.", "/send?box=b1&via=mini-dictation&from=25"]]);
    assert.equal(bubble.viaFrom, 25, "the small card's finished message keeps where the dictation begins");
    assert.equal(mini.log.filter(line => line === "order held").length, 1, "the list's place was kept once, at the press");
  });
});

test("a held message that finishes with no words takes its bubble away on the Mac's large and small card and sends nothing", async () => {
  await plainBox(async box => {
    const { page, compose, end, let: letGo } = await fadingPage(box, "um", "mac");
    const desk = deskSender(box, page, compose);
    await letGo();
    await desk.doSend("b1", { advance: false });
    assert.deepEqual(desk.sent.map(m => m.text), ["um"], "the bubble stands at the press");
    end.resolve({ status: 200, data: { events: [{ kind: "update", text: "", n: 2 }], done: true } });
    await settle();
    assert.deepEqual(desk.sent, [] as any[], "the bubble is taken away");
    assert.deepEqual(desk.tried, [] as any[], "nothing is sent");
    assert.equal(desk.card.sendsOut, 0, "and it no longer counts as out");
  });
  await plainBox(async box => {
    const { page, compose, end, let: letGo } = await fadingPage(box, "um", "mac");
    const mini = miniSender(box, page, compose);
    await letGo();
    const going = mini.fire();
    assert.deepEqual([...mini.miniEls.b1.sentItems].map((m: any) => m.text), ["um"]);
    end.resolve({ status: 200, data: { events: [{ kind: "update", text: "", n: 2 }], done: true } });
    await settle();
    assert.equal(await going, null, "nothing was sent");
    assert.deepEqual([...mini.miniEls.b1.sentItems], [] as any[], "the bubble is taken away");
    assert.deepEqual(mini.tried, [] as any[]);
    assert.equal(mini.miniEls.b1.sendsOut, 0);
  });
});

test("a held bubble takes its finished words in place, and one no longer in the list is left alone", () => {
  const log: string[] = [];
  const ctx: any = vm.createContext({ ...sendStandIns(log), sentCurseFree: (text: string) => (text.includes("darn") ? text.replace("darn", "d***") : null) });
  vm.runInContext(MAC_SEND_LOGIC(), ctx);
  const el: any = { sentItems: [], sendsOut: 0 };
  const item = ctx.sentLaunch(el, "darn it", "/send?box=b1", false);
  item.held = true;
  assert.equal(item.saved, "d*** it", "launched with the words the board will keep");
  assert.equal(ctx.sentFill(el, item, "All fine.", true, "/send?box=b1&via=dictation&stay=1"), true);
  assert.deepEqual([item.text, item.route, item.via, item.held, item.saved], ["All fine.", "/send?box=b1&via=dictation&stay=1", "dictation", undefined, undefined],
    "the text, route and mark are the finished message's, the old kept words are gone, and it is no longer held");
  assert.equal(el.sentItems[0], item, "in place");
  assert.equal(el.sendsOut, 1, "still one out");
  assert.deepEqual(log, ["bubble drawn", "bubble changed"], "drawn once, then changed in place");
  assert.equal(ctx.sentFill(el, item, "A darn thing.", false, "/send?box=b1"), true);
  assert.deepEqual([item.via, item.saved], [undefined, "A d*** thing."], "the mark is dropped when the finished words carry none, and the kept words follow them");
  const gone: any = { text: "x", held: true };
  assert.equal(ctx.sentFill(el, gone, "y", false, "/send"), false, "a bubble that is not in the list is not filled");
  assert.deepEqual([gone.text, gone.held], ["x", true]);
  ctx.sentAway(el, item);
  assert.deepEqual([el.sentItems.length, el.sendsOut], [0, 0], "taken away, and no longer out");
  ctx.sentAway(el, item);
  assert.equal(el.sendsOut, 0, "taken away again is nothing");
});

// ---- the audio as Opus ----------------------------------------------------------------

// the browser's Opus encoder, as a test hands it to a window (AudioEncoder and AudioData): it gives
// one packet for every 320 samples (20 ms at 16 kHz) it is fed, each of made-up bytes that tell it
// from the others, and keeps the last over.lag of them back until it is flushed. over.supported
// false says the configuration is not supported, over.throwsSupport that asking throws, over.silent
// gives no packet at all (the self-test fails), over.broken makes configure throw, and over.flush
// (encoder) is the promise flush answers, in place of one that resolves at once (the packets held
// back come once it has; the encoder's index is its place in made, 0 for the self-test's). What it was asked is written down: made (each encoder, the self-test's
// first), fed (each AudioData), configs and log.supports
function fakeOpus(over: any = {}) {
  const made: any[] = [], fed: any[] = [], configs: any[] = [];
  const log = { supports: 0 };
  let counter = 0;
  class AudioData {
    format = ""; sampleRate = 0; numberOfFrames = 0; numberOfChannels = 0; timestamp = 0; data: any = null; closed = false;
    constructor(init: any) { Object.assign(this, init); fed.push(this); }
    close() { this.closed = true; }
  }
  class AudioEncoder {
    static isConfigSupported(config: any) {
      log.supports++;
      if (over.throwsSupport) return Promise.reject(new Error("not asked"));
      return Promise.resolve({ supported: over.supported !== false, config });
    }
    state = "unconfigured"; queue: any[] = []; emitted: Uint8Array[] = []; pending = 0; flushes = 0; closes = 0;
    init: any; index: number;
    constructor(init: any) { this.init = init; this.index = made.length; made.push(this); }
    configure(config: any) {
      if (over.broken) throw new Error("not configurable");
      configs.push(config);
      this.state = "configured";
    }
    encode(data: any) {
      if (this.state === "closed") throw new Error("InvalidStateError");
      this.pending += data.numberOfFrames;
      while (this.pending >= 320) {
        this.pending -= 320;
        if (over.silent) continue;
        const n = counter++;
        const bytes = Uint8Array.from({ length: 10 + (n % 7) }, (_, i) => (n * 7 + i) & 255);
        this.queue.push({ byteLength: bytes.length, duration: 20000, timestamp: n * 20000, bytes,
          copyTo: (target: Uint8Array) => target.set(bytes) });
      }
      this.drain(over.lag || 0);
    }
    drain(keep: number) {
      while (this.queue.length > keep) {
        const chunk = this.queue.shift();
        this.emitted.push(chunk.bytes);
        this.init.output(chunk);
      }
    }
    flush() {
      this.flushes++;
      return (over.flush ? over.flush(this) : Promise.resolve()).then(() => this.drain(0));
    }
    close() { this.state = "closed"; this.closes++; }
  }
  return { AudioEncoder, AudioData, made, fed, configs, log };
}

// the packets of a post's body, each led by its length in two bytes, little-endian
function packetsOf(body: ArrayBuffer): number[][] {
  const bytes = new Uint8Array(body), out: number[][] = [];
  for (let at = 0; at < bytes.length;) {
    const size = bytes[at] | (bytes[at + 1] << 8);
    out.push([...bytes.subarray(at + 2, at + 2 + size)]);
    at += 2 + size;
  }
  return out;
}
const packetList = (made: Uint8Array[]) => made.map(bytes => [...bytes]);
// the posts that carry audio, and the audio posts and the end together, in the order they were made
const opusAudioPosts = (board: any) => board.asked.filter((e: any) => e.url.startsWith("/speech/audio?"));
const opusBodyPosts = (board: any) => board.asked.filter((e: any) => /^\/speech\/(audio|end)\?/.test(e.url));
const startUrls = (board: any) => board.urls().filter((u: string) => u.startsWith("/speech/start"));
// a board that takes Opus: its start answer says so
const opusStart = (url: string) => (url.startsWith("/speech/start") ? { status: 200, data: { session: "s1", hold: 120, audio: "opus" } } : undefined);

test("a page with no Opus encoder asks for no Opus and sends 16-bit audio, whatever the board answers", async () => {
  const s: any = oneSession({ reply: opusStart });
  s.start();
  await settle();
  assert.equal(s.board.urls()[0], "/speech/start?box=b1&hold=1");
  s.push(1600);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(s.board.asked[1].url, "/speech/audio?session=s1&got=0&seq=0");
  assert.equal(s.board.asked[1].body.byteLength, 1600 * 2, "16-bit samples");
  // a page whose window has none either
  const page = fakePage({ reply: opusStart });
  page.wiring.setOn(true);
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(page.board.urls()[0], "/speech/start?box=b1&hold=1");
});

test("the start asks for Opus only on a page whose encoder passed its self-test, looked at once when the page is first armed", async () => {
  assert.deepEqual(D.OPUS, { codec: "opus", sampleRate: 16000, numberOfChannels: 1, bitrate: 24000 });
  const cases: [string, any, boolean][] = [
    ["an encoder that passes", {}, true],
    ["a configuration it does not support", { supported: false }, false],
    ["a check that throws", { throwsSupport: true }, false],
    ["an encoder that gives no packet", { silent: true }, false],
    ["an encoder that cannot be configured", { broken: true }, false],
  ];
  for (const [name, over, asks] of cases) {
    const fake = fakeOpus(over);
    const page = fakePage({ opus: fake });
    assert.deepEqual([fake.log.supports, fake.made.length], [0, 0], name + ": nothing is looked at as the page loads");
    page.wiring.setOn(true);
    await settle();
    assert.equal(fake.log.supports, 1, name);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.equal(page.board.urls()[0], "/speech/start?box=b1&hold=1" + (asks ? "&audio=opus" : ""), name);
    // looked at once: off and on again is no second check
    page.keyup(key(" "));
    await settle();
    page.wiring.setOn(false);
    page.wiring.setOn(true);
    await settle();
    assert.equal(fake.log.supports, 1, name + ": once for the page");
    if (!asks) continue;
    // 60 ms of silence, through a configured encoder of the page's own, flushed and put away
    assert.deepEqual(fake.configs[0], D.OPUS);
    assert.deepEqual([fake.fed[0].format, fake.fed[0].sampleRate, fake.fed[0].numberOfChannels, fake.fed[0].numberOfFrames, fake.fed[0].timestamp],
      ["s16", 16000, 1, 960, 0]);
    assert.equal(fake.fed[0].closed, true);
    assert.deepEqual([fake.made[0].flushes, fake.made[0].closes], [1, 1], "the self-test's encoder is closed");
  }
  // a hold that comes before the check has an answer asks for none, and so does one before the
  // listening's encoder is made, which waits until the page is idle: SPARE_MS after it is over
  const fake = fakeOpus();
  const early = fakePage({ opus: fake });
  early.wiring.setOn(true);
  early.keydown(key(" "));
  early.clock.advance(D.HOLD_MS);
  assert.equal(early.board.urls()[0], "/speech/start?box=b1&hold=1", "the check has not answered yet");
  await settle();
  assert.equal(fake.made.length, 1, "the check answered while it listened: only the self-test's encoder is made");
  early.keyup(key(" "));
  await settle();
  early.keydown(key(" "));
  early.clock.advance(D.HOLD_MS);
  await settle();
  early.keyup(key(" "));
  await settle();
  early.clock.advance(D.SPARE_MS);
  early.keydown(key(" "));
  early.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(startUrls(early.board),
    ["/speech/start?box=b1&hold=1", "/speech/start?box=b1&hold=1", "/speech/start?box=b1&hold=1&audio=opus"]);
  // ok says what the check found and that an encoder is ready, false until then
  const clock = fakeClock();
  const probe = D.opusEncoder({ AudioEncoder: fakeOpus().AudioEncoder, AudioData: fakeOpus().AudioData } as any, clock);
  assert.equal(probe.ok(), false);
  assert.equal(await probe.check(), true);
  assert.equal(probe.ok(), true);
});

test("an Opus listening ends on silence and keeps going on a voice as a 16-bit one does: the level is read before the encoder", async () => {
  const fake = fakeOpus();
  const quiet: any = reporting({ opus: fake, reply: opusStart });
  assert.equal(await quiet.opus.check(), true);
  quiet.start();
  await settle();
  assert.equal(quiet.board.urls()[0], "/speech/start?box=b1&hold=1&audio=opus");
  await runSession(quiet, D.SILENT_MS - 10000, QUIET);
  assert.equal(quiet.talk.state(), "listening", "not yet");
  await runSession(quiet, 10000, QUIET);
  await settle();
  assert.equal(quiet.talk.state(), "idle");
  assert.deepEqual(quiet.notes, [DRAFTS.silence]);
  assert.equal(quiet.reports[0].by, "silence");
  assert.equal(quiet.mic.closed, 1);
  const voiced: any = oneSession({ opus: fake, reply: opusStart });
  assert.equal(await voiced.opus.check(), true);
  voiced.start();
  await settle();
  await runSession(voiced, 6 * 60 * 1000);
  assert.equal(voiced.talk.state(), "listening", "a voice runs past five minutes on Opus");
  assert.deepEqual(voiced.notes, []);
});

test("a board that answers audio: opus is sent length-led packets, oldest first, at most PIECE_MAX of audio a piece, from the encoder fed the 16 kHz audio", async () => {
  const fake = fakeOpus();
  const s: any = oneSession({ opus: fake, reply: opusStart });
  assert.equal(await s.opus.check(), true);
  s.start();
  await settle();
  assert.equal(s.board.urls()[0], "/speech/start?box=b1&hold=1&audio=opus");
  assert.equal(fake.made.length, 2, "the self-test's encoder and the listening's own, made before it");
  const encoder = fake.made[1];
  assert.deepEqual(fake.configs[1], D.OPUS);
  s.push(1600);
  s.push(1600);
  s.push(800);                      // 200 ms and a half: 12 whole packets and 160 samples
  s.clock.advance(D.PIECE_MS);
  await settle();
  let posts = opusAudioPosts(s.board);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, "/speech/audio?session=s1&got=0&seq=0");
  assert.ok(posts[0].body instanceof ArrayBuffer);
  assert.equal(encoder.emitted.length, 5 + 12, "the WARM_MS of silence it was made with, then the listening's");
  assert.deepEqual(packetsOf(posts[0].body), packetList(encoder.emitted), "every packet, oldest first, each led by its length");
  // the encoder was fed 16 kHz 16-bit mono, each piece stamped in microseconds from the samples before it, and each put away
  const data = fake.fed.slice(1);
  assert.deepEqual(data.map((d: any) => [d.format, d.sampleRate, d.numberOfChannels, d.numberOfFrames, d.timestamp, d.closed]),
    [["s16", 16000, 1, 1600, 0, true], ["s16", 16000, 1, 1600, 100000, true], ["s16", 16000, 1, 1600, 200000, true],
     ["s16", 16000, 1, 800, 300000, true]]);
  assert.ok(data[0].data.every((n: number) => n === 0), "the first is the silence");
  s.push(1600);
  s.clock.advance(D.PIECE_MS);
  await settle();
  posts = opusAudioPosts(s.board);
  assert.deepEqual(posts.flatMap((p: any) => packetsOf(p.body)), packetList(encoder.emitted), "the next piece goes on where the last stopped");
  // a backlog gathered before a post goes in pieces of at most PIECE_MAX of audio (640 bytes a packet), in order
  const more: any = oneSession({ opus: fake, reply: opusStart });
  await more.opus.check();
  more.start();
  await settle();
  more.push(40000);                 // 125 packets, 2.5 s
  more.clock.advance(D.PIECE_MS);
  await settle();
  const sizes = opusAudioPosts(more.board).map((p: any) => packetsOf(p.body).length);
  assert.deepEqual(sizes, [Math.floor(D.PIECE_MAX / 640), 5 + 125 - Math.floor(D.PIECE_MAX / 640)]);
  assert.deepEqual(opusAudioPosts(more.board).flatMap((p: any) => packetsOf(p.body)), packetList(fake.made.at(-1).emitted));
});

test("a board that answers without audio is sent 16-bit audio, although the page asked", async () => {
  const fake = fakeOpus();
  const s: any = oneSession({ opus: fake, reply: (url: string) => (url.startsWith("/speech/start") ? { status: 200, data: { session: "s1", hold: 120 } } : undefined) });
  await s.opus.check();
  s.start();
  await settle();
  assert.equal(s.board.urls()[0], "/speech/start?box=b1&hold=1&audio=opus", "it asked");
  s.push(1600);
  s.push(1600);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(opusAudioPosts(s.board)[0].body.byteLength, 3200 * 2, "the samples, as they always were");
  assert.equal(fake.made.length, 2, "the self-test's encoder and the one made for a listening");
  assert.equal(fake.fed.length, 2, "nothing of the listening went to it");
  s.talk.end("release");
  await settle();
  assert.equal(s.talk.state(), "idle");
  // it stays ready for the next listening, and none is made in its place
  assert.equal(s.opus.ok(), true);
  s.clock.advance(D.SPARE_MS);
  assert.deepEqual([fake.made.length, fake.made[1].closes], [2, 0]);
});

test("at the release the encoder is flushed and the packets it gives are in the end post, which goes last", async () => {
  const fake = fakeOpus({ lag: 1 });
  const s: any = oneSession({ opus: fake, reply: (url: string) => {
    if (url.startsWith("/speech/start")) return opusStart(url);
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "Ship it." }], done: true } };
    return undefined;
  } });
  await s.opus.check();
  s.start();
  await settle();
  const encoder = fake.made[1];
  s.push(1600);                     // 5 packets, after the 5 of its silence, the last held back by the encoder
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(encoder.emitted.length, 9);
  assert.equal(packetsOf(opusAudioPosts(s.board)[0].body).length, 9);
  s.push(1600);
  assert.equal(encoder.emitted.length, 14);
  s.talk.end("release");
  await settle();
  assert.equal(encoder.flushes, 1);
  assert.equal(encoder.emitted.length, 15, "the flush gave the last packet");
  const posts = opusBodyPosts(s.board);
  assert.deepEqual(posts.map((p: any) => p.url), ["/speech/audio?session=s1&got=0&seq=0", "/speech/end?session=s1&got=0&seq=1"]);
  assert.deepEqual(posts.flatMap((p: any) => packetsOf(p.body)), packetList(encoder.emitted), "every packet went, once, in order");
  assert.deepEqual(packetsOf(posts[1].body).at(-1), [...encoder.emitted.at(-1)!], "the flushed packet is in the end post");
  assert.equal(encoder.closes, 1);
  assert.deepEqual(s.compose.words(), ["Ship it."]);
  assert.equal(s.talk.state(), "idle");
  assert.deepEqual(s.notes, []);
});

test("a flush that never answers lets the end go after FLUSH_MS, and an answer that comes while the encoder is flushed does not send the end first", async () => {
  // a flush that never answers
  const never = fakeOpus({ lag: 1, flush: (e: any) => (e.index === 0 ? Promise.resolve() : new Promise(() => {})) });
  const s: any = oneSession({ opus: never, reply: opusStart });
  await s.opus.check();
  s.start();
  await settle();
  s.push(1600);
  s.talk.end("release");
  s.clock.advance(D.FLUSH_MS - 1);
  await settle();
  assert.deepEqual(opusBodyPosts(s.board).map((p: any) => p.url), [], "the end waits for the encoder");
  s.clock.advance(1);
  await settle();
  assert.deepEqual(opusBodyPosts(s.board).map((p: any) => p.url), ["/speech/end?session=s1&got=0&seq=0"]);
  assert.equal(packetsOf(opusBodyPosts(s.board)[0].body).length, 9, "what it had given");
  assert.equal(s.talk.state(), "idle");
  // a flush that answers late: an audio post answered meanwhile does not send the end
  const flush = deferred(), held = deferred();
  const slow = fakeOpus({ lag: 1, flush: (e: any) => (e.index === 0 ? Promise.resolve() : flush.promise) });
  const t: any = oneSession({ opus: slow, reply: (url: string) => (url.startsWith("/speech/audio") ? held.promise : opusStart(url)) });
  await t.opus.check();
  t.start();
  await settle();
  t.push(1600);
  t.clock.advance(D.PIECE_MS);      // the first piece is posted and waits for its answer
  await settle();
  t.push(1600);
  t.talk.end("release");
  held.resolve({ status: 200, data: { events: [] } });
  await settle();
  assert.deepEqual(opusBodyPosts(t.board).map((p: any) => p.url), ["/speech/audio?session=s1&got=0&seq=0"], "answered, and still no end");
  flush.resolve(undefined);
  await settle();
  assert.deepEqual(opusBodyPosts(t.board).map((p: any) => p.url),
    ["/speech/audio?session=s1&got=0&seq=0", "/speech/end?session=s1&got=0&seq=1"]);
  assert.deepEqual(opusBodyPosts(t.board).flatMap((p: any) => packetsOf(p.body)), packetList(slow.made[1].emitted));
});

test("an encoder that fails mid-hold ends the listening as a dropped connection does and keeps the words, and the next hold asks for no Opus", async () => {
  const words = (url: string) => (url.startsWith("/speech/audio") ? { status: 200, data: { events: [{ kind: "update", text: "so the", n: 1 }] } } : opusStart(url));
  for (const how of ["error", "throw"]) {
    const fake = fakeOpus();
    const s: any = oneSession({ opus: fake, reply: words });
    await s.opus.check();
    s.start();
    await settle();
    s.push(1600);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.deepEqual(s.compose.faint().slice(-1), ["so the"], how);
    if (how === "error") fake.made[1].init.error(new Error("encoding failed"));
    else { fake.made[1].encode = () => { throw new Error("encoding failed"); }; s.push(1600); }
    await settle();
    assert.equal(s.talk.state(), "idle", how + ": the listening is over");
    assert.deepEqual(s.compose.words(), ["so the"], how + ": the words that came stay");
    assert.deepEqual(s.notes, [DRAFTS.dropped], how);
    assert.equal(fake.made[1].closes, 1, how + ": the encoder is put away");
    assert.ok(s.board.urls().some((u: string) => u.startsWith("/speech/end?") && u.endsWith("&skip=1")), how + ": the board is told");
    s.start();
    await settle();
    assert.deepEqual(startUrls(s.board), ["/speech/start?box=b1&hold=1&audio=opus", "/speech/start?box=b1&hold=1"], how + ": the next hold is 16-bit");
    s.push(1600);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(opusAudioPosts(s.board).at(-1).body.byteLength, 3200, how);
    assert.equal(fake.made.length, 2, how + ": no encoder made for it");
  }
});

test("the board saying it could not decode (kind audio), or refusing a piece of packets, ends the listening as dropped, and the next hold asks for no Opus; a provider's failure does not", async () => {
  const cases: [string, any, boolean][] = [
    ["kind audio", { status: 200, data: { events: [{ kind: "update", text: "so the", n: 1 }], error: "audio" } }, true],
    ["a refused piece", { status: 400, data: { error: "audio comes in whole Opus packets" } }, true],
    ["a provider's failure", { status: 200, data: { events: [], error: "failed" } }, false],
  ];
  for (const [name, answer, off] of cases) {
    const fake = fakeOpus();
    const s: any = oneSession({ opus: fake, reply: (url: string) => (url.startsWith("/speech/audio") ? answer : opusStart(url)) });
    await s.opus.check();
    s.start();
    await settle();
    s.push(1600);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(s.talk.state(), "idle", name);
    assert.equal(s.notes.length, 1, name);
    assert.equal(s.notes[0], name === "a provider's failure" ? DRAFTS.failed : DRAFTS.dropped, name);
    if (name === "kind audio") assert.deepEqual(s.compose.words(), ["so the"], "the words that came stay");
    s.clock.advance(D.SPARE_MS);
    s.start();
    await settle();
    assert.equal(startUrls(s.board)[1], "/speech/start?box=b1&hold=1" + (off ? "" : "&audio=opus"), name);
  }
});

test("loudness and the record button's red behave with Opus audio as with 16-bit audio", async () => {
  const LOUD = 2 * Math.pow(10, D.LOUD_DB / 20);
  const reds = async (opus: boolean) => {
    const fake = opus ? fakeOpus() : undefined;
    const page = fakePage({ platform: "phone", frames: true, reduced: false, opus: fake, reply: opus ? opusStart : undefined });
    page.wiring.setOn(true);
    await settle();
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.equal(page.board.urls()[0], "/speech/start?box=b1&hold=1" + (opus ? "&audio=opus" : ""));
    const out: string[] = [];
    for (const loud of [LOUD, LOUD / 100, 0]) {
      const data = new Float32Array(4800);
      for (let i = 0; i < data.length; i++) data[i] = i % 2 ? -loud : loud;
      for (const node of page.audio.nodes) if (node.port.onmessage) node.port.onmessage({ data });
      for (let i = 0; i < 12; i++) { page.win.paint(); out.push(page.clip.style.props["--fill"]); }
    }
    assert.ok(page.clip.classList.contains("rec"));
    if (fake) assert.ok(fake.fed.length > 1 && fake.made.length === 2, "the encoder was fed");
    return out;
  };
  const raw = await reds(false), compressed = await reds(true);
  assert.deepEqual(compressed, raw);
  assert.ok(Number(raw[11]) > 0.3, "and it does move");
});

test("the encoder a listening takes is made beforehand, only while the page is idle, from WARM_MS of silence, and handed over with the packets it gave", async () => {
  const fake = fakeOpus();
  const clock = fakeClock();
  let busy = true;
  const opus = D.opusEncoder({ AudioEncoder: fake.AudioEncoder, AudioData: fake.AudioData } as any, clock, () => !busy);
  assert.equal(await opus.check(), true);
  assert.deepEqual([fake.made.length, opus.ok()], [1, false], "not idle: only the self-test's encoder");
  clock.advance(D.SPARE_MS);
  assert.equal(fake.made.length, 1, "still not idle");
  busy = false;
  clock.advance(D.SPARE_MS);
  assert.deepEqual([fake.made.length, opus.ok()], [2, true], "made once the page is idle, and ready");
  assert.deepEqual([fake.fed[1].numberOfFrames, fake.fed[1].timestamp], [16000 * D.WARM_MS / 1000, 0]);
  assert.ok(fake.fed[1].data.every((n: number) => n === 0), "silence");
  assert.deepEqual(fake.configs[1], D.OPUS);
  // taken: the packets of its silence come first, at once, then the listening's own
  const got: number[][] = [];
  const run = opus.take((bytes: Uint8Array) => got.push([...bytes.subarray(2)]), () => {});
  assert.deepEqual(got, packetList(fake.made[1].emitted), "the packets it gave before it was taken");
  assert.equal(got.length, 5);
  assert.equal(opus.ok(), false, "none is ready once it is taken");
  assert.throws(() => opus.take(() => {}, () => {}), /no Opus encoder is ready/);
  run.encode(new Int16Array(640));
  assert.equal(got.length, 7, "then what it is fed");
  // none is made while a listening is open; the next one SPARE_MS after it is over
  opus.listening(true);
  clock.advance(5 * D.SPARE_MS);
  assert.equal(fake.made.length, 2);
  opus.listening(false);
  clock.advance(D.SPARE_MS - 1);
  assert.equal(fake.made.length, 2);
  clock.advance(1);
  assert.deepEqual([fake.made.length, opus.ok()], [3, true]);
  // one that fails while it waits is not ready, and is put away and made anew after the next listening
  fake.made[2].init.error(new Error("gone"));
  assert.equal(opus.ok(), false);
  opus.listening(true);
  opus.listening(false);
  clock.advance(D.SPARE_MS);
  assert.deepEqual([fake.made.length, fake.made[2].closes, opus.ok()], [4, 1, true]);
  // a ready one is kept, however many listenings end
  opus.listening(true);
  opus.listening(false);
  clock.advance(D.SPARE_MS);
  assert.equal(fake.made.length, 4);
  // an encoder that fails after it is taken tells the listening
  const errors: unknown[] = [];
  opus.take(() => {}, error => errors.push(error));
  fake.made[3].init.error(new Error("encoding failed"));
  assert.equal(errors.length, 1);
});

test("on a page, the next listening's encoder is made SPARE_MS after a hold is over, never while the microphone's audio runs, and a hold before it is ready asks for no Opus", async () => {
  const fake = fakeOpus();
  const page = fakePage({ opus: fake, reply: opusStart });
  page.wiring.setOn(true);
  await settle();
  assert.equal(fake.made.length, 2, "the self-test's and the first listening's, as the page is armed");
  const hold = async () => {
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.keyup(key(" "));
    await settle();
  };
  await hold();
  assert.equal(startUrls(page.board)[0], "/speech/start?box=b1&hold=1&audio=opus");
  // too soon after it: no encoder is ready, and the hold asks for none
  await hold();
  assert.equal(startUrls(page.board)[1], "/speech/start?box=b1&hold=1");
  assert.equal(fake.made.length, 2);
  // the microphone's audio going (a press that may become a hold) keeps it from being made
  for (const c of page.audio.contexts) c.state = "running";
  page.clock.advance(D.SPARE_MS);
  assert.equal(fake.made.length, 2, "not while the microphone's audio runs");
  for (const c of page.audio.contexts) c.state = "suspended";
  page.clock.advance(D.SPARE_MS);
  assert.equal(fake.made.length, 3, "made once it is at rest");
  await hold();
  assert.equal(startUrls(page.board)[2], "/speech/start?box=b1&hold=1&audio=opus");
});

// ---- how each hold ended, for the board's log ----------------------------------------

// one hold on the stand-ins, the reports it made written down
function reporting(over: any = {}) {
  const reports: any[] = [];
  const s = oneSession({ ...over, report: (r: any) => reports.push(r) });
  return { ...s, reports };
}

test("a hold that sent sound reports one sent, with how long it lasted and how long the microphone took", async () => {
  const s = reporting();
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.clock.advance(1000);
  s.talk.end("release");
  await settle();
  assert.equal(s.reports.length, 1, "one report for the hold");
  assert.deepEqual(s.reports[0], { device: "board", end: "sent", by: "release", kind: "", err: "",
    held: D.PIECE_MS + 1000, mic: 0, idle: false, pieces: 1 });
});

test("a hold that listened and sent no sound reports opened", async () => {
  const s = reporting();
  s.start();
  await settle();
  s.clock.advance(300);
  s.talk.end("release");
  await settle();
  assert.equal(s.reports.length, 1);
  assert.equal(s.reports[0].end, "opened");
  assert.equal(s.reports[0].pieces, 0);
});

test("a hold let go before its first piece went, its sound all going with the end, reports sent", async () => {
  const s = reporting();
  s.start();
  await settle();
  s.push(3200);
  s.clock.advance(D.PIECE_MS - 50);
  s.talk.end("release");
  await settle();
  const posted = s.board.asked.filter((e: any) => e.url.startsWith("/speech/"));
  assert.deepEqual(posted.map((e: any) => e.url.split("?")[0]), ["/speech/start", "/speech/end"], "no piece before the end");
  assert.equal(posted[1].body.byteLength, 3200 * 2, "the end carries the sound");
  assert.equal(s.reports.length, 1);
  assert.equal(s.reports[0].end, "sent");
  assert.equal(s.reports[0].pieces, 1);
});

test("a hold let go before the microphone opened reports early, and asked when the microphone took ASK_MS or more", async () => {
  for (const [wait, end] of [[400, "early"], [D.ASK_MS + 500, "asked"]] as const) {
    const open = deferred();
    const s = reporting({ mic: () => open.promise });
    s.start();
    await settle();
    s.clock.advance(100);
    s.talk.end("release");
    s.clock.advance(wait - 100);
    open.resolve(s.mic);
    await settle();
    assert.equal(s.reports.length, 1, end + ": one report");
    assert.equal(s.reports[0].end, end);
    assert.equal(s.reports[0].by, "release");
    assert.equal(s.reports[0].held, 100, "the hold lasted until it was let go");
    assert.equal(s.reports[0].mic, wait, "the microphone's own time");
    assert.equal(s.reports[0].pieces, 0);
  }
});

test("a refused microphone reports denied with the error's name, and another failure reports error", async () => {
  for (const [name, end, kind] of [["NotAllowedError", "denied", "blocked"], ["NotFoundError", "error", "quiet"]] as const) {
    const s = reporting({ mic: async () => { throw Object.assign(new Error("no"), { name }); } });
    s.start();
    await settle();
    assert.equal(s.reports.length, 1, name + ": one report");
    assert.equal(s.reports[0].end, end);
    assert.equal(s.reports[0].err, name);
    assert.equal(s.reports[0].kind, kind);
    assert.equal(s.reports[0].mic, -1, "no microphone opened");
  }
});

test("a board that ends the listening with no hold ending it reports error with its kind", async () => {
  const s = reporting({ reply: (url: string) => (url.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) });
  s.start();
  await settle();
  assert.equal(s.reports.length, 1);
  assert.equal(s.reports[0].end, "error");
  assert.equal(s.reports[0].kind, "no-key");
  assert.equal(s.reports[0].by, "");
});

test("the report says whether the page had been idle IDLE_MS before the hold, and a hold resets it", async () => {
  const wall = { at: 1000 };
  const s = reporting({ wall });
  const hold = async () => {
    s.start();
    await settle();
    s.talk.end("release");
    await settle();
  };
  wall.at += D.IDLE_MS - 1;
  await hold();
  wall.at += 5000;
  await hold();
  wall.at += D.IDLE_MS;
  await hold();
  assert.deepEqual(s.reports.map((r: any) => r.idle), [false, false, true]);
});

test("a report that throws breaks nothing, and a session with none reports nothing", async () => {
  const s = oneSession({ report: () => { throw new Error("broken"); } });
  s.start();
  await settle();
  s.talk.end("release");
  await settle();
  assert.equal(s.talk.state(), "idle");
  const quiet = oneSession();
  quiet.start();
  await settle();
  quiet.talk.end("release");
  await settle();
  assert.equal(quiet.talk.state(), "idle");
});

test("on a page every hold posts one /speech/hold with its fields in the query and none of its words", async () => {
  const page = fakePage({ reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.keyup(key(" "));
  await settle();
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const posts = page.board.asked.filter((e: any) => e.url.startsWith("/speech/hold"));
  assert.equal(posts.length, 1);
  // today's fields first, then what the page read of the hold (the microphone's own, and phrases): the
  // fields it carries are named in "a hold's report url carries every new field in its fixed order"
  assert.match(posts[0].url, /^\/speech\/hold\?device=board&end=opened&by=[a-z]+&held=\d+&mic=\d+&pieces=0(&[a-z_]+=[a-z0-9.-]+)+$/);
  assert.equal(posts[0].body, undefined, "no body");
  // the phone's, as its url reads; the Mac app (window.facilitatorApp) says app
  assert.equal(D.holdReportUrl({ device: "phone", end: "early", by: "release", kind: "", err: "", held: 90, mic: -1, idle: true, pieces: 0 }),
    "/speech/hold?device=phone&end=early&by=release&held=90&idle=1&pieces=0");
  const app = fakePage({ reply: () => undefined });
  (app.win as any).facilitatorApp = {};
  app.wiring.setOn(true);
  app.keydown(key(" "));
  app.clock.advance(D.HOLD_MS);
  await settle();
  app.keyup(key(" "));
  await settle();
  app.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  assert.ok(app.board.asked.some((e: any) => e.url.startsWith("/speech/hold?device=app&")));
});

test("a page that names its device reports it: the Mac's narrow view is the app, an iPhone the phone", async () => {
  // device is the page's own word: the narrow view runs the phone page (platform phone) inside the Mac's window
  const cases: [string, any, boolean, string][] = [
    ["the iPhone's page", { platform: "phone" }, false, "phone"],
    ["the Mac's narrow view", { platform: "phone", hooks: { device: "app" } }, false, "app"],
    ["the Mac's narrow view, whatever the window says", { platform: "phone", hooks: { device: "app" } }, true, "app"],
    ["the Mac's board page in a browser", { platform: "mac" }, false, "board"],
    ["the Mac's board page in the app", { platform: "mac" }, true, "app"],
  ];
  for (const [name, over, inApp, device] of cases) {
    const page = fakePage({ ...over, reply: () => undefined });
    if (inApp) (page.win as any).facilitatorApp = {};
    page.wiring.setOn(true);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.keyup(key(" "));
    await settle();
    page.clock.advance(D.KEYS_TAIL_MS);
    await settle();
    const posts = page.board.asked.filter((e: any) => e.url.startsWith("/speech/hold"));
    assert.equal(posts.length, 1, name);
    assert.ok(posts[0].url.startsWith("/speech/hold?device=" + device + "&"), name + ": " + posts[0].url);
  }
});

// ---- what a hold reads of itself, so that a hold that heard nothing says why ---------------

// a phone with an audio session makes the on sound before it asks for the microphone, which is asked
// for once the sound is over: the sound is 0.25 s long
const PHONE_LEAD_MS = 300;

// the hold reports a page posted, each as its query: whole numbers as numbers, the rest as words
const holdPosts = (page: any) => page.board.asked.filter((e: any) => e.url.startsWith("/speech/hold"));
const queryOf = (url: string) => {
  const out: Record<string, string | number> = {};
  for (const [name, value] of new URL("http://board" + url).searchParams) out[name] = /^\d+$/.test(value) ? Number(value) : value;
  return out;
};
const reportOf = (page: any, which = holdPosts(page).length - 1) => queryOf(holdPosts(page)[which].url);
// a page with its hold on and the microphone open (a space held to a hold), for a test to move the
// clock and feed, and then let go of
// (over.session: the phone's audio session, on the page before the hold; the Mac has none)
async function openHold(over: any = {}) {
  const { session, ...made } = over;
  const page = fakePage(made);
  if (session) page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  // a phone with an audio session makes the on sound first and asks for the microphone once it is over
  if (session && made.platform === "phone") { page.clock.advance(PHONE_LEAD_MS); await settle(); }
  return page;
}
// letting go of the space, and then the KEYS_TAIL_MS a Space hold's report waits for the key's next press
const letGo = async (page: any) => { page.keyup(key(" ")); await settle(); page.clock.advance(D.KEYS_TAIL_MS); await settle(); };
// what the worklet hands the page: a frame of audio (feed), or its word about itself (any other data)
const feed = (page: any, data: any) => { for (const node of page.audio.nodes) if (node.port.onmessage) node.port.onmessage({ data }); };
// 100 ms of a square wave whose root mean square is `loud`
const square = (loud: number) => {
  const data = new Float32Array(4800);
  for (let i = 0; i < data.length; i++) data[i] = i % 2 ? -loud : loud;
  return data;
};
// a frame whose loudness is half way up the record button's scale
const HALF_WAY = () => Math.pow(10, (D.QUIET_DB + D.LOUD_DB) / 40);
// the phone's audio session with a state and the page's listeners on it, which it writes down; every
// type set on it is written down too (sets), since a report only reads it
function sessionStandIn(type = "play-and-record", state: string | null = "active") {
  const kept: { type: string; fn: () => void }[] = [], sets: string[] = [];
  const session: any = {
    kept, sets, state: state === null ? undefined : state,
    get type() { return type; },
    set type(value: string) { type = value; sets.push(value); },
    addEventListener(name: string, fn: () => void) { kept.push({ type: name, fn }); },
    removeEventListener(name: string, fn: () => void) {
      const at = kept.findIndex(k => k.type === name && k.fn === fn);
      if (at >= 0) kept.splice(at, 1);
    },
    turn(to: string) { session.state = to; for (const k of [...kept]) if (k.type === "statechange") k.fn(); },
  };
  return session;
}

test("a hold whose context never draws reports a still clock, the wakes it made and starts the phone never answered", async () => {
  // as the Mac's page and as the phone's, which has an audio session
  for (const platform of ["mac", "phone"]) {
    const page = await openHold({ platform, neverStarts: true, session: platform === "phone" ? sessionStandIn() : undefined });
    page.clock.advance(2000);
    await settle();
    await letGo(page);
    assert.equal(holdPosts(page).length, 1, platform);
    const r = reportOf(page);
    assert.equal(r.end, "opened", platform);
    // the state the context was in as the microphone answered and as it closed, and the clock that never moved
    assert.deepEqual([r.ctx, r.ctx_end, r.clock, r.frames, r.still], ["suspended", "suspended", 0, 0, 0], platform);
    // four looks, each finding the clock still, each asking for a start that the phone never answered
    assert.deepEqual([r.wakes, r.woke, r.resumes, r.resumed], [4, 0, 4, 0], platform);
    assert.equal(r.gap, 2000, platform + ": two seconds with no frame, from open to close");
    for (const name of ["first", "loud", "calls", "bare"]) assert.ok(!(name in r), platform + ": " + name + " is left out: no frame came and the audio thread never said a word");
    assert.equal(r.rate, 48000, platform);
    assert.equal(r.sess_type, platform === "phone" ? "play-and-record" : undefined, platform);
  }
  // the same hold with a context that draws once it is asked: the restart the phone did answer
  const drawing = await openHold();
  drawing.audio.contexts[0].stall();
  drawing.clock.advance(500);
  await settle();
  assert.equal(drawing.audio.contexts[0].suspends, 1, "the stalled clock was stopped");
  drawing.clock.advance(1500);
  await settle();
  await letGo(drawing);
  const d = reportOf(drawing);
  assert.equal(d.wakes, 1, "one look found it still");
  assert.equal(d.woke, 1, "and the next found the clock moving again");
  assert.equal(d.resumes, 1);
  assert.equal(d.resumed, 1);
});

test("a hold whose context draws but whose capture step gets no input reports every call bare and no frames", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = await openHold({ platform, session: platform === "phone" ? sessionStandIn() : undefined });
    feed(page, { calls: 0, bare: 0 });
    page.clock.advance(1000);
    feed(page, { calls: 375, bare: 375 });
    page.clock.advance(1000);
    feed(page, { calls: 750, bare: 750 });
    await letGo(page);
    const r = reportOf(page);
    assert.deepEqual([r.calls, r.bare], [750, 750], platform + ": as it last reported them");
    assert.deepEqual([r.frames, r.still, r.clock], [0, 0, 2000], platform + ": the clock moved the two seconds, and no frame came");
    assert.deepEqual([r.wakes, r.woke, r.resumes, r.resumed], [0, 0, 0, 0], platform);
    assert.deepEqual([r.ctx, r.ctx_end], ["suspended", "running"], platform + ": the context was asked to run as the microphone opened");
    assert.ok(!("first" in r) && !("loud" in r), platform);
  }
});

test("a hold's frames report their count, the first one's time, the longest gap, the loudest level and the silent ones", async () => {
  for (const platform of ["mac", "phone"]) {
    const page = await openHold({ platform, session: platform === "phone" ? sessionStandIn() : undefined });
    page.clock.advance(400);
    feed(page, new Float32Array(4800));
    page.clock.advance(100);
    feed(page, square(HALF_WAY()));
    page.clock.advance(1000);
    feed(page, new Float32Array(4800));
    page.clock.advance(300);
    await letGo(page);
    const r = reportOf(page);
    assert.equal(r.frames, 3, platform);
    assert.equal(r.first, 400, platform + ": from the microphone answering to the first frame");
    assert.equal(r.gap, 1000, platform + ": the longest stretch with none: more than the 400 before the first and the 300 after the last");
    assert.equal(r.loud, 50, platform + ": the loudest, on the record button's scale");
    assert.equal(r.still, 2, platform + ": the frames of pure digital silence");
    assert.equal(r.clock, 1800, platform);
  }
  // a hold that heard no frame for longer than any between them counts that stretch, from the last frame to the close
  const tail = await openHold();
  tail.clock.advance(100);
  feed(tail, square(HALF_WAY()));
  tail.clock.advance(2500);
  await letGo(tail);
  assert.deepEqual([reportOf(tail).first, reportOf(tail).gap, reportOf(tail).still], [100, 2500, 0]);
  // and the frames still reach the board as before
  const sent = tail.board.asked.filter((e: any) => /^\/speech\/(audio|end)\?/.test(e.url)).reduce((n: number, e: any) => n + (e.body ? e.body.byteLength : 0), 0);
  assert.equal(sent, 1600 * 2, "the 100 ms frame went to the board as 16 kHz audio");
});

test("a capture step that never says it exists leaves calls and bare out, and a processor error is counted", async () => {
  const page = await openHold();
  const node = page.audio.nodes[0];
  assert.equal(typeof node.onprocessorerror, "function", "a counting handler is on the node");
  node.onprocessorerror();
  node.onprocessorerror();
  // what is not a frame and not its word is let go of, and a frame is still taken
  for (const odd of [{ calls: 7 }, { bare: 7 }, { calls: "7", bare: "7" }, null, "stop", {}]) feed(page, odd);
  feed(page, square(HALF_WAY()));
  await letGo(page);
  const r = reportOf(page);
  assert.equal(r.perr, 2);
  assert.equal(r.frames, 1);
  assert.ok(!("calls" in r) && !("bare" in r), "calls and bare are left out");
  assert.equal(node.onprocessorerror, null, "the handler is taken off at close");
});

test("an interrupted context and a muted track are counted while the microphone is open", async () => {
  const page = await openHold({ trackRate: 44100 });
  const context = page.audio.contexts[0], track = page.audio.tracks[0];
  page.clock.advance(100);
  context.turn("interrupted");
  page.clock.advance(100);
  context.turn("running");
  page.clock.advance(100);
  context.turn("interrupted");
  track.mute();
  page.clock.advance(100);
  await letGo(page);
  const r = reportOf(page);
  assert.equal(r.ctx_int, 2, "two turns to interrupted, the one back to running not counted");
  assert.equal(r.ctx_end, "interrupted");
  assert.equal(r.mutes, 1);
  assert.deepEqual([r.track, r.track_end], ["live", "muted"], "the track as the microphone opened and as it closed, before it was stopped");
  assert.equal(r.mic_rate, 44100, "the track's own rate");
  assert.equal(r.rate, 48000, "and the context's");
  assert.equal(track.stopped, true);
  // a hold that sees none of it reads none of it
  const quiet = await openHold();
  await letGo(quiet);
  const q = reportOf(quiet);
  assert.deepEqual([q.ctx_int, q.mutes, q.track, q.track_end, q.ctx_end], [0, 0, "live", "live", "running"]);
});

test("on the phone the audio session's type and state at open and close are reported, and on the Mac they are left out", async () => {
  const session = sessionStandIn();
  const phone = fakePage({ platform: "phone" });
  phone.win.navigator.audioSession = session;
  phone.wiring.setOn(true);
  await settle();
  phone.keydown(key(" "));
  phone.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  assert.equal(session.kept.length, 1, "a listener on the session while the microphone is open");
  phone.clock.advance(100);
  session.turn("interrupted");
  phone.clock.advance(100);
  session.turn("active");
  phone.clock.advance(100);
  session.turn("interrupted");
  await letGo(phone);
  const p = reportOf(phone);
  assert.deepEqual([p.sess_type, p.sess, p.sess_end, p.sess_int], ["play-and-record", "active", "interrupted", 2]);
  assert.deepEqual(session.sets, [], "the audio session is only read, never set, by the report");
  assert.equal(session.kept.length, 0, "and the listener is gone at close");
  // a browser that gives the type and no state: only the type
  const typeOnly = sessionStandIn("ambient", null);
  const older = fakePage({ platform: "phone" });
  older.win.navigator.audioSession = typeOnly;
  older.wiring.setOn(true);
  await settle();
  older.keydown(key(" "));
  older.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
  await settle();
  await letGo(older);
  const o = reportOf(older);
  // the on sound took the audio for a moment (playback) before the microphone was asked for
  assert.equal(o.sess_type, "playback");
  for (const name of ["sess", "sess_end", "sess_int"]) assert.ok(!(name in o), name + " is left out where the browser gives no state");
  // the Mac: the chime's context, no audio session
  const mac = await openHold({ platform: "mac" });
  await letGo(mac);
  const m = reportOf(mac);
  for (const name of ["sess_type", "sess", "sess_end", "sess_int"]) assert.ok(!(name in m), name + " is left out on the Mac");
  assert.ok("ctx" in m && "clock" in m && "frames" in m, "and the rest of what it read is there");
});

test("an Opus hold reports the frames fed to its encoder and the packets it gave, not the warm-up's", async () => {
  const fake = fakeOpus();
  const page = fakePage({ platform: "phone", opus: fake, reply: opusStart });
  page.wiring.setOn(true);
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.equal(page.board.urls()[0], "/speech/start?box=b1&hold=1&audio=opus");
  for (let i = 0; i < 3; i++) {
    page.clock.advance(100);
    feed(page, square(HALF_WAY()));
  }
  await letGo(page);
  const r = reportOf(page);
  const taken = fake.made[1];
  assert.equal(r.enc_in, 3, "three frames fed to the encoder");
  assert.equal(taken.emitted.length, 5 + (r.enc_out as number), "the packets of its warm-up, 100 ms of silence, are not counted");
  assert.ok((r.enc_out as number) >= 13, "what it gave for the three frames: " + r.enc_out);
  assert.equal(r.frames, 3);
  // a hold that sends plain audio has no encoder to report
  const plain = await openHold();
  feed(plain, square(HALF_WAY()));
  await letGo(plain);
  assert.ok(!("enc_in" in reportOf(plain)) && !("enc_out" in reportOf(plain)));
});

test("since says how long ago the last microphone closed, and the page's first hold leaves it out", async () => {
  const s = reporting();
  const hold = async (listen = 300) => {
    s.start();
    await settle();
    s.clock.advance(listen);
    s.talk.end("release");
    await settle();
  };
  await hold();
  s.clock.advance(700);
  await hold();
  s.clock.advance(5000);
  await hold();
  assert.ok(!("since" in s.reports[0]), "the page's first hold has no microphone before it");
  assert.deepEqual([s.reports[1].since, s.reports[2].since], [700, 5000]);
  // a microphone that opened after its hold was given up is closed there, and counts as the last one
  const open = deferred(), stand = fakeMic();
  let asked = 0;
  const late = reporting({ mic: () => (asked++ ? Promise.resolve(stand.mic) : open.promise) });
  late.start();
  await settle();
  late.talk.end("hidden");
  late.clock.advance(D.OPEN_MS);
  await settle();
  assert.equal(late.talk.state(), "idle", "the hold gave up on a microphone that had not answered");
  late.clock.advance(2000);
  open.resolve(stand.mic);
  await settle();
  assert.equal(stand.mic.closed, 1, "the late microphone is closed at once");
  late.clock.advance(500);
  late.start();
  await settle();
  late.talk.end("release");
  await settle();
  assert.equal(late.reports[late.reports.length - 1].since, 500, "from the late microphone's closing");
});

test("shown says how long ago the page came on screen", async () => {
  const page = fakePage();
  page.wiring.setOn(true);
  await settle();
  page.clock.advance(5000);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  await letGo(page);
  assert.equal(reportOf(page, 0).shown, 5000 + D.HOLD_MS, "from the page armed on screen");
  // hidden, then shown again: the minute it was away is not counted
  page.doc.hidden = true;
  page.doc.fire("visibilitychange", {});
  page.clock.advance(60000);
  page.doc.hidden = false;
  page.doc.fire("visibilitychange", {});
  page.clock.advance(3000);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  await letGo(page);
  assert.equal(reportOf(page, 1).shown, 3000 + D.HOLD_MS, "from the page shown again");
  // and from the page shown out of the back-forward cache
  page.clock.advance(20000);
  page.win.fire("pageshow", {});
  page.clock.advance(2000);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  await letGo(page);
  assert.equal(reportOf(page, 2).shown, 2000 + D.HOLD_MS, "from the pageshow");
  // a page armed while it was out of sight has not been shown yet
  const away = fakePage();
  away.doc.hidden = true;
  away.wiring.setOn(true);
  away.keydown(key(" "));
  away.clock.advance(D.HOLD_MS);
  await settle();
  await letGo(away);
  assert.ok(!("shown" in reportOf(away)), "left out while it is not known");
});

test("phrases counts the finished phrases a hold put in, and a hold with sound and no words reports 0", async () => {
  // the board has words for the first hold only
  let heard = true;
  const page = fakePage({
    reply: (url: string) => (heard && url.startsWith("/speech/audio") && url.endsWith("seq=0")
      ? { status: 200, data: { events: [{ kind: "final", text: "hello there" }, { kind: "final", text: "  " }, { kind: "final", text: "again now" }] } }
      : undefined),
  });
  page.wiring.setOn(true);
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  feed(page, square(HALF_WAY()));
  page.clock.advance(D.PIECE_MS);
  await settle();
  await letGo(page);
  assert.deepEqual(page.compose.words().filter((words: string) => words.trim()), ["hello there", "again now"]);
  assert.equal(reportOf(page, 0).phrases, 2, "two finished phrases, the blank one not counted");
  // sound and no words: the problem is on the board or the provider's side, and the report says so
  heard = false;
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  feed(page, square(HALF_WAY()));
  feed(page, square(HALF_WAY()));
  page.clock.advance(D.PIECE_MS);
  await settle();
  await letGo(page);
  const r = reportOf(page, 1);
  assert.deepEqual([r.end, r.frames, r.phrases], ["sent", 2, 0]);
});

test("a microphone with no stats reports only today's fields and since, shown and phrases", async () => {
  const s = reporting({
    shownAt: () => 0,
    reply: (url: string) => (url.startsWith("/speech/audio") ? { status: 200, data: { events: [{ kind: "final", text: "one" }, { kind: "final", text: "two" }] } } : undefined),
  });
  const hold = async () => {
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    s.talk.end("release");
    await settle();
  };
  await hold();
  s.clock.advance(1000);
  await hold();
  const [first, second] = s.reports;
  assert.deepEqual(Object.keys(first).sort(), ["by", "device", "end", "err", "held", "idle", "kind", "mic", "phrases", "pieces", "shown"]);
  assert.deepEqual(Object.keys(second).sort(), ["by", "device", "end", "err", "held", "idle", "kind", "mic", "phrases", "pieces", "shown", "since"]);
  assert.equal(first.phrases, 2);
  assert.equal(second.since, 1000 + 0, "from the first hold's microphone closing");
  // the url carries those and no microphone's
  assert.ok(!/[?&](ctx|clock|frames|calls|track|sess|enc_in)/.test(D.holdReportUrl(second)));
  // and a hold with no words and no stats reports what it did before this change
  const bare = reporting();
  bare.start();
  await settle();
  bare.talk.end("release");
  await settle();
  assert.deepEqual(Object.keys(bare.reports[0]).sort(), ["by", "device", "end", "err", "held", "idle", "kind", "mic", "pieces"]);
});

test("stats that throw break neither the listening nor the report", async () => {
  // a microphone whose stats throw: the hold ends and reports what it did before
  const stand = fakeMic();
  let closed = 0;
  const s = reporting({ mic: async () => ({ frames: stand.mic.frames, close() { closed++; }, stats() { throw new Error("no stats"); } }) });
  s.start();
  await settle();
  stand.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.talk.end("release");
  await settle();
  assert.equal(s.talk.state(), "idle");
  assert.equal(closed, 1);
  assert.equal(s.reports.length, 1);
  assert.equal(s.reports[0].end, "sent");
  assert.deepEqual(Object.keys(s.reports[0]).sort(), ["by", "device", "end", "err", "held", "idle", "kind", "mic", "pieces"]);
  // a page whose browser refuses every read: no track, a context and an audio session that take no
  // listeners and answer nothing. It still listens, sends its audio and reports what it could read
  const session: any = { get type() { throw new Error("no type"); }, get state() { throw new Error("no state"); },
    addEventListener() { throw new Error("no events"); } };
  const page = fakePage({
    contextEventsThrow: true,
    getUserMedia: async () => {
      const track: any = { stopped: false, stop() { track.stopped = true; } };
      page.audio.tracks.push(track);
      return { getTracks: () => [track], getAudioTracks() { throw new Error("no tracks"); } };
    },
  });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  feed(page, square(HALF_WAY()));
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/audio")), "the audio still goes to the board");
  await letGo(page);
  assert.equal(page.audio.tracks[0].stopped, true, "and the microphone is still stopped");
  const r = reportOf(page);
  assert.equal(r.end, "sent");
  assert.deepEqual([r.frames, r.ctx, r.ctx_end], [1, "suspended", "running"], "what could be read is there");
  for (const name of ["track", "track_end", "mutes", "mic_rate", "ctx_int", "sess_type", "sess", "sess_end", "sess_int"])
    assert.ok(!(name in r), name + " could not be read, and is left out");
  // a stats that hands back nonsense is left out of the url
  assert.equal(D.holdReportUrl({ device: "board", end: "sent", by: "", kind: "", err: "", held: 1, mic: 0, idle: false, pieces: 1,
    clock: -5, frames: NaN, loud: Infinity, ctx: undefined } as any), "/speech/hold?device=board&end=sent&held=1&mic=0&pieces=1");
});

test("the listeners a hold adds to the kept context are gone once it closes, hold after hold", async () => {
  const session = sessionStandIn();
  const page = fakePage({ platform: "phone" });
  page.win.navigator.audioSession = session;
  page.wiring.setOn(true);
  await settle();
  let kept: any = null;
  for (let i = 0; i < 3; i++) {
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS + PHONE_LEAD_MS);
    await settle();
    const own = page.audio.contexts.filter((c: any) => c.kept.length > 0);
    assert.equal(own.length, 1, "hold " + i + ": one context carries the page's listener while the microphone is open");
    assert.equal(own[0].kept.length, 1);
    assert.equal(session.kept.length, 1);
    assert.equal(page.audio.tracks[i].kept.length, 1);
    kept = kept || own[0];
    assert.equal(own[0], kept, "the context is the one it kept");
    await letGo(page);
    for (const c of page.audio.contexts) assert.equal(c.kept.length, 0, "hold " + i + ": none left on a context");
    assert.equal(session.kept.length, 0);
    assert.equal(page.audio.tracks[i].kept.length, 0);
    assert.equal(page.audio.nodes[i].onprocessorerror, null);
    page.clock.advance(1000);
  }
  assert.equal(holdPosts(page).length, 3);
});

test("a hold's report url carries every new field in its fixed order and nothing else", () => {
  const all = {
    device: "phone", end: "opened", by: "release", kind: "", err: "", held: 1200, mic: 480, idle: true, pieces: 0,
    // in the wrong order on purpose: the url's order is the fixed one
    keys_cut: 3, keys_lead: 400, keys: "d0.r300.u3400", phrases: 2, enc_out: 70, enc_in: 14, sess_int: 1, sess_end: "interrupted", sess: "active", sess_type: "play-and-record",
    mutes: 1, track_end: "muted", track: "live", perr: 0, bare: 0, calls: 750, still: 1, loud: 57, gap: 620, first: 450,
    frames: 14, resumed: 2, resumes: 3, woke: 1, wakes: 3, mic_rate: 44100, rate: 48000, clock: 1500, ctx_int: 2,
    ctx_end: "running", ctx: "suspended", shown: 61000, since: 700,
    // never part of a report, whatever a microphone hands over
    label: "Test Microphone", deviceId: "device-id-0123456789", words: "hello",
  } as any;
  assert.equal(D.holdReportUrl(all),
    "/speech/hold?device=phone&end=opened&by=release&held=1200&mic=480&idle=1&pieces=0"
    + "&since=700&shown=61000&ctx=suspended&ctx_end=running&ctx_int=2&clock=1500&rate=48000&mic_rate=44100"
    + "&wakes=3&woke=1&resumes=3&resumed=2&frames=14&first=450&gap=620&loud=57&still=1&calls=750&bare=0&perr=0"
    + "&track=live&track_end=muted&mutes=1&sess_type=play-and-record&sess=active&sess_end=interrupted&sess_int=1"
    + "&enc_in=14&enc_out=70&phrases=2&keys=d0.r300.u3400&keys_lead=400&keys_cut=3");
  // whole numbers of 0 or more only: the rest are left out, and a fraction is rounded
  assert.equal(D.holdReportUrl({ device: "app", end: "sent", by: "", kind: "", err: "", held: 5, mic: -1, idle: false, pieces: 1,
    since: -1, shown: NaN, clock: Infinity, rate: 48000.4, frames: 0, loud: "57", ctx: "", track: undefined } as any),
  "/speech/hold?device=app&end=sent&held=5&pieces=1&rate=48000&frames=0");
});

test("a real hold's report carries no label, device id or words of a microphone", async () => {
  const page = await openHold({ platform: "phone" });
  feed(page, square(HALF_WAY()));
  await letGo(page);
  const url = holdPosts(page)[0].url;
  assert.ok(url.includes("&mic_rate=48000"), "the track's rate is read");
  assert.ok(!/Test|Built|device-id|0123456789/.test(decodeURIComponent(url)), url);
  assert.match(url, /^\/speech\/hold\?device=phone&end=sent&by=release&held=\d+&mic=\d+&pieces=\d+(&[a-z_]+=[a-z0-9.-]+)+$/);
});

test("the audio thread says it exists, how often it ran and how often with no input, about once a second, beside unchanged pieces", () => {
  for (const rate of [48000, 44100, 16000]) {
    const { capture, pieces, status, said } = worklet(rate);
    assert.deepEqual(status, [{ calls: 0, bare: 0 }], rate + " Hz: it says it exists as it is made");
    const every = Math.max(1, Math.round(rate / 128));
    const quantum = tone(440, rate, 128 / rate);
    // two seconds with input, then one with none
    const calls = 3 * every;
    for (let n = 1; n <= calls; n++) {
      assert.equal(capture.process(n <= 2 * every ? [[quantum]] : [[]]), true);
    }
    assert.deepEqual(status.map(one => one.calls), [0, 1, every, 2 * every, 3 * every], rate + " Hz: at its first call and every " + every);
    assert.deepEqual(status.map(one => one.bare), [0, 0, 0, 0, every], rate + " Hz: the calls with no input channel");
    assert.ok(said.every(count => count === 1), "a plain object, never transferred");
    // the pieces are the microphone's audio and nothing else, as before
    assert.equal(pieces.length, Math.floor(2 * every * quantum.length / Math.max(128, Math.round(rate / 10))), rate + " Hz");
    assert.ok(pieces.every(piece => piece instanceof Float32Array));
    // a message from the page stops it, and it says nothing more
    capture.port.onmessage();
    assert.equal(capture.process([[quantum]]), false);
    assert.equal(status.length, 5, rate + " Hz: nothing after the stop");
  }
  // every call reported when a second is no more than a call long
  const { capture, status } = worklet(100);
  capture.process([[new Float32Array(128)]]);
  capture.process([[new Float32Array(128)]]);
  assert.deepEqual(status.map(one => one.calls), [0, 1, 2]);
});

test("a microphone that fails to open takes the listeners its report added off the kept context, the audio session and the track", async () => {
  const session = sessionStandIn();
  const page = fakePage({ platform: "phone" });
  page.win.navigator.audioSession = session;
  // the browser refuses the capture step's node after the microphone answered
  page.win.AudioWorkletNode = class { constructor() { throw new Error("no capture step"); } };
  page.wiring.setOn(true);
  await settle();
  for (let i = 0; i < 2; i++) {
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    await letGo(page);
    assert.equal(page.audio.tracks[i].stopped, true, "hold " + i + ": the microphone is stopped");
    for (const c of page.audio.contexts) assert.equal(c.kept.length, 0, "hold " + i + ": none left on a context");
    assert.equal(session.kept.length, 0, "hold " + i + ": none left on the audio session");
    assert.equal(page.audio.tracks[i].kept.length, 0, "hold " + i + ": none left on the track");
    page.clock.advance(1000);
  }
  assert.equal(holdPosts(page).length, 2, "each hold still reports");
});

test("a number past the nine digits the board takes is left out of the report's url, and the rest still goes", () => {
  const base = { device: "board", end: "sent", by: "", kind: "", err: "", held: 1, mic: 0, idle: false, pieces: 1 };
  assert.equal(D.holdReportUrl({ ...base, since: 1000000000, shown: 999999999, clock: 999999999.6, frames: 3 } as any),
    "/speech/hold?device=board&end=sent&held=1&mic=0&pieces=1&shown=999999999&frames=3");
});

// ---- the Space key's trail in a hold's report ------------------------------------------------

// what the Space key did around a hold, as the report carries it: keys (runs of d keydowns whose repeat flag was
// false, r keydowns whose flag was true and u key ups, each with its time in ms from the hold's first keydown, and
// for a run of keydowns the time of its last and how many it was, joined by dots), keys_lead (the ms from that
// first keydown to the hold's start, which the microphone's time is counted from) and keys_cut
const spaceDown = (page: any, repeat = false) => page.keydown(key(" ", { repeat }));
const spaceUp = (page: any) => page.keyup(key(" "));
const reportsOf = (page: any) => holdPosts(page).map((e: any) => queryOf(e.url));

test("a Space hold's report says each Space keydown with its repeat flag and the key up, with times", async () => {
  const page = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  // openHold pressed Space at 0 and let the hold begin at HOLD_MS; the key repeats as a held key does, flagged
  page.clock.advance(100);
  spaceDown(page, true);
  page.clock.advance(100);
  spaceDown(page, true);
  page.clock.advance(800);
  spaceUp(page);
  await settle();
  assert.equal(holdPosts(page).length, 0, "the report waits for the key's next press");
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const [report] = reportsOf(page);
  assert.equal(holdPosts(page).length, 1);
  assert.equal(report.keys, "d0.r500-600-2.u1400");
  assert.equal(report.keys_lead, D.HOLD_MS, "the hold began HOLD_MS after the first keydown");
  assert.equal(report.keys_cut, undefined);
  assert.equal(report.by, "release");
});

test("a Space hold that ends at the Allow, before its key up came, reports the keydowns that stopped and came back with the microphone open", async () => {
  // the phone's question about the microphone: no key event for 2 s, the microphone opens at Allow (which ends
  // the hold), the key's repeats come back (flag set), and the key up arrives only then (the Nov 29 12:29 PM
  // sequence)
  const page = askingPage({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  page.wiring.setOn(true);
  spaceDown(page);
  page.clock.advance(300);
  spaceDown(page, true);
  page.clock.advance(100);
  await settle();
  // the hold has begun at 400 and the question is on screen
  page.clock.advance(2100);
  page.allow();
  await settle();
  page.clock.advance(400);
  spaceDown(page, true);
  page.clock.advance(100);
  spaceDown(page, true);
  page.clock.advance(100);
  spaceDown(page, true);
  page.clock.advance(300);
  spaceUp(page);
  await settle();
  // the reader's next press comes 1.5 s after the key up, inside the wait
  page.clock.advance(1500);
  spaceDown(page);
  page.clock.advance(80);
  spaceUp(page);
  await settle();
  assert.equal(holdPosts(page).length, 0);
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const reports = reportsOf(page);
  assert.equal(reports.length, 1);
  const [report] = reports;
  // the keydowns stopped after 300 and came back at 2900, 400 ms after the microphone opened (at 400 + 2100);
  // the key up is 3400; the reader's next press, a tap, is 4900
  assert.equal(report.keys, "d0.r300.r2900-3100-3.u3400.d4900.u4980");
  assert.equal(report.keys_lead, 400);
  assert.equal(report.mic, 2100, "the microphone, counted from the hold's start");
  // the hold ended at the Allow, where the question was answered, and the trail still has every press after it
  assert.equal(report.by, "question");
  assert.equal(report.end, "asked");
});

// ---- a Space hold the question met ends when the question is answered ----------------------

// The fault on the phone, from the board's log at 11:15:58 AM on Nov 30: a Space hold met the iPhone's
// question about the microphone, the page was handed no key up while it was on screen, and 0.19 s after
// Allow a fresh Space press came, which the hold still on dropped as a repeat of its own, so the
// microphone stayed on until that press was let go. A Space hold the question met (the microphone took
// ASK_MS or more to answer) ends at the Allow, as the Mac's does by the window's lost focus: the
// microphone closes at once, nothing is heard, said or played, and the next press is a hold of its own.
// The phone page only: the Mac hands the page its key up, so a Space still held there is held, and listens
const holdOk = (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined);
const listening = (page: any) => page.compose.faint().length > 0 && page.compose.faint().at(-1) === "" && page.clip.classList.contains("rec");
const urlsOf = (page: any, start: string) => page.board.urls().filter((u: string) => u.startsWith(start));

test("a Space held through the question ends when Allow is tapped, and a fresh press 0.19 s later begins a hold of its own (11:15:58 AM)", async () => {
  for (const platform of ["phone"]) {
    const name = platform;
    const page = askingPage({ platform, reply: holdOk });
    page.wiring.setOn(true);
    // Space goes down (d0), the hold begins at HOLD_MS and the question comes up, with one repeat just after
    spaceDown(page);
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.clock.advance(9);
    spaceDown(page, true);
    await settle();
    // then 2.3 s with no Space event, and Allow: the microphone took 2318 ms
    page.clock.advance(2309);
    page.allow();
    await settle();
    // the hold ended at the Allow: nothing listens, no record button, no sound, nothing said, nothing sent
    assert.equal(page.audio.tracks.length, 1, name);
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the Allow's microphone is closed at once");
    assert.ok(!page.clip.classList.contains("rec"), name + ": no record button from the Allow");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for");
    assert.deepEqual(page.compose.words(), [], name);
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), [], name + ": no sound plays");
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": the line says the microphone is allowed, and to hold again");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(urlsOf(page, "/speech/audio").length, 0, name + ": no audio goes to the board");
    assert.equal(urlsOf(page, "/speech/end").length, 1, name + ": the session the board opened is closed");
    // 194 ms after the microphone opened (2318 ms after the hold began, at 400), a fresh press: not a repeat,
    // so it types its space as any press does, and nothing is listening yet
    page.clock.advance(194 - D.PIECE_MS);
    const fresh = spaceDown(page);
    assert.equal(fresh.prevented, false, name + ": the fresh press types its space, as a press does");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": not yet a hold");
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.ok(listening(page), name + ": the fresh press became a hold that listens");
    assert.equal(page.audio.tracks.length, 2, name + ": on a microphone of its own");
    assert.ok(page.audio.tracks[0].stopped && !page.audio.tracks[1].stopped, name);
    // its key repeats as a held key does, the first 409 ms after the key down, ten of them in all, none typing
    page.clock.advance(9);
    page.frame();
    for (const gap of [0, 100, 100, 100, 100, 100, 100, 100, 100, 102]) {
      page.clock.advance(gap);
      assert.equal(spaceDown(page, true).prevented, true, name + ": a held Space's repeat types nothing");
      await settle();
    }
    assert.ok(listening(page), name + ": still listening");
    page.clock.advance(23);
    page.frame();
    spaceUp(page);
    await settle();
    // its release ends it: the audio went to the board and the microphone is closed
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": letting go closes the microphone");
    assert.ok(!page.clip.classList.contains("rec"), name + ": the record button is the paperclip again");
    assert.ok(urlsOf(page, "/speech/audio").length >= 1, name + ": the second hold's audio goes to the board");
    assert.equal(urlsOf(page, "/speech/start").length, 2, name + ": the second hold opened a session of its own");
    assert.equal(urlsOf(page, "/speech/end").length, 2, name);
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": the second hold said nothing more");
    // the reports: each hold is recorded, with the press after it in its trail
    page.clock.advance(D.KEYS_TAIL_MS);
    await settle();
    const [first, second] = reportsOf(page);
    assert.equal(holdPosts(page).length, 2, name);
    assert.equal(first.end, "asked", name);
    assert.equal(first.by, "question", name + ": the first hold ended at the Allow");
    assert.equal(first.held, 2318, name);
    assert.equal(first.mic, 2318, name);
    assert.equal(first.keys, "d0.r409.d2912.r3321-4223-10.u4246", name + ": the press after the hold is in its trail");
    assert.equal(first.keys_lead, D.HOLD_MS, name);
    assert.equal(second.end, "sent", name);
    assert.equal(second.by, "release", name + ": the fresh press's hold ended by its release");
    assert.equal(second.keys, "d0.r409-1311-10.u1334", name);
    assert.equal(second.keys_lead, D.HOLD_MS, name);
  }
});

test("a Space still held when the question is answered types nothing and listens to nothing until it is let go and pressed again", async () => {
  for (const platform of ["phone"]) {
    const name = platform;
    const page = askingPage({ platform, reply: holdOk });
    page.wiring.setOn(true);
    spaceDown(page);
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.clock.advance(2000);
    page.allow();
    await settle();
    // the key's repeats (flag set) come back with the Allow, about every 35 ms, for as long as it is held
    for (let at = 35; at <= 3000; at += 35) {
      page.clock.advance(35);
      await settle();
      assert.equal(spaceDown(page, true).prevented, true, name + ": the repeat at " + at + " ms types nothing");
    }
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is closed");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for");
    assert.ok(!page.clip.classList.contains("rec"), name + ": no record button");
    assert.equal(urlsOf(page, "/speech/start").length, 1, name + ": no second listening starts by itself");
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": the Allow says the microphone is allowed");
    // let go, the next press is a hold of its own, and listens
    spaceUp(page);
    await settle();
    spaceDown(page);
    page.clock.advance(D.HOLD_MS);
    await settle();
    assert.ok(listening(page), name + ": the next press listens");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.ok(urlsOf(page, "/speech/audio").length >= 1, name + ": its audio goes to the board");
    spaceUp(page);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": letting go closes the microphone");
    assert.deepEqual(page.notes, [DRAFTS.allowed], name);
  }
});

test("a Space hold whose microphone opens before ASK_MS listens on that hold, and on the phone one that opens at ASK_MS ends at the Allow", async () => {
  for (const platform of ["phone", "mac"]) {
    // the Mac's Space hold listens either way: only the phone page ends it at the Allow
    for (const [wait, listens] of [[D.ASK_MS - 1, true], [D.ASK_MS, platform === "mac"]] as [number, boolean][]) {
      const name = platform + ", microphone after " + wait + " ms";
      const page = askingPage({ platform, reply: holdOk });
      page.wiring.setOn(true);
      spaceDown(page);
      page.clock.advance(D.HOLD_MS);
      await settle();
      page.clock.advance(wait);
      page.allow();
      await settle();
      assert.equal(page.compose.faint().filter((w: any) => w !== null).length > 0, listens, name + ": listens " + listens);
      page.frame();
      page.clock.advance(D.PIECE_MS);
      await settle();
      assert.equal(urlsOf(page, "/speech/audio").length > 0, listens, name + ": audio goes " + listens);
      spaceUp(page);
      await settle();
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is closed");
      page.clock.advance(D.KEYS_TAIL_MS);
      await settle();
      const report = reportOf(page);
      assert.equal(report.by, listens ? "release" : "question", name);
      assert.equal(report.end, listens ? "sent" : "asked", name);
    }
  }
});

test("a Space hold with no question is unchanged: it listens from the microphone's answer, however long it is held, and ends by its release", async () => {
  for (const platform of ["phone", "mac"]) {
    const name = platform;
    // the browser says it will not ask, and the microphone opens at once
    const page = askingPage({ platform, permission: "granted", reply: holdOk });
    page.wiring.setOn(true);
    spaceDown(page);
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.clock.advance(60);
    page.allow();
    await settle();
    assert.ok(listening(page), name + ": listening from the answer");
    // a long hold, its repeats typing nothing, never ended by the answer
    for (let at = 0; at < 20000; at += 100) {
      page.clock.advance(100);
      page.frame();
      await settle();
      assert.equal(spaceDown(page, true).prevented, true, name + ": a repeat types nothing");
    }
    assert.ok(listening(page), name + ": still listening after 20 s");
    assert.ok(page.audio.tracks.every((t: any) => !t.stopped), name + ": the microphone is open");
    assert.ok(urlsOf(page, "/speech/audio").length > 0, name + ": the audio goes to the board");
    assert.equal(urlsOf(page, "/speech/end").length, 0, name + ": the board is not told early");
    spaceUp(page);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": its release closes the microphone");
    assert.equal(urlsOf(page, "/speech/end").length, 1, name);
    page.clock.advance(D.KEYS_TAIL_MS);
    await settle();
    const report = reportOf(page);
    assert.equal(report.by, "release", name);
    assert.equal(report.end, "sent", name);
    assert.equal(report.mic, 60, name);
    assert.deepEqual(page.notes, [], name);
  }
});

test("a Space hold the question met is not ended by a microphone that never opens, and a refusal is still said", async () => {
  const page = askingPage({ platform: "phone", reply: holdOk });
  page.wiring.setOn(true);
  spaceDown(page);
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.clock.advance(3000);
  page.refuse();
  await settle();
  assert.deepEqual(page.notes, [DRAFTS.blockedPhone], "the microphone is off, said once");
  assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, "nothing listened for");
});

test("repeats whose flag is false and repeats whose flag is true are told apart, and a stuck repeat is one run", async () => {
  const page = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  for (let i = 0; i < 30; i++) { page.clock.advance(100); spaceDown(page, i % 2 === 0); }
  spaceUp(page);
  await settle();
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const [report] = reportsOf(page);
  // flags that change each time are a run apiece; the same flag, 100 ms apart, is one run
  const runs = String(report.keys).split(".");
  assert.equal(runs[0], "d0");
  assert.ok(runs.length <= D.KEYS_RUNS, "capped");
  assert.ok(Number(report.keys_cut) > 0, "the runs past the cap are counted");
  const stuck = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  for (let i = 0; i < 200; i++) { stuck.clock.advance(100); spaceDown(stuck, true); }
  spaceUp(stuck);
  await settle();
  stuck.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  assert.equal(reportOf(stuck).keys, "d0.r500-20400-200.u20400");
  assert.equal(reportOf(stuck).keys_cut, undefined);
});

test("the Space trail keeps at most KEYS_RUNS runs and counts the rest, so a long hold cannot make the line huge", async () => {
  const page = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  // a key up and a key down again and again: every one a run of its own
  for (let i = 0; i < 40; i++) { page.clock.advance(50); spaceUp(page); page.clock.advance(50); spaceDown(page, i % 2 === 0); }
  spaceUp(page);
  await settle();
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const report = reportOf(page);
  const runs = String(report.keys).split(".");
  assert.equal(runs.length, D.KEYS_RUNS);
  assert.ok(Number(report.keys_cut) > 0);
  assert.ok(holdPosts(page)[0].url.length < 1500, "the line stays short");
});

test("only the Space key is in the trail: no other key, and a hold of the finger has none", async () => {
  const page = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  page.clock.advance(100);
  page.keydown(key("q"));
  await settle();
  // another key ended the hold, as before
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const report = reportOf(page);
  assert.equal(report.keys, "d0");
  assert.equal(report.by, "key");
  assert.ok(!holdPosts(page)[0].url.includes("q"));
  // the phone's finger on the reply box: no Space was pressed, no trail, and the report is not held back
  const finger = askingPage({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  finger.wiring.setOn(true);
  finger.hold("box");
  finger.clock.advance(D.HOLD_MS);
  await settle();
  finger.allow();
  await settle();
  finger.letGo("box");
  await settle();
  const posts = reportsOf(finger);
  assert.equal(posts.length, 1, "no wait");
  for (const name of ["keys", "keys_lead", "keys_cut"]) assert.ok(!(name in posts[0]), name);
});

test("a Space tap or a Space press that begins no hold writes no report, and a stale press is not taken by a later finger hold", async () => {
  const page = askingPage({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  page.wiring.setOn(true);
  spaceDown(page);
  page.clock.advance(100);
  spaceUp(page);
  page.clock.advance(D.KEYS_TAIL_MS * 2);
  await settle();
  assert.equal(holdPosts(page).length, 0);
  page.hold("box");
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.allow();
  await settle();
  page.letGo("box");
  await settle();
  assert.ok(!("keys" in reportOf(page)), "the tap's press is of no hold");
});

test("the page going out of sight sends a Space hold's waiting report at once", async () => {
  const page = await openHold({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/hold") ? { status: 200, data: { ok: true } } : undefined) });
  page.clock.advance(200);
  spaceUp(page);
  await settle();
  assert.equal(holdPosts(page).length, 0);
  page.win.fire("pagehide", {});
  await settle();
  assert.equal(holdPosts(page).length, 1);
  assert.equal(reportOf(page).keys, "d0.u600");
  // and its timer does not send it again
  page.clock.advance(D.KEYS_TAIL_MS * 2);
  await settle();
  assert.equal(holdPosts(page).length, 1);
});

test("a Space trail begun by a press is open only once a hold takes it, and shut when its report is made", async () => {
  const trail = D.spaceKeys({ now: () => 0, wait: () => 0, cancel: () => {} });
  trail.down(false, true);
  assert.equal(trail.open(), 0, "a trail not yet taken by a hold is not open");
  const mine = trail.adopt();
  assert.ok(mine);
  assert.equal(trail.open(), 1);
  assert.equal(trail.adopt(), null);
  trail.shut(mine!);
  assert.equal(trail.open(), 0);
});

// ---- a press records as soon as its microphone opens, and a failed press frees its place -------
// The board's go (its answer to /speech/start) and the microphone's answer are two answers on the
// same press, in either order, each dealt with where the press is as it lands. What is heard before
// the go is kept and goes once the go has come, in order from number 0; a press that will not listen
// is ended with skip as soon as the page knows its session; the wait for the go is bounded; and each
// failed press says one line.

// a press whose go and microphone a test answers by hand, in the order it likes; the board's other
// answers are `over.reply`'s. The microphone's frames come from `frame`, each filled with a value
function gated(over: any = {}) {
  const go = deferred(), gate = deferred(), reports: any[] = [];
  const takes: ((pcm: Int16Array, level: number) => void)[] = [];
  const mic: any = { closed: 0, frames(fn: any) { takes.push(fn); }, close() { mic.closed++; } };
  const s: any = oneSession({ ...over, mic: () => gate.promise, report: (r: any) => reports.push(r),
    reply: (u: string, e: any) => (u.startsWith("/speech/start") ? go.promise : over.reply ? over.reply(u, e) : undefined) });
  return { s, mic, reports,
    frame: (n = 1600, value = 1) => { for (const take of takes.slice(-1)) take(new Int16Array(n).fill(value), 0.2); },
    ok: (extra: any = {}) => go.resolve({ status: 200, data: { session: "s1", hold: 120, ...extra } }),
    answer: (answer: any) => go.resolve(answer),
    opens: () => gate.resolve(mic),
    refuses: (name: string) => { const e = new Error("no"); e.name = name; gate.reject(e); } };
}
const endsOf = (s: any) => s.board.urls().filter((u: string) => u.startsWith("/speech/end"));
const audiosOf = (s: any) => s.board.asked.filter((e: any) => e.url.startsWith("/speech/audio"));
const firstsOf = (body: ArrayBuffer) => [...new Int16Array(body)].filter((n, i, all) => i === 0 || all[i - 1] !== n);

test("the microphone before the go: the press records at the microphone, and what it heard goes in order from 0 once the go has come", async () => {
  const g = gated({ reply: (u: string) => (audioSeq(u, 0) ? { status: 200, data: { events: [{ kind: "final", text: "Hello there.", n: 1 }] } } : undefined) });
  g.s.start();
  await settle();
  g.opens();
  await settle();
  assert.equal(g.s.talk.state(), "listening", "listening at the microphone");
  assert.deepEqual(g.s.cues, ["on"], "the on sound at the microphone");
  assert.equal(g.s.compose.faint().at(-1), "");
  g.frame(1600, 1);
  g.frame(1600, 2);
  g.s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audiosOf(g.s).length, 0, "nothing posts before the go");
  g.ok();
  await settle();
  const posts = audiosOf(g.s);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, "/speech/audio?session=s1&got=0&seq=0", "numbered from 0");
  assert.deepEqual(firstsOf(posts[0].body), [1, 2], "what was heard goes in order");
  g.frame(1600, 3);
  g.s.clock.advance(D.PIECE_MS);
  await settle();
  assert.deepEqual(audiosOf(g.s).map((e: any) => firstsOf(e.body)), [[1, 2], [3]], "then the live audio");
  g.s.talk.end("release");
  await settle();
  assert.equal(g.s.talk.state(), "idle");
  assert.deepEqual(g.s.compose.words(), ["Hello there."], "the words land");
  assert.deepEqual(g.s.notes, []);
  assert.equal(g.reports[0].end, "sent");
});

test("the microphone before the go, with Opus: what was kept is fed to the encoder after its warm-up and before any live frame", async () => {
  const fake = fakeOpus();
  const g = gated({ opus: fake, reply: (u: string) => (u.startsWith("/speech/audio") || u.startsWith("/speech/end") ? undefined : undefined) });
  assert.equal(await g.s.opus.check(), true);
  g.s.start();
  await settle();
  g.opens();
  await settle();
  g.frame(3200);                     // 200 ms: 10 packets
  g.frame(3200);
  g.s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audiosOf(g.s).length, 0, "nothing posts before the go");
  g.ok({ audio: "opus" });
  await settle();
  const encoder = fake.made[1];
  assert.equal(encoder.emitted.length, 5 + 20, "the warm-up's packets, then the kept audio's");
  g.frame(1600);                     // a live frame, after the kept audio
  g.s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(encoder.emitted.length, 5 + 20 + 5);
  const posts = opusAudioPosts(g.s.board);
  assert.deepEqual(posts.flatMap((p: any) => packetsOf(p.body)), packetList(encoder.emitted), "every packet, oldest first, none out of order");
  assert.equal(posts[0].url, "/speech/audio?session=s1&got=0&seq=0");
  g.s.talk.end("release");
  await settle();
  assert.equal(g.s.talk.state(), "idle");
  assert.equal(g.reports[0].end, "sent");
});

test("let go after the microphone opened and before the go: the ring turns, and at the go the rest and the end post, the end without skip", async () => {
  const g = gated({ reply: (u: string) => (u.startsWith("/speech/end") ? { status: 200, data: { events: [{ kind: "final", text: "All of it.", n: 1 }], done: true } } : undefined) });
  g.s.start();
  await settle();
  g.opens();
  await settle();
  g.frame(1600, 7);
  g.s.talk.end("release");
  await settle();
  assert.equal(g.s.talk.state(), "ending");
  assert.equal(g.s.looks.at(-1), "coming", "the ring turns");
  assert.equal(g.mic.closed, 1, "the microphone closed at the end of the hold");
  assert.equal(audiosOf(g.s).length + endsOf(g.s).length, 0, "nothing posts before the go");
  g.ok();
  await settle();
  assert.equal(g.s.talk.state(), "idle");
  const ends = g.s.board.asked.filter((e: any) => e.url.startsWith("/speech/end"));
  assert.equal(ends.length, 1);
  assert.equal(ends[0].url, "/speech/end?session=s1&got=0&seq=0", "the end goes without skip");
  assert.deepEqual(firstsOf(ends[0].body), [7], "carrying what was heard");
  assert.deepEqual(g.s.compose.words(), ["All of it."]);
  assert.equal(g.s.looks.at(-1), null);
});

test("a go refused after the microphone opened: the microphone closes, the off sound plays, the kind's one line shows, nothing posts, and the report says error", async () => {
  const cases: [string, any, string][] = [
    ["busy", { status: 429, data: { kind: "busy" } }, DRAFTS.busy],
    ["no-key", { status: 409, data: { kind: "no-key" } }, DRAFTS.noKey],
    ["no-app", { status: 503, data: { kind: "no-app" } }, DRAFTS.noApp],
    ["unreachable", { status: 502, data: { kind: "unreachable" } }, DRAFTS.unreachable],
  ];
  for (const [kind, answer, line] of cases) {
    const g = gated();
    g.s.start();
    await settle();
    g.opens();
    await settle();
    g.frame();
    g.answer(answer);
    await settle();
    assert.equal(g.s.talk.state(), "idle", kind);
    assert.equal(g.mic.closed, 1, kind + ": the microphone closed");
    assert.deepEqual(g.s.cues, ["on", "off"], kind + ": the off sound plays");
    assert.equal(g.s.compose.faint().at(-1), null, kind + ": the record state goes");
    assert.deepEqual(g.s.notes, [line], kind + ": one line");
    assert.equal(audiosOf(g.s).length + endsOf(g.s).length, 0, kind + ": nothing posts");
    assert.equal(g.reports.length, 1, kind);
    assert.equal(g.reports[0].end, "error", kind);
    assert.equal(g.reports[0].kind, kind, kind);
  }
});

test("no go within OFFLINE_MS closes the press with the offline line on both pages, a new hold can start, and the late go's session is ended with skip", async () => {
  for (const [platform, line] of [["phone", DRAFTS.offlinePhone], ["mac", DRAFTS.offlineMac]]) {
    const g = gated({ platform });
    g.s.start();
    await settle();
    g.opens();
    await settle();
    g.frame();
    g.s.clock.advance(D.OFFLINE_MS - 1);
    await settle();
    assert.equal(g.s.talk.state(), "listening", platform + ": not before OFFLINE_MS");
    g.s.clock.advance(1);
    await settle();
    assert.equal(g.s.talk.state(), "idle", platform);
    assert.deepEqual(g.s.notes, [line], platform);
    assert.equal(g.mic.closed, 1, platform);
    assert.equal(g.reports[0].end, "error", platform);
    assert.equal(g.reports[0].kind, "offline", platform);
    // a new hold starts right after
    g.s.start();
    await settle();
    // the stand-in's microphone is already open, so the new press listens at once
    assert.equal(g.s.talk.state(), "listening", platform + ": a new hold can start");
    assert.equal(startUrls(g.s.board).length, 2, platform);
    // the late answer of the first start is ended, with skip: nothing was sent to it
    g.ok();
    await settle();
    assert.deepEqual(endsOf(g.s), ["/speech/end?session=s1&seq=0&skip=1"], platform);
  }
});

test("let go before the microphone with no question: the press is over as the microphone arrives, before the go, with the early line once", async () => {
  const g = gated({ platform: "phone" });
  g.s.start();
  g.s.clock.advance(100);
  g.s.talk.end("release");
  await settle();
  g.s.clock.advance(200);
  g.opens();
  await settle();
  assert.equal(g.s.talk.state(), "idle", "idle before the go");
  assert.equal(g.mic.closed, 1);
  assert.deepEqual(g.s.notes, [DRAFTS.early], "the early line, once");
  assert.deepEqual(g.s.cues, [], "no sound plays");
  assert.equal(g.s.compose.faint().filter((w: any) => w !== null).length, 0);
  assert.equal(g.reports[0].end, "early");
  assert.equal(endsOf(g.s).length, 0, "no session yet");
  g.ok();
  await settle();
  assert.deepEqual(endsOf(g.s), ["/speech/end?session=s1&seq=0&skip=1"], "the late go is ended with skip at once");
  assert.deepEqual(g.s.notes, [DRAFTS.early], "still one line");
});

test("let go before the microphone with the question up: the go's session is ended with skip as soon as the go comes, the Allow closes the microphone, and the allowed line shows once", async () => {
  const g = gated({ platform: "phone" });
  g.s.start();
  g.s.clock.advance(200);
  g.s.talk.end("release");
  await settle();
  g.s.clock.advance(100);
  g.ok();
  await settle();
  assert.deepEqual(endsOf(g.s), ["/speech/end?session=s1&got=0&seq=0&skip=1"], "ended with skip while the question is still up");
  assert.equal(g.s.talk.state(), "ending", "the question is waited for");
  assert.deepEqual(g.s.notes, []);
  g.s.clock.advance(D.OPEN_MS + 5000);
  await settle();
  g.opens();
  await settle();
  assert.equal(g.s.talk.state(), "idle");
  assert.equal(g.mic.closed, 1, "the Allow's microphone closed as it arrived");
  assert.deepEqual(g.s.notes, [DRAFTS.allowed], "the allowed line, once");
  assert.equal(endsOf(g.s).length, 1, "and no second end");
  assert.deepEqual(g.s.cues, []);
});

// a Space hold on the phone page whose microphone opens `wait` ms after the hold began
async function spaceHoldAt(over: any, wait: number) {
  const page = askingPage({ reply: holdOk, ...over });
  page.wiring.setOn(true);
  spaceDown(page);
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.clock.advance(wait);
  page.allow();
  await settle();
  const listens = listening(page);
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  spaceUp(page);
  await settle();
  page.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  return { page, listens, report: reportOf(page) };
}

test("a phone Space hold whose microphone takes 1.5 s: granted records, prompt ends at the Allow, unknown follows ASK_MS; the Mac and the narrow view ignore the browser", async () => {
  const wait = 1500;
  const granted = await spaceHoldAt({ platform: "phone", permission: "granted" }, wait);
  assert.equal(granted.listens, true, "granted: the hold records");
  assert.equal(granted.report.by, "release");
  assert.equal(granted.report.end, "sent");
  assert.deepEqual(granted.page.notes, []);
  const prompt = await spaceHoldAt({ platform: "phone", permission: "prompt" }, wait);
  assert.equal(prompt.listens, false, "prompt: the question met the hold");
  assert.equal(prompt.report.by, "question");
  assert.equal(prompt.report.end, "asked");
  assert.deepEqual(prompt.page.notes, [DRAFTS.allowed]);
  const unknown = await spaceHoldAt({ platform: "phone", permissions: null }, wait);
  assert.equal(unknown.listens, false, "a browser that cannot say follows ASK_MS");
  assert.equal(unknown.report.by, "question");
  const quick = await spaceHoldAt({ platform: "phone", permission: "prompt" }, D.ASK_MS - 100);
  assert.equal(quick.listens, true, "under ASK_MS the hold records, whatever the browser says");
  // the Mac's own Space, and the Mac's narrow view (the phone page in the app, device app)
  const mac = await spaceHoldAt({ platform: "mac", permission: "prompt" }, wait);
  assert.equal(mac.listens, true, "the Mac's Space is held through a slow microphone");
  assert.equal(mac.report.end, "sent");
  const narrow = await spaceHoldAt({ platform: "phone", permission: "granted", hooks: { device: "app" } }, wait);
  assert.equal(narrow.listens, false, "the narrow view keeps the time rule: the browser's answer is not asked");
  assert.equal(narrow.report.by, "question");
  assert.equal(narrow.report.device, "app");
});

test("each failed press says exactly one line, and a hold ended by another key, another card or the page being hidden says none", async () => {
  type Case = [string, (g: any) => Promise<void>, string[], any?];
  const pass = async (g: any, ms = 100) => { g.s.clock.advance(ms); await settle(); };
  const cases: Case[] = [
    ["a hold let go before the microphone", async g => { await pass(g); g.s.talk.end("release"); await settle(); g.opens(); await settle(); g.ok(); await settle(); }, [DRAFTS.early]],
    ["a listening let go with no sound at all", async g => { g.opens(); await settle(); g.ok(); await settle(); g.s.talk.end("release"); await settle(); }, [DRAFTS.early]],
    ["a listening let go with no sound, before the go", async g => { g.opens(); await settle(); g.s.talk.end("release"); await settle(); g.ok(); await settle(); }, [DRAFTS.early]],
    ["the microphone refused", async g => { g.refuses("NotAllowedError"); await settle(); g.ok(); await settle(); }, [DRAFTS.blockedPhone]],
    ["the go refused before the microphone", async g => { g.answer({ status: 429, data: { kind: "busy" } }); await settle(); g.opens(); await settle(); }, [DRAFTS.busy]],
    ["the go refused after the microphone", async g => { g.opens(); await settle(); g.frame(); g.answer({ status: 409, data: { kind: "no-key" } }); await settle(); }, [DRAFTS.noKey]],
    ["no go", async g => { g.opens(); await settle(); g.frame(); await pass(g, D.OFFLINE_MS); }, [DRAFTS.offlinePhone]],
    ["a hold ended by another key", async g => { await pass(g); g.s.talk.end("key"); await settle(); g.opens(); await settle(); g.ok(); await settle(); }, []],
    ["a hold ended by another card", async g => { g.opens(); await settle(); g.ok(); await settle(); g.frame(); g.s.talk.end("card"); await settle(); }, []],
    ["the page hidden before the microphone", async g => { await pass(g); g.s.talk.end("hidden"); await settle(); g.opens(); await settle(); g.ok(); await settle(); }, []],
    ["the page hidden while it listens", async g => { g.opens(); await settle(); g.ok(); await settle(); g.frame(); g.s.talk.end("hidden"); await settle(); }, []],
    ["a hold that sent sound and ended well", async g => { g.opens(); await settle(); g.ok(); await settle(); g.frame(); g.s.talk.end("release"); await settle(); }, []],
  ];
  for (const [name, run, lines] of cases) {
    const g = gated({ platform: "phone" });
    g.s.start();
    await run(g);
    g.s.clock.advance(D.END_MS * 2);
    await settle();
    assert.equal(g.s.talk.state(), "idle", name);
    assert.deepEqual(g.s.notes, lines, name);
  }
});

test("every end for a press that sent no audio carries skip, the given-up branch's included", async () => {
  const sessionEnds = (g: any) => endsOf(g.s);
  // given up on after OFFLINE_MS, the go coming late
  const late = gated();
  late.s.start();
  await settle();
  late.opens();
  await settle();
  late.s.clock.advance(D.OFFLINE_MS);
  await settle();
  late.ok();
  await settle();
  assert.ok(sessionEnds(late).length === 1 && sessionEnds(late)[0].endsWith("&skip=1"), "the late go: " + sessionEnds(late));
  // the go coming first, the hold let go before the microphone
  const first = gated();
  first.s.start();
  first.ok();
  await settle();
  first.s.talk.end("release");
  await settle();
  assert.ok(sessionEnds(first).length === 1 && sessionEnds(first)[0].endsWith("&skip=1"), "released before the microphone: " + sessionEnds(first));
  first.opens();
  await settle();
  assert.equal(sessionEnds(first).length, 1, "ended once");
  // the microphone refused after the go
  const refused = gated();
  refused.s.start();
  refused.ok();
  await settle();
  refused.refuses("NotFoundError");
  await settle();
  assert.ok(sessionEnds(refused).length === 1 && sessionEnds(refused)[0].endsWith("&skip=1"), "microphone refused: " + sessionEnds(refused));
  // an end after a listening that sent audio is the end's own, without skip
  const sent = gated();
  sent.s.start();
  sent.ok();
  await settle();
  sent.opens();
  await settle();
  sent.frame();
  sent.s.clock.advance(D.PIECE_MS);
  await settle();
  sent.s.talk.end("release");
  await settle();
  assert.ok(sessionEnds(sent).length === 1 && !sessionEnds(sent)[0].includes("skip"), "sent audio: " + sessionEnds(sent));
});

test("the record button's ring turns for a go that is late, from STUCK_MS after the microphone opened", async () => {
  const g = gated();
  g.s.start();
  await settle();
  g.s.clock.advance(300);
  g.opens();
  await settle();
  g.frame();
  g.s.clock.advance(D.STUCK_MS - D.PIECE_MS);
  await settle();
  assert.ok(!g.s.looks.includes("stuck"), "not before STUCK_MS");
  // the next look of the page's pump after STUCK_MS
  g.s.clock.advance(D.PIECE_MS * 2);
  await settle();
  assert.equal(g.s.looks.at(-1), "stuck", "the ring turns");
  g.ok();
  await settle();
  assert.equal(g.s.looks.at(-1), null, "and goes when the go comes");
  assert.equal(g.s.talk.state(), "listening");
  assert.equal(audiosOf(g.s).length, 1, "what waited went");
});

test("every order of release, microphone and go leaves no microphone open, no press unclosed, at most one line and at most one end", async () => {
  const events = ["release", "mic", "go"];
  const orders: string[][] = [];
  const permute = (rest: string[], done: string[]) => {
    if (!rest.length) { orders.push(done); return; }
    for (const e of rest) permute(rest.filter(x => x !== e), [...done, e]);
  };
  permute(events, []);
  assert.equal(orders.length, 6);
  for (const goes of ["ok", "busy", "late"]) {
    for (const withAudio of [false, true]) {
      for (const order of orders) {
        const name = order.join(" > ") + ", go " + goes + (withAudio ? ", audio" : "");
        const g = gated({ platform: "phone" });
        g.s.start();
        for (const e of order) {
          g.s.clock.advance(150);
          if (e === "release") g.s.talk.end("release");
          else if (e === "mic") { g.opens(); await settle(); if (withAudio) g.frame(); }
          else if (goes === "ok") g.ok();
          else if (goes === "busy") g.answer({ status: 429, data: { kind: "busy" } });
          await settle();
        }
        // the go that never came before the give-up
        g.s.clock.advance(D.OFFLINE_MS + D.END_MS);
        await settle();
        if (goes === "late") { g.ok(); await settle(); }
        g.s.clock.advance(D.END_MS * 2);
        await settle();
        assert.equal(g.s.talk.state(), "idle", name + ": the press is closed");
        const opened = order.includes("mic") ? 1 : 0;
        assert.equal(g.mic.closed, opened, name + ": no microphone left open");
        assert.ok(g.s.notes.length <= 1, name + ": at most one line: " + JSON.stringify(g.s.notes));
        assert.deepEqual(g.s.steps, ["before", "after"], name);
        const ends = endsOf(g.s);
        assert.ok(ends.length <= 1, name + ": at most one end per session: " + JSON.stringify(ends));
        assert.ok(g.reports.length === 1, name + ": one report");
      }
    }
  }
});

// ---- a press made while the last listening is ending (Dec 7) ----------------------------
// On Dec 7 at 2:04, 2:20, 2:43 and 2:45 PM the iPhone's Space, pressed again 0.1 to 1.5 s after
// letting go, was held for seconds and nothing listened: the board had not yet answered the last
// listening's end, so the page was still ending it and took no new hold. A press then waits for it.

// how many listenings a page has asked the board for
const startsOf = (page: any) => page.board.urls().filter((u: string) => u.startsWith("/speech/start")).length;

// the bytes of sound each listening's posts carried, by the session's start they came after
const soundSent = (page: any) => {
  const out: number[] = [];
  for (const e of page.board.asked) {
    if (e.url.startsWith("/speech/start")) out.push(0);
    else if ((e.url.startsWith("/speech/audio") || e.url.startsWith("/speech/end")) && e.body && out.length) out[out.length - 1] += e.body.byteLength;
  }
  return out;
};

test("a space held again while the last words are coming waits for them, its microphone on at once with the record button and the on sound, and what is said while it waits goes first, after the last words, on the Mac and the phone", async () => {
  for (const platform of ["mac", "phone"]) {
    const end = deferred();
    let ends = 0;
    const page = fakePage({ platform, reply: (url: string) => {
      if (!url.startsWith("/speech/end")) return undefined;
      ends++;
      return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Second.", n: 1 }], done: true } };
    } });
    page.wiring.setOn(true);
    const sounds = () => page.audio.heard.sounds.map(cueKind);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.frame();
    page.keyup(key(" "));
    await settle();
    assert.ok(has(page.clip, "coming"), platform + ": the last words are coming");
    // pressed again 0.8 s after letting go, with the board's answer to the end still to come
    page.clock.advance(800);
    page.keydown(key(" "));
    page.clock.advance(D.HOLD_MS);
    const repeat = page.keydown(key(" ", { repeat: true }));
    await settle();
    assert.equal(repeat.prevented, true, platform + ": its repeats type nothing");
    assert.deepEqual(page.compose.calls.filter((c: any) => c[0] === "untype").length, 2, platform + ": its space is taken back, as a hold's is");
    assert.equal(startsOf(page), 1, platform + ": it waits for the last words");
    assert.equal(page.audio.opened, 2, platform + ": its microphone is on already");
    assert.ok(has(page.clip, "rec") && !has(page.clip, "coming"), platform + ": the record button shows in the ring's place");
    assert.equal(page.clip.getAttribute("aria-label"), D.RECORD_LABEL, platform);
    assert.deepEqual(sounds(), ["on", "off", "on"], platform + ": with its on sound");
    // said while it waits
    page.frame();
    page.frame();
    end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }], done: true } });
    await settle();
    page.clock.advance(0);
    await settle();
    assert.equal(startsOf(page), 2, platform + ": they have landed, and the held space listens");
    assert.equal(page.audio.opened, 2, platform + ": on the microphone it opened, no second one");
    assert.ok(has(page.clip, "rec"), platform + ": the record button still shows");
    assert.deepEqual(sounds(), ["on", "off", "on"], platform + ": and no second on sound");
    page.frame();
    page.keyup(key(" "));
    await settle();
    assert.deepEqual(sounds(), ["on", "off", "on", "off"], platform + ": the off sound as it is let go");
    assert.deepEqual(page.compose.words(), ["First.", "Second."], platform + ": in the order they were said");
    const sent = soundSent(page);
    assert.equal(sent.length, 2, platform);
    assert.equal(sent[1], sent[0] * 3, platform + ": the sound said while it waited went, before the rest");
    assert.deepEqual(page.notes, [], platform);
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), platform + ": every microphone closed");
    assert.ok(!has(page.clip, "rec") && !has(page.clip, "coming"), platform);
  }
});

test("a space let go of while it waits for the last words, having heard nothing, starts nothing, sends nothing, types nothing more and says the microphone was not on yet", async () => {
  const end = deferred();
  const page = fakePage({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.keyup(key(" "));
  await settle();
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS + 300);
  await settle();
  page.keyup(key(" "));
  await settle();
  assert.deepEqual(page.notes, [DRAFTS.early], "said as any hold that heard nothing says it");
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "its microphone closed at once");
  assert.ok(has(page.clip, "coming") && !has(page.clip, "rec"), "the ring for the last words is back");
  end.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  page.clock.advance(1000);
  await settle();
  assert.equal(startsOf(page), 1, "nothing more listened");
  assert.equal(page.audio.opened, 2);
  assert.ok(!has(page.clip, "rec") && !has(page.clip, "coming"));
  // a quick tap while the last words come is a space, as ever
  const end2 = deferred();
  const tap = fakePage({ reply: (url: string) => (url.startsWith("/speech/end") ? end2.promise : undefined) });
  tap.wiring.setOn(true);
  tap.keydown(key(" "));
  tap.clock.advance(D.HOLD_MS);
  await settle();
  tap.frame();
  tap.keyup(key(" "));
  await settle();
  const typed = tap.keydown(key(" "));
  tap.clock.advance(100);
  tap.keyup(key(" "));
  assert.equal(typed.prevented, false, "the tap types its space");
  assert.deepEqual(tap.compose.calls.filter((c: any) => c[0] === "untype").length, 1, "and keeps it");
  end2.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  tap.clock.advance(1000);
  await settle();
  assert.equal(startsOf(tap), 1);
});

test("on the phone a finger held on the reply box while the last words are coming waits for them, the box kept still, and then listens", async () => {
  const end = deferred();
  let ends = 0;
  const page = fakePage({ platform: "phone", reply: (url: string) => {
    if (!url.startsWith("/speech/end")) return undefined;
    ends++;
    return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Then this.", n: 1 }], done: true } };
  } });
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.TAIL_MS);
  assert.deepEqual(page.holds, [true, false]);
  // the second press, a second after the first was let go of
  page.clock.advance(1000 - D.TAIL_MS);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.holds, [true, false, true], "the box is kept from the press while it waits, so no keyboard comes up");
  assert.equal(startsOf(page), 1, "it waits for the last words");
  for (const type of ["mousedown", "contextmenu"])
    assert.equal(page.doc.fire(type, clickEvent(page.field)).prevented, true, type + " is kept from the box");
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First this.", n: 1 }], done: true } });
  await settle();
  page.clock.advance(0);
  await settle();
  assert.equal(startsOf(page), 2, "then it listens");
  assert.ok(page.clip.classList.contains("rec"));
  page.frame();
  page.doc.fire("pointerup", touch());
  await settle();
  assert.deepEqual(page.compose.words(), ["First this.", "Then this."]);
  assert.deepEqual(page.notes, []);
  // and one let go of while it waits starts nothing, and the box is as it was
  const end2 = deferred();
  const gone = fakePage({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/end") ? end2.promise : undefined) });
  gone.wiring.setOn(true);
  gone.doc.fire("pointerdown", { ...touch(), target: gone.field });
  gone.clock.advance(D.HOLD_MS);
  await settle();
  gone.frame();
  gone.doc.fire("pointerup", touch());
  await settle();
  gone.doc.fire("pointerdown", { ...touch(), target: gone.field });
  gone.clock.advance(D.HOLD_MS + 200);
  gone.doc.fire("pointerup", touch());
  gone.clock.advance(D.TAIL_MS);
  end2.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  gone.clock.advance(1000);
  await settle();
  assert.equal(startsOf(gone), 1, "nothing more listened");
  assert.deepEqual(gone.holds, [true, false, true, false], "the box is the box again");
});

test("a hold let go of before any sound came closes at once, its end saying skip, so the next press is not kept waiting", async () => {
  const end = deferred();
  const s = oneSession({ platform: "phone", reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  s.start();
  await settle();
  assert.equal(s.talk.state(), "listening");
  // let go just as the microphone came on, no sound read yet (2:45 PM Dec 7: 48 ms after it opened)
  s.talk.end("release");
  assert.equal(s.talk.state(), "idle", "closed at once, not after the provider's answer about nothing");
  await settle();
  assert.deepEqual(s.board.urls().filter((u: string) => u.startsWith("/speech/end")), ["/speech/end?session=s1&got=0&seq=0&skip=1"]);
  assert.equal(s.board.asked.find((e: any) => e.url.startsWith("/speech/end")).body, null, "with no audio");
  assert.deepEqual(s.notes, [DRAFTS.early], "and it says the microphone was not on yet, as before");
  assert.equal(s.mic.closed, 1);
  // a listening that heard something still waits for its last words
  const heard = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? deferred().promise : undefined) });
  heard.start();
  await settle();
  heard.push(3200);
  heard.talk.end("release");
  assert.equal(heard.talk.state(), "ending");
});

test("a start the link lost is asked again with the next press's number, and the hold goes on as if nothing happened", async () => {
  let tries = 0;
  const s = oneSession({ platform: "phone", reply: (url: string) => {
    if (url.startsWith("/speech/start")) return ++tries === 1 ? "network" : { status: 200, data: { session: "s1", resend: true, hold: 120 } };
    if (url.startsWith("/speech/end")) return { status: 200, data: { events: [{ kind: "final", text: "Kept every word.", n: 1 }], done: true } };
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  assert.equal(s.talk.state(), "listening", "still listening, the audio kept");
  assert.deepEqual(s.notes, [], "no line about the Mac being out of reach");
  await passingExactly(s.clock, D.RETRY_MS);
  const starts = s.board.asked.map((e: any) => e.url as string).filter((u: string) => u.startsWith("/speech/start"));
  assert.equal(starts.length, 2, "asked again after RETRY_MS");
  const said = starts.map((u: string) => /&page=([0-9a-f]{32})&press=(\d+)$/.exec(u)!);
  assert.deepEqual(said.map(m => m[2]), ["1", "2"], "the try is a press of its own, so the board ends the first if it reached it");
  assert.equal(said[0][1], said[1][1], "the same page");
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  s.talk.end("release");
  await settle();
  assert.ok(s.board.urls().some((u: string) => u.startsWith("/speech/audio?session=s1")), "the audio went to the session the second try opened");
  assert.deepEqual(s.compose.words(), ["Kept every word."]);
  assert.deepEqual(s.notes, []);
});

test("the page's record gets what became of each press and each step of a listening, in fixed words and times", async () => {
  const steps: any[][] = [];
  const page = fakePage({ platform: "phone", hooks: { trail: (...said: any[]) => steps.push(said) } });
  page.wiring.setOn(true);
  // a tap, a press that moved, one the browser took for itself, then a hold
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(120);
  page.doc.fire("pointerup", touch());
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(50);
  page.doc.fire("pointermove", touch({ clientX: 40 }));
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(60);
  page.doc.fire("pointercancel", touch());
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.clock.advance(1000);
  await settle();
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.TAIL_MS);
  // a held space listens, and a finger on the reply box while it does is no hold
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.doc.fire("pointerdown", { ...touch({ pointerId: 2 }), target: page.field });
  page.doc.fire("pointerup", touch({ pointerId: 2 }));
  page.clock.advance(1000);
  await settle();
  page.keyup(key(" "));
  await settle();
  const said = steps.map(([s, way, , why]) => [s, way, why].filter(x => x !== undefined).join(" "));
  assert.deepEqual(said, ["press finger", "tap finger", "press finger", "moved finger", "press finger", "cancel finger",
    "press finger", "held finger", "go ok", "mic granted", "listen", "end release", "close done",
    "held space", "go ok", "mic granted", "listen", "busy finger listening", "end release", "close done"]);
  assert.deepEqual(steps.slice(0, 6).map(s => s[2]), [0, 120, 0, 50, 0, 60], "a press's ms since it came down");
  for (const [s, way, ms, why] of steps) {
    assert.match(s, /^[a-z]+$/);
    assert.ok(way === undefined || ["space", "finger", "clip"].includes(way));
    assert.ok(ms === undefined || (Number.isInteger(ms) && ms >= 0));
    assert.ok(why === undefined || /^[a-z-]{1,24}$/.test(why), why);
  }
});

// ---- the press that waits, heard; the start asked again (Dec 7, after the review) ---------------
// A press made while the last listening was ending waited with no microphone and no sign, so what was
// said meanwhile was lost; a start asked again showed the plain record button, and a press let go of
// before it listened still sent one more start. A waiting hold now opens its microphone at once, and
// what it hears goes once the last words are in; a start asked again shows the ring at once.

// a page whose microphones open only when the test says (gate n opens the n-th; the first opens at once)
function slowMicPage(over: any = {}) {
  const gates: (() => void)[] = [], tracks: any[] = [];
  const getUserMedia = () => {
    const d = deferred();
    const track: any = { stopped: false, muted: false, readyState: "live",
      stop() { track.stopped = true; track.readyState = "ended"; },
      getSettings: () => ({ sampleRate: 48000 }), addEventListener() {}, removeEventListener() {} };
    tracks.push(track);
    gates.push(() => d.resolve({ getTracks: () => [track], getAudioTracks: () => [track] }));
    if (gates.length === 1) gates[0]();
    return d.promise;
  };
  const page = fakePage({ ...over, getUserMedia });
  return Object.assign(page, { gates, tracks });
}

// a first Space hold that heard something and was let go of, its last words still to come (end)
async function lastWordsComing(page: any) {
  page.wiring.setOn(true);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  page.keyup(key(" "));
  await settle();
  assert.ok(has(page.clip, "coming"), "the last words are coming");
}

test("a hold let go of while it waits keeps what it heard: its microphone closes then, with the off sound, and what it heard goes once the last words are in, after them, on the Mac and the phone", async () => {
  for (const platform of ["mac", "phone"]) {
    for (const way of platform === "phone" ? ["space", "finger"] : ["space"]) {
      const name = platform + " " + way;
      const end = deferred();
      let ends = 0;
      const page = fakePage({ platform, reply: (url: string) => {
        if (!url.startsWith("/speech/end")) return undefined;
        ends++;
        return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Said while it waited.", n: 1 }], done: true } };
      } });
      const sounds = () => page.audio.heard.sounds.map(cueKind);
      await lastWordsComing(page);
      page.clock.advance(300);
      if (way === "space") page.keydown(key(" "));
      else page.doc.fire("pointerdown", { ...touch(), target: page.field });
      page.clock.advance(D.HOLD_MS);
      await settle();
      assert.ok(has(page.clip, "rec"), name + ": the record button");
      page.frame();
      page.frame();
      if (way === "space") page.keyup(key(" "));
      else page.doc.fire("pointerup", touch());
      await settle();
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": its microphone closed as it was let go of");
      assert.deepEqual(sounds(), ["on", "off", "on", "off"], name);
      assert.ok(has(page.clip, "coming") && !has(page.clip, "rec"), name + ": the ring again, for the words still coming");
      assert.equal(startsOf(page), 1, name + ": waiting for the last words");
      assert.deepEqual(page.notes, [], name);
      end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }], done: true } });
      await settle();
      page.clock.advance(0);
      await settle();
      page.clock.advance(D.TAIL_MS);
      await settle();
      assert.equal(startsOf(page), 2, name + ": then what it heard goes");
      assert.deepEqual(page.compose.words(), ["First.", "Said while it waited."], name + ": after the last words");
      const sent = soundSent(page);
      assert.equal(sent[1], sent[0] * 2, name + ": all of it");
      assert.deepEqual(sounds(), ["on", "off", "on", "off"], name + ": no more sounds");
      assert.ok(!has(page.clip, "rec") && !has(page.clip, "coming"), name + ": and it is over");
      assert.deepEqual(page.notes, [], name);
      assert.equal(page.audio.opened, 2, name);
      if (way === "finger") assert.deepEqual(page.holds, [true, false], name + ": the box kept still while held, as ever");
    }
  }
});

test("the record button of a hold that waits stops it as letting go does, and what it heard still goes after the last words", async () => {
  const end = deferred();
  let ends = 0;
  const page = fakePage({ reply: (url: string) => {
    if (!url.startsWith("/speech/end")) return undefined;
    ends++;
    return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Stopped.", n: 1 }], done: true } };
  } });
  const sounds = () => page.audio.heard.sounds.map(cueKind);
  await lastWordsComing(page);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.frame();
  const press = page.doc.fire("pointerdown", { ...point(), target: page.clip });
  await settle();
  const click = clickEvent(page.clip);
  page.doc.fire("click", click);
  assert.ok(click.prevented, "its click opens no picker");
  assert.ok(press && page.audio.tracks.every((t: any) => t.stopped), "its microphone closed");
  assert.deepEqual(sounds(), ["on", "off", "on", "off"]);
  assert.ok(has(page.clip, "coming") && !has(page.clip, "rec"));
  // the space still held, then let go of: nothing more
  page.keydown(key(" ", { repeat: true }));
  page.keyup(key(" "));
  await settle();
  assert.deepEqual(sounds(), ["on", "off", "on", "off"]);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }], done: true } });
  await settle();
  page.clock.advance(0);
  await settle();
  assert.deepEqual(page.compose.words(), ["First.", "Stopped."]);
  assert.deepEqual(page.notes, []);
});

test("speech turned off or the device offline while a hold waits, held or let go of, sends nothing of it and leaves no microphone open", async () => {
  for (const why of ["off", "offline"]) {
    for (const held of [true, false]) {
      const name = why + (held ? ", held" : ", let go of");
      const end = deferred();
      const page = fakePage({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
      await lastWordsComing(page);
      page.keydown(key(" "));
      page.clock.advance(D.HOLD_MS);
      await settle();
      page.frame();
      if (!held) { page.keyup(key(" ")); await settle(); }
      if (why === "off") page.wiring.setOn(false);
      else page.win.fire("offline", {});
      await settle();
      assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": no microphone open");
      assert.ok(!has(page.clip, "rec"), name);
      end.resolve({ status: 200, data: { events: [], done: true } });
      await settle();
      page.clock.advance(1000);
      await settle();
      assert.equal(startsOf(page), 1, name + ": nothing of it went");
      assert.ok(!has(page.clip, "rec") && !has(page.clip, "coming"), name);
    }
  }
});

test("a waiting hold whose microphone comes only after the last words are in listens on it, with one record button and one on sound", async () => {
  const end = deferred();
  let ends = 0;
  const page = slowMicPage({ reply: (url: string) => {
    if (!url.startsWith("/speech/end")) return undefined;
    ends++;
    return ends === 1 ? end.promise : { status: 200, data: { events: [{ kind: "final", text: "Late microphone.", n: 1 }], done: true } };
  } });
  const sounds = () => page.audio.heard.sounds.map(cueKind);
  await lastWordsComing(page);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.ok(!has(page.clip, "rec"), "no record button before its microphone");
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 1 }], done: true } });
  await settle();
  page.clock.advance(0);
  await settle();
  assert.equal(startsOf(page), 2, "the last words are in: it starts");
  assert.ok(!has(page.clip, "rec"), "still no microphone");
  page.gates[1]();
  await settle();
  assert.ok(has(page.clip, "rec"), "the record button as its microphone opens");
  assert.deepEqual(sounds(), ["on", "off", "on"], "one on sound");
  page.frame();
  page.keyup(key(" "));
  await settle();
  assert.deepEqual(page.compose.words(), ["First.", "Late microphone."]);
  assert.ok(page.tracks.every((t: any) => t.stopped));
  assert.deepEqual(page.notes, []);
});

test("a waiting hold let go of before its microphone came on is put away: the microphone closed as it comes, and the line any such hold says", async () => {
  const end = deferred();
  const page = slowMicPage({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  const sounds = () => page.audio.heard.sounds.map(cueKind);
  await lastWordsComing(page);
  page.keydown(key(" "));
  page.clock.advance(D.HOLD_MS + 200);
  await settle();
  page.keyup(key(" "));
  await settle();
  assert.deepEqual(page.notes, [], "not before the microphone answers");
  page.gates[1]();
  await settle();
  assert.ok(page.tracks.every((t: any) => t.stopped), "closed as it came");
  assert.deepEqual(page.notes, [DRAFTS.early]);
  assert.deepEqual(sounds(), ["on", "off"], "no sound for it");
  end.resolve({ status: 200, data: { events: [], done: true } });
  await settle();
  page.clock.advance(1000);
  await settle();
  assert.equal(startsOf(page), 1, "nothing of it went");
});

test("a start asked again shows the ring around the record button at once, not the plain microphone, until the board answers", async () => {
  const go = deferred();
  let tries = 0;
  const s = oneSession({ platform: "phone", reply: (url: string) => {
    if (url.startsWith("/speech/start")) return ++tries === 1 ? "network" : go.promise;
    return undefined;
  } });
  s.start();
  await settle();
  s.push(3200);
  assert.equal(s.talk.state(), "listening");
  assert.equal(s.looks.at(-1), "stuck", "the ring, before STUCK_MS");
  await passingExactly(s.clock, D.RETRY_MS);
  assert.equal(tries, 2);
  assert.equal(s.looks.at(-1), "stuck", "while the next try is on its way");
  go.resolve({ status: 200, data: { session: "s1", hold: 120 } });
  await settle();
  assert.equal(s.looks.at(-1), null, "gone once the board answers");
  assert.deepEqual(s.notes, []);
});

test("a press let go of before it listened while its start is asked again sends no more starts and closes at once, saying the Mac is out of reach", async () => {
  for (const platform of ["phone", "mac"]) {
    let tries = 0;
    const s = oneSession({ platform, mic: () => new Promise(() => {}),
      reply: (url: string) => (url.startsWith("/speech/start") ? (++tries, "network") : undefined) });
    s.start();
    await settle();
    assert.equal(tries, 1);
    s.clock.advance(D.RETRY_MS / 2);
    s.talk.end("release");
    await settle();
    s.clock.advance(D.RETRY_MS);
    await settle();
    assert.equal(tries, 1, platform + ": no start after the let go");
    assert.equal(s.talk.state(), "idle", platform + ": closed");
    assert.deepEqual(s.notes, [platform === "mac" ? DRAFTS.offlineMac : DRAFTS.offlinePhone], platform + ": said");
    s.clock.advance(D.OFFLINE_MS);
    await settle();
    assert.equal(tries, 1, platform);
    assert.equal(s.notes.length, 1, platform);
  }
});

// ---- what else the records showed (Dec 5 to 7) ----------------------------------------------------
// Two holds right after the microphone question's Allow heard no sound at all for 10 and 15 s, the
// audio standing still, under the plain record button; and seven holds in six minutes on Dec 5 were
// refused the microphone in about 0.3 s with no question shown, which the report could not explain.

test("the ring turns around the record button when no sound has come from the microphone STUCK_MS after it opened, and goes once sound comes", async () => {
  const s = oneSession({ platform: "phone" });
  s.start();
  await settle();
  assert.equal(s.talk.state(), "listening");
  s.clock.advance(D.STUCK_MS - D.PIECE_MS);
  await settle();
  assert.ok(!s.looks.includes("stuck"), "not before STUCK_MS");
  s.clock.advance(D.PIECE_MS * 2);
  await settle();
  assert.equal(s.looks.at(-1), "stuck", "nothing heard: the ring turns");
  s.push(3200);
  s.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(s.looks.at(-1), null, "sound came: gone");
  // a hold whose sound comes in time never shows it
  const heard = oneSession({ platform: "phone" });
  heard.start();
  await settle();
  await passing(heard.clock, 600, D.PIECE_MS);
  heard.push(3200);
  await passing(heard.clock, D.STUCK_MS * 2, D.PIECE_MS);
  assert.ok(!heard.looks.includes("stuck"));
});

test("the hold's report says what the browser said it would ask and where the page stood, also for a microphone refused", async () => {
  const reportsOf = (page: any) => page.board.urls().filter((u: string) => u.startsWith("/speech/hold"))
    .map((u: string) => Object.fromEntries(new URLSearchParams(u.split("?")[1])));
  // refused without the question, on screen
  const no = Object.assign(new Error("not allowed"), { name: "NotAllowedError" });
  const refused = fakePage({ platform: "phone", permission: "granted", getUserMedia: async () => { throw no; } });
  refused.wiring.setOn(true);
  refused.doc.fire("pointerdown", { ...touch(), target: refused.field });
  refused.clock.advance(D.HOLD_MS);
  await settle();
  refused.clock.advance(D.PERMISSION_MS);
  await settle();
  const [r] = reportsOf(refused);
  assert.deepEqual([r.end, r.err, r.ask, r.doc], ["denied", "NotAllowedError", "granted", "front"]);
  // a listening that heard, with the page out of the window's focus, then hidden
  for (const [hidden, focus, doc] of [[false, false, "blurred"], [true, true, "hidden"]] as [boolean, boolean, string][]) {
    const page = fakePage({ platform: "phone", permission: "prompt" });
    page.doc.hasFocus = () => focus;
    page.wiring.setOn(true);
    page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.doc.hidden = hidden;
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.doc.hidden = false;
    page.frame();
    page.doc.fire("pointerup", touch());
    await settle();
    const [one] = reportsOf(page);
    assert.deepEqual([one.ask, one.doc], ["prompt", doc], doc);
  }
  // the Mac's page, which does not ask the browser, says only where it stood
  const mac = fakePage();
  mac.wiring.setOn(true);
  mac.keydown(key(" "));
  mac.clock.advance(D.HOLD_MS);
  await settle();
  mac.frame();
  mac.keyup(key(" "));
  await settle();
  mac.clock.advance(D.KEYS_TAIL_MS);
  await settle();
  const [m] = reportsOf(mac);
  assert.deepEqual([m.ask, m.doc], [undefined, "front"]);
});

// ---- the hold after an Allow ----------------------------------------------------
// The records up to Dec 8: three holds heard no sound at all, each the hold right after an Allow
// whose press (or a held Space's repeats) had started the microphone's context before its
// microphone opened, a few tenths of a second after the Allow's microphone closed. Of the holds
// after an Allow whose context was still at rest as the microphone opened, 16 of 16 were heard. The
// press after a microphone that closed before any sound came from it leaves the context at rest,
// and the hold's microphone starts it once it is open; and a context that still stands once it has
// been stopped and started again has its microphone opened anew, once (the hold after each of the
// three, with a new microphone, was heard)

// a microphone's stream as the browser gives it, its one track written down on the page
function streamFor(page: any) {
  page.audio.opened++;
  const track: any = { stopped: false, muted: false, readyState: "live", stop() { track.stopped = true; track.readyState = "ended"; } };
  page.audio.tracks.push(track);
  return { getTracks: () => [track], getAudioTracks: () => [track] };
}
// a page whose microphones each wait until the test gives one (give): the first is the question's
function micsByHand(over: any = {}) {
  const asked: { resolve: (value: any) => void }[] = [];
  const page: any = fakePage({ permission: "prompt", ...over, getUserMedia: () => {
    const d = deferred();
    asked.push(d);
    return d.promise;
  } });
  const give = () => asked.shift()!.resolve(streamFor(page));
  return Object.assign(page, { asked, give });
}
const pressOf = (page: any, by: string) => {
  if (by === "space") page.keydown(key(" "));
  else if (by === "box") page.doc.fire("pointerdown", { ...touch(), target: page.field });
  else page.doc.fire("pointerdown", { ...point(), target: page.clip });
};
const liftOf = (page: any, by: string) => {
  if (by === "space") page.keyup(key(" "));
  else if (by === "box") { page.doc.fire("pointerup", touch()); page.doc.fire("click", clickEvent(page.field)); }
  else { page.doc.fire("pointerup", point()); page.doc.fire("click", clickEvent(page.clip)); }
};

test("the press after an Allow leaves the microphone's context at rest, and the next hold's microphone starts it once it is open (9:47:54 AM, Dec 8)", async () => {
  for (const [platform, by] of [["phone", "box"], ["phone", "space"], ["mac", "paperclip"], ["mac", "space"]]) {
    const name = platform + ", " + by;
    const page = micsByHand({ platform });
    page.wiring.setOn(true);
    // the hold that brings the question, ended by it
    pressOf(page, by);
    page.clock.advance(D.HOLD_MS);
    if (by === "box") { page.win.fire("blur", {}); page.doc.fire("pointercancel", touch()); }
    else liftOf(page, by);
    await settle();
    page.clock.advance(D.ASK_MS + 300);
    page.give();
    await settle();
    // the microphone's context, the one its node was made on (a phone's sounds have one of their own)
    const mic = page.audio.nodes[0].context;
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": the Allow says the microphone is allowed");
    assert.ok(page.audio.tracks[0].stopped, name + ": its microphone is closed as it arrives");
    assert.equal(mic.state, "suspended", name + ": and the context is at rest");
    // the next press, 0.34 s after the Allow's microphone closed
    page.clock.advance(340);
    const resumes = mic.resumes;
    pressOf(page, by);
    assert.equal(mic.resumes, resumes, name + ": the press does not start the context");
    page.clock.advance(D.HOLD_MS);
    await settle();
    if (by === "space") for (let i = 0; i < 6; i++) { page.keydown(key(" ", { repeat: true })); page.clock.advance(35); }
    await settle();
    assert.equal(page.asked.length, 1, name + ": the hold asks for its microphone");
    assert.equal(mic.state, "suspended", name + ": nor do the hold or a held Space's repeats: it rests until the microphone is open");
    assert.equal(mic.resumes, resumes, name);
    page.clock.advance(300);
    page.give();
    await settle();
    assert.equal(mic.state, "running", name + ": the open microphone starts it");
    assert.equal(mic.resumes, resumes + 1, name + ": once");
    assert.equal(page.compose.faint().at(-1), "", name + ": the hold listens");
    assert.ok(page.clip.classList.contains("rec"), name + ": with the record button");
    page.frame();
    page.clock.advance(D.PIECE_MS);
    await settle();
    assert.ok(page.board.urls().includes("/speech/audio?session=s1&got=0&seq=0"), name + ": and its sound goes to the board");
    liftOf(page, by);
    await settle();
    assert.equal(mic.state, "suspended", name + ": at rest once the hold ends");
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": no microphone is left open");
    assert.deepEqual(page.notes, [DRAFTS.allowed], name + ": and nothing more is said");
    // a press after a hold that heard sound is as it always was: it starts the context at once
    if (by !== "space") {
      page.clock.advance(D.KEYS_TAIL_MS);
      pressOf(page, by);
      assert.equal(mic.state, "running", name + ": the press after a hold that heard sound starts it");
      liftOf(page, by);
      await settle();
      assert.equal(mic.state, "suspended", name + ": and a tap puts it back to rest");
    }
  }
});

test("the Allow's microphone opens nothing: no listening, no record button, no sound and the microphone off, on the phone and the Mac", async () => {
  for (const [platform, by] of [["phone", "box"], ["phone", "space"], ["mac", "paperclip"]]) {
    const name = platform + ", " + by;
    const page = micsByHand({ platform });
    page.wiring.setOn(true);
    pressOf(page, by);
    page.clock.advance(D.HOLD_MS);
    if (by === "box") { page.win.fire("blur", {}); page.doc.fire("pointercancel", touch()); }
    else liftOf(page, by);
    await settle();
    page.clock.advance(D.ASK_MS + 300);
    page.give();
    await settle();
    page.clock.advance(D.END_MS + D.OPEN_MS);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is off");
    assert.ok(!page.clip.classList.contains("rec"), name + ": no record button");
    assert.equal(page.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing listened for");
    assert.deepEqual(page.audio.heard.sounds.map(cueKind), [], name + ": no sound");
    assert.equal(page.audio.nodes[0].context.state, "suspended", name + ": the microphone's context at rest");
    assert.equal(page.audio.opened, 1, name + ": no other microphone opened");
  }
});

// a context that says it runs and draws nothing however often it is stopped and started, until a new
// microphone's sound is put on it (the three holds after an Allow, Dec 5, 7 and 8)
function frozenContext(page: any) {
  const Made = page.win.AudioContext;
  page.win.AudioContext = class extends Made {
    frozen = true;
    sources = 0;
    draws() { return !this.frozen && super.draws(); }
    createMediaStreamSource() {
      if (this.sources++ > 0) this.frozen = false;
      return super.createMediaStreamSource();
    }
  };
}

test("a context that still stands after it was stopped and started again has its microphone opened anew, once, and the hold is heard", async () => {
  const page = fakePage({ platform: "phone" });
  frozenContext(page);
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  const mic = page.audio.contexts[0];
  assert.equal(mic.state, "running", "it says it runs");
  const audioPosts = () => page.board.urls().filter((u: string) => u.startsWith("/speech/audio")).length;
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(), 0, "and hands nothing on");
  page.clock.advance(D.WAKE_MS - D.PIECE_MS);
  await settle();
  assert.equal(mic.suspends, 1, "the first look that finds its clock standing stops and starts it");
  assert.equal(page.audio.opened, 1, "on the same microphone");
  page.clock.advance(D.WAKE_MS);
  await settle();
  assert.equal(page.audio.opened, 2, "the next, finding it still standing, opens the microphone anew");
  assert.ok(page.audio.tracks[0].stopped, "the old microphone is stopped");
  assert.ok(!page.audio.tracks[1].stopped, "the new one is open");
  assert.equal(mic.suspends, 2, "the context put to rest before the new microphone came");
  assert.equal(mic.state, "running", "and started once it is open");
  assert.equal(page.audio.nodes.length, 1, "the same node, on the same context: the listening goes on as it was");
  assert.equal(page.audio.nodes[0].context, mic);
  assert.ok(page.clip.classList.contains("rec"), "the record button stays");
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(audioPosts(), 1, "the hold's sound reaches the board");
  page.clock.advance(D.WAKE_MS * 10);
  await settle();
  assert.equal(page.audio.opened, 2, "once is all");
  page.doc.fire("pointerup", touch());
  await settle();
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "letting go closes it");
  assert.equal(mic.state, "suspended", "and puts the context to rest");
  const r = reportOf(page);
  assert.deepEqual([r.wakes, r.woke, r.track_end], [2, 1, "live"], "the report: two looks found it standing, the next moving, on the new track");
  assert.ok(Number(r.frames) > 0, "with its sound");
  assert.deepEqual(page.audio.heard.sounds.map(cueKind), ["on", "off"], "one on sound and one off");
});

test("a context that stands for good is opened anew once, then only stopped and started, and a hold let go of while the new microphone comes closes it as it comes", async () => {
  // stands for good: the new microphone brings nothing back either
  const page = fakePage({ platform: "phone" });
  const Made = page.win.AudioContext;
  page.win.AudioContext = class extends Made { draws() { return false; } };
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  await passing(page.clock, D.WAKE_MS * 8, D.WAKE_MS);
  assert.equal(page.audio.opened, 2, "one new microphone in the hold");
  assert.ok(page.audio.nodes[0].context.suspends >= 6, "and the stops and starts go on");
  page.doc.fire("pointerup", touch());
  await settle();
  assert.ok(page.audio.tracks.every((t: any) => t.stopped), "no microphone left open");
  // let go of while the new microphone is still coming
  const later = deferred();
  let calls = 0;
  const slow: any = fakePage({ platform: "phone", getUserMedia: () => (++calls === 1 ? Promise.resolve(streamFor(slow)) : later.promise) });
  frozenContext(slow);
  slow.wiring.setOn(true);
  slow.doc.fire("pointerdown", { ...touch(), target: slow.field });
  slow.clock.advance(D.HOLD_MS);
  await settle();
  slow.clock.advance(D.WAKE_MS);
  await settle();
  slow.clock.advance(D.WAKE_MS);
  await settle();
  assert.equal(calls, 2, "the new microphone is asked for");
  slow.doc.fire("pointerup", touch());
  await settle();
  const ctx = slow.audio.nodes[0].context, resumes = ctx.resumes;
  assert.equal(ctx.state, "suspended", "the hold ends at rest");
  later.resolve(streamFor(slow));
  await settle();
  assert.ok(slow.audio.tracks.every((t: any) => t.stopped), "the new microphone is closed as it comes");
  assert.equal(ctx.state, "suspended", "and starts nothing");
  assert.equal(ctx.resumes, resumes);
});

// ---- a refusal without the question ---------------------------------------------
// An iPhone whose question about the microphone was cancelled three times in one page load refuses
// every hold after them at once, without asking, until the page loads again (the simulator, Dec 8;
// on Dec 5 seven holds in a row failed so until a reload). The phone page loads itself again then,
// once, keeping what is typed and the open card, so the next hold brings the question back

const notAllowed = () => Object.assign(new Error("not allowed"), { name: "NotAllowedError" });
// a phone page whose microphone is refused, page.after ms after it is asked for (0: at once), with the
// browser saying it would ask (over.permission, else prompt); its loads of itself written down
// (over.reloads false: one that cannot happen; over.noReload: a page with no load of its own), and its
// record's steps
function refusingPage(store: Map<string, string>, over: any = {}) {
  const reloads: number[] = [], steps: string[] = [];
  const page: any = fakePage({ platform: "phone", permission: "prompt", sessionStore: store, ...over,
    getUserMedia: () => new Promise((_yes, no) => {
      if (page.after) page.clock.wait(page.after, () => no(notAllowed()));
      else no(notAllowed());
    }),
    hooks: {
      reload: over.noReload ? undefined : () => { reloads.push(page.clock.now()); return Promise.resolve(over.reloads !== false); },
      trail: (s: string, _way?: string, _ms?: number, why?: string) => { steps.push(s + (why ? " " + why : "")); },
      ...over.hooks,
    } });
  page.after = over.after || 0;
  // a finger held on the reply box until the microphone has answered, and lifted, and the box's
  // quiet after it over
  const hold = async () => {
    page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.clock.advance(D.HOLD_MS);
    await settle();
    if (page.after) { page.clock.advance(page.after); await settle(); }
    page.clock.advance(0);
    await settle();
    page.doc.fire("pointerup", touch());
    await settle();
    page.clock.advance(D.TAIL_MS + 100);
    await settle();
  };
  return Object.assign(page, { reloads, steps, hold });
}

test("on the phone a microphone refused without the question loads the page again once, saying nothing, and a refusal right after that load says the microphone is off", async () => {
  const store = new Map<string, string>();
  const page = refusingPage(store);
  page.wiring.setOn(true);
  await page.hold();
  assert.equal(page.reloads.length, 1, "the page loads itself again");
  assert.deepEqual(page.notes, [], "and says nothing first");
  assert.equal(store.get("facilitator-mic-reload"), "1", "marked for the page that loads");
  assert.ok(page.steps.includes("nomic unasked"), "the page's record says it was refused without the question");
  const r = reportOf(page);
  assert.deepEqual([r.end, r.err, r.ask], ["denied", "NotAllowedError", "prompt"], "the hold's report is as before");
  assert.equal(page.audio.tracks.length, 0, "no microphone opened");
  // the page that loads takes the mark away; refused without the question again, it says so
  const next = refusingPage(store);
  assert.equal(store.size, 0, "the mark is taken away as the page loads");
  next.wiring.setOn(true);
  await next.hold();
  assert.equal(next.reloads.length, 0, "it does not load again");
  assert.deepEqual(next.notes, [DRAFTS.blockedPhone], "it says the microphone is off");
  await next.hold();
  assert.equal(next.reloads.length, 0, "nor at the hold after it");
  assert.deepEqual(next.notes, [DRAFTS.blockedPhone, DRAFTS.blockedPhone]);
  // the question comes back and is cancelled: a later refusal without it loads the page again
  next.after = D.ASK_MS + 300;
  await next.hold();
  assert.equal(next.reloads.length, 0, "a refusal that took the question loads nothing");
  assert.equal(next.notes.length, 3, "and says the line");
  next.after = 0;
  await next.hold();
  assert.equal(next.reloads.length, 1, "the next refusal without it loads the page again");
  assert.equal(next.notes.length, 3, "saying nothing");
});

// the refusal comes as the hold starts, with the finger still on the box: a page loaded under that
// finger never got its next press, which the iPhone took for its own long press (the simulator, Dec 8:
// 20 of 20 next holds started nothing). The page loads itself again once the finger is off the box
// and the box's quiet after it is over
test("a refusal without the question loads the page again only once the finger is off the box and its quiet is over", async () => {
  const store = new Map<string, string>();
  const page = refusingPage(store);
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...touch(), target: page.field });
  page.clock.advance(D.HOLD_MS);
  await settle();
  page.clock.advance(0);
  await settle();
  assert.ok(page.steps.includes("nomic unasked"), "refused without the question");
  page.clock.advance(5000);
  await settle();
  assert.equal(page.reloads.length, 0, "no load while the finger is still on the box");
  page.doc.fire("pointerup", touch());
  await settle();
  page.clock.advance(D.TAIL_MS - 60);
  await settle();
  assert.equal(page.reloads.length, 0, "nor in the box's quiet after it");
  page.clock.advance(160);
  await settle();
  assert.equal(page.reloads.length, 1, "then the page loads itself again");
  assert.deepEqual(page.notes, [], "saying nothing");
});

// On the phone the page's load asks the board for the page first (pageReload: the service worker's
// fetch of the page, over Tailscale, up to 8 seconds), and the check that nothing is held was made
// before that fetch only, so a hold pressed during the fetch was loaded under the finger, and the hold
// after it started nothing (the review, Dec 8: the simulator's page is on 127.0.0.1, where the load is
// at once). The page's load looks again at the moment it reloads
// A phone page refused without the question whose load of itself is pageReload with its fetch held
// back until a test lets it through (through()): then, as pageReload does, it reloads only if the
// still it was given says so, and answers true either way (reloaded, or no longer wanted). asked:
// the page's clock at each ask for the page; loads: at each reload the page's own fetch made
function slowFetchPage(store: Map<string, string>) {
  const asked: number[] = [], loads: number[] = [];
  const fetch: { through: () => void } = { through: () => {} };
  const page = refusingPage(store, { hooks: { reload: (still?: () => boolean) => {
    asked.push(page.clock.now());
    return new Promise<void>(resolve => { fetch.through = resolve; }).then(() => {
      if (!still || still()) loads.push(page.clock.now());
      return true;
    });
  } } });
  return Object.assign(page, { asked, loads, fetch });
}

for (const way of ["the finger on the reply box", "the Space key"]) {
  test("a hold pressed while the page is fetched for its load is not loaded under, with " + way + ": the page loads once it is let go of and its quiet is over", async () => {
    const store = new Map<string, string>();
    const page = slowFetchPage(store);
    page.wiring.setOn(true);
    const space = way === "the Space key";
    // the first hold is refused without the question and let go of; the page asks for its page
    await page.hold();
    assert.equal(page.asked.length, 1, "the page asked for its page");
    assert.equal(page.loads.length, 0, "and has not loaded: the fetch is held back");
    // a hold begins in the fetch
    if (space) page.keydown(key(" ")); else page.doc.fire("pointerdown", { ...touch(), target: page.field });
    page.clock.advance(D.HOLD_MS);
    await settle();
    page.clock.advance(0);
    await settle();
    // the fetch ends with the hold still on
    page.fetch.through();
    await settle();
    assert.equal(page.loads.length, 0, "no load under the finger");
    assert.deepEqual(page.audio.locationReloads, [], "nor the page's own");
    page.clock.advance(5000);
    await settle();
    assert.deepEqual([page.loads.length, page.audio.locationReloads.length], [0, 0], "none while it is held");
    if (space) page.keyup(key(" ")); else page.doc.fire("pointerup", touch());
    await settle();
    if (!space) {
      page.clock.advance(D.TAIL_MS - 60);
      await settle();
      assert.equal(page.audio.locationReloads.length, 0, "nor in the box's quiet after it");
      page.clock.advance(160);
    } else {
      page.clock.advance(100);
    }
    await settle();
    assert.equal(page.audio.locationReloads.length, 1, "then the page loads itself, once");
    assert.equal(page.loads.length, 0, "the page's own fetch had said no");
    assert.equal(page.asked.length, 1, "without asking for the page again");
    page.clock.advance(60000);
    await settle();
    assert.equal(page.audio.locationReloads.length, 1, "and no more");
    assert.equal(store.get("facilitator-mic-reload"), "1", "marked for the page that loads");
  });
}

test("a page whose fetch ends with nothing held loads at that moment, and the wire loads nothing more", async () => {
  const store = new Map<string, string>();
  const page = slowFetchPage(store);
  page.wiring.setOn(true);
  await page.hold();
  assert.equal(page.asked.length, 1);
  page.clock.advance(3000);
  await settle();
  page.fetch.through();
  await settle();
  assert.equal(page.loads.length, 1, "the page loads itself as its fetch ends");
  page.clock.advance(60000);
  await settle();
  assert.deepEqual(page.audio.locationReloads, [], "the wire loads nothing more");
  assert.equal(page.asked.length, 1, "nor asks again");
  assert.deepEqual(page.notes, [], "saying nothing");
});

test("a refusal the person chose, one that took the question, the Mac's narrow view and the Mac's page say the line as before and load nothing", async () => {
  for (const [name, over] of [
    ["the browser saying it would not ask (denied)", { permission: "denied" }],
    ["the browser saying it would ask without being able to (granted)", { permission: "granted" }],
    ["a refusal that took the question", { after: D.ASK_MS + 300 }],
    ["a page with no load of its own", { noReload: true }],
    ["the Mac's narrow view, which reports as the app and asks the browser nothing", { hooks: { device: "app" } }],
  ] as [string, any][]) {
    const store = new Map<string, string>();
    const page = refusingPage(store, over);
    page.wiring.setOn(true);
    await page.hold();
    assert.equal(page.reloads.length, 0, name + ": no load");
    assert.deepEqual(page.notes, [DRAFTS.blockedPhone], name + ": the line that the microphone is off");
    assert.equal(store.size, 0, name + ": nothing marked");
  }
  // the Mac's page, with a load of its own all the same
  let loads = 0;
  const mac = fakePage({ sessionStore: new Map(), getUserMedia: async () => { throw notAllowed(); },
    hooks: { reload: () => { loads++; return Promise.resolve(true); } } });
  mac.wiring.setOn(true);
  mac.keydown(key(" "));
  mac.clock.advance(D.HOLD_MS);
  await settle();
  mac.clock.advance(0);
  await settle();
  assert.equal(loads, 0, "the Mac: no load");
  assert.deepEqual(mac.notes, [DRAFTS.blockedMac], "the Mac: its line");
});

test("a load of the page that cannot happen says the line, and the next refusal without the question may try again", async () => {
  const store = new Map<string, string>();
  const page = refusingPage(store, { reloads: false });
  page.wiring.setOn(true);
  await page.hold();
  assert.equal(page.reloads.length, 1, "it tried");
  assert.deepEqual(page.notes, [DRAFTS.blockedPhone], "and says the microphone is off once it could not");
  assert.equal(store.size, 0, "the mark is taken away");
  await page.hold();
  assert.equal(page.reloads.length, 2, "the next refusal tries again");
});

test("the phone page loads itself again for a refusal without the question, and the Mac's narrow view does not", () => {
  assert.ok(PHONE_PAGE.includes("reload: macHost ? undefined : still => pageReload(still),"), "the phone page hands its own reload, with the look at the moment it reloads");
});
