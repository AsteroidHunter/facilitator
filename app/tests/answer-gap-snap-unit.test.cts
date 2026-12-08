// The answer on every Mac card runs on down to the clear air over the bar's line, and
// the air under the card's title is the same on every card. The snap (snapCard in
// index.html) never lifts the cut, the line the answer's ramp ends on, to end the
// answer on a whole line: that left as much as a line of white over the bar, and
// the lines it counted from the answer's first were not the real ones once a list's
// or a paragraph's gap put them off that grid (20261207). It reads the answer's real
// lines near the cut (answerLines): the boxes of the letters each line holds and each
// line box's foot, and lets the cut down to a line's foot only when that line's
// letters already end at the cut or over it, so a line that fits ends whole and the
// 3.5px of clear air stays under the last of the ink. It writes the scroller's own
// foot margin and never the head: the scroller's top margin, the title and the
// answer's own style stay as the sheet has them, so the title stands on the same line
// on every page of a card's history and the gap under it (--first-gap,
// card-tokens.css) is a measure of the face and nothing about the card moves it. The
// stage is drawn smaller in a short window, so the screen's pixels are turned into
// the answer's own.
// snapCard and answerLines run out of index.html over a small fake card whose boxes
// stand at fixed places, so every number here is exact.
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
const FACE = 21 / 27.9;     // the letters' box of a line (the face's own height) over the line's
const VIEW = { top: 230, bottom: 860 };   // in the answer's own pixels
const BAND = 24;            // the fade band boxBand reports, in the answer's own pixels
const CLEAR = 3.5;          // the answer's own clear air over the bar
const CUT = VIEW.bottom - BAND;            // where the ramp ends before the snap, in the answer's pixels
const PANEL_BOTTOM = 344, MARK_ROOM = 17, SEAT_STEP = 8.55;
// the empty strip a line box keeps over and under its letters
const lead = (line: number) => line * (1 - FACE) / 2;

// a style that keeps every property written on it, and the names written
function recording() {
  const written: string[] = [];
  const style = new Proxy<Record<string, string>>({}, {
    set: (t, k, v) => { written.push(String(k)); t[String(k)] = String(v); return true; },
  });
  return { style, written };
}

// the tops of the answer's line boxes, in its own pixels: lines one under the other
// from start, with a gap of gap after every each-th line (a list's items, a
// paragraph's lines), down past the cut
function tops(start: number, line: number, gap = 0, each = 2) {
  const out: number[] = [];
  for (let k = 0, t = start; t < VIEW.bottom + 2 * line; k++) { out.push(t); t += line + ((k + 1) % each === 0 ? gap : 0); }
  return out;
}

// the card on one page of its history: panelBottom is where the answered panel's
// grey ends, or null for a page with no panel over its answer; S is the stage's
// scale, so every box is read in screen pixels, as the browser reports them; words
// are the tops of the answer's line boxes, or null for an answer whose lines cannot
// be read (no text near the cut)
function card(lineCount: number, line = LINE, panelBottom: number | null = PANEL_BOTTOM, S = 1, padTop = 0, words: number[] | null = null) {
  const rect = (r: { top: number; bottom: number }) => () => ({ top: r.top * S, bottom: r.bottom * S, height: (r.bottom - r.top) * S });
  const seatBottom = panelBottom == null ? VIEW.top : panelBottom + MARK_ROOM + SEAT_STEP;
  const first = { getBoundingClientRect: () => ({ height: lineCount * line * S }) };
  const reply = recording(), view = recording(), head = recording(), title = recording();
  const replyEl: { style: Record<string, string>; children: object[]; childNodes: object[] } = { style: reply.style, children: [first], childNodes: [] };
  // the answer's words: one text node whose lines are the letters' boxes, centred in each line box
  const rects = (words || []).map(t => ({ top: (t + lead(line)) * S, bottom: (t + line - lead(line)) * S, height: line * FACE * S, width: 300 }));
  if (words) replyEl.childNodes.push({ nodeType: 3, textContent: "words", parentElement: replyEl, rects });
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
    // a range reads back the lines of the words it was set on
    document: { createRange: () => { let on: { rects: object[] } | null = null;
      return { selectNodeContents: (n: { rects: object[] }) => { on = n; }, getClientRects: () => on ? on.rects : [] }; } },
    Element: class {},
  };
  vm.createContext(context);
  vm.runInContext(fnSource("function snapCard(){") + fnSource("function answerLines("), context);
  context.snapCard();
  // the room in the answer's own pixels, counted here from the fake card's numbers
  const room = (VIEW.bottom - VIEW.top) - BAND - (seatBottom - VIEW.top) - padTop;
  const rem = room % line;
  // where the cut stands after the snap, in the answer's own pixels
  const cut = CUT - ((parseFloat(view.style.marginBottom) || CLEAR) - CLEAR);
  return { reply: reply.written, view, head: head.written, title: title.written, room, rem, line, cut, gridTop: seatBottom + padTop };
}

// the lines of a fake answer, as the snap reads them: the letters' box and the foot of each line box
const boxes = (words: number[], line: number) => words.map(t => ({ top: t + lead(line), ink: t + line - lead(line), foot: t + line }));

test("the cut is never lifted, wherever the answer's lines fall: it stays at the clear air or goes down to a line that fits", () => {
  let down = 0, stay = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const [gap, each] of [[0, 2], [6, 1], [9, 3], [17, 4]]) {
      for (let k = 0; k < 14; k++) {
        const words = tops(VIEW.top + k * line / 14, line, gap, each);
        const { view, cut } = card(25, line, null, 1, 0, words);
        const lines = boxes(words, line);
        const where = `a ${line}px line, a gap of ${gap} after every ${each}, the lines ${(k * line / 14).toFixed(2)}px down`;
        assert.ok(cut >= CUT - 0.001, `${where}: the cut was lifted ${CUT - cut}px, white over the bar's line`);
        // the line the cut stands in, its letters over the cut and its foot past it
        const fits = lines.find(w => w.ink <= CUT + 0.01 && w.foot > CUT + 0.5);
        if (fits) {
          assert.ok(Math.abs(cut - fits.foot) < 0.006, `${where}: the cut stands at ${cut}, not on the foot of the line that fits (${fits.foot})`);
          assert.ok(cut - CUT <= lead(line) + 0.01, `${where}: the cut went ${cut - CUT}px down, past the strip under the letters`);
          down++;
        } else {
          assert.equal(view.style.marginBottom || "", "", `${where}: the cut moved with no line to end on`);
          stay++;
        }
        // the clear air under the last of the ink: no line's letters end between the old cut and the new
        assert.ok(!lines.some(w => w.ink > CUT + 0.01 && w.ink <= cut), `${where}: letters were let into the clear air over the bar`);
      }
    }
  }
  assert.ok(down > 5 && stay > 20, `the cut went down on ${down} cards and stayed on ${stay}, so a case is not covered`);
});

test("a line whose letters already end over the cut is taken whole, the cut let down by the strip under them at the most", () => {
  for (const line of [LINE, LINE_LARGE]) {
    // the cut stands 2px into the empty strip under a line's letters
    const words = tops(CUT - line + lead(line) - 2, line).filter(t => t >= VIEW.top - line);
    const { view, cut } = card(25, line, null, 1, 0, words.slice(words.findIndex(t => t >= VIEW.top)));
    assert.ok(parseFloat(view.style.marginBottom) < CLEAR, `on a ${line}px line the foot was not let down (${view.style.marginBottom})`);
    assert.ok(Math.abs(cut - (CUT + lead(line) - 2)) < 0.006, `on a ${line}px line the cut stands at ${cut}, not at that line's foot`);
  }
});

test("the old grid's remainder is not spent: an answer whose lines are off a grid counted from its first gets no white over the bar", () => {
  // a list's 6px gap between its items puts every line under it 6px further off the
  // grid: the grid's cut (the room's remainder spent at the foot) stood in the
  // letters of a line, and the white it spent stood over the bar
  const words = tops(VIEW.top, LINE, 6, 1);
  const { cut, rem } = card(25, LINE, null, 1, 0, words);
  const grid = CUT - rem;
  assert.ok(boxes(words, LINE).some(w => w.top < grid && grid < w.ink), "the grid's cut does not stand in a line's letters here, so the case shows nothing");
  assert.ok(cut >= CUT, `the cut stands ${CUT - cut}px over the clear air`);
  // and where no lines can be read near the cut (a picture, no text) it stays at the clear air
  for (const count of [8, 12, 15, 25]) assert.equal(card(count, LINE, null).view.style.marginBottom || "", "", "an answer with no lines to read was snapped");
});

test("the snap writes the scroller's foot and nothing else: not its head, the title, the card's head or the answer", () => {
  let wrote = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const panelBottom of [null, ...[1, 2, 3, 4, 5, 6].map(n => VIEW.top + 36 + n * 20)]) {
      for (const S of [1, 0.9, 0.8]) {
        for (const start of [0, 3, 7, 11]) {
          const page = `${panelBottom == null ? "the page with no panel" : `the page with a panel ending at ${panelBottom}px`} at scale ${S}, ${line}px line, lines ${start}px down`;
          const seatBottom = panelBottom == null ? VIEW.top : panelBottom + MARK_ROOM + SEAT_STEP;
          const { reply, view, head, title } = card(12, line, panelBottom, S, 0, tops(seatBottom + start, line, 6, 2));
          assert.deepEqual(head, [], `${page} wrote on the title's head`);
          assert.deepEqual(title, [], `${page} wrote on the title`);
          assert.deepEqual(reply, [], `${page} wrote on the answer`);
          assert.ok(view.written.every(k => k === "marginBottom"), `${page} wrote ${view.written.join(", ")}`);
          if (view.style.marginBottom) wrote++;
        }
      }
    }
  }
  assert.ok(wrote > 10, "no page had a line to end on");
});

test("the cut is read in the answer's own pixels, so a smaller stage lands on the same line as a full one", () => {
  const seatBottom = PANEL_BOTTOM + MARK_ROOM + SEAT_STEP;
  // the cut 2px into the strip under a line's letters, which end 2px over it
  const words = tops(seatBottom + (((CUT - 2 + lead(LINE) - seatBottom) % LINE) + LINE) % LINE, LINE);
  const full = card(25, LINE, PANEL_BOTTOM, 1, 0, words);
  assert.ok(full.view.style.marginBottom, "the full stage had no line to end on, so the case shows nothing");
  for (const S of [0.95, 0.87, 0.8]) {
    const { view } = card(25, LINE, PANEL_BOTTOM, S, 0, words);
    assert.ok(Math.abs(parseFloat(view.style.marginBottom) - parseFloat(full.view.style.marginBottom)) < 0.011,
      `scale ${S} wrote ${view.style.marginBottom} where the full stage wrote ${full.view.style.marginBottom}`);
  }
});

test("a cut within half a pixel of a line's foot is left alone", () => {
  // a line whose box ends 0.3px past the cut, its letters clear of it
  const near = card(25, LINE, null, 1, 0, tops(CUT + 0.3 - 21 * LINE, LINE).filter(t => t >= VIEW.top));
  assert.equal(near.view.style.marginBottom || "", "", "a cut within half a pixel of a line's foot was moved");
});

test("the answer's lines are read off its text near the cut: each line once, its letters' box and its line box's foot", () => {
  // two blocks: one far over the stretch read, which is not walked, and one in it with
  // three runs of words on its first line (one in a smaller face on a shorter line
  // box), a second line, a run of spaces and a fragment with no height
  const rect = (top: number, h: number) => ({ top, bottom: top + h, height: h, width: 40 });
  const S = 0.9;
  class El {
    childNodes: object[]; box: { top: number; bottom: number };
    constructor(box: { top: number; bottom: number }, nodes: object[]) { this.box = box; this.childNodes = nodes; }
    getBoundingClientRect() { return this.box; }
  }
  const far = new El({ top: 0, bottom: 300 }, []);
  let walkedFar = false;
  Object.defineProperty(far, "childNodes", { get: () => { walkedFar = true; return []; } });
  const p = new El({ top: 500, bottom: 560 }, []);
  const code = new El({ top: 503, bottom: 523 }, []);
  const text = (parent: object, rects: object[], words = "words") => ({ nodeType: 3, textContent: words, parentElement: parent, rects });
  p.childNodes.push(text(p, [rect(503, 21 * S)]), code, text(p, [rect(503.5, 21 * S), rect(531, 21 * S)]), text(p, [rect(540, 0)]), text(p, [rect(503, 21 * S)], "   "));
  code.childNodes.push(text(code, [rect(505, 17 * S)]));
  const reply = new El({ top: 0, bottom: 560 }, [far, p]);
  const heights = new Map<object, string>([[p, "27.9px"], [code, "24px"]]);
  const context: Record<string, unknown> = {
    Element: El,
    getComputedStyle: (node: object) => ({ lineHeight: heights.get(node) }),
    document: { createRange: () => { let on: { rects: object[] } | null = null;
      return { selectNodeContents: (n: { rects: object[] }) => { on = n; }, getClientRects: () => on ? on.rects : [] }; } },
  };
  vm.createContext(context);
  vm.runInContext(fnSource("function answerLines("), context);
  const lines = (context.answerLines as (r: unknown, from: number, to: number, S: number) => { top: number; ink: number; foot: number }[])(reply, 450, 600, S);
  assert.equal(walkedFar, false, "a block outside the stretch read was walked");
  assert.equal(lines.length, 2, `the runs made ${lines.length} lines, not 2`);
  const close = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, not ${b}`);
  close(lines[0].top, 503, "the first line's top");
  close(lines[0].ink, 503.5 + 21 * S, "the first line's letters' foot");
  // the line box's foot: each run's letters' box with half of what its own line height adds to it
  close(lines[0].foot, Math.max(503 + 21 * S + (27.9 * S - 21 * S) / 2, 505 + 17 * S + (24 * S - 17 * S) / 2, 503.5 + 21 * S + (27.9 * S - 21 * S) / 2), "the first line's foot");
  close(lines[1].top, 531, "the second line's top");
  close(lines[1].foot, 531 + 21 * S + (27.9 * S - 21 * S) / 2, "the second line's foot");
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
