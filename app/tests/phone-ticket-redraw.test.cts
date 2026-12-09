// A tick of the work clock writes the minutes that turned in the tickets that work, and switches
// their colons, twice a second at most, while the list is on show. With nothing round the ticket to
// stop it, a change in one ticket laid out and painted the whole list, a 40 to 57ms frame on the
// Simulator, and the drawer's slides caught on it. Each ticket is contained in size and layout now,
// so a tick stays inside its own ticket. These checks read the page's sheets and run the real
// clock code; no browser, so they prove what is written and touched, not the frames a phone paints.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.join(__dirname, "..");
const HTML = readFileSync(path.join(ROOT, "m.html"), "utf8");
const TOKENS = readFileSync(path.join(ROOT, "card-tokens.css"), "utf8");
const LOGIC = readFileSync(path.join(ROOT, "card-logic.js"), "utf8");

// every rule of the phone page's sheets and the shared one, comments dropped
function rules(css: string){
  const out: PhoneTicketRedrawRule[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)){
    const selectors = m[1].trim();
    if (selectors.startsWith("@")) continue;
    const decls: Record<string, string> = {};
    for (const part of m[2].split(";")){
      const at = part.indexOf(":");
      if (at > 0) decls[part.slice(0, at).trim()] = part.slice(at + 1).replace(/\s+/g, " ").trim();
    }
    out.push({ selectors: selectors.split(",").map(s => s.replace(/\s+/g, " ").trim()), decls });
  }
  return out;
}
const PAGE = [...HTML.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
const ALL = [...rules(PAGE), ...rules(TOKENS)];
// the rule's subject, the last compound of a selector: the element it styles
const subject: (selector: string) => string = selector => selector.split(/\s*[>+~]\s*|\s+/).pop()!;
const isRow: (selector: string) => boolean = selector => { const s = subject(selector); return /(^|[^\w-])\.trow(?![\w-])/.test(s) && !s.includes("::"); };
const SIZING = /^(?:(?:min-|max-)?(?:height|width)|block-size|inline-size|aspect-ratio|flex(?:-basis|-grow|-shrink)?|align-self|display)$/;

test("a ticket is contained in size and layout, and never in paint", () => {
  const base = ALL.filter(r => r.selectors.length === 1 && r.selectors[0] === ".trow");
  assert.equal(base.length, 1, "one base ticket rule");
  assert.equal(base[0].decls.contain, "size layout");
  // a ticket far from where its section is scrolled (.far, phone-far-rows.test.cts) is the one
  // contained in nothing, for WebKit makes every contained box a layer of its own and each frame
  // that lays out the page walks them all. a tick still stays inside it: what it holds is not in
  // the page at all, so a write there lays out nothing
  const far = ALL.filter(r => r.selectors.length === 1 && r.selectors[0] === "#tickets .trow.far");
  assert.equal(far.length, 1, "one far ticket rule");
  assert.equal(far[0].decls.contain, "none");
  const inside = ALL.filter(r => r.selectors.includes("#tickets .trow.far > *"));
  assert.ok(inside.length === 1 && inside[0].decls.display === "none", "a far ticket's inside is in the page");
  // paint containment would clip the keyboard pick's glass and the folded
  // corner, which both draw past the ticket's edge
  for (const r of ALL) for (const s of r.selectors){
    if (!isRow(s) || !("contain" in r.decls) || r === base[0] || r === far[0]) continue;
    assert.fail(`${s} sets contain:${r.decls.contain}`);
  }
  assert.doesNotMatch(PAGE + TOKENS, /(?:^|[;{\s])contain\s*:\s*(?:strict|content|[^;}]*\bpaint\b)/);
});

test("nothing sizes a ticket by what it holds, so containing its size changes none", () => {
  const base = ALL.find(r => r.selectors.length === 1 && r.selectors[0] === ".trow")!;
  // a fixed height that does not grow or shrink in its column ...
  assert.equal(base.decls.height, "calc(52 * var(--u))");
  assert.equal(base.decls.flex, "none");
  // ... and the width of its section: a column whose rows stretch across it
  const pane = ALL.filter(r => r.selectors.some(s => subject(s) === ".tikpane"));
  assert.ok(pane.some(r => r.decls.display === "flex" && r.decls["flex-direction"] === "column"));
  for (const r of pane) assert.ok(!r.decls["align-items"] || /^(?:stretch|normal)$/.test(r.decls["align-items"]), "the section's rows must stretch");
  // the short row (20261119: the pinned strip's, and an answered question card's) is the one other size, as fixed as the base's: a share of it
  const short = ALL.filter(r => r.selectors.includes(".trow.short"));
  assert.equal(short.length, 1, "one short ticket rule");
  assert.deepEqual(Object.keys(short[0].decls).filter(p => SIZING.test(p)), ["height"]);
  assert.equal(short[0].decls.height, "calc(52 * var(--u) * .62)");
  // no other rule on a ticket sets a size, so none can come from its words
  for (const r of ALL) for (const s of r.selectors){
    if (!isRow(s) || r === base || r === short[0]) continue;
    const sized = Object.keys(r.decls).filter(p => SIZING.test(p));
    assert.deepEqual(sized, [], `${s} sizes a ticket`);
  }
});

// a ticket's age slot as little of a document as a clock needs: its text nodes and its colon, each
// logging the one write the clock makes to it (a text node's data, a colon's class), so what a tick
// writes is read off the log
type ClockLog = [string, string, unknown][];
class ClockPart {
  declare tag: string;
  declare id: string;
  declare log: ClockLog;
  declare held: string;
  declare parent: ClockPart | null;
  declare nodes: ClockPart[];
  declare classes: Set<string>;
  declare classList: { contains(name: string): boolean; toggle(name: string, force?: boolean): boolean };
  constructor(tag: string, id: string, log: ClockLog, data = "") {
    this.tag = tag; this.id = id; this.log = log; this.held = data; this.parent = null; this.nodes = []; this.classes = new Set();
    this.classList = {
      contains: name => this.classes.has(name),
      toggle: (name, force) => {
        const want = force === undefined ? !this.classes.has(name) : !!force;
        if (want) this.classes.add(name); else this.classes.delete(name);
        this.log.push([this.id, "colon." + name, want]);
        return want;
      },
    };
  }
  get data() { return this.held; }
  set data(value: string) { this.log.push([this.id, "digits", value]); this.held = value; }
  get isConnected() { return true; }
  get childNodes() { return this.nodes; }
  get firstElementChild(): ClockPart | null { return this.nodes.find(n => n.tag !== "#text") || null; }
  get previousSibling(): ClockPart | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at > 0 ? this.parent!.nodes[at - 1] : null; }
  get nextSibling(): ClockPart | null { const at = this.parent ? this.parent.nodes.indexOf(this) : -1; return at < 0 ? null : this.parent!.nodes[at + 1] || null; }
  get textContent(): string { return this.tag === "#text" ? this.held : this.nodes.map(n => n.textContent).join(""); }
  set textContent(value: string) {
    this.log.push([this.id, "age.textContent", value]);
    for (const n of this.nodes) n.parent = null;
    this.nodes = [];
    if (value !== "") this.appendChild(new ClockPart("#text", this.id, this.log, value));
  }
  appendChild(part: ClockPart) { part.parent = this; this.nodes.push(part); this.log.push([this.id, "age.appendChild", part.tag]); return part; }
}

// the list's work clock as it stands in card-logic.js, from its constants to the card's own clock, run on a clock
// of its own with one timeout kept; wake() runs that timeout half a second on, as the page would
function clockSandbox(log: ClockLog, boxes: { id: string; ts?: number }[], green: (b: { id: string }) => boolean, rows: unknown[]) {
  const from = LOGIC.indexOf("const CLOCK_BLINK_MS"), to = LOGIC.indexOf("// ---- the card's own clock");
  assert.ok(from > 0 && to > from, "the list's work clock code is where it was");
  const state = { now: 1_000_000, timer: null as (() => void) | null, waits: [] as number[] };
  const context = vm.createContext({
    Date: { now: () => state.now },
    setTimeout: (fn: () => void, ms: number) => { state.timer = fn; state.waits.push(ms); return 1; },
    clearTimeout() { state.timer = null; },
    lastState: { boxes },
    ticketGreen: green,
    h: (tag: string, _cls?: string, text?: string) => {
      const part = new ClockPart(tag, "colon", log); part.classes.add("colon");
      if (text) part.appendChild(new ClockPart("#text", "colon", log, text));
      return part;
    },
    document: {
      hidden: false,
      addEventListener() {},
      createTextNode: (text: string) => new ClockPart("#text", "text", log, text),
      querySelectorAll: (sel: string) => sel === "#tiklist .trow.working" ? rows : [],
      querySelector: (sel: string) => sel.startsWith("#tiklist .trow.working") ? rows[0] || null : null,
    },
  });
  vm.runInContext(LOGIC.slice(from, to), context);
  const wake = () => { const fn = state.timer; assert.ok(fn, "the clock keeps a timeout"); state.timer = null; state.now += 500; fn(); };
  return { context, state, wake };
}

test("a clock tick writes only the minutes that turned in its own ticket's age slot, and the colon's class", () => {
  const log: ClockLog = [];
  const ticket = (id: string) => {
    const age = new ClockPart("span", id, log);
    return new Proxy<PhoneTicketRedrawRow>({ dataset: new Proxy<PhoneTicketRedrawSlot>({ id }, { set(o, k, v){ log.push([id, "dataset." + String(k), v]); o[k] = v; return true; } }),
      querySelector: sel => sel === ".tage" ? age : null, age },
      { set(o, k, v){ log.push([id, "row." + String(k), v]); o[k] = v; return true; } });
  };
  const rows = [ticket("a"), ticket("b")];
  const { context, state, wake } = clockSandbox(log, [{ id: "a", ts: 990 }, { id: "b" }, { id: "c", ts: 10 }], b => b.id !== "c", rows);
  vm.runInContext("syncSpinner()", context);
  assert.ok(state.timer, "the timer runs while a ticket works");
  assert.equal(rows[0].age.textContent, "0:00", "the first draw writes the clock from 0:00");
  assert.equal(rows[1].age.textContent, "0:00");
  assert.ok(state.waits.every(ms => ms > 0 && ms <= 500), "the wake is the next half second of the wall clock");
  log.length = 0;
  for (let i = 0; i < 125; i++) wake();   // 62.5 seconds on
  for (const [id, where, value] of log) {
    assert.ok(where === "digits" || where === "colon.off", `a tick wrote ${where} on ticket ${id}`);
    if (where === "digits") assert.equal(value, "01", "only the minutes that turned are written");
  }
  assert.equal(log.filter(w => w[1] === "digits").length, 2, "one write for each ticket, when its minute turned");
  assert.equal(rows[0].age.textContent, "0:01");
  assert.equal(rows[1].age.textContent, "0:01");
  assert.ok((rows[0].age as ClockPart).firstElementChild!.classes.has("colon"), "the colon stays the one element, switched by its class");
});

test("a clock tick stamps the working tickets and asks no other card of the board whether it works", () => {
  const log: ClockLog = [];
  const age = new ClockPart("span", "a", log);
  const rows = [{ dataset: { id: "a" }, querySelector: (sel: string) => sel === ".tage" ? age : null }];
  // a board of many cards, one of them working
  const boxes = [{ id: "a", ts: 990 }, ...Array.from({ length: 1000 }, (_, i) => ({ id: "c" + i, ts: 10 }))];
  let asked = 0;
  const { context, wake } = clockSandbox(log, boxes, b => { asked++; return b.id === "a"; }, rows);
  vm.runInContext("syncSpinner()", context);
  assert.equal(asked, boxes.length, "the draw no longer forgets the cards that stopped working");
  asked = 0;
  const seen = new Set<string>([age.textContent]);
  for (let i = 0; i < 250; i++){ wake(); seen.add(age.textContent); }
  assert.equal(asked, 0, "a clock tick walked the board's cards");
  assert.deepEqual([...seen], ["0:00", "0:01", "0:02"], "the working ticket's clock moved on by itself, from 0:00");
});

// the phone toggles the paused look in place, by the row's marks (ROW_MARKS, one bit each, in this order): a
// card a handoff pauses stays a working ticket, so the new bit goes at the end and every earlier bit keeps its place
test("the paused mark is the last of the row's marks, so every other mark keeps its bit, and it is only a working ticket's", () => {
  const marks = /const ROW_MARKS = \[([^\]]*)\]/.exec(HTML);
  assert.ok(marks, "the phone's row marks were not found");
  assert.deepEqual(marks![1].split(",").map(n => n.trim().replace(/"/g, "")),
    ["working", "seen", "yours", "queuedc", "donec", "testc", "settled", "pendc", "failc", "paused"]);
  assert.match(HTML, /const ROW_PAUSED = 1 << 9;/, "the bit is the tenth");
  assert.match(HTML, /\(busy && \(b\.greenPaused \|\| 0\) > 0 \? ROW_PAUSED : 0\)/, "set for a working card the board says is paused");
  // setRowMarks writes each mark as a class of the row, so a toggled bit is a class toggled on the same node
  assert.match(HTML, /for \(let i = 0; i < ROW_MARKS\.length; i\+\+\) row\.classList\.toggle\(ROW_MARKS\[i\], \(marks & \(1 << i\)\) !== 0\);/);
});
