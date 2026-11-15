// the Node the board's operator runs each agent's adapter on, put in the board folder at each
// start of the app. the bundle carries the official Node program (Contents/Helpers/node, signed
// by the build) with its licence and its pin beside the app's other resources
// (Contents/Resources/node: LICENSE and pin.json, {version, arch, tarball_sha256}); nothing in
// the bundle is ever run, so the updater can swap the bundle under a running agent. the copy is
// made in data/operator/node/v<version>/ of the board folder, which is exactly where and how
// the operator keeps a paired server's downloaded Node (agent_operator/fetch.py, node_program):
// bin/node, LICENSE and installed-node.sha256, the pinned tarball's SHA-256, written last. the
// operator finds the copy by that stamp alone, so a copy with no stamp is no copy, and an agent
// that started on a copy keeps running on it however many updates swap the bundle: a complete
// copy is never rewritten, and a new Node release gets a folder of its own, which the operator
// tidies away once no agent runs from the old one.
//
// at each start, before the board, the program copy or the operator:
//   1. pin.json is read. a folder for that release holding the stamp with the pinned SHA-256 and a
//      regular bin/node is left as it is
//   2. otherwise data/operator is made (mode 700) when missing, the folder is staged beside it
//      (node/.v<version>-new), the program cloned in (an APFS clone, which takes no further space
//      on a normal Mac disk; a plain copy where the disk cannot clone), the licence copied, the
//      copy's SHA-256 held to the bundle's, the copy run once with --version, which must print
//      v<version>, the stamp written last, and then an incomplete folder moved aside and the staged
//      one into its place
//   3. the socket folder the retired agent host made under the per-user temporary folder
//      (facilitator-<12 hex>/) is removed, once, when it is this account's, mode 700 and holds
//      nothing but its socket
// a failure says so with the board's words for a step (board-folder.js, WORDS.node) and starts no board
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { execFile, execFileSync }: typeof import("node:child_process") = require("node:child_process");
const { WORDS }: import("./board-folder").Api = require("./board-folder");

const STAMP = "installed-node.sha256";      // in a release's folder, written last: the pinned tarball's SHA-256
const RELEASE = /^22\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;
const VERSION_WAIT_MS = 15000;              // the copy's answer to --version
const HOST_FOLDER_PREFIX = "facilitator-";  // the retired host's socket folder: this and 12 digits of a SHA-256
const HOST_SOCKET = "agent-host.sock";

// pin.json as the build writes it, or null when the text is missing or is not that
function parseNodePin(text: string | null): NodeCopyPin | null {
  if (typeof text !== "string") return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!value || typeof value !== "object" || typeof value.version !== "string" || !RELEASE.test(value.version)) return null;
  if ((value.arch !== "arm64" && value.arch !== "x64") || typeof value.tarball_sha256 !== "string" || !SHA256.test(value.tarball_sha256)) return null;
  return { version: value.version, arch: value.arch, tarball_sha256: value.tarball_sha256 };
}

// where a release's copy is: <board folder>/data/operator/node/v<version>
function nodeFolderOf(board: string, version: string): string {
  return path.join(board, "data", "operator", "node", "v" + version);
}

function readOr(file: string): string | null {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

function lexists(file: string): boolean {
  try { fs.lstatSync(file); return true; } catch (e) { return false; }
}

function sha256File(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

// whether a release's folder is a complete copy: the stamp says the pinned tarball's SHA-256 and bin/node is a
// regular file (never a link), which is all the operator counts as a copy (fetch.node_program)
function complete(folder: string, pin: NodeCopyPin): boolean {
  if ((readOr(path.join(folder, STAMP)) || "").trim() !== pin.tarball_sha256) return false;
  try {
    const seen = fs.lstatSync(path.join(folder, "bin", "node"));
    return seen.isFile() && !seen.isSymbolicLink();
  } catch (e) {
    return false;
  }
}

// the program run with --version, in the plainest environment: what it prints, or null
function versionOf(program: string): Promise<string | null> {
  return new Promise(resolve => {
    try {
      execFile(program, ["--version"], { timeout: VERSION_WAIT_MS, env: { PATH: "/usr/bin:/bin" }, windowsHide: true }, (error, stdout) => {
        resolve(error ? null : String(stdout).trim());
      });
    } catch (e) {
      resolve(null);      // a file that cannot be run at all (not a program) is a program that said nothing
    }
  });
}

// macOS's per-user temporary folder, as getconf names it, else node's (TMPDIR)
function userTemp(): string {
  try {
    const named = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8", timeout: 5000 }).trim();
    if (path.isAbsolute(named)) return named;
  } catch (e) { /* not macOS, or getconf did not answer */ }
  return os.tmpdir();
}

// the folder the retired agent host made for this board's socket: in the per-user temporary folder, named after
// the real path of the board's operator folder, as the host worked it out
function hostFolderOf(operator: string, temp: string = userTemp()): string {
  return path.join(temp, HOST_FOLDER_PREFIX + crypto.createHash("sha256").update(fs.realpathSync(operator)).digest("hex").slice(0, 12));
}

// that folder removed, when it is this account's, a real folder, private (mode 700) and holds nothing but its socket;
// true when it was removed. anything else is left, and nothing here ever throws
function removeHostFolder(operator: string, temp?: string): boolean {
  try {
    const dir = hostFolderOf(operator, temp);
    const seen = fs.lstatSync(dir);
    if (!seen.isDirectory() || seen.isSymbolicLink() || (process.getuid && seen.uid !== process.getuid()) || (seen.mode & 0o077) !== 0) return false;
    if (fs.readdirSync(dir).some(name => name !== HOST_SOCKET)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  } catch (e) {
    return false;
  }
}

// the copy made and put in place. throws with the reason; leaves a complete copy that was there as it was
async function installCopy(operator: string, final: string, pin: NodeCopyPin, program: string, licence: string) {
  const room = path.join(operator, "node");
  const staged = path.join(room, `.v${pin.version}-new`);
  const aside = path.join(room, `.v${pin.version}-old`);
  fs.mkdirSync(room, { recursive: true, mode: 0o700 });
  fs.rmSync(staged, { recursive: true, force: true });
  fs.rmSync(aside, { recursive: true, force: true });
  try {
    fs.mkdirSync(path.join(staged, "bin"), { recursive: true });
    const copy = path.join(staged, "bin", "node");
    fs.copyFileSync(program, copy, fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(copy, 0o755);
    fs.copyFileSync(licence, path.join(staged, "LICENSE"));
    if (sha256File(copy) !== sha256File(program)) throw new Error("the copy of Node was not made whole");
    const said = await versionOf(copy);
    if (said !== "v" + pin.version) throw new Error(`the copy of Node did not say v${pin.version}${said ? " but " + said : ""}`);
    const tmp = path.join(staged, STAMP + ".tmp");
    fs.writeFileSync(tmp, pin.tarball_sha256 + "\n");
    fs.renameSync(tmp, path.join(staged, STAMP));
  } catch (error) {
    fs.rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  try {
    if (lexists(final)) fs.renameSync(final, aside);
    fs.renameSync(staged, final);
  } catch (error) {
    if (lexists(aside) && !lexists(final)) { try { fs.renameSync(aside, final); } catch (e) { /* the next start copies again */ } }
    fs.rmSync(staged, { recursive: true, force: true });
    throw error;
  }
  fs.rmSync(aside, { recursive: true, force: true });
}

// puts the bundle's Node where the operator finds it; see the top of this file. never starts anything, and is
// cheap when the copy is complete: one file read and one stat
async function placeNode({ folder, resources, log, temp }: NodeCopyOptions): Promise<NodeCopyResult> {
  const fail = (step: "damaged" | "node", detail: string, code?: string): NodeCopyResult => {
    log({ kind: "node-copy", event: "failed", step, detail, level: "error" });
    return { ok: false, step, text: `${WORDS[step]} ${detail}`, ...(code ? { code } : {}) };
  };
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const pin = parseNodePin(readOr(path.join(resources, "node", "pin.json")));
  if (!pin) return fail("damaged", "Its Node's pin is missing or unreadable.");
  const program = path.join(path.dirname(resources), "Helpers", "node");
  const licence = path.join(resources, "node", "LICENSE");
  if (!fs.existsSync(program) || !fs.existsSync(licence)) return fail("damaged", "Its Node is missing.");
  const operator = path.join(folder, "data", "operator");
  const final = nodeFolderOf(folder, pin.version);
  let placed = false;
  if (!complete(final, pin)) {
    try {
      if (!lexists(path.join(folder, "data"))) fs.mkdirSync(path.join(folder, "data"), { recursive: true, mode: 0o700 });
      if (!lexists(operator)) fs.mkdirSync(operator, { mode: 0o700 });
      await installCopy(operator, final, pin, program, licence);
      placed = true;
    } catch (error) {
      return fail("node", reason(error));
    }
  }
  const hostFolder = removeHostFolder(operator, temp);
  if (placed || hostFolder) log({ kind: "node-copy", event: "ready", version: pin.version, arch: pin.arch, placed, host_folder_removed: hostFolder });
  return { ok: true, placed, version: pin.version, hostFolderRemoved: hostFolder };
}

module.exports = { placeNode, parseNodePin, nodeFolderOf, complete, removeHostFolder, hostFolderOf, STAMP } satisfies Api;
export type Api = { placeNode: typeof placeNode; parseNodePin: typeof parseNodePin; nodeFolderOf: typeof nodeFolderOf; complete: typeof complete; removeHostFolder: typeof removeHostFolder; hostFolderOf: typeof hostFolderOf; STAMP: typeof STAMP };
