// The card a press on a title no card has yet makes, over real HTTP on a copied board on free
// ports: POST /create?project=P&once=1&from=ID with the title as the body. The card has exactly
// that title, is in the project asked for and stays in Doing; the card the title was pressed on is
// linked to it and the title it waited as reads as that card from then on; a card that has the title
// by now (in Doing, Done or another project) is answered and none is made, so two presses make one
// card; the Bin's card does not count, as it does not for the title's own reading; a title no card
// can hold is turned down with none made; and a plain /create is as it always was.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

let board: BoardFixture;
const SEED = { title: "fixture board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
] };
before(async () => { board = await startBoard({ seed: SEED }); });
after(async () => { if (board) await board.stop(); });

async function page(route: string, body = "") {
  const r = await board.call("POST", route, body);
  let json: any = null;
  try { json = JSON.parse(r.text); } catch { json = r.text; }
  return { status: r.status, body: json };
}
// an agent writes with no browser headers
async function agent(route: string, body = "") {
  const r = await fetch(board.origin + route, { method: "POST", body });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const state = async () => (await (await fetch(board.origin + "/state")).json()) as { boxes: any[] };
const titled = async (title: string) => (await state()).boxes.filter(b => b.title === title);
const links = async (id: string) => (await (await fetch(board.origin + `/links?box=${id}`)).json()) as { links: { id: string }[]; backlinks: { id: string }[] };
async function card(title: string, project = "facilitator") {
  const made = await page(`/create?project=${project}`, title);
  assert.equal(made.status, 200);
  return made.body.id as string;
}
// a card whose reply names a title no card has: the reply's reading of the title
async function writer(words: string, project = "facilitator") {
  const id = await card(`writer of ${words.slice(0, 8)}`, project);
  assert.equal((await agent(`/reply?box=${id}`, words)).status, 200);
  return id;
}
const refs = async (id: string) => {
  const thread = await (await fetch(board.origin + `/thread?box=${id}`)).json() as { messages: { refs?: Record<string, string> }[] };
  return thread.messages.map(m => m.refs || {}).reduce((all, one) => ({ ...all, ...one }), {} as Record<string, string>);
};

test("a press makes the card with exactly the title, in the project asked for, in Doing, and the writing card links to it", async () => {
  const from = await writer("Next: [[Garden bed plan]] soon.");
  assert.equal((await refs(from))["Garden bed plan"], "", "the title waits as no card's");
  const made = await page(`/create?project=facilitator&once=1&from=${from}&src=missing-link`, "Garden bed plan");
  assert.equal(made.status, 200);
  assert.equal(made.body.ok, true);
  assert.ok(!made.body.existing);
  const cards = await titled("Garden bed plan");
  assert.equal(cards.length, 1, "one card");
  assert.equal(cards[0].id, made.body.id);
  assert.equal(cards[0].project, "facilitator");
  assert.ok(!cards[0].done && !cards[0].docked && !cards[0].parked, "the card is in Doing");
  assert.equal(made.body.card.title, "Garden bed plan", "the card rides back in the phone's shape");
  // the title the reply waited as is now the card's: drawn as a link, and the card is in the writer's links
  assert.equal((await refs(from))["Garden bed plan"], made.body.id);
  assert.deepEqual((await links(from)).links.map(l => l.id), [made.body.id]);
  assert.deepEqual((await links(made.body.id)).backlinks.map(l => l.id), [from]);
});

test("the card is made in the project of the card the press was on", async () => {
  const from = await writer("See [[Meadow notes]]", "pastureland");
  const made = await page(`/create?project=pastureland&once=1&from=${from}&src=missing-link`, "Meadow notes");
  assert.equal(made.status, 200);
  assert.equal((await titled("Meadow notes"))[0].project, "pastureland");
});

test("two presses on one title, from one window or two, make one card", async () => {
  const a = await writer("One: [[Twin title]]");
  const b = await writer("Two: [[Twin title]]");
  const [first, second] = await Promise.all([
    page(`/create?project=facilitator&once=1&from=${a}&src=missing-link`, "Twin title"),
    page(`/create?project=facilitator&once=1&from=${b}&src=missing-link`, "Twin title"),
  ]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(first.body.id, second.body.id, "the same card is answered");
  assert.equal([first.body, second.body].filter(r => r.existing).length, 1, "the second press is told it was there");
  assert.equal((await titled("Twin title")).length, 1);
  // both writing cards are linked to it
  assert.deepEqual((await links(first.body.id)).backlinks.map(l => l.id).sort(), [a, b].sort());
  // and a press on a title a card has had for long is the same
  const again = await page(`/create?project=facilitator&once=1&from=${a}&src=missing-link`, "Twin title");
  assert.equal(again.body.id, first.body.id);
  assert.equal(again.body.existing, true);
  assert.equal((await titled("Twin title")).length, 1);
});

test("a card that has the title in Done, or in another project, is the card answered, and none is made", async () => {
  const doneCard = await card("Finished plan");
  assert.equal((await page(`/done?box=${doneCard}`)).status, 200);
  const from = await writer("Was [[Finished plan]]");
  const pressed = await page(`/create?project=facilitator&once=1&from=${from}&src=missing-link`, "Finished plan");
  assert.equal(pressed.body.id, doneCard);
  assert.equal(pressed.body.existing, true);
  assert.equal((await titled("Finished plan")).length, 1);

  const elsewhere = await card("Lane two plan", "pastureland");
  const there = await page(`/create?project=facilitator&once=1&from=${from}&src=missing-link`, "Lane two plan");
  assert.equal(there.body.id, elsewhere);
  assert.equal((await titled("Lane two plan")).length, 1);
});

test("a card in the Bin does not hold the title: the press makes a new card and leaves the Bin's alone", async () => {
  const binned = await card("Thrown away plan");
  assert.equal((await page(`/bin?box=${binned}`)).status, 200);
  assert.equal((await titled("Thrown away plan")).length, 0);
  const from = await writer("Maybe [[Thrown away plan]]");
  const made = await page(`/create?project=facilitator&once=1&from=${from}&src=missing-link`, "Thrown away plan");
  assert.equal(made.status, 200);
  assert.notEqual(made.body.id, binned);
  assert.ok(!made.body.existing);
  assert.equal((await titled("Thrown away plan")).length, 1);
  const bin = await page("/bin", "");
  assert.ok(bin.status === 200 || bin.status === 405 || bin.status === 400);
  const listed = await (await fetch(board.origin + "/bin")).json() as { cards: { id: string }[] };
  assert.ok(listed.cards.some(c => c.id === binned), "the Bin's card is still in the Bin");
});

test("titles differing in case are different titles, as everywhere on the board", async () => {
  // the lower-case title is written first: the board turns an agent's reply away that names a title
  // one letter's case from a card's, so the card with the other case is made after
  const from = await writer("Lower [[case matters]]");
  const upper = await card("Case Matters");
  assert.equal((await refs(from))["case matters"], "", "the waiting title is not the other case's card");
  const made = await page(`/create?project=facilitator&once=1&from=${from}&src=missing-link`, "case matters");
  assert.equal(made.status, 200);
  assert.notEqual(made.body.id, upper);
  assert.equal((await titled("case matters")).length, 1);
  assert.equal((await titled("Case Matters")).length, 1);
});

test("a title no card can hold is turned down and nothing is made", async () => {
  const before = (await state()).boxes.length;
  const bad: string[] = ["", "x".repeat(81), "…", "omni ticket", "Omni card #4", "two\nlines"];
  for (const title of bad) {
    const r = await page("/create?project=facilitator&once=1&src=missing-link", title);
    assert.equal(r.status, 400, JSON.stringify(title));
  }
  assert.equal((await state()).boxes.length, before, "no card was made by any of them");
  // 80 characters is the longest a card's title can be
  const longest = "y".repeat(80);
  const ok = await page("/create?project=facilitator&once=1&src=missing-link", longest);
  assert.equal(ok.status, 200);
  assert.equal((await titled(longest)).length, 1);
  assert.equal((await page("/create?project=nowhere&once=1&src=missing-link", "Anywhere")).status, 400);
});

test("a card is never linked to itself, an unknown card is no source, and a missing from is fine", async () => {
  const self = await page("/create?project=facilitator&once=1&from=m99999&src=missing-link", "Orphan press");
  assert.equal(self.status, 200);
  assert.deepEqual((await links(self.body.id)).backlinks, []);
  const same = await page(`/create?project=facilitator&once=1&from=${self.body.id}&src=missing-link`, "Orphan press");
  assert.equal(same.body.existing, true);
  assert.deepEqual((await links(self.body.id)).links, [], "the card pressed on the title of itself links to nothing");
  const none = await page("/create?project=facilitator&once=1&src=missing-link", "No source press");
  assert.equal(none.status, 200);
});

test("the create without once=1 is as it was: it makes another card with a title a card has", async () => {
  await card("Same again");
  await card("Same again");
  assert.equal((await titled("Same again")).length, 2);
  const blank = await page("/create?project=facilitator");
  assert.equal(blank.status, 200);
  assert.ok(!blank.body.existing);
});
