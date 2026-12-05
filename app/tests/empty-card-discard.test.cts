// POST /discard, the board's side of a new card left empty: a card a page made
// by hand and the reader left with nothing typed is deleted for good (not to the
// Bin) through the removal an empty close ends in. The page judges the title and
// the box; the board judges the rest, and a card that holds anything is answered
// "kept" and left exactly as it was, where /close would have marked it done.
// Over real HTTP on a copied board on free ports.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

// the typing hold is one second here, so the cases about typing do not wait long
async function shortTypingHold({ app }: BoardFixtureFolders) {
  const file = path.join(app, "server.py");
  const source = await readFile(file, "utf8");
  const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 1.0");
  assert.notEqual(patched, source, "test server typing hold was not patched");
  await writeFile(file, patched);
}

let board: BoardFixture;
before(async () => { board = await startBoard({ prepare: shortTypingHold }); });
after(async () => { if (board) await board.stop(); });

async function call(method: string, route: string, body?: string) {
  const r = await board.call(method, route, body);
  let json: any;
  try { json = JSON.parse(r.text); } catch { json = r.text; }
  return { status: r.status, body: json };
}
async function post(route: string, body = "") {
  const r = await call("POST", route, body);
  assert.equal(r.status, 200, `${route}: ${JSON.stringify(r.body)}`);
  return r.body;
}
// the card as the page's own create makes it: nameless, with the page's headers
const made = async () => (await post("/create?project=facilitator")).id as string;
const boxes = async () => (await call("GET", "/state")).body.boxes as { id: string; title: string; done: boolean }[];
const phoneIds = async () => ((await call("GET", "/m/state")).body.boxes as { id: string }[]).map(b => b.id);
const saved = async () => JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
const present = async (id: string) => (await boxes()).some(b => b.id === id);
const binned = async () => ((await call("GET", "/bin")).body.cards as { id: string }[]).map(c => c.id);
const asked = async (id: string) => (await post(`/discard?box=${id}`)).action as string;

test("a card left nameless and empty is deleted for good, not binned", async () => {
  const id = await made();
  assert.ok(await present(id));
  assert.equal(await asked(id), "deleted");
  assert.equal(await present(id), false, "the Mac board still reads it");
  assert.equal((await phoneIds()).includes(id), false, "the phone still reads it");
  assert.equal((await binned()).includes(id), false, "it went to the Bin");
  assert.equal((await saved()).boxes.some((b: { id: string }) => b.id === id), false, "the file still holds it");
  assert.equal((await saved()).bin?.some((e: { card: { id: string } }) => e.card.id === id) || false, false);
  // the number is not given out again
  const next = await made();
  assert.notEqual(next, id);
  assert.equal(await asked(next), "deleted");
});

test("the board's made-up name does not count as a title the reader typed", async () => {
  const id = await made();
  const named = (await post(`/title?box=${id}`)).title as string;   // naming walked away from
  assert.ok(named, "no made-up name was handed out");
  assert.equal(await asked(id), "deleted");
  assert.equal(await present(id), false);
});

test("a title is kept, whoever typed it", async () => {
  const id = await made();
  await post(`/title?box=${id}`, "A name typed by hand");
  assert.equal(await asked(id), "kept");
  const box = (await boxes()).find(b => b.id === id)!;
  assert.equal(box.title, "A name typed by hand");
  assert.equal(box.done, false, "it was closed to done");
  // a card an agent titled when it made it is the same
  const byAgent = (await post("/create?project=facilitator", "Made by an agent")).id as string;
  assert.equal(await asked(byAgent), "kept");
  assert.ok(await present(byAgent));
});

test("a card with a message on it is kept, and left as it is", async () => {
  const id = await made();
  await post(`/send?box=${id}`, "a question");
  assert.equal(await asked(id), "kept");
  const box = (await boxes()).find(b => b.id === id)!;
  assert.equal(box.done, false, "a discard closed it to done");
  assert.equal((await post(`/discard?box=${id}`)).action, "kept", "asked twice it is still kept");
});

test("a reminder waiting on the card keeps it", async () => {
  const id = await made();
  const later = new Date(Date.now() + 2 * 86400000);
  const at = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, "0")}-${String(later.getDate()).padStart(2, "0")}T09:00`;
  const set = await fetch(board.origin + `/schedule?box=${id}`, {
    method: "POST", headers: board.keyed(),
    body: JSON.stringify({ text: "look at this again", at }),
  });
  assert.equal(set.status, 200, await set.text());
  assert.equal(await asked(id), "kept");
  assert.ok(await present(id));
});

test("a card that is gone, in the Bin, or not a meta card is not deleted", async () => {
  const vanished = await made();
  assert.equal(await asked(vanished), "deleted");
  const again = await call("POST", `/discard?box=${vanished}`);
  assert.equal(again.status, 200);
  assert.equal(again.body.action, "gone");
  assert.equal((await call("POST", "/discard?box=nope")).body.action, "gone");

  const binnedId = await made();
  await post(`/bin?box=${binnedId}`);
  assert.equal(await asked(binnedId), "gone", "a card in the Bin is not on the board to discard");
  assert.ok((await binned()).includes(binnedId), "the Bin lost the card");

  assert.equal(await asked("1.1"), "kept", "a card that is not a meta card was deleted");
  assert.ok(await present("1.1"));
});

const agentKeyed = (route: string, body = "") => fetch(board.origin + route, { method: "POST", headers: board.keyed(), body });
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test("typing ever reported on the card, from any page, keeps it past the typing hold and a restart", async () => {
  const rev = async () => (await call("GET", "/state")).body.rev as number;
  const id = await made();
  const before = await rev();
  await post(`/typing?box=${id}`);                 // words or a name being typed in on another device
  assert.equal(await asked(id), "kept");
  await sleep(1200);                                // the hold is one second here: a pause in the typing
  assert.equal(await asked(id), "kept", "the card went when the typing hold ran out");
  const marked = await rev();
  assert.equal(marked, before + 1, "the first report is one save");
  await post(`/typing?box=${id}`);
  await post(`/typing?box=${id}`);
  assert.equal(await rev(), marked, "a later report saved again");
  assert.equal(JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8")).boxes
    .find((b: { id: string }) => b.id === id).typed, true, "the mark is not in the file");
  await board.restart();                            // the typing clock is memory only; the mark is not
  assert.equal(await asked(id), "kept", "the card went with the restart");
  assert.ok(await present(id));
  const quiet = await made();                       // a card nobody typed in still goes
  assert.equal(await asked(quiet), "deleted");
});

test("a report on a card an agent made marks nothing and saves nothing", async () => {
  const byAgent = (await (await agentKeyed("/create?project=facilitator")).json()).id as string;
  const before = (await call("GET", "/state")).body.rev;
  await post(`/typing?box=${byAgent}`);
  assert.equal((await call("GET", "/state")).body.rev, before);
  assert.equal((await call("POST", "/typing?box=nope")).status, 400);
});

test("a card holding a magic box is kept, with or without widget messages", async () => {
  const id = await made();
  await post(`/magic?box=${id}&kind=text`, "what the box shows");
  assert.equal(await asked(id), "kept");
  assert.ok(await present(id));
  const closed = await made();
  await post(`/magic?box=${closed}&kind=text`, "shown, then put away");
  await post(`/magic/close?box=${closed}`);
  assert.equal(await asked(closed), "kept", "a closed magic box keeps what it holds");
});

test("a card an agent has touched is kept: its context strip, a link, its worktree", async () => {
  const withContext = await made();
  assert.equal((await agentKeyed(`/context?box=${withContext}`, "two lines of context")).status, 200);
  assert.equal(await asked(withContext), "kept", "an agent's context strip");
  const from = await made(), to = await made();
  assert.equal((await agentKeyed(`/link?from=${from}&to=${to}`)).status, 200);
  assert.equal(await asked(from), "kept", "a link from the card");
  assert.equal(await asked(to), "kept", "a link to the card");
});

test("only a card a page made is removed: an agent's nameless card and one from before the mark stay", async () => {
  const byAgent = (await (await agentKeyed("/create?project=facilitator")).json()).id as string;
  assert.equal(await asked(byAgent), "kept", "an agent's nameless card was deleted when a page asked");
  const byPage = await made();
  const old = await made();
  const file = path.join(board.data, "state.json");
  let state = JSON.parse(await readFile(file, "utf8"));
  assert.equal(state.boxes.find((b: { id: string }) => b.id === byPage).by_hand, true, "a page's card is not marked");
  assert.equal(state.boxes.find((b: { id: string }) => b.id === byAgent).by_hand, undefined, "an agent's card is marked");
  // a card made before the mark existed has none
  await board.restart(async () => {
    state = JSON.parse(await readFile(file, "utf8"));
    delete state.boxes.find((b: { id: string }) => b.id === old).by_hand;
    await writeFile(file, JSON.stringify(state));
  });
  assert.equal(await asked(old), "kept", "a card made before the mark was deleted");
  assert.ok(await present(old));
  assert.equal(await asked(byPage), "deleted", "the marked card did not survive the restart");
});

test("the pages ask for /discard and never reach for the destructive /delete", async () => {
  const root = path.resolve(__dirname, "..");
  for (const name of ["index.html", "m.html", "card-logic.js"]) {
    const source = await readFile(path.join(root, name), "utf8");
    assert.equal(source.includes("/delete?box="), false, `${name} reaches /delete`);
  }
  const logic = await readFile(path.join(root, "card-logic.js"), "utf8");
  assert.ok(logic.includes('"/discard?box="'), "card-logic.js does not ask for /discard");
});
