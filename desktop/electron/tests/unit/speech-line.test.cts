// the speech line (ts/speech-line.ts) against a stub board and a stub provider on this Mac: the board's end of the
// line (GET /speech/line as Server-Sent Events, the answers and reports posted back) is a small server written here,
// and the keys are the real store (ts/speech-keys.ts) with a fake safeStorage. nothing reaches a real service and no
// key is a real one
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const http: typeof import("node:http") = require("node:http");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { SpeechLine }: import("../../ts/speech-line").Api = require("../../src/speech-line");
const { SpeechKeys }: import("../../ts/speech-keys").Api = require("../../src/speech-keys");

const CARTESIA = "fake-cartesia-key-for-the-line-tests";
const ASSEMBLY = "fake-assemblyai-key-for-the-line-tests";
const COOKIE = "facilitator_window_1=PASSVALUE";

type Seen = { method: string; url: string; headers: import("node:http").IncomingHttpHeaders; body: string };

function listen(server: import("node:http").Server): Promise<number> {
  return new Promise(done => server.listen(0, "127.0.0.1", () => done((server.address() as import("node:net").AddressInfo).port)));
}

// the providers' token calls: Cartesia's /access-token and AssemblyAI's /v1/token, taking only the keys named, and
// answering with the status a test sets
function provider() {
  const calls: { path: string; auth: string | undefined; body: unknown }[] = [];
  const how = { status: 0 as number, code: "" };
  const server = http.createServer((request, response) => {
    let text = "";
    request.on("data", chunk => { text += chunk; });
    request.on("end", () => {
      const auth = request.headers.authorization;
      calls.push({ path: request.url!, auth, body: JSON.parse(text || "null") });
      const good = auth === "Bearer " + CARTESIA || auth === ASSEMBLY;
      const status = how.status || (good ? 200 : 401);
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(status === 200 ? { token: "tok-" + calls.length } : { error_code: how.code || undefined }));
    });
  });
  return { server, calls, how };
}

// the board's end: the line held open (send writes a request down it, end closes it), the posts recorded
function board(opts: { lineStatus?: number } = {}) {
  const posts: { route: string; body: any; headers: import("node:http").IncomingHttpHeaders }[] = [];
  const lines: Seen[] = [];
  const state = { response: null as import("node:http").ServerResponse | null, opened: 0, status: opts.lineStatus ?? 200 };
  const server = http.createServer((request, response) => {
    let text = "";
    request.on("data", chunk => { text += chunk; });
    request.on("end", () => {
      if (request.method === "GET" && request.url === "/speech/line") {
        lines.push({ method: "GET", url: request.url, headers: request.headers, body: "" });
        if (state.status !== 200) { response.writeHead(state.status); response.end(); return; }
        state.opened += 1;
        state.response = response;
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write("retry: 2000\n: open\n\n");
        response.on("close", () => { if (state.response === response) state.response = null; });
      } else {
        posts.push({ route: request.url!, body: JSON.parse(text || "null"), headers: request.headers });
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ ok: true }));
      }
    });
  });
  const send = (request: unknown) => state.response!.write("data: " + JSON.stringify(request) + "\n\n");
  const end = () => state.response?.end();
  return { server, posts, lines, state, send, end };
}

async function until(check: () => boolean, ms = 4000) {
  const ends = Date.now() + ms;
  while (Date.now() < ends) { if (check()) return true; await new Promise(done => setTimeout(done, 15)); }
  return check();
}

async function setup(boardOpts?: { lineStatus?: number }, how: { proven?: boolean; retryMs?: number; cookie?: string } = {}) {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "speech-line-test-"));
  const b = board(boardOpts), p = provider();
  const bp = await listen(b.server), pp = await listen(p.server);
  const origin = "http://127.0.0.1:" + bp;
  const log: LogLine[] = [];
  const crypto: SpeechCrypto = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async plain => Buffer.from("sealed:" + Buffer.from(plain).reverse().toString("latin1"), "latin1"),
    decryptStringAsync: async cipher => ({ shouldReEncrypt: false, result: Buffer.from(cipher.toString("latin1").slice(7), "latin1").reverse().toString() }),
  };
  const keys = new SpeechKeys({ file: path.join(dir, "speech-keys.json"), crypto, log: l => log.push(l) });
  await keys.unlock();
  const proof = { proven: how.proven ?? true };
  const line = new SpeechLine({
    origin: () => origin, proves: o => proof.proven && o === origin, cookie: async () => how.cookie ?? COOKIE,
    keys, hosts: { cartesia: "http://127.0.0.1:" + pp, assemblyai: "http://127.0.0.1:" + pp }, log: l => log.push(l),
    retryMs: how.retryMs ?? 40,
  });
  const done = () => {
    line.stop();
    b.end();
    b.server.close(); b.server.closeAllConnections(); p.server.close(); p.server.closeAllConnections();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { line, keys, b, p, log, origin, proof, done, dir };
}

const ID = (n: number) => String(n).padStart(16, "0");
const answers = (t: Awaited<ReturnType<typeof setup>>) => t.b.posts.filter(post => post.route === "/speech/answer").map(post => post.body);

test("the line names the board's own origin and carries the window cookie, never the agent key, and the app reports what it holds at once", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    const head = t.b.lines[0].headers;
    assert.equal(head.origin, t.origin);
    assert.equal(head.cookie, COOKIE);
    assert.equal(head.authorization, undefined);
    assert.equal(head.accept, "text/event-stream");
    assert.ok(await until(() => t.b.posts.some(post => post.route === "/speech/held")));
    assert.deepEqual(t.b.posts.find(post => post.route === "/speech/held")!.body, { keys: { cartesia: "ok" } });
    assert.equal(t.line.open, true);
  } finally { t.done(); }
});

test("a token request is answered with a token made with the key held, for sixty seconds, and the key is in no answer", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.send({ id: ID(1), op: "token", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 1));
    assert.deepEqual(answers(t)[0], { id: ID(1), token: "tok-1" });
    assert.deepEqual(t.p.calls[0], { path: "/access-token", auth: "Bearer " + CARTESIA, body: { grants: { stt: true }, expires_in: 60 } });
    // the answer carries the cookie and the origin as the line does
    const post = t.b.posts.find(p => p.route === "/speech/answer")!;
    assert.equal(post.headers.cookie, COOKIE);
    assert.equal(post.headers.origin, t.origin);
    // two requests at once, each answered on its own id
    t.b.send({ id: ID(2), op: "token", provider: "cartesia" });
    t.b.send({ id: ID(3), op: "token", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 3));
    assert.deepEqual(answers(t).slice(1).map(a => a.id).sort(), [ID(2), ID(3)]);
    assert.equal(new Set(answers(t).map(a => a.token)).size, 3);
    assert.ok(!JSON.stringify(t.b.posts).includes(CARTESIA));
    assert.ok(!JSON.stringify(t.log).includes(CARTESIA) && !JSON.stringify(t.log).includes("tok-"));
  } finally { t.done(); }
});

test("a token the provider refuses marks the key refused and tells the board; no key held is failed; another failure marks nothing", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.send({ id: ID(1), op: "token", provider: "assemblyai" });                // nothing held for it
    assert.ok(await until(() => answers(t).length === 1));
    assert.deepEqual(answers(t)[0], { id: ID(1), kind: "failed" });
    t.p.how.status = 503;
    t.b.send({ id: ID(2), op: "token", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 2));
    assert.deepEqual(answers(t)[1], { id: ID(2), kind: "unreachable" });
    assert.deepEqual(t.keys.held(), { cartesia: "ok" });
    t.p.how.status = 401;
    t.b.send({ id: ID(3), op: "token", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 3));
    assert.deepEqual(answers(t)[2], { id: ID(3), kind: "refused" });
    assert.deepEqual(t.keys.held(), { cartesia: "refused" });
    assert.ok(await until(() => t.b.posts.filter(post => post.route === "/speech/held").length === 2));
    assert.deepEqual(t.b.posts.filter(post => post.route === "/speech/held")[1].body, { keys: { cartesia: "refused" } });
    t.p.how.status = 402;
    t.b.send({ id: ID(4), op: "token", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 4));
    assert.deepEqual(answers(t)[3], { id: ID(4), kind: "no-credit" });
  } finally { t.done(); }
});

test("an added key is checked with a 10-second token and held only when the provider takes it", async () => {
  const t = await setup();
  try {
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.send({ id: ID(1), op: "add", provider: "cartesia", key: "wrong-fake-key" });
    assert.ok(await until(() => answers(t).length === 1));
    assert.deepEqual(answers(t)[0], { id: ID(1), kind: "refused" });
    assert.deepEqual(t.keys.held(), {});
    t.b.send({ id: ID(2), op: "add", provider: "cartesia", key: CARTESIA });
    assert.ok(await until(() => answers(t).length === 2));
    assert.deepEqual(answers(t)[1], { id: ID(2), kind: "ok" });
    assert.deepEqual(t.p.calls[1].body, { grants: { stt: true }, expires_in: 10 });
    assert.deepEqual(t.keys.held(), { cartesia: "ok" });
    t.b.send({ id: ID(3), op: "add", provider: "assemblyai", key: ASSEMBLY });
    assert.ok(await until(() => answers(t).length === 3));
    assert.deepEqual(t.p.calls[2], { path: "/v1/token", auth: ASSEMBLY, body: { product: "streaming", expires_in_seconds: 10 } });
    assert.deepEqual(t.keys.held(), { cartesia: "ok", assemblyai: "ok" });
    // a key whose account has no credit is held, and the answer says so
    t.p.how.status = 402;
    t.b.send({ id: ID(4), op: "add", provider: "cartesia", key: CARTESIA + "-b" });
    assert.ok(await until(() => answers(t).length === 4));
    assert.deepEqual(answers(t)[3], { id: ID(4), kind: "no-credit" });
    assert.equal(t.keys.key("cartesia"), CARTESIA + "-b");
    // a provider that cannot be reached holds nothing new
    t.p.how.status = 500;
    t.b.send({ id: ID(5), op: "add", provider: "cartesia", key: CARTESIA + "-c" });
    assert.ok(await until(() => answers(t).length === 5));
    assert.deepEqual(answers(t)[4], { id: ID(5), kind: "unreachable" });
    assert.equal(t.keys.key("cartesia"), CARTESIA + "-b");
    assert.ok(!JSON.stringify(t.b.posts).includes(CARTESIA) && !JSON.stringify(t.log).includes(CARTESIA));
  } finally { t.done(); }
});

test("a moved key is kept, read back and proved with one token, and the board is told ok; a refused one is held marked", async () => {
  const t = await setup();
  try {
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.send({ id: ID(1), op: "move", provider: "cartesia", key: CARTESIA });
    assert.ok(await until(() => answers(t).length === 1));
    assert.deepEqual(answers(t)[0], { id: ID(1), kind: "ok" });
    assert.equal(t.keys.key("cartesia"), CARTESIA);
    assert.equal(await t.keys.readBack("cartesia"), CARTESIA);
    assert.equal(t.p.calls.length, 1);
    assert.deepEqual(t.p.calls[0].body, { grants: { stt: true }, expires_in: 10 });
    assert.ok(!fs.readFileSync(path.join(t.dir, "speech-keys.json"), "utf8").includes(CARTESIA));
    // a key the provider no longer takes is the person's all the same: held, marked, and ok, so the file lets it go
    t.p.how.status = 401;
    t.b.send({ id: ID(2), op: "move", provider: "assemblyai", key: ASSEMBLY });
    assert.ok(await until(() => answers(t).length === 2));
    assert.deepEqual(answers(t)[1], { id: ID(2), kind: "ok" });
    assert.deepEqual(t.keys.held(), { cartesia: "ok", assemblyai: "refused" });
    // a provider that cannot be reached leaves the store as it was, and the board's file for the next try
    t.p.how.status = 503;
    t.b.send({ id: ID(3), op: "move", provider: "cartesia", key: CARTESIA + "-2" });
    assert.ok(await until(() => answers(t).length === 3));
    assert.deepEqual(answers(t)[2], { id: ID(3), kind: "unreachable" });
    assert.equal(t.keys.key("cartesia"), CARTESIA, "the key the app held is back");
    t.b.send({ id: ID(4), op: "move", provider: "nobody", key: CARTESIA });
    assert.ok(await until(() => answers(t).length === 4));
    assert.deepEqual(answers(t)[3], { id: ID(4), kind: "failed" });
    assert.ok(!JSON.stringify(t.b.posts).includes(CARTESIA) && !JSON.stringify(t.log).includes(CARTESIA));
  } finally { t.done(); }
});

test("a removal deletes the key from the store and is answered ok", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.send({ id: ID(1), op: "remove", provider: "cartesia" });
    assert.ok(await until(() => answers(t).length === 1));
    assert.deepEqual(answers(t)[0], { id: ID(1), kind: "ok" });
    assert.deepEqual(t.keys.held(), {});
    assert.ok(!fs.readFileSync(path.join(t.dir, "speech-keys.json"), "utf8").includes("cipher"));
  } finally { t.done(); }
});

test("a request of the wrong shape is not answered and does nothing", async () => {
  const t = await setup();
  try {
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    for (const request of [{ id: "short", op: "token", provider: "cartesia" }, { id: ID(1), op: "dump", provider: "cartesia" },
                           { id: ID(2), op: "add", provider: "cartesia", key: "has a space" }, { id: ID(3), op: "add", provider: "cartesia", key: 5 },
                           { id: ID(4), op: "token", provider: 5 }, "text", null]) {
      t.b.send(request);
    }
    t.b.state.response!.write("data: not json\n\n: a comment\n\nretry: 5\n\n");
    t.b.send({ id: ID(9), op: "add", provider: "cartesia", key: CARTESIA });      // and a good one after them all
    assert.ok(await until(() => answers(t).length >= 1));
    // bad ids and ops are dropped; a good id with a provider it has no call for, or a key that is not, is answered failed
    assert.ok(answers(t).every(a => [ID(2), ID(3), ID(4), ID(9)].includes(a.id)));
    assert.ok(answers(t).every(a => a.id === ID(9) || a.kind === "failed"));
    assert.deepEqual(t.keys.held(), { cartesia: "ok" });
  } finally { t.done(); }
});

test("a line that ends is opened again, and the app reports what it holds again", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    t.b.end();
    assert.ok(await until(() => t.b.state.opened === 2));
    assert.ok(await until(() => t.b.posts.filter(post => post.route === "/speech/held").length === 2));
    assert.equal(t.log.filter(l => l.kind === "speech-line" && l.event === "opened").length, 2);
  } finally { t.done(); }
});

test("a board that refuses the line, a second line or the lock's 401, is asked again without a word in the log each time", async () => {
  const t = await setup({ lineStatus: 409 });
  try {
    t.line.start();
    assert.ok(await until(() => t.b.lines.length >= 3));
    assert.deepEqual(t.log.filter(l => l.kind === "speech-line"), []);
    t.b.state.status = 200;
    assert.ok(await until(() => t.b.state.opened === 1));
  } finally { t.done(); }
  const other = await setup({ lineStatus: 500 });
  try {
    other.line.start();
    assert.ok(await until(() => other.b.lines.length >= 2));
    assert.ok(other.log.some(l => l.kind === "speech-line" && l.event === "refused" && l.status === 500));
  } finally { other.done(); }
});

test("the line is opened only to a board the guard has shown to be this folder's own, at a ready, and a word that takes the proof away closes it", async () => {
  const t = await setup(undefined, { proven: false, retryMs: 5000 });
  try {
    t.line.start();
    await new Promise(done => setTimeout(done, 150));
    assert.equal(t.b.lines.length, 0, "no line to a board that is not proven");
    t.proof.proven = true;
    t.line.onGuardEvent({ event: "pass" });                       // the guard's own words say nothing about the board
    t.line.onGuardEvent({ event: "hello" });
    await new Promise(done => setTimeout(done, 100));
    assert.equal(t.b.lines.length, 0);
    t.line.onGuardEvent({ event: "ready", mode: "owned" });       // a ready is the time to open it, before the pause is out
    assert.ok(await until(() => t.b.state.opened === 1, 1000));
    t.proof.proven = false;
    t.line.onGuardEvent({ event: "stopping" });                   // the board is going: the line is closed at once
    assert.ok(await until(() => !t.line.open, 1000));
    assert.ok(await until(() => t.b.state.response === null, 1000));
  } finally { t.done(); }
});

test("with no window cookie the line is opened with the origin alone, as a board without its lock takes it", async () => {
  const t = await setup(undefined, { cookie: "" });
  try {
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    assert.equal(t.b.lines[0].headers.cookie, undefined);
    assert.equal(t.b.lines[0].headers.origin, t.origin);
  } finally { t.done(); }
});

test("the app keeps no listening socket of its own", async () => {
  const t = await setup();
  try {
    await t.keys.keep("cartesia", CARTESIA);
    t.line.start();
    assert.ok(await until(() => t.b.state.opened === 1));
    const source = fs.readFileSync(path.join(__dirname, "..", "..", "ts", "speech-line.ts"), "utf8");
    assert.ok(!/\.listen\(|createServer|net\.Server/.test(source));
  } finally { t.done(); }
});
