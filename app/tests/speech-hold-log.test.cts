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
const D: DictationApi = require(path.join(ROOT, "dictation.js"));
// the fixture's cap on speechhold lines, and the window it counts them over
const CAP = 3;
const WINDOW_MS = 1000;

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
  let patched = source;
  // the port, and the cap's minute and lines made small, so its test waits a second, not a minute
  for (const [from, to] of [["PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])"],
    ["HOLD_PER_MINUTE = 60", "HOLD_PER_MINUTE = " + CAP], ["CLIENT_WINDOW = 60.0", "CLIENT_WINDOW = " + WINDOW_MS / 1000]] as [string, string][]) {
    assert.ok(patched.includes(from), "test server's " + from + " was not patched");
    patched = patched.replace(from, to);
  }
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
  for (const name of ["mic_ms", "by", "err", "dropped"]) assert.ok(!(name in line), name + " is not in it");
});

test("past the cap in its minute a report writes no line and is counted on the next line written", async () => {
  const wait = () => new Promise(resolve => setTimeout(resolve, WINDOW_MS + 200));
  await wait();   // a minute of its own
  for (let i = 0; i < CAP + 2; i++) assert.equal((await hold(GOOD)).status, 200, "a report past the cap is answered as any");
  assert.equal((await since()).filter(line => line.kind === "speechhold").length, CAP);
  await wait();
  assert.equal((await hold(GOOD)).status, 200);
  const written = (await since()).filter(line => line.kind === "speechhold");
  assert.equal(written.length, 1);
  assert.equal(written[0].dropped, 2, "the two past the cap");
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

// every field a hold report may carry past today's, as the page writes it (holdReportUrl) and as the line
// names it: the times end in _ms, the rest are named as sent
const NEW_FIELDS: [string, string | number, string][] = [
  ["since", 700, "since_ms"], ["shown", 61000, "shown_ms"], ["ctx", "suspended", "ctx"], ["ctx_end", "running", "ctx_end"],
  ["ctx_int", 2, "ctx_int"], ["clock", 1500, "clock_ms"], ["rate", 48000, "rate"], ["mic_rate", 44100, "mic_rate"],
  ["wakes", 3, "wakes"], ["woke", 1, "woke"], ["resumes", 3, "resumes"], ["resumed", 2, "resumed"],
  ["frames", 14, "frames"], ["first", 450, "first_ms"], ["gap", 620, "gap_ms"], ["loud", 57, "loud"], ["still", 1, "still"],
  ["calls", 750, "calls"], ["bare", 0, "bare"], ["perr", 0, "perr"], ["track", "live", "track"], ["track_end", "muted", "track_end"],
  ["mutes", 1, "mutes"], ["sess_type", "play-and-record", "sess_type"], ["sess", "active", "sess"], ["sess_end", "interrupted", "sess_end"],
  ["sess_int", 1, "sess_int"], ["enc_in", 14, "enc_in"], ["enc_out", 70, "enc_out"], ["phrases", 2, "phrases"],
];
// a minute of its own, so the lines a test writes are not counted against the cap with the ones before it
const aMinuteOfItsOwn = () => new Promise(resolve => setTimeout(resolve, WINDOW_MS + 200));

test("a report with every new field writes each on the line under its log name", async () => {
  await aMinuteOfItsOwn();
  page.Origin = origin;
  const response = await hold(GOOD + NEW_FIELDS.map(([name, value]) => `&${name}=${value}`).join(""));
  assert.equal(response.status, 200);
  const written = (await since()).filter(line => line.kind === "speechhold");
  assert.equal(written.length, 1);
  const line = written[0];
  for (const [, value, log] of NEW_FIELDS) assert.equal(line[log], value, log);
  // today's fields stay as they were, and the new ones follow them in the page's order
  assert.deepEqual([line.device, line.end, line.held_ms, line.mic_ms, line.pieces], ["phone", "asked", 900, 7200, 0]);
  const names = Object.keys(line);
  assert.deepEqual(names.slice(names.indexOf("pieces") + 1), NEW_FIELDS.map(([, , log]) => log));
  // none of them is under its query name where the line names it differently
  for (const name of ["since", "shown", "clock", "first", "gap"]) assert.ok(!(name in line), name + " is logged as " + name + "_ms");
  // a zero is a value: a count of nothing is written
  assert.equal(line.bare, 0);
  assert.equal(line.perr, 0);
});

test("a new field outside its words or numbers is a 400 and writes nothing", async () => {
  for (const extra of [
    "ctx=Running", "ctx=running%20now", "ctx_end=" + "x".repeat(17), "track=" + "x".repeat(17), "track_end=live1", "sess=ACTIVE",
    "sess_type=play%20and%20record", "sess_end=a_b", "sess_type=" + encodeURIComponent("Built-in Microphone"),
    "loud=abc", "since=-1", "shown=1.5", "clock=1e3", "frames=1234567890", "rate=48000hz", "enc_in=%20", "phrases=two",
    "ctx=running&ctx=suspended", "frames=1&frames=2",
    "label=Built-in", "deviceId=abc", "words=hello", "hidden=1",
  ]) {
    const response = await hold(GOOD + "&" + extra);
    assert.equal(response.status, 400, extra);
  }
  assert.deepEqual((await since()).filter(line => line.kind === "speechhold"), []);
});

test("today's report, with none of the new fields, still writes its line as before", async () => {
  await aMinuteOfItsOwn();
  const response = await hold(GOOD);
  assert.equal(response.status, 200);
  const [line] = (await since()).filter(one => one.kind === "speechhold");
  for (const name of NEW_FIELDS.map(([, , log]) => log)) assert.ok(!(name in line), name + " is not in a line that was sent without it");
  assert.deepEqual([line.device, line.end, line.by, line.reason, line.err, line.held_ms, line.mic_ms, line.idle, line.pieces],
    ["phone", "asked", "release", "quiet", "NotAllowedError", 900, 7200, true, 0]);
  assert.deepEqual(Object.keys(line), ["ts", "level", "kind", "device", "end", "held_ms", "mic_ms", "by", "reason", "err", "idle", "pieces"],
    "the line's fields and their order, as before");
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

// dictation.js no longer asks for the microphone as the page loads, but a page opened before that change still
// does, until it reloads: its report (by ahead) is not a hold, the same request, and says in its end and its
// reason what came of it. The board still takes it, so those pages are not refused
test("a page from before the ask at load was taken away still gets its speechhold line: end allowed or skipped, by ahead, with what the browser said as its reason", async () => {
  await new Promise(resolve => setTimeout(resolve, WINDOW_MS + 200));   // a minute of its own
  await since();
  const ask = (over: Partial<DictationHoldReport>) =>
    D.holdReportUrl({ device: "phone", end: "allowed", by: "ahead", kind: "prompt", err: "", held: 0, mic: -1, idle: false, pieces: 0, ...over });
  const posted = [
    ask({ held: 2400, mic: 2400 }),
    ask({ device: "app", end: "skipped", kind: "granted" }),
    ask({ device: "board", end: "denied", err: "NotAllowedError", held: 900 }),
  ];
  for (const url of posted) {
    const response = await fetch(`${origin}${url}`, { method: "POST", headers: page });
    assert.equal(response.status, 200, url);
  }
  const lines = (await since()).filter(line => line.kind === "speechhold");
  assert.equal(lines.length, 3);
  const [allowed, skipped, denied] = lines;
  assert.deepEqual([allowed.device, allowed.end, allowed.by, allowed.reason, allowed.held_ms, allowed.mic_ms, allowed.idle, allowed.pieces],
    ["phone", "allowed", "ahead", "prompt", 2400, 2400, false, 0]);
  assert.ok(!("err" in allowed));
  assert.deepEqual([skipped.device, skipped.end, skipped.by, skipped.reason, skipped.held_ms], ["app", "skipped", "ahead", "granted", 0]);
  assert.ok(!("mic_ms" in skipped), "a skipped ask has no microphone time");
  assert.deepEqual([denied.device, denied.end, denied.by, denied.reason, denied.err, denied.held_ms], ["board", "denied", "ahead", "prompt", "NotAllowedError", 900]);
  // the words the route takes are still closed: an end it has no word for is refused
  assert.equal((await hold("device=phone&end=maybe&by=ahead&kind=prompt&held=1")).status, 400);
});

// the Space key's trail of a hold a Space press began (keys, keys_lead, keys_cut): runs of d (a keydown whose
// repeat flag was false), r (flag true) and u (a key up) with their times in ms, joined by dots
test("a report with the Space key's trail writes it on the line, after every other field", async () => {
  await aMinuteOfItsOwn();
  const keys = "d0.r300.r2900-3100-3.u3400.d4900.u4980";
  const response = await hold(GOOD + "&phrases=2&keys=" + keys + "&keys_lead=400&keys_cut=3");
  assert.equal(response.status, 200);
  const [line] = (await since()).filter(one => one.kind === "speechhold");
  assert.equal(line.keys, keys);
  assert.equal(line.keys_lead_ms, 400);
  assert.equal(line.keys_cut, 3);
  const names = Object.keys(line);
  assert.deepEqual(names.slice(names.indexOf("phrases")), ["phrases", "keys", "keys_lead_ms", "keys_cut"]);
  // a report from a page without it writes none of the three
  await aMinuteOfItsOwn();
  assert.equal((await hold(GOOD)).status, 200);
  const [plain] = (await since()).filter(one => one.kind === "speechhold");
  for (const name of ["keys", "keys_lead_ms", "keys_cut"]) assert.ok(!(name in plain), name);
});

// what the browser said it would do about the microphone (ask) and where the page stood as it asked (doc),
// last on the line: an iPhone refused the microphone without asking seven times on Dec 5, unexplained
test("a report with what the browser said it would ask and where the page stood writes them last, and any other word is a 400", async () => {
  await aMinuteOfItsOwn();
  const response = await hold(GOOD + "&phrases=2&keys=d0.u400&ask=granted&doc=blurred");
  assert.equal(response.status, 200);
  const [line] = (await since()).filter(one => one.kind === "speechhold");
  assert.deepEqual([line.ask, line.doc], ["granted", "blurred"]);
  const names = Object.keys(line);
  assert.deepEqual(names.slice(names.indexOf("keys")), ["keys", "ask", "doc"]);
  await aMinuteOfItsOwn();
  for (const extra of ["ask=Granted", "ask=" + "x".repeat(17), "doc=on%20screen", "doc=front1", "doc=front&doc=hidden"]) {
    assert.equal((await hold(GOOD + "&" + extra)).status, 400, extra);
  }
  assert.deepEqual((await since()).filter(one => one.kind === "speechhold"), []);
});

test("a Space trail that is not runs of d, r and u with numbers is a 400 and writes nothing", async () => {
  await aMinuteOfItsOwn();
  const runs = (n: number) => Array.from({ length: n }, (_, i) => "d" + i).join(".");
  assert.equal((await hold(GOOD + "&keys=" + runs(24))).status, 200, "24 runs, the most");
  for (const extra of [
    "keys=" + runs(25), "keys=q0", "keys=D0", "keys=d", "keys=d-1", "keys=d1234567890", "keys=d0..u1", "keys=d0.", "keys=.d0",
    "keys=d0-5", "keys=d0-5-1234567", "keys=d0%20u1", "keys=hello", "keys=d0&keys=u1", "keys_lead=-1", "keys_lead=1234567890", "keys_cut=x",
  ]) {
    assert.equal((await hold(GOOD + "&" + extra)).status, 400, extra);
  }
  assert.equal((await since()).filter(line => line.kind === "speechhold").length, 1, "only the good one was written");
});
