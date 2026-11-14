// the two decisions of the first-open setup (ts/pure/setup.ts): what the installer's end
// means, and when a release build moves itself into Applications; the board's first
// page after the setup moved in a board set up earlier, which is asked to open on home
// (main.js's own setupDone, boardPage and commit, run in a vm); and, in a vm too, the
// setup page that could not start, the install pages its box opens, the Python the
// installer is handed, and the raw line of a step that failed without saying why, in the
// status view
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { setupOutcome, BUTTONS, LINKS, movesToApplications }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");

test("exit 0 starts the board, exit 3 is Check again, every other end is Try again", () => {
  assert.equal(setupOutcome(0), "done");
  assert.equal(setupOutcome(3), "check-again");
  for (const code of [1, 2, 130, 127, 255, null, undefined]) assert.equal(setupOutcome(code), "try-again", String(code));
  assert.deepEqual(BUTTONS, { "check-again": "Check again", "try-again": "Try again" });
});

test("only a release build, outside a test run and outside Applications, moves itself", () => {
  const yes = { layout: "app", testRun: false, inApplications: false };
  assert.equal(movesToApplications(yes), true);
  assert.equal(movesToApplications({ ...yes, inApplications: true }), false);
  assert.equal(movesToApplications({ ...yes, testRun: true }), false);
  for (const layout of ["checkout", null]) assert.equal(movesToApplications({ ...yes, layout }), false, String(layout));
});

test("the test channel's setup verb takes state, type, lines and again", () => {
  assert.deepEqual(parseCommand('{"do":"setup"}'), { verb: "setup", op: "state" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"type","text":"y"}'), { verb: "setup", op: "type", text: "y" });
  assert.deepEqual(parseCommand('{"do":"setup","op":"lines"}'), { verb: "setup", op: "lines" });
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
  return { id, textContent: "", hidden: true, disabled: false, href: "", src: "", onload: null, onerror: null,
           addEventListener(type: string, listen: Function) { if (type === "click") clicks.push(listen); },
           click() { for (const listen of clicks) listen(); } };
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
  const document = {
    getElementById: (id: string) => els[id],
    createElement: (tag: string) => fakeElement(tag),
    head: { appendChild: (script: any) => setTimeout(() => script.onerror()) },
  };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8"), {
    document, location: { search: "?vendor=/nowhere&version=v0.0.0" }, URLSearchParams, setTimeout, clearTimeout,
    window: { facilitatorSetup: bridge }, Promise, Error,
  });
  await new Promise(done => setTimeout(done, 20));
  return { boxwrap, els, calls };
}

test("a setup page that could not start shows its line with the window's Try again under it, which loads the page again", async () => {
  const { boxwrap, els, calls } = await notStarted();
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

// setup-view.js with stand-ins for electron and the shells: the handlers it gives the page
function setupView(reports: AppReportsApi | null = null) {
  const handlers = new Map<string, Function>();
  const reloads: string[] = [];
  const opened: string[] = [];
  // what the installer was started with
  const started: { folder: string; appPython?: string }[] = [];
  const page: any = { reload: () => reloads.push("reload"), setWindowOpenHandler() {}, on() {}, loadFile: async () => {},
                      isDestroyed: () => false, send() {} };
  class FakeShells { startSetup(options: { folder: string; appPython?: string }) { started.push(options); return { id: 7 }; } }
  const modules: Record<string, unknown> = {
    "node:path": path, "./pure/window-options": { PAPER: "#F5F4F1" }, "./shells": { Shells: FakeShells },
    "./pure/setup": require("../../src/pure/setup"), "./pure/board-folder": require("../../src/pure/board-folder"),
    electron: {
      WebContentsView: class { webContents = page; setBackgroundColor() {} setBounds() {} },
      app: { isPackaged: false, getSystemLocale: () => "en-US" },
      ipcMain: { handle: (name: string, f: Function) => handlers.set(name, f), on: (name: string, f: Function) => handlers.set(name, f) },
    },
  };
  const module: any = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "setup-view.js"), "utf8"), {
    require: (name: string) => modules[name], module, exports: module.exports, __dirname: "/app/src",
    process: { env: {}, resourcesPath: "/app/Resources" }, setTimeout, Error, String, Number,
  });
  const win = { on() {}, isDestroyed: () => false, getContentSize: () => [900, 700], contentView: { addChildView() {}, removeChildView() {} } };
  const view = new module.exports.SetupView(win, { folder: "/board", version: "0.0.0", log() {}, onDone() {}, reports,
                                                   openOutside: (url: string, why: string) => opened.push(`${url} ${why}`) });
  view.show();
  return { view, handlers, page, reloads, opened, started };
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

test("the box opens the two official install pages outside the app and nothing else", () => {
  const { handlers, page, opened } = setupView();
  const open = handlers.get("facilitator-setup-open")!;
  for (const url of LINKS) open({ sender: page }, url);
  for (const url of ["https://example.com/", "file:///etc/passwd", LINKS[0] + "?x", 42]) open({ sender: page }, url);
  open({ sender: {} }, LINKS[0]);
  assert.deepEqual(opened, LINKS.map(url => `${url} setup-link`));
  assert.deepEqual(LINKS, ["https://code.claude.com/docs/en/setup", "https://learn.chatgpt.com/docs/codex/cli"]);
  // the installer prints the same two addresses (keep in step)
  const install = fs.readFileSync(path.join(__dirname, "..", "..", "..", "..", "install.sh"), "utf8");
  assert.ok(install.includes(`CLAUDE_CODE_URL='${LINKS[0]}'`) && install.includes(`CODEX_URL='${LINKS[1]}'`));
  // the box hands a link it is clicked on to the app, which opens it outside
  assert.match(fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8"), /linkHandler: \{ activate: \(event, uri\) => bridge\.open\(uri\) \}/);
  // it shows each address without its https://, so each fits one line of the box
  assert.ok(install.includes(`printf '\\033]8;;%s\\007%s\\033]8;;\\007' "$1" "\${1#https://}"`), "the shown address");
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
  assert.match(page, /message\.type === "stopped"\) \{ term\.write\("\\x1b\[\?25l"\);/);
  assert.match(page, /message\.type === "clear"\) \{ wrap\.reset\(\); term\.reset\(\);/);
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
  vm.runInNewContext(fs.readFileSync(path.join(SRC, "setup", "setup.js"), "utf8"), {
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
