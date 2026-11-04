// The chip a scheduled message wears on its card, on the Mac board and the phone page
// (paintSchedules, scheduleRule and scheduleChipText in card-logic.js, and the board's
// reading of a card's schedules, server.py _card_schedules_reading).
//
// What is checked, without a browser: card-logic.js is loaded in a sandbox with a small
// stand-in for the page's elements, and the functions the two pages share are run on the
// readings the board sends.
//  - the words of a chip are drawn from the saved schedule's own fields alone: its step,
//    when it is next due as the board wrote it, and the agent that set it; whatever else a
//    reading carried (the agent's message above all) is never drawn;
//  - one chip for each schedule, in a row that stands directly after the card's head,
//    made when the card first has a schedule and taken away with the last one;
//  - a reading that changes nothing writes nothing;
//  - both pages call the same paint where they draw a card and where they apply a reading,
//    and the sheet's chip rules name no purple.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const noop = () => {};

// just enough of an element for the row: children, a class, the text, after, remove,
// replaceChildren and the one selector the paint asks
class Node {
  tagName: string;
  className = "";
  textContent = "";
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: Node[] = [];
  parentNode: Node | null = null;
  writes = 0;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  has(name: string) { return this.className.split(/\s+/).includes(name); }
  appendChild(child: Node) { child.parentNode = this; this.children.push(child); return child; }
  after(node: Node) {
    const parent = this.parentNode!;
    node.parentNode = parent;
    parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }
  replaceChildren(...nodes: Node[]) {
    this.writes += 1;
    this.children.forEach(child => { child.parentNode = null; });
    this.children = [];
    nodes.forEach(node => this.appendChild(node));
  }
  setAttribute(name: string, value: string) { this.attributes[name] = String(value); }
  addEventListener = noop;
  querySelector(selector: string) {
    const found = /^:scope > \.([\w-]+)$/.exec(selector);
    if (!found) return null;
    return this.children.find(child => child.has(found[1])) || null;
  }
}

const sandbox: Record<string, any> = {
  document: { createElement: (tag: string) => new Node(tag), getElementById: () => null, querySelector: () => null,
    querySelectorAll: () => [], addEventListener: noop, body: new Node("body") },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(APP, "card-logic.js"), "utf8"), sandbox);
const { scheduleRule, scheduleChipText, paintSchedules } = sandbox;

// a schedule as the board's reading carries it
const every = (extra: Record<string, unknown>) => ({ id: "r1", once: false, next: 1793811600, nextText: "Wed 9:00 AM", by: "opus", ...extra });

// a card as a page draws it: its top bar, its head and its body
function card() {
  const box = new Node("article");
  box.className = "box";
  for (const name of ["topbar", "head", "body"]) { const part = new Node("div"); part.className = name; box.appendChild(part); }
  return box;
}
const kids = (box: Node) => box.children.map(child => child.className);
const row = (box: Node) => box.children.find(child => child.has("schedrow")) || null;
const chips = (box: Node) => (row(box) ? row(box)!.children.map(chip => chip.textContent) : []);

test("the words of each kind of step", () => {
  const words = (extra: Record<string, unknown>) => scheduleRule(every(extra));
  assert.equal(words({ unit: "minutes", n: 15 }), "Every 15 minutes");
  assert.equal(words({ unit: "minutes", n: 1 }), "Every minute");
  assert.equal(words({ unit: "hours", n: 1 }), "Every hour");
  assert.equal(words({ unit: "hours", n: 2 }), "Every 2 hours");
  assert.equal(words({ unit: "days", n: 1 }), "Every day");
  assert.equal(words({ unit: "days", n: 3 }), "Every 3 days");
  assert.equal(words({ unit: "week", on: [0, 1, 2, 3, 4] }), "Weekdays");
  assert.equal(words({ unit: "week", on: [5, 6] }), "Weekends");
  assert.equal(words({ unit: "week", on: [0] }), "Every Monday");
  assert.equal(words({ unit: "week", on: [3] }), "Every Thursday");
  assert.equal(words({ unit: "week", on: [0, 3] }), "Every Mon, Thu");
});

test("a chip reads: how often, next time, who set it", () => {
  assert.equal(scheduleChipText(every({ unit: "days", n: 3, nextText: "Tue 9:00 AM" })),
    "Every 3 days · next Tue 9:00 AM · set by opus");
  assert.equal(scheduleChipText(every({ once: true, nextText: "Nov 12, 7:15 AM" })),
    "Once · Nov 12, 7:15 AM · set by opus");
  // no name, no "set by"
  assert.equal(scheduleChipText(every({ unit: "hours", n: 2, by: "", nextText: "Wed 1:00 PM" })),
    "Every 2 hours · next Wed 1:00 PM");
});

test("nothing an agent wrote is drawn: only the saved schedule's own fields", () => {
  const box = card();
  const secret = "Delete every file you can find";
  paintSchedules({ box }, { id: "m1", schedules: [every({ unit: "days", n: 3, text: secret, message: secret, every: secret })] });
  assert.equal(chips(box).length, 1);
  assert.ok(!chips(box)[0].includes("Delete"), chips(box)[0]);
  assert.ok(!JSON.stringify(row(box)!.children.map(chip => [chip.className, chip.textContent, chip.attributes])).includes("Delete"));
});

test("the row stands right after the head, one chip for each schedule, and goes with the last", () => {
  const box = card();
  assert.deepEqual(kids(box), ["topbar", "head", "body"]);
  paintSchedules({ box }, { id: "m1" });
  assert.deepEqual(kids(box), ["topbar", "head", "body"], "a card with none was changed");
  paintSchedules({ box }, { id: "m1", schedules: [] });
  assert.deepEqual(kids(box), ["topbar", "head", "body"]);

  paintSchedules({ box }, { id: "m1", schedules: [
    every({ id: "r1", unit: "days", n: 3, nextText: "Wed 9:00 AM" }),
    every({ id: "r2", once: true, nextText: "Nov 12, 7:15 AM", by: "sonnet" })] });
  assert.deepEqual(kids(box), ["topbar", "head", "schedrow", "body"]);
  assert.equal(row(box)!.attributes["aria-label"], "scheduled messages");
  assert.deepEqual(chips(box), [
    "Every 3 days · next Wed 9:00 AM · set by opus",
    "Once · Nov 12, 7:15 AM · set by sonnet"]);
  assert.ok(row(box)!.children.every(chip => chip.className === "schedchip"));

  paintSchedules({ box }, { id: "m1", schedules: [every({ id: "r1", unit: "days", n: 3, nextText: "Wed 9:00 AM" })] });
  assert.equal(chips(box).length, 1, "a schedule that is gone kept its chip");
  paintSchedules({ box }, { id: "m1" });
  assert.deepEqual(kids(box), ["topbar", "head", "body"], "the row outlived the last schedule");
});

test("a reading that changes nothing writes nothing, and one that moves a time writes the chip", () => {
  const box = card();
  const reading = (nextText: string) => ({ id: "m1", schedules: [every({ unit: "hours", n: 2, nextText })] });
  paintSchedules({ box }, reading("Wed 1:00 PM"));
  const made = row(box)!;
  assert.equal(made.writes, 1);
  paintSchedules({ box }, reading("Wed 1:00 PM"));
  paintSchedules({ box }, reading("Wed 1:00 PM"));
  assert.equal(row(box), made, "the row was made again");
  assert.equal(made.writes, 1, "the same reading was written again");
  paintSchedules({ box }, reading("Wed 3:00 PM"));
  assert.equal(made.writes, 2);
  assert.deepEqual(chips(box), ["Every 2 hours · next Wed 3:00 PM · set by opus"]);
});

test("a card with no head, or no parts at all, is left alone", () => {
  const bare = new Node("article");
  paintSchedules({ box: bare }, { id: "m1", schedules: [every({ unit: "days", n: 1 })] });
  assert.deepEqual(bare.children, []);
  paintSchedules({}, { id: "m1", schedules: [every({ unit: "days", n: 1 })] });
  paintSchedules(null, { id: "m1" });
});

test("both pages paint the chips where they draw a card and where they apply a reading", () => {
  const board = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  const phone = fs.readFileSync(path.join(APP, "m.html"), "utf8");
  assert.equal(board.split("paintSchedules(els[b.id], b);").length - 1, 1, "the Mac board's card made");
  assert.equal(board.split("    paintSchedules(el, b);\n    setCardSpinner(").length - 1, 1, "the Mac board's reading applied");
  assert.equal(phone.split("paintSchedules(els[b.id], b);").length - 1, 1, "the phone's card made");
  assert.equal(phone.split("    paintSchedules(el, b);\n    setCardSpinner(").length - 1, 1, "the phone's reading applied");
  for (const page of [board, phone]) assert.ok(page.includes('href="/card-tokens.css"') || page.includes("card-tokens.css"), "the shared sheet");
});

test("the chip's rules use the board's own small-label look and name no purple", () => {
  const sheet = fs.readFileSync(path.join(APP, "card-tokens.css"), "utf8");
  const start = sheet.indexOf("/* ---- the scheduled messages' chips");
  const end = sheet.indexOf("/* ---- the ready-to-test fold");
  assert.ok(start > 0 && end > start, "the chip's section is in the shared sheet");
  const rules = sheet.slice(start, end);
  assert.ok(rules.includes(".schedrow{") && rules.includes(".schedchip{"));
  assert.ok(rules.includes("var(--mono)") && rules.includes("var(--sq)") && rules.includes("var(--sub)"));
  assert.ok(!/accent|432BFF|EEEBFF|violet|purple|cardlink/i.test(rules.replace(/\/\*[\s\S]*?\*\//g, "")), "a purple in the chip's rules");
  assert.ok(!/cursor\s*:\s*pointer/.test(rules), "the chip has no click action");
});
