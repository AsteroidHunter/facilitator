// The Mac board's search bar: the small glass capsule at the right end of the top
// bar that replaced the magnifier's circle. Its word is "Search", its magnifier
// stands at its right end, and it is as wide as the two are (the circles' 32px
// high, a full capsule, 14px of room at the ends, 10px between the word and the
// magnifier), so it reads as a button and not as a field to type in. A click
// opens the search panel as the magnifier did, and the panel keeps its own field
// and its own "Search your board". The phone has no search bar and no button: its Command + F opens
// the same panel (phone-search-bar.test.cts). Source checks only:
// nothing starts a browser.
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

// the mock's numbers for the bar's height and for what stands inside the capsule: shares of its 1512 by 982 window and of the bar's own
// height. the width (w, 15% of the window) was the mock's and is no longer the bar's: it is as wide as its word and magnifier
const MOCK = { windowW: 1512, windowH: 982, h: 3.26, r: 50, pad: 44, gap: 31, text: 44, icon: 47 };

test("the search bar is one glass button holding its word and then the bar's own magnifier at the right end", () => {
  assert.equal([...html.matchAll(/id="searchbtn"/g)].length, 1);
  assert.match(button, /^<button id="searchbtn" class="qn-glass" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="searchpanel">/);
  const words = button.indexOf('<span id="searchwords">Search</span>'), icon = button.indexOf("<svg");
  assert.ok(words > 0 && icon > words, "the word comes first and the magnifier after it");
  assert.ok(button.endsWith("</svg></button>"), "the magnifier is the last thing in the bar");
  // the board's own magnifier: Lucide's, 15px on the 24 unit box, the same strokes the bar's other marks draw
  assert.ok(button.includes('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/></svg>'));
  // its word names it (the magnifier is hidden from the accessibility tree), so it carries no second name and no hover label of its own
  assert.doesNotMatch(button, /aria-label|data-tip|title=/);
  assert.equal(button.match(/Search/g)!.length, 1);
  assert.doesNotMatch(button, /Search the board|Search cards/);
});

test("the panel it opens keeps its own field, its own placeholder and its own names", () => {
  assert.match(html, /<input id="searchq" type="text" placeholder="Search your board"/);
  assert.match(html, /aria-controls="searchlist" aria-label="Search your board">/);
  assert.match(html, /<div id="searchpanel" class="qn-glass" role="dialog" aria-label="Search your board">/);
  assert.match(html, /searchBtn\.addEventListener\("click", \(\) => \{ if \(searchBar\.isOpen\(\)\) searchBar\.close\(\); else if \(FOCUS\) searchBar\.open\(\); \}\);/);
  // the bar's word is the bar's alone
  const panel = html.slice(html.indexOf('<div id="searchpanel"'), html.indexOf("<!-- the settings, one group"));
  assert.doesNotMatch(panel, /<span id="searchwords">/);
});

test("it is the mock's capsule at the width of its contents: the circles' 32px high, 14px at the ends, 10px between the word and the magnifier", () => {
  const search = rule("body.focus #searchbtn");
  const px = (share: number, of: number) => Math.round(share / 100 * of);
  const high = px(MOCK.h, MOCK.windowH);   // 3.26% of 982
  assert.equal(high, 32);
  assert.equal(rule("body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)").height, high + "px", "the circles' height is the bar's");
  // no fixed width of its own (the circles' 32px is undone): the word, the magnifier and the room around and between them make it, and it
  // keeps that in every window the bar fits, giving up room only when there is none
  assert.equal(search["width"], "auto");
  assert.equal(search["flex"], "0 1 auto");
  assert.doesNotMatch(Object.values(search).join(" "), /227/);
  assert.equal(search["border-radius"], px(MOCK.r, high) + "px", "50% of its height is a full capsule");
  assert.equal(search["padding"], "0 " + px(MOCK.pad, high) + "px");
  assert.equal(search["gap"], px(MOCK.gap, high) + "px");
  // the word's face and its faint ink are one rule with the date line's, so the date line wears whatever Search wears
  assert.equal(rule("body.focus :is(#searchbtn, #dateline)")["font"], "400 " + px(MOCK.text, high) + "px/17px var(--sans)");
  assert.equal(px(MOCK.icon, high), 15, "the magnifier is the bar's 15px");
  // the words in the board's faint ink, as its placeholders are
  const words = rule("body.focus :is(#searchwords, #dateline)");
  assert.equal(words["color"], "var(--sub)");
  assert.equal(words["opacity"], ".6");
  assert.equal(search["font"], undefined, "the capsule takes its face from the shared rule, not a copy of it");
  assert.equal(rule("body.focus #searchwords")["color"], undefined, "and so does its word");
  assert.equal(rule("body.focus #searchwords")["opacity"], undefined);
});

test("it holds its width until the window leaves the bar no room, and then it alone narrows, the word cut short by an ellipsis", () => {
  const search = rule("body.focus #searchbtn"), words = rule("body.focus #searchwords");
  // it may shrink (the 1) but never grow, every other piece of the bar may not shrink: the circles, the pill's row and the faint names are flex:none
  assert.match(search["flex"], /^0 1 /);
  assert.equal(rule("body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)").flex, "none");
  assert.equal(rule("body.focus #projpill").flex, "none");
  assert.equal(rule("body.focus #tabrow").flex, "none");
  assert.equal(rule("body.focus #tabbar").flex, "none");
  // the word gives way first and keeps a line to itself; it takes no more than it needs, so the capsule is as wide as the word
  assert.equal(words["flex"], "0 1 auto");
  assert.equal(words["min-width"], "0");
  assert.equal(words["overflow"], "hidden");
  assert.equal(words["text-overflow"], "ellipsis");
  assert.equal(words["white-space"], "nowrap");
  // the least it narrows to holds the ends' room, the magnifier and the gap: the word may go, the magnifier never does
  const ends = 2 * parseFloat(search["padding"].split(" ")[1]);
  assert.equal(parseFloat(search["min-width"]), ends + 15 + parseFloat(search["gap"]));
  // it still holds the right edge's run, left of the speaker. the date line's room (#datebar) takes all the room the bar has over,
  // so the run stands at the right edge, and the capsule's margin is the speaker's, which keeps the run's even spacing, the date
  // line included: the same 8px and 3px lie before the capsule as before the speaker
  assert.equal(rule("body.focus #datebar")["flex"], "1 1 0");
  assert.equal(rule("body.focus .bar :is(#searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)")["margin-left"], "3px");
  assert.equal(rule("body.focus .bar")["gap"], "8px");
  // and nothing else sizes or places it: every rule that names it is one of these
  const named = [...sheet.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => s.includes("#searchbtn"));
  assert.deepEqual(named, [
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)",
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn):hover",
    "body.focus :is(#homeico, #searchbtn, #chimebtn, #feedbackbtn, #phonebtn) svg",
    "body.focus #searchbtn",
    "body.focus :is(#searchbtn, #dateline)",
    "body.focus .bar :is(#searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)",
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
  // the press grows it by the circles' 1.92px at any width, so across is 1 + 1.92 / its width, which the script reads off the button
  const across = (width: number) => 1 + 32 * 0.06 / width;
  assert.ok(Math.abs(across(96.36) - 1.0199) < 1e-3 && Math.abs(across(53) - 1.0362) < 1e-3);
  assert.match(html, /el\.style\.setProperty\("--press-x", String\(1 \+ GLASS_GROW \/ el\.offsetWidth\)\)/);
});

test("the phone has no search bar and no search box, only the panel Command + F opens", () => {
  assert.doesNotMatch(phone, /searchbtn|searchwords|Search the board/);
  assert.match(phone, /<div id="searchpanel" class="qn-glass" role="dialog" aria-label="Search your board">/);
  // nothing outside the top bar draws it, and the one key that opens it is Command + F
  assert.equal([...html.matchAll(/id="searchwords"/g)].length, 1, "the word stands in one place");
  assert.equal([...html.matchAll(/Search the board/g)].length, 0, "the old words are gone");
  assert.equal([...html.matchAll(/searchBar\.open\(\)/g)].length, 1, "the bar is opened from somewhere new");
});

test("the docs name the search bar, and none still says the magnifier opens the search", () => {
  const board = read(APP, "..", "docs", "board.md");
  assert.match(board, /the search bar, a small glass pill that says "Search" with a magnifier at its right end, opens the search/);
  assert.match(board, /The search bar at the right end of the Mac board's top bar, the small glass pill that says "Search", opens the search/);
  assert.doesNotMatch(board, /Search the board/);
  assert.match(board, /The bar is only as wide as its word and magnifier\./);
  assert.match(board, /a click outside, or the search bar again, closes it too/);
  for (const file of [["docs", "search.md"], ["docs", "app.md"], ["desktop", "electron", "README.md"]])
    assert.doesNotMatch(read(APP, "..", ...file), /(?:its|the) magnifier (?:opens|in the top bar|is its)/, file.join("/"));
});
