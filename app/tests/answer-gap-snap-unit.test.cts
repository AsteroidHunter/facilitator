// The answer on every Mac card runs on down to the fade over the bar's line, and
// the air under the card's title is the same on every card. The answer used to snap
// to a whole number of lines (the remainder of its room went to the foot of the
// scroller as a margin), and that is gone: the card's foot is set by the reader's
// own measures (card-bottom-space-unit.test.cts), so what is left of snapCard in
// index.html is the title fitted to its two lines and the scroller's own foot margin
// put back to the sheet's clear air. It never writes the head: the scroller's top
// margin, the title and the answer's own style stay as the sheet has them, so the
// title stands on the same line on every page of a card's history and the gap under
// it (--first-gap, card-tokens.css) is a measure of the face and nothing about the
// card moves it. snapCard runs out of index.html over a small fake card.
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

test("the snap spends no remainder of the room: the scroller's foot margin is the sheet's clear air for every answer, panel and stage scale", () => {
  let checked = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const count of [3, 8, 12, 15, 25]) {
      for (const panelBottom of [null, VIEW.top + 56, VIEW.top + 116]) {
        for (const S of [1, 0.9, 0.8]) {
          const { reply, view, head, title } = card(count, line, panelBottom, S);
          const page = `${count} lines of ${line}px, panel ${panelBottom}, scale ${S}`;
          // the margin is taken back to the sheet's own (written empty), and nothing else on the card is written
          assert.equal(view.style.marginBottom, "", `${page}: a remainder was spent at the answer's foot`);
          assert.deepEqual(view.written, ["marginBottom"], `${page}: the snap wrote more than the foot margin`);
          assert.deepEqual([reply, head, title], [[], [], []], `${page}: the snap wrote on the answer, the head or the title`);
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 90);
});

test("a margin an earlier snap left on the scroller is taken off", () => {
  const { view } = card(12, LINE, null);
  assert.equal(view.style.marginBottom, "");
  assert.ok(view.written.includes("marginBottom"), "the snap does not clear the foot margin");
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
