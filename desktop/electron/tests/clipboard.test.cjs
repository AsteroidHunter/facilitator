// step 5.7's clipboard case, run once, late in the build, in Phase 6's screen turn
// (root 5.7, Q7; Deviations, row 11): a fixture answer holds a fenced block with the
// marker text; the page's writeText is wrapped to see its outcome; the app takes the
// focus, since a page must hold it to write; the block's copy button is clicked, and
// the write must resolve. this replaces the owner's clipboard, so the time is
// recorded; the clipboard is never read
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("clipboard"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const MARKER = "facilitator app clipboard check";

test("(screen turn) the copy button's clipboard write resolves", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    found.session = await h.sessionState(app);
    const made = await h.api(info, "POST", "/create?owner=facilitator", "Clipboard card");
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id),
                "The block below has a copy button.\n\n```\n" + MARKER + "\n```\n");
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    const button = "#box-" + made.id + " .codeblockwrap .copybtn";
    await board.locator(button).first().waitFor({ timeout: 15000 });
    await board.evaluate(() => {
      window.__clipboardWrites = [];
      const write = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = text => write(text).then(
        () => { window.__clipboardWrites.push({ ok: true, marker: text.includes("facilitator app clipboard check") }); },
        e => { window.__clipboardWrites.push({ ok: false, name: e.name, message: e.message }); throw e; });
    });
    await h.within(app.evaluate(({ app: a }) => {
      a.focus({ steal: true });
      globalThis.facilitatorTest.boardWindow().focus();
    }), 5000, "taking the focus");
    found.focusedBeforeClick = await board.evaluate(() => document.hasFocus());
    // the button takes the pointer only while its block is hovered (card-tokens.css:319)
    await board.locator("#box-" + made.id + " .codeblockwrap").first().hover();
    found.clickedAt = new Date().toISOString();
    await board.locator(button).first().click();
    const writes = await h.waitFor(() => board.evaluate(() => window.__clipboardWrites), w => w.length > 0, 5000)
      .catch(() => []);
    found.writes = writes;
    found.icon = await board.evaluate(sel => document.querySelector(sel).innerHTML.includes("M4 12.5"), button);
    assert.equal(writes.length, 1, "the copy button made no clipboard write");
    assert.equal(writes[0].ok, true, "the clipboard write was refused: " + JSON.stringify(writes[0]));
    assert.equal(writes[0].marker, true);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "clipboard");
    removeFixture(info);
  }
});
