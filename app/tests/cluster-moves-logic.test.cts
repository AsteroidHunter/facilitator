// A top card's cluster moves with it (card-logic.js: questionKids, questionRows, sortedPool, pinnedKids,
// clusterRiders, the flag hold's riders, askClusterMove), without a browser. card-logic.js runs whole in a
// window of doubles, as card-writes-copy.test.cts does it. The parity test at the end starts a copy of the
// board server (board-fixture.cts, no window, no browser) and reads the same cluster both ways: the cards the
// page counts for the pop-up and the cards the board answers it moved. Every card and word is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const LOGIC = fs.readFileSync(path.join(__dirname, "..", "card-logic.js"), "utf8");

interface Card { id: string; [field: string]: any }
interface Reading { boxes: Card[]; now: number; fetchedAt: number }
interface Win { [name: string]: any }
interface Fake {
  tag: string; className: string; textContent: string; id: string; type: string; tabIndex: number; hidden: boolean;
  attrs: Record<string, string>; children: Fake[]; listeners: Record<string, ((e: any) => void)[]>; focused: number;
  isConnected: boolean; classes: Set<string>; dataset: Record<string, string>; style: Record<string, string>;
  readonly offsetWidth: number;
  classList: { add(...n: string[]): void; remove(...n: string[]): void; contains(n: string): boolean; toggle(n: string, force?: boolean): boolean };
  setAttribute(k: string, v: string): void; append(...c: Fake[]): void; appendChild(c: Fake): Fake;
  addEventListener(t: string, f: (e: any) => void, o?: unknown): void; focus(): void; click(): void; contains(n: unknown): boolean;
  querySelector(selector: string): Fake; remove(): void;
}

// ---- the cards -------------------------------------------------------------------------
// section: doing, docked, deferred or done, with the stamp that section gives a card (dockedTs, parkedTs, doneTs)
function card(id: string, section = "doing", stamp = 0, extra: Partial<Card> = {}): Card {
  const own: Partial<Card> = section === "docked" ? { docked: true, dockedTs: stamp, state: "yours" }
    : section === "deferred" ? { parked: true, parkedTs: stamp, state: "parked" }
    : section === "done" ? { done: true, doneTs: stamp, state: "done" } : {};
  return { id, project: "lane", bucket: "meta", title: "card " + id, state: "yours", ball: "you", replies: 1, agentTs: 1, ts: 1,
    pending: 0, done: false, parked: false, docked: false, ...own, ...extra };
}
// k hangs under t: its question names t
const under = (t: string, extra: Partial<Card> = {}): Partial<Card> => ({ asks: { to: t, ts: 5 }, ...extra });
const reading = (...cards: Card[]): Reading => ({ boxes: cards, now: 100, fetchedAt: Date.now() });

// ---- a window of doubles ---------------------------------------------------------------
function fake(tag: string): Fake {
  const classes = new Set<string>();
  const n: Fake = {
    tag, className: "", textContent: "", id: "", type: "", tabIndex: 0, hidden: false, attrs: {}, children: [], listeners: {},
    focused: 0, isConnected: true, classes, dataset: {}, style: {},
    get offsetWidth() { return 0; },
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)), remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c),
      toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : !!force; if (on) classes.add(c); else classes.delete(c); return on; },
    },
    setAttribute(k, v) { n.attrs[k] = v; },
    append(...c) { n.children.push(...c); },
    appendChild(c) { n.children.push(c); return c; },
    addEventListener(t, f) { (n.listeners[t] ||= []).push(f); },
    focus() { n.focused++; },
    click() { for (const f of n.listeners.click || []) f({ target: n }); },
    contains(other) { return other === n || n.children.some(c => c.contains(other)); },
    querySelector: () => fake("span"),
    remove() {},
  };
  return n;
}
// what a page hands back is an array of the page's own window: read it as plain data
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
function page(state: Reading, fetcher: (url: string) => Promise<unknown> = () => new Promise(() => {})) {
  const all: Fake[] = [];
  const documentListeners: Record<string, ((e: any) => void)[]> = {};
  const body = fake("body");
  const sandbox: Win = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Object, Array, Set, Map, Math, JSON, parseFloat, String, Number,
    document: {
      createElement: (tag: string) => { const n = fake(tag); all.push(n); return n; }, createTextNode: (t: string) => fake("#text"), body, activeElement: null,
      addEventListener: (t: string, f: (e: any) => void) => { (documentListeners[t] ||= []).push(f); },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: string) => String(text || "") },
    fetch: fetcher,
    els: {}, lastState: state, selectedId: null, activeProject: "lane", lastSel: {},
    apply() {},
    poll() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  // the line a refused tap leaves under the card is drawn in a layer this window has no room for
  vm.runInContext("showNotice = () => {}", sandbox);
  for (const b of state.boxes) sandbox.els[b.id] = { box: fake("div"), metaNote: fake("div"), meta: fake("div"), sentItems: [] };
  const inside = (name: string): any => vm.runInContext(name, sandbox);
  // a reading taken as both pages take it: the holds laid over it, then it is the one the page holds
  const take = (next: Reading) => { sandbox.holdFlags(next); sandbox.lastState = next; return next; };
  const veil = () => all.find(n => n.className.split(" ").includes("cm-veil"));
  const key = (name: string, extra: Record<string, unknown> = {}, target?: Fake) => {
    let stopped = false, prevented = false;
    const e = { key: name, isComposing: false, keyCode: 0, repeat: false, target: target || veil(), stopPropagation() { stopped = true; },
      preventDefault() { prevented = true; }, ...extra };
    for (const f of veil()!.listeners.keydown || []) f(e);
    return { stopped, prevented };
  };
  const button = (words: string) => all.find(n => n.tag === "button" && n.textContent === words)!;
  return { ctx: sandbox, state, all, body, inside, take, veil, key, button, documentListeners,
    ids: (list: readonly Card[]) => list.map(b => b.id),
    kids: (cards: Card[], view?: string) => [...sandbox.questionKids(cards, view)].map(([k, p]) => k + ">" + p).sort() };
}

// ---- the drawing, section by section ---------------------------------------------------
test("in Doing every card hung under a card is nested; in Docked, Deferred and Done only the cards with the card's own stamp are", () => {
  const p = page(reading());
  // Doing: no stamp is read
  const doing = [card("t"), card("a", "doing", 0, under("t")), card("b", "doing", 0, under("t"))];
  assert.deepEqual(p.kids(doing), ["a>t", "b>t"]);
  assert.deepEqual(p.kids(doing, "todo"), ["a>t", "b>t"]);
  for (const [section, view] of [["docked", "docked"], ["deferred", "deferred"], ["done", "done"]]) {
    // equal stamps nest, unequal do not, and none is no mark at all
    const pool = [card("t", section, 100), card("a", section, 100, under("t")), card("b", section, 250, under("t")),
      card("c", section, 0, under("t")), card("d", section, 100, under("t"))];
    assert.deepEqual(p.kids(pool, view), ["a>t", "d>t"], section);
    assert.deepEqual(p.kids(pool.map(b => ({ ...b, [view === "deferred" ? "parkedTs" : view + "Ts"]: 0 })), view), [], section + ": a card with no stamp stands alone");
  }
});

test("one level: a card hung under a card that is itself hung under one is an ordinary card", () => {
  const p = page(reading());
  const pool = [card("t", "done", 100), card("k", "done", 100, under("t")), card("g", "done", 100, under("k"))];
  assert.deepEqual(p.kids(pool, "done"), ["k>t"]);
  // the card above is a different stamp, so the middle card is a top card of its own and the last hangs under it
  const apart = [card("t", "done", 100), card("k", "done", 300, under("t")), card("g", "done", 300, under("k"))];
  assert.deepEqual(p.kids(apart, "done"), ["g>k"]);
});

test("questionRows names the last question under a card in every section, and the board's own readings of another section stay out", () => {
  const p = page(reading());
  const pool = [card("t", "docked", 100), card("a", "docked", 100, under("t")), card("b", "docked", 100, under("t")), card("x", "docked", 300, under("t"))];
  const rows = p.ctx.questionRows(pool, "docked");
  assert.deepEqual([...rows.keys()].sort(), ["a", "b"]);
  assert.equal(rows.get("a").last, false);
  assert.equal(rows.get("b").last, true);
  // a list drawn as Doing reads no stamp, so the card moved on its own looks nested there; the pages pass the view
  assert.deepEqual([...p.ctx.questionRows(pool).keys()].sort(), ["a", "b", "x"]);
});

test("sortedPool puts the cards that went with a card under it in each section, the top card first", () => {
  const boxes = [
    // Docked: the card that waits on the reader sorts above the card it hangs under; Deferred and Done likewise
    card("dt", "docked", 100, { state: "queued", ts: 1 }), card("da", "docked", 100, under("dt", { state: "yours", ts: 9 })),
    card("dx", "docked", 80, { ts: 4 }),
    card("pt", "deferred", 200, { state: "parked" }), card("pa", "deferred", 200, under("pt", { state: "parked" })),
    card("et", "done", 300, { state: "done" }), card("ea", "done", 300, under("et", { state: "done" })), card("eb", "done", 300, under("et", { state: "done" })),
    card("ex", "done", 120, { state: "done", ts: 8 }),
  ];
  const p = page(reading(...boxes));
  const order = p.ids(p.ctx.sortedPool(p.state));
  const at = (id: string) => order.indexOf(id);
  assert.ok(at("dt") >= 0 && at("da") === at("dt") + 1, "Docked: the card under it follows its top card: " + order.join());
  assert.ok(at("pa") === at("pt") + 1, "Deferred: " + order.join());
  assert.ok(at("ea") === at("et") + 1 && at("eb") === at("et") + 2, "Done: " + order.join());
  // a card moved on its own, with another stamp, is no part of it
  const own = page(reading(card("t", "docked", 100), card("m", "docked", 700, under("t")), card("k", "docked", 100, under("t"))));
  const list = own.ids(own.ctx.sortedPool(own.state));
  assert.ok(list.indexOf("k") === list.indexOf("t") + 1, "the rider follows its top card: " + list.join());
  assert.notEqual(list.indexOf("m"), list.indexOf("t") + 1);
});

test("the cards under a top card keep the order Doing gives them in Docked, Deferred and Done", () => {
  // two questions waiting on the reader: Doing runs the older turn first, though the newer card was made later
  const cluster = (section: string, stamp: number, ts: Record<string, number>) => [
    card("t", section, stamp, { ts: 1 }),
    card("a", section, stamp, under("t", { agentTs: 5, ts: ts.a, ...(section === "done" ? { state: "done" } : {}) })),
    card("b", section, stamp, under("t", { agentTs: 7, ts: ts.b, ...(section === "done" ? { state: "done" } : {}) })),
  ];
  const doing = page(reading(...cluster("doing", 0, { a: 2, b: 3 })));
  const want: string[] = plain(doing.ids(doing.ctx.sortedPool(doing.state)).filter((id: string) => id === "a" || id === "b"));
  assert.deepEqual(want, ["a", "b"]);
  for (const [section, stamp] of [["docked", 100], ["deferred", 200], ["done", 300]] as const) {
    const p = page(reading(...cluster(section, stamp, { a: 2, b: 3 })));
    assert.deepEqual(plain(p.ids(p.ctx.sortedPool(p.state))), ["t", ...want], section);
  }
});

test("a pinned card in Docked keeps its cluster under it in the strip, and one moved on its own is not under it", () => {
  const boxes = [card("t", "docked", 100, { pinnedTs: 50 }), card("a", "docked", 100, under("t")), card("o", "docked", 400, under("t")),
    card("l", "doing", 0, { pinnedTs: 60 }), card("m", "doing", 0, under("l"))];
  const p = page(reading(...boxes));
  const kids = [...p.ctx.pinnedKids(p.state.boxes)].map(([k, parent]: [string, string]) => k + ">" + parent).sort();
  assert.deepEqual(kids, ["a>t", "m>l"]);
});

// ---- the cards that go with a card when a hold stands on it ------------------------------
test("clusterRiders reads the card's own section of the page's reading, holds applied", () => {
  const p = page(reading(card("t"), card("a", "doing", 0, under("t")), card("b", "doing", 0, under("t")),
    card("m", "docked", 90, under("t")), card("n", "doing", 0, { project: "other", ...under("t") })));
  assert.deepEqual(plain(p.ctx.clusterRiders("t")), ["a", "b"], "a docked card and another project's are not part of it");
  assert.deepEqual(plain(p.ctx.clusterRiders("a")), []);
  assert.deepEqual(plain(p.ctx.clusterRiders("nobody")), []);
  assert.deepEqual(plain(p.ctx.clusterRiders("q")), []);
  // in Docked: the stamp decides
  const q = page(reading(card("t", "docked", 100), card("a", "docked", 100, under("t")), card("m", "docked", 101, under("t"))));
  assert.deepEqual(plain(q.ctx.clusterRiders("t")), ["a"]);
});

test("a press paints the riders as the card is painted, with the card's own stamp, and a hold that drops hands each back", () => {
  const p = page(reading(card("t"), card("a", "doing", 0, under("t")), card("b", "doing", 0, under("t")), card("z")));
  const [t, a, b, z] = p.state.boxes;
  p.ctx.setFlag("t", "dock", true);
  const hold = p.inside("flagHolds")["t/dock"];
  assert.deepEqual(plain(hold.riders.map((r: { id: string }) => r.id)), ["a", "b"]);
  const now = p.state.boxes;
  for (const id of ["t", "a", "b"]) {
    const c = now.find(x => x.id === id)!;
    assert.equal(c.docked, true, id + " is not docked on screen");
    assert.equal(c.dockedTs, now[0].dockedTs, id + " does not share the card's stamp");
  }
  assert.ok(now[0].dockedTs > 0);
  assert.equal(now.find(x => x.id === "z")!.docked, false, "a card with no part in it was painted");
  // the cluster stands together in Docked on screen, in the press
  assert.deepEqual(plain(p.ctx.clusterRiders("t")), ["a", "b"]);
  // the hold drops: each goes back to what the board last said of it
  p.ctx.dropFlag("t/dock");
  for (const id of ["t", "a", "b"]) {
    const c = p.state.boxes.find(x => x.id === id)!;
    assert.equal(c.docked, false, id + " stayed docked");
    assert.ok(!c.dockedTs, id + " kept the press's stamp");
  }
  assert.ok(t && a && b && z);
});

test("a move the board refuses hands the riders back with the card", async () => {
  const p = page(reading(card("t"), card("a", "doing", 0, under("t"))),
    () => Promise.resolve({ status: 409, json: async () => ({ ok: false, docked: false }) }));
  const going = p.ctx.setFlag("t", "dock", true);
  assert.equal(p.state.boxes.find(x => x.id === "a")!.docked, true, "the press painted the rider");
  await going;
  assert.equal(p.inside("flagHolds")["t/dock"], undefined, "the hold is over");
  for (const id of ["t", "a"]) assert.equal(p.state.boxes.find(x => x.id === id)!.docked, false, id + " stayed docked after the refusal");
});

test("the cross's hold carries the riders to Done and back", async () => {
  const p = page(reading(card("t"), card("a", "doing", 0, under("t"))));
  const asked = p.ctx.closeCardNow("t", () => new Promise(() => {}));
  // one rider, so the question is up: nothing moved yet
  assert.equal(p.ctx.clusterAskUp(), true);
  p.button("Yes").click();
  await asked;
  const hold = p.inside("flagHolds")["t/done"];
  assert.ok(hold, "the press left no hold");
  assert.deepEqual(plain(hold.riders.map((r: { id: string }) => r.id)), ["a"]);
  const a = p.state.boxes.find(x => x.id === "a")!;
  assert.equal(a.done, true);
  assert.equal(a.doneTs, p.state.boxes.find(x => x.id === "t")!.doneTs);
  p.ctx.dropFlag("t/done");
  assert.equal(p.state.boxes.find(x => x.id === "a")!.done, false);
});

// ---- where the screen goes ---------------------------------------------------------------
test("when the whole section leaves with the card, the next section opens a card that did not move with it", () => {
  // the cluster was all there was in Deferred and is in Done now, beside a card that was already there
  const moved = (...more: Card[]) => reading(card("t", "done", 300), card("a", "done", 300, under("t")), card("b", "done", 300, under("t")), ...more);
  const run = (state: Reading) => {
    const p = page(state);
    const picked: string[] = [];
    p.ctx.selectedId = "t";
    p.ctx.select = (id: string) => { picked.push("select " + id); };
    p.ctx.deselect = () => { picked.push("deselect"); };
    p.ctx.selectNextCard("t", ["t", "a", "b"], "deferred");
    return picked;
  };
  assert.deepEqual(run(moved(card("o", "done", 50))), ["select o"], "the card that was in Done is opened, not one that moved with the card");
  assert.deepEqual(run(moved()), ["deselect"], "with nothing else anywhere, nothing is opened");
  // a card in the section it left still opens first, as before
  const stays = reading(card("t", "done", 300), card("a", "done", 300, under("t")), card("c", "deferred", 80, { state: "parked" }));
  const p = page(stays);
  const picked: string[] = [];
  p.ctx.selectedId = "t";
  p.ctx.select = (id: string) => { picked.push(id); };
  p.ctx.selectNextCard("t", ["t", "a", "c"], "deferred");
  assert.deepEqual(picked, ["c"]);
});

// ---- the question ----------------------------------------------------------------------
const THREE = () => reading(card("t", "doing", 0, { title: "Hi, Recommender" }), card("a", "doing", 0, under("t")), card("b", "doing", 0, under("t")),
  card("lone"), card("omni", "doing", 0, { title: "Omni Card #4" }), card("o1", "doing", 0, under("omni")),
  card("blank", "doing", 0, { title: "" }), card("b1", "doing", 0, under("blank")));
function words(p: ReturnType<typeof page>) {
  const title = p.all.find(n => n.className === "up-title")!.textContent;
  const lines = p.all.filter(n => n.className.split(" ").includes("up-line")).map(n => n.textContent);
  return { title, lines, buttons: [p.button("No").textContent, p.button("Yes").textContent] };
}

test("a card with no cards under it moves at once, and no box is built", () => {
  const p = page(THREE());
  let calls = 0;
  p.ctx.askClusterMove("lone", "Done", () => { calls++; return undefined; });
  assert.equal(calls, 1);
  assert.equal(p.all.length, 0, "a box was built for a lone card");
  assert.equal(p.ctx.clusterAskUp(), false);
  const result = p.ctx.askClusterMove("a", "Docked", () => { calls++; return "moved"; });
  assert.equal(calls, 2);
  assert.equal(result, "moved");
});

test("the words: plural, singular, an Omni ticket and a card with no title", () => {
  const cases: [string, string, string][] = [
    ["t", "Done", "Hi, Recommender and 2 nested cards will be moved to Done."],
    ["omni", "Docked", "Omni Card #4 and 1 nested card will be moved to Docked."],
    ["blank", "Deferred", "This card and 1 nested card will be moved to Deferred."],
  ];
  for (const [id, section, title] of cases) {
    const p = page(THREE());
    p.ctx.askClusterMove(id, section, () => undefined);
    const w = words(p);
    assert.equal(w.title, title);
    assert.deepEqual(w.lines, ["Are you sure?"]);
    assert.deepEqual(w.buttons, ["No", "Yes"]);
    assert.equal(p.veil()!.classes.has("open"), true);
    assert.equal(p.veil()!.className, "qn-veil sp-veil up-veil cm-veil");
    assert.equal(p.all.filter(n => n.className === "qn-glass up-box pa-box cm-box").length, 1, "the box wears the update box's glass and the cm-box class");
    assert.deepEqual(p.veil()!.children[0].children.map(n => n.tag), ["div", "p", "div"], "title, question, buttons: nothing else");
  }
});

test("a second call while the question is up adds nothing: no second box, no move", () => {
  const p = page(THREE());
  let moved = 0;
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  for (let i = 0; i < 10; i++) p.ctx.askClusterMove("t", "Done", () => { moved++; });
  p.ctx.askClusterMove("omni", "Docked", () => { moved++; });
  assert.equal(p.all.filter(n => n.className.split(" ").includes("cm-veil")).length, 1);
  assert.equal(moved, 0);
  assert.equal(words(p).title, "Hi, Recommender and 2 nested cards will be moved to Done.", "the second call changed the words");
  p.button("Yes").click();
  assert.equal(moved, 1);
  // answered, it is free again, and the same box is used
  p.ctx.askClusterMove("omni", "Docked", () => { moved++; });
  assert.equal(p.all.filter(n => n.className.split(" ").includes("cm-veil")).length, 1);
  assert.equal(words(p).title, "Omni Card #4 and 1 nested card will be moved to Docked.");
  p.button("No").click();
  assert.equal(moved, 1);
  assert.equal(p.ctx.clusterAskUp(), false);
});

test("Yes and a plain Enter move once", async () => {
  const p = page(THREE());
  let moved = 0;
  const first = p.ctx.askClusterMove("t", "Done", () => { moved++; return "went"; });
  assert.equal(moved, 0, "the move waits for the answer");
  p.button("Yes").click();
  p.button("Yes").click();
  assert.equal(moved, 1, "Yes moved more than once");
  assert.equal(await first, "went");
  assert.equal(p.veil()!.classes.has("open"), false);
  assert.equal(p.ctx.clusterAskUp(), false);
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  const out = p.key("Enter");
  assert.equal(out.prevented, true);
  assert.equal(moved, 2);
  p.key("Enter");
  assert.equal(moved, 2, "a second Enter after the box shut moved again");
});

test("an Enter held down after its Yes reaches nothing behind the box until it is let go of", () => {
  const p = page(THREE());
  let moved = 0;
  // the key as the page has it: the document's capture listeners first, then the box's own while it is up
  const press = (extra: Record<string, unknown> = {}, type = "keydown") => {
    let stopped = false, prevented = false;
    const e = { key: "Enter", type, repeat: false, isComposing: false, keyCode: 0, target: p.veil(),
      stopPropagation() { stopped = true; }, stopImmediatePropagation() { stopped = true; },
      preventDefault() { prevented = true; }, ...extra };
    for (const f of p.documentListeners[type] || []) f(e);
    if (type === "keydown" && !stopped && p.ctx.clusterAskUp()) for (const f of p.veil()!.listeners.keydown || []) f(e);
    return { stopped, prevented };
  };
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  assert.equal(press().prevented, true);
  assert.equal(moved, 1);
  assert.equal(p.ctx.clusterAskUp(), false);
  // the key's repeats land wherever the focus went back to: each is stopped before anything acts on it
  for (let i = 0; i < 5; i++) {
    const out = press({ repeat: true, target: fake("button") });
    assert.deepEqual(out, { stopped: true, prevented: true }, "a held Enter reached the page after Yes");
  }
  // let go of, Enter is the page's again
  press({}, "keyup");
  assert.deepEqual(press({ repeat: true, target: fake("button") }), { stopped: false, prevented: false });
  // a new press is the page's at once, and so are its own repeats
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  press();
  assert.equal(moved, 2);
  assert.deepEqual(press({ target: fake("textarea") }), { stopped: false, prevented: false }, "a new Enter was swallowed");
  assert.deepEqual(press({ repeat: true, target: fake("textarea") }), { stopped: false, prevented: false });
  // No, and a click on Yes, leave every Enter to the page
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  p.button("Yes").click();
  assert.equal(moved, 3);
  assert.deepEqual(press({ repeat: true, target: fake("button") }), { stopped: false, prevented: false });
  p.ctx.askClusterMove("t", "Done", () => { moved++; });
  p.key("Escape");
  assert.deepEqual(press({ repeat: true, target: fake("button") }), { stopped: false, prevented: false });
  assert.equal(moved, 3);
});

test("No, Escape, a click on the veil, a repeated Enter, Control+Enter and an Enter on No move nothing", async () => {
  const p = page(THREE());
  let moved = 0;
  const go = () => { moved++; };
  const open = () => p.ctx.askClusterMove("t", "Done", go);
  // No
  let ended = open();
  p.button("No").click();
  assert.equal(await ended, undefined);
  assert.equal(p.ctx.clusterAskUp(), false);
  // Escape
  open();
  assert.equal(p.key("Escape").prevented, true);
  assert.equal(p.ctx.clusterAskUp(), false, "Escape did not close it");
  // a click on the veil itself, outside the box, is No; one inside the box is not
  open();
  for (const f of p.veil()!.listeners.click || []) f({ target: p.veil()!.children[0] });
  assert.equal(p.ctx.clusterAskUp(), true, "a click inside the box closed it");
  for (const f of p.veil()!.listeners.click || []) f({ target: p.veil() });
  assert.equal(p.ctx.clusterAskUp(), false, "a click on the veil did not close it");
  // keys that are no answer: a held Enter, a modified Enter, an Enter on No, a key an input method took, and any other key
  ended = open();
  assert.equal(p.key("Enter", { repeat: true }).prevented, false, "a held Enter answered");
  for (const mod of ["ctrlKey", "metaKey", "altKey", "shiftKey"]) p.key("Enter", { [mod]: true });
  p.key("Enter", {}, p.button("No"));
  p.key("Enter", { isComposing: true });
  assert.equal(p.key("a").stopped, true, "a key reached the board behind the box");
  assert.equal(p.key("Escape", { isComposing: true }).prevented, false);
  assert.equal(p.ctx.clusterAskUp(), true, "the box shut on a key that is no answer");
  assert.equal(moved, 0);
  // and nothing moved the whole time
  p.button("No").click();
  assert.equal(moved, 0);
  assert.equal(await ended, undefined);
});

test("while the question is up the board's keys are off, and focus stays in the box", () => {
  const p = page(THREE());
  p.ctx.askClusterMove("t", "Done", () => undefined);
  const box = p.all.find(n => n.className === "qn-glass up-box pa-box cm-box")!;
  assert.equal(box.tabIndex, -1, "no button holds the focus when it comes up");
  assert.ok(box.focused >= 1);
  const before = box.focused;
  for (const f of p.documentListeners.focusin || []) f({ target: fake("div") });
  assert.equal(box.focused, before + 1, "focus wandered onto the board behind it");
  assert.equal(p.ctx.clusterAskUp(), true);
  p.button("No").click();
  assert.equal(p.ctx.clusterAskUp(), false);
});

test("a section chip, the moon and the cross ask first; back to Doing never asks", () => {
  for (const move of [
    (p: ReturnType<typeof page>) => p.ctx.setCardDestination("t", "docked"),
    (p: ReturnType<typeof page>) => p.ctx.setCardDestination("t", "deferred"),
    (p: ReturnType<typeof page>) => p.ctx.toggleFlag("t", "park"),
    (p: ReturnType<typeof page>) => p.ctx.toggleFlag("t", "dock"),
    (p: ReturnType<typeof page>) => p.ctx.closeCardNow("t", () => new Promise(() => {})),
  ]) {
    const p = page(THREE());
    move(p);
    assert.equal(p.ctx.clusterAskUp(), true, String(move));
    assert.equal(Object.keys(p.inside("flagHolds")).length, 0, "the card moved before the answer");
    p.button("No").click();
    assert.equal(Object.keys(p.inside("flagHolds")).length, 0, "No moved it");
  }
  // a docked card with riders comes back to Doing without a box
  const docked = page(reading(card("t", "docked", 100), card("a", "docked", 100, under("t"))));
  docked.ctx.setCardDestination("t", "doing");
  assert.equal(docked.all.length, 0, "a box stood for the way back");
  assert.equal(docked.ctx.clusterAskUp(), false);
});

// the box is built by a global function of card-logic.js: a page script declaring one of the same name would replace
// it on that page and break the question there
test("no page script declares a global function card-logic.js declares", () => {
  const tops = (src: string) => new Set(Array.from(src.matchAll(/^function\s+([\w$]+)/gm), m => m[1]));
  const logic = tops(LOGIC);
  assert.ok(logic.has("glassAsk") && logic.has("askClusterMove"));
  for (const file of ["index.html", "m.html"]){
    const own = tops(fs.readFileSync(path.join(__dirname, "..", file), "utf8"));
    assert.deepEqual([...own].filter(n => logic.has(n)), [], file + " declares card-logic.js's own function again");
  }
});

// ---- the page's count is the board's move ----------------------------------------------
let board: BoardFixture;
before(async () => { board = await startBoard({ seed: { title: "cluster moves", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
] } }); });
after(async () => { if (board) await board.stop(); });

async function call(method: string, route: string, body = "") {
  const r = await board.call(method, route, body);
  let json: any = r.text;
  try { json = JSON.parse(r.text); } catch {}
  return { status: r.status, body: json };
}
async function agent(route: string, body = "") {
  const r = await fetch(board.origin + route, { method: "POST", body });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const make = async (title: string): Promise<string> => (await agent("/create?project=facilitator", title)).body.id;
async function ask(q: string, title: string) {
  const r = await agent(`/reply?box=${q}&agent=opus`, `asks for:: [[${title}]]\nWhich one?`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
}
async function state(): Promise<Reading> {
  const r = await call("GET", "/state");
  return { boxes: r.body.boxes.filter((b: Card) => b.project === "facilitator"), now: r.body.now, fetchedAt: Date.now() };
}

test("parity: the cards the page counts for a card are the cards the board answers it moved, in every section", async () => {
  const names = ["Top", "Rider one", "Rider two", "Moved alone", "Chain end", "Plain"];
  const [top, one, two, alone, chain, plain] = await Promise.all(names.map(make)) as string[];
  await ask(one, "Top");
  await ask(two, "Top");
  await ask(alone, "Top");
  await ask(chain, "Rider one");
  // a card moved on its own before: it stands apart from the cluster
  assert.equal((await call("POST", `/dock?box=${alone}&v=1`)).status, 200);
  const sorted = (ids: string[]) => [...ids].sort();
  const counted = async (id: string) => {
    const p = page(await state());
    return sorted(p.ctx.clusterRiders(id));
  };
  assert.deepEqual(await counted(top), sorted([one, two]), "Doing: the page's count");
  assert.deepEqual(await counted(chain), [], "a card at the second level is nobody's top card");
  assert.deepEqual(await counted(plain), []);
  // to Docked, from the person's page
  const dock = await call("POST", `/dock?box=${top}&v=1`);
  assert.equal(dock.status, 200, JSON.stringify(dock.body));
  assert.deepEqual(sorted(dock.body.nested), sorted([one, two]), "the board moved what the page counted");
  // each section after it, the same cards again, and the one filed on its own still is not one
  assert.deepEqual(await counted(top), sorted([one, two]), "Docked: the page's count");
  const park = await call("POST", `/park?box=${top}&v=1`);
  assert.deepEqual(sorted(park.body.nested), sorted([one, two]));
  assert.deepEqual(await counted(top), sorted([one, two]), "Deferred: the page's count");
  const close = await call("POST", `/close?box=${top}`);
  assert.equal(close.body.action, "done");
  assert.deepEqual(sorted(close.body.nested), sorted([one, two]));
  assert.deepEqual(await counted(top), sorted([one, two]), "Done: the page's count");
  // and the way back brings the same cards
  const back = await call("POST", `/done?box=${top}&v=0`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(sorted(back.body.nested), sorted([one, two]));
  assert.deepEqual(await counted(top), sorted([one, two]), "Doing again");
});
