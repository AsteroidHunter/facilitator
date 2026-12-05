// Phase 6: the status view while the board starts, which shows the board's startup globe (for the day-of-use
// sheet), the floor on screen (6.4; the quick note's corner of the first build is
// gone, the board keeps that feature switched off), and real full screen with the
// app's own captures (6.3), which a background run skips: it never enters full screen
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("onscreen"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

async function settledFit(board?, size?, timeoutMs = 10000) {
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

test("the status view shows the startup globe before the board is up", { timeout: 120000 }, async () => {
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
    // the page shows the board's startup globe and none of its words
    const page = h.statusPage(app);
    assert.ok(page, "the status page is not open");
    const shown = await h.within(page.evaluate(() => ({ globe: getComputedStyle(document.getElementById("loading")).display,
                                                         words: getComputedStyle(document.querySelector("main")).display })), 5000, "the status page");
    assert.deepEqual(shown, { globe: "block", words: "none" });
  } finally {
    await h.closeApp(app, info);
    removeFixture(info);
  }
});

test("6.4: at the floor the board shows as 5.3 read it", { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.floorAndCorner = {});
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
      // a window more than 1.26 times as tall as it is wide shows the board's narrow phone view
      if (facts.content[1] > facts.content[0] * 1.26) {
        const phone = await h.waitFor(() => board.evaluate(() =>
          [...document.querySelectorAll("iframe")].some(f => /\/m\?mac=1/.test(f.getAttribute("src") || ""))),
          on => on, 10000).catch(() => false);
        out.phoneView = phone;
        await h.capture(app, path.join(shots, "6.4-at-floor.png"));
        assert.equal(phone, true, "the narrow phone view did not open at the floor");
        return;
      }
      out.fit = await settledFit(board, facts.content);
      // in wide mode the scaled content stays within the frame the page leaves it, as
      // 6.3 reads the foot; the two-pane mode lays the board out otherwise
      out.inside = out.fit.respMode !== "wide" ? "not wide: " + out.fit.respMode
        : out.fit.all.right * out.fit.stageScale + (out.fit.stageTx || 0) <= out.fit.frameLimits.right + 1;
      await h.capture(app, path.join(shots, "6.4-at-floor.png"));
      assert.notEqual(out.inside, false, "the board's content runs past the frame's right edge at the floor");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "onscreen-6.4");
      removeFixture(info);
    }
  });

test("6.3: real full screen, captured right after the call, when it settles, and after leaving",
  { timeout: 180000, skip: h.FULL_SCREEN_SKIP }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.fullScreen = {});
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
