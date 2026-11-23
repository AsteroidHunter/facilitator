// Every close cross stands at the left end of its bar, where the card's own cross stands:
// the magic box (the board's at its top, the phone's at its foot, its expand button now at
// the right end), the folder picker (the Mac panel's tool bar, the phone's drop and the
// question about a folder), the chart picture's dialog, the links sheet, the small card, the
// copy sheet over the magic box, the cards the onboarding page and the sign-in page draw, and
// the Mac app's terminal panel and find field. Checked in the sources, with no browser. Each
// cross is first in its bar's markup too, so the keyboard reaches it first, as the eye does,
// and no sheet reseats it with `order` (the sign-in page's picture of a card, which takes no
// taps and no keys, is the one exception).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");
const desktop: (name: string) => string = name => readFileSync(path.join(ROOT, "..", "desktop", name), "utf8");
// the declarations of the first rule whose selector is exactly `selector` at a line's start
// (after the page's own indent, if any), spaces squeezed
function rule(css: string, selector: string): string {
  const found = new RegExp("\\n *" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{").exec(css);
  assert.ok(found, selector + " has no rule");
  const from = found.index + found[0].length;
  return css.slice(from, css.indexOf("}", from)).replace(/\s+/g, " ");
}
const before: (text: string, first: string, second: string) => boolean = (text, first, second) =>
  text.indexOf(first) !== -1 && text.indexOf(first) < text.indexOf(second);

test("the magic box's cross is first on its bar, on the board and the phone, and its expand button is at the right end", () => {
  const sheet = read("card-tokens.css");
  assert.match(rule(sheet, ".magicbox .mbbar"), /justify-content:flex-start/);
  assert.match(rule(sheet, ".magicbox .mbgrow"), /margin-left:auto/);
  assert.doesNotMatch(rule(sheet, ".magicbox .mbclose") + rule(sheet, ".magicbox .mbgrow"), /margin-right:auto|[; ]order:/);
  for (const page of ["index.html", "m.html"])
    assert.ok(before(read(page), 'class="mbclose"', 'class="mbgrow"'), page + ": the cross is not first in the box's bar");
  const phone = read("m.html");
  assert.ok(before(phone, '<section id="mbface" class="magicbox" aria-label="magic box">\n      <div class="mbbody"></div>\n      <div class="mbbar">', 'class="mbclose"'),
    "the phone's bar is no longer at its box's foot");
  const travel = read("ts/pages/phone/8-magic-box-drawer.ts");
  assert.match(travel, /grow: \{ left: -big\("r"\) \+ "px" \}, close: \{ left: big\("l"\) \+ "px" \}/, "the phone's expanded box moves the cross to the left end");
  // the copy sheet over the box: the cross at the left end of its row, Copy at the right
  assert.match(rule(sheet, ".magicbox .mbcopyrow"), /justify-content:space-between/);
  assert.match(read("ts/shared/card-logic.ts"), /row\.append\(away, go\);/);
});

test("the folder picker's cross is first on each of its bars", () => {
  const picker = read("folder-picker.css");
  assert.doesNotMatch(rule(picker, ".fp-x"), /[; ]order:/);
  assert.match(rule(picker, ".fp-titlebar"), /padding:0 14px 0 var\(--fp-gap\)/, "the question's bar keeps the cross's inset on its left");
  assert.match(rule(picker, ".fp-c .fp-top > .fp-x"), /grid-column:1; justify-self:start/, "the drop's cross is at the left end of its bar");
  assert.match(rule(picker, ".fp-a .fp-titlebar"), /padding:0 16px 0 13\.5px/);
  assert.match(rule(picker, ".fp-a .fp-tb"), /padding:0 8px 0 13\.5px/, "the panel's bar keeps the cross 13.5px in from the left");
  assert.match(rule(picker, ".fp-a .fp-tb .fp-x"), /margin-right:8px/);
  const drawn = read("ts/shared/folder-picker.ts");
  assert.match(drawn, /'<div class="fp-top">' \+ this\.cross\(\) \+ this\.seg\(\)/, "the drop");
  assert.match(drawn, /'<div class="fp-titlebar">' \+ this\.cross\(\) \+ '<span class="fp-title">' \+ esc\(TRUST\.title\)/, "the question about a folder");
  assert.match(drawn, /'<div class="fp-tb">' \+ this\.cross\(\) \+\s*this\.ib\("up"/, "the panel's tool bar");
  assert.equal((drawn.match(/this\.cross\(\)/g) || []).length, 3, "a cross left somewhere else");
});

test("the chart picture's dialog and the links sheet start with their cross", () => {
  assert.doesNotMatch(rule(read("home-widgets.css"), ".tk-shot-x"), /[; ]order:/);
  assert.match(read("ts/shared/home-widgets.ts"), /head\.appendChild\(cross\);\n\s*head\.appendChild\(title\);\n\s*head\.appendChild\(pill\);/);
  const graph = read("graph.css");
  assert.doesNotMatch(rule(graph, ".lg-close"), /[; ]order:/);
  assert.match(rule(graph, ".lg-head"), /padding:12px 20px 11px 16px/);
  assert.match(read("ts/shared/graph.ts"), /head\.append\(cross\(close\), title, count, tools\);/);
});

test("the small card wears its chips at its top left, in the large card's order", () => {
  const html = read("index.html");
  const at = (cls: string) => Number(new RegExp(`#magic2 \\.${cls}\\{position:absolute; top:9px; left:(\\d+)px`).exec(html)?.[1]);
  assert.deepEqual(["mx", "marc", "mdock", "msun"].map(at), [9, 34, 59, 84]);
  assert.doesNotMatch(html, /#magic2 \.m(x|arc|dock|sun)\{[^}]*right:/, "a chip still seated from the right");
  // the name under the chips' row (16px, 9px down, and as much air again), at the card's left edge
  assert.match(rule(html, "#magic2 .mtitle"), /margin-top:25px/);
  assert.doesNotMatch(rule(html, "#magic2 .mtitle"), /padding-(left|right)/);
  assert.match(read("ts/pages/board/5-board.ts"), /box\.append\(x, arc, dock, sun, title, answwrap, reply, sentwrap, compose\);/);
});

test("the onboarding card and the sign-in page's picture read as the board's card does", () => {
  const onboarding = read("onboarding.html");
  assert.match(onboarding, /grid-template-areas:"cross moon dock sun hist"/);
  assert.match(onboarding, /topbar\.append\(x, arc, dock, sun, cardSpin, barHint, histctl\);/);
  assert.match(onboarding, /histctl\.append\(histPos, histDown, histUp\);/);
  assert.doesNotMatch(onboarding, /"hist sun dock moon cross"|--bar-tail/);
  const gate = read("m-gate.html");
  assert.match(gate, /\.xbtn\{order:-2\}/);
  assert.match(gate, /\.arcbtn\{order:-1\}/);
  assert.match(gate, /\.histctl\{[^}]*justify-content:flex-end/);
});

test("the Mac app's terminal panel and find field start with their cross", () => {
  const terminal = desktop("shared/terminal/terminal.html");
  assert.ok(before(terminal, 'id="hide"', 'id="tabs"') && before(terminal, 'id="add"', 'id="grow"'), "the terminal's bar is not red, pills, plus, green");
  const css = desktop("shared/terminal/terminal.css");
  assert.match(rule(css, "#grow"), /margin-left:auto/);
  assert.doesNotMatch(rule(css, "#hide"), /margin-left:auto/);
  const find = desktop("electron/src/find/find.html");
  assert.match(find, /<form id="bar" autocomplete="off">\n  <button id="close" type="button" title="Close \(Escape\)" aria-label="Close">&#x2715;<\/button>\n  <input id="text"/);
});
