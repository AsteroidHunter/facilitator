// On a Mac without Apple's developer tools, macOS keeps stand-ins for python3
// and git in /usr/bin that open a window asking to install the tools. Nothing
// the person runs may start them: the command's launcher, the skill's wrapper,
// uninstall.sh and facilitator update use the folder's own Python (or no git)
// instead. Each run is on a copy of the files in a temp folder, with a folder
// of stand-ins first on PATH that FACILITATOR_MAC_STUB_DIR names: xcode-select
// there fails, and its git and python3 only write a marker file and exit 1.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const exec = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const TOP = path.resolve(ROOT, "..");
const folders: string[] = [];
after(async () => { for (const dir of folders) await fs.rm(dir, { recursive: true, force: true }); });

type Ran = { code: number; stdout: string; stderr: string };
const ran = (file: string, args: string[], env: NodeJS.ProcessEnv, cwd?: string): Promise<Ran> =>
  exec(file, args, { env, cwd, timeout: 60000 }).then(
    done => ({ code: 0, stdout: done.stdout, stderr: done.stderr }),
    (error: { code: number; stdout: string; stderr: string }) => ({ code: error.code, stdout: error.stdout, stderr: error.stderr }));
const exists = (file: string) => fs.access(file).then(() => true, () => false);
const lines = async (file: string) => (await exists(file)) ? (await fs.readFile(file, "utf8")).split("\n").filter(Boolean) : [];

let realPython: string | undefined;
async function python() {
  realPython ||= process.env.FACILITATOR_TEST_PYTHON
    || (await exec("python3", ["-c", "import sys; print(sys.executable)"])).stdout.trim();
  return realPython;
}

// the folder is laid out as the repository is. It is called "my folder" when
// space is set, since the folder may have a space in its path.
async function fixture({ tools = false, space = true, venv = true }: { tools?: boolean; space?: boolean; venv?: boolean } = {}) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "facilitator-bare-tools-")));
  folders.push(dir);
  const home = path.join(dir, "home");
  const folder = path.join(dir, space ? "my folder" : "folder");
  const bin = path.join(dir, "bin");
  const real = await python();
  await fs.mkdir(home);
  await fs.mkdir(bin);
  await fs.mkdir(path.join(folder, "app"), { recursive: true });
  const marker = path.join(dir, "marker");
  const used = path.join(dir, "used");
  const script = async (file: string, text: string) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "#!/bin/sh\n" + text, { mode: 0o755 });
  };
  await script(path.join(bin, "xcode-select"), tools ? "exit 0\n" : "exit 1\n");
  // with the tools there, the stand-ins are working copies that say they ran
  await script(path.join(bin, "python3"), tools ? `echo "python3 on PATH" >> "${used}"\nexec "${real}" "$@"\n` : `echo "python3 $*" >> "${marker}"\nexit 1\n`);
  await script(path.join(bin, "git"), tools ? `echo "git $*" >> "${used}"\nexec /usr/bin/git "$@"\n` : `echo "git $*" >> "${marker}"\nexit 1\n`);
  if (venv) await script(path.join(folder, "data", ".venv", "bin", "python3"), `echo "folder python" >> "${used}"\nexec "${real}" "$@"\n`);
  for (const file of ["facilitator-command", "facilitator", "uninstall.sh"]) await fs.copyFile(path.join(TOP, file), path.join(folder, file));
  for (const file of ["facilitator", "data_folder.py", "mac_tools.py", "shell_integration.py", "claude-statusline.py"])
    await fs.copyFile(path.join(ROOT, file), path.join(folder, "app", file));
  await fs.cp(path.join(TOP, ".agents"), path.join(folder, ".agents"), { recursive: true });
  const env: NodeJS.ProcessEnv = { HOME: home, SHELL: "/bin/zsh", PATH: `${bin}:/usr/bin:/bin`,
    FACILITATOR_MAC_STUB_DIR: bin, FACILITATOR_LOG_DIR: path.join(dir, "logs") };
  return { dir, home, folder, bin, env, marker, used, real, script };
}

test("the command's launcher, run through its link from a folder with a space, starts the folder's own Python and passes every word on", async () => {
  const f = await fixture();
  // the stand-in for the program: it says what it was started with
  await fs.writeFile(path.join(f.folder, "app", "facilitator"),
    "import json, sys\nprint(json.dumps(sys.argv[1:]))\n");
  const link = path.join(f.home, ".local", "share", "facilitator", "bin", "facilitator");
  await fs.mkdir(path.dirname(link), { recursive: true });
  await fs.symlink(path.join(f.folder, "facilitator-command"), link);
  const out = await ran(link, ["status", "two words", "--x=1"], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(JSON.parse(out.stdout), ["status", "two words", "--x=1"]);
  assert.deepEqual(await lines(f.used), ["folder python"]);
  assert.equal(await exists(f.marker), false, "the stand-ins were not started");
  // a second link to the link, and a relative one, find the same folder
  const second = path.join(f.dir, "second");
  await fs.symlink(link, second);
  const relative = path.join(f.dir, "elsewhere", "fac");
  await fs.mkdir(path.dirname(relative));
  await fs.symlink(path.join("..", "my folder", "facilitator-command"), relative);
  for (const way of [second, relative]) assert.deepEqual(JSON.parse((await ran(way, ["x"], f.env, f.dir)).stdout), ["x"], way);
  assert.equal(await exists(f.marker), false);
});

test("the launcher runs the real command, which answers help on the folder's own Python", async () => {
  const f = await fixture();
  const out = await ran(path.join(f.folder, "facilitator-command"), ["uninstall", "--help"], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /^usage: facilitator uninstall /);
  assert.deepEqual(await lines(f.used), ["folder python"]);
  assert.equal(await exists(f.marker), false);
});

test("with the developer tools there, the launcher starts python3 from PATH as it always did", async () => {
  const f = await fixture({ tools: true });
  const out = await ran(path.join(f.folder, "facilitator-command"), ["uninstall", "--help"], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(await lines(f.used), ["python3 on PATH"]);
});

test("a python3 outside the stand-ins' folder is used even without the tools", async () => {
  const f = await fixture();
  const other = path.join(f.dir, "other");
  await f.script(path.join(other, "python3"), `echo "other python3" >> "${f.used}"\nexec "${f.real}" "$@"\n`);
  const out = await ran(path.join(f.folder, "facilitator-command"), ["uninstall", "--help"], { ...f.env, PATH: `${other}:${f.env.PATH}` }, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(await lines(f.used), ["other python3"]);
});

test("without the tools and without a folder Python the launcher says so and starts nothing", async () => {
  const f = await fixture({ venv: false });
  const out = await ran(path.join(f.folder, "facilitator-command"), ["status"], f.env, f.dir);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /^facilitator: no Python was found to run it on\. Run \.\/install\.sh in .*my folder, then try again\.\n$/);
  assert.equal(await exists(f.marker), false);
});

test("the skill's wrapper, run through the linked skill folder, starts the helper on the folder's own Python", async () => {
  const f = await fixture();
  const link = path.join(f.home, ".agents", "skills", "facilitator");
  await fs.mkdir(path.dirname(link), { recursive: true });
  await fs.symlink(path.join(f.folder, ".agents", "skills", "facilitator"), link);
  assert.equal((await fs.stat(path.join(link, "scripts", "onboard"))).mode & 0o111, 0o111, "the wrapper can be run");
  const out = await ran(path.join(link, "scripts", "onboard"), ["wait", "--help"], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /^usage: /);
  assert.deepEqual(await lines(f.used), ["folder python"]);
  assert.equal(await exists(f.marker), false);
  // with no Python of the folder's and none to use, it says so
  await fs.rm(path.join(f.folder, "data"), { recursive: true });
  const none = await ran(path.join(link, "scripts", "onboard"), ["wait", "--help"], f.env, f.dir);
  assert.equal(none.code, 1);
  assert.match(none.stderr, /^onboard: no Python was found to run it on\./);
  assert.equal(await exists(f.marker), false);
});

test("on a server, where the skill's folder has no data/.venv, the wrapper uses plain python3", async () => {
  const f = await fixture({ venv: false });
  const server = path.join(f.dir, "server-bin");
  await f.script(path.join(server, "python3"), `echo "server python3" >> "${f.used}"\nexec "${f.real}" "$@"\n`);
  const out = await ran(path.join(f.folder, ".agents", "skills", "facilitator", "scripts", "onboard"), ["wait", "--help"],
    { ...f.env, PATH: `${server}:${f.env.PATH}` }, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(await lines(f.used), ["server python3"]);
});

test("the helper asks git only when it can be run: the stand-in git is never started", async () => {
  const f = await fixture();
  // common_git_dir is what runs git in the helper
  const code = "import importlib.util, sys\nspec = importlib.util.spec_from_file_location('onboard', sys.argv[1])\n"
    + "m = importlib.util.module_from_spec(spec)\nspec.loader.exec_module(m)\nprint(m.common_git_dir(sys.argv[2]), m.real_git())\n";
  const helper = path.join(f.folder, ".agents", "skills", "facilitator", "scripts", "onboard.py");
  const out = await ran(f.real, ["-c", code, helper, f.dir], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.equal(out.stdout.trim(), "None None");
  assert.equal(await exists(f.marker), false);
  const there = await fixture({ tools: true });
  const git = await ran(there.real, ["-c", code, path.join(there.folder, ".agents", "skills", "facilitator", "scripts", "onboard.py"), there.dir], there.env, there.dir);
  assert.equal(git.code, 0, git.stderr);
  assert.match(git.stdout.trim(), /^None .*\/bin\/git$/);
  assert.deepEqual(await lines(there.used), [`git -C ${there.dir} rev-parse --path-format=absolute --git-common-dir`]);
});

test("uninstall.sh starts the folder's own Python, and says so when there is none", async () => {
  const f = await fixture();
  const out = await ran("/bin/bash", [path.join(f.folder, "uninstall.sh"), "--help"], f.env, f.dir);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /^usage: facilitator uninstall /);
  assert.deepEqual(await lines(f.used), ["folder python"]);
  assert.equal(await exists(f.marker), false);
  const bare = await fixture({ venv: false });
  const none = await ran("/bin/bash", [path.join(bare.folder, "uninstall.sh"), "--help"], bare.env, bare.dir);
  assert.equal(none.code, 1);
  assert.match(none.stderr, /^uninstall: no Python was found to run it on\./);
  assert.equal(await exists(bare.marker), false);
  const tools = await fixture({ tools: true });
  assert.equal((await ran("/bin/bash", [path.join(tools.folder, "uninstall.sh"), "--help"], tools.env, tools.dir)).code, 0);
  assert.deepEqual(await lines(tools.used), ["python3 on PATH"]);
});

test("facilitator update without git that can be run says git was not found, and starts nothing", async () => {
  const f = await fixture();
  const out = await ran(f.real, [path.join(f.folder, "app", "facilitator"), "update"], f.env, f.folder);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /⚠ git was not found\.\n  Install git, then run facilitator update again\./);
  assert.equal(await exists(f.marker), false);
  // with the tools there it goes on to look at the folder with git
  const there = await fixture({ tools: true });
  const on = await ran(there.real, [path.join(there.folder, "app", "facilitator"), "update"], there.env, there.folder);
  assert.doesNotMatch(on.stderr, /git was not found/);
  assert.match(on.stderr + on.stdout, /not a git checkout/i);
  assert.ok((await lines(there.used)).some(line => line.startsWith("git ")), "git was asked");
});
