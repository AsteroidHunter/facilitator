// the rules for a release build's board folder, with no electron and no disk: whether
// the program in the folder is the program in the bundle (their program.json files),
// which top-level entries the program is made of, and whether the folder's virtual
// environment is made from a given Python (its pyvenv.cfg). the folder itself is laid
// out by board-folder.js. the same rules for the copy of the bundle's Python kept beside
// the board folder (its python.json), and where that copy is (pythonCopyOf): the one
// Python data/.venv is made from, by the app at each start (board-folder.js) and by the
// setup when it is missing (setup-view.js)
const path: typeof import("node:path") = require("node:path");

const SHA256 = /^[0-9a-f]{64}$/;
// names the folder keeps for itself at its top, which no program file may take
const RESERVED = ["data", ".program-new", ".program-old"];

// a program.json as the build writes it ({"layout": "app", "version": ..., "files":
// {path: sha256}}), or null when the text is missing, is not that, or lists a path that
// could leave the folder or take a name the folder keeps
function parseManifest(text: string | null): ProgramManifest | null {
  if (typeof text !== "string") return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!value || typeof value !== "object" || value.layout !== "app" || typeof value.version !== "string" || !value.version) return null;
  const files = value.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) return null;
  const names = Object.keys(files);
  if (!names.length) return null;
  for (const name of names) {
    const parts = name.split("/");
    if (!name || name.startsWith("/") || parts.some(part => !part || part === "." || part === "..")) return null;
    if (RESERVED.includes(parts[0]) || name === "program.json") return null;
    if (typeof files[name] !== "string" || !SHA256.test(files[name])) return null;
  }
  return { layout: "app", version: value.version, files };
}

// whether two manifests describe the same program: both there, the same version, the
// same files and the same hash for each
function sameProgram(a: ProgramManifest | null, b: ProgramManifest | null): boolean {
  if (!a || !b || a.version !== b.version) return false;
  const left = Object.keys(a.files);
  const right = Object.keys(b.files);
  return left.length === right.length && left.every(name => b.files[name] === a.files[name]);
}

// the program's top-level entries (a file or a folder each), sorted: what the folder
// swaps into place whole, and never data/
function topLevelEntries(manifest: ProgramManifest): string[] {
  return [...new Set(Object.keys(manifest.files).map(name => name.split("/")[0]))].sort();
}

// the entries the folder's old program had that the new one does not
function droppedEntries(before: ProgramManifest | null, now: ProgramManifest): string[] {
  if (!before) return [];
  const keep = new Set(topLevelEntries(now));
  return topLevelEntries(before).filter(name => !keep.has(name));
}

// the copy of the app's Python, in the folder beside the board folder
// (~/Library/Application Support/Facilitator/python), and its list's name in it
const PYTHON_COPY = "python";
const PYTHON_LIST = "python.json";

function pythonCopyOf(folder: string): string {
  return path.join(path.dirname(path.resolve(folder)), PYTHON_COPY);
}

// a path inside a tree, written with slashes: no empty part, no . or .., not absolute
function insideTree(name: string): boolean {
  const parts = name.split("/");
  return !!name && !name.startsWith("/") && !parts.some(part => !part || part === "." || part === "..");
}

// where a link at name with target lands, inside the tree; null when it would leave it
function landing(name: string, target: string): string | null {
  if (!target || target.startsWith("/")) return null;
  const parts = name.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

// a python.json as the signing step writes it ({"version": ..., "files": {path: sha256},
// "links": {path: target}}), or null when the text is missing or is not that: a path that
// leaves the tree or takes the list's own name, a hash of the wrong shape, a link that
// leads out of the tree, a name both a file and a link
function parsePythonList(text: string | null): PythonList | null {
  if (typeof text !== "string") return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return null;
  }
  if (!value || typeof value !== "object" || typeof value.version !== "string" || !value.version) return null;
  const { files, links } = value;
  for (const table of [files, links]) if (!table || typeof table !== "object" || Array.isArray(table)) return null;
  if (!Object.keys(files).length) return null;
  for (const name of Object.keys(files)) {
    if (!insideTree(name) || name === PYTHON_LIST) return null;
    if (typeof files[name] !== "string" || !SHA256.test(files[name])) return null;
  }
  for (const name of Object.keys(links)) {
    if (!insideTree(name) || name === PYTHON_LIST || name in files) return null;
    if (typeof links[name] !== "string" || landing(name, links[name]) === null) return null;
  }
  return { version: value.version, files, links };
}

// whether two Python lists describe the same Python: both there, the same version, the
// same files with the same hashes and the same links to the same targets
function samePython(a: PythonList | null, b: PythonList | null): boolean {
  if (!a || !b || a.version !== b.version) return false;
  const same = (x: Record<string, string>, y: Record<string, string>) =>
    Object.keys(x).length === Object.keys(y).length && Object.keys(x).every(name => y[name] === x[name]);
  return same(a.files, b.files) && same(a.links, b.links);
}

// the `home` line of a virtual environment's pyvenv.cfg: the folder of the Python it was
// made from; null when there is none
function venvHome(cfgText: string | null): string | null {
  if (typeof cfgText !== "string") return null;
  for (const line of cfgText.split("\n")) {
    const match = /^\s*home\s*=\s*(.*?)\s*$/.exec(line);
    if (match) return match[1] || null;
  }
  return null;
}

// whether the environment is made from the Python in pythonBin; `same` compares two
// folders the way the disk does (links resolved), so /tmp and /private/tmp agree
function venvMadeFrom(cfgText: string | null, pythonBin: string, same: (a: string, b: string) => boolean = (a, b) => a === b): boolean {
  const home = venvHome(cfgText);
  return !!home && same(home, pythonBin);
}

module.exports = { parseManifest, sameProgram, topLevelEntries, droppedEntries, venvHome, venvMadeFrom, RESERVED, pythonCopyOf, parsePythonList, samePython, PYTHON_LIST } satisfies Api;
export type Api = { parseManifest: typeof parseManifest; sameProgram: typeof sameProgram; topLevelEntries: typeof topLevelEntries; droppedEntries: typeof droppedEntries; venvHome: typeof venvHome; venvMadeFrom: typeof venvMadeFrom; RESERVED: typeof RESERVED; pythonCopyOf: typeof pythonCopyOf; parsePythonList: typeof parsePythonList; samePython: typeof samePython; PYTHON_LIST: typeof PYTHON_LIST };
