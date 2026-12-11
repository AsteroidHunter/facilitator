// A card turns grey the moment a message is sent to it, on the phone and on the Mac, and no reading
// asked for before the board had the message brings the yellow back (sendHolds, holdSendsPass in
// card-logic.js). Node-only: card-logic.js whole, and the phone's own press, retry loop and receipts
// cut out of m.html, run in a window of doubles with a fake clock and a board that answers when the
// test says so. The page is drawn from the reading it holds, so "grey" is the state each card's
// colour is read from (cardState) in the last list drawn. Every card and message is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const read: (name: string) => string = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const LOGIC = read("card-logic.js");
const PHONE = read("m.html");
function between(source: string, start: string, end: string){
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const MINUTE = 60 * 1000;

interface Card { id: string; state: string | null; pending: number; [field: string]: unknown }
interface Reading { boxes: Card[]; now: number; fetchedAt: number }
// the window the page code runs in, and what the page defines in it
interface Win { [name: string]: any }
interface Answer { status: number; ok: boolean; json: () => Promise<unknown> }

const card = (id: string, extra: Partial<Card> = {}): Card => ({ id, project: "lane", bucket: "meta", title: id, state: "yours",
  replies: 1, agentTs: 1, ts: 1, ball: "you", done: false, parked: false, docked: false, pending: 0, ...extra });
const answer = (status: number, body: object = { ok: true }): Answer =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body });
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(resolve => setImmediate(resolve)); };

// a page holding cards a and b, both waiting on the reader (yellow), and c, which an agent is working on (green).
// drawn is each card's colour in the list as the page last drew it: what apply is handed, which every reading and
// every repaint ends in. Requests wait for the test; a request with no answer made yet is out
function page(cards: Card[] = [card("a"), card("b"), card("c", { state: "working" })]){
  let now = 1_800_000_000_000;
  const requests: { url: string; init?: RequestInit; answer: (a: Answer) => void; fail: (e: Error) => void }[] = [];
  const timers = new Map<number, () => void>();
  let timer = 0;
  const stored = new Map<string, string>();
  class FakeDate extends Date { static override now(){ return now; } }
  const node = () => {
    const classes = new Set<string>();
    return { style: {}, dataset: {}, textContent: "", value: "", classList: { contains: (c: string) => classes.has(c),
      add: (...cs: string[]) => cs.forEach(c => classes.add(c)), remove: (...cs: string[]) => cs.forEach(c => classes.delete(c)),
      toggle(c: string, on?: boolean){ if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); } },
      getAttribute(){ return null; }, setAttribute(){}, removeAttribute(){}, addEventListener(){}, appendChild(){} };
  };
  const ctx = vm.createContext({ Date: FakeDate, console, URLSearchParams, crypto, Set, Map,
    AbortSignal: { timeout: () => undefined },
    setTimeout: (fn: () => void) => { timers.set(++timer, fn); return timer; }, clearTimeout: (id: number) => timers.delete(id),
    setInterval: () => 1, clearInterval(){},
    document: { getElementById: () => node(), createElement: node, body: node(), hidden: true },
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
    window: {}, matchMedia: () => ({ matches: false }), getComputedStyle: () => ({}),
    els: {}, activeProject: "lane", selectedId: "a", drawn: {}, polls: 0, hist: null,
    lastState: { boxes: cards, now: now / 1000, fetchedAt: now },
    fetch: (url: string, init?: RequestInit) => new Promise<Answer>((resolve, reject) =>
      requests.push({ url, init, answer: resolve, fail: reject })),
  }) as Win;
  vm.runInContext(LOGIC, ctx);
  const colours = (state: Reading) => Object.fromEntries(state.boxes.map(b => [b.id, ctx.cardState(b)]));
  ctx.apply = (state: Reading) => { ctx.drawn = colours(state); };
  ctx.poll = () => { ctx.polls++; };
  ctx.syncSent = () => {};   // the panel is drawn from the sent list, which is not what this is about
  ctx.draftSave = () => {};
  for (const { id } of cards) ctx.els[id] = { box: node(), metaNote: node(), meta: node(), sentItems: [] };
  ctx.apply(ctx.lastState);
  return {
    ctx, requests, timers,
    tick(ms: number){ now += ms; },
    now: () => now,
    // a reading as both pages take it: asked at one moment, the board's word on each card, drawn after the hold has its say
    take(asked: number, ...cards: Card[]){
      const state: Reading = { boxes: cards, now: asked / 1000, fetchedAt: asked };
      ctx.holdFlags(state);
      ctx.lastState = state;
      ctx.apply(state);
      return state;
    },
    held: (): string[] => [...vm.runInContext("Object.keys(sendHolds)", ctx)],
  };
}
// the board's word on the three cards, in the order the page holds them, with a changed
const board = (a: Partial<Card> = {}) => [card("a", a), card("b"), card("c", { state: "working" })];
// what the board says of card a once it has the message, and once the agent has answered it
const QUEUED = { state: "queued", pending: 1, ball: "agent" };
const ANSWERED = { state: "yours", pending: 0, replies: 2, agentTs: 5 };

// ---- the Mac: the sent messages of card-logic.js ----

// the sequence the Mac's send makes after the press (doSend in index.html): launch, one try, then landed or failed
async function macSend(p: ReturnType<typeof page>, id = "a", text = "Hello agent"){
  const el = p.ctx.els[id];
  const item = p.ctx.sentLaunch(el, text, "/send?box=" + id);
  const done = (async () => {
    const result = await p.ctx.sentTry(item);
    if (result === "landed") p.ctx.sentLanded(el, item); else p.ctx.sentFailed(el, item, result === "refused");
    return result;
  })();
  return { el, item, done };
}

test("Mac: the card is grey at the press, before the board has said anything", async () => {
  const p = page();
  assert.equal(p.ctx.drawn.a, "yours");
  const send = await macSend(p);
  assert.equal(p.requests.length, 1, "the send is out and unanswered");
  assert.equal(p.ctx.drawn.a, "queued", "the list drawn at the press still shows the card yellow");
  assert.equal(p.ctx.cardState(p.ctx.lastState.boxes[0]), "queued");
  assert.equal(p.ctx.lastState.boxes[0].ball, "me", "the ball stayed with the reader: the lists sort by it");
  assert.ok(p.ctx.lastState.boxes[0].ts > 1_000_000_000, "the card was not stamped with the moment of the send");
  assert.equal(p.ctx.drawn.b, "yours", "a card nothing was sent to changed colour");
  assert.equal(p.ctx.drawn.c, "working", "a green card changed colour");
  p.requests[0].answer(answer(200));
  await send.done;
});

test("Mac: a card that is already grey or green stays as it is, and one waiting on nobody is not turned grey", async () => {
  const p = page();
  await macSend(p, "c");
  assert.equal(p.ctx.drawn.c, "working", "a send to a card the agent is working on turned it grey");
  const q = page();
  q.ctx.lastState.boxes[1].state = "queued";
  q.ctx.lastState.boxes[1].pending = 2;
  await macSend(q, "b");
  assert.equal(q.ctx.lastState.boxes[1].pending, 2, "the unread count of a card already grey was touched");
});

test("Mac: a reading asked for before the board had the message keeps the card grey, and the one asked after takes it over", async () => {
  const p = page();
  const pressed = p.now();
  const send = await macSend(p);
  p.tick(300);
  p.requests[0].answer(answer(200));
  await send.done;
  const landed = p.now();
  assert.equal(p.ctx.drawn.a, "queued");
  // the slow reading: asked at the press, built before the board had the message, drawn only now
  p.tick(7000);
  p.take(pressed + 10, ...board());
  assert.equal(p.ctx.drawn.a, "queued", "a reading asked before the message was saved brought the yellow back");
  // another one asked just before the answer came is no better
  p.take(landed - 1, ...board());
  assert.equal(p.ctx.drawn.a, "queued");
  assert.deepEqual(p.held(), ["a"]);
  // asked after the board confirmed it: the board's word, which is grey too
  p.tick(100);
  p.take(p.now(), ...board(QUEUED));
  assert.equal(p.ctx.drawn.a, "queued");
  assert.deepEqual(p.held(), [], "the grey is still held after the board's own word came");
});

test("Mac: the agent's answer in the first reading asked after the message shows the card yellow, not grey", async () => {
  const p = page();
  const pressed = p.now();
  const send = await macSend(p);
  p.tick(300);
  p.requests[0].answer(answer(200));
  await send.done;
  assert.equal(p.ctx.drawn.a, "queued", "the card was not grey once the board had the message");
  // the slow reading is still out; the agent has answered, and the reading asked after the message says so
  p.tick(4000);
  p.take(p.now(), ...board(ANSWERED));
  assert.equal(p.ctx.drawn.a, "yours", "the card stayed grey over the agent's answer");
  assert.deepEqual(p.held(), []);
  // the slow reading, in the order a page that kept readings in the order they came would see it, changes nothing more
  p.tick(3000);
  p.take(pressed + 10, ...board());
  assert.equal(p.ctx.drawn.a, "yours");
  assert.equal(p.ctx.drawn.b, "yours");
});

test("Mac: a send the board refuses gives the card back to yellow at once, with no reading", async () => {
  const p = page();
  const send = await macSend(p);
  assert.equal(p.ctx.drawn.a, "queued");
  const polls = p.ctx.polls;
  p.requests[0].answer(answer(409, { error: "the card is not open" }));
  assert.equal(await send.done, "refused");
  assert.equal(p.ctx.drawn.a, "yours", "the refused send left the card grey");
  assert.equal(p.ctx.cardState(p.ctx.lastState.boxes[0]), "yours");
  assert.equal(p.ctx.lastState.boxes[0].pending, 0, "the unread count the grey borrowed was kept");
  assert.equal(p.ctx.lastState.boxes[0].ball, "you", "the ball the grey borrowed was kept");
  assert.equal(p.ctx.lastState.boxes[0].ts, 1, "the stamp the grey borrowed was kept");
  assert.deepEqual(p.held(), []);
  assert.equal(p.ctx.polls, polls, "the colour waited for a reading");
});

test("Mac: a send that did not get through is yellow, and the arrow that sends it again makes the card grey again", async () => {
  const p = page();
  const send = await macSend(p);
  p.requests[0].fail(new TypeError("Load failed"));
  assert.equal(await send.done, "failed");
  assert.equal(p.ctx.drawn.a, "yours");
  const retried = p.ctx.sentRetry(send.el, send.item);
  assert.equal(p.ctx.drawn.a, "queued", "the arrow did not turn the card grey again");
  p.requests[1].answer(answer(200));
  await retried;
  p.take(p.now() + 1, ...board(QUEUED));
  assert.equal(p.ctx.drawn.a, "queued");
  assert.deepEqual(p.held(), []);
});

test("Mac: two sends to one card keep it grey until both are in and a reading asked after the second", async () => {
  const p = page();
  const first = await macSend(p, "a", "One");
  const second = await macSend(p, "a", "Two");
  const pressed = p.now();
  p.tick(300);
  p.requests[0].answer(answer(200));
  await first.done;
  p.tick(50);
  p.take(pressed, ...board());   // asked before the first landed, while the second is still out
  assert.equal(p.ctx.drawn.a, "queued", "a reading ended the grey while a send was still out");
  p.requests[1].answer(answer(409, { error: "no" }));
  await second.done;
  assert.deepEqual(p.held(), ["a"], "the refused one ended the grey of the one the board has");
  assert.equal(p.ctx.drawn.a, "queued");
  p.tick(50);
  p.take(p.now(), ...board(QUEUED));
  assert.deepEqual(p.held(), []);
  // and with the board's word after the first drawn while the second was out, the refusal leaves the board's grey
  const q = page();
  const one = await macSend(q, "a", "One");
  const two = await macSend(q, "a", "Two");
  q.requests[0].answer(answer(200));
  await one.done;
  q.tick(50);
  q.take(q.now(), ...board(QUEUED));
  q.requests[1].answer(answer(409, { error: "no" }));
  await two.done;
  assert.equal(q.ctx.drawn.a, "queued", "the refused one ended the grey of the one the board has");
  assert.equal(q.ctx.lastState.boxes[0].ball, "agent");
  assert.deepEqual(q.held(), []);
});

test("Mac: a second send refused after the agent answered the first is yellow at once, with no reading to come", async () => {
  const p = page();
  const first = await macSend(p, "a", "One");
  p.requests[0].answer(answer(200));
  await first.done;
  const second = await macSend(p, "a", "Two");
  // asked after the first landed, while the second is out: the agent has answered the first already
  p.tick(50);
  p.take(p.now(), ...board(ANSWERED));
  assert.equal(p.ctx.drawn.a, "queued", "a reading ended the grey while a send was still out");
  const polls = p.ctx.polls;
  // the landing asked for the saved words' list too (sentCursesRead): the send is the last request out
  p.requests.filter(r => r.url.startsWith("/send?box=a"))[1].answer(answer(409, { error: "no" }));
  assert.equal(await second.done, "refused");
  // the board stands still now, so no reading follows: the card is the board's word already drawn
  assert.equal(p.ctx.drawn.a, "yours", "the refused second send left the card grey over the agent's answer");
  assert.equal(p.ctx.lastState.boxes[0].ball, "you");
  assert.deepEqual(p.held(), []);
  assert.equal(p.ctx.polls, polls, "the colour waited for a reading");
});

test("Mac: a send held for its last words that is no longer on the card lets its grey go", async () => {
  const p = page();
  const el = p.ctx.els.a;
  const item = p.ctx.sentLaunch(el, "Words still coming", "/send?box=a");
  item.held = true;
  assert.equal(p.ctx.drawn.a, "queued");
  el.sentItems = el.sentItems.filter((m: unknown) => m !== item);
  assert.equal(p.ctx.sentFill(el, item, "Words still coming in", false, "/send?box=a"), false);
  assert.equal(p.ctx.drawn.a, "yours", "a send nobody will try kept the card grey");
  assert.deepEqual(p.held(), []);
  assert.equal(p.requests.length, 0);
});

test("Mac: a card put in Done while the send is out is left as the board has it", async () => {
  const p = page();
  await macSend(p);
  p.tick(10);
  p.take(p.now() + 10, card("a", { state: "done", done: true }), card("b"), card("c", { state: "working" }));
  assert.equal(p.ctx.drawn.a, "done");
});

// ---- the phone: the press, the retry loop and the receipts of m.html ----

function phone(cards?: Card[]){
  const p = page(cards);
  const { ctx } = p;
  const landed: string[] = [];
  Object.assign(ctx, { macHost: false, ops: undefined,
    tracePhone: () => null, endPhoneTrace(){}, phoneTraceState: () => ({}), askReceipt: async () => null,
    phoneEnterAgain: null, clearPhoneEnterAgain(){}, letGoTitleCatch(){}, drawerNote(){}, drawCreatePending(){},
    lastRev: null, phoneDictation: null, speechHeard: () => false,
    // the card as makeBox leaves it: the typing row, and the rest the press hands on
    ensureCard: (id: string) => ctx.els[id],
    ComposeFormat: { outgoing: (t: string) => t.trim(), dictated: () => false },
    traySendable: () => false, trayBusy: () => false, trayOwed: () => false, trayMessage: (_el: unknown, typed: string) => typed,
    trayTake(){}, draftClear(){}, composeTurn(){}, captureSentView: () => () => false, armSentMotion: () => ({ play(){} }),
    boxDone: () => false, histExit(){}, drawSent(){},
    // a send's record and the box's hand-back (phone-keyboard-stays.test.cts)
    sendNoted(){} });
  for (const id of Object.keys(ctx.els)) Object.assign(ctx.els[id], { ta: { value: "" }, tick(){} });
  vm.runInContext(between(PHONE, 'const OPS_KEY = "pendops";', "// ---- sending and making") +
    between(PHONE, "function resendOp(", "// a new answer that waited") +
    between(PHONE, "function doSend(", "// why the operations were last woken"), ctx);
  ctx.landSend = (op: { id: string }) => landed.push(op.id);   // what a landing draws is the panel's, not under test
  const press = (id = "a", text = "Hello agent") => { ctx.els[id].ta.value = text; return ctx.doSend(id); };
  return { ...p, landed, press, ops: (): { id: string; state: string }[] => vm.runInContext("ops", ctx),
    // the retry loops, to their end or their next sleep, and the sleep between two tries ended
    async settle(){ await settle(); },
    async wake(){ for (const [id, fn] of [...p.timers]) { p.timers.delete(id); fn(); } await settle(); } };
}

test("Phone: the card is grey at the press, before the board has said anything", async () => {
  const p = phone();
  assert.equal(p.ctx.drawn.a, "yours");
  const op = p.press();
  assert.ok(op, "the press made no operation");
  assert.equal(p.ctx.drawn.a, "queued", "the list drawn at the press still shows the card yellow");
  assert.equal(p.ctx.drawn.b, "yours");
  assert.equal(p.ctx.drawn.c, "working");
  await p.settle();
  assert.equal(p.requests.length, 1, "the send is out and unanswered");
});

test("Phone: a slow reading, asked before the board had the message, keeps the card grey, and the next one takes it over", async () => {
  const p = phone();
  const pressed = p.now();
  p.press();
  await p.settle();
  p.tick(500);
  p.requests[0].answer(answer(200));
  await p.settle();
  assert.equal(p.landed.length, 1);
  assert.equal(p.ops().length, 0);
  // the reading asked at the press comes back 7.4 seconds after it
  p.tick(7000);
  p.take(pressed + 100, ...board());
  assert.equal(p.ctx.drawn.a, "queued", "the slow reading turned the card yellow for the seconds the board's own word took to come");
  p.take(p.now() + 1, ...board(QUEUED));
  assert.equal(p.ctx.drawn.a, "queued");
  assert.deepEqual(p.held(), []);
});

test("Phone: the agent's answer arriving before the slow reading shows the card yellow, as the board has it", async () => {
  const p = phone();
  const pressed = p.now();
  p.press();
  await p.settle();
  p.tick(500);
  p.requests[0].answer(answer(200));
  await p.settle();
  assert.equal(p.ctx.drawn.a, "queued", "the card was not grey once the board had the message");
  p.tick(3000);
  p.take(p.now() + 1, ...board(ANSWERED));
  assert.equal(p.ctx.drawn.a, "yours", "the card stayed grey over the agent's answer");
  p.take(pressed + 100, ...board());
  assert.equal(p.ctx.drawn.a, "yours");
  assert.deepEqual(p.held(), []);
});

test("Phone: a send the board refuses gives the card back to yellow at once", async () => {
  const p = phone();
  p.press();
  await p.settle();
  assert.equal(p.ctx.drawn.a, "queued");
  const polls = p.ctx.polls;
  p.requests[0].answer(answer(409, { error: "the card is not open" }));
  await p.settle();
  assert.equal(p.ops()[0].state, "failed");
  assert.equal(p.ctx.drawn.a, "yours", "the refused send left the card grey");
  assert.equal(p.ctx.lastState.boxes[0].pending, 0);
  assert.deepEqual(p.held(), []);
  assert.equal(p.ctx.polls, polls, "the colour waited for a reading");
});

test("Phone: a second send refused after the agent answered the first is yellow at once", async () => {
  const p = phone();
  p.press("a", "One");
  await p.settle();
  p.requests[0].answer(answer(200));
  await p.settle();
  assert.equal(p.landed.length, 1);
  p.press("a", "Two");
  await p.settle();
  assert.equal(p.requests.length, 2, "the second send is not out");
  p.tick(50);
  p.take(p.now(), ...board(ANSWERED));
  assert.equal(p.ctx.drawn.a, "queued", "a reading ended the grey while the second send was still out");
  p.requests[1].answer(answer(409, { error: "no" }));
  await p.settle();
  assert.equal(p.ctx.drawn.a, "yours", "the refused second send left the card grey over the agent's answer");
  assert.deepEqual(p.held(), []);
});

test("Phone: while the board cannot be reached and the send keeps being tried, the card stays grey, whatever a reading says", async () => {
  const p = phone();
  const pressed = p.now();
  p.press();
  await p.settle();
  p.requests[0].fail(new TypeError("Load failed"));
  await p.settle();
  assert.equal(p.ops()[0].state, "pending");
  assert.equal(p.ctx.drawn.a, "queued");
  // ten minutes of tries, and a reading that did get through, asked long after the press, still says yellow
  for (let i = 0; i < 4; i++){
    p.tick(2 * MINUTE);
    await p.wake();
    const out = p.requests.length;
    p.requests[out - 1].fail(new TypeError("Load failed"));
    await p.settle();
    p.take(p.now(), ...board());
    assert.equal(p.ctx.drawn.a, "queued", "a reading ended the grey while the send was still being tried");
  }
  assert.ok(p.requests.length >= 4, "the retries did not go out");
  assert.equal(p.ops()[0].state, "pending");
  assert.deepEqual(p.held(), ["a"]);
  // the board answers at last: grey stays for the reading asked after it, which has the last word
  p.tick(2 * MINUTE);
  await p.wake();
  p.requests[p.requests.length - 1].answer(answer(200));
  await p.settle();
  p.take(p.now() - 1, ...board());
  assert.equal(p.ctx.drawn.a, "queued");
  p.tick(10);
  p.take(p.now(), ...board(ANSWERED));
  assert.equal(p.ctx.drawn.a, "yours");
  assert.ok(pressed < p.now());
});

test("Phone: a send tried for 15 minutes and given up on is yellow again", async () => {
  const p = phone();
  p.press();
  await p.settle();
  p.requests[0].fail(new TypeError("Load failed"));
  await p.settle();
  assert.equal(p.ctx.drawn.a, "queued");
  p.tick(16 * MINUTE);
  await p.wake();
  assert.equal(p.ops()[0].state, "unsure");
  assert.equal(p.ctx.drawn.a, "yours", "a send nobody is trying any more kept the card grey");
  assert.deepEqual(p.held(), []);
});

test("Phone: the arrow on an unsent message makes the card grey again, and taking the words back leaves it yellow", async () => {
  const p = phone();
  const op = p.press();
  await p.settle();
  p.tick(16 * MINUTE);
  p.requests[0].fail(new TypeError("Load failed"));
  await p.settle();
  await p.wake();
  assert.equal(p.ctx.drawn.a, "yours");
  p.ctx.resendOp(op);
  assert.equal(p.ctx.drawn.a, "queued", "the arrow did not turn the card grey again");
  await p.settle();
  p.requests[p.requests.length - 1].answer(answer(409, { error: "no" }));
  await p.settle();
  assert.equal(p.ctx.drawn.a, "yours");
  p.ctx.takeBack(op);
  assert.equal(p.ctx.drawn.a, "yours");
  assert.deepEqual(p.held(), []);
});

// ---- the list: a card sent on sorts among the grey ones from the press ----

// eight cards waiting on the reader and three the reader wrote on earlier, newest turn first, as the reader's board lists them:
// Y8 on top, Y1 the last of the yellow, then the greys, the newest message first
const lane = (sent: Partial<Card> = {}): Card[] => [
  ...Array.from({ length: 8 }, (_, i) => card("Y" + (i + 1), { ts: i + 1, agentTs: i + 1, ...(i === 6 ? sent : {}) })),
  ...[1, 2, 3].map(n => card("G" + n, { state: "queued", ball: "me", pending: 1, ts: 100 + n, agentTs: n })),
];
const ORDER_AT_REST = "Y8 Y7 Y6 Y5 Y4 Y3 Y2 Y1 G3 G2 G1";
const ORDER_SENT_ON = "Y8 Y6 Y5 Y4 Y3 Y2 Y1 Y7 G3 G2 G1";
const order = (p: { ctx: Win }) => p.ctx.viewPool(p.ctx.lastState).map((b: Card) => b.id).join(" ");
// the card an arrow lands on from the card on screen, as both pages step: the list as drawn, one along
const stepped = (p: { ctx: Win }, from: string, by: number) => {
  const pool: Card[] = p.ctx.viewPool(p.ctx.lastState), at = pool.findIndex(b => b.id === from);
  return pool[(at + by + pool.length) % pool.length].id;
};
// the card on screen changes: the card held where it was sent on takes its real place (select, on both pages)
const moveTo = (p: { ctx: Win }, id: string) => { p.ctx.selectedId = id; p.ctx.releaseHeldOrder(); };

// reply on the second card, the board's reading four seconds away, control+shift+left and then right. the page holds
// no reading with the message in it for those four seconds, and the right arrow used to land on the card just sent on
async function leftAndRight(p: ReturnType<typeof page>, press: () => Promise<void>) {
  vm.runInContext("waitNewestFirst = () => true", p.ctx);
  p.ctx.selectedId = "Y7";
  assert.equal(order(p), ORDER_AT_REST);
  const pressed = p.now();
  await press();
  assert.equal(order(p), ORDER_AT_REST, "the card moved under the reader while the reader was on it");
  p.tick(300);
  p.requests[0].answer(answer(200));
  await settle();
  assert.equal(order(p), ORDER_AT_REST, "the card moved under the reader when the board had the message");
  // control+shift+left, then right: the card the reader sent on is passed over, as it will be once the board has caught up
  assert.equal(stepped(p, "Y7", -1), "Y8");
  moveTo(p, "Y8");
  assert.equal(order(p), ORDER_SENT_ON, "the card sent on did not sort among the grey ones once the reader moved off it");
  assert.equal(stepped(p, "Y8", 1), "Y6", "the right arrow landed back on the card just sent on");
  moveTo(p, "Y6");
  // four seconds on, the reading asked at the press is drawn: nothing moves under the reader
  p.tick(3700);
  p.take(pressed + 10, ...lane());
  assert.equal(order(p), ORDER_SENT_ON, "the late reading dropped the card into the grey ones with the reader on the cards around it");
  assert.equal(stepped(p, "Y6", -1), "Y8");
  // and the reading the board gave after the message puts it where the page already had it
  p.tick(100);
  p.take(p.now(), ...lane({ state: "queued", ball: "me", pending: 1, ts: p.now() / 1000 }));
  assert.equal(order(p), ORDER_SENT_ON, "the board's own word moved the card from where the page had put it");
  assert.deepEqual(p.held(), []);
}

test("Mac: after a reply on the second card, with the board's reading late, left then right passes over the sent card", async () => {
  const p = page(lane());
  await leftAndRight(p, async () => {
    p.ctx.holdListOrder("Y7");   // the press keeps the card in place while the reader is on it, then the bubble goes out
    await macSend(p, "Y7", "A reply on Y7");
  });
});

test("phone: after a reply on the second card, with the board's reading late, left then right passes over the sent card", async () => {
  const p = phone(lane());
  vm.runInContext(between(PHONE, "function navigationPool(", "\n}\n") + "\n}\n" + between(PHONE, "function cardStepTarget(", "\n}\n") + "\n}\n", p.ctx);
  await leftAndRight(p, async () => { p.press("Y7", "A reply on Y7"); await p.settle(); });
  // the phone's own arrow, as it steps: the list as drawn, one along
  vm.runInContext("selectedId = 'Y8'", p.ctx);
  assert.equal(p.ctx.cardStepTarget(1).id, "Y6");
});

test("the grey is kept through the shared step beside holdFlags, and the pages feed it from their own sends", () => {
  // (the pinned strip's own pass, holdPinsPass, follows it in the same step)
  assert.match(LOGIC, /try \{ holdFlagsPass\(state, asked\); holdSendsPass\(state, asked\);( holdPinsPass\(state, asked\);)? \}/);
  assert.match(PHONE, /sendHoldPress\(id, op\.id\);[^\n]*\n\s*runOps\(laneOf\(op\)\);/);
  for (const name of ["sentLaunch", "sentLanded", "sentFailed", "sentRetry", "sentAway"])
    assert.match(between(LOGIC, "function " + name + "(", "\n}\n"), /sendHold(Press|Done)\(/, name);
});

// ---- a send pressed while its files are still going up (the sends that wait on their files) ----

test("Phone: a send pressed while its files are still going up is grey at the press, and the cross on it gives the card back", async () => {
  const p = phone();
  const started: { op: string; box: string }[] = [];
  Object.assign(p.ctx, { trayOwed: () => true, outboxAttached(){}, outboxReturn(){},
    outboxStart: (_el: unknown, box: string, op: string) => { const rec = { op, box }; started.push(rec); return rec; } });
  const op = p.press("a", "With a video still going up");
  assert.ok(op && op.waitFiles, "the press made no send that waits on its files");
  assert.equal(started.length, 1);
  assert.equal(p.ctx.drawn.a, "queued", "the card stayed yellow while the message's files were going up");
  await p.settle();
  assert.equal(p.requests.length, 0, "the message went before its files");
  assert.deepEqual(p.held(), ["a"]);
  // the cross on its files: the words go back in the row, and the card is as the board has it
  p.ctx.takeBackFiles(started[0], { typed: "With a video still going up", stored: [], files: [] });
  assert.equal(p.ops().length, 0);
  assert.equal(p.ctx.drawn.a, "yours", "the message taken back left the card grey");
  assert.deepEqual(p.held(), []);
});

// a message of the Mac's drawn at the press with a file still going up, as the Mac's press makes it
function macWaiting(p: ReturnType<typeof page>, op: string, state: string){
  const rec = p.ctx.outboxNew(op, "a", "Words over a video", {});
  const it = { key: op + "-file", name: "clip.mp4", kind: "video", ext: "MP4", total: 10, sent: 0, tries: 0, measured: false,
    urls: [], state, owner: rec.owner };
  rec.items.push(it);
  return { rec, it };
}

test("Mac: a message whose file did not go up gives its card back, and is grey again when it is tried again", async () => {
  const p = page();
  const { rec, it } = macWaiting(p, "op-files-1", "up");
  p.ctx.sentLaunch(p.ctx.els.a, rec.typed, "/send?box=a", false, { op: rec.op, pend: rec, durable: true, held: true });
  assert.equal(p.ctx.drawn.a, "queued", "the card was not grey at the press");
  // its tries ran out: the message is marked not sent, and nobody is trying it
  it.state = "failed";
  p.ctx.outboxSettle(rec);
  assert.equal(rec.state, "failed");
  assert.equal(p.ctx.drawn.a, "yours", "a message marked not sent kept its card grey");
  assert.deepEqual(p.held(), []);
  // the arrow (outboxRetry) starts the file on a new round: the message is being sent again
  it.state = "queued";
  p.ctx.outboxSettle(rec);
  assert.equal(rec.state, "up");
  assert.equal(p.ctx.drawn.a, "queued", "the message tried again left the card yellow");
  assert.deepEqual(p.held(), ["a"]);
  assert.equal(p.requests.length, 0, "nothing was sent before the file was in");
});

test("Mac: a message read back after a reload and marked not sent is drawn without turning its card grey", async () => {
  const p = page();
  const { rec } = macWaiting(p, "op-files-2", "failed");
  p.ctx.outboxSettle(rec);
  assert.equal(rec.state, "failed");
  vm.runInContext("OUTBOX", p.ctx).push(rec);
  // the Mac draws a record read back as at the press (deskRestored), which turns the card grey
  Object.assign(vm.runInContext("outboxPage", p.ctx), { restored: (r: { op: string; typed: string }) => {
    p.ctx.sentLaunch(p.ctx.els.a, r.typed, "/send?box=a", false, { op: r.op, pend: r, durable: true, held: true });
    return "yes";
  } });
  p.ctx.outboxAttach();
  assert.equal(rec.attached, true);
  assert.equal(p.ctx.drawn.a, "yours", "a message marked not sent turned its card grey after the reload");
  assert.deepEqual(p.held(), []);
});
