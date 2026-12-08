// The phone's sent panel after a reading that raced a send. A reading asked
// before a send landed may not draw that card's sent panel (sendGuard in
// drawCard), but its revision is kept, so the reading after it answers nothing
// new. Two ways in: the receipt a resume reading carries lands a send made
// while the phone was away (path A), and a send landing while the resume
// reading is still out (path B). In both the reading the phone holds is the
// board's record of the card, read or answered, and the panel shows that once
// the next reading answers nothing new, not the phone's own Delivered.
//
// A reading asked before a send can also reach the board after it (path C):
// its list then carries the message while the phone still has the send out,
// and the panel draws that message once, not beside the phone's own copy of it.
//
// And a reading asked before a send lands can bring the agent's answer to the
// message before it (path D): the answer and the panel over it, which holds that
// message, are drawn from it, and the sent panel under the answer, which the
// reading may not draw, lets that message go, so it never stands twice.
//
// The board is a small fixture board (phone-board-fixture.cjs) on a free port
// pair, with an agent claiming and confirming over its real routes. The page is
// m.html's own code for readings, sends, receipts and the pass over a card,
// run in a vm with the rest of the drawing stubbed out. No browser, and port
// 8877 is never touched. Every card and message is invented.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");
const { mkdtemp, readFile, rm }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { boardState, startBoard }: import("./phone-board-fixture.cts").Api = require("./phone-board-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
let outer: string, board: PhoneBoardFixtureServer, html: string, logic: string;

function between(source: string, start: string, end: string){
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
const block = (source: string, start: string) => between(source, start, "\n}\n") + "\n}\n";
const line = (source: string, start: string) => between(source, start, "\n") + "\n";
const pause: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-sent-catch-up-"));
  html = await readFile(path.join(ROOT, "m.html"), "utf8");
  logic = await readFile(path.join(ROOT, "card-logic.js"), "utf8");
  const state = boardState({ cards: 6, dir: outer });
  // one card to a lane for each case, so each agent's claim is the card sent to
  const lanes: Record<string, string> = { m1: "facilitator", m2: "pastureland", m3: "tokens", m5: "hayloft" };
  for (const b of state.boxes) b.project = lanes[b.id] || "wiki";
  board = await startBoard(outer, {
    state,
    // these cases are about readings, not the typing hold (typing-hold.test.cjs),
    // so a message sent here is free to go out at once
    extraPatches: [["TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0"]],
  });
});

after(async () => {
  if (board) await board.stop();
  if (outer) await rm(outer, { recursive: true, force: true });
});

async function post(route: string, body = ""){
  const r = await fetch(board.origin + route, { method: "POST", body });
  const answer = await r.json();
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(answer)}`);
  return answer;
}
// the lane's agent takes the card and confirms it has the messages: Read
async function agentReads(project: string, box: string){
  const got = await (await fetch(`${board.origin}/wait?project=${project}&timeout=3&agent=catchup`)).json();
  assert.equal(got.box, box, `the agent took another card: ${JSON.stringify(got)}`);
  await post(`/ack?project=${project}&token=${got.ack}`);
}

// the page: readings, sends and receipts as m.html has them, and the pass over
// a card down to its sent panel. shown is what each card's sent panel was last
// drawn from, as [words, the mark it reads]. hold() keeps the next reading
// from reaching the board until release(), so the board builds it later than
// the page asked for it. holdSend() lets the next send reach the board and keeps
// its answer from the page until releaseSend(); sendLanded() waits until the
// board has it
function page(): PhoneSentCatchUpPage{
  const shown: Record<string, [string, string][]> = {}, problems: string[] = [];
  let gate: { held: Promise<unknown>; release?: (value?: unknown) => void } | null = null;
  let sendGate: { held: Promise<unknown>; release?: (value?: unknown) => void; landed: Promise<unknown>; land?: (value?: unknown) => void } | null = null;
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const stored = new Map<string, string>();
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, TextDecoder, AbortController, AbortSignal, crypto,
    localStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: k => stored.delete(k) },
    // hidden: the page schedules no reading of its own; the test asks for each
    document: { hidden: true, getElementById: () => ({ textContent: "", classList: flags, setAttribute(){} }),
                body: { classList: flags },
                querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }) },
    window: {}, phoneDeveloperMode: false,
    // when a reading was last drawn, which the input trail reads (phone-keyboard-stays.test.cts)
    performance: { now: () => 0 },
    tracePhone: () => null, endPhoneTrace(){}, phoneTraceState: () => ({}), noteDoing(){},
    validateProjects(){}, holdFlags: state => state, renderTickets(){}, syncSelectedHistory(){},
    sendHoldPress(){}, sendHoldDone(){},   // the card's grey while a send is out (send-grey-hold.test.cts)
    composeShow(){},   // the card's empty typing box takes its line again (compose-lines-unit.test.cts): no box here
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, downScreen(){},
    cardsMoving: () => false, listMoving: () => false, remoteFaded: () => false, showRemoteFade(){}, speechWatch(){},
    sentTyping(){}, agentTypingOn: () => false,
    // the cover over a board that is restarting or a page reloading onto new files (restartCover,
    // phone-restart-cover.test.cts) and the one over the downloads the agents wait on (setupView,
    // setup-view-unit.test.cts), never up here, and the pop-ups and page checks a reading can carry
    restartCover: () => ({ away(){}, answered(){}, codeSeen(){}, listens(){}, waiting: () => false, listening: () => false }),
    setupView: () => ({ see(){}, isOpen: () => false }), crashNotices(){}, magicChecks(){},
    markCovers(){}, alertWatch(){},   // the body's mark for a full-screen overlay (markCovers) and a card's finished-work sound (alertWatch), both card-logic.js or m.html's own and neither read here
    // the heading's version, which a reading's version of the board writes over (brandVersion,
    // phone-restart-cover.test.cts): not read here
    brandVersion(){},
    macHost: false,   // a phone, not the Mac's narrow view: a send names no device
    reportProblem(kind, e){ problems.push(`${kind}: ${e && e.message}`); },
    // the rest of the pass over a card
    TURN_WAIT: "wait", turnBegin: () => null, turnGo(){}, fmt: s => s, replyDraw(el: { reply: { innerHTML: string } }, _b: unknown, text: string){ el.reply.innerHTML = text; }, replyRefsFollow(){}, headOnSwap(){}, histExit(){},
    readOnArrival(){}, drawerOpen: () => false, omniCardTitle: t => t, fitTitle(){}, syncOmniCard(){},
    syncAnswered(){}, liveAnswered(){}, cardState: () => "yours", cardSection: () => "",
    paintSectionChips(){}, setCardSpinner(){}, cardSpinning: () => false, ticketPaused: () => false, syncPhoneHistory(){},
    // and of a send landing
    sentCursesRead(){}, undone(){}, schedulePhoneAdvance(){}, phoneEnterAgain: null, clearPhoneEnterAgain(){},
    pendText: (_rec: unknown, words: string) => words,   // the words of a send still waiting on its files: none here
    letGoTitleCatch(){}, drawCreatePending(){}, drawerNote(){},
    // what the panel is drawn from, the phone's own copies of its sends out included
    drawSent(el, id){ shown[id] = [...ctx.sentOf(el, id)].map((m: PhoneSentCatchUpSentItem) => [m.text, ctx.SENT_TAGS[m.stage] || m.stage]); },
    async fetch(url, opts){
      if (url.startsWith("/m/state") && gate) await gate.held;
      const r = await fetch(board.origin + url, opts);
      if (url.startsWith("/send") && sendGate){ const g = sendGate; g.land!(); await g.held; }
      return r;
    },
  } satisfies PhoneSentCatchUpContext);
  vm.runInContext(
    `let lastState = null, pollFails = 0, wantBox = null, validProjects = new Set(), activeProject = "facilitator",` +
    ` selectedId = null, hist = null, browsing = false;\nconst els = {}, histCache = {};\n` +
    // what the guard block at the top of the page makes: the white screen's cause and its words, no Mac narrow view, no board drawn
    `let downWhy = null; const macHost = null; const boardDrawn = () => false; function downFace(){}\n` +
    // the page's own apply draws every built card from the reading; that is the part this needs
    `function apply(state){ for (const b of state.boxes) if (els[b.id]) drawCard(els[b.id], b, state); }\n` +
    `function ensureCard(id){ return els[id] || null; }\n` +
    line(logic, "const RETRY_MIN_MS") + line(logic, "function backoffMs(") + line(logic, "const OP_CERTAIN_MS") +
    line(logic, "const OP_TRY_MS") + block(logic, "function newOpId(") + line(logic, "function replyFull(") +
    between(logic, "// ---- a card made before the board has it", "// The card on screen stands raised") +
    // the panel's list, out of the board's reading, and what follows it there, the words a message is matched by
    line(logic, "const ANSWERED_JOINERS") + line(logic, "const ANSWERED_TAIL") + block(logic, "function answeredText(") +
    between(logic, "function sentFrom(", "// the mark's own motion") + line(logic, "const SENT_TAGS") + "globalThis.SENT_TAGS = SENT_TAGS;\n" +
    block(html, "function sentOf(") + block(html, "function opBadge(") + "globalThis.sentOf = sentOf;\n" +
    block(html, "function drawCard(") + between(html, "function syncSentPhone(", "// ---- reading the board") +
    between(html, 'const OPS_KEY = "pendops";', "// ---- sending and making") +
    between(html, "// ---- reading the board", "// waking up: the phone was locked") +
    `globalThis.probe = { poll, mintOp, runOps, els, get ops(){ return ops; }, get lastState(){ return lastState; },` +
    ` settle: async () => { while (pollRun) await pollRun; } };`,
    ctx);
  const p: PhoneSentCatchUpProbe = ctx.probe;
  return {
    shown, problems,
    // a card built on the page, as makeBox leaves it before its first pass
    build(id){
      p.els[id] = { sentItems: [], reply: { dataset: {}, innerHTML: "" }, titleEl: { isContentEditable: false, textContent: "" },
                    box: { classList: { toggle(){} } }, meta: { textContent: "", dataset: {} }, cardSpin: {} };
    },
    // in this realm's own objects, so the strict comparisons compare contents
    held: id => JSON.parse(JSON.stringify(p.lastState!.boxes.find(b => b.id === id))),
    mintOp: (kind, fields) => p.mintOp(kind, fields),
    runOps: lane => p.runOps(lane),
    ops: () => p.ops,
    hold(){ let release; gate = { held: new Promise(r => { release = r; }) }; gate.release = release; },
    release(){ const g = gate; gate = null; g!.release!(); },
    holdSend(){
      let release, land;
      const held = new Promise(r => { release = r; }), landed = new Promise(r => { land = r; });
      sendGate = { held, release, landed, land };
    },
    releaseSend(){ const g = sendGate; sendGate = null; g!.release!(); },
    sendLanded: () => sendGate!.landed,
    poll: () => p.poll(),
    async read(){ await p.poll(); await p.settle(); },
    settle: () => p.settle(),
  };
}
const mark = (p: PhoneSentCatchUpPage, id: string, text: string) => (p.shown[id] || []).find(([words]) => words === text)?.[1];

test("path A: a send that landed while the phone was away shows Read after the reading that follows the resume", async () => {
  const p = page();
  p.build("m1");
  await p.read();   // the page as it was before it went away
  const text = "Invented message sent before the phone was put away.";
  // the phone's own try reached the board and its answer was lost on the way
  const op = p.mintOp("send", { box: "m1", text });
  await post(`/send?box=m1&op=${op.id}`, text);
  await agentReads("facilitator", "m1");
  // the resume reading asks after the send, and its own receipt lands it
  await p.read();
  assert.equal(p.ops().length, 0, "the receipt did not land the send");
  const held = p.held("m1");
  assert.deepEqual([held.pendingTexts, held.pendingStates], [[text], ["delivered"]],
    "the reading the page holds is not the board's record with the message read");
  // the next reading finds nothing new
  await p.read();
  assert.equal(mark(p, "m1", text), "Read", `the panel was not drawn from the board's record: ${JSON.stringify(p.shown.m1)}`);
  assert.deepEqual(p.problems, []);
});

test("path B: a send that lands while the resume reading is out shows Read after the reading that follows", async () => {
  const p = page();
  p.build("m2");
  await p.read();
  const text = "Invented go ahead sent as the phone came back.";
  // the resume reading is asked, and the board is slow to answer it
  p.hold();
  const resume = p.poll();
  await pause(5);
  // the send the wake sends lands first, while that reading is still out
  p.mintOp("send", { box: "m2", text });
  p.runOps("send:m2");
  for (let i = 0; i < 200 && p.ops().length; i++) await pause(5);
  assert.equal(p.ops().length, 0, "the send did not land");
  assert.equal(mark(p, "m2", text), "Delivered");
  // the agent reads it before the board builds the reading the page asked for
  await agentReads("pastureland", "m2");
  p.release();
  await resume;
  await p.settle();
  const held = p.held("m2");
  assert.deepEqual([held.pendingTexts, held.pendingStates], [[text], ["delivered"]],
    "the reading the page holds is not the board's record with the message read");
  assert.equal(mark(p, "m2", text), "Read", `the panel was not drawn from the board's record: ${JSON.stringify(p.shown.m2)}`);
  // and it stays so on the readings after
  await p.read();
  assert.equal(mark(p, "m2", text), "Read");
  assert.deepEqual(p.problems, []);
});

test("path B: a send the agent answered before the racing reading was built goes from the sent panel on the reading that follows", async () => {
  const p = page();
  p.build("m3");
  await p.read();
  const text = "Invented message the agent answers at once.";
  p.hold();
  const resume = p.poll();
  await pause(5);
  p.mintOp("send", { box: "m3", text });
  p.runOps("send:m3");
  for (let i = 0; i < 200 && p.ops().length; i++) await pause(5);
  assert.equal(p.ops().length, 0, "the send did not land");
  await agentReads("tokens", "m3");
  await post("/reply?box=m3", "Invented answer to it.");
  p.release();
  await resume;
  await p.settle();
  assert.deepEqual(p.held("m3").pendingTexts, [], "the reading the page holds does not have the message answered");
  assert.equal(mark(p, "m3", text), undefined, `an answered message stayed in the sent panel: ${JSON.stringify(p.shown.m3)}`);
  assert.deepEqual(p.problems, []);
});

test("path C: a reading asked before a send and built after the board has it draws the message once", async () => {
  const p = page();
  p.build("m4");
  await p.read();
  const text = "Invented long message sent while a reading was still out.";
  const copies = () => (p.shown.m4 || []).filter(([words]) => words === text);
  // a reading is asked, and the link holds it back
  p.hold();
  const crossing = p.poll();
  await pause(5);
  // the send reaches the board first, and its answer is held on the way back
  p.holdSend();
  p.mintOp("send", { box: "m4", text });
  p.runOps("send:m4");
  await p.sendLanded();
  // the reading the page asked before the press, built with the message in it
  p.release();
  await crossing;
  await p.settle();
  assert.equal(p.ops().length, 1, "the send's answer came back before the reading");
  assert.deepEqual(p.held("m4").pendingTexts, [text], "the reading the page holds does not have the message");
  assert.equal(copies().length, 1, `the message is drawn more than once: ${JSON.stringify(p.shown.m4)}`);
  // the send's own answer comes back
  p.releaseSend();
  for (let i = 0; i < 200 && p.ops().length; i++) await pause(5);
  assert.equal(p.ops().length, 0, "the send did not land");
  assert.deepEqual(copies(), [[text, "Delivered"]], `the landed send is drawn again: ${JSON.stringify(p.shown.m4)}`);
  // and the readings after
  await p.read();
  assert.deepEqual(copies(), [[text, "Delivered"]]);
  assert.deepEqual(p.problems, []);
});

test("path D: an answer brought by a reading asked before the next send landed leaves its message only over the answer", async () => {
  const p = page();
  p.build("m5");
  // an answer on the card before this one: the board's first answer on a card from
  // before it kept answered batches says unknown, and every one after it is exact
  await post("/reply?box=m5", "Invented earlier answer on the card.");
  await p.read();
  const first = "Invented first message, the one the agent answers.";
  const second = "Invented second message, sent as the answer comes.";
  // the first message is sent, lands, and the agent takes it
  p.mintOp("send", { box: "m5", text: first });
  p.runOps("send:m5");
  for (let i = 0; i < 200 && p.ops().length; i++) await pause(5);
  assert.equal(p.ops().length, 0, "the first send did not land");
  await agentReads("hayloft", "m5");
  await p.read();
  assert.equal(mark(p, "m5", first), "Read", `the first message is not drawn as read: ${JSON.stringify(p.shown.m5)}`);
  // a reading is asked, and a slow link holds it back
  p.hold();
  const crossing = p.poll();
  await pause(5);
  // the agent answers the first message, and the second send lands while that reading is still out
  await post("/reply?box=m5", "Invented answer to the first message.");
  p.mintOp("send", { box: "m5", text: second });
  p.runOps("send:m5");
  for (let i = 0; i < 200 && p.ops().length; i++) await pause(5);
  assert.equal(p.ops().length, 0, "the second send did not land");
  // the reading reaches the page with the answer in it: asked before the second send
  // landed, it may not draw the sent panel, but its answer and the panel over it are
  // drawn, and they hold the first message
  p.release();
  await crossing;
  const held = p.held("m5");
  assert.equal(held.replyKind, "agent");
  assert.deepEqual((held.answered || []).map(m => m.text), [first], "the reading's answer was not given the first message");
  assert.equal(mark(p, "m5", first), undefined,
    `the first message stands under its answer as well as over it: ${JSON.stringify(p.shown.m5)}`);
  assert.equal(mark(p, "m5", second), "Delivered", `the second send left the panel: ${JSON.stringify(p.shown.m5)}`);
  // and the readings after draw the board's own list
  await p.settle();
  await p.read();
  assert.equal(mark(p, "m5", first), undefined);
  assert.ok(mark(p, "m5", second), `the second message left the panel: ${JSON.stringify(p.shown.m5)}`);
  assert.deepEqual(p.problems, []);
});
