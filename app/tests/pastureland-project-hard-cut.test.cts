// A project lane stays isolated when facilitator is the only built-in lane.
// The lane joins from run.config.json and a saved card, a lane no data names
// is refused everywhere, and the file navigator mounts only the configured
// lanes and fences one lane out of another's folders. Invented lane names only.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { mkdir, mkdtemp, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { appFolder, dataOf, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const PROJECT = "orchard";    // a project lane, given by run.config.json and a saved card
const STRANGER = "almanac";   // a lane no config, card or seed names

let child: import("node:child_process").ChildProcessByStdio<null, import("node:stream").Readable, import("node:stream").Readable>;
let fixtureDir: string;
let serverDir: string;
let markdownFile: string;
let origin: string;

async function api(route: string, options: RequestInit = {}): Promise<{ status: number; body: PasturelandProjectAnswer }> {
  const response = await fetch(origin + route, options);
  return { status: response.status, body: await response.json() };
}

before(async () => {
  fixtureDir = await mkdtemp(path.join(tmpdir(), "facilitator-lane-hard-cut-"));
  serverDir = path.join(fixtureDir, "facilitator");
  const projectDir = path.join(fixtureDir, PROJECT);
  const internalDir = path.join(projectDir, PROJECT + "-internal");
  const wikiDir = path.join(projectDir, PROJECT + "-wiki");
  await mkdir(serverDir);
  await mkdir(internalDir, { recursive: true });
  await mkdir(wikiDir, { recursive: true });
  markdownFile = path.join(internalDir, "fixture.md");
  await writeFile(markdownFile, "# Notes\n");

  const port = await freePortPair();
  const serverSource = await readFile(path.join(ROOT, "server.py"), "utf8");
  const ported = serverSource.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])");
  assert.notEqual(ported, serverSource, "test server port was not patched");
  // these cases are about lanes, not the typing hold (typing-hold.test.cjs),
  // so a message sent here is free to go out at once
  const patched = ported.replace("TYPING_HOLD = 3.5", "TYPING_HOLD = 0.0");
  assert.notEqual(patched, ported, "test server typing hold was not patched");
  await writeFile(path.join(serverDir, "server.py"), patched);
  require('./fixture-auth.cts').copyBridgeFiles(require('node:path').dirname(path.join(serverDir, "server.py")));
  await writeFile(path.join(dataOf(serverDir), "run.config.json"), JSON.stringify({
    lanes: [
      { project: "facilitator", dir: serverDir },
      { project: PROJECT, dir: projectDir },
    ],
    navigator_lanes: [PROJECT],
  }));
  await writeFile(path.join(dataOf(serverDir), "seed.json"), JSON.stringify({
    title: "lane hard cut",
    items: [
      { id: "0", bucket: "meta", project: "facilitator", title: "Tool standing" },
      { id: "p1", bucket: "now", title: "Projectless card" },
      { id: "c1", bucket: "now", project: PROJECT, title: "Project card" },
    ],
  }));

  origin = `http://127.0.0.1:${port}`;
  child = spawn("python3", [path.join(serverDir, "server.py")], {
    cwd: serverDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: serverDir },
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
      const response = await fetch(origin + "/state");
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`fixture server did not start:\n${output}`);
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await once(child, "exit");
  }
  if (fixtureDir) await rm(fixtureDir, { recursive: true, force: true });
});

test("a configured lane is accepted and an unnamed lane is refused", async () => {
  let result = await api("/state");
  assert.equal(result.status, 200);
  assert.equal(result.body.boxes!.find(box => box.id === "p1")!.project, "facilitator",
    "an projectless seed item did not default to the tool lane");
  assert.equal(result.body.boxes!.find(box => box.id === "c1")!.project, PROJECT);

  for (const field of ["busy", "pwds", "agents", "workspaces", "listening", "listenerGap"]) {
    assert.ok(Object.hasOwn(result.body[field], PROJECT), `${field} lacks the configured lane`);
    assert.ok(Object.hasOwn(result.body[field], "facilitator"), `${field} lacks facilitator`);
    assert.ok(!Object.hasOwn(result.body[field], STRANGER), `${field} exposed an unnamed lane`);
  }

  const rejected: [string, RequestInit][] = [
    ["/worktrees?project=" + STRANGER, {}],
    ["/unread?project=" + STRANGER, {}],
    ["/wait?project=" + STRANGER + "&timeout=0", {}],
    ["/fresh?project=" + STRANGER, {}],
    ["/ack?project=" + STRANGER + "&token=stale", { method: "POST" }],
    ["/create?project=" + STRANGER, { method: "POST", body: "No lane" }],
    ["/ws/goal?project=" + STRANGER + "&ws=w1", { method: "POST", body: "No goal" }],
    ["/ws/task?project=" + STRANGER + "&ws=w1", { method: "POST", body: "No task" }],
    ["/ws/current?project=" + STRANGER + "&ws=w1&id=t1", { method: "POST" }],
  ];
  for (const [route, options] of rejected) {
    result = await api(route, options);
    assert.equal(result.status, 400, `${route} accepted an unnamed lane`);
    assert.deepEqual(result.body, { error: "unknown project" });
  }
  result = await api("/laneimg/" + STRANGER + "/panel.png");
  assert.equal(result.status, 404);

  // the configured lane routes its own card end to end
  result = await api("/create?project=" + PROJECT, { method: "POST", body: "Made by the lane" });
  assert.equal(result.status, 200, "the configured lane could not create a card");

  result = await api("/send?box=c1", { method: "POST", body: "Explicit route" });
  assert.equal(result.status, 200);
  let delivery = await api("/wait?project=" + PROJECT + "&timeout=1&agent=test");
  assert.equal(delivery.status, 200);
  assert.equal(delivery.body.box, "c1", "the lane's queued card did not claim on its own lane");
  result = await api("/ack?project=" + PROJECT + "&token=" + delivery.body.ack, { method: "POST" });
  assert.equal(result.status, 200);
  result = await api("/reply?box=c1", { method: "POST", body: "Answered" });
  assert.equal(result.status, 200);

  // an projectless call is the tool lane's, never a project's
  result = await api("/send?box=p1", { method: "POST", body: "Default route" });
  assert.equal(result.status, 200);
  delivery = await api("/wait?timeout=1&agent=test");
  assert.equal(delivery.status, 200);
  assert.equal(delivery.body.box, "p1", "projectless /wait did not default to facilitator");
  result = await api("/unread");
  assert.deepEqual(result.body, { queued: 0, claimed: 1 }, "projectless /unread did not default to facilitator");
  result = await api("/fresh");
  assert.equal(result.body.box, "p1", "projectless /fresh did not default to facilitator");
  result = await api("/ack?token=" + delivery.body.ack, { method: "POST" });
  assert.equal(result.status, 200);
  result = await api("/reply?box=p1", { method: "POST", body: "Default route worked" });
  assert.equal(result.status, 200);
});

test("navigator routes mount the configured lane and fence others out", async () => {
  let result = await api("/navfiles?lane=" + PROJECT);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.roots!.map(root => [root.kind, root.root]), [
    ["internal", PROJECT + "-internal"],
    ["wiki", PROJECT + "-wiki"],
  ]);
  assert.deepEqual(result.body.roots!.map(root => root.exists), [true, true]);
  // the listing is of one folder, the lane's internal one by default
  assert.equal(result.body.kind, "internal");
  assert.equal(result.body.exists, true);
  assert.deepEqual(result.body.entries!.map(entry => [entry.name, entry.type]), [["fixture.md", "file"]]);

  // facilitator is a known lane but is not a navigator lane, so it has no folders
  const bare: (body: PasturelandProjectAnswer) => unknown[] = body => [body.roots, body.entries, body.exists];
  result = await api("/navfiles?lane=facilitator");
  assert.deepEqual(bare(result.body), [[], [], false], "a lane off the navigator list still has folders");
  const unknown = await api("/navfiles?lane=" + STRANGER);
  assert.deepEqual(bare(unknown.body), [[], [], false]);

  result = await api("/navfile?lane=" + PROJECT + "&root=" + PROJECT + "-internal&rel=fixture.md");
  assert.equal(result.status, 200);
  assert.equal(result.body.text, "# Notes\n");
  const stamp = result.body.mtime;

  // no other lane can reach this lane's folders
  result = await api("/navfile?lane=facilitator&root=" + PROJECT + "-internal&rel=fixture.md");
  assert.equal(result.status, 400);
  assert.deepEqual(result.body, { error: "outside the navigator folders" });

  result = await api(
    "/navsave?lane=" + PROJECT + "&root=" + PROJECT + "-internal&rel=fixture.md&mtime=" + stamp,
    { method: "POST", body: "# Updated\n", headers: { Origin: origin } });
  assert.equal(result.status, 200);
  // a save is the board's own page's alone: one that does not name its own origin is refused
  result = await api("/navsave?lane=" + PROJECT + "&root=" + PROJECT + "-internal&rel=fixture.md",
    { method: "POST", body: "# No origin\n" });
  assert.equal(result.status, 403);
  assert.deepEqual(result.body, { error: "origin refused" });
  result = await api("/navsave?lane=facilitator&root=" + PROJECT + "-internal&rel=fixture.md",
    { method: "POST", body: "# Reached across\n", headers: { Origin: origin } });
  assert.equal(result.status, 400);
  assert.equal(await readFile(markdownFile, "utf8"), "# Updated\n",
    "a fenced-out save changed the file");
});

test("shipped source and examples carry no built-in project lane", async () => {
  const server = await readFile(path.join(ROOT, "server.py"), "utf8");
  assert.match(server, /BUILTIN_LANES = \("facilitator",\)/);
  assert.match(server, /NAV_LANES = _navigator_lanes\(\)/);
  assert.doesNotMatch(server, /RETIRED_LANES/);
  assert.doesNotMatch(server, /OwnerMigrationRequired/);
  assert.doesNotMatch(server, /pastureland|qchat/);

  const runConfig = JSON.parse(await readFile(path.join(ROOT, "run.config.example.json"), "utf8"));
  assert.deepEqual(runConfig.lanes, [], "the example config names a lane");
  assert.deepEqual(runConfig.navigator_lanes, [], "the example config names a navigator lane");

  const seed: FixtureBoardSeed = JSON.parse(await readFile(path.join(ROOT, "seed.example.json"), "utf8"));
  assert.deepEqual<FixtureBoardSeedItem[]>(seed.items, [], "the example seed holds a card");
  assert.ok(seed.items.every(item => item.project !== "pastureland"));

  for (const page of ["index.html", "page.html", "m.html"]) {
    const html = await readFile(path.join(ROOT, page), "utf8");
    assert.doesNotMatch(html, /pastureland/, `${page} still names a project lane`);
  }
});
