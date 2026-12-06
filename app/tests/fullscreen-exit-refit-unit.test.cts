// Deterministic, browser-free proof of the two full-screen-exit fixes, run on the real page source.
// 1. the desktop app tells the board its window is full screen (facilitator-window-fullscreen) or
//    windowed (facilitator-window-windowed): told full screen, a same-width height shrink refits
//    at once; told windowed or never told, a height-only resize stays frozen
// 2. fitStage ends by queueing the block cursor's measure again, so every refit re-seats it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const HTML = fs.readFileSync(path.join(process.env.MAC_PHONE_SOURCE_ROOT || path.join(__dirname, ".."), "index.html"), "utf8");

function extractBlock() {
  const start = HTML.indexOf("const FS_SETTLE_QUIET_MS");
  assert.ok(start >= 0, "FS_SETTLE_QUIET_MS anchor not found in index.html");
  const mm = HTML.indexOf('matchMedia("(display-mode: fullscreen)")', start);
  assert.ok(mm > start, "display-mode wiring not found");
  const endMark = HTML.indexOf("} catch (e) {}", mm);
  assert.ok(endMark > mm, "end of the display-mode try/catch not found");
  return HTML.slice(start, endMark + "} catch (e) {}".length);
}

function buildMachine() {
  const preamble = `
    ${fs.readFileSync(path.join(__dirname, "..", "mac-phone-view.js"), "utf8")}
    const MacPhoneView = globalThis.MacPhoneView;
    let phoneWanted = false;
    const window = { macPhoneHost: { request: () => {} } };
    const LEFT_MID_REGIONS = [];
    function contentBounds(){ return { right: 1000 }; }
    let FOCUS = true;
    let innerWidth = 1512, innerHeight = 949, lastFitW = 1512;
    const fitCalls = [];
    function fitStage(){ fitCalls.push({ iw: innerWidth, ih: innerHeight }); lastFitW = innerWidth; }
    const listeners = {};
    function addEventListener(type, cb){ listeners[type] = cb; }
    function matchMedia(q){ return { media:q, matches:false, addEventListener:(t,cb)=>{ if(t==='change') listeners.dm = cb; } }; }
    let __now = 0; const __timers = [];
    function setTimeout(cb, ms){ const id = {}; __timers.push({ id, cb, due: __now + ms }); return id; }
    function clearTimeout(id){ const i = __timers.findIndex(t => t.id === id); if (i >= 0) __timers.splice(i, 1); }
    function __advance(ms){ __now += ms;
      const due = __timers.filter(t => t.due <= __now).sort((a,b)=>a.due-b.due);
      for (const t of due){ const i = __timers.indexOf(t); if (i >= 0){ __timers.splice(i,1); t.cb(); } } }
  `;
  const tail = `
    ctl.fire = type => listeners[type] && listeners[type]();
    ctl.has = type => !!listeners[type];
    ctl.advance = __advance;
    ctl.setSize = (w, h) => { innerWidth = w; innerHeight = h; };
    ctl.calls = () => fitCalls.slice();
    ctl.last = () => fitCalls[fitCalls.length - 1];
  `;
  const ctl: any = {};
  new Function("ctl", preamble + "\n" + extractBlock() + "\n" + tail)(ctl);
  return ctl;
}

test("the page listens for the app's two full screen words", () => {
  const m = buildMachine();
  assert.ok(m.has("facilitator-window-fullscreen"));
  assert.ok(m.has("facilitator-window-windowed"));
});

test("told full screen, a same-width height shrink refits at once, with no settle wait", () => {
  const m = buildMachine();
  m.fire("facilitator-window-fullscreen");
  m.setSize(1512, 865); m.fire("resize");
  assert.equal(m.calls().length, 1, "one fit in the same moment as the resize");
  assert.equal(m.last().ih, 865);
});

test("told full screen, every resize refits, however the width stays", () => {
  const m = buildMachine();
  m.fire("facilitator-window-fullscreen");
  m.setSize(1512, 900); m.fire("resize");
  m.setSize(1512, 865); m.fire("resize");
  assert.deepEqual(m.calls().map((c: any) => c.ih), [900, 865]);
});

test("leaving: the windowed word refits at once and follows the size until it stops", () => {
  const m = buildMachine();
  m.fire("facilitator-window-fullscreen");
  m.fire("facilitator-window-windowed");
  assert.equal(m.calls().length, 1, "refit in the moment of the word");
  m.setSize(1512, 865); m.fire("resize");
  assert.equal(m.last().ih, 865, "a later same-width shrink is still followed");
  m.advance(160);
  assert.equal(m.last().ih, 865);
  const after = m.calls().length;
  m.setSize(1512, 700); m.fire("resize");
  assert.equal(m.calls().length, after, "afterwards a height-only resize is frozen again");
});

test("told windowed, or never told, a height-only resize stays frozen", () => {
  const never = buildMachine();
  never.setSize(1512, 865); never.fire("resize");
  assert.equal(never.calls().length, 0, "never told (a browser, the phone): frozen as before");

  const told = buildMachine();
  told.fire("facilitator-window-fullscreen");
  told.fire("facilitator-window-windowed");
  told.advance(2000);
  const base = told.calls().length;
  told.setSize(1512, 700); told.fire("resize");
  assert.equal(told.calls().length, base, "told windowed: frozen");
});

test("the windowed word after a load in a plain window arms nothing: a height-only resize stays frozen", () => {
  const m = buildMachine();
  m.fire("facilitator-window-windowed");
  assert.equal(m.calls().length, 0, "no refit for a window that was never full screen");
  m.setSize(1512, 865); m.fire("resize");
  assert.equal(m.calls().length, 0, "a height-only resize right after the load is frozen, as before");
});

test("a width change still refits whatever the app said", () => {
  const m = buildMachine();
  m.setSize(1300, 949); m.fire("resize");
  assert.equal(m.last().iw, 1300);
});

test("fitStage ends by queueing the block cursor's measure again", () => {
  const start = HTML.indexOf("function fitStage(){");
  assert.ok(start >= 0);
  const end = HTML.indexOf("\n}\n", start);
  const body = HTML.slice(start, end);
  const tail = body.trimEnd().split("\n").filter(l => l.trim() && !l.trim().startsWith("//")).pop()!;
  assert.match(tail, /^\s*queueFatCaret\(\);/, "the last statement of fitStage re-measures the cursor");
  const decl = HTML.indexOf("let queueFatCaret = ");
  assert.ok(decl > 0 && decl < start, "queueFatCaret is declared before fitStage");
});
