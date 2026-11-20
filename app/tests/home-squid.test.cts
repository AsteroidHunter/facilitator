// The home page's big squid turning into the Settings button, on the Mac and on the phone:
// each time the person switches to the home page, homeSquidArrive (card-logic.js) turns the
// squid with the same motion as the Settings button's (squidPlay, one place) while the glass
// circle fades in round it, ten seconds later the glass fades away and it is the plain squid
// again, and a new switch to home starts the ten seconds over. Run in a vm with a few fake
// elements and a clock this test turns by hand, so it never waits ten seconds; the pages'
// own wiring (the markup, setHome, the press that opens Settings) is read from their source.
// The real pages, the press and the pictures were looked at in a browser, and
// home-squid-browser.test.cts runs the pages themselves.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js");
const BOARD = read("index.html");
const PHONE = read("m.html");

interface Frame { offset: number; transform: string; filter: string }
interface Run { who: string; frames: unknown[]; options: { duration: number; easing: string; fill?: string }; cancelled: number; finished: boolean; listeners: Record<string, (() => void)[]> }

// the page: the box that holds the squid and the glass, the squid and the glass, a clock whose
// timers fire only when the test says so, the reduced-motion setting, and every animation played
function harness(opts: { reduced?: boolean; picture?: boolean; noBox?: boolean; animate?: boolean; height?: number } = {}) {
  const runs: Run[] = [];
  const classes = new Set<string>();
  const animate = (who: string) => function (frames: unknown[], options: Run["options"]) {
    const run: Run = { who, frames, options, cancelled: 0, finished: false, listeners: {} };
    runs.push(run);
    return {
      addEventListener: (type: string, fn: () => void) => { (run.listeners[type] ||= []).push(fn); },
      cancel: () => { run.cancelled++; for (const fn of [...(run.listeners.cancel || [])]) fn(); },
    };
  };
  const squid: any = { offsetHeight: opts.height === undefined ? 46 : opts.height, classList: new Set(opts.picture === false ? [] : ["on"]) };
  squid.classList.contains = (name: string) => squid.classList.has(name);
  const glass: any = {};
  if (opts.animate !== false) { squid.animate = animate("squid"); glass.animate = animate("glass"); }
  const box: any = { classList: { add: (n: string) => classes.add(n), remove: (n: string) => classes.delete(n), contains: (n: string) => classes.has(n) } };
  const parts: Record<string, any> = { homemarkbox: opts.noBox ? null : box, homesetbtn: glass, homemark: squid };
  const settingsMark: any = { offsetHeight: 20, animate: animate("settings squid") };
  const document: any = {
    visibilityState: "visible",
    getElementById: (id: string) => parts[id] || null,
    querySelector: (sel: string) => (sel === "#setbtn .squidmark" ? settingsMark : null),
    addEventListener: () => {},
  };
  // the clock: a timer is [id, due, fn]; turning it runs what is due
  let now = 0, next = 1;
  const timers = new Map<number, { due: number; fn: () => void }>();
  const setTimeoutFake = (fn: () => void, ms: number) => { const id = next++; timers.set(id, { due: now + ms, fn }); return id; };
  const clearTimeoutFake = (id: number) => { timers.delete(id); };
  const calm = { matches: !!opts.reduced, addEventListener() {}, removeEventListener() {} };
  const context = vm.createContext({ console, document, setTimeout: setTimeoutFake, clearTimeout: clearTimeoutFake, matchMedia: () => calm });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const call = (name: string) => vm.runInContext(name + "()", context);
  const frames: (height: number) => Frame[] = vm.runInContext("squidFrames", context);
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
      if (!due) break;
      now = due[1].due; timers.delete(due[0]); due[1].fn();
    }
    now = end;
  };
  const finish = (run: Run) => { run.finished = true; for (const fn of run.listeners.finish || []) fn(); };
  return {
    runs, classes, timers, calm, squid, glass, frames, advance, finish,
    shown: () => call("squidSpin"),   // the board has been shown
    arrive: () => call("homeSquidArrive"),
    leave: () => call("homeSquidLeave"),
    on: () => classes.has("asbutton"),
    of: (who: string) => runs.filter(r => r.who === who),
    get now() { return now; },
  };
}

test("nothing turns before the board has been shown: a page that loads on home keeps the plain squid", () => {
  const h = harness();
  h.arrive();
  assert.equal(h.on(), false);
  assert.equal(h.of("squid").length + h.of("glass").length, 0);
  assert.equal(h.timers.size, 0, "a clock was started for a squid that did not turn");
});

test("a switch to home turns the squid as the Settings button's squid turns, and the glass fades in round it", () => {
  const h = harness();
  h.shown();
  const spin = h.runs.length;   // the Settings button's own turn
  h.arrive();
  assert.equal(h.on(), true, "the box is not the button");
  const [turn] = h.of("squid"), [glass] = h.of("glass");
  assert.ok(turn, "the squid did not turn");
  assert.equal(turn.options.duration, 1250);
  assert.equal(turn.options.easing, "linear");
  assert.deepEqual(turn.frames, h.frames(46), "the home squid's turn is not the one the Settings squid has, drawn for its own height");
  assert.deepEqual(h.of("settings squid")[0].frames, h.frames(20), "the Settings squid's turn changed");
  assert.deepEqual(JSON.parse(JSON.stringify(glass.frames)), [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(glass.options.duration, 500);
  assert.equal(h.runs.length, spin + 2);
  assert.deepEqual([...h.timers.values()].map(t => t.due), [10000], "the squid does not stay the button for ten seconds");
});

test("ten seconds on the glass fades away and the plain squid is left, not a moment sooner", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.advance(9999);
  assert.equal(h.on(), true, "it went back early");
  assert.equal(h.of("glass").length, 1);
  h.advance(1);
  const out = h.of("glass")[1];
  assert.ok(out, "the glass did not fade");
  assert.deepEqual(JSON.parse(JSON.stringify(out.frames)), [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(out.options.fill, "forwards", "the glass flashes back before the squid is plain");
  assert.equal(h.on(), true, "the box was the plain squid's before the glass was gone");
  h.finish(out);
  assert.equal(h.on(), false, "it is still the button once the glass is gone");
  assert.equal(h.timers.size, 0);
  assert.equal(out.cancelled, 1, "the faded glass was left drawn over the squid");
});

test("home, a project and home again starts the ten seconds over", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.advance(4000);
  h.leave();                       // to a project
  assert.equal(h.on(), false, "home was left and the squid stayed the button");
  assert.equal(h.timers.size, 0, "the first ten seconds were left running");
  h.advance(2000);
  h.arrive();                      // and back, at 6 s
  assert.equal(h.on(), true);
  assert.equal(h.of("squid").length, 2, "it did not turn again on the way back");
  h.advance(9999);                 // 15.999 s: the first ten seconds would long be over
  assert.equal(h.of("glass").length, 2, "the first clock still ran");
  assert.equal(h.on(), true);
  h.advance(1);                    // 16 s
  assert.equal(h.of("glass").length, 3, "it did not go back ten seconds after the second switch");
});

test("a second switch while it is still the button also starts the ten seconds over, and turns it again", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.advance(4000);
  h.arrive();
  assert.equal(h.timers.size, 1, "two clocks");
  assert.equal(h.of("squid")[0].cancelled, 1, "the first turn went on under the second");
  assert.equal(h.of("squid").length, 2);
  h.advance(9999);
  assert.equal(h.on(), true);
  assert.equal(h.of("glass").length, 2);
  h.advance(1);
  assert.equal(h.of("glass").length, 3);
});

test("leaving home puts the plain squid back at once and stops what was running", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.advance(300);
  h.leave();
  assert.equal(h.on(), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.of("squid")[0].cancelled, 1, "the turn went on");
  assert.equal(h.of("glass")[0].cancelled, 1, "the fade went on");
  h.advance(60000);
  assert.equal(h.runs.length, 3, "something was played after home was left");   // the Settings squid, the turn and the fade
  // and in the middle of the fade away
  const g = harness();
  g.shown();
  g.arrive();
  g.advance(10000);
  g.leave();
  assert.equal(g.on(), false);
  assert.equal(g.of("glass")[1].cancelled, 1);
  g.finish(g.of("glass")[1]);   // a finish heard late changes nothing, and does not bring a second clock
  assert.equal(g.timers.size, 0);
});

test("coming back to home in the middle of the fade away keeps the button, and the ten seconds start again", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.advance(10000);   // the glass is fading away
  const out = h.of("glass")[1];
  h.arrive();
  assert.equal(h.on(), true);
  assert.equal(out.cancelled, 1, "the fade away went on");
  h.finish(out);      // a finish heard late must not take the button away
  assert.equal(h.on(), true, "a late finish took the button away");
  assert.deepEqual([...h.timers.values()].map(t => t.due), [20000]);
});

test("reduced motion: no turn and no fade, the button at once, and the plain squid after the same ten seconds", () => {
  const h = harness({ reduced: true });
  h.shown();
  h.arrive();
  assert.equal(h.on(), true, "reduced motion hid the button too");
  assert.equal(h.runs.length, 0, "something moved for a person who asked for no motion");
  assert.deepEqual([...h.timers.values()].map(t => t.due), [10000]);
  h.advance(9999);
  assert.equal(h.on(), true);
  h.advance(1);
  assert.equal(h.on(), false, "it did not go back");
  assert.equal(h.runs.length, 0, "the way back moved");
  assert.equal(h.timers.size, 0);
  // and the reset still holds
  h.arrive(); h.advance(5000); h.leave(); h.advance(1000); h.arrive();
  h.advance(9999);
  assert.equal(h.on(), true);
  h.advance(1);
  assert.equal(h.on(), false);
});

test("reduced motion asked for while it is the button: the way back does not fade", () => {
  const h = harness();
  h.shown();
  h.arrive();
  h.calm.matches = true;
  h.advance(10000);
  assert.equal(h.on(), false);
  assert.equal(h.of("glass").length, 1, "the glass faded for a person who asked for no motion");
});

test("no picture of the squid yet, no box, or no way to animate it, is left alone without a fault", () => {
  const none = harness({ picture: false });
  none.shown();
  assert.doesNotThrow(() => none.arrive());
  assert.equal(none.on(), false, "the glass came round a squid that is not there");
  const bare = harness({ noBox: true });
  bare.shown();
  assert.doesNotThrow(() => bare.arrive());
  assert.doesNotThrow(() => bare.leave());
  assert.equal(bare.timers.size, 0);
  // a browser that cannot animate: no motion, but it is still the button, and goes back on time
  const still = harness({ animate: false });
  still.shown();
  assert.doesNotThrow(() => still.arrive());
  assert.equal(still.on(), true);
  still.advance(10000);
  assert.equal(still.on(), false);
  // a squid with no size is not turned, but is still the button
  const flat = harness({ height: 0 });
  flat.shown();
  flat.arrive();
  assert.equal(flat.of("squid").length, 0);
  assert.equal(flat.on(), true);
});

test("the motion is still in one place, played from one call", () => {
  assert.equal([...LOGIC.matchAll(/mark\.animate\(/g)].length, 1, "the turn is started from more than one place");
  assert.equal([...LOGIC.matchAll(/squidFrames\(/g)].length, 2, "the home squid draws a turn of its own");   // its definition and the one call
  assert.doesNotMatch(LOGIC.slice(LOGIC.indexOf("function homeSquidBack")), /rotateY|perspective\(/);
});

// ---- the two pages' own wiring, read from their source ----------------------------------------

test("each page holds the glass button under the squid, in a box the squid's own size", () => {
  assert.match(BOARD, /<span id="homemarkbox"><button id="homesetbtn" class="qn-glass" type="button" aria-label="settings"[^>]*><\/button><img id="homemark" alt=""><\/span>/);
  assert.match(PHONE, /<span id="homemarkbox"><button id="homesetbtn" class="qn-glass" type="button" aria-label="Settings"[^>]*><\/button><span id="homemark" aria-hidden="true"><\/span><\/span>/);
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    assert.match(page, /#homemarkbox\{position:relative; flex:none; display:block; width:calc\(37(px)? \* var\(--(home-logo, 1|u)\)\); height:calc\(29(px)? \* var\(--(home-logo, 1|u)\)\)\}/, `${name}: the box is not the squid's size`);
    assert.match(page, /#homemark\{position:relative; display:block; width:100%; height:100%;[^}]*pointer-events:none/, `${name}: a press on the squid would not reach the glass`);
    assert.match(page, /#homesetbtn\{[^}]*visibility:hidden; pointer-events:none/, `${name}: the glass can be pressed while it is not shown`);
    assert.match(page, /#homemarkbox\.asbutton #homesetbtn\{visibility:visible; pointer-events:auto\}/, `${name}`);
    assert.match(page, /#homesetbtn\{[^}]*border-radius:50%/, `${name}: the glass is not round`);
    assert.doesNotMatch(page, /#homesetbtn[^{]*\{[^}]*(rotate|animation)/, `${name}: a motion of its own`);
  }
});

test("the Mac's page measures the box, so the squid's turn never moves what home centres", () => {
  assert.match(BOARD, /const HOME_INK = \["#homemarkbox", "#homebrandcopy"/);
  assert.match(BOARD, /const mark = document\.getElementById\("homemarkbox"\)\.getBoundingClientRect\(\)/);
  assert.doesNotMatch(BOARD, /getElementById\("homemark"\)\.getBoundingClientRect/);
});

test("the Mac's setHome starts the squid after the fit that follows a switch to home, and ends it when home is left", () => {
  assert.match(BOARD, /const switched = !!on && !homeOpen;/);
  assert.match(BOARD, /homeSquidSwitch\(switched\);/);
  assert.match(BOARD, /function homeSquidSwitch\(switched\)\{\s+if \(switched\)\{\s+homeSquidWaits = true;\s+homeFitSoon\(\);\s+\} else if \(!homeOpen\)\{\s+homeSquidWaits = false;\s+homeSquidLeave\(\);\s+\}\s+\}/);
  assert.match(BOARD, /homeFit\(\);\s+if \(homeSquidWaits\)\{\s+homeSquidWaits = false;\s+if \(homeOpen\) homeSquidArrive\(\);\s+\}/);
  assert.equal([...BOARD.matchAll(/homeSquidArrive\(\)/g)].length, 1, "the Mac starts the squid from more places than the one after the fit");
});

test("the phone's setHome starts the squid on a switch to home, and ends it when home is left", () => {
  assert.match(PHONE, /const switched = !!on && !homeOpen;/);
  assert.match(PHONE, /if \(switched\) homeSquidArrive\(\);\s+else if \(!homeOpen\) homeSquidLeave\(\);/);
  assert.equal([...PHONE.matchAll(/homeSquidArrive\(\)/g)].length, 1);
});

test("a press on the home squid opens Settings, as the one in the bar does, on both pages", () => {
  assert.match(BOARD, /btn\.addEventListener\("click", \(\) => view\.open\(\)\);\s+\/\/[^\n]*\n\s+document\.getElementById\("homesetbtn"\)\.addEventListener\("click", \(\) => view\.open\(\)\);/);
  assert.match(PHONE, /document\.getElementById\("setbtn"\)\.addEventListener\("click", \(\) => showMenu\(settings\)\);\s+document\.getElementById\("homesetbtn"\)\.addEventListener\("click", \(\) => showMenu\(settings\)\);/);
});

test("the glass wears the bar's press on both pages, and the squid grows with it", () => {
  assert.match(BOARD, /const homeSetGlass = glassPress\(homeSetBtn\);/);
  assert.match(PHONE, /querySelectorAll\("#dock \.dockbtn, #homesetbtn"\)/);
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    assert.match(page, /#homesetbtn\.pressed\{transform:scale\(1\.06\)/, `${name}`);
    assert.match(page, /#homesetbtn\.pressed \+ #homemark\{transform:scale\(1\.06\)/, `${name}`);
  }
  assert.match(BOARD, /body\.focus #homesetbtn\{\s+box-shadow:/);
  assert.match(PHONE, /#dock \.dockbtn, #projmenu, #homesetbtn\{\s+box-shadow:/);
});

test("the Mac gives the squid its picture's mark the phone's heading gives it, so the home squid knows it is there", () => {
  assert.match(BOARD, /getElementById\("homemark"\)\.classList\.add\("on"\)/);
  assert.match(PHONE, /mark\.classList\.add\("on"\)/);
});
