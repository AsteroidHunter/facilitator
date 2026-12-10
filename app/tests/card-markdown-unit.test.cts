const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { performance }: typeof import("node:perf_hooks") = require("node:perf_hooks");

const markdown: CardMarkdownApi = require("../card-markdown.js");

test("named and punctuation-adjacent links keep sentence punctuation outside", () => {
  const html = markdown.render(
    "See ([OpenAI](https://openai.com/docs)). " +
    "Also (https://example.com/a_(b)), then [local](/page?doc=1#x).",
  );
  assert.equal(html,
    '<p>See (<a href="https://openai.com/docs" target="_blank" rel="noopener">OpenAI</a>). ' +
    'Also (<a href="https://example.com/a_(b)" target="_blank" rel="noopener">' +
    'https://example.com/a_(b)</a>), then <a href="/page?doc=1#x" target="_blank" ' +
    'rel="noopener">local</a>.</p>');
});

test("inline subset formats emphasis, strike, code, images and escaped source", () => {
  const html = markdown.render(
    "*one* _two_ ~~gone~~ **bold** `**literal** <i>` " +
    "![plot](/uploads/plot.png) ![remote](https://example.com/plot.png) <script>x</script>",
  );
  assert.match(html, /<em>one<\/em> <em>two<\/em> <del>gone<\/del> <b>bold<\/b>/);
  assert.match(html, /<code class="inlinecode">\*\*literal\*\* &lt;i&gt;<\/code>/);
  assert.match(html, /<img class="shot" src="\/uploads\/plot\.png" alt="plot">/);
  assert.match(html, /!\[remote\]\(https:\/\/example\.com\/plot\.png\)/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
});

test("URL policy rejects active and remote image targets", () => {
  assert.equal(markdown.escapeAttribute('"\''), "&quot;&#39;");
  assert.equal(markdown.safeLinkTarget('javascript:alert(1)'), null);
  assert.equal(markdown.safeLinkTarget('//evil.example/path'), null);
  assert.equal(markdown.safeLinkTarget('https://ok.example/\" onclick=\"x'),
    "https://ok.example/%22%20onclick=%22x");
  assert.equal(markdown.safeImageTarget("https://evil.example/x.png"), null);
  assert.equal(markdown.safeImageTarget("data:image/svg+xml,x"), null);
  assert.equal(markdown.safeImageTarget("/uploads/../secret.png"), null);
  assert.equal(markdown.safeImageTarget('/uploads/x.png\" onerror=\"x'),
    "/uploads/x.png%22%20onerror=%22x");
});

test("headings, rules, tables and indented code render as blocks", () => {
  const html = markdown.render(
    "## Heading *two*\n\n" +
    "| Name | Count |\n| :--- | ---: |\n| **A** | 2 |\n\n" +
    "    const x = '<tag>';\n    next();\n\n---",
  );
  assert.match(html, /^<h2>Heading <em>two<\/em><\/h2>/);
  assert.match(html, /<div class="tablewrap"><table><thead><tr>/);
  assert.match(html, /<th class="md-align-left">Name<\/th>/);
  assert.match(html, /<td class="md-align-right">2<\/td>/);
  assert.match(html, /<pre class="codeblock"><code>const x = &#39;&lt;tag&gt;&#39;;\nnext\(\);<\/code><\/pre>/);
  assert.match(html, /<hr>$/);
});

test("dash, plus, star and ordered lists support nesting and continuation", () => {
  const html = markdown.render(
    "- first\n  continued line\n  + nested one\n    continued nested\n  + nested two\n" +
    "- second\n\n* star\n* other\n\n3. three\n4. four",
  );
  assert.equal(html,
    "<ul><li>first<br>continued line<ul><li>nested one<br>continued nested</li>" +
    "<li>nested two</li></ul></li><li>second</li><li>star</li><li>other</li></ul>" +
    '<ol start="3"><li>three</li><li>four</li></ol>');
});

test("a numbered list names its widest number's digit count only past one digit", () => {
  const items = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${from + i}. item`).join("\n");
  assert.match(markdown.render(items(1, 9)), /^<ol><li>/);
  assert.match(markdown.render(items(1, 16)), /^<ol class="md-ol2"><li>/);
  assert.match(markdown.render(items(98, 102)), /^<ol start="98" class="md-ol3"><li>/);
  assert.match(markdown.render("- a\n- b"), /^<ul><li>/);
});

test("fences stay separate beside lists and quotes and expose a safe language label", () => {
  const html = markdown.render(
    "- before\n```js\" onmouseover=\"globalThis.pwned=1\nlet x = 1;\n```\n" +
    "> quote\n```py\nprint(1)\n```\n> after",
  );
  assert.match(html, /^<ul><li>before<\/li><\/ul><div class="codeblockwrap" /);
  assert.match(html, /data-language="js&quot; onmouseover=&quot;globalThis\.pwned=1"/);
  assert.match(html, /<span class="codelang">js&quot; onmouseover=&quot;globalThis\.pwned=1<\/span>/);
  assert.doesNotMatch(html, / onmouseover="/);
  assert.match(html, /<\/div><blockquote><p>quote<\/p><\/blockquote><div class="codeblockwrap" data-language="py" data-lines="1">/);
  assert.match(html, /<\/div><blockquote><p>after<\/p><\/blockquote>$/);
});

test("ATX closing hashes require separating whitespace", () => {
  assert.equal(markdown.render("# C#\n\n# C #\n\n###\n\n# ###"),
    "<h1>C#</h1><h1>C</h1><h3></h3><h1></h1>");
  assert.equal(markdown.render("#C is not a heading"), "<p>#C is not a heading</p>");
});

test("table cells keep escaped pipes and pipes inside code spans", () => {
  const html = markdown.render(
    "| Value | Code |\n| --- | --- |\n| A \\| B | `x|y` |",
  );
  assert.match(html, /<td>A \| B<\/td>/);
  assert.match(html, /<td><code class="inlinecode">x\|y<\/code><\/td>/);
  assert.equal((html.match(/<td/g) || []).length, 2);
});

test("table rows preserve supplied cells beyond the header width", () => {
  const html = markdown.render(
    "| One | Two |\n| --- | --- |\n| alpha | beta | gamma | delta |",
  );
  assert.deepEqual(
    [...html.matchAll(/<td(?: [^>]*)?>(.*?)<\/td>/g)].map(match => match[1]),
    ["alpha", "beta", "gamma", "delta"],
  );
});

test("sparse tables render only supplied cells with bounded output", () => {
  const short = markdown.render(
    "| Left | Center | Right |\n| :--- | :---: | ---: |\n| one | two |",
  );
  assert.match(short,
    /<tbody><tr><td class="md-align-left">one<\/td><td class="md-align-center">two<\/td><\/tr><\/tbody>/);
  assert.doesNotMatch(short, /<td class="md-align-right"><\/td>/,
    "a missing trailing value manufactured a blank cell");

  const width = 2000;
  const rows = 2000;
  const header = "| " + Array.from({ length: width }, (_, index) => `c${index}`).join(" | ") + " |";
  const divider = "| " + Array.from({ length: width }, () => "---").join(" | ") + " |";
  const body = Array.from({ length: rows }, (_, index) => `| r${index} |`).join("\n");
  const started = performance.now();
  const html = markdown.render(header + "\n" + divider + "\n" + body);
  const elapsed = performance.now() - started;
  assert.equal((html.match(/<th(?:\s|>)/g) || []).length, width);
  assert.equal((html.match(/<td(?:\s|>)/g) || []).length, rows);
  assert.ok(html.length < 250000, `sparse table expanded to ${html.length} bytes`);
  assert.ok(elapsed < 3000, `sparse table took ${elapsed.toFixed(1)}ms`);
});

test("malformed brackets, link parentheses, and deep quotes stay bounded and visible", () => {
  const unmatchedBrackets = "[".repeat(40000) + "tail";
  const unmatchedTargets = "[x](".repeat(20000) + "tail";
  const trailingParens = "https://example.com/path" + ")".repeat(40000);
  const deepQuote = "> ".repeat(5000) + "tail";
  const started = performance.now();

  assert.equal(markdown.render(unmatchedBrackets), "<p>" + unmatchedBrackets + "</p>");
  assert.equal(markdown.render(unmatchedTargets), "<p>" + unmatchedTargets + "</p>");
  assert.equal(markdown.render(trailingParens),
    '<p><a href="https://example.com/path" target="_blank" rel="noopener">' +
    "https://example.com/path</a>" + ")".repeat(40000) + "</p>");
  const quoted = markdown.render(deepQuote);
  assert.match(quoted, /tail/);
  assert.equal((quoted.match(/<blockquote>/g) || []).length, 32);
  assert.ok(quoted.includes("&gt; ".repeat(5000 - 32) + "tail"),
    "depth guard discarded the unparsed quote text");
  assert.ok(performance.now() - started < 3000, "malformed input took too long");
});

test("a line opening with a closed run of backticks is a code span, not a fence", () => {
  assert.equal(markdown.render("```code``` x"), '<p><code class="inlinecode">code</code> x</p>');
  assert.equal(markdown.render("```code```\nnext line"),
    '<p><code class="inlinecode">code</code><br>next line</p>');
  // a label without a backtick still opens a block, and a tilde fence's label
  // may hold one
  assert.match(markdown.render("```js\nlet a = 1;\n```"), /^<div class="codeblockwrap" data-language="js"/);
  assert.match(markdown.render("~~~ a`b\ncode\n~~~"), /^<div class="codeblockwrap" data-language="a`b"/);
});

test("an address in angle brackets is a link drawn without its brackets", () => {
  assert.equal(markdown.render("<https://x.y> z"),
    '<p><a href="https://x.y/" target="_blank" rel="noopener">https://x.y</a> z</p>');
  assert.equal(markdown.render("see <https://x.y/a_(b)>."),
    '<p>see <a href="https://x.y/a_(b)" target="_blank" rel="noopener">https://x.y/a_(b)</a>.</p>');
  // an address the card links nowhere else is left as typed, brackets and all
  assert.equal(markdown.render("<mailto:a@b.c> <javascript:x>"),
    "<p>&lt;mailto:a@b.c&gt; &lt;javascript:x&gt;</p>");
  assert.equal(markdown.render("<b>bold</b>"), "<p>&lt;b&gt;bold&lt;/b&gt;</p>");
});

test("an item's words sit straight over the list nested under them", () => {
  assert.equal(markdown.render("- one\n  - two"), "<ul><li>one<ul><li>two</li></ul></li></ul>");
  assert.equal(markdown.render("- a\n  - b\n    - c\n      - d"),
    "<ul><li>a<ul><li>b<ul><li>c<ul><li>d</li></ul></li></ul></li></ul></li></ul>");
  assert.equal(markdown.render("1. one\n   - two"), "<ol><li>one<ul><li>two</li></ul></li></ol>");
  assert.equal(markdown.render("- one\n  1. two\n- three"),
    "<ul><li>one<ol><li>two</li></ol></li><li>three</li></ul>");
  // a blank line in the item keeps its paragraphs, as CommonMark's loose item
  assert.equal(markdown.render("- one\n\n  - two"), "<ul><li><p>one</p><ul><li>two</li></ul></li></ul>");
  assert.equal(markdown.render("- one\n\n  second para"), "<ul><li><p>one</p><p>second para</p></li></ul>");
  // and words after something other than a list keep theirs
  assert.match(markdown.render("- one\n  ```\n  x\n  ```"), /^<ul><li><p>one<\/p><div class="codeblockwrap"/);
});

test("a line right after a list is a paragraph of its own unless it is indented under an item", () => {
  assert.equal(markdown.render("- milk\n- eggs\nBuy them today"),
    "<ul><li>milk</li><li>eggs</li></ul><p>Buy them today</p>");
  assert.equal(markdown.render("1. a\n2. b\nthen text"), "<ol><li>a</li><li>b</li></ol><p>then text</p>");
  assert.equal(markdown.render("- a\n\nafter"), "<ul><li>a</li></ul><p>after</p>");
  // an indented line is the item's second line, and under a nested item it
  // is the parent's when it is indented as far as the parent's words
  assert.equal(markdown.render("- one\n  more"), "<ul><li>one<br>more</li></ul>");
  assert.equal(markdown.render("- a\n  - b\n  back in a"), "<ul><li>a<ul><li>b</li></ul><p>back in a</p></li></ul>");
  assert.equal(markdown.render("- a\n  - b\n    deeper"), "<ul><li>a<ul><li>b<br>deeper</li></ul></li></ul>");
  // a list inside a quote ends where the quote does, and a later list is a new one
  assert.equal(markdown.render("> - a\nlazy"), "<blockquote><ul><li>a</li></ul></blockquote><p>lazy</p>");
  assert.equal(markdown.render("- a\nlazy\n- b"), "<ul><li>a</li></ul><p>lazy</p><ul><li>b</li></ul>");
});

// ---- guards for the words between [[ ]] (a card link's own words) ---------------------------

test("a table row with a bare bar outside brackets splits the cell, whatever else it holds", () => {
  const cells = (row: string, refs: Record<string, string> | null = { A: "m1" }) =>
    ((markdown.render("| h1 | h2 | h3 |\n| --- | --- | --- |\n" + row, refs).match(/<td>/g)) || []).length;
  assert.equal(cells("| [[A]] | b | c |"), 3, "a link with no bar leaves the cells as they are");
  assert.equal(cells("| x | y | z |"), 3);
  assert.equal(cells("| [[A | b | c |"), 3, "an unclosed [[ does not hold the bar");
  assert.equal(cells("| `[[A` | b | c |"), 3);
  assert.equal(cells("| a \\| b | c |"), 2, "an escaped bar outside brackets stays in its cell");
  assert.equal(cells("| `x|y` | c |"), 2, "a bar in a code span does not split");
  assert.equal(cells("| \\[[A]] | b | c |"), 3);
});

test("a web link stays a web link next to a card link on the same line", () => {
  assert.equal(markdown.render("[[A]] and [words](https://example.com)", { A: "m1" }),
    '<p><span class="cardlink" role="link" data-card="m1">A</span> and <a href="https://example.com/" target="_blank" rel="noopener">words</a></p>');
});

// ---- short words on a card link: [[Title|short words]] -----------------------------------

test("cardLinkParts splits at the first bar and reads each side as the board does", () => {
  const parts = markdown.cardLinkParts;
  assert.deepEqual(parts("Title"), { title: "Title", label: "" }, "no bar: the title is all of it");
  assert.deepEqual(parts(" Title "), { title: " Title ", label: "" }, "no bar: kept as typed");
  assert.deepEqual(parts("Title|short words"), { title: "Title", label: "short words" });
  assert.deepEqual(parts("A|b|c"), { title: "A", label: "b|c" }, "a second bar belongs to the words");
  assert.deepEqual(parts("Title | words"), { title: "Title", label: "words" }, "spaces next to the bar are dropped");
  assert.deepEqual(parts("Title\t|\twords"), { title: "Title", label: "words" });
  assert.deepEqual(parts("Title\\|words"), { title: "Title", label: "words" }, "a table's backslash before the bar is dropped");
  assert.deepEqual(parts("A \\| b"), { title: "A", label: "b" });
  assert.deepEqual(parts("A\\\\|b"), { title: "A\\", label: "b" }, "only one backslash goes");
  assert.deepEqual(parts("Title|"), { title: "Title", label: "" }, "blank words");
  assert.deepEqual(parts("Title|   "), { title: "Title", label: "" });
  assert.equal(parts("|words"), null, "an empty title names no card");
  assert.equal(parts(" |words"), null);
  assert.equal(parts("\\|words"), null);
  assert.equal(parts(""), null);
});

const link = (id: string, title: string) => `<span class="cardlink" role="link" data-card="${id}">${title}</span>`;
const wait = (title: string) => `<span class="cardwait" role="link" data-wait="${title}">${title}</span>`;
const tip = (name: string) => ` data-tip="${name}" data-tip-plain=""`;

test("a link with short words draws them in the title's place, with the card's title on hover", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  assert.equal(markdown.render("see [[Garden plan|garden]] now", refs),
    `<p>see <span class="cardlink" role="link" data-card="m12"${tip("Garden plan")}>garden</span> now</p>`);
  assert.equal(markdown.render("see [[Garden plan | garden]]", refs, () => "Allotment"),
    `<p>see <span class="cardlink" role="link" data-card="m12"${tip("Allotment")}>garden</span></p>`,
    "a renamed card keeps the words and shows its new title on hover");
  assert.equal(markdown.render("[[Garden plan|]] [[Garden plan|  ]]", refs),
    `<p>${link("m12", "Garden plan")} ${link("m12", "Garden plan")}</p>`, "blank words draw the title, as no bar would");
  assert.equal(markdown.render("[[Later card|later]]", refs),
    `<p><span class="cardwait" role="link" data-wait="Later card"${tip("Later card")}>later</span></p>`, "a title no card has yet waits by its title");
  assert.equal(markdown.render("[[Later card|]]", refs), `<p>${wait("Later card")}</p>`);
  assert.equal(markdown.render("[[Nothing|words]]", refs), "<p>[[Nothing|words]]</p>", "a title no ref has stays as typed");
  // a title no press can make (over 80 characters, or asking for an Omni ticket) stays faint, not a link
  const long = "x".repeat(81), fits = "x".repeat(80), omni = "Omni ticket";
  const drawn = (title: string) => markdown.render("[[" + title + "|]]", { [title]: "" });
  const faint = (html: string) => /class="cardwait"/.test(html) && !/role=|data-wait/.test(html);
  assert.ok(faint(drawn(long)), "81 characters: faint text, no role, no data-wait");
  assert.match(drawn(fits), /role="link" data-wait="x{80}"/, "80 characters still a link");
  assert.ok(faint(drawn(omni)), "an Omni request is not pressable");
  assert.ok(faint(drawn("Omni card #12")));
  assert.match(drawn("Omni garden"), /data-wait="Omni garden"/, "another word with omni is a normal title");
  assert.equal(markdown.render("[[|words]]", { "": "m1", "|words": "m2" }), "<p>[[|words]]</p>", "an empty title is no link");
  assert.equal(markdown.render("[[Garden plan|*a* `b` <i>c</i>]]", refs),
    `<p><span class="cardlink" role="link" data-card="m12"${tip("Garden plan")}>*a* \`b\` &lt;i&gt;c&lt;/i&gt;</span></p>`,
    "the words are drawn as text, never as markup");
  assert.equal(markdown.render("[[Garden plan|a|b]]", refs),
    `<p><span class="cardlink" role="link" data-card="m12"${tip("Garden plan")}>a|b</span></p>`);
  assert.equal(markdown.render("[[Garden plan (draft)|garden]]", { "Garden plan (draft)": "m1" }),
    `<p><span class="cardlink" role="link" data-card="m1"${tip("Garden plan (draft)")}>garden</span></p>`);
  assert.equal(markdown.render("[[Garden plan|words]]", (title: string) => (title === "Garden plan" ? "m12" : null)),
    `<p><span class="cardlink" role="link" data-card="m12"${tip("Garden plan")}>words</span></p>`, "a function stands for the refs too");
  assert.equal(markdown.render("\\[[Garden plan|garden]] `[[Garden plan|garden]]`", refs),
    '<p>[[Garden plan|garden]] <code class="inlinecode">[[Garden plan|garden]]</code></p>');
});

test("each form reads the title before the bar and says the short words", () => {
  const refs = { "Garden plan": "m12", "Later card": "" };
  const words = (id: string, name: string, label: string) =>
    `<span class="cardlink" role="link" data-card="${id}"${tip(name)}>${label}</span>`;
  assert.equal(markdown.render("continues:: [[Garden plan|garden]]", refs), `<p>(Continued from ${words("m12", "Garden plan", "garden")}.)</p>`);
  assert.equal(markdown.render("split from:: [[Garden plan|garden]]", refs), `<p>(Split from ${words("m12", "Garden plan", "garden")}.)</p>`);
  assert.equal(markdown.render("merged into:: [[Garden plan|garden]]", refs), `<p>(Merged into ${words("m12", "Garden plan", "garden")}.)</p>`);
  assert.equal(markdown.render("asks for:: [[Garden plan|garden]]", refs), `<p><em>Asks for ${words("m12", "Garden plan", "garden")}.</em></p>`);
  assert.equal(markdown.render("new:: [[Later card|later]]", refs), `<p><span class="cardwait" role="link" data-wait="Later card"${tip("Later card")}>later</span></p>`);
  assert.equal(markdown.render("continues:: [[Later card|later]]", refs),
    `<p>(Continued from <span class="cardwait" role="link" data-wait="Later card"${tip("Later card")}>later</span>.)</p>`);
  assert.equal(markdown.render("continues:: [[|x]]", refs), "<p>continues:: [[|x]]</p>", "no title, no form");
});

test("a bar inside closed [[ ]] never splits a table cell, and the other bars still do", () => {
  const refs = { A: "m1" };
  const cells = (row: string, r: Record<string, string> | null = refs) =>
    (markdown.render("| h1 | h2 | h3 |\n| --- | --- | --- |\n" + row, r).match(/<td>/g) || []).length;
  assert.equal(cells("| [[A|words]] | b | c |"), 3);
  assert.equal(cells("| [[A\\|words]] | b | c |"), 3, "the backslash form means the same");
  assert.equal(cells("| [[A | words]] | b | c |"), 3);
  assert.equal(cells("| [[A|words]] | b | c |", null), 3, "also where the page knows no refs");
  assert.equal(cells("| [[A|words | b | c |"), 4, "an unclosed [[ holds nothing");
  assert.equal(cells("| `[[A|x]]` | b | c |"), 3, "a code span keeps its own bar, and its brackets are no link");
  assert.equal(cells("| \\[[A|x]] | b | c |"), 4, "a bracket behind a backslash holds nothing");
  assert.equal(cells("| a \\| b | [[A|x]] | c |"), 3);
  const html = markdown.render("| h1 | h2 |\n| --- | --- |\n| [[A|words]] | [[A\\|more]] |", refs);
  assert.match(html, /<td><span class="cardlink" role="link" data-card="m1"[^>]*>words<\/span><\/td><td><span class="cardlink" role="link" data-card="m1"[^>]*>more<\/span><\/td>/);
  assert.match(markdown.render("| [[A|x]] | b |\n| --- | --- |\n| 1 | 2 |", refs), /<th>/, "a header row with a link in it is a table");
  assert.doesNotMatch(markdown.render("[[A|x]]\n| --- | --- |", refs), /<table>/, "a line with only a link is no table head");
});
