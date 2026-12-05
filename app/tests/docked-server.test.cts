// Real HTTP and durable state, on a copied server and adjacent free loopback ports.
// FACILITATOR_TEST_SERVER_SOURCE permits checking these assertions against an
// isolated baseline without changing the shared checkout or the live board.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { spawn }: typeof import("node:child_process") = require("node:child_process");
const { once }: typeof import("node:events") = require("node:events");
const { mkdtemp, readFile, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { copyBridgeFiles, freePortPair }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const ROOT = path.resolve(__dirname, "..");
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));
let child: ServerCopyChild, fixtureDir: string, origin: string, output = "";

async function api<T = any>(route: string, body?: string): Promise<ServerCopyAnswer<T>> {
  const response = await fetch(origin + route, body === undefined ? {} : { method: "POST", body });
  const raw = await response.text();
  let answer;
  try { answer = JSON.parse(raw); } catch { answer = raw; }
  return { status: response.status, body: answer };
}
async function post(route: string, body = "") {
  const answer = await api(route, body);
  assert.equal(answer.status, 200, `${route}: ${JSON.stringify(answer.body)}`);
  return answer.body;
}
const make: (title: string) => Promise<string> = async title => (await post("/create?project=facilitator", title)).id;
const desk: (id: string) => Promise<BoardBox> = async id => (await api<BoardState>("/state")).body.boxes.find(b => b.id === id)!;
const phone: (id: string) => Promise<PhoneBox> = async id => (await api<PhoneState>("/m/state?since=")).body.boxes!.find(b => b.id === id)!;
const saved: (id: string) => Promise<any> = async id => JSON.parse(await readFile(path.join(dataOf(fixtureDir), "state.json"), "utf8")).boxes.find((b: any) => b.id === id);
const flags: (card: BoardBox | PhoneBox) => boolean[] = card => [card.docked, card.parked, card.done];
const stamps: (card: BoardBox | PhoneBox) => number[] = card => [card.dockedTs, card.parkedTs, card.doneTs];

before(async () => {
  fixtureDir = appFolder("facilitator-docked-server-");
  const port = await freePortPair();
  origin = `http://127.0.0.1:${port}`;
  const source = await readFile(process.env.FACILITATOR_TEST_SERVER_SOURCE || path.join(ROOT, "server.py"), "utf8");
  const patched = source.replace("PORT = 8877", "PORT = int(os.environ['FACILITATOR_TEST_PORT'])")
    .replace("def _tailscale_command() -> str | None:", "def _tailscale_command() -> str | None:\n    return None  # isolated fixture");
  assert.notEqual(patched, source);
  assert.match(patched, /return None  # isolated fixture/);
  await writeFile(path.join(fixtureDir, "server.py"), patched);
  copyBridgeFiles(fixtureDir);
  await writeFile(path.join(dataOf(fixtureDir), "seed.json"), JSON.stringify({
    title: "Docked fixture", items: [{ id: "seed", bucket: "now", title: "Seed card", project: "facilitator" }],
  }));
  child = spawn(process.env.FACILITATOR_TEST_PYTHON || "python3", [path.join(fixtureDir, "server.py")], {
    cwd: fixtureDir,
    env: { ...process.env, FACILITATOR_TEST_PORT: String(port), FACILITATOR_LOG_DIR: path.join(fixtureDir, "logs") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`fixture exited:\n${output}`);
    try { if ((await fetch(origin + "/state")).ok) return; } catch {}
    await pause(25);
  }
  throw new Error(`fixture did not start:\n${output}`);
});
after(async () => {
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

test("seeded and newly created cards start in Doing with Docked false and no time", async () => {
  const result = await post("/create?project=facilitator", "Created card");
  assert.equal(result.card.docked, false, "create's immediate card includes docked");
  assert.equal(result.card.dockedTs, 0);
  for (const id of ["seed", result.id]) {
    for (const read of [desk, phone]) {
      assert.deepEqual(flags(await read(id)), [false, false, false]);
      assert.deepEqual(stamps(await read(id)), [0, 0, 0]);
    }
    assert.equal((await saved(id)).docked, false);
    assert.ok(!("docked_ts" in await saved(id)));
  }
});

test("dock and undock retain, remove and replace their time and write transcript rows", async () => {
  const id = await make("Dock times");
  const first = await post(`/dock?box=${id}&v=1`);
  assert.deepEqual(flags(first), [true, false, false]);
  assert.ok(first.dockedTs > 0);
  assert.equal(first.dockedTs, (await saved(id)).docked_ts);
  assert.equal((await post(`/dock?box=${id}&v=1`)).dockedTs, first.dockedTs, "repeated dock keeps its place");
  const off = await post(`/dock?box=${id}&v=0`);
  assert.deepEqual(flags(off), [false, false, false]);
  assert.deepEqual(stamps(off), [0, 0, 0]);
  assert.ok(!("docked_ts" in await saved(id)));
  await pause(15);
  const again = await post(`/dock?box=${id}`);
  assert.ok(again.dockedTs > first.dockedTs);
  const rows = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).trim().split("\n").map(JSON.parse as (text: string) => any);
  assert.deepEqual(rows.filter(r => r.box === id && ["dock", "undock"].includes(r.kind)).map(r => r.kind),
    ["dock", "dock", "undock", "dock"]);
});

test("Docked keeps reply colors, a page that ignores docked sees Doing, and a working card stays in Doing", async () => {
  const id = await make("Normal colors");
  await post(`/working?box=${id}&v=1`);
  // a green card stays in Doing: the dock is refused with the card as the board holds it
  const kept = await api(`/dock?box=${id}&v=1`, "");
  assert.equal(kept.status, 409);
  assert.deepEqual([kept.body.green, kept.body.docked], [true, false]);
  for (const read of [desk, phone]) {
    const card = await read(id);
    assert.equal(card.docked, false);
    assert.equal(card.state, "working", "working green is retained");
  }
  await post(`/working?box=${id}&v=0`);
  await post(`/dock?box=${id}&v=1`);
  for (const read of [desk, phone]) {
    const card = await read(id);
    assert.equal(card.docked, true);
    const { docked, dockedTs, ...legacyCard } = card;
    assert.deepEqual([legacyCard.done, legacyCard.parked], [false, false], "old pages put the card in Doing");
  }
  await post(`/reply?box=${id}`, "An answer is waiting.");
  for (const read of [desk, phone]) {
    assert.equal((await read(id)).docked, true, "agent reply does not undock");
    assert.equal((await read(id)).state, "yours", "reply color is retained");
  }
});

test("docking, Deferred, Done, close and person messages clear the other section and its time", async () => {
  const id = await make("Section moves");
  await post(`/park?box=${id}&v=1`);
  const dock = await post(`/dock?box=${id}&v=1`);
  assert.deepEqual(flags(dock), [true, false, false]);
  assert.equal(dock.parkedTs, 0);
  const park = await post(`/park?box=${id}&v=1`);
  assert.deepEqual(flags(park), [false, true, false]);
  assert.equal(park.dockedTs, 0);
  assert.ok(!("docked_ts" in await saved(id)));
  await post(`/dock?box=${id}&v=1`);
  await post(`/done?box=${id}&v=1`);
  assert.deepEqual(flags(await desk(id)), [false, false, true]);
  assert.equal((await desk(id)).dockedTs, 0);
  assert.ok(!("docked_ts" in await saved(id)));
  const fromDone = await post(`/dock?box=${id}&v=1`);
  assert.deepEqual(flags(fromDone), [true, false, false]);
  assert.equal(fromDone.doneTs, 0);
  await post(`/send?box=${id}`, "Resume this card.");
  assert.deepEqual(flags(await desk(id)), [false, false, false]);
  assert.deepEqual(stamps(await desk(id)), [0, 0, 0]);
  assert.equal((await desk(id)).state, "queued");
  assert.ok(!("docked_ts" in await saved(id)));
  await post(`/dock?box=${id}&v=1`);
  assert.equal((await post(`/close?box=${id}`)).action, "done");
  assert.deepEqual(flags(await desk(id)), [false, false, true]);
  assert.equal((await desk(id)).dockedTs, 0);
});

test("a send that says stay leaves a card in Docked or Deferred where it is; any other send brings it back", async () => {
  // a message held on the page for the last spoken words lands after the reader put the card away
  for (const [route, index] of [["dock", 0], ["park", 1]] as const) {
    const id = await make(`Stay ${route}`);
    await post(`/${route}?box=${id}&v=1`);
    const before = await desk(id);
    assert.equal(flags(before)[index], true);
    await post(`/send?box=${id}&via=dictation&stay=1`, "Thanks for all of it.");
    for (const read of [desk, phone]) {
      const card = await read(id);
      assert.deepEqual(flags(card), flags(before), `${route}: the message leaves the card where the reader put it`);
      assert.deepEqual(stamps(card), stamps(before), `${route}: and its time`);
    }
    const stored = await saved(id);
    assert.deepEqual(stored.pending.map((m: any) => [m.text, m.via]), [["Thanks for all of it.", "dictation"]], `${route}: the message is on the card, once`);
    assert.equal(stored.state, "queued", `${route}: waiting on its agent as any message leaves it`);
    // the next send, with no stay, is the ordinary one
    await post(`/send?box=${id}`, "One more thing.");
    assert.deepEqual(flags(await desk(id)), [false, false, false], `${route}: a send without stay brings it back to Doing`);
    assert.equal((await saved(id)).pending.length, 2);
    // and only the literal 1 says stay
    for (const stay of ["0", "", "yes", "true", "11"]) {
      await post(`/${route}?box=${id}&v=1`);
      await post(`/send?box=${id}&stay=${stay}`, `Sent with stay=${stay}.`);
      assert.deepEqual(flags(await desk(id)), [false, false, false], `${route}: stay=${stay} is no stay`);
    }
  }
  // Done is the page's to reopen, so the board leaves a done card as it is whatever the send says
  for (const query of ["", "&stay=1"]) {
    const id = await make(`Stay done${query}`);
    await post(`/done?box=${id}&v=1`);
    await post(`/send?box=${id}${query}`, "Back to a done card.");
    assert.deepEqual(flags(await desk(id)), [false, false, true], `done${query}: the board does not reopen it`);
    assert.equal((await saved(id)).pending.length, 1);
  }
  // a card in Doing is sent to as ever
  const doing = await make("Stay doing");
  await post(`/send?box=${doing}&stay=1`, "A message to a card in Doing.");
  assert.deepEqual(flags(await desk(doing)), [false, false, false]);
  assert.equal((await desk(doing)).state, "queued");
});

// the board's own page: a same-origin browser request, which is not an agent's
async function pageApi(route: string): Promise<ServerCopyAnswer<any>> {
  const response = await fetch(origin + route, { method: "POST", body: "", headers: {
    "origin": origin, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
    "user-agent": "Mozilla/5.0 (Macintosh) Chrome/141" } });
  return { status: response.status, body: await response.json() };
}

test("the person's move of a working card is made at once and the card stays green there, from a page", async () => {
  const id = await make("Pressed move");
  await post(`/working?box=${id}&v=1`);
  const pressed = await pageApi(`/dock?box=${id}&v=1`);
  assert.equal(pressed.status, 200, JSON.stringify(pressed.body));
  assert.deepEqual([pressed.body.ok, "pending" in pressed.body, pressed.body.docked], [true, false, true]);
  for (const read of [desk, phone]) {
    const card = await read(id);
    assert.deepEqual(flags(card), [true, false, false], "the card is in Docked at once");
    assert.equal(card.bg, true, "and green there");
  }
  assert.ok(!("move_after" in await saved(id)), "nothing is held");
  // the agent's own move under the flag is still refused, and a newer press of the person's replaces the first
  assert.equal((await api(`/park?box=${id}&v=1`, "")).status, 409);
  assert.equal((await pageApi(`/park?box=${id}&v=1`)).body.ok, true);
  for (const read of [desk, phone]) assert.deepEqual(flags(await read(id)), [false, true, false]);
  // the flag dropping leaves the card where the person put it, and a press on Doing brings it back
  await post(`/working?box=${id}&v=0`);
  for (const read of [desk, phone]) assert.deepEqual(flags(await read(id)), [false, true, false]);
  assert.equal((await pageApi(`/park?box=${id}&v=0`)).body.ok, true);
  for (const read of [desk, phone]) assert.deepEqual(flags(await read(id)), [false, false, false]);
  const rows = (await readFile(path.join(dataOf(fixtureDir), "transcript.jsonl"), "utf8")).trim().split("\n").map(JSON.parse as (text: string) => any);
  assert.deepEqual(rows.filter(r => r.box === id && ["dock", "park", "unpark"].includes(r.kind)).map(r => r.kind), ["dock", "park", "unpark"]);
});

test("phone lean readings include docking and the person message's return to Doing", async () => {
  const id = await make("Lean docking");
  const held = (await api<PhoneState>("/m/state?since=")).body;
  await post(`/dock?box=${id}&v=1`);
  const lean = (await api<PhoneState>(`/m/state?since=${held.rev}&delta=${held.epoch}`)).body;
  assert.equal(lean.delta, held.rev);
  const card = lean.boxes!.find(b => b.id === id)!;
  assert.deepEqual(flags(card), [true, false, false]);
  assert.ok(card.dockedTs > 0);
  assert.equal(card.dockedTs, (await desk(id)).dockedTs);
  await post(`/send?box=${id}`, "Back to Doing.");
  const next = (await api<PhoneState>(`/m/state?since=${lean.rev}&delta=${lean.epoch}`)).body;
  assert.equal(next.delta, lean.rev);
  const moved = next.boxes!.find(b => b.id === id)!;
  assert.deepEqual(flags(moved), [false, false, false]);
  assert.equal(moved.dockedTs, 0);
});

test("the dock guard rejects stale messages, malformed orders and missing cards", async () => {
  const id = await make("Dock guard");
  await post(`/send?box=${id}`, "A newer person message.");
  const refused = await post(`/dock?box=${id}&v=1&after=1&sid=page&seq=2`);
  assert.equal(refused.stale, "message");
  assert.deepEqual(flags(refused), [false, false, false]);
  assert.deepEqual(stamps(refused), [0, 0, 0]);
  assert.equal((await post(`/dock?box=${id}&v=1&sid=page&seq=1`)).stale, "superseded");
  assert.equal((await post(`/dock?box=${id}&v=1`)).ok, true, "old pages may omit the basis and order");
  assert.equal((await post(`/dock?box=${id}&v=0&after=1`)).ok, true, "a message never blocks undock");
  assert.equal((await post(`/dock?box=${id}&v=1&after=invalid`)).ok, true);
  for (const query of ["sid=page", "seq=1", "sid=page&seq=-1", "sid=page&seq=1.5", "sid=bad%20name&seq=1"]) {
    const result = await api(`/dock?box=${id}&${query}`, "");
    assert.equal(result.status, 400);
    assert.equal(result.body.error, "bad dock order");
  }
  assert.equal((await api("/dock?box=missing", "")).status, 400);
});

test("one page's newer section command wins across Docked, Deferred, Done and close", async () => {
  for (const last of ["dock", "park", "done", "close"]) {
    const id = await make(`Order ${last}`);
    await post(`/send?box=${id}`, "A conversation worth keeping.");
    await post(`/${last}?box=${id}&v=1&sid=pageA&seq=4`);
    const desired = flags(await desk(id));
    for (const older of ["dock", "park", "done", "close"]) {
      const refused = await post(`/${older}?box=${id}&v=1&sid=pageA&seq=3`);
      assert.equal(refused.stale, "superseded", `${older} must not undo ${last}`);
      assert.deepEqual(flags(refused), desired);
      assert.deepEqual(flags(await desk(id)), desired);
    }
    const other = await post(`/dock?box=${id}&v=0&sid=pageB&seq=1`);
    assert.equal(other.ok, true, "another page keeps its own order");
    assert.equal((await post(`/dock?box=${id}&v=1&sid=pageA&seq=2`)).stale, "superseded",
      "another page must not erase this page's newest command");
  }
});
