// Every close cross stands at the left end of its bar, where the card's own cross stands:
// the magic box (the board's at its top, the phone's at its foot, its expand button now at
// the right end), the folder picker (the Mac panel's tool bar, the phone's drop and the
// question about a folder), the chart picture's dialog, the links sheet, and the cards the
// onboarding page and the sign-in page draw. Checked in the sources, with no browser: the
// sheets seat each cross first by `order`, and the markup keeps its order, so the keyboard
// reaches the buttons in the order it always did.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => readFileSync(path.join(ROOT, name), "utf8");
// the declarations of the first rule whose selector is exactly `selector`, spaces squeezed
function rule(css: string, selector: string): string {
  const at = css.indexOf("\n" + selector + "{");
  assert.notEqual(at, -1, selector + " has no rule");
  const from = at + selector.length + 2;
  return css.slice(from, css.indexOf("}", from)).replace(/\s+/g, " ");
}
const before: (text: string, first: string, second: string) => boolean = (text, first, second) =>
  text.indexOf(first) !== -1 && text.indexOf(first) < text.indexOf(second);

test("every close cross stands at the left end of its bar, with the markup's order as it was", () => {
  // the magic box: the sheet seats the cross first and the expand button at the far right, on the
  // board's bar at the box's top and on the phone's at its foot (the same sheet), the buttons'
  // places in the markup unchanged, the expand button before the cross
  const sheet = read("card-tokens.css");
  assert.match(rule(sheet, ".magicbox .mbbar"), /justify-content:flex-start/);
  assert.match(rule(sheet, ".magicbox .mbclose"), /order:-1/);
  assert.match(rule(sheet, ".magicbox .mbgrow"), /margin-left:auto/);
  assert.doesNotMatch(rule(sheet, ".magicbox .mbgrow"), /margin-right:auto|[; ]order:/);
  for (const page of ["index.html", "m.html"]) {
    const html = read(page);
    assert.ok(before(html, 'class="mbgrow"', 'class="mbclose"'), page + ": the markup's order of the box's two buttons changed");
  }
  const phone = read("m.html");
  assert.ok(before(phone, '<section id="mbface" class="magicbox" aria-label="magic box">\n      <div class="mbbody"></div>\n      <div class="mbbar">', 'class="mbgrow"'), "the phone's bar is no longer at its box's foot");
  const travel = read("ts/pages/phone/8-magic-box-drawer.ts");
  assert.match(travel, /grow: \{ left: -big\("r"\) \+ "px" \}, close: \{ left: big\("l"\) \+ "px" \}/, "the phone's expanded box moves the cross to the left end");

  // the folder picker: the panel's tool bar starts with the cross, the drop's and the question's
  // title bars too; the cross stays last in the markup of the panel's bar and after the title
  const picker = read("folder-picker.css");
  assert.match(rule(picker, ".fp-x"), /order:-1/);
  assert.match(rule(picker, ".fp-titlebar"), /padding:0 14px 0 var\(--fp-gap\)/, "the drop's bar keeps the cross's inset on its left");
  assert.match(rule(picker, ".fp-a .fp-titlebar"), /padding:0 16px 0 13\.5px/);
  assert.match(rule(picker, ".fp-a .fp-tb"), /padding:0 8px 0 13\.5px/, "the panel's bar keeps the cross 13.5px in from the left");
  assert.match(rule(picker, ".fp-a .fp-tb .fp-x"), /margin-right:8px/);
  const drawn = read("ts/shared/folder-picker.ts");
  assert.match(drawn, /class="fp-title">Open a new folder<\/span>' \+ this\.cross\(\)/, "the drop's cross is no longer after its title in the markup");
  assert.match(drawn, /New folder<\/span><\/button>" \+\s*this\.cross\(\) \+ "<\/div>"/, "the panel's cross is no longer last in its bar's markup");

  // the chart picture's dialog (the Mac's home page and the phone's) and the links sheet
  assert.match(rule(read("home-widgets.css"), ".tk-shot-x"), /order:-1/);
  const graph = read("graph.css");
  assert.match(rule(graph, ".lg-close"), /order:-1/);
  assert.match(rule(graph, ".lg-head"), /padding:12px 20px 11px 16px/);

  // the onboarding card is drawn as the board's card: the cross first of the four marks, the reply
  // history at the right end, and nothing in the old order is left
  const onboarding = read("onboarding.html");
  assert.match(onboarding, /grid-template-areas:"cross moon dock sun hist"/);
  assert.match(onboarding, /topbar\.append\(x, arc, dock, sun, cardSpin, barHint, histctl\);/);
  assert.match(onboarding, /histctl\.append\(histPos, histDown, histUp\);/);
  assert.doesNotMatch(onboarding, /"hist sun dock moon cross"|--bar-tail/);

  // the sign-in page's picture of the card: the cross and the moon on the left, the arrows on the right
  const gate = read("m-gate.html");
  assert.match(gate, /\.xbtn\{order:-2\}/);
  assert.match(gate, /\.arcbtn\{order:-1\}/);
  assert.match(gate, /\.histctl\{[^}]*justify-content:flex-end/);
});
