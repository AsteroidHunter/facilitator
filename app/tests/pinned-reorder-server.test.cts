// The pinned strip in the order the reader drags it to, over real HTTP on a copied board on free ports
// (POST /pin/move): the strip is the pins' times in order, so a move writes one time on the card dragged,
// between its new neighbours'; the Mac's reading and the phone's carry the same order, it stays through a
// restart, a card pinned afterwards still goes last, unpinning keeps the order of the others, and a move
// the board cannot make says so and changes nothing.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

async function noTypingHold({ app }: BoardFixtureFolders) {
  const file = path.join(app, "server.py");
  const source = await readFile(file, "utf8");
  await writeFile(file, source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0"));
}
let board: BoardFixture;
before(async () => { board = await startBoard({ prepare: noTypingHold }); });
after(async () => { if (board) await board.stop(); });

type Answer = { ok?: boolean; pinnedTs?: number; unchanged?: boolean; spread?: boolean; error?: string };
async function call<T = any>(method: string, route: string, body?: string): Promise<{ status: number; body: T }> {
  const r = await board.call(method, route, body);
  let json;
  try { json = JSON.parse(r.text); } catch { json = r.text; }
  return { status: r.status, body: json };
}
async function post(route: string, body = "") {
  const r = await call("POST", route, body);
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`);
  return r.body;
}
const pin = (id: string, v = 1) => call<Answer>("POST", `/pin?box=${id}&v=${v}`);
const move = (id: string, before = "") => call<Answer>("POST", `/pin/move?box=${id}&before=${before}`);
type Reading = { rev: number; boxes: { id: string; pinnedTs?: number; done: boolean; state: string; title: string }[] };
const desk = async () => (await call<Reading>("GET", "/state")).body;
const phone = async () => (await call<Reading>("GET", "/m/state")).body;
const strip = (r: Reading, only: string[]) => r.boxes.filter(b => (b.pinnedTs || 0) > 0 && !b.done && only.includes(b.id))
  .sort((a, b) => a.pinnedTs! - b.pinnedTs!).map(b => b.id);
async function made(title: string, project = "facilitator") {
  const id = (await post(`/create?project=${project}`, title)).id as string;
  await post(`/reply?box=${id}`, "an answer");
  return id;
}
// five pinned cards in a row, in the order given
async function five() {
  const ids: string[] = [];
  for (const n of ["A", "B", "C", "D", "E"]) { const id = await made("Card " + n); await pin(id); ids.push(id); }
  return ids;
}
const order = async (ids: string[]) => strip(await desk(), ids);

test("a pinned card dragged in front of another takes that place, in both readings", async () => {
  const [a, b, c, d, e] = await five();
  const r = await move(d, b);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.deepEqual(await order([a, b, c, d, e]), [a, d, b, c, e], "the Mac's strip");
  assert.deepEqual(strip(await phone(), [a, b, c, d, e]), [a, d, b, c, e], "the phone's strip is the Mac's");
});

test("a card goes first, last, and up or down one place", async () => {
  const ids = await five();
  const [a, b, c, d, e] = ids;
  await move(e, a);
  assert.deepEqual(await order(ids), [e, a, b, c, d], "first");
  await move(e);
  assert.deepEqual(await order(ids), [a, b, c, d, e], "last, back where it was pinned");
  await move(a);
  assert.deepEqual(await order(ids), [b, c, d, e, a], "the first to the end");
  await move(a, e);
  assert.deepEqual(await order(ids), [b, c, d, a, e], "one up");
  await move(b, d);
  assert.deepEqual(await order(ids), [c, b, d, a, e], "one down");
});

test("a move writes one time, on the card dragged, and no other card changes", async () => {
  const ids = await five();
  const times = async () => Object.fromEntries((await desk()).boxes.filter(b => ids.includes(b.id)).map(b => [b.id, b.pinnedTs]));
  const was = await times();
  await move(ids[3], ids[1]);
  const now = await times();
  for (const id of ids) if (id !== ids[3]) assert.equal(now[id], was[id], "another card's time moved");
  assert.ok(now[ids[3]]! > was[ids[0]]! && now[ids[3]]! < was[ids[1]]!, "between its new neighbours");
});

test("a move that leaves the order as it was changes nothing and moves no revision", async () => {
  const ids = await five();
  const rev = (await desk()).rev;
  const same = await move(ids[2], ids[3]);   // before the card it already stands before
  assert.equal(same.status, 200);
  assert.equal(same.body.unchanged, true);
  const last = await move(ids[4]);           // last, where it is
  assert.equal(last.body.unchanged, true);
  assert.equal((await desk()).rev, rev);
});

test("a move moves no card between sections and changes nothing else on it", async () => {
  const ids = await five();
  const was = (await desk()).boxes.find(b => b.id === ids[0])!;
  await move(ids[0], ids[3]);
  const now = (await desk()).boxes.find(b => b.id === ids[0])!;
  assert.deepEqual({ ...now, pinnedTs: 0 }, { ...was, pinnedTs: 0 });
});

test("a card pinned after the drag goes last, and unpinning keeps the order of the others", async () => {
  const ids = await five();
  const [a, b, c, d, e] = ids;
  await move(e, b);
  await move(a, d);
  const want = await order(ids);
  assert.deepEqual(want, [e, b, c, a, d], "set up");
  const late = await made("Pinned after"); await pin(late);
  assert.deepEqual(strip(await desk(), [...ids, late]), [...want, late], "a newly pinned card goes where pinning puts it");
  await pin(want[2], 0);
  assert.deepEqual(strip(await desk(), [...ids, late]), [want[0], want[1], want[3], want[4], late]);
  await pin(want[2]);
  assert.deepEqual(strip(await desk(), [...ids, late]), [want[0], want[1], want[3], want[4], late, want[2]], "pinned again, it goes last");
});

test("the order is kept on disk and survives a restart", async () => {
  const ids = await five();
  await move(ids[4], ids[0]);
  await move(ids[2]);
  const want = await order(ids);
  assert.deepEqual(want, [ids[4], ids[0], ids[1], ids[3], ids[2]]);
  await board.restart();
  assert.deepEqual(await order(ids), want, "the Mac's");
  assert.deepEqual(strip(await phone(), ids), want, "the phone's");
});

test("many drags in one place keep the order, however close the times get", async () => {
  const ids = await five();
  const [a, b] = ids;
  // each drop between the same two cards halves the gap
  const spare = [];
  for (let i = 0; i < 6; i++) { const id = await made("Spare " + i); await pin(id); spare.push(id); }
  const all = [...ids, ...spare];
  for (let i = 0; i < 70; i++) {
    const r = await move(spare[i % spare.length], i % 2 ? a : b);
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  const got = await order(all);
  assert.equal(new Set(got).size, all.length);
  const last = spare[69 % spare.length];
  assert.equal(got[got.indexOf(last) + 1], 69 % 2 ? a : b, "the last drop stands where it was put");
  const times = (await desk()).boxes.filter(x => all.includes(x.id)).map(x => x.pinnedTs!);
  assert.equal(new Set(times).size, times.length, "no two pins share a time");
});

test("a card that is not pinned, a before that is not in the strip and a card before itself are refused", async () => {
  const [a, b] = await five();
  const loose = await made("Not pinned");
  const r1 = await move(loose, a);
  assert.equal(r1.status, 409);
  assert.equal((await desk()).boxes.find(x => x.id === loose)!.pinnedTs, 0);
  assert.equal((await move(a, loose)).status, 409, "before a card that is not pinned");
  assert.equal((await move(a, "nobody")).status, 409, "before a card that is not there");
  assert.equal((await move(a, a)).status, 400);
  assert.equal((await move("nobody")).status, 400);
  const done = await made("Done one"); await pin(done); await post(`/done?box=${done}&v=1`);
  assert.equal((await move(b, done)).status, 409, "before a card in Done");
  assert.equal((await move(done)).status, 409, "a card in Done");
});

test("the strip of one project is not moved by a card of another", async () => {
  const ids = await five();
  const other = await made("Other lane", "pastureland");
  await pin(other);
  const r = await move(ids[0], other);
  assert.equal(r.status, 409, "a pinned card of another project is not in this strip");
  assert.deepEqual(await order(ids), ids);
});
