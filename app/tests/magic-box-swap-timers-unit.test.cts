// A page in the board's magic box fades through as the box moves (magicSwapStart): the
// frame takes its new size once the page that was showing is unseen (magicSwapRun),
// waiting on a timer, and within one frame of the time on the next frame instead. A
// browser counts its timers and its frames apart, each from one, so a frame's number is
// also some timer's. The swap kept the frame's number where it keeps its timer's and let
// it go with clearTimeout as the box landed or turned round, which let go of whichever
// timer had that number: put back by Escape, the box landed and the timer that takes the
// stage down off the top bar after it (magicSmall, body.mbup) went with it now and then,
// so the stage stayed over the bar and the caret of the typing box was never drawn again
// until the box was next expanded (20261208). The swap now keeps a frame apart and lets it
// go as a frame. magicSwapRun, magicSwapStop and magicSwapOff run out of index.html with
// a timer clock and a frame clock of their own, each counting from one.
// No browser, no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function fnSource(signature: string) {
  const start = HTML.indexOf(signature);
  assert.ok(start >= 0, "function not found: " + signature);
  let depth = 0, i = HTML.indexOf("{", start);
  for (; i < HTML.length; i++) {
    if (HTML[i] === "{") depth++;
    else if (HTML[i] === "}" && --depth === 0) return HTML.slice(start, i + 1);
  }
  throw new Error("unbalanced braces after " + signature);
}

interface Swap { move: { currentTime: number; playState: string }; land: { w: string; h: string }; word: boolean; swapped: boolean;
  said: boolean; landed: boolean; shown: boolean; timer: number; frame?: number; never: number; fades: { cancel: () => void }[] }
interface Board {
  MB: { swap: Swap | null; body: { style: Record<string, string> } };
  magicSwapRun: (sw: Swap, at?: number) => void;
  magicSwapStop: () => void;
  magicSwapOff: () => void;
  timers: Map<number, () => void>;
  frames: Map<number, () => void>;
  setTimeout: (fn: () => void, ms?: number) => number;
}

// the three functions on a page of their own: its timers and its frames each counted from one, as a
// browser counts them, and each let go only by its own call
function board(): Board {
  const timers = new Map<number, () => void>(), frames = new Map<number, () => void>();
  let timerCount = 0, frameCount = 0;
  const ctx = {
    MB: { swap: null, body: { style: {} as Record<string, string> } },
    timers, frames,
    setTimeout: (fn: () => void) => { timers.set(++timerCount, fn); return timerCount; },
    clearTimeout: (id: number) => { timers.delete(id); },
    requestAnimationFrame: (fn: () => void) => { frames.set(++frameCount, fn); return frameCount; },
    cancelAnimationFrame: (id: number) => { frames.delete(id); },
    getComputedStyle: () => ({ opacity: "1" }),
    magicSwapShow: () => {},
  } as Record<string, unknown>;
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext([fnSource("function magicSwapRun("), fnSource("function magicSwapStop("), fnSource("function magicSwapOff(")].join("\n") +
    "\nthis.magicSwapRun = magicSwapRun; this.magicSwapStop = magicSwapStop; this.magicSwapOff = magicSwapOff;", ctx);
  return ctx as unknown as Board;
}
// a page's swap on a move 100 ms along, its frame due at 110 ms: within one frame of its time
function swap(): Swap {
  return { move: { currentTime: 100, playState: "running" }, land: { w: "600px", h: "400px" }, word: true, swapped: false,
    said: false, landed: false, shown: false, timer: 0, never: 0, fades: [] };
}

test("the swap's frame, let go as the box lands, takes no timer with it", () => {
  const b = board();
  // the timer that takes the stage down off the bar 300 ms after Escape: the page's first
  const down = b.setTimeout(() => {}, 300);
  const sw = b.MB.swap = swap();
  b.magicSwapRun(sw, 110);
  assert.equal(b.frames.size, 1, "the swap waits on the next frame");
  assert.equal(sw.swapped, false);
  b.magicSwapOff();
  assert.ok(b.timers.has(down), "the stage's timer is still to run once the box has landed");
  assert.equal(b.frames.size, 0, "the swap's frame is let go with it");
});

test("the swap's frame, let go as the box turns round, takes no timer with it", () => {
  const b = board();
  const down = b.setTimeout(() => {}, 300);
  const sw = b.MB.swap = swap();
  b.magicSwapRun(sw, 110);
  b.magicSwapStop();
  assert.ok(b.timers.has(down), "the stage's timer is still to run as the box goes the other way");
  assert.equal(b.frames.size, 0, "the swap's frame is let go with it");
  assert.equal(b.MB.swap, null);
});

test("a swap further off waits on a timer, which is let go as a timer", () => {
  const b = board();
  const sw = b.MB.swap = swap();
  b.magicSwapRun(sw, 160);
  assert.equal(b.timers.size, 1, "60 ms off, the swap waits on a timer");
  assert.equal(b.frames.size, 0);
  b.magicSwapOff();
  assert.equal(b.timers.size, 0, "the swap's timer is let go");
});

test("the swap's frame, when it comes, lays the frame out at its landing size", () => {
  const b = board();
  const sw = b.MB.swap = swap();
  b.magicSwapRun(sw, 110);
  sw.move.currentTime = 110;
  const [run] = b.frames.values();
  run();
  assert.equal(sw.swapped, true);
  assert.equal(b.MB.body.style.width, "600px");
  assert.equal(b.MB.body.style.height, "400px");
  assert.equal(b.MB.body.style.opacity, "0");
});
