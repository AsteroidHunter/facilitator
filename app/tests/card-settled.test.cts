// Settled question cards, over real HTTP on a copied board: the lane's agent marks a question card
// (one an agent's reply made with "asks for:: [[W]]") settled once the person's answer is in, wherever
// they gave it. A settled card is at rest, so the board's own state (grey, the ball with the agent)
// says it is nobody's turn, and both readings and /props carry settled on it. Only the lane's agent
// settles, only a question card that waits on the person; the person's next words, any reply on the card
// and Done end the mark; /unsettle gives the card back as it was; an operation id replays.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { after, before, test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

interface SettledCard { id: string; state?: string; ball?: string; settled?: number; asks?: { to: string; ts: number }; pending?: number; replies?: number; magic?: { rev: number }; }
interface SettledSaved { boxes: { id: string; state?: string; ball?: string; settled?: { ts: number; agent: string; was: string } }[]; ops?: Record<string, unknown>; }
interface SettledRow { kind: string; box: string; agent?: string; was?: string; ts: number; }
interface SettledProps { settled: { ts: number; agent: string } | null; }

const SEED = { title: "settled question cards", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "1.1", bucket: "now", title: "Fixture lane", project: "pastureland", context: "Invented lane" },
] };
const WIDGET_PAGE = "<!doctype html><p>a widget</p><script>facilitator.ready()</script>";
const NAME = "claude-opus-5-5-xhigh-irm-22-2";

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
  const r = await fetch(board.origin + route, method === "GET" ? { method } : { method, body });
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
const cardOf = async (id: string, route = "/state"): Promise<SettledCard | undefined> =>
  (await page("GET", route)).body.boxes.find((b: SettledCard) => b.id === id);
const saved = async (): Promise<SettledSaved> => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const storedCard = async (id: string) => (await saved()).boxes.find(b => b.id === id)!;
const rows = async (kind: string): Promise<SettledRow[]> => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line)).filter((r: SettledRow) => r.kind === kind);
const props = async (id: string): Promise<SettledProps> => (await page("GET", `/props?box=${id}`)).body;
const ask = (q: string, w: string) => agent("POST", `/reply?box=${q}&agent=${NAME}`, `asks for:: [[${w}]]\nWhich sender address?`);
const settle = (q: string, extra = "") => agent("POST", `/settle?box=${q}&agent=${NAME}${extra}`);
// a working card with a question card under it that waits on the person
async function pair(tag: string, project = "facilitator") {
  const w = await make(`Move invoices ${tag}`, project);
  await mustAgent(`/working?box=${w}&v=1`);
  const q = await make(`Which sender address ${tag}`, project);
  const reply = await ask(q, `Move invoices ${tag}`);
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return { w, q };
}

test("settling a question card makes it nobody's turn in both readings and /props, and keeps the question nested", async () => {
  const { w, q } = await pair("a");
  const open = await cardOf(q);
  assert.equal(open!.state, "yours");
  assert.equal(open!.ball, "you");
  assert.ok(!("settled" in open!), "nothing to read before it is settled");
  const before = await props(q);
  assert.equal(before.settled, null);

  const r = await settle(q);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.ok, r.body.settled, r.body.id], [true, true, q]);
  assert.ok(r.body.ts > 1e9);

  for (const route of ["/state", "/m/state"]) {
    const card = await cardOf(q, route);
    assert.equal(card!.settled, r.body.ts, `${route} carries the time it was settled`);
    assert.equal(card!.state, "queued", `${route}: grey, not yellow`);
    assert.equal(card!.ball, "me", `${route}: the ball is not with the person`);
    assert.equal(card!.asks?.to, w, `${route}: still a question card, still nested`);
  }
  assert.ok(!("settled" in (await cardOf(w))!), "the working card carries nothing");
  assert.equal((await cardOf(w))!.state, "working");
  const given = await props(q);
  assert.deepEqual(given.settled, { ts: r.body.ts, agent: NAME });

  const kept = await storedCard(q);
  assert.deepEqual(kept.settled, { ts: r.body.ts, agent: NAME, was: "yours" });
  assert.equal(kept.state, "rest");
  const row = (await rows("settle")).filter(x => x.box === q);
  assert.equal(row.length, 1, "one settle row in the transcript");
  assert.equal(row[0].agent, NAME);
  assert.equal(row[0].was, "yours");
});

test("a question card already settled is left as it stands, and /unsettle gives it back yellow", async () => {
  const { q } = await pair("b");
  const first = await settle(q);
  await new Promise(resolve => setTimeout(resolve, 20));
  const again = await settle(q);
  assert.equal(again.status, 200);
  assert.equal(again.body.unchanged, true);
  assert.equal((await cardOf(q))!.settled, first.body.ts, "its own time is kept");
  assert.equal((await rows("settle")).filter(x => x.box === q).length, 1, "no second row");

  const back = await agent("POST", `/unsettle?box=${q}&agent=${NAME}`);
  assert.deepEqual([back.status, back.body.ok, back.body.settled], [200, true, false]);
  const card = await cardOf(q);
  assert.equal(card!.state, "yours", "waiting on the person again");
  assert.equal(card!.ball, "you");
  assert.ok(!("settled" in card!));
  assert.equal((await props(q)).settled, null);
  assert.ok(!("settled" in (await storedCard(q))));
  assert.equal((await rows("unsettle")).filter(x => x.box === q).length, 1);
  const none = await agent("POST", `/unsettle?box=${q}&agent=${NAME}`);
  assert.deepEqual([none.status, none.body.unchanged], [200, true], "taking off what is not there changes nothing");
  assert.equal((await rows("unsettle")).filter(x => x.box === q).length, 1);
});

test("only the lane's agent settles, and only a question card that waits on the person", async () => {
  const { w, q } = await pair("c");
  // a page, or the person, is not an agent
  const byPage = await page("POST", `/settle?box=${q}`);
  assert.equal(byPage.status, 403, JSON.stringify(byPage.body));
  assert.ok(!("settled" in (await cardOf(q))!));
  // no card, an unknown card
  assert.equal((await agent("POST", "/settle")).status, 400);
  assert.equal((await agent("POST", "/settle?box=nope")).status, 400);
  // the working card is no question card
  const plain = await settle(w);
  assert.equal(plain.status, 409, JSON.stringify(plain.body));
  assert.match(plain.body.error, /not a question card/);
  const idle = await make("Settle: an ordinary card");
  assert.match((await settle(idle)).body.error, /not a question card/);
  // a card of another project, named by project= and by the agent that is not its lane's
  const other = await pair("other", "pastureland");
  const wrongProject = await settle(other.q, "&project=facilitator");
  assert.equal(wrongProject.status, 403, JSON.stringify(wrongProject.body));
  assert.match(wrongProject.body.error, /belongs to project pastureland/);
  assert.equal((await agent("GET", `/wait?project=pastureland&timeout=0.2&agent=${NAME}`)).status, 200);
  const stranger = await agent("POST", `/settle?box=${other.q}&agent=sonnet-22-9`);
  assert.equal(stranger.status, 403, JSON.stringify(stranger.body));
  assert.match(stranger.body.error, /not this project's agent/);
  assert.ok(!("settled" in (await cardOf(other.q))!), "refused: nothing stored");
  assert.equal((await settle(other.q, "&project=pastureland")).status, 200, "its own lane's agent settles it");
  // the reader's words still wait for the agent: the answer has not been read, so it is not settled
  const typed = await pair("typed");
  await mustPage(`/send?box=${typed.q}`, "billing@example.com");
  assert.equal((await cardOf(typed.q))!.state, "queued");
  const waiting = await settle(typed.q);
  assert.equal(waiting.status, 409, JSON.stringify(waiting.body));
  assert.match(waiting.body.error, /does not wait on the person/);
  // a question card the agent is working on
  const busy = await pair("busy");
  await mustAgent(`/working?box=${busy.q}&v=1`);
  assert.equal((await settle(busy.q)).status, 409);
  // a card in Done
  const closed = await pair("closed");
  await mustPage(`/done?box=${closed.q}`);
  assert.equal((await settle(closed.q)).status, 409);
  assert.equal((await rows("settle")).filter(x => [w, idle, typed.q, busy.q, closed.q].includes(x.box)).length, 0, "no row for a refusal");
});

test("the person's next message, a reply on the card and Done each end the mark", async () => {
  // the reader's words: the card turns grey as every answered card does, and the mark is gone
  const said = await pair("said");
  await settle(said.q);
  await mustPage(`/send?box=${said.q}`, "use billing@example.com");
  let card = await cardOf(said.q);
  assert.ok(!("settled" in card!), "the reader's message ended it");
  assert.equal(card!.state, "queued");
  assert.equal(card!.ball, "me");
  assert.ok(!("settled" in (await storedCard(said.q))), "gone from the saved card");
  assert.equal(card!.asks?.to, said.w, "still a question card");

  // an agent's reply on the card: yellow, and the agent settles it again if it needs to
  const replied = await pair("replied");
  await settle(replied.q);
  assert.equal((await agent("POST", `/reply?box=${replied.q}&agent=${NAME}`, "One more thing: the reply-to?")).status, 200);
  card = await cardOf(replied.q);
  assert.ok(!("settled" in card!), "a reply ended it");
  assert.equal(card!.state, "yours");
  assert.equal(card!.ball, "you");
  assert.equal((await settle(replied.q)).status, 200, "settled again");
  assert.ok((await cardOf(replied.q))!.settled);

  // words typed in the card's widget
  const widget = await pair("widget");
  assert.equal((await agent("POST", `/magic?box=${widget.q}&kind=html&widget=issues`, WIDGET_PAGE)).status, 200);
  await settle(widget.q);
  const rev = (await cardOf(widget.q))!.magic!.rev;
  const sent = await page("POST", `/magic/send?box=${widget.q}&rev=${rev}&op=settleop0001`, JSON.stringify({ text: "the first one", about: "" }));
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  card = await cardOf(widget.q);
  assert.ok(!("settled" in card!), "words in the widget ended it");
  assert.equal(card!.state, "yours", "the card stands as it did before it was settled");

  // Done
  const done = await pair("done");
  await settle(done.q);
  await mustPage(`/done?box=${done.q}`);
  assert.ok(!("settled" in (await storedCard(done.q))), "a card put away carries no mark");
  await mustAgent(`/doing?box=${done.q}`);
  assert.ok(!("settled" in (await cardOf(done.q))!), "back in Doing it is not settled");
});

test("the person's words on the working card and a progress reply there leave the question card's mark alone", async () => {
  const { w, q } = await pair("d");
  const marked = (await settle(q)).body.ts;
  await mustPage(`/send?box=${w}`, "carry on with the move");
  assert.equal((await agent("POST", `/reply?box=${w}&agent=${NAME}`, "Half way through the move.")).status, 200);
  assert.equal((await cardOf(q))!.settled, marked, "the reader's words on the working card are no news on the question card");
  assert.equal((await cardOf(q))!.state, "queued");
});

test("an operation id replays a settle and a take back, and answers 409 for another payload", async () => {
  const { q } = await pair("op");
  const first = await agent("POST", `/settle?box=${q}&agent=${NAME}&op=settle-op-0001`);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const again = await agent("POST", `/settle?box=${q}&agent=${NAME}&op=settle-op-0001`);
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true);
  assert.equal(again.body.ts, first.body.ts, "answered from the receipt");
  assert.equal((await rows("settle")).filter(x => x.box === q).length, 1, "applied once");
  assert.ok((await saved()).ops && "settle-op-0001" in (await saved()).ops!, "the receipt is saved with the effect");
  // the same id on other words is refused, and so is a bad one
  const mismatch = await agent("POST", `/settle?box=${q}&agent=${NAME}&op=settle-op-0001&x=1`);
  assert.equal(mismatch.status, 409, JSON.stringify(mismatch.body));
  assert.equal((await agent("POST", `/settle?box=${q}&agent=${NAME}&op=x`)).status, 400);
  // a replay after the mark has ended by the person's words applies nothing again
  await mustPage(`/send?box=${q}`, "use billing@example.com");
  const late = await agent("POST", `/settle?box=${q}&agent=${NAME}&op=settle-op-0001`);
  assert.equal(late.body.replayed, true);
  assert.ok(!("settled" in (await cardOf(q))!), "the replay did not settle it again");
  // /unsettle takes an id too
  const { q: other } = await pair("op2");
  await settle(other);
  const off = await agent("POST", `/unsettle?box=${other}&agent=${NAME}&op=unsettle-op-0001`);
  const offAgain = await agent("POST", `/unsettle?box=${other}&agent=${NAME}&op=unsettle-op-0001`);
  assert.deepEqual([off.status, offAgain.status, offAgain.body.replayed], [200, 200, true]);
  assert.equal((await rows("unsettle")).filter(x => x.box === other).length, 1);
});

test("a settled card outlasts a restart, and a mark left on a card that has moved on shows nothing", async () => {
  const { q } = await pair("e");
  const ts = (await settle(q)).body.ts;
  const stale = await pair("f");
  await board.restart(async () => {
    // a mark on a card that is yellow again, as an older board's file or a hand edit could leave it
    const state = await saved();
    const card = state.boxes.find(b => b.id === stale.q)!;
    Object.assign(card, { settled: { ts: 1795000000, agent: NAME, was: "yours" } });
    await require("node:fs/promises").writeFile(path.join(board.data, "state.json"), JSON.stringify(state));
  });
  const card = await cardOf(q);
  assert.equal(card!.settled, ts, "kept across a restart");
  assert.equal(card!.state, "queued");
  const left = await cardOf(stale.q);
  assert.equal(left!.state, "yours", "yellow, as the board has it");
  assert.ok(!("settled" in left!), "a mark does not count while the card is not at rest");
  assert.equal((await props(stale.q)).settled, null);
});
