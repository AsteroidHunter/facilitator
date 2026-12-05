// The ticket list's sideways slide when a section key is pressed again before the
// last slide has ended (moveTicketSheet and tikJoinTravel in card-logic.js). The
// slide runs off the page's main thread, so a press that takes a while to redraw
// the board saw the list where it stood when the press began, and a new slide from
// there pulled the list back on screen. These check the slide that is drawn
// instead: what its keyframes put on screen at each moment, against the slide
// already in flight. card-logic.js as shipped, on a stand-in sheet and clock; no
// browser starts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const LOGIC = fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

type Slide = { frames: Keyframe[]; options: KeyframeAnimationOptions; startTime: number | null;
  playState: string; cancelled: boolean; cancel(): void; addEventListener(type: string, fn: () => void): void;
  finish(): void };
type Marks = { contains(name: string): boolean; add(name: string): void; toggle(name: string, on?: boolean): boolean };
type Page = { slides: Slide[]; sheet: { style: { transform?: string }; classList: Marks }; clock: { now: number; real: number };
  move(view: string): void; ease(p: number): number; ctx: import("node:vm").Context;
  // which of the four sections the sheet is drawing: the ones marked .tikon
  drawn(): boolean[] };

// card-logic.js on a page with the sheet at rest on `view`: the document timeline's
// clock (now) and the real time (real) are set by each test
function page(view = "todo"): Page {
  const slides: Slide[] = [];
  const clock = { now: 0, real: 0 };
  // the marks on an element, as classList holds them
  const marks = (): Marks => {
    const set = new Set<string>();
    return { contains: n => set.has(n), add: n => { set.add(n); },
      toggle: (n, on = !set.has(n)) => { if (on) set.add(n); else set.delete(n); return on; } };
  };
  const panes = [0, 1, 2, 3].map(() => ({ classList: marks() }));
  const sheet = {
    style: {} as { transform?: string },
    classList: marks(),
    children: panes,
    getBoundingClientRect: () => ({ width: 400 }),
    animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
      const listeners: Record<string, Array<() => void>> = {};
      const s: Slide = { frames, options, startTime: null, playState: "running", cancelled: false,
        cancel() { s.cancelled = true; s.playState = "idle"; },
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        finish() { s.playState = "finished"; for (const fn of listeners.finish || []) fn(); } };
      slides.push(s);
      return s;
    },
  };
  const ctx = vm.createContext({
    console, Date, Math, JSON, AbortSignal: { timeout: () => undefined },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: () => null, setItem() {} },
    window: { matchMedia: () => ({ matches: false }) }, matchMedia: () => ({ matches: false }),
    performance: { now: () => clock.real },
    document: { getElementById: (id: string) => (id === "tiksheet" ? sheet : null), body: {},
      timeline: { get currentTime() { return clock.now; } } },
    // the sheet's resting place, read only by a press at rest
    getComputedStyle: () => ({ transform: sheet.style.transform
      ? `matrix(1, 0, 0, 1, ${parseFloat(sheet.style.transform.slice(11)) * 4}, 0)` : "none" }),
  });
  vm.runInContext(LOGIC, ctx);
  ctx.moveTicketSheet(view, false);
  return { slides, sheet, clock, ctx, move: v => ctx.moveTicketSheet(v, true), ease: p => ctx.tikEase(p),
    drawn: () => panes.map(p => p.classList.contains("tikon")) };
}
// where a slide has the sheet at time t, in sections, as the browser draws its
// keyframes: evenly spaced and straight between, from its start time
function at(slide: Slide, t: number, ease?: (p: number) => number) {
  const x = slide.frames.map(f => -parseFloat(String(f.transform).slice(11)) / 100);
  const p = Math.min(1, Math.max(0, (t - slide.startTime!) / Number(slide.options.duration)));
  if (ease) return x[0] + (x[x.length - 1] - x[0]) * ease(p);
  const k = p * (x.length - 1), i = Math.min(x.length - 2, Math.floor(k));
  return x[i] + (x[i + 1] - x[i]) * (k - i);
}
const plain: <T>(v: T) => T = v => JSON.parse(JSON.stringify(v));   // values from the VM, compared as plain data
const near = (a: number, b: number, what: string, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${what}: ${a} is not ${b}`);
const times = (from: number, to: number) => Array.from({ length: Math.ceil((to - from) / 2) + 1 }, (_, k) => Math.min(to, from + 2 * k));

test("the board's ease is cubic-bezier(.42,.06,.38,1), worked out the long way round", () => {
  const { ctx, ease } = page();
  assert.equal(vm.runInContext("TIK_EASE", ctx), "cubic-bezier(" + vm.runInContext("TIK_EASE_POINTS", ctx).map((v: number) => String(v).replace(/^0\./, ".")).join(",") + ")");
  // the curve sampled finely; y at the sample whose x is nearest
  const [x1, y1, x2, y2] = [0.42, 0.06, 0.38, 1];
  const bez = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  for (const p of [0.05, 0.25, 0.5, 0.75, 0.95]) {
    let best = 0;
    for (let s = 0; s <= 1; s += 1e-6) if (Math.abs(bez(x1, x2, s) - p) < Math.abs(bez(x1, x2, best) - p)) best = s;
    assert.ok(Math.abs(ease(p) - bez(y1, y2, best)) < 1e-5, `ease(${p})`);
  }
  assert.equal(ease(-1), 0); assert.equal(ease(0), 0); assert.equal(ease(1), 1); assert.equal(ease(2), 1);
});

test("a press at rest is the slide it always was", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  assert.equal(f.slides.length, 1);
  const [s] = f.slides;
  assert.deepEqual(plain(s.frames), [{ transform: "translateX(0%)" }, { transform: "translateX(-100%)" }]);
  assert.equal(s.options.duration, 240); assert.equal(s.options.easing, "cubic-bezier(.42,.06,.38,1)");
  assert.equal(s.startTime, null, "the browser starts it on the frame that first draws it");
  assert.equal(f.sheet.style.transform, "translateX(-100%)");
});

for (const [gap, work] of [[60, 30], [100, 45], [150, 30], [200, 5]]) {
  test(`a second press the same way ${gap} ms in, redrawing for ${work} ms, never puts the list behind where it was going`, () => {
    const f = page("todo");
    f.clock.now = 1000; f.clock.real = 1000;
    f.move("docked");
    const first = f.slides[0];
    first.startTime = 1016;   // drawn first on the next frame
    // the press: the clock stands where the press began, the real time is past its redraw
    f.clock.now = 1016 + gap; f.clock.real = 1016 + gap + work;
    f.move("deferred");
    assert.equal(f.slides.length, 2);
    const second = f.slides[1];
    assert.equal(first.cancelled, true);
    assert.equal(second.startTime, f.clock.now, "on the clock the press read");
    assert.equal(second.options.fill, "backwards");
    assert.equal(f.sheet.style.transform, "translateX(-200%)");
    const end = second.startTime! + Number(second.options.duration);
    let last = -Infinity;
    for (const t of times(second.startTime!, end + 50)) {
      const x = at(second, t), was = at(first, t, f.ease);
      assert.ok(x >= was - 2e-3, `at ${t}: ${x} is behind the first slide's ${was}`);
      assert.ok(x >= last - 1e-9, `at ${t}: ${x} moved back from ${last}`);
      last = x;
    }
    near(at(second, second.startTime!), at(first, second.startTime!, f.ease), "it starts where the first slide is", 1e-4);
    near(at(second, end), 2, "the list ends on Deferred");
    // the added section takes the board's time for one section, from when the press can show
    assert.ok(Math.abs(end - Math.max(1016 + 240, f.clock.real + 34 + 240)) < 1);
  });
}

test("a third press keeps on from the joined slide, and the list ends on Done", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  f.slides[0].startTime = 1016;
  f.clock.now = 1116; f.clock.real = 1146;
  f.move("deferred");
  f.clock.now = 1216; f.clock.real = 1246;
  f.move("done");
  const [, second, third] = f.slides;
  assert.equal(second.cancelled, true);
  assert.equal(third.startTime, 1216, "on the clock the press read");
  near(at(third, 1216), at(second, 1216), "it starts where the joined slide is", 2e-3);
  const end = third.startTime! + Number(third.options.duration);
  let last = -Infinity;
  for (const t of times(third.startTime!, end + 50)) {
    const x = at(third, t);
    assert.ok(x >= at(second, t) - 2e-3, `at ${t} behind the slide before`);
    assert.ok(x >= last - 1e-9, `at ${t} moved back`);
    last = x;
  }
  near(at(third, end), 3, "the list ends on Done");
  assert.equal(f.sheet.style.transform, "translateX(-300%)");
});

test("a press the other way keeps the slide until it can show, then turns from there with the board's ease", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  const first = f.slides[0];
  first.startTime = 1016;
  f.clock.now = 1136; f.clock.real = 1166;   // 120 ms in, 30 ms of redraw
  f.move("todo");
  const back = f.slides[1];
  const turn = 1166 + 34, here = at(first, turn, f.ease);
  // the keyframes are 8 ms apart, so the turn itself is rounded within one of them
  for (const t of times(back.startTime!, turn - 8)) assert.ok(Math.abs(at(back, t) - at(first, t, f.ease)) < 2e-3, `at ${t} still on the first slide`);
  const end = back.startTime! + Number(back.options.duration);
  assert.ok(Math.abs(end - (turn + 240 * here)) < 1, "the board's time for the way back");
  const all = times(back.startTime!, end).map(t => at(back, t));
  near(Math.max(...all), here, "it turns where the press could first show", 0.02);
  let last = Infinity;
  for (const t of times(turn + 8, end + 50)) {
    const x = at(back, t);
    assert.ok(x <= last + 1e-9, `at ${t} went on after the turn`);
    assert.ok(Math.abs(x - (here - here * f.ease((t - turn) / (240 * here)))) < 2e-3, `at ${t} off the board's ease`);
    last = x;
  }
  near(at(back, end), 0, "the list ends back on Doing");
  assert.equal(f.sheet.style.transform, "translateX(0%)");
});

test("a press for the section the list is already sliding to leaves the slide alone", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  f.slides[0].startTime = 1016;
  f.clock.now = 1100; f.clock.real = 1110;
  f.move("docked");
  assert.equal(f.slides.length, 1);
  assert.equal(f.slides[0].cancelled, false);
});

test("a slide not yet drawn joins as if it starts now; a finished one, or no clock, starts afresh", () => {
  const pending = page("todo");
  pending.clock.now = 1000; pending.clock.real = 1000;
  pending.move("docked");
  pending.clock.now = 1000; pending.clock.real = 1020;   // the second press in the same frame
  pending.move("deferred");
  const joined = pending.slides[1];
  assert.equal(joined.startTime, 1000);
  near(at(joined, 1000), 0, "nothing had been drawn, so it starts at rest");
  near(at(joined, joined.startTime! + Number(joined.options.duration)), 2, "the list ends on Deferred");

  const done = page("todo");
  done.clock.now = 1000; done.clock.real = 1000;
  done.move("docked");
  done.slides[0].startTime = 1016; done.slides[0].playState = "finished";
  done.clock.now = 1300; done.clock.real = 1300;
  done.move("deferred");
  assert.deepEqual(plain(done.slides[1].frames), [{ transform: "translateX(-100%)" }, { transform: "translateX(-200%)" }]);

  const noClock = page("todo");
  noClock.clock.now = 1000; noClock.clock.real = 1000;
  noClock.move("docked");
  noClock.ctx.document.timeline = undefined;
  noClock.move("deferred");
  assert.equal(noClock.slides[1].frames.length, 2, "a slide from the sheet's place, as before");
});

test("a move with no motion drops the slide in flight", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  f.slides[0].startTime = 1016;
  f.ctx.moveTicketSheet("done", false);
  assert.equal(f.slides[0].cancelled, true);
  assert.equal(f.sheet.style.transform, "translateX(-300%)");
  f.clock.now = 1100; f.clock.real = 1100;
  f.move("deferred");
  assert.deepEqual(plain(f.slides[1].frames), [{ transform: "translateX(-300%)" }, { transform: "translateX(-200%)" }]);
});

// the phone's stylesheet keeps a section the sheet is not drawing out of style and layout
// (content-visibility, on .tikpane without .tikon under .tikcut), so the sections drawn are the
// one the sheet stands at, and while it slides every one from where it is to where it is going
test("at rest only the section the sheet stands at is drawn", () => {
  const f = page("done");
  assert.equal(f.sheet.classList.contains("tikcut"), true);
  assert.deepEqual(f.drawn(), [false, false, false, true]);
  f.ctx.moveTicketSheet("docked", false);
  assert.deepEqual(f.drawn(), [false, true, false, false]);
});

test("a slide draws every section it crosses, and only the one it lands on once it ends", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("done");
  assert.deepEqual(f.drawn(), [true, true, true, true], "Docked and Deferred are crossed on the way to Done");
  f.slides[0].finish();
  assert.deepEqual(f.drawn(), [false, false, false, true]);

  f.move("docked");
  assert.deepEqual(f.drawn(), [false, true, true, true], "from Done, back across Deferred to Docked");
  f.slides[1].finish();
  assert.deepEqual(f.drawn(), [false, true, false, false]);
  f.move("deferred");
  assert.deepEqual(f.drawn(), [false, true, true, false], "one section on, only the two are drawn");
});

test("a joined or turned slide keeps what it was drawing until the last one ends", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  f.slides[0].startTime = 1016;
  f.clock.now = 1116; f.clock.real = 1146;
  f.move("done");                                   // joined: Deferred and Done come on as well
  assert.deepEqual(f.drawn(), [true, true, true, true]);
  f.clock.now = 1216; f.clock.real = 1246;
  f.move("todo");                                   // turned round
  assert.deepEqual(f.drawn(), [true, true, true, true], "nothing is taken away while the slide is out");
  f.slides[f.slides.length - 1].finish();
  assert.deepEqual(f.drawn(), [true, false, false, false]);
});

test("a slide that was cancelled never ends the one that replaced it", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("docked");
  f.slides[0].startTime = 1016;
  f.slides[0].playState = "finished";
  f.clock.now = 1300; f.clock.real = 1300;
  f.move("done");
  f.slides[0].finish();                              // the old one's end, after the new one began
  assert.deepEqual(f.drawn(), [false, true, true, true], "from Docked across Deferred to Done");
  f.slides[1].finish();
  assert.deepEqual(f.drawn(), [false, false, false, true]);
});

test("a move with no motion draws only its section, whatever was in flight", () => {
  const f = page("todo");
  f.clock.now = 1000; f.clock.real = 1000;
  f.move("done");
  f.ctx.moveTicketSheet("deferred", false);
  assert.deepEqual(f.drawn(), [false, false, true, false]);
});
