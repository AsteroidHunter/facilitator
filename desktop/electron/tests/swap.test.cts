// facilitator restart and facilitator app restart on a Facilitator Uno board, bringing in
// a new copy of Facilitator Uno with the board left running (app/facilitator,
// bring_in_new_copy). one Uno fixture made with appSource (helpers/fixture.cts,
// makeUnoFixture): its board folder holds this worktree's program and a uno.json naming
// the fixture's own checkout, which carries the app's source as a person's cloned folder
// does. Uno is built from that checkout (build:uno) and installed in a folder of this
// worktree's out/uno/swap/ (never /Applications), and launched by the engine hook with
// the fixture's environment, so it runs as a test run: its own profile and macOS home
// in the fixture, no login item, no menu bar item. every copy starts as macOS starts
// one at login (FACILITATOR_APP_AS_LOGIN), so no window of it ever shows on the Mac's
// screen, and a copy that closes for a new one hands that on. each change below is a
// real edit of the checkout's app source, checked to parse, and built by the command
// itself, which runs from the board folder; its opening of the new copy is the hook's
// launch in place of LaunchServices (tests/helpers/cli_board.py). checked: the board
// and the phone port answer all through a swap and keep their pid, an agent's /wait
// held through it is answered after it, nothing is rebuilt or relaunched when the app
// did not change, and a new copy that fails to open (it ends itself at once, quietly,
// before it has any window) leaves the board running with a sentence that says how to
// open the app. no process of the run is left afterwards, and the account's own
// Facilitator Uno folder is neither made nor removed. it builds Uno four times, so it
// needs uv and this worktree's node_modules and .cache (npm run fetch-electron)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, before, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { cli, record, envWith }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeUnoFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");
const { PROJECT }: import("./helpers/isolation.cts").Api = require("./helpers/isolation.cts");

const owner = h.ownerProfileWatch();
// the account's own Uno folder, which no run may make or remove (os.userInfo, unlike
// os.homedir, ignores HOME)
const ACCOUNT_UNO = path.join(os.userInfo().homedir, "Library", "Application Support", "Facilitator Uno");
const unoBefore = fs.existsSync(ACCOUNT_UNO);
const found: Record<string, any> = {};
let info = null;
let hidden = null;    // the fixture's environment, with every copy starting without a window
let folder = null;
let bundle = null;

const STOP_WAIT_MS = 10000;
const hookModule = import(pathToFileURL(path.join(PROJECT, "measure", "hook.mjs")).href);
// the app's source in the cloned folder the board's uno.json names
const sourceOf = info => path.join(info.checkout, "desktop", "electron");

// the build of the checkout's own app source, as facilitator app install runs it
function build(args?) {
  const env = { ...process.env };
  delete env.FACILITATOR_SIGN_IDENTITY;
  const got = spawnSync(process.execPath, [path.join(sourceOf(info), "scripts", "build.mjs"), ...args],
                        { encoding: "utf8", env, maxBuffer: 64 * 1024 * 1024 });
  const lines = (got.stdout || "").trim().split("\n");
  assert.equal(got.status, 0, lines.slice(-3).join("\n") + (got.stderr || ""));
  return lines;
}

// every process this run started: by the fixture's folder or the copies' folder in
// its command line
function processesOfRun() {
  const ps = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (ps.stdout || "").split("\n").map(line => /^\s*(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .filter(m => (info && m[2].includes(info.fixture)) || (folder && m[2].includes(folder)))
    .map(m => ({ pid: Number(m[1]), args: m[2].slice(0, 160) }));
}

// the app running on this fixture's profile now, by the instance file it writes
function appPid() {
  try {
    const pid = JSON.parse(fs.readFileSync(path.join(info.profile, "app-instance.json"), "utf8")).pid;
    return h.alive(pid) ? pid : null;
  } catch (e) {
    return null;
  }
}

// one edit of the app's own source in the fixture's checkout, after the anchor,
// then the file checked to parse: a copy that cannot parse would make electron put
// its error box up
function edit(rel?, anchor?, insert?) {
  const file = path.join(sourceOf(info), rel);
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.split(anchor).length === 2, `the anchor is not once in ${rel}`);
  fs.writeFileSync(file, text.replace(anchor, anchor + insert));
  const parsed = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  assert.equal(parsed.status, 0, `${rel} no longer parses: ${parsed.stderr}`);
}
const mark = name => edit("src/main.js", "  const log = createLog();\n", `  log({ kind: "swap-mark", mark: "${name}" });\n`);

// the board and the phone port asked every 100 ms until stopped: each failure's time
function watchBoard() {
  const misses: any[] = [];
  let on = true;
  const loop = (async () => {
    let asks = 0;
    while (on) {
      const t = Date.now();
      for (const url of [info.origin + "/state", `http://127.0.0.1:${info.port + 1}/auth/check`]) {
        const ok = await fetch(url, { headers: url.endsWith("/state") ? h.keyHeaders(info) : {}, signal: AbortSignal.timeout(3000) }).then(r => r.status === 200, () => false);
        if (!ok) misses.push({ t, url: url.endsWith("/state") ? "state" : "auth" });
      }
      asks += 1;
      await h.sleep(100);
    }
    return asks;
  })();
  return { misses, stop: async () => { on = false; return loop; } };
}

const boardPid = () => h.listenerPids(info.port)[0] || null;
const linesSince = since => h.logLines(info).slice(since);
const tsOf = line => Date.parse(line.ts);

before(async () => {
  info = makeUnoFixture({ appSource: true });
  hidden = envWith(info, "env-hidden.json", { FACILITATOR_APP_AS_LOGIN: "1" });
  // a Uno build runs only from a folder under out/uno/ (helpers/isolation.cts, checkLaunch)
  folder = path.join(PROJECT, "out", "uno", "swap", path.basename(info.fixture));
  build(["uno", "--install", folder]);
  bundle = path.join(folder, "Facilitator Uno.app");
  const hook = await hookModule;
  hook.launch({ bundle, envFile: hidden, profile: info.profile });
  await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 90000);
  found.base = { app: appPid(), board: boardPid(), window: (await hooked.windowFacts(info)).visible };
});

after(async () => {
  const pid = appPid();
  if (pid) await hooked.quit(info, { pid });
  if (h.stopStrays(info).length)
    await h.waitFor(() => h.listenerPids(info.port).length === 0, ok => ok, STOP_WAIT_MS + 5000).catch(() => null);
  // whatever of the run is still there is stopped, and named
  const left = processesOfRun();
  for (const p of left) { try { process.kill(p.pid, "SIGTERM"); } catch (e) { /* gone */ } }
  if (left.length) await h.sleep(2000);
  found.leftAfterRun = left;
  found.leftAfterStop = processesOfRun();
  fs.writeFileSync(path.join(h.evidenceDir("swap"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  h.copyEvidence(info, "swap");
  fs.rmSync(folder, { recursive: true, force: true });
  try { fs.rmdirSync(path.dirname(folder)); } catch (e) { /* another run's copy is there */ }
  removeFixture(info);
  owner.check();
  assert.equal(fs.existsSync(ACCOUNT_UNO), unoBefore, `the account's Facilitator Uno folder changed: ${ACCOUNT_UNO}`);
  assert.deepEqual(found.leftAfterStop, [], "a process of the run is still running");
});

test("facilitator restart brings in a change to Uno; the board answers all through it and keeps its pid until the restart",
  { timeout: 300000 }, async () => {
    const out: any = (found.restart = {});
    const before = { app: appPid(), board: boardPid() };
    const since = h.logLines(info).length;
    // an agent listening through it all, answered only when the board restarts
    let listenEnded = null;
    const agent = fetch(`${info.origin}/wait?project=facilitator&timeout=120&agent=swap`, { headers: h.keyHeaders(info) })
      .then(r => r.status, e => e.name).finally(() => { listenEnded = Date.now(); });
    await h.waitFor(() => h.api(info, "GET", "/state"), s => !!s.listening.facilitator, 15000);
    mark("restart");
    const watch = watchBoard();
    const done = await cli(info, "restart-swap", hidden).done;
    const asks = await watch.stop();
    await agent;
    await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard" && l.mode === "owned", 15000, since);
    const lines = linesSince(since);
    const detached = lines.find(l => l.kind === "detached");
    const readies = lines.filter(l => l.kind === "ready" && l.src === "guard");
    const restart = lines.find(l => l.kind === "restart" && l.src === "guard");
    const swapMisses = watch.misses.filter(m => !restart || m.t < tsOf(restart));
    const facts = await hooked.windowFacts(info);
    Object.assign(out, { before, after: { app: appPid(), board: boardPid() }, cli: done.value, said: done.said,
                         asks, swapMisses, allMisses: watch.misses.length, detached, readies,
                         restartAt: restart && restart.ts, listenEnded: new Date(listenEnded).toISOString(),
                         replaced: lines.find(l => l.kind === "window" && l.event === "replaced"),
                         marked: lines.filter(l => l.kind === "swap-mark").map(l => l.mark),
                         window: { visible: facts.visible, focusSeen: facts.focusSeen }, record: record(info) });
    assert.equal(done.status, 0, done.err);
    assert.equal(done.value.exit, null, JSON.stringify(done.value));
    assert.ok(done.said.some(l => l.includes("Facilitator Uno's code changed")), JSON.stringify(done.said));
    assert.ok(done.said.some(l => l.includes("rebuilt and opened again")), JSON.stringify(done.said));
    assert.ok(done.said.includes("Board restarted."), JSON.stringify(done.said));
    assert.deepEqual(done.value.opened.map(o => [o.bundle, o.background]), [[fs.realpathSync(bundle), true]]);
    assert.equal(detached.pid, before.board, "the old copy did not leave the board it had");
    assert.deepEqual(readies.map(l => [l.mode, l.pid === before.board]), [["adopted", true], ["owned", false]]);
    assert.ok(restart, "the board was not restarted after the swap");
    assert.deepEqual(swapMisses, [], "the board or the phone port did not answer during the swap");
    assert.ok(listenEnded >= tsOf(restart), "the agent's listen ended before the board restarted");
    assert.deepEqual(out.marked, ["restart"], "the new copy does not run the new code");
    assert.equal(out.replaced && out.replaced.hidden, true);
    assert.notEqual(out.after.app, before.app);
    assert.equal(h.alive(before.app), false, "the old copy is still running");
    assert.equal(facts.visible, false, "a window showed");
    assert.deepEqual(facts.focusSeen, { appActive: 0, windowFocus: 0 });
  });

test("with no change to Uno, facilitator restart rebuilds nothing and relaunches nothing", { timeout: 120000 }, async () => {
  const out: any = (found.unchanged = {});
  const before = { app: appPid(), board: boardPid() };
  const since = h.logLines(info).length;
  const stamp = fs.statSync(path.join(bundle, "Contents", "Info.plist")).mtimeMs;
  const done = await cli(info, "restart-swap", hidden).done;
  const ready = await h.waitForLog(info, l => l.kind === "ready" && l.src === "guard", 15000, since);
  const lines = linesSince(since);
  Object.assign(out, { before, after: { app: appPid(), board: boardPid() }, said: done.said, cli: done.value,
                       asked: lines.filter(l => l.kind === "replace-asked" || l.kind === "detached"), ready });
  assert.equal(done.value.exit, null, JSON.stringify(done.value));
  assert.deepEqual(done.said, ["Board restarted."]);
  assert.deepEqual(done.value.opened, []);
  assert.equal(out.after.app, before.app, "the app was relaunched");
  assert.deepEqual(out.asked, []);
  assert.equal(fs.statSync(path.join(bundle, "Contents", "Info.plist")).mtimeMs, stamp, "the app was installed again");
  assert.equal(ready.mode, "owned");
  assert.notEqual(out.after.board, before.board, "the board was not restarted");
});

test("facilitator app restart: the board keeps its pid, a held /wait is answered after the swap, and the new copy starts closed",
  { timeout: 300000 }, async () => {
    const out: any = (found.appRestart = {});
    const card = await h.api(info, "POST", "/create?project=facilitator", "Swap card");
    const before = { app: appPid(), board: boardPid() };
    const agent = fetch(`${info.origin}/wait?project=facilitator&timeout=120&agent=swap`, { headers: h.keyHeaders(info) }).then(r => r.json());
    await h.waitFor(() => h.api(info, "GET", "/state"), s => !!s.listening.facilitator, 15000);
    const since = h.logLines(info).length;
    mark("app-restart");
    const watch = watchBoard();
    const done = await cli(info, "app-restart", hidden).done;
    const asks = await watch.stop();
    const facts = await hooked.windowFacts(info);
    const listening = (await h.api(info, "GET", "/state")).listening.facilitator;
    await h.api(info, "POST", "/send?box=" + encodeURIComponent(card.id), "Sent after the swap");
    const claim = await h.orNull(agent, 15000);
    const lines = linesSince(since);
    Object.assign(out, { before, after: { app: appPid(), board: boardPid() }, said: done.said, cli: done.value, asks,
                         misses: watch.misses, listening, claim: claim && claim.box,
                         replaced: lines.find(l => l.kind === "window" && l.event === "replaced"),
                         marked: lines.filter(l => l.kind === "swap-mark").map(l => l.mark),
                         ready: lines.filter(l => l.kind === "ready" && l.src === "guard").map(l => [l.mode, l.pid]),
                         window: { visible: facts.visible, focusSeen: facts.focusSeen } });
    if (claim) await h.api(info, "POST", "/ack?project=facilitator&token=" + encodeURIComponent(claim.ack));
    assert.equal(done.value.exit, null, JSON.stringify(done.value));
    assert.ok(done.said.some(l => l.includes("Facilitator Uno rebuilt and opened again")), JSON.stringify(done.said));
    assert.equal(out.after.board, before.board, "the board's pid changed");
    assert.deepEqual(out.ready, [["adopted", before.board]]);
    assert.deepEqual(watch.misses, [], "the board or the phone port did not answer during the swap");
    assert.equal(listening, true, "the agent's listen did not last through the swap");
    assert.equal(out.claim, card.id, "the held /wait was not answered after the swap");
    // the copy runs every edit made so far: the first test's and this one's
    assert.deepEqual([...out.marked].sort(), ["app-restart", "restart"]);
    assert.equal(out.replaced && out.replaced.hidden, true);
    assert.equal(facts.visible, false, "a window showed");
    assert.deepEqual(facts.focusSeen, { appActive: 0, windowFocus: 0 });
    assert.equal(h.alive(before.app), false);
  });

test("a new copy that fails to open leaves the board running, and the command says how to open Uno",
  { timeout: 300000 }, async () => {
    const out: any = (found.failed = {});
    const before = { app: appPid(), board: boardPid() };
    // a real copy built from a source that ends itself once its profile is set, before
    // it has a window or a guard: quietly, with no error box
    edit("src/main.js", "function run() {\n", "  process.exit(3);\n");
    const watch = watchBoard();
    const done = await cli(info, "app-restart", hidden).done;
    await watch.stop();
    const state = await fetch(info.origin + "/state", { headers: h.keyHeaders(info), signal: AbortSignal.timeout(5000) });
    Object.assign(out, { before, after: { app: appPid(), board: boardPid() }, cli: done.value, said: done.said,
                         misses: watch.misses, state: state.status, record: record(info) });
    assert.equal(typeof done.value.exit, "string", JSON.stringify(done.value));
    assert.match(done.value.exit, /^The new Facilitator Uno did not open within 40 s, so no app shows the board; the board keeps running on port \d+\. Open Facilitator Uno \(.*Facilitator Uno\.app\) to try again\.$/);
    assert.equal(out.after.board, before.board, "the board's pid changed");
    assert.equal(state.status, 200);
    assert.deepEqual(watch.misses, []);
    assert.equal(out.after.app, null, "an app is still running");
    assert.equal(out.record.app_pid, undefined);
  });
