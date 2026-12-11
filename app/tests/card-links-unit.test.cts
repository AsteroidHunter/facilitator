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
    "a title cannot hold a bracket that has no pair");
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

const wait = (title: string) => `<span class="cardwait" role="link" data-wait="${title}">${title}</span>`;

test("a title no card has yet is drawn fainter, as a link that makes the card (it carries its title, not a card)", () => {
  assert.equal(markdown.render("see [[Later card]] now", { "Later card": "" }), `<p>see ${wait("Later card")} now</p>`);
  assert.doesNotMatch(markdown.render("[[Later card]]", { "Later card": "" }), /data-card|class="cardlink"/);
  assert.match(markdown.render("[[Later card]]", { "Later card": "" }), /role="link" data-wait="Later card"/);
  // the title is written into the page's markup as an attribute: a quote or a bracket in it cannot break out
  assert.match(markdown.render('[[Say "hi" <b> & go]]', { 'Say "hi" <b> & go': "" }), /data-wait="Say &quot;hi&quot; &lt;b&gt; &amp; go"/);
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

test("a title after asks for:: is drawn in italics as \"Asks for Title.\" with no parentheses, over a card, a waiting title, in a quote and as typed in code or after a letter", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  const garden = link("m12", "Garden plan");
  assert.equal(markdown.render("asks for:: [[Garden plan]]", refs), `<p><em>Asks for ${garden}.</em></p>`);
  assert.equal(markdown.render("Asks For::[[Garden plan]]", refs), `<p><em>Asks for ${garden}.</em></p>`, "any case, and no space needed");
  assert.equal(markdown.render("ASKS   FOR::\t[[Garden plan]]", refs), `<p><em>Asks for ${garden}.</em></p>`, "the spaces between the words and after the colons");
  assert.doesNotMatch(markdown.render("asks for:: [[Garden plan]]", refs), /asks|::|\(|\)|class="(?!cardlink")/,
    "the typed words and colons are gone, no parentheses are drawn, and the title is the same link as anywhere else");
  assert.equal(markdown.render("asks for:: [[Later card]]", refs), `<p><em>Asks for ${wait("Later card")}.</em></p>`, "a waiting title is drawn fainter");
  assert.equal(markdown.render("> asks for:: [[Garden plan]]", refs), `<blockquote><p><em>Asks for ${garden}.</em></p></blockquote>`);
  assert.equal(markdown.render("asks for:: [[Garden plan]]\nWhich one?", refs), `<p><em>Asks for ${garden}.</em><br>Which one?</p>`);
  assert.equal(markdown.render("This card asks for:: [[Garden plan]] today", refs), `<p>This card <em>Asks for ${garden}.</em> today</p>`);
  assert.equal(markdown.render("`asks for:: [[Garden plan]]`", refs), '<p><code class="inlinecode">asks for:: [[Garden plan]]</code></p>', "as typed in code");
  assert.equal(markdown.render("masks for:: [[Garden plan]]", refs), `<p>masks for:: ${garden}</p>`, "after a letter it is as typed, the title still a link");
  assert.equal(markdown.render("asks for:: [[Nothing]]", refs), "<p>asks for:: [[Nothing]]</p>", "a title with no entry stays as typed");
  assert.equal(markdown.render("asks for:: [[Garden plan]]"), "<p>asks for:: [[Garden plan]]</p>", "an older board sends no refs");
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

// ---- the title a link is drawn with: the one the card has now ---------------------------

test("a link is drawn with the title the card has now, and opens the same card", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  const now = (id: string) => id === "m12" ? "Garden plan, renamed" : null;
  assert.equal(markdown.render("see [[Garden plan]] now", refs, now), `<p>see ${link("m12", "Garden plan, renamed")} now</p>`);
  assert.equal(markdown.render("[[Garden plan]] and [[Garden plan]]", refs, now),
    `<p>${link("m12", "Garden plan, renamed")} and ${link("m12", "Garden plan, renamed")}</p>`);
  assert.equal(markdown.render("continues:: [[Garden plan]]", refs, now), `<p>(Continued from ${link("m12", "Garden plan, renamed")}.)</p>`);
  assert.equal(markdown.render("new:: [[Garden plan]]", refs, now), `<p>${link("m12", "Garden plan, renamed")}</p>`);
  assert.equal(markdown.render("- **bold [[Garden plan]]**", refs, now), `<ul><li><b>bold ${link("m12", "Garden plan, renamed")}</b></li></ul>`);
  assert.equal(markdown.render("[[Garden plan]]", refs, () => "<b>&"), `<p>${link("m12", "&lt;b&gt;&amp;")}</p>`, "the title it has now is escaped");
});

test("a card with no title to give, a waiting title, code and a title with no entry stay as typed", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  const asked: string[] = [];
  const now = (id: string) => { asked.push(id); return "Renamed"; };
  assert.equal(markdown.render("[[Garden plan]]", refs, () => null), `<p>${link("m12", "Garden plan")}</p>`,
    "a card the page does not hold (in the Bin, deleted) keeps the title as typed");
  assert.equal(markdown.render("[[Garden plan]]", refs, () => ""), `<p>${link("m12", "Garden plan")}</p>`);
  assert.equal(markdown.render("[[Garden plan]]", refs), `<p>${link("m12", "Garden plan")}</p>`, "no titles handed is as before");
  assert.equal(markdown.render("[[Garden plan]]", refs, null), `<p>${link("m12", "Garden plan")}</p>`);
  assert.equal(markdown.render("[[Later card]] [[Nothing]] `[[Garden plan]]` \\[[Garden plan]]", refs, now),
    `<p>${wait("Later card")} [[Nothing]] <code class="inlinecode">[[Garden plan]]</code> [[Garden plan]]</p>`);
  assert.doesNotMatch(markdown.render("```\n[[Garden plan]]\n```", refs, now), /Renamed/);
  assert.deepEqual(asked, [], "only a title drawn as a link asks for the title its card has now");
  assert.equal(markdown.render("[[Garden plan]]", refs, now), `<p>${link("m12", "Renamed")}</p>`);
  assert.deepEqual([...new Set(asked)], ["m12"], "asked by the card's id");
  assert.equal(markdown.render("[[Garden plan]]", refs), `<p>${link("m12", "Garden plan")}</p>`, "one render's titles are not another's");
});

// ---- a title with square brackets in it -------------------------------------------------------

test("a title with brackets that come in pairs is drawn as a link, in the reply the board showed raw", () => {
  const refs = { "facilitator-build[bot]": "m9" };
  assert.equal(markdown.render("2. Builds, [[facilitator-build[bot]]]: the account isn't set up yet.", refs),
    `<ol start="2"><li>Builds, ${link("m9", "facilitator-build[bot]")}: the account isn&#39;t set up yet.</li></ol>`);
  assert.equal(markdown.render("[[facilitator-build[bot]]]", refs), `<p>${link("m9", "facilitator-build[bot]")}</p>`);
  assert.equal(markdown.render("**[[facilitator-build[bot]]]** and _[[facilitator-build[bot]]]_", refs),
    `<p><b>${link("m9", "facilitator-build[bot]")}</b> and <em>${link("m9", "facilitator-build[bot]")}</em></p>`);
  assert.equal(markdown.render("[[facilitator-build[bot]]]]", refs), `<p>${link("m9", "facilitator-build[bot]")}]</p>`,
    "a bracket after the link is the words' own");
});

test("a title may begin with a pair, hold several, and carry short words that hold one", () => {
  const refs = { "[WIP] draft": "m7", "A [b] c [d]": "m8", "facilitator-build[bot]": "m9", "Plan": "m10" };
  assert.equal(markdown.render("[[[WIP] draft]]", refs), `<p>${link("m7", "[WIP] draft")}</p>`);
  assert.equal(markdown.render("See [[A [b] c [d]]].", refs), `<p>See ${link("m8", "A [b] c [d]")}.</p>`);
  assert.equal(markdown.render("[[facilitator-build[bot]|the bot]]", refs),
    '<p><span class="cardlink" role="link" data-card="m9" data-tip="facilitator-build[bot]" data-tip-plain="">the bot</span></p>');
  assert.equal(markdown.render("[[Plan|the [x] plan]]", refs),
    '<p><span class="cardlink" role="link" data-card="m10" data-tip="Plan" data-tip-plain="">the [x] plan</span></p>',
    "short words may hold a pair as well");
});

test("a title with brackets in it is read after the forms, in a table, and as a waiting title", () => {
  const refs = { "facilitator-build[bot]": "m9", "Later [x]": "", "a[b]": "" };
  assert.equal(markdown.render("continues:: [[facilitator-build[bot]]]", refs), `<p>(Continued from ${link("m9", "facilitator-build[bot]")}.)</p>`);
  assert.equal(markdown.render("asks for:: [[facilitator-build[bot]]]", refs), `<p><em>Asks for ${link("m9", "facilitator-build[bot]")}.</em></p>`);
  assert.equal(markdown.render("new:: [[a[b]]]", refs), `<p>${wait("a[b]")}</p>`);
  assert.equal(markdown.render("see [[Later [x]]] soon", refs), `<p>see ${wait("Later [x]")} soon</p>`);
  assert.match(markdown.render("| a | b |\n| --- | --- |\n| [[facilitator-build[bot]]] | [[facilitator-build[bot]|the bot]] |", refs),
    /<td><span class="cardlink" role="link" data-card="m9">facilitator-build\[bot\]<\/span><\/td><td><span class="cardlink"[^>]*>the bot<\/span><\/td>/);
  assert.equal(markdown.render("`[[facilitator-build[bot]]]` \\[[facilitator-build[bot]]]", refs),
    '<p><code class="inlinecode">[[facilitator-build[bot]]]</code> [[facilitator-build[bot]]]</p>', "code and a backslash hide it, as for any title");
});

test("a title with brackets is asked for by a function standing for the refs", () => {
  const asked: string[] = [];
  const html = markdown.render("[[Plain]] [[facilitator-build[bot]]] [[a [b](http://e.com)]]", title => {
    asked.push(title);
    return title === "facilitator-build[bot]" ? "m9" : null;
  });
  assert.deepEqual([...new Set(asked)], ["Plain", "facilitator-build[bot]"]);
  assert.match(html, new RegExp(`${link("m9", "facilitator-build\\[bot\\]")}`));
});

test("brackets that do not pair up, or are a link's own, stay as typed and every other title reads as it did", () => {
  const refs = { "Garden plan": "m12", "Garden [plan": "m1", "a ]b": "m2", "a [b [c] d]": "m3", "a [b](http://e.com)": "m4", "x": "m5", "[x]": "" };
  for (const words of ["[[Garden [plan]]", "[[a ]b]]", "[[a [b [c] d]]]", "[[a [b](http://e.com)]]"]) {
    assert.doesNotMatch(markdown.render(words, refs), /cardlink|cardwait/, words);
  }
  assert.match(markdown.render("[[a [b](http://e.com)]]", refs), /<a href="http:\/\/e.com\/"/, "a link inside the brackets stays a link");
  assert.equal(markdown.render("[see [[Garden plan]]]", refs), `<p>[see ${link("m12", "Garden plan")}]</p>`);
  assert.equal(markdown.render("[[a [[Garden plan]] c]]", refs), `<p>[[a ${link("m12", "Garden plan")} c]]</p>`);
  assert.equal(markdown.render("[[Garden plan]]]", refs), `<p>${link("m12", "Garden plan")}]</p>`);
});

test("[[[Title]]] stays the link to Title with a bracket on each side, unless a card has the title [Title]", () => {
  const refs: Record<string, string> = { "Garden plan": "m12" };
  assert.equal(markdown.render("[[[Garden plan]]]", refs), `<p>[${link("m12", "Garden plan")}]</p>`);
  assert.equal(markdown.render("[[[Garden plan]]]", { ...refs, "[Garden plan]": "" }), `<p>[${link("m12", "Garden plan")}]</p>`,
    "a title no card has stays no choice");
  assert.equal(markdown.render("[[[Garden plan]]]", { ...refs, "[Garden plan]": "m30" }), `<p>${link("m30", "[Garden plan]")}</p>`,
    "a card titled [Garden plan] is the one named");
  assert.equal(markdown.render("[[[Garden plan] draft]]", { ...refs, "[Garden plan] draft": "m31" }), `<p>${link("m31", "[Garden plan] draft")}</p>`);
});

test("the whole [[...]] written at a place is told, brackets in the title or not", () => {
  assert.equal(markdown.cardLinkAt("a [[b]] c", 2), "[[b]]");
  assert.equal(markdown.cardLinkAt("a [[b[c]]] d", 2), "[[b[c]]]");
  assert.equal(markdown.cardLinkAt("a [[b[c]] d", 2), null);
  assert.equal(markdown.cardLinkAt("a [[b]] c", 3), null);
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
sandbox.CardMarkdown = markdown;
const { cardLinkQuery, cardLinkMatches, cardIdForTitle, histRefs, sentRefsFor, sentNewMarks } = sandbox;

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

type Card = { id: string; title: string; project: string; ts?: number };
const cards: Card[] = [
  { id: "m1", title: "Garden plan", project: "facilitator", ts: 10 },
  { id: "m2", title: "Plan the garden", project: "pastureland", ts: 30 },
  { id: "m3", title: "Backyard planning", project: "facilitator", ts: 20 },
  { id: "m4", title: "Garden plan", project: "pastureland", ts: 5 },
  { id: "m5", title: "…", project: "facilitator" },
  { id: "m6", title: "Has [brackets] plan", project: "facilitator" },
  { id: "m7", title: "", project: "facilitator" },
  { id: "m8", title: "Unrelated", project: "facilitator" },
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
  const many = Array.from({ length: 20 }, (_, i) => ({ id: "n" + i, title: "Plan " + i, project: "x", ts: i }));
  assert.equal(cardLinkMatches(many, "plan", null, null).length, 8, "no more than eight rows");
});

// ---- card-logic.js's reading of a title against the cards the page holds -------------------

test("a title is read against the cards on the board: the lane's own first, \"\" when none has it", () => {
  sandbox.lastState = { boxes: [
    { id: "m1", title: "Garden plan", project: "facilitator" }, { id: "m4", title: "Garden plan", project: "pastureland" },
    { id: "m5", title: "…", project: "facilitator" } ] };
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

// ---- the machine a title is written on ----------------------------------------------------

const machines = () => ({
  projects: [ { id: "facilitator", name: "facilitator", dir: "/Users/you/f" },
    { id: "demo", name: "demo", dir: "/home/you/demo", server: "lab" },
    { id: "farm", name: "farm", dir: "/home/you/farm", server: "lab2" } ],
  boxes: [
    { id: "m1", title: "Mac only", project: "facilitator" }, { id: "m2", title: "Demo work", project: "demo" },
    { id: "m3", title: "Shared by servers", project: "demo" }, { id: "m4", title: "Shared by servers", project: "farm" },
    { id: "m5", title: "Both machines", project: "facilitator" }, { id: "m6", title: "Both machines", project: "demo" },
    { id: "m7", title: "Farm work", project: "farm" } ] });

test("a title on a card on this Mac names the one card on a server in a send, and nothing else crosses", () => {
  sandbox.lastState = machines();
  assert.equal(cardIdForTitle("Demo work", "facilitator"), "", "a reading of a waiting title stays on the card's machine");
  assert.equal(cardIdForTitle("Demo work", "facilitator", true), "m2", "a send names the one card on a server");
  assert.equal(cardIdForTitle("Demo work", null, true), "m2", "no card is this Mac's");
  assert.equal(cardIdForTitle("Shared by servers", "facilitator", true), "", "two cards on servers are no choice");
  assert.equal(cardIdForTitle("Both machines", "facilitator", true), "m5", "a card on this Mac first");
  assert.equal(cardIdForTitle("Mac only", "facilitator", true), "m1");
  assert.equal(cardIdForTitle("Not yet", "facilitator", true), "", "a title no card has yet");
  assert.equal(cardIdForTitle(" padded", "facilitator", true), null);
});

test("a title on a card on a server names only that server's cards, in a send or a reading", () => {
  sandbox.lastState = machines();
  for (const across of [false, true]) {
    assert.equal(cardIdForTitle("Mac only", "demo", across), "", "never a card on this Mac");
    assert.equal(cardIdForTitle("Farm work", "demo", across), "", "nor a card on another server");
    assert.equal(cardIdForTitle("Demo work", "demo", across), "m2");
    assert.equal(cardIdForTitle("Shared by servers", "demo", across), "m3", "the card in the lane's own server");
    assert.equal(cardIdForTitle("Shared by servers", "farm", across), "m4");
    assert.equal(cardIdForTitle("Both machines", "demo", across), "m6");
  }
  sandbox.lastState = null;
});

test("a send's refs follow the board's rules, with new:: keeping a title waiting", () => {
  sandbox.lastState = machines();
  assert.deepEqual({ ...sentRefsFor("See [[Demo work]] and [[Shared by servers]] and [[Later]].", null) },
    { "Demo work": "m2", "Shared by servers": "", "Later": "" });
  assert.deepEqual({ ...sentRefsFor("Later: new:: [[Demo work]] but [[Mac only]].", null) },
    { "Demo work": "", "Mac only": "m1" }, "new:: marks a title as still to be made, whatever card has it");
  assert.deepEqual(Array.from(sentNewMarks("new::[[A]] New:: [[B]] renew:: [[C]] [[D]]")), ["A", "B"]);
  sandbox.lastState = null;
});

test("a history page's waiting titles are read on the card's own machine only", () => {
  sandbox.lastState = machines();
  const list = Object.assign(["page"], { meta: [ { refs: { "Demo work": "", "Mac only": "", "Kept": "m9" } } ] });
  assert.deepEqual({ ...histRefs(list, 1, "facilitator") }, { "Demo work": "", "Mac only": "m1", "Kept": "m9" },
    "a card on this Mac does not read an unlinked card on a server (the board's answer carries a linked one)");
  assert.deepEqual({ ...histRefs(list, 1, "demo") }, { "Demo work": "m2", "Mac only": "", "Kept": "m9" },
    "and a card on a server does not read a card on this Mac");
  sandbox.lastState = null;
});

test("a history page's waiting titles are read against the cards now, and its other ids are kept", () => {
  sandbox.lastState = { boxes: [ { id: "m9", title: "Made since", project: "facilitator" } ] };
  const list = Object.assign(["older", "oldest"], { meta: [
    { refs: { "Made since": "", "Still waiting": "", "Kept": "m2" } }, { id: "x" }] });
  assert.deepEqual({ ...histRefs(list, 2, "facilitator") }, { "Made since": "m9", "Still waiting": "", "Kept": "m2" });
  assert.equal(histRefs(list, 1, "facilitator"), null, "a page that named none has none");
  const plain = Object.assign(["page"], { meta: [ { refs: { Kept: "m2" } } ] });
  assert.equal(histRefs(plain, 1, "facilitator"), plain.meta[0].refs, "refs with no waiting title are handed back as they are");
  sandbox.lastState = null;
});

test("a link reads the title its card has on the board now, and as typed where the board holds none", () => {
  const { cardTitleNow, fmt } = sandbox;
  sandbox.CardMarkdown = markdown;
  sandbox.lastState = { boxes: [
    { id: "m12", title: "Garden plan, renamed", project: "facilitator" },
    { id: "m13", title: "Garden plan", project: "facilitator" },
    { id: "m14", title: "Its own project's card", project: "pastureland" },
    { id: "m15", title: "…", project: "facilitator" }, { id: "m16", title: "  ", project: "facilitator" } ] };
  assert.equal(cardTitleNow("m12"), "Garden plan, renamed");
  assert.equal(cardTitleNow("m14"), "Its own project's card", "a card in another project is read the same");
  assert.equal(cardTitleNow("m99"), null, "a card the board does not hold (in the Bin, deleted)");
  assert.equal(cardTitleNow("m15"), null, "a card not named yet");
  assert.equal(cardTitleNow("m16"), null);
  const refs = { "Garden plan": "m12", "Gone": "m99", "Later card": "" };
  assert.equal(fmt("[[Garden plan]], [[Gone]] and [[Later card]]", refs),
    `<p>${link("m12", "Garden plan, renamed")}, ${link("m99", "Gone")} and ${wait("Later card")}</p>`,
    "the card that had the title keeps the link, with its new title, though another card has the old one now");
  assert.equal(fmt("[[Garden plan]]", null), "<p>[[Garden plan]]</p>", "words from before refs are as typed");
  assert.equal(fmt("[[Garden plan]]", {}), "<p>[[Garden plan]]</p>");
  sandbox.lastState = undefined;
  assert.equal(cardTitleNow("m12"), null, "with no board read, no title");
  assert.equal(fmt("[[Garden plan]]", refs), `<p>${link("m12", "Garden plan")}</p>`);
  sandbox.lastState = null;
});

test("what a drawn message is keyed by moves when a card it names is renamed, and only then", () => {
  const { refsKey } = sandbox;
  const refs = { "Garden plan": "m12", "Later card": "" };
  sandbox.lastState = { boxes: [ { id: "m12", title: "Garden plan", project: "facilitator" },
    { id: "m20", title: "Unrelated", project: "facilitator" } ] };
  const before = refsKey(refs);
  assert.equal(refsKey(refs), before, "the same board reads the same");
  sandbox.lastState.boxes[1].title = "Unrelated, renamed";
  assert.equal(refsKey(refs), before, "a card the words do not name was renamed");
  sandbox.lastState.boxes[0].title = "Garden plan, renamed";
  assert.notEqual(refsKey(refs), before, "the card the words name was renamed");
  const renamed = refsKey(refs);
  sandbox.lastState.boxes.splice(0, 1);
  assert.notEqual(refsKey(refs), renamed, "the card the words name left the board");
  assert.equal(refsKey(null), "");
  assert.equal(refsKey(undefined), "");
  sandbox.lastState = null;
});

// ---- where the list under [[ stands ------------------------------------------------------
// The list is laid out here by hand: a row of the list is 32 px, its padding and edge 10 px
// in all, and it is never taller than its max-height. The typing row and the line the caret
// is on are rectangles the case sets, the way the page reads them off the screen: the row
// as the field's box and the caret's line as the editor's coordsAtPos. Each keystroke runs
// the row's own refresh and then the frame after it.

const LIST_ROW = 32, LIST_EDGE = 2, LIST_PAD = 8;
function listNode(): any {
  const node: any = { children: [], style: {}, dataset: {}, attrs: {}, hidden: true, className: "", text: "",
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    setAttribute(name: string, value: string) { node.attrs[name] = value; },
    removeAttribute(name: string) { delete node.attrs[name]; },
    appendChild(child: any) { node.children.push(child); return child; },
    addEventListener: noop, scrollIntoView: noop };
  Object.defineProperty(node, "textContent", { get: () => node.text, set: (words: string) => { node.children = []; node.text = words; } });
  return node;
}
const listItself = listNode();
Object.defineProperties(listItself, {
  scrollHeight: { get: () => LIST_PAD + LIST_ROW * listItself.children.length },
  offsetHeight: { get: () => {
    const whole = LIST_EDGE + LIST_PAD + LIST_ROW * listItself.children.length, cap = parseFloat(listItself.style.maxHeight);
    return Number.isFinite(cap) ? Math.min(whole, cap) : whole;
  } },
  clientHeight: { get: () => listItself.offsetHeight - LIST_EDGE },
});
type Band = { top: number; bottom: number };
type Room = { height: number; keyboard?: number };

// a board of twelve cards: [[ alone offers eight of them, [[Garden three, [[Garden p one. a plain
// row wears no editor: it is a textarea of 20 px lines over 10 px of foot padding, drawn at the
// page's scale, its words all in sight
function listCase(room: Room, row: Band, caret: Band, plain = false) {
  const frames: (() => void)[] = [];
  const ta: any = { value: "", selectionStart: 0, selectionEnd: 0, attrs: {},
    setAttribute(name: string, value: string) { ta.attrs[name] = value; }, removeAttribute(name: string) { delete ta.attrs[name]; },
    getBoundingClientRect: () => ({ top: row.top, bottom: row.bottom, left: 120, right: 620, width: 500, height: row.bottom - row.top }) };
  for (const name of ["offsetHeight", "clientHeight", "scrollHeight"])
    Object.defineProperty(ta, name, { get: () => row.bottom - row.top });
  ta.scrollTop = 0;
  const view = { state: { selection: { main: { get head() { return ta.selectionStart; } } } },
    coordsAtPos: () => ({ top: caret.top, bottom: caret.bottom, left: 300, right: 300 }) };
  Object.assign(sandbox, {
    innerWidth: 1200, innerHeight: room.height,
    visualViewport: room.keyboard ? { offsetTop: 0, offsetLeft: 0, width: 1200, height: room.height - room.keyboard } : undefined,
    requestAnimationFrame: (step: () => void) => { frames.push(step); return frames.length; },
    ComposeFormat: { focused: () => true, fieldOf: (field: unknown) => field === ta && !plain ? { ta, view } : null },
    getComputedStyle: () => ({ lineHeight: "20px", paddingBottom: "10px", borderBottomWidth: "0px" }),
    lastState: { boxes: [{ id: "self", title: "The card being written on", project: "facilitator" },
      ...["Garden plan", "Garden tools", "Garden fence", "Bug list", "Release notes", "Phone page", "Mac board",
        "Weekly review", "Logging plan", "Startup sound", "Dock icon"].map((title, i) =>
        ({ id: "m" + i, title, project: "facilitator", ts: 100 - i }))] },
  });
  sandbox.document.getElementById = (id: string) => id === "cardlinkpick" ? listItself : null;
  sandbox.document.createElement = () => listNode();
  // what is typed after the row's other words, and where the list stands once the frame is drawn
  const type = (words: string, after = "") => {
    ta.value = "a reply that names " + words + after;
    ta.selectionStart = ta.selectionEnd = ta.value.length - after.length;
    sandbox.cardLinkRefresh(ta, () => "self");
    while (frames.length) frames.shift()!();
    const top = parseFloat(listItself.style.top);
    return { top, bottom: top + listItself.offsetHeight, rows: listItself.children.length, shown: !listItself.hidden };
  };
  return { type, row, caret };
}
const covers = (list: Band, line: Band) => list.top < line.bottom && list.bottom > line.top;

test("the list never covers the line being typed", () => {
  // the Mac's row risen to its second step, nearly to the card's top bar, the caret on its last line
  const tall = listCase({ height: 800 }, { top: 240, bottom: 760 }, { top: 730, bottom: 750 });
  for (const words of ["[[", "[[G", "[[Garden", "[[Garden p"]) {
    const list = tall.type(words);
    assert.ok(list.shown, words);
    assert.ok(!covers(list, tall.caret), `${words}: the list (${list.top} to ${list.bottom}) covers the line being typed`);
    assert.ok(list.top >= 0 && list.bottom <= 800, `${words}: the list stands in the window`);
  }
  // a one-line row near the foot of a short window, with no room for the whole list either side
  const short = listCase({ height: 320 }, { top: 270, bottom: 300 }, { top: 275, bottom: 295 });
  for (const words of ["[[", "[[G", "[[Garden"]) {
    const list = short.type(words);
    assert.ok(!covers(list, short.row), `${words}: the list (${list.top} to ${list.bottom}) covers the row`);
    assert.ok(list.top >= 0 && list.bottom <= 320, `${words}: the list stands in the window`);
  }
});

test("the list does not jump to the other side of the line as the matches narrow", () => {
  // room below the row and not above it: the list keeps to the side it opened on as the rows go
  // from eight to one and back, its edge next to the line where it was
  const small = listCase({ height: 600 }, { top: 250, bottom: 280 }, { top: 255, bottom: 275 });
  const first = small.type("[[");
  assert.equal(first.rows, 8);
  const below = first.top >= 275;
  for (const words of ["[[G", "[[Garden", "[[Garden p", "[[Garden", "[[G", "[["]) {
    const list = small.type(words);
    assert.equal(list.top >= 275, below, `${words}: the list moved to the other side of the line`);
    if (below) assert.equal(list.top, first.top, `${words}: the list's top moved`);
    else assert.equal(list.bottom, first.bottom, `${words}: the list's foot moved`);
  }
});

test("the list does not jump up as the row grows over the line being typed", () => {
  // the row grows above the caret's line, a line at a time and then to its second step, and the
  // line the caret is on stays where it was: so does the list
  const growing = listCase({ height: 900 }, { top: 600, bottom: 700 }, { top: 670, bottom: 690 });
  const opened = growing.type("[[");
  for (const [rowTop, words] of [[560, "[[G"], [520, "[[Ga"], [300, "[[Gar"], [300, "[[Garden"]] as const) {
    growing.row.top = rowTop;
    const list = growing.type(words);
    assert.equal(list.bottom, opened.bottom, `${words}: the list jumped from ${opened.bottom} to ${list.bottom} as the row grew to ${rowTop}`);
    assert.ok(!covers(list, growing.caret), words);
  }
});

test("on the phone with the keyboard up the list stands in what can be seen", () => {
  const phone = listCase({ height: 800, keyboard: 470 }, { top: 270, bottom: 310 }, { top: 280, bottom: 300 });
  for (const words of ["[[", "[[G", "[[Garden"]) {
    const list = phone.type(words);
    assert.ok(list.top >= 0 && list.bottom <= 330, `${words}: the list (${list.top} to ${list.bottom}) is under the keyboard`);
    assert.ok(!covers(list, phone.row), words);
  }
});

test("in a plain row the list stands by its last line while the caret is at the end of the words", () => {
  // the plain row grows above its last line and rises to its second step: the list's foot stays
  // over the last line, the one being typed, and never covers it
  const growing = listCase({ height: 900 }, { top: 600, bottom: 700 }, { top: 670, bottom: 690 }, true);
  const opened = growing.type("[[");
  assert.equal(opened.bottom, 700 - 10 - 20 - 6, "the list does not stand over the row's last line");
  for (const [rowTop, words] of [[560, "[[G"], [520, "[[Ga"], [300, "[[Gar"], [300, "[[Garden"]] as const) {
    growing.row.top = rowTop;
    const list = growing.type(words);
    assert.equal(list.bottom, opened.bottom, `${words}: the list jumped from ${opened.bottom} to ${list.bottom} as the row grew to ${rowTop}`);
    assert.ok(!covers(list, growing.caret), words);
  }
  // with the caret back in the words the line it is on is not known, and the list keeps clear of
  // the whole row
  const inside = listCase({ height: 900 }, { top: 600, bottom: 700 }, { top: 670, bottom: 690 }, true);
  const list = inside.type("[[G", " and more words after it");
  assert.ok(!covers(list, inside.row), `the list (${list.top} to ${list.bottom}) covers the row`);
  // a plain row of one line is the whole row, as it was
  const one = listCase({ height: 900 }, { top: 660, bottom: 700 }, { top: 670, bottom: 690 }, true);
  assert.equal(one.type("[[").bottom, 660 - 6);
});

// ---- short words on a card link: the list, a send's own reading ---------------------------

test("the list shuts once a bar is typed after [[, and a pick inside the title keeps the short words", () => {
  assert.equal(cardLinkQuery("[[Gar|", 6), null, "past the bar the person is typing short words");
  assert.equal(cardLinkQuery("[[Garden plan|gar", 17), null);
  assert.equal(cardLinkQuery("[[Garden plan | gar]]", 18), null);
  assert.deepEqual({ ...cardLinkQuery("[[Gar|words]] x", 5) }, { from: 2, to: 5, query: "Gar", words: true },
    "the pick ends at the bar and keeps |words]]");
  assert.deepEqual({ ...cardLinkQuery("[[Gar\\|words]] x", 5) }, { from: 2, to: 5, query: "Gar", words: true },
    "a backslash before the bar is kept, for a table");
  assert.deepEqual({ ...cardLinkQuery("[[Gar]] x", 5) }, { from: 2, to: 7, query: "Gar" }, "no bar: the whole title, as before");
  assert.deepEqual({ ...cardLinkQuery("[[Gar", 5) }, { from: 2, to: 5, query: "Gar" });
  assert.deepEqual({ ...cardLinkQuery("[[Gar x|words]] [[y]]", 5) }, { from: 2, to: 7, query: "Gar", words: true },
    "the rest of the title up to the bar is replaced");
  assert.deepEqual({ ...cardLinkQuery("|[[Gar]]|b|", 6) }, { from: 3, to: 8, query: "Gar" },
    "a bar right after the closing brackets is the table's: the pick takes the brackets and writes them again");
  assert.deepEqual({ ...cardLinkQuery("|[[Gar|b|c|", 6) }, { from: 3, to: 6, query: "Gar" },
    "with no closing brackets the pick closes the title, whatever follows");
});

test("a title holding a bar is left out of the list, as one holding a bracket is", () => {
  const more = [...cards, { id: "m9", title: "Plan a|b", project: "facilitator", ts: 99 }];
  assert.deepEqual(ids(cardLinkMatches(more, "plan", "m8", "facilitator")), ids(cardLinkMatches(cards, "plan", "m8", "facilitator")));
  assert.ok(!titles(cardLinkMatches(more, "a|b", "m8", null)).length);
});

test("a send names its cards by the title before the bar, and new:: marks that title", () => {
  sandbox.lastState = machines();
  assert.deepEqual({ ...sentRefsFor("See [[Demo work|demo]] and [[Later | soon]] and [[Mac only\\|x]].", null) },
    { "Demo work": "m2", "Later": "", "Mac only": "m1" });
  assert.deepEqual({ ...sentRefsFor("Later: new:: [[Demo work|demo]] but [[Mac only|mac]].", null) },
    { "Demo work": "", "Mac only": "m1" }, "new:: marks the title, not the words");
  assert.equal(sentRefsFor("[[|words]] and [[Demo work]]", null)?.["Demo work"], "m2");
  assert.deepEqual(Array.from(sentNewMarks("new::[[A|a]] New:: [[B | b]] new:: [[|c]] renew:: [[C|c]] [[D|d]]")), ["A", "B"]);
  assert.deepEqual(Array.from(sentNewMarks("new::[[A]] New:: [[B]]")), ["A", "B"], "no bar: as before");
  sandbox.lastState = null;
});

test("a send names a card whose title holds brackets, and new:: marks such a title", () => {
  sandbox.lastState = { boxes: [ { id: "m1", title: "facilitator-build[bot]", project: "facilitator" },
    { id: "m2", title: "Garden plan", project: "facilitator" }, { id: "m3", title: "[WIP]", project: "facilitator" } ] };
  assert.deepEqual({ ...sentRefsFor("See [[facilitator-build[bot]]] and [[Later [x]]] and [[Garden plan]].", null) },
    { "facilitator-build[bot]": "m1", "Later [x]": "", "Garden plan": "m2" });
  assert.deepEqual({ ...sentRefsFor("[[[Garden plan]]] and [[[WIP]]]", null) }, { "Garden plan": "m2", "[Garden plan]": "", "[WIP]": "m3" },
    "[[[Title]]] is the link to Title unless a card has the title [Title]: the waiting [Title] is asked about and left undrawn");
  assert.deepEqual(Array.from(sentNewMarks("new::[[a[b]]] New:: [[[c] d|e]] renew:: [[f[g]]] new:: [[h[i]]")), ["a[b]", "[c] d"]);
  sandbox.lastState = null;
});

test("new:: keeps a title with brackets waiting over a card on a server, as it keeps any", () => {
  const state = machines();
  state.boxes.push({ id: "m8", title: "Demo [x]", project: "demo" });
  sandbox.lastState = state;
  assert.deepEqual({ ...sentRefsFor("See [[Demo [x]]].", null) }, { "Demo [x]": "m8" });
  assert.deepEqual({ ...sentRefsFor("Later: new:: [[Demo [x]]].", null) }, { "Demo [x]": "" });
  sandbox.lastState = null;
});
