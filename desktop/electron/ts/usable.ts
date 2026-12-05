// the usable clock (root S13, J2): from the board's main-frame commit of / (or the
// window shown again after the app's own Close), the shared probes/usable.js every
// 50 ms, one evaluation at a time, through the main frame's own executeJavaScript,
// which runs at once (the webContents one would wait for the fonts and images),
// until it is true or 60 s pass. a newer trigger replaces an unfinished clock
const USABLE_POLL_MS = 50;       // root S3: USABLE_POLL
const USABLE_GIVE_UP_MS = 60000; // root S13: until true or 60 s

function createClock({ frame, probe, log, onUsable, onGiveUp }: ClockOptions) {
  let run = 0;
  function start(trigger: UsableTrigger) {
    const mine = ++run;
    const began = Date.now();
    const tick = async () => {
      const t = Date.now();
      let ok = false;
      try {
        const f = frame();
        ok = f ? (await f.executeJavaScript(probe())) === true : false;
      } catch (e) {
        ok = false;   // a frame replaced mid-call counts as not yet
      }
      if (mine !== run) return;
      const now = Date.now();
      if (ok) {
        // from the app's own start for a launch; a reload counts from its own
        // commit and a reopen from the window shown again
        const since = trigger === "launch" ? performance.timeOrigin : began;
        log({ kind: "usable", trigger, ms: Math.round(now - since), epoch_ms: now });
        onUsable(trigger);
        return;
      }
      if (now - began >= USABLE_GIVE_UP_MS) {
        log({ kind: "window", event: "not-usable", trigger, level: "error" });
        onGiveUp(trigger);
        return;
      }
      setTimeout(tick, Math.max(0, USABLE_POLL_MS - (now - t)));
    };
    tick();
  }
  return { start, cancel: () => { run += 1; } };
}

module.exports = { createClock, USABLE_POLL_MS, USABLE_GIVE_UP_MS } satisfies Api;
export type Api = { createClock: typeof createClock; USABLE_POLL_MS: typeof USABLE_POLL_MS; USABLE_GIVE_UP_MS: typeof USABLE_GIVE_UP_MS };
