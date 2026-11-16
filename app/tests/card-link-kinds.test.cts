// Trajectory links, over real HTTP on a copied board: a title written directly after
// continues::, split from:: or merged into:: is named like any [[title]] and its link also
// keeps a kind, "continues", "split" or "merge". The link runs from the card the words are on
// to the card named, so the later card names the earlier one. A plain [[title]] link has no
// kind field at all, a link a card already has is given the kind and never changes it, and a
// title no card has yet keeps its kind for the link made once a card has the title.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { after, before, test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

type Refs = Record<string, string>;
interface KindCard { id: string; pendingTexts?: string[]; pendingRefs?: (Refs | null)[]; replyRefs?: Refs; }
interface KindLink { id: string; title: string; agent: string; ts: number; kind?: string; }
interface KindAll { links: { from: string; to: string; ts: number; agent: string; kind?: string }[]; }
interface KindRow { kind: string; box: string; to?: string; agent?: string; link_kind?: string; }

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
const outOf: (id: string) => Promise<KindLink[]> = async id => (await get<{ links: KindLink[] }>(`/links?box=${id}`)).links;
const into: (id: string) => Promise<KindLink[]> = async id => (await get<{ backlinks: KindLink[] }>(`/links?box=${id}`)).backlinks;
const kindsOf = async (id: string) => (await outOf(id)).map(l => [l.id, l.kind]);
const cardOf: (id: string) => Promise<KindCard> = async id =>
  (await get<{ boxes: KindCard[] }>("/state")).boxes.find(b => b.id === id)!;
const rows = async (): Promise<KindRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line));
const sayAsAgent = (id: string, text: string) => post(`/send?box=${id}&by=agent&agent=codex`, text);

test("continues:: links the writing card to the card it continues, and keeps the words as typed", async () => {
  const earlier = await make("Continues: the first phase");
  const later = await make("Continues: the second phase");
  await sayAsAgent(later, "continues:: [[Continues: the first phase]]");

  assert.deepEqual(await kindsOf(later), [[earlier, "continues"]], "the link runs from the later card to the earlier one");
  assert.deepEqual(await outOf(earlier), [], "the earlier card links to nothing");
  const back = await into(earlier);
  assert.deepEqual(back.map(l => [l.id, l.kind, l.agent]), [[later, "continues", "codex"]],
    "the earlier card reads the later one as a link in, with the kind");
  const card = await cardOf(later);
  assert.deepEqual(card.pendingTexts, ["continues:: [[Continues: the first phase]]"], "the words are kept as typed");
  assert.deepEqual(card.pendingRefs, [{ "Continues: the first phase": earlier }], "refs are the title and the card, as for any title");
  const all = (await get<KindAll>("/links/all")).links.filter(l => l.from === later);
  assert.deepEqual(all.map(l => [l.to, l.kind]), [[earlier, "continues"]], "/links/all carries the kind");
  const row = (await rows()).filter(r => r.kind === "link" && r.box === later).pop()!;
  assert.deepEqual([row.to, row.agent, row.link_kind], [earlier, "codex", "continues"], "the link's row names the kind");
});

test("split from:: and merged into:: keep their kinds, split and merge, from the card they are written on", async () => {
  const whole = await make("Forms: the whole");
  const part = await make("Forms: one part");
  const folded = await make("Forms: folded away");
  const target = await make("Forms: where it went");
  await sayAsAgent(part, "split from:: [[Forms: the whole]]");
  await sayAsAgent(folded, "merged into:: [[Forms: where it went]]");

  assert.deepEqual(await kindsOf(part), [[whole, "split"]]);
  assert.deepEqual(await kindsOf(folded), [[target, "merge"]]);
  assert.deepEqual(await outOf(whole), []);
  assert.deepEqual(await outOf(target), []);
  assert.deepEqual((await into(target)).map(l => [l.id, l.kind]), [[folded, "merge"]]);
  const all = (await get<KindAll>("/links/all")).links;
  assert.deepEqual(all.filter(l => l.from === part).map(l => l.kind), ["split"]);
  assert.deepEqual(all.filter(l => l.from === folded).map(l => l.kind), ["merge"]);
});

test("the reader's own words and an agent's reply make the same links", async () => {
  const earlier = await make("Writers: earlier");
  const mine = await make("Writers: typed by the reader");
  const reply = await make("Writers: answered by an agent");
  await post(`/send?box=${mine}`, "continues:: [[Writers: earlier]]");
  assert.deepEqual(await kindsOf(mine), [[earlier, "continues"]]);
  assert.deepEqual((await into(earlier)).filter(l => l.id === mine).map(l => l.agent), [""], "no agent on the reader's own words");

  await post(`/send?box=${reply}`, "a question");
  await post(`/reply?box=${reply}&agent=opus`, "Split off the work.\n\nsplit from:: [[Writers: earlier]]\n\nMore words.");
  assert.deepEqual(await kindsOf(reply), [[earlier, "split"]]);
  assert.deepEqual((await cardOf(reply)).replyRefs, { "Writers: earlier": earlier });
  assert.deepEqual((await into(earlier)).filter(l => l.id === reply).map(l => l.agent), ["opus"]);
});

test("a plain [[title]] link has no kind, in either reading, and a title in a form does not make its neighbours kinds", async () => {
  const a = await make("Plain: a");
  const b = await make("Plain: b");
  const c = await make("Plain: c");
  const d = await make("Plain: d");
  await sayAsAgent(a, "see [[Plain: b]]");
  await post(`/link?from=${a}&to=${c}&agent=codex`);
  assert.deepEqual(await kindsOf(a), [[b, undefined], [c, undefined]]);
  for (const link of await outOf(a)) assert.ok(!("kind" in link), "no kind field on a plain link");
  for (const link of (await get<KindAll>("/links/all")).links.filter(l => l.from === a)) assert.ok(!("kind" in link));
  assert.ok(!(await rows()).some(r => r.kind === "link" && r.box === a && "link_kind" in r), "a plain link's row names no kind");

  await sayAsAgent(d, "[[Plain: a]] first, then continues:: [[Plain: b]], then [[Plain: c]]");
  assert.deepEqual(await kindsOf(d), [[a, undefined], [b, "continues"], [c, undefined]], "only the title after the colons takes it");
});

test("only the written forms give a kind: the word and two colons, directly before a title, outside code", async () => {
  const target = await make("Shapes: target");
  let made = 0;
  const kindFor = async (words: string) => {
    const id = await make("Shapes: writer " + ++made);
    await sayAsAgent(id, words);
    return kindsOf(id);
  };
  const written: [string, string][] = [
    ["Continues::[[Shapes: target]]", "continues"],
    ["SPLIT   FROM::\t[[Shapes: target]]", "split"],
    ["- **merged into:: [[Shapes: target]]**", "merge"],
    ["> continues:: [[Shapes: target]]", "continues"],
    ["This card continues:: [[Shapes: target]] today", "continues"],
  ];
  for (const [words, kind] of written) assert.deepEqual(await kindFor(words), [[target, kind]], words);
  const plain = ["continues: [[Shapes: target]]", "continues [[Shapes: target]]", "discontinues:: [[Shapes: target]]",
    "continues:: and [[Shapes: target]]", "split:: [[Shapes: target]]", "merge:: [[Shapes: target]]",
    "split-from:: [[Shapes: target]]", "continues:: *[[Shapes: target]]*", "continues::\n[[Shapes: target]]"];
  for (const words of plain) assert.deepEqual(await kindFor(words), [[target, undefined]], `${words}: a link, and no kind`);
});

test("a form inside code or behind a backslash names nothing and links to nothing", async () => {
  const target = await make("Code: target");
  const writer = await make("Code: writer");
  await sayAsAgent(writer, "`continues:: [[Code: target]]` and continues:: \\[[Code: target]]\n\n```\nsplit from:: [[Code: target]]\n```\n\n    merged into:: [[Code: target]]");
  assert.deepEqual(await outOf(writer), []);
  assert.ok(!("pendingRefs" in await cardOf(writer)), "no title is read, so no refs");
  assert.deepEqual(await into(target), []);
});

test("a kind is written for a pair already linked: the one link keeps its time and agent and gains the kind", async () => {
  const earlier = await make("Upgrade: earlier");
  const later = await make("Upgrade: later");
  await sayAsAgent(later, "see [[Upgrade: earlier]]");
  const [plain] = await outOf(later);
  assert.equal(plain.kind, undefined);

  await post(`/send?box=${later}&by=agent&agent=opus`, "continues:: [[Upgrade: earlier]]");
  const links = await outOf(later);
  assert.equal(links.length, 1, "one link for the pair");
  assert.deepEqual([links[0].id, links[0].kind, links[0].ts, links[0].agent], [earlier, "continues", plain.ts, "codex"],
    "the kind is added; the time and the agent are the link's own");
  assert.deepEqual((await get<KindAll>("/links/all")).links.filter(l => l.from === later).map(l => l.kind), ["continues"]);
  const set = (await rows()).filter(r => r.kind === "link" && r.box === later && r.link_kind);
  assert.deepEqual(set.map(r => [r.to, r.link_kind, r.agent]), [[earlier, "continues", "opus"]], "the kind being set is a row of its own");

  await sayAsAgent(later, "split from:: [[Upgrade: earlier]]");
  assert.deepEqual(await kindsOf(later), [[earlier, "continues"]], "a link that has a kind keeps it");
  await sayAsAgent(later, "[[Upgrade: earlier]] again");
  assert.deepEqual(await kindsOf(later), [[earlier, "continues"]], "and a plain mention does not take it away");
  assert.equal((await rows()).filter(r => r.kind === "link" && r.box === later && r.link_kind).length, 1);
});

test("a title written after two forms in one message takes the kind of the first", async () => {
  const target = await make("Twice: target");
  const writer = await make("Twice: writer");
  await sayAsAgent(writer, "merged into:: [[Twice: target]]\ncontinues:: [[Twice: target]]");
  assert.deepEqual(await kindsOf(writer), [[target, "merge"]]);
});

test("a form over a title no card has yet keeps its kind for the link made when a card has it", async () => {
  const writer = await make("Waiting: writer");
  const plainWriter = await make("Waiting: plain writer");
  const upgraded = await make("Waiting: upgraded writer");
  await sayAsAgent(writer, "split from:: [[Waiting: not made yet]]");
  await sayAsAgent(plainWriter, "[[Waiting: not made yet]]");
  await sayAsAgent(upgraded, "[[Waiting: not made yet]]");
  await sayAsAgent(upgraded, "merged into:: [[Waiting: not made yet]]");
  assert.deepEqual((await cardOf(writer)).pendingRefs, [{ "Waiting: not made yet": "" }], "the title waits, as any does");
  assert.deepEqual(await outOf(writer), []);

  const made = await make("Waiting: not made yet");
  assert.deepEqual(await kindsOf(writer), [[made, "split"]], "the link now exists, with the kind");
  assert.deepEqual(await kindsOf(plainWriter), [[made, undefined]], "a plain waiting title makes a plain link");
  assert.deepEqual(await kindsOf(upgraded), [[made, "merge"]], "a kind written after a plain mention is kept for the pair");
  assert.deepEqual((await cardOf(writer)).pendingRefs, [{ "Waiting: not made yet": made }]);
  assert.deepEqual((await into(made)).map(l => [l.id, l.kind, l.agent]).sort(),
    [[writer, "split", "codex"], [plainWriter, undefined, "codex"], [upgraded, "merge", "codex"]].sort());
});

test("a waiting kind is kept when the card comes by being renamed, and with a card from the Bin", async () => {
  const writer = await make("Later: writer");
  const binned = await make("Later: back from the Bin");
  await post(`/bin?box=${binned}`);
  await sayAsAgent(writer, "continues:: [[Later: renamed into place]] and merged into:: [[Later: back from the Bin]]");
  assert.deepEqual(await outOf(writer), []);
  const renamed = await make("Later: placeholder");
  await post(`/title?box=${renamed}`, "Later: renamed into place");
  assert.deepEqual(await kindsOf(writer), [[renamed, "continues"]]);
  await post(`/bin/restore?box=${binned}`);
  assert.deepEqual((await kindsOf(writer)).sort(), [[renamed, "continues"], [binned, "merge"]].sort());
});

test("a card that names itself after a form is linked to nothing", async () => {
  const own = await make("Own: its own title");
  await sayAsAgent(own, "continues:: [[Own: its own title]]");
  assert.deepEqual(await outOf(own), []);
});

test("kinds outlast a restart, a stored kind that is not one of the three reads as none, and an older board's links read as they did", async () => {
  const lone = await startBoard();
  try {
    const call = async (method: string, route: string, body?: string) => {
      const r = await lone.call(method, route, body);
      assert.equal(r.status, 200, `${route}: ${r.text}`);
      return JSON.parse(r.text);
    };
    const id = async (title: string) => (await call("POST", "/create?project=facilitator", title)).id as string;
    const [one, two, three, four] = [await id("Restart: one"), await id("Restart: two"), await id("Restart: three"), await id("Restart: four")];
    await call("POST", `/send?box=${two}&by=agent&agent=codex`, "continues:: [[Restart: one]]");
    await call("POST", `/send?box=${three}&by=agent&agent=codex`, "split from:: [[Restart: one]]");
    await call("POST", `/send?box=${four}&by=agent&agent=codex`, "waits, continues:: [[Restart: not yet]]");
    await call("POST", `/link?from=${one}&to=${four}&agent=codex`);
    const links = async (box: string) => (await call("GET", `/links?box=${box}`)).links.map((l: KindLink) => [l.id, l.kind]);

    await lone.restart(async () => {
      const file = path.join(lone.data, "state.json");
      const state = JSON.parse(await readFile(file, "utf8"));
      const boxes: { id: string; links?: { to: string; kind?: unknown }[] }[] = state.boxes;
      boxes.find(b => b.id === three)!.links![0].kind = "bogus";
      boxes.find(b => b.id === one)!.links![0].kind = { not: "a word" };
      await writeFile(file, JSON.stringify(state));
    });
    assert.deepEqual(await links(two), [[one, "continues"]], "a kind is saved with the link");
    assert.deepEqual(await links(three), [[one, undefined]], "a stored kind that is none of the three reads as a plain link");
    assert.deepEqual(await links(one), [[four, undefined]], "so does one that is not a word");
    const made = await id("Restart: not yet");
    assert.deepEqual(await links(four), [[made, "continues"]], "a waiting kind outlasts the restart");
    const all = (await call("GET", "/links/all")).links as { from: string; kind?: string }[];
    assert.deepEqual(all.filter(l => l.from === three).map(l => "kind" in l), [false]);
  } finally {
    await lone.stop();
  }
});
