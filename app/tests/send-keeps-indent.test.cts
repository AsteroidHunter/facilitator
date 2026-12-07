// A message that opens with indented code keeps that indent: POST /send cuts
// the blank lines before the first line and the whitespace after the last, and
// nothing else, so four spaces on the first line arrive as a block of code. It
// is the same from the Mac board's page, from an agent and from the phone's
// door; a message of nothing but whitespace is refused as it always was, and
// an agent's reply is cut at both ends as it always was. The board is the
// fixture copy on a free port with a phone password; every card and message is
// invented. No browser is started.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { request }: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const PASS = "indent-fixture-pass-7";
const SEED = { title: "indent board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "7", bucket: "now", title: "Card the Mac page types on", project: "facilitator" },
  { id: "8", bucket: "now", title: "Card the phone types on", project: "orchard" },
  { id: "9", bucket: "now", title: "Card an agent writes on", project: "pastureland" },
] };

let board: BoardFixture & { phoneCookie?: string };
before(async () => {
  board = await startBoard({ seed: SEED, prepare: async ({ app }) => {
    execFileSync(PYTHON, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
  } });
});
after(async () => { if (board) await board.stop(); });

// an agent's request: no browser headers, as curl and the scripts send
async function agent(route: string, body: string) {
  const response = await fetch(board.origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}
// the phone, signed in through its own door on the port above the board's
async function phone(route: string, body: string) {
  const bridge = board.port + 1, origin = `http://127.0.0.1:${bridge}`;
  const call = (where: string, bytes: string, headers: Record<string, string>) => new Promise<BoardRequestAnswer>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: bridge, method: "POST", path: where,
      headers: { Host: `127.0.0.1:${bridge}`, Origin: origin, ...headers } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end(bytes);
  });
  if (!board.phoneCookie) {
    const login = await call("/auth/login", JSON.stringify({ password: PASS }), {});
    assert.equal(login.status, 200, login.text);
    board.phoneCookie = login.headers["set-cookie"]![0].split(";")[0];
  }
  const r = await call(route, body, { Cookie: board.phoneCookie });
  return { status: r.status, body: JSON.parse(r.text) };
}
async function stored(box: string) {
  const state: { boxes: { id: string; pending: { text: string }[]; reply_full?: string }[] } =
    JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
  return state.boxes.find(b => b.id === box)!;
}
const kept = async (box: string) => (await stored(box)).pending.map(m => m.text);
const shown = async (box: string) =>
  (await (await fetch(board.origin + "/state")).json() as BoardState).boxes.find(b => b.id === box)!.pendingTexts;
const written = async (box: string) => (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line))
  .filter(row => row.box === box && row.kind === "user").map(row => row.text);

test("a message opening with an indent keeps it, from the Mac page, an agent and the phone", async () => {
  const code = "    four spaces\n    and the next line";
  assert.equal((await board.say("7", code)).status, 200);
  assert.equal((await agent("/send?box=9", code)).status, 200);
  assert.equal((await phone("/send?box=8", code)).status, 200);
  for (const box of ["7", "8", "9"]) {
    assert.deepEqual(await kept(box), [code], `box ${box}: the saved message lost its first line's indent`);
    assert.deepEqual(await shown(box), [code], `box ${box}: the board's reading lost its first line's indent`);
    assert.deepEqual(await written(box), [code], `box ${box}: the transcript lost its first line's indent`);
  }
});

test("only the blank lines before the words and the whitespace after them are cut", async () => {
  const cases: [string, string][] = [
    ["\n \n\t\n    code\n      deeper  \n\n  \n", "    code\n      deeper"],
    ["\r\n  \r\n  two spaces\r\n", "  two spaces"],
    ["\ttabbed\t ", "\ttabbed"],
    ["plain words  \n", "plain words"],
    ["  one\n\n\n  two", "  one\n\n\n  two"],
  ];
  for (const [sent, want] of cases) {
    assert.equal((await board.say("7", sent)).status, 200, JSON.stringify(sent));
    assert.equal((await kept("7")).at(-1), want, JSON.stringify(sent));
  }
});

test("a message of nothing but whitespace is still refused, and nothing is saved", async () => {
  const before = await kept("7");
  for (const sent of ["", " ", "\n", "  \n\t \r\n  ", "  \n"]) {
    const said = await board.say("7", sent);
    assert.equal(said.status, 400, JSON.stringify(sent));
    assert.deepEqual(said.body, { error: "bad box or empty text" }, JSON.stringify(sent));
  }
  assert.deepEqual(await kept("7"), before);
});

test("an agent's reply is cut at both ends as it always was", async () => {
  const said = await agent("/reply?box=9", "\n  an invented reply, indented  \n\n");
  assert.equal(said.status, 200, JSON.stringify(said.body));
  assert.equal((await stored("9")).reply_full, "an invented reply, indented");
});
