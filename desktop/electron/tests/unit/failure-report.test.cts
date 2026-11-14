// the app's own failure reports (ts/failure-report.ts, ts/pure/failure-report.ts) and what
// the setup box reports (setupReport in ts/pure/setup.ts). Every send goes to a stub on this
// Mac, never to PostHog: the tests name it with FACILITATOR_POSTHOG_ENDPOINT as the board's do,
// and the one test of the address rule only reads the address, never sends to it
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const http: typeof import("node:http") = require("node:http");
const { after, before, test }: typeof import("node:test") = require("node:test");
const shape: import("../../ts/pure/failure-report").Api = require("../../src/pure/failure-report");
const { AppReports, macosVersion }: import("../../ts/failure-report").Api = require("../../src/failure-report");
const { setupReport }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
let server: import("node:http").Server, stub = "", status = 200, bodies: ReportPayload[] = [];
let folder = "";
const lines: LogLine[] = [];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", chunk => { raw += chunk; });
    req.on("end", () => {
      bodies.push(JSON.parse(raw));
      res.writeHead(status);
      res.end("{}");
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  stub = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/i/v0/e/`;
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator report "));
});
after(() => {
  server.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

const reports = (env: Record<string, string> = { FACILITATOR_POSTHOG_ENDPOINT: stub }) =>
  new AppReports({ folder, version: "0.4.98", macos: "26.5", log: line => lines.push(line), env, newId: () => "one-off-id" });
const FIELDS = { step: "setup: 2. Python", reason: "uv could not install Python.", error: "timed out", lines: ["a", "", "b"] };

test("the preview is the properties exactly as they go, in the shape's order", async () => {
  bodies = [];
  status = 200;
  const r = reports();
  const shown = r.preview(FIELDS);
  assert.deepEqual(Object.keys(shown), shape.SHAPE.properties);
  assert.deepEqual(shown, { step: "setup: 2. Python", reason: "uv could not install Python.", error: "timed out",
                            lines: "a\nb", facilitator_version: "v0.4.98", macos_version: "26.5" });
  const sent = await r.send(FIELDS, "setup");
  assert.deepEqual(sent, { ok: true, report: shown });
  assert.equal(bodies.length, 1);
  assert.deepEqual(bodies[0], { api_key: shape.TOKEN, event: "something failed", distinct_id: "one-off-id",
                                properties: { $process_person_profile: false, $geoip_disable: true, ...shown } });
});

test("the error is left out when it is the reason again, and the lines when there are none", () => {
  const keys = (fields: ReportFields) => Object.keys(shape.reportProperties(fields, "v0.4.98", "26.5"));
  assert.deepEqual(keys({ step: "s", reason: "Same words.\r\n", error: "Same words.", lines: "a" }),
                   ["step", "reason", "lines", "facilitator_version", "macos_version"]);
  assert.deepEqual(keys({ step: "s", reason: "seen", error: "raw", lines: ["", "  \t"] }),
                   ["step", "reason", "error", "facilitator_version", "macos_version"]);
  assert.deepEqual(keys({ step: "s", reason: "r".repeat(1500), error: "r".repeat(1500) }),
                   ["step", "reason", "facilitator_version", "macos_version"]);
});

test("the install id is the board's when its file holds one, and one for the report alone otherwise", async () => {
  bodies = [];
  status = 200;
  fs.mkdirSync(path.join(folder, "data"), { recursive: true });
  fs.writeFileSync(path.join(folder, "data", "usage-install.json"), JSON.stringify({ install_id: ID }));
  await reports().send(FIELDS, "setup");
  fs.writeFileSync(path.join(folder, "data", "usage-install.json"), JSON.stringify({ install_id: "not-a-uuid" }));
  await reports().send(FIELDS, "setup");
  fs.rmSync(path.join(folder, "data", "usage-install.json"));
  await reports().send(FIELDS, "setup");
  assert.deepEqual(bodies.map(b => b.distinct_id), [ID, "one-off-id", "one-off-id"]);
  assert.equal(fs.existsSync(path.join(folder, "data", "usage-install.json")), false);
});

test("a send that does not get through says why, once, and nothing is tried again", async () => {
  bodies = [];
  status = 400;
  const refused = await reports().send(FIELDS, "start");
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.error, "the report service turned it down (status 400)");
  status = 503;
  const busy = await reports().send(FIELDS, "start");
  assert.equal(!busy.ok && busy.error, "the report service could not be reached (503)");
  assert.equal(bodies.length, 2);
  const nowhere = await reports({ FACILITATOR_POSTHOG_ENDPOINT: "http://127.0.0.1:9/" }).send(FIELDS, "start");
  assert.match(!nowhere.ok ? nowhere.error : "", /^the report service could not be reached \(\w+\)$/);
  // the log says the place and the outcome, never a word of the report
  const said = JSON.stringify(lines);
  for (const words of ["Python", "timed out"]) assert.ok(!said.includes(words), words);
  assert.ok(lines.some(line => line.kind === "report" && line.place === "start" && line.outcome === "refused"));
});

test("only an http address on this Mac with a port stands in for PostHog", () => {
  for (const ours of ["http://127.0.0.1:8123/e/", "http://localhost:9000/"])
    assert.equal(shape.reportEndpoint({ FACILITATOR_POSTHOG_ENDPOINT: ours }), ours);
  for (const other of [undefined, "", "https://127.0.0.1:8123/", "http://127.0.0.1/", "http://example.com:80/", "not a url"])
    assert.equal(shape.reportEndpoint({ FACILITATOR_POSTHOG_ENDPOINT: other }), shape.POSTHOG_ENDPOINT);
});

test("the Mac's version reads as the board reads it", () => {
  assert.equal(macosVersion("26.5.0"), "26.5");
  assert.equal(macosVersion("26.5.1"), "26.5.1");
  assert.equal(macosVersion("15.0.0"), "15.0");
  assert.equal(macosVersion(""), "");
});

const RUN = "\x1b[1m1. Claude Code or Codex\x1b[0m\n───────────────────────\n\nDo you use Claude Code? (y / n) y\n" +
  "\x1b[1m2. Python\x1b[0m\n─────────\n\nSetup installs what Facilitator needs.\nprogress 10%\rprogress 90%\r\n" +
  "⚠ uv could not install Python.\n  Last lines from uv:\n    error: timed out\n  See the output above, then try again.\n";

test("a run that stopped with Try again reports its step, its stop line, what was under it and its last lines", () => {
  const got = setupReport(RUN, 1);
  assert.ok(got);
  assert.equal(got.step, "setup: 2. Python");
  assert.equal(got.reason, "uv could not install Python.");
  assert.equal(got.error, "  Last lines from uv:\n    error: timed out\n  See the output above, then try again.");
  assert.ok(Array.isArray(got.lines) && got.lines.includes("progress 90%") && !got.lines.includes("progress 10%"));
  // a run with no stop line of its own: the last line it showed, and its exit status
  const bare = setupReport("1. Finding your board\n──────\nCopying\n", 1)!;
  assert.deepEqual([bare.step, bare.reason, bare.error], ["setup: 1. Finding your board", "Copying", "The setup ended with exit status 1."]);
});

test("nothing is reported for a run that ended well, asked to Check again, or that the person cancelled", () => {
  assert.equal(setupReport(RUN, 0), null);
  assert.equal(setupReport(RUN, 3), null);
  assert.equal(setupReport(RUN, 130), null);
  assert.equal(setupReport(RUN, 0, 2), null);
  assert.notEqual(setupReport(RUN, 1, 0), null);
});

// the one shape: the board's app/failure-report.json is the definition, and the app's copy
// of its values and what the app builds from it must be the board's, field for field
const BOARD_APP = path.resolve(__dirname, "..", "..", "..", "..", "app");

test("the app's shape is the board's failure-report.json", () => {
  assert.deepEqual(shape.SHAPE, JSON.parse(fs.readFileSync(path.join(BOARD_APP, "failure-report.json"), "utf8")));
});

test("the app builds every report exactly as the board does", () => {
  const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
  const cases: ReportFields[] = [
    FIELDS,
    { step: "s".repeat(500), reason: "\x1b[31mred\x1b[0m\r\nnext\x00\x07", error: "\ttab\tin line", lines: "x\r\ny  \n\n\tz" },
    { step: "  é🙂 ".repeat(40), reason: "🙂".repeat(1200), error: " \n ", lines: Array.from({ length: 90 }, (_, n) => `line ${n} ` + "é".repeat(n * 3)) },
    { step: "osc \x1b]8;;https://x.example\x07link\x1b]8;;\x07 end", lines: ["🙂".repeat(5000)] },
    { step: 5, reason: null, error: ["a"], lines: { a: 1 } },
    {},
    // the error that is the reason again, once cleaned or before the cuts, and lines that clean to nothing
    { step: "s", reason: "Same words.\r\n", error: "Same words.", lines: "a" },
    { step: "s", reason: "r".repeat(1500), error: "r".repeat(1500) },
    { step: "s", reason: "seen", error: "raw", lines: ["", "  \t"] },
  ];
  const script = [
    "import json, sys",
    `sys.path.insert(0, ${JSON.stringify(BOARD_APP)})`,
    "import usage_counts as uc",
    "shape = uc.report_shape()",
    "cases = json.loads(sys.stdin.read())",
    "print(json.dumps([uc.report_properties(c, 'v0.4.98', '26.5', shape) for c in cases]))",
  ].join("\n");
  const ran = spawnSync(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", script],
                        { input: JSON.stringify(cases), encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(ran.status, 0, ran.stderr);
  const board: ReportProperties[] = JSON.parse(ran.stdout);
  cases.forEach((one, n) => {
    const mine = shape.reportProperties(one, "v0.4.98", "26.5");
    assert.deepEqual(mine, board[n], `case ${n}`);
    assert.deepEqual(Object.keys(mine), Object.keys(board[n]), `order of case ${n}`);
  });
});
