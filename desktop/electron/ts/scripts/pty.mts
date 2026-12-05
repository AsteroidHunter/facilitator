// node-pty for the terminal: its runtime files (lib, the darwin prebuild, its
// license) staged for the bundle, and its spawn-helper made executable where npm left
// it: node-pty 1.1.0 publishes it 0644, and then no shell starts. run alone, it makes
// node_modules' copy ready for unit tests and development launches
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT } from "./env.mjs";

export const PTY_SOURCE = path.join(PROJECT, "node_modules", "node-pty");
const LIB = ["index.js", "utils.js", "unixTerminal.js", "terminal.js", "eventEmitter2.js", "interfaces.js", "types.js"];
const PREBUILT = ["pty.node", "spawn-helper"];

export function readyPty(arch = process.arch) {
  const helper = path.join(PTY_SOURCE, "prebuilds", `darwin-${arch}`, "spawn-helper");
  fs.chmodSync(helper, 0o755);
  return helper;
}

export function stagePty(dest: string, arch = "arm64") {
  const pkg = JSON.parse(fs.readFileSync(path.join(PTY_SOURCE, "package.json"), "utf8"));
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.join(dest, "lib"), { recursive: true });
  fs.writeFileSync(path.join(dest, "package.json"),
                   JSON.stringify({ name: pkg.name, version: pkg.version, license: pkg.license, main: pkg.main }, null, 2) + "\n");
  fs.copyFileSync(path.join(PTY_SOURCE, "LICENSE"), path.join(dest, "LICENSE"));
  for (const name of LIB) fs.copyFileSync(path.join(PTY_SOURCE, "lib", name), path.join(dest, "lib", name));
  const prebuilds = path.join(dest, "prebuilds", `darwin-${arch}`);
  fs.mkdirSync(prebuilds, { recursive: true });
  for (const name of PREBUILT)
    fs.copyFileSync(path.join(PTY_SOURCE, "prebuilds", `darwin-${arch}`, name), path.join(prebuilds, name));
  fs.chmodSync(path.join(prebuilds, "spawn-helper"), 0o755);
  return { version: pkg.version, arch };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify({ ready: readyPty() }));
