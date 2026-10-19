// the terminal's rules, with nothing running: the keys it takes (the shared table),
// the login shell and the environment it starts with, which processes count as a
// running job, the panel's place, the test channel's terminal verb, and that no
// terminal file opens a port or names a route while the board's own files are as
// the board left them
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");
const { commandFor, TABLE } = require("../../../shared/terminal/keys.js");
const { loginShell, shellArgs, shellEnv, langFor, FALLBACK_SHELL } = require("../../src/pure/shell-env");
const { parsePs, jobsUnder, describeJobs, commandName } = require("../../src/pure/jobs");
const { panelBounds, panelHeight, dragged, parsePanelState, MIN_HEIGHT, BOARD_LEFT } = require("../../src/pure/panel");
const { parseCommand } = require("../../src/pure/commands");
const { readLanes, projectFor } = require("../../src/pure/projects");

const PROJECT = path.resolve(__dirname, "..", "..");
const WORKTREE = path.resolve(PROJECT, "..", "..");
const SHARED_TERMINAL = path.join(WORKTREE, "desktop", "shared", "terminal");

test("the terminal's keys: Terminal.app's, in either event shape, never with Option", () => {
  const page = (code, mods = {}) => commandFor({ code, metaKey: !!mods.meta, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl,
                                                 altKey: !!mods.alt });
  const input = (code, mods = {}) => commandFor({ code, meta: !!mods.meta, shift: !!mods.shift, control: !!mods.ctrl,
                                                  alt: !!mods.alt });
  for (const read of [page, input]) {
    assert.equal(read("KeyT", { meta: true }), "new-tab");
    assert.equal(read("KeyW", { meta: true }), "close-tab");
    assert.equal(read("KeyK", { meta: true }), "clear");
    assert.equal(read("KeyA", { meta: true }), "select-all");
    assert.equal(read("KeyJ", { meta: true }), "toggle");
    assert.equal(read("BracketRight", { meta: true, shift: true }), "next-tab");
    assert.equal(read("BracketLeft", { meta: true, shift: true }), "previous-tab");
    assert.equal(read("Tab", { ctrl: true }), "next-tab");
    assert.equal(read("Tab", { ctrl: true, shift: true }), "previous-tab");
    assert.equal(read("Digit1", { meta: true }), "select-1");
    assert.equal(read("Digit9", { meta: true }), "select-9");
    assert.equal(read("Digit0", { meta: true }), "font-reset");
    assert.equal(read("Equal", { meta: true }), "font-bigger");
    assert.equal(read("Equal", { meta: true, shift: true }), "font-bigger");
    assert.equal(read("Minus", { meta: true }), "font-smaller");
    // the shell's own: copy and paste stay the Edit menu's, Control and Option
    // chords and plain keys go to the shell
    for (const [code, mods] of [["KeyC", { meta: true }], ["KeyV", { meta: true }], ["KeyQ", { meta: true }],
                                ["KeyT", { meta: true, alt: true }], ["KeyW", { meta: true, shift: true }],
                                ["KeyC", { ctrl: true }], ["KeyR", { ctrl: true }], ["KeyD", { ctrl: true }],
                                ["Escape", {}], ["KeyT", {}], ["BracketRight", { meta: true }], ["Tab", {}]])
      assert.equal(read(code, mods), null, code + JSON.stringify(mods));
  }
  assert.equal(commandFor(null), null);
  assert.equal(new Set(TABLE.map(([name, code, m, s, c]) => [code, m, s, c].join())).size, TABLE.length, "one name per key");
});

test("the login shell is the account's, asked for with -l; else SHELL; else zsh", () => {
  assert.equal(loginShell("/bin/bash", "/bin/zsh"), "/bin/bash");
  assert.equal(loginShell("", "/opt/homebrew/bin/fish"), "/opt/homebrew/bin/fish");
  assert.equal(loginShell(undefined, "zsh"), FALLBACK_SHELL);
  assert.equal(loginShell("/bin/sh -c evil", undefined), FALLBACK_SHELL);
  assert.deepEqual(shellArgs("/bin/zsh"), ["-l"]);
});

test("the shell's environment: the app's own less the app's, the engine's and the board's, plus a terminal's", () => {
  const env = shellEnv({
    HOME: "/Users/x", PATH: "/usr/bin:/bin", USER: "x", LANG: "", SSH_AUTH_SOCK: "/tmp/a", __CFBundleIdentifier: "b",
    FACILITATOR_APP_PROFILE: "/p", FACILITATOR_TEST_PORT: "18811", FACILITATOR_LOG_DIR: "/l", ELECTRON_RUN_AS_NODE: "1",
    CHROME_DESKTOP: "c", NODE_OPTIONS: "--inspect", TERM_PROGRAM: "Apple_Terminal", TERM_SESSION_ID: "s", TMUX: "t",
    PWD: "/elsewhere", SHLVL: "3", npm_config_cache: "/c", COLUMNS: "80", NUMBER: 5,
  }, { shell: "/bin/zsh", home: "/Users/x", user: "x", locale: "en-GB", version: "0.2.439" });
  assert.deepEqual(Object.keys(env).sort(), ["COLORTERM", "HOME", "LANG", "LOGNAME", "PATH", "SHELL", "SSH_AUTH_SOCK",
    "TERM", "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "USER", "__CFBundleIdentifier"]);
  assert.equal(env.TERM, "xterm-256color");
  assert.equal(env.COLORTERM, "truecolor");
  assert.equal(env.TERM_PROGRAM, "Facilitator");
  assert.equal(env.SHELL, "/bin/zsh");
  assert.equal(env.LANG, "en_GB.UTF-8", "an empty LANG is filled from the locale");
  assert.equal(shellEnv({ LANG: "fr_FR.UTF-8" }, { shell: "/bin/zsh", home: "/h" }).LANG, "fr_FR.UTF-8");
  assert.equal(shellEnv({ LC_ALL: "C" }, { shell: "/bin/zsh", home: "/h" }).LANG, undefined);
  assert.equal(shellEnv({}, { shell: "/bin/zsh", home: "/h" }).HOME, "/h");
  assert.equal(shellEnv({}, { shell: "/bin/zsh", home: "/h" }).PATH, "/usr/bin:/bin:/usr/sbin:/sbin");
  assert.equal(langFor("de"), "de_DE.UTF-8");
  assert.equal(langFor(""), "en_US.UTF-8");
});

test("a running job is any process under the shell but screen and tmux", () => {
  const rows = parsePs([
    "  1     0 /sbin/launchd",
    "100     1 /Applications/X.app/Contents/MacOS/X",
    "200   100 -zsh",
    "201   200 /bin/sleep",
    "202   200 vim",
    "203   202 /usr/bin/python3",
    "204   200 tmux",
    "205   200 /bin/sleep",
    "300   100 -zsh",
    "301   300 screen",
    "400   100 -zsh",
    "not a row",
  ].join("\n"));
  assert.equal(rows.length, 11);
  assert.deepEqual(jobsUnder(rows, 200), ["sleep", "vim", "python3"]);
  assert.deepEqual(jobsUnder(rows, 300), []);
  assert.deepEqual(jobsUnder(rows, 400), []);
  assert.deepEqual(jobsUnder(rows, 999), []);
  assert.equal(commandName("-zsh"), "zsh");
  assert.equal(describeJobs([{ lane: "alpha", names: ["sleep", "vim"] }, { lane: "beta", names: ["npm"] }], true),
               "sleep, vim (alpha), npm (beta)");
  assert.equal(describeJobs([{ lane: "alpha", names: ["sleep"] }], false), "sleep");
});

test("a project whose folder is on a server gets a shell in this Mac's home folder, and its message names the server", () => {
  const os = require("node:os");
  // the server project's dir is a folder that exists on this Mac too: it must not be used
  const here = os.tmpdir();
  const state = {
    pwds: { facilitator: "/Users/x/facilitator", alpha: "/Users/x/alpha", lab: here, gone: "/srv/gone" },
    projects: [{ id: "alpha", name: "Alpha", dir: "/Users/x/alpha" },
               { id: "lab", name: "Lab work", dir: here, server: "lab-1" },
               { id: "gone", name: "Gone", dir: "/srv/gone", server: "unknown-server" }],
    remote: { servers: { "lab-1": { name: "Lab box", up: true, faded: false } } },
  };
  const lanes = readLanes(state);
  assert.deepEqual(projectFor(lanes, "lab", "/Users/fake"),
                   { lane: "lab", name: "Lab work", folder: "/Users/fake", server: "Lab box" });
  assert.deepEqual(projectFor(lanes, "gone", "/Users/fake"),
                   { lane: "gone", name: "Gone", folder: "/Users/fake", server: "unknown-server" });
  assert.deepEqual(projectFor(lanes, "alpha", "/Users/fake"), { lane: "alpha", name: "Alpha", folder: "/Users/x/alpha" });
  assert.deepEqual(projectFor(lanes, "facilitator", "/Users/fake"),
                   { lane: "facilitator", name: "facilitator", folder: "/Users/x/facilitator" });
  assert.deepEqual(projectFor(readLanes(null), "alpha", "/h"), { lane: "alpha", name: "alpha", folder: "" });
});

test("the panel lies across the bottom, between a few lines and the window less a strip of board", () => {
  assert.deepEqual(panelBounds([1000, 900], null), { x: 0, y: 540, width: 1000, height: 360 });
  assert.deepEqual(panelBounds([1200, 900], 500), { x: 0, y: 400, width: 1200, height: 500 });
  assert.equal(panelHeight(10, 900), MIN_HEIGHT);
  assert.equal(panelHeight(5000, 900), 900 - BOARD_LEFT);
  assert.equal(dragged(400, 50, 900), 350, "dragged down is shorter");
  assert.equal(dragged(400, -50, 900), 450);
  assert.equal(panelBounds([800, 100], null).height, 100, "never taller than the window");
  assert.deepEqual(parsePanelState('{"height":300}'), { height: 300 });
  assert.equal(parsePanelState('{"height":-1}'), null);
  assert.equal(parsePanelState("nonsense"), null);
});

test("the test channel's terminal verb, the window's size and the terminal's capture", () => {
  const p = c => parseCommand(JSON.stringify(c));
  assert.deepEqual(p({ do: "terminal", op: "open" }), { verb: "terminal", op: "open" });
  assert.deepEqual(p({ do: "terminal", op: "command", name: "new-tab" }), { verb: "terminal", op: "command", name: "new-tab" });
  assert.ok(p({ do: "terminal", op: "command", name: "rm -rf" }).error);
  assert.deepEqual(p({ do: "terminal", op: "type", text: "pwd\r" }), { verb: "terminal", op: "type", text: "pwd\r" });
  assert.ok(p({ do: "terminal", op: "type", text: "" }).error);
  assert.ok(p({ do: "terminal", op: "type", text: "x".repeat(5000) }).error);
  assert.deepEqual(p({ do: "terminal", op: "lines", id: 2, count: 10 }), { verb: "terminal", op: "lines", id: 2, count: 10 });
  assert.ok(p({ do: "terminal", op: "lines", id: "2" }).error);
  assert.deepEqual(p({ do: "terminal", op: "answer", answer: "cancel" }), { verb: "terminal", op: "answer", answer: "cancel" });
  assert.ok(p({ do: "terminal", op: "answer", answer: "yes" }).error);
  assert.deepEqual(p({ do: "terminal", op: "height", height: 300 }), { verb: "terminal", op: "height", height: 300 });
  assert.ok(p({ do: "terminal", op: "eval" }).error);
  assert.deepEqual(p({ do: "window", op: "size", width: 1200, height: 860 }),
                   { verb: "window", op: "size", width: 1200, height: 860 });
  assert.ok(p({ do: "window", op: "size", width: 0, height: 860 }).error);
  assert.deepEqual(p({ do: "capture", path: "/tmp/t.png", view: "terminal" }),
                   { verb: "capture", path: "/tmp/t.png", view: "terminal" });
  assert.deepEqual(p({ do: "capture", path: "/tmp/t.png", view: "window" }),
                   { verb: "capture", path: "/tmp/t.png", view: "window" });
  assert.ok(p({ do: "capture", path: "/tmp/t.png", view: "board" }).error);
});

test("no terminal file opens a port, serves a page or names a route; the board's files are the board's", () => {
  const files = [path.join(PROJECT, "src", "terminal-panel.js"), path.join(PROJECT, "src", "shells.js"),
                 path.join(PROJECT, "src", "terminal", "terminal-preload.js"), path.join(PROJECT, "src", "pure", "projects.js"),
                 ...["terminal.js", "keys.js", "terminal.html"].map(n => path.join(SHARED_TERMINAL, n))];
  const forbidden = [/createServer/, /\.listen\(/, /require\(["'](node:)?(http|https|net|dgram|http2|tls)["']\)/,
                     /WebSocket/, /EventSource/, /XMLHttpRequest/, /protocol\.handle/, /registerFileProtocol/];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const re of forbidden) assert.ok(!re.test(text), `${path.basename(file)} matches ${re}`);
  }
  // the one request the terminal makes is the board's own GET /state, for the lanes'
  // folders; the page makes none of its own
  const panel = fs.readFileSync(path.join(PROJECT, "src", "terminal-panel.js"), "utf8");
  assert.deepEqual(panel.match(/fetch\(.*$/gm), ['fetch(this.origin() + "/state", { signal: AbortSignal.timeout(STATE_WAIT_MS) });']);
  assert.ok(!/fetch\(/.test(fs.readFileSync(path.join(SHARED_TERMINAL, "terminal.js"), "utf8")));
  // the board's server has no terminal route, and since the board this branch last
  // took in nothing under app/ changed but the command (which goes through the app
  // that owns the board), its runbook and their tests: never the server, the pages
  // or the page scripts
  const server = fs.readFileSync(path.join(WORKTREE, "app", "server.py"), "utf8");
  assert.ok(!/Route\("\/(terminal|pty|shell)/.test(server));
  const base = spawnSync("git", ["-C", WORKTREE, "merge-base", "HEAD", "premain"], { encoding: "utf8" });
  if (base.status === 0) {
    const changed = spawnSync("git", ["-C", WORKTREE, "diff", "--name-only", base.stdout.trim(), "--", "app", "data"],
                              { encoding: "utf8" });
    assert.equal(changed.status, 0);
    const allowed = name => name === "app/facilitator" || name === "app/RUNBOOK.md" || name.startsWith("app/tests/");
    const others = changed.stdout.split("\n").filter(Boolean).filter(name => !allowed(name));
    assert.deepEqual(others, [], "the board's server or pages changed on this branch");
  }
});
