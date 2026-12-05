// the Facilitator app's speech code (desktop/electron/src/speech-keys.js and speech-line.js, as built), run on its own
// against a scratch board by test_speech_app_line.py: the store with a fake safeStorage in a folder of its own, the line
// to the board at the origin given, and the token calls to the stand-in providers. This is not the app: no window, no
// guard and no real safeStorage (so the Mac's own store of keys and its password question are never touched). It runs
// until its standard input closes.
//
//   node speech_app_driver.cts <electron folder> <board origin> <cartesia url> <assemblyai url> <store file> [cookie name=value]
const path: typeof import("node:path") = require("node:path");
const [electron, origin, cartesia, assemblyai, file, cookie] = process.argv.slice(2);
const { SpeechKeys } = require(path.join(electron, "src", "speech-keys.js"));
const { SpeechLine } = require(path.join(electron, "src", "speech-line.js"));
const { hostsFor } = require(path.join(electron, "src", "pure", "speech-mint.js"));

// scrambled reversibly, so the store's ciphertext is not the key, as the real one is not
const crypto = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (plain: string) => Buffer.from("sealed:" + Buffer.from(plain).reverse().toString("latin1"), "latin1"),
  decryptStringAsync: async (cipher: Buffer) => ({ shouldReEncrypt: false, result: Buffer.from(cipher.toString("latin1").slice(7), "latin1").reverse().toString() }),
};
const log = (line: { kind: string; event?: unknown }) => process.stdout.write(JSON.stringify({ kind: line.kind, event: line.event }) + "\n");
const keys = new SpeechKeys({ file, crypto, log });
const line = new SpeechLine({
  origin: () => origin, proves: (at: string) => at === origin, cookie: async () => cookie || "", keys, log, retryMs: 300,
  hosts: hostsFor({ FACILITATOR_SPEECH_CARTESIA_URL: cartesia, FACILITATOR_SPEECH_ASSEMBLYAI_URL: assemblyai }, true),
});
keys.unlock().then(() => line.start());
process.stdin.on("end", () => { line.stop(); process.exit(0); });
process.stdin.resume();
