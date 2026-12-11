// the Python a release build packs into the app (Resources/python): one
// python-build-standalone build per chip, pinned by file and SHA-256, the board's
// libraries from app/requirements.txt installed into it with their hashes checked,
// and every .py compiled ahead of time so Python never writes into the signed
// bundle. downloads land in .cache/python and are checked before they are used;
// nothing is installed anywhere else. apart from build.mjs, which runs a build as
// soon as it is loaded, so the unit tests can read the pin table
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PROJECT, WORKTREE } from "./env.mjs";

export const PYTHON_MINOR = "3.14";
export const PYTHON_BUILD = "3.14.10";
export const PYTHON_RELEASE = "20261110";
const RELEASE_PAGE = `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON_RELEASE}`;
export const PYTHON_CACHE = path.join(PROJECT, ".cache", "python");
export const UV_CACHE = path.join(PROJECT, ".cache", "uv");
// the board's libraries for each chip: app/requirements.txt, except that the Intel copy
// has its own file, which differs in one library (scripts/requirements-x64.txt says why)
export const REQUIREMENTS: Record<Chip, string> = {
  arm64: path.join(WORKTREE, "app", "requirements.txt"),
  x64: path.join(PROJECT, "scripts", "requirements-x64.txt"),
};
// the tools uv may build a package with (setuptools, for http-ece), each pinned with its
// fingerprints: --require-hashes checks the libraries but not what builds them, so the
// install also demands a listed fingerprint for every build tool (the file says why)
export const BUILD_CONSTRAINTS = path.join(WORKTREE, "app", "build-constraints.txt");
// where uv's own installer puts it when it is not on PATH (app/facilitator, UV_HOME_BINS)
const UV_HOME_BINS = ["~/.local/bin/uv", "~/.cargo/bin/uv"];

function pinned(triple: string, sha256: string): PythonPin {
  const file = `cpython-${PYTHON_BUILD}+${PYTHON_RELEASE}-${triple}-install_only_stripped.tar.gz`;
  return { triple, file, url: `${RELEASE_PAGE}/${encodeURIComponent(file)}`, sha256 };
}

// each SHA-256 is the one in that release's own SHA256SUMS file
export const PINS: Record<Chip, PythonPin> = {
  arm64: pinned("aarch64-apple-darwin", "f15ec3d15460dd66c2eb88639b152cd9040e7d1ece11e38bf89e8f53f0171e02"),
  x64: pinned("x86_64-apple-darwin", "85f8e54798e8e6aa58d2253f013d815c5616343cc0d15cbea882fca78bdfeae2"),
};

export function sha256Of(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function matchesPin(buf: Buffer, pin: PythonPin): boolean {
  return sha256Of(buf) === pin.sha256;
}

function run(cmd: string, args: string[], env?: NodeJS.ProcessEnv) {
  const got = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env });
  return { status: got.status, out: (got.stdout || "") + (got.stderr || "") };
}

// one yes/no from sysctl: 1, or 0 when it says 0 or has no such name (-i makes a missing
// name print nothing and exit 0, as hw.optional.arm64 does on an Intel Mac). a sysctl that
// does not start, exits with an error or prints anything else stops the build: the chip
// is never guessed
function sysctlFlag(name: string): 0 | 1 {
  const got = run("/usr/sbin/sysctl", ["-in", name]);
  const said = got.out.trim();
  if (got.status === 0 && (said === "" || said === "0")) return 0;
  if (got.status === 0 && said === "1") return 1;
  throw new Error(`this Mac's chip could not be read (sysctl ${name} gave no clear answer); try again`);
}

// the chip of this Mac, even when node itself runs translated by Rosetta
export function hostChip(): Chip {
  return sysctlFlag("hw.optional.arm64") === 1 || sysctlFlag("sysctl.proc_translated") === 1 ? "arm64" : "x64";
}

// whether a program for the other chip can run here: only Intel code on Apple silicon,
// through Rosetta, when it is installed
export function canRun(chip: Chip): boolean {
  const host = hostChip();
  if (chip === host) return true;
  return host === "arm64" && run("/usr/bin/arch", ["-x86_64", "/usr/bin/true"]).status === 0;
}

// the uv command the way app/facilitator finds it: PATH first, then uv's own folders
export function findUv(): string | null {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const found = path.join(dir, "uv");
    if (dir && fs.existsSync(found)) return found;
  }
  for (const candidate of UV_HOME_BINS) {
    const found = candidate.replace(/^~/, os.homedir());
    try { fs.accessSync(found, fs.constants.X_OK); return found; } catch (e) { continue; }
  }
  return null;
}

// the pinned archive for a chip, in .cache/python, checked whenever it is used: a file
// already there whose hash differs is fetched again, a download whose hash differs is
// refused and never kept
export async function fetchPython(chip: Chip): Promise<string> {
  const pin = PINS[chip];
  const file = path.join(PYTHON_CACHE, pin.file);
  fs.mkdirSync(PYTHON_CACHE, { recursive: true });
  if (fs.existsSync(file) && matchesPin(fs.readFileSync(file), pin)) return file;
  fs.rmSync(file, { force: true });
  const got = await fetch(pin.url);
  if (!got.ok) throw new Error(`python: ${pin.url} answered ${got.status}`);
  const bytes = Buffer.from(await got.arrayBuffer());
  if (!matchesPin(bytes, pin))
    throw new Error(`python: ${pin.file} has SHA-256 ${sha256Of(bytes)}, the pin says ${pin.sha256}; refused`);
  // written whole under a name of its own and renamed into place, so a build for the other chip that
  // fetches the same archive at the same time never reads half of it
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, bytes);
  fs.renameSync(part, file);
  return file;
}

// the archive unpacked into dest, which holds python/ afterwards; returns that folder
async function unpack(chip: Chip, dest: string): Promise<string> {
  const archive = await fetchPython(chip);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const got = run("/usr/bin/tar", ["-xzf", archive, "-C", dest]);
  if (got.status !== 0) throw new Error("python: tar could not unpack " + PINS[chip].file + ": " + got.out.trim());
  const python = path.join(dest, "python");
  if (!fs.existsSync(path.join(python, "bin", `python${PYTHON_MINOR}`)))
    throw new Error(`python: ${PINS[chip].file} holds no python/bin/python${PYTHON_MINOR}`);
  return python;
}

export const binOf: (python: string) => string = python => path.join(python, "bin", `python${PYTHON_MINOR}`);
export const sitePackagesOf: (python: string) => string =
  python => path.join(python, "lib", `python${PYTHON_MINOR}`, "site-packages");

// the uv arguments that install the board's libraries into target: every file checked
// against the requirements file's hashes, for the chip's own platform, copied (never
// linked) so signing the bundle can never change uv's cache. all are wheels but
// http-ece, which is published as a source file only (pure Python, so the wheel built
// from it is the same on both chips), and the setuptools that builds it is checked
// against BUILD_CONSTRAINTS. runner is a Python that can run on this Mac
export function installArgs(runner: string, target: string, chip: Chip): string[] {
  return ["pip", "install", "--no-config", "--require-hashes", "--require-build-hashes",
          "--build-constraints", BUILD_CONSTRAINTS, "--only-binary", ":all:", "--no-binary", "http-ece",
          "--link-mode", "copy", "--python", runner, "--python-version", PYTHON_MINOR,
          "--python-platform", PINS[chip].triple, "--target", target, "-r", REQUIREMENTS[chip]];
}

// the board's libraries installed into the staged Python (installArgs)
function installPackages(uv: string, runner: string, python: string, chip: Chip) {
  const target = sitePackagesOf(python);
  const got = run(uv, installArgs(runner, target, chip), { ...process.env, UV_CACHE_DIR: UV_CACHE, UV_NO_PROGRESS: "1" });
  if (got.status !== 0) throw new Error("python: uv could not install the board's libraries: " + got.out.trim().slice(-2000));
  // console scripts carry the path of the Python they were installed with
  fs.rmSync(path.join(target, "bin"), { recursive: true, force: true });
  return got.out.trim();
}

// the lipo names of the chips
export const LIPO_ARCH: Record<Chip, string> = { arm64: "arm64", x64: "x86_64" };

// every Mach-O file under a folder (found by its first four bytes, not its name) with
// the chips lipo reports in it, by path relative to the folder
export function machOArchs(dir: string) {
  const found: Map<string, string[]> = new Map();
  const magics = ["cffaedfe", "cefaedfe", "feedfacf", "feedface", "cafebabe", "bebafeca", "cafebabf", "bfbafeca"];
  const walk: (here: string) => void = here => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
      const full = path.join(here, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { walk(full); continue; }
      const fd = fs.openSync(full, "r");
      const head = Buffer.alloc(4);
      const read = fs.readSync(fd, head, 0, 4, 0);
      fs.closeSync(fd);
      if (read < 4 || !magics.includes(head.toString("hex"))) continue;
      const got = run("/usr/bin/lipo", ["-archs", full]);
      found.set(path.relative(dir, full), got.status === 0 ? got.out.trim().split(/\s+/) : []);
    }
  };
  walk(dir);
  return found;
}

// a wheel built for both chips (universal2) keeps only the asked chip's half, so
// the app does not carry code it can never run. returns the files it thinned
function thinToChip(python: string, chip: Chip): string[] {
  const thinned: string[] = [];
  for (const [rel, archs] of machOArchs(python)) {
    if (archs.length < 2 || !archs.includes(LIPO_ARCH[chip])) continue;
    const file = path.join(python, rel);
    const got = run("/usr/bin/lipo", [file, "-thin", LIPO_ARCH[chip], "-output", file + ".thin"]);
    if (got.status !== 0) throw new Error(`python: lipo could not thin ${rel}: ${got.out.trim()}`);
    fs.renameSync(file + ".thin", file);
    fs.chmodSync(file, fs.statSync(file).mode | 0o755);
    thinned.push(rel);
  }
  return thinned;
}

// every .py in the staged Python compiled to a pyc that is never checked against its
// source, so nothing is written next to it later. the embedded paths are cut at the
// staged folder, so the build's own folders are not in the bytecode. runner is this
// Mac's chip's Python: bytecode is the same on both chips
function precompile(runner: string, python: string) {
  const got = run(runner, ["-m", "compileall", "-q", "-f", "-j", "0", "-s", python, "-p", "python",
                           "--invalidation-mode", "unchecked-hash", python]);
  return { status: got.status, out: got.out.trim() };
}

// the fingerprint list of the bundled Python, Resources/python.json beside it: the pinned
// build, the SHA-256 of every file under the folder and the target of every link in it,
// by path relative to the folder. the app copies the Python out of the bundle by this
// list (board-folder.js), as it copies the board's program by program.json. the signing
// step writes it (release.mjs, signPython), since signing rewrites every Mach-O file in
// the folder. a link that leaves the folder, or anything that is not a file, a folder
// or a link, stops the build
export const PYTHON_LIST = "python.json";
export const PYTHON_LIST_VERSION = `${PYTHON_BUILD}+${PYTHON_RELEASE}`;

export function pythonList(python: string): PythonList {
  const files: Record<string, string> = {};
  const links: Record<string, string> = {};
  const walk: (here: string) => void = here => {
    for (const entry of fs.readdirSync(here, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(here, entry.name);
      const rel = path.relative(python, full).split(path.sep).join("/");
      if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(full);
        const lands = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target));
        if (path.posix.isAbsolute(target) || lands === ".." || lands.startsWith("../"))
          throw new Error(`python: ${rel} links to ${target}, outside the Python`);
        links[rel] = target;
      } else if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        files[rel] = sha256Of(fs.readFileSync(full));
      } else {
        throw new Error(`python: ${rel} is not a file, a folder or a link`);
      }
    }
  };
  walk(python);
  if (PYTHON_LIST in files || PYTHON_LIST in links) throw new Error(`python: the Python holds a ${PYTHON_LIST} of its own`);
  return { version: PYTHON_LIST_VERSION, files, links };
}

// the staged Python for a chip: unpacked under staging/python-<chip>/python, libraries
// installed, bytecode compiled. a chip other than this Mac's is built with this Mac's
// copy of the same pinned build (staging/python-tool-<chip>)
export async function stagePython(chip: Chip, staging: string) {
  const python = await unpack(chip, path.join(staging, `python-${chip}`));
  const host = hostChip();
  const runner = host === chip ? python : await unpack(host, path.join(staging, `python-tool-${host}`));
  const uv = findUv();
  if (!uv) throw new Error("uv was not found: install it first, https://docs.astral.sh/uv/");
  const installed = installPackages(uv, binOf(runner), python, chip);
  const thinned = thinToChip(python, chip);
  const compiled = precompile(binOf(runner), python);
  if (compiled.status !== 0) throw new Error("python: compileall failed: " + compiled.out.slice(-2000));
  return { python, runner, build: PYTHON_BUILD, release: PYTHON_RELEASE, uv, requirements: path.relative(PROJECT, REQUIREMENTS[chip]),
           installed: installed.split("\n").slice(-12), thinned, compiled };
}
