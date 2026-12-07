// The phone page's reports of its own throws (catchEntries in card-report.js), run in a
// bare vm with the real reporter. Safari hands the page's error listener "Script error."
// with no file and no line when it counts the code that threw as another site's; on Dec 7
// the phone sent 51 of them and nothing said which code threw. The phone runs its event
// handlers, timers and frames inside a catch that writes down the real error and throws
// it on, so the next one names its file and line. Here the browser's part is played by
// hand: it calls the handler the page gave it, and on a throw tells the error listener
// what Safari would.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const report = readFileSync(path.join(__dirname, "..", "card-report.js"), "utf8");
const PAGE = "https://fixture.invalid/m";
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
  vm.runInContext(report, context, { filename: "https://fixture.invalid/card-report.js" });
  context.startReporter(name, { phoneHistory: false });
  // the browser running something the page handed it: a throw goes on to the error listener,
  // told the way Safari tells it
  const browserRuns = (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => {
    try { fn(...args); } catch (_) { for (const listen of windowEvents.error || []) listen(HIDDEN); return true; }
    return false;
  };
  const reports = async () => {
    for (const listen of windowEvents.pagehide || []) listen({});
    const out = [];
    for (const beacon of beacons.splice(0)) out.push(...JSON.parse(await beacon.text()).reports);
    return out;
  };
  // code of the page itself, from its own address, so a throw's stack names the page's file and line
  const ofPage = (code: string) => vm.runInContext(code, context, { filename: PAGE });
  return { context, timers, frames, browserRuns, reports, ofPage, hidden: () => { for (const listen of windowEvents.error || []) listen(HIDDEN); } };
}

test("a throw in one of the phone's own handlers is written down with its real words, file and line, once", async () => {
  const p = page();
  const target = p.ofPage(`const box = new EventTarget();
function onFocus(){ const row = null;
  return row.value; }
box.addEventListener("focusin", onFocus);
box`);
  const [given] = [...target.heard.focusin];
  assert.ok(p.browserRuns(given, { type: "focusin" }), "the handler the page gave did not throw on");
  const written = await p.reports();
  assert.equal(written.length, 1, JSON.stringify(written));
  assert.equal(written[0].kind, "error");
  assert.match(written[0].message, /null/);
  assert.notEqual(written[0].message, "Script error.");
  assert.equal(written[0].file, PAGE);
  assert.equal(written[0].line, 3);
  assert.match(written[0].doing, /in focusin handler$/);
});

test("the catch itself is never named as the place: code with no file of its own names none", async () => {
  const p = page();
  const target = vm.runInContext(`const box = new EventTarget();
box.addEventListener("keydown", function typed(){ throw new Error("no file of its own"); });
box`, p.context);
  const [given] = [...target.heard.keydown];
  assert.ok(p.browserRuns(given, { type: "keydown" }));
  const written = await p.reports();
  assert.deepEqual(written.map(r => [r.message, r.file, r.line]), [["no file of its own", "", 0]]);
});

test("timers and frames the phone asks for are caught the same way", async () => {
  const p = page();
  p.ofPage(`setTimeout(function later(){ throw new TypeError("the timer tripped"); }, 10);
requestAnimationFrame(function drawn(){ throw new RangeError("the frame tripped"); });`);
  assert.ok(p.browserRuns(p.timers[0]));
  assert.ok(p.browserRuns(p.frames[0], 16));
  const written = await p.reports();
  assert.deepEqual(written.map(r => [r.message, r.file, r.line, r.doing.replace(/^\S+ /, "")]).sort(),
    [["the frame tripped", PAGE, 2, "in a frame"], ["the timer tripped", PAGE, 1, "in a timer"]]);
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

test("a hidden error nobody caught is still written down as it comes", async () => {
  const p = page();
  await Promise.resolve();
  p.hidden();
  const written = await p.reports();
  assert.deepEqual(written.map(r => r.message), ["Script error."]);
  assert.equal(typeof written[0].doing, "string", "the report does not say what the page was doing");
});

test("the board's page is left exactly as it was", async () => {
  const p = page("board");
  const target = p.ofPage(`const box = new EventTarget();
function onFocus(){ throw new Error("the board tripped"); }
box.addEventListener("focusin", onFocus);
box`);
  const [given] = [...target.heard.focusin];
  assert.equal(given.name, "onFocus", "the board's handler was wrapped");
  p.browserRuns(given, { type: "focusin" });
  assert.deepEqual((await p.reports()).map(r => r.message), ["Script error."]);
});
