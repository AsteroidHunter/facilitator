// the Facilitator Uno build (out/uno) running a Uno board, and a release build stepping aside
// for it: (a) with no board set up, W2 and no board started; (b) with a board set up as the
// a move leaves it (this worktree's program, uno.json, the setup marker, a small data/
// and the record of a move from an old folder), the board started on the app's own Python,
// the copy of Node the app puts in that board's data/operator/node, no Trash
// call, and no folder for the downloaded copy beside Uno's; (c) a release build started with
// a Facilitator Uno folder in its scratch application data folder: W1, it quits, and it wrote
// nothing. build both first: `npm --prefix desktop/electron run build:uno` and
// `npm --prefix desktop/electron run build:release`. nothing here touches the account's own
// Library: every folder is the fixture's (FACILITATOR_APP_BOARD and the test profile, honoured
// by the app only together), HOME and macOS's own idea of it are the fixture's fake home,
// and the account's Facilitator and Facilitator Uno folders are watched for any change
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawn, spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { PROJECT, checkLaunch }: import("./helpers/isolation.cts").Api = require("./helpers/isolation.cts");
const { makeReleaseFixture, makeUnoFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");
// the app's own words and socket rule, as the built app holds them (src/pure/uno.js, src/agent-host.js)
const { STEP_ASIDE, NOT_SET_UP } = require("../src/pure/uno");

const owner = h.ownerProfileWatch();
// the account's own Uno folder, which no run may make or remove (os.userInfo, unlike
// os.homedir, ignores HOME)
const ACCOUNT_UNO = path.join(os.userInfo().homedir, "Library", "Application Support", "Facilitator Uno");
const unoBefore = fs.existsSync(ACCOUNT_UNO);
after(() => {
  owner.check();
  if (fs.existsSync(ACCOUNT_UNO) !== unoBefore) throw new Error(`the account's Facilitator Uno folder changed: ${ACCOUNT_UNO}`);
});

function needs(bundle: string, script: string) {
  if (!fs.existsSync(bundle)) throw new Error(`no build at ${bundle}; run: npm --prefix desktop/electron run ${script}`);
  return path.join(fs.realpathSync(bundle), "Contents", "Resources");
}

// the Uno and release builds' node inspect fuse is off, so playwright cannot drive them. the
// engine hook (measure/hook.mjs) starts them with the fixture's environment alone and speaks
// to them through the test channel in the profile, as the release layout's tests do
let hookModule: any;
async function hook() {
  if (!hookModule) hookModule = await import(pathToFileURL(path.join(PROJECT, "measure", "hook.mjs")).href);
  return hookModule;
}
const profileOf = (info) => info.env.FACILITATOR_APP_PROFILE;
async function send(info, body: { do: string; [field: string]: unknown }, timeoutMs = 30000) {
  return (await hook()).command(profileOf(info), body, timeoutMs);
}
async function launch(info) {
  const out = (await hook()).launch({ bundle: h.UNO_APP, envFile: info.env_file, profile: profileOf(info) });
  return { ...out, began: Date.now() };
}
async function boardUsable(info, began: number) {
  await h.waitFor(() => send(info, { do: "window" }, 5000), facts => facts.url.startsWith(info.origin + "/"), 90000, 250);
  return h.usable(info, "launch", began, 90000);
}
async function killApp(info) {
  try { (await hook()).kill({ profile: profileOf(info) }); } catch (e) { /* gone */ }
  await h.sleep(500);
}
// the app quits through its menu, as a person's Quit does, and its focus counts go in the ledger
async function quit(info, app: { pid: number }) {
  if (!h.alive(app.pid)) return;
  try {
    const facts = await send(info, { do: "window" }, 5000);
    fs.mkdirSync(path.join(h.EVIDENCE, "runs"), { recursive: true });
    fs.appendFileSync(path.join(h.EVIDENCE, "runs", "focus-ledger.jsonl"),
                      JSON.stringify({ t: new Date().toISOString(), test: path.basename(process.argv[1] || ""), background: facts.background,
                                       ...facts.focusSeen }) + "\n");
    assert.equal(facts.background, true, "the run was not in the background");
    assert.equal(facts.focusSeen.appActive, 0, "the app became the active one");
    await send(info, { do: "quit-menu" }, 10000);
  } catch (e) {
    if (e.name === "AssertionError") { await killApp(info); throw e; }
  }
  const deadline = Date.now() + 60000;
  while (h.alive(app.pid) && Date.now() < deadline) await h.sleep(200);
  if (h.alive(app.pid)) await killApp(info);
}
async function finish(info, app: { pid: number } | null, evidence: string) {
  if (app) await quit(info, app).catch(() => killApp(info));
  await h.sleep(500);
  const strays = h.stopStrays(info);
  if (strays.length) await h.sleep(3000);
  h.copyEvidence(info, evidence);
}

// the files a process has mapped as its program (lsof's txt entries)
function programsOf(pid: number): string[] {
  const got = spawnSync("/usr/sbin/lsof", ["-nP", "-a", "-p", String(pid), "-d", "txt", "-Fn"], { encoding: "utf8" });
  return (got.stdout || "").split("\n").filter(l => l.startsWith("n")).map(l => l.slice(1));
}

// every entry under a folder with its kind, size and time, to tell a folder written from
// one left alone
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (here: string) => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      const seen = fs.lstatSync(full);
      out[path.relative(dir, full)] = `${entry.isDirectory() ? "dir" : entry.isSymbolicLink() ? "link" : "file"}:${seen.size}:${seen.mtimeMs}`;
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(dir);
  return out;
}
const differences = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => a[key] !== b[key]).sort();

test("(a) Uno with no board set up shows W2 and starts no board, and makes nothing in the board folder",
  { timeout: 300000 }, async () => {
    needs(h.UNO_APP, "build:uno");
    const info = makeUnoFixture({ setUp: false });
    let app;
    try {
      assert.equal(fs.existsSync(info.board), false);
      app = await launch(info);
      const facts = await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.status.state === "error", 60000, 250);
      assert.equal(facts.status.text, NOT_SET_UP);
      await h.sleep(2000);
      assert.deepEqual(h.listenerPids(info.port), [], "a board was started");
      assert.equal(fs.existsSync(info.board), false, "the board folder was made");
      assert.equal(fs.existsSync(path.join(info.profile, "python")), false, "the Python was copied");
      // W2 in place of the setup screen, which this run never made (with no guard started, the
      // app's log lines stay in the app, so the test channel is asked)
      await assert.rejects(send(info, { do: "setup" }, 5000), /this run has no setup box/);
      // electron's own folders are the profile's, and nothing else appears beside it
      assert.deepEqual(fs.readdirSync(path.dirname(info.profile)), ["Facilitator Uno"]);
    } finally {
      await finish(info, app, "uno-layout-not-set-up");
      removeFixture(info);
    }
  });

test("(b) Uno runs its board from the program already there, on its own Python and with its own copy of Node, never the 7-day Trash",
  { timeout: 300000 }, async () => {
    const resources = needs(h.UNO_APP, "build:uno");
    assert.equal(fs.existsSync(path.join(resources, "board")), false, "the Uno build carries a program");
    const info = makeUnoFixture();
    let app;
    try {
      // the old folder the move came from, as a cloned folder, recorded 8 days ago
      const oldFolder = path.join(info.fixture, "old clone");
      fs.mkdirSync(path.join(oldFolder, "data"), { recursive: true });
      fs.writeFileSync(path.join(oldFolder, "data", "state.json"), "{}\n");
      const when = Date.now() / 1000 - 8 * 86400;
      fs.writeFileSync(path.join(info.board, "data", ".moved-from.json"),
                       JSON.stringify({ version: 1, old: oldFolder, board: info.board, moved_at: when, files: [] }) + "\n");
      const program = JSON.parse(fs.readFileSync(path.join(info.board, "program.json"), "utf8"));
      const programTimes = Object.fromEntries(Object.keys(program.files).map(rel => [rel, fs.statSync(path.join(info.board, rel)).mtimeMs]));
      const listedAt = fs.statSync(path.join(info.board, "program.json")).mtimeMs;

      app = await launch(info);
      await boardUsable(info, app.began);

      // the program is the one the cloned folder copied in, untouched
      for (const [rel, t] of Object.entries(programTimes)) assert.equal(fs.statSync(path.join(info.board, rel)).mtimeMs, t, rel + " was written");
      assert.equal(fs.statSync(path.join(info.board, "program.json")).mtimeMs, listedAt);
      // the Python copied beside the board folder, in Uno's own folder, and the environment made from it
      const python = path.join(info.profile, "python");
      assert.equal(fs.readFileSync(path.join(python, "python.json"), "utf8"), fs.readFileSync(path.join(resources, "python.json"), "utf8"));
      const cfg = fs.readFileSync(path.join(info.board, "data", ".venv", "pyvenv.cfg"), "utf8");
      const home = (/^\s*home\s*=\s*(.*?)\s*$/m.exec(cfg) || [])[1];
      assert.ok(home && fs.realpathSync(home) === fs.realpathSync(path.join(python, "bin")), cfg);
      assert.equal(fs.realpathSync(path.join(info.board, "data", ".venv", "bin", "python3")),
                   fs.realpathSync(path.join(python, "bin", "python3")));
      // the board runs from the folder, on that Python
      const [server] = h.listenerPids(info.port);
      assert.ok(server);
      const ps = spawnSync("/bin/ps", ["-ww", "-o", "args=", "-p", String(server)], { encoding: "utf8" }).stdout.trim();
      assert.ok(ps.endsWith(" " + path.join(info.board, "app", "server.py")), ps);
      assert.ok(ps.startsWith(path.join(info.board, "data", ".venv", "bin", "python3") + " "), ps);
      assert.ok(programsOf(server).some(file => file.startsWith(fs.realpathSync(python) + "/") || file.startsWith(python + "/")),
                "the board's Python is not the app's: " + programsOf(server).slice(0, 3).join(", "));
      const lines = h.logLines(info);
      const config = lines.find(l => l.kind === "config");
      assert.equal(config.source, "uno");
      assert.ok(!config.missing, "the board folder lacks " + config.missing);
      const laid = lines.find(l => l.kind === "board-folder" && l.event === "ready");
      assert.deepEqual([laid.copied, laid.python_copied, laid.stopped, laid.venv_made, laid.setup_needed, laid.version],
                       [false, true, false, true, false, program.version]);

      // the copy of Node the build carries is in Uno's own operator folder, stamped with the pin's SHA-256 as the
      // operator reads it, and mac.json names no agent host: the operator starts the agents on that Node itself
      const nodePin = JSON.parse(fs.readFileSync(path.join(resources, "node", "pin.json"), "utf8"));
      const copy = path.join(info.board, "data", "operator", "node", "v" + nodePin.version);
      assert.equal(fs.readFileSync(path.join(copy, "installed-node.sha256"), "utf8").trim(), nodePin.tarball_sha256);
      assert.ok(fs.statSync(path.join(copy, "bin", "node")).isFile());
      const mac = await h.waitFor(() => {
        try { return JSON.parse(fs.readFileSync(path.join(info.board, "data", "operator", "mac.json"), "utf8")); } catch (e) { return null; }
      }, got => !!got, 60000, 250);
      assert.deepEqual(Object.keys(mac).sort(), ["board", "key"]);

      // no 7-day check and no Trash: the record stays, the old folder stays, nothing was asked
      await h.sleep(3000);
      assert.equal(fs.existsSync(path.join(info.profile, "trash-calls.jsonl")), false, "a Trash call was made");
      assert.ok(fs.existsSync(path.join(info.board, "data", ".moved-from.json")));
      assert.ok(fs.existsSync(path.join(oldFolder, "data", "state.json")));
      assert.equal(h.logLines(info).filter(l => l.kind === "move-check").length, 0, "the 7-day check ran");
      assert.equal(h.logLines(info).filter(l => l.kind === "setup").length, 0, "the setup screen or W2 was asked for");

      // Uno's folder alone: no folder named after the downloaded copy beside it, nor in the fake home
      assert.deepEqual(fs.readdirSync(path.dirname(info.profile)), ["Facilitator Uno"]);
      assert.equal(fs.existsSync(path.join(info.env.HOME, "Library", "Application Support", "Facilitator")), false,
                   "electron made the downloaded copy's folder");
    } finally {
      await finish(info, app, "uno-layout");
      removeFixture(info);
    }
  });

test("(c) a release build on an account with a Facilitator Uno folder says W1, quits, and writes nothing",
  { timeout: 120000 }, async () => {
    needs(h.RELEASE_APP, "build:release");
    const info = makeReleaseFixture();
    let child = null;
    try {
      // the scratch application data folder: the release copy's own folder there (its test
      // profile, holding its board folder, as on a person's Mac), and Uno's folder beside it
      const appData = path.join(info.fixture, "Application Support");
      const own = path.join(appData, "Facilitator");
      fs.mkdirSync(own, { mode: 0o700 });
      fs.renameSync(info.board, path.join(own, "board"));
      info.board = path.join(own, "board");
      info.env.FACILITATOR_APP_BOARD = info.board;
      info.env.FACILITATOR_APP_PROFILE = own;
      fs.writeFileSync(info.env_file, JSON.stringify(info.env, null, 2) + "\n");
      fs.mkdirSync(path.join(appData, "Facilitator Uno"), { mode: 0o700 });
      const before = snapshot(info.fixture);

      const exe = (await hook()).mainExecutable(h.RELEASE_APP);
      checkLaunch({ env: info.env, executable: exe });
      child = spawn(exe, [], { env: info.env, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      child.stdout.on("data", d => { out += d; });
      child.stderr.on("data", d => { err += d; });
      const status = await new Promise<number | null>(resolve => {
        const timer = setTimeout(() => resolve(-1), 60000);
        child.on("exit", code => { clearTimeout(timer); resolve(code); });
      });
      assert.equal(status, 0, `it did not quit by itself: ${out}${err}`);
      assert.ok(err.split("\n").includes(STEP_ASIDE), `no W1 on standard error: ${err}`);
      assert.deepEqual(h.listenerPids(info.port), [], "a board was started");
      // nothing anywhere in the fixture changed: no profile written, no board folder laid out,
      // no Python copied, no log, nothing in the fake home
      assert.deepEqual(differences(before, snapshot(info.fixture)), [], "the release copy wrote into the fixture");
    } finally {
      if (child && child.exitCode === null) child.kill("SIGKILL");
      h.stopStrays(info);
      removeFixture(info);
    }
  });
