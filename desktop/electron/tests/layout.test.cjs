// step 4.12 (E15, root S15): Import board layout through the test hook, which is the
// same function without the clipboard: a moved region and a hidden region show after
// the reload, and a spotify token in the input is not written
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("layout"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const LAYOUT = {
  "pos.facilitator.magic1": JSON.stringify({ x: 720, y: 540 }),
  "hide.facilitator.clockbox": "1",
  "magicrename.1": "1", "layoutsync.1": "1", "hideseed.1": "1", "layoutvisibility.1": "1",
  "spot.access": "synthetic-spotify-token",
  "c3out": "text in progress",
};

const regions = board => board.evaluate(() => {
  const read = id => {
    const el = document.getElementById(id);
    return { left: el.style.left, top: el.style.top, off: el.classList.contains("region-off") };
  };
  return { magic1: read("magic1"), clockbox: read("clockbox"), snapped: [onStar(720), onStar(540)],
           spot: localStorage.getItem("spot.access"), c3out: localStorage.getItem("c3out"),
           pos: localStorage.getItem("pos.facilitator.magic1") };
});

test("a synthetic layout imported through the hook moves one region and hides another; no token is written",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      found.before = await regions(board);
      assert.equal(found.before.clockbox.off, false, "the clock is hidden before the import");

      const t = Date.now();
      found.result = await h.within(app.evaluate((electron, text) =>
        globalThis.facilitatorTest.importLayoutFromText(text), JSON.stringify(LAYOUT)), 10000, "the import");
      await h.usable(info, "reload", t, 60000);
      const after = await h.waitFor(() => regions(board), r => r.clockbox.off, 10000, 200);
      found.after = after;
      found.line = h.logLines(info).find(l => l.kind === "import");
      assert.equal(found.result.imported, 6);
      assert.equal(found.line.keys, 6);
      assert.equal(after.magic1.left, after.snapped[0] + "px");
      assert.equal(after.magic1.top, after.snapped[1] + "px");
      assert.notEqual(found.before.magic1.left, after.magic1.left, "the region did not move");
      assert.equal(after.clockbox.off, true);
      assert.equal(after.spot, null, "the spotify token was written");
      assert.notEqual(after.c3out, LAYOUT.c3out, "text in progress was written");
      await h.capture(app, path.join(h.evidenceDir("layout"), "after-import.png"));
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "layout");
      removeFixture(info);
    }
  });
