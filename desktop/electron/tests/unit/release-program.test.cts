// the board's program as the release build carries it (scripts/program.mjs): which
// tracked files count, that the real checkout's list holds the launchers executable
// and the help pages and nothing from the tests, the TypeScript sources or data/, that
// the skill's instruction to read docs/README.md resolves in a staged copy, and that
// staging a small repository copies exactly the tracked program files with their modes
// and a program.json that lists their SHA-256
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const childProcess: typeof import("node:child_process") = require("node:child_process");
const crypto: typeof import("node:crypto") = require("node:crypto");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const MODULE = pathToFileURL(path.resolve(__dirname, "..", "..", "scripts", "program.mjs")).href;

test("the filter keeps the launchers, app/, .agents/ and the help pages, and leaves out tests, TypeScript sources and the rest", async () => {
  const { isProgramFile } = await import(MODULE);
  for (const yes of ["facilitator", "facilitator-command", "install.sh", "uninstall.sh", "LICENSE.md",
                     "THIRD-PARTY-NOTICES.md", "app/server.py", "app/facilitator", "app/updates/0001-x.py",
                     "app/tests_helper.py", ".agents/skills/facilitator/SKILL.md",
                     ".agents/skills/facilitator/scripts/onboard", "docs/README.md", "docs/app.md"])
    assert.equal(isProgramFile(yes), true, yes);
  for (const no of ["app/tests/shell-install.test.cts", "app/ts/pages/board/5-board.ts", "data/state.json", "data/.venv/bin/python3",
                    "README.md", "CHANGELOG.md", "docs/images/person.svg", "desktop/electron/package.json", ".github/workflows/tests.yml",
                    "facilitator-internal/x.md", "facilitator-wiki/y.md", "tools/typescript/build.mts"])
    assert.equal(isProgramFile(no), false, no);
});

test("the real checkout's program holds the launchers executable and nothing it must not", async () => {
  const { programFiles } = await import(MODULE);
  const files = programFiles();
  const rels = files.map((file: { rel: string; executable: boolean }) => file.rel);
  assert.deepEqual(rels, [...rels].sort());
  const executable = new Map(files.map((file: { rel: string; executable: boolean }) => [file.rel, file.executable]));
  for (const launcher of ["facilitator", "facilitator-command", "install.sh", "uninstall.sh", "app/facilitator",
                          ".agents/skills/facilitator/scripts/onboard"])
    assert.equal(executable.get(launcher), true, `${launcher} is not executable`);
  assert.equal(executable.get("app/server.py"), false);
  for (const name of ["app/mac_tools.py", "app/requirements.txt", ".agents/skills/facilitator/SKILL.md", "LICENSE.md",
                      "docs/README.md", "docs/install.md"])
    assert.ok(executable.has(name), `${name} is missing`);
  assert.equal(rels.filter((rel: string) => /^(app\/tests|app\/ts|data|desktop|docs\/images)\//.test(rel)).length, 0);
});

test("the skill's instruction to read docs/README.md resolves in a staged program, and every page links only to pages that are there", async () => {
  const { stageProgram } = await import(MODULE);
  const root = path.resolve(__dirname, "..", "..", "..", "..");
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "program-docs-test-"));
  try {
    stageProgram(root, dest, "9.9.9");
    // the skill's folder is a link into the board folder; its real path, up three folders, is the board folder
    const skill = fs.realpathSync(path.join(dest, ".agents", "skills", "facilitator"));
    const board = path.resolve(skill, "..", "..", "..");
    assert.equal(fs.realpathSync(board), fs.realpathSync(dest));
    const said = fs.readFileSync(path.join(skill, "SKILL.md"), "utf8");
    assert.match(said, /read `docs\/README\.md` in the Facilitator folder/);
    assert.match(said, /go up three folders/);
    const index = fs.readFileSync(path.join(board, "docs", "README.md"), "utf8");
    const named = [...index.matchAll(/\]\(([^)#:]+\.md)\)/g)].map(match => match[1]);
    assert.ok(named.length >= 5, "docs/README.md names the pages");
    for (const page of fs.readdirSync(path.join(board, "docs")).filter(name => name.endsWith(".md"))) {
      const text = fs.readFileSync(path.join(board, "docs", page), "utf8");
      for (const match of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(match[1])) continue;
        assert.ok(fs.existsSync(path.join(board, "docs", match[1])), `docs/${page} links to ${match[1]}, which the program does not carry`);
      }
    }
    for (const name of named) assert.ok(fs.existsSync(path.join(board, "docs", name)), `${name} is missing`);
  } finally {
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test("staging copies the tracked program with its modes and lists each file's SHA-256", async () => {
  const { stageProgram } = await import(MODULE);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "program-test-"));
  const dest = path.join(os.tmpdir(), "program-test-out-" + process.pid);
  const write = (name: string, text: string, mode: number) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text, { mode });
    fs.chmodSync(path.join(root, name), mode);
  };
  try {
    write("facilitator", "#!/bin/sh\n", 0o755);
    write("install.sh", "#!/bin/sh\n", 0o755);
    write("README.md", "readme", 0o644);
    write("app/server.py", "server", 0o644);
    write("app/tests/a.test.cts", "test", 0o644);
    write("app/ts/b.ts", "ts", 0o644);
    write(".agents/skills/facilitator/scripts/onboard", "#!/bin/sh\n", 0o755);
    write("app/untracked.py", "never added", 0o644);
    childProcess.execFileSync("git", ["init", "-q"], { cwd: root });
    childProcess.execFileSync("git", ["add", "facilitator", "install.sh", "README.md", "app/server.py", "app/tests/a.test.cts",
                                      "app/ts/b.ts", ".agents/skills/facilitator/scripts/onboard"], { cwd: root });
    const done = stageProgram(root, dest, "9.9.9");
    assert.deepEqual(done, { files: 4, executable: 3 });
    const manifest = JSON.parse(fs.readFileSync(path.join(dest, "program.json"), "utf8"));
    assert.equal(manifest.layout, "app");
    assert.equal(manifest.version, "9.9.9");
    assert.deepEqual(Object.keys(manifest.files), [".agents/skills/facilitator/scripts/onboard", "app/server.py", "facilitator", "install.sh"]);
    for (const [rel, sha] of Object.entries(manifest.files))
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(dest, rel))).digest("hex"), sha, rel);
    const mode = (rel: string) => fs.statSync(path.join(dest, rel)).mode & 0o777;
    assert.equal(mode("facilitator"), 0o755);
    assert.equal(mode(".agents/skills/facilitator/scripts/onboard"), 0o755);
    assert.equal(mode("app/server.py"), 0o644);
    for (const never of ["README.md", "app/tests/a.test.cts", "app/ts/b.ts", "app/untracked.py"])
      assert.equal(fs.existsSync(path.join(dest, never)), false, never);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dest, { recursive: true, force: true });
  }
});

test("the manifest Facilitator Uno's copy lists is the program.json staging writes, and it copies nothing", async () => {
  const { boardVersion, manifestText, programManifest, stageProgram } = await import(MODULE);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "program manifest test "));
  const dest = path.join(os.tmpdir(), "program-manifest-test-out-" + process.pid);
  const write = (name: string, text: string, mode: number) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text, { mode });
    fs.chmodSync(path.join(root, name), mode);
  };
  try {
    write("facilitator", "#!/bin/sh\n", 0o755);
    write("app/index.html", '<span id="npversion">v1.2.3</span>', 0o644);
    write("app/server.py", "server", 0o644);
    write("app/tests/a.test.cts", "test", 0o644);
    write(".agents/skills/facilitator/SKILL.md", "skill", 0o644);
    write("app/untracked.py", "never added", 0o644);
    childProcess.execFileSync("git", ["init", "-q"], { cwd: root });
    childProcess.execFileSync("git", ["add", "facilitator", "app/index.html", "app/server.py", "app/tests/a.test.cts",
                                      ".agents/skills/facilitator/SKILL.md"], { cwd: root });
    const before = fs.readdirSync(root, { recursive: true }).map(String).sort();
    assert.equal(boardVersion(root), "1.2.3");
    const listed = programManifest(root, "1.2.3");
    assert.deepEqual(fs.readdirSync(root, { recursive: true }).map(String).sort(), before);
    assert.equal(fs.existsSync(dest), false);
    assert.deepEqual(Object.keys(listed.files), [".agents/skills/facilitator/SKILL.md", "app/index.html", "app/server.py", "facilitator"]);
    stageProgram(root, dest, "1.2.3");
    const written = fs.readFileSync(path.join(dest, "program.json"), "utf8");
    assert.equal(manifestText(listed), written);
    assert.deepEqual(listed, JSON.parse(written));
    // a tracked file missing from the checkout, or no label, stops it
    fs.rmSync(path.join(root, "app", "server.py"));
    assert.throws(() => programManifest(root, "1.2.3"), /git tracks app\/server\.py, which is not in the checkout/);
    fs.writeFileSync(path.join(root, "app", "index.html"), "no label");
    assert.throws(() => boardVersion(root), /carries no version label/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dest, { recursive: true, force: true });
  }
});
