// The Mac board's top row carries the date as one line ("3:47:47 PM  Tue, Dec 1st"), just left of the
// search bar, and the ticket list stands from 12.5 to 87.5 percent of the window's height (75 percent tall).
// Source checks, and the real functions run in a fake page: nothing starts a browser.
//
// What it guards:
//   - the old three-line block (#clockbox and its day, time and date lines) is gone from the page, its
//     region, its saved-layout lists and its drag limits, and the one line stands in the top bar between
//     the project names and the search bar
//   - the line wears Search's own look by sharing its rule (font, colour, faintness), so a change to how
//     Search looks is the date's too, and it stands the same distance from the search bar as the buttons
//     stand from each other, from the bar's own gap and margin and no number of its own
//   - the line is cut off whole, not part of it, when the room for it is short, and it stays wherever the
//     top bar does: the board, the home page and a blank page all show it, and nothing hides or fades it
//   - tickClock writes the time and then the short day and date, ordinals and 12 o'clock included
//   - seatTicketBox puts the list's top at 12.5 percent and its bottom at 87.5 percent of the window's height,
//     wherever the card stands, keeps it inside the window and a star row above the Spotify box when that
//     stands under it, leaves a list arranged by hand alone, and is lifted off for the fit's measure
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
  assert.deepEqual(named, ["body.focus :is(#searchbtn, #dateline)", "body.focus :is(#searchwords, #dateline)", "#datebar",
    "body.focus #datebar", "body.focus #datebar::before", "body.focus #dateline", "body.focus #dl-day"]);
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

test("the line stays wherever the top bar does: the home page and a blank page keep it, and nothing hides it", () => {
  // the home page and a blank page hide the stage (body.focus.home #stage, body.focus.pageblank #stage), and
  // going Home from a blank page holds both, but the line is the top bar's, not the stage's: no rule names a
  // page state to hide it, and no rule but the one shared with Search's word sets its faintness
  const named = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => /#dateline|#datebar|#dl-/.test(m[1]));
  for (const [, selector, body] of named) {
    assert.doesNotMatch(selector, /\.(home|pageblank|choosing|setopen|editmode)\b/, selector + " ties the line to a page state");
    assert.doesNotMatch(body, /visibility\s*:/, selector + " hides the line");
    if (selector.trim() !== "body.focus :is(#searchwords, #dateline)") assert.doesNotMatch(body, /(^|;)\s*opacity\s*:/, selector + " fades the line");
  }
  // nothing fades it, so it has no fade of its own to drop when less motion is asked for
  assert.equal(rule("body.focus #dateline")["transition"], undefined);
  assert.doesNotMatch(sheet, /#dateline\{transition:none\}/);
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
// the stage is drawn at S, its top at origin on the screen; a stage length l is l * S on the screen. the box's
// rectangle is read off the style it is given, as the browser lays it
function page({ S = 1, origin = 41, height = 949, bottom = 926, top = "", boxHeight = "",
  off = false, player = null as { top: number; left: number; right: number; off?: boolean } | null,
  card = null as { bottom: number; off?: boolean; top?: string; height?: string } | null } = {}) {
  const box = {
    style: { top, height: boxHeight },
    classList: { contains: (c: string) => off && c === "region-off" },
    getBoundingClientRect() {
      const t = origin + (parseFloat(this.style.top) || 0) * S, h = (parseFloat(this.style.height) || 0) * S;
      return { top: t, bottom: t + h, y: t, height: h, left: 76, right: 439 };
    },
  };
  const stage = { getBoundingClientRect: () => ({ y: origin }) };
  // the Spotify box, in screen pixels, 126.72 stage pixels tall; the list's own left and right are 76 and 439
  const magic1 = player && { classList: { contains: (c: string) => !!player.off && c === "region-off" },
    getBoundingClientRect: () => ({ top: player.top, bottom: player.top + 126.72 * S, left: player.left, right: player.right, height: 126.72 * S }) };
  // the card (the main element), on screen: only its bottom matters to the seat
  const main = card && { style: { top: card.top ?? "", height: card.height ?? "" }, classList: { contains: (c: string) => !!card.off && c === "region-off" },
    getBoundingClientRect: () => ({ top: 100, bottom: card.bottom, height: card.bottom - 100 }) };
  const sandbox: any = {
    document: { getElementById: (id: string) => id === "tickets" ? box : id === "stage" ? stage : id === "magic1" ? magic1 : null,
      querySelector: (sel: string) => sel === "main" ? main : null },
    getComputedStyle: () => ({ display: "block" }), FOCUS: true, stageScale: S,
  };
  vm.createContext(sandbox);
  vm.runInContext([line("let ticketSeat = "), line("let fitWindow = "), line("const TICKET_BOX_HEAD = "), line("const TICKET_BOX_WAS = "),
    line("const MIN_TICKET_BOX = "), line("const CARD_WAS = "), line("const PLUS_FOOT = "), line("const PLAYER_CLEAR = "), "const STAGE_BAR = 41, FRAME_CLEAR = 16;", fnSource("function liftTicketSeat()"), fnSource("function seatTicketBox()"),
    `fitWindow = { height: ${height}, bottom: ${bottom} };`,
    "this.seat = seatTicketBox; this.lift = liftTicketSeat; this.seatNow = () => ticketSeat;"].join("\n"), sandbox);
  const edges = () => { const r = box.getBoundingClientRect(); return { top: r.top / height, bottom: r.bottom / height }; };
  return { box, sandbox, edges, set: (o: Record<string, unknown>) => Object.assign(sandbox, o) };
}

test("the list's top is 12.5 percent and its bottom 87.5 percent of the window's height, at every window size", () => {
  for (const [S, origin, height, bottom] of [
    [1, 41, 949, 926], [1, 41, 900, 877], [0.9, 41, 800, 777], [0.655, 41, 600, 577], [1, 41, 1080, 1057], [1, 79, 1440, 1417]]) {
    const p = page({ S, origin, height, bottom });
    p.sandbox.seat();
    const { top, bottom: foot } = p.edges();
    assert.ok(Math.abs(top - 0.125) < 1 / 64 * S / height + 1e-9, `${height}: the top is ${top} of the window, expected 0.125`);
    assert.ok(Math.abs(foot - 0.875) < 2 / 64 * S / height + 1e-9, `${height}: the bottom is ${foot} of the window, expected 0.875`);
    assert.ok(Math.abs(foot - top - 0.75) < 2 / 64 * S / height + 1e-9, `${height}: ${foot - top} tall, expected 0.75`);
    assert.ok(p.sandbox.seatNow(), "the seat is remembered");
  }
});

test("a window too short for that keeps the list inside the bar's foot and the frame's", () => {
  // 12.5 percent of a 300 px window is 37.5 px down, over the bar's foot at 57: the top is held at 57, the foot at 87.5 percent
  const p = page({ height: 300, bottom: 277 });
  p.sandbox.seat();
  const r = p.box.getBoundingClientRect();
  assert.ok(Math.abs(r.top - 57) < 1 / 64 + 1e-9, `the top is ${r.top}`);
  assert.ok(Math.abs(r.bottom - 0.875 * 300) < 2 / 64 + 1e-9, `the bottom is ${r.bottom}`);
  // a frame whose foot is above 87.5 percent holds the bottom there
  const low = page({ height: 700, bottom: 540 });
  low.sandbox.seat();
  assert.ok(low.box.getBoundingClientRect().bottom <= 540 + 1 / 64 + 1e-9);
  // a window so short nothing fits still leaves it a list
  const tiny = page({ height: 200, bottom: 177 });
  tiny.sandbox.seat();
  assert.ok(parseFloat(tiny.box.style.height) >= 120);
});

test("the Spotify box under the list stops its foot a star row above it and keeps its top", () => {
  // a 1512 by 949 window: the box at its starting place, 737.95 down, over the list's foot at 87.5 percent (830.4)
  const p = page({ player: { top: 737.95, left: 149.47, right: 429.39 } });
  p.sandbox.seat();
  const r = p.box.getBoundingClientRect();
  assert.ok(Math.abs(r.bottom - (737.95 - 11.52)) < 0.05, `the list's foot is ${r.bottom}, a star row above the box at 737.95`);
  assert.ok(Math.abs(r.top / 949 - 0.125) < 1 / 64 / 949 + 1e-9, "and its top is still 12.5 percent");
  // at a smaller scale the star row is the stage's, so it is smaller on the screen too
  const small = page({ S: 0.8, height: 720, bottom: 697, player: { top: 560, left: 120, right: 345 } });
  small.sandbox.seat();
  assert.ok(Math.abs(small.box.getBoundingClientRect().bottom - (560 - 11.52 * 0.8)) < 0.05);
  // a box lower than the list's foot is no limit: it is seated as with none
  const lower = page({ player: { top: 880, left: 149.47, right: 429.39 } });
  lower.sandbox.seat();
  assert.ok(Math.abs(lower.box.getBoundingClientRect().bottom / 949 - 0.875) < 2 / 64 / 949 + 1e-9);
  // put away, beside the list, or above the list's top: the list is seated as with no box at all
  for (const player of [{ top: 737.95, left: 149.47, right: 429.39, off: true }, { top: 737.95, left: 460, right: 700 }, { top: 100, left: 149.47, right: 429.39 }]) {
    const q = page({ player });
    q.sandbox.seat();
    assert.ok(Math.abs(q.box.getBoundingClientRect().bottom / 949 - 0.875) < 2 / 64 / 949 + 1e-9, JSON.stringify(player));
  }
});

test("the list's foot is capped at the card's bottom less 36.4 stage pixels, so the plus keeps its place above the card's bottom", () => {
  // the mock's 1512 by 940 window: 87.5 percent is 822.5 and the card's bottom 858.91, so the cap is exactly 822.51 and moves nothing
  const mock = page({ height: 940, bottom: 917, card: { bottom: 858.91 } });
  mock.sandbox.seat();
  assert.ok(Math.abs(mock.box.getBoundingClientRect().bottom - 822.5) < 2 / 64 + 1e-9, "at 940 the list stays at 87.5 percent");
  // a 1512 by 949 window: 87.5 percent is 830.4, below the card's bottom less 36.4 (822.51): the foot is held there
  const real = page({ height: 949, bottom: 926, card: { bottom: 858.91 } });
  real.sandbox.seat();
  assert.ok(Math.abs(real.box.getBoundingClientRect().bottom - 822.51) < 2 / 64 + 1e-9, `the foot is ${real.box.getBoundingClientRect().bottom}`);
  assert.ok(Math.abs(real.edges().top - 0.125) < 1 / 64 / 949 + 1e-9, "and the top is still 12.5 percent");
  // the cap is in stage pixels: at a scale of 0.8 it is 36.4 * 0.8 on the screen
  const small = page({ S: 0.8, height: 900, bottom: 877, card: { bottom: 700 } });
  small.sandbox.seat();
  assert.ok(Math.abs(small.box.getBoundingClientRect().bottom - (700 - 36.4 * 0.8)) < 2 / 64 + 1e-9);
  // a card lower than that is no limit, and no card, or a put-away card, leaves the seat as it was
  for (const card of [{ bottom: 1200 }, { bottom: 600, off: true }, null]) {
    const q = page({ card });
    q.sandbox.seat();
    assert.ok(Math.abs(q.edges().bottom - 0.875) < 2 / 64 / 949 + 1e-9, JSON.stringify(card));
  }
  // a card at the stylesheet's own place, written out, is capped as ever
  const own = page({ height: 949, bottom: 926, card: { bottom: 858.91, top: "51.84px", height: "766.08px" } });
  own.sandbox.seat();
  assert.ok(Math.abs(own.box.getBoundingClientRect().bottom - 822.51) < 2 / 64 + 1e-9);
  // a card arranged by hand (moved up or down, or made taller or shorter) is never read: the list stays at 87.5 percent
  for (const card of [{ bottom: 700, top: "30px" }, { bottom: 500, height: "460.8px" }]) {
    const q = page({ card: { ...card } });
    q.sandbox.seat();
    assert.ok(Math.abs(q.edges().bottom - 0.875) < 2 / 64 / 949 + 1e-9, "the seat does not read a card arranged by hand " + JSON.stringify(card));
  }
  // a drag of the card ends by seating the list, so a card dragged back to its own place is capped again
  assert.match(HTML, /document\.body\.classList\.remove\("dragging"\);\n  if \(regionId\(dragging\.el\) === "main"\) seatTicketBox\(\);[^\n]*\n  dragging = null;/, "the drag's pointerup seats the list for the card");
  // the card's own size does not move the list's top, and the seat does not follow it with an observer
  assert.doesNotMatch(HTML, /ResizeObserver\(\(\) => seatTicketBox/, "the list does not follow the card's size");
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
    assert.ok(Math.abs(p.edges().top - 0.125) < 0.001);
  }
  for (const [top, height] of [["97.92px", "115.2px"], ["172.8px", "400.32px"], ["200px", "512.64px"], ["", "400px"]]) {
    const p = page({ top, boxHeight: height });
    p.sandbox.seat();
    assert.deepEqual([p.box.style.top, p.box.style.height], [top, height], "arranged by hand: left alone");
    assert.equal(p.sandbox.seatNow(), null);
  }
});

test("a seat is lifted off for the fit's measure and put back as the tab held it; a hidden list is left alone", () => {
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
  assert.ok(Math.abs(p.edges().top - 0.125) < 0.001);
  // something else wrote the list's place (a drag): the seat is not lifted over it and the list is not seated again
  p.box.style.top = "10px";
  p.sandbox.lift();
  assert.equal(p.box.style.top, "10px");
  p.sandbox.seat();
  assert.equal(p.box.style.top, "10px");
  // a window the fit has not seen yet
  const early = page({ height: 0 });
  early.sandbox.seat();
  assert.equal(early.box.style.height, "");
  // put away: left as it stands
  const away = page({ off: true });
  away.sandbox.seat();
  assert.equal(away.box.style.height, "");
});

test("the fit measures with the seat lifted and seats once the window's height as fitted is settled; a height-only resize moves nothing", () => {
  const fit = fnSource("function fitStage()");
  assert.ok(fit.indexOf("liftTicketSeat();") > 0 && fit.indexOf("liftTicketSeat();") < fit.indexOf("contentBounds(FIT_REGIONS)"), "lifted before the measure");
  assert.ok(fit.indexOf("fitWindow = {") < fit.indexOf("seatTicketBox();"), "seated after the fitted window is noted");
  assert.match(fit, /fitWindow = \{ height: innerHeight, bottom: lim\.bottom \};/);
  const resize = fnSource("function onViewportResize()");
  assert.doesNotMatch(resize, /seatTicketBox|liftTicketSeat/, "the frozen height-only resize leaves the list as it is");
});

test("the docs say what the list's height and the top bar's date line are", () => {
  assert.match(DOCS, /The list stands 75 percent of the window's height tall, from 12.5 percent down the window to 87.5 percent/);
  assert.match(DOCS, /in a window taller than about 940 px the list stops so the plus ends just above the open card's bottom/);
  assert.doesNotMatch(DOCS, /73\.4|middle of the open card/);
  assert.match(DOCS, /Just before the search bar, one line shows the time and then the day and date, for example "3:47:47 PM  Tue, Dec 1st"/);
  assert.doesNotMatch(DOCS, /clockbox|three-line|the clock/i);
});
