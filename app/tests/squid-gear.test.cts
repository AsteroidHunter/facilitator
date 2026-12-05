// Going home turns the Settings squid into the Settings gear, on the Mac and on the phone: the squid plays
// its turn ("Catches the light", squid-spin.test.cts) and comes out of it as the gear the button had before
// the squid replaced it, the swap made while the mark is side-on, and ten seconds after the reader LEAVES home the gear
// fades back into the squid by a crossfade in place. No count runs while the reader is on home; coming back home within
// the ten seconds cancels it, and the next leaving starts the full ten again; once it is the squid again it flips into the gear again. Reduced motion
// has no turn: the two swap by the plain crossfade, with the same ten seconds. squidHome and the rest are
// card-logic.js, run in a vm with a fake box, a fake gear drawing, a fake clock and a fake reduced-motion
// setting; the drawn size and place of the gear against the squid, and its frames, were measured in a
// browser (and the pages' own markup and sheet are checked here as text).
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

const TEN_SECONDS = 10000;

// the squid's box with a class list that remembers every change, the template holding the page's gear, the
// clock the page's timers run on, and the turns it was told to play
function harness(opts: { reduced?: boolean; gear?: boolean } = {}) {
  const ops: string[] = [];   // every class change, in order, as "+gear" and "-gearsnap", and each "flush" (a forced restyle)
  const classes = new Set<string>();
  const played: { cancelled: number; finish: () => void; listeners: Record<string, (() => void)[]> }[] = [];
  const mark: any = {
    offsetHeight: 20, children: [] as unknown[],
    // reading the width is how the page makes the browser style what it has just changed
    get offsetWidth() { ops.push("flush"); return 20; },
    classList: {
      add: (name: string) => { classes.add(name); ops.push("+" + name); },
      remove: (name: string) => { classes.delete(name); ops.push("-" + name); },
      toggle: (name: string, force: boolean) => { if (force) classes.add(name); else classes.delete(name); ops.push((force ? "+" : "-") + name); return force; },
      contains: (name: string) => classes.has(name),
    },
    appendChild(child: unknown) { mark.children.push(child); return child; },
    animate: () => {
      const anim: any = { playState: "running" };
      const run = { cancelled: 0, listeners: {} as Record<string, (() => void)[]>,
        finish: () => { anim.playState = "finished"; for (const fn of [...(run.listeners.finish || [])]) fn(); } };
      played.push(run);
      return Object.assign(anim, {
        addEventListener: (type: string, fn: () => void) => { (run.listeners[type] ||= []).push(fn); },
        cancel: () => { anim.playState = "idle"; run.cancelled++; for (const fn of [...(run.listeners.cancel || [])]) fn(); },
      });
    },
  };
  let drawn = 0;
  const template = { content: { firstElementChild: { cloneNode: () => ({ gear: ++drawn }) } } };
  const clock = { now: 0, next: 1, timers: [] as { id: number; due: number; fn: () => void }[] };
  const setTimeout_ = (fn: () => void, ms: number) => { const id = clock.next++; clock.timers.push({ id, due: clock.now + ms, fn }); return id; };
  const clearTimeout_ = (id: number) => { clock.timers = clock.timers.filter(t => t.id !== id); };
  // moves the clock on, running every timer that falls due on the way, in order
  const advance = (ms: number) => {
    const end = clock.now + ms;
    for (;;) {
      const due = clock.timers.filter(t => t.due <= end).sort((a, b) => a.due - b.due || a.id - b.id)[0];
      if (!due) break;
      clock.timers = clock.timers.filter(t => t !== due);
      clock.now = due.due;
      due.fn();
    }
    clock.now = end;
  };
  const calm = { matches: !!opts.reduced, listeners: [] as (() => void)[],
    addEventListener(type: string, fn: () => void) { if (type === "change") calm.listeners.push(fn); },
    removeEventListener(type: string, fn: () => void) { if (type === "change") calm.listeners = calm.listeners.filter(f => f !== fn); } };
  const document: any = {
    visibilityState: "visible",
    querySelector: () => mark,
    getElementById: (id: string) => id === "gearmark" && opts.gear !== false ? template : null,
    addEventListener: () => {},
  };
  const context = vm.createContext({ console, document, matchMedia: () => calm, setTimeout: setTimeout_, clearTimeout: clearTimeout_ });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  function get<T>(name: string): T { return vm.runInContext(name, context); }
  return {
    squidSpin: get<() => void>("squidSpin"), squidHome: get<() => void>("squidHome"), squidAway: get<() => void>("squidAway"),
    frames: get<(height: number) => { offset: number; transform: string }[]>("squidFrames"),
    swapMs: get<number>("SQUID_SWAP_MS"),
    played, ops, classes, mark, advance, clock, calm, drawn: () => drawn,
    isGear: () => classes.has("gear"),
    classOps: () => ops.filter(op => op !== "flush"),
    // what is left of the timers a page would have pending
    pending: () => clock.timers.length,
    ask: (reduced: boolean) => { calm.matches = reduced; for (const fn of [...calm.listeners]) fn(); },
  };
}
type Harness = ReturnType<typeof harness>;

// the board has opened (its own turn is over) and the person goes home
function opened(h: Harness) { h.squidSpin(); h.played[0].finish(); }

// the angle the squid shows at a moment of the turn, from the frames the page plays
function angleAt(h: Harness, ms: number) {
  const frames = h.frames(20);
  const t = ms / 1250;
  let best = frames[0];
  for (const f of frames) if (Math.abs(f.offset - t) < Math.abs(best.offset - t)) best = f;
  return Number(/rotateY\((-?[\d.]+)deg\)/.exec(best.transform)![1]);
}

test("going home plays the squid's turn and swaps in the gear while the mark is side-on, not before and not after", () => {
  const h = harness();
  opened(h);
  assert.equal(h.isGear(), false, "the opening turn left the gear showing");
  assert.equal(h.drawn(), 0, "the gear was drawn before it was wanted");
  h.squidHome();
  assert.equal(h.played.length, 2, "going home did not turn the squid");
  assert.equal(h.drawn(), 1, "the page's gear drawing was not put in the squid's box");
  assert.equal(h.mark.children.length, 1);
  h.advance(h.swapMs - 1);
  assert.equal(h.isGear(), false, "the gear came before the squid was side-on");
  h.advance(1);
  assert.equal(h.isGear(), true, "the squid was never swapped for the gear");
  // the swap is made with the sheet's transitions off (.gearsnap), so it is a cut and not a fade
  assert.deepEqual(h.ops.slice(-4), ["+gearsnap", "+gear", "flush", "-gearsnap"], "the swap mid-turn was not made as a cut that the browser styles before the transitions come back");
  // and it is made at the last moment the squid is edge-on: its angle is a quarter turn short of the end
  const angle = angleAt(h, h.swapMs);
  assert.ok(Math.abs(angle - 630) < 6, "the swap is not made while the squid is side-on: " + angle + " degrees");
  assert.equal(h.swapMs, 372, "the swap is not at the last side-on moment of the 1250 ms turn (372 ms)");
  h.advance(2000);
  h.played[1].finish();
  assert.equal(h.isGear(), true, "the mark was not the gear when the turn was over");
  assert.equal(h.played.length, 2, "the swap turned the mark again");
});

test("the gear is the squid's own box's: it is drawn once, in it, and turning needs no second turn", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  h.squidAway();
  h.advance(TEN_SECONDS);
  assert.equal(h.isGear(), false);
  h.squidHome();
  h.advance(400);
  assert.equal(h.drawn(), 1, "the gear was drawn again for a second trip home");
  assert.equal(h.mark.children.length, 1);
  assert.equal(h.played.length, 3, "each trip home while it is the squid plays one turn");
});

test("no countdown runs while the reader is on home: the gear stays a gear however long the reader stays", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  assert.equal(h.pending(), 0, "a timer runs on the home page");
  h.advance(10 * TEN_SECONDS);
  assert.equal(h.isGear(), true, "the gear went back to the squid while the reader was still on home");
});

test("ten seconds after the reader leaves home the gear fades back into the squid by a crossfade, with no turn", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  h.advance(30000);   // a long stay on home
  h.squidAway();
  const opsThen = h.ops.length;
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true, "the gear went before its ten seconds were up");
  h.advance(1);
  assert.equal(h.isGear(), false, "the gear never went back to the squid");
  assert.deepEqual(h.ops.slice(opsThen), ["-gear"], "the way back is not a plain class change (a crossfade): " + h.ops.slice(opsThen));
  assert.ok(!h.ops.slice(opsThen).includes("+gearsnap"), "the way back was cut, not faded");
  assert.equal(h.played.length, 2, "the way back turned the squid");
  assert.equal(h.pending(), 0, "a timer was left running");
});

test("home, a project and home again inside the ten seconds: it stays the gear, and the next leaving starts the full ten", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  h.squidAway();   // to a project
  h.advance(6000);
  h.squidHome();   // back home six seconds in: the count is cancelled
  assert.equal(h.played.length, 2, "a mark that is still the gear was turned again");
  assert.equal(h.pending(), 0, "the count was not cancelled by coming home");
  h.advance(60000);
  assert.equal(h.isGear(), true, "the gear went while the reader was home again");
  h.squidAway();   // leaves again: the full ten seconds, not the four that were left
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true, "the ten seconds were not started over from the full ten");
  h.advance(1);
  assert.equal(h.isGear(), false, "the gear did not go ten seconds after the second leaving");
  assert.equal(h.pending(), 0);
  // once it is the squid again, the next trip home flips it into the gear again
  h.squidHome();
  assert.equal(h.played.length, 3, "a squid that came back was not turned on the next trip home");
  h.advance(400);
  assert.equal(h.isGear(), true, "it did not flip into the gear again");
  h.played[2].finish();
  h.squidAway();
  h.advance(TEN_SECONDS);
  assert.equal(h.isGear(), false);
});

test("going home again while the turn into the gear is still playing starts nothing over, and the ten seconds start only when the reader leaves", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(100);
  h.squidHome();
  h.squidHome();
  assert.equal(h.played.length, 2, "a turn that was playing was started over");
  assert.equal(h.pending(), 1, "only the swap should be waiting, no ten seconds");
  h.advance(300);
  assert.equal(h.isGear(), true);
  h.advance(5000);   // the turn is long over on a real page, but this one has not been told it finished
  assert.equal(h.isGear(), true, "the gear went before the turn was over");
  h.played[1].finish();
  h.advance(5 * TEN_SECONDS);
  assert.equal(h.isGear(), true, "a count ran while the reader was on home");
  h.squidAway();
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true, "the ten seconds did not start on leaving");
  h.advance(1);
  assert.equal(h.isGear(), false);
});

test("leaving home while the turn into the gear still plays: the ten seconds start when the turn lands", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(100);
  h.squidAway();   // the reader leaves home before the turn is over
  assert.equal(h.pending(), 1, "only the swap should be waiting");
  h.advance(400);
  h.played[1].finish();
  assert.equal(h.isGear(), true);
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true);
  h.advance(1);
  assert.equal(h.isGear(), false);
});

test("leaving when the mark is the squid, or twice, changes nothing", () => {
  const h = harness();
  opened(h);
  h.squidAway();
  assert.equal(h.pending(), 0);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  h.squidAway();
  h.advance(4000);
  h.squidAway();   // a second leave must not restart the ten seconds
  h.advance(TEN_SECONDS - 4000);
  assert.equal(h.isGear(), false, "a second leave restarted the count");
});

test("reduced motion: no turn, the squid and the gear swap by the plain crossfade, and the gear goes back after ten seconds", () => {
  const h = harness({ reduced: true });
  h.squidSpin();
  assert.equal(h.played.length, 0, "the opening turn was shown to reduced motion");
  h.squidHome();
  assert.equal(h.played.length, 0, "reduced motion was shown a turn");
  assert.equal(h.isGear(), true, "reduced motion did not swap to the gear");
  assert.deepEqual(h.classOps(), ["+gear"], "the reduced-motion swap is not a plain crossfade (a class change the sheet fades): " + h.ops);
  // the gear was drawn and styled (at opacity 0) before the class came, or there is nothing for the fade to start from
  assert.deepEqual(h.ops, ["flush", "+gear"], "the gear's drawing was not styled before it was shown");
  h.advance(5 * TEN_SECONDS);
  assert.equal(h.isGear(), true, "reduced motion: a count ran on home");
  h.squidAway();
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true);
  h.advance(1);
  assert.equal(h.isGear(), false, "the gear did not fade back after ten seconds");
  assert.deepEqual(h.classOps(), ["+gear", "-gear"]);
  // home, a project, home while it is the gear cancels the count under reduced motion too, and leaving starts the full ten
  h.squidHome();
  h.squidAway();
  h.advance(7000);
  h.squidHome();
  h.advance(TEN_SECONDS);
  assert.equal(h.isGear(), true, "reduced motion: coming home did not cancel the count");
  h.squidAway();
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true, "the ten seconds were not started over");
  h.advance(1);
  assert.equal(h.isGear(), false);
  assert.equal(h.played.length, 0);
});

test("reduced motion asked for while the turn into the gear plays: the turn stops, the gear fades in, no cut is made after", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(100);
  h.ask(true);
  assert.equal(h.played[1].cancelled, 1, "the turn went on");
  assert.equal(h.isGear(), true, "the gear did not come when the turn was stopped");
  assert.equal(h.pending(), 0, "nothing should be waiting while the reader is on home: the swap that was to be a cut is gone");
  assert.ok(!h.ops.includes("+gearsnap"), "a cut was made for a turn that was stopped");
  h.squidAway();
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true);
  h.advance(1);
  assert.equal(h.isGear(), false);
});

test("reduced motion asked for after the gear is up changes nothing on the way back", () => {
  const h = harness();
  opened(h);
  h.squidHome();
  h.advance(400);
  h.played[1].finish();
  h.ask(true);
  assert.equal(h.isGear(), true);
  h.squidAway();
  h.advance(TEN_SECONDS);
  assert.equal(h.isGear(), false);
});

test("the board's own opening turn leaves the squid a squid, and a board that opens on home does not become the gear", () => {
  const h = harness();
  h.squidHome();   // the page put home back under its curtain: no press, the squid has not been shown
  assert.equal(h.played.length, 0);
  assert.equal(h.drawn(), 0);
  h.squidSpin();
  assert.equal(h.played.length, 1);
  h.advance(5000);
  h.played[0].finish();
  assert.equal(h.isGear(), false, "the opening turn ended as the gear");
  assert.equal(h.drawn(), 0, "the opening turn drew the gear");
  assert.equal(h.pending(), 0);
  h.advance(TEN_SECONDS);
  assert.equal(h.isGear(), false);
});

test("home pressed while the opening turn plays: the turn is not started over and ends with the gear faded in", () => {
  const h = harness();
  h.squidSpin();
  h.advance(200);
  h.squidHome();
  assert.equal(h.played.length, 1, "the opening turn was started over");
  assert.equal(h.isGear(), false, "the gear was cut in under the opening turn, off its side-on moment");
  assert.equal(h.pending(), 0, "no swap should be waiting: this turn was not made for it");
  h.played[0].finish();
  assert.equal(h.isGear(), true, "the gear did not come when the opening turn was over");
  assert.ok(!h.ops.includes("+gearsnap"));
  assert.equal(h.pending(), 0, "a count runs on home");
  h.squidAway();
  h.advance(TEN_SECONDS - 1);
  assert.equal(h.isGear(), true);
  h.advance(1);
  assert.equal(h.isGear(), false);
});

test("a page with no gear drawing keeps the squid: it turns on going home and is never swapped", () => {
  const h = harness({ gear: false });
  opened(h);
  h.squidHome();
  assert.equal(h.played.length, 2);
  h.advance(5000);
  h.played[1].finish();
  assert.equal(h.isGear(), false);
  assert.deepEqual(h.ops, []);
  assert.equal(h.pending(), 0);
  const calm = harness({ gear: false, reduced: true });
  calm.squidSpin();
  calm.squidHome();
  assert.deepEqual(calm.ops, []);
});

// the markup and the sheet, as text. the squid's own markup is not touched: one picture in the button, no svg beside it
test("each page holds its own old gear drawing in a template, outside the button, and the sheet lays it in the squid's box", () => {
  for (const [name, page, start] of [["index.html", BOARD, "M19.4 15a1.6 1.6 0 0 0 .32 1.77"], ["m.html", PHONE, "M9.97 4.68L10.32 1.94"]] as const) {
    const found = [...page.matchAll(/<template id="gearmark">(<svg [^>]*>[\s\S]*?<\/svg>)<\/template>/g)];
    assert.equal(found.length, 1, `${name} does not hold one gear drawing`);
    const svg = found[0][1];
    assert.ok(svg.includes(start), `${name}'s gear is not the drawing the button had before the squid (7e49dc86^)`);
    assert.match(svg, /^<svg class="gearmark" viewBox="[^"]+" fill="none" stroke="currentColor"/, `${name}'s gear is not drawn in the button's ink`);
    assert.doesNotMatch(svg, /\swidth=|\sheight=/, `${name}'s gear carries a size of its own, not the squid's box`);
    assert.match(svg, /aria-hidden="true"/);
    const button = page.match(/<button id="setbtn"[^>]*>([\s\S]*?)<\/button>/)![1];
    assert.doesNotMatch(button, /<svg|gearmark/, `${name}'s button carries the gear itself`);
  }
  assert.match(BOARD, /viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"/);
  assert.match(PHONE, /viewBox="1.14 1.14 21.72 21.72" fill="none" stroke="currentColor" stroke-width="1.6"/);
  // the sheet: the gear is centred in the squid's box at the page's size and sits over the squid; .gear shows it and hides the squid
  assert.match(TOKENS, /#setbtn \.squidmark\{position:relative\}/);
  assert.match(TOKENS, /#setbtn \.squidmark \.gearmark\{position:absolute; left:50%; top:50%; display:block; width:var\(--gear-ink\); height:var\(--gear-ink\);\n\s+margin:calc\(var\(--gear-ink\) \/ -2\) 0 0 calc\(var\(--gear-ink\) \/ -2\); opacity:0; transition:opacity \.6s var\(--gentle\)\}/);
  assert.match(TOKENS, /#setbtn \.squidmark\.gear img\{opacity:0\}\n#setbtn \.squidmark\.gear \.gearmark\{opacity:1\}/);
  assert.match(TOKENS, /#setbtn \.squidmark\.gearsnap img, #setbtn \.squidmark\.gearsnap \.gearmark\{transition:none\}/);
  assert.doesNotMatch(TOKENS, /squid-spin|rotateY/);
  // the gear's drawn size is each page's own: the icons beside it (12.5 px on the Mac, 15.7 on a 375 wide phone)
  assert.match(BOARD, /#setbtn\{--gear-ink:12\.55px\}/);
  assert.match(PHONE, /#dock #setbtn\{--gear-ink:calc\(var\(--dock-icon\) \* 14\.57 \/ 22\)\}/);
  // both pages stop every transition under reduced motion (`*{transition:none !important}`); the crossfade is let through
  assert.match(BOARD, /@media \(prefers-reduced-motion: reduce\)\{ \*\{animation:none !important; transition:none !important\} \}/);
  assert.match(PHONE, /\*, \*::before, \*::after\{animation:none !important; transition:none !important\}/);
  assert.match(TOKENS, /@media \(prefers-reduced-motion: reduce\)\{\n\s+#setbtn \.squidmark img, #setbtn \.squidmark \.gearmark\{transition:opacity \.6s var\(--gentle\) !important\}\n\}/);
});

test("the gear is the logic's alone to show: no page names the gear classes, and the button's press is the one it always had", () => {
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const)
    assert.doesNotMatch(page, /classList\.(add|remove|toggle)\("(gear|gearsnap)"/, `${name} swaps the gear itself`);
  assert.match(BOARD, /btn\.addEventListener\("click", \(\) => view\.open\(\)\);/, "the Mac's button no longer opens Settings");
  assert.match(PHONE, /document\.getElementById\("setbtn"\)\.addEventListener\("click", \(\) => showMenu\(settings\)\);/, "the phone's button no longer opens Settings");
  assert.equal([...LOGIC.matchAll(/mark\.animate\(/g)].length, 1, "the turn is started from more than one place");
  const section = LOGIC.slice(LOGIC.indexOf("// ---- the squid becoming the gear on going home"));
  assert.doesNotMatch(section, /addEventListener\("(click|pointerdown|pointerup)"/, "the squid's code added a press of its own");
  assert.equal([...section.matchAll(/\.animate\(/g)].length, 0, "the gear's code turns something of its own");
});

test("each page tells the logic home was left from setHome, on leaving only", () => {
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    const fn = /function setHome\([^)]*\)\{[^]*?\n\}\n/.exec(page)![0];
    assert.match(fn, /homeOpen = !!on;\n\s+if \(!homeOpen\) squidAway\(\);/, `${name}'s setHome does not tell the logic home was left`);
    assert.equal([...page.matchAll(/\bsquidAway\(\)/g)].length, 1, `${name} calls squidAway from more places than setHome`);
  }
});
