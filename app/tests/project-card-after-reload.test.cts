// A project opens on the card it was left on after the page loads again: a
// reload, a restart of the board, or the app closed and opened. The real
// setTab, select and browse of the board (index.html) and of the phone
// (m.html), the page's own lastSel line, and the shared pickInRow,
// keptLastCards and keepLastCard (card-logic.js) run in a VM over one
// localStorage kept from one load to the next; painting is stubbed, no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const logic = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");
const pages: Record<string, string> = {
  board: readFileSync(path.join(ROOT, "index.html"), "utf8"),
  phone: readFileSync(path.join(ROOT, "m.html"), "utf8"),
};

function between(html: string, start: string, end: string) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `source block ${start}`);
  return html.slice(a, b);
}

// a1 and b1 wait on the reader, so they are what alpha and beta open on when
// nothing is remembered: the one card each project kept landing on
//
// the projects after gamma are for the card a project opens on when the one it was left on is
// gone (an empty new card thrown out by the switch), each laid so that the old pick, the first
// waiting card of the whole project, lands somewhere else than the list on show:
//   delta:   a Docked card waits first in the project; Doing has a quiet card, then a waiting one
//   epsilon: a Done card first, a Docked card waiting, then two quiet cards in Doing
//   zeta:    two Done cards, one waiting card in Doing; the list on show is Done
//   eta:     a Done card, a waiting card in Doing; the list on show is Docked and holds nothing
//   theta:   a Done card and a Docked card, nothing in Doing; the list on show is Doing, empty
const boxes = [
  { id: "a1", project: "alpha", state: "yours" }, { id: "a2", project: "alpha" }, { id: "a3", project: "alpha" },
  { id: "b1", project: "beta", state: "yours" }, { id: "b2", project: "beta" }, { id: "c1", project: "gamma" },
  { id: "d1", project: "delta", state: "yours", docked: true }, { id: "d2", project: "delta" },
  { id: "d3", project: "delta", state: "yours" }, { id: "d4", project: "delta", state: "done", done: true },
  { id: "e1", project: "epsilon", state: "done", done: true }, { id: "e2", project: "epsilon", state: "yours", docked: true },
  { id: "e3", project: "epsilon", state: "queued", done: true }, { id: "e4", project: "epsilon", state: "queued" },
  { id: "z1", project: "zeta", state: "done", done: true, doneTs: 1 }, { id: "z2", project: "zeta", state: "done", done: true, doneTs: 2 },
  { id: "z3", project: "zeta", state: "yours" },
  { id: "h1", project: "eta", state: "done", done: true }, { id: "h2", project: "eta", state: "yours" },
  { id: "t1", project: "theta", state: "done", done: true }, { id: "t2", project: "theta", state: "yours", docked: true },
].map(b => ({ replies: 0, ...b }));
const projects = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"];

// one load of the page: the store is the browser's localStorage, which outlives it
function load(kind: string, store: Map<string, string>, project = "alpha") {
  const html = pages[kind];
  const classList = { toggle() {}, remove() {}, add() {}, contains() { return false; } };
  const els: Record<string, object> = {};
  for (const b of boxes) els[b.id] = { box: { classList }, toc: { classList }, tick() {} };
  const context = vm.createContext({
    Date, setTimeout, clearTimeout, els,
    activeProject: project, selectedId: store.get("selbox") ?? null, shownId: null, browsing: false,
    homeOpen: false, hist: null,
    lastState: { boxes, projects: [], tabs: { order: projects, closed: [] } },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
    },
    document: { querySelectorAll: () => [], querySelector: () => null, getElementById: () => ({ classList }) },
    setBrowsing(on: unknown) { context.browsing = !!on; },
    cancelAutoNext() {}, cardTabAfresh() {}, histExit() {}, markSeen() {}, renderTabs() {}, openAtHead() {},
    apply() {}, deselect() { context.selectedId = null; context.shownId = null; },
  });
  const run = (source: string): unknown => vm.runInContext(source, context);
  run(logic);
  if (kind === "board") {
    Object.assign(context, {
      LOCKED: null, projectReady: true, draft: false, projLeft: "", validActiveProjectIds: new Set(projects),
      projPill: null,   // where the folder question would stand (setTab's trustHold): no project here has a folder to ask about
      setHome(on: boolean) { context.homeOpen = on; },
      endDraft() {}, applySavedLayout() {}, panelPoll() {}, chatPoll() {}, fileNavPoll() {},
      wearShownEditor() {}, syncDesktopHistoryAvailability() {}, updatePwd() {},
      scrollTo() {}, snapCard() {}, requestAnimationFrame() {}, magicSync() {},
    });
    run(between(html, "function setTab(project){", "// clear the selection entirely:"));
    run(between(html, "function select(id, opts){", "// the arrow keys and a tab switch:"));
  } else {
    Object.assign(context, {
      macHost: null, validProjects: new Set(projects),
      trustPlace: () => ({}),   // where the folder question would stand (setTab's trustHold): no project here has a folder to ask about
      listWarm: { due: false, timer: 0, live: false }, queueListWarm() {}, LIST_SWITCH_WARM_MS: 200,   // the list drawn at rest after a project is picked (setTab asks for it)
      tracePhone() {}, endPhoneTrace() {},
      ensureCard: (id: string) => els[id], syncPhoneHistory() {}, wearEditor() {}, seatScroll() {}, reachLater() {},
    });
    run(between(html, "function setTab(project){", "// the board's tabs, without the ones the board has"));
    run(between(html, "function select(id, opts){", "// a swipe, the keys and a tab:"));
  }
  run(between(html, "function browse(id){", "// the browsed card on screen becomes"));
  // the page's own lastSel, filled the way the page fills it as it loads
  const line = /\nconst lastSel = ([^;]+);/.exec(html);
  assert.ok(line, "the page declares lastSel");
  context.lastSel = run(`(${line[1]})`);
  return {
    context,
    open(project: string) { context.setTab(project); return context.selectedId as string | null; },
    pick(id: string) { context.select(id); },
  };
}

for (const kind of ["board", "phone"]) {
  test(`${kind}: after a reload each project opens on the card it was left on, not its waiting card`, () => {
    const store = new Map<string, string>();
    const first = load(kind, store);
    first.pick("a3");
    assert.equal(first.open("beta"), "b1");   // never visited: its waiting card, as before
    first.pick("b2");
    first.open("gamma");
    const again = load(kind, store, "gamma");
    assert.equal(again.open("alpha"), "a3");
    assert.equal(again.open("beta"), "b2");
    assert.equal(again.open("gamma"), "c1");
  });

  test(`${kind}: the card on screen when a project is left is kept, though nothing picked it`, () => {
    const store = new Map([["selbox", "a2"]]);   // the card saved by the load before, never select()ed here
    load(kind, store).open("beta");
    assert.equal(load(kind, store, "beta").open("alpha"), "a2");
  });

  test(`${kind}: a kept card that is gone gives way to the project's waiting card`, () => {
    const store = new Map([["lastcards", JSON.stringify({ alpha: "a9", beta: "b2" })]]);
    const page = load(kind, store, "gamma");
    assert.equal(page.open("alpha"), "a1");
    assert.equal(page.open("beta"), "b2");
  });

  // the card a project was left on is gone: it opens from the list on show for that project,
  // not from the whole project. store: the kept card (a9, which no project has) and the lists on show
  const gone = (project: string, views: Record<string, string> = {}) => {
    const store = new Map([["lastcards", JSON.stringify({ [project]: "a9" })]]);
    for (const [lane, view] of Object.entries(views)) store.set("tikview." + lane, view);
    return load(kind, store, "alpha").open(project);
  };

  test(`${kind}: a kept card that is gone opens the first waiting card of the list on show, not the project's oldest`, () => {
    assert.equal(gone("delta"), "d3");   // d1 waits too, and is older, but stands in Docked while Doing shows
    assert.equal(gone("delta", { delta: "docked" }), "d1");   // the same project with Docked on show
  });

  test(`${kind}: a project never visited opens from the list on show the same way`, () => {
    assert.equal(load(kind, new Map(), "alpha").open("delta"), "d3");
  });

  test(`${kind}: with nothing waiting in the list on show, the first open card there opens`, () => {
    // e2 waits but is Docked and e1 is Done; e3's own flags call it done, so e4 is the first open card
    assert.equal(gone("epsilon"), "e4");
  });

  test(`${kind}: with no open card in the list on show, the top of that list opens`, () => {
    // Done is on show: z2 went there last, so it stands on top, and z3 (Doing, waiting) is not looked at
    assert.equal(gone("zeta", { zeta: "done" }), "z2");
  });

  test(`${kind}: a list on show with nothing in it falls back to the whole project`, () => {
    assert.equal(gone("eta", { eta: "docked" }), "h2");   // its waiting card
    assert.equal(gone("theta"), "t2");   // Doing is empty: the waiting card, though Docked
    assert.equal(gone("theta", { theta: "deferred" }), "t2");
  });

  test(`${kind}: a kept card that still exists opens, whichever list is on show`, () => {
    const store = new Map([["lastcards", JSON.stringify({ delta: "d1", zeta: "z1" })], ["tikview.zeta", "todo"]]);
    const page = load(kind, store, "alpha");
    assert.equal(page.open("delta"), "d1");   // Docked, while Doing is on show
    assert.equal(page.open("zeta"), "z1");   // Done, while Doing is on show
  });

  test(`${kind}: two windows of one board keep each other's projects`, () => {
    const store = new Map<string, string>();
    const one = load(kind, store), two = load(kind, store);
    one.pick("a3");
    two.open("beta");
    two.pick("b2");
    const again = load(kind, store, "gamma");
    assert.equal(again.open("alpha"), "a3");
    assert.equal(again.open("beta"), "b2");
  });

  test(`${kind}: a damaged record is read as nothing kept`, () => {
    for (const saved of ["not json", "null", JSON.stringify({ alpha: 5 })]) {
      const page = load(kind, new Map([["lastcards", saved]]), "gamma");
      assert.deepEqual({ ...(page.context.lastSel as Record<string, string>) }, {});
      assert.equal(page.open("alpha"), "a1");
    }
  });
}

test("phone: signing out forgets the kept cards with the rest of the phone's place", () => {
  assert.match(pages.phone, /\["pendops", "selbox", "activeproj", "homeopen", LAST_CARDS_KEY\]/);
});
