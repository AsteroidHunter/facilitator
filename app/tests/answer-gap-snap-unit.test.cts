// The answer on every Mac card runs on down to the fade over the bar's line, and
// the air under the card's title is the same on every card. The snap (snapCard in
// index.html) ends the answer on a whole line of its own: it reads the answer's real
// lines near the cut (answerLines), the boxes of the letters each line holds and
// each line box's foot, and puts the cut at the foot of the last line whose letters
// end at the cut or over it, so the 3.5px of clear air over the bar stays under the
// last of the answer's ink. The cut goes up, or down by the empty strip under that
// line's letters at the most, as the scroller's own foot margin. A list, a heading or
// the gap between two paragraphs puts the real lines off a grid of whole lines
// counted from the first, which is what the snap counted before (20261207): there
// the cut fell through the letters of a line, or near enough to the bar's line to
// stand them on it. Where no lines can be read near the cut (a picture or a rule
// there, no text) the remainder of the room over whole lines counted from the first
// is spent at the foot, as before. It never writes the head: the scroller's top
// margin, the title and the answer's own style stay as the sheet has them, so the
// title stands on the same line on every page of a card's history and the gap under
// it (--first-gap, card-tokens.css) is a measure of the face and nothing about the
// card moves it. The stage is drawn smaller in a short window, so the room is
// counted in the answer's own pixels (screen pixels divided by the stage scale) and
// not in the screen's.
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

test("the answer ends on the foot of its last line whose letters clear the cut, wherever its lines fall", () => {
  let up = 0, down = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const [gap, each] of [[0, 2], [6, 1], [9, 3], [17, 4]]) {
      for (let k = 0; k < 14; k++) {
        const words = tops(VIEW.top + k * line / 14, line, gap, each);
        const { view, cut } = card(25, line, null, 1, 0, words);
        const lines = boxes(words, line);
        const end = lines.filter(w => w.ink <= CUT + 0.01).pop()!;
        const next = lines.find(w => w.ink > CUT + 0.01)!;
        const where = `a ${line}px line, a gap of ${gap} after every ${each}, the lines ${(k * line / 14).toFixed(2)}px down`;
        // a whole line, unless the cut already stood within half a pixel of its foot
        assert.ok(Math.abs(cut - end.foot) < 0.51, `${where}: the cut stands at ${cut}, not on the foot of a line (${end.foot})`);
        if (view.style.marginBottom) assert.ok(Math.abs(cut - end.foot) < 0.006, `${where}: the cut is off the line's foot by ${cut - end.foot}`);
        // the clear air under the last of the ink: no letter of the answer reaches into it
        assert.ok(end.ink <= CUT + 0.01, `${where}: the last line's letters reach into the clear air over the bar`);
        // and no whole line that keeps it is left out
        assert.ok(next.ink > CUT, `${where}: a line whose letters clear the cut was left out`);
        // up by less than a line and its gap, down by the empty strip under the letters at the most
        assert.ok(cut - CUT <= lead(line) + 0.01, `${where}: the cut went ${cut - CUT}px down, past the strip under the letters`);
        assert.ok(CUT - cut < line + gap, `${where}: the cut went up more than a line and its gap`);
        if (cut > CUT + 0.5) down++;
        if (cut < CUT - 0.5) up++;
      }
    }
  }
  assert.ok(up > 20 && down > 5, `the cut went up on ${up} cards and down on ${down}, so a case is not covered`);
});

test("the answer's real lines decide, not a grid of whole lines counted from its first", () => {
  // a list's 6px gap between its items puts every line under it 6px further off the
  // grid: the grid's cut (the room's remainder spent at the foot) stands in the letters
  // of a line, the real lines' cut on a line's foot
  const line = LINE;
  const words = tops(VIEW.top, line, 6, 1);
  const lines = boxes(words, line);
  const { cut, rem } = card(25, line, null, 1, 0, words);
  const grid = CUT - rem;
  assert.ok(lines.some(w => w.top < grid && grid < w.ink), "the grid's cut does not stand in a line's letters here, so the case shows nothing");
  assert.ok(lines.some(w => Math.abs(w.foot - cut) < 0.006), `the cut at ${cut} is not on a real line's foot`);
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

test("where the answer's lines cannot be read the remainder of the room goes to the answer's foot, as before", () => {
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
  // a picture between the last line over the cut and the next: the lines there do not
  // say where the cut stands, so the old rounding is kept
  const words = tops(VIEW.top, LINE).filter(t => t + LINE < CUT - 40);
  words.push(CUT + 30);
  const { view, rem } = card(25, LINE, null, 1, 0, words);
  assert.equal(view.style.marginBottom, (CLEAR + rem).toFixed(2) + "px", "a picture between two lines was read as the gap of a paragraph");
});

test("the snap writes the scroller's foot and nothing else: not its head, the title, the card's head or the answer", () => {
  let wrote = 0;
  for (const line of [LINE, LINE_LARGE]) {
    for (const panelBottom of [null, ...[1, 2, 3, 4, 5, 6].map(n => VIEW.top + 36 + n * 20)]) {
      for (const S of [1, 0.9, 0.8]) {
        for (const read of [false, true]) {
          const page = `${panelBottom == null ? "the page with no panel" : `the page with a panel ending at ${panelBottom}px`} at scale ${S}, ${line}px line${read ? "" : ", its lines not read"}`;
          const seatBottom = panelBottom == null ? VIEW.top : panelBottom + MARK_ROOM + SEAT_STEP;
          const { reply, view, head, title, rem } = card(12, line, panelBottom, S, 0, read ? tops(seatBottom, line, 6, 2) : null);
          assert.deepEqual(head, [], `${page} wrote on the title's head`);
          assert.deepEqual(title, [], `${page} wrote on the title`);
          assert.deepEqual(reply, [], `${page} wrote on the answer`);
          assert.ok(!view.written.includes("marginTop"), `${page} wrote a margin at the head of the scroller`);
          assert.ok(!view.written.includes("paddingTop"), `${page} wrote the scroller's own air at its head`);
          assert.ok(view.written.every(k => k === "marginBottom"), `${page} wrote ${view.written.join(", ")}`);
          if (!read) assert.equal(view.style.marginBottom || "", rem > 0.5 && rem < line - 0.5 ? (CLEAR + rem).toFixed(2) + "px" : "", `${page} spent its remainder elsewhere`);
          if (view.style.marginBottom) wrote++;
        }
      }
    }
  }
  assert.ok(wrote > 10, "no page had a remainder to spend");
});

test("the room is counted in the answer's own pixels, so a smaller stage lands on the same line as a full one", () => {
  // the old snap counted the room in screen pixels against a line of the answer's
  // own size, which left the cut up to 14px off a whole line at a stage scale below 1
  const seatBottom = PANEL_BOTTOM + MARK_ROOM + SEAT_STEP;
  for (const words of [null, tops(seatBottom, LINE, 9, 3)]) {
    const full = card(25, LINE, PANEL_BOTTOM, 1, 0, words);
    for (const S of [1, 0.95, 0.87, 0.8]) {
      const { view } = card(25, LINE, PANEL_BOTTOM, S, 0, words);
      assert.ok(Math.abs(parseFloat(view.style.marginBottom) - parseFloat(full.view.style.marginBottom)) < 0.011,
        `scale ${S} spent ${view.style.marginBottom} where the full stage spent ${full.view.style.marginBottom}${words ? "" : ", its lines not read"}`);
    }
  }
});

test("a room under one line is left as the sheet has it, and a move within half a pixel is not made", () => {
  assert.equal(card(3, LINE, null, 1, VIEW.bottom - VIEW.top - BAND - LINE + 1).view.style.marginBottom || "", "", "a room under a line was written on");
  const exact = card(3, LINE, null, 1, VIEW.bottom - VIEW.top - BAND - 10 * LINE);
  assert.equal(exact.view.style.marginBottom || "", "", "a room of whole lines was written on");
  // a line whose box ends 0.3px over the cut, its letters clear of it
  const near = card(25, LINE, null, 1, 0, tops(CUT - 0.3 - 20 * LINE, LINE).filter(t => t >= VIEW.top));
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
