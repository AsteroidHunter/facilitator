// the release job's start check: start-check.mjs --app <Facilitator.app> [--seconds 90]. it opens
// the signed app once, as a test run on a scratch profile, board folder and home (nothing of any
// account's), and stops the release when the app
//   - exits before its first screen (any exit code), or prints "uncaught:" (a test run's own line for an
//     uncaught error, main.ts, which then exits 70), or
//   - does not reach its first screen in time.
// the first screen is reached when the app's test channel is up (installed in the ready handler,
// after the window and its status view are made) and answers the window command with a window id: the
// window exists and its page has begun. whether the runner's session also draws it is reported
// (visible) and not required, since GitHub's documents do not say a runner has a display. a start that
// never gets as far as the channel says so, with the app's own words on standard error. on success the app
// is quit through its menu, or killed by the pid this script started, and the scratch folder removed.
// one JSON line out; exit 0 or 1
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

function readJson(file: string) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return null; }
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = net.createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => { const { port } = server.address() as net.AddressInfo; server.close(() => done(port)); });
  });
}

// one command through the app's test channel (the same files measure/hook.mjs writes); the answer's value
async function ask(profile: string, body: object, until: number) {
  const dir = path.join(profile, "commands");
  const name = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.json`;
  fs.writeFileSync(path.join(dir, name.replace(/\.json$/, ".tmp")), JSON.stringify(body));
  fs.renameSync(path.join(dir, name.replace(/\.json$/, ".tmp")), path.join(dir, name));
  while (Date.now() < until) {
    const answer = readJson(path.join(dir, "results", name));
    if (answer) {
      if (!answer.ok) throw new Error(answer.error || "the app refused the command");
      return answer.value;
    }
    await sleep(100);
  }
  throw new Error("the app did not answer in time");
}

export async function startCheck({ exe, seconds = 90, quitSeconds = 20, tmp = os.tmpdir() }: StartAsked): Promise<StartResult> {
  const scratch = fs.mkdtempSync(path.join(tmp, "start-check-"));
  const profile = path.join(scratch, "profile");
  const home = path.join(scratch, "home");
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const env = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home, TMPDIR: scratch, FACILITATOR_APP_PROFILE: profile,
                FACILITATOR_APP_BOARD: path.join(scratch, "board"), FACILITATOR_APP_PORT: String(await freePort()) };
  const child = spawn(exe, [], { env, stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-3000); });
  let gone: { code: number | null; signal: string | null } | null = null;
  child.on("close", (code, signal) => { gone = { code, signal }; });
  child.on("error", error => { stderr += `could not start: ${error.message}\n`; gone = { code: null, signal: null }; });
  const tail = () => stderr.trim().split("\n").slice(-6).join("\n");
  const stop = async () => {
    if (!gone) {
      try { await ask(profile, { do: "quit-menu" }, Date.now() + 5000); } catch (e) { /* no channel: killed below */ }
      for (const until = Date.now() + quitSeconds * 1000; !gone && Date.now() < until;) await sleep(100);
      if (!gone) child.kill("SIGKILL");
    }
    // a board the app started may still be writing here; a folder left behind never fails the check
    try { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* left for the runner */ }
  };
  const until = Date.now() + seconds * 1000;
  let result: StartResult | null = null;
  let windowless = false;
  try {
    while (!result && Date.now() < until) {
      if (/uncaught:/.test(stderr)) {
        result = { ok: false, said: "the app printed an uncaught error before its first screen", stderr: tail() };
      } else if (gone) {
        const how = (gone as { code: number | null; signal: string | null });
        result = { ok: false, said: `the app exited (${how.signal || "code " + how.code}) before its first screen`, stderr: tail() };
      } else if (fs.existsSync(path.join(profile, "commands", "results"))) {
        // the channel's folder, made just after app-instance.json: a command written before it has nowhere to go
        try {
          const facts = await ask(profile, { do: "window" }, until);
          if (facts && facts.id) result = { ok: true, said: "the app reached its first screen", visible: !!facts.visible,
                                            status: facts.status && facts.status.state };
          else { windowless = true; await sleep(200); }   // asked again until the time is up
        } catch (e) {
          if (!gone && Date.now() < until) result = { ok: false, said: `the app's window did not answer: ${e.message}`, stderr: tail() };
        }
      } else {
        await sleep(200);
      }
    }
    if (!result) {
      const up = fs.existsSync(path.join(profile, "app-instance.json"));
      result = { ok: false, stderr: tail(), said: windowless ? `the app's channel is up but it had no window in ${seconds} s`
        : up ? `the app started but its window did not answer in ${seconds} s`
        : `the app was still running after ${seconds} s but never got as far as making its window (its ready handler never finished)` };
    }
  } finally {
    await stop();
  }
  return result;
}

function executableOf(app: string): string {
  const got = spawnSync("/usr/bin/plutil", ["-extract", "CFBundleExecutable", "raw", "-o", "-", path.join(app, "Contents", "Info.plist")],
                        { encoding: "utf8" });
  const name = (got.stdout || "").trim();
  if (got.status !== 0 || !name) throw new Error(`${app} names no executable`);
  return path.join(app, "Contents", "MacOS", name);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const option = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  try {
    const app = option("--app");
    if (!app) throw new Error("name the app: --app <Facilitator.app>");
    const result = await startCheck({ exe: executableOf(path.resolve(app)), seconds: Number(option("--seconds") || 90),
                                      tmp: process.env.RUNNER_TEMP || os.tmpdir() });
    process.stdout.write(JSON.stringify({ step: "start-check", ...result }) + "\n");
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    process.stdout.write(JSON.stringify({ step: "start-check", ok: false, said: String((error && error.message) || error) }) + "\n");
    process.exit(1);
  }
}
