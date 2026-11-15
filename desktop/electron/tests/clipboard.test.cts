// step 5.7's clipboard case (root 5.7), without the Mac's clipboard: no run reads or
// writes it, not even once. a fixture answer holds a fenced block with the marker
// text; before the click, the page's own navigator.clipboard.writeText is replaced
// inside the page by a stand-in that only records what it was given, so the real
// one is never called; the block's copy button is clicked through the driver, and
// the stand-in must have been handed the marker by the board's own code. the
// permission the real write would need, clipboard-sanitized-write for the board's
// origin only, is the unit tests' (tests/unit/app-rules.test.cjs)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("clipboard"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const MARKER = "facilitator app clipboard check";

test("the copy button hands the block's words to the page's clipboard call", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const made = await h.api(info, "POST", "/create?project=facilitator", "Clipboard card");
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id),
                "The block below has a copy button.\n\n```\n" + MARKER + "\n```\n");
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    const button = "#box-" + made.id + " .codeblockwrap .copybtn";
    await board.locator(button).first().waitFor({ timeout: 15000 });
    // the stand-in goes on the page's own clipboard object before anything is clicked
    found.standIn = await board.evaluate(() => {
      window.__clipboardCalls = [];
      const standIn = text => { window.__clipboardCalls.push(String(text)); return Promise.resolve(); };
      Object.defineProperty(navigator.clipboard, "writeText", { value: standIn, configurable: true, writable: true });
      if (typeof navigator.clipboard.write === "function")
        Object.defineProperty(navigator.clipboard, "write", { value: () => { window.__clipboardCalls.push("(write)");
          return Promise.resolve(); }, configurable: true, writable: true });
      return navigator.clipboard.writeText === standIn;
    });
    assert.equal(found.standIn, true, "the stand-in did not take the clipboard call's place");
    // the button takes the pointer only while its block is hovered (app/card-tokens.css)
    await board.locator("#box-" + made.id + " .codeblockwrap").first().hover();
    found.clickedAt = new Date().toISOString();
    await board.locator(button).first().click();
    const calls = await h.waitFor(() => board.evaluate(() => window.__clipboardCalls), c => c.length > 0, 5000)
      .catch(() => []);
    found.calls = calls.map(text => ({ chars: text.length, marker: text.includes(MARKER) }));
    found.focus = await h.focusSeen(app);
    assert.equal(calls.length, 1, "the copy button made no clipboard call");
    assert.equal(found.calls[0].marker, true, "the copy button handed over other words");
    assert.deepEqual(found.focus, { appActive: 0, windowFocus: 0 }, "the app took the focus");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "clipboard");
    removeFixture(info);
  }
});

// words pasted from a web page keep their formatting, as Markdown (v0.2.461,
// app/compose-format.js pasteMarkdown): the paste the app's Edit > Paste hands the
// page is the page's own paste event, so one made inside the page, holding HTML in
// its own DataTransfer, stands for it without the Mac's clipboard
test("with formatting on, a paste holding HTML lands in the row as Markdown", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.pasteMarkdown = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const made = await h.api(info, "POST", "/create?project=facilitator", "Paste card");
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    await board.evaluate(() => ComposeFormat.setEnabled(true));
    await h.waitFor(() => board.evaluate(id => { const f = ComposeFormat.fieldOf(els[id].ta); return !!f && f.formatted(); },
                                         made.id), ok => ok, 20000);
    await board.evaluate(id => els[id].ta.focus(), made.id);
    out.pasted = await board.evaluate(id => {
      const data = new DataTransfer();
      data.setData("text/html", "<b>bold</b>");
      data.setData("text/plain", "bold");
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      document.querySelector("#box-" + id + " .cm-content").dispatchEvent(event);
      return { taken: event.defaultPrevented };
    }, made.id);
    out.row = await h.waitFor(() => board.evaluate(id => ComposeFormat.fieldOf(els[id].ta).view.state.doc.toString(), made.id),
                              text => text === "**bold**", 5000).catch(e => e.message);
    assert.equal(out.row, "**bold**", "the pasted HTML did not land as Markdown");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "clipboard-paste");
    removeFixture(info);
  }
});
