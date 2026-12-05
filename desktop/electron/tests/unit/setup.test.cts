// the two decisions of the first-open setup (ts/pure/setup.ts): what the installer's end
// means, and when a release build moves itself into Applications; the board's first
// page after the setup moved in a board set up earlier, which is asked to open on home
// (main.js's own setupDone, boardPage and commit, run in a vm); and, in a vm too, the
// setup page that could not start, the plan pages its box opens, the Python the
// installer is handed, and the raw line of a step that failed without saying why, in the
// status view
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { setupOutcome, setupReport, BUTTONS, LINKS, movesToApplications, SIGN_IN_LAYOUT, SIGN_IN_WORDS, SIGN_IN_HOSTS, isSignInAddress,
        signInLine, installLine }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");

test("exit 0 starts the board, exit 3 is Check again, exit 4 is the sign-in, every other end is Try again", () => {
  assert.equal(setupOutcome(0), "done");
  assert.equal(setupOutcome(3), "check-again");
  assert.equal(setupOutcome(4), "sign-in");
  for (const code of [1, 2, 5, 130, 127, 255, null, undefined]) assert.equal(setupOutcome(code), "try-again", String(code));
  assert.deepEqual(BUTTONS, { "check-again": "Check again", "try-again": "Try again" });
  // the sign-in has no button of the installer's and nothing to report
  assert.equal(setupReport("4. Signing in\n─────────────\nSign in so Facilitator can start your agents.\n", 4), null);
});

test("the sign-in box's constants are in one object and its words in one table", () => {
  assert.deepEqual(SIGN_IN_LAYOUT, { PAIR_GAP_PX: 24, SLIDE_MS: 300, SLIDE_EASE: "cubic-bezier(0.25, 1, 0.5, 1)", ENTER_FROM: "right-edge",
                                     FADE_MS: 160, PAIR_MIN_BOX_PX: 420, DONE_HOLD_MS: 1200,
                                     // the box itself, which setup and Settings' row both draw, and the row's own
                                     BAR_PX: 60, BOX_PAD: { top: 6, side: 18, foot: 16 }, FADE_UNDER_BAR_PX: 12,
                                     ROW_GAP_PX: 16, ROW_BOX_SHARE: 0.52, ROW_MIN_BOX_PX: 186, SCROLL_MARGIN_PX: 14 });
  // the drafts, every one the app writes (the installer's own two are in install.sh)
  assert.equal(SIGN_IN_WORDS.signedIn("Claude Code"), "✓ Signed in to Claude Code.");
  assert.equal(SIGN_IN_WORDS.signedIn("Codex"), "✓ Signed in to Codex.");
  assert.equal(SIGN_IN_WORDS.wentOn("Claude Code"), "⊘ Going on without Claude Code.");
  assert.equal(SIGN_IN_WORDS.ready, "✦ Facilitator is ready!");
  assert.equal(SIGN_IN_WORDS.starting, "Starting the board");
  assert.equal(SIGN_IN_WORDS.couldNotStart, "⚠ Facilitator could not start the sign-in.");
  assert.equal(SIGN_IN_WORDS.title("Codex"), "Sign in to Codex");
  assert.equal(SIGN_IN_WORDS.waiting.claude, "Your browser opens a sign-in page. Sign in with your Claude account, then come back here.");
  assert.equal(SIGN_IN_WORDS.waiting.codex, "Your browser opens a sign-in page. Sign in with your ChatGPT account, then come back here.");
  assert.equal(SIGN_IN_WORDS.freePlan, "Claude Code needs a paid Claude plan, Pro or higher.");
  assert.equal(SIGN_IN_WORDS.failure.notYet("Codex"), "Codex is not signed in yet.");
  assert.equal(SIGN_IN_WORDS.failure.stopped, "Sign-in stopped.");
  assert.equal(SIGN_IN_WORDS.failure.codexApiKey, "Codex is signed in with an API key. Facilitator needs your ChatGPT account.");
  assert.equal(SIGN_IN_WORDS.failure.claudeOtherWay, "Claude Code is signed in without a Claude plan. Facilitator needs your Claude account with a paid plan.");
  assert.equal(SIGN_IN_WORDS.failure.codexOtherWay, "Codex is signed in another way. Facilitator needs your ChatGPT account.");
  assert.equal(SIGN_IN_WORDS.failure.unread, "Facilitator could not check the sign-in.");
  assert.equal(SIGN_IN_WORDS.failure.notStarted, "The sign-in could not start.");
  assert.equal(SIGN_IN_WORDS.openAgain, "Open the page again");
  // the x in the bar of Settings' box, read aloud (a draft)
  assert.equal(SIGN_IN_WORDS.close, "Close the sign-in");
  assert.equal(SIGN_IN_WORDS.tryAgain, BUTTONS["try-again"]);
  // after a failure where another chosen agent remains: the question and its two answers
  assert.equal(SIGN_IN_WORDS.continueWithout("Claude Code"), "Would you like to continue without Claude Code?");
  assert.equal(SIGN_IN_WORDS.continueWithout("Codex"), "Would you like to continue without Codex?");
  assert.equal(SIGN_IN_WORDS.yes, "Yes");
  assert.equal(SIGN_IN_WORDS.no, "No");
  assert.equal("goOn" in SIGN_IN_WORDS, false, "the question replaces the go-on-without button");
});

test("which failure line the box shows follows the operator's read, and the exit only says the person stopped it", () => {
  const line = (state: string, name = "claude", code: number | null = 1, signal = 0) => signInLine(state, name, name === "claude" ? "Claude Code" : "Codex", code, signal);
  assert.equal(line("signed-out"), "Claude Code is not signed in yet.");
  assert.equal(line("signed-out", "codex"), "Codex is not signed in yet.");
  assert.equal(line("signed-out", "claude", 130), "Sign-in stopped.");
  assert.equal(line("signed-out", "claude", 1, 2), "Sign-in stopped.");
  assert.equal(line("signed-out", "claude", null, 2), "Sign-in stopped.");
  assert.equal(line("api-key", "codex", 0), SIGN_IN_WORDS.failure.codexApiKey);
  assert.equal(line("other-way", "claude", 0), SIGN_IN_WORDS.failure.claudeOtherWay);
  assert.equal(line("other-way", "codex", 0), SIGN_IN_WORDS.failure.codexOtherWay);
  assert.equal(line("unread", "claude", 0), SIGN_IN_WORDS.failure.unread);
  // a stopped program whose sign-in is read some other way is told by the read
  assert.equal(line("other-way", "claude", 130), SIGN_IN_WORDS.failure.claudeOtherWay);
  assert.equal(line("unread", "codex", 130), SIGN_IN_WORDS.failure.unread);
});

test("only https addresses on the four sign-in hosts, with no user name or port, are opened for a sign-in", () => {
  assert.deepEqual(SIGN_IN_HOSTS, ["claude.com", "claude.ai", "platform.claude.com", "auth.openai.com"]);
  for (const host of SIGN_IN_HOSTS) {
    assert.equal(isSignInAddress(`https://${host}/oauth/authorize?code=true&state=abc`), true, host);
    assert.equal(isSignInAddress(`https://${host}`), true, host);
  }
  for (const url of ["http://claude.com/x", "https://claude.com.example.org/x", "https://evilclaude.com/x", "https://example.com/claude.com",
                     "https://claude.com@example.org/x", "https://user@claude.com/x", "https://user:pw@claude.com/x", "https://claude.com:8443/x",
                     "https://claude.com:443@evil.example/x", "https://sub.claude.com/x", "https://auth.openai.com.evil.test/x", "https://claude.com./x",
                     "file:///etc/passwd", "javascript:alert(1)", "claude.com", "", "https://", "ftp://claude.com/x",
                     "https://code.claude.com/docs/en/setup", LINKS[1]]) assert.equal(isSignInAddress(url), false, url);
  for (const value of [undefined, null, 42, {}, ["https://claude.com/"]]) assert.equal(isSignInAddress(value), false, String(value));
});

test("the app's lines in the install box carry the installer's colour on their mark and end with a line end", () => {
  assert.equal(installLine("✓ Signed in to Codex."), "\x1b[32m✓\x1b[0m Signed in to Codex.\r\n");
  assert.equal(installLine("✦ Facilitator is ready!"), "\x1b[32m✦\x1b[0m Facilitator is ready!\r\n");
  assert.equal(installLine("⊘ Going on without Codex."), "\x1b[2m⊘\x1b[0m Going on without Codex.\r\n");
  assert.equal(installLine("Starting the board"), "Starting the board\r\n");
  assert.equal(installLine("⚠ Facilitator could not start the sign-in."), "⚠ Facilitator could not start the sign-in.\r\n");
});

test("only a release build, outside a test run and outside Applications, moves itself", () => {
  const yes = { layout: "app", testRun: false, inApplications: false };
  assert.equal(movesToApplications(yes), true);
  assert.equal(movesToApplications({ ...yes, inApplications: true }), false);
  assert.equal(movesToApplications({ ...yes, testRun: true }), false);
  for (const layout of ["uno", null]) assert.equal(movesToApplications({ ...yes, layout }), false, String(layout));
});

test("the test channel's setup verb takes state, type, lines and again, and for the sign-in box type, lines, press, yes, no and places", () => {
  assert.deepEqual(parseCommand('{"do":"setup"}'), { verb: "setup", op: "state" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"type","text":"y"}'), { verb: "setup", op: "type", text: "y" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"lines"}'), { verb: "setup", op: "lines" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"signin-type","text":"\\r"}'), { verb: "setup", op: "signin-type", text: "\r" });
  for (const op of ["signin-lines", "signin-press", "signin-yes", "signin-no", "places", "again"]) assert.deepEqual(parseCommand(`{"do":"setup","op":"${op}"}`), { verb: "setup", op }, op);
  assert.ok(parseCommand('{"do":"setup","op":"signin-skip"}').error, "the go-on-without button is gone");
  assert.ok(parseCommand('{"do":"setup","op":"signin-type"}').error);
  assert.ok(parseCommand('{"do":"setup","op":"type"}').error);
  assert.ok(parseCommand('{"do":"setup","op":"boom"}').error);
  assert.deepEqual(parseCommand('{"do":"capture","path":"/tmp/a.png","view":"setup"}'), { verb: "capture", path: "/tmp/a.png", view: "setup" });
});

const MAIN = fs.readFileSync(path.join(__dirname, "..", "..", "src", "main.js"), "utf8");
function between(start: string, end: string) {
  const a = MAIN.indexOf(start), b = MAIN.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return MAIN.slice(a, b);
}

test("a board the setup moved in asks for home at its first page, and the pages after it do not", () => {
  // the setup ends well: the move wrote the setup marker itself, or the setup's own steps ran
  const ended = (moved: boolean) => {
    const pages: string[] = [];
    const c = vm.createContext({
      origin: "http://127.0.0.1:8877", homeOnce: false, leaving: false, lockRetries: 1, config: { folder: "/board" },
      path, JSON, Date, Error, String, fs: { existsSync: () => moved, writeFileSync() {} }, log() {},
      startBoard() { pages.push(vm.runInContext("boardPage()", c)); },
    });
    vm.runInContext(between("function boardPage() {", "// the board's lock turned the window away"), c);
    vm.runInContext(between("function setupDone() {", "function startBoard() {"), c);
    vm.runInContext("setupDone()", c);
    return { c, pages };
  };
  const moved = ended(true);
  assert.deepEqual(moved.pages, ["http://127.0.0.1:8877/?home"]);
  // the page committing at the board's address ends the ask: a reload, a restart and the
  // next open are the board's plain page
  const commit: (event: null, url: string) => void = vm.runInContext(
    "(" + between('wc.on("did-navigate", ', "const trigger = triggerFor").slice('wc.on("did-navigate", '.length) + "})", moved.c);
  commit(null, "http://127.0.0.1:8877/?home");
  assert.equal(vm.runInContext("boardPage()", moved.c), "http://127.0.0.1:8877/");
  // the setup's own steps, with no board moved in, open the board as before
  assert.deepEqual(ended(false).pages, ["http://127.0.0.1:8877/"]);
  // every load of the board's page before it commits asks the same: the first, the one
  // after the lock turned the window away, and the retries of one that failed
  for (const [start, end] of [["async function loadBoard(", "function leaveWhy()"],
                              ['wc.on("did-fail-load"', 'wc.on("render-process-gone"']]) {
    const part = between(start, end);
    assert.match(part, /boardPage\(\)/, start);
    assert.doesNotMatch(part, /load(URL)?\(origin \+ "\/"\)/, start);
  }
});

// the pages' own scripts, run in a vm on a few stand-in elements: nothing is drawn and no
// window opens
const SRC = path.join(__dirname, "..", "..", "src");
function fakeElement(id: string): any {
  const clicks: Function[] = [];
  return { id, textContent: "", hidden: true, disabled: false, href: "", src: "", onload: null, onerror: null, classList: fakeClasses(),
           addEventListener(type: string, listen: Function) { if (type === "click") clicks.push(listen); }, removeEventListener() {},
           click() { for (const listen of clicks) listen(); } };
}
// an element's class list, with the names it holds
function fakeClasses() {
  const names = new Set<string>();
  return { names, add: (...n: string[]) => n.forEach(x => names.add(x)), remove: (...n: string[]) => n.forEach(x => names.delete(x)),
           contains: (n: string) => names.has(n), toggle: (n: string, on?: boolean) => { const want = on ?? !names.has(n); if (want) names.add(n); else names.delete(n); return want; } };
}

// the page's two scripts in one context, the shared box's first, as setup.html loads them
function runSetupPage(context: Record<string, unknown>) {
  const c = vm.createContext(context);
  for (const name of ["sign-in-box.js", "setup.js"]) vm.runInContext(fs.readFileSync(path.join(SRC, "setup", name), "utf8"), c);
}

// setup.js on a page whose xterm.js does not load: the order of the box's parts after it gave up
async function notStarted() {
  const boxwrap: any[] = [];
  const els: Record<string, any> = {};
  for (const id of ["homeversion", "xtermcss", "boxwrap", "term", "action", "again"]) els[id] = fakeElement(id);
  boxwrap.push(els.term, els.action);
  els.action.before = (node: any) => boxwrap.splice(boxwrap.indexOf(els.action), 0, node);
  const calls: string[] = [];
  const bridge = { start: () => calls.push("start"), write() {}, resize() {}, again: () => calls.push("again"),
                   reload: () => calls.push("reload"), open: (url: string) => calls.push("open " + url), on() {} };
  const root = { classList: fakeClasses() };
  const document = {
    documentElement: root,
    getElementById: (id: string) => els[id],
    createElement: (tag: string) => fakeElement(tag),
    head: { appendChild: (script: any) => setTimeout(() => script.onerror()) },
  };
  runSetupPage({
    document, location: { search: "?vendor=/nowhere&version=v0.0.0" }, URLSearchParams, setTimeout, clearTimeout,
    window: { facilitatorSetup: bridge }, Promise, Error,
  });
  await new Promise(done => setTimeout(done, 20));
  return { boxwrap, els, calls, root };
}

test("a setup page that could not start shows its line with the window's Try again under it, which loads the page again", async () => {
  const { boxwrap, els, calls, root } = await notStarted();
  // the page fades in with them, as it does once its box has its size: a page that could not start is never left clear
  assert.deepEqual([...root.classList.names], ["in"]);
  // the box, then the line, then the button: the button stays where a stopped installer shows it
  assert.deepEqual(boxwrap.map(el => el.id), ["term", "notstarted", "action"]);
  assert.equal(boxwrap[1].textContent, "The setup could not start.");
  assert.equal(els.action.hidden, false);
  assert.equal(els.again.textContent, BUTTONS["try-again"]);
  assert.equal(els.again.disabled, false);
  assert.deepEqual(calls, [], "the installer was not asked to start");
  els.again.click();
  assert.deepEqual(calls, ["reload"]);
  assert.equal(els.again.disabled, true);
  // the line has its place in the window's own style: under the box, centred over the button
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  assert.match(css, /#notstarted\{[^}]*text-align:center/);
});

// setup-view.js with stand-ins for electron and the shells: the handlers it gives the page. the
// shells' programs started for a sign-in are written down (commands), as are what was written to
// them and which were ended; the page's messages are kept in sent
function setupView(reports: AppReportsApi | null = null, extra: Partial<SetupViewOptions> = {}) {
  const handlers = new Map<string, Function>();
  const reloads: string[] = [];
  const opened: string[] = [];
  const sent: SetupMessage[] = [];
  const commands: { argv: string[]; cwd: string; env: Record<string, string>; cols?: number; rows?: number; lane?: string }[] = [];
  const written: { id: number; text: string }[] = [];
  const ended: number[] = [];
  const done: string[] = [];
  // what the installer was started with
  const started: { folder: string; appPython?: string }[] = [];
  const page: any = { reload: () => reloads.push("reload"), setWindowOpenHandler() {}, on() {}, loadFile: async () => {},
                      isDestroyed: () => false, send: (channel: string, message: SetupMessage) => sent.push(message) };
  class FakeShells {
    startSetup(options: { folder: string; appPython?: string }) { started.push(options); return { id: 7 }; }
    startCommand(options: (typeof commands)[number]) { commands.push(options); return { id: 7 + commands.length }; }
    write(id: number, text: string) { written.push({ id, text }); return true; }
    resize() { return true; }
    end(id: number) { ended.push(id); return Promise.resolve(); }
    endAll() { return Promise.resolve({ ended: 0, left: 0 }); }
    endAllNow() {}
  }
  const modules: Record<string, unknown> = {
    "node:path": path, "./pure/window-options": { PAPER: "#F5F4F1" }, "./shells": { Shells: FakeShells },
    "./pure/setup": require("../../src/pure/setup"), "./pure/board-folder": require("../../src/pure/board-folder"),
    "./setup-sign-in": require("../../src/setup-sign-in"),
    electron: {
      WebContentsView: class { webContents = page; setBackgroundColor() {} setBounds() {} },
      app: { isPackaged: false, getSystemLocale: () => "en-US" },
      ipcMain: { handle: (name: string, f: Function) => handlers.set(name, f), on: (name: string, f: Function) => handlers.set(name, f) },
    },
  };
  const module: any = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "setup-view.js"), "utf8"), {
    require: (name: string) => modules[name], module, exports: module.exports, __dirname: "/app/src",
    process: { env: {}, resourcesPath: "/app/Resources" }, setTimeout, Error, String, Number, JSON,
  });
  const win = { on() {}, isDestroyed: () => false, getContentSize: () => [900, 700], contentView: { addChildView() {}, removeChildView() {} } };
  const view = new module.exports.SetupView(win, { folder: "/board", version: "0.0.0", log() {}, onDone: () => done.push("done"), reports,
                                                   openOutside: (url: string, why: string) => opened.push(`${url} ${why}`), ...extra });
  view.show();
  return { view, handlers, page, reloads, opened, started, sent, commands, written, ended, done };
}

test("the installer is handed the copy of the app's Python beside the board folder, never the bundle's", () => {
  const { handlers, page, started } = setupView();
  handlers.get("facilitator-setup-start")!({ sender: page }, { cols: 40, rows: 20 });
  assert.equal(started.length, 1);
  assert.equal(started[0].folder, "/board");
  assert.equal(started[0].appPython, "/python/bin/python3");
  // the same place the app makes data/.venv from at every start
  const { pythonCopyOf }: import("../../ts/pure/board-folder").Api = require("../../src/pure/board-folder");
  assert.equal(pythonCopyOf("/Users/o/Library/Application Support/Facilitator/board"), "/Users/o/Library/Application Support/Facilitator/python");
  assert.equal(started[0].appPython, path.join(pythonCopyOf("/board"), "bin", "python3"));
  assert.ok(!started[0].appPython!.startsWith("/app/Resources"), "the bundle's Python was handed over");
});

test("the setup view loads its page again for that page alone and never while the installer runs", () => {
  const { view, handlers, page, reloads } = setupView();
  const reload = handlers.get("facilitator-setup-reload")!;
  reload({ sender: {} });
  assert.deepEqual(reloads, [], "another page asked");
  reload({ sender: page });
  assert.deepEqual(reloads, ["reload"]);
  // once loaded again, the page's start runs the installer
  handlers.get("facilitator-setup-start")!({ sender: page }, { cols: 40, rows: 20 });
  assert.equal(view.facts().running, true);
  reload({ sender: page });
  assert.deepEqual(reloads, ["reload"], "the page was loaded again under a running installer");
});

test("the box opens the two plan pages outside the app and nothing else", () => {
  const { handlers, page, opened } = setupView();
  const open = handlers.get("facilitator-setup-open")!;
  for (const url of LINKS) open({ sender: page }, url);
  for (const url of ["https://example.com/", "file:///etc/passwd", LINKS[0] + "?x", 42]) open({ sender: page }, url);
  open({ sender: {} }, LINKS[0]);
  assert.deepEqual(opened, LINKS.map(url => `${url} setup-link`));
  assert.deepEqual(LINKS, ["https://claude.com/pricing", "https://chatgpt.com/pricing"]);
  // the installer prints the same two addresses (keep in step), and no page to install a program
  const install = fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "install.sh"), "utf8");
  assert.ok(install.includes(`CLAUDE_PLANS_URL='${LINKS[0]}'`) && install.includes(`CHATGPT_PLANS_URL='${LINKS[1]}'`));
  assert.doesNotMatch(install, /docs\/en\/setup|docs\/codex\/cli|CLAUDE_CODE_URL|CODEX_URL/);
  // the box hands a link it is clicked on to the page that made it, which hands it to the app, which opens it outside
  assert.match(fs.readFileSync(path.join(SRC, "setup", "sign-in-box.js"), "utf8"), /linkHandler: \{ activate: \(event, uri\) => tell\.open\(uri\) \}/);
  assert.match(fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8"), /open: uri => bridge\.open\(uri\)/);
  // it shows each address without its https://, so each fits one line of the box
  assert.ok(install.includes(`printf '\\033]8;;%s\\007%s\\033]8;;\\007' "$1" "\${1#https://}"`), "the shown address");
});

// the operator's sign-in command's answer for the view tests: Claude Code signed out, Codex signed in
const HELPER_ENV = { HOME: "/home/p", PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" };
const agentLine = (name: string, state: string) => ({ name, label: name === "claude" ? "Claude Code" : "Codex",
  argv: [`/pin/${name}`, ...(name === "claude" ? ["auth", "login"] : ["login"])], state });
const tick = (ms = 10) => new Promise(done => setTimeout(done, ms));

// a view whose installer is running (id 7) and whose operator command is a stand-in that answers
// from states, and records how it was asked and with what environment
function signingView(states: Record<string, string>) {
  const asked: { words: string[]; env: unknown }[] = [];
  const guardEnv = { HOME: "/home/p", PATH: "/usr/bin:/bin", FACILITATOR_FROM: "guard" };
  const runHelper = async (words: string[], env: unknown) => {
    asked.push({ words, env });
    return JSON.stringify({ env: HELPER_ENV, agents: Object.keys(states).map(name => agentLine(name, states[name])) });
  };
  const made = setupView(null, { agentEnv: () => guardEnv, runHelper: runHelper as RunHelper });
  made.handlers.get("facilitator-setup-start")!({ sender: made.page }, { cols: 40, rows: 20 });
  made.sent.length = 0;     // the installer's own clear
  return { ...made, asked, guardEnv, states };
}

test("an installer that ends with status 4 hands over to the sign-in, which asks the operator in the guard's environment, opens the box for the first agent that needs it and starts its program once the page says the box is in", async () => {
  const { view, handlers, page, asked, guardEnv, commands, sent } = signingView({ claude: "signed-out", codex: "ok" });
  view.exited(7, 4, 0);
  await tick();
  // no button and no report: the installer did not stop, it went on to the sign-in
  assert.equal(sent.some(m => m.type === "stopped"), false);
  assert.deepEqual({ ...view.facts(), signIn: null }, { shown: true, running: false, button: null, report: false, signIn: null });
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].words, []);
  assert.strictEqual(asked[0].env, guardEnv, "the sign-in command is started with the guard's environment");
  assert.deepEqual(sent.map(m => m.type), ["signin-open"]);
  assert.deepEqual({ ...sent[0] }, { type: "signin-open", title: "Sign in to Claude Code",
    lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan], button: "Open the page again" });
  assert.equal(commands.length, 0, "no program starts before the box is in place");
  await handlers.get("facilitator-setup-signin-start")!({ sender: page }, { cols: 41, rows: 19 });
  assert.equal(commands.length, 1);
  const [c] = commands;
  // Facilitator's own copy and the words that sign in; the environment is the command's, plus the box's two
  assert.deepEqual(c.argv, ["/pin/claude", "auth", "login"]);
  assert.deepEqual(c.env, { ...HELPER_ENV, TERM: "xterm-256color", COLORTERM: "truecolor" });
  assert.equal(c.cwd, HELPER_ENV.HOME);
  assert.deepEqual([c.cols, c.rows, c.lane], [41, 19, "sign-in"]);
  assert.equal(view.facts().signIn!.phase, "running");
  assert.equal(view.facts().signIn!.agent, "claude");
});

test("with nothing left to sign in to, the ready lines are written and the board starts without a box", async () => {
  const { view, asked, sent, done } = signingView({ claude: "ok" });
  view.exited(7, 4, 0);
  await tick(30);
  assert.equal(asked.length, 1);
  // the ready lines, and then, as the board starts, the page is told to fade out over the startup globe
  assert.deepEqual(sent.map(m => m.type), ["data", "board-starts"]);
  assert.equal((sent[0] as { text: string }).text, "\r\n\x1b[32m✦\x1b[0m Facilitator is ready!\r\n\r\nStarting the board\r\n");
  await tick(30);
  assert.deepEqual(done, ["done"]);
});

test("when the last sign-in is done and the page says its box has slid out, the ready lines are written and the board starts", async () => {
  const { view, handlers, page, sent, done, states, commands } = signingView({ claude: "signed-out" });
  view.exited(7, 4, 0);
  await tick();
  await handlers.get("facilitator-setup-signin-start")!({ sender: page }, { cols: 41, rows: 19 });
  states.claude = "ok";
  view.exited(8, 0, 0);          // the program ends and the operator is asked again
  await tick();
  assert.deepEqual(sent.slice(1).map(m => m.type), ["signin-end", "data"], "the done line goes in the sign-in box and the install box");
  const tail = (sent.slice(1) as any[]);
  assert.deepEqual({ ...tail[0] }, { type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  assert.equal(tail[1].text, "\r\n\x1b[32m✓\x1b[0m Signed in to Claude Code.\r\n");
  await tick(SIGN_IN_LAYOUT.DONE_HOLD_MS + 100);
  assert.equal(sent.at(-1)!.type, "signin-close", "the box is told to slide out once the done line has been shown");
  assert.deepEqual(done, [], "the board does not start before the box is out");
  handlers.get("facilitator-setup-signin-closed")!({ sender: {} });
  await tick(30);
  assert.deepEqual(done, []);
  handlers.get("facilitator-setup-signin-closed")!({ sender: page });
  await tick(30);
  const lines = sent.filter(m => m.type === "data").map(m => (m as { text: string }).text);
  assert.equal(lines.at(-1), "\r\n\x1b[32m✦\x1b[0m Facilitator is ready!\r\n\r\nStarting the board\r\n");
  assert.deepEqual(done, ["done"]);
  assert.equal(commands.length, 1);
});

test("a sign-in command that cannot run is shown in the install box with Try again and a report, which runs the whole installer again", async () => {
  const reports: AppReportsApi = { preview: fields => ({ step: String(fields.step), reason: String(fields.reason), error: String(fields.error) }) as unknown as ReportProperties,
                                   send: async () => ({ ok: true, report: {} as ReportProperties }) };
  const runHelper = async () => { throw new Error("Facilitator's copy of Claude Code is not downloaded."); };
  const { view, handlers, page, sent, started } = setupView(reports, { agentEnv: () => HELPER_ENV, runHelper: runHelper as RunHelper });
  handlers.get("facilitator-setup-start")!({ sender: page }, { cols: 40, rows: 20 });
  sent.length = 0;
  view.exited(7, 4, 0);
  await tick();
  assert.equal((sent[0] as { text: string }).text, "\r\n⚠ Facilitator could not start the sign-in.\r\n");
  assert.deepEqual({ ...sent[1] }, { type: "stopped", button: "Try again", report: true });
  const preview: any = await handlers.get("facilitator-setup-report-preview")!({ sender: page });
  assert.deepEqual(preview, { step: "setup: 4. Signing in", reason: "Facilitator could not start the sign-in.",
                              error: "Facilitator's copy of Claude Code is not downloaded." });
  // its Try again is the installer's own: the whole installer runs again
  handlers.get("facilitator-setup-again")!({ sender: page }, { cols: 40, rows: 20 });
  assert.equal(started.length, 2);
});

test("the sign-in answers its own page alone, and a link opens only while a sign-in program runs", async () => {
  const { view, handlers, page, opened, commands, written, ended, sent } = signingView({ claude: "signed-out", codex: "signed-out" });
  const other = { sender: {} };
  view.exited(7, 4, 0);
  await tick();
  // another page cannot start the program, type to it, resize it, run it again, skip, or say the box is out
  await assert.rejects(async () => handlers.get("facilitator-setup-signin-start")!(other, { cols: 40, rows: 20 }));
  assert.equal(commands.length, 0);
  await handlers.get("facilitator-setup-signin-start")!({ sender: page }, { cols: 40, rows: 20 });
  assert.equal(commands.length, 1);
  const link = "https://claude.com/cai/oauth/authorize?code=true&state=x";
  const open = handlers.get("facilitator-setup-open")!;
  open(other, link);
  assert.deepEqual(opened, [], "another page asked");
  open({ sender: page }, link);
  assert.deepEqual(opened, [`${link} setup-sign-in`]);
  for (const url of ["http://claude.com/x", "https://example.com/", "https://claude.com.example.org/", "https://claude.com:8080/", "https://u@claude.com/", 42]) open({ sender: page }, url);
  assert.equal(opened.length, 1, "only the sign-in pages open");
  handlers.get("facilitator-setup-signin-write")!(other, { text: "x\r" });
  handlers.get("facilitator-setup-signin-write")!({ sender: page }, { text: "pasted-code\r" });
  assert.deepEqual(written, [{ id: 8, text: "pasted-code\r" }]);
  handlers.get("facilitator-setup-signin-again")!(other, { cols: 40, rows: 20 });
  assert.deepEqual(ended, []);
  handlers.get("facilitator-setup-signin-again")!({ sender: page }, { cols: 40, rows: 20 });
  assert.deepEqual(ended, [8], "Open the page again ends the program");
  handlers.get("facilitator-setup-signin-skip")!(other);
  handlers.get("facilitator-setup-signin-closed")!(other);
  assert.equal(sent.some(m => m.type === "signin-close"), false);
  // the program ended because it was asked to: no failure, and the same command runs again (a fresh page)
  view.exited(8, 143, 15);
  assert.equal(commands.length, 2);
  assert.deepEqual(commands[1].argv, commands[0].argv);
  assert.equal(sent.some(m => m.type === "signin-end"), false);
  // it ends by itself and the sign-in is read: a link no longer opens
  view.exited(9, 0, 0);
  open({ sender: page }, link);
  assert.equal(opened.length, 1, "no program runs now, so no sign-in link opens");
  // and the install pages still open as before
  open({ sender: page }, LINKS[0]);
  assert.equal(opened.at(-1), `${LINKS[0]} setup-link`);
});

test("the installer is not started again, nor the page loaded again, while a sign-in is under way", async () => {
  const { view, handlers, page, started, reloads } = signingView({ claude: "signed-out" });
  view.exited(7, 4, 0);
  await tick();
  assert.equal(started.length, 1);
  handlers.get("facilitator-setup-start")!({ sender: page }, { cols: 40, rows: 20 });
  handlers.get("facilitator-setup-again")!({ sender: page }, { cols: 40, rows: 20 });
  handlers.get("facilitator-setup-reload")!({ sender: page });
  assert.equal(started.length, 1, "the installer ran again under a sign-in");
  assert.deepEqual(reloads, []);
  assert.equal(view.signing(), true);
});

test("the sign-in's programs are ended with the installer's when the app quits, and nothing reads the sign-in after that", async () => {
  const { view, asked } = signingView({ claude: "signed-out" });
  view.exited(7, 4, 0);
  await tick();
  view.endAllNow();
  view.exited(8, 130, 2);
  await tick();
  assert.equal(asked.length, 1, "the operator was not asked again once the app was quitting");
});

test("a run that stopped with Try again offers its report, built from its own output, to its own page alone", async () => {
  const asked: { fields: ReportFields; kind?: string }[] = [];
  const reports: AppReportsApi = {
    preview: fields => { asked.push({ fields }); return { step: String(fields.step) } as unknown as ReportProperties; },
    send: async (fields, kind) => { asked.push({ fields, kind }); return { ok: true, report: {} as ReportProperties }; },
  };
  const { view, handlers, page } = setupView(reports);
  const sent: SetupMessage[] = [];
  page.send = (channel: string, message: SetupMessage) => sent.push(message);
  handlers.get("facilitator-setup-start")!({ sender: page }, { cols: 40, rows: 20 });
  view.output = "2. Python\n─────────\n⚠ uv could not install Python.\n  error: timed out\n";
  view.exited(7, 1, 0);
  assert.deepEqual({ ...sent.at(-1) }, { type: "stopped", button: "Try again", report: true });
  const preview = handlers.get("facilitator-setup-report-preview")!;
  assert.equal(await preview({ sender: {} }), null, "another page asked");
  assert.deepEqual(await preview({ sender: page }), { step: "setup: 2. Python" });
  await handlers.get("facilitator-setup-report-send")!({ sender: page });
  assert.equal(asked.at(-1)!.kind, "setup");
  assert.equal(asked.at(-1)!.fields.reason, "uv could not install Python.");
  // a run the person cancelled offers nothing, and the next run starts with nothing to report
  handlers.get("facilitator-setup-again")!({ sender: page }, { cols: 40, rows: 20 });
  view.output = "⚠ interrupted\n";
  view.exited(7, 130, 0);
  assert.deepEqual({ ...sent.at(-1) }, { type: "stopped", button: "Try again", report: false });
  assert.equal(await preview({ sender: page }), null);
});

test("once the installer has stopped, the box hides its cursor; the next run's clear shows it again", () => {
  const page = fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8");
  assert.match(page, /message\.type === "stopped"\) \{[^}]*term\.write\("\\x1b\[\?25l"\);/);
  assert.match(page, /message\.type === "clear"\) \{[^}]*wrap\.reset\(\); term\.reset\(\);/);
});

// setup.js on a page whose xterm.js loads, with a stand-in for xterm that keeps what the
// page writes to it, in a box cols cells wide; the installer's text is handed to it as the
// app hands it, and what was written comes back once the page has let it all out
async function setupBox(cols: number) {
  const els: Record<string, any> = {};
  for (const id of ["homeversion", "xtermcss", "term", "action", "again"]) els[id] = fakeElement(id);
  Object.assign(els.term, { clientWidth: cols * 10 + 36, clientHeight: 30 * 20 + 32, firstElementChild: { style: {} } });
  const written: string[] = [];
  let listen: (message: unknown) => void = () => {};
  class Terminal {
    cols = 80;
    rows = 24;
    _core = { _renderService: { dimensions: { css: { cell: { width: 10, height: 20 } } } } };
    open() {}
    resize(c: number, r: number) { this.cols = c; this.rows = r; }
    write(text: string) { written.push(text); }
    onData() {}
    focus() {}
    reset() {}
  }
  const bridge = { start: async () => true, write() {}, resize() {}, again() {}, reload() {}, open() {},
                   on: (f: (message: unknown) => void) => { listen = f; } };
  const document = {
    getElementById: (id: string) => els[id],
    createElement: (tag: string) => fakeElement(tag),
    head: { appendChild: (script: any) => setTimeout(() => script.onload()) },
  };
  runSetupPage({
    document, location: { search: "?vendor=/vendor&version=v0.0.0" }, URLSearchParams, setTimeout, clearTimeout,
    window: { facilitatorSetup: bridge, setTimeout, clearTimeout }, Promise, Error, Terminal,
    ResizeObserver: class { observe() {} },
  });
  await new Promise(done => setTimeout(done, 20));
  return async (text: string) => {
    written.length = 0;
    listen({ type: "data", text: text.replace(/\n/g, "\r\n") });
    await new Promise(done => setTimeout(done, 60));
    return written.join("");
  };
}

// what a terminal cols cells wide shows for text: each row's characters and which of its
// cells are on a background colour, and whether a row was carried on by the terminal's own
// wrap. it knows only what the box is sent: text, CR, LF, a colour sequence setting or taking
// off a background, and erase to the end of the line (which colours the cells it erases)
function drawn(text: string, cols: number) {
  const rows: { chars: string[]; tinted: boolean[]; carried: boolean }[] = [];
  const row = (n: number) => (rows[n] ||= { chars: Array(cols).fill(" "), tinted: Array(cols).fill(false), carried: false });
  let x = 0, y = 0, tint = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\x1b") {
      const m = /^\x1b\[([0-9;]*)([A-Za-z])/.exec(text.slice(i))!;
      assert.ok(m, JSON.stringify(text.slice(i, i + 12)));
      i += m[0].length - 1;
      const ps = m[1].split(";");
      if (m[2] === "m") {
        for (let k = 0; k < ps.length; k++) {
          if (ps[k] === "" || ps[k] === "0" || ps[k] === "49") tint = false;
          else if (ps[k] === "48") { tint = true; k += ps[k + 1] === "2" ? 4 : 2; }
          else if (ps[k] === "38") k += ps[k + 1] === "2" ? 4 : 2;
        }
      } else if (m[2] === "K") for (let k = x; k < cols; k++) { row(y).chars[k] = " "; row(y).tinted[k] = tint; }
      continue;
    }
    if (c === "\r") { x = 0; continue; }
    if (c === "\n") { y += 1; continue; }
    if (x >= cols) { x = 0; y += 1; row(y).carried = true; }
    row(y).chars[x] = c;
    row(y).tinted[x] = tint;
    x += 1;
  }
  return rows;
}

test("a raw line longer than the setup box stays one even block: every line begins at its first line's edge and is coloured to the box's", async () => {
  const COLS = 47;   // the box at its full 520px, as the app draws it
  const TINT = "\x1b[48;2;245;244;241m";
  const write = await setupBox(COLS);
  const stop = (raw: string) => `⚠ Facilitator could not set up the board's Python.\n  ${TINT} ${raw} \x1b[0m\n`;
  const cases = [
    // a path longer than a line of the block is broken where the block's line ends
    { raw: "/Users/you/PycharmProjects/facilitator/Facilitator.app/Contents/Resources/python/bin/python3 is not there.", joined: "" },
    // words go on to the next line whole
    { raw: "PermissionError: [Errno 1] Operation not permitted: '/Users/you/Library/Application Support/Facilitator/board'", joined: " " },
  ];
  for (const { raw, joined } of cases) {
    const rows = drawn(await write(stop(raw)), COLS);
    assert.ok(rows.every(r => !r.carried), "the box broke no line of it itself");
    const block = rows.filter(r => r.tinted.includes(true));
    assert.ok(block.length >= 3, raw);
    for (const r of block) {
      // uncoloured up to the cell the block began on, then coloured to the box's edge, with
      // a space at each end
      assert.deepEqual(r.tinted, [false, false, ...Array(COLS - 2).fill(true)], r.chars.join(""));
      assert.equal(r.chars.slice(0, 3).join(""), "   ");
      assert.equal(r.chars[COLS - 1], " ");
    }
    // the raw line's text, as it was
    assert.equal(block.map(r => r.chars.slice(3).join("").trimEnd()).join(joined), raw);
  }
  // a raw line that fits is written exactly as the installer wrote it, its colour round its words
  const short = "  " + TINT + " python3 -m venv ended with 1. \x1b[0m\r\n";
  assert.ok((await write(stop("python3 -m venv ended with 1."))).endsWith(short));
});

// status.js with the query a step's failure gives it
function statusPage(query: Record<string, string>) {
  const els: Record<string, any> = {};
  for (const id of ["words", "code", "retry"]) els[id] = fakeElement(id);
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "status", "status.js"), "utf8"), {
    document: { getElementById: (id: string) => els[id] }, location: { search: "?" + new URLSearchParams(query) },
    URLSearchParams, window: { facilitatorStatus: { retry() {} } },
  });
  return els;
}

test("a step that failed without saying why shows its plain reason, and its raw line in a code block under it", () => {
  const silent = statusPage({ state: "error", text: "Could not stop your old board.", button: "Try again", code: "facilitator stop ended with 1." });
  assert.equal(silent.words.textContent, "Could not stop your old board.");
  assert.equal(silent.code.textContent, "facilitator stop ended with 1.");
  assert.equal(silent.code.hidden, false);
  assert.equal(silent.retry.hidden, false);
  // a failure with its own words, and the starting line, have no code block
  for (const query of [{ state: "error", text: "The board that was running could not be stopped. stop said this" }, { state: "starting", text: "Starting the board" }]) {
    const page = statusPage(query);
    assert.equal(page.code.hidden, true, query.text);
    assert.equal(page.code.textContent, "");
  }
  // the code block is monospace, between the words and the button, drawn as the setup box draws
  // one: a flat tint a step darker than the paper, no edge, square corners; never the button's look
  const html = fs.readFileSync(path.join(SRC, "status", "status.html"), "utf8");
  assert.match(html, /<p id="words"><\/p>\s*<pre id="code" hidden><\/pre>\s*<button id="retry"/);
  const block = html.match(/#code \{([^}]*)\}/)![1];
  assert.match(block, /ui-monospace/);
  assert.match(block, /border: 0; border-radius: 0; background: #EBE9E3;/);
  assert.doesNotMatch(block, /#fff|#cbc7bf|8px/i);
});

test("a starting board shows the startup globe and no words, a refusal's words are as they came", () => {
  // the page puts the words it is asked for in as text, and a refusal's are plain: no starting line, no dots, no mono
  const starting = statusPage({ state: "starting", text: "Starting the board" });
  assert.equal(starting.words.classList.contains("starting"), false, "the starting line is gone");
  assert.equal(starting.retry.hidden, true);
  const refused = statusPage({ state: "error", text: "The board that was running could not be stopped." });
  assert.equal(refused.words.textContent, "The board that was running could not be stopped.");
  assert.equal(refused.retry.hidden, false);
  const html = fs.readFileSync(path.join(SRC, "status", "status.html"), "utf8");
  // the globe is the starting page: its words (the page's main) are hidden while it shows, and a refusal hides the globe
  assert.match(html, /html\[data-state="starting"\] main, html\[data-state="starting"\] #reportsheet \{ display: none; \}/);
  assert.match(html, /html:not\(\[data-state="starting"\]\) #loading \{ display: none; \}/);
  // the starting line's mono face, and its rule, left with it: nothing in the page asks for a font
  assert.doesNotMatch(html, /IBM Plex Mono|@font-face|#words\.starting/);
});

test("the status view hands the raw line to its page, and main hands it a step's", async () => {
  const loads: any[] = [];
  const page: any = { setWindowOpenHandler() {}, on() {}, loadFile: async (file: string, options: any) => loads.push({ ...options.query }) };
  const module: any = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "status-view.js"), "utf8"), {
    require: (name: string) => ({ "node:path": path, "./pure/window-options": { PAPER: "#F5F4F1" },
                                   electron: { WebContentsView: class { webContents = page; setBackgroundColor() {} setBounds() {} },
                                               app: { isPackaged: false }, ipcMain: { on() {}, handle() {} } } } as Record<string, unknown>)[name],
    module, __dirname: "/app/src", process: { resourcesPath: "/app/Resources" },
  });
  const status = new module.exports.StatusView({ on() {}, isDestroyed: () => false, getContentSize: () => [900, 700], contentView: { addChildView() {} } });
  await status.show("error", "Could not set up the board's Python.", () => {}, undefined, "python3 -m venv ended with 1.");
  await status.show("starting", "Starting the board");
  assert.deepEqual(loads, [
    { state: "error", text: "Could not set up the board's Python.", button: "Try again", code: "python3 -m venv ended with 1." },
    { state: "starting", text: "Starting the board", button: "Try again", code: "" },
  ]);
  assert.match(between("async function prepareThenStart() {", "// the old folder to the Trash"), /status!?\.show\("error", got\.text, begin, undefined, got\.code, \{/);
});

// ---- the sign-in box on the page ----
// setup.js on stand-ins with enough of a DOM to keep what it does to both boxes: the classes and
// styles it sets, with a model of where setup.css puts the boxes (the pair centred in the window
// and as wide as --pairw, or the install box's width; the install box at the pair's left; the
// sign-in box beside it or, in the narrow layout, over it; each moved by its own translateX), so
// the numbers can be measured. the motion's time is made short; a transition's end is the page's
// own timer, since nothing here runs a transition
type Fake = any;
async function signPage({ width = 1200, height = 800, reduce = false, layoutOverride = {} }: { width?: number; height?: number; reduce?: boolean; layoutOverride?: object } = {}) {
  const layout = { ...SIGN_IN_LAYOUT, SLIDE_MS: 10, FADE_MS: 10, ...layoutOverride };
  const win: Fake = { innerWidth: width, innerHeight: height, facilitatorSetup: null, setTimeout, clearTimeout };
  const resizes: Function[] = [];
  const observers: { callback: Function; element: Fake }[] = [];
  const root: Fake = { vars: {} as Record<string, string>, style: { setProperty(name: string, value: string) { root.vars[name] = value; } },
                       classList: fakeClasses() };
  const terms: Fake[] = [];
  const calls: { name: string; args: unknown[] }[] = [];
  let listen: (message: unknown) => void = () => {};
  const transforms: Record<string, string[]> = {};
  const num = (text: string | undefined) => (text ? parseFloat(text) : 0);
  const shiftOf = (transform: string | undefined) => (transform && /translateX\(([-\d.]+)px\)/.exec(transform)) ? parseFloat(/translateX\(([-\d.]+)px\)/.exec(transform)![1]) : 0;
  const els: Record<string, Fake> = {};
  // every element the shared box makes, kept in the order it was made; part(class) finds one by its class
  const madeEls: Fake[] = [];
  function element(id: string, register = true): Fake {
    const listeners: Record<string, Function[]> = {};
    const classes = new Set<string>();
    const vars: Record<string, string> = {};
    const style: Fake = {
      setProperty(name: string, value: string) { vars[name] = value; },
      removeProperty(name: string) { delete vars[name]; },
      get transform() { return this._transform || ""; },
      set transform(value: string) { this._transform = value; (transforms[id] ||= []).push(value); },
    };
    const e: Fake = {
      id, textContent: "", innerHTML: "", className: "", type: "", hidden: false, disabled: false, href: "", src: "", style, vars, classes, focused: 0,
      focusedWith: [] as unknown[], attributes: {} as Record<string, string>, children: [] as Fake[],
      classList: {
        add: (...names: string[]) => names.forEach(n => classes.add(n)),
        remove: (...names: string[]) => names.forEach(n => classes.delete(n)),
        toggle: (name: string, on?: boolean) => { if (on === undefined ? !classes.has(name) : on) classes.add(name); else classes.delete(name); },
        contains: (name: string) => classes.has(name),
      },
      addEventListener(type: string, f: Function) { (listeners[type] ||= []).push(f); },
      removeEventListener(type: string, f: Function) { listeners[type] = (listeners[type] || []).filter(g => g !== f); },
      fire(type: string, event: object = {}) { for (const f of [...(listeners[type] || [])]) f({ target: e, ...event }); },
      click() { e.fire("click"); },
      focus(options?: unknown) { e.focused += 1; e.focusedWith.push(options); },
      setAttribute(name: string, value: string) { e.attributes[name] = value; },
      appendChild(child: Fake) { e.children.push(child); return child; },
      before() {},
      get offsetWidth() { return e.rect().width; },
      get offsetHeight() { return e.rect().height; },
      get clientWidth() { return e.rect().width - 2; },
      get clientHeight() { return e.rect().height - 2; },
      firstElementChild: { style: {} },
      rect() { return signRects(e); },
      getBoundingClientRect() { const r = e.rect(); return { ...r, right: r.left + r.width, bottom: r.top + r.height }; },
    };
    if (register) els[id] = e; else madeEls.push(e);
    return e;
  }
  const part = (className: string) => madeEls.find(e => e.className === className);
  // the shared box's own parts: the box is as wide as the pair and as tall as its style says, the room for the
  // terminal is the box less the bar, and the other parts have no size here
  function signRects(e: Fake) {
    const frame = part("sib-box");
    if (frame && e === frame) return els.signterm_frame();
    if (frame && e === part("sib-term")) { const r = els.signterm_frame(); return { ...r, height: r.height - SIGN_IN_LAYOUT.BAR_PX }; }
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  for (const id of ["homeversion", "xtermcss", "term", "action", "again", "pair", "boxwrap", "signwrap", "signhost",
                    "signask", "signquestion", "signyes", "signno"]) element(id);
  // where setup.css puts things
  const boxMax = 520;
  const pairWidth = () => (els.pair.vars["--pairw"] ? parseFloat(els.pair.vars["--pairw"]) : Math.min(win.innerWidth - 28, boxMax));
  const pairLeft = () => (win.innerWidth - pairWidth()) / 2;
  const gap = layout.PAIR_GAP_PX;
  els.pair.rect = () => ({ left: pairLeft(), top: 120, width: pairWidth(), height: 560 });
  els.term.rect = () => ({ left: pairLeft() + shiftOf(els.boxwrap.style.transform), top: 120, width: pairWidth(), height: 530 });
  els.signterm_frame = () => {
    const natural = pairLeft() + (els.pair.classes.has("narrow") ? 0 : pairWidth() + gap);
    return { left: natural + shiftOf(els.signwrap.style.transform), top: 120, width: pairWidth(), height: num(part("sib-box")!.style.height) || 530 };
  };
  els.signwrap.rect = () => ({ ...els.signterm_frame(), height: 560 });
  els.boxwrap.rect = () => els.pair.rect();
  class Terminal {
    cols = 80; rows = 24; writes: string[] = []; resets = 0; focused = 0; typed: (text: string) => void = () => {}; providers: Fake[] = []; opened: Fake = null;
    rowsOfText: { text: string; isWrapped: boolean }[] = [];
    _core = { _renderService: { dimensions: { css: { cell: { width: 10, height: 20 } } } } };
    open(box: Fake) { this.opened = box; }
    resize(c: number, r: number) { this.cols = c; this.rows = r; }
    write(text: string) { this.writes.push(text); }
    onData(f: (text: string) => void) { this.typed = f; }
    focus() { this.focused += 1; }
    reset() { this.resets += 1; this.writes.push("<reset>"); }
    registerLinkProvider(p: Fake) { this.providers.push(p); }
    get buffer() {
      const rows = this.rowsOfText;
      return { active: { length: rows.length, getLine: (n: number) => (rows[n] ? { isWrapped: rows[n].isWrapped, translateToString: () => rows[n].text } : undefined) } };
    }
    options: Fake;
    constructor(options: Fake) { this.options = options; terms.push(this); }
  }
  const bridge: Fake = { on: (f: (message: unknown) => void) => { listen = f; } };
  for (const name of ["start", "write", "resize", "again", "reload", "open", "signInStart", "signInWrite", "signInResize", "signInAgain", "signInSkip", "signInClosed"]) {
    bridge[name] = (...args: unknown[]) => { calls.push({ name, args }); return Promise.resolve(true); };
  }
  win.facilitatorSetup = bridge;
  win.matchMedia = () => ({ matches: reduce });
  win.getComputedStyle = () => ({ getPropertyValue: (name: string) => (name === "--boxw" ? "520px" : "") });
  win.addEventListener = (type: string, f: Function) => { if (type === "resize") resizes.push(f); };
  const document = {
    documentElement: root, getElementById: (id: string) => els[id], createElement: (tag: string) => element(tag, tag === "script" || tag === "p"),
    head: { appendChild: (script: Fake) => setTimeout(() => script.onload()) },
  };
  runSetupPage({
    document, location: { search: "?vendor=/vendor&version=v0.0.0&layout=" + encodeURIComponent(JSON.stringify(layout)) }, URLSearchParams, JSON, Math, Number,
    parseFloat, setTimeout, clearTimeout, window: win, Promise, Error, Terminal, ResizeObserver: class { callback: Function; constructor(callback: Function) { this.callback = callback; } observe(element: Fake) { observers.push({ callback: this.callback, element }); } },
  });
  await tick(30);
  const send = (message: object) => listen(message);
  // the text a terminal was given, its colour sequences taken out
  const shown = (t: Fake) => t.writes.join("").replace(/<reset>/g, "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  return { els, terms, calls, send, root, resizes, observers, transforms, win, layout, shown, install: terms[0], sign: () => terms[1], tick, part,
           named: (name: string) => calls.filter(c => c.name === name) };
}
const OPEN_CLAUDE = { type: "signin-open", title: "Sign in to Claude Code", lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan], button: SIGN_IN_WORDS.openAgain };

test("the layout constants the app hands over become CSS variables before anything is drawn, and setup.css holds no copy of them", async () => {
  const p = await signPage();
  assert.deepEqual(p.root.vars, { "--pair-gap": "24px", "--slide-ms": "10ms", "--slide-ease": "cubic-bezier(0.25, 1, 0.5, 1)", "--fade-ms": "10ms" });
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  for (const name of ["--pair-gap", "--slide-ms", "--slide-ease", "--fade-ms"]) assert.match(css, new RegExp(`var\\(${name}\\)`), name);
  assert.doesNotMatch(css, /300ms|160ms|cubic-bezier|420px|\b24px/, "no copy of a constant");
  // the page asks for no second terminal until the app opens the box
  assert.equal(p.terms.length, 1);
  assert.equal(p.sign(), undefined);
  // and the app hands the page the same object, as a query
  const view = fs.readFileSync(path.join(SRC, "setup-view.js"), "utf8");
  assert.match(view, /layout: JSON\.stringify\(SIGN_IN_LAYOUT\)/);
});

test("the first-open screen fades in over the startup globe once its box has its size, and out again over it when the board starts, never put away by its page", async () => {
  const p = await signPage();
  // the box has its size and the installer is asked to start: the page has faded in (setup.css: clear until .in)
  assert.deepEqual([...p.root.classList.names], ["in"]);
  assert.equal(p.named("start").length, 1);
  // the installer's lines, then the board starts: the page fades out where it is, with its last lines, and asks the app nothing
  p.send({ type: "data", text: "Starting the board\r\n" });
  const asked = p.calls.length;
  p.send({ type: "board-starts" });
  assert.equal(p.root.classList.contains("in"), false, "the page did not begin to fade out");
  assert.equal(p.calls.length, asked, "the page asked the app for something as it faded out");
  assert.match(p.shown(p.install), /Starting the board\r\n$/, "the box's last lines were changed as it faded out");
  // the sheet: every mode's page is clear until .in, on first run's own fade (--fade-ms, linear), and its paper is the stage's,
  // since the window's own background is drawn whole at every opacity of the page
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  assert.match(css, /\nhtml\{opacity:0; transition:opacity var\(--fade-ms\) linear\}\nhtml\.in\{opacity:1\}\n/);
  assert.match(css, /\nhtml, body\{background:transparent\}\n/);
  assert.match(css, /\n#stage\{[^}]*background:var\(--paper\)\}/);
  assert.doesNotMatch(css, /\nbody\{[^}]*background/, "the body's paper would be drawn whole under a fading page");
});

test("the app's second box is made at its first signin-open, takes the focus, and the program is started only once the slide has ended", async () => {
  const p = await signPage();
  const installFocus = p.install.focused;
  p.send(OPEN_CLAUDE);
  const sign = p.sign();
  assert.ok(sign, "the second terminal was made");
  assert.strictEqual(sign.opened, p.part("sib-term"));
  assert.equal(p.terms.length, 2);
  // the install box's cursor goes; the box's title, its rule and its lines are drawn
  assert.ok(p.install.writes.includes("\x1b[?25l"));
  // its size is known before its words are written: they are put on rows by word at the box's width (48 cells here)
  assert.equal(sign.cols, 48);
  assert.equal(p.shown(sign), "Your browser opens a sign-in page. Sign in with\r\nyour Claude account, then come back here.\r\n\r\nClaude Code needs a paid Claude plan, Pro or\r\nhigher.\r\n\r\n");
  // the title stands in the bar, held there while the output scrolls, and no longer among the lines
  assert.equal(p.part("sib-title").textContent, "Sign in to Claude Code");
  assert.equal((p.win as Fake).signInTitle(), "Sign in to Claude Code");
  assert.ok(!sign.writes.join("").includes("Sign in to Claude Code"), "the title is not written into the terminal");
  assert.equal(p.part("sib-bar").children.some((c: Fake) => c.className === "sib-x"), false, "setup's box has no x");
  assert.equal(p.part("sib-btn").textContent, "Open the page again");
  assert.equal(p.part("sib-acts").hidden, false);
  assert.equal(p.els.signask.hidden, true);
  assert.equal(p.els.signwrap.classes.has("shown"), true);
  assert.equal(p.named("signInStart").length, 0, "nothing starts while the box is still moving");
  await tick(120);
  assert.equal(p.named("signInStart").length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(p.named("signInStart")[0].args)), [{ cols: sign.cols, rows: sign.rows }]);
  assert.ok(sign.focused > 0, "the box takes the focus");
  assert.equal(p.install.focused, installFocus, "and the install box does not");
  // a second open (the next agent) is a reset in the same terminal, not a new one
  p.send({ ...OPEN_CLAUDE, type: "signin-reset", title: "Sign in to Codex", lines: [SIGN_IN_WORDS.waiting.codex] });
  assert.equal(p.terms.length, 2);
  assert.equal(p.shown(sign).endsWith("Your browser opens a sign-in page. Sign in with\r\nyour ChatGPT account, then come back here.\r\n\r\n"), true);
  assert.equal((p.win as Fake).signInTitle(), "Sign in to Codex");
  assert.equal(p.named("signInStart").length, 1, "the app starts the next program itself");
});

test("the boxes move left and in together on transform alone, to the places that keep the pair centred: 520 each at 1200, 474 at the smallest window", async () => {
  for (const [width, box] of [[1200, 520], [1092, 520], [1000, 474], [892, 420]] as [number, number][]) {
    const p = await signPage({ width });
    const gap = SIGN_IN_LAYOUT.PAIR_GAP_PX;
    p.send(OPEN_CLAUDE);
    // while it moves: the install box leaves for its place, the sign-in box starts at the window's right edge
    const shift = (box + gap) / 2;
    assert.equal(p.els.pair.vars["--pairw"], box + "px", String(width));
    assert.equal(p.els.pair.classes.has("sliding"), true);
    assert.equal(p.transforms.boxwrap.at(-1), `translateX(${-shift}px)`);
    assert.deepEqual(p.transforms.signwrap.map(t => t), [`translate(${width - (width - box) / 2 - box - gap}px, 0)`, `translateX(${-shift}px)`]);
    await tick(120);
    assert.equal(p.els.pair.classes.has("sliding"), false);
    // measured: the same size, the gap between them is the constant, and both stand equally far from the window's edges
    const at = (p.win as Fake).setupPlaces ? (p.win as Fake).setupPlaces() : null;
    assert.ok(at, "the page answers where the boxes stand");
    assert.equal(at.mode, "two");
    assert.equal(at.install.width, at.sign.width);
    assert.equal(at.install.height, at.sign.height);
    assert.equal(at.sign.left - at.install.right, gap, String(width));
    assert.equal(at.install.left, width - at.sign.right, `both boxes stand equally far from the window's edges at ${width}`);
    assert.equal(at.install.width, box);
    // it came in from the window's right edge: its left edge was there before the move
    const natural = (width - box) / 2 + box + gap;
    assert.equal(natural + parseFloat(/translate\(([-\d.]+)px/.exec(p.transforms.signwrap[0])![1]), width);
    assert.equal(p.els.pair.classes.has("covered"), false);
  }
});

test("before the slide the install box is centred on the window, and the sign-in box starts with its left edge at the window's right edge", async () => {
  const p = await signPage({ width: 1200 });
  const before = (p.win as Fake).setupPlaces();
  assert.equal(before.mode, "single");
  assert.equal(before.sign, null);
  assert.equal(before.install.left + before.install.width / 2, 600);
  p.send(OPEN_CLAUDE);
  // the first position the sign-in box is given is the one at the window's right edge
  const natural = (1200 - 520) / 2 + 520 + 24;
  assert.equal(natural + parseFloat(/translate\(([-\d.]+)px/.exec(p.transforms.signwrap[0])![1]), 1200);
});

test("a window narrower than two boxes and the gap shows one box at a time: the sign-in box comes over the install box, which is hidden once covered", async () => {
  const min = 2 * SIGN_IN_LAYOUT.PAIR_MIN_BOX_PX + SIGN_IN_LAYOUT.PAIR_GAP_PX;      // 864 of stage, 892 of window
  for (const [width, mode] of [[891, "narrow"], [892, "two"], [880, "narrow"], [700, "narrow"], [1500, "two"]] as [number, string][]) {
    const p = await signPage({ width });
    p.send(OPEN_CLAUDE);
    await tick(120);
    const at = (p.win as Fake).setupPlaces();
    assert.equal(at.mode, mode, String(width));
    if (mode === "narrow") {
      assert.equal(p.els.pair.classes.has("narrow"), true);
      assert.equal(p.els.pair.classes.has("covered"), true, "the install box is hidden once it is covered");
      assert.equal(p.els.pair.vars["--pairw"], undefined);
      assert.equal(at.sign.left, at.install.left, "over the install box");
      assert.deepEqual((p.transforms.boxwrap || []).filter(t => t !== ""), [], "the install box does not move");
      p.send({ type: "signin-close" });
      await tick(120);
      assert.equal(p.els.pair.classes.has("covered"), false, "and shown again when it closes");
    } else {
      assert.equal(p.els.pair.classes.has("narrow"), false);
    }
  }
  assert.equal(min, 864);
});

test("a click on the install box puts the focus back in the sign-in box while it is open, and the close gives it back to the install box", async () => {
  const p = await signPage();
  p.send(OPEN_CLAUDE);
  await tick(120);
  const signFocus = p.sign().focused, installFocus = p.install.focused;
  p.els.term.click();
  assert.equal(p.sign().focused, signFocus + 1);
  assert.equal(p.install.focused, installFocus);
  p.part("sib-box").click();
  assert.equal(p.sign().focused, signFocus + 2);
  p.send({ type: "signin-close" });
  await tick(120);
  assert.equal(p.install.focused, installFocus + 1, "the install box takes the focus back when the other has slid out");
  p.els.term.click();
  assert.equal(p.install.focused, installFocus + 2, "and a click on it is its own again");
  assert.equal(p.named("signInClosed").length, 1);
});

test("closing is the reverse: the box leaves the way it came, the install box returns to the centre, and the page says when it is done", async () => {
  const p = await signPage();
  p.send(OPEN_CLAUDE);
  await tick(120);
  p.send({ type: "signin-close" });
  assert.equal(p.els.pair.classes.has("sliding"), true);
  assert.equal(p.transforms.boxwrap.at(-1), "", "the install box goes back to where it was");
  assert.equal(p.transforms.signwrap.at(-1), `translate(${1200 - ((1200 - 520) / 2 + 520 + 24)}px, 0)`, "out past the window's right edge");
  assert.equal(p.named("signInClosed").length, 0);
  await tick(120);
  assert.equal(p.named("signInClosed").length, 1);
  assert.equal(p.els.pair.vars["--pairw"], undefined);
  assert.equal(p.els.signwrap.classes.has("shown"), false);
  const at = (p.win as Fake).setupPlaces();
  assert.equal(at.mode, "single");
  assert.equal(at.install.left + at.install.width / 2, 600, "the install box is centred again");
});

test("a window that is resized while the box is open is laid out again with no motion, and the sign-in box stays as tall as the install box", async () => {
  const p = await signPage({ width: 1200 });
  p.send(OPEN_CLAUDE);
  await tick(120);
  p.win.innerWidth = 1000;
  for (const f of p.resizes) f();
  assert.equal(p.els.pair.vars["--pairw"], "474px");
  assert.equal(p.els.pair.classes.has("sliding"), false);
  assert.equal(p.els.boxwrap.style.transform, "translateX(-249px)");
  p.win.innerWidth = 880;
  for (const f of p.resizes) f();
  assert.equal((p.win as Fake).setupPlaces().mode, "narrow");
  assert.equal(p.els.pair.vars["--pairw"], undefined);
  // the install box's height is the sign-in box's, at every moment
  const watchers = p.observers.filter(o => o.element === p.els.term);
  assert.equal(watchers.length, 2, "the install box is watched to refit it and to size the other box");
  p.els.term.rect = () => ({ left: 0, top: 0, width: 400, height: 300 });
  for (const watch of watchers) watch.callback();
  assert.equal(p.part("sib-box").style.height, "300px");
});

test("an install box made narrower for the sign-in box (a window under 1092 wide) is drawn again at its new width once the installer has ended, its words whole, and again when it widens", async () => {
  const p = await signPage({ width: 1000 });
  const fit = () => { for (const watch of p.observers.filter(o => o.element === p.els.term)) watch.callback(); };
  // since the last reset, what the box was given, its colour sequences taken out
  const drawn = () => { const w = p.install.writes; return w.slice(w.lastIndexOf("<reset>") + 1).join("").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""); };
  const line = "\x1b[32m✓\x1b[0m facilitator command and agent skill installed\r\n";
  p.send({ type: "data", text: line });
  await tick(40);
  assert.equal(p.install.cols, 48);
  // while the installer runs, a new width is xterm's alone: nothing is drawn again under it
  p.win.innerWidth = 540;
  fit();
  assert.equal(p.install.cols, 47);
  assert.equal(p.install.writes.includes("<reset>"), false, "never while the installer runs");
  p.win.innerWidth = 1000;
  fit();
  // the installer ended with 4 and the sign-in box opens: both boxes are 474 wide, so 43 cells across
  p.send({ type: "data", text: "Sign in so Facilitator can start your agents.\r\n" });
  await tick(40);
  p.send(OPEN_CLAUDE);
  fit();
  assert.equal(p.install.cols, 43);
  assert.equal(drawn(), "✓ facilitator command and agent skill\r\ninstalled\r\nSign in so Facilitator can start your\r\nagents.\r\n");
  assert.equal(p.install.writes.at(-1), "\x1b[?25l", "its cursor stays hidden");
  // a line the app writes into it later is part of what is drawn again
  p.send({ type: "data", text: "\r\n\x1b[32m✓\x1b[0m Signed in to Claude Code.\r\n" });
  await tick(120);
  p.send({ type: "signin-close" });
  await tick(120);
  fit();
  assert.equal(p.install.cols, 48);
  assert.equal(drawn(), "✓ facilitator command and agent skill installed\r\nSign in so Facilitator can start your agents.\r\n\r\n✓ Signed in to Claude Code.\r\n");
});

test("with Reduce motion nothing travels: the install box is at its place at once and the sign-in box fades in where it stands, and out again", async () => {
  const p = await signPage({ reduce: true });
  p.send(OPEN_CLAUDE);
  assert.equal(p.els.pair.classes.has("fading"), true);
  assert.equal(p.els.pair.classes.has("sliding"), false);
  assert.equal(p.transforms.boxwrap.at(-1), `translateX(-272px)`);
  assert.deepEqual([...new Set(p.transforms.signwrap)], ["translateX(-272px)"], "it was never put at the window's edge");
  assert.equal(p.els.signwrap.style.opacity, "1");
  await tick(120);
  assert.equal(p.named("signInStart").length, 1);
  p.send({ type: "signin-close" });
  assert.equal(p.els.signwrap.style.opacity, "0");
  assert.equal(p.transforms.boxwrap.at(-1), "", "the install box returns at once");
  assert.ok(p.transforms.signwrap.every(t => t === "translateX(-272px)"), "and the sign-in box never travelled out");
  await tick(120);
  assert.equal(p.named("signInClosed").length, 1);
});

test("the direction the box comes from is the layout's one constant: from below it rises into its place", async () => {
  const p = await signPage({ layoutOverride: { ENTER_FROM: "below" } });
  p.send(OPEN_CLAUDE);
  assert.equal(p.transforms.signwrap[0], `translate(-272px, ${800 - 120}px)`);
  assert.equal(p.transforms.signwrap[1], "translateX(-272px)");
});

test("the program's output goes to the box; the done line has its tick in green and no button, a failure has the button, focused, or where asked the question whether to continue without, with Yes and No", async () => {
  const p = await signPage();
  p.send(OPEN_CLAUDE);
  await tick(120);
  const sign = p.sign();
  p.send({ type: "signin-data", text: "Opening browser to sign in…\r\n" });
  await tick(60);
  assert.ok(p.shown(sign).includes("Opening browser to sign in…"));
  // the sign-in box's keys go to the app
  sign.typed("code\r");
  assert.deepEqual(p.named("signInWrite")[0].args, ["code\r"]);
  p.send({ type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  assert.ok(sign.writes.join("").includes("\x1b[32m✓\x1b[0m Signed in to Claude Code."));
  // nothing under the box after the done line, its row's height kept so that nothing moves
  assert.equal(p.part("sib-acts").classes.has("empty"), true);
  assert.equal(p.part("sib-acts").hidden, false);
  assert.ok(sign.writes.includes("\x1b[?25l"), "the cursor is hidden once the program has ended");
  // a failure with no other agent chosen: the failure line and the button that runs it again, focused
  p.send({ ...OPEN_CLAUDE, type: "signin-reset" });
  assert.equal(p.part("sib-acts").hidden, false);
  assert.equal(p.part("sib-acts").classes.has("empty"), false, "a new run shows the button's row again");
  assert.equal(p.els.signask.hidden, true);
  p.send({ type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again" });
  await tick(40);
  assert.ok(p.shown(sign).endsWith("⚠ Claude Code is not signed in yet.\r\n"));
  assert.equal(p.part("sib-btn").textContent, "Try again");
  assert.equal(p.part("sib-btn").disabled, false);
  assert.equal(p.part("sib-acts").hidden, false);
  assert.equal(p.els.signask.hidden, true, "with no way on without it, only Try again");
  assert.ok(p.part("sib-btn").focused > 0, "Try again takes the focus, so Enter presses it");
  // and the page's own focus asks for the outline to show, so it is the page's black one and not nothing at all
  assert.deepEqual({ ...p.part("sib-btn").focusedWith.at(-1) }, { focusVisible: true });
  p.part("sib-btn").click();
  assert.deepEqual(JSON.parse(JSON.stringify(p.named("signInAgain")[0].args)), [{ cols: sign.cols, rows: sign.rows }]);
  assert.equal(p.part("sib-btn").disabled, true);
  p.send({ ...OPEN_CLAUDE, type: "signin-reset" });
  assert.equal(p.part("sib-btn").disabled, false, "a new run gives the button back");
  // a failure where another agent is chosen: the question in the button's place, with Yes and No, No focused so Enter
  // never goes on without it
  const ask = { question: "Would you like to continue without Claude Code?", yes: "Yes", no: "No" };
  p.send({ type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again", ask });
  assert.equal(p.els.signask.hidden, false);
  assert.equal(p.part("sib-acts").hidden, true, "the question stands in Try again's place");
  assert.equal(p.els.signquestion.textContent, "Would you like to continue without Claude Code?");
  assert.equal(p.els.signyes.textContent, "Yes");
  assert.equal(p.els.signno.textContent, "No");
  assert.ok(p.els.signno.focused > 0);
  assert.deepEqual({ ...p.els.signno.focusedWith.at(-1) }, { focusVisible: true });
  assert.equal(p.els.signyes.focused, 0);
  // No: nothing is asked of the app, and the box stays as it is with Try again, focused
  const tries = p.part("sib-btn").focused;
  p.els.signno.click();
  assert.equal(p.named("signInSkip").length, 0);
  assert.equal(p.named("signInAgain").length, 1, "No runs nothing again");
  assert.equal(p.els.signask.hidden, true);
  assert.equal(p.part("sib-acts").hidden, false);
  assert.equal(p.part("sib-btn").textContent, "Try again");
  assert.equal(p.part("sib-btn").disabled, false);
  assert.ok(p.part("sib-btn").focused > tries, "Try again takes the focus after No");
  assert.deepEqual({ ...p.part("sib-btn").focusedWith.at(-1) }, { focusVisible: true });
  // a later failure asks again; Yes goes on without it, once
  p.send({ ...OPEN_CLAUDE, type: "signin-reset" });
  assert.equal(p.els.signask.hidden, true, "a new run takes the question away");
  p.send({ type: "signin-end", ok: false, line: "⚠ x", button: "Try again", ask });
  assert.equal(p.els.signask.hidden, false);
  assert.equal(p.els.signyes.disabled, false);
  p.els.signyes.click();
  assert.equal(p.named("signInSkip").length, 1);
  assert.equal(p.els.signyes.disabled, true);
  assert.equal(p.els.signno.disabled, true);
  // the done line takes the question away
  p.send({ type: "signin-end", ok: true, line: "✓ Signed in to Codex." });
  assert.equal(p.els.signask.hidden, true);
  assert.equal(p.part("sib-acts").hidden, false);
  assert.equal(p.part("sib-acts").classes.has("empty"), true, "and its button row is empty, its height kept");
});

test("text addresses a program printed are links, wrapped rows joined, without the full stop that ends the sentence; each is handed to the app", async () => {
  const p = await signPage();
  p.send(OPEN_CLAUDE);
  await tick(120);
  const sign = p.sign();
  assert.equal(sign.providers.length, 1);
  assert.equal(p.install.providers.length, 0, "only the sign-in box finds plain addresses");
  const url = "https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_X&state=abc";
  sign.cols = 40;
  const text = "Open: " + url + ".";
  sign.rowsOfText = [{ text: "Starting local login server.", isWrapped: false }, { text: text.slice(0, 40), isWrapped: false },
                     { text: text.slice(40, 80), isWrapped: true }, { text: text.slice(80), isWrapped: true }, { text: "after", isWrapped: false }];
  const found = (line: number) => new Promise<Fake[] | undefined>(done => sign.providers[0].provideLinks(line, done));
  assert.equal(await found(1), undefined, "a line with no address");
  assert.equal(await found(5), undefined);
  for (const line of [2, 3, 4]) {
    const links = (await found(line))!;
    assert.equal(links.length, 1, String(line));
    assert.equal(links[0].text, url);
    assert.deepEqual(JSON.parse(JSON.stringify(links[0].range)), { start: { x: 7, y: 2 }, end: { x: ((6 + url.length - 1) % 40) + 1, y: 2 + Math.floor((6 + url.length - 1) / 40) } });
  }
  (await found(3))![0].activate({}, url);
  assert.deepEqual(p.named("open")[0].args, [url]);
});

test("the page loads the shared box's script and sheet, which hold the box and its look; the page's own sheet holds the install box and the black focus outline", () => {
  const html = fs.readFileSync(path.join(SRC, "setup", "setup.html"), "utf8");
  assert.match(html, /<div id="pair">\s*<div id="boxwrap"><div id="term" class="termbox"><\/div>/);
  assert.match(html, /<div id="signwrap"><div id="signhost"><\/div>\s*<div id="signask" hidden><p id="signquestion"><\/p><button id="signyes" type="button"><\/button><button id="signno" type="button"><\/button><\/div>/);
  assert.doesNotMatch(html, /signskip/);
  // the box's sheet and script come before the page's own
  assert.ok(html.indexOf('href="sign-in-box.css"') < html.indexOf('href="setup.css"'));
  assert.ok(html.indexOf('src="sign-in-box.js"') < html.indexOf('src="setup.js"'));
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  assert.match(css, /\.termbox\{[^}]*border-radius:12px/);
  assert.match(css, /#signwrap\{[^}]*left:calc\(100% \+ var\(--pair-gap\)\)/);
  assert.doesNotMatch(css, /#432BFF/i, "no purple");
  // every button of the page wears the page's black outline when it is focused by keys or by the page, never Chromium's blue ring
  assert.match(css, /button\{outline:none\}\s*button:focus-visible\{outline:2px solid var\(--ink\); outline-offset:2px\}/);
  // the box's own sheet: its look, its x, its button and their outline, with its own variable names and no copy of the layout numbers
  const box = fs.readFileSync(path.join(SRC, "setup", "sign-in-box.css"), "utf8");
  assert.match(box, /\.sib-box\{[^}]*border-radius:12px/);
  assert.match(box, /\.sib-btn:focus-visible, \.sib-x:focus-visible\{outline:2px solid var\(--sib-ink\); outline-offset:2px\}/);
  assert.match(box, /height:var\(--sib-bar\)/);
  assert.match(box, /height:var\(--sib-fade\)/);
  assert.doesNotMatch(box, /\b60px\b/, "the bar's height is the app's number");
  assert.doesNotMatch(box, /#432BFF/i, "no purple");
  assert.doesNotMatch(box, /var\(--(?!sib-)/, "it leans on none of either page's variables");
});

// setup.js as the phone's box (mode=phone): which of its buttons stand under the box as the steps run, end well and stop. the box
// is 626 wide and boxHeight high, and the code's ink stands on the buffer's lines ink[0] to ink[1], in columns 10 to 29. the page
// takes the phone's messages one at a time, each once the one before has done its fading: settle() waits for that (a page with
// no layout in its query fades at once). the page itself (<html>), xterm's screen and the button row keep their classes
async function phoneBox({ boxHeight = 30 * 20 + 32, ink = [2, 5], wait = "" } = {}) {
  const els: Record<string, any> = {};
  for (const id of ["homeversion", "xtermcss", "term", "action", "again", "close"]) els[id] = fakeElement(id);
  els.again.focus = () => {};
  const screen = { style: {} as Record<string, string>, classList: fakeClasses(), addEventListener() {}, removeEventListener() {},
                   getBoundingClientRect: () => ({ left: 18, top: 16 }) };
  Object.assign(els.term, { clientWidth: 59 * 10 + 36, clientHeight: boxHeight, firstElementChild: { style: {} },
                            querySelector: () => screen, getBoundingClientRect: () => ({ left: 0, top: 0, width: 626, height: boxHeight }) });
  let listen: (message: any) => void = () => {};
  const properties: Record<string, string> = {};
  const classes: string[] = [];
  const page = fakeClasses();
  const calls: string[] = [];
  const lines = Math.max(24, ink[1] + 1);
  class Terminal {
    cols = 80; rows = 24; options: any; written: string[] = []; scrolled: (string | number)[] = [];
    _core: any;
    constructor(options: any) {
      this.options = options;
      const term = this;
      // the cells grow and shrink with the type: 10 by 20 at the installer's 17px
      this._core = { _renderService: { dimensions: { css: { get cell() { return { width: 10 * term.options.fontSize / 17, height: 20 * term.options.fontSize / 17 }; } } } } };
      terminals.push(this);
    }
    // the code's ink for the centring: lines ink[0] to ink[1], columns 10 to 29, each cell with a character
    buffer = { active: { length: lines, viewportY: 0, getNullCell: () => ({}),
      getLine: (y: number) => (y < 0 || y >= lines ? undefined : { getCell: (x: number) => ({ getChars: () => (y >= ink[0] && y <= ink[1] && x >= 10 && x <= 29 ? "X" : ""), getBgColorMode: () => 0, getWidth: () => 1 }) }) } };
    open() {} resize(c: number, r: number) { this.cols = c; this.rows = r; }
    write(text?: string, done?: () => void) { if (text) this.written.push(text); if (done) done(); }
    onData() {} focus() {} reset() {}
    scrollToTop() { this.scrolled.push("top"); } scrollToLine(line: number) { this.scrolled.push(line); }
  }
  const terminals: Terminal[] = [];
  const bridge = { start: async () => true, write() {}, resize() {}, again: () => calls.push("again"), reload() {}, open() {},
                   close: () => calls.push("close"), on: (f: (message: any) => void) => { listen = f; } };
  const document = {
    getElementById: (id: string) => els[id],
    createElement: (tag: string) => fakeElement(tag),
    documentElement: { style: { setProperty: (name: string, value: string) => { properties[name] = value; } },
                       classList: { add: (name: string) => { classes.push(name); page.add(name); }, remove: (name: string) => page.remove(name),
                                    contains: (name: string) => page.contains(name) },
                       addEventListener() {}, removeEventListener() {} },
    head: { appendChild: (script: any) => setTimeout(() => script.onload()) },
  };
  // the wait line's frames come on an interval that never ends by itself: it is not one that keeps the test's process alive
  const timers = { setTimeout, clearTimeout, clearInterval, setInterval: (f: () => void, ms: number) => setInterval(f, ms).unref() };
  runSetupPage({
    document, location: { search: "?vendor=/vendor&version=v0.0.0&mode=phone" + (wait ? "&wait=" + encodeURIComponent(wait) : "") }, URLSearchParams,
    ...timers, window: { facilitatorSetup: bridge, ...timers }, Promise, Error, Terminal,
    ResizeObserver: class { observe() {} },
  });
  await new Promise(done => setTimeout(done, 20));
  const send = (message: any) => listen(message);
  const settle = (ms = 30) => new Promise(done => setTimeout(done, ms));
  // whether xterm's screen and the button row are faded out now
  const gone = () => ({ screen: screen.classList.contains("gone"), action: els.action.classList.contains("gone") });
  return { els, send, settle, gone, properties, classes, page, calls, terminals, screen };
}

test("the phone's box: Close while the steps run and after a stop, Done alone after a good end, and Close again for the next run", async () => {
  const box = await phoneBox();
  assert.equal(box.els.close.hidden, false, "Close stands under the box from the start");
  assert.equal(box.els.again.hidden, true, "no other button while the steps run");
  box.send({ type: "stopped", button: "Try again", report: false });
  await box.settle();
  assert.equal(box.els.again.hidden, false);
  assert.equal(box.els.again.textContent, "Try again");
  assert.equal(box.els.close.hidden, false, "Close stays after a stop");
  box.send({ type: "clear" });
  await box.settle();
  assert.equal(box.els.again.hidden, true);
  assert.equal(box.els.close.hidden, false);
  box.send({ type: "finished", button: "Done" });
  await box.settle();
  assert.equal(box.els.again.textContent, "Done");
  assert.equal(box.els.again.hidden, false);
  assert.equal(box.els.close.hidden, true, "Done stands alone: it puts the box away as Close does");
  box.els.again.click();
  await box.settle();
  assert.deepEqual(box.calls, ["close"]);
  // the next run (Set up your phone pressed again) brings Close back
  box.send({ type: "clear" });
  await box.settle();
  assert.equal(box.els.close.hidden, false);
  assert.equal(box.els.again.hidden, true);
});

test("the phone's box is the installer's page as it is, on the whole window: the same box and type, the rows touching only while the code is on show", async () => {
  const box = await phoneBox();
  assert.deepEqual(box.classes, ["phone", "in"], "the page is the phone's (setup.css keeps the logo and the box where the installer has them), and has faded in");
  assert.equal("--boxw" in box.properties, false, "no size of its own: the box is the installer's size");
  const term = box.terminals[0];
  assert.equal(term.options.lineHeight, 1.3, "the steps stand as the installer's do");
  box.send({ type: "data", text: "The phone client puts your board on your phone.\r\n" });
  await box.settle();
  assert.equal(term.options.lineHeight, 1.3);
  // the steps clear the box just before the code: its half-blocks meet only where the rows have no space between them
  box.send({ type: "data", text: "\x1b[2J\x1b[H  code\r\n" });
  await box.settle();
  assert.equal(term.options.lineHeight, 1);
  // the code and its line stand as one group in the middle of the white box, both ways: the ink's middle (here rows 2 to 5, columns 10
  // to 29 of 10 by 20 cells, in a screen that starts 18 across and 16 down) is moved to the middle of the 626 by 632 box
  assert.equal(box.screen.style.transform, "translate(95px, 220px)");
  box.send({ type: "finished", button: "Done" });
  await box.settle();
  assert.equal(term.options.lineHeight, 1, "the code stays as it is while Done is shown");
  assert.equal(box.screen.style.transform, "translate(95px, 220px)", "and so does its place");
  box.send({ type: "clear" });
  await box.settle();
  assert.equal(term.options.lineHeight, 1.3, "the next run begins with the installer's spacing");
  assert.equal(box.screen.style.transform, "", "and the steps stand where the installer's words do");
  box.send({ type: "data", text: "\x1b[2J\x1b[H" });
  box.send({ type: "stopped", button: "Try again", report: false });
  await box.settle();
  assert.equal(term.options.lineHeight, 1.3, "a stop shows its words with the installer's spacing");
  assert.equal(box.screen.style.transform, "", "and where the installer's words stand");
});

test("the phone's screen fades in once its box has its size, with the installer's wait line in the box and no cursor: never an empty box", async () => {
  const box = await phoneBox({ wait: "Getting the QR code" });
  assert.deepEqual(box.classes, ["phone", "in"]);
  const term = box.terminals[0];
  assert.equal(term.written[0], "\x1b[?25l\r\x1b[2K⠋ Getting the QR code", "the box's first drawing is the wait line, the cursor hidden");
  await box.settle(250);
  const frames = term.written.filter(text => text.startsWith("\r\x1b[2K") && text.endsWith(" Getting the QR code")).map(text => text.slice(5, -20));
  assert.deepEqual(frames.slice(0, 2), ["⠙", "⠹"], "the line is drawn again with the installer's next frames");
  // the installer's own wait line (Spinner in app/facilitator, which first run's downloads show): the same frames, at the same pace
  const cli = fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "app", "facilitator"), "utf8");
  const page = fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8");
  const theirs = /^SPINNER_FRAMES = "([^"]+)"$/m.exec(cli)![1];
  assert.equal(/const SPINNER_FRAMES = "([^"]+)", SPINNER_MS = (\d+);/.exec(page)![1], theirs);
  assert.equal(Number(/SPINNER_MS = (\d+);/.exec(page)![1]) / 1000, Number(/while not self\.done\.wait\(([0-9.]+)\):/.exec(cli)![1]));
  // a run's clear (the first one, as the steps start) leaves the wait line where it is, and nothing fades: the terminal's reset goes
  // in one write with the line, so that the box is never drawn empty between them
  box.send({ type: "clear" });
  await box.settle();
  assert.deepEqual(box.gone(), { screen: false, action: false });
  assert.ok(term.written.includes("\x1bc\x1b[?25l\r\x1b[2K⠋ Getting the QR code"));
  assert.ok(!term.written.some(text => text.includes("\x1b[?25h")), "the cursor showed in a box with nothing in it");
});

test("the steps' first words take the wait line's place by fading: the box fades out, the line goes, and the words fade in with the cursor after them", async () => {
  const box = await phoneBox({ wait: "Getting the QR code" });
  const term = box.terminals[0];
  box.send({ type: "data", text: "Would you like to use the phone client? (y\u00a0/\u00a0n) " });
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(box.gone(), { screen: true, action: false }, "the words came into the box before it had faded out");
  await box.settle(80);
  assert.deepEqual(box.gone(), { screen: false, action: false });
  const erased = term.written.indexOf("\r\x1b[2K\x1b[?25h");
  const words = term.written.findIndex(text => text.includes("Would"));
  assert.ok(erased > 0 && words > erased, "the wait line was not erased, the cursor shown, before the words");
  const after = term.written.length;
  await box.settle(250);
  assert.ok(!term.written.slice(after).some(text => text.includes("Getting the QR code")), "the wait line came back over the words");
});

test("the code is drawn unseen, with the wait line and Close faded out, and comes in whole with Done once the steps end well", async () => {
  const box = await phoneBox({ wait: "Getting the QR code" });
  const term = box.terminals[0];
  // the code's clear on a box that shows only the wait line: the line stays, with no fade
  box.send({ type: "data", text: "\x1b[2J\x1b[H" });
  await box.settle();
  assert.deepEqual(box.gone(), { screen: false, action: false });
  // the clear and the wait line in one write, so that the box is never drawn empty between them
  assert.ok(term.written.includes("\x1b[2J\x1b[3J\x1b[H\x1b[?25l\r\x1b[2K⠋ Getting the QR code"), "the wait line did not stay after the clear");
  box.send({ type: "data", text: "  code\r\n" });
  await box.settle();
  assert.deepEqual(box.gone(), { screen: true, action: true }, "the code was shown before the steps ended, or Close stayed");
  assert.equal(term.options.lineHeight, 1);
  box.send({ type: "finished", button: "Done" });
  await box.settle();
  assert.deepEqual(box.gone(), { screen: false, action: false }, "the code and Done did not come in together");
  assert.equal(box.els.again.textContent, "Done");
  assert.equal(box.els.close.hidden, true);
  assert.ok(!term.written.some(text => text.includes("\x1b[?25h")), "the cursor showed with the code");
  // a stop in the code's place comes in the same way, its words at the installer's spacing, with Try again beside Close
  const stop = await phoneBox();
  stop.send({ type: "data", text: "\x1b[2J\x1b[H" });
  stop.send({ type: "data", text: "Tailscale HTTPS is off for this tailnet.\r\n" });
  await stop.settle();
  assert.deepEqual(stop.gone(), { screen: true, action: true });
  stop.send({ type: "stopped", button: "Try again", report: false });
  await stop.settle();
  assert.deepEqual(stop.gone(), { screen: false, action: false });
  assert.equal(stop.terminals[0].options.lineHeight, 1.3);
  assert.equal(stop.els.again.hidden, false);
  assert.equal(stop.els.close.hidden, false);
});

test("a run that never says it has ended after its code shows the code and Close all the same, a second after it began to come", async () => {
  const box = await phoneBox();
  box.send({ type: "data", text: "\x1b[2J\x1b[H  code\r\n" });
  await box.settle(500);
  assert.deepEqual(box.gone(), { screen: true, action: true });
  await box.settle(700);
  assert.deepEqual(box.gone(), { screen: false, action: false }, "the code stayed unseen, and Close with it");
  assert.equal(box.els.close.hidden, false);
});

test("Close and Done fade the page out over the board, and only then is the app asked to put it away; the button keeps its look", async () => {
  const box = await phoneBox();
  box.els.close.click();
  assert.equal(box.page.contains("in"), false, "the page did not begin to fade out");
  assert.deepEqual(box.calls, [], "the app was asked to put the page away before it had faded out");
  box.els.close.click();
  await box.settle();
  assert.deepEqual(box.calls, ["close"], "one press, one close");
  const done = await phoneBox();
  done.send({ type: "finished", button: "Done" });
  await done.settle();
  done.els.again.click();
  assert.equal(done.els.again.disabled, false, "Done greyed out in a single frame as the page began to fade");
  await done.settle();
  assert.deepEqual(done.calls, ["close"]);
  // the fades the page and its parts make, in its sheet: first run's, the second box's with Reduce motion (--fade-ms, linear)
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  assert.match(css, /html\.phone #term \.xterm-screen, html\.phone #action\{transition:opacity var\(--fade-ms\) linear\}/);
  assert.match(css, /html\.phone #term \.xterm-screen\.gone, html\.phone #action\.gone\{opacity:0\}/);
  assert.match(css, /#pair\.fading #signwrap\{transition:opacity var\(--fade-ms\) linear\}/, "first run's own fade is not this one");
});

test("in a box too short for the code at the installer's type, the type is made smaller until the code and its line fit, whole and centred, and the next run has the installer's type again", async () => {
  // 19 lines (the code and its line, buffer lines 0 to 18) in a box with 300px for them: at 17px a line is 20px, 380 in all, so the
  // type is the largest that fits, 13px, where a line is 15.3px
  const box = await phoneBox({ boxHeight: 300 + 32, ink: [0, 18] });
  const term = box.terminals[0];
  box.send({ type: "data", text: "The phone client puts your board on your phone.\r\n" });
  box.send({ type: "data", text: "\x1b[2J\x1b[H" });
  box.send({ type: "data", text: "  code\r\n" });
  await box.settle(100);
  assert.ok(term.written.some(text => text.includes("\x1b[2J\x1b[3J")), "the code's clear empties the scrollback too, so the box holds the code alone");
  assert.equal(term.options.fontSize, 13);
  assert.equal(term.rows, 19, "the box holds every line of the code and its line");
  // the ink's middle (columns 10 to 29 and lines 0 to 18 of 7.65 by 15.3 cells, in a screen 18 across and 16 down) to the box's
  assert.equal(box.screen.style.transform, "translate(142px, 5px)");
  box.send({ type: "finished", button: "Done" });
  await box.settle();
  assert.equal(term.options.fontSize, 13, "the code stays as it is while Done is shown");
  box.send({ type: "clear" });
  await box.settle();
  assert.equal(term.options.fontSize, 17, "the next run's words are in the installer's type");
  assert.equal(term.options.lineHeight, 1.3);
  assert.equal(box.screen.style.transform, "");
});

test("the code fits at the installer's type where there is room, and a box too short for the smallest type shows the code from its top and scrolls", async () => {
  const roomy = await phoneBox({ boxHeight: 380 + 32, ink: [0, 18] });
  roomy.send({ type: "data", text: "\x1b[2J\x1b[H  code\r\n" });
  await roomy.settle(100);
  assert.equal(roomy.terminals[0].options.fontSize, 17, "19 lines of 20px fit 380px");
  assert.deepEqual(roomy.terminals[0].scrolled, []);
  // 150px: 19 lines need 224px even at 10px, below which a phone may not read the code. the type stops at 10px, the group stands
  // from the box's top (moved across only), and the box is scrolled to the code's first line
  const short = await phoneBox({ boxHeight: 150 + 32, ink: [0, 18] });
  const term = short.terminals[0];
  short.send({ type: "data", text: "\x1b[2J\x1b[H  code\r\n" });
  await short.settle(100);
  assert.equal(term.options.fontSize, 10);
  assert.ok(term.scrolled.includes("top"));
  assert.equal(short.screen.style.transform, "translate(177px, 0px)");
});
