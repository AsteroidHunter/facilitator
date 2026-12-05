// the first-open setup screen is laid over the status view's startup globe, on a clear view, and its page fades in over the
// globe; once the setup ends well the board starts and the page is told to fade out (board-starts) over the globe, which turns
// until the board's home page has drawn; the screen, clear, stays on top until then and goes first, and the globe next, which
// leaves the board's page, so that the window is never a still or empty page between the two, and never a cut. what runs here is
// the app's own code, in a vm with stand-ins for electron and the shells: src/setup-view.js, src/status-view.js,
// src/usable.js (the clock that says the page is usable), and the pieces of src/main.js that join them (read as text and
// run), over a window that keeps the order of its views, so that what is on top at every moment can be read. the failure
// cases: the board refusing to start or its page not loading (the status view's error), the page never becoming usable, a
// board that says nothing, and a launch after the setup. no Electron is started and no window opens
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");

const SRC = path.join(__dirname, "..", "..", "src");
type Fake = any;
const MAIN = fs.readFileSync(path.join(SRC, "main.js"), "utf8");
function between(start: string, end: string) {
  const a = MAIN.indexOf(start), b = MAIN.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return MAIN.slice(a, b);
}
const tick = (ms = 10) => new Promise(done => setTimeout(done, ms));

function load(file: string, modules: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const module: Fake = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, file), "utf8"), {
    require: (name: string) => modules[name] ?? require(name), module, exports: module.exports, __dirname: SRC,
    process, setTimeout, clearTimeout, Error, String, Number, JSON, Object, Promise, Array, URL, ...globals,
  });
  return module.exports;
}

// the window: its child views in the order Electron lays them (one added again goes on top), and what is on top after
// every change after the first view. "board" is the board's own page, under every view
function windowOf() {
  const stack: Fake[] = [];
  const tops: string[] = [];
  const top = () => (stack.length ? stack[stack.length - 1].name : "board");
  const note = () => { if (tops[tops.length - 1] !== top()) tops.push(top()); };
  const win: Fake = {
    on() {}, isDestroyed: () => false, getContentSize: () => [900, 700],
    contentView: {
      addChildView(view: Fake) { const at = stack.indexOf(view); if (at >= 0) stack.splice(at, 1); stack.push(view); note(); },
      removeChildView(view: Fake) { const at = stack.indexOf(view); if (at >= 0) stack.splice(at, 1); note(); },
    },
  };
  return { win, stack, tops, top };
}

// both views over one window, the status view first as the window makes it, the setup screen laid over it as the first
// open does. the status page loads when its loadFile settles (loadMs)
function screens({ loadMs = 5, waitMs = undefined as number | undefined, hookStatus = true } = {}) {
  const w = windowOf();
  const log: Fake[] = [];
  const done: string[] = [];
  const shown: { state: string }[] = [];
  const backgrounds: { view: string; colour: string }[] = [];
  // what each view's page was sent, by the view's name
  const told: Record<string, string[]> = { status: [], setup: [] };
  const handlers = new Map<string, Function>();
  let shellHooks: Fake = null;
  const page = (name: string) => ({
    setWindowOpenHandler() {}, on() {}, once() {}, isDestroyed: () => false, close() {}, reload() {}, focus() {},
    send: (channel: string, message: Fake) => told[name].push(message.type),
    loadFile: async (file: string, options: Fake) => { if (name === "status") { await tick(loadMs); shown.push({ state: options.query.state }); } },
  });
  const viewClass = (name: string) => class { name = name; webContents = page(name); setBackgroundColor(colour: string) { backgrounds.push({ view: name, colour }); } setBounds() {} };
  const ipc = { handle: (n: string, f: Function) => handlers.set(n, f), on: (n: string, f: Function) => handlers.set(n, f) };
  const { StatusView } = load("status-view.js", {
    electron: { WebContentsView: viewClass("status"), app: { isPackaged: false }, ipcMain: ipc },
    "./pure/window-options": { PAPER: "#F5F4F1" },
  }, { __dirname: "/app/src", process: { resourcesPath: "/app/Resources", env: {} } });
  class FakeShells {
    constructor(options: Fake) { shellHooks = options; }
    startSetup() { return { id: 7 }; }
    startPhone() { return { id: 8 }; }
    write() { return true; }
    resize() { return true; }
    end() { return Promise.resolve(); }
    endAll() { return Promise.resolve({ ended: 0, left: 0 }); }
    endAllNow() {}
  }
  const { SetupView } = load("setup-view.js", {
    electron: { WebContentsView: viewClass("setup"), app: { isPackaged: false, getSystemLocale: () => "en-US" }, ipcMain: ipc },
    "./shells": { Shells: FakeShells }, "./pure/window-options": { PAPER: "#F5F4F1" },
    "./pure/setup": require("../../src/pure/setup"), "./pure/board-folder": require("../../src/pure/board-folder"),
    "./setup-sign-in": require("../../src/setup-sign-in"),
  }, { __dirname: "/app/src" });
  // main.js's own line that makes the status view, run as it stands, with the setup screen it names
  const main: Fake = vm.createContext({ StatusView, w: w.win, reports: null, setup: null });
  if (hookStatus) vm.runInContext(between("status = new StatusView(", "// the page's Share"), main);
  else main.status = new StatusView(w.win, null);
  const status = main.status;
  // main.js's own setupDone, run as it stands over what it reads (the marker is there already, as after a move): what it writes
  // down, and the board it starts
  const mainLog: Fake[] = [];
  Object.assign(main, { fs: { existsSync: () => true }, path, config: { folder: "/board" }, log: (line: Fake) => mainLog.push(line),
                        homeOnce: false, startBoard: () => done.push("board starts"), JSON, Date, String, Error });
  vm.runInContext(between("function setupDone() {", "// the environment the board's operator is started with"), main);
  const view = new SetupView(w.win, { folder: "/board", version: "0.0.0", log: (line: Fake) => log.push(line), onDone: () => main.setupDone(),
                                      openOutside() {}, ...(waitMs === undefined ? {} : { waitMs }) });
  main.setup = view;
  return { w, view, status, main, log, mainLog, done, shown, backgrounds, told, handlers, exit: (code: number, id = 7) => shellHooks.onExit(id, code, 0) };
}

// the window as the first open leaves it when the board has not yet started: the status view's startup globe under the setup
// screen, which has started the installer
async function setupRunning(options: Parameters<typeof screens>[0] = {}) {
  const s = screens(options);
  await s.status.show("starting", "Starting the board");
  await s.view.show();
  s.handlers.get("facilitator-setup-start")!({ sender: s.view.webContents() }, { cols: 80, rows: 24 });
  assert.equal(s.view.facts().running, true);
  return s;
}

// main.js's usable clock, as main.js makes it, over the real clock (src/usable.js) and a page whose probe says true once
// `page.drawn` is set (at once with drawn: true); the clock's time is made to jump by `jump` ms at each reading, so that its
// 60 s give-up comes in two polls
function clockOf(s: ReturnType<typeof screens>, { drawn = false, jump = 0 } = {}) {
  const page = { drawn };
  let polls = 0;
  let now = 1000;
  const fakeDate = { now: () => (now += jump) };
  const { createClock } = load("usable.js", {}, {
    Date: fakeDate, performance: { timeOrigin: 0 }, setTimeout: (f: () => void) => { if (polls < 500) setTimeout(f, 1); },
  });
  const frame = { executeJavaScript: async () => { polls += 1; return page.drawn; } };
  const c: Fake = vm.createContext({
    createClock, boardWindow: { alive: () => true }, w: { isVisible: () => true, webContents: { isDestroyed: () => false, mainFrame: frame, focus() {} } },
    usableText: "true", log: () => {}, status: s.status, setup: s.view, background: false, quietStart: false,
  });
  vm.runInContext(between("clock = createClock({", "if (origin) {"), c);
  return { clock: c.clock, polls: () => polls, page };
}

test("the installer ending well starts the board and fades the setup screen out over the globe, under it", async () => {
  const s = await setupRunning();
  assert.deepEqual(s.w.tops, ["status", "setup"]);
  // the screen's view is clear, so the globe under it shows through its page as the page fades in, and again as it fades out
  assert.deepEqual(s.backgrounds.filter((b: Fake) => b.view === "setup").map((b: Fake) => b.colour), ["#00000000"]);
  assert.deepEqual(s.told.setup, ["clear"], "the page was told something more than the run's start before the installer ended");
  s.exit(0);
  await tick();
  assert.deepEqual(s.done, ["board starts"]);
  assert.deepEqual(s.mainLog.map((l: Fake) => l.event), ["done"]);
  // the page is told to fade out as the board starts, once, and that is all it is told: the box keeps its own last lines as it goes
  assert.deepEqual(s.told.setup, ["clear", "board-starts"]);
  // the screen stays where it was, on top and clear, and the globe that has been turning under it since the window opened is
  // what the window shows: no view is moved, so nothing is cut in a single frame
  assert.equal(s.view.facts().shown, true, "the screen went when the installer ended");
  assert.equal(s.status.state, "starting");
  assert.deepEqual(s.w.tops, ["status", "setup"]);
  assert.deepEqual(s.w.stack.map((v: Fake) => v.name), ["status", "setup"]);
  assert.deepEqual(s.log.map((l: Fake) => l.event), ["shown", "started", "ended"]);
  // the globe's page is the status view's own, reloaded by nothing
  assert.deepEqual(s.shown, [{ state: "starting" }]);
});

test("the last sign-in done writes the ready lines, starts the board and fades the screen out the same way", async () => {
  const s = await setupRunning();
  const sent: Fake[] = [];
  s.view.send = (message: Fake) => sent.push(message);
  s.view.signedIn();
  await tick();
  // the ready lines first, then the fade, as the board starts
  assert.deepEqual(sent.map(m => m.type), ["data", "board-starts"]);
  assert.match(sent[0].text, /Facilitator is ready!\r\n\r\nStarting the board\r\n$/);
  assert.deepEqual(s.done, ["board starts"]);
  assert.equal(s.view.facts().shown, true);
  assert.deepEqual(s.w.tops, ["status", "setup"]);
});

test("the globe is white from before its page paints, and a refusal's page is the paper, as it was", async () => {
  const s = screens();
  await s.status.show("starting", "Starting the board");
  await s.status.show("error", "The board could not start.", () => {});
  await s.status.show("starting", "Starting the board");
  assert.deepEqual(s.backgrounds.map((b: Fake) => b.colour), ["#FFFFFF", "#F5F4F1", "#FFFFFF"]);
  assert.deepEqual(s.shown.map((x: Fake) => x.state), ["starting", "error", "starting"]);
});

test("the screen goes when the board's home page has drawn: the faded screen first, the globe next, the board's page is what is left", async () => {
  const s = await setupRunning();
  s.exit(0);
  await tick();
  const { clock, polls, page } = clockOf(s);
  clock.start("launch");
  // the page is not usable yet, however long that takes: the faded screen, clear, is still over the globe, and nothing moves
  await tick(60);
  assert.ok(polls() > 3, "the clock did not poll");
  assert.deepEqual(s.w.tops, ["status", "setup"]);
  assert.equal(s.status.state, "starting");
  page.drawn = true;
  await tick(60);
  assert.equal(s.w.top(), "board");
  // the order the views went: the setup screen, faded out and clear, first, then the globe, in one turn of the app's loop, which
  // leaves the board's page and its own curtain's fade; the screen never came back over the globe
  assert.deepEqual(s.w.tops, ["status", "setup", "status", "board"]);
  assert.deepEqual(s.told.setup, ["clear", "board-starts"]);
  assert.equal(s.view.facts().shown, false);
  assert.equal(s.status.state, "none");
  assert.deepEqual(s.log.map((l: Fake) => l.event), ["shown", "started", "ended", "released"]);
  assert.equal(s.log.at(-1).why, "drawn");
});

test("a board that refuses to start shows its error and the screen goes once the error page has loaded", async () => {
  const s = await setupRunning({ loadMs: 20 });
  s.exit(0);
  await tick();
  // the guard's refusal: the status view shows the error, as main.js does (status.show("error", ...))
  const shown = s.status.show("error", "The board could not start.", () => {});
  // the faded screen is still over it, clear, until the error page has loaded
  assert.equal(s.w.top(), "setup");
  assert.equal(s.view.facts().shown, true, "the screen went before the error page had loaded");
  await shown;
  await tick();
  assert.equal(s.w.top(), "status");
  assert.equal(s.status.state, "error");
  assert.equal(s.view.facts().shown, false);
  assert.deepEqual(s.w.tops, ["status", "setup", "status"]);
  assert.equal(s.log.at(-1).why, "error");
  // Try again puts the globe up again and the page that follows is the usual one: the screen does not come back
  await s.status.show("starting", "Starting the board");
  assert.equal(s.w.top(), "status");
  assert.equal(s.view.facts().shown, false);
  assert.equal(s.backgrounds.at(-1)!.colour, "#FFFFFF");
  const { clock } = clockOf(s, { drawn: true });
  clock.start("launch");
  await tick(30);
  assert.equal(s.w.top(), "board");
  assert.deepEqual(s.w.tops, ["status", "setup", "status", "board"]);
});

test("every error of the status view puts the screen away: a page that did not load, stopped, or was turned away", async () => {
  for (const text of ["The board page did not load.", "The board page stopped.", "Facilitator could not set up the board's Python."]) {
    const s = await setupRunning();
    s.exit(0);
    await tick();
    await s.status.show("error", text, () => {}, undefined, "", { step: "x", reason: text, error: "e" });
    await tick();
    assert.equal(s.view.facts().shown, false, text);
    assert.equal(s.w.top(), "status", text);
  }
  // main.js hands the status view the call that does it, and every one of its own errors goes through show()
  assert.match(MAIN, /status = new StatusView\(w, reports, \(\) => \{ if \(setup\) setup\.release\("error"\); \}\);/);
  assert.equal((MAIN.match(/new StatusView\(/g) || []).length, 1);
});

test("a page that never becomes usable ends the wait as the status page's does: the screen goes at the clock's 60 s give-up", async () => {
  const s = await setupRunning();
  s.exit(0);
  await tick();
  // each reading of the time moves it 25 s: the clock gives up at its second poll
  const { clock, polls } = clockOf(s, { jump: 25000 });
  clock.start("launch");
  await tick(60);
  assert.ok(polls() >= 1);
  assert.equal(s.view.facts().shown, false);
  assert.equal(s.w.top(), "board");
  assert.equal(s.log.at(-1).why, "not-usable");
});

test("a board that says nothing does not hold the screen for ever: after the longest wait it goes, and the globe is what the window shows", async () => {
  const s = await setupRunning({ waitMs: 40 });
  s.exit(0);
  await tick();
  assert.equal(s.view.facts().shown, true);
  await tick(20);
  assert.equal(s.view.facts().shown, true, "gave up too early");
  await tick(60);
  assert.equal(s.view.facts().shown, false);
  assert.equal(s.w.top(), "status");
  assert.equal(s.status.state, "starting");
  assert.equal(s.log.at(-1).why, "gave-up");
  // the screen, faded out and clear, went; the globe it showed through is what is left
  assert.deepEqual(s.w.tops, ["status", "setup", "status"], "the screen came back on top, or the window changed when it went");
  // and the page's own usable, later, is the ordinary one
  const { clock } = clockOf(s, { drawn: true });
  clock.start("launch");
  await tick(30);
  assert.equal(s.w.top(), "board");
  assert.equal(s.log.filter((l: Fake) => l.event === "released").length, 1, "released twice");
});

test("the screen is released once, and the wait's timer does not outlive it", async () => {
  const s = await setupRunning({ waitMs: 40 });
  s.exit(0);
  await tick();
  s.view.release("drawn");
  s.view.release("error");
  s.view.release("not-usable");
  assert.equal(s.log.filter((l: Fake) => l.event === "released").length, 1);
  assert.equal(s.view.waitTimer, null);
  await tick(70);
  assert.equal(s.log.filter((l: Fake) => l.event === "released").length, 1, "the timer fired after the release");
});

test("nothing is released that is not waiting for the board: the installer's questions, a stopped installer, the phone's box", async () => {
  // an error shown while the installer still runs leaves its box, and the questions in it, where they are
  const s = await setupRunning();
  await s.status.show("error", "The board page did not load.", () => {});
  await tick();
  assert.equal(s.view.facts().shown, true);
  assert.equal(s.w.top(), "setup");
  s.view.release("drawn");
  s.view.release("not-usable");
  assert.equal(s.view.facts().shown, true);
  // an installer that stopped keeps its box with Try again, and the board is not started
  s.exit(1);
  await tick();
  assert.deepEqual(s.done, []);
  assert.equal(s.view.facts().shown, true);
  assert.notEqual(s.view.facts().button, null);
  s.view.release("drawn");
  assert.equal(s.view.facts().shown, true);
  // the phone's box is never held for the board: it is the person's to put away
  const p = screens();
  await p.view.show(true);
  p.handlers.get("facilitator-setup-start")!({ sender: p.view.webContents() }, { cols: 80, rows: 24 });
  p.exit(0, 8);
  await tick();
  assert.deepEqual(p.done, [], "the phone's steps started the board");
  p.view.release("drawn");
  p.view.release("error");
  assert.equal(p.view.facts().shown, true);
});

test("a screen that waits for the board does not run the installer again, whatever its page asks", async () => {
  const s = await setupRunning();
  s.exit(0);
  await tick();
  const starts: number[] = [];
  s.view.run = () => starts.push(1);
  s.handlers.get("facilitator-setup-start")!({ sender: s.view.webContents() }, { cols: 80, rows: 24 });
  s.handlers.get("facilitator-setup-reload")!({ sender: s.view.webContents() });
  s.handlers.get("facilitator-setup-again")!({ sender: s.view.webContents() }, { cols: 80, rows: 24 });
  assert.deepEqual(starts, []);
});

test("a launch after the setup is as it was: no screen, and the status view and the clock work without one", async () => {
  const s = screens();
  s.main.setup = null;
  await s.status.show("starting", "Starting the board");
  assert.deepEqual(s.w.tops, ["status"]);
  // an error and a usable page, with no setup screen made at all
  await s.status.show("error", "The board could not start.", () => {});
  await tick();
  await s.status.show("starting", "Starting the board");
  const { clock } = clockOf({ ...s, view: null } as Fake, { drawn: true });
  clock.start("launch");
  await tick(30);
  assert.equal(s.w.top(), "board");
  assert.equal(s.status.state, "none");
  assert.deepEqual(s.w.tops, ["status", "board"]);
});

test("a setup screen that has been put away is not released again by a later page of the board", async () => {
  const s = await setupRunning();
  s.exit(0);
  await tick();
  s.view.release("drawn");
  assert.equal(s.view.facts().shown, false);
  const logged = s.log.length;
  // a later error or a reload's usable page, as on any launch
  await s.status.show("error", "The board page stopped.", () => {});
  await tick();
  s.view.release("error");
  s.view.release("drawn");
  assert.equal(s.log.length, logged);
  // the phone's box can open again
  await s.view.show(true);
  assert.equal(s.view.facts().shown, true);
  assert.equal(s.view.facts().phone, true);
});

test("a test run's hold keeps the finished screen on show before the board starts, and the screen stays after it", async () => {
  const before = { profile: process.env.FACILITATOR_APP_PROFILE, hold: process.env.FACILITATOR_APP_SETUP_HOLD_MS };
  process.env.FACILITATOR_APP_PROFILE = "test";
  process.env.FACILITATOR_APP_SETUP_HOLD_MS = "60";
  try {
    const s = await setupRunning();
    s.exit(0);
    await tick(20);
    assert.deepEqual(s.done, [], "the board started before the hold ended");
    assert.equal(s.view.facts().shown, true);
    await tick(80);
    assert.deepEqual(s.done, ["board starts"]);
    assert.equal(s.view.facts().shown, true, "the hold's end took the screen away");
  } finally {
    for (const [name, value] of [["FACILITATOR_APP_PROFILE", before.profile], ["FACILITATOR_APP_SETUP_HOLD_MS", before.hold]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test("main.js wires the clock's two ends and nothing else to the screen, the screen is told to fade out as the board starts, and its own words are the installer's", () => {
  const wired = between("clock = createClock({", "if (origin) {");
  assert.match(wired, /onUsable: \(\) => \{[^}]*setup\.release\("drawn"\)/s);
  assert.match(wired, /onGiveUp: \(\) => \{[^}]*setup\.release\("not-usable"\)/s);
  // at both ends the screen goes before the globe does, so the window is never the screen again for a frame
  assert.match(wired, /setup\.release\("drawn"\);\s*if \(status!?\.state === "starting"\) status!?\.hide\(\);/);
  assert.match(wired, /setup\.release\("not-usable"\);\s*if \(status!?\.state === "starting"\) status!?\.hide\(\);/);
  // the screen's one call from main.js, and the setup's end
  assert.equal((MAIN.match(/setup\.release\(/g) || []).length, 3);
  // no view is moved over another as the board starts: the screen fades out where it is, over the globe, told so before the
  // board is started (setup-view.js boardStarts)
  assert.doesNotMatch(MAIN, /\.raise\(/);
  assert.match(between("function setupDone() {", "// the environment the board's operator is started with"), /if \(moved\) homeOnce = true;\s*startBoard\(\);/);
  const view = fs.readFileSync(path.join(SRC, "setup-view.js"), "utf8");
  assert.match(view, /boardStarts\(\) \{[^}]*this\.send\(\{ type: "board-starts" \}\);\s*this\.onDone\(\);/s);
  // no new words: the installer's own last line is the one the screen stays on
  const install = fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "install.sh"), "utf8");
  assert.ok(install.includes("printf 'Starting the board\\n'"));
});
