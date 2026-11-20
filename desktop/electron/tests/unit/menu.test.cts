// step 4.14: the menu is exactly E8's items and accelerators, as the board's own
// keys left them, with the terminal's (View > Show Terminal and the Shell menu),
// every accelerator carries Command, the zoom items are the app's own and keyless,
// and no registered accelerator is a board key except the Edit items S8 allows: the
// Shell menu's keys are shown only, since the terminal takes them itself; the
// right-click menu's shapes
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { buildMenuTemplate, flatten }: import("../../ts/pure/menu-template").Api = require("../../src/pure/menu-template");
const { contextMenuItems }: import("../../ts/pure/context-menu").Api = require("../../src/pure/context-menu");
const { mayRegister, turnOnAtFirstLaunch, openedAtLogin, loginItem }: import("../../ts/pure/login").Api = require("../../src/pure/login");
const { trayTemplate, stateLine, boardStateAfter }: import("../../ts/pure/tray-menu").Api = require("../../src/pure/tray-menu");

const on = { zoom: () => {}, board: () => {}, pageView: () => {}, find: () => {}, devTools: () => {}, terminal: () => {},
             login: () => {}, checkForUpdates: () => {} };
const template = buildMenuTemplate({ appName: "Facilitator", fullScreen: false, on });
const items: ClickedItem[] = flatten(template);

// the board's own chords (root S8's key table, and the Mac page's own since: Command+0
// opens its home page, and it cancels Chrome's zoom, tab, find-next and window keys,
// app/index.html chromeShortcutBlocked), as accelerators would spell them
const BOARD_KEYS = ["Command+T", "Command+1", "Command+2", "Command+3", "Command+4", "Command+5", "Command+6",
  "Command+7", "Command+8", "Command+9", "Command+0", "Command+=", "Command+-", "Command+Shift+=", "Command+G",
  "Command+N", "Command+S", "Command+[",
  "Command+]", "Command+/", "Shift+Command+K", "Command+I", "Command+Left", "Command+Right", "Command+Up",
  "Command+Down", "Control+Shift+Left", "Control+Shift+Right", "Control+Shift+Up", "Control+Shift+Down",
  "Control+Shift+[", "Control+Shift+]", "Control+Shift+\\", "Control+U", "Control+S", "Control+Shift+Enter",
  "Control+Shift+M", "Left", "Right", "Enter", "Escape", "[", "]", "\\", "Tab", "Shift+Tab",
  "Up", "Down", "Alt+Shift+Left", "Alt+Shift+Right", "Alt+Shift+Up", "Alt+Shift+Down"];
// the Edit items' keys S8 allows on the menu, because the page sees them first, and
// Command+F, which the board leaves to the browser on purpose
const EDIT_ALLOWED = new Set(["CommandOrControl+Z", "Shift+CommandOrControl+Z", "CommandOrControl+X",
  "CommandOrControl+C", "CommandOrControl+V", "Cmd+Option+Shift+V", "CommandOrControl+A", "CommandOrControl+F"]);

function norm(acc: string) {
  const parts = acc.split("+").map(p => ({ CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command",
    Option: "Alt", Ctrl: "Control" }[p] || p));
  const key = parts.pop();
  return [...parts.sort(), key].join("+");
}

test("the menu holds exactly E8's items and accelerators", () => {
  const got = items.map(i => [i.menu, i.role || i.label, i.accelerator || null]);
  assert.deepEqual(got, [
    ["Facilitator", "about", null],
    ["Facilitator", "Check for Updates…", null],
    ["Facilitator", "Open at Login", null],
    ["Facilitator", "services", null],
    ["Facilitator", "hide", "Command+H"],
    ["Facilitator", "hideOthers", "Command+Alt+H"],
    ["Facilitator", "unhide", null],
    ["Facilitator", "quit", "CommandOrControl+Q"],
    ["Shell", "New Tab", "Command+T"],
    ["Shell", "Close Tab", "Command+W"],
    ["Shell", "Select Next Tab", "Shift+Command+]"],
    ["Shell", "Select Previous Tab", "Shift+Command+["],
    ["Shell", "Clear to Start", "Command+K"],
    ["Edit", "undo", "CommandOrControl+Z"],
    ["Edit", "redo", "Shift+CommandOrControl+Z"],
    ["Edit", "cut", "CommandOrControl+X"],
    ["Edit", "copy", "CommandOrControl+C"],
    ["Edit", "paste", "CommandOrControl+V"],
    ["Edit", "pasteAndMatchStyle", "Cmd+Option+Shift+V"],
    ["Edit", "selectAll", "CommandOrControl+A"],
    ["Edit", "Find…", "CommandOrControl+F"],
    ["View", "reload", "CmdOrCtrl+R"],
    ["View", "Actual Size", null],
    ["View", "Zoom In", null],
    ["View", "Zoom Out", null],
    ["View", "togglefullscreen", "Control+Command+F"],
    ["View", "Board", null],
    ["View", "Page view", null],
    ["View", "Show Terminal", "Command+J"],
    ["View", "Developer Tools", null],
    ["Window", "minimize", "CommandOrControl+M"],
    ["Window", "zoom", null],
    ["Window", "close", "CommandOrControl+W"],
    ["Window", "front", null],
  ]);
  assert.deepEqual(template.map(m => m.label), ["Facilitator", "Shell", "Edit", "View", "Window"]);
  assert.equal(template[4].role, "window");
});

test("Check for Updates… sits right under About with no key, runs the app's check, and reads Checking for Updates… while one runs", () => {
  const facilitator = template[0].submenu;
  assert.deepEqual(facilitator.slice(0, 2).map(i => i.role || i.label), ["about", "Check for Updates…"]);
  const item = items.find(i => i.id === "check-for-updates")!;
  assert.equal(item.label, "Check for Updates…");
  assert.equal(item.accelerator, undefined, "Check for Updates… carries a key");
  assert.equal(item.enabled, true);
  let asked = 0;
  const wired: ClickedItem = flatten(buildMenuTemplate({ appName: "X", fullScreen: false, on: { ...on, checkForUpdates: () => { asked += 1; } } }))
    .find(i => i.id === "check-for-updates")!;
  wired.click!();
  assert.equal(asked, 1);
  const running: ClickedItem = flatten(buildMenuTemplate({ appName: "X", fullScreen: false, updateChecking: true, on }))
    .find(i => i.id === "check-for-updates")!;
  assert.equal(running.label, "Checking for Updates…");
  assert.equal(running.enabled, false, "a second press while one runs");
  // the item is in the Facilitator menu alone, and nothing in it is a Terminal command
  assert.deepEqual(items.filter(i => /update/i.test(i.label || "")).map(i => i.menu), ["Facilitator"]);
});

test("the terminal's items: Show or Hide Terminal, and the Shell menu, its keys shown and not registered", () => {
  const asked: string[] = [];
  const shown: ClickedItem[] = flatten(buildMenuTemplate({ appName: "X", fullScreen: false, terminalShown: true,
                                            on: { ...on, terminal: name => asked.push(name) } }));
  assert.equal(items.find(i => i.id === "terminal")!.label, "Show Terminal");
  assert.equal(shown.find(i => i.id === "terminal")!.label, "Hide Terminal");
  assert.equal(shown.find(i => i.id === "terminal")!.registerAccelerator, undefined, "Command+J is registered");
  const shell = shown.filter(i => i.menu === "Shell");
  for (const i of shell) {
    assert.equal(i.registerAccelerator, false, i.label);
    assert.equal(i.enabled, true, i.label);
    i.click!();
  }
  shown.find(i => i.id === "terminal")!.click!();
  assert.deepEqual(asked, ["new-tab", "close-tab", "next-tab", "previous-tab", "clear", "toggle"]);
  // with the panel hidden only New Tab, which shows it, is on
  assert.deepEqual(items.filter(i => i.menu === "Shell").map(i => i.enabled), [true, false, false, false, false]);
});

test("every accelerator carries Command, and the zoom items are keyless, not roles", () => {
  for (const i of items.filter(i => i.accelerator))
    assert.match(i.accelerator!, /(Command|Cmd|CmdOrCtrl|CommandOrControl)/, i.accelerator);
  for (const id of ["reset-zoom", "zoom-in", "zoom-out"]) {
    const item = items.find(i => i.id === id);
    assert.ok(item && !item.role && typeof item.click === "function", id);
    assert.equal(item.accelerator, undefined, id);
  }
  let asked = 0;
  const find: ClickedItem | undefined = flatten(buildMenuTemplate({ appName: "X", fullScreen: false, on: { ...on, find: () => { asked += 1; } } }))
    .find(i => i.id === "find");
  find!.click!();
  assert.equal(asked, 1);
  assert.equal(items.find(i => i.id === "devtools")!.accelerator, undefined);
  assert.equal(items.find(i => i.role === "quit")!.id, "quit");
  for (const role of ["cut", "copy", "paste", "pasteAndMatchStyle"])
    assert.equal(items.find(i => i.role === role)!.registerAccelerator, false, role);
});

test("no registered accelerator is a board key, apart from the Edit items S8 allows", () => {
  const board = new Set(BOARD_KEYS.map(norm));
  for (const i of items.filter(i => i.accelerator && i.registerAccelerator !== false)) {
    if (EDIT_ALLOWED.has(i.accelerator!)) continue;
    assert.ok(!board.has(norm(i.accelerator!)), `${i.accelerator} is a board key`);
  }
  // the keys shown and not registered are the Edit items' and the Shell menu's only
  for (const i of items.filter(i => i.registerAccelerator === false))
    assert.ok(i.menu === "Shell" || EDIT_ALLOWED.has(i.accelerator!), i.label || i.role);
});

test("no File, Print, Save or layout items, tab items only on the Shell menu; Find is the one search item", () => {
  const labels = items.filter(i => i.menu !== "Shell").map(i => (i.label || i.role || "").toLowerCase());
  for (const word of ["file", "print", "save", "tab", "new", "import", "layout"])
    assert.ok(!labels.some(l => l.includes(word)), word);
  assert.deepEqual(items.map(i => (i.label || i.role || "").toLowerCase()).filter(l => l.includes("find")), ["find…"]);
  assert.equal(buildMenuTemplate({ appName: "X", fullScreen: true, on })[3].submenu
    .find(i => i.role === "togglefullscreen")!.label, "Exit Full Screen");
});

test("Open at Login: a checkbox with no key, only the person's own copy registers, and a login launch starts closed", () => {
  const item = items.find(i => i.id === "open-at-login")!;
  assert.equal(item.type, "checkbox");
  assert.equal(item.accelerator, undefined, "Open at Login carries a key");
  assert.equal(mayRegister("default"), true);
  for (const kind of ["test", "scratch", "refuse"] as ProfileKind[]) assert.equal(mayRegister(kind), false, kind);
  assert.equal(turnOnAtFirstLaunch("default", {}), true, "the first launch of the person's copy turns it on");
  assert.equal(turnOnAtFirstLaunch("default", { loginTurnedOn: true }), false, "once, so turning it off sticks");
  assert.equal(turnOnAtFirstLaunch("test", {}), false);
  assert.equal(openedAtLogin({ wasOpenedAtLogin: true }, {}, false), true);
  assert.equal(openedAtLogin({ wasOpenedAtLogin: false }, { FACILITATOR_APP_AS_LOGIN: "1" }, false), false,
               "the stand-in is read only in a test run");
  assert.equal(openedAtLogin({ wasOpenedAtLogin: true }, {}, true), false, "a test run reads only its stand-in");
  assert.equal(openedAtLogin({}, { FACILITATOR_APP_AS_LOGIN: "1" }, true), true);
  assert.deepEqual(loginItem({ openAtLogin: false, status: "not-registered" }, "default"),
                   { label: "Open at Login", checked: false, action: "toggle" });
  assert.deepEqual(loginItem({ status: "enabled" }, "default"), { label: "Open at Login", checked: true, action: "toggle" });
  assert.deepEqual(loginItem({ status: "enabled" }, "test"), { label: "Open at Login", checked: true, action: "skip" });
  assert.deepEqual(loginItem({ status: "requires-approval" }, "default"),
                   { label: "Allow Facilitator in System Settings", checked: false, action: "settings" });
  const approval = flatten(buildMenuTemplate({ appName: "X", fullScreen: false, on,
    login: loginItem({ status: "requires-approval" }, "default") })).find(i => i.id === "open-at-login")!;
  assert.equal(approval.type, "normal");
});

test("the menu bar item's menu for each of the board's states", () => {
  const clicked: string[] = [];
  const make: (board: TrayBoard) => ClickedItem[] = board => trayTemplate({ board, login: { label: "Open at Login", checked: true, action: "toggle" },
    on: { open: () => clicked.push("open"), login: () => clicked.push("login"), quit: () => clicked.push("quit") } });
  const menu = make({ state: "running", port: 8877 });
  assert.deepEqual(menu.filter(i => i.type !== "separator").map(i => i.label),
                   ["Board running on port 8877", "Open Facilitator", "Open at Login", "Quit Facilitator"]);
  assert.equal(menu[0].enabled, false);
  assert.ok(menu.every(i => i.accelerator === undefined), "a menu bar item key");
  for (const i of menu.filter(x => x.click)) i.click!();
  assert.deepEqual(clicked, ["open", "login", "quit"]);
  assert.equal(stateLine({ state: "starting" }), "Starting the board");
  assert.equal(stateLine({ state: "stopped" }), "The board was stopped");
  assert.equal(stateLine({ state: "failed" }), "The board could not start");
  let board: TrayBoard = { state: "starting", port: 38167 };
  board = boardStateAfter(board, { event: "ready", url: "http://127.0.0.1:38169/" });
  assert.deepEqual(board, { state: "running", port: 38169 });
  assert.deepEqual(boardStateAfter(board, { event: "refused", reason: "board-stopped" }), { state: "stopped", port: 38169 });
  assert.deepEqual(boardStateAfter(board, { event: "refused", reason: "port-foreign" }), { state: "failed", port: 38169 });
  assert.deepEqual(boardStateAfter(board, { event: "lost" }), { state: "starting", port: 38169 });
  assert.equal(boardStateAfter(board, { event: "bye" }), board);
});

test("right-click in a field with a misspelled word: suggestions, then editing", () => {
  const got = contextMenuItems({ isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["the", "tea", "ten",
    "tech", "tel", "tee"], editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true } },
    { replaceMisspelling: () => {}, copyLink: () => {} });
  assert.deepEqual(got.map(i => i.label || i.role || i.type),
    ["the", "tea", "ten", "tech", "tel", "separator", "cut", "copy", "paste", "pasteAndMatchStyle", "separator", "selectAll"]);
  assert.ok(!got.some(i => /learn/i.test(i.label || "")));
});

test("right-click in a field without a misspelling, with no suggestions, on a selection and on a link", () => {
  const field = contextMenuItems({ isEditable: true, editFlags: { canPaste: true } }, {} as ContextActions);
  assert.deepEqual(field.map(i => i.role || i.type), ["cut", "copy", "paste", "pasteAndMatchStyle", "separator", "selectAll"]);
  assert.deepEqual(field.map(i => i.enabled).filter(v => v !== undefined), [false, false, true, true, false]);
  const none = contextMenuItems({ isEditable: true, misspelledWord: "qqq", dictionarySuggestions: [] }, {} as ContextActions);
  assert.deepEqual(none[0], { label: "No Guesses Found", enabled: false });
  const selection = contextMenuItems({ isEditable: false, selectionText: "some words", editFlags: { canCopy: true } }, {} as ContextActions);
  assert.deepEqual(selection.map(i => i.role), ["copy"]);
  let copied: string | null = null;
  const link: ClickedItem[] = contextMenuItems({ isEditable: false, selectionText: "", linkURL: "https://example.com/a" },
                                { copyLink: url => { copied = url; } } as ContextActions);
  assert.deepEqual(link.map(i => i.label), ["Copy Link"]);
  link[0].click!();
  assert.equal(copied, "https://example.com/a");
  assert.deepEqual(contextMenuItems({ isEditable: false, linkURL: "javascript:alert(1)" }, {} as ContextActions), []);
  assert.deepEqual(contextMenuItems({ isEditable: false }, {} as ContextActions), []);
});
