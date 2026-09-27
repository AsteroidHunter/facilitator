// step 4.5, its zoom and page view part (E7, E8): the View menu's own zoom items step
// through chrome's list, whether the zoom outlives a relaunch (QE3), and View > Page
// view and View > Board in a fixture launch
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("zoom"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const near = (a, b) => Math.abs(a - b) < 0.001;

// a View item's own click handler, as the menu calls it
const click = (app, id) => h.within(app.evaluate(({ Menu }, itemId) => {
  Menu.getApplicationMenu().getMenuItemById(itemId).click();
}, id), 5000, "the " + id + " item");
const zoomOf = app => h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().webContents.getZoomFactor()),
                               5000, "the zoom factor");

test("Zoom In from 1 reaches 1.1 and then 1.25; Zoom Out and Actual Size step back; the zoom after a relaunch",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    let app;
    const out = (found.zoom = {});
    try {
      let began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const steps = [["start", await zoomOf(app)]];
      for (const [id, want] of [["zoom-in", 1.1], ["zoom-in", 1.25], ["zoom-out", 1.1], ["reset-zoom", 1],
                                ["zoom-out", 0.9], ["reset-zoom", 1]]) {
        await click(app, id);
        const got = await h.waitFor(() => zoomOf(app), z => near(z, want), 3000, 50);
        steps.push([id, got]);
      }
      out.steps = steps;
      assert.ok(near(steps[0][1], 1));
      assert.ok(near(steps[1][1], 1.1) && near(steps[2][1], 1.25));

      // the page refits to the width zoom leaves it (index.html:9949-9957)
      await click(app, "zoom-in");
      await click(app, "zoom-in");
      await h.waitFor(() => zoomOf(app), z => near(z, 1.25), 3000, 50);
      const content = (await h.windowFacts(app)).content;
      const fit = await h.waitFor(() => h.probe(board, "fit-probe"),
                                  f => Math.abs(f.innerWidth - content[0] / 1.25) <= 1, 5000, 150);
      out.at125 = { content, innerWidth: fit.innerWidth, stageScale: fit.stageScale, respMode: fit.respMode };

      // QE3: nothing in this build stores the zoom; does chromium keep it?
      await h.sleep(500);
      await h.closeApp(app, null);
      app = null;
      began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.afterRelaunch = await zoomOf(app);
      out.keptAfterRelaunch = near(out.afterRelaunch, 1.25);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "zoom");
      removeFixture(info);
    }
  });

test("View > Page view shows the page view, and View > Board brings the board back", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.pageView = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);

    await click(app, "page-view");
    await h.waitFor(() => board.url(), u => u === info.origin + "/page", 15000);
    const page = await h.waitFor(() => board.evaluate(() => ({
      ready: typeof ownerReady !== "undefined" && ownerReady === true,
      docview: document.body.classList.contains("docview"),
      stage: !!document.getElementById("stage"),
      refused: !!document.getElementById("owner-refused"),
      title: document.title,
    })), p => p.ready && p.docview && p.stage, 15000, 200);
    out.page = page;
    assert.equal(page.refused, false);
    await h.sleep(500);
    await h.capture(app, path.join(h.evidenceDir("zoom"), "4.5-page-view.png"));
    out.windowTitle = await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().getTitle()), 5000);

    const t = Date.now();
    await click(app, "board");
    const line = await h.usable(info, "reload", t, 60000);
    out.backToBoard = { url: board.url(), usableMs: line.epoch_ms - t };
    assert.equal(board.url(), info.origin + "/");
    out.problems = problems;
    assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "page-view");
    removeFixture(info);
  }
});
