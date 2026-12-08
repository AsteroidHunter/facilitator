// A message sent while its files are still going up, and the drafts the phone and the Mac board
// show each other (card-logic.js: the sends that wait on their files, and "the draft on the board").
// Two devices, a phone and a Mac board, each load the real card-logic.js into a sandbox of their own
// with their own localStorage, their own clock and timers and their own upload requests (answered by
// hand), and one board between them that keeps what server.py keeps for GET /drafts and POST /draft
// and lands a send once under its operation id. The Mac's send, its release, its cross and the
// mark's press are the real code cut out of index.html, and the phone's are cut out of m.html, so a
// press here is a press of the page. Pinned: a message sent while a file is still going leaves the
// box and the draft at once and clears the draft on the other device; the words of a message in the
// outbox are no draft on either device, on the board, or after a reload, so the other device cannot
// send them a second time; the message lands once, with its file; and the cross on a message that
// did not go puts its words back in the box as a draft like any other, which the other device is
// offered and sends. No browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const { outgoing, withWords, dictated }: ComposeFormatApi = require("../compose-format.js");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const LOGIC = read("card-logic.js"), DESK = read("index.html"), PHONE = read("m.html");
const noop = () => {};
const CARD = "c1";
const START = 1_800_000_000_000;

// ---- the page's own code, cut out of the page that ships it ------------------------------------
function cut(source: string, header: string, end = "\n}\n") {
  const from = source.indexOf(header);
  assert.ok(from >= 0, `the page must ship ${header}`);
  return source.slice(from, source.indexOf(end, from) + end.length);
}
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}

// ---- a small stand-in for the parts of the page the tray and the sent panel touch ---------------
class Classes {
  declare set: Set<string>;
  constructor() { this.set = new Set(); }
  add(...names: string[]) { for (const n of names) this.set.add(n); }
  remove(...names: string[]) { for (const n of names) this.set.delete(n); }
  contains(name: string) { return this.set.has(name); }
  toggle(name: string, on?: boolean) { const want = on === undefined ? !this.set.has(name) : !!on; if (want) this.set.add(name); else this.set.delete(name); return want; }
}
class Node {
  declare tag: string;
  declare children: Node[];
  declare parent: Node | null;
  declare style: Record<string, string>;
  declare attrs: Record<string, string>;
  declare classList: Classes;
  declare textContent: string;
  declare dataset: Record<string, string>;
  constructor(tag: string) { this.tag = tag; this.children = []; this.parent = null; this.style = {}; this.attrs = {}; this.dataset = {}; this.classList = new Classes(); this.textContent = ""; }
  set className(value: unknown) { this.classList.set = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.set].join(" "); }
  append(...kids: Node[]) { for (const kid of kids) { kid.remove(); kid.parent = this; this.children.push(kid); } }
  appendChild(kid: Node) { this.append(kid); return kid; }
  insertBefore(kid: Node, before: Node) { kid.remove(); kid.parent = this; this.children.splice(this.children.indexOf(before), 0, kid); return kid; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); this.parent = null; }
  setAttribute(name: string, value: unknown) { this.attrs[name] = String(value); }
  addEventListener() {}
  set innerHTML(html: string) {
    this.children = [];
    for (const m of String(html).matchAll(/<circle class="(\w+)"/g)) { const c = new Node("circle"); c.className = m[1]; this.append(c); }
  }
  all(cls: string, out: Node[] = []) { for (const c of this.children) { if (c.classList.contains(cls)) out.push(c); c.all(cls, out); } return out; }
  querySelector(sel: string) { return this.all(sel.slice(1))[0] || null; }
  querySelectorAll(sel: string) { return this.all(sel.slice(1)); }
  animate() { return { finished: Promise.resolve(), cancel() {} }; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 64, height: 64 }; }
  get offsetHeight() { return 72; }
}
// an upload request, answered by hand
class XHR {
  declare upload: Record<string, (event: { loaded: number; total: number; lengthComputable: boolean }) => void>;
  declare url: string;
  declare body: { size: number };
  declare aborted: boolean;
  declare status: number;
  declare responseText: string;
  declare onload: () => void;
  declare onerror: () => void;
  constructor(all: XHR[]) { this.upload = {}; all.push(this); }
  open(_method: string, url: string) { this.url = url; }
  send(body: { size: number }) { this.body = body; }
  abort() { this.aborted = true; }
  reply(status: number, body: unknown) { this.status = status; this.responseText = JSON.stringify(body); this.onload(); }
}
const file = (name: string, size: number, type = "") => ({ name, size, type, slice(from: number, to: number) { return { size: to - from, from, to }; } });
const STORED = (name: string) => ({ url: "/uploads/17000-" + name });

// ---- the board: what server.py keeps for the drafts, and a send that lands once under its operation id -----
interface Stamped { text: string; at: number; }
class Board {
  drafts: Record<string, Stamped> = {};
  live = new Set<string>([CARD, "c2"]);
  messages: { box: string; op: string; text: string }[] = [];
  refuse = false;
  calls: string[] = [];
  respond(method: string, url: string, body: string) {
    this.calls.push(method + " " + url.split("?")[0]);
    const route = new URL("http://board" + url);
    if (route.pathname === "/drafts") {
      const drafts: Record<string, Stamped> = {};
      for (const id of Object.keys(this.drafts)) if (this.live.has(id)) drafts[id] = { ...this.drafts[id] };
      return { status: 200, body: { drafts } };
    }
    if (route.pathname === "/draft") {
      const id = route.searchParams.get("box") || "";
      const said = JSON.parse(body), held = this.drafts[id];
      if (held && (said.at < held.at || (said.at === held.at && said.text !== held.text))) return { status: 200, body: { ok: true, draft: { ...held } } };
      this.drafts[id] = { text: said.text, at: said.at };
      return { status: 200, body: { ok: true, draft: { ...this.drafts[id] } } };
    }
    if (route.pathname === "/send") {
      if (this.refuse) return { status: 400, body: { error: "refused for the test" } };
      const op = route.searchParams.get("op") || "";
      if (!this.messages.some(m => m.op === op)) this.messages.push({ box: route.searchParams.get("box") || "", op, text: body });
      return { status: 200, body: { ok: true } };
    }
    return { status: 404, body: { error: "no upload under that id" } };
  }
}

// ---- one device ---------------------------------------------------------------------------------
interface Timer { at: number; fn: () => void; id: number; }
interface Kept { store: Map<string, string>; outbox: unknown; }
type Layout = "desk" | "phone";

// layout: the Mac board's own page code or the phone's. kept: what a reload keeps, the browser's
// localStorage and its IndexedDB, which a second device of the same layout is given to stand for a reload
function device(board: Board, shared: { now: number }, layout: Layout, kept?: Kept) {
  const store = kept ? kept.store : new Map<string, string>();
  const timers: Timer[] = [];
  const xhrs: XHR[] = [];
  const landed: string[] = [], drawn: string[] = [];
  let next = 1, ids = 0;
  const listeners: Record<string, Array<() => void>> = {};
  const hidden = { value: false };
  const S: any = {
    document: { createElement: (tag: string) => new Node(tag), createElementNS: (_ns: string, tag: string) => new Node(tag), getElementById: () => null,
      querySelector: () => null, querySelectorAll: () => [], body: new Node("body"), get hidden() { return hidden.value; },
      addEventListener: (type: string, fn: () => void) => { (listeners[type] ||= []).push(fn); } },
    addEventListener: (type: string, fn: () => void) => { (listeners["window:" + type] ||= []).push(fn); },
    setInterval: noop, clearInterval: noop, requestAnimationFrame: noop, console, navigator: {}, location: {},
    crypto: { randomUUID: () => layout + "-op-" + (++ids) }, Image: class extends Node { constructor() { super("img"); } },
    URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} }, URLSearchParams, AbortSignal, XMLHttpRequest: class extends XHR { constructor() { super(xhrs); } },
    getComputedStyle: () => ({ paddingTop: "8px", paddingBottom: "12px" }),
    Date: class extends Date { static override now() { return shared.now; } },
    setTimeout: (fn: () => void, ms: number) => { const timer = { at: shared.now + ms, fn, id: next++ }; timers.push(timer); return timer.id; },
    clearTimeout: (id: number) => { const at = timers.findIndex(t => t.id === id); if (at >= 0) timers.splice(at, 1); },
    localStorage: { getItem: (k: string) => store.has(k) ? store.get(k)! : null, setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k) },
    fetch: async (url: string, init?: { method?: string; body?: string }) => {
      const answer = board.respond(init?.method || "GET", url, init?.body || "");
      return { ok: answer.status < 400, status: answer.status, json: async () => answer.body };
    },
    ComposeFormat: { focused: () => false, outgoing, withWords, dictated },
    els: {},
  };
  S.window = S; S.globalThis = S;
  vm.createContext(S);
  vm.runInContext(read("card-markdown.js"), S);
  vm.runInContext(LOGIC, S);
  S.outboxStoreUse(kept ? kept.outbox : S.outboxMemoryStore());
  // what both pages leave to others: the card's place on the screen, its motion and its reading of the board
  Object.assign(S, { boxDone: () => false, captureSentView: () => () => false, armSentMotion: () => null, undone: noop, poll: noop,
    cancelAutoNext: noop, scheduleDesktopAdvance: noop, clearEnterAgain: noop, renderCarousel: noop, histExit: noop, hist: null,
    lastState: {}, boardAdvance: noop, dictation: null, phoneDictation: null, speechHeard: () => false, activeProject: null,
    sectionShown: () => "doing", queueFatCaret: noop });
  if (layout === "desk") {
    for (const header of ["function deskMessage(el, typed){", "function deskRoute(id, dictated, stays){", "async function doSend(id, opts){",
      "function deskRelease(rec, text){", "function deskBack(rec, back){", "function deskRestored(rec) {", "function sentMarkAct(el, id, act){"])
      vm.runInContext(cut(DESK, header), S);
    vm.runInContext(cut(DESK, "Object.assign(outboxPage, {", "\n});\n"), S);
  } else {
    Object.assign(S, { macHost: false, tracePhone: () => null, endPhoneTrace: noop, phoneTraceState: () => ({}), phoneEnterAgain: null,
      clearPhoneEnterAgain: noop, letGoTitleCatch: noop, drawerNote: noop, lastRev: null, selectedId: null, homeOpen: false,
      sentCursesRead: noop, schedulePhoneAdvance: noop, renderTickets: noop, ensureCard: (id: string) => S.els[id],
      drawSent: (_el: unknown, id: string) => drawn.push(id), landSend: (op: { id: string }) => landed.push(op.id),
      // a send's record and the box's hand-back (phone-keyboard-stays.test.cts)
      sendNoted: noop });
    vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making"), S);
    for (const header of ["function takeBack(op){", "function takeBackFiles(rec, back){", "function freeBehind(box, from){",
      "function letFilesGo(rec, text){", "function doSend(id, opts){", "function sentMarkAct(el, id, act){", "async function crossOp(op){"])
      vm.runInContext(cut(PHONE, header), S);
    vm.runInContext(cut(PHONE, "Object.assign(outboxPage, {", "\n});\n"), S);
    // drawOpState is the page's; the card's row is drawn by the page's own drawSent, which is only noted here
    S.drawOpState = (op: { box: string }) => drawn.push(op.box);
    // the lanes are worked: the page's first reading has been made, and the operations kept by an earlier page are read back
    vm.runInContext("opsStarted = true; loadOps();", S);
  }
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(done => setImmediate(done)); };
  const self = {
    S, store, board, layout, xhrs, landed, listeners,
    outboxStore: () => vm.runInContext("outboxStoreP", S) as Promise<unknown>,
    // a built card whose row can be typed in
    card(id: string, value = "") {
      let held = value;
      const ta: any = { setSelectionRange: noop, placeholder: "" };
      Object.defineProperty(ta, "value", { get: () => held, set: (v: string) => { held = v; }, enumerable: true });
      const el: any = { ta, tray: new Node("div"), trayItems: [], trayHold: null, sentItems: [], tick: noop, meta: { textContent: "" },
        send: { disabled: false, classList: new Classes() } };
      S.els[id] = el;
      S.draftRestore(el, id);
      return el;
    },
    row: (id: string): string => S.els[id].ta.value,
    // the page's keystroke handler: the row changes and the draft is kept
    type(id: string, text: string) { S.els[id].ta.value = text; S.draftSave(id); },
    async attach(id: string, files: ReturnType<typeof file>[]) { S.trayAdd(id, files); await settle(); },
    // the press of the send square
    async press(id: string) { await S.doSend(id, { advance: false }); await settle(); },
    // the page says which cards are on the board, and the trips begin
    async open(ids: string[] = [CARD, "c2"]) { S.draftKeep(ids); await settle(); },
    // a card opened or the page brought to the front
    async select() { S.draftSync(true); await settle(); },
    async advance(ms: number) {
      const end = shared.now + ms;
      for (;;) {
        const due = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        shared.now = Math.max(shared.now, due.at);
        due.fn();
        await settle();
      }
      shared.now = end;
      await settle();
    },
    // an upload this device made is answered
    async reply(n: number, status: number, body: unknown) { xhrs[n].reply(status, body); await settle(); },
    outbox: (): { op: string; box: string; state: string; why?: string; items: { name: string; state: string }[] }[] => vm.runInContext("OUTBOX", S),
    drafts: () => JSON.parse(store.get("composedrafts") || "{}") as Record<string, { text: string; files: unknown[] }>,
    marks: () => JSON.parse(store.get("composedraftsync") || "{}") as Record<string, { text: string; at: number; sent: number }>,
    // the card's press of the arrow or the cross on its message that did not go
    async mark(id: string, op: string, act: string) { S.sentMarkAct(S.els[id], op, act); await settle(); },
  };
  return self;
}
type Device = ReturnType<typeof device>;

// the Mac board and the phone, on one board, on one clock
async function pair() {
  const board = new Board(), shared = { now: START };
  const mac = device(board, shared, "desk"), phone = device(board, shared, "phone");
  mac.card(CARD); phone.card(CARD);
  await mac.open(); await phone.open();
  return { board, shared, mac, phone };
}
// a page loaded again over what the first kept (its localStorage and IndexedDB), the card built and its draft taken back
async function reload(old: Device) {
  const kept = { store: old.store, outbox: await old.outboxStore() };
  const page = device(old.board, { now: (old.S.Date as { now(): number }).now() }, old.layout, kept);
  const el = page.card(CARD);
  await page.open();
  await page.S.outboxLoad();
  if (old.layout === "desk") page.S.outboxAttach();
  else for (const op of vm.runInContext("ops", page.S)) if (op.kind === "send" && op.waitFiles && !page.S.outboxOf(op.id)) page.S.outboxLost(op.id, op.box, op.text);
  await page.advance(0);
  return { page, el };
}

// what a send with a file still going does, on either device
for (const [sender, other] of [["desk", "phone"], ["phone", "desk"]] as const) {
  const name = (who: Layout) => who === "desk" ? "Mac" : "phone";
  const side = (p: { mac: Device; phone: Device }, who: Layout) => who === "desk" ? p.mac : p.phone;

  test(`a send from the ${name(sender)} with a file still going leaves the box and the draft at once, and clears the draft on the ${name(other)} too`, async () => {
    const p = await pair(), from = side(p, sender), to = side(p, other);
    await from.attach(CARD, [file("clip.mp4", 3000, "video/mp4")]);
    from.type(CARD, "have a look at this");
    await from.advance(10_000);
    assert.equal(p.board.drafts[CARD].text, "have a look at this", "the words are on the board after ten quiet seconds");
    await to.select();
    assert.equal(to.row(CARD), "have a look at this", "the other device is offered them when it comes to the front");

    await from.press(CARD);
    assert.equal(from.row(CARD), "", "the box is empty at the press");
    assert.equal(from.drafts()[CARD], undefined, "and nothing is kept of the draft on this device");
    assert.equal(from.S.els[CARD].trayItems.length, 0, "the file left the tray with the words");
    assert.equal(from.xhrs.length, 1, "its upload goes on where it was");
    assert.equal(from.xhrs[0].aborted, undefined);
    assert.equal(p.board.messages.length, 0, "nothing is posted before its file is stored");
    assert.equal(from.outbox().length, 1, "the message stands in the outbox");

    await from.advance(1_000);
    assert.equal(p.board.drafts[CARD].text, "", "an emptied box reaches the board a second after the press");
    await to.select();
    assert.equal(to.row(CARD), "", "the other device's box is cleared, and the words are not there to be sent again");
    assert.equal(to.drafts()[CARD], undefined);

    await from.advance(120_000);
    await to.advance(0);
    await from.select(); await to.select();
    assert.deepEqual([from.row(CARD), to.row(CARD), p.board.drafts[CARD].text], ["", "", ""], "nothing brings the words back while the file goes up");
    assert.equal(p.board.messages.length, 0, "and the message is still waiting for its file");

    await from.reply(0, 200, STORED("clip.mp4"));
    await from.advance(0);
    assert.deepEqual(p.board.messages.map(m => [m.box, m.text]), [[CARD, sender === "desk" ? "have a look at this\n/uploads/17000-clip.mp4" : "/uploads/17000-clip.mp4\n\nhave a look at this"]],
      "the message lands once, with its file, as the one message it always was");
    assert.equal(from.outbox().length, 0, "and nothing of it is kept once the board has it");
    await from.advance(120_000);
    await from.select(); await to.select();
    assert.deepEqual([from.row(CARD), to.row(CARD), p.board.drafts[CARD].text], ["", "", ""], "nor does the landing");
    assert.equal(p.board.messages.length, 1, "and it is not sent twice");
  });

  test(`the words of the ${name(sender)}'s message in the outbox are no draft: the next words it types are the draft, and the ${name(other)} is offered those alone`, async () => {
    const p = await pair(), from = side(p, sender), to = side(p, other);
    await from.attach(CARD, [file("clip.mp4", 3000, "video/mp4")]);
    from.type(CARD, "the first message");
    await from.press(CARD);
    from.type(CARD, "and the next thing");
    assert.equal(from.drafts()[CARD].text, "and the next thing", "the draft is what the box holds, with no message of the outbox in front of it");
    await from.advance(10_000);
    assert.equal(p.board.drafts[CARD].text, "and the next thing", "the board holds the same");
    await to.select();
    assert.equal(to.row(CARD), "and the next thing", "the other device is offered the box's words alone");
    // a pull of the other device's draft over this one's empty box is no loss of the message: the outbox has its own record
    from.S.els[CARD].ta.value = "";
    from.S.draftClear(CARD);
    await from.advance(1_000);
    await to.select();
    assert.equal(to.row(CARD), "");
    assert.equal(from.outbox().length, 1, "the message is in the outbox still");
    await from.reply(0, 200, STORED("clip.mp4"));
    await from.advance(0);
    assert.equal(p.board.messages.length, 1);
    assert.equal(p.board.messages[0].text.includes("the first message"), true);
  });

  test(`after a reload of the ${name(sender)} the message in the outbox is back in the card and still no draft, and goes once its file is stored`, async () => {
    const p = await pair(), from = side(p, sender);
    await from.attach(CARD, [file("clip.mp4", 3000, "video/mp4")]);
    from.type(CARD, "kept across a reload");
    await from.press(CARD);
    await from.advance(1_000);
    assert.equal(p.board.drafts[CARD]?.text ?? "", "");
    const { page, el } = await reload(from);
    assert.equal(page.outbox().length, 1, "the page picks the message up from where it was left");
    assert.equal(el.ta.value, "", "the box is empty, the message is not given back as words");
    assert.equal(page.drafts()[CARD], undefined, "no draft is kept for it");
    await page.advance(60_000);
    await page.select();
    assert.equal(p.board.drafts[CARD]?.text ?? "", "", "and none goes to the board");
    assert.equal(page.row(CARD), "");
    assert.equal(p.board.messages.length, 0);
    // the file's upload goes on from the page that picked the message up
    assert.equal(page.xhrs.length > 0, true, "its file is going up again");
    await page.reply(page.xhrs.length - 1, 200, STORED("clip.mp4"));
    await page.advance(0);
    assert.equal(p.board.messages.length, 1, "the message lands once");
    assert.equal(p.board.messages[0].text.includes("kept across a reload"), true);
    assert.equal(page.row(CARD), "");
  });

  test(`the cross on the ${name(sender)}'s message that did not go puts its words back in the box as a draft, which the ${name(other)} is offered and sends once`, async () => {
    const p = await pair(), from = side(p, sender), to = side(p, other);
    await from.attach(CARD, [file("clip.mp4", 3000, "video/mp4")]);
    from.type(CARD, "words to take back");
    await from.press(CARD);
    await from.advance(1_000);
    await from.reply(0, 400, { error: "that kind of file is not taken" });
    const [rec] = from.outbox();
    assert.equal(rec.state, "failed", "the message is marked as not sent");
    await from.mark(CARD, rec.op, "cross");
    assert.equal(from.outbox().length, 0, "the cross takes it out of the outbox");
    assert.equal(from.row(CARD), "words to take back", "the words are back in the box");
    assert.equal(from.drafts()[CARD].text, "words to take back", "kept as a draft as they stand");
    assert.equal(p.board.messages.length, 0, "and nothing was sent");
    await from.advance(10_000);
    assert.equal(p.board.drafts[CARD].text, "words to take back", "the board is given them like any draft, after ten quiet seconds");
    await to.select();
    assert.equal(to.row(CARD), "words to take back", "the other device is offered them");
    // sent from there, once, and the first device's box is cleared by it
    to.S.els[CARD].trayItems = [];
    await to.press(CARD);
    await to.advance(2_000);
    await from.select();
    assert.equal(from.row(CARD), "", "the send clears the draft where it was taken back");
    assert.deepEqual(p.board.messages.map(m => m.text), ["words to take back"], "and the message is there once");
  });
}

test("the phone's cross on a message whose files are stored and which the board then refused gives its words back as a draft too", async () => {
  const p = await pair();
  await p.phone.attach(CARD, [file("clip.mp4", 3000, "video/mp4")]);
  p.phone.type(CARD, "the board will refuse this");
  await p.phone.press(CARD);
  p.board.refuse = true;
  await p.phone.reply(0, 200, STORED("clip.mp4"));
  await p.phone.advance(0);
  const ops: { id: string; state: string }[] = vm.runInContext("ops", p.phone.S);
  assert.deepEqual([...ops.map(o => o.state)], ["failed"], "its send was refused once its file was stored");
  assert.equal(p.phone.row(CARD), "");
  await p.phone.S.crossOp(ops[0]);
  assert.match(p.phone.row(CARD), /the board will refuse this/, "the words are back in the box");
  assert.match(p.phone.drafts()[CARD]?.text ?? "", /the board will refuse this/, "and kept as the draft, as typing them would have");
  await p.phone.advance(10_000);
  assert.match(p.board.drafts[CARD]?.text ?? "", /the board will refuse this/, "which the board is given for the Mac");
  await p.mac.select();
  assert.match(p.mac.row(CARD), /the board will refuse this/);
});
