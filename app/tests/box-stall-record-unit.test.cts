const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

// the magic box's stall record in card-report.js (watchMove): a box of words moves on the
// page's own thread, so a frame the thread cannot make in time leaves it standing still
// while the shade fades on. each frame of a move is timed, and a gap over 30 ms sends one
// line to the client file naming what ran. here the page's clock, its frames, its timers,
// the browser's long frame records and the beacon are all the test's own
const source = readFileSync(path.join(__dirname, "..", "card-report.js"), "utf8");

interface Observed { type: string; callback: (list: { getEntries(): object[] }) => void; held: object[]; on: boolean }
interface Fixture {
  context: Record<string, any>;
  observers: Observed[];
  frames: number;
  pass(ms: number): void;
  visible(shown: boolean): void;
  frame(at?: number): void;
  timers(): void;
  longFrame(entry: object): void;
  sent(): Promise<Record<string, any>[]>;
}

// kinds: the entry types the browser watches (Chromium: both; WebKit: none)
function fixture(page = "board", kinds = ["long-animation-frame", "longtask"]): Fixture {
  let now = 1000;
  let frames: ((t: number) => void)[] = [];
  let timers: (() => void)[] = [];
  const beacons: Blob[] = [], observers: Observed[] = [], shown: (() => void)[] = [];
  class PerformanceObserver {
    static supportedEntryTypes = kinds;
    one: Observed;
    constructor(callback: Observed["callback"]) { this.one = { type: "", callback, held: [], on: false }; observers.push(this.one); }
    observe(options: { type: string }) { this.one.type = options.type; this.one.on = true; }
    disconnect() { this.one.on = false; }
    takeRecords() { return this.one.held.splice(0); }
  }
  const context: Record<string, any> = vm.createContext({
    Blob, URL, console, PerformanceObserver,
    // the document's timeline reads the page's clock, as a frame's own time does
    document: { hidden: false, timeline: { get currentTime() { return now; } },
      addEventListener(type: string, fn: () => void) { if (type === "visibilitychange") shown.push(fn); } },
    navigator: { onLine: true, maxTouchPoints: 0, userAgent: "Electron/44", sendBeacon: (url: string, body: Blob) => { beacons.push(body); return true; } },
    location: { href: "http://127.0.0.1:8877/" },
    performance: { now: () => now }, Date: { now: () => 1800000000000 + now },
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; }, clearTimeout() {},
    setInterval() {}, addEventListener() {},
    requestAnimationFrame: (fn: (t: number) => void) => { frames.push(fn); return frames.length; },
    fetch: async () => ({ ok: true }),
    EventTarget: class {},
  });
  context.window = context;
  vm.runInContext(source, context);
  context.selectedId = "m1";
  context.startReporter(page);
  return {
    context, observers,
    get frames() { return frames.length; },
    pass(ms) { now += ms; },
    // the page put away or shown again: the document says so, then every listener hears it
    visible(on) { context.document.hidden = !on; for (const fn of shown) fn(); },
    // one frame of the page: every frame callback waiting runs with the frame's time, which
    // in Chromium can be when the frame began, before a task that held it up
    frame(at?: number) { const due = frames; frames = []; for (const fn of due) fn(at ?? now); },
    timers() { const due = timers; timers = []; for (const fn of due) fn(); },
    // a long animation frame as Chromium hands it to the page a little after it ends
    longFrame(entry) { for (const one of observers) if (one.on && one.type === "long-animation-frame") one.held.push({ entryType: "long-animation-frame", ...entry }); },
    async sent() {
      const lines = [];
      for (const body of beacons.splice(0)) lines.push(...JSON.parse(await body.text()).reports);
      return lines;
    },
  };
}

// a move as the page makes one: how far it has got, eased, and the promise it keeps when it lands.
// its start time is null while it waits to be started, as a move's is; start(time) gives it one
// (a time ahead of the page's clock is a move set to start then, as the phone sets a glide out)
function move() {
  let land: () => void = () => {}, stop: (e: Error) => void = () => {};
  const finished = new Promise<void>((yes, no) => { land = yes; stop = no; });
  let share = 0;
  return {
    finished,
    startTime: null as number | null,
    effect: { getComputedTiming: () => ({ progress: share }) },
    at(value: number) { share = value; },
    start(time: number) { this.startTime = time; },
    land() { land(); },
    turn() { stop(new Error("AbortError")); },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

// the board's plain-words rule for a page's message (_safe_words): a character outside
// these, or a lone apostrophe, drops the whole message at the board
const PLAIN = /^[A-Za-z0-9 ,.:;()\-'/]*$/;

test("a box that stood still 133 ms on its way open sends one line naming the script that ran", async () => {
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "words");
  // eight smooth frames at 120 Hz, then the page's thread busy 133 ms at 59 percent of the way
  for (let i = 0; i < 8; i++) { f.pass(8.3); m.at(i * 0.074); f.frame(); }
  m.at(0.59); f.pass(8.3); f.frame();
  const stallFrom = f.context.performance.now();
  f.pass(133); f.frame();
  f.longFrame({ startTime: stallFrom + 2, duration: 140, renderStart: stallFrom + 120, styleAndLayoutStart: stallFrom + 125,
    scripts: [{ duration: 96, startTime: stallFrom + 4, invoker: "TimerHandler:setTimeout", sourceURL: "http://127.0.0.1:8877/", sourceFunctionName: "applySliced" },
              { duration: 18, startTime: stallFrom + 100, invoker: "Response.json.then", sourceURL: "http://127.0.0.1:8877/card-logic.js?v=3", sourceFunctionName: "readState", forcedStyleAndLayoutDuration: 6 }] });
  for (let i = 0; i < 4; i++) { f.pass(8.3); f.frame(); }
  m.land(); await settle();
  assert.deepEqual(await f.sent(), [], "the line waits for the browser's last long frames");
  f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.equal(line.kind, "slow");
  assert.equal(line.doing, "box open");
  assert.equal(line.late, 133);
  assert.equal(line.box, "m1");
  assert.match(line.message, /^the magic box stood still 133 ms on its way open \(words, 59 percent of the way\)/);
  assert.match(line.message, /long frame 140 ms from 2 ms: applySliced in the page 96 ms by TimerHandler:setTimeout, readState in card-logic\.js 18 ms by Response\.json\.then with 6 ms forced layout, then style, layout and paint 17 ms/);
  assert.match(line.message, PLAIN);
  assert.ok(line.message.length <= 500);
  assert.ok(f.observers.every(one => !one.on), "both watches let go");
  // the frame already asked for runs once and asks for no more
  f.frame();
  assert.equal(f.frames, 0, "no frame is asked for once the box has landed");
});

test("a move with no stall sends nothing and keeps nothing", async () => {
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "close", "words");
  assert.equal(f.observers.filter(one => one.on).length, 2, "long frames and long tasks watched while it moves");
  // 300 ms at 120 Hz, with one frame of 25 ms (under the 30 ms a stall is)
  for (let i = 0; i < 34; i++) { f.pass(i === 10 ? 25 : 8.3); f.frame(); }
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
  assert.ok(f.observers.every(one => !one.on));
  f.frame();
  assert.equal(f.frames, 0);
});

test("where the browser names no long frames (WebKit) the line names the page's own work in the stall", async () => {
  const f = fixture("phone", []);
  const m = move();
  f.context.watchMove(m, "open", "words");
  f.pass(16.7); f.frame();
  f.pass(16.7); m.at(0.3); f.frame();
  // during the stall: the page says it polls, a request comes back, and it says it renders
  f.pass(5); f.context.noteDoing("poll");
  await f.context.fetch("/m/state?since=4");
  f.pass(20); f.context.noteDoing("render");
  f.pass(40); f.frame();
  f.pass(16.7); f.frame();
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  const words = lines[0].message;
  assert.match(words, /^the magic box stood still 65 ms on its way open \(words, 30 percent of the way\)/);
  assert.match(words, /this browser names no long frames/);
  assert.match(words, /the page: doing poll at 5 ms, request \/m\/state came back at 5 ms, doing render at 25 ms/);
  assert.match(words, PLAIN);
  assert.equal(f.observers.length, 0, "nothing watched that the browser cannot watch");
});

test("a phone timer that ran long in the stall is named with how long it ran", async () => {
  const f = fixture("phone", []);
  const m = move();
  f.context.watchMove(m, "close", "words");
  f.pass(16.7); f.frame();
  // the phone runs its timers inside its catch (catchEntries), which times them while a box moves
  f.context.setTimeout(function phoneRefresh() { f.pass(48); }, 0);
  f.pass(2); f.timers();
  f.pass(4); f.frame();
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.match(lines[0].message, /stood still 54 ms on its way close \(words, 0 percent of the way\)/);
  assert.match(lines[0].message, /the page: phoneRefresh \(a timer\) ran 48 ms at 2 ms/);
});

test("on the phone the tap that starts a move and runs long is named, not the reporter's own catch", async () => {
  // Dec 8, the phone page in Chrome: each close began with the tap's own work holding the
  // move's first frame 50 to 117 ms, and the line named only "run in card-report.js"
  // (the catch every phone timer and handler runs inside) and "the page said nothing of
  // its own", since the tap began before there was a move to time it for
  const f = fixture("phone");
  const m = move();
  const tapAt = f.context.performance.now() + 2;
  f.pass(2);
  f.context.setTimeout(function closeTap() { f.context.watchMove(m, "close", "words"); f.pass(60); }, 0);
  f.timers();
  // the first frame began as the tap ran; the next one comes once it is done
  f.frame(tapAt + 1);
  f.pass(16.7); f.frame();
  f.longFrame({ startTime: tapAt, duration: 80, styleAndLayoutStart: tapAt + 75,
    scripts: [{ duration: 60, startTime: tapAt, invoker: "TimerHandler:setTimeout", sourceURL: "http://127.0.0.1:8877/card-report.js?v=3",
                sourceFunctionName: "run", forcedStyleAndLayoutDuration: 52 }] });
  for (let i = 0; i < 4; i++) { f.pass(16.7); m.at(0.2 * (i + 1)); f.frame(); }
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  const words = lines[0].message;
  assert.match(words, /^the magic box stood still 76 ms on its way close \(words, 0 percent of the way\)/);
  assert.match(words, /long frame 80 ms from -1 ms: work of the page 60 ms by TimerHandler:setTimeout with 52 ms forced layout, then style, layout and paint 5 ms/);
  assert.doesNotMatch(words, /card-report|run in/);
  assert.match(words, /the page: closeTap \(a timer\) ran 60 ms at -1 ms/);
  assert.match(words, PLAIN);
});

test("on the iPhone a tap whose own work holds the move's first frame is a stall, timed from the tap", async () => {
  // Dec 8, the phone page on the iPhone simulator: 23 of 24 closes began 33 to 68 ms after
  // the frame before the tap, the tap's own layout running before the move began, and no
  // line was written for any. WebKit gives a frame its time as it is drawn, so the move's first
  // frame came after the tap's work and the frames from there on were all on time
  const f = fixture("phone", []);
  const m = move();
  f.pass(2);
  // the close: the box fitted back into the drawer (a long forced layout), then its move begun
  f.context.setTimeout(function closeTap() { f.pass(45); f.context.watchMove(m, "close", "words"); }, 0);
  f.timers();
  // the first frame, timed as it is drawn, after the tap's work; then the move on time
  f.pass(5); f.frame();
  for (let i = 0; i < 18; i++) { f.pass(16.7); m.at((i + 1) / 18); f.frame(); }
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].late, 50);
  const words = lines[0].message;
  assert.match(words, /^the magic box stood still 50 ms on its way close \(words, 0 percent of the way\)/);
  assert.match(words, /this browser names no long frames/);
  assert.match(words, /the page: closeTap \(a timer\) ran 45 ms at 0 ms/);
  assert.match(words, PLAIN);
  // a move begun outside any tap, timer or frame of the page is timed from where it begun,
  // and a first frame on time is no stall
  const calm = move();
  f.context.watchMove(calm, "open", "words");
  f.pass(12); f.frame();
  for (let i = 0; i < 18; i++) { f.pass(16.7); f.frame(); }
  calm.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
  // a tap whose work is quick and whose first frame comes on time is no stall either
  const quick = move();
  f.context.setTimeout(function openTap() { f.pass(4); f.context.watchMove(quick, "open", "words"); }, 0);
  f.timers();
  f.pass(12); f.frame();
  for (let i = 0; i < 18; i++) { f.pass(16.7); f.frame(); }
  quick.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
});

test("a script whose name or address holds characters the file would refuse is written in plain words", async () => {
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "words");
  f.pass(8.3); f.frame();
  const from = f.context.performance.now();
  f.pass(70); f.frame();
  f.longFrame({ startTime: from, duration: 72, scripts: [{ duration: 60, startTime: from, invoker: "#document.onreadystatechange",
    sourceURL: "https://example.invalid/a/b/$weird_file.js?token=abc#x", sourceFunctionName: "$_handle\"it'" }] });
  m.land(); await settle(); f.timers();
  const [line] = await f.sent();
  assert.match(line.message, PLAIN);
  assert.doesNotMatch(line.message, /token|abc|example|https/);
  assert.match(line.message, /handle it in weird file\.js 60 ms by document\.onreadystatechange/);
});

test("a script that runs as it loads is named by its file, never by the address it came from", async () => {
  // Chrome names such a script's caller by its whole address (invokerType classic-script or
  // module-script), and plain() alone turns the slashes to spaces, so the board's guards,
  // which look for an address by them, let its host, port and query into the client file
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "words");
  f.pass(8.3); f.frame();
  const from = f.context.performance.now();
  f.pass(90); f.frame();
  f.longFrame({ startTime: from, duration: 92, scripts: [
    { duration: 60, startTime: from, invoker: "http://127.0.0.1:48663/late.js?v=7&k=secretish", invokerType: "classic-script",
      sourceURL: "http://127.0.0.1:48663/late.js?v=7&k=secretish", sourceFunctionName: "start" },
    { duration: 20, startTime: from + 60, invoker: "https://example.invalid/a/b/mod.js#frag", invokerType: "module-script",
      sourceURL: "https://example.invalid/a/b/mod.js#frag", sourceFunctionName: "boot" },
    { duration: 8, startTime: from + 80, invoker: "BUTTON#go.onclick", invokerType: "event-listener",
      sourceURL: "http://127.0.0.1:8877/", sourceFunctionName: "press" }] });
  m.land(); await settle(); f.timers();
  const [line] = await f.sent();
  assert.match(line.message, PLAIN);
  assert.doesNotMatch(line.message, /127|48663|secretish|example|invalid|https?|frag|v 7|k /);
  assert.match(line.message, /start in late\.js 60 ms by late\.js, boot in mod\.js 20 ms by mod\.js, press in the page 8 ms by BUTTON go\.onclick/);
});

test("a move turned round mid-way ends its record where it turned, and the next move is timed apart", async () => {
  const f = fixture();
  const first = move(), back = move();
  f.context.watchMove(first, "open", "words");
  f.pass(8.3); f.frame();
  f.pass(90); f.frame();
  f.context.watchMove(back, "close", "words");
  first.turn(); await settle();
  f.pass(8.3); f.frame(); f.pass(8.3); f.frame();
  back.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1, "the open's stall only; the close ran smooth");
  assert.equal(lines[0].doing, "box open");
  assert.equal(lines[0].late, 90);
});

test("a hidden page's frames are no stall", async () => {
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "words");
  f.pass(8.3); f.frame();
  f.context.document.hidden = true;
  f.pass(500); f.frame();
  f.context.document.hidden = false;
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
});

test("a page put away and shown again while the box moves is no stall, and a real stall after it still is", async () => {
  // Dec 8: hidden 120 ms and shown again inside a 300 ms move, the first frame back was timed
  // from the one before the page went away, and "stood still 128 to 161 ms" was written 6 of
  // 6 times, at a frame when the page was no longer hidden to say so
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "words");
  for (let i = 0; i < 4; i++) { f.pass(8.3); m.at(i * 0.1); f.frame(); }
  f.visible(false);
  f.pass(120);
  f.visible(true);
  f.pass(8.3); m.at(0.5); f.frame();
  for (let i = 0; i < 4; i++) { f.pass(8.3); m.at(0.5 + i * 0.1); f.frame(); }
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), [], "the time the page was away is nobody's stall");
  // the same page: a box that stalls once the page is back is still written down
  const again = move();
  f.context.watchMove(again, "close", "words");
  f.pass(8.3); f.frame();
  f.visible(false); f.pass(120); f.visible(true);
  f.pass(8.3); f.frame();
  f.pass(70); again.at(0.4); f.frame();
  f.pass(8.3); f.frame();
  again.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].late, 70);
  assert.match(lines[0].message, /^the magic box stood still 70 ms on its way close \(words, 0 percent of the way\)/);
});

test("a glide whose first frame comes 60 ms after the press stood in the drawer that long, and sends one line", async () => {
  // Dec 8, the iPhone simulator: 18 of 20 glide closes began 31 to 72 ms after the press, and a
  // glide out held before it began stood in the drawer about 230 ms: the box waits on the page's
  // thread until its clock starts, and that wait was no longer written
  const f = fixture("phone", []);
  const m = move();
  // the phone sets a glide out to start well ahead, and gives it its time on its third frame
  m.start(f.context.performance.now() + 60000);
  f.context.watchMove(m, "open", "glides");
  f.pass(60); f.frame();
  assert.equal(f.frames, 1, "its clock has not started: still watched");
  f.pass(16.7); f.frame();
  f.pass(16.7); m.start(f.context.performance.now()); f.frame();
  assert.equal(f.frames, 0, "its clock runs: no frame is asked for, the compositor draws it");
  // the page's thread held once it is going: nothing of the glide's own
  f.pass(200); m.at(0.46); f.frame();
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].doing, "box open");
  assert.equal(lines[0].late, 60);
  assert.match(lines[0].message, /^the magic box stood still 60 ms on its way open \(glides, 0 percent of the way\)/);
  assert.match(lines[0].message, PLAIN);
  assert.equal(f.observers.length, 0, "nothing watched that the browser cannot watch");
  // a glide not started at all (a clock not yet handed to the compositor) is the same
  const waiting = move();
  f.context.watchMove(waiting, "close", "glides");
  f.pass(8.3); f.frame();
  f.pass(45); f.frame();
  waiting.start(f.context.performance.now()); f.pass(8.3); f.frame();
  waiting.land(); await settle(); f.timers();
  const again = await f.sent();
  assert.equal(again.length, 1);
  assert.equal(again[0].late, 45);
  assert.match(again[0].message, /^the magic box stood still 45 ms on its way close \(glides, 0 percent of the way\)/);
});

test("a glide held 200 ms after its clock started sends no line, and keeps nothing", async () => {
  // Dec 8, a picture box gliding while the page's thread was held 200 ms: Chrome's screencast and
  // the iPhone simulator showed it growing every frame, and "stood still 183 ms" was written 5
  // times in 6 moves when the glide was timed to its end
  const f = fixture();
  const m = move();
  f.context.watchMove(m, "open", "glides");
  assert.equal(f.observers.filter(one => one.on).length, 2, "watched until its clock starts");
  f.pass(8.3); m.start(f.context.performance.now()); f.frame();
  assert.equal(f.frames, 0, "its clock runs: let go at its first frame");
  assert.ok(f.observers.every(one => !one.on), "both watches let go with nothing kept");
  f.pass(200); m.at(0.46); f.frame();
  f.pass(8.3); f.frame();
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
  // a glide already going when the record first looks (the clock started with the call) is the same
  const going = move();
  going.start(f.context.performance.now());
  f.context.watchMove(going, "close", "glides");
  f.pass(8.3); f.frame();
  f.pass(300); f.frame();
  going.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
  // a glide set to start ahead (the phone's) and then held after its third frame set its time
  const phone = move();
  phone.start(f.context.performance.now() + 60000);
  f.context.watchMove(phone, "open", "glides");
  f.pass(16.7); f.frame();
  f.pass(16.7); f.frame();
  f.pass(16.7); phone.start(f.context.performance.now()); f.frame();
  f.pass(200); f.frame();
  phone.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
});

test("a glide whose clock starts 16 ms after the last frame, then the page held 150 ms, sends no line", async () => {
  // Dec 8, the test Chrome's phone page: the compositor starts a glide at a frame of its own while
  // the page's thread is held, after the record's last frame. the wait ends where the clock begins
  // (16 ms here), the hold after it is the compositor's and the picture moves through it
  const f = fixture("phone", []);
  const m = move();
  f.context.watchMove(m, "close", "glides");
  f.pass(8.3); f.frame();
  f.pass(16.7); f.frame();
  const last = f.context.performance.now();
  f.pass(150); m.start(last + 16); m.at(0.46); f.frame();
  assert.equal(f.frames, 0, "its clock has started: let go");
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
  // the clock put 60 ms after the last frame, in a hold of 150 ms: the 60 ms is the wait, one line of it
  const late = move();
  f.context.watchMove(late, "open", "glides");
  f.pass(8.3); f.frame();
  const at = f.context.performance.now();
  f.pass(150); late.start(at + 60); f.frame();
  late.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].late, 60);
  assert.match(lines[0].message, /^the magic box stood still 60 ms on its way open \(glides, 0 percent of the way\)/);
});

test("a page held while a glide's clock was held ahead at the last frame sends one line", async () => {
  // the phone sets a glide out to start ahead and gives it its time in a frame callback after the
  // record's, then holds its thread: the iPhone simulator's picture stood still 138 to 165 ms
  // through such a hold (6 of 6 opens held after their third frame), the glide not yet drawn
  const f = fixture("phone", []);
  const m = move();
  m.start(f.context.performance.now() + 60000);
  f.context.watchMove(m, "open", "glides");
  f.pass(10); f.frame();
  f.pass(16.7); f.frame();
  f.pass(16.7); f.frame(); m.start(f.context.performance.now());
  f.pass(150); m.at(0.02); f.frame();
  assert.equal(f.frames, 0, "its clock has started: let go");
  m.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1);
  assert.equal(lines[0].late, 150);
  assert.match(lines[0].message, /^the magic box stood still 150 ms on its way open \(glides, 0 percent of the way\)/);
  // the same hold when the clock was not held ahead at the last frame is no line
  const going = move();
  f.context.watchMove(going, "close", "glides");
  f.pass(8.3); f.frame();
  f.pass(16.7); f.frame();
  going.start(f.context.performance.now());
  f.pass(150); f.frame();
  going.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), []);
});

test("a glide turned round, or a box of words turned into one, ends the one before where it stopped", async () => {
  // a glide that follows a box of words turned round ends that one where it stopped: its stall is its own
  const f = fixture();
  const words = move(), glide = move();
  f.context.watchMove(words, "close", "words");
  f.pass(8.3); f.frame();
  f.pass(90); f.frame();
  f.context.watchMove(glide, "open", "glides");
  words.turn(); await settle();
  f.pass(8.3); glide.start(f.context.performance.now()); f.frame();
  f.pass(300); f.frame();
  glide.land(); await settle(); f.timers();
  const lines = await f.sent();
  assert.equal(lines.length, 1, "the box of words' stall, not the glide's");
  assert.equal(lines[0].doing, "box close");
  assert.equal(lines[0].late, 90);
  // a glide turned round before its clock started ends there, with the wait it had
  const first = move(), back = move();
  f.context.watchMove(first, "open", "glides");
  f.pass(8.3); f.frame();
  f.pass(70); f.frame();
  f.context.watchMove(back, "close", "glides");
  first.turn(); await settle();
  f.pass(8.3); back.start(f.context.performance.now()); f.frame();
  back.land(); await settle(); f.timers();
  const turned = await f.sent();
  assert.equal(turned.length, 1, "the open's wait only; the close started on time");
  assert.equal(turned[0].doing, "box open");
  assert.equal(turned[0].late, 70);
  // the box of words is timed as before
  const plain = move();
  f.context.watchMove(plain, "open", "words");
  f.pass(8.3); f.frame();
  f.pass(200); f.frame();
  plain.land(); await settle(); f.timers();
  assert.equal((await f.sent()).length, 1);
});

test("a page sends at most thirty stall lines in an hour, then is heard again", async () => {
  // Dec 8: the 30th line came after 113 of 160 moves on one page load and five later stalls
  // of up to 133 ms got no line, though a page stays open for hours or days
  const f = fixture();
  const MINUTE = 60000;
  const stall = async () => {
    const n = move();
    f.context.watchMove(n, "open", "words");
    f.pass(8.3); f.frame(); f.pass(60); f.frame();
    n.land(); await settle(); f.timers();
    return (await f.sent()).length;
  };
  let sent = 0;
  for (let i = 0; i < 30; i++) { sent += await stall(); f.pass(1000); }
  assert.equal(sent, 30, "thirty lines in the page's first minute");
  assert.equal(await stall(), 0, "no thirty-first in the same hour");
  f.pass(59 * MINUTE);
  assert.equal(await stall(), 0, "nor 59 minutes on: the first line is not an hour old yet");
  f.pass(2 * MINUTE);
  assert.equal(await stall(), 1, "the first line is over an hour old: the page is heard again");
  // days on, with every line it sent long over an hour old, thirty more, and again no more in the hour
  f.pass(3 * 24 * 60 * MINUTE);
  sent = 0;
  for (let i = 0; i < 30; i++) { sent += await stall(); f.pass(1000); }
  assert.equal(sent, 30);
  assert.equal(await stall(), 0);
  f.pass(MINUTE * 60);
  assert.equal(await stall(), 1);
});

test("a page's move that waits for its first frames writes no line for the wait, and still writes one for a stall after it starts", async () => {
  const f = fixture();
  const m = move();
  // the phone's page move (words, waits): its clock is set ahead, 60 s on, and started on the third frame
  f.context.watchMove(m, "open", "words", true);
  m.start(f.context.performance.now() + 60000);
  f.pass(42); f.frame();
  f.pass(40); f.frame();
  f.pass(41); f.frame();
  m.start(f.context.performance.now());   // the clock begins, as the phone's first-frame wait does it
  for (let i = 0; i < 12; i++) { f.pass(16.7); m.at(i * 0.07); f.frame(); }
  m.land(); await settle(); f.timers();
  assert.deepEqual(await f.sent(), [], "three frames of 40 ms before the clock are no stall of the move");
  // a stall after the clock started is still written, at how far the box had got
  const g = fixture();
  const n = move();
  g.context.watchMove(n, "close", "words", true);
  n.start(g.context.performance.now() + 60000);
  g.pass(40); g.frame(); g.pass(40); g.frame();
  n.start(g.context.performance.now());
  g.pass(16.7); g.frame();
  g.pass(16.7); n.at(.2); g.frame();
  g.pass(70); n.at(.4); g.frame();
  for (let i = 0; i < 4; i++) { g.pass(16.7); n.at(.5 + i * .1); g.frame(); }
  n.land(); await settle(); g.timers();
  const lines = await g.sent();
  assert.equal(lines.length, 1);
  assert.match(lines[0].message, /^the magic box stood still 70 ms on its way close \(words, 20 percent of the way\)/);
  // a words move with no wait (a box of text) is timed from its call as it always was
  const h = fixture();
  const t = move();
  h.context.watchMove(t, "open", "words");
  h.pass(60); h.frame(); h.pass(16.7); h.frame();
  t.land(); await settle(); h.timers();
  assert.equal((await h.sent()).length, 1);
});

test("the board's and the phone's box moves are timed", () => {
  const board = readFileSync(path.join(__dirname, "..", "ts", "pages", "board", "5-board.ts"), "utf8");
  const phone = readFileSync(path.join(__dirname, "..", "ts", "pages", "phone", "8-magic-box-drawer.ts"), "utf8");
  assert.match(board, /MB\.move = move;\n.*\n\s*if \(typeof watchMove === "function"\) watchMove\(move, MB\.view!\.big \? "open" : "close", glides \? "glides" : "words"\);/);
  assert.match(phone, /PB\.move = move;\n.*\n\s*if \(typeof watchMove === "function"\) watchMove\(move, PB\.view\.big \? "open" : "close", glides \? "glides" : "words", pageHeld\);/);
  for (const page of ["index.html", "m.html"]) {
    const html = readFileSync(path.join(__dirname, "..", page), "utf8");
    assert.match(html, /watchMove\(move, /, page + " carries the built call");
    assert.match(html, /<script src="\/?card-report\.js/, page + " loads the reporter");
  }
});
