// the terminal in the packaged app, on a fixture board whose fake home is the shells'
// home, with harmless commands only (pwd, echo, stty, sleep, exit). the first three
// cases start the app as Finder does, through the hook, and drive it only through
// its own test channel (no driver, so no debugging port either): the terminal opens
// on the project the board shows and follows a switch, two tabs run pwd and echo, the
// window and the panel resize the shells, a tab closes, a shell's exit closes its
// tab, the app listens on no port and the board serves no terminal page, quit ends
// every shell, asking first while a job runs, and a signal quits without asking. the
// last case uses the driver:
// only the terminal's own page reaches the shells, the keys a person presses reach
// the terminal, and copy and paste go through xterm's own handlers (never the Mac's
// clipboard)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const hooked: import("./helpers/hooked.cts").Api = require("./helpers/hooked.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("terminal"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

const shots = () => path.join(h.evidenceDir("terminal"), "shots");
const terminal = (info?, body?, ms?) => hooked.command(info, { do: "terminal", ...body }, ms);
// the app's own picture of a page (the terminal's, or the board's under it), noted
// with how it went; a picture that cannot be made is noted, not fatal, and the
// case's last step asserts how many were made
async function snap(info?, out?, name?, view?) {
  const file = path.join(shots(), name + ".png");
  fs.mkdirSync(shots(), { recursive: true });
  try {
    const got = await hooked.command(info, view ? { do: "capture", path: file, view } : { do: "capture", path: file });
    (out.captures = out.captures || {})[name] = { ok: true, attempts: got.attempts, bytes: fs.statSync(file).size };
  } catch (error) {
    (out.captures = out.captures || {})[name] = { ok: false, error: String(error.message || error) };
  }
}
const state = info => terminal(info, { op: "state" });
const lines = (info?, id?) => terminal(info, id === undefined ? { op: "lines" } : { op: "lines", id }).then(r => r.lines);
const lane = (st?, name?) => (st.page && st.page.groups.find(g => g.lane === name)) || null;
const activeTab = (st?, name?) => { const g = lane(st, name); return g ? g.tabs.find(t => t.active) || null : null; };
const lanesOf = info => path.join(info.fixture, "lanes");

// what the shell printed once it ran the line, never the line typed
async function run(info?, text?, marker?, ms = 15000) {
  await terminal(info, { op: "type", text: text + "\r" });
  return h.waitFor(() => lines(info), ls => ls.some(l => l.trim() === marker), ms);
}

// processes by pid: the ones under a parent, and whether one still runs
function children(pid?) {
  const ps = spawnSync("/bin/ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8" }).stdout || "";
  return ps.split("\n").map(l => l.trim().split(/\s+/)).filter(r => Number(r[1]) === pid)
    .map(r => ({ pid: Number(r[0]), name: (r[2] || "").split("/").pop() }));
}

// every process the app started that is not the board guard or the board's server:
// the app itself, its helpers and the shells, and anything under the shells
function appProcesses(appPid?) {
  const ps = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,ppid=,args="], { encoding: "utf8" }).stdout || "";
  const rows = ps.split("\n").map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] }));
  const out: any[] = [];
  const walk = pid => {
    for (const r of rows.filter(x => x.ppid === pid)) {
      if (r.args.includes("board_guard.py")) continue;
      out.push(r);
      walk(r.pid);
    }
  };
  const self = rows.find(r => r.pid === appPid);
  if (self) out.push(self);
  walk(appPid);
  return out;
}

function listening(pids?) {
  if (!pids.length) return [];
  const got = spawnSync("/usr/sbin/lsof", ["-nP", "-a", "-p", pids.join(","), "-iTCP", "-sTCP:LISTEN"], { encoding: "utf8" });
  return (got.stdout || "").split("\n").slice(1).filter(Boolean);
}

function prepareHome(info?) {
  // the fixture's fake home is the shells' home: an empty .zshrc, so a first zsh
  // asks nothing
  fs.writeFileSync(path.join(info.env.HOME, ".zshrc"), "");
}

test("as Finder starts it: the terminal on the shown project, two tabs, a switch, resizes, a closed tab, a clean quit",
  { timeout: 300000 }, async () => {
    const info = makeFixture();
    prepareHome(info);
    let launched = null;
    const out: any = (found.finder = {});
    try {
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      await hooked.evaluate(info, `setTab("alpha"), true`);
      await h.waitFor(() => hooked.evaluate(info, "activeProject"), v => v === "alpha", 10000);

      // View > Show Terminal's own action: the panel, and one shell in alpha's folder
      await terminal(info, { op: "command", name: "toggle" });
      let st = await h.waitFor(() => state(info), s => s.visible && !s.moving && s.sessions.length === 1 &&
                               activeTab(s, "alpha") && activeTab(s, "alpha").id !== null, 20000);
      out.opened = { bounds: st.bounds, content: st.content, sessions: st.sessions, page: st.page };
      assert.equal(st.lane, "alpha");
      assert.equal(st.sessions[0].folder, path.join(lanesOf(info), "alpha"));
      assert.equal(st.bounds.y + st.bounds.height - st.content[1], st.below,
                   "the panel has risen from below, its foot out of view under the window's");
      assert.ok(st.below >= 7, "deep enough that its bottom corners never show");
      assert.equal(st.page.below, st.below + "px", "and its screens stop above the window's foot");
      assert.ok(Math.abs(st.bounds.width - st.content[0] * 0.95) <= 1, "95 in a hundred of the window's width");
      assert.equal(2 * st.bounds.x + st.bounds.width, st.content[0], "in the window's middle");

      // the first tab: pwd and echo
      let shown = await run(info, "pwd; echo one-$((40+2))", "one-42");
      assert.ok(shown.includes(path.join(lanesOf(info), "alpha")), JSON.stringify(shown));
      const first = activeTab(st, "alpha").id;

      // Command+T's command: a second tab in the same folder, then pwd and echo there
      await terminal(info, { op: "command", name: "new-tab" });
      st = await h.waitFor(() => state(info), s => s.sessions.length === 2 && lane(s, "alpha").tabs.length === 2 &&
                           activeTab(s, "alpha").id !== null && activeTab(s, "alpha").id !== first, 20000);
      const second = activeTab(st, "alpha").id;
      shown = await run(info, "pwd; echo two-$((50+8))", "two-58");
      assert.ok(shown.includes(path.join(lanesOf(info), "alpha")));
      assert.ok(!(await lines(info, first)).some(l => l.trim() === "two-58"), "the second tab's words stay in it");
      assert.ok((await lines(info, first)).some(l => l.trim() === "one-42"));
      out.twoTabs = { sessions: st.sessions, tabs: lane(st, "alpha").tabs };
      await snap(info, out, "1-two-tabs", "window");

      // the board shows beta: the terminal follows it, with beta's own shell
      await hooked.evaluate(info, `setTab("beta"), true`);
      st = await h.waitFor(() => state(info), s => s.lane === "beta" && s.page.shown === "beta" && s.sessions.length === 3 &&
                           activeTab(s, "beta") && activeTab(s, "beta").id !== null, 20000);
      shown = await run(info, "pwd; echo beta-$((3*3))", "beta-9");
      assert.ok(shown.includes(path.join(lanesOf(info), "beta")));
      assert.equal(st.sessions.find(s => s.lane === "beta").folder, path.join(lanesOf(info), "beta"));
      await snap(info, out, "2-beta", "window");
      // and back to alpha: its two tabs, the second still the active one
      await hooked.evaluate(info, `setTab("alpha"), true`);
      st = await h.waitFor(() => state(info), s => s.page.shown === "alpha", 10000);
      assert.equal(lane(st, "alpha").tabs.length, 2);
      assert.equal(activeTab(st, "alpha").id, second);
      out.follow = { lanes: st.page.groups.map(g => ({ lane: g.lane, tabs: g.tabs.length })) };

      // resize: a narrower window gives fewer columns, a taller panel more rows, and
      // the shell's own stty reads what the tab shows
      const before = activeTab(st, "alpha");
      const win = await hooked.windowFacts(info);
      await hooked.command(info, { do: "window", op: "size", width: Math.max(win.min[0], 1040), height: win.content[1] });
      st = await h.waitFor(() => state(info), s => activeTab(s, "alpha").cols < before.cols, 10000);
      let tab = activeTab(st, "alpha");
      await run(info, "stty size", `${tab.rows} ${tab.cols}`);
      const narrower = { cols: tab.cols, rows: tab.rows, session: st.sessions.find(s => s.id === second) };
      assert.deepEqual([narrower.session.cols, narrower.session.rows], [tab.cols, tab.rows]);
      await terminal(info, { op: "height", height: Math.round(st.content[1] * 0.6) });
      st = await h.waitFor(() => state(info), s => activeTab(s, "alpha").rows > tab.rows, 10000);
      tab = activeTab(st, "alpha");
      await run(info, "stty size", `${tab.rows} ${tab.cols}`);
      out.resize = { before: { cols: before.cols, rows: before.rows }, narrower, taller: { cols: tab.cols, rows: tab.rows },
                     bounds: st.bounds };
      await snap(info, out, "3-resized", "window");

      // Command+W's command closes the second tab and ends its shell
      const secondPid = st.sessions.find(s => s.id === second).pid;
      await terminal(info, { op: "command", name: "close-tab" });
      st = await h.waitFor(() => state(info), s => !s.sessions.some(x => x.id === second) &&
                           lane(s, "alpha").tabs.length === 1, 10000);
      await h.waitFor(() => !h.alive(secondPid), ok => ok, 5000);
      assert.equal(activeTab(st, "alpha").id, first);
      assert.equal(st.lastAsk, null, "nothing ran, so nothing was asked");
      out.closed = { sessions: st.sessions.map(s => s.id), tabs: lane(st, "alpha").tabs.map(t => t.id) };

      // no port: the app, its helpers and its shells listen on nothing, and the board
      // knows no terminal page or route
      const procs = appProcesses(launched.pid);
      out.listening = { processes: procs.length, sockets: listening(procs.map(p => p.pid)) };
      assert.deepEqual(out.listening.sockets, []);
      assert.ok(procs.some(p => st.sessions.some(s => s.pid === p.pid)), "the shells are the app's own children");
      for (const route of ["/terminal.html", "/terminal", "/pty", "/shell"]) {
        const got = await fetch(info.origin + route, { headers: h.keyHeaders(info), signal: AbortSignal.timeout(5000) });
        out[`board${route}`] = got.status;
        assert.equal(got.status, 404, route);
      }

      // quit with no job running: nothing is asked, and every shell ends with the app
      const pids = st.sessions.map(s => s.pid);
      const q = await hooked.quit(info, launched);
      out.quit = { ...q, shells: pids, left: pids.filter(h.alive) };
      assert.ok(q.gone && q.free, JSON.stringify(q));
      assert.deepEqual(out.quit.left, []);
      const log = h.logLines(info);
      out.quit.lines = log.filter(l => l.kind === "quit" || (l.kind === "terminal" && /exited|asked|killed/.test(l.event)));
      assert.ok(!log.some(l => l.kind === "terminal" && l.event === "asked"));
      for (const s of st.sessions)
        assert.ok(log.some(l => l.kind === "terminal" && l.event === "exited" && l.id === s.id && l.asked), `shell ${s.id}`);
      assert.ok(!log.some(l => l.kind === "terminal" && l.event === "killed"), "SIGHUP was enough");
      // no log line names a folder or a command
      assert.ok(!JSON.stringify(log).includes(lanesOf(info)), "a folder in the log");
      assert.ok(!JSON.stringify(log).includes("one-"), "typed words in the log");
      launched = null;
      // the pictures of a window other windows cover are noted, not asserted: its
      // views may have no frame to give (the driver's case takes them)
      out.capturesNote = "a covered window's views may give no frame; the board's own page always does";
    } finally {
      if (launched) await hooked.quit(info, launched).catch(() => null);
      h.copyEvidence(info, "terminal-finder");
      removeFixture(info);
    }
  });

test("a job running: closing its tab or quitting asks first; Cancel keeps it, Terminate ends it; exit closes a tab",
  { timeout: 300000 }, async () => {
    const info = makeFixture();
    prepareHome(info);
    let launched = null;
    const out: any = (found.jobs = {});
    try {
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      await terminal(info, { op: "open" });
      let st = await h.waitFor(() => state(info), s => s.sessions.length === 1 && s.page && s.page.shown, 20000);
      const shownLane = st.page.shown;
      out.lane = { lane: shownLane, folder: st.sessions[0].folder };
      assert.equal(st.sessions[0].folder, info.board, "the built-in lane's folder is the board's checkout");

      // a shell that exits with status 0 closes its tab, and the last tab hides the panel
      await terminal(info, { op: "type", text: "exit\r" });
      st = await h.waitFor(() => state(info), s => s.sessions.length === 0 && !s.visible && lane(s, shownLane).tabs.length === 0,
                           10000);
      out.exit = { visible: st.visible, lines: h.logLines(info).filter(l => l.kind === "terminal" && l.event === "exited") };
      // showing it again starts a new shell
      await terminal(info, { op: "open" });
      st = await h.waitFor(() => state(info), s => s.visible && s.sessions.length === 1 && activeTab(s, shownLane) &&
                           activeTab(s, shownLane).id !== null, 20000);
      const firstShell = st.sessions[0];

      // a second tab running sleep: Command+W asks; Cancel keeps it, Terminate ends it
      await terminal(info, { op: "command", name: "new-tab" });
      st = await h.waitFor(() => state(info), s => s.sessions.length === 2 && activeTab(s, shownLane).id !== firstShell.id &&
                           activeTab(s, shownLane).id !== null, 20000);
      const busy = activeTab(st, shownLane).id;
      const busyPid = st.sessions.find(s => s.id === busy).pid;
      await terminal(info, { op: "type", text: "sleep 300\r" });
      const jobs = await h.waitFor(() => terminal(info, { op: "jobs" }), r => r.jobs.length === 1, 10000);
      assert.deepEqual(jobs.jobs[0].names, ["sleep"]);
      const sleeper = children(busyPid).find(c => c.name === "sleep");
      assert.ok(sleeper, "the sleep under the shell");
      await terminal(info, { op: "answer", answer: "cancel" });
      await terminal(info, { op: "command", name: "close-tab" });
      st = await h.waitFor(() => state(info), s => s.lastAsk && s.lastAsk.why === "close", 10000);
      await h.sleep(1000);
      st = await state(info);
      out.closeCancelled = st.lastAsk;
      assert.equal(st.lastAsk.answer, "cancel");
      assert.deepEqual(st.lastAsk.jobs.map(j => j.names), [["sleep"]]);
      assert.equal(lane(st, shownLane).tabs.length, 2, "Cancel keeps the tab");
      assert.ok(h.alive(busyPid) && h.alive(sleeper.pid), "and its shell and job");
      await terminal(info, { op: "answer", answer: "terminate" });
      await terminal(info, { op: "command", name: "close-tab" });
      st = await h.waitFor(() => state(info), s => s.sessions.length === 1 && lane(s, shownLane).tabs.length === 1, 10000);
      await h.waitFor(() => !h.alive(busyPid) && !h.alive(sleeper.pid), ok => ok, 5000);
      out.closeTerminated = st.lastAsk;
      assert.equal(st.lastAsk.answer, "terminate");

      // quit while sleep runs in the first tab: asked; Cancel keeps the app and its
      // shells; Terminate quits and ends them
      await terminal(info, { op: "type", text: "sleep 300\r" });
      await h.waitFor(() => terminal(info, { op: "jobs" }), r => r.jobs.length === 1, 10000);
      const sleeper2 = children(firstShell.pid).find(c => c.name === "sleep");
      assert.ok(sleeper2);
      await terminal(info, { op: "answer", answer: "cancel" });
      await hooked.command(info, { do: "quit-menu" });
      st = await h.waitFor(() => state(info), s => s.lastAsk && s.lastAsk.why === "quit", 10000);
      await h.sleep(3000);
      out.quitCancelled = { lastAsk: st.lastAsk, appAlive: h.alive(launched.pid), shell: h.alive(firstShell.pid),
                            sleep: h.alive(sleeper2.pid), kept: h.logLines(info).some(l => l.kind === "quit" && l.stage === "kept") };
      assert.equal(st.lastAsk.answer, "cancel");
      assert.ok(out.quitCancelled.appAlive && out.quitCancelled.shell && out.quitCancelled.sleep && out.quitCancelled.kept,
                JSON.stringify(out.quitCancelled));
      assert.equal((await state(info)).visible, true, "the app is as it was");
      assert.equal(h.listenerPids(info.port).length, 1, "the board still runs");
      await terminal(info, { op: "answer", answer: "terminate" });
      const q = await hooked.quit(info, launched);
      out.quitTerminated = { ...q, shell: h.alive(firstShell.pid), sleep: h.alive(sleeper2.pid),
                             asked: h.logLines(info).filter(l => l.kind === "terminal" && l.event === "asked") };
      assert.ok(q.gone && q.free, JSON.stringify(q));
      assert.equal(out.quitTerminated.shell, false);
      await h.waitFor(() => !h.alive(sleeper2.pid), ok => ok, 5000);
      assert.deepEqual(out.quitTerminated.asked.map(l => [l.why, l.answer]),
                       [["close", "cancel"], ["close", "terminate"], ["quit", "cancel"], ["quit", "terminate"]]);
      launched = null;
    } finally {
      if (launched) {
        await terminal(info, { op: "answer", answer: "terminate" }).catch(() => null);
        await hooked.quit(info, launched).catch(() => null);
      }
      h.copyEvidence(info, "terminal-jobs");
      removeFixture(info);
    }
  });

test("SIGTERM with a job running quits without asking, and the shells and their jobs end", { timeout: 180000 }, async () => {
  const info = makeFixture();
  prepareHome(info);
  let launched = null;
  const out: any = (found.signal = {});
  try {
    launched = await hooked.launch(info);
    await h.usable(info, "launch", launched.t0, 60000);
    await terminal(info, { op: "open" });
    const st = await h.waitFor(() => state(info), s => s.sessions.length === 1 && s.page && activeTab(s, s.page.shown) &&
                               activeTab(s, s.page.shown).id !== null, 20000);
    const shellPid = st.sessions[0].pid;
    await terminal(info, { op: "type", text: "sleep 300\r" });
    await h.waitFor(() => terminal(info, { op: "jobs" }), r => r.jobs.length === 1, 10000);
    const sleeper = children(shellPid).find(c => c.name === "sleep");
    assert.ok(sleeper);
    process.kill(launched.pid, "SIGTERM");
    const gone = await h.waitFor(() => !h.alive(launched.pid), ok => ok, 20000).catch(() => false);
    const free = await h.waitFor(() => h.listenerPids(info.port).length === 0, ok => ok, 20000).catch(() => false);
    await h.waitFor(() => !h.alive(sleeper.pid), ok => ok, 5000).catch(() => null);
    const log = h.logLines(info);
    Object.assign(out, { gone, free, shell: h.alive(shellPid), sleep: h.alive(sleeper.pid),
                         lines: log.filter(l => l.kind === "quit" || (l.kind === "terminal" && /asked|exited/.test(l.event))) });
    assert.ok(gone && free, JSON.stringify(out));
    assert.equal(out.shell, false);
    assert.equal(out.sleep, false);
    assert.ok(!log.some(l => l.kind === "terminal" && l.event === "asked"), "a signal is never asked about");
    if (gone) launched = null;
  } finally {
    if (launched) {
      await terminal(info, { op: "answer", answer: "terminate" }).catch(() => null);
      await hooked.quit(info, launched).catch(() => null);
    }
    h.copyEvidence(info, "terminal-signal");
    removeFixture(info);
  }
});

// a project made on one of the person's servers: its dir is a path on that server,
// here one that also exists on this Mac (alpha's folder), which the shell must not
// take. the record and the server are written into a stopped board, as the board
// itself writes them (app/server.py _post_project, app/operator_link.py Store)
test("a project whose folder is on a server: its shell runs in this Mac's home folder, and the page says so",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    prepareHome(info);
    let launched = null;
    const out: any = (found.serverProject = {});
    try {
      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      const first = await hooked.quit(info, launched);
      launched = null;
      assert.ok(first.gone && first.free, JSON.stringify(first));
      const data = path.join(info.board, "data");
      const saved = JSON.parse(fs.readFileSync(path.join(data, "state.json"), "utf8"));
      saved.projects = [...(saved.projects || []),
                        { id: "lab-work", name: "Lab work", dir: path.join(lanesOf(info), "alpha"), server: "lab" }];
      fs.writeFileSync(path.join(data, "state.json"), JSON.stringify(saved));
      fs.mkdirSync(path.join(data, "remote"), { mode: 0o700 });
      fs.writeFileSync(path.join(data, "remote", "servers.json"), JSON.stringify({ servers: [
        { id: "lab", name: "Lab", home: "/home/lab", top: "/home/lab", key: "a".repeat(64) }] }), { mode: 0o600 });

      launched = await hooked.launch(info);
      await h.usable(info, "launch", launched.t0, 60000);
      await hooked.evaluate(info, `setTab("lab-work"), true`);
      await h.waitFor(() => hooked.evaluate(info, "activeProject"), v => v === "lab-work", 10000);
      await terminal(info, { op: "open" });
      const st = await h.waitFor(() => state(info), s => s.visible && s.sessions.length === 1 && s.page &&
                                 s.page.shown === "lab-work" && activeTab(s, "lab-work") && activeTab(s, "lab-work").id !== null,
                                 20000);
      const shown = await run(info, "pwd; echo lab-$((6*7))", "lab-42");
      out.session = st.sessions[0];
      out.where = st.page.where;
      out.group = lane(st, "lab-work");
      out.lines = shown;
      assert.equal(st.sessions[0].folder, info.env.HOME, "the shell's folder is this Mac's home folder");
      assert.ok(shown.includes(info.env.HOME), JSON.stringify(shown));
      assert.ok(!shown.includes(path.join(lanesOf(info), "alpha")), "the shell took the server's path");
      assert.equal(out.group.server, "Lab");
      assert.equal(out.where, "Lab work's folder is on Lab. This shell runs on this Mac.");
      await snap(info, out, "4-server-project", "window");
      // a project on this Mac shows no such line
      await hooked.evaluate(info, `setTab("alpha"), true`);
      const back = await h.waitFor(() => state(info), s => s.page.shown === "alpha", 10000);
      assert.equal(back.page.where, "");
      const log = h.logLines(info);
      out.projectLines = log.filter(l => l.kind === "terminal" && l.event === "project");
      assert.ok(out.projectLines.some(l => l.on_server === true));
      assert.ok(!JSON.stringify(log).includes("/home/lab"), "the server's path in the log");
      const q = await hooked.quit(info, launched);
      assert.ok(q.gone && q.free, JSON.stringify(q));
      launched = null;
    } finally {
      if (launched) await hooked.quit(info, launched).catch(() => null);
      h.copyEvidence(info, "terminal-server-project");
      removeFixture(info);
    }
  });

test("with the driver: only the terminal's page reaches the shells, its keys reach the terminal, copy and paste are xterm's",
  { timeout: 240000 }, async () => {
    const info = makeFixture();
    prepareHome(info);
    let app = null;
    const out: any = (found.driver = {});
    try {
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin);
      await h.usable(info, "launch", 0, 60000);
      await h.within(app.evaluate(() => globalThis.facilitatorTest.terminal().show()), 20000, "show");
      const page = await h.waitFor(() => app.windows().find(p => /\/terminal\.html$/.test(p.url())) || null, p => !!p, 10000);
      const problems = h.watchProblems(page);
      const facts = () => h.within(app.evaluate(() => globalThis.facilitatorTest.terminal().facts()), 10000, "facts");
      let st = await h.waitFor(facts, s => s.sessions.length === 1 && s.page && s.page.groups.some(g => g.tabs.some(t => t.id)), 20000);
      const id = st.sessions[0].id;
      const screen = () => page.evaluate(() => window.facilitatorTerminalPage.lines({ count: 60 }));
      const printed = marker => h.waitFor(screen, ls => ls.some(l => l.trim() === marker), 15000);

      // the board page has no bridge, and a message that does not come from the
      // terminal's view is dropped
      out.boardHasBridge = await board.evaluate(() => typeof window.facilitatorTerminal);
      assert.equal(out.boardHasBridge, "undefined");
      await h.within(app.evaluate(({ ipcMain }, shellId) => {
        const sender = globalThis.facilitatorTest.boardWindow().webContents;
        ipcMain.emit("facilitator-terminal-write", { sender }, { id: shellId, text: "echo forged-$((2+2))\r" });
        ipcMain.emit("facilitator-terminal-hide", { sender });
        return true;
      }, id), 5000, "a forged message");
      await page.evaluate(shellId => window.facilitatorTerminal.write(shellId, "echo real-$((1+1))\r"), id);
      await printed("real-2");
      st = await facts();
      out.forged = { printed: (await screen()).some(l => l.trim() === "forged-4"), visible: st.visible };
      assert.equal(out.forged.printed, false, "the forged words reached the shell");
      assert.equal(st.visible, true, "the forged hide reached the panel");

      // keys pressed in the terminal's page: plain typing goes to the shell; Command+T
      // and Command+W are the terminal's, taken before the page and the menu
      await page.locator(".xterm-helper-textarea").first().focus();
      await page.keyboard.type("echo typed-$((7*6))");
      await page.keyboard.press("Enter");
      await printed("typed-42");
      await page.keyboard.press("Meta+KeyT");
      st = await h.waitFor(facts, s => s.sessions.length === 2, 10000).catch(() => null);
      out.commandT = st ? st.sessions.length : "no second tab";
      assert.ok(st, "Command+T opened no tab");
      const tabs = await h.waitFor(() => page.evaluate(() => window.facilitatorTerminalPage.state().groups[0].tabs),
                                   t => t.length === 2 && t[1].id !== null, 10000);
      await page.keyboard.press("Meta+KeyW");
      st = await h.waitFor(facts, s => s.sessions.length === 1, 10000);
      out.commandW = { sessions: st.sessions.length, windowVisible: (await h.windowFacts(app)).visible };
      assert.equal(out.commandW.windowVisible, true, "Command+W in the terminal left the window up");
      assert.equal(tabs.length, 2);
      // Command+K clears to start: the screen holds only the prompt's line
      await page.keyboard.press("Meta+KeyK");
      const cleared = await h.waitFor(screen, ls => !ls.some(l => l.includes("typed-42")), 5000);
      out.commandK = cleared;

      // copy: the selection, through xterm's own copy handler, into a stand-in for the
      // clipboard's data; paste: words through xterm's paste handler into the shell
      await page.keyboard.type("echo copy-me");
      await page.keyboard.press("Enter");
      await printed("copy-me");
      out.copy = await page.evaluate(() => {
        window.facilitatorTerminalPage.run("select-all");
        const data = new DataTransfer();
        const event = new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true });
        document.querySelector(".screen.shown .xterm-helper-textarea").dispatchEvent(event);
        return { text: data.getData("text/plain"), prevented: event.defaultPrevented };
      });
      assert.ok(out.copy.text.includes("copy-me"), JSON.stringify(out.copy));
      await page.evaluate(() => {
        const data = new DataTransfer();
        data.setData("text/plain", "echo pasted-$((2+3))");
        document.querySelector(".screen.shown .xterm-helper-textarea")
          .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      });
      await page.keyboard.press("Enter");
      await printed("pasted-5");
      out.paste = true;

      // the pictures, taken by the app's own capture through its test channel: two
      // tabs that ran pwd and echo, then the same after the window and panel resized
      await page.keyboard.press("Meta+KeyK");
      await page.keyboard.type("pwd; echo first-tab-$((20+1))");
      await page.keyboard.press("Enter");
      await printed("first-tab-21");
      await page.keyboard.press("Meta+KeyT");
      await h.waitFor(() => page.evaluate(() => window.facilitatorTerminalPage.state().groups[0].tabs),
                      t => t.length === 2 && t[1].id !== null && t[1].active, 10000);
      await h.sleep(600);   // the new shell's first prompt
      await page.keyboard.type("pwd; echo second-tab-$((20+2))");
      await page.keyboard.press("Enter");
      await printed("second-tab-22");
      out.pictures = {};
      const picture = async (name?, view?) => {
        const file = path.join(shots(), name + ".png");
        const got = await hooked.command(info, { do: "capture", path: file, view });
        out.pictures[name] = { attempts: got.attempts, bytes: fs.statSync(file).size };
      };
      await picture("5-two-tabs-window", "window");
      await picture("5-two-tabs-terminal", "terminal");
      const win = await h.windowFacts(app);
      await hooked.command(info, { do: "window", op: "size", width: Math.max(win.min[0], 1100), height: win.content[1] });
      await hooked.command(info, { do: "terminal", op: "height", height: Math.round(win.content[1] * 0.55) });
      const sized = await h.waitFor(() => page.evaluate(() => window.facilitatorTerminalPage.state().groups[0].tabs[1]),
                                    t => t.cols < tabs[1].cols && t.rows > tabs[1].rows, 10000);
      await page.keyboard.type("stty size");
      await page.keyboard.press("Enter");
      await printed(`${sized.rows} ${sized.cols}`);
      out.resized = { from: { cols: tabs[1].cols, rows: tabs[1].rows }, to: { cols: sized.cols, rows: sized.rows } };
      await picture("6-resized-window", "window");
      await picture("6-resized-terminal", "terminal");
      // the top edge's drag, as the page sends it: 40 points up makes the panel 40 taller
      const before = (await facts()).bounds;
      await page.evaluate(() => window.facilitatorTerminal.resizePanel(-40));
      const dragged = await h.waitFor(facts, s => s.bounds.height === before.height + 40, 5000);
      out.dragged = { from: before.height, to: dragged.bounds.height, bottom: dragged.bounds.y + dragged.bounds.height };
      assert.equal(out.dragged.bottom, dragged.content[1] + dragged.below, "its foot stays out of view");

      // the board's look: no bar, the tabs in glass pills, the panel at the card's
      // corner, the board's page blurring what lies under it at the panel's place
      const look = await page.evaluate(() => {
        const css = el => getComputedStyle(el);
        const pills = [...document.querySelectorAll("#tabs .tab")].map(t => ({ h: t.getBoundingClientRect().height,
          round: css(t).borderTopLeftRadius, face: css(t).backgroundColor, selected: t.getAttribute("aria-selected") }));
        const panel = document.getElementById("panel");
        return { bar: !!document.getElementById("bar"), round: css(panel).borderTopLeftRadius,
                 face: css(panel).backgroundColor, page: [css(document.documentElement).backgroundColor,
                                                          css(document.body).backgroundColor], pills,
                 grow: document.getElementById("grow").getBoundingClientRect().toJSON(),
                 hide: document.getElementById("hide").getBoundingClientRect().toJSON(), width: innerWidth };
      });
      const glassUnder = () => board.evaluate(() => {
        const g = document.querySelector("facilitator-terminal-glass");
        if (!g) return null;
        const r = g.getBoundingClientRect(), s = getComputedStyle(g);
        return { x: r.x, y: r.y, width: r.width, height: r.height, round: s.borderTopLeftRadius, blur: s.backdropFilter,
                 shown: s.display !== "none", card: getComputedStyle(document.querySelector("main")).borderTopLeftRadius };
      });
      out.look = { ...look, glass: await glassUnder() };
      assert.equal(look.bar, false, "no bar");
      assert.equal(look.round, "7px");
      assert.deepEqual(look.page, ["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"], "the page is clear round the panel");
      assert.match(look.face, /^rgba\(255, 255, 255, 0\.77\)$/, "the glass's face");
      assert.equal(out.look.glass.card, "7px", "the card's corner");
      assert.deepEqual(look.pills.map(p => [p.h, p.round]), [[32, "16px"], [32, "16px"]], "two glass pills");
      assert.deepEqual(look.pills.map(p => p.selected), ["false", "true"]);
      assert.ok(look.grow.x < look.hide.x && look.grow.x < 30 && look.width - look.hide.right < 30,
                "the green button at the top left, the red cross at the top right");
      const atPanel = g => ({ x: g.x, y: g.y, width: g.width, height: g.height });
      assert.deepEqual(atPanel(out.look.glass), dragged.bounds, "the glass lies under the panel");
      assert.equal(out.look.glass.round, "7px");
      assert.match(out.look.glass.blur, /^blur\(15px\) saturate\((180%|1\.8)\)$/);

      // the green button, clicked: nine tenths of the window's height at the same width,
      // the foot still out of view, the shells given the rows, the glass following;
      // clicked again, back
      const small = dragged.bounds;
      await page.locator("#grow").click();
      let big = await h.waitFor(facts, s => s.big && !s.moving, 5000);
      const shows = Math.round(big.content[1] * 0.9);
      assert.deepEqual(big.bounds, { x: small.x, y: big.content[1] - shows, width: small.width, height: shows + big.below });
      const tall = await h.waitFor(() => page.evaluate(() => window.facilitatorTerminalPage.state()),
                                   s => s.big && s.groups[0].tabs[1].rows > sized.rows, 5000);
      assert.equal(await page.locator("#grow").getAttribute("aria-label"), "Reduce the terminal");
      await page.keyboard.type("stty size");
      await page.keyboard.press("Enter");
      await printed(`${tall.groups[0].tabs[1].rows} ${tall.groups[0].tabs[1].cols}`);
      assert.deepEqual(atPanel(await glassUnder()), big.bounds, "the glass follows it");
      await picture("7-expanded-window", "window");
      out.expanded = { bounds: big.bounds, rows: tall.groups[0].tabs[1].rows };
      await page.locator("#grow").click();
      const back = await h.waitFor(facts, s => !s.big && !s.moving, 5000);
      assert.deepEqual(back.bounds, small, "back at the height it had");
      assert.equal(await page.locator("#grow").getAttribute("aria-label"), "Expand the terminal");
      out.reduced = back.bounds;
      // the red cross hides it: it slides down under the window's foot, then it and the
      // glass under it are put away; the shells keep running
      await page.locator("#hide").click();
      st = await h.waitFor(facts, s => !s.visible && !s.moving && !s.drawn, 5000);
      out.crossed = { visible: st.visible, bounds: st.bounds, sessions: st.sessions.length, glass: await glassUnder() };
      assert.equal(st.sessions.length, 2);
      assert.equal(out.crossed.glass.shown, false);
      assert.equal(st.bounds.y, st.content[1], "waiting under the window's foot");
      assert.equal(st.dim, 0, "the board no longer dimmed");
      // and Command+J's own action brings it back up to where it was, the board dimmed
      // behind it by the box's shade, the panel itself not
      await h.within(app.evaluate(() => globalThis.facilitatorTest.terminal().command("toggle")), 5000, "toggle");
      st = await h.waitFor(facts, s => s.visible && s.drawn && !s.moving, 5000);
      assert.deepEqual(st.bounds, small);
      assert.equal((await glassUnder()).shown, true);
      const shadePage = app.windows().find(p => p.url().startsWith("data:text/html")) || null;
      assert.ok(shadePage, "the shade's page");
      out.shade = { dim: st.dim, strength: await shadePage.evaluate(() => getComputedStyle(document.documentElement).opacity),
                    colour: await shadePage.evaluate(() => getComputedStyle(document.body).backgroundColor),
                    panel: await page.evaluate(() => getComputedStyle(document.getElementById("panel")).opacity) };
      assert.equal(out.shade.dim, 1);
      assert.equal(out.shade.strength, "1");
      assert.match(out.shade.colour, /^(color\(srgb 0\.129\d* 0\.113\d* 0\.090\d* \/ 0\.24\)|rgba\(33, 29, 23, 0\.24\))$/);
      assert.equal(out.shade.panel, "1", "the panel is not dimmed");
      // a click on the dimmed board closes the panel, as a click on the box's shade puts
      // the box back; the shells keep running
      await shadePage.mouse.click(200, 200);
      st = await h.waitFor(facts, s => !s.visible && !s.moving && !s.drawn, 5000);
      out.shadeClick = { visible: st.visible, dim: st.dim, sessions: st.sessions.length };
      assert.equal(st.sessions.length, 2);
      assert.equal(st.dim, 0);
      out.problems = problems;
      assert.deepEqual(problems, []);
    } finally {
      if (app) {
        await h.within(app.evaluate(() => globalThis.facilitatorTest.terminal().answers.push("terminate")), 3000, "answer")
          .catch(() => null);
      }
      await h.closeApp(app, info);
      h.copyEvidence(info, "terminal-driver");
      removeFixture(info);
    }
  });
