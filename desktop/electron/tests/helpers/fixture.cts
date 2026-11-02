// fixtures for the electron tests, made and removed through the shared builder
// (desktop/shared/fixtures/make_fixture.py), run with the worktree's own python, the
// one in its data/.venv, as the board's checkout keeps it
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { WORKTREE }: import("./isolation.cts").Api = require("./isolation.cts");

const PYTHON = path.join(WORKTREE, "data", ".venv", "bin", "python3");
const BUILDER = path.join(WORKTREE, "desktop", "shared", "fixtures", "make_fixture.py");

function run(args?) {
  const done = spawnSync(PYTHON, [BUILDER, ...args], { cwd: WORKTREE, encoding: "utf8", timeout: 600000 });
  const lines = (done.stdout || "").trim().split("\n").filter(Boolean);
  let out = null;
  try { out = JSON.parse(lines[lines.length - 1]); } catch (e) { out = null; }
  if (done.status !== 0 || !out || out.error)
    throw new Error("make_fixture " + args.join(" ") + ": " + ((out && out.error) || done.stderr || "failed"));
  return out;
}

// every fixture made and removed is noted in the evidence folder, so any left
// behind by a run that died can be found without reading the temporary folder
const LEDGER = path.join(process.env.FACILITATOR_EVIDENCE_DIR ||
  path.join(WORKTREE, "..", "facilitator-internal", "desktop-electron-evidence"),
  "runs", "fixtures-ledger.jsonl");

function note(event?, info?) {
  try {
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    fs.appendFileSync(LEDGER, JSON.stringify({ t: new Date().toISOString(), event, fixture: info.fixture,
                                               port: info.port }) + "\n");
  } catch (e) { /* the ledger is a convenience */ }
}

function makeFixture({ judging = false, port, appSource = false }: { judging?: boolean; port?: number; appSource?: boolean } = {}) {
  const info = run(judging ? ["--judging"]
                           : [...(port ? ["--port", String(port)] : []), ...(appSource ? ["--app-source"] : [])]);
  info.env = JSON.parse(fs.readFileSync(info.env_file, "utf8"));
  info.origin = `http://127.0.0.1:${info.port}`;
  note("made", info);
  return info;
}

function removeFixture(info?) {
  const out = run(["--remove", info.fixture]);
  note("removed", info);
  return out;
}

module.exports = { makeFixture, removeFixture, PYTHON } satisfies Api;
export type Api = { makeFixture: typeof makeFixture; removeFixture: typeof removeFixture; PYTHON: typeof PYTHON };
