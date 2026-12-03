// An agent's /create body keeps its first line as the card's title and posts the lines under it as
// the card's first reply, through the same code /reply runs: the card comes out as one made with
// /create then /reply (yellow, one reply, links, nesting for asks for::). Anything /reply would
// refuse refuses the whole create and makes no card. A body of one line, and every page's body, is
// as it was. Over real HTTP on a copied board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { after, before, test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

interface Card { id: string; title: string; state?: string; reply?: string; replies?: number; asks?: { to: string; ts: number }; }
interface Link { id: string; title: string; kind?: string; agent?: string; }

const SEED = { title: "create keeps lines", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
] };

let board: BoardFixture;
before(async () => { board = await startBoard({ seed: SEED }); });
after(async () => { if (board) await board.stop(); });

async function agent(method: string, route: string, body = "") {
  const r = await fetch(board.origin + route, { method, body });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function page(method: string, route: string, body = "") {
  const r = await board.call(method, route, body);
  let json: any = r.text;
  try { json = JSON.parse(r.text); } catch {}
  return { status: r.status, body: json };
}
const create = (body: string, query = "") => agent("POST", "/create?project=facilitator" + query, body);
const cards = async (): Promise<Card[]> => (await page("GET", "/state")).body.boxes;
const cardOf = async (id: string) => (await cards()).find(b => b.id === id);
const linksOf = async (id: string): Promise<Link[]> => (await page("GET", `/links?box=${id}`)).body.links;
const rows = async (box: string) => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(l => JSON.parse(l)).filter((r: { box?: string }) => r.box === box);
async function nextNumber(): Promise<number> {
  const made = await create("Number probe " + Math.random());
  return parseInt(made.body.id.slice(1), 10);
}

test("one line, and the two calls, come out as they always did", async () => {
  const made = await create("Plain title");
  assert.equal(made.status, 200);
  assert.ok(!("replied" in made.body), "nothing was replied");
  assert.equal((await cardOf(made.body.id))!.state, "new");
  const second = await create("Two calls");
  assert.equal((await agent("POST", `/reply?box=${second.body.id}&agent=opus`, "The content.")).status, 200);
  const card = (await cardOf(second.body.id))!;
  assert.equal(card.state, "yours");
  assert.equal(card.replies, 1);
});

test("lines under the title become the card's first reply: yours, one reply, rows in order", async () => {
  const made = await create("Kept title\nThe words under it.\nA second line.");
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.replied, true);
  const card = (await cardOf(made.body.id))!;
  assert.equal(card.title, "Kept title");
  assert.equal(card.state, "yours");
  assert.equal(card.replies, 1);
  assert.match(card.reply || "", /The words under it\.\s*A second line\./);
  assert.equal(made.body.card.state, "yours", "the answer's card is the finished one");
  const order = (await rows(made.body.id)).map(r => r.kind);
  assert.deepEqual(order.slice(0, 2), ["create", "agent"], JSON.stringify(order));
});

test("a blank line only under the title makes a plain card", async () => {
  const made = await create("Only blank under\n\n   \n");
  assert.equal(made.status, 200);
  assert.ok(!("replied" in made.body));
  assert.equal((await cardOf(made.body.id))!.state, "new");
});

test("asks for:: on the second line nests the card under the working card", async () => {
  const work = await create("Work to ask about");
  assert.equal((await agent("POST", `/working?box=${work.body.id}&v=1`)).status, 200);
  const made = await create("Which address\nasks for:: [[Work to ask about]]\nWhich sender address?");
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const card = (await cardOf(made.body.id))!;
  assert.equal(card.state, "yours");
  assert.equal(card.asks!.to, work.body.id);
  assert.deepEqual((await linksOf(made.body.id)).map(l => l.id), [work.body.id]);
  assert.equal((await cardOf(work.body.id))!.state, "working");
});

test("split from:: links with the kind split, under the agent= the create named", async () => {
  const whole = await create("Whole thing");
  const made = await create("A part\nsplit from:: [[Whole thing]]\nThe part's words.", "&agent=opus");
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const link = (await linksOf(made.body.id)).find(l => l.id === whole.body.id);
  assert.ok(link, "linked");
  assert.equal(link!.kind, "split");
  assert.equal(link!.agent, "opus", "the link names the agent, as a /reply with agent= does");
});

test("a near-miss title refuses the create: 409, no card, the next number unchanged", async () => {
  await create("Sensor wiring");
  const before = await nextNumber();
  const count = (await cards()).length;
  const made = await create("Bad card\nSee [[Sensor wirng]] for it.");
  assert.equal(made.status, 409);
  assert.equal(made.body.made, false);
  assert.match(made.body.error, /Sensor wirng/);
  assert.equal((await cards()).length, count, "no card was made");
  assert.equal(await nextNumber(), before + 1, "the number was given back");
});

test("an asks for:: that names no card refuses the create too", async () => {
  const count = (await cards()).length;
  const made = await create("Orphan question\nasks for:: [[No such card anywhere]]\nWhy?");
  assert.equal(made.status, 409);
  assert.equal((await cards()).length, count);
});

test("the same operation twice gives one card and one reply", async () => {
  const op = "&op=" + "c".repeat(32);
  const first = await create("Once only\nOne reply.", op);
  const again = await create("Once only\nOne reply.", op);
  assert.equal(first.status, 200);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, first.body.id);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.replied, true, "the receipt says the reply landed");
  assert.equal((await cardOf(first.body.id))!.replies, 1);
  assert.equal((await cards()).filter(b => b.title === "Once only").length, 1);
});

test(":: on the first line with lines under it is a 400 and makes no card", async () => {
  const count = (await cards()).length;
  const made = await create("asks for:: [[Standing meta card]]\nWhich?");
  assert.equal(made.status, 400);
  assert.match(made.body.error, /first line is the card's title/);
  assert.equal((await cards()).length, count);
});

test("a page's two-line body keeps only the title, as before", async () => {
  const made = await page("POST", "/create?project=facilitator", "Page title\nnot kept");
  assert.equal(made.status, 200);
  assert.ok(!("replied" in made.body));
  const card = (await cardOf(made.body.id))!;
  assert.equal(card.title, "Page title");
  assert.equal(card.state, "new");
});

test("an Omni line with a second line is the next Omni ticket with that line as its reply", async () => {
  const made = await create("  OmNi  \nSecond line words.");
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const card = (await cardOf(made.body.id))!;
  assert.match(card.title, /^Omni Ticket #\d+$/);
  assert.equal(card.replies, 1);
});
