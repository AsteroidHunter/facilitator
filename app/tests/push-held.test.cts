// Phone pushes a drop held, against a fixture server with a fake Tailscale CLI and a stub push
// service as the phone. A turn that came while Tailscale was off, its command did not answer
// or a push service could not be reached notifies once the link is back, as the same message,
// unless the card has been opened or answered by then; several turns on one card give one.
// A phone link switched off on purpose still holds nothing. The retry wait is patched to half a
// second and the longest to two, each only when its line is there, so a board without the
// held pushes fails on the missing notification and not on this setup. The same rules, with
// the clock's look called directly and time mocked, are in test_push_held.py.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync, spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { createServer }: typeof import("node:http") = require("node:http");
const { createECDH, randomBytes }: typeof import("node:crypto") = require("node:crypto");
const { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PHONE = "/ok/one";          // the first phone's address on the stub push service
const PHONE_TWO = "/phone-two";   // the second phone's, on a port with nothing on it until a test starts one
const TITLES = ["Control", "Held by Tailscale off", "Held by Tailscale silent", "Held for a second phone",
  "Two turns in a drop", "Opened in the drop", "Answered in the drop", "Phone link off", "Done in the drop",
  "Binned in the drop", "Same words late or live", "Held across a restart"];

let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
let outer: string;
let fixtureDir: string;
let logs: string;
let port: number;
let origin: string;
let bridgeOrigin: string;
let bridgeCookie: string;
let pushService: FixtureAuthBoundServer;   // the stub push service the first phone points at
let pushOrigin: string;
let secondPort: number;                    // where the second phone's service will be, when a test starts it
let secondService: FixtureAuthBoundServer | null = null;
const pushes: PushRoutesPush[] = [];       // every push either stub received
let binDir: string;
let tailscale: string;
let tailscaleMode: string;
let tailscaleStatus: string;
let serveStatus: string;
let pythonExecutable: string;
let firstKeys: string[] = [];              // state.json's top-level fields after the first live push

const CONNECTED = { BackendState: "Running" };
const receiver = createECDH("prime256v1");
receiver.generateKeys();
const receiverKeys = { p256dh: b64url(receiver.getPublicKey()), auth: b64url(randomBytes(16)) };

function servesBoard(targetPort = port + 1) {
  return {
    TCP: { "443": { HTTPS: true } },
    Web: { "fixture.tail0000.ts.net:443": { Handlers: { "/": { Proxy: `http://127.0.0.1:${targetPort}` } } } },
  };
}

async function setTailscale(status: unknown = CONNECTED, serve: unknown = servesBoard(), mode = "") {
  const encoded: (value: unknown) => string = value => typeof value === "string" ? value : JSON.stringify(value);
  await writeFile(tailscaleStatus, encoded(status));
  await writeFile(serveStatus, encoded(serve));
  await writeFile(tailscaleMode, mode);
}

// the three ways the link is down for the board, and the two ways it is not a drop
const tailscaleOff = () => setTailscale({ BackendState: "Stopped" });
const tailscaleSilent = () => setTailscale(CONNECTED, servesBoard(), "status-fail");
const linkBack = () => setTailscale();
const phoneLinkOff = () => setTailscale(CONNECTED, {});

async function installFakeTailscale() {
  await writeFile(tailscale, [
    "#!/bin/bash",
    'mode="$(/bin/cat "$TS_MODE")"',
    'if [ "$1" = "status" ]; then',
    '  if [ "$mode" = "status-fail" ]; then echo "CLI_PRIVATE_SENTINEL" >&2; exit 23; fi',
    '  /bin/cat "$TS_STATUS_JSON"; exit 0',
    "fi",
    'if [ "$1" = "serve" ] && [ "$2" = "status" ]; then',
    '  /bin/cat "$TS_SERVE_JSON"; exit 0',
    "fi",
    'echo "CLI_PRIVATE_SENTINEL" >&2; exit 25',
    "",
  ].join("\n"));
  await chmod(tailscale, 0o755);
}

async function freePort() {
  const server = createServer() as FixtureAuthBoundServer;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const free = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return free;
}

function stubService() {
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", chunk => { chunks.push(chunk); });
    req.on("end", () => {
      pushes.push({ path: req.url!, headers: req.headers, body: Buffer.concat(chunks) });
      res.statusCode = 201;
      res.end();
    });
  }) as FixtureAuthBoundServer;
}

async function api<T = any>(route: string, options: RequestInit = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(origin + route, options);
  return { status: response.status, body: await response.json() };
}

async function post(route: string, body?: string) {
  if (route.startsWith("/push/subscribe") || route.startsWith("/push/unsubscribe")) {
    const response = await fetch(bridgeOrigin + route, { method: "POST", body, headers: { Origin: bridgeOrigin, Cookie: bridgeCookie } });
    return { status: response.status, body: await response.json() };
  }
  return api(route, { method: "POST", body });
}

async function create(title: string): Promise<string> {
  const result = await post("/create?project=facilitator", title);
  assert.equal(result.status, 200);
  return result.body.id;
}

const reply = async (id: string, words: string) => assert.equal((await post(`/reply?box=${id}`, words)).status, 200);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function stateFile(): Promise<Record<string, any>> {
  return JSON.parse(await readFile(path.join(dataOf(fixtureDir), "state.json"), "utf8"));
}

function b64url(buffer: Buffer) {
  return Buffer.from(buffer).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(text: string) {
  return Buffer.from(text.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function decryptPush(push: PushRoutesPush) {
  const script = [
    "import base64,json,sys,http_ece",
    "from cryptography.hazmat.primitives.asymmetric import ec",
    "dec=lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))",
    "private=ec.derive_private_key(int.from_bytes(dec(sys.argv[1])), ec.SECP256R1())",
    "plain=http_ece.decrypt(dec(sys.argv[3]), private_key=private, auth_secret=dec(sys.argv[2]), version='aes128gcm')",
    "print(plain.decode())",
  ].join(";");
  return JSON.parse(execFileSync(pythonExecutable, ["-c", script,
    b64url(receiver.getPrivateKey()), receiverKeys.auth, b64url(push.body)], { encoding: "utf8" }));
}

// every push so far, read once, with the phone it went to and the card it was about
const readPushes = new Map<number, { path: string; payload: any }>();
function notified(id: string, phone?: string) {
  const found = [];
  for (let at = 0; at < pushes.length; at++) {
    if (!readPushes.has(at)) readPushes.set(at, { path: pushes[at].path, payload: decryptPush(pushes[at]) });
    const one = readPushes.get(at)!;
    if (one.payload.notification.data.box === id && (phone === undefined || one.path === phone)) found.push(one);
  }
  return found;
}

// the notifications of a card reach a count, then stay there through several of the clock's looks
async function expectNotified(id: string, phone: string, count: number, ms = 8000) {
  const deadline = Date.now() + ms;
  while (notified(id, phone).length < count) {
    assert.ok(Date.now() < deadline, `expected ${count} notification(s) of ${id} to ${phone}, saw ${notified(id, phone).length}`);
    await sleep(50);
  }
  await sleep(1600);
  assert.equal(notified(id, phone).length, count, `a notification of ${id} to ${phone} came again`);
}

async function expectNone(id: string, ms = 1600) {
  await sleep(ms);
  assert.deepEqual(notified(id).map(one => one.path), [], `a notification of ${id} came where none was due`);
}

async function events() {
  const out = [];
  for (const name of (await readdir(logs)).sort()) {
    for (const line of (await readFile(path.join(logs, name), "utf8")).split("\n")) {
      if (line !== "") out.push(JSON.parse(line));
    }
  }
  return out;
}

async function linesOfKind(kind: string, count: number, match: (line: any) => boolean = () => true, ms = 6000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const lines = (await events()).filter(event => event.kind === kind && match(event));
    if (lines.length >= count) return lines;
    if (Date.now() > deadline) throw new Error(`expected ${count} ${kind} lines, saw ${lines.length}`);
    await sleep(25);
  }
}

// a turn in a drop: the card is made, answered, and the skip written down, so the push was due and stopped
async function turnInDrop(title: string, reason: string, turns = 1) {
  const id = await create(title);
  for (let turn = 1; turn <= turns; turn++) {
    await reply(id, `answer ${turn} in the drop`);
    await linesOfKind("pushskip", turn, line => line.box === id);
  }
  const skips = (await events()).filter(line => line.kind === "pushskip" && line.box === id);
  assert.ok(skips.every(line => line.reason === reason), `the skip said ${skips.map(line => line.reason)}`);
  return id;
}

// every card read, the link back and the clock's looks let go of what was held, so the next test starts clean
async function settle(extra = 0) {
  await linkBack();
  const boxes: { id: string; replies: number; seen: number }[] = (await api("/state")).body.boxes;
  const read: Record<string, number> = {};
  for (const box of boxes) if (box.replies > box.seen) read[box.id] = box.replies;
  if (Object.keys(read).length) assert.equal((await post("/seen", JSON.stringify(read))).status, 200);
  await sleep(1500 + extra);
}

async function startServer() {
  child = spawn(pythonExecutable, [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: {
      ...process.env, PATH: binDir, TS_MODE: tailscaleMode, TS_STATUS_JSON: tailscaleStatus, TS_SERVE_JSON: serveStatus,
      FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
    try {
      if ((await fetch(origin + "/state")).ok) return;
    } catch {}
    await sleep(25);
  }
  throw new Error(`fixture server did not start:\n${output}`);
}

async function stopServer() {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
}

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-push-held-"));
  fixtureDir = path.join(outer, "app");
  logs = path.join(outer, "logs");
  await mkdir(fixtureDir);
  binDir = path.join(outer, "bin");
  await mkdir(binDir);
  pythonExecutable = process.env.FACILITATOR_TEST_PYTHON ||
    execFileSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
  const openssl = execFileSync(pythonExecutable,
    ["-c", "import shutil; print(shutil.which('openssl') or '')"], { encoding: "utf8" }).trim();
  assert.ok(openssl, "openssl is unavailable");
  await symlink(openssl, path.join(binDir, "openssl"));
  tailscale = path.join(binDir, "tailscale");
  tailscaleMode = path.join(outer, "tailscale-mode");
  tailscaleStatus = path.join(outer, "tailscale-status.json");
  serveStatus = path.join(outer, "serve-status.json");
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  let patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(patched, source, "test server port was not patched");
  patched = patched.replace("PUSH_BRIDGE_TIMEOUT = 3.0", "PUSH_BRIDGE_TIMEOUT = 1.0");
  assert.match(patched, /PUSH_BRIDGE_TIMEOUT = 1\.0/, "the bridge timeout was not patched");
  // these cases are about pushes, not the typing hold (typing-hold.test.cjs)
  patched = patched.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.match(patched, /TYPING_HOLD = 0\.0/, "the typing hold was not patched");
  patched = patched.replace(
    'TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"',
    'TAILSCALE_APP = "/facilitator-test/no-tailscale-app"',
  );
  assert.match(patched, /TAILSCALE_APP = "\/facilitator-test\/no-tailscale-app"/, "the fixture could fall through to the real Mac app");
  // the clock's wait between looks and its longest wait, short enough to test, each only
  // where its line is, so a board that holds nothing fails on the notification it never sends
  for (const [line, short] of [["PUSH_RETRY_WAIT = 30.0", "PUSH_RETRY_WAIT = 0.5"], ["PUSH_RETRY_MAX = 300.0", "PUSH_RETRY_MAX = 2.0"]]) {
    if (patched.includes(line)) patched = patched.replace(line, short);
  }
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  await copyFile(path.join(ROOT, "m.html"), path.join(fixtureDir, "m.html"));
  require("./fixture-auth.cts").copyBridgeFiles(fixtureDir);
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({ title: "held push test", items: [] }));
  await installFakeTailscale();

  pushService = stubService();
  await new Promise<void>(resolve => pushService.listen(0, "127.0.0.1", resolve));
  pushOrigin = `http://127.0.0.1:${pushService.address().port}`;
  secondPort = await freePort();

  port = await require("./fixture-auth.cts").freePortPair();
  origin = `http://127.0.0.1:${port}`;
  bridgeOrigin = `http://127.0.0.1:${port + 1}`;
  await linkBack();
  execFileSync(pythonExecutable, ["-c", "import bridge_auth; bridge_auth.set_password('FixtureHeld7!')"], { cwd: fixtureDir });
  await startServer();
  const login = await fetch(bridgeOrigin + "/auth/login", {
    method: "POST", headers: { Origin: bridgeOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ password: "FixtureHeld7!" }),
  });
  assert.equal(login.status, 200);
  bridgeCookie = login.headers.get("set-cookie")?.split(";")[0] as string;
  assert.ok(bridgeCookie, "fixture login did not issue a bridge session");
  const stored = await post("/push/subscribe", JSON.stringify({ endpoint: pushOrigin + PHONE, keys: receiverKeys }));
  assert.deepEqual(stored, { status: 200, body: { ok: true, count: 1 } });
});

after(async () => {
  await stopServer();
  if (pushService) await new Promise(resolve => pushService.close(resolve));
  if (secondService) await new Promise(resolve => secondService!.close(resolve));
  if (outer) await rm(outer, { recursive: true, force: true });
});

test("with the link up a reply notifies at once and holds nothing", async () => {
  const id = await create(TITLES[0]);
  await reply(id, "answer with the link up");
  await expectNotified(id, PHONE, 1);
  assert.equal((await events()).filter(line => line.kind === "pushdrop").length, 0, "a push that went out was written down as let go");
  firstKeys = Object.keys(await stateFile()).sort();
  await settle();
});

// what the Mac's chime and the phone's unread marks follow, as /state shows the card
async function readingOf(id: string) {
  const row = (await api("/state")).body.boxes.find((box: { id: string }) => box.id === id);
  return { turnTs: row.turnTs, seen: row.seen, replies: row.replies };
}

test("a turn while Tailscale is disconnected notifies once when it is back", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[1], "tailscale disconnected");
  await expectNone(id);
  const before = await readingOf(id);
  assert.ok(before.turnTs > 0 && before.seen < before.replies, "the card is the reader's turn and unread");
  await linkBack();
  await expectNotified(id, PHONE, 1);
  // a late push is only a notification: the chime follows turnTs and the unread mark seen and replies
  assert.deepEqual(await readingOf(id), before, "a late push moved the card's turn time or its unread marks");
  await settle();
});

test("a turn while the Tailscale command does not answer notifies once when it is back", async () => {
  await tailscaleSilent();
  const id = await turnInDrop(TITLES[2], "tailscale status unavailable");
  await expectNone(id);
  await linkBack();
  await expectNotified(id, PHONE, 1);
  await settle();
});

test("a second phone whose service cannot be reached gets its notification late, and the first phone is not told again", async () => {
  const second = `http://127.0.0.1:${secondPort}${PHONE_TWO}`;
  assert.equal((await post("/push/subscribe", JSON.stringify({ endpoint: second, keys: receiverKeys }))).body.count, 2);
  const id = await create(TITLES[3]);
  await reply(id, "answer while one service is out of reach");
  await expectNotified(id, PHONE, 1, 3000);
  await linesOfKind("push", 1, line => line.box === id && !line.status && /^unreachable/.test(line.reason ?? ""));
  assert.equal(notified(id, PHONE_TWO).length, 0);
  // the second phone's service comes back; the link was up the whole time
  secondService = stubService();
  await new Promise<void>(resolve => secondService!.listen(secondPort, "127.0.0.1", resolve));
  await expectNotified(id, PHONE_TWO, 1);
  assert.equal(notified(id, PHONE).length, 1, "the phone that was already reached was told again");
  await new Promise(resolve => secondService!.close(resolve));
  secondService = null;
  assert.equal((await post("/push/unsubscribe", JSON.stringify({ endpoint: second }))).status, 200);
  await settle();
});

test("two turns on one card in a drop send one notification", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[4], "tailscale disconnected", 2);
  await linkBack();
  await expectNotified(id, PHONE, 1);
  await settle();
});

test("a card opened before the link is back sends none", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[5], "tailscale disconnected");
  assert.equal((await post("/seen", JSON.stringify({ [id]: 1 }))).status, 200);
  await linkBack();
  await expectNone(id);
  const [dropped] = await linesOfKind("pushdrop", 1, line => line.box === id);
  assert.equal(dropped.reason, "card opened");
  await settle();
});

test("a card answered before the link is back sends none", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[6], "tailscale disconnected");
  assert.equal((await post(`/send?box=${id}`, "thanks, go on")).status, 200);
  await linkBack();
  await expectNone(id);
  const [dropped] = await linesOfKind("pushdrop", 1, line => line.box === id);
  assert.equal(dropped.reason, "not the person's turn");
  await settle();
});

test("a turn while the phone link is switched off on purpose never notifies later", async () => {
  await phoneLinkOff();
  const id = await turnInDrop(TITLES[7], "bridge not serving this board");
  await linkBack();
  await expectNone(id, 2200);
  assert.equal((await events()).filter(line => line.kind === "pushdrop" && line.box === id).length, 0, "something was held that should not be");
  await settle();
});

test("a card marked done or moved to the Bin during the drop sends none", async () => {
  await tailscaleOff();
  const done = await turnInDrop(TITLES[8], "tailscale disconnected");
  const binned = await turnInDrop(TITLES[9], "tailscale disconnected");
  assert.equal((await post(`/done?box=${done}&v=1`)).status, 200);
  assert.equal((await post(`/bin?box=${binned}`)).status, 200);
  await linkBack();
  await expectNone(done);
  await expectNone(binned, 100);
  const reasons = Object.fromEntries((await linesOfKind("pushdrop", 2, line => [done, binned].includes(line.box))).map(line => [line.box, line.reason]));
  assert.deepEqual(reasons, { [done]: "not the person's turn", [binned]: "card deleted" });
  await settle();
});

test("the late notification is the same message as a live one", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[10], "tailscale disconnected");
  await linkBack();
  await expectNotified(id, PHONE, 1);
  const [late] = notified(id, PHONE);
  assert.deepEqual(late.payload, {
    web_push: 8030,
    notification: {
      title: TITLES[10],
      navigate: `https://fixture.tail0000.ts.net/m?box=${id}`,
      tag: `facilitator-${id}`,
      data: { box: id },
    },
  });
  // the card turns again with the link up, and that live push reads the same
  await reply(id, "a second answer with the link up");
  await expectNotified(id, PHONE, 2);
  assert.deepEqual(notified(id, PHONE)[1].payload, late.payload, "a late push differs from a live one");
  await settle();
});

test("a push held across a board stop and start is not sent: nothing is kept on disk", async () => {
  await tailscaleOff();
  const id = await turnInDrop(TITLES[11], "tailscale disconnected");
  await stopServer();
  await startServer();
  await linkBack();
  await expectNone(id, 2500);
  // the board itself still notifies, as ever, on the next turn
  await reply(id, "a new answer after the restart");
  await expectNotified(id, PHONE, 1);
  await settle();
});

test("the late push line says how late, the let-go lines carry only their listed fields, and no line carries an endpoint, key or title", async () => {
  const all = await events();
  const late = all.filter(line => line.kind === "push" && line.late !== undefined);
  assert.ok(late.length >= 5, `late pushes written ${late.length}: the notifications never came late`);
  for (const line of late) {
    assert.ok(Number.isInteger(line.late) && line.late >= 0 && line.late < 60, `late is ${line.late}`);
    const names = Object.keys(line).filter(name => !["ts", "level", "kind", "box"].includes(name));
    assert.ok(["host", "rec", "late"].every(name => names.includes(name)) && names.every(name => ["host", "rec", "late", "status", "reason"].includes(name)),
      `a late push line carries ${names}`);
  }
  const live = all.filter(line => line.kind === "push" && line.late === undefined);
  assert.ok(live.length >= 3 && live.every(line => !("late" in line)), "a live push carries late");
  const dropped = all.filter(line => line.kind === "pushdrop");
  assert.ok(dropped.length >= 3, `pushdrop lines written ${dropped.length}`);
  for (const line of dropped) {
    assert.deepEqual(Object.keys(line).filter(name => !["ts", "level", "kind", "box"].includes(name)), ["reason"]);
    assert.ok(line.box, "a pushdrop line names no card");
  }
  const everything = all.map(line => JSON.stringify(line)).join("\n");
  const forbidden = [PHONE, PHONE_TWO, pushOrigin, receiverKeys.p256dh, receiverKeys.auth, bridgeCookie, bridgeCookie.split("=")[1],
    "fixture.tail0000.ts.net", "CLI_PRIVATE_SENTINEL", ...TITLES];
  for (const word of forbidden) assert.ok(!everything.includes(word), `${word} reached the log`);
});

test("state.json gains no field from a held push", async () => {
  const saved = await stateFile();
  assert.deepEqual(Object.keys(saved).sort(), firstKeys, "the saved board has a field it did not have before the first drop");
  const control = saved.boxes.find((card: any) => card.title === TITLES[0]);
  const held = saved.boxes.find((card: any) => card.title === TITLES[1]);
  assert.deepEqual(Object.keys(held).sort(), Object.keys(control).sort(), "a card that was held carries a field a live one does not");
  assert.ok(!JSON.stringify(saved).includes("pushheld"), "the held list was written to the saved board");
});
