// the app's way through the board's lock (the board locks its own port to agents with
// the key and to windows with a cookie). the board guard makes the app's cookie, a
// pass, when the app asks over its pipe (`pass <hash of the cookie held>`), and answers
// with one `pass` event that holds the value and the board's port. this module asks,
// waits for the answer, puts the value in the window's cookie jar under the name the
// board reads (facilitator_window_<port>), and writes the jar to disk before the board
// is loaded. the value is held in memory for the length of the call: it is never
// logged, never put in an address and never written anywhere but the jar. a pass for a
// board that moved names the cookie held under the old port, which is then removed,
// since the board let its hash go
const { createHash }: typeof import("node:crypto") = require("node:crypto");

const COOKIE_PREFIX = "facilitator_window_";
// the server's WINDOW_COOKIE_LIFE (app/server.py), seconds
const COOKIE_LIFE_SEC = 10 * 365 * 24 * 3600;
const PASS_WAIT_MS = 5000;
// the server reads data/window-keys.json again for a cookie it does not hold at most once
// in WINDOW_KEYS_REREAD (1 s); a second try waits a little longer than that
const MISS_WINDOW_MS = 1100;

function cookieName(origin: string): string {
  return COOKIE_PREFIX + new URL(origin).port;
}

// the hash the board keeps for a cookie's value (app/server.py _key_digest)
function hashOf(value: string): string {
  return createHash("sha256").update(value, "latin1").digest("hex");
}

// whether a response is the board's lock turning the window away: a 401 from the
// board's own address. "main" for the page itself in a window's main frame, which the
// app cancels before it draws; "other" for anything else the page asks for (a read of
// the board's state, its service worker's script)
function lockRefusal(details: { url: string; resourceType: string; statusCode: number }, origin: string | null): "main" | "other" | null {
  if (!origin || details.statusCode !== 401 || !details.url.startsWith(origin + "/")) return null;
  return details.resourceType === "mainFrame" ? "main" : "other";
}

class WindowPass {
  declare cookies: PassCookies;
  declare ask: (line: string) => boolean;
  declare log: Logger;
  declare passWaitMs: number;
  declare now: () => number;
  declare waiting: ((event: GuardEvent) => void) | null;

  constructor({ cookies, ask, log, passWaitMs = PASS_WAIT_MS, now = Date.now }: PassOptions) {
    Object.assign(this, { cookies, ask, log, passWaitMs, now });
    this.waiting = null;
  }

  // the guard's `pass` event, passed on from the app's guard events
  onGuardEvent(event: GuardEvent) {
    if (event.event !== "pass" || !this.waiting) return;
    const done = this.waiting;
    this.waiting = null;
    done(event);
  }

  // the value held in the jar under the board's cookie name at `origin`, or null
  async held(origin: string): Promise<string | null> {
    try {
      const got = await this.cookies.get({ url: origin + "/", name: cookieName(origin) });
      return got.length && got[0].value ? got[0].value : null;
    } catch (e) {
      return null;
    }
  }

  // a new pass for the board at `origin`, set in the jar and written to disk. `from` is
  // the address the board was at when the app last held a pass, for a board that
  // moved: that pass is named so the board lets it go, and then removed. true when a
  // pass was set; false when the guard made none or did not answer in time, where the
  // board is loaded anyway (a board without the lock opens, a locked one is refused
  // and the caller deals with that)
  async enter(origin: string, from?: string | null): Promise<boolean> {
    const oldOrigin = from && from !== origin ? from : origin;
    const old = await this.held(oldOrigin);
    const answer = new Promise<GuardEvent | null>(resolve => {
      const timer = setTimeout(() => { this.waiting = null; resolve(null); }, this.passWaitMs);
      this.waiting = event => { clearTimeout(timer); resolve(event); };
    });
    if (!this.ask(old ? "pass " + hashOf(old) : "pass")) {
      this.waiting = null;
      this.log({ kind: "window", event: "pass", made: false, why: "no-guard" });
      return false;
    }
    const event = await answer;
    const value = event && typeof event.value === "string" && event.value ? event.value : null;
    if (!value || Number(event!.port) !== Number(new URL(origin).port)) {
      this.log({ kind: "window", event: "pass", made: false, why: event ? "none-made" : "no-answer" });
      return false;
    }
    try {
      await this.cookies.set({
        url: origin + "/", name: cookieName(origin), value, path: "/", httpOnly: true, sameSite: "strict",
        expirationDate: Math.floor(this.now() / 1000) + COOKIE_LIFE_SEC,
      });
      if (oldOrigin !== origin) await this.cookies.remove(oldOrigin + "/", cookieName(oldOrigin)).catch(() => {});
      await this.cookies.flushStore();
    } catch (e) {
      this.log({ kind: "window", event: "pass", made: false, why: "jar", level: "error" });
      return false;
    }
    this.log({ kind: "window", event: "pass", made: true });
    return true;
  }
}

module.exports = { WindowPass, cookieName, hashOf, lockRefusal, COOKIE_LIFE_SEC, MISS_WINDOW_MS, PASS_WAIT_MS } satisfies Api;
export type Api = { WindowPass: typeof WindowPass; cookieName: typeof cookieName; hashOf: typeof hashOf; lockRefusal: typeof lockRefusal; COOKIE_LIFE_SEC: number; MISS_WINDOW_MS: number; PASS_WAIT_MS: number };
