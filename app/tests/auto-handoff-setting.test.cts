// The Auto-handoff row: a pick in the Agents section of the Mac's settings page and
// of the phone's settings drawer, under Model, of how full a conversation's context
// window is when the operator hands it off to a new conversation. It is the board's
// autohandoff setting: the digits of one of the choices, absent for the default, 67
// (agent_names.py holds the same choices, for the board and the operator). The rows
// are read from each page's #setsrc; handoffPick is card-logic.js's own, run in a vm
// over a fake settingsPick; and each page's own wiring is run in a vm with the store,
// the board and the elements replaced by small fakes. No browser and no server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { isSetting }: BoardSettingsModule = require("../board-settings.js");

const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");
const PHONE = readFileSync(path.join(ROOT, "m.html"), "utf8");
const PERCENTS = [30, 35, 40, 45, 50, 55, 60, 65, 67, 70, 75, 80, 85, 90];
const NAMES = PERCENTS.map(n => n + "% of context");
const settle = async () => { for (let n = 0; n < 20; n++) await new Promise(resolve => setImmediate(resolve)); };

type Choose = (value: string | null) => void;
type Shown = { entries: { value: string; name: string }[] | null; value: string | null | undefined };
type Row = { show(value: string | null | undefined): void; close(): void };
type MacElement = { id: string; checked: boolean; events: Record<string, () => void>; closest(): object;
                    setAttribute(): void; addEventListener(type: string, fn: () => void): void };

function between(source: string, from: string, to: string) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} ... ${to} is not in the page`);
  return source.slice(start, end);
}

function agents(setsrc: string) {
  const found = [...setsrc.matchAll(/<div data-section="([^"]+)" data-label="([^"]+)">/g)];
  const at = found.findIndex(m => m[1] === "agents");
  assert.ok(at >= 0, "no Agents section");
  return { label: found[at][2], html: setsrc.slice(found[at].index, at + 1 < found.length ? found[at + 1].index : undefined) };
}

const VIEWS = {
  mac: () => between(MAC, '<div id="setsrc"', '<div id="appframe"'),
  phone: () => between(PHONE, '<div id="setsrc">', '<div id="setfoot">'),
};

for (const [name, setsrc] of Object.entries(VIEWS)) {
  test(`the ${name} settings hold the Auto-handoff row in Agents, under Model, with no other words`, () => {
    const section = agents(setsrc());
    assert.equal(section.label, "Agents");
    assert.equal([...section.html.matchAll(/class="setrow/g)].length, 2, "Agents holds a row more or less than Model and Auto-handoff");
    assert.match(section.html, /<div class="setrow setpickrow">\s*<div class="setlabel" id="sethandofflabel"><span>Auto-handoff<\/span><\/div>\s*<button type="button" id="sethandoff" class="setfield setpick" aria-labelledby="sethandofflabel sethandoffname"><\/button>\s*<\/div>/,
      "the row is not a pick row like Model's, with its name");
    assert.ok(section.html.indexOf('id="setmodel"') < section.html.indexOf('id="sethandoff"'), "the row is not under Model");
    assert.doesNotMatch(section.html, /sethelp|#432BFF|—|…/i);
  });
}

test("the setting is one of the board's settings, kept and refused to agents as the agent model is", () => {
  assert.equal(isSetting("autohandoff"), true);
  const server = readFileSync(path.join(ROOT, "server.py"), "utf8");
  assert.match(between(server, "SETTINGS_KEY = re.compile(", "SPOTIFY_FIELDS"), /\|autohandoff\|/);
  assert.match(server, /HANDOFF_SETTING = "autohandoff"/);
  assert.match(server, /if q\.agent and HANDOFF_SETTING in changes:/);
});

test("the choices are agent_names.py's, every fifth percent from 30 to 90 with the default, 67, among them", () => {
  const names = readFileSync(path.join(ROOT, "agent_names.py"), "utf8");
  const listed = /HANDOFF_CHOICES = \(([^)]*)\)/.exec(names);
  assert.ok(listed, "no HANDOFF_CHOICES in agent_names.py");
  assert.deepEqual(listed[1].split(",").map(n => Number(n.trim())), PERCENTS);
  assert.match(names, /HANDOFF_DEFAULT = 67\n/);
  assert.match(LOGIC, /const HANDOFF_PERCENTS = \[30, 35, 40, 45, 50, 55, 60, 65, 67, 70, 75, 80, 85, 90\];/);
  assert.match(LOGIC, /const HANDOFF_DEFAULT = "67";/);
});

// ---- handoffPick, card-logic.js's own --------------------------------------------
function pick() {
  const shown: Shown[] = [];
  const made: { choose: ((value: string) => void) | null; button: unknown; closed: number } = { choose: null, button: null, closed: 0 };
  const sandbox: Record<string, unknown> = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement: () => ({}), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: unknown) => String(text || "") },
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    els: {}, lastState: { boxes: [] }, selectedId: null, activeOwner: "lane", lastSel: {},
    select() {}, deselect() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  sandbox.settingsPick = (button: unknown, opts: { choose: (value: string) => void }) => {
    made.button = button;
    made.choose = opts.choose;
    return { show: (entries: Shown["entries"], value: Shown["value"]) => shown.push({ entries, value }), close: () => { made.closed++; } };
  };
  const chosen: (string | null)[] = [];
  const row = (sandbox.handoffPick as (button: unknown, opts: { choose: Choose }) => Row)(
    { id: "sethandoff" }, { choose: value => chosen.push(value) });
  return { row, shown, made, chosen };
}

test("handoffPick shows the choices, the default for no value and for one not among them", () => {
  const { row, shown, made } = pick();
  assert.deepEqual(made.button, { id: "sethandoff" });
  row.show(null);
  row.show("50");
  row.show("33");
  row.show("");
  row.show("90");
  assert.deepEqual(shown.map(s => s.value), ["67", "50", "67", "67", "90"]);
  for (const s of shown) {
    // copied out of the vm's own arrays, which strict equality tells apart from this file's
    assert.deepEqual([...s.entries!.map(e => e.name)], NAMES);
    assert.deepEqual([...s.entries!.map(e => e.value)], PERCENTS.map(String));
  }
  row.close();
  assert.equal(made.closed, 1);
});

test("handoffPick hands a choice on as its digits, and the default as none", () => {
  const { made, chosen } = pick();
  made.choose!("50");
  made.choose!("67");
  made.choose!("30");
  assert.deepEqual(chosen, ["50", null, "30"]);
});

// ---- the Mac page's wiring --------------------------------------------------------
function macPage(stored: Record<string, string> = {}) {
  const store = new Map(Object.entries(stored));
  const changed: ((keys: string[]) => void)[] = [];
  const row: { choose: Choose | null; shown: (string | null | undefined)[]; closed: number; button: unknown } = { choose: null, shown: [], closed: 0, button: null };
  const elements = new Map<string, MacElement>();
  const element = (id: string): MacElement => {
    if (!elements.has(id)) {
      const made: MacElement = { id, checked: false, events: {}, closest: () => ({}), setAttribute() {},
                                 addEventListener(type, fn) { made.events[type] = fn; } };
      elements.set(id, made);
    }
    return elements.get(id)!;
  };
  let hooks: { onOpen(): void; onClose(): void } | null = null;
  const context = vm.createContext({
    document: { getElementById: element, body: { classList: { add() {}, remove() {} } } },
    settingsStore: { getItem: (k: string) => store.has(k) ? store.get(k) : null, setItem: (k: string, v: string) => store.set(k, String(v)),
                     removeItem: (k: string) => store.delete(k), onChange: (fn: (keys: string[]) => void) => changed.push(fn) },
    settingsOverlay: (host: unknown, source: unknown, opts: { onOpen(): void; onClose(): void }) => { hooks = opts; return { open: () => opts.onOpen() }; },
    ComposeFormat: { enabled: () => false, setEnabled() {}, onChange() {}, preload() {} },
    waitNewestFirst: () => false, lastState: null, renderCarousel() {},
    fetch: async () => ({ ok: false }),
    feedbackBox: () => ({ setReady() {} }),
    feedbackOverlay: () => ({ open() {}, close() {}, seat() {} }),
    settingsPick: () => ({ show() {}, close() {} }),
    handoffPick: (button: unknown, opts: { choose: Choose }) => {
      row.button = button;
      row.choose = opts.choose;
      return { show: (value: string | null | undefined) => row.shown.push(value), close: () => { row.closed++; } };
    },
    controlShiftEnter: () => false, bareControlEnter: () => false,
    SENT_CURSES: { on: false, switch: null }, sentCursesRead() {},
  });
  vm.runInContext(between(MAC, "// ---- settings ----", "function buildHandles()"), context);
  return { store, row, changed, open() { element("setbtn").events.click(); }, close() { hooks!.onClose(); } };
}

test("on the Mac page the row shows the board's setting, and a choice keeps it with the board's settings", () => {
  const page = macPage();
  assert.equal((page.row.button as { id: string }).id, "sethandoff");
  assert.deepEqual(page.row.shown, [null], "the row did not show the board's setting as the page started");
  page.row.choose!("50");
  assert.equal(page.store.get("autohandoff"), "50");
  page.row.choose!(null);
  assert.equal(page.store.has("autohandoff"), false, "the default is kept as a value");

  const kept = macPage({ autohandoff: "80" });
  assert.deepEqual(kept.row.shown, ["80"]);
  kept.store.set("autohandoff", "45");        // another window, or the phone, chose another
  kept.open();
  assert.equal(kept.row.shown.at(-1), "45", "opening Settings does not show the board's choice");
  kept.store.set("autohandoff", "70");
  for (const fn of kept.changed) fn(["autohandoff"]);
  assert.equal(kept.row.shown.at(-1), "70", "a change read off the board is not shown");
  kept.close();
  assert.equal(kept.row.closed, 1, "closing Settings leaves the list out");
});

// ---- the phone's wiring -----------------------------------------------------------
function phonePage({ values = {}, refuse = false }: { values?: Record<string, string>; refuse?: boolean } = {}) {
  const board: { values: Record<string, string>; calls: [string, string, unknown][]; refuse: boolean } = { values: { ...values }, calls: [], refuse };
  const row: { choose: Choose | null; shown: (string | null | undefined)[]; button: unknown } = { choose: null, shown: [], button: null };
  const item: { events: Record<string, () => void>; addEventListener(type: string, fn: () => void): void } =
    { events: {}, addEventListener(type, fn) { this.events[type] = fn; } };
  const context = vm.createContext({
    document: {
      getElementById: (id: string) => ({ id }),
      querySelector: (sel: string) => (sel === '#setpage .sp-item[data-section="agents"]' ? item : null),
    },
    handoffPick: (button: unknown, opts: { choose: Choose }) => {
      row.button = button;
      row.choose = opts.choose;
      return { show: (value: string | null | undefined) => row.shown.push(value), close() {} };
    },
    fetch: async (url: string, init: { method?: string; body?: string } = {}) => {
      board.calls.push([url, init.method || "GET", init.body ? JSON.parse(init.body) : null]);
      if (init.method === "POST") {
        if (board.refuse) return { ok: false, status: 500 };
        for (const [k, v] of Object.entries(JSON.parse(init.body!) as Record<string, string | null>)) {
          if (v === null) delete board.values[k]; else board.values[k] = v;
        }
      }
      return { ok: true, json: async () => ({ rev: 1, values: { ...board.values } }) };
    },
  });
  vm.runInContext(between(PHONE, "// Agents, Auto-handoff:", "// the profile the Mac keeps"), context);
  return { board, row, async openSection() { item.events.click(); await settle(); } };
}

test("on the phone the row reads the board's setting and a choice writes it back", async () => {
  const page = phonePage();
  await settle();
  assert.equal((page.row.button as { id: string }).id, "sethandoff");
  assert.deepEqual(page.board.calls, [["/settings", "GET", null]]);
  assert.deepEqual(page.row.shown, [null]);
  page.row.choose!("55");
  await settle();
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { autohandoff: "55" }]);
  assert.equal(page.board.values.autohandoff, "55");
  assert.equal(page.row.shown.at(-1), "55");
  page.row.choose!(null);
  await settle();
  assert.deepEqual(page.board.calls.at(-1), ["/settings", "POST", { autohandoff: null }]);
  assert.equal("autohandoff" in page.board.values, false);
  assert.equal(page.row.shown.at(-1), null);
});

test("on the phone a choice made on the Mac shows when Agents opens, and a refused choice goes back", async () => {
  const page = phonePage({ values: { autohandoff: "40" } });
  await settle();
  assert.equal(page.row.shown.at(-1), "40");
  page.board.values.autohandoff = "85";       // chosen on the Mac
  await page.openSection();
  assert.equal(page.row.shown.at(-1), "85", "opening Agents does not read the board again");

  const refused = phonePage({ values: { autohandoff: "40" }, refuse: true });
  await settle();
  refused.row.choose!("75");
  await settle();
  assert.equal(refused.row.shown.at(-1), "40", "a choice the board did not keep stays shown");
});
