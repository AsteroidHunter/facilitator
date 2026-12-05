// fixtures for the electron tests, made and removed through the shared builder
// (desktop/shared/fixtures/make_fixture.py), run with the worktree's own python, the
// one in its data/.venv, as the board's checkout keeps it
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { PROJECT, WORKTREE }: import("./isolation.cts").Api = require("./isolation.cts");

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

// a fixture for a release build: the fixture's ports, home, profile, logs and board data,
// but the board folder is the build's own to lay out, in a folder whose name has a space, as
// the app's Application Support folder does. it holds only data/ with the fixture's
// run.config.json, seed.json and profile.json, and, when setup is true, the marker the first-open
// screen writes. info.board names that folder, and FACILITATOR_APP_CHECKOUT is gone from the
// environment, so nothing of the build's can run from the fixture's finished board
function makeReleaseFixture({ setup = true }: { setup?: boolean } = {}) {
  const info = makeFixture();
  const board = path.join(info.fixture, "Application Support", "board");
  const data = path.join(board, "data");
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  for (const name of ["run.config.json", "seed.json", "profile.json"])
    fs.copyFileSync(path.join(info.board, "data", name), path.join(data, name));
  if (setup) fs.writeFileSync(path.join(data, ".facilitator-app-setup.json"), "{}\n");
  const fixtureBoard = info.board;
  fs.rmSync(fixtureBoard, { recursive: true, force: true });
  info.board = board;
  delete info.env.FACILITATOR_APP_CHECKOUT;
  info.env.FACILITATOR_APP_BOARD = board;
  fs.writeFileSync(info.env_file, JSON.stringify(info.env, null, 2) + "\n");
  return info;
}

// a fixture for a Facilitator Uno build: the fixture's ports, home, logs and board data, in
// a folder laid out as Uno's own is, whose path has a space: <fixture>/Application
// Support/Facilitator Uno is the test profile (standing in for Uno's settings folder, which
// a test profile takes the place of) and its board/ the board folder (FACILITATOR_APP_BOARD,
// honoured only beside a test profile). when setUp is true the board is set up as the
// a move leaves it: this worktree's program copied in by the copy facilitator
// _uno-program runs (scripts/uno-program.mjs, on this node), uno.json naming this worktree,
// and data/ with the fixture's run.config.json, seed.json and profile.json and the setup
// marker. when setUp is false the folder holds no board at all. with appSource, the
// fixture's own checkout, carrying the app's source as a cloned folder does (make_fixture.py
// --app-source), stays as info.checkout and is the folder uno.json names, so the board's
// facilitator restart builds Uno from it, and a test may edit it, as a person's cloned folder
// is; the program is still copied from this worktree, since the copy reads what git tracks
function makeUnoFixture({ setUp = true, appSource = false }: { setUp?: boolean; appSource?: boolean } = {}) {
  const info = makeFixture({ appSource });
  const library = path.join(info.fixture, "Application Support", "Facilitator Uno");
  const board = path.join(library, "board");
  const checkout = appSource ? info.board : WORKTREE;
  fs.mkdirSync(library, { recursive: true, mode: 0o700 });
  if (setUp) {
    fs.mkdirSync(board, { mode: 0o700 });
    fs.writeFileSync(path.join(board, "uno.json"), JSON.stringify({ version: 1, checkout }, null, 2) + "\n");
    const copy = spawnSync(process.execPath, [path.join(PROJECT, "scripts", "uno-program.mjs"), WORKTREE, board],
                           { cwd: board, encoding: "utf8", timeout: 120000 });
    let said = null;
    try { said = JSON.parse((copy.stdout || "").trim().split("\n").pop()); } catch (e) { said = null; }
    if (copy.status !== 0 || !said || said.step !== "copied") throw new Error("the program was not copied: " + (copy.stdout || "") + (copy.stderr || ""));
    const data = path.join(board, "data");
    fs.mkdirSync(data, { mode: 0o700 });
    for (const name of ["run.config.json", "seed.json", "profile.json"])
      fs.copyFileSync(path.join(info.board, "data", name), path.join(data, name));
    fs.writeFileSync(path.join(data, ".facilitator-app-setup.json"), "{}\n");
  }
  if (appSource) info.checkout = info.board;
  else fs.rmSync(info.board, { recursive: true, force: true });
  info.board = board;
  info.profile = library;
  delete info.env.FACILITATOR_APP_CHECKOUT;
  info.env.FACILITATOR_APP_BOARD = board;
  info.env.FACILITATOR_APP_PROFILE = library;
  fs.writeFileSync(info.env_file, JSON.stringify(info.env, null, 2) + "\n");
  return info;
}

module.exports = { makeFixture, makeReleaseFixture, makeUnoFixture, removeFixture, PYTHON } satisfies Api;
export type Api = { makeFixture: typeof makeFixture; makeReleaseFixture: typeof makeReleaseFixture; makeUnoFixture: typeof makeUnoFixture; removeFixture: typeof removeFixture; PYTHON: typeof PYTHON };
