// the board's program as a release build carries it (Resources/board): the files git
// tracks that a board runs from, copied with their modes into one folder, and
// program.json beside them, which lists each file's SHA-256, so the app can tell
// whether the board folder holds this version and check a copy file by file. the
// folder is the shape of a cloned board without data/: no tests, no TypeScript
// sources, nothing the board writes. apart from build.mjs, which runs a build as soon
// as it is loaded, so the unit tests can read the filter. Facilitator Uno's copy
// (uno-program.mjs) lists the program with the same programManifest
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { WORKTREE } from "./env.mjs";

// the files at the top of the checkout, and the folders taken whole except what
// follows them. docs/ is taken for the help pages the agent skill sends a person to
// (.agents/skills/facilitator/SKILL.md reads docs/README.md in the board folder); the
// pages link only to each other, and docs/images/ serves only the README and the
// changelog on GitHub
export const TOP_FILES = ["facilitator", "facilitator-command", "install.sh", "uninstall.sh", "LICENSE.md",
                          "THIRD-PARTY-NOTICES.md"];
export const TREES = ["app/", ".agents/", "docs/"];
export const LEFT_OUT = ["app/tests/", "app/ts/", "docs/images/"];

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

// the board's version in a checkout: the label on its home page (app/index.html), as
// the build reads it
export function boardVersion(root: string): string {
  const label = /id="npversion">v([0-9]+\.[0-9]+\.[0-9]+)</.exec(
    fs.readFileSync(path.join(root, "app", "index.html"), "utf8"));
  if (!label) throw new Error("app/index.html carries no version label");
  return label[1];
}

// the checkout's program as program.json lists it, {"layout": "app", "version": ...,
// "files": {path: sha256}}, each file hashed as it is in the checkout; copies and
// writes nothing
export function programManifest(root: string, version: string, files: ProgramFile[] = programFiles(root)): ProgramList {
  if (!files.length) throw new Error("git lists no program files in " + root);
  const listed: Record<string, string> = {};
  for (const { rel } of files) {
    const from = path.join(root, rel);
    if (!fs.existsSync(from)) throw new Error(`git tracks ${rel}, which is not in the checkout`);
    listed[rel] = sha256(fs.readFileSync(from));
  }
  return { layout: "app", version, files: listed };
}

// program.json's text, as the build writes it and the app reads it
export function manifestText(manifest: ProgramList): string {
  return JSON.stringify(manifest, null, 2) + "\n";
}

// the program copied from the checkout into dest, modes kept, and dest/program.json,
// the program's manifest; a file that changed after it was listed stops the copy
export function stageProgram(root: string, dest: string, version: string) {
  const files = programFiles(root);
  const manifest = programManifest(root, version, files);
  fs.rmSync(dest, { recursive: true, force: true });
  for (const { rel, executable } of files) {
    const bytes = fs.readFileSync(path.join(root, rel));
    if (sha256(bytes) !== manifest.files[rel]) throw new Error(`${rel} changed while the program was staged`);
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, bytes, { mode: executable ? 0o755 : 0o644 });
    fs.chmodSync(to, executable ? 0o755 : 0o644);
  }
  fs.writeFileSync(path.join(dest, "program.json"), manifestText(manifest));
  return { files: files.length, executable: files.filter(file => file.executable).length };
}
