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

function state(text: string, at?: number) { return api.freshState(C, FIELD, text, at); }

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
