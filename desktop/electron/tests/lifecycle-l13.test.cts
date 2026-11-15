// step 5.1's L13 (root S7, hidden all day): with the app owning the server, /state
// (20 requests), the phone port's /auth/check (20 requests) and a /wait round trip
// timed with the window shown, then again after the window has been closed for 60
// minutes; the server the app started shares the app's App Nap. the closed-window
// medians must stay within twice the shown ones, or the case reads "throttled" (E7's
// remedy, then a rerun). about 62 minutes: run with --detach --out
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: { ratio?: Record<string, number>; [key: string]: any } = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle-l13"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const CLOSED_FOR_MS = 60 * 60 * 1000;
const STATE_REQUESTS = 20;
const AUTH_REQUESTS = 20;
const WAIT_ROUNDS = 5;

const median = xs => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

async function timeState(info?) {
  const samples: any[] = [];
  for (let i = 0; i < STATE_REQUESTS; i++) {
    const t = performance.now();
    const got = await fetch(info.origin + "/state", { headers: h.keyHeaders(info), signal: AbortSignal.timeout(10000) });
    await got.arrayBuffer();
    samples.push(performance.now() - t);
  }
  return samples;
}

// the phone port's sign-in check, which the phone page asks first
async function timeAuth(info?) {
  const samples: any[] = [];
  for (let i = 0; i < AUTH_REQUESTS; i++) {
    const t = performance.now();
    const got = await fetch(`http://127.0.0.1:${info.port + 1}/auth/check`, { signal: AbortSignal.timeout(10000) });
    await got.arrayBuffer();
    assert.equal(got.status, 200);
    samples.push(performance.now() - t);
  }
  return samples;
}

// a disposable agent client: its /wait is answered by a message sent to the card,
// timed from the send to the claim's arrival; then it acks and replies (RUNBOOK.md:7-28)
async function timeWait(info?, box?, label?) {
  const samples: any[] = [];
  for (let i = 0; i < WAIT_ROUNDS; i++) {
    const waiting = fetch(info.origin + "/wait?project=facilitator&timeout=20&agent=l13",
                          { headers: h.keyHeaders(info), signal: AbortSignal.timeout(30000) }).then(r => r.json());
    await h.sleep(300);
    const t = performance.now();
    await h.api(info, "POST", "/send?box=" + encodeURIComponent(box), `${label} round ${i + 1}`);
    const claim = await waiting;
    samples.push(performance.now() - t);
    assert.equal(claim.box, box, "the wait answered with another card");
    await h.api(info, "POST", "/ack?project=facilitator&token=" + encodeURIComponent(claim.ack));
    await h.api(info, "GET", "/fresh?project=facilitator");
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(box), `Answer to ${label} round ${i + 1}.`);
  }
  return samples;
}

test("L13: the server answers as fast with the window closed for 60 minutes as with it shown", { timeout: 75 * 60 * 1000 },
  async () => {
    const info = makeFixture();
    let app;
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      const made = await h.api(info, "POST", "/create?project=facilitator", "Hidden all day card");
      await timeState(info);   // warm
      await timeAuth(info);
      found.session = await h.sessionState(app);
      const shown = { state: await timeState(info), auth: await timeAuth(info), wait: await timeWait(info, made.id, "shown") };
      await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().close()), 5000);
      found.closedAt = new Date().toISOString();
      await h.sleep(CLOSED_FOR_MS);
      found.sessionAfter = await h.sessionState(app);
      const closed = { state: await timeState(info), auth: await timeAuth(info), wait: await timeWait(info, made.id, "closed") };
      const medians = s => ({ state: median(s.state), auth: median(s.auth), wait: median(s.wait) });
      found.shown = { samples: shown, medians: medians(shown) };
      found.closed = { samples: closed, medians: medians(closed) };
      found.ratio = { state: found.closed.medians.state / found.shown.medians.state,
                      auth: found.closed.medians.auth / found.shown.medians.auth,
                      wait: found.closed.medians.wait / found.shown.medians.wait };
      found.verdict = Object.values(found.ratio).every(r => r <= 2) ? "within twice" : "throttled";
      found.window = await h.windowFacts(app);
      assert.equal(found.window.visible, false, "the window was not closed");
      assert.equal(found.verdict, "within twice", JSON.stringify(found.ratio));
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-l13");
      removeFixture(info);
    }
  });
