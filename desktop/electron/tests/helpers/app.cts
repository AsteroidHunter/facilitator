// the launch helper of the electron tests (E17): the isolation guard first, then
// playwright's electron driver on the packaged test build (or, with
// APP_UNDER_TEST=dev, electron from node_modules with this project), with exactly
// the fixture's env.json. the board page is found by its address, never as the
// first window, because the status view is a page too
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { _electron }: typeof import("playwright-core") = require("playwright-core");
const { checkLaunch, ownerProfileExists, ACCOUNT_PROFILE, PROJECT, WORKTREE }: import("./isolation.cts").Api = require("./isolation.cts");

const DEV = process.env.APP_UNDER_TEST === "dev";
// every test run shows its window without making the app the active one, unless it
// asks for the front (src/main.js); the cases that need native full screen are then
// skipped, since entering it moves the Mac to a space of its own
const BACKGROUND = process.env.FACILITATOR_APP_FOREGROUND !== "1";
const FULL_SCREEN_SKIP = BACKGROUND &&
  "native full screen moves the Mac to a space of its own, so a background run never enters it";
const TEST_APP = path.join(PROJECT, "out", "test", "Facilitator.app");
// the release build (out/release-<chip>): its node inspect fuse is off, as Uno's is,
// so playwright cannot drive it; a test starts it through the engine hook (measure/hook.mjs) and
// speaks to it through the test channel
const RELEASE_APP = path.join(PROJECT, "out", `release-${process.arch === "x64" ? "x64" : "arm64"}`, "Facilitator.app");
// the Facilitator Uno build (build:uno), this Mac's chip only
const UNO_APP = path.join(PROJECT, "out", "uno", "Facilitator Uno.app");
const DEV_APP = path.join(PROJECT, "node_modules", "electron", "dist", "Electron.app");
const EVIDENCE = process.env.FACILITATOR_EVIDENCE_DIR ||
  path.join(WORKTREE, "..", "facilitator-internal", "desktop-electron-evidence");

const sleep = ms => new Promise<any>(done => setTimeout(done, ms));

// a driver call with an end: playwright's evaluate calls have none of their own
function within(promise?, ms?, what = "a driver call") {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<any>((resolve, reject) => { timer = setTimeout(() => reject(new Error(`${what} took over ${ms} ms`)), ms); }),
  ]);
}

function executable() {
  return DEV ? path.join(DEV_APP, "Contents", "MacOS", "Electron")
             : path.join(TEST_APP, "Contents", "MacOS", "Facilitator");
}

function bundle() {
  return DEV ? DEV_APP : TEST_APP;
}

// the driver's two debugging ports, FACILITATOR_APP_DEBUG_PORTS as "inspect,devtools":
// the driver asks for port 0 of each, and the last of each flag is the one taken
function debugArgs() {
  const named = (process.env.FACILITATOR_APP_DEBUG_PORTS || "").split(",").map(s => s.trim()).filter(Boolean);
  if (named.length !== 2 || !named.every(p => /^\d+$/.test(p))) return [];
  return [`--inspect=${named[0]}`, `--remote-debugging-port=${named[1]}`];
}

async function launchApp(info?, { env: extra = {}, omit = [], allowNoProfile = false } = {}) {
  const env = { ...info.env, ...(BACKGROUND ? {} : { FACILITATOR_APP_FOREGROUND: "1" }), ...extra };
  for (const name of omit) delete env[name];
  const exe = executable();
  checkLaunch({ env, executable: exe, allowNoProfile });
  return _electron.launch({ executablePath: exe, args: [...debugArgs(), ...(DEV ? [PROJECT] : [])], env,
                            timeout: 30000, acceptDownloads: false });
}

async function waitFor(read?, ok?, timeoutMs?, stepMs = 100) {
  const deadline = Date.now() + timeoutMs;
  let last;
  for (;;) {
    try { last = await read(); } catch (e) { last = e; }
    if (!(last instanceof Error) && ok(last)) return last;
    if (Date.now() > deadline) {
      throw new Error("timed out waiting; last value: " +
        (last instanceof Error ? last.message : JSON.stringify(last)));
    }
    await sleep(stepMs);
  }
}

async function boardPage(app?, origin?, timeoutMs = 30000) {
  return waitFor(() => app.windows().find(p => p.url().startsWith(origin + "/")) || null, p => !!p, timeoutMs, 100);
}

// the status view's page: src/status/status.html in a development launch, and
// Contents/Resources/status.html beside the archive in a packaged one
function statusPage(app?) {
  return app.windows().find(p => /^file:.*\/status\.html(\?|$)/.test(p.url())) || null;
}

// the status view's state and words, or none when it is gone
async function statusView(app?) {
  const state = await within(app.evaluate(() => globalThis.facilitatorTest.statusState()), 5000, "statusState");
  if (state === "none") return { state, text: null };
  const page = statusPage(app);
  const text = page
    ? await within(page.evaluate(() => document.getElementById("words").textContent), 5000, "the status words")
        .catch(() => null)
    : null;
  return { state, text };
}

function logLines(info?, prefix = "desktop-electron-") {
  const dir = info.env.FACILITATOR_LOG_DIR;
  const lines: any[] = [];
  let names: any[] = [];
  try { names = fs.readdirSync(dir).filter(n => n.startsWith(prefix)).sort(); } catch (e) { names = []; }
  for (const name of names)
    for (const raw of fs.readFileSync(path.join(dir, name), "utf8").split("\n"))
      if (raw.trim()) { try { lines.push(JSON.parse(raw)); } catch (e) { /* a half line */ } }
  return lines;
}

function waitForLog(info?, match?, timeoutMs = 30000, since = 0) {
  return waitFor(() => logLines(info).slice(since).find(match) || null, line => !!line, timeoutMs, 100);
}

async function usable(info?, trigger?, sinceMs?, timeoutMs = 60000) {
  return waitForLog(info, l => l.kind === "usable" && l.trigger === trigger && l.epoch_ms >= sinceMs, timeoutMs);
}

// the app's own picture of its board window, as png bytes
async function capture(app?, file?, statusFirst = false) {
  const b64 = await within(app.evaluate(async (electron, first) => {
    const t = globalThis.facilitatorTest;
    const w = t.boardWindow();
    let wc = w.webContents;
    if (first) {
      const views = w.contentView.children || [];
      const top = views[views.length - 1];
      if (top && top.webContents && t.statusState() !== "none") wc = top.webContents;
    }
    const image = await wc.capturePage();
    return image.toPNG().toString("base64");
  }, statusFirst), 15000, "a capture");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(b64, "base64"));
  return file;
}

// a plain listener holding a port, speaking no http, whose connections are tracked
// so closing it never waits on one a client left open
async function holdPort(port?) {
  const net: typeof import("node:net") = require("node:net");
  const sockets = new Set<any>();
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.end("not a board\n");
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return {
    close: () => new Promise<void>(resolve => {
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
      setTimeout(resolve, 2000);
    }),
  };
}

// the pids listening on a port (lsof), for a fixture's own ports only
function listenerPids(port?) {
  const got = spawnSync("/usr/sbin/lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
  return (got.stdout || "").split(/\s+/).filter(w => /^\d+$/.test(w)).map(Number);
}

function alive(pid?) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// processes this fixture caused that outlived their app: its own server, read back
// from the port and its command line, and a guard pointed at its board. only those,
// each by its pid
function stopStrays(info?) {
  const board = info.board;
  const found: any[] = [];
  const ps = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8" });
  for (const line of (ps.stdout || "").split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const args = m[2];
    if (args.endsWith(" " + path.join(board, "app", "server.py")) ||
        (args.includes("board_guard.py") && args.includes("--checkout " + board + " "))) found.push(Number(m[1]));
  }
  for (const pid of found) { try { process.kill(pid, "SIGTERM"); } catch (e) { /* gone */ } }
  return found;
}

// a promise, or null once ms have passed; the timer never outlives the answer, so a
// finished test file is not held open by it
function orNull(promise?, ms?) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise<any>(resolve => { timer = setTimeout(() => resolve(null), ms); }),
  ]);
}

// every app a test closes leaves one line here: whether it ever made itself the
// active app or its window took the focus (a background run never does)
const FOCUS_LEDGER = path.join(EVIDENCE, "runs", "focus-ledger.jsonl");

async function closeApp(app?, info?) {
  let closed = false;
  if (app) {
    try {
      const seen = await orNull(app.evaluate(() => ({ background: globalThis.facilitatorTest.background(),
                                                      ...globalThis.facilitatorTest.focusSeen() })), 3000);
      if (seen) {
        fs.mkdirSync(path.dirname(FOCUS_LEDGER), { recursive: true });
        fs.appendFileSync(FOCUS_LEDGER, JSON.stringify({ t: new Date().toISOString(), test: process.argv[1] ? path.basename(process.argv[1]) : null,
                                                         ...seen }) + "\n");
      }
    } catch (e) { /* the app is gone */ }
    try {
      closed = (await orNull(app.close().then(() => true), 20000)) === true;
    } catch (e) {
      closed = false;
    }
    if (!closed) { try { app.process().kill("SIGKILL"); } catch (e2) { /* gone */ } }
  }
  let strays: any[] = [];
  if (info) {
    await sleep(500);
    strays = stopStrays(info);
    if (strays.length) await sleep(3000);
  }
  return { closed, strays };
}

// a development launch's evidence goes beside the test build's, never over it
function evidenceDir(name?) {
  const dir = path.join(EVIDENCE, "runs", DEV ? name + "-dev" : name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// the fixture's logs and open log, copied where the build can read them
function copyEvidence(info?, name?) {
  const dir = evidenceDir(name);
  const logs = info.env.FACILITATOR_LOG_DIR;
  let names: any[] = [];
  try { names = fs.readdirSync(logs); } catch (e) { names = []; }
  for (const n of names) fs.copyFileSync(path.join(logs, n), path.join(dir, n));
  for (const extra of [info.env.FACILITATOR_APP_OPEN_LOG, path.join(info.fixture, "tailscale-calls.txt"),
                       path.join(info.env.FACILITATOR_APP_PROFILE, "guard-events.jsonl")])
    if (extra && fs.existsSync(extra)) fs.copyFileSync(extra, path.join(dir, path.basename(extra)));
  return dir;
}

// agents never create the account's own profile folder (the downloaded app's): checked around each file
function ownerProfileWatch() {
  const before = ownerProfileExists();
  return {
    check() {
      const now = ownerProfileExists();
      if (now !== before) throw new Error(`the account's own profile folder changed: ${ACCOUNT_PROFILE}`);
    },
  };
}

// a shared probe (desktop/shared/probes/<name>.js), evaluated in the board page as
// the expression it is (E17)
const PROBES = path.join(WORKTREE, "desktop", "shared", "probes");
function probeText(name?) {
  return fs.readFileSync(path.join(PROBES, name + ".js"), "utf8");
}
async function probe(page?, name?, ms = 10000) {
  return within(page.evaluate(probeText(name)), ms, "the " + name + " probe");
}

// the board's agent key as the header its lock asks for (the fixture's board holds the
// lock, as a person's does). read from the fixture's data/agent.key at each call, since
// the board makes the file when it starts. the app's own window needs none of this: it
// gets in with its cookie. With it goes the operator's mark (a nonce of its shape, new
// for each call), since the board takes a listen on a lane only from the operator, which
// the tests' disposable agent clients stand in for
function keyHeaders(info?): Record<string, string> {
  const mark = { "X-Facilitator-Nonce": require("node:crypto").randomBytes(16).toString("hex") };
  try {
    const key = fs.readFileSync(path.join(info.board, "data", "agent.key"), "utf8").trim();
    return key ? { Authorization: "Bearer " + key, ...mark } : mark;
  } catch (e) {
    return mark;
  }
}

// the fixture server's own routes, for the test's disposable clients
async function api(info?, method?, route?, body?, timeoutMs = 30000) {
  const got = await fetch(info.origin + route, { method, body, headers: keyHeaders(info), signal: AbortSignal.timeout(timeoutMs) });
  const text = await got.text();
  let value = null;
  try { value = text ? JSON.parse(text) : null; } catch (e) { value = text; }
  if (!got.ok) throw new Error(`${method} ${route}: ${got.status} ${text.slice(0, 200)}`);
  return value;
}

// the urls the app handed outside instead of opening them (FACILITATOR_APP_OPEN_LOG)
function openLog(info?) {
  try {
    return fs.readFileSync(info.env.FACILITATOR_APP_OPEN_LOG, "utf8").split("\n").filter(Boolean);
  } catch (e) {
    return [];
  }
}

// the page errors and the console errors the driver sees, kept per page
function watchProblems(page?) {
  const problems: any[] = [];
  page.on("pageerror", error => problems.push("pageerror: " + error.message));
  page.on("console", message => { if (message.type() === "error") problems.push("console: " + message.text()); });
  return problems;
}

// the executable started directly, a second time, with the same environment: on a
// running app it reaches the first as second-instance and exits (E12)
async function secondLaunch(info?, timeoutMs = 5000) {
  const { spawn }: typeof import("node:child_process") = require("node:child_process");
  const env = { ...info.env };
  const exe = executable();
  checkLaunch({ env, executable: exe });
  const t = Date.now();
  const child = spawn(exe, DEV ? [PROJECT] : [], { env, stdio: "ignore" });
  const code = await new Promise<any>(resolve => {
    const timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
    child.on("exit", (status, signal) => { clearTimeout(timer); resolve({ status, signal }); });
  });
  if (code.timedOut) { try { child.kill("SIGTERM"); } catch (e) { /* gone */ } }
  return { t, pid: child.pid, exitedMs: code.timedOut ? null : Date.now() - t, ...code };
}

// the window back after the app's own Close: the hook's reopen (open -a) on the test
// build, a second launch on a development launch, whose Electron.app others share
async function reopenWindow(info?) {
  if (DEV) return secondLaunch(info);
  const { pathToFileURL }: typeof import("node:url") = require("node:url");
  const hook = await import(pathToFileURL(path.join(PROJECT, "measure", "hook.mjs")).href);
  return hook.reopen({ profile: info.env.FACILITATOR_APP_PROFILE, bundle: TEST_APP });
}

// whether anyone is at this mac, as the app under test itself reads it (electron's
// powerMonitor): full screen and activation need an awake display, which an idle mac
// turns off. nothing about any other app is asked
function sessionState(app?) {
  return within(app.evaluate(({ powerMonitor }) => ({
    idleState: powerMonitor.getSystemIdleState(60), idleSeconds: powerMonitor.getSystemIdleTime(),
  })), 5000, "the session's idle state");
}

// whether the app under test shows its window without making itself the active app
// (every test run, unless FACILITATOR_APP_FOREGROUND=1)
function background(app?) {
  return within(app.evaluate(() => globalThis.facilitatorTest.background()), 5000, "the background flag");
}

// native full screen through the engine's api, waiting for the app's fullscreen line;
// when it never starts, the error says how long the mac has been idle. a background
// run never goes full screen, which would move the Mac to a space of its own
async function setFullScreen(app?, info?, on?, timeoutMs = 15000) {
  if (await background(app)) throw new Error("native full screen is never entered in a background run");
  const since = logLines(info).length;
  await within(app.evaluate((electron, value) => globalThis.facilitatorTest.boardWindow().setFullScreen(value), on),
               5000, "setFullScreen");
  try {
    return await waitForLog(info, l => l.kind === "fullscreen" && l.entered === on, timeoutMs, since);
  } catch (e) {
    const s = await sessionState(app).catch(() => ({}));
    throw new Error(`native full screen did not ${on ? "start" : "end"} within ${timeoutMs} ms; the mac reads ` +
                    `${s.idleState}, idle for ${s.idleSeconds} s (an idle mac turns its display off)`);
  }
}

// the board window's facts from the main process
function windowFacts(app?) {
  return within(app.evaluate(({ BrowserWindow, screen }) => {
    const w = globalThis.facilitatorTest.boardWindow();
    return {
      windows: BrowserWindow.getAllWindows().length,
      visible: w.isVisible(), minimized: w.isMinimized(), fullScreen: w.isFullScreen(), opacity: w.getOpacity(),
      bounds: w.getBounds(), size: w.getSize(), content: w.getContentSize(), min: w.getMinimumSize(),
      workArea: screen.getDisplayMatching(w.getBounds()).workArea,
      zoom: w.webContents.getZoomFactor(), url: w.webContents.getURL(),
    };
  }), 5000, "the window's facts");
}

const STATUS_ITEM_LAYER = 25;

// the Mac's own list of the windows on the screen that belong to one process (the window
// server's list, read by helpers/onscreen-windows.swift: no title is read, so it needs no
// permission). a macOS leftover of a full-screen exit, a picture of the window, is a window
// of the app's process that no electron call reports, so this is the only way to see it.
// the menu bar's icon is a window of the process too, on layer 25: it is told apart by its
// layer and left out of `windows`, and `all` has every one. swift compiles the script on
// every call (one to three seconds each), so a run that reads the list often names a reader
// compiled once (xcrun swiftc -O -o <file> onscreen-windows.swift) in FACILITATOR_WINDOW_LIST_BIN
function windowsOnScreen(pid?) {
  const compiled = process.env.FACILITATOR_WINDOW_LIST_BIN;
  const run = compiled
    ? spawnSync(compiled, [String(pid)], { encoding: "utf8", timeout: 10000 })
    : spawnSync("/usr/bin/swift", [path.join(__dirname, "onscreen-windows.swift"), String(pid)],
                { encoding: "utf8", timeout: 90000 });
  if (run.status !== 0) {
    throw new Error(`the Mac's window list could not be read (exit ${run.status}): ${String(run.stderr || run.error).slice(0, 400)}`);
  }
  const all: { number: number; layer: number; alpha: number; x: number; y: number; w: number; h: number }[] = JSON.parse(run.stdout);
  return { all, windows: all.filter(w => w.layer !== STATUS_ITEM_LAYER) };
}
// what the app counted of the focus: how often it became the active app and its
// window took the focus; a background run leaves both at zero
function focusSeen(app?) {
  return within(app.evaluate(() => globalThis.facilitatorTest.focusSeen()), 5000, "the focus counts");
}

// the board page muted as soon as the test channel is there, before anything can play
async function muteBoard(app?) {
  await waitFor(() => app.evaluate(() => {
    const t = globalThis.facilitatorTest;
    if (!t) return false;
    t.boardWindow().webContents.setAudioMuted(true);
    return true;
  }), ok => ok, 30000, 20);
}

// a timeline of the board window kept in the main process for ms, test code only and no
// change to the app: a sample each time one of its facts changes (looked at every 4 ms),
// its full screen, show, hide, minimize and restore events, and each call of its hide(),
// which is wrapped for the time and put back after. times are ms from the start
function startTimeline(app?, ms = 3000) {
  return within(app.evaluate((electron, length) => {
    const w = globalThis.facilitatorTest.boardWindow();
    const old = globalThis.__closeTimeline;
    if (old && old.stop) old.stop();
    const t0 = Date.now();
    const tl: any = { t0, samples: [], events: [], hides: [], stopped: false };
    const read = () => ({ visible: w.isVisible(), full: w.isFullScreen(), min: w.isMinimized(), opacity: w.getOpacity(),
                          key: w.isFocused() });
    let last = "";
    const sample = () => {
      if (w.isDestroyed()) return;
      const s = read();
      const k = JSON.stringify(s);
      if (k !== last) { tl.samples.push({ t: Date.now() - t0, ...s }); last = k; }
    };
    const names = ["enter-full-screen", "leave-full-screen", "show", "hide", "minimize", "restore"];
    const handlers = names.map(name => {
      const f = () => tl.events.push({ t: Date.now() - t0, e: name, ...read() });
      w.on(name as any, f);
      return [name, f] as const;
    });
    const own = Object.prototype.hasOwnProperty.call(w, "hide");
    const hide = w.hide;
    w.hide = function (...args) { tl.hides.push({ t: Date.now() - t0, ...read() }); return hide.apply(this, args); };
    sample();
    const timer = setInterval(sample, 4);
    let end = null;
    tl.stop = () => {
      if (tl.stopped) return;
      tl.stopped = true;
      clearInterval(timer);
      clearTimeout(end);
      if (w.isDestroyed()) return;
      for (const [name, f] of handlers) w.removeListener(name as any, f);
      if (own) w.hide = hide; else delete w.hide;
    };
    end = setTimeout(() => tl.stop(), length);
    globalThis.__closeTimeline = tl;
    return t0;
  }, ms), 5000, "the timeline");
}
// the timeline once its time is up
function takeTimeline(app?) {
  return within(app.evaluate(async () => {
    const tl = globalThis.__closeTimeline;
    if (!tl) return null;
    while (!tl.stopped) await new Promise(r => setTimeout(r, 20));
    globalThis.__closeTimeline = null;
    const { stop, ...rest } = tl;
    return rest;
  }), 10000, "the timeline's end");
}

module.exports = { DEV, BACKGROUND, FULL_SCREEN_SKIP, TEST_APP, RELEASE_APP, UNO_APP, DEV_APP, EVIDENCE, executable, bundle, launchApp, waitFor, boardPage, statusPage, statusView, logLines,
                   waitForLog, usable, capture, stopStrays, closeApp, evidenceDir, copyEvidence, ownerProfileWatch,
                   listenerPids, alive, sleep, within, orNull, holdPort, probeText, probe, keyHeaders, api, openLog, watchProblems,
                   secondLaunch, reopenWindow, windowFacts, windowsOnScreen, sessionState, setFullScreen, background, focusSeen,
                   muteBoard, startTimeline, takeTimeline } satisfies Api;
export type Api = { muteBoard: typeof muteBoard; startTimeline: typeof startTimeline; takeTimeline: typeof takeTimeline; keyHeaders: typeof keyHeaders; DEV: typeof DEV; RELEASE_APP: typeof RELEASE_APP; UNO_APP: typeof UNO_APP; BACKGROUND: typeof BACKGROUND; FULL_SCREEN_SKIP: typeof FULL_SCREEN_SKIP; TEST_APP: typeof TEST_APP; DEV_APP: typeof DEV_APP; EVIDENCE: typeof EVIDENCE; executable: typeof executable; bundle: typeof bundle; launchApp: typeof launchApp; waitFor: typeof waitFor; boardPage: typeof boardPage; statusPage: typeof statusPage; statusView: typeof statusView; logLines: typeof logLines; waitForLog: typeof waitForLog; usable: typeof usable; capture: typeof capture; stopStrays: typeof stopStrays; closeApp: typeof closeApp; evidenceDir: typeof evidenceDir; copyEvidence: typeof copyEvidence; ownerProfileWatch: typeof ownerProfileWatch; listenerPids: typeof listenerPids; alive: typeof alive; sleep: typeof sleep; within: typeof within; orNull: typeof orNull; holdPort: typeof holdPort; probeText: typeof probeText; probe: typeof probe; api: typeof api; openLog: typeof openLog; watchProblems: typeof watchProblems; secondLaunch: typeof secondLaunch; reopenWindow: typeof reopenWindow; windowFacts: typeof windowFacts; windowsOnScreen: typeof windowsOnScreen; sessionState: typeof sessionState; setFullScreen: typeof setFullScreen; background: typeof background; focusSeen: typeof focusSeen };
