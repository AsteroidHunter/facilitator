// the Node every build packs into the app, which the board's operator runs each agent's
// adapter on (Contents/Helpers/node, with Node's licence and the pin it came from in
// Resources/node). one program per chip, from the one pin the operator uses for servers
// too, app/agent_operator/node.json: the release and each official tarball's SHA-256, so
// the Mac and servers run the same release and one file moves both. the tarball is
// downloaded from nodejs.org into .cache/node, checked against that SHA-256 before it is
// unpacked, and only bin/node and LICENSE are taken from it. the app copies the program out
// of the bundle at each start (ts/node-copy.ts), so nothing ever runs from the bundle and an
// update can swap the bundle under a running agent. apart from build.mjs, which runs a build
// as soon as it is loaded, so the unit tests can read the pin and the checks
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { PROJECT, WORKTREE } from "./env.mjs";
import { LIPO_ARCH, canRun, hostChip } from "./python.mjs";

// the pin the operator reads (fetch.node_pin): the release and the SHA-256 of each machine's tarball
export const NODE_PIN = path.join(WORKTREE, "app", "agent_operator", "node.json");
export const NODE_CACHE = path.join(PROJECT, ".cache", "node");
export const NODE_HOST = "https://nodejs.org/dist/";
// where the pieces go in a bundle: the program in the folder Apple names for helper tools, the
// licence and the pin beside the app's other resources (written before signing, so signing never
// changes them)
export const NODE_PROGRAM = "Contents/Helpers/node";
export const NODE_FOLDER = "Contents/Resources/node";
export const NODE_BUNDLE_PIN = `${NODE_FOLDER}/pin.json`;
export const NODE_LICENCE = `${NODE_FOLDER}/LICENSE`;
// what the signed program is given under the hardened runtime: allow-jit alone, the one code
// exception Electron's own V8 runs on (scripts/entitlements.plist)
export const NODE_ENTITLEMENTS = path.join(PROJECT, "scripts", "node-entitlements.plist");
const MAX_TARBALL = 150 * 1024 * 1024;   // bytes of Node's tarball (about 50 MB)
const NODE_RELEASE = /^22\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

export function sha256Of(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function run(cmd: string, args: string[], options: { input?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}) {
  const got = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  return { status: got.status, out: ((got.stdout || "") + (got.stderr || "")).trim(), stdout: (got.stdout || "").trim() };
}

// node.json as the operator reads it: a Node 22 release, and a SHA-256 for each machine
export function readNodePins(file = NODE_PIN): NodePins {
  let said: { version?: unknown; sha256?: unknown } | null = null;
  try { said = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { said = null; }
  const sums = said && typeof said === "object" ? said.sha256 : null;
  if (!said || typeof said.version !== "string" || !NODE_RELEASE.test(said.version) || !sums || typeof sums !== "object" ||
      !Object.keys(sums).length || !Object.values(sums).every(sum => typeof sum === "string" && SHA256.test(sum)))
    throw new Error(`node: ${file} is not a Node 22 release with a SHA-256 for each machine`);
  return { version: said.version, sha256: sums as Record<string, string> };
}

// the pinned tarball for a chip: node-v<release>-darwin-<chip>.tar.gz under nodejs.org's dist,
// the folder it unpacks to, and the SHA-256 node.json pins for it
export function nodeTarball(chip: Chip, pins: NodePins = readNodePins(), base: string = NODE_HOST): NodeTarball {
  const key = `darwin-${chip}`;
  const sha256 = pins.sha256[key];
  if (!sha256) throw new Error(`node: node.json pins no tarball for ${key}`);
  const top = `node-v${pins.version}-${key}`;
  const file = `${top}.tar.gz`;
  return { version: pins.version, chip, key, file, top, sha256, url: `${base.replace(/\/+$/, "")}/v${pins.version}/${file}` };
}

// the pinned tarball for a chip, in .cache/node, checked whenever it is used: a file already
// there whose hash differs is fetched again, a download whose hash differs is refused and never
// kept. fetcher is for the tests, which never download: it answers a url with the bytes
export async function fetchNode(chip: Chip, options: { pins?: NodePins; cache?: string; base?: string; fetcher?: (url: string) => Promise<Buffer> } = {}): Promise<string> {
  const pin = nodeTarball(chip, options.pins, options.base);
  const cache = options.cache || NODE_CACHE;
  const file = path.join(cache, pin.file);
  fs.mkdirSync(cache, { recursive: true });
  if (fs.existsSync(file) && sha256Of(fs.readFileSync(file)) === pin.sha256) return file;
  fs.rmSync(file, { force: true });
  let bytes: Buffer;
  if (options.fetcher) {
    bytes = await options.fetcher(pin.url);
  } else {
    const got = await fetch(pin.url, { redirect: "error" });
    if (!got.ok) throw new Error(`node: ${pin.url} answered ${got.status}`);
    bytes = Buffer.from(await got.arrayBuffer());
  }
  if (bytes.length > MAX_TARBALL) throw new Error(`node: ${pin.file} is larger than ${MAX_TARBALL} bytes; refused`);
  const sum = sha256Of(bytes);
  if (sum !== pin.sha256) throw new Error(`node: ${pin.file} has SHA-256 ${sum}, the pin says ${pin.sha256}; refused`);
  fs.writeFileSync(file, bytes);
  return file;
}

// bin/node and LICENSE taken from the tarball into dest (nothing else of it is unpacked) and
// checked to be there; returns their paths
export function unpackNode(archive: string, dest: string, pin: NodeTarball): { program: string; licence: string } {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const got = run("/usr/bin/tar", ["-xzf", archive, "-C", dest, "--strip-components=1", `${pin.top}/bin/node`, `${pin.top}/LICENSE`]);
  if (got.status !== 0) throw new Error(`node: tar could not take bin/node and LICENSE from ${pin.file}: ${got.out}`);
  const program = path.join(dest, "bin", "node");
  const licence = path.join(dest, "LICENSE");
  if (!fs.statSync(program, { throwIfNoEntry: false })?.isFile()) throw new Error(`node: ${pin.file} holds no ${pin.top}/bin/node`);
  if (!fs.statSync(licence, { throwIfNoEntry: false })?.isFile()) throw new Error(`node: ${pin.file} holds no ${pin.top}/LICENSE`);
  fs.chmodSync(program, 0o755);
  return { program, licence };
}

// the chips lipo reports in a Mach-O file
export function machOArch(file: string): string[] {
  const got = run("/usr/bin/lipo", ["-archs", file]);
  return got.status === 0 ? got.stdout.split(/\s+/).filter(Boolean) : [];
}

// the program staged for a chip under staging/node-<chip>: downloaded or found in the cache, checked, unpacked,
// and held to be a program for that chip alone. returns what placeNode puts in a bundle
export async function stageNode(chip: Chip, staging: string, options: { pins?: NodePins; cache?: string; base?: string; fetcher?: (url: string) => Promise<Buffer> } = {}): Promise<NodeStaged> {
  const pin = nodeTarball(chip, options.pins, options.base);
  const archive = await fetchNode(chip, options);
  const unpacked = unpackNode(archive, path.join(staging, `node-${chip}`), pin);
  const archs = machOArch(unpacked.program);
  if (archs.length !== 1 || archs[0] !== LIPO_ARCH[chip]) throw new Error(`node: ${pin.file}'s program is for ${archs.join(" ") || "no chip"}, not for ${chip}`);
  const bytes = fs.readFileSync(unpacked.program);
  return { chip, version: pin.version, tarballSha256: pin.sha256, program: unpacked.program, licence: unpacked.licence,
           bytes: bytes.length, gzipBytes: zlib.gzipSync(bytes, { level: 9 }).length };
}

// what Resources/node/pin.json says: the release, the chip and the pinned tarball's SHA-256, which the app
// stamps the copy it makes with and the operator checks the copy against
export function bundlePin(staged: NodeStaged): NodeBundlePin {
  return { version: staged.version, arch: staged.chip, tarball_sha256: staged.tarballSha256 };
}

// the staged Node put into a bundle: the program in Contents/Helpers, the licence and the pin in Resources/node.
// the pin is written before signing, so signing never changes it
export function placeNode(app: string, staged: NodeStaged): void {
  const program = path.join(app, NODE_PROGRAM);
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.copyFileSync(staged.program, program);
  fs.chmodSync(program, 0o755);
  fs.mkdirSync(path.join(app, NODE_FOLDER), { recursive: true });
  fs.copyFileSync(staged.licence, path.join(app, NODE_LICENCE));
  fs.writeFileSync(path.join(app, NODE_BUNDLE_PIN), JSON.stringify(bundlePin(staged)) + "\n");
}

// whether a signed program is in a bundle, with the pin written beside it (Resources/node/pin.json) and the licence
export function nodePlaced(app: string, chip: Chip): { program: boolean; pin: boolean; licence: boolean } {
  const program = path.join(app, NODE_PROGRAM);
  let pin: NodeBundlePin | null = null;
  try { pin = JSON.parse(fs.readFileSync(path.join(app, NODE_BUNDLE_PIN), "utf8")); } catch (e) { pin = null; }
  const pins = readNodePins();
  return {
    program: fs.existsSync(program) && (fs.statSync(program).mode & 0o111) === 0o111,
    pin: !!pin && pin.version === pins.version && pin.arch === chip && pin.tarball_sha256 === pins.sha256[`darwin-${chip}`],
    licence: fs.existsSync(path.join(app, NODE_LICENCE)),
  };
}

// the oldest macOS a Mach-O file runs on: the minos of its LC_BUILD_VERSION (or the version of LC_VERSION_MIN_MACOSX), or null
export function minosOf(file: string): string | null {
  const got = run("/usr/bin/otool", ["-l", file]);
  if (got.status !== 0) return null;
  const build = /cmd LC_BUILD_VERSION[\s\S]*?minos\s+(\d+(?:\.\d+)*)/.exec(got.out);
  if (build) return build[1];
  const old = /cmd LC_VERSION_MIN_MACOSX[\s\S]*?version\s+(\d+(?:\.\d+)*)/.exec(got.out);
  return old ? old[1] : null;
}

// whether version a is at most version b, each dotted numbers (13.5 is at most 14, 12 is at most 12.0)
export function versionAtMost(a: string, b: string): boolean {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] || 0;
    const y = right[i] || 0;
    if (x !== y) return x < y;
  }
  return true;
}

// a script that works V8's compiler hard, runs a regular expression and instantiates WebAssembly, which is what the
// hardened runtime's allow-jit exception has to let the program do: a hot loop makes it compile, the module is
// add(i32, i32) as WebAssembly's own introductory example writes it
export const JIT_SCRIPT = [
  "let sum = 0;",
  "for (let i = 0; i < 5e6; i++) sum = (sum + i * 3) % 1000003;",
  "const found = /^(\\d+)-(\\w+)$/.exec('123-abc');",
  "const wasm = new Uint8Array([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,7,1,3,97,100,100,0,0,10,9,1,7,0,32,0,32,1,106,11]);",
  "WebAssembly.instantiate(wasm).then(({ instance }) => {",
  "  console.log(JSON.stringify({ sum, found: found && found[2], wasm: instance.exports.add(20, 22) }));",
  "});",
].join("\n");

// a stand-in agent adapter: it reads ACP's initialize request, one JSON object a line, and answers it as an agent does,
// then ends with its input, which is all the operator's start needs of a program
export const ROUND_TRIP_SCRIPT = [
  "let text = '';",
  "process.stdin.on('data', chunk => {",
  "  text += chunk;",
  "  let at;",
  "  while ((at = text.indexOf('\\n')) >= 0) {",
  "    const message = JSON.parse(text.slice(0, at));",
  "    text = text.slice(at + 1);",
  "    if (message.method === 'initialize')",
  "      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: 1, agentCapabilities: {} } }) + '\\n');",
  "  }",
  "});",
  "process.stdin.on('end', () => process.exit(0));",
].join("\n");

// the checks of the program in a bundle, run on a copy outside the bundle as the app runs it (never from the bundle),
// for the chip the build is for. a chip other than this Mac's runs under Rosetta where that is installed, and otherwise
// the runs are skipped with the reason said. results are the build's own checks; said is what it prints
export function checkNodeProgram(app: string, chip: Chip, minimum: string | null): { results: Record<string, boolean>; said: Record<string, unknown> } {
  const results: Record<string, boolean> = {};
  const said: Record<string, unknown> = {};
  const program = path.join(app, NODE_PROGRAM);
  const placed = nodePlaced(app, chip);
  results.nodePlaced = placed.program && placed.pin && placed.licence;
  said.placed = placed;
  if (!placed.program) return { results, said };
  const archs = machOArch(program);
  results.nodeChip = archs.length === 1 && archs[0] === LIPO_ARCH[chip];
  said.archs = archs;
  const minos = minosOf(program);
  results.nodeMinimumSystem = !!minos && (!minimum || versionAtMost(minos, minimum));
  said.minimum = { program: minos, app: minimum };
  if (!canRun(chip)) {
    said.runs = { skipped: `${chip} code cannot run on this Mac` };
    return { results, said };
  }
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "release-node-"));
  try {
    const copy = path.join(scratch, "node");
    fs.copyFileSync(program, copy, fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(copy, 0o755);
    const direct = chip === hostChip();
    const start = (args: string[], input?: string) =>
      direct ? run(copy, args, { input, timeout: 120000 })
             : run("/usr/bin/arch", ["-x86_64", copy, ...args], { input, timeout: 120000 });
    const version = start(["--version"]);
    results.nodeVersion = version.status === 0 && version.stdout === `v${readNodePins().version}`;
    const jit = start(["-e", JIT_SCRIPT]);
    let worked: { found?: string; wasm?: number } | null = null;
    try { worked = JSON.parse(jit.stdout); } catch (e) { worked = null; }
    results.nodeJit = jit.status === 0 && !!worked && worked.found === "abc" && worked.wasm === 42;
    const request = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1 } }) + "\n";
    const round = start(["-e", ROUND_TRIP_SCRIPT], request);
    let answered: { id?: number; result?: { protocolVersion?: number } } | null = null;
    try { answered = JSON.parse(round.stdout.split("\n")[0]); } catch (e) { answered = null; }
    results.nodeRoundTrip = round.status === 0 && !!answered && answered.id === 1 && answered.result?.protocolVersion === 1;
    said.runs = { version: version.stdout, jit: jit.status === 0 ? worked : jit.out.slice(-500), round_trip: results.nodeRoundTrip };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return { results, said };
}
