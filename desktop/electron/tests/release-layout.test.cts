// the release build (out/release-<chip>) laying out its board folder and running the board
// from it: the program copied out of the bundle into a folder whose path has a space, an
// environment of the bundled Python in data/.venv, the board started on that Python, the
// agents' key working, facilitator restart through the app, a second launch that copies
// nothing, a new version that stops the old board first, and a launch whose setup has not
// run. the build is named here, before the helpers read it; build it first with
// `npm --prefix desktop/electron run build:release`. nothing here touches the account's own
// Application Support folder: the folder is the fixture's (FACILITATOR_APP_BOARD, honoured
// by the app only beside a test profile) and HOME is the fixture's fake home
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawn, spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { PROJECT }: import("./helpers/isolation.cts").Api = require("./helpers/isolation.cts");
const { makeReleaseFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
after(() => owner.check());
if (!fs.existsSync(h.RELEASE_APP))
  throw new Error(`no release build at ${h.RELEASE_APP}; run: npm --prefix desktop/electron run build:release`);

const RESOURCES = path.join(fs.realpathSync(h.RELEASE_APP), "Contents", "Resources");
const FIXED_PATH = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

const sha = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const bundleManifest = () => JSON.parse(fs.readFileSync(path.join(RESOURCES, "board", "program.json"), "utf8"));

// the release build's node inspect fuse is off, so playwright cannot drive it. the engine hook
// (measure/hook.mjs) starts it with the fixture's environment alone and speaks to it through the
// test channel in its profile, as the shared measurements do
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
  const out = (await hook()).launch({ bundle: h.RELEASE_APP, envFile: info.env_file, profile: profileOf(info) });
  return { ...out, began: Date.now() };
}
// the board window's facts through the channel, once the channel is there
function windowFacts(info) {
  return h.waitFor(() => send(info, { do: "window" }, 5000), facts => !!facts, 60000, 200);
}
// the board loaded in the window and usable
async function boardUsable(info, began: number) {
  await h.waitFor(() => send(info, { do: "window" }, 5000), facts => facts.url.startsWith(info.origin + "/"), 90000, 250);
  return h.usable(info, "launch", began, 90000);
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
async function killApp(info) {
  try { (await hook()).kill({ profile: profileOf(info) }); } catch (e) { /* gone */ }
  await h.sleep(500);
}
async function finish(info, app: { pid: number } | null, evidence: string) {
  if (app) await quit(info, app).catch(() => killApp(info));
  await h.sleep(500);
  const strays = h.stopStrays(info);
  if (strays.length) await h.sleep(3000);
  h.copyEvidence(info, evidence);
}

// the program's files in a folder with their times, to tell a copy from no copy
function snapshot(folder: string) {
  const out: Record<string, number> = {};
  for (const rel of Object.keys(bundleManifest().files)) out[rel] = fs.statSync(path.join(folder, rel)).mtimeMs;
  out["program.json"] = fs.statSync(path.join(folder, "program.json")).mtimeMs;
  out["data/.venv/pyvenv.cfg"] = fs.statSync(path.join(folder, "data", ".venv", "pyvenv.cfg")).mtimeMs;
  return out;
}

// the board's command from the folder the build laid out, run as a person's shell would
// with the fixture's fake tailscale first on PATH and a stand-in for open, so that nothing
// is opened on the Mac; the stand-in notes its calls
function command(info, args: string[], timeoutMs = 120000) {
  const bin = info.env.FACILITATOR_APP_PATH_PREFIX;
  const opens = path.join(info.fixture, "open-stub.txt");
  fs.writeFileSync(path.join(bin, "open"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${opens}'\n`, { mode: 0o755 });
  const child = spawn(path.join(info.board, "facilitator-command"), args,
                      { cwd: info.board, env: { ...info.env, PATH: `${bin}:${FIXED_PATH}` }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", d => { out += d; });
  child.stderr.on("data", d => { err += d; });
  const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
  return new Promise<{ status: number | null; out: string; err: string; opens: string[] }>(resolve => child.on("exit", status => {
    clearTimeout(timer);
    resolve({ status, out, err, opens: fs.existsSync(opens) ? fs.readFileSync(opens, "utf8").split("\n").filter(Boolean) : [] });
  }));
}

// the files a process has mapped as its program (lsof's txt entries): the Python a board
// runs on shows here as the bundle's own binary, whatever the environment's link says
function programsOf(pid: number): string[] {
  const got = spawnSync("/usr/sbin/lsof", ["-nP", "-a", "-p", String(pid), "-d", "txt", "-Fn"], { encoding: "utf8" });
  return (got.stdout || "").split("\n").filter(l => l.startsWith("n")).map(l => l.slice(1));
}

test("a release build copies its program into the folder, makes the environment from its own Python and runs the board from it",
  { timeout: 300000 }, async () => {
    const info = makeReleaseFixture();
    let app;
    try {
      assert.ok(info.board.includes(" "), "the board folder's path has a space");
      assert.deepEqual(fs.readdirSync(info.board), ["data"], "the folder starts with nothing of the program");
      app = await launch(info);
      await boardUsable(info, app.began);

      // the program: every file the build listed is there with its hash and its mode
      const manifest = bundleManifest();
      assert.ok(Object.keys(manifest.files).length > 50);
      for (const [rel, hash] of Object.entries<string>(manifest.files)) {
        const file = path.join(info.board, rel);
        assert.equal(sha(file), hash, rel);
        assert.equal(fs.statSync(file).mode & 0o111, fs.statSync(path.join(RESOURCES, "board", rel)).mode & 0o111, rel + "'s mode");
      }
      assert.equal(fs.readFileSync(path.join(info.board, "program.json"), "utf8"),
                   fs.readFileSync(path.join(RESOURCES, "board", "program.json"), "utf8"));
      for (const left of [".program-new", ".program-old", "program.json.tmp"])
        assert.equal(fs.existsSync(path.join(info.board, left)), false, left + " was left behind");
      assert.equal(fs.statSync(path.join(info.board, "data")).mode & 0o777, 0o700);
      // no tests or TypeScript sources came with it
      assert.equal(fs.existsSync(path.join(info.board, "app", "tests")), false);
      assert.equal(fs.existsSync(path.join(info.board, "app", "ts")), false);

      // the environment: made from the bundle's Python, and its python3 is that binary
      const cfg = fs.readFileSync(path.join(info.board, "data", ".venv", "pyvenv.cfg"), "utf8");
      assert.match(cfg, new RegExp(`^home = ${path.join(RESOURCES, "python", "bin").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
      assert.equal(fs.realpathSync(path.join(info.board, "data", ".venv", "bin", "python3")),
                   fs.realpathSync(path.join(RESOURCES, "python", "bin", "python3")));
      assert.equal(fs.existsSync(path.join(info.board, "data", ".venv", "bin", "pip")), false, "the environment holds pip");

      // the board runs from the folder, on the bundled Python
      const [server] = h.listenerPids(info.port);
      assert.ok(server);
      const ps = spawnSync("/bin/ps", ["-ww", "-o", "args=", "-p", String(server)], { encoding: "utf8" }).stdout.trim();
      assert.ok(ps.endsWith(" " + path.join(info.board, "app", "server.py")), ps);
      assert.ok(ps.startsWith(path.join(info.board, "data", ".venv", "bin", "python3") + " "), ps);
      assert.ok(programsOf(server).some(file => file.startsWith(path.join(RESOURCES, "python") + "/")),
                "the board's Python is not the bundle's: " + programsOf(server).slice(0, 3).join(", "));

      // what the app logged: the config came from the app's layout, and the folder was laid out
      const lines = h.logLines(info);
      const config = lines.find(l => l.kind === "config");
      assert.equal(config.source, "app");
      assert.ok(!config.missing, "the board folder lacks " + config.missing);
      const laid = lines.find(l => l.kind === "board-folder" && l.event === "ready");
      assert.deepEqual([laid.folder, laid.copied, laid.stopped, laid.venv_made, laid.setup_needed, laid.version],
                       [info.board, true, false, true, false, manifest.version]);
      assert.equal(lines.filter(l => l.kind === "board-folder" && l.event === "failed").length, 0);

      // an agent key call works: the key is in the folder's data, and the board is this folder's
      const state = await h.api(info, "GET", "/state");
      assert.ok(state && typeof state === "object");
      assert.ok(fs.existsSync(path.join(info.board, "data", "agent.key")));
      const noKey = await fetch(info.origin + "/state");
      assert.equal(noKey.status, 401, "the board let a caller without the key in");
      const shot = path.join(h.evidenceDir("release-layout"), "board-in-release.png");
      const captured = await send(info, { do: "capture", path: shot });
      assert.equal(captured.ok, true);
      assert.ok(fs.statSync(shot).size > 10000);

      // facilitator status and restart, from the folder's own command, go through the app
      const status = await command(info, ["status"]);
      assert.equal(status.status, 0, status.out + status.err);
      assert.match(status.out, /server up, .*\| run by the Facilitator app/);
      const since = h.logLines(info).length;
      const restarted = await command(info, ["restart"]);
      assert.equal(restarted.status, 0, restarted.out + restarted.err);
      assert.match(restarted.out, /Board restarted\./);
      assert.doesNotMatch(restarted.out, /app: /, "restart looked at the app's own code");
      assert.deepEqual(restarted.opens, [], "the command opened something");
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 60000, since);
      assert.equal(ready.mode, "owned");
      assert.notEqual(ready.pid, server);
      assert.deepEqual(h.listenerPids(info.port), [ready.pid]);
      assert.ok(h.logLines(info).slice(since).some(l => l.kind === "restart"), "the guard was not asked to restart");
      await h.waitFor(() => h.api(info, "GET", "/state").catch(() => null), got => !!got, 30000);
      const dry = await command(info, ["run", "--dry-run"]);
      assert.equal(dry.status, 0, dry.out + dry.err);
      assert.match(dry.out, /app: would open the Facilitator app at /);

      // a second launch with the same program copies nothing and makes no environment
      const before = snapshot(info.board);
      await quit(info, app);
      app = null;
      await h.waitFor(() => h.listenerPids(info.port), pids => pids.length === 0, 15000);
      const mark = h.logLines(info).length;
      app = await launch(info);
      await boardUsable(info, app.began);
      const again = h.logLines(info).slice(mark).find(l => l.kind === "board-folder" && l.event === "ready");
      assert.deepEqual([again.copied, again.stopped, again.venv_made, again.setup_needed], [false, false, false, false]);
      assert.deepEqual(snapshot(info.board), before, "a launch with the same program wrote program files");
    } finally {
      await finish(info, app, "release-layout");
      removeFixture(info);
    }
  });

test("a new version stops the board still running from a crashed app, copies its program over the old one, and starts the board again",
  { timeout: 300000 }, async () => {
    const info = makeReleaseFixture();
    let app;
    try {
      app = await launch(info);
      await boardUsable(info, app.began);
      const [old] = h.listenerPids(info.port);
      // the app dies; the board stays up for the phone and the agents
      await killApp(info);
      await h.sleep(1500);
      assert.deepEqual(h.listenerPids(info.port), [old], "the board did not outlive the app");
      // the folder holds an older program: another version, and a file that is not the build's
      const manifest = bundleManifest();
      const listed = path.join(info.board, "program.json");
      fs.writeFileSync(listed, JSON.stringify({ ...manifest, version: "0.0.1" }, null, 2) + "\n");
      const server = path.join(info.board, "app", "server.py");
      fs.appendFileSync(server, "\n# an older program\n");
      assert.notEqual(sha(server), manifest.files["app/server.py"]);
      const mark = h.logLines(info).length;
      app = await launch(info);
      await boardUsable(info, app.began);
      const laid = h.logLines(info).slice(mark).find(l => l.kind === "board-folder" && l.event === "ready");
      assert.deepEqual([laid.copied, laid.stopped, laid.venv_made, laid.version], [true, true, false, manifest.version]);
      assert.equal(h.alive(old), false, "the old board is still running");
      assert.equal(sha(server), manifest.files["app/server.py"], "the old file is still there");
      assert.equal(JSON.parse(fs.readFileSync(listed, "utf8")).version, manifest.version);
      const [now] = h.listenerPids(info.port);
      assert.ok(now && now !== old);
      const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 60000, mark);
      assert.equal(ready.mode, "owned");
      await h.api(info, "GET", "/state");
    } finally {
      await finish(info, app, "release-layout-new-version");
      removeFixture(info);
    }
  });

test("a launch whose setup has not run lays the folder out, shows the setup box and starts no board, until the marker is there",
  { timeout: 300000 }, async () => {
    const info = makeReleaseFixture({ setup: false });
    let app;
    try {
      app = await launch(info);
      // the first-open box is laid over the window and has run the folder's installer (which stops
      // here for want of an agent, or waits at its first question); no board
      await h.waitFor(() => send(info, { do: "setup" }, 5000), f => f.shown && (f.running || !!f.button), 60000, 250);
      assert.deepEqual(h.listenerPids(info.port), []);
      // the program and the environment are there, for the setup to run from
      for (const rel of ["facilitator-command", "install.sh", "app/server.py", "app/facilitator"])
        assert.ok(fs.existsSync(path.join(info.board, rel)), rel);
      assert.ok(fs.existsSync(path.join(info.board, "data", ".venv", "bin", "python3")));
      assert.equal(fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), false);
      const shot = path.join(h.evidenceDir("release-layout-setup"), "setup-needed.png");
      await h.waitFor(() => send(info, { do: "setup", op: "lines" }, 5000), f => f.lines.length > 0, 30000, 250);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.visible, 30000, 250);
      await h.sleep(600);   // the page's first frame
      await h.waitFor(() => send(info, { do: "capture", path: shot, view: "setup" }), r => !!r.ok, 30000, 500);
      assert.ok(fs.statSync(shot).size > 1000);
      // the setup writes its marker; the next launch starts the board
      fs.writeFileSync(path.join(info.board, "data", ".facilitator-app-setup.json"), "{}\n");
      await quit(info, app);
      app = await launch(info);
      await boardUsable(info, app.began);
      assert.equal(h.listenerPids(info.port).length, 1);
      const laid = h.logLines(info).filter(l => l.kind === "board-folder" && l.event === "ready").pop();
      assert.deepEqual([laid.copied, laid.venv_made, laid.setup_needed], [false, false, false]);
    } finally {
      await finish(info, app, "release-layout-setup");
      removeFixture(info);
    }
  });

test("a damaged program list is made again; a folder that cannot be written shows the failure and starts nothing",
  { timeout: 300000 }, async () => {
    const info = makeReleaseFixture();
    let app;
    try {
      const damaged = path.join(info.board, "program.json");
      fs.mkdirSync(info.board, { recursive: true });
      fs.writeFileSync(damaged, "not json");
      app = await launch(info);
      await boardUsable(info, app.began);
      assert.equal(JSON.parse(fs.readFileSync(damaged, "utf8")).layout, "app");
      // a folder that cannot be written to: the program is to be copied again and cannot be
      await quit(info, app);
      app = null;
      fs.writeFileSync(damaged, "not json");
      fs.chmodSync(info.board, 0o500);
      app = await launch(info);
      const facts = await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.status.state === "error", 60000, 250);
      assert.match(facts.status.text, /^Facilitator could not put the board's program in place\. /);
      assert.deepEqual(h.listenerPids(info.port), []);
      await quit(info, app);
      app = null;
      // once it can, the next launch goes through
      fs.chmodSync(info.board, 0o700);
      app = await launch(info);
      await boardUsable(info, app.began);
      assert.equal(JSON.parse(fs.readFileSync(damaged, "utf8")).layout, "app");
    } finally {
      try { fs.chmodSync(info.board, 0o700); } catch (e) { /* gone */ }
      await finish(info, app, "release-layout-failure");
      removeFixture(info);
    }
  });
