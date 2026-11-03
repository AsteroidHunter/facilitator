// The typing walk's reference, checked on its own: the rules it holds the row
// to (compose-walk-model.cjs), each pinned on the case it was written for, and
// the walk's matrix (compose-walk-matrix.cjs), every cell of which has to have
// an answer. No browser.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const M: import("./compose-walk-model.cts").Api = require("./compose-walk-model.cts");
const W: import("./compose-walk-matrix.cts").Api = require("./compose-walk-matrix.cts");

const C = M.loadEditor();
const caret: (p: number) => ComposeWalkRange[] = p => [{ from: p, to: p }];
const lines = (doc: string, at: number) => M.drawn(C, doc, caret(at));
const nl = (doc: string, a: number, h = a) => M.newline(M.st(doc, a, h)).state;
const bs = (doc: string, at: number) => M.backspace(M.st(doc, at), "formatted").state;

test("a dash and a space under a line of text is a bullet at once, as on an empty first line", () => {
  for (const doc of ["text\n- ", "- "]) {
    const last = lines(doc, doc.length).pop()!;
    assert.equal(last.bullet, true, JSON.stringify(doc));
    assert.equal(last.item, true, JSON.stringify(doc));
    assert.equal(last.shown, "• ");
  }
  assert.deepEqual(lines("text\n* ", 7)[1].shown, "• ");
  assert.equal(lines("text\n2. a", 9)[1].item, true, "a number other than one starts a list under text too");
  assert.equal(lines("text\n-", 6)[1].bullet, false, "a dash without its space is still a dash");
  assert.deepEqual(nl("text\n- ", 7), M.st("text\n", 5), "a new line on it ends the list");
  assert.deepEqual(bs("text\n- ", 7), M.st("text\n-", 6), "Backspace takes one character");
});

test("inline markup shows only while the caret touches its span", () => {
  const doc = "**bold** and *it*";
  assert.deepEqual(lines(doc, 13)[0].shown, "bold and *it*");
  assert.deepEqual(lines(doc, 4)[0].shown, "**bold** and it");
  assert.deepEqual(lines(doc, 8)[0].runs, [["**bold**", "s"], ["it", "e"]], "the edge of a span counts as touching it");
  assert.deepEqual(lines("see `code` and [link](https://x.y)", 0)[0].shown, "see code and link");
});

test("a heading's hashes show while the caret is on its line", () => {
  assert.deepEqual(lines("# Title\nbody", 12).map(l => [l.shown, l.heading]), [["Title", 1], ["body", 0]]);
  assert.deepEqual(lines("# Title\nbody", 3)[0].shown, "# Title");
  assert.equal(lines("#Title", 0)[0].heading, 0, "a heading begins once its space is typed");
  assert.deepEqual(lines("# Title #\nbody", 14)[0].shown, "Title", "closing hashes are left out as the card leaves them");
  assert.deepEqual(lines("# Title #\nbody", 3)[0].shown, "# Title #");
  assert.deepEqual(lines("# C#\nbody", 9)[0].shown, "C#", "hashes with no space before them are words");
});

test("the quote's angles are never shown once their space or words follow them", () => {
  assert.deepEqual(lines("> said", 6)[0],
    { shown: "said", runs: [], quote: true, item: false, bullet: false, heading: 0, code: false });
  assert.equal(lines(">said", 5)[0].quote, true, "words straight after the angle make a quote, as the card reads it");
  assert.equal(lines(">said", 5)[0].shown, "said");
  // an angle still being typed, alone or with another after it, stays on show
  assert.deepEqual(lines(">", 1)[0].shown, ">");
  assert.deepEqual(lines(">>", 2)[0].shown, ">>");
  // and one alone on a line between two quoted lines is part of the quote
  assert.deepEqual(lines("> a\n>\n> b", 9).map(l => [l.shown, l.quote]), [["a", true], ["", true], ["b", true]]);
  assert.deepEqual(lines("> a\n>", 5).map(l => [l.shown, l.quote]), [["a", true], [">", false]]);
  assert.deepEqual(lines(">\n> b", 5).map(l => [l.shown, l.quote]), [[">", false], ["b", true]]);
});

test("a line with no marker that is not indented under an item ends the list", () => {
  const kinds = (doc: string) => M.structure(doc).map(l => l.kind);
  assert.deepEqual(kinds("- milk\n- eggs\nBuy them today"), ["item", "item", "plain"]);
  assert.deepEqual(kinds("1. a\n2. b\nthen text"), ["item", "item", "plain"]);
  assert.deepEqual(kinds("- one\n  more"), ["item", "cont"]);
  assert.deepEqual(kinds("- a\n  - b\n  back in a"), ["item", "item", "cont"]);
  assert.deepEqual(kinds("> - a\nlazy"), ["item", "plain"]);
  assert.deepEqual(lines("- milk\n- eggs\nBuy", 18).map(l => l.item), [true, true, false]);
  // so a new line after it is an ordinary line
  assert.deepEqual(nl("- milk\nafter", 12), M.st("- milk\nafter\n", 13));
});

test("a block of code is drawn on its tint with its fences out of sight until the caret is on one", () => {
  const doc = "text\n```js\nlet a\n```\nafter";
  assert.deepEqual(lines(doc, 0).map(l => [l.shown, l.code]),
    [["text", false], ["", true], ["let a", true], ["", true], ["after", false]]);
  assert.deepEqual(lines(doc, 7).map(l => l.shown), ["text", "```js", "let a", "", "after"]);
  assert.deepEqual(lines(doc, 12).map(l => l.shown), ["text", "", "let a", "", "after"]);
  assert.deepEqual(lines(doc, 17).map(l => l.shown), ["text", "", "let a", "```", "after"]);
  assert.deepEqual(lines("```\ncode", 8).map(l => [l.shown, l.code]), [["", true], ["code", true]], "a block never closed runs on");
  assert.equal(lines("    four spaces", 0)[0].code, false, "an indented line is not drawn as code");
});

test("Tab indents in a block of code, Shift+Tab outdents, and a fence's own lines leave the key to the page", () => {
  const tab = (doc: string, a: number, shift = false, h = a) => M.tab(M.st(doc, a, h), shift, "formatted");
  assert.deepEqual(tab("```\n\n```", 4).state, M.st("```\n    \n```", 8));
  assert.deepEqual(tab("```\nab\n```", 6).state, M.st("```\nab  \n```", 8), "up to the next stop of four");
  assert.deepEqual(tab("```\none\ntwo\n```", 4, false, 11).state, M.st("```\n    one\n    two\n```", 8, 19));
  assert.deepEqual(tab("```\n        deep\n```", 13, true).state, M.st("```\n    deep\n```", 9));
  assert.deepEqual(tab("```\ncode\n```", 8, true).state, M.st("```\ncode\n```", 8), "nothing to take off, and the key stays");
  assert.equal(tab("```\ncode\n```", 8, true).blurred, undefined);
  assert.equal(tab("```\nx\n```", 3).blurred, true);
  assert.equal(tab("```\nx\n```", 0, false, 6).blurred, true, "a pick taking in a fence is not in the block");
  assert.equal(tab("words", 5).blurred, true);
});

test("lines pasted into a list item make an item each", () => {
  const paste = (doc: string, at: number, data: ComposeWalkPaste, h = at) => M.paste(M.st(doc, at, h), data, "formatted", C);
  assert.deepEqual(paste("- ", 2, { plain: "alpha\nbeta\ngamma" }), M.st("- alpha\n- beta\n- gamma", 22));
  assert.deepEqual(paste("1. ", 3, { plain: "alpha\nbeta\ngamma" }), M.st("1. alpha\n2. beta\n3. gamma", 25));
  assert.deepEqual(paste("1. a\n2. b", 4, { plain: "x\ny" }), M.st("1. ax\n2. y\n3. b", 10), "the items after follow");
  assert.deepEqual(paste("- a\n  - ", 8, { plain: "p\nq" }), M.st("- a\n  - p\n  - q", 15));
  assert.deepEqual(paste("> - ", 4, { plain: "u\nv" }), M.st("> - u\n> - v", 11));
  assert.deepEqual(paste("- ", 2, { plain: "a\n\nb\n" }), M.st("- a\n- b", 7), "a blank line makes no item");
  assert.deepEqual(paste("- ", 2, { plain: "- x\n- y" }), M.st("- - x\n- y", 9), "lines with markers of their own go as they are");
  assert.deepEqual(paste("- ", 2, { plain: "one line" }), M.st("- one line", 10));
  assert.deepEqual(M.paste(M.st("- ", 2), { plain: "a\nb" }, "plain", C), M.st("- a\nb", 5), "the plain field takes them as they are");
});

test("a new line carries a list or a quote down and ends it on an empty one", () => {
  assert.deepEqual(nl("- a", 3), M.st("- a\n- ", 6));
  assert.deepEqual(nl("- hel lo", 6), M.st("- hel\n- lo", 8), "the space before the caret is not kept");
  assert.deepEqual(nl("- hel lo", 5), M.st("- hel\n- lo", 8), "nor the space after it");
  assert.deepEqual(nl("> one  two", 5), M.st("> one\n> two", 8));
  assert.deepEqual(nl("1. a\n2. b\n3. c", 4), M.st("1. a\n2. \n3. b\n4. c", 8), "the numbers after it count on");
  assert.deepEqual(nl("1. a\n1. b", 4), M.st("1. a\n2. \n1. b", 8), "a list of ones is left as written");
  assert.deepEqual(nl("- a\n  - ", 8), M.st("- a\n- ", 6), "an empty nested item moves out a level");
  assert.deepEqual(nl("> said", 6), M.st("> said\n> ", 9));
  assert.deepEqual(nl("> said\n> ", 9), M.st("> said\n", 7), "an empty quoted line ends the quote");
  assert.deepEqual(nl("> - q", 5), M.st("> - q\n> - ", 10));
  assert.deepEqual(nl("> - ", 4), M.st("> ", 2), "the list inside a quote ends and the quote stays");
  assert.deepEqual(nl("- a", 1), M.st("-\n a", 2), "a break inside the marker carries nothing");
  assert.deepEqual(nl("```\n- x", 7), M.st("```\n- x\n", 8), "nothing is carried inside code");
  assert.deepEqual(nl("- one", 2, 5), M.st("- \n- ", 5), "picked words make way for the next item");
});

test("Backspace takes a marker one character at a time", () => {
  assert.deepEqual(bs("- a", 2), M.st("-a", 1));
  assert.deepEqual(bs("-a", 1), M.st("a", 0));
  assert.deepEqual(bs("- ", 2), M.st("-", 1));
  assert.deepEqual(bs("1. ", 3), M.st("1.", 2));
  assert.deepEqual(bs("- a\n- b", 6), M.st("- a\n-b", 5), "a later item's marker does not become its indent");
  assert.deepEqual(bs("> a", 2), M.st(">a", 1), "after a quote's angles only the space goes");
  assert.deepEqual(bs("> ", 2), M.st(">", 1));
  assert.deepEqual(bs("> hi\n> ", 7), M.st("> hi\n>", 6));
  assert.deepEqual(bs(">> deep", 3), M.st(">>deep", 2));
  assert.deepEqual(bs(">>x", 2), M.st(">x", 1), "the angles hidden before the caret go one at a time");
  assert.deepEqual(bs("- a\n    b", 8), M.st("- a\n   b", 7), "the blanks go one at a time too");
  assert.deepEqual(bs("ok \u{1F44D}\u{1F3FD}", 7), M.st("ok ", 3), "an emoji goes whole");
});

test("lines pasted into a quote stay in it", () => {
  const paste = (doc: string, at: number, data: ComposeWalkPaste) => M.paste(M.st(doc, at), data, "formatted", C);
  assert.deepEqual(paste("> ", 2, { plain: "one\r\ntwo" }), M.st("> one\n> two", 11));
  assert.deepEqual(paste(">> deep", 7, { plain: "a\nb" }), M.st(">> deepa\n>> b", 13));
  assert.deepEqual(paste("> ", 2, { plain: "a\nb", html: "<p>a</p><p>b</p>", markdown: "a\n\nb" }),
                   M.st("> a\n> \n> b", 10), "a paragraph break stays inside the quote");
  assert.deepEqual(paste("hi", 2, { plain: "a\nb" }), M.st("hia\nb", 5), "outside a quote the words go as they are");
  assert.deepEqual(M.paste(M.st("> ", 2), { plain: "a\nb" }, "plain", C), M.st("> a\nb", 5), "the plain field takes them as they are");
});

test("Tab nests a list item and Shift+Tab brings it out; elsewhere Tab leaves the box", () => {
  assert.deepEqual(M.tab(M.st("- a\n- b", 7), false, "formatted").state, M.st("- a\n  - b", 9));
  assert.deepEqual(M.tab(M.st("- a\n  - b", 9), true, "formatted").state, M.st("- a\n- b", 7));
  assert.deepEqual(M.tab(M.st("- a", 3), false, "formatted").state, M.st("- a", 3), "a first item stays where it is");
  assert.deepEqual(M.tab(M.st("- a\n- b\n- c", 0, 11), false, "formatted").state, M.st("- a\n  - b\n  - c", 0, 15),
                   "a pick's lines go one after another");
  assert.equal(M.tab(M.st("hello", 2), false, "formatted").blurred, true);
  assert.equal(M.tab(M.st("- a", 2), false, "plain").blurred, true);
});

test("a numbered item is numbered where Tab or Shift+Tab puts it", () => {
  const tab = (doc: string, a: number, shift = false, h = a) => M.tab(M.st(doc, a, h), shift, "formatted").state;
  assert.deepEqual(tab("1. a\n2. b", 9), M.st("1. a\n   1. b", 12), "it starts the list under the item above at 1");
  assert.deepEqual(tab("1. a\n2. b\n3. c", 9), M.st("1. a\n   1. b\n2. c", 12), "the list it left counts on");
  assert.deepEqual(tab("1. a\n2. b", 5), M.st("1. a\n   1. b", 8), "a caret before the marker moves with it");
  assert.deepEqual(tab("1. a\n   1. x\n2. b\n3. c", 17), M.st("1. a\n   1. x\n   2. b\n2. c", 20));
  assert.deepEqual(tab("1. a\n1. b\n1. c", 9), M.st("1. a\n   1. b\n1. c", 12), "ones stay ones");
  assert.deepEqual(tab("1. a\n2. b\n3. c\n4. d", 5, false, 14), M.st("1. a\n   1. b\n   2. c\n2. d", 8, 20));
  assert.deepEqual(tab("1. a\n   1. b", 11, true), M.st("1. a\n2. b", 8));
  assert.deepEqual(tab("1. a\n   1. b\n   2. c\n2. d", 11, true), M.st("1. a\n2. b\n   1. c\n3. d", 8));
  assert.deepEqual(tab("- a\n  1. b", 10, true), M.st("- a\n1. b", 8), "out of a bullet it keeps its number");
});

test("the matrix places a caret at every kind of marker, angle, hash and span", () => {
  const labels: (doc: string) => string[] = doc => W.positions(doc, C).map(p => p.label);
  for (const [doc, want] of [
    // (a place already made under another name keeps its first one)
    ["- one\n  - two", ["line 1 inside a marker", "line 1 after a marker", "line 2 before a marker", "line 2 inside the indent"]],
    ["1. one", ["line 1 inside a marker", "line 1 after a marker"]],
    ["> quoted", ["line 1 after an angle's space"]],
    ["text\n> q", ["line 2 after an angle's space"]],
    ["- > q", ["line 1 after an angle's space"]],
    ["# Title", ["line 1 inside the hashes", "line 1 after the hashes"]],
    ["**bold** x", ["bold marker start", "between the bold marker's characters", "the whole bold picked", "inside the bold"]],
    ["a `c` [l](https://x.y)", ["before the code", "before the link", "link marker end", "the link's words picked"]],
  ] satisfies [string, string[]][]) {
    const have = labels(doc);
    for (const label of want) assert.ok(have.includes(label), `${JSON.stringify(doc)} has no position "${label}": ${have.join(", ")}`);
  }
  // and no caret between angles drawn away, which nobody can reach
  assert.ok(!W.positions(">> deep", C).some(p => p.head === 1), "a caret between hidden angles");
});

test("every cell of the walk's matrix has an answer", () => {
  let cells = 0;
  for (const face of ["formatted", "plain"]) {
    for (const doc of Object.values(W.SHAPES)) {
      for (const at of W.positions(doc, C, new Set(), face)) {
        for (const edit of W.edits(face)) {
          let s = M.st(doc, at.anchor, at.head);
          for (const step of edit.steps) {
            const want = W.step(s, step, face, null);
            assert.ok(want && (want.state || want.vertical || want.paragraph || want.blurred), edit.name);
            if (!want.state || want.blurred) break;
            s = want.state;
            if (face === "formatted") M.drawn(C, s.doc, [{ from: Math.min(s.anchor, s.head), to: Math.max(s.anchor, s.head) }]);
          }
          cells++;
        }
      }
    }
  }
  assert.ok(cells > 50000, "the matrix holds " + cells + " cells");
});
