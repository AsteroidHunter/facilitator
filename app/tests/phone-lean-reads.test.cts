// The phone's board reading, lean. A page holding a reading this server run
// made is sent only the cards that changed since it, the answer is gzip
// compressed when the page takes gzip, and a download that keeps arriving is
// waited for rather than cut off by one clock for the whole of it.
//
// The board is the ~700 card fixture (phone-board-fixture.cjs) on a free port
// pair. The page is m.html's own reading code, the block from "reading the
// board" up to resume(), run in a vm with the drawing stubbed out and reading
// that board over real sockets, so what is checked is the board the page would
// draw: after every change it must equal a whole reading taken at the same
// revision. Three fixture patches: PHONE_KEPT is cut to four, a title of
// "Moved to the end" moves its card to the end of the board (no route moves a
// card today; this is the fallback's only way in), and card m1 carries the
// words of a probe file while it exists, which is a card reading two ways at
// one revision with no save between, the way the clock alone can do it.
// No browser, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const http: typeof import("node:http") = require("node:http");
const zlib: typeof import("node:zlib") = require("node:zlib");
const vm: typeof import("node:vm") = require("node:vm");
const { mkdtemp, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { boardState, startBoard }: import("./phone-board-fixture.cts").Api = require("./phone-board-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const KEPT = 4;
const GZ = { "Accept-Encoding": "gzip, deflate, br" };   // what Safari sends

let outer: string, board: PhoneBoardFixtureServer, html: string, cards: number;

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-lean-"));
  html = await readFile(path.join(ROOT, "m.html"), "utf8");
  const state = boardState({ dir: outer });
  // a lane with no cards yet, so a card made in it is the board's first
  state.projects.push({ id: "spare", name: "spare", dir: path.join(outer, "spare") });
  cards = state.boxes.length;
  board = await startBoard(outer, {
    state,
    extraPatches: [
      ["PHONE_KEPT = 32", `PHONE_KEPT = ${KEPT}`],
      // these cases are about lean reads, not the typing hold
      // (typing-hold.test.cjs), so a message sent here is free to go out at once
      ["TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0"],
      [`            box["title"] = _entered_title(box.get("project", "facilitator"), text)\n        _log("title", bid, box["title"])`,
       `            box["title"] = _entered_title(box.get("project", "facilitator"), text)\n` +
       `        if box["title"] == "Moved to the end":\n` +
       `            _state["boxes"].remove(box)\n` +
       `            _state["boxes"].append(box)\n` +
       `        _log("title", bid, box["title"])`],
      // the last field of a card as the phone reads it (_phone_box), and the closing of its dict
      [`        "testing": bool(b.get("testing", False)),\n    }\n`,
       `        "testing": bool(b.get("testing", False)),\n` +
       `        "probe": (HERE / "probe.txt").read_text() if b["id"] == "m1" and (HERE / "probe.txt").exists() else "",\n` +
       `    }\n`],
    ],
  });
});

after(async () => {
  if (board) await board.stop();
  if (outer) await rm(outer, { recursive: true, force: true });
});

// one answer off the board, with the headers asked for and nothing added, as
// the bytes that came and the reading they decode to
function get<T = PhoneState>(route: string, headers = {}): Promise<PhoneLeanReadsAnswer<T>>{
  return new Promise((resolve, reject) => {
    http.get(board.origin + route, { headers }, res => {
      const chunks: Buffer[] = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks);
        const text = (res.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(raw) : raw).toString("utf8");
        resolve({ status: res.statusCode, headers: res.headers, bytes: raw.length, body: JSON.parse(text) });
      });
    }).on("error", reject);
  });
}

async function post(route: string, body = ""){
  const r = await fetch(board.origin + route, { method: "POST", body });
  const answer = await r.json();
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(answer)}`);
  return answer;
}

const whole = async () => (await get<PhoneLeanReadsWhole>("/m/state?since=", GZ)).body;
// a value made in the vm, in this realm's own objects, so the strict
// comparisons below compare contents and not which realm made them
const plain: (value: unknown) => any = value => JSON.parse(JSON.stringify(value));

// the page's mergeReading on its own
function pageMerge(){
  const ctx = vm.createContext({});
  // the function alone, up to its own closing brace: the page's covers are made after it
  const from = html.indexOf("function mergeReading(");
  vm.runInContext(html.slice(from, html.indexOf("\n}\n", from) + 3), ctx);
  return ctx.mergeReading;
}

// the page's reading code, reading the fixture board. legacy plays a board from
// before this change: it never hears delta and never says epoch, and answers
// whole, as the old server did. serve(fn) answers the next reading with fn's
// Response instead of the board's
function page({ legacy = false, patches = [] }: { legacy?: boolean; patches?: [string, string][] } = {}){
  let block = html.slice(html.indexOf("// ---- reading the board"), html.indexOf("// waking up: the phone was locked"));
  for (const [from, to] of patches){
    const out = block.replace(from, to);
    assert.notEqual(out, block, `page patch did not apply: ${from}`);
    block = out;
  }
  const asked: string[] = [], answers: PhoneLeanReadsPageAnswer[] = [], problems: string[] = [];
  let drawn = 0;   // the list drawn (renderTickets)
  let next: PhoneLeanReadsServe | null = null;
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, TextDecoder, AbortController, AbortSignal,
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    // hidden: the page schedules no reading of its own; the test asks for each
    // the server-down screen's retry line is found with a selector, and its words inside it
    document: { hidden: true, getElementById: () => ({ textContent: "", classList: flags }), body: { classList: flags },
                querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }) },
    window: {}, phoneDeveloperMode: false,
    tracePhone: () => ({}), endPhoneTrace(){}, noteDoing(){}, askIds: () => [], reconcileOps(){},
    validateProjects(){}, holdFlags: state => state, apply(){}, renderTickets(){ drawn++; }, syncSelectedHistory(){},
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, wakeOps(){},
    cardsMoving: () => false, stampText: () => "",
    remoteFaded: () => false, showRemoteFade(){},   // a server's projects fade while its link is down; none is here
    sentCatchUp(){},   // no card is built here, so no sent panel waits on a send (phone-sent-catch-up.test.cjs)
    // the cover over a board that is restarting or a page reloading onto new files (restartCover,
    // phone-restart-cover.test.cts) and the one over the downloads the agents wait on (setupView,
    // setup-view-unit.test.cts), never up here, and the pop-ups and page checks a reading can carry
    restartCover: () => ({ away(){}, answered(){}, codeSeen(){}, listens(){}, waiting: () => false, listening: () => false }),
    setupView: () => ({ see(){}, isOpen: () => false }), crashNotices(){}, magicChecks(){},
    markCovers(){}, alertWatch(){},   // the body's mark for a full-screen overlay (markCovers) and a card's finished-work sound (alertWatch), both card-logic.js or m.html's own and neither read here
    // the heading's version, which a reading's version of the board writes over (brandVersion,
    // phone-restart-cover.test.cts): not read here
    brandVersion(){},
    speechWatch(){},   // speech to text's own watch on a reading (speech-watch tests), off here
    reportProblem(kind, e){ problems.push(e.message); },
    async fetch(url, opts = {}){
      const target = new URL(url, board.origin);
      asked.push(target.search);
      if (next){ const fn = next; next = null; return fn(opts); }
      if (legacy) target.searchParams.delete("delta");
      const res = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
        const req = http.get(target, { headers: GZ }, resolve).on("error", reject);
        opts.signal?.addEventListener("abort", () => req.destroy(new Error("aborted")));
      });
      const chunks = [];
      for await (const c of res) chunks.push(c);
      const raw = Buffer.concat(chunks);
      const body: PhoneState = JSON.parse((res.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(raw) : raw).toString("utf8"));
      if (legacy) delete body.epoch;
      answers.push({ changed: body.changed, lean: body.delta != null, cards: (body.boxes || []).map(b => b.id),
                     gone: body.gone, after: body.after, ids: Array.isArray(body.ids), bytes: raw.length,
                     encoding: res.headers["content-encoding"] || "none" });
      return new Response(JSON.stringify(body), { status: res.statusCode, headers: { "Content-Type": "application/json" } });
    },
  } satisfies PhoneLeanReadsSandbox);
  vm.runInContext(
    `let lastState = null, pollFails = 0, wantBox = null, validProjects = new Set(), activeProject = "facilitator",` +
    ` selectedId = null, opsStarted = true;\n` +
    // what the guard block at the top of the page makes: the white screen's cause and its words, no Mac narrow view, no board drawn
    `let downWhy = null; const macHost = null; const boardDrawn = () => false; function downFace(){}\n${block}\n` +
    `globalThis.probe = { poll, settle: async () => { while (pollRun) await pollRun; },` +
    ` get lastState(){ return lastState; }, get lastRev(){ return lastRev; }, get pollFails(){ return pollFails; } };`,
    ctx);
  const p = ctx.probe;
  return {
    asked, answers, problems,
    get drawn(){ return drawn; },
    serve(fn: PhoneLeanReadsServe){ next = fn; },
    get lastState(): { boxes: any[]; [field: string]: any }{ return p.lastState; }, get lastRev(){ return p.lastRev; }, get pollFails(){ return p.pollFails; },
    async read(){ await p.poll(); await p.settle(); return answers.at(-1)!; },
  };
}

// the page's board against a whole reading at the same revision
async function sameAsWhole(p: ReturnType<typeof page>, label: string){
  const w = await whole();
  assert.equal(p.lastRev, w.rev, `${label}: the page holds another revision`);
  assert.deepEqual(plain(p.lastState.boxes), w.boxes, `${label}: the page's board is not the board`);
  assert.equal(p.lastState.title, w.title, label);
  assert.deepEqual(plain(p.lastState.tabs), w.tabs, label);
  assert.deepEqual(plain(p.lastState.pwds), w.pwds, label);
  for (const k of ["epoch", "delta", "gone", "after", "ids", "count"])
    assert.equal(k in p.lastState, false, `${label}: the reading's own ${k} was kept as board`);
}

test("a page that names no delta gets every card as before, compressed only when it takes gzip", async () => {
  const plain = await get("/m/state?since=");
  assert.equal(plain.status, 200);
  assert.equal(plain.headers["content-encoding"], undefined, "an answer was compressed for a caller that took no gzip");
  assert.equal(plain.body.changed, true);
  assert.equal(plain.body.boxes!.length, cards);
  assert.equal(plain.body.delta, undefined);
  assert.equal(typeof plain.body.epoch, "string");
  const packed = await get("/m/state?since=", GZ);
  assert.equal(packed.headers["content-encoding"], "gzip");
  assert.match(packed.headers.vary || "", /accept-encoding/i);
  assert.deepEqual(packed.body.boxes, plain.body.boxes, "the compressed reading is not the same reading");
  assert.ok(packed.bytes * 3 < plain.bytes, `compressed ${packed.bytes} of ${plain.bytes} bytes`);
  // a page holding a revision that names no delta, which is every page open
  // before this change: a change still brings the whole board
  await post("/title?box=m5", "Renamed with no delta named");
  const older = await get(`/m/state?since=${plain.body.rev}`, GZ);
  assert.equal(older.body.changed, true);
  assert.equal(older.body.delta, undefined);
  assert.equal(older.body.boxes!.length, cards);
  assert.equal(older.body.boxes!.find(b => b.id === "m5")!.title, "Renamed with no delta named");
  // nothing new is still the short answer, and small enough to be worth squeezing
  const still = await get(`/m/state?since=${older.body.rev}&delta=${older.body.epoch}`, GZ);
  assert.equal(still.body.changed, false);
  assert.equal(still.body.boxes, undefined);
  // the run's name rides every reading, changed or not, for the cover over a board that restarts (d1a9ec7d)
  assert.equal(still.body.epoch, older.body.epoch);
  assert.ok(still.bytes < 400, `an unchanged reading took ${still.bytes} bytes`);
  for (const [accept, gzip] of [["gzip;q=0", false], ["br", false], ["identity", false], ["*", true],
                                ["br, gzip;q=0.5", true], ["*, gzip;q=0", false], ["GZIP", true]]){
    const r = await get("/m/state?since=", { "Accept-Encoding": accept });
    assert.equal(r.headers["content-encoding"] === "gzip", gzip, `Accept-Encoding: ${accept}`);
  }
});

test("the page takes only the changed cards and draws the board a whole reading would", async () => {
  const p = page();
  const first = await p.read();
  assert.equal(first.lean, false, "the first reading was not whole");
  assert.equal(first.encoding, "gzip");
  await sameAsWhole(p, "first reading");
  assert.equal((await p.read()).changed, false);
  const start = p.lastState.boxes;
  const open = start.filter(b => !b.done && !b.parked && b.project === "facilitator").map(b => b.id);
  const step = async (label: string, change: () => Promise<unknown>, expect: (got: PhoneLeanReadsPageAnswer) => void) => {
    await change();
    const got = await p.read();
    assert.equal(got.lean, true, `${label}: not a lean reading`);
    assert.equal(got.encoding, "gzip", label);
    await sameAsWhole(p, label);
    expect(got);
    return got;
  };
  // the byte ceilings below are far under a whole board (about 210 KB
  // compressed) and loose on purpose: a card's words come from the docs, so
  // its exact size moves when they do
  await step("one card renamed", () => post("/title?box=m650", "Renamed on the phone test"), got => {
    assert.deepEqual(got.cards, ["m650"]);
    assert.ok(got.bytes < 4000, `a one card change took ${got.bytes} bytes`);
  });
  await step("a message sent", () => post("/send?box=m651&op=lean-send-0001", "A message to one card"), got => {
    assert.deepEqual(got.cards, ["m651"]);
  });
  let made: { id: string };
  await step("a new card", async () => { made = await post("/create?project=facilitator&op=lean-make-0001", ""); }, got => {
    assert.deepEqual(got.cards, [made.id]);
    assert.equal(typeof got.after![made.id], "string", "the new card came without its place");
    assert.equal(got.ids, false);
    assert.ok(got.bytes < 4000, `a new card took ${got.bytes} bytes`);
  });
  const three: string[] = [];
  await step("three new cards, two of them one after the other", async () => {
    for (const project of ["wiki", "wiki", "tokens"]) three.push((await post(`/create?project=${project}`, "")).id);
  }, got => {
    assert.deepEqual([...got.cards].sort(), [...three].sort());
    assert.equal(got.after![three[1]], three[0], "the second wiki card was not placed after the first");
  });
  await step("a card in an empty lane, first on the board", async () => {
    three.push((await post("/create?project=spare", "")).id);
  }, got => {
    assert.equal(got.after![three.at(-1)!], "");
  });
  await step("a card done", () => post(`/done?box=${open[0]}&v=1`), got => assert.deepEqual(got.cards, [open[0]]));
  await step("a card parked", () => post(`/park?box=${open[1]}&v=1`), got => assert.deepEqual(got.cards, [open[1]]));
  await step("an empty card closed away", () => post(`/close?box=${made.id}`), got => {
    assert.deepEqual(got.gone, [made.id]);
    assert.deepEqual(got.cards, []);
  });
  await step("a card moved", () => post("/title?box=m100", "Moved to the end"), got => {
    assert.equal(got.ids, true, "a moved card came without the whole order");
    assert.deepEqual(got.cards, ["m100"]);
  });
  assert.equal(p.lastState.boxes.at(-1).id, "m100");
  assert.deepEqual(p.problems, []);
  assert.equal(p.pollFails, 0);
  assert.ok(p.asked.slice(1).every(s => /since=\d+/.test(s) && /delta=[0-9a-f]+/.test(s)),
    "a reading after the first did not name the reading it held");
});

test("a page on a board from before this change reads whole boards and never names delta", async () => {
  const p = page({ legacy: true });
  await p.read();
  await sameAsWhole(p, "first reading");
  await post("/title?box=m7", "Renamed for the older board");
  const got = await p.read();
  assert.equal(got.lean, false);
  assert.equal(got.cards.length, (await whole()).boxes.length, "the older board's answer was not the whole board");
  await sameAsWhole(p, "after a change");
  assert.ok(p.asked.every(s => !/delta=/.test(s)), "the page asked an older board for delta");
  assert.deepEqual(p.problems, []);
});

test("a reading from another run, or one the board no longer remembers, is answered whole", async () => {
  const held = await whole();
  await post("/title?box=m8", "Changed once");
  const other = await get(`/m/state?since=${held.rev}&delta=0a1b2c3d`, GZ);
  assert.equal(other.body.delta, undefined, "a reading from another run was built on");
  assert.equal(other.body.boxes!.length, held.boxes.length);
  const same = await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ);
  assert.equal(same.body.delta, held.rev);
  assert.deepEqual(same.body.boxes!.map(b => b.id), ["m8"]);
  for (let n = 0; n < KEPT; n++){
    await post("/title?box=m9", `Changed again ${n}`);
    await whole();
  }
  const forgotten = await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ);
  assert.equal(forgotten.body.delta, undefined, "a reading past PHONE_KEPT was still built on");
  assert.equal(forgotten.body.boxes!.length, held.boxes.length);
});

test("the page's rebuild hands out fresh cards and refuses a reading that does not fit", () => {
  const merge = pageMerge();
  const card = (id: string, title: string) => ({ id, title, done: false });
  const first = merge(null, { rev: 1, epoch: "e1", boxes: [card("a", "A"), card("b", "B"), card("c", "C")] });
  assert.deepEqual(plain(first.order), ["a", "b", "c"]);
  assert.notEqual(first.boxes[0], first.cards.get("a"), "the page was handed the kept card itself");
  first.boxes[0].done = true;   // what holdFlags does to a held card
  assert.equal(first.cards.get("a").done, false, "a write into the page's card reached the kept one");
  const lean = { rev: 2, epoch: "e1", delta: 1, count: 3, boxes: [card("b", "B2"), card("d", "D")], gone: ["c"], after: { d: "a" } };
  const second: PhoneLeanReadsMerged = merge(first, lean);
  assert.deepEqual(plain(second.order), ["a", "d", "b"]);
  assert.deepEqual(plain(second.boxes.map(b => b.title)), ["A", "D", "B2"]);
  assert.equal(second.cards.get("a"), first.cards.get("a"), "an unchanged card was not kept as it came");
  assert.deepEqual(plain(merge(second, { rev: 3, epoch: "e1", delta: 2, count: 3, boxes: [], ids: ["b", "a", "d"] }).order),
    ["b", "a", "d"]);
  // readings that do not fit: another base, another run, a wrong count, a
  // place after a card the page does not hold
  assert.equal(merge(second, { ...lean, rev: 3, delta: 1 }), null);
  assert.equal(merge(second, { rev: 3, epoch: "e2", delta: 2, count: 3, boxes: [] }), null);
  assert.equal(merge(second, { rev: 3, epoch: "e1", delta: 2, count: 4, boxes: [] }), null);
  assert.equal(merge(second, { rev: 3, epoch: "e1", delta: 2, count: 4, boxes: [card("e", "E")], after: { e: "zz" } }), null);
  assert.equal(merge(null, lean), null);
  // a whole reading from a board that does not say epoch, or with an id twice,
  // is drawn and never built on
  assert.equal(merge(null, { rev: 1, boxes: [card("a", "A")] }).epoch, null);
  assert.equal(merge(null, { rev: 1, epoch: "e1", boxes: [card("a", "A"), card("a", "A")] }).epoch, null);
});

test("a reading that keeps arriving is waited for, and one that stops is given up", async () => {
  const p = page({ patches: [["POLL_DEADLINE_MS = 8000", "POLL_DEADLINE_MS = 300"],
                             ["const POLL_STALL_MS = 8000;", "const POLL_STALL_MS = 300;"]] });
  const text = JSON.stringify(await whole());
  const bytes = new TextEncoder().encode(text);
  // a body that ends with an error when the fetch is called off, as a
  // browser's does
  const body = (opts: PhoneLeanReadsFetchOptions, source: UnderlyingDefaultSource<Uint8Array>) => new Response(new ReadableStream({
    start(c){ opts.signal?.addEventListener("abort", () => c.error(new Error("aborted"))); },
    ...source,
  }), { status: 200, headers: { "Content-Type": "application/json" } });
  // the whole board in twelve pieces 100 ms apart: 1.2 s in all, four times
  // either clock, and never 300 ms without a piece
  p.serve(opts => {
    let at = 0;
    const size = Math.ceil(bytes.length / 12);
    return body(opts, {
      async pull(c){
        await new Promise(r => setTimeout(r, 100));
        if (at >= bytes.length) return c.close();
        c.enqueue(bytes.slice(at, at + size));
        at += size;
      },
    });
  });
  const began = Date.now();
  await p.read();
  assert.ok(Date.now() - began >= 1000, "the slow reading was not slow");
  assert.equal(p.pollFails, 0, "a download that kept arriving was counted lost");
  assert.equal(p.lastState.boxes.length, JSON.parse(text).boxes.length);
  const held = p.lastRev;
  // a body that brings one piece and then nothing
  let sent = false;
  p.serve(opts => body(opts, {
    pull(c){
      if (sent) return new Promise(() => {});
      sent = true;
      c.enqueue(bytes.slice(0, 1000));
    },
  }));
  const stalled = Date.now();
  await p.read();
  assert.ok(Date.now() - stalled < 2000, "a download that stopped was waited on");
  assert.equal(p.pollFails, 1);
  // and an answer that never starts
  p.serve(() => new Promise(() => {}));
  await p.read();
  assert.equal(p.pollFails, 2);
  assert.equal(p.lastRev, held, "a lost reading moved the revision held");
  assert.deepEqual(p.problems, []);
});

// where a sent message stands with the agent (pendingStates) moves on its own:
// the ack changes nothing else on the card, and /fresh folds a message into a
// confirmed claim the same way. Each is a save, so the revision moves, and the
// card's fingerprint is of everything the phone is sent, those states included,
// so the lean reading brings the card. Walked here through a whole claim with
// the page's own reading code, and once more by a page that skipped the steps
// between and takes them in one reading
test("a message's delivery state alone reaches the phone in a lean reading", async () => {
  // nothing else queued in any lane, so the claim below takes this card
  for (const b of (await whole()).boxes) if (b.pending) await post(`/dismiss?box=${b.id}`);
  const p = page(), late = page();
  await p.read();
  const target = p.lastState.boxes.find(b => b.project === "facilitator" && !b.done && !b.parked).id;
  const mine = () => plain(p.lastState.boxes.find(b => b.id === target));
  const moved = (before: Record<string, unknown>, after: Record<string, unknown>) => Object.keys(after).filter(k => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  const step = async (label: string, change: () => Promise<unknown>, states: string[]) => {
    const before = mine();
    await change();
    const got = await p.read();
    assert.equal(got.lean, true, `${label}: not a lean reading`);
    assert.deepEqual(got.cards, [target], `${label}: the card did not come, or others came with it`);
    await sameAsWhole(p, label);
    assert.deepEqual(mine().pendingStates, states, `${label}: the phone shows the wrong delivery state`);
    return moved(before, mine());
  };
  await step("a message sent", () => post(`/send?box=${target}`, "Invented message for the marks"), ["sent"]);
  await late.read();
  let token: string;
  await step("the message handed over, not yet confirmed", async () => {
    const got = (await get<{ box: string; ack: string }>("/wait?project=facilitator&timeout=3&agent=marks")).body;
    assert.equal(got.box, target, JSON.stringify(got));
    token = got.ack;
  }, ["sent"]);
  const acked = await step("the claim confirmed", () => post(`/ack?project=facilitator&token=${token}`), ["delivered"]);
  assert.deepEqual(acked, ["pendingStates"], "the ack moved more than the message's state, so this is not the state alone");
  // a page that last read before the hand-over takes the hand-over and the ack in one reading
  const caught = await late.read();
  assert.equal(caught.lean, true);
  assert.deepEqual(caught.cards, [target]);
  await sameAsWhole(late, "a page that skipped the steps between");
  assert.deepEqual(plain(late.lastState.boxes.find(b => b.id === target).pendingStates), ["delivered"]);
  // progress updates were removed: a stale one is refused and saves nothing, so
  // the board this page last read is still the board
  const refused = await fetch(board.origin + `/progress?box=${target}`, { method: "POST", body: "Invented progress note" });
  assert.equal(refused.status, 400);
  await sameAsWhole(p, "a refused progress update over the claim");
  await step("a second message while the claim is held", () => post(`/send?box=${target}`, "Invented second message"), ["delivered", "sent"]);
  const folded = await step("the second message folded into the confirmed claim", () => get("/fresh?project=facilitator"),
    ["delivered", "delivered"]);
  assert.ok(folded.includes("pendingStates"), `the fold did not move the states: ${folded}`);
  await step("the answer lands", () => post(`/reply?box=${target}`, "Invented answer"), []);
  assert.deepEqual(p.problems, []);
  assert.deepEqual(late.problems, []);
});

// one phone reads m1 one way, a second phone reads it the other way at the
// same revision, and then it goes back, still with no save: the clock moving
// it one way and then back. The second phone holds words the board no
// longer has, and only the mark made when m1 read two ways gets it the card
test("a card that reads two ways at one revision is sent to every phone holding it", async () => {
  const merge = pageMerge();
  const probe = path.join(board.dir, "probe.txt");
  const a = await whole();
  await writeFile(probe, "read the second way");
  const b = await whole();
  await rm(probe);
  assert.equal(b.rev, a.rev, "the probe moved the revision");
  assert.notDeepEqual(b.boxes.find(x => x.id === "m1"), a.boxes.find(x => x.id === "m1"));
  await post("/title?box=m2", "Changed beside the probe");
  const now = await whole();
  for (const [name, held] of [["the first phone", a], ["the second phone", b]] satisfies [string, PhoneLeanReadsWhole][]){
    const lean = (await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ)).body;
    assert.equal(lean.delta, held.rev, name);
    assert.deepEqual(lean.boxes!.map(x => x.id).sort(), ["m1", "m2"], `${name} was not sent m1`);
    const rebuilt: PhoneLeanReadsMerged = merge(merge(null, held), lean);
    assert.deepEqual(plain(rebuilt.order.map(id => rebuilt.cards.get(id))), now.boxes, name);
  }
});

test("a reading that brings no new revision draws no list, unless a lane's agent moved", async () => {
  const p = page();
  await p.read();
  assert.equal((await p.read()).changed, false);
  assert.equal((await p.read()).changed, false);
  assert.equal(p.drawn, 0, "a reading with the revision the page holds drew the list");
  // the same revision, with the lane's agent gone: the list names it offline
  const same = (await get<PhoneState>("/m/state?since=" + p.lastRev, GZ)).body;
  assert.equal(same.changed, false);
  const agents = same.live.agents;
  agents.facilitator = { name: agents.facilitator?.name || "claude", alive: !agents.facilitator?.alive };
  p.serve(async () => new Response(JSON.stringify(same), { status: 200, headers: { "Content-Type": "application/json" } }));
  await p.read();
  assert.equal(p.drawn, 1, "a lane's agent that moved was not drawn in the list");
  assert.equal(p.lastState.agents.facilitator.alive, agents.facilitator.alive);
  assert.deepEqual(p.problems, []);
});
