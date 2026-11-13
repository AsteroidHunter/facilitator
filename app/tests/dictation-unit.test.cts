// Speech to text in the reply box, without a browser (dictation.js, and the
// two calls compose-format.js gained for it): the space hold and the
// paperclip hold and every way a listening stops, the microphone's audio
// turned into the board's format, the posts and the order their answers land
// in, how the words land, the line for each kind the board or the microphone
// answers, the Settings item, and that with no speech flag not one listener
// is on the page. A made-up page, clock, microphone and board stand in for
// the real ones: no browser starts, no microphone opens, nothing leaves this
// machine.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const D: DictationApi = require(path.join(ROOT, "dictation.js"));
const CF: ComposeFormatApi = require(path.join(ROOT, "compose-format.js"));

// the words as drafted for the person, each kind's own
const DRAFTS = {
  prompt: "Allow the microphone, then hold again.",
  blockedPhone: "The microphone is off for Facilitator. Turn it on in the iPhone's Settings.",
  blockedMac: "The microphone is off for Facilitator. Turn it on in System Settings, Privacy and Security, Microphone.",
  offlinePhone: "Can't reach your Mac.",
  unreachable: "Can't reach Cartesia.",
  refused: "Cartesia refused the key. Check it in Settings.",
  noCredit: "Your Cartesia credits have run out.",
  busy: "Already listening on another screen.",
  dropped: "Stopped listening: the connection dropped.",
  cap: "Listening stops after 5 minutes.",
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

function deferred() {
  let resolve: (value: any) => void = () => {};
  const promise = new Promise<any>(r => { resolve = r; });
  return { promise, resolve };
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
function clickEvent(target: any) {
  return { target, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
}

// the board's speech routes: each request written down, and answered by `reply`
// (or by default: a session, no words, and an end with nothing more to come). an
// answer is {status, data}, "network" for a request that never got one, or a
// promise of either, which a test settles when it likes
function fakeBoard(reply?: (url: string, entry: any) => any) {
  const asked: any[] = [];
  const fetch = async (url: string, init?: any) => {
    const entry = { url, body: init && init.body };
    asked.push(entry);
    let out = reply ? reply(url, entry) : undefined;
    if (out === undefined) {
      if (url.startsWith("/speech/start")) out = { status: 200, data: { session: "s1" } };
      else if (url.startsWith("/speech/end")) out = { status: 200, data: { events: [], done: true } };
      else out = { status: 200, data: { events: [] } };
    }
    out = await out;
    if (out === "network") throw new TypeError("Failed to fetch");
    return { ok: out.status >= 200 && out.status < 300, status: out.status, json: async () => out.data } as any;
  };
  const urls = () => asked.map(entry => entry.url);
  return { asked, fetch, urls };
}

// the reply box's two calls, written down
function fakeCompose() {
  const calls: any[] = [];
  return {
    calls,
    listening: (ta: any, state: any) => { calls.push(["listening", state ? state.words : null]); },
    insertWords: (ta: any, text: string) => { calls.push(["insert", text]); return true; },
    unType: (ta: any, ch: string) => { calls.push(["untype", ch]); return true; },
    words: () => calls.filter(c => c[0] === "insert").map(c => c[1]),
    faint: () => calls.filter(c => c[0] === "listening").map(c => c[1]),
  };
}

// a microphone a test feeds by hand
function fakeMic() {
  let take: ((pcm: Int16Array, level: number) => void) | null = null;
  const mic = { closed: 0, frames(fn: any) { take = fn; }, close() { mic.closed++; } };
  return { mic, push: (samples: number) => take && take(new Int16Array(samples), 0.2) };
}

// one listening without a page, on the stand-ins
function oneSession(over: any = {}) {
  const clock = fakeClock(), board = fakeBoard(over.reply), compose = fakeCompose();
  const { mic, push } = fakeMic();
  const notes: string[] = [], steps: string[] = [];
  let shown = "b1";
  const talk = D.session({
    fetch: board.fetch, clock, platform: over.platform || "mac",
    mic: over.mic || (async () => mic),
    permission: over.permission || (async () => "granted"),
    compose, note: (box, text) => notes.push(text), shown: () => shown,
    beforeMic: () => steps.push("before"), afterMic: () => steps.push("after"),
  });
  const ta = {};
  return { clock, board, compose, mic, push, notes, steps, talk, ta,
    start: () => talk.start({ box: "b1", ta: ta as any }), show: (id: string) => { shown = id; } };
}

// a page around wire: a document and a window that keep their listeners and fire
// them, a card with its reply box and paperclip, the browser's audio stand-ins,
// and the board
function fakePage(over: any = {}) {
  const clock = fakeClock(), board = fakeBoard(over.reply), compose = fakeCompose();
  const notes: string[] = [], audio: any = { contexts: [], nodes: [], tracks: [], opened: 0 };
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
    state = "suspended"; sampleRate = 48000; destination = {};
    audioWorklet = { addModule: async () => {} };
    constructor() { audio.contexts.push(this); }
    resume() { this.state = "running"; return Promise.resolve(); }
    suspend() { this.state = "suspended"; return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  }
  class Node {
    port: any = { onmessage: null, postMessage() {} };
    constructor() { audio.nodes.push(this); }
    connect() {}
    disconnect() {}
  }
  const win: any = Object.assign(target(), {
    performance: { now: clock.now },
    setTimeout: (fn: () => void, ms: number) => clock.wait(ms, fn),
    clearTimeout: (id: number) => clock.cancel(id),
    fetch: board.fetch,
    AudioContext: Context, AudioWorkletNode: Node, ComposeFormat: compose,
    navigator: {
      permissions: { query: async () => ({ state: over.permission || "granted" }) },
      mediaDevices: { getUserMedia: over.getUserMedia || (async () => {
        audio.opened++;
        const track = { stopped: false, stop() { track.stopped = true; } };
        audio.tracks.push(track);
        return { getTracks: () => [track] };
      }) },
    },
  });
  const ta = { selectionStart: 4, selectionEnd: 4, value: "abc " };
  const clip = { rect: { left: 0, top: 0, right: 20, bottom: 20 }, getBoundingClientRect() { return clip.rect; },
                 closest: (sel: string) => (sel === ".clipbtn" ? clip : null) };
  const elsewhere = { closest: () => null };
  const state = { focused: true, titleEdited: false, shown: "b1", kb: false };
  const wiring = D.wire({
    platform: over.platform || "mac",
    focusedBox: () => (state.focused && !state.kb ? { box: "b1", ta: ta as any } : null),
    clipBox: el => (el === (clip as any) && !state.titleEdited ? { box: "b1", ta: ta as any } : null),
    shown: () => state.shown,
    note: (box, text) => notes.push(text),
  }, { doc, win });
  // the frames the worklet would hand the page: 100 ms of the microphone's own rate
  const frame = () => { for (const node of audio.nodes) if (node.port.onmessage) node.port.onmessage({ data: new Float32Array(4800) }); };
  return { clock, board, compose, notes, audio, doc, win, ta, clip, elsewhere, state, wiring, frame, classes,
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
  const hold = D.clipHold({ clock, armed: () => armedTo, inside, onPress: () => seen.push("press"),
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

// ---- with no speech flag -------------------------------------------------------

test("with no speech flag not one listener is on the page, and on and off again takes every one away", () => {
  const page = fakePage();
  assert.equal(page.listeners(), 0, "nothing at all until the reading says a key is kept");
  const down = key(" "), again = key(" ", { repeat: true });
  page.keydown(down);
  page.keydown(again);
  page.clock.advance(1000);
  assert.equal(down.prevented || again.prevented, false);
  assert.deepEqual(page.board.asked, []);
  assert.deepEqual(page.compose.calls, []);
  page.wiring.setOn(true);
  assert.equal(page.wiring.on(), true);
  assert.ok(page.classes.has("speechon"));
  assert.equal(page.doc.kept.filter((k: any) => k.capture).length, 7, "keys, presses and the click, in the capture pass");
  assert.deepEqual(page.win.kept.map((k: any) => k.type).sort(), ["blur", "offline", "pagehide"]);
  page.wiring.setOn(false);
  assert.equal(page.listeners(), 0);
  assert.ok(!page.classes.has("speechon"));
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
  assert.deepEqual(page.board.urls(), ["/speech/start?box=b1"]);
  assert.equal(page.audio.opened, 1, "the microphone opens at the hold");
  page.frame();
  page.frame();
  page.clock.advance(D.PIECE_MS);
  await settle();
  assert.equal(page.board.asked[1].url, "/speech/audio?session=s1&seq=0");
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
  assert.equal(page.board.asked.at(-1).url, "/speech/end?session=s1&seq=2");
  assert.equal(page.board.asked.at(-1).body.byteLength, 1600 * 2, "the rest of the audio goes with the end");
  assert.deepEqual(page.compose.words(), ["So the build.", "Ship it."], "the last words land");
  assert.equal(page.compose.faint().at(-1), null, "and the box stops listening");
  assert.deepEqual(page.notes, []);
});

test("blur, a hidden page, another card, another key and the five minute cap each stop a listening", async () => {
  const stops: [string, (page: any) => void][] = [
    ["blur", page => page.win.fire("blur", {})],
    ["hidden", page => { page.doc.hidden = true; page.doc.fire("visibilitychange", {}); }],
    ["pagehide", page => page.win.fire("pagehide", {})],
    ["card", page => { page.state.shown = "b2"; page.clock.advance(D.PIECE_MS); }],
    ["key", page => page.keydown(key("x"))],
    ["cap", page => page.clock.advance(D.CAP_MS)],
  ];
  for (const [name, stop] of stops) {
    const page = await listeningPage();
    assert.ok(page.compose.faint().length, name + ": listening");
    stop(page);
    await settle();
    assert.ok(page.audio.tracks.every((t: any) => t.stopped), name + ": the microphone is closed");
    assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")), name + ": the board is told");
    assert.equal(page.compose.faint().at(-1), null, name + ": the box stops listening");
    assert.deepEqual(page.notes, name === "cap" ? [DRAFTS.cap] : [], name);
  }
});

test("a paperclip hold listens through the page, and its click is held back from the picker", async () => {
  const page = fakePage();
  page.wiring.setOn(true);
  page.doc.fire("pointerdown", { ...point(), target: page.clip });
  assert.equal(page.audio.contexts.length, 1, "the audio is started at the press itself");
  assert.equal(page.audio.contexts[0].state, "running");
  page.clock.advance(D.HOLD_MS);
  await settle();
  assert.deepEqual(page.board.urls(), ["/speech/start?box=b1"]);
  page.doc.fire("pointerup", point());
  const click = page.doc.fire("click", clickEvent(page.clip));
  assert.equal(click.stopped, true);
  await settle();
  assert.ok(page.board.urls().some((u: string) => u.startsWith("/speech/end")));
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

// ---- the order of the posts ------------------------------------------------------

test("posts go in order, at most IN_FLIGHT at a time, and their answers land in the order of the posts", async () => {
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
  held["1"].resolve({ status: 200, data: { events: [{ kind: "final", text: "two" }] } });
  await settle();
  assert.deepEqual(s.compose.words(), [], "the later answer waits for the earlier one");
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "one" }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["one", "two"]);
  assert.deepEqual(Object.keys(held), ["0", "1", "2"], "a slot came free and the next piece went");
  const seqs = s.board.urls().filter((u: string) => u.startsWith("/speech/audio")).map((u: string) => u.split("seq=")[1]);
  assert.deepEqual(seqs, ["0", "1", "2"]);
});

test("with the board's numbers on the words, an older update never replaces a newer one, and every final lands", async () => {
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
  for (let piece = 0; piece < 2; piece++) {
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
  }
  // the second post was answered with the newer words, the first with older ones
  held["1"].resolve({ status: 200, data: { events: [{ kind: "update", text: "the plan works", n: 4 }] } });
  held["0"].resolve({ status: 200, data: { events: [{ kind: "final", text: "First.", n: 2 }, { kind: "update", text: "the plan", n: 3 }] } });
  await settle();
  assert.deepEqual(s.compose.words(), ["First."]);
  assert.equal(s.compose.faint().at(-1), "the plan works");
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

test("updates replace the faint words, and finals arriving within TAIL_MS of the release still land", async () => {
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
  s.clock.advance(D.TAIL_MS - 100);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "The plan works." }], done: true } });
  await settle();
  assert.deepEqual(s.compose.words(), ["The plan works."]);
  assert.equal(s.talk.state(), "idle");
});

test("words arriving after TAIL_MS are dropped", async () => {
  const end = deferred();
  const s = oneSession({ reply: (url: string) => (url.startsWith("/speech/end") ? end.promise : undefined) });
  s.start();
  await settle();
  s.talk.end("release");
  s.clock.advance(D.TAIL_MS);
  assert.equal(s.talk.state(), "idle");
  assert.equal(s.compose.faint().at(-1), null);
  end.resolve({ status: 200, data: { events: [{ kind: "final", text: "too late" }], done: true } });
  await settle();
  assert.deepEqual(s.compose.words(), []);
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
    assert.equal(CF.insertWords(after.el, "the board."), true);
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
  assert.equal(api.insertWords(ta, "the board."), true);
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

// ---- the lines -------------------------------------------------------------------

test("each kind gives its drafted line, on each page", () => {
  const both = (kind: string) => [D.line(kind, "mac"), D.line(kind, "phone")];
  assert.deepEqual(both("prompt"), [DRAFTS.prompt, DRAFTS.prompt]);
  assert.deepEqual(both("blocked"), [DRAFTS.blockedMac, DRAFTS.blockedPhone]);
  assert.deepEqual(both("offline"), [DRAFTS.dropped, DRAFTS.offlinePhone]);
  assert.deepEqual(both("unreachable"), [DRAFTS.unreachable, DRAFTS.unreachable]);
  assert.deepEqual(both("refused"), [DRAFTS.refused, DRAFTS.refused]);
  assert.deepEqual(both("no-credit"), [DRAFTS.noCredit, DRAFTS.noCredit]);
  assert.deepEqual(both("busy"), [DRAFTS.busy, DRAFTS.busy]);
  assert.deepEqual(both("ended"), [DRAFTS.dropped, DRAFTS.dropped]);
  assert.deepEqual(both("failed"), [DRAFTS.dropped, DRAFTS.dropped]);
  assert.deepEqual(both("cap"), [DRAFTS.cap, DRAFTS.cap]);
  assert.deepEqual(both("no-key"), [null, null]);
  assert.deepEqual(both(""), [null, null]);
  for (const text of Object.values(D.LINES)) assert.doesNotMatch(text, /—/, "no em dash");
});

test("a listening that cannot start says why, and the microphone is closed in every path", async () => {
  const cases: [string, any, string[]][] = [
    ["two already listening", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 429, data: { kind: "busy" } } : undefined) }, [DRAFTS.busy]],
    ["the key gone", { reply: (u: string) => (u.startsWith("/speech/start") ? { status: 409, data: { kind: "no-key" } } : undefined) }, []],
    ["the phone cannot reach the Mac", { platform: "phone", reply: (u: string) => (u.startsWith("/speech/start") ? "network" : undefined) }, [DRAFTS.offlinePhone]],
    ["the microphone refused on the Mac", { mic: async () => { const e = new Error("no"); e.name = "NotAllowedError"; throw e; } }, [DRAFTS.blockedMac]],
    ["the microphone refused on the phone", { platform: "phone", mic: async () => { const e = new Error("no"); e.name = "NotAllowedError"; throw e; } }, [DRAFTS.blockedPhone]],
    ["no microphone", { mic: async () => { const e = new Error("no"); e.name = "NotFoundError"; throw e; } }, []],
    ["the first prompt", { permission: async () => "prompt" }, [DRAFTS.prompt]],
  ];
  for (const [name, over, lines] of cases) {
    const s = oneSession(over);
    s.start();
    await settle();
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.notes, lines, name);
    assert.deepEqual(s.steps, ["before", "after"], name + ": the sound setting is put back once");
    assert.equal(s.compose.faint().filter((w: any) => w !== null).length, 0, name + ": nothing was listened for");
  }
});

test("a listening the board or the provider ends says why", async () => {
  const cases: [string, any, string[]][] = [
    ["Cartesia unreachable", { status: 200, data: { events: [], error: "unreachable" } }, [DRAFTS.unreachable]],
    ["the key refused", { status: 200, data: { events: [], error: "refused" } }, [DRAFTS.refused]],
    ["no credit left", { status: 200, data: { events: [], error: "no-credit" } }, [DRAFTS.noCredit]],
    ["the session gone", { status: 410, data: { kind: "ended" } }, [DRAFTS.dropped]],
    ["the line dropped", "network", [DRAFTS.dropped]],
  ];
  for (const [name, answer, lines] of cases) {
    const s = oneSession({ reply: (u: string) => (u.startsWith("/speech/audio") ? answer : undefined) });
    s.start();
    await settle();
    s.push(3200);
    s.clock.advance(D.PIECE_MS);
    await settle();
    assert.equal(s.talk.state(), "idle", name);
    assert.deepEqual(s.notes, lines, name);
    assert.equal(s.mic.closed, 1, name);
    assert.deepEqual(s.steps, ["before", "after"], name);
    const ends = s.board.urls().filter((u: string) => u.startsWith("/speech/end")).length;
    assert.equal(ends, name === "the session gone" ? 0 : 1, name + ": the board is told unless it said so itself");
  }
});

test("a hold let go while the microphone opens records nothing, and a prompt it brought is said", async () => {
  // let go before the microphone opened, quickly: nothing is said
  const quick = deferred();
  const a = oneSession({ mic: () => quick.promise, permission: async () => null });
  a.start();
  await settle();
  a.talk.end("release");
  quick.resolve(a.mic);
  await settle();
  assert.equal(a.talk.state(), "idle");
  assert.deepEqual(a.notes, []);
  assert.equal(a.mic.closed, 1);
  assert.ok(a.board.urls().some((u: string) => u.startsWith("/speech/end")), "the session the board opened is closed");
  // the browser's question still up after TAIL_MS: the line asks to hold again, and the
  // microphone that opens afterwards is closed at once
  const slow = deferred();
  const b = oneSession({ mic: () => slow.promise, permission: async () => null });
  b.start();
  await settle();
  b.talk.end("release");
  b.clock.advance(D.TAIL_MS);
  assert.equal(b.talk.state(), "idle");
  assert.deepEqual(b.notes, [DRAFTS.prompt]);
  slow.resolve(b.mic);
  await settle();
  assert.equal(b.mic.closed, 1);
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

// ---- the pages ------------------------------------------------------------------------

test("both pages arm the holds from the board's reading alone, and lay out the same Settings item", () => {
  const mac = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  assert.match(mac, /dictation\.setOn\(!!state\.speech\)/);
  assert.match(phone, /phoneDictation\.setOn\(!!data\.speech\)/);
  for (const page of [mac, phone]) {
    assert.equal((page.match(/\.setOn\(/g) || []).length, 1, "nothing else turns them on");
    assert.match(page, /<script src="\/compose-format\.js"><\/script>\n<script src="\/dictation\.js"><\/script>/);
    const item = page.slice(page.indexOf('<div class="setrow setspeech">'), page.indexOf('id="setspeechremove"'));
    assert.match(item, /<span>Speech to text<\/span>/);
    assert.match(item, /Hold the space bar, or hold the paperclip, to talk into a reply box\. Your voice goes through your Mac to Cartesia\./);
    assert.match(item, /placeholder="Cartesia API key"/);
    // the key is hidden as it is typed, and kept from the password managers
    assert.match(item, /<input type="password" id="setspeechkey" [^>]*autocomplete="off"[^>]*data-1p-ignore/);
    assert.match(item, />Add key<\/button>/);
    assert.match(page, /id="setspeechremove" class="sp-btn" hidden>Remove<\/button>/);
    // the item sits in the Editor section
    const editor = page.indexOf('data-section="editor"'), agents = page.indexOf('data-section="agents"');
    assert.ok(editor < page.indexOf("setspeech") && page.indexOf("setspeech") < agents);
  }
  // the phone view the Mac frames may use the microphone, as the phone does
  assert.match(fs.readFileSync(path.join(ROOT, "mac-phone-view.js"), "utf8"), /"clipboard-read; clipboard-write; microphone"/);
});
