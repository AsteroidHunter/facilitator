// The typed page's empty lines: the reply line of the open card and the line a
// new card is written on, with formatted typing on.
//
// The report pinned here: an empty line showed "[object HTMLSpanElement]". The
// page handed the editor an element for its resting block where the editor now
// takes words and writes them into its placeholder as text, so the element was
// written as its own name. An empty line on this page shows nothing.
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or closes a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, settle, until, card, clearLane, open, shot } = fixture;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("an empty line on the typed page shows nothing", async () => {
  await clearLane();
  const id = await card("An empty line", "A reply to answer.");
  const { page, problems } = await open("/page", DESKTOP);
  try {
    await until(page, cardId => typeof docEls !== "undefined" && !!docEls[cardId],
      "the card to reach the typed page", 15000, id);
    await page.evaluate(cardId => docSelect(cardId), id);
    const reply = `.docsec[data-id="${id}"] .docreply`;
    const lines = [reply, "#docnew"];
    await until<string[]>(page, list => list.every(where => {
      const node = document.querySelector(where);
      const field = node && window.ComposeFormat && ComposeFormat.fieldOf(node);
      return !!field && field.formatted();
    }), "both lines to be editors", 30000, lines);
    await settle(250);
    await shot(page, "page-empty-line");

    // what each line's editor draws while it holds no words
    const drawn = await page.evaluate(list => list.map(where => {
      const field = ComposeFormat.fieldOf(document.querySelector(where)!);
      const view = field.view!;
      const hint = view.dom.querySelector(".cm-placeholder");
      return { words: view.state.doc.toString(), hint: hint ? hint.textContent : null, drawn: view.dom.textContent };
    }), lines);
    assert.deepEqual(drawn.map(line => line.words), ["", ""], "the lines were not empty");
    assert.deepEqual(drawn.map(line => line.hint), ["", ""], "an empty line shows something");
    assert.deepEqual(drawn.map(line => line.drawn), ["", ""], "an empty line draws words");
    // the fixture board does not serve every file the page asks for, so only
    // the page's own errors are read
    assert.deepEqual(problems.filter(problem => problem.startsWith("pageerror")), []);
  } finally {
    await page.close();
  }
});
