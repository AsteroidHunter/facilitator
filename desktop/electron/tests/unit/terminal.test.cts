// the terminal's rules, with nothing running: the keys it takes (the shared table),
// the login shell and the environment it starts with, which processes count as a
// running job, the panel's place and its expanding, its look held to the board's own
// sheets, the test channel's terminal verb, and that no terminal file opens a port or
// names a route while the board's own files are as the board left them
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { test }: typeof import("node:test") = require("node:test");
const { commandFor, TABLE }: FacilitatorTerminalKeys = require("../../../shared/terminal/keys.js");
const { loginShell, shellArgs, shellEnv, langFor, FALLBACK_SHELL }: import("../../ts/pure/shell-env").Api = require("../../src/pure/shell-env");
const { parsePs, jobsUnder, describeJobs, commandName }: import("../../ts/pure/jobs").Api = require("../../src/pure/jobs");
const { panelBounds, belowBounds, panelHeight, dragged, parsePanelState, bezier, between, turnShare, sideGap,
        MIN_HEIGHT, BOARD_LEFT, WIDTH_SHARE, BIG_SHARE, BIG_MS, BIG_EASE, FADE_MS, ROUND, BELOW }: import("../../ts/pure/panel").Api = require("../../src/pure/panel");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");
const { readLanes, projectFor }: import("../../ts/pure/projects").Api = require("../../src/pure/projects");

const PROJECT = path.resolve(__dirname, "..", "..");
const WORKTREE = path.resolve(PROJECT, "..", "..");
const SHARED_TERMINAL = path.join(WORKTREE, "desktop", "shared", "terminal");

test("the terminal's keys: Terminal.app's, in either event shape, never with Option", () => {
  const page = (code: string, mods: KeyMods = {}) => commandFor({ code, metaKey: !!mods.meta, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl,
                                                 altKey: !!mods.alt });
  const input = (code: string, mods: KeyMods = {}) => commandFor({ code, meta: !!mods.meta, shift: !!mods.shift, control: !!mods.ctrl,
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
                                ["Escape", {}], ["KeyT", {}], ["BracketRight", { meta: true }], ["Tab", {}]] as [string, KeyMods][])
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
  } as unknown as EnvVars, { shell: "/bin/zsh", home: "/Users/x", user: "x", locale: "en-GB", version: "0.2.439" });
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
  const os: typeof import("node:os") = require("node:os");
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

test("the panel rises from below, 95 in a hundred of the window wide, its foot out of view under the window's",
  () => {
    // 25 points in from each side; 40 in a hundred of the window shows, and the foot
    // runs on BELOW past the window's
    assert.equal(BELOW, 2 * ROUND);
    assert.deepEqual(panelBounds([1000, 900], null), { x: 25, y: 540, width: 950, height: 360 + BELOW });
    assert.deepEqual(panelBounds([1200, 900], 500), { x: 30, y: 400, width: 1140, height: 500 + BELOW });
    for (const [width, height] of [[1512, 982], [1440, 900], [1040, 700], [2560, 1415], [1001, 777]]) {
      const b = panelBounds([width, height], null);
      assert.ok(Math.abs(b.width - width * WIDTH_SHARE) <= 1, `${width}: ${b.width}`);
      assert.equal(b.x, width - b.x - b.width, "in the window's middle");
      assert.equal(b.y + b.height - height, BELOW, "the foot out of view");
      assert.ok(BELOW >= ROUND, "so the bottom corners never show");
      assert.equal(b.x, sideGap(width));
    }
    assert.equal(panelHeight(10, 900), MIN_HEIGHT);
    assert.equal(panelHeight(5000, 900), 900 - BOARD_LEFT);
    assert.equal(panelBounds([1000, 900], 5000).y, BOARD_LEFT, "a strip of board is left above it");
    assert.equal(dragged(400, 50, 900), 350, "dragged down is shorter");
    assert.equal(dragged(400, -50, 900), 450);
    assert.deepEqual(panelBounds([800, 100], null), { x: 20, y: 0, width: 760, height: 100 + BELOW },
                     "never more shown than the window");
    assert.deepEqual(parsePanelState('{"height":300}'), { height: 300 });
    assert.equal(parsePanelState('{"height":-1}'), null);
    assert.equal(parsePanelState("nonsense"), null);
  });

test("it slides up from under the window's foot and back down, on the box's zoom; with Reduce motion it fades", () => {
  const size = [1512, 863];
  const at = panelBounds(size, null), from = belowBounds(size, null);
  assert.deepEqual(from, { ...at, y: 863 }, "the same panel, its top on the window's foot");
  // a slide moves the panel up and nothing else: its width, its height and its sides stay
  for (const ms of [0, 20.6, 47.1, 87.1, 132.1, 300]) {
    const b = between(from, at, ms / BIG_MS);
    assert.deepEqual([b.x, b.width, b.height], [at.x, at.width, at.height], `${ms} ms`);
    assert.ok(b.y <= from.y && b.y >= at.y);
  }
  assert.equal(between(from, at, 47.1 / BIG_MS).y, Math.round(from.y + (at.y - from.y) * bezier(BIG_EASE, 47.1 / BIG_MS)));
  assert.deepEqual(between(from, at, 1), at);
  assert.deepEqual(between(at, from, 1), from, "and back down");
  assert.deepEqual(belowBounds(size, null, true), { ...panelBounds(size, null, true), y: 863 }, "expanded too");
  // the magic box's quick fade with Reduce motion (BIG_FADE_MS in app/index.html)
  assert.equal(FADE_MS, 160);
});

test("expanded, the panel keeps its width and takes nine tenths of the window's height, its foot still out of view",
  () => {
    // the window the magic box's own expand was measured in: 1360.8 by 883.8 there
    assert.deepEqual(panelBounds([1512, 982], null, true), { x: 38, y: 98, width: 1436, height: 884 + BELOW });
    assert.deepEqual(panelBounds([1512, 982], 300, true), panelBounds([1512, 982], null, true), "whatever its own height");
    assert.equal(BIG_SHARE, 0.9);
    // the card picture's curve, at the moments the box's report measured it: a quarter
    // of the way at 20.6 ms, half at 47.1, three quarters at 87.1, nine tenths at 132.1
    assert.equal(BIG_MS, 300);
    assert.deepEqual(BIG_EASE, [0.25, 1, 0.5, 1]);
    for (const [ms, share] of [[0, 0], [20.6, 0.25], [47.1, 0.5], [87.1, 0.75], [132.1, 0.9], [300, 1]])
      assert.ok(Math.abs(bezier(BIG_EASE, ms / BIG_MS) - share) < 0.003, `${ms} ms: ${bezier(BIG_EASE, ms / BIG_MS)}`);
    for (let t = 0; t < 1; t += 0.05) assert.ok(bezier(BIG_EASE, t + 0.05) >= bezier(BIG_EASE, t), "never back");
    const from = panelBounds([1512, 982], null), to = panelBounds([1512, 982], null, true);
    assert.deepEqual(between(from, to, 0), from);
    assert.deepEqual(between(from, to, 1), to);
    const half = between(from, to, 47.1 / BIG_MS);
    assert.equal(half.width, from.width, "only its height and top move");
    assert.equal(half.y + half.height, from.y + from.height, "its foot stays");
    assert.ok(Math.abs(half.height - (from.height + to.height) / 2) <= 1, JSON.stringify(half));
    // turned round, the time it had spent, never under 0.4 of the whole
    assert.equal(turnShare(null), 1);
    assert.equal(turnShare(60), 0.4);
    assert.equal(turnShare(150), 0.5);
    assert.equal(turnShare(900), 1);
  });

// the board's own sheets, read where the board keeps them, against the copies the
// terminal's page and the board window's preload carry
test("the terminal's look is the board's: its glass, the card's corner, the magic box's buttons, the bar's pills", () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(WORKTREE, ...p), "utf8");
  const tokens = read("app", "card-tokens.css"), board = read("app", "index.html"), logic = read("app", "card-logic.js");
  const box = read("app", "magic-box.js");
  const css = fs.readFileSync(path.join(SHARED_TERMINAL, "terminal.css"), "utf8");
  const html = fs.readFileSync(path.join(SHARED_TERMINAL, "terminal.html"), "utf8");
  const page = fs.readFileSync(path.join(SHARED_TERMINAL, "terminal.js"), "utf8");
  const preload = fs.readFileSync(path.join(PROJECT, "src", "board", "board-preload.js"), "utf8");
  const flat: (s: string) => string = s => s.replace(/\s+/g, " ").trim();
  const has = (text: string, piece: string, why: string) => assert.ok(flat(text).includes(flat(piece)), why + ": " + piece);
  const between2 = (text: string, start: string, end: string) => {
    const at = text.indexOf(start);
    assert.ok(at >= 0, start);
    return text.slice(at + start.length, text.indexOf(end, at + start.length));
  };

  // the glass's material, value for value
  has(tokens, ".qn-glass{--qn-ring:#c7c7cc; --qn-blur:15px; --qn-sat:180%; --qn-tint:.77; --qn-edge:2;", "the board's glass");
  has(css, "--qn-ring:#c7c7cc; --qn-tint:.77; --qn-edge:2;", "the terminal's glass");
  has(preload, 'blur: "blur(15px) saturate(180%)"', "the blur under the panel");
  assert.equal(flat(between2(css, "--qn-light:", ";\n  --qn-rims")),
               flat(between2(tokens, "--qn-light:", ";\n  --qn-edge-shadow")), "the grain and lighting");
  has(css, "--qn-face:rgba(255,255,255,var(--qn-tint));", "the face");
  for (const piece of ["@property --qn-tint{syntax:\"<number>\"; inherits:true; initial-value:.77}",
                       "@property --qn-edge{syntax:\"<number>\"; inherits:true; initial-value:2}"]) {
    has(board, piece, "the press's numbers");
    has(css, piece, "the press's numbers");
  }
  // the settings page's and the project list's stack: the rims inside, the shadow outside
  const stack = flat(between2(tokens, ".sp-veil .sp-page{position:absolute; inset:var(--sp-inset); border-radius:9px; overflow:hidden;\n  box-shadow:", "}"));
  assert.equal(stack, flat(between2(css, "--qn-rims:", ";")) + ", " + flat(between2(css, "--qn-shadow:", ";")));
  assert.equal(flat(between2(css, "--qn-shadow:", ";")), flat(between2(preload, 'shadow: "', '"')));
  has(tokens, "background:rgba(255,255,255,var(--qn-boost)); filter:blur(10px)", "the text boost");
  has(css, "background:rgba(255,255,255,var(--qn-boost)); filter:blur(10px)", "the text boost");
  has(tokens, "--qn-boost:.22", "the boost's strength");
  has(css, "--qn-boost:.22", "the boost's strength");
  has(tokens, ".qn-glass, #tikhead .tik-page::after{background-color:#fff; backdrop-filter:none", "less transparency");
  has(css, "#panel, .glass, .tab{background-color:#fff}", "less transparency");
  // the face is the panel's and never the body's: a body's background with none on
  // the root is the whole canvas's, which no corner would cut
  has(css, "html, body{margin:0; height:100%; overflow:hidden; background:transparent}", "a clear page");
  assert.ok(!/(^|[\s,}])body[^{]*\{[^}]*--qn-face/.test(css), "the body wears no glass");

  // the conversation card's corner
  has(board, "border:var(--edge) solid var(--line); background:#fff; border-radius:7px;", "the card");
  assert.ok(/body\.focus main\{[^}]*border-radius:7px;/.test(board), "the card's rule");
  assert.equal(ROUND, 7);
  has(css, "--round:7px;", "the panel's corner");
  has(css, "border-radius:var(--round)", "the panel's corner");

  // the magic box's buttons: the seat, the two colours, the press shade, the marks
  has(tokens, "--mb-x:17px;", "the box's seat");
  has(tokens, "--mb-green:#8AD6A0; --mb-pink:#FF7A72", "the box's colours");
  has(css, "--mb-x:17px; --mb-green:#8AD6A0; --mb-pink:#FF7A72;", "the terminal's lights");
  has(tokens, "background:color-mix(in srgb, #000 var(--press), var(--mb-green))", "the green's shade");
  has(css, "background:color-mix(in srgb, #000 var(--press), var(--mb-green))", "the green's shade");
  has(css, "background:color-mix(in srgb, #000 var(--press), var(--mb-pink))", "the red's shade");
  has(tokens, ".magicbox .mbgrow[hidden]{display:none}", "a green button left out");
  has(css, ".light[hidden]{display:none}", "a green button left out");
  has(tokens, "--press:10%", "the one press shade");
  has(tokens, "--bar-mark:10px", "the mark's size");
  has(css, "--press:10%; --bar-mark:10px;", "the terminal's press and mark");
  for (const d of ["M1.8 1.8H6L1.8 6ZM8.2 8.2H4L8.2 4Z", "M4.2 4.2H0.8L4.2 0.8ZM5.8 5.8H9.2L5.8 9.2Z",
                   "M1.936 1.936L8.064 8.064M8.064 1.936L1.936 8.064"]) {
    assert.ok(logic.includes(d), "the box's mark " + d);
    assert.ok(page.includes(d), "the terminal's mark " + d);
  }
  assert.ok(html.includes("M1.8 1.8H6L1.8 6ZM8.2 8.2H4L8.2 4Z") && html.includes("M1.936 1.936L8.064 8.064M8.064 1.936L1.936 8.064"));
  // the red cross at the top left, where every cross stands, and the green button at the right end
  assert.ok(/id="hide"[^>]*>[\s\S]*id="tabs"[\s\S]*id="add"[\s\S]*id="grow"/.test(html), "red, pills, plus, green");
  has(css, "#grow{margin-left:auto; background:var(--mb-green)}", "the green one at the right end");
  has(css, "#hide{background:var(--mb-pink)}", "the red one first");
  has(logic, 'const CARD_PICTURE_MS = 300;', "the picture's time");
  has(logic, 'const CARD_PICTURE_EASE = "cubic-bezier(0.25, 1, 0.5, 1)";', "the picture's curve");
  has(box, "const BIG = { mac: 0.9, phone: 0.95 };", "the box's expanded share");
  has(board, "const BIG_MS = CARD_PICTURE_MS, BIG_EASE = CARD_PICTURE_EASE, BIG_FADE_MS = 160;", "the box's quick fade");
  has(board, 'MB.el.animate([{ opacity: 0, offset: 0 }], { duration: BIG_FADE_MS, easing: "ease" });', "on ease");
  has(page, "panel.style.transition = ms > 0 ? `opacity ${ms}ms ease` : \"none\";", "the page's fade");
  has(preload, "piece.style.transition = at.fade > 0 ? `opacity ${at.fade}ms ease` : \"none\";", "the glass's fade");
  has(css, "margin:6px 0 var(--below, 0px)", "the screens stop above the window's foot");
  // the shade behind it: the expanded box's, the board's ink at 24% by its strength,
  // on the box's time and curve, a quick fade on ease with Reduce motion
  const panelJs = fs.readFileSync(path.join(PROJECT, "src", "terminal-panel.js"), "utf8");
  const shadePreload = fs.readFileSync(path.join(PROJECT, "src", "terminal", "shade-preload.js"), "utf8");
  has(board, "background-color:color-mix(in srgb, var(--ink) 24%, transparent); opacity:0;", "the box's shade");
  has(board, "transition:opacity .3s cubic-bezier(0.25, 1, 0.5, 1), visibility 0s linear .3s", "its time and curve");
  has(board, "body.focus #mbshade{transition:opacity .16s ease, visibility 0s linear .16s !important}", "its quick fade");
  has(board, 'MB.shade.addEventListener("click", () => magicSmall());', "a click puts the box back");
  has(tokens, "--ink:#211D17;", "the ink");
  has(panelJs, "background-color:color-mix(in srgb, #211D17 24%, transparent)", "the terminal's shade");
  has(panelJs, "html{height:100%; margin:0; opacity:0; background:transparent}", "at no strength until set");
  has(panelJs, "this.dim(dimFrom + (dimTo - dimFrom) * bezier(BIG_EASE, p));", "in step with the slide");
  has(shadePreload, "root.style.transition = m.ms > 0 ? `opacity ${Number(m.ms)}ms ease` : \"none\";", "its fade");
  has(shadePreload, 'addEventListener("click", () => ipcRenderer.send("facilitator-terminal-shade-click"), true);', "a click");

  // the bar's glass pill and circles: 32px, the pill's 16px corner, 14px in, its words
  has(board, "body.focus #projpill{flex:none; position:relative; box-sizing:border-box; height:32px; max-width:260px;",
      "the project pill");
  has(board, "margin:0; padding:0 14px; border-radius:16px;", "the pill's corner");
  has(board, "font:400 14px/17px var(--sans); color:var(--ink);", "the pill's words");
  has(css, "--pill-h:32px; --pill-top:7px; --pill-gap:11px; --pill-pad:14px;", "the terminal's pills");
  has(css, "border-radius:calc(var(--pill-h) / 2); font:400 14px/17px var(--sans)", "a tab's pill");
  has(css, "max-width:260px", "a tab's pill");
  has(board, "body.focus #tabrow{position:relative; display:flex; align-items:center; gap:11px; height:32px; flex:none}", "the bar's gap");
  has(board, "body.focus.home #homeico{color:var(--ink); --qn-tint:.95; --qn-edge:3}", "the held press");
  has(css, ".tab[aria-selected=\"true\"]{color:var(--ink); --qn-tint:.95; --qn-edge:3}", "the shown tab held");

  // the board's colours and faces, and the mono after Berkeley Mono's two names
  for (const piece of ["--paper:#F5F4F1;", "--ink:#211D17;", "--sub:#75695A;", "--line:#CACACA;",
                       '--sf:-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;', "--sans:var(--sf);",
                       "--gentle:cubic-bezier(.42,.06,.38,1);"]) {
    has(tokens, piece, "the board's token");
    has(css, piece, "the terminal's token");
  }
  has(tokens, '--mono:"IBM Plex Mono", ui-monospace, monospace;', "the board's mono");
  has(page, `const MONO = '"Berkeley Mono", "TX-02", "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace';`, "the stack");
  // Berkeley Mono is used where the Mac has it installed and never carried; the only
  // font files are IBM Plex's, under fonts/, which the page's own sheet names
  const files = fs.readdirSync(SHARED_TERMINAL, { recursive: true }).map(String);
  assert.deepEqual(files.filter(f => /berkeley|tx-?02/i.test(f)), []);
  assert.deepEqual(files.filter(f => /\.(otf|ttf|woff2?)$/i.test(f) && !/^fonts[\\/]ibm-plex-(sans|mono)-[\w-]+\.woff2$/.test(f)), []);
  // and nothing purple
  for (const text of [css, html, page, preload]) assert.ok(!/432BFF/i.test(text));
});

test("the test channel's terminal verb, the window's size and the terminal's capture", () => {
  const p: (c: unknown) => ReturnType<typeof parseCommand> = c => parseCommand(JSON.stringify(c));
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
  assert.deepEqual(p({ do: "terminal", op: "expand", on: true }), { verb: "terminal", op: "expand", on: true });
  assert.deepEqual(p({ do: "terminal", op: "expand", on: false }), { verb: "terminal", op: "expand", on: false });
  assert.ok(p({ do: "terminal", op: "expand" }).error);
  assert.ok(p({ do: "terminal", op: "expand", on: "yes" }).error);
  assert.deepEqual(p({ do: "terminal", op: "hold", ms: 47.1 }), { verb: "terminal", op: "hold", ms: 47.1 });
  assert.ok(p({ do: "terminal", op: "hold", ms: 301 }).error);
  assert.ok(p({ do: "terminal", op: "hold" }).error);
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
                 path.join(PROJECT, "src", "terminal", "terminal-preload.js"), path.join(PROJECT, "src", "terminal", "shade-preload.js"),
                 path.join(PROJECT, "src", "pure", "projects.js"),
                 ...["terminal.js", "keys.js", "terminal.html"].map(n => path.join(SHARED_TERMINAL, n))];
  const forbidden = [/createServer/, /\.listen\(/, /require\(["'](node:)?(http|https|net|dgram|http2|tls)["']\)/,
                     /WebSocket/, /EventSource/, /XMLHttpRequest/, /protocol\.handle/, /registerFileProtocol/];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const re of forbidden) assert.ok(!re.test(text), `${path.basename(file)} matches ${re}`);
  }
  // the one request the terminal makes is the board's own GET /state, for the lanes'
  // folders, with the agent key the board's lock asks for (read fresh at each call, by
  // the function the app hands the panel); the page makes none of its own
  const panel = fs.readFileSync(path.join(PROJECT, "src", "terminal-panel.js"), "utf8");
  assert.deepEqual(panel.match(/fetch\(.*$/gm),
                   ['fetch(this.origin() + "/state", { headers: this.keyHeaders(), signal: AbortSignal.timeout(STATE_WAIT_MS) });']);
  assert.ok(!/agent\.key/.test(panel), "the panel is given the header, it does not read the key file");
  assert.ok(!/fetch\(/.test(fs.readFileSync(path.join(SHARED_TERMINAL, "terminal.js"), "utf8")));
  // the board's server has no terminal route, and since the board this branch last
  // took in nothing under app/ changed but the command (which goes through the app
  // that owns the board), its runbook, their tests, the assets' note on running them and the installer's library (which no longer checks for Chrome) and its shell integration (which points a dead link at the app in the app's setup), and the server
  // (never a terminal route). the pages
  // and their scripts change only as the outputs of their TypeScript sources
  // (app/ts, named in tools/typescript/manifest.json, which the build holds equal),
  // and the pages' web fonts are plain files under app/fonts. app/release-feed.json is
  // data the release build and the board's update look read (the release files' names),
  // no route and no page; app/bridge_gate.py lists the board's local routes the phone's
  // door turns away (the update's among them); and the operator's two files that say, in
  // quiet.json, whether nothing of its agents runs, which the board reads to pick the
  // moment the downloaded update's pop-up comes up (agent_operator.py, lanes.py); and the
  // daily usage counts' module (usage_counts.py), which counts and posts no terminal route;
  // and the magic box's own sheet (card-tokens.css) and the agent door's list of the magic
  // routes an agent may call (operator_link.py), which change with the box and carry no terminal route;
  // and the folder picker's, the links sheet's and the home page's widgets' sheets (folder-picker.css,
  // graph.css, home-widgets.css), plain styles that serve nothing;
  // and the optional in-process search's package list (requirements-search-transformers.txt),
  // versions and fingerprints for a hand-run install, which serves nothing;
  // and the two agent connectors' lockfiles (agents/claude and agents/codex package-lock.json),
  // the versions and checksums the operator downloads each agent's copy from, which serve nothing;
  // and the operator's downloader (agent_operator/fetch.py), which fetches those copies and asks
  // their sizes, and the token counts' reader of the agents' logs (tokens.py), neither a route;
  // and the page view's page (page.html), taken out with its TypeScript sources and its two font sheets,
  // and the old quick note and notes drawer's files (app/parked), taken out with their TypeScript sources
  const server = fs.readFileSync(path.join(WORKTREE, "app", "server.py"), "utf8");
  assert.ok(!/Route\("\/(terminal|pty|shell)/.test(server));
  const base = spawnSync("git", ["-C", WORKTREE, "merge-base", "HEAD", "premain"], { encoding: "utf8" });
  if (base.status === 0) {
    const changed = spawnSync("git", ["-C", WORKTREE, "diff", "--name-only", base.stdout.trim(), "--", "app", "data"],
                              { encoding: "utf8" });
    assert.equal(changed.status, 0);
    const manifest: { outputs: { output: string }[]; pages: { page: string }[] } = JSON.parse(fs.readFileSync(path.join(WORKTREE, "tools", "typescript", "manifest.json"), "utf8"));
    const built = new Set([...manifest.outputs.map(o => o.output), ...manifest.pages.map(p => p.page)]);
    const allowed: (name: string) => boolean = name => name === "app/facilitator" || name === "app/server.py" || name === "app/RUNBOOK.md" || name === "app/assets/README.md" || name === "app/installer-lib.sh" || name === "app/shell_integration.py" || name === "app/release-feed.json" || name === "app/bridge_gate.py" || name === "app/agent_operator/agent_operator.py" || name === "app/agent_operator/lanes.py" || name === "app/agent_operator/cards.py" || name === "app/usage_counts.py" || name === "app/card-tokens.css" || name === "app/folder-picker.css" || name === "app/graph.css" || name === "app/home-widgets.css" || name === "app/operator_link.py" || name.startsWith("app/tests/") || name === "app/requirements-search-transformers.txt" || name === "app/agent_operator/agents/claude/package-lock.json" || name === "app/agent_operator/agents/codex/package-lock.json" || name === "app/agent_operator/fetch.py" || name === "app/tokens.py" || name === "app/page.html" || name.startsWith("app/parked/") ||
      name.startsWith("app/ts/") || name.startsWith("app/fonts/") || built.has(name);
    const others = changed.stdout.split("\n").filter(Boolean).filter(name => !allowed(name));
    assert.deepEqual(others, [], "the board's server or pages changed on this branch");
  }
});
