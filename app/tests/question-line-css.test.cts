// The question card's step-in and line, read off the sheets without a browser: the rule
// lives once in card-tokens.css, which the board and the phone both load, as shares of the
// ticket's height (--q-row) from the question-card mock as tuned (a 54px ticket: step-in 19, the line
// 11 in from the asked-about card's left edge, corner 8), a line half a pixel wide in the
// mock's ink at every scale, and a trunk that takes over where each elbow turns off and stops
// at the wrapper's foot. Each page sets --q-row to its own ticket's height, so the lengths
// scale as the ticket does.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const TOKENS = read("card-tokens.css");
const PAGES = { "the board": read("index.html"), "the phone": read("m.html") };

interface Rule { selectors: string[]; decls: Record<string, string> }
function rules(css: string) {
  const out: Rule[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].trim();
    if (selectors.startsWith("@")) continue;
    const decls: Record<string, string> = {};
    for (const part of m[2].split(";")) {
      const at = part.indexOf(":");
      if (at > 0) decls[part.slice(0, at).trim()] = part.slice(at + 1).replace(/\s+/g, " ").trim();
    }
    out.push({ selectors: selectors.split(",").map(s => s.replace(/\s+/g, " ").trim()), decls });
  }
  return out;
}
const styleOf = (html: string) => [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
const only = (all: Rule[], selector: string) => {
  const found = all.filter(r => r.selectors.length === 1 && r.selectors[0] === selector);
  assert.equal(found.length, 1, `one rule for ${selector}, found ${found.length}`);
  return found[0].decls;
};
const TOKEN_RULES = rules(TOKENS);
// the wrapper's own rule, the one that places it
const wrapper = () => {
  const found = TOKEN_RULES.filter(r => r.selectors.length === 1 && r.selectors[0] === ".qkid" && r.decls.position);
  assert.equal(found.length, 1, "one rule places the wrapper");
  return found[0].decls;
};
// a length written calc(var(--q-row) * A / B), as the share A/B of the ticket's height
const share = (value: string) => {
  const m = /^calc\(var\(--q-row\) \* (\d+) \/ (\d+)\)$/.exec(value);
  assert.ok(m, `${value} is a share of --q-row`);
  return { a: Number(m![1]), b: Number(m![2]) };
};

test("the step-in, the line's place and the corner are the mock's 19, 11 and 8 of its 54px ticket", () => {
  const base = wrapper();
  assert.deepEqual([share(base["--q-ind"]), share(base["--q-lx"]), share(base["--q-round"])],
    [{ a: 19, b: 54 }, { a: 11, b: 54 }, { a: 8, b: 54 }]);
  assert.equal(base["margin-left"], "var(--q-ind)");
  assert.equal(base.position, "relative");
  assert.equal(base.flex, "none");
  // the line's run into the card is as long as the corner is round: one quarter circle
  assert.equal(19 - 11, 8);
});

test("the line is half a pixel wide in the mock's ink", () => {
  const base = wrapper();
  assert.equal(base["--q-line"], ".5px");
  assert.equal(base["--q-ink"], "#9A907E");
});

test("the elbow reaches from the card above's foot to the middle of the card, and the trunk runs on unbroken to the wrapper's foot", () => {
  const both = TOKEN_RULES.find(r => r.selectors.includes(".qkid::before") && r.selectors.includes(".qkid:not(.qlast)::after"))!;
  assert.ok(both, "the elbow and the trunk share their line");
  assert.equal(both.decls["border-left"], "var(--q-line) solid var(--q-ink)");
  assert.equal(both.decls.left, "calc(var(--q-lx) - var(--q-ind))", "the line stands --q-lx in from the card above's left edge");
  const elbow = only(TOKEN_RULES, ".qkid::before");
  assert.equal(elbow.top, "calc(-1 * var(--tik-gap))", "it starts at the foot of the card above");
  assert.equal(elbow.width, "calc(var(--q-ind) - var(--q-lx))");
  assert.equal(elbow.height, "calc(var(--tik-gap) + 50% + var(--q-line) / 2)", "down to the middle of the card");
  assert.equal(elbow["border-bottom"], "var(--q-line) solid var(--q-ink)");
  assert.equal(elbow["border-bottom-left-radius"], "var(--q-round)");
  assert.equal(both.decls["box-sizing"], "border-box", "the heights count the borders");
  const trunk = only(TOKEN_RULES, ".qkid:not(.qlast)::after");
  // the elbow's left edge runs straight down to its foot less the corner, where it turns off
  // into the card; the trunk takes over there, so the line down to the next question has no
  // break the height of the corner beside each card it turns into
  assert.deepEqual(trunk, { top: "calc(50% + var(--q-line) / 2 - var(--q-round))", bottom: "0" },
    "the trunk runs from where the elbow turns off to the wrapper's foot, no further");
});

// Chrome draws a border thinner than a device pixel at its share of the pixel it covers:
// rendered at 1x, the 0.5px line in full ink came out at half the ink of one device pixel,
// and with the ink halved again it came out at a quarter. so the ink is the same at every scale
test("the line keeps its full ink at every device scale", () => {
  const css = TOKENS.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  assert.ok(!/@media[^{]*resolution[^{]*\{[^}]*\.qkid/.test(css), "no rule for a device scale touches the wrapper");
  // the one other .qkid rule hides the nested row's pin (pinned-tickets-logic.test.cts), which draws no line
  assert.equal(TOKEN_RULES.filter(r => r.selectors.some(sel => sel.startsWith(".qkid")) &&
    !(r.selectors.length === 1 && r.selectors[0] === ".qkid > .trow > .pinmark")).length, 4,
    "the wrapper, the line both pseudo elements share, the elbow and the trunk: no other .qkid rule");
  assert.ok(!TOKEN_RULES.some(r => r.selectors.some(sel => sel.startsWith(".qkid")) && /color-mix/.test(r.decls["--q-ink"] || "")),
    "the ink is never thinned");
});

for (const [where, html] of Object.entries(PAGES)) {
  const page = rules(styleOf(html));

  test(`${where} loads the shared rule and sets --q-row to its own ticket's height`, () => {
    assert.ok(html.includes('<link rel="stylesheet" href="/card-tokens.css">'), "the shared sheet is loaded");
    assert.ok(!page.some(r => r.selectors.some(s => s.includes(".qkid"))), "the rule is written once, in the shared sheet");
    const pane = only(page, ".tikpane");
    const row = only(page, ".trow");
    assert.ok(pane["--q-row"], "the section sets --q-row");
    // the phone's full ticket is the --q-row it sets; the board's full ticket is now 51 of the stage's 900 (--tik-row, 20261130,
    // a mock pick) and --q-row stays the 0.072 the step-in and the line were drawn at, as in the ticket-variety mock's pick
    if (html === PAGES["the board"]) {
      assert.equal(row.height, "var(--tik-row)");
      assert.equal(pane["--q-row"], "calc(var(--ch)*0.072)", "--q-row is the size the step-in and the line were drawn at");
    } else assert.equal(pane["--q-row"], row.height, "--q-row is the ticket's own height");
  });
}

test("the phone's gap between tickets is the one the line crosses, written once", () => {
  const pane = only(rules(styleOf(PAGES["the phone"])), ".tikpane");
  assert.equal(pane["--tik-gap"], "calc(7 * var(--u))");   // the gap between two tickets is 7 (20261130)
  assert.equal(pane.gap, "var(--tik-gap)");
});

test("the board's gap between tickets is its own --tik-gap, set from the gap between two tickets", () => {
  const pane = only(rules(styleOf(PAGES["the board"])), ".tikpane");
  assert.equal(pane.gap, "var(--tik-gap)");
  assert.equal(pane["--tik-gap"], "var(--tik-row-gap)");
  assert.match(styleOf(PAGES["the board"]), /--tik-gap:calc\(var\(--ch\)\*0\.007\)/);
});

test("the shares make the lengths the plan names at each page's ticket", () => {
  const base = wrapper();
  const lengths = (ticket: number) => ["--q-ind", "--q-lx", "--q-round"].map(name => {
    const { a, b } = share(base[name]);
    return Math.round(ticket * a / b * 10) / 10;
  });
  assert.deepEqual(lengths(0.072 * 900), [22.8, 13.2, 9.6], "the board at its 1440 x 900 stage");
  assert.deepEqual(lengths(52), [18.3, 10.6, 7.7], "the phone's 52 unit ticket");
  assert.deepEqual(lengths(54), [19, 11, 8], "the mock's own");
});
