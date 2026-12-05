// The cards a window has shown, for back and forward, without a browser. card-logic.js keeps
// them: a page tells it when the card on screen may have changed (cardTrailSaw) and which card
// that is (cardTrailNow), and back and forward open a card the way a link to it does
// (cardLinkOpen). Each window here is card-logic.js run in a sandbox of its own, with a page
// that only holds the card in view, and a sessionStorage of its own unless a check gives two
// pages the same one, as a reload and the Mac's narrow view have.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const SOURCE = fs.readFileSync(path.resolve(__dirname, "..", "card-logic.js"), "utf8");
const KEY = "facilitator-card-trail";
const noop = () => {};

interface FakeStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  held: Map<string, string>;
  writes: number;
}
function storage(): FakeStorage {
  const held = new Map<string, string>();
  const store: FakeStorage = {
    held, writes: 0,
    getItem: key => (held.has(key) ? held.get(key)! : null),
    setItem: (key, value) => { store.writes++; held.set(key, String(value)); },
    removeItem: key => { held.delete(key); },
  };
  return store;
}
// a storage that refuses everything, as a browser's private mode can
function refusing(): FakeStorage {
  return { held: new Map(), writes: 0,
    getItem: () => { throw new Error("refused"); },
    setItem: () => { throw new Error("refused"); },
    removeItem: () => { throw new Error("refused"); } };
}

interface FakePage {
  shown: string | null;
  home: boolean;
  lanes: Set<string>;
  refuse: Set<string>;
  opened: string[];
}
interface TrailWindow {
  sandbox: Record<string, any>;
  page: FakePage;
  sent: string[];
  local: string[];
  // the card on screen becomes each of ids in turn, in one piece of work, and the look runs
  show: (...ids: (string | null)[]) => Promise<void>;
  back: () => Promise<boolean>;
  forward: () => Promise<boolean>;
  canBack: () => boolean;
  canForward: () => boolean;
  trail: () => { steps: string[]; at: number };
  cards: (ids: string[], project?: string) => void;
}

// every look waits for the work of the moment to end; this lets it run
const settled = () => new Promise<void>(resolve => setImmediate(resolve));

function windowOn(session: FakeStorage, ids: string[] = ["a", "b", "c", "d", "e"]): TrailWindow {
  const sent: string[] = [], local: string[] = [];
  const sandbox: Record<string, any> = {
    document: { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }),
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {} },
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop, requestAnimationFrame: noop,
    console, navigator: {}, location: {}, queueMicrotask,
    localStorage: { getItem: () => null, setItem: (key: string) => { local.push(key); }, removeItem: noop },
    sessionStorage: session,
    fetch: (url: string) => { sent.push(String(url)); return new Promise(noop); },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox);
  const page: FakePage = { shown: null, home: false, lanes: new Set(["facilitator", "garden"]), refuse: new Set(), opened: [] };
  sandbox.__page = page;
  sandbox.lastState = { boxes: [] };
  // the page's three hooks, as the board and the phone set them: the card in view, how a card
  // is opened as a link opens it (which shows it, and so tells the trail), and the cards this
  // window shows
  vm.runInContext(`
    cardTrailNow = () => (__page.home ? null : __page.shown);
    cardLinkOpen = id => {
      __page.opened.push(id);
      if (__page.refuse.has(id)) return false;
      __page.home = false;
      __page.shown = id;
      cardTrailSaw();
      return true;
    };
    cardLinkCards = () => lastState.boxes.filter(b => __page.lanes.has(b.project));
  `, sandbox);
  const win: TrailWindow = {
    sandbox, page, sent, local,
    async show(...shown) {
      for (const id of shown) { page.shown = id; sandbox.cardTrailSaw(); }
      await settled();
    },
    async back() { const opened = sandbox.cardTrailBack(); await settled(); return opened; },
    async forward() { const opened = sandbox.cardTrailForward(); await settled(); return opened; },
    canBack: () => sandbox.cardTrailCanBack(),
    canForward: () => sandbox.cardTrailCanForward(),
    trail: () => JSON.parse(JSON.stringify(vm.runInContext("cardTrailRead()", sandbox))),
    cards(list, project = "facilitator") {
      sandbox.lastState = { boxes: list.map(id => ({ id, title: "Card " + id, project: project })) };
    },
  };
  win.cards(ids);
  return win;
}

test("a card coming into view is a step, and showing the card already in view is none", async () => {
  const w = windowOn(storage());
  assert.equal(w.canBack(), false);
  assert.equal(w.canForward(), false);
  await w.show("a");
  assert.deepEqual(w.trail(), { steps: ["a"], at: 0 });
  assert.equal(w.canBack(), false, "the first card has nothing before it");
  await w.show("b");
  await w.show("b");
  await w.show("c");
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 2 });
  await w.show(null);
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 2 }, "no card in view (an empty lane) is no step");
  await w.show("c");
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 2 }, "the card shown again after an empty lane is the one it stands on");
  assert.equal(w.canBack(), true);
  assert.equal(w.canForward(), false);
});

test("back shows the card before, forward returns, and neither adds a step", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b"); await w.show("c");
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "b");
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 1 });
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a");
  assert.equal(w.canBack(), false);
  assert.equal(w.canForward(), true);
  assert.equal(await w.back(), false, "back at the first step goes nowhere");
  assert.equal(w.page.shown, "a");
  assert.equal(await w.forward(), true);
  assert.equal(w.page.shown, "b");
  assert.equal(await w.forward(), true);
  assert.equal(w.page.shown, "c");
  assert.equal(await w.forward(), false, "forward at the last step goes nowhere");
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 2 }, "back and forward added no step");
  assert.deepEqual(w.page.opened, ["b", "a", "b", "c"], "each opened its card the way a link does, once");
});

test("going back and then opening another card drops the steps ahead", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b"); await w.show("c");
  await w.back(); await w.back();
  await w.show("d");
  assert.deepEqual(w.trail(), { steps: ["a", "d"], at: 1 });
  assert.equal(w.canForward(), false);
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a");
  // going back and showing the card the steps stand on keeps the steps ahead
  await w.show("a");
  assert.equal(w.canForward(), true);
});

test("a switch that shows a project's own card on its way to the one asked for is one step", async () => {
  const w = windowOn(storage());
  w.cards(["a", "b", "c"]);
  await w.show("a");
  // a link into another project: the project opens on its own card, then the linked one
  // shows, in the same piece of work
  await w.show("b", "c");
  assert.deepEqual(w.trail(), { steps: ["a", "c"], at: 1 });
  // and one that ends on no card (a project with none) is no step
  await w.show("b", null);
  assert.deepEqual(w.trail(), { steps: ["a", "c"], at: 1 });
});

test("a card deleted or in the Bin is passed over and kept, and the readings agree", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b"); await w.show("c");
  w.cards(["a", "c"]);   // b went to the Bin
  assert.equal(w.canBack(), true);
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a", "back passed over the card in the Bin");
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 0 }, "the card in the Bin keeps its place");
  assert.equal(await w.forward(), true);
  assert.equal(w.page.shown, "c");
  w.cards(["a", "b", "c"]);   // restored from the Bin
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "b", "a card back from the Bin is a step again");
  w.cards(["b"]);
  assert.equal(w.canBack(), false, "only gone cards before: no step back");
  assert.equal(w.canForward(), false, "only gone cards ahead: no step forward");
  assert.equal(await w.back(), false);
  assert.equal(await w.forward(), false);
  assert.deepEqual(w.trail(), { steps: ["a", "b", "c"], at: 1 }, "a step that went nowhere leaves the steps whole");
  w.cards([]);
  assert.equal(w.canBack(), false);
  assert.equal(await w.back(), false, "a board with no cards at all breaks nothing");
});

test("the card the steps stand on, met again past a gone card, is no step", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b"); await w.show("a");
  w.cards(["a"]);
  assert.equal(w.canBack(), false);
  assert.equal(await w.back(), false);
  assert.deepEqual(w.page.opened, [], "the card on screen was not opened again");
});

test("a card in a project this window does not show is passed over", async () => {
  const w = windowOn(storage());
  w.sandbox.lastState = { boxes: [
    { id: "a", project: "facilitator" }, { id: "g1", project: "garden" }, { id: "b", project: "facilitator" }] };
  await w.show("a"); await w.show("g1"); await w.show("b");
  // a window pulled out for one project, or the Mac's narrow view, shows fewer projects
  w.page.lanes = new Set(["facilitator"]);
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a");
  w.page.lanes = new Set(["facilitator", "garden"]);
  assert.equal(await w.forward(), true);
  assert.equal(w.page.shown, "g1", "a card in another project opens, as a link to it does");
});

test("a card that does not open leaves the steps where they were", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b");
  w.page.refuse.add("a");   // its project is waiting on the folder question, say
  assert.equal(await w.back(), false);
  assert.equal(w.page.shown, "b");
  assert.deepEqual(w.trail(), { steps: ["a", "b"], at: 1 });
  assert.equal(w.canBack(), true, "the step is still there to take once the card can open");
});

test("the home page is no step, and the card the board comes back to adds none", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b");
  w.page.home = true;
  await w.show("b");
  await w.show("c");   // a card picked behind the home page, before it is in view
  assert.deepEqual(w.trail(), { steps: ["a", "b"], at: 1 });
  w.page.home = false;
  w.page.shown = "b";
  await w.show("b");
  assert.deepEqual(w.trail(), { steps: ["a", "b"], at: 1 });
  // back from the home page opens the card before the one it was left on, and leaves home
  w.page.home = true;
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a");
  assert.equal(w.page.home, false);
});

test("the page not on show adds nothing and goes nowhere", async () => {
  const w = windowOn(storage());
  await w.show("a"); await w.show("b");
  w.sandbox.macPhoneInactive = true;   // the Mac board behind its narrow view, or the other way
  await w.show("c");
  assert.deepEqual(w.trail(), { steps: ["a", "b"], at: 1 });
  assert.equal(await w.back(), false);
  assert.deepEqual(w.page.opened, []);
  w.sandbox.macPhoneInactive = false;
  assert.equal(await w.back(), true);
});

test("the steps hold the last 100 cards, the oldest dropped first", async () => {
  const ids = Array.from({ length: 105 }, (_, i) => "m" + i);
  const w = windowOn(storage(), ids);
  for (const id of ids) await w.show(id);
  const trail = w.trail();
  assert.equal(trail.steps.length, 100);
  assert.equal(trail.steps[0], "m5");
  assert.equal(trail.at, 99);
  let backs = 0;
  while (await w.back()) backs++;
  assert.equal(backs, 99);
  assert.equal(w.page.shown, "m5");
  // and the cap holds after going back too
  await w.show("m0");
  assert.deepEqual(w.trail(), { steps: ["m5", "m0"], at: 1 });
});

test("a reload in the same window keeps the steps, and another window keeps its own", async () => {
  const session = storage();
  const first = windowOn(session);
  await first.show("a"); await first.show("b"); await first.show("c");
  await first.back();
  // the page loads again in the same window: a new card-logic.js, the same sessionStorage
  const again = windowOn(session);
  assert.deepEqual(again.trail(), { steps: ["a", "b", "c"], at: 1 });
  await again.show("b");   // the reload shows the card the window stood on
  assert.equal(again.canBack(), true);
  assert.equal(again.canForward(), true);
  assert.equal(await again.forward(), true);
  assert.equal(again.page.shown, "c");
  // the Mac's narrow view is the phone page inside the board's window, with its storage:
  // it reads the steps the board took, and the board reads the ones it takes
  const narrow = windowOn(session);
  await narrow.show("d");
  assert.deepEqual(again.trail(), { steps: ["a", "b", "c", "d"], at: 3 });
  // another window has a sessionStorage of its own and starts with no steps
  const other = windowOn(storage());
  assert.deepEqual(other.trail(), { steps: [], at: -1 });
  await other.show("e");
  assert.deepEqual(again.trail(), { steps: ["a", "b", "c", "d"], at: 3 });
});

test("a window whose storage refuses keeps its steps in memory", async () => {
  const w = windowOn(refusing());
  await w.show("a"); await w.show("b");
  assert.deepEqual(w.trail(), { steps: ["a", "b"], at: 1 });
  assert.equal(await w.back(), true);
  assert.equal(w.page.shown, "a");
  assert.equal(await w.forward(), true);
  assert.equal(w.page.shown, "b");
});

test("steps read back from storage are checked before they are used", async () => {
  const parse = (text: string | null) => {
    const w = windowOn(storage());
    return JSON.parse(JSON.stringify(w.sandbox.cardTrailParse(text)));
  };
  assert.deepEqual(parse('{"steps":["a","b"],"at":1}'), { steps: ["a", "b"], at: 1 });
  assert.deepEqual(parse('{"steps":[],"at":-1}'), { steps: [], at: -1 });
  for (const bad of [null, "", "nonsense", "5", "[]", '{"steps":"a","at":0}', '{"steps":["a"],"at":1}',
    '{"steps":["a"],"at":-1}', '{"steps":[],"at":0}', '{"steps":["a",""],"at":0}', '{"steps":["a",3],"at":0}',
    '{"steps":["a"],"at":0.5}', '{"steps":["a"]}'])
    assert.equal(parse(bad), null, "taken as steps: " + bad);
  const long = JSON.stringify({ steps: Array.from({ length: 120 }, (_, i) => "m" + i), at: 110 });
  const cut = parse(long);
  assert.equal(cut.steps.length, 100);
  assert.equal(cut.steps[0], "m20");
  assert.equal(cut.at, 90);
  // a window whose storage holds something else starts afresh and writes its own over it
  const session = storage();
  session.held.set(KEY, "not steps");
  const w = windowOn(session);
  await w.show("a");
  assert.deepEqual(JSON.parse(session.held.get(KEY)!), { steps: ["a"], at: 0 });
});

test("the steps are kept in sessionStorage alone, and nothing is sent to the board", async () => {
  const session = storage();
  const w = windowOn(session);
  await w.show("a"); await w.show("b"); await w.back(); await w.forward();
  w.canBack(); w.canForward();
  assert.deepEqual([...session.held.keys()], [KEY]);
  assert.deepEqual(w.local, [], "nothing of the steps went to localStorage, which every window shares");
  assert.deepEqual(w.sent, [], "nothing was sent to the board");
});

test("the plain functions: adding a step and finding the next one", () => {
  const w = windowOn(storage());
  const add = (trail: { steps: string[]; at: number }, id: string, most?: number) =>
    JSON.parse(JSON.stringify(w.sandbox.cardTrailAdd(trail, id, most)));
  assert.deepEqual(add({ steps: [], at: -1 }, "a"), { steps: ["a"], at: 0 });
  assert.deepEqual(add({ steps: ["a", "b", "c"], at: 0 }, "d"), { steps: ["a", "d"], at: 1 });
  assert.deepEqual(add({ steps: ["a", "b", "c"], at: 2 }, "a"), { steps: ["a", "b", "c", "a"], at: 3 },
    "a card seen before is a new step, as a browser has it");
  assert.deepEqual(add({ steps: ["a", "b", "c"], at: 2 }, "d", 3), { steps: ["b", "c", "d"], at: 2 });
  const same = { steps: ["a", "b"], at: 1 };
  assert.equal(w.sandbox.cardTrailAdd(same, "b"), same, "the card stood on hands back the same steps");
  const find = w.sandbox.cardTrailFind;
  const all = () => true;
  assert.equal(find({ steps: [], at: -1 }, -1, all), -1);
  assert.equal(find({ steps: [], at: -1 }, 1, all), -1);
  assert.equal(find({ steps: ["a", "b", "c"], at: 1 }, -1, all), 0);
  assert.equal(find({ steps: ["a", "b", "c"], at: 1 }, 1, all), 2);
  assert.equal(find({ steps: ["a", "b", "c", "d"], at: 3 }, -1, (id: string) => id !== "c"), 1);
  assert.equal(find({ steps: ["b", "a", "b"], at: 2 }, -1, (id: string) => id !== "a"), -1);
});
