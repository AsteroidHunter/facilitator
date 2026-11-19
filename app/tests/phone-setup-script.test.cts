// app/phone-setup.sh, which the Facilitator app's setup box runs for "Set up your phone" (the bar's round phone
// button and Settings' Phone app row): `facilitator bridge setup` and then `facilitator bridge on`, unchanged, and
// for a phone that is already set up (an app password exists) only the second, so a second phone goes straight to the
// QR code without the questions again. Each run is on a throwaway folder laid out like the board's own, with the real
// script and the real bridge_auth.py (which decides whether a phone is set up, as `facilitator run` does) and a
// stand-in for app/facilitator that writes down the words it was run with. Nothing here reaches Tailscale, a board
// or the account's own files. The same file checks that the installer's own steps, run in the app's window, draw no
// banner (the box's logo stands for it) and that Terminal still gets it.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { spawnSync }: typeof import("node:child_process") = require("node:child_process");
const { after, test }: typeof import("node:test") = require("node:test");

const ROOT = path.resolve(__dirname, "..");
const PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
const made: string[] = [];
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

// what the stand-in command does, by the words it is run with
interface Stand { password?: boolean; setup?: "password" | "none"; setupExit?: number; onExit?: number }

const STAND_IN = `import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
clone = os.path.dirname(here)
words = " ".join(sys.argv[1:])
with open(os.path.join(clone, "calls.log"), "a") as log:
    log.write(words + "\\n")
with open(os.path.join(clone, "phone-box.log"), "a") as log:
    log.write(words + "=" + os.environ.get("FACILITATOR_PHONE_SETUP", "") + "\\n")
mode = json.load(open(os.path.join(clone, "stand.json")))
if words == "bridge setup":
    print("[stand-in: bridge setup]")
    if mode.get("setup") == "password":
        os.makedirs(os.path.join(clone, "data"), exist_ok=True)
        with open(os.path.join(clone, "data", "bridge-auth.json"), "w") as out:
            json.dump({"version": 1, "sessions": []}, out)
    sys.exit(mode.get("setupExit", 0))
if words == "bridge on":
    print("[stand-in: bridge on]")
    sys.exit(mode.get("onExit", 0))
print("[stand-in: unexpected words: " + words + "]")
sys.exit(99)
`;

// a board folder: app/ with the real script and bridge_auth.py and the stand-in command, data/.venv with a Python
// that is the test Python, and a password file when the phone is already set up
function folder(stand: Stand & { venv?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "facilitator-phone-script-"));
  made.push(dir);
  fs.mkdirSync(path.join(dir, "app"), { recursive: true });
  for (const name of ["phone-setup.sh", "bridge_auth.py"]) fs.copyFileSync(path.join(ROOT, name), path.join(dir, "app", name));
  fs.writeFileSync(path.join(dir, "app", "facilitator"), STAND_IN);
  fs.writeFileSync(path.join(dir, "stand.json"), JSON.stringify(stand));
  if (stand.venv !== false) {
    fs.mkdirSync(path.join(dir, "data", ".venv", "bin"), { recursive: true });
    fs.writeFileSync(path.join(dir, "data", ".venv", "bin", "python3"), `#!/bin/sh\nexec "${PYTHON}" "$@"\n`, { mode: 0o755 });
  }
  if (stand.password) {
    fs.mkdirSync(path.join(dir, "data"), { recursive: true });
    fs.writeFileSync(path.join(dir, "data", "bridge-auth.json"), JSON.stringify({ version: 1, sessions: [] }));
  }
  return dir;
}

function run(dir: string) {
  // the app starts it as bash runs the folder's script, in the box's app mode
  const got = spawnSync("/bin/bash", [path.join(dir, "app", "phone-setup.sh")], {
    cwd: dir, encoding: "utf8", timeout: 60000,
    env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: dir, FACILITATOR_INSTALL_FROM_APP: "1" },
  });
  const log = path.join(dir, "calls.log");
  return { status: got.status, out: got.stdout, err: got.stderr,
           calls: fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean) : [] };
}

test("a phone already set up, a second phone, goes straight to the code: `bridge on` alone, no questions", () => {
  const got = run(folder({ password: true }));
  assert.equal(got.status, 0, got.out + got.err);
  assert.deepEqual(got.calls, ["bridge on"]);
  assert.match(got.out, /\[stand-in: bridge on\]/);
  assert.doesNotMatch(got.out, /bridge setup/);
});

test("a first phone runs `bridge setup`, then `bridge on` with its code", () => {
  const got = run(folder({ setup: "password" }));
  assert.equal(got.status, 0, got.out + got.err);
  assert.deepEqual(got.calls, ["bridge setup", "bridge on"]);
  assert.ok(got.out.indexOf("[stand-in: bridge setup]") < got.out.indexOf("[stand-in: bridge on]"), "the code is not after the questions");
});

// the script run on a pseudo terminal, as the app's box runs it: what it printed, with its colour and clear codes kept
const TERMINAL_DRIVER = `import os, pty, sys
pid, fd = pty.fork()
if pid == 0:
    os.chdir(sys.argv[1])
    os.execve("/bin/bash", ["/bin/bash", sys.argv[2]], {"PATH": os.environ["PATH"], "HOME": sys.argv[1], "FACILITATOR_INSTALL_FROM_APP": "1"})
seen = b""
while True:
    try:
        data = os.read(fd, 65536)
    except OSError:
        break
    if not data:
        break
    seen += data
os.waitpid(pid, 0)
sys.stdout.buffer.write(seen)
`;

test("on a terminal the box is cleared before the code is drawn, after the questions and never before them; with no terminal nothing is cleared", () => {
  const CLEAR = "\x1b[2J\x1b[H";
  for (const stand of [{ setup: "password" as const }, { password: true }]) {
    const dir = folder(stand);
    const got = spawnSync(PYTHON, ["-I", "-c", TERMINAL_DRIVER, dir, path.join(dir, "app", "phone-setup.sh")], { encoding: "utf8", timeout: 60000 });
    assert.equal(got.status, 0, got.stderr);
    const clear = got.stdout.indexOf(CLEAR);
    const code = got.stdout.indexOf("[stand-in: bridge on]");
    assert.ok(clear >= 0, "the box was not cleared before the code");
    assert.ok(clear < code, "the clear came after the code began");
    assert.equal(got.stdout.indexOf(CLEAR, clear + 1), -1, "the box was cleared more than once");
    const questions = got.stdout.indexOf("[stand-in: bridge setup]");
    if (stand.setup) assert.ok(questions >= 0 && questions < clear, "the clear wiped the questions' last words before they were read");
    else assert.equal(questions, -1);
  }
  const piped = run(folder({ password: true }));
  assert.ok(!piped.out.includes("\x1b"), "a pipe was sent a clear");
});

test("only the questions are told they are the phone box's one step: `bridge setup` has the flag for the intro and the step number, `bridge on` does not", () => {
  const dir = folder({ setup: "password" });
  const got = run(dir);
  assert.equal(got.status, 0, got.out + got.err);
  assert.deepEqual(fs.readFileSync(path.join(dir, "phone-box.log"), "utf8").split("\n").filter(Boolean), ["bridge setup=1", "bridge on="]);
});

test("the person said no to the phone client: nothing to scan, so no `bridge on`, and the script's own status 3", () => {
  const got = run(folder({ setup: "none" }));
  assert.equal(got.status, 3, got.out + got.err);
  assert.deepEqual(got.calls, ["bridge setup"]);
  assert.match(got.out, /No phone was set up, so there is no code to scan\./);
});

test("a stop in `bridge setup` ends the run with that command's own status, and no code is asked for", () => {
  for (const code of [1, 130]) {
    const got = run(folder({ setup: "password", setupExit: code }));
    assert.equal(got.status, code);
    assert.deepEqual(got.calls, ["bridge setup"]);
  }
});

test("a stop in `bridge on` (Tailscale off, say) is its own status, for a first phone and a second alike", () => {
  const first = run(folder({ setup: "password", onExit: 1 }));
  assert.equal(first.status, 1);
  assert.deepEqual(first.calls, ["bridge setup", "bridge on"]);
  const second = run(folder({ password: true, onExit: 1 }));
  assert.equal(second.status, 1);
  assert.deepEqual(second.calls, ["bridge on"]);
});

test("a folder with no Python of its own says so and runs nothing", () => {
  const got = run(folder({ venv: false, password: true }));
  assert.equal(got.status, 1);
  assert.deepEqual(got.calls, []);
  assert.match(got.err, /^\n⚠ Facilitator could not set up your phone\.\n {2}Its Python is missing from /);
});

test("a password file that is not a password does not count as a phone that is set up", () => {
  const dir = folder({ setup: "password" });
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data", "bridge-auth.json"), "not json");
  const got = run(dir);
  assert.equal(got.status, 0, got.out + got.err);
  assert.deepEqual(got.calls, ["bridge setup", "bridge on"], "the questions were skipped for a file the board would not read");
});

test("the script is the app's to run and the board's program carries it: it sits in app/, executable, with the shell's own check", () => {
  const mode = fs.statSync(path.join(ROOT, "phone-setup.sh")).mode;
  assert.ok(mode & 0o100, "phone-setup.sh is not executable");
  const text = fs.readFileSync(path.join(ROOT, "phone-setup.sh"), "utf8");
  assert.match(text, /^#!\/usr\/bin\/env bash\n/);
  // the two commands are the ones Terminal gets, run through this folder's own command and not another install's
  assert.ok(text.includes('facilitator bridge setup || exit $?'));
  assert.ok(text.includes("facilitator bridge on\n"));
  assert.doesNotMatch(text, /\/Users\/|\/Applications|Facilitator Uno/, "a path or name of one Mac");
});

// ---- the installer's own steps, in the app's window -----------------------------------------

// the Mobile app step of `facilitator bridge setup` with no terminal to ask: its banner and its lines
function bridgeSetup(app: boolean, phone = false) {
  const got = spawnSync("/bin/bash", ["-c", 'set -euo pipefail; . "$1"; bridge_setup', "bash", path.join(ROOT, "installer-lib.sh")], {
    encoding: "utf8", timeout: 30000, input: "",
    env: { PATH: process.env.PATH || "/usr/bin:/bin", ...(app ? { FACILITATOR_INSTALL_FROM_APP: "1" } : {}), ...(phone ? { FACILITATOR_PHONE_SETUP: "1" } : {}) },
  });
  assert.equal(got.status, 0, got.stdout + got.stderr);
  return got.stdout;
}

test("`bridge setup` draws its banner in Terminal and not in the app's window, where the box's own logo stands for it", () => {
  const terminal = bridgeSetup(false);
  assert.match(terminal, /█/, "Terminal lost its banner");
  assert.match(terminal, /\n *installer\n/);
  const inApp = bridgeSetup(true);
  assert.doesNotMatch(inApp, /█|installer\n/, "the banner is in the app's window");
  assert.match(inApp, /^Facilitator is an opinionated and minimalist interface for interacting with Claude Code or Codex\.\n/, "the box does not begin with what Facilitator is");
  assert.match(inApp, /\n3\. Mobile app\n/);
});

test("in the app's phone box the questions are the box's one step: no intro about Facilitator and a title with no step number, and nothing before it", () => {
  const phone = bridgeSetup(true, true);
  assert.match(phone, /^(?:\x1b\[1m)?Mobile app(?:\x1b\[0m)?\n─{10}\n\n/, "the box does not begin with the title");
  assert.doesNotMatch(phone, /opinionated|designed to help you ship|3\. Mobile app/);
  assert.match(phone, /Skipped the phone client/);
  // the first-open installer's step, and Terminal's, keep their intro and their number
  const installer = bridgeSetup(true);
  assert.match(installer, /^Facilitator is an opinionated[\s\S]*\n3\. Mobile app\n/);
  assert.match(bridgeSetup(false), /opinionated[\s\S]*\n3\. Mobile app\n/);
});

// the Mobile app step on a pseudo terminal, "y" answered to its first question, up to the question under the Tailscale heading
const STEP_DRIVER = `import os, pty, select, signal, sys, time
lib, phone = sys.argv[1], sys.argv[2] == "phone"
pid, fd = pty.fork()
if pid == 0:
    env = {"PATH": os.environ["PATH"], "HOME": os.path.dirname(lib), "FACILITATOR_INSTALL_FROM_APP": "1"}
    if phone:
        env["FACILITATOR_PHONE_SETUP"] = "1"
    os.execve("/bin/bash", ["/bin/bash", "-c", 'set -euo pipefail; . "$1"; bridge_setup', "bash", lib], env)
seen, sent, deadline = b"", False, time.time() + 20
while b"installed on both your devices" not in seen and time.time() < deadline:
    if select.select([fd], [], [], 0.3)[0]:
        try:
            seen += os.read(fd, 65536)
        except OSError:
            break
    if not sent and b"use the phone client?" in seen and seen.rstrip().endswith(b"n)"):
        time.sleep(0.3)
        os.write(fd, b"y")
        sent = True
os.kill(pid, signal.SIGKILL)
os.waitpid(pid, 0)
sys.stdout.buffer.write(seen)
`;

test("in the app's phone box the Mobile app step's sub-steps are not numbered, and the installer's and Terminal's are", () => {
  const lib = path.join(ROOT, "installer-lib.sh");
  const steps = (phone: boolean) => spawnSync(PYTHON, ["-I", "-c", STEP_DRIVER, lib, phone ? "phone" : "installer"], { encoding: "utf8", timeout: 60000 })
    .stdout.replace(/\x1b\[[0-9;]*m/g, "").replace(/\r/g, "");
  const phone = steps(true);
  assert.match(phone, /\nTailscale\n─{9}\n\nTailscale connects your phone/, phone);
  assert.doesNotMatch(phone, /3\.1|3\.2|3\. /);
  const installer = steps(false);
  assert.match(installer, /\n3\. Mobile app\n─{13}\n[\s\S]*\n3\.1 Tailscale\n─{13}\n\nTailscale connects your phone/, installer);
});
