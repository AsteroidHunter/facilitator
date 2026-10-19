// the build's walk for board data inside a bundle (scripts/board-data.mjs), over a
// temporary folder: the board's files anywhere, the servers' two files only in a
// folder named remote
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { test } = require("node:test");

const MODULE = pathToFileURL(path.resolve(__dirname, "..", "..", "scripts", "board-data.mjs")).href;

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "board-data-test-"));
  for (const name of files) {
    fs.mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), "x");
  }
  return root;
}

test("the walk finds the search index, the app's record and the servers' files, and nothing else", async () => {
  const { boardDataIn } = await import(MODULE);
  const root = tree([
    "Contents/Resources/app.asar", "Contents/Resources/search-index.sqlite", "Contents/Frameworks/x/search-index.sqlite-wal",
    "Contents/Resources/remote/keys.json", "Contents/Resources/remote/notes.txt", "Contents/Resources/desktop-app.json",
    "Contents/Resources/other/servers.json", "Contents/Resources/keys.json", "Contents/Resources/usage-counts.json",
    "Contents/Resources/state.json",
  ]);
  try {
    assert.deepEqual(boardDataIn(root).sort(), [
      "Contents/Frameworks/x/search-index.sqlite-wal", "Contents/Resources/desktop-app.json",
      "Contents/Resources/remote/keys.json", "Contents/Resources/search-index.sqlite", "Contents/Resources/state.json",
      "Contents/Resources/usage-counts.json"].sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a folder named remote holding something else passes", async () => {
  const { boardDataIn } = await import(MODULE);
  const root = tree(["Contents/Resources/remote/readme.txt", "Contents/Resources/remote/sub/servers.txt"]);
  try {
    assert.deepEqual(boardDataIn(root), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
