// steps 4.6 and 5.8 (E7, E12): what the page is told about being seen when the
// window is minimized, hidden and shown through the engine's api, and a composer's
// text across the app's own Close and a reopen (the hook's reopen on the test build,
// a second launch on a development launch). reopening brings the app forward, so
// this file runs in the screen turn
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("visibility"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const DRAFT = "A draft kept across Close and reopen";

// a card picked on the board and words in its composer, through the page's own face
async function typeDraft(board, id, text) {
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel") && !!els[cardId].ta, id),
                  ok => ok, 10000);
  await board.evaluate(([cardId, value]) => {
    const ta = els[cardId].ta;
    ta.value = value;
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }, [id, text]);
}
const draftOf = (board, id) => h.within(board.evaluate(cardId => els[cardId].ta.value, id), 5000);

test("(frontmost) minimized, hidden and shown read hidden, hidden and visible within a second; a draft survives Close and reopen",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out = (found.states = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const seen = () => h.probe(board, "visibility-probe");
      out.shown = await seen();
      assert.equal(out.shown.visibilityState, "visible");

      const change = async (name, act, want) => {
        const t = Date.now();
        await h.within(app.evaluate(act), 5000, name);
        const got = await h.waitFor(seen, v => v.visibilityState === want, 3000, 25);
        out[name] = { ...got, ms: Date.now() - t };
        assert.ok(out[name].ms <= 1000, `${name} took ${out[name].ms} ms to read ${want}`);
      };
      await change("minimized", () => globalThis.facilitatorTest.boardWindow().minimize(), "hidden");
      await change("restored", () => globalThis.facilitatorTest.boardWindow().restore(), "visible");
      await change("hidden", () => globalThis.facilitatorTest.boardWindow().hide(), "hidden");
      await change("shownInactive", () => globalThis.facilitatorTest.boardWindow().showInactive(), "visible");

      // the app's own Close hides the window and keeps the page, and a reopen brings
      // the same page back with the draft still in it
      await typeDraft(board, "0", DRAFT);
      assert.equal(await draftOf(board, "0"), DRAFT);
      await change("closed", () => globalThis.facilitatorTest.boardWindow().close(), "hidden");
      out.closedWindow = await h.windowFacts(app);
      assert.equal(out.closedWindow.visible, false);
      assert.equal(out.closedWindow.windows, 1, "Close destroyed the window");

      const reopened = await h.reopenWindow(info);
      const back = await h.waitFor(seen, v => v.visibilityState === "visible", 5000, 25);
      const line = await h.usable(info, "reopen", reopened.t, 60000);
      out.reopened = { how: h.DEV ? "second launch" : "hook reopen (open -a)", call: reopened, visibility: back,
                       usableMs: line.epoch_ms - reopened.t, draft: await draftOf(board, "0"),
                       window: await h.windowFacts(app) };
      assert.equal(out.reopened.draft, DRAFT);
      assert.equal(out.reopened.window.visible, true);
      assert.ok(h.logLines(info).some(l => l.kind === "window" && l.event === "reopened"));
      await h.capture(app, path.join(h.evidenceDir("visibility"), "reopened.png"));
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "visibility");
      removeFixture(info);
    }
  });
