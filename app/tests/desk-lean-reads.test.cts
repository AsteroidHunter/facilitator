// The Mac board's reading, lean. The page names the reading it holds and the
// board sends only what differs from it; laid over what the page holds, that
// must be exactly the reading a plain /state gives, after every kind of change.
//
// The board is the ~700 card fixture (phone-board-fixture.cjs) on a free port
// pair. The page is index.html's own reading code, the block from "the board's
// reading, lean" to its end, run in a vm and reading that board over real
// sockets. After every step its reading is checked against a plain /state taken
// right after it, as JSON text, so every field, every card and the order of
// their keys must agree. Only now and listenerGap, the board's clock, may move
// between the two readings; they are checked to be close. Three fixture
// patches: DESK_KEPT is cut to four, and card m1 and the reading itself carry
// the words of a probe file while it exists, which is a card and a field
// reading two ways at one revision with no save between, as the clock alone
// can do it. No browser, and port 8877 is never touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const v8: typeof import("node:v8") = require("node:v8");
const vm: typeof import("node:vm") = require("node:vm");
const { mkdtemp, readFile, rm, writeFile, unlink }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { boardState, startBoard }: import("./phone-board-fixture.cts").Api = require("./phone-board-fixture.cts");

const ROOT = path.resolve(__dirname, "..");
const KEPT = 4;

let outer: string, board: PhoneBoardFixtureServer, html: string;

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-desk-lean-"));
  html = await readFile(path.join(ROOT, "index.html"), "utf8");
  const state = boardState({ dir: outer });
  board = await startBoard(outer, {
    state,
    extraPatches: [
      ["DESK_KEPT = 32", `DESK_KEPT = ${KEPT}`],
      // these cases are about lean reads, not the typing hold
      // (typing-hold.test.cjs), so a message sent here is free to go out at once
      ["TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0"],
      [`                "queuePos": qpos.get(b["id"], 0),\n`,
       `                "queuePos": qpos.get(b["id"], 0),\n` +
       `                **({"probe": (HERE / "probe.txt").read_text()} if b["id"] == "m1" and (HERE / "probe.txt").exists() else {}),\n`],
      [`        "settingsRev": _settings_rev(),\n`,
       `        "settingsRev": _settings_rev(),\n` +
       `        **({"probe": (HERE / "probe.txt").read_text()} if (HERE / "probe.txt").exists() else {}),\n`],
    ],
  });
});

after(async () => {
  if (board) await board.stop();
  if (outer) await rm(outer, { recursive: true, force: true });
});

async function call(route: string, body?: string){
  const r = await fetch(board.origin + route, body === undefined ? {} : { method: "POST", body });
  const text = await r.text();
  return { status: r.status, bytes: Buffer.byteLength(text), body: JSON.parse(text) };
}
async function post(route: string, body = ""){
  const r = await call(route, body);
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`);
  return r.body;
}

// the page's reading code, reading the fixture board. serve(fn) answers the
// next ask with fn's object instead of the board's
function page(){
  const block = html.slice(html.indexOf("// ---- the board's reading, lean"), html.indexOf("// ---- the board's reading ends"));
  assert.ok(block.length > 1000, "the reading block was not found in index.html");
  const asked: string[] = [], answers: DeskLeanReadsAnswer[] = [], problems: string[] = [];
  let next: (() => unknown) | null = null;
  const ctx = vm.createContext({
    reportProblem(kind: string, e: Error){ problems.push(e.message); },
    // no scheduler.yield here, so the page yields by a posted message
    MessageChannel,
    async fetch(url: string){
      asked.push(url);
      if (next){ const fn = next; next = null; const body = fn(); return { json: async () => body }; }
      const r = await fetch(board.origin + url);
      const text = await r.text();
      const body: Partial<BoardDelta> = JSON.parse(text);
      answers.push({ url, bytes: Buffer.byteLength(text), lean: body.delta != null,
                     cards: (body.boxes || []).map(b => b.id), set: Object.keys(body.set || {}),
                     keys: body.keys, gone: body.gone, after: body.after, ids: Array.isArray(body.ids) });
      return { json: async () => JSON.parse(text) };
    },
  });
  vm.runInContext(block + "\nglobalThis.probe = { readState, get held(){ return deskHeld; } };", ctx);
  let handed: DeskLeanReadsReading | null = null;
  return {
    asked, answers, problems, probe: ctx.probe,
    serve(fn: () => unknown){ next = fn; },
    // a reading: its cards are the board's own, frozen and the very objects of the reading held
    // (and of the reading handed on before it, where the board did not send them again), and
    // everything else in it is its own, shared with neither: the draw writes into that
    async read(){
      const out = await ctx.probe.readState();
      if (out && Array.isArray(out.boxes)){
        const held = ctx.probe.held.reading as DeskLeanReadsReading;
        assert.notEqual(out.boxes, held.boxes, "the page was handed the list of the reading held");
        assert.equal(out.boxes.length, held.boxes.length);
        out.boxes.forEach((c: DeskLeanReadsBox, i: number) => {
          assert.equal(c, held.boxes[i], "the page was handed a card that is not the reading held's own");
          assert.ok(Object.isFrozen(c), "the page was handed a card it could write into");
        });
        const mine = ownObjects(held), before = handed ? ownObjects(handed) : new Set();
        for (const o of ownObjects(out)){
          assert.equal(mine.has(o), false, "the page was handed an object of the reading held");
          assert.equal(before.has(o), false, "the page was handed an object it was handed before");
        }
        handed = out;
      }
      return out;
    },
  };
}

// every object and array in a reading but the cards, which are the board's and shared; the list of
// them is counted, since it is the reading's own
function ownObjects(reading: object){
  const out = new Set<object>();
  const walk = (v: any) => {
    if (v !== null && typeof v === "object" && !out.has(v)){
      out.add(v);
      for (const k of Object.keys(v)) walk(v[k]);
    }
  };
  for (const [k, v] of Object.entries(reading)){
    if (k === "boxes") out.add(v as object);
    else walk(v);
  }
  return out;
}
// the card, and every object and list in it, frozen: a write into it throws or changes nothing
function deepFreeze(v: any, seen = new Set()){
  if (v !== null && typeof v === "object" && !seen.has(v)){
    seen.add(v);
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k], seen);
  }
  return v;
}

// a reading as text with the board's clock taken out, and the clock beside it
function split(reading: object){
  const o = JSON.parse(JSON.stringify(reading));
  const clock: Pick<BoardState, "now" | "listenerGap"> = { now: o.now, listenerGap: o.listenerGap };
  delete o.now; delete o.listenerGap;
  return { text: JSON.stringify(o), clock };
}

// the page's reading against a plain /state taken right after it
async function sameAsWhole(got: DeskLeanReadsReading, label: string){
  const whole = await call("/state");
  assert.equal(whole.status, 200);
  assert.equal("epoch" in whole.body, false, "plain /state carries the lean reading's epoch");
  const a = split(got), b = split(whole.body);
  if (a.text !== b.text){
    const x = JSON.parse(a.text), y: { [field: string]: unknown; boxes?: DeskLeanReadsBox[] } = JSON.parse(b.text);
    const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])]
      .filter(k => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
    const cards = (y.boxes || []).filter((c, i) => JSON.stringify(c) !== JSON.stringify((x.boxes || [])[i])).map(c => c.id);
    assert.fail(`${label}: the page's reading is not the board's; fields ${keys.join(", ")}; cards ${cards.slice(0, 10).join(", ")}`);
  }
  // the clock: now moves on between the two readings, and every gap moves on
  // with it, by as much give as rounding to a tenth leaves
  const moved = b.clock.now - a.clock.now;
  assert.ok(moved >= 0 && moved < 5, `${label}: now is off by ${moved}`);
  assert.deepEqual(Object.keys(a.clock.listenerGap), Object.keys(b.clock.listenerGap), label);
  for (const [lane, gap] of Object.entries(a.clock.listenerGap)){
    const off = b.clock.listenerGap[lane] - gap;
    assert.ok(off <= moved + 0.11 && (off >= moved - 0.11 || b.clock.listenerGap[lane] < 0.11 + moved),
      `${label}: ${lane}'s listener gap is ${gap}, then ${b.clock.listenerGap[lane]} ${moved.toFixed(3)} s later`);
  }
  for (const k of ["epoch", "delta", "gone", "after", "ids", "count", "set", "keys"])
    assert.equal(k in got, false, `${label}: the reading's own ${k} was handed on as board`);
  return whole;
}

test("plain /state is as it was, and since= is the same reading with epoch", async () => {
  const plain = await call("/state");
  const first = await call("/state?since=");
  assert.equal(plain.body.epoch, undefined);
  assert.equal(plain.body.delta, undefined);
  assert.equal(typeof first.body.epoch, "string");
  const { epoch, ...rest } = first.body;
  assert.equal(split(rest).text, split(plain.body).text);
  assert.equal(Object.keys(rest).join(), Object.keys(plain.body).join(), "the whole reading's fields are not in /state's order");
  assert.equal((await call("/state?since=abc")).status, 400);
  // nothing new is a short answer: the clock and nothing else
  const still = await call(`/state?since=${first.body.rev}&delta=${epoch}`);
  assert.equal(still.body.delta, first.body.rev);
  assert.deepEqual(still.body.boxes, []);
  assert.ok(still.bytes < 1500, `an unchanged reading took ${still.bytes} bytes`);
  // a reading from another run, or a revision never read, is answered whole
  for (const ask of [`/state?since=${first.body.rev}&delta=0a1b2c3d`, `/state?since=${first.body.rev}`, "/state?since=12"]){
    const other = await call(ask);
    assert.equal(other.body.delta, undefined, ask);
    assert.equal(other.body.boxes.length, plain.body.boxes.length, ask);
  }
});

test("every kind of change, read lean, gives the reading /state gives", async () => {
  const p = page();
  let got: DeskLeanReadsReading = await p.read();
  assert.equal(p.answers.at(-1)!.lean, false, "the first reading was not whole");
  await sameAsWhole(got, "first reading");
  const step: (label: string, change: () => Promise<unknown>, expect?: (answer: DeskLeanReadsAnswer) => void) => Promise<DeskLeanReadsAnswer> = async (label, change, expect = () => {}) => {
    await change();
    got = await p.read();
    const answer = p.answers.at(-1)!;
    assert.equal(answer.lean, true, `${label}: not a lean reading`);
    await sameAsWhole(got, label);
    expect(answer);
    return answer;
  };
  const sizes: [string, number][] = [];
  const measured: (label: string, change: () => Promise<unknown>, expect: (answer: DeskLeanReadsAnswer) => void) => Promise<number> = async (label, change, expect) => sizes.push([label, (await step(label, change, expect)).bytes]);
  await measured("nothing changed", async () => {}, a => assert.deepEqual(a.cards, []));

  // an agent listening, and then gone again: the presence fields, no save
  const wait = fetch(board.origin + "/wait?project=facilitator&timeout=2&agent=desk-lean-test").then(r => r.json());
  await new Promise(r => setTimeout(r, 300));
  await measured("an agent listening", async () => {}, a => assert.ok(a.set.includes("listening"), "listening did not come"));
  assert.equal(got.listening.facilitator, true);
  assert.equal(got.agents.facilitator.alive, true);
  await wait;
  await measured("the agent gone", async () => {}, a => assert.ok(a.set.includes("listening")));
  assert.equal(got.listening.facilitator, false);

  let made!: { id: string };
  await measured("a new card", async () => { made = await post("/create?project=facilitator", ""); }, a => {
    assert.deepEqual(a.cards, [made.id]);
    assert.equal(typeof a.after![made.id], "string", "the new card came without its place");
  });
  await measured("a message sent", () => post(`/send?box=${made.id}`, "A message to the new card"), a => {
    assert.deepEqual(a.cards, [made.id]);
    assert.ok(a.set.includes("queued"), "the queue count did not come");
  });
  const claim = await (await fetch(board.origin + "/wait?project=facilitator&timeout=0&agent=desk-lean-test")).json();
  assert.equal(claim.box, made.id);
  await measured("a reply", () => post(`/reply?box=${made.id}`, "An answer, in a few words.\n\nAnd a second paragraph."), a => {
    assert.ok(a.cards.includes(made.id));
  });
  assert.equal(got.boxes.find(b => b.id === made.id)!.replyFull, "An answer, in a few words.\n\nAnd a second paragraph.");
  await measured("a title", () => post(`/title?box=${made.id}`, "Renamed for the desk test"), a => assert.deepEqual(a.cards, [made.id]));
  const open = got.boxes.filter(b => !b.done && !b.parked && b.id !== made.id && b.project === "facilitator").map(b => b.id);
  await measured("a card done", () => post(`/done?box=${open[0]}&v=1`), a => assert.deepEqual(a.cards, [open[0]]));
  await measured("a card parked", () => post(`/park?box=${open[1]}&v=1`), a => assert.deepEqual(a.cards, [open[1]]));
  await measured("a magic box filled and opened", () => post(`/magic?box=${made.id}&kind=text`, "What the box shows."), a => {
    assert.deepEqual(a.cards, [made.id]);
  });
  assert.equal(got.boxes.find(b => b.id === made.id)!.magic!.open, true);
  await measured("the magic box closed", () => post(`/magic/close?box=${made.id}`), a => assert.deepEqual(a.cards, [made.id]));
  assert.equal(got.boxes.find(b => b.id === made.id)!.magic!.open, false);
  await measured("the magic box opened again", () => post(`/magic/reopen?box=${made.id}`), a => assert.deepEqual(a.cards, [made.id]));
  assert.equal(got.boxes.find(b => b.id === made.id)!.magic!.open, true);
  const settingsWas = got.settingsRev;
  await measured("a setting changed", () => post("/settings", JSON.stringify({ bgcolor: "#102030" })), a => {
    assert.deepEqual(a.cards, []);
    assert.ok(a.set.includes("settingsRev"), "the settings' revision did not come");
  });
  assert.ok(got.settingsRev > settingsWas);
  // the fixture keeps a profile, so the onboarding flag first comes and then goes
  const profile = path.join(board.dir, "..", "data", "profile.json");
  const kept = await readFile(profile, "utf8");
  assert.equal("onboarding" in got, false);
  await measured("the profile gone (the onboarding needed)", () => unlink(profile), a => {
    assert.ok(a.set.includes("onboarding"));
    assert.equal(a.keys!.at(-1), "onboarding");
  });
  assert.equal(got.onboarding, true);
  await measured("the profile kept again", () => writeFile(profile, kept), a => {
    assert.equal(a.keys!.includes("onboarding"), false);
  });
  assert.equal("onboarding" in got, false);
  await measured("a card to the Bin", () => post(`/bin?box=${open[2]}`), a => assert.deepEqual(a.gone, [open[2]]));
  assert.equal(got.boxes.some(b => b.id === open[2]), false);
  await measured("the card restored", () => post(`/bin/restore?box=${open[2]}`), a => assert.ok(a.cards.includes(open[2])));
  assert.equal(got.boxes.some(b => b.id === open[2]), true);
  await measured("a job working on a card", () => post(`/working?box=${open[3]}&v=1`), a => assert.ok(a.cards.includes(open[3])));
  assert.equal(got.boxes.find(b => b.id === open[3])!.bg, true);
  await measured("the job stopped", () => post(`/working?box=${open[3]}&v=0`), a => assert.ok(a.cards.includes(open[3])));
  await measured("a reply read", () => post("/seen", JSON.stringify({ [made.id]: 1 })), () => {});
  await measured("the empty card closed away", async () => {
    made = await post("/create?project=facilitator", "");
    got = await p.read();
    await post(`/close?box=${made.id}`);
  }, a => assert.deepEqual(a.gone, [made.id]));

  // a card and a field reading two ways at one revision, with no save between
  const rev = got.rev;
  await measured("a card and a field changed with no save", () => writeFile(path.join(board.dir, "probe.txt"), "one"), a => {
    assert.deepEqual(a.cards, ["m1"]);
    assert.ok(a.set.includes("probe"));
    assert.equal(a.keys![a.keys!.indexOf("settingsRev") + 1], "probe", "the new field came without its place");
  });
  assert.equal(got.rev, rev, "the probe moved the revision");
  await measured("and changed back", () => unlink(path.join(board.dir, "probe.txt")), a => {
    assert.deepEqual(a.cards, ["m1"]);
    assert.equal(a.keys!.includes("probe"), false);
  });
  assert.equal(got.boxes.find(b => b.id === "m1")!.probe, undefined);

  assert.deepEqual(p.problems, []);
  assert.ok(p.asked.slice(1).every(s => /^\/state\?since=\d+&delta=[0-9a-f]+$/.test(s)),
    "a reading after the first did not name the reading it held");
  const whole = (await call("/state")).bytes;
  for (const [label, bytes] of sizes) assert.ok(bytes * 50 < whole, `${label}: ${bytes} bytes against ${whole} whole`);
  console.log(`whole /state ${whole} bytes; lean: ${sizes.map(([l, b]) => `${l} ${b}`).join(", ")}`);
});

test("the page is handed the board's cards, frozen: a write into one changes nothing, and nothing written reaches the reading held", async () => {
  const p = page();
  const first: DeskLeanReadsReading = await p.read();
  const target = first.boxes.find(b => b.project === "facilitator" && !b.done)!;
  await post(`/magic?box=${target.id}&kind=text`, "A box to write into.");
  const a: DeskLeanReadsReading = await p.read();
  await sameAsWhole(a, "before the writes");
  // what the draw does to a card it is handed, and worse, into the card with every object and list
  // in it frozen (which the page does not do itself: a write into a list inside a card throws, so
  // that is how a write the page makes there is found): a field written is not changed, a list
  // pushed into throws, and the card is as it was
  const card = a.boxes.find(b => b.id === target.id)!;
  deepFreeze(card);
  const was = JSON.stringify(card);
  card.magic!.open = false;              // magicClose
  card.title = "written by the page";   // holdFlags
  if (card.answered) assert.throws(() => card.answered!.push({ text: "x", ts: 0 }), TypeError);
  assert.throws(() => card.pendingTexts.push("not sent"), TypeError);
  assert.equal(JSON.stringify(card), was, "a write into a card the board sent changed it");
  // the reading's own fields and its list of cards are the page's to write into
  a.tabs.order.reverse();
  a.boxes = a.boxes.filter(b => b.id !== target.id);   // binHide
  a.boxes.push({ ...first.boxes[0], id: "stand-in" });   // a card the board is still making
  a.fetchedAt = 1;
  const b: DeskLeanReadsReading = await p.read();
  assert.equal(p.answers.at(-1)!.lean, true);
  await sameAsWhole(b, "after the page wrote into what is its own");
  assert.notEqual(a, b);
  assert.equal(b.boxes.some(c => c.id === "stand-in"), false, "a card the page added to its list reached the next reading");
  assert.equal(b.boxes.find(c => c.id === target.id)!.title, target.title, "a write into a card reached the reading held");
  // and every card handed on is one of V8's fast objects, as a card JSON.parse
  // makes is: a copy built a key at a time is a dictionary, and the whole draw,
  // which reads cards everywhere, ran half again as slow on one. frozen, they stay fast
  v8.setFlagsFromString("--allow-natives-syntax");
  const fast = new Function("o", "return %HasFastProperties(o)") as (o: unknown) => boolean;
  v8.setFlagsFromString("--no-allow-natives-syntax");
  assert.equal(fast(JSON.parse(JSON.stringify(b.boxes[0]))), true, "the check itself does not see a parsed card as fast");
  assert.ok(b.boxes.every(c => Object.isFrozen(c)), "a card handed on is not frozen");
  assert.ok(b.boxes.every(fast), "a card handed on is a dictionary object");
  assert.ok(b.boxes.filter(c => c.magic).every(c => fast(c.magic)));
});

test("the reading is handed on a task later, by scheduler.yield where the browser has it", async () => {
  const block = html.slice(html.indexOf("// ---- the board's reading, lean"), html.indexOf("// ---- the board's reading ends"));
  const fetchBoard: DeskLeanReadsFetch = async url => { const r = await fetch(board.origin + url); const text = await r.text(); return { json: async () => JSON.parse(text) }; };
  // without scheduler.yield: one posted message a reading
  let posted = 0;
  class Counted extends MessageChannel { constructor(){ super(); posted++; } }
  const plainCtx = vm.createContext({ MessageChannel: Counted, fetch: fetchBoard });
  vm.runInContext(block + "\nglobalThis.readState = readState;", plainCtx);
  await plainCtx.readState();
  await post("/title?box=m50", "Changed before a posted message");
  await sameAsWhole(await plainCtx.readState(), "after a posted message");
  assert.equal(posted, 2);
  // with it: scheduler.yield, once a reading, and no message
  let yields = 0;
  posted = 0;
  const ctx = vm.createContext({ MessageChannel: Counted, scheduler: { yield(){ yields++; return Promise.resolve(); } }, fetch: fetchBoard });
  vm.runInContext(block + "\nglobalThis.readState = readState;", ctx);
  await ctx.readState();
  await post("/title?box=m51", "Changed before scheduler.yield");
  await sameAsWhole(await ctx.readState(), "after scheduler.yield");
  assert.equal(yields, 2);
  assert.equal(posted, 0);
});

test("a timed reading of a board standing still is DESK_SAME, and any change is a new list sharing the unchanged cards", async () => {
  const block = html.slice(html.indexOf("// ---- the board's reading, lean"), html.indexOf("// ---- the board's reading ends"));
  const fetchBoard: DeskLeanReadsFetch = async url => { const r = await fetch(board.origin + url); const text = await r.text(); return { json: async () => JSON.parse(text) }; };
  const ctx = vm.createContext({ MessageChannel, fetch: fetchBoard });
  vm.runInContext(block + "\nglobalThis.probe = { readState, DESK_SAME, get held(){ return deskHeld; } };", ctx);
  const { probe } = ctx;
  // the first reading is whole, asked to say so or not
  const first = await probe.readState(true);
  assert.ok(Array.isArray(first.boxes) && first.boxes.length > 0);
  // an agent the tests above had listening is still going quiet on the board,
  // which is a change; once that has settled only the clock moves
  let still = null;
  for (let n = 0; n < 20 && still !== probe.DESK_SAME; n++){
    await new Promise(r => setTimeout(r, 300));
    still = await probe.readState(true);
    if (still !== probe.DESK_SAME) await sameAsWhole(still, "a timed reading while the board settled");
  }
  // nothing but the clock moved: nothing handed on, and the reading held took the clock in
  const nowWas = probe.held.reading.now;
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(await probe.readState(true), probe.DESK_SAME);
  assert.ok(probe.held.reading.now > nowWas, "the reading held did not take the new clock in");
  await sameAsWhole(await probe.readState(), "the copy after a reading that moved only the clock");
  // a reading not asked to say so is handed on even then
  const plain = await probe.readState();
  assert.ok(Array.isArray(plain.boxes));
  // a changed card, and a changed field that is not the clock, are new readings
  await post("/title?box=m60", "Changed before a timed reading");
  const card = await probe.readState(true);
  assert.notEqual(card, probe.DESK_SAME, "a changed card was taken for the clock");
  await sameAsWhole(card, "a timed reading after a changed card");
  // the new list shares every card that did not change with the reading before it, and the changed card is new
  assert.notEqual(card.boxes, plain.boxes);
  assert.equal(card.boxes.length, plain.boxes.length);
  const moved = card.boxes.filter((c: DeskLeanReadsBox, i: number) => c !== plain.boxes[i]).map((c: DeskLeanReadsBox) => c.id);
  assert.deepEqual([...moved], ["m60"], "a card that did not change was not the same object in the next reading");
  assert.equal(card.boxes.find((c: DeskLeanReadsBox) => c.id === "m60").title, "Changed before a timed reading");
  assert.equal(plain.boxes.find((c: DeskLeanReadsBox) => c.id === "m60").title !== "Changed before a timed reading", true);
  await post("/settings", JSON.stringify({ bgcolor: "#203040" }));
  const field = await probe.readState(true);
  assert.notEqual(field, probe.DESK_SAME, "a changed setting was taken for the clock");
  await sameAsWhole(field, "a timed reading after a changed setting");
});

test("a kept reading (a window nobody can see) takes any change in, hands nothing on and owes a draw; the clock alone owes none", async () => {
  const block = html.slice(html.indexOf("// ---- the board's reading, lean"), html.indexOf("// ---- the board's reading ends"));
  const fetchBoard: DeskLeanReadsFetch = async url => { const r = await fetch(board.origin + url); const text = await r.text(); return { json: async () => JSON.parse(text) }; };
  const fresh = () => {
    const ctx = vm.createContext({ MessageChannel, fetch: fetchBoard });
    vm.runInContext(block + "\nglobalThis.probe = { readState, DESK_SAME, get held(){ return deskHeld; }, get owed(){ return deskOwed; } };", ctx);
    return ctx.probe;
  };
  const probe = fresh();
  await probe.readState();
  // an agent the tests above had listening may still be going quiet on the board,
  // which is a change; once that has settled only the clock moves
  let still = null;
  for (let n = 0; n < 20 && still !== probe.DESK_SAME; n++){
    await new Promise(r => setTimeout(r, 300));
    still = await probe.readState(true);
  }
  assert.equal(still, probe.DESK_SAME, "the board did not settle");
  assert.equal(probe.owed, false, "a reading that was not kept owes a draw");
  // a changed card: taken into the reading held, handed on as DESK_SAME, a draw owed
  await post("/title?box=m62", "Changed while nobody could see");
  assert.equal(await probe.readState(true, true), probe.DESK_SAME, "a kept reading was handed on");
  const card = probe.held.reading.boxes.find((b: { id: string, title: string }) => b.id === "m62");
  assert.equal(card.title, "Changed while nobody could see", "the reading held did not take the change in");
  assert.equal(probe.owed, true, "a kept reading that brought a change owes no draw");
  // a plain reading after it is the whole reading, as it always was
  await sameAsWhole(await probe.readState(), "a plain reading after a kept one");
  // a kept reading that moved only the clock: DESK_SAME, nothing owed
  const clockOnly = fresh();
  await clockOnly.readState();
  const nowWas = clockOnly.held.reading.now;
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(await clockOnly.readState(true, true), clockOnly.DESK_SAME);
  assert.ok(clockOnly.held.reading.now > nowWas, "the reading held did not take the new clock in");
  assert.equal(clockOnly.owed, false, "a kept reading that moved only the clock owes a draw");
});

test("a field the board sends again as the page holds it is no change, and one it sends changed is", async () => {
  const p = page();
  await p.read();
  const held = p.probe.held;
  // an agent's liveness that moved without the revision is sent on every
  // reading after; sent again as it stands, the board is standing still
  const answer: (agents: Record<string, LaneAgent>) => BoardDelta = agents => ({ delta: held.rev, epoch: held.epoch, rev: held.rev, count: held.order.length, boxes: [],
    set: { now: held.reading.now + 1, listenerGap: held.reading.listenerGap, agents } });
  p.serve(() => answer(JSON.parse(JSON.stringify(held.reading.agents))));
  assert.equal((await p.probe.readState(true)).same, true, "a field sent again unchanged was taken for a change");
  p.serve(() => answer({ ...JSON.parse(JSON.stringify(held.reading.agents)), facilitator: { name: "invented", alive: true, offrecord: false } }));
  const changed = await p.probe.readState(true);
  assert.notEqual(changed.same, true, "a changed field was taken for the clock");
  assert.equal(changed.agents.facilitator.name, "invented");
  assert.deepEqual(p.problems, []);
});

test("a reading handed on shares the board's cards with the reading held and with every reading beside it, and nothing else", async () => {
  const block = html.slice(html.indexOf("// ---- the board's reading, lean"), html.indexOf("// ---- the board's reading ends"));
  const fetchBoard: DeskLeanReadsFetch = async url => { const r = await fetch(board.origin + url); const text = await r.text(); return { json: async () => JSON.parse(text) }; };
  const ctx = vm.createContext({ MessageChannel, fetch: fetchBoard });
  vm.runInContext(block + "\nglobalThis.probe = { readState, get held(){ return deskHeld; } };", ctx);
  const { probe } = ctx;
  const one: DeskLeanReadsReading = await probe.readState();
  await post("/title?box=m70", "Changed before a second reading");
  const two: DeskLeanReadsReading = await probe.readState();
  await sameAsWhole(two, "a reading that shares its cards");
  // the cards are the reading held's own, and the one that changed is the only one that is not the earlier reading's
  const held = probe.held.reading as DeskLeanReadsReading;
  two.boxes.forEach((c, i) => assert.equal(c, held.boxes[i], "a card is not the reading held's own"));
  const changed = two.boxes.filter(c => !one.boxes.includes(c)).map(c => c.id);
  assert.deepEqual([...changed], ["m70"]);
  // nothing else is shared: not the list, and not a field
  assert.notEqual(two.boxes, held.boxes);
  assert.notEqual(two.boxes, one.boxes);
  const mine = ownObjects(held), before = ownObjects(one);
  for (const o of ownObjects(two)){
    assert.equal(mine.has(o), false, "an object of the reading held was handed on");
    assert.equal(before.has(o), false, "an object of the reading before was handed on");
  }
  assert.equal(JSON.stringify(Object.keys(two)), JSON.stringify(Object.keys(held)), "the fields came in another order");
  // writing into the list handed on, which the draw does (the cards the board is still making are added to it), is the reading's own
  two.boxes.length = 0;
  assert.equal(held.boxes.length > 0 && probe.held.reading.boxes.length > 0, true, "the reading held lost its cards with the list handed on");
  v8.setFlagsFromString("--allow-natives-syntax");
  const fast = new Function("o", "return %HasFastProperties(o)") as (o: unknown) => boolean;
  v8.setFlagsFromString("--no-allow-natives-syntax");
  assert.ok(held.boxes.every(fast), "a card handed on is a dictionary object");
});

test("a lean answer that does not fit is never used: the whole board is read at once", async () => {
  const p = page();
  const first = await p.read();
  await post("/title?box=m20", "Changed before a bad answer");
  for (const bad of [
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length + 1, set: { rev: held.rev + 1 }, boxes: [] }),
    held => ({ delta: held.rev - 1, epoch: held.epoch, rev: held.rev + 1, count: held.order.length, set: {}, boxes: [] }),
    held => ({ delta: held.rev, epoch: "not-this-run", rev: held.rev + 1, count: held.order.length, set: {}, boxes: [] }),
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length + 1, set: { rev: held.rev + 1 },
               boxes: [{ id: "new" }], after: { new: "no-such-card" } }),
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length, set: { rev: held.rev + 2 }, boxes: [] }),
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length, set: null, boxes: [] }),
    // a field named that neither came nor is held, and an order without the cards
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length, set: { rev: held.rev + 1 },
               keys: [...Object.keys(held.reading), "unheard"], boxes: [] }),
    held => ({ delta: held.rev, epoch: held.epoch, rev: held.rev + 1, count: held.order.length, set: { rev: held.rev + 1 },
               keys: Object.keys(held.reading).filter(k => k !== "boxes"), boxes: [] }),
  ] as ((held: any) => object)[]){
    const held = p.probe.held;
    p.serve(() => bad(held));
    const before = p.asked.length;
    const got = await p.read();
    assert.deepEqual(p.asked.slice(before + 1), ["/state?since="], "the whole board was not asked for");
    assert.equal(p.answers.at(-1)!.lean, false);
    await sameAsWhole(got, "after a bad answer");
    assert.notEqual(got.boxes.length, 0);
  }
  assert.equal(p.problems.length, 8);
  assert.ok(first.boxes.length > 0);
  // an answer that is no reading is handed on as it came, as it always was,
  // and the reading held stays held
  const held = p.probe.held;
  p.serve(() => ({ error: "the board is busy answering other readers" }));
  assert.deepEqual(JSON.parse(JSON.stringify(await p.read())), { error: "the board is busy answering other readers" });
  assert.equal(p.probe.held, held);
  await post("/title?box=m21", "Changed after a busy answer");
  await sameAsWhole(await p.read(), "after a busy answer");
  assert.equal(p.answers.at(-1)!.lean, true, "a busy answer cost the held reading");
});

test("two readings asked at once both build on the reading held", async () => {
  const p = page();
  await p.read();
  await post("/title?box=m30", "Changed before two readings");
  const [a, b] = await Promise.all([p.read(), p.read()]);
  assert.deepEqual(p.problems, []);
  assert.ok(p.answers.slice(-2).every(x => x.lean), "a reading asked alongside another was not lean");
  await sameAsWhole(a, "the first of two");
  await sameAsWhole(b, "the second of two");
});

test("a reading the board no longer remembers is answered whole and built on again", async () => {
  const p = page();
  await p.read();
  const held = p.probe.held;
  // DESK_KEPT readings at newer revisions, made by another reader
  for (let n = 0; n < KEPT; n++){
    await post("/title?box=m40", `Changed again ${n}`);
    await call("/state?since=");
  }
  const got = await p.read();
  assert.equal(p.answers.at(-1)!.lean, false, "a reading past DESK_KEPT was still built on");
  assert.ok(p.asked.at(-1)!.includes(`since=${held.rev}&delta=`));
  await sameAsWhole(got, "after the board forgot");
  await post("/title?box=m40", "And once more");
  await sameAsWhole(await p.read(), "built on again");
  assert.equal(p.answers.at(-1)!.lean, true);
  assert.deepEqual(p.problems, []);
});
