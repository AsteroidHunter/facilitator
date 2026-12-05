// Run the desktop's real shortcut listener, project choice (a row of the pill's
// list or a faint name), ordering and setTab in a VM. Painting, card selection
// and Home rendering are stubbed; no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const root = path.resolve(__dirname, "..");
const html = readFileSync(process.env.BOARD_HOTKEY_SOURCE || path.join(root, "index.html"), "utf8");
const logic = readFileSync(path.join(root, "card-logic.js"), "utf8");
function between(start: string, end: string) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}
function fixture(overrides: HomeHotkeysOverrides = {}) {
  const listeners: Function[] = [], calls: string[] = [], store = new Map<string, string>();
  const context = vm.createContext({
    Date, setTimeout, clearTimeout,
    FOCUS: true, homeOpen: true, pageWarn: null, pageMenu: null, setOpen: false,
    LOCKED: null, projectReady: true, draft: false, tabDrag: null,
    activeProject: "alpha", selectedId: "a1", browsing: false,
    lastSel: { alpha: "a1", beta: "b2" }, validActiveProjectIds: new Set(["alpha", "beta", "hidden", "empty"]),
    lastState: { boxes: [{ id: "a1", project: "alpha" }, { id: "b1", project: "beta" },
      { id: "b2", project: "beta", parked: true }, { id: "h1", project: "hidden" }],
      projects: [{ id: "empty" }], tabs: { order: ["alpha", "hidden", "beta", "empty"], closed: ["hidden"] } },
    localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } satisfies Pick<Storage, "getItem" | "setItem">,
    addEventListener(type: string, fn: Function) { if (type === "keydown") listeners.push(fn); },
    listenResponseScroll() {},
    boardResponseCard: () => null, chooseShown() {},   // the typed-key rule (boardTypedKey) finds no card to type into
    projOpen: () => false, pinMenuId: null,              // and no open project list or pin menu keeps the key
    setHome(on: boolean) { context.homeOpen = on; },
    browse(id: string) { context.selectedId = id; context.browsing = true; },
    deselect() { context.selectedId = null; context.browsing = false; },
    unselectShown() { context.browsing = true; calls.push("unselect"); },
    endDraft() { context.draft = false; calls.push("end-draft"); },
    applySavedLayout() { calls.push("layout"); }, panelPoll() { calls.push("panel"); },
    chatPoll() { calls.push("chat"); }, fileNavPoll() { calls.push("files"); },
    apply() { calls.push("apply"); }, closeProjMenu() {},
    projPill: {},   // the pill the folder question goes back to (setTab's trustHold)
    ...overrides,
  });
  const run: (source: string) => any = source => vm.runInContext(source, context);
  run(logic);
  run(between("function setTab(project){", "// clear the selection entirely:"));
  run(between("function tabClosed(lane, st){", "// ---- the project pill, its list and the faint suggestions"));
  run(between("function rowsOf(state){", "function nav("));
  run(between("function onBoardPage(state){", "async function addPage(){"));
  run(between("const boardShortcutTyping =", "// releases, other keys"));
  run(between("function chooseProject(lane){", "function projOpen(){"));
  return { context,
    snapshot: () => ({ home: context.homeOpen, project: context.activeProject, selected: context.selectedId,
      browsing: context.browsing, stored: store.get("activeproj"), calls: [...calls] }),
    // a click on the project's row in the pill's list, or on its faint name
    click(project: string) { context.chooseProject(project); },
    key(key: string, extra = {}) {
      const e = { key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false,
        target: { closest: () => null }, defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; }, ...extra };
      for (const listener of listeners) listener(e);
      return e;
    },
  };
}

for (const [number, project, selected] of [["1", "alpha", "a1"], ["2", "beta", "b2"], ["3", "empty", null]] satisfies [string, string, string | null][]) {
  test(`Command+${number} on Mac Home opens ${project} exactly like its tab`, () => {
    const key = fixture(), click = fixture();
    click.click(project);
    assert.equal(key.key(number).defaultPrevented, true);
    assert.deepEqual(key.snapshot(), click.snapshot());
    assert.equal(key.snapshot().home, false);
    assert.equal(key.snapshot().project, project);
    assert.equal(key.snapshot().selected, selected);
  });
}

test("Mac project shortcuts keep their existing order and selection outside Home", () => {
  const f = fixture({ homeOpen: false });
  assert.equal(f.key("1").defaultPrevented, true);
  assert.equal(f.snapshot().browsing, true);
  assert.equal(f.snapshot().selected, "a1");
  assert.equal(f.key("2").defaultPrevented, true);
  assert.equal(f.snapshot().project, "beta");
  assert.equal(f.snapshot().selected, "b2");
  assert.equal(f.key("3").defaultPrevented, true);
  assert.equal(f.snapshot().selected, null);
});

test("Command + number follows the pill's list: the open project is 1 and the rest stand by their newest message", () => {
  const now = Date.now() / 1000;
  // gamma's agent replied a minute ago, beta's reader wrote an hour ago, alpha holds no message;
  // the board's saved order (gamma, beta, alpha) sets nothing, and the closed hidden takes no number
  const f = fixture({ homeOpen: false, lastSel: {}, validActiveProjectIds: new Set(["alpha", "beta", "gamma", "hidden"]),
    lastState: { boxes: [{ id: "a1", project: "alpha" }, { id: "b1", project: "beta", ts: now - 3600, pending: 1 },
      { id: "g1", project: "gamma", replies: 1, agentTs: now - 60, ts: now - 60 }, { id: "h1", project: "hidden", replies: 1, agentTs: now, ts: now }],
      projects: [], tabs: { order: ["gamma", "beta", "alpha", "hidden"], closed: ["hidden"] } } });
  const order = () => [...f.context.rowsOf(f.context.lastState)];
  assert.deepEqual(order(), ["alpha", "gamma", "beta"]);
  assert.equal(f.key("2").defaultPrevented, true);
  assert.equal(f.snapshot().project, "gamma");
  // gamma moved into the pill: alpha, just left with no message, is now last
  assert.deepEqual(order(), ["gamma", "beta", "alpha"]);
  assert.equal(f.key("1").defaultPrevented, true);
  assert.equal(f.snapshot().project, "gamma", "Command + 1 is the open project");
  assert.equal(f.key("3").defaultPrevented, true);
  assert.equal(f.snapshot().project, "alpha");
  // a reply landing on beta makes it the newest after the pill's project
  f.context.lastState.boxes.push({ id: "b2", project: "beta", replies: 1, agentTs: now, ts: now });
  assert.deepEqual(order(), ["alpha", "beta", "gamma"]);
  assert.equal(f.key("2").defaultPrevented, true);
  assert.equal(f.snapshot().project, "beta");
  // there are three open projects, so 4 opens nothing
  assert.equal(f.key("4").defaultPrevented, false);
});

test("Mac Home preserves modal and focus guards and ignores unavailable numbers", () => {
  for (const overrides of [{ pageWarn: {} }, { pageMenu: {} }, { setOpen: true },
    { FOCUS: false }, { lastState: null }]) {
    const f = fixture(overrides), before = f.snapshot();
    assert.equal(f.key("2").defaultPrevented, false);
    assert.deepEqual(f.snapshot(), before);
  }
  for (const key of ["0", "9", "t", "ArrowLeft", "Escape", "`"]) {
    const f = fixture(), before = f.snapshot();
    assert.equal(f.key(key).defaultPrevented, false);
    assert.deepEqual(f.snapshot(), before);
  }
  const loading = fixture({ projectReady: false }), before = loading.snapshot();
  loading.key("2");
  assert.deepEqual(loading.snapshot(), before);
});

test("Mac Home opens projects above a remembered blank page, which keeps the project keys and no card keys", () => {
  const f = fixture();
  f.context.lastState.pages = { alpha: [{ id: "blank", kind: "blank" }] };
  f.context.curPage = () => ({ kind: "blank" });
  assert.equal(f.key("2").defaultPrevented, true);
  assert.equal(f.snapshot().home, false);
  // the blank page chooses a project as Home does. beta is open now and stands
  // first, so alpha, which has no message either, is number 2
  assert.equal(f.key("2").defaultPrevented, true);
  assert.equal(f.snapshot().project, "alpha");
  const before = f.snapshot();
  for (const key of ["t", "ArrowLeft", "0"]) assert.equal(f.key(key).defaultPrevented, false, key);
  assert.deepEqual(f.snapshot(), before);
});

test("Mac Home respects a locked project and closes an unfinished draft through setTab", () => {
  const f = fixture({ LOCKED: "beta", draft: true });
  assert.equal(f.key("2").defaultPrevented, false);
  assert.equal(f.key("1").defaultPrevented, true);
  assert.equal(f.snapshot().home, false);
  assert.equal(f.snapshot().project, "beta");
  assert.equal(f.context.draft, false);
});

// Command + 0 is the house's click, matched by the physical key
function homeFixture(overrides = {}) {
  const clicks: string[] = [];
  const f = fixture({ homeOpen: false, document: { getElementById: id => ({ click() { clicks.push(id); } }) }, ...overrides });
  return { f, clicks };
}
const cmd0 = (extra = {}) => ({ key: "0", code: "Digit0", metaKey: true, ctrlKey: false, ...extra });

test("Command+0 clicks the house, on any layout, and types nothing", () => {
  for (const extra of [{}, { key: "à" }, { key: "Dead" }, { key: "p", code: "Digit0" },
    { target: { closest: () => ({}) } }]) {
    const { f, clicks } = homeFixture();
    assert.equal(f.key("0", cmd0(extra)).defaultPrevented, true);
    assert.deepEqual(clicks, ["homeico"]);
  }
});

test("Command+0 on the home page does nothing but is still kept from the page", () => {
  const { f, clicks } = homeFixture({ homeOpen: true });
  assert.equal(f.key("0", cmd0()).defaultPrevented, true);
  assert.deepEqual(clicks, []);
});

test("Command+0 needs Command and the Digit0 key; Control, Option and Shift with it do nothing", () => {
  for (const extra of [{ metaKey: false }, { metaKey: false, ctrlKey: true }, { ctrlKey: true }, { altKey: true },
    { shiftKey: true }, { code: "Digit1" }, { code: undefined }]) {
    const { f, clicks } = homeFixture();
    assert.equal(f.key("0", cmd0(extra)).defaultPrevented, false, JSON.stringify(extra));
    assert.deepEqual(clicks, []);
  }
});

test("Command+` and Control+` do nothing on the board", () => {
  for (const extra of [{}, { metaKey: false, ctrlKey: true }]) {
    const { f, clicks } = homeFixture();
    assert.equal(f.key("`", { key: "`", code: "Backquote", ...extra }).defaultPrevented, false);
    assert.deepEqual(clicks, []);
  }
});

test("Command+0 keeps the same guards as the project keys", () => {
  for (const overrides of [{ pageWarn: {} }, { pageMenu: {} }, { setOpen: true }, { FOCUS: false }]) {
    const { f, clicks } = homeFixture(overrides);
    assert.equal(f.key("0", cmd0()).defaultPrevented, false);
    assert.deepEqual(clicks, []);
  }
});

test("Command+0 opens Home from a blank page too", () => {
  const { f, clicks } = homeFixture();
  f.context.lastState.pages = { alpha: [{ id: "blank", kind: "blank" }] };
  f.context.curPage = () => ({ kind: "blank" });
  assert.equal(f.key("0", cmd0()).defaultPrevented, true);
  assert.deepEqual(clicks, ["homeico"]);
});
