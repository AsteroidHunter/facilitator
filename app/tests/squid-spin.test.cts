// The squid in the Settings button turning once as the board first opens, on the Mac
// and on the phone: squidSpin (card-logic.js) starts the turn once a page load, the
// motion itself is one block of card-tokens.css, and each page calls squidSpin as its
// startup curtain goes (the phone's also in a browser tab with no curtain, as the board
// is first drawn). Run in a vm with a few fake elements; the real page's turn, its
// frames and the press that opens Settings mid-turn were looked at in a browser by hand.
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

// the squid's box, the document that holds it and the listeners each keeps
function harness(opts: { reduced?: boolean; hidden?: boolean; squid?: boolean; height?: number } = {}) {
  const classes = new Set<string>(), props: Record<string, string> = {}, markListeners: Record<string, ((e: unknown) => void)[]> = {};
  const mark: any = {
    offsetHeight: opts.height === undefined ? 20 : opts.height,
    classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c), contains: (c: string) => classes.has(c) },
    style: { setProperty: (k: string, v: string) => { props[k] = v; } },
    addEventListener: (type: string, fn: (e: unknown) => void) => { (markListeners[type] ||= []).push(fn); },
    removeEventListener: (type: string, fn: (e: unknown) => void) => { markListeners[type] = (markListeners[type] || []).filter(f => f !== fn); },
  };
  const docListeners: Record<string, (() => void)[]> = {};
  const asked: string[] = [];
  const document: any = {
    visibilityState: opts.hidden ? "hidden" : "visible",
    querySelector: (sel: string) => { asked.push(sel); return opts.squid === false ? null : mark; },
    addEventListener: (type: string, fn: () => void) => { (docListeners[type] ||= []).push(fn); },
  };
  const context = vm.createContext({
    console, document,
    matchMedia: (q: string) => ({ matches: !!opts.reduced && /prefers-reduced-motion: reduce/.test(q) }),
  });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const squidSpin: () => void = vm.runInContext("squidSpin", context);
  const finish = (animationName = "squid-spin", type = "animationend") => { for (const fn of [...(markListeners[type] || [])]) fn({ animationName }); };
  const show = () => { document.visibilityState = "visible"; for (const fn of docListeners.visibilitychange || []) fn(); };
  return { squidSpin, mark, classes, props, asked, finish, show, markListeners };
}

test("the squid turns once, as the stylesheet's perspective is told its own height, and the class comes off at the end", () => {
  const h = harness({ height: 30 });
  assert.equal(h.classes.has("spin"), false, "it turned before the board asked");
  h.squidSpin();
  assert.deepEqual(h.asked, ["#setbtn .squidmark"], "it turned something other than the Settings button's squid");
  assert.ok(h.classes.has("spin"));
  assert.equal(h.props["--squid-h"], "30px", "the stylesheet was not told the squid's height");
  h.finish("some-other-animation");
  assert.ok(h.classes.has("spin"), "another animation's end took the turn off");
  h.finish();
  assert.equal(h.classes.has("spin"), false, "the class stayed after the turn");
  assert.equal((h.markListeners.animationend || []).length + (h.markListeners.animationcancel || []).length, 0, "listeners were left on the squid");
});

test("a cancelled turn takes the class off too, so it cannot play later when the squid is shown again", () => {
  const h = harness();
  h.squidSpin();
  h.finish("squid-spin", "animationcancel");
  assert.equal(h.classes.has("spin"), false);
});

test("it turns once a page load: later calls, the board drawn again and a wake do nothing", () => {
  const h = harness();
  h.squidSpin();
  h.finish();
  h.squidSpin();
  h.squidSpin();
  assert.equal(h.classes.has("spin"), false, "it turned again in the same page load");
  assert.equal(h.asked.length, 1, "later calls looked for the squid again");
});

test("a person who asks for reduced motion is not shown the turn, now or on a later call", () => {
  const h = harness({ reduced: true });
  h.squidSpin();
  h.squidSpin();
  assert.equal(h.classes.has("spin"), false);
  assert.deepEqual(h.asked, [], "it went looking for the squid");
});

test("a page loaded in a tab nobody is looking at turns it when the tab is first shown", () => {
  const h = harness({ hidden: true });
  h.squidSpin();
  assert.equal(h.classes.has("spin"), false, "it turned unseen");
  h.show();
  assert.ok(h.classes.has("spin"), "it never turned once the tab was shown");
  h.finish();
  h.squidSpin();
  assert.equal(h.classes.has("spin"), false);
});

test("no squid on the page, or none with a size, is left alone without a fault", () => {
  const none = harness({ squid: false });
  assert.doesNotThrow(() => none.squidSpin());
  const hidden = harness({ height: 0 });
  assert.doesNotThrow(() => hidden.squidSpin());
  assert.equal(hidden.classes.has("spin"), false, "a squid with no size was given a turn");
  assert.deepEqual(hidden.props, {});
});

// the one block that is the motion
const spinCss = (() => {
  const rule = /\.squidmark\.spin\{[^}]*\}/.exec(TOKENS);
  const frames = /@keyframes squid-spin\{([\s\S]*?)\n\}/.exec(TOKENS);
  assert.ok(rule && frames, "card-tokens.css has no squid-spin block");
  return { rule: rule![0], frames: frames![1] };
})();

test("the motion is one block in the shared stylesheet: two turns in 1250ms, played once, ending on the angle it began on", () => {
  assert.match(spinCss.rule, /animation:squid-spin 1250ms linear 1\b/);
  const angles = [...spinCss.frames.matchAll(/rotateY\((-?[\d.]+)deg\)/g)].map(m => Number(m[1]));
  assert.ok(angles.length >= 2, "the turn has no stops");
  assert.equal(angles[0], 0);
  assert.equal(angles[angles.length - 1], 720);
  assert.equal((angles[angles.length - 1] - angles[0]) % 360, 0, "it does not end where it began");
  assert.match(spinCss.frames, /animation-timing-function:cubic-bezier\(/, "the stop's easing is not written in the stop");
  assert.match(spinCss.frames, /perspective\(calc\(var\(--squid-h, 20px\) \* 5\)\)/, "the perspective is not a share of the squid's own height");
});

test("only the squid's box turns: nothing in the sheet or the pages turns the Settings button or its glass", () => {
  assert.equal([...TOKENS.matchAll(/animation:squid-spin/g)].length, 1, "the turn is started from more than one rule");
  assert.ok(spinCss.rule.startsWith(".squidmark.spin{"), "the turn is on something other than the squid's own box");
  for (const [name, page] of [["index.html", BOARD], ["m.html", PHONE]] as const) {
    assert.doesNotMatch(page, /@keyframes squid-spin|rotateY/, `${name} carries a motion of its own`);
  }
  assert.match(TOKENS, /@media \(prefers-reduced-motion: reduce\)\{ \.squidmark\.spin\{animation:none\} \}/, "reduced motion does not turn it off in the sheet");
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

test("the turn is the same file's on both pages: both load card-logic.js and card-tokens.css, and neither names its own motion", () => {
  for (const page of [BOARD, PHONE]) {
    assert.ok(page.includes('<script src="/card-logic.js"></script>'));
    assert.ok(page.includes('<link rel="stylesheet" href="/card-tokens.css">'));
  }
});
