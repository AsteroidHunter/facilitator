// the agents are the board's operator's, not the app's: what the app does and does not end. a test build on a fixture
// board, whose guard starts the fixture's operator (the product's own agent_operator, run by the fixture's command) and
// whose app puts its Node in the fixture's data/operator/node at its start. the operator starts each agent's adapter as
// its own child on that copy of Node, and ends them all when it ends (app/tests/test_operator_mac_node.py runs that with
// stand-in agents), so what is checked here is the app's side of it: the operator, and with it every agent it keeps,
// is left running after a SIGKILL of the app, after a quit for a new copy of the app (SIGINFO to the guard, which is
// what `facilitator restart` sends, and what Restart now's quit of its own kind does too: pure/quit-order.js), and
// ends within the app's wait after Quit. the copy of Node is checked for its layout and stamp, and nothing is run
// from the bundle. build the test copy first: `npm --prefix desktop/electron run build:test`. run once, not on re-runs
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { record }: import("./helpers/board_cli.cts").Api = require("./helpers/board_cli.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("lifecycle-agents"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

const APP_QUIT_WAIT_MS = 12000;   // root S3: APP_QUIT_WAIT

// the operator the fixture's guard started: the pid in its lock file, while it is alive
const operatorPid = (info?) => {
  try {
    const pid = Number(fs.readFileSync(path.join(info.board, "data", "operator", "operator.lock"), "utf8").trim());
    return pid > 0 && h.alive(pid) ? pid : 0;
  } catch (e) {
    return 0;
  }
};

function exited(proc?, timeoutMs?) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  return h.orNull(new Promise<any>(resolve => proc.once("exit", (code, signal) => resolve({ code, signal }))), timeoutMs);
}

async function launch(info?) {
  const began = Date.now();
  const app = await h.launchApp(info);
  await h.boardPage(app, info.origin, 60000);
  await h.usable(info, "launch", began, 60000);
  return app;
}

test("the operator, and the agents it keeps, outlive a crash of the app and a quit for a new copy, and end with Quit", { timeout: 300000 },
  async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.agents = {});
    try {
      app = await launch(info);
      // the app put the Node it carries where the operator reads a copy: the pinned release's folder, its stamp the
      // pinned tarball's SHA-256 (agent_operator/fetch.py, node_program), with the program and the licence
      const pin = JSON.parse(fs.readFileSync(path.join(h.TEST_APP, "Contents", "Resources", "node", "pin.json"), "utf8"));
      const copy = path.join(info.board, "data", "operator", "node", "v" + pin.version);
      out.node = { stamp: fs.readFileSync(path.join(copy, "installed-node.sha256"), "utf8").trim(), files: fs.readdirSync(copy).sort() };
      assert.equal(out.node.stamp, pin.tarball_sha256);
      assert.deepEqual(out.node.files, ["LICENSE", "bin", "installed-node.sha256"]);
      assert.ok(fs.statSync(path.join(copy, "bin", "node")).isFile());
      assert.equal(fs.existsSync(path.join(info.board, "data", "operator", "agent-host.sock")), false, "no agent host any more");
      const mac = JSON.parse(fs.readFileSync(path.join(info.board, "data", "operator", "mac.json"), "utf8"));
      assert.deepEqual(Object.keys(mac).sort(), ["board", "key"], "mac.json names no agent host");

      const operator = await h.waitFor(() => operatorPid(info), pid => pid > 0, 60000, 250);
      const server = h.listenerPids(info.port)[0];
      out.started = { operator, server };

      // a crash of the app: the guard reads the end of its input as the app gone and leaves the board and the operator
      process.kill(app.process().pid, "SIGKILL");
      await exited(app.process(), 10000);
      app = null;
      await h.sleep(3000);
      out.crashed = { operator: operatorPid(info), listener: h.listenerPids(info.port) };
      assert.equal(out.crashed.operator, operator, "the operator went with the app");
      assert.deepEqual(out.crashed.listener, [server], "the board went with the app");
      let since = h.logLines(info).length;
      app = await launch(info);
      assert.equal(h.logLines(info).slice(since).find(l => l.kind === "ready" && l.src === "guard").mode, "adopted");
      assert.equal(operatorPid(info), operator, "the next copy found another operator");

      // a quit for a new copy: SIGINFO to the guard asks the app to close and leave the board running (detach)
      since = h.logLines(info).length;
      const guardPid = record(info).guard_pid;
      assert.ok(guardPid, "the record names no guard");
      process.kill(guardPid, "SIGINFO");
      const gone = await exited(app.process(), 30000);
      app = null;
      assert.ok(gone, "the app did not close for a new copy");
      await h.sleep(3000);
      const lines = h.logLines(info).slice(since);
      out.replaced = { operator: operatorPid(info), listener: h.listenerPids(info.port),
                       asked: lines.filter(l => l.kind === "replace-asked" || l.kind === "detached").map(l => l.kind) };
      assert.deepEqual(out.replaced.asked, ["replace-asked", "detached"]);
      assert.equal(out.replaced.operator, operator, "the operator ended with the app that closed for a new copy");
      assert.deepEqual(out.replaced.listener, [server]);
      since = h.logLines(info).length;
      app = await launch(info);
      assert.equal(operatorPid(info), operator);

      // Quit stops the board and the operator, which ends the agents it keeps, inside the app's wait
      const began = Date.now();
      await h.within(app.evaluate(({ app: a }) => { a.quit(); }), 5000, "app.quit").catch(() => {});
      const exit = await exited(app.process(), 20000);
      app = null;
      const took = Date.now() - began;
      out.quit = { exit, ms: took, operator: operatorPid(info), listener: h.listenerPids(info.port) };
      assert.ok(exit, "the app did not exit");
      assert.equal(out.quit.operator, 0, "Quit left the operator running");
      assert.deepEqual(out.quit.listener, []);
      assert.ok(took <= APP_QUIT_WAIT_MS + 5000, `Quit took ${took} ms`);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "lifecycle-agents");
      removeFixture(info);
    }
  });
