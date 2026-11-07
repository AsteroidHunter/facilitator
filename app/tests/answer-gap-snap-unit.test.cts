// The answer on every Mac card runs on down to the fade over the bar's line, and
// the white between the answered panel and the answer's first line is the same
// on every card. The snap (snapCard in index.html) spends its line remainder at
// the head of the answer's scroller, where the answered panel rides with the
// answer, and never at its foot: a scroller lifted off the bar lifted the fade
// with it, and on a card with the answered panel the answer dissolved up to a
// line above the bar's line, over an empty band. An answer that ends a line or
// two above the bar used to be pushed down off the panel by up to a line, which
// made that card's gap visibly taller than every other card's.
// snapCard runs out of index.html over a small fake card whose answer lines are
// rectangles at fixed places, so every number here is exact.
// No browser, layout engine, server or live board is involved.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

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
const HALF_LEADING = 2.25;  // the text box sits this far inside its line box
const ASCENT = 18, INK_ASCENT = 13.3, INK_DESCENT = 4;
const VIEW = { top: 230, bottom: 860 };
const BAR_TOP = 840;        // the bar's top edge, what the snap measures to
const CLEAR = 3.5;          // the answer's own clear air over the bar
const PANEL_BOTTOM = 344, MARK_ROOM = 17, SEAT_STEP = 8.55;
const SEAT_BOTTOM = PANEL_BOTTOM + MARK_ROOM + SEAT_STEP;

function card(lineCount: number, line = LINE) {
  const style = (): Record<string, string> => ({});
  const rect: (r: { top: number; bottom: number }) => () => { top: number; bottom: number; height: number } = r => () => ({ ...r, height: r.bottom - r.top });
  const lines = Array.from({ length: lineCount }, (_, i) => {
    const top = SEAT_BOTTOM + i * line + HALF_LEADING;
    return { top, bottom: top + 23.4, height: 23.4 };
  });
  const text = { rects: lines };
  const first = { getBoundingClientRect: () => ({ height: lineCount * line }), rects: lines };
  const reply = { style: style(), children: [first], textContent: "Invented answer", text };
  const view = { style: style(), scrollTop: 0, getBoundingClientRect: rect(VIEW) };
  const answ = { classList: { contains: () => false }, getBoundingClientRect: rect({ top: 230, bottom: PANEL_BOTTOM }) };
  const answwrap = { getBoundingClientRect: rect({ top: 230, bottom: SEAT_BOTTOM }) };
  const pendwrap = { getBoundingClientRect: rect({ top: BAR_TOP, bottom: VIEW.bottom }) };
  const head = { style: style() };
  const box: { classList: { contains: (c: string) => boolean }; querySelector: () => typeof head } = { classList: { contains: c => c === "sel" }, querySelector: () => head };
  const el = { box, reply, replyview: view, answ, answwrap, pendwrap, sentwrap: null, titleEl: { style: style() } };
  const computed = new Map<object, Record<string, string>>([
    [reply, { lineHeight: line + "px", font: "18px sans-serif" }],
    [view, { marginBottom: CLEAR + "px", paddingTop: "0px" }],
    [answ, { marginBottom: MARK_ROOM + "px" }],
  ]);
  const context: AnswerGapSnapSandbox = {
    FOCUS: true, selectedId: "c1", els: { c1: el },
    fitTitle() {}, tiltTitleAir() {},
    boxBand: () => Math.round(VIEW.bottom - BAR_TOP + CLEAR),
    getComputedStyle: node => computed.get(node),
    NodeFilter: { SHOW_TEXT: 4 },
    document: {
      createElement: () => ({ getContext: () => ({ measureText: () => ({
        fontBoundingBoxAscent: ASCENT, actualBoundingBoxAscent: INK_ASCENT, actualBoundingBoxDescent: INK_DESCENT }) }) }),
      createRange: () => { let node: AnswerGapSnapRects; return { selectNodeContents(n) { node = n; }, getClientRects: () => node.rects }; },
      createTreeWalker: root => { let done = false; return { nextNode: () => (done ? null : (done = true, root.text)) }; },
    },
  };
  vm.createContext(context);
  vm.runInContext(fnSource("function snapCard(){"), context);
  context.snapCard();
  const room = (VIEW.bottom - VIEW.top) - context.boxBand() - (SEAT_BOTTOM - 230);
  const remainder = room % line;
  // the nearer whole line, as the snap spends it
  return { reply, view, spent: remainder > line / 2 ? remainder - line : remainder };
}

test("an answer that ends a line or two above the bar is not pushed down off the panel", () => {
  // fifteen lines: the last one's ink ends 55.6px over the bar, under two lines,
  // where an older two-line rule still counted the white as a boundary to even out
  const { reply, view, spent } = card(15);
  assert.equal(reply.style.marginTop, "", "the answer was pushed down off the panel");
  assert.equal(view.style.marginBottom, "", "the answer's scroller was lifted off the bar");
  assert.equal(view.style.marginTop, spent.toFixed(2) + "px", "the remainder is not spent at the head of the scroller");
});

test("an answer that runs on past the bar keeps its fade on the bar's line at every text size", () => {
  // twenty-five lines run past the bar. the remainder used to be shared between
  // the white under the panel and a lift of the scroller's foot, and the lift
  // raised the fade off the bar's line by as much as it took
  for (const line of [LINE, LINE_LARGE]) {
    const { reply, view, spent } = card(25, line);
    assert.equal(reply.style.marginTop, "", `the answer was pushed down off the panel on a ${line}px line`);
    assert.equal(view.style.marginBottom, "", `the answer's scroller was lifted off the bar on a ${line}px line`);
    assert.equal(view.style.marginTop, spent.toFixed(2) + "px", `the remainder is not spent at the head of the scroller on a ${line}px line`);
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
