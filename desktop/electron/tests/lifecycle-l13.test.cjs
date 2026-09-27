// step 5.1's L13 (root S7, hidden all day): with the app owning the server, /state
// (20 requests) and a /wait round trip timed with the window shown, then again after
// the window has been closed for 10 minutes. the closed-window medians must stay
// within twice the shown ones, or the case reads "throttled" (E7's remedy, then a
// rerun). about 12 minutes: run with --detach --out
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle-l13"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const CLOSED_FOR_MS = 10 * 60 * 1000;
const STATE_REQUESTS = 20;
const WAIT_ROUNDS = 5;

const median = xs => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function timeState(info) {
  const samples = [];
  for (let i = 0; i < STATE_REQUESTS; i++) {
    const t = performance.now();
    const got = await fetch(info.origin + "/state", { signal: AbortSignal.timeout(10000) });
    await got.arrayBuffer();
    samples.push(performance.now() - t);
  }
  return samples;
}

// a disposable agent client: its /wait is answered by a message sent to the card,
// timed from the send to the claim's arrival; then it acks and replies (RUNBOOK.md:7-28)
async function timeWait(info, box, label) {
  const samples = [];
  for (let i = 0; i < WAIT_ROUNDS; i++) {
    const waiting = fetch(info.origin + "/wait?owner=facilitator&timeout=20&agent=l13",
                          { signal: AbortSignal.timeout(30000) }).then(r => r.json());
    await h.sleep(300);
    const t = performance.now();
    await h.api(info, "POST", "/send?box=" + encodeURIComponent(box), `${label} round ${i + 1}`);
    const claim = await waiting;
    samples.push(performance.now() - t);
    assert.equal(claim.box, box, "the wait answered with another card");
    await h.api(info, "POST", "/ack?owner=facilitator&token=" + encodeURIComponent(claim.ack));
    await h.api(info, "GET", "/fresh?owner=facilitator");
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(box), `Answer to ${label} round ${i + 1}.`);
  }
  return samples;
}

test("L13: the server answers as fast with the window closed for 10 minutes as with it shown", { timeout: 20 * 60 * 1000 },
  async () => {
    const info = makeFixture();
    let app;
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const made = await h.api(info, "POST", "/create?owner=facilitator", "Hidden all day card");
      await timeState(info);   // warm
      found.session = await h.sessionState(app);
      const shown = { state: await timeState(info), wait: await timeWait(info, made.id, "shown") };
      await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().close()), 5000);
      found.closedAt = new Date().toISOString();
      await h.sleep(CLOSED_FOR_MS);
      found.sessionAfter = await h.sessionState(app);
      const closed = { state: await timeState(info), wait: await timeWait(info, made.id, "closed") };
      found.shown = { samples: shown, medians: { state: median(shown.state), wait: median(shown.wait) } };
      found.closed = { samples: closed, medians: { state: median(closed.state), wait: median(closed.wait) } };
      found.ratio = { state: found.closed.medians.state / found.shown.medians.state,
                      wait: found.closed.medians.wait / found.shown.medians.wait };
      found.verdict = found.ratio.state <= 2 && found.ratio.wait <= 2 ? "within twice" : "throttled";
      found.window = await h.windowFacts(app);
      assert.equal(found.window.visible, false, "the window was not closed");
      assert.equal(found.verdict, "within twice", JSON.stringify(found.ratio));
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-l13");
      removeFixture(info);
    }
  });
