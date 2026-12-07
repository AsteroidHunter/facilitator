// The bridge a caller outside the composer lands on: focusing the element itself,
// which is what a driven browser does, has to end with the caret in the editor and
// the pick where it was. No focus behaviour is being changed; this is the
// regression that says so.
//
// The harness is tests/compose-cdp-fixture.cts: a browser that is already
// running, and every tab made in the background. Nothing here launches,
// activates or closes a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, ROW, settle, card, clearLane, open,
        pickDesktopCard, editorOn } = fixture;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

test("a caller that focuses the element itself lands in the editor with its pick intact", async () => {
  await clearLane();
  const id = await card("Caller focus", "A reply to answer.");
  const { page, problems } = await open("/", DESKTOP);
  try {
    await pickDesktopCard(page, id);
    await editorOn(page);
    await page.focus(ROW);
    await page.keyboard.type("alpha beta gamma");
    await page.evaluate(() => {
      document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.setSelectionRange(6, 10);
    });
    await settle(200);
    const held = await page.evaluate(() => {
      const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
      return { from: row.selectionStart, to: row.selectionEnd,
               picked: row.value.slice(row.selectionStart, row.selectionEnd) };
    });
    assert.deepEqual(held, { from: 6, to: 10, picked: "beta" },
      "the fixture could not pick a word out of the row");

    // the face's own focus, which is what product code calls
    await page.evaluate(() => document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!.focus());
    await settle(200);
    const viaFace = await page.evaluate(() => {
      const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
      const view = ComposeFormat.fieldOf(row).view;
      return { inEditor: document.activeElement === view.contentDOM,
               focused: ComposeFormat.focused(row),
               from: row.selectionStart, to: row.selectionEnd };
    });
    assert.deepEqual(viaFace, { inEditor: true, focused: true, from: 6, to: 10 },
      "focusing the field did not put the caret in the editor with its pick");

    // And a caller reaching past this file, which is what a driven browser
    // does: the element's own focus, and not the one the face put on it. The
    // browser answers that with a text control's own selection and puts it away
    // a turn later as a caret at the head of the row; the bridge is what takes
    // the reader's own pick back off it.
    await page.evaluate(() => {
      const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
      const native = HTMLElement.prototype.focus || Element.prototype.focus;
      native.call(row);
    });
    await settle(300);
    const viaElement = await page.evaluate(() => {
      const row = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea")!;
      const view = ComposeFormat.fieldOf(row).view;
      return { inEditor: document.activeElement === view.contentDOM,
               focused: ComposeFormat.focused(row),
               from: row.selectionStart, to: row.selectionEnd,
               payload: row.value };
    });
    assert.deepEqual(viaElement,
      { inEditor: true, focused: true, from: 6, to: 10, payload: "alpha beta gamma" },
      "a focus call on the element itself did not end in the editor with the pick intact");

    // and typing still lands where the pick was
    await page.keyboard.type("BETA");
    await settle(200);
    assert.equal(await page.$eval(ROW, row => row.value), "alpha BETA gamma",
      "typing after the caller's focus did not replace the picked out word");
    assert.deepEqual(problems, []);
  } finally {
    await page.close();
  }
});
