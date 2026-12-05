// The composer's one drawing of a quote.
//
// The report pinned here: typing ">" drew a quote bar and left the literal
// angle standing beside it, and a prefix like "> alpha" kept its marker for as
// long as the caret stayed on the line. Bare, spaced, unspaced, indented,
// nested, quoted lists and a quote inside a list all did it, on every surface
// the row appears on, and the native iPhone row did it too. So a reader typing
// a quote saw the quote written twice, and watched the line's words step
// sideways every time the caret arrived on the line and again when it left.
//
// What is asked of the row is read apart everywhere below: what is DRAWN must
// be one quote and no angles, and what the row HOLDS and SENDS must be exactly
// the characters that were typed, angles and all. A build that fixed the
// drawing by editing the document would fail here.
//
// The angle inside a code span is the reader's own character and is checked to
// still be there. A lazily continued line is drawn the way the sent card draws
// it, outside the quote. Nested depth is checked as the limit it is and not as
// a thing being fixed.
//
// The harness is tests/compose-cdp-fixture.cts, which connects to a browser
// that is already running and makes every tab in the background. Nothing here
// launches, activates or closes a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, ROW, EDGE, settle, card, clearLane, sentTexts,
        open, shot, pickDesktopCard, pickPhoneCard, editorOn, lay, caretTo,
        rowRead, wordsAt } = fixture;

// Every quote shape the audit walks, and the one drawing each of them gets.
// `drawn` is what is left in each line of the row once the markup is off it.
const SHAPES = [
  // the angle alone is not a quote yet: it is the character it was typed as
  { id: "quote-bare", raw: ">", drawn: [">"], quotes: 0, angles: 1 },
  { id: "quote-space", raw: "> ", drawn: [""], quotes: 1 },
  { id: "quote-text", raw: "> alpha", drawn: ["alpha"], quotes: 1 },
  // an angle with words straight after it is a quote, as the card reads it
  { id: "quote-no-space", raw: ">alpha", drawn: ["alpha"], quotes: 1 },
  { id: "quote-leading-spaces", raw: "  > alpha", drawn: ["alpha"], quotes: 1 },
  { id: "quote-nested-tight", raw: ">> alpha", drawn: ["alpha"], quotes: 1 },
  { id: "quote-nested-spaced", raw: "> > alpha", drawn: ["alpha"], quotes: 1 },
  { id: "quote-nested-half", raw: "> >alpha", drawn: ["alpha"], quotes: 1 },
  // an unfinished nested angle stays visible inside the completed outer quote
  { id: "quote-nested-typing", raw: "> >", drawn: [">"], quotes: 1, angles: 1 },
  { id: "quote-angles-typing", raw: ">>", drawn: [">>"], quotes: 0, angles: 2 },
  { id: "quote-multiline", raw: "> alpha\n> beta", drawn: ["alpha", "beta"], quotes: 2 },
  // a lone angle between two quoted lines is the gap between two paragraphs of
  // the quote and carries the bar; anywhere else it is still the angle typed
  { id: "quote-blank-line", raw: "> alpha\n>\n> beta", drawn: ["alpha", "", "beta"], quotes: 3 },
  { id: "quote-blank-runs", raw: "> alpha\n>\n>\n> beta", drawn: ["alpha", "", "", "beta"], quotes: 4 },
  { id: "quote-angle-last", raw: "> alpha\n>", drawn: ["alpha", ">"], quotes: 1, angles: 1 },
  { id: "quote-angle-first", raw: ">\n> alpha", drawn: [">", "alpha"], quotes: 1, angles: 1 },
  { id: "quote-inline", raw: "> *alpha* and **beta** tail",
    drawn: ["alpha and beta tail"], quotes: 1, em: 1, strong: 1 },
  { id: "quote-bullet", raw: "> - alpha", drawn: ["- alpha"], quotes: 1, bullets: 1 },
  { id: "quote-ordered", raw: "> 1. alpha", drawn: ["1. alpha"], quotes: 1, bullets: 0 },
  { id: "list-containing-quote", raw: "- > alpha", drawn: ["- alpha"], quotes: 1, bullets: 1 },
  // the angle in the body of a code span is content and stays exactly there
  // (the code span shows its backticks while the caret is at it)
  { id: "quote-code-angle", raw: "> `a > b`", drawn: ["a > b"], drawnAtEnd: ["`a > b`"], quotes: 1, angles: 1 },
  // the bundled parser reads the unprefixed line as part of the quote, and the
  // sent card does not: the row draws it the card's way, with no bar
  { id: "quote-lazy-continuation", raw: "> alpha\nbeta", drawn: ["alpha", "beta"], quotes: 1 },
];

// input that is not a quote and must keep every character it was typed with
const LITERAL = [
  "a > b",
  "\\> not a quote",
  "-> arrow",
  "",
  "    > indented code",
  "",
  "```",
  "> inside a fence",
  "```",
].join("\n");

const SURFACES: ComposeQuoteSurface[] = [
  { name: "desktop", viewport: DESKTOP, route: () => "/", pick: pickDesktopCard },
  { name: "phone", viewport: PHONE, route: id => `/m?box=${id}`, pick: pickPhoneCard },
];

async function openCard(surface: ComposeQuoteSurface, title: string) {
  await clearLane();
  const id = await card(title, "A reply to answer.");
  const opened = await open(surface.route(id), surface.viewport);
  await surface.pick(opened.page, id);
  await editorOn(opened.page);
  await opened.page.evaluate(() => document.fonts.ready);
  return { ...opened, id };
}

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

// ---- every shape, with the caret on the line and away from it ---------------

for (const surface of SURFACES) {
  test(`${surface.name}: every quote shape is drawn once, wherever the caret is`, async t => {
    const { page, problems } = await openCard(surface, "Quote shapes");
    try {
      for (const shape of SHAPES) {
        await lay(page, shape.raw);
        const reads: Record<string, ComposeCdpRowRead> = {};
        for (const [where, at] of [["head", 0], ["end", shape.raw.length]] satisfies [string, number][]) {
          await caretTo(page, at);
          await settle(160);
          reads[where] = await rowRead(page);
        }
        t.diagnostic(JSON.stringify({ surface: surface.name, id: shape.id,
          head: reads.head.lines.map(line => line.text),
          end: reads.end.lines.map(line => line.text) }));
        for (const [where, read] of Object.entries(reads)) {
          const say = `${shape.id} (${JSON.stringify(shape.raw)}) with the caret at the ${where}`;
          assert.equal(read.payload, shape.raw, `${say}: the row changed the markdown in it`);
          assert.deepEqual(read.lines.map(line => line.text),
            where === "end" && shape.drawnAtEnd ? shape.drawnAtEnd : shape.drawn,
            `${say}: the row drew something other than one quote`);
          assert.equal(read.lines.filter(line => line.quote).length, shape.quotes,
            `${say}: the wrong number of lines carry a bar`);
          assert.equal(read.angles, shape.angles || 0,
            `${say}: ${read.angles} angles are being drawn`);
          for (const line of read.lines.filter(line => line.quote))
            assert.ok(line.border >= 2, `${say}: a quoted line carries no bar: ` + line.border);
          if (shape.bullets !== undefined)
            assert.equal(read.lines.reduce((sum, line) => sum + line.bullets, 0), shape.bullets,
              `${say}: the wrong number of round markers`);
          if (shape.em !== undefined)
            assert.equal(read.italic.length, shape.em, `${say}: the emphasis was not drawn`);
          if (shape.strong !== undefined)
            assert.equal(read.strong.length, shape.strong, `${say}: the strong was not drawn`);
        }
      }
      await shot(page, surface.name + "-quote-shapes");
      assert.deepEqual(problems, []);
    } finally {
      await page.close();
    }
  });
}

// ---- the trigger, one character at a time -----------------------------------
// A quote begins at the space and not at the angle. These are the drafts the
// change was asked for: an empty one, one on the line under a paragraph, and
// one on the line under a blank line. Each is typed with real keys and read
// after every keystroke, and what is asked of each keystroke is the same. The
// source is exactly what was typed. The angle is ordinary text until its space
// arrives and a quote from the space onward. And the caret is on the line being
// edited, at the offset after the character that was just typed, never on the
// line above it and never on top of the bar.

const TRIGGER = [
  { id: "an empty draft", lead: "", line: 0 },
  { id: "a line under a paragraph", lead: "Alpha\n", line: 1 },
  { id: "a line under a blank line", lead: "Alpha\n\n", line: 2 },
];

// where the caret is, asked of the editor and of the browser separately, and
// which drawn line each of them puts it on
function caretRead(page: ComposeCdpPage) {
  return page.evaluate(() => {
    const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
    const shell = row.closest(".cffield")!;
    const content = shell.querySelector(".cm-content")!;
    const view = ComposeFormat.fieldOf(row).view;
    const head = view.state.selection.main.head;
    let at = null;
    try { at = view.coordsAtPos(head); } catch (error) { at = null; }
    let dom: { left: number; top: number; bottom: number } | null = null;
    const picked = getSelection();
    if (picked && picked.rangeCount) {
      const box = picked.getRangeAt(0).getBoundingClientRect();
      if (box.height > 0) dom = { left: box.left, top: box.top, bottom: box.bottom };
    }
    const lines = [...content.querySelectorAll(".cm-line")].map(line => {
      const style = getComputedStyle(line);
      const box = line.getBoundingClientRect();
      return {
        text: line.textContent,
        quote: line.classList.contains("cf-quote"),
        bar: parseFloat(style.borderLeftWidth) || 0,
        left: box.left, top: box.top, bottom: box.bottom,
        column: box.left + (parseFloat(style.borderLeftWidth) || 0) +
          (parseFloat(style.paddingLeft) || 0),
      };
    });
    const on: (spot: { top: number; bottom: number } | null) => number = spot => {
      if (!spot) return -1;
      const middle = (spot.top + spot.bottom) / 2;
      return lines.findIndex(line => middle >= line.top - 0.5 && middle < line.bottom + 0.5);
    };
    const fat = document.querySelector("#fatcaret");
    const fatBox = fat && fat.classList.contains("on") ? fat.getBoundingClientRect() : null;
    return {
      payload: row.value, from: row.selectionStart, to: row.selectionEnd,
      caret: at && { left: at.left, top: at.top, bottom: at.bottom },
      domCaret: dom, caretLine: on(at), domCaretLine: on(dom), lines,
      fatCaret: fatBox && { left: fatBox.left, top: fatBox.top, bottom: fatBox.bottom },
      fatCaretLine: on(fatBox),
    };
  });
}

test("a quote begins at the space and not at the angle", async t => {
  const { page, problems } = await openCard(SURFACES[0], "The quote trigger");
  try {
    for (const draft of TRIGGER) {
      await lay(page, draft.lead);
      await caretTo(page, draft.lead.length);
      await page.keyboard.press("ArrowRight");
      await fixture.until(page, () => document.hasFocus(),
        "the typing target to have keyboard focus", 10000);
      await settle(180);
      for (const step of [
        { typed: ">", payload: draft.lead + ">", quoted: false, drawn: ">" },
        { typed: " ", payload: draft.lead + "> ", quoted: true, drawn: "" },
        { typed: "text", payload: draft.lead + "> text", quoted: true, drawn: "text" },
      ]) {
        await page.keyboard.type(step.typed);
        await settle(200);
        const read = await caretRead(page);
        const say = `${draft.id}, after typing ${JSON.stringify(step.typed)}`;
        t.diagnostic(JSON.stringify({ draft: draft.id, typed: step.typed,
          payload: read.payload, from: read.from, caretLine: read.caretLine,
          domCaretLine: read.domCaretLine,
          fatCaret: read.fatCaret, fatCaretLine: read.fatCaretLine,
          lines: read.lines.map(line => ({ text: line.text, quote: line.quote })) }));

        // the source, and the caret's place in it
        assert.equal(read.payload, step.payload, `${say}: the row changed the source`);
        assert.equal(read.from, step.payload.length,
          `${say}: the caret is at ${read.from} and the character it just took is at ` +
          step.payload.length);
        assert.equal(read.to, read.from, `${say}: the caret picked something out`);

        // what is drawn on the line being edited
        const line = read.lines[draft.line];
        assert.ok(line, `${say}: the line being edited was not drawn at all`);
        assert.equal(line.text, step.drawn,
          `${say}: the line is drawn as ${JSON.stringify(line.text)}`);
        assert.equal(line.quote, step.quoted,
          `${say}: the line ${line.quote ? "is" : "is not"} drawn as a quote`);
        assert.equal(line.bar >= 2, step.quoted, `${say}: the bar is ${line.bar}px wide`);
        if (draft.line > 0) assert.equal(read.lines[0].quote, false,
          `${say}: the paragraph above it was drawn as a quote`);

        // and where the caret actually is, by the editor's reckoning and by the
        // browser's. A null from the editor is worth knowing on its own: it is
        // the number the row's own scroll into view is worked out from
        assert.ok(read.caret,
          `${say}: the editor cannot say where the caret is on this line`);
        assert.equal(read.caretLine, draft.line,
          `${say}: the editor puts the caret on drawn line ${read.caretLine}, and the line ` +
          `being edited is ${draft.line}`);
        if (read.domCaret) assert.equal(read.domCaretLine, draft.line,
          `${say}: the browser puts the caret on drawn line ${read.domCaretLine}, and the ` +
          `line being edited is ${draft.line}`);
        assert.ok(read.caret.left >= line.column - EDGE,
          `${say}: the caret is at ${read.caret.left.toFixed(2)} and this line's words begin ` +
          `at ${line.column.toFixed(2)}, so it is standing on the bar`);
        // The desktop shows its own block cursor. CodeMirror's position alone
        // cannot verify the cursor the user actually sees.
        await shot(page, `quote-trigger-${draft.line}-${step.payload.length}`);
        assert.ok(read.fatCaret, `${say}: the visible block cursor disappeared`);
        assert.equal(read.fatCaretLine, draft.line,
          `${say}: the visible block cursor jumped to another line`);
        assert.ok(read.fatCaret.left >= line.column - EDGE,
          `${say}: the visible block cursor overlaps the quote bar`);
      }
    }
    await shot(page, "desktop-quote-trigger");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// The card quotes a line whose angle has words straight after it (">hi"), so the
// row draws the bar from the first character after the angle, with the space or
// without it. The angle alone is still the character it was typed as.
test("an angle with words straight after it is a quote from its first word", async t => {
  const { page, problems } = await openCard(SURFACES[0], "The quote with no space");
  try {
    await lay(page, "");
    await caretTo(page, 0);
    await page.keyboard.press("ArrowRight");
    await fixture.until(page, () => document.hasFocus(),
      "the typing target to have keyboard focus", 10000);
    await settle(180);
    for (const step of [
      { typed: ">", payload: ">", quoted: false, drawn: ">" },
      { typed: "h", payload: ">h", quoted: true, drawn: "h" },
      { typed: "i", payload: ">hi", quoted: true, drawn: "hi" },
    ]) {
      await page.keyboard.type(step.typed);
      await settle(200);
      const read = await caretRead(page);
      const say = `after typing ${JSON.stringify(step.typed)}`;
      t.diagnostic(JSON.stringify({ typed: step.typed, payload: read.payload, lines: read.lines.map(line => ({ text: line.text, quote: line.quote })) }));
      assert.equal(read.payload, step.payload, `${say}: the row changed the source`);
      assert.equal(read.from, step.payload.length, `${say}: the caret is not after what was typed`);
      assert.equal(read.lines[0].text, step.drawn, `${say}: the line is drawn as ${JSON.stringify(read.lines[0].text)}`);
      assert.equal(read.lines[0].quote, step.quoted, `${say}: the line ${read.lines[0].quote ? "is" : "is not"} drawn as a quote`);
      assert.equal(read.lines[0].bar >= 2, step.quoted, `${say}: the bar is ${read.lines[0].bar}px wide`);
      assert.equal(read.caretLine, 0, `${say}: the caret left the line being edited`);
      assert.ok(read.caret && read.caret.left >= read.lines[0].column - EDGE,
        `${say}: the caret is standing on the bar`);
    }
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// On the way back down: the angle and its space are one marker out of sight,
// which the caret steps over whole, so a pick holding only part of it takes
// all of it, and the words are left as they were. Typing the marker again
// puts the quote back.
test("deleting part of a quote's hidden marker takes the whole marker and the words stay", async () => {
  const { page, problems } = await openCard(SURFACES[0], "The quote trigger in reverse");
  try {
    await lay(page, "> alpha");
    await caretTo(page, 7);
    await settle(180);
    const quoted = await caretRead(page);
    assert.equal(quoted.lines[0].quote, true, "the draft did not start as a quote");
    assert.equal(quoted.lines[0].text, "alpha", "the draft did not start drawn as a quote");

    await caretTo(page, 1, 2);
    await settle(150);
    await page.keyboard.press("Backspace");
    await settle(200);
    const bare = await caretRead(page);
    assert.equal(bare.payload, "alpha", "the row changed something other than the marker");
    assert.equal(bare.from, 0, "the caret is not where the marker was");
    assert.equal(bare.to, 0, "the caret kept a selection");
    assert.equal(bare.lines[0].quote, false, "the bar outlived the marker it was drawn from");
    assert.equal(bare.lines[0].text, "alpha", "the words were not left alone");
    assert.equal(bare.caretLine, 0, "the caret left the line being edited");

    await page.keyboard.type("> ");
    await settle(200);
    const again = await caretRead(page);
    assert.equal(again.payload, "> alpha", "the row did not take the marker back");
    assert.equal(again.from, 2, "the caret is not after the marker");
    assert.equal(again.lines[0].quote, true, "the marker did not begin the quote again");
    assert.equal(again.lines[0].text, "alpha", "the angle was left standing beside the bar");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// ---- typed, one key at a time, and taken apart again ------------------------

test("a quote being typed is drawn once, and the angle is not drawn beside it", async () => {
  const { page, problems } = await openCard(SURFACES[0], "Quote while typing");
  try {
    await page.focus(ROW);
    await page.keyboard.type("> a *note*");
    await settle(220);
    const typed = await rowRead(page);
    const quoted = typed.lines.filter(line => line.quote);

    assert.equal(typed.payload, "> a *note*", "the row did not keep the markdown that was typed");
    assert.equal(quoted.length, 1, "the typed angle did not draw a quoted line");
    assert.ok(quoted[0].border >= 2, "the quoted line carries no bar: " + quoted[0].border);
    // the caret is on this line and beside the closing star, so the star is
    // showing. A row that was never awake would hide every marker there is and
    // would pass the check below for a reason that has nothing to do with it
    assert.deepEqual(typed.italic, ["*note*"],
      "the emphasis was not drawn, or its own markers did not come back beside the caret");
    assert.match(typed.lines[0].text, /\*note\*/,
      "the row was not awake, so nothing here is being asked of the line the caret is on: " +
      typed.lines[0].text);
    // and the angle, on that same awake line
    assert.equal(typed.lines[0].text, "a *note*",
      "the angle was drawn beside the bar on the line the caret is on: " + typed.lines[0].text);
    await shot(page, "desktop-quote-typed");

    // back to the bare prefix, one key at a time. Eight presses take the words
    // off one character each and leave the marker standing
    for (let press = 0; press < 8; press++) await page.keyboard.press("Backspace");
    await settle(200);
    const bare = await rowRead(page);
    assert.equal(bare.payload, "> ", "the words were not taken off one character at a time");
    assert.equal(bare.from, 2, "the caret is not where the words were");
    assert.equal(bare.lines.filter(line => line.quote).length, 1,
      "a bare prefix stopped drawing a quote");
    assert.equal(bare.lines[0].text, "",
      "a bare prefix drew a bar and its angle: " + JSON.stringify(bare.lines[0].text));
    assert.ok(bare.lines[0].height > 0,
      "the line the bare prefix is on has no height for a caret to stand on");
    await shot(page, "desktop-quote-bare");

    // and the ninth takes the prefix's space: the bar goes, since a quote
    // begins at its space here, and the angle stays as the character it was
    // typed as. The tenth takes the angle
    await page.keyboard.press("Backspace");
    await settle(200);
    const angle = await rowRead(page);
    assert.equal(angle.payload, ">", "Backspace did not take the prefix's space alone");
    assert.equal(angle.lines.filter(line => line.quote).length, 0,
      "the bar outlived the space it was drawn from");
    assert.equal(angle.lines[0].text, ">", "the angle was not left on show");
    await page.keyboard.press("Backspace");
    await settle(200);
    const empty = await rowRead(page);
    assert.equal(empty.payload, "", "the prefix could not be deleted");
    assert.equal(empty.lines.filter(line => line.quote).length, 0,
      "the bar outlived the angle it was drawn from");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("the words of a quoted line do not move when the caret arrives on it", async () => {
  const { page, problems } = await openCard(SURFACES[0], "Quote under the caret");
  const text = "> a quoted line\n\nplain tail";
  try {
    await lay(page, text);
    await caretTo(page, 1);
    await settle(200);
    const hot = await wordsAt(page, "a quoted line");
    await caretTo(page, text.length);
    await settle(200);
    const cold = await wordsAt(page, "a quoted line");

    assert.ok(hot && cold, "the quoted line was not drawn at all");
    assert.ok(hot.width > 0 && hot.height > 0,
      "the drawn line was never laid out, so nothing was measured: " + JSON.stringify(hot));
    assert.ok(hot.quote && cold.quote, "the line lost its bar to the caret");
    assert.ok(hot.border >= 2 && cold.border >= 2,
      `the bar is ${hot.border}px with the caret on the line and ${cold.border}px without it`);
    assert.ok(!hot.source.startsWith(">"),
      "the raw angle came back under the caret: " + hot.source);
    assert.ok(Math.abs(hot.left - cold.left) <= EDGE,
      `the line's words start on ${hot.left.toFixed(2)} with the caret on the line and on ` +
      `${cold.left.toFixed(2)} without it, so the words step sideways under the caret`);
    for (const [where, read] of [["with the caret on it", hot], ["with the caret away", cold]] satisfies [string, ComposeCdpWordsAt][])
      assert.ok(Math.abs(read.left - read.column) <= EDGE,
        `${where}: the words start on ${read.left.toFixed(2)} and the line's column is ` +
        `${read.column.toFixed(2)}`);
    assert.equal((await rowRead(page)).payload, text, "the row changed the markdown in it");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a quoted item's words keep one edge with the caret on the line", async () => {
  const { page, problems } = await openCard(SURFACES[1], "Quoted item under the caret");
  const text = "> - An ordinary quoted list item that wraps across several lines at this width.";
  try {
    await lay(page, text);
    await caretTo(page, 4);
    await settle(220);
    const item = await page.evaluate(() => {
      const line = document.querySelector("article.box.sel .cm-line")!;
      const words = line.querySelector(".cf-first");
      const rows = new Map<number, number>();
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT) as TextWalker;
      for (let text; (text = walker.nextNode());) {
        if (text.parentElement!.closest(".cf-mark")) continue;
        for (let index = 0; index < text.data.length; index++) {
          if (!text.data[index].trim()) continue;
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + 1);
          for (const rect of range.getClientRects()) {
            if (rect.width < 0.01) continue;
            const row = Math.round(rect.top);
            if (!rows.has(row) || rect.left < rows.get(row)!) rows.set(row, rect.left);
          }
        }
      }
      const style = getComputedStyle(line);
      const box = line.getBoundingClientRect();
      return {
        text: line.textContent,
        edges: [...rows.entries()].sort((a, b) => a[0] - b[0]).map(entry => entry[1]),
        column: box.left + (parseFloat(style.borderLeftWidth) || 0) +
          (parseFloat(style.paddingLeft) || 0),
        marker: line.querySelector(".cf-mark")!.getBoundingClientRect().toJSON(),
        firstWord: words ? words.textContent : null,
      };
    });
    assert.equal(item.text, "- An ordinary quoted list item that wraps across several lines " +
      "at this width.", "the angle was drawn beside the bar on the quoted item: " + item.text);
    assert.ok(item.edges.length >= 2,
      "the item did not wrap, so nothing was asked of the wrap: " + JSON.stringify(item.edges));
    for (const edge of item.edges.slice(1))
      assert.ok(Math.abs(edge - item.column) <= EDGE,
        `a wrapped row of the item starts at ${edge.toFixed(2)} and its column is ` +
        `${item.column.toFixed(2)}`);
    assert.ok(Math.abs(item.marker.left - (item.column - item.marker.width)) <= EDGE,
      "the marker is not seated on the column its words hang from");
    assert.equal(item.firstWord, "An", "the item's first word is not the one that may break");
    assert.equal((await rowRead(page)).payload, text, "the row changed the markdown in it");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

// ---- the source underneath the drawing --------------------------------------

test("the caret and a picked out passage still count the angles the drawing left out", async () => {
  const { page, problems } = await openCard(SURFACES[0], "Quote source positions");
  try {
    await lay(page, "> text here");

    // a pick that reaches over the hidden angles is a pick that carries them
    await caretTo(page, 0, 11);
    await settle(150);
    const picked = await rowRead(page);
    assert.deepEqual({ from: picked.from, to: picked.to, picked: picked.picked },
      { from: 0, to: 11, picked: "> text here" },
      "the row's own selection stopped counting the characters it is drawing without");

    // and the caret steps over them whole: a caret standing between angles
    // nobody can see typed its words somewhere else, or broke the quote
    await caretTo(page, 2);
    await settle(150);
    const walk = [(await rowRead(page)).from];
    for (let press = 0; press < 2; press++) {
      await page.keyboard.press("ArrowLeft");
      await settle(120);
      walk.push((await rowRead(page)).from);
    }
    assert.deepEqual(walk, [2, 0, 0], "the caret did not step over the hidden angles whole");

    // Backspace at the head of the words takes the prefix's space and leaves
    // its angle, one character as in a plain field, and the words are left
    // exactly as they were. An angle with words straight after it is a quote
    // as well, so the bar stays until the second Backspace takes the angle.
    await caretTo(page, 2);
    await settle(150);
    await page.keyboard.press("Backspace");
    await settle(200);
    const plain = await rowRead(page);
    assert.equal(plain.payload, ">text here",
      "a backspace at the head of the words did not take the prefix's space alone");
    assert.equal(plain.from, 1, "the caret is not where the space was");
    assert.equal(plain.lines.filter(line => line.quote).length, 1,
      "the angle with words straight after it stopped being a quote");
    assert.equal(plain.lines[0].text, "text here", "the words were not left alone");
    await page.keyboard.press("Backspace");
    await settle(200);
    const gone = await rowRead(page);
    assert.equal(gone.payload, "text here", "the second backspace did not take the angle");
    assert.equal(gone.lines.filter(line => line.quote).length, 0,
      "the bar outlived the angle it was drawn from");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("an angle that is not a quote keeps every character it was typed with", async () => {
  const { page, problems } = await openCard(SURFACES[0], "Angles that are not quotes");
  try {
    await lay(page, LITERAL);
    await caretTo(page, 0);
    await settle(200);
    const read = await rowRead(page);
    assert.equal(read.payload, LITERAL, "the row changed the markdown in it");
    assert.equal(read.lines.filter(line => line.quote).length, 0,
      "something that is not a quote was drawn as one: " +
      JSON.stringify(read.lines.filter(line => line.quote).map(line => line.text)));
    // a fence's own line is drawn away while the caret is off it
    assert.deepEqual(read.lines.map(line => line.text), LITERAL.split("\n").map(line => (line === "```" ? "" : line)),
      "a character was taken out of a line nobody asked to format");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("a pasted quote lands whole and is drawn once on every line of it", async () => {
  const { page, problems } = await openCard(SURFACES[0], "Pasted quote");
  const pasted = "> pasted quote\n> second *line*";
  try {
    // A synthetic paste cannot give a background document keyboard focus.
    // Establish that prerequisite with a real key on the empty row first.
    await page.evaluate(where => document.querySelector<HTMLTextAreaElement>(where)!.focus(), ROW);
    await page.keyboard.press("ArrowRight");
    await fixture.until(page, where => document.hasFocus() &&
      ComposeFormat.focused(document.querySelector(where)),
      "the empty paste target to have keyboard focus", 10000, ROW);
    assert.equal((await rowRead(page)).payload, "", "paste setup changed the empty row");
    await page.evaluate(text => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.querySelector("article.box.sel .cm-content")!.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, pasted);
    await settle(250);
    const read = await rowRead(page);
    assert.equal(read.payload, pasted, "the pasted quote did not land whole");
    assert.equal(read.lines.filter(line => line.quote).length, 2,
      "the pasted quote did not draw both its lines");
    // the caret is at the end of the paste, so the second line is the awake one
    assert.match(read.lines[1].text, /\*line\*/,
      "the row was not awake after the paste: " + read.lines[1].text);
    assert.equal(read.lines[0].text, "pasted quote",
      "a pasted angle was drawn on the line the caret is away from: " + read.lines[0].text);
    assert.equal(read.lines[1].text, "second *line*",
      "a pasted angle was drawn on the line the caret is on: " + read.lines[1].text);
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});

test("the row sends the angles it never drew", async () => {
  const { page, problems, id } = await openCard(SURFACES[0], "Quote that is sent");
  try {
    await page.focus(ROW);
    await page.keyboard.type("> quoted *words*");
    await settle(200);
    const before = await rowRead(page);
    assert.equal(before.lines[0].text, "quoted *words*",
      "the angle was drawn beside the bar: " + before.lines[0].text);

    const sent = page.waitForResponse(response => new URL(response.url()).pathname === "/send");
    await page.keyboard.press("Enter");
    assert.equal((await sent).status(), 200);
    await settle(400);
    assert.equal((await sentTexts(id)).slice(-1)[0], "> quoted *words*",
      "the board was sent something other than the markdown in the row");
    assert.equal(await page.$eval(ROW, row => row.value), "", "the row kept the words it sent");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});
