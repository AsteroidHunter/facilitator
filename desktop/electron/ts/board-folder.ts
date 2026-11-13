// a release build's board folder: the board's program copied out of the bundle into one
// folder of the app's own, a virtual environment of the bundled Python beside it in
// data/.venv, and the check that the person's setup has run. the bundle is never written
// and never run from, since the board's files and the agents' key live in a folder that
// looks like a cloned one (desktop/electron/README.md). called before the board is
// started, for the release layout only
const fs: typeof import("node:fs") = require("node:fs");
const net: typeof import("node:net") = require("node:net");
const path: typeof import("node:path") = require("node:path");
const crypto: typeof import("node:crypto") = require("node:crypto");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { parseManifest, sameProgram, topLevelEntries, droppedEntries, venvMadeFrom }: import("./pure/board-folder").Api =
  require("./pure/board-folder");
const { parseAnswer, decideMoveAction }: import("./pure/move-check").Api = require("./pure/move-check");

// the file the setup writes when it has run, which the first-open screen fills
const SETUP_MARKER = path.join("data", ".facilitator-app-setup.json");
// the record the move into this folder left (which the move's command writes), and how
// long the check may take
const MOVE_RECORD = path.join("data", ".moved-from.json");
const MOVE_CHECK_MS = 10 * 60 * 1000;
const STOP_WAIT_MS = 60000;
const VENV_WAIT_MS = 120000;
const PROBE_MS = 800;
// the first words of each failure, then the reason; drafts for the person to approve
const WORDS = {
  folder: "Facilitator could not make its board folder.",
  damaged: "This copy of Facilitator is damaged. Download it again.",
  stop: "The board that was running could not be stopped.",
  program: "Facilitator could not put the board's program in place.",
  venv: "Facilitator could not set up the board's Python.",
};
// what a Python started from here must not inherit
const PYTHON_VARS = ["PYTHONHOME", "PYTHONPATH", "PYTHONSTARTUP", "VIRTUAL_ENV", "__PYVENV_LAUNCHER__"];

function readOr(file: string): string | null {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

function lexists(file: string): boolean {
  try { fs.lstatSync(file); return true; } catch (e) { return false; }
}

function sha256(bytes: Buffer): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

// whether two paths are the same place on disk, links resolved; false when either is not there
function samePlace(a: string, b: string): boolean {
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch (e) { return false; }
}

function lastLine(text: string): string {
  const lines = String(text || "").trim().split("\n").map(line => line.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : "";
}

function run(file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number }): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    execFile(file, args, { ...options, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === "number" ? error.code : null) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

// whether anything answers on the loopback port: a plain connect, which asks nothing
function answers(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (value: boolean) => { socket.destroy(); resolve(value); };
    socket.setTimeout(PROBE_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

// the program copied beside the folder's own, every file checked against the manifest
// (the bundle's file before it is written and the copy after), then each top-level entry
// swapped into place and program.json written last, so a copy that stopped half way
// is told from a whole one by that file. data/ is never touched. throws with the reason
function installProgram(folder: string, source: string, manifest: ProgramManifest, manifestText: string, before: ProgramManifest | null) {
  const staging = path.join(folder, ".program-new");
  const aside = path.join(folder, ".program-old");
  fs.rmSync(staging, { recursive: true, force: true });
  fs.rmSync(aside, { recursive: true, force: true });
  try {
    for (const [rel, hash] of Object.entries(manifest.files)) {
      const from = path.join(source, rel);
      const bytes = fs.readFileSync(from);
      if (sha256(bytes) !== hash) throw new Error(`${rel} in the app is not the file the build listed`);
      const to = path.join(staging, rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      fs.chmodSync(to, (fs.statSync(from).mode & 0o777) | 0o200);
      if (sha256(fs.readFileSync(to)) !== hash) throw new Error(`${rel} was not copied whole`);
    }
  } catch (error) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.mkdirSync(aside);
  const moved: string[] = [];
  const placed: string[] = [];
  try {
    const staged = topLevelEntries(manifest);
    for (const entry of [...staged, ...droppedEntries(before, manifest)]) {
      const target = path.join(folder, entry);
      if (lexists(target)) {
        fs.renameSync(target, path.join(aside, entry));
        moved.push(entry);
      }
      if (staged.includes(entry)) {
        fs.renameSync(path.join(staging, entry), target);
        placed.push(entry);
      }
    }
    const tmp = path.join(folder, "program.json.tmp");
    fs.writeFileSync(tmp, manifestText);
    fs.renameSync(tmp, path.join(folder, "program.json"));
  } catch (error) {
    for (const entry of placed) fs.rmSync(path.join(folder, entry), { recursive: true, force: true });
    for (const entry of moved) { try { fs.renameSync(path.join(aside, entry), path.join(folder, entry)); } catch (e) { /* the next launch copies again */ } }
    fs.rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(aside, { recursive: true, force: true });
  fs.rmSync(staging, { recursive: true, force: true });
}

// lays the folder out and leaves it ready to start the board from; never starts it.
//  - the folder and its data/ (mode 0700) are made
//  - when the folder's program differs from the bundle's, a board answering on the port
//    is stopped with the folder's own command, and the program is copied in
//  - data/.venv is made again unless it is a virtual environment of the bundled Python
//  - setupNeeded tells whether the setup has not run yet (its marker is missing)
async function prepareBoardFolder({ folder, resources, port, log, env = process.env, probe = answers }: BoardFolderOptions): Promise<BoardFolderResult> {
  const fail = (step: keyof typeof WORDS, detail: string): BoardFolderResult => {
    log({ kind: "board-folder", event: "failed", step, folder, detail, level: "error" });
    return { ok: false, step, text: `${WORDS[step]} ${detail}` };
  };
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  try {
    fs.mkdirSync(folder, { recursive: true });
    const data = path.join(folder, "data");
    if (!lexists(data)) fs.mkdirSync(data, { mode: 0o700 });
  } catch (error) {
    return fail("folder", `${folder}: ${reason(error)}`);
  }

  const source = path.join(resources, "board");
  const manifestText = readOr(path.join(source, "program.json"));
  const manifest = parseManifest(manifestText);
  if (!manifest || manifestText === null) return fail("damaged", "Its list of program files is missing or unreadable.");
  const present = parseManifest(readOr(path.join(folder, "program.json")));
  let copied = false;
  let stopped = false;
  if (!sameProgram(manifest, present)) {
    const command = path.join(folder, "facilitator-command");
    if (fs.existsSync(command) && await probe(port)) {
      const done = await run(command, ["stop"], { cwd: folder, env, timeout: STOP_WAIT_MS });
      if (done.status !== 0) return fail("stop", lastLine(done.stderr) || lastLine(done.stdout) || `facilitator stop ended with ${done.status}.`);
      stopped = true;
    }
    try {
      installProgram(folder, source, manifest, manifestText, present);
      copied = true;
    } catch (error) {
      return fail("program", reason(error));
    }
  }

  const pythonBin = path.join(resources, "python", "bin");
  const venv = path.join(folder, "data", ".venv");
  const venvPython = path.join(venv, "bin", "python3");
  const madeFrom = () => venvMadeFrom(readOr(path.join(venv, "pyvenv.cfg")), pythonBin, samePlace) && samePlace(venvPython, path.join(pythonBin, "python3"));
  let venvMade = false;
  if (!madeFrom()) {
    fs.rmSync(venv, { recursive: true, force: true });
    const clean: NodeJS.ProcessEnv = { ...env, PYTHONDONTWRITEBYTECODE: "1", PYTHONNOUSERSITE: "1" };
    for (const name of PYTHON_VARS) delete clean[name];
    const done = await run(path.join(pythonBin, "python3"), ["-m", "venv", "--without-pip", "--system-site-packages", venv],
                           { cwd: folder, env: clean, timeout: VENV_WAIT_MS });
    if (done.status !== 0) return fail("venv", lastLine(done.stderr) || lastLine(done.stdout) || `python3 -m venv ended with ${done.status}.`);
    if (!madeFrom()) return fail("venv", "The environment it made does not use the app's Python.");
    venvMade = true;
  }

  const setupNeeded = !fs.existsSync(path.join(folder, SETUP_MARKER));
  log({ kind: "board-folder", event: "ready", folder, version: manifest.version, copied, stopped, venv_made: venvMade, setup_needed: setupNeeded });
  return { ok: true, copied, stopped, venvMade, setupNeeded };
}

// the 7 days after an old cloned folder's board was moved in: at each app start, once the
// folder is ready, `facilitator _move-check` says whether the old folder is still as the
// move left it and its cards are all here. due (7 days of that): the old folder goes to
// the Trash through trash() and the record is deleted. fail: the old folder and its marker
// stay, and the failure is written into the record so the countdown stops for good. every
// start with no record costs one file read. never throws; logs one line
async function checkMoveFrom({ folder, log, trash, env = process.env, now = () => new Date() }: MoveCheckOptions): Promise<MoveCheckResult> {
  const recordFile = path.join(folder, MOVE_RECORD);
  const text = readOr(recordFile);
  if (text === null) return { did: "nothing", why: "no record" };
  let record: MoveRecord | null = null;
  try { record = JSON.parse(text); } catch (e) { record = null; }
  let answer = null;
  if (record && typeof record.old === "string" && !record.failed) {
    const done = await run(path.join(folder, "facilitator-command"), ["_move-check"], { cwd: folder, env, timeout: MOVE_CHECK_MS });
    answer = parseAnswer(done.stdout);
    if (!answer) log({ kind: "move-check", event: "no-answer", status: done.status, detail: lastLine(done.stderr) || lastLine(done.stdout) });
  }
  const action = decideMoveAction(record, answer);
  if (action.do === "trash") {
    try {
      await trash(action.path);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log({ kind: "move-check", event: "trash-failed", old: action.path, detail: reason, level: "error" });
      return { did: "nothing", why: `the old folder could not be moved to the Trash: ${reason}` };
    }
    try { fs.unlinkSync(recordFile); } catch (e) { /* the next start finds no old folder and says so once */ }
    log({ kind: "move-check", event: "trashed", old: action.path });
    return { did: "trashed", path: action.path };
  }
  if (action.do === "stop") {
    const failed = { reason: action.reason, at: now().toISOString() };
    try {
      const tmp = recordFile + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ ...record, failed }, null, 2) + "\n");
      fs.renameSync(tmp, recordFile);
    } catch (e) { /* the check fails the same way next start */ }
    log({ kind: "move-check", event: "failed", old: record && record.old, detail: action.reason, level: "error" });
    return { did: "stopped", reason: action.reason };
  }
  return { did: "nothing", why: action.why };
}

// the look for a board set up earlier, and its move at first open, which stops the old
// board and copies its data/ with every file checked
const FIND_WAIT_MS = 60000;
const MOVE_WAIT_MS = 30 * 60 * 1000;

// the first open of a release build whose setup has not run (no setup marker): a board set
// up earlier, in an older cloned Facilitator this Mac's command and skill links lead to, is
// moved in with no window before the setup window is decided on, so a person who already
// has a board never sees the setup or its questions. the folder's own command looks for it
// (facilitator _old-board, app_move.find_old_clone: developer installs and folders without
// data/state.json are skipped) and moves it with the one moving step the update's move
// uses too (facilitator _move-from), which writes the setup marker. a move that did not end
// well, or a look that failed, comes back with the command's own output, for the setup
// window to show. never throws; logs one line, with no path
async function moveOldBoard({ folder, log, env = process.env }: OldBoardOptions): Promise<OldBoardResult> {
  const command = path.join(folder, "facilitator-command");
  const said = (done: { status: number | null; stdout: string; stderr: string }, words: string) =>
    (done.stderr + "\n" + done.stdout).trim() || `facilitator ${words} ended with ${done.status}.`;
  try {
    const found = await run(command, ["_old-board"], { cwd: folder, env, timeout: FIND_WAIT_MS });
    if (found.status !== 0) {
      log({ kind: "first-open", event: "look-failed", status: found.status, level: "error" });
      return { did: "refused", text: said(found, "_old-board") };
    }
    const old = found.stdout.trim();
    if (!old) {
      log({ kind: "first-open", event: "none" });
      return { did: "none" };
    }
    const moved = await run(command, ["_move-from", old], { cwd: folder, env, timeout: MOVE_WAIT_MS });
    if (moved.status !== 0 || !fs.existsSync(path.join(folder, SETUP_MARKER))) {
      log({ kind: "first-open", event: "refused", status: moved.status, level: "error" });
      return { did: "refused", text: said(moved, "_move-from") };
    }
    log({ kind: "first-open", event: "moved" });
    return { did: "moved" };
  } catch (error) {
    log({ kind: "first-open", event: "unexpected", level: "error" });
    return { did: "refused", text: error instanceof Error ? error.message : String(error) };
  }
}

// installProgram is also Facilitator Uno's copy from a cloned folder (scripts/uno-program.mjs)
module.exports = { prepareBoardFolder, checkMoveFrom, installProgram, moveOldBoard, SETUP_MARKER, MOVE_RECORD, WORDS } satisfies Api;
export type Api = { prepareBoardFolder: typeof prepareBoardFolder; checkMoveFrom: typeof checkMoveFrom; installProgram: typeof installProgram; moveOldBoard: typeof moveOldBoard; SETUP_MARKER: typeof SETUP_MARKER; MOVE_RECORD: typeof MOVE_RECORD; WORDS: typeof WORDS };
