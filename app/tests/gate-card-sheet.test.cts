// The phone's sign-in page (m-gate.html) draws its install card and its sign-in card as the
// board's card is drawn, but it cannot read card-tokens.css: the phone's port answers that
// sheet only after sign-in (phone-launch-screen.test.cts), and the sheet's own .topbar and
// .xbtn rules would land on the page's picture of a card. So the page restates the values it
// draws the card with, and this keeps each one equal to the sheet's, so a new card look in
// the sheet cannot leave the page behind. Checked in the sources, with no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");
const gate = read("m-gate.html");
const sheet = read("card-tokens.css");

// the custom properties set in a :root rule standing at a line's start (no media query), the
// last one winning as in the cascade, a value that is only var(--x) read through to --x, and
// spaces squeezed and dropped after commas so a list reads the same however it is spaced
function tokens(css: string): Map<string, string> {
  const found = new Map<string, string>();
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const block of bare.matchAll(/\n[ \t]*:root\{([^}]*)\}/g))
    for (const [, name, value] of block[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g))
      found.set(name, value.replace(/\s+/g, " ").replace(/\s*,\s*/g, ",").trim());
  const resolve = (value: string, depth = 0): string => {
    const only = /^var\((--[\w-]+)\)$/.exec(value);
    return only && found.has(only[1]) && depth < 8 ? resolve(found.get(only[1]) as string, depth + 1) : value;
  };
  for (const [name, value] of found) found.set(name, resolve(value));
  return found;
}
const px = (value: string | undefined): number => {
  const match = /^([\d.]+)px$/.exec(value ?? "");
  assert.ok(match, `${value} is not a length in px`);
  return Number(match[1]);
};

test("every value the sign-in page restates is the card sheet's own", () => {
  const page = tokens(gate), shared = tokens(sheet);
  const both = [...page.keys()].filter(name => shared.has(name));
  // the card's look: the sheet's corner, shadow, bar ink and face, and the edge it keeps
  for (const name of ["--card-round", "--sheet", "--bar-ink", "--sans", "--inter", "--line", "--edge", "--card", "--ink"])
    assert.ok(both.includes(name), `the sign-in page no longer sets ${name}`);
  for (const name of both) assert.equal(page.get(name), shared.get(name), `${name} on the sign-in page is not the card sheet's`);
});

test("the sign-in page's cross, moon and arrows are drawn at the card sheet's mark sizes", () => {
  const shared = tokens(sheet);
  const mark = px(shared.get("--bar-mark"));
  const weight = /^calc\(([\d.]+) ?\/ ?([\d.]+)\)$/.exec(shared.get("--cross-weight") ?? "");
  assert.ok(weight, "the sheet's --cross-weight is not a plain share");
  const cross = /\n *\.xbtn::before, \.xbtn::after\{([^}]*)\}/.exec(gate);
  assert.ok(cross, "the sign-in page's cross has no rule");
  assert.equal(px(/width:([^;]+);/.exec(cross[1])?.[1]), mark);
  assert.ok(Math.abs(px(/height:([^;]+);/.exec(cross[1])?.[1]) - mark * Number(weight[1]) / Number(weight[2])) < .01,
            "the cross's thickness is not the sheet's share of its length");
  const moon = /<span class="arcbtn"><svg [^>]*width="([\d.]+)" height="([\d.]+)"/.exec(gate);
  assert.ok(moon, "the sign-in page's moon has no size");
  const chip = mark * Number(shared.get("--chip-scale"));
  assert.deepEqual([Number(moon[1]), Number(moon[2])], [chip, chip]);
  for (const chev of gate.matchAll(/<svg class="chev" width="([\d.]+)" height="([\d.]+)"/g))
    assert.deepEqual([Number(chev[1]), Number(chev[2])], [px(shared.get("--hist-glyph-w")), px(shared.get("--hist-glyph-h"))]);
});
