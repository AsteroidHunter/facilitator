// `facilitator status` says "never" for a lane the board has never heard from,
// and `facilitator --help` / `-h` print the command's usage and stop instead of
// meaning `run`. Driven in-process: cmd_run, the board's answer, Popen and the
// browser launcher are stand-ins, so no server starts and no window opens.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, realpath, rm, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");
const { appFolder, dataOf }: import("./fixture-auth.cts").Api = require("./fixture-auth.cts");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
let fixtureDir: string;
let cliPath: string;

before(async () => {
  fixtureDir = await realpath(appFolder("facilitator-cli-status-help-"));
  cliPath = path.join(fixtureDir, "facilitator");
  await copyFile(path.join(ROOT, "facilitator"), cliPath);
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(path.dirname(cliPath), "data_folder.py"));
  await writeFile(path.join(dataOf(fixtureDir), "run.config.json"), JSON.stringify({ port: 8899, lanes: [] }));
});

after(async () => {
  if (fixtureDir) await rm(path.dirname(fixtureDir), { recursive: true, force: true });
});

async function drive(argv: string[], state?: object) {
  const { stdout, stderr, code } = await execFileAsync("python3", ["-c", [
    "import importlib.machinery, importlib.util, json, subprocess, sys, types",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(cliPath)})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
    "CALLS = []",
    "def nope(*a, **k):",
    "    CALLS.append('process')",
    "    return types.SimpleNamespace(returncode=0, stdout='', stderr='')",
    "cli.subprocess = types.SimpleNamespace(run=nope, Popen=nope, DEVNULL=subprocess.DEVNULL,",
    "    STDOUT=subprocess.STDOUT, PIPE=subprocess.PIPE, SubprocessError=subprocess.SubprocessError)",
    "cli.cmd_run = lambda args: CALLS.append('run')",
    "cli.board_window = lambda *a, **k: CALLS.append('window')",
    `STATE = json.loads(${JSON.stringify(JSON.stringify(state || {}))})`,
    "cli.state = lambda port, timeout=2: STATE",
    `sys.argv = ["facilitator"] + ${JSON.stringify(argv)}`,
    "cli.main()",
    "sys.stdout.flush()",
    "print('CALLS ' + json.dumps(CALLS))",
  ].join("\n")], { cwd: fixtureDir, env: { ...process.env, FACILITATOR_LOG_DIR: path.join(fixtureDir, "logs") } })
    .then(done => ({ code: 0, ...done }), error => error);
  const out = String(stdout);
  const at = out.lastIndexOf("CALLS ");
  return { code, stderr, said: at === -1 ? out : out.slice(0, at),
           calls: at === -1 ? null : JSON.parse(out.slice(at + 6)) };
}

test("status says never for a lane the board has never heard from", async () => {
  const done = await drive(["status"], {
    boxes: [], queued: 0, busy: {},
    listening: { facilitator: false, example: false },
    listenerGap: { facilitator: 1793500000, example: 720 },
  });
  assert.equal(done.said.trim(),
    "server up, 0 boxes, 0 queued | facilitator: last heard never, example: last heard 12m ago", done.stderr);
});

for (const flag of ["--help", "-h"]) {
  test(`${flag} prints the usage and does not run the board`, async () => {
    const done = await drive([flag]);
    assert.equal(done.code, 0, done.stderr);
    assert.match(done.said, /^facilitator: board CLI\./);
    assert.deepEqual(done.calls, []);
  });
}
