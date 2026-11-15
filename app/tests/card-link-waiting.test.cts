// Waiting links, over real HTTP on a copied board: a message or a reply that holds
// [[a title no card has yet]] keeps it as a waiting title (its id in refs is ""), links
// to nothing, and is read as a real link, with the link recorded from every card that
// wrote it, once a card comes to hold the title: created with it, named or renamed to it,
// or restored from the Bin. A title whose card goes away waits again; the links already
// made are the link store's own and follow the card.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

type Refs = Record<string, string>;
interface WaitCard {
  id: string;
  title?: string;
  pendingRefs?: (Refs | null)[];
  replyRefs?: Refs;
  answered?: { text: string; refs?: Refs }[] | null;
}
interface WaitLink { id: string; title: string; agent: string; }
interface WaitRow { kind: string; box: string; refs?: Refs; reply_refs?: Refs; to?: string; agent?: string; }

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
const cardOf: (id: string) => Promise<WaitCard> = async id =>
  (await get<{ boxes: WaitCard[] }>("/state")).boxes.find(b => b.id === id)!;
const linkedTo = async (id: string) => (await get<{ links: WaitLink[] }>(`/links?box=${id}`)).links.map(l => l.id);
const backlinks = async (id: string) => (await get<{ backlinks: WaitLink[] }>(`/links?box=${id}`)).backlinks;
const rows = async (): Promise<WaitRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line));
const refsOfFirst = async (id: string) => (await cardOf(id)).pendingRefs![0];

test("a title no card has yet is kept as a waiting one, and links to nothing", async () => {
  const source = await make("Writes ahead");
  await post(`/send?box=${source}`, "Later I will write [[A card not made yet]] and [[Another one]]");
  const card = await cardOf(source);
  assert.deepEqual(card.pendingRefs, [{ "A card not made yet": "", "Another one": "" }]);
  assert.deepEqual(await linkedTo(source), []);
  const row = (await rows()).filter(r => r.kind === "user" && r.box === source).pop()!;
  assert.deepEqual(row.refs, { "A card not made yet": "", "Another one": "" }, "the transcript row keeps them too");
  assert.ok(!(await rows()).some(r => r.kind === "link" && r.box === source));
  const phone = await get<{ boxes: WaitCard[] }>("/m/state");
  assert.deepEqual(phone.boxes.find(b => b.id === source)!.pendingRefs, [{ "A card not made yet": "", "Another one": "" }]);
});

test("a card created with the title makes it a link, and the writing card is linked to it", async () => {
  const source = await make("Waits for a card");
  const other = await make("Also waits for a card");
  await post(`/send?box=${source}`, "[[Created later]] is next");
  await post(`/send?box=${other}&by=agent&agent=codex`, "see [[Created later]]");
  assert.deepEqual(await refsOfFirst(source), { "Created later": "" });

  const made = await make("Created later");
  assert.deepEqual(await refsOfFirst(source), { "Created later": made }, "the message now names the card");
  assert.deepEqual(await refsOfFirst(other), { "Created later": made });
  assert.deepEqual(await linkedTo(source), [made]);
  assert.deepEqual((await backlinks(made)).map(l => [l.id, l.agent]).sort(), [[source, ""], [other, "codex"]].sort(),
    "every writing card is linked in, with the agent that wrote it");
  assert.ok((await rows()).some(r => r.kind === "link" && r.box === source && r.to === made));

  const thread = (await get<{ messages: { kind: string; refs?: Refs }[] }>(`/thread?box=${source}`)).messages;
  assert.deepEqual(thread.filter(m => m.kind === "user").map(m => m.refs), [{ "Created later": made }],
    "the conversation reads the title as the card it names now");
  const row = (await rows()).filter(r => r.kind === "user" && r.box === source).pop()!;
  assert.deepEqual(row.refs, { "Created later": "" }, "while the row written is left as it was");

  await make("Created later");
  assert.deepEqual(await linkedTo(source), [made], "a second card with the same title is no new link");
  assert.deepEqual(await refsOfFirst(source), { "Created later": made }, "and the message still names the first");
  await post(`/title?box=${made}`, "Created later, renamed");
  assert.deepEqual(await linkedTo(source), [made], "the link follows the card and not its title");
});

test("a card named or renamed to the title connects it the same way", async () => {
  const source = await make("Waits for a name");
  await post(`/send?box=${source}`, "[[Named in the end]] and [[Renamed into place]]");
  const unnamed = await make("");
  await post(`/title?box=${unnamed}`, "Named in the end");
  assert.deepEqual(await refsOfFirst(source), { "Named in the end": unnamed, "Renamed into place": "" });
  assert.deepEqual(await linkedTo(source), [unnamed]);

  const placeholder = await make("Placeholder name");
  await post(`/title?box=${placeholder}`, "Renamed into place");
  assert.deepEqual(await refsOfFirst(source), { "Named in the end": unnamed, "Renamed into place": placeholder });
  assert.deepEqual((await linkedTo(source)).sort(), [unnamed, placeholder].sort());
  assert.deepEqual((await backlinks(placeholder)).map(l => l.id), [source]);
});

test("a card given its title by its first message connects it", async () => {
  const source = await make("Waits for a first message");
  await post(`/send?box=${source}`, "[[Named by its first words]]");
  const fresh = await make("…");
  await post(`/send?box=${fresh}`, "Named by its first words");
  assert.equal((await cardOf(fresh)).title, "Named by its first words");
  assert.deepEqual(await refsOfFirst(source), { "Named by its first words": fresh });
  assert.deepEqual(await linkedTo(source), [fresh]);
});

test("a title waits again when no card holds it, and a card that leaves it keeps its links", async () => {
  const source = await make("Watches a title");
  const holder = await make("Held for now");
  await post(`/send?box=${source}`, "[[Held for now]] is there");
  assert.deepEqual(await refsOfFirst(source), { "Held for now": holder }, "a card that has the title is a link at once");
  assert.deepEqual(await linkedTo(source), [holder]);
  await post(`/title?box=${holder}`, "Held no more");
  assert.deepEqual(await refsOfFirst(source), { "Held for now": holder }, "the message keeps the id it was sent with");

  await post(`/send?box=${source}`, "and [[Held again]]");
  assert.deepEqual((await cardOf(source)).pendingRefs![1], { "Held again": "" });
  await post(`/title?box=${holder}`, "Held again");
  assert.deepEqual((await cardOf(source)).pendingRefs![1], { "Held again": holder });
  await post(`/title?box=${holder}`, "Held no more");
  assert.deepEqual((await cardOf(source)).pendingRefs![1], { "Held again": "" }, "it waits again once no card holds the title");
  assert.deepEqual(await linkedTo(source), [holder], "one link to the card, kept");
});

test("only a title that a card could hold waits", async () => {
  const source = await make("Odd titles");
  await make("Lower Case Card");
  await post(`/send?box=${source}`, "[[ -f file ]] and [[ padded]] and [[…]] and [[   ]] and [[lower case card]] and [[Lower Case Card]] and `[[In code]]` and \\[[Escaped]]");
  const refs = (await refsOfFirst(source))!;
  assert.deepEqual(Object.keys(refs).sort(), ["Lower Case Card", "lower case card"].sort(),
    "a title with a space at either end, a blank one, … and anything in code or behind a backslash wait for nothing");
  assert.equal(refs["lower case card"], "", "only the exact title names a card");
  assert.ok(refs["Lower Case Card"]);
});

test("a reply waits the same way, and its history page and conversation row read the card once it exists", async () => {
  const source = await make("Replied to");
  await post(`/send?box=${source}`, "a question");
  await post(`/reply?box=${source}&agent=opus`, "Read [[Reply target to come]] next");
  assert.deepEqual((await cardOf(source)).replyRefs, { "Reply target to come": "" });
  await post(`/send?box=${source}`, "another question");
  await post(`/reply?box=${source}`, "plain");
  assert.ok(!("replyRefs" in await cardOf(source)));

  const history = async () => (await get<{ replyMeta: { refs?: Refs }[] }>(`/history?box=${source}`)).replyMeta.map(m => m.refs);
  assert.deepEqual(await history(), [{ "Reply target to come": "" }]);
  const target = await make("Reply target to come");
  assert.deepEqual(await history(), [{ "Reply target to come": target }]);
  const thread = (await get<{ messages: { kind: string; refs?: Refs }[] }>(`/thread?box=${source}`)).messages;
  assert.deepEqual(thread.filter(m => m.kind === "agent").map(m => m.refs), [{ "Reply target to come": target }, undefined]);
  assert.deepEqual((await backlinks(target)).map(l => [l.id, l.agent]), [[source, "opus"]],
    "the card the reply was on is linked in, with the agent that wrote it");
});

test("a card in the Bin names nothing, and is a link again once restored", async () => {
  const binned = await make("Binned and back");
  await post(`/bin?box=${binned}`);
  const source = await make("Writes to the Bin");
  await post(`/send?box=${source}`, "[[Binned and back]]");
  assert.deepEqual(await refsOfFirst(source), { "Binned and back": "" });
  assert.deepEqual(await linkedTo(source), []);
  await post(`/bin/restore?box=${binned}`);
  assert.deepEqual(await refsOfFirst(source), { "Binned and back": binned });
  assert.deepEqual(await linkedTo(source), [binned]);
});

test("a card that writes its own title later is not linked to itself", async () => {
  const source = await make("Soon to be called this");
  await post(`/send?box=${source}`, "[[Own title to be]]");
  await post(`/title?box=${source}`, "Own title to be");
  assert.deepEqual(await linkedTo(source), []);
});

test("a waiting title and the link it becomes outlast a restart", async () => {
  const lone = await startBoard();
  try {
    const call = async (method: string, route: string, body?: string, headers?: Record<string, string>) => {
      const r = await lone.call(method, route, body, headers);
      assert.equal(r.status, 200, `${route}: ${r.text}`);
      return JSON.parse(r.text);
    };
    const cardNow = async (id: string) => (await call("GET", "/state")).boxes.find((b: WaitCard) => b.id === id) as WaitCard;
    const source = (await call("POST", "/create?project=facilitator", "Restart waiter")).id;
    await call("POST", `/send?box=${source}`, "waiting for [[Made after a restart]]");
    await lone.restart();
    assert.deepEqual((await cardNow(source)).pendingRefs, [{ "Made after a restart": "" }]);
    const made = (await call("POST", "/create?project=facilitator", "Made after a restart")).id;
    assert.deepEqual((await cardNow(source)).pendingRefs, [{ "Made after a restart": made }]);
    assert.deepEqual((await call("GET", `/links?box=${source}`)).links.map((l: WaitLink) => l.id), [made]);

    const claimed = await call("GET", "/wait?project=facilitator&agent=opus", undefined, lone.keyed());
    assert.equal(claimed.box, source);
    await call("POST", `/reply?box=${source}`, "done");
    assert.deepEqual((await cardNow(source)).answered!.map(m => m.refs), [{ "Made after a restart": made }],
      "the messages a reply answered read the card too");
    await lone.restart();
    assert.deepEqual((await call("GET", `/links?box=${source}`)).links.map((l: WaitLink) => l.id), [made]);
  } finally {
    await lone.stop();
  }
});
