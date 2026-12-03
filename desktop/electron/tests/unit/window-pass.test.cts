// the app's way through the board's lock (ts/window-pass.ts), with nothing running: a
// stand-in cookie jar and a stand-in guard that answers `pass` as the real one does
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const { WindowPass, cookieName, hashOf, lockRefusal, COOKIE_LIFE_SEC }: import("../../ts/window-pass").Api =
  require("../../src/window-pass");
const { BoardGate, cleanReady }: import("../../ts/pure/board-gate").Api = require("../../src/pure/board-gate");

const O1 = "http://127.0.0.1:38167";
const O2 = "http://127.0.0.1:38169";

// a jar keyed by the cookie's name; every call is noted in order
function jar(start: Record<string, string> = {}) {
  const held = new Map<string, string>(Object.entries(start));
  const calls: string[] = [];
  const sets: Electron.CookiesSetDetails[] = [];
  const cookies = {
    get: async (filter: Electron.CookiesGetFilter) => {
      calls.push("get " + filter.name);
      const value = held.get(filter.name!);
      return value === undefined ? [] : [{ name: filter.name!, value } as Electron.Cookie];
    },
    set: async (details: Electron.CookiesSetDetails) => {
      calls.push("set " + details.name);
      sets.push(details);
      held.set(details.name!, details.value!);
    },
    remove: async (url: string, name: string) => { calls.push("remove " + name); held.delete(name); },
    flushStore: async () => { calls.push("flush"); },
  };
  return { cookies, held, calls, sets };
}

// the guard: answers each ask with a pass event for `port`, or with none, or never
function guardFor(pass: { current: InstanceType<typeof WindowPass> | null }, how: { value?: string | null; port: number; silent?: boolean }, lines: string[]) {
  return (line: string) => {
    lines.push(line);
    if (how.silent) return true;
    setImmediate(() => pass.current!.onGuardEvent({ event: "pass", port: how.port, value: how.value ?? null }));
    return true;
  };
}

test("the cookie's name follows the port and the hash is the board's", () => {
  assert.equal(cookieName(O1), "facilitator_window_38167");
  // sha256 of "abc", which the board's _key_digest gives for the same text
  assert.equal(hashOf("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("a first pass: asked for with no cookie held, set before the board loads, written to disk", async () => {
  const j = jar(), lines: string[] = [], log: LogLine[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null };
  const pass = new WindowPass({ cookies: j.cookies, log: l => log.push(l), now: () => 1_000_000_000_000,
                                ask: guardFor(holder, { value: "PASSVALUE", port: 38167 }, lines) });
  holder.current = pass;
  assert.equal(await pass.enter(O1), true);
  assert.deepEqual(lines, ["pass"]);
  assert.deepEqual(j.calls, ["get facilitator_window_38167", "set facilitator_window_38167", "flush"]);
  const set = j.sets[0];
  assert.equal(set.url, O1 + "/");
  assert.equal(set.value, "PASSVALUE");
  assert.equal(set.path, "/");
  assert.equal(set.httpOnly, true);
  assert.equal(set.sameSite, "strict");
  assert.equal(set.domain, undefined, "host only");
  assert.equal(set.expirationDate, 1_000_000_000 + COOKIE_LIFE_SEC);
  assert.deepEqual(log, [{ kind: "window", event: "pass", made: true }]);
  assert.ok(!JSON.stringify(log).includes("PASSVALUE"), "the pass is never logged");
});

test("a later pass names the cookie held, by its hash and never its value", async () => {
  const j = jar({ facilitator_window_38167: "OLDVALUE" }), lines: string[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null };
  const pass = new WindowPass({ cookies: j.cookies, log: () => {}, ask: guardFor(holder, { value: "NEWVALUE", port: 38167 }, lines) });
  holder.current = pass;
  assert.equal(await pass.enter(O1), true);
  assert.deepEqual(lines, ["pass " + hashOf("OLDVALUE")]);
  assert.ok(!lines[0].includes("OLDVALUE"));
  assert.equal(j.held.get("facilitator_window_38167"), "NEWVALUE");
});

test("a board that moved: the old port's cookie is named, then removed, and the new one set", async () => {
  const j = jar({ facilitator_window_38167: "OLDVALUE" }), lines: string[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null };
  const pass = new WindowPass({ cookies: j.cookies, log: () => {}, ask: guardFor(holder, { value: "NEWVALUE", port: 38169 }, lines) });
  holder.current = pass;
  assert.equal(await pass.enter(O2, O1), true);
  assert.deepEqual(lines, ["pass " + hashOf("OLDVALUE")]);
  assert.deepEqual(j.calls, ["get facilitator_window_38167", "set facilitator_window_38169", "remove facilitator_window_38167", "flush"]);
  assert.deepEqual([...j.held.keys()], ["facilitator_window_38169"]);
});

test("no pass made, none answered, a pass for another port, or no guard: nothing is set", async () => {
  for (const how of [{ value: null, port: 38167 }, { value: "X", port: 1 }, { silent: true, port: 38167 }]) {
    const j = jar(), lines: string[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null }, log: LogLine[] = [];
    const pass = new WindowPass({ cookies: j.cookies, log: l => log.push(l), passWaitMs: 40, ask: guardFor(holder, how, lines) });
    holder.current = pass;
    assert.equal(await pass.enter(O1), false, JSON.stringify(how));
    assert.deepEqual(j.sets, []);
    assert.equal(log[0].made, false);
  }
  const j = jar(), log: LogLine[] = [];
  const none = new WindowPass({ cookies: j.cookies, log: l => log.push(l), ask: () => false });
  assert.equal(await none.enter(O1), false);
  assert.deepEqual(j.sets, []);
  assert.deepEqual(log, [{ kind: "window", event: "pass", made: false, why: "no-guard" }]);
});

test("a jar that cannot be written leaves the board to load and says so", async () => {
  const j = jar(), holder = { current: null as InstanceType<typeof WindowPass> | null }, log: LogLine[] = [];
  j.cookies.set = async () => { throw new Error("no"); };
  const pass = new WindowPass({ cookies: j.cookies, log: l => log.push(l), ask: guardFor(holder, { value: "V", port: 38167 }, []) });
  holder.current = pass;
  assert.equal(await pass.enter(O1), false);
  assert.equal(log[0].level, "error");
});

test("a new pass at every ready: each names the cookie held before, the jar holds the newest, and the gate opens after it", async () => {
  // the board lets go of every pass at each start, so the app asks for one at each ready (a restart, a crash, a move)
  const j = jar({ facilitator_window_38167: "BEFORE" }), lines: string[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null };
  const how = { value: "FIRST", port: 38167 };
  const pass = new WindowPass({ cookies: j.cookies, log: () => {}, ask: guardFor(holder, how, lines) });
  holder.current = pass;
  const gate = new BoardGate();
  const wasShut: boolean[] = [];
  const steps = {
    closeConnections: async () => {},
    clearWorkers: async () => {},
    enterPass: async (origin: string, from: string | null) => { wasShut.push(gate.isClosed()); return pass.enter(origin, from); },
  };
  const readys = [["FIRST", "BEFORE"], ["SECOND", "FIRST"], ["THIRD", "SECOND"]];
  for (const [value, held] of readys) {
    how.value = value;
    gate.onGuardEvent({ event: "ready", mode: "owned", url: O1 + "/" });
    assert.equal(await cleanReady(gate, O1, null, steps), true);
    assert.equal(j.held.get("facilitator_window_38167"), value);
    assert.equal(lines.at(-1), "pass " + hashOf(held));
    assert.equal(gate.isClosed(), false);
    gate.onGuardEvent({ event: "stopping" });
    assert.equal(gate.isClosed(), true, "the next stop shuts it again");
  }
  assert.deepEqual(lines, readys.map(([, held]) => "pass " + hashOf(held)));
  assert.deepEqual(wasShut, [true, true, true], "the pass is made with the gate shut");
});

test("a ready after a move: the pass for the new address names the old one's cookie, and the old one is removed", async () => {
  const j = jar({ facilitator_window_38167: "OLDVALUE" }), lines: string[] = [], holder = { current: null as InstanceType<typeof WindowPass> | null };
  const pass = new WindowPass({ cookies: j.cookies, log: () => {}, ask: guardFor(holder, { value: "NEWVALUE", port: 38169 }, lines) });
  holder.current = pass;
  const gate = new BoardGate();
  gate.onGuardEvent({ event: "moved", from: 38167, to: 38169, why: "elsewhere" });
  gate.onGuardEvent({ event: "ready", mode: "owned", url: O2 + "/" });
  const steps = { closeConnections: async () => {}, clearWorkers: async () => {}, enterPass: (origin: string, from: string | null) => pass.enter(origin, from) };
  assert.equal(await cleanReady(gate, O2, O1, steps), true);
  assert.deepEqual(lines, ["pass " + hashOf("OLDVALUE")]);
  assert.deepEqual([...j.held.keys()], ["facilitator_window_38169"]);
  assert.equal(gate.allows(O2 + "/state", O2), true);
});

test("the lock's refusal is a 401 from the board's own address: main for the page, other for what it asks for", () => {
  const ok = { url: O1 + "/", resourceType: "mainFrame", statusCode: 401 };
  assert.equal(lockRefusal(ok, O1), "main");
  assert.equal(lockRefusal({ ...ok, url: O1 + "/page?x=1" }, O1), "main");
  assert.equal(lockRefusal({ ...ok, resourceType: "xhr", url: O1 + "/state?since=2" }, O1), "other", "the page's own read");
  assert.equal(lockRefusal({ ...ok, resourceType: "subFrame" }, O1), "other");
  assert.equal(lockRefusal({ ...ok, statusCode: 200 }, O1), null);
  assert.equal(lockRefusal({ ...ok, statusCode: 404 }, O1), null);
  assert.equal(lockRefusal({ ...ok, url: O2 + "/" }, O1), null, "another board");
  assert.equal(lockRefusal({ ...ok, url: "http://127.0.0.1:38167.evil.test/" }, O1), null);
  assert.equal(lockRefusal(ok, null), null);
});
