const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { request: httpRequest }: typeof import("node:http") = require("node:http");
const { appendFile, copyFile, mkdtemp, readdir, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { appFolder, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");

let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
let fixtureDir: string;
let origin: string;
let port: number;
let serverOutput = "";

// One call on node:http, its whole answer read before it is handed back.
// Node's own fetch can throw an error no test can catch when an answer over
// 64 KiB is still arriving as the board closes the connection, which the
// board does after every answer (undici issue 5360).
function request(where: string, { method = "GET", body }: { method?: string; body?: string } = {}): Promise<ReplyVariantsResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(where, { method }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode, ok: res.statusCode! >= 200 && res.statusCode! < 300,
                                    headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

async function api(route: string, options: { method?: string; body?: string } = {}) {
  const response = await request(origin + route, options);
  const contentType = response.headers["content-type"] || "";
  return {
    status: response.status,
    contentType,
    body: contentType.includes("json") ? JSON.parse(response.text) : response.text,
  };
}

async function startServer() {
  serverOutput = "";
  child = spawn("python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { serverOutput += chunk; });
  child.stderr.on("data", chunk => { serverOutput += chunk; });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${serverOutput}`);
    try {
      if ((await request(origin + "/state")).ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`fixture server did not start:\n${serverOutput}`);
}

async function stopServer() {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
}

function box(board: BoardState, id = "m1"): BoardBox {
  return board.boxes.find(item => item.id === id)!;
}

before(async () => {
  fixtureDir = appFolder("facilitator-reply-variants-");
  port = await freePortPair();
  origin = `http://127.0.0.1:${port}`;
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const ported = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(ported, source, "test server port was not patched");
  // these cases are about reply variants, not the typing hold
  // (typing-hold.test.cjs), so a message sent here is free to go out at once
  const patched = ported.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, ported, "test server typing hold was not patched");
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require('./fixture-auth.cts').copyBridgeFiles(require('node:path').dirname(path.join(fixtureDir, "server.py")));
  await copyFile(path.join(ROOT, "card-markdown.js"), path.join(fixtureDir, "card-markdown.js"));
  await copyFile(path.join(ROOT, "card-tokens.css"), path.join(fixtureDir, "card-tokens.css"));
  await copyFile(path.join(ROOT, "card-logic.js"), path.join(fixtureDir, "card-logic.js"));
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "reply variants",
    items: [{
      id: "m1", bucket: "meta", title: "Variants", project: "facilitator",
      context: "Fresh seed\n\n---\n\nStill authored text",
    }, {
      id: "m2", bucket: "meta", title: "Legacy", project: "facilitator",
      context: "Second seed",
    }],
  }));
  await writeFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), [
    JSON.stringify({ ts: 9999999999999, kind: "agent", box: "m1", text: "Future compact\n---\nFuture full" }),
    JSON.stringify({ ts: 123, kind: "agent", box: "m1", text: "Equal compact one\n---\nEqual full one" }),
    JSON.stringify({ ts: 123, kind: "agent", box: "m1", text: "Equal compact two\n---\nEqual full two" }),
    JSON.stringify({ kind: "agent", box: "m1", text: "Missing compact\n---\nMissing full" }),
    JSON.stringify({ ts: "not-a-time", kind: "agent", box: "m1", text: "Malformed compact\n---\nMalformed full" }),
    JSON.stringify({ ts: 124, kind: "user", box: "m1", text: "Old question" }),
  ].join("\n") + "\n");
  await startServer();
});

after(async () => {
  await stopServer();
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

test("reply migration distinguishes explicit state and uses one durable transcript boundary", async () => {
  let state = await api("/state");
  assert.equal(state.status, 200);
  const freshText = "Fresh seed\n\n---\n\nStill authored text";
  assert.equal(box(state.body).reply, freshText);
  assert.equal(box(state.body).replyFull, freshText);
  assert.equal(box(state.body).replyShort, freshText,
    "fresh explicit seed data was mistaken for a legacy reply");

  let saved: { boxes: any[]; [field: string]: any } = JSON.parse(await readFile(path.join(dataOf(fixtureDir), "state.json"), "utf8"));
  assert.equal(saved.reply_variants_version, 1);
  assert.equal(saved.transcript_reply_variants_version, 1);
  assert.equal("reply_variants_migrated_at" in saved, false);

  // These old-shaped rows are physically after the schema marker. Their
  // timestamps repeat every hostile shape above, but none may be legacy-split.
  await appendFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), [
    JSON.stringify({ ts: 9999999999999, kind: "agent", box: "m1", text: "Post future\n---\nKept future" }),
    JSON.stringify({ ts: 123, kind: "agent", box: "m1", text: "Post equal\n---\nKept equal" }),
    JSON.stringify({ kind: "agent", box: "m1", text: "Post missing\n---\nKept missing" }),
    JSON.stringify({ ts: "not-a-time", kind: "agent", box: "m1", text: "Post malformed\n---\nKept malformed" }),
  ].join("\n") + "\n");

  const firstThread = await api("/thread?box=m1&n=30");
  const before: ThreadMessage[] = firstThread.body.messages.slice(0, 5);
  assert.deepEqual(before.map(message => [message.replyShort, message.text]), [
    ["Future compact", "Future full"],
    ["Equal compact one", "Equal full one"],
    ["Equal compact two", "Equal full two"],
    ["Missing compact", "Missing full"],
    ["Malformed compact", "Malformed full"],
  ]);
  const afterBoundary: ThreadMessage[] = firstThread.body.messages.slice(-4);
  assert.deepEqual(afterBoundary.map(message => message.text), [
    "Post future\n---\nKept future",
    "Post equal\n---\nKept equal",
    "Post missing\n---\nKept missing",
    "Post malformed\n---\nKept malformed",
  ], "a post-boundary row was split by its timestamp");
  assert.ok(afterBoundary.every(message => !("replyShort" in message) && !("replyFull" in message)),
    "a post-boundary row has no different small-card version and its full words are sent once, as text");
  assert.deepEqual((await api("/thread?box=m1&n=30")).body, firstThread.body,
    "repeated reads changed the compatibility result");

  // Recreate the two state shapes the top-level marker cannot distinguish:
  // one box already has explicit fields, and one is genuinely legacy.
  await stopServer();
  saved = JSON.parse(await readFile(path.join(dataOf(fixtureDir), "state.json"), "utf8"));
  delete saved.reply_variants_version;
  saved.reply_variants_migrated_at = 123;
  const explicit = saved.boxes.find(item => item.id === "m1");
  explicit.reply = "conflicting legacy shim";
  explicit.reply_full = "Explicit full\n---\nkept";
  explicit.reply_short = "Explicit short";
  const legacy = saved.boxes.find(item => item.id === "m2");
  legacy.reply = "Legacy compact\n---\nLegacy full";
  delete legacy.reply_full;
  delete legacy.reply_short;
  await writeFile(path.join(dataOf(fixtureDir), "state.json"), JSON.stringify(saved, null, 1));
  await startServer();

  state = await api("/state");
  assert.equal(box(state.body).replyFull, "Explicit full\n---\nkept");
  assert.equal(box(state.body).replyShort, "Explicit short");
  assert.equal(box(state.body, "m2").replyFull, "Legacy full");
  assert.equal(box(state.body, "m2").replyShort, "Legacy compact");

  // Two complete restarts prove explicit full text is never parsed again.
  for (let restart = 0; restart < 2; restart++) {
    await stopServer();
    await startServer();
    state = await api("/state");
    assert.equal(box(state.body).replyFull, "Explicit full\n---\nkept");
    assert.equal(box(state.body).replyShort, "Explicit short");
    assert.equal(box(state.body, "m2").replyFull, "Legacy full");
    assert.equal(box(state.body, "m2").replyShort, "Legacy compact");
  }
  assert.deepEqual((await api("/thread?box=m1&n=30")).body, firstThread.body,
    "restart moved the transcript schema boundary");

  const rows = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8"))
    .trim().split("\n").map(line => JSON.parse(line));
  const markers = rows.filter(row => row.kind === "schema" &&
    row.schema === "reply_variants" && row.version === 1);
  assert.equal(markers.length, 1, "migration appended more than one schema boundary");
});

test("new explicit variants keep authored horizontal rules in full text", async () => {
  const full = "Before\n\n---\n\nAfter";
  let result = await api("/reply?box=m1&short=Compact%20answer", {
    method: "POST", body: full,
  });
  assert.equal(result.status, 200);
  let state = await api("/state");
  assert.equal(box(state.body).replyFull, full);
  assert.equal(box(state.body).replyShort, "Compact answer");

  const thread = await api("/thread?box=m1&n=10");
  const newest = thread.body.messages.at(-1);
  assert.equal(newest.text, full);
  assert.equal("replyFull" in newest, false);
  assert.equal(newest.replyShort, "Compact answer");

  result = await api("/reply?box=m1", { method: "POST", body: "A\n---\nB" });
  assert.equal(result.status, 200);
  state = await api("/state");
  assert.equal(box(state.body).replyFull, "A\n---\nB");
  assert.equal(box(state.body).replyShort, "A\n---\nB");

  await stopServer();
  await startServer();
  state = await api("/state");
  assert.equal(box(state.body).replyFull, "A\n---\nB");
  assert.equal(box(state.body).replyShort, "A\n---\nB",
    "versioned state was parsed as legacy data on restart");

  // and the rule of three hyphens is still whole after that restart, in the
  // thread and in the history the card's arrows walk, since each reply is saved
  // once and nothing is split on the way back in
  const again = (await api("/thread?box=m1&n=10")).body.messages.filter((message: ThreadMessage) => message.kind === "agent").slice(-2);
  assert.deepEqual(again.map((message: ThreadMessage) => message.text), [full, "A\n---\nB"]);
  assert.equal(again[0].replyShort, "Compact answer");
  assert.ok(again.every((message: ThreadMessage) => !("replyFull" in message)));
  assert.equal("replyShort" in again[1], false, "a small-card version equal to the words was sent again");
  const older = (await api("/history?box=m1")).body.replies;
  assert.equal(older.at(-1), full, "the rule of three hyphens was split in the card's history");
});

test("small-card cap measures the explicit compact variant", async () => {
  let result = await api("/send?box=m1&via=mini", { method: "POST", body: "Mini question" });
  assert.equal(result.status, 200);
  const delivery = await api("/wait?project=facilitator&timeout=1&agent=test");
  assert.equal(delivery.body.box, "m1");
  result = await api(`/ack?project=facilitator&token=${delivery.body.ack}`, { method: "POST" });
  assert.equal(result.status, 200);
  const longFull = Array.from({ length: 120 }, (_, index) => `word${index}`).join(" ");
  result = await api("/reply?box=m1&short=Brief%20result", { method: "POST", body: longFull });
  assert.equal(result.status, 200);
  const state = await api("/state");
  assert.equal(box(state.body).replyFull, longFull);
  assert.equal(box(state.body).replyShort, "Brief result");
});

test("real server exposes the shared renderer", async () => {
  const result = await api("/card-markdown.js");
  assert.equal(result.status, 200);
  assert.match(result.contentType, /application\/javascript/);
  assert.match(result.body, /safeImageTarget/);
});

test("real server serves the shared card files and both pages load them", async () => {
  for (const [route, type, mark] of [
    ["/card-tokens.css", /^text\/css/, /\.cardmd\{overflow-wrap:anywhere\}/],
    ["/card-logic.js", /^application\/javascript/, /function cardState\(b\)\{/],
  ] satisfies [string, RegExp, RegExp][]) {
    const result = await api(route);
    assert.equal(result.status, 200, route);
    assert.match(result.contentType, type, route);
    assert.match(result.body, mark, route);
  }
  for (const name of ["index.html", "m.html"]) {
    const source = await readFile(path.join(ROOT, name), "utf8");
    assert.match(source, /<link rel="stylesheet" href="\/card-tokens\.css">/, `${name} does not load card-tokens.css`);
    assert.match(source, /<script src="\/card-markdown\.js"><\/script>\n<script src="\/card-logic\.js"><\/script>/,
      `${name} does not load card-logic.js right after card-markdown.js`);
  }
});

// what the board's own files hold, read back whole
const statePath = () => path.join(dataOf(fixtureDir), "state.json");
const transcriptPath = () => path.join(dataOf(fixtureDir), "transcript.jsonl");
const savedBoard = async (): Promise<{ boxes: any[]; bin?: any[]; [field: string]: any }> =>
  JSON.parse(await readFile(statePath(), "utf8"));
const copiesOfState = async () =>
  (await readdir(dataOf(fixtureDir))).filter(name => name.startsWith("state.json.bak-")).sort();
const savedCard = async (id: string) => (await savedBoard()).boxes.find(item => item.id === id)!;
// the agent rows of one card as the transcript file holds them, newest last
const agentRows = async (id: string) => (await readFile(transcriptPath(), "utf8"))
  .split("\n").filter(Boolean).map(line => JSON.parse(line))
  .filter(row => row.kind === "agent" && row.box === id);

test("a reply is saved once", async () => {
  // this board began from its seed and its cards held no copy to drop
  assert.deepEqual(await copiesOfState(), [], "a board with nothing to trim kept a copy of state.json");
  const words = "Saved once\n\n---\n\nWith a rule of three hyphens";
  const result = await api("/reply?box=m2", { method: "POST", body: words });
  assert.equal(result.status, 200);

  // the card keeps the words in one field
  const card = await savedCard("m2");
  assert.equal(card.reply_full, words);
  assert.equal("reply" in card, false, "the card kept a second copy of the reply");
  assert.equal("reply_short" in card, false, "the card kept a third copy of the reply");

  // the message log line keeps them once, in text, with the format mark
  const line = (await agentRows("m2")).at(-1);
  assert.equal(line.text, words);
  assert.equal(line.reply_variants_version, 1);
  assert.equal("reply_full" in line, false, "the log line kept a second copy of the reply");
  assert.equal("reply_short" in line, false, "the log line kept a third copy of the reply");

  // every page still reads all three fields, each the whole words
  const shown = box((await api("/state")).body, "m2");
  assert.equal(shown.reply, words);
  assert.equal(shown.replyFull, words);
  assert.equal(shown.replyShort, words);

  // an agent reading the card's messages gets each reply once
  const newest = (await api("/thread?box=m2&n=10")).body.messages.at(-1);
  assert.equal(newest.kind, "agent");
  assert.equal(newest.text, words);
  assert.equal("replyFull" in newest, false, "the thread sent the reply a second time");
  assert.equal("replyShort" in newest, false, "the thread sent the reply a third time");

  // and the words are still one copy after a restart
  await stopServer();
  await startServer();
  const back = await savedCard("m2");
  assert.equal(back.reply_full, words);
  assert.equal("reply" in back || "reply_short" in back, false, "the start gave the card its copies back");
  assert.equal(box((await api("/state")).body, "m2").replyShort, words);
});

test("a different, an equal and an empty small-card version", async () => {
  // a different one is kept beside the full words, on the card and on the line
  const full = "Full words with a rule\n---\nbelow it";
  let result = await api("/reply?box=m1&short=Different%20small%20words", { method: "POST", body: full });
  assert.equal(result.status, 200);
  let card = await savedCard("m1");
  assert.equal(card.reply_full, full);
  assert.equal(card.reply_short, "Different small words");
  assert.equal("reply" in card, false);
  let line = (await agentRows("m1")).at(-1);
  assert.equal(line.text, full);
  assert.equal(line.reply_short, "Different small words");
  assert.equal("reply_full" in line, false);
  let shown = box((await api("/state")).body);
  assert.equal(shown.replyFull, full);
  assert.equal(shown.replyShort, "Different small words");
  let newest = (await api("/thread?box=m1&n=10")).body.messages.at(-1);
  assert.equal(newest.text, full);
  assert.equal(newest.replyShort, "Different small words");
  assert.equal("replyFull" in newest, false);

  // one equal to the full words keeps nothing extra
  result = await api("/reply?box=m1&short=Same%20words", { method: "POST", body: "Same words" });
  assert.equal(result.status, 200);
  card = await savedCard("m1");
  assert.equal(card.reply_full, "Same words");
  assert.equal("reply_short" in card, false, "a small-card version equal to the words was kept");
  assert.equal("reply" in card, false);
  line = (await agentRows("m1")).at(-1);
  assert.equal(line.text, "Same words");
  assert.equal("reply_short" in line, false, "a small-card version equal to the words was logged");
  shown = box((await api("/state")).body);
  assert.equal(shown.replyFull, "Same words");
  assert.equal(shown.replyShort, "Same words");
  newest = (await api("/thread?box=m1&n=10")).body.messages.at(-1);
  assert.equal(newest.text, "Same words");
  assert.equal("replyShort" in newest, false);

  // an empty one is a different one: it stays "", the way it does today
  result = await api("/reply?box=m1&short=", { method: "POST", body: "Words with an empty small card" });
  assert.equal(result.status, 200);
  card = await savedCard("m1");
  assert.equal(card.reply_full, "Words with an empty small card");
  assert.equal(card.reply_short, "", "an empty small-card version was dropped");
  line = (await agentRows("m1")).at(-1);
  assert.equal(line.text, "Words with an empty small card");
  assert.equal(line.reply_short, "", "an empty small-card version was left off the log line");
  shown = box((await api("/state")).body);
  assert.equal(shown.replyFull, "Words with an empty small card");
  assert.equal(shown.replyShort, "");
  newest = (await api("/thread?box=m1&n=10")).body.messages.at(-1);
  assert.equal(newest.text, "Words with an empty small card");
  assert.equal(newest.replyShort, "");

  // and each of the three survives a restart as it was
  await stopServer();
  await startServer();
  card = await savedCard("m1");
  assert.equal(card.reply_short, "");
  assert.equal(box((await api("/state")).body).replyShort, "");
});

test("cards saved in the old shape are trimmed with nothing lost, and one copy is kept", async () => {
  await stopServer();
  const board = await savedBoard();
  const marker = board.boxes.find(item => item.id === "m2")!;
  const card = (id: string, fields: Record<string, any>) => ({
    id, bucket: "meta", title: `Old shape ${id}`, pending: [], done: false, docked: false,
    replies: 0, project: marker.project, ...fields,
  });
  const rule = "Words with a rule\n---\nbelow it";
  // three fields on every card, the way every board saved them until now
  const old = [
    card("m3", { reply: rule, reply_full: rule, reply_short: rule }),
    card("m4", { reply: "Different full", reply_full: "Different full", reply_short: "A different small version" }),
    card("m5", { reply: "Empty small card", reply_full: "Empty small card", reply_short: "" }),
    // a card whose only words are in reply, as an older helper left it
    card("m6", { reply: "Only reply words\n---\nkept whole" }),
  ];
  const binned = card("m7", { reply: "Words of a card in the Bin\n---\nbelow", reply_full: "Words of a card in the Bin\n---\nbelow",
                              reply_short: "Words of a card in the Bin\n---\nbelow" });
  board.boxes.push(...old);
  board.bin = [{ card: binned, ts: Date.now() / 1000, at: board.boxes.length }];
  assert.ok(board.reply_variants_version >= 1);
  delete board.reply_copies_version;
  await writeFile(statePath(), JSON.stringify(board, null, 1));
  const written = await readFile(statePath());
  const copiesBefore = await copiesOfState();

  // the words a page was given before this change, worked out from the fixture
  const fixture = [...old, binned];
  const words = (item: any) => {
    const full = item.reply_full ?? item.reply;
    return { reply: full, replyFull: full, replyShort: item.reply_short ?? full };
  };
  // the old rows of two of them, written as every board wrote them until now
  const afterMarker = (id: string, full: string, short: string) => JSON.stringify({
    ts: 200, kind: "agent", box: id, text: full, reply_full: full, reply_short: short, reply_variants_version: 1 });
  await appendFile(transcriptPath(), [
    afterMarker("m3", rule, rule),
    afterMarker("m4", "Different full", "A different small version"),
  ].join("\n") + "\n");

  const readings = async () => {
    const shown = (await api("/state")).body;
    const out: Record<string, unknown> = {};
    for (const item of fixture) {
      const found = shown.boxes.find((candidate: any) => candidate.id === item.id);
      if (found) out[item.id] = { reply: found.reply, replyFull: found.replyFull, replyShort: found.replyShort };
    }
    return out;
  };
  const expected: Record<string, unknown> = {};
  for (const item of old) expected[item.id] = words(item);

  await startServer();

  // the saved cards hold each reply once; a small-card version only where one
  // differs (an empty one included); the Bin's card too
  const trimmed = await savedBoard();
  assert.equal(trimmed.reply_copies_version, 1);
  const inBin = trimmed.bin!.find(entry => entry.card.id === "m7")!.card;
  for (const item of [...trimmed.boxes.filter(entry => ["m3", "m4", "m5", "m6"].includes(entry.id)), inBin]) {
    assert.equal("reply" in item, false, `${item.id} kept a second copy of its reply`);
  }
  const savedOf = (id: string) => trimmed.boxes.find(entry => entry.id === id)!;
  assert.equal(savedOf("m3").reply_full, rule);
  assert.equal("reply_short" in savedOf("m3"), false);
  assert.equal(savedOf("m4").reply_full, "Different full");
  assert.equal(savedOf("m4").reply_short, "A different small version");
  assert.equal(savedOf("m5").reply_full, "Empty small card");
  assert.equal(savedOf("m5").reply_short, "");
  assert.equal(savedOf("m6").reply_full, "Only reply words\n---\nkept whole");
  assert.equal("reply_short" in savedOf("m6"), false);
  assert.equal(inBin.reply_full, "Words of a card in the Bin\n---\nbelow");
  assert.equal("reply_short" in inBin, false);

  // exactly one new copy of state.json, whole, with the bytes that were there
  const copies = await copiesOfState();
  assert.equal(copies.length, copiesBefore.length + 1, "the first start did not keep exactly one copy of state.json");
  const kept = copies.find(name => !copiesBefore.includes(name))!;
  assert.ok((await readFile(path.join(dataOf(fixtureDir), kept))).equals(written),
    "the copy is not the file as it stood before the trim");

  // every page reads the words it read before, on every card
  assert.deepEqual(await readings(), expected);
  const threadOf = async (id: string) => (await api(`/thread?box=${id}&n=10`)).body.messages.at(-1);
  const plainRow = await threadOf("m3");
  assert.equal(plainRow.text, rule);
  assert.equal("replyShort" in plainRow, false);
  assert.equal("replyFull" in plainRow, false);
  const differentRow = await threadOf("m4");
  assert.equal(differentRow.text, "Different full");
  assert.equal(differentRow.replyShort, "A different small version");
  assert.equal("replyFull" in differentRow, false);

  // the phone's reading says the same words (the full ones it shows)
  const phone = await api("/m/state");
  assert.equal(phone.status, 200);
  for (const id of ["m3", "m4", "m5", "m6"]) {
    const found = phone.body.boxes.find((candidate: any) => candidate.id === id);
    assert.equal(found.replyFull, (expected[id] as any).replyFull, `the phone reads other words on ${id}`);
  }

  // two restarts: the same cards, the same words, and no second copy
  const before = JSON.stringify(trimmed.boxes.filter(entry => ["m3", "m4", "m5", "m6"].includes(entry.id)));
  for (let restart = 0; restart < 2; restart++) {
    await stopServer();
    await startServer();
    const again = await savedBoard();
    assert.equal(JSON.stringify(again.boxes.filter(entry => ["m3", "m4", "m5", "m6"].includes(entry.id))), before,
      "a restart changed a saved card");
    assert.equal(again.reply_copies_version, 1);
    assert.deepEqual(await readings(), expected);
    assert.deepEqual(await copiesOfState(), copies, "a restart kept another copy of state.json");
  }

  // a card from the Bin comes back with its words
  const restored = await api("/bin/restore?box=m7", { method: "POST" });
  assert.equal(restored.status, 200);
  const back = box((await api("/state")).body, "m7");
  assert.equal(back.reply, "Words of a card in the Bin\n---\nbelow");
  assert.equal(back.replyFull, "Words of a card in the Bin\n---\nbelow");
  assert.equal(back.replyShort, "Words of a card in the Bin\n---\nbelow");
  assert.deepEqual(await copiesOfState(), copies);
});

test("a board with nothing to trim keeps no copy of state.json", async () => {
  // a new board, and one already trimmed, hold no card with a copy to drop
  await stopServer();
  const board = await savedBoard();
  delete board.reply_copies_version;
  for (const item of board.boxes) assert.equal("reply" in item, false);
  await writeFile(statePath(), JSON.stringify(board, null, 1));
  const copiesBefore = await copiesOfState();
  await startServer();
  assert.equal((await savedBoard()).reply_copies_version, 1);
  assert.deepEqual(await copiesOfState(), copiesBefore, "a copy was kept where no card held a copy to drop");
});

test("a line that carries the format version is never split, even before the marker", async () => {
  await stopServer();
  const lines = (await readFile(transcriptPath(), "utf8")).split("\n").filter(Boolean);
  const at = lines.findIndex(line => {
    const row = JSON.parse(line);
    return row.kind === "schema" && row.schema === "reply_variants" && row.version === 1;
  });
  assert.ok(at > 0, "the schema marker is not in the transcript");
  const words = "Top\n---\nBottom";
  // as if the log file had been replaced while the board ran: the line stands
  // above the marker, carries its words in text alone and says its format
  lines.splice(at, 0, JSON.stringify({ kind: "agent", box: "m2", text: words, reply_variants_version: 1 }));
  await writeFile(transcriptPath(), lines.join("\n") + "\n");
  await startServer();

  const row = (await api("/thread?box=m2&n=50")).body.messages.find((message: ThreadMessage) => message.text === words);
  assert.ok(row, "the line was split at its line of three hyphens");
  assert.equal("replyShort" in row, false, "the line gave a small-card version it never had");
  assert.equal("replyFull" in row, false);

  // a line of the old shape above the marker is still split, as it always was
  assert.equal((await api("/thread?box=m1&n=60")).body.messages.some((message: ThreadMessage) => message.text === "Future full"), true);

  // the card's history lists the line whole once a newer reply is on the card
  const reply = await api("/reply?box=m2", { method: "POST", body: "A newer reply" });
  assert.equal(reply.status, 200);
  const older = (await api("/history?box=m2")).body.replies;
  assert.ok(older.includes(words), "the card's history split the line at its line of three hyphens");
  assert.equal(older.includes("Bottom"), false);
});
