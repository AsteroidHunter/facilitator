// The ticket list's picks from the "ticket-variety" mock (20261130), read off
// the sheets and the painters without a browser. A full ticket is 51 of the board's stage 900 high (the mock's "Ticket
// height" of 51) and the gap between two tickets 7; only the pinned strip's tickets and the question cards under their
// cards that do not wait on the reader are short; every title takes one line; no ticket names an agent; a settled ticket is
// #FFFEF5. Nothing here is an animation: the light, the spinner and the clock are not touched and are held by
// green-time-pages.test.cts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), PAGE = read("page.html"), TOKENS = read("card-tokens.css");

const rule = (html: string, head: string) => {
  const at = html.indexOf(head);
  assert.ok(at >= 0, head);
  return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " ");
};

test("the board's full ticket is 51 of the stage's 900, and the gap between two tickets 7", () => {
  assert.match(MAC, /--tik-row:calc\(var\(--ch\)\*0\.0567\); --tik-row-gap:calc\(var\(--ch\)\*0\.00778\);/);
  assert.ok(Math.abs(900 * 0.0567 - 51) < 0.1 && Math.abs(900 * 0.00778 - 7) < 0.01);
  assert.match(rule(MAC, "  .trow{"), /height:var\(--tik-row\);/);
  assert.match(rule(MAC, "  .tikpane{"), /--tik-gap:var\(--tik-row-gap\);/);
  assert.match(rule(MAC, "  #tikpins.on{"), /--tik-gap:var\(--tik-row-gap\);/);
  // the air the strip and the plus stand off is the board's own gap, as it was
  assert.match(MAC, /\n    --tik-gap:calc\(var\(--ch\)\*0\.007\);/);
  assert.match(MAC, /\.trow\.short\{height:calc\(var\(--ch\)\*0\.072\*\.62\)\}/, "a short ticket keeps the height it had");
});

test("the phone's gap between two tickets is 7, and its full and short tickets keep their heights", () => {
  assert.match(rule(PHONE, "  .tikpane{"), /--tik-gap:calc\(7 \* var\(--u\)\);/);
  assert.match(rule(PHONE, "  #tikpins.on{"), /--tik-gap:calc\(7 \* var\(--u\)\);/);
  assert.match(rule(PHONE, "  .trow{"), /height:calc\(52 \* var\(--u\)\);/);
  assert.match(PHONE, /\.trow\.short\{height:calc\(52 \* var\(--u\) \* \.62\)\}/);
});

test("the typed page's ticket is the board's full ticket, 51 of the stage's 900, 7 apart", () => {
  assert.match(rule(PAGE, "  .trow{"), /height:calc\(var\(--ch\)\*0\.0567\);/);
  assert.match(rule(PAGE, "  #tiklist{"), /gap:calc\(var\(--ch\)\*0\.00778\);/);
});

test("every title is one line cut with an ellipsis, on the board, the phone and the typed page, for a short ticket too", () => {
  for (const [name, html] of [["the board", MAC], ["the phone", PHONE], ["the typed page", PAGE]] as const) {
    assert.match(html, /\n  \.ttl\{[^}]*display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis\}/, name);
    assert.doesNotMatch(rule(html, "  .ttl{"), /-webkit-line-clamp/, `${name} keeps no two-line title rule`);
    assert.doesNotMatch(html, /\.short \.ttl/, `${name}: the short ticket's own one-line rule is gone, since every title is one line`);
  }
});

test("no list draws an agent's name on a ticket", () => {
  for (const [name, html] of [["the board", MAC], ["the phone", PHONE], ["the typed page", PAGE]] as const) {
    assert.doesNotMatch(html, /"teng"/, `${name} draws no .teng`);
    assert.doesNotMatch(html, /\.tmeta \.teng/, `${name} styles none`);
  }
  assert.doesNotMatch(MAC, /function paintTicketPane\([^)]*laneSig/, "and a change of the lane's agent redraws no ticket");
});

test("a settled ticket is #FFFEF5, with the board's edge, and no longer short", () => {
  assert.match(TOKENS, /\.trow\.queuedc\.settled\{background:#FFFEF5; border-color:var\(--line\)\}/);
  assert.doesNotMatch(MAC, /if \(settled\) short = true/);
  assert.doesNotMatch(PHONE, /\|\| settledShown\(b\)\) ?[;,]/, "the phone does not take a settled card as short");
});

test("only a pinned ticket and a nested one that does not wait on the reader are short: the painters hand short from the strip and the shape alone", () => {
  assert.match(MAC, /const r = strip && !kid \? ticketRow\(b, ages, true\) : ticketRow\(b, ages, !!kid\?\.short, false\);/);
  assert.match(PHONE, /part = phoneRow\(b, marks, age, !!kid\?\.short, false\);/);
  assert.match(PHONE, /const kid = shape\.get\(b\.id\) \|\| null, short = !kid \|\| !!kid\.short;/);
  assert.match(PHONE, /const short = !!kid\?\.short;/);
});

test("no animation was added: the sweep, the spinner and the clock rules are as they were", () => {
  // the light crosses once, on the Mac, on the class the painter sets (v0.5.205)
  assert.match(MAC, /\.trow\.working\.sweep > \.trowin::after\{/);
  assert.doesNotMatch(MAC, /\.trow\.working > \.trowin::after\{[^}]*animation/, "no light that runs over and over");
  for (const [name, html] of [["the board", MAC], ["the phone", PHONE]] as const) {
    const rows = html.slice(html.indexOf("  .trow{"), html.indexOf("  .trow{") + 400);
    assert.doesNotMatch(rows, /animation|@keyframes/, `${name}: a ticket has no animation of its own`);
  }
});
