// "Set up your phone" in the Mac app (src/setup-view.js in a vm with stand-ins for electron and the shells, the real
// pure/setup.js, and the page's and the bridge's own files read as text). The setup box also holds the phone's steps,
// opened from the bar's round phone button and Settings' Phone app row: the folder's app/phone-setup.sh runs in place of
// install.sh, a run that ends well keeps the code on show with Done, any other end keeps the box with Try again, the box
// is the person's to put away (Close, Done), nothing is reported and the board is never started by it, and the
// first-open installer's box is as it was. The steps themselves are app/tests/phone-setup-script.test.cts's; the app's
// call from the board's page is app/tests/phone-setup-button.test.cts's
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const os: typeof import("node:os") = require("node:os");
const vm: typeof import("node:vm") = require("node:vm");
const { test }: typeof import("node:test") = require("node:test");
const { phoneOutcome, PHONE_WORDS, BUTTONS, setupOutcome }: import("../../ts/pure/setup").Api = require("../../src/pure/setup");

const SRC = path.join(__dirname, "..", "..", "src");
type Fake = any;
// what the vm made, as plain data of this realm, for deepEqual
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function load(file: string, modules: Record<string, unknown>) {
  const module: Fake = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(SRC, file), "utf8"), {
    require: (name: string) => modules[name] ?? require(name), module, exports: module.exports, __dirname: SRC,
    process, setTimeout, clearTimeout, Error, String, Number, JSON, Object, Promise, Array, URL,
  });
  return module.exports;
}

// the setup view over a window of stand-ins: the page it loads (with its query), the messages it sends, and every
// program the shells are asked to run, each answered with the next id; an exit is told as the shells tell it
function harness({ fail = null as string | null, folder = "/board", loadFails = false } = {}) {
  const handlers = new Map<string, Function>();
  const loaded: { file: string; query: Record<string, string> }[] = [];
  const sent: SetupMessage[] = [];
  const started: { how: string; options: Fake }[] = [];
  const ended: number[] = [];
  const logs: LogLine[] = [];
  const counts = { removed: 0, closed: 0, focused: 0, done: 0, added: 0, boxFocused: 0 };
  const colours: string[] = [];
  // the page's events the view waits for once (dom-ready), fired by the test as the page would
  const once: Record<string, Function[]> = {};
  const fire = (name: string) => { for (const f of once[name] || []) f(); once[name] = []; };
  let hooks: Fake = null;
  let nextId = 10;
  const views: Fake[] = [];
  class WebContentsView {
    webContents: Fake;
    constructor() {
      const wc: Fake = {
        setWindowOpenHandler() {}, on() {}, once: (name: string, f: Function) => { (once[name] ||= []).push(f); },
        loadFile: (file: string, options: { query: Record<string, string> }) => {
          loaded.push({ file, query: options.query });
          return loadFails ? Promise.reject(new Error("ERR_FILE_NOT_FOUND")) : Promise.resolve();
        },
        isDestroyed: () => false, send: (channel: string, message: SetupMessage) => { assert.equal(channel, "facilitator-setup"); sent.push(message); },
        close: () => { counts.closed++; }, reload() {}, focus: () => { counts.boxFocused++; },
      };
      this.webContents = wc;
      views.push(this);
    }
    setBackgroundColor(colour: string) { colours.push(colour); }
    setBounds() {}
  }
  const electron = {
    WebContentsView, app: { isPackaged: false, getSystemLocale: () => "en-US" },
    ipcMain: { handle: (name: string, f: Function) => handlers.set(name, f), on: (name: string, f: Function) => handlers.set(name, f) },
  };
  class FakeShells {
    constructor(options: Fake) { hooks = options; }
    startSetup(options: Fake) { if (fail) throw new Error(fail); started.push({ how: "setup", options }); return { id: nextId++ }; }
    startPhone(options: Fake) { if (fail) throw new Error(fail); started.push({ how: "phone", options }); return { id: nextId++ }; }
    write() { return true; }
    resize() { return true; }
    end(id: number) { ended.push(id); return Promise.resolve(); }
    endAll() { return Promise.resolve({ ended: 0, left: 0 }); }
    endAllNow() {}
  }
  const modules = {
    electron, "./shells": { Shells: FakeShells }, "./pure/setup": require("../../src/pure/setup"),
    "./pure/window-options": require("../../src/pure/window-options"), "./pure/board-folder": require("../../src/pure/board-folder"),
    "./setup-sign-in": require("../../src/setup-sign-in"),
  };
  const { SetupView } = load("setup-view.js", modules);
  const win: Fake = { on() {}, isDestroyed: () => false, getContentSize: () => [900, 700],
                      contentView: { addChildView: () => { counts.added++; }, removeChildView: () => { counts.removed++; } } };
  const view = new SetupView(win, { folder, version: "0.5.47", log: (line: LogLine) => logs.push(line), onDone: () => { counts.done++; },
                                    openOutside() {}, focusBoard: () => { counts.focused++; } });
  const page = () => views[views.length - 1].webContents;
  const from = (wc: Fake = page()) => ({ sender: wc });
  const call = (channel: string, event: Fake = from(), ...args: unknown[]) => handlers.get("facilitator-setup-" + channel)!(event, ...args);
  const exit = (id: number, code: number, signal = 0) => hooks.onExit(id, code, signal);
  return { view, handlers, loaded, sent, started, ended, logs, counts, colours, call, from, page, exit, views, fire,
           kinds: () => sent.map(m => m.type) };
}

test("how a phone run ends: well is done; every other end, the script's own 3, a failure or Ctrl+C, keeps the box with Try again", () => {
  assert.equal(phoneOutcome(0), "done");
  for (const code of [3, 1, 127, 130, null, undefined]) assert.equal(phoneOutcome(code), "try-again", String(code));
  assert.equal(PHONE_WORDS.done, "Done");
  assert.equal(PHONE_WORDS.wait, "Getting the QR code", "the wait line's words");
  // the installer's own answers are what they were
  assert.deepEqual([0, 3, 4, 1, 130].map(setupOutcome), ["done", "check-again", "sign-in", "try-again", "try-again"]);
  assert.equal(BUTTONS["try-again"], "Try again");
});

test("the phone's box loads the box's page with mode=phone in its query and runs the folder's phone steps, never the installer", async () => {
  const h = harness();
  await h.view.show(true);
  assert.equal(h.loaded.length, 1);
  assert.equal(h.loaded[0].query.mode, "phone");
  assert.equal(h.loaded[0].query.wait, PHONE_WORDS.wait, "the wait line's words are the app's, in the query");
  assert.match(h.loaded[0].file, /setup[\\/]setup\.html$/);
  assert.equal(h.view.facts().phone, true);
  assert.equal("phone" in h.view.facts(), true);
  assert.equal(await h.call("start", h.from(), { cols: 90, rows: 28 }), true);
  assert.equal(h.started.length, 1);
  assert.equal(h.started[0].how, "phone");
  assert.deepEqual(plain(h.started[0].options), { folder: "/board", cols: 90, rows: 28 });
  assert.equal(h.view.facts().running, true);
});

test("the installer's box is as it was: no mode in its query, install.sh, the app's Python, and a good end starts the board", async () => {
  const h = harness();
  await h.view.show();
  assert.equal(h.loaded[0].query.mode, undefined);
  assert.equal(h.loaded[0].query.wait, undefined, "the installer's box has no wait line of the app's");
  await h.call("start", h.from(), { cols: 80, rows: 24 });
  assert.equal(h.started[0].how, "setup");
  assert.match(h.started[0].options.appPython, /python3$/);
  h.exit(h.started[0].options.id ?? 10, 0);
  await new Promise(done => setTimeout(done, 20));
  assert.equal(h.counts.done, 1, "a good end of the installer did not start the board");
  assert.equal("phone" in h.view.facts(), false, "the installer's box says it is the phone's");
  // and it has no Close: a close from the page is not answered
  await h.view.show();
  h.call("close");
  assert.equal(h.counts.focused, 0);
});

test("a run that ends well keeps the box and the code on show with Done, and starts nothing and reports nothing", async () => {
  const h = harness();
  await h.view.show(true);
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  h.exit(10, 0);
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(plain(h.sent.filter(m => m.type !== "data")), [{ type: "clear" }, { type: "finished", button: "Done" }]);
  assert.equal(h.counts.done, 0, "the phone's steps started the board");
  assert.equal(h.counts.removed, 0, "the box went away by itself");
  assert.equal(h.view.facts().shown, true);
  assert.equal(h.view.facts().report, false);
  assert.equal(await h.call("report-preview"), null, "a report can be seen of the phone's steps");
});

test("any other end keeps the box with Try again and no report, and Try again runs the phone's steps again", async () => {
  for (const code of [3, 1, 130]) {
    const h = harness();
    await h.view.show(true);
    await h.call("start", h.from(), { cols: 90, rows: 28 });
    h.exit(10, code);
    assert.deepEqual(plain(h.sent.filter(m => m.type === "stopped")), [{ type: "stopped", button: "Try again", report: false }], "exit " + code);
    assert.equal(h.view.facts().button, "Try again");
    assert.equal(h.view.facts().report, false);
    assert.equal(h.counts.done, 0);
    h.call("again", h.from(), { cols: 80, rows: 24 });
    assert.deepEqual(h.started.map(s => s.how), ["phone", "phone"], "Try again did not run the phone's steps");
    assert.equal(h.view.facts().running, true);
  }
});

test("Close puts the box away at any moment: it ends the steps' shell, gives the board its keys, and leaves nothing to start again", async () => {
  const h = harness();
  await h.view.show(true);
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  const page = h.page();
  h.call("close");
  assert.deepEqual(h.ended, [10], "the shell was not ended");
  assert.equal(h.counts.removed, 1);
  assert.equal(h.counts.closed, 1);
  assert.equal(h.counts.focused, 1);
  assert.equal(h.view.facts().shown, false);
  assert.equal(h.view.facts().running, false);
  assert.equal("phone" in h.view.facts(), false, "the installer's box says it is the phone's");
  // the shell's own exit, told after the box has gone, is no news
  h.exit(10, 1);
  assert.equal(h.counts.done, 0);
  assert.equal(page.isDestroyed(), false);
  // Done is the same press, once the steps have ended
  const done = harness();
  await done.view.show(true);
  await done.call("start", done.from(), { cols: 90, rows: 28 });
  done.exit(10, 0);
  done.call("close");
  assert.deepEqual(done.ended, [], "a shell that had ended was ended again");
  assert.equal(done.counts.removed, 1);
  assert.equal(done.view.facts().shown, false);
});

test("only the box's own page can close it or start it: another sender gets nothing", async () => {
  const h = harness();
  await h.view.show(true);
  const stranger = { sender: {} };
  assert.equal(h.handlers.get("facilitator-setup-close")!(stranger), undefined);
  assert.equal(h.counts.removed, 0);
  await assert.rejects(async () => h.handlers.get("facilitator-setup-start")!(stranger, { cols: 80, rows: 24 }), /only the setup page/);
  assert.equal(h.started.length, 0);
});

test("the box can be opened again after it was put away, and as the installer's box when the phone's is not the one wanted", async () => {
  const h = harness();
  await h.view.show(true);
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  await h.view.show(true);   // one box at a time: a second press while it is up changes nothing
  assert.equal(h.views.length, 1);
  h.call("close");
  await h.view.show(true);
  assert.equal(h.views.length, 2);
  assert.equal(h.loaded[1].query.mode, "phone");
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  assert.deepEqual(h.started.map(s => s.how), ["phone", "phone"]);
  h.call("close");
  await h.view.show();
  assert.equal(h.loaded[2].query.mode, undefined, "the installer's box kept the phone's mode");
  await h.call("start", h.from(), { cols: 80, rows: 24 });
  assert.equal(h.started[2].how, "setup");
});

test("steps that could not start say so in the box with Try again, and are never reported", async () => {
  const h = harness({ fail: "the folder is not there" });
  await h.view.show(true);
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  assert.deepEqual(plain(h.sent.filter(m => m.type === "data")), [{ type: "data", text: "Facilitator could not run the phone setup.\r\n" }]);
  assert.deepEqual(plain(h.sent.filter(m => m.type === "stopped")), [{ type: "stopped", button: "Try again", report: false }]);
  assert.equal(h.view.facts().report, false);
  assert.ok(h.logs.some(l => l.event === "not-started"), "no log line");
});

test("the log says a phone box was shown, started, ended and closed, with the exit and never a word the box showed", async () => {
  const h = harness();
  await h.view.show(true);
  await h.call("start", h.from(), { cols: 90, rows: 28 });
  h.exit(10, 1);
  h.call("close");
  assert.deepEqual(h.logs.map(l => `${l.kind} ${l.event}`),
    ["setup shown", "setup started", "setup phone-ended", "setup phone-closed"]);
  assert.equal(h.logs[0].phone, true);
  assert.equal(h.logs[2].code, 1);
  assert.equal(h.logs[2].outcome, "try-again");
});

// ---- the page and the app's side of the call, as the files hold them -----------------------------

const read = (...file: string[]) => fs.readFileSync(path.join(SRC, ...file), "utf8");

test("the box's page has a Close and the phone's mode, the preload has the call, and the app answers the board's own page alone", () => {
  const html = read("setup", "setup.html");
  assert.match(html, /<div id="action" hidden><button id="again" type="button"><\/button><button id="report" type="button" hidden>Report to developer<\/button><button id="close" type="button" hidden>Close<\/button><\/div>/);
  const page = read("setup", "setup.js");
  assert.match(page, /const phone = query\.get\("mode"\) === "phone";/);
  assert.match(page, /closeButton\.addEventListener\("click", \(\) => \{ leave\(\); \}\)/);
  assert.match(page, /root\.classList\.remove\("in"\);\s*await faded\(root\);\s*bridge\.close\(\);/, "the page is put away only once it has faded out");
  assert.match(page, /message\.type === "finished"/);
  assert.match(read("setup", "setup-preload.js"), /close: \(\) => ipcRenderer\.send\("facilitator-setup-close"\)/);
  const css = read("setup", "setup.css");
  assert.match(css, /#close\[hidden\]\{display:none\}/);
  assert.match(css, /#again\[hidden\]\{display:none\}/);
  const main = read("main.js");
  assert.ok(main.includes('ipcMain.handle("facilitator-phone-setup", (event, confirmed) => (share.fromBoard(event) ? openPhoneSetup(confirmed === true) : "refused"));'));
  // the app opens the box only with a board folder, a live window and a running app, never over another box, and for a phone with no
  // password only once the person has said yes (the board's pop-up), else it answers "ask"
  const start = main.indexOf("function openPhoneSetup(confirmed");
  const body = main.slice(start, main.indexOf("\n  }\n", start));
  assert.match(body, /config\.error \|\| !config\.folder \|\| !win\(\) \|\| win\(\)\.isDestroyed\(\) \|\| quitState !== "running"/);
  assert.match(body, /if \(box\.active\(\)\) return "busy";/);
  assert.match(body, /if \(!confirmed && !phoneIsSetUpHere\(\)\) return "ask";/);
  assert.match(body, /box\.show\(true\)/);
});

test("no name or path of any one Mac is in what this adds", () => {
  for (const file of [["setup-view.js"], ["shells.js"], ["pure", "setup.js"], ["setup", "setup.js"], ["board", "board-preload.js"]]) {
    const text = read(...file);
    assert.doesNotMatch(text, /\/Users\/|asteroidhunter|Facilitator Uno/, file.join("/"));
  }
});

test("the phone's screen is the installer's on the whole window, faded in over the board: its view is clear and laid over the window once the page has read its mode", async () => {
  const phone = harness();
  const shown = phone.view.show(true);
  assert.deepEqual(phone.colours, ["#00000000"], "the view is not clear: the board cannot show through the page as it fades in");
  assert.equal(phone.counts.added, 0, "the view was laid over the board before its page had read its mode, which could draw the page whole for a frame");
  phone.fire("dom-ready");
  assert.equal(phone.counts.added, 1, "the view was not laid over the board once its page was ready");
  phone.fire("dom-ready");
  assert.equal(phone.counts.added, 1, "laid twice");
  await shown;
  await Promise.resolve();
  assert.equal(phone.counts.boxFocused, 1, "the board had the keys; the screen takes them for the questions");
  // the paper is the page's own (setup.css): the stage's, under the logo and the box, from the moment the page has faded in. the
  // first-open screen's page is the same (it fades in over the startup globe), so the rules are every mode's
  const css = fs.readFileSync(path.join(SRC, "setup", "setup.css"), "utf8");
  assert.match(css, /\nhtml\{opacity:0; transition:opacity var\(--fade-ms\) linear\}/);
  assert.match(css, /\nhtml\.in\{opacity:1\}/);
  assert.match(css, /\nhtml, body\{background:transparent\}/);
  assert.match(css, /\n#stage\{[^}]*background:var\(--paper\)\}/);
  // the first-open installer's view is clear too, so the startup globe under it shows through its page as the page fades in and
  // out; it is laid over the window at once, the keys left where they were
  const installer = harness();
  await installer.view.show();
  await Promise.resolve();
  assert.deepEqual(installer.colours, ["#00000000"]);
  assert.equal(installer.counts.added, 1);
  assert.equal(installer.counts.boxFocused, 0, "the first-open installer took the keys");
});

test("a phone's page that does not load is never laid over the board unseen: the box is put away and the board has its keys", async () => {
  const h = harness({ loadFails: true });
  await h.view.show(true);
  await Promise.resolve();
  assert.equal(h.counts.added, 0);
  assert.equal(h.view.facts().shown, false, "a box no one can see stays up, and the button answers busy from then on");
  assert.equal(h.counts.focused, 1);
  // and the next press opens it again
  await h.view.show(true);
  assert.equal(h.views.length, 2);
});

test("a phone is set up when it has its password record: version 1 with a list of sessions, as bridge_auth.configured() reads it", () => {
  const { phoneIsSetUp } = require("../../src/pure/setup");
  assert.equal(phoneIsSetUp(JSON.stringify({ version: 1, sessions: [] })), true);
  assert.equal(phoneIsSetUp(JSON.stringify({ version: 1, salt: "00", password: "00", sessions: [{ id: 1 }], used: {} })), true);
  for (const text of [null, undefined, "", "not json", "null", "[]", JSON.stringify({ version: 2, sessions: [] }), JSON.stringify({ version: 1 }),
                      JSON.stringify({ version: 1, sessions: {} }), JSON.stringify({ sessions: [] })]) {
    assert.equal(phoneIsSetUp(text as string), false, String(text));
  }
});

test("the version under the logo is the board's own, as its home page's label has it, and the app's where the folder has none", async () => {
  const { boardVersionLabel } = require("../../src/pure/setup");
  assert.equal(boardVersionLabel('<span id="npbrandname">Facilitator</span><span id="npversion">v0.5.67</span>'), "0.5.67");
  for (const text of [null, undefined, "", "<span id=\"npversion\"></span>", "<span id=\"npversion\">0.5.67</span>"]) {
    assert.equal(boardVersionLabel(text as string), "", String(text));
  }
  // a board folder whose program was copied in after the app was built (the app is 0.5.47): its label is shown, by the phone's box
  // and the installer's alike
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-phone-version-"));
  try {
    fs.mkdirSync(path.join(folder, "app"));
    fs.writeFileSync(path.join(folder, "app", "index.html"), '<div id="npbrand"><span id="npversion">v0.5.67</span></div>');
    for (const phone of [true, false]) {
      const h = harness({ folder });
      await h.view.show(phone);
      assert.equal(h.loaded[0].query.version, "v0.5.67", phone ? "the phone's box" : "the installer's box");
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  // no program in the folder yet: the app's own
  const h = harness();
  await h.view.show(true);
  assert.equal(h.loaded[0].query.version, "v0.5.47");
});
