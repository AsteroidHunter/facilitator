// step 5.10: page errors and the app log. the fixtures' client logs over 5.1 to 5.9
// (copied into the evidence folder by each test) are the like-for-like list for J5;
// the errors the driver saw (pageerror and error-level console lines, kept in each
// test's results) are listed apart (stage 4, E-N1). the log check sends a card with a
// unique marker through the board and finds neither the marker nor any file path in
// the app log. run last in Phase 5, after the files it reads
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("errors-log"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

// the test build's runs of 5.1 to 5.9 (a development run's folder ends in -dev)
const RUNS = path.join(h.EVIDENCE, "runs");
const PHASE5 = /^(lifecycle|roundtrip|floor-fit|keys|routing|uploads|visibility|tour|phone|electron-only|zoom|startup|today|clipboard|onscreen|4\.)/;

function jsonl(file?) {
  const out: any[] = [];
  for (const raw of fs.readFileSync(file, "utf8").split("\n"))
    if (raw.trim()) { try { out.push(JSON.parse(raw)); } catch (e) { /* half a line */ } }
  return out;
}

test("the client logs and the driver's errors of 5.1 to 5.9, listed apart", () => {
  const client: any[] = [];
  const driver: any[] = [];
  for (const run of fs.readdirSync(RUNS).sort()) {
    const dir = path.join(RUNS, run);
    if (!fs.statSync(dir).isDirectory() || run.endsWith("-dev") || !PHASE5.test(run)) continue;
    for (const name of fs.readdirSync(dir).filter(n => /^client-\d{8}\.jsonl$/.test(n)))
      for (const line of jsonl(path.join(dir, name)))
        client.push({ run, kind: line.kind, level: line.level, page: line.page, message: line.message,
                      route: line.route || null, count: line.count || 1 });
    const results = path.join(dir, "results.json");
    if (fs.existsSync(results)) {
      const walk = (value?, where?) => {
        if (!value || typeof value !== "object") return;
        if (Array.isArray(value.problems)) for (const p of value.problems) driver.push({ run, where, problem: p });
        for (const [k, v] of Object.entries(value)) if (k !== "problems") walk(v, where ? where + "." + k : k);
      };
      walk(JSON.parse(fs.readFileSync(results, "utf8")), "");
    }
  }
  found.clientLog = client;
  found.driverErrors = driver;
  found.clientSummary = Object.values(client.reduce((acc, c) => {
    const key = c.kind + " | " + c.message + (c.route ? " | " + c.route : "");
    acc[key] = acc[key] || { kind: c.kind, message: c.message, route: c.route, count: 0, runs: [] };
    acc[key].count += c.count;
    if (!acc[key].runs.includes(c.run)) acc[key].runs.push(c.run);
    return acc;
  }, {}));
});

test("the app log holds no message text and no file path", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const marker = "unique-marker-" + crypto.randomBytes(6).toString("hex");
  const out: any = (found.logCheck = { marker });
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const made = await h.api(info, "POST", "/create?project=facilitator", "Card titled " + marker);
    await h.waitFor(() => board.evaluate(id => typeof els !== "undefined" && !!els[id], made.id), ok => ok, 15000);
    await board.evaluate(id => select(id), made.id);
    await board.evaluate(([id, text]) => {
      els[id].ta.value = text;
      els[id].ta.dispatchEvent(new Event("input", { bubbles: true }));
    }, [made.id, "A message carrying " + marker]);
    await h.waitFor(() => board.evaluate(id => els[id].send.classList.contains("show"), made.id), ok => ok, 5000);
    const sent = board.waitForResponse(r => new URL(r.url()).pathname === "/send", { timeout: 10000 });
    await board.locator("#box-" + made.id + " .sendbtn").click();
    out.sendStatus = (await sent).status();
    const t = Date.now();
    await board.reload({ waitUntil: "commit" });
    await h.usable(info, "reload", t, 60000);
  } finally {
    await h.closeApp(app, info);
    const dir = h.copyEvidence(info, "errors-log");
    const name = fs.readdirSync(dir).find(n => /^desktop-electron-\d{8}\.log$/.test(n));
    const text = fs.readFileSync(path.join(dir, name), "utf8");
    out.lines = text.split("\n").filter(Boolean).length;
    out.found = Object.fromEntries([marker, "/Users/", "/private/", "/var/folders/", path.basename(info.fixture)]
      .map(needle => [needle, text.includes(needle)]));
    removeFixture(info);
  }
  assert.equal(out.sendStatus, 200);
  assert.deepEqual(Object.values(out.found).filter(Boolean), [], JSON.stringify(out.found));
});
