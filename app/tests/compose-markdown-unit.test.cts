// The composer's Markdown, checked against the state a composer's editor is
// really created with: the vendored bundle, the card's renderer and
// compose-format.js loaded into a bare context, as the pages load them.
//
// No browser and no page. What the row draws is read off the decorations its
// layer hands the editor, at rest (nobody typing, so no marker is on show); a
// key is the binding the composer's own keymap holds, run on a stand-in view
// that has a state and a dispatch and nothing more.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

function load() {
  const context = vm.createContext({
    navigator: { platform: "MacIntel", vendor: "Apple Computer, Inc.", maxTouchPoints: 0, userAgent: "Macintosh" },
    console, URL,
  });
  for (const name of ["cm-markdown.js", "card-markdown.js", "compose-format.js"])
    vm.runInContext(readFileSync(path.join(ROOT, name), "utf8"), context, { filename: name });
  const C: any = vm.runInContext("CM6", context);
  const api: any = vm.runInContext("ComposeFormat", context);
  const card: CardMarkdownApi = vm.runInContext("CardMarkdown", context);
  return { C, api, card };
}
const { C, api, card } = load();
const FIELD = { shellClass: "compose-test", newline: (event: KeyboardEvent) => event.shiftKey, changed() {} };

function state(text: string, at?: number | { anchor: number; head: number }) { return api.freshState(C, FIELD, text, at); }

// every decoration the row's layer draws over the text, as "class text" or
// "hide text" for markup taken out of sight
function drawn(text: string) {
  const out: string[] = [];
  for (const set of state(text).facet(C.EditorView.decorations)) {
    if (typeof set === "function") continue;
    set.between(0, text.length, (from: number, to: number, value: any) => {
      if (from === to) return;
      out.push((value.spec && value.spec.class ? value.spec.class : "hide") + " " + text.slice(from, to));
    });
  }
  return out;
}

// A key as the composer's keymap holds it, run on a stand-in view: the text
// it leaves and whether a binding took the key at all
function press(text: string, at: number | { anchor: number; head: number }, name: string, shift = false) {
  let current = state(text, at);
  const view = {
    get state() { return current; },
    dispatch(...specs: any[]) {
      current = (specs[0] && specs[0].startState ? specs[0] : current.update(...specs)).state;
    },
  };
  for (const binding of current.facet(C.keymap).flat()) {
    const run = (binding.mac || binding.key) === name ? (shift ? binding.shift : binding.run) : null;
    if (run && run(view)) return { took: true, text: current.doc.toString() };
  }
  return { took: false, text: current.doc.toString() };
}

// the same, with where the pick ends up as well
function pressed(text: string, at: number | { anchor: number; head: number }, name: string, shift = false) {
  let current = state(text, at);
  const view = {
    get state() { return current; },
    dispatch(...specs: any[]) {
      current = (specs[0] && specs[0].startState ? specs[0] : current.update(...specs)).state;
    },
  };
  for (const binding of current.facet(C.keymap).flat()) {
    const run = (binding.mac || binding.key) === name ? (shift ? binding.shift : binding.run) : null;
    if (run && run(view)) {
      const pick = current.selection.main;
      return { took: true, text: current.doc.toString(), anchor: pick.anchor, head: pick.head };
    }
  }
  const pick = current.selection.main;
  return { took: false, text: current.doc.toString(), anchor: pick.anchor, head: pick.head };
}

// A paste of plain words, as the composer makes it: the text it leaves and
// where the caret is, or took: false when the paste is left to the editor
function pasted(text: string, words: string, at: number | { anchor: number; head: number }) {
  const before = state(text, at), made = api.pasteChange(C, before, words);
  if (!made) return { took: false, text, head: before.selection.main.head };
  const after = before.update({ changes: made.changes, selection: made.selection }).state;
  return { took: true, text: after.doc.toString(), head: after.selection.main.head };
}

// the classes of the line decorations the row draws, a line each
function lineClasses(text: string) {
  const out: string[] = text.split("\n").map(() => "");
  const doc = state(text).doc;
  for (const set of state(text).facet(C.EditorView.decorations)) {
    if (typeof set === "function") continue;
    set.between(0, text.length, (from: number, to: number, value: any) => {
      if (from === to && value.spec && value.spec.class !== undefined && doc.lineAt(from).from === from)
        out[doc.lineAt(from).number - 1] += (out[doc.lineAt(from).number - 1] ? " " : "") + value.spec.class;
    });
  }
  return out.map(classes => classes.split(" ").sort().join(" ").trim());
}

// --- links in angle brackets ------------------------------------------------

test("an address in angle brackets is a link without its brackets, in the row and the card", () => {
  assert.deepEqual(drawn("<https://x.y> z"), ["hide <", "cf-link https://x.y", "hide >"]);
  assert.equal(card.render("<https://x.y> z"),
    '<p><a href="https://x.y/" target="_blank" rel="noopener">https://x.y</a> z</p>');
  // one the card does not link stays as typed in both
  assert.deepEqual(drawn("<mailto:a@b.c> z"), []);
  assert.equal(card.render("<mailto:a@b.c> z"), "<p>&lt;mailto:a@b.c&gt; z</p>");
  assert.deepEqual(drawn("<a@b.c> z"), []);
});

// --- what a send takes from the row -------------------------------------------

test("a send leaves a carried empty marker out and keeps a code block's indent", () => {
  const sent = (text: string) => api.outgoing(text);
  // the marker a new line carried down, with nothing typed after it
  assert.equal(sent("- one\n- "), "- one");
  assert.equal(sent("- one\n-"), "- one");
  assert.equal(sent("1. a\n   1. b\n   2. "), "1. a\n   1. b");
  assert.equal(sent("1. a\n2. b\n3. "), "1. a\n2. b");
  assert.equal(sent("> hi\n> "), "> hi");
  assert.equal(sent("> - a\n> - "), "> - a");
  assert.equal(sent("- one  \n- \n"), "- one");
  // the first line's own indent goes with it; blank lines before it do not
  assert.equal(sent("    four spaces"), "    four spaces");
  assert.equal(sent("\n\n  \n    code\n    more\n\n"), "    code\n    more");
  assert.equal(sent("  \n\t \n"), "");
  // a marker on its own, or under a line that is no list and no quote, is
  // what was typed
  assert.equal(sent("-"), "-");
  assert.equal(sent("> "), ">");
  assert.equal(sent("```\n-"), "```\n-");
  assert.equal(sent("Title\n---"), "Title\n---");
  assert.equal(sent("- one\n- two"), "- one\n- two");
  // and the card draws what is sent: a block of code, and no stray marker
  assert.match(card.render(sent("    four spaces")), /^<div class="codeblockwrap"[^>]*>.*<code>four spaces<\/code>/);
  assert.equal(card.render(sent("- one\n- ")), "<ul><li>one</li></ul>");
});

// --- Tab on a first item ----------------------------------------------------------

test("Tab on a first item changes nothing, and keeps the key in the row", () => {
  assert.deepEqual(press("- one", 5, "Tab"), { took: true, text: "- one" });
  assert.deepEqual(press("1. one", 6, "Tab"), { took: true, text: "1. one" });
  assert.deepEqual(press("- a\n  - b", 9, "Tab"), { took: true, text: "- a\n  - b" });
  // a pick from the first item nests the ones under it and leaves it be
  assert.equal(press("- a\n- b\n- c", { anchor: 0, head: 11 }, "Tab").text, "- a\n  - b\n  - c");
  // the item above is found past a quote's angles
  assert.equal(press("> - a\n> - b", 11, "Tab").text, "> - a\n>   - b");
  // a line with no marker is the page's, whose Tab leaves the box
  assert.equal(press("words", 5, "Tab").took, false);
});

// --- Tab and Shift+Tab on a numbered item ----------------------------------------

test("a numbered item tabbed in starts at 1 and the list it left counts on", () => {
  const tab = (text: string, at: number | { anchor: number; head: number }) => press(text, at, "Tab").text;
  assert.equal(tab("1. a\n2. b\n3. c", 9), "1. a\n   1. b\n2. c");
  assert.equal(tab("1. a\n2. b", 9), "1. a\n   1. b");
  // every line of a pick, one after another
  assert.equal(tab("1. a\n2. b\n3. c\n4. d", { anchor: 5, head: 14 }), "1. a\n   1. b\n   2. c\n2. d");
  // under an item that already has a numbered list, it counts on in it
  assert.equal(tab("1. a\n   1. x\n2. b\n3. c", 17), "1. a\n   1. x\n   2. b\n2. c");
  // under bullets it starts a numbered list of its own
  assert.equal(tab("1. a\n   - x\n2. b", 16), "1. a\n   - x\n   1. b");
  // the same inside a quote, and with a bracket after the number
  assert.equal(tab("> 1. a\n> 2. b\n> 3. c", 13), "> 1. a\n>    1. b\n> 2. c");
  assert.equal(tab("1) a\n2) b\n3) c", 9), "1) a\n   1) b\n2) c");
  // a list written all in ones keeps its ones
  assert.equal(tab("1. a\n1. b\n1. c", 9), "1. a\n   1. b\n1. c");
  // the card numbers it as the row now shows it: 1, an inner 1, then 2
  assert.equal(card.render(tab("1. a\n2. b\n3. c", 9)), "<ol><li>a<ol><li>b</li></ol></li><li>c</li></ol>");
});

test("a numbered item brought out counts on from the item it came out of", () => {
  const out = (text: string, at: number) => press(text, at, "Tab", true).text;
  assert.equal(out("1. a\n   1. b", 11), "1. a\n2. b");
  // the items after it go under it and start at 1, and the outer list counts on
  assert.equal(out("1. a\n   1. b\n   2. c\n2. d", 11), "1. a\n2. b\n   1. c\n3. d");
  assert.equal(out("> 1. a\n>    1. b\n> 2. c", 16), "> 1. a\n> 2. b\n> 3. c");
  // out of a bullet it keeps its number, and bullets are never numbered
  assert.equal(out("- a\n  1. b", 10), "- a\n1. b");
  assert.equal(out("- a\n  - b", 9), "- a\n- b");
});

// --- a heading's closing hashes ---------------------------------------------------

test("a heading's closing hashes are left out of the row at rest, as the card leaves them", () => {
  assert.deepEqual(drawn("# Title #"), ["hide # ", "hide  #"]);
  assert.deepEqual(drawn("## Sub ##  "), ["hide ## ", "hide  ##  "]);
  assert.deepEqual(drawn("# C#"), ["hide # "], "hashes with no space before them are words");
  assert.equal(card.render("# Title #"), "<h1>Title</h1>");
  assert.equal(card.render("# C#"), "<h1>C#</h1>");
});

// --- Backspace takes one character ------------------------------------------------

test("Backspace takes a marker one character at a time", () => {
  const back = (text: string, at: number) => press(text, at, "Backspace").text;
  // a quote's angle
  assert.equal(back("> ", 2), ">");
  assert.equal(back("> hi\n> ", 7), "> hi\n>");
  assert.equal(back("> hi", 2), ">hi");
  assert.equal(back(">> deep", 3), ">>deep");
  // a bullet: the space, then the dash
  assert.equal(back("- ", 2), "-");
  assert.equal(back("-", 1), "");
  assert.equal(back("- one\n- ", 8), "- one\n-");
  assert.equal(back("- one\n- two", 8), "- one\n-two");
  // a number: the space, the stop, the digit
  assert.equal(back("1. ", 3), "1.");
  assert.equal(back("1.", 2), "1");
  assert.equal(back("12) ", 4), "12)");
  // a nested item, down through its blanks one at a time
  assert.equal(back("- a\n  - ", 8), "- a\n  -");
  assert.equal(back("- a\n  -", 7), "- a\n  ");
  assert.equal(back("- a\n    ", 8), "- a\n   ");
  assert.equal(back("- a\n  ", 6), "- a\n ");
  assert.equal(back("- a\n ", 5), "- a\n");
  // a line's end joins it to the line above, and a character is a character
  assert.equal(back("- a\n", 4), "- a");
  assert.equal(back("word", 4), "wor");
  assert.equal(back("a  b", 3), "a b");
  // Shift with Backspace does the same
  assert.equal(press("- ", 2, "Backspace", true).text, "-");
});

// --- a new line in the middle of an item --------------------------------------------

test("a new line in the middle of an item keeps no space either side of the break", () => {
  const nl = (text: string, at: number) => {
    const before = state(text, at), spec = api.newlineChange(C, before);
    const after = before.update({ changes: spec.changes, selection: spec.selection }).state;
    return [after.doc.toString(), after.selection.main.head];
  };
  assert.deepEqual(nl("- one two", 5), ["- one\n- two", 8]);
  assert.deepEqual(nl("- one two", 6), ["- one\n- two", 8]);
  assert.deepEqual(nl("- one   two", 6), ["- one\n- two", 8]);
  assert.deepEqual(nl("1. a b\n2. c", 4), ["1. a\n2. b\n3. c", 8]);
  assert.deepEqual(nl("> one two", 5), ["> one\n> two", 8]);
  // the marker keeps its own space, and a line with no marker breaks as typed
  assert.deepEqual(nl("- one", 2), ["- \n- one", 5]);
  assert.deepEqual(nl("one two", 3), ["one\n two", 4]);
});

// --- a line right after a list is a paragraph of its own -------------------------------

test("a line right after a list is its own paragraph, in the row and in the card", () => {
  const items = (text: string) => lineClasses(text).map(classes => /\bcf-li\b/.test(classes));
  // CommonMark would carry the line on into the last item; the card does not
  assert.deepEqual(items("- milk\n- eggs\nBuy them today"), [true, true, false]);
  assert.equal(card.render("- milk\n- eggs\nBuy them today"), "<ul><li>milk</li><li>eggs</li></ul><p>Buy them today</p>");
  assert.deepEqual(items("1. a\n2. b\nthen text"), [true, true, false]);
  assert.equal(card.render("1. a\n2. b\nthen text"), "<ol><li>a</li><li>b</li></ol><p>then text</p>");
  // indented under the item it is the item's second line, as it was
  assert.deepEqual(items("- one\n  more"), [true, true]);
  assert.equal(card.render("- one\n  more"), "<ul><li>one<br>more</li></ul>");
  // under a nested item, indented as far as the parent's words, it is the parent's
  assert.deepEqual(items("- a\n  - b\n  back in a"), [true, true, true]);
  assert.equal(card.render("- a\n  - b\n  back in a"), "<ul><li>a<ul><li>b</li></ul><p>back in a</p></li></ul>");
  // a quote ends the same way, and a list inside one ends where the quote does
  assert.equal(card.render("> - a\nlazy"), "<blockquote><ul><li>a</li></ul></blockquote><p>lazy</p>");
  assert.deepEqual(items("> - a\nlazy"), [true, false]);
  // a new line made after the list is an ordinary line
  const nl = (text: string, at: number) => {
    const before = state(text, at), spec = api.newlineChange(C, before);
    return before.update({ changes: spec.changes, selection: spec.selection }).state.doc.toString();
  };
  assert.equal(nl("- milk\nafter", 12), "- milk\nafter\n");
  // a quote written inside an item belongs to the item, and so do its lines
  assert.deepEqual(items("1. one\n   > two\n   > three"), [true, true, true]);
  assert.equal(nl("1. one\n   > two", 15), "1. one\n   > two\n   > ");
});

// --- a > with no space is a quote ------------------------------------------------------

test("an angle with words straight after it is a quote, as the card reads it", () => {
  assert.deepEqual(drawn(">hi"), ["hide >"]);
  assert.equal(card.render(">hi"), "<blockquote><p>hi</p></blockquote>");
  assert.deepEqual(lineClasses(">hi"), ["cf-quote"]);
  assert.deepEqual(drawn(">>x"), ["hide >>"]);
  assert.deepEqual(drawn("> >x"), ["hide > >"]);
  // an angle still being typed is the character it was typed as
  assert.deepEqual(drawn(">"), []);
  assert.deepEqual(drawn(">>"), []);
  assert.deepEqual(drawn("> >"), ["hide > "]);
  assert.deepEqual(lineClasses(">"), [""]);
  // the line between two paragraphs of a quote is part of it
  assert.deepEqual(drawn("> a\n>\n> b"), ["hide > ", "hide >", "hide > "]);
  assert.deepEqual(lineClasses("> a\n>\n> b"), ["cf-quote", "cf-quote", "cf-quote"]);
  assert.equal(card.render("> a\n>\n> b"), "<blockquote><p>a</p><p>b</p></blockquote>");
  // and so is a run of them, but not a lone one at the end of the quote
  assert.deepEqual(lineClasses("> a\n>\n>\n> b"), ["cf-quote", "cf-quote", "cf-quote", "cf-quote"]);
  assert.deepEqual(lineClasses("> a\n>"), ["cf-quote", ""]);
  assert.deepEqual(lineClasses(">\n> b"), ["", "cf-quote"]);
  // a new line carries the angle as it was typed, and an empty one ends the quote
  const nl = (text: string, at: number) => {
    const before = state(text, at), spec = api.newlineChange(C, before);
    return before.update({ changes: spec.changes, selection: spec.selection }).state.doc.toString();
  };
  assert.equal(nl(">hi", 3), ">hi\n>");
  assert.equal(nl("> a\n>\n> b", 5), "> a\n\n> b");
  assert.equal(nl(">", 1), ">\n");
  // lines pasted after the angle stay in the quote
  assert.deepEqual(pasted(">hi", "a\nb", 3), { took: true, text: ">hia\n>b", head: 7 });
  assert.equal(pasted(">", "a\nb", 1).took, false);
  assert.deepEqual(pasted("> ", "a\nb", 2), { took: true, text: "> a\n> b", head: 7 });
});

// --- lines pasted into a list item ------------------------------------------------------

test("lines pasted into a list item make an item each", () => {
  assert.deepEqual(pasted("- ", "alpha\nbeta\ngamma", 2), { took: true, text: "- alpha\n- beta\n- gamma", head: 22 });
  assert.deepEqual(pasted("* ", "a\nb", 2), { took: true, text: "* a\n* b", head: 7 });
  // a numbered list counts on, and the items after the paste follow
  assert.equal(pasted("1. ", "alpha\nbeta\ngamma", 3).text, "1. alpha\n2. beta\n3. gamma");
  assert.equal(pasted("1. a\n2. b", "x\ny", 4).text, "1. ax\n2. y\n3. b");
  assert.equal(pasted("1) a\n2) b\n3) c", "x\ny\nz", 4).text, "1) ax\n2) y\n3) z\n4) b\n5) c");
  // a nested item, an item inside a quote, and words after the caret
  assert.equal(pasted("- a\n  - ", "p\nq", 8).text, "- a\n  - p\n  - q");
  assert.equal(pasted("> - ", "u\nv", 4).text, "> - u\n> - v");
  assert.equal(pasted("- x", "a\nb", 2).text, "- a\n- bx");
  // blank lines make no item, and a trailing line break none either
  assert.equal(pasted("- ", "a\n\nb\n", 2).text, "- a\n- b");
  // lines that bring markers of their own, one line, and a caret that is not
  // past an item's marker are the editor's to paste
  assert.equal(pasted("- ", "- x\n- y", 2).took, false);
  assert.equal(pasted("- ", "one line", 2).took, false);
  assert.equal(pasted("- one", "a\nb", 1).took, false);
  assert.equal(pasted("plain", "a\nb", 5).took, false);
  // a pick across more than the line is left alone as well
  assert.equal(pasted("- a\n- b", "x\ny", { anchor: 2, head: 7 }).took, false);
});

// --- a block of code is drawn as the card draws it, and Tab indents in it -------------------------

test("a block of code is drawn in the card's face with its fences out of sight", () => {
  const text = "text\n```js\nlet a = 1;\n  b()\n```\nafter";
  assert.deepEqual(lineClasses(text),
    ["", "cf-codeblock cf-codefirst", "cf-codeblock", "cf-codeblock", "cf-codeblock cf-codelast", ""]);
  assert.deepEqual(drawn(text), ["hide ```js", "hide ```"]);
  // nothing inside a block is Markdown
  assert.deepEqual(drawn("```\n- a\n> b\n**c**\n```"), ["hide ```", "hide ```"]);
  // a fence still being typed has nothing to close it, and the block runs on
  assert.deepEqual(lineClasses("```\ncode\nmore"), ["cf-codeblock cf-codefirst", "cf-codeblock", "cf-codeblock cf-codelast"]);
  assert.deepEqual(drawn("```\ncode"), ["hide ```"]);
  // a line of backticks and words is a code span, and not a fence
  assert.deepEqual(lineClasses("```code``` x"), [""]);
  // inside a quote the angles are still the quote's
  assert.deepEqual(lineClasses("> ```\n> code\n> ```"),
    ["cf-codeblock cf-codefirst cf-quote", "cf-codeblock cf-quote", "cf-codeblock cf-codelast cf-quote"]);
});

test("Tab indents in a block of code and Shift+Tab outdents, and elsewhere Tab is as it was", () => {
  const tab = (text: string, at: number | { anchor: number; head: number }, shift = false) => pressed(text, at, "Tab", shift);
  // nothing picked: spaces to the next stop of four
  assert.deepEqual(tab("```\n\n```", 4), { took: true, text: "```\n    \n```", anchor: 8, head: 8 });
  assert.equal(tab("```\nab\n```", 6).text, "```\nab  \n```");
  assert.equal(tab("```\nabcd\n```", 8).text, "```\nabcd    \n```");
  // words picked: every line of the pick, the pick kept
  assert.deepEqual(tab("```\none\ntwo\n```", { anchor: 4, head: 11 }),
    { took: true, text: "```\n    one\n    two\n```", anchor: 8, head: 19 });
  // Shift+Tab takes one step off, down to the block's own indent and no further
  assert.equal(tab("```\n        deep\n```", 13, true).text, "```\n    deep\n```");
  assert.equal(tab("```\n  two\n```", 9, true).text, "```\ntwo\n```");
  assert.deepEqual(tab("```\ncode\n```", 8, true), { took: true, text: "```\ncode\n```", anchor: 8, head: 8 });
  assert.equal(tab("```\n\tcode\n```", 9, true).text, "```\ncode\n```");
  // inside a list item or a quote what holds the block there stays
  assert.equal(tab("- a\n  ```\n  code\n  ```", 15, true).text, "- a\n  ```\n  code\n  ```");
  assert.equal(tab("- a\n  ```\n      code\n  ```", 16, true).text, "- a\n  ```\n  code\n  ```");
  assert.equal(tab("> ```\n> code\n> ```", 12).text, "> ```\n> code    \n> ```");
  // the fences are not code, and the key is the page's there as anywhere else
  assert.equal(tab("```\nx\n```", 3).took, false);
  assert.equal(tab("```\nx\n```", 9).took, false);
  assert.equal(tab("words", 5).took, false);
  assert.equal(tab("words", 5, true).took, false);
  // and a pick that takes in a fence is not inside the block
  assert.equal(tab("```\nx\n```", { anchor: 0, head: 6 }).took, false);
});

// --- Command with B, I and K --------------------------------------------------------------

test("Command with B and I wraps picked words in stars and takes them off again", () => {
  const key = (name: string, text: string, from: number, to = from) =>
    pressed(text, { anchor: from, head: to }, name);
  assert.deepEqual(key("Mod-b", "two words", 4, 9), { took: true, text: "two **words**", anchor: 6, head: 11 });
  assert.deepEqual(key("Mod-i", "two words", 4, 9), { took: true, text: "two *words*", anchor: 5, head: 10 });
  // again over the same words, the stars come off
  assert.equal(key("Mod-b", "two **words**", 6, 11).text, "two words");
  assert.equal(key("Mod-i", "two *words*", 5, 10).text, "two words");
  // and over the words with the stars picked as well
  assert.equal(key("Mod-b", "two **words**", 4, 13).text, "two words");
  // bold and italic are separate: each is added and taken off alone
  assert.equal(key("Mod-i", "**words**", 2, 7).text, "***words***");
  assert.equal(key("Mod-b", "***words***", 3, 8).text, "*words*");
  assert.equal(key("Mod-i", "***words***", 3, 8).text, "**words**");
  // the blanks at the ends of the pick stay outside the stars
  assert.equal(key("Mod-b", "two words ", 3, 10).text, "two **words** ");
  // a pick over several lines is wrapped a line at a time, markers left out
  assert.equal(key("Mod-b", "one\ntwo words", 0, 13).text, "**one**\n**two words**");
  assert.equal(key("Mod-b", "- one\n- two", 0, 11).text, "- **one**\n- **two**");
  assert.equal(key("Mod-b", "**one**\n**two**", 0, 15).text, "one\ntwo");
  // nothing picked: the empty pair, caret between, and again the pair goes
  assert.deepEqual(key("Mod-b", "a ", 2), { took: true, text: "a ****", anchor: 4, head: 4 });
  assert.deepEqual(key("Mod-i", "a ", 2), { took: true, text: "a **", anchor: 3, head: 3 });
  assert.deepEqual(key("Mod-b", "a ****", 4), { took: true, text: "a ", anchor: 2, head: 2 });
  assert.deepEqual(key("Mod-i", "a **", 3), { took: true, text: "a ", anchor: 2, head: 2 });
  // what the row draws and the card draws is bold
  assert.deepEqual(drawn("two **words**"), ["hide **", "hide **", "cf-strong **words**"]);
  assert.equal(card.render("two **words**"), "<p>two <b>words</b></p>");
});

test("Command with K makes picked words a link and waits for its address", () => {
  const key = (text: string, from: number, to = from) => pressed(text, { anchor: from, head: to }, "Mod-k");
  assert.deepEqual(key("see docs", 4, 8), { took: true, text: "see [docs]()", anchor: 11, head: 11 });
  assert.deepEqual(key("see ", 4), { took: true, text: "see []()", anchor: 5, head: 5 });
  // the blanks at the ends of the pick stay outside, and a pick over several
  // lines is no link, though the key stays in the row
  assert.equal(key("see docs ", 4, 9).text, "see [docs]() ");
  assert.deepEqual(key("one\ntwo", 0, 7), { took: true, text: "one\ntwo", anchor: 0, head: 7 });
});
