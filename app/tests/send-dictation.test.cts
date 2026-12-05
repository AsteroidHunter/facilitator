// how a message came, when the reader sent it with words speech to text put in
// the reply box still in it: the board's own page and the phone send
// via=dictation (mini-dictation from the small card), which the board keeps on
// the message as it keeps via=voice, and carries to every place the message is
// drawn, where its bubble shows a small microphone: the pages' readings
// (pendingVia), the answered batch, the transcript row, /thread and the history.
// the lane's agent reads it in message_via. where the dictation begins in the words (from=N beside
// the via, kept as via_from, and handed back as viaFrom and pendingViaFrom) goes the same ways, so a
// bubble puts its microphone right before the first word the reader dictated. a message spoken on a voice call
// (via=voice), a typed one and an agent's carry no mark, and the small card's
// dictated message keeps the small card's 100 word answer. the board is the
// fixture copy on a free port, with a phone password so the phone's door can be
// signed in to; every card and message is invented
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { readFile, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { request }: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const PASS = "dictation-fixture-pass-3";
const SEED = { title: "dictation board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "7", bucket: "now", title: "Card dictated to and typed on", project: "facilitator" },
  // a lane of its own, so its claim is not behind the card above
  { id: "8", bucket: "now", title: "Card on the small card", project: "orchard" },
] };

let board: BoardFixture & { phoneCookie?: string };
// a seeded card's first answer is recorded as unknown (the answered batches'
// upgrade), so card 7 is answered once first
const WARM = "an invented first message typed by the reader";
before(async () => {
  board = await startBoard({ seed: SEED, extra: ["expletives.py", "expletives.txt", "card_search.py"], prepare: async ({ app }) => {
    execFileSync(PYTHON, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
    // these cases are about how a message came, not the typing hold
    // (typing-hold.test.cjs), so a message sent here is free to go out at once
    const file = path.join(app, "server.py");
    const source = await readFile(file, "utf8");
    const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
    assert.notEqual(patched, source, "test server typing hold was not patched");
    await writeFile(file, patched);
  } });
  await typed("/send?box=7", WARM);
  const handed = (await get("/wait?project=facilitator&timeout=5&agent=claude")).body;
  assert.equal(handed.box, "7");
  assert.equal((await post(`/ack?project=facilitator&token=${handed.ack}`)).status, 200);
  assert.equal((await post("/reply?box=7", "an invented answer before the test")).status, 200);
});
after(async () => { if (board) await board.stop(); });

// an agent's request: no browser headers, as curl and the scripts send
async function post(route: string, body = "") {
  const response = await fetch(board.origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}
// the board's own page, with the headers a browser puts on every write
async function page(route: string, body = "") {
  const r = await board.call("POST", route, body);
  return { status: r.status, body: JSON.parse(r.text) };
}
// the phone, signed in through its own door on the port above the board's
async function phone(route: string, body = "") {
  const bridge = board.port + 1, origin = `http://127.0.0.1:${bridge}`;
  const call = (method: string, where: string, bytes: string, headers: import("node:http").OutgoingHttpHeaders): Promise<SendByAgentAnswer> => new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: bridge, method, path: where,
      headers: { Host: `127.0.0.1:${bridge}`, Origin: origin, ...headers } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
    });
    req.on("error", reject);
    req.end(bytes);
  });
  if (!board.phoneCookie) {
    const login = await call("POST", "/auth/login", JSON.stringify({ password: PASS }), {});
    assert.equal(login.status, 200, login.text);
    board.phoneCookie = login.headers["set-cookie"]![0].split(";")[0];
  }
  const r = await call("POST", route, body, { Cookie: board.phoneCookie });
  return { status: r.status, body: JSON.parse(r.text) };
}
async function get<T = any>(route: string): Promise<{ status: number; body: T }> {
  const response = await fetch(board.origin + route);
  return { status: response.status, body: await response.json() };
}
async function stored(box: string) {
  const state: { boxes: SendByAgentStoredCard[] } = JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
  return state.boxes.find(b => b.id === box)!;
}
// the transcript's user rows on a card, the warm-up's left out
async function rows(box: string) {
  return (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
    .split("\n").filter(Boolean).map(line => JSON.parse(line))
    .filter(row => row.box === box && row.kind === "user" && row.text !== WARM);
}
const landed = async (said: { status: number | undefined; body: any }, route: string) => {
  assert.equal(said.status, 200, `${route} was refused: ${JSON.stringify(said.body)}`);
  return said.body;
};
const sent = async (route: string, text: string) => landed(await post(route, text), route);
const typed = async (route: string, text: string) => landed(await page(route, text), route);
const fromPhone = async (route: string, text: string) => landed(await phone(route, text), route);

const DICTATED = "an invented message dictated on the Mac board";
const PLAIN = "an invented message typed on the Mac board";
const CALL = "an invented message spoken on a voice call";
const PHONED = "an invented message dictated on the phone";
const AGENT = "an invented message an agent sent saying it was dictated";
const STRAY = "an invented message with a via the board does not keep";

test("a message sent with dictated words in it is kept as dictated, and both pages' readings mark it alone", async () => {
  await typed("/send?box=7&via=dictation", DICTATED);
  await typed("/send?box=7", PLAIN);
  await typed("/send?box=7&via=voice", CALL);
  await fromPhone("/send?box=7&via=dictation&op=dictation-phone-1", PHONED);
  await sent("/send?box=7&via=dictation&agent=text-assistant", AGENT);
  await typed("/send?box=7&via=dictated", STRAY);

  const pending = (await stored("7")).pending.map(({ text, via, by }) => ({ text, via, by }));
  assert.deepEqual(pending, [
    { text: DICTATED, via: "dictation", by: undefined },
    { text: PLAIN, via: undefined, by: undefined },
    { text: CALL, via: "voice", by: undefined },
    { text: PHONED, via: "dictation", by: undefined },
    { text: AGENT, via: "dictation", by: "agent" },
    { text: STRAY, via: undefined, by: undefined },
  ], "the stored messages do not say which were dictated");

  // the transcript row says so on the reader's dictated messages and on no other
  assert.deepEqual((await rows("7")).map(({ text, via }) => ({ text, via })), [
    { text: DICTATED, via: "dictation" }, { text: PLAIN, via: undefined }, { text: CALL, via: undefined },
    { text: PHONED, via: "dictation" }, { text: AGENT, via: undefined }, { text: STRAY, via: undefined },
  ]);

  // both pages' readings carry the mark beside the words, one to one: an agent's
  // message wears the robot whatever it says, and a voice call's carries nothing
  const want = ["dictation", null, null, "dictation", null, null];
  const desk = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
  assert.deepEqual(desk.pendingTexts, pending.map(m => m.text));
  assert.deepEqual(desk.pendingVia, want, "the Mac board's reading does not say which messages were dictated");
  assert.deepEqual(desk.pendingBy, [null, null, null, null, "agent", null]);
  const phoneCard = (await get<PhoneState>("/m/state")).body.boxes!.find(b => b.id === "7")!;
  assert.deepEqual(phoneCard.pendingVia, want, "the phone's reading does not say which messages were dictated");
});

test("the lane's agent reads it in message_via, and the answer, /thread and the history keep the mark", async () => {
  const handed = (await get("/wait?project=facilitator&timeout=5&agent=claude")).body;
  assert.equal(handed.box, "7");
  assert.deepEqual(handed.message_via, ["dictation", null, "voice", "dictation", "dictation", null]);
  assert.equal((await post(`/ack?project=facilitator&token=${handed.ack}`)).status, 200);
  // mid-work, a dictated one
  await typed("/send?box=7&via=dictation", "an invented message dictated while the agent works");
  const fresh = (await get("/fresh?project=facilitator")).body;
  assert.deepEqual([fresh.messages, fresh.message_via], [["an invented message dictated while the agent works"], ["dictation"]]);

  assert.equal((await post("/reply?box=7", "an invented first answer")).status, 200);
  const marks = (batch: MessageVia[]) => batch.map(m => m.via);
  const first = ["dictation", undefined, undefined, "dictation", undefined, undefined, "dictation"];
  const live = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
  assert.deepEqual(marks(live.answered!), first, "the batch over the answer lost which messages were dictated");
  assert.deepEqual(marks((await get<PhoneState>("/m/state")).body.boxes!.find(b => b.id === "7")!.answered!), first);
  assert.deepEqual(live.pendingVia, []);

  const thread = (await get<ThreadAnswer>("/thread?box=7&n=60")).body.messages.filter(m => m.kind === "user" && m.text !== WARM);
  assert.deepEqual(marks(thread), first, "/thread does not say which messages were dictated");

  // a second answer puts the first in the history, its batch's marks with it
  await typed("/send?box=7", "an invented message typed after the answer");
  const again = (await get("/wait?project=facilitator&timeout=5&agent=claude")).body;
  assert.equal((await post(`/ack?project=facilitator&token=${again.ack}`)).status, 200);
  assert.equal((await post("/reply?box=7", "an invented second answer")).status, 200);
  const history = (await get<HistoryAnswer>("/history?box=7")).body;
  assert.deepEqual(marks(history.replyMeta.at(-1)!.answered!), first, "the history lost which older messages were dictated");
  assert.deepEqual(marks((await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!.answered!), [undefined]);
});

test("a message dictated in the small card wears the microphone and keeps the small card's 100 word answer", async () => {
  await typed("/send?box=8&via=mini-dictation", "an invented message dictated in the small card");
  assert.equal((await stored("8")).pending[0].via, "mini-dictation");
  assert.deepEqual((await get<BoardState>("/state")).body.boxes.find(b => b.id === "8")!.pendingVia, ["dictation"]);
  const handed = (await get("/wait?project=orchard&timeout=5&agent=claude")).body;
  assert.equal(handed.box, "8");
  assert.deepEqual(handed.message_via, ["mini-dictation"]);
  assert.equal((await post(`/ack?project=orchard&token=${handed.ack}`)).status, 200);
  const long = await post("/reply?box=8", Array.from({ length: 101 }, (_, i) => "word" + i).join(" "));
  assert.equal(long.status, 400, "a long answer to the small card's dictated message was taken");
  assert.match(long.body.error, /small card reply over 100 words/);
  assert.equal((await post("/reply?box=8", "an invented short answer")).status, 200);
});

// ---- where the dictation begins ---------------------------------------------------------
// the page says where the first word the reader dictated stands in the words it sends (from=N, the
// index of its first character); the board keeps it with the message when it is a plain whole number
// that points at a character of the words kept that is not white space, and drops it quietly
// otherwise, the message being dictated all the same. every place that carries via carries it too

const TYPED_BEFORE = "About the timer, ";
const SPOKEN = "I think the number should show the build time.";
// the messages one after another on card 7, each told apart by its words
let marked = 0;
const words = (what: string) => `${TYPED_BEFORE}${SPOKEN} (${what} ${++marked})`;
const lastStored = async (box: string) => (await stored(box)).pending.at(-1)!;

test("where the dictation begins is kept on the message and handed to every place the message is drawn", async () => {
  const A = words("the Mac"), B = words("the phone"), C = words("the small card"), D = words("an older page");
  await typed("/send?box=7&via=dictation&from=17", A);
  await fromPhone("/send?box=7&via=dictation&from=17&op=dictation-phone-from-1", B);
  await typed("/send?box=7&via=mini-dictation&from=17", C);
  await typed("/send?box=7&via=dictation", D);
  assert.deepEqual((await stored("7")).pending.map(({ text, via, via_from }) => ({ text, via, via_from })), [
    { text: A, via: "dictation", via_from: 17 }, { text: B, via: "dictation", via_from: 17 },
    { text: C, via: "mini-dictation", via_from: 17 }, { text: D, via: "dictation", via_from: undefined }]);
  assert.deepEqual((await rows("7")).slice(-4).map(({ via, via_from }) => ({ via, via_from })),
    [{ via: "dictation", via_from: 17 }, { via: "dictation", via_from: 17 }, { via: "mini-dictation", via_from: 17 }, { via: "dictation", via_from: undefined }],
    "the transcript row does not carry where the dictation begins");
  // the readings, one to one beside pendingVia: null for a message that recorded none
  const want = [17, 17, 17, null];
  const desk = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
  assert.deepEqual(desk.pendingViaFrom, want, "the Mac board's reading does not say where the dictation begins");
  assert.deepEqual(desk.pendingVia, ["dictation", "dictation", "dictation", "dictation"]);
  const phoneCard = (await get<PhoneState>("/m/state")).body.boxes!.find(b => b.id === "7")!;
  assert.deepEqual(phoneCard.pendingViaFrom, want, "the phone's reading does not say where the dictation begins");
  // the agent is told nothing of it
  const handed = (await get("/wait?project=facilitator&timeout=5&agent=claude")).body;
  assert.equal(handed.box, "7");
  assert.deepEqual(handed.message_via, ["dictation", "dictation", "mini-dictation", "dictation"]);
  assert.equal(Object.keys(handed).some(key => /from/i.test(key)), false, "the agent's hand-over carries the place");
  assert.equal((await post(`/ack?project=facilitator&token=${handed.ack}`)).status, 200);
  // mid-work
  const E = words("sent while the agent works");
  await typed("/send?box=7&via=dictation&from=17", E);
  const fresh = (await get("/fresh?project=facilitator")).body;
  assert.deepEqual(fresh.message_via, ["dictation"]);
  assert.equal((await post("/reply?box=7", "an invented answer about the place")).status, 200);
  // the answered batch over the answer, on both pages, /thread and the history
  const froms = (batch: MessageVia[]) => batch.map(m => m.viaFrom);
  const all = [17, 17, 17, undefined, 17];
  const live = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
  assert.deepEqual(froms(live.answered!), all, "the batch over the answer lost where the dictation begins");
  assert.deepEqual(froms((await get<PhoneState>("/m/state")).body.boxes!.find(b => b.id === "7")!.answered!), all);
  assert.deepEqual(live.pendingViaFrom, []);
  const thread = (await get<ThreadAnswer>("/thread?box=7&n=60")).body.messages.filter(m => [A, B, C, D, E].includes(m.text));
  assert.deepEqual(froms(thread), all, "/thread does not say where the dictation begins");
  assert.deepEqual(thread.map(m => m.via), ["dictation", "dictation", "dictation", "dictation", "dictation"]);
  // a second answer puts the batch in the history
  await typed("/send?box=7", "an invented message typed after the answer about the place");
  const again = (await get("/wait?project=facilitator&timeout=5&agent=claude")).body;
  assert.equal((await post(`/ack?project=facilitator&token=${again.ack}`)).status, 200);
  assert.equal((await post("/reply?box=7", "an invented second answer about the place")).status, 200);
  const history = (await get<HistoryAnswer>("/history?box=7")).body;
  assert.deepEqual(froms(history.replyMeta.at(-1)!.answered!), all, "the history lost where the dictation begins");
});

test("from is read only beside a dictation via and as a plain whole number, and kept only where it points at a character", async () => {
  const TEXT = "About the timer, I think so.";   // index 5 is a space, 17 the start of the dictated words
  const send = async (route: string, text: string) => { await typed(route, text); return lastStored("7"); };
  const kept = async (query: string, via = "dictation") => {
    const text = `${TEXT} ${++marked}`;
    const msg = await send(`/send?box=7&via=${via}${query}`, text);
    assert.equal(msg.text, text);
    return msg;
  };
  assert.equal((await kept("&from=17")).via_from, 17);
  assert.equal((await kept("&from=0")).via_from, 0);
  assert.equal((await kept("&from=" + (TEXT.length - 1))).via_from, TEXT.length - 1, "the last character of the words");
  // a place that is white space, or past the words, is dropped, and the message is dictated all the same
  for (const query of ["&from=5", "&from=16", "&from=" + (TEXT.length + 4), "&from=999", "&from=999999999"]) {
    const msg = await kept(query);
    assert.deepEqual([msg.via, msg.via_from], ["dictation", undefined], query + " was kept");
  }
  // anything but a plain whole number is no place
  for (const query of ["&from=-1", "&from=1.5", "&from=abc", "&from=%2B3", "&from=3%20", "&from=1e1", "&from=0x3", "&from=", "&from=%D9%A3", "&from=1234567890", "&from=17&from=3x"]) {
    const msg = await kept(query);
    assert.equal(msg.via_from, query === "&from=17&from=3x" ? 17 : undefined, query + " was kept");
    assert.equal(msg.via, "dictation");
  }
  // beside any other via, or none, or an agent's send, there is nothing to place
  for (const via of ["mini", "voice"]) {
    const msg = await send(`/send?box=7&via=${via}&from=17`, `${TEXT} ${++marked}`);
    assert.deepEqual([msg.via, msg.via_from], [via, undefined], via + " kept a place");
  }
  const plain = await send("/send?box=7&from=17", `${TEXT} ${++marked}`);
  assert.deepEqual([plain.via, plain.via_from], [undefined, undefined], "a typed message kept a place");
  await sent("/send?box=7&via=dictation&from=17&agent=text-assistant", `${TEXT} ${++marked}`);
  const agent = await lastStored("7");
  assert.deepEqual([agent.by, agent.via_from], ["agent", undefined], "an agent's message kept a place");
  // a mini-dictation keeps it, as the small card's dictated message keeps its via
  assert.equal((await kept("&from=17", "mini-dictation")).via_from, 17);
  // a dropped place leaves the readings as a message with none
  const desk = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
  const bySent = desk.pendingTexts.map((text, i) => [text.replace(/ \d+$/, ""), desk.pendingViaFrom![i]]);
  assert.ok(bySent.some(([text, at]) => text === TEXT && at === 17) && bySent.every(([text, at]) => text === TEXT || at === null));
  assert.ok(desk.pendingViaFrom!.every(at => at === null || (Number.isInteger(at) && at >= 0)));
});

test("with the curse words switch on, the place is moved through each swap before it, so it indexes the words kept", async () => {
  await landed(await page("/settings", JSON.stringify({ expletives: "1" })), "/settings");
  try {
    const place = async (text: string, from: number, via = "dictation") => {
      await typed(`/send?box=7&via=${via}&from=${from}`, text);
      return lastStored("7");
    };
    const A = "That was a damn long wait, I think so.";
    const a = await place(A, A.indexOf("I think"));
    assert.equal(a.text, "That was a [expletive] long wait, I think so.");
    assert.equal(a.via_from, a.text.indexOf("I think"), "the place was not moved by the swap before it");
    const B = "damn it, damn it all, I think so.";
    const b = await place(B, B.indexOf("I think"));
    assert.equal(b.via_from, b.text.indexOf("I think"), "two swaps before it");
    // a swap after it moves nothing, and one that starts at it leaves it at the start of its tag
    const C = "I think so, damn it.";
    assert.equal((await place(C, 0)).via_from, 0);
    const D = "That was, damn it.";
    const d = await place(D, D.indexOf("damn"));
    assert.equal(d.text, "That was, [expletive] it.");
    assert.equal(d.via_from, d.text.indexOf("[expletive]"), "a dictation that begins with the swapped word");
    // a place that ends up on white space once the words are kept is dropped
    const E = "damn  it";
    assert.equal((await place(E, 4)).via_from, undefined);
    // the small card's message is moved the same way, and a typed message is masked and carries none
    const F = "hell no, I think so.";
    const f = await place(F, F.indexOf("I think"), "mini-dictation");
    assert.equal(f.via_from, f.text.indexOf("I think"));
    await typed("/send?box=7", "a typed message, damn it");
    assert.equal((await lastStored("7")).via_from, undefined);
    // the readings and the transcript carry the moved place
    const desk = (await get<BoardState>("/state")).body.boxes.find(b => b.id === "7")!;
    const at = desk.pendingTexts.indexOf(a.text);
    assert.equal(desk.pendingViaFrom![at], a.text.indexOf("I think"));
    assert.equal((await rows("7")).find(r => r.text === a.text)!.via_from, a.text.indexOf("I think"));
  } finally {
    await landed(await page("/settings", JSON.stringify({ expletives: null })), "/settings");
  }
});
