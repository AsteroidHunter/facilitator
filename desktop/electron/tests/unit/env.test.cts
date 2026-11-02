// the environment every build script gives its processes and the options the packager
// downloads electron with (scripts/env.mjs): a mirror and the switch to remote
// checksums are dropped, and the packager gets electron's locked sums for its version
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { pathToFileURL }: typeof import("node:url") = require("node:url");
const { test }: typeof import("node:test") = require("node:test");

const MODULE = pathToFileURL(path.resolve(__dirname, "..", "..", "scripts", "env.mjs")).href;
const BUILD = path.resolve(__dirname, "..", "..", "scripts", "build.mjs");

test("the children's environment drops the mirror and the remote checksums switch, and keeps the rest", async () => {
  const { childEnv, CACHE } = await import(MODULE);
  const saved = { ...process.env };
  try {
    process.env.ELECTRON_MIRROR = "https://mirror.invalid/";
    process.env.electron_use_remote_checksums = "1";
    process.env.npm_config_electron_use_remote_checksums = "1";
    process.env.KEPT_FOR_THE_TEST = "kept";
    const env = childEnv();
    for (const name of ["ELECTRON_MIRROR", "electron_use_remote_checksums", "npm_config_electron_use_remote_checksums"])
      assert.equal(name in env, false, `${name} reached a child`);
    assert.equal(env.KEPT_FOR_THE_TEST, "kept");
    assert.equal(env.electron_config_cache, CACHE);
    assert.equal(childEnv({ ELECTRON_MIRROR: "asked for" }).ELECTRON_MIRROR, "asked for", "an explicit extra is the caller's");
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  }
});

test("the packager downloads electron against electron's locked checksums", async () => {
  const { electronDownload, ELECTRON_VERSION, CACHE, PROJECT } = await import(MODULE);
  const options = electronDownload();
  assert.equal(options.cacheRoot, CACHE);
  const locked = JSON.parse(fs.readFileSync(path.join(PROJECT, "node_modules", "electron", "checksums.json"), "utf8"));
  assert.deepEqual(options.checksums, locked);
  assert.match(options.checksums[`electron-v${ELECTRON_VERSION}-darwin-arm64.zip`], /^[0-9a-f]{64}$/);
  assert.equal("unsafelyDisableChecksums" in options, false);
  // and the build hands exactly these to the packager
  assert.match(fs.readFileSync(BUILD, "utf8"), /download: electronDownload\(\),/);
});
