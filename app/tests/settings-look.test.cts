// The look of Settings on the Mac and the phone (the page is shared: card-tokens.css, index.html, m.html):
// the five looks the page was given and nothing past them.
//  - rows on white: no grey box under a section's rows, a faint line between them, the first row close under the bar;
//  - one typeface: the system's face for every word on the Settings page, its title included, for that page only,
//    so the feedback sheet, the Links page and the pop-ups keep the board's faces;
//  - calm controls: a 40px switch with a round knob, soft buttons with no line, 8px fields, a colour well that is a
//    soft button holding a round swatch;
//  - a quiet section list: regular weight, the chosen one semibold on a soft tint, lines from the words in the narrow list.
// And what the Text size setting reaches: no rule of the page reads --ts, so Text size does not change this page.
// The sheet is read as text. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const CSS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");

// the rules of the sheet, comments out, as selector and body
function rules(): { selector: string; body: string }[] {
  const text = CSS.replace(/\/\*[^]*?\*\//g, "");
  const found: { selector: string; body: string }[] = [];
  const pattern = /([^{}@]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text))) found.push({ selector: m[1].trim().replace(/\s+/g, " "), body: m[2].trim() });
  return found;
}
const RULES = rules();
const rule = (selector: string) => RULES.filter(r => r.selector === selector).map(r => r.body).join(";");

test("rows on white: no grey box under a section's rows, and the lines between rows are faint", () => {
  assert.equal(rule(".sp-mac .sp-box"), "", "a rule still fills or pads the box under the rows");
  assert.doesNotMatch(CSS, /\.sp-mac\[data-narrow\] \.sp-box\{/, "the narrow box still has its own padding");
  assert.match(rule(".sp-mac .sp-box .setrow + .setrow, .sp-mac .sp-box .setprofile + .setrow"), /border-top:1px solid rgba\(0,0,0,\.07\)/);
  assert.match(rule(".sp-mac .sp-box .setact"), /border-top:1px solid rgba\(0,0,0,\.07\)/);
  // a section's first row stands close under the bar, narrow or wide
  assert.match(rule(".sp-mac .sp-panes"), /padding:10px 32px 40px/);
  assert.match(rule(".sp-mac[data-narrow] .sp-panes"), /padding:2px 20px 32px/);
});

test("one typeface: the Settings page alone is set in the system's face, with a semibold title", () => {
  const selector = ".sp-page.sp-mac:has(> .sp-body > .sp-panes)";
  const body = rule(selector);
  assert.match(body, /--sans:-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif/);
  assert.match(body, /--inter:var\(--sans\)/);
  assert.match(rule(selector + " .sp-title"), /font-weight:600/);
  // only a page that holds the panes of Settings matches: the feedback sheet and the Links page hold none
  const sheet = LOGIC.slice(LOGIC.indexOf("function feedbackOverlay"), LOGIC.indexOf("function feedbackOverlay") + 2500);
  assert.match(sheet, /"qn-glass sp-page sp-mac fb-sheet"/);
  assert.doesNotMatch(sheet, /sp-panes/, "the feedback sheet holds the Settings panes");
  assert.doesNotMatch(CSS, /\.sp-mac\{[^}]*--sans/, "the face is set on every page that wears the Settings look");
});

test("calm controls: a 40px switch with a round knob, soft buttons with no line, 8px fields", () => {
  const sw = rule('.sp-pane .setrow input[type="checkbox"]');
  assert.match(sw, /width:40px; height:24px/);
  assert.match(sw, /border-radius:12px/);
  const knob = rule('.sp-pane .setrow input[type="checkbox"]::before');
  assert.match(knob, /width:20px; height:20px; border-radius:50%/);
  assert.match(rule('.sp-pane .setrow input[type="checkbox"]:checked::before'), /translateX\(16px\)/);
  // a soft button: a faint tint of the ink, no line, a deeper tint under a pointer
  const btn = rule(".sp-btn");
  assert.match(btn, /background:color-mix\(in srgb, var\(--ink\) 6%, transparent\)/);
  assert.match(btn, /border:none; border-radius:8px/);
  assert.match(rule(".sp-btn:hover, .sp-btn:active"), /color-mix\(in srgb, var\(--ink\) 12%, transparent\)/);
  assert.match(rule(".sp-btn:disabled:hover"), /color-mix\(in srgb, var\(--ink\) 6%, transparent\)/);
  // the buttons inside rows keep a transparent edge, so their size is what it was
  assert.match(rule(".setapprovedlist .sp-btn"), /border:var\(--edge\) solid transparent/);
  assert.match(rule(".agentsignin"), /border:var\(--edge\) solid transparent/);
  // fields: 8px corners, a warm 14 percent edge, the ink's edge while typed in
  assert.match(rule(".sp-pane .setrow .setfield"), /border:var\(--edge\) solid rgba\(33,29,23,\.14\); border-radius:8px/);
  assert.match(rule(".sp-pane .setrow .setfield:focus"), /border-color:var\(--ink\)/);
  assert.match(rule(".sp-panes .fbta"), /border-radius:8px/);
  assert.match(rule(".sp-mac .sp-panes .fbta:focus"), /border-color:var\(--ink\)/);
  // the colour well on the Mac's Appearance: a soft button holding a ringed round swatch and a down mark
  const well = /#bgpick\{[^}]*\}/.exec(MAC)![0];
  assert.match(well, /width:49px; height:30px/);
  assert.match(well, /border-radius:8px/);
  assert.match(well, /color-mix\(in srgb, var\(--ink\) 6%, transparent\)/);
  assert.match(MAC, /#bgpick::-webkit-color-swatch\{[^}]*border-radius:50%/);
  // the phone has no colour well: its page does not carry the rule
  assert.doesNotMatch(PHONE, /#bgpick\{/);
});

test("a quiet section list: regular weight, the chosen one semibold on a soft tint, lines from the words when narrow", () => {
  assert.match(rule(".sp-item"), /font:400 14px\/1\.3 var\(--sans\)/);
  assert.match(rule(".sp-mac .sp-item.on"), /background:color-mix\(in srgb, var\(--ink\) 6%, #fff\); font-weight:600/);
  assert.match(rule(".sp-mac .sp-item"), /border-radius:8px/);
  assert.match(rule(".sp-mac[data-narrow] .sp-item.on"), /background:none; font-weight:400/, "the narrow list marks a chosen section");
  const line = rule(".sp-mac[data-narrow] .sp-item::after");
  assert.match(line, /left:47px; right:0; bottom:0; height:1px/);
  assert.match(line, /background:rgba\(0,0,0,\.07\)/);
});

test("Text size does not reach the Settings page: no rule of the page reads --ts", () => {
  const reads = RULES.filter(r => /--ts\b/.test(r.body)).map(r => r.selector);
  assert.ok(reads.length > 0, "nothing reads --ts any more: the check is looking at the wrong thing");
  for (const selector of reads) assert.doesNotMatch(selector, /\.sp-|\.setrow|\.setlabel|\.sethelp|\.setfield|\.setpick/, selector + " reads --ts");
});
