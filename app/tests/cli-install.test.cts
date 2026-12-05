// What `./install.sh` makes and what `facilitator uninstall` takes back.
//
// install turns a fresh checkout into a running board in one command, and is
// safe to run again; uninstall removes exactly what install made and keeps the
// board's data unless the person says no to keeping it and then yes to "Are
// you sure?". The heavy steps (uv and npm) are stubbed
// with fakes that create the same files those tools would, so the test checks
// the orchestration and the file set before and after rather than downloading
// anything. state is stubbed too, so nothing here ever touches a real port.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const { copyFile, cp, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { tmpdir }: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const UV = "/fake/uv";
const NPM = "/fake/npm";
const dirs: string[] = [];

// a pristine clone: only the tracked files install needs, laid out as the
// repository is: the launcher and .agents/ at the top, the program in app/.
// The gitignored artifacts (data/ with its .venv, run.config.json and
// seed.json, and app/tests/node_modules) are absent, the same as a real `git
// clone`. The clone sits one level down in its own temp folder, so a folder
// beside it is private to the test too. Answers app/, the command's folder.
async function freshClone() {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "facilitator-cli-install-")));
  dirs.push(base);
  const clone = path.join(base, "facilitator");
  const dir = path.join(clone, "app");
  await mkdir(dir, { recursive: true });
  for (const name of ["facilitator", "shell_integration.py", "data_folder.py",
                      "run.config.example.json", "seed.example.json", "requirements.txt", "build-constraints.txt"]) {
    await copyFile(path.join(ROOT, name), path.join(dir, name));
  }
  await copyFile(path.join(ROOT, "..", "facilitator"), path.join(clone, "facilitator"));
  await cp(path.join(ROOT, "..", ".agents"), path.join(clone, ".agents"), { recursive: true });
  await mkdir(path.join(dir, "tests"));
  for (const name of ["package.json", "package-lock.json"]) {
    await copyFile(path.join(ROOT, "tests", name), path.join(dir, "tests", name));
  }
  return dir;
}

// the clone's data/ beside its app/
function data(dir: string) {
  return path.join(dir, "..", "data");
}

// the board's data, as if it had once run: uninstall keeps it unless told
// no and then yes. Its attachments are in data/uploads and, from before they
// left the repo, data/uploads-old; a folder of someone's own notes sits
// beside the clone
async function fabricateData(dir: string) {
  await mkdir(data(dir), { recursive: true });
  await writeFile(path.join(data(dir), "state.json"), "{}");
  await writeFile(path.join(data(dir), "settings.json"), "{}");
  await writeFile(path.join(data(dir), "profile.json"), "{}");
  await mkdir(path.join(data(dir), "magic-boxes"), { recursive: true });
  await writeFile(path.join(data(dir), "magic-boxes", "m1.html"), "box");
  await mkdir(path.join(data(dir), "backups"), { recursive: true });
  await writeFile(path.join(data(dir), "backups", "state.json"), "{}");
  await writeFile(path.join(data(dir), "transcript.jsonl"), "\n");
  await writeFile(path.join(data(dir), "vapid-key.pem"), "key");
  await writeFile(path.join(data(dir), "bridge-auth.json"), "{}");
  await writeFile(path.join(data(dir), "bridge-auth.lock"), "");
  await mkdir(path.join(data(dir), "uploads-old"), { recursive: true });
  await writeFile(path.join(data(dir), "uploads-old", "keep.png"), "img");
  await mkdir(uploads(dir), { recursive: true });
  await writeFile(path.join(uploads(dir), "card.png"), "img");
  await mkdir(path.join(dir, "..", "..", "facilitator-internal"), { recursive: true });
  await writeFile(path.join(dir, "..", "..", "facilitator-internal", "notes.txt"), "mine");
  await mkdir(path.join(data(dir), "logs"), { recursive: true });
  await writeFile(path.join(data(dir), "logs", "server-20260915.log"), "line");
}

function uploads(dir: string) {
  return path.join(data(dir), "uploads");
}

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

// the CLI is a command with no .py on the end, so it is loaded by name and path
function loadCli(dir: string) {
  return [
    "import importlib.machinery, importlib.util, io, json, os, subprocess, sys, types, contextlib",
    `loader = importlib.machinery.SourceFileLoader("facilitator_cli", ${JSON.stringify(path.join(dir, "facilitator"))})`,
    "spec = importlib.util.spec_from_loader(loader.name, loader)",
    `sys.path.insert(0, ${JSON.stringify(dir)})`,
    "cli = importlib.util.module_from_spec(spec)",
    "loader.exec_module(cli)",
  ].join("\n");
}

// fakes for uv and npm that create the files those tools create, so the file
// set is real even though nothing is downloaded; state and the tailnet are
// stubbed so nothing touches a port or Tailscale.
// installer: what astral.sh hands back for the uv installer: "good" is the text
// the fingerprint in this checkout is made to match, "tampered" is other text
// and "empty" is a download that came to nothing. sha256sum and shasum: the
// path of that checking command on this machine, or null when it is missing.
// npmFails: npm ci stops partway, after it has made the folder. shFails: the
// uv installer script, run by sh, prints its lines and then exits with an error;
// either way it prints progress lines of its own, as the real one does.
// installedSays: what uv says its version is once uv's installer has run, when
// that differs from uvSays (an old uv on PATH, a new one put in the home folder).
function stubs({ uv = true, node = true, brew = false, up = false, uvSays = "uv 0.13.7 (fake)", installedSays = null,
  installer = "good", sha256sum = "/fake/sha256sum", shasum = null, npmFails = false, shFails = false }: { uv?: boolean; node?: boolean; brew?: boolean; up?: boolean | "refused"; uvSays?: string; installedSays?: string | null; installer?: "good" | "tampered" | "empty"; sha256sum?: string | null; shasum?: string | null; npmFails?: boolean; shFails?: boolean } = {}) {
  const served = { good: "INSTALLER", tampered: "b'#!/bin/sh\\necho changed\\n'", empty: "b''" }[installer];
  const tool: (path: string | null) => string = path => path ? JSON.stringify(path) : "None";
  return [
    "import hashlib",
    `UV = ${JSON.stringify(UV)}`,
    `NPM = ${JSON.stringify(NPM)}`,
    "BREW = '/fake/brew'",
    `WHICH = {'uv': ${uv ? "UV" : "None"}, 'node': ${node ? "'/fake/node'" : "None"}, 'npm': ${node ? "NPM" : "None"}, 'brew': ${brew ? "BREW" : "None"}, 'curl': '/fake/curl', 'sha256sum': ${tool(sha256sum)}, 'shasum': ${tool(shasum)}}`,
    "cli.shutil.which = lambda name: WHICH.get(name)",
    // the node and npm every step runs are the pinned release's, got by pinned_tools, never PATH's
    `cli.pinned_tools = lambda: ${node ? "('/fake/pinned/node', NPM, None)" : "(None, None, 'the pinned Node could not be had (no network)')"}`,
    `UVSTATE = {'uv': ${uv ? "UV" : "None"}, 'says': ${JSON.stringify(uvSays + "\n")}}`,
    "cli.find_uv = lambda: UVSTATE['uv']",
    // /Applications, where uninstall also looks for an app, is a folder of the fake home's
    "cli.SYSTEM_APPS = cli.Path.home() / 'System Applications'",
    "INSTALLER = b'#!/bin/sh\\ntrue\\n'",
    "cli.UV_INSTALL_SHA256 = hashlib.sha256(INSTALLER).hexdigest()",
    "REAL_RUN = subprocess.run",
    "CALLS = []",
    "SH = {'no_modify': None}",
    "NPMRUN = {}",
    "def fake_run(argv, **kw):",
    "    argv = list(argv)",
    "    CALLS.append(argv)",
    "    here = cli.HERE",
    "    if argv[:2] == [UV, 'venv']:",
    "        venv = cli.DATA/'.venv'",
    "        (venv/'bin').mkdir(parents=True, exist_ok=True)",
    "        (venv/'pyvenv.cfg').write_text('home = /fake\\nversion_info = 3.14.10\\n')",
    "        for name in ('python', 'python3'):",
    "            (venv/'bin'/name).write_text('#!/bin/sh\\n')",
    "            os.chmod(venv/'bin'/name, 0o755)",
    "        return types.SimpleNamespace(returncode=0, stdout='', stderr='')",
    "    if argv[:3] == [UV, 'python', 'install']:",
    "        return types.SimpleNamespace(returncode=0, stdout='', stderr='')",
    "    if argv == [UV, '--version']:",
    "        return types.SimpleNamespace(returncode=0, stdout=UVSTATE['says'], stderr='')",
    "    if argv[:3] == [UV, 'pip', 'sync']:",
    "        return types.SimpleNamespace(returncode=0, stdout='Audited', stderr='')",
    "    if argv[:2] == [NPM, 'ci']:",
    "        NPMRUN['cwd'] = str(kw.get('cwd'))",
    "        package = here/'tests'/'node_modules'/'puppeteer-core'",
    "        package.mkdir(parents=True, exist_ok=True)",
    `        if ${npmFails ? "True" : "False"}:`,
    "            return types.SimpleNamespace(returncode=1, stdout='', stderr='')",
    "        pinned = json.loads((here/'tests'/'package.json').read_text())['dependencies']['puppeteer-core']",
    "        (package/'package.json').write_text(json.dumps({'name': 'puppeteer-core', 'version': pinned}))",
    "        return types.SimpleNamespace(returncode=0, stdout='', stderr='')",
    "    if argv[:2] == [BREW, 'install']:",
    "        UVSTATE['uv'] = UV",
    "        return types.SimpleNamespace(returncode=0, stdout='', stderr='')",
    "    if argv and argv[0] == 'curl':",
    `        return types.SimpleNamespace(returncode=0, stdout=${served}, stderr=b'')`,
    "    if argv and argv[0] == 'sh':",
    "        UVSTATE['uv'] = UV",
    ...(installedSays ? [`        UVSTATE['says'] = ${JSON.stringify(installedSays + "\n")}`] : []),
    "        SH['capture'] = kw.get('capture_output')",
    "        env = kw.get('env') or {}",
    "        SH['no_modify'] = env.get('UV_NO_MODIFY_PATH')",
    "        SH['input'] = kw.get('input')",
    "        first = (env.get('PATH') or '').split(os.pathsep)[0]",
    "        shim = os.path.join(first, 'sha256sum')",
    "        if first and os.path.isfile(shim):",
    "            probe = os.path.join(here, 'probe.txt')",
    "            open(probe, 'wb').write(b'x')",
    "            SH['shim'] = open(shim).read()",
    "            SH['shim_says'] = REAL_RUN([shim, '-b', probe], capture_output=True, text=True).stdout",
    `        return types.SimpleNamespace(returncode=${shFails ? 1 : 0}, stdout=b'downloading uv\\ninstalling to /fake/home\\n', stderr=b'the fake installer could not write uv\\n')`,
    "    raise AssertionError('unexpected subprocess: ' + ' '.join(map(str, argv)))",
    "cli.subprocess.run = fake_run",
    up === "refused"
      ? "cli.state = lambda port, timeout=2: cli.REFUSED"
      : up
        ? "cli.state = lambda port, timeout=2: {'boxes': [], 'listening': {}, 'busy': {}, 'listenerGap': {}}"
        : "cli.state = lambda port, timeout=2: None",
    "cli.find_tailscale = lambda: None",
  ].join("\n");
}

// run one command with stdout captured, then report the file set and the calls
function snapshot(callLine: string) {
  return [
    "buf = io.StringIO()",
    "result_exit = None",
    "try:",
    "    with contextlib.redirect_stdout(buf):",
    `        ${callLine}`,
    "except SystemExit as problem:",
    "    result_exit = problem.code",
    "here, data = cli.HERE, cli.DATA",
    "def ex(p):",
    "    return os.path.exists(str(p))",
    "files = {",
    "  'venv': ex(data/'.venv'/'bin'/'python'),",
    "  'node_modules': ex(here/'tests'/'node_modules'),",
    "  'root_node_modules': ex(cli.CLONE/'node_modules'),",
    "  'package_json': ex(cli.CLONE/'package.json'),",
    "  'package_lock': ex(cli.CLONE/'package-lock.json'),",
    "  'run_config': ex(data/'run.config.json'),",
    "  'seed': ex(data/'seed.json'),",
    "  'state': ex(data/'state.json'),",
    "  'transcript': ex(data/'transcript.jsonl'),",
    "  'uploads': ex(data/'uploads'),",
    "  'old_uploads': ex(data/'uploads-old'),",
    "  'notes_beside': ex(cli.CLONE.parent/'facilitator-internal'/'notes.txt'),",
    "  'logs': ex(cli.LOG_DIR),",
    "  'vapid': ex(data/'vapid-key.pem'),",
    "  'bridge_auth': ex(data/'bridge-auth.json'),",
    "  'settings': ex(data/'settings.json'),",
    "  'profile': ex(data/'profile.json'),",
    "  'magic_boxes': ex(data/'magic-boxes'),",
    "  'backups': ex(data/'backups'),",
    "  'data': ex(data),",
    "  'app': ex(here/'facilitator'),",
    "}",
    "sh = {k: (v.decode() if isinstance(v, bytes) else v) for k, v in SH.items()}",
    "print('RESULT ' + json.dumps({'out': buf.getvalue(), 'exit': result_exit, 'files': files, 'calls': CALLS, 'npm_cwd': NPMRUN.get('cwd'), 'sh_no_modify': SH['no_modify'], 'sh': sh}))",
  ].join("\n");
}

async function run<T = CliInstallResult>(dir: string, body: string, env: Record<string, string> = {}): Promise<T> {
  let stdout;
  const isolatedEnv: NodeJS.ProcessEnv = { ...process.env, HOME: path.join(dir, "home"), FACILITATOR_LOG_DIR: path.join(data(dir), "logs") };
  for (const name of ["ZDOTDIR", "BASH_ENV", "ENV"]) delete isolatedEnv[name];
  try {
    ({ stdout } = await execFileAsync("python3", ["-c", `${loadCli(dir)}\n${body}`], {
      cwd: dir,
      env: { ...isolatedEnv, ...env },
      timeout: 30000,
    }));
  } catch (problem) {
    throw new Error(`python failed:\n${problem.stdout || ""}\n${problem.stderr || ""}`);
  }
  const line = stdout.trim().split("\n").find(l => l.startsWith("RESULT "));
  assert.ok(line, `no RESULT line:\n${stdout}`);
  return JSON.parse(line.slice("RESULT ".length));
}

const installed: (files: Record<string, boolean>) => boolean = files => files.venv && files.run_config && files.seed;
const NPM_CI = [NPM, "ci", "--ignore-scripts", "--no-audit", "--no-fund"];
const npmRuns: (calls: string[][]) => string[][] = calls => calls.filter(c => c[0] === NPM);

test("install uses the script while uninstall remains a command", async () => {
  const dir = await freshClone();
  const source = await readFile(path.join(dir, "facilitator"), "utf8");
  assert.doesNotMatch(source, /^ {2}facilitator install$/m);
  assert.match(source, /^ {2}facilitator uninstall \[--keep-data \| --delete-data\]$/m, "uninstall is not in the usage");
  assert.match(source, /elif cmd == "_install" and os\.environ\.get\("FACILITATOR_INTERNAL_INSTALL"\)/);
  assert.match(source, /elif cmd == "uninstall":\n\s+cmd_uninstall\(args\)/, "uninstall is not dispatched");

  const unknown = await execFileAsync("python3", [path.join(dir, "facilitator"), "nonsense"], { cwd: dir })
    .then(() => null, error => error);
  assert.ok(unknown, "an unknown command was accepted");
  assert.doesNotMatch(unknown.stderr, /facilitator install/);
  assert.match(unknown.stderr, /facilitator uninstall \[--keep-data \| --delete-data\]/);
  assert.doesNotMatch(source, /wipe/i, "the facilitator command still mentions wipe");
});

test("install creates the environment and the config in one run, and no test packages", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));

  assert.equal(res.exit, null, res.out);
  assert.ok(installed(res.files), JSON.stringify(res.files));
  assert.equal(npmRuns(res.calls).length, 0, "a normal install ran npm: " + JSON.stringify(npmRuns(res.calls)));
  assert.deepEqual([res.files.node_modules, res.files.root_node_modules, res.files.package_json, res.files.package_lock],
    [false, false, false, false], "a normal install left test packages behind");
  assert.doesNotMatch(res.out, /npm|puppeteer|[Tt]est packages/, res.out);
  assert.equal(res.files.state, false, "install fabricated board data");

  assert.doesNotMatch(res.out, /runs this setup/, "the version of the Python that runs the setup was printed:\n" + res.out);
  assert.match(res.out, /✓ uv found\./);
  assert.match(res.out, /✓ uv found\.\n✓ Python 3\.14\.10 environment ready\.\n✓ Packages installed\.\n$/);
  assert.doesNotMatch(res.out, /Setting up|Installing the packages|Board settings created|Starting board created/,
    "a line between the two ready lines was printed:\n" + res.out);
  assert.doesNotMatch(res.out, /CPython|virtual environment|requirements\.txt|run\.config\.json|seed\.json|Board installed|Config lives|are in use here/,
    "uv's own lines or a file name were printed:\n" + res.out);
  assert.doesNotMatch(res.out, /Start it with/, "install.sh ends with the next steps, so the board step does not repeat them");
  assert.doesNotMatch(res.out, /\n\n\n/, "two blank lines in a row");

  const kinds = res.calls.map(c => `${c[0]} ${c[1]}`);
  assert.ok(kinds.includes(`${UV} venv`) && kinds.includes(`${UV} pip`), kinds.join(" | "));
  // the app's Python comes from uv and nowhere else, before the environment
  // that stands on it, which stands before the packages go in
  const lines = res.calls.map(c => c.join(" "));
  const at: (line: string) => number = line => lines.indexOf(line);
  assert.ok(at(`${UV} python install --no-bin 3.14.10`) >= 0, lines.join(" | "));
  assert.ok(at(`${UV} python install --no-bin 3.14.10`) < at(`${UV} venv --clear --managed-python --python 3.14.10 .venv`), lines.join(" | "));
  assert.ok(at(`${UV} venv --clear --managed-python --python 3.14.10 .venv`) < at(`${UV} pip sync --require-hashes --require-build-hashes `
    + `--build-constraints ${path.join(dir, "build-constraints.txt")} --python .venv/bin/python ${path.join(dir, "requirements.txt")}`), lines.join(" | "));
  // .venv is made in data/, beside app/, and never beside the code
  const venvCall = res.calls.findIndex(c => c[0] === UV && c[1] === "venv");
  assert.ok(venvCall >= 0);
  assert.ok(require("node:fs").existsSync(path.join(data(dir), ".venv", "pyvenv.cfg")), "no .venv in data/");
  assert.equal(require("node:fs").existsSync(path.join(dir, ".venv")), false, "a .venv beside the code");
});

test("every requirement and build tool is one exact version with the fingerprint of each of its files, and the sync demands them", async () => {
  const dir = await freshClone();
  // requirements.txt holds the board's packages; build-constraints.txt the tools a
  // package published as source only (http-ece) is built with
  for (const [name, least] of [["requirements.txt", 11], ["build-constraints.txt", 1]] as const) {
    const text = await readFile(path.join(dir, name), "utf8");
    const entries = text.replace(/\\\n/g, " ").split("\n").filter(line => line.trim() && !line.startsWith("#"));
    assert.ok(entries.length >= least, `only ${entries.length} entries in ${name}`);
    for (const entry of entries) {
      const parts = entry.trim().split(/\s+/);
      assert.match(parts[0], /^[A-Za-z0-9_.-]+==[0-9][A-Za-z0-9_.!+-]*$/, `not an exact version: ${entry.slice(0, 60)}`);
      const hashes = parts.slice(1);
      assert.ok(hashes.length >= 1, `${parts[0]} has no fingerprint`);
      for (const hash of hashes) assert.match(hash, /^--hash=sha256:[0-9a-f]{64}$/, `${parts[0]}: ${hash}`);
      assert.equal(new Set(hashes).size, hashes.length, `${parts[0]} lists a fingerprint twice`);
    }
    assert.doesNotMatch(text, /^\s*-(?!-hash=)/m, `an option line (index, link, editable) is in ${name}`);
    assert.doesNotMatch(text, /@\s*(git\+|https?:|file:)/, `an entry in ${name} comes from an address`);
  }
  assert.match(await readFile(path.join(dir, "build-constraints.txt"), "utf8"), /^setuptools==/m, "setuptools, which builds http-ece, is not pinned");

  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const sync = res.calls.find(c => c[0] === UV && c[1] === "pip" && c[2] === "sync");
  assert.deepEqual(sync, [UV, "pip", "sync", "--require-hashes", "--require-build-hashes", "--build-constraints",
                          path.join(dir, "build-constraints.txt"), "--python", ".venv/bin/python", path.join(dir, "requirements.txt")]);
});

test("uv is found before the Python is checked, so a missing Python can be left to uv", async () => {
  const dir = await freshClone();
  const order = [
    "FIND, CHECK = cli.find_uv, cli.check_python",
    "cli.find_uv = lambda: (CALLS.append(['order', 'uv']), FIND())[1]",
    "cli.check_python = lambda: (CALLS.append(['order', 'python']), CHECK())[1]",
  ].join("\n");
  const res = await run(dir, stubs() + "\n" + order + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit, null, res.out);
  const seen = res.calls.filter(c => c[0] === "order").map(c => c[1]);
  assert.deepEqual(seen.slice(0, 2), ["uv", "python"], seen.join(" "));
});

test("a second install changes nothing and says so", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const again = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));

  assert.equal(again.exit, null, again.out);
  assert.ok(installed(again.files));
  assert.match(again.out, /✓ Environment found in \.venv \(Python 3\.14\.10\)\./);
  assert.match(again.out, /✓ run\.config\.json found\./);
  assert.match(again.out, /✓ seed\.json found\./);

  // the environment is not rebuilt; only the idempotent sync runs again
  assert.equal(again.calls.some(c => c[0] === UV && c[1] === "venv"), false, "the .venv was rebuilt");
  assert.equal(npmRuns(again.calls).length, 0, "npm ran");
  assert.ok(again.calls.some(c => c[0] === UV && c[1] === "pip"), "the sync did not run");
});

test("install --dev adds the test packages from the lockfile, without running any package's scripts", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));

  assert.equal(res.exit, null, res.out);
  assert.ok(installed(res.files) && res.files.node_modules, JSON.stringify(res.files));
  assert.deepEqual(npmRuns(res.calls), [NPM_CI], "npm was run some other way: " + JSON.stringify(npmRuns(res.calls)));
  assert.equal(res.npm_cwd, path.join(dir, "tests"), "npm ci did not run against tests/package.json");
  assert.deepEqual([res.files.root_node_modules, res.files.package_json, res.files.package_lock], [false, false, false],
    "the test packages went into the checkout's root");
  assert.match(res.out, /✓ Python 3\.14\.10 environment ready\.\n✓ Packages installed\.\nInstalling the packages the tests need\.\n✓ Packages for the tests installed\.\n$/, res.out);
  assert.doesNotMatch(res.out, /npm|package-lock|Board installed/, "npm's own lines or a file name were printed:\n" + res.out);
  const lines = res.calls.map(c => c.join(" "));
  assert.ok(lines.indexOf(NPM_CI.join(" ")) > lines.findIndex(line => line.startsWith(`${UV} pip sync`)), "the test packages came before the board's own");
});

test("a second install --dev keeps the packages, and moves them when the pinned version moves", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  const again = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  assert.equal(again.exit, null, again.out);
  assert.match(again.out, /✓ Test packages found\./);
  assert.equal(npmRuns(again.calls).length, 0, "npm ran again for packages that were already there");

  const manifest = path.join(dir, "tests", "package.json");
  const moved = JSON.parse(await readFile(manifest, "utf8"));
  moved.dependencies["puppeteer-core"] = "99.0.0";
  await writeFile(manifest, JSON.stringify(moved));
  const third = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  assert.deepEqual(npmRuns(third.calls), [NPM_CI], "a new pinned version was not installed");
});

test("a normal install after a --dev one keeps the test packages and does not touch them", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  const again = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(again.exit, null, again.out);
  assert.equal(again.files.node_modules, true, "a normal install removed the test packages");
  assert.equal(npmRuns(again.calls).length, 0);
});

test("install --dev without node or npm stops before anything is built", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs({ node: false }) + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  assert.equal(String(res.exit).trim(), "⚠ --dev needs the pinned Node and its npm, and the pinned Node could not be had (no network).\n  Check the network, then run ./install.sh --dev again.");
  assert.equal(res.calls.length, 0, "something ran before the check: " + JSON.stringify(res.calls));
  assert.deepEqual([res.files.venv, res.files.run_config, res.files.seed, res.files.node_modules], [false, false, false, false]);
});

test("a failed npm ci in a --dev install is said plainly, and uninstall still takes back what it left", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs({ npmFails: true }) + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  assert.equal(String(res.exit).trim(), "⚠ npm could not install the test packages.\n  See the output above, then run ./install.sh --dev again.");
  assert.ok(res.files.venv && res.files.node_modules, "the board's own install did not stand");
  const gone = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(gone.files.node_modules, false, "the partial packages stayed");
  assert.match(gone.out, /✓ Removed tests\/node_modules\./);
});

test("a tests/node_modules that was there before install --dev is used, and uninstall leaves it alone", async () => {
  const dir = await freshClone();
  const own = path.join(dir, "tests", "node_modules", "puppeteer-core");
  await mkdir(own, { recursive: true });
  const pinned = JSON.parse(await readFile(path.join(dir, "tests", "package.json"), "utf8")).dependencies["puppeteer-core"];
  await writeFile(path.join(own, "package.json"), JSON.stringify({ name: "puppeteer-core", version: pinned }));
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  assert.equal(res.exit, null, res.out);
  assert.match(res.out, /✓ Test packages found\./);
  assert.equal(npmRuns(res.calls).length, 0);
  const gone = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.match(gone.out, /⊘ Kept tests\/node_modules: it is not recorded as installer-owned\./);
  assert.equal(gone.files.node_modules, true, "uninstall removed packages the install did not make");
});

test("install takes --dev and nothing else", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--nonsense'])"));
  assert.match(String(res.exit), /^install takes only --dev; got --nonsense\nusage: \.\/install\.sh \[--dev\]\n/);
  assert.equal(res.calls.length, 0);
  const help = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--help'])"));
  assert.equal(help.exit, null);
  assert.match(help.out, /^usage: \.\/install\.sh \[--dev\]\n/);
  assert.equal(help.out, "usage: ./install.sh [--dev]\n\nInstalls Facilitator on this Mac.\n\n  --dev   also install what the test suite needs (downloads the Node the app is pinned to)\n");
  assert.doesNotMatch(help.out, /when node is present/);
  assert.equal(help.calls.length, 0);
});

test("the test packages are one exact version, locked with a fingerprint on every file, and kept out of git", async () => {
  const manifest = JSON.parse(await readFile(path.join(ROOT, "tests", "package.json"), "utf8"));
  const lock = JSON.parse(await readFile(path.join(ROOT, "tests", "package-lock.json"), "utf8"));
  const wanted = Object.entries<string>(manifest.dependencies);
  assert.ok(wanted.length >= 1 && !manifest.devDependencies && !manifest.optionalDependencies && !manifest.scripts, "an unexpected section in tests/package.json");
  for (const [name, version] of wanted) assert.match(version, /^\d+\.\d+\.\d+$/, `${name} is not one exact version: ${version}`);
  assert.equal(lock.lockfileVersion, 3);
  assert.deepEqual(lock.packages[""].dependencies, manifest.dependencies, "the lockfile was made for other packages");
  for (const [place, entry] of Object.entries<{ integrity: string; resolved: string; version: string; hasInstallScript?: boolean }>(lock.packages)) {
    if (!place) continue;
    assert.match(entry.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/, `${place} has no sha512 fingerprint`);
    assert.match(entry.resolved, /^https:\/\/registry\.npmjs\.org\/[^?#]+\.tgz$/, `${place} does not come from the npm registry by name`);
    assert.match(entry.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/, `${place} is not one exact version`);
    assert.ok(!entry.hasInstallScript, `${place} runs a script when installed`);
  }
  for (const [name, version] of wanted) assert.equal(lock.packages[`node_modules/${name}`].version, version);
  const ignored = await readFile(path.join(ROOT, "..", ".gitignore"), "utf8");
  assert.match(ignored, /^\/app\/tests\/node_modules\/$/m, "app/tests/node_modules is not ignored");
  assert.doesNotMatch(ignored, /^(\/?tests\/)?package(-lock)?\.json$/m, "the pinned files are ignored, so they would never be committed");
});

test("a user's own config is left untouched by install", async () => {
  const dir = await freshClone();
  await mkdir(data(dir));
  await writeFile(path.join(data(dir), "run.config.json"), JSON.stringify({ port: 9001, lanes: [], mine: true }));
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.match(res.out, /✓ run\.config\.json found\./);
  const kept = JSON.parse(await readFile(path.join(data(dir), "run.config.json"), "utf8"));
  assert.equal(kept.mine, true, "install overwrote a config the user had already written");
});

test("install writes the config files and its record into data/, and nothing beside the code", async () => {
  const dir = await freshClone();
  const before = (await require("node:fs/promises").readdir(dir)).sort();
  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit, null, res.out);
  for (const name of ["run.config.json", "seed.json", ".facilitator-install.json"])
    await readFile(path.join(data(dir), name), "utf8");
  const after = (await require("node:fs/promises").readdir(dir) as string[]).filter(n => n !== "__pycache__").sort();
  assert.deepEqual(after, before, "install wrote beside the code");
  assert.equal((await require("node:fs/promises").stat(data(dir))).mode & 0o777, 0o700, "data/ is not private");
  // the example's own words, with the port install picked
  const example = JSON.parse(await readFile(path.join(dir, "seed.example.json"), "utf8"));
  assert.deepEqual(JSON.parse(await readFile(path.join(data(dir), "seed.json"), "utf8")), example);
});

test("uninstall preserves a preexisting config and an edited generated seed", async () => {
  const dir = await freshClone();
  await mkdir(data(dir));
  await writeFile(path.join(data(dir), "run.config.json"), '{"mine":true}');
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await writeFile(path.join(data(dir), "seed.json"), '{"edited":true}');
  const result = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(await readFile(path.join(data(dir), "run.config.json"), "utf8"), '{"mine":true}');
  assert.equal(await readFile(path.join(data(dir), "seed.json"), "utf8"), '{"edited":true}');
  assert.match(result.out, /⊘ Kept run\.config\.json: it is not recorded as installer-owned\./);
  assert.match(result.out, /⊘ Kept seed\.json: it has changed since install\./);
});

test("a normal install needs no node and says nothing about it", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs({ node: false }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit, null, res.out);
  assert.equal(res.files.node_modules, false);
  assert.equal(res.files.package_json, false);
  assert.ok(res.files.venv && res.files.run_config && res.files.seed);
  assert.doesNotMatch(res.out, /node|npm|test packages/i);
});

test("when uv is missing, install uses the astral.sh script without touching a profile, with or without Homebrew here", async () => {
  for (const brew of [false, true]) {
    const dir = await freshClone();
    const res = await run(dir, stubs({ uv: false, brew }) + "\n" + snapshot("cli.cmd_install(['install'])"));
    assert.equal(res.exit, null, res.out);
    assert.match(res.out, /uv is not installed\. Installing it with the astral\.sh installer\ninto your home\.\n✓ uv installed\./);
    assert.doesNotMatch(res.out, /Homebrew|brew/);
    assert.ok(res.calls.some(c => c[0] === "curl"), "the installer was not downloaded");
    assert.ok(res.calls.some(c => c[0] === "sh"), "the installer script was not run");
    assert.equal(res.sh_no_modify, "1", "the installer was allowed to change a shell profile");
    assert.equal(res.calls.some(c => c[0] === "/fake/brew"), false, `brew ${brew ? "here" : "absent"}: Homebrew was used`);
    assert.ok(installed(res.files), "the install did not continue after uv was installed");
  }
});

test("the uv installer's own lines are held back when it works, and only their end is shown, under the failure line, when it fails", async () => {
  const dir = await freshClone();
  const good = await run(dir, stubs({ uv: false }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(good.exit, null, good.out);
  assert.equal(good.sh.capture, true, "the installer's output was not held back");
  assert.doesNotMatch(good.out, /downloading uv|installing to/, good.out);
  assert.match(good.out, /into your home\.\n✓ uv installed\./);

  const other = await freshClone();
  const bad = await run(other, stubs({ uv: false, shFails: true }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.ok(typeof bad.exit === "string", "the install went on after the uv installer failed");
  assert.equal(bad.exit, "\n⚠ The uv installer did not finish.\n  Last lines from the uv installer:\n"
    + "    downloading uv\n    installing to /fake/home\n    the fake installer could not write uv\n"
    + "  Install uv yourself, then run ./install.sh again.");
  assert.match(bad.out, /into your home\.\n$/, "something was printed besides the installer's own lines");
  assert.doesNotMatch(bad.out, /✓ uv installed\./);
  assert.equal(bad.files.venv, false, "the environment was made");
});

test("a failed step's held output is cut to its last ten lines, without colour, progress redraws or blank lines", async () => {
  const dir = await freshClone();
  const body = [
    "said = ''.join(f'line {n}\\n' for n in range(1, 15)) + '\\n\\x1b[31merror:\\x1b[0m it broke\\r\\n'",
    "print('RESULT ' + json.dumps({",
    "  'lines': cli.held_lines('uv', said, None),",
    "  'redraw': cli.held_lines('uv', b'10%\\r55%\\r100% done\\n'),",
    "  'none': cli.held_lines('uv', '', b'\\n \\n', None),",
    "}))",
  ].join("\n");
  const res = await run<{ lines: string[]; redraw: string[]; none: string[] }>(dir, body);
  assert.deepEqual(res.lines, ["Last lines from uv:", ...[6, 7, 8, 9, 10, 11, 12, 13, 14].map(n => `  line ${n}`), "  error: it broke"]);
  assert.deepEqual(res.redraw, ["Last lines from uv:", "  100% done"]);
  assert.deepEqual(res.none, []);
});

const UV_PIN = "0.13.8";
const UV_PIN_SHA256 = "4d8fa56e00f16b66feecacbd943773c61d61ab768b13856de350d86fd8740e2f";

test("the uv installer is one exact version, fetched over https only and run only as downloaded", async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs({ uv: false }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit, null, res.out);
  const curl = res.calls.find(c => c[0] === "curl");
  assert.deepEqual(curl, ["curl", "--proto", "=https", "--tlsv1.2", "-LsSf", `https://astral.sh/uv/${UV_PIN}/install.sh`]);
  assert.equal(res.sh.input, "#!/bin/sh\ntrue\n", "what ran is not what was checked");

  const source = await readFile(path.join(dir, "facilitator"), "utf8");
  assert.match(source, new RegExp(`^UV_PIN = "${UV_PIN.replace(/\./g, "\\.")}"$`, "m"));
  assert.match(source, new RegExp(`^UV_INSTALL_SHA256 = "${UV_PIN_SHA256}"$`, "m"));
  assert.doesNotMatch(source, /astral\.sh\/uv\/install\.sh/, "the unpinned address is still there");
});

test("a uv installer that does not match its fingerprint is refused and never run", async () => {
  for (const installer of ["tampered", "empty"] as const) {
    const dir = await freshClone();
    const res = await run(dir, stubs({ uv: false, installer }) + "\n" + snapshot("cli.cmd_install(['install'])"));
    assert.ok(typeof res.exit === "string", `${installer}: the install went on`);
    assert.equal(res.calls.some(c => c[0] === "sh"), false, `${installer}: the downloaded script ran`);
    assert.doesNotMatch(res.out, /✓ uv installed\./);
    assert.equal(res.files.venv, false, `${installer}: the environment was made`);
  }
  const dir = await freshClone();
  const res = await run(dir, stubs({ uv: false, installer: "tampered" }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit!.trim(), "⚠ The uv installer from astral.sh is not the one this checkout expects.\n  Nothing was run. Install uv yourself, then run ./install.sh again.");
});

test("uv's installer checks its own downloads on a Mac, which has shasum and no sha256sum", {
  skip: !require("node:fs").existsSync("/usr/bin/shasum") && "no shasum here",
}, async () => {
  const dir = await freshClone();
  const res = await run(dir, stubs({ uv: false, sha256sum: null, shasum: "/usr/bin/shasum" }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(res.exit, null, res.out);
  assert.match(res.sh.shim!, /shasum/, "no sha256sum was provided to the installer");
  // the same line a sha256sum prints for the file holding one letter
  assert.equal(res.sh.shim_says!.split(" ")[0], require("node:crypto").createHash("sha256").update("x").digest("hex"));
  assert.match(res.sh.shim_says!, / \*.*probe\.txt\n$/, "the shim did not answer in sha256sum's format");
});

test("where sha256sum already exists the installer is given no stand-in, and with no way to check at all it is not run", async () => {
  const dir = await freshClone();
  const have = await run(dir, stubs({ uv: false }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(have.exit, null, have.out);
  assert.equal(have.sh.shim, undefined, "a stand-in hid the real sha256sum");

  const none = await run(dir, stubs({ uv: false, sha256sum: null, shasum: null }) + "\n" + snapshot("cli.cmd_install(['install'])"));
  assert.equal(none.exit!.trim(), "⚠ Cannot check what the uv installer downloads: neither sha256sum nor shasum is here.\n  Nothing was run. Install uv yourself, then run ./install.sh again.");
  assert.equal(none.calls.some(c => c[0] === "sh"), false);
});

test("a uv older than 0.13.6, or one that cannot say its version, is left alone and uv's own installer puts the pinned one in the home folder", async () => {
  const INSTALLING = " is too old to install Python 3.14.10.\nInstalling uv 0.13.8 with the astral.sh installer into your home.\n";
  for (const [label, uvSays, who] of [
    ["Homebrew's", "uv 0.11.18 (Homebrew 2026-06-01 aarch64-apple-darwin)", "uv 0.11.18"],
    ["one short", "uv 0.13.5", "uv 0.13.5"],
    ["unreadable", "something else", `The uv at ${UV}, whose version could not be read,`],
  ] as [string, string, string][]) {
    const dir = await freshClone();
    const res = await run(dir, stubs({ uvSays, installedSays: "uv 0.13.8" }) + "\n" + snapshot("cli.cmd_install(['install'])"));
    assert.equal(res.exit, null, `${label}: ${res.out}`);
    assert.ok(res.out.startsWith(`${who}${INSTALLING}✓ uv installed.\n`), `${label}: ${JSON.stringify(res.out)}`);
    const curl = res.calls.find(c => c[0] === "curl");
    assert.deepEqual(curl, ["curl", "--proto", "=https", "--tlsv1.2", "-LsSf", `https://astral.sh/uv/${UV_PIN}/install.sh`], label);
    assert.equal(res.files.venv, true, label);
  }
});

test("a uv still too old after uv's own installer ran stops install in one line before anything is made", async () => {
  const TAIL = " is too old to install Python 3.14.10: upgrade it to 0.13.6 or newer (uv self update), then run ./install.sh again.";
  for (const [label, options, who] of [
    ["found", { uvSays: "uv 0.8.19 (Homebrew 2025-09-19)" }, "uv 0.8.19"],
    ["just installed", { uv: false, uvSays: "uv 0.8.19" }, "uv 0.8.19"],
    ["unreadable", { uvSays: "something else" }, `The uv at ${UV}, whose version could not be read,`],
  ] as [string, { uv?: boolean; uvSays?: string }, string][]) {
    const dir = await freshClone();
    const res = await run(dir, stubs(options) + "\n" + snapshot("cli.cmd_install(['install'])"));
    assert.ok(typeof res.exit === "string" && res.exit.trim() === `⚠ ${who}${TAIL}`, `${label}: ${JSON.stringify(res.exit)}`);
    assert.doesNotMatch(res.out, /✓ uv (found|installed)\./, label);
    assert.equal(res.files.venv, false, label);
    assert.equal(res.files.run_config, false, label);
    assert.equal(res.calls.some(c => c[0] === UV && c[1] !== "--version"), false, `${label}: uv was used anyway`);
  }
  // 0.13.6 itself is enough, and 0.13.10 is newer than 0.13.6
  for (const uvSays of ["uv 0.13.6", "uv 0.13.10 (Homebrew)"]) {
    const dir = await freshClone();
    const res = await run(dir, stubs({ uvSays }) + "\n" + snapshot("cli.cmd_install(['install'])"));
    assert.equal(res.exit, null, `${uvSays}: ${res.out}`);
    assert.equal(res.calls.some(c => c[0] === "curl"), false, `${uvSays}: the installer was fetched`);
  }
});

test("find_uv prefers a uv on PATH, and a new enough one in the home folder over a too old one there", async () => {
  const dir = await freshClone();
  const bin = path.join(dir, "bin");
  const home = path.join(dir, "home");
  const homeBin = path.join(home, ".local", "bin");
  const fsp = await import("node:fs/promises");
  await mkdir(bin, { recursive: true });
  await mkdir(homeBin, { recursive: true });
  const fake = async (file: string, says: string) => {
    await writeFile(file, `#!/bin/sh\necho "${says}"\n`);
    await fsp.chmod(file, 0o755);
  };
  const found = async () => (await execFileAsync("python3", ["-c", `${loadCli(dir)}\nprint(cli.find_uv())`],
    { cwd: dir, env: { ...process.env, HOME: home, PATH: `${bin}${path.delimiter}${process.env.PATH}` } })).stdout.trim();
  await fake(path.join(bin, "uv"), "uv 0.13.7 (Homebrew)");
  assert.equal(await found(), path.join(bin, "uv"), "only the one on PATH");
  await fake(path.join(homeBin, "uv"), "uv 0.13.7");
  assert.equal(await found(), path.join(bin, "uv"), "both new enough: PATH first");
  await fake(path.join(bin, "uv"), "uv 0.11.18 (Homebrew 2026-06-01 aarch64-apple-darwin)");
  assert.equal(await found(), path.join(homeBin, "uv"), "the too old one on PATH won");
  await fake(path.join(homeBin, "uv"), "uv 0.12.22");
  assert.equal(await found(), path.join(bin, "uv"), "none new enough: PATH first");
});

test("uninstall removes the environment, test packages and config, and keeps the board's data", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install', '--dev'])"));
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  // gone: exactly what install made
  assert.equal(res.files.venv, false);
  assert.equal(res.files.node_modules, false);
  assert.equal(res.files.run_config, false);
  assert.equal(res.files.seed, false);
  // kept: the board's data, and the files that ship in the checkout
  assert.ok(res.files.state && res.files.transcript && res.files.uploads && res.files.old_uploads
    && res.files.logs && res.files.vapid && res.files.notes_beside, JSON.stringify(res.files));
  for (const name of ["package.json", "package-lock.json"]) {
    await readFile(path.join(dir, "tests", name), "utf8");
  }

  assert.match(res.out, /✓ Removed \.venv\./);
  assert.match(res.out, /✓ Removed tests\/node_modules\./);
  assert.match(res.out, /✓ Removed run\.config\.json\./);
  assert.doesNotMatch(res.out, /Kept (state|transcript|logs|vapid|bridge-auth)|Kept link|not present|are kept/);
  assert.doesNotMatch(res.out, /package(-lock)?\.json/, "uninstall mentioned the pinned files that ship in the checkout");
});

test("uninstall still takes back test packages that an older install put in the checkout's root", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const manifest = '{"dependencies":{"puppeteer-core":"^25.5.0"}}';
  const lock = '{"lockfileVersion":3}';
  // where installs before --dev put them: the checkout's top, above app/
  const top = path.join(dir, "..");
  await mkdir(path.join(top, "node_modules", "puppeteer-core"), { recursive: true });
  await writeFile(path.join(top, "package.json"), manifest);
  await writeFile(path.join(top, "package-lock.json"), lock);
  const sum: (text: string) => string = text => require("node:crypto").createHash("sha256").update(text).digest("hex");
  const recordPath = path.join(data(dir), ".facilitator-install.json");
  const record = JSON.parse(await readFile(recordPath, "utf8"));
  Object.assign(record, { node_modules: "directory", "package.json": sum(manifest), "package-lock.json": sum(lock) });
  await writeFile(recordPath, JSON.stringify(record));

  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.deepEqual([res.files.root_node_modules, res.files.package_json, res.files.package_lock, res.files.venv], [false, false, false, false]);
  assert.match(res.out, /✓ Removed node_modules\.\n✓ Removed package\.json\.\n✓ Removed package-lock\.json\./);
});

// what fabricateData puts in data/: a no and then a yes deletes all of it,
// and every other way through uninstall keeps all of it
const BOARD_DATA = ["state", "transcript", "settings", "profile", "uploads", "old_uploads", "magic_boxes",
  "logs", "vapid", "bridge_auth", "backups"];
const keptAll: (files: Record<string, boolean>) => boolean = files => BOARD_DATA.every(key => files[key]);
const keptNone: (files: Record<string, boolean>) => boolean = files => BOARD_DATA.every(key => !files[key]);
const FIRST = "Keep your board's data (cards, attachments, settings, logs, phone sign-in and backups)? [Y/n] ";
const SURE = "Are you sure? Your cards, attachments, settings, logs, phone sign-in and backups will be deleted for good. [y/N] ";

test("uninstall keeps only the data section, then check-mark lines and the finish", async () => {
  const dir = await freshClone();
  const home = path.join(dir, "home");
  await mkdir(home);
  const env = { SHELL: "/bin/zsh" };
  const setup = ["import shell_integration", "shell_integration.install()",
    stubs(), snapshot("cli.cmd_install(['install'])")].join("\n");
  assert.equal((await run(dir, setup, env)).exit, null);
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"), env);
  assert.equal(res.exit, null, res.out);
  const lines = res.out.split("\n");
  const at = lines.indexOf("Your board's data");
  assert.ok(at > 0, res.out);
  assert.equal(lines[at - 1], "", "no blank line before the section title");
  assert.equal(lines[at + 1], "─".repeat("Your board's data".length), "the rule under the title");
  assert.equal(lines[at + 2], "", "no blank line after the rule");
  assert.deepEqual(lines.slice(at + 3, at + 7), [
    "Your cards and their history, attachments, settings, logs, phone",
    "sign-in and backups are in:",
    `  ${path.join(dir, "..", "data")}`,
    'Only a no and then a yes to "Are you sure?" deletes them.',
  ]);
  assert.deepEqual(lines.filter(line => /^─+$/.test(line)).length, 1, "more than one section");
  assert.doesNotMatch(res.out, /\d\. |Command and skill|Board files|Board data|attachments question/);
  assert.doesNotMatch(res.out, /\n\n\n/, "two blank lines in a row");
  const tail = res.out.slice(res.out.indexOf("Run uninstall in a terminal to delete it.\n"));
  assert.equal(tail, [
    "Run uninstall in a terminal to delete it.",
    "",
    "✓ facilitator command and agent skill removed",
    "✓ Removed .venv.",
    "✓ Removed run.config.json.",
    "✓ Removed seed.json.",
    "",
    "✦ Uninstall finished.",
    "",
    "This folder was left in place.",
    "",
  ].join("\n"));
});

test("uninstall keeps the board's data with no terminal to ask on", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptAll(res.files), "data went with no terminal: " + JSON.stringify(res.files));
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your/, "a noninteractive run was asked");
  assert.match(res.out, /⊘ Keeping your board's data: there is no terminal to ask on\.\nRun uninstall in a terminal to delete it\./);
});

test("uninstall --wipe is refused like any unknown option and deletes no board data", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--wipe'])"));
  assert.match(String(res.exit), /^\n⚠ Unknown option: --wipe\.\n  uninstall takes --keep-data or --delete-data\./);
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your|uninstaller/, "a refused run asked or showed the banner");
  assert.ok(installed(res.files) && keptAll(res.files), JSON.stringify(res.files));
  assert.equal(await readFile(path.join(data(dir), "bridge-auth.json"), "utf8"), "{}");
  assert.equal(await readFile(path.join(data(dir), "bridge-auth.lock"), "utf8"), "");

  const real = await execFileAsync("python3", [path.join(dir, "facilitator"), "uninstall", "--wipe"], { cwd: dir })
    .then(() => null, error => error);
  assert.ok(real, "uninstall accepted --wipe");
  assert.equal(real.code, 1);
  assert.match(real.stderr, /⚠ Unknown option: --wipe\./);
  assert.match(real.stderr, /usage: facilitator uninstall \[--keep-data \| --delete-data\]/);
});

// a terminal on stdin that answers the questions with the given text
function answering(text: string) {
  return [
    "class Tty(io.StringIO):",
    "    def isatty(self):",
    "        return True",
    `cli.sys.stdin = Tty(${JSON.stringify(text)})`,
  ].join("\n");
}

test("the data question comes right after the banner, before anything is removed", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + answering("\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  const title = res.out.indexOf("uninstaller");
  const question = res.out.indexOf(FIRST);
  const removed = res.out.indexOf("✓ Removed ");
  assert.ok(title >= 0 && res.out.slice(0, title).includes("█████"), res.out);
  assert.ok(title < question && question < removed, res.out);
  assert.doesNotMatch(res.out.slice(title, question), /✓ Removed|⊘ Kept/, "something was done before the question");
});

for (const [said, name] of [["\n", "Enter"], ["maybe\n", "an unclear answer"], ["y\n", "a yes"], ["", "end of input"]]) {
  test(`${name} at the data question keeps it all and asks nothing more`, async () => {
    const dir = await freshClone();
    await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
    await fabricateData(dir);

    const res = await run(dir, stubs() + "\n" + answering(said) + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
    assert.equal(res.exit, null, res.out);
    assert.ok(res.out.includes(FIRST), res.out);
    assert.doesNotMatch(res.out, /Are you sure\? Your/, `${name} was asked to confirm`);
    assert.ok(keptAll(res.files), `${name} deleted data: ` + JSON.stringify(res.files));
    assert.equal(await readFile(path.join(uploads(dir), "card.png"), "utf8"), "img");
    assert.equal(res.files.venv, false, "the rest of uninstall did not run");
  });
}

for (const said of ["n\ny\n", " No \n YES \n"]) {
  test(`a no and then a yes (${JSON.stringify(said)}) delete everything in data/ and nothing else`, async () => {
    const dir = await freshClone();
    await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
    await fabricateData(dir);

    const res = await run(dir, stubs() + "\n" + answering(said) + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
    assert.equal(res.exit, null, res.out);
    assert.ok(res.out.includes(FIRST + SURE), "the second question did not follow the first: " + res.out);
    assert.ok(keptNone(res.files), "data survived a no and a yes: " + JSON.stringify(res.files));
    assert.equal(res.files.data, false, "data/ was left behind with nothing in it");
    assert.equal(res.files.venv, false);
    // the program and a folder beside the clone stay
    assert.equal(res.files.app, true, "the program went with the data");
    assert.equal(res.files.notes_beside, true, "a folder beside the clone was touched");
    assert.match(res.out, /✓ Removed \.venv\.\n✓ Removed your board's data in .*facilitator\/data\.\n/);
    assert.doesNotMatch(res.out, /Kept (run\.config|seed|\.venv|link)|Removed run\.config\.json|Keeping your board's data/);
  });
}

for (const [said, name] of [["n\n\n", "Enter"], ["n\nn\n", "a no"], ["n\nsure\n", "an unclear answer"], ["n\n", "end of input"]]) {
  test(`a no and then ${name} at "Are you sure?" keeps it all`, async () => {
    const dir = await freshClone();
    await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
    await fabricateData(dir);

    const res = await run(dir, stubs() + "\n" + answering(said) + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
    assert.equal(res.exit, null, res.out);
    assert.ok(res.out.includes(FIRST + SURE), res.out);
    assert.ok(keptAll(res.files), `${name} deleted data: ` + JSON.stringify(res.files));
    assert.match(res.out, /⊘ Keeping your board's data\.\n\n/);
    assert.equal(res.files.venv, false, "the rest of uninstall did not run");
  });
}

test("Ctrl-C at either question stops uninstall before anything is removed", async () => {
  for (const flag of [[], ["--delete-data"]]) {
    const dir = await freshClone();
    await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
    await fabricateData(dir);
    const interrupt = "\ndef stopped(question):\n    print(question, end='')\n    raise KeyboardInterrupt\ncli.input = stopped";
    const res = await run(dir, stubs() + "\n" + answering("") + interrupt + "\n"
      + snapshot(`cli.cmd_uninstall(${JSON.stringify(["uninstall", ...flag])})`));
    assert.match(String(res.exit), /^\n⚠ Stopped at the question about your board's data\.\n  Nothing was removed\.$/, String(res.exit));
    assert.ok(installed(res.files) && keptAll(res.files), JSON.stringify(res.files));
  }
});

test("a yes keeps a .venv install did not make, and data/ with it", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const recordPath = path.join(data(dir), ".facilitator-install.json");
  const record = JSON.parse(await readFile(recordPath, "utf8"));
  delete record[".venv"];
  await writeFile(recordPath, JSON.stringify(record));

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(res.files.venv, true, "a .venv install did not make was deleted");
  assert.equal(res.files.run_config, false);
  assert.match(res.out, /⊘ Kept \.venv: it is not recorded as installer-owned\.\n✓ Removed your board's data in /);
});

test("a yes deletes a changed config with the rest, without first saying it was kept", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  await writeFile(path.join(data(dir), "run.config.json"), '{"port": 9000}');

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.equal(res.files.run_config, false, "the changed config survived a yes");
  assert.doesNotMatch(res.out, /Kept run\.config\.json/);
});

test("a no and a yes never follow a link out of data/", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const outside = path.join(dir, "..", "..", "elsewhere");
  await mkdir(path.join(outside, "pictures"), { recursive: true });
  await writeFile(path.join(outside, "pictures", "precious.png"), "img");
  await writeFile(path.join(outside, "file.png"), "img");
  // a linked folder and a linked file inside the server's folder, and the old
  // in-repo folder itself replaced by a link
  await symlink(path.join(outside, "pictures"), path.join(uploads(dir), "linked"));
  await symlink(path.join(outside, "file.png"), path.join(uploads(dir), "linked.png"));
  await rm(path.join(data(dir), "uploads-old"), { recursive: true });
  await symlink(path.join(outside, "pictures"), path.join(data(dir), "uploads-old"));

  const res = await run(dir, stubs() + "\n" + answering("no\nyes\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.equal(res.files.uploads, false, "the attachments folder with links inside was not removed");
  assert.equal(res.files.state, false);
  assert.equal(await readFile(path.join(outside, "pictures", "precious.png"), "utf8"), "img");
  assert.equal(await readFile(path.join(outside, "file.png"), "utf8"), "img");
  assert.ok((await lstat(path.join(data(dir), "uploads-old"))).isSymbolicLink(), "the linked old folder was removed");
  assert.match(res.out, /✓ Removed your board's data in .*\n⊘ Kept link .*data\/uploads-old\.\nA link is not followed\. Remove it by hand\./);
  assert.equal(res.files.notes_beside, true, "a folder beside the clone was touched");
});

test("a no and a yes keep a data/ that is itself a link, and delete nothing in the folder it points to", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  // data/ moved out of the checkout and linked back in its place
  const outside = path.join(dir, "..", "..", "elsewhere-data");
  await rename(data(dir), outside);
  await symlink(outside, data(dir));

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(res.out.includes(FIRST + SURE), res.out);
  assert.ok(keptAll(res.files), "board data went through the link: " + JSON.stringify(res.files));
  assert.equal(await readFile(path.join(outside, "uploads", "card.png"), "utf8"), "img");
  assert.equal(await readFile(path.join(outside, "uploads-old", "keep.png"), "utf8"), "img");
  assert.ok((await lstat(data(dir))).isSymbolicLink(), "the linked data/ was removed");
  assert.match(res.out, /\n⊘ Kept link .*facilitator\/data\.\nA link is not followed\. Remove it by hand\.\n/);
  assert.doesNotMatch(res.out, /Removed your board's data/);
  assert.equal(res.files.notes_beside, true, "a folder beside the clone was touched");
});

test("a board that never ran has no data to ask about", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your/);
  assert.match(res.out, /No board data found\./);
  assert.deepEqual([res.files.venv, res.files.run_config, res.files.seed], [false, false, false]);
});

// another copy of the board beside this one: before data/, copies in one
// parent folder shared the attachments folder beside them; now each keeps its
// own in its data/, so uninstall asks once and touches nothing of theirs
async function addCopy(dir: string, name = "facilitator-second") {
  const copy = path.join(dir, "..", "..", name);
  await mkdir(path.join(copy, "data", "uploads"), { recursive: true });
  await writeFile(path.join(copy, "server.py"), "");
  await writeFile(path.join(copy, "facilitator"), "");
  await writeFile(path.join(copy, "data", "uploads", "theirs.png"), "img");
  return copy;
}

test("a no and a yes with other copies of the board beside this one ask nothing more and touch only this copy", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const copy = await addCopy(dir);
  await addCopy(dir, "facilitator-worktree-a");

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), "this copy's data stayed after a no and a yes");
  assert.doesNotMatch(res.out, /Remove it for them as well|Another copy|Other copies|for the other copies/,
    "a question about other copies was asked");
  assert.equal(await readFile(path.join(copy, "data", "uploads", "theirs.png"), "utf8"), "img", "the other copy was touched");
  assert.equal(await readFile(path.join(copy, "server.py"), "utf8"), "");
  assert.equal(res.files.notes_beside, true, "a folder beside the clone was touched");
});

test("--delete-data asks only \"Are you sure?\", and a yes deletes this copy's data and nothing of another copy's", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const copy = await addCopy(dir);

  const res = await run(dir, stubs() + "\n" + answering("y\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(!res.out.includes(FIRST), "the flag did not answer the first question");
  assert.ok(res.out.includes(SURE), "the flag skipped the confirmation");
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(res.files.notes_beside, true, "a folder beside the clone was touched");
  assert.equal(await readFile(path.join(copy, "data", "uploads", "theirs.png"), "utf8"), "img", "the other copy was touched");
});

test("--delete-data keeps it all after Enter at \"Are you sure?\", and with no terminal", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const enter = await run(dir, stubs() + "\n" + answering("\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(enter.exit, null, enter.out);
  assert.ok(enter.out.includes(SURE + "⊘ Keeping your board's data."), enter.out);
  assert.ok(keptAll(enter.files), JSON.stringify(enter.files));

  const none = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(none.exit, null, none.out);
  assert.doesNotMatch(none.out, /Are you sure\? Your/);
  assert.match(none.out, /⊘ Keeping your board's data: there is no terminal to ask on\./);
  assert.ok(keptAll(none.files), JSON.stringify(none.files));
});

test("--keep-data keeps it all without asking, and both flags together are refused", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const both = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data', '--delete-data'])"));
  assert.match(String(both.exit), /^\n⚠ Both --keep-data and --delete-data were given\.\n  Give one of them, not both\.$/);
  assert.ok(installed(both.files) && keptAll(both.files), "a refused run removed something");

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your|Keeping your board's data/, "the flag did not answer the question");
  assert.ok(keptAll(res.files), "--keep-data deleted data: " + JSON.stringify(res.files));
  assert.equal(res.files.venv, false, "the rest of uninstall did not run");
});

test("uninstall has no dry run: --dry-run is refused before anything is asked or removed", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);

  const res = await run(dir, stubs() + "\n" + answering("n\ny\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--dry-run'])"));
  assert.match(String(res.exit), /^\n⚠ Unknown option: --dry-run\.\n  uninstall takes --keep-data or --delete-data\./);
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your|uninstaller/, "a refused run asked or showed the banner");
  assert.ok(installed(res.files) && keptAll(res.files), JSON.stringify(res.files));
});

test("uninstall removes owned skill links but keeps another personal skill", async () => {
  const dir = await freshClone();
  const home = path.join(dir, 'home');
  await mkdir(home);
  const env = { SHELL: '/bin/zsh' };
  const setup = [
    'import shell_integration',
    'shell_integration.install()',
    stubs(),
    snapshot("cli.cmd_install(['install'])"),
  ].join('\n');
  const installed = await run(dir, setup, env);
  assert.equal(installed.exit, null, installed.out);
  const other = path.join(home, '.agents/skills/other');
  await mkdir(other);
  await writeFile(path.join(other, 'SKILL.md'), 'mine');
  await fabricateData(dir);
  const removed = await run(dir, stubs() + '\n' + snapshot("cli.cmd_uninstall(['uninstall'])"), env);
  assert.equal(removed.exit, null, removed.out);
  for (const host of ['.claude', '.agents'])
    await assert.rejects(lstat(path.join(home, host, 'skills/facilitator')), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(other, 'SKILL.md'), 'utf8'), 'mine');
  assert.equal(await readFile(path.join(dir, '..', '.agents/skills/facilitator/SKILL.md'), 'utf8').then(Boolean), true);
});

// an older install's Claude limits entry, which ran a script now gone: it named the
// script where it then was, at the checkout's top; the record, moved into data/
// with the rest, is still this checkout's own
for (const [where, script] of [["the checkout's top, before app/", dir => path.join(dir, "..", "claude-statusline.py")],
                               ["app/", dir => path.join(dir, "claude-statusline.py")]] as [string, (dir: string) => string][]) {
  test(`uninstall takes back a Claude limits entry, even with its script at ${where}`, async () => {
    const dir = await freshClone();
    const home = path.join(dir, "home");
    await mkdir(home);
    const env = { SHELL: "/bin/zsh" };
    const setup = ["import shell_integration", "shell_integration.install()",
      stubs(), snapshot("cli.cmd_install(['install'])")].join("\n");
    const first = await run(dir, setup, env);
    assert.equal(first.exit, null, first.out);
    const settings = path.join(home, ".claude", "settings.json");
    await assert.rejects(lstat(settings), { code: "ENOENT" }, "install adds no entry");

    const older = require("./fixtures/older-statusline-installs.json")["made from nothing"];
    const fill: (text: string) => string = text => text.split("@SCRIPT@").join(script(dir)).split("@SETTINGS@").join(settings);
    await writeFile(settings, fill(older.after));
    await writeFile(path.join(data(dir), ".facilitator-statusline.json"), fill(older.record));
    const removed = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"), env);
    assert.equal(removed.exit, null, removed.out);
    assert.match(removed.out, /✓ facilitator command and agent skill removed/);
    assert.doesNotMatch(removed.out, /settings\.json|Claude limits entry/);
    await assert.rejects(lstat(settings), { code: "ENOENT" });
  });
}

test("a second uninstall is harmless and prints no removal lines", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  const again = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(again.exit, null, again.out);
  assert.doesNotMatch(again.out, /not present|✓ /);
  assert.match(again.out, /✦ Uninstall finished\./);
});

test("uninstall refuses while the board answers on the port, and removes nothing", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));

  const res = await run(dir, stubs({ up: true }) + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(typeof res.exit, "string", "a running board did not stop the uninstall");
  assert.match(res.exit!, /^\n⚠ The board is up on port \d+\.\n  Stop that server first, then run uninstall again\.$/, res.exit!);
  assert.doesNotMatch(res.out, /Keep your board's data/, "a refused uninstall asked about the board's data");
  // nothing was removed
  assert.ok(installed(res.files), "files were removed while the board was up");
});

test("uninstall refuses while the port turns this folder's key away, and removes nothing", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));

  const res = await run(dir, stubs({ up: "refused" }) + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(typeof res.exit, "string", "a board that refused the key did not stop the uninstall");
  assert.match(res.exit!, /^\n⚠ Something is up on port \d+ and turned away this folder's key \(.*agent\.key\)\.\n  Stop that server first, then run uninstall again\.$/, res.exit!);
  assert.doesNotMatch(res.out, /Keep your board's data/, "a refused uninstall asked about the board's data");
  assert.ok(installed(res.files), "files were removed while a board was up");
});

test("uninstall prints the bridge-off command when a bridge is active", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const active = [
    "cli.find_tailscale = lambda: '/fake/ts'",
    "cli.tailscale_status = lambda ts: {}",
    "cli.tailnet_name = lambda status: 'host'",
    "cli.analyze_bridge = lambda ts, name, port: ({}, {'active': True, 'removable': True, 'on': True, 'enable_blocked': False, 'why': ''})",
  ].join("\n");
  const res = await run(dir, stubs() + "\n" + active + "\n" + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.match(res.out, /A phone bridge is active\. Turn it off with: facilitator bridge off/, res.out);
  // the bridge itself is only read, never changed: no tmux, serve or off call
  assert.equal(res.files.venv, false, "the uninstall did not proceed past the note");
});

test("uninstall refuses unknown options before it touches anything", async () => {
  const dir = await freshClone();
  const refused = await execFileAsync("python3", [path.join(dir, "facilitator"), "uninstall", "--bogus"], { cwd: dir })
    .then(() => null, error => error);
  assert.ok(refused, "uninstall accepted an unknown option");
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /⚠ Unknown option: --bogus\.\n  uninstall takes --keep-data or --delete-data\./, refused.stderr);
});

// uninstall with the Mac app installed: its record (data/desktop-app.json) is the
// install's own, so alone it is no board data to ask about, goes with the data step
// when the data is deleted, and is never reached through a data/ that is a link
const existsNow: (target: string) => boolean = target => require("node:fs").existsSync(target);

async function installApp(dir: string) {
  const bundle = path.join(dir, "Applications", "Facilitator.app");
  await mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  await mkdir(path.join(bundle, "Contents", "Resources"), { recursive: true });
  await writeFile(path.join(bundle, "Contents", "Resources", "facilitator-app.json"),
    JSON.stringify({ checkout: path.dirname(dir) }));
  await mkdir(data(dir), { recursive: true });
  await writeFile(path.join(data(dir), "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  return bundle;
}

// nothing runs from the stand-in bundle, and no pgrep is run for real
const APP_NOT_RUNNING = [
  "REAL_RUN_FOR_APP = cli.subprocess.run",
  "cli.subprocess.run = lambda argv, **kw: (types.SimpleNamespace(returncode=1, stdout='', stderr='')",
  "                                         if list(argv)[0] == '/usr/bin/pgrep' else REAL_RUN_FOR_APP(argv, **kw))",
].join("\n");

test("the app's record alone is no board data: nothing is asked, and the record and the app go", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const bundle = await installApp(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("n\ny\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall'])"));
  assert.equal(res.exit, null, res.out);
  assert.match(res.out, /No board data found\./);
  assert.doesNotMatch(res.out, /Keep your board's data|Are you sure\? Your/);
  assert.equal(existsNow(path.join(data(dir), "desktop-app.json")), false, "the record stayed");
  assert.equal(existsNow(bundle), false, "the app stayed");
});

// macOS keeps its own Login Items list: the line that says to clear it there is printed only right
// after the app was removed, never beside an app that is kept
const LOGIN_ITEMS = "If Facilitator is still listed in System Settings > General > Login Items, remove it there.";
const LOGIN_ITEMS_AFTER_REMOVAL = new RegExp(`✓ Removed the Facilitator app at [^\\n]*\\.\\n${LOGIN_ITEMS.replace(/[.>]/g, "\\$&")}\\n`);

test("--delete-data takes the app's record with the data step, and the app goes", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await installApp(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(path.join(data(dir), "desktop-app.json")), false);
  assert.doesNotMatch(res.out, /Removed the Facilitator app's record/, "the record was removed outside the data step");
  assert.match(res.out, /Removed the Facilitator app at /);
  assert.match(res.out, LOGIN_ITEMS_AFTER_REMOVAL, res.out);
  assert.equal(res.out.split(LOGIN_ITEMS).length - 1, 1, "the Login Items line was printed more than once");
  assert.equal(existsNow(bundle), false, "the app stayed");
});

test("--keep-data keeps the data and removes the app's record and the app", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await installApp(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptAll(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(path.join(data(dir), "desktop-app.json")), false);
  assert.match(res.out, /Removed the Facilitator app's record\./);
  assert.equal(existsNow(bundle), false);
});

test("--delete-data with a data/ that is a link leaves the link, the data and the app's record alone", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await installApp(dir);
  const outside = path.join(dir, "..", "..", "elsewhere-data-app");
  await rename(data(dir), outside);
  await symlink(outside, data(dir));

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptAll(res.files), "board data went through the link: " + JSON.stringify(res.files));
  assert.ok((await lstat(data(dir))).isSymbolicLink(), "the linked data/ was removed");
  assert.equal(existsNow(path.join(outside, "desktop-app.json")), true, "the record was removed through the link");
  assert.equal(existsNow(path.join(outside, "uploads-old", "keep.png")), true);
  assert.equal(existsNow(bundle), false, "the app itself still goes");
});

// what facilitator app install leaves behind: the build files in desktop/electron (the
// packages, the Electron download, what was built) go on every uninstall; the app's own
// folder in the home folder (its window cookie, page storage, settings, window and
// terminal state) goes only together with deleted board data
async function appLeftovers(dir: string) {
  const project = path.join(dir, "..", "desktop", "electron");
  const built = [path.join(project, "node_modules", "electron", "package.json"),
                 path.join(project, ".cache", "electron", "electron.zip"),
                 path.join(project, "out", "test", "Facilitator.app", "x")];
  for (const file of [...built, path.join(project, "package.json")]) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "x");
  }
  const profile = path.join(dir, "home", "Library", "Application Support", "Facilitator");
  await mkdir(profile, { recursive: true });
  await writeFile(path.join(profile, "app-settings.json"), "{}");
  return { project, built, profile, source: path.join(project, "package.json") };
}

test("uninstall removes the app's build files whatever it does with the data, and keeps the app's settings with kept data", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  await installApp(dir);
  const left = await appLeftovers(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptAll(res.files), JSON.stringify(res.files));
  for (const file of left.built) assert.equal(existsNow(file), false, `${file} stayed`);
  for (const name of ["node_modules", ".cache", "out"])
    assert.match(res.out, new RegExp(`Removed desktop/electron/${name.replace(".", "\\.")}\\.`), res.out);
  assert.equal(existsNow(left.source), true, "the app's source went");
  assert.equal(existsNow(path.join(left.profile, "app-settings.json")), true, "the app's settings went with kept data");
  assert.doesNotMatch(res.out, /Application Support/);
});

test("--delete-data takes the app's settings with the board's data", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await installApp(dir);
  const left = await appLeftovers(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(left.profile), false, "the app's settings stayed with deleted data");
  assert.match(res.out, /✓ Removed the Facilitator app's stored settings in .*Library\/Application Support\/Facilitator\./, res.out);
  for (const file of left.built) assert.equal(existsNow(file), false, `${file} stayed`);
  assert.equal(existsNow(bundle), false);
  // and with no app installed at all, deleted data still takes its settings
  const again = await freshClone();
  await run(again, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(again);
  const alone = await appLeftovers(again);
  const solo = await run(again, stubs() + "\n" + answering("y\n") + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(solo.exit, null, solo.out);
  assert.equal(existsNow(alone.profile), false, "the app's settings stayed with deleted data and no app");
});

test("--delete-data with a data/ that is a link deletes no data, so the app's settings stay and the build files still go", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  await installApp(dir);
  const left = await appLeftovers(dir);
  const outside = path.join(dir, "..", "..", "elsewhere-data-settings");
  await rename(data(dir), outside);
  await symlink(outside, data(dir));

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptAll(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(path.join(left.profile, "app-settings.json")), true, "the app's settings went with data that was not deleted");
  for (const file of left.built) assert.equal(existsNow(file), false, `${file} stayed`);
});

test("an app built for another checkout is left in place with its settings, even when the data goes", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await installApp(dir);
  await writeFile(path.join(bundle, "Contents", "Resources", "facilitator-app.json"), JSON.stringify({ checkout: path.join(dir, "..", "..", "another") }));
  const left = await appLeftovers(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.match(res.out, /Kept the Facilitator app at .*it was built for another checkout\./);
  assert.doesNotMatch(res.out, /Login Items/, "the app is still installed, so its Login Items entry still works");
  assert.equal(existsNow(bundle), true);
  assert.equal(existsNow(path.join(left.profile, "app-settings.json")), true, "the settings of an app that was left went");
  for (const file of left.built) assert.equal(existsNow(file), false, `${file} stayed`);
});

test("a uninstall with no app and nothing of it left says nothing about the app's files, and a linked build folder is unlinked, never followed", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const none = await run(dir, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data'])"));
  assert.equal(none.exit, null, none.out);
  assert.doesNotMatch(none.out, /desktop\/electron|Application Support/, none.out);

  const again = await freshClone();
  await run(again, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  const outside = path.join(again, "..", "..", "elsewhere-build");
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(outside, "keep.txt"), "mine");
  await mkdir(path.join(again, "..", "desktop", "electron"), { recursive: true });
  await symlink(outside, path.join(again, "..", "desktop", "electron", "out"));
  const linked = await run(again, stubs() + "\n" + snapshot("cli.cmd_uninstall(['uninstall', '--keep-data'])"));
  assert.equal(linked.exit, null, linked.out);
  assert.match(linked.out, /Removed desktop\/electron\/out\./);
  assert.equal(existsNow(path.join(again, "..", "desktop", "electron", "out")), false, "the link stayed");
  assert.equal(existsNow(path.join(outside, "keep.txt")), true, "the build folder's target was followed");
});

// the app's settings folder is shared by every checkout's app, so what decides whether it goes
// with deleted data is whether an app is still in ~/Applications at the end, not this checkout's
// record: an app of a checkout with no record here keeps it, and an app that uninstall itself
// removes does not
async function homeApp(dir: string, { record, checkout }: { record: boolean; checkout: string }) {
  const bundle = path.join(dir, "home", "Applications", "Facilitator.app");
  await mkdir(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  await mkdir(path.join(bundle, "Contents", "Resources"), { recursive: true });
  await writeFile(path.join(bundle, "Contents", "Resources", "facilitator-app.json"), JSON.stringify({ checkout }));
  if (record) {
    await mkdir(data(dir), { recursive: true });
    await writeFile(path.join(data(dir), "desktop-app.json"), JSON.stringify({ engine: "electron", bundle }));
  }
  return bundle;
}

test("--delete-data with no record here keeps the app's settings while an app is in Applications", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await homeApp(dir, { record: false, checkout: path.join(dir, "..", "..", "another") });
  const left = await appLeftovers(dir);
  assert.equal(existsNow(path.join(data(dir), "desktop-app.json")), false, "the test needs no record");

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(path.join(left.profile, "app-settings.json")), true, "another checkout's app lost its settings");
  assert.equal(existsNow(bundle), true, "an app with no record here was removed");
  assert.doesNotMatch(res.out, /Application Support/, res.out);
  for (const file of left.built) assert.equal(existsNow(file), false, `${file} stayed`);
});

test("--delete-data with no record here and no app in Applications takes the app's settings", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  // Applications is there and holds other apps, but not Facilitator
  await mkdir(path.join(dir, "home", "Applications", "Other.app", "Contents", "MacOS"), { recursive: true });
  const left = await appLeftovers(dir);
  assert.equal(existsNow(path.join(data(dir), "desktop-app.json")), false, "the test needs no record");

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(left.profile), false, "the app's settings stayed with no app left");
  assert.match(res.out, /✓ Removed the Facilitator app's stored settings in .*Library\/Application Support\/Facilitator\./, res.out);
  assert.equal(existsNow(path.join(dir, "home", "Applications", "Other.app")), true, "another app was touched");
});

test("--delete-data takes the app's settings when uninstall removes this checkout's app from Applications", async () => {
  const dir = await freshClone();
  await run(dir, stubs() + "\n" + snapshot("cli.cmd_install(['install'])"));
  await fabricateData(dir);
  const bundle = await homeApp(dir, { record: true, checkout: path.dirname(dir) });
  const left = await appLeftovers(dir);

  const res = await run(dir, stubs() + "\n" + APP_NOT_RUNNING + "\n" + answering("y\n") + "\n"
    + snapshot("cli.cmd_uninstall(['uninstall', '--delete-data'])"));
  assert.equal(res.exit, null, res.out);
  assert.ok(keptNone(res.files), JSON.stringify(res.files));
  assert.equal(existsNow(bundle), false, "this checkout's app stayed");
  assert.equal(existsNow(left.profile), false, "the app's settings stayed after its app was removed");
  assert.match(res.out, /Removed the Facilitator app at .*Applications\/Facilitator\.app\./, res.out);
  assert.match(res.out, /✓ Removed the Facilitator app's stored settings in .*Library\/Application Support\/Facilitator\./, res.out);
  // the Login Items line comes right after the app's removal, before the settings are dealt with
  assert.match(res.out, LOGIN_ITEMS_AFTER_REMOVAL, res.out);
});
