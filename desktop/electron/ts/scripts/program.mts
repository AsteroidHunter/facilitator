// the board's program as a release build carries it (Resources/board): the files git
// tracks that a board runs from, copied with their modes into one folder, and
// program.json beside them, which lists each file's SHA-256, so the app can tell
// whether the board folder holds this version and check a copy file by file. the
// folder is the shape of a cloned board without data/: no tests, no TypeScript
// sources, nothing the board writes. apart from build.mjs, which runs a build as soon
// as it is loaded, so the unit tests can read the filter
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { WORKTREE } from "./env.mjs";

// the files at the top of the checkout, and the folders taken whole except what
// follows them
export const TOP_FILES = ["facilitator", "facilitator-command", "install.sh", "uninstall.sh", "LICENSE.md",
                          "THIRD-PARTY-NOTICES.md"];
export const TREES = ["app/", ".agents/"];
export const LEFT_OUT = ["app/tests/", "app/ts/"];

// whether a tracked path (relative, with slashes) is part of the board's program
export function isProgramFile(rel: string): boolean {
  if (TOP_FILES.includes(rel)) return true;
  if (LEFT_OUT.some(prefix => rel.startsWith(prefix))) return false;
  return TREES.some(prefix => rel.startsWith(prefix));
}

// the program's files as git tracks them in the checkout, sorted, each with whether
// git keeps it executable. a link has no place in the manifest, so one refuses
export function programFiles(root = WORKTREE): ProgramFile[] {
  const got = spawnSync("git", ["-C", root, "ls-files", "-s", "-z"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (got.status !== 0) throw new Error("git ls-files failed: " + (got.stderr || "").trim());
  const files: ProgramFile[] = [];
  for (const entry of got.stdout.split("\0")) {
    const match = /^(\d{6}) [0-9a-f]+ \d\t(.*)$/s.exec(entry);
    if (!match || !isProgramFile(match[2])) continue;
    if (match[1] === "120000") throw new Error(`the program holds a link, ${match[2]}`);
    files.push({ rel: match[2], executable: match[1] === "100755" });
  }
  return files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

function sha256(buf: Buffer) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

// the program copied from the checkout into dest, modes kept, and dest/program.json:
// {"layout": "app", "version": ..., "files": {path: sha256}}
export function stageProgram(root: string, dest: string, version: string) {
  const files = programFiles(root);
  if (!files.length) throw new Error("git lists no program files in " + root);
  fs.rmSync(dest, { recursive: true, force: true });
  const manifest: Record<string, string> = {};
  for (const { rel, executable } of files) {
    const from = path.join(root, rel);
    if (!fs.existsSync(from)) throw new Error(`git tracks ${rel}, which is not in the checkout`);
    const bytes = fs.readFileSync(from);
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, bytes, { mode: executable ? 0o755 : 0o644 });
    fs.chmodSync(to, executable ? 0o755 : 0o644);
    manifest[rel] = sha256(bytes);
  }
  fs.writeFileSync(path.join(dest, "program.json"),
                   JSON.stringify({ layout: "app", version, files: manifest }, null, 2) + "\n");
  return { files: files.length, executable: files.filter(file => file.executable).length };
}
