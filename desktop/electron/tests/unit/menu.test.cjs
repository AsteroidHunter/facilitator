// step 4.14: the menu is exactly E8's items and accelerators, every accelerator
// carries Command, the zoom items are the app's own, and no accelerator is a board
// key of root S8 except the Edit items S8 allows; the right-click menu's shapes
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { buildMenuTemplate, flatten } = require("../../src/pure/menu-template");
const { contextMenuItems } = require("../../src/pure/context-menu");

const on = { zoom: () => {}, board: () => {}, pageView: () => {}, importLayout: () => {}, devTools: () => {} };
const template = buildMenuTemplate({ appName: "Facilitator Electron", fullScreen: false, on });
const items = flatten(template);

// the board's own chords (root S8's key table), as accelerators would spell them
const BOARD_KEYS = ["Command+T", "Command+1", "Command+2", "Command+3", "Command+4", "Command+5", "Command+6",
  "Command+7", "Command+8", "Command+9", "Command+Shift+[", "Command+Shift+]", "Command+S", "Command+[",
  "Command+]", "Command+/", "Shift+Command+K", "Command+I", "Command+Left", "Command+Right", "Command+Up",
  "Command+Down", "Control+Shift+Left", "Control+Shift+Right", "Control+Shift+Up", "Control+Shift+Down",
  "Control+Shift+[", "Control+Shift+]", "Control+Shift+\\", "Control+N", "Control+L", "Control+U", "Control+S",
  "Control+Shift+M", "Left", "Right", "Enter", "Escape", "Backspace", "Delete", "[", "]", "\\", "Tab", "Shift+Tab",
  "Up", "Down", "Alt+Shift+Left", "Alt+Shift+Right", "Alt+Shift+Up", "Alt+Shift+Down"];
// the Edit items' keys S8 allows on the menu, because the page sees them first
const EDIT_ALLOWED = new Set(["CommandOrControl+Z", "Shift+CommandOrControl+Z", "CommandOrControl+X",
  "CommandOrControl+C", "CommandOrControl+V", "Cmd+Option+Shift+V", "CommandOrControl+A"]);

function norm(acc) {
  const parts = acc.split("+").map(p => ({ CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command",
    Option: "Alt", Ctrl: "Control" }[p] || p));
  const key = parts.pop();
  return [...parts.sort(), key].join("+");
}

test("the menu holds exactly E8's items and accelerators", () => {
  const got = items.map(i => [i.menu, i.role || i.label, i.accelerator || null]);
  assert.deepEqual(got, [
    ["Facilitator Electron", "about", null],
    ["Facilitator Electron", "services", null],
    ["Facilitator Electron", "hide", "Command+H"],
    ["Facilitator Electron", "hideOthers", "Command+Alt+H"],
    ["Facilitator Electron", "unhide", null],
    ["Facilitator Electron", "quit", "CommandOrControl+Q"],
    ["Edit", "undo", "CommandOrControl+Z"],
    ["Edit", "redo", "Shift+CommandOrControl+Z"],
    ["Edit", "cut", "CommandOrControl+X"],
    ["Edit", "copy", "CommandOrControl+C"],
    ["Edit", "paste", "CommandOrControl+V"],
    ["Edit", "pasteAndMatchStyle", "Cmd+Option+Shift+V"],
    ["Edit", "selectAll", "CommandOrControl+A"],
    ["View", "reload", "CmdOrCtrl+R"],
    ["View", "Actual Size", "CommandOrControl+0"],
    ["View", "Zoom In", "CommandOrControl+="],
    ["View", "Zoom Out", "CommandOrControl+-"],
    ["View", "togglefullscreen", "Control+Command+F"],
    ["View", "Board", null],
    ["View", "Page view", null],
    ["View", "Import board layout", null],
    ["View", "Developer Tools", null],
    ["Window", "minimize", "CommandOrControl+M"],
    ["Window", "zoom", null],
    ["Window", "close", "CommandOrControl+W"],
    ["Window", "front", null],
  ]);
  assert.deepEqual(template.map(m => m.label), ["Facilitator Electron", "Edit", "View", "Window"]);
  assert.equal(template[3].role, "window");
});

test("every accelerator carries Command, and the zoom items are not roles", () => {
  for (const i of items.filter(i => i.accelerator))
    assert.match(i.accelerator, /(Command|Cmd|CmdOrCtrl|CommandOrControl)/, i.accelerator);
  for (const id of ["reset-zoom", "zoom-in", "zoom-out"]) {
    const item = items.find(i => i.id === id);
    assert.ok(item && !item.role && typeof item.click === "function", id);
  }
  assert.equal(items.find(i => i.id === "zoom-in").accelerator, "CommandOrControl+=");
  assert.equal(items.find(i => i.id === "devtools").accelerator, undefined);
  assert.equal(items.find(i => i.role === "quit").id, "quit");
  for (const role of ["cut", "copy", "paste", "pasteAndMatchStyle"])
    assert.equal(items.find(i => i.role === role).registerAccelerator, false, role);
});

test("no accelerator is a board key, apart from the Edit items S8 allows", () => {
  const board = new Set(BOARD_KEYS.map(norm));
  for (const i of items.filter(i => i.accelerator)) {
    if (EDIT_ALLOWED.has(i.accelerator)) continue;
    assert.ok(!board.has(norm(i.accelerator)), `${i.accelerator} is a board key`);
  }
});

test("no File, Print, Find, Save or tab items", () => {
  const labels = items.map(i => (i.label || i.role || "").toLowerCase());
  for (const word of ["file", "print", "find", "save", "tab", "new"])
    assert.ok(!labels.some(l => l.includes(word)), word);
  assert.equal(buildMenuTemplate({ appName: "X", fullScreen: true, on })[2].submenu
    .find(i => i.role === "togglefullscreen").label, "Exit Full Screen");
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
  const field = contextMenuItems({ isEditable: true, editFlags: { canPaste: true } }, {});
  assert.deepEqual(field.map(i => i.role || i.type), ["cut", "copy", "paste", "pasteAndMatchStyle", "separator", "selectAll"]);
  assert.deepEqual(field.map(i => i.enabled).filter(v => v !== undefined), [false, false, true, true, false]);
  const none = contextMenuItems({ isEditable: true, misspelledWord: "qqq", dictionarySuggestions: [] }, {});
  assert.deepEqual(none[0], { label: "No Guesses Found", enabled: false });
  const selection = contextMenuItems({ isEditable: false, selectionText: "some words", editFlags: { canCopy: true } }, {});
  assert.deepEqual(selection.map(i => i.role), ["copy"]);
  let copied = null;
  const link = contextMenuItems({ isEditable: false, selectionText: "", linkURL: "https://example.com/a" },
                                { copyLink: url => { copied = url; } });
  assert.deepEqual(link.map(i => i.label), ["Copy Link"]);
  link[0].click();
  assert.equal(copied, "https://example.com/a");
  assert.deepEqual(contextMenuItems({ isEditable: false, linkURL: "javascript:alert(1)" }, {}), []);
  assert.deepEqual(contextMenuItems({ isEditable: false }, {}), []);
});
