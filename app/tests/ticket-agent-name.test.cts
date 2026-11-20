// The agent a ticket names, against a real throwaway board server (a copied
// server.py on an ephemeral loopback port, its own temp data, never the live
// board and never port 8877): a card remembers the whole name of the agent
// whose claim its reply landed on (its code name, opus-irm-15-1; a name from
// before the number, opus-irm15 or opus-irm15.2; an older operator's class,
// opus, as it gave it), in both snapshots, and keeps it through a restart. A
// name is kept as it was said, printable characters only, trimmed, at most 200
// of them, wherever a call names one: a worker's, opus-irm-15-1/sonnet-irm-15-1
// or opus-irm15/sonnet-irm15.1, goes through /link and /props whole. The reply's
// transcript row carries the name beside the word the usage counts read. The
// class-name rules themselves (agent_names.agent_class) are checked in the
// same file, straight from the module.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFile, spawn }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, mkdtemp, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const { freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

let child: TicketServerChild, fixtureDir: string, origin: string, port: number;
const settle = (ms = 25) => new Promise(r => setTimeout(r, ms));
async function post(route: string, body?: string) {
  const r = await fetch(origin + route, { method: "POST", body: body ?? "" });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
}
const state = async (): Promise<BoardState> => (await fetch(origin + "/state")).json();
const mstate = async (): Promise<PhoneState> => (await fetch(origin + "/m/state")).json();
const boxOf: (id: string) => Promise<BoardBox> = async id => (await state()).boxes.find(b => b.id === id)!;

async function startServer() {
  child = spawn(PYTHON, [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(fixtureDir, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", c => { out += c; });
  child.stderr.on("data", c => { out += c; });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("server exited:\n" + out);
    try { if ((await fetch(origin + "/state")).ok) return; } catch {}
    await settle();
  }
  throw new Error("server did not start:\n" + out);
}
async function stopServer() {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await new Promise(r => child.once("exit", r));
}

// the agent called `name` takes the lane's next claim, which must be the card
// `id` (the lane's older cards are answered first), and answers it
async function answerAs(name: string, id: string, text = "an invented answer") {
  for (let i = 0; i < 12; i++) {
    const wait = await (await fetch(`${origin}/wait?project=facilitator&timeout=3&agent=${encodeURIComponent(name)}`)).json();
    if (wait.idle) throw new Error("no queued card to claim for " + id);
    assert.equal((await post("/ack?project=facilitator&token=" + encodeURIComponent(wait.ack))).status, 200);
    assert.equal((await post("/reply?box=" + wait.box, wait.box === id ? text : "drained")).status, 200);
    if (wait.box === id) return;
  }
  throw new Error("card " + id + " was never claimed");
}
const create: (title: string) => Promise<string> = async title => (await post("/create?project=facilitator", title)).body.id;
// a card with a message waiting for the lane's agent
const ask: (title: string) => Promise<string> = async title => {
  const id = await create(title);
  assert.equal((await post("/send?box=" + id, "an invented question")).status, 200);
  return id;
};

before(async () => {
  fixtureDir = appFolder("facilitator-agentname-");
  port = await freePortPair();
  origin = `http://127.0.0.1:${port}`;
  let src = await readFile(path.join(ROOT, "server.py"), "utf8");
  src = src.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.ok(src.includes("FACILITATOR_TEST_PORT"), "port rebind anchor");
  // these cases are about agent names, not the typing hold
  // (typing-hold.test.cjs), so a message sent here is free to go out at once
  src = src.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.ok(src.includes("TYPING_HOLD = 0.0"), "typing hold anchor");
  await writeFile(path.join(fixtureDir, "server.py"), src);
  require(path.join(ROOT, "tests", "fixture-auth.cts")).copyBridgeFiles(fixtureDir);
  await copyFile(path.join(ROOT, "m-manifest.json"), path.join(fixtureDir, "m-manifest.json"));
  await copyFile(path.join(ROOT, "agent_names.py"), path.join(fixtureDir, "agent_names.py"));
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "Agent name fixture",
    items: [{ id: "0", bucket: "meta", project: "facilitator", title: "Standing meta" }],
  }));
  await startServer();
});
after(async () => { await stopServer(); if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true }); });

test("a card nobody has answered names no agent", async () => {
  const id = await create("Unanswered");
  assert.equal((await boxOf(id)).agent, "");
  assert.equal((await mstate()).boxes!.find(b => b.id === id)!.agent, "");
});

test("a reply credits the whole name of the agent that took the claim, in both snapshots", async () => {
  const id = await ask("Opus card");
  await answerAs("opus-irm-15-1", id);
  assert.equal((await boxOf(id)).agent, "opus-irm-15-1");
  assert.equal((await mstate()).boxes!.find(b => b.id === id)!.agent, "opus-irm-15-1");
});

test("a name given before the number form is credited whole, in both snapshots", async () => {
  for (const name of ["opus-irm15", "opus-irm18.2", "opus-irm15/sonnet-irm15.2", "opus-irm18.2/sonnet-irm-19-3"]) {
    const id = await ask("Old name card " + name);
    await answerAs(name, id);
    assert.equal((await boxOf(id)).agent, name);
    assert.equal((await mstate()).boxes!.find(b => b.id === id)!.agent, name);
  }
});

test("each card keeps its own agent when the lane's listener changes", async () => {
  const first = await ask("First card");
  const second = await ask("Second card");
  await answerAs("astra-irm-15-1", first);
  await answerAs("sonnet-irm-15-2", second);
  assert.equal((await boxOf(first)).agent, "astra-irm-15-1", "the first card took on the lane's later agent");
  assert.equal((await boxOf(second)).agent, "sonnet-irm-15-2");
});

test("an older operator's class is stored as it gave it, and so is any other name", async () => {
  const classed = await ask("Class card");
  await answerAs("opus", classed);
  assert.equal((await boxOf(classed)).agent, "opus");
  const other = await ask("Other card");
  await answerAs("Claude Sonnet 4.6", other);
  assert.equal((await boxOf(other)).agent, "Claude Sonnet 4.6");
});

test("a name is trimmed, kept to printable characters and cut at 200", async () => {
  const messy = await ask("Messy card");
  await answerAs("  opus-irm-15-1\u0007 ", messy);
  assert.equal((await boxOf(messy)).agent, "opus-irm-15-1");
  const long = await ask("Long card");
  await answerAs("x".repeat(230), long);
  assert.equal((await boxOf(long)).agent, "x".repeat(200));
  // the whole of a 200-character name fits, and the lane's own tag says the same
  const hundred = await ask("Hundred card");
  await answerAs("y".repeat(200), hundred);
  assert.equal((await boxOf(hundred)).agent, "y".repeat(200));
  assert.equal((await state()).agents.facilitator.name, "y".repeat(200));
  // a worker's worker, in the form now, fits whole
  const deep = "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-xhigh-irm-19-3/claude-haiku-5-5-xhigh-irm-19-12";
  const deepId = await ask("Deep card");
  await answerAs(deep, deepId);
  assert.equal((await boxOf(deepId)).agent, deep);
});

test("a worker's name with a slash goes through /link and /props whole", async () => {
  // the form a name has now, the form before it, and the two mixed in one path
  for (const worker of ["opus-irm-15-1/sonnet-irm-15-1/haiku-irm-15-2", "opus-irm15/sonnet-irm15.1/haiku-irm15.2",
    "opus-irm18.2/sonnet-irm-19-3"]) {
    const one = await create("Link one");
    const two = await create("Link two");
    assert.equal((await post(`/link?from=${one}&to=${two}&agent=${encodeURIComponent(worker)}`)).status, 200);
    const links = await (await fetch(`${origin}/links?box=${one}`)).json();
    assert.equal(links.links[0].agent, worker);
    assert.equal((await post(`/props?box=${one}&status=building&agent=${encodeURIComponent(worker)}`)).status, 200);
    const props = await (await fetch(`${origin}/props?box=${one}`)).json();
    assert.equal(props.status.agent, worker);
    assert.equal((await post(`/unlink?from=${one}&to=${two}&agent=${encodeURIComponent(worker)}`)).status, 200);
  }
});

test("the reply's transcript row names the agent beside the word the usage counts read", async () => {
  const id = await ask("Row card");
  await answerAs("astra-irm-15-1", id, "an invented answer for the row");
  const rows = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).split("\n").filter(Boolean)
    .map(line => JSON.parse(line)).filter(row => row.kind === "agent" && row.box === id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].agent, "astra-irm-15-1");
  assert.equal(rows[0].agent_kind, "codex");
  // a name from before the number form says its model the same way
  const before = await ask("Before row card");
  await answerAs("astra-irm15.2", before);
  const beforeRow = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).split("\n").filter(Boolean)
    .map(line => JSON.parse(line)).find(row => row.kind === "agent" && row.box === before);
  assert.deepEqual([beforeRow.agent, beforeRow.agent_kind], ["astra-irm15.2", "codex"]);
  // an older operator's class is carried the same way, and the word comes from it
  const old = await ask("Old row card");
  await answerAs("opus", old);
  const oldRow = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).split("\n").filter(Boolean)
    .map(line => JSON.parse(line)).find(row => row.kind === "agent" && row.box === old);
  assert.deepEqual([oldRow.agent, oldRow.agent_kind], ["opus", "claude"]);
});

// the name the person sees (agent_names.shown_name) comes beside the real one in every reading the
// pages take, and the real one is what is stored
test("a card's reading carries the name the person sees beside the agent's real name, in both snapshots", async () => {
  const real = "claude-opus-5-5-xhigh-irm-19-1";
  const id = await ask("Shown card");
  await answerAs(real, id);
  const desk = await boxOf(id), phone = (await mstate()).boxes!.find(b => b.id === id)!;
  assert.deepEqual([desk.agent, desk.agentShown], [real, "opus-19-1"]);
  assert.deepEqual([phone.agent, phone.agentShown], [real, "opus-19-1"]);
  // the board stored the real name: the transcript row carries it
  const rows = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).split("\n").filter(Boolean)
    .map(line => JSON.parse(line)).filter(row => row.kind === "agent" && row.box === id);
  assert.equal(rows[0].agent, real);
  assert.equal(rows[0].agent_kind, "claude");
});

test("a card nobody has answered shows no name, an older form is shown short and what is no code name as it is stored", async () => {
  const none = await create("Shown nobody");
  assert.deepEqual([(await boxOf(none)).agent, (await boxOf(none)).agentShown], ["", ""]);
  for (const [name, shown] of [["opus-irm-19-1", "opus-19-1"], ["opus-irm-19-3", "opus-19-3"], ["opus-irm18.2", "opus-18-2"],
    ["opus-irm18.2/sonnet-irm19.7", "opus-18-2/sonnet-19-7"], ["opus-irm-19-3/sonnet-irm-19-4", "opus-19-3/sonnet-19-4"],
    ["opus", "opus"], ["Claude Sonnet 4.6", "Claude Sonnet 4.6"]]) {
    const id = await ask("Shown as stored " + name);
    await answerAs(name, id);
    assert.deepEqual([(await boxOf(id)).agent, (await boxOf(id)).agentShown], [name, shown]);
  }
});

test("a worker's path is shown part by part, and the lane's tag, links and props carry both names", async () => {
  const real = "claude-opus-5-5-xhigh-irm-19-1/claude-sonnet-5-5-high-irm-19-3";
  const id = await ask("Shown worker card");
  await answerAs(real, id);
  assert.deepEqual([(await boxOf(id)).agent, (await boxOf(id)).agentShown], [real, "opus-19-1/sonnet-19-3"]);
  // the lane's own tag: the name the listener last stated
  const lane = (await state()).agents.facilitator;
  assert.deepEqual([lane.name, lane.nameShown], [real, "opus-19-1/sonnet-19-3"]);
  assert.deepEqual([(await mstate()).live.agents.facilitator.name, (await mstate()).live.agents.facilitator.nameShown],
    [real, "opus-19-1/sonnet-19-3"]);
  const one = await create("Shown link one");
  const two = await create("Shown link two");
  assert.equal((await post(`/link?from=${one}&to=${two}&agent=${encodeURIComponent(real)}`)).status, 200);
  const links = await (await fetch(`${origin}/links?box=${one}`)).json();
  assert.deepEqual([links.links[0].agent, links.links[0].agentShown], [real, "opus-19-1/sonnet-19-3"]);
  assert.equal((await post(`/props?box=${one}&status=building&agent=${encodeURIComponent(real)}`)).status, 200);
  const props = await (await fetch(`${origin}/props?box=${one}`)).json();
  assert.deepEqual([props.status.agent, props.status.agentShown], [real, "opus-19-1/sonnet-19-3"]);
  const every = await (await fetch(`${origin}/links/all`)).json();
  const link = every.links.find((l: { from: string }) => l.from === one);
  assert.deepEqual([link.agent, link.agentShown], [real, "opus-19-1/sonnet-19-3"]);
});

test("a message an agent sent carries the agent's name and the name the person sees, in a card's reading and its thread", async () => {
  const real = "gpt-6-astra-high-irm-19-1";
  const id = await create("Shown message card");
  assert.equal((await post(`/send?box=${id}&by=agent&agent=${encodeURIComponent(real)}`, "a message from an agent")).status, 200);
  const sent = (await boxOf(id)).pendingBy;
  assert.deepEqual(sent, ["agent"]);
  const thread = await (await fetch(`${origin}/thread?box=${id}`)).json();
  const message = thread.messages.find((m: ThreadMessage) => m.kind === "user");
  assert.deepEqual([message.by, message.agent, message.agentShown], ["agent", real, "astra-19-1"]);
  // the card is answered, so the next case finds the lane's queue as it was
  await answerAs("claude-code", id);
});

test("work going on changes nothing until the reply, which credits the claim's agent", async () => {
  const id = await ask("Plain card");
  const wait = await (await fetch(`${origin}/wait?project=facilitator&timeout=3&agent=claude-code`)).json();
  assert.equal(wait.box, id);
  assert.equal((await post("/ack?project=facilitator&token=" + encodeURIComponent(wait.ack))).status, 200);
  assert.equal((await post("/working?box=" + id + "&v=1")).status, 200);
  // progress updates were removed: a stale one is refused and credits nobody
  assert.equal((await post("/progress?box=" + id, "working on it")).status, 400);
  assert.equal((await boxOf(id)).agent, "", "work going on is not a reply");
  // another agent arrives on the lane before the reply lands: the claim's agent is credited
  await fetch(`${origin}/wait?project=facilitator&timeout=1&agent=astra`);
  assert.equal((await post("/reply?box=" + id, "done now")).status, 200);
  assert.equal((await boxOf(id)).agent, "claude-code");
  assert.equal((await post("/working?box=" + id + "&v=0")).status, 200);
});

test("the agent a card names survives a restart", async () => {
  const id = await ask("Kept card");
  await answerAs("astra-irm-15-1", id);
  assert.equal((await boxOf(id)).agent, "astra-irm-15-1");
  await stopServer();
  await startServer();
  assert.equal((await boxOf(id)).agent, "astra-irm-15-1");
  assert.equal((await mstate()).boxes!.find(b => b.id === id)!.agent, "astra-irm-15-1");
});

test("the name the person sees is made for a string alone: a stored name that is no string shows as nothing", async () => {
  // a hand-edited file may hold a number, a list or a map where a name goes: the board's own function must not raise
  const code = [
    "import importlib.util, json, os, sys, tempfile",
    "os.environ['FACILITATOR_LOG_DIR'] = tempfile.mkdtemp(prefix='agent-shown-logs-')",
    "sys.path.insert(0, sys.argv[1])",
    "spec = importlib.util.spec_from_file_location('facilitator_server_agent_shown', sys.argv[1] + '/server.py')",
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    "names = [5, None, ['a'], {'a': 1}, True, '', 'claude-opus-5-5-xhigh-irm-19-1', 'opus-irm-19-1', 'opus']",
    "print(json.dumps([m._agent_shown(n) for n in names]))",
  ].join("\n");
  const { stdout } = await execFileAsync(PYTHON, ["-c", code, ROOT]);
  assert.deepEqual(JSON.parse(stdout), ["", "", "", "", "", "", "opus-19-1", "opus-19-1", "opus"]);
});

test("class names: opus, sonnet, astra, haiku and codex are found in the name; the rest stay", async () => {
  const code = [
    "import json, sys; sys.path.insert(0, sys.argv[1]); import agent_names as a",
    "print(json.dumps([a.agent_class(n) for n in json.loads(sys.argv[2])]))",
  ].join("\n");
  const names = ["opus", "Claude-Opus", "claude-opus-4-7", "sonnet", "Claude Sonnet 4.6", "astra", "Astra-2", "haiku",
    "claude-haiku", "codex", "gpt-5", "GPT", "claude", "claude-code", "fable", "", null];
  const { stdout } = await execFileAsync(PYTHON, ["-c", code, ROOT, JSON.stringify(names)]);
  assert.deepEqual(JSON.parse(stdout), ["opus", "opus", "opus", "sonnet", "sonnet", "astra", "astra", "haiku",
    "haiku", "codex", "codex", "codex", "claude", "claude-code", "fable", "", ""]);
});
