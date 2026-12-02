// The Mac board's top row carries the date as one line ("3:47:47 PM  Tue, Dec 1st"), just left of the
// search bar, and the ticket list stands 73.4 percent of the window's height tall with its middle on the
// card's middle. Source checks, and the real functions run in a fake page: nothing starts a browser.
//
// What it guards:
//   - the old three-line block (#clockbox and its day, time and date lines) is gone from the page, its
//     region, its saved-layout lists and its drag limits, and the one line stands in the top bar between
//     the project names and the search bar
//   - the line wears Search's own look by sharing its rule (font, colour, faintness), so a change to how
//     Search looks is the date's too, and it stands the same distance from the search bar as the buttons
//     stand from each other, from the bar's own gap and margin and no number of its own
//   - the line is cut off whole, not part of it, when the room for it is short, and it is the board's
//     alone, as the clock on the stage was: the home page, a blank page and a new tab choosing its folder
//     show none of it, and it goes on the stage's own fade
//   - tickClock writes the time and then the short day and date, ordinals and 12 o'clock included
//   - seatTicketBox puts the list at its share of the window's height with its middle on the card's, keeps
//     it inside the window and a star row above the Spotify box when that stands under it, leaves a list
//     arranged by hand alone, and is lifted off for the fit's measure
//   - a seated list taken in hand by a drag or a resize is saved with both its place and its size
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.join(__dirname, "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const DOCS = fs.readFileSync(path.join(ROOT, "..", "docs", "board.md"), "utf8");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const sheet = [...HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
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
function line(start: string) {
  const at = HTML.indexOf("\n" + start);
  assert.ok(at >= 0, "found: " + start);
  return HTML.slice(at + 1, HTML.indexOf("\n", at + 1));
}
function fnSource(signature: string) {
  const start = HTML.indexOf("\n" + signature) + 1;
  assert.ok(start > 0, "function not found: " + signature);
  let depth = 0, i = HTML.indexOf("{", start);
  for (; i < HTML.length; i++) {
    if (HTML[i] === "{") depth++;
    else if (HTML[i] === "}" && --depth === 0) return HTML.slice(start, i + 1);
  }
  throw new Error("unbalanced braces after " + signature);
}
const bar = HTML.slice(HTML.indexOf('<div class="bar">'), HTML.indexOf("<!-- the pill's list"));

test("the three-line clock is gone from the page, its region and its limits; one line stands in the top bar", () => {
  assert.doesNotMatch(HTML, /clockbox|id="ck-(day|time|date)"|--clock-[xywh]:/, "no trace of the old block in the page");
  assert.doesNotMatch(LOGIC, /clockbox/, "nor in the drag limits");
  const at = (needle: string) => bar.indexOf(needle);
  assert.ok(at('<span id="datebar"') > at('id="boardname"') && at('<span id="datebar"') < at('<button id="searchbtn"'),
    "the line stands between the project names and the search bar");
  assert.match(bar, /<span id="datebar" aria-live="off"><span id="dateline"><span id="dl-time"><\/span><span id="dl-day"><\/span><\/span><\/span>/);
  for (const id of ["dateline", "dl-time", "dl-day", "datebar"]) assert.equal([...HTML.matchAll(new RegExp(`id="${id}"`, "g"))].length, 1, id);
  const regions = /const REGION_SEL = "([^"]+)"/.exec(HTML)![1];
  assert.ok(!regions.includes("clock"), "the line is not a region to drag, size or put away");
  // the phone page has none of it
  assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "m.html"), "utf8"), /datebar|dateline|dl-time/);
});

test("the line wears Search's own look through one shared rule, and no copy of it", () => {
  const face = rule("body.focus :is(#searchbtn, #dateline)"), ink = rule("body.focus :is(#searchwords, #dateline)");
  assert.equal(face["font"], "400 14px/17px var(--sans)");
  assert.equal(ink["color"], "var(--sub)");
  assert.equal(ink["opacity"], ".6");
  // nothing else sets the line's face: its own rules hold place and size only
  for (const selector of ["body.focus #dateline", "body.focus #datebar", "body.focus #dl-day"]) {
    const own = rule(selector);
    for (const k of ["font", "font-family", "font-size", "font-weight", "color", "opacity"])
      assert.equal(own[k], undefined, selector + " copies " + k);
  }
  const named = [...sheet.matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => /#dateline|#datebar|#dl-/.test(s));
  assert.deepEqual(named, ["body.focus #dateline", "body.focus :is(#searchbtn, #dateline)", "body.focus :is(#searchwords, #dateline)", "#datebar",
    "body.focus #datebar", "body.focus #datebar::before", "body.focus #dateline", "body.focus #dl-day",
    "body.focus:is(.home, .pageblank, .choosing) #dateline"]);
});

test("it stands the buttons' own distance from the search bar: the bar's 8px and the 3px before each button", () => {
  assert.equal(rule("body.focus .bar")["gap"], "8px");
  // the search bar takes the same 3px margin as the speaker, the bug, the phone and the squid, in the one rule
  assert.equal(rule("body.focus .bar :is(#searchbtn, #chimebtn, #feedbackbtn, #phonebtn, #setbtn)")["margin-left"], "3px");
  const room = rule("body.focus #datebar");
  // the line's room takes what the bar has over and the line stands at its right end, against that gap
  assert.equal(room["flex"], "1 1 0");
  assert.equal(room["justify-content"], "flex-end");
  assert.equal(room["margin-right"], undefined, "no margin of its own on the search bar's side");
  assert.equal(rule("body.focus #dateline")["margin-right"], undefined);
  assert.equal(room["height"], "32px", "the buttons' height, so the line's centre is theirs");
  assert.equal(rule("body.focus #dateline")["height"], "32px");
  assert.equal(rule("body.focus #dateline")["align-items"], "center");
});

test("a window with no room for the whole line shows none of it: it wraps under an empty first item and is cut off", () => {
  const room = rule("body.focus #datebar");
  assert.equal(room["flex-wrap"], "wrap");
  assert.equal(room["overflow"], "hidden");
  assert.equal(room["min-width"], "0", "the room gives way to the search bar and the names, not the other way");
  const first = rule("body.focus #datebar::before");
  assert.equal(first["width"], "0");
  assert.equal(first["height"], "32px");
  assert.equal(rule("body.focus #dateline")["flex"], "none");
  assert.equal(rule("body.focus #dateline")["white-space"], "nowrap");
  assert.equal(rule("#datebar")["display"], "none", "only the board's own view draws it");
  // and it takes no pointer and cannot be selected, as the old block could not
  assert.equal(room["pointer-events"], "none");
  assert.equal(room["user-select"], "none");
});

test("the line is the board's: the home page, a blank page and a new tab choosing its folder show none of it", () => {
  // the clock it replaces stood on the stage, which these hide (body.focus.home #stage, body.focus.pageblank #stage,
  // body.choosing :is(main, ...)), so the line goes with them, on the stage's own fade
  const away = rule("body.focus:is(.home, .pageblank, .choosing) #dateline");
  assert.equal(away["visibility"], "hidden");
  assert.equal(away["opacity"], "0");
  assert.equal(away["display"], undefined, "its room stays, so the search bar and the buttons keep their places");
  assert.match(sheet, /\n  body\.focus #stage\{transition:opacity \.18s ease, visibility \.18s ease\}/);
  assert.match(sheet, /\n  body\.focus #dateline\{[^}]*transition:opacity \.18s ease, visibility \.18s ease\}/);
  // and with less motion asked for, neither fades
  assert.match(sheet, /@media \(prefers-reduced-motion: reduce\)\{[^}]*\}[^}]*\}\n    body\.focus #stage\{transition:none\}\n    body\.focus #dateline\{transition:none\}\n  \}/);
});

test("tickClock writes the time, then the short day and date", () => {
  const texts: Record<string, string> = {};
  const el = (id: string) => ({ get textContent() { return texts[id] ?? ""; }, set textContent(v: string) { texts[id] = v; } });
  const at = (iso: string) => class extends Date { constructor() { super(iso); } };
  const run = (iso: string) => {
    const context = vm.createContext({ document: { getElementById: (id: string) => el(id) }, Date: at(iso) });
    vm.runInContext(["const DAYS = ", "const MONTHS = ", "const dateTime = "].map(line).join("\n") + "\n" + fnSource("function ord(n)") + "\n" +
      fnSource("function tickClock()") + "\ntickClock();", context);
    return [texts["dl-time"], texts["dl-day"]];
  };
  assert.deepEqual(run("2026-12-01T15:47:47"), ["3:47:47 PM", "Tue, Dec 1st"]);
  assert.deepEqual(run("2026-12-02T00:05:09"), ["12:05:09 AM", "Wed, Dec 2nd"]);
  assert.deepEqual(run("2026-12-13T12:00:00"), ["12:00:00 PM", "Sun, Dec 13th"]);
  assert.deepEqual(run("2026-01-23T09:30:01"), ["9:30:01 AM", "Fri, Jan 23rd"]);
  assert.deepEqual(run("2026-09-11T23:59:59"), ["11:59:59 PM", "Fri, Sep 11th"]);
});

// ---- the list's seat, the real functions in a fake page ----------------------------------------------
// the stage is drawn at S, its top at origin on the screen; a stage length l is l * S on the screen. the card's
// middle is a screen number. the box's rectangle is read off the style it is given, as the browser lays it
function page({ S = 1, origin = 41, cardTop = 93, cardBottom = 859, height = 949, bottom = 926, top = "", boxHeight = "",
  off = false, cardHeight = null as number | null, player = null as { top: number; left: number; right: number; off?: boolean } | null } = {}) {
  const box = {
    style: { top, height: boxHeight },
    classList: { contains: (c: string) => off && c === "region-off" },
    getBoundingClientRect() {
      const t = origin + (parseFloat(this.style.top) || 0) * S, h = (parseFloat(this.style.height) || 0) * S;
      return { top: t, bottom: t + h, y: t, height: h, left: 76, right: 439 };
    },
  };
  const card = { getBoundingClientRect: () => ({ top: cardTop, bottom: cardTop + (cardHeight ?? cardBottom - cardTop), height: cardHeight ?? cardBottom - cardTop }) };
  const stage = { getBoundingClientRect: () => ({ y: origin }) };
  // the Spotify box, in screen pixels, 126.72 stage pixels tall; the list's own left and right are 76 and 439
  const magic1 = player && { classList: { contains: (c: string) => !!player.off && c === "region-off" },
    getBoundingClientRect: () => ({ top: player.top, bottom: player.top + 126.72 * S, left: player.left, right: player.right, height: 126.72 * S }) };
  const sandbox: any = {
    document: { getElementById: (id: string) => id === "tickets" ? box : id === "stage" ? stage : id === "magic1" ? magic1 : null,
      querySelector: (s: string) => s === "main" ? card : null },
    getComputedStyle: () => ({ display: "block" }), FOCUS: true, stageScale: S,
  };
  vm.createContext(sandbox);
  vm.runInContext([line("let ticketSeat = "), line("let fitWindow = "), line("const TICKET_BOX_SHARE = "), line("const TICKET_BOX_WAS = "),
    line("const MIN_TICKET_BOX = "), line("const PLAYER_CLEAR = "), "const STAGE_BAR = 41, FRAME_CLEAR = 16;", fnSource("function liftTicketSeat()"), fnSource("function seatTicketBox()"),
    `fitWindow = { height: ${height}, bottom: ${bottom} };`,
    "this.seat = seatTicketBox; this.lift = liftTicketSeat; this.seatNow = () => ticketSeat;"].join("\n"), sandbox);
  const apart = () => { const r = box.getBoundingClientRect(), c = card.getBoundingClientRect(); return (r.top + r.bottom) / 2 - (c.top + c.bottom) / 2; };
  return { box, sandbox, apart, set: (o: Record<string, unknown>) => Object.assign(sandbox, o) };
}

test("the list takes 73.4 percent of the window's height and its middle goes exactly on the card's", () => {
  for (const [S, origin, cardTop, cardBottom, height, bottom] of [
    [1, 41, 92.83, 858.91, 949, 926], [1, 41, 87.46, 853.54, 900, 877], [0.9, 41, 75.8, 765.2, 800, 777], [0.655, 41, 69.5, 571.5, 600, 577],
    [1, 41, 150.8, 916.9, 1080, 1057]]) {
    const p = page({ S, origin, cardTop, cardBottom, height, bottom });
    p.sandbox.seat();
    const h = parseFloat(p.box.style.height) * S;
    assert.ok(Math.abs(h - 0.734 * height) < 1 / 64 * S + 1e-9, `${height}: the list is ${h} high, its share is ${0.734 * height}`);
    assert.ok(Math.abs(p.apart()) < 0.01, `${height}: the middles are ${p.apart()} apart`);
    assert.ok(p.sandbox.seatNow(), "the seat is remembered");
  }
});

test("a list that cannot stand centred at that height keeps inside the window instead", () => {
  // a card whose middle is near the bar: the room above it limits the list, both edges the same distance from the middle
  const p = page({ cardTop: 60, cardBottom: 360, height: 949, bottom: 926 });
  p.sandbox.seat();
  const middle = 210, h = parseFloat(p.box.style.height);
  assert.ok(Math.abs(h - 2 * (middle - 57)) < 0.05, `limited by the room under the bar: ${h}`);
  assert.ok(Math.abs(p.apart()) < 0.01);
  const r = p.box.getBoundingClientRect();
  assert.ok(r.top >= 57 - 0.05 && r.bottom <= 926 + 0.05, "inside the bar's foot and the frame's");
  // and one low in a short window: the room under it limits it
  const low = page({ cardTop: 400, cardBottom: 800, height: 700, bottom: 677 });
  low.sandbox.seat();
  assert.ok(Math.abs(parseFloat(low.box.style.height) - 2 * (677 - 600)) < 0.05);
  assert.ok(low.box.getBoundingClientRect().bottom <= 677 + 0.05);
  // a window so short nothing fits still leaves it a list
  const tiny = page({ cardTop: 60, cardBottom: 100, height: 200, bottom: 177 });
  tiny.sandbox.seat();
  assert.ok(parseFloat(tiny.box.style.height) >= 120);
});

test("the Spotify box under the list stops its foot a star row above it, both ends shortened so the middles still meet", () => {
  // a 1512 by 949 window: the card 92.83 to 858.91, the box at its starting place, 737.95 down
  const p = page({ cardTop: 92.83, cardBottom: 858.91, player: { top: 737.95, left: 149.47, right: 429.39 } });
  p.sandbox.seat();
  const r = p.box.getBoundingClientRect();
  assert.ok(Math.abs(r.bottom - (737.95 - 11.52)) < 0.05, `the list's foot is ${r.bottom}, a star row above the box at 737.95`);
  assert.ok(Math.abs(p.apart()) < 0.01, "and its middle is still the card's");
  // at a smaller scale the star row is the stage's, so it is smaller on the screen too
  const small = page({ S: 0.8, cardTop: 73.28, cardBottom: 687.72, height: 720, bottom: 697, player: { top: 600, left: 120, right: 345 } });
  small.sandbox.seat();
  assert.ok(Math.abs(small.box.getBoundingClientRect().bottom - (600 - 11.52 * 0.8)) < 0.05);
  // put away, beside the list, or above the card's middle: the list is seated as with no box at all
  for (const player of [{ top: 737.95, left: 149.47, right: 429.39, off: true }, { top: 737.95, left: 460, right: 700 }, { top: 300, left: 149.47, right: 429.39 }]) {
    const q = page({ cardTop: 92.83, cardBottom: 858.91, player });
    q.sandbox.seat();
    assert.ok(Math.abs(parseFloat(q.box.style.height) - 0.734 * 949) < 1 / 64 + 1e-9, JSON.stringify(player));
  }
});

test("a seated list taken in hand is saved whole: a drag saves its size with its place, a resize its place with its size", () => {
  assert.match(HTML, /if \(ticketSeat && regionId\(dragging\.el\) === "tickets"\)\n    settingsStore\.setItem\("size\." \+ activeProject \+ "\.tickets",\n      JSON\.stringify\(\{ w: parseFloat\(dragging\.el\.style\.width\) \|\| parseFloat\(getComputedStyle\(dragging\.el\)\.width\),\n        h: parseFloat\(dragging\.el\.style\.height\) \}\)\);/);
  assert.match(HTML, /if \(s\.x != null \|\| s\.y != null \|\| \(ticketSeat && regionId\(s\.el\) === "tickets"\)\)\{/);
});

test("the stylesheet's own top and height, or none, are an unarranged list; any other saved top or height is kept", () => {
  for (const [top, height] of [["", ""], ["172.8px", "512.64px"], ["172.8px", ""], ["", "512.64px"]]) {
    const p = page({ top, boxHeight: height });
    p.sandbox.seat();
    assert.notEqual(p.box.style.height, height || "", `seated over ${top} ${height}`);
    assert.ok(Math.abs(p.apart()) < 0.01);
  }
  for (const [top, height] of [["97.92px", "115.2px"], ["172.8px", "400.32px"], ["200px", "512.64px"], ["", "400px"]]) {
    const p = page({ top, boxHeight: height });
    p.sandbox.seat();
    assert.deepEqual([p.box.style.top, p.box.style.height], [top, height], "arranged by hand: left alone");
    assert.equal(p.sandbox.seatNow(), null);
  }
});

test("a seat is lifted off for the fit's measure and put back as the tab held it; a hidden or absent card is left alone", () => {
  const p = page({ top: "172.8px", boxHeight: "512.64px" });
  p.sandbox.seat();
  assert.notEqual(p.box.style.height, "512.64px");
  p.sandbox.lift();
  assert.deepEqual([p.box.style.top, p.box.style.height], ["172.8px", "512.64px"], "as the tab held it");
  assert.equal(p.sandbox.seatNow(), null);
  // seating twice is one seat
  p.sandbox.seat(); const once = [p.box.style.top, p.box.style.height];
  p.sandbox.seat();
  assert.deepEqual([p.box.style.top, p.box.style.height], once);
  assert.ok(Math.abs(p.apart()) < 0.01);
  // something else wrote the list's place (a drag): the seat is not lifted over it and the list is not seated again
  p.box.style.top = "10px";
  p.sandbox.lift();
  assert.equal(p.box.style.top, "10px");
  p.sandbox.seat();
  assert.equal(p.box.style.top, "10px");
  // no card on screen (the home page, a new tab choosing its folder): nothing is written
  const none = page({ cardHeight: 0 });
  none.sandbox.seat();
  assert.deepEqual([none.box.style.top, none.box.style.height], ["", ""]);
  // a window the fit has not seen yet
  const early = page({ height: 0 });
  early.sandbox.seat();
  assert.equal(early.box.style.height, "");
  // put away: left as it stands
  const away = page({ off: true });
  away.sandbox.seat();
  assert.equal(away.box.style.height, "");
});

test("the fit measures with the seat lifted and seats after the card's room is settled; a height-only resize moves nothing", () => {
  const fit = fnSource("function fitStage()");
  assert.ok(fit.indexOf("liftTicketSeat();") > 0 && fit.indexOf("liftTicketSeat();") < fit.indexOf("contentBounds(FIT_REGIONS)"), "lifted before the measure");
  assert.ok(fit.indexOf("seatPagePill();") < fit.indexOf("seatTicketBox();"), "seated after the card is held above the page pill");
  assert.match(fit, /fitWindow = \{ height: innerHeight, bottom: lim\.bottom \};/);
  const resize = fnSource("function onViewportResize()");
  assert.doesNotMatch(resize, /seatTicketBox|liftTicketSeat/, "the frozen height-only resize leaves the list as it is");
  // the card changing size alone (above the page pill) is followed
  assert.match(HTML, /new ResizeObserver\(\(\) => seatTicketBox\(\)\)\.observe\(card\)/);
});

test("the docs say what the list's height and the top bar's date line are", () => {
  assert.match(DOCS, /The list stands 73\.4 percent of the window's height tall/);
  assert.match(DOCS, /with its middle on the middle of the open card beside it/);
  assert.match(DOCS, /Just before the search bar, one line shows the time and then the day and date, for example "3:47:47 PM  Tue, Dec 1st"/);
  assert.doesNotMatch(DOCS, /clockbox|three-line|the clock/i);
});
