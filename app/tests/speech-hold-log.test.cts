// How each dictation hold ended, written to the board's server log (POST /speech/hold, the
// speechhold line). One fixture server on a free port; the suite never touches port 8877.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { appFolder, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");

let child: ServerCopyChild;
let outer: string;
let fixtureDir: string;
let logs: string;
let origin: string;

async function events() {
  const out = [];
  for (const name of (await readdir(logs)).sort()) {
    for (const line of (await readFile(path.join(logs, name), "utf8")).split("\n")) {
      if (line !== "") out.push(JSON.parse(line));
    }
  }
  return out;
}

// the lines written since the last time this was called
let read = 0;
async function since() {
  const all = await events();
  const fresh = all.slice(read);
  read = all.length;
  return fresh;
}

// a page on this Mac names its own origin
const page = { Origin: "" };
const hold = (query: string, headers: Record<string, string> = page) =>
  fetch(`${origin}/speech/hold?${query}`, { method: "POST", headers });

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-holdlog-"));
  fixtureDir = path.join(outer, "app");
  logs = path.join(outer, "logs");
  await mkdir(fixtureDir);
  const port = await freePortPair();
  origin = `http://127.0.0.1:${port}`;
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "test server port was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require('./fixture-auth.cts').copyBridgeFiles(require('node:path').dirname(path.join(fixtureDir, "server.py")));
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "hold log fixture",
    items: [{ id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" }],
  }));

  child = spawn("python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", chunk => { output += chunk; });
  }
  const deadline = Date.now() + 5000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
    try {
      if ((await fetch(origin + "/state")).ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error(`fixture server did not start:\n${output}`);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  read = (await events()).length;   // the start line and the seed's own events are not reports
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (outer) await rm(outer, { recursive: true, force: true });
});

const GOOD = "device=phone&end=asked&by=release&kind=quiet&err=NotAllowedError&held=900&mic=7200&idle=1&pieces=0";

test("a hold's report writes one plain speechhold line with every field it sent", async () => {
  page.Origin = origin;
  const response = await hold(GOOD);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const written = (await since()).filter(line => line.kind === "speechhold");
  assert.equal(written.length, 1);
  const line = written[0];
  assert.equal(line.level, "info");
  assert.deepEqual([line.device, line.end, line.by, line.reason, line.err, line.held_ms, line.mic_ms, line.idle, line.pieces],
    ["phone", "asked", "release", "quiet", "NotAllowedError", 900, 7200, true, 0]);
});

test("a report with only the required fields leaves the rest out of the line", async () => {
  const response = await hold("device=board&end=sent&held=4000&pieces=12");
  assert.equal(response.status, 200);
  const [line] = (await since()).filter(one => one.kind === "speechhold");
  assert.equal(line.device, "board");
  assert.equal(line.end, "sent");
  assert.equal(line.held_ms, 4000);
  assert.equal(line.pieces, 12);
  assert.equal(line.idle, false);
  for (const name of ["mic_ms", "by", "err"]) assert.ok(!(name in line), name + " is not in it");
});

test("a field outside its words, an extra field or a missing one is a 400 and writes no speechhold line", async () => {
  for (const query of [
    "device=laptop&end=sent&held=1", "device=app&end=lost&held=1", "device=app&end=sent&held=-1",
    "device=app&end=sent&held=1.5", "device=app&end=sent", "device=app&end=sent&held=1&words=hello",
    "device=app&end=sent&held=1&by=Release", "device=app&end=sent&held=1&err=" + "x".repeat(41),
    "device=app&end=sent&held=1&idle=yes", "device=app&end=sent&held=1&mic=abc",
    "device=app&end=sent&held=1&held=2", "device=app&end=sent&held=12345678901",
    "device=app&end=sent&held=1&kind=" + encodeURIComponent("a b"),
  ]) {
    const response = await hold(query);
    assert.equal(response.status, 400, query);
  }
  assert.deepEqual((await since()).filter(line => line.kind === "speechhold"), []);
});

test("only the board's own pages may report: a foreign origin, and a request naming no origin (an agent's) are refused", async () => {
  for (const headers of [{ Origin: "http://evil.example" }, {}] as Record<string, string>[]) {
    assert.equal((await hold(GOOD, headers)).status, 403);
  }
  assert.deepEqual((await since()).filter(line => line.kind === "speechhold"), []);
});

test("a GET is not a report", async () => {
  const response = await fetch(`${origin}/speech/hold?${GOOD}`, { headers: page });
  assert.notEqual(response.status, 200);
  assert.deepEqual((await since()).filter(line => line.kind === "speechhold"), []);
});
