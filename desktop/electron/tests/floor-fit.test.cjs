// steps 4.4, 4.5 (its full-screen part), 5.3 and 5.4 (E7): the floor the engine sets
// and reports; floor and fit at the floor, at the largest window, and whether portrait
// can be reached here (root 5.3 (a) to (d)); full screen entered and left through the
// engine's api (root 5.4). the full-screen case brings the window forward, so this
// file runs in the screen turn
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("floor-fit"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

// index.html:9659, 9666: the mode thresholds, and the hysteresis a fresh page starts from
const WIDE_FLOOR = 0.8, MODE_HYST = 0.04, PORTRAIT_ASPECT = 1.2, PORTRAIT_FLOOR = 0.5;

// fit-probe read until the page has the given content size and two readings in a
// row agree, so the page's own fit after a resize has finished
async function settledFit(board, size, timeoutMs = 10000) {
  let last = null;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const now = await h.probe(board, "fit-probe");
    const sized = !now.error && Math.abs(now.innerWidth - size[0]) <= 1 && Math.abs(now.innerHeight - size[1]) <= 1;
    if (sized && last && JSON.stringify(last) === JSON.stringify(now)) return now;
    last = now;
    if (Date.now() > deadline) throw new Error("the fit did not settle at " + size.join(" x ") + ": " + JSON.stringify(now));
    await h.sleep(200);
  }
}

test("the floor the engine sets, and floor and fit at the floor and at the largest window", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.floorAndFit = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);

    // 4.4: the minimum the engine set, less the frame, is the floor it logged
    const facts = await h.windowFacts(app);
    const floor = h.logLines(info).filter(l => l.kind === "floor").pop();
    const frame = [facts.size[0] - facts.content[0], facts.size[1] - facts.content[1]];
    const minContent = [facts.min[0] - frame[0], facts.min[1] - frame[1]];
    out.floor = { line: floor, workArea: facts.workArea, frame, minimumSize: facts.min, minContent };
    assert.deepEqual(minContent, [floor.floor_w, floor.floor_h], "the minimum content size is not the logged floor");
    assert.equal(floor.work_w, facts.workArea.width);
    assert.equal(floor.work_h, facts.workArea.height);
    assert.equal(floor.floor_w, Math.min(1000, facts.workArea.width - frame[0]));
    assert.equal(floor.floor_h, Math.min(964, facts.workArea.height - frame[1]));

    // (a) a content size below the floor reads back as the floor
    const asked = await h.within(app.evaluate(() => {
      const w = globalThis.facilitatorTest.boardWindow();
      w.setContentSize(400, 300);
      return w.getContentSize();
    }), 5000);
    await h.sleep(300);
    const settled = (await h.windowFacts(app)).content;
    out.a = { asked: [400, 300], readBack: asked, afterSettle: settled };
    assert.deepEqual(asked, [floor.floor_w, floor.floor_h]);
    assert.deepEqual(settled, [floor.floor_w, floor.floor_h]);

    // (b) at the floor, with the right column shown (magic box 2), seeded before the
    // page's scripts run, once, as tests/resp-harness.cjs:139-147 does
    await board.addInitScript(() => {
      try {
        if (location.pathname === "/" && !sessionStorage.getItem("__fx_seeded")) {
          sessionStorage.setItem("__fx_seeded", "1");
          localStorage.setItem("show.facilitator.magic2", "1");
        }
      } catch (e) { /* storage refused */ }
    });
    let t = Date.now();
    await board.reload({ waitUntil: "commit" });
    await h.usable(info, "reload", t, 60000);
    let seededBy = "init script";
    if (await board.evaluate(() => localStorage.getItem("show.facilitator.magic2")) !== "1") {
      seededBy = "evaluate, then reload";
      await board.evaluate(() => localStorage.setItem("show.facilitator.magic2", "1"));
      t = Date.now();
      await board.reload({ waitUntil: "commit" });
      await h.usable(info, "reload", t, 60000);
    }
    const atFloor = await settledFit(board, [floor.floor_w, floor.floor_h]);
    const rightShown = atFloor.all && atFloor.leftMid && atFloor.all.right > atFloor.leftMid.right + 8;
    const wideW = atFloor.all.right * (WIDE_FLOOR - MODE_HYST);
    const want = atFloor.innerWidth < wideW ? "twopane" : "wide";
    out.b = { seededBy, fit: atFloor, rightShown, twopaneBelow: wideW, expected: want };
    assert.ok(rightShown, "the right column is not visible past the left and middle group");
    assert.equal(atFloor.respMode, want);
    await h.capture(app, path.join(h.evidenceDir("floor-fit"), "5.3b-at-floor.png"));

    // (c) the largest window the display allows
    const largest = await h.within(app.evaluate(({ screen }) => {
      const w = globalThis.facilitatorTest.boardWindow();
      const area = screen.getDisplayMatching(w.getBounds()).workArea;
      w.setBounds(area);
      return { area, content: w.getContentSize() };
    }), 5000);
    await h.sleep(300);
    const content = (await h.windowFacts(app)).content;
    const big = await settledFit(board, content);
    out.c = { workArea: largest.area, content, fit: big };
    if (big.respMode === "portrait") {
      out.c.result = "portrait, not applicable";
    } else {
      assert.equal(big.respMode, "wide", "the largest window did not read wide");
      out.c.difference = Math.abs(big.stageScale - big.expectedWideScale);
      assert.ok(out.c.difference <= 0.01, `stageScale ${big.stageScale} against ${big.expectedWideScale}`);
    }
    await h.capture(app, path.join(h.evidenceDir("floor-fit"), "5.3c-largest.png"));

    // (d) portrait needs a window more than 1.26 times as tall as the floor width
    const displays = await h.within(app.evaluate(({ screen }) => screen.getAllDisplays().map(d => d.workArea)), 5000);
    const needs = floor.floor_w * (PORTRAIT_ASPECT + 0.06);
    const tallest = Math.max(...displays.map(a => a.height - frame[1]));
    out.d = { displays, titleBar: frame[1], tallestContent: tallest, portraitNeedsMoreThan: needs,
              narrowPortraitBelow: atFloor.leftMid.right * (PORTRAIT_FLOOR + MODE_HYST) };
    if (tallest > needs) {
      const area = displays.find(a => a.height - frame[1] === tallest);
      await h.within(app.evaluate((electron, a) => {
        globalThis.facilitatorTest.boardWindow().setBounds({ x: a.x, y: a.y, width: 1000, height: a.height });
      }, area), 5000);
      await h.sleep(300);
      const tall = await settledFit(board, (await h.windowFacts(app)).content);
      out.d.result = tall.respMode;
      assert.equal(tall.respMode, "portrait");
    } else {
      out.d.result = "portrait cannot be reached on this display: the tallest window content is " + tallest +
        " points, and portrait needs more than " + needs;
    }
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "floor-fit");
    removeFixture(info);
  }
});

test("(frontmost) full screen through the engine's api refits the page both ways", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.fullScreen = {});
  const shots = h.evidenceDir("floor-fit");
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    await h.within(app.evaluate(({ screen }) => {
      const w = globalThis.facilitatorTest.boardWindow();
      w.setBounds(screen.getDisplayMatching(w.getBounds()).workArea);
    }), 5000);
    await h.sleep(300);
    const windowed = await h.windowFacts(app);
    const before = await settledFit(board, windowed.content);
    out.windowed = { content: windowed.content, fit: before };
    await h.capture(app, path.join(shots, "5.4-windowed.png"));

    out.session = await h.sessionState(app);
    for (const enter of [true, false]) {
      const line = await h.setFullScreen(app, info, enter);
      const facts = await h.windowFacts(app);
      assert.equal(facts.fullScreen, enter);
      const fit = await settledFit(board, facts.content);
      const step = { line, content: facts.content, fit };
      out[enter ? "entered" : "left"] = step;
      assert.ok(Math.abs(fit.innerHeight - facts.content[1]) <= 1, "innerHeight is not the final content height");
      if (fit.respMode === "wide") {
        step.difference = Math.abs(fit.stageScale - fit.expectedWideScale);
        assert.ok(step.difference <= 0.01, `stageScale ${fit.stageScale} against ${fit.expectedWideScale}`);
      } else {
        step.note = "respMode " + fit.respMode + ": the wide formula does not apply";
      }
      await h.capture(app, path.join(shots, enter ? "5.4-full-screen.png" : "5.4-left.png"));
    }
    out.flipped = { entered: out.entered.line.display_mode, left: out.left.line.display_mode,
                    probeInFullScreen: out.entered.fit.displayModeFullscreen };
    // each fit was checked against its own size above; the two sizes differ
    assert.notEqual(out.entered.fit.innerHeight, out.windowed.fit.innerHeight, "full screen did not change the height");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "floor-fit-fullscreen");
    removeFixture(info);
  }
});
