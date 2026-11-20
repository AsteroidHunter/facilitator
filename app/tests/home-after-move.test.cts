// The Mac app's board opens on home at its first load after the app's setup box
// moved in a board set up earlier in an older cloned Facilitator: the app asks
// with ?home on the page's address (boardPage in desktop/electron main.js), since
// what was open before stays in that board's browser. Every later load reopens
// what was open last, as before. The board's own lines (index.html) for the
// project it opens, the ?home it is asked for, home's restore at load, setHome,
// validateActiveProject and setTab run in a VM over one localStorage kept from one
// load to the next, with card-logic.js; painting is stubbed. No browser starts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(ROOT, "index.html"), "utf8");

function between(page: string, start: string, end: string) {
  const a = page.indexOf(start), b = page.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return page.slice(a, b);
}

// a moved board: its own lane, the quick chat and two projects, none closed
const board = {
  boxes: [], tabs: { order: ["orchard", "quarry"], closed: [] },
  projects: ["orchard", "quarry"].map(lane => ({ id: lane, name: lane, dir: "/Users/me/" + lane })),
  pwds: { facilitator: "/Users/me/board", qchat: "/Users/me/board", orchard: "/Users/me/orchard", quarry: "/Users/me/quarry" },
};

// one load of the board page at an address, as far as its first reading: the store
// is the app window's localStorage, which outlives the page
function load(store: Map<string, string>, address: string) {
  const at = new URL(address, "http://127.0.0.1:8877");
  const ready: (() => void)[] = [];
  const replaced: string[] = [];
  const asked: string[] = [];
  const node = { classList: { toggle() { return true; }, add() {}, remove() {}, contains() { return false; } },
                 setAttribute() {}, contains() { return false; } };
  const c = vm.createContext({ Date, Math, JSON, Promise, URL, URLSearchParams, setTimeout, clearTimeout, clearInterval });
  const run = (source: string): unknown => vm.runInContext(source, c);
  run(LOGIC);
  Object.assign(c, {
    location: { search: at.search, pathname: at.pathname, hash: at.hash },
    history: { state: null, replaceState(state: unknown, title: string, to: string) { replaced.push(to); } },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
    },
    document: { body: node, activeElement: null, getElementById: () => node,
                addEventListener(type: string, fn: () => void) { if (type === "DOMContentLoaded") ready.push(fn); } },
    window: { requestIdleCallback() {} },
    FOCUS: true, DRAFT: "__draft__", draft: null, editMode: false, lastState: null, selectedId: null,
    homeOpen: false, homeTimer: null, limitsTimer: null, limitsTick: null,
    projectReady: false, sampleLeft: false, knownProjectIds: new Set(), validActiveProjectIds: new Set(), projPill: node,
    // the folder trust question a project asks as it opens, noted and answered later
    trustHold(state: unknown, project: string) { asked.push(project); return false; },
    homeMake() {}, homeWarm() {}, homeShow() {}, homePause() {}, boardFadeStop() {}, renderTabs() {}, homeSquidSwitch() {},
    magicSync() {}, handMadeMoved() {}, cardTrailSaw() {}, showProjectRefusal() {}, clearProjectRefusal() {},
    migrateLegacyVisibility() {}, migratePlayerVisibility() {}, applySavedLayout() {},
    boardFadeTake() { return null; }, boardFadeLand() {}, endDraft() {}, browse() {}, deselect() {},
    panelPoll() {}, chatPoll() {}, fileNavPoll() {}, apply() {},
  });
  // the page's lines in the order it runs them: the open project from the store, home's
  // key and setHome, the ?home the app asks for and home's restore once the page has
  // loaded, then the first reading of the board
  run(between(MAC, "const LOCKED = new URLSearchParams(location.search)", "let projectReady = false;"));
  run(between(MAC, 'const HOME_KEY = "homeopen";', "const HOME_EVERY"));
  run(between(MAC, "function setHome(on){", "// the house is a place, like a tab:"));
  run(between(MAC, "function validateActiveProject(state){", 'for (const type of ["click"'));
  run(between(MAC, "function setTab(project){", "// clear the selection entirely:"));
  run(between(MAC, "// the Mac app's first load of a board its setup box", "// ---- the project's pages"));
  assert.equal(ready.length, 1, "home's restore waits for the page to load");
  ready[0]();
  c.lastState = board;
  assert.equal(run("validateActiveProject(lastState)"), true);
  return { run, replaced, asked };
}

test("the first load after a move opens home, and the next load reopens the project chosen there", () => {
  const store = new Map<string, string>();   // the app's window has never had a board open
  const first = load(store, "/?home");
  assert.equal(first.run("homeOpen"), true, "the moved board opens on home");
  assert.equal(store.get("homeopen"), "1");
  assert.deepEqual(first.replaced, ["/"], "the address loses ?home, so a reload is an ordinary one");
  assert.equal(first.run("activeProject"), "facilitator", "the pill names the project a click on it opens");
  assert.deepEqual(first.asked, [], "home asks no folder question");
  // the person opens a project from home
  first.run('setTab("orchard")');
  assert.equal(first.run("homeOpen"), false);
  assert.equal(store.get("activeproj"), "orchard");
  assert.equal(store.has("homeopen"), false);
  // the app opened again: no ?home, and the project left open opens
  const next = load(store, "/");
  assert.equal(next.run("homeOpen"), false);
  assert.equal(next.run("activeProject"), "orchard");
  assert.deepEqual(next.replaced, []);
  assert.deepEqual(next.asked, ["orchard"], "it asks the folder question as any load on a project does");
});

test("a moved board left on home opens on home again, as it was left", () => {
  const store = new Map<string, string>();
  load(store, "/?home");
  const next = load(store, "/");
  assert.equal(next.run("homeOpen"), true);
  assert.deepEqual(next.replaced, []);
});

test("a first load with no move keeps today's rule: the facilitator project, not home", () => {
  const store = new Map<string, string>();
  const first = load(store, "/");
  assert.equal(first.run("homeOpen"), false);
  assert.equal(first.run("activeProject"), "facilitator");
  assert.deepEqual(first.replaced, []);
  assert.deepEqual(first.asked, ["facilitator"]);
  assert.equal(store.has("homeopen"), false);
});

test("a project's own window never takes ?home", () => {
  const store = new Map<string, string>([["activeproj", "quarry"]]);
  const own = load(store, "/?project=orchard&home");
  assert.equal(own.run("homeOpen"), false);
  assert.equal(own.run("activeProject"), "orchard");
  assert.equal(store.has("homeopen"), false);
});
