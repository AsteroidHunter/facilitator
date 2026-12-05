// Facilitator Uno's program copy, which `facilitator _uno-program` runs (app/uno.py): a
// cloned folder's program, listed the way the release build lists it
// (programManifest), put into a Uno board by the release's own checked install
// (installProgram in src/board-folder.js), and only when it differs from the board's
// program.json. it reads only the files git tracks in the cloned folder, as they are
// on disk, and writes only in the board folder, never in its data/. it prints one JSON
// line: {"step": "same"}, {"step": "copied", "version", "files"}, or {"step": "error",
// "error"} with exit status 1
//
//   node scripts/uno-program.mjs <cloned folder> <board folder>
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { boardVersion, manifestText, programManifest } from "./program.mjs";

const require = createRequire(import.meta.url);
const { installProgram }: BoardFolderInstall = require("../src/board-folder.js");
const { parseManifest, sameProgram }: BoardFolderRules = require("../src/pure/board-folder.js");

function readOr(file: string): string | null {
  try { return fs.readFileSync(file, "utf8"); } catch (e) { return null; }
}

// whether child is parent or a path inside it
function within(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

// the copy itself: what it did, or a throw with the reason. both folders must be there
// and apart, links resolved, so nothing it writes can land in the cloned folder
export function unoProgram(clone: string, board: string) {
  if (!path.isAbsolute(clone) || !path.isAbsolute(board)) throw new Error("both folders must be absolute paths");
  const from = fs.realpathSync(clone);
  const into = fs.realpathSync(board);
  if (within(into, from) || within(from, into)) throw new Error("the board folder and the cloned folder overlap");
  const listed = programManifest(from, boardVersion(from));
  const text = manifestText(listed);
  const manifest = parseManifest(text);
  if (!manifest) throw new Error("the cloned folder's program list is not one a board takes");
  const before = parseManifest(readOr(path.join(into, "program.json")));
  if (sameProgram(manifest, before)) return { step: "same" };
  installProgram(into, from, manifest, text, before);
  return { step: "copied", version: listed.version, files: Object.keys(listed.files).length };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const say = (line: object) => process.stdout.write(JSON.stringify(line) + "\n");
  try {
    if (process.argv.length !== 4) throw new Error("usage: node scripts/uno-program.mjs <cloned folder> <board folder>");
    say(unoProgram(process.argv[2], process.argv[3]));
  } catch (error) {
    say({ step: "error", error: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  }
}
