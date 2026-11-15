// step 5.1's L9 and L10, and 4.10's L10 (E7, E12): closing the window and opening the
// app again, and a second launch of the executable in the same environment. the
// reopen is the hook's open -g -a, the event a Dock click sends without making the
// app the active one, and the test run's window shows without activating it, so
// neither case takes the Mac's focus; each checks the app never became active
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle-front"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const guardPids = info => {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (got.stdout || "").split("\n").map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .filter(m => m[2].includes("board_guard.py") && m[2].includes("--checkout " + info.board + " ")).map(m => Number(m[1]));
};

async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  const board = await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  return { app, board };
}

test("L9: the window closed and the app opened again; the server untouched", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.L9 = {});
  try {
    app = (await launch(info)).app;
    const server = h.listenerPids(info.port);
    await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().close()), 5000);
    await h.waitFor(() => h.windowFacts(app), f => !f.visible, 3000, 50);
    const again = await h.reopenWindow(info);
    const facts = await h.waitFor(() => h.windowFacts(app), f => f.visible, 5000, 50);
    const line = await h.usable(info, "reopen", again.t, 60000);
    Object.assign(out, { how: h.DEV ? "second launch" : "hook reopen (open -g -a)", server, after: h.listenerPids(info.port),
                         visible: facts.visible, usableMs: line.epoch_ms - again.t, focus: await h.focusSeen(app) });
    assert.equal(facts.visible, true);
    assert.deepEqual(out.after, server, "the server changed");
    assert.deepEqual(out.focus, { appActive: 0, windowFocus: 0 }, "the app took the focus");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "lifecycle-L9");
    removeFixture(info);
  }
});

test("L10: a second launch hands over to the first window and exits within 2 s", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.L10 = {});
    try {
      app = (await launch(info)).app;
      const since = h.logLines(info).length;
      const second = await h.secondLaunch(info, 5000);
      const line = await h.waitForLog(info, l => l.kind === "window" && l.event === "second-instance", 5000, since);
      const facts = await h.windowFacts(app);
      Object.assign(out, { second, line, visible: facts.visible, guards: guardPids(info),
                           secondAlive: h.alive(second.pid), focus: await h.focusSeen(app) });
      assert.equal(second.status, 0);
      assert.ok(second.exitedMs !== null && second.exitedMs <= 2000, `the second process lasted ${second.exitedMs} ms`);
      assert.equal(out.secondAlive, false);
      assert.equal(facts.visible, true);
      assert.equal(out.guards.length, 1, "not exactly one guard");
      assert.deepEqual(out.focus, { appActive: 0, windowFocus: 0 }, "the app took the focus");
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-L10");
      removeFixture(info);
    }
  });
