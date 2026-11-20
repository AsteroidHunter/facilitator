// Pinned tickets, the logic both pages share (card-logic.js) and the shape of both pages' sources, with
// no browser and no board: which cards the strip holds and in what order (the open project's pinned
// cards from any section, none in Done, the order they were pinned), which the sections keep, how a tap
// is held on screen until the board answers it, the bar's pin, where a pointer pressing a row's pin is
// found, and that the pages draw the strip as the approved mock has it (one place under the names, the
// thin line gone, the gap above it and the gap below it the one size) and add no keyboard shortcut.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const read = (name: string) => fs.readFileSync(path.join(ROOT, name), "utf8");
const LOGIC = read("card-logic.js"), MAC = read("index.html"), PHONE = read("m.html"), TOKENS = read("card-tokens.css");
const rule = (text: string, head: string) => {
  const at = text.indexOf(head);
  assert.ok(at >= 0, "no rule " + head);
  return text.slice(at + head.length, text.indexOf("}", at)).replace(/\s+/g, " ").trim();
};

type Sent = { url: string; init?: { method?: string } };
type Answer = { ok: boolean; status: number; json(): Promise<object> };
function logicWith(boxes: object[], { answer = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) }: { answer?: (url: string) => Promise<Answer> } = {}) {
  const sent: Sent[] = [], drawn: object[] = [], polls: number[] = [];
  const state: { boxes: any[]; now: number; fetchedAt: number } = { boxes, now: 1000, fetchedAt: Date.now() };
  // the page's globals, and card-logic.js's own functions once it has run in them
  const sandbox: Record<string, any> = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Object, Array, Set, Map, Math, JSON, parseFloat, String, Number,
    document: { createElement: () => ({ classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, style: {}, setAttribute() {}, addEventListener() {} }), body: {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (text: string) => String(text || "") },
    fetch: (url: string, init?: { method?: string }) => { sent.push({ url, init }); return answer(url); },
    els: {}, lastState: state, selectedId: null, activeProject: "lane", lastSel: {},
    apply: (s: object) => { drawn.push(s); },
    poll: () => { polls.push(1); },
    h: (_tag: string, cls = "") => ({ className: cls, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, style: {}, setAttribute() {}, addEventListener() {}, set innerHTML(v: string) { (this as any)._html = v; } }),
  };
  vm.createContext(sandbox);
  vm.runInContext(LOGIC, sandbox, { filename: "card-logic.js" });
  return { sandbox, state, sent, drawn, polls };
}
const card = (id: string, extra: object = {}) => ({ id, project: "lane", bucket: "meta", title: "card " + id, ball: "you", state: "yours",
  replies: 1, agentTs: 1, ts: 1, pending: 0, done: false, parked: false, docked: false, pinnedTs: 0, ...extra });
const ids = (list: { id: string }[]) => [...list].map(b => b.id);
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test("the strip holds the open project's pinned cards from every section, none in Done, in the order they were pinned", () => {
  const boxes = [
    card("plain"),
    card("late", { pinnedTs: 300 }),
    card("early", { pinnedTs: 100 }),
    card("docked", { pinnedTs: 200, docked: true, state: "yours" }),
    card("deferred", { pinnedTs: 250, parked: true, state: "parked" }),
    card("stale", { pinnedTs: 50, done: true, state: "done" }),
    card("other", { pinnedTs: 10, project: "elsewhere" }),
  ];
  const { sandbox, state } = logicWith(boxes);
  assert.deepEqual(ids(sandbox.pinnedPool(state)), ["early", "docked", "deferred", "late"], "oldest pin first, from every section");
  // the sections keep every card that is not in the strip, and a stale pin on a card in Done is not believed
  const lane = sandbox.poolOf(state, true);
  assert.deepEqual(ids(sandbox.unpinnedPool(lane)).sort(), ["plain", "stale"]);
  assert.equal(sandbox.pinnedAt(card("x", { pinnedTs: 7 })), 7);
  assert.equal(sandbox.pinnedAt({ id: "x" }), 0, "a reading with no pin at all, from an older board");
  assert.equal(sandbox.pinnedAt(card("x", { pinnedTs: -4 })), 0);
});

test("a section lists the cards the strip does not hold, so a card stands in one place", () => {
  const boxes = [card("a"), card("b", { pinnedTs: 5 }), card("c"), card("d", { pinnedTs: 6, docked: true })];
  const { sandbox, state } = logicWith(boxes);
  const doing = sandbox.viewPoolFor(state, "todo"), docked = sandbox.viewPoolFor(state, "docked");
  assert.deepEqual(ids(doing), ["a", "b", "c"], "the section's own pool is whole");
  assert.deepEqual(ids(sandbox.unpinnedPool(doing)), ["a", "c"]);
  assert.deepEqual(ids(docked), ["d"]);
  assert.deepEqual(ids(sandbox.unpinnedPool(docked)), [], "a section of pinned cards only is empty of rows");
  // the phone reads the strip off the pool it has already put in order
  assert.deepEqual(ids(sandbox.pinnedPool(state, sandbox.poolOf(state))), ["b", "d"]);
});

test("the arrows and a swipe walk the list as it shows: the strip first, from any section, then the section's other cards", () => {
  const boxes = [card("a"), card("b", { pinnedTs: 9 }), card("c"), card("d", { pinnedTs: 6, docked: true }), card("e"),
                 card("f", { pinnedTs: 7, project: "elsewhere" })];
  const { sandbox, state } = logicWith(boxes);
  const doing = sandbox.viewPoolFor(state, "todo");
  assert.deepEqual(ids(sandbox.walkOrder(state, doing)), ["d", "b", "a", "c", "e"], "the strip's rows, oldest pin first, then the list's");
  assert.deepEqual(ids(sandbox.walkOrder(state, sandbox.viewPoolFor(state, "docked"))), ["d", "b"], "every section walks the same strip");
  // with no pin the walk is the section as it always was
  const plain = logicWith([card("a"), card("b"), card("c")]);
  const pool = plain.sandbox.viewPoolFor(plain.state, "todo");
  assert.deepEqual(ids(plain.sandbox.walkOrder(plain.state, pool)), ids(pool));
  // the Mac's arrows, the phone's swipe and keys, and the phone's keys down the open list all walk it
  assert.match(MAC, /const pool = walkOrder\(st, viewPool\(st\)\);/);
  assert.match(PHONE, /const pool = lastState \? walkOrder\(lastState, navigationPool\(lastState\)\) : \[\];/);
  assert.match(PHONE, /const strip = document\.getElementById\("tikpins"\);\s*const rows = \[\.\.\.\(strip \? strip\.querySelectorAll\(":scope > \.trow"\) : \[\]\), \.\.\.drawerRows\(\)\];/);
});

test("a pin is shown on screen at once, sent once, and not taken back by a reading asked before the board answered", async () => {
  const { sandbox, state, sent, drawn } = logicWith([card("a"), card("b")]);
  sandbox.setPin("a", true);
  assert.deepEqual(sent.map(s => s.url), ["/pin?box=a&v=1"]);
  assert.equal(sent[0].init!.method, "POST");
  assert.ok(drawn.length >= 1, "the page was drawn again in the tap's own turn");
  assert.ok(state.boxes[0].pinnedTs > 0, "the card on screen is pinned before the board has said so");
  assert.deepEqual(ids(sandbox.pinnedPool(state)), ["a"]);
  assert.equal(sandbox.pinShown("a"), true);
  // a reading asked before the answer still says not pinned, and must not undo the tap
  const old = { boxes: [card("a"), card("b")], now: 1001, fetchedAt: Date.now() };
  sandbox.holdFlags(old);
  assert.ok(old.boxes[0].pinnedTs > 0, "the hold is laid under the older reading");
  await settle();
  // answered; a reading that carries the pin ends the hold, and a later one is the board's word
  const agreed = { boxes: [card("a", { pinnedTs: 1234 }), card("b")], now: 1002, fetchedAt: Date.now() + 10 };
  sandbox.holdFlags(agreed);
  assert.equal(agreed.boxes[0].pinnedTs, 1234, "the board's own time stands once it agrees");
  const later = { boxes: [card("a", { pinnedTs: 1234 }), card("b")], now: 1003, fetchedAt: Date.now() + 20 };
  sandbox.holdFlags(later);
  assert.equal(later.boxes[0].pinnedTs, 1234);
  assert.equal(vm.runInContext("Object.keys(pinHolds).length", sandbox), 0, "the hold is over");
});

test("a pin the board refuses goes back to the board's word", async () => {
  const { sandbox, state, polls } = logicWith([card("a")], { answer: async () => ({ ok: false, status: 409, json: async () => ({ error: "no" }) }) });
  sandbox.setPin("a", true);
  assert.ok(state.boxes[0].pinnedTs > 0);
  await settle();
  assert.equal(state.boxes[0].pinnedTs, 0, "the tap is taken back");
  assert.equal(vm.runInContext("Object.keys(pinHolds).length", sandbox), 0);
  assert.ok(polls.length >= 1, "and the board is asked again");
});

test("a second tap while the first is on its way is what goes, and a card in Done cannot be pinned", async () => {
  let release: (() => void) | undefined;
  const { sandbox, sent } = logicWith([card("a"), card("d", { done: true, state: "done" })], {
    answer: () => new Promise<Answer>(resolve => { release = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true }) }); }) });
  sandbox.setPin("a", true);
  sandbox.setPin("a", false);
  assert.equal(sent.length, 1, "one request out at a time");
  release!();
  await settle();
  assert.deepEqual(sent.map(s => s.url), ["/pin?box=a&v=1", "/pin?box=a&v=0"], "the last tap is sent when the first is home");
  sandbox.setPin("d", true);
  assert.equal(sent.length, 2, "nothing is sent for a card in Done");
  assert.equal(sandbox.pinShown("d"), false);
  sandbox.setPin("missing", true);
  assert.equal(sent.length, 2);
  // a tap that agrees with what is shown asks nothing
  sandbox.setPin("a", false);
  await settle();
});

test("the bar's pin is filled while the card is pinned, says what it does, and fades on a card in Done", () => {
  const { sandbox } = logicWith([]);
  const attrs: Record<string, string> = {}, tip: Record<string, string> = {}, classes = new Set<string>();
  const pin = { classList: { contains: (c: string) => classes.has(c), toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } },
    setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: (k: string) => { delete attrs[k]; }, getAttribute: (k: string) => attrs[k] ?? null, dataset: tip };
  const els = { pin } as object;
  sandbox.paintSectionChips(els, card("a"));
  assert.equal(classes.has("on"), false);
  assert.equal(attrs["aria-pressed"], undefined, "an unpinned card's button is as built");
  sandbox.paintSectionChips(els, card("a", { pinnedTs: 9 }));
  assert.equal(classes.has("on"), true, "pinned: drawn filled");
  assert.equal(attrs["aria-pressed"], "true");
  assert.equal(attrs["aria-label"], "unpin this card");
  assert.equal(tip.tip, "Unpin");
  sandbox.paintSectionChips(els, card("a"));
  assert.equal(classes.has("on"), false);
  assert.equal(attrs["aria-label"], "pin this card");
  assert.equal(tip.tip, "Pin");
  assert.equal(attrs["aria-disabled"], undefined);
  sandbox.paintSectionChips(els, card("a", { done: true, state: "done" }));
  assert.equal(attrs["aria-disabled"], "true", "a card in Done cannot be pinned");
  sandbox.paintSectionChips(els, card("a"));
  assert.equal(attrs["aria-disabled"], undefined);
});

test("a press on a row's pin is found by where the pin stands, one pin and its gap left of the time", () => {
  const { sandbox } = logicWith([]);
  const row = { querySelector: (sel: string) => sel === ".tage" ? { getBoundingClientRect: () => ({ left: 400, top: 100, bottom: 116 }) } : null };
  sandbox.getComputedStyle = () => ({ fontSize: "12.5px" });
  // the pin is 12.5px wide, .36 of that left of the time: it stands from 382.5 to 395.5, 7px more on each side hits it
  for (const x of [376, 383, 390, 394, 402]) assert.equal(sandbox.pinZone(row, x, 108), true, "x " + x);
  for (const x of [360, 370, 374]) assert.equal(sandbox.pinZone(row, x, 108), false, "x " + x + ", left of the pin and its slop");
  for (const x of [404, 420, 450]) assert.equal(sandbox.pinZone(row, x, 108), false, "x " + x + ", on the time itself");
  assert.equal(sandbox.pinZone(row, 390, 60), false, "above the row");
  assert.equal(sandbox.pinZone({ querySelector: () => null }, 390, 108), false, "a row with no time");
});

test("the pin drawing is the one Lucide pin in the bar, the menu and the row", () => {
  const { sandbox } = logicWith([]);
  const d = (text: string) => [...text.matchAll(/ d='([^']+)'| d="([^"]+)"/g)].map(m => m[1] || m[2]);
  const mask = TOKENS.match(/--pin-mask:url\("([^"]+)"\)/)![1].replace(/%3C/g, "<").replace(/%3E/g, ">").replace(/%23/g, "#");
  assert.deepEqual(d(mask), d(vm.runInContext("PIN_PATH", sandbox)), "the row's pin is the bar's");
  const icon = vm.runInContext("PIN_ICON", sandbox), off = vm.runInContext("PIN_OFF_ICON", sandbox);
  assert.match(icon, /<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"/);
  assert.notEqual(off, icon, "Unpin has its own drawing in the menu");
});

// ---- the pages ---------------------------------------------------------------------------
for (const [name, html] of [["the Mac board", MAC], ["the phone", PHONE]] as const) {
  test(`${name} has the strip in the list, before the sections, and no thin line under the names while it shows`, () => {
    assert.match(html, /<div id="tiklist"><div id="tikpins" aria-label="Pinned cards"><\/div><div id="tiksheet">/);
    assert.match(html, /#tikhead:has\(\+ #tiklist\.pins\)::after\{display:none\}/, "the line goes while the strip shows");
    assert.match(html, /#tikpins\{display:none\}/, "with no pin the list is as it was: the strip takes no room");
  });

  test(`${name}: the gap from the names to the strip and the gap from the strip to the list are the one size, 2.5 of a ticket gap`, () => {
    assert.match(html, /--pins-sep:calc\(var\(--tik-gap\) \* 2\.5\)/);
    const list = rule(html, "  #tiklist.pins{");
    // the strip starts a gap under the names' baseline: the names' foot is 8 under it, the holder's own gap and the
    // strip's air stand between, and nothing else is counted, so changing --pins-sep moves both gaps alike
    assert.match(list, /margin-top:calc\(var\(--pins-sep\) - 15(px| \* var\(--u\)) - var\(--pins-air\)\)/);
    const strip = rule(html, "  #tikpins.on{");
    assert.match(strip, /margin-bottom:calc\(var\(--pins-sep\) - var\(--pane-top\) - var\(--pins-air\)( - 1px)?\)/, "the list starts a gap under the strip's last row");
    // the row that is open rises a pixel, which the two gaps take back
    assert.match(html, /#tiklist\.pins:has\(> #tikpins > \.trow\.on:first-child\)\{margin-top:calc\(var\(--pins-sep\) - 14(px| \* var\(--u\)) - var\(--pins-air\)\)\}/);
    assert.match(html, /#tikpins > \.trow\.on:last-child\{margin-bottom:-1px\}/);
    assert.match(html, /#tiklist\.pins #tiksheet \.tikpane > \.trow\.on:first-child\{margin-top:1px\}/);
  });

  test(`${name}: the strip's rows are short, take one line and carry no agent`, () => {
    assert.match(html, /#tikpins \.trow\.short\{height:calc\((52 \* var\(--u\)|var\(--ch\)\*0\.072) ?\* ?\.62\)\}/);
    assert.match(html, /#tikpins \.trow\.short \.ttl\{-webkit-line-clamp:1; display:block; white-space:nowrap; text-overflow:ellipsis\}/);
    assert.match(html, /\.tikpane\.allpinned \.tempty\{display:none\}/, "a section of pinned cards says nothing of being empty");
  });

  test(`${name} adds no keyboard shortcut for pinning`, () => {
    assert.doesNotMatch(html, /\n  pin\(e[,)]/, "no action named pin in a shortcut table");
    assert.doesNotMatch(html, /action: "pin"|action === "pin"/);
    assert.doesNotMatch(LOGIC, /action: ?"pin"|action === "pin"|"pin":\s*\{/);
  });
}

test("the Mac board offers the pin on hover, in a right click menu and in the bar, and the phone in a long press and the bar", () => {
  assert.match(MAC, /<div id="pinmenu" class="qn-glass pinmenu" role="menu" aria-label="Pin"><\/div>/);
  assert.match(MAC, /list\?\.addEventListener\("contextmenu"/, "a right click on a ticket");
  assert.match(MAC, /function pinRowOf\(target\)\{[\s\S]*?donec/, "a card in Done offers nothing");
  assert.match(MAC, /const pin = pinChip\("pinbtn", b\.id\);/);
  assert.match(PHONE, /const pin = pinChip\("pinbtn", b\.id\);/);
  assert.match(PHONE, /const PIN_PRESS_MS = 480, PIN_SLOP = 10;/);
  assert.match(PHONE, /list\?\.addEventListener\("touchstart"/, "a finger held on a ticket");
  // the rows' pin is the time's ::before, and shows (fainter) under the pointer on the Mac only
  assert.match(TOKENS, /\.trow\.pinned \.tage::before, :where\(\.focus \.trow:hover:not\(\.donec\)\) \.tage::before\{/);
  assert.match(TOKENS, /--pin-op:\.75;/);
  assert.match(TOKENS, /:where\(\.focus \.trow:hover:not\(\.pinned\)\) \.tage\{--pin-now:calc\(var\(--pin-op\) \* \.55\)\}/);
});

test("the bar of each page seats the pin on the sun's left, a step further than the chips stand from each other", () => {
  assert.match(MAC, /grid-template-areas:"hist pin sun dock moon cross";/);
  assert.match(MAC, /grid-template-columns:minmax\(0, 1fr\) calc\(var\(--bar-sq\) \+ var\(--pin-room\)\) repeat\(4, var\(--bar-sq\)\);/);
  assert.match(MAC, /--pin-room:10px;/);
  assert.match(PHONE, /grid-template-areas:"hist pin sun dock moon cross";/);
  assert.match(PHONE, /grid-template-columns:minmax\(0, 1fr\) calc\(var\(--bar-sq\) \+ 10 \* var\(--u\)\) repeat\(4, var\(--bar-sq\)\);/);
  assert.match(rule(TOKENS, ".pinbtn{"), /grid-area:pin; justify-self:start;/);
  assert.match(rule(TOKENS, ".pinbtn svg{"), /width:calc\(var\(--chip-w\) - 1px\); height:calc\(var\(--chip-w\) - 1px\);/, "a pixel under the chips' marks");
  assert.equal(TOKENS.match(/#432BFF/gi), null, "no purple in the new styles");
});
