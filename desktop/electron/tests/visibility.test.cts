// steps 4.6 and 5.8 (E7, E12): what the page is told about being seen when the window
// is minimized, restored, hidden and shown, and a composer's text across the app's
// own Close and a reopen. the app is started through the hook as Finder starts it and
// read only through its test channel: the driver, once attached, emulates a focused
// page, which chromium keeps counted as shown whatever the window does, and that is
// why the first build's run of this case read visible throughout. the window is shown
// without activating the app, and the reopen is open -g -a, so nothing takes the focus.
// electron tells a Mac page it is seen from the window's occlusion state, so a shown
// window that another app's window covers reads hidden: in a background run, with
// someone using the Mac, a window off the screen must read hidden, and what a shown
// one reads is recorded, not asserted
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("visibility"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const DRAFT = "A draft kept across Close and reopen";

test("minimized, hidden and closed read hidden; shown ones are recorded; a draft survives Close and reopen",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let launched = null;
    const out: any = (found.states = {});
    try {
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      const seen = () => hooked.probe(info, "visibility-probe");
      out.shown = await seen();
      assert.equal(out.shown.visibilityState, "visible");

      // off the screen must read hidden within 3 s; on it, what the page read is noted
      const change = async (name?, op?, want?) => {
        const facts = await hooked.windowFacts(info, op);
        const got = await h.waitFor(seen, v => v.visibilityState === want, 3000, 25).catch(() => null);
        out[name] = { read: got ? got.visibilityState : "not " + want + " within 3 s",
                      ms: got ? Date.now() - facts.t : null, window: await hooked.windowFacts(info) };
        out[name].window = { visible: out[name].window.visible, minimized: out[name].window.minimized };
        if (want === "hidden") assert.ok(got, `${name} did not read hidden within 3 s`);
      };
      await change("minimized", "minimize", "hidden");
      await change("restored", "restore", "visible");
      await change("hidden", "hide", "hidden");
      await change("shownInactive", "show", "visible");

      // the app's own Close hides the window and keeps the page, and a reopen brings
      // the same page back with the draft still in it
      const typed = await hooked.evaluate(info, `(() => {
        select("0");
        const ta = els["0"].ta;
        ta.value = ${JSON.stringify(DRAFT)};
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        return ta.value;
      })()`);
      assert.equal(typed, DRAFT);
      const closed = await hooked.command(info, { do: "close-window" });
      const hiddenAgain = await h.waitFor(seen, v => v.visibilityState === "hidden", 3000, 25).catch(() => null);
      out.closed = { visibility: hiddenAgain, ms: hiddenAgain ? Date.now() - closed.t : null,
                     window: await hooked.windowFacts(info) };
      assert.ok(hiddenAgain, "Close did not read hidden within 3 s");
      assert.equal(out.closed.window.visible, false);

      const reopened = await hooked.reopen(info);
      const back = await h.waitFor(seen, v => v.visibilityState === "visible", 3000, 25).catch(() => null);
      const line = await h.usable(info, "reopen", reopened.t, 60000);
      out.reopened = { how: "hook reopen (open -g -a)", visibility: back ? "visible" : "not visible within 3 s",
                       usableMs: line.epoch_ms - reopened.t,
                       draft: await hooked.evaluate(info, `els["0"].ta.value`), window: await hooked.windowFacts(info) };
      assert.equal(out.reopened.draft, DRAFT);
      assert.equal(out.reopened.window.visible, true);
      assert.ok(h.logLines(info).some(l => l.kind === "window" && l.event === "reopened"));
      assert.deepEqual(out.reopened.window.focusSeen, { appActive: 0, windowFocus: 0 }, "the app took the focus");
      await hooked.command(info, { do: "capture", path: path.join(h.evidenceDir("visibility"), "reopened.png") });
    } finally {
      out.quit = await hooked.quit(info, launched);
      h.copyEvidence(info, "visibility");
      removeFixture(info);
    }
  });
