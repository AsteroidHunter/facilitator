// the speech keys' store (ts/speech-keys.ts), with a fake safeStorage: nothing here touches the Mac's own store
// of keys or shows its password question
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const os: typeof import("node:os") = require("node:os");
const path: typeof import("node:path") = require("node:path");
const { SpeechKeys }: import("../../ts/speech-keys").Api = require("../../src/speech-keys");

const CARTESIA = "fake-cartesia-key-for-the-store-tests";
const ASSEMBLY = "fake-assemblyai-key-for-the-store-tests";

// a safeStorage that scrambles reversibly: the ciphertext is not the key, and only this fake opens it. a locked
// one fails to open, as a Mac whose person answered Deny does
function fakeCrypto(how: { available?: boolean; locked?: boolean; rotate?: boolean; fail?: boolean } = {}) {
  const state = { available: true, locked: false, rotate: false, fail: false, ...how };
  const crypto: SpeechCrypto = {
    isAsyncEncryptionAvailable: async () => state.available,
    encryptStringAsync: async plain => {
      if (state.fail) throw new Error("no");
      return Buffer.from("sealed:" + Buffer.from(plain).reverse().toString("latin1"), "latin1");
    },
    decryptStringAsync: async cipher => {
      if (state.locked) throw new Error("denied");
      const text = cipher.toString("latin1");
      if (!text.startsWith("sealed:")) throw new Error("not ours");
      const shouldReEncrypt = state.rotate && !text.endsWith("!");
      return { shouldReEncrypt, result: Buffer.from(text.slice(7).replace(/!$/, ""), "latin1").reverse().toString() };
    },
  };
  return { crypto, state };
}

function store(file: string, how?: Parameters<typeof fakeCrypto>[0]) {
  const lines: LogLine[] = [];
  const fake = fakeCrypto(how);
  const keys = new SpeechKeys({ file, crypto: fake.crypto, log: line => lines.push(line) });
  return { keys, lines, fake };
}

function folder() {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "speech-keys-test-"));
  return { dir, file: path.join(dir, "board-parent", "speech-keys.json"), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("a key kept is in the file only as ciphertext beside its provider's name, readable by this account alone", async () => {
  const f = folder();
  try {
    const s = store(f.file);
    await s.keys.unlock();
    assert.equal(s.keys.ready, true);
    assert.deepEqual(s.keys.held(), {});
    assert.equal(await s.keys.keep("cartesia", CARTESIA), true);
    assert.equal(await s.keys.keep("assemblyai", ASSEMBLY), true);
    const text = fs.readFileSync(f.file, "utf8");
    assert.ok(!text.includes(CARTESIA) && !text.includes(ASSEMBLY), "no key in the file");
    const saved = JSON.parse(text);
    assert.deepEqual(Object.keys(saved.keys).sort(), ["assemblyai", "cartesia"]);
    assert.equal(saved.keys.cartesia.refused, false);
    assert.equal(typeof saved.keys.cartesia.cipher, "string");
    assert.equal(fs.statSync(f.file).mode & 0o777, 0o600);
    assert.deepEqual(s.keys.held(), { cartesia: "ok", assemblyai: "ok" });
    assert.equal(s.keys.key("cartesia"), CARTESIA);
    assert.equal(await s.keys.readBack("cartesia"), CARTESIA);
    assert.equal(await s.keys.readBack("nobody"), null);
    assert.ok(!JSON.stringify(s.lines).includes(CARTESIA));
  } finally { f.done(); }
});

test("the keys are opened once, at launch, by a new run of the app, and a key added over another replaces it", async () => {
  const f = folder();
  try {
    const first = store(f.file);
    await first.keys.unlock();
    await first.keys.keep("cartesia", CARTESIA);
    await first.keys.keep("cartesia", CARTESIA + "-2");
    assert.equal(first.keys.key("cartesia"), CARTESIA + "-2");
    await first.keys.mark("cartesia", true);
    const second = store(f.file);
    assert.equal(second.keys.ready, false, "nothing is held before the launch's unlock");
    await second.keys.unlock();
    assert.equal(second.keys.key("cartesia"), CARTESIA + "-2");
    assert.deepEqual(second.keys.held(), { cartesia: "refused" });
    await second.keys.keep("cartesia", CARTESIA);               // a key kept again is no longer refused
    assert.deepEqual(second.keys.held(), { cartesia: "ok" });
  } finally { f.done(); }
});

test("a key is refused or not by the mark, the mark is written, and a provider with no key held is marked nothing", async () => {
  const f = folder();
  try {
    const s = store(f.file);
    await s.keys.unlock();
    assert.equal(await s.keys.mark("cartesia", true), false);
    await s.keys.keep("cartesia", CARTESIA);
    assert.equal(await s.keys.mark("cartesia", true), true);
    assert.equal(JSON.parse(fs.readFileSync(f.file, "utf8")).keys.cartesia.refused, true);
    assert.equal(await s.keys.mark("cartesia", true), true);
    assert.equal(await s.keys.mark("cartesia", false), true);
    assert.deepEqual(s.keys.held(), { cartesia: "ok" });
  } finally { f.done(); }
});

test("forgetting deletes the key from the file and from memory, and nothing held for the provider is fine", async () => {
  const f = folder();
  try {
    const s = store(f.file);
    await s.keys.unlock();
    await s.keys.keep("cartesia", CARTESIA);
    await s.keys.keep("assemblyai", ASSEMBLY);
    assert.equal(await s.keys.forget("cartesia"), true);
    assert.equal(s.keys.key("cartesia"), null);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(f.file, "utf8")).keys), ["assemblyai"]);
    assert.equal(await s.keys.forget("cartesia"), true);
    assert.deepEqual(s.keys.held(), { assemblyai: "ok" });
  } finally { f.done(); }
});

test("a key that cannot be opened is held by no one and its ciphertext is left as it was until the key is added again", async () => {
  const f = folder();
  try {
    const first = store(f.file);
    await first.keys.unlock();
    await first.keys.keep("cartesia", CARTESIA);
    await first.keys.keep("assemblyai", ASSEMBLY);
    const before = JSON.parse(fs.readFileSync(f.file, "utf8")).keys;
    const locked = store(f.file, { locked: true });              // the person answered Deny
    await locked.keys.unlock();
    assert.equal(locked.keys.ready, true);
    assert.deepEqual(locked.keys.held(), {});
    assert.ok(locked.lines.some(line => line.kind === "speech-keys" && line.event === "locked" && line.provider === "cartesia"));
    assert.equal(await locked.keys.mark("cartesia", true), false);
    // a key added for one leaves the other's ciphertext in the file
    locked.fake.state.locked = false;
    assert.equal(await locked.keys.keep("cartesia", CARTESIA + "-new"), true);
    const after = JSON.parse(fs.readFileSync(f.file, "utf8")).keys;
    assert.deepEqual(after.assemblyai, before.assemblyai);
    assert.notDeepEqual(after.cartesia.cipher, before.cartesia.cipher);
    // and the one left alone opens at the next launch
    const next = store(f.file);
    await next.keys.unlock();
    assert.equal(next.keys.key("assemblyai"), ASSEMBLY);
    assert.equal(next.keys.key("cartesia"), CARTESIA + "-new");
    // forgetting a key that could not be opened still deletes its ciphertext
    const denied = store(f.file, { locked: true });
    await denied.keys.unlock();
    assert.equal(await denied.keys.forget("assemblyai"), true);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(f.file, "utf8")).keys), ["cartesia"]);
  } finally { f.done(); }
});

test("a machine that cannot encrypt holds nothing and keeps nothing", async () => {
  const f = folder();
  try {
    const s = store(f.file, { available: false });
    await s.keys.unlock();
    assert.equal(s.keys.ready, true);
    assert.equal(await s.keys.keep("cartesia", CARTESIA), false);
    assert.equal(fs.existsSync(f.file), false);
    const broken = store(f.file, { fail: true });
    await broken.keys.unlock();
    assert.equal(await broken.keys.keep("cartesia", CARTESIA), false);
    assert.equal(fs.existsSync(f.file), false);
    assert.deepEqual(broken.keys.held(), {});
  } finally { f.done(); }
});

test("a store whose keys were made under a key the system has since rotated is made again with the new one", async () => {
  const f = folder();
  try {
    const first = store(f.file);
    await first.keys.unlock();
    await first.keys.keep("cartesia", CARTESIA);
    const was = JSON.parse(fs.readFileSync(f.file, "utf8")).keys.cartesia.cipher;
    const rotated = store(f.file, { rotate: true });
    // the fake marks a ciphertext as old until it ends with "!", which the re-encryption below gives it
    const original = rotated.fake.crypto.encryptStringAsync;
    let sealed = 0;
    rotated.fake.crypto.encryptStringAsync = async plain => { sealed += 1; return Buffer.concat([await original(plain), Buffer.from("!")]); };
    await rotated.keys.unlock();
    assert.equal(sealed, 1);
    assert.equal(rotated.keys.key("cartesia"), CARTESIA);
    assert.notEqual(JSON.parse(fs.readFileSync(f.file, "utf8")).keys.cartesia.cipher, was);
  } finally { f.done(); }
});

test("a file that cannot be read holds nothing, says so once, and is written over by the next key", async () => {
  const f = folder();
  try {
    fs.mkdirSync(path.dirname(f.file), { recursive: true });
    fs.writeFileSync(f.file, "{ not json");
    const s = store(f.file);
    await s.keys.unlock();
    assert.deepEqual(s.keys.held(), {});
    assert.deepEqual(s.lines.filter(line => line.event === "unreadable").length, 1);
    assert.equal(await s.keys.keep("cartesia", CARTESIA), true);
    assert.equal(JSON.parse(fs.readFileSync(f.file, "utf8")).version, 1);
    // entries that are not entries are left out
    fs.writeFileSync(f.file, JSON.stringify({ version: 1, keys: { cartesia: "text", "Bad Name": { cipher: "x" }, assemblyai: { refused: true } } }));
    const odd = store(f.file);
    await odd.keys.unlock();
    assert.deepEqual(odd.keys.held(), {});
  } finally { f.done(); }
});

test("a file that cannot be written leaves the store as it was", async () => {
  const f = folder();
  try {
    fs.mkdirSync(path.dirname(f.file), { recursive: true });
    const s = store(f.file);
    await s.keys.unlock();
    await s.keys.keep("cartesia", CARTESIA);
    fs.rmSync(path.dirname(f.file), { recursive: true, force: true });
    fs.writeFileSync(path.dirname(f.file), "a file where the folder should be");      // nothing can be created under it
    assert.equal(await s.keys.keep("assemblyai", ASSEMBLY), false);
    assert.equal(s.keys.key("assemblyai"), null);
    assert.equal(await s.keys.forget("cartesia"), false);
    assert.equal(s.keys.key("cartesia"), CARTESIA);
    assert.equal(await s.keys.mark("cartesia", true), false);
    assert.deepEqual(s.keys.held(), { cartesia: "ok" });
    assert.ok(s.lines.some(line => line.event === "write-failed"));
    assert.ok(!JSON.stringify(s.lines).includes(CARTESIA));
  } finally { f.done(); }
});

test("a test run and a test build started without its variables use chromium's mock keychain, before anything uses the store, and a release or Uno build does not", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "..", "src", "main.js"), "utf8");
  const testBranch = source.indexOf('profile.kind === "test" || profile.kind === "scratch"');
  const mock = source.indexOf('appendSwitch("use-mock-keychain")');
  const releaseBranch = source.indexOf("steps.settingsFolder", testBranch);
  assert.ok(testBranch > 0 && mock > testBranch, "the switch is in the test and scratch branch");
  assert.ok(mock < releaseBranch, "and not in the release or Uno one, which keep the person's own store");
  assert.ok(mock < source.indexOf('app.setPath("userData"', testBranch), "before the profile's folder is set");
  assert.equal(source.split('appendSwitch("use-mock-keychain")').length, 2, "once");
  // the app asks safeStorage nothing before the app is ready
  assert.ok(source.indexOf("startSpeechKeys();") > source.indexOf("app.whenReady()"), "the store is opened once the app is ready");
});
