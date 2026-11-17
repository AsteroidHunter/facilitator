// Cards named in messages, over real HTTP on a copied board: a message or a reply
// that holds [[the exact title of a card]] has the card's id looked up when it
// reaches the board and kept with it as refs, and the card it was written on is
// linked to the card named, once however often it is written. A title inside
// code and one behind a backslash name nothing, and a title no card has yet is a
// waiting one (card-link-waiting.test.cts). A card renamed afterwards, or its
// title given to another card, changes nothing about the words already written.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

interface RefsCard {
  id: string;
  pendingTexts?: string[];
  pendingRefs?: (Record<string, string> | null)[];
  replyRefs?: Record<string, string>;
  answered?: { text: string; refs?: Record<string, string> }[] | null;
}
interface RefsLink { id: string; title: string; agent: string; }
interface RefsLinks { links: RefsLink[]; backlinks: RefsLink[]; }
interface RefsRow { kind: string; box: string; refs?: Record<string, string>; reply_refs?: Record<string, string>; to?: string; agent?: string; }

let board: BoardFixture;
before(async () => { board = await startBoard(); });
after(async () => { if (board) await board.stop(); });

async function post(route: string, body = "") {
  const r = await board.call("POST", route, body);
  assert.equal(r.status, 200, `${route}: ${r.text}`);
  return JSON.parse(r.text);
}
async function get<T = any>(route: string): Promise<T> {
  const r = await board.call("GET", route);
  assert.equal(r.status, 200, `${route}: ${r.text}`);
  return JSON.parse(r.text);
}
const make: (title: string) => Promise<string> = async title => (await post("/create?project=facilitator", title)).id;
const links: (id: string) => Promise<RefsLinks> = id => get(`/links?box=${id}`);
const cardOf: (id: string) => Promise<RefsCard> = async id =>
  (await get<{ boxes: RefsCard[] }>("/state")).boxes.find(b => b.id === id)!;
const rows = async (): Promise<RefsRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line));
const linkedTo = async (id: string) => (await links(id)).links.map(l => l.id);

test("a message that names a card by its exact title keeps the card's id and links to it", async () => {
  const target = await make("The graph work");
  const source = await make("Where it is written");
  await post(`/send?box=${source}`, "Carry on with [[The graph work]] today");

  const card = await cardOf(source);
  assert.deepEqual(card.pendingTexts, ["Carry on with [[The graph work]] today"], "the words are kept as typed");
  assert.deepEqual(card.pendingRefs, [{ "The graph work": target }]);
  assert.deepEqual(await linkedTo(source), [target]);
  const back = (await links(target)).backlinks;
  assert.deepEqual(back.map(l => l.id), [source], "the named card lists the card that named it");
  assert.equal(back[0].agent, "", "the reader's own words carry no agent");
  const row = (await rows()).filter(r => r.kind === "user" && r.box === source).pop()!;
  assert.deepEqual(row.refs, { "The graph work": target }, "the transcript row carries the same refs");
  assert.ok((await rows()).some(r => r.kind === "link" && r.box === source && r.to === target));
});

test("a message that names nothing carries no refs and makes no link", async () => {
  const source = await make("Names nobody");
  await make("Real card");
  await post(`/send?box=${source}`, "plain words, [[ Real card]], [[…]], [[Real card ]] and `[[Real card]]`");
  const card = await cardOf(source);
  assert.ok(!("pendingRefs" in card), "a card with nothing named has no field");
  assert.deepEqual(await linkedTo(source), []);
  assert.ok(!(await rows()).filter(r => r.kind === "user" && r.box === source)[0].refs);
});

test("only a title written out names a card: not in code, not behind a backslash", async () => {
  const target = await make("Named in code");
  const source = await make("Writes about code");
  await post(`/send?box=${source}`, [
    "a code span `[[Named in code]]` and \\[[Named in code]] and",
    "```", "[[Named in code]]", "```",
    "~~~js", "[[Named in code]]", "~~~",
    "", "    [[Named in code]]", "",
    "> ```", "> [[Named in code]]", "> ```",
  ].join("\n"));
  assert.deepEqual(await linkedTo(source), [], "nothing written in code names a card");
  await post(`/send?box=${source}`, "after the code, `x` then [[Named in code]]");
  assert.deepEqual(await linkedTo(source), [target]);
  assert.deepEqual((await cardOf(source)).pendingRefs, [null, { "Named in code": target }]);
});

test("a card is linked once however often it is named, and never to itself", async () => {
  const target = await make("Named twice");
  const source = await make("Named by this card");
  await post(`/send?box=${source}`, "[[Named twice]] and again [[Named twice]], and [[Named by this card]]");
  await post(`/send?box=${source}`, "once more [[Named twice]]");
  assert.deepEqual(await linkedTo(source), [target]);
  const card = await cardOf(source);
  assert.deepEqual(card.pendingRefs![0], { "Named twice": target, "Named by this card": source },
    "its own title still opens it, but is no link");
  assert.equal((await rows()).filter(r => r.kind === "link" && r.box === source).length, 1);
});

test("every title in a message or a reply is looked up and linked, however many there are", async () => {
  const names = Array.from({ length: 45 }, (_, i) => `Uncapped title ${i}`);
  const ids: string[] = [];
  for (const name of names) ids.push(await make(name));
  const source = await make("Names many");
  const words = names.map(name => `[[${name}]]`).join(" ");
  await post(`/send?box=${source}`, words);
  const refs = (await cardOf(source)).pendingRefs![0]!;
  assert.deepEqual(Object.keys(refs), names, "every title written is looked up, in the order written");
  assert.deepEqual((await linkedTo(source)).sort(), ids.slice().sort());
  const answerer = await make("Answers many");
  await post(`/send?box=${answerer}`, "a question");
  await post(`/reply?box=${answerer}&agent=opus`, words);
  assert.deepEqual((await cardOf(answerer)).replyRefs, Object.fromEntries(names.map((name, i) => [name, ids[i]])));
});

test("only a wall of more than five hundred titles is cut short", async () => {
  const names = Array.from({ length: 505 }, (_, i) => `Wall title ${i * 7919}`);
  const source = await make("Pastes a wall");
  await post(`/send?box=${source}`, names.map(name => `[[${name}]]`).join(" "));
  assert.equal(Object.keys((await cardOf(source)).pendingRefs![0]!).length, 500);
});

test("a reply names cards the same way, with the agent that wrote it", async () => {
  const target = await make("Reply target");
  const source = await make("Reply source");
  await post(`/send?box=${source}`, "a question");
  await post(`/reply?box=${source}&agent=opus`, "See [[Reply target]] for the rest");
  const card = await cardOf(source);
  assert.deepEqual(card.replyRefs, { "Reply target": target });
  const back = (await links(target)).backlinks;
  assert.deepEqual(back.map(l => [l.id, l.agent]), [[source, "opus"]]);
  const row = (await rows()).filter(r => r.kind === "agent" && r.box === source).pop()!;
  assert.deepEqual(row.reply_refs, { "Reply target": target });
  const thread = (await get<{ messages: { kind: string; refs?: Record<string, string> }[] }>(`/thread?box=${source}`)).messages;
  assert.deepEqual(thread.filter(m => m.kind === "agent").map(m => m.refs), [{ "Reply target": target }]);

  await post(`/send?box=${source}`, "another question");
  await post(`/reply?box=${source}`, "no names here");
  assert.ok(!("replyRefs" in await cardOf(source)), "a later reply that names none leaves none");
  const history = await get<{ replyMeta: { refs?: Record<string, string> }[] }>(`/history?box=${source}`);
  assert.deepEqual(history.replyMeta.map(m => m.refs), [{ "Reply target": target }],
    "the older page still has what it named");
});

test("a message an agent sends for the reader links with that agent's name", async () => {
  const target = await make("Sent for the reader");
  const source = await make("Agent sends here");
  await post(`/send?box=${source}&by=agent&agent=codex`, "[[Sent for the reader]]");
  const back = (await links(target)).backlinks;
  assert.deepEqual(back.map(l => [l.id, l.agent]), [[source, "codex"]]);
});

test("a card renamed afterwards, or its title taken by another card, still opens as it did", async () => {
  const old = await make("Name before");
  const source = await make("Rename watcher");
  await post(`/send?box=${source}`, "look at [[Name before]]");
  await post(`/reply?box=${source}`, "I did: [[Name before]]");
  await post(`/title?box=${old}`, "Name after");
  const taker = await make("Name before");

  const card = await cardOf(source);
  assert.deepEqual(card.pendingRefs, [{ "Name before": old }], "the message keeps the id it was sent with");
  assert.deepEqual(card.replyRefs, { "Name before": old }, "so does the reply");
  assert.deepEqual((await links(old)).backlinks.map(l => l.id), [source], "the link follows the card, not its title");

  await post(`/send?box=${source}`, "now [[Name before]] and [[Name after]]");
  assert.deepEqual((await cardOf(source)).pendingRefs, [{ "Name before": old }, { "Name before": taker, "Name after": old }],
    "a message written later names whatever holds the title now");
  assert.deepEqual((await linkedTo(source)).sort(), [old, taker].sort());
});

test("a card in another lane is named too, and the phone's reading carries the refs", async () => {
  const lane = "1.1";
  const source = await make("Names across lanes");
  await post(`/send?box=${source}`, "see [[Fixture lane]]");
  assert.deepEqual(await linkedTo(source), [lane]);
  const phone = await get<{ boxes: RefsCard[] }>("/m/state");
  assert.deepEqual(phone.boxes.find(b => b.id === source)!.pendingRefs, [{ "Fixture lane": lane }]);
});

test("the refs outlast a restart, and the batch a reply answers carries them", async () => {
  // a board of its own, so the first card waiting is the one this test sends to
  const lone = await startBoard();
  try {
    const call = async (method: string, route: string, body?: string, headers?: Record<string, string>) => {
      const r = await lone.call(method, route, body, headers);
      assert.equal(r.status, 200, `${route}: ${r.text}`);
      return JSON.parse(r.text);
    };
    const target = (await call("POST", "/create?project=facilitator", "Kept over a restart")).id;
    const source = (await call("POST", "/create?project=facilitator", "Restart watcher")).id;
    await call("POST", `/send?box=${source}`, "remember [[Kept over a restart]]");
    await lone.restart();
    const cardNow = async () => (await call("GET", "/state")).boxes.find((b: RefsCard) => b.id === source) as RefsCard;
    assert.deepEqual((await cardNow()).pendingRefs, [{ "Kept over a restart": target }]);
    const claimed = await call("GET", "/wait?project=facilitator&agent=opus", undefined, lone.keyed());
    assert.equal(claimed.box, source);
    await call("POST", `/reply?box=${source}`, "done");
    assert.deepEqual((await cardNow()).answered!.map(m => m.refs), [{ "Kept over a restart": target }],
      "the messages a reply answered still name the card");
  } finally {
    await lone.stop();
  }
});
