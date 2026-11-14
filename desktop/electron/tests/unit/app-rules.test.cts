// step 4.14: the usable clock's triggers, the profile choice, the configuration and
// the board's port, the board's files, the command parser, the permission allowlist
// and the log buffer
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const { triggerFor }: import("../../ts/pure/clock").Api = require("../../src/pure/clock");
const { chooseProfile, bakedCheckoutOf, layoutOf }: import("../../ts/pure/profile").Api = require("../../src/pure/profile");
const { resolveConfig, appBoardFolder, unoBoardFolder, readRunConfig, configuredPort, firstFullScreen, checkFiles, originOf, originFromReady, guardFlags, reloadsAtReady,
        NO_FOLDER, NEEDED }: import("../../ts/pure/config").Api = require("../../src/pure/config");
const { parseCommand }: import("../../ts/pure/commands").Api = require("../../src/pure/commands");
const { allowed, installPermissions }: import("../../ts/permissions").Api = require("../../src/permissions");
const { boardNavigation }: import("../../ts/pure/routing").Api = require("../../src/pure/routing");
const { createLog }: import("../../ts/log").Api = require("../../src/log");

const O = "http://127.0.0.1:38167";

// a stand-in for reading files: the run config of each folder named here
function configs(byFolder: Record<string, string | null>): (file: string) => string {
  return file => {
    for (const [folder, text] of Object.entries(byFolder))
      if (file === path.join(folder, "data", "run.config.json")) {
        if (text === null) break;
        return text;
      }
    const error: NodeJS.ErrnoException = new Error("no such file");
    error.code = "ENOENT";
    throw error;
  };
}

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
  assert.equal(bakedCheckoutOf('{"checkout": null}'), null);
  assert.equal(bakedCheckoutOf('{"checkout": null, "port": 8877}'), null);
  assert.equal(bakedCheckoutOf('{"checkout": "/Users/o/f"}'), "/Users/o/f");
  assert.equal(bakedCheckoutOf(null), null);
  assert.equal(bakedCheckoutOf("broken"), null);
});

test("a release build's layout: its own profile, whatever the environment names but a test profile", () => {
  assert.equal(layoutOf('{"layout": "app", "source": "s", "packages": null}'), "app");
  assert.equal(layoutOf('{"layout": "app"}'), "app");
  assert.equal(layoutOf('{"checkout": "/Users/o/f"}'), "checkout");
  assert.equal(layoutOf('{"checkout": null}'), null);
  assert.equal(layoutOf('{"layout": "other", "checkout": "/b"}'), "checkout");
  assert.equal(layoutOf('{"layout": "other"}'), null);
  assert.equal(layoutOf("[]"), null);
  assert.equal(layoutOf("null"), null);
  assert.equal(layoutOf("broken"), null);
  assert.equal(layoutOf(null), null);
  // a release build bakes no checkout and still gets electron's own profile
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: null, layout: "app" }), { kind: "default" });
  // the others are as they were with or without a layout
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: null, layout: null }), { kind: "scratch" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: "/b", layout: "checkout" }), { kind: "default" });
  // a test run's profile and the development refusal come first
  assert.deepEqual(chooseProfile({ envProfile: "/tmp/p", isPackaged: true, bakedCheckout: null, layout: "app" }),
                   { kind: "test", dir: "/tmp/p" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: false, bakedCheckout: null, layout: "app" }), { kind: "refuse" });
});

test("a release build's board folder: the app's own folder, another one only in a test run", () => {
  const same: (p: string) => string = p => p;
  const home = "/Users/o";
  const mine = "/Users/o/Library/Application Support/Facilitator/board";
  assert.equal(appBoardFolder(home), mine);
  const read = configs({ [mine]: '{"port": 8882}', "/tmp/f x/Application Support/board": '{"port": 38167}' });
  const baked: BakedApp = { layout: "app", source: "s", packages: null };
  assert.deepEqual(resolveConfig({}, baked, same, read, home), { folder: mine, port: 8882, source: "app", env: {} });
  // the checkout variable means nothing to a release build, and the board variable only
  // counts beside a test profile, so no stray variable moves a person's board
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b" }, baked, same, read, home).folder, mine);
  assert.equal(resolveConfig({ FACILITATOR_APP_BOARD: "/tmp/f x/Application Support/board" }, baked, same, read, home).folder, mine);
  const test = resolveConfig({ FACILITATOR_APP_BOARD: "/tmp/f x/Application Support/board", FACILITATOR_APP_PROFILE: "/tmp/p" },
                             baked, same, read, home);
  assert.deepEqual(test, { folder: "/tmp/f x/Application Support/board", port: 38167, source: "app", env: {} });
  // a port named by a test run wins, as for every build; a relative folder is refused
  assert.equal(resolveConfig({ FACILITATOR_APP_PORT: "38170" }, baked, same, read, home).port, 38170);
  assert.equal(resolveConfig({ FACILITATOR_APP_BOARD: "rel", FACILITATOR_APP_PROFILE: "/tmp/p" }, baked, same, read, home).error, NO_FOLDER);
  // the bundle's own environment names pass as they do for a personal build
  assert.deepEqual(resolveConfig({}, { layout: "app", env: { CODEX_HOME: "/x", BAD: 3 } }, same, read, home).env, { CODEX_HOME: "/x" });
  // a personal build is as it was
  assert.equal(resolveConfig({}, { checkout: "/Users/o/f" }, same, read, home).source, "file");
});

test("Facilitator Uno's layout: the person's own profile, its board in Uno's own folder, another one only in a test run", () => {
  assert.equal(layoutOf('{"layout": "uno", "source": "s", "packages": null}'), "uno");
  assert.equal(layoutOf('{"layout": "uno"}'), "uno");
  // Uno bakes no checkout, and still gets the person's own profile (the folder its start
  // steps name), never the throwaway one a test build started without its variables gets
  assert.equal(bakedCheckoutOf('{"layout": "uno", "source": "s", "packages": null}'), null);
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: true, bakedCheckout: null, layout: "uno" }), { kind: "default" });
  // a test run's profile and the development refusal come first, as for every build
  assert.deepEqual(chooseProfile({ envProfile: "/tmp/p", isPackaged: true, bakedCheckout: null, layout: "uno" }),
                   { kind: "test", dir: "/tmp/p" });
  assert.deepEqual(chooseProfile({ envProfile: "", isPackaged: false, bakedCheckout: null, layout: "uno" }), { kind: "refuse" });

  const same: (p: string) => string = p => p;
  const home = "/Users/o";
  const mine = "/Users/o/Library/Application Support/Facilitator Uno/board";
  assert.equal(unoBoardFolder(home), mine);
  assert.notEqual(unoBoardFolder(home), appBoardFolder(home));
  const read = configs({ [mine]: '{"port": 8877}', "/tmp/f x/Application Support/Facilitator Uno/board": '{"port": 38167}' });
  const baked: BakedApp = { layout: "uno", source: "s", packages: null };
  assert.deepEqual(resolveConfig({}, baked, same, read, home), { folder: mine, port: 8877, source: "uno", env: {} });
  // the checkout variable means nothing to Uno, and the board variable only counts beside a
  // test profile, so no stray variable moves the board
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b" }, baked, same, read, home).folder, mine);
  assert.equal(resolveConfig({ FACILITATOR_APP_BOARD: "/tmp/f x/Application Support/Facilitator Uno/board" }, baked, same, read, home).folder, mine);
  const test = resolveConfig({ FACILITATOR_APP_BOARD: "/tmp/f x/Application Support/Facilitator Uno/board", FACILITATOR_APP_PROFILE: "/tmp/p" },
                             baked, same, read, home);
  assert.deepEqual(test, { folder: "/tmp/f x/Application Support/Facilitator Uno/board", port: 38167, source: "uno", env: {} });
  assert.equal(resolveConfig({ FACILITATOR_APP_BOARD: "rel", FACILITATOR_APP_PROFILE: "/tmp/p" }, baked, same, read, home).error, NO_FOLDER);
  // a port named by a test run wins, and the bundle's own environment names pass, as for a release build
  assert.equal(resolveConfig({ FACILITATOR_APP_PORT: "38170" }, baked, same, read, home).port, 38170);
  assert.deepEqual(resolveConfig({}, { layout: "uno", env: { CODEX_HOME: "/x", BAD: 3 } }, same, read, home).env, { CODEX_HOME: "/x" });
  // a release build's folder is as it was
  assert.equal(resolveConfig({}, { layout: "app" }, same, read, home).folder, "/Users/o/Library/Application Support/Facilitator/board");
});

test("the configuration: the environment before the file, then nothing", () => {
  const same: (p: string) => string = p => p;
  const read = configs({ "/tmp/a/board": '{"port": 8879}', "/Users/o/f": '{"port": 8881, "lanes": []}' });
  const fromEnv = resolveConfig({ FACILITATOR_APP_CHECKOUT: "/tmp/a/board", FACILITATOR_APP_PORT: "38167" },
                                { checkout: "/Users/o/f", env: { CODEX_HOME: "/x" } }, same, read);
  assert.deepEqual(fromEnv, { folder: "/tmp/a/board", port: 38167, source: "env", env: {} });
  const fromFile = resolveConfig({}, { checkout: "/Users/o/f", env: { CODEX_HOME: "/x", BAD: 3 } }, same, read);
  assert.deepEqual(fromFile, { folder: "/Users/o/f", port: 8881, source: "file", env: { CODEX_HOME: "/x" } });
  assert.deepEqual(resolveConfig({}, { checkout: null }, same, read), { error: NO_FOLDER, source: "file" });
  assert.deepEqual(resolveConfig({}, null, same, read), { error: NO_FOLDER, source: "none" });
  assert.equal(NO_FOLDER, "No board folder is set for this app.");
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b" }, null, same, read).port, 8877);
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/tmp/a/board" }, null, same, read).port, 8879);
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "8877" }, null, same, read).port, 8877);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "65535" }, null, same, read).error);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "80" }, null, same, read).error);
  assert.ok(resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b", FACILITATOR_APP_PORT: "12x" }, null, same, read).error);
  assert.equal(resolveConfig({ FACILITATOR_APP_CHECKOUT: "relative/board" }, null, same, read).error, NO_FOLDER);
  assert.equal(resolveConfig({}, { checkout: "relative" }, same, read).error, NO_FOLDER);
  // a bundle built before the port moved into the config still carries one; the config wins
  assert.equal(resolveConfig({}, { checkout: "/Users/o/f", port: 8877 } as BakedApp, same, read).port, 8881);
  assert.equal(originOf(8877), "http://127.0.0.1:8877");
});

test("the board's port is read from data/run.config.json the way the server reads it", () => {
  const cases: [string | null, number][] = [
    ['{"port": 8879}', 8879], ['{"port": "8879"}', 8879], ['{"port": " 8879 "}', 8879], ['{"port": "+8879"}', 8879],
    ['{"port": "8_879"}', 8879], ['{"port": 8879.7}', 8879], ['{"port": true}', 8877], ['{"port": false}', 8877],
    ['{"port": null}', 8877], ['{"port": "88x"}', 8877], ['{"port": [8879]}', 8877], ['{"port": 0}', 8877],
    ['{"port": 65534}', 65534], ['{"port": 65535}', 8877], ['{"port": -5}', 8877], ['{"lanes": []}', 8877],
    ["[8879]", 8877], ["not json", 8877], [null, 8877],
  ];
  for (const [text, want] of cases) {
    const got = configuredPort(readRunConfig("/b", configs({ "/b": text })));
    assert.equal(got, want, String(text));
  }
  // a port the server would take but the app cannot use is said, not guessed
  const low = resolveConfig({ FACILITATOR_APP_CHECKOUT: "/b" }, null, p => p, configs({ "/b": '{"port": 80}' }));
  assert.equal(low.error, "The board port 80 is not one this app can use.");
});

test("app_fullscreen opens a first launch in full screen only when it is true", () => {
  assert.equal(firstFullScreen({ app_fullscreen: true }), true);
  for (const value of [false, "true", 1, null, undefined]) assert.equal(firstFullScreen({ app_fullscreen: value }), false);
  assert.equal(firstFullScreen(null), false);
});

test("the board's files: app/ and data/, with S2's sentence naming the first missing one", () => {
  assert.deepEqual(NEEDED, ["app/server.py", "app/facilitator", "data/.venv/bin/python3"]);
  const has: (names: string[]) => (p: string) => boolean = names => p => names.some(n => p === path.join("/b", n));
  assert.equal(checkFiles("/b", has(["data", "app/server.py", "app/facilitator", "data/.venv/bin/python3"])), null);
  assert.deepEqual(checkFiles("/b", has(["data", "app/facilitator", "data/.venv/bin/python3"])),
                   { missing: "app/server.py", text: "The board folder /b has no app/server.py." });
  assert.deepEqual(checkFiles("/b", has(["data", "app/server.py", "data/.venv/bin/python3"])),
                   { missing: "app/facilitator", text: "The board folder /b has no app/facilitator." });
  assert.deepEqual(checkFiles("/b", has(["data", "app/server.py", "app/facilitator"])),
                   { missing: "data/.venv/bin/python3", text: "The board folder /b has no data/.venv/bin/python3." });
  // the top-level facilitator alone is not the board's command
  assert.equal(checkFiles("/b", has(["data", "facilitator", "data/.venv/bin/python3", "app/server.py"]))!.missing,
               "app/facilitator");
  // a checkout that has not moved its files into data/ yet is told how to
  for (const top of [".venv", "state.json"])
    assert.deepEqual(checkFiles("/b", has([top, "server.py", "facilitator", "app/server.py"])),
                     { missing: "data", text: "Run facilitator update in /b first." }, top);
  // with data/ there, an old .venv beside it is only what the update has not removed yet
  assert.equal(checkFiles("/b", has([".venv", "data", "app/server.py", "app/facilitator", "data/.venv/bin/python3"])),
               null);
});

test("the command parser refuses unknown verbs and relative paths", () => {
  assert.deepEqual(parseCommand('{"do": "probe", "file": "/abs/usable.js"}'), { verb: "probe", file: "/abs/usable.js" });
  assert.ok(parseCommand('{"do": "probe", "file": "probes/usable.js"}').error);
  assert.ok(parseCommand('{"do": "probe", "file": "/abs/usable.txt"}').error);
  assert.ok(parseCommand('{"do": "format-disk"}').error);
  assert.ok(parseCommand('{"do": "import-layout"}').error);
  assert.ok(parseCommand("not json").error);
  assert.deepEqual(parseCommand('{"do": "capture", "path": "/abs/a.png"}'), { verb: "capture", path: "/abs/a.png" });
  assert.ok(parseCommand('{"do": "capture", "path": "a.png"}').error);
  assert.deepEqual(parseCommand('{"do": "capture", "path": "/abs/f.png", "view": "find"}'),
                   { verb: "capture", path: "/abs/f.png", view: "find" });
  assert.ok(parseCommand('{"do": "capture", "path": "/abs/f.png", "view": "screen"}').error);
  for (const verb of ["close-window", "reopen", "reload", "quit-menu", "window"])
    assert.deepEqual(parseCommand(JSON.stringify({ do: verb })), { verb });
  assert.deepEqual(parseCommand('{"do": "full-screen", "on": true}'), { verb: "full-screen", on: true });
  assert.deepEqual(parseCommand('{"do": "full-screen", "on": false}'), { verb: "full-screen", on: false });
  assert.ok(parseCommand('{"do": "full-screen", "on": "yes"}').error);
  assert.ok(parseCommand('{"do": "full-screen"}').error);
  for (const op of ["minimize", "restore", "hide", "show"])
    assert.deepEqual(parseCommand(JSON.stringify({ do: "window", op })), { verb: "window", op });
  assert.ok(parseCommand('{"do": "window", "op": "focus"}').error, "no op may take the focus");
  assert.deepEqual(parseCommand('{"do": "find", "text": "standing"}'), { verb: "find", text: "standing" });
  assert.ok(parseCommand('{"do": "find", "text": ""}').error);
  assert.ok(parseCommand('{"do": "find"}').error);
});

test("the permission allowlist: clipboard write, full screen and the microphone, the board's origin only", () => {
  assert.equal(allowed("clipboard-sanitized-write", O + "/", O), true);
  assert.equal(allowed("fullscreen", O + "/page", O), true);
  assert.equal(allowed("notifications", O + "/", O), false);
  assert.equal(allowed("media", O + "/", O), false, "a media request that names no kind is refused");
  assert.equal(allowed("clipboard-read", O + "/", O), false);
  assert.equal(allowed("clipboard-sanitized-write", "https://accounts.spotify.com/", O), false);
  // a website in a magic box frame asks as itself, and is refused
  assert.equal(allowed("clipboard-sanitized-write", "https://example.com/", O), false);
  assert.equal(allowed("fullscreen", "not a url", O), false);
});

test("the microphone is allowed for the board's page, and the camera and other sites stay refused", () => {
  assert.equal(allowed("media", O + "/", O, ["audio"]), true);
  assert.equal(allowed("media", O + "/", O, ["video"]), false);
  assert.equal(allowed("media", O + "/", O, ["audio", "video"]), false);
  assert.equal(allowed("media", O + "/", O, []), false);
  assert.equal(allowed("media", "https://example.com/", O, ["audio"]), false);
  assert.equal(allowed("media", O + "/", null, ["audio"]), false);
  const ses: FakeSession = { setPermissionRequestHandler: fn => { ses.request = fn; }, setPermissionCheckHandler: fn => { ses.check = fn; } };
  installPermissions(ses as unknown as Electron.Session, () => O);
  const answers: boolean[] = [];
  const ask = (url: string, mediaTypes?: string[]) =>
    ses.request!(null, "media", ok => answers.push(ok), { requestingUrl: url, mediaTypes });
  ask(O + "/", ["audio"]);
  ask(O + "/", ["video"]);
  ask(O + "/", ["audio", "video"]);
  ask(O + "/");
  ask("https://example.com/", ["audio"]);
  assert.deepEqual(answers, [true, false, false, false, false]);
  assert.equal(ses.check!(null, "media", O, { mediaType: "audio" }), true);
  assert.equal(ses.check!(null, "media", O, { mediaType: "video" }), false);
  assert.equal(ses.check!(null, "media", O, { mediaType: "unknown" }), false);
  assert.equal(ses.check!(null, "media", O), false);
  assert.equal(ses.check!(null, "media", "https://example.com", { mediaType: "audio" }), false);
  // the other permissions are as before
  assert.equal(ses.check!(null, "clipboard-sanitized-write", O), true);
  assert.equal(ses.check!(null, "fullscreen", O), true);
  assert.equal(ses.check!(null, "geolocation", O), false);
  assert.equal(ses.check!(null, "clipboard-sanitized-write", "https://example.com"), false);
});

test("the permissions and the routing follow the board's address when the board moves", () => {
  let now: string | null = O;
  const ses: FakeSession = { setPermissionRequestHandler: fn => { ses.request = fn; }, setPermissionCheckHandler: fn => { ses.check = fn; } };
  installPermissions(ses as unknown as Electron.Session, () => now);
  assert.equal(ses.check!(null, "fullscreen", O), true);
  const moved = "http://127.0.0.1:38169";
  now = moved;
  assert.equal(ses.check!(null, "fullscreen", O), false, "the old address is denied after a move");
  assert.equal(ses.check!(null, "fullscreen", moved), true);
  const answers: boolean[] = [];
  ses.request!(null, "clipboard-sanitized-write", ok => answers.push(ok), { requestingUrl: moved + "/" });
  ses.request!(null, "clipboard-sanitized-write", ok => answers.push(ok), { requestingUrl: O + "/" });
  assert.deepEqual(answers, [true, false]);
  now = null;
  assert.equal(ses.check!(null, "fullscreen", moved), false, "no board, no permission");
  // the routing verdicts take the address they are asked with
  assert.deepEqual(boardNavigation(moved + "/page", moved), { action: "allow" });
  assert.deepEqual(boardNavigation(O + "/page", moved), { action: "outside" });
});

test("the guard's flags: the app owns the board, and may move it only when the port is the config's", () => {
  assert.deepEqual(guardFlags({ FACILITATOR_APP_CHECKOUT: "/tmp/f/board" }, null), ["--own-board", "--may-move"]);
  assert.deepEqual(guardFlags({ FACILITATOR_APP_CHECKOUT: "/tmp/f/board", FACILITATOR_APP_PORT: "38167" }, null),
                   ["--own-board"]);
  assert.deepEqual(guardFlags({}, "/Users/o/Applications/Facilitator.app"),
                   ["--own-board", "--may-move", "--bundle", "/Users/o/Applications/Facilitator.app"]);
  assert.equal(originFromReady("http://127.0.0.1:38169/"), "http://127.0.0.1:38169");
  for (const url of ["http://localhost:38169/", "http://127.0.0.1:38169", "http://127.0.0.1:80/", "https://127.0.0.1:38169/",
                     "http://127.0.0.1:38169/page", "http://127.0.0.2:38169/", null, 7])
    assert.equal(originFromReady(url), null, String(url));
});

test("log lines wait for the guard's hello, then go in order", () => {
  const log = createLog();
  log({ kind: "launch", pid: 1 });
  log({ kind: "config", source: "env" });
  const sent: LogLine[] = [];
  log.attach(line => sent.push(JSON.parse(line)));
  log({ kind: "usable", trigger: "launch" });
  assert.deepEqual(sent.map(l => l.kind), ["launch", "config", "usable"]);
  log.detach();
  log({ kind: "guard-exit" });
  assert.equal(log.pending(), 1);
});

test("the window loads the board again only at the ready that ends a restart", () => {
  const ready = (why?: string) => ({ event: "ready", mode: "owned", url: O + "/", why });
  assert.equal(reloadsAtReady(ready("restart"), { committed: true, moved: false }), true);
  assert.equal(reloadsAtReady(ready("restart"), { committed: false, moved: false }), false);   // nothing loaded yet
  assert.equal(reloadsAtReady(ready("restart"), { committed: true, moved: true }), false);     // the move's own load
  for (const why of ["launch", "retry", "lost", "stopped", "again", undefined])
    assert.equal(reloadsAtReady(ready(why), { committed: true, moved: false }), false, String(why));
  assert.equal(reloadsAtReady({ event: "probing", why: "restart" }, { committed: true, moved: false }), false);
});
