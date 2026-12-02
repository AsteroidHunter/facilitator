// the agents are the board's operator's, not the app's: what the app does and does not end, with an agent running. a
// test build on a fixture board, whose guard starts the fixture's operator (the product's own agent_operator, run by
// the fixture's command) and whose app puts its Node in the fixture's data/operator/node at its start. before the first
// launch the fixture's data/operator gets a stand-in of Facilitator's copy of Claude Code, as setup-box.test.cts stands
// it in (pinned to the fixture's own lockfile, as agents.installed checks it, with a claude that says it is signed in,
// and Claude Code alone chosen at setup), whose adapter is a small script that notes its pid and runs the scripted
// agent (app/tests/fixtures/fake_acp_agent.py) as its own child: the operator starts it, unchanged, as its own child
// on the copy of Node the app put there, and no real agent and no download is ever reached (the fixture's own
// agents.py is asked first, and the test stops when it would find anything else). a card on a scratch project starts
// the agent and has it start a long command in the background, the stand-in of a background worker. then the adapter,
// the scripted agent below it and that worker, each by its pid and its start time, with the operator: they outlive a
// SIGKILL of the app, a quit for a new copy of the app (SIGINFO to the guard, which is what `facilitator restart`
// sends) and the quit Restart now starts for an update (the test build's updateQuit, main.js, as a downloaded update
// is not to be had here), and after each the next launch adopts the board and the same agent answers the card on the
// same conversation, with no program started again and no conversation opened or picked up again; after Quit the
// operator, the adapter, the agent and its worker are all gone. the copy of Node is checked for its layout and stamp,
// and nothing is run from the bundle. build the test copy first: `npm --prefix desktop/electron run build:test`. run
// once, not on re-runs
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { record }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeFixture, removeFixture, PYTHON }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");
const { WORKTREE }: import("./helpers/isolation.cts").Api = require("./helpers/isolation.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle-agents"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const APP_QUIT_WAIT_MS = 12000;   // root S3: APP_QUIT_WAIT
const AGENT_ENDED_MS = 20000;     // how long after the app's exit the operator and its agent may take to be gone
const FAKE_AGENT = path.join(WORKTREE, "app", "tests", "fixtures", "fake_acp_agent.py");
const PROJECT_NAME = "kept-agent";

const operatorFolder = (info?) => path.join(info.board, "data", "operator");

// the operator the fixture's guard started: the pid in its lock file, while it is alive
const operatorPid = (info?) => {
  try {
    const pid = Number(fs.readFileSync(path.join(operatorFolder(info), "operator.lock"), "utf8").trim());
    return pid > 0 && h.alive(pid) ? pid : 0;
  } catch (e) {
    return 0;
  }
};

function exited(proc?, timeoutMs?) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  const page = await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  return { app, page };
}

// the processes now, by pid: the parent, the start as ps says it (to the second) and the command line
function processes(): Map<number, { ppid: number; start: string; args: string }> {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,ppid=,lstart=,args="], { encoding: "utf8" });
  const seen = new Map();
  for (const line of (got.stdout || "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+(.*)$/.exec(line);
    if (m) seen.set(Number(m[1]), { ppid: Number(m[2]), start: m[3].replace(/\s+/g, " "), args: m[4] });
  }
  return seen;
}

// for each process kept, whether it still runs: its pid there with the same start, so a pid the system has
// handed on to another process counts as gone
function running(kept?, table = processes()) {
  return Object.fromEntries(Object.entries(kept).map(([name, p]: [string, any]) => {
    const now = table.get(p.pid);
    return [name, !!now && now.start === p.start];
  }));
}

// Facilitator's copy of Claude Code stood in for in the fixture's operator folder, where agents.installed and
// claude_code find it: agents/claude/<pin>, pin being the first 16 hex digits of the SHA-256 of the fixture's own
// pinned lockfile, holding that stamp. its adapter, the program the operator starts on its Node, notes its pid and runs
// the scripted agent as its own child, with what the scripted agent is to do: note what it learns and the sessions it
// opens, offer to pick a conversation up again, name its models as the Claude agent does, and start a long sleep in a
// session of its own, as Claude Code runs a command in the background, when a message says "spawn a process". its
// claude says it is signed in with a Claude plan. agents/chosen.json says Claude Code alone was chosen at setup, so
// the operator neither tries Codex nor downloads anything. answers the pin folder and the files the stand-in writes
function standIn(info?) {
  const operator = operatorFolder(info);
  const lock = fs.readFileSync(path.join(info.board, "app", "agent_operator", "agents", "claude", "package-lock.json"));
  const sha = crypto.createHash("sha256").update(lock).digest("hex");
  const pin = path.join(operator, "agents", "claude", sha.slice(0, 16));
  const entry = path.join(pin, "node_modules", "@agentclientprotocol", "claude-agent-acp", "dist", "index.js");
  const claude = path.join(pin, "node_modules", "@anthropic-ai", `claude-agent-sdk-darwin-${process.arch}`, "claude");
  const notes = path.join(info.fixture, "agent-notes");
  for (const dir of [path.dirname(entry), path.dirname(claude), notes]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const files = { starts: path.join(notes, "starts.txt"), log: path.join(notes, "fake.log"),
                  sessions: path.join(notes, "sessions.json"), prompts: path.join(notes, "prompts.jsonl") };
  const env = { FAKE_ACP_LOG: files.log, FAKE_ACP_SESSIONS: files.sessions, FAKE_ACP_PROMPTS: files.prompts,
                FAKE_ACP_WAY: "resume", FAKE_ACP_MODELS: "named", FAKE_ACP_BACKGROUND: "1" };
  fs.writeFileSync(entry, [
    "// a stand-in for the Claude agent's adapter, written by lifecycle-agents.test.cts",
    'const { spawn } = require("node:child_process");',
    `require("node:fs").appendFileSync(${JSON.stringify(files.starts)}, process.pid + "\\n");`,
    `const child = spawn(${JSON.stringify(PYTHON)}, ["-B", ${JSON.stringify(FAKE_AGENT)}],`,
    `                    { stdio: "inherit", env: { ...process.env, ...${JSON.stringify(env)} } });`,
    'child.on("exit", code => process.exit(code === null ? 1 : code));',
    "",
  ].join("\n"));
  fs.writeFileSync(claude, '#!/bin/sh\necho \'{"loggedIn": true, "authMethod": "claude.ai"}\'\n', { mode: 0o755 });
  fs.writeFileSync(path.join(pin, "installed-lock.sha256"), sha + "\n");
  fs.writeFileSync(path.join(operator, "agents", "chosen.json"), JSON.stringify({ claude: true, codex: false }) + "\n",
                   { mode: 0o600 });
  return { pin, files };
}

// what the fixture's own agents.py finds before any operator starts: the stand-in's folder and its claude, and Claude
// Code alone chosen. anything else could have the operator download the real package, so the test stops there
function checkStandIn(info?, pin?) {
  const code = ["import json, sys", "sys.path.insert(0, sys.argv[1])", "import agents",
                "entry = agents.KNOWN['claude']",
                "where = agents.installed('claude', entry, folder=sys.argv[2])",
                "print(json.dumps({'installed': str(where) if where else None,",
                "                  'claude': str(agents.claude_code(entry, where)) if where else None,",
                "                  'chosen': agents.chosen(sys.argv[2])}))"].join("\n");
  const done = spawnSync(PYTHON, ["-B", "-I", "-c", code, path.join(info.board, "app", "agent_operator"), operatorFolder(info)],
                         { encoding: "utf8", env: { HOME: info.env.HOME, PATH: "/usr/bin:/bin" }, timeout: 30000 });
  const said = JSON.parse((done.stdout || "").trim().split("\n").pop() || "null");
  assert.ok(said, "the fixture's agents.py said nothing: " + (done.stderr || "").slice(-500));
  assert.equal(said.installed, pin, "the operator would not find the stand-in");
  assert.ok(said.claude && said.claude.startsWith(pin + path.sep), "the operator would read another claude's sign-in");
  assert.deepEqual(said.chosen, { claude: true, codex: false });
  return said;
}

// a call the board's own page makes, with its window cookie and its own origin, as the person's own words go
async function asPage(page?, method?, route?, body?) {
  const said = await h.within(page.evaluate(async ({ method: m, route: r, body: b }) => {
    const got = await fetch(r, { method: m, body: b });
    let value = null;
    try { value = await got.json(); } catch (e) { value = null; }
    return { status: got.status, value };
  }, { method, route, body }), 15000, `${method} ${route} from the board's page`);
  assert.equal(said.status, 200, `${method} ${route}: ${JSON.stringify(said.value)}`);
  return said.value;
}

// the operator's record of the lane's agent (agents.json in its folder), or null
function recordOf(info?, lane?) {
  try {
    const kept = JSON.parse(fs.readFileSync(path.join(operatorFolder(info), "agents.json"), "utf8")).agents;
    return kept.find(e => e.lane === lane) || null;
  } catch (e) {
    return null;
  }
}

const linesOf = (file?) => { try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch (e) { return []; } };
const logOf = (files?) => linesOf(files.log).map(l => { try { return JSON.parse(l); } catch (e) { return {}; } });
const replyOf = (state?, card?) => { const b = state.boxes.find(x => x.id === card); return b ? b.reply || "" : ""; };

// the card answered with the scripted agent's echo of these words
async function answered(info?, card?, words?, timeoutMs = 90000) {
  const state = await h.waitFor(() => h.api(info, "GET", "/state"), s => replyOf(s, card).includes("ECHO: " + words),
                                timeoutMs, 500);
  return replyOf(state, card);
}

// what says the agent is the one it was, on the conversation it was: the program started once, one conversation
// opened and none picked up again, and the operator's record naming the same pid, start and conversation
function sameAgent(info?, lane?, files?, first?) {
  const entry = recordOf(info, lane) || {};
  const log = logOf(files);
  return { starts: linesOf(files.starts).length, sessions: JSON.parse(fs.readFileSync(files.sessions, "utf8")),
           opened: log.filter(e => e.new_session).length, pickedUp: log.filter(e => e.picked_up).length,
           record: { pid: entry.pid, pid_start: entry.pid_start, session: entry.session, state: entry.state },
           same: entry.pid === first.pid && entry.pid_start === first.pid_start && entry.session === first.session };
}

function checkSameAgent(seen?) {
  assert.equal(seen.starts, 1, "the agent's program was started again");
  assert.deepEqual(seen.sessions, ["fake-session-1"], "another conversation was opened");
  assert.equal(seen.opened, 1);
  assert.equal(seen.pickedUp, 0, "the conversation was picked up again by another program");
  assert.equal(seen.same, true, "the operator's record names another agent or conversation: " + JSON.stringify(seen.record));
}

// the board window as the app shows it, and whether the app ever made itself the active one
async function windowNote(app?) {
  const facts = await h.windowFacts(app).catch(() => null);
  const focus = await h.focusSeen(app).catch(() => null);
  return facts ? { visible: facts.visible, minimized: facts.minimized, bounds: facts.bounds, focus } : { focus };
}

// what is left of the agent's processes once the test is done, whatever happened: the operator, when it is the
// fixture's own, asked to end first, which ends its agent; then each process the test kept, by its pid and start
async function endLeft(info?, kept?) {
  const operator = operatorPid(info);
  const table = processes();
  if (operator && table.get(operator) && table.get(operator).args.includes(info.board)) {
    try { process.kill(operator, "SIGTERM"); } catch (e) { /* gone */ }
    await h.waitFor(() => h.alive(operator), alive => !alive, 20000, 200).catch(() => {});
  }
  const left = running(kept);
  for (const [name, still] of Object.entries(left)) {
    if (still) { try { process.kill(kept[name].pid, "SIGKILL"); } catch (e) { /* gone */ } }
  }
  return left;
}

test("the operator's agent, and the worker it started, outlive a crash of the app, a quit for a new copy and a quit " +
     "for an update, the next launch has the same agent answer on the same conversation, and Quit ends them",
     { timeout: 480000 }, async () => {
    const info = makeFixture();
    let app;
    let page;
    const kept: Record<string, { pid: number; ppid: number; start: string; args: string }> = {};
    const out: any = (found.agents = {});
    let files;
    try {
      const stood = standIn(info);
      files = stood.files;
      out.standIn = checkStandIn(info, stood.pin);
      ({ app, page } = await launch(info));
      // the app put the Node it carries where the operator reads a copy: the pinned release's folder, its stamp the
      // pinned tarball's SHA-256 (agent_operator/fetch.py, node_program), with the program and the licence
      const pin = JSON.parse(fs.readFileSync(path.join(h.TEST_APP, "Contents", "Resources", "node", "pin.json"), "utf8"));
      const copy = path.join(operatorFolder(info), "node", "v" + pin.version);
      out.node = { stamp: fs.readFileSync(path.join(copy, "installed-node.sha256"), "utf8").trim(), files: fs.readdirSync(copy).sort() };
      assert.equal(out.node.stamp, pin.tarball_sha256);
      assert.deepEqual(out.node.files, ["LICENSE", "bin", "installed-node.sha256"]);
      assert.ok(fs.statSync(path.join(copy, "bin", "node")).isFile());
      assert.equal(fs.existsSync(path.join(operatorFolder(info), "agent-host.sock")), false, "no agent host any more");
      const mac = JSON.parse(fs.readFileSync(path.join(operatorFolder(info), "mac.json"), "utf8"));
      assert.deepEqual(Object.keys(mac).sort(), ["board", "key"], "mac.json names no agent host");

      const operator = await h.waitFor(() => operatorPid(info), pid => pid > 0, 60000, 250);
      const server = h.listenerPids(info.port)[0];

      // a scratch project in the fixture's home, trusted and made as the folder picker makes one, and a card on it
      // with the person's words: the board names the lane to the operator, which starts the agent for it
      const folder = path.join(info.env.HOME, "projects", PROJECT_NAME);
      fs.mkdirSync(folder, { recursive: true });
      await asPage(page, "POST", "/trust", folder);
      const lane = (await asPage(page, "POST", "/project?name=" + PROJECT_NAME, folder)).id;
      const card = (await asPage(page, "POST", "/create?project=" + encodeURIComponent(lane), "Kept agent")).id;
      await asPage(page, "POST", "/send?box=" + encodeURIComponent(card), "spawn a process");
      out.started = { lane, card, reply: await answered(info, card, "spawn a process") };

      // the agent's processes: the adapter the operator started as its own child on the copy of Node, the scripted
      // agent below it, and the long command that agent started in a session of its own, below it too
      const entry = await h.waitFor(() => recordOf(info, lane), e => !!e && e.pid > 0 && !!e.session, 30000, 250);
      const worker = await h.waitFor(() => logOf(files).filter(e => e.spawned).map(e => e.spawned), p => p.length > 0, 30000, 250);
      const table = processes();
      const adapter = table.get(entry.pid);
      const agent = [...table].find(([, p]) => p.ppid === entry.pid && p.args.includes(FAKE_AGENT));
      assert.ok(adapter, "the adapter the record names is not running");
      assert.ok(agent, "no scripted agent runs below the adapter");
      Object.assign(kept, { operator: { pid: operator, ...table.get(operator) }, adapter: { pid: entry.pid, ...adapter },
                            agent: { pid: agent[0], ...agent[1] }, worker: { pid: worker[0], ...table.get(worker[0]) } });
      out.started.processes = kept;
      out.started.record = { pid: entry.pid, pid_start: entry.pid_start, session: entry.session, node_folder: entry.node_folder };
      // the paths as the operator wrote them, which may be the real paths of the fixture's
      const [realCopy, realPin] = [fs.realpathSync(copy), fs.realpathSync(stood.pin)];
      const program = ["node_modules", "@agentclientprotocol", "claude-agent-acp", "dist", "index.js"];
      assert.equal(adapter.ppid, operator, "the adapter is not the operator's own child");
      assert.ok([copy, realCopy].some(c => adapter.args.startsWith(path.join(c, "bin", "node") + " ")),
                "the adapter runs on another Node: " + adapter.args);
      assert.ok([stood.pin, realPin].some(p => adapter.args.endsWith(" " + path.join(p, ...program))),
                "the adapter is another program: " + adapter.args);
      assert.equal(fs.realpathSync(entry.node_folder), realCopy);
      assert.equal(kept.worker.ppid, agent[0], "the worker is not the scripted agent's child");
      assert.equal(kept.worker.args, "sleep 300");
      assert.deepEqual(linesOf(files.starts).map(Number), [entry.pid]);
      const first = { pid: entry.pid, pid_start: entry.pid_start, session: entry.session };

      // after each way the app goes, the operator, the adapter, the agent and its worker run on as they were, and the
      // next launch adopts the board and the same agent answers the card on the same conversation
      const outlived = (stage?) => {
        const seen = { running: running(kept), operator: operatorPid(info), listener: h.listenerPids(info.port) };
        out[stage] = { ...out[stage], ...seen };
        assert.deepEqual(seen.running, { operator: true, adapter: true, agent: true, worker: true }, `${stage}: ended`);
        assert.equal(seen.operator, operator, `${stage}: another operator`);
        assert.deepEqual(seen.listener, [server], `${stage}: the board went`);
      };
      const takenOver = async (stage?, since?, words?) => {
        const ready = h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard");
        await asPage(page, "POST", "/send?box=" + encodeURIComponent(card), words);
        const reply = await answered(info, card, words);
        const seen = sameAgent(info, lane, files, first);
        out[stage].next = { ready: ready && ready.mode, operator: operatorPid(info), reply, ...seen, running: running(kept) };
        assert.equal(out[stage].next.ready, "adopted", `${stage}: the next launch did not adopt the board`);
        assert.equal(out[stage].next.operator, operator, `${stage}: the next launch found another operator`);
        checkSameAgent(seen);
        assert.deepEqual(out[stage].next.running, { operator: true, adapter: true, agent: true, worker: true });
      };

      // a crash of the app: the guard reads the end of its input as the app gone and leaves the board and the operator
      out.crashed = { window: await windowNote(app) };
      process.kill(app.process().pid, "SIGKILL");
      await exited(app.process(), 10000);
      app = null;
      await h.sleep(3000);
      outlived("crashed");
      let since = h.logLines(info).length;
      ({ app, page } = await launch(info));
      await takenOver("crashed", since, "still here after the kill");

      // a quit for a new copy: SIGINFO to the guard asks the app to close and leave the board running (detach)
      out.replaced = { window: await windowNote(app) };
      since = h.logLines(info).length;
      const guardPid = record(info).guard_pid;
      assert.ok(guardPid, "the record names no guard");
      process.kill(guardPid, "SIGINFO");
      let gone = await exited(app.process(), 30000);
      app = null;
      assert.ok(gone, "the app did not close for a new copy");
      await h.sleep(3000);
      let lines = h.logLines(info).slice(since);
      out.replaced.asked = lines.filter(l => l.kind === "replace-asked" || l.kind === "detached").map(l => l.kind);
      assert.deepEqual(out.replaced.asked, ["replace-asked", "detached"]);
      outlived("replaced");
      since = h.logLines(info).length;
      ({ app, page } = await launch(info));
      await takenOver("replaced", since, "still here after the new copy");

      // the quit Restart now starts for an update, of its own kind (pure/quit-order.js): no agents question, and the
      // guard told to detach, as for a new copy. the test build's updateQuit starts it, since no downloaded update
      // is to be had here, so the updater's own restart is not part of it
      out.updated = { window: await windowNote(app) };
      assert.equal(await h.within(app.evaluate(() => typeof globalThis.facilitatorTest.updateQuit), 5000, "updateQuit"),
                   "function", "the test build has no updateQuit");
      since = h.logLines(info).length;
      await h.within(app.evaluate(() => { globalThis.facilitatorTest.updateQuit(); }), 5000, "updateQuit").catch(() => {});
      gone = await exited(app.process(), 30000);
      app = null;
      assert.ok(gone, "the app did not close for an update");
      await h.sleep(3000);
      lines = h.logLines(info).slice(since);
      out.updated.quit = lines.filter(l => l.kind === "quit").map(l => l.stage);
      out.updated.asked = lines.filter(l => l.kind === "replace-asked" || l.kind === "detached").map(l => l.kind);
      assert.ok(out.updated.quit.includes("detach"), "the update's quit did not detach: " + out.updated.quit.join(", "));
      assert.ok(!out.updated.quit.includes("agents"), "the update's quit asked the agents question");
      assert.deepEqual(out.updated.asked, ["detached"]);
      outlived("updated");
      since = h.logLines(info).length;
      ({ app, page } = await launch(info));
      await takenOver("updated", since, "still here after the update");

      // Quit stops the board and the operator, which ends its agent and everything below it. while the agent listens
      // the app asks "Quit Facilitator?" first, answered Quit here through the test channel
      out.quit = { window: await windowNote(app) };
      await hooked.command(info, { do: "quit-question", answer: "quit" });
      since = h.logLines(info).length;
      const began = Date.now();
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const exit = await exited(app.process(), 20000);
      app = null;
      const took = Date.now() - began;
      const ended = await h.waitFor(() => running(kept), r => Object.values(r).every(still => !still), AGENT_ENDED_MS, 100)
        .catch(() => running(kept));
      const asked = h.logLines(info).slice(since).find(l => l.kind === "quit" && l.stage === "agents");
      out.quit = { ...out.quit, exit, ms: took, endedMs: Date.now() - began, running: ended, operator: operatorPid(info),
                   listener: h.listenerPids(info.port), asked: asked ? { lanes: asked.lanes, answer: asked.answer } : null };
      assert.ok(exit, "the app did not exit");
      assert.ok(took <= APP_QUIT_WAIT_MS + 5000, `Quit took ${took} ms`);
      assert.deepEqual(ended, { operator: false, adapter: false, agent: false, worker: false }, "Quit left some running");
      assert.equal(out.quit.operator, 0, "Quit left the operator running");
      assert.deepEqual(out.quit.listener, []);
    } finally {
      if (app) await hooked.command(info, { do: "quit-question", answer: "quit" }, 5000).catch(() => {});
      await h.closeApp(app, info);
      out.leftAtEnd = await endLeft(info, kept);
      const dir = h.copyEvidence(info, "lifecycle-agents");
      const operatorLogs = fs.existsSync(operatorFolder(info))
        ? fs.readdirSync(operatorFolder(info)).filter((name) => /^operator-\d{8}(\.\d+)?\.log$/.test(name)) : [];
      for (const file of [...Object.values(files || {}), ...operatorLogs.map((name) => path.join(operatorFolder(info), name)),
                          path.join(operatorFolder(info), "agents.json")])
        if (fs.existsSync(file as string)) fs.copyFileSync(file as string, path.join(dir, "agent-" + path.basename(file as string)));
      removeFixture(info);
    }
  });
