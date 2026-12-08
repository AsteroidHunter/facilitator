const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
// A hold starts at 150 CSS pixels a second, so its first 20ms frame moves 3, and
// speeds up from there. f.held(ms) is the distance after ms of holding, from the
// page's own path; the test of the speed below pins that path to its numbers.

// a hand-driven clock and frame queue, so every frame lands at a known time
function clock() {
  let now = 0, next = 1;
  const due = new Map<number, (now: number) => void>();
  return {
    now: () => now,
    elapse(ms: number) { now += ms; },
    requestAnimationFrame(fn: (now: number) => void) { due.set(next, fn); return next++; },
    cancelAnimationFrame(id: number) { due.delete(id); },
    // n frames, each ms after the one before
    run(n = 1, ms = 20) {
      for (let i = 0; i < n; i++) {
        now += ms;
        const fns = [...due.values()];
        due.clear();
        for (const fn of fns) fn(now);
      }
    },
    pending() { return due.size; },
  };
}

// the globals are assigned after card-logic.js runs, so a spy is never
// overwritten by a function of the same name declared there
async function logic(globals: ResponsePageKeysGlobals = {}) {
  const source = await readFile(path.join(ROOT, "card-logic.js"), "utf8");
  const time = clock();
  const listeners: ResponsePageKeysListener[] = [];
  let timers = 0;
  const context = vm.createContext({
    Date, performance: { now: time.now },
    requestAnimationFrame: time.requestAnimationFrame, cancelAnimationFrame: time.cancelAnimationFrame,
    setTimeout: () => { timers++; return 0; }, clearTimeout: () => {},
    addEventListener: (type: string, fn: (e: object) => void, capture?: boolean) => listeners.push({ type, fn, capture: !!capture }),
  });
  vm.runInContext(source, context, { filename: "card-logic.js" });
  Object.assign(context, globals);
  const get: (name: string) => any = name => vm.runInContext(name, context);
  return {
    time, context, listeners, timers: () => timers,
    resolve: get("cardShortcut"),
    dispatch: get("dispatchCardShortcut"),
    responseScrollKey: get("responseScrollKey"),
    held: get("responseHeldPath"), speed: get("responseHeldSpeed"),
  };
}

// a tiny tree: contains walks parents, closest finds the nearest editor, or the
// nearest CodeMirror root when asked for .cm-editor. animate records the
// animation API calls the bounce makes
function node(parent: ResponsePageKeysNode | null, opts: { editor?: boolean; cm?: boolean } = {}): ResponsePageKeysNode {
  return {
    parent, editor: !!opts.editor, cm: !!opts.cm, isConnected: true, animations: [],
    animate(frames: ResponsePageKeysRun["frames"], options: ResponsePageKeysRun["options"]) {
      const run = { frames, options, cancelled: false, cancel() { run.cancelled = true; } };
      this.animations.push(run);
      return run;
    },
    contains(other: ResponsePageKeysNode | null) {
      for (let at = other; at; at = at.parent) if (at === this) return true;
      return false;
    },
    closest(selector: string) {
      for (let at: ResponsePageKeysNode | null = this; at; at = at.parent)
        if (selector === ".cm-editor" ? at.cm : (at.editor || at.cm)) return at;
      return null;
    },
  };
}

function world({ clientHeight = 400, scrollHeight = 2000, scrollTop = 1000, composer = "cm" } = {}) {
  const doc = { visibilityState: "visible" } as ResponsePageKeysDoc;
  doc.documentElement = node(null);
  doc.body = node(doc.documentElement);
  doc.activeElement = doc.body;
  const makeCard = (): ResponsePageKeysCard => {
    const box = node(doc.body);
    const title = node(box, { editor: true });
    const replyview = Object.assign(node(box), { clientHeight, scrollHeight, ownerDocument: doc, writes: [] as number[] }) as ResponsePageKeysScroller;
    let top = scrollTop;
    Object.defineProperty(replyview, "scrollTop", {
      get: () => top,
      set: value => { top = value; replyview.writes.push(value); },
    });
    const reply = node(replyview);
    const answwrap = node(replyview);
    const answeredRow = node(answwrap);
    replyview.children = [answwrap, reply];
    const pendwrap = node(box);
    const pendRow = node(pendwrap);
    const compose = node(box);
    let ta: ResponsePageKeysNode, content: ResponsePageKeysNode;
    if (composer === "cm") {
      // the editor stands in for the textarea, which is moved inside it
      const cm = node(compose, { cm: true });
      content = node(cm, { editor: true });
      ta = node(cm, { editor: true });
    } else {
      ta = content = node(compose, { editor: true });
    }
    return { el: { box, replyview, reply, pendwrap, answwrap, ta, titleEl: title },
             parts: { title, reply, answeredRow, pendRow, content, ta } };
  };
  const a = makeCard(), b = makeCard();
  const mdnav = node(node(doc.body, { cm: true }), { editor: true });
  const search = node(doc.body, { editor: true });
  const state = { id: "c1", project: "p1", el: a.el, open: true };
  const find = () => state.open ? { id: state.id, project: state.project, el: state.el } : null;
  return { doc, a, b, mdnav, search, state, find };
}

function chord(target: ResponsePageKeysNode | null, over = {}) {
  const e: ResponsePageKeysChord = {
    key: "S", target, ctrlKey: true, shiftKey: false, metaKey: false, altKey: false,
    isComposing: false, repeat: false, defaultPrevented: false, ...over,
    preventDefault() { e.defaultPrevented = true; },
  };
  return e;
}

// the shared stop listeners installed as a page installs them, and keys sent
// the way a browser sends them: window capture first, then the page's own
function keyboard(l: Awaited<ReturnType<typeof logic>>, doc: ResponsePageKeysDoc, actions: object, target: ResponsePageKeysNode) {
  doc.addEventListener = (type, fn) => l.listeners.push({ type: "document:" + type, fn });
  l.context.document = doc;
  vm.runInContext("listenResponseScroll()", l.context);
  const fire = (type: string, e = {}) => { for (const x of l.listeners) if (x.type === type) x.fn(e); };
  const press = (over = {}, at = target) => {
    const e = chord(at, over);
    fire("keydown", e);
    l.dispatch(e, actions);
    return e;
  };
  const release: (key: string) => void = key => fire("keyup", { key, ctrlKey: key !== "Control", shiftKey: false });
  return { fire, press, release };
}

async function setup(opts?: Parameters<typeof world>[0], globals?: ResponsePageKeysGlobals) {
  const l = await logic(globals);
  const w = world(opts);
  // every page keeps its cards' parts in els, as the page() worlds below do
  l.context.els = { c1: w.a.el, c2: w.b.el };
  w.doc.activeElement = w.a.parts.content;
  const actions: { responseScroll(e: ResponsePageKeysChord): unknown } = { responseScroll: e => l.responseScrollKey(e, w.find) };
  return { ...l, ...w, view: w.a.el.replyview, ...keyboard(l, w.doc, actions, w.a.parts.content) };
}

const near = (actual: number, expected: number, label?: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${label || ""} ${actual} is not ${expected}`);

// frames of 20ms until the motion has ended (the ease after letting go), and how many it took
function easeOut(f: { time: ReturnType<typeof clock> }, most = 100) {
  let frames = 0;
  while (f.time.pending() && frames < most) { f.time.run(1); frames++; }
  assert.equal(f.time.pending(), 0, "the motion never ended");
  return frames;
}

// Letting go at speed carries the response on by about that speed times 0.1s
// (a little less, as the motion is over once it is under 10px/s)
const assertEased = (glide: number, speed: number, label = "") =>
  assert.ok(glide > speed * 0.1 * 0.9 && glide <= speed * 0.1 + 1e-9, `${label} eased ${glide}px from ${speed}px/s`);

test("control+s with either case is the response scroll chord and nothing looser is", async () => {
  const { resolve } = await logic();
  for (const key of ["s", "S"]) assert.equal(resolve(chord(null, { key })).action, "responseScroll");
  assert.equal(resolve(chord(null, { repeat: true })).action, "responseScroll");
  for (const over of [{ altKey: true }, { metaKey: true }, { ctrlKey: false }, { shiftKey: true },
                      { isComposing: true }, { defaultPrevented: true }, { key: "d" }]) {
    assert.notEqual(resolve(chord(null, over))?.action, "responseScroll", JSON.stringify(over));
  }
  // plain s is nothing at all, and control+shift+s is the bottom message
  // bubble's key (bubble-keys.test.cjs), never the scroll
  assert.equal(resolve(chord(null, { ctrlKey: false, key: "s" })), null);
  const shifted = resolve(chord(null, { shiftKey: true }));
  assert.deepEqual([shifted?.action, shifted?.value], ["bubble", "sent"]);
  assert.equal(resolve(chord(null), "mini"), null);
});

test("control+shift+s no longer scrolls or bounces and leaves the key alone", async () => {
  for (const scrollTop of [1000, 1600]) {
    const f = await setup({ scrollTop });
    const e = f.press({ shiftKey: true });
    assert.equal(e.defaultPrevented, false);
    assert.equal(f.time.pending(), 0);
    f.time.run(10);
    assert.deepEqual(f.view.writes, []);
    assert.deepEqual(f.a.el.reply.animations, []);
  }
});

test("the speed stays at 150 px/s for 0.7 seconds, then rises along an S to 3000 px/s over 2.4 seconds and holds there", async () => {
  const { held, speed } = await logic();
  near(speed(0), 150, "the first speed is the steady pace it replaces");
  near(speed(700), 150, "and it stays there for the first 0.7 seconds");
  assert.ok(speed(1000) < 300, "under twice the first speed after a second");
  near(speed(1900), 1575, "half way along the ramp is half way up");
  near(speed(3100), 3000, "the top speed");
  near(speed(9000), 3000, "and it holds");
  let last = 0;
  for (let ms = 0; ms <= 5000; ms += 10) {
    assert.ok(speed(ms) >= last, `the speed fell at ${ms}ms`);
    last = speed(ms);
  }
  // gentle at both ends, so nothing jolts as the rise begins or the top is reached:
  // in the 60ms after the hold-off and the last 60ms the speed moves a quarter of
  // what an even ramp would
  const even = (3000 - 150) / 2400 * 60;
  assert.ok(speed(760) - speed(700) < even / 4, "a jolt at the start of the rise");
  assert.ok(speed(3100) - speed(3040) < even / 4, "a jolt at the top");
  // the distance is 150px/s all along with the rise on top of it
  near(held(0), 0);
  near(held(700), 105, "the hold-off");
  near(held(3100), 3885, "the ramp");
  near(held(10000), 24585, "a 10 second hold");
  // the distance is the area under the speed, however the time is cut into frames
  let area = 0;
  for (let ms = 0; ms < 10000; ms += 1) area += (speed(ms) + speed(ms + 1)) / 2 / 1000;
  assert.ok(Math.abs(area - held(10000)) < 0.05, `${area} against ${held(10000)}`);
  const a = await setup(), b = await setup();
  a.press(); a.time.run(20, 20);
  b.press(); b.time.run(8, 50);
  near(a.view.scrollTop, b.view.scrollTop, "400ms in 20 frames and in 8");
  near(a.view.scrollTop, 1000 + a.held(400));
});

test("holding the chord scrolls down from the first frame at the old pace and letting go of s eases it off", async () => {
  const f = await setup();
  const e = f.press();
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(f.view.writes, []);
  f.time.run(1);
  near(f.view.scrollTop, 1000 + f.held(20), "first frame");
  assert.ok(f.view.scrollTop - 1000 > 2.99 && f.view.scrollTop - 1000 < 3.02, "the first frame is the old 3px");
  f.time.run(4);
  // 100ms in, well inside the double tap window, the motion is 15px: the old
  // steady pace, as the speed has not begun to rise
  near(f.view.scrollTop, 1000 + f.held(100), "after 100ms");
  assert.ok(Math.abs(f.view.scrollTop - 1000 - 15) < 1e-6, `${f.view.scrollTop - 1000}`);
  const letGo = f.view.scrollTop;
  f.release("S");
  // not over: it eases off, going on for about the speed it had times 0.1s
  assert.equal(f.time.pending(), 1);
  easeOut(f);
  assertEased(f.view.scrollTop - letGo, f.speed(100), "a tap");
  const writes = f.view.writes.length;
  f.time.run(50);
  f.time.elapse(1000);
  f.time.run(5);
  assert.equal(f.view.writes.length, writes);
  assert.equal(f.doc.activeElement, f.a.parts.content);
  assert.equal(f.timers(), 0);
});

test("letting go eases the speed off without a jolt, never backwards, to a stop within half a second", async () => {
  const f = await setup({ scrollHeight: 100000, scrollTop: 0 });
  // a 3.78 second hold, which is the top speed
  f.press(); f.time.run(188);
  const before = f.view.scrollTop;
  f.time.run(1);
  const lastHeld = f.view.scrollTop - before;
  const letGo = f.view.scrollTop;
  near(letGo, f.held(3780));
  f.release("S");
  const steps: number[] = [];
  let last = letGo;
  while (f.time.pending() && steps.length < 100) {
    f.time.run(1);
    steps.push(f.view.scrollTop - last);
    last = f.view.scrollTop;
  }
  assert.equal(f.time.pending(), 0);
  assert.ok(steps.every(s => s >= 0), "it went backwards");
  assert.ok(steps.every((s, i) => i === 0 || s <= steps[i - 1] + 1e-9), "it sped up while easing");
  assert.ok(steps[0] <= lastHeld && steps[0] > 0.8 * lastHeld, `the first eased step ${steps[0]} against ${lastHeld}`);
  assertEased(last - letGo, 3000, "from the top speed");
  assert.ok(steps.length * 20 <= 600, `it took ${steps.length * 20}ms`);
});

test("adding shift stops the motion at once, letting go of control eases it off, and both forget the tap", async () => {
  const stops: Record<string, { stop: (f: Awaited<ReturnType<typeof setup>>) => unknown; eases: boolean }> = {
    Control: { stop: f => f.release("Control"), eases: true },
    Shift: { stop: f => f.fire("keydown", chord(null, { key: "Shift", shiftKey: true })), eases: false },
  };
  for (const [key, { stop, eases }] of Object.entries(stops)) {
    const f = await setup();
    f.press(); f.time.run(3);
    stop(f);
    assert.equal(f.time.pending(), eases ? 1 : 0, key);
    const top = f.view.scrollTop;
    f.time.run(10);
    if (eases) {
      assert.ok(f.view.scrollTop > top, key);
      easeOut(f);
    } else {
      assert.equal(f.view.scrollTop, top, key);
    }
    // a tap, a modifier changed, and a quick press again is a fresh down
    f.press(); f.time.run(1); f.release("S");
    stop(f);
    f.time.elapse(100);
    const before = f.view.scrollTop;
    f.press(); f.time.run(2);
    near(f.view.scrollTop, before + f.held(40), key);
  }
});

test("a key up with another modifier held stops the motion at once", async () => {
  for (const over of [{ shiftKey: true }, { altKey: true }, { metaKey: true }]) {
    const f = await setup();
    f.press(); f.time.run(3);
    f.fire("keyup", { key: "s", ctrlKey: true, ...over });
    assert.equal(f.time.pending(), 0, JSON.stringify(over));
  }
});

test("a tap then a quick press and hold scrolls up, and the press after that goes down", async () => {
  const f = await setup();
  f.press(); f.time.run(2); f.release("S");
  near(f.view.scrollTop, 1000 + f.held(40), "the tap's small down");
  f.time.elapse(200);
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(5);
  near(f.view.scrollTop, 1000 + f.held(40) - f.held(100), "held up");
  f.release("S");
  f.time.elapse(100);
  const top = f.view.scrollTop;
  f.press(); f.time.run(3);
  near(f.view.scrollTop, top + f.held(60), "third press");
});

test("an up press speeds up and eases off upward, as a down one does downward", async () => {
  const f = await setup({ scrollHeight: 100000, scrollTop: 50000 });
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(100);
  const start = f.view.scrollTop;
  f.press(); f.time.run(189);
  near(f.view.scrollTop, start - f.held(3780), "the climb");
  const letGo = f.view.scrollTop;
  f.release("S");
  easeOut(f);
  assertEased(letGo - f.view.scrollTop, 3000, "upward");
});

test("a press while the motion is still easing off ends the ease and starts from the first speed", async () => {
  const f = await setup({ scrollHeight: 20000, scrollTop: 0 });
  f.press(); f.time.run(60); f.release("S");
  // still easing, and going fast
  f.time.run(2);
  assert.equal(f.time.pending(), 1);
  const at = f.view.scrollTop;
  // not a double tap: more than 300ms after the first press
  f.time.elapse(400);
  f.press();
  f.time.run(1);
  near(f.view.scrollTop, at + f.held(20), "the new hold begins at the first speed");
  assert.equal(f.time.pending(), 1);
});

test("a second press after the double tap window goes down", async () => {
  const f = await setup();
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(300);
  const top = f.view.scrollTop;
  f.press(); f.time.run(2);
  near(f.view.scrollTop, top + f.held(40));
});

test("a long hold followed by a quick new press is not a double tap", async () => {
  const f = await setup();
  f.press(); f.time.run(25); f.release("S");
  f.time.elapse(50);
  const top = f.view.scrollTop;
  f.press(); f.time.run(2);
  near(f.view.scrollTop, top + f.held(40));
});

test("a held key's repeats neither restart nor turn the motion", async () => {
  const f = await setup();
  f.press(); f.time.run(1);
  for (let i = 0; i < 20; i++) {
    assert.equal(f.press({ repeat: true }).defaultPrevented, true);
    f.time.run(1);
    assert.equal(f.time.pending(), 1);
  }
  near(f.view.scrollTop, 1000 + f.held(21 * 20), "down, with the speed rising through every repeat");
  f.release("S");
  f.time.elapse(300);
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(50);
  const top = f.view.scrollTop;
  f.press(); f.time.run(1);
  for (let i = 0; i < 10; i++) { f.press({ repeat: true }); f.time.run(1); }
  near(f.view.scrollTop, top - f.held(11 * 20), "up");
  f.release("S");
  // a repeat after release starts nothing new and does not turn the ease round
  const letGo = f.view.scrollTop;
  f.press({ repeat: true });
  easeOut(f);
  assert.ok(f.view.scrollTop < letGo, "the ease did not go on upward");
});

test("a stalled frame moves at most one clamped step", async () => {
  const f = await setup();
  f.press();
  f.time.run(1, 5000);
  near(f.view.scrollTop, 1000 + f.held(50));
  assert.ok(Math.abs(f.view.scrollTop - 1000 - 7.5) < 1e-6);
});

// ---- the glide ---------------------------------------------------------------------
// a response laid out on the page (an element: nodeType 1) has its content moved
// by the compositor between frames; the worlds above are not elements, as an
// agent's page in its frame is not, and move by their frames alone
const glides: (f: Awaited<ReturnType<typeof setup>>) => ResponsePageKeysRun[][] = f => [f.a.el.answwrap, f.a.el.reply].map(part => part.animations.filter(run => !run.cancelled));
const glideAt = (run: ResponsePageKeysRun, i: number) => parseFloat(run.frames[i].translate.split(" ")[1]);

test("the compositor is handed the curve ahead from the press and from each frame, from nothing", async () => {
  const f = await setup({ scrollHeight: 100000, scrollTop: 0 });
  f.view.nodeType = 1;
  f.press();
  let live = glides(f);
  assert.deepEqual(live.map(l => l.length), [1, 1], "the press did not start a glide on both parts");
  const first = live[1][0];
  assert.equal(first.options.duration, 250);
  assert.equal(first.options.fill, "forwards");
  assert.equal(first.startTime, 0);
  assert.equal(first.frames.length, 31);
  assert.equal(first.frames[0].translate, "0 0px");
  assert.equal(first.frames[0].offset, 0);
  assert.equal(first.frames[30].offset, 1);
  // the curve ahead, the content going up as the scroll goes down
  for (const [i, frame] of first.frames.entries()) near(glideAt(first, i), -f.held(i * 250 / 30), `keyframe ${i}`);
  assert.deepEqual(live[0][0].frames, first.frames, "the answered box and the answer glide apart");
  f.time.run(5);
  near(f.view.scrollTop, f.held(100));
  live = glides(f);
  assert.deepEqual(live.map(l => l.length), [1, 1], "an old glide was left running");
  assert.equal(live[1][0].startTime, 100);
  assert.equal(live[1][0].frames[0].translate, "0 0px", "a frame the page drew is not drawn at nothing");
  near(glideAt(live[1][0], 30), -(f.held(350) - f.held(100)));
});

test("a frame the page was kept from drawing costs the words no motion, and the glide never passes the end", async () => {
  const f = await setup({ scrollHeight: 100000, scrollTop: 0 });
  f.view.nodeType = 1;
  f.press();
  f.time.run(5);
  // 200 ms with no frame: the words glided on, so the next frame stands where
  // the curve is rather than one clamped step on
  f.time.run(1, 200);
  near(f.view.scrollTop, f.held(300));
  // longer than the glide: the words wait at its end, and the frame takes up from there
  f.time.run(1, 400);
  near(f.view.scrollTop, f.held(550));
  const end = await setup({ scrollTop: 1590 });
  end.view.nodeType = 1;
  end.press();
  const first = glides(end)[1][0];
  assert.ok(first.frames.every((frame, i) => glideAt(first, i) >= -10 - 1e-9), "the glide ran past the end");
  near(glideAt(first, 30), -10);
});

test("a motion that ends or is let go between frames goes on from where the glide has carried the words", async () => {
  const f = await setup({ scrollHeight: 100000, scrollTop: 0 });
  f.view.nodeType = 1;
  f.press();
  f.time.run(5);
  // another key 120 ms after the last frame: the scroll lands where the words stand
  f.time.elapse(120);
  f.fire("keydown", chord(null, { key: "x", ctrlKey: false }));
  near(f.view.scrollTop, f.held(220));
  assert.deepEqual(glides(f).map(l => l.length), [0, 0], "a glide outlived the motion");
  assert.equal(f.time.pending(), 0);

  const g = await setup({ scrollHeight: 100000, scrollTop: 0 });
  g.view.nodeType = 1;
  g.press();
  g.time.run(5);
  // let go 40 ms after the last frame: the ease starts there, at that speed
  g.time.elapse(40);
  g.release("S");
  const letGo = g.view.scrollTop;
  near(letGo, g.held(140));
  const ease = glides(g)[1];
  assert.equal(ease.length, 1);
  assert.equal(ease[0].startTime, 140);
  const steps: number[] = [];
  let last = letGo;
  while (g.time.pending() && steps.length < 100){
    g.time.run(1);
    steps.push(g.view.scrollTop - last);
    last = g.view.scrollTop;
  }
  assert.ok(steps.every(s => s >= 0), "it went backwards");
  assertEased(last - letGo, g.speed(140), "let go between frames");
  assert.deepEqual(glides(g).map(l => l.length), [0, 0], "a glide outlived the ease");
});

test("the motion stops at either end and still takes the chord there", async () => {
  const end = await setup({ scrollTop: 1596 });
  end.press(); end.time.run(10);
  assert.equal(end.view.scrollTop, 1600);
  assert.equal(end.view.writes.length, 2);
  near(end.view.writes[0], 1596 + end.held(20));
  assert.equal(end.time.pending(), 0);
  end.release("S");
  end.time.elapse(300);
  assert.equal(end.press().defaultPrevented, true);
  end.time.run(5);
  assert.equal(end.view.writes.length, 2);

  const top = await setup({ scrollTop: 2 });
  top.press(); top.release("S"); top.time.elapse(50);
  assert.equal(top.press().defaultPrevented, true);
  top.time.run(10);
  assert.equal(top.view.scrollTop, 0);

  const short = await setup({ scrollHeight: 300, scrollTop: 0 });
  short.press(); short.time.run(10);
  assert.deepEqual(short.view.writes, []);

  const hidden = await setup({ clientHeight: 0 });
  assert.equal(hidden.press().defaultPrevented, false);
  assert.equal(hidden.time.pending(), 0);
  assert.deepEqual(hidden.a.el.reply.animations, []);
});

// ---- the edge bounce ------------------------------------------------------------
const REDUCED: ResponsePageKeysGlobals = { matchMedia: query => ({ matches: query === "(prefers-reduced-motion: reduce)" }) };

// the content's parts (the answered box and the answer) each took exactly the
// bounces listed, by their outward translate, and nothing wrote the scroll
function bounces(f: { a: ResponsePageKeysCard }) {
  const parts = [f.a.el.answwrap, f.a.el.reply];
  const outs = parts.map(part => part.animations.map(run => run.frames[1].translate));
  assert.deepEqual(outs[0], outs[1], "the answered box and the answer moved apart");
  return outs[1];
}

function assertBounceShape(run: ResponsePageKeysRun) {
  assert.equal(run.options.duration, 250);
  assert.equal(run.frames.length, 3, "one out and back, no overshoot");
  assert.equal(run.frames[0].translate, "0 0");
  assert.equal(run.frames[2].translate, "0 0");
  assert.equal(run.frames[1].offset, 0.4);
  for (const frame of run.frames.slice(0, 2)) assert.match(frame.easing!, /^cubic-bezier\(/);
}

test("a press with nothing to scroll that way bounces once along the pressed direction", async () => {
  const cases = {
    "down at the bottom": { opts: { scrollTop: 1600 }, up: false, out: ["0 -7px"] },
    "down when it does not scroll": { opts: { scrollHeight: 300, scrollTop: 0 }, up: false, out: ["0 -7px"] },
    "down when it fits exactly": { opts: { scrollHeight: 400, scrollTop: 0 }, up: false, out: ["0 -7px"] },
    // a tap that never reached a frame, then the hold, which goes up
    "up at the top": { opts: { scrollTop: 0 }, up: true, out: ["0 7px"] },
    "up when it does not scroll": { opts: { scrollHeight: 300, scrollTop: 0 }, up: true, out: ["0 -7px", "0 7px"] },
  };
  for (const [name, { opts, up, out }] of Object.entries(cases)) {
    const f = await setup(opts);
    if (up) { f.press(); f.release("S"); f.time.elapse(50); }
    const e = f.press();
    assert.equal(e.defaultPrevented, true, name);
    assert.equal(f.time.pending(), 0, `${name}: a motion started`);
    assert.deepEqual(bounces(f), out, name);
    assertBounceShape(f.a.el.reply.animations.at(-1)!);
    // a first bounce is replaced by a second rather than left to stack
    if (out.length > 1) assert.equal(f.a.el.reply.animations[0].cancelled, true, name);
    f.time.run(10);
    assert.deepEqual(f.view.writes, [], name);
    assert.equal(f.doc.activeElement, f.a.parts.content, name);
    assert.deepEqual(bounces(f), out, `${name}: bounced again`);
    assert.equal(f.timers(), 0);
  }
});

test("a hold that reaches either end bounces once there and a scroll short of it does not", async () => {
  const down = await setup({ scrollTop: 1590 });
  down.press(); down.time.run(3);
  assert.deepEqual(bounces(down), [], "bounced before the end");
  down.time.run(1);
  assert.equal(down.view.scrollTop, 1600);
  assert.deepEqual(bounces(down), ["0 -7px"]);
  for (let i = 0; i < 10; i++) { down.press({ repeat: true }); down.time.run(1); }
  assert.deepEqual(bounces(down), ["0 -7px"], "a held key's repeats bounced again");
  assertBounceShape(down.a.el.reply.animations[0]);

  const up = await setup({ scrollTop: 10 });
  up.press(); up.release("S"); up.time.elapse(50);
  up.press(); up.time.run(10);
  assert.equal(up.view.scrollTop, 0);
  assert.deepEqual(bounces(up), ["0 7px"]);

  const mid = await setup();
  mid.press(); mid.time.run(20); mid.release("S");
  assert.deepEqual(bounces(mid), []);
  easeOut(mid);
  assert.deepEqual(bounces(mid), [], "an ease that ends in the middle bounced");
});

test("an ease that carries the response to its end stops there and bounces once", async () => {
  // 70px to go: a 400ms hold covers 60 and the ease about 15 more
  const f = await setup({ scrollTop: 1530 });
  f.press(); f.time.run(20);
  assert.ok(f.view.scrollTop < 1600);
  f.release("S");
  assert.deepEqual(bounces(f), []);
  easeOut(f);
  assert.equal(f.view.scrollTop, 1600);
  assert.deepEqual(bounces(f), ["0 -7px"]);
  assertBounceShape(f.a.el.reply.animations[0]);
  assert.equal(f.time.pending(), 0);
});

test("reduced motion gets no bounce and the keys work as before", async () => {
  const edge = await setup({ scrollTop: 1600 }, REDUCED);
  assert.equal(edge.press().defaultPrevented, true);
  assert.deepEqual(bounces(edge), []);
  edge.release("S"); edge.time.elapse(50);
  // the tap still turns the next press into an up
  edge.press(); edge.time.run(2);
  near(edge.view.scrollTop, 1600 - edge.held(40));

  const short = await setup({ scrollHeight: 300, scrollTop: 0 }, REDUCED);
  short.press();
  assert.deepEqual(bounces(short), []);

  const held = await setup({ scrollTop: 1596 }, REDUCED);
  held.press(); held.time.run(10);
  assert.equal(held.view.scrollTop, 1600);
  assert.deepEqual(bounces(held), []);
});

test("reduced motion still speeds up while held but lets go with no ease, as it has no bounce", async () => {
  const f = await setup({ scrollHeight: 20000, scrollTop: 0 }, REDUCED);
  f.press(); f.time.run(60);
  near(f.view.scrollTop, f.held(1200), "it speeds up");
  const top = f.view.scrollTop;
  f.release("S");
  assert.equal(f.time.pending(), 0);
  f.time.run(5);
  assert.equal(f.view.scrollTop, top);
  // control let go does the same
  f.time.elapse(400);
  f.press(); f.time.run(10);
  const again = f.view.scrollTop;
  f.release("Control");
  assert.equal(f.time.pending(), 0);
  f.time.run(5);
  assert.equal(f.view.scrollTop, again);
});

test("modified, composing and already handled keys leave the response and the key alone", async () => {
  for (const over of [{ altKey: true }, { metaKey: true }, { ctrlKey: false }, { shiftKey: true },
                      { isComposing: true }, { defaultPrevented: true }]) {
    const f = await setup();
    const e = f.press(over);
    if (!over.defaultPrevented) assert.equal(e.defaultPrevented, false, JSON.stringify(over));
    assert.equal(f.time.pending(), 0, JSON.stringify(over));
    f.time.run(10);
    assert.deepEqual(f.view.writes, [], JSON.stringify(over));
  }
});

test("another key or a changed modifier during the hold stops it without taking the key", async () => {
  for (const over of [{ key: "a", ctrlKey: false }, { key: "ArrowDown" }, { shiftKey: true },
                      { altKey: true }, { metaKey: true }, { isComposing: true }, { key: "Alt", altKey: true },
                      { key: "Shift", shiftKey: true }]) {
    const f = await setup();
    f.press(); f.time.run(2);
    const e = chord(f.a.parts.content, over);
    f.fire("keydown", e);
    assert.equal(e.defaultPrevented, false, JSON.stringify(over));
    assert.equal(f.time.pending(), 0, JSON.stringify(over));
    f.time.run(5);
    assert.equal(f.view.writes.length, 2, JSON.stringify(over));
  }
  // control's own repeat while it alone is held is not a change
  const f = await setup();
  f.press(); f.fire("keydown", chord(null, { key: "Control", repeat: true }));
  assert.equal(f.time.pending(), 1);
});

// control+s while typing in the card's own composer or its own title scrolls,
// and the caret's field keeps focus
test("the composer being typed in, in either shape, the card's own title, the response and the page itself all take the chord", async () => {
  for (const composer of ["cm", "textarea"]) {
    for (const where of ["content", "ta", "title", "reply", "body"] as const) {
      const f = await setup({ composer });
      const target = where === "body" ? f.doc.body : f.a.parts[where];
      f.doc.activeElement = target;
      assert.equal(f.press({}, target).defaultPrevented, true, `${composer} ${where}`);
      f.time.run(2);
      near(f.view.scrollTop, 1000 + f.held(40), `${composer} ${where}`);
      assert.equal(f.doc.activeElement, target);
    }
  }
});

test("other fields, the sent and answered boxes and other cards keep the chord", async () => {
  const f = await setup();
  const others = {
    otherTitle: f.b.parts.title, pendRow: f.a.parts.pendRow, answeredRow: f.a.parts.answeredRow,
    navigator: f.mdnav, search: f.search, otherComposer: f.b.parts.content,
    otherTextarea: f.b.parts.ta, otherReply: f.b.parts.reply,
  };
  for (const [name, target] of Object.entries(others)) {
    assert.equal(f.press({}, target).defaultPrevented, false, name);
    assert.equal(f.time.pending(), 0, name);
  }
  // a stray chord elsewhere also stops a motion under way
  f.press(); f.time.run(1);
  f.press({ repeat: true }, f.search);
  assert.equal(f.time.pending(), 0);
  f.time.run(10);
  assert.equal(f.view.writes.length, 1);
  assert.deepEqual(f.b.el.replyview.writes, []);
});

test("the motion stops when the card, its render, project, focus, page or overlay changes", async () => {
  const changes: Record<string, (f: Awaited<ReturnType<typeof setup>>) => void> = {
    card: f => { f.state.id = "c2"; },
    render: f => { f.state.el = { ...f.a.el }; },
    project: f => { f.state.project = "p2"; },
    focus: f => { f.doc.activeElement = f.search; },
    hidden: f => { f.doc.visibilityState = "hidden"; },
    detached: f => { f.a.el.box.isConnected = false; },
    response: f => { f.view.isConnected = false; },
    collapsed: f => { f.view.clientHeight = 0; },
    overlay: f => { f.state.open = false; },
  };
  for (const [name, change] of Object.entries(changes)) {
    const f = await setup();
    f.press(); f.time.run(1);
    change(f);
    f.time.run(10);
    assert.equal(f.view.writes.length, 1, name);
    assert.equal(f.time.pending(), 0, name);
  }
});

test("losing the window or hiding the page stops the motion and forgets the tap", async () => {
  for (const type of ["blur", "document:visibilitychange"]) {
    const f = await setup();
    f.press(); f.time.run(1);
    f.fire(type);
    assert.equal(f.time.pending(), 0, type);
    f.release("S");
    f.time.elapse(50);
    const top = f.view.scrollTop;
    f.press(); f.time.run(1);
    near(f.view.scrollTop, top + f.held(20), type);
  }
});

test("a second press on a different card is its own down, not an up on either", async () => {
  const f = await setup();
  f.press(); f.time.run(1); f.release("S");
  Object.assign(f.state, { id: "c2", el: f.b.el });
  f.doc.activeElement = f.b.parts.content;
  f.time.elapse(100);
  f.press({}, f.b.parts.content); f.time.run(2);
  assert.equal(f.a.el.replyview.writes.length, 1);
  near(f.b.el.replyview.scrollTop, 1000 + f.held(40));
});

// the page's own guard and action table, run as written against the helper
async function page(name: string, extra: (calls: unknown[][]) => ResponsePageKeysGlobals) {
  const text = await readFile(path.join(ROOT, name), "utf8");
  const fn = name === "index.html" ? "boardResponseCard" : "phoneResponseCard";
  const table = name === "index.html" ? "boardShortcutActions" : "phoneShortcutActions";
  const start = text.indexOf(`function ${fn}(){`);
  const at = text.indexOf(`const ${table} = {`, start);
  const end = text.indexOf("\n};", at) + 3;
  assert.ok(start >= 0 && at > start && end > at);
  assert.ok(text.includes("listenResponseScroll();"), `${name} installs the stop listeners`);
  const w = world();
  const open = new Set<string>();
  w.doc.body.classList = { contains: value => open.has(value) };
  w.doc.activeElement = w.a.parts.content;
  const calls: unknown[][] = [];
  const l = await logic({
    document: w.doc, els: { c1: w.a.el, c2: w.b.el }, selectedId: "c1", activeProject: "p1",
    histStep: (id, dir) => calls.push(["history", id, dir]),
    // the card's magic box and the piped response, neither on show unless a test says so
    ...(name === "index.html" ? { MB: { el: null, id: null }, PIPE: { el: null, id: null }, pipeShown: () => false } : {}),
    ...extra(calls),
  });
  vm.runInContext(text.slice(start, end), l.context);
  const actions = vm.runInContext(table, l.context);
  return { ...l, ...w, open, calls, view: w.a.el.replyview, ...keyboard(l, w.doc, actions, w.a.parts.content) };
}

test("desktop panels, menus, the small card and a picture keep the chord and stop a motion", async () => {
  const f = await page("index.html", calls => ({
    FOCUS: true, boardKeysLive: () => true, miniFocused: false, p3Zoom: null,
    nav: dir => calls.push(["nav", dir]),
  }));
  const blockers = {
    setopen: () => f.open.add("setopen"),
    worktree: () => { f.a.el.wtmenu = { classList: { contains: v => v === "open" } }; },
    mini: () => { f.context.miniFocused = true; },
    picture: () => { f.context.p3Zoom = {}; },
    boardKeys: () => { f.context.boardKeysLive = () => false; },
    blank: () => { f.context.FOCUS = false; },
    selection: () => { f.context.selectedId = "c2"; },
  };
  const clear = () => {
    f.open.clear(); f.a.el.wtmenu = null;
    Object.assign(f.context, { miniFocused: false, p3Zoom: null, boardKeysLive: () => true, FOCUS: true, selectedId: "c1" });
  };
  for (const [name, block] of Object.entries(blockers)) {
    block();
    assert.equal(f.press().defaultPrevented, false, name);
    assert.equal(f.time.pending(), 0, name);
    clear();
    f.press(); f.time.run(1);
    const moved = f.view.writes.length;
    block(); f.time.run(5);
    assert.equal(f.view.writes.length, moved, name);
    assert.equal(f.time.pending(), 0, name);
    clear(); f.release("S"); f.time.elapse(1000);
  }
  // a release lands even while the board's keys are held elsewhere: the next
  // frame finds the keys held elsewhere and ends the motion without a step
  f.press(); f.time.run(1);
  f.context.boardKeysLive = () => false;
  f.release("S");
  const writes = f.view.writes.length;
  f.time.run(1);
  assert.equal(f.time.pending(), 0);
  assert.equal(f.view.writes.length, writes);
  clear(); f.time.elapse(1000);
  // history and card steps are untouched, and scrolling still works after them
  assert.equal(f.press({ key: "ArrowUp", shiftKey: true }).defaultPrevented, true);
  f.press({ key: "ArrowLeft", shiftKey: true });
  assert.deepEqual(f.calls, [["history", "c1", 1], ["nav", -1]]);
  const top = f.view.scrollTop;
  f.press(); f.time.run(2); f.release("S");
  near(f.view.scrollTop, top + f.held(40));
  f.time.elapse(100);
  f.press(); f.time.run(3); f.release("S");
  near(f.view.scrollTop, top + f.held(40) - f.held(60));
  easeOut(f);
  assert.equal(f.timers(), 0);
});

test("a phone drawer or a swipe keeps the chord and stops a motion", async () => {
  const f = await page("m.html", calls => ({
    stepCard: dir => calls.push(["step", dir]),
  }));
  for (const cls of ["menuout", "carddrag"]) {
    f.open.add(cls);
    assert.equal(f.press().defaultPrevented, false, cls);
    f.open.clear();
    f.press(); f.time.run(1);
    const moved = f.view.writes.length;
    f.open.add(cls); f.time.run(5); f.open.clear();
    assert.equal(f.view.writes.length, moved, cls);
    f.release("S"); f.time.elapse(1000);
  }
  const top = f.view.scrollTop;
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(100);
  f.press(); f.time.run(2);
  f.release("Control");
  // letting go of control eases the climb off, upward, and the tap is forgotten
  const letGo = f.view.scrollTop;
  near(letGo, top + f.held(20) - f.held(40));
  assert.equal(f.time.pending(), 1);
  easeOut(f);
  assert.ok(f.view.scrollTop < letGo);
  f.press({ key: "ArrowDown", shiftKey: true });
  f.press({ key: "ArrowRight", shiftKey: true });
  assert.deepEqual(f.calls, [["history", "c1", -1], ["step", 1]]);
});

// a held control+shift+left or right hops card after card at the key's own repeat, typing or not, and
// each repeat is cancelled so the browser does nothing under it; a held plain arrow moves one card
for (const name of ["index.html", "m.html"]) {
  test(`${name} a held control+shift+arrow keeps hopping, and a held plain arrow moves one card`, async () => {
    const f = await page(name, calls => ({
      FOCUS: true, boardKeysLive: () => true, miniFocused: false, p3Zoom: null,
      nav: dir => calls.push(["hop", dir]),
      stepCard: dir => calls.push(["hop", dir]),
    }));
    for (const [where, target] of [["typing", f.a.parts.content], ["the page", f.doc.body]] as const) {
      for (const [key, dir] of [["ArrowRight", 1], ["ArrowLeft", -1]] as const) {
        f.calls.length = 0;
        for (const repeat of [false, true, true, true, true]) {
          const e = f.press({ key, shiftKey: true, repeat }, target);
          assert.equal(e.defaultPrevented, true, `${where} ${key} repeat=${repeat} was not cancelled`);
        }
        assert.deepEqual(f.calls, Array(5).fill(["hop", dir]), `${where}: a held control+shift+${key} stopped hopping`);
      }
    }
    f.calls.length = 0;
    for (const repeat of [false, true, true, true]) {
      const e = f.press({ key: "ArrowRight", ctrlKey: false, repeat }, f.doc.body);
      assert.equal(e.defaultPrevented, true, `plain ArrowRight repeat=${repeat} was not cancelled`);
    }
    assert.deepEqual(f.calls, [["hop", 1]], "a held plain arrow moved more than one card");
  });
}

// control+n and control+l through each page's own action table: no command of
// the page, typing or not, so macOS and the browser keep them, and no plain
// letter or control+s moves the selected card at all
for (const name of ["index.html", "m.html"]) {
  test(`${name} control+n and control+l are left alone, and no plain letter or control+s moves the card`, async () => {
    const f = await page(name, calls => ({
      FOCUS: true, boardKeysLive: () => true, miniFocused: false, p3Zoom: null,
      lastState: { boxes: [{ id: "c1", bucket: "meta" }] },
      setCardDestination: (id, where) => calls.push(["destination", id, where]),
    }));
    const targets = { composer: f.a.parts.content, textarea: f.a.parts.ta, title: f.a.parts.title,
                      reply: f.a.parts.reply, page: f.doc.body };
    for (const [where, target] of Object.entries(targets)) {
      for (const key of ["n", "N", "l", "L"]) {
        assert.equal(f.press({ key }, target).defaultPrevented, false, `${where} control+${key}`);
      }
    }
    assert.deepEqual(f.calls, [], "a destination key moved the card");
    for (const key of ["n", "N", "s", "S", "l", "L"]) f.press({ key, ctrlKey: false }, f.doc.body);
    assert.deepEqual(f.calls, [], "a plain letter moved the card");
    f.press({}, f.doc.body); f.release("S");
    f.press({}, f.a.parts.content); f.release("S");
    assert.deepEqual(f.calls, [], "control+s moved the card");
    for (const over of [{ shiftKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) {
      f.press({ key: "n", ...over }, f.doc.body);
      f.press({ key: "l", ...over }, f.doc.body);
    }
    assert.deepEqual(f.calls, []);
  });
}

// ---- the section keys through each page's own action table -----------------------
// control+shift+[, ] and \ move the selected card while typing in its composer
// and while typing nothing; [, ] and \ alone only while typing nothing. the
// move itself (the chip's own request, and nothing where it is faded) is
// sun-section-chips' to prove; here it is who is asked, for what, and when
const SECTIONS = [
  { code: "BracketLeft", key: "[", shifted: "{", section: "doing" },
  { code: "BracketRight", key: "]", shifted: "}", section: "docked" },
  { code: "Backslash", key: "\\", shifted: "|", section: "deferred" },
];
const sectionChord = ({ code, shifted }: { code: string; shifted: string }, over = {}) => ({ key: shifted, code, ctrlKey: true, shiftKey: true, ...over });
const sectionAlone = ({ code, key }: { code: string; key: string }, over = {}) => ({ key, code, ctrlKey: false, ...over });

// hops records the shared hop to the next doing card (selectNextCard)
async function sectionPage(name: string) {
  const moves: ResponsePageKeysMove[] = [], requests: [string, string | undefined][] = [], hops: string[] = [];
  const f = await page(name, calls => ({
    FOCUS: true, boardKeysLive: () => true, miniFocused: false, p3Zoom: null,
    lastState: { boxes: [{ id: "c1", bucket: "meta" }, { id: "c2", bucket: "meta" }] },
    setCardDestination: (id, where) => calls.push(["destination", id, where]),
    sectionKeyMove: (id, section, el, close) => { moves.push({ id, section, el, close }); return true; },
    nav: dir => calls.push(["nav", dir]),
    stepCard: dir => calls.push(["step", dir]),
    closeCard: id => calls.push(["closeCard", id]),
    selectNextCard: id => hops.push(id),
    poll() {},
    fetch: (url, init) => { requests.push([url, init && init.method]); return Promise.resolve({}); },
  }));
  // the cross's close marks the card it closes at once (closeCardNow in card-logic.js)
  for (const card of [f.a, f.b]) card.el.box.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  return { ...f, moves, requests, hops };
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
// the cross faded, the way the page paints a card already done
const fadedCross: () => { getAttribute(name: string): string | null } = () => ({ getAttribute: name => (name === "aria-disabled" ? "true" : null) });

for (const name of ["index.html", "m.html"]) {
  test(`${name} control+shift with [, ] and \\ moves the selected card from its composer, its title, the response and the page`, async () => {
    const f = await sectionPage(name);
    const from = { composer: f.a.parts.content, textarea: f.a.parts.ta, title: f.a.parts.title,
                   reply: f.a.parts.reply, page: f.doc.body };
    for (const [where, target] of Object.entries(from)) {
      for (const keys of SECTIONS) {
        const before = f.moves.length;
        // the editor has already cancelled the chord on its way when it came from the composer
        const cancelled = where === "composer" ? { defaultPrevented: true } : {};
        const e = f.press(sectionChord(keys, cancelled), target);
        assert.equal(e.defaultPrevented, true, `${where} ${keys.code}`);
        assert.equal(f.moves.length, before + 1, `${where} ${keys.code} moved nothing`);
        const move = f.moves.at(-1)!;
        assert.deepEqual([move.id, move.section], ["c1", keys.section], `${where} ${keys.code}`);
        assert.equal(move.el, f.a.el, "the move was not handed the selected card's own chips");
      }
    }
    assert.deepEqual(f.calls, [], "a section chord reached another command");
  });

  test(`${name} another card's title, another field and another card's composer keep the section chord`, async () => {
    const f = await sectionPage(name);
    const others = { otherTitle: f.b.parts.title, navigator: f.mdnav, search: f.search,
                     otherComposer: f.b.parts.content, otherTextarea: f.b.parts.ta };
    for (const [where, target] of Object.entries(others)) {
      for (const keys of SECTIONS) {
        assert.equal(f.press(sectionChord(keys), target).defaultPrevented, false, `${where} ${keys.code}`);
      }
    }
    assert.deepEqual(f.moves, []);
  });

  test(`${name} [, ] and \\ alone move no card, typing or not`, async () => {
    const f = await sectionPage(name);
    const typing = { composer: f.a.parts.content, textarea: f.a.parts.ta, title: f.a.parts.title,
                     navigator: f.mdnav, search: f.search };
    for (const [where, target] of Object.entries(typing)) {
      for (const keys of SECTIONS) {
        assert.equal(f.press(sectionAlone(keys), target).defaultPrevented, false, `${where} ${keys.key}`);
      }
    }
    for (const target of [f.doc.body, f.a.parts.reply]) {
      for (const keys of SECTIONS) {
        assert.equal(f.press(sectionAlone(keys), target).defaultPrevented, false, keys.key);
      }
    }
    assert.deepEqual<ResponsePageKeysMove[]>(f.moves, [], "a key alone moved the card");
  });

  test(`${name} held and composing section keys do nothing`, async () => {
    const f = await sectionPage(name);
    for (const over of [{ repeat: true }, { isComposing: true }]) {
      for (const keys of SECTIONS) {
        f.press(sectionChord(keys, over), f.a.parts.content);
        f.press(sectionChord(keys, over), f.doc.body);
        f.press(sectionAlone(keys, over), f.doc.body);
      }
    }
    assert.deepEqual(f.moves, []);
  });

  test(`${name} section keys leave a card that is not a board card alone, and nothing is selected`, async () => {
    const f = await sectionPage(name);
    f.context.lastState = { boxes: [{ id: "c1", bucket: "lane" }] };
    for (const keys of SECTIONS) {
      assert.equal(f.press(sectionChord(keys), f.doc.body).defaultPrevented, false);
      assert.equal(f.press(sectionAlone(keys), f.doc.body).defaultPrevented, false);
    }
    f.context.lastState = { boxes: [{ id: "c1", bucket: "meta" }] };
    f.context.selectedId = null;
    for (const keys of SECTIONS) {
      f.press(sectionChord(keys), f.doc.body);
      f.press(sectionAlone(keys), f.doc.body);
    }
    assert.deepEqual(f.moves, []);
  });

  test(`${name} command+shift+[ and ], control+n, control+l, backspace and delete do nothing on the page`, async () => {
    const f = await sectionPage(name);
    const keys = [
      { key: "{", code: "BracketLeft", ctrlKey: false, metaKey: true, shiftKey: true },
      { key: "}", code: "BracketRight", ctrlKey: false, metaKey: true, shiftKey: true },
      { key: "[", code: "BracketLeft", ctrlKey: false, metaKey: true, shiftKey: true },
      { key: "]", code: "BracketRight", ctrlKey: true, metaKey: true, shiftKey: true },
      { key: "n", code: "KeyN" }, { key: "l", code: "KeyL" },
      { key: "Backspace", code: "Backspace", ctrlKey: false }, { key: "Delete", code: "Delete", ctrlKey: false },
    ];
    const done = f.a.el.x;
    for (const faded of [false, true]) {
      f.a.el.x = faded ? fadedCross() : done;
      for (const target of [f.doc.body, f.a.parts.reply, f.a.parts.content, f.a.parts.ta, f.a.parts.title]) {
        for (const over of keys) {
          assert.equal(f.press(over, target).defaultPrevented, false, `${over.key} on ${target === f.doc.body ? "the page" : "a field"}`);
        }
      }
    }
    await settle();
    assert.deepEqual(f.calls, [], "a removed key reached a page command");
    assert.deepEqual(f.requests, [], "a removed key closed a card");
    assert.deepEqual(f.hops, []);
    assert.deepEqual(f.moves, []);
  });

  test(`${name} done is the page's own close, and it hops`, async () => {
    const f = await sectionPage(name);
    f.press({ key: "Backspace", code: "Backspace", ctrlKey: true, shiftKey: true }, f.doc.body);
    const [move] = f.moves;
    assert.equal(move.section, "done");
    move.close("c1");
    await settle();
    if (name === "index.html") {
      assert.deepEqual(f.requests.map(([url, method]) => [url.split("&sid=")[0], method]), [["/close?box=c1", "POST"]], "not the cross's close");
      assert.deepEqual(f.hops, ["c1"], "the done key did not hop");
    } else assert.deepEqual(f.calls, [["closeCard", "c1"]], "not the cross's close");
  });
}

test("index.html the large card leaves the section keys to the small card while it holds the keys", async () => {
  const f = await sectionPage("index.html");
  f.context.miniFocused = true;
  for (const keys of SECTIONS) {
    assert.equal(f.press(sectionChord(keys), f.doc.body).defaultPrevented, false);
    assert.equal(f.press(sectionAlone(keys), f.doc.body).defaultPrevented, false);
  }
  assert.deepEqual(f.moves, []);
});

// the small card's capture table, run as written: the keys move the card it
// shows, and are stopped before its composer's editor sees them
test("index.html the small card's section keys move its own card and stop there", async () => {
  const text = await readFile(path.join(ROOT, "index.html"), "utf8");
  const start = text.indexOf("const miniShortcutActions = {");
  const fnAt = text.indexOf("function miniSectionMove(e, section){", start);
  const end = text.indexOf("\n}", fnAt) + 2;
  assert.ok(start >= 0 && fnAt > start && end > fnAt);
  const w = world();
  const moves: ResponsePageKeysMove[] = [], requests: [string, string | undefined][] = [];
  // the small card names its title el.title
  const small = { ...w.a.el, title: w.a.parts.title };
  const l = await logic({
    miniId: "c1", miniEls: { c1: small, c2: w.b.el },
    lastState: { boxes: [{ id: "c1", bucket: "meta" }] },
    miniCreate() {}, miniStep() {}, poll() {},
    sectionKeyMove: (id, section, el, close) => { moves.push({ id, section, el, close }); return true; },
    fetch: (url, init) => { requests.push([url, init && init.method]); return Promise.resolve({}); },
  });
  vm.runInContext(text.slice(start, end), l.context);
  const actions = vm.runInContext("miniShortcutActions", l.context);
  const send = (over: object, target: ResponsePageKeysNode) => {
    const e = chord(target, over);
    e.stopped = false;
    e.stopPropagation = () => { e.stopped = true; };
    l.dispatch(e, actions, "mini");
    return e;
  };
  for (const keys of SECTIONS) {
    for (const target of [w.a.parts.content, w.a.parts.ta, w.a.parts.title, w.doc.body]) {
      const e = send(sectionChord(keys), target);
      assert.ok(e.defaultPrevented && e.stopped, `${keys.code} chord was not taken from the small card`);
    }
    // alone, never: the key is typing
    for (const target of [w.a.parts.content, w.a.parts.title, w.doc.body]) {
      const e = send(sectionAlone(keys), target);
      assert.ok(!e.defaultPrevented && !e.stopped, `${keys.key} alone was taken`);
    }
    // another field, and another card's title, keep the chord
    assert.equal(send(sectionChord(keys), w.search).defaultPrevented, false);
    assert.equal(send(sectionChord(keys), w.b.parts.title).defaultPrevented, false);
  }
  assert.equal(moves.length, 12);
  for (const move of moves) assert.equal(move.el, small);
  assert.deepEqual(moves.map(m => m.section), ["doing", "docked", "deferred"].flatMap(s => Array(4).fill(s)));
  moves[0].close("c1");
  assert.deepEqual(requests.map(([url, method]) => [url.split("&sid=")[0], method]), [["/close?box=c1", "POST"]], "not the small cross's close");
});

// The PWA drawer hands the same motion a section scroller, while the closed
// drawer keeps the card route. Run the actual phone action tables and guards.
async function drawerKeys() {
  const f = await page("m.html", () => ({}));
  const text = await readFile(path.join(ROOT, "m.html"), "utf8");
  const panes = Object.fromEntries(["todo", "docked", "deferred", "done"].map(view => [view,
    Object.assign(node(f.doc.body), { ownerDocument: f.doc, clientHeight: 300,
      scrollHeight: 1500, scrollTop: 600, children: [node(f.doc.body)] })]));
  const state = { view: "todo" };
  f.doc.querySelector = selector => panes[/data-view="([^"]+)"/.exec(selector)?.[1] as string] || null;
  f.doc.activeElement = f.doc.body;
  // the drawer's face (boxface when it is out for the magic box) and the box
  const face = new Set<string>(), PB: { id: string | null; view: { body: ResponsePageKeysScroller | null } } = { id: null, view: { body: null } };
  Object.assign(f.context, { homeOpen: false, curView: () => state.view,
    drawerOpen: () => f.open.has("listout"), tickets: { classList: { contains: v => face.has(v) } satisfies Pick<DOMTokenList, "contains"> }, PB });
  vm.runInContext(text.slice(text.indexOf("function drawerPane(){"), text.indexOf("// Tab walks the menu")), f.context);
  const menu = vm.runInContext("menuShortcutActions", f.context);
  const card = vm.runInContext("phoneShortcutActions", f.context);
  const press = (over = {}, target = f.doc.activeElement) => {
    const e = chord(target, over);
    f.fire("keydown", e);
    f.dispatch(e, f.open.has("menuout") ? menu : card);
    return e;
  };
  const openDrawer = () => { f.open.add("listout"); f.open.add("menuout"); };
  openDrawer();
  return { ...f, panes, state, press, openDrawer, face, PB };
}

test("PWA Ctrl+S scrolls only the open ticket section, from the existing speed, and eases off on release", async () => {
  const f = await drawerKeys();
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(5);
  near(f.panes.todo.scrollTop, 600 + f.held(100));
  near(f.panes.deferred.scrollTop, 600);
  near(f.view.scrollTop, 1000, "card behind the list");
  const letGo = f.panes.todo.scrollTop;
  f.release("S");
  easeOut(f);
  assertEased(f.panes.todo.scrollTop - letGo, f.speed(100), "the list");
  near(f.panes.deferred.scrollTop, 600);
  near(f.view.scrollTop, 1000, "card behind the list");
});

test("PWA drawer double S reverses within 300ms and held repeats never reverse or restart it", async () => {
  for (const elapsed of [299, 300]) {
    const f = await drawerKeys();
    f.press(); f.time.run(1); f.release("S");
    f.time.elapse(elapsed - 20);
    f.press(); f.time.run(1);
    const direction = elapsed < 300 ? -1 : 1;
    const tap = 600 + f.held(20);
    near(f.panes.todo.scrollTop, tap + f.held(20) * direction);
    f.press({ repeat: true }); f.time.run(2);
    near(f.panes.todo.scrollTop, tap + f.held(60) * direction);
    f.release("Control");
    const letGo = f.panes.todo.scrollTop;
    easeOut(f);
    assert.ok((f.panes.todo.scrollTop - letGo) * direction > 0, "it did not ease on in its own direction");
    const stopped = f.panes.todo.scrollTop;
    f.press(); f.time.run(1);
    near(f.panes.todo.scrollTop, stopped + f.held(20), "new Control hold goes down");
  }
});

test("PWA drawer accepts Ctrl+S from its buttons, leaves typing alone, and settings never scroll", async () => {
  const f = await drawerKeys();
  const button = node(f.doc.body);
  f.doc.activeElement = button;
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(1); f.release("Control");
  near(f.panes.todo.scrollTop, 600 + f.held(20));
  f.doc.activeElement = f.a.parts.content;
  assert.equal(f.press().defaultPrevented, false);
  f.open.delete("listout");
  f.doc.activeElement = button;
  assert.equal(f.press().defaultPrevented, false);
  // the ease still under way finds the list gone and ends without a step
  f.time.run(5);
  near(f.panes.todo.scrollTop, 600 + f.held(20));
  near(f.view.scrollTop, 1000);
  assert.equal(f.time.pending(), 0);
});

test("PWA drawer motion stops when its section, project, focus, visibility or drawer changes", async () => {
  for (const [name, leave] of Object.entries({
    section: f => { f.state.view = "done"; },
    project: f => { f.context.activeProject = "p2"; },
    focus: f => { f.doc.activeElement = node(f.doc.body); },
    hidden: f => { f.doc.visibilityState = "hidden"; },
    detached: f => { f.panes.todo.isConnected = false; },
    close: f => f.open.clear(),
    drag: f => f.open.add("menudrag"),
    home: f => { f.context.homeOpen = true; },
  } satisfies Record<string, (f: Awaited<ReturnType<typeof drawerKeys>>) => unknown>)) {
    const f = await drawerKeys();
    f.press(); f.time.run(1);
    leave(f); f.time.run(5);
    near(f.panes.todo.scrollTop, 600 + f.held(20), name);
    near(f.panes.done.scrollTop, 600, name);
    near(f.view.scrollTop, 1000, name);
    assert.equal(f.time.pending(), 0, name);
  }
});

test("closing the PWA drawer returns Ctrl+S and double S to the response without carrying the list's tap", async () => {
  const f = await drawerKeys();
  f.press(); f.time.run(1); f.release("S");
  f.open.clear();
  f.press(); f.time.run(1); f.release("S");
  near(f.panes.todo.scrollTop, 600 + f.held(20));
  near(f.view.scrollTop, 1000 + f.held(20));
  f.press(); f.time.run(2); f.release("Control");
  near(f.view.scrollTop, 1000 + f.held(20) - f.held(40));
  near(f.panes.todo.scrollTop, 600 + f.held(20));
});

test("a short PWA ticket list keeps the shared edge feedback and leaves the card still", async () => {
  const f = await drawerKeys();
  Object.assign(f.panes.todo, { scrollHeight: 100, scrollTop: 0 });
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(4);
  near(f.panes.todo.scrollTop, 0);
  near(f.view.scrollTop, 1000);
  assert.equal(f.panes.todo.children[0].animations.length, 1);
  assert.equal(f.time.pending(), 0);
});

// the words in a magic box: its body is the scroller and its parts are what
// bounces. Both pages hand it to the same motion as a stand-in for a card.
function boxBody(doc: ResponsePageKeysDoc, { clientHeight = 300, scrollHeight = 1500, scrollTop = 200 } = {}) {
  const body = Object.assign(node(doc.body), { ownerDocument: doc, clientHeight, scrollHeight, writes: [] as number[] }) as ResponsePageKeysScroller;
  let top = scrollTop;
  Object.defineProperty(body, "scrollTop", { get: () => top, set: v => { top = v; body.writes.push(v); } });
  body.children = [node(body)];
  return body;
}

test("PWA drawer out for the magic box scrolls the box's words, not the list or the card", async () => {
  const f = await drawerKeys();
  f.face.add("boxface");
  f.PB.id = "c1";
  const words = f.PB.view.body = boxBody(f.doc);
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(5);
  near(words.scrollTop, 200 + f.held(100));
  const letGo = words.scrollTop;
  f.release("S");
  easeOut(f);
  assertEased(words.scrollTop - letGo, f.speed(100), "the box");
  near(f.panes.todo.scrollTop, 600, "the list");
  near(f.view.scrollTop, 1000, "card behind the drawer");
  // a tap then a hold goes up
  f.time.elapse(100);
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(100);
  const down = words.scrollTop;
  f.press(); f.time.run(2);
  assert.ok(words.scrollTop < down, "the double tap did not go up");
});

test("PWA drawer motion on the box stops when the drawer takes the list's face or the box goes", async () => {
  for (const [name, leave] of Object.entries({
    list: f => f.face.delete("boxface"),
    gone: f => { f.PB.id = null; },
    close: f => f.open.clear(),
  } satisfies Record<string, (f: Awaited<ReturnType<typeof drawerKeys>>) => unknown>)) {
    const f = await drawerKeys();
    f.face.add("boxface");
    f.PB.id = "c1";
    const words = f.PB.view.body = boxBody(f.doc);
    f.press(); f.time.run(1);
    leave(f); f.time.run(5);
    near(words.scrollTop, 200 + f.held(20), name);
    assert.equal(f.time.pending(), 0, name);
  }
});

test("PWA drawer box with nothing to scroll bounces its content and leaves the card still", async () => {
  const f = await drawerKeys();
  f.face.add("boxface");
  f.PB.id = "c1";
  const picture = f.PB.view.body = boxBody(f.doc, { scrollHeight: 300, scrollTop: 0 });
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(3);
  assert.deepEqual(picture.writes, []);
  assert.equal(picture.children[0].animations.length, 1);
  near(f.view.scrollTop, 1000);
  assert.equal(f.time.pending(), 0);
});

// the desktop board: the magic box is held once clicked into, and then it, not
// the card's answer, takes the chord
async function boxPage() {
  const box: ResponsePageKeysBox = { classList: new Set(["on", "held"]), isConnected: true };
  box.classList.contains = v => box.classList.has(v);
  const MB: ResponsePageKeysMagicBox = { el: box, id: "c1", body: null, view: { pageScroller: () => null } };
  const f = await page("index.html", calls => ({
    FOCUS: true, boardKeysLive: () => true, miniFocused: false, p3Zoom: null,
    nav: dir => calls.push(["nav", dir]), MB,
  }));
  MB.body = boxBody(f.doc);
  // a click into the box leaves the page itself focused, not the card's composer
  f.doc.activeElement = f.doc.body;
  return { ...f, MB, box, words: MB.body!, press: (over = {}, at = f.doc.body) => f.press(over, at) };
}

test("desktop control+s scrolls the held magic box, and gives the answer back when it is not held", async () => {
  const f = await boxPage();
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(5);
  near(f.words.scrollTop, 200 + f.held(100));
  near(f.view.scrollTop, 1000, "the card's answer");
  const letGo = f.words.scrollTop;
  f.release("S");
  easeOut(f);
  assertEased(f.words.scrollTop - letGo, f.speed(100), "the box");
  near(f.view.scrollTop, 1000, "the card's answer");
  // a click on the card takes the held look off the box
  f.box.classList.delete("held");
  f.time.elapse(1000);
  const still = f.words.writes.length;
  f.press(); f.time.run(2); f.release("S");
  near(f.view.scrollTop, 1000 + f.held(40), "the answer again");
  assert.equal(f.words.writes.length, still, "the box moved with the card's chord");
});

test("desktop double s on the held magic box goes up, and a click on the card ends the motion", async () => {
  const f = await boxPage();
  f.press(); f.time.run(1); f.release("S");
  f.time.elapse(100);
  const tap = f.words.scrollTop;
  f.press(); f.time.run(2);
  near(f.words.scrollTop, tap - f.held(40));
  f.box.classList.delete("held");
  const at = f.words.scrollTop;
  f.time.run(5);
  near(f.words.scrollTop, at, "it carried on after the box lost the hold");
  assert.equal(f.time.pending(), 0);
  near(f.view.scrollTop, 1000);
});

test("desktop magic box keeps the board's guards, and a box with nothing to scroll bounces", async () => {
  const f = await boxPage();
  f.open.add("setopen");
  assert.equal(f.press().defaultPrevented, false);
  assert.equal(f.time.pending(), 0);
  f.open.clear();
  f.MB.id = null;
  assert.equal(f.press().defaultPrevented, false, "a box that is not loaded");
  f.MB.id = "c1";
  const picture = f.MB.body = boxBody(f.doc, { scrollHeight: 300, scrollTop: 0 });
  f.MB.scroller = null;
  assert.equal(f.press().defaultPrevented, true);
  f.time.run(3);
  assert.deepEqual(picture.writes, []);
  assert.equal(picture.children[0].animations.length, 1);
  near(f.view.scrollTop, 1000);
});
