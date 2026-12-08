// The phone page's catch (catchEntries in card-report.js), run in a bare vm with the real
// reporter. A bare "Script error." on the phone is never the page's own code: Mobile Safari
// tells the page's own errors in full, so a bare one is code the page did not load itself,
// put into the page from outside it. The catch names such a throw only inside a listener
// added once the reporter has started, a timer or a frame; a listener added before it, a
// handler set as a property, an observer, a microtask and code running in a world of its own
// stay bare. Here the browser's part is played by hand, as Mobile Safari was measured to play
// it (iPhone simulator, Dec 7): it calls what the page gave it, and on a throw runs the task's
// microtasks first, then tells the error listener in full, with the error itself, when the
// throw went on from the catch in card-report.js, a file of the page's own, and bare when it
// came straight from outside code.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const report = readFileSync(path.join(__dirname, "..", "card-report.js"), "utf8");
const PAGE = "https://fixture.invalid/m";
const REPORT = "https://fixture.invalid/card-report.js";
const OUTSIDE = "https://elsewhere.invalid/added.js";
const HIDDEN = { message: "Script error.", filename: "", lineno: 0, colno: 0, error: null };

function page(name = "phone") {
  const windowEvents: Record<string, ((event: unknown) => void)[]> = {}, beacons: Blob[] = [];
  const timers: ((...args: unknown[]) => unknown)[] = [], frames: ((...args: unknown[]) => unknown)[] = [];
  const context: any = vm.createContext({
    Blob, console, WeakMap, WeakSet, Promise,
    document: { hidden: false, addEventListener: () => {} },
    navigator: { onLine: true, userAgent: "Mozilla/5.0 (iPhone)", maxTouchPoints: 5,
                 sendBeacon: (_url: string, body: Blob) => { beacons.push(body); return true; } },
    location: { href: PAGE + "/" },
    performance: { now: () => 0 }, Date,
    setTimeout: (fn: (...args: unknown[]) => unknown) => { timers.push(fn); return timers.length; },
    setInterval: () => 0, clearTimeout: () => {}, clearInterval: () => {},
    requestAnimationFrame: (fn: (...args: unknown[]) => unknown) => { frames.push(fn); return frames.length; },
    addEventListener: (type: string, fn: (event: unknown) => void) => { (windowEvents[type] ||= []).push(fn); },
  });
  context.window = context;
  // the page's own targets: what the browser calls when an event comes, as the page registered it
  vm.runInContext(`class EventTarget {
    constructor(){ this.heard = {}; }
    addEventListener(type, fn){ (this.heard[type] ||= new Set()).add(fn); }
    removeEventListener(type, fn){ if (this.heard[type]) this.heard[type].delete(fn); }
  }`, context);
  vm.runInContext(report, context, { filename: REPORT });
  context.startReporter(name, { phoneHistory: false });
  // the browser running something the page handed it: a throw goes on to the error listener
  // after the task's microtasks, in full when the reporter's catch threw it on, else bare. a
  // value that is no object has no stack: both engines place it at the throw that last let it
  // go, the catch's own in card-report.js when what the browser ran was the catch (Dec 7)
  const browserRuns = async (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => {
    try { fn(...args); } catch (error) {
      await Promise.resolve();
      const thrown = error as Partial<Error>;
      const object = error !== null && typeof error === "object";
      const throughCatch = object ? String(thrown.stack).includes(REPORT) : report.includes(Function.prototype.toString.call(fn));
      const told = throughCatch ? { message: object ? "TypeError: " + thrown.message : String(error), filename: REPORT, lineno: 1, colno: 1, error }
        : HIDDEN;
      for (const listen of windowEvents.error || []) listen(told);
      return true;
    }
    return false;
  };
  const reports = async () => {
    for (const listen of windowEvents.pagehide || []) listen({});
    const out = [];
    for (const beacon of beacons.splice(0)) out.push(...JSON.parse(await beacon.text()).reports);
    return out;
  };
  // code of the page itself, from its own address
  const ofPage = (code: string) => vm.runInContext(code, context, { filename: PAGE });
  // code from outside the page, which the browser counts as another site's
  const outside = (code: string) => vm.runInContext(code, context, { filename: OUTSIDE });
  return { context, timers, frames, browserRuns, reports, ofPage, outside, hidden: () => { for (const listen of windowEvents.error || []) listen(HIDDEN); } };
}

test("outside code that throws in a listener added once the reporter started is named with its words, file and line, once", async () => {
  const p = page();
  const target = p.outside(`const box = new EventTarget();
function onFocus(){ const row = null;
  return row.value; }
box.addEventListener("focusin", onFocus);
box`);
  const [given] = [...target.heard.focusin];
  assert.ok(await p.browserRuns(given, { type: "focusin" }), "the handler the page gave did not throw on");
  const written = await p.reports();
  assert.equal(written.length, 1, JSON.stringify(written));
  assert.equal(written[0].kind, "error");
  assert.match(written[0].message, /null/);
  assert.notEqual(written[0].message, "Script error.");
  assert.equal(written[0].file, OUTSIDE);
  assert.equal(written[0].line, 3);
  assert.match(written[0].doing, /in focusin handler$/);
});

test("the catch itself is never named as the place: code with no file of its own names none", async () => {
  const p = page();
  const target = vm.runInContext(`const box = new EventTarget();
box.addEventListener("keydown", function typed(){ throw new Error("no file of its own"); });
box`, p.context);
  const [given] = [...target.heard.keydown];
  assert.ok(await p.browserRuns(given, { type: "keydown" }));
  const written = await p.reports();
  assert.deepEqual(written.map(r => [r.message, r.file, r.line]), [["no file of its own", "", 0]]);
});

test("outside code in a timer or a frame is named the same way", async () => {
  const p = page();
  p.outside(`setTimeout(function later(){ throw new TypeError("the timer tripped"); }, 10);
requestAnimationFrame(function drawn(){ throw new RangeError("the frame tripped"); });`);
  assert.ok(await p.browserRuns(p.timers[0]));
  assert.ok(await p.browserRuns(p.frames[0], 16));
  const written = await p.reports();
  assert.deepEqual(written.map(r => [r.message, r.file, r.line, r.doing.replace(/^\S+ /, "")]).sort(),
    [["the frame tripped", OUTSIDE, 2, "in a frame"], ["the timer tripped", OUTSIDE, 1, "in a timer"]]);
});

test("a value that is no object, thrown by outside code in a timer or a listener, is written once, with its words and what ran it", async () => {
  const p = page();
  const target = p.outside(`setTimeout(function later(){ throw "the timer tripped on a string"; }, 10);
const box = new EventTarget();
box.addEventListener("keydown", function typed(){ throw 404; });
box`);
  const [given] = [...target.heard.keydown];
  assert.ok(await p.browserRuns(p.timers[0]), "the timer the page gave did not throw on");
  assert.ok(await p.browserRuns(given, { type: "keydown" }), "the handler the page gave did not throw on");
  const written = await p.reports();
  assert.deepEqual(written.map(r => [r.message, r.count, r.doing.replace(/^\S+ /, "")]).sort(),
    [["404", 1, "in keydown handler"], ["the timer tripped on a string", 1, "in a timer"]]);
});

test("a handler taken off is taken off, and one added twice runs once", () => {
  const p = page();
  const target = p.ofPage(`const box = new EventTarget();
function onTap(){}
box.addEventListener("click", onTap);
box.addEventListener("click", onTap);
box`);
  assert.equal(target.heard.click.size, 1);
  p.ofPage(`box.removeEventListener("click", onTap)`);
  assert.equal(target.heard.click.size, 0);
});

test("a bare Script error. from a place the catch does not reach is still written down as it comes", async () => {
  const p = page();
  await Promise.resolve();
  p.hidden();
  const written = await p.reports();
  assert.deepEqual(written.map(r => r.message), ["Script error."]);
  assert.equal(typeof written[0].doing, "string", "the report does not say what the page was doing");
});

test("the board's page is left exactly as it was", async () => {
  const p = page("board");
  const target = p.outside(`const box = new EventTarget();
function onFocus(){ throw new Error("the board tripped"); }
box.addEventListener("focusin", onFocus);
box`);
  const [given] = [...target.heard.focusin];
  assert.equal(given.name, "onFocus", "the board's handler was wrapped");
  await p.browserRuns(given, { type: "focusin" });
  assert.deepEqual((await p.reports()).map(r => r.message), ["Script error."]);
});
