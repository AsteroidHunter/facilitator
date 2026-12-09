// The phone's board reading, lean. A page holding a reading this server run
// made, however long ago, is sent only the cards that changed since it, the
// answer is gzip compressed when the page takes gzip, and a download that keeps
// arriving is waited for rather than cut off by one clock for the whole of it.
// A page that opens holding the cards it kept from its last open (an
// IndexedDB of its own, played by a stand-in below) names that reading as held
// and is sent only what changed since too, never draws the kept cards before
// the board answers, and throws any copy it doubts away. Every merged board is
// checked against a whole reading at the same revision: same cards, same
// fields, same order, same sections, over adds, edits, deletes, Bin restores,
// section moves, renames and a project's tab, by the page's own rebuild and by
// the rebuild of the page before this change.
//
// The board is the ~700 card fixture (phone-board-fixture.cjs) on a free port
// pair. The page is m.html's own reading code, the block from "reading the
// board" up to resume(), run in a vm with the drawing stubbed out and reading
// that board over real sockets, so what is checked is the board the page would
// draw: after every change it must equal a whole reading taken at the same
// revision. Three fixture patches: PHONE_REMOVED_KEPT is cut to three, a title of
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
const REMOVED_KEPT = 3;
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
      ["PHONE_REMOVED_KEPT = 20000", `PHONE_REMOVED_KEPT = ${REMOVED_KEPT}`],
      // these cases are about lean reads, not the typing hold
      // (typing-hold.test.cjs), so a message sent here is free to go out at once
      ["TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0"],
      [`            box["title"] = _entered_title(box.get("project", "facilitator"), text)\n        _op_here()\n`,
       `            box["title"] = _entered_title(box.get("project", "facilitator"), text)\n` +
       `        if box["title"] == "Moved to the end":\n` +
       `            _state["boxes"].remove(box)\n` +
       `            _state["boxes"].append(box)\n` +
       `        _op_here()\n`],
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

// the page's mergeReading on its own, with the order mark it checks its rebuild by
function pageMerge(){
  const ctx = vm.createContext({});
  // the two functions, up to the closing brace of the second: the page's covers are made after them
  const from = html.indexOf("function orderMark(");
  const merge = html.indexOf("function mergeReading(", from);
  vm.runInContext(html.slice(from, html.indexOf("\n}\n", merge) + 3), ctx);
  return ctx.mergeReading;
}

// a stand-in for the IndexedDB the page keeps its cards in between opens: databases of one
// store each, values copied in and out as a real one copies them, a transaction that completes
// or aborts as a whole, and a write that can be made to fail. Only the calls the page makes
class FakeIdb {
  dbs = new Map<string, Map<string, unknown>>();
  failPuts = false;
  puts = 0;
  deletes = 0;
  private busy = 0;
  readonly indexedDB = {
    open: (name: string) => {
      const request = {} as FakeIdbRequest;
      this.later(() => {
        const fresh = !this.dbs.has(name);
        if (fresh) this.dbs.set(name, new Map());
        const data = this.dbs.get(name)!;
        request.result = {
          createObjectStore: () => ({}),
          close() {},
          transaction: () => {
            const tx = {} as FakeIdbTransaction, steps: (() => void)[] = [];
            tx.objectStore = () => ({
              get: (key: string) => {
                const read = {} as FakeIdbRequest;
                steps.push(() => { read.result = structuredClone(data.get(key)); read.onsuccess?.({ target: read }); });
                return read;
              },
              put: (value: unknown, key: string) => {
                steps.push(() => {
                  if (this.failPuts) throw new Error("the write failed");
                  data.set(key, structuredClone(value));
                  this.puts++;
                });
                return {};
              },
            });
            this.later(() => {
              try { for (const step of steps) step(); } catch (e) { tx.error = e; tx.onabort?.(); return; }
              tx.oncomplete?.();
            });
            return tx;
          },
        };
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
    deleteDatabase: (name: string) => {
      const request = {} as FakeIdbRequest;
      this.later(() => { this.dbs.delete(name); this.deletes++; request.onsuccess?.(); });
      return request;
    },
  };
  private later(work: () => void){
    this.busy++;
    setTimeout(() => { try { work(); } finally { this.busy--; } }, 0);
  }
  // every request made so far has been answered
  async settled(){
    do await new Promise(resolve => setTimeout(resolve, 5)); while (this.busy > 0);
  }
  // what the page keeps, as a record, or undefined
  get kept(): FakeIdbRecord | undefined {
    return this.dbs.get("facilitator-m-copy")?.get("copy") as FakeIdbRecord | undefined;
  }
  // the cards of what is kept, in order
  keptCards(): { id: string }[] { return JSON.parse(this.kept!.text); }
  // a record put in as it is, for a page to find
  put(record: unknown){
    if (!this.dbs.has("facilitator-m-copy")) this.dbs.set("facilitator-m-copy", new Map());
    this.dbs.get("facilitator-m-copy")!.set("copy", structuredClone(record));
  }
}

// the page's reading code, reading the fixture board. legacy plays a board from
// before this change: it never hears delta and never says epoch, and answers
// whole, as the old server did. serve(fn) answers the next reading with fn's
// Response instead of the board's
function page({ legacy = false, patches = [], idb }: { legacy?: boolean; patches?: [string, string][]; idb?: FakeIdb } = {}){
  let block = html.slice(html.indexOf("// ---- reading the board"), html.indexOf("// waking up: the phone was locked"));
  for (const [from, to] of patches){
    const out = block.replace(from, to);
    assert.notEqual(out, block, `page patch did not apply: ${from}`);
    block = out;
  }
  const asked: string[] = [], answers: PhoneLeanReadsPageAnswer[] = [], problems: string[] = [];
  let drawn = 0;   // the list drawn (renderTickets)
  let applied = 0;   // the board put on the screen (apply)
  let next: PhoneLeanReadsServe | null = null;
  const flags = { add(){}, remove(){}, toggle(){}, contains: () => false };
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, TextDecoder, AbortController, AbortSignal,
    performance,   // the page's clock, which stamps when a reading was drawn (readingAt, the input trail's rm)
    localStorage: { getItem: () => null, setItem(){}, removeItem(){} },
    // hidden: the page schedules no reading of its own; the test asks for each
    // the server-down screen's retry line is found with a selector, and its words inside it
    document: { hidden: true, getElementById: () => ({ textContent: "", classList: flags }), body: { classList: flags },
                querySelector: () => ({ textContent: "", classList: flags, querySelector: () => ({ textContent: "" }) }) },
    window: {}, phoneDeveloperMode: false,
    // the page's own address, and the stand-in for the store its cards are kept in between opens
    location: { origin: "http://phone.test" }, ...(idb ? { indexedDB: idb.indexedDB } : {}),
    tracePhone: () => ({}), endPhoneTrace(){}, noteDoing(){}, askIds: () => [], reconcileOps(){},
    validateProjects(){}, holdFlags: state => state, apply(){ applied++; }, renderTickets(){ drawn++; }, syncSelectedHistory(){},
    withStands: (boxes: unknown[]) => boxes,   // no new card waits for the board here, so a reading's cards are drawn as they come (new-card-instant.test.cts)
    startupTrouble(){}, startupAnswered(){}, startupRendered: async () => {}, pageMended(){}, downScreen(){}, wakeOps(){},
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
      // a board from before this change never hears either word
      if (legacy){ target.searchParams.delete("delta"); target.searchParams.delete("held"); }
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
    `globalThis.probe = { poll, settle: async () => { while (pollRun) await pollRun; }, keepCopy, copyEnd, downStop: () => downCount.stop(),` +
    ` get lastState(){ return lastState; }, get lastRev(){ return lastRev; }, get pollFails(){ return pollFails; },` +
    ` get heldCopy(){ return heldCopy; }, get servedRev(){ return servedCards && servedCards.rev; } };`,
    ctx);
  const p = ctx.probe;
  return {
    asked, answers, problems,
    get drawn(){ return drawn; }, get applied(){ return applied; },
    serve(fn: PhoneLeanReadsServe){ next = fn; },
    get lastState(): { boxes: any[]; [field: string]: any }{ return p.lastState; }, get lastRev(){ return p.lastRev; }, get pollFails(){ return p.pollFails; },
    get servedRev(): number | null{ return p.servedRev; }, get heldCopy(): unknown{ return p.heldCopy; },
    // the app goes to the background, or the page unloads
    async keep(){ p.keepCopy(); if (idb) await idb.settled(); },
    // signed out, or the sign-in ended
    async end(){ await p.copyEnd(); },
    // the white screen's count to its next try, which a refusal starts and which would run for good
    stopCount(){ p.downStop(); },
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
  assert.deepEqual(plain(p.lastState.projects), w.projects, label);
  assert.deepEqual(plain(p.lastState.trustedLanes), w.trustedLanes, label);
  for (const k of ["epoch", "delta", "gone", "after", "ids", "count", "orderMark"])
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

test("a reading from another run, or one the board cannot build on, is answered whole", async () => {
  const held = await whole();
  await post("/title?box=m8", "Changed once");
  const other = await get(`/m/state?since=${held.rev}&delta=0a1b2c3d`, GZ);
  assert.equal(other.body.delta, undefined, "a reading from another run was built on");
  assert.equal(other.body.boxes!.length, held.boxes.length);
  const same = await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ);
  assert.equal(same.body.delta, held.rev);
  assert.deepEqual(same.body.boxes!.map(b => b.id), ["m8"]);
  // however many readings have been made since, a reading of this run is built on: the board keeps
  // a journal of its run and not a few readings
  for (let n = 0; n < 40; n++){
    await post("/title?box=m9", `Changed again ${n}`);
    await whole();
  }
  const later = await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ);
  assert.equal(later.body.delta, held.rev, "a reading from long before was not built on");
  assert.deepEqual(later.body.boxes!.map(b => b.id).sort(), ["m8", "m9"]);
  // a revision no reading was made at, ahead of the board's or before the run's first, and one in no form
  // a revision takes, is no reading to build on
  for (const word of [`since=${held.rev + 100000}&delta=${held.epoch}`, `since=1&delta=${held.epoch}`,
                      `since=&held=${held.rev + 100000}&delta=${held.epoch}`, `since=&held=1&delta=${held.epoch}`,
                      `since=&held=-5&delta=${held.epoch}`, `since=&held=abc&delta=${held.epoch}`,
                      `since=&held=%C2%B2&delta=${held.epoch}`, `since=&held=${"9".repeat(40)}&delta=${held.epoch}`]){
    const r = await get(`/m/state?${word}`, GZ);
    assert.equal(r.status, 200, word);
    assert.equal(r.body.delta, undefined, `${word} was built on`);
    assert.equal(r.body.boxes!.length, held.boxes.length, word);
  }
  // removals past what the journal remembers raise its floor: a reading from before them cannot be told
  // what left, and one made after them still can
  const recent = await whole();
  for (let n = 0; n <= REMOVED_KEPT; n++){
    const made = (await post("/create?project=facilitator", "")).id;
    await whole();
    await post(`/close?box=${made}`);
    await whole();
  }
  const forgotten = await get(`/m/state?since=${held.rev}&delta=${held.epoch}`, GZ);
  assert.equal(forgotten.body.delta, undefined, "a reading from before the forgotten removals was built on");
  assert.equal(forgotten.body.boxes!.length, held.boxes.length);
  const beforeThem = await get(`/m/state?since=${recent.rev}&delta=${recent.epoch}`, GZ);
  assert.equal(beforeThem.body.delta, undefined, "a reading from just before the forgotten removals was built on");
  const fresh = await whole();
  await post("/title?box=m10", "After the removals");
  const after = await get(`/m/state?since=${fresh.rev}&delta=${fresh.epoch}`, GZ);
  assert.equal(after.body.delta, fresh.rev);
  assert.deepEqual(after.body.boxes!.map(b => b.id), ["m10"]);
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
// the ack also turns the card green (its state, greenTs and writing), and /fresh folds a message into a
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
  // the claim paints the card green only at the ack, in the same save as its message turns delivered (_claim_paints, server.py)
  assert.deepEqual([...acked].sort(), ["greenTs", "pendingStates", "state", "writing"], "the ack moved more than the message's state and the card's green");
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

// ---- the cards a page keeps between opens ------------------------------------------------

// a page that read the board, went to the background, and so kept what it held
async function keeps(idb: FakeIdb){
  const p = page({ idb });
  await p.read();
  await sameAsWhole(p, "the page that keeps its cards");
  await p.keep();
  assert.ok(idb.kept, "the page kept nothing");
  return p;
}

test("the page's order mark is the board's, and its rebuild checks it", () => {
  const ctx = vm.createContext({});
  const from = html.indexOf("function orderMark(");
  vm.runInContext(html.slice(from, html.indexOf("\n}\n", from) + 3), ctx);
  // FNV-1a over the ids joined by a line break: the published values for "a" and "foobar", as the board's own test holds
  assert.equal(ctx.orderMark([]), "811c9dc5");
  assert.equal(ctx.orderMark(["a"]), "e40c292c");
  assert.equal(ctx.orderMark(["foobar"]), "bf9cf968");
  assert.equal(ctx.orderMark(["foo", "bar"]), ctx.orderMark(["foo\nbar"]));
  const merge = pageMerge();
  const card = (id: string) => ({ id, title: id });
  const held = merge(null, { rev: 1, epoch: "e1", boxes: [card("a"), card("b"), card("c")] });
  const lean = { rev: 2, epoch: "e1", delta: 1, count: 3, boxes: [card("b")] };
  assert.notEqual(merge(held, { ...lean, orderMark: ctx.orderMark(["a", "b", "c"]) }), null);
  assert.equal(merge(held, { ...lean, orderMark: ctx.orderMark(["b", "a", "c"]) }), null, "a rebuild in another order than the board's was taken");
  assert.notEqual(merge(held, lean), null, "a reading from a board that sends no mark was refused");
  // a card the board calls new that the page already holds is put where the board says, not twice
  const again = merge(held, { rev: 3, epoch: "e1", delta: 1, count: 3, boxes: [card("a")], after: { a: "c" },
                              orderMark: ctx.orderMark(["b", "c", "a"]) });
  assert.deepEqual(plain(again.order), ["b", "c", "a"]);
});

test("a page that kept its cards is sent only what changed since, and draws what a whole reading would", async () => {
  const idb = new FakeIdb();
  const keeper = await keeps(idb);
  const record = idb.kept!;
  assert.equal(record.rev, keeper.lastRev);
  assert.equal(record.epoch, (await whole()).epoch);
  assert.equal(record.origin, "http://phone.test");
  assert.match(record.format, /^1\.[0-9a-f]+$/);
  assert.deepEqual(idb.keptCards().map(c => c.id), (await whole()).boxes.map(b => b.id), "the kept cards are not the board's, in its order");
  assert.equal(JSON.stringify(idb.keptCards()), JSON.stringify((await whole()).boxes), "the kept cards are not the cards as the board sent them");
  await keeper.keep();
  assert.equal(idb.puts, 1, "a page that held nothing new kept its cards again");

  // the app opened again with nothing changed: the changed reading of the whole board's fields, and no cards
  const quiet = page({ idb });
  const nothing = await quiet.read();
  assert.match(quiet.asked[0], /^\?since=&held=\d+&delta=[0-9a-f]+$/);
  assert.equal(nothing.lean, true);
  assert.equal(nothing.changed, true);
  assert.deepEqual(nothing.cards, []);
  assert.ok(nothing.bytes < 6000, `an open with nothing changed took ${nothing.bytes} bytes`);
  await sameAsWhole(quiet, "an open with nothing changed");
  assert.deepEqual(quiet.problems, []);
  const wholeBytes = (await get("/m/state?since=", GZ)).bytes;
  assert.ok(nothing.bytes * 30 < wholeBytes, `${nothing.bytes} bytes against a whole board's ${wholeBytes}`);

  // everything that can change while the app is away, alone, each against a copy made just before it
  const board0 = (await whole()).boxes;
  const open = board0.filter(b => !b.done && !b.parked && b.project === "facilitator").map(b => b.id);
  const doneCards = board0.filter(b => b.done && b.project === "wiki").map(b => b.id);
  const spare = board0.filter(b => b.done && b.project === "tokens").map(b => b.id);
  const away = async (label: string, change: () => Promise<unknown>, expect: (got: PhoneLeanReadsPageAnswer) => void, ready?: () => Promise<unknown>) => {
    const own = new FakeIdb();
    if (ready) await ready();
    await keeps(own);
    await change();
    const p = page({ idb: own });
    const got = await p.read();
    assert.match(p.asked[0], /^\?since=&held=\d+&delta=[0-9a-f]+$/, label);
    assert.equal(got.lean, true, `${label}: not a lean reading`);
    assert.equal(got.changed, true, label);
    assert.equal(got.encoding, "gzip", label);
    await sameAsWhole(p, label);
    expect(got);
    assert.deepEqual(p.problems, [], label);
    assert.equal(p.pollFails, 0, label);
    return got;
  };
  await away("one card renamed", () => post(`/title?box=${doneCards[0]}`, "Renamed while away"), got => {
    assert.deepEqual(got.cards, [doneCards[0]]);
    assert.ok(got.bytes < 6000, `a one card change took ${got.bytes} bytes`);
  });
  await away("a message sent to a card", () => post(`/send?box=${open[2]}&op=held-send-0001`, "A message while away"), got => {
    assert.deepEqual(got.cards, [open[2]]);
  });
  let made = "";
  await away("a new card", async () => { made = (await post("/create?project=facilitator&op=held-make-0001", "")).id; }, got => {
    assert.deepEqual(got.cards, [made]);
    assert.equal(typeof got.after![made], "string");
    assert.equal(got.ids, false, "a new card brought the whole order");
  });
  const several: string[] = [];
  await away("new cards in several projects, one first on its board", async () => {
    for (const project of ["wiki", "tokens", "wiki", "spare"]) several.push((await post(`/create?project=${project}`, "")).id);
  }, got => {
    assert.deepEqual([...got.cards].sort(), [...several].sort());
    assert.equal(got.ids, false);
    assert.equal(typeof got.after![several[3]], "string");
  });
  await away("an empty card made and closed away", () => post(`/close?box=${made}`), got => {
    assert.deepEqual(got.gone, [made]);
    assert.deepEqual(got.cards, []);
  });
  await away("a card made while the app was away and closed again", async () => {
    const quick = (await post("/create?project=facilitator", "")).id;
    await post(`/close?box=${quick}`);
  }, got => assert.deepEqual(got.cards, []));
  await away("a card done", () => post(`/done?box=${open[0]}&v=1`), got => assert.deepEqual(got.cards, [open[0]]));
  await away("a card parked", () => post(`/park?box=${open[1]}&v=1`), got => assert.deepEqual(got.cards, [open[1]]));
  await away("a card docked", () => post(`/dock?box=${open[3]}&v=1`), got => assert.deepEqual(got.cards, [open[3]]));
  await away("a done card brought back to its project's open cards by a message", () => post(`/send?box=${doneCards[1]}`, "Back again"), got => {
    assert.deepEqual(got.cards, [doneCards[1]]);
  });
  await away("a card to the Bin", () => post(`/bin?box=${spare[0]}`), got => {
    assert.deepEqual(got.gone, [spare[0]]);
    assert.deepEqual(got.cards, []);
  });
  await away("a card to the Bin and back with the board read between", async () => {
    await post(`/bin?box=${spare[1]}`);
    await whole();
    await post(`/bin/restore?box=${spare[1]}`);
  }, got => {
    assert.ok(got.cards.includes(spare[1]), "the card that came back was not sent");
    assert.equal(got.ids, true, "a card that came back from the Bin was placed by a rebuild that cannot know its place");
  });
  await away("a card to the Bin and back with no reading between", async () => {
    await post(`/bin?box=${spare[2]}`);
    await post(`/bin/restore?box=${spare[2]}`);
  }, got => {
    // the card is back as it was: nothing the phone draws moved, so it may or may not be sent, and the
    // board it draws is the board
    assert.equal(got.ids, false);
    assert.ok(got.bytes < 6000, `${got.bytes} bytes came`);
  });
  await away("a card back from the Bin that went in before the copy was kept", () => post(`/bin/restore?box=${spare[3]}`), got => {
    assert.deepEqual(got.cards, [spare[3]]);
    assert.equal(got.ids, true);
  }, () => post(`/bin?box=${spare[3]}`));
  await away("a project's tab closed, and cards made in the lane that opens", async () => {
    const tabs = (await whole()).tabs!;
    await post("/tabs", JSON.stringify({ order: tabs.order, closed: [...tabs.closed, "hayloft"] }));
    await post("/create?project=pastureland", "");
  }, got => assert.equal(got.cards.length, 1));
  await away("a card moved", () => post(`/title?box=${doneCards[2]}`, "Moved to the end"), got => {
    assert.equal(got.ids, true, "a moved card came without the whole order");
    assert.deepEqual(got.cards, [doneCards[2]]);
  });
  await away("every kind at once, and a long time", async () => {
    for (let n = 0; n < 12; n++){
      await post(`/title?box=${doneCards[3 + n]}`, `Renamed ${n}`);
      if (n % 3 === 0) await whole();
    }
    const quick = (await post("/create?project=wiki", "")).id;
    await post(`/done?box=${open[4]}&v=1`);
    await post(`/bin?box=${spare[4]}`);
    await whole();
    await post(`/bin/restore?box=${spare[4]}`);
    await post(`/close?box=${quick}`);
  }, got => assert.ok(got.cards.length >= 14 && got.cards.length < 40, `${got.cards.length} cards came`));
});

test("a kept copy that is any way doubtful is thrown away and the whole board is read", async () => {
  const idb = new FakeIdb();
  await keeps(idb);
  const good = structuredClone(idb.kept!);
  const cards = idb.keptCards();
  const wholeNow = async (p: ReturnType<typeof page>, label: string) => {
    await sameAsWhole(p, label);
    assert.equal(p.lastState.boxes.length, (await whole()).boxes.length, label);
  };
  // found wrong at once, before the board is asked: it is not named
  const early: [string, unknown][] = [
    ["another page's code", { ...good, format: "0.00000000" }],
    ["another address", { ...good, origin: "http://another.test" }],
    ["a revision that is no number", { ...good, rev: "12" }],
    ["a revision that is a fraction", { ...good, rev: 12.5 }],
    ["no run", { ...good, epoch: "" }],
    ["no text", { ...good, text: undefined }],
    ["something that is no record", "garbage"],
  ];
  for (const [label, record] of early){
    const own = new FakeIdb();
    own.put(record);
    const p = page({ idb: own });
    const got = await p.read();
    assert.doesNotMatch(p.asked[0], /held=/, `${label}: the copy was named to the board`);
    assert.equal(got.lean, false, label);
    await wholeNow(p, label);
    await own.settled();
    assert.equal(own.kept, undefined, `${label}: the copy was kept`);
    assert.deepEqual(p.problems, [], label);
  }
  // found wrong by the board or by the rebuild: named, and the board's answer or the rebuild refuses it
  const late: [string, FakeIdbRecord, boolean][] = [
    ["text that does not parse", { ...good, text: `[{"id": "m1", "title": ` }, true],
    ["text that is not a list", { ...good, text: "{}" }, true],
    ["an id twice", { ...good, text: JSON.stringify([...cards, cards[0]]) }, true],
    ["a card with no id", { ...good, text: JSON.stringify([...cards.slice(1), { title: "x" }]) }, true],
    ["a card missing", { ...good, text: JSON.stringify(cards.slice(1)) }, true],
    ["two cards swapped", { ...good, text: JSON.stringify([cards[1], cards[0], ...cards.slice(2)]) }, true],
    ["another run's name", { ...good, epoch: "0a1b2c3d" }, false],
    ["a revision the board never made", { ...good, rev: good.rev + 100000 }, false],
    ["a revision from before the run", { ...good, rev: 1 }, false],
  ];
  for (const [label, record, rebuilt] of late){
    const own = new FakeIdb();
    own.put(record);
    const p = page({ idb: own });
    await p.read();
    assert.match(p.asked[0], /^\?since=&held=\d+&delta=[0-9a-f]+$/, `${label}: the copy was not named`);
    if (rebuilt){
      // the rebuild did not fit: nothing of it drawn, and the whole board asked for at once
      assert.match(p.asked[1], /^\?since=(&ops=.*)?$/, `${label}: the whole board was not asked for after the rebuild did not fit`);
    }
    await wholeNow(p, label);
    await own.settled();
    assert.equal(own.kept, undefined, `${label}: the copy was kept`);
    assert.ok(p.problems.every(m => /did not fit/.test(m) && !/"id"|title/.test(m)), `${label}: ${p.problems.join("; ")}`);
    assert.ok(p.problems.length <= 1, label);
  }
  // an answer that is whole to a copy named is the end of that copy, even from a board that never heard of one
  const old = new FakeIdb();
  old.put(good);
  const p = page({ idb: old, legacy: true });
  const got = await p.read();
  assert.equal(got.lean, false);
  await sameAsWhole(p, "an older board");
  await old.settled();
  assert.equal(old.kept, undefined);
});

test("the cards kept are never drawn before the board answers", async () => {
  const idb = new FakeIdb();
  await keeps(idb);
  const p = page({ idb, patches: [["POLL_DEADLINE_MS = 8000", "POLL_DEADLINE_MS = 300"], ["const POLL_STALL_MS = 8000;", "const POLL_STALL_MS = 300;"]] });
  p.serve(() => new Promise(() => {}));   // a board that does not answer
  await p.read();
  assert.equal(p.pollFails, 1);
  assert.equal(p.applied, 0, "the kept cards were put on the screen");
  assert.equal(p.drawn, 0, "the kept cards were drawn in the list");
  assert.equal(p.lastState, null, "the kept cards are the page's board");
  assert.equal(p.lastRev, null);
  assert.ok(p.heldCopy, "the copy was let go of by a reading that was not answered");
  // and a reading that is answered uses it, once
  await p.read();
  assert.match(p.asked[1], /held=\d+/);
  assert.equal(p.heldCopy, null);
  await sameAsWhole(p, "the reading that came");
  assert.equal(p.applied, 1);
  // a board that answers with a refusal is not a board, and the copy goes with it
  const own = new FakeIdb();
  await keeps(own);
  const refused = page({ idb: own });
  refused.serve(async () => new Response("{}", { status: 401, headers: { "Content-Type": "application/json" } }));
  await refused.read();
  refused.stopCount();
  assert.equal(refused.applied, 0);
  await own.settled();
  assert.equal(own.kept, undefined, "a 401 left the cards kept");
  await refused.keep();
  assert.equal(own.kept, undefined, "a page whose sign-in ended kept its cards again");
  const forbidden = new FakeIdb();
  await keeps(forbidden);
  const no = page({ idb: forbidden });
  no.serve(async () => new Response("{}", { status: 403, headers: { "Content-Type": "application/json" } }));
  await no.read();
  no.stopCount();
  await forbidden.settled();
  assert.equal(forbidden.kept, undefined, "a 403 left the cards kept");
});

test("a write that failed leaves no copy, and signing out wipes it for good", async () => {
  const idb = new FakeIdb();
  const p = page({ idb });
  await p.read();
  await p.keep();
  assert.ok(idb.kept);
  await post("/title?box=m20", "A change before the write that fails");
  await p.read();
  idb.failPuts = true;
  await p.keep();
  await idb.settled();
  assert.equal(idb.kept, undefined, "a copy was left after the write that failed");
  assert.equal(page({ idb }).heldCopy, null);
  // the next time the app goes away it is kept again
  idb.failPuts = false;
  await p.keep();
  const rewritten = idb.kept as FakeIdbRecord | undefined;
  assert.ok(rewritten);
  assert.equal(rewritten.rev, p.lastRev);
  // signed out: the copy is gone, and nothing is kept again by that page
  await p.end();
  assert.equal(idb.kept, undefined, "signing out left the cards kept");
  const puts = idb.puts;
  await post("/title?box=m21", "A change after signing out");
  await p.read();
  await p.keep();
  assert.equal(idb.puts, puts, "a page that signed out kept its cards again");
  const next = page({ idb });
  await next.read();
  assert.doesNotMatch(next.asked[0], /held=/);
  assert.match(html, /await copyEnd\(\)/, "the page's sign out does not wipe the cards kept");
  // the sign-in page wipes them too, for a sign-in that ended anywhere else
  assert.match(await readFile(path.join(ROOT, "m-gate.html"), "utf8"), /indexedDB\.deleteDatabase\("facilitator-m-copy"\)/);
});

test("nothing of the kept cards reaches a log, a report or the board", async () => {
  const idb = new FakeIdb();
  await keeps(idb);
  const doubted = new FakeIdb();
  const text = JSON.stringify([{ id: "m1", title: "A SECRET TITLE" }, { id: "m1", title: "A SECRET TITLE" }]);
  doubted.put({ ...idb.kept!, text });
  const p = page({ idb: doubted });
  await p.read();
  const sent = p.asked.join("\n");
  assert.doesNotMatch(sent, /SECRET/, "a card's words went to the board in a query");
  assert.doesNotMatch(p.problems.join("\n"), /SECRET|"id"/, "a card's words went to a report");
  // the page keeps its cards in the one place and reports through fixed words
  const source = html.slice(html.indexOf("function copyRecord("), html.indexOf("const copyLoaded"));
  assert.doesNotMatch(source, /reportProblem|console\.|fetch\(|localStorage|sessionStorage|postMessage|sendBeacon/,
    "the code that keeps the cards reaches somewhere other than the page's own IndexedDB");
});

test("an older page on this board and this page on an older board both read the board as a whole reading gives it", async () => {
  // the rebuild of the page before this change, as it was: a reading names since and delta, never held
  const OLD_MERGE = `
function mergeReading(held, data){
  const list = Array.isArray(data.boxes) ? data.boxes : [];
  const epoch = typeof data.epoch === "string" ? data.epoch : null;
  if (data.delta == null){
    const cards = new Map(), order = [];
    for (const b of list){ cards.set(b?.id, b); order.push(b?.id); }
    return { rev: data.rev, epoch: cards.size === order.length ? epoch : null, cards, order,
             boxes: Array.isArray(data.boxes) ? list.map(b => b && typeof b === "object" ? { ...b } : b) : data.boxes };
  }
  if (!held || data.delta !== held.rev || epoch === null || epoch !== held.epoch) return null;
  if (!Number.isSafeInteger(data.count) || !list.every(b => b && typeof b === "object")) return null;
  const gone = new Set(Array.isArray(data.gone) ? data.gone : []);
  const after = data.after && typeof data.after === "object" ? data.after : {};
  const cards = new Map(held.cards);
  for (const id of gone) cards.delete(id);
  let order = held.order.filter(id => !gone.has(id));
  for (const b of list){
    cards.set(b.id, b);
    if (Array.isArray(data.ids) || !Object.prototype.hasOwnProperty.call(after, b.id)) continue;
    const before = after[b.id];
    const at = before === "" ? 0 : order.indexOf(before) + 1;
    if (at === 0 && before !== "") return null;
    order.splice(at, 0, b.id);
  }
  if (Array.isArray(data.ids)) order = data.ids.slice();
  const count = data.count;
  if (order.length !== count || cards.size !== count || new Set(order).size !== count ||
      !order.every(id => cards.has(id))) return null;
  return { rev: data.rev, epoch, cards, order, boxes: order.map(id => ({ ...cards.get(id) })) };
}`;
  const oldCtx = vm.createContext({});
  vm.runInContext(OLD_MERGE, oldCtx);
  const merges: [string, (held: unknown, data: unknown) => PhoneLeanReadsMerged | null][] = [
    ["an older page", oldCtx.mergeReading], ["this page", pageMerge()],
  ];
  // a small random walk over the board, with phones of both ages reading at random, one holding what it
  // read since and others opening with what they kept from a reading long before
  let seed = 20261119;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  const all = () => whole();
  let board = await all();
  const binned: string[] = [];
  const lanes = ["facilitator", "wiki", "tokens", "pastureland", "spare"];
  const phones = merges.map(([name, merge]) => ({ name, merge, held: null as PhoneLeanReadsMerged | null }));
  const kept: PhoneLeanReadsMerged[] = [];
  let lean = 0, whole0 = 0, opened = 0, forgotten = 0;
  const check = (label: string, got: PhoneLeanReadsMerged | null, now: PhoneLeanReadsWhole) => {
    assert.ok(got, `${label}: the reading did not fit`);
    assert.equal(got.rev, now.rev, label);
    assert.deepEqual(plain(got.boxes), now.boxes, `${label}: not the board a whole reading gives`);
  };
  for (let step = 0; step < 70; step++){
    const ids = board.boxes.map(b => b.id);
    const roll = rand();
    if (roll < 0.28) await post(`/title?box=${pick(ids)}`, `Walk ${step}`);
    else if (roll < 0.46){ const id = (await post(`/create?project=${pick(lanes)}`, "")).id; if (rand() < 0.5) await post(`/close?box=${id}`); }
    else if (roll < 0.56) await post(`/done?box=${pick(ids)}&v=1`);
    else if (roll < 0.64) await post(`/park?box=${pick(ids)}&v=1`);
    else if (roll < 0.74){ const id = pick(ids); await post(`/bin?box=${id}`); binned.push(id); }
    else if (roll < 0.84 && binned.length) await post(`/bin/restore?box=${binned.splice(Math.floor(rand() * binned.length), 1)[0]}`);
    else if (roll < 0.87) await post(`/title?box=${pick(ids)}`, "Moved to the end");
    else await post(`/send?box=${pick(ids)}`, `Walk message ${step}`);
    if (rand() < 0.35){ board = await all(); continue; }   // the board moves on with nobody reading
    // some phone reads
    const label = `step ${step}`;
    if (rand() < 0.6 || !kept.length){
      const phone = pick(phones);
      const query = phone.held ? `since=${phone.held.rev}&delta=${phone.held.epoch}` : "since=";
      const answer = (await get(`/m/state?${query}`, GZ)).body;
      const now = await all();
      if (answer.changed){
        answer.delta == null ? whole0++ : lean++;
        phone.held = phone.merge(phone.held, answer);
      }
      check(`${label}, ${phone.name}`, phone.held, now);
      if (phone.name === "this page" && rand() < 0.5) kept.push(phone.held!);
    } else {
      // an open with the cards kept from a reading some time ago. the board forgets the removals
      // past the third most recent (the fixture's PHONE_REMOVED_KEPT), so a copy from before them is
      // answered whole, and is the board all the same
      const held = pick(kept.slice(-4));
      const answer = (await get(`/m/state?since=&held=${held.rev}&delta=${held.epoch}`, GZ)).body;
      const now = await all();
      assert.equal(answer.changed, true, label);
      answer.delta == null ? forgotten++ : opened++;
      if (answer.delta != null) assert.equal(answer.delta, held.rev, label);
      check(`${label}, an open with a kept copy`, pageMerge()(held, answer), now);
    }
    board = await all();
  }
  assert.ok(lean > 5 && opened > 2, `the walk read ${lean} lean readings and ${opened} opens (${forgotten} forgotten)`);
  // and whatever each one holds at the end, from wherever it stands
  for (const phone of phones.filter(p => p.held)){
    const answer = (await get(`/m/state?since=${phone.held!.rev}&delta=${phone.held!.epoch}`, GZ)).body;
    const got = answer.changed ? phone.merge(phone.held, answer) : phone.held;
    check(`at the end, ${phone.name}`, got, board);
  }
  for (const held of kept.slice(-4)){
    const answer = (await get(`/m/state?since=&held=${held.rev}&delta=${held.epoch}`, GZ)).body;
    check("at the end, an open with a kept copy", pageMerge()(held, answer), board);
  }
  assert.ok(whole0 >= 2, `${whole0} whole readings`);
});
