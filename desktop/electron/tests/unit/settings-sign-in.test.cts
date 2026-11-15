// Settings' sign-in (src/settings-sign-in.js) in a vm with stand-ins for electron and the shells, and the
// real runner (setup-sign-in.js) and the real Share.fromBoard that says which page is the board's own: who is
// answered, what the page is handed, how each call reaches the runner, one sign-in at a time, what ends a
// program, which addresses open, and that nothing of the box's output reaches the log. the programs the shells
// would run are never started; the real runner's own behaviour is in setup-sign-in.test.cts
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { SIGN_IN_LAYOUT, SIGN_IN_WORDS }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");

const SRC = path.join(__dirname, "..", "..", "src");
const VENDOR = path.join(__dirname, "..", "..", "..", "shared", "terminal", "vendor");
const ORIGIN = "http://127.0.0.1:8877";
type Fake = any;

function load(file: string, modules: Record<string, unknown>) {
  const module: Fake = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, file), "utf8"), {
    require: (name: string) => modules[name] ?? require(name), module, exports: module.exports, __dirname: SRC,
    process, setTimeout, clearTimeout, Error, String, Number, JSON, Object, Promise, Array, URL,
  });
  return module.exports;
}

// the board window and its page, with the frames the events name; an event as the page's preload sends one
function boardPage() {
  const frame = { url: ORIGIN + "/", isMain: true };
  const wc: Fake = { mainFrame: frame, isDestroyed: () => false };
  const win: Fake = { isDestroyed: () => false, webContents: wc };
  const eventFrom = (over: Fake = {}) => ({ sender: wc, senderFrame: frame, ...over });
  return { win, wc, frame, eventFrom };
}

function settingsHarness({ origin = ORIGIN as string | null, answers = {} as Record<string, string>, files = { box: SRC + "/setup", vendor: VENDOR } } = {}) {
  const handlers = new Map<string, Function>();
  const { win, wc, frame, eventFrom } = boardPage();
  const sent: SetupMessage[] = [];
  const logs: LogLine[] = [];
  const opened: string[] = [];
  const asked: string[][] = [];
  const started: { argv: string[]; cwd: string; env: Record<string, string>; cols?: number; rows?: number; lane?: string }[] = [];
  const written: { id: number; text: string }[] = [];
  const resized: { id: number; cols: number; rows: number }[] = [];
  const ended: number[] = [];
  const state = { endedAll: 0, endedAllNow: 0 };
  let hooks: Fake = null;
  class FakeShells {
    startCommand(options: (typeof started)[number]) { started.push(options); return { id: 40 + started.length }; }
    write(id: number, text: string) { written.push({ id, text }); return true; }
    resize(id: number, cols: number, rows: number) { resized.push({ id, cols, rows }); return true; }
    end(id: number) { ended.push(id); return Promise.resolve(); }
    endAll() { state.endedAll += 1; return Promise.resolve({ ended: 0, left: 0 }); }
    endAllNow() { state.endedAllNow += 1; }
  }
  const electron = { ipcMain: { handle: (name: string, f: Function) => handlers.set(name, f), on: (name: string, f: Function) => handlers.set(name, f) },
                     ShareMenu: class {} };
  const { Share } = load("share.js", { electron, "./pure/share": require("../../src/pure/share") });
  const share = new Share(win, { folder: "/nonexistent-facilitator-test-folder", origin: () => origin, log() {}, show: false });
  const { SettingsSignIn } = load("settings-sign-in.js", { electron, "./setup-sign-in": require("../../src/setup-sign-in"), "./pure/setup": require("../../src/pure/setup") });
  const agentAnswer = (name: string, state: string, program: boolean = true) => JSON.stringify({ env: { HOME: "/home/x", PATH: "/usr/bin" },
    agents: [{ name, label: name === "codex" ? "Codex" : "Claude Code", argv: program ? ["/copies/" + name, "login"] : null, state, used: true }] });
  const settings = new SettingsSignIn({
    folder: "/board", env: () => ({ A: "1" }), log: (line: LogLine) => logs.push(line), holdMs: 5,
    makeShells: (h: Fake) => { hooks = h; return new FakeShells(); },
    send: (message: SetupMessage) => sent.push(message),
    openOutside: (url: string, why: string) => opened.push(`${url} ${why}`),
    fromBoard: (event: Fake) => share.fromBoard(event),
    files,
    runHelper: async (words: string[]) => { asked.push(words); const name = words[1]; return answers[name] ?? agentAnswer(name, "signed-out"); },
  });
  const call = (channel: string, event: Fake, ...args: unknown[]) => handlers.get("facilitator-settings-signin-" + channel)!(event, ...args);
  return { settings, call, eventFrom, wc, frame, sent, logs, opened, asked, started, written, resized, ended, state, hooks: () => hooks, handlers, agentAnswer, win,
           types: () => sent.map(m => m.type) };
}

test("only the board's own page is answered: another sender, another frame or another address gets nothing, and nothing happens", async () => {
  const h = settingsHarness();
  const theirs = [{ sender: {}, senderFrame: h.frame }, { sender: h.wc, senderFrame: { url: ORIGIN + "/" } }, { sender: h.wc, senderFrame: { ...h.frame, url: "http://127.0.0.1:9999/" } },
                  { sender: h.wc, senderFrame: { ...h.frame, url: "https://example.com/" } }, { sender: h.wc, senderFrame: null }];
  for (const event of theirs) {
    assert.equal(await h.call("assets", event), null);
    assert.equal(await h.call("begin", event, "claude"), "refused");
    assert.equal(await h.call("start", event, { cols: 40, rows: 20 }), false);
    for (const channel of ["write", "resize", "again", "stop", "closed", "open"]) h.call(channel, event, { text: "x", cols: 4, rows: 4 }, "https://claude.com/x");
  }
  assert.deepEqual(h.sent, []);
  assert.deepEqual(h.asked, []);
  assert.deepEqual(h.started, []);
  // the board's own page, in the window's own main frame, on the board's address, is answered
  assert.equal(await h.call("begin", h.eventFrom(), "claude"), "opening");
  // and where the board has no address (it is not up) nobody is
  const down = settingsHarness({ origin: null });
  assert.equal(await down.call("begin", down.eventFrom(), "claude"), "refused");
});

test("the page is handed xterm's script and sheet, the box's script and sheet and the layout, as the app ships them, and never anything else", async () => {
  const h = settingsHarness();
  const got = await h.call("assets", h.eventFrom());
  assert.deepEqual(Object.keys(got).sort(), ["boxCss", "boxJs", "layout", "xtermCss", "xtermJs"]);
  assert.equal(got.xtermJs, fs.readFileSync(path.join(VENDOR, "xterm.js"), "utf8"));
  assert.equal(got.xtermCss, fs.readFileSync(path.join(VENDOR, "xterm.css"), "utf8"));
  assert.equal(got.boxJs, fs.readFileSync(path.join(SRC, "setup", "sign-in-box.js"), "utf8"));
  assert.equal(got.boxCss, fs.readFileSync(path.join(SRC, "setup", "sign-in-box.css"), "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(got.layout)), JSON.parse(JSON.stringify(SIGN_IN_LAYOUT)));
  // a file that cannot be read: nothing is handed over, and the log says so (an error line, no contents)
  const broken = settingsHarness({ files: { box: "/no/such/folder", vendor: VENDOR } });
  assert.equal(await broken.call("assets", broken.eventFrom()), null);
  assert.deepEqual(broken.logs.map(l => `${l.kind} ${l.event} ${l.level}`), ["settings sign-in-assets-missing error"]);
});

test("begin asks the operator about that agent alone and opens the box; start, write, resize and again go to the runner; a second begin is busy", async () => {
  const h = settingsHarness();
  assert.equal(await h.call("begin", h.eventFrom(), "claude"), "opening");
  assert.deepEqual(JSON.parse(JSON.stringify(h.asked)), [["--agent", "claude"]]);
  assert.deepEqual({ ...h.sent[0] }, { type: "signin-open", title: "Sign in to Claude Code", lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan],
                                       button: "Open the page again", close: "Close the sign-in" });
  assert.equal(h.started.length, 0, "nothing runs until the page has opened the row");
  assert.equal(await h.call("begin", h.eventFrom(), "codex"), "busy");
  assert.equal(await h.call("begin", h.eventFrom(), "claude"), "busy");
  assert.equal(await h.call("start", h.eventFrom(), { cols: 41, rows: 9 }), true);
  assert.equal(h.started.length, 1);
  assert.deepEqual(h.started[0].argv, ["/copies/claude", "login"]);
  assert.equal(h.started[0].cols, 41);
  assert.equal(h.started[0].rows, 9);
  assert.equal(h.started[0].lane, "sign-in");
  assert.equal(h.started[0].cwd, "/home/x");
  assert.deepEqual({ ...h.started[0].env }, { HOME: "/home/x", PATH: "/usr/bin", TERM: "xterm-256color", COLORTERM: "truecolor" });
  h.call("write", h.eventFrom(), { text: "abc\r" });
  h.call("resize", h.eventFrom(), { cols: 50, rows: 12 });
  assert.deepEqual(h.written, [{ id: 41, text: "abc\r" }]);
  assert.deepEqual(h.resized, [{ id: 41, cols: 50, rows: 12 }]);
  // "Open the page again": the program ends and starts once it has exited
  h.call("again", h.eventFrom(), { cols: 50, rows: 12 });
  assert.deepEqual(h.ended, [41]);
  h.hooks().onExit(41, 143, 0);
  assert.equal(h.started.length, 2);
  assert.deepEqual(h.types().filter(t => t === "signin-reset"), ["signin-reset"]);
});

test("an agent that is not one, or is signed in already, opens no box: refused, or the page is told it is signed in", async () => {
  const h = settingsHarness({ answers: { codex: JSON.stringify({ env: { HOME: "/h" }, agents: [{ name: "codex", label: "Codex", argv: ["/c", "login"], state: "ok", used: true }] }) } });
  for (const name of ["nobody", "", "__proto__", "constructor", 7, null, undefined, ["claude"]]) assert.equal(await h.call("begin", h.eventFrom(), name), "refused", String(name));
  assert.deepEqual(h.asked, [], "the operator is asked only about an agent that is one");
  assert.equal(await h.call("begin", h.eventFrom(), "codex"), "ok");
  assert.deepEqual(h.sent, []);
  assert.equal(h.settings.facts().phase, "idle", "and a new sign-in may begin");
  assert.equal(await h.call("begin", h.eventFrom(), "claude"), "opening");
});

test("the x and the page leaving end the program at once, with no failure line, and a new sign-in may begin; Settings closing is the x", async () => {
  const h = settingsHarness();
  await h.call("begin", h.eventFrom(), "claude");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  h.call("stop", h.eventFrom());
  assert.deepEqual(h.ended, [41]);
  assert.equal(h.settings.facts().phase, "idle");
  h.hooks().onExit(41, 129, 0);
  assert.equal(h.sent.some(m => m.type === "signin-end"), false, "no failure line");
  assert.deepEqual(h.logs.filter(l => l.kind === "settings").map(l => l.event), ["sign-in-started", "sign-in-stopped"]);
  // the page leaves (main says so)
  assert.equal(await h.call("begin", h.eventFrom(), "codex"), "opening");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  h.settings.end();
  assert.deepEqual(h.ended, [41, 42]);
  assert.equal(h.settings.facts().phase, "idle");
  // an end with nothing to end does nothing
  h.settings.end();
  assert.deepEqual(h.ended, [41, 42]);
});

test("the row shrunk after the done line: closed finishes the sign-in; the done line was said and the close sent first", async () => {
  const h = settingsHarness({ answers: {} });
  await h.call("begin", h.eventFrom(), "claude");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  // the program ends, and the operator now says it is signed in
  (h as Fake).settings.runner.runHelper = async () => h.agentAnswer("claude", "ok");
  h.hooks().onExit(41, 0, 0);
  await new Promise(done => setTimeout(done, 80));
  assert.deepEqual(h.types().slice(-2), ["signin-end", "signin-close"]);
  assert.deepEqual({ ...h.sent.at(-2) }, { type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  assert.equal(h.settings.facts().phase, "closing");
  h.call("closed", h.eventFrom());
  assert.equal(h.settings.facts().phase, "idle");
  assert.equal(await h.call("begin", h.eventFrom(), "codex"), "opening");
});

test("a sign-in page's address opens in the browser only while a program runs and only for the sign-in pages; any other, or one with no program, is dropped", async () => {
  const h = settingsHarness();
  const open = (url: unknown) => h.call("open", h.eventFrom(), url);
  open("https://claude.com/cai/oauth/authorize?x=1");
  assert.deepEqual(h.opened, [], "no sign-in at all");
  await h.call("begin", h.eventFrom(), "claude");
  open("https://claude.com/cai/oauth/authorize?x=1");
  assert.deepEqual(h.opened, [], "the box is open but no program runs yet");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  open("https://claude.com/cai/oauth/authorize?x=1");
  open("https://auth.openai.com/oauth/authorize?y=2");
  for (const url of ["https://example.com/", "http://claude.com/", "https://claude.com:8443/", "https://user@claude.com/", "https://evil-claude.com/", 42, null, "file:///etc/passwd"]) open(url);
  assert.deepEqual(h.opened, ["https://claude.com/cai/oauth/authorize?x=1 settings-sign-in", "https://auth.openai.com/oauth/authorize?y=2 settings-sign-in"]);
  h.call("stop", h.eventFrom());
  open("https://claude.com/again");
  assert.equal(h.opened.length, 2, "not once it has ended");
});

test("what the box shows reaches the page and never the log, which gets only the agent and how the sign-in went", async () => {
  const h = settingsHarness();
  await h.call("begin", h.eventFrom(), "claude");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  h.hooks().onData(41, "Open https://claude.com/oauth?state=one-time-secret and paste code ABC-123\r\n");
  assert.deepEqual(h.sent.filter(m => m.type === "signin-data").map(m => (m as { text: string }).text), ["Open https://claude.com/oauth?state=one-time-secret and paste code ABC-123\r\n"]);
  h.call("write", h.eventFrom(), { text: "ABC-123\r" });
  h.call("stop", h.eventFrom());
  const logged = JSON.stringify(h.logs);
  for (const secret of ["one-time-secret", "ABC-123", "oauth", "claude.com"]) assert.ok(!logged.includes(secret), secret);
  // data and exits of programs of a runner that is gone are dropped
  h.hooks().onData(41, "late\r\n");
  assert.equal(h.sent.filter(m => m.type === "signin-data").length, 1);
});

test("quitting ends a running sign-in and the shells, as quitting ends a terminal's", async () => {
  const h = settingsHarness();
  await h.call("begin", h.eventFrom(), "claude");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  await h.settings.endAll(Date.now() + 1000);
  assert.deepEqual(h.ended, [41]);
  assert.equal(h.state.endedAll, 1);
  assert.equal(h.settings.facts().phase, "idle");
  await h.call("begin", h.eventFrom(), "codex");
  await h.call("start", h.eventFrom(), { cols: 40, rows: 20 });
  h.settings.endAllNow();
  assert.deepEqual(h.ended, [41, 42]);
  assert.equal(h.state.endedAllNow, 1);
});

test("the test channel's settings-signin verb takes state, type, lines, press and stop, and refuses another op or typing nothing", () => {
  const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");
  assert.deepEqual({ ...parseCommand('{"do":"settings-signin"}') }, { verb: "settings-signin", op: "state" });
  for (const op of ["state", "lines", "press", "stop"]) assert.deepEqual({ ...parseCommand(JSON.stringify({ do: "settings-signin", op })) }, { verb: "settings-signin", op });
  assert.deepEqual({ ...parseCommand('{"do":"settings-signin","op":"type","text":"\\r"}') }, { verb: "settings-signin", op: "type", text: "\r" });
  assert.match(String(parseCommand('{"do":"settings-signin","op":"type"}').error), /needs text/);
  assert.deepEqual({ ...parseCommand('{"do":"settings-signin","op":"begin","text":"codex"}') }, { verb: "settings-signin", op: "begin", text: "codex" });
  for (const text of ['"gemini"', '"claude\\");alert(1)//"', "7", "null"]) assert.match(String(parseCommand(`{"do":"settings-signin","op":"begin","text":${text}}`).error), /claude or codex/, text);
  assert.match(String(parseCommand('{"do":"settings-signin","op":"begin"}').error), /claude or codex/);
  assert.match(String(parseCommand('{"do":"settings-signin","op":"reboot"}').error), /op is/);
});
