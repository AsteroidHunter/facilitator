// How the two pages play the sound a card's finished work asks for, with no browser: the
// reply chime's code is cut out of index.html and the phone's alert code out of m.html and
// each is run in a vm, after card-logic.js's own section for the sound, with the page around
// it replaced by small fakes (an AudioContext that counts the oscillators it is asked for, a
// clock, storage, a network). A sound's oscillators are told from the reply chime's two by
// their number: Gentle makes 6, Attention 18, Urgent 40.
//
//   board   a reading with a ring plays that sound once and no chime, though the window is
//           in front on the project the card is on; the speaker muted plays nothing; a
//           second window of the browser with the ring's time kept plays nothing; a
//           ring counts for the chime's two minutes; a reading with no ring leaves the
//           chime exactly as it was; the audio waking within 2 s plays and waking later
//           does not
//   phone   the audio is made inside the page's first tap, press or key, with a silent
//           buffer started in the same event, and sleeps between sounds, a sound waiting
//           included, so nothing is left awake for the phone to start again as the app
//           comes back; a ring wakes it with no tap, so a tap before the sound was asked
//           for is enough, and until it has run once a tap while a sound waits wakes it
//           too; no reading wakes it, and one puts to sleep audio found awake; a ring reads
//           the board's settings first and plays unless the speaker is muted, or the last
//           reading says so when the board does not answer; one ring plays once; the Mac's
//           narrow window plays nothing and listens to nothing; the audio goes to sleep
//           once nothing waits and the last sound has ended; the phone's audio session is
//           never touched
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
const MAC = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(APP, "m.html"), "utf8");

function cut(text: string, from: string, to: string, what: string){
  const a = text.indexOf(from), b = text.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `${what} was not found`);
  return text.slice(a, b);
}
const SOUND = cut(LOGIC, "// ---- the sound a card's finished work asks for", "// ---- end of the sound a card's finished work asks for",
  "card-logic.js's sound section");
const CHIME = cut(MAC, "// ---- the reply chime", "// The caret installs this callback below", "the board's reply chime");
// the phone's reading of the board's speaker (soundMuted, soundRead), which the ring reads first,
// and the alert code after it
const ALERT = cut(PHONE, "let soundMuted = false;", "// the minutes this page is in front and touched, told to the board", "the phone's speaker reading") +
  cut(PHONE, "// ---- a sound when a card's work is done", "// Editor, Speech to text: the key the board keeps", "the phone's alert code");

type Level = "gentle" | "attention" | "urgent";
interface Param { value: number; setValueAtTime(v: number, t: number): void; linearRampToValueAtTime(v: number, t: number): void;
  exponentialRampToValueAtTime(v: number, t: number): void }
interface Ctx { state: string; currentTime: number; oscs: number; resumed: number; suspended: number; buffers: number; sources: number;
  wake(): void }
interface Card { id: string; owner: string; turnTs: number; rang?: { level: Level; at: number }; sound?: { level: Level; marked: boolean } }

const param = (): Param => ({ value: 0, setValueAtTime(){}, linearRampToValueAtTime(){}, exponentialRampToValueAtTime(){} });

// an AudioContext class that keeps each context it makes. state is where a new one comes
// up; with wakes false a resume() waits until the test calls wake()
function audio(state: string, wakes: boolean){
  const made: Ctx[] = [];
  class Context {
    state = state; currentTime = 1; oscs = 0; resumed = 0; suspended = 0; buffers = 0; sources = 0;
    waiting: (() => void)[] = [];
    destination = {};
    constructor(){ made.push(this as unknown as Ctx); }
    resume(){
      this.resumed++;
      return new Promise<void>(done => {
        const up = () => { this.state = "running"; done(); };
        if (wakes) up(); else this.waiting.push(up);
      });
    }
    suspend(){ this.suspended++; this.state = "suspended"; return Promise.resolve(); }
    wake(){ for (const up of this.waiting.splice(0)) up(); }
    createGain(){ return { gain: param(), connect(){} }; }
    createOscillator(){
      this.oscs++;
      return { type: "", frequency: param(), connect(){}, start(){}, stop(){} };
    }
    createBuffer(){ this.buffers++; return {}; }
    createBufferSource(){ return { buffer: null, connect(){}, start: () => { this.sources++; } }; }
  }
  return { Context, made };
}
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
const card = (id: string, more: Partial<Card> = {}): Card => ({ id, owner: "facilitator", turnTs: 0, ...more });
const rang = (level: Level, at: number) => ({ rang: { level, at }, turnTs: at });
const OSCILLATORS: Record<Level, number> = { gentle: 6, attention: 18, urgent: 40 };

// a browser's storage, kept by the test so a second window can share it
function storage(){
  const m = new Map<string, string>();
  return { map: m, getItem: (k: string) => m.has(k) ? m.get(k)! : null, setItem: (k: string, v: string) => { m.set(k, String(v)); },
           removeItem: (k: string) => { m.delete(k); } };
}

// ---- the board's window
function board({ local = storage(), settings = storage(), state = "running", wakes = true, visible = true, focused = true, now = 1_000_000 }:
  { local?: ReturnType<typeof storage>; settings?: ReturnType<typeof storage>; state?: string; wakes?: boolean; visible?: boolean;
    focused?: boolean; now?: number } = {}){
  const { Context, made } = audio(state, wakes);
  const clock = { now, visible, focused };
  const attrs = new Map<string, string>();
  const speaker = { getAttribute: (k: string) => attrs.has(k) ? attrs.get(k)! : null,
                    setAttribute: (k: string, v: string) => { attrs.set(k, v); }, dataset: {}, addEventListener(){} };
  const page = vm.createContext({
    document: { getElementById: (id: string) => id === "chimebtn" ? speaker : null,
                get visibilityState(){ return clock.visible ? "visible" : "hidden"; }, hasFocus: () => clock.focused },
    window: { AudioContext: Context },
    settingsStore: settings, localStorage: local,
    addEventListener(){},
    Date: { now: () => clock.now },
    // the project on screen, by its name before and after the rename of a card's lane key
    homeOpen: false, activeOwner: "facilitator", activeProject: "facilitator", DRAFT: "draft",
  });
  vm.runInContext(SOUND, page);
  vm.runInContext(CHIME + "\nthis.api = { chimeWatch };", page);
  const api = (page as { api: { chimeWatch(state: { now: number; boxes: Card[] }): void } }).api;
  return {
    made, local, settings, clock, page,
    watch(now: number, boxes: Card[]){ api.chimeWatch({ now, boxes }); },
    get oscillators(){ return made.reduce((n, c) => n + c.oscs, 0); },
    mute(on: boolean){ if (on) settings.setItem("chimemuted", "1"); else settings.removeItem("chimemuted"); },
  };
}

for (const level of ["gentle", "attention", "urgent"] as Level[]) {
  test(`board: a reading with a ${level} ring plays that sound once and no chime`, async () => {
    const w = board();
    w.watch(100, [card("m1"), card("m2")]);
    assert.equal(w.oscillators, 0, "the first reading only sets the baseline");
    w.watch(110, [card("m1", rang(level, 109)), card("m2")]);
    await settle();
    assert.equal(w.made.length, 1);
    assert.equal(w.oscillators, OSCILLATORS[level], "that sound's oscillators, none of the chime's two");
    w.watch(111, [card("m1", rang(level, 109)), card("m2")]);
    await settle();
    assert.equal(w.oscillators, OSCILLATORS[level], "the same ring is not played again");
    assert.equal(w.local.getItem("alertlast"), "109");
    assert.equal(w.local.getItem("chimelast"), String(w.clock.now), "it counts as a ring for the chime's gap");
  });
}

test("board: a window in front on the card's own project still plays it, which the reply chime would not", async () => {
  const chime = board({ visible: true, focused: true });
  chime.watch(100, [card("m1")]);
  chime.watch(110, [card("m1", { turnTs: 109 })]);
  await settle();
  assert.equal(chime.oscillators, 0, "a reply on the project on screen is silent");
  const w = board({ visible: true, focused: true });
  w.watch(100, [card("m1")]);
  w.watch(110, [card("m1", rang("gentle", 109))]);
  await settle();
  assert.equal(w.oscillators, 6);
});

test("board: the loudest of several rings in one reading plays, once", async () => {
  const w = board();
  w.watch(100, [card("m1"), card("m2"), card("m3")]);
  w.watch(110, [card("m1", rang("gentle", 105)), card("m2", rang("urgent", 108)), card("m3", rang("attention", 109))]);
  await settle();
  assert.equal(w.oscillators, 40);
  assert.equal(w.local.getItem("alertlast"), "109", "the newest ring's time is kept");
});

test("board: a ring with the speaker muted plays nothing, and the chime does not play in its place", async () => {
  const w = board({ visible: false, focused: false });
  w.mute(true);
  w.watch(100, [card("m1"), card("m2")]);
  w.watch(110, [card("m1", rang("urgent", 109)), card("m2", { turnTs: 109 })]);
  await settle();
  assert.equal(w.oscillators, 0);
  assert.equal(w.made.length, 0, "no audio was even made");
  w.mute(false);
  w.watch(120, [card("m1", rang("urgent", 109)), card("m2", { turnTs: 109 })]);
  await settle();
  assert.equal(w.oscillators, 0, "a ring that went by muted is not played when the speaker is back");
  w.watch(130, [card("m1", rang("attention", 125)), card("m2", { turnTs: 109 })]);
  await settle();
  assert.equal(w.oscillators, 18, "the next one is");
});

test("board: a second window of the browser with the ring's time kept plays nothing", async () => {
  const local = storage(), settings = storage();
  const a = board({ local, settings }), b = board({ local, settings });
  for (const w of [a, b]) w.watch(100, [card("m1")]);
  a.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  b.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  assert.equal(a.oscillators, 18);
  assert.equal(b.oscillators, 0, "the other window did not play it too");
  assert.equal(b.made.length, 0);
  // a later ring plays in whichever window reads it first
  b.watch(130, [card("m1", rang("gentle", 125))]);
  a.watch(130, [card("m1", rang("gentle", 125))]);
  await settle();
  assert.equal(a.oscillators + b.oscillators, 18 + 6);
});

test("board: a ring counts for the chime's two minutes, and a reading with no ring leaves the chime as it was", async () => {
  const w = board({ visible: false, focused: false });
  w.watch(100, [card("m1"), card("m2")]);
  w.clock.now += 1000;
  w.watch(110, [card("m1", rang("gentle", 109)), card("m2")]);
  await settle();
  assert.equal(w.oscillators, 6);
  w.clock.now += 60_000;
  w.watch(170, [card("m1", rang("gentle", 109)), card("m2", { turnTs: 169 })]);
  await settle();
  assert.equal(w.oscillators, 6, "a reply a minute after the sound is silent, as a second reply is");
  w.clock.now += 120_000;
  w.watch(300, [card("m1", rang("gentle", 109)), card("m2", { turnTs: 299 })]);
  await settle();
  assert.equal(w.oscillators, 6 + 2, "and one more than two minutes after rings the chime's two notes");
});

test("board: a reading with no ring plays the chime as it did", async () => {
  const w = board({ visible: false, focused: false });
  w.watch(100, [card("m1")]);
  w.watch(110, [card("m1", { turnTs: 109 })]);
  await settle();
  assert.equal(w.oscillators, 2);
  assert.equal(w.local.getItem("alertlast"), null);
});

test("board: a ring and a reply in one reading play the sound alone", async () => {
  const w = board({ visible: false, focused: false });
  w.watch(100, [card("m1"), card("m2")]);
  w.watch(110, [card("m1", rang("attention", 109)), card("m2", { turnTs: 109 })]);
  await settle();
  assert.equal(w.oscillators, 18);
});

test("board: the first reading, even with a ring already on a card, plays nothing", async () => {
  const w = board();
  w.watch(100, [card("m1", rang("urgent", 50))]);
  await settle();
  assert.equal(w.oscillators, 0);
  assert.equal(w.local.getItem("alertlast"), null);
});

test("board: audio that wakes within 2 s plays, and audio that wakes later does not", async () => {
  const on = board({ state: "suspended", wakes: false });
  on.watch(100, [card("m1")]);
  on.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  assert.equal(on.oscillators, 0, "asleep, nothing yet");
  on.clock.now += 1500;
  for (const c of on.made) c.wake();
  await settle();
  assert.equal(on.oscillators, 18);

  const late = board({ state: "suspended", wakes: false });
  late.watch(100, [card("m1")]);
  late.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  late.clock.now += 2500;
  for (const c of late.made) c.wake();
  await settle();
  assert.equal(late.oscillators, 0, "dropped, never held for later");
});

// ---- the phone
interface Timer { id: number; fn: () => void; at: number; ran: boolean }
function phone({ macHost = false, audioState = "suspended", wakes = true, hasAudio = true, muted = false, board: answers = true, now = 5_000_000 }:
  { macHost?: boolean; audioState?: string; wakes?: boolean; hasAudio?: boolean; muted?: boolean; board?: boolean; now?: number } = {}){
  const { Context, made } = audio(audioState, wakes);
  const clock = { now };
  const settings = { muted, answers };
  const fetches: string[] = [], timers: Timer[] = [], listeners: { type: string; fn: () => void; capture: unknown }[] = [];
  const sessionWrites: string[] = [];
  const session = new Proxy({ type: "auto" }, { set(target, key, value){ sessionWrites.push(`${String(key)}=${value}`); return Reflect.set(target, key, value); } });
  let timerId = 0;
  const page = vm.createContext({
    macHost: macHost ? {} : null,
    document: { addEventListener: (type: string, fn: () => void, capture?: unknown) => { listeners.push({ type, fn, capture }); },
                visibilityState: "visible" },
    window: { ...(hasAudio ? { AudioContext: Context } : {}),
              setTimeout: (fn: () => void, ms: number) => { timers.push({ id: ++timerId, fn, at: clock.now + ms, ran: false }); return timerId; },
              clearTimeout: (id: number) => { const t = timers.find(x => x.id === id); if (t) t.ran = true; } },
    fetch: (url: string) => {
      fetches.push(url);
      return settings.answers ? Promise.resolve({ ok: true, json: () => Promise.resolve({ values: settings.muted ? { chimemuted: "1" } : {} }) })
                              : Promise.reject(new Error("offline"));
    },
    Date: { now: () => clock.now },
    navigator: { audioSession: session },
  });
  vm.runInContext(SOUND, page);
  vm.runInContext(ALERT + "\nthis.api = { alertWatch };", page);
  const api = (page as { api: { alertWatch(state: { now: number; boxes: Card[] }): void } }).api;
  return {
    made, clock, settings, fetches, listeners, sessionWrites,
    watch(now: number, boxes: Card[]){ api.alertWatch({ now, boxes }); },
    // a tap, a touch, a key or a click: what every listener of that type does
    fire(type: string){ for (const l of listeners.filter(x => x.type === type)) l.fn(); },
    // time moves on and the timers that came due run, soonest first
    advance(ms: number){
      clock.now += ms;
      for (;;) {
        const due = timers.filter(t => !t.ran && t.at <= clock.now).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        due.ran = true;
        due.fn();
      }
    },
    get oscillators(){ return made.reduce((n, c) => n + c.oscs, 0); },
  };
}
const waiting = (id = "m1", level: Level = "attention", marked = true) => card(id, { sound: { level, marked } });

test("phone: the audio is made inside the page's first tap, and sleeps between sounds, a sound waiting too", async () => {
  const p = phone();
  p.watch(100, [card("m1")]);
  assert.equal(p.made.length, 0, "nothing is made before a tap");
  p.fire("pointerdown");
  assert.equal(p.made.length, 1, "made inside the first tap, though no sound waits yet");
  const c = p.made[0];
  assert.deepEqual([c.buffers, c.sources], [1, 1], "a one-sample silent buffer started in the same event");
  assert.equal(c.resumed, 1, "and woken in it");
  await settle();
  assert.equal(c.suspended, 1, "then put to sleep, as no sound waits");
  assert.equal(c.state, "suspended");
  p.fire("touchend"); p.fire("keydown"); p.fire("click");
  assert.equal(p.made.length, 1, "one context, however many taps");
  assert.equal(c.resumed, 1, "and taps while no sound waits leave it asleep");
  p.watch(110, [waiting()]);
  await settle();
  assert.equal(c.resumed, 1, "a sound asked for leaves it asleep");
  assert.equal(c.state, "suspended");
  p.fire("pointerdown"); p.fire("touchend"); p.fire("click");
  assert.equal(c.resumed, 1, "and so do taps while it waits, as the audio has run once");
  p.advance(600_000);
  p.watch(120, [waiting()]);
  await settle();
  assert.equal(c.resumed, 1, "for as long as it waits");
  assert.equal(c.state, "suspended");
});

test("phone: a tap before the sound was asked for is enough: the ring plays with no tap after it", async () => {
  const p = phone();
  p.watch(100, [card("m1")]);
  p.fire("pointerdown");
  await settle();
  p.watch(110, [waiting("m1", "attention")]);
  await settle();
  p.watch(120, [card("m1", rang("attention", 119))]);
  await settle();
  assert.equal(p.oscillators, 18);
});

test("phone: the taps that make it are a press, a touch, a key and a click, in the capture pass", () => {
  const p = phone();
  const taps = p.listeners.filter(l => l.type !== "visibilitychange");
  assert.deepEqual(taps.map(l => l.type).sort(), ["click", "keydown", "pointerdown", "touchend"]);
  assert.ok(taps.every(l => l.capture === true));
});

test("phone: audio that has never run is woken by the next tap while a sound waits, then sleeps", async () => {
  const p = phone({ wakes: false });
  p.watch(100, [waiting()]);
  p.fire("pointerdown");
  await settle();
  const c = p.made[0];
  assert.equal(c.state, "suspended", "the first tap's start has not come");
  p.fire("click");
  assert.equal(c.resumed, 2, "woken again inside the next tap");
  c.wake();
  await settle();
  assert.equal(c.state, "suspended", "and put to sleep once it runs, as no ring is about to play");
  assert.equal(c.suspended, 1);
  p.fire("click");
  assert.equal(c.resumed, 2, "once it has run, a tap leaves it asleep");
});

test("phone: with a sound waiting, a reading as the app comes back never starts the audio, and puts to sleep any found awake", async () => {
  const p = phone();
  p.watch(100, [waiting()]);
  p.fire("pointerdown");
  await settle();
  const c = p.made[0];
  assert.equal(c.state, "suspended");
  for (let i = 1; i <= 5; i++) p.watch(100 + i, [waiting()]);
  await settle();
  assert.equal(c.resumed, 1, "no reading wakes it");
  // the phone started it again on its own as the app came back to the front
  c.state = "running";
  p.watch(110, [waiting()]);
  assert.equal(c.state, "suspended", "the next reading puts it back to sleep");
  assert.equal(c.suspended, 2);
});

test("phone: a ring reads the board's settings first, then plays once at its level", async () => {
  const p = phone();
  p.watch(100, [waiting("m1", "urgent")]);
  p.fire("pointerdown");
  await settle();
  const before = p.fetches.length;
  p.watch(110, [card("m1", rang("urgent", 109))]);
  assert.equal(p.fetches.length, before + 1);
  assert.equal(p.fetches[p.fetches.length - 1], "/settings");
  assert.equal(p.oscillators, 0, "nothing plays before the board has answered");
  await settle();
  assert.equal(p.oscillators, 40);
  p.watch(111, [card("m1", rang("urgent", 109))]);
  await settle();
  assert.equal(p.oscillators, 40, "one ring plays once");
  assert.equal(p.fetches.length, before + 1);
});

test("phone: the speaker muted on the board plays nothing; a board that does not answer leaves the last reading", async () => {
  const p = phone({ muted: true });
  p.watch(100, [waiting("m1", "gentle"), waiting("m2", "gentle")]);
  p.fire("pointerdown");
  await settle();
  p.watch(110, [card("m1", rang("gentle", 109)), waiting("m2", "gentle")]);
  await settle();
  assert.equal(p.oscillators, 0, "muted");
  p.settings.answers = false;
  p.watch(120, [card("m1", rang("gentle", 109)), card("m2", rang("gentle", 119))]);
  await settle();
  assert.equal(p.oscillators, 0, "the board did not answer, and the last reading said muted");

  const q = phone();
  q.watch(100, [waiting("m1", "gentle")]);
  q.fire("pointerdown");
  await settle();
  q.settings.answers = false;
  q.watch(110, [card("m1", rang("gentle", 109))]);
  await settle();
  assert.equal(q.oscillators, 6, "the board did not answer and the last reading said not muted: it plays");
});

test("phone: with no tap since the page opened there is no audio and the ring is dropped quietly", async () => {
  const p = phone();
  p.watch(100, [waiting()]);
  p.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  assert.equal(p.made.length, 0);
  assert.equal(p.oscillators, 0);
});

test("phone: the first reading only sets the baseline", async () => {
  const p = phone();
  p.fire("pointerdown");
  p.watch(100, [card("m1", rang("urgent", 50))]);
  await settle();
  assert.equal(p.oscillators, 0);
  assert.equal(p.fetches.length, 1, "only the settings read as the page starts");
});

test("phone: in the Mac's narrow window nothing is made, listened to or played", async () => {
  const p = phone({ macHost: true });
  assert.deepEqual(p.listeners.map(l => l.type), ["visibilitychange"], "only the page's own look at the speaker");
  p.watch(100, [waiting()]);
  p.fire("pointerdown"); p.fire("click");
  p.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  assert.equal(p.made.length, 0);
  assert.equal(p.oscillators, 0);
  assert.equal(p.fetches.length, 1, "no read of the settings for a ring either");
});

test("phone: the audio sleeps while a sound waits, wakes for the ring, and goes to sleep once it has ended", async () => {
  const p = phone();
  p.watch(100, [waiting("m1", "gentle")]);
  p.fire("pointerdown");
  await settle();
  const c = p.made[0];
  assert.equal(c.suspended, 1, "asleep while a sound waits");
  p.advance(600_000);
  assert.equal(c.resumed, 1, "and for as long as it waits");
  p.watch(110, [card("m1", rang("gentle", 109))]);
  await settle();
  assert.equal(c.oscs, 6);
  assert.equal(c.resumed, 2, "the ring woke it, with no tap");
  assert.equal(c.suspended, 1, "awake while it plays");
  p.advance(1000);
  assert.equal(c.suspended, 1);
  p.advance(1000);
  assert.equal(c.suspended, 2, "asleep after its 1.5 s and a moment more");
  assert.equal(c.state, "suspended");
  p.watch(120, [card("m1", rang("gentle", 109))]);
  assert.equal(c.suspended, 2, "and not put to sleep again");
});

test("phone: after a ring the audio sleeps though another sound still waits, and that one's ring wakes it again", async () => {
  const p = phone();
  p.watch(100, [waiting("m1", "gentle"), waiting("m2", "urgent")]);
  p.fire("pointerdown");
  await settle();
  p.watch(110, [card("m1", rang("gentle", 109)), waiting("m2", "urgent")]);
  await settle();
  p.advance(10_000);
  assert.equal(p.made[0].suspended, 2, "asleep after the first ring, the second still waiting");
  p.watch(120, [card("m1", rang("gentle", 109)), card("m2", rang("urgent", 119))]);
  await settle();
  assert.equal(p.oscillators, 6 + 40);
  p.advance(10_000);
  assert.equal(p.made[0].suspended, 3);
});

test("phone: when the sound is taken away the audio stays asleep", async () => {
  const p = phone();
  p.watch(100, [waiting()]);
  p.fire("pointerdown");
  await settle();
  p.watch(110, [card("m1")]);
  await settle();
  assert.equal(p.made[0].suspended, 1);
  assert.equal(p.made[0].resumed, 1);
  assert.equal(p.made[0].state, "suspended");
});

test("phone: audio that wakes later than 2 s after a ring drops the sound", async () => {
  const p = phone({ wakes: false });
  p.watch(100, [waiting()]);
  p.fire("pointerdown");
  p.made[0].wake();
  await settle();
  p.made[0].state = "suspended";
  p.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  p.clock.now += 2500;
  p.made[0].wake();
  await settle();
  assert.equal(p.oscillators, 0);
  assert.equal(p.made[0].state, "suspended", "and the audio that woke too late goes back to sleep, as nothing waits");
});

test("phone: the phone's audio session is never touched, so the silent switch and the music are the phone's own", async () => {
  const p = phone();
  p.watch(100, [waiting("m1", "attention")]);
  p.fire("pointerdown");
  await settle();
  p.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  p.advance(5000);
  assert.equal(p.oscillators, 18);
  assert.deepEqual(p.sessionWrites, []);
  assert.ok(!/audioSession/.test(ALERT.slice(ALERT.indexOf("// ---- a sound when a card's work is done"))), "the alert code never names it");
});

test("phone: a browser with no audio at all is left alone", async () => {
  const p = phone({ hasAudio: false });
  p.watch(100, [waiting()]);
  p.fire("pointerdown");
  p.watch(110, [card("m1", rang("attention", 109))]);
  await settle();
  assert.equal(p.made.length, 0);
});
