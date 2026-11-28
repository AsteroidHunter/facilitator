// The "Replace curse words" switch: a row in the Editor section of the Mac's
// settings page and of the phone's settings drawer, off by default, and its
// wiring. It is the board's expletives setting ("1" when on, absent when off),
// which the server reads at each send (_curse_free), so the Mac page keeps it
// with the board's settings and the phone reads and writes the same setting on
// the board. The groups are read from each page's #setsrc, and each page's own
// wiring is run in a vm with the store, the board and the elements replaced by
// small fakes. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { isSetting }: BoardSettingsModule = require("../board-settings.js");

const ROOT = path.resolve(__dirname, "..");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const settle = async () => { for (let n = 0; n < 20; n++) await new Promise(resolve => setImmediate(resolve)); };
const CAPTION = "Curse words in the messages you send are saved as [expletive], so the board, its history and agents only see the tag. Messages sent before stay as they are.";

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} ... ${to} is not in the page`);
  return source.slice(start, end);
}

function groups(setsrc: string) {
  const found = [...setsrc.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)];
  return found.map((m, i) => ({ section: m[1], label: m[2],
                                html: setsrc.slice(m.index, i + 1 < found.length ? found[i + 1].index : undefined) }));
}

const VIEWS = {
  mac: { setsrc: () => between(MAC, '<div id="setsrc"', '<div id="appframe"'),
         sections: ["general", "profile", "appearance", "editor", "agents", "improvements", "experimental", "bin"] },
  phone: { setsrc: () => between(PHONE, '<div id="setsrc">', '<div id="setfoot">'),
           sections: ["general", "profile", "appearance", "editor", "agents", "notifications", "improvements", "experimental", "diagnostics"] },
};

for (const [name, view] of Object.entries(VIEWS)) {
  test(`the ${name} settings hold the switch in Editor, under the formatting switch, off by default`, () => {
    const all = groups(view.setsrc());
    assert.deepEqual(all.map(g => g.section), view.sections, "a section was added, moved or lost");
    const editor = all.find(g => g.section === "editor")!;
    const input = /<input\b[^>]*\bid="setcurses"[^>]*>/.exec(editor.html);
    assert.ok(input, "no setcurses control in the Editor section");
    assert.match(input[0], /\btype="checkbox"/);
    assert.match(input[0], /\brole="switch"/, "not the settings' switch look");
    assert.doesNotMatch(input[0], /\schecked(?=[\s>])/, "the switch is on before anything is read");
    assert.match(editor.html, /<div class="setrow">\s*<label class="setlabel" for="setcurses"><span>Replace curse words<\/span>/,
      "the switch is not in a settings row with its name");
    assert.ok(editor.html.includes(`<small class="sethelp">${CAPTION}</small>`), "the caption is not the same on both pages");
    assert.ok(editor.html.indexOf('id="setformat"') < editor.html.indexOf('id="setcurses"'), "the switch is above the formatting one");
    assert.doesNotMatch(editor.html, /#432BFF|—/i);
  });
}

test("the switch is one of the board's settings, on the page as on the board", () => {
  assert.equal(isSetting("expletives"), true);
  const server = readFileSync(path.join(ROOT, "server.py"), "utf8");
  assert.match(between(server, "SETTINGS_KEY = re.compile(", "SPOTIFY_FIELDS"), /\|expletives\|/);
  assert.match(server, /EXPLETIVES_SETTING = "expletives"/);
});

function macPage(stored: Record<string, string> = {}) {
  const store = new Map(Object.entries(stored));
  const elements = new Map<string, CurseWordsSwitchElement>();
  const element: (id: string) => CurseWordsSwitchElement = id => {
    if (!elements.has(id)) elements.set(id, { id, checked: false, events: {},
      closest: () => ({}), setAttribute() {}, addEventListener(type, fn) { this.events[type] = fn; } });
    return elements.get(id)!;
  };
  const context = vm.createContext({
    document: { getElementById: element, body: { classList: { add() {}, remove() {} } } },
    settingsStore: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)),
                     removeItem: k => store.delete(k) } as SettingsStore,
    settingsOverlay: (host: unknown, source: unknown, opts: { onOpen(): void }) => ({ open: () => opts.onOpen(), page: { shows: () => false, focus() {} } }),
    ComposeFormat: { enabled: () => false, setEnabled() {}, onChange() {}, preload() {} },
    waitNewestFirst: () => false, lastState: null, renderCarousel() {},
    fetch: async () => ({ ok: false }),
    feedbackBox: () => ({ setReady() {} }),
    feedbackOverlay: () => ({ open() {}, close() {}, seat() {} }),
    settingsPick: () => ({ show() {}, close() {} }),
    orchestratorPicks: () => ({ show() {}, close() {} }),   // the harness, model and effort picks, tested in orchestrator-picks.test.cts
    handoffField: () => ({ show() {} }), approvedAddressesField: () => ({ show() {} }),     // the auto-handoff field, tested in auto-handoff-setting.test.cts
    // the agents' sign-in rows, tested in settings-sign-in-rows.test.cts; no Mac app is behind this window
    window: { addEventListener() {} },   // the page listens for the app's login and focus events
    agentSignInRows: () => ({ read() {}, close() {}, lines: () => [], begin() {}, press() {}, stop() {}, isOpen: () => false }),
    // the Updates row and the Open at Login row of General (updateCheckRow, loginRow), tested in update-check-row.test.cts and general-section.test.cts
    updateCheckRow: () => ({ reset() {}, running: () => false }), loginRow: () => ({ read() {} }),
    // the phone's setup items of the bar and General (phoneSetupItems), tested in phone-setup-button.test.cts
    phoneSetupItems: () => ({ shown: () => false, asking: () => false }),
    controlShiftEnter: () => false, bareControlEnter: () => false,
    // card-logic.js's side of the page's own swap at the press (sentCurseFree)
    SENT_CURSES: { on: false, switch: null }, sentCursesRead() { reads.count++; },
  });
  const reads = { count: 0 };
  vm.runInContext(between(MAC, "// ---- settings ----", "function buildHandles()"), context);
  const curses = element("setcurses");
  return {
    store, curses, reads, curseSwitch: () => context.SENT_CURSES.switch(),
    flip(on: boolean) { curses.checked = on; curses.events.change(); },
    open() { element("setbtn").events.click(); },
  };
}

test("on the Mac page the switch is off until the board's setting says 1, and a flip writes it", () => {
  const page = macPage();
  assert.equal(page.curses.checked, false, "a board with nothing stored shows the switch on");
  page.flip(true);
  assert.equal(page.store.get("expletives"), "1");
  page.flip(false);
  assert.equal(page.store.has("expletives"), false, "off is not the board's default again");

  const on = macPage({ expletives: "1" });
  assert.equal(on.curses.checked, true, "a board switched on shows the switch off");
  on.store.delete("expletives");      // another window, or the phone, turned it off
  on.open();
  assert.equal(on.curses.checked, false, "opening the page does not show the board's choice");
});

test("on the Mac page a send's saved words follow the live switch, and the board's list is read at the start", () => {
  // what sentCurseFree works the saved words out with at the press: the
  // board's setting as this window's store holds it now, and the board's list
  const page = macPage();
  assert.equal(page.reads.count, 1, "the board's word list was not read as the page started");
  assert.equal(page.curseSwitch(), false);
  page.flip(true);
  assert.equal(page.curseSwitch(), true, "the switch flipped here is not what a send reads");
  page.store.delete("expletives");    // turned off in another window or on the phone
  assert.equal(page.curseSwitch(), false, "a switch turned off elsewhere is not what a send reads");
});

function phonePage({ values = {}, refuse = false }: { values?: Record<string, string>; refuse?: boolean } = {}) {
  const board: CurseWordsSwitchBoard = { values: { ...values }, calls: [], refuse, listReads: 0 };
  const curses: CurseWordsSwitchToggle = { checked: false, events: {}, addEventListener(type, fn) { this.events[type] = fn; } };
  const item: CurseWordsSwitchListener = { events: {}, addEventListener(type, fn) { this.events[type] = fn; } };
  const shown: { visibilityState: string; events: Record<string, () => void> } = { visibilityState: "visible", events: {} };
  const context = vm.createContext({
    document: {
      getElementById: id => (id === "setcurses" ? curses : null),
      querySelector: sel => (sel === '#setpage .sp-item[data-section="editor"]' ? item : null),
      get visibilityState() { return shown.visibilityState; },
      addEventListener(type, fn) { shown.events[type] = fn; },
    } satisfies CurseWordsSwitchDocument,
    // card-logic.js's side of the page's own swap at the press (sentCurseFree)
    SENT_CURSES: { on: false },
    sentCursesRead() { board.listReads++; },
    fetch: async (url: string, init: RequestInit = {}) => {
      board.calls.push([url, init.method || "GET", init.body ? JSON.parse(init.body as string) : null]);
      if (init.method === "POST") {
        if (board.refuse) return { ok: false, status: 500 };
        for (const [k, v] of Object.entries(JSON.parse(init.body as string) as Record<string, string | null>)) {
          if (v === null) delete board.values[k]; else board.values[k] = v;
        }
      }
      return { ok: true, json: async () => ({ rev: 1, values: { ...board.values } }) };
    },
  });
  vm.runInContext(between(PHONE, "// whether the reader's curse words are saved as [expletive]", "// Default orchestrator, Harness, Model and Effort:"), context);
  return {
    board, curses, sendsMask: () => context.SENT_CURSES.on,
    comeBack() { shown.visibilityState = "visible"; shown.events.visibilitychange(); },
    async flip(on: boolean) { curses.checked = on; curses.events.change(); await settle(); },
    async openSection() { item.events.click(); await settle(); },
  };
}

test("on the phone the switch reads the board's setting and writes it back", async () => {
  const page = phonePage();
  await settle();
  assert.deepEqual(page.board.calls, [["/settings", "GET", null]]);
  assert.equal(page.curses.checked, false, "a board with nothing stored shows the switch on");
  await page.flip(true);
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { expletives: "1" }]);
  assert.equal(page.board.values.expletives, "1");
  assert.equal(page.curses.checked, true);
  await page.flip(false);
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { expletives: null }]);
  assert.equal("expletives" in page.board.values, false);
  assert.equal(page.curses.checked, false);
});

test("on the phone a board switched on shows on, a change on the Mac shows when Editor opens, and a refused flip flips back", async () => {
  const page = phonePage({ values: { expletives: "1" } });
  await settle();
  assert.equal(page.curses.checked, true);
  delete page.board.values.expletives;   // turned off from the Mac
  await page.openSection();
  assert.equal(page.curses.checked, false, "opening Editor does not read the board again");

  const refused = phonePage({ refuse: true });
  await settle();
  await refused.flip(true);
  assert.equal(refused.curses.checked, false, "a flip the board did not keep stays shown");
});

test("on the phone a send's saved words follow the switch as last read, and the board's list is read at the start and on coming back", async () => {
  const page = phonePage({ values: { expletives: "1" } });
  await settle();
  assert.equal(page.board.listReads, 1, "the board's word list was not read as the app started");
  assert.equal(page.sendsMask(), true, "a switch read on is not what a send reads");
  await page.flip(false);
  assert.equal(page.sendsMask(), false, "a switch flipped off here is not what a send reads");
  page.comeBack();
  assert.equal(page.board.listReads, 2, "the list was not read again when the app came back on screen");
});
