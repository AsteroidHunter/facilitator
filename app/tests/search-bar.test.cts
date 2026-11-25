// The Mac board's search bar: the glass capsule at the right end of the top bar
// that replaced the magnifier's circle. Its words are "Search the board", its
// magnifier stands at its right end, and its sizes are the mock's for the top
// bar's place (15% of a 1512px window wide, the circles' 32px high, a full
// capsule, 14px of room at the ends, 10px between the words and the magnifier).
// A click opens the search panel as the magnifier did, and the panel keeps its
// own field and its own "Search cards". The phone has no search bar. Source
// checks only: nothing starts a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const APP = path.join(__dirname, "..");
const read: (...parts: string[]) => string = (...parts) => readFileSync(path.join(...parts), "utf8");
const html = read(APP, "index.html");
const phone = read(APP, "m.html");
const sheet = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
// the declarations of every rule written for exactly this selector, joined
const rule: (selector: string) => Record<string, string> = selector => {
  const found: Record<string, string>[] = [];
  for (const m of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    found.push(Object.fromEntries(m[2].split(";").filter(d => d.includes(":")).map(d => {
      const i = d.indexOf(":");
      return [d.slice(0, i).trim(), d.slice(i + 1).replace(/\s+/g, " ").trim()];
    })));
  }
  assert.ok(found.length, selector + " has no rule");
  return Object.assign({}, ...found);
};
const bar = html.slice(html.indexOf('<div class="bar">'), html.indexOf("<!-- the pill's list"));
const button = bar.slice(bar.indexOf('<button id="searchbtn"'), bar.indexOf("</button>", bar.indexOf('<button id="searchbtn"')) + "</button>".length);

// the mock's numbers for the top bar's place: shares of its 1512 by 982 window and of the bar's own height
const MOCK = { windowW: 1512, windowH: 982, w: 15, h: 3.26, r: 50, pad: 44, gap: 31, text: 44, icon: 47 };

test("the search bar is one glass button holding its words and then the bar's own magnifier at the right end", () => {
  assert.equal([...html.matchAll(/id="searchbtn"/g)].length, 1);
  assert.match(button, /^<button id="searchbtn" class="qn-glass" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="searchpanel">/);
  const words = button.indexOf('<span id="searchwords">Search the board</span>'), icon = button.indexOf("<svg");
  assert.ok(words > 0 && icon > words, "the words come first and the magnifier after them");
  assert.ok(button.endsWith("</svg></button>"), "the magnifier is the last thing in the bar");
  // the board's own magnifier: Lucide's, 15px on the 24 unit box, the same strokes the bar's other marks draw
  assert.ok(button.includes('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/></svg>'));
  // its words name it, so it carries no second name and no hover label of its own
  assert.doesNotMatch(button, /aria-label|data-tip|title=/);
  assert.equal(button.match(/Search the board/g)!.length, 1);
});

test("the panel it opens keeps its own field, its own placeholder and its own names", () => {
  assert.match(html, /<input id="searchq" type="text" placeholder="Search cards"/);
  assert.match(html, /aria-controls="searchlist" aria-label="Search cards">/);
  assert.match(html, /<div id="searchpanel" class="qn-glass" role="dialog" aria-label="Search cards">/);
  assert.match(html, /searchBtn\.addEventListener\("click", \(\) => \{ if \(searchOpen\) closeSearch\(\); else openSearch\(\); \}\);/);
  // the bar's words are the bar's alone
  const panel = html.slice(html.indexOf('<div id="searchpanel"'), html.indexOf("<!-- the settings, one group"));
  assert.doesNotMatch(panel, /Search the board/);
});

test("it is the mock's capsule: 227px, the circles' 32px high, 14px at the ends, 10px between the words and the magnifier", () => {
  const search = rule("body.focus #searchbtn");
  const px = (share: number, of: number) => Math.round(share / 100 * of);
  const high = px(MOCK.h, MOCK.windowH);   // 3.26% of 982
  assert.equal(high, 32);
  assert.equal(rule("body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)").height, high + "px", "the circles' height is the bar's");
  assert.equal(search["flex"], "0 1 " + px(MOCK.w, MOCK.windowW) + "px", "15% of a 1512px window, giving up room only when there is none");
  assert.equal(search["border-radius"], px(MOCK.r, high) + "px", "50% of its height is a full capsule");
  assert.equal(search["padding"], "0 " + px(MOCK.pad, high) + "px");
  assert.equal(search["gap"], px(MOCK.gap, high) + "px");
  assert.equal(search["font"], "400 " + px(MOCK.text, high) + "px/17px var(--sans)");
  assert.equal(px(MOCK.icon, high), 15, "the magnifier is the bar's 15px");
  // the words in the board's faint ink, as its placeholders are
  const words = rule("body.focus #searchwords");
  assert.equal(words["color"], "var(--sub)");
  assert.equal(words["opacity"], ".6");
});

test("in a narrower window it alone narrows, the words are cut short by an ellipsis, and nothing moves or re-centres", () => {
  const search = rule("body.focus #searchbtn"), words = rule("body.focus #searchwords");
  // it may shrink (the 1), every other piece of the bar may not: the circles, the pill's row and the faint names are flex:none
  assert.match(search["flex"], /^0 1 /);
  assert.equal(rule("body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)").flex, "none");
  assert.equal(rule("body.focus #projpill").flex, "none");
  assert.equal(rule("body.focus #tabrow").flex, "none");
  assert.equal(rule("body.focus #tabbar").flex, "none");
  // the words give way first and keep a line to themselves
  assert.equal(words["flex"], "1 1 0");
  assert.equal(words["min-width"], "0");
  assert.equal(words["overflow"], "hidden");
  assert.equal(words["text-overflow"], "ellipsis");
  assert.equal(words["white-space"], "nowrap");
  // the least it narrows to holds the ends' room, the magnifier and the gap: the words may go, the magnifier never does
  const ends = 2 * parseFloat(search["padding"].split(" ")[1]);
  assert.equal(parseFloat(search["min-width"]), ends + 15 + parseFloat(search["gap"]));
  // it still holds the right edge's run, left of the speaker, whose margin keeps the run's even spacing
  assert.equal(rule("body.focus .bar #searchbtn")["margin-left"], "auto");
  assert.equal(rule("body.focus .bar :is(#chimebtn, #feedbackbtn, #phonebtn, #setbtn)")["margin-left"], "3px");
  assert.equal(rule("body.focus .bar")["gap"], "8px");
  // and nothing else sizes or places it: every rule that names it is one of these
  const named = [...sheet.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => s.includes("#searchbtn"));
  assert.deepEqual(named, [
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)",
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn):hover",
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn) svg",
    "body.focus .bar #searchbtn",
    "body.focus #searchbtn",
    "body.focus.searchopen #searchbtn",
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn, #projpill).pressed",
    "body.focus #searchbtn.pressed",
  ]);
});

test("it is pressed as the glass is: whiter and a little larger, held while the search is open", () => {
  assert.equal(rule("body.focus #searchbtn.pressed")["transform"], "scale(var(--press-x, 1.06), 1.06)");
  assert.equal(rule("body.focus.searchopen #searchbtn")["color"], "var(--ink)");
  assert.equal(rule("body.focus.searchopen #searchbtn")["--qn-tint"], ".95");
  assert.equal(rule("body.focus.searchopen #searchbtn")["--qn-edge"], "3");
  // the press the mock shows: the width grows by the circles' 1.92px, so across is 1 + 1.92 / 227
  const across = 1 + 32 * 0.06 / 227;
  assert.ok(Math.abs(across - (1 + 0.06 * (MOCK.h / 100 * MOCK.windowH) / (MOCK.w / 100 * MOCK.windowW))) < 1e-3);
  assert.match(html, /el\.style\.setProperty\("--press-x", String\(1 \+ GLASS_GROW \/ el\.offsetWidth\)\)/);
});

test("the phone has no search bar, no search panel and no search box", () => {
  assert.doesNotMatch(phone, /searchbtn|searchwords|searchpanel|Search the board/);
  // nothing outside the top bar draws it, and no key opens it
  assert.equal([...html.matchAll(/Search the board/g)].length, 1, "the words stand in one place");
  assert.equal([...html.matchAll(/openSearch\(\)/g)].length, 2, "openSearch is called from somewhere new");
});

test("the docs name the search bar, and none still says the magnifier opens the search", () => {
  const board = read(APP, "..", "docs", "board.md");
  assert.match(board, /the search bar, a glass pill that says "Search the board" with a magnifier at its right end, opens the search/);
  assert.match(board, /The search bar at the right end of the Mac board's top bar, the glass pill that says "Search the board", opens the search/);
  assert.match(board, /a click outside, or the search bar again, closes it too/);
  for (const file of [["docs", "search.md"], ["docs", "app.md"], ["desktop", "electron", "README.md"]])
    assert.doesNotMatch(read(APP, "..", ...file), /(?:its|the) magnifier (?:opens|in the top bar|is its)/, file.join("/"));
});
