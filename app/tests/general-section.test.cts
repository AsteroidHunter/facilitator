// Settings' General section, the first on the Mac board's page: Open at login, the automatic Check for updates automatically
// switch and the Updates row (the version and the Check Now button). The Open at login row is loginRow in
// card-logic.js, run here in a vm with a few fake elements and a fake bridge; the markup is read from index.html
// and m.html as text; the app's side (the preload's facilitatorApp.login and main.js's two handlers) is read as
// text too, since the app's code is another project. The Updates row's own behaviour is in
// update-check-row.test.cts. Nothing here asks a real board or an app.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const APP = path.resolve(ROOT, "..", "desktop", "electron");
const LOGIC = fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const BOARD = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(ROOT, "m.html"), "utf8");
const CSS = fs.readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const PRELOAD = fs.readFileSync(path.join(APP, "src", "board", "board-preload.js"), "utf8");
const MAIN = fs.readFileSync(path.join(APP, "src", "main.js"), "utf8");

interface FakeEl {
  hidden: boolean; disabled: boolean; checked: boolean; textContent: string;
  addEventListener(type: string, fn: () => unknown): void;
  fire(type: string): Promise<void>;
}
function fake(): FakeEl {
  const on: Record<string, () => unknown> = {};
  return {
    hidden: false, disabled: false, checked: false, textContent: "",
    addEventListener(type, fn) { on[type] = fn; },
    fire: async type => { await on[type](); },
  };
}

interface Item { label: string; checked: boolean; action: "toggle" | "settings" | "skip" }
const ITEMS = {
  off: { label: "Open at login", checked: false, action: "toggle" } as Item,
  on: { label: "Open at login", checked: true, action: "toggle" } as Item,
  waiting: { label: "Allow Facilitator in System Settings", checked: false, action: "settings" } as Item,
  skip: { label: "Open at login", checked: false, action: "skip" } as Item,
};

// card-logic.js with a document that builds nothing, and the row made as the board's page makes it
function made(login: { get(): Promise<Item | null>; set(on: boolean): Promise<Item | null> } | null) {
  const context = vm.createContext({ console, document: { createElement: () => fake(), addEventListener() {} } });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  const [row, input, allow, note] = [fake(), fake(), fake(), fake()];
  const api: { read(): Promise<void> } = vm.runInContext("loginRow", context)({ row, input, allow, note, login });
  const words: { waiting: string } = vm.runInContext("({ waiting: LOGIN_WAITING })", context);
  return { row, input, allow, note, api, words };
}

// a bridge that answers from a setting it keeps, and says what it was asked
function bridge(start: Item) {
  const state = { item: start, asked: [] as string[] };
  return {
    state,
    get: async () => { state.asked.push("get"); return state.item; },
    set: async (on: boolean) => {
      state.asked.push("set " + on);
      if (state.item.action === "toggle") state.item = { ...state.item, checked: on };
      return state.item;
    },
  };
}

test("the row is there only where the app's bridge has the call", () => {
  assert.equal(made(bridge(ITEMS.off)).row.hidden, false);
  assert.equal(made(null).row.hidden, true, "a browser has no app to log in");
});

test("a reading paints the switch from the app's item, with no line under its name", async () => {
  const page = made(bridge(ITEMS.on));
  await page.api.read();
  assert.equal(page.input.checked, true);
  assert.equal(page.input.disabled, false);
  assert.equal(page.input.hidden, false);
  assert.equal(page.allow.hidden, true);
  assert.equal(page.note.textContent, "");
  const off = made(bridge(ITEMS.off));
  await off.api.read();
  assert.equal(off.input.checked, false);
  assert.equal(off.note.textContent, "");
});

test("the row's words are the plain ones", () => {
  const { words } = made(null);
  assert.equal(made(null).note.textContent, "", "the row has no help line of its own");
  assert.equal(words.waiting, "macOS is waiting for you to allow Facilitator.");
});

test("while macOS waits for approval the switch is out and the Allow button stands in its place; wanting it on asks the app", async () => {
  const bridged = bridge(ITEMS.waiting);
  const page = made(bridged);
  await page.api.read();
  assert.equal(page.input.hidden, true);
  assert.equal(page.input.checked, false);
  assert.equal(page.allow.hidden, false);
  assert.equal(page.note.textContent, page.words.waiting);
  await page.allow.fire("click");
  assert.deepEqual(bridged.state.asked, ["get", "set true"], "the button did not ask for the setting on");
  // once macOS has been answered, the next reading puts the switch back
  bridged.state.item = ITEMS.on;
  await page.api.read();
  assert.equal(page.input.hidden, false);
  assert.equal(page.allow.hidden, true);
  assert.equal(page.input.checked, true);
});

test("a copy that never registers (a test or scratch run) shows the switch greyed out", async () => {
  const page = made(bridge(ITEMS.skip));
  await page.api.read();
  assert.equal(page.input.disabled, true);
  assert.equal(page.input.hidden, false);
  assert.equal(page.input.checked, false);
});

test("a press on the switch asks the app for what it now shows and shows the answer", async () => {
  const bridged = bridge(ITEMS.off);
  const page = made(bridged);
  await page.api.read();
  page.input.checked = true;
  await page.input.fire("change");
  assert.deepEqual(bridged.state.asked, ["get", "set true"]);
  assert.equal(page.input.checked, true);
  page.input.checked = false;
  await page.input.fire("change");
  assert.deepEqual(bridged.state.asked, ["get", "set true", "set false"]);
  assert.equal(page.input.checked, false);
});

test("a press the app did not answer puts back what was shown", async () => {
  for (const failing of [async () => null, async () => { throw new Error("the app is gone"); }]) {
    const page = made({ get: async () => ITEMS.off, set: failing });
    await page.api.read();
    page.input.checked = true;
    await page.input.fire("change");
    assert.equal(page.input.checked, false, "the switch stays on a setting the app did not take");
    assert.equal(page.note.textContent, "");
  }
});

test("a late answer never overwrites a later one", async () => {
  let late: (item: Item) => void = () => {};
  const page = made({
    get: () => new Promise<Item>(done => { late = done; }),
    set: async on => ({ ...ITEMS.off, checked: on }),
  });
  const reading = page.api.read();                      // the page asks; the answer is slow
  page.input.checked = true;
  await page.input.fire("change");                      // the reader presses the switch meanwhile
  assert.equal(page.input.checked, true);
  late(ITEMS.off);                                       // the slow answer, from before the press
  await reading;
  assert.equal(page.input.checked, true, "the old answer put the switch back");
});

test("a page with no app asks nothing, whatever presses it", async () => {
  const page = made(null);
  await page.api.read();
  page.input.checked = true;
  await page.input.fire("change");
  await page.allow.fire("click");
  assert.equal(page.note.textContent, "");
});

// ---- the markup ----------------------------------------------------------------------

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  assert.ok(start >= 0, "missing: " + from);
  const end = source.indexOf(to, start);
  assert.ok(end > start, "missing: " + to);
  return source.slice(start, end);
}
const sections = (setsrc: string) => [...setsrc.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)]
  .map((m, i, all) => ({ id: m[1], label: m[2], html: setsrc.slice(m.index, i + 1 < all.length ? all[i + 1].index : undefined) }));
const MAC_SECTIONS = sections(between(BOARD, '<div id="setsrc" hidden>', '<div id="appframe"'));
const GENERAL = MAC_SECTIONS[0];

test("General is the first section of the Mac board's settings, named General", () => {
  assert.equal(GENERAL.id, "general");
  assert.equal(GENERAL.label, "General");
  assert.deepEqual(MAC_SECTIONS.map(s => s.id), ["general", "profile", "appearance", "editor", "agents", "improvements", "experimental", "bin"]);
  assert.match(LOGIC, /const SETTINGS_ICONS[^]*?\n  general: '/, "General has no icon for the section list");
});

test("General holds exactly five rows, in order: Open at login, Check for updates automatically, Credit Facilitator on commits, Version, then Phone app", () => {
  const rows = [...GENERAL.html.matchAll(/<div class="setrow[^"]*"/g)];
  assert.equal(rows.length, 5, "General holds something besides the five rows");
  const at = (needle: string) => { const i = GENERAL.html.indexOf(needle); assert.ok(i >= 0, "missing " + needle); return i; };
  assert.ok(at('id="setloginrow"') < at('id="setlogin"'));
  assert.ok(at('id="setlogin"') < at('id="setupdates"'), "Check for updates automatically is not after Open at login");
  assert.ok(at('id="setupdates"') < at('id="setcoauthor"') && at('id="setcoauthor"') < at('id="setcheckrow"'), "Credit Facilitator on commits is not between Check for updates automatically and Version");
  assert.ok(at('id="setversion"') < at('id="setchecknote"') && at('id="setchecknote"') < at('id="setcheck"'));
  assert.ok(at('id="setcheck"') < at('id="setphonerow"'), "Phone app is not after Version");
  assert.ok(at('id="setphonerow"') < at('id="setphone"'));
  assert.match(GENERAL.html, /<span>Open at login<\/span>/);
  assert.match(GENERAL.html, /<span>Check for updates automatically<\/span>/);
  assert.match(GENERAL.html, /<span>Version<\/span>/);
  assert.match(GENERAL.html, /<span>Phone app<\/span>/);
  assert.match(GENERAL.html, /<button type="button" id="setphone" class="sp-btn">Set Up<\/button>/);
  assert.match(GENERAL.html, /<button type="button" id="setcheck" class="sp-btn"[^>]*>Check Now<\/button>/);
  assert.match(GENERAL.html, /<button type="button" id="setloginallow" class="sp-btn" hidden>Allow Facilitator in System Settings<\/button>/);
});

test("the Mac-only rows are hidden until the page finds the app's bridge; the automatic switch is on by default and always shown", () => {
  assert.match(GENERAL.html, /id="setloginrow" hidden/);
  assert.match(GENERAL.html, /id="setcheckrow" hidden/);
  assert.match(GENERAL.html, /id="setphonerow" hidden/);
  assert.match(GENERAL.html, /<input type="checkbox" role="switch" id="setupdates" checked>/);
  assert.match(GENERAL.html, /<div class="setrow">\s*<label class="setlabel" for="setupdates">/, "the automatic switch's row is hidden or not a plain row");
  assert.match(CSS, /\.sp-pane \.setrow\.setcheckrow\[hidden\], \.sp-pane \.setrow\.setloginrow\[hidden\], \.sp-pane \.setrow\.setphonerow\[hidden\]\{display:none\}/);
});

test("the moved rows are gone from Improvements, which keeps Send feedback and the usage counts", () => {
  const improvements = MAC_SECTIONS.find(s => s.id === "improvements")!.html;
  assert.doesNotMatch(improvements, /setupdates|setcheck|setversion|Check for updates|Check for Updates/);
  assert.match(improvements, /id="fbbox"/);
  assert.match(improvements, /id="setusage"/);
  assert.equal(BOARD.split('id="setupdates"').length, 2, "the automatic switch is on the page more than once");
  assert.equal(BOARD.split('id="setcheck"').length, 2, "the button is on the page more than once");
});

test("the phone's drawer has a General section first, with the two rows that mean something on a phone and no Open at Login", () => {
  const drawer = between(PHONE, '<div id="setsrc">', '<div id="setfoot">');
  assert.doesNotMatch(drawer, /setlogin|Open at login/i, "Open at Login starts the app on the Mac and means nothing on a phone");
  assert.deepEqual(sections(drawer).map(s => s.id), ["general", "profile", "appearance", "editor", "agents", "notifications", "improvements", "experimental", "diagnostics"]);
  assert.equal(sections(drawer)[0].label, "General");
  // and the full list of what it holds is phone-general-section.test.cts's
});

test("nothing purple in General or its styles", () => {
  assert.ok(!/432bff/i.test(GENERAL.html));
  const rules = CSS.split("\n").filter(l => /setloginrow|setcheckrow/.test(l)).join("\n");
  assert.ok(rules.length > 0);
  assert.ok(!/432bff/i.test(rules));
});

test("the board's page reads the version label, wires both rows and reads the login setting when Settings opens or the window comes forward", () => {
  assert.match(BOARD, /document\.getElementById\("setversion"\)\.textContent = versionLabel;/);
  assert.match(BOARD, /const versionLabel = String\(document\.getElementById\("npversion"\)\.textContent \|\| ""\)\.trim\(\);/);
  assert.match(BOARD, /login: window\.facilitatorApp && window\.facilitatorApp\.login \? window\.facilitatorApp\.login : null/);
  assert.match(BOARD, /window\.addEventListener\("facilitator-login-changed", \(\) => \{ appLogin\.read\(\); \}\);/);
  assert.match(BOARD, /window\.addEventListener\("facilitator-window-focus", \(\) => \{ if \(setOpen\) appLogin\.read\(\); \}\);/);
  assert.match(BOARD, /updateNow\.reset\(\);\s*appLogin\.read\(\);/, "opening Settings does not read the setting");
  assert.match(BOARD, /if \(setOpen\) appLogin\.read\(\); \}\);\s*(\/\/[^\n]*\s*)*appLogin\.read\(\);/,
               "the page does not read the setting once as it loads, so the switch slides from off the first time Settings opens");
});

test("the greyed switch is the login row's alone: the phone's Notifications switch, off while it works, keeps its look", () => {
  assert.match(CSS, /\.sp-pane \.setloginrow input\[type="checkbox"\]:disabled\{cursor:default; opacity:\.6\}/);
  assert.doesNotMatch(CSS, /\.sp-pane \.setrow input\[type="checkbox"\]:disabled/);
});

// ---- the app's side ------------------------------------------------------------------

test("the preload gives the page login.get and login.set, and turns the menus' message into a plain event", () => {
  assert.match(PRELOAD, /login: \{\s*get: \(\) => ipcRenderer\.invoke\("facilitator-login-get"\),\s*set: \(on\) => ipcRenderer\.invoke\("facilitator-login-set", on === true\),\s*\}/);
  assert.match(PRELOAD, /ipcRenderer\.on\("facilitator-login", \(\) => \{\s*window\.dispatchEvent\(new Event\("facilitator-login-changed"\)\);\s*\}\);/);
});

test("the app answers both calls for the board's own page alone, and every press on a menu's item tells the page", () => {
  assert.match(MAIN, /ipcMain\.handle\("facilitator-login-get", event => \(share\.fromBoard\(event\) \? loginForBoard\(null\) : null\)\)/);
  assert.match(MAIN, /ipcMain\.handle\("facilitator-login-set", \(event, want\) => \(share\.fromBoard\(event\) \? loginForBoard\(want\) : null\)\)/);
  const toggle = between(MAIN, "function toggleLogin()", "function tellBoardLogin()");
  assert.match(toggle.trimEnd(), /tellBoardLogin\(\);\s*\}\s*(\/\/[^\n]*\s*)*$/, "toggleLogin does not end by telling the board");
  const tell = between(MAIN, "function tellBoardLogin()", "function loginForBoard(");
  assert.match(tell, /w\.webContents\.send\("facilitator-login"\)/);
  assert.match(tell, /isDestroyed\(\)/, "a window that is going is written to");
});

test("a change wanted does what the menus' item does, and only when it is a change", () => {
  const body = between(MAIN, "function loginForBoard(", "// the menu bar item's menu");
  assert.match(body, /item\.action === "toggle" && item\.checked !== want/);
  assert.match(body, /item\.action === "settings" && want/);
  assert.match(body, /toggleLogin\(\)/);
  assert.match(body.trimEnd(), /return loginItem\(loginSettingsNow\(\), profile\.kind\);\s*\}$/, "the answer is not the item as it stands afterwards");
});

test("the menus keep their Open at Login items", () => {
  assert.match(MAIN, /login: toggleLogin,/);
  const menu = fs.readFileSync(path.join(APP, "src", "pure", "menu-template.js"), "utf8");
  const tray = fs.readFileSync(path.join(APP, "src", "pure", "tray-menu.js"), "utf8");
  assert.match(menu, /open-at-login/);
  assert.match(tray, /login/);
});
