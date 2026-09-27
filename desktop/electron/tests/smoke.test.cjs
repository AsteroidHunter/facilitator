// step 4.1: a launch with a fixture's environment and profile opens one window
const assert = require("node:assert/strict");
const { after, test } = require("node:test");
const { launchApp, closeApp, waitFor, ownerProfileWatch, copyEvidence } = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = ownerProfileWatch();
after(() => owner.check());

test("a launch with a fixture's environment and profile opens one window", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    app = await launchApp(info);
    const count = await waitFor(
      () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), n => n >= 1, 20000);
    assert.equal(count, 1);
    const title = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
    assert.ok(typeof title === "string" && title.length > 0);
  } finally {
    await closeApp(app, info);
    copyEvidence(info, "4.1-smoke");
    removeFixture(info);
  }
});
