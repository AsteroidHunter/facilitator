// What the board writes about its owner's work (state, transcript, logs, the
// push key, settings, token counts, uploads) can be read by the owner's Mac
// account alone, whatever the account's umask. A board that earlier left such
// files readable by other accounts is tightened when it starts, and nothing
// that is not the board's own is touched.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs") = require("node:fs");
const { mkdtemp, rm }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { ROOT, startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const day: (back: number) => string = back => new Date(Date.now() - back * 864e5).toISOString().slice(0, 10);
const claudeLine = JSON.stringify({
  type: "assistant", timestamp: day(1) + "T10:00:00Z",
  message: { id: "msg_private", role: "assistant", content: [{ type: "text", text: "invented words" }],
             usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 5 } },
});

const boards: BoardFixture[] = [];
let home: string, umask: number, scratch: string;

// the account's umask is pinned loose for these tests: that is the case a file
// made with a plain open() is readable by others in
before(() => {
  umask = process.umask(0o022);
  home = fs.mkdtempSync(path.join(tmpdir(), "facilitator-private-home-"));
  fs.mkdirSync(path.join(home, ".claude", "projects", "p"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", "projects", "p", "s.jsonl"), claudeLine + "\n");
  scratch = fs.mkdtempSync(path.join(tmpdir(), "facilitator-private-scratch-"));
});

after(async () => {
  for (const board of boards) await board.stop();
  process.umask(umask);
  await rm(home, { recursive: true, force: true });
  await rm(scratch, { recursive: true, force: true });
});

async function board() {
  const b = await startBoard({ extra: ["tokens.py"], env: { HOME: home, TZ: "UTC" } });
  boards.push(b);
  return b;
}

// the board does everything that writes a file of its own
async function exercise(b: BoardFixture) {
  assert.equal((await b.call("POST", "/send?box=0", "a first message")).status, 200);
  assert.equal((await b.call("GET", "/push/key")).status, 200);
  assert.equal((await b.call("POST", "/settings", JSON.stringify({ bgcolor: "#336699" }))).status, 200);
  assert.equal((await b.call("GET", "/tokens/daily?days=3")).status, 200);
  const deadline = Date.now() + 5000;
  while (!fs.existsSync(path.join(b.data, "transcript.jsonl")) && Date.now() < deadline)
    await new Promise(resolve => setTimeout(resolve, 25));
}

const mode: (file: string) => number = file => fs.lstatSync(file).mode & 0o777;
const logsOf = (b: BoardFixture, pattern: RegExp) => fs.readdirSync(b.logs).filter(name => pattern.test(name)).map(name => path.join(b.logs, name));
const octal: (file: string) => string = file => `${path.basename(file)} is ${mode(file).toString(8)}`;

test("every file a fresh board writes is readable by its owner alone", async () => {
  const b = await board();
  await exercise(b);
  const written = ["state.json", "transcript.jsonl", "settings.json", "vapid-key.pem", "tokens-cache.json", "server.lock"]
    .map(name => path.join(b.data, name));
  written.push(...logsOf(b, /^server-\d{8}(\.\d+)?\.log$/));
  assert.ok(written.length >= 7, "the server's log file is among them");
  for (const file of written) assert.ok(fs.existsSync(file), `${path.basename(file)} was not written`);
  const loose = written.filter(file => mode(file) & 0o077).map(octal);
  assert.deepEqual(loose, [], "files other accounts can read");
  assert.equal(mode(b.data), 0o700, "data/ itself can be listed by other accounts");
});

test("files an earlier board left readable by others are tightened at startup, and only those", async () => {
  const b = await board();
  await exercise(b);
  // a lane's notes folder at the clone's top is that project's, not the board's
  const internal = path.join(b.outer, "facilitator-internal");
  const uploads = path.join(b.data, "uploads");
  const legacyUploads = path.join(b.data, "uploads-old");
  const outside = path.join(scratch, "not-the-boards.txt");
  const theirs = [outside, path.join(internal, "lane-notes.md"), path.join(b.logs, "notes.txt"),
    path.join(b.app, "server.py"), path.join(b.app, "index.html"), path.join(b.data, "seed.json")];
  const oldBackup = "state.json.bak-20200101T000000";
  const ours = ["state.json", oldBackup, "state.tmp", "transcript.jsonl", "settings.json", "settings.json.tmp",
    "settings.json.bad-20200101T000000", "vapid-key.pem", "bridge-auth.json", "tokens-cache.json", "claude-limits.json",
    "server.lock"].map(name => path.join(b.data, name));
  const olderLogs = ["server-20200101.log", "client-20200101.jsonl", "bridge-20200101.log"].map(name => path.join(b.logs, name));
  const kept = [path.join(uploads, "picture.png"), path.join(uploads, ".half.part"), path.join(legacyUploads, "old.png")];

  await b.restart(async () => {
    fs.mkdirSync(uploads, { recursive: true });
    fs.mkdirSync(legacyUploads, { recursive: true });
    fs.mkdirSync(internal, { recursive: true });
    // a state file from before revisions makes the board copy it as a backup
    const state = path.join(b.data, "state.json");
    const parsed = JSON.parse(fs.readFileSync(state, "utf8"));
    delete parsed.rev;
    fs.writeFileSync(state, JSON.stringify(parsed));
    for (const file of [...ours, ...olderLogs, ...kept, ...theirs]) {
      if (fs.existsSync(file)) continue;
      fs.writeFileSync(file, path.basename(file) === "bridge-auth.json"
        ? JSON.stringify({ version: 1, salt: "", password: "", sessions: [] }) : "{}\n");
    }
    fs.symlinkSync(outside, path.join(b.data, "state.json.bak-link"));
    for (const file of [...ours, ...olderLogs, ...logsOf(b, /\.(log|jsonl)$/), ...kept, ...theirs]) fs.chmodSync(file, 0o644);
  });

  const made = fs.readdirSync(b.data).filter(name => /^state\.json\.bak-\d{8}T\d{6}$/.test(name) && name !== oldBackup);
  assert.equal(made.length, 1, "the board copied the old-style state as a backup");
  const boardFiles = [...new Set([...ours, ...olderLogs, ...logsOf(b, /^(server|client|bridge)-.*\.(log|jsonl)$/), ...kept,
    path.join(b.data, made[0])])];
  // the stale state.tmp is the one file the starting board renames away itself
  for (const file of boardFiles) assert.ok(fs.existsSync(file) || file.endsWith("state.tmp"), `${path.basename(file)} is gone`);
  const loose = boardFiles.filter(file => fs.existsSync(file) && mode(file) & 0o077).map(octal);
  assert.deepEqual(loose, [], "board files other accounts can still read");

  for (const file of theirs) assert.equal(mode(file), 0o644, `${path.basename(file)} is not the board's and was changed`);
});

test("the plan limits file claude-statusline.py keeps is readable by its owner alone, new or replaced", () => {
  // the script in an app/ of its own, writing into data/ beside it
  const folder = fs.mkdtempSync(path.join(scratch, "statusline-"));
  fs.mkdirSync(path.join(folder, "app"));
  fs.mkdirSync(path.join(folder, "data"));
  fs.copyFileSync(path.join(ROOT, "claude-statusline.py"), path.join(folder, "app", "claude-statusline.py"));
  const limits = path.join(folder, "data", "claude-limits.json");
  const send: (used: number) => Buffer = used => execFileSync(PYTHON, [path.join(folder, "app", "claude-statusline.py")], {
    input: JSON.stringify({ rate_limits: { five_hour: { used_percentage: used, resets_at: 1700000000 } } }),
  });
  send(12);
  assert.equal(mode(limits), 0o600, "a new file");
  fs.chmodSync(limits, 0o644);
  send(13);
  assert.equal(JSON.parse(fs.readFileSync(limits, "utf8")).five_hour.used_percentage, 13);
  assert.equal(mode(limits), 0o600, "a replaced file");
});
