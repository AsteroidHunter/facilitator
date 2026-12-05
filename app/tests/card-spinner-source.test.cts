// Shared spinner rules, checked without a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const ROOT = path.resolve(__dirname, "..");

test("the spinner's sheet rules carry no pixel number, no colour of their own and no accent", async () => {
  const css = await readFile(path.join(ROOT, "card-tokens.css"), "utf8");
  const from = css.indexOf(".cardspin{");
  assert.notEqual(from, -1, "the .cardspin rule is missing");
  const fadeRule = ".topbar:has(> .cardspin.on) .sunbtn svg{opacity:0}";
  const last = css.indexOf(fadeRule, from);
  assert.notEqual(last, -1, "the sun's fade rule is missing");
  // the colon's off look (.colon.off) stands among them: it is the clock's own ink at 12 percent, not the spinner's colour
  const rules = css.slice(from, last + fadeRule.length).replace(/\.colon\.off\{[^}]*\}/g, "");
  assert.doesNotMatch(rules, /\d\s*px/, "a pixel number is written in the spinner's rules");
  assert.doesNotMatch(rules, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|color-mix\(/, "the spinner names a colour of its own");
  assert.doesNotMatch(rules, /--accent|purple|violet/i, "the spinner's rules use the accent");
  const used = new Set([...rules.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]));
  // --green: the clock's working green (.cardspin.timed). the rest are the clock's own seat in doing: its size, its lift and the marks' sizes and ink it is placed by
  const allowed = new Set(["--cardspin-s", "--spin-fade", "--gentle", "--ink", "--mono", "--green", "--clock-size", "--clock-rsb", "--clock-lift",
    "--bar-sq", "--m-sun", "--gap-ink", "--clock-lsb"]);
  for (const name of used) assert.ok(allowed.has(name), `the spinner's rules use ${name}`);
  assert.match(rules, /\.cardspin\{[^}]*color:var\(--ink\)/, "the spinner is not in the ink colour");
  assert.match(rules, /\.cardspin::before\{[^}]*width:var\(--cardspin-s\); height:var\(--cardspin-s\);\s*font:600 var\(--cardspin-s\)\/var\(--cardspin-s\) var\(--mono\)/);
  assert.match(rules, /transition:opacity var\(--spin-fade\) var\(--gentle\)/);
  assert.match(rules, /\.topbar > \.cardspin\{grid-area:sun; align-self:center; justify-self:start; width:var\(--bar-sq\); margin:var\(--m-sun\)\}/, "the spinner does not stand in the sun's cell");
  assert.match(rules, /\.sunbtn svg\{transition:opacity var\(--spin-fade\) var\(--gentle\)\}/);
  assert.doesNotMatch(rules, /transform/, "the spinner's glyph is moved off the sun's mark");
  assert.doesNotMatch(css, /histrun/, "the run the spinner once stood in is still in the sheet");
});

test("the marks and the spinner are named once, in the sheet, and never again on a page", async () => {
  const css = await readFile(path.join(ROOT, "card-tokens.css"), "utf8");
  const count: (pattern: RegExp) => number = pattern => (css.match(pattern) || []).length;
  assert.equal(count(/--bar-mark:\s*10px;/g), 1, "the marks are not 10px, written once");
  assert.equal(count(/--cardspin-s:\s*11px;/g), 1, "the spinner is not 11px, written once");
  assert.equal(count(/--cross-weight:\s*calc\(1\.2 \/ 9\);/g), 1, "the cross's proportion is not written once");
  assert.equal(count(/--cross-t:\s*calc\(var\(--bar-mark\) \* var\(--cross-weight\)\);/g), 1, "the cross's thickness is not worked out from the mark and its proportion");
  assert.doesNotMatch(css, /--cardspin-s:\s*var\(/, "the spinner's size is tied to another size");
  for (const name of ["index.html", "m.html"]) {
    const html = await readFile(path.join(ROOT, name), "utf8");
    // the phone page may draw the shared sizes at the rest scale, from the sheet's own number, and no more
    const own = html.replace(/--(bar-mark|cardspin-s):calc\(var\(--full-\1\) \* var\(--rest\)\);/g, "")
      .replace(/--cross-t:calc\(var\(--bar-mark\) \* var\(--cross-weight\)\);/g, "");
    assert.doesNotMatch(own, /--(bar-mark|cardspin-s|cross-t|cross-weight)\s*:/, `${name} sets one of the shared sizes itself`);
    // a rule, not a comment: the phone's server-down screen names the sheet's
    // .cardspin in the comment over its own written-out copy
    const rules = html.replace(/<style>[\s\S]*?<\/style>/g, sheet => sheet.replace(/\/\*[\s\S]*?\*\//g, ""));
    assert.doesNotMatch(rules, /\.cardspin\s*[{,:]/, `${name} carries a rule for the spinner of its own`);
    assert.doesNotMatch(html, /histrun/, `${name} still has the run the spinner once stood in`);
    assert.match(html, /:is\(\.arcbtn, \.sunbtn, \.dockbtn\) svg\{width:calc\(var\(--bar-mark\) \* var\(--chip-scale\)\); height:calc\(var\(--bar-mark\) \* var\(--chip-scale\)\)\}/, `${name}: the sun, the cloud and the moon are not sized by the mark size and the chip scale`);
    assert.match(html, /width:var\(--bar-mark\); height:var\(--cross-t\);/, `${name}: the cross is not drawn from the mark size and its thickness`);
  }
});

test("both pages build the spinner after the four chips, the arrows last, and seat the spinner in the sun's cell", async () => {
  const board = await readFile(path.join(ROOT, "index.html"), "utf8");
  assert.match(board, /topbar\.appendChild\(x\);[^]*topbar\.appendChild\(arc\);\s*const dock = dockChip\("dockbtn", b.id\);\s*topbar\.appendChild\(dock\);\s*const sun = sunChip\("sunbtn", b.id\);\s*topbar\.appendChild\(sun\);\s*(\/\/[^\n]*\n\s*)*topbar\.appendChild\(cardSpin\);\s*(\/\/[^\n]*\n\s*)*topbar\.appendChild\(histctl\);/, "index.html: the bar is not the cross, the moon, the cloud, the sun, the spinner and the arrows, in that order");
  const phone = await readFile(path.join(ROOT, "m.html"), "utf8");
  assert.match(phone, /const cardSpin = makeCardSpinner\(\);\s*topbar\.append\(x, arc, dock, sun, cardSpin, histctl\);/, "m.html: the bar is not the cross, the moon, the cloud, the sun, the spinner and the arrows, in that order");
  assert.match(phone, /grid-template-areas:"cross moon dock sun hist"/, "m.html: the bar has no cell for the sun");
  assert.match(board, /grid-template-areas:"cross moon dock sun hist"/, "index.html: the bar has no cell for the sun");
  for (const [name, html] of [["index.html", board], ["m.html", phone]]) {
    assert.match(html, /setCardSpinner\(el\.cardSpin, cardSpinning\(b\), ticketPaused\(b\)\)/, `${name}: the spinner is not driven by the shared rule`);
  }
  const page = await readFile(path.join(ROOT, "page.html"), "utf8");
  assert.doesNotMatch(page, /cardspin|cardSpin/, "page.html must not change");
});

// a green card can stand in Docked, Deferred or Done, where the person put it
// while the work runs, and there the sun is the way back to Doing: the spinner
// takes the seat of the faded chip of the card's own section instead, whose
// mark makes way for it, and the sun keeps its mark. the bar builds the moon
// and the cross after the spinner, so the spinner is lifted over those two
test("a green card in Docked, Deferred or Done keeps its sun, and its spinner takes its own section's seat", async () => {
  const css = await readFile(path.join(ROOT, "card-tokens.css"), "utf8");
  const seat = (chip: string) => new RegExp(`\\.topbar:has\\(> \\.${chip}\\[aria-disabled="true"\\]\\) > \\.cardspin\\{([^}]*)\\}`);
  assert.match(css.match(seat("dockbtn"))?.[1] || "", /grid-area:dock/, "a green docked card's spinner is not in the cloud's seat");
  for (const [chip, cell] of [["arcbtn", "moon"], ["xbtn", "cross"]]) {
    const rule = css.match(seat(chip))?.[1] || "";
    assert.match(rule, new RegExp(`grid-area:${cell}`), `a green card in the ${cell}'s section keeps its spinner in the sun's seat`);
    assert.match(rule, /z-index:1/, `the spinner in the ${cell}'s seat is drawn under its chip`);
  }
  assert.match(css, /\.topbar:has\(> \.cardspin\.on\) :is\(\.dockbtn, \.arcbtn\)\[aria-disabled="true"\] svg\{opacity:0\}/,
    "the cloud's or the moon's mark does not make way for the spinner");
  assert.match(css, /\.topbar:has\(> \.cardspin\.on\) \.xbtn\[aria-disabled="true"\]::before,\s*\.topbar:has\(> \.cardspin\.on\) \.xbtn\[aria-disabled="true"\]::after\{opacity:0\}/,
    "the cross does not make way for the spinner");
  const hide = css.indexOf(".topbar:has(> .cardspin.on) .sunbtn svg{opacity:0}");
  const keep = css.indexOf('.topbar:has(> :is(.dockbtn, .arcbtn, .xbtn)[aria-disabled="true"]) .sunbtn svg{opacity:1}');
  assert.ok(keep !== -1, "the sun loses its mark on a green card in Docked, Deferred or Done");
  assert.ok(hide < keep, "the sun's mark comes back before the rule that hides it, which weighs the same");
});

// the history arrows stand at the bar's right edge as the cross stands at its left: --hist-edge, written
// once in the sheet from the cross's own edge, is the bar's right padding on both pages, so the up arrow's
// drawn edge is as far from the right edge as the cross's drawn edge is from the left. the cross's edge is
// 3.5% of the card's width (--edge-share of --bar-w, which each page gives as the card's width), never a px
test("the arrows hug the right edge as the four marks hug the left, one value in the sheet and both pages' bars use it", async () => {
  const css = await readFile(path.join(ROOT, "card-tokens.css"), "utf8");
  assert.equal((css.match(/--edge-share:\.035;/g) || []).length, 1, "the share of the card's width the cross is drawn in from the left is not 3.5%, written once");
  assert.equal((css.match(/--cross-edge:calc\(var\(--bar-w\) \* var\(--edge-share\)\);/g) || []).length, 1,
    "the cross's drawn edge from the bar's left edge is not that share of the card's width, written once");
  assert.equal((css.match(/--hist-edge:calc\(var\(--cross-edge\) - var\(--bar-lead, 0px\) - \(var\(--hist-cell\) - var\(--hist-glyph-w\)\) \/ 2 - var\(--hist-ink-r\)\);/g) || []).length, 1,
    "the arrows' edge is not the cross's, less the arrow's own room, written once");
  assert.equal((css.match(/--hist-ink-r:\.25px;/g) || []).length, 1, "the chevron's round end past its path is not written once");
  assert.equal((css.match(/--lead-half:min\(var\(--half\), 9px\); --pad-l:calc\(var\(--cross-edge\) - var\(--lead-half\)\);/g) || []).length, 1,
    "the bar's left padding is not the cross's edge less half a gap (9px at most), written once");
  for (const name of ["index.html", "m.html"]) {
    const html = await readFile(path.join(ROOT, name), "utf8");
    assert.match(html, /padding:0 var\(--hist-edge\) 0 var\(--pad-l\);/, `${name}: the bar's padding is not the arrows' edge and the cross's`);
    assert.doesNotMatch(html, /padding:0 var\(--pad-x\) 0 calc\(var\(--bar-tail\)|padding:0 calc\(var\(--pad-x\)\*2\/3\) 0 calc\(var\(--bar-tail\)/, `${name}: the bar still holds the arrows in from the right by the card's side padding`);
    assert.doesNotMatch(html, /--bar-tail:/, `${name}: the cross's edge is still a px value of its own`);
    // the card's width: the Mac's pane is --frame-w wide, the phone's bar is as wide as its card
    const bar = html.match(/--bar-w:([^;]+);/);
    assert.ok(bar && bar[1] === (name === "index.html" ? "var(--frame-w)" : "100%"), `${name}: the bar's --bar-w is ${bar && bar[1]}, not the card's width`);
  }
});

// a clock takes more room than the mark it stands in, so the marks on its right slide to their places when it
// comes, goes or gains a digit, over 440ms on the sheet's --gentle curve, and never jump
test("the marks beside the clock slide, on the sheet's own curve, when the clock comes, goes or grows", async () => {
  const css = await readFile(path.join(ROOT, "card-tokens.css"), "utf8");
  const js = await readFile(path.join(ROOT, "card-logic.js"), "utf8");
  const curve = css.match(/--gentle:(cubic-bezier\([^)]*\));/)?.[1];
  assert.ok(curve, "the sheet has no --gentle curve");
  assert.match(js, /const TOP_SLIDE_MS = 440;/, "the slide is not 440ms");
  assert.ok(js.includes(`const TOP_SLIDE_EASE = "${curve}";`), "the slide is not on the sheet's own curve");
  const slide = js.slice(js.indexOf("function slideTopMarks("), js.indexOf("function cardPaint("));
  assert.match(slide, /translate: by \+ "px 0" \}, \{ translate: "0 0" \}/, "a mark does not slide on its own translate, from where it was drawn to its place");
  assert.match(slide, /prefers-reduced-motion: reduce/, "reduced motion gets a slide");
  assert.match(js, /const TOP_MARKS = ":scope > \.xbtn, :scope > \.arcbtn, :scope > \.dockbtn, :scope > \.sunbtn";/, "the four marks of the bar are not the ones that slide");
  // the places the room changes: a clock showing and replaced by one of another width (cardPaint),
  // and a clock turned on or off (setCardSpinner)
  const paint = js.slice(js.indexOf("function cardPaint("), js.indexOf("function spinShown("));
  assert.match(paint, /\(spin\.dataset\.f \|\| ""\)\.length !== text\.length/, "a digit gained at ten hours does not slide the marks");
  assert.match(paint, /if \(room\) slideTopMarks\(spin, paint\); else paint\(\);/, "a changed clock is not painted through the slide");
  const turn = js.slice(js.indexOf("function setCardSpinner("), js.indexOf("// ---- quick notes"));
  assert.match(turn, /if \(spin\.classList\.contains\("timed"\)\) slideTopMarks\(spin, turn\); else turn\(\);/, "a clock turned on or off does not slide the marks");
});
