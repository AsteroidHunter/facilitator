// The three ways a card was made that nobody meant, each stopped where it starts.
//
// 1. The phone saved a new card's request that failed to get through and sent it
//    again later, after the reader had reloaded the page or moved to another
//    project, so a card could land that nobody was looking at. Since the instant new card, it
//    is on screen from the press, so its request is kept and sent again like a
//    message (fifteen minutes, then unsure with an arrow), whatever project is open
//    and across a reload, and the card the reader left empty is dropped on the
//    device (new-card-instant.test.cts). A message keeps its retries exactly as before.
// 2. The plus on the phone's bottom row took a tap while the row was still coming
//    back after the keyboard went down. Now it takes none until the row has been
//    in one place for DOCK_STILL_MS.
// 3. On the Mac board the window losing focus a moment after Command+T shut the new
//    card's empty name box, and the board named the card at random. Now the box
//    stays open for that, and still closes on the reader's own action.
//
// m.html's saving loop and its row of buttons, and card-logic.js's editTitle, run in
// a vm on a fake clock, with the network and the drawing as doubles.
// No browser, no board, no network.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const PHONE = read("m.html");
const MAC = read("index.html");
const LOGIC = read("card-logic.js");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const line = (source: string, start: string) => between(source, start, "\n") + "\n";
const SECOND = 1000, MINUTE = 60 * SECOND;

interface KeptOp {
  id: string; kind: "send" | "create"; ts: number; tries: number; waiting: boolean; asked: number; state: string;
  box?: string; text?: string; project?: string; src?: string;
}
interface PhoneOps {
  state: string; kind: string; id: string; fresh?: boolean; why?: string;
}
interface PhoneCtx {
  activeProject: string;
  homeOpen: boolean;
  mintOp(kind: string, fields: object): PhoneOps;
  runOps(lane: string): void;
  wakeOps(): void;
  loadOps(): void;
  reconcileOps(answer: Record<string, { status: string; result?: object }>): void;
  resendOp(op: PhoneOps): void;
  standBox(op: PhoneOps): { standIn?: string };
  drawerNote: (text: string) => unknown;
  landCreate: (op: { id: string }) => unknown;
  landSend: (op: { id: string }) => unknown;
  drawSent: () => unknown;
}

// the phone's saving loop on a fake clock. kept is what the page left in its storage
// before it loaded, as saveOps writes it
function phone(kept: KeptOp[] = []) {
  let now = 1_800_000_000_000;
  const stored = new Map([["pendops", JSON.stringify(kept)]]);
  const timers = new Map<number, () => void>();
  let timer = 0;
  const sent: string[] = [], notes: string[] = [], landed: string[] = [];
  let answer: (url: string) => unknown = () => { throw new TypeError("Load failed"); };   // the board out of reach
  const sandbox = {
    Date: { now: () => now },
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
    setTimeout(fn: () => void) { timers.set(++timer, fn); return timer; },
    clearTimeout: (id: number) => timers.delete(id),
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => "minted-" + (++timer) },
    async fetch(url: string) { sent.push(url); return answer(url); },
    document: { getElementById: () => ({ classList: { toggle() {} }, setAttribute() {} }), addEventListener() {} },
    window: { addEventListener() {} },
    tracePhone() { return null; }, endPhoneTrace() {}, phoneTraceState: () => ({}),
    phoneEnterAgain: null, clearPhoneEnterAgain() {}, letGoTitleCatch() {},
    lastRev: null, poll() {}, lastState: null, renderTickets() {},
    sendHoldPress() {}, sendHoldDone() {},   // the card's grey while a send is out (send-grey-hold.test.cts)
    els: { 1: { sentItems: [] } },
    homeOpen: false, activeProject: "facilitator",
    macHost: false,   // a phone, not the Mac's narrow view: a send names no device
  };
  const ctx = vm.createContext(sandbox) as PhoneCtx & import("node:vm").Context;
  vm.runInContext(line(LOGIC, "const RETRY_MIN_MS") + block(LOGIC, "function backoffMs(") +
    line(LOGIC, "const OP_CERTAIN_MS") + line(LOGIC, "const OP_TRY_MS") + block(LOGIC, "function newOpId(") +
    // a new card is drawn from a stand-in the page makes at the press
    between(LOGIC, "// ---- a card made before the board has it", "// The card on screen stands raised"), ctx);
  vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making") + block(PHONE, "function resendOp("), ctx);
  vm.runInContext(between(PHONE, "let opWoke = ", "// the Mac board puts the caret"), ctx);
  // what the page shows: the notes it says, the cards it lands
  ctx.drawerNote = text => notes.push(text);
  ctx.landCreate = op => landed.push(op.id);
  ctx.landSend = op => landed.push(op.id);
  ctx.drawSent = () => undefined;
  const ops = (): PhoneOps[] => vm.runInContext("ops", ctx);
  return {
    ctx, sent, notes, landed, ops,
    stored: (): KeptOp[] => JSON.parse(stored.get("pendops") || "[]"),
    answerWith(fn: (url: string) => unknown) { answer = fn; },
    tick(ms: number) { now += ms; },
    now: () => now,
    // the loop working one lane, to its end or to its next sleep
    async settle() { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); },
    // the sleep between two tries ends: the network came back or the app came to the front
    async wake() {
      for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
      ctx.wakeOps();
      await this.settle();
    },
  };
}
const opOf: (url: string) => string | null = url => new URLSearchParams(url.split("?")[1]).get("op");
const unsureNote = "Could not confirm the card was made; it will show here if it was";
const noRecordNote = "The card could not be made: the board has no record of it";
// the phone as the plus leaves it: a press that has just gone out and not got through
async function pressed() {
  const p = phone();
  const op = p.ctx.mintOp("create", { project: "facilitator", src: "phone-plus" });
  op.fresh = true;
  p.ctx.runOps("create:" + op.id);
  await p.settle();
  assert.equal(p.sent.length, 1, "the press did not go out at once");
  assert.match(p.sent[0], /^\/create\?project=facilitator&op=/);
  return { p, op };
}

test("a new card's request is sent again on its own under its one id, however long the press is past", async () => {
  const { p, op } = await pressed();
  p.tick(5 * SECOND);
  await p.wake();
  assert.equal(p.sent.length, 2, "the request was not sent again");
  assert.equal(opOf(p.sent[1]), op.id, "the second request is under another operation id");
  assert.match(p.sent[1], /src=phone-plus%2Cresent%3D/, "the board's log is not told it is a request sent again");
  // there is no 15 second rule any more: the card is on screen from the press, so it is asked for like a message
  p.tick(2 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 3, "the request stopped being sent after the first seconds");
  assert.equal(opOf(p.sent[2]), op.id);
  assert.equal(op.state, "pending");
  assert.deepEqual(p.notes, []);
});

test("a new card's request is given up on after fifteen minutes: unsure, said once, kept, and the arrow asks again", async () => {
  const { p, op } = await pressed();
  p.tick(16 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 1, "the request went out again after 15 minutes");
  assert.equal(op.state, "unsure");
  assert.deepEqual(p.notes, [unsureNote]);
  assert.equal(p.ops().length, 1, "the card is not kept for the arrow");
  // the card stays on screen with its ticket marked as not through
  assert.equal(p.ctx.standBox(op).standIn, "failed");
  // however long the phone stays open, nothing more goes out
  p.tick(30 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 1);
  // the arrow sends it again under the same id
  p.ctx.resendOp(op);
  await p.settle();
  assert.equal(p.sent.length, 2);
  assert.equal(opOf(p.sent[1]), op.id);
  assert.equal(op.state, "pending");
  assert.equal(p.ctx.standBox(op).standIn, "pending");
  // the board has no record of it, inside the window where that proves it never came: the card stays,
  // marked as not through, and the reader hears it once
  p.tick(16 * MINUTE);
  await p.wake();
  p.ctx.reconcileOps({ [op.id]: { status: "unknown" } });
  assert.equal(op.state, "failed");
  assert.equal(p.ops().length, 1);
  assert.equal(p.ctx.standBox(op).standIn, "failed");
  assert.deepEqual(p.notes, [unsureNote, unsureNote, noRecordNote]);
});

test("a new card the board refuses stays on the device marked as not through, and the arrow asks again", async () => {
  const { p, op } = await pressed();
  p.answerWith(() => ({ ok: false, status: 409, json: async () => ({ error: "no room" }) }));
  await p.wake();
  assert.equal(op.state, "failed");
  assert.equal(p.ops().length, 1, "a refused card is not kept for the arrow");
  assert.equal(p.ctx.standBox(op).standIn, "failed");
  assert.deepEqual(p.notes, ["The card could not be made: no room"]);
  assert.equal(p.stored().length, 1);
  p.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m4" }) }));
  p.ctx.resendOp(op);
  await p.settle();
  assert.deepEqual(p.landed, [op.id], "the arrow's second request did not make the card");
  assert.equal(p.ops().length, 0);
});

for (const [name, leave] of [
  ["the reader moves to another project", (p: ReturnType<typeof phone>) => { p.ctx.activeProject = "other"; }],
  ["the home page opens", (p: ReturnType<typeof phone>) => { p.ctx.homeOpen = true; }],
] as const) {
  test(`a new card's request is still sent again after ${name}, and the card is made all the same`, async () => {
    const { p, op } = await pressed();
    p.tick(3 * SECOND);
    leave(p);
    p.tick(SECOND);
    await p.wake();   // the network is back
    assert.equal(p.sent.length, 2, "the request was not sent again after the reader moved on");
    assert.equal(op.state, "pending");
    assert.deepEqual(p.notes, []);
    p.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m5" }) }));
    await p.wake();
    assert.deepEqual(p.landed, [op.id]);
    assert.equal(p.ops().length, 0);
  });
}

test("a new card's request kept across a reload is sent again under its own id, and the card is kept", async () => {
  const p = phone([{ id: "kept-create", kind: "create", project: "facilitator", src: "phone-plus",
    ts: 1_800_000_000_000 - 3 * SECOND, tries: 2, waiting: true, asked: 0, state: "pending" }]);
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  assert.equal(p.sent.length, 1, "the page did not send the card's request after a reload");
  assert.equal(opOf(p.sent[0]), "kept-create");
  const [op] = p.ops();
  assert.equal(op.state, "pending");
  assert.deepEqual(p.notes, []);
  assert.deepEqual(p.stored().map(o => [o.id, o.state]), [["kept-create", "pending"]], "the request is kept for the next reload");
  // the card is drawn again from the operation: a stand-in, not selected by a reload
  assert.equal(p.ctx.standBox(op).standIn, "pending");
});

test("a card that did land after all is shown from the board's receipt, not made twice", async () => {
  const p = phone([{ id: "kept-landed-create", kind: "create", project: "facilitator", src: "phone-plus",
    ts: 1_800_000_000_000 - 3 * SECOND, tries: 1, waiting: false, asked: 0, state: "pending" }]);
  p.ctx.loadOps();
  // the receipt comes with the first reading, before the lanes are worked
  p.ctx.reconcileOps({ "kept-landed-create": { status: "applied", result: { id: "m7", rev: 9 } } });
  assert.deepEqual(p.landed, ["kept-landed-create"]);
  assert.equal(p.ops().length, 0);
  p.ctx.wakeOps();
  await p.settle();
  assert.equal(p.sent.length, 0);
});

test("a message keeps its retries: after a reload, in another project, with home open, ten minutes on", async () => {
  const p = phone([{ id: "kept-send", kind: "send", box: "1", text: "Typed with the network cut",
    ts: 1_800_000_000_000 - 10 * MINUTE, tries: 6, waiting: true, asked: 0, state: "pending" }]);
  p.ctx.activeProject = "other";
  p.ctx.homeOpen = true;
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  assert.equal(p.sent.length, 1, "the message was not sent");
  assert.equal(p.sent[0], "/send?box=1&op=kept-send");
  p.tick(2 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 2, "the message was not tried again");
  assert.equal(p.ops()[0].state, "pending");
  p.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
  await p.wake();
  assert.deepEqual(p.landed, ["kept-send"]);
});

// ---- the plus on the bottom row ------------------------------------------------------

function row({ touch = true } = {}) {
  let now = 5_000;
  const clicks: object[] = [];
  const listeners: { type: string; fn: (e: object) => void }[] = [];
  const state = { editing: false };
  const dockEl = { classList: { toggle() {} }, addEventListener() {}, offsetHeight: 56, style: { setProperty() {} } };
  // the row's bed, the row with its room over and under it, whose height the row's rise is measured by
  const dockBed = { offsetHeight: 85 };
  const plus = { addEventListener: (type: string, fn: (e: object) => void) => listeners.push({ type, fn }) };
  const sandbox = {
    performance: { now: () => now },
    setTimeout() { return 1; }, clearTimeout() {},
    document: {
      getElementById: (id: string) => id === "dock" ? dockEl : id === "dockbed" ? dockBed : id === "tikadd" ? plus : null,
      addEventListener() {}, hasFocus: () => true,
      get activeElement() { return state.editing ? { matches: (s: string) => s === "textarea", isContentEditable: false } : null; },
    },
    window: { matchMedia: () => ({ matches: touch }) },
    matchMedia: () => ({ matches: touch }),
    getComputedStyle: () => ({ bottom: "10px" }),
    page: {}, trailPhone() {},
    createCard: (e: object) => clicks.push(e),
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext("let liftUntil = 0, dockBackAt = Infinity;", ctx);
  vm.runInContext(between(PHONE, "const DOCK_HIDE_MS", "// ---- the typing row"), ctx);
  vm.runInContext(line(PHONE, 'document.getElementById("tikadd").addEventListener("click"'), ctx);
  const run = (code: string) => vm.runInContext(code, ctx);
  return {
    clicks,
    // the reader taps the plus now
    tap() { for (const l of listeners.filter(l => l.type === "click")) l.fn({ type: "click" }); return clicks.length; },
    tick(ms: number) { now += ms; },
    keyboardUp() { state.editing = true; run("syncDock(true, false, 336)"); },
    keyboardDown() { state.editing = false; run("syncDock(false, false, 0)"); },
    // a caret in the box with nothing lost from the screen: a mouse's page, or a paired keyboard
    caretIn() { state.editing = true; run("syncDock(false, false, 0)"); },
    caretOut() { state.editing = false; run("syncDock(false, false, 0)"); },
    run,
  };
}

test("the plus takes no tap while the row is coming back after the keyboard goes down, and takes one once it is still", () => {
  const r = row();
  assert.equal(r.tap(), 1, "a tap on a page where nothing has moved");
  r.keyboardUp();
  r.tick(2500);
  assert.equal(r.tap(), 1, "a tap while the row is out of the way (it takes no touch)");
  assert.equal(r.run("dockStill()"), false);
  r.keyboardDown();
  r.tick(40);
  assert.equal(r.tap(), 1, "a tap 40 ms after the row came back made a card");
  r.tick(300);
  assert.equal(r.tap(), 1, "a tap 340 ms after the row came back made a card");
  r.tick(110);
  assert.equal(r.run("dockStill()"), true);
  assert.equal(r.tap(), 2, "a tap once the row has been still did not make a card");
  r.tick(10);
  assert.equal(r.tap(), 3, "the next deliberate tap did not make a card");
});

test("the row moving by itself and the close's settle window both count as the row moving", () => {
  const r = row();
  r.keyboardUp();
  r.run("dockHide()");   // the fade has ended: the row is out of sight and can be moved
  r.run("syncDock(true, false, 336)");
  r.tick(2000);
  r.run("syncDock(true, false, 400)");
  r.keyboardDown();
  r.tick(1000);
  assert.equal(r.run("dockStill()"), true);
  r.run("liftUntil = performance.now() + 420");
  assert.equal(r.run("dockStill()"), false, "the settle window after a keyboard edge is not still");
  assert.equal(r.tap(), 0);
  r.tick(500);
  r.run("liftUntil = 0");
  assert.equal(r.tap(), 1);
});

test("a page driven by a mouse never has its plus held", () => {
  const r = row({ touch: false });
  r.caretIn();
  r.tick(1);
  assert.equal(r.tap(), 1);
  r.caretOut();
  r.tick(1);
  assert.equal(r.tap(), 2);
});

// ---- the new card's name box on the Mac board ------------------------------------------

// one card on the Mac board with an empty title, the way the board makes a new card, and
// the page's focus: windowFocused is document.hasFocus(), which the window losing the focus
// turns false while the box stays document.activeElement
function titleBox(typed = "") {
  const state = { windowFocused: true, active: null as object | null };
  const posts: { url: string; body: string | undefined }[] = [];
  const title = {
    name: "title", textContent: typed, isContentEditable: false,
    onblur: null as null | (() => void), onkeydown: null as null | ((e: object) => void), oninput: null as null | (() => void),
    setAttribute(n: string) { if (n === "contenteditable") this.isContentEditable = true; },
    removeAttribute(n: string) { if (n === "contenteditable") this.isContentEditable = false; },
    focus() { state.active = this; },
  };
  const context = vm.createContext({
    Date, setTimeout, clearTimeout, setInterval, clearInterval,
    document: {
      get activeElement() { return state.active; },
      hasFocus: () => state.windowFocused,
      createRange: () => ({ selectNodeContents() {} }),
      addEventListener() {},
    },
    getSelection: () => ({ removeAllRanges() {}, addRange() {} }),
    fetch: (url: string, init?: { body?: string }) => { posts.push({ url, body: init?.body }); return Promise.resolve({}); },
    poll() {}, omniRetitleCard() {},
    els: { 7: { titleEl: title, ta: { focus() {} } } },
  });
  vm.runInContext(LOGIC, context, { filename: "card-logic.js" });
  vm.runInContext("keyboardTitle = true;", context);
  return {
    title, posts, state,
    edit(opts?: { keepOnLeave?: boolean }) { vm.runInContext("editTitle", context)("7", opts); },
    // the window loses the focus: the box blurs, and still is the page's active element
    windowLeaves() { state.windowFocused = false; title.onblur?.(); },
    windowReturns() { state.windowFocused = true; },
    // the reader clicks away inside the page: the box blurs and something else has the focus
    clickAway() { state.active = null; title.onblur?.(); },
  };
}

// walking away from the name: the box shows a made-up name at once, and the board is asked, with no
// words, to give the card that one (pick=, madeUpName in card-logic.js)
function walkedAway(t: ReturnType<typeof titleBox>) {
  assert.equal(t.posts.length, 1);
  const [{ url, body }] = t.posts;
  assert.equal(body, undefined, "walking away still sends no words");
  const pick = /^\/title\?box=7&pick=([^&]+)$/.exec(url);
  assert.ok(pick, url);
  assert.equal(decodeURIComponent(pick![1]), t.title.textContent, "the name asked for is the one shown");
  assert.match(t.title.textContent, /^[A-Z][a-z]+ [A-Z][a-z]+ [A-Z][a-z]+$/);
}

test("the Mac board's new card keeps its empty name box open when the window loses focus", () => {
  const t = titleBox();
  t.edit({ keepOnLeave: true });
  assert.equal(t.title.isContentEditable, true);
  t.windowLeaves();
  assert.equal(t.title.isContentEditable, true, "the name box was shut by the window losing focus");
  assert.equal(t.posts.length, 0, "the board was asked to name the card");
  t.windowReturns();
  t.title.textContent = "Typed on coming back";
  t.title.onblur!.call(t.title);   // then leaves it by its own click
  assert.equal(t.title.isContentEditable, false);
  assert.deepEqual(t.posts.map(p => [p.url, p.body]), [["/title?box=7", "Typed on coming back"]]);
});

test("the reader's own action still closes that name box, as before", () => {
  const t = titleBox();
  t.edit({ keepOnLeave: true });
  t.windowLeaves();
  t.windowReturns();
  t.clickAway();
  assert.equal(t.title.isContentEditable, false);
  walkedAway(t);   // walking away asks the board for its name, as before
  const enter = titleBox();
  enter.edit({ keepOnLeave: true });
  enter.title.onkeydown!({ key: "Enter", altKey: false, preventDefault() {}, stopPropagation() {}, isComposing: false });
  assert.equal(enter.title.isContentEditable, false, "Enter does not close the box");
});

test("a name already typed is kept when the window loses focus, and a box not made by Command+T closes as before", () => {
  const typed = titleBox();
  typed.edit({ keepOnLeave: true });
  typed.title.textContent = "Half a name";
  typed.windowLeaves();
  assert.equal(typed.title.isContentEditable, false, "a typed name stayed in an open box");
  assert.deepEqual(typed.posts.map(p => [p.url, p.body]), [["/title?box=7", "Half a name"]]);
  const other = titleBox();
  other.edit();
  other.windowLeaves();
  assert.equal(other.title.isContentEditable, false, "a box opened another way changed");
  walkedAway(other);
});

test("the Mac board asks for the kept box where it lands the caret in a new card, and nowhere else", () => {
  const land = between(MAC, "function landFocus(){", "\n}\n");
  assert.match(land, /editTitle\(fb, \{ keepOnLeave: true \}\)/);
  assert.equal((MAC.match(/keepOnLeave/g) || []).length, 1, "another place keeps a name box open");
  assert.equal((PHONE.match(/keepOnLeave/g) || []).length, 0, "the phone keeps a name box open");
});
