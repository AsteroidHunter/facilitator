// step 5.11: the phone side. with the app owning the fixture server, the bridge port
// answers /auth/check with configured and authenticated (bridge_gate.py:121-124), and
// one pid listens on both ports, which `facilitator bridge on` checks
// (facilitator:1398-1402). the real bridge and pushes are the person's day
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("phone"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

test("the bridge port answers /auth/check, and one pid holds both ports", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const got = await fetch(`http://127.0.0.1:${info.port + 1}/auth/check`, { signal: AbortSignal.timeout(5000) });
    const body = await got.json();
    found.authCheck = { status: got.status, body };
    found.listeners = { board: h.listenerPids(info.port), bridge: h.listenerPids(info.port + 1) };
    found.ready = h.logLines(info).find(l => l.kind === "ready");
    assert.ok("configured" in body && "authenticated" in body, JSON.stringify(body));
    assert.equal(found.listeners.board.length, 1);
    assert.deepEqual(found.listeners.bridge, found.listeners.board);
    assert.equal(found.ready.mode, "owned");
    assert.equal(found.ready.pid, found.listeners.board[0]);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "phone");
    removeFixture(info);
  }
});
