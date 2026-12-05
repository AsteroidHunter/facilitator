// Question cards, over real HTTP on a copied board: an agent's reply on card Q whose words hold
// "asks for:: [[W]]" says Q asks the person about work on W. The link from Q to W is stamped
// asked, Q turns yellow and both readings carry asks: {to, ts} on Q. The question stays after the
// person writes on Q, until Q is marked Done. Only an agent's /reply asks; a title that names no other
// card of Q's project on the board is refused with a 409 and nothing is stored.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { after, before, test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

interface AsksCard { id: string; state?: string; reply?: string; replies?: number; asks?: { to: string; ts: number }; magic?: { rev: number }; }
interface AsksLink { id: string; title: string; kind?: string; }
interface AsksSavedLink { to: string; ts: number; agent: string; kind?: string; asked?: number; answered?: number; }
interface AsksSaved { boxes: { id: string; links?: AsksSavedLink[] }[]; done_asks_version?: number; }
interface AsksRow { kind: string; box: string; to?: string; agent?: string; }

const SEED = { title: "question cards", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
] };
const WIDGET_PAGE = "<!doctype html><p>a widget</p><script>facilitator.ready()</script>";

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
async function mustPage(route: string, body = "") {
  const r = await page("POST", route, body);
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`);
  return r.body;
}
async function mustAgent(route: string, body = "") {
  const r = await agent("POST", route, body);
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`);
  return r.body;
}
const make = async (title: string, project = "facilitator"): Promise<string> =>
  (await mustAgent(`/create?project=${project}`, title)).id;
const cardOf = async (id: string, route = "/state"): Promise<AsksCard | undefined> =>
  (await page("GET", route)).body.boxes.find((b: AsksCard) => b.id === id);
const linksOf = async (id: string): Promise<AsksLink[]> => (await page("GET", `/links?box=${id}`)).body.links;
const saved = async (): Promise<AsksSaved> => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const storedLinks = async (id: string) => (await saved()).boxes.find(b => b.id === id)!.links || [];
const rows = async (kind: string): Promise<AsksRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line)).filter((r: AsksRow) => r.kind === kind);
const asksOf = async (id: string) => (await cardOf(id))?.asks;
const ask = (q: string, w: string, extra = "") => agent("POST", `/reply?box=${q}&agent=opus`, `asks for:: [[${w}]]\nWhich sender address?${extra}`);
// a working card with a question card asking about it
async function pair(tag: string) {
  const w = await make(`Move invoices ${tag}`);
  await mustAgent(`/working?box=${w}&v=1`);
  const q = await make(`Which sender address ${tag}`);
  const reply = await ask(q, `Move invoices ${tag}`);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return { w, q, wTitle: `Move invoices ${tag}`, qTitle: `Which sender address ${tag}` };
}

test("an agent's reply with asks for:: turns the card yellow and both readings carry asks on it alone", async () => {
  const { w, q } = await pair("a");
  const desk = await cardOf(q);
  assert.equal(desk!.state, "yours", "the question card waits on the person");
  assert.equal((await cardOf(w))!.state, "working", "the working card stays green");
  assert.deepEqual(Object.keys(desk!.asks!).sort(), ["to", "ts"]);
  assert.equal(desk!.asks!.to, w);
  assert.ok(desk!.asks!.ts > 1e9, "the time it asked");
  assert.ok(!("asks" in (await cardOf(w))!), "nothing on the working card");
  const phone = await cardOf(q, "/m/state");
  assert.deepEqual(phone!.asks, desk!.asks, "the phone's reading carries the same");
  assert.ok(!("asks" in (await cardOf(w, "/m/state"))!));
  assert.deepEqual((await linksOf(q)).map(l => l.id), [w], "/links shows the link");
  const [stored] = await storedLinks(q);
  assert.equal(stored.asked, desk!.asks!.ts);
  assert.ok(!("answered" in stored));
  assert.equal((await rows("ask")).filter(r => r.box === q).length, 1, "one ask row in the transcript");
  assert.equal((await rows("ask")).find(r => r.box === q)!.to, w);
});

test("the person's message on the question card keeps it nested, typed, dictated or spoken", async () => {
  for (const via of ["", "&via=dictation", "&via=voice"]) {
    const { w, q } = await pair("b" + via.replace(/\W/g, ""));
    const before = await asksOf(q);
    assert.ok(before, "asked before");
    await mustPage(`/send?box=${q}${via}`, "Use billing@example.com");
    assert.deepEqual(await asksOf(q), before, `still asks after a message${via}`);
    assert.deepEqual((await cardOf(q, "/m/state"))!.asks, before, `the phone's reading too${via}`);
    const [stored] = await storedLinks(q);
    assert.equal(stored.to, w);
    assert.equal(stored.asked, before!.ts);
    assert.ok(!("answered" in stored), "nothing is stamped answered");
    assert.equal((await cardOf(q))!.state, "queued", "the card has its own colour: the reader's answer is sent");
  }
});

test("a message typed in a widget on the question card keeps it nested too", async () => {
  const { q } = await pair("c");
  assert.equal((await agent("POST", `/magic?box=${q}&kind=html&widget=issues`, WIDGET_PAGE)).status, 200);
  const rev = (await cardOf(q))!.magic!.rev;
  const before = await asksOf(q);
  const sent = await page("POST", `/magic/send?box=${q}&rev=${rev}&op=asksop0001`, JSON.stringify({ text: "the first one", about: "" }));
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.deepEqual(await asksOf(q), before);
});

test("marking the question card Done ends the join for good, and bringing it back to Doing does not restore it", async () => {
  const { w, q } = await pair("done");
  await mustPage(`/send?box=${q}`, "Use billing@example.com");
  assert.ok(await asksOf(q), "nested after the reader's answer");
  await mustPage(`/done?box=${q}`);
  assert.ok(!("asks" in (await cardOf(q))!), "no asks once it is done");
  assert.ok(!("asked" in ((await storedLinks(q))[0] || {})));
  assert.deepEqual((await linksOf(q)).map(l => l.id), [w], "the link itself stays");
  await mustAgent(`/doing?box=${q}`);
  assert.ok(!("asks" in (await cardOf(q))!), "back in Doing, it stands alone");
});

test("an agent's send on the question card, the person's on the working card and a progress reply on it leave the question as it was", async () => {
  const { w, q } = await pair("d");
  const open = await asksOf(q);
  assert.ok(open, "open before");
  assert.equal((await agent("POST", `/send?box=${q}`, "an agent's note for the card")).status, 200);
  assert.deepEqual(await asksOf(q), open, "an agent's send");
  await mustPage(`/send?box=${w}`, "carry on with the move");
  assert.deepEqual(await asksOf(q), open, "the person's message on the working card");
  assert.equal((await agent("POST", `/reply?box=${w}&agent=opus`, "Half way through the move.")).status, 200);
  assert.deepEqual(await asksOf(q), open, "a progress reply on the working card");
  assert.equal((await cardOf(w))!.state, "working", "the progress reply stays green");
});

test("the line again on a later reply asks again, with the new time", async () => {
  const { w, q, wTitle } = await pair("e");
  const first = (await asksOf(q))!;
  await mustPage(`/send?box=${q}`, "billing@example.com");
  assert.deepEqual(await asksOf(q), first, "the reader's answer leaves it as it was");
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await ask(q, wTitle, "\nAnd the reply-to?")).status, 200);
  const again = (await asksOf(q))!;
  assert.equal(again.to, w);
  assert.ok(again.ts > first.ts, "a new time");
  const [stored] = await storedLinks(q);
  assert.equal(stored.asked, again.ts);
  assert.equal((await rows("ask")).filter(r => r.box === q).length, 2);
});

test("a title that names no other card of the project on the board is refused, with nothing stored", async () => {
  const other = await make("Pasture gate repair", "pastureland");
  const binned = await make("Binned work for the question");
  await mustPage(`/bin?box=${binned}`);
  const refusals: [string, string][] = [
    ["a title no card has", "Quarterly zebra migration"],
    ["a card of another project", "Pasture gate repair"],
    ["the card itself", "Refusal: the card itself"],
    ["a card only in the Bin", "Binned work for the question"],
  ];
  assert.ok(other);
  for (const [what, title] of refusals) {
    const q = await make(what === "the card itself" ? title : `Refusal: ${what}`);
    const before = await cardOf(q);
    const rowsBefore = (await rows("agent")).length;
    const r = await agent("POST", `/reply?box=${q}&agent=opus`, `asks for:: [[${title}]]\nWhich one?`);
    assert.equal(r.status, 409, `${what}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.error, /names no other card of this project on the board/, what);
    const after = await cardOf(q);
    assert.equal(after!.replies, before!.replies, `${what}: no reply stored`);
    assert.equal(after!.reply, before!.reply);
    assert.deepEqual(await linksOf(q), [], `${what}: no link`);
    assert.ok(!("asks" in after!));
    assert.equal((await rows("agent")).length, rowsBefore, `${what}: no transcript row`);
    assert.equal((await rows("ask")).filter(row => row.box === q).length, 0, `${what}: no ask row`);
  }
});

test("split from:: and asks for:: in one reply keep the kind and open the question", async () => {
  const w = await make("Both forms: the whole");
  const q = await make("Both forms: a question");
  const r = await agent("POST", `/reply?box=${q}&agent=opus`, "split from:: [[Both forms: the whole]]\nasks for:: [[Both forms: the whole]]\nWhich one?");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual((await linksOf(q)).map(l => [l.id, l.kind]), [[w, "split"]]);
  assert.equal((await asksOf(q))!.to, w);
});

test("asks for:: in the person's own words or in an agent's send opens nothing", async () => {
  const w = await make("Words only: working");
  // the same words in an agent's reply do open it
  const control = await make("Words only: control");
  assert.equal((await ask(control, "Words only: working")).status, 200);
  assert.equal((await asksOf(control))!.to, w);
  const mine = await make("Words only: typed");
  const sent = await make("Words only: agent send");
  const replied = await make("Words only: person's reply");
  await mustPage(`/send?box=${mine}`, "asks for:: [[Words only: working]]");
  assert.equal((await agent("POST", `/send?box=${sent}&agent=opus`, "asks for:: [[Words only: working]]")).status, 200);
  assert.equal((await page("POST", `/reply?box=${replied}`, "asks for:: [[Words only: working]]")).status, 200);
  for (const id of [mine, sent, replied]) {
    assert.ok(!("asks" in (await cardOf(id))!), id);
    assert.ok(!("asked" in ((await storedLinks(id))[0] || {})), id);
  }
  assert.ok(w);
  assert.equal((await rows("ask")).filter(r => [mine, sent, replied].includes(r.box)).length, 0);
});

test("a working card in the Bin hides the question, a restore brings it back, a deleted one takes the link", async () => {
  const { w, q } = await pair("f");
  const open = await asksOf(q);
  await mustPage(`/bin?box=${w}`);
  assert.ok(!("asks" in (await cardOf(q))!), "no asks while the working card is in the Bin");
  assert.ok(!("asks" in (await cardOf(q, "/m/state"))!));
  await mustPage(`/bin/restore?box=${w}`);
  assert.deepEqual(await asksOf(q), open, "back on a restore");

  const empty = await make("Empty card to delete");
  const quick = await make("A question about the empty card");
  assert.equal((await ask(quick, "Empty card to delete")).status, 200);
  assert.equal((await asksOf(quick))!.to, empty);
  // a question card in Doing rides with its working card, so the working card is never removed as
  // an empty card: it goes to Done with it. With the question card filed on its own, the empty
  // card goes for good and takes the link
  assert.equal((await mustPage(`/close?box=${empty}`)).action, "done");
  assert.equal((await asksOf(quick))!.to, empty, "the join stays through Done");
  await mustPage(`/done?v=0&box=${empty}`);
  assert.equal((await asksOf(quick))!.to, empty, "back in Doing together");
  await mustPage(`/dock?box=${quick}`);
  assert.equal((await mustPage(`/close?box=${empty}`)).action, "deleted");
  assert.ok(!("asks" in (await cardOf(quick))!));
  assert.deepEqual(await storedLinks(quick), [], "the link went with the card");
});

test("an open question outlasts a restart, and a board saved with older links reads no question", async () => {
  const { w, q } = await pair("g");
  const open = await asksOf(q);
  assert.ok(open, "open before the restart");
  await board.restart();
  assert.deepEqual(await asksOf(q), open, "outlasts a restart");
  assert.equal((await cardOf(w))!.state, "working");

  await board.restart(async () => {
    const file = path.join(board.data, "state.json");
    const state = await saved();
    for (const b of state.boxes) for (const l of b.links || []) { delete l.asked; delete l.answered; }
    await writeFile(file, JSON.stringify(state));
  });
  assert.ok(!("asks" in (await cardOf(q))!), "no stamps, no question");
  assert.deepEqual((await linksOf(q)).map(l => l.id), [w], "the links read as before");
});

test("a board saved with answered questions keeps them nested, and lets go of one it saved in Done", async () => {
  const kept = await pair("h");
  const shut = await pair("i");
  await board.restart(async () => {
    const state = await saved();
    for (const b of state.boxes) for (const l of b.links || []) if (l.asked) l.answered = l.asked + 1;
    Object.assign(state.boxes.find(b => b.id === shut.q)!, { done: true });
    // a board saved before cards moved with their cluster has no version mark, so the start-up sweep
    // that lets go of a Done card's join runs once
    delete state.done_asks_version;
    await writeFile(path.join(board.data, "state.json"), JSON.stringify(state));
  });
  assert.equal((await asksOf(kept.q))?.to, kept.w, "answered before the upgrade, still nested");
  assert.ok(!("asks" in (await cardOf(shut.q))!), "saved in Done: the join has ended");
  assert.ok(!("asked" in ((await storedLinks(shut.q))[0] || {})));
  await mustAgent(`/doing?box=${shut.q}`);
  assert.ok(!("asks" in (await cardOf(shut.q))!), "back in Doing, it stands alone");
});
