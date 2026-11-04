// the first-open box of the release build (out/release-<chip>): with no setup marker the board
// folder's own install.sh runs in the box, through the person's login shell, and its questions
// are answered with keys as in Terminal. the states: asking y / n, asking Tailscale, neither
// Claude Code nor Codex found with Check again, Ctrl+C with Try again, and done, after which the
// board opens. pictures of each go to the folder SETUP_SHOTS names, when it is set. the build is
// named here before the helpers read it; build it first with
// `npm --prefix desktop/electron run build:release`. HOME is the fixture's fake home, whose
// .zshrc puts a stand-in claude on PATH, and the board folder is the fixture's
// (FACILITATOR_APP_BOARD): nothing here touches the account's own files
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { PROJECT }: import("./helpers/isolation.cts").Api = require("./helpers/isolation.cts");
const { makeReleaseFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
after(() => owner.check());
if (!fs.existsSync(h.RELEASE_APP))
  throw new Error(`no release build at ${h.RELEASE_APP}; run: npm --prefix desktop/electron run build:release`);

const PHONE = "Would you like to use the phone client? (y / n)";
const BOTH = "Is Tailscale installed on both your devices? (y / n)";
const SHOTS = process.env.SETUP_SHOTS || "";
const BASE_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

let hookModule: any;
async function hook() {
  if (!hookModule) hookModule = await import(pathToFileURL(path.join(PROJECT, "measure", "hook.mjs")).href);
  return hookModule;
}
const profileOf = info => info.env.FACILITATOR_APP_PROFILE;
async function send(info, body: { do: string; [field: string]: unknown }, timeoutMs = 30000) {
  return (await hook()).command(profileOf(info), body, timeoutMs);
}
async function launch(info) {
  const out = (await hook()).launch({ bundle: h.RELEASE_APP, envFile: info.env_file, profile: profileOf(info) });
  return { ...out, began: Date.now() };
}
async function killApp(info) {
  try { (await hook()).kill({ profile: profileOf(info) }); } catch (e) { /* gone */ }
  await h.sleep(500);
}
async function quit(info, app: { pid: number }) {
  if (!h.alive(app.pid)) return;
  try {
    const facts = await send(info, { do: "window" }, 5000);
    fs.mkdirSync(path.join(h.EVIDENCE, "runs"), { recursive: true });
    fs.appendFileSync(path.join(h.EVIDENCE, "runs", "focus-ledger.jsonl"),
                      JSON.stringify({ t: new Date().toISOString(), test: path.basename(process.argv[1] || ""), background: facts.background,
                                       ...facts.focusSeen }) + "\n");
    assert.equal(facts.background, true, "the run was not in the background");
    assert.equal(facts.focusSeen.appActive, 0, "the app became the active one");
    await send(info, { do: "quit-menu" }, 10000);
  } catch (e) {
    if (e.name === "AssertionError") { await killApp(info); throw e; }
  }
  const deadline = Date.now() + 60000;
  while (h.alive(app.pid) && Date.now() < deadline) await h.sleep(200);
  if (h.alive(app.pid)) await killApp(info);
}
async function finish(info, app: { pid: number } | null, evidence: string) {
  if (app) await quit(info, app).catch(() => killApp(info));
  await h.sleep(500);
  const strays = h.stopStrays(info);
  if (strays.length) await h.sleep(3000);
  h.copyEvidence(info, evidence);
}

// a fixture whose setup has not run: the home's .zshrc puts $HOME/agents first on PATH, where a
// stand-in claude is when asked for; PATH itself holds no claude or codex of the real Mac
function setupFixture({ claude = true, holdMs = 0 } = {}) {
  const info = makeReleaseFixture({ setup: false });
  const home = info.env.HOME;
  fs.mkdirSync(path.join(home, "agents"), { recursive: true });
  fs.writeFileSync(path.join(home, ".zshrc"), 'export PATH="$HOME/agents:$PATH"\n');
  if (claude) addClaude(info);
  info.env.PATH = `${info.env.FACILITATOR_APP_PATH_PREFIX}:${BASE_PATH}`;
  if (holdMs) info.env.FACILITATOR_APP_SETUP_HOLD_MS = String(holdMs);
  fs.writeFileSync(info.env_file, JSON.stringify(info.env, null, 2) + "\n");
  return info;
}
function addClaude(info) {
  fs.writeFileSync(path.join(info.env.HOME, "agents", "claude"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
}

const state = info => send(info, { do: "setup" }, 10000);
const lines = async info => (await send(info, { do: "setup", op: "lines" }, 10000)).lines as string[];
// the box shows a line that has these words, in the box's lines as the page holds them
// (a line the box put on two rows is one line here: rows are joined with a space)
const flat = (rows: string[]) => rows.map(r => r.trim()).join(" ").replace(/\u00a0/g, " ");
async function until(info, words: string, ms = 90000) {
  return h.waitFor(() => lines(info), rows => flat(rows).includes(words), ms, 250);
}
async function shot(info, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await h.sleep(400);
  // the Mac may not give a window's picture for a moment after it opens: tried again
  await h.waitFor(() => send(info, { do: "capture", path: path.join(SHOTS, name), view: "setup" }, 20000), r => !!r.ok, 45000, 700);
}
const type = (info, text: string) => send(info, { do: "setup", op: "type", text }, 10000);

test("the box runs the installer, answers y and n as Terminal does, then the board opens",
  { timeout: 300000 }, async () => {
    const info = setupFixture({ holdMs: 4000 });
    let app;
    try {
      app = await launch(info);
      // the box is the installer's own: no banner, the two paragraphs, the steps with the
      // Python inside the app, found through the login shell's .zshrc
      const first = await until(info, PHONE);
      assert.ok(first[0].startsWith("Facilitator is an opinionated and"), first[0]);
      assert.ok(first.some(l => l.startsWith("✓ Claude Code found.")), first.join("\n"));
      assert.ok(first.some(l => l === "✓ Python 3.14 is inside the app."), first.join("\n"));
      assert.ok(!first.some(l => /█|installer$|Next steps/.test(l)), "no banner");
      assert.equal((await state(info)).running, true);
      await shot(info, "running-asking-y-n.png");
      // y is a key to the installer, as in Terminal: the Tailscale question follows
      await type(info, "y");
      await until(info, BOTH);
      await shot(info, "asking-tailscale.png");
      // Ctrl+C stops the installer as in Terminal: its one sentence, then Try again
      await type(info, "\x03");
      const stopped = await h.waitFor(() => state(info), f => !!f.button, 30000, 250);
      assert.equal(stopped.button, "Try again");
      assert.ok((await lines(info)).some(l => l === "Exiting facilitator installer."));
      await shot(info, "stopped-try-again.png");
      assert.equal(fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), false);
      // Try again runs it again from its start; n ends the phone client question, and it is done
      await send(info, { do: "setup", op: "again" }, 10000);
      await until(info, PHONE);
      await type(info, "n");
      await until(info, "Facilitator is ready!");
      await until(info, "Starting the board.");
      if (SHOTS) await shot(info, "done.png");
      const all = flat(await lines(info));
      assert.match(all, /✓ facilitator command and agent skill installed/);
      assert.doesNotMatch(all, /Next steps/);
      // the setup is written down, the board starts and the page opens
      await h.waitFor(() => fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), x => x, 30000, 250);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.url.startsWith(info.origin + "/"), 120000, 250);
      assert.equal(h.listenerPids(info.port).length, 1);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.status.state === "none", 60000, 250);
      // the installer's own work landed in the fixture's home only
      assert.ok(fs.existsSync(path.join(info.env.HOME, ".local", "share", "facilitator", "bin", "facilitator")));
    } finally {
      await finish(info, app, "setup-box");
      removeFixture(info);
    }
  });

test("with neither Claude Code nor Codex the box says so and shows Check again, which looks again",
  { timeout: 300000 }, async () => {
    const info = setupFixture({ claude: false });
    let app;
    try {
      app = await launch(info);
      await until(info, "Neither Claude Code nor Codex was found.");
      const stopped = await h.waitFor(() => state(info), f => !!f.button, 30000, 250);
      assert.equal(stopped.button, "Check again");
      assert.equal(stopped.running, false);
      const text = (await lines(info)).join("\n");
      assert.match(text, /Then press Check again\. Nothing was changed\./);
      assert.doesNotMatch(text, /install\.sh again/);
      await shot(info, "no-agent-check-again.png");
      assert.equal(h.listenerPids(info.port).length, 0, "no board starts");
      // a claude appears; Check again runs the installer again and it goes through
      addClaude(info);
      await send(info, { do: "setup", op: "again" }, 10000);
      await until(info, PHONE);
      assert.ok((await lines(info)).some(l => l.startsWith("✓ Claude Code found.")));
      assert.equal((await state(info)).button, null);
      await type(info, "n");
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.url.startsWith(info.origin + "/"), 120000, 250);
    } finally {
      await finish(info, app, "setup-box-no-agent");
      removeFixture(info);
    }
  });

test("quitting while the installer waits for an answer ends it", { timeout: 300000 }, async () => {
  const info = setupFixture();
  let app;
  try {
    app = await launch(info);
    await until(info, PHONE);
    await quit(info, app);
    assert.equal(h.alive(app.pid), false);
    assert.equal(fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), false);
    app = null;
  } finally {
    await finish(info, app, "setup-box-quit");
    removeFixture(info);
  }
});
