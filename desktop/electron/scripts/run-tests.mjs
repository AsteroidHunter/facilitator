// the electron tests, one file at a time (node --test --test-concurrency=1), so one
// app, one window and one fixture exist at a time: the packaged test build by
// default, electron from node_modules with --dev. --detach --out <file> starts this
// again in its own session writing to that file and returns at once, for a file
// that outlasts one call
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROJECT, WORKTREE, childEnv } from "./env.mjs";

const EVIDENCE = path.resolve(WORKTREE, "..", "facilitator-internal", "desktop-electron-evidence");
const argv = process.argv.slice(2);
const dev = argv.includes("--dev");
const detach = argv.includes("--detach");
const outAt = argv.indexOf("--out");
const out = outAt >= 0 ? path.resolve(argv[outAt + 1]) : null;
const files = argv.filter((a, i) => !a.startsWith("--") && (outAt < 0 || i !== outAt + 1));

if (detach) {
  if (!out) {
    console.error(JSON.stringify({ error: "--detach needs --out <file>" }));
    process.exit(1);
  }
  const fd = fs.openSync(out, "a");
  const rest = argv.filter(a => a !== "--detach");
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...rest],
    { cwd: PROJECT, env: process.env, detached: true, stdio: ["ignore", fd, fd] });
  child.unref();
  console.log(JSON.stringify({ detached: true, pid: child.pid, out }));
  process.exit(0);
}

if (!files.length) {
  console.error(JSON.stringify({ error: "name the test files to run" }));
  process.exit(1);
}
const env = childEnv({ APP_UNDER_TEST: dev ? "dev" : "test",
                       FACILITATOR_EVIDENCE_DIR: process.env.FACILITATOR_EVIDENCE_DIR || EVIDENCE });
const outFd = out ? fs.openSync(out, "a") : null;
const run = spawnSync(process.execPath,
  ["--test", "--test-concurrency=1", `--test-reporter=${out ? "tap" : "spec"}`, ...files],
  { cwd: PROJECT, env, stdio: outFd === null ? "inherit" : ["ignore", outFd, outFd] });
process.exit(run.status === null ? 1 : run.status);
