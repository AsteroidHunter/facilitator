// The Mac board's readings, side by side. Two can be out at once, a ring of the
// board's live line and the one a change on the page asks for, and they can come
// back in either order, the timed one handed on a task later and ready after the
// other was drawn whole. Drawn last, the older one put an edited title back.
// The page's own reading code, the block from "the board's reading,
// lean" to its end in index.html, runs here in a vm with a fetch answered by
// hand: an answer below the reading held is no news and leaves it held
// (DESK_SAME), a reading handed on is behind once a newer one is held
// (deskBehind, which poll asks before it draws), readings at one revision and
// readings from another run of the board are used as they come. No browser and
// no board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const HTML = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const BLOCK = HTML.slice(HTML.indexOf("// ---- the board's reading, lean"), HTML.indexOf("// ---- the board's reading ends"));

type Card = { id: string; title: string };
type Reading = { boxes: Card[]; rev: number; now: number; same?: boolean };
type Answer = Record<string, unknown>;
type Asked = { url: string; answer(body: Answer): void };

const RUN = "run1";
const CARDS: Card[] = [{ id: "1", title: "Garden fence quote plan" }, { id: "2", title: "Another card" }];

// the reading code over a fetch that waits for answer(). Each reading is handed on a task
// after it is made (deskYield: scheduler.yield); while hold(true) is on, that task is held
// until go() lets it through
function page(){
  const asked: Asked[] = [];
  const held: (() => void)[] = [];
  let holding = false;
  const ctx = vm.createContext({
    MessageChannel,
    scheduler: { yield: () => holding ? new Promise<void>(done => held.push(done)) : Promise.resolve() },
    fetch(url: string){
      return new Promise(done => asked.push({ url, answer: body => done({ status: 200, ok: true, json: async () => body }) }));
    },
  });
  vm.runInContext(BLOCK + "\nglobalThis.probe = { readState, deskBehind, DESK_SAME, get held(){ return deskHeld; } };", ctx);
  const probe = ctx.probe as {
    readState(same?: boolean, keep?: boolean): Promise<Reading>;
    deskBehind(reading: object): boolean;
    DESK_SAME: object;
    held: { rev: number; run: string | null; reading: Reading };
  };
  // the next fetch, once the reading code has made it
  async function next(){
    for (let i = 0; i < 50 && !asked.length; i++) await new Promise(r => setImmediate(r));
    const a = asked.shift();
    assert.ok(a, "no reading was asked for");
    return a;
  }
  const hold = (on: boolean) => { holding = on; };
  // the task of the nth reading waiting for it comes
  const go = (n = 0) => { held.splice(n, 1)[0](); };
  return { probe, next, hold, go, waiting: () => held.length };
}

const whole = (rev: number, cards = CARDS, run = RUN): Answer =>
  ({ boxes: cards.map(c => ({ ...c })), rev, now: rev, epoch: run });
// a lean answer built on since: the cards that changed, and the revision and clock
const lean = (since: number, rev: number, changed: Card[]): Answer =>
  ({ delta: since, rev, epoch: RUN, count: CARDS.length, set: { rev, now: rev }, boxes: changed.map(c => ({ ...c })) });

const NEW_TITLE = { id: "1", title: "Garden fence quote" };
const OTHER = { id: "2", title: "Another card, changed" };

async function startAt(p: ReturnType<typeof page>, rev: number){
  const first = p.probe.readState();
  (await p.next()).answer(whole(rev));
  await first;
  assert.equal(p.probe.held.rev, rev);
}

test("an answer that comes back after a newer one is no news, and the reading held does not go back", async () => {
  for (const same of [false, true]){
    const p = page();
    await startAt(p, 5);
    // the older is asked first, the newer second, and the newer comes back first
    const older = p.probe.readState(same);
    const asked1 = await p.next();
    const newer = p.probe.readState(same);
    const asked2 = await p.next();
    assert.match(asked1.url, /since=5&delta=run1$/);
    asked2.answer(lean(5, 7, [NEW_TITLE, OTHER]));
    const drawn = await newer;
    assert.equal(drawn.boxes[0].title, NEW_TITLE.title);
    asked1.answer(lean(5, 6, [OTHER]));
    assert.equal(await older, p.probe.DESK_SAME, "an older answer was handed on to be drawn");
    assert.equal(p.probe.held.rev, 7);
    assert.equal(p.probe.held.reading.boxes[0].title, NEW_TITLE.title, "the reading held went back to the old title");
    assert.equal(p.probe.deskBehind(drawn), false);
    // and the next reading names the newer revision
    const after = p.probe.readState(same);
    const asked3 = await p.next();
    assert.match(asked3.url, /since=7&delta=run1$/);
    asked3.answer(lean(7, 7, []));
    await after;
  }
});

test("a reading waiting for its task is behind once a newer one is held, and the newer is not", async () => {
  const p = page();
  await startAt(p, 5);
  p.hold(true);
  // the timed reading: answered first, then made, and waiting for the task it is handed on in
  const timed = p.probe.readState();
  (await p.next()).answer(lean(5, 6, [OTHER]));
  for (let i = 0; i < 50 && p.waiting() < 1; i++) await new Promise(r => setImmediate(r));
  assert.equal(p.waiting(), 1, "the reading was handed on without waiting for its task");
  // the title is saved, and the save's own reading is answered, made and handed on first
  const whole7 = p.probe.readState();
  const asked = await p.next();
  assert.match(asked.url, /since=6&delta=run1$/);
  asked.answer(lean(6, 7, [NEW_TITLE]));
  for (let i = 0; i < 50 && p.waiting() < 2; i++) await new Promise(r => setImmediate(r));
  assert.equal(p.waiting(), 2);
  p.go(1);
  const drawn = await whole7;
  assert.equal(p.probe.deskBehind(drawn), false, "the newest reading was taken for an old one");
  // the task of the older reading comes after it
  p.go(0);
  const old = await timed;
  assert.equal(old.boxes[0].title, CARDS[0].title, "the reading was not of the older one");
  assert.equal(p.probe.deskBehind(old), true, "a reading older than the one held could be drawn over it");
  assert.equal(p.probe.held.rev, 7);
});

test("in order, each reading is handed on and none is behind when it is ready", async () => {
  const p = page();
  await startAt(p, 5);
  const a = p.probe.readState();
  (await p.next()).answer(lean(5, 6, [OTHER]));
  const first = await a;
  assert.equal(p.probe.deskBehind(first), false);
  const b = p.probe.readState();
  const asked = await p.next();
  assert.match(asked.url, /since=6&delta=run1$/);
  asked.answer(lean(6, 7, [NEW_TITLE]));
  const second = await b;
  assert.equal(p.probe.deskBehind(second), false);
  assert.equal(second.boxes[0].title, NEW_TITLE.title);
  assert.equal(second.boxes[1].title, OTHER.title, "a change from the reading before was lost");
});

test("two readings at one revision are both handed on", async () => {
  const p = page();
  await startAt(p, 5);
  const a = p.probe.readState(), asked1 = await p.next();
  const b = p.probe.readState(), asked2 = await p.next();
  asked2.answer(lean(5, 6, [NEW_TITLE]));
  const second = await b;
  asked1.answer(lean(5, 6, [NEW_TITLE]));
  const first = await a;
  assert.notEqual(first, p.probe.DESK_SAME);
  assert.equal(first.boxes[0].title, NEW_TITLE.title);
  assert.equal(p.probe.deskBehind(first), false);
  assert.equal(p.probe.deskBehind(second), false);
});

test("a reading from another run of the board is used as it comes, whatever its revision", async () => {
  const p = page();
  await startAt(p, 9);
  // the board started again on a state at a lower revision: its whole answer is held
  const a = p.probe.readState();
  const asked = await p.next();
  asked.answer(whole(3, [NEW_TITLE, CARDS[1]], "run2"));
  const got = await a;
  assert.notEqual(got, p.probe.DESK_SAME);
  assert.equal(got.boxes[0].title, NEW_TITLE.title);
  assert.equal(p.probe.held.rev, 3);
  assert.equal(p.probe.held.run, "run2");
  assert.equal(p.probe.deskBehind(got), false);
});
