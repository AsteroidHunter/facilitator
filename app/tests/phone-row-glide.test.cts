// Two motions of the phone's card list, checked without a browser or layout engine. The rows'
// slide to a new order (glideFrom, card-logic.js, which paneGlide and glideRows call) reads every
// row's new place before it starts any slide, so a page lays the list out once and not once for
// each row that moves, and it slides each row with an animation of its translate over 220ms. The
// list's close after Enter (listSpring, m.html) lands in LIST_QUICK_MS while every other run keeps
// the reference's stiffness. The real functions run over stand-ins; no pixel is painted.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const LOGIC = readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");
function between(source: string, start: string, end: string) {
  const at = source.indexOf(start), to = source.indexOf(end, at + start.length);
  assert.ok(at >= 0 && to > at, `missing source between ${start} and ${end}`);
  return source.slice(at, to);
}

type Step = string;
interface Row { dataset: { id: string }; style: Record<string, string>; log: Step[]; getBoundingClientRect(): { top: number }; animate(frames: unknown[], timing: Record<string, unknown>): { playState: string }; }
function glideFixture(reduced = false) {
  const log: Step[] = [];
  const row = (id: string, top: number): Row => ({
    dataset: { id }, style: {}, log,
    getBoundingClientRect() { log.push("read " + id); return { top }; },
    animate(frames, timing) { log.push("animate " + id + " " + JSON.stringify(frames) + " " + JSON.stringify(timing)); return { playState: "running" }; },
  });
  const ctx: Record<string, unknown> = { WeakMap, Math, window: { matchMedia: () => ({ matches: reduced }) }, matchMedia: () => ({ matches: reduced }) };
  vm.createContext(ctx);
  vm.runInContext(between(LOGIC, "const rowGlides = ", "// the pin drawn in the paper left of a row"), ctx);
  return { row, log, glide: (rows: Row[], was: Record<string, number>) => vm.runInContext("glideFrom", ctx)(rows, was) as void };
}

test("every row's place is read before any row's slide starts, and each slide is a 220ms animation of translate", () => {
  const f = glideFixture();
  // a card sent from the top sinks: rows 1..60 each rise by one row, the sent row falls to the end
  const rows: Row[] = [], was: Record<string, number> = {};
  for (let i = 0; i < 61; i++) { rows.push(f.row("c" + i, i === 60 ? 60 * 57 : (i) * 57)); was["c" + i] = i === 60 ? 0 : (i + 1) * 57; }
  rows.push(f.row("still", 9999)); was.still = 9999;       // a row that stays is not slid
  f.glide(rows, was);
  const firstSlide = f.log.findIndex(s => s.startsWith("animate"));
  assert.equal(f.log.filter(s => s.startsWith("read")).length, 62, "each row is read once");
  assert.ok(f.log.slice(firstSlide).every(s => s.startsWith("animate")), "no place is read after a slide has started");
  assert.equal(f.log.filter(s => s.startsWith("animate")).length, 61, "the 61 rows that moved slide");
  const one = f.log.find(s => s.startsWith("animate c60"))!;
  assert.match(one, /\[\{"translate":"0 -?[\d.]+px"\},\{"translate":"0 0"\}\]/);
  assert.match(one, /"duration":220,"easing":"cubic-bezier\(0\.25, 1, 0\.5, 1\)"/);
  const writes = rows.filter(r => Object.keys(r.style).length);
  assert.equal(writes.length, 0, "no row's style is written, so nothing forces a layout in between");
});

test("a row that moved under 2px, a row with no earlier place, and reduced motion are left alone", () => {
  const f = glideFixture();
  f.glide([f.row("a", 101), f.row("b", 300)], { a: 100 });
  assert.equal(f.log.filter(s => s.startsWith("animate")).length, 0);
  const calm = glideFixture(true);
  calm.glide([calm.row("a", 200)], { a: 100 });
  assert.deepEqual(calm.log, []);
});

test("a row still sliding is not started again", () => {
  const f = glideFixture();
  const r = f.row("a", 200);
  f.glide([r], { a: 100 });
  f.glide([r], { a: 50 });
  assert.equal(f.log.filter(s => s.startsWith("animate")).length, 1);
});

test("the list's close after Enter lands in LIST_QUICK_MS; every other run keeps the reference's spring", () => {
  const ctx: Record<string, unknown> = { Math, Number, performance: { now: () => 0 } };
  vm.createContext(ctx);
  vm.runInContext(between(HTML, "const LIST_SPRING", "const LIST_EASED"), ctx);
  vm.runInContext(between(HTML, "function listSpring(", "// stop the list's keyframes"), ctx);
  const quickMs = vm.runInContext("LIST_QUICK_MS", ctx) as number;
  const run = (px: number, quick?: boolean) => vm.runInContext(`listSpring(0, 1, 0, ${px}, ${quick})`, ctx) as { ms: number; ease: string };
  for (const px of [300, 464, 700]) {
    const slow = run(px), fast = run(px, true);
    assert.ok(fast.ms <= quickMs && fast.ms > quickMs * 0.8, `${px}px: quick run lands in ${fast.ms}ms, wanted about ${quickMs}`);
    assert.ok(slow.ms > 500, `${px}px: the ordinary run is still the slow spring (${slow.ms}ms)`);
    assert.match(fast.ease, /^linear\(/, "the same kind of curve, a spring played as linear points");
  }
  assert.equal(quickMs, 240, "the card's own swipe, .24s");
  assert.ok(HTML.includes("transition:--card-swipe-x .24s cubic-bezier(.22,.72,.2,1)"), "m.html still has the .24s card swipe it is matched to");
});

test("only Enter's close asks for the quick spring", () => {
  const enter = between(HTML, "enter(e){", "function closeAfterEnter");
  assert.equal((enter.match(/closeAfterEnter\(\)/g) || []).length, 2, "both of Enter's closes");
  assert.ok(!/closeDrawer\(\)/.test(enter), "none of them closes the plain way");
  assert.ok(/listSpring\(from, v, speed, Math\.max\(listDrop \|\| 0, innerWidth \|\| 0\), listQuick\)/.test(HTML), "planList passes the flag");
  assert.ok(/listSpring\(0, 1, 0, Math\.max\(Math\.abs\(drop - was\), up\)\)/.test(HTML), "the refit is not given the flag");
  assert.ok(/function closeAfterEnter\(\)\{\s*listQuick = true;\s*try \{ closeDrawer\(\); \} finally \{ listQuick = false; \}/.test(HTML));
});
