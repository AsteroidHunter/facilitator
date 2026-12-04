// The onboarding page keeps a copy of the board's look where the board's own
// rules live only inside index.html's style and so cannot be loaded. Every
// number it copies is pinned here to the board's, so a change to the board that
// the onboarding has not followed fails here. What the shared sheet
// (card-tokens.css) holds is read by both pages and needs no copy. Read as
// text, no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), "utf8");
const BOARD = read("index.html");
const OB = read("onboarding.html");
const TOKENS = read("card-tokens.css");
const SERVER = read("server.py");

test("every seat on the card's rows wears the card's own corner, not the 4px inner one", () => {
  assert.doesNotMatch(OB, /border-radius:var\(--sq\)/);
  assert.match(OB, /\.sendbtn\{[^}]*border-radius:var\(--card-corner\) !important/);
  assert.equal((OB.match(/border-radius:var\(--card-corner\)/g) || []).length >= 5, true);
});

test("the title and the ticket measures come from the shared sheet's tokens in both pages", () => {
  assert.match(TOKENS, /--card-title-px:27px; --tik-row-k:\.0567; --tik-row-gap-k:\.00778/);
  for (const page of [BOARD, OB]) {
    assert.match(page, /--title-size:calc\(var\(--card-title-px\) \* var\(--ts\)\)/);
    assert.match(page, /font:700 calc\(var\(--card-title-px\) \* var\(--ts\)\)\/1\.25/);
    assert.match(page, /--tik-row:calc\(var\(--ch\)\*var\(--tik-row-k\)\); --tik-row-gap:calc\(var\(--ch\)\*var\(--tik-row-gap-k\)\)/);
    assert.match(page, /--reply-size:calc\(18px \* var\(--ts\)\)/);
    assert.match(page, /padding-top:var\(--first-gap\)/);
    assert.match(page, /\.replyview:has\(> \.answwrap:not\(:empty\)\)\{padding-top:var\(--first-gap-panel\)\}/);
  }
  assert.doesNotMatch(OB, /30px/);
});

test("a ticket is one line with an ellipsis, with no agent name slot", () => {
  assert.match(OB, /\.ttl\{[^}]*white-space:nowrap; overflow:hidden; text-overflow:ellipsis/);
  assert.doesNotMatch(OB, /teng|-webkit-line-clamp/);
  assert.match(OB, /position:relative; flex:none; height:var\(--tik-row\);/);
  assert.match(OB, /gap:var\(--tik-gap\);\s+--tik-gap:var\(--tik-row-gap\)/);
});

test("the ticket list stands where the board's seat puts it", () => {
  const head = Number(/TICKET_BOX_HEAD = ([\d.]+)/.exec(BOARD)![1]);
  const foot = Number(/TICKET_BOX_FOOT = ([\d.]+)/.exec(BOARD)![1]);
  const bar = Number(/STAGE_BAR = (\d+)/.exec(BOARD)![1]);
  const clear = Number(/FRAME_CLEAR = (\d+)/.exec(BOARD)![1]);
  const min = Number(/MIN_TICKET_BOX = (\d+)/.exec(BOARD)![1]);
  const seat = /--tik-head:max\(([\d.]+)vh, (\d+)px\);\s+--tik-tall:max\(calc\(([\d.]+)vh - var\(--tik-head\)\), (\d+)px\)/.exec(OB);
  assert.ok(seat, "the onboarding's seat is written");
  assert.equal(Number(seat![1]), head * 100);
  assert.equal(Number(seat![2]), bar + clear);
  assert.equal(Number(seat![3]), foot * 100);
  assert.equal(Number(seat![4]), min);
  assert.match(OB, /top:var\(--tik-head\);\s+height:var\(--tik-tall\);/);
  const pane = /--pane-top:(calc\([^;]+\));/.exec(BOARD)![1];
  assert.ok(OB.includes("--pane-top:" + pane));
  assert.ok(OB.includes("calc(var(--ch)*0.0096)"));
  assert.ok(BOARD.includes("calc(var(--ch)*0.0096)"));
});

test("the paper the onboarding stands on is the board's white", () => {
  const white = /BACKGROUND_DEFAULT = "(#[0-9a-fA-F]{6})"/.exec(SERVER)![1];
  const mine = /:root\{--paper:(#[0-9a-fA-F]{6})\}/.exec(OB);
  assert.ok(mine, "the onboarding names its paper");
  assert.equal(mine![1].toLowerCase(), white.toLowerCase());
});

test("the bar's glass buttons wear the board's shadow strengths", () => {
  const stack = (page: string, from: string): string[] => {
    const at = page.indexOf(from);
    const m = /0 1px 2px -1px rgba\(0,0,0,([\d.]+)\),\s+0 1px 3px rgba\(0,0,0,([\d.]+)\),\s+0 8px 20px rgba\(0,0,0,([\d.]+)\)/.exec(page.slice(at));
    return m!.slice(1);
  };
  assert.deepEqual(stack(OB, "#obbar .qn-glass{"), stack(BOARD, "body.focus .bar .qn-glass:not(#projmenu){"));
});
