// The create line of the board's log says what made the card: a page names its own
// part of the board in src= (a plain word or a few joined by commas), an agent's
// request logs as "agent" whatever it says of itself, and a page that says nothing
// plain logs as "page". Only the log line carries it: not the transcript row, not
// the answer. Over real HTTP on a copied board on free ports.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, readdir }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

let board: BoardFixture;
before(async () => { board = await startBoard(); });
after(async () => { if (board) await board.stop(); });

// a page's request has the page's headers (board.call); an agent's has none
async function page(query: string) {
  const r = await board.call("POST", "/create?project=facilitator" + query, "");
  assert.equal(r.status, 200, r.text);
  return JSON.parse(r.text) as { id: string };
}
async function agent(query: string, body = "") {
  const r = await fetch(board.origin + "/create?project=facilitator" + query, { method: "POST", body });
  assert.equal(r.status, 200);
  return (await r.json()) as { id: string };
}
async function createLines(id: string) {
  const text = (await Promise.all((await readdir(board.logs)).filter(n => n.startsWith("server-"))
    .map(n => readFile(path.join(board.logs, n), "utf8")))).join("");
  return text.split("\n").filter(Boolean).map(l => JSON.parse(l))
    .filter(l => l.kind === "create" && l.box === id) as Record<string, unknown>[];
}
async function createLine(id: string) {
  for (let i = 0; i < 40; i++) {
    const [line] = await createLines(id);
    if (line) return line;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("no create line for " + id);
}

test("a page's source is on the create line, and only there", async () => {
  const made = await page("&src=mac-plus");
  const line = await createLine(made.id);
  assert.equal(line.src, "mac-plus");
  assert.equal(line.box, made.id);
  assert.deepEqual(Object.keys(made).sort(), ["card", "id", "ok", "rev"], "the answer carries something new");
  const rows = (await readFile(path.join(board.data, "transcript.jsonl"), "utf8")).split("\n").filter(Boolean).map(l => JSON.parse(l));
  const row = rows.find(r => r.kind === "create" && r.box === made.id);
  assert.ok(row, "the transcript has no create row");
  assert.equal("src" in row, false, "the transcript row carries the source");
});

test("a request kept and sent again says why, how late and from where", async () => {
  const said = "phone-plus,resent=online,after=95s,pressed=facilitator,on=project,moved=1";
  const made = await page("&op=" + "a".repeat(32) + "&src=" + encodeURIComponent(said));
  const line = await createLine(made.id);
  assert.equal(line.src, said);
  assert.equal(line.op, "a".repeat(32), "the operation id left the line");
});

test("an agent's create logs as an agent's, with or without a source of its own", async () => {
  const plain = await agent("");
  assert.equal((await createLine(plain.id)).src, "agent");
  const claiming = await agent("&src=mac-plus", "A titled card");
  assert.equal((await createLine(claiming.id)).src, "agent", "an agent chose its own source");
});

test("a page that says nothing, or nothing plain, logs as a page", async () => {
  const none = await page("");
  assert.equal((await createLine(none.id)).src, "page");
  for (const bad of ["Mac Plus", "mac plus", "/Users/someone/project", "x".repeat(121), "-leading", "caps,Here", "a;b"]) {
    const made = await page("&src=" + encodeURIComponent(bad));
    assert.equal((await createLine(made.id)).src, "page", JSON.stringify(bad));
  }
  const longest = await page("&src=" + "a".repeat(120));
  assert.equal((await createLine(longest.id)).src, "a".repeat(120));
});

test("a request answered from its receipt makes no second card and no second line", async () => {
  const op = "b".repeat(32);
  const first = await page("&op=" + op + "&src=phone-plus");
  const again = await page("&op=" + op + "&src=phone-plus,resent=retry,after=3s,pressed=facilitator,on=facilitator,moved=0");
  assert.equal(again.id, first.id);
  assert.equal((await createLine(first.id)).src, "phone-plus");
  assert.equal((await createLines(first.id)).length, 1, "the replayed request wrote a second line");
});

test("every request the pages make for a new card names its part of the board", async () => {
  const root = path.resolve(__dirname, "..");
  const read = (name: string) => readFile(path.join(root, name), "utf8");
  for (const name of ["index.html", "m.html", "page.html"]) {
    const asks = (await read(name)).split("\n").filter(line => line.includes('"/create?project='));
    assert.ok(asks.length >= 1, `${name} asks for no new card`);
    for (const line of asks) assert.match(line, /src=|createSource/, `${name} asks for a card and does not say what for: ${line.trim()}`);
  }
  const mac = await read("index.html");
  for (const word of ['"mac-plus"', '"mac-key"', '"mac-section-plus"', '"mac-outline-plus"', "src=mac-small-card-key"])
    assert.ok(mac.includes(word), `the Mac board never says ${word}`);
  const phone = await read("m.html");
  for (const word of ['"phone-plus"', '"phone-key"', ",resent=", "pressed=", ",moved="])
    assert.ok(phone.includes(word), `the phone never says ${word}`);
  const typed = await read("page.html");
  for (const word of ["src=page-outline-plus", "src=page-section-plus", "src=page-key", "src=page-chat"])
    assert.ok(typed.includes(word), `the typed page never says ${word}`);
});
