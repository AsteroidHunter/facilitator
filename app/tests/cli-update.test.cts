// facilitator update, tested against throwaway bare-repo worlds with a fake uv and a stubbed restart.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { createServer }: typeof import("node:net") = require("node:net");
const { createServer: createHttpServer }: typeof import("node:http") = require("node:http");
const { chmod, copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { existsSync }: typeof import("node:fs") = require("node:fs");
const { createHmac }: typeof import("node:crypto") = require("node:crypto");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const dirs: string[] = [];
const RELOAD_LINE = "Reload the board in the app (Command + R) and reopen the phone app.";
// after a restart through the running app, whose window loads the board again by itself
const RELOADED_LINE = "The board has reloaded in the app. Reopen the phone app.";

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

function run(file: string, args: string[], { cwd, env }: { cwd: string; env: NodeJS.ProcessEnv }) {
  return new Promise<CliUpdateResult>(resolve => {
    execFile(file, args, { cwd, env, timeout: 60000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
    });
  });
}

async function freePort() {
  const probe = createServer() as CliTestsBoundNetServer;
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const chosen = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return chosen;
}

// A fake uv that logs its arguments. Its venv makes a .venv on Python 3.14.10
// whose python3 hands over to the real one, so .py steps really run on it;
// with failSync the package sync fails the way a missing package would. It
// says it is version when asked.
const REAL_PYTHON = process.env.FACILITATOR_TEST_PYTHON || "python3";
// uv runs in data/, where .venv is made; the requirements come from app/
const VENV_CALL = "venv --clear --managed-python --python 3.14.10 .venv";
const envCalls: (world: CliUpdateWorld) => string[] = world => ["--version", "python install --no-bin 3.14.10", VENV_CALL,
  `pip sync --require-hashes --require-build-hashes --build-constraints ${path.join(world.user, "app", "build-constraints.txt")} --python .venv/bin/python ${path.join(world.user, "app", "requirements.txt")}`];
function fakeUv({ failSync = false, version = "0.13.7" }: { failSync?: boolean; version?: string } = {}) {
  return [
    "#!/bin/sh",
    'echo "$@" >> "$UV_LOG"',
    `if [ "$1" = --version ]; then echo "uv ${version} (fake)"; exit 0; fi`,
    'if [ "$1" = venv ]; then',
    "  mkdir -p .venv/bin",
    "  printf 'home = /fake\\nversion_info = 3.14.10\\n' > .venv/pyvenv.cfg",
    `  printf '#!/bin/sh\\nexec "%s" "$@"\\n' ${JSON.stringify(REAL_PYTHON)} > .venv/bin/python3`,
    "  cp .venv/bin/python3 .venv/bin/python",
    "  chmod +x .venv/bin/python .venv/bin/python3",
    "fi",
    failSync
      ? 'if [ "$1" = pip ]; then echo "no matching distribution for nothing" >&2; exit 2; fi'
      : 'echo "uv noise" >&2',
    "exit 0",
    "",
  ].join("\n");
}

// A throwaway signing key made in the world's own folder, never a real one,
// and its line for a signers file.
async function makeKey(world: CliUpdateWorld, name: string) {
  const file = path.join(world.keys, name);
  const made = await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", name, "-f", file],
    { cwd: world.base, env: world.env });
  assert.equal(made.code, 0, made.stderr);
  const pub = (await readFile(`${file}.pub`, "utf8")).trim();
  return { name, file, line: `${name} namespaces="git" ${pub}` };
}

// A world: origin (bare), user (the checkout under test) and dev (a second
// clone that pushes, signing with the maintainer's throwaway key). listed:
// the keys made and put in the seed's signers file; signers: that file's text
// instead (null: no file); cli: the command's text instead of this one.
// seedTag: the seed is that tag's whole tree (git archive), the way an older version's checkout
// was, with only the signers file the world's throwaway key signs for
async function makeWorld({ seedSteps = {}, listed = ["maintainer"], signers, cli, seedTag }: { seedSteps?: Record<string, string>; listed?: string[]; signers?: string | null; cli?: string; seedTag?: string } = {}) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "facilitator-cli-update-")));
  dirs.push(base);
  const world = {
    base,
    origin: path.join(base, "origin.git"),
    user: path.join(base, "user", "facilitator"),
    dev: path.join(base, "dev"),
    bin: path.join(base, "bin"),
    marker: path.join(base, "marker.txt"),
    flag: path.join(base, "flag"),
    uvLog: path.join(base, "uv-calls.txt"),
    keys: path.join(base, "keys"),
  } as CliUpdateWorld;
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  world.env = {
    ...env,
    PATH: `${world.bin}${path.delimiter}${process.env.PATH}`,
    HOME: base,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
    FACILITATOR_LOG_DIR: path.join(base, "logs"),
    UV_LOG: world.uvLog,
    UPDATE_TEST_MARKER: world.marker,
  };
  delete world.env.FACILITATOR_INTERNAL_UPDATE;
  // signing reads the key file itself and never asks an agent
  delete world.env.SSH_AUTH_SOCK;

  await mkdir(world.bin);
  await mkdir(world.keys);
  world.keyed = {};
  for (const name of listed) world.keyed[name] = await makeKey(world, name);
  world.key = world.keyed.maintainer;
  await writeFile(path.join(world.bin, "uv"), fakeUv());
  await chmod(path.join(world.bin, "uv"), 0o755);

  world.git = (cwd, ...args) => run("git", args, { cwd, env: world.env });
  world.mustGit = async (cwd, ...args) => {
    const result = await world.git(cwd, ...args);
    assert.equal(result.code, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout.trim();
  };

  await world.mustGit(base, "init", "--bare", "-b", "main", world.origin);
  const seed = path.join(base, "seed");
  await world.mustGit(base, "clone", world.origin, seed);
  await world.mustGit(seed, "branch", "-M", "main");
  // laid out as the repository is: the launcher and .gitignore at the top, the
  // command and what it reads in app/
  await mkdir(path.join(seed, "app", "updates"), { recursive: true });
  const signersText = signers === undefined ? Object.values(world.keyed).map(key => key.line + "\n").join("") : signers;
  if (seedTag) {
    await run("sh", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "sh", path.join(ROOT, ".."), seedTag, seed], { cwd: base, env: world.env })
      .then(done => assert.equal(done.code, 0, done.stderr));
    if (signersText !== null) await writeFile(path.join(seed, "app", "update-signers"), signersText);
  } else {
    await copyFile(path.join(ROOT, "..", "facilitator"), path.join(seed, "facilitator"));
    if (cli === undefined) await copyFile(path.join(ROOT, "facilitator"), path.join(seed, "app", "facilitator"));
    else await writeFile(path.join(seed, "app", "facilitator"), cli);
    await copyFile(path.join(ROOT, "data_folder.py"), path.join(seed, "app", "data_folder.py"));
    await copyFile(path.join(ROOT, "mac_tools.py"), path.join(seed, "app", "mac_tools.py"));
    await copyFile(path.join(ROOT, "..", ".gitignore"), path.join(seed, ".gitignore"));
    if (signersText !== null) await writeFile(path.join(seed, "app", "update-signers"), signersText);
    await copyFile(path.join(ROOT, "updates", "README.md"), path.join(seed, "app", "updates", "README.md"));
    await writeFile(path.join(seed, "app", "index.html"), '<html><body><span id="npversion">v0.2.1</span></body></html>\n');
    await writeFile(path.join(seed, "app", "requirements.txt"), "\n");
  }
  for (const [name, text] of Object.entries(seedSteps)) {
    await writeFile(path.join(seed, "app", "updates", name), text);
  }
  await world.mustGit(seed, "add", "-A");
  await world.mustGit(seed, "commit", "-m", "Seed");
  await world.mustGit(seed, "push", "origin", "main");

  await mkdir(path.dirname(world.user));
  await world.mustGit(base, "clone", world.origin, world.user);
  await world.mustGit(base, "clone", world.origin, world.dev);
  if (world.key) {
    await world.mustGit(world.dev, "config", "gpg.format", "ssh");
    await world.mustGit(world.dev, "config", "user.signingkey", world.key.file);
    await world.mustGit(world.dev, "config", "commit.gpgsign", "true");
  }
  world.port = await freePort();
  await mkdir(path.join(world.user, "data"));
  await writeFile(path.join(world.user, "data", "run.config.json"), JSON.stringify({ port: world.port, lanes: [] }));
  // the launcher at the top, which the command link and an older update run
  world.cli = path.join(world.user, "facilitator");
  world.appCli = path.join(world.user, "app", "facilitator");

  // the maintainer's side: write files in dev, commit and push. Signed with
  // the maintainer's key unless key names another one, or is null: unsigned
  world.push = async (files, message = "Update", { key } = {}) => {
    await world.mustGit(world.dev, "pull", "--ff-only");
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(world.dev, name)), { recursive: true });
      await writeFile(path.join(world.dev, name), text);
    }
    await world.mustGit(world.dev, "add", "-A");
    const signer = key ? ["-c", `user.signingkey=${key.file}`] : [];
    const unsigned = key === null ? ["--no-gpg-sign"] : [];
    await world.mustGit(world.dev, ...signer, "commit", ...unsigned, "-m", message);
    await world.mustGit(world.dev, "push", "origin", "main");
    return world.mustGit(world.dev, "rev-parse", "HEAD");
  };
  world.head = () => world.mustGit(world.user, "rev-parse", "HEAD");
  // from a folder that is not the checkout: the command finds its own folder
  world.update = (extraEnv = {}, ...args) =>
    run("python3", [world.cli, "update", ...args], { cwd: base, env: { ...world.env, ...extraEnv } });
  world.uvCalls = async () => (existsSync(world.uvLog) ? (await readFile(world.uvLog, "utf8")).trim().split("\n") : []);
  world.markers = async () => (existsSync(world.marker) ? (await readFile(world.marker, "utf8")).trim().split("\n") : []);
  world.record = async () => JSON.parse(await readFile(path.join(world.user, "data", ".facilitator-updates.json"), "utf8"));
  return world;
}

function sectionTitles(text: string) {
  return text.split("\n").filter(line => /^\d\. \S/.test(line));
}

function assertNoPullOrEnvironmentOutput(text: string) {
  for (const gone of ["2. Pull", "3. Python environment", "pulls only forward", "syncs the .venv",
    "Moved forward", "No new commits upstream", "uv found", "Environment found", "Environment created",
    "Creating the environment", "Syncing packages", "Packages synced", "Setting up the Python 3.14 environment",
    "Python 3.14.10 environment ready", "Installing the packages Facilitator needs", "Packages installed", "uv noise"]) {
    assert.ok(!text.includes(gone), `${gone} is not printed:\n${text}`);
  }
}

const STEP_SH: (word: string) => string = word => `echo ${word} >> "$UPDATE_TEST_MARKER"\n`;
const STEP_PY: (word: string) => string = word => `import os\nwith open(os.environ["UPDATE_TEST_MARKER"], "a") as f:\n    f.write("${word}\\n")\n`;

async function newVersionAndCli(world: CliUpdateWorld, extra: Record<string, string> = {}) {
  const cli = await readFile(path.join(world.dev, "app", "facilitator"), "utf8");
  const changed = cli.replace(RELOAD_LINE, `${RELOAD_LINE} (from the pulled code)`);
  assert.notEqual(changed, cli, "the reload line is in the CLI");
  return {
    "app/facilitator": changed,
    "app/index.html": '<html><body><span id="npversion">v0.2.2</span></body></html>\n',
    ...extra,
  };
}

test("a clean pull runs the new steps once, from the pulled code, and not again", async () => {
  const world = await makeWorld();
  const pushed = await world.push(await newVersionAndCli(world, {
    "app/updates/0001-mark.sh": STEP_SH("sh"),
    "app/updates/0002-mark.py": STEP_PY("py"),
  }));
  const link = path.join(world.base, "installed-bin", "facilitator");
  await mkdir(path.dirname(link));
  await symlink(world.cli, link);

  const first = await run("python3", [link, "update"], { cwd: world.base, env: world.env });
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.match(first.stdout, /Branch main follows origin\/main\./);
  assert.deepEqual(sectionTitles(first.stdout), ["1. Checkout", "2. Update steps", "3. Board"]);
  assertNoPullOrEnvironmentOutput(first.stdout);
  assert.ok(!first.stderr.includes("uv noise"), "uv's own output is held back on success");
  assert.match(first.stdout, /0001-mark\.sh done\./);
  assert.match(first.stdout, /0002-mark\.py done\./);
  assert.match(first.stdout, /Old version: v0\.2\.1\nNew version: v0\.2\.2\n/);
  assert.ok(first.stdout.includes(`${RELOAD_LINE} (from the pulled code)`),
    "the hand-over ran the pulled code's own text, not the old code's");
  assert.match(first.stdout, /The board is not running on port \d+, so it was not started\./);
  assert.equal(await world.head(), pushed);
  assert.deepEqual(await world.markers(), ["sh", "py"]);
  assert.deepEqual(Object.keys((await world.record()).ran), ["0001-mark.sh", "0002-mark.py"]);
  assert.deepEqual(await world.uvCalls(), envCalls(world));
  assert.equal(await world.mustGit(world.user, "status", "--porcelain"), "", "the record and .venv are ignored");

  await world.push({ "app/updates/0003-mark.sh": STEP_SH("three") });
  const second = await world.update();
  assert.equal(second.code, 0, second.stdout + second.stderr);
  assert.deepEqual(await world.markers(), ["sh", "py", "three"], "only the new step ran");
  assert.deepEqual(Object.keys((await world.record()).ran), ["0001-mark.sh", "0002-mark.py", "0003-mark.sh"]);
});

test("a dirty checkout is refused and nothing is changed", async () => {
  const world = await makeWorld();
  const before = await world.head();
  const edited = path.join(world.user, "app", "index.html");
  await writeFile(edited, "<html>edited by hand</html>\n");
  await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /This checkout has uncommitted changes\./);
  assert.match(result.stderr, /index\.html/);
  assert.match(result.stderr, /Nothing was changed\./);
  assert.equal(await world.head(), before);
  assert.equal(await readFile(edited, "utf8"), "<html>edited by hand</html>\n");
  assert.equal(existsSync(path.join(world.user, "app", "updates", "0001-mark.sh")), false);
  assert.equal(existsSync(path.join(world.user, "data", ".facilitator-updates.json")), false);
  assert.deepEqual(await world.markers(), []);
  assert.deepEqual(await world.uvCalls(), []);
});

test("an untracked file does not block the update and is left alone", async () => {
  const world = await makeWorld();
  const notes = path.join(world.user, "notes.txt");
  await writeFile(notes, "mine\n");
  await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await readFile(notes, "utf8"), "mine\n");
  assert.deepEqual(await world.markers(), ["sh"]);
});

test("a history that cannot fast-forward is refused, and no merge or rebase happens", async () => {
  const world = await makeWorld();
  await world.mustGit(world.user, "config", "pull.rebase", "true");
  await writeFile(path.join(world.user, "local.txt"), "local\n");
  await world.mustGit(world.user, "add", "local.txt");
  await world.mustGit(world.user, "commit", "-m", "Local work");
  const before = await world.head();
  await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /cannot be moved forward on its own/);
  assert.match(result.stderr, /Nothing was changed\./);
  assert.equal(await world.head(), before);
  assert.equal(await world.mustGit(world.user, "rev-list", "--merges", "HEAD"), "");
  assert.equal(await world.mustGit(world.user, "log", "-1", "--format=%s"), "Local work");
  assert.equal(await readFile(path.join(world.user, "local.txt"), "utf8"), "local\n");
  assert.deepEqual(await world.markers(), []);
  assert.deepEqual(await world.uvCalls(), []);
});

test("a failing step stops the update, is not recorded, and runs again next time", async () => {
  const world = await makeWorld();
  await world.push({
    "app/updates/0001-flaky.sh": '[ -e "$UPDATE_TEST_FLAG" ] || { echo "flaky step failing" >&2; exit 3; }\n' + STEP_SH("flaky"),
    "app/updates/0002-after.sh": STEP_SH("after"),
  });

  const first = await world.update({ UPDATE_TEST_FLAG: world.flag });
  assert.notEqual(first.code, 0);
  assert.match(first.stderr, /flaky step failing/);
  assert.match(first.stderr, /Update step 0001-flaky\.sh failed\./);
  assert.match(first.stderr, /runs again next time/);
  assert.match(first.stderr, /The board was not restarted\. Once the update goes through, run: facilitator restart/);
  assert.deepEqual(await world.markers(), [], "the step after the failing one waited");
  assert.equal(existsSync(path.join(world.user, "data", ".facilitator-updates.json")), false);

  await writeFile(world.flag, "");
  const second = await world.update({ UPDATE_TEST_FLAG: world.flag });
  assert.equal(second.code, 0, second.stdout + second.stderr);
  assertNoPullOrEnvironmentOutput(second.stdout);
  assert.match(second.stdout, /0001-flaky\.sh done\./);
  assert.deepEqual(await world.markers(), ["flaky", "after"]);
  assert.deepEqual(Object.keys((await world.record()).ran), ["0001-flaky.sh", "0002-after.sh"]);
});

test("a pull that fails still prints its error and what to do", async () => {
  const world = await makeWorld();
  await rm(world.origin, { recursive: true, force: true });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /git could not pull origin\/main\./);
  assert.match(result.stderr, /Nothing was changed\./);
  assert.match(result.stderr, /Fix that, then run facilitator update again\./);
  assert.deepEqual(sectionTitles(result.stdout), ["1. Checkout"]);
  assert.deepEqual(await world.uvCalls(), []);
});

test("an environment sync that fails still prints uv's output, the error and what to do", async () => {
  const world = await makeWorld();
  await writeFile(path.join(world.bin, "uv"), fakeUv({ failSync: true }));
  const pushed = await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /no matching distribution for nothing/);
  assert.match(result.stderr, /uv could not sync requirements\.txt\./);
  assert.match(result.stderr, /See the output above, then run \.\/install\.sh again\./);
  assert.match(result.stderr, /The board was not restarted\. Once the update goes through, run: facilitator restart/);
  assert.deepEqual(sectionTitles(result.stdout), ["1. Checkout"]);
  assert.equal(await world.head(), pushed, "the pull still ran");
  assert.deepEqual(await world.markers(), [], "no step ran after the failed sync");
});

test("a uv too old for Python 3.14.10, as Homebrew's is, makes the update fetch the pinned uv, and a fetch that fails stops it in one line, before .venv is touched", async () => {
  const world = await makeWorld();
  await writeFile(path.join(world.bin, "uv"), fakeUv({ version: "0.11.18" }));
  // no network here: the uv installer's download fails, as it would offline
  await writeFile(path.join(world.bin, "curl"), '#!/bin/sh\necho "curl: (6) Could not resolve host: astral.sh" >&2\nexit 6\n');
  await chmod(path.join(world.bin, "curl"), 0o755);
  const pushed = await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.ok(result.stdout.includes("uv 0.11.18 is too old to install Python 3.14.10.\n"
    + "Installing uv 0.13.8 with the astral.sh installer into your home.\n"), result.stdout);
  assert.ok(result.stderr.includes("⚠ Could not download the uv installer.\n"), result.stderr);
  assert.match(result.stderr, /The board was not restarted\. Once the update goes through, run: facilitator restart/);
  assert.equal(await world.head(), pushed, "the pull still ran");
  assert.deepEqual(await world.uvCalls(), ["--version"], "uv was used anyway");
  assert.equal(existsSync(path.join(world.user, "data", ".venv")), false);
  assert.deepEqual(await world.markers(), [], "no step ran");
});

test("a branch with no upstream is refused and the command to set one is named", async () => {
  const world = await makeWorld();
  await world.mustGit(world.user, "branch", "--unset-upstream");
  const before = await world.head();
  await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Branch main has no upstream/);
  assert.match(result.stderr, /git branch --set-upstream-to=origin\/main/);
  assert.equal(await world.head(), before);
  assert.deepEqual(await world.markers(), []);
  assert.deepEqual(await world.uvCalls(), []);
});

test("a checkout that is not on a branch is refused", async () => {
  const world = await makeWorld();
  await world.mustGit(world.user, "checkout", "--detach");
  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /not on a branch/);
  assert.deepEqual(await world.uvCalls(), []);
});

test("a folder that is not a git checkout is refused", async () => {
  const world = await makeWorld();
  // a copy laid out as a checkout, with no git behind it
  const loose = path.join(world.base, "loose");
  await mkdir(path.join(loose, "app"), { recursive: true });
  await copyFile(path.join(ROOT, "..", "facilitator"), path.join(loose, "facilitator"));
  await copyFile(path.join(ROOT, "facilitator"), path.join(loose, "app", "facilitator"));
  await copyFile(path.join(ROOT, "data_folder.py"), path.join(loose, "app", "data_folder.py"));
  await copyFile(path.join(ROOT, "mac_tools.py"), path.join(loose, "app", "mac_tools.py"));
  const result = await run("python3", [path.join(loose, "facilitator"), "update"], { cwd: world.base, env: world.env });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /This folder is not a git checkout/);
  assert.deepEqual(await world.uvCalls(), []);
});

test("with nothing to pull it still runs pending steps once, and does not restart", async () => {
  const world = await makeWorld({ seedSteps: { "0001-mark.sh": STEP_SH("sh") } });
  const before = await world.head();

  const first = await world.update();
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assertNoPullOrEnvironmentOutput(first.stdout);
  assert.deepEqual(await world.uvCalls(), envCalls(world), "the environment sync still ran");
  assert.match(first.stdout, /0001-mark\.sh done\./);
  assert.match(first.stdout, /Nothing was pulled, so the board was left as it is\./);
  assert.match(first.stdout, /Already up to date \(v0\.2\.1\)\./);
  assert.ok(!first.stdout.includes(RELOAD_LINE));
  assert.ok(!first.stdout.includes("Old version"));
  assert.equal(await world.head(), before);
  assert.deepEqual(await world.markers(), ["sh"]);

  const second = await world.update();
  assert.equal(second.code, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /No new update steps\./);
  assert.deepEqual(await world.markers(), ["sh"], "the step did not run again");
});

test("a record file that cannot be read stops the update before any step runs", async () => {
  const world = await makeWorld({ seedSteps: { "0001-mark.sh": STEP_SH("sh") } });
  await writeFile(path.join(world.user, "data", ".facilitator-updates.json"), "not json");
  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /\.facilitator-updates\.json is invalid\./);
  assert.deepEqual(await world.markers(), []);
});

test("files in updates that are not numbered steps are ignored, and steps run in name order", async () => {
  const world = await makeWorld({
    seedSteps: {
      "0010-last.sh": STEP_SH("ten"),
      "0002-first.sh": STEP_SH("two"),
      "notes.sh": STEP_SH("never"),
      "003-short.sh": STEP_SH("never"),
      "0004-wrong.txt": "never\n",
    },
  });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(await world.markers(), ["two", "ten"]);
});

test("update takes no options and the help text lists the command", async () => {
  const world = await makeWorld();
  const refused = await world.update({}, "--force");
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /update takes no options; got --force\./);
  assert.deepEqual(await world.uvCalls(), []);

  const help = await world.update({}, "--help");
  assert.equal(help.code, 0);
  assert.match(help.stdout, /usage: facilitator update/);
  // says what update does in the downloaded app's board folder as well as in a clone
  assert.match(help.stdout, /board folder of the Facilitator app you downloaded/);
  assert.match(help.stdout, /In a cloned folder: bring this checkout up to date\./);

  const listed = await run("python3", [world.cli, "help"], { cwd: world.base, env: world.env });
  assert.match(listed.stderr, /facilitator update\n/);
});

test("the restart is only through the safe restart, only when pulled and running, and never after a failed step", async () => {
  const world = await makeWorld();
  const code = `
import contextlib, importlib.machinery, importlib.util, io, json, sys
loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(world.appCli)})
spec = importlib.util.spec_from_loader(loader.name, loader)
cli = importlib.util.module_from_spec(spec)
loader.exec_module(cli)

calls = []
def never(*a, **k):
    raise AssertionError("touched a real server")
cli.state = never
cli.start_server = never
cli.stop_server = never
cli.ensure_uv = lambda quiet=False: "/fake/uv"
STOPPED = [False]   # whether the .venv rebuild stopped the board, as ensure_env reports it
def fake_env(uv, quiet=False):
    calls.append("env")
    cli.env_stopped_board = STOPPED[0]
    return STOPPED[0]
cli.ensure_env = fake_env
RUNNING = [True]
cli.board_running = lambda port: RUNNING[0]
REFUSE = [None]
THROUGH_APP = [False]   # whether the restart went through the running app, as restart_through_app marks it
def fake_restart(args):
    calls.append(args)
    if REFUSE[0]:
        raise SystemExit(REFUSE[0])
    if THROUGH_APP[0]:
        cli.reloaded_in_app = True
    print("Board restarted.")
cli.cmd_restart = fake_restart

def scenario(pulled, running, refuse=None, stopped=False, through_app=False):
    del calls[:]
    RUNNING[0] = running
    REFUSE[0] = refuse
    STOPPED[0] = stopped
    THROUGH_APP[0] = through_app
    cli.reloaded_in_app = False
    cli.env_stopped_board = False
    out, err = io.StringIO(), io.StringIO()
    exit_code = None
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            cli.cmd_update_steps(["_update-steps", "--from-version", "v0.2.1"] + (["--pulled"] if pulled else []))
        except SystemExit as stop:
            exit_code = stop.code
    return {"calls": list(calls), "out": out.getvalue(), "err": err.getvalue(), "exit": exit_code}

results = {
    "pulled_running": scenario(True, True),
    "pulled_app": scenario(True, True, through_app=True),
    "pulled_down": scenario(True, False),
    "current_running": scenario(False, True),
    "refused": scenario(True, True, "restart: port 1 is still held by something; nothing new was started"),
    "rebuilt_current": scenario(False, False, stopped=True),
    "rebuilt_pulled": scenario(True, False, stopped=True),
}
step = cli.UPDATES_DIR / "0001-fails.sh"
step.write_text("exit 7\\n")
results["failed_step"] = scenario(True, True)
results["rebuilt_failed_step"] = scenario(False, False, stopped=True)
print(json.dumps(results))
`;
  const result = await run("python3", ["-c", code], { cwd: world.user, env: world.env });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const r = JSON.parse(result.stdout.trim().split("\n").at(-1)!);

  assert.deepEqual(r.pulled_running.calls, ["env", ["restart"]]);
  assert.equal(r.pulled_running.exit, null);
  assert.equal(r.pulled_running.out.split("Board restarted.").length - 1, 1,
    "the restart was announced more than once: " + r.pulled_running.out);
  assert.match(r.pulled_running.out, /Old version: v0\.2\.1\nNew version: v0\.2\.1\n/);
  assert.ok(r.pulled_running.out.includes(RELOAD_LINE), r.pulled_running.out);
  assert.ok(!r.pulled_running.out.includes(RELOADED_LINE), r.pulled_running.out);

  assert.deepEqual(r.pulled_app.calls, ["env", ["restart"]]);
  assert.ok(r.pulled_app.out.includes(RELOADED_LINE + "\n"), "a restart through the app still asked for a reload: " + r.pulled_app.out);
  assert.ok(!r.pulled_app.out.includes(RELOAD_LINE), r.pulled_app.out);

  assert.deepEqual(r.pulled_down.calls, ["env"]);
  assert.match(r.pulled_down.out, /The board is not running on port \d+, so it was not started\./);
  assert.match(r.pulled_down.out, /Start it with: facilitator run/);

  assert.deepEqual(r.current_running.calls, ["env"]);
  assert.match(r.current_running.out, /Nothing was pulled, so the board was left as it is\./);

  assert.deepEqual(r.refused.calls, ["env", ["restart"]]);
  assert.equal(r.refused.exit, 1);
  assert.match(r.refused.err, /The board was not restarted\./);
  assert.match(r.refused.err, /restart: port 1 is still held by something/);
  assert.match(r.refused.err, /Restart it yourself with: facilitator restart/);
  assert.match(r.refused.out, /Facilitator updated\./, "the rest of the report is still printed");

  assert.deepEqual(r.failed_step.calls, ["env"], "no restart after a failed step");
  assert.match(String(r.failed_step.exit), /Update step 0001-fails\.sh failed\./);
  assert.match(String(r.failed_step.exit), /The board was not restarted\./);

  // a board the .venv rebuild stopped is started again, pulled or not, and
  // never after a failed step, which then says the board is down
  for (const name of ["rebuilt_current", "rebuilt_pulled"]) {
    assert.deepEqual(r[name].calls, ["env", ["restart"]], name);
    assert.equal(r[name].exit, null, name);
    assert.match(r[name].out, /The board was stopped to rebuild \.venv\. Starting it again\.\n/, name);
    assert.doesNotMatch(r[name].out, /Nothing was pulled|is not running on port/, name);
  }
  assert.deepEqual(r.rebuilt_failed_step.calls, ["env"], "no start after a failed step");
  assert.match(String(r.rebuilt_failed_step.exit),
    /The board was not restarted\. Once the update goes through, run: facilitator restart/);
});

// the command's own functions, loaded from a world's checkout, with the body
// run after them; its last line printed as JSON is the answer
async function drive(world: CliUpdateWorld, body: string, extraEnv: Record<string, string> = {}) {
  const code = `
import contextlib, importlib.machinery, importlib.util, io, json, os, sys, types
loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(world.appCli)})
spec = importlib.util.spec_from_loader(loader.name, loader)
cli = importlib.util.module_from_spec(spec)
loader.exec_module(cli)
${body}
`;
  const result = await run("python3", ["-c", code], { cwd: world.user, env: { ...world.env, ...extraEnv } });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout.trim().split("\n").at(-1)!);
}

test("the board's own code is its Python in app/ and its requirements, and nothing else", async () => {
  const world = await makeWorld();
  const paths = {
    "app/server.py": true, "app/usage_counts.py": true, "app/updates/0007-tool.py": true,
    "app/requirements.txt": true, "app/requirements-search.txt": true,
    "app/index.html": false, "app/m.html": false, "app/card-logic.js": false, "app/card-tokens.css": false,
    "app/facilitator": false, "app/updates/README.md": false, "app/updates/0008-tool.sh": false,
    "app/tests/test_update_check.py": false, "app/tools/readme-header/generate.py": false,
    ".agents/skills/facilitator/scripts/link.py": false, "app/agent_operator/agent_operator.py": false, "facilitator": false, "install.sh": false,
    "docs/install.md": false, "README.md": false,
  };
  const r = await drive(world, `
paths = ${JSON.stringify(Object.keys(paths))}
print(json.dumps({
    "files": {p: cli.server_file(p) for p in paths},
    "pages": cli.restart_needed(["app/index.html", "app/card-logic.js"], []),
    "server": cli.restart_needed(["app/index.html", "app/server.py"], []),
    "steps": cli.restart_needed(["app/index.html"], ["0007-tool.sh"]),
    "unknown": cli.restart_needed(None, []),
    "nothing": cli.restart_needed([], []),
}))`);
  assert.deepEqual(r.files, paths);
  assert.equal(r.pages, false, "a page-only pull restarts the board");
  assert.equal(r.server, true);
  assert.equal(r.steps, true, "steps that ran change what the board runs with");
  assert.equal(r.unknown, true, "changes that cannot be read must count as changed");
  assert.equal(r.nothing, false);
});

test("a pull that changed only pages leaves the board running, and one that changed its code restarts it", async () => {
  const world = await makeWorld();
  await world.push({ "app/index.html": '<html><body><span id="npversion">v0.2.2</span></body></html>\n',
                     "app/card-logic.js": "// new page code\n" });
  const pages = await world.update();
  assert.equal(pages.code, 0, pages.stdout + pages.stderr);
  assert.match(pages.stdout, /⊘ The board's own code did not change, so it was not restarted\./);
  assert.doesNotMatch(pages.stdout, /is not running on port|Restarting it/);
  assert.match(pages.stdout, /Old version: v0\.2\.1\nNew version: v0\.2\.2\n/);
  assert.ok(pages.stdout.includes(RELOAD_LINE), "the reminder to reload goes");
  assert.doesNotMatch(pages.stdout, /@stage/, "a terminal update printed the board's stage lines");

  for (const changed of [{ "app/server.py": "# the server, changed\n" }, { "app/requirements.txt": "# one more\n" }] as Record<string, string>[]) {
    await world.push(changed);
    const code = await world.update();
    assert.equal(code.code, 0, code.stdout + code.stderr);
    assert.match(code.stdout, /The board is not running on port \d+, so it was not started\./,
      `${Object.keys(changed)[0]} did not count as the board's code`);
    assert.doesNotMatch(code.stdout, /own code did not change/);
  }
});

test("an update the board started writes its stages in order, and the same with a running board restarts it", async () => {
  const world = await makeWorld();
  await world.push({ "app/index.html": '<html><body><span id="npversion">v0.2.2</span></body></html>\n' });
  const result = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  const stages = result.stdout.split("\n").filter(line => line.startsWith("@stage "));
  assert.deepEqual(stages, ["@stage downloading", "@stage setting-up"], "a page-only update said it restarts");

  const refused = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" }, "--force");
  assert.notEqual(refused.code, 0, "update took an option");

  // the steps half with the board running and a pull that changed its code
  const before = await world.head();
  const after = await world.push({ "app/server.py": "# the server, changed\n" });
  await world.mustGit(world.user, "pull", "--ff-only");
  const r: { calls: string[]; out: string } = await drive(world, `
calls = []
cli.ensure_uv = lambda quiet=False: "/fake/uv"
cli.ensure_env = lambda uv, quiet=False: False
cli.board_running = lambda port: True
cli.load_config = lambda: {"port": 9, "lanes": []}
cli.server_process = lambda port: ((4242, "server"), None)
cli.board_elsewhere = lambda port: None
cli.stop_server = lambda owner, port: calls.append("restart")
cli.port_free = lambda port: True
cli.start_and_confirm = lambda port: (None, None)
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.cmd_update_steps(["_update-steps", "--from-version", "v0.2.1", "--pulled", "--from-commit", ${JSON.stringify(before)}])
print(json.dumps({"calls": calls, "out": out.getvalue()}))`, { FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.notEqual(before, after);
  assert.deepEqual(r.calls, ["restart"]);
  assert.deepEqual(r.out.split("\n").filter(line => line.startsWith("@stage ")), ["@stage restarting"]);
  assert.ok(r.out.indexOf("@stage restarting") < r.out.indexOf("Board restarted."), "the stage came after the restart");
});

test("a restart for an update, from a terminal or the board, opens nothing with no app installed, and the board it starts is not marked", async () => {
  const world = await makeWorld();
  const harness = (fromBoard: boolean) => `
calls = []
cli.FROM_BOARD = ${fromBoard ? "True" : "False"}
cli.load_config = lambda: {"port": 9, "lanes": []}
cli.server_process = lambda port: ((4242, "server"), None)
cli.board_elsewhere = lambda port: None
cli.stop_server = lambda owner, port: None
cli.port_free = lambda port: True
cli.start_and_confirm = lambda port: (None, None)
cli.open_desktop_app = lambda bundle, dry, background=False: calls.append("opened the app")
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.cmd_restart(["restart"])
seen = {}
class Child:
    def __init__(self, argv, **kw):
        seen["env"] = kw.get("env")
os.environ[cli.FROM_BOARD_VARIABLE] = "1"
cli.subprocess = types.SimpleNamespace(Popen=Child, DEVNULL=-3)
cli.start_server()
print(json.dumps({"calls": calls, "out": out.getvalue(), "marked": cli.FROM_BOARD_VARIABLE in seen["env"],
                  "env": bool(seen["env"])}))`;
  const terminal = await drive(world, harness(false));
  assert.deepEqual(terminal.calls, [], "a restart from the terminal opened something");
  assert.equal(terminal.out, "Board restarted.\n", "a restart from the terminal still asks for a reload");
  const board = await drive(world, harness(true));
  assert.deepEqual(board.calls, [], "an update the board started opened something");
  assert.equal(board.out, "@stage restarting\nBoard restarted.\n", "the stage line comes from the restart itself");
  assert.equal(board.marked, false, "the board started by the update carries its mark");
  assert.equal(board.env, true);
});

// ---- signed updates: an update moves only to a commit on main that a key in
// app/update-signers signed, as that file stands in the version installed

const UNSIGNED = "⚠ The newest version is not signed by Facilitator's maintainer, so nothing was changed.";
const NO_KEY = "⚠ No release signing key is listed yet in app/update-signers, so no update can be checked "
  + "and nothing was changed.";
const WAITS = "⊘ 1 newer commit on main is not signed by Facilitator's maintainer, so it waits for the next signed version.";
// the last commit before the check: an update from it is done by its own code
const PRE_CHECK = "31c42d77e0980c8826d95910317ca9ff68b1ee92";
const page: (version: string) => string = version => `<html><body><span id="npversion">${version}</span></body></html>\n`;
// the first refusal line, the one the board shows when an update it started stops
const firstRefusal: (text: string) => string | undefined = text => text.split("\n").find(line => line.startsWith("⚠ "));

// one update that must refuse with that line and change nothing: the
// checkout, its files, uv and the steps all as they were just before it
async function assertRefused(world: CliUpdateWorld, line: string, extraEnv: Record<string, string> = {}) {
  const before = await world.head();
  const uv = await world.uvCalls();
  const marked = await world.markers();
  const result = await world.update(extraEnv);
  assert.notEqual(result.code, 0, result.stdout + result.stderr);
  assert.equal(firstRefusal(result.stderr), line, result.stderr);
  assert.deepEqual(sectionTitles(result.stdout), ["1. Checkout"]);
  assert.equal(await world.head(), before, "the checkout moved");
  assert.equal(await world.mustGit(world.user, "status", "--porcelain"), "");
  assert.deepEqual(await world.uvCalls(), uv, "the update went on after refusing");
  assert.deepEqual(await world.markers(), marked);
  return result;
}

test("a signed tip updates and the check adds nothing to what is printed", async () => {
  const world = await makeWorld();
  const signed = await world.push({ "app/index.html": page("v0.2.2"), "app/updates/0001-mark.sh": STEP_SH("sh") });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await world.head(), signed);
  assert.match(result.stdout, /New version: v0\.2\.2\n/);
  assert.deepEqual(await world.markers(), ["sh"]);
  assert.doesNotMatch(result.stdout + result.stderr, /signed|signing/);
});

test("an unsigned tip over a signed commit moves to the signed one, and the unsigned one rides along with the next", async () => {
  const world = await makeWorld();
  const signed = await world.push({ "app/index.html": page("v0.2.2"), "app/updates/0001-mark.sh": STEP_SH("sh") }, "Release");
  await world.push({ "README.md": "edited on GitHub's website\n" }, "Update README.md", { key: null });

  const first = await world.update();
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.equal(await world.head(), signed);
  assert.ok(first.stdout.includes(WAITS + "\n"), first.stdout);
  assert.match(first.stdout, /New version: v0\.2\.2\n/);
  assert.deepEqual(await world.markers(), ["sh"]);
  assert.equal(existsSync(path.join(world.user, "README.md")), false);

  // the same version upstream, only not signed: nothing to refuse, nothing taken
  const again = await world.update();
  assert.equal(again.code, 0, again.stdout + again.stderr);
  assert.equal(await world.head(), signed);
  assert.ok(again.stdout.includes(WAITS + "\n"), again.stdout);
  assert.match(again.stdout, /Already up to date \(v0\.2\.2\)\./);

  const next = await world.push({ "app/index.html": page("v0.2.3") }, "Release");
  const third = await world.update();
  assert.equal(third.code, 0, third.stdout + third.stderr);
  assert.equal(await world.head(), next);
  assert.equal(await readFile(path.join(world.user, "README.md"), "utf8"), "edited on GitHub's website\n");
  assert.doesNotMatch(third.stdout, /not signed/);
});

test("with nothing newer signed and a newer version upstream it refuses and changes nothing", async () => {
  const world = await makeWorld();
  await world.push({ "app/index.html": page("v0.2.2"), "app/updates/0001-mark.sh": STEP_SH("sh") }, "Unsigned", { key: null });
  await assertRefused(world, UNSIGNED);
  assert.equal(existsSync(path.join(world.user, "app", "updates", "0001-mark.sh")), false);
  assert.equal(await readFile(path.join(world.user, "app", "index.html"), "utf8"), page("v0.2.1"));
});

test("a commit signed by a key not on the list is refused", async () => {
  const world = await makeWorld();
  const stranger = await makeKey(world, "stranger");
  await world.push({ "app/index.html": page("v0.2.2") }, "Signed by a stranger", { key: stranger });
  await assertRefused(world, UNSIGNED);
});

test("an unsigned commit that adds a key to the list is refused, and the key it adds is not trusted after it", async () => {
  const world = await makeWorld();
  const stranger = await makeKey(world, "stranger");
  await world.push({ "app/update-signers": `${world.key!.line}\n${stranger.line}\n`, "app/index.html": page("v0.2.2") },
    "Add a key", { key: null });
  await assertRefused(world, UNSIGNED);

  await world.push({ "app/index.html": page("v0.2.3") }, "Signed by the added key", { key: stranger });
  await assertRefused(world, UNSIGNED);
  assert.equal(await readFile(path.join(world.user, "app", "update-signers"), "utf8"), `${world.key!.line}\n`);
});

// a branch off main in dev, its commits each signed with the key given or
// unsigned for null, then merged into main by the maintainer's signed merge,
// as a release merges premain, and pushed
async function mergedRelease(world: CliUpdateWorld, commits: [Record<string, string>, CliUpdateKey | null][]) {
  await world.mustGit(world.dev, "pull", "--ff-only");
  await world.mustGit(world.dev, "checkout", "-q", "-b", "premain");
  for (const [files, key] of commits) {
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(world.dev, name), text);
    await world.mustGit(world.dev, "add", "-A");
    if (key) await world.mustGit(world.dev, "-c", `user.signingkey=${key.file}`, "commit", "-q", "-m", "On premain");
    else await world.mustGit(world.dev, "commit", "-q", "--no-gpg-sign", "-m", "On premain");
  }
  await world.mustGit(world.dev, "checkout", "-q", "main");
  await world.mustGit(world.dev, "merge", "-q", "--no-ff", "-S", "-m", "Release", "premain");
  await world.mustGit(world.dev, "branch", "-q", "-D", "premain");
  await world.mustGit(world.dev, "push", "origin", "main");
  assert.match(await world.mustGit(world.dev, "cat-file", "commit", "HEAD"), /^gpgsig /m, "the merge is signed");
  return world.mustGit(world.dev, "rev-parse", "HEAD");
}

test("a signed merge does not trust a key an unsigned commit inside it added, until a signed commit puts the list back", async () => {
  const world = await makeWorld();
  const stranger = await makeKey(world, "stranger");
  await mergedRelease(world, [[{ "app/update-signers": `${world.key!.line}\n${stranger.line}\n`,
    "app/index.html": page("v0.2.2") }, null]]);
  await assertRefused(world, UNSIGNED);

  await world.push({ "app/index.html": page("v0.2.3") }, "Signed by the added key", { key: stranger });
  await assertRefused(world, UNSIGNED);
  assert.equal(await readFile(path.join(world.user, "app", "update-signers"), "utf8"), `${world.key!.line}\n`);

  // the maintainer signs the list back to what it was: that commit is taken,
  // and the key the unsigned commit added counts for nothing after it
  const back = await world.push({ "app/update-signers": `${world.key!.line}\n` }, "Put the list back");
  await world.push({ "app/index.html": page("v0.2.4") }, "Signed by the added key again", { key: stranger });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await world.head(), back);
  assert.ok(result.stdout.includes(WAITS + "\n"), result.stdout);
});

test("a commit a listed key signed does not trust a key an unsigned commit before it added", async () => {
  const world = await makeWorld();
  const stranger = await makeKey(world, "stranger");
  await world.push({ "app/update-signers": `${world.key!.line}\n${stranger.line}\n` }, "Add a key", { key: null });
  await world.push({ "app/index.html": page("v0.2.2") }, "Release");
  await world.push({ "app/index.html": page("v0.2.3") }, "Signed by the added key", { key: stranger });
  await assertRefused(world, UNSIGNED);
  assert.equal(await readFile(path.join(world.user, "app", "update-signers"), "utf8"), `${world.key!.line}\n`);
});

test("a key a listed key signed onto the list counts inside a signed merge, with unsigned commits beside it", async () => {
  const world = await makeWorld();
  const next = await makeKey(world, "next");
  await mergedRelease(world, [[{ "app/update-signers": `${world.key!.line}\n${next.line}\n` }, world.key!],
    [{ "app/index.html": page("v0.2.2") }, null]]);
  const signed = await world.push({ "app/index.html": page("v0.2.3") }, "Signed by the next key", { key: next });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await world.head(), signed);
  assert.match(result.stdout, /New version: v0\.2\.3\n/);
});

test("a signed commit that changes the list is accepted, and the next update uses the new list", async () => {
  const world = await makeWorld();
  const next = await makeKey(world, "next");
  const handed = await world.push({ "app/update-signers": `${next.line}\n` }, "Hand releases to the next key");
  const first = await world.update();
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.equal(await world.head(), handed);

  // the old key is off the list now
  await world.push({ "app/index.html": page("v0.2.2") }, "Signed by the old key");
  await assertRefused(world, UNSIGNED);

  const signed = await world.push({ "app/index.html": page("v0.2.3") }, "Signed by the new key", { key: next });
  const last = await world.update();
  assert.equal(last.code, 0, last.stdout + last.stderr);
  assert.equal(await world.head(), signed);
});

test("a key taken off the list is refused after that commit, within the same update", async () => {
  const world = await makeWorld({ listed: ["maintainer", "spare"] });
  const removed = await world.push({ "app/update-signers": `${world.key!.line}\n` }, "Take the spare off the list");
  await world.push({ "app/index.html": page("v0.2.2") }, "Signed by the spare", { key: world.keyed.spare });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await world.head(), removed, "a key the list had dropped was still taken");
  assert.ok(result.stdout.includes(WAITS + "\n"), result.stdout);
});

test("a rewritten history is refused as before, even when signed", async () => {
  const world = await makeWorld();
  const first = await world.push({ "app/index.html": page("v0.2.2") }, "Release");
  assert.equal((await world.update()).code, 0);
  assert.equal(await world.head(), first);

  await world.mustGit(world.dev, "reset", "--hard", "HEAD~1");
  await writeFile(path.join(world.dev, "app", "index.html"), page("v0.2.3"));
  await world.mustGit(world.dev, "commit", "-am", "Another history, signed");
  await world.mustGit(world.dev, "push", "--force", "origin", "main");

  const result = await world.update();
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /This checkout cannot be moved forward on its own\./);
  assert.match(result.stderr, /or the upstream's history was rewritten\./);
  assert.equal(await world.head(), first);
});

test("the person's own git settings do not change the answer: another ssh program, list, format, gpg or trust level", async () => {
  const world = await makeWorld();
  const stranger = await makeKey(world, "stranger");
  const ran = path.join(world.base, "programs-ran.txt");
  const fakeSsh = path.join(world.bin, "accept-ssh");
  await writeFile(fakeSsh, `#!/bin/sh\necho ssh >> ${JSON.stringify(ran)}\n`
    + 'echo \'Good "git" signature for stranger with ED25519 key SHA256:x\'\nexit 0\n');
  const fakeGpg = path.join(world.bin, "accept-gpg");
  await writeFile(fakeGpg, `#!/bin/sh\necho gpg >> ${JSON.stringify(ran)}\n`
    + 'echo "[GNUPG:] NEWSIG"\necho "[GNUPG:] GOODSIG ABCDEF0123456789 Someone"\n'
    + 'echo "[GNUPG:] VALIDSIG 0123456789ABCDEF0123456789ABCDEF01234567 2023-01-01 1700000000 0 4 0 1 10 00 '
    + '0123456789ABCDEF0123456789ABCDEF01234567"\necho "[GNUPG:] TRUST_ULTIMATE 0 pgp"\nexit 0\n');
  await chmod(fakeSsh, 0o755);
  await chmod(fakeGpg, 0o755);
  const theirs = path.join(world.base, "their-signers");
  await writeFile(theirs, `${stranger.line}\n`);
  for (const [name, value] of [["gpg.format", "openpgp"], ["gpg.ssh.program", fakeSsh],
    ["gpg.ssh.allowedSignersFile", theirs], ["gpg.program", fakeGpg], ["gpg.minTrustLevel", "ultimate"]]) {
    await world.mustGit(world.user, "config", name, value);
  }

  await world.push({ "app/index.html": page("v0.2.2") }, "Signed by a stranger", { key: stranger });
  await assertRefused(world, UNSIGNED);

  // a commit carrying a PGP signature their gpg would call good
  await world.mustGit(world.dev, "pull", "--ff-only");
  const tree = await world.mustGit(world.dev, "rev-parse", "HEAD^{tree}");
  const parent = await world.mustGit(world.dev, "rev-parse", "HEAD");
  const object = path.join(world.base, "pgp-commit");
  await writeFile(object, `tree ${tree}\nparent ${parent}\nauthor Test <test@example.com> 1700000000 +0000\n`
    + "committer Test <test@example.com> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n"
    + " iQEzBAABCAAdFiEEnotarealsignature\n -----END PGP SIGNATURE-----\n\nSigned with PGP\n");
  const pgp = await world.mustGit(world.dev, "hash-object", "-t", "commit", "-w", object);
  await world.mustGit(world.dev, "reset", "--hard", pgp);
  await world.mustGit(world.dev, "push", "origin", "main");
  await assertRefused(world, UNSIGNED);
  assert.equal(existsSync(ran), false, "one of their programs was asked");

  // and their trust level does not turn the maintainer's signature away
  const signed = await world.push({ "app/index.html": page("v0.2.3") }, "Release");
  const good = await world.update();
  assert.equal(good.code, 0, good.stdout + good.stderr);
  assert.equal(await world.head(), signed);
  assert.equal(existsSync(ran), false, "one of their programs was asked");
});

test("a signers file with no key refuses with its plain line, and a git too old to check names the version needed", async () => {
  const world = await makeWorld({ signers: "# no key is listed\n" });
  await world.push({ "app/index.html": page("v0.2.2") }, "Release");
  await assertRefused(world, NO_KEY);

  const old = await makeWorld();
  const kept = await old.head();
  await old.push({ "app/index.html": page("v0.2.2") }, "Release");
  const r = await drive(old, `
real = cli.run_git
def run_git(*args, env=None):
    if args == ("version",):
        return cli.subprocess.CompletedProcess(args, 0, "git version 2.30.1 (Apple Git-130)\\n", "")
    return real(*args, env=env)
cli.run_git = run_git
try:
    cli.pull_forward("origin", "main")
    said = None
except SystemExit as stop:
    said = stop.code
print(json.dumps({"said": said}))`);
  assert.equal(firstRefusal(r.said), "⚠ git 2.30.1 cannot check signed updates: Facilitator needs git 2.34 or newer.");
  assert.match(r.said, /Nothing was changed\./);
  assert.equal(await old.head(), kept);
});

test("an update the board started is checked the same way, and its refusal is the line the board shows", async () => {
  const world = await makeWorld();
  await world.push({ "app/index.html": page("v0.2.2") }, "Unsigned", { key: null });
  const refused = await assertRefused(world, UNSIGNED, { FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.deepEqual(refused.stdout.split("\n").filter(line => line.startsWith("@stage ")), ["@stage downloading"]);

  const signed = await world.push({ "app/index.html": page("v0.2.3") }, "Release");
  const result = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.equal(await world.head(), signed);
  assert.deepEqual(result.stdout.split("\n").filter(line => line.startsWith("@stage ")),
    ["@stage downloading", "@stage setting-up"]);
});

test("an update from a version before the check installs this version unchecked, and every update after it is checked", async t => {
  const shown = await run("git", ["-C", ROOT, "show", `${PRE_CHECK}:app/facilitator`], { cwd: ROOT, env: process.env });
  if (shown.code !== 0) {
    t.skip("the version before the check is not in this clone's history");
    return;
  }
  assert.doesNotMatch(shown.stdout, /verify-commit/, "that version already checks");
  const world = await makeWorld({ cli: shown.stdout, signers: null });
  // the version carrying the check, unsigned here: the old code does not look
  const release = await world.push({
    "app/facilitator": await readFile(path.join(ROOT, "facilitator"), "utf8"),
    "app/update-signers": `${world.key!.line}\n`,
    "app/index.html": page("v0.2.2"),
  }, "Signed updates", { key: null });
  const first = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.equal(await world.head(), release);
  assert.match(first.stdout, /Old version: v0\.2\.1\nNew version: v0\.2\.2\n/);

  await world.push({ "app/index.html": page("v0.2.3") }, "Unsigned", { key: null });
  const second = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.notEqual(second.code, 0);
  assert.equal(firstRefusal(second.stderr), UNSIGNED);
  assert.equal(await world.head(), release);

  const signed = await world.push({ "app/index.html": page("v0.2.4") }, "Release");
  const third = await world.update();
  assert.equal(third.code, 0, third.stdout + third.stderr);
  assert.equal(await world.head(), signed);
  assert.match(third.stdout, /New version: v0\.2\.4\n/);
});

// The app's own rebuild after a pull. The app is a stand-in: a bundle folder
// whose baked fingerprints are the world's, a source.mjs that prints the
// fingerprints of desktop/electron/fp.txt, and an npm and a build.mjs that
// only write down what they were asked, so nothing is built or opened.
const APP_SOURCE_MJS = 'import fs from "node:fs";\nimport path from "node:path";\nimport { fileURLToPath } from "node:url";\n'
  + 'const here = path.dirname(fileURLToPath(import.meta.url));\n'
  + 'const text = fs.readFileSync(path.join(here, "..", "fp.txt"), "utf8").trim();\n'
  + 'process.stdout.write(JSON.stringify({ source: text, packages: "p" }));\n';
const APP_BUILD_MJS = 'import fs from "node:fs";\n'
  + 'fs.appendFileSync(process.env.APP_TEST_LOG, "build " + process.argv[2] + "\\n");\n';
const APP_NPM = '#!/bin/sh\necho "npm $*" >> "$APP_TEST_LOG"\nexit 0\n';

async function appWorld() {
  const world = await makeWorld();
  world.appLog = path.join(world.base, "app-calls.txt");
  world.env.APP_TEST_LOG = world.appLog;
  await writeFile(path.join(world.bin, "npm"), APP_NPM);
  await chmod(path.join(world.bin, "npm"), 0o755);
  const bundle = path.join(world.base, "Applications", "Facilitator.app");
  await mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  await mkdir(path.join(bundle, "Contents", "Resources"), { recursive: true });
  await writeFile(path.join(bundle, "Contents", "Resources", "facilitator-app.json"),
    JSON.stringify({ source: "one", packages: "p" }));
  await writeFile(path.join(world.user, "data", "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  await world.push({
    "desktop/electron/scripts/source.mjs": APP_SOURCE_MJS,
    "desktop/electron/scripts/build.mjs": APP_BUILD_MJS,
    "desktop/electron/fp.txt": "one\n",
  });
  await mkdir(path.join(world.user, "desktop", "electron", "node_modules"), { recursive: true });
  world.appCalls = async () => (existsSync(world.appLog) ? (await readFile(world.appLog, "utf8")).trim().split("\n") : []);
  return world;
}

test("an update that changes only the app's code rebuilds the app, with no restart due and the board down", async () => {
  const world = await appWorld();
  const first = await world.update();
  assert.equal(first.code, 0, first.stdout + first.stderr);
  assert.deepEqual(await world.appCalls(), [], "nothing changed, so nothing was rebuilt");

  await world.push({ "desktop/electron/fp.txt": "two\n" });
  const second = await world.update();
  assert.equal(second.code, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /The board's own code did not change, so it was not restarted\./);
  assert.match(second.stdout, /app: Facilitator rebuilt; the next time it opens, it is the new copy\./);
  const project = path.join(world.user, "desktop", "electron");
  assert.deepEqual(await world.appCalls(), [
    `npm --prefix ${project} run build:test`,
    `npm --prefix ${project} run build:owner -- --checkout ${world.user}`,
    "build stage",
    "build switch",
  ]);

  // the new copy carries the fingerprints it was built from
  await writeFile(path.join(world.base, "Applications", "Facilitator.app", "Contents", "Resources", "facilitator-app.json"),
    JSON.stringify({ source: "two", packages: "p" }));
  await world.push({ "app/updates/0001-mark.sh": STEP_SH("sh") });
  const third = await world.update();
  assert.equal(third.code, 0, third.stdout + third.stderr);
  assert.equal((await world.appCalls()).length, 4, "an update with no app change rebuilt the app");
});

test("an update with no app installed does not look at the app", async () => {
  const world = await appWorld();
  await rm(path.join(world.user, "data", "desktop-app.json"));
  await world.push({ "desktop/electron/fp.txt": "two\n" });
  const result = await world.update();
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(await world.appCalls(), []);
});

// ---- the update's words when the app could not be rebuilt. The board's pop-up shows
// the first ⚠ line of update-output.txt, and the command under it on a line of its own.
// The build is the stand-in npm again, made to fail at the test build.

const APP_NOT_REBUILT = "⚠ The board updated, but the app could not be rebuilt. To try again, run:";
const BOARD_AND_APP_NOT_DONE = "⚠ The board did not restart, and the app could not be rebuilt. To try both again, run:";
const APP_NPM_BROKEN = '#!/bin/sh\necho "npm $*" >> "$APP_TEST_LOG"\n'
  + 'case "$*" in *build:test*) echo "the build broke on purpose" >&2; exit 1;; esac\nexit 0\n';

async function brokenAppWorld() {
  const world = await appWorld();
  await writeFile(path.join(world.bin, "npm"), APP_NPM_BROKEN);
  return world;
}

// the update as the board starts it: its output, standard error with it, in a file
async function updateAsTheBoard(world: CliUpdateWorld) {
  const out = path.join(world.base, "update-output.txt");
  const result = await run("sh", ["-c", 'exec python3 "$0" update > "$1" 2>&1', world.cli, out],
    { cwd: world.base, env: { ...world.env, FACILITATOR_UPDATE_FROM_BOARD: "1", PYTHONUNBUFFERED: "1" } });
  return { code: result.code, lines: (await readFile(out, "utf8")).split("\n") };
}

// the pulled code's own steps with the board running and a pull that changed its code
// and the app's: the restart itself is real, its stops and starts are stand-ins
async function stepsWithBoardRunning(world: CliUpdateWorld, { refuse = false }: { refuse?: boolean } = {}) {
  const before = await world.head();
  await world.push({ "desktop/electron/fp.txt": "two\n", "app/server.py": "# the server, changed\n" });
  await world.mustGit(world.user, "pull", "--ff-only");
  return drive(world, `
calls = []
cli.ensure_uv = lambda quiet=False: "/fake/uv"
cli.ensure_env = lambda uv, quiet=False: False
cli.board_running = lambda port: True
cli.load_config = lambda: {"port": 9, "lanes": []}
cli.server_process = lambda port: ((4242, "server"), None)
cli.board_elsewhere = lambda port: None
cli.stop_server = lambda owner, port: calls.append("stopped the board")
cli.port_free = lambda port: ${refuse ? "False" : "True"}
cli.start_and_confirm = lambda port: calls.append("started the board") or (None, None)
cli.open_desktop_app = lambda bundle, dry, background=False: calls.append("opened the app")
out, err = io.StringIO(), io.StringIO()
exit_code = None
with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
    try:
        cli.cmd_update_steps(["_update-steps", "--from-version", "v0.2.1", "--pulled", "--from-commit", ${JSON.stringify(before)}])
    except SystemExit as stop:
        exit_code = stop.code
print(json.dumps({"calls": calls, "out": out.getvalue(), "err": err.getvalue(), "exit": exit_code}))`,
  { FACILITATOR_UPDATE_FROM_BOARD: "1" });
}

test("an update that rebuilds the app names the app's stage, between Setting up and Restarting", async () => {
  // no restart due: the app is the last thing the update does
  const alone = await appWorld();
  await alone.push({ "desktop/electron/fp.txt": "two\n" });
  const result = await alone.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.deepEqual(result.stdout.split("\n").filter(line => line.startsWith("@stage ")),
    ["@stage downloading", "@stage setting-up", "@stage updating-app"]);

  // the board restarts too: the app is built first, and Restarting follows it
  const world = await appWorld();
  const r = await stepsWithBoardRunning(world);
  assert.equal(r.exit, null, r.err);
  assert.deepEqual(r.out.split("\n").filter((line: string) => line.startsWith("@stage ")),
    ["@stage updating-app", "@stage restarting"]);
  assert.ok(r.out.indexOf("@stage restarting") < r.out.indexOf("Board restarted."));
  assert.deepEqual(r.calls, ["stopped the board", "started the board", "opened the app"]);
  assert.deepEqual(await world.appCalls(), [
    `npm --prefix ${path.join(world.user, "desktop", "electron")} run build:test`,
    `npm --prefix ${path.join(world.user, "desktop", "electron")} run build:owner -- --checkout ${world.user}`,
    "build stage",
    "build switch",
  ]);

  // an update that leaves the app alone names no stage for it
  const same = await appWorld();
  await same.push({ "app/index.html": page("v0.2.2") });
  const quiet = await same.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(quiet.code, 0, quiet.stdout + quiet.stderr);
  assert.doesNotMatch(quiet.stdout, /updating-app/);
});

test("a rebuild that fails ends the update with the line the pop-up shows and the command to try again", async () => {
  const world = await brokenAppWorld();
  await world.push({ "desktop/electron/fp.txt": "two\n" });
  const result = await world.update();
  assert.equal(result.code, 1, result.stdout + result.stderr);
  const lines = result.stderr.split("\n");
  const at = lines.indexOf(APP_NOT_REBUILT);
  assert.ok(at >= 0, result.stderr);
  assert.equal(firstRefusal(result.stderr), APP_NOT_REBUILT);
  assert.equal(lines[at + 1], "  facilitator app restart", "the command is on a line of its own");
  assert.deepEqual(lines.slice(at + 2).filter(Boolean), ["  Last lines from npm:", "    the build broke on purpose"]);
  assert.doesNotMatch(result.stdout + result.stderr, /Facilitator was not rebuilt/, "the older line is gone");
  assert.match(result.stdout, /Facilitator updated\./, "the pull and the rest of the report stand");
  assert.doesNotMatch(result.stdout, /@stage/);
  assert.deepEqual((await world.appCalls()).map(call => call.replace(/^npm --prefix \S+ /, "npm ")),
    ["npm run build:test"], "the build went on after it failed");

  // as the board starts it, the first ⚠ line of its output is that line, the command under it
  const board = await brokenAppWorld();
  await board.push({ "desktop/electron/fp.txt": "two\n" });
  const run1 = await updateAsTheBoard(board);
  assert.equal(run1.code, 1);
  const at1 = run1.lines.findIndex(line => line.startsWith("⚠ "));
  assert.equal(run1.lines[at1], APP_NOT_REBUILT);
  assert.equal(run1.lines[at1 + 1], "  facilitator app restart");
  assert.equal(run1.lines.filter(line => line.startsWith("⚠ ")).length, 1);
  assert.ok(run1.lines.indexOf("@stage updating-app") >= 0 && run1.lines.indexOf("@stage updating-app") < at1);
});

test("a rebuild that fails beside a board that restarted says the app alone, after the restart", async () => {
  const world = await brokenAppWorld();
  const r = await stepsWithBoardRunning(world);
  assert.equal(r.exit, 1);
  assert.deepEqual(r.calls, ["stopped the board", "started the board", "opened the app"], "the board was restarted anyway");
  assert.match(r.out, /Board restarted\./);
  assert.match(r.out, /Facilitator updated\./);
  assert.equal(r.err.split("\n").find((line: string) => line.startsWith("⚠ ")), APP_NOT_REBUILT);
  assert.match(r.err, /^\n⚠ The board updated, but the app could not be rebuilt\. To try again, run:\n  facilitator app restart\n  Last lines from npm:\n    the build broke on purpose\n$/);
  assert.ok(r.out.indexOf("@stage updating-app") < r.out.indexOf("@stage restarting"));
});

test("a rebuild that fails beside a board that did not restart says both in one line, and that line is the first", async () => {
  const world = await brokenAppWorld();
  const r = await stepsWithBoardRunning(world, { refuse: true });
  assert.equal(r.exit, 1);
  assert.deepEqual(r.calls, ["stopped the board"], "nothing was started after the refusal");
  const refusals = r.err.split("\n").filter((line: string) => line.startsWith("⚠ "));
  assert.deepEqual(refusals, [BOARD_AND_APP_NOT_DONE], "the board's failed restart is hidden behind the rebuild's line, or the other way");
  const lines = r.err.split("\n");
  const at = lines.indexOf(BOARD_AND_APP_NOT_DONE);
  assert.equal(lines[at + 1], "  facilitator restart", "the command is on a line of its own");
  assert.match(lines[at + 2], /^  restart: port 9 is still held by something; nothing new was started/, "the reason the board did not restart");
  assert.deepEqual(lines.slice(at + 3).filter(Boolean), ["  Last lines from npm:", "    the build broke on purpose"]);
  assert.match(r.out, /Facilitator updated\./);
});

test("a refused restart with the app rebuilt, and a rebuild that fails outside an update, keep their own lines", async () => {
  // the board did not restart; the app was fine: the line it always had, with no command line
  const world = await appWorld();
  const r = await stepsWithBoardRunning(world, { refuse: true });
  assert.equal(r.exit, 1);
  const refusals = r.err.split("\n").filter((line: string) => line.startsWith("⚠ "));
  assert.deepEqual(refusals, ["⚠ The board was not restarted."]);
  assert.match(r.err, /\n  Restart it yourself with: facilitator restart\n/);
  assert.doesNotMatch(r.err, /rebuilt/);

  // facilitator restart, typed, on a rebuild that fails: said where it failed, in the older words
  const typed = await brokenAppWorld();
  await typed.push({ "desktop/electron/fp.txt": "two\n" });
  await typed.mustGit(typed.user, "pull", "--ff-only");
  const t = await drive(typed, `
cli.load_config = lambda: {"port": 9, "lanes": []}
cli.server_process = lambda port: (None, None)
cli.board_elsewhere = lambda port: None
cli.port_free = lambda port: True
cli.start_and_confirm = lambda port: (None, None)
cli.open_desktop_app = lambda bundle, dry, background=False: None
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.cmd_restart(["restart"])
print(json.dumps({"out": out.getvalue()}))`);
  assert.match(t.out, /⚠ Facilitator was not rebuilt, so the copy you have was left as it is\.\n  Last lines from npm:/);
  assert.doesNotMatch(t.out, /could not be rebuilt/);
  assert.doesNotMatch(t.out, /@stage/);
});

// the downloaded app's board folder (program.json says "layout": "app"): update runs no
// git, asks the board to look at once (POST /update/look, with the folder's agent key)
// and says in one line what came of it; with the board down it says to open the app.
// The board is a stand-in on a free port that answers the look as the test says, and
// the question that asks a board to prove it holds the folder's key (a call with a board
// nonce and no key) as the real board does, unless proves is false: a program with no key
// to prove it with, which is then sent none
async function appLayoutBoard(answer: object | null, status = 200, proves = true) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "facilitator-cli-update-app-")));
  dirs.push(base);
  const board = path.join(base, "Application Support", "Facilitator", "board");
  await mkdir(path.join(board, "app"), { recursive: true });
  await mkdir(path.join(board, "data"));
  await copyFile(path.join(ROOT, "..", "facilitator"), path.join(board, "facilitator"));
  for (const name of ["facilitator", "data_folder.py", "mac_tools.py", "uno.py"])
    await copyFile(path.join(ROOT, name), path.join(board, "app", name));
  await writeFile(path.join(board, "program.json"), JSON.stringify({ layout: "app", version: "0.4.102", files: {} }));
  await writeFile(path.join(board, "app", "index.html"), '<html><body><span id="npversion">v0.4.102</span></body></html>\n');
  const port = await freePort();
  await writeFile(path.join(board, "data", "run.config.json"), JSON.stringify({ port, lanes: [] }));
  const key = "k".repeat(43);
  await writeFile(path.join(board, "data", "agent.key"), key + "\n");
  // git that is never to be run
  const bin = path.join(base, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "git"), `#!/bin/sh\necho "git $*" >> "${path.join(base, "git-calls.txt")}"\nexit 1\n`);
  await chmod(path.join(bin, "git"), 0o755);
  const asked: { method?: string; url?: string; auth?: string }[] = [];
  const questions: { url?: string; auth?: string; nonce: string }[] = [];
  let server: import("node:http").Server | null = null;
  if (answer) {
    server = createHttpServer((req, res) => {
      const nonce = req.headers["x-facilitator-board-nonce"];
      const head: Record<string, string> = { "Content-Type": "application/json" };
      if (typeof nonce === "string") {
        questions.push({ url: req.url, auth: req.headers.authorization, nonce });
        if (proves) head["X-Facilitator-Board-Proof"] = createHmac("sha256", key).update(`facilitator-board-proof\n${port}\n${nonce}`).digest("hex");
      } else {
        asked.push({ method: req.method, url: req.url, auth: req.headers.authorization });
      }
      res.writeHead(status, head);
      res.end(JSON.stringify(answer));
    });
    await new Promise<void>(resolve => server!.listen(port, "127.0.0.1", resolve));
  }
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: base,
                FACILITATOR_LOG_DIR: path.join(base, "logs") };
  const result = await run("python3", [path.join(board, "facilitator"), "update"], { cwd: base, env });
  if (server) await new Promise(resolve => server!.close(resolve));
  return { result, asked, questions, key, gitCalls: existsSync(path.join(base, "git-calls.txt")) };
}

test("in the downloaded app's board folder, update asks the board to look, runs no git and says one line", async () => {
  const LOOK = { ok: true, outcome: "ok", version: "v0.4.102", app: true, download: null };
  const current = await appLayoutBoard({ ...LOOK, latest: null });
  assert.equal(current.result.code, 0, current.result.stderr);
  assert.equal(current.result.stdout, "Facilitator is up to date (v0.4.102).\n");
  assert.equal(current.result.stderr, "");
  assert.deepEqual(current.asked, [{ method: "POST", url: "/update/look", auth: "Bearer " + current.key }]);
  // the key went after the board proved it holds it, asked with a nonce and no key
  assert.deepEqual(current.questions.map(q => [q.url, q.auth]), [["/state", undefined]]);
  assert.match(current.questions[0].nonce, /^[0-9a-f]{32}$/);
  assert.equal(current.gitCalls, false, "git was run");

  // a program on the port that cannot prove it holds the key is sent none, and the look is asked of it keyless
  const squatter = await appLayoutBoard({ ...LOOK, latest: null }, 200, false);
  assert.deepEqual(squatter.asked, [{ method: "POST", url: "/update/look", auth: undefined }]);
  assert.deepEqual(squatter.questions.map(q => [q.url, q.auth]), [["/state", undefined]]);

  // "downloading" only once the app has reported that version's download started
  const downloading = await appLayoutBoard({ ...LOOK, latest: "v0.5.0", download: { state: "downloading", version: "v0.5.0" } });
  assert.equal(downloading.result.code, 0, downloading.result.stderr);
  assert.equal(downloading.result.stdout,
    "Facilitator v0.5.0 was found and the app is downloading it. It is used the next time you quit and open Facilitator.\n");

  // found, but the app has not said it started (nothing told yet, or only asked to check)
  const FOUND = "Facilitator v0.5.0 was found. The app will start downloading it within a minute. It is used the next time you quit and open Facilitator.\n";
  const told = await appLayoutBoard({ ...LOOK, latest: "v0.5.0" });
  assert.equal(told.result.code, 0, told.result.stderr);
  assert.equal(told.result.stdout, FOUND);
  const checking = await appLayoutBoard({ ...LOOK, latest: "v0.5.0", download: { state: "checking", version: "v0.5.0" } });
  assert.equal(checking.result.stdout, FOUND);
  assert.doesNotMatch(told.result.stdout + checking.result.stdout, /is downloading/);

  const downloaded = await appLayoutBoard({ ...LOOK, latest: "v0.5.0", download: { state: "downloaded", version: "v0.5.0" } });
  assert.equal(downloaded.result.stdout,
    "Facilitator v0.5.0 is downloaded. It is used the next time you quit and open Facilitator.\n");
  // a download of an older version than the one just found is still to come
  const older = await appLayoutBoard({ ...LOOK, latest: "v0.5.1", download: { state: "downloaded", version: "v0.5.0" } });
  assert.match(older.result.stdout, /^Facilitator v0\.5\.1 was found\. The app will start downloading it/);

  const failed = await appLayoutBoard({ ...LOOK, outcome: "failed", latest: null });
  assert.equal(failed.result.code, 1);
  assert.equal(failed.result.stderr.trim(), "⚠ Facilitator could not reach GitHub to look for an update. Try again later.");
  assert.equal(failed.result.stdout, "");

  const refused = await appLayoutBoard({ error: "not found" }, 404);
  assert.equal(refused.result.code, 1);
  assert.equal(refused.result.stderr.trim(), "⚠ The board did not look for an update: not found.");
});

test("in the downloaded app's board folder with the board down, update says to open the app and changes nothing", async () => {
  const down = await appLayoutBoard(null);
  assert.equal(down.result.code, 1);
  assert.equal(down.result.stdout, "");
  assert.equal(down.result.stderr.trim(),
    "⚠ Facilitator is not open, so it cannot look for an update. Open Facilitator, then run facilitator update again.");
  assert.equal(down.gitCalls, false, "git was run");
});

// ---- the move into the Mac app (app/app_download.py, updates/0002) ---------------------

const MOVE_STEP = "0002-move-into-the-mac-app.py";
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");

// the files the update step and the job need, as the pulled code carries them
async function moveFiles() {
  const read = (name: string) => readFile(path.join(ROOT, name), "utf8");
  return {
    [`app/updates/${MOVE_STEP}`]: await read(`updates/${MOVE_STEP}`),
    "app/app_download.py": await read("app_download.py"),
    "app/app_move.py": await read("app_move.py"),
    "app/release-feed.json": await read("release-feed.json"),
  };
}

async function worldWithMoveFiles() {
  const world = await makeWorld();
  await world.push(await moveFiles());
  await world.mustGit(world.user, "pull", "--ff-only");
  return world;
}

const moveState = (world: CliUpdateWorld) => path.join(world.user, "data", "app-move.json");
async function readMove(world: CliUpdateWorld) {
  return existsSync(moveState(world)) ? JSON.parse(await readFile(moveState(world), "utf8")) : null;
}
const runStep = (world: CliUpdateWorld) =>
  run("python3", [path.join(world.user, "app", "updates", MOVE_STEP)], { cwd: world.user, env: world.env });

test("the step that asks for the move into the Mac app writes wanted once, for a folder that may move, and prints nothing", async () => {
  const world = await worldWithMoveFiles();
  const first = await runStep(world);
  assert.deepEqual([first.code, first.stdout, first.stderr], [0, "", ""]);
  const state = await readMove(world);
  assert.equal(state.state, "wanted");
  assert.equal(state.run, 0);
  assert.equal(state.version, 1);
  assert.equal((await stat(moveState(world))).mode & 0o777, 0o600);
  // asked once: a run that is going, done or waiting on the app is left as it is
  for (const was of ["wanted", "running", "opened", "moved"]) {
    await writeFile(moveState(world), JSON.stringify({ ...state, state: was, run: 3 }));
    assert.equal((await runStep(world)).code, 0);
    assert.deepEqual(await readMove(world), { ...state, state: was, run: 3 }, was);
  }
  // a failed run is asked for again, and keeps its number
  await writeFile(moveState(world), JSON.stringify({ ...state, state: "failed", run: 3, why: "network" }));
  assert.equal((await runStep(world)).code, 0);
  const again = await readMove(world);
  assert.equal(again.state, "wanted");
  assert.equal(again.run, 3);
});

test("the step asks for nothing in a developer's folder, the app's own, a Uno board or one already moved", async () => {
  const world = await worldWithMoveFiles();
  const data = path.join(world.user, "data");
  const cases: Record<string, () => Promise<void>> = {
    "developer install": () => writeFile(path.join(data, ".facilitator-install.json"), JSON.stringify({ "tests/node_modules": "directory" })),
    "recorded node": () => writeFile(path.join(data, "desktop-app.json"), JSON.stringify({ node: "/n", npm: "/p" })),
    "app layout": () => writeFile(path.join(world.user, "program.json"), JSON.stringify({ layout: "app" })),
    "Uno board": async () => {
      await writeFile(path.join(world.user, "program.json"), JSON.stringify({ layout: "app" }));
      await writeFile(path.join(world.user, "uno.json"), JSON.stringify({ version: 1, checkout: "/somewhere" }));
    },
    "moved": () => writeFile(path.join(data, ".moved-to-app.json"), "{}"),
  };
  for (const [name, make] of Object.entries(cases)) {
    for (const leftover of [".facilitator-install.json", "desktop-app.json", ".moved-to-app.json", "app-move.json"]) await rm(path.join(data, leftover), { force: true });
    for (const leftover of ["program.json", "uno.json"]) await rm(path.join(world.user, leftover), { force: true });
    await make();
    const done = await runStep(world);
    assert.equal(done.code, 0, `${name}: ${done.stderr}`);
    assert.equal(existsSync(moveState(world)), false, name);
  }
});

test("a step that cannot write its file stops the update, is not recorded, and runs again next time", async () => {
  const world = await worldWithMoveFiles();
  await chmod(path.join(world.user, "data"), 0o500);
  try {
    assert.equal((await runStep(world)).code, 1);
  } finally {
    await chmod(path.join(world.user, "data"), 0o700);
  }
  assert.equal(existsSync(moveState(world)), false);
});

// the job stands in for itself in the terminal path: a program that tells its observer each state
// FAKE_MOVE_STATES names, then answers the last, so what the update prints and ends with is read
// without a download
const FAKE_DOWNLOAD = `import json, os
AUTOMATIC = ("network", "server", "checksum", "disk", "signature", "install", "other")
def may_move(folder):
    return True
def why_not_offered(folder, opener=None):
    return os.environ.get("FAKE_NOT_OFFERED") or None
def run_or_follow(folder, observe=None, board_up=lambda: False, **options):
    states = json.loads(os.environ["FAKE_MOVE_STATES"])
    for state in states:
        observe(state)
    return states[-1]
`;
const MOVED_STATES = JSON.stringify([
  { state: "running", stage: "downloading", done: 0, total: 1000 },
  { state: "running", stage: "checking", done: 1000, total: 1000 },
  { state: "running", stage: "installing", done: 1000, total: 1000 },
  { state: "running", stage: "opening", bundle: "/Applications/Facilitator.app", done: 1000, total: 1000 },
  { state: "opened", stage: null },
  { state: "moved", stage: null },
]);
const FAILED_STATES = JSON.stringify([
  { state: "running", stage: "downloading", done: 0, total: 1000 },
  { state: "failed", stage: null, why: "network" },
]);

async function movingWorld() {
  const world = await makeWorld();
  await world.push(await newVersionAndCli(world, { "app/app_download.py": FAKE_DOWNLOAD }));
  await mkdir(path.join(world.user, "data"), { recursive: true });
  await writeFile(moveState(world), JSON.stringify({ version: 1, run: 0, state: "wanted" }));
  return world;
}

test("a terminal update with the move wanted runs it after the board, prints its section and closes on its last line", async () => {
  const world = await movingWorld();
  const done = await world.update({ FAKE_MOVE_STATES: MOVED_STATES });
  assert.equal(done.code, 0, done.stdout + done.stderr);
  assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board", "4. The Facilitator app"]);
  const lines = done.stdout.split("\n");
  assert.ok(lines.indexOf("Facilitator now runs as a Mac app. This installs it and moves your board into it.") > lines.indexOf("4. The Facilitator app"));
  assert.ok(lines.some(line => /^✓ Downloaded the Facilitator app \(\d+(\.\d)? (bytes|KB)\)\.$/.test(line)), done.stdout);
  for (const line of ["✓ It is signed by Facilitator's developer and approved by Apple.", "✓ Put Facilitator in /Applications.",
    "Downloading the Facilitator app", "Opening Facilitator. It moves your cards and settings in",
    "✓ Your board is in the Facilitator app now. Open Facilitator from your Applications folder from now on."])
    assert.ok(lines.includes(line), `${line}\n${done.stdout}`);
  assert.ok(done.stdout.indexOf("Old version:") > 0, "the update's own report is still printed");
  assert.ok(!done.stdout.includes(RELOAD_LINE), "the reload line is left out when this section ran:\n" + done.stdout);
});

test("a terminal update with the move wanted and no download for this version and chip says nothing of it and still ends well", async () => {
  for (const state of ["wanted", "failed"]) {
    const world = await movingWorld();
    await writeFile(moveState(world), JSON.stringify({ version: 1, run: 1, state, why: "network" }));
    const done = await world.update({ FAKE_MOVE_STATES: MOVED_STATES, FAKE_NOT_OFFERED: "release v0.2.2 has no Facilitator-0.2.2.dmg" });
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board"], state);
    assert.ok(!(done.stdout + done.stderr).includes("Facilitator app"), `${state}\n${done.stdout}${done.stderr}`);
    assert.ok(!(done.stdout + done.stderr).includes("0.2.2 has no"), "the reason is for the log, not the terminal");
    assert.match(done.stdout, /Facilitator updated\./);
    assert.equal((await readMove(world)).state, state, "the state is left as it is, so the next update asks again");
  }
});

test("a move that fails in a terminal update says why and when it is tried again, and the update still ends well", async () => {
  const world = await movingWorld();
  const done = await world.update({ FAKE_MOVE_STATES: FAILED_STATES });
  assert.equal(done.code, 0, done.stdout + done.stderr);
  assert.match(done.stderr, /⚠ The Facilitator app could not be downloaded\. Check that the Mac is connected to the internet, then try again\./);
  assert.match(done.stderr, /^  Facilitator tries again the next time the board starts\. To try again now, run: facilitator app install$/m);
  assert.match(done.stdout, /Facilitator updated\./);
  assert.match(done.stdout, /New version: v0\.2\.2/);
  // another cause that is not tried again by itself says only its own line
  const other = await movingWorld();
  const holds = JSON.stringify([{ state: "failed", stage: null, why: "holds-board" }]);
  const held = await other.update({ FAKE_MOVE_STATES: holds });
  assert.equal(held.code, 0, held.stdout + held.stderr);
  assert.match(held.stderr, /⚠ The Facilitator app on this Mac already has a board of its own, so this board was not moved into it\./);
  assert.doesNotMatch(held.stderr, /tries again the next time/);
});

test("an update the board started leaves the move to the board, and one with nothing asked has no such section", async () => {
  const world = await movingWorld();
  const board = await world.update({ FAKE_MOVE_STATES: MOVED_STATES, FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(board.code, 0, board.stdout + board.stderr);
  assert.deepEqual(sectionTitles(board.stdout), ["1. Checkout", "2. Update steps", "3. Board"]);
  assert.ok(board.stdout.includes(RELOAD_LINE + " (from the pulled code)"), board.stdout);
  assert.ok(!board.stdout.includes("The Facilitator app"), board.stdout);
  // the state a finished move leaves, or no state at all (a run that is going or waiting on the app is
  // followed: the tests of the board's own job, below)
  for (const state of [{ state: "moved" }, null]) {
    const quiet = await movingWorld();
    if (state) await writeFile(moveState(quiet), JSON.stringify({ version: 1, run: 1, ...state }));
    else await rm(moveState(quiet), { force: true });
    const done = await quiet.update({ FAKE_MOVE_STATES: MOVED_STATES });
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board"], JSON.stringify(state));
  }
});

test("the program's folder without app_download.py is updated as before, with no section for the move", async () => {
  const world = await makeWorld();
  await world.push(await newVersionAndCli(world));
  await mkdir(path.join(world.user, "data"), { recursive: true });
  await writeFile(moveState(world), JSON.stringify({ version: 1, run: 0, state: "wanted" }));
  const done = await world.update();
  assert.equal(done.code, 0, done.stdout + done.stderr);
  assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board"]);
});

// the job the restarted board has already started, standing in for itself: a program that takes
// data/.app-move.lock, writes the state it is given first and then each change a line of its input
// gives (one JSON object, with this branch's app_download.write_state), and keeps the lock until it reads
// "end". The update is run for real, with the real app_download.py and its follow
const HELD_JOB = `import fcntl, json, os, sys
folder = sys.argv[1]
sys.path.insert(0, sys.argv[3])
import app_download
lock = open(os.path.join(folder, "data", ".app-move.lock"), "a+")
fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
app_download.write_state(folder, **json.loads(sys.argv[2]))
print("held", flush=True)
for line in sys.stdin:
    if line.strip() == "end":
        break
    app_download.write_state(folder, **json.loads(line))
`;

async function worldWithRealMove() {
  const world = await makeWorld();
  await world.push(await newVersionAndCli(world, await moveFiles()));
  return world;
}

// a terminal update run with its output read as it comes, and the board's job holding the lock
async function updateWhileBoardHolds(world: CliUpdateWorld, first: Record<string, unknown>) {
  const { spawn }: typeof import("node:child_process") = require("node:child_process");
  const job = spawn("python3", ["-B", "-c", HELD_JOB, world.user, JSON.stringify(first), ROOT], { cwd: world.base, env: world.env });
  const jobOut: string[] = [];
  job.stdout.on("data", chunk => jobOut.push(String(chunk)));
  const held = await new Promise<boolean>(resolve => {
    job.once("close", () => resolve(false));
    const look = setInterval(() => { if (jobOut.join("").includes("held")) { clearInterval(look); resolve(true); } }, 20);
    job.once("close", () => clearInterval(look));
  });
  assert.ok(held, "the stand-in for the board's job took the lock");
  const update = spawn("python3", [world.cli, "update"], { cwd: world.base, env: world.env });
  let stdout = "", stderr = "", closed = false;
  update.stdout.on("data", chunk => { stdout += chunk; });
  update.stderr.on("data", chunk => { stderr += chunk; });
  const finished = new Promise<CliUpdateResult>(resolve => update.once("close", code => {
    closed = true;
    resolve({ code: code ?? 1, stdout, stderr });
  }));
  const say = (change: Record<string, unknown>) => job.stdin.write(JSON.stringify(change) + "\n");
  // until the update has printed this, or ended without it
  const seen = async (text: string) => {
    const until = Date.now() + 30000;
    while (!(stdout + stderr).includes(text)) {
      if (closed || Date.now() > until) assert.fail(`the update never printed ${JSON.stringify(text)}:\n${stdout}${stderr}`);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  };
  const stop = () => { job.kill(); update.kill(); };
  return { say, seen, finished, stop, end: () => job.stdin.write("end\n") };
}

test("a terminal update that finds the board's job running follows it, prints the same lines, and ends as it does when it runs the job", async () => {
  const world = await worldWithRealMove();
  const board = await updateWhileBoardHolds(world, { run: 1, state: "running", stage: "downloading", done: 0, total: 1000, release: "v0.2.2" });
  try {
    await board.seen("Downloading the Facilitator app");
    board.say({ stage: "checking", done: 1000, total: 1000 });
    await board.seen("✓ Downloaded the Facilitator app (");
    board.say({ stage: "installing" });
    await board.seen("✓ It is signed by Facilitator's developer and approved by Apple.");
    board.say({ stage: "opening", bundle: "/Applications/Facilitator.app" });
    await board.seen("Opening Facilitator. It moves your cards and settings in");
    board.say({ state: "opened", stage: null });
    board.say({ state: "moved", stage: null });
    board.end();
    const done = await board.finished;
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board", "4. The Facilitator app"]);
    const lines = done.stdout.split("\n");
    assert.ok(lines.indexOf("Facilitator now runs as a Mac app. This installs it and moves your board into it.") > lines.indexOf("4. The Facilitator app"));
    for (const line of ["Downloading the Facilitator app", "✓ It is signed by Facilitator's developer and approved by Apple.",
      "✓ Put Facilitator in /Applications.", "Opening Facilitator. It moves your cards and settings in",
      "✓ Your board is in the Facilitator app now. Open Facilitator from your Applications folder from now on."])
      assert.ok(lines.includes(line), `${line}\n${done.stdout}`);
    assert.ok(lines.some(line => /^✓ Downloaded the Facilitator app \(\d+(\.\d)? (bytes|KB)\)\.$/.test(line)), done.stdout);
    assert.ok(done.stdout.indexOf("Old version:") > 0, "the update's own report is still printed");
    assert.ok(!done.stdout.includes(RELOAD_LINE), "the reload line is left out when this section ran:\n" + done.stdout);
    assert.equal((await readMove(world)).state, "moved");
  } finally {
    board.stop();
  }
});

test("a terminal update that finds the board's job already opened follows it to a failure, says why, and still ends well", async () => {
  const world = await worldWithRealMove();
  const board = await updateWhileBoardHolds(world, { run: 1, state: "opened", stage: null, bundle: "/Applications/Facilitator.app", release: "v0.2.2" });
  try {
    await board.seen("Facilitator now runs as a Mac app. This installs it and moves your board into it.");
    board.say({ state: "failed", stage: null, why: "closed", detail: "the app closed before it moved the board in" });
    board.end();
    const done = await board.finished;
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board", "4. The Facilitator app"]);
    assert.match(done.stderr, /⚠ Facilitator closed before it moved your board in\. Try again to open it\./);
    assert.doesNotMatch(done.stderr, /tries again the next time/);
    assert.match(done.stdout, /Facilitator updated\./);
  } finally {
    board.stop();
  }
});

// the update's end, or a failure when it is still waiting after a while
function endsWithin<T>(ending: Promise<T>, ms = 30000) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the update was still waiting after ${ms} ms`)), ms);
  });
  return Promise.race([ending, late]).finally(() => clearTimeout(timer));
}

test("a terminal update whose board's job lets go of the lock with no result does not wait on it: it says the app closed and still ends well", async () => {
  const world = await worldWithRealMove();
  const board = await updateWhileBoardHolds(world, { run: 1, state: "running", stage: "downloading", done: 0, total: 1000, release: "v0.2.2" });
  try {
    await board.seen("Downloading the Facilitator app");
    // the job goes mid-download, the state still running
    board.end();
    const done = await endsWithin(board.finished);
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board", "4. The Facilitator app"]);
    assert.match(done.stderr, /⚠ Facilitator closed before it moved your board in\. Try again to open it\./);
    assert.doesNotMatch(done.stderr, /tries again the next time/);
    assert.match(done.stdout, /Facilitator updated\./);
    const state = await readMove(world);
    assert.deepEqual([state.state, state.why, state.detail, state.run], ["failed", "closed", "the job ended with no result", 1]);
  } finally {
    board.stop();
  }
});

test("a terminal update that finds a run left going or opened by a job that is gone runs the job itself, and does not wait", async () => {
  for (const left of [{ state: "running", stage: "downloading" }, { state: "opened", stage: null }]) {
    const world = await worldWithRealMove();
    await writeFile(moveState(world), JSON.stringify({ version: 1, run: 4, done: 0, total: null, why: null, detail: "",
      bundle: null, release: "v0.2.2", ...left }));
    // a stand-in with no requirement: the job here stops at its first check, with nothing downloaded or opened
    const done = await world.update({ FACILITATOR_APP_SOURCE: "http://127.0.0.1:9" });
    assert.equal(done.code, 0, done.stdout + done.stderr);
    assert.deepEqual(sectionTitles(done.stdout), ["1. Checkout", "2. Update steps", "3. Board", "4. The Facilitator app"], left.state);
    assert.match(done.stderr, /⚠ The Facilitator app could not be set up\. Try again\./, left.state);
    assert.match(done.stderr, /^  Facilitator tries again the next time the board starts\. To try again now, run: facilitator app install$/m);
    const state = await readMove(world);
    assert.deepEqual([state.state, state.why, state.run], ["failed", "other", 5], left.state);
  }
});

// ---- the hand-over from v0.3.72, the version a Chrome-version person has --------------

// this branch's program as a signed commit on the world's main: its tracked files under app/, the
// launcher and .gitignore, the world's own signers file in place of the real one, so v0.3.72's
// own update pulls it as it would pull a release
async function pushBranchTree(world: CliUpdateWorld) {
  const repo = path.resolve(ROOT, "..");
  // what git holds or would (a file not yet committed counts, one the ignore file names does not)
  const tracked = execFileSync("git", ["-C", repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "app", "facilitator", ".gitignore"], { maxBuffer: 1 << 26 })
    .toString().split("\0").filter(Boolean).filter(name => !name.startsWith("app/tests/") && existsSync(path.join(repo, name)));
  await world.mustGit(world.dev, "pull", "--ff-only");
  for (const gone of ["app", "facilitator", ".gitignore"]) await rm(path.join(world.dev, gone), { recursive: true, force: true });
  for (const name of tracked) {
    await mkdir(path.dirname(path.join(world.dev, name)), { recursive: true });
    await copyFile(path.join(repo, name), path.join(world.dev, name));
  }
  await writeFile(path.join(world.dev, "app", "update-signers"), Object.values(world.keyed).map(key => key.line + "\n").join(""));
  await world.mustGit(world.dev, "add", "-A");
  await world.mustGit(world.dev, "commit", "-q", "-m", "This branch");
  await world.mustGit(world.dev, "push", "origin", "main");
  return world.mustGit(world.dev, "rev-parse", "HEAD");
}

test("a v0.3.72 board's own update hands over to this branch: the step runs, the move is wanted, and only the stages it reads are written", async () => {
  const world = await makeWorld({ seedTag: "v0.3.72" });
  const before = await world.head();
  const pushed = await pushBranchTree(world);
  assert.notEqual(before, pushed);
  // the update v0.3.72's board starts when the person says Yes
  const done = await world.update({ FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.equal(done.code, 0, done.stdout + done.stderr);
  assert.equal(await world.head(), pushed);
  assert.ok(done.stdout.includes(`${MOVE_STEP} done.`), done.stdout);
  assert.ok(Object.keys((await world.record()).ran).includes(MOVE_STEP));
  const state = await readMove(world);
  assert.equal(state.state, "wanted");
  assert.equal(state.run, 0);
  // v0.3.72's page knows only these words; any other falls back to its first
  const stages = done.stdout.split("\n").filter(line => line.startsWith("@stage ")).map(line => line.slice(7).trim());
  assert.ok(stages.length >= 2, done.stdout);
  for (const stage of stages) assert.ok(["downloading", "setting-up", "restarting"].includes(stage), stage + "\n" + done.stdout);
  assert.deepEqual(stages.slice(0, 2), ["downloading", "setting-up"]);
  // nothing of the move is done by the update the board started: the board, restarted onto the new code, does it
  assert.ok(!done.stdout.includes("The Facilitator app"), done.stdout);
});

test("on the pulled code of that hand-over the board is restarted after the step has run, and says restarting", async () => {
  const world = await makeWorld({ seedTag: "v0.3.72" });
  const before = await world.head();
  await pushBranchTree(world);
  await world.mustGit(world.user, "pull", "--ff-only");
  const r: { calls: string[]; out: string; ran: string[] } = await drive(world, `
calls = []
cli.ensure_uv = lambda quiet=False: "/fake/uv"
cli.ensure_env = lambda uv, quiet=False: False
cli.board_running = lambda port: True
cli.load_config = lambda: {"port": 9, "lanes": []}
cli.server_process = lambda port: ((4242, "server"), None)
cli.board_elsewhere = lambda port: None
cli.stop_server = lambda owner, port: calls.append("restart")
cli.port_free = lambda port: True
cli.start_and_confirm = lambda port: (None, None)
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.cmd_update_steps(["_update-steps", "--from-version", "v0.3.72", "--pulled", "--from-commit", ${JSON.stringify(before)}])
print(json.dumps({"calls": calls, "out": out.getvalue(), "ran": sorted(cli.read_update_record())}))`, { FACILITATOR_UPDATE_FROM_BOARD: "1" });
  assert.deepEqual(r.calls, ["restart"], "the restart was asked for");
  assert.ok(r.ran.includes(MOVE_STEP), "the step ran before it");
  assert.deepEqual(r.out.split("\n").filter(line => line.startsWith("@stage ")), ["@stage restarting"]);
  assert.ok(existsSync(moveState(world)));
  assert.equal(JSON.parse(await readFile(moveState(world), "utf8")).state, "wanted");
});
