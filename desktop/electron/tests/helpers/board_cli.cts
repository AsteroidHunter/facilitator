// the fixture board's own cli for the driver tests (tests/helpers/cli_board.py), run
// with the fixture's environment, and the record the app's guard keeps for it
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawn }: typeof import("node:child_process") = require("node:child_process");

const HELPER = path.join(__dirname, "cli_board.py");

// the uv on this run's PATH, which the Uno build a swap verb runs needs; "" when none
const UV = (process.env.PATH || "").split(path.delimiter).map(dir => path.join(dir, "uv"))
  .find(file => path.isAbsolute(file) && fs.existsSync(file)) || "";

// one verb: its exit status, the lines it printed, and the JSON of its last line.
// envFile names another environment than the fixture's own (a board on another pair)
function cli(info?, verb?, envFile = info.env_file) {
  const env = { ...JSON.parse(fs.readFileSync(envFile, "utf8")), FACILITATOR_TEST_NODE: process.execPath,
                FACILITATOR_TEST_UV: UV };
  const child = spawn(path.join(info.board, "data", ".venv", "bin", "python3"), [HELPER, verb, envFile],
                      { cwd: info.board, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", d => { out += d; });
  child.stderr.on("data", d => { err += d; });
  const done = new Promise<any>(resolve => child.on("exit", status => {
    const lines = out.trim().split("\n");
    let value = null;
    try { value = JSON.parse(lines[lines.length - 1]); } catch (e) { value = null; }
    resolve({ status, value, said: lines.slice(0, -1), err: err.slice(-2000) });
  }));
  return { child, done };
}

// data/desktop-app.json, or null
function record(info?) {
  try { return JSON.parse(fs.readFileSync(path.join(info.board, "data", "desktop-app.json"), "utf8")); } catch (e) { return null; }
}

// the fixture's environment with some variables changed, written beside it
function envWith(info?, name?, changes?) {
  const env = { ...info.env, ...changes };
  for (const [k, v] of Object.entries(changes)) if (v === undefined) delete env[k];
  const file = path.join(info.fixture, name);
  fs.writeFileSync(file, JSON.stringify(env, null, 2) + "\n");
  return file;
}

module.exports = { cli, record, envWith } satisfies Api;
export type Api = { cli: typeof cli; record: typeof record; envWith: typeof envWith };
