// today's board in the app: what the board learned after the first build and what the
// app had to learn with it. the first case starts the app as Finder does, through
// the hook, and reads it only through its own test channel (no driver attached): the
// board's server started by the app, the home page with the token chart and its
// picture saved through a blob: download, Edit > Find, the magic box's picture,
// sealed page and website in their frames, the phone bridge, the usable clock on the
// home page, no host in the log, and a clean Quit. the rest use the driver: the port
// from the board's own config, a board whose files have not moved, or moved half
// way, a first launch the board wants in full screen, and the onboarding
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawnSync } = require("node:child_process");
const { after, test } = require("node:test");
const h = require("./helpers/app.cjs");
const hooked = require("./helpers/hooked.cjs");
const { makeFixture, removeFixture } = require("./helpers/fixture.cjs");
const boardCards = require("./helpers/cards.cjs");

const owner = h.ownerProfileWatch();
const found = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("today"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// a 48 x 32 picture for the magic box
function png(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([200, x * 5 % 256, y * 7 % 256], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([PNG_SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
                        chunk("IEND", Buffer.alloc(0))]);
}

const listeners = port => h.listenerPids(port);
const processesOf = info => (spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,args="], { encoding: "utf8" }).stdout || "")
  .split("\n").filter(line => line.includes(info.board + "/app/server.py") || line.includes("--checkout " + info.board + " "));

test("as Finder starts it: today's board, the chart's picture, Find, the magic box, the bridge, and a clean quit",
  { timeout: 300000 }, async () => {
    const info = makeFixture();
    let launched = null;
    const out = (found.finder = {});
    const shots = h.evidenceDir("today");
    const downloads = info.env.FACILITATOR_APP_DOWNLOAD_DIR;
    try {
      launched = await hooked.launch(info);
      const usable = await h.usable(info, "launch", launched.t0, 60000);
      out.launch = { usableAfterMs: usable.epoch_ms - launched.t0, ready: h.logLines(info).find(l => l.kind === "ready"),
                     listeners: { board: listeners(info.port), bridge: listeners(info.port + 1) } };
      assert.equal(out.launch.ready.mode, "owned", "the app did not start the board's server itself");
      assert.equal(out.launch.listeners.board.length, 1);
      assert.deepEqual(out.launch.listeners.bridge, out.launch.listeners.board, "one pid on both ports");
      out.window = await hooked.windowFacts(info);
      assert.equal(out.window.visible, true);
      assert.equal(out.window.url, info.origin + "/");
      // the floor: the window's least content size is the board's, capped to the display
      const floor = h.logLines(info).filter(l => l.kind === "floor").pop();
      out.floor = { line: floor, min: out.window.min };
      assert.equal(floor.floor_w, Math.min(1000, floor.work_w));
      await hooked.command(info, { do: "capture", path: path.join(shots, "board.png") });

      // the phone bridge answers on the second port of the pair
      const check = await fetch(`http://127.0.0.1:${info.port + 1}/auth/check`, { signal: AbortSignal.timeout(5000) });
      out.bridge = { status: check.status, body: await check.json() };
      assert.ok("configured" in out.bridge.body, JSON.stringify(out.bridge.body));

      // the home page: open it, reload with it open, and the usable clock still ends,
      // since the home page hides the stage (S5)
      await hooked.evaluate(info, "setHome(true), true");
      await h.waitFor(() => hooked.evaluate(info, `document.body.classList.contains("home")`), on => on === true, 5000);
      const reload = await hooked.command(info, { do: "reload" });
      const again = await h.usable(info, "reload", reload.t, 60000);
      out.home = { usableAfterReloadMs: again.epoch_ms - reload.t,
                   stillHome: await hooked.evaluate(info, `document.body.classList.contains("home")`),
                   usable: await hooked.probe(info, "usable") };
      assert.equal(out.home.stillHome, true, "the reload left the home page");
      assert.equal(out.home.usable, true);
      // the token chart, drawn from the fixture's month of usage
      out.home.chart = await h.waitFor(() => hooked.evaluate(info, `(() => {
        const plot = document.getElementById("homeplot");
        const bars = plot ? plot.querySelectorAll("svg rect, svg path").length : 0;
        return { drawn: !!plot && plot.children.length > 0, marks: bars, save: !!document.querySelector(".tk-save") };
      })()`), c => c.drawn && c.save && c.marks > 0, 15000);
      await h.sleep(800);
      await hooked.command(info, { do: "capture", path: path.join(shots, "home-chart.png") });

      // the chart's download button: a picture painted in the page, handed over as a
      // blob: download, saved in the run's downloads folder; a second one numbered
      for (const round of [1, 2]) {
        await hooked.evaluate(info, `document.querySelector(".tk-save").click(), true`);
        await h.waitFor(() => fs.readdirSync(downloads).filter(n => n.endsWith(".png")).length, n => n >= round, 15000);
        await h.waitFor(() => hooked.evaluate(info, `document.querySelector(".tk-save").dataset.state`),
                        s => s === "idle", 15000).catch(() => null);
      }
      const saved = fs.readdirSync(downloads).sort();
      out.chartDownload = { files: saved.map(name => ({ name, bytes: fs.statSync(path.join(downloads, name)).size,
                              png: fs.readFileSync(path.join(downloads, name)).subarray(0, 8).equals(PNG_SIGNATURE) })),
                            lines: h.logLines(info).filter(l => l.kind === "download"),
                            openLog: h.openLog(info) };
      assert.equal(saved.length, 2, JSON.stringify(saved));
      assert.match(saved[0], /^facilitator-tokens-[a-z]+-\d{4}-\d\d-\d\d \(1\)\.png$/);
      assert.match(saved[1], /^facilitator-tokens-[a-z]+-\d{4}-\d\d-\d\d\.png$/);
      assert.ok(out.chartDownload.files.every(f => f.png && f.bytes > 1000), "a download is not a picture");
      assert.ok(out.chartDownload.lines.some(l => l.scheme === "blob" && l.state === "completed"));
      assert.deepEqual(out.chartDownload.openLog, [], "the picture was handed outside");
      await hooked.evaluate(info, "setHome(false), true");

      // Edit > Find, through the test channel: the field over the board, the count
      out.find = await hooked.command(info, { do: "find", text: "Standing" });
      assert.ok(out.find.matches >= 1 && out.find.open === true, JSON.stringify(out.find));
      await h.sleep(500);
      await hooked.command(info, { do: "capture", path: path.join(shots, "find.png") });
      // the field's own page, a view over the board's, is pictured apart when the
      // engine offers it as a surface of its own
      out.findField = await hooked.command(info, { do: "capture", path: path.join(shots, "find-field.png"), view: "find" })
        .catch(e => ({ notCaptured: String(e.message || e) }));
      out.findText = await hooked.evaluate(info, `!!window.getSelection && String(window.getSelection())`);

      // the magic box: a picture, a sealed page, and a website shown in its frame
      // on the board (the server asks the site first, over the network)
      const made = await h.api(info, "POST", "/create?owner=facilitator", "Magic box card");
      const magic = async (kind, body, title) => {
        const got = await fetch(info.origin + `/magic?box=${encodeURIComponent(made.id)}&kind=${kind}&title=${title}`,
                                { method: "POST", body, signal: AbortSignal.timeout(30000) });
        return { status: got.status, body: await got.json().catch(() => null) };
      };
      const id = JSON.stringify(made.id);
      const drawn = () => hooked.evaluate(info, `(() => {
        const box = document.getElementById("magicbox");
        return { on: !!box && box.classList.contains("on"), img: !!box && !!box.querySelector("img"),
                 frames: box ? [...box.querySelectorAll("iframe")].map(f => f.getAttribute("src") || "srcdoc") : [] };
      })()`);
      const showBox = async (name, ready) => {
        await h.waitFor(() => hooked.evaluate(info, `typeof els !== "undefined" && !!els[${id}]`), ok => ok === true, 15000);
        await hooked.evaluate(info, `select(${id}), true`);
        await h.waitFor(() => hooked.evaluate(info, `!!document.querySelector("#box-" + ${id} + ".sel")`),
                        ok => ok === true, 10000);
        const seen = await h.waitFor(drawn, d => d.on && ready(d), 15000).catch(() => null);
        await h.sleep(1500);
        const facts = await hooked.windowFacts(info);
        await hooked.command(info, { do: "capture", path: path.join(shots, `magic-${name}.png`) });
        return { frames: facts.frames, drawn: seen || await drawn() };
      };
      out.magic = {};
      out.magic.picture = { post: await magic("image", png(48, 32), "picture") };
      out.magic.picture.shown = await showBox("picture", d => d.img);
      assert.equal(out.magic.picture.post.status, 200, JSON.stringify(out.magic.picture.post));
      assert.equal(out.magic.picture.shown.drawn.img, true, "the picture is not in the box");
      out.magic.page = { post: await magic("html", "<h1>A sealed page</h1><p>Drawn in its own frame.</p>", "page") };
      out.magic.page.shown = await showBox("page", d => d.frames.includes("srcdoc"));
      assert.equal(out.magic.page.post.status, 200);
      assert.ok(out.magic.page.shown.drawn.frames.includes("srcdoc"), "the sealed page has no frame");
      out.magic.site = { post: await magic("url", "https://example.com/", "site") };
      if (out.magic.site.post.status === 200 && out.magic.site.post.body && out.magic.site.post.body.shown === "frame") {
        out.magic.site.shown = await showBox("site", d => d.frames.some(u => u.startsWith("https://")));
        out.magic.site.frameLoaded = out.magic.site.shown.frames.some(u => u.startsWith("https://example.com"));
        assert.ok(out.magic.site.shown.drawn.frames.some(u => u.startsWith("https://example.com")), "no website frame");
        assert.equal(out.magic.site.frameLoaded, true, "the website did not load in its frame");
      } else {
        out.magic.site.note = "the board did not frame the site (no network, or the site refused): " +
          JSON.stringify(out.magic.site.post);
      }
      // nothing the boxes did was routed out of the app or denied
      out.magic.openLog = h.openLog(info);
      out.magic.denied = h.logLines(info).filter(l => l.kind === "nav-denied");
      assert.deepEqual(out.magic.openLog, []);
      assert.deepEqual(out.magic.denied, []);

      // no line of the app log names a host (S3), and none carries a path
      const text = JSON.stringify(h.logLines(info));
      out.log = { hostField: h.logLines(info).some(l => "host" in l), example: text.includes("example.com"),
                  fixturePath: text.includes(info.fixture) };
      assert.deepEqual(out.log, { hostField: false, example: false, fixturePath: false });
      out.focus = (await hooked.windowFacts(info)).focusSeen;
      assert.deepEqual(out.focus, { appActive: 0, windowFocus: 0 }, "the app took the focus");

      // the guard looked after the phone link once the board was up (M6): this
      // fixture has no phone password, so there was nothing to put on
      out.bridgeLine = h.logLines(info).find(l => l.kind === "bridge");
      assert.equal(out.bridgeLine && out.bridgeLine.outcome, "not-set-up");
      // the client label: the board names this app's engine from its user agent (C5)
      out.userAgent = await hooked.evaluate(info, `navigator.userAgent`);
      assert.match(out.userAgent, /Electron\//);
      assert.match(out.userAgent, /Chrome\/\d+/);
      // a layout setting changed just before Quit is kept by the board (C13)
      await hooked.evaluate(info, `settingsStore.setItem("bgcolor", "#fbfaf7"), true`);
      // the reply chime's sound starts without a gesture and runs with the window
      // closed (C4): the page's own chimeEnsure, from a script, which is no gesture
      await hooked.command(info, { do: "close-window" });
      out.chime = await hooked.evaluate(info, `(async () => {
        chimeEnsure();
        await new Promise(done => setTimeout(done, 400));
        return { state: chimeCtx ? chimeCtx.state : null, visibility: document.visibilityState };
      })()`);
      assert.equal(out.chime.state, "running", JSON.stringify(out.chime));
    } finally {
      out.quit = await hooked.quit(info, launched);
      await h.sleep(1000);
      out.quit.left = processesOf(info);
      try {
        out.settingsAfterQuit = JSON.parse(fs.readFileSync(path.join(info.board, "data", "settings.json"), "utf8"));
      } catch (e) {
        out.settingsAfterQuit = { error: String(e.message || e) };
      }
      h.copyEvidence(info, "today-finder");
      removeFixture(info);
    }
    assert.deepEqual(out.quit, { answered: true, gone: true, free: true, left: [] }, JSON.stringify(out.quit));
    assert.equal(JSON.stringify(out.settingsAfterQuit).includes("#fbfaf7"), true, JSON.stringify(out.settingsAfterQuit));
  });

test("Edit > Find's field: typing finds, Return and Shift+Return step, Escape closes", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.findField = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    for (const title of ["Findable card one", "Findable card two"])
      await h.api(info, "POST", "/create?owner=facilitator", title);
    await h.waitFor(() => board.evaluate(() => document.body.innerText.includes("Findable card two")), ok => ok, 15000);
    // the menu item's own action, as Edit > Find calls it (the keys go through the
    // macOS menu, which a background run does not drive)
    await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("find").click()), 5000);
    const field = await h.waitFor(() => app.windows().find(p => /\/find\.html(\?|$)/.test(p.url())) || null, p => !!p, 10000);
    await field.waitForLoadState("domcontentloaded");
    const count = () => field.evaluate(() => document.getElementById("count").textContent);
    await field.locator("#text").fill("Findable");
    out.typed = await h.waitFor(count, t => /^1 of \d+$/.test(t), 5000);
    await field.locator("#text").press("Enter");
    out.next = await h.waitFor(count, t => /^2 of \d+$/.test(t), 5000);
    await field.locator("#text").press("Shift+Enter");
    out.previous = await h.waitFor(count, t => /^1 of \d+$/.test(t), 5000);
    await field.locator("#text").fill("no such words anywhere");
    out.none = await h.waitFor(count, t => t === "No matches", 5000);
    // Escape closes the field and its page with it, often before the driver hears
    // back about the key
    await field.locator("#text").press("Escape").catch(e => {
      if (!/closed/.test(String(e.message))) throw e;
    });
    out.closed =await h.waitFor(() => app.evaluate(() => globalThis.facilitatorTest.findBar().isOpen()), o => o === false, 5000);
    out.lines = h.logLines(info).filter(l => l.kind === "window" && /^find-/.test(l.event)).map(l => l.event);
    assert.deepEqual(out.lines, ["find-opened", "find-closed"]);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "today-find-field");
    removeFixture(info);
  }
});

test("with no FACILITATOR_APP_PORT the app takes the board's port from data/run.config.json", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out = (found.configPort = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info, { omit: ["FACILITATOR_APP_PORT"] });
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      out.config = h.logLines(info).find(l => l.kind === "config");
      out.origin = await h.within(app.evaluate(() => globalThis.facilitatorTest.origin()), 5000);
      out.url = board.url();
      assert.equal(out.config.port, info.port);
      assert.equal(out.origin, info.origin);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "today-config-port");
      removeFixture(info);
    }
  });

test("a checkout whose files have not moved into data/ is told to run facilitator update", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out = (found.unmoved = {});
    try {
      fs.renameSync(path.join(info.board, "data"), path.join(info.fixture, "data-aside"));
      fs.writeFileSync(path.join(info.board, "state.json"), "{}\n");
      app = await h.launchApp(info);
      out.view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 20000);
      out.guardPid = await h.within(app.evaluate(() => globalThis.facilitatorTest.guardPid()), 5000);
      assert.equal(out.view.text, `Run facilitator update in ${info.board} first.`);
      assert.equal(out.guardPid, null);
      assert.deepEqual(h.listenerPids(info.port), []);
      await h.capture(app, path.join(h.evidenceDir("today"), "unmoved.png"), true);
    } finally {
      await h.closeApp(app, info);
      // the fixture's own data/ back, so it can be removed
      fs.renameSync(path.join(info.fixture, "data-aside"), path.join(info.board, "data"));
      removeFixture(info);
    }
  });

test("a board half moved into data/ stays down, and the server's own sentence is what the app shows", { timeout: 120000 },
  async () => {
    const info = makeFixture();
    let app;
    const out = (found.halfMoved = {});
    try {
      fs.writeFileSync(path.join(info.board, "state.json"), "{}\n");
      app = await h.launchApp(info);
      out.view = await h.waitFor(() => h.statusView(app), v => v.state === "error" && !!v.text, 40000);
      out.refused = h.logLines(info).find(l => l.kind === "refused");
      assert.equal(out.refused.reason, "server-exited");
      assert.match(out.view.text, /still in their old place/);
      assert.match(out.view.text, /Run facilitator update/);
      assert.match(out.view.text, /The app tries again by itself at /);
      assert.deepEqual(h.listenerPids(info.port), []);
      await h.capture(app, path.join(h.evidenceDir("today"), "half-moved.png"), true);
      // Try again that ends the same way: the server's sentence once, and when it was tried
      const since = h.logLines(info).length;
      await h.statusPage(app).locator("#retry").click();
      await h.waitForLog(info, l => l.kind === "refused", 20000, since);
      out.again = await h.waitFor(() => h.statusView(app), v => v.state === "error" && /Tried again at /.test(v.text || ""),
                                  10000);
      assert.equal(out.again.text.split("still in their old place").length, 2, "the sentence is said more than once");
      assert.match(out.again.text, /Tried again at .+, with the same result\.\n\nThe app tries again by itself at /);
      assert.deepEqual(h.listenerPids(info.port), []);
      await h.capture(app, path.join(h.evidenceDir("today"), "half-moved-again.png"), true);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "today-half-moved");
      removeFixture(info);
    }
  });

test("app_fullscreen: a first launch is to open in full screen, a later one keeps its own place", { timeout: 180000 },
  async () => {
    const info = makeFixture();
    let launched = null;
    const out = (found.firstFullScreen = {});
    try {
      const config = path.join(info.board, "data", "run.config.json");
      fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, "utf8")), app_fullscreen: true }, null, 2));
      // a background run never enters full screen, so the choice is read from the
      // app's own lines: the window shown wanting it, and the step skipped
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      out.first = h.logLines(info).filter(l => l.kind === "window" && ["shown", "full-screen-skipped"].includes(l.event));
      out.firstQuit = await hooked.quit(info, launched);
      launched = null;
      const since = h.logLines(info).length;
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      out.second = h.logLines(info).slice(since)
        .filter(l => l.kind === "window" && ["shown", "full-screen-skipped"].includes(l.event));
      assert.deepEqual(out.first.map(l => [l.event, l.full_screen, l.why]),
                       [["shown", true, undefined], ["full-screen-skipped", undefined, "first-launch"]]);
      assert.deepEqual(out.second.map(l => [l.event, l.full_screen, l.restored]), [["shown", false, true]]);
    } finally {
      out.quit = await hooked.quit(info, launched);
      h.copyEvidence(info, "today-first-full-screen");
      removeFixture(info);
    }
  });

test("a board with no profile opens on its onboarding", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.onboarding = {});
  try {
    fs.unlinkSync(path.join(info.board, "data", "profile.json"));
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    out.frame = await h.waitFor(() => board.evaluate(() =>
      [...document.querySelectorAll("iframe")].map(f => f.getAttribute("src")).find(s => /\/onboarding/.test(s || "")) || null),
      s => !!s, 15000);
    out.loaded = board.frames().map(f => f.url()).filter(u => u.includes("/onboarding"));
    await h.sleep(800);
    await h.capture(app, path.join(h.evidenceDir("today"), "onboarding.png"));
    assert.ok(out.loaded.length >= 1, "the onboarding page did not load in its frame");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "today-onboarding");
    removeFixture(info);
  }
});

// a card's unsent words are kept in the page's own storage as they are typed (v0.2.441,
// v0.2.449), which lives in the app's profile: they come back after Quit and a launch,
// after a reload, and after a force quit, for which chromium's few seconds of batched
// writes are waited out first. a background run never focuses the page, so the words
// are read, never the caret
test("a card's unsent words come back after Quit, a reload, and a force quit", { timeout: 300000 }, async () => {
  const info = makeFixture();
  let app;
  const out = (found.drafts = {});
  const FIRST = "A draft kept across quitting";
  const MORE = " and words typed before a force quit";
  try {
    const open = async trigger => {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, trigger, began, 60000);
      return board;
    };
    let board = await open("launch");
    const id = (await h.api(info, "GET", "/state")).boxes.find(b => b.title === "Alpha standing card").id;
    const words = async page => {
      await boardCards.pick(page, id);
      return h.within(page.evaluate(cardId => els[cardId].field.text(), id), 5000, "the row's words");
    };
    await boardCards.pick(board, id);
    await board.evaluate(cardId => els[cardId].ta.focus(), id);
    await board.keyboard.type(FIRST);
    await h.sleep(1000);
    const first = app.process().pid;
    await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
    await h.waitFor(() => !h.alive(first), ok => ok, 20000);
    app = null;

    board = await open("launch");
    out.afterQuit = await h.waitFor(() => words(board), w => w.includes(FIRST), 10000).catch(e => e.message);
    const t = Date.now();
    await board.reload();
    await h.usable(info, "reload", t, 30000);
    out.afterReload = await h.waitFor(() => words(board), w => w.includes(FIRST), 10000).catch(e => e.message);

    await board.evaluate(cardId => els[cardId].ta.focus(), id);
    await board.evaluate(cardId => {
      const v = ComposeFormat.fieldOf(els[cardId].ta)?.view;
      if (v) v.dispatch({ selection: { anchor: v.state.doc.length } });
      else els[cardId].ta.setSelectionRange(els[cardId].ta.value.length, els[cardId].ta.value.length);
    }, id);
    await board.keyboard.type(MORE);
    await h.sleep(6000);
    const killed = app.process().pid;
    process.kill(killed, "SIGKILL");
    await h.waitFor(() => !h.alive(killed), ok => ok, 10000);
    app = null;
    // the board the dead app left keeps running, and the next launch adopts it
    const since = h.logLines(info).length;
    board = await open("launch");
    out.adopted = (h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard") || {}).mode;
    const after = await h.waitFor(() => words(board), w => w.includes(FIRST), 10000).catch(e => e.message);
    out.afterForceQuit = after;
    out.forceQuitKeptAll = typeof after === "string" && after.includes(FIRST + MORE);
    if (!out.forceQuitKeptAll) out.forceQuitLost = MORE.length - (after.length - after.indexOf(FIRST) - FIRST.length);
    assert.ok(String(out.afterQuit).includes(FIRST), "the draft was lost at Quit: " + out.afterQuit);
    assert.ok(String(out.afterReload).includes(FIRST), "the draft was lost at a reload: " + out.afterReload);
    assert.ok(String(after).includes(FIRST), "the draft was lost at a force quit: " + after);
    assert.equal(out.forceQuitKeptAll, true, "the last words before the force quit were lost");
    assert.equal(out.adopted, "adopted", "the board the force quit left was not adopted");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "today-drafts");
    removeFixture(info);
  }
});
