const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const source = readFileSync(process.env.PHONE_REPORT_SOURCE || path.join(__dirname, "..", "card-report.js"), "utf8");
function fixture<N extends string = "phone">(name: N | "phone" = "phone", { setup }: { setup?: (context: any) => void } = {}): PhoneHistoryFixtureParts & { history: PhoneHistoryFixtureHistory<N> } {
  let now = 0, next = 0, answer: PhoneHistoryFixtureAnswer = "saved";
  const timers = new Map<number, PhoneHistoryFixtureTimer>(), intervals = new Map<number, PhoneHistoryFixtureInterval>(), windowEvents: PhoneHistoryFixtureListeners = {}, documentEvents: PhoneHistoryFixtureListeners = {}, calls: any[] = [], beacons: PhoneHistoryFixtureBeacon[] = [], frames: ((time: number) => void)[] = [];
  const listen: (store: PhoneHistoryFixtureListeners) => (name: string, fn: (event: any) => void) => number = store => (name, fn) => (store[name] ||= []).push(fn);
  const fire = (store: PhoneHistoryFixtureListeners, name: string, value: unknown = {}) => { for (const fn of store[name] || []) fn(value); };
  const classes = new Set<string>();
  const body: { classList: { contains(name: string): boolean } } = { classList: { contains: name => classes.has(name) } };
  const document = { hidden: false, addEventListener: listen(documentEvents), body, activeElement: body };
  const navigator = { onLine: true, sendBeacon: (url: string, body: Blob) => { beacons.push({ url, body }); return true; } };
  const context = vm.createContext({
    Blob, AbortController, URL, Promise, console, document, navigator,
    location: { href: "https://fixture.invalid/m" },
    performance: { now: () => now }, Date: { now: () => 1800000000000 + now },
    setTimeout(fn: () => void, ms = 0) { const id = ++next; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout(id: number) { timers.delete(id); },
    setInterval(fn: () => void, ms: number) { const id = ++next; intervals.set(id, { fn, ms }); return id; },
    clearInterval(id: number) { intervals.delete(id); },
    requestAnimationFrame(fn: (time: number) => void) { frames.push(fn); return frames.length; },
    addEventListener: listen(windowEvents),
    fetch: async (url: string, init: RequestInit = {}) => {
      if (url !== "/clientlog") {
        if (url === "/broken") throw new Error("fixture request failure");
        return { ok: true };
      }
      calls.push(JSON.parse(init.body as string));
      if (typeof answer === "function") return answer(url, init, calls.at(-1));
      if (answer === "throw") throw new Error("fixture telemetry failure");
      // a receiver still on schema 4, which refuses a v5 history outright
      if (answer === "v4" && calls.at(-1).reports[0].v === 5) return { ok: false, status: 400 };
      if (answer === "timeout") return new Promise((resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))));
      if (answer === "status") return { ok: false };
      const stored = answer === "saved" || answer === "v4";
      return { ok: true, json: async () => ({ ok: true, written: stored ? 1 : 0, dropped: stored ? 0 : 1 }) };
    },
  });
  context.window = context;
  vm.runInContext(source, context);
  if (setup) setup(context);
  else context.startReporter(name, { phoneHistory: true });
  return {
    context, history: context.phoneHistory, calls, beacons, navigator, document, classes,
    fireDocument: (name, value) => fire(documentEvents, name, value),
    // frames asked for and not yet delivered; a frame at `time` runs each of them
    frames: () => frames.length,
    frame(time) { for (const fn of frames.splice(0)) fn(time); },
    now: value => { now = value; }, answer: value => { answer = value; },
    tick: ms => { for (const interval of [...intervals.values()]) if (interval.ms === ms) interval.fn(); },
    // the intervals running now, every how many milliseconds each
    intervals: () => [...intervals.values()].map(interval => interval.ms),
    hidden(value) { document.hidden = value; fire(documentEvents, "visibilitychange"); },
    fire: (name, value) => fire(windowEvents, name, value),
    async run() {
      for (let i = 0; i < 20; i++) {
        for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); }
        await Promise.resolve();
      }
    },
    async mark(source = "settings", detail = {}, retry = false) {
      const promise = context.phoneHistory.mark(source, detail, retry);
      await this.run();
      return promise;
    },
  };
}

module.exports = { fixture } satisfies Api;
export type Api = { fixture: typeof fixture };
