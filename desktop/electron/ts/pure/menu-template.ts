// the app's menu as data (root S8), every accelerator written out so a check can
// read each one back. roles where macOS's own action is wanted; the zoom items are
// the app's own click handlers, because the roles step half a zoom level (electron
// issue 15496). the zoom items carry no keys: the board cancels Command+0, = and -
// itself, and Command+0 opens its home page (app/index.html, app/card-logic.js).
// every accelerator carries Command, and none is a board key except the Edit items,
// which the page sees first; Command+F is one the board leaves to the browser on
// purpose. the terminal's own keys (Command+T, W, K and the tab steps) are shown on
// the Shell menu but not registered: the terminal takes them before the page or the
// menu sees them (terminal-panel.js), and on the board they stay the board's. View >
// Show Terminal is Command+J, which the board leaves alone. Open at Login carries no
// key (pure/login.js says what it shows). Check for Updates… sits under About, where Mac
// apps keep it, with no key, and reads "Checking for Updates…" and is off while a check
// runs (main.js, checkForUpdates). the click handlers come from main.js, so this file
// stays free of electron
function buildMenuTemplate({ appName, fullScreen, terminalShown = false, updateChecking = false, login = null, on }: MenuOptions): MenuSection[] {
  const shellItem = (id: string, label: string, accelerator: string, name: string, enabled = terminalShown): MenuItem =>
    ({ id, label, accelerator, registerAccelerator: false, enabled, click: () => on.terminal(name) });
  const loginItem = login || { label: "Open at Login", checked: false, action: "skip" };
  return [
    {
      label: appName,
      submenu: [
        { role: "about", label: `About ${appName}` },
        { id: "check-for-updates", label: updateChecking ? "Checking for Updates…" : "Check for Updates…", enabled: !updateChecking,
          click: () => on.checkForUpdates() },
        { type: "separator" },
        { id: "open-at-login", label: loginItem.label, type: loginItem.action === "settings" ? "normal" : "checkbox",
          checked: loginItem.checked, click: () => on.login() },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide", label: `Hide ${appName}`, accelerator: "Command+H" },
        { role: "hideOthers", accelerator: "Command+Alt+H" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", id: "quit", label: `Quit ${appName}`, accelerator: "CommandOrControl+Q" },
      ],
    },
    {
      label: "Shell",
      submenu: [
        shellItem("terminal-new-tab", "New Tab", "Command+T", "new-tab", true),
        shellItem("terminal-close-tab", "Close Tab", "Command+W", "close-tab"),
        { type: "separator" },
        shellItem("terminal-next-tab", "Select Next Tab", "Shift+Command+]", "next-tab"),
        shellItem("terminal-previous-tab", "Select Previous Tab", "Shift+Command+[", "previous-tab"),
        { type: "separator" },
        shellItem("terminal-clear", "Clear to Start", "Command+K", "clear"),
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo", accelerator: "CommandOrControl+Z" },
        { role: "redo", accelerator: "Shift+CommandOrControl+Z" },
        { type: "separator" },
        { role: "cut", accelerator: "CommandOrControl+X", registerAccelerator: false },
        { role: "copy", accelerator: "CommandOrControl+C", registerAccelerator: false },
        { role: "paste", accelerator: "CommandOrControl+V", registerAccelerator: false },
        { role: "pasteAndMatchStyle", accelerator: "Cmd+Option+Shift+V", registerAccelerator: false },
        { role: "selectAll", accelerator: "CommandOrControl+A" },
        { type: "separator" },
        { id: "find", label: "Find…", accelerator: "CommandOrControl+F", click: () => on.find() },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload", id: "reload", accelerator: "CmdOrCtrl+R" },
        { type: "separator" },
        { id: "reset-zoom", label: "Actual Size", click: () => on.zoom(0) },
        { id: "zoom-in", label: "Zoom In", click: () => on.zoom(1) },
        { id: "zoom-out", label: "Zoom Out", click: () => on.zoom(-1) },
        { type: "separator" },
        { role: "togglefullscreen", id: "fullscreen", label: fullScreen ? "Exit Full Screen" : "Enter Full Screen",
          accelerator: "Control+Command+F" },
        { type: "separator" },
        { id: "board", label: "Board", click: () => on.board() },
        { id: "page-view", label: "Page view", click: () => on.pageView() },
        { type: "separator" },
        { id: "terminal", label: terminalShown ? "Hide Terminal" : "Show Terminal", accelerator: "Command+J",
          click: () => on.terminal("toggle") },
        { type: "separator" },
        { id: "devtools", label: "Developer Tools", click: () => on.devTools() },
      ],
    },
    {
      label: "Window",
      role: "window",
      submenu: [
        { role: "minimize", accelerator: "CommandOrControl+M" },
        { role: "zoom" },
        { role: "close", accelerator: "CommandOrControl+W" },
        { type: "separator" },
        { role: "front" },
      ],
    },
  ];
}

// every item of a template with its menu's label, flattened, for checks
function flatten(template: MenuSection[]): FlatMenuItem[] {
  const out: FlatMenuItem[] = [];
  for (const menu of template)
    for (const item of menu.submenu || [])
      if (item.type !== "separator") out.push({ menu: menu.label, ...item });
  return out;
}

module.exports = { buildMenuTemplate, flatten } satisfies Api;
export type Api = { buildMenuTemplate: typeof buildMenuTemplate; flatten: typeof flatten };
