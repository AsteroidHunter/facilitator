// where the reader's own message came from and how it was sent, kept by the
// board for the daily usage counts and a later chart: the board works out the
// device (phone, mac, mac-small, mac-narrow, or unknown for the voice layer)
// and the method (typed, dictation, voice) itself, from the door the request
// came through and the via it carries, and keeps them with the number of words
// on the transcript row, and device and method on the card's message. A page
// says only one thing about where it is, device=mac-narrow, and the phone's door
// overrules it; every other value of device is ignored, so only the fixed
// lists are ever stored. An agent's message (no browser headers, or by=agent)
// carries none of it. No answer carries any of it, and no log line holds a
// message's words or a page's device string. the board is the fixture copy on
// a free port, with a phone password so the phone's door can be signed in to,
// and with its debug log, so what the log holds is everything it would hold;
// every card, message and secret is invented
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { readFile, readdir, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { request }: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const PASS = "device-fixture-pass-5";
const SEED = { title: "device board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "7", bucket: "now", title: "Card the reader writes on", project: "facilitator" },
  { id: "8", bucket: "now", title: "Card for the receipts", project: "orchard" },
] };
const DEVICES = ["phone", "mac", "mac-small", "mac-narrow", "unknown"];
const METHODS = ["typed", "dictation", "voice"];

let board: BoardFixture & { phoneCookie?: string };
before(async () => {
  // the daily counts' sender runs here: anything it would send goes to an address on this Mac where nothing
  // listens, never to PostHog
  board = await startBoard({ seed: SEED, env: { FACILITATOR_LOG_LEVEL: "debug", FACILITATOR_POSTHOG_ENDPOINT: "http://127.0.0.1:9/" },
    extra: ["usage_counts.py", "agent_names.py"],
    prepare: async ({ app }) => {
      execFileSync(PYTHON, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
      // these cases are about where a message came from, not the typing hold
      const file = path.join(app, "server.py");
      const source = await readFile(file, "utf8");
      const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
      assert.notEqual(patched, source, "test server typing hold was not patched");
      await writeFile(file, patched);
    } });
});
after(async () => { if (board) await board.stop(); });

interface Answer { status: number; body: Record<string, unknown> }
// an agent's request: no browser headers, as curl and the scripts send
async function agent(route: string, body = ""): Promise<Answer> {
  const response = await fetch(board.origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}
// the board's own page, with the headers a browser puts on every write
async function mac(route: string, body = ""): Promise<Answer> {
  const r = await board.call("POST", route, body);
  return { status: r.status, body: JSON.parse(r.text) };
}
// the phone, signed in through its own door on the port above the board's
async function phone(route: string, body = ""): Promise<Answer> {
  const bridge = board.port + 1, origin = `http://127.0.0.1:${bridge}`;
  const call = (method: string, where: string, bytes: string, headers: import("node:http").OutgoingHttpHeaders) =>
    new Promise<{ status: number; headers: import("node:http").IncomingHttpHeaders; text: string }>((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port: bridge, method, path: where,
        headers: { Host: `127.0.0.1:${bridge}`, Origin: origin, ...headers } }, res => {
        const chunks: Buffer[] = [];
        res.on("data", c => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text: Buffer.concat(chunks).toString() }));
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
async function get(route: string): Promise<{ status: number; text: string }> {
  const response = await fetch(board.origin + route);
  return { status: response.status, text: await response.text() };
}

interface Stored { text: string; device?: unknown; method?: unknown; words?: unknown; via?: string; by?: string }
async function pending(box: string): Promise<Stored[]> {
  const state: { boxes: { id: string; pending: Stored[] }[] } = JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8"));
  return state.boxes.find(b => b.id === box)!.pending;
}
async function userRows(box: string): Promise<Stored[]> {
  return (await readFile(path.join(board.data, "transcript.jsonl"), "utf8")).split("\n").filter(Boolean)
    .map(line => JSON.parse(line) as Stored & { kind: string; box: string })
    .filter(row => row.box === box && row.kind === "user");
}
const mark = (m: Stored) => `${m.device}/${m.method}`;

let n = 0;
const words = () => `an invented message number ${++n}`;

test("the Mac's pages are mac, its small card mac-small and its narrow window mac-narrow, typed or dictated", async () => {
  const cases: [string, string][] = [
    ["", "mac/typed"],
    ["&via=dictation", "mac/dictation"],
    ["&via=mini", "mac-small/typed"],
    ["&via=mini-dictation", "mac-small/dictation"],
    ["&device=mac-narrow", "mac-narrow/typed"],
    ["&device=mac-narrow&via=dictation", "mac-narrow/dictation"],
    ["&via=voice", "unknown/voice"],
  ];
  for (const [query, want] of cases) {
    const text = words();
    assert.equal((await mac(`/send?box=7${query}`, text)).status, 200, query);
    const kept = (await pending("7")).find(m => m.text === text)!;
    assert.equal(mark(kept), want, `the card's message from ${query || "the big card"}`);
    const row = (await userRows("7")).find(r => r.text === text)!;
    assert.equal(mark(row), want, `the transcript row from ${query || "the big card"}`);
    assert.equal(row.words, 5);
  }
});

test("through the phone's door every message is the phone whatever the page says, but the voice layer's, which is unknown", async () => {
  const cases: [string, string][] = [
    ["", "phone/typed"],
    ["&via=dictation", "phone/dictation"],
    ["&via=mini", "phone/typed"],
    ["&via=mini-dictation", "phone/dictation"],
    ["&device=mac-narrow", "phone/typed"],
    ["&device=mac", "phone/typed"],
    ["&device=phone", "phone/typed"],
    ["&via=voice", "unknown/voice"],
    ["&via=voice&device=mac-narrow", "unknown/voice"],
  ];
  for (const [query, want] of cases) {
    const text = words();
    assert.equal((await phone(`/send?box=7${query}`, text)).status, 200, query);
    assert.equal(mark((await pending("7")).find(m => m.text === text)!), want, query);
    assert.equal(mark((await userRows("7")).find(r => r.text === text)!), want, `the row of ${query}`);
  }
});

test("a Mac page can never say phone, and no value but the fixed lists is ever stored", async () => {
  const odd = ["phone", "PHONE", "mac", "mac-small", "unknown", "", "/etc/passwd", "../../state.json", "Secret card title",
    "x".repeat(300), "café-☃-\u{1F680}", "mac-narrow ", "mac-narrow%00", "a%20b", "<script>", "'; DROP", "null", "0"];
  for (const value of odd) {
    for (const via of ["", "&via=dictation", "&via=garbage", "&via=Secret%20card%20title", "&via=" + "v".repeat(300)]) {
      const text = words();
      const query = `/send?box=7&device=${encodeURIComponent(value)}${via}`;
      assert.equal((await mac(query, text)).status, 200, value);
      const kept = (await pending("7")).find(m => m.text === text)!;
      assert.ok(DEVICES.includes(kept.device as string) && METHODS.includes(kept.method as string), `${query} stored ${mark(kept)}`);
      assert.notEqual(kept.device, "phone", "a Mac page said phone");
      const wanted = value === "mac-narrow" ? "mac-narrow" : "mac";
      assert.equal(kept.device, wanted, `${value} through the Mac's door`);
      const row = (await userRows("7")).find(r => r.text === text)!;
      assert.deepEqual([row.device, row.method], [kept.device, kept.method]);
      assert.ok(Number.isInteger(row.words));
    }
  }
  // a second device= or an empty one cannot slip a value past the first
  const text = words();
  assert.equal((await mac("/send?box=7&device=nowhere&device=mac-narrow", text)).status, 200);
  assert.equal((await pending("7")).find(m => m.text === text)!.device, "mac");
  const throughPhone = words();
  assert.equal((await phone("/send?box=7&device=mac-narrow&device=mac-narrow", throughPhone)).status, 200);
  assert.equal((await pending("7")).find(m => m.text === throughPhone)!.device, "phone");
});

test("an agent's message carries no device, method or words, and neither does one a page says is an agent's", async () => {
  const sent = words(), claimed = words(), keyed = words();
  assert.equal((await agent("/send?box=7&via=dictation&device=mac-narrow", sent)).status, 200);
  assert.equal((await mac("/send?box=7&by=agent&agent=helper&device=mac-narrow", claimed)).status, 200);
  assert.equal((await agent("/send?box=7&agent=voice&via=voice", keyed)).status, 200);
  for (const text of [sent, claimed, keyed]) {
    const kept = (await pending("7")).find(m => m.text === text)!;
    assert.equal(kept.by, "agent");
    for (const field of ["device", "method", "words"]) assert.equal(field in kept, false, `the card's message has ${field}`);
    const row = (await userRows("7")).find(r => r.text === text)!;
    for (const field of ["device", "method", "words"]) assert.equal(field in row, false, `the row has ${field}`);
  }
});

test("a message's words are counted once when it is saved: split on whitespace, attachment lines left out", async () => {
  const cases: [string, number][] = [
    ["one two  three\nfour\tfive\n\n  six", 6],
    ["a", 1],
    ["/uploads/picture.png\nthree words here", 3],
    ["/uploads/a.png /uploads/b.png\n\nthen two", 2],
    ["see /uploads/a.png for it", 4],
    ["/uploads/only.png", 0],
    ["x ".repeat(500).trim(), 500],
  ];
  for (const [text, count] of cases) {
    assert.equal((await mac("/send?box=7", text)).status, 200);
    const row = (await userRows("7")).filter(r => r.text === text).at(-1)!;
    assert.equal(row.words, count, JSON.stringify(text));
  }
  // the card's own message keeps the words it was sent, and no number of them
  assert.equal("words" in (await pending("7")).at(-1)!, false);
});

test("a retry that adds device= still replays its first receipt: the device is not in the fingerprint", async () => {
  const text = words();
  const first = await phone(`/send?box=8&op=device-retry-op-1`, text);
  assert.equal(first.status, 200);
  const again = await phone(`/send?box=8&op=device-retry-op-1&device=mac-narrow`, text);
  assert.equal(again.status, 200);
  assert.equal(again.body.replayed, true, "the retry was refused or sent twice");
  assert.equal((await pending("8")).filter(m => m.text === text).length, 1);
  assert.equal((await userRows("8")).filter(r => r.text === text).length, 1);
});

test("no answer carries the device, the method or the words", async () => {
  // a seeded card's first answer is recorded as unknown (the answered batches' upgrade), so it is answered once first
  await mac("/send?box=8", words());
  const warm = (await get("/wait?project=orchard&timeout=5&agent=claude")).text;
  assert.equal((await agent(`/ack?project=orchard&token=${JSON.parse(warm).ack}`)).status, 200);
  assert.equal((await agent("/reply?box=8", "an invented answer before the test")).status, 200);
  const text = words();
  await mac("/send?box=8&via=dictation", text);
  await phone("/send?box=8", words());
  const keys = (value: unknown, found = new Set<string>()): Set<string> => {
    if (Array.isArray(value)) for (const item of value) keys(item, found);
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { found.add(k); keys(v, found); }
    return found;
  };
  const noneIn = async (route: string) => {
    const r = await get(route);
    assert.equal(r.status, 200, route);
    const found = keys(JSON.parse(r.text));
    for (const field of ["device", "method", "words"]) assert.equal(found.has(field), false, `${route} carries ${field}`);
    return JSON.parse(r.text) as Record<string, unknown>;
  };
  await noneIn("/state");
  await noneIn("/m/state");
  await noneIn("/thread?box=8&n=60");
  const handed = await noneIn("/wait?project=orchard&timeout=5&agent=claude");
  assert.ok(handed.ack, "the card was not handed over");
  assert.equal((await agent(`/ack?project=orchard&token=${handed.ack}`)).status, 200);
  await mac("/send?box=8&via=mini", words());
  await noneIn("/fresh?project=orchard");
  assert.equal((await agent("/reply?box=8", "an invented answer")).status, 200);
  await noneIn("/state");
  await noneIn("/m/state");
  await noneIn("/history?box=8");
  await noneIn("/thread?box=8&n=60");
  // the card's answered batch holds the messages as they were sent, and the stored copy of it keeps the marks
  const state = JSON.parse(await readFile(path.join(board.data, "state.json"), "utf8")) as { boxes: { id: string; answered?: Stored[] }[] };
  const kept = state.boxes.find(b => b.id === "8")!.answered!.find(m => m.text === text)!;
  assert.equal(mark(kept), "mac/dictation");
});

test("no log line holds a message's words, a page's device string or a secret", async () => {
  const SECRET = "SECRETDEVICE-Falcon-/Users/alex";
  const WORDS = "SECRET words about Falcon in /Users/alex/falcon";
  await mac(`/send?box=7&device=${encodeURIComponent(SECRET)}&via=${encodeURIComponent(SECRET)}`, WORDS);
  await phone(`/send?box=7&device=${encodeURIComponent(SECRET)}`, WORDS);
  await mac(`/active?age=${encodeURIComponent(SECRET)}&device=${encodeURIComponent(SECRET)}`, WORDS);
  const names = (await readdir(board.logs)).filter(name => /^(server|client|bridge)-/.test(name));
  assert.ok(names.length > 0, "the board wrote no log");
  const logs = (await Promise.all(names.map(name => readFile(path.join(board.logs, name), "utf8")))).join("\n");
  assert.ok(logs.length > 0, "the log is empty, so it proved nothing");
  for (const secret of ["SECRET", "Falcon", "/Users/alex", "phc_"]) assert.equal(logs.includes(secret), false, `a log line holds ${secret}`);
  // the debug line of each request names its HTTP method, so the field is looked for with its value too
  for (const field of ["\"device\"", "\"words\"", "\"method\": \"typed\"", "\"method\": \"dictation\"", "mac-narrow", "mac-small"])
    assert.equal(logs.includes(field), false, `a log line carries ${field}`);
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/.test(logs), false, "a log line holds an install id");
});
