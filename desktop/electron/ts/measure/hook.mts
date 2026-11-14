// the electron build's engine hook (root S17): one verb per run, one JSON line out,
// exit 0, or {"error": ...} and exit 1. the shared scripts run it from the
// worktree's root through desktop/electron/hook.json. launch, pids, reopen and kill
// are done here; close-window, reload, quit-menu, probe, capture, and this build's
// own find and window, are command files the app answers through its test channel,
// <profile>/commands/, which exists only while FACILITATOR_APP_PROFILE is set. the
// verb functions are exported for the tests too
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { checkLaunch, PROJECT, WORKTREE, real, within }: IsolationHelpers = require("../tests/helpers/isolation.cts");

export const DEV_APP = path.join(PROJECT, "node_modules", "electron", "dist", "Electron.app");
const COMMAND_TIMEOUT_MS = 30000;
const PROBE_TIMEOUT_MS = 20 * 60 * 1000;
const POLL_MS = 50;

const sleep: (ms: number) => Promise<unknown> = ms => new Promise(done => setTimeout(done, ms));

function readJson(file: string) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return null; }
}

function writeJson(file: string, value: unknown) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value) + "\n");
  fs.renameSync(tmp, file);
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function checkBundle(bundle: string) {
  const b = real(bundle);
  if (!within(b, real(WORKTREE))) throw new Error("the bundle must lie inside this worktree");
  if (b.startsWith("/Applications/") || b.includes("/out/owner/")) throw new Error("never /Applications, never the personal build");
  if (!fs.existsSync(path.join(b, "Contents", "Info.plist"))) throw new Error("no such bundle");
  return b;
}

export function mainExecutable(bundle: string) {
  const b = real(bundle);
  const got = spawnSync("/usr/bin/plutil", ["-extract", "CFBundleExecutable", "raw", "-o", "-",
    path.join(b, "Contents", "Info.plist")], { encoding: "utf8" });
  const name = (got.stdout || "").trim();
  if (got.status !== 0 || !name) throw new Error("the bundle names no executable");
  return path.join(b, "Contents", "MacOS", name);
}

// every process as pid, ppid and its whole command line
function processes() {
  const got = spawnSync("/bin/ps", ["-A", "-ww", "-o", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const rows = [];
  for (const line of (got.stdout || "").split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] });
  }
  return rows;
}

function runs(pid: number, exe: string) {
  const row = processes().find(r => r.pid === pid);
  return !!row && row.args.startsWith(exe);
}

export function launch({ bundle, envFile, profile, appDir }: { bundle: string; envFile: string; profile: string; appDir?: string }) {
  const env = readJson(envFile);
  if (!env) throw new Error("the env file cannot be read");
  if (!profile || real(env.FACILITATOR_APP_PROFILE || "") !== real(profile))
    throw new Error("the env file's FACILITATOR_APP_PROFILE differs from --profile");
  const b = checkBundle(bundle);
  const dev = b === real(DEV_APP);
  if (appDir && !dev) throw new Error("--app-dir is for development launches only");
  if (dev && !appDir) throw new Error("a development launch needs --app-dir");
  const exe = mainExecutable(b);
  checkLaunch({ env, executable: exe });
  fs.mkdirSync(profile, { recursive: true });
  const stateFile = path.join(profile, "hook-state.json");
  const earlier = readJson(stateFile);
  if (earlier && alive(earlier.pid) && runs(earlier.pid, mainExecutable(earlier.bundle)))
    throw new Error("an app the hook launched on this profile still runs");
  const args = dev ? [path.resolve(WORKTREE, appDir!)] : [];
  const t0 = Date.now();
  const child = spawn(exe, args, { env, detached: true, stdio: "ignore" });
  child.unref();
  writeJson(stateFile, { pid: child.pid, bundle: b, t0 });
  return { pid: child.pid, t0 };
}

// the app and every process inside its bundle that descends from it; every electron
// helper does, so --since is accepted and not needed. never the guard or the server,
// which run the board's own python
export function pids({ bundle, profile }: { bundle: string; profile: string; since?: number }) {
  const instance = readJson(path.join(profile, "app-instance.json"));
  if (!instance) throw new Error("no app instance is recorded in this profile");
  const b = real(bundle);
  const rows = processes();
  const main = rows.find(r => r.pid === instance.pid && r.args.startsWith(b + "/Contents/MacOS/"));
  if (!main) throw new Error("the recorded app is not running this bundle");
  const out = [];
  const name: (row: { args: string }) => string = row => {
    const exe = row.args.split(" --")[0];
    const type = /--type=(\S+)/.exec(row.args);
    return path.basename(exe) + (type ? ` --type=${type[1]}` : "");
  };
  // the main process by its executable's own name: a development launch's command
  // line goes on with the project folder, which is no part of the name
  out.push({ pid: main.pid, name: path.basename(mainExecutable(b)) });
  const queue = [main.pid];
  while (queue.length) {
    const parent = queue.shift();
    for (const row of rows) {
      if (row.ppid !== parent) continue;
      queue.push(row.pid);
      if (row.args.startsWith(b + "/Contents/")) out.push({ pid: row.pid, name: name(row) });
    }
  }
  return out;
}

// one command through the app's test channel; its answer's value
export async function command(profile: string, body: { do: string; [field: string]: unknown }, timeoutMs = COMMAND_TIMEOUT_MS) {
  const dir = path.join(profile, "commands");
  if (!fs.existsSync(dir)) throw new Error("the app's test channel is not there");
  const name = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.json`;
  const tmp = path.join(dir, name.replace(/\.json$/, ".tmp"));
  fs.writeFileSync(tmp, JSON.stringify(body));
  fs.renameSync(tmp, path.join(dir, name));
  const result = path.join(dir, "results", name);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(result)) {
      const answer = readJson(result);
      if (answer) {
        fs.rmSync(result, { force: true });
        if (!answer.ok) throw new Error(answer.error || "the app refused the command");
        return answer.value;
      }
    }
    await sleep(POLL_MS);
  }
  throw new Error(`the app did not answer ${body.do} within ${Math.round(timeoutMs / 1000)} s`);
}

// the event a dock click sends: open -g -a on the running test build, which electron
// receives as activate, without making it the active app (-g). refused for a
// development launch, whose Electron.app identifier other programs share
export async function reopen({ profile, bundle }: { profile: string; bundle?: string }) {
  const state = readJson(path.join(profile, "hook-state.json"));
  const instance = readJson(path.join(profile, "app-instance.json"));
  const b = real(bundle || (state && state.bundle) || "");
  if (!b || b === real(DEV_APP)) throw new Error("reopen is for the test build only");
  checkBundle(b);
  const exe = mainExecutable(b);
  if (!instance || !runs(instance.pid, exe)) throw new Error("the recorded app is not running this bundle");
  const t = Date.now();
  const opened = spawnSync("/usr/bin/open", ["-g", "-a", b], { encoding: "utf8" });
  if (opened.status !== 0) throw new Error("open -a failed: " + (opened.stderr || "").trim());
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const second = processes().filter(r => r.args.startsWith(exe) && r.pid !== instance.pid);
    if (second.length) {
      for (const row of second) { try { process.kill(row.pid, "SIGTERM"); } catch (e) { /* gone */ } }
      throw new Error("open -a started a second instance instead of reopening the first");
    }
    await sleep(100);
  }
  return { ok: true, t };
}

export function kill({ profile }: { profile: string }) {
  const state = readJson(path.join(profile, "hook-state.json"));
  if (!state) throw new Error("the hook launched nothing on this profile");
  if (!runs(state.pid, mainExecutable(state.bundle))) throw new Error("the launched pid no longer runs the bundle");
  const t = Date.now();
  process.kill(state.pid, "SIGKILL");
  return { ok: true, t };
}

function parse(argv: string[]) {
  const out: HookArgs = { verb: argv[0], rest: [] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) out[a.slice(2)] = argv[++i];
    else out.rest.push(a);
  }
  return out;
}

export async function main(argv: string[]) {
  const a = parse(argv);
  if (!a.profile) throw new Error("--profile is required");
  const profile = path.resolve(a.profile);
  switch (a.verb) {
    case "launch": return launch({ bundle: a.bundle!, envFile: a["env-file"]!, profile, appDir: a["app-dir"] });
    case "pids": return pids({ bundle: a.bundle!, profile, since: Number(a.since || 0) });
    case "probe": {
      const file = path.resolve(a.rest[0] || "");
      if (!fs.existsSync(file)) throw new Error("no such probe file");
      return command(profile, { do: "probe", file }, PROBE_TIMEOUT_MS);
    }
    case "capture": return command(profile, { do: "capture", path: path.resolve(a.rest[0] || "") });
    case "close-window": return command(profile, { do: "close-window" });
    case "reload": return command(profile, { do: "reload" });
    case "quit-menu": return command(profile, { do: "quit-menu" });
    case "find": return command(profile, { do: "find", text: a.text || a.rest.join(" ") });
    case "window": return command(profile, a.op ? { do: "window", op: a.op } : { do: "window" });
    case "leave": return command(profile, a.answer ? { do: "leave", answer: a.answer } : { do: "leave" });
    case "reopen": return reopen({ profile, bundle: a.bundle });
    case "kill": return kill({ profile });
    default: throw new Error("unknown verb");
  }
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    value => { process.stdout.write(JSON.stringify(value === undefined ? null : value) + "\n"); process.exit(0); },
    error => { process.stdout.write(JSON.stringify({ error: String((error && error.message) || error) }) + "\n"); process.exit(1); });
}
