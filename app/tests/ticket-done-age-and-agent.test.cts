// A ticket's right column, checked without a browser on every surface that draws
// it: the desktop board (index.html), the phone's drawer (m.html) and the typed
// page (page.html). Each surface's real row painter is run over a small pool, the
// way tests/ticket-unfold.test.cjs runs them, with the card logic the pages load
// and card-logic.js's own shortAge. Nothing here renders a pixel.
//
// the top is the card's age, counted from agentTs (when its agent last wrote to
// it, a progress note included) for a done card exactly as for any other, never
// the word "done". the bottom of the typed page's ticket is the agent: the card's own
// `agent` when an agent has answered it, else the lane's live agent, else "offline".
// the desktop board's and the phone's tickets name no agent (20261130), so there
// the column is the age alone.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const HTML = { desktop: read("index.html"), phone: read("m.html"), page: read("page.html") };

// ---- a small document -------------------------------------------------------------
class FakeElement {
  declare tagName: string;
  declare className: string;
  declare dataset: Record<string, string>;
  declare style: Record<string, string>;
  declare children: FakeElement[];
  declare parentElement: FakeElement | null;
  declare scrollTop: number;
  declare _text: string;
  declare classList: TicketRowClassList;
  constructor(tag: string, className = "", text = "") {
    this.tagName = String(tag).toUpperCase();
    this.className = className || "";
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parentElement = null;
    this.scrollTop = 0;
    this._text = String(text ?? "");
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      add: (...n) => { this.className = [...new Set([...names(), ...n])].join(" "); },
      contains: n => names().includes(n),
      toggle: (n, force) => {
        const want = force === undefined ? !names().includes(n) : !!force;
        this.className = (want ? [...new Set([...names(), n])] : names().filter(x => x !== n)).join(" ");
        return want;
      },
    };
  }
  get textContent() { return this._text; }
  set textContent(v: unknown) { this._text = String(v ?? ""); this.children = []; }
  appendChild(child: FakeElement) { child.parentElement = this; this.children.push(child); return child; }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling(): FakeElement | null {
    const at = this.parentElement ? this.parentElement.children.indexOf(this) : -1;
    return at < 0 ? null : this.parentElement!.children[at + 1] || null;
  }
  insertBefore(child: FakeElement, ref: FakeElement | null) {
    child.parentElement = this;
    const at = ref ? this.children.indexOf(ref) : -1;
    if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  setAttribute() {}
  addEventListener() {}
  get offsetHeight() { return 64; }
  getBoundingClientRect() {
    const top = (this.parentElement ? this.parentElement.children.indexOf(this) : 0) * 72;
    return { left: 0, right: 300, width: 300, top, bottom: top + 64, height: 64 };
  }
  querySelector(selector: string) {
    if (selector !== ".trow.on") throw new Error(`unsupported selector: ${selector}`);
    return this.children.find(c => c.classList.contains("trow") && c.classList.contains("on")) || null;
  }
  scrollIntoView() {}
}
const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);
const noop = () => {};

const sandbox: TicketLogicSandbox = {
  document: { createElement: tag => new FakeElement(tag), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: new FakeElement("body") },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {}, getComputedStyle: () => ({ getPropertyValue: () => " 16px" }),
  fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }), poll: noop,
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(read("card-logic.js"), sandbox);
const { cardState, queueState, testReady, appendOmniRowArt, shortAge, ticketTs } = sandbox;

// the painters write a row's time through clockText (card-logic.js), handed in by name like the rest. these
// rows hold ages and frames, which it writes as plain text; the clock is held in green-time-pages.test.cts
const CLOCK_TEXT = (el: { textContent: unknown }, text: string) => { el.textContent = text; };
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}

// each surface's painter, handed one pool, the view it is drawing and the
// board's agents, answers with the rows it drew
const SPIN = ["|", "/", "-", "\\"];
const PAINT = {
  desktop: (pool: Partial<BoardBox>[], view: string, agents: Record<string, LaneAgent>) => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "curView", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
      "select", "onFold", "unfoldTicket", "questionRows", "questionNode",
      "agentShown", "settledShown", `${functionSource(HTML.desktop, "paintTicketPane", "renderCarousel")}; return paintTicketPane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, () => view, "none", null, testReady,
      appendOmniRowArt, noop, noop, noop, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    const pane = new FakeElement("div");
    paint(pane, pool, view);
    return pane.children;
  },
  phone: (pool: Partial<BoardBox>[], view: string, agents: Record<string, LaneAgent>) => {
    const paint = new Function("queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
      "spinGlyph", "clockText", "selectedId", "testReady", "appendOmniRowArt", "omniRowFace",
      "select", "closeDrawer", "onFold", "unfoldTicket", "homeOpen", "setHome", "drawerOpen", "questionRows", "questionNode",
      "agentShown", "settledShown", `${functionSource(HTML.phone, "paintPhonePane", "renderTickets")}; return paintPhonePane;`,
    )(queueState, cardState, h, {}, shortAge, ticketTs, () => SPIN[0], CLOCK_TEXT, "none", testReady, appendOmniRowArt, noop,
      noop, noop, noop, noop, false, noop, () => false, sandbox.questionRows, sandbox.questionNode, sandbox.agentShown, sandbox.settledShown);
    const pane = new FakeElement("div");
    paint(pane, pool, view, noop);
    return pane.children;
  },
  page: (pool: Partial<BoardBox>[], view: string, agents: Record<string, LaneAgent>) => {
    const tiklist = new FakeElement("div"), chips = new FakeElement("div");
    const document: { getElementById(id: "tiklist" | "chips"): FakeElement } = { getElementById: id => ({ tiklist, chips })[id] };
    const render = new Function("document", "Date", "curWs", "poolOf", "viewFilter", "queueState",
      "cardState", "h", "seenReplies", "shortAge", "syncSpinner", "SPIN_FRAMES", "spinFrame", "activeProject",
      "curView", "paintViewTabs", "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
      "select", "onFold", "unfoldTicket",
      "spinNote", "spinGreen", "spinSeen", "greenBefore", "spinGlyph", "clockText", `${functionSource(HTML.page, "renderCarousel", "ord")}; return renderCarousel;`,
    )(document, Date, () => null, (state: { boxes: Partial<BoardBox>[] }) => state.boxes, () => true, queueState, cardState, h, {},
      shortAge, noop, SPIN, 0, "lane", () => view, noop, "none", null, testReady, appendOmniRowArt,
      noop, noop, noop, () => {}, new Map(), new Map(), null, () => SPIN[0], CLOCK_TEXT);
    render({ agents, boxes: pool });
    return tiklist.children;
  },
};

// the first element with this class at or under a node
const find = (node: FakeElement, cls: string): FakeElement | null => {
  if (node.className.split(/\s+/).includes(cls)) return node;
  for (const child of node.children) { const hit = find(child, cls); if (hit) return hit; }
  return null;
};
const ticket = (where: keyof typeof PAINT, pool: Partial<BoardBox>[], view: string, agents: Record<string, LaneAgent>, id: string) => {
  const row = PAINT[where](pool, view, agents).find(r => r.dataset.id === id);
  assert.ok(row, `${where}: card ${id} is not in the ${view} list`);
  const tag = find(row, "teng");
  return { age: find(row, "tage")!.textContent, agent: tag ? tag.textContent : null };
};

const NOW = Date.now() / 1000;
const live: (name: string) => Record<string, LaneAgent> = name => ({ lane: { name, alive: true } });
const card: (extra?: Partial<BoardBox>) => Partial<BoardBox> = extra => ({ id: "m1", title: "A card", project: "lane", bg: false, task: "", ball: "you",
  replies: 1, pending: 0, agentTs: NOW - 401 * 86400, state: "yours", ...extra });
const done: (extra?: Partial<BoardBox>) => Partial<BoardBox> = extra => card({ done: true, state: "done", ...extra });

for (const where of Object.keys(PAINT) as (keyof typeof PAINT)[]) {
  test(`${where}: a done card shows its age like any other, never the word done`, () => {
    assert.equal(ticket(where, [done()], "done", live("opus"), "m1").age, "401d");
    assert.equal(ticket(where, [card()], "todo", live("opus"), "m1").age, "401d");
    assert.equal(ticket(where, [done({ agentTs: NOW - 3 * 3600 - 5 })], "done", live("opus"), "m1").age, "3h");
    assert.equal(ticket(where, [done({ agentTs: NOW - 120 })], "done", live("opus"), "m1").age, "2m");
  });

  test(`${where}: a done card no agent ever wrote to shows no age, as any other card would`, () => {
    assert.equal(ticket(where, [done({ agentTs: 0 })], "done", live("opus"), "m1").age, "");
    assert.equal(ticket(where, [card({ agentTs: 0 })], "todo", live("opus"), "m1").age, "");
  });

  // the typed page still names the agent that answered each card; the board's and the phone's tickets do not
  const named = where === "page";
  test(`${where}: ${named ? "each ticket names the agent that answered its card" : "no ticket names an agent"}`, () => {
    const pool = [done({ id: "m1", agent: "astra" }), done({ id: "m2", agent: "opus" })];
    assert.equal(ticket(where, pool, "done", live("sonnet"), "m1").agent, named ? "astra" : null);
    assert.equal(ticket(where, pool, "done", live("sonnet"), "m2").agent, named ? "opus" : null);
    assert.equal(ticket(where, [card({ agent: "astra" })], "todo", live("opus"), "m1").agent, named ? "astra" : null);
  });

  test(`${where}: ${named ? "a card no agent has answered keeps the lane's agent, or offline" : "a card no agent has answered, or a lane offline, shows no agent either"}`, () => {
    assert.equal(ticket(where, [done()], "done", live("opus"), "m1").agent, named ? "opus" : null);
    assert.equal(ticket(where, [done({ agent: "" })], "done", live("opus"), "m1").agent, named ? "opus" : null);
    assert.equal(ticket(where, [done()], "done", { lane: { name: "opus", alive: false } }, "m1").agent, named ? "offline" : null);
    assert.equal(ticket(where, [done()], "done", {}, "m1").agent, named ? "" : null);
  });

  test(`${where}: ${named ? "a card's own agent shows even while the lane is offline" : "a card's own agent is not shown while the lane is offline either"}`, () => {
    assert.equal(ticket(where, [done({ agent: "sonnet" })], "done", { lane: { name: "opus", alive: false } }, "m1").agent, named ? "sonnet" : null);
  });
}

test("the phone and the typed page draw the same age as the desktop for the same cards, and the phone the same column as the desktop", () => {
  const pool = [done({ id: "m1", agent: "astra" }), done({ id: "m2" }), done({ id: "m3", agentTs: 0, agent: "opus" })];
  const column: (where: keyof typeof PAINT) => ReturnType<typeof ticket>[] = where => pool.map(b => ticket(where, pool, "done", live("sonnet"), b.id!));
  assert.deepEqual(column("phone"), column("desktop"));
  assert.deepEqual(column("page").map(t => t.age), column("desktop").map(t => t.age));
});
