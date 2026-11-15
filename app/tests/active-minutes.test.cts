// the minutes the reader was active, by device, for the daily usage counts:
// POST /active?age=N says a page is in front and its last touch, key, scroll or
// spoken word was N seconds ago, and the board keeps the minute in
// data/usage-active.json for the device the request's door says (the phone's
// door is the phone, any other page on the Mac is the Mac). The route takes no
// body and one whole age from 0 to 120, and only the board's own pages and the
// signed-in phone may use it: an agent, the agent's key, a page of another
// site or an unsigned door is refused with nothing kept. A message the reader
// sends from a page marks its minute too, and one an agent or the voice layer
// sends marks nothing. The file is owner-only, made with its since time when
// the board starts, written even with the counts switch off, and the old phone
// file an earlier version kept is taken away at start. No log line holds a
// key, an age that was not a number or a body. the board is the fixture copy on
// a free port with a phone password; every secret is invented
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { existsSync, statSync }: typeof import("node:fs") = require("node:fs");
const { readFile, readdir, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { request }: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const PASS = "active-fixture-pass-9";
const SEED = { title: "active board", items: [
  { id: "0", bucket: "meta", title: "Standing meta card", project: "facilitator" },
  { id: "7", bucket: "now", title: "Card the reader writes on", project: "facilitator" },
] };
const OLD_PHONE = JSON.stringify({ opened: [1760000000, 1760000300] });

let board: BoardFixture & { phoneCookie?: string };
before(async () => {
  // the daily counts' sender runs here: anything it would send goes to an address on this Mac where nothing
  // listens, never to PostHog
  board = await startBoard({ seed: SEED, env: { FACILITATOR_LOG_LEVEL: "debug", FACILITATOR_POSTHOG_ENDPOINT: "http://127.0.0.1:9/" },
    extra: ["usage_counts.py", "agent_names.py"],
    prepare: async ({ app, data }) => {
      execFileSync(PYTHON, ["-c", `import bridge_auth; bridge_auth.set_password(${JSON.stringify(PASS)})`], { cwd: app });
      // an earlier version's phone file and its half-written copy, as it left them
      await writeFile(path.join(data, "usage-phone.json"), OLD_PHONE, { mode: 0o600 });
      await writeFile(path.join(data, "usage-phone.json.tmp"), "{", { mode: 0o600 });
      const file = path.join(app, "server.py");
      const source = await readFile(file, "utf8");
      const patched = source.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
      assert.notEqual(patched, source, "test server typing hold was not patched");
      await writeFile(file, patched);
    } });
});
after(async () => { if (board) await board.stop(); });

interface Answer { status: number; body: Record<string, unknown> }
const file = () => path.join(board.data, "usage-active.json");
interface Kept { since: number; minutes: Record<string, [string, number]>; days: Record<string, { phone: number; mac: number }> }
async function kept(): Promise<Kept> { return JSON.parse(await readFile(file(), "utf8")); }
// the file as a fresh day leaves it, so a case sees only its own minute
async function reset(): Promise<void> {
  await writeFile(file(), JSON.stringify({ since: 1760000000, minutes: {}, days: {} }), { mode: 0o600 });
}
const minutes = async () => Object.values((await kept()).minutes);

async function agent(route: string, body = ""): Promise<Answer> {
  const response = await fetch(board.origin + route, { method: "POST", body });
  return { status: response.status, body: await response.json() };
}
async function mac(route: string, body = "", headers: Record<string, string> = {}): Promise<Answer> {
  const r = await board.call("POST", route, body, headers);
  return { status: r.status, body: JSON.parse(r.text) };
}
async function phone(route: string, body = "", withCookie = true): Promise<Answer> {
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
  const r = await call("POST", route, body, withCookie ? { Cookie: board.phoneCookie } : {});
  let parsed: Record<string, unknown> = {};
  try { parsed = JSON.parse(r.text); } catch {}
  return { status: r.status, body: parsed };
}
const seconds = () => Math.floor(Date.now() / 1000);

test("the board makes the file with its since time at start and takes the old phone file away, once, with one line", async () => {
  const made = await kept();
  assert.deepEqual(Object.keys(made).sort(), ["days", "minutes", "since"]);
  assert.ok(Math.abs(made.since - seconds()) < 60, "since is not the time the board started");
  assert.deepEqual([made.minutes, made.days], [{}, {}]);
  assert.equal(statSync(file()).mode & 0o777, 0o600);
  assert.equal(existsSync(path.join(board.data, "usage-phone.json")), false, "the old phone file was left");
  assert.equal(existsSync(path.join(board.data, "usage-phone.json.tmp")), false, "its half-written copy was left");
  const logs = async () => (await Promise.all((await readdir(board.logs)).filter(name => /^server-/.test(name))
    .map(name => readFile(path.join(board.logs, name), "utf8")))).join("\n");
  const lines = (await logs()).split("\n").filter(line => line.includes("\"phone\"") && line.includes("removed"));
  assert.equal(lines.length, 1, "the removal was not said exactly once");
  assert.equal(lines[0].includes("1760000000"), false, "the old file's content reached the log");
  // a restart keeps the since time and says nothing more about the phone file
  await board.restart();
  assert.equal((await kept()).since, made.since);
  assert.equal((await logs()).split("\n").filter(line => line.includes("\"phone\"") && line.includes("removed")).length, 1);
});

test("a page's report is a Mac minute and the phone's is a phone minute, with the last input age seconds ago", async () => {
  await reset();
  const before = seconds();
  assert.deepEqual(await mac("/active?age=30"), { status: 200, body: { ok: true } });
  let [[device, last]] = await minutes();
  assert.equal(device, "mac");
  assert.ok(last >= before - 30 && last <= seconds() - 30, `last input ${last} is not about 30 seconds back`);
  await reset();
  assert.equal((await phone("/active?age=0")).status, 200);
  [[device, last]] = await minutes();
  assert.equal(device, "phone");
  assert.ok(last >= before && last <= seconds());
  assert.equal(statSync(file()).mode & 0o777, 0o600);
  // the page's own claim of a device is not read: only the door says it
  await reset();
  await mac("/active?age=0&device=phone");
  assert.equal((await minutes())[0][0], "mac");
  await reset();
  await phone("/active?age=0&device=mac");
  assert.equal((await minutes())[0][0], "phone");
});

test("each minute belongs to one device: the later input wins, and the same device only raises its own", async () => {
  await reset();
  await mac("/active?age=60");
  await phone("/active?age=10");    // later than the Mac's: the phone takes the minute, if they share one
  await mac("/active?age=90");      // earlier than both: changes nothing
  const held = await minutes();
  const total = held.length;
  assert.ok(total === 1 || total === 2, "more than a minute or two were kept for three reports");
  if (total === 1) assert.equal(held[0][0], "phone", "the earlier input kept the minute");
  assert.ok(held.every(([device]) => device === "phone" || device === "mac"));
  await reset();
  await mac("/active?age=20");
  await mac("/active?age=2");
  const same = await minutes();
  assert.ok(same.length >= 1 && same.length <= 2 && same.every(([device]) => device === "mac"));
});

test("an agent, the agent's key, a page of another site and a door that is not signed in are refused with nothing kept", async () => {
  await reset();
  const before = await readFile(file(), "utf8");
  assert.equal((await agent("/active?age=5")).status, 403, "an agent was heard");
  assert.equal((await mac("/active?age=5", "", board.keyed())).status, 403, "the agent's key was heard");
  assert.equal((await mac("/active?age=5", "", { Origin: "http://evil.example" })).status, 403, "another site's origin was heard");
  assert.equal((await mac("/active?age=5", "", { "Sec-Fetch-Site": "cross-site" })).status, 403, "a cross-site fetch was heard");
  assert.equal((await mac("/active?age=5", "", { Origin: `http://127.0.0.1:${board.port + 1}` })).status, 403);
  assert.equal((await phone("/active?age=5", "", false)).status, 401, "a phone that is not signed in was heard");
  assert.equal(await readFile(file(), "utf8"), before, "a refused report changed the file");
  const refused = await agent("/active?age=5");
  assert.match(String(refused.body.error), /Only the board's own pages and the signed-in phone report activity/);
});

test("a missing, odd, repeated or out of range age is a 400 and nothing is written", async () => {
  await reset();
  const before = await readFile(file(), "utf8");
  for (const query of ["", "?age=", "?age=x", "?age=-1", "?age=121", "?age=1000", "?age=1.5", "?age=1e1", "?age=+5", "?age=%2B5",
    "?age=0x10", "?age=%20", "?age=5%20", "?age=0&age=1", "?age=" + "9".repeat(40), "?other=5",
    "?age=%D9%A0", "?age=SECRETAGE"]) {
    for (const door of [mac, phone]) {
      const r = await door("/active" + query);
      assert.equal(r.status, 400, `${door === mac ? "page" : "phone"} ${query}`);
    }
  }
  assert.equal(await readFile(file(), "utf8"), before, "a refused report changed the file");
  for (const age of ["0", "1", "119", "120", "007"]) assert.equal((await mac("/active?age=" + age)).status, 200, age);
  assert.equal((await mac("/active?age=120")).status, 200);
});

test("a body is ignored: nothing of it is kept or logged", async () => {
  await reset();
  const body = JSON.stringify({ text: "SECRETBODY Falcon /Users/alex", device: "phone", age: 0, minutes: { 1: ["phone", 1] } });
  assert.equal((await mac("/active?age=3", body)).status, 200);
  assert.equal((await phone("/active?age=3", body)).status, 200);
  const text = await readFile(file(), "utf8");
  for (const secret of ["SECRETBODY", "Falcon", "/Users/alex"]) assert.equal(text.includes(secret), false, secret);
  assert.deepEqual(Object.keys(await kept()).sort(), ["days", "minutes", "since"]);
  assert.ok((await minutes()).every(([device]) => device === "mac" || device === "phone"));
});

test("a message the reader sends from a page marks its minute for that door's device, and an agent's or the voice layer's marks nothing", async () => {
  const text = (n: number) => `an invented message number ${n} for the minutes`;
  await reset();
  assert.equal((await mac("/send?box=7", text(1))).status, 200);
  assert.deepEqual((await minutes()).map(([device]) => device), ["mac"]);
  await reset();
  assert.equal((await mac("/send?box=7&via=mini", text(2))).status, 200);
  assert.deepEqual((await minutes()).map(([device]) => device), ["mac"]);
  await reset();
  assert.equal((await phone("/send?box=7", text(3))).status, 200);
  assert.deepEqual((await minutes()).map(([device]) => device), ["phone"]);
  // an agent's send, a page's by=agent, and the voice layer's words from the phone's door mark nothing
  await reset();
  assert.equal((await agent("/send?box=7", text(4))).status, 200);
  assert.equal((await mac("/send?box=7&by=agent&agent=helper", text(5))).status, 200);
  assert.equal((await phone("/send?box=7&via=voice", text(6))).status, 200);
  assert.equal((await mac("/send?box=7&via=voice", text(7))).status, 200);
  assert.deepEqual(await minutes(), [], "a message that is not the reader's own page send marked a minute");
  // a send that is refused marks nothing either
  assert.equal((await mac("/send?box=nowhere", text(8))).status, 400);
  assert.equal((await mac("/send?box=7", "")).status, 400);
  assert.deepEqual(await minutes(), []);
  // a retry of a send already taken replays its receipt and marks no second time
  await reset();
  assert.equal((await mac("/send?box=7&op=minutes-op-0001", text(9))).status, 200);
  const first = await kept();
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal((await mac("/send?box=7&op=minutes-op-0001", text(9))).body.replayed, true);
  assert.deepEqual((await kept()).minutes, first.minutes, "a replayed send marked its minute again");
});

test("the minutes are kept with the counts switch off, and the switch is not read for them", async () => {
  assert.equal((await mac("/settings", JSON.stringify({ usagecounts: "0" }))).status, 200);
  await reset();
  assert.equal((await mac("/active?age=1")).status, 200);
  assert.equal((await minutes()).length, 1, "the minute was not kept with the switch off");
  assert.equal((await mac("/settings", JSON.stringify({ usagecounts: null }))).status, 200);
});

test("a board without usage_counts.py answers and keeps nothing", async () => {
  const bare = await startBoard({ seed: SEED });
  try {
    const r = await bare.call("POST", "/active?age=4");
    assert.equal(r.status, 200);
    assert.equal(existsSync(path.join(bare.data, "usage-active.json")), false, "a file was kept without the counter");
    assert.equal((await bare.call("POST", "/active?age=nope")).status, 400);
  } finally { await bare.stop(); }
});

test("no log line holds a key, an age that was not a number, a body, the install id or the token", async () => {
  const SECRET = "SECRETAGE-Falcon-/Users/alex";
  await mac(`/active?age=${encodeURIComponent(SECRET)}`, "SECRETBODY Falcon");
  await mac("/active?age=2", "SECRETBODY Falcon", board.keyed());
  await agent("/active?age=2", "SECRETBODY Falcon");
  await phone(`/active?age=${encodeURIComponent(SECRET)}`, "SECRETBODY Falcon");
  const names = (await readdir(board.logs)).filter(name => /^(server|client|bridge)-/.test(name));
  assert.ok(names.length > 0);
  const logs = (await Promise.all(names.map(name => readFile(path.join(board.logs, name), "utf8")))).join("\n");
  assert.ok(logs.length > 0);
  for (const secret of ["SECRET", "Falcon", "/Users/alex", board.key(), PASS, "phc_"]) assert.equal(logs.includes(secret), false, `a log line holds ${secret}`);
  assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/.test(logs), false, "a log line holds an install id");
});
