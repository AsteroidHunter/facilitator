// The answer on every Mac card runs on down to the fade over the bar's line, and
// the air under the card's title is the same on every card. The snap (snapCard in
// index.html) takes the line remainder of the answer's room at the answer's foot,
// as the scroller's own foot margin, so the answer ends on a whole line and the
// spare white stands just above the typing box. It never writes the head: the
// scroller's top margin, the title and the answer's own style stay as the sheet
// has them, so the title stands on the same line on every page of a card's
// history and the gap under it (--first-gap, card-tokens.css) is a measure of the
// face and nothing about the card moves it. The stage is drawn smaller in a short
// window, so the room is counted in the answer's own pixels (screen pixels divided
// by the stage scale) and not in the screen's.
// snapCard runs out of index.html over a small fake card whose boxes stand at
// fixed places, so every number here is exact.
// No browser, layout engine, server or live board is involved.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const PHONE = readFileSync(path.join(__dirname, "..", "m.html"), "utf8");
const TOKENS = readFileSync(path.join(__dirname, "..", "card-tokens.css"), "utf8");

function fnSource(signature: string) {
  const start = HTML.indexOf(signature);
  assert.ok(start >= 0, "function not found: " + signature);
  let depth = 0, i = HTML.indexOf("{", start);
  for (; i < HTML.length; i++) {
    if (HTML[i] === "{") depth++;
    else if (HTML[i] === "}" && --depth === 0) return HTML.slice(start, i + 1);
  }
  throw new Error("unbalanced braces after " + signature);
}

const LINE = 27.9;          // the answer's 18px type on a 1.55 line
const LINE_LARGE = 33.48;   // the same at the Text size stop of 1.2
const VIEW = { top: 230, bottom: 860 };   // in the answer's own pixels
const BAND = 24;            // the fade band boxBand reports, in the answer's own pixels
const CLEAR = 3.5;          // the answer's own clear air over the bar
const PANEL_BOTTOM = 344, MARK_ROOM = 17, SEAT_STEP = 8.55;

// a style that keeps every property written on it, and the names written
function recording() {
  const written: string[] = [];
  const style = new Proxy<Record<string, string>>({}, {
    set: (t, k, v) => { written.push(String(k)); t[String(k)] = String(v); return true; },
  });
  return { style, written };
}

// the card on one page of its history: panelBottom is where the answered panel's
// grey ends, or null for a page with no panel over its answer; S is the stage's
// scale, so every box is read in screen pixels, as the browser reports them
function card(lineCount: number, line = LINE, panelBottom: number | null = PANEL_BOTTOM, S = 1, padTop = 0) {
  const rect = (r: { top: number; bottom: number }) => () => ({ top: r.top * S, bottom: r.bottom * S, height: (r.bottom - r.top) * S });
  const seatBottom = panelBottom == null ? VIEW.top : panelBottom + MARK_ROOM + SEAT_STEP;
  const first = { getBoundingClientRect: () => ({ height: lineCount * line * S }) };
  const reply = recording(), view = recording(), head = recording(), title = recording();
  const replyEl = { style: reply.style, children: [first] };
  const viewEl = { style: view.style, scrollTop: 0, getBoundingClientRect: rect(VIEW) };
  const answ = panelBottom == null ? null :
    { classList: { contains: () => false }, getBoundingClientRect: rect({ top: VIEW.top, bottom: panelBottom }) };
  const answwrap = { getBoundingClientRect: rect({ top: VIEW.top, bottom: seatBottom }) };
  const pendwrap = {};
  const box = { classList: { contains: (c: string) => c === "sel" }, querySelector: () => head };
  const el = { box, reply: replyEl, replyview: viewEl, answ, answwrap, pendwrap, sentwrap: null, titleEl: title };
  const computed = new Map<object, Record<string, string>>([
    [replyEl, { lineHeight: line + "px", font: "18px sans-serif" }],
    [viewEl, { marginBottom: CLEAR + "px", paddingTop: padTop + "px" }],
  ]);
  const context: AnswerGapSnapSandbox = {
    FOCUS: true, selectedId: "c1", els: { c1: el }, stageScale: S,
    fitTitle() {},
    boxBand: (_v: unknown, _p: unknown, _s: unknown, scale: number) => { assert.equal(scale, S, "the band was not read at the stage's scale"); return BAND; },
    getComputedStyle: node => computed.get(node),
  };
  vm.createContext(context);
  vm.runInContext(fnSource("function snapCard(){"), context);
  context.snapCard();
  // the room in the answer's own pixels, counted here from the fake card's numbers
  const room = (VIEW.bottom - VIEW.top) - BAND - (seatBottom - VIEW.top) - padTop;
  const rem = room % line;
  return { reply: reply.written, view, head: head.written, title: title.written, room, rem, line };
}

test("the remainder of the room goes to the answer's foot, so the answer ends on a whole line", () => {
  for (const line of [LINE, LINE_LARGE]) {
    for (const count of [8, 12, 15, 25]) {
      const { view, room, rem } = card(count, line, null);
      if (rem > 0.5 && rem < line - 0.5) {
        assert.equal(view.style.marginBottom, (CLEAR + rem).toFixed(2) + "px", `the remainder is not at the foot on a ${line}px line`);
        // the cut moved up by the remainder and now stands on a whole line
        const cut = room - (parseFloat(view.style.marginBottom) - CLEAR);
        assert.ok(Math.abs(cut / line - Math.round(cut / line)) < 0.01, `the answer ends off its line grid on a ${line}px line`);
      }
    }
  }
});

test("the snap writes the scroller's foot and nothing else: not its head, the title, the card's head or the answer", () => {
  let wrote = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const panelBottom of [null, ...[1, 2, 3, 4, 5, 6].map(n => VIEW.top + 36 + n * 20)]) {
      for (const S of [1, 0.9, 0.8]) {
        const page = `${panelBottom == null ? "the page with no panel" : `the page with a panel ending at ${panelBottom}px`} at scale ${S}, ${line}px line`;
        const { reply, view, head, title, rem } = card(12, line, panelBottom, S);
        assert.deepEqual(head, [], `${page} wrote on the title's head`);
        assert.deepEqual(title, [], `${page} wrote on the title`);
        assert.deepEqual(reply, [], `${page} wrote on the answer`);
        assert.ok(!view.written.includes("marginTop"), `${page} wrote a margin at the head of the scroller`);
        assert.ok(!view.written.includes("paddingTop"), `${page} wrote the scroller's own air at its head`);
        const spent = rem > 0.5 && rem < line - 0.5;
        assert.equal(view.style.marginBottom || "", spent ? (CLEAR + rem).toFixed(2) + "px" : "", `${page} spent its remainder elsewhere`);
        if (spent) wrote++;
      }
    }
  }
  assert.ok(wrote > 5, "no page had a remainder to spend");
});

test("the room is counted in the answer's own pixels, so a smaller stage lands on the same line as a full one", () => {
  // the old snap counted the room in screen pixels against a line of the answer's
  // own size, which left the cut up to 14px off a whole line at a stage scale below 1
  for (const S of [1, 0.95, 0.87, 0.8]) {
    const { view, rem } = card(25, LINE, PANEL_BOTTOM, S);
    const full = card(25, LINE, PANEL_BOTTOM, 1);
    assert.equal(view.style.marginBottom, full.view.style.marginBottom, `scale ${S} spent a different remainder (${rem}) than the full stage`);
  }
});

test("a room under one line is left as the sheet has it, and a remainder within half a pixel of a line or of nothing is not spent", () => {
  assert.equal(card(3, LINE, null, 1, VIEW.bottom - VIEW.top - BAND - LINE + 1).view.style.marginBottom || "", "", "a room under a line was written on");
  const exact = card(3, LINE, null, 1, VIEW.bottom - VIEW.top - BAND - 10 * LINE);
  assert.equal(exact.view.style.marginBottom || "", "", "a room of whole lines was written on");
});

test("the air under the title is a token of the face on both pages, the same under every first item", () => {
  // the card's foot (.pendwrap) reads the same measures, so an opened waiting message never stands closer to the title than the panel
  const tag = /\.replyview, \.pendwrap\{[^}]*--answ-tag:calc\(17 \* var\(--u\)\)/.exec(TOKENS);
  assert.ok(tag, "the scroller does not carry the answered panel's --answ-tag");
  assert.match(TOKENS, /\.answered\{[^}]*--answ-tag:calc\(17 \* var\(--u\)\)/, "the answered panel's --answ-tag is not the scroller's");
  assert.match(TOKENS, /--first-gap:calc\(var\(--answ-tag\) \+ var\(--sp-s\) - var\(--titleair\) - var\(--title-size\) \* \.08\)/);
  assert.match(TOKENS, /--first-gap-panel:calc\(var\(--first-gap\) \+ var\(--reply-size\) \* \.39\)/);
  assert.match(HTML, /--reply-size:calc\(18px \* var\(--ts\)\)/, "the board has no --reply-size");
  assert.match(PHONE, /--reply-size:calc\(17 \* var\(--u\) \* var\(--ts\)\)/, "the phone has no --reply-size");
  for (const [name, page] of [["board", HTML], ["phone", PHONE]] as const) {
    assert.match(page, /padding-top:var\(--first-gap\)/, `the ${name}'s scroller does not open with the gap`);
    assert.match(page, /:has\(> \.answwrap:not\(:empty\)\)\{padding-top:var\(--first-gap-panel\)\}/, `the ${name}'s scroller has no taller gap under a panel`);
    assert.match(page, /font-size:var\(--reply-size\)/, `the ${name}'s answer does not read --reply-size`);
  }
});

test("a message waiting at the foot ends the fade as far above it as the white under the panel, and nothing waiting adds nothing", () => {
  // the face's boxes and its ink, as the canvas reports them for the answer's type
  const UP = 20.5, DOWN = 5.2, INK = 16.4, MARK = 17, STEP = 8.55;
  const air = (line: number, waiting: boolean) => {
    const reply = {}, view = {}, answ = {}, answwrap = {}, sent = {};
    const el: Record<string, unknown> = { reply, replyview: view, answ, answwrap,
      sentwrap: { firstElementChild: waiting ? sent : null } };
    const computed = new Map<object, Record<string, string>>([
      [reply, { font: `${line / 1.55}px sans-serif`, lineHeight: line + "px" }],
      [view, { marginBottom: CLEAR + "px" }],
      [answ, { marginBottom: MARK + "px" }],
      [answwrap, { paddingBottom: STEP + "px" }],
    ]);
    const context: Record<string, unknown> = {
      getComputedStyle: (node: object) => computed.get(node),
      document: { createElement: () => ({ getContext: () => ({ font: "", measureText: () => ({
        fontBoundingBoxAscent: UP, fontBoundingBoxDescent: DOWN, actualBoundingBoxAscent: INK }) }) }) },
    };
    vm.createContext(context);
    vm.runInContext(fnSource("function waitAir(el){"), context);
    return (context.waitAir as (el: unknown) => number)(el);
  };
  // the white under the grey panel: the mark's room, the seat's step, and the
  // answer's first line box down to its ink, less the clear air the band has
  const white = (line: number) => MARK + STEP + (line - UP - DOWN) / 2 + (UP - INK);
  for (const line of [LINE, LINE_LARGE]) {
    assert.equal(air(line, false), 0, `a card with nothing waiting got white over its foot on a ${line}px line`);
    assert.equal(air(line, true), Math.round(white(line) - CLEAR), `the white over the waiting message is not the panel's on a ${line}px line`);
  }
  assert.ok(air(LINE_LARGE, true) > air(LINE, true), "the white is a fixed number and not the panel's own");
});
