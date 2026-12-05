// The Bin, over real HTTP on a copied board on free ports: a card the garbage
// can deletes leaves every reading and every agent route, keeps its thread,
// queued messages and magic box, comes back whole and in place on a restore,
// and is deleted for good after 30 days, checked when the board starts. An agent
// bins a card, lists the Bin and restores a card when the person asks, as the
// page does; its bin of a card that is green is refused and changes nothing. The
// board's own page deletes a card in the Bin for good at once, the way its 30 days
// end, and nothing else; an agent is refused.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, readdir, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

// these cases are about the Bin, not the typing hold (typing-hold.test.cjs), so
// a message sent here is free to go out at once
async function noTypingHold({ app }: BoardFixtureFolders) {
  const file = path.join(app, "server.py");
  const source = await readFile(file, "utf8");
  const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, source, "test server typing hold was not patched");
  await writeFile(file, patched);
}

let board: BoardFixture;
// board_db.py is copied beside the server so the reminder history is kept, which a
// delete for good must end for the reminders on the card
before(async () => { board = await startBoard({ prepare: noTypingHold, extra: ["board_db.py"] }); });
after(async () => { if (board) await board.stop(); });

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
const desk = async () => (await call<{ boxes: { id: string; title: string; docked: boolean }[] }>("GET", "/state")).body;
const deskIds = async () => (await desk()).boxes.map(b => b.id);
const phoneIds = async () => (await call<{ boxes: { id: string }[] }>("GET", "/m/state")).body.boxes.map(b => b.id);
const binList = async () => (await call<{ cards: BinServerRow[]; keepDays: number }>("GET", "/bin")).body;
const saved: () => Promise<BinServerSaved> = async () => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const magicFiles = async () => (await readdir(path.join(board.data, "magic-boxes")).catch(() => [])).filter(n => !n.startsWith("."));
const make: (title: string) => Promise<string> = async title => (await post("/create?project=facilitator", title)).id;
// the lane's agent claims and fetches as an agent does, with no browser headers
const agentGet: (route: string) => Promise<{ status: number; body: any }> = async route => {
  const r = await fetch(board.origin + route);
  return { status: r.status, body: await r.json() };
};
const agentPost: (route: string, body?: string) => Promise<{ status: number; body: any }> = async (route, body) => {
  const r = await fetch(board.origin + route, { method: "POST", body });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const wait = async () => (await agentGet("/wait?project=facilitator&timeout=1&agent=claude")).body;
const transcript = async () => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line));

// an agent's whole turn on one card: claim, confirm, read what is fresh, answer
async function answer(id: string, words: string) {
  const claim = await wait();
  assert.equal(claim.box, id, JSON.stringify(claim));
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  await agentGet("/fresh?project=facilitator");
  await post(`/reply?box=${id}`, words);
}

test("a deleted card leaves the board, the phone and the agents, and keeps everything", async () => {
  const keep = await make("Card that stays");
  const id = await make("Card to delete");
  await post(`/send?box=${id}`, "first question");
  await answer(id, "first answer");
  await post(`/magic?box=${id}&kind=text`, "what the box shows");
  await post(`/send?box=${id}`, "a second message, still queued");
  await post(`/dock?box=${id}&v=1`);
  const before = (await saved()).boxes.find(b => b.id === id)!;
  const order = await deskIds();
  const files = await magicFiles();
  assert.ok(files.some(n => n.startsWith(id + "-")), "the card has a magic box file");

  const done = await post(`/bin?box=${id}`);
  assert.equal(done.ok, true);
  assert.ok(!(await deskIds()).includes(id), "/state no longer shows it");
  assert.ok(!(await phoneIds()).includes(id), "/m/state no longer shows it");
  assert.ok((await deskIds()).includes(keep), "the other card stays");
  assert.deepEqual((await call("GET", "/unread?project=facilitator")).body.queued, 0, "its queued message is off the queue");
  assert.equal((await wait()).idle, true, "no agent is handed it");
  assert.equal((await call("POST", `/send?box=${id}`, "to a binned card")).status, 400);
  assert.equal((await call("POST", `/magic?box=${id}&kind=text`, "x")).status, 400);

  const bin = await binList();
  assert.equal(bin.keepDays, 30);
  const row = bin.cards.find(c => c.id === id)!;
  assert.equal(row.title, "Card to delete");
  assert.equal(row.project, "facilitator");
  assert.equal(row.section, "docked");
  assert.ok(Math.abs(row.until - row.ts - 30 * 86400) < 1);
  const state = await saved();
  assert.ok(!state.boxes.some(b => b.id === id));
  assert.ok(!state.inbox.includes(id));
  // going in the Bin is a change to the card, so only its last changed time moves
  const { changed: binnedAt, ...inBin } = state.bin.find(e => e.card.id === id)!.card;
  const { changed: beforeAt, ...rest } = before;
  assert.deepEqual(inBin, rest, "the whole record is kept as it was");
  assert.ok(binnedAt > beforeAt, "and it last changed when it went in");
  assert.deepEqual(await magicFiles(), files, "its magic box file is kept");

  const restored = await post(`/bin/restore?box=${id}`);
  assert.equal(restored.ok, true);
  assert.deepEqual(await deskIds(), order, "it is back in its own place");
  const back = (await desk()).boxes.find(b => b.id === id)!;
  assert.equal(back.docked, true, "and in its own section");
  assert.equal(back.title, "Card to delete");
  assert.ok((await phoneIds()).includes(id));
  const { changed: restoredAt, ...whole } = (await saved()).boxes.find(b => b.id === id)!;
  assert.deepEqual(whole, rest, "the record comes back whole");
  assert.ok(restoredAt > binnedAt, "last changed when it came back");
  assert.equal((await binList()).cards.length, 0);
  const body = await call("GET", `/magic/body?box=${id}`);
  assert.equal(body.status, 200);
  assert.equal(body.body.text, "what the box shows");
  const thread = await call("GET", `/thread?box=${id}`);
  assert.equal(thread.status, 200);
  assert.match(JSON.stringify(thread.body), /first answer/, "the thread is still there");
  // its queued message is waiting again, and an agent is handed it
  const claim = await wait();
  assert.equal(claim.box, id);
  assert.deepEqual(claim.messages, ["a second message, still queued"]);
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  await post(`/reply?box=${id}`, "second answer");
});

test("a card deleted while an agent holds it frees the lane and loses no message", async () => {
  const id = await make("Claimed then deleted");
  const other = await make("Next in line");
  await post(`/send?box=${id}`, "held message");
  await post(`/send?box=${other}`, "other message");
  const claim = await wait();
  assert.equal(claim.box, id);
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  await post(`/bin?box=${id}`);
  const fresh = (await agentGet("/fresh?project=facilitator")).body;
  assert.ok(!JSON.stringify(fresh).includes("held message"), "nothing of it is handed on");
  assert.equal((await call("POST", `/reply?box=${id}`, "late answer")).status, 400, "no answer lands on it");
  const next = await wait();
  assert.equal(next.box, other, "the lane is free for the next card");
  await post(`/ack?project=facilitator&token=${next.ack}`);
  await post(`/reply?box=${other}`, "answered");
  await post(`/bin/restore?box=${id}`);
  const again = await wait();
  assert.equal(again.box, id);
  assert.deepEqual(again.messages, ["held message"]);
  await post(`/ack?project=facilitator&token=${again.ack}`);
  await post(`/reply?box=${id}`, "answered after all");
});

test("an agent bins a card, finds it in the Bin and brings it back to its place when the person asks", async () => {
  const keep = await make("Agent bin: stays");
  const id = await make("Agent bin: goes");
  const after = await make("Agent bin: next");
  const order = await deskIds();
  await post(`/send?box=${id}`, "a message that stays queued");
  const binned = await agentPost(`/bin?box=${id}&agent=claude`);
  assert.equal(binned.status, 200, JSON.stringify(binned.body));
  assert.equal(binned.body.ok, true);
  assert.ok(!(await deskIds()).includes(id), "the card is off the board");
  const listed = await agentGet("/bin");
  assert.equal(listed.status, 200);
  assert.equal(listed.body.keepDays, 30);
  assert.deepEqual(Object.keys(listed.body.cards.find((c: BinServerRow) => c.id === id)),
    ["id", "title", "project", "section", "ts", "until"]);
  assert.equal(listed.body.cards.find((c: BinServerRow) => c.id === id).title, "Agent bin: goes");
  const back = await agentPost(`/bin/restore?box=${id}&agent=claude`);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(await deskIds(), order, "it is back in its place");
  assert.ok(!(await agentGet("/bin")).body.cards.some((c: BinServerRow) => c.id === id));
  assert.ok((await deskIds()).includes(keep) && (await deskIds()).includes(after));
  // its queued message was left on it, and comes to the agent again
  const claim = await wait();
  assert.equal(claim.box, id);
  assert.deepEqual(claim.messages, ["a message that stays queued"]);
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  await post(`/reply?box=${id}`, "answered");
  // the same words from a card that is not there or not in the Bin
  assert.equal((await agentPost("/bin?box=nope&agent=claude")).status, 400);
  assert.equal((await agentPost(`/bin/restore?box=${id}&agent=claude`)).status, 400);
});

test("an agent's bin of a green card is refused with 409 and changes nothing; the same bin goes once the green ends", async () => {
  const id = await make("Agent bin: answering it");
  await post(`/send?box=${id}`, "please bin this card");
  const claim = await wait();
  assert.equal(claim.box, id);
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  const before = await saved();
  const refused = await agentPost(`/bin?box=${id}&agent=claude`);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.green, true);
  assert.match(refused.body.error, /green/);
  assert.match(refused.body.error, /post your reply first/);
  assert.match(refused.body.error, /work still runs/);
  const now = await saved();
  assert.deepEqual([now.boxes, now.bin, now.inbox], [before.boxes, before.bin, before.inbox], "nothing changed");
  assert.ok((await deskIds()).includes(id), "the card is still on the board");
  assert.deepEqual((await binList()).cards.filter(c => c.id === id), []);
  // the agent posts its reply, the claim ends, and the same bin goes
  await post(`/reply?box=${id}`, "done, binning it now");
  const goes = await agentPost(`/bin?box=${id}&agent=claude`);
  assert.equal(goes.status, 200, JSON.stringify(goes.body));
  assert.ok(!(await deskIds()).includes(id));
  assert.ok((await binList()).cards.some(c => c.id === id));
  await post(`/bin/restore?box=${id}`);
});

test("an agent's bin of a card with a live working flag is refused with 409 until the flag is down; the page's goes", async () => {
  const id = await make("Agent bin: work runs on it");
  assert.equal((await agentPost(`/working?box=${id}&v=1&agent=claude`)).status, 200);
  const refused = await agentPost(`/bin?box=${id}&agent=claude`);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.green, true);
  assert.ok((await deskIds()).includes(id));
  assert.equal((await agentPost(`/working?box=${id}&v=0&agent=claude`)).status, 200);
  assert.equal((await agentPost(`/bin?box=${id}&agent=claude`)).status, 200);
  await post(`/bin/restore?box=${id}`);
  // the person's press goes whatever the flag
  assert.equal((await agentPost(`/working?box=${id}&v=1&agent=claude`)).status, 200);
  assert.equal((await call("POST", `/bin?box=${id}`)).status, 200, "the page's bin of a card with the flag up");
  await post(`/bin/restore?box=${id}`);
  await agentPost(`/working?box=${id}&v=0&agent=claude`);
});

test("bad ids are refused and the phone's bridge cannot reach the Bin", async () => {
  assert.equal((await call("POST", "/bin?box=nope")).status, 400);
  assert.equal((await call("POST", "/bin/restore?box=nope")).status, 400);
  assert.equal((await call("POST", "/bin/delete?box=nope")).status, 400);
  for (const [route, method] of [["/bin", "GET"], ["/bin", "POST"], ["/bin/restore", "POST"], ["/bin/delete", "POST"]]) {
    const r = await fetch(`http://127.0.0.1:${board.port + 1}${route}?box=0`, { method });
    assert.equal(r.status, 404, `${method} ${route} through the phone's port`);
  }
});

// the cards a delete for good must leave alone: their records, but for the two
// fields a card on the board loses when a card it linked to or waited on goes
const withoutWhatTheGoneCardHeld = (boxes: BinServerSavedCard[], keep: string) =>
  boxes.map(b => (b.id === keep ? { ...b, links: undefined, schedules: undefined, changed: undefined } : b));

test("a card deleted for good from the Bin is gone with everything it held, and nothing else changes", async () => {
  const keep = await make("Delete for good: stays on the board");
  const id = await make("Delete for good: goes");
  const other = await make("Delete for good: stays in the Bin");
  await post(`/send?box=${id}`, "an answered question");
  await answer(id, "its answer");
  await post(`/send?box=${id}`, "a message still queued");
  for (const box of [keep, id, other]) await post(`/magic?box=${box}&kind=text`, "the box of " + box);
  await post(`/link?from=${keep}&to=${id}&agent=claude`);
  await post(`/link?from=${id}&to=${keep}&agent=claude`);
  const reminder = await agentPost(`/schedule?box=${id}&agent=claude`, JSON.stringify({ text: "look again", every: "1 hour" }));
  assert.equal(reminder.status, 200, JSON.stringify(reminder.body));
  const latest = new Date(Date.now() + 40 * 86400e3).toISOString().slice(0, 16);
  const rule = await agentPost(`/schedule?box=${keep}&agent=claude`, JSON.stringify({ text: "start after it", after: id, latest }));
  assert.equal(rule.status, 200, JSON.stringify(rule.body));
  await post(`/bin?box=${id}`);
  await post(`/bin?box=${other}`);
  assert.ok((await magicFiles()).some(n => n.startsWith(id + "-")), "the card's magic box is kept while it is in the Bin");
  const before = await saved();
  const stayed = withoutWhatTheGoneCardHeld(before.boxes, keep);

  const gone = await call("POST", `/bin/delete?box=${id}`);
  assert.equal(gone.status, 200, JSON.stringify(gone.body));
  assert.equal(gone.body.ok, true);
  assert.equal(gone.body.box, id);
  assert.deepEqual((await binList()).cards.map(c => c.id), [other], "it is out of the Bin and the other card is not");
  const state = await saved();
  assert.ok(!state.bin.some(e => e.card.id === id) && !state.boxes.some(b => b.id === id) && !state.inbox.includes(id));
  assert.ok(state.bin.some(e => e.card.id === other), "the other card in the Bin is as it was");
  assert.deepEqual(state.bin.filter(e => e.card.id === other), before.bin.filter(e => e.card.id === other));
  assert.deepEqual(withoutWhatTheGoneCardHeld(state.boxes, keep), stayed, "the cards on the board are as before");
  const kept: any = state.boxes.find(b => b.id === keep);
  assert.ok(!JSON.stringify(kept.links ?? []).includes(id), "its link to the gone card went");
  assert.equal(kept.schedules[0].ready.why, "deleted", "the rule waiting on the gone card is told");
  // the sweep of its magic box files runs once the save has landed
  for (let n = 0; n < 40 && (await magicFiles()).some(f => f.startsWith(id + "-")); n++) await new Promise(r => setTimeout(r, 50));
  const files = await magicFiles();
  assert.ok(!files.some(f => f.startsWith(id + "-")), "its magic box files are gone");
  assert.ok(files.some(f => f.startsWith(keep + "-")) && files.some(f => f.startsWith(other + "-")), "the others' stay");
  const keptLinks = (await call("GET", `/links?box=${keep}`)).body;
  assert.ok(!JSON.stringify(keptLinks).includes(`"${id}"`), "no link on the other card names it, either way");
  const history = (await agentGet(`/schedules/history?box=${id}`)).body.events;
  assert.equal(history[0].event, "ended");
  assert.equal(history[0].outcome, "card deleted", "its reminder is ended in the reminder history");
  const rows = await transcript();
  assert.ok(rows.some(r => r.kind === "delete" && r.box === id), "the board's record says the person deleted it");
  assert.ok(rows.some(r => r.box === id && JSON.stringify(r).includes("an answered question")), "its messages stay in the record");
  assert.equal((await call("GET", `/thread?box=${id}`)).status, 200, "and its thread still reads");
  assert.equal((await call("POST", `/bin/restore?box=${id}`)).status, 400, "it cannot come back");
  assert.equal((await call("POST", `/bin/delete?box=${id}`)).status, 400, "nor be deleted twice");
  const handed = await wait();
  assert.ok(handed.box !== id && !JSON.stringify(handed).includes("a message still queued"), "no agent is handed anything of it");
  // the rule goes off at the board's next look, which would hand the stay-behind card a message in a later case
  assert.equal((await agentPost(`/schedule/cancel?id=${rule.body.id}&box=${keep}&agent=claude`)).status, 200);
  await post(`/bin/restore?box=${other}`);
});

test("a card that is not in the Bin is refused and nothing changes", async () => {
  const id = await make("Delete for good: restored a moment ago");
  await post(`/send?box=${id}`, "a message on the queue");
  await post(`/bin?box=${id}`);
  await post(`/bin/restore?box=${id}`);
  const before = await saved();
  const shown = await deskIds();
  for (const route of [`/bin/delete?box=${id}`, "/bin/delete?box=nope", "/bin/delete", "/bin/delete?box="]) {
    const r = await call("POST", route);
    assert.equal(r.status, 400, `${route}: ${JSON.stringify(r.body)}`);
  }
  const gone = await make("Delete for good: deleted before");
  await post(`/bin?box=${gone}`);
  await post(`/bin/delete?box=${gone}`);
  assert.equal((await call("POST", `/bin/delete?box=${gone}`)).status, 400, "a card already deleted for good");
  const now = await saved();
  assert.deepEqual(now.boxes.filter(b => b.id === id), before.boxes.filter(b => b.id === id), "the card is as it was");
  assert.deepEqual([now.bin, now.inbox], [before.bin, before.inbox], "the Bin and the queue are as they were");
  assert.deepEqual(await deskIds(), shown, "the card is still on /state");
  const claim = await wait();
  assert.equal(claim.box, id);
  assert.deepEqual(claim.messages, ["a message on the queue"]);
  await post(`/ack?project=facilitator&token=${claim.ack}`);
  await post(`/reply?box=${id}`, "answered");
});

test("only the board's own page deletes for good", async () => {
  const id = await make("Delete for good: only the page");
  await post(`/bin?box=${id}`);
  const before = await saved();
  // an agent, with no page headers, and an agent's key beside a page's headers
  const bare = await agentPost(`/bin/delete?box=${id}&agent=claude`);
  assert.equal(bare.status, 403, JSON.stringify(bare.body));
  const keyed = await board.call("POST", `/bin/delete?box=${id}`, "", board.keyed());
  assert.equal(keyed.status, 403, keyed.text);
  const elsewhere = await board.call("POST", `/bin/delete?box=${id}`, "", { Origin: "http://example.com", "Sec-Fetch-Site": "cross-site" });
  assert.equal(elsewhere.status, 403, "a page on another site is refused too");
  const now = await saved();
  assert.deepEqual([now.boxes, now.bin, now.inbox], [before.boxes, before.bin, before.inbox], "nothing changed");
  assert.ok((await binList()).cards.some(c => c.id === id), "the card is still in the Bin");
  assert.equal((await call("POST", `/bin/delete?box=${id}`)).status, 200, "the page's call then works");
  assert.ok(!(await binList()).cards.some(c => c.id === id));
});

test("after 30 days in the Bin a card is deleted for good when the board starts; younger ones stay", async () => {
  const old = await make("Thirty one days");
  const young = await make("Twenty nine days");
  await post(`/magic?box=${old}&kind=text`, "old box");
  await post(`/magic?box=${young}&kind=text`, "young box");
  await post(`/bin?box=${old}`);
  await post(`/bin?box=${young}`);
  const live = (await saved()).boxes;
  const day = 86400;
  await board.restart(async () => {
    const state = await saved();
    const now = Date.now() / 1000;
    state.bin.find(e => e.card.id === old)!.ts = now - 31 * day;
    state.bin.find(e => e.card.id === young)!.ts = now - 29 * day;
    await writeFile(path.join(board.data, "state.json"), JSON.stringify(state));
  });
  const ids = (await binList()).cards.map(c => c.id);
  assert.ok(!ids.includes(old), "the 31 day card is gone");
  assert.ok(ids.includes(young), "the 29 day card stays");
  const state = await saved();
  assert.ok(!state.bin.some(e => e.card.id === old) && !state.boxes.some(b => b.id === old));
  assert.deepEqual(state.boxes.map(b => b.id), live.map(b => b.id), "nothing on the board is touched");
  const files = await magicFiles();
  assert.ok(!files.some(n => n.startsWith(old + "-")), "its magic box goes with it");
  assert.ok(files.some(n => n.startsWith(young + "-")), "the younger card's box stays");
  assert.equal((await call("POST", `/bin/restore?box=${old}`)).status, 400);
  await post(`/bin/restore?box=${young}`);
  assert.ok((await deskIds()).includes(young));
});

test("a board saved before the Bin starts with an empty one and every card as it was", async () => {
  const before = await saved();
  await board.restart(async () => {
    const state: Partial<BinServerSaved> = await saved();
    delete state.bin;
    await writeFile(path.join(board.data, "state.json"), JSON.stringify(state));
  });
  const after = await saved();
  assert.deepEqual(after.bin, []);
  assert.deepEqual(after.boxes, before.boxes);
  assert.equal((await binList()).cards.length, 0);
});

test("a card in the Bin across a restart stays out of every reading and the queue", async () => {
  const id = await make("Binned across a restart");
  await post(`/send?box=${id}`, "waiting message");
  await post(`/bin?box=${id}`);
  await board.restart();
  assert.ok(!(await deskIds()).includes(id));
  assert.ok(!(await phoneIds()).includes(id));
  assert.ok(!(await saved()).inbox.includes(id), "the restart re-queue skips it");
  assert.equal((await wait()).idle, true);
  assert.ok((await binList()).cards.some(c => c.id === id));
  await post(`/bin/restore?box=${id}`);
  assert.equal((await wait()).box, id, "restored, its message is handed out");
});
