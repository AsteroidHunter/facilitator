// step 4.1: a launch with a fixture's environment and profile opens one window
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { launchApp, closeApp, waitFor, ownerProfileWatch, copyEvidence }: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = ownerProfileWatch();
after(() => project.check());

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
