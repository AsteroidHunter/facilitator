// Cards named in a message, without a browser. The renderer draws [[title]] as a link only
// for a title the board found a card for (refs), and leaves every other [[ ]] as typed, and
// draws nothing when there are no refs, which is what an older board sends. A title whose id
// is "" is one no card has yet: drawn fainter, as no link, with nothing to open. The list under
// [[ in a card's typing row is worked out by two plain functions of card-logic.js: where the
// brackets are being written, and which titles it offers.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const vm: typeof import("node:vm") = require("node:vm");

const markdown: CardMarkdownApi = require("../card-markdown.js");

const link = (id: string, title: string) => `<span class="cardlink" role="link" data-card="${id}">${title}</span>`;

test("a title with a card behind it is drawn as a link and no other brackets are", () => {
  assert.equal(markdown.render("see [[Garden plan]] now", { "Garden plan": "m12" }),
    `<p>see ${link("m12", "Garden plan")} now</p>`);
  assert.equal(markdown.render("see [[Nothing]] now", { "Garden plan": "m12" }), "<p>see [[Nothing]] now</p>",
    "a title the board found no card for stays as typed");
  assert.equal(markdown.render("see [[Garden plan]] now", {}), "<p>see [[Garden plan]] now</p>");
  assert.equal(markdown.render("see [[Garden plan]] now", null), "<p>see [[Garden plan]] now</p>");
  assert.equal(markdown.render("see [[Garden plan]] now"), "<p>see [[Garden plan]] now</p>",
    "an older board sends no refs and the words read exactly as they did");
  assert.equal(markdown.render("see [[garden plan]]", { "Garden plan": "m12" }), "<p>see [[garden plan]]</p>",
    "only the exact title names a card");
  assert.equal(markdown.render("[[Garden plan]] and [[Garden plan]]", { "Garden plan": "m12" }),
    `<p>${link("m12", "Garden plan")} and ${link("m12", "Garden plan")}</p>`);
});

test("a title written in code, behind a backslash or across brackets names nothing", () => {
  const refs = { "Garden plan": "m12" };
  assert.equal(markdown.render("`[[Garden plan]]`", refs), '<p><code class="inlinecode">[[Garden plan]]</code></p>');
  assert.equal(markdown.render("\\[[Garden plan]]", refs), "<p>[[Garden plan]]</p>");
  assert.doesNotMatch(markdown.render("```\n[[Garden plan]]\n```", refs), /cardlink/);
  assert.doesNotMatch(markdown.render("    [[Garden plan]]", refs), /cardlink/);
  assert.doesNotMatch(markdown.render("[[Garden [plan]]", { "Garden [plan": "m1" }), /cardlink/,
    "a title cannot hold a bracket");
  assert.doesNotMatch(markdown.render("[[Garden\nplan]]", { "Garden\nplan": "m1" }), /cardlink/,
    "a title cannot run over a line");
  assert.doesNotMatch(markdown.render("[[]]", { "": "m1" }), /cardlink/);
});

test("a title is drawn inside the other things a line can hold, and is only text and an id", () => {
  const refs = { "Garden plan": "m12", "<b>&": "m3", "constructor": "m4" };
  assert.match(markdown.render("- item [[Garden plan]]\n- **bold [[Garden plan]]**", refs),
    new RegExp(`<li>item ${link("m12", "Garden plan")}</li>`));
  assert.match(markdown.render("# Heading [[Garden plan]]", refs), /<h1>Heading <span class="cardlink"/);
  assert.match(markdown.render("> quoted [[Garden plan]]", refs), /<blockquote><p>quoted <span class="cardlink"/);
  assert.match(markdown.render("| a |\n| --- |\n| [[Garden plan]] |", refs), /<td>.*cardlink/);
  assert.match(markdown.render("**bold [[Garden plan]]**", refs), new RegExp(`<b>bold ${link("m12", "Garden plan")}</b>`));
  assert.equal(markdown.render("[[<b>&]]", refs), `<p>${link("m3", "&lt;b&gt;&amp;")}</p>`, "the title is escaped");
  assert.equal(markdown.render("[[x]]", { x: 'm1" onclick="alert(1)' }),
    '<p><span class="cardlink" role="link" data-card="m1&quot; onclick=&quot;alert(1)">x</span></p>',
    "the id cannot leave its attribute");
  assert.doesNotMatch(markdown.render("[[toString]] [[__proto__]]", {}), /cardlink/,
    "a name every object has is not a title");
  assert.equal(markdown.render("[[constructor]]", Object.create(null, { constructor: { value: "m4", enumerable: true } })),
    `<p>${link("m4", "constructor")}</p>`);
});

test("a function stands for the refs, and is asked only about titles that are written out", () => {
  const asked: string[] = [];
  const html = markdown.render("[[A]] `[[B]]` \\[[C]] [[D]]", title => {
    asked.push(title);
    return title === "A" ? "m1" : null;
  });
  assert.deepEqual([...new Set(asked)], ["A", "D"]);
  assert.equal(html, `<p>${link("m1", "A")} <code class="inlinecode">[[B]]</code> [[C]] [[D]]</p>`);
});

const wait = (title: string) => `<span class="cardwait">${title}</span>`;

test("a title no card has yet is drawn fainter, as no link and with nothing to open", () => {
  assert.equal(markdown.render("see [[Later card]] now", { "Later card": "" }), `<p>see ${wait("Later card")} now</p>`);
  assert.doesNotMatch(markdown.render("[[Later card]]", { "Later card": "" }), /data-card|role=|class="cardlink"/);
  assert.equal(markdown.render("[[Made]] and [[Later card]] and [[Typed]]", { Made: "m3", "Later card": "" }),
    `<p>${link("m3", "Made")} and ${wait("Later card")} and [[Typed]]</p>`, "a waiting title is not a title with no entry");
  assert.equal(markdown.render("[[<b>&]]", { "<b>&": "" }), `<p>${wait("&lt;b&gt;&amp;")}</p>`, "the title is escaped");
  assert.equal(markdown.render("**bold [[Later card]]**", { "Later card": "" }), `<p><b>bold ${wait("Later card")}</b></p>`);
  assert.equal(markdown.render("`[[Later card]]` \\[[Later card]]", { "Later card": "" }),
    '<p><code class="inlinecode">[[Later card]]</code> [[Later card]]</p>', "nothing in code or behind a backslash waits");
  assert.equal(markdown.render("[[Later card]]", {}), "<p>[[Later card]]</p>", "no entry is the characters as typed");
  assert.equal(markdown.render("[[toString]]", {}), "<p>[[toString]]</p>", "a name every object has is not waiting");
  const asked: string[] = [];
  assert.equal(markdown.render("[[A]] [[B]] [[C]]", title => { asked.push(title); return title === "A" ? "m1" : title === "B" ? "" : null; }),
    `<p>${link("m1", "A")} ${wait("B")} [[C]]</p>`, "a function answers \"\" for a title no card has yet");
});

test("a title after continues::, split from:: or merged into:: is drawn in a short line in parentheses saying what was done", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  const garden = link("m12", "Garden plan");
  assert.equal(markdown.render("continues:: [[Garden plan]]", refs), `<p>(Continued from ${garden}.)</p>`);
  assert.equal(markdown.render("split from:: [[Garden plan]]", refs), `<p>(Split from ${garden}.)</p>`);
  assert.equal(markdown.render("merged into:: [[Garden plan]]", refs), `<p>(Merged into ${garden}.)</p>`);
  assert.doesNotMatch(markdown.render("continues:: [[Garden plan]]", refs), /continues|::|class="(?!cardlink")/,
    "the typed word and colons are gone, and the title is the same link as anywhere else");
  assert.equal(markdown.render("Continues::[[Garden plan]]", refs), `<p>(Continued from ${garden}.)</p>`, "any case, and no space needed");
  assert.equal(markdown.render("SPLIT   FROM::\t[[Garden plan]]", refs), `<p>(Split from ${garden}.)</p>`, "the words are the same whatever the case or the spaces");
  assert.equal(markdown.render("MERGED INTO:: [[Garden plan]]", refs), `<p>(Merged into ${garden}.)</p>`);
  assert.equal(markdown.render("This card continues:: [[Garden plan]] today", refs),
    `<p>This card (Continued from ${garden}.) today</p>`, "the rest of the line is as it was written");
  assert.equal(markdown.render("- merged into:: [[Garden plan]]\n- **continues:: [[Garden plan]]**", refs),
    `<ul><li>(Merged into ${garden}.)</li><li><b>(Continued from ${garden}.)</b></li></ul>`);
  assert.equal(markdown.render("> split from:: [[Garden plan]]", refs), `<blockquote><p>(Split from ${garden}.)</p></blockquote>`);
  assert.equal(markdown.render("continues:: [[Garden plan]]\nsplit from:: [[Garden plan]]", refs),
    `<p>(Continued from ${garden}.)<br>(Split from ${garden}.)</p>`, "each line on its own");
  assert.equal(markdown.render("split from:: [[Later card]]", refs), `<p>(Split from ${wait("Later card")}.)</p>`,
    "a title no card has yet is the same sentence with the faint title");
});

test("new:: before a title is read and left out the same way, over a card still to be made or one that is there", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  assert.equal(markdown.render("new:: [[Later card]]", refs), `<p>${wait("Later card")}</p>`);
  assert.equal(markdown.render("Split off as NEW::[[Later card]] today", refs), `<p>Split off as ${wait("Later card")} today</p>`);
  assert.equal(markdown.render("new:: [[Garden plan]]", refs), `<p>${link("m12", "Garden plan")}</p>`);
  assert.equal(markdown.render("new:: [[Nothing]]", refs), "<p>new:: [[Nothing]]</p>", "a title with no entry stays as typed");
  assert.equal(markdown.render("renew:: [[Later card]]", refs), `<p>renew:: ${wait("Later card")}</p>`, "not after a letter");
});

test("the same lines over a title no card has yet say the same with the title fainter", () => {
  const refs = { "Later card": "" };
  assert.equal(markdown.render("continues:: [[Later card]]", refs), `<p>(Continued from ${wait("Later card")}.)</p>`);
  assert.equal(markdown.render("split from:: [[Later card]] and merged into:: [[Later card]]", refs),
    `<p>(Split from ${wait("Later card")}.) and (Merged into ${wait("Later card")}.)</p>`);
});

test("the word and the colons are drawn as typed wherever the title is not drawn", () => {
  const refs = { "Garden plan": "m12" };
  assert.equal(markdown.render("continues:: [[Garden plan]]"), "<p>continues:: [[Garden plan]]</p>", "an older board sends no refs");
  assert.equal(markdown.render("continues:: [[Garden plan]]", {}), "<p>continues:: [[Garden plan]]</p>");
  assert.equal(markdown.render("continues:: [[Nothing]]", refs), "<p>continues:: [[Nothing]]</p>", "a title with no entry");
  assert.equal(markdown.render("`continues:: [[Garden plan]]`", refs), '<p><code class="inlinecode">continues:: [[Garden plan]]</code></p>');
  assert.equal(markdown.render("continues:: \\[[Garden plan]]", refs), "<p>continues:: [[Garden plan]]</p>", "behind a backslash");
  assert.doesNotMatch(markdown.render("```\ncontinues:: [[Garden plan]]\n```", refs), /cardlink/);
  assert.doesNotMatch(markdown.render("    continues:: [[Garden plan]]", refs), /cardlink/);
  for (const words of ["continues: [[Garden plan]]", "continues [[Garden plan]]", "discontinues:: [[Garden plan]]",
    "continues:: and [[Garden plan]]", "split:: [[Garden plan]]", "merge:: [[Garden plan]]", "continues::\n[[Garden plan]]"]) {
    const drawn = markdown.render(words, refs);
    assert.match(drawn, /continues|split|merge/, `${words}: the words are not a form and stay`);
    assert.ok(drawn.includes(link("m12", "Garden plan")), `${words}: the title is still a link`);
  }
  assert.equal(markdown.render("continues:: [[Garden plan]]", refs).includes("::"), false);
});

test("a function stands for the refs in a form too, and is asked only about titles that are written out", () => {
  const asked: string[] = [];
  const html = markdown.render("continues:: [[A]] and `split from:: [[B]]` and merged into:: [[C]]", title => {
    asked.push(title);
    return title === "A" ? "m1" : title === "C" ? "" : null;
  });
  assert.deepEqual([...new Set(asked)], ["A", "C"]);
  assert.equal(html, `<p>(Continued from ${link("m1", "A")}.) and <code class="inlinecode">split from:: [[B]]</code> and (Merged into ${wait("C")}.)</p>`);
  assert.equal(markdown.render("continues:: [[Z]]", () => null), "<p>continues:: [[Z]]</p>", "a title the function names no card for");
});

test("one render's refs are not another's", () => {
  const refs = { "Garden plan": "m12" };
  markdown.render("[[Garden plan]]", refs);
  assert.equal(markdown.render("[[Garden plan]]"), "<p>[[Garden plan]]</p>");
  assert.equal(markdown.renderInline("[[Garden plan]]"), "[[Garden plan]]");
});

// ---- card-logic.js's two plain functions for the list under [[ ----------------------------

const noop = () => {};
const sandbox: Record<string, any> = {
  document: { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }),
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {} },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(require("node:path").resolve(__dirname, "..", "card-logic.js"), "utf8"), sandbox);
const { cardLinkQuery, cardLinkMatches, cardIdForTitle, histRefs } = sandbox;

test("the brackets being written are found at the caret", () => {
  assert.deepEqual({ ...cardLinkQuery("see [[Gar", 9) }, { from: 6, to: 9, query: "Gar" });
  assert.deepEqual({ ...cardLinkQuery("[[", 2) }, { from: 2, to: 2, query: "" });
  assert.deepEqual({ ...cardLinkQuery("a [[Ga\nsecond line", 6) }, { from: 4, to: 6, query: "Ga" });
  assert.deepEqual({ ...cardLinkQuery("[[Pl]] x", 4) }, { from: 2, to: 6, query: "Pl" },
    "a title already closed after the caret is part of the pick");
  assert.deepEqual({ ...cardLinkQuery("[[Pl an]] x", 4) }, { from: 2, to: 9, query: "Pl" });
  assert.equal(cardLinkQuery("[[Pl]] x", 8), null, "after a closed title the caret is outside the brackets");
  assert.equal(cardLinkQuery("see Gar", 7), null);
  assert.equal(cardLinkQuery("a [[x] y", 8), null);
  assert.equal(cardLinkQuery("\\[[x", 4), null, "a bracket behind a backslash is not a title");
  assert.equal(cardLinkQuery("[[a\nb", 5), null, "a title does not run over a line");
  assert.deepEqual({ ...cardLinkQuery("[[A]] and [[B", 13) }, { from: 12, to: 13, query: "B" });
  assert.deepEqual({ ...cardLinkQuery("continues:: [[Gar", 17) }, { from: 14, to: 17, query: "Gar" },
    "the list is offered after continues::, split from:: and merged into:: as it is anywhere");
  assert.deepEqual({ ...cardLinkQuery("split from:: [[Pl]] x", 17) }, { from: 15, to: 19, query: "Pl" });
});

type Card = { id: string; title: string; owner: string; ts?: number };
const cards: Card[] = [
  { id: "m1", title: "Garden plan", owner: "facilitator", ts: 10 },
  { id: "m2", title: "Plan the garden", owner: "pastureland", ts: 30 },
  { id: "m3", title: "Backyard planning", owner: "facilitator", ts: 20 },
  { id: "m4", title: "Garden plan", owner: "pastureland", ts: 5 },
  { id: "m5", title: "…", owner: "facilitator" },
  { id: "m6", title: "Has [brackets] plan", owner: "facilitator" },
  { id: "m7", title: "", owner: "facilitator" },
  { id: "m8", title: "Unrelated", owner: "facilitator" },
];
// the sandbox makes its own arrays, which the assertions compare by realm as well as by contents
const titles = (rows: { title: string }[]) => Array.from(rows, r => r.title);

const ids = (rows: { id: string }[]) => Array.from(rows, r => r.id);

test("the titles offered hold what was typed, the best first", () => {
  assert.deepEqual(titles(cardLinkMatches(cards, "plan", "m8", "facilitator")),
    ["Plan the garden", "Backyard planning", "Garden plan"],
    "titles that begin with it first, then the rest by the lane's own cards, then the newest");
  assert.deepEqual(ids(cardLinkMatches(cards, "garden", "m8", "facilitator")), ["m1", "m2"],
    "two cards with one title are one row, the one in the card's own lane");
  assert.deepEqual(ids(cardLinkMatches(cards, "garden", "m8", "pastureland")), ["m4", "m2"],
    "and the other card's when the card being written on is in the other lane");
  assert.deepEqual(titles(cardLinkMatches(cards, "GARDEN PL", "m8", null)), ["Garden plan"], "case is not asked for");
  assert.deepEqual(ids(cardLinkMatches(cards, "", "m8", "facilitator")), ["m3", "m1", "m2"],
    "with nothing typed every title is offered, but never the card itself, a card not yet named, " +
    "one that cannot be written between brackets, or one with no title");
  assert.deepEqual(ids(cardLinkMatches(cards, "zzz", "m8", null)), []);
  const many = Array.from({ length: 20 }, (_, i) => ({ id: "n" + i, title: "Plan " + i, owner: "x", ts: i }));
  assert.equal(cardLinkMatches(many, "plan", null, null).length, 8, "no more than eight rows");
});

// ---- card-logic.js's reading of a title against the cards the page holds -------------------

test("a title is read against the cards on the board: the lane's own first, \"\" when none has it", () => {
  sandbox.lastState = { boxes: [
    { id: "m1", title: "Garden plan", owner: "facilitator" }, { id: "m4", title: "Garden plan", owner: "pastureland" },
    { id: "m5", title: "…", owner: "facilitator" } ] };
  assert.equal(cardIdForTitle("Garden plan", "pastureland"), "m4");
  assert.equal(cardIdForTitle("Garden plan", "facilitator"), "m1");
  assert.equal(cardIdForTitle("Garden plan", null), "m1", "else the first on the board");
  assert.equal(cardIdForTitle("Not yet", "facilitator"), "", "a title no card has yet");
  assert.equal(cardIdForTitle("garden plan", "facilitator"), "", "only the exact title names a card");
  assert.equal(cardIdForTitle("   ", "facilitator"), null, "a blank title is nobody's");
  assert.equal(cardIdForTitle("…", "facilitator"), null, "a card not yet named reads …");
  assert.equal(cardIdForTitle(" padded", "facilitator"), null, "a title with a space at its end is no card's");
  sandbox.lastState = null;
  assert.equal(cardIdForTitle("Garden plan", null), "", "with no board read, nothing has the title");
});

test("a history page's waiting titles are read against the cards now, and its other ids are kept", () => {
  sandbox.lastState = { boxes: [ { id: "m9", title: "Made since", owner: "facilitator" } ] };
  const list = Object.assign(["older", "oldest"], { meta: [
    { refs: { "Made since": "", "Still waiting": "", "Kept": "m2" } }, { id: "x" }] });
  assert.deepEqual({ ...histRefs(list, 2, "facilitator") }, { "Made since": "m9", "Still waiting": "", "Kept": "m2" });
  assert.equal(histRefs(list, 1, "facilitator"), null, "a page that named none has none");
  const plain = Object.assign(["page"], { meta: [ { refs: { Kept: "m2" } } ] });
  assert.equal(histRefs(plain, 1, "facilitator"), plain.meta[0].refs, "refs with no waiting title are handed back as they are");
  sandbox.lastState = null;
});
