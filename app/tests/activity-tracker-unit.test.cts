// The page's side of the active minutes (card-logic.js, "the active minutes"): when a
// page tells the board with POST /active?age=N that it is in front and was touched.
// The decision is one pure function (activityPlan), and the rest is run in a vm
// with the page, its clock and its network replaced by small fakes, so no browser
// and no server. Covered: in front with fresh input reports; hidden, unfocused or
// stale input does not; at most one report in 30 seconds; the age is a whole
// number from 0 to 120; the Mac app's window focus counts as in front and its
// terminal's input as input; a box frame's key, touch and trail words count; a
// pointer move, a scroll and an input a script made do not; a post that fails is not
// tried again; the look stops while the page is hidden and starts when it shows; the
// board page and the phone page both start it and the phone's own send on the Mac's
// narrow window says where it is. The server's side is active-minutes.test.cts
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(APP, "card-logic.js"), "utf8");
const FIRST = "// ---- the active minutes", LAST = "// ---- end of the active minutes";
const start = LOGIC.indexOf(FIRST), end = LOGIC.indexOf(LAST);
assert.ok(start >= 0 && end > start, "card-logic.js has no section for the active minutes");
const SEGMENT = LOGIC.slice(start, end);

interface Listener { type: string; fn: (e?: unknown) => void; options?: unknown }
interface Posted { url: string; init: { method?: string; body?: unknown; credentials?: string } }

// the section run alone, with a page of its own: a clock the test moves, a document
// that says whether it shows and holds focus, listeners kept by type, timers kept,
// and a network that keeps each post and answers or fails as told
function page({ visible = true, focused = true, fail = false }: { visible?: boolean; focused?: boolean; fail?: boolean } = {}) {
  const state = { now: 1_000_000_000_000, visible, focused, fail };
  const win: Listener[] = [], doc: Listener[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let timerId = 0;
  const posts: Posted[] = [];
  const document = {
    get visibilityState() { return state.visible ? "visible" : "hidden"; },
    hasFocus: () => state.focused,
    addEventListener: (type: string, fn: Listener["fn"], options?: unknown) => { doc.push({ type, fn, options }); },
  };
  const fakeWindow = {
    document,
    addEventListener: (type: string, fn: Listener["fn"], options?: unknown) => { win.push({ type, fn, options }); },
    setInterval: (fn: () => void, ms: number) => { timers.set(++timerId, { fn, ms }); return timerId; },
    clearInterval: (id: number) => { timers.delete(id); },
    fetch: (url: string, init: Posted["init"]) => {
      posts.push({ url, init });
      return state.fail ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: true });
    },
  };
  const context = vm.createContext({ Date: { now: () => state.now }, Math, Number, window: fakeWindow });
  vm.runInContext(SEGMENT + "\nthis.api = { activityPlan, activityTouch, activityStart };", context);
  const api = (context as { api: { activityPlan(now: number, input: number, posted: number, front: boolean): number | null;
    activityTouch(): void; activityStart(win?: unknown): void } }).api;
  const fire = (list: Listener[], type: string, event: object = { isTrusted: true }) => {
    for (const l of list.filter(x => x.type === type)) l.fn(event);
  };
  return {
    state, posts, api, win, doc, timers,
    start() { api.activityStart(fakeWindow); },
    key(trusted = true) { fire(win, "keydown", { isTrusted: trusted }); },
    fire: (type: string, event?: object) => fire(win, type, event),
    visibility() { fire(doc, "visibilitychange", {}); },
    // a look at whether a report is due, as the page's timer makes it
    tick() { for (const t of [...timers.values()]) t.fn(); },
    move(ms: number) { state.now += ms; },
  };
}
const idle: (ms: number) => number = ms => ms;

test("in front with fresh input the page reports the age in whole seconds, as a POST with no body", () => {
  const p = page();
  p.start();
  assert.equal(p.timers.size, 1, "the look did not start");
  assert.equal([...p.timers.values()][0].ms, 5000);
  p.key();
  p.tick();
  assert.equal(p.posts.length, 1);
  assert.equal(p.posts[0].url, "/active?age=0");
  assert.equal(p.posts[0].init.method, "POST");
  assert.equal("body" in p.posts[0].init, false, "a report carries a body");
  assert.equal(p.posts[0].init.credentials, "same-origin");
  // the next report is 40 seconds on, the last key 40 whole seconds old, the report names it
  p.move(idle(40_900));
  p.tick();
  assert.equal(p.posts[1].url, "/active?age=40");
});

test("nothing is reported while the page is hidden, unfocused, or has had no input or only an old one", () => {
  const none = page();
  none.start();
  none.tick();
  assert.equal(none.posts.length, 0, "a report with no input at all");

  const hidden = page({ visible: false });
  hidden.start();
  hidden.key();
  hidden.tick();
  assert.equal(hidden.posts.length, 0);
  assert.equal(hidden.timers.size, 0, "the look runs while the page is hidden");

  const away = page({ focused: false });
  away.start();
  away.key();
  away.tick();
  assert.equal(away.posts.length, 0, "an unfocused page reported");

  const old = page();
  old.start();
  old.key();
  old.move(121_000);
  old.tick();
  assert.equal(old.posts.length, 0, "an input 121 seconds old made a report");
  old.key();
  old.tick();
  assert.equal(old.posts.length, 1, "fresh input after a quiet spell was not reported");
});

test("the age is whole seconds from 0 to 120, and an input from the future reads as 0", () => {
  const { activityPlan } = page().api;
  const T = 1_000_000_000_000;
  assert.equal(activityPlan(T, T, 0, true), 0);
  assert.equal(activityPlan(T + 999, T, 0, true), 0);
  assert.equal(activityPlan(T + 1000, T, 0, true), 1);
  assert.equal(activityPlan(T + 120_000, T, 0, true), 120);
  assert.equal(activityPlan(T + 120_999, T, 0, true), 120);
  assert.equal(activityPlan(T + 121_000, T, 0, true), null);
  assert.equal(activityPlan(T + 10 ** 9, T, 0, true), null);
  assert.equal(activityPlan(T - 5000, T, 0, true), 0, "a clock that went back gave a negative age");
  assert.equal(activityPlan(T, 0, 0, true), null, "no input yet");
  assert.equal(activityPlan(T, NaN, 0, true), null);
  assert.equal(activityPlan(T, T, 0, false), null);
  for (const age of [0, 1, 59, 120]) assert.ok(Number.isInteger(activityPlan(T + age * 1000, T, 0, true)!));
});

test("at most one report in 30 seconds, and every minute of an active stretch gets one", () => {
  const { activityPlan } = page().api;
  const T = 1_000_000_000_000;
  assert.equal(activityPlan(T + 10_000, T, T, true), null, "a second report 10 seconds after the first");
  assert.equal(activityPlan(T + 29_999, T, T, true), null);
  assert.equal(activityPlan(T + 30_000, T, T, true), 30);
  const p = page();
  p.start();
  p.key();
  // two minutes of typing, a look every 5 seconds: a report about every 30 seconds
  for (let at = 0; at < 120_000; at += 5000) {
    if (at % 10_000 === 0) p.key();
    p.tick();
    p.move(5000);
  }
  assert.equal(p.posts.length, 4, "reports in two minutes of constant typing");
  // no two within 30 seconds: 0, 30, 60, 90
  assert.deepEqual(p.posts.map(x => x.url), ["/active?age=0", "/active?age=0", "/active?age=0", "/active?age=0"]);
});

test("the Mac app's window focus counts as in front, and its terminal and find bar as input", () => {
  const p = page({ focused: false });
  p.start();
  p.key();
  p.tick();
  assert.equal(p.posts.length, 0);
  p.fire("facilitator-window-focus", {});
  p.move(31_000);
  p.tick();
  assert.equal(p.posts.length, 1, "the app's focus did not put the page in front");
  p.fire("facilitator-window-blur", {});
  p.move(31_000);
  p.tick();
  assert.equal(p.posts.length, 1, "a window that lost focus reported");
  // input in the terminal panel, forwarded by the app as an event with no data
  p.fire("facilitator-window-focus", {});
  p.move(100_000);
  p.fire("facilitator-app-input", {});
  p.tick();
  assert.equal(p.posts.length, 2);
  assert.equal(p.posts[1].url, "/active?age=0");
  // a page the app never spoke to falls back to its own focus
  const own = page({ focused: true });
  own.start();
  own.key();
  own.tick();
  assert.equal(own.posts.length, 1);
});

test("a key, a pointer press, a touch and a wheel on the page count; moves, scrolls and a script's events do not", () => {
  const p = page();
  p.start();
  const types = [...new Set(p.win.map(l => l.type))].sort();
  assert.deepEqual(types, ["facilitator-app-input", "facilitator-window-blur", "facilitator-window-focus", "keydown",
    "pointerdown", "touchstart", "wheel"]);
  for (const type of ["pointermove", "mousemove", "scroll", "touchmove", "pointerup", "keyup", "focus"]) assert.equal(types.includes(type), false, type);
  for (const l of p.win.filter(x => ["keydown", "pointerdown", "touchstart", "wheel"].includes(x.type)))
    assert.equal(JSON.stringify(l.options), JSON.stringify({ capture: true, passive: true }), "the page's own handlers can be stopped or slowed by it");
  for (const type of ["keydown", "pointerdown", "touchstart", "wheel"]) {
    const q = page();
    q.start();
    q.fire(type, { isTrusted: false });
    q.tick();
    assert.equal(q.posts.length, 0, `${type} made by a script counted`);
    q.fire(type, { isTrusted: true });
    q.tick();
    assert.equal(q.posts.length, 1, `${type} did not count`);
  }
});

test("a post that fails is not tried again, and the next report waits its turn", async () => {
  const p = page({ fail: true });
  p.start();
  p.key();
  p.tick();
  await Promise.resolve();
  assert.equal(p.posts.length, 1);
  p.move(5000);
  p.tick();
  p.move(5000);
  p.tick();
  assert.equal(p.posts.length, 1, "a failed report was tried again");
  p.move(30_000);
  p.key();
  p.tick();
  assert.equal(p.posts.length, 2);
});

test("the look stops while the page is hidden and starts again when it shows", () => {
  const p = page();
  p.start();
  assert.equal(p.timers.size, 1);
  p.state.visible = false;
  p.visibility();
  assert.equal(p.timers.size, 0, "the look went on while hidden");
  p.state.visible = true;
  p.visibility();
  assert.equal(p.timers.size, 1);
  p.visibility();
  assert.equal(p.timers.size, 1, "a second look was started");
  p.start();
  assert.equal(p.win.filter(l => l.type === "keydown").length, 1, "the page's handlers were added twice");
});

test("a box frame's touch, key and trail words count, and a key let go, a height and a scroll do not", () => {
  const scope: { MagicBox?: { inputWord(word: string, data: unknown): boolean } } = vm.createContext({});
  vm.runInContext(readFileSync(path.join(APP, "magic-box.js"), "utf8"), scope);
  const { inputWord } = scope.MagicBox!;
  const W = "frame-word-7";
  for (const data of [W + " touch", W + " trail letter", W + " trail enter ctrl+shift", W + ' key ["down","",false,false,false,false,false]'])
    assert.equal(inputWord(W, data), true, data);
  for (const data of [W, W + " 640", W + " scroll 0 100 50 0", W + ' key ["up","s",true,false,false,false,false]', W + " touching", W + " escape",
    "other-word touch", "touch", 5, null, { word: W }, true])
    assert.equal(inputWord(W, data), false, JSON.stringify(data));
  // the shared handler asks for it before any other word is read, for the page shown only, and only
  // when the page has asked to hear it (hooks.input), so a box shown by a page that does not is as it was
  const host = LOGIC.slice(LOGIC.indexOf("addEventListener(\"message\", e => {\n    const run = runOf(e.source);"));
  assert.match(host.slice(0, 1400), /if \(hooks\.input && run === view\.page && MagicBox\.inputWord\(run\.word, e\.data\)\) hooks\.input\(\);/);
  assert.match(host, /else if \(e\.data === run\.word \+ " touch"\)\{\}/);
  // the Mac's box and the phone's drawer ask for it, and the piped-out reply, which shows no page of the person's, does not
  const board = readFileSync(path.join(APP, "index.html"), "utf8");
  const phone = readFileSync(path.join(APP, "m.html"), "utf8");
  assert.match(board, /MB\.view = magicView\(MB\.el, \{[\s\S]*?\n    input: \(\) => activityTouch\(\) \}\);\n  MB\.body = /);
  assert.match(phone, /PB\.view = magicView\(PB\.el, \{[\s\S]*?\n  input: \(\) => activityTouch\(\),/);
  assert.doesNotMatch(board, /PIPE\.view = magicView\(PIPE\.el, \{[^}]*activityTouch/);
});

test("the frame says a touch in a Mac box and in the phone's drawer, throttled, never for a script", () => {
  const scope: { MagicBox?: { pageDoc(html: string, word?: string, sized?: boolean, tall?: boolean): string } } = vm.createContext({});
  vm.runInContext(readFileSync(path.join(APP, "magic-box.js"), "utf8"), scope);
  const box = scope.MagicBox!;
  for (const [name, doc] of [["the Mac's box", box.pageDoc("<p>x</p>", "w0rd", true, false)],
                             ["the phone's drawer", box.pageDoc("<p>x</p>", "w0rd", false, true)]] as const) {
    assert.match(doc, /W \+ ' touch'/, `${name} never says a touch`);
    assert.match(doc, /\['pointerdown', 'touchstart', 'wheel'\]/);
    assert.match(doc, /if \(!e\.isTrusted\) return;/);
    assert.equal(/pointermove|mousemove|'scroll'\)?, *say|touchmove/.test(doc.slice(doc.indexOf("PAGE_TOUCH") + 1)), false);
    assert.doesNotMatch(doc.slice(doc.indexOf("' touch'") - 400, doc.indexOf("' touch'") + 200), /clientX|clientY|pageX|offsetX/, "a touch word carries coordinates");
  }
  // a page the box makes with no word, or a site, says nothing
  assert.doesNotMatch(box.pageDoc("<p>x</p>"), /' touch'/);
});

test("both pages start the tracker, dictation's audio counts as talking, and the narrow window's send says where it is", () => {
  const board = readFileSync(path.join(APP, "index.html"), "utf8");
  const phone = readFileSync(path.join(APP, "m.html"), "utf8");
  for (const [name, html] of [["the board", board], ["the phone", phone]] as const) {
    // after speechWatch, so the tests that cut the dictation block out of the page stop before it
    assert.match(html, /function speechWatch\([^)]*\)\{\n[^\n]*\n\}\n(?:\/\/[^\n]*\n)+activityStart\(\);\n/, `${name} page does not start the tracker`);
    assert.match(html, /talked: \(\) => activityTouch\(\),/, `${name} page does not count dictation's audio`);
    assert.equal((html.match(/activityStart\(\);/g) || []).length, 1);
  }
  assert.match(phone, /\(macHost \? "&device=mac-narrow" : ""\)/, "the narrow window's send does not say where it is");
  assert.doesNotMatch(board, /&device=mac-narrow/, "the board page says a device");
  // dictation.js: each audio post, and no other, calls it
  const dictation = readFileSync(path.join(APP, "dictation.js"), "utf8");
  assert.match(dictation, /if \(name === "audio" && o\.talked\) o\.talked\(\);/);
  assert.match(dictation, /talked: page\.talked,/);
  // and neither page's tracker has a word for what was typed or said: the report is the age alone
  assert.match(SEGMENT, /"\/active\?age=" \+ age/);
  assert.doesNotMatch(SEGMENT, /body:|JSON\.stringify|\.value|textContent|innerText/);
});
