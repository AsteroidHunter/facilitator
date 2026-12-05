// the speech to text keys, kept in the app and nowhere else (app/speech_line.py says how the board gets a token
// for each dictation without ever holding one). each key is stored as electron safeStorage ciphertext, from its
// asynchronous calls (the synchronous ones go away in electron 46), in <userData>/speech-keys.json, which is the
// board folder's parent and never under it: the file holds only the provider names, whether each key was refused
// and the ciphertexts. on the Mac the ciphertext opens only with a key the Mac's protected store keeps for this
// app, so another app cannot read it without the person's own question; on Windows (DPAPI) it keeps the keys out
// of every file anything reads by accident, though a program written for it could decrypt them. the app opens the
// ciphertexts once, at launch (unlock), and keeps the keys in this process's memory only: never in an
// environment variable, on a command line, in a log line or in the board's folder. a key that cannot be opened
// (the person answered Deny to the Mac's question, or the store's key changed) is not held, and its ciphertext is
// left in the file as it was until the key is added again
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const STORE_VERSION = 1;
const PROVIDER = /^[a-z0-9-]{1,32}$/;

class SpeechKeys {
  declare file: string;
  declare crypto: SpeechCrypto;
  declare log: Logger;
  // entries are as the file holds them (ciphertext and the refused flag), plain the keys that could be opened (in
  // memory only), ready whether unlock has run, and available whether this machine can encrypt at all
  declare entries: Map<string, SpeechEntry>;
  declare plain: Map<string, string>;
  declare ready: boolean;
  declare available: boolean;

  constructor({ file, crypto, log }: SpeechKeysOptions) {
    Object.assign(this, { file, crypto, log });
    this.entries = new Map();
    this.plain = new Map();
    this.ready = false;
    this.available = false;
  }

  // read the file and open every key in it, once, at launch. never throws: a file that is missing or cannot be read
  // holds nothing, and a key that cannot be opened is left held by no one. ready is true when it has run
  async unlock(): Promise<void> {
    try {
      this.available = await this.crypto.isAsyncEncryptionAvailable();
    } catch (e) {
      this.available = false;
    }
    let raw: unknown = null;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
    } catch (e) {
      const missing = e && (e as NodeJS.ErrnoException).code === "ENOENT";
      if (!missing) this.log({ kind: "speech-keys", event: "unreadable", level: "error" });
    }
    const keys = raw && typeof raw === "object" ? (raw as Record<string, unknown>).keys : null;
    let again = false;
    if (keys && typeof keys === "object") {
      for (const [provider, entry] of Object.entries(keys as Record<string, unknown>)) {
        const given = entry as Record<string, unknown> | null;
        if (!PROVIDER.test(provider) || !given || typeof given.cipher !== "string") continue;
        this.entries.set(provider, { cipher: given.cipher, refused: given.refused === true });
        if (!this.available) continue;
        try {
          const opened = await this.crypto.decryptStringAsync(Buffer.from(given.cipher, "base64"));
          if (typeof opened.result === "string" && opened.result) this.plain.set(provider, opened.result);
          if (opened.shouldReEncrypt && opened.result) {
            // the store's key was rotated: the ciphertext is made again, with the one it is now
            this.entries.set(provider, { cipher: (await this.crypto.encryptStringAsync(opened.result)).toString("base64"), refused: given.refused === true });
            again = true;
          }
        } catch (e) {
          this.log({ kind: "speech-keys", event: "locked", provider });
        }
      }
    }
    if (again) this._write();
    this.ready = true;
  }

  // the providers a key is held for, and whether the provider refused it
  held(): Record<string, "ok" | "refused"> {
    const held: Record<string, "ok" | "refused"> = {};
    for (const provider of this.plain.keys()) held[provider] = this.entries.get(provider)?.refused ? "refused" : "ok";
    return held;
  }

  key(provider: string): string | null {
    return this.plain.get(provider) ?? null;
  }

  // the key kept for the provider, encrypted and written, replacing any there was, and not marked refused. true
  // once the file holds it; false when this machine cannot encrypt or the file could not be written, with nothing
  // changed
  async keep(provider: string, key: string): Promise<boolean> {
    if (!this.available || !PROVIDER.test(provider) || !key) return false;
    let cipher: string;
    try {
      cipher = (await this.crypto.encryptStringAsync(key)).toString("base64");
    } catch (e) {
      this.log({ kind: "speech-keys", event: "encrypt-failed", provider, level: "error" });
      return false;
    }
    const was = this.entries.get(provider);
    this.entries.set(provider, { cipher, refused: false });
    if (!this._write()) {
      if (was) this.entries.set(provider, was); else this.entries.delete(provider);
      return false;
    }
    this.plain.set(provider, key);
    return true;
  }

  // what the file holds for the provider, opened again from the file itself: the proof that a key kept can be got back
  async readBack(provider: string): Promise<string | null> {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const entry = raw && raw.keys ? raw.keys[provider] : null;
      if (!entry || typeof entry.cipher !== "string") return null;
      const opened = await this.crypto.decryptStringAsync(Buffer.from(entry.cipher, "base64"));
      return typeof opened.result === "string" ? opened.result : null;
    } catch (e) {
      return null;
    }
  }

  // the provider's key deleted from the store, whether or not it could be opened. true when nothing is held for it now
  async forget(provider: string): Promise<boolean> {
    const was = this.entries.get(provider);
    if (!was) { this.plain.delete(provider); return true; }
    this.entries.delete(provider);
    if (!this._write()) { this.entries.set(provider, was); return false; }
    this.plain.delete(provider);
    return true;
  }

  // the provider's key marked refused, or not, and written. false when there is no key held for it, or it could not be written
  async mark(provider: string, refused: boolean): Promise<boolean> {
    const entry = this.entries.get(provider);
    if (!entry || !this.plain.has(provider)) return false;
    if (entry.refused === refused) return true;
    this.entries.set(provider, { ...entry, refused });
    if (this._write()) return true;
    this.entries.set(provider, entry);
    return false;
  }

  // the file written whole beside itself and moved into place, for this account alone
  _write(): boolean {
    const keys: Record<string, SpeechEntry> = {};
    for (const [provider, entry] of this.entries) keys[provider] = entry;
    const tmp = this.file + ".tmp";
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(tmp, JSON.stringify({ version: STORE_VERSION, keys }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
      return true;
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch (gone) { /* nothing to remove */ }
      this.log({ kind: "speech-keys", event: "write-failed", level: "error" });
      return false;
    }
  }
}

module.exports = { SpeechKeys, STORE_VERSION } satisfies Api;
export type Api = { SpeechKeys: typeof SpeechKeys; STORE_VERSION: number };
