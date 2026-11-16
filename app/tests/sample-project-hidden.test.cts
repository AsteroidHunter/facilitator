// The onboarding's sample project, marked sample on its record by the board
// (_sample_lane in server.py), is left out of every list of projects in one
// place, allRowsOf in card-logic.js, and neither page will open it. The shared
// code, the phone's project list (m.html renderTabs) and both pages' check of
// the project to open (validateActiveProject in index.html, validateProjects in
// m.html) run in a VM on small fakes. No browser starts.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const root = path.resolve(__dirname, "..");
const LOGIC = readFileSync(path.join(root, "card-logic.js"), "utf8");
const MAC = readFileSync(path.join(root, "index.html"), "utf8");
const PHONE = readFileSync(path.join(root, "m.html"), "utf8");
function between(page: string, start: string, end: string) {
  const a = page.indexOf(start), b = page.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return page.slice(a, b);
}

// a board with the sample project beside three ordinary ones and the quick chat
// lane: the sample has a card, a folder, an unread reply, the newest message and
// the first place in the board's saved order
function board({ mark = true } = {}) {
  const lanes = ["facilitator-sample", "orchard", "quarry", "rookery"];
  const card = (id: string, project: string, extra = {}) => ({ id, project: project, bucket: "must", title: id, ball: "you", replies: 0, ts: 1, agentTs: 0, ...extra });
  return {
    boxes: [card("s1", "facilitator-sample", { replies: 1, agentTs: 2 }), card("o1", "orchard"), card("c1", "qchat"), card("q1", "quarry")],
    projects: lanes.map(lane => ({ id: lane, name: lane, dir: "/Users/me/" + lane, ...(mark && lane === "facilitator-sample" ? { sample: true } : {}) })),
    pwds: { facilitator: "/Users/me/board", qchat: "/Users/me/board", ...Object.fromEntries(lanes.map(lane => [lane, "/Users/me/" + lane])) },
    tabs: { order: ["facilitator-sample", "rookery", "orchard"], closed: [] },
  };
}

function logic(extra: SampleProjectGlobals = {}): SampleProjectContext {
  const context = vm.createContext({ Date, Math, JSON, Promise, setTimeout, clearTimeout, ...extra });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  return context;
}

test("allRowsOf leaves the marked sample out and every other lane where it stood", () => {
  const c = logic();
  assert.equal(c.sampleLane(board(), "facilitator-sample"), true);
  for (const lane of ["orchard", "facilitator", "qchat", "nowhere"]) assert.equal(c.sampleLane(board(), lane), false, lane);
  assert.equal(c.sampleLane(board({ mark: false }), "facilitator-sample"), false);
  assert.equal(c.sampleLane(null, "facilitator-sample"), false);
  assert.equal(c.sampleLane({ boxes: [] }, "facilitator-sample"), false);
  // the lanes as the board lists them, the saved order setting nothing, the quick chat lane never shows
  assert.deepEqual([...c.allRowsOf(board())], ["orchard", "quarry", "rookery"]);
  assert.deepEqual([...c.allRowsOf(board({ mark: false }))], ["facilitator-sample", "orchard", "quarry", "rookery"]);
  // a folder that matches the project made from it only counts once it is an ordinary project
  assert.equal(c.folderProject(board(), { machine: "this", path: "/Users/me/facilitator-sample" }), null);
  assert.equal(c.folderProject(board(), { machine: "this", path: "/Users/me/orchard" }), "orchard");
});

// ---- the phone -----------------------------------------------------------------
function el(id = "") {
  const classes = new Set<string>();
  const node: SampleProjectElement = {
    id, children: [], dataset: {}, attributes: {}, _text: "", scrollTop: 0,
    get classList(): SampleProjectElement["classList"] { return { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); } }; },
    get textContent() { return this._text + this.children.map(k => k.textContent).join(""); },
    set textContent(v) { this.children = []; this._text = String(v); },
    appendChild(k) { this.children.push(k); return k; },
    insertAdjacentHTML() {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    querySelectorAll(sel) { return sel === ".projrow" ? this.children : []; },
  };
  return node;
}

function phone({ state, activeProject = "facilitator-sample", store = {} }: { state: ReturnType<typeof board>; activeProject?: string; store?: Record<string, string> }) {
  const ids = Object.fromEntries(["projbtn", "projmenu", "projlist", "projname"].map(id => [id, el(id)]));
  const saved = new Map(Object.entries(store));
  const moves: string[] = [];
  const c = logic({
    document: { getElementById: id => ids[id], body: el("body"), createElement: () => el() },
    localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: k => saved.delete(k) },
    macHost: false, parent: {}, homeOpen: false, activeProject, validProjects: new Set(), trustOnLoad: false,
  });
  vm.runInContext(between(PHONE, "function validateProjects(state){", "// a card asked for by a notification"), c);
  vm.runInContext(between(PHONE, "function barProjects(st){", "function projOpen(){"), c);
  c.setTab = lane => { moves.push(lane); c.activeProject = lane; };
  return { c, ids, moves, saved, list: () => ids.projlist.children.map(r => r.dataset.project) };
}

test("the phone's project list and its number keys go without the sample, and the phone never opens it", () => {
  assert.ok(PHONE.includes("const projects = barProjects(st);"), "the list is not built from barProjects");
  assert.match(PHONE, /const lane = barProjects\(lastState\)\[shortcut\.value\];/, "the number keys do not count along barProjects");
  // a phone whose saved project was the sample: it is not a project to open, and the list steps to the first one
  const p = phone({ state: board(), store: { activeproj: "facilitator-sample" } });
  p.c.validateProjects(board());
  assert.deepEqual([...p.c.validProjects].sort(), ["facilitator", "orchard", "quarry", "rookery"]);
  assert.equal(p.saved.get("activeproj"), undefined, "the sample stayed the saved project");
  assert.equal(p.c.activeProject, "facilitator");
  p.c.renderTabs(board());
  assert.deepEqual(p.list(), ["orchard", "quarry", "rookery"]);
  assert.deepEqual(p.moves, ["orchard"]);
  assert.deepEqual([...p.c.barProjects(board())], ["orchard", "quarry", "rookery"]);
  // its unread reply makes no other project look unread
  assert.equal(p.ids.projbtn.attributes["aria-label"], "orchard, choose a project");
  // a board that closed every other project still lists those, never the sample
  const shut = { ...board(), tabs: { order: ["facilitator-sample", "rookery", "orchard"], closed: ["rookery", "orchard", "quarry"] } };
  assert.deepEqual([...p.c.barProjects(shut)], ["orchard", "quarry", "rookery"]);
  // and without the mark it is a project like any other, standing by its newest message
  const plain = phone({ state: board({ mark: false }), activeProject: "orchard" });
  plain.c.validateProjects(board({ mark: false }));
  assert.equal(plain.c.validProjects.has("facilitator-sample"), true);
  plain.c.renderTabs(board({ mark: false }));
  assert.deepEqual(plain.list(), ["orchard", "facilitator-sample", "quarry", "rookery"]);
});

// ---- the Mac -----------------------------------------------------------------
function mac({ activeProject, LOCKED = null }: { activeProject: string; LOCKED?: string | null }) {
  const saved = new Map([["activeproj", activeProject]]);
  const refused: string[] = [];
  const c = logic({
    LOCKED, DRAFT: "__draft__", draft: null, activeProject, projectReady: true, sampleLeft: false,
    knownProjectIds: new Set(), validActiveProjectIds: new Set(),
    localStorage: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: k => saved.delete(k) },
    showProjectRefusal: words => refused.push(words), clearProjectRefusal() {},
  });
  vm.runInContext(between(MAC, "function validateActiveProject(state){", 'for (const type of ["click"'), c);
  return { c, saved, refused };
}

test("the Mac board never opens the sample, and one whose saved project was the sample is sent home once", () => {
  const m = mac({ activeProject: "facilitator-sample" });
  assert.equal(m.c.validateActiveProject(board()), true);
  assert.deepEqual([...m.c.validActiveProjectIds].sort(), ["facilitator", "orchard", "quarry", "rookery"]);
  assert.equal(m.c.knownProjectIds.has("facilitator-sample"), true, "the board's lanes are still all known");
  assert.equal(m.c.activeProject, "facilitator");
  assert.equal(m.saved.get("activeproj"), undefined);
  assert.equal(m.c.sampleLeft, true);
  // a saved project that is simply gone falls back as before, with no word of home
  const gone = mac({ activeProject: "vanished" });
  gone.c.validateActiveProject(board());
  assert.equal(gone.c.activeProject, "facilitator");
  assert.equal(gone.c.sampleLeft, false);
  // an ordinary project stays open
  const kept = mac({ activeProject: "quarry" });
  kept.c.validateActiveProject(board());
  assert.equal(kept.c.activeProject, "quarry");
  assert.equal(kept.c.sampleLeft, false);
  // the sample in a window of its own is refused, as a project the board does not have
  const own = mac({ activeProject: "facilitator-sample", LOCKED: "facilitator-sample" });
  assert.equal(own.c.validateActiveProject(board()), false);
  assert.deepEqual(own.refused, ['Project "facilitator-sample" is not available.']);
  // a project chosen and a search hit both go through setTab, which takes only a valid project
  assert.match(between(MAC, "function setTab(project){", "// the board being left"), /if \(!projectReady \|\| !validActiveProjectIds\.has\(project\)\) return;/);
  assert.match(between(MAC, "function openFound(r){", "searchBtn.addEventListener"), /!validActiveProjectIds\.has\(b\.project\)/);
});
