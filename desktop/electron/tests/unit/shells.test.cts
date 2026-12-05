// the terminal's shells for real, under plain node with node-pty and nothing of
// electron: the account's login shell in a project folder, with a scratch home and
// only harmless commands (pwd, echo, stty, sleep, exit). it starts where it is told,
// carries none of the app's variables, takes a resize, shows a running job, ends on
// SIGHUP with its job, and closes on exit with status 0
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const pty: typeof import("node-pty") = require("node-pty");
const { Shells }: import("../../ts/shells").Api = require("../../src/shells");

const scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-electron-shells-")));
const home = path.join(scratch, "home");
const project = path.join(scratch, "projects", "alpha lane");
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(home, ".zshrc"), "");
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const output = new Map<number, string>();
const exits = new Map<number, { code: number; signal: number | undefined }>();
const logs: LogLine[] = [];
const shells = new Shells({
  log: line => logs.push(line),
  pty,
  env: { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", USER: os.userInfo().username, LOGNAME: os.userInfo().username,
         FACILITATOR_APP_PROFILE: "/nowhere", FACILITATOR_TEST_PORT: "18811", ELECTRON_RUN_AS_NODE: "1" },
  locale: "en-US",
  version: "0.0.0",
  onData: (id, data) => output.set(id, (output.get(id) || "") + data),
  onExit: (id, code, signal) => exits.set(id, { code, signal }),
});
after(() => shells.endAllNow());

const sleep: (ms: number) => Promise<void> = ms => new Promise(done => setTimeout(done, ms));
async function until<T>(read: () => T, ms = 15000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) throw new Error("timed out");
    await sleep(50);
  }
}
const alive: (pid: number) => boolean = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// a marker the shell prints only once it has run the line, never in the typed echo
const ran = (id: number, n: number) => output.has(id) && output.get(id)!.includes(`done-${n * 7}`);

test("a login shell in the project's folder: pwd, echo, a terminal's variables and none of the app's",
  { timeout: 30000 }, async () => {
    const s = shells.start({ lane: "alpha", folder: project, cols: 100, rows: 30 });
    assert.equal(s.folder, project);
    assert.equal(s.shell, os.userInfo().shell);
    shells.write(s.id, 'pwd; echo "[$FACILITATOR_APP_PROFILE][$FACILITATOR_TEST_PORT][$ELECTRON_RUN_AS_NODE]' +
                       '[$TERM][$COLORTERM][$TERM_PROGRAM][$HOME]"; stty size; echo done-$((1*7))\r');
    await until(() => ran(s.id, 1));
    const text = output.get(s.id)!;
    assert.ok(text.includes(project + "\r\n"), "pwd is the project's folder");
    assert.ok(text.includes(`[][][][xterm-256color][truecolor][Facilitator][${home}]`), text);
    assert.ok(text.includes("30 100"), "the pseudo terminal is 30 rows by 100 columns");
    assert.ok(/^ttys\d+$|^\/dev\/ttys\d+$/.test(shells.list()[0].tty!), "a pseudo terminal of its own");
  });

test("a resize reaches the shell", { timeout: 30000 }, async () => {
  const [s] = shells.list();
  assert.equal(shells.resize(s.id, 132, 41), true);
  assert.equal(shells.resize(s.id, 0, 41), false);
  assert.equal(shells.resize(s.id, 132.5, 41), false);
  shells.write(s.id, "stty size; echo done-$((2*7))\r");
  await until(() => ran(s.id, 2));
  assert.ok(output.get(s.id)!.includes("41 132"));
  assert.deepEqual([shells.list()[0].cols, shells.list()[0].rows], [132, 41]);
});

test("a running job is seen, and ending the shell ends the job with it", { timeout: 30000 }, async () => {
  const [s] = shells.list();
  assert.deepEqual(shells.runningJobs(), []);
  shells.write(s.id, "sleep 120\r");
  const jobs = await until(() => { const j = shells.runningJobs(); return j.length ? j : null; });
  assert.deepEqual(jobs, [{ id: s.id, lane: "alpha", names: ["sleep"] }]);
  const title = await until(() => shells.titles().find(t => t.id === s.id) || null);
  assert.equal(title.process, "sleep");
  const ps: string = require("node:child_process").execFileSync("/bin/ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8" });
  const sleeper = ps.split("\n").map(l => l.trim().split(/\s+/)).find(([, ppid, comm]) => Number(ppid) === s.pid &&
                                                                       /sleep$/.test(comm || ""));
  assert.ok(sleeper, "the sleep under the shell");
  const t0 = Date.now();
  await shells.end(s.id);
  // the shell takes the hangup itself, hangs up its jobs and exits; no SIGKILL
  assert.ok(Date.now() - t0 < 2000, "SIGHUP was enough");
  assert.ok(exits.has(s.id));
  assert.ok(!logs.some(l => l.event === "killed"), "nothing had to be killed");
  assert.ok(logs.some(l => l.event === "exited" && l.id === s.id && l.asked === true));
  assert.equal(alive(s.pid), false, "the shell is gone");
  await until(() => !alive(Number(sleeper[0])), 5000);
  assert.equal(shells.list().length, 0);
});

test("exit ends a shell with status 0; a folder that is not there opens in the home folder",
  { timeout: 30000 }, async () => {
    const s = shells.start({ lane: "gone", folder: path.join(scratch, "not-there"), cols: 80, rows: 24 });
    assert.equal(s.folder, home);
    shells.write(s.id, "pwd; echo done-$((3*7)); exit\r");
    await until(() => exits.get(s.id));
    assert.ok(output.get(s.id)!.includes(home + "\r\n"));
    assert.deepEqual(exits.get(s.id), { code: 0, signal: 0 });
    assert.equal(alive(s.pid), false);
  });

test("ending every shell at once, as quit does, within its deadline", { timeout: 30000 }, async () => {
  const a = shells.start({ lane: "alpha", folder: project });
  const b = shells.start({ lane: "beta", folder: project });
  shells.write(b.id, "sleep 120\r");
  await until(() => shells.runningJobs().length === 1);
  const t0 = Date.now();
  const done = await shells.endAll(Date.now() + 5000);
  assert.deepEqual(done, { ended: 2, left: 0 });
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(alive(a.pid) || alive(b.pid), false);
  assert.deepEqual(await shells.endAll(), { ended: 0, left: 0 });
});

test("the setup runs the folder's install.sh through an interactive login shell, in app mode, in that folder",
  { timeout: 30000 }, async () => {
    // a home whose .zshrc puts a claude on PATH, as a person's does: found only when the
    // shell is a login shell and an interactive one, and the app's own variables are gone
    const setupHome = path.join(scratch, "setup home");
    const board = path.join(scratch, "board folder");
    fs.mkdirSync(path.join(setupHome, "bin"), { recursive: true });
    fs.mkdirSync(board, { recursive: true });
    fs.writeFileSync(path.join(setupHome, ".zshrc"), 'export PATH="$HOME/bin:$PATH"\n');
    fs.writeFileSync(path.join(setupHome, ".bashrc"), 'export PATH="$HOME/bin:$PATH"\n');
    fs.writeFileSync(path.join(setupHome, "bin", "claude"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(board, "install.sh"),
      '#!/usr/bin/env bash\nprintf "[mode=%s][claude=%s][cwd=%s][profile=%s][py=%s]\\n" "$FACILITATOR_INSTALL_FROM_APP" ' +
      '"$(command -v claude)" "$PWD" "$FACILITATOR_APP_PROFILE" "$FACILITATOR_APP_PYTHON"\nread -rsn1 key\nprintf "[key=%s]\\n" "$key"\nexit 3\n');
    const got = new Map<number, string>();
    const ended = new Map<number, number>();
    const setup = new Shells({
      pty,
      env: { HOME: setupHome, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", FACILITATOR_APP_PROFILE: "/nowhere" },
      onData: (id, data) => got.set(id, (got.get(id) || "") + data),
      onExit: (id, code) => ended.set(id, code),
    });
    const s = setup.startSetup({ folder: board, cols: 90, rows: 30, appPython: "/app/python/bin/python3" });
    assert.equal(s.lane, "setup");
    assert.equal(s.folder, board);
    await until(() => (got.get(s.id) || "").includes("[mode="));
    setup.write(s.id, "y");
    await until(() => ended.has(s.id));
    const text = got.get(s.id)!;
    assert.ok(text.includes(`[mode=1][claude=${setupHome}/bin/claude][cwd=${board}][profile=][py=/app/python/bin/python3]`), text);
    assert.ok(text.includes("[key=y]"), "a key reaches the installer");
    assert.equal(ended.get(s.id), 3, "the installer's own exit status is the shell's");
  });

test("the phone's steps run the folder's app/phone-setup.sh the way the installer runs, in app mode and with the person's PATH, and the app's Python is not handed to them",
  { timeout: 30000 }, async () => {
    const phoneHome = path.join(scratch, "phone home");
    const board = path.join(scratch, "phone board");
    fs.mkdirSync(path.join(phoneHome, "bin"), { recursive: true });
    fs.mkdirSync(path.join(board, "app"), { recursive: true });
    fs.writeFileSync(path.join(phoneHome, ".zshrc"), 'export PATH="$HOME/bin:$PATH"\n');
    fs.writeFileSync(path.join(phoneHome, ".bashrc"), 'export PATH="$HOME/bin:$PATH"\n');
    fs.writeFileSync(path.join(phoneHome, "bin", "tailscale"), "#!/bin/sh\n", { mode: 0o755 });
    fs.writeFileSync(path.join(board, "app", "phone-setup.sh"),
      '#!/usr/bin/env bash\nprintf "[mode=%s][tailscale=%s][cwd=%s][profile=%s][py=%s][arg=%s]\\n" "$FACILITATOR_INSTALL_FROM_APP" ' +
      '"$(command -v tailscale)" "$PWD" "$FACILITATOR_APP_PROFILE" "$FACILITATOR_APP_PYTHON" "$0"\nexit 3\n');
    const got = new Map<number, string>();
    const ended = new Map<number, number>();
    const phone = new Shells({
      pty,
      env: { HOME: phoneHome, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", FACILITATOR_APP_PROFILE: "/nowhere" },
      onData: (id, data) => got.set(id, (got.get(id) || "") + data),
      onExit: (id, code) => ended.set(id, code),
    });
    const s = phone.startPhone({ folder: board, cols: 90, rows: 30 });
    assert.equal(s.lane, "phone");
    assert.equal(s.folder, board);
    await until(() => ended.has(s.id));
    const text = got.get(s.id)!;
    assert.ok(text.includes(`[mode=1][tailscale=${phoneHome}/bin/tailscale][cwd=${board}][profile=][py=][arg=${path.join(board, "app", "phone-setup.sh")}]`), text);
    assert.equal(ended.get(s.id), 3, "the script's own exit status is the shell's");
  });

test("a command needs an absolute program and a folder that is there", () => {
  assert.throws(() => shells.startCommand({ argv: ["sh"], cwd: scratch, env: {} }), /absolute/);
  assert.throws(() => shells.startCommand({ argv: [], cwd: scratch, env: {} }), /absolute/);
  assert.throws(() => shells.startCommand({ argv: ["/bin/sh"], cwd: path.join(scratch, "nowhere"), env: {} }));
});
