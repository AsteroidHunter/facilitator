// The live line's report (linereport) as the board takes it. A phone page from
// before the phone held the line itself had a line probe that, in developer
// mode, sent one every 5 minutes on screen and once when the app was put away:
// how many lines came, how many were the board's 15 second repeats, the
// longest silence between two lines, each one over 20 s, and each open and
// loss with why. The phone sends none now, but such a page can still be open
// on a phone after an update, so the board still takes its reports: the two
// below are what that page sent (a stretch on screen with a dead line in it,
// then the app put away), and they go through the server's own validator into
// the dated client log while an older schema or any other field is refused.
// No browser, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { copyFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { promisify }: typeof import("node:util") = require("node:util");

const ROOT = path.resolve(__dirname, "..");
const BATCHES = [
  { page: "phone", client: "phone", window: "d156c8ebfb64ee73", reports: [{
    kind: "linereport", v: 7, build: "phone-diag-test-7", n: 1, unsent: 0, reason: "period",
    start: 1800000000000, ms: 300000, net: "unknown", lines: 19, beats: 16, gapMax: 40030,
    gaps: [{ at: 180030, ms: 40030 }],
    stream: [{ at: 30, event: "stream-open", ms: 30, online: true },
      { at: 180000, event: "stream-lost", ms: 40000, online: true, why: "dead" },
      { at: 180030, event: "stream-open", ms: 30, online: true }],
    omitted: 0 }] },
  { page: "phone", client: "phone", window: "d156c8ebfb64ee73", reports: [{
    kind: "linereport", v: 7, build: "phone-diag-test-7", n: 2, unsent: 0, reason: "hidden",
    start: 1800000300000, ms: 10000, net: "unknown", lines: 1, beats: 1, gapMax: 15000, gaps: [],
    stream: [{ at: 10000, event: "stream-lost", ms: 9970, online: true, why: "hidden" }],
    omitted: 0 }] },
];

test("the server writes an old page's line report to the dated client log and refuses an older schema or any other field", async () => {
  const { appFolder, copyBridgeFiles }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
  const dir = appFolder("facilitator-line-reports-");
  try {
    await copyFile(path.join(ROOT, "server.py"), path.join(dir, "server.py"));
    copyBridgeFiles(dir);
    await writeFile(path.join(dir, "batches.json"), JSON.stringify(BATCHES));
    const { stdout } = await promisify(execFile)(process.env.FACILITATOR_TEST_PYTHON || "python3", ["-c", `
import copy, json
from pathlib import Path
import server as s
batches = json.loads(Path("batches.json").read_text())
post = lambda b: s._post_clientlog(s.Query(), json.dumps(b).encode())
for batch in batches:
    assert post(batch) == (200, {"ok": True, "written": 1, "dropped": 0}), batch
lines = [json.loads(line) for p in sorted(s.LOG_DIR.glob("client-*.jsonl")) for line in p.read_text().splitlines()]
assert len(lines) == 2, lines
for line, batch in zip(lines, batches):
    r = batch["reports"][0]
    assert line["kind"] == "linereport" and line["level"] == "info" and "box" not in line
    assert line["page"] == "phone" and line["client"] == "phone" and line["window"] == batch["window"]
    assert {k: v for k, v in line.items() if k not in ("ts", "level", "kind", "page", "client", "window")} == \\
        {k: v for k, v in r.items() if k != "kind"}, line
r = batches[0]["reports"][0]
assert r["gaps"] and r["stream"], r
def changed(fn):
    bad = copy.deepcopy(r); fn(bad); return bad
refused = [
    # only schema 7 names the line
    changed(lambda b: b.update(v=6)), changed(lambda b: b.update(v=5)), changed(lambda b: b.update(v=1)),
    changed(lambda b: b.update(v="7")), changed(lambda b: b.update(v=7.0)),
    # no field more and none fewer
    changed(lambda b: b.update(box="m12")), changed(lambda b: b.update(message="anything")),
    changed(lambda b: b.pop("net")), changed(lambda b: b.pop("omitted")),
    changed(lambda b: b["gaps"][0].update(why="dead")),
    changed(lambda b: b["stream"][0].update(rev=1)),
    changed(lambda b: b["stream"][0].update(why="error")),         # an open has no why
    changed(lambda b: b["stream"][1].pop("why")),                  # a loss has one
    # fixed words, bounded numbers, in order of time within the stretch
    changed(lambda b: b.update(reason="manual")), changed(lambda b: b.update(net="home wifi")),
    changed(lambda b: b["stream"][1].update(why="private words")),
    changed(lambda b: b["stream"][0].update(event="beat")),
    changed(lambda b: b["stream"][0].update(online="yes")),
    changed(lambda b: b["stream"][-1].update(at=b["ms"] + 1)),
    changed(lambda b: b["stream"].reverse()),
    changed(lambda b: b["gaps"][0].update(ms=20000)),              # a listed gap is over 20 s
    changed(lambda b: b["gaps"][0].update(ms=b["gapMax"] + 1)),
    changed(lambda b: b.update(beats=b["lines"] + 1)),
    changed(lambda b: b.update(n=0)), changed(lambda b: b.update(unsent=-1)),
    changed(lambda b: b.update(ms=86400001)), changed(lambda b: b.update(lines=True)),
    changed(lambda b: b.update(build="Phone Build")),
    changed(lambda b: b.update(stream=[b["stream"][0]] * 17)),     # at most 16
]
for bad in refused:
    assert not s._line_report_valid("phone", bad), bad
    assert post({**batches[0], "reports": [bad]}) == (400, {"error": "bad line report"}), bad
assert not s._line_report_valid("board", r)
assert post({**batches[0], "page": "board"}) == (400, {"error": "bad line report"})
# a refused batch stores nothing, not even its good reports
assert post({**batches[0], "reports": [r, refused[0]]})[0] == 400
lines = [line for p in s.LOG_DIR.glob("client-*.jsonl") for line in p.read_text().splitlines()]
assert len(lines) == 2
print("line reports written; older schemas and stray fields refused")
`], { cwd: dir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(dir, "logs") } });
    assert.match(stdout, /refused/);
  } finally { await rm(path.dirname(dir), { recursive: true, force: true }); }
});

test("the phone page sends no line report and holds no line probe", () => {
  const fs: typeof import("node:fs") = require("node:fs");
  const phone = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
  const reporter = fs.readFileSync(path.join(ROOT, "card-report.js"), "utf8");
  assert.ok(!phone.includes("lineProbe") && !phone.includes("lineReport"), "m.html still holds the line probe");
  assert.ok(!reporter.includes("linereport") && !reporter.includes("lineReport"), "card-report.js still makes line reports");
});
