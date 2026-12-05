// the first-open box of the release build (out/release-<chip>): with no setup marker and no board
// set up earlier, the board folder's own install.sh runs in the box, through the person's login
// shell, and its questions are answered with keys as in Terminal. the states: asking the two agent
// questions and y / n, asking Tailscale, no to both with Check again, Ctrl+C with Try again, and
// done, after which the board opens; yes to both with neither agent signed in, which ends with the
// sign-in box sliding in beside the install box (the boxes measured before, during and after, and
// each agent signed in with a stand-in that acts as the real login does); and a board set up
// earlier, moved in at the first open in the same box, with the move's steps in place of the
// setup's. pictures of each go to the folder
// SETUP_SHOTS names, when it is set. the build is
// named here before the helpers read it; build it first with
// `npm --prefix desktop/electron run build:release`. HOME is the fixture's fake home, and the
// board folder is the fixture's (FACILITATOR_APP_BOARD), whose data/operator holds a stand-in of
// Facilitator's copy of Claude Code that says it is signed in, so a yes downloads nothing:
// nothing here touches the account's own files or the network
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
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

const USE_CLAUDE = "Do you have a paid Claude plan? (y / n)";
const USE_CODEX = "Do you have a ChatGPT plan? (y / n)";
const NEEDS = "Facilitator needs a paid Claude plan or a ChatGPT plan. Press Check again once you have one.";
const INSTALL_PAGES = "Claude plans: claude.com/pricing ChatGPT plans: chatgpt.com/pricing";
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

// a fixture whose setup has not run, with Facilitator's copy of Claude Code stood in for in
// data/operator (pinned to the bundled lockfile, as agents.installed checks it), whose claude says
// it is signed in with a Claude plan: a yes to Claude Code is then checked and found ready, and
// nothing is downloaded. PATH holds no claude or codex of the real Mac
function setupFixture({ holdMs = 0 } = {}) {
  const info = makeReleaseFixture({ setup: false });
  const lock = fs.readFileSync(path.join(PROJECT, "..", "..", "app", "agent_operator", "agents", "claude", "package-lock.json"));
  const sha = crypto.createHash("sha256").update(lock).digest("hex");
  const pin = path.join(info.board, "data", "operator", "agents", "claude", sha.slice(0, 16));
  const entry = path.join(pin, "node_modules", "@agentclientprotocol", "claude-agent-acp", "dist", "index.js");
  const claude = path.join(pin, "node_modules", "@anthropic-ai", `claude-agent-sdk-darwin-${process.arch}`, "claude");
  for (const file of [entry, claude]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(entry, "// stand-in\n");
  fs.writeFileSync(claude, '#!/bin/sh\necho \'{"loggedIn": true, "authMethod": "claude.ai"}\'\n', { mode: 0o755 });
  fs.writeFileSync(path.join(pin, "installed-lock.sha256"), sha + "\n");
  info.env.PATH = `${info.env.FACILITATOR_APP_PATH_PREFIX}:${BASE_PATH}`;
  if (holdMs) info.env.FACILITATOR_APP_SETUP_HOLD_MS = String(holdMs);
  fs.writeFileSync(info.env_file, JSON.stringify(info.env, null, 2) + "\n");
  return info;
}

// the same fixture with stand-ins for Facilitator's copy of both agents, each signed out: their
// `login` waits for a line, writes a "signed in" file beside itself and ends, and their status
// commands read that file, as the real ones read their own sign-ins. pinned to the bundled
// lockfiles, so a yes to either finds the copy ready and downloads nothing
function signInFixture({ holdMs = 4000 } = {}) {
  const info = setupFixture({ holdMs });
  const operator = path.join(info.board, "data", "operator", "agents");
  const pinOf = (agent: string) => {
    const lock = fs.readFileSync(path.join(PROJECT, "..", "..", "app", "agent_operator", "agents", agent, "package-lock.json"));
    return crypto.createHash("sha256").update(lock).digest("hex").slice(0, 16);
  };
  const claude = path.join(operator, "claude", pinOf("claude"), "node_modules", "@anthropic-ai", `claude-agent-sdk-darwin-${process.arch}`, "claude");
  fs.writeFileSync(claude, `#!/bin/sh
here="$(dirname "$0")"
case "$1 $2" in
  "auth status")
    if [ -f "$here/signed-in" ]; then echo '{"loggedIn": true, "authMethod": "claude.ai"}'; exit 0; fi
    echo '{"loggedIn": false}'; exit 1;;
  "auth login")
    echo "Opening browser to sign in…"
    echo "If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true"
    printf "Paste code here if prompted > "
    read line
    : > "$here/signed-in"
    echo "Login successful."
    exit 0;;
esac
exit 2
`, { mode: 0o755 });
  const triple = process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
  const codexPin = path.join(operator, "codex", pinOf("codex"));
  const codexEntry = path.join(codexPin, "node_modules", "@agentclientprotocol", "codex-acp", "dist", "index.js");
  const codex = path.join(codexPin, "node_modules", "@openai", `codex-darwin-${process.arch}`, "vendor", triple, "bin", "codex");
  for (const file of [codexEntry, codex]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(codexEntry, "// stand-in\n");
  fs.writeFileSync(codex, `#!/bin/sh
here="$(dirname "$0")"
case "$1 $2" in
  "login status")
    if [ -f "$here/signed-in" ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi
    echo "Not logged in" >&2; exit 1;;
  "login ")
    echo "Starting local login server on http://localhost:1455. If your browser did not open, navigate to this URL to authenticate:"
    echo "https://auth.openai.com/oauth/authorize?response_type=code"
    read line
    : > "$here/signed-in"
    exit 0;;
esac
exit 2
`, { mode: 0o755 });
  fs.writeFileSync(path.join(codexPin, "installed-lock.sha256"), crypto.createHash("sha256")
    .update(fs.readFileSync(path.join(PROJECT, "..", "..", "app", "agent_operator", "agents", "codex", "package-lock.json"))).digest("hex") + "\n");
  // where each stand-in keeps its sign-in: nothing is there yet, so both are signed out
  info.signedInAt = { claude: path.dirname(claude), codex: path.dirname(codex) };
  return info;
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
      // the box is the installer's own: no banner, the two paragraphs, the two agent questions
      // answered with keys, the steps with the Python inside the app and our copy of Claude Code
      await until(info, USE_CLAUDE);
      await shot(info, "asking-agents.png");
      await type(info, "y");
      await until(info, USE_CODEX);
      await type(info, "n");
      const first = await until(info, PHONE);
      assert.ok(first[0].startsWith("Facilitator is an opinionated and"), first[0]);
      assert.ok(first.some(l => l === "✓ Facilitator's copy of Claude Code is ready."), first.join("\n"));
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
      // Try again runs it again from its start, both questions too; n ends the phone client
      // question, and it is done
      await send(info, { do: "setup", op: "again" }, 10000);
      await until(info, USE_CLAUDE);
      await type(info, "y");
      await until(info, USE_CODEX);
      await type(info, "n");
      await until(info, PHONE);
      await type(info, "n");
      await until(info, "Facilitator is ready!");
      await until(info, "Starting the board");
      if (SHOTS) await shot(info, "done.png");
      const all = flat(await lines(info));
      assert.match(all, /✓ facilitator command and agent skill installed/);
      assert.doesNotMatch(all, /Next steps/);
      // the setup is written down, the board starts and the page opens
      await h.waitFor(() => fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), x => x, 30000, 250);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.url.startsWith(info.origin + "/"), 120000, 250);
      assert.equal(h.listenerPids(info.port).length, 1);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.status.state === "none", 60000, 250);
      // the box stayed over the window while the board started, and goes once the board's page has drawn
      await h.waitFor(() => state(info), f => f.shown === false, 60000, 250);
      // the installer's own work landed in the fixture's home only
      assert.ok(fs.existsSync(path.join(info.env.HOME, ".local", "share", "facilitator", "bin", "facilitator")));
    } finally {
      await finish(info, app, "setup-box");
      removeFixture(info);
    }
  });

test("no to both questions stops with the line that says an agent is needed and Check again, which asks both again",
  { timeout: 300000 }, async () => {
    const info = setupFixture();
    let app;
    try {
      app = await launch(info);
      await until(info, USE_CLAUDE);
      await type(info, "n");
      await until(info, USE_CODEX);
      await type(info, "n");
      await until(info, NEEDS + " " + INSTALL_PAGES);
      const stopped = await h.waitFor(() => state(info), f => !!f.button, 30000, 250);
      assert.equal(stopped.button, "Check again");
      assert.equal(stopped.running, false);
      await shot(info, "no-agent-check-again.png");
      assert.equal(h.listenerPids(info.port).length, 0, "no board starts");
      // Check again runs the installer again from its start: both questions, then a yes goes through
      await send(info, { do: "setup", op: "again" }, 10000);
      await until(info, USE_CLAUDE);
      assert.equal((await state(info)).button, null);
      await type(info, "y");
      await until(info, USE_CODEX);
      await type(info, "n");
      await until(info, PHONE);
      assert.ok((await lines(info)).some(l => l === "✓ Facilitator's copy of Claude Code is ready."));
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
    await until(info, USE_CLAUDE);
    await quit(info, app);
    assert.equal(h.alive(app.pid), false);
    assert.equal(fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), false);
    app = null;
  } finally {
    await finish(info, app, "setup-box-quit");
    removeFixture(info);
  }
});

// a person with a board set up earlier: an older cloned Facilitator the fixture home's command
// link leads to (not a developer install), with its cards. at the first open the same box shows
// the steps that move it in, each as it runs, in place of the setup's own, and the board opens
// when they end. the box is held a moment after, to read its lines
const MOVED = "Your cards and settings are now in the Facilitator app!";
test("a board set up earlier is moved in with the move's steps in the setup box, and the board opens",
  { timeout: 300000 }, async () => {
    const info = setupFixture({ holdMs: 4000 });
    const old = path.join(path.dirname(info.board), "old-clone");
    fs.mkdirSync(path.join(old, "data"), { recursive: true });
    fs.writeFileSync(path.join(old, "data", "state.json"), JSON.stringify({ cards: [] }));
    fs.writeFileSync(path.join(old, "facilitator-command"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(old, "facilitator"), "print('stopped')\n");   // the old folder's own stop
    const link = path.join(info.env.HOME, ".local", "share", "facilitator", "bin", "facilitator");
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(path.join(old, "facilitator-command"), link);
    let app;
    try {
      app = await launch(info);
      await until(info, MOVED);
      const rows = await lines(info);
      assert.ok(rows[0].startsWith("Facilitator is an opinionated and"), rows[0]);
      const all = flat(rows);
      let at = -1;
      for (const step of ["1. Finding your board", `✓ Found your board in ${fs.realpathSync(old)}.`, "2. Stopping your board",
                          "✓ Your board is stopped.", "3. Copying your cards and settings", "✓ Copied 1 file",
                          "4. Command and skill", "✓ The facilitator command in your terminal now opens the app's board.",
                          `✦ ${MOVED}`, "Starting the board"]) {
        const next = all.indexOf(step, at + 1);
        assert.ok(next > at, `${step} is missing or out of order: ${all}`);
        at = next;
      }
      assert.doesNotMatch(all, /Your plan|█|Python|Mobile app/);
      await shot(info, "moved.png");
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.url.startsWith(info.origin + "/"), 120000, 250);
      const marker = JSON.parse(fs.readFileSync(path.join(info.board, "data", ".facilitator-app-setup.json"), "utf8"));
      assert.equal(marker.moved_from, fs.realpathSync(old), "the move's own setup marker is kept");
      assert.ok(fs.existsSync(path.join(info.board, "data", ".moved-from.json")));
      assert.equal(fs.readlinkSync(link), path.join(info.board, "facilitator-command"));
      assert.ok(fs.existsSync(path.join(old, "data", "state.json")), "the old folder keeps its cards");
    } finally {
      await finish(info, app, "setup-box-moved");
      removeFixture(info);
    }
  });

// yes to both with neither agent signed in: the installer ends at "4. Signing in" and the sign-in box
// slides in from the window's right edge while the install box moves left, so the two stay centred
// together on the window; Claude Code is signed in first, then Codex in the same box, then the box
// slides out, the install box returns to the centre, and the board opens. the boxes are measured with
// the page's own places (the rectangles of both boxes and the window), within a point
const PAIR_GAP = 24;
const SIGN_IN_PLACES = info => send(info, { do: "setup", op: "places" }, 10000).then(r => r.places);
const near = (a: number, b: number, why: string) => assert.ok(Math.abs(a - b) <= 1, `${why}: ${a} is not ${b}`);
test("with an agent left to sign in to, the sign-in box slides in beside the install box, the two centred together; Claude Code, then Codex, are signed in in it; it slides out and the board opens",
  { timeout: 300000 }, async () => {
    const info = signInFixture({ holdMs: 4000 });
    let app;
    try {
      app = await launch(info);
      await until(info, USE_CLAUDE);
      // before the slide: the install box's centre is the window's centre
      const before = await SIGN_IN_PLACES(info);
      assert.equal(before.mode, "single");
      assert.equal(before.sign, null);
      near(before.install.left + before.install.width / 2, before.window.width / 2, "the install box is centred before the slide");
      await shot(info, "sign-in-1-before.png");
      await type(info, "y");
      await until(info, USE_CODEX);
      await type(info, "y");
      await until(info, PHONE);
      await type(info, "n");
      await until(info, "4. Signing in");
      assert.ok(flat(await lines(info)).includes("Sign in so Facilitator can start your agents."));
      // the box slides in for Claude Code, and its program starts once it is in place
      const running = await h.waitFor(() => state(info), f => !!f.signIn && f.signIn.phase === "running", 60000, 250);
      assert.equal(running.signIn.agent, "claude");
      assert.equal(running.signIn.button, "Open the page again");
      const pair = await SIGN_IN_PLACES(info);
      assert.equal(pair.open, true);
      assert.equal(pair.mode, "two", "a window of the test's size holds two boxes");
      near(pair.install.width, pair.sign.width, "the boxes are the same width");
      near(pair.install.height, pair.sign.height, "and the same height");
      near(pair.sign.left - pair.install.right, PAIR_GAP, "the gap between them");
      near(pair.install.left, pair.window.width - pair.sign.right, "the two stand equally far from the window's edges");
      const signLines = async () => (await send(info, { do: "setup", op: "signin-lines" }, 10000)).lines as string[];
      const signTitle = async () => (await send(info, { do: "setup", op: "signin-lines" }, 10000)).title as string;
      const sign = await h.waitFor(signLines, rows => flat(rows).includes("Paste code here if prompted >"), 60000, 250);
      // the title stands in the box's bar, not among its lines
      assert.equal(await signTitle(), "Sign in to Claude Code");
      assert.ok(!sign.includes("Sign in to Claude Code"));
      assert.ok(flat(sign).includes("Your browser opens a sign-in page. Sign in with your Claude account, then come back here."), flat(sign));
      assert.ok(flat(sign).includes("Claude Code needs a paid Claude plan, Pro or higher."));
      await shot(info, "sign-in-2-pair-claude.png");
      // Enter is the pasted code the stand-in waits for: signed in, the done line in both boxes
      await send(info, { do: "setup", op: "signin-type", text: "\r" }, 10000);
      await h.waitFor(signLines, rows => flat(rows).includes("✓ Signed in to Claude Code."), 60000, 250);
      await until(info, "✓ Signed in to Claude Code.");
      // Codex follows, in the same place
      await h.waitFor(signTitle, title => title === "Sign in to Codex", 60000, 250);
      const codex = await signLines();
      assert.ok(flat(codex).includes("Sign in with your ChatGPT account, then come back here."));
      assert.ok(!flat(codex).includes("paid Claude plan"));
      const second = await SIGN_IN_PLACES(info);
      near(second.sign.left, pair.sign.left, "the box stays where it was for the next agent");
      near(second.install.left, pair.install.left, "and so does the install box");
      await h.waitFor(() => state(info), f => !!f.signIn && f.signIn.phase === "running" && f.signIn.agent === "codex", 60000, 250);
      await shot(info, "sign-in-3-pair-codex.png");
      await send(info, { do: "setup", op: "signin-type", text: "\r" }, 10000);
      await until(info, "✓ Signed in to Codex.");
      // the box slides out, the install box is centred again, and the ready lines are written
      const after = await h.waitFor(() => SIGN_IN_PLACES(info), p => p.open === false, 60000, 250);
      assert.equal(after.mode, "single");
      near(after.install.left + after.install.width / 2, after.window.width / 2, "the install box returns to the centre");
      await until(info, "Facilitator is ready!");
      await until(info, "Starting the board");
      await shot(info, "sign-in-4-after.png");
      const all = flat(await lines(info));
      assert.ok(all.indexOf("✓ Signed in to Claude Code.") < all.indexOf("✓ Signed in to Codex."));
      assert.ok(all.indexOf("✓ Signed in to Codex.") < all.indexOf("Facilitator is ready!"));
      // the board starts, and the setup is written down
      await h.waitFor(() => fs.existsSync(path.join(info.board, "data", ".facilitator-app-setup.json")), x => x, 30000, 250);
      await h.waitFor(() => send(info, { do: "window" }, 5000), f => f.url.startsWith(info.origin + "/"), 120000, 250);
      // the stand-ins wrote their sign-in beside themselves, which is where the operator reads it
      for (const agent of ["claude", "codex"]) assert.ok(fs.existsSync(path.join(info.signedInAt[agent], "signed-in")), `${agent} was signed in`);
    } finally {
      await finish(info, app, "setup-box-sign-in");
      removeFixture(info);
    }
  });
