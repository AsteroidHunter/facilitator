// Phase 6, in the screen turn: the status view while it says "Starting the board"
// (for the day-of-use sheet), the floor and the quick note's corner on screen (6.4),
// and real full screen with the app's own captures (6.3)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("onscreen"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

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

test("(screen turn) the status view says Starting the board before the board is up", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    app = await h.launchApp(info);
    const view = await h.statusView(app);
    found.starting = view;
    if (view.state === "starting")
      await h.capture(app, path.join(h.evidenceDir("onscreen"), "starting-the-board.png"), true);
    assert.equal(view.state, "starting");
    assert.equal(view.text, "Starting the board");
  } finally {
    await h.closeApp(app, info);
    removeFixture(info);
  }
});

test("(screen turn) 6.4: at the floor the board shows as 5.3 read it, and the corner brings out the quick note",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out = (found.floorAndCorner = {});
    const shots = h.evidenceDir("onscreen");
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.session = await h.sessionState(app);
      out.asked = await h.within(app.evaluate(() => {
        const w = globalThis.facilitatorTest.boardWindow();
        w.setContentSize(400, 300);
        return w.getContentSize();
      }), 5000);
      await h.sleep(300);
      const facts = await h.windowFacts(app);
      const floor = h.logLines(info).filter(l => l.kind === "floor").pop();
      out.floor = floor;
      out.content = facts.content;
      assert.deepEqual(facts.content, [floor.floor_w, floor.floor_h], "the window went below the floor");
      out.fit = await settledFit(board, facts.content);
      await h.capture(app, path.join(shots, "6.4-at-floor.png"));
      await board.mouse.move(facts.content[0] - 60, facts.content[1] - 60);
      await board.mouse.move(facts.content[0] - 4, facts.content[1] - 4, { steps: 4 });
      out.peekOut = await h.waitFor(() => board.evaluate(() => {
        const p = document.querySelector(".qnpeek");
        return !!p && p.classList.contains("out");
      }), ok => ok, 3000).catch(() => false);
      await h.sleep(400);
      await h.capture(app, path.join(shots, "6.4-corner-peek.png"));
      assert.equal(out.peekOut, true, "the quick note's peek did not come out at the corner");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "onscreen-6.4");
      removeFixture(info);
    }
  });

test("(screen turn) 6.3: real full screen, captured right after the call, when it settles, and after leaving", { timeout: 180000 },
  async () => {
    const info = makeFixture();
    let app;
    const out = (found.fullScreen = {});
    const shots = h.evidenceDir("onscreen");
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.session = await h.sessionState(app);
      await h.within(app.evaluate(({ screen }) => {
        const w = globalThis.facilitatorTest.boardWindow();
        w.setBounds(screen.getDisplayMatching(w.getBounds()).workArea);
      }), 5000);
      await h.sleep(300);
      await h.capture(app, path.join(shots, "6.3-windowed.png"));
      for (const enter of [true, false]) {
        const name = enter ? "enter" : "leave";
        const since = h.logLines(info).length;
        await h.within(app.evaluate((electron, on) => globalThis.facilitatorTest.boardWindow().setFullScreen(on), enter), 5000);
        await h.capture(app, path.join(shots, `6.3-${name}-right-after.png`));
        let line;
        try {
          line = await h.waitForLog(info, l => l.kind === "fullscreen" && l.entered === enter, 15000, since);
        } catch (e) {
          const s = await h.sessionState(app).catch(() => ({}));
          throw new Error(`native full screen did not ${enter ? "start" : "end"} within 15 s; the mac reads ${s.idleState}, idle for ${s.idleSeconds} s`);
        }
        const facts = await h.windowFacts(app);
        const fit = await settledFit(board, facts.content);
        await h.capture(app, path.join(shots, `6.3-${name}-settled.png`));
        out[name] = { line, content: facts.content, fit,
                      difference: fit.respMode === "wide" ? Math.abs(fit.stageScale - fit.expectedWideScale) : null };
        if (fit.respMode === "wide") assert.ok(out[name].difference <= 0.01);
        // no clipped foot: the content's bottom, scaled, stays inside the frame's inner foot
        out[name].footInside = fit.all.bottom * fit.stageScale + fit.stageBar + (fit.stageTy || 0) <= fit.frameLimits.bottom + 1;
        assert.equal(out[name].footInside, true, "the board's foot is clipped");
      }
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "onscreen-6.3");
      removeFixture(info);
    }
  });
