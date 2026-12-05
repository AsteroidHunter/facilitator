// Pinned tickets, over real HTTP on a copied board on free ports (POST /pin): the reader pins a
// card to the top of its project's list and unpins it again. The pin is one time on the card,
// kept by the board, so the Mac's reading and the phone's carry the same one (pinnedTs, 0 for a
// card that is not pinned) and the two always agree; the strip is drawn from the time, oldest pin
// first. A card put in Done or in the Bin leaves the strip for good, a card in Done cannot be
// pinned, a card in Docked or Deferred keeps its pin, and a pin survives a restart. A pin moves
// no card and changes nothing else on it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

// these cases are about the pin, not the typing hold (typing-hold.test.cjs)
async function noTypingHold({ app }: BoardFixtureFolders) {
  const file = path.join(app, "server.py");
  const source = await readFile(file, "utf8");
  const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, source, "test server typing hold was not patched");
  await writeFile(file, patched);
}

let board: BoardFixture;
before(async () => { board = await startBoard({ prepare: noTypingHold }); });
after(async () => { if (board) await board.stop(); });

type Pin = { ok?: boolean; pinnedTs?: number; unchanged?: boolean; error?: string };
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
const pin = (id: string, v = 1) => call<Pin>("POST", `/pin?box=${id}&v=${v}`);
type Reading = { rev: number; boxes: { id: string; pinnedTs?: number; docked: boolean; parked: boolean; done: boolean; state: string; replies: number; ball: string; title: string; seen: number }[] };
const desk = async () => (await call<Reading>("GET", "/state")).body;
const phone = async () => (await call<Reading>("GET", "/m/state")).body;
const deskBox = async (id: string) => (await desk()).boxes.find(b => b.id === id);
const phoneBox = async (id: string) => (await phone()).boxes.find(b => b.id === id);
const saved: () => Promise<{ boxes: { id: string; pinned_ts?: number }[] }> = async () => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const make: (title: string) => Promise<string> = async title => (await post("/create?project=facilitator", title)).id;
// a card that has an answer on it: it stands in Doing as the reader's own
async function made(title: string) {
  const id = await make(title);
  await post(`/reply?box=${id}`, "an answer");
  return id;
}
// the cards the strip would hold in the open project, as the pages draw it: pinned and not in Done,
// the order they were pinned in
const strip = (r: Reading) => r.boxes.filter(b => (b.pinnedTs || 0) > 0 && !b.done).sort((a, b) => a.pinnedTs! - b.pinnedTs!).map(b => b.id);

test("a card nobody pinned reads as not pinned on the Mac and on the phone", async () => {
  const id = await made("Plain card");
  assert.equal((await deskBox(id))!.pinnedTs, 0);
  assert.equal((await phoneBox(id))!.pinnedTs, 0);
});

test("a pin is one time on the card, the same on both readings", async () => {
  const id = await made("Pin me");
  const before = Date.now() / 1000;
  const r = await pin(id);
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.ok(r.body.pinnedTs! >= before - 2 && r.body.pinnedTs! <= Date.now() / 1000 + 2, "the time it was pinned");
  assert.equal((await deskBox(id))!.pinnedTs, r.body.pinnedTs, "the Mac's reading");
  assert.equal((await phoneBox(id))!.pinnedTs, r.body.pinnedTs, "the phone's reading, the very same time");
});

test("pinning a pinned card, or unpinning one that is not, changes nothing and moves no revision", async () => {
  const id = await made("Twice");
  const first = await pin(id);
  const rev = (await desk()).rev;
  const again = await pin(id);
  assert.equal(again.status, 200);
  assert.equal(again.body.unchanged, true);
  assert.equal(again.body.pinnedTs, first.body.pinnedTs, "it keeps the time it had");
  assert.equal((await desk()).rev, rev, "no revision for a pin that was already so");
  const off = await pin(id, 0);
  assert.equal(off.body.ok, true);
  assert.equal(off.body.pinnedTs, 0);
  assert.equal((await deskBox(id))!.pinnedTs, 0);
  assert.equal((await phoneBox(id))!.pinnedTs, 0, "the phone sees it unpinned at once");
  const rev2 = (await desk()).rev;
  const none = await pin(id, 0);
  assert.equal(none.body.unchanged, true);
  assert.equal((await desk()).rev, rev2);
});

test("the strip is in the order the cards were pinned, and a card pinned again goes to the end", async () => {
  const a = await made("First"), b = await made("Second"), c = await made("Third");
  await pin(b); await pin(c); await pin(a);
  assert.deepEqual(strip(await desk()).filter(id => [a, b, c].includes(id)), [b, c, a]);
  assert.deepEqual(strip(await phone()).filter(id => [a, b, c].includes(id)), [b, c, a], "the phone's strip is the Mac's");
  await pin(b, 0);
  await pin(b);
  assert.deepEqual(strip(await desk()).filter(id => [a, b, c].includes(id)), [c, a, b]);
});

test("a card pinned from any section keeps its pin there, and moving it between sections does not unpin it", async () => {
  const docked = await made("Docked pin"), deferred = await made("Deferred pin"), doing = await made("Doing pin");
  await post(`/dock?box=${docked}&v=1`);
  await post(`/park?box=${deferred}&v=1`);
  for (const id of [docked, deferred, doing]) assert.equal((await pin(id)).status, 200);
  const r = await desk();
  assert.equal(r.boxes.find(b => b.id === docked)!.docked, true);
  assert.equal(r.boxes.find(b => b.id === deferred)!.parked, true);
  assert.deepEqual(strip(r).filter(id => [docked, deferred, doing].includes(id)), [docked, deferred, doing], "all three, whichever section");
  // the pinned Doing card goes to Docked and back
  await post(`/dock?box=${doing}&v=1`);
  assert.ok((await deskBox(doing))!.pinnedTs! > 0, "docked, still pinned");
  await post(`/dock?box=${doing}&v=0`);
  assert.ok((await deskBox(doing))!.pinnedTs! > 0, "back in Doing, still pinned");
});

test("a pin moves no card and changes nothing else on it", async () => {
  const id = await made("Untouched");
  const was = await deskBox(id);
  await pin(id);
  const now = await deskBox(id);
  for (const key of ["docked", "parked", "done", "state", "replies", "ball", "title", "seen"] as const)
    assert.deepEqual(now![key], was![key], `a pin changed ${key}`);
  await pin(id, 0);
  assert.deepEqual({ ...(await deskBox(id)), pinnedTs: 0 }, { ...was, pinnedTs: 0 });
});

test("a card put in Done leaves the strip, and is not pinned when it comes back", async () => {
  const id = await made("Finished card");
  await pin(id);
  assert.ok(strip(await desk()).includes(id));
  await post(`/done?box=${id}&v=1`);
  assert.equal((await deskBox(id))!.pinnedTs, 0, "the Mac's reading drops it");
  assert.equal((await phoneBox(id))!.pinnedTs, 0, "and the phone's");
  assert.ok(!strip(await desk()).includes(id));
  await post(`/done?box=${id}&v=0`);
  assert.equal((await deskBox(id))!.pinnedTs, 0, "out of Done, it is not pinned again of itself");
  assert.ok(!strip(await desk()).includes(id));
});

test("the cross, which closes the card, drops its pin as well", async () => {
  const id = await made("Closed card");
  await pin(id);
  assert.equal((await call("POST", `/close?box=${id}`)).status, 200);
  const box = await deskBox(id);
  assert.equal(box!.done, true, "it is in Done");
  assert.equal(box!.pinnedTs, 0);
  assert.equal((await phoneBox(id))!.pinnedTs, 0);
});

test("a card in Done cannot be pinned", async () => {
  const id = await made("Already done");
  await post(`/done?box=${id}&v=1`);
  const r = await pin(id);
  assert.equal(r.status, 409);
  assert.match(r.body.error!, /Done/);
  assert.equal((await deskBox(id))!.pinnedTs, 0);
  // unpinning it is always fine
  assert.equal((await pin(id, 0)).status, 200);
});

test("a card in the Bin leaves the strip, and comes back from it unpinned", async () => {
  const id = await made("Binned pin"), other = await made("Stays pinned");
  await pin(id); await pin(other);
  await post(`/bin?box=${id}`);
  assert.equal(await deskBox(id), undefined, "gone from the Mac's reading");
  assert.equal(await phoneBox(id), undefined, "gone from the phone's");
  assert.ok(strip(await desk()).includes(other), "the other pin stands");
  assert.ok(!strip(await desk()).includes(id));
  await post(`/bin/restore?box=${id}`);
  assert.equal((await deskBox(id))!.pinnedTs, 0, "restored as it was, but not pinned");
  assert.equal((await phoneBox(id))!.pinnedTs, 0);
});

test("a card that is deleted for good is no longer in either reading to be pinned", async () => {
  const id = await make("A new card nobody wrote in");
  await pin(id);
  assert.ok(strip(await desk()).includes(id));
  assert.equal((await call("POST", `/close?box=${id}`)).status, 200);   // an empty card is removed, not put in Done
  assert.equal(await deskBox(id), undefined);
  assert.ok(!strip(await desk()).includes(id));
  assert.ok(!strip(await phone()).includes(id));
  assert.equal((await pin(id)).status, 400, "and asking for it is a bad box");
});

test("an unknown card is refused", async () => {
  const r = await pin("no-such-card");
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "bad box");
});

test("the pin is kept on disk and survives a restart, in both readings", async () => {
  const id = await made("Remembered pin"), loose = await made("Remembered, not pinned");
  const at = (await pin(id)).body.pinnedTs;
  assert.equal((await saved()).boxes.find(b => b.id === id)!.pinned_ts, at, "written to the board's file");
  assert.equal((await saved()).boxes.find(b => b.id === loose)!.pinned_ts, undefined, "an unpinned card carries none");
  await board.restart();
  assert.equal((await deskBox(id))!.pinnedTs, at);
  assert.equal((await phoneBox(id))!.pinnedTs, at);
  assert.equal((await deskBox(loose))!.pinnedTs, 0);
});

test("a pin belongs to its card and so to its project: another project's card is not pinned by it", async () => {
  const mine = await made("In the first project");
  const theirs = (await post("/create?project=pastureland", "In the other project")).id as string;
  await pin(mine);
  assert.ok((await deskBox(mine))!.pinnedTs! > 0);
  assert.equal((await deskBox(theirs))!.pinnedTs, 0);
  await pin(theirs);
  await pin(mine, 0);
  assert.equal((await deskBox(mine))!.pinnedTs, 0, "unpinning one leaves the other's");
  assert.ok((await deskBox(theirs))!.pinnedTs! > 0);
  assert.equal((await phoneBox(theirs))!.pinnedTs! > 0, true, "and the phone reads each project's own");
});
