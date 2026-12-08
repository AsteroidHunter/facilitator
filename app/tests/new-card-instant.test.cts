// A new card opens at once and the board is told in the background.
//
// The page draws a stand-in for the card on the press, under an id of its own (p~ and the
// operation's id), and the board's own card takes its place when it answers. Until then:
//   - the board never sees the stand-in's id (standGate): a request that names it is answered by
//     the page or waits for the card and goes under the board's id once it is made; one that gives
//     up first fails as an unreachable board does, so it is kept and sent again and never shown as done;
//   - a name typed in it is kept with the page, survives a reload and goes up once the card is made;
//   - a Done, a pin or a flag pressed on it is kept and done to the card once it is made;
//   - a card left empty is dropped on the device and never asked for again; the board's receipt says
//     whether the request already out made it, which is then discarded (dropCreate, macDropCreate);
//   - the phone and the Mac both send the card under one operation id, so a try sent again from
//     either never makes a second card.
// card-logic.js's stand-in block, m.html's operations and the Mac page's pending cards run in a vm
// with the network and the drawing as doubles. No browser, no board, no network.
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
const STAND = between(LOGIC, "// ---- a card made before the board has it", "// The card on screen stands raised");
const MINUTE = 60 * 1000;
const run = <T,>(ctx: import("node:vm").Context, code: string): T => vm.runInContext(code, ctx);
// what the page holds, as plain data of this realm, so it compares with what the test writes
const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

interface Sent { url: string; init?: { method?: string; body?: string; signal?: AbortSignal } }
interface Kept { name?: string; later?: { kind: string; id: string; args: (string | boolean)[] }[] }
interface Draft { text: string; files: unknown[] }

// card-logic.js's stand-in block with the page's own names as doubles. storage is the browser's, which
// a reload keeps; a new page on the same storage is a reload
function logicPage(storage = new Map<string, string>()) {
  const sent: Sent[] = [], did: string[] = [], dropped: string[] = [], later: (() => void)[] = [];
  const drafts = new Map<string, Draft>();
  const sandbox: Record<string, unknown> = {
    localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k) },
    fetch: async (url: string, init?: Sent["init"]) => {
      sent.push({ url, init });
      return new Response('{"ok":true,"from":"the board"}', { status: 200 });
    },
    draftOf: (id: string) => drafts.get(id) || null,
    // no row of a card was taken down with files in it, and no send waits on its files
    trayParked: new Map(), handMadeAway: new Set(), outboxAhead: () => false,
    draftPut: (id: string, text: string, files: unknown[]) => { if (text) drafts.set(id, { text, files }); else drafts.delete(id); },
    draftTouch: (id: string) => did.push("touch " + id),
    closeCardNow: (id: string) => did.push("close " + id),
    closeCardUrl: (id: string) => "/close?box=" + id,
    setFlag: (id: string, kind: string, want: boolean) => did.push("flag " + id + " " + kind + " " + want),
    setPin: (id: string, want: boolean) => did.push("pin " + id + " " + want),
    poll: () => undefined,
    sentBadge: () => ({}), SENT_RETRY: "", h: () => ({}), Response,
    setTimeout: (fn: () => void) => { later.push(fn); return 0; }, clearTimeout: () => undefined,
  };
  sandbox["window"] = sandbox;   // the gate wraps window.fetch, which is fetch
  const ctx = vm.createContext(sandbox);
  vm.runInContext(line(LOGIC, "const OP_TRY_MS") + STAND, ctx);
  run<{ drop?: (stand: string) => unknown }>(ctx, "standHooks").drop = (stand: string) => dropped.push(stand);
  return { ctx, sent, did, dropped, drafts, storage, later,
    fetch: (url: string, init?: Sent["init"]) => run<(u: string, i?: Sent["init"]) => Promise<Response>>(ctx, "window.fetch")(url, init),
    kept: (stand: string) => plain(run<Kept>(ctx, `standKept(${JSON.stringify(stand)})`)),
  };
}

test("the board never sees a stand-in's id: the page answers what it can, and the rest waits for the card and goes under the board's id once it is made", async () => {
  const p = logicPage();
  const stand = "p~op1";
  for (const route of ["/typing", "/seen", "/draft", "/drafts"]) {
    const r = await p.fetch(route + "?box=" + stand, { method: "POST", body: "x" });
    assert.equal(r.status, 200, route);
    assert.deepEqual(await r.json(), { ok: true }, route + " was answered by the board");
  }
  assert.deepEqual(p.sent, [], "a request for the stand-in reached the board");
  // messages sent on the Mac before the card is made wait for it, in the order they were sent
  const waiting = [p.fetch("/send?box=" + stand + "&op=a", { method: "POST", body: "first" }),
    p.fetch("/send?box=" + stand + "&op=b", { method: "POST", body: "second" })];
  // one that gives up first, at its own deadline or at OP_TRY_MS, fails as an unreachable board does, so
  // whatever sent it keeps it and tries again, and never shows it as done
  const gaveUp = new AbortController();
  const late = p.fetch("/send?box=" + stand + "&op=c", { method: "POST", body: "late", signal: gaveUp.signal });
  gaveUp.abort();
  await assert.rejects(late, { name: "TypeError" });
  const timed = p.fetch("/history?box=" + stand);
  p.later.pop()!();   // its OP_TRY_MS
  await assert.rejects(timed, { name: "TypeError" });
  assert.deepEqual(p.sent, [], "a request for the stand-in reached the board");
  // a card the board has is the board's to answer
  const own = await p.fetch("/send?box=m1&op=y", { method: "POST", body: "hi" });
  assert.equal((await own.json()).from, "the board");
  assert.equal(p.sent.length, 1);
  // once the card is made the stand-in's id means the board's, in the url and nowhere else: what waited goes now
  run(p.ctx, `standLanded(${JSON.stringify(stand)}, "m42")`);
  await Promise.all(waiting);
  await p.fetch("/send?box=" + encodeURIComponent(stand) + "&op=z", { method: "POST", body: "late words" });
  const calls: Sent[] = p.sent;   // what the board was asked, after the test's own deepEqual narrowed the list
  assert.deepEqual(calls.slice(1).map(c => [c.url, c.init?.body]),
    [["/send?box=m42&op=a", "first"], ["/send?box=m42&op=b", "second"], ["/send?box=m42&op=z", "late words"]]);
});

test("a name typed in a card the board has not made stays on the device, survives a reload, and goes up once the card is made", async () => {
  const p = logicPage();
  const stand = "p~op2";
  const r = await p.fetch("/title?box=" + stand, { method: "POST", body: "Plan the trip" });
  assert.equal(r.status, 200, "the name was refused: the card would show a name it does not have");
  assert.deepEqual(p.sent, [], "the name reached the board before the card was made");
  assert.equal(p.kept(stand).name, "Plan the trip");
  // the page is reloaded: the stand-in is drawn again from the operation, with the name on it
  const again = logicPage(p.storage);
  assert.equal(run<{ title: string }>(again.ctx, `standRecord("facilitator", "op2", 1)`).title, "Plan the trip");
  // the card is made: the name goes up, once, to the board's id, and nothing more is kept for it
  run(again.ctx, `standLanded(${JSON.stringify(stand)}, "m42")`);
  assert.deepEqual(again.sent.map(s => [s.url, s.init?.method, s.init?.body]), [["/title?box=m42", "POST", "Plan the trip"]]);
  assert.deepEqual(again.kept(stand), {});
});

test("a naming walked away from goes up with no name, so the board names the card, and an empty draft is not kept", async () => {
  const p = logicPage();
  await p.fetch("/title?box=p~op3", { method: "POST" });
  assert.equal(p.kept("p~op3").name, "");
  run(p.ctx, `standLanded("p~op3", "m7")`);
  assert.deepEqual(p.sent.map(s => [s.url, s.init?.method, s.init?.body]), [["/title?box=m7", "POST", undefined]]);
});

test("a Done, a pin and a flag pressed on a card the board has not made are kept and done to it once it is made", () => {
  const p = logicPage();
  const stand = JSON.stringify("p~op4");
  assert.equal(run(p.ctx, `standHold(${stand}, "close", [])`), true, "Done was not taken");
  assert.equal(run(p.ctx, `standHold(${stand}, "pin", ["pin", true])`), true, "the pin was not taken");
  assert.equal(run(p.ctx, `standHold(${stand}, "flag", ["park", true])`), true, "the flag was not taken");
  assert.equal(run(p.ctx, `standHold(${stand}, "flag", ["park", false])`), true);   // the last press of a kind is what stands
  // nothing was said to the board, and nothing failed
  assert.deepEqual(p.sent, []);
  assert.deepEqual(p.did, []);
  // a card of the board's is not held
  assert.equal(run(p.ctx, `standHold("m1", "close", [])`), false);
  // a reload keeps what was pressed
  const again = logicPage(p.storage);
  assert.equal(again.kept("p~op4").later?.length, 3);
  run(again.ctx, `standReplay("m42", standLanded(${stand}, "m42"))`);
  assert.deepEqual(again.did.sort(), ["close m42", "flag m42 park false", "pin m42 true"]);
  assert.deepEqual(again.kept("p~op4"), {}, "what was pressed is kept after it was done");
  // once made, the stand-in's id is the board's and nothing is held any more
  assert.equal(run(again.ctx, `standHold(${stand}, "close", [])`), false);
  assert.equal(run(again.ctx, `standReal(${stand})`), "m42");
  assert.equal(run(again.ctx, `standReal("m9")`), "m9");
});

test("a Done pressed early waits for the messages typed to the card, then closes the card the board made", () => {
  const p = logicPage();
  let going = true;
  run<{ busy?: (real: string) => boolean }>(p.ctx, "standHooks").busy = () => going;
  run(p.ctx, `standHold("p~op9", "close", [])`);
  run(p.ctx, `standReplay("m70", standLanded("p~op9", "m70"))`);
  assert.deepEqual(p.did, [], "the card was closed while its messages were still going up");
  assert.equal(p.later.length, 1, "nothing waits to try again");
  going = false;
  p.later.shift()?.();
  assert.deepEqual(p.did, ["close m70"]);
});

test("Done, pin and flags enter through the stand-in's holds, so none of them can fail on the way", () => {
  for (const [name, kind] of [["function setFlag(", "flag"], ["async function closeCardNow(", "close"], ["function setPin(", "pin"]] as const) {
    const body = between(LOGIC, name, "\n}\n");
    assert.match(body.slice(0, 400), new RegExp(`id = standReal\\(id\\);\\n\\s+if \\(standHold\\(id, "${kind}"`), name + " does not hold the press");
  }
});

test("the words typed to a card not made yet move to the board's id when it is made", () => {
  const p = logicPage();
  p.drafts.set("p~op5", { text: "first words", files: [] });
  run(p.ctx, `standLanded("p~op5", "m50")`);
  assert.deepEqual(p.drafts.get("m50"), { text: "first words", files: [] });
  assert.equal(p.drafts.has("p~op5"), false);
  assert.ok(p.did.includes("touch m50"));
});

test("a card sent on before the board made it keeps its place in the list under the board's id", () => {
  const p = logicPage();
  run(p.ctx, `var heldOrder = { project: "facilitator", newest: false, cards: new Map([["p~op11", { id: "p~op11", state: "new" }]]) }`);
  run(p.ctx, `standLanded("p~op11", "m80")`);
  assert.deepEqual(plain([...run<Map<string, { id: string }>>(p.ctx, "heldOrder.cards").entries()]), [["m80", { id: "m80", state: "new" }]]);
});

test("a card left empty is handed to the device to drop, and one with a name or words is not asked for at all", async () => {
  const p = logicPage();
  const els: Record<string, unknown> = {};
  Object.assign(vm.runInContext("globalThis", p.ctx), { els, cardTitled: () => false, poll() {} });
  vm.runInContext(line(LOGIC, "const handMade = ") + line(LOGIC, "function handMadeNote(") + line(LOGIC, "function handMadeTyped(") +
    block(LOGIC, "function handMadeHolds(") + between(LOGIC, "function handMadeLeave(", "// what each page says of itself"), p.ctx);
  // left empty: the gate answers the discard and the page drops the card; the board hears nothing
  run(p.ctx, `handMadeNote("p~op6")`);
  run(p.ctx, `handMadeLeave([])`);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(p.dropped, ["p~op6"]);
  assert.deepEqual(p.sent, [], "an empty card's discard reached the board");
  // named: not left empty, so nothing is asked for
  run(p.ctx, `handMadeNote("p~op7"); handMadeTyped("p~op7")`);
  run(p.ctx, `handMadeLeave([])`);
  // words in its box, kept as a draft: not left empty either
  p.drafts.set("p~op8", { text: "some words", files: [] });
  run(p.ctx, `handMadeNote("p~op8")`);
  run(p.ctx, `handMadeLeave([])`);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(p.dropped, ["p~op6"], "a card with a name or words was dropped");
});

// ---- the phone: the operations behind the card ------------------------------------

interface Op { id: string; kind: string; state: string; tries: number; drop?: boolean; project: string; src: string; fresh?: boolean; refused?: boolean }
function phone(kept: object[] = [], realLanding = false, storage?: Map<string, string>) {
  let now = 1_800_000_000_000;
  const stored = storage || new Map<string, string>([["pendops", JSON.stringify(kept)]]);
  const timers = new Map<number, () => void>();
  let timer = 0;
  const sent: Sent[] = [], notes: string[] = [], landed: string[] = [], deferred: (() => void)[] = [];
  let answer: (url: string) => unknown = () => { throw new TypeError("Load failed"); };   // the board out of reach
  const sandbox: Record<string, unknown> = {
    Date: { now: () => now },
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v),
      removeItem: (k: string) => stored.delete(k) },
    setTimeout(fn: () => void, ms?: number) { if (ms === 0) { deferred.push(fn); return 0; } timers.set(++timer, fn); return timer; },
    clearTimeout: (id: number) => timers.delete(id),
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => "minted-" + (++timer) },
    async fetch(url: string, init?: Sent["init"]) { sent.push({ url, init }); return answer(url); },
    document: { getElementById: () => ({ classList: { toggle() {} }, setAttribute() {} }), addEventListener() {} },
    tracePhone() { return null; }, endPhoneTrace() {}, phoneTraceState: () => ({}),
    phoneEnterAgain: null, clearPhoneEnterAgain() {}, letGoTitleCatch() {},
    lastRev: null, poll() {}, renderTickets() {},
    sendHoldPress() {}, sendHoldDone() {},
    drawerNote: (text: string) => notes.push(text),
    els: {}, homeOpen: false, activeProject: "facilitator", macHost: false,
    lastState: { boxes: [{ id: "m1", bucket: "meta", project: "facilitator" }] } as { boxes: { id: string; bucket?: string; project?: string }[] },
    apply() {}, deselect() {}, selectedId: null, pendingFocus: null, createRevFloor: null, Response, addEventListener() {},
    draftOf: () => null, trayParked: new Map(), outboxAhead: () => false,
  };
  sandbox["window"] = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(line(LOGIC, "const RETRY_MIN_MS") + block(LOGIC, "function backoffMs(") + line(LOGIC, "const OP_CERTAIN_MS") +
    line(LOGIC, "const OP_TRY_MS") + block(LOGIC, "function newOpId(") + HAND_MADE + STAND, ctx);
  vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making") + block(PHONE, "function resendOp("), ctx);
  vm.runInContext(between(PHONE, "let opWoke = ", "// the Mac board puts the caret"), ctx);
  ctx["drawerNote"] = (text: string) => notes.push(text);   // what the reader is told
  if (!realLanding) ctx["landCreate"] = (op: { id: string }) => landed.push(op.id);
  return {
    ctx, sent, notes, landed, deferred, stored,
    ops: () => run<Op[]>(ctx, "ops"),
    answerWith(fn: (url: string) => unknown) { answer = fn; },
    tick(ms: number) { now += ms; },
    async settle() { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); },
    async wake() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } run(ctx, "wakeOps()"); await this.settle(); },
    // the plus, as createCard leaves it: the card is minted and its stand-in drawn
    async press() {
      const op = run<Op>(ctx, `mintOp("create", { project: "facilitator", src: "phone-key" })`);
      op.fresh = true;
      run(ctx, "standBox(ops[ops.length - 1])");
      run(ctx, `handMadeNote(standId(ops[ops.length - 1].id))`);
      run(ctx, "runOps(laneOf(ops[ops.length - 1]))");
      await this.settle();
      return op;
    },
  };
}
const opOf: (url: string) => string | null = url => new URLSearchParams(url.split("?")[1]).get("op");
// the empty-card guard every page shares (handMadeLeave): a card left with nothing in it is asked to be discarded
const HAND_MADE = line(LOGIC, "const handMade = ") + line(LOGIC, "function handMadeNote(") + line(LOGIC, "function handMadeTyped(") +
  block(LOGIC, "function handMadeHolds(") + between(LOGIC, "function handMadeLeave(", "// ---- a card made before the board has it");

test("every press makes its own card, each under its own operation id, and the stand-ins stand in the reading after their project's cards", async () => {
  const p = phone();
  p.answerWith(() => { throw new TypeError("Load failed"); });
  const first = await p.press(), second = await p.press();
  assert.notEqual(first.id, second.id);
  assert.equal(p.ops().length, 2);
  assert.deepEqual(p.sent.map(s => opOf(s.url)).sort(), [first.id, second.id].sort(), "each card is asked for under its own id");
  const boxes = run<{ id: string; standIn?: string; project: string }[]>(p.ctx, `withStands([{ id: "m1", bucket: "meta", project: "facilitator" }, { id: "m2", bucket: "doing", project: "facilitator" }])`);
  assert.deepEqual(plain(boxes.map(b => b.id)), ["m1", "p~" + first.id, "p~" + second.id, "m2"]);
  assert.deepEqual(plain(boxes.filter(b => b.standIn).map(b => b.standIn)), ["pending", "pending"]);
  // the same record every reading: the card and its ticket never change hands under the reader
  assert.equal(boxes[1], run(p.ctx, "standBoxes.get(ops[0].id)"));
  assert.equal(run<{ id: string }[]>(p.ctx, `withStands([])`)[0], boxes[1]);
});

test("a card left empty is dropped on the device, never asked for again, and discarded if the request already out made it", async () => {
  const p = phone([], true);
  run(p.ctx, "handMadeView = { shown: () => [], more: () => false }");
  const op = await p.press();
  assert.equal(p.sent.length, 1);
  // the reader leaves it empty: the gate hands the discard to the page
  run(p.ctx, `dropCreate(${JSON.stringify("p~" + op.id)})`);
  assert.equal(op.drop, true, "the card is not marked dropped");
  assert.equal(run<{ id: string }[]>(p.ctx, "withStands([])").length, 0, "a dropped card is drawn again by the next reading");
  assert.equal(JSON.parse(p.stored.get("pendops")!)[0].drop, true, "the drop is not kept for a reload");
  assert.equal(p.deferred.length, 1, "the card leaves on the next turn, not inside the pass that asked");
  // the board can be reached again: the card is not asked for again, and its receipt is
  p.answerWith(url => url.startsWith("/create")
    ? { ok: true, status: 200, json: async () => ({ ok: true, id: "m5", rev: 3, card: { id: "m5" } }) }
    : { ok: true, status: 200, json: async () => ({ ok: true }) });
  await p.wake();
  assert.equal(p.sent.filter(s => s.url.startsWith("/create")).length, 1, "a card left empty was asked for again");
  assert.deepEqual(plain(run<string[]>(p.ctx, "askIds()")), [op.id], "a reading does not ask the board about the card left empty");
  // the reading's receipt says the request already out made it: the card is discarded at once, never shown
  run(p.ctx, `reconcileOps({ ${JSON.stringify(op.id)}: { status: "applied", result: { ok: true, id: "m5" } } })`);
  await p.settle();
  assert.ok(p.sent.some(s => s.url === "/discard?box=m5" && s.init?.method === "POST"), "the card the board made was not discarded");
  assert.equal(p.ops().length, 0);
  assert.equal(JSON.parse(p.stored.get("pendops")!).length, 0);
});

test("a card left empty that the board never made is let go once the board's word on it is sure, and nothing is discarded", async () => {
  const p = phone();
  const op = await p.press();   // its one request did not get through
  run(p.ctx, `dropCreate(${JSON.stringify("p~" + op.id)})`);
  assert.equal(p.ops().length, 1);
  const unknown = `({ ${JSON.stringify(op.id)}: { status: "unknown" } })`;
  // "unknown" from a reading asked while that request could still be on its way proves nothing
  run(p.ctx, `reconcileOps(${unknown}, Date.now())`);
  assert.equal(p.ops().length, 1, "a card left empty was let go while its request could still land");
  p.tick(31 * 1000);
  run(p.ctx, `reconcileOps(${unknown}, Date.now())`);
  assert.equal(p.ops().length, 0);
  assert.equal(JSON.parse(p.stored.get("pendops")!).length, 0);
  assert.deepEqual(p.sent.map(s => s.url.split("?")[0]), ["/create"], "something more than the one request reached the board");
});

test("a card never got through and left empty is simply gone, and one kept across a reload is not shown after it was dropped", async () => {
  const p = phone();
  const op = await p.press();
  // nothing reached the board (the request failed), and it has been tried a while: it is still marked, not removed
  assert.equal(op.tries, 1);
  run(p.ctx, `dropCreate(${JSON.stringify("p~" + op.id)})`);
  assert.equal(p.ops().length, 1);
  // after a reload the dropped card is not drawn, and not asked for again
  const reloaded = phone([], false, p.stored);
  run(reloaded.ctx, "loadOps()");
  assert.equal(run<{ id: string }[]>(reloaded.ctx, "withStands([])").length, 0);
  await reloaded.wake();
  assert.deepEqual(reloaded.sent, [], "a card left empty was asked for again after a reload");
  // one that was never sent (no try at all), or that the board turned down, is removed outright
  const quiet = phone([{ id: "never-sent", kind: "create", project: "facilitator", src: "phone-key", ts: 1_800_000_000_000,
    tries: 0, waiting: false, asked: 0, state: "pending" }, { id: "turned-down", kind: "create", project: "facilitator",
    src: "phone-key", ts: 1_800_000_000_000, tries: 1, waiting: false, asked: 0, state: "failed", by: "board", refused: true }]);
  run(quiet.ctx, "loadOps()");
  run(quiet.ctx, `dropCreate("p~never-sent"); dropCreate("p~turned-down")`);
  assert.equal(quiet.ops().length, 0);
});

test("a name typed before the card is made is kept for the reload, and the stand-in is drawn with it", async () => {
  const p = phone();
  const op = await p.press();
  const stand = "p~" + op.id;
  await run<Promise<Response>>(p.ctx, `window.fetch("/title?box=" + ${JSON.stringify(stand)}, { method: "POST", body: "My plan" })`);
  // the browser keeps its storage across a reload
  const reloaded = phone([], false, p.stored);
  run(reloaded.ctx, "loadOps()");
  const boxes = run<{ id: string; title: string }[]>(reloaded.ctx, "withStands([])");
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].id, stand);
  assert.equal(boxes[0].title, "My plan");
});

test("the arrow on a card that did not get through is allowed after a refusal, and a refusal keeps the card", async () => {
  const p = phone();
  const op = await p.press();
  p.answerWith(() => ({ ok: false, status: 409, json: async () => ({ error: "no room" }) }));
  await p.wake();
  assert.equal(op.state, "failed");
  assert.equal(op.refused, true);
  assert.equal(p.ops().length, 1, "a refused card is not kept for the arrow");
  assert.equal(run<{ standIn: string }>(p.ctx, "standBox(ops[0])").standIn, "failed");
  run(p.ctx, "resendOp(ops[0])");
  assert.equal(op.state, "pending");
  assert.equal(op.refused, false);
  assert.equal(run<{ standIn: string }>(p.ctx, "standBox(ops[0])").standIn, "pending");
});

test("a send for a card the board has not made waits for it, and goes up under the board's id once it is made", async () => {
  const p = phone();
  const op = await p.press();
  const stand = "p~" + op.id;
  p.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
  const send = run<{ id: string; box: string }>(p.ctx, `mintOp("send", { box: ${JSON.stringify(stand)}, text: "typed early" })`);
  const before = p.sent.length;
  run(p.ctx, `runOps("send:" + ${JSON.stringify(stand)})`);
  await p.settle();
  assert.equal(p.sent.length, before, "a message for a card the board has not made was sent");
  assert.equal(run(p.ctx, "ops.length"), 2);
  assert.equal(send.box, stand);
  // the page's own rule that stops the lane
  assert.match(between(PHONE, "function runOps(", "\nasync function tryOp("), /isStandIn\(op\.box\) && createOf\(op\.box\)/);
});

test("the ticket wears the ring while the card is on its way, the red arrow when it did not get through, and nothing once it is made", () => {
  assert.match(PHONE, /const ROW_MARKS = \["working", "seen", "yours", "queuedc", "donec", "testc", "settled", "pendc", "failc", "paused"\]/);   // new bits go at the end, so every bit keeps its place
  assert.match(PHONE, /b\.standIn === "pending" \? ROW_PEND : b\.standIn === "failed" \? ROW_FAIL : 0/);
  assert.match(PHONE, /standMark\(meta, marks & ROW_PEND \? "ring" : marks & ROW_FAIL \? "fail" : ""\)/);
  assert.match(PHONE, /closest\?\.\("\.answretry"\)/);
  // the Mac board's ticket row and its list's signature
  assert.match(MAC, /b\.standIn === "pending" \? " pendc" : b\.standIn === "failed" \? " failc" : ""/);
  assert.match(MAC, /standMark\(meta, b\.standIn === "pending" \? "ring" : "fail"\)/);
  assert.match(between(MAC, "function rowFace(", "\n}\n"), /\(b\.standIn \|\| ""\)/);   // the row is drawn again when its mark changes
  const css = read("card-tokens.css");
  assert.match(css, /\.trow\.pendc, \.trow\.failc, \.trow\.queuedc\.pendc, \.trow\.queuedc\.failc\{/);
  assert.match(css, /\.tmeta > \.answmark\[data-kind=ring\] \.tsqring\{/);
});

// ---- the Mac board: the same card, the same operation id --------------------------------

interface MacOp { id: string; project: string; src: string; tries: number; state: string; drop?: boolean; refused?: boolean; tried?: number }
function mac(stored: Record<string, string> = {}) {
  let now = 1_800_000_000_000;
  const store = new Map<string, string>(Object.entries(stored));
  const sent: Sent[] = [], refused: unknown[] = [], applied: string[][] = [], deferred: (() => void)[] = [], sleeps: number[] = [];
  let answer: (url: string) => unknown = () => { throw new TypeError("Load failed"); };
  let wake: () => void = () => undefined;
  const listBox = { dataset: { order: "" } };
  const sandbox: Record<string, unknown> = {
    Date: { now: () => now },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k) },
    setTimeout(fn: () => void, ms?: number) { if (ms === 0) { deferred.push(fn); return 0; } sleeps.push(ms || 0); wake = fn; return 1; },
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => "mac-op-" + sent.length + "-" + Math.random().toString(36).slice(2, 6) },
    async fetch(url: string, init?: Sent["init"]) { sent.push({ url, init }); return answer(url); },
    createRefused: (said: unknown) => refused.push(said),
    poll() {}, deselect() {}, draftOf: () => null, trayParked: new Map(), outboxAhead: () => false,
    projectReady: true, document: { querySelector: () => listBox }, miniEls: {} as Record<string, unknown>, miniEditPending: null as string | null,
    miniGo(id: string | null) { sandbox["miniId"] = id; store.set("minibox.facilitator", id || ""); },
    els: {}, selectedId: null, shownId: null, miniId: null, activeProject: "facilitator", curWs: () => ({ id: "w1" }),
    lastState: { boxes: [{ id: "m1", bucket: "meta", project: "facilitator" }] } as { boxes: { id: string; bucket?: string; project?: string }[] },
    apply(state: { boxes: { id: string }[] }) { applied.push(state.boxes.map(b => b.id)); },
  };
  sandbox["window"] = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(line(LOGIC, "const RETRY_MIN_MS") + block(LOGIC, "function backoffMs(") + line(LOGIC, "const OP_TRY_MS") +
    block(LOGIC, "function newOpId(") + block(LOGIC, "async function askReceipt(") + HAND_MADE + STAND, ctx);
  vm.runInContext(between(MAC, "async function newCard(project, how, small = false){", "// a card the board turned down (an answer"), ctx);
  vm.runInContext(block(LOGIC, "function createKeys(") + block(MAC, "function miniCreate(e){"), ctx);
  return {
    ctx, sent, refused, applied, deferred, sleeps, store, listBox,
    ops: () => run<MacOp[]>(ctx, "macCreates"),
    answerWith(fn: (url: string) => unknown) { answer = fn; },
    tick(ms: number) { now += ms; },
    async settle() { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); },
    wakeSleep() { const fn = wake; wake = () => undefined; fn(); },
  };
}

test("the Mac opens the new card at once and asks the board under the card's one operation id, sent again under it when the board is out of reach", async () => {
  const m = mac();
  run(m.ctx, `newCard("facilitator", "mac-key")`);
  // before any answer: the card is drawn, selected for its name, and kept for a reload
  assert.equal(m.applied.length, 1, "the card did not open in the press");
  const [op] = m.ops();
  assert.deepEqual(m.applied[0], ["m1", "p~" + op.id]);
  // the list is narrowed to the open workspace, so the stand-in stands in it
  assert.equal(run(m.ctx, "macStands.get(macCreates[0].id).ws"), "w1");
  assert.equal(m.store.get("focusbox"), "p~" + op.id);
  assert.equal(JSON.parse(m.store.get("pendcreates")!)[0].id, op.id, "the card is not kept for a reload");
  await m.settle();
  assert.equal(m.sent.length, 1);
  assert.equal(m.sent[0].url, `/create?project=facilitator&op=${encodeURIComponent(op.id)}&src=mac-key`);
  // the board is out of reach: asked again, under the same id, after a wait
  assert.equal(m.sleeps.length, 1);
  m.wakeSleep();
  await m.settle();
  assert.equal(m.sent.length, 2);
  assert.equal(opOf(m.sent[1].url), op.id, "the second request is under another operation id");
  assert.equal(op.state, "pending");
});

test("the Mac's card refused by the board keeps its card, wears the failed mark, says why, and the arrow asks again", async () => {
  const m = mac();
  m.answerWith(() => ({ ok: false, status: 409, json: async () => ({ error: "no room" }) }));
  run(m.ctx, `newCard("facilitator", "mac-plus")`);
  await m.settle();
  const [op] = m.ops();
  assert.equal(op.state, "failed");
  assert.deepEqual(m.refused, [{ error: "no room" }]);
  assert.equal(run<{ standIn: string }>(m.ctx, "macStandBox(macCreates[0])").standIn, "failed");
  m.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m60" }) }));
  run(m.ctx, `macCreateAgain("p~" + macCreates[0].id)`);
  assert.equal(op.state, "pending");
  await m.settle();
  assert.equal(m.sent.length, 2);
  assert.equal(opOf(m.sent[1].url), op.id, "the arrow asked under another operation id");
});

test("the Mac keeps a card across a reload and asks for it again under its id", async () => {
  const kept = [{ id: "kept-mac", project: "facilitator", src: "mac-key", ts: 1_800_000_000_000 - MINUTE, tries: 1, state: "pending" }];
  const m = mac({ pendcreates: JSON.stringify(kept) });
  assert.deepEqual(plain(m.ops().map(o => o.id)), ["kept-mac"]);
  m.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m61" }) }));
  run(m.ctx, "macCreatesWake()");
  await m.settle();
  assert.deepEqual(m.sent.map(s => opOf(s.url)), ["kept-mac"]);
  assert.equal(m.ops().length, 0);
  assert.equal(JSON.parse(m.store.get("pendcreates")!).length, 0);
});

test("the Mac's card left empty is never asked for again: its receipt says whether the board made it, which is then discarded", async () => {
  const now = 1_800_000_000_000;
  const kept = [
    { id: "made-mac", project: "facilitator", src: "mac-key", ts: now - MINUTE, tries: 1, tried: now - 1000, state: "pending" },
    { id: "lost-mac", project: "facilitator", src: "mac-key", ts: now - MINUTE, tries: 1, tried: now - 1000, state: "pending" }];
  const m = mac({ pendcreates: JSON.stringify(kept) });
  run(m.ctx, "handMadeView = { shown: () => [], more: () => false }");
  m.answerWith(url => url === "/op?id=made-mac"
    ? { ok: true, status: 200, json: async () => ({ status: "applied", kind: "create", result: { ok: true, id: "m61" } }) }
    : url.startsWith("/op?") ? { ok: true, status: 200, json: async () => ({ status: "unknown" }) }
    : { ok: true, status: 200, json: async () => ({ ok: true, action: "deleted" }) });
  // the empty guard: left empty while the request is out, each is dropped and never shown again
  run(m.ctx, `macDropCreate("p~made-mac"); macDropCreate("p~lost-mac")`);
  assert.deepEqual(plain(m.ops().map(o => o.drop)), [true, true]);
  assert.deepEqual(run<{ id: string }[]>(m.ctx, "macWithStands([])").length, 0, "a card left empty is drawn again");
  run(m.ctx, "macCreatesWake()");   // a reload asks about them the same way
  await m.settle();
  // the board made one from the request already out: discarded at once
  assert.ok(m.sent.some(s => s.url === "/discard?box=m61"), "the card the board made was not discarded");
  assert.deepEqual(plain(m.ops().map(o => o.id)), ["lost-mac"]);
  // the other never reached the board: "unknown" while its request could still land proves nothing
  assert.ok(m.sent.some(s => s.url === "/op?id=lost-mac"));
  assert.deepEqual(plain(m.ops().map(o => o.id)), ["lost-mac"], "a card left empty was let go while its request could still land");
  m.tick(31 * 1000);
  m.wakeSleep();
  await m.settle();
  assert.equal(m.ops().length, 0);
  assert.equal(JSON.parse(m.store.get("pendcreates")!).length, 0);
  assert.deepEqual(m.sent.filter(s => s.url.startsWith("/create")), [], "a card left empty was asked for again");
  assert.deepEqual(m.sent.filter(s => s.url.startsWith("/discard")).map(s => s.url), ["/discard?box=m61"]);
});

test("the small card's key opens the card at once, under its own source, with its name ready, and the box it shows goes to the board's id when the card is made", async () => {
  const m = mac();
  m.answerWith(() => new Promise(() => undefined));   // the board is slow: no answer yet
  run(m.ctx, `miniCreate()`);
  assert.equal(m.applied.length, 1, "the small card's card did not open in the press");
  const [op] = m.ops();
  assert.equal(op.src, "mac-small-card-key");
  assert.equal(op.project, "facilitator");
  assert.deepEqual(m.applied[0], ["m1", "p~" + op.id]);
  // the small card shows the stand-in with its name to be opened; the large card is not sent to it
  assert.equal(run(m.ctx, "miniId"), "p~" + op.id);
  assert.equal(run(m.ctx, "miniEditPending"), "p~" + op.id);
  assert.equal(m.store.get("focusbox"), undefined);
  await m.settle();
  assert.equal(m.sent[0].url, `/create?project=facilitator&op=${encodeURIComponent(op.id)}&src=mac-small-card-key`);
  // the board answers: the box and its place in the small card go to the board's id
  const box = {};
  m.listBox.dataset.order = "m1,p~" + op.id + ",m2";
  run(m.ctx, `miniEls["p~" + macCreates[0].id] = ${JSON.stringify(box)}`);
  run(m.ctx, `macMiniLanded("p~" + macCreates[0].id, "m70")`);
  assert.equal(run(m.ctx, `Object.keys(miniEls).join()`), "m70");
  assert.equal(run(m.ctx, "miniId"), "m70");
  assert.equal(m.listBox.dataset.order, "m1,m70,m2", "the list's order did not follow, so the box holding the caret would be moved");
  assert.equal(run(m.ctx, "miniEditPending"), "m70");
  assert.equal(m.store.get("minibox.facilitator"), "m70");
});
