// The board's settings store: the desktop pages' layouts, hides, colours and
// the rest, kept in settings.json beside state.json instead of one browser's
// storage. The routes refuse what is not a setting, merge writes key by key,
// take a browser's one-time copy only while the store is empty, survive a
// restart, and never move the board's own revision, so a box dragged on the
// desktop sends no phone a new board. One sandbox board on its own free pair.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const http: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const { once }: typeof import("node:events") = require("node:events");
const box: import("./board-sandbox.cts").Api = require("./board-sandbox.cts");

let place: BoardSandbox, port: number, run: BoardSandboxRun;
const url: (route: string) => string = route => `http://127.0.0.1:${port}${route}`;
// Each call goes out on node:http, and its whole answer is read before it is
// handed back. Node's own fetch can throw an error no test can catch when an
// answer over 64 KiB is still arriving as the board closes the connection,
// which the board does after every answer (undici issue 5360).
function request(where: string, { method = "GET", headers = {}, body }: SettingsStoreRequestInit = {}): Promise<SettingsStoreAnswer> {
  return new Promise((resolve, reject) => {
    const req = http.request(where, { method, headers }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: res.statusCode, text: async () => text, json: async () => JSON.parse(text) });
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}
// the board is locked as a real one is, so each call carries its agent key
const call = (where: string, init: SettingsStoreRequestInit = {}) => request(where, { ...init, headers: { ...box.keyed(place), ...init.headers } });
const read = async () => (await call(url("/settings"))).json();
const write = (body: unknown, query = "") => call(url("/settings" + query), { method: "POST", body: JSON.stringify(body) });

before(async () => {
  port = await box.freePortPair();
  place = box.sandbox("settings-store", { config: { port } });
  run = box.launch(place);
  await box.waitReady(run, port);
});

after(async () => { if (place) await box.cleanup(place); });

test("a browser's one-time copy lands only on an empty store", async () => {
  assert.deepEqual(await read(), { rev: 0, values: {} });
  const copy = { "pos.facilitator.main": '{"x":40,"y":60}', "hide.facilitator.rail": "1", bgcolor: "#f3efe6" };
  const first = await (await write(copy, "?seed=1")).json();
  assert.equal(first.seeded, true);
  assert.deepEqual(first.values, copy);
  const second = await (await write({ bgcolor: "#000000", "tocw": "300" }, "?seed=1")).json();
  assert.equal(second.seeded, false, "a second browser's copy landed on a store that already had one");
  assert.deepEqual(second.values, copy, "the refused copy changed the store");
  assert.equal(second.rev, first.rev);
});

test("unknown keys and long values are refused whole, with nothing stored", async () => {
  const before = await read();
  for (const body of [
    { "spot.access": "a sign-in is not a setting" },
    { selbox: "7" },                                  // which card is open stays per window
    { textsize: "7" },                                // the text size stays with the device
    { "pos.facilitator.main": "x".repeat(65537) },
    { "pos.facilitator.main": 12 },
    { "tocw": "260", "activeproj": "facilitator" },   // one bad key spoils the batch
    { "pos.facilitator.bad id!": "{}" },
  ]) {
    const res = await write(body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
  }
  assert.equal((await write([])).status, 400);
  assert.equal((await call(url("/settings"), { method: "POST", body: "not json" })).status, 400);
  assert.deepEqual(await read(), before, "a refused write changed the store");
  // the longest value allowed, and a lane id with letters of its own, are fine
  assert.equal((await write({ "pos.facilitator.longest": "x".repeat(65536) })).status, 200);
  assert.equal((await write({ "pos.café-2.magic1": '{"x":1,"y":2}' })).status, 200);
});

test("two windows writing different keys both keep theirs, and the last write to one key wins", async () => {
  await Promise.all([
    write({ "pos.facilitator.clockbox": '{"x":10,"y":10}' }),
    write({ "size.facilitator.clockbox": '{"w":200,"h":90}' }),
    write({ "show.facilitator.magic1": "1" }),
  ]);
  let values = (await read()).values;
  assert.equal(values["pos.facilitator.clockbox"], '{"x":10,"y":10}');
  assert.equal(values["size.facilitator.clockbox"], '{"w":200,"h":90}');
  assert.equal(values["show.facilitator.magic1"], "1");
  await write({ bgcolor: "#111111" });
  await write({ bgcolor: "#222222" });
  assert.equal((await read()).values.bgcolor, "#222222");
  // null takes a key away and leaves the rest
  await write({ "show.facilitator.magic1": null });
  values = (await read()).values;
  assert.equal("show.facilitator.magic1" in values, false);
  assert.equal(values["pos.facilitator.clockbox"], '{"x":10,"y":10}');
});

test("a settings write moves settingsRev and never the board's revision", async () => {
  const board = await (await call(url("/state"))).json();
  const phone = await (await call(url("/m/state"))).json();
  const answer = await (await write({ composeformat: "1" })).json();
  const after = await (await call(url("/state"))).json();
  assert.equal(after.rev, board.rev, "a settings write moved the board's revision");
  assert.equal(after.settingsRev, answer.rev);
  assert.ok(after.settingsRev > board.settingsRev);
  const phoneAfter = await (await call(url(`/m/state?since=${phone.rev}`))).json();
  assert.equal(phoneAfter.rev, phone.rev);
  assert.equal(phoneAfter.changed, false, "the phone was sent the board again for a settings write");
});

test("the usage counts switch is kept with the board's settings: off is 0, and on takes the key away", async () => {
  assert.equal("usagecounts" in (await read()).values, false, "a new board starts with the switch set");
  const off = await write({ usagecounts: "0" });
  assert.equal(off.status, 200);
  assert.equal((await read()).values.usagecounts, "0");
  const js = await (await call(url("/board-settings.js"))).text();
  assert.match(js, /"usagecounts": "0"/, "the Mac page is not handed the switch before it draws");
  await write({ usagecounts: null });
  assert.equal("usagecounts" in (await read()).values, false);
  await write({ usagecounts: "0" });   // left off, so the restart below keeps it
});

test("the settings outlive a restart, readable only by this account, and a file that cannot be read is put aside", async () => {
  const kept = await read();
  const file = path.join(place.data, "settings.json");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  run.child.kill("SIGTERM");
  await once(run.child, "exit");
  run = box.launch(place);
  await box.waitReady(run, port);
  assert.deepEqual(await read(), kept);

  run.child.kill("SIGTERM");
  await once(run.child, "exit");
  fs.writeFileSync(file, "{ half a file");
  run = box.launch(place);
  await box.waitReady(run, port);
  assert.deepEqual(await read(), { rev: 0, values: {} });
  const aside = fs.readdirSync(place.data).filter(name => name.startsWith("settings.json.bad-"));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(path.join(place.data, aside[0]), "utf8"), "{ half a file");
  assert.ok(box.events(place).some(event => event.kind === "settingsbad"));
});
