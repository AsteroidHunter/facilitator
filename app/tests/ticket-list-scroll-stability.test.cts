const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");

class FakeElement {
  declare tagName: string;
  declare className: string;
  declare dataset: Record<string, string>;
  declare style: Record<string, string>;
  declare children: FakeElement[];
  declare parentElement: FakeElement | null;
  declare scrollTop: number;
  declare scrollCalls: number;
  declare _textContent: string;
  constructor(tag: string, className = "", text = "") {
    this.tagName = tag.toUpperCase();
    this.className = className;
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.parentElement = null;
    this.scrollTop = 0;
    this.scrollCalls = 0;
    this._textContent = String(text ?? "");
  }

  get textContent() { return this._textContent; }
  set textContent(value: unknown) {
    this._textContent = String(value ?? "");
    this.children = [];
  }

  appendChild(child: FakeElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (...n: string[]) => { this.className = [...new Set([...names(), ...n])].join(" "); },
      remove: (...n: string[]) => { this.className = names().filter(x => !n.includes(x)).join(" "); },
      contains: (n: string) => names().includes(n),
    };
  }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling(): FakeElement | null { const kin = this.parentElement?.children; return kin ? kin[kin.indexOf(this) + 1] || null : null; }
  remove() {
    if (this.parentElement) this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
    this.parentElement = null;
  }
  insertBefore(child: FakeElement, ref: FakeElement | null) {
    child.remove();
    child.parentElement = this;
    if (ref) this.children.splice(this.children.indexOf(ref), 0, child); else this.children.push(child);
    return child;
  }
  replaceChild(next: FakeElement, prev: FakeElement) {
    this.children[this.children.indexOf(prev)] = next;
    next.parentElement = this; prev.parentElement = null;
    return prev;
  }

  prepend(child: FakeElement) {
    child.parentElement = this;
    this.children.unshift(child);
  }

  addEventListener() {}

  get offsetHeight() { return 40; }

  getBoundingClientRect() {
    const index = this.parentElement ? this.parentElement.children.indexOf(this) : 0;
    return { top: index * 40 - (this.parentElement?.scrollTop || 0) };
  }

  querySelector(selector: string) {
    if (selector !== ".trow.on") throw new Error(`unsupported selector: ${selector}`);
    return this.children.find(child => {
      const classes = child.className.split(/\s+/);
      return classes.includes("trow") && classes.includes("on");
    }) || null;
  }

  scrollIntoView() {
    if (!this.parentElement) return;
    this.parentElement.scrollCalls++;
    this.parentElement.scrollTop = this.parentElement.children.indexOf(this) * 40;
  }
}

// the painters write a row's time through clockText (card-logic.js), handed in by name like the rest. these
// rows hold ages and frames, which it writes as plain text; the clock is held in green-time-pages.test.cts
const CLOCK_TEXT = (el: { textContent: unknown }, text: string) => { el.textContent = text; };
function functionSource(html: string, name: string, nextName: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf(`\nfunction ${nextName}(`, start);
  assert.ok(start >= 0 && end > start, `${name} source was not found`);
  return html.slice(start, end);
}

// page.html is the document view and keeps its single-list renderCarousel, so it
// is exercised whole. index.html now draws each of the three sheet sections with
// paintTicketPane, which owns the scroll keep and the reveal guard, so that one
// function is exercised for the board.
function pageRendererFrom(html: string, clock: { now: number }) {
  const tiklist = new FakeElement("div");
  const chips = new FakeElement("div");
  const document = {
    getElementById(id: string) {
      if (id === "tiklist") return tiklist;
      if (id === "chips") return chips;
      throw new Error(`unexpected element id: ${id}`);
    },
  };
  const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);
  const DateStub = { now: () => clock.now };
  const source = functionSource(html, "renderCarousel", "ord");
  const renderCarousel = new Function(
    "document", "Date", "curWs", "poolOf", "viewFilter", "queueState",
    "cardState", "h", "seenReplies", "shortAge", "syncSpinner",
    "SPIN_FRAMES", "spinFrame", "activeProject", "curView", "paintViewTabs",
    "selectedId", "selectedTask", "testReady", "appendOmniRowArt",
    "spinNote", "spinGreen", "spinSeen", "greenBefore", "spinGlyph", "clockText", `${source}; return renderCarousel;`,
  )(
    document, DateStub, () => null, (state: { boxes: Partial<BoardBox>[] }) => state.boxes, () => true,
    () => "queued", () => "queued", h, {}, () => "1m", () => {},
    ["|", "/", "-", "\\"], 0, "facilitator", () => "todo", () => {},
    "m1", null, () => false, () => null, () => {}, new Map(), new Map(), null, () => "|", CLOCK_TEXT,
  );
  return { renderCarousel, tiklist };
}
function paneRendererFrom(html: string, clock: { now: number }) {
  const pane = new FakeElement("div");
  const h = (tag: string, className?: string, text?: string) => new FakeElement(tag, className, text);
  const DateStub = { now: () => clock.now };
  // the board's section repaints when the age a row shows turns, so its age
  // reads the test's clock the way card-logic.js's shortAge reads the page's
  const shortAge: (ts: number) => string = ts => {
    const sec = clock.now / 1000 - ts;
    return sec < 60 ? "now" : sec < 3600 ? Math.floor(sec / 60) + "m" : Math.floor(sec / 3600) + "h";
  };
  const source = functionSource(html, "paintTicketPane", "renderCarousel");
  const paintTicketPane = new Function(
    "Date", "queueState", "cardState", "h", "seenReplies", "shortAge", "ticketTs",
    "spinGlyph", "clockText", "curView", "selectedId", "selectedTask",
    "testReady", "appendOmniRowArt", "questionRows", "questionNode",
    "agentShown", "settledShown", `${source}; return paintTicketPane;`,
  )(
    DateStub, () => "queued", () => "queued", h, {}, shortAge, (b: Partial<BoardBox>) => b.agentTs || 0,
    () => "|", CLOCK_TEXT, () => "todo", "m1", null,
    () => false, () => null,
    // no question card among them: the row stands as it is
    () => new Map(), (row: unknown) => row, (shown: string | undefined, real: string | undefined) => shown ?? real ?? "",
    () => false,   // and no settled card
  );
  return { paintTicketPane, pane };
}

function pool(clock: { now: number }) {
  return Array.from({ length: 20 }, (_, index) => ({
    id: `m${index + 1}`, project: "facilitator", ball: "me", writing: false, bg: false,
    done: false, pending: 0, task: "", title: `Card ${index + 1}`, agentTs: clock.now / 1000 - 30,
  }));
}

test("page.html leaves manual ticket-list scrolling alone on a routine repaint", async () => {
  const html = await readFile(path.join(ROOT, "page.html"), "utf8");
  const clock = { now: 1_000_000 };
  const { renderCarousel, tiklist } = pageRendererFrom(html, clock);
  const state = { agents: { facilitator: { name: "facilitator", alive: true } }, boxes: pool(clock) };
  renderCarousel(state);
  assert.equal(tiklist.scrollCalls, 1, "the first render must reveal its selected row");
  tiklist.scrollCalls = 0;
  tiklist.scrollTop = 320;
  const firstSignature = tiklist.dataset.sig;
  clock.now += 61_000;
  renderCarousel(state);
  assert.notEqual(tiklist.dataset.sig, firstSignature, "the age boundary must force a repaint");
  assert.equal(tiklist.scrollCalls, 0, "a routine repaint must not reveal the selected row");
  assert.equal(tiklist.scrollTop, 320, "the user's list position must stay unchanged");
});

test("index.html keeps a section's scroll on a routine repaint and reveals only on select", async () => {
  const html = await readFile(path.join(ROOT, "index.html"), "utf8");
  const clock = { now: 1_000_000 };
  const { paintTicketPane, pane } = paneRendererFrom(html, clock);
  const state = { agents: { facilitator: { name: "facilitator", alive: true } } };
  const cards = pool(clock);   // one fixed pool, so advancing the clock crosses an age boundary
  paintTicketPane(pane, cards, "todo", state, "facilitator|true");
  assert.equal(pane.scrollCalls, 1, "the first render of a section reveals its selected row");
  pane.scrollCalls = 0;
  pane.scrollTop = 320;
  const firstSignature = pane.dataset.sig;
  const rows = [...pane.children];
  clock.now += 61_000;
  paintTicketPane(pane, cards, "todo", state, "facilitator|true");
  assert.equal(pane.dataset.sig, firstSignature, "an age turning over is not a change to the section's rows");
  assert.ok(pane.children.every((row, i) => row === rows[i]), "the rows are the very same nodes");
  assert.equal(pane.children[0].children[0].children.find(c => c.className === "tmeta")!.children[0].textContent, "1m", "the age is written in place");
  assert.equal(pane.scrollCalls, 0, "a routine repaint must not reveal the selected row");
  assert.equal(pane.scrollTop, 320, "the reader's scroll within the section is kept");
  // a title changing is a change: the section is drawn again, the scroll still kept and still no reveal
  cards[3].title = "Renamed";
  paintTicketPane(pane, cards, "todo", state, "facilitator|true");
  assert.notEqual(pane.dataset.sig, firstSignature, "a changed title draws its row again");
  assert.equal(pane.scrollCalls, 0, "a routine repaint must not reveal the selected row");
  assert.equal(pane.scrollTop, 320, "the reader's scroll within the section is kept");
});

for (const pageName of ["index.html", "page.html"]) {
  test(`${pageName} still reveals a row when the user explicitly selects it`, async () => {
    const html = await readFile(path.join(ROOT, pageName), "utf8");
    const source = functionSource(html, "select", "updatePwd");
    assert.match(source, /#tiklist \.trow\.on["']\)\?\.scrollIntoView\(\{ block: ["']nearest["'] \}\)/);
  });
}
