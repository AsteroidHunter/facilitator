// The Claude Code status line entry an older install added, wrapped around a
// status line that was already there: install adds none now, and the code
// uninstall takes it out with (shell_integration.statusline_uninstall) gives
// the settings file back, as does the update step that retires it
// (app/updates/0001-retire-the-claude-status-line.py). The layouts come from
// tests/fixtures/older-statusline-installs.json: for each, the settings file
// before, the file after that install, and the record it saved. The script that
// entry ran is gone; the record still names its path. Every run is on a copy of
// the checkout files in a temp folder, with HOME (or CLAUDE_CONFIG_DIR) inside
// it, so no real settings file is read or written.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, test }: typeof import("node:test") = require("node:test");
const { execFile }: typeof import("node:child_process") = require("node:child_process");
const fs: typeof import("node:fs/promises") = require("node:fs/promises");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { promisify }: typeof import("node:util") = require("node:util");

const exec = promisify(execFile);
const ROOT = path.resolve(__dirname, "..");
const STEP = "0001-retire-the-claude-status-line.py";
const OLDER: Record<string, StatuslineOlderInstall> = require("./fixtures/older-statusline-installs.json");
const folders: string[] = [];
after(async () => { for (const dir of folders) await fs.rm(dir, { recursive: true, force: true }); });

// a copy of the checkout as the repository lays it out: the program in
// repo/app, .agents/ at repo's top, and the records in repo/data
async function fixture() {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "facilitator-statusline-install-")));
  folders.push(dir);
  const home = path.join(dir, "home");
  const repo = path.join(dir, "repo");
  const app = path.join(repo, "app");
  await fs.mkdir(home);
  await fs.mkdir(app, { recursive: true });
  await fs.mkdir(path.join(repo, "data"));
  for (const file of ["facilitator", "shell_integration.py"])
    await fs.copyFile(path.join(ROOT, file), path.join(app, file));
  await fs.mkdir(path.join(app, "updates"));
  await fs.copyFile(path.join(ROOT, "updates", STEP), path.join(app, "updates", STEP));
  await fs.cp(path.join(ROOT, "..", ".agents"), path.join(repo, ".agents"), { recursive: true });
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin" };
  for (const name of ["ZDOTDIR", "BASH_ENV", "ENV", "CLAUDE_CONFIG_DIR"]) delete env[name];
  await fs.mkdir(path.join(home, ".claude"));
  // the board's own Python, which the older status line command ran: a launcher
  // for the Python these tests run on
  const venv = path.join(repo, "data", ".venv", "bin", "python3");
  await fs.mkdir(path.dirname(venv), { recursive: true });
  const real = (await exec("python3", ["-c", "import sys; print(sys.executable)"])).stdout.trim();
  await fs.writeFile(venv, `#!/bin/sh\nexec "${real}" "$@"\n`, { mode: 0o755 });
  return { dir, home, repo, app, env, settings: path.join(home, ".claude", "settings.json"), venv,
    script: path.join(app, "claude-statusline.py"), record: path.join(repo, "data", ".facilitator-statusline.json") };
}

const run = (f: Awaited<ReturnType<typeof fixture>>, ...words: string[]) => exec("python3", [path.join(f.app, "shell_integration.py"), ...words], { env: f.env });
const call = (f: Awaited<ReturnType<typeof fixture>>, code: string, env = f.env) => exec("python3", ["-c", `import shell_integration as s\n${code}`], { env, cwd: f.app });
const take = (f: Awaited<ReturnType<typeof fixture>>, env?: NodeJS.ProcessEnv) => call(f, "s.statusline_uninstall()", env);
// the update step, as facilitator update runs it: from the checkout's top, with no input
const step = (f: Awaited<ReturnType<typeof fixture>>) => exec("python3", [path.join(f.app, "updates", STEP)], { env: f.env, cwd: f.repo });
const exists: (file: string) => Promise<boolean> = file => fs.access(file).then(() => true, () => false);
const read: (file: string) => Promise<string> = file => fs.readFile(file, "utf8");

const fill = (f: Awaited<ReturnType<typeof fixture>>, text: string, settings = f.settings) => text.split("@SCRIPT@").join(f.script).split("@SETTINGS@").join(settings);

// the files an older install left: the settings file as it is after, and the record
async function older(f: Awaited<ReturnType<typeof fixture>>, name: string, settings = f.settings) {
  const found = OLDER[name];
  assert.ok(found, name);
  await fs.mkdir(path.dirname(settings), { recursive: true });
  await fs.writeFile(settings, fill(f, found.after, settings));
  await fs.writeFile(f.record, fill(f, found.record, settings));
  return found;
}

test("the fixture file holds the layouts the installer is shown", () => {
  const names = Object.keys(OLDER);
  assert.ok(names.length >= 12, names.join(", "));
  for (const name of ["two spaces", "tabs", "compact", "carriage returns", "empty object", "wrapped", "made from nothing"])
    assert.ok(names.includes(name), name);
  for (const [name, found] of Object.entries(OLDER)) {
    assert.ok(found.after.includes("@SCRIPT@"), `${name}: the entry points at the script`);
    assert.equal(JSON.parse(found.record.split("@SCRIPT@").join("/s").split("@SETTINGS@").join("/t")).version, 1, name);
  }
});

test("uninstall gives every older layout back byte for byte and drops the record", async () => {
  for (const [name, found] of Object.entries(OLDER)) {
    const f = await fixture();
    await older(f, name);
    const out = (await take(f)).stdout;
    const record = JSON.parse(fill(f, found.record));
    if (record.original !== null) assert.match(out, /Restored your status line in /, name);
    else if (record.created) assert.match(out, /Removed .*, which setup made\./, name);
    else assert.match(out, /Removed the Claude limits status line from /, name);
    if (found.before === null) assert.equal(await exists(f.settings), false, `${name}: the file older setup made is gone`);
    else assert.equal(await read(f.settings), found.before, `${name}: back to what it was`);
    assert.equal(await exists(f.record), false, name);
  }
});

test("a settings file with carriage return line breaks gets them back", async () => {
  const f = await fixture();
  await older(f, "carriage returns");
  const text = await read(f.settings);
  assert.ok(text.includes("\r\n"));
  assert.doesNotMatch(text.replace(/\r\n/g, ""), /\n/, "every line break is a carriage return pair");
  await take(f);
  assert.equal(await read(f.settings), OLDER["carriage returns"].before);
});

test("the update step gives every older layout back as uninstall does, saying nothing, and again changes nothing", async () => {
  for (const [name, found] of Object.entries(OLDER)) {
    const f = await fixture();
    await older(f, name);
    const out = await step(f);
    assert.equal(out.stdout + out.stderr, "", `${name}: the update step says nothing`);
    if (found.before === null) assert.equal(await exists(f.settings), false, `${name}: the file older setup made is gone`);
    else assert.equal(await read(f.settings), found.before, `${name}: back to what it was`);
    assert.equal(await exists(f.record), false, name);
    const settled = found.before === null ? null : await read(f.settings);
    assert.equal((await step(f)).stdout, "", `${name}: a second run says nothing`);
    if (settled !== null) assert.equal(await read(f.settings), settled, `${name}: a second run changes nothing`);
  }
});

test("the update step leaves an entry changed since that install, says nothing, and the update goes on", async () => {
  const f = await fixture();
  await older(f, "made from nothing");
  const edited = JSON.stringify({ statusLine: { type: "command", command: "my-own-line --short" } }, null, 2) + "\n";
  await fs.writeFile(f.settings, edited);
  const out = await step(f);
  assert.equal(out.stdout + out.stderr, "");
  assert.equal(await read(f.settings), edited);
  // nor one it could not read
  const h = await fixture();
  await older(h, "two spaces");
  await fs.writeFile(h.settings, "{ not json");
  const unread = await step(h);
  assert.equal(unread.stdout + unread.stderr, "");
  assert.equal(await read(h.settings), "{ not json");
  // with nothing an older install left, it reads no settings file and says nothing
  const g = await fixture();
  await fs.writeFile(g.settings, "{ not json and not ours");
  assert.equal((await step(g)).stdout, "");
  assert.equal(await read(g.settings), "{ not json and not ours");
});

test("install adds no status line entry and no record, whatever the settings file holds", async () => {
  const f = await fixture();
  await fs.rm(path.join(f.home, ".claude"), { recursive: true });
  assert.doesNotMatch((await run(f, "install")).stdout, /Claude limits|status line/i);
  assert.equal(await exists(f.settings), false, "install made Claude Code's settings file");
  assert.equal(await exists(f.record), false);
  for (const name of ["two spaces", "wrapped", "compact"]) {
    const g = await fixture();
    const before = OLDER[name].before!;
    await fs.writeFile(g.settings, before);
    assert.doesNotMatch((await run(g, "install")).stdout, /Claude limits|status line/i, name);
    assert.equal(await read(g.settings), before, `${name}: install changed the settings file`);
    assert.equal(await exists(g.record), false, name);
  }
});

test("a settings file that had other keys stays, without the entry", async () => {
  const f = await fixture();
  await older(f, "model only");
  await run(f, "uninstall");
  assert.equal(await read(f.settings), '{\n  "model": "opus"\n}\n');
});

test("an entry changed by hand since install is left alone, and uninstall says so", async () => {
  const f = await fixture();
  await older(f, "made from nothing");
  const edited = JSON.stringify({ statusLine: { type: "command", command: "my-own-line --short" } }, null, 2) + "\n";
  await fs.writeFile(f.settings, edited);
  const out = await take(f);
  assert.match(out.stdout, /Kept the status line in .*, which has changed since install\./);
  assert.equal(await read(f.settings), edited);
  assert.equal(await exists(f.record), false, "nothing is owned any more");
  const g = await fixture();
  await older(g, "wrapped compact");
  const wrapped = JSON.parse(await read(g.settings));
  wrapped.statusLine.padding = 1;
  const touched = JSON.stringify(wrapped);
  await fs.writeFile(g.settings, touched);
  assert.match((await take(g)).stdout, /which has changed since install/);
  assert.equal(await read(g.settings), touched);
});

test("an entry that is gone by hand, or a settings file that is gone, takes the record away quietly", async () => {
  const f = await fixture();
  await older(f, "compact");
  await fs.writeFile(f.settings, '{"model":"opus"}');
  assert.equal((await take(f)).stdout, "");
  assert.equal(await read(f.settings), '{"model":"opus"}');
  assert.equal(await exists(f.record), false);
  const g = await fixture();
  await older(g, "compact");
  await fs.rm(g.settings);
  assert.equal((await take(g)).stdout, "");
  assert.equal(await exists(g.record), false);
});

test("a settings file that is not JSON is kept as it is, and the record stays", async () => {
  const f = await fixture();
  await older(f, "two spaces");
  await fs.writeFile(f.settings, "{ not json");
  assert.match((await take(f)).stdout, /Kept the status line in .*: it could not be read as JSON\./);
  assert.equal(await read(f.settings), "{ not json");
  assert.equal(await exists(f.record), true);
});

test("a record this checkout did not write is kept and never acted on", async () => {
  const bad: [string, (f: Awaited<ReturnType<typeof fixture>>) => string][] = [
    ["not JSON", () => "{ not json"],
    ["another script", f => fill(f, OLDER["two spaces"].record).replace(f.script, "/elsewhere/claude-statusline.py")],
    ["another version", f => fill(f, OLDER["two spaces"].record).replace('"version": 1', '"version": 2')],
    ["a relative settings path", f => fill(f, OLDER["two spaces"].record).replace(f.settings, "settings.json")],
  ];
  for (const [name, make] of bad) {
    const f = await fixture();
    await fs.writeFile(f.settings, fill(f, OLDER["two spaces"].after));
    await fs.writeFile(f.record, make(f));
    const out = await take(f);
    assert.match(out.stdout, /Kept .*: it is not a record this installer wrote\./, name);
    assert.equal(await read(f.settings), fill(f, OLDER["two spaces"].after), `${name}: the settings file is untouched`);
    assert.equal(await exists(f.record), true, name);
  }
});

test("with no record there is nothing to take back and the settings file is not read", async () => {
  const f = await fixture();
  await fs.writeFile(f.settings, "{ not json and not ours");
  assert.equal((await take(f)).stdout, "");
  assert.equal(await read(f.settings), "{ not json and not ours");
});

test("uninstall goes by the settings path in the record, whatever CLAUDE_CONFIG_DIR says now", async () => {
  const f = await fixture();
  const config = path.join(f.dir, "claude-config");
  const settings = path.join(config, "settings.json");
  await older(f, "two spaces", settings);
  await take(f);
  assert.equal(await read(settings), OLDER["two spaces"].before);
  assert.equal(await exists(f.settings), false, "the default place is not touched");
  assert.equal(await exists(f.record), false);
  const g = await fixture();
  await older(g, "compact");
  await take(g, { ...g.env, CLAUDE_CONFIG_DIR: path.join(g.dir, "elsewhere") });
  assert.equal(await read(g.settings), OLDER.compact.before);
});

test("a link for the settings file is followed and stays a link", async () => {
  const f = await fixture();
  const target = path.join(f.dir, "dotfiles-settings.json");
  await fs.writeFile(target, fill(f, OLDER["two spaces"].after));
  await fs.symlink(target, f.settings);
  await fs.writeFile(f.record, fill(f, OLDER["two spaces"].record));
  await take(f);
  assert.equal((await fs.lstat(f.settings)).isSymbolicLink(), true, "the link stays a link");
  assert.equal(await read(target), OLDER["two spaces"].before);
});

test("there is no statusline operation and install.sh asks no Claude limits question", async () => {
  const f = await fixture();
  await assert.rejects(run(f, "statusline"), (error: { stderr: string }) => /usage: shell_integration\.py preflight\|install \[--quiet\]\|uninstall/.test(error.stderr));
  await assert.rejects(run(f, "uninstall", "--quiet"), (error: { stderr: string }) => /usage: shell_integration\.py/.test(error.stderr));
  assert.doesNotMatch(await read(path.join(ROOT, "..", "install.sh")), /Claude limits|statusline/i);
});
