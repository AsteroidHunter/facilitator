// Settled cards, over real HTTP on a copied board: the lane's agent marks a card settled when its last
// reply leaves the person nothing to do there (a question card, once the person's answer is in, wherever
// they gave it). A settled card is at rest, so the board's own state (grey, the ball with the agent)
// says it is nobody's turn, and both readings and /props carry settled on it. Only the lane's agent
// settles, and any card it has answered that waits on the person, in Doing, Docked or Deferred; the
// person's next words, any reply without its own mark and Done end the mark; /unsettle gives the card
// back as it was; an operation id replays. A call made while the card is held by the agent's turn is held
// on the card and lands with the reply (settle_after); settle=1 on a reply settles it as it lands.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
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

// a message sent here is free to go out at once: these cases are about the mark, not the typing hold
async function noTypingHold({ app }: BoardFixtureFolders) {
  const file = path.join(app, "server.py");
  const source = await readFile(file, "utf8");
  const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, source, "test server typing hold was not patched");
  await writeFile(file, patched);
}

let board: BoardFixture;
before(async () => { board = await startBoard({ seed: SEED, prepare: noTypingHold }); });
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

test("only the lane's agent settles, and only a card that waits on the person", async () => {
  const { w, q } = await pair("c");
  // a page, or the person, is not an agent
  const byPage = await page("POST", `/settle?box=${q}`);
  assert.equal(byPage.status, 403, JSON.stringify(byPage.body));
  assert.ok(!("settled" in (await cardOf(q))!));
  // no card, an unknown card
  assert.equal((await agent("POST", "/settle")).status, 400);
  assert.equal((await agent("POST", "/settle?box=nope")).status, 400);
  // the working card is green: the mark is held on it until its work ends, and a card nobody has answered is refused
  const plain = await settle(w);
  assert.equal(plain.status, 200, JSON.stringify(plain.body));
  assert.equal(plain.body.settled, "held");
  assert.match(plain.body.note, /when its work ends/);
  assert.equal((await agent("POST", `/unsettle?box=${w}&agent=${NAME}`)).body.settled, false, "taken back");
  const idle = await make("Settle: an ordinary card");
  assert.match((await settle(idle)).body.error, /nobody has answered/);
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
  // a question card the agent is working on: held, not refused
  const busy = await pair("busy");
  await mustAgent(`/working?box=${busy.q}&v=1`);
  assert.equal((await settle(busy.q)).body.settled, "held");
  await agent("POST", `/unsettle?box=${busy.q}&agent=${NAME}`);
  // a card in Done
  const closed = await pair("closed");
  await mustPage(`/done?box=${closed.q}`);
  assert.equal((await settle(closed.q)).status, 409);
  assert.equal((await rows("settle")).filter(x => [idle, typed.q, closed.q].includes(x.box)).length, 0, "no row for a refusal");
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

// ---- a card of any kind, and the mark held for the reply that ends the turn ------------------------------
// these run on the other lane, whose agent no other test here leaves a message waiting for
const LANE = "pastureland";
// the person writes on the card and the lane's agent takes it, confirmed: the claim is held
async function claim(id: string) {
  await mustPage(`/send?box=${id}`, "Invented message for the agent.");
  const got = (await agent("GET", `/wait?project=${LANE}&timeout=3&agent=${NAME}`)).body;
  assert.equal(got.box, id, JSON.stringify(got));
  await mustAgent(`/ack?project=${LANE}&token=${got.ack}`);
  return got;
}
// the agent takes whatever waits on the lane and answers it, so no test leaves words for the next one's claim
async function drain() {
  for (let i = 0; i < 4; i++) {
    const got = (await agent("GET", `/wait?project=${LANE}&timeout=0.3&agent=${NAME}`)).body;
    if (!got.box) return;
    await mustAgent(`/ack?project=${LANE}&token=${got.ack}`);
    assert.equal((await replyOn(got.box)).status, 200);
  }
}
const replyOn = (id: string, extra = "", words = "Invented answer.") => agent("POST", `/reply?box=${id}&agent=${NAME}${extra}`, words);
// an ordinary card the agent has answered: yellow, and waiting on the person
async function answered(title: string) {
  const id = await make(title, LANE);
  await claim(id);
  assert.equal((await replyOn(id)).status, 200);
  assert.equal((await cardOf(id))!.state, "yours");
  return id;
}

test("any card the agent has answered is settled, in Doing, Docked and Deferred, and an unanswered one is refused", async () => {
  const doing = await answered("Settle any: doing");
  const first = await settle(doing, `&project=${LANE}`);
  assert.deepEqual([first.status, first.body.settled], [200, true], JSON.stringify(first.body));
  for (const route of ["/state", "/m/state"]) {
    const card = await cardOf(doing, route);
    assert.equal(card!.settled, first.body.ts, `${route}: settled`);
    assert.equal(card!.state, "queued");
    assert.equal(card!.ball, "me");
  }
  assert.deepEqual((await props(doing)).settled, { ts: first.body.ts, agent: NAME });
  assert.equal((await storedCard(doing)).settled?.was, "yours");
  // the person's next words end it, as they end a question card's
  await mustPage(`/send?box=${doing}`, "and the date?");
  assert.ok(!("settled" in (await cardOf(doing))!));
  await drain();
  // docked and deferred
  for (const [move, what] of [["/dock", "docked"], ["/park", "deferred"]] as const) {
    const id = await answered(`Settle any: ${what}`);
    assert.equal((await page("POST", `${move}?box=${id}`)).status, 200);
    const got = await settle(id, `&project=${LANE}`);
    assert.deepEqual([got.status, got.body.settled], [200, true], `${what}: ${JSON.stringify(got.body)}`);
    assert.ok((await cardOf(id))!.settled, `${what}: the reading carries it`);
  }
  // a card nobody has answered, one with its ready-to-test corner up, one with words waiting, one in Done
  const fresh = await make("Settle any: nobody answered", LANE);
  assert.match((await settle(fresh, `&project=${LANE}`)).body.error, /nobody has answered/);
  const testing = await answered("Settle any: test corner");
  assert.equal((await agent("POST", `/testing?box=${testing}&v=1`)).status, 200);
  const corner = await settle(testing, `&project=${LANE}`);
  assert.equal(corner.status, 409, JSON.stringify(corner.body));
  assert.match(corner.body.error, /ready-to-test corner is up/);
  await mustAgent(`/testing?box=${testing}&v=0`);
  assert.equal((await settle(testing, `&project=${LANE}`)).status, 200, "settled once the corner is down");
  const words = await answered("Settle any: words waiting");
  await mustPage(`/send?box=${words}`, "one more thing");
  assert.match((await settle(words, `&project=${LANE}`)).body.error, /does not wait on the person/);
  await drain();
  const closed = await answered("Settle any: done");
  await mustPage(`/done?box=${closed}`);
  assert.match((await settle(closed, `&project=${LANE}`)).body.error, /is done/);
});

test("a mark held during the turn lands with the reply the claim answers, and the person's words or a reply that needs the reader end it", async () => {
  const held = await make("Held: lands", LANE);
  await claim(held);
  const hold = await settle(held, `&project=${LANE}`);
  assert.deepEqual([hold.status, hold.body.settled], [200, "held"], JSON.stringify(hold.body));
  assert.match(hold.body.note, /when your answer is posted/);
  assert.ok(!("settled" in (await cardOf(held))!), "nothing shows before the reply");
  assert.equal((await storedCard(held) as { settle_after?: { agent: string } }).settle_after?.agent, NAME, "saved with the card");
  assert.equal((await settle(held, `&project=${LANE}`)).body.unchanged, true, "asking again changes nothing");
  const landed = await replyOn(held);
  assert.deepEqual([landed.status, landed.body.settled], [200, true], JSON.stringify(landed.body));
  let card = await cardOf(held);
  assert.deepEqual([card!.state, card!.ball], ["queued", "me"]);
  assert.ok(card!.settled, "the reply landed settled");
  const stored = await storedCard(held) as { settle_after?: unknown; settled?: { was: string } };
  assert.ok(!("settle_after" in stored), "the hold is spent");
  assert.equal(stored.settled?.was, "yours");
  assert.ok((await rows("settle")).filter(x => x.box === held).length >= 2, "a row for the hold and one for the landing");

  // the reader's words end a held mark: the reply lands yellow as ever
  const talked = await make("Held: the reader's words", LANE);
  await claim(talked);
  await settle(talked, `&project=${LANE}`);
  await mustPage(`/send?box=${talked}`, "wait, one more thing");
  assert.ok(!("settle_after" in (await storedCard(talked))), "the reader's message ended the hold");
  await replyOn(talked);
  await drain();
  assert.ok(!("settled" in (await cardOf(talked))!), "and the reply lands yellow as it always did");
  // a reply that needs the reader, doing=1, ends it and lands yellow
  const needs = await make("Held: needs the reader", LANE);
  await claim(needs);
  await settle(needs, `&project=${LANE}`);
  const asked = await replyOn(needs, "&doing=1");
  assert.equal(asked.status, 200);
  assert.ok(!("settled" in asked.body), "it needs the reader: nothing settled");
  card = await cardOf(needs);
  assert.deepEqual([card!.state, card!.ball], ["yours", "you"]);
  assert.ok(!("settle_after" in (await storedCard(needs))));
  // words typed in the card's widget end it too
  const widget = await make("Held: widget", LANE);
  assert.equal((await agent("POST", `/magic?box=${widget}&kind=html&widget=issues`, WIDGET_PAGE)).status, 200);
  await claim(widget);
  await settle(widget, `&project=${LANE}`);
  const rev = (await cardOf(widget))!.magic!.rev;
  const sent = await page("POST", `/magic/send?box=${widget}&rev=${rev}&op=heldop00001`, JSON.stringify({ text: "the first one", about: "" }));
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.ok(!("settle_after" in (await storedCard(widget))), "words in the widget ended the hold");
  await replyOn(widget);
  await drain();
  // /unsettle takes a held mark back, and so does Done
  const back = await make("Held: taken back", LANE);
  await claim(back);
  await settle(back, `&project=${LANE}`);
  assert.deepEqual((await agent("POST", `/unsettle?box=${back}&agent=${NAME}`)).body.settled, false);
  assert.ok(!("settle_after" in (await storedCard(back))));
  await replyOn(back);
  assert.equal((await cardOf(back))!.state, "yours", "the reply then lands yellow as it always did");
  const closed = await make("Held: done", LANE);
  await claim(closed);
  await settle(closed, `&project=${LANE}`);
  await mustPage(`/done?box=${closed}`);
  assert.ok(!("settle_after" in (await storedCard(closed))));
  await replyOn(closed);
  assert.ok(!("settled" in (await cardOf(closed))!), "a card in Done lands nothing settled");
});

test("a held mark waits while a working flag keeps the card green, and lands when that work ends", async () => {
  const id = await make("Held: flag", LANE);
  await claim(id);
  await mustAgent(`/working?box=${id}&v=1`);
  const hold = await settle(id, `&project=${LANE}`);
  assert.match(hold.body.note, /when its work ends/);
  const reply = await replyOn(id);
  assert.equal(reply.body.settled, "held", "under a live flag the reply is deferred and so is the mark");
  assert.equal((await cardOf(id))!.state, "working");
  await mustAgent(`/working?box=${id}&v=0`);
  const card = await cardOf(id);
  assert.ok(card!.settled, "handed over with the work's end");
  assert.deepEqual([card!.state, card!.ball], ["queued", "me"]);
  assert.ok(!("settle_after" in (await storedCard(id))));
});

test("settle=1 on a reply lands it settled, and anything else is refused with nothing stored", async () => {
  const id = await make("Reply mark", LANE);
  await claim(id);
  for (const extra of ["&settle=2", "&settle=yes", "&settle=1&doing=1", "&settle=1&report=start&error=boom"]) {
    const got = await replyOn(id, extra);
    assert.equal(got.status, 400, `${extra}: ${JSON.stringify(got.body)}`);
  }
  assert.equal((await cardOf(id))!.replies, 0, "nothing was stored");
  const ok = await agent("POST", `/reply?box=${id}&agent=${NAME}&settle=1&op=replymarkop01`, "Invented answer.");
  assert.deepEqual([ok.status, ok.body.settled], [200, true], JSON.stringify(ok.body));
  assert.ok((await cardOf(id))!.settled);
  const again = await agent("POST", `/reply?box=${id}&agent=${NAME}&settle=1&op=replymarkop01`, "Invented answer.");
  assert.deepEqual([again.body.replayed, again.body.settled], [true, true], "an operation id replays the answer");
  assert.equal((await cardOf(id))!.replies, 1);
  // the card's ready-to-test corner up, or the card in Done: the reply is refused before anything is stored
  const test = await answered("Reply mark: corner");
  await mustAgent(`/testing?box=${test}&v=1`);
  const corner = await replyOn(test, "&settle=1");
  assert.equal(corner.status, 409, JSON.stringify(corner.body));
  assert.equal((await cardOf(test))!.replies, 1);
  const done = await answered("Reply mark: done");
  await mustPage(`/done?box=${done}`);
  assert.equal((await replyOn(done, "&settle=1")).status, 409);
  // words waiting that came after the claim: the reply says it could not land settled
  const waiting = await make("Reply mark: words", LANE);
  await claim(waiting);
  await mustPage(`/send?box=${waiting}`, "late words");
  const late = await replyOn(waiting, "&settle=1");
  assert.deepEqual([late.status, late.body.settled], [200, false], JSON.stringify(late.body));
  assert.ok(!("settled" in (await cardOf(waiting))!));
  await drain();
});
