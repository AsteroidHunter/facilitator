// the first-open sign-in runner (ts/setup-sign-in.ts) for real, under plain node with node-pty and
// nothing of electron: the programs it starts are stand-ins in a scratch folder that act as the real
// `claude auth login` and `codex login` do (they print what the pinned copies print, wait for one line,
// write a "signed in" file beside themselves and exit 0, and answer their status commands from that
// file) and write down the environment they were started with; the operator's sign-in command is a
// stand-in that asks those status commands and sorts the answers as agents.sign_in_state does. nothing
// here reaches the network, a browser, or the account's own sign-in
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const pty: typeof import("node-pty") = require("node-pty");
const { Shells }: import("../../ts/shells").Api = require("../../src/shells");
const { SignInRunner, readAnswer, operatorCommand }: import("../../ts/setup-sign-in").Api = require("../../src/setup-sign-in");
const { SIGN_IN_WORDS }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-electron-signin-")));
const home = path.join(scratch, "home");
const bin = path.join(scratch, "bin");
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(bin, { recursive: true });
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

// Claude Code as the pinned copy acts: login prints three lines, the address as a terminal link, waits for
// a line (Enter, or a pasted code), and ends "Login successful." with exit 0 and the sign-in written, or
// "Login failed: ..." with exit 1 for the line "bad"; "api" signs in with an API key instead; auth status
// --json answers from what login wrote
const CLAUDE = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const here = (name) => path.join(__dirname, name);
const args = process.argv.slice(2).join(" ");
if (args === "auth status --json") {
  const plan = fs.existsSync(here("claude.signed-in")), key = fs.existsSync(here("claude.api-key"));
  process.stdout.write(JSON.stringify({ loggedIn: plan || key, authMethod: key ? "api_key" : plan ? "claude.ai" : "none" }) + "\\n");
  process.exit(plan || key ? 0 : 1);
}
if (args !== "auth login") process.exit(2);
fs.writeFileSync(here("claude.env.json"), JSON.stringify(process.env));
fs.appendFileSync(here("claude.runs"), "login\\n");
const address = "https://claude.com/cai/oauth/authorize?code=true&client_id=stand-in&state=one-time";
process.stdout.write("Opening browser to sign in…\\r\\n");
process.stdout.write("If the browser didn't open, visit: \\x1b]8;;" + address + "\\x07" + address + "\\x1b]8;;\\x07\\r\\n");
process.stdout.write("Paste code here if prompted > ");
let line = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  line += chunk;
  if (!line.includes("\\n")) return;
  const said = line.split("\\n")[0].trim();
  if (said === "bad") { process.stdout.write("\\r\\nLogin failed: that code did not work.\\r\\n"); process.exit(1); }
  fs.writeFileSync(here(said === "api" ? "claude.api-key" : "claude.signed-in"), "x");
  process.stdout.write("\\r\\nLogin successful.\\r\\n");
  process.exit(0);
});
process.stdin.on("end", () => process.exit(130));
`;
// Codex as the pinned copy acts: login prints the local server line, the address as plain text and the
// device-auth line, waits for a line, then signs in with ChatGPT (or, with the file codex.mode holding
// "api", leaves an API key configured); login status says so on standard error
const CODEX = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const here = (name) => path.join(__dirname, name);
const args = process.argv.slice(2).join(" ");
if (args === "login status") {
  if (fs.existsSync(here("codex.api-key"))) { process.stderr.write("API key configured - Codex will use usage-based billing with your API key.\\n"); process.exit(0); }
  if (fs.existsSync(here("codex.signed-in"))) { process.stderr.write("Logged in using ChatGPT\\n"); process.exit(0); }
  process.stderr.write("Not logged in\\n");
  process.exit(1);
}
if (args !== "login") process.exit(2);
fs.writeFileSync(here("codex.env.json"), JSON.stringify(process.env));
fs.appendFileSync(here("codex.runs"), "login\\n");
process.stdout.write("Starting local login server on http://localhost:1455.\\r\\nIf your browser did not open, navigate to this URL to authenticate:\\r\\n\\r\\n");
process.stdout.write("https://auth.openai.com/oauth/authorize?response_type=code&client_id=stand-in&state=one-time\\r\\n\\r\\n");
process.stdout.write("On a remote or headless machine? Use \`codex login --device-auth\` instead.\\r\\n");
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (!chunk.includes("\\n")) return;
  const mode = fs.existsSync(here("codex.mode")) ? fs.readFileSync(here("codex.mode"), "utf8").trim() : "";
  fs.writeFileSync(here(mode === "api" ? "codex.api-key" : "codex.signed-in"), "x");
  process.stdout.write("Successfully logged in\\r\\n");
  process.exit(mode === "exit1" ? 1 : 0);
});
process.stdin.on("end", () => process.exit(130));
`;
// the operator's own program as the app runs it for the download (data/.venv/bin/python3 -B agent_operator.py sign-in
// --folder DIR --download NAME): it prints the agents step's two lines and leaves the copy there, or, with
// download.fails, a warning line and exit 1; it writes down the words it was run with
const OPERATOR = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const bin = ${JSON.stringify(bin)};
const words = process.argv.slice(2);
fs.appendFileSync(path.join(bin, "download.runs"), JSON.stringify(words) + "\\n");
const name = words[words.length - 1];
const label = name === "codex" ? "Codex" : "Claude Code";
process.stdout.write("Downloading Facilitator's copy of " + label + ".\\n");
if (fs.existsSync(path.join(bin, "download.fails"))) { process.stdout.write("\u26a0 Facilitator's copy of " + label + " could not be downloaded: no network.\\n"); process.exit(1); }
fs.writeFileSync(path.join(bin, "copy.downloaded"), "x");
process.stdout.write("Facilitator's copy of " + label + " is ready.\\n");
`;
fs.mkdirSync(path.join(scratch, "data", ".venv", "bin"), { recursive: true });
fs.writeFileSync(path.join(scratch, "data", ".venv", "bin", "python3"), OPERATOR, { mode: 0o755 });
const PROGRAMS = { claude: path.join(bin, "claude"), codex: path.join(bin, "codex") };
fs.writeFileSync(PROGRAMS.claude, CLAUDE, { mode: 0o755 });
fs.writeFileSync(PROGRAMS.codex, CODEX, { mode: 0o755 });
const HELPER_ENV: Environment = { HOME: home, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8", USER: "someone" };
const LABELS: Record<string, string> = { claude: "Claude Code", codex: "Codex" };
const WORDS: Record<string, string[]> = { claude: ["auth", "login"], codex: ["login"] };

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
async function until<T>(read: () => T, ms = 15000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) throw new Error("timed out");
    await sleep(20);
  }
}
const mark = (name: string) => path.join(bin, name);
const gone = (...names: string[]) => names.forEach(name => fs.rmSync(mark(name), { force: true }));
const runs = (name: string) => (fs.existsSync(mark(name + ".runs")) ? fs.readFileSync(mark(name + ".runs"), "utf8").split("\n").filter(Boolean).length : 0);

// the operator's own sorting of the status commands' answers (agents.sign_in_state), run against the stand-ins
function stateOf(name: string): string {
  const ran = (args: string[]) => {
    const done = spawnSync(PROGRAMS[name as "claude"], args, { env: HELPER_ENV, encoding: "utf8" });
    return { code: done.status as number, out: done.stdout, err: done.stderr };
  };
  if (name === "claude") {
    const got = ran(["auth", "status", "--json"]);
    const said = JSON.parse(got.out || "{}");
    if (!said.loggedIn) return "signed-out";
    return said.authMethod === "claude.ai" ? "ok" : "other-way";
  }
  const got = ran(["login", "status"]);
  if (got.err.includes("API key configured")) return "api-key";
  return got.code === 0 && got.err.includes("Logged in using ChatGPT") ? "ok" : "signed-out";
}

// what a run of the runner needs: the shells with real programs, a stand-in operator command, and
// everything the runner says, written down
// agent: Settings' way of using the runner, for that one agent (--agent words, no question after a failure, no
// install box, the log's lines Settings'); the operator then answers for it alone, with no program (argv null)
// until its copy is downloaded, which the stand-in operator program below does
function harness({ chosen = ["claude", "codex"], helper = null as null | ((words: string[]) => Promise<string>), holdMs = 5, agent = "" } = {}) {
  const sent: SetupMessage[] = [];
  const install: string[] = [];
  const logs: LogLine[] = [];
  const asked: string[][] = [];
  const outcome = { finished: 0, broken: [] as string[] };
  const left = [...chosen];
  const runHelper: RunHelper = async (words, env) => {
    asked.push(words);
    assert.strictEqual(env, HELPER_ENV, "the sign-in command is started with the environment the runner was given");
    if (helper) return helper(words);
    if (words[0] === "--agent") {
      assert.equal(words[1], agent);
      const there = fs.existsSync(mark("copy.downloaded"));
      return JSON.stringify({ env: HELPER_ENV, agents: [{ name: agent, label: LABELS[agent], argv: there ? [PROGRAMS[agent as "claude"], ...WORDS[agent]] : null,
                                                          state: there ? stateOf(agent) : "signed-out", used: true }] });
    }
    if (words[0] === "--without") {
      if (left.length < 2) throw new Error("Facilitator needs one of Claude Code and Codex to go on.");
      left.splice(left.indexOf(words[1]), 1);
    }
    return JSON.stringify({ env: HELPER_ENV, agents: left.map(name => ({ name, label: LABELS[name], argv: [PROGRAMS[name as "claude"], ...WORDS[name]], state: stateOf(name) })) });
  };
  let runner: InstanceType<typeof SignInRunner>;
  const shells = new Shells({
    pty, env: {}, log: line => logs.push(line),
    onData: (id, text) => { runner.data(id, text); },
    onExit: (id, code, signal) => { runner.exited(id, code, signal); },
  });
  runner = new SignInRunner({ folder: scratch, env: HELPER_ENV, shells, send: m => sent.push(m), log: line => logs.push(line),
                              runHelper, onFinished: () => { outcome.finished += 1; }, onBroken: detail => outcome.broken.push(detail), holdMs,
                              ...(agent ? { words: ["--agent", agent], offerSkip: false, logKind: "settings", closeWords: SIGN_IN_WORDS.close }
                                        : { writeInstall: text => install.push(text) }) });
  const types = () => sent.map(m => m.type);
  const last = <K extends SetupMessage["type"]>(type: K) => [...sent].reverse().find(m => m.type === type) as Extract<SetupMessage, { type: K }> | undefined;
  const text = () => sent.filter(m => m.type === "signin-data").map(m => (m as { text: string }).text).join("");
  return { runner, shells, sent, install, logs, asked, outcome, types, last, text, left,
           // the page's box is in place: the first program starts
           async begun(size = { cols: 44, rows: 20 }) {
             await runner.begin();
             await until(() => types().includes("signin-open") || outcome.finished || outcome.broken.length);
             if (types().includes("signin-open")) runner.start(size);
           } };
}

function fresh() {
  gone("claude.signed-in", "claude.api-key", "claude.runs", "claude.env.json", "codex.signed-in", "codex.api-key", "codex.runs", "codex.env.json", "codex.mode",
       "copy.downloaded", "download.fails", "download.runs");
}

test("Enter signs in: Claude Code first, then Codex in the same box, one at a time, then the box is told to slide out and the end is said once the page says it has", { timeout: 60000 }, async () => {
  fresh();
  const h = harness();
  await h.begun();
  // the box opens for Claude Code, with its words, before anything runs
  assert.deepEqual({ ...h.sent[0] }, { type: "signin-open", title: "Sign in to Claude Code",
    lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan], button: "Open the page again" });
  assert.equal(h.runner.facts().phase, "running");
  await until(() => h.text().includes("Paste code here if prompted >"));
  assert.ok(h.text().includes("Opening browser to sign in…"));
  // the program's own address is a link of its own (OSC 8), which the page hands to the app
  assert.ok(h.text().includes("\x1b]8;;https://claude.com/cai/oauth/authorize?code=true"));
  assert.equal(runs("codex"), 0, "Codex is not started while Claude Code is signing in");
  // the person presses Enter: the stand-in signs in, ends with exit 0, and the operator is asked
  assert.equal(h.runner.write("\r"), true);
  await until(() => h.types().includes("signin-end"));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  assert.ok(h.text().includes("Login successful."));
  assert.deepEqual(h.install, ["\r\n\x1b[32m✓\x1b[0m Signed in to Claude Code.\r\n"]);
  // after the done line has shown: Codex, in the same box, which is emptied and titled again, with its program
  await until(() => h.types().includes("signin-reset"));
  assert.deepEqual({ ...h.last("signin-reset") }, { type: "signin-reset", title: "Sign in to Codex", lines: [SIGN_IN_WORDS.waiting.codex], button: "Open the page again" });
  assert.equal(h.types().filter(t => t === "signin-open").length, 1, "the box is opened once");
  await until(() => runs("codex") === 1);
  await until(() => h.text().includes("auth.openai.com/oauth/authorize"));
  assert.ok(h.text().includes("Use `codex login --device-auth` instead."), "the program's own lines show as they are");
  h.runner.write("\r");
  await until(() => h.types().includes("signin-close"));
  assert.deepEqual(h.install, ["\r\n\x1b[32m✓\x1b[0m Signed in to Claude Code.\r\n", "\x1b[32m✓\x1b[0m Signed in to Codex.\r\n"]);
  assert.equal(h.outcome.finished, 0, "not finished until the box is out");
  assert.equal(h.runner.closed(), true);
  assert.equal(h.outcome.finished, 1);
  assert.deepEqual(h.asked.filter(w => w.length), [], "the only calls were plain asks");
  // each program started once, Claude Code before Codex
  assert.equal(runs("claude"), 1);
  assert.equal(runs("codex"), 1);
  // keys typed after the programs ended are dropped
  assert.equal(h.runner.write("x"), false);
  assert.equal(h.runner.closed(), false, "the page's word counts once");
});

test("an agent already signed in gets no box; with nothing left to sign in to there is no box at all", { timeout: 30000 }, async () => {
  fresh();
  fs.writeFileSync(mark("claude.signed-in"), "x");
  const h = harness();
  await h.begun();
  // only Codex needs a sign-in
  assert.equal(h.sent[0].type, "signin-open");
  assert.equal((h.sent[0] as { title: string }).title, "Sign in to Codex");
  assert.equal(runs("claude"), 0);
  h.runner.stop();
  h.shells.endAllNow();
  fresh();
  fs.writeFileSync(mark("claude.signed-in"), "x");
  fs.writeFileSync(mark("codex.signed-in"), "x");
  const none = harness();
  await none.runner.begin();
  assert.deepEqual(none.sent, []);
  assert.equal(none.outcome.finished, 1, "the setup goes straight on to the ready lines");
});

test("a program that ends with exit 1 and no sign-in gives the not-signed-in-yet line and Try again, which runs the same command again", { timeout: 60000 }, async () => {
  fresh();
  const h = harness({ chosen: ["claude"] });
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  h.runner.write("bad\r");
  await until(() => h.types().includes("signin-end"));
  assert.ok(h.text().includes("Login failed: that code did not work."), "the program's own words stay");
  // the operator's own read decides, the exit chose nothing: signed out is the not-signed-in line
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again" });
  assert.equal(h.runner.facts().button, "Try again");
  assert.equal(h.runner.facts().question, null, "with no other agent chosen there is no question whether to continue without it");
  assert.equal(h.runner.write("x"), false);
  assert.equal(h.install.length, 0);
  // Try again: the box is cleared and the same command runs again
  h.runner.again({ cols: 40, rows: 18 });
  await until(() => runs("claude") === 2);
  assert.equal(h.types().at(-1) === "signin-reset" || h.types().includes("signin-reset"), true);
  await until(() => h.text().length > 0);
  h.runner.write("\r");
  await until(() => h.types().includes("signin-close"));
  assert.deepEqual(h.install, ["\r\n\x1b[32m✓\x1b[0m Signed in to Claude Code.\r\n"]);
  assert.equal(h.logs.filter(l => l.event === "sign-in-ended").length, 2);
});

test("Ctrl+C in the box ends the program and gives Sign-in stopped., with Try again", { timeout: 60000 }, async () => {
  fresh();
  const h = harness({ chosen: ["codex"] });
  await h.begun();
  await until(() => h.text().includes("device-auth"));
  assert.equal(h.runner.write("\x03"), true);
  await until(() => h.types().includes("signin-end"));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Sign-in stopped.", button: "Try again" });
  assert.equal(runs("codex"), 1);
});

test("Codex left on an API key gives its own line, Claude Code signed in another way gives its own", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("codex.mode"), "api");
  const h = harness({ chosen: ["codex"] });
  await h.begun();
  await until(() => h.text().includes("device-auth"));
  h.runner.write("\r");
  await until(() => h.types().includes("signin-end"));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Codex is signed in with an API key. Facilitator needs your ChatGPT account.", button: "Try again" });
  h.shells.endAllNow();
  fresh();
  const c = harness({ chosen: ["claude"] });
  await c.begun();
  await until(() => c.text().includes("Paste code here"));
  c.runner.write("api\r");
  await until(() => c.types().includes("signin-end"));
  assert.deepEqual({ ...c.last("signin-end") }, { type: "signin-end", ok: false,
    line: "⚠ Claude Code is signed in without a Claude plan. Facilitator needs your Claude account with a paid plan.", button: "Try again" });
});

test("Open the page again ends the program and starts it once it has exited, without a failure line; and a status that cannot be read says so", { timeout: 60000 }, async () => {
  fresh();
  const h = harness({ chosen: ["claude"] });
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  assert.equal(h.runner.facts().button, "Open the page again");
  h.runner.again({ cols: 44, rows: 20 });
  await until(() => runs("claude") === 2);
  assert.equal(h.sent.some(m => m.type === "signin-end"), false, "no failure line for the program it ended itself");
  assert.equal(h.types().filter(t => t === "signin-reset").length, 1);
  await until(() => h.text().includes("Paste code here"));
  assert.equal(h.logs.filter(l => l.event === "sign-in-ended").length, 0, "the sign-in was not read for the program it ended");
  // typed after it has been signed in, the key is dropped
  h.runner.write("\r");
  await until(() => h.types().includes("signin-end"));
  assert.equal(h.runner.write("x"), false);
  h.shells.endAllNow();
  // a status that cannot be read is told as that
  fresh();
  let asks = 0;
  const u = harness({ chosen: ["claude"], helper: async words => {
    if (!words.length && asks++ === 0) return JSON.stringify({ env: HELPER_ENV, agents: [{ name: "claude", label: "Claude Code", argv: [PROGRAMS.claude, "auth", "login"], state: "signed-out" }] });
    throw new Error("the command did not answer");
  } });
  await u.begun();
  await until(() => u.text().includes("Paste code here"));
  u.runner.write("\r");
  await until(() => u.types().includes("signin-end"));
  assert.deepEqual({ ...u.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Facilitator could not check the sign-in.", button: "Try again" });
  u.shells.endAllNow();
});

test("the program runs with the environment the operator's command gave plus TERM and COLORTERM, and nothing the app or the shell had", { timeout: 60000 }, async () => {
  fresh();
  const kept = { ...process.env };
  Object.assign(process.env, { ANTHROPIC_API_KEY: "sk-never", CLAUDE_CONFIG_DIR: "/elsewhere", FACILITATOR_APP_PROFILE: "/p", OPENAI_API_KEY: "sk-never", CODEX_HOME: "/codex-elsewhere" });
  try {
    const h = harness({ chosen: ["claude", "codex"] });
    await h.begun();
    await until(() => fs.existsSync(mark("claude.env.json")));
    h.runner.write("\r");
    await until(() => runs("codex") === 1);
    await until(() => fs.existsSync(mark("codex.env.json")));
    for (const name of ["claude", "codex"]) {
      const seen = JSON.parse(fs.readFileSync(mark(name + ".env.json"), "utf8"));
      // the system adds two of its own to any program (the folder it starts in, and the text encoding macOS gives it)
      assert.equal(seen.PWD, home, name);
      delete seen.PWD;
      delete seen.__CF_USER_TEXT_ENCODING;
      assert.deepEqual(seen, { ...HELPER_ENV, TERM: "xterm-256color", COLORTERM: "truecolor" }, name);
    }
    h.runner.write("\r");
    await until(() => h.types().includes("signin-close"));
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in kept)) delete process.env[name];
    Object.assign(process.env, kept);
  }
});

test("its folder is the home folder of that environment, and the box's output never reaches the log", { timeout: 60000 }, async () => {
  fresh();
  const h = harness({ chosen: ["claude"] });
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  assert.equal(h.shells.list()[0].folder, home);
  h.runner.write("one-time-code-123\r");
  await until(() => h.types().includes("signin-end"));
  const logged = JSON.stringify(h.logs);
  for (const secret of ["oauth", "state=one-time", "Opening browser", "Paste code", "one-time-code-123", "Login failed", "claude.com"]) assert.ok(!logged.includes(secret), secret);
  const mine = h.logs.filter(l => l.kind === "setup");
  assert.deepEqual(mine.map(l => l.event), ["sign-in-started", "sign-in-ended"]);
  assert.deepEqual(Object.keys(mine[1]).sort(), ["agent", "code", "event", "kind", "state"]);
  assert.equal(mine[1].state, "ok");
  assert.deepEqual(Object.keys(mine[0]).sort(), ["agent", "event", "kind"]);
});

test("continue without: where another agent is chosen the failure asks whether to, Yes has the operator record the no, and the box goes on or slides out; never for the only agent", { timeout: 90000 }, async () => {
  fresh();
  const h = harness();
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  h.runner.write("bad\r");
  await until(() => h.types().includes("signin-end"));
  // Claude Code fails on a free plan, Codex is also chosen: the box asks whether to continue without Claude Code
  assert.deepEqual(JSON.parse(JSON.stringify(h.last("signin-end"))), { type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again",
                                                                       ask: { question: "Would you like to continue without Claude Code?", yes: "Yes", no: "No" } });
  assert.equal(h.runner.facts().question, "Would you like to continue without Claude Code?");
  await h.runner.skipThis();
  assert.deepEqual(h.asked.filter(w => w.length), [["--without", "claude"]]);
  assert.deepEqual(h.left, ["codex"]);
  assert.deepEqual(h.install, ["\r\n\x1b[2m⊘\x1b[0m Going on without Claude Code.\r\n"]);
  // the box goes on to Codex, which cannot be gone without now: it is the only one left
  await until(() => h.types().includes("signin-reset"));
  assert.equal((h.last("signin-reset") as { title: string }).title, "Sign in to Codex");
  await until(() => runs("codex") === 1);
  await until(() => h.text().includes("device-auth"));
  h.runner.write("\x03");
  await until(() => h.types().filter(t => t === "signin-end").length === 2);
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Sign-in stopped.", button: "Try again" });
  assert.equal(h.runner.facts().question, null, "with no other agent chosen, no question whether to continue without Codex");
  await h.runner.skipThis();
  assert.equal(h.asked.filter(w => w.length).length, 1, "nothing was asked of the operator");
  h.runner.again({ cols: 44, rows: 20 });
  await until(() => runs("codex") === 2);
  await until(() => h.text().includes("device-auth"));
  h.runner.write("\r");
  await until(() => h.types().includes("signin-close"));
  assert.equal(h.runner.closed(), true);
  assert.equal(h.outcome.finished, 1);

  // another agent already signed in: going on without the one that fails closes the box at once
  fresh();
  fs.writeFileSync(mark("codex.signed-in"), "x");
  const g = harness();
  await g.begun();
  await until(() => g.text().includes("Paste code here"));
  g.runner.write("bad\r");
  await until(() => g.types().includes("signin-end"));
  assert.equal(g.runner.facts().question, "Would you like to continue without Claude Code?");
  await g.runner.skipThis();
  assert.equal(g.types().at(-1), "signin-close");
  assert.equal(g.runner.closed(), true);
});

test("a sign-in command that cannot run, an answer it cannot read, or a program that cannot start are each said, and nothing opens in the first case", { timeout: 60000 }, async () => {
  const broken = harness({ helper: async () => { throw new Error("Facilitator's copy of Claude Code is not downloaded."); } });
  await broken.runner.begin();
  assert.deepEqual(broken.outcome.broken, ["Facilitator's copy of Claude Code is not downloaded."]);
  assert.deepEqual(broken.sent, []);
  const odd = harness({ helper: async () => "not json" });
  await odd.runner.begin();
  assert.deepEqual(odd.outcome.broken, ["The sign-in command gave an answer the app could not read."]);
  // a program that cannot start (its folder is not there): the box is open, and it says so with Try again
  const bad = harness({ helper: async () => JSON.stringify({ env: { ...HELPER_ENV, HOME: path.join(scratch, "no-such-folder") }, agents: [{ name: "claude", label: "Claude Code", argv: [PROGRAMS.claude, "auth", "login"], state: "signed-out" }] }) });
  await bad.begun();
  assert.deepEqual({ ...bad.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ The sign-in could not start.", button: "Try again" });
  // answers that do not have the shape are refused
  for (const answer of [null, {}, { env: {}, agents: "x" }, { env: { A: 1 }, agents: [] }, { env: {}, agents: [{ name: "x" }] },
                        { env: {}, agents: [{ name: "x", label: "X", argv: [], state: "ok" }] }]) assert.throws(() => readAnswer(JSON.stringify(answer)), /could not read/);
  assert.deepEqual(readAnswer(JSON.stringify({ env: { HOME: "/h" }, agents: [{ name: "x", label: "X", argv: ["/x"], state: "ok" }] })).agents.length, 1);
});

// ---- Settings' use of the runner, for one agent in its row ----

test("Settings: every ask names the agent, the box is sent the x's spoken words, a failure asks no question, and the log's lines are Settings' own", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  const h = harness({ agent: "claude" });
  assert.equal(await h.runner.begin(), "opening");
  assert.deepEqual({ ...h.sent[0] }, { type: "signin-open", title: "Sign in to Claude Code", lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan],
                                       button: "Open the page again", close: "Close the sign-in" });
  h.runner.start({ cols: 44, rows: 20 });
  await until(() => h.text().includes("Paste code here"));
  h.runner.write("bad\r");
  await until(() => h.types().includes("signin-end"));
  // no other agent is asked about, and the box asks no question whether to continue without this one
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ Claude Code is not signed in yet.", button: "Try again" });
  assert.equal(h.runner.facts().question, null);
  assert.deepEqual(h.asked, [["--agent", "claude"], ["--agent", "claude"]], "the begin and the read after the program, both about the one agent");
  // Try again resets the box with the same words, x included
  h.runner.again({ cols: 44, rows: 20 });
  await until(() => h.types().includes("signin-reset"));
  assert.equal((h.last("signin-reset") as { close?: string }).close, "Close the sign-in");
  await until(() => runs("claude") === 2);
  h.runner.write("\r");
  await until(() => h.types().includes("signin-end") && (h.last("signin-end") as { ok: boolean }).ok);
  assert.deepEqual(h.install, [], "there is no install box to write into");
  await until(() => h.types().includes("signin-close"));
  assert.equal(h.runner.closed(), true);
  assert.equal(h.outcome.finished, 1);
  const mine = h.logs.filter(l => l.kind === "settings" || l.kind === "setup");
  assert.deepEqual(mine.map(l => `${l.kind} ${l.event}`), ["settings sign-in-started", "settings sign-in-ended", "settings sign-in-started", "settings sign-in-ended"]);
  assert.deepEqual(Object.keys(mine[1]).sort(), ["agent", "code", "event", "kind", "state"]);
  assert.ok(!JSON.stringify(h.logs).includes("one-time"), "the box's output is never logged");
});

test("Settings: a program already signed in has nothing to open, and the page is told it is signed in", { timeout: 30000 }, async () => {
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  fs.writeFileSync(mark("claude.signed-in"), "x");
  const h = harness({ agent: "claude" });
  assert.equal(await h.runner.begin(), "nothing");
  assert.deepEqual(h.sent, []);
  assert.equal(h.outcome.finished, 1);
});

test("Settings: end() ends the program now, with no failure line, its exit not counted, nothing read afterwards and one log line", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  const h = harness({ agent: "claude" });
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  const id = h.shells.list()[0].id;
  h.runner.end();
  assert.equal(h.runner.facts().phase, "ended");
  assert.equal(h.runner.active(), false);
  await until(() => h.shells.list().length === 0, 15000);
  assert.equal(h.sent.some(m => m.type === "signin-end"), false, "no failure line");
  assert.equal(h.runner.exited(id, 130), false, "its exit is not counted");
  assert.equal(h.runner.write("x"), false);
  assert.equal(h.asked.length, 1, "the operator was not asked again: only the begin's ask");
  assert.deepEqual(h.logs.filter(l => l.kind === "settings").map(l => l.event), ["sign-in-started", "sign-in-stopped"]);
  assert.equal(h.runner.start({ cols: 40, rows: 20 }), false);
  // a second end changes nothing
  h.runner.end();
  assert.equal(h.logs.filter(l => l.event === "sign-in-stopped").length, 1);
});

test("Settings: end() while the operator is being asked after the program ended drops that answer, and one while the done line shows stops the hold", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  let release: (text: string) => void = () => {};
  let asks = 0;
  const h = harness({ agent: "claude", helper: words => {
    asks += 1;
    if (asks === 1) return Promise.resolve(JSON.stringify({ env: HELPER_ENV, agents: [{ name: "claude", label: "Claude Code", argv: [PROGRAMS.claude, "auth", "login"], state: "signed-out" }] }));
    return new Promise<string>(done => { release = done; });
  } });
  await h.begun();
  await until(() => h.text().includes("Paste code here"));
  h.runner.write("\r");
  await until(() => h.runner.facts().phase === "checking");
  h.runner.end();
  release(JSON.stringify({ env: HELPER_ENV, agents: [{ name: "claude", label: "Claude Code", argv: [PROGRAMS.claude, "auth", "login"], state: "ok" }] }));
  await sleep(60);
  assert.equal(h.sent.some(m => m.type === "signin-end"), false, "a late answer is dropped");
  assert.equal(h.runner.facts().phase, "ended");
  // the done line's hold: the timer is cleared
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  const g = harness({ agent: "claude", holdMs: 200 });
  await g.begun();
  await until(() => g.text().includes("Paste code here"));
  g.runner.write("\r");
  await until(() => g.types().includes("signin-end"));
  g.runner.end();
  await sleep(300);
  assert.equal(g.types().includes("signin-close"), false);
  assert.equal(g.outcome.finished, 0);
});

test("Settings: with no copy downloaded the operator's download runs in the same box first, its own lines showing, and the sign-in follows without the box being cleared", { timeout: 60000 }, async () => {
  fresh();
  const h = harness({ agent: "claude" });
  assert.equal(await h.runner.begin(), "opening");
  h.runner.start({ cols: 44, rows: 20 });
  assert.equal(h.runner.facts().phase, "preparing");
  await until(() => runs("claude") === 1);
  await until(() => h.text().includes("Opening browser to sign in"));
  assert.ok(h.text().includes("Downloading Facilitator's copy of Claude Code."));
  assert.ok(h.text().includes("Facilitator's copy of Claude Code is ready."));
  assert.ok(h.text().indexOf("is ready.") < h.text().indexOf("Opening browser to sign in"), "the download's lines come before the sign-in's");
  assert.equal(h.types().includes("signin-reset"), false, "the box is not cleared between them");
  // what ran: the operator's program with the download words, in the board folder's own Python
  const ran = fs.readFileSync(mark("download.runs"), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
  assert.deepEqual(ran, [["-B", path.join(scratch, "app", "agent_operator", "agent_operator.py"), "sign-in", "--folder", path.join(scratch, "data", "operator"), "--download", "claude"]]);
  assert.deepEqual(operatorCommand(scratch, ["--download", "claude"]).argv.slice(3), ran[0].slice(2).length ? ["sign-in", "--folder", path.join(scratch, "data", "operator"), "--download", "claude"] : []);
  // the program is the sign-in now: keys reach it and the operator decides
  await until(() => h.runner.facts().phase === "running");
  h.runner.write("\r");
  await until(() => h.types().includes("signin-end"));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: true, line: "✓ Signed in to Claude Code." });
  await until(() => h.types().includes("signin-close"));
  assert.equal(h.runner.closed(), true);
  assert.deepEqual(h.logs.filter(l => l.kind === "settings").map(l => l.event), ["sign-in-started", "sign-in-ended"]);
});

test("Settings: a download that fails ends with the sign-in could not start and Try again, which runs it again; the box shows the download's own warning", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("download.fails"), "x");
  const h = harness({ agent: "claude" });
  await h.begun();
  await until(() => h.types().includes("signin-end"));
  assert.ok(h.text().includes("could not be downloaded: no network."));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ The sign-in could not start.", button: "Try again" });
  assert.equal(runs("claude"), 0, "the sign-in did not start");
  assert.equal(h.runner.facts().phase, "failed");
  // Try again: the box is cleared and the download is run again, this time well
  fs.rmSync(mark("download.fails"));
  h.runner.again({ cols: 44, rows: 20 });
  await until(() => h.types().includes("signin-reset"));
  await until(() => runs("claude") === 1);
  assert.equal(fs.readFileSync(mark("download.runs"), "utf8").split("\n").filter(Boolean).length, 2);
  h.runner.write("\r");
  await until(() => h.types().includes("signin-close"));
  assert.equal(h.runner.closed(), true);
  assert.ok(!JSON.stringify(h.logs.filter(l => l.kind === "settings")).includes("no network"), "the download's words are the box's, not the log's");
});

test("Settings: where the operator cannot be asked at all the box still opens and says the sign-in could not start, with Try again, which asks again; what it said goes to the log alone", { timeout: 60000 }, async () => {
  fresh();
  fs.writeFileSync(mark("copy.downloaded"), "x");
  let working = false;
  const h = harness({ agent: "claude", helper: async () => {
    if (!working) throw new Error("the operator program could not run: Secret detail 42");
    return JSON.stringify({ env: HELPER_ENV, agents: [{ name: "claude", label: "Claude Code", argv: [PROGRAMS.claude, "auth", "login"], state: stateOf("claude") }] });
  } });
  assert.equal(await h.runner.begin(), "opening");
  assert.deepEqual({ ...h.sent[0] }, { type: "signin-open", title: "Sign in to Claude Code", lines: [SIGN_IN_WORDS.waiting.claude, SIGN_IN_WORDS.freePlan],
                                       button: "Open the page again", close: "Close the sign-in" });
  assert.equal(h.outcome.broken.length, 0, "no onBroken: the setup's own word for it is not Settings'");
  h.runner.start({ cols: 44, rows: 20 });
  await until(() => h.types().includes("signin-end"));
  assert.deepEqual({ ...h.last("signin-end") }, { type: "signin-end", ok: false, line: "⚠ The sign-in could not start.", button: "Try again" });
  assert.ok(!JSON.stringify(h.sent).includes("Secret detail"), "the operator's words never reach the page");
  assert.ok(JSON.stringify(h.logs).includes("Secret detail 42"), "they are in the log");
  // the operator answers now: Try again asks again and signs in
  working = true;
  h.runner.again({ cols: 44, rows: 20 });
  await until(() => h.runner.facts().phase === "running");
  await until(() => h.text().includes("Paste code here"));
  h.runner.write("\r");
  await until(() => h.types().includes("signin-close"));
  assert.equal(h.runner.closed(), true);
});

test("an answer with no program is read only where an agent is named; setup's reading still refuses it", () => {
  const body = JSON.stringify({ env: { HOME: "/h" }, agents: [{ name: "claude", label: "Claude Code", argv: null, state: "signed-out" }] });
  assert.throws(() => readAnswer(body), /could not read/);
  assert.equal(readAnswer(body, true).agents[0].argv, null);
  assert.throws(() => readAnswer(JSON.stringify({ env: {}, agents: [{ name: "claude", label: "Claude Code", argv: [], state: "ok" }] }), true), /could not read/);
});
