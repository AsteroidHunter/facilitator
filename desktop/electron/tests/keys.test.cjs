// step 5.5, and 4.7's static check (E8, root S8): the menu the running app built, read
// back item by item, against E8's table and the board keys of root S8
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("keys"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

// E8's table: menu, item (role or label), accelerator
const E8 = [
  ["Facilitator Electron", "about", null],
  ["Facilitator Electron", "services", null],
  ["Facilitator Electron", "hide", "Command+H"],
  ["Facilitator Electron", "hideothers", "Command+Alt+H"],
  ["Facilitator Electron", "unhide", null],
  ["Facilitator Electron", "quit", "CommandOrControl+Q"],
  ["Edit", "undo", "CommandOrControl+Z"],
  ["Edit", "redo", "Shift+CommandOrControl+Z"],
  ["Edit", "cut", "CommandOrControl+X"],
  ["Edit", "copy", "CommandOrControl+C"],
  ["Edit", "paste", "CommandOrControl+V"],
  ["Edit", "pasteandmatchstyle", "Cmd+Option+Shift+V"],
  ["Edit", "selectall", "CommandOrControl+A"],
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
];

// root S8's board keys, as accelerators would spell them
const BOARD_KEYS = ["Command+T", "Command+1", "Command+2", "Command+3", "Command+4", "Command+5", "Command+6",
  "Command+7", "Command+8", "Command+9", "Command+Shift+[", "Command+Shift+]", "Command+Shift+{", "Command+Shift+}",
  "Command+S", "Command+[", "Command+]", "Command+/", "Shift+Command+K", "Command+I", "Command+Left",
  "Command+Right", "Command+Up", "Command+Down", "Control+Shift+Left", "Control+Shift+Right", "Control+Shift+Up",
  "Control+Shift+Down", "Control+Shift+[", "Control+Shift+]", "Control+Shift+\\", "Control+N", "Control+L",
  "Control+U", "Control+S", "Control+Shift+M", "Left", "Right", "Enter", "Shift+Enter", "Escape", "Backspace",
  "Delete", "[", "]", "\\", "Tab", "Shift+Tab", "Up", "Down", "Alt+Left", "Alt+Right", "Alt+Up", "Alt+Down",
  "Alt+Shift+Left", "Alt+Shift+Right", "Alt+Shift+Up", "Alt+Shift+Down", "Shift+F10", "ContextMenu"];
// the Edit items' keys S8 lets the menu keep, because the page sees them first
const EDIT_ALLOWED = new Set(["CommandOrControl+Z", "Shift+CommandOrControl+Z", "CommandOrControl+X",
  "CommandOrControl+C", "CommandOrControl+V", "Cmd+Option+Shift+V", "CommandOrControl+A"]);
// the menu's own keys root S8 names
const MENU_OWN = ["Command+Q", "Command+W", "Command+H", "Command+M", "Command+R", "Command+0", "Command+=",
  "Command+-", "Command+Alt+H", "Control+Command+F"];

function norm(acc) {
  const parts = acc.split("+").map(p => ({ CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command",
    Option: "Alt", Ctrl: "Control" }[p] || p));
  const key = parts.pop();
  return [...parts.sort(), key].join("+");
}

test("the running app's menu is exactly E8's, and takes no board key but the Edit items", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const menu = await h.within(app.evaluate(({ app: a, Menu }) => {
      const walk = m => m.items.map(i => ({
        label: i.label, role: i.role || null, id: i.id || null, type: i.type, accelerator: i.accelerator || null,
        registerAccelerator: i.registerAccelerator, visible: i.visible, enabled: i.enabled,
        submenu: i.submenu ? walk(i.submenu) : null,
      }));
      return { name: a.name, items: walk(Menu.getApplicationMenu()) };
    }), 5000, "the menu");
    found.menu = menu;
    const top = menu.items.map(m => m.label);
    assert.deepEqual(top, ["Facilitator Electron", "Edit", "View", "Window"]);
    const rows = [];
    for (const m of menu.items)
      for (const i of m.submenu || [])
        if (i.type !== "separator") rows.push([m.label, i.role ? i.role.toLowerCase() : i.label, i.accelerator]);
    found.rows = rows;
    assert.deepEqual(rows, E8);

    const accels = rows.filter(r => r[2]);
    for (const [, item, acc] of accels) assert.match(acc, /Command|Cmd|CmdOrCtrl/, `${item} ${acc} carries no Command`);
    const board = new Set(BOARD_KEYS.map(norm));
    const taken = accels.filter(([, , acc]) => !EDIT_ALLOWED.has(acc) && board.has(norm(acc)));
    found.boardKeysTaken = taken;
    assert.deepEqual(taken, []);
    const own = new Set(MENU_OWN.map(norm));
    const others = accels.filter(([, , acc]) => !EDIT_ALLOWED.has(acc) && !own.has(norm(acc)));
    found.beyondS8 = others;
    assert.deepEqual(others, [], "an accelerator beyond S8's menu keys");
    const view = menu.items[2].submenu.filter(i => i.type !== "separator").map(i => i.label);
    const windowMenu = menu.items[3].submenu.filter(i => i.type !== "separator").map(i => i.label);
    found.viewLabels = view;
    found.windowLabels = windowMenu;
    assert.ok(![...view, ...windowMenu].some(l => /tab/i.test(l)), "a tab item in View or Window");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-static");
    removeFixture(info);
  }
});
