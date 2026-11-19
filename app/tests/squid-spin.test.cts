// The squid in the Settings button turning once as the board first opens, on the Mac
// and on the phone: squidSpin (card-logic.js) starts the turn once a page load, the
// motion itself ("Catches the light": two turns in 1250 ms, quick at first and then a
// long glide, the squid lifting a little at mid-turn and dimming as it turns side-on) is
// squidAt in the same file, and each page calls squidSpin as its startup curtain goes
// (the phone's also in a browser tab with no curtain, as the board is first drawn). Run
// in a vm with a few fake elements; the real page's turn, its frames and the press that
// opens Settings mid-turn were looked at in a browser by hand.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js");
const TOKENS = read("card-tokens.css");
const BOARD = read("index.html");
const PHONE = read("m.html");

interface Frame { offset: number; transform: string; filter: string }

// the squid's box, the document that holds it, the page's reduced-motion setting and what the
// page was told to play
function harness(opts: { reduced?: boolean; hidden?: boolean; squid?: boolean; height?: number; animate?: boolean; noMedia?: boolean } = {}) {
  const played: { frames: Frame[]; options: { duration: number; easing: string }; cancelled: number; listeners: Record<string, (() => void)[]> }[] = [];
  const asked: string[] = [];
  const mark: any = {
    offsetHeight: opts.height === undefined ? 20 : opts.height,
  };
  if (opts.animate !== false) mark.animate = (frames: Frame[], options: { duration: number; easing: string }) => {
    const run = { frames, options, cancelled: 0, listeners: {} as Record<string, (() => void)[]> };
    played.push(run);
    return {
      addEventListener: (type: string, fn: () => void) => { (run.listeners[type] ||= []).push(fn); },
      cancel: () => { run.cancelled++; for (const fn of [...(run.listeners.cancel || [])]) fn(); },
    };
  };
  const docListeners: Record<string, (() => void)[]> = {};
  const document: any = {
    visibilityState: opts.hidden ? "hidden" : "visible",
    querySelector: (sel: string) => { asked.push(sel); return opts.squid === false ? null : mark; },
    addEventListener: (type: string, fn: () => void) => { (docListeners[type] ||= []).push(fn); },
  };
  const calm = { matches: !!opts.reduced, listeners: [] as (() => void)[],
    addEventListener(type: string, fn: () => void) { if (type === "change") calm.listeners.push(fn); },
    removeEventListener(type: string, fn: () => void) { if (type === "change") calm.listeners = calm.listeners.filter(f => f !== fn); } };
  const queries: string[] = [];
  const globals: Record<string, unknown> = { console, document };
  if (!opts.noMedia) globals.matchMedia = (q: string) => { queries.push(q); return calm; };
  const context = vm.createContext(globals);
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const squidSpin: () => void = vm.runInContext("squidSpin", context);
  const frames: (height: number) => Frame[] = vm.runInContext("squidFrames", context);
  const show = () => { document.visibilityState = "visible"; for (const fn of docListeners.visibilitychange || []) fn(); };
  const ask = (reduced: boolean) => { calm.matches = reduced; for (const fn of [...calm.listeners]) fn(); };
  return { squidSpin, frames, played, asked, queries, show, ask, calm, mark };
}

// the independent check on the curve: cubic-bezier(.16, 1, .3, 1) solved by halving
function flick(x: number) {
  const at = (t: number, a: number, b: number) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (at(mid, .16, .3) < x) lo = mid; else hi = mid; }
  return at((lo + hi) / 2, 1, 1);
}
const parse = (f: Frame) => ({
  turn: Number(/rotateY\((-?[\d.]+)deg\)/.exec(f.transform)![1]),
  scale: Number(/scale\(([\d.]+)\)/.exec(f.transform)![1]),
  light: Number(/brightness\(([\d.]+)\)/.exec(f.filter)![1]),
  depth: Number(/perspective\(([\d.]+)px\)/.exec(f.transform)![1]),
});

test("the squid's box is played once, 1250 ms with no easing of its own, its stops running from 0 to 1", () => {
  const h = harness({ height: 30 });
  assert.equal(h.played.length, 0, "it turned before the board asked");
  h.squidSpin();
  assert.deepEqual(h.asked, ["#setbtn .squidmark"], "it turned something other than the Settings button's squid");
  assert.equal(h.played.length, 1);
  assert.equal(h.played[0].options.duration, 1250);
  assert.equal(h.played[0].options.easing, "linear", "the curve is the stops' own, not a second one on top");
  const { frames } = h.played[0];
  assert.equal(frames[0].offset, 0);
  assert.equal(frames[frames.length - 1].offset, 1);
  assert.ok(frames.length >= 200, "too few stops for the light to follow the angle on a fast first turn");
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].offset > frames[i - 1].offset, "the stops do not run forward");
});

test("catches the light: two turns on the quick-flick curve, up to 7 percent larger at mid-turn, dimmest side-on, and it ends as it began", () => {
  const h = harness({ height: 20 });
  const frames = h.frames(20).map(parse);
  const first = frames[0], last = frames[frames.length - 1];
  assert.deepEqual(first, { turn: 0, scale: 1, light: 1, depth: 139 });
  assert.deepEqual(last, { turn: 720, scale: 1, light: 1, depth: 139 }, "it does not end where it began (720 degrees is two full turns)");
  let dimmest = 1, biggest = 1;
  h.frames(20).forEach((f, i) => {
    const t = f.offset, p = frames[i];
    assert.ok(Math.abs(p.turn - 720 * flick(t)) < 1.5, `the angle at ${t} is not the flick curve's`);
    assert.ok(Math.abs(p.scale - (1 + 0.07 * Math.sin(Math.PI * t))) < 1e-4, `the size at ${t} is not 1 + 0.07 sin(pi t)`);
    assert.ok(Math.abs(p.light - (0.68 + 0.32 * Math.abs(Math.cos(p.turn * Math.PI / 180)))) < 2e-4, `the light at ${t} does not follow the angle`);
    dimmest = Math.min(dimmest, p.light);
    biggest = Math.max(biggest, p.scale);
  });
  assert.ok(dimmest < 0.69 && dimmest >= 0.68, "it never dims to about 0.68 as it turns side-on: " + dimmest);
  assert.ok(biggest > 1.069 && biggest <= 1.07, "it never lifts to about 1.07 at mid-turn: " + biggest);
  assert.ok(frames.some(p => p.turn > 90 && p.turn < 360 && p.light >= 0.69), "the light did not come back between the turns");
  assert.equal(frames.filter((p, i) => i > 0 && p.turn < frames[i - 1].turn).length, 0, "it turned back");
});

test("the perspective is 6.95 times the squid's own height, whatever size the page draws it", () => {
  assert.equal(parse(harness().frames(20)[10]).depth, 139);
  assert.equal(parse(harness().frames(29.55)[10]).depth, 205.4);
});

test("it turns once a page load: later calls, the board drawn again and a wake do nothing", () => {
  const h = harness();
  h.squidSpin();
  h.squidSpin();
  h.squidSpin();
  assert.equal(h.played.length, 1, "it turned again in the same page load");
  assert.equal(h.asked.length, 1, "later calls looked for the squid again");
});

test("a person who asks for reduced motion is not shown the turn, now or on a later call", () => {
  const h = harness({ reduced: true });
  h.squidSpin();
  h.squidSpin();
  assert.equal(h.played.length, 0);
  assert.deepEqual(h.queries, ["(prefers-reduced-motion: reduce)"]);
});

test("asking for reduced motion while it turns stops it, and the listener goes when the turn is over", () => {
  const h = harness();
  h.squidSpin();
  assert.equal(h.calm.listeners.length, 1);
  h.ask(true);
  assert.equal(h.played[0].cancelled, 1, "the turn went on");
  assert.equal(h.calm.listeners.length, 0, "the listener stayed after the turn was cancelled");
  const done = harness();
  done.squidSpin();
  for (const fn of done.played[0].listeners.finish) fn();
  assert.equal(done.calm.listeners.length, 0, "the listener stayed after the turn finished");
  const other = harness();
  other.squidSpin();
  other.ask(false);
  assert.equal(other.played[0].cancelled, 0, "a change that is not a request for reduced motion stopped it");
});

test("a page loaded in a tab nobody is looking at turns it when the tab is first shown", () => {
  const h = harness({ hidden: true });
  h.squidSpin();
  assert.equal(h.played.length, 0, "it turned unseen");
  h.show();
  assert.equal(h.played.length, 1, "it never turned once the tab was shown");
  h.squidSpin();
  assert.equal(h.played.length, 1);
  const calm = harness({ hidden: true });
  calm.squidSpin();
  calm.calm.matches = true;
  calm.show();
  assert.equal(calm.played.length, 0, "reduced motion asked for while the tab was hidden was ignored");
});

test("no squid on the page, one with no size, or a browser with no way to animate it, is left alone without a fault", () => {
  for (const opts of [{ squid: false }, { height: 0 }, { animate: false }, { noMedia: true, squid: false }]) {
    const h = harness(opts);
    assert.doesNotThrow(() => h.squidSpin());
    assert.equal(h.played.length, 0);
  }
  const noMedia = harness({ noMedia: true });
  noMedia.squidSpin();
  assert.equal(noMedia.played.length, 1, "a browser that cannot answer for reduced motion was never shown the turn");
});

test("the motion is in card-logic.js alone: neither page nor the shared stylesheet names a motion of its own", () => {
  assert.doesNotMatch(TOKENS, /squid-spin|rotateY/);
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const)
    assert.doesNotMatch(page, /squid-spin|rotateY/, `${name} carries a motion of its own`);
  assert.equal([...LOGIC.matchAll(/mark\.animate\(/g)].length, 1, "the turn is started from more than one place");
});

test("the Mac's page starts the turn as its curtain goes, or at once where there is none, and again for a first run's way out", () => {
  assert.match(BOARD, /if \(curtainDown\)\{ if \(!curtain\) squidSpin\(\); return; \}/);
  assert.match(BOARD, /setTimeout\(\(\) => \{ curtain\.remove\(\); squidSpin\(\); \}, CURTAIN_FADE_MS\);/);
  assert.match(BOARD, /curtain\.classList\.remove\("over"\);\n\s+squidSpin\(\);/);
  assert.equal([...BOARD.matchAll(/\bsquidSpin\(\)/g)].length, 3, "the Mac's page calls it from more places than it should");
});

test("the phone's page starts the turn as its curtain goes, and in a tab as the board is first drawn", () => {
  assert.match(PHONE, /setTimeout\(\(\) => \{ curtain\.remove\(\); squidSpin\(\); \}, LOAD_FADE_MS\);/);
  assert.match(PHONE, /async function startupRendered\(\)\{\n(?:\s+\/\/.*\n)+\s+if \(!curtain \|\| !curtain\.isConnected\) squidSpin\(\);\n\s+if \(startupLifted \|\| startupDrew \|\| !curtain\) return;/);
  assert.equal([...PHONE.matchAll(/\bsquidSpin\(\)/g)].length, 2, "the phone's page calls it from more places than it should");
});

test("both pages load the one card-logic.js", () => {
  for (const page of [BOARD, PHONE]) assert.ok(page.includes('<script src="/card-logic.js"></script>'));
});
