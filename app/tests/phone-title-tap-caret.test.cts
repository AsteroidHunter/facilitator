// A tap past the last word of a wrapped line of a card's title, on the phone, keeps the
// caret on the line tapped. The tap lands on the offset the next line starts at, which
// is also the end of the line tapped; Chrome draws the caret at the end of that line,
// and an iPhone at the start of the next. On a title cut at its second line the next
// line is the hidden third, so the caret stood below the two lines on show. The page
// moves such a caret back before the spaces the line wraps at (titleTapCaret).
// titleTapCaret runs out of m.html over a small document whose lines are laid out by
// a table of which line each letter stands on. No browser, server or live board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const PHONE = fs.readFileSync(path.join(__dirname, "..", "m.html"), "utf8");

function between(start: string, end: string) {
  const at = PHONE.indexOf(start);
  assert.ok(at >= 0, `missing ${start}`);
  const to = PHONE.indexOf(end, at + start.length);
  assert.ok(to > at, `missing ${end}`);
  return PHONE.slice(at, to + end.length);
}

const TITLE = "Quiet announcements: grouped by topic, or only what the orchestrator flags";
// the title on a 375 point phone: where each of its three lines starts
const STARTS = [0, 32, 56];
const LINE = 25;
const TOP = 58;   // the title's top on the page

interface FakeText { nodeType: 3; data: string }
interface FakeRect { top: number; bottom: number; height: number }

// the page's title, its words and the selection a tap left in it, at offset `at`
function world(at: number, { editable = true, collapsed = true } = {}) {
  const node: FakeText = { nodeType: 3, data: TITLE };
  const title = { isContentEditable: editable, contains: (n: unknown) => n === node };
  const lineOf = (i: number) => STARTS.filter(s => s <= i).length - 1;
  const sel = {
    rangeCount: 1, isCollapsed: collapsed, focusNode: node as FakeText | null, focusOffset: at,
    moved: null as number | null,
    collapse(n: unknown, offset: number) { assert.equal(n, node); this.focusOffset = offset; this.moved = offset; },
  };
  const document = {
    createRange() {
      let from = 0;
      return {
        setStart(_n: unknown, i: number) { from = i; },
        setEnd() {},
        getBoundingClientRect(): FakeRect { const top = TOP + lineOf(from) * LINE; return { top, bottom: top + 24, height: 24 }; },
      };
    },
  };
  const context: { document: typeof document; getSelection: () => typeof sel; api?: (t: typeof title, y: number) => void } =
    { document, getSelection: () => sel };
  vm.runInNewContext(between("function titleTapCaret(", "\n}\n") + "\nthis.api = titleTapCaret;", context);
  return { tap: (y: number) => context.api!(title, y), sel };
}
const lineMiddle = (line: number) => TOP + line * LINE + 12;

test("a tap past the end of the second line keeps the caret at the end of that line", () => {
  // the tap lands on 56, the first letter of the hidden third line ("orchestrator")
  const w = world(56);
  w.tap(lineMiddle(1));
  assert.equal(w.sel.moved, 55);
  assert.equal(TITLE.slice(0, 55).endsWith("what the"), true);
});

test("a tap past the end of the first line keeps the caret on the first line", () => {
  const w = world(32);
  w.tap(lineMiddle(0));
  assert.equal(w.sel.moved, 31);
  assert.equal(TITLE.slice(0, 31).endsWith("grouped by"), true);
});

test("a tap at the start of a line leaves the caret at the start of that line", () => {
  const w = world(32);
  w.tap(lineMiddle(1));
  assert.equal(w.sel.moved, null);
  assert.equal(w.sel.focusOffset, 32);
});

test("a caret inside a line is left where the tap put it", () => {
  for (const at of [5, 6, 21, 38, 40, 54, 69]) {
    const w = world(at);
    w.tap(lineMiddle(STARTS.filter(s => s <= at).length - 1));
    assert.equal(w.sel.moved, null, `offset ${at}`);
  }
});

test("nothing moves at the end of the words, out of a title being renamed, or over a selection", () => {
  let w = world(TITLE.length);
  w.tap(lineMiddle(2));
  assert.equal(w.sel.moved, null);
  w = world(56, { editable: false });
  w.tap(lineMiddle(1));
  assert.equal(w.sel.moved, null);
  w = world(56, { collapsed: false });
  w.tap(lineMiddle(1));
  assert.equal(w.sel.moved, null);
});

test("the title's own tap runs it once the caret is down", () => {
  assert.match(PHONE, /titleEl\.addEventListener\("mousedown", \(\) => \{ if \(!titleEl\.isContentEditable\) editTitle\(b\.id, \{ fromClick: true \}\); \}\);\n.*\n\s+titleEl\.addEventListener\("click", e => titleTapCaret\(titleEl, e\.clientY\)\);/);
});
