// The open ticket's shade is not cut under the last pinned ticket, read off the sheets without a browser.
// The strip of pinned tickets (#tikpins) scrolls, so it clips everything past its own padding box. The open
// ticket's shade (--lift, card-tokens.css) falls 6 below the ticket and fades over 18 more, 24 in all, and
// reaches 12 above it (18 less the 6 drop). The strip's foot was 12, the same as its head, so the shade of
// the last pinned ticket was cut in a straight line 12 under it (2 under it on a phone where the strip stood
// at its cap, four pinned rows on a small phone) and a white band showed between the cut and the list. The
// foot is now the shade's whole reach (--pins-foot), the strip's bottom margin takes the extra back so no ticket
// moves, the strip's cap counts the rows alone so the foot is not cut by it, and the strip takes no touch or
// click in the air it now has over the list's first ticket.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), TOKENS = read("card-tokens.css");

const rule = (html: string, head: string) => {
  const at = html.indexOf(head);
  assert.ok(at >= 0, head);
  return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " ");
};

// how far --lift's shadows reach below and above the ticket, in pixels: a shadow's offset down plus its blur and
// spread, and its blur and spread less its offset up
function liftReach() {
  const m = TOKENS.match(/--lift:([^;]+);/);
  assert.ok(m, "card-tokens.css names --lift");
  const shadows = m![1].split(/,(?![^(]*\))/).map(s => s.trim());
  let down = 0, up = 0;
  for (const shadow of shadows) {
    // "0 6px 18px rgba(...)": x, y, blur and an optional spread, the colour left out
    const [, dy, blur, spread = 0] = shadow.replace(/rgba?\([^)]*\)/, "").trim().split(/\s+/).map(p => parseFloat(p));
    down = Math.max(down, dy + blur + spread);
    up = Math.max(up, blur + spread - dy);
  }
  return { down, up };
}

test("--lift reaches 24 below a ticket and 12 above it", () => {
  const { down, up } = liftReach();
  assert.equal(down, 24);
  assert.equal(up, 12);
});

for (const [name, html, air] of [["the Mac board", MAC, /--pins-air:12px;/], ["the phone", PHONE, /--pins-air:calc\(12 \* var\(--u\)\);/]] as const) {
  test(`${name}: the strip's air under its last ticket is the open ticket's whole shade, and over its first one the shade's reach upward`, () => {
    const { down, up } = liftReach();
    const list = rule(html, "  #tiklist.pins{");
    assert.match(list, air, "the air above the first row stays 12, the shade's reach upward");
    assert.ok(up <= 12, "the shade does not reach higher than the air above the first row");
    const foot = list.match(/--pins-foot:(\d+)px;/);
    assert.ok(foot, "the foot is written in pixels, as the shade is");
    assert.ok(Number(foot![1]) >= down, `the foot ${foot![1]} holds the shade's reach ${down}`);
    const strip = rule(html, "  #tikpins.on{");
    assert.match(strip, /padding:var\(--pins-air\) calc\(var\(--list-side\) \+ var\(--tik-inset-r\)\) var\(--pins-foot\) calc\(var\(--list-side\) \+ var\(--tik-inset-l\)\);/,
      "the strip's padding is the air above, the sides, and the foot under");
  });

  test(`${name}: no ticket moves, because the strip's bottom margin takes the whole foot back`, () => {
    const strip = rule(html, "  #tikpins.on{");
    assert.match(strip, /margin-bottom:calc\(var\(--pins-sep\) - var\(--pane-top\) - var\(--pins-foot\)( - 1px)?\)/,
      "the list starts the same gap under the strip's last row, whatever the foot");
    assert.doesNotMatch(strip, /margin-bottom:[^;]*--pins-air/, "no margin counts the old air");
    // the head's air is unchanged, so the margin above the strip is too
    assert.match(rule(html, "  #tiklist.pins{"), /margin-top:calc\(var\(--pins-sep\) - 15(px| \* var\(--u\)) - var\(--pins-air\)\)/);
  });

  test(`${name}: the strip's cap is the rows' room alone, so the foot is not cut off a strip that needs no scrolling`, () => {
    const strip = rule(html, "  #tikpins.on{");
    assert.match(strip, /max-height:calc\((var\(--list-room, 400px\) \* \.36|var\(--ch\)\*0\.26) \+ var\(--pins-air\) \+ var\(--pins-foot\)\);/);
    assert.match(strip, /overflow-x:hidden; overflow-y:auto;/, "the strip still scrolls inside its cap");
  });

  test(`${name}: the strip's air over the list's first ticket takes no touch or click, and its rows still do`, () => {
    assert.match(rule(html, "  #tikpins.on{"), /pointer-events:none;/);
    assert.match(html, /\n  #tikpins\.on > \*\{pointer-events:auto\}/, "each row, and a question card's wrapper, takes the touch");
  });

  test(`${name}: the open ticket's own rise and the ticket below are as they were`, () => {
    assert.match(html, /#tikpins > :last-child > \.trow\.on, #tikpins > \.trow\.on:last-child\{margin-bottom:-1px\}/);
    assert.match(html, /#tiklist\.pins #tiksheet \.tikpane > \.trow\.on:first-child\{margin-top:1px\}/);
  });
}

test("the shade itself is untouched: --lift keeps its two shadows and the open ticket wears it", () => {
  assert.match(TOKENS, /--lift:0 1px 2px rgba\(60,45,20,\.07\), 0 6px 18px rgba\(60,45,20,\.14\);/);
  assert.match(MAC, /\.trow\.on\{[^}]*box-shadow:var\(--lift\);/);
  assert.match(PHONE, /\.trow\.on\{transform:translateY\(-1px\); z-index:1; box-shadow:var\(--lift\)\}/);
});
