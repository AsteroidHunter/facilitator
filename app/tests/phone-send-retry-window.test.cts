// Node-only: the phone's own sending loop, run from m.html's real code on a
// faked clock, with the network and the drawing as doubles. What is pinned: a
// send is tried again on its own for 15 minutes from the press and never after,
// across a reload too; past that it wears the red mark (not delivered) with its
// words kept; the arrow sends it again under the same operation id, so the
// board can never land it twice; and a send the board has confirmed is never
// marked as not delivered.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const PHONE = read("m.html");
const LOGIC = read("card-logic.js");
function between(source: string, start: string, end: string) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const line = (source: string, start: string) => between(source, start, "\n") + "\n";
const MINUTE = 60 * 1000;

function phone(kept: PhoneSendRetryKeptOp[] = [], macHost = false) {
  let now = 1_800_000_000_000;
  const stored = new Map([["pendops", JSON.stringify(kept)]]);
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let timer = 0;
  const sent: { url: string; body: BodyInit | null | undefined }[] = [], landed: string[] = [], drawn: PhoneSendRetrySentRow[][] = [];
  let answer: (url: string) => unknown = () => { throw new TypeError("Load failed"); };   // the board out of reach
  const ctx = vm.createContext({
    Date: { now: () => now },
    localStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
    setTimeout(fn, ms) { timers.set(++timer, { fn, ms }); return timer; },
    clearTimeout: id => timers.delete(id),
    AbortSignal: { timeout: () => undefined },
    crypto: { randomUUID: () => "minted-" + (++timer) },
    async fetch(url, init) { sent.push({ url, body: init && init.body }); return answer(url); },
    document: { getElementById: () => ({ classList: { toggle() {} }, setAttribute() {} }) },
    tracePhone() { return null; }, endPhoneTrace() {}, phoneTraceState: () => ({}), askReceipt: async () => null,
    // a send waiting on its files has its own record (card-logic.js: outboxOf, outboxAct); none here
    outboxOf: () => null, outboxAct: () => false, outboxDone() {}, sentCurseFree: () => null, sentRefsFor: () => null,
    phoneEnterAgain: null, clearPhoneEnterAgain() {}, letGoTitleCatch() {}, drawerNote() {},
    lastRev: null, poll() {}, lastState: null, renderTickets() {},
    sendHoldPress() {}, sendHoldDone() {},   // the card's grey while a send is out, which send-grey-hold.test.cts runs
    composeBack() {},   // the line a send moved at the press, stepped back, which compose-lines-unit.test.cts runs
    macHost,   // false on the phone itself; true in the Mac's narrow window, whose sends say so (&device=mac-narrow)
    els: { 1: { sentItems: [] } },
  } satisfies PhoneSendRetrySandbox) as PhoneSendRetryContext;
  vm.runInContext(line(LOGIC, "const RETRY_MIN_MS") + block(LOGIC, "function backoffMs(") +
    line(LOGIC, "const OP_CERTAIN_MS") + line(LOGIC, "const OP_TRY_MS") + block(LOGIC, "function newOpId(") +
    block(LOGIC, "function sentPlaceOf(") + block(LOGIC, "function sentFromQuery(") +
    // a new card is drawn from a stand-in the page makes at the press
    between(LOGIC, "// ---- a card made before the board has it", "// The card on screen stands raised"), ctx);
  vm.runInContext(block(PHONE, "function sentOf(") + block(PHONE, "function opPlace(") + block(PHONE, "function opBadge(") +
    between(PHONE, "function resendOp(", "// a new answer that waited"), ctx);
  vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making"), ctx);
  // what the card shows: the rows drawn for its unsent messages, and the
  // messages that moved to the confirmed ones
  ctx.drawSent = (el, id) => drawn.push(ctx.sentOf(el, id).map(r => ({ text: r.text, op: r.op, badge: r.badge })));
  ctx.landSend = op => landed.push(op.id);
  const ops = () => vm.runInContext("ops", ctx);
  return {
    ctx, sent, landed, drawn, ops, timers,
    stored: (): PhoneSendRetryKeptOp[] => JSON.parse(stored.get("pendops") || "[]"),
    answerWith(fn: (url: string) => unknown) { answer = fn; },
    tick(ms: number) { now += ms; },
    now: () => now,
    // the loop working one card's sends, to its end or to its next sleep
    async settle() {
      for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
    },
    // the sleep between two tries ends
    async wake() {
      for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); }
      await this.settle();
    },
  };
}
const ok = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });

test("a send from the Mac's narrow window says where it is, as every try of the same operation, and the phone's own does not", async () => {
  for (const [macHost, via, want] of [[true, "", "&device=mac-narrow"], [true, "dictation", "&via=dictation&device=mac-narrow"],
                                      [false, "", ""], [false, "dictation", "&via=dictation"]] as const) {
    const p = phone([], macHost);
    p.answerWith(ok);
    const op = p.ctx.mintOp("send", { box: "1", text: "Hello from a page", ...(via ? { via } : {}) });
    p.ctx.runOps("send:1");
    await p.settle();
    assert.equal(p.sent.length, 1);
    assert.equal(p.sent[0].url, `/send?box=1&op=${op.id}${want}`, `macHost ${macHost}, via ${via || "none"}`);
  }
  // a create has no such word
  const q = phone([], true);
  q.answerWith(ok);
  q.ctx.mintOp("create", { project: "facilitator", text: "" });
  q.ctx.runOps("create:facilitator");
  await q.settle();
  assert.ok(q.sent.every(s => !s.url.includes("device=")), "a create carried a device");
});
const opOf: (url: string) => string | null = url => new URLSearchParams(url.split("?")[1]).get("op");

test("the phone tries a send on its own for 15 minutes, not half a day", () => {
  assert.match(PHONE, /const OP_GIVE_UP_MS = 15 \* 60 \* 1000;/);
  assert.doesNotMatch(PHONE, /12 \* 3600 \* 1000/);
});

test("a send kept across a reload and pressed more than 15 minutes ago is not sent again on its own and shows not delivered, words kept", async () => {
  const pressed = 1_800_000_000_000 - 15 * MINUTE - 1000;
  const p = phone([{ id: "kept-old-1", kind: "send", box: "1", text: "Meant a while ago", ts: pressed,
    tries: 4, waiting: true, asked: 0, state: "pending" }]);
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  assert.equal(p.sent.length, 0, "a send went out after the 15 minutes");
  const [op] = p.ops();
  assert.equal(op.state, "unsure");
  assert.equal(p.ctx.opBadge(op), "fail", "the row does not wear the red mark");
  assert.deepEqual(p.drawn.at(-1), [{ text: "Meant a while ago", op: "kept-old-1", badge: "fail" }]);
  assert.deepEqual(p.stored().map(o => [o.id, o.state, o.text, o.ts]), [["kept-old-1", "unsure", "Meant a while ago", pressed]],
    "the words or the press time were not kept for the next reload");
  // nothing more goes out however long the phone stays open
  p.tick(30 * MINUTE);
  p.ctx.wakeOps();
  await p.wake();
  assert.equal(p.sent.length, 0);
});

test("a send the board does not answer is tried again until 15 minutes after the press, then stops and shows not delivered", async () => {
  const p = phone();
  const op = p.ctx.mintOp("send", { box: "1", text: "Hello board" });
  p.ctx.runOps("send:1");
  await p.settle();
  assert.equal(p.sent.length, 1, "the first try did not go out");
  assert.equal(p.ctx.opBadge(op), "ring", "a send being tried again on its own wears the ring");
  // still inside the window: the next try goes out under the same id
  p.tick(14 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 2);
  assert.equal(op.state, "pending");
  // past the window: the loop stops before another try
  p.tick(MINUTE + 1000);
  await p.wake();
  assert.equal(p.sent.length, 2, "a try went out after the 15 minutes");
  assert.equal(op.state, "unsure");
  assert.equal(p.ctx.opBadge(op), "fail");
  assert.equal(p.timers.size, 0, "the loop is still sleeping toward another try");
  assert.ok(p.sent.every(s => opOf(s.url) === op.id && s.body === "Hello board"));
});

test("the arrow on a send that is not delivered sends it again under the same operation id, and it lands once", async () => {
  const p = phone([{ id: "kept-old-2", kind: "send", box: "1", text: "Try me again",
    ts: 1_800_000_000_000 - 40 * MINUTE, tries: 9, waiting: false, asked: 0, state: "unsure" }]);
  p.ctx.loadOps();
  const [op] = p.ops();
  assert.equal(p.ctx.opBadge(op), "fail");
  p.answerWith(ok);
  p.ctx.sentMarkAct(p.ctx.els[1], "kept-old-2", "retry");
  await p.settle();
  assert.equal(p.sent.length, 1, "the arrow did not send it, or sent it more than once");
  assert.equal(opOf(p.sent[0].url), "kept-old-2", "the arrow sent it under a new id");
  assert.equal(p.sent[0].body, "Try me again");
  assert.deepEqual(p.landed, ["kept-old-2"]);
  assert.equal(p.ops().length, 0);
  assert.deepEqual(p.stored(), []);
});

test("the arrow starts a fresh 15 minutes of tries, and they stop again after it", async () => {
  const p = phone([{ id: "kept-old-3", kind: "send", box: "1", text: "Still out of reach",
    ts: 1_800_000_000_000 - 40 * MINUTE, tries: 9, waiting: false, asked: 0, state: "unsure" }]);
  p.ctx.loadOps();
  const [op] = p.ops();
  p.ctx.resendOp(op);
  await p.settle();
  assert.equal(p.sent.length, 1);
  assert.equal(op.state, "pending");
  p.tick(15 * MINUTE + 1000);
  await p.wake();
  assert.equal(op.state, "unsure");
  assert.equal(p.sent.length, 1);
  assert.ok(p.sent.every(s => opOf(s.url) === "kept-old-3"));
});

test("a send the board has confirmed is never marked not delivered, even past the 15 minutes", async () => {
  // its answer was lost and the phone was closed past the window: the first
  // reading after the reload brings the board's receipt before any loop runs
  const p = phone([{ id: "kept-landed", kind: "send", box: "1", text: "It got there",
    ts: 1_800_000_000_000 - 20 * MINUTE, tries: 2, waiting: true, asked: 0, state: "pending" }]);
  p.ctx.loadOps();
  p.ctx.reconcileOps({ "kept-landed": { status: "applied", result: { rev: 3 } } });
  p.ctx.wakeOps();
  await p.settle();
  assert.deepEqual(p.landed, ["kept-landed"]);
  assert.equal(p.ops().length, 0);
  assert.equal(p.sent.length, 0);
  assert.ok(p.drawn.flat().every(r => r.badge !== "fail"), "a confirmed send wore the red mark");
  // and one confirmed on a try inside the window is gone before the window ends
  const q = phone();
  q.answerWith(ok);
  const op = q.ctx.mintOp("send", { box: "1", text: "Straight through" });
  q.ctx.runOps("send:1");
  await q.settle();
  q.tick(16 * MINUTE);
  q.ctx.markUnsure(op, "late");
  q.ctx.wakeOps();
  await q.settle();
  assert.deepEqual(q.landed, [op.id]);
  assert.equal(op.state, "applied");
  assert.equal(q.ops().length, 0);
});

// A card's loop can end without waiting on anything: after a reload, every send
// it finds is past its 15 minutes and is stopped on the spot. That loop must
// still let its card go, or the card's arrow and every later message on it stay
// on the ring in this page with no request made, until the page is closed and
// opened again.
const lanesHeld = (p: ReturnType<typeof phone>): string[] => JSON.parse(vm.runInContext("JSON.stringify(Object.keys(opWorkers))", p.ctx));
const stale = (id: string, text: string): PhoneSendRetryKeptOp =>
  ({ id, kind: "send", box: "1", text, ts: 1_800_000_000_000 - 40 * MINUTE, tries: 6, waiting: true, asked: 0, state: "pending" });

test("after a reload stops an old send, the arrow on it sends it", async () => {
  const p = phone([stale("kept-stale-1", "Typed before the phone slept")]);
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  const [op] = p.ops();
  assert.equal(op.state, "unsure");
  assert.equal(p.sent.length, 0);
  assert.deepEqual(lanesHeld(p), [], "a loop that has ended still holds the card");
  p.answerWith(ok);
  p.ctx.sentMarkAct(p.ctx.els[1], "kept-stale-1", "retry");
  await p.settle();
  assert.deepEqual(p.sent.map(s => opOf(s.url)), ["kept-stale-1"], "the arrow sent nothing");
  assert.equal(p.sent[0].body, "Typed before the phone slept");
  assert.deepEqual(p.landed, ["kept-stale-1"]);
  assert.deepEqual(lanesHeld(p), []);
});

test("after a reload stops an old send, a new message on that card goes out", async () => {
  const p = phone([stale("kept-stale-2", "The old one")]);
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  p.answerWith(ok);
  const next = p.ctx.mintOp("send", { box: "1", text: "Did you get my message" });
  p.ctx.runOps("send:1");
  await p.settle();
  assert.deepEqual(p.sent.map(s => opOf(s.url)), [next.id], "the new message was held behind the stopped one");
  assert.deepEqual(p.landed, [next.id]);
  assert.equal(p.ops()[0].state, "unsure", "the old one was sent again on its own");
});

test("a create kept under owner by an earlier page loads as project and is kept that way", () => {
  const earlier = { id: "kept-owner-create", kind: "create", owner: "garden", src: "phone-plus", box: "",
    text: "", ts: 1_800_000_000_000 - 2 * MINUTE, tries: 1, waiting: true, asked: 0, state: "pending" };
  const p = phone([earlier as unknown as PhoneSendRetryKeptOp]);
  p.ctx.loadOps();
  const [op] = p.ops();
  assert.equal(op.project, "garden");
  assert.equal("owner" in op, false);
  const saved = p.stored();
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].project, "owner" in saved[0]], ["garden", false], "saved back under the new name");
  // one already kept as project is not touched, and a second load changes nothing
  p.ctx.loadOps();
  assert.deepEqual(p.stored(), saved);
});

test("after a reload a new card's old request is sent again under its own id, and the next press makes another card", async () => {
  const p = phone([{ id: "kept-create", kind: "create", project: "facilitator", src: "phone-plus", box: "",
    text: "", ts: 1_800_000_000_000 - 2 * MINUTE, tries: 1, waiting: true, asked: 0, state: "pending" }]);
  Object.assign(p.ctx, { homeOpen: false, activeProject: "facilitator", createSource: () => "phone-plus" });
  const made: string[] = [];
  p.ctx.landCreate = (op: { id: string }) => made.push(op.id);
  p.answerWith(() => ({ ok: true, status: 200, json: async () => ({ ok: true, id: "m9" }) }));
  p.ctx.loadOps();
  p.ctx.wakeOps();
  await p.settle();
  assert.equal(p.sent.length, 1, "the kept card's request was not sent again after the reload");
  assert.equal(opOf(p.sent[0].url), "kept-create");
  assert.deepEqual(made, ["kept-create"]);
  const press = p.ctx.mintOp("create", { project: "facilitator", src: "phone-plus" });
  press.fresh = true;
  p.ctx.runOps("create:" + press.id);
  await p.settle();
  assert.equal(p.sent.length, 2, "the press made no request");
  assert.match(p.sent[1].url, /^\/create\?/);
  assert.equal(opOf(p.sent[1].url), press.id);
  assert.deepEqual(made, ["kept-create", press.id]);
});

// ---- a send waiting on its files (card-logic.js: outboxStart; m.html: letFilesGo) ----------
test("a send waiting on its files stops its lane, and the sends behind it go after it, in the order pressed", async () => {
  const p = phone();
  p.answerWith(ok);
  vm.runInContext("opsStarted = true", p.ctx);
  const video = p.ctx.mintOp("send", { box: "1", text: "see the video below", waitFiles: true });
  const rest = p.ctx.mintOp("send", { box: "1", text: "and the rest" });
  const other = p.ctx.mintOp("send", { box: "2", text: "another card" });
  p.ctx.runOps("send:1");
  p.ctx.runOps("send:2");
  await p.settle();
  assert.deepEqual(p.sent.map(s => s.body), ["another card"], "only the other card's send went");
  // its file is stored: the operation takes the finished message and the lane goes on
  p.ctx.letFilesGo({ op: video.id }, "/uploads/17000-video.mp4\n\nsee the video below");
  await p.settle();
  assert.deepEqual(p.sent.map(s => s.body), ["another card", "/uploads/17000-video.mp4\n\nsee the video below", "and the rest"],
    "the video goes before what was pressed after it");
  assert.deepEqual(p.sent.map(s => opOf(s.url)), [other.id, video.id, rest.id]);
  assert.equal(video.waitFiles, undefined);
});

test("a dictated send waiting on its files keeps where its dictation began, moved on by the files before its words, and says it on every try", async () => {
  const p = phone();
  p.answerWith(ok);
  vm.runInContext("opsStarted = true", p.ctx);
  const words = "About the video, I think it is good";
  const op = p.ctx.mintOp("send", { box: "1", text: words, via: "dictation", viaFrom: words.indexOf("I think"), waitFiles: true });
  // the row the card draws from the operation while its files are on their way keeps the place among the words
  const [row] = p.ctx.sentOf({ sentItems: [] }, "1");
  assert.deepEqual([row.via, row.viaFrom, row.savedFrom], ["dictation", 17, undefined]);
  // the files are stored: the phone lays them out before the words, and the place moves on by what stands before them
  const whole = "/uploads/17000-video.mp4\n\n" + words;
  p.ctx.runOps("send:1");
  p.ctx.letFilesGo({ op: op.id }, whole);
  await p.settle();
  assert.equal(op.text, whole);
  assert.equal(op.viaFrom, whole.indexOf("I think"), "the place was not moved on by the files put before the words");
  assert.equal(whole.slice(op.viaFrom as number), "I think it is good");
  assert.match(p.sent[0].url, new RegExp("&via=dictation&from=" + whole.indexOf("I think") + "(&|$)"), "the try does not say where the dictation begins");
  assert.equal(p.stored()[0]?.viaFrom ?? op.viaFrom, whole.indexOf("I think"));
});

test("a send kept by an older page has no place and says none, and a place kept with an operation is read back after a reload", async () => {
  const kept = [{ id: "kept-old-1", kind: "send", box: "1", text: "About the timer, I think so", via: "dictation", ts: 1_800_000_000_000 - 5 * MINUTE,
                  tries: 0, waiting: false, asked: 0, state: "pending" },
                { id: "kept-new-1", kind: "send", box: "2", text: "About the timer, I think so", via: "dictation", viaFrom: 17, savedFrom: 4,
                  saved: "[x]", ts: 1_800_000_000_000 - 4 * MINUTE, tries: 0, waiting: false, asked: 0, state: "pending" }] as PhoneSendRetryKeptOp[];
  const p = phone(kept);
  p.answerWith(ok);
  p.ctx.loadOps();
  vm.runInContext("opsStarted = true", p.ctx);
  // the rows drawn from the operations read back
  const [old, fresh] = [p.ctx.sentOf({ sentItems: [] }, "1")[0], p.ctx.sentOf({ sentItems: [] }, "2")[0]];
  assert.deepEqual([old.via, old.viaFrom], ["dictation", undefined]);
  assert.deepEqual([fresh.viaFrom, fresh.savedFrom], [17, 4]);
  p.ctx.runOps("send:1");
  p.ctx.runOps("send:2");
  await p.settle();
  const urls = p.sent.map(s => s.url);
  assert.ok(urls.some(url => url.includes("kept-old-1") && url.includes("&via=dictation") && !url.includes("from=")), "an operation with no place said one");
  assert.ok(urls.some(url => url.includes("kept-new-1") && url.includes("&via=dictation&from=17")), "an operation with a place did not say it after the reload");
});

test("a send waiting on its files is kept across a reload, still waiting, and sends nothing until its files are in", async () => {
  const p = phone([{ id: "kept-files-1", kind: "send", box: "1", text: "my words", ts: 1_800_000_000_000 - 40 * MINUTE,
    tries: 0, waiting: false, asked: 0, state: "pending", waitFiles: true }]);
  p.ctx.loadOps();
  const [op] = p.ops();
  assert.equal(op.waitFiles, true, "the reload forgot what it waits for");
  assert.equal(p.ctx.opBadge(op), "", "its files wear the marks, the row wears none");
  p.ctx.wakeOps();
  await p.settle();
  p.tick(60 * MINUTE);
  await p.wake();
  assert.equal(p.sent.length, 0, "it went without its files, or gave up while waiting for them");
  assert.equal(op.state, "pending", "forty minutes of waiting is not an answer from the board");
});

test("a send's words and its record are shown together: the row carries the record while the files are on their way", () => {
  const p = phone();
  const op = p.ctx.mintOp("send", { box: "1", text: "words", waitFiles: true });
  const record = { op: op.id, state: "up", items: [] };
  p.ctx.outboxOf = (id: string) => id === op.id ? record : null;
  const [row] = p.ctx.sentOf({ sentItems: [] }, "1");
  assert.equal(row.pend, record);
  assert.equal(row.stage, "local");
});

test("a send behind one that waited a long time on its files is tried on its own once that one goes, not given up on", async () => {
  const p = phone();
  p.answerWith(ok);
  vm.runInContext("opsStarted = true", p.ctx);
  const video = p.ctx.mintOp("send", { box: "1", text: "the video", waitFiles: true });
  const rest = p.ctx.mintOp("send", { box: "1", text: "and the rest" });
  p.ctx.runOps("send:1");
  await p.settle();
  // a large upload over a slow line: far past the fifteen minutes the sends behind it never had a try in
  p.tick(40 * MINUTE);
  p.ctx.letFilesGo({ op: video.id }, "/uploads/17000-video.mp4\n\nthe video");
  await p.settle();
  assert.deepEqual(p.sent.map(s => opOf(s.url)), [video.id, rest.id], "the send behind it was marked not sent untried");
  assert.equal(p.ops().length, 0);
});

test("taking back a send that waits on its files lets the card's sends behind it go at once", async () => {
  const p = phone();
  p.answerWith(ok);
  vm.runInContext("opsStarted = true", p.ctx);
  p.ctx.ensureCard = () => null;   // the card's row is not what is pinned here
  const video = p.ctx.mintOp("send", { box: "1", text: "the video", waitFiles: true });
  const rest = p.ctx.mintOp("send", { box: "1", text: "and the rest" });
  p.ctx.runOps("send:1");
  await p.settle();
  p.tick(20 * MINUTE);
  p.ctx.takeBackFiles({ op: video.id, box: "1" }, { typed: "the video", stored: [], files: [] });
  await p.settle();
  assert.deepEqual(p.sent.map(s => opOf(s.url)), [rest.id], "the sends behind it waited for the app to come back");
  assert.equal(p.ops().length, 0);
});
