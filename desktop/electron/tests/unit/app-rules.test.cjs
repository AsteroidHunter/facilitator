// step 4.14: the usable clock's triggers, the profile choice, the configuration,
// the layout allowlist, the command parser, the permission allowlist and the log buffer
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { triggerFor } = require("../../src/pure/clock");
const { chooseProfile, bakedCheckoutOf } = require("../../src/pure/profile");
const { resolveConfig, checkFiles, originOf, NO_FOLDER } = require("../../src/pure/config");
const { filterLayout, importScript, isLayoutKey } = require("../../src/pure/layout");
const { parseCommand } = require("../../src/pure/commands");
const { allowed } = require("../../src/permissions");
const { createLog } = require("../../src/log");

const O = "http://127.0.0.1:38167";

test("the usable clock's triggers", () => {
  assert.equal(triggerFor({ type: "commit", url: O + "/" }, { boardCommitted: false }, O), "launch");
  assert.equal(triggerFor({ type: "commit", url: O + "/" }, { boardCommitted: true }, O), "reload");
  assert.equal(triggerFor({ type: "commit", url: O + "/?card=m1" }, { boardCommitted: true }, O), "reload");
  assert.equal(triggerFor({ type: "commit", url: O + "/page" }, { boardCommitted: true }, O), null);
  assert.equal(triggerFor({ type: "commit", url: "about:blank" }, { boardCommitted: false }, O), null);
  assert.equal(triggerFor({ type: "commit", url: "http://127.0.0.1:1/" }, { boardCommitted: false }, O), null);
  assert.equal(triggerFor({ type: "shown", wasClosed: true }, {}, O), "reopen");
  assert.equal(triggerFor({ type: "shown", wasClosed: false }, {}, O), null);
});

test("the profile choice's four cases", () => {
  assert.deepEqual(chooseProfile({ envProfile: "/tmp/x/profile", isPackaged: false, bakedCheckout: null }),
                   { kind: "test", dir: "/tmp/x/profile" });
  assert.deepEqual(chooseProfile({ envProfile: "/tmp/x/profile", isPackaged: true, bakedCheckout: "/b" }),
                   { kind: "test", dir: "/tmp/x/profile" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: false, bakedCheckout: null }), { kind: "refuse" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: null }), { kind: "scratch" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: "/Users/o/facilitator" }),
                   { kind: "default" });
  assert.equal(bakedCheckoutOf('{"checkout": null, "port": 8877}'), null);
  assert.equal(bakedCheckoutOf('{"checkout": "/Users/o/f", "port": 8877}'), "/Users/o/f");
  assert.equal(bakedCheckoutOf(null), null);
  assert.equal(bakedCheckoutOf("broken"), null);
});

test("the configuration: the environment before the file, then nothing", () => {
  const same = p => p;
  const fromEnv = resolveConfig({ FACILITATOR_APP_CHECKOUT: "/tmp/a/board", FACILITATOR_APP_PORT: "38167" },
                                { checkout: "/Users/o/f", port: 8877, env: { CODEX_HOME: "/x" } }, same);
  assert.deepEqual(fromEnv, { folder: "/tmp/a/board", port: 38167, source: "env", env: {} });
  const fromFile = resolveConfig({}, { checkout: "/Users/o/f", port: 8877, env: { CODEX_HOME: "/x", BAD: 3 } }, same);
  assert.deepEqual(fromFile, { folder: "/Users/o/f", port: 8877, source: "file", env: { CODEX_HOME: "/x" } });
  assert.deepEqual(resolveConfig({}, { checkout: null, port: 8877 }, same), { error: NO_FOLDER, source: "file" });
  assert.deepEqual(resolveConfig({}, null, same), { error: NO_FOLDER, source: "none" });
  assert.equal(NO_FOLDER, "No board folder is set for this app.");
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b" }, null, same).port, 8877);
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "8877" }, null, same).port, 8877);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "65535" }, null, same).error);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "80" }, null, same).error);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "12x" }, null, same).error);
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "relative/board" }, null, same).error, NO_FOLDER);
  assert.equal(originOf(8877), "http://127.0.0.1:8877");
});

test("the three files, with S2's sentence naming the first missing one", () => {
  const has = names => p => names.some(n => p.endsWith("/" + n));
  assert.equal(checkFiles("/b", has(["server.py", "facilitator", ".venv/bin/python3"])), null);
  assert.deepEqual(checkFiles("/b", has(["facilitator", ".venv/bin/python3"])),
                   { missing: "server.py", text: "The board folder /b has no server.py." });
  assert.deepEqual(checkFiles("/b", has(["server.py", ".venv/bin/python3"])),
                   { missing: "facilitator", text: "The board folder /b has no facilitator." });
  assert.deepEqual(checkFiles("/b", has(["server.py", "facilitator"])),
                   { missing: ".venv/bin/python3", text: "The board folder /b has no .venv/bin/python3." });
});

test("the layout allowlist keeps S15's keys and nothing else", () => {
  const input = {
    "pos.alpha.main": "1,2", "size.alpha.magic2": "3", "hide.alpha.magic3": "1", "show.alpha.magic2": "1",
    "pane.alpha": "1", "activepage.alpha": "p1", "tikview.alpha": "doing", "minibox.x": "1", bgcolor: "#fff",
    tocw: "200", "composer.right": "1", composeformat: "1", homeopen: "1", activeproj: "alpha",
    "magicrename.1": "1", "layoutsync.1": "1", "hideseed.1": "1", "layoutvisibility.1": "1",
    "spot.access": "token", "spot.refresh": "token", c3out: "draft", "quicknote.current": "text",
    selbox: "m1", "posx.alpha": "x", number: 5,
  };
  const kept = filterLayout(JSON.stringify(input));
  assert.equal(Object.keys(kept.keys).length, 18);
  for (const k of ["spot.access", "spot.refresh", "c3out", "quicknote.current", "selbox", "posx.alpha", "number"])
    assert.ok(!(k in kept.keys), k);
  assert.deepEqual(filterLayout("not json"), { error: "not-json" });
  assert.deepEqual(filterLayout("[1,2]"), { error: "not-an-object" });
  assert.deepEqual(filterLayout('{"spot.access": "x"}'), { error: "no-layout" });
  assert.ok(isLayoutKey("pos.") && !isLayoutKey("po.s"));
  const script = importScript({ "pos.a": "1" });
  assert.match(script, /localStorage\.removeItem/);
  assert.match(script, /"pos\.a":"1"/);
});

test("the command parser refuses unknown verbs and relative paths", () => {
  assert.deepEqual(parseCommand('{"do": "probe", "file": "/abs/usable.js"}'), { verb: "probe", file: "/abs/usable.js" });
  assert.ok(parseCommand('{"do": "probe", "file": "probes/usable.js"}').error);
  assert.ok(parseCommand('{"do": "probe", "file": "/abs/usable.txt"}').error);
  assert.ok(parseCommand('{"do": "format-disk"}').error);
  assert.ok(parseCommand("not json").error);
  assert.deepEqual(parseCommand('{"do": "capture", "path": "/abs/a.png"}'), { verb: "capture", path: "/abs/a.png" });
  assert.ok(parseCommand('{"do": "capture", "path": "a.png"}').error);
  for (const verb of ["close-window", "reopen", "reload", "quit-menu"])
    assert.deepEqual(parseCommand(JSON.stringify({ do: verb })), { verb });
  assert.deepEqual(parseCommand('{"do": "full-screen", "on": true}'), { verb: "full-screen", on: true });
  assert.deepEqual(parseCommand('{"do": "full-screen", "on": false}'), { verb: "full-screen", on: false });
  assert.ok(parseCommand('{"do": "full-screen", "on": "yes"}').error);
  assert.ok(parseCommand('{"do": "full-screen"}').error);
});

test("the permission allowlist: two permissions, the board's origin only", () => {
  assert.equal(allowed("clipboard-sanitized-write", O + "/", O), true);
  assert.equal(allowed("fullscreen", O + "/page", O), true);
  assert.equal(allowed("notifications", O + "/", O), false);
  assert.equal(allowed("media", O + "/", O), false);
  assert.equal(allowed("clipboard-read", O + "/", O), false);
  assert.equal(allowed("clipboard-sanitized-write", "https://accounts.spotify.com/", O), false);
  assert.equal(allowed("fullscreen", "not a url", O), false);
});

test("log lines wait for the guard's hello, then go in order", () => {
  const log = createLog();
  log({ kind: "launch", pid: 1 });
  log({ kind: "config", source: "env" });
  const sent = [];
  log.attach(line => sent.push(JSON.parse(line)));
  log({ kind: "usable", trigger: "launch" });
  assert.deepEqual(sent.map(l => l.kind), ["launch", "config", "usable"]);
  log.detach();
  log({ kind: "guard-exit" });
  assert.equal(log.pending(), 1);
});
