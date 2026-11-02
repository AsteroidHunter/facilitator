// When the board writes a page death to the client log, it also saves the macOS
// log's lines about Chrome around that moment, once, bounded, beside the client
// log. `log show` is stubbed by a script the test writes; the real one is never
// run here and the suite never touches port 8877.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { createServer }: typeof import("node:http") = require("node:http");
const { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");

async function freePort() {
  const probe = createServer();
  await new Promise<void>((resolve, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", resolve); });
  const chosen = (probe.address() as import("node:net").AddressInfo).port;
  await new Promise(resolve => probe.close(resolve));
  return chosen;
}

// a board in a scratch copy, with the log tool set to `stub` (a script body, or
// null for a path that does not exist)
async function board(stub: string | null, extra: Record<string, string> = {}) {
  const outer = await mkdtemp(path.join(tmpdir(), "facilitator-chromelog-"));
  const fixtureDir = path.join(outer, "app"), logs = path.join(outer, "logs"), calls = path.join(outer, "calls.txt");
  await mkdir(fixtureDir);
  const tool = stub === null ? path.join(outer, "no-such-tool") : path.join(outer, "log-stub");
  if (stub !== null) {
    await writeFile(tool, `#!/bin/sh\necho "$@" >> '${calls}'\n${stub}\n`);
    await chmod(tool, 0o755);
  }
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const source = await readFile(path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])")
    .replace('TAILSCALE_APP = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"',
             'TAILSCALE_APP = "/facilitator-test/no-tailscale-app"');
  assert.notEqual(patched, source);
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  require("./fixture-auth.cts").copyBridgeFiles(fixtureDir);
  const child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: logs,
           FACILITATOR_LOG_SHOW: tool, ...extra },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) { stream.setEncoding("utf8"); stream.on("data", c => { output += c; }); }
  const deadline = Date.now() + 5000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`fixture server exited:\n${output}`);
    try { if ((await fetch(origin + "/state")).ok) break; } catch {}
    if (Date.now() > deadline) throw new Error(`fixture server did not start:\n${output}`);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  return {
    origin, logs, calls,
    async send(message: string, late = 20000) {
      const r = await fetch(origin + "/clientlog", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ page: "board", client: "chrome", window: "0123456789abcdef",
          reports: [{ kind: "error", message, file: "", line: 0, late, count: 1 }] }),
      });
      return r.status;
    },
    async files(prefix: string) { try { return (await readdir(logs)).filter(n => n.startsWith(prefix)).sort(); } catch { return []; } },
    async callCount() { try { return (await readFile(calls, "utf8")).split("\n").filter(Boolean).length; } catch { return 0; } },
    async until(check: () => unknown) {
      for (let i = 0; i < 100; i++) { if (await check()) return true; await new Promise(r => setTimeout(r, 50)); }
      return false;
    },
    async serverLog() {
      let text = "";
      for (const n of await this.files("server-")) text += await readFile(path.join(logs, n), "utf8");
      return text;
    },
    async stop() {
      if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
      await rm(outer, { recursive: true, force: true });
    },
  };
}

const DEATH = "the page stopped without closing: window abc (v0.3.77), open 5 min";

test("a page death saves one bounded query's output beside the client log", async () => {
  const b = await board('echo "2026-11-02 00:13:39.756 Df fontd[718:1] client process (pid 18709) either cancelled the connection or exited"');
  try {
    assert.equal(await b.send(DEATH), 200);
    assert.ok(await b.until(async () => (await b.files("chromelog-")).length === 1), "a chromelog file");
    const [name] = await b.files("chromelog-");
    const text = await readFile(path.join(b.logs, name), "utf8");
    assert.match(text, /pid 18709\) either cancelled the connection or exited/);
    assert.equal(await b.callCount(), 1, "one query for one death");
    const args = (await readFile(b.calls, "utf8")).trim();
    assert.match(args, /^show --style compact --start \d{4}-\d\d-\d\d \d\d:\d\d:\d\d --end \d{4}-\d\d-\d\d \d\d:\d\d:\d\d --predicate /);
    assert.match(args, /Google Chrome/);
    assert.ok(await b.until(async () => /chromelog_saved/.test(await b.serverLog())), "said in the server log");
    assert.ok((await b.files("client-")).length >= 1, "the client log line is still written");
  } finally { await b.stop(); }
});

test("other reports start no query, and a second death starts a second one", async () => {
  const b = await board("echo line");
  try {
    await b.send("Cannot read properties of null");
    await b.send("the page last keys: composer 3 chars");
    await new Promise(r => setTimeout(r, 400));
    assert.equal(await b.callCount(), 0, "only a death asks the macOS log");
    await b.send(DEATH);
    await b.send(DEATH + " again");
    assert.ok(await b.until(async () => (await b.callCount()) === 2));
  } finally { await b.stop(); }
});

test("the saved file is cut at the size cap", async () => {
  const b = await board("head -c 600000 /dev/zero | tr '\\\\0' 'x'");
  try {
    await b.send(DEATH);
    assert.ok(await b.until(async () => (await b.files("chromelog-")).length === 1));
    const [name] = await b.files("chromelog-");
    const size = (await readFile(path.join(b.logs, name))).length;
    assert.ok(size > 200000 && size <= 256 * 1024 + 300, "size " + size);
  } finally { await b.stop(); }
});

test("a slow tool is stopped and skipped, and said in the server log", async () => {
  const b = await board("exec sleep 20", { FACILITATOR_LOG_SHOW_SECONDS: "0.5" });
  try {
    assert.equal(await b.send(DEATH), 200, "the report itself is answered at once");
    assert.ok(await b.until(async () => /chromelog_skipped.*too slow/s.test(await b.serverLog())), "skip noted");
    assert.deepEqual(await b.files("chromelog-"), []);
  } finally { await b.stop(); }
});

test("a missing tool is skipped quietly", async () => {
  const b = await board(null);
  try {
    assert.equal(await b.send(DEATH), 200);
    assert.ok(await b.until(async () => /chromelog_skipped.*no log tool/s.test(await b.serverLog())), "skip noted");
    assert.deepEqual(await b.files("chromelog-"), []);
  } finally { await b.stop(); }
});
