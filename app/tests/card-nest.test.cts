// Nesting by call, over real HTTP on a copied board: an agent hangs a card under another card of its
// project (POST /nest), moves it under a different one and takes it out (POST /unnest). The join is the
// one an agent's asks for:: makes, so both readings, the Mac's /state and the phone's /m/state, carry
// asks: {to, ts} on the card, and the question cards made by a reply nest as they did beside it. A card in
// Docked or Deferred that is hung under a card in Doing is brought back to Doing by the call.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { after, before, test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

interface NestCard { id: string; asks?: { to: string; ts: number }; state?: string; parked?: boolean; docked?: boolean; }
interface NestSavedLink { to: string; ts: number; agent: string; asked?: number; }
interface NestSaved { boxes: { id: string; links?: NestSavedLink[] }[]; }
interface NestRow { kind: string; box: string; to?: string; was?: string; agent?: string; }

const SEED = { title: "nest cards", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
] };

let board: BoardFixture;
before(async () => { board = await startBoard({ seed: SEED }); });
after(async () => { if (board) await board.stop(); });

// the person's own page, as Chrome sends its requests
async function page(method: string, route: string, body = "") {
  const r = await board.call(method, route, body);
  let json: any = r.text;
  try { json = JSON.parse(r.text); } catch {}
  return { status: r.status, body: json };
}
// an agent: curl sends no Origin and no Sec-Fetch-Site
async function agent(method: string, route: string, body = "") {
  const r = await fetch(board.origin + route, { method, body });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const make = async (title: string, project = "facilitator"): Promise<string> => {
  const r = await agent("POST", `/create?project=${project}`, title);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id;
};
const cardOf = async (id: string, route = "/state"): Promise<NestCard> =>
  (await page("GET", route)).body.boxes.find((b: NestCard) => b.id === id);
const nest = (box: string, under: string) => agent("POST", `/nest?box=${box}&under=${under}&agent=opus`);
const unnest = (box: string) => agent("POST", `/unnest?box=${box}&agent=opus`);
const saved = async (): Promise<NestSaved> => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const storedLinks = async (id: string): Promise<NestSavedLink[]> => (await saved()).boxes.find(b => b.id === id)!.links || [];
const rows = async (kind: string): Promise<NestRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line)).filter((r: NestRow) => r.kind === kind);
const parents = async (id: string) => [(await cardOf(id)).asks?.to, (await cardOf(id, "/m/state")).asks?.to];

test("a card hung under another shows on the Mac's reading and the phone's, and comes out of both", async () => {
  const w = await make("Nest: the working card");
  const c = await make("Nest: a card to hang");
  assert.deepEqual(await parents(c), [undefined, undefined]);
  const said = await nest(c, w);
  assert.equal(said.status, 200, JSON.stringify(said.body));
  assert.deepEqual({ ...said.body }, { ok: true, id: c, nested: true, under: w, moved: false, from: null, apart: false });
  const desk = await cardOf(c);
  assert.deepEqual(Object.keys(desk.asks!).sort(), ["to", "ts"]);
  assert.deepEqual(await parents(c), [w, w]);
  assert.deepEqual((await cardOf(c, "/m/state")).asks, desk.asks, "the same {to, ts} on both");
  assert.ok(!("asks" in (await cardOf(w))), "nothing on the card it hangs under");
  const [link] = await storedLinks(c);
  assert.deepEqual([link.to, link.agent, link.asked], [w, "opus", desk.asks!.ts], "what a question card keeps");
  assert.deepEqual((await rows("nest")).filter(r => r.box === c).map(r => [r.to, r.agent]), [[w, "opus"]]);
  const out = await unnest(c);
  assert.deepEqual({ ...out.body }, { ok: true, id: c, nested: false, from: w });
  assert.deepEqual(await parents(c), [undefined, undefined]);
  assert.deepEqual((await storedLinks(c)).map(l => [l.to, "asked" in l]), [[w, false]], "the link stays, plain");
  assert.deepEqual((await unnest(c)).body, { ok: true, id: c, nested: false, unchanged: true });
});

test("a card is moved under a different card, and a question card made by a reply beside it nests as before", async () => {
  const w = await make("Nest move: first card");
  const x = await make("Nest move: second card");
  const q = await make("Nest move: a question");
  const reply = await agent("POST", `/reply?box=${q}&agent=opus`, "asks for:: [[Nest move: first card]]\nWhich address?");
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assert.deepEqual(await parents(q), [w, w]);
  const asked = (await cardOf(q)).asks!;
  assert.equal((await cardOf(q)).state, "yours", "a question card waits on the person");
  const c = await make("Nest move: the card");
  await nest(c, w);
  const moved = await nest(c, x);
  assert.deepEqual({ ...moved.body }, { ok: true, id: c, nested: true, under: x, moved: true, from: w, apart: false });
  assert.deepEqual(await parents(c), [x, x]);
  assert.deepEqual((await storedLinks(c)).map(l => [l.to, "asked" in l]), [[w, false], [x, true]]);
  assert.deepEqual((await cardOf(q)).asks, asked, "the question card is as it was");
  const again = await nest(c, x);
  assert.deepEqual({ ...again.body }, { ok: true, id: c, nested: true, under: x, unchanged: true, apart: false });
  const out = await unnest(q);
  assert.deepEqual({ ...out.body }, { ok: true, id: q, nested: false, from: w }, "a question card comes out the same way");
  assert.equal((await cardOf(q)).state, "yours");
});

test("each refusal says why and leaves the board as it was", async () => {
  const w = await make("Refuse: the working card");
  const c = await make("Refuse: a card");
  const d = await make("Refuse: a second card");
  const other = await make("Refuse: another project", "pastureland");
  const closed = await make("Refuse: a card in Done");
  assert.equal((await page("POST", `/done?box=${closed}`)).status, 200);
  await nest(c, w);
  const before = JSON.stringify((await saved()).boxes);
  const refused: [string, number, Promise<{ status: number; body: any }>, RegExp][] = [
    ["a page", 403, page("POST", `/nest?box=${d}&under=${w}`), /only the lane's agent/],
    ["no card", 400, nest("nope", w), /no card nope on the board/],
    ["no parent", 400, nest(d, "nope"), /no card nope on the board/],
    ["under itself", 400, nest(d, d), /cannot hang under itself/],
    ["another project", 409, nest(d, other), /not facilitator/],
    ["a card in Done", 409, nest(closed, w), /is in Done/],
    ["a parent that hangs", 409, nest(d, c), /itself hangs under/],
    ["a loop", 409, nest(w, c), /would make a loop/],
    ["a card with cards under it", 409, nest(w, d), /has cards hung under it/],
  ];
  for (const [what, status, call, words] of refused) {
    const r = await call;
    assert.equal(r.status, status, `${what}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.error, words, what);
  }
  assert.equal(JSON.stringify((await saved()).boxes), before, "nothing stored");
  assert.deepEqual(await parents(c), [w, w], "the card is where it was");
});

test("a card in Deferred or Docked comes back to Doing under a card in Doing, and one under a card out of Doing stays", async () => {
  const w = await make("Back: the working card");
  const deferred = await make("Back: a deferred card");
  const docked = await make("Back: a docked card");
  assert.equal((await page("POST", `/park?box=${deferred}&v=1`)).status, 200);
  assert.equal((await page("POST", `/dock?box=${docked}&v=1`)).status, 200);
  assert.equal((await cardOf(deferred)).parked, true);
  const one = await nest(deferred, w);
  assert.deepEqual({ ...one.body }, { ok: true, id: deferred, nested: true, under: w, moved: false, from: null, apart: false, doing: true, wasIn: "deferred" });
  const two = await nest(docked, w);
  assert.deepEqual({ ...two.body }, { ok: true, id: docked, nested: true, under: w, moved: false, from: null, apart: false, doing: true, wasIn: "docked" });
  for (const route of ["/state", "/m/state"]) {
    for (const id of [deferred, docked]) {
      const card = await cardOf(id, route);
      assert.deepEqual([card.asks?.to, !!card.parked, !!card.docked], [w, false, false], `${route} ${id}`);
    }
  }
  assert.deepEqual((await rows("unpark")).filter(r => r.box === deferred).length, 1);
  assert.deepEqual((await rows("undock")).filter(r => r.box === docked).length, 1);
  const away = await make("Back: a card in Docked");
  const child = await make("Back: a card under it");
  assert.equal((await page("POST", `/dock?box=${away}&v=1`)).status, 200);
  assert.equal((await page("POST", `/park?box=${child}&v=1`)).status, 200);
  const apart = await nest(child, away);
  assert.deepEqual({ ...apart.body }, { ok: true, id: child, nested: true, under: away, moved: false, from: null, apart: true });
  assert.equal((await cardOf(child)).parked, true, "under a card out of Doing it stays where it is");
});
