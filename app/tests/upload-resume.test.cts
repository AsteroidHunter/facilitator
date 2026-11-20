// The attachment upload in pieces: a large file goes up a piece at a time under
// one operation id, the board keeps the pieces in a hidden part file, and an
// upload that stopped is continued where it stopped, also after the board
// itself was restarted. A copied server runs on a free port pair in a temp
// folder with short clocks, and the requests are raw so their pacing is the
// test's own.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { before, after, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const http: typeof import("node:http") = require("node:http");
const { mkdtemp, mkdir, readFile, readdir, rm, stat, utimes, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const STALL_S = 1.0;      // UPLOAD_STALL_TIMEOUT in this fixture
const LIMIT_S = 3.0;      // UPLOAD_TIME_LIMIT in this fixture
const KEEP_S = 6.0;       // UPLOAD_PART_KEEP in this fixture
const OP = "11111111111111111111111111111111";
const pause: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms));

// a real MP4's first bytes, then filler that tells one piece from the next
const MP4_HEAD = Buffer.concat([Buffer.from("00000018", "hex"), Buffer.from("ftypmp42")]);
function video(size: number): Buffer {
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < size; i++) bytes[i] = (i * 7 + (i >> 8)) & 255;
  MP4_HEAD.copy(bytes);
  return bytes;
}

let outer: string, app: string, uploads: string, origin: string, port: number, output = "";
let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable> | null = null;

function send(route: string, pieces: [number, Buffer][], { method = "POST", cut = false, headers = {} }: { method?: string; cut?: boolean; headers?: Record<string, string> } = {}): Promise<UploadRouteAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(body); } catch {}
        resolve({ status: res.statusCode, json, headers: res.headers });
      });
    });
    req.on("error", error => (cut ? resolve({ status: 0, error }) : reject(error)));
    req.flushHeaders();
    (async () => {
      for (const [wait, bytes] of pieces) {
        if (wait) await pause(wait);
        if (!req.destroyed) req.write(bytes);
      }
      if (cut) { await pause(100); req.destroy(); }
      else req.end();
    })();
  });
}
const piece = (name: string, op: string, whole: Buffer, offset: number, length: number) =>
  send("/upload?name=" + encodeURIComponent(name) + "&op=" + op + "&offset=" + offset + "&total=" + whole.length,
    [[0, whole.subarray(offset, offset + length)]]);
const receipt = (op: string) => send("/upload?op=" + op, [], { method: "GET" });
const stored = async () => (await readdir(uploads)).filter(name => !name.startsWith("."));
const parts = async () => (await readdir(uploads)).filter(name => name.endsWith(".part"));

async function start() {
  port = await freePortPair();
  origin = `http://127.0.0.1:${port}`;
  output = "";
  const running = spawn(PYTHON, [path.join(app, "server.py")], {
    cwd: app, env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(outer, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child = running;
  for (const stream of [running.stdout, running.stderr]) stream.on("data", bytes => { output += bytes; });
  const deadline = Date.now() + 15000;
  for (;;) {
    if (running.exitCode !== null) throw new Error(output);
    try { if ((await fetch(origin + "/op?id=fixture-probe-01")).ok) break; } catch {}
    if (Date.now() > deadline) throw new Error("fixture did not start: " + output);
    await pause(25);
  }
}
async function stop() {
  const running = child;
  child = null;
  if (running && running.exitCode === null) { running.kill("SIGTERM"); await once(running, "exit"); }
}

before(async () => {
  outer = await mkdtemp(path.join(tmpdir(), "facilitator-upload-resume-"));
  app = path.join(outer, "app");
  uploads = path.join(outer, "data", "uploads");
  await mkdir(app);
  await mkdir(uploads, { recursive: true });
  let source = await readFile(path.join(ROOT, "server.py"), "utf8");
  for (const [from, to] of [["PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])"],
                            ["UPLOAD_STALL_TIMEOUT = 60.0", `UPLOAD_STALL_TIMEOUT = ${STALL_S}`],
                            ["UPLOAD_TIME_LIMIT = 3600.0", `UPLOAD_TIME_LIMIT = ${LIMIT_S}`],
                            ["UPLOAD_PART_KEEP = 24 * 3600.0", `UPLOAD_PART_KEEP = ${KEEP_S}`],
                            ["UPLOAD_PIECE_MAX = 8 * 1024 * 1024", "UPLOAD_PIECE_MAX = 64 * 1024"]]) {
    const patched = source.replace(from, to);
    assert.notEqual(patched, source, `fixture patch did not apply: ${from}`);
    source = patched;
  }
  await writeFile(path.join(app, "server.py"), source);
  copyBridgeFiles(app);
  await writeFile(path.join(dataOf(app), "seed.json"), JSON.stringify({ title: "Upload fixture", items: [
    { id: "0", bucket: "meta", title: "Fixture card", project: "facilitator", context: "Invented fixture" }] }));
  // a resumable part older than an ordinary upload may take but younger than a
  // resumable one is kept, and one older than that goes, at the start
  const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
  await writeFile(path.join(uploads, ".up-" + "2".repeat(32) + ".part"), "waiting for its next piece");
  await utimes(path.join(uploads, ".up-" + "2".repeat(32) + ".part"), ago(LIMIT_S + 0.5), ago(LIMIT_S + 0.5));
  // older than the keep, so well past a day in a real board
  await writeFile(path.join(uploads, ".up-" + "3".repeat(32) + ".part"), "given up on");
  await utimes(path.join(uploads, ".up-" + "3".repeat(32) + ".part"), ago(KEEP_S + 60), ago(KEEP_S + 60));
  await writeFile(path.join(uploads, ".4-old.part"), "an ordinary one, long stale");
  await utimes(path.join(uploads, ".4-old.part"), ago(LIMIT_S + 60), ago(LIMIT_S + 60));
  await start();
});

after(async () => {
  await stop();
  if (outer) await rm(outer, { recursive: true, force: true });
});

test("at the start a resumable part waits longer than an ordinary one, and goes once it is past its own keep", async () => {
  const left = await parts();
  assert.ok(left.includes(".up-" + "2".repeat(32) + ".part"), "a part still inside its keep was removed");
  assert.ok(!left.includes(".up-" + "3".repeat(32) + ".part"), "a part past its keep stayed");
  assert.ok(!left.includes(".4-old.part"), "an ordinary stale part stayed");
  // the one kept is what a sender asking after its id is told it holds
  assert.deepEqual((await receipt("2".repeat(32))).json, { received: 26 });
});

test("a file sent in pieces is stored whole, byte for byte, and answered from its receipt afterwards", async () => {
  const bytes = video(150 * 1024);
  const size = 60 * 1024;
  let offset = 0, answer: UploadRouteAnswer = { status: 0 };
  while (offset < bytes.length) {
    answer = await piece("Big clip.mp4", OP, bytes, offset, size);
    assert.equal(answer.status, 200, JSON.stringify(answer.json));
    offset = Math.min(bytes.length, offset + size);
    if (offset < bytes.length) {
      assert.deepEqual(answer.json, { received: offset });
      assert.deepEqual((await receipt(OP)).json, { received: offset }, "the board says how far it is");
      assert.equal((await parts()).includes(".up-" + OP + ".part"), true);
    }
  }
  assert.match(answer.json.url, /^\/uploads\/\d+-Big%20clip\.mp4$/);
  const name = decodeURIComponent(answer.json.url.slice("/uploads/".length));
  assert.deepEqual(await readFile(path.join(uploads, name)), bytes);
  assert.equal((await stat(path.join(uploads, name))).mode & 0o777, 0o600);
  assert.equal((await parts()).includes(".up-" + OP + ".part"), false, "the part was left behind");
  assert.deepEqual((await receipt(OP)).json, { url: answer.json.url, size: bytes.length });
  // the last piece sent again, as after an answer lost on the way: the same file, not a second copy
  const count = (await stored()).length;
  const again = await piece("Big clip.mp4", OP, bytes, 120 * 1024, 30 * 1024);
  assert.equal(again.status, 200);
  assert.equal(again.json.url, answer.json.url);
  assert.equal(again.json.replayed, true);
  assert.equal((await stored()).length, count);
  const other = await piece("Other.mp4", OP, bytes, 0, 1000);
  assert.equal(other.status, 409);
  assert.match(other.json.error, /another file/);
});

test("a piece that does not follow on is told where the board is, and the upload goes on from there", async () => {
  const op = "44444444444444444444444444444444", bytes = video(100 * 1024);
  assert.equal((await piece("a.mp4", op, bytes, 0, 40 * 1024)).status, 200);
  const early = await piece("a.mp4", op, bytes, 60 * 1024, 40 * 1024);
  assert.equal(early.status, 409);
  assert.deepEqual(early.json.received, 40 * 1024);
  const same = await piece("a.mp4", op, bytes, 0, 40 * 1024);
  assert.equal(same.status, 409, "a piece already in is not appended a second time");
  assert.equal(same.json.received, 40 * 1024);
  assert.deepEqual((await receipt(op)).json, { received: 40 * 1024 });
  const rest = await piece("a.mp4", op, bytes, 40 * 1024, 60 * 1024);
  assert.equal(rest.status, 200, JSON.stringify(rest.json));
  const name = decodeURIComponent(rest.json.url.slice("/uploads/".length));
  assert.deepEqual(await readFile(path.join(uploads, name)), bytes);
});

test("a piece cut off half way adds nothing, so the board is only ever a clean prefix", async () => {
  const op = "55555555555555555555555555555555", bytes = video(100 * 1024);
  assert.equal((await piece("cut.mp4", op, bytes, 0, 30 * 1024)).status, 200);
  const cut = await send("/upload?name=cut.mp4&op=" + op + "&offset=" + 30 * 1024 + "&total=" + bytes.length,
    [[0, bytes.subarray(30 * 1024, 50 * 1024)]], { cut: true, headers: { "Content-Length": String(40 * 1024) } });
  assert.equal(cut.status, 0);
  await pause(300);
  assert.deepEqual((await receipt(op)).json, { received: 30 * 1024 }, "half a piece was kept");
  assert.equal((await piece("cut.mp4", op, bytes, 30 * 1024, 35 * 1024)).status, 200);
  const last = await piece("cut.mp4", op, bytes, 65 * 1024, 35 * 1024);
  const name = decodeURIComponent(last.json.url.slice("/uploads/".length));
  assert.deepEqual(await readFile(path.join(uploads, name)), bytes);
});

test("a piece that goes quiet is cut on the silence clock and adds nothing", async () => {
  const op = "66666666666666666666666666666666", bytes = video(100 * 1024);
  assert.equal((await piece("quiet.mp4", op, bytes, 0, 20 * 1024)).status, 200);
  const started = Date.now();
  const answer = await send("/upload?name=quiet.mp4&op=" + op + "&offset=" + 20 * 1024 + "&total=" + bytes.length,
    [[0, bytes.subarray(20 * 1024, 30 * 1024)], [(STALL_S + 1.5) * 1000, Buffer.alloc(10)]]);
  assert.equal(answer.status, 408);
  assert.ok((Date.now() - started) / 1000 < STALL_S + 2.5);
  assert.deepEqual((await receipt(op)).json, { received: 20 * 1024 });
});

test("the pieces survive the board being restarted, and the upload ends where it was left", async () => {
  const op = "77777777777777777777777777777777", bytes = video(90 * 1024);
  assert.equal((await piece("restart.mp4", op, bytes, 0, 50 * 1024)).status, 200);
  await stop();
  await start();
  const asked = await receipt(op);
  assert.deepEqual(asked.json, { received: 50 * 1024 });
  const rest = await piece("restart.mp4", op, bytes, asked.json.received, 40 * 1024);
  assert.equal(rest.status, 200, JSON.stringify(rest.json));
  const name = decodeURIComponent(rest.json.url.slice("/uploads/".length));
  assert.deepEqual(await readFile(path.join(uploads, name)), bytes);
});

test("a file that is not what its name says is refused at its last piece, and its part is let go", async () => {
  const op = "88888888888888888888888888888888", page = Buffer.from("<!doctype html><html><body>" + "x".repeat(70 * 1024));
  assert.equal((await piece("holiday.png", op, page, 0, 40 * 1024)).status, 200);
  const last = await piece("holiday.png", op, page, 40 * 1024, page.length - 40 * 1024);
  assert.equal(last.status, 415);
  assert.match(last.json.error, /not a PNG picture/);
  assert.equal((await parts()).includes(".up-" + op + ".part"), false, "a refused file's part was kept");
  assert.equal((await receipt(op)).status, 404);
});

test("a text file sent in pieces is served as plain text, and one that is not text is refused at its last piece", async () => {
  const op = "e".repeat(32), page = Buffer.from("<!doctype html><html><body><script>parent.pwned = 1</script>" + "x".repeat(70 * 1024));
  assert.equal((await piece("trace.log", op, page, 0, 40 * 1024)).status, 200);
  const last = await piece("trace.log", op, page, 40 * 1024, page.length - 40 * 1024);
  assert.equal(last.status, 200, JSON.stringify(last.json));
  const served = await fetch(origin + last.json.url);
  assert.equal(served.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(served.headers.get("x-content-type-options"), "nosniff");
  assert.equal(served.headers.get("content-security-policy"), "sandbox");
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), page);
  const binary = "f".repeat(32), bytes = video(70 * 1024);
  assert.equal((await piece("trace.log", binary, bytes, 0, 40 * 1024)).status, 200);
  const refused = await piece("trace.log", binary, bytes, 40 * 1024, bytes.length - 40 * 1024);
  assert.equal(refused.status, 415);
  assert.match(refused.json.error, /not a text file/);
  assert.equal((await parts()).includes(".up-" + binary + ".part"), false, "a refused file's part was kept");
});

test("what cannot be a piece is refused before a byte is kept", async () => {
  const bytes = video(10 * 1024), before = await parts();
  const noId = await send("/upload?name=a.mp4&offset=0&total=10240", [[0, bytes]]);
  assert.equal(noId.status, 400);
  assert.match(noId.json.error, /upload id/);
  const badId = await send("/upload?name=a.mp4&op=not-an-id&offset=0&total=10240", [[0, bytes]]);
  assert.equal(badId.status, 400);
  const word = await send("/upload?name=a.mp4&op=" + "9".repeat(32) + "&offset=x&total=10240", [[0, bytes]]);
  assert.equal(word.status, 400);
  const empty = await send("/upload?name=a.mp4&op=" + "9".repeat(32) + "&offset=0&total=0", [[0, bytes]]);
  assert.equal(empty.status, 400);
  const large = await send("/upload?name=a.mp4&op=" + "9".repeat(32) + "&offset=0&total=" + (100 * 1024 * 1024 + 1), [[0, bytes]]);
  assert.equal(large.status, 413);
  const past = await send("/upload?name=a.mp4&op=" + "9".repeat(32) + "&offset=0&total=100", [[0, bytes]]);
  assert.equal(past.status, 400, "a piece longer than the file said");
  assert.match(past.json.error, /does not fit/);
  const type = await send("/upload?name=page.html&op=" + "9".repeat(32) + "&offset=0&total=10240", [[0, bytes]]);
  assert.equal(type.status, 415);
  const heavy = await send("/upload?name=a.mp4&op=" + "9".repeat(32) + "&offset=0&total=1000000", [], { headers: { "Content-Length": String(65 * 1024) }, cut: true });
  assert.equal(heavy.status, 413);
  assert.deepEqual(await parts(), before, "a refused piece left a part");
});

test("a file under the piece size still goes in one request, as it always did", async () => {
  const bytes = video(3 * 1024);
  const whole = await send("/upload?name=small.mp4&op=" + "a".repeat(32), [[0, bytes]]);
  assert.equal(whole.status, 200);
  const name = decodeURIComponent(whole.json.url.slice("/uploads/".length));
  assert.deepEqual(await readFile(path.join(uploads, name)), bytes);
});

test("while the board runs, a new upload lets go of a part given up on past its keep, and keeps the rest", async () => {
  const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
  const stale = ".up-" + "b".repeat(32) + ".part", fresh = ".up-" + "c".repeat(32) + ".part";
  // a message taken back a day ago never asks for its part again; one still on its way will
  await writeFile(path.join(uploads, stale), "given up on");
  await utimes(path.join(uploads, stale), ago(KEEP_S + 60), ago(KEEP_S + 60));
  await writeFile(path.join(uploads, fresh), "waiting for its next piece");
  // the parts were last looked over more than UPLOAD_TIME_LIMIT ago
  await pause(LIMIT_S * 1000 + 300);
  const op = "d".repeat(32), bytes = video(100 * 1024);
  assert.deepEqual((await piece("new.mp4", op, bytes, 0, 40 * 1024)).json, { received: 40 * 1024 });
  const left = await parts();
  assert.ok(!left.includes(stale), "a part past its keep stayed while the board ran");
  assert.ok(left.includes(fresh), "a part inside its keep was let go");
  assert.ok(left.includes(".up-" + op + ".part"), "the new upload's own part was let go");
});
