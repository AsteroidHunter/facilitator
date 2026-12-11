// What a page does when something breaks. One copy for the board (index.html)
// and the phone page (m.html): two copies would
// drift, and the phone is where a failure is hardest to reproduce and therefore
// where this matters most. Each page starts it with its own name.
//
// It listens for thrown errors, rejected promises and fetches that failed,
// keeps one report per distinct message and line with a count of how often it
// happened, and sends the batch to POST /clientlog on page hide, through
// sendBeacon, which is the one send that survives the page going away.
//
// It never carries card text, a message, or any URL beyond the route that
// failed. Nothing here runs on load: a page that does not call startReporter
// is left exactly as it was.
(function () {
  const BATCH = 20;    // distinct reports held at once; the server caps again
  const FIELD = 500;   // characters kept of any one string, as the route does
  const TICK = 1000;   // how often the freeze watchdog is due
  const LATE = 2000;   // a tick later than this means the thread was blocked
  const ASLEEP = 10000; // the wall clock this far ahead of the page's own means sleep
  const MINUTE = 60000; // how far back the watchdog's largest lateness looks
  const ERROR_CHARS = 100; // the latest error's message, cut short to keep the phone's note small
  const STALL = 30;     // ms between two frames of a magic box's move that is a stall (watchMove)
  const STALLS = 30;    // stall lines a page sends in any one hour at most
  const HOUR = 3600000; // ms: how long the cap on stall lines looks back
  const WORK = 64;      // pieces of the page's own work kept while a box moves
  const RAN = 2;        // ms a phone timer, frame or handler runs to be kept as work

  let page: string | null = null;                 // "board", "phone" or "page"; null until started
  let client = "other";            // the kind of window this page is open in
  let windowId = "";               // 16 random hex characters, new on every page load
  let doing = "idle";              // the one word the page last said it was doing
  let freezes = 0;                 // lateness is an event, not a kind: each is its own
  let incidents: PhoneHistory | null = null;            // the phone's recent history, only in memory
  const ticks: [number, number][] = [];                // the watchdog's last minute: [when, how late] per tick
  let lastError: ReportError | null = null;            // the page's latest thrown error: message, file, line, when
  const queued = new Map();        // key -> the one report for that key, and its count
  const notices: object[] = [];              // notification reports the board has not taken yet
  let noticeBusy = false;          // one notification request at a time
  let plainFetch: typeof fetch | null = null;           // the page's fetch as it was before the reporter wrapped it
  let moving: BoxMoveWatch | null = null;   // the magic box's move being timed now (watchMove)
  let entered = 0;                 // when the phone's outermost timer, frame or handler running now began (catchEntries), 0 when none runs
  const stalled: number[] = [];    // when each of the last STALLS stall lines was begun (landed), oldest first

  function cut(text: unknown) {
    return String(text == null ? "" : text).slice(0, FIELD);
  }

  // what kind of key a press was, never which key: the words the input trail and a
  // key press in the phone's history both use
  const kinds = new Set(["letter", "digit", "enter", "backspace", "arrow", "escape", "other"]);
  const arrows = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  function keyKind(key: string) {
    key = typeof key === "string" ? key : "";
    if (key === "Enter") return "enter";
    if (key === "Backspace") return "backspace";
    if (key === "Escape") return "escape";
    if (arrows.has(key)) return "arrow";
    if ([...key].length === 1 && /\p{L}/u.test(key)) return "letter";
    if (/^\p{Nd}$/u.test(key)) return "digit";
    return "other";
  }

  // which kind of window this is, as one short word. The user agent is read
  // here and never sent: Electron adds its own token, the Tauri app is the bare
  // system WebKit view (no Version or Safari token, which the Safari browser has),
  // and a touch screen on a Mac user agent is an iPad. Anything else is "other"
  function clientOf(agent: string, touchPoints: number) {
    const ua = String(agent || "");
    if (/\b(iPhone|iPad|iPod|Android)\b/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "phone";
    if (/Electron\//.test(ua)) return "electron";
    if (/Chrome\//.test(ua)) return /\b(Edg|OPR)\//.test(ua) ? "other" : "chrome";
    if (/Safari\//.test(ua)) return "safari";
    if (/Macintosh/.test(ua) && /AppleWebKit\//.test(ua)) return "tauri";
    return "other";
  }

  // the batch as the route reads it: which page, which kind of window, and which
  // load of it, so lines from two windows showing the same page can be told apart
  function batchOf(reports: object[]) {
    return JSON.stringify({ page: page, client: client, window: windowId, reports: reports });
  }

  // the card open right now. Each page declares selectedId itself, so this is
  // read through the scope rather than off an object, and a page that has not
  // declared it yet simply reports no card
  function openBox() {
    try {
      return typeof selectedId === "string" ? selectedId : "";
    } catch (e) {
      return "";
    }
  }

  // the route a request was for, never the whole address it was sent to
  function routeOf(url: unknown) {
    try {
      return new URL(String(url), location.href).pathname;
    } catch (e) {
      return "";
    }
  }

  // where a thrown error came from, out of its own stack: without this every
  // render failure would carry no place at all and they would all dedupe into
  // one report saying nothing about where they happened
  // the first line of the stack that names a file: Chrome's stack opens with the message and
  // Safari's with the first place, and a place inside the browser's own code names none. this
  // file's own catch (catchEntries) is no place an error comes from
  function frameOf(error: Partial<Error> | null | undefined) {
    let found: RegExpExecArray | null = null;
    const lines = String((error && error.stack) || "").split("\n");
    if (error && error.message && lines[0].includes(String(error.message))) lines.shift();
    for (const at of lines.slice(0, 12)) {
      found = /(https?:\/\/[^\s)]+):(\d+):(\d+)/.exec(at);
      if (found && /\/card-report\.js$/.test(found[1].split("?")[0])) found = null;
      if (found) break;
    }
    return found
      ? { file: found[1], line: Number(found[2]), col: Number(found[3]) }
      : { file: "", line: 0, col: 0 };
  }

  // a bare "Script error.", with no words, no file and no line, is what the browser tells the
  // page's error listener of a throw from code it counts as another site's. on the phone that is
  // never the page's own code: Mobile Safari tells the page's own errors in full, whether or not
  // the phone's worker served the file, so a bare one is code the page did not load itself, put
  // into the page from outside it. the phone runs the listeners added once the reporter has
  // started, its timers and its frames inside a catch that writes such a throw down with its
  // words, file and line and what ran it, and throws it on unchanged. that is the one place it
  // is named: a throw from outside in a listener added before the reporter started, a handler
  // set as a property (onmessage, onload), an observer's callback, a microtask, or code running
  // in a world of its own still comes as a bare "Script error.". a throw written down here
  // reaches the error listener again from this file, the page's own, with the thrown value
  // itself, and is not written twice (caughtBefore): an object is kept in caughtErrors, and
  // a value that is no object, which no such set can hold, waits in caughtValue for its one
  // error event
  const caughtErrors = new WeakSet<object>();
  let caughtValue: { value: unknown } | null = null;
  function caughtBefore(error: unknown) {
    if (error && typeof error === "object") return caughtErrors.has(error);
    if (!caughtValue || !Object.is(caughtValue.value, error)) return false;
    caughtValue = null;
    return true;
  }
  function caught(error: unknown, entry: string) {
    try {
      if (error && typeof error === "object") {
        if (caughtErrors.has(error)) return;
        caughtErrors.add(error);
      } else caughtValue = { value: error };
      const thrown = error as Partial<Error> | null | undefined;
      const where = frameOf(thrown);
      add("error", { message: (thrown && thrown.message) || String(error == null ? "a throw with nothing in it" : error),
                     file: where.file, line: where.line, col: where.col, doing: doing + " in " + entry });
    } catch (_) {}
  }
  function catchEntries() {
    const wrapped = new WeakMap<ReportEntry, ReportEntry>();
    function guarded(fn: ReportEntry, entry: (args: unknown[]) => string) {
      let run = wrapped.get(fn);
      if (!run) {
        run = function (this: unknown, ...args: unknown[]) {
          // timed for a magic box's stall line (watchMove), kept when a box
          // moves as it starts or as it ends: the tap that starts a move runs
          // before there is one, and its own work holds the move's first frame
          const at = performance.now(), was = moving, outer = !entered;
          if (outer) entered = at;
          try { return fn.apply(this, args); }
          catch (error) { caught(error, entry(args)); throw error; }
          finally {
            if (outer) entered = 0;
            if (moving || was) ranLong(moving || was!, fn.name, entry(args), at);
          }
        };
        wrapped.set(fn, run);
      }
      return run;
    }
    const listener = (args: unknown[]) => cut((args[0] as Event | undefined)?.type || "an event").slice(0, 30) + " handler";
    const target = EventTarget.prototype, addOne = target.addEventListener, removeOne = target.removeEventListener;
    target.addEventListener = function (this: EventTarget, type: string, handler: EventListenerOrEventListenerObject | null,
                                        options?: AddEventListenerOptions | boolean) {
      if (typeof handler !== "function") return addOne.call(this, type, handler, options);
      // a handler added before this ran, and added again now, stays one handler
      removeOne.call(this, type, handler, options);
      return addOne.call(this, type, guarded(handler as ReportEntry, listener) as EventListener, options);
    };
    target.removeEventListener = function (this: EventTarget, type: string, handler: EventListenerOrEventListenerObject | null,
                                           options?: EventListenerOptions | boolean) {
      const run = typeof handler === "function" ? wrapped.get(handler as ReportEntry) : null;
      if (run) removeOne.call(this, type, run as EventListener, options);
      return removeOne.call(this, type, handler, options);
    };
    const timer = (name: "setTimeout" | "setInterval") => {
      const real = window[name] as (handler: TimerHandler, ms?: number, ...rest: unknown[]) => number;
      window[name] = function (handler: TimerHandler, ms?: number, ...rest: unknown[]) {
        return real.call(window, typeof handler === "function" ? guarded(handler as ReportEntry, () => "a timer") as TimerHandler : handler, ms, ...rest);
      } as typeof window.setTimeout;
    };
    timer("setTimeout");
    timer("setInterval");
    const frame = window.requestAnimationFrame;
    if (typeof frame === "function") {
      window.requestAnimationFrame = function (handler: FrameRequestCallback) {
        return frame.call(window, guarded(handler as ReportEntry, () => "a frame") as FrameRequestCallback);
      };
    }
  }

  // one report, or one more count on a report already held: two throws from the
  // same line are one thing that is wrong, not fifty
  function add(kind: string, detail: ReportDetail) {
    if (!page) return;
    const message = cut(detail.message);
    if (incidents) incidents.problem(kind, message);
    const file = cut(detail.file);
    const line = Number(detail.line) || 0;
    // the latest thrown thing, kept in memory for the phone's last breath note.
    // A failed request and a late timer are not errors of the page's own
    if (kind !== "fetch" && kind !== "slow") {
      lastError = { msg: message.slice(0, ERROR_CHARS), file: file ? routeOf(file).slice(0, 60) : "",
                    line: line, at: Date.now() };
    }
    // two throws from the same line are one thing that is wrong; two freezes in
    // a row are two freezes, so lateness gets a key of its own every time
    const key = kind === "slow" ? "slow|" + (++freezes)
                                : kind + "|" + message + "|" + file + "|" + line;
    const held = queued.get(key);
    if (held) {
      held.count++;
      return;
    }
    if (queued.size >= BATCH) return;   // the batch is full; that is what the cap is for
    const report: ClientReport = { kind: kind, message: message, file: file, line: line,
                     col: Number(detail.col) || 0, box: openBox(), count: 1 };
    if (detail.route) report.route = cut(detail.route);
    if (detail.late != null) report.late = Number(detail.late) || 0;
    if (detail.doing) report.doing = cut(detail.doing);
    queued.set(key, report);
  }

  function flush() {
    if (incidents) incidents.hide();
    if (!page || !queued.size || !navigator.sendBeacon) return;
    const reports: ClientReport[] = [];
    for (const report of queued.values()) reports.push(report);
    queued.clear();
    try {
      navigator.sendBeacon("/clientlog", new Blob([batchOf(reports)], { type: "application/json" }));
    } catch (e) {
      // the page is going away and there is nowhere left to say so
    }
  }

  // every failed request, wherever it was made from, reported once. The caller's
  // own catch still sees exactly the error it always saw: this only watches
  function watchFetch() {
    const real = window.fetch;
    if (typeof real !== "function") return;
    window.fetch = function (input: FetchInput, init?: RequestInit) {
      const route = () => routeOf(typeof input === "string" ? input : (input && input.url) || "");
      return real.apply(this, arguments as unknown as Parameters<typeof real>).then(function (answer: Response) {
        // an answer that comes back while a magic box moves is the page's work about to run
        if (moving) ran("request " + route().replace(/[^A-Za-z0-9\/.-]+/g, "") + " came back", performance.now(), 0);
        return answer;
      }, function (error: Partial<Error> | null | undefined) {
        add("fetch", {
          message: (error && error.message) || "the request failed",
          route: route(),
          file: "", line: 0,
        });
        throw error;
      });
    };
  }

  // a timer that ran late is the only portable way to catch a freeze: the long
  // task observer is the better instrument and Safari does not have it, and the
  // phone page runs in Safari, which is the surface where a freeze is least
  // reproducible. It cannot say what blocked the thread, only that something
  // did, for how long, and what the page thought it was doing at the time.
  //
  // lateness is read off performance.now, which a clock change cannot move and
  // which on a Mac stops while the machine sleeps. The wall clock keeps going
  // through sleep, so a tick where it ran well ahead of performance.now spans
  // a sleep with the page still visible, when no page event fires at all
  function watchFreeze() {
    let due = 0, wall = 0;
    let away = false;   // hidden at the last tick or since it, and not shown again since
    function restart() {
      due = performance.now() + TICK;
      wall = Date.now() + TICK;
      away = false;
    }
    restart();
    // a hidden page's timers are throttled by the browser on purpose: that is
    // not a freeze, and reporting it would drown the ones that are. The count
    // starts again when the page is shown, so the time away is never counted
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) away = true;
      else restart();
    });
    addEventListener("pagehide", function () { away = true; });
    addEventListener("pageshow", restart);
    setInterval(function () {
      const now = performance.now();
      const late = now - due;
      const slept = (Date.now() - wall) - late;
      const skip = away || document.hidden || slept > ASLEEP;
      // the lateness of every tick, kept for a minute: one pair per second, and
      // a tick the page was away for counts as on time
      ticks.push([now, skip ? 0 : Math.max(0, Math.round(late))]);
      while (ticks.length && now - ticks[0][0] > MINUTE) ticks.shift();
      due = now + TICK;
      wall = Date.now() + TICK;
      // a page still hidden stays away. The first tick after it comes back can run
      // before the show event has arrived, and the gap it measures began while the
      // page was put away: the browser throttles a hidden page's timers for a few
      // seconds and then suspends it, so the last tick before the suspension has
      // already found the page hidden
      away = document.hidden;
      if (late > LATE && !skip) {
        add("slow", { message: "the main thread was blocked", late: late,
                      doing: doing, file: "", line: 0 });
        if (incidents) incidents.freeze(late);
      }
    }, TICK);
  }

  // A magic box on its way open or closed, timed (watchMove). A box of words moves
  // on the page's own thread, by its left, top, width and height, so a frame the
  // thread cannot make in time leaves the box standing where it was while the
  // shade goes on fading on the compositor: on Dec 7 the box stood still 133 ms
  // at 59 percent of the way on a sixth open, and one frame (25 to 42 ms) on the
  // seventh, and nothing said what ran. Each frame of the move is timed off the
  // frame's own clock, and when two are more than STALL apart the move sends one
  // line to the client file as soon as it has landed, naming what ran then: the
  // long animation frames, with the scripts the browser names in each, and the
  // long tasks (both Chromium's, over 50 ms; WebKit has neither), and the page's
  // own work in that time, which every browser gives: what the page said it was
  // doing (noteDoing), the requests that came back, and on the phone its timers,
  // frames and handlers that ran RAN ms or more (catchEntries). Its first frame
  // is timed from when the tap, timer or frame that began it began (on the
  // phone, catchEntries), or else from the call: WebKit gives a frame its time
  // as it is drawn, so a tap whose own work held the move's first frame left
  // every frame after it on time: on Dec 8 on the iPhone simulator 23 of 24
  // closes began 33 to 68 ms after the frame before the tap, and no line was
  // written for any. Never longer than the screen really went without a frame, since
  // the last frame drawn came before that tap. A move that never stalls sends
  // nothing and keeps nothing once it lands. The line is sent at
  // once rather than at page hide, so a stutter just seen is in the file when it
  // is asked about; a page sends at most STALLS of them in any one hour, so a
  // page left open for days is still heard the next time a box stalls.
  //
  // A box that glides (a picture alone, or a page or a site in its frame, boxGlide
  // in card-logic.js) is timed only until its clock starts: it is drawn by the
  // compositor from keyframes with both ends given, so a page thread held 200 ms
  // once it is going leaves it growing every frame (Dec 8, Chrome's own screencast
  // of the board and the phone page, and the iPhone simulator), and the page's
  // frame gaps then say nothing about it. Timing it all the way wrote "stood
  // still" for a box that never did; not timing it at all missed the wait before
  // it starts, which is the page's own thread (a tap's layout, the page's first
  // frames): on the iPhone simulator 18 of 20 glide closes began 31 to 72 ms after
  // the press, and a glide out held before it began stood in the drawer 230 ms.
  //
  // a piece of the page's own work while a box moves: what, in words the file
  // keeps (plain, a route as the board names it), when it began and how long it
  // ran (0 for a moment: a request coming back or a word said)
  function ran(what: string, at: number, ms: number, w = moving) {
    if (w && w.work.length < WORK) w.work.push({ what: what, at: at, ms: ms });
  }
  // a phone timer, frame or handler that has just run (catchEntries), kept when it ran long
  function ranLong(w: BoxMoveWatch, name: string, entry: string, at: number) {
    const ms = performance.now() - at;
    if (ms >= RAN) ran((plain(name) ? plain(name) + " " : "") + "(" + plain(entry) + ")", at, ms, w);
  }

  // words the client file keeps whole: letters, digits and a sentence's
  // punctuation. a script's address, a function's name or a browser's word for
  // what called it may hold anything else, and one character outside these drops
  // the whole message at the board (_safe_words)
  function plain(text: unknown) {
    return String(text == null ? "" : text).replace(/[^A-Za-z0-9 ,.:;()-]+/g, " ").replace(/\s+/g, " ").trim();
  }
  // a script by its file's name alone, never the address it was loaded from:
  // the page's own scripts are written into it, and are "the page"
  function scriptName(url: unknown) {
    const file = String(url || "").split(/[?#]/)[0].split("/").pop() || "";
    return plain(file) || "the page";
  }

  // what called a script, in words. a script that runs as it loads (a classic or a
  // module one) is called by its whole address, which is named by its file alone,
  // as its source is (scriptName): plain() would turn the slashes to spaces and the
  // board's guards, which look for an address by them, would let its host, port and
  // query through. any other caller (a timer, a handler, a promise) is a word
  function calledBy(s: LongFrameScript) {
    const type = s.invokerType || "";
    return /script$/.test(type) && s.invoker ? scriptName(s.invoker) : plain(s.invoker || type);
  }

  // when a move's clock started, or null while it has not: its start time is set, and
  // not still ahead of the timeline (the phone sets a glide's ahead until its third
  // frame, and a move not yet handed to the compositor has none)
  function startedAt(move: Animation) {
    try {
      const at = move.startTime == null ? NaN : Number(move.startTime);
      return at <= Number(document.timeline.currentTime) ? at : null;
    } catch (e) {
      return null;
    }
  }

  // how far a move has got, eased, or 0 when that cannot be read
  function shareOf(move: Animation) {
    try { return Number(move.effect && move.effect.getComputedTiming().progress) || 0; } catch (e) { return 0; }
  }

  window.watchMove = function (move, what, how, waits) {
    if (!page || !move || !move.finished || typeof requestAnimationFrame !== "function") return;
    // a move turned round mid-way: the one before ends where it stopped
    if (moving) landed(moving);
    const start = performance.now();
    const w: BoxMoveWatch = { what: plain(what), how: plain(how), start: start, last: entered || start, share: 0,
      gaps: [], ahead: false, waits: !!waits, began: false, frames: [], tasks: [], work: [], seen: [], done: false };
    moving = w;
    const kinds = typeof PerformanceObserver === "function" ? PerformanceObserver.supportedEntryTypes || [] : [];
    for (const [type, into] of [["long-animation-frame", w.frames], ["longtask", w.tasks]] as const) {
      if (!kinds.includes(type)) continue;
      try {
        const seen = new PerformanceObserver(list => { for (const entry of list.getEntries()) (into as PerformanceEntry[]).push(entry); });
        seen.observe({ type: type, buffered: false });
        w.seen.push({ seen: seen, into: into as PerformanceEntry[] });
      } catch (e) {
        // a browser that lists the kind and will not watch it: the page's own work still says
      }
    }
    const frame = (now: number) => {
      if (moving !== w) return;
      // one that never lands (a move held paused) is let go, as a landed one is
      if (now - w.start > 5000) { landed(w); return; }
      // a box of words that waits for its first frames to be drawn (waits: a page, which is
      // laid out once at its landed size as they are drawn) is not moving yet: the frames
      // before its clock starts are no stall of the move, so none is written down for them
      // (a "0 percent of the way" line for the wait). the frame that sees the clock begun
      // starts the count
      if (w.waits && !w.began) {
        if (startedAt(move) !== null) w.began = true;
        w.last = now;
        w.share = 0;
        requestAnimationFrame(frame);
        return;
      }
      // a glide whose clock has started is drawn off the page's thread: only the wait before it
      // is the page's, so a gap ends where the clock began (Chrome starts a glide at a frame of its
      // own, the page's thread held or not). one the page had held the clock ahead of at the last
      // frame is the page's to start in a callback after the record's, and the hold that follows
      // it is a wait too: the picture stands still till the next frame is drawn (true on WebKit;
      // in Chrome only before the frame is drawn, the compositor going on after it)
      const clock = w.how === "glides" ? startedAt(move) : null;
      const to = clock === null || w.ahead ? now : Math.min(now, clock);
      if (w.last && to - w.last > STALL && !document.hidden) w.gaps.push({ from: w.last, to: to, share: w.share });
      if (clock !== null) { landed(w); return; }
      w.ahead = w.how === "glides" && move.startTime != null;
      w.last = now;
      w.share = shareOf(move);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    move.finished.then(() => landed(w), () => landed(w));
  };

  // a move that has landed, been turned round or let go: nothing kept if it
  // never stalled; else its line, once the browser has handed over its long
  // frames, which it does a little after each one ends
  function landed(w: BoxMoveWatch) {
    if (moving === w) moving = null;
    if (w.done) return;
    w.done = true;
    // at most STALLS lines in any one hour: the one begun STALLS lines ago must be an hour old
    const now = performance.now();
    if (!w.gaps.length || (stalled.length >= STALLS && now - stalled[0] < HOUR)) {
      for (const one of w.seen) one.seen.disconnect();
      return;
    }
    stalled.push(now);
    if (stalled.length > STALLS) stalled.shift();
    setTimeout(function () {
      for (const one of w.seen) {
        try { for (const entry of one.seen.takeRecords()) one.into.push(entry); } catch (e) {}
        one.seen.disconnect();
      }
      const worst = w.gaps.reduce((a, b) => b.to - b.from > a.to - a.from ? b : a);
      const report: ClientReport = { kind: "slow", message: cut(stallWords(w)), file: "", line: 0, col: 0,
        box: openBox(), count: 1, late: Math.round(worst.to - worst.from), doing: cut("box " + w.what).slice(0, 40) };
      if (incidents) incidents.problem("slow", report.message);
      if (!navigator.sendBeacon) return;
      try {
        navigator.sendBeacon("/clientlog", new Blob([batchOf([report])], { type: "application/json" }));
      } catch (e) {
        // nowhere to say it
      }
    }, 250);
  }

  // the stall line's words: how long the box stood still, where and how it was
  // moving, then what ran from a frame before the longest stall to its end, the
  // longest first: the long frames and their named scripts, the long tasks, and
  // the page's own work, each by its time from the stall's start
  function stallWords(w: BoxMoveWatch) {
    const ms = (n: number) => Math.round(n) + " ms";
    const worst = w.gaps.reduce((a, b) => b.to - b.from > a.to - a.from ? b : a);
    const over = (start: number, end: number) => w.gaps.some(g => start < g.to && end > g.from);
    const words = ["the magic box stood still " + ms(worst.to - worst.from) + " on its way " + w.what + " (" + w.how + ", " +
      Math.round(worst.share * 100) + " percent of the way" + (w.gaps.length > 1 ? ", " + w.gaps.length + " stalls" : "") + ")"];
    const frames = (w.frames as LongFrameEntry[]).filter(f => over(f.startTime, f.startTime + f.duration))
      .sort((a, b) => b.duration - a.duration).slice(0, 2);
    for (const f of frames) {
      // on the phone each timer, frame and handler runs inside the reporter's
      // own catch (catchEntries), which the browser names for them all: that is
      // the page's own work, named by what ran in the page's part of the line
      const scripts = (f.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 3).map(s => {
        const by = calledBy(s);
        return (scriptName(s.sourceURL) === "card-report.js" && s.sourceFunctionName === "run" ? "work of the page"
          : (plain(s.sourceFunctionName) || "a script") + " in " + scriptName(s.sourceURL)) + " " + ms(s.duration) +
        (by ? " by " + by : "") +
        ((s.forcedStyleAndLayoutDuration || 0) >= 1 ? " with " + ms(s.forcedStyleAndLayoutDuration!) + " forced layout" : "");
      });
      // from the start of its style and layout to its end: style, layout, the
      // observers that run after it, paint and the hand-over to the compositor
      const end = f.startTime + f.duration;
      const layout = f.styleAndLayoutStart ? end - f.styleAndLayoutStart : 0;
      words.push("long frame " + ms(f.duration) + " from " + ms(f.startTime - worst.from) + ": " +
        (scripts.length ? scripts.join(", ") : "no script named") + (layout >= 1 ? ", then style, layout and paint " + ms(layout) : ""));
    }
    const tasks = w.tasks.filter(t => over(t.startTime, t.startTime + t.duration));
    if (tasks.length) words.push("long tasks " + tasks.map(t => ms(t.duration)).join(", "));
    if (!w.seen.length) words.push("this browser names no long frames");
    else if (!frames.length && !tasks.length) words.push("no frame or task over 50 ms");
    const work = w.work.filter(x => x.at + x.ms >= worst.from - 20 && x.at <= worst.to)
      .map(x => x.what + (x.ms ? " ran " + ms(x.ms) : "") + " at " + ms(x.at - worst.from));
    words.push(work.length ? "the page: " + work.join(", ") : "the page said nothing of its own");
    return words.join(". ");
  }

  // a page says which of the three it is, once. A second call changes nothing,
  // so a page that starts the reporter twice does not report twice
  window.startReporter = function (name, options = {}) {
    if (page) return;
    page = name;
    // the page's own fetch, taken before anything here wraps it, so a notice
    // that cannot be sent is not also reported as a failed request
    plainFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
    addEventListener("online", sendNotices);
    client = clientOf(navigator.userAgent, navigator.maxTouchPoints);
    windowId = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    if (name === "phone") {
      try {
        incidents = phoneHistory(window.fetch, options.phoneHistory !== false);
        window.phoneHistory = incidents;
      } catch (_) { incidents = null; }
      try { window.inputTrail = inputTrail(options.inputTrail === true); } catch (_) {}
    }
    watchFetch();
    watchFreeze();
    addEventListener("error", function (event) {
      if (!event) return;
      // written down already, with its real words and place, where it was caught (catchEntries)
      if (caughtBefore(event.error)) return;
      // a picture or a script that failed to load fires this too, carrying no
      // message at all; that is not a page error and there is nothing to say
      if (!event.message) return;
      add("error", { message: event.message, file: event.filename,
                     line: event.lineno, col: event.colno, doing: doing });
    });
    if (name === "phone") {
      try { catchEntries(); } catch (_) {}
    }
    addEventListener("unhandledrejection", function (event) {
      const why = event && event.reason;
      const where = frameOf(why);
      add("rejection", {
        message: (why && why.message) || String(why == null ? "a promise was rejected" : why),
        file: where.file, line: where.line, col: where.col,
      });
    });
    // the pair MDN recommends, and not belt and braces on a phone: the phone
    // page is added to the home screen and backgrounded by a swipe, which fires
    // the second and may never fire the first
    addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", function () {
      // a box moving as the page is put away or shown again: its next frame comes
      // after the screen was away, which the first frame back cannot tell (it is no
      // longer hidden then), so the count of its gaps starts afresh (watchMove)
      if (moving) moving.last = 0;
      if (document.hidden) flush();
    });
  };

  // one word for what the page is in the middle of: the poll, the render and the
  // card draw each set it, and a freeze report carries the last one, which is
  // the nearest a timer can come to saying what the thread was blocked on
  window.noteDoing = function (what) {
    doing = cut(what).slice(0, 40);
    if (moving) ran("doing " + plain(doing), performance.now(), 0);
  };

  // this load's window id and its last doing word, for the phone's last breath
  // note, which has to say which window wrote it
  window.reportWho = function () {
    return { window: windowId, doing: doing };
  };

  // what the watchdog and the error listener know right now, for the same note:
  // how late the latest tick ran, the largest lateness in the last minute (both
  // in ms, 0 when the thread was free), and the page's latest error if it has
  // had one. Read from memory; nothing here runs until the note asks
  window.reportPulse = function () {
    const now = performance.now();
    let worst = 0;
    for (const tick of ticks) if (now - tick[0] <= MINUTE && tick[1] > worst) worst = tick[1];
    return { late: ticks.length ? ticks[ticks.length - 1][1] : 0, lateMax: worst,
             error: lastError };
  };

  // What the phone says about its notifications when it opens or comes back:
  // fixed words and flags only, sent at once rather than at page hide, and held
  // (up to a batch) for the next try when the board does not answer. A board
  // that refuses the shape is not asked again with it. A notice made while one
  // request is out goes in the next request as soon as the board has answered.
  function sendNotices() {
    if (!page || noticeBusy || !notices.length || !plainFetch) return;
    noticeBusy = true;
    const sent = notices.slice(0, BATCH);
    let answered = false;
    plainFetch("/clientlog", {
      method: "POST", headers: { "content-type": "application/json" },
      body: batchOf(sent), keepalive: true,
    }).then(function (answer) {
      if (answer.ok || answer.status === 400) { notices.splice(0, sent.length); answered = true; }
    }).catch(function () {}).then(function () {
      noticeBusy = false;
      if (answered) sendNotices();
    });
  }

  window.reportNotice = function (report) {
    if (!page) return;
    if (notices.length >= BATCH) notices.shift();
    notices.push(report);
    sendNotices();
  };

  // what a page reports itself: a render that threw, and anything else a page
  // catches and would otherwise swallow
  window.reportProblem = function (kind, error, extra) {
    const where = frameOf(error);
    const detail: ReportDetail = {
      message: (error && error.message) || String(error == null ? "" : error),
      file: where.file, line: where.line, col: where.col,
    };
    for (const name in (extra || {})) detail[name] = extra![name];
    add(kind, detail);
  };

  // A short lead-up to an incident, not an activity stream. All normal events
  // stay in RAM. Each saved history has its own bounded /clientlog batch, so
  // neither an incident nor a failed upload can crowd out existing errors.
  function phoneHistory(realFetch: HistoryFetch, enabled: boolean): PhoneHistory {
    const ENTRIES = 40, AGE = 60000, BYTES = 12 * 1024;
    const COALESCE = 250, UI_SLOW = 150, REQUEST_SLOW = 2000;
    const COOLDOWN = 30000, SAVES_PER_MINUTE = 4, SAVE_TIMEOUT = 4000;
    const POST_MS = 20000, SPARSE_AGE = 120000, FRAME_WATCH = 5000;
    const TIMING_ENTRIES = 240, TIMING_BYTES = 6144;
    // v7: the live line's entries (beat, stream-open, stream-lost), the
    // schema the board reads them in. The phone's line probe that wrote them is
    // gone and nothing on the page writes them now. Their own lane reaches
    // back further than the rest, so a save after ten minutes on screen still
    // holds the whole time; at most STREAM_ENTRIES, and past that a line that
    // only rang for a change goes first, so the 15 second repeats, the opens
    // and the losses the check reads are kept
    const STREAM_AGE = 900000, STREAM_ENTRIES = 64;
    const streamWords = new Set(["stream-open", "stream-lost"]);
    const timingRows: TimingRow[] = [], scrollWindows: ScrollWindow[] = [];
    const timingJobs = new Set(["board", "json", "list", "reply", "glass"]);
    let timingLost = 0, timingSerial = 0, activeScroll: ScrollWindow | null = null, longObserver: PerformanceObserver | null = null;
    let longTasksSupported = false;
    const STUCK_COOLDOWN = 120000;   // one no-scroll save per card in this long
    const events = new Set(["create", "select", "focus", "send", "operation", "request",
      "render", "stage", "observer", "drawer", "viewport", "lifecycle", "problem", "freeze", "mark",
      "input", "scroll", "frame", "timer", "phase", "poll", "enter", "beat"]);
    const v3Events = new Set(["input", "scroll", "frame", "timer", "phase", "poll"]);
    const reasons = new Set(["manual", "slow-ui", "slow-request", "invariant", "problem", "freeze", "no-scroll"]);
    const numbers: Record<string, number> = { ms: 600000, seq: 1000000000, status: 599, serverMs: 600000,
      rev: 1000000000000, boxes: 10000, vh: 10000, vt: 10000, late: 600000,
      count: 1000000, bytes: 16000000, base: 10000, inner: 10000,
      scale: 1000, keyCode: 255,
      top: 1000000, range: 1000000, view: 10000, lag: 600000, wait: 600000, moved: 1000000,
      down: 600000, edit: 600000, paint: 600000 };
    const flags = new Set(["present", "shown", "title", "titled", "emptyTitle", "editing", "known", "kb", "lifting",
      "editor", "editorReady", "inputReady", "selectedDom", "paneBlank", "loading", "connected", "formatted", "active",
      "changed", "persisted", "shift", "repeat", "composing", "prevented", "draft", "minted",
      "hist", "far", "same", "alt", "ctrl", "meta", "early"]);
    const choices: Record<string, HistoryValue[]> = { phase: ["start", "end"], route: ["/send", "/create", "/m/state"],
      side: ["left", "right"], source: ["settings", "shortcut"],
      action: ["drawer", "card", "response-scroll", "project", "state"],
      part: ["touch", "intent", "touch-end", "handler", "menu-commit", "frame-one", "frame-two",
        "transition", "select", "tickets", "tabs", "blur", "scroll-view", "fetch-headers",
        "json", "apply", "reconcile", "observer", "touch-cancel", "taken", "reply-swap"],
      edge: ["top", "bottom", "middle", "none"], dir: ["up", "down"],
      by: ["drawer", "cardswipe", "focus", "scrim", "curtain", "panel"],
      outcome: ["minted", "applied", "retry", "unsure", "failed"],
      lifecycle: ["start", "hidden", "visible", "pageshow", "pagehide", "online", "offline",
        "stream-open", "stream-lost"],
      why: ["error", "refused", "dead", "hidden", "pagehide"],
      problem: ["error", "rejection", "render", "fetch"],
      stage: ["create-response", "card-insertion", "editor-init", "selected-ready", "title-input"],
      observer: ["loop-limit", "undelivered"], reason: [...reasons],
      step: ["capture", "format", "editor", "handler", "beforeinput", "input"],
      branch: ["seen", "other-key", "composition", "modifier", "send", "shift", "keyboard",
        "repeat", "empty", "held", "row-line", "empty-item", "editor", "no-caret",
        "line-intent", "line-applied"],
      kind: [...kinds],
      key: ["Enter", "Unidentified", "Other"],
      code: ["Enter", "NumpadEnter", "Unidentified", "Other"],
      target: ["textarea", "editor", "other"], focus: ["textarea", "editor", "other", "none"],
      inputType: ["insertLineBreak", "insertParagraph"] };
    // What schema 5 added to response gestures. An older receiver refuses all of
    // it, so a report for one leaves these out (withoutV5).
    const v5Fields = new Set(["top", "range", "view", "edge", "hist", "focus", "lag", "dir",
      "far", "wait", "moved", "same", "prevented", "by"]);
    const v5Parts = new Set<HistoryValue>(["taken", "reply-swap"]);
    // the board read's wait for headers and its download, timed on the phone's link
    const networkParts = new Set(["fetch-headers", "json"]);
    const routineProblems = new Set(["ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications."]);
    const legacyEvents = new Set(["create", "select", "focus", "send", "operation", "request",
      "render", "drawer", "viewport", "lifecycle", "problem", "freeze", "mark"]);
    const v2Events = new Set([...legacyEvents, "stage", "observer"]);
    const oldLifecycles = new Set(["start", "hidden", "visible", "pageshow", "online", "offline"]);
    const legacyFields = new Set(["event", "time", "visible", "online", "resume", "box", "selected", "op",
      "phase", "route", "side", "source", "outcome", "lifecycle", "problem", "reason",
      "ms", "seq", "status", "serverMs", "rev", "boxes", "vh", "vt", "late",
      "present", "shown", "title", "titled", "emptyTitle", "editing", "known", "kb", "lifting"]);
    const v2Fields = new Set([...legacyFields, "stage", "observer", "editor", "editorReady",
      "inputReady", "selectedDom", "paneBlank", "loading", "connected", "formatted", "active"]);
    const boxPattern = /^(?:[mt]?\d+(?:\.\d+)*|q)$/;
    const opPattern = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
    let ring: HistoryEvent[] = [], lost = 0, sparseLost = 0, suppressed = 0, seq = 0, generation = 0;
    const important: HistoryEvent[] = [], work: HistoryEvent[] = [], life: HistoryEvent[] = [], pollBuckets: PollBucket[] = [], observerBuckets: ObserverBucket[] = [], stream: HistoryEvent[] = [];
    // the last KEY_PRESSES key presses in a card's name, each one entry that its steps fill in
    // as they happen (keyStep), and the press whose steps are still arriving
    const KEY_PRESSES = 16, keys: HistoryEvent[] = [];
    let press: { entry: HistoryEvent; start: number; edit: number | null; input: number | null } | null = null;
    const collecting = new Set<HistoryCollection>();   // saves still recording their 20 seconds of recovery
    let worker = "unknown", activeRequest: HistoryToken | null = null;
    const session = windowId;
    let lastResume = -Infinity, lastAuto = -Infinity, attempts: number[] = [];
    const stuck = new Map<string, number>();   // card -> when its last no-scroll save was made
    let viewport: { detail: HistoryFields; time: number } | null = null, viewportTimer: number | null = null, viewportAt = -Infinity, viewportKey = "";
    let held: IncidentReport | null = null, beaconed: IncidentReport | null = null, busy = false, sending: IncidentReport | null = null, inflight: Promise<MarkResult | void> = Promise.resolve();
    let build = "phone-diag-unidentified", schema = 1;
    let lastFrame: number | null = null, frameEpoch = generation, watching = false, watchUntil = -Infinity, watchedRev: number | null = null;
    let modeEpoch = 0, uploadJob: UploadJob | null = null;
    let watchFrames = () => {};   // set once the frame callback exists, below
    const cap = (n: number, max: number) => Math.min(max, Math.max(0, Math.round(n)));
    // Even a broken getter, unavailable clock, or disabled reporter must never
    // escape into a send, focus, navigation or keyboard reconciliation.
    const safe = <A extends unknown[], R, F = undefined>(fn: (...args: A) => R, fallback?: F) => (...args: A): R | F => {
      try { return fn(...args); } catch (_) { return fallback as F; }
    };
    // This switch belongs only to the phone recorder. Ordinary page/error and
    // notification reporting above never consults it. Old callers stay enabled.
    function setEnabled(value: unknown) {
      const next = value === true;
      if (enabled === next) return;
      enabled = next;
      modeEpoch++;
      generation++;
      ring.length = 0;
      timingRows.length = scrollWindows.length = 0;
      timingLost = 0; activeScroll = null;
      configureLongTasks();
      timerWatch();
      for (const lane of [important, work, life, pollBuckets, observerBuckets, stream, keys]) lane.length = 0;
      press = null;
      lost = sparseLost = suppressed = 0;
      activeRequest = viewport = held = beaconed = null;
      clearTimeout(viewportTimer); viewportTimer = null;
      viewportAt = -Infinity; viewportKey = "";
      stuck.clear(); lastAuto = -Infinity;
      lastResume = performance.now(); due = lastResume + 100;
      watching = false; lastFrame = null; watchUntil = -Infinity; watchedRev = null;
      for (const current of collecting) {
        clearTimeout(current.timer);
        current.resolve({ status: "disabled" });
      }
      collecting.clear();
      if (uploadJob) {
        clearTimeout(uploadJob.task); clearTimeout(uploadJob.timeout);
        uploadJob.controller?.abort();
        uploadJob.resolve!({ status: "disabled" });
        uploadJob = null;
      }
      busy = false; sending = null; inflight = Promise.resolve();
      // Keep the attempt budget across toggles; switching cannot bypass it.
      if (enabled) note("lifecycle", { lifecycle: "start" });
    }
    // Compact rows have only fixed words and numbers. The first value is the
    // clock time; capture changes all clock columns to ms from the save marker.
    // No DOM or content enters this lane. It cannot crowd out sparse gestures.
    // start/end: [clock, kind, surface]; step: [set, kind, surface, computed,
    // position, offered, callback]; frame: [callback, kind, surface, offered];
    // job-start/job-end: [clock, kind, surface, job]; longtask: [start, kind,
    // surface, duration]. Clock values keep tenths of a millisecond on save.
    const tenth: (n: number) => number = n => Math.round(n * 10) / 10;
    function timingRow(row: TimingRow) {
      Object.defineProperty(row, "serial", { value: ++timingSerial });
      timingRows.push(row);
      if (timingRows.length > TIMING_ENTRIES) {
        timingRows.shift(); timingLost = cap(timingLost + 1, 1000000000);
      }
    }
    function keyboardScroll(phase: string, surface: string, top: number | undefined, frame: number | undefined, computed: number | undefined, callback: number | undefined) {
      if (!enabled || document.hidden || !["reply", "list"].includes(surface)) return;
      const now = performance.now();
      if (phase === "start") {
        activeScroll = { surface, start: now, end: Infinity, step: now, frame: now, offered: now };
        scrollWindows.push(activeScroll);
        if (scrollWindows.length > 8) scrollWindows.shift();
        timingRow([now, "start", surface]);
        watchFrames();
      } else if (activeScroll && phase === "end") {
        timingRow([now, "end", activeScroll.surface]);
        activeScroll.end = now; activeScroll = null;
      } else if (activeScroll && phase === "step" && [top, frame, computed, callback].every(Number.isFinite)) {
        timingRow([now, "step", surface, computed!, Math.min(1000000, Math.max(0, Math.round(top! * 100) / 100)), frame!, callback!]);
        const gap = now - activeScroll.step;
        activeScroll.step = now;
        if (gap >= 100) automatic("slow-ui");
      }
    }
    function jobStart(name: string): TimingJob | null {
      if (!enabled || !activeScroll || !timingJobs.has(name)) return null;
      const token = { name, surface: activeScroll.surface, epoch: modeEpoch, generation };
      timingRow([performance.now(), "job-start", token.surface, name]);
      return token;
    }
    function jobEnd(token: TimingJob | null) {
      if (!enabled || !token || token.epoch !== modeEpoch || token.generation !== generation) return;
      timingRow([performance.now(), "job-end", token.surface, token.name]);
    }
    function configureLongTasks() {
      try {
        longObserver?.disconnect(); longObserver = null;
        longTasksSupported = typeof PerformanceObserver === "function" &&
          !!PerformanceObserver.supportedEntryTypes?.includes("longtask");
        if (!enabled || !longTasksSupported) return;
        const epoch = modeEpoch;
        longObserver = new PerformanceObserver(safe(list => {
          if (!enabled || epoch !== modeEpoch) return;
          for (const entry of list.getEntries().slice(-TIMING_ENTRIES)) {
            const start = entry.startTime, duration = entry.duration;
            if (!Number.isFinite(start) || !Number.isFinite(duration) || start < 0 || duration < 0) continue;
            const span = scrollWindows.find(w => start < w.end && start + duration > w.start);
            if (span) timingRow([start, "longtask", span.surface, tenth(Math.min(600000, duration))]);
          }
        }));
        // No attribution, script names or URLs are read, and no buffered old tasks.
        longObserver.observe({ type: "longtask", buffered: false });
      } catch (_) {
        try { longObserver?.disconnect(); } catch (_) {}
        longObserver = null; longTasksSupported = false;
      }
    }
    function timingSnapshot(markAt: number, after = 0) {
      const relative: (n: number) => number = n => tenth(Math.max(-SPARSE_AGE, Math.min(POST_MS, n - markAt)));
      return timingRows.filter(row => row[0] >= markAt - SPARSE_AGE && row.serial! > after && row[0] <= markAt + POST_MS)
        .map(row => {
          const out = row.slice() as TimingRow; out[0] = relative(row[0]);
          if (row[1] === "step") for (const i of [3, 5, 6]) out[i] = relative(row[i] as number);
          if (row[1] === "frame") out[3] = relative(row[3] as number);
          return out;
        }).sort((a, b) => a[0] - b[0]);
    }
    function fitTiming(timing: IncidentTiming) {
      while (timing.rows.length > TIMING_ENTRIES || JSON.stringify(timing).length > TIMING_BYTES) {
        // Keep the captured gap through a busy recovery, plus its latest sample.
        const post = timing.rows.findIndex((row, i) => row[0] > 0 && i < timing.rows.length - 1);
        timing.rows.splice(post < 0 ? 0 : post, 1);
        timing.lost = cap(timing.lost + 1, 1000000000);
      }
    }
    function clean(detail?: Record<string, HistoryValue> | null): HistoryFields {
      const out: HistoryFields = {};
      for (const [key, value] of Object.entries(detail || {})) {
        if ((key === "box" || key === "selected") && typeof value === "string" && value.length <= 32 && boxPattern.test(value)) out[key] = value;
        else if (key === "op" && typeof value === "string" && opPattern.test(value)) out.op = value;
        else if (flags.has(key) && typeof value === "boolean") out[key] = value;
        else if (Object.hasOwn(numbers, key) && typeof value === "number" && Number.isFinite(value)) out[key] = cap(value, numbers[key]);
        else if (Object.hasOwn(choices, key) && choices[key].includes(value)) out[key] = value;
      }
      return out;
    }
    function evict(now: number) {
      while (ring.length && (ring.length >= ENTRIES || now - ring[0].time > AGE)) {
        ring.shift(); lost = cap(lost + 1, 1000000000);
      }
    }
    function sparseKeep(entry: HistoryEvent, force = false) {
      if (schema < 3 && entry.event !== "enter") return;
      const event = entry.event;
      if (!force && event === "request" && (entry.phase !== "end" || (entry.ms || 0) < 1000 && (entry.status || 0) < 400)) return;
      if (!force && event === "render" && (entry.phase !== "end" || (entry.ms || 0) < 50)) return;
      if (!force && event === "phase" && entry.action === "state" &&
          (entry.phase !== "end" || (entry.ms || 0) < 50)) return;
      if (event === "viewport") return; // coarse viewport state rides the next action or frame anomaly
      const target = event === "key" ? keys : event === "lifecycle" ? life
        : event === "input" || event === "enter" || event === "scroll" || event === "frame" || event === "timer" || event === "freeze" || event === "mark" ||
          entry.part === "reply-swap" ? important : work;
      target.push(entry);
      const limit = target === important ? 60 : target === work ? 40 : target === keys ? KEY_PRESSES : 8;
      let from = collecting.size ? Infinity : entry.time;
      for (const current of collecting) from = Math.min(from, current.markAt);
      const cutoff = from - SPARSE_AGE;
      while (target.length && (target.length > limit || target[0].time < cutoff)) {
        target.shift(); sparseLost = cap(sparseLost + 1, 1000000000);
      }
    }
    const isStream: (e: HistoryFields) => boolean = e => e.event === "beat" || (e.event === "lifecycle" && streamWords.has(e.lifecycle));
    // The line's entries are kept whatever schema the board has offered so
    // far (the line opens before the first reading says), and only a v7 save
    // carries them
    function streamKeep(entry: HistoryEvent) {
      stream.push(entry);
      let from = entry.time;
      for (const current of collecting) from = Math.min(from, current.markAt);
      while (stream.length && stream[0].time < from - STREAM_AGE) {
        stream.shift(); sparseLost = cap(sparseLost + 1, 1000000000);
      }
      if (stream.length > STREAM_ENTRIES) {
        const rang = stream.findIndex(e => e.event === "beat" && e.changed);
        stream.splice(rang >= 0 ? rang : 0, 1); sparseLost = cap(sparseLost + 1, 1000000000);
      }
    }
    function append(event: string, detail: HistoryFields, time = performance.now()) {
      evict(time);
      const entry = { ...detail, event, time, visible: !document.hidden,
        online: navigator.onLine !== false, resume: generation };
      ring.push(entry);
      sparseKeep(entry);
    }
    function drainViewport() {
      if (viewportTimer !== null) clearTimeout(viewportTimer);
      viewportTimer = null;
      if (!viewport) return;
      const sample = viewport; viewport = null;
      viewportAt = sample.time;
      append("viewport", sample.detail, sample.time);
    }
    function note(event: string, detail?: HistoryFields) {
      if (!enabled) return;
      if (!events.has(event) || (schema < 3 && v3Events.has(event))) return;
      const fields = clean(detail), now = performance.now();
      if (isStream({ ...fields, event })) {
        const entry = { ...fields, event, time: now, visible: !document.hidden,
          online: navigator.onLine !== false, resume: generation };
        streamKeep(entry);
        return;
      }
      if (event === "viewport") {
        const key = [fields.kb, fields.lifting, fields.vh, fields.vt].join("|");
        if (key === viewportKey) return;
        viewportKey = key;
        viewport = { detail: fields, time: now };
        if (now - viewportAt >= COALESCE) drainViewport();
        else if (viewportTimer === null) {
          const wait = Math.max(0, COALESCE - (now - viewportAt));
          viewportTimer = setTimeout(safe(drainViewport), wait);
        }
        return;
      }
      drainViewport();
      append(event, fields, now);
      if (event === "render" && typeof fields.rev === "number" && fields.rev !== watchedRev) {
        watchedRev = fields.rev;
        watchFrames();
      }
      if (event === "operation" && fields.outcome === "failed") automatic("problem");
    }
    function begin(event: string, detail?: HistoryFields | null): HistoryToken | null {
      if (!enabled) return null;
      if (schema < 3 && v3Events.has(event)) return null;
      const token = { event, time: performance.now(), seq: seq = (seq + 1) % 1000000000,
        generation, modeEpoch, visible: !document.hidden, detail: clean(detail) };
      if (schema >= 3 && event === "request" && token.detail.route === "/m/state") activeRequest = token;
      note(event, { ...detail, phase: "start", seq: token.seq });
      return token;
    }
    function pollSummary(time: number, ms: number, serverMs: number | undefined) {
      if (schema < 3) return;
      const start = Math.floor(time / 10000) * 10000;
      let bucket = pollBuckets.at(-1);
      if (!bucket || bucket.time !== start) {
        bucket = { event: "poll", time: start, visible: !document.hidden,
          online: navigator.onLine !== false, resume: generation, count: 0, ms: 0, serverMs: 0 };
        pollBuckets.push(bucket);
      }
      bucket.count++;
      bucket.ms = Math.max(bucket.ms, Math.round(ms));
      bucket.serverMs = Math.max(bucket.serverMs, Math.round(serverMs || 0));
      while (pollBuckets.length > 12) pollBuckets.shift();
    }
    function observerSample(ms: number) {
      if (!enabled) return;
      if (schema < 3) return;
      const time = performance.now(), start = Math.floor(time / 20000) * 20000;
      let bucket = observerBuckets.at(-1);
      if (!bucket || bucket.time !== start) {
        bucket = { event: "phase", part: "observer", time: start,
          visible: !document.hidden, online: navigator.onLine !== false,
          resume: generation, count: 0, ms: 0 };
        observerBuckets.push(bucket);
      }
      bucket.count++;
      bucket.ms = Math.max(bucket.ms, cap(ms, 600000));
      while (observerBuckets.length > 6) observerBuckets.shift();
    }
    // One key press in a card's name, in steps, for the phone to say which was slow if the page
    // stalls there. down is the keydown (its kind and the modifier keys held, never the key, and
    // lag, how long the event waited for the thread); edit the beforeinput and input the input
    // that follow it; the next frame ends it. Each step writes the time since the one before
    // into the press's one entry as it arrives, so a press that stalls shows the steps up to
    // the stall. down is keydown to beforeinput (the keydown handlers and the browser's hand
    // off), edit is beforeinput to input (its handlers and the edit itself) and paint is the
    // last step to the next frame (the input handlers, layout and paint). A key that edits
    // nothing, an arrow, has only down and paint. box is the card, empty while the keys still
    // go to the field that holds the keyboard up before the card exists
    function keyStep(step: string, event?: KeyboardEvent, box = "") {
      if (!enabled || schema < 8) return;
      const now = performance.now();
      if (step === "down") {
        press = null;
        if (!event || ["Shift", "Alt", "Control", "Meta", "CapsLock"].includes(event.key)) return;
        const waited = event.timeStamp > 0 && event.timeStamp <= now ? now - event.timeStamp : 0;
        const entry: HistoryEvent = { ...clean({ kind: keyKind(event.key), lag: waited,
          ...(box ? { box } : { early: true }),
          ...(event.altKey ? { alt: true } : {}), ...(event.ctrlKey ? { ctrl: true } : {}),
          ...(event.metaKey ? { meta: true } : {}), ...(event.shiftKey ? { shift: true } : {}) }),
          event: "key", time: now, visible: !document.hidden, online: navigator.onLine !== false,
          resume: generation };
        const mine = press = { entry, start: now, edit: null, input: null };
        sparseKeep(entry);
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(safe(() => {
          entry.paint = cap(performance.now() - (mine.input ?? mine.edit ?? mine.start), numbers.paint);
        }));
      } else if (press && step === "edit") {
        press.edit = now;
        press.entry.down = cap(now - press.start, numbers.down);
      } else if (press && step === "input") {
        press.input = now;
        if (press.edit !== null) press.entry.edit = cap(now - press.edit, numbers.edit);
      }
    }
    function end(token: HistoryToken | null, detail?: HistoryFields | null, response?: Response | null) {
      if (!enabled || !token || token.modeEpoch !== modeEpoch) return;
      if (activeRequest === token) activeRequest = null;
      const ms = performance.now() - token.time;
      let serverMs;
      try {
        const value = response?.headers?.get("X-Facilitator-Duration-Ms");
        if (value && /^\d{1,6}$/.test(value)) serverMs = Number(value);
      } catch (_) {}
      if (schema >= 3 && token.event === "request" && detail?.route === "/m/state" &&
          detail?.status as number < 400 && ms < 1000) pollSummary(performance.now(), ms, serverMs);
      if (schema >= 3 && ((token.event === "request" && ms >= 1000) ||
          (token.event === "render" && ms >= 50) ||
          (token.event === "phase" && detail?.action === "state" && ms >= 50))) {
        sparseKeep({ ...clean({ ...detail, phase: "start", seq: token.seq }),
          event: token.event, time: token.time, visible: token.visible,
          online: navigator.onLine !== false, resume: token.generation }, true);
      }
      note(token.event, { ...detail, phase: "end", seq: token.seq, ms, serverMs });
      const stable = token.visible && !document.hidden && token.generation === generation;
      // waiting on the network is not a slow screen: these steps stay in the
      // history, and a whole read that is slow still saves as slow-request
      const waited = token.event === "phase" && networkParts.has(token.detail.part);
      if (stable && !waited && ms >= (token.event === "request" ? REQUEST_SLOW : UI_SLOW)) {
        automatic(token.event === "request" ? "slow-request" : "slow-ui");
      }
      if (stable && token.event === "request" && (detail?.status as number >= 400 || detail?.outcome === "retry")) automatic("problem");
      if (stable && detail?.known && (!detail.present || !detail.shown || !detail.title ||
          (detail.titled && !detail.editing && detail.emptyTitle))) automatic("invariant");
    }
    function capture(reason: string, detail?: HistoryFields | null) {
      note("mark", { ...detail, reason });
      const now = ring.at(-1)!.time;
      if (schema >= 3) return captureSparse(reason, now, Date.now());
      let recent = ring.filter(e => now - e.time <= AGE);
      const enterOmitted = recent.some(e => e.event === "enter");
      const permittedEvents = schema === 2 ? v2Events : legacyEvents;
      const permittedFields = schema === 2 ? v2Fields : legacyFields;
      recent = recent.filter(e => permittedEvents.has(e.event) &&
        (e.event !== "lifecycle" || oldLifecycles.has(e.lifecycle))).map(e =>
        Object.fromEntries(Object.entries(e).filter(([key]) => permittedFields.has(key))) as HistoryEvent);
      const report: IncidentReport = { kind: "incident", v: schema, reason, marked: Date.now(),
        box: [...recent].reverse().find(e => e.box)?.box || "",
        lost, suppressed, events: recent.map(({ time, ...e }) => ({ ...e, at: -cap(now - time, AGE) })) };
      if (schema >= 2) report.build = build;
      Object.defineProperty(report, "_enterOmitted", { value: enterOmitted });
      Object.defineProperty(report, "_timingOmitted", { value: timingRows.length > 0 });
      return report;
    }
    function captureSparse(reason: string, markAt: number, marked: number, fallbackMark: IncidentEvent | null = null) {
      const earliest = markAt - SPARSE_AGE;
      let recent = [...important, ...work, ...life, ...pollBuckets, ...observerBuckets,
        ...(schema >= 8 ? keys : [])]
        .filter(e => e.time >= earliest && e.time <= markAt + POST_MS &&
          (e.event !== "mark" || e.time === markAt && e.reason === reason))
        .sort((a, b) => a.time - b.time);
      if (schema >= 7) recent.push(...stream.filter(e => e.time >= markAt - STREAM_AGE && e.time <= markAt + POST_MS));
      if (activeRequest && activeRequest.time >= earliest && activeRequest.time <= markAt)
        recent.push({ ...activeRequest.detail, event: "request", phase: "start", seq: activeRequest.seq,
          time: activeRequest.time, visible: activeRequest.visible,
          online: navigator.onLine !== false, resume: activeRequest.generation });
      // A marker is reserved even when a busy page has filled every other lane.
      const mark = recent.find(e => e.event === "mark" && e.time === markAt);
      if (!mark) {
        const { at: _at, ...saved } = fallbackMark || {};
        recent.push({ event: "mark", reason, time: markAt, visible: !document.hidden,
          online: navigator.onLine !== false, resume: generation, ...saved });
      }
      recent.sort((a, b) => a.time - b.time);
      const enterOmitted = schema < 4 && recent.some(e => e.event === "enter");
      if (schema < 4) recent = recent.filter(e => e.event !== "enter");
      let scrollOmitted = false;
      if (schema < 5) ({ kept: recent, omitted: scrollOmitted } = withoutV5(recent));
      const reach = schema >= 7 ? STREAM_AGE : SPARSE_AGE;
      const report: IncidentReport = { kind: "incident", v: schema, reason, marked,
        box: [...recent].reverse().find(e => e.box)?.box || "", lost: sparseLost, suppressed,
        build, worker, session, events: recent.map(({ time, ...e }) =>
          ({ ...e, at: Math.max(-reach, Math.min(POST_MS, Math.round(time - markAt))) })) };
      if (schema >= 6) {
        report.timing = { lost: timingLost, longtasks: longTasksSupported, rows: timingSnapshot(markAt) };
        fitTiming(report.timing);
      }
      Object.defineProperty(report, "_timingSerial", { value: timingSerial });
      Object.defineProperty(report, "_markAt", { value: markAt });
      Object.defineProperty(report, "_enterOmitted", { value: enterOmitted });
      Object.defineProperty(report, "_scrollOmitted", { value: scrollOmitted });
      Object.defineProperty(report, "_timingOmitted", { value: (schema < 6 && timingRows.length > 0) || (schema < 8 && keys.length > 0) });
      Object.defineProperty(report, "_streamOmitted", { value: schema < 7 && stream.length > 0 });
      // Reserve room for recovery before a busy page can fill the post window.
      fitReport(report, BYTES - 2048, 112);
      return report;
    }
    function finishCollection(initial: IncidentReport): IncidentReport {
      const markAt = initial._markAt!;
      const post = [...important, ...work, ...life, ...pollBuckets, ...observerBuckets,
        ...(initial.v >= 7 ? stream : []), ...(initial.v >= 8 ? keys : [])]
        .filter(e => e.time > markAt && e.time <= markAt + POST_MS && e.event !== "mark");
      if (activeRequest && activeRequest.time > markAt && activeRequest.time <= markAt + POST_MS)
        post.push({ ...activeRequest.detail, event: "request", phase: "start", seq: activeRequest.seq,
          time: activeRequest.time, visible: activeRequest.visible,
          online: navigator.onLine !== false, resume: activeRequest.generation });
      const enterOmitted = initial._enterOmitted || initial.v < 4 && post.some(e => e.event === "enter");
      let savedPost = initial.v < 4 ? post.filter(e => e.event !== "enter") : post;
      let scrollOmitted = !!initial._scrollOmitted;
      if (initial.v < 5) {
        const older = withoutV5(savedPost);
        savedPost = older.kept; scrollOmitted ||= older.omitted;
      }
      const events = [...initial.events, ...savedPost.map(({ time, ...e }) =>
        ({ ...e, at: Math.max(0, Math.min(POST_MS, Math.round(time - markAt))) }))]
        .sort((a, b) => a.at - b.at);
      const report = { ...initial, worker, lost: Math.max(initial.lost, sparseLost), events };
      if (initial.timing) {
        report.timing = { ...initial.timing, lost: Math.max(initial.timing.lost, timingLost),
          rows: [...initial.timing.rows, ...timingSnapshot(markAt, initial._timingSerial)].sort((a, b) => a[0] - b[0]) };
        fitTiming(report.timing);
      }
      Object.defineProperty(report, "_timingOmitted", { value: !!initial._timingOmitted });
      Object.defineProperty(report, "_streamOmitted", { value: !!initial._streamOmitted });
      Object.defineProperty(report, "_markAt", { value: markAt });
      Object.defineProperty(report, "_enterOmitted", { value: enterOmitted });
      Object.defineProperty(report, "_scrollOmitted", { value: scrollOmitted });
      fitReport(report, BYTES, 128);
      return report;
    }
    function fitReport(report: IncidentReport, maxBytes: number, maxEvents: number) {
      let body;
      for (;;) {
        body = batchOf([report]);
        if ((body.length <= maxBytes && report.events.length <= maxEvents) ||
            report.events.length <= 1) return body;
        const lastPost = [...report.events].reverse().find(e => e.at > 0 && e.event !== "mark");
        const essential: (e: IncidentEvent) => boolean = e => ["enter", "key", "input", "scroll", "frame", "timer", "freeze"].includes(e.event) ||
          e.part === "reply-swap";
        let index = -1, rank = Infinity;
        for (let i = 0; i < report.events.length; i++) {
          const e = report.events[i];
          if (e.event === "mark" || e === lastPost) continue;
          const score = e.event === "poll" ? 0
            : e.event === "phase" && e.part === "observer" ? 1
            : e.at > 0 && !essential(e) ? 2
            : e.at <= 0 && !essential(e) ? 3
            : e.at > 0 ? 4 : 5;
          if (score < rank) { rank = score; index = i; }
        }
        if (index < 0) return body;
        report.events.splice(index, 1); report.lost = cap(report.lost + 1, 1000000000);
      }
    }
    function bodyOf(report: IncidentReport) {
      // The fixed enum/ID alphabet is ASCII. This is also the final bound on a
      // retained retry, after any worker identity added during recovery.
      return fitReport(report, BYTES, report.v >= 3 ? 128 : 40);
    }
    // A receiver on schema 7 has no name for a key press's steps; they go
    function compatibleV7(report: IncidentReport): IncidentReport {
      const events = report.events.filter(e => e.event !== "key");
      const older = { ...report, v: 7, events };
      Object.defineProperty(older, "_timingOmitted", { value: events.length < report.events.length || !!report._timingOmitted });
      Object.defineProperty(older, "_enterOmitted", { value: !!report._enterOmitted });
      Object.defineProperty(older, "_scrollOmitted", { value: !!report._scrollOmitted });
      Object.defineProperty(older, "_streamOmitted", { value: !!report._streamOmitted });
      return older;
    }
    // A receiver on schema 6 has no name for the live line's entries; they go,
    // and so do the ones older than its 120 seconds, which only they can be
    function compatibleV6(report: IncidentReport): IncidentReport {
      const events = report.events.filter(e => !isStream(e) && e.at >= -SPARSE_AGE);
      const older = { ...report, v: 6, events };
      Object.defineProperty(older, "_streamOmitted", { value: events.length < report.events.length || !!report._streamOmitted });
      Object.defineProperty(older, "_timingOmitted", { value: !!report._timingOmitted });
      Object.defineProperty(older, "_enterOmitted", { value: !!report._enterOmitted });
      Object.defineProperty(older, "_scrollOmitted", { value: !!report._scrollOmitted });
      return older;
    }
    function compatibleV5(report: IncidentReport): IncidentReport {
      const { timing, ...older } = report;
      older.v = 5;
      Object.defineProperty(older, "_timingOmitted", { value: !!timing?.rows.length || !!report._timingOmitted });
      Object.defineProperty(older, "_enterOmitted", { value: !!report._enterOmitted });
      Object.defineProperty(older, "_scrollOmitted", { value: !!report._scrollOmitted });
      Object.defineProperty(older, "_streamOmitted", { value: !!report._streamOmitted });
      return older;
    }
    function compatibleV3(report: IncidentReport): IncidentReport {
      // A receiver can be rolled back after its last /m/state. Its strict v3
      // validator rejects the new event, so keep the ordinary incident and
      // tell the person that the Enter evidence needs the updated receiver.
      const omitted = report.events.some(e => e.event === "enter");
      const newer = new Set(["base", "inner", "scale", "keyCode", "shift", "repeat",
        "composing", "prevented", "draft", "minted", "step", "branch", "key",
        "code", "target", "focus", "inputType"]);
      const compatible = { ...report, v: 3,
        events: report.events.filter(e => e.event !== "enter").map(e =>
          Object.fromEntries(Object.entries(e).filter(([key]) => !newer.has(key))) as IncidentEvent) };
      Object.defineProperty(compatible, "_enterOmitted", { value: omitted || !!report._enterOmitted });
      Object.defineProperty(compatible, "_scrollOmitted", { value: !!report._scrollOmitted });
      Object.defineProperty(compatible, "_timingOmitted", { value: !!report._timingOmitted });
      Object.defineProperty(compatible, "_streamOmitted", { value: !!report._streamOmitted });
      return compatible;
    }
    // Events as a schema 3 or 4 receiver reads them: the gesture parts it has
    // no name for are left out, a cancelled touch is the touch-end it always
    // was, and an Enter record keeps its own fields.
    function withoutV5<E extends HistoryFields>(list: E[]) {
      let omitted = false;
      const kept: E[] = [];
      for (const e of list) {
        if (e.event === "enter") { kept.push(e); continue; }
        if (v5Parts.has(e.part)) { omitted = true; continue; }
        const out: HistoryFields = {};
        for (const [key, value] of Object.entries(e)) {
          if (v5Fields.has(key)) omitted = true;
          else out[key] = value;
        }
        if (out.part === "touch-cancel") { out.part = "touch-end"; omitted = true; }
        kept.push(out as E);
      }
      return { kept, omitted };
    }
    function compatibleV4(report: IncidentReport): IncidentReport | null {
      // The same rollback one schema later. A no-scroll save has no reason a
      // schema-4 receiver accepts, so it stays held for a retry instead.
      if (report.reason === "no-scroll") return null;
      const { kept, omitted } = withoutV5(report.events);
      const compatible = { ...report, v: 4, events: kept };
      Object.defineProperty(compatible, "_enterOmitted", { value: !!report._enterOmitted });
      Object.defineProperty(compatible, "_scrollOmitted", { value: omitted || !!report._scrollOmitted });
      Object.defineProperty(compatible, "_timingOmitted", { value: !!report._timingOmitted });
      Object.defineProperty(compatible, "_streamOmitted", { value: !!report._streamOmitted });
      return compatible;
    }
    function permit() {
      const now = performance.now();
      attempts = attempts.filter(t => now - t < AGE);
      if (attempts.length >= SAVES_PER_MINUTE) return false;
      attempts.push(now);
      return true;
    }
    // One report goes out at a time. A report asked for while another is going
    // out follows it as soon as it finishes, so a save is never refused for that.
    function upload(report: IncidentReport | null, epoch = modeEpoch): Promise<MarkResult> {
      if (!enabled || epoch !== modeEpoch) return Promise.resolve({ status: "disabled" });
      if (busy) return report === sending ? inflight as Promise<MarkResult> : inflight.then(() => upload(report, epoch));
      if (!report) return Promise.resolve({ status: "failed" });
      if (navigator.onLine === false) return Promise.resolve({ status: "offline" });
      if (!permit()) return Promise.resolve({ status: "limited" });
      busy = true; sending = report;
      const job: UploadJob = { task: null, timeout: null, controller: null, resolve: null };
      uploadJob = job;
      const current = () => enabled && epoch === modeEpoch && uploadJob === job;
      // JSON and transport start on a later task, after the triggering work.
      inflight = new Promise<MarkResult>(resolve => {
        job.resolve = resolve;
        job.task = setTimeout(async () => {
          try {
            if (!current()) { resolve({ status: "disabled" }); return; }
            job.controller = new AbortController();
            job.timeout = setTimeout(() => job.controller!.abort(), SAVE_TIMEOUT);
            let submitted = report;
            let response = await realFetch.call(window, "/clientlog", { method: "POST",
              headers: { "content-type": "application/json" }, body: bodyOf(report),
              signal: job.controller.signal, keepalive: true });
            // A refusal steps down one schema at a time, within the same budget.
            while (current() && response.status === 400 && submitted.v >= 4) {
              const older = submitted.v === 8 ? compatibleV7(submitted)
                : submitted.v === 7 ? compatibleV6(submitted)
                : submitted.v === 6 ? compatibleV5(submitted)
                : submitted.v === 5 ? compatibleV4(submitted) : compatibleV3(submitted);
              if (!older) break;
              // Compatibility writes share the same four-per-minute budget.
              if (!permit()) { resolve({ status: "limited" }); return; }
              submitted = older;
              response = await realFetch.call(window, "/clientlog", { method: "POST",
                headers: { "content-type": "application/json" }, body: bodyOf(submitted),
                signal: job.controller.signal, keepalive: true });
            }
            if (!current()) { resolve({ status: "disabled" }); return; }
            const answer = response.ok ? await response.json() : null;
            if (!current()) { resolve({ status: "disabled" }); return; }
            if (answer?.ok === true && answer.written === 1 && answer.dropped === 0) {
              if (held === report) held = null;
              resolve({ status: submitted._enterOmitted || submitted._scrollOmitted || submitted._timingOmitted ||
                submitted._streamOmitted ? "saved-legacy" : "saved" });
            } else resolve({ status: "failed" });
          } catch (_) { resolve({ status: current() ? "failed" : "disabled" }); }
          finally {
            clearTimeout(job.timeout);
            if (uploadJob === job) { uploadJob = null; busy = false; sending = null; }
          }
        }, 0);
      });
      return inflight as Promise<MarkResult>;
    }
    function automatic(reason: string, detail?: HistoryFields | null) {
      if (!enabled) return false;
      const now = performance.now();
      if (!reasons.has(reason) || document.hidden || busy || collecting.size ||
          (held && held.reason === "manual") || now - lastAuto < COOLDOWN) {
        suppressed = cap(suppressed + 1, 1000000000); return false;
      }
      lastAuto = now;
      const initial = capture(reason, detail);
      if (schema >= 3) collect(initial, false);
      else { held = initial; upload(initial); }
      return true;
    }
    // A swipe on a scrollable response that moved nothing, as the page judged
    // it. The shared cooldown and minute cap still apply, and a card that stays
    // stuck saves once per STUCK_COOLDOWN rather than once per attempt.
    function noScroll(box: unknown) {
      if (!enabled || schema < 5 || typeof box !== "string" || !boxPattern.test(box)) return false;
      const now = performance.now();
      for (const [card, at] of stuck) if (now - at >= STUCK_COOLDOWN) stuck.delete(card);
      if (stuck.has(box)) { suppressed = cap(suppressed + 1, 1000000000); return false; }
      if (!automatic("no-scroll", { box })) return false;
      stuck.set(box, now);
      return true;
    }
    function collect(initial: IncidentReport, manual: boolean) {
      const markAt = initial._markAt!;
      return new Promise<MarkResult>(resolve => {
        const current: HistoryCollection = { initial, markAt, resolve, timer: null, manual };
        collecting.add(current);
        current.timer = setTimeout(() => {
          if (!collecting.delete(current)) return;
          const report = finishCollection(initial);
          held = report;
          upload(report).then(resolve);
        }, POST_MS);
      });
    }
    // A press starts its own marker and its own 20 seconds at once, even while an
    // automatic save is still recording or sending; it goes out when it is ready.
    function mark(source: string, detail?: HistoryFields | null, retry = false): Promise<MarkResult> {
      if (!enabled) return Promise.resolve({ status: "disabled" });
      if (retry && held) return upload(held);
      const report = capture("manual", { ...detail, source });
      if (schema >= 3 && !retry) return collect(report, true);
      held = report;
      return upload(report);
    }
    function lifecycle(value: string, detail: HistoryFields = {}) {
      if (!enabled) return;
      if (value === "visible" || value === "pageshow") beaconed = null;
      if (activeScroll && ["hidden", "visible", "pagehide", "pageshow"].includes(value)) {
        activeScroll.end = performance.now();
        timingRow([activeScroll.end, "end", activeScroll.surface]);
        activeScroll = null;
      }
      generation = cap(generation + 1, 1000000000);
      lastResume = performance.now();
      if (schema >= 3 || value !== "pagehide")
        note("lifecycle", schema >= 3 ? { lifecycle: value, ...detail } : { lifecycle: value });
    }
    document.addEventListener("visibilitychange", safe(() => lifecycle(document.hidden ? "hidden" : "visible")));
    addEventListener("pageshow", safe<[PageTransitionEvent], void>(e => lifecycle("pageshow", { persisted: !!e?.persisted })));
    for (const event of ["pagehide", "online", "offline"]) addEventListener(event, safe(() => lifecycle(event)));
    note("lifecycle", { lifecycle: "start" });
    // Neither callback proves that pixels were presented. Together they show
    // whether script callbacks and frame opportunities stopped around an input.
    // Outside a keyboard hold, frames are watched only for FRAME_WATCH after a
    // touch, a key or a new board reading, so an idle page asks for none. The 100 ms timer
    // below still catches every stall while the page is shown.
    const onFrame = safe((time: number, epoch: number) => {
      if (!enabled || epoch !== modeEpoch) return;
      if (!document.hidden && activeScroll) {
        const now = performance.now();
        timingRow([now, "frame", activeScroll.surface, time]);
        const gap = Math.max(now - activeScroll.frame, time - activeScroll.offered);
        activeScroll.frame = now; activeScroll.offered = time;
        if (gap >= 100) automatic("slow-ui");
      }
      if (!document.hidden && schema >= 3 && lastFrame !== null && frameEpoch === generation) {
        const gap = time - lastFrame;
        if (gap >= 250 && time - lastResume > gap + 100) {
          note("frame", { ms: gap });
          if (gap >= 1000) automatic("freeze");
        }
      }
      frameEpoch = generation;
      if (document.hidden || (!activeScroll && performance.now() >= watchUntil)) { watching = false; lastFrame = null; return; }
      lastFrame = time;
      requestAnimationFrame(time => onFrame(time, epoch));
    });
    watchFrames = safe(() => {
      if (!enabled) return;
      watchUntil = performance.now() + FRAME_WATCH;
      if (watching || (schema < 3 && !activeScroll) || document.hidden || typeof requestAnimationFrame !== "function") return;
      watching = true;
      lastFrame = performance.now();
      frameEpoch = generation;
      const epoch = modeEpoch;
      requestAnimationFrame(time => onFrame(time, epoch));
    });
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel", "pointerdown", "keydown"])
      document.addEventListener(type, watchFrames, { capture: true, passive: true });
    // The 100 ms timer runs only while the recorder is on (the phone's developer
    // mode) and the page is shown: it notes nothing otherwise, so a phone outside
    // developer mode, or put away, is not woken ten times a second for it. Switched
    // on or shown again, it starts afresh, so its first tick measures from then.
    let due = performance.now() + 100, timerTask = 0;
    let hiddenBefore = false;   // the last tick found the page hidden
    const timerTick = safe(() => {
      const now = performance.now(), late = now - due;
      // as the freeze watchdog's: the first tick after a hidden page comes back can
      // run before its show event, and the gap it measures began while it was away
      const away = hiddenBefore || document.hidden;
      hiddenBefore = document.hidden;
      due = now + 100;
      if (enabled && schema >= 3 && !away && late >= 500 && now - lastResume > late + 100) {
        note("timer", { late });
        if (late >= 1000) automatic("freeze");
      }
    });
    function timerWatch() {
      if (!enabled || document.hidden) {
        if (timerTask) clearInterval(timerTask);
        timerTask = 0;
        return;
      }
      if (timerTask) return;
      due = performance.now() + 100; hiddenBefore = false;
      timerTask = setInterval(timerTick, 100);
    }
    document.addEventListener("visibilitychange", safe(timerWatch));
    addEventListener("pageshow", safe(timerWatch));
    timerWatch();
    configureLongTasks();
    return {
      setEnabled: safe(setEnabled),
      keyboardScroll: safe(keyboardScroll), jobStart: safe(jobStart), jobEnd: safe(jobEnd),
      begin: safe(begin), end: safe(end), note: safe(note),
      identity: safe(value => { if (/^[a-z0-9._-]{1,64}$/.test(String(value))) build = String(value); }),
      worker: safe(value => { if (/^[a-z0-9._-]{1,64}$/.test(String(value))) worker = String(value); }),
      version: safe(() => schema, 1),
      observerSample: safe(observerSample),
      key: safe(keyStep),
      // Follow every successful reading. A server rolled back under an open
      // page omits the capability, so that page must return to strict v1 too.
      capability: safe(value => {
        const offered = Number(value);
        schema = offered >= 8 ? 8 : offered >= 7 ? 7 : offered >= 6 ? 6 : offered >= 5 ? 5 : offered >= 4 ? 4 : offered >= 3 ? 3 : offered >= 2 ? 2 : 1;
      }),
      mark: safe(mark, Promise.resolve({ status: "failed" })),
      noScroll: safe(noScroll, false),
      problem: safe((kind: string, message: string) => {
        if (!choices.problem.includes(kind)) return;
        // Browsers may emit these while settling a normal responsive layout.
        // Keep the existing error report, but do not turn every page load into
        // an immediate incident upload.
        if (kind === "error" && routineProblems.has(message)) {
          note("observer", { observer: message.indexOf("undelivered") >= 0 ? "undelivered" : "loop-limit" });
          return;
        }
        note("problem", { problem: kind }); automatic("problem");
      }),
      freeze: safe(late => {
        const continuous = performance.now() - lastResume > late + TICK;
        if (schema >= 3 && !continuous) return;
        note("freeze", { late });
        if (continuous) automatic("freeze");
      }),
      hide: safe(() => {
        if (!enabled) return;
        drainViewport();
        for (const current of [...collecting]) {
          collecting.delete(current); clearTimeout(current.timer);
          const finished = finishCollection(current.initial);
          if (current.manual || held?.reason !== "manual") held = finished;
          current.resolve({ status: "failed" }); // a beacon is never a persistence acknowledgement
        }
        const report = held !== sending ? held : null;
        if (report && report !== beaconed && navigator.sendBeacon && permit()) {
          if (navigator.sendBeacon("/clientlog", new Blob([bodyOf(report)], { type: "application/json" })))
            beaconed = report;
        }
      }),
    };
  }

  // The phone's input trail: a small running record of where the keys went,
  // kept so a freeze the person names by its minute can be traced in the
  // board's client log with nothing for them to do. It holds, in fixed words
  // and numbers only:
  //   key    each key press: its kind (letter, digit, enter, backspace, arrow,
  //          escape or other, never the key itself), the modifier keys held,
  //          and what held the keys (to). Presses alike, to the same place,
  //          each within RUN_GAP of the one before, are one entry with a count
  //          (n) and the time they spanned (ms), so typing stays small and a
  //          stretch where the keys stopped still shows as a gap
  //   focus  the keys moving to a place (to), and blur, leaving one (from)
  //   app    the app gaining or losing the window's focus, hidden or shown
  //   kb     the keyboard's height in px for KB_WATCH after each close, as
  //          [ms since the close, height] each time it changed, and the last
  //   row    the bottom row of buttons hiding, showing or held for other
  //          reasons, with what holds it (why), as m.html's syncDock says
  //   talk   speech to text: what became of a press that may start it (s:
  //          press, tap, moved, cancel, busy, held, unwait, start) and each
  //          step of a listening (go, mic, nomic, listen, end, close), with the
  //          way it was pressed (w: space, finger or clip), ms (since the
  //          press, or since the hold for a step) and a fixed word of what it
  //          was (why: a kind or a state's name), as dictation.js says them;
  //          and a press held as long as a hold that could not talk (refuse,
  //          with why: off, keyboard, caret, title, field or select), as the
  //          phone page says it
  //   send   a send: by the arrow, the bare row around it, Enter or another
  //          way (via), where the keys were at its press (from) and at the send
  //          (to), and whether the arrow's mouse press was refused (md)
  //   back   the reply box taking the keys back after it lost them just after a
  //          send (done): where they had gone (from), ms since the send's press
  //          and whether the on-screen keyboard was up (kb); or the keyboard
  //          going down all the same soon after (lost), ms after the hand-back
  //   media  how a picked photo or video draws, and the sent bubble's player
  //          (card-logic.js mediaTrail): fixed words and bounded numbers only
  //          (see MEDIA_SHAPE), never a name or any content
  // A blur from the reply box also says where the keys went (to); whether one
  // of the page's own calls made it (by: page for a blur, focus for a focus,
  // sel for a move of the selection, none for no call of the page) and, for
  // one, the page function that called it (fn, a name in the page's code or
  // its file and line; a blur through the page's letting go names the call
  // that let go); whether the page was on show (vis) and had the window's
  // focus (win); whether the box was still on the page (on) and shown (sh,
  // taking room and not hidden); the card it belongs to (cd: shown, browsed,
  // off or gone); and ms since the last send's press (sm), the last reading
  // drawn (rm) and the last touch (tm). Such a blur, to nothing, the
  // arrow or the row, and a hand-back send the trail soon after, with the
  // keyboard's readings in, so a busy minute does not push them out.
  // A place is reply (the reply box), send (its arrow), row (the bare row
  // around it), field (anything else on the board that holds the keys), frame
  // (a box page), body or none. No text, no field's contents and no pasted
  // words are ever read.
  //
  // Entries wait in memory, at most ENTRIES of them and none older than AGE;
  // past either the oldest go and are counted (lost). While the app is on
  // screen a batch goes at most once every PERIOD, and only when something was
  // recorded; when the app is put away what is held goes at once by beacon,
  // the one send that survives the page going. A board that refuses the kind
  // (one from before it) is not sent to again on this page load.
  function inputTrail(enabled: boolean): InputTrailMoves {
    const PERIOD = 60000, AGE = 300000, ENTRIES = 150, MEDIA_ENTRIES = 100, BATCH_EVENTS = 120, BYTES = 12 * 1024;
    const RUN_GAP = 2000, KB_WATCH = 3000, KB_STEP = 250, KB_SAMPLES = 16, SENDS_PER_MINUTE = 6;
    const MODS = ["ctrl", "alt", "shift", "meta"];
    // speech to text's steps and the ways it is pressed (talk), the words the board's check takes
    const TALK_STEPS = new Set(["press", "tap", "moved", "cancel", "busy", "held", "unwait", "start",
      "go", "mic", "nomic", "listen", "end", "close", "refuse"]);
    const TALK_WAYS = new Set(["space", "finger", "clip"]);
    let pending: TrailEntry[] = [], lost = 0, n = 0, timer: number | null = null, busy = false, refused = false, sends: number[] = [];
    let isReply: (el: HTMLElement) => boolean = () => false, keyboard: () => number = () => 0, rowWhy = "", watch: TrailWatch | null = null, era = 0;
    let partOf: (el: HTMLElement) => string = () => "";
    let cardOf: (el: Element) => string = () => "";
    let whyOf: () => string = () => "";
    let sinceOf: () => { send: number | null; reading: number | null } = () => ({ send: null, reading: null });
    let inFrame = false;   // the keys went into a box page, which the window hears as its own blur
    let touchAt: number | null = null;   // the last touch on the page (performance.now)
    const SOON = KB_WATCH + 500;   // a close's batch goes once the keyboard's readings after it are in
    const cap = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));

    function modsOf(e: KeyboardEvent) {
      return MODS.filter((_, i) => [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey][i] === true).join("+");
    }
    // where the keys are: the reply box (m.html says which fields are its),
    // a box page's frame, the page itself, or anything else on the board
    function place(el: Element | null) {
      if (!el) return "none";
      if (el === document.body || el === document.documentElement) return "body";
      if (el.tagName === "IFRAME") return "frame";
      try { if (isReply(el as HTMLElement)) return "reply"; } catch (_) {}
      let part = "";
      try { part = partOf(el as HTMLElement); } catch (_) {}
      if (part === "send" || part === "row") return part;
      return "field";
    }
    // the page's own calls that can take the keys out of a field: blur, focus and
    // the selection's moves. while one runs, a blur it makes is the page's (by),
    // and the page function that called it is read off the stack (fn). put on the
    // first time the trail is on, and each one does exactly what it did
    let calling: string | null = null, wrapped = false;
    function wrapCalls() {
      if (wrapped) return;
      wrapped = true;
      const wrap = (proto: object | undefined, names: string[], by: string) => {
        for (const name of names) {
          const own = proto && Object.getOwnPropertyDescriptor(proto, name);
          if (!proto || !own || typeof own.value !== "function") continue;
          const real = own.value as (...args: unknown[]) => unknown;
          const trailCall = function (this: unknown, ...args: unknown[]) {
            const was = calling;
            calling = by;
            try { return real.apply(this, args); } finally { calling = was; }
          };
          Object.defineProperty(proto, name, { ...own, value: trailCall });
        }
      };
      wrap(window.HTMLElement?.prototype, ["blur"], "page");
      wrap(window.SVGElement?.prototype, ["blur"], "page");
      wrap(window.HTMLElement?.prototype, ["focus"], "focus");
      wrap(window.Selection?.prototype, ["addRange", "removeAllRanges", "removeRange", "collapse", "collapseToStart",
        "collapseToEnd", "extend", "setBaseAndExtent", "selectAllChildren", "setPosition", "empty", "modify"], "sel");
    }
    // the first frame of the page's own under the wrapped call: its function's name,
    // or for one with none its file and line. Chromium writes "at name (url:line:col)",
    // WebKit and Gecko "name@url:line:col"; a frame of the browser's own has no line
    function callerOf() {
      let lines: string[] = [];
      try { lines = String(new Error().stack || "").split("\n"); } catch (_) { return ""; }
      const at = lines.findIndex(line => line.includes("trailCall"));
      if (at < 0) return "";
      for (const line of lines.slice(at + 1)) {
        const m = /^\s*at\s+(?:(.*?)\s+\()?([^()\s]*?):(\d+):\d+\)?\s*$/.exec(line) || /^(.*?)@(.*?):(\d+):\d+$/.exec(line);
        if (!m) continue;
        const name = String(m[1] || "").replace(/\s*\[as [^\]]*\]$/, "").split(".").pop()!.replace(/[^A-Za-z0-9_$]/g, "").slice(0, 48);
        if (/^[A-Za-z_$]/.test(name)) return name;
        const file = (String(m[2]).split(/[?#]/)[0].split("/").pop() || "").replace(/\.[A-Za-z]+$/, "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
        return "@" + (file || "page") + ":" + cap(Number(m[3]), 9999999);
      }
      return "";
    }
    // a batch soon, with the keyboard's readings after the close in it; one already
    // asked for soon stands, so a run of blurs does not keep putting it off
    let soonDue = false;
    function soon() {
      if (!enabled || refused || soonDue) return;
      clearTimeout(timer);
      soonDue = true;
      timer = setTimeout(() => { timer = null; soonDue = false; send("period"); }, SOON);
    }
    // the name the page gives a call of its own that is letting go of a field, in the
    // words a function name has; "" for none
    function namedBy() {
      let name = "";
      try { name = String(whyOf() || "").replace(/[^A-Za-z0-9_$]/g, "").slice(0, 48); } catch (_) {}
      return /^[A-Za-z_$]/.test(name) ? name : "";
    }
    // whether a box takes room on the page and is not hidden
    function shownBox(el: Element) {
      try {
        if (!el.isConnected || el.getClientRects().length === 0) return false;
        try { return getComputedStyle(el).visibility !== "hidden"; } catch (_) { return true; }
      } catch (_) { return false; }
    }
    const CARDS = new Set(["shown", "browsed", "off", "gone"]);
    // a blur from the reply box: where the keys went and what made it (the comment above)
    function replyBlur(e: FocusEvent) {
      const to = place(e.relatedTarget as Element | null);
      const entry: TrailInput = { e: "blur", from: "reply", to, by: calling || "none" };
      if (calling) { const fn = (calling === "page" && namedBy()) || callerOf(); if (fn) entry.fn = fn; }
      entry.vis = document.hidden ? 0 : 1;
      let win = false;
      try { win = document.hasFocus() === true; } catch (_) {}
      entry.win = win ? 1 : 0;
      const box = e.target as Element | null;
      entry.on = box && box.isConnected ? 1 : 0;
      entry.sh = box && shownBox(box) ? 1 : 0;
      let card = "";
      try { if (box) card = String(cardOf(box)); } catch (_) {}
      if (CARDS.has(card)) entry.cd = card;
      let ago: { send: number | null; reading: number | null } = { send: null, reading: null };
      try { ago = sinceOf() || ago; } catch (_) {}
      if (typeof ago.send === "number" && ago.send >= 0) entry.sm = cap(ago.send, 600000);
      if (typeof ago.reading === "number" && ago.reading >= 0) entry.rm = cap(ago.reading, 600000);
      if (touchAt !== null) entry.tm = cap(performance.now() - touchAt, 600000);
      add(entry);
      if (to === "none" || to === "body" || to === "send" || to === "row") soon();
    }
    function drop(count: number) { lost = cap(lost + count, 1000000000); }
    function prune(now: number) {
      let old = 0;
      while (old < pending.length && now - pending[old].time > AGE) old++;
      if (old) { pending.splice(0, old); drop(old); }
      // past ENTRIES the oldest that is not a media entry goes first
      while (pending.length > ENTRIES) {
        const other = pending.findIndex(e => e.e !== "media");
        pending.splice(other < 0 ? 0 : other, 1); drop(1);
      }
    }
    function schedule() {
      if (timer !== null || refused || !pending.length || document.hidden) return;
      timer = setTimeout(() => { timer = null; send("period"); }, PERIOD);
    }
    function add(entry: TrailInput) {
      if (!enabled || refused) return;
      const now = Date.now();
      entry.time = now;
      prune(now);
      pending.push(entry as TrailEntry);
      prune(now);
      schedule();
    }
    function key(kind: string, mods: string, to: string) {
      if (!enabled || refused || !kinds.has(kind)) return;
      const last = pending.at(-1), now = Date.now();
      if (last && last.e === "key" && last.k === kind && (last.m || "") === mods && last.to === to &&
          now - (last.until || last.time) <= RUN_GAP && now >= last.time) {
        last.n = cap((last.n || 1) + 1, 1000000);
        last.until = now;
        return;
      }
      const entry: TrailInput = { e: "key", k: kind, to };
      if (mods) entry.m = mods;
      add(entry);
    }
    // the keyboard's height, read on each change of the visual viewport and
    // every KB_STEP for KB_WATCH after a close. A thread that was blocked shows
    // as a reading later than the step it was due at
    function finishWatch() {
      if (!watch) return;
      const w = watch;
      watch = null;
      clearTimeout(w.timer);
      try { window.visualViewport?.removeEventListener("resize", w.read); } catch (_) {}
      w.read(true);
      add(w.entry);
      w.entry.time = w.began;
    }
    function closed() {
      if (!enabled || refused) return;
      finishWatch();
      const began = Date.now(), from = performance.now();
      const entry: TrailInput & { h: [number, number][] } = { e: "kb", h: [] };
      const w: TrailWatch = watch = { entry, began, timer: null, read: null } as unknown as TrailWatch;
      w.read = last => {
        let px = 0;
        try { px = cap(Number(keyboard()) || 0, 10000); } catch (_) {}
        const ms = cap(performance.now() - from, 60000);
        const h = entry.h;
        if (last === true) {
          if (h.length && h.at(-1)![0] === ms) h.at(-1)![1] = px;
          else if (h.length >= KB_SAMPLES) h[KB_SAMPLES - 1] = [ms, px];
          else h.push([ms, px]);
        } else if ((!h.length || h.at(-1)![1] !== px) && h.length < KB_SAMPLES - 1) h.push([ms, px]);
      };
      w.read(false);
      try { window.visualViewport?.addEventListener("resize", w.read, { passive: true }); } catch (_) {}
      const step = () => {
        if (watch !== w) return;
        if (performance.now() - from >= KB_WATCH) { finishWatch(); return; }
        w.read(false);
        w.timer = setTimeout(step, KB_STEP);
      };
      w.timer = setTimeout(step, KB_STEP);
    }
    function row(why: string) {
      if (!enabled || refused) return;
      why = String(why || "");
      if (why === rowWhy) return;
      const was = rowWhy;
      rowWhy = why;
      const entry: TrailInput = { e: "row", s: !why ? "show" : !was ? "hide" : "held" };
      if (why) entry.why = why;
      add(entry);
    }
    // media entries: the draw records of a picked file's square and of the sent
    // bubble's player (card-logic.js mediaTrail). Each field is a fixed word, a
    // boolean or a bounded number, and an entry with a field outside its shape
    // is dropped here: the board refuses a whole batch for one such entry, and a
    // board that refuses the kind is not sent to again on this page load
    const MEDIA_WORDS: Record<string, string[]> = { t: ["video", "image"], how: ["loadeddata", "rvfc", "load"], why: ["size", "draw", "blob", "decode"], sec: ["1", "3", "10"] };
    const MEDIA_MAX: Record<string, number> = { id: 1000000000, b: 10000000000, d: 100000000, ms: 3600000, code: 9, rs: 4 };
    const MEDIA_BOOLS = ["drew", "kept", "p", "ok", "poster", "open", "app", "on"];
    const MEDIA_SHAPE: Record<string, [string[], string[]]> = {
      env: [["os", "saf", "app"], []],
      pick: [["id", "t", "b"], []],
      meta: [["id", "ms"], ["d"]],
      draw: [["id", "ms", "how"], []],
      err: [["id", "ms"], ["code"]],
      press: [["id", "ms", "drew", "kept"], ["rs"]],
      keep: [["id", "ms", "ok", "p"], ["why"]],
      bnew: [["id", "open", "poster"], []],
      bmeta: [["id", "ms"], ["d"]],
      bdraw: [["id", "ms", "how"], []],
      berr: [["id", "ms"], ["code"]],
      brs: [["id", "sec", "rs"], ["poster", "on"]],
    };
    let mediaEnv = false;
    function mediaField(name: string, value: unknown): number | boolean | string | undefined {
      if (name in MEDIA_MAX) return typeof value === "number" && isFinite(value) ? cap(value, MEDIA_MAX[name]) : undefined;
      if (MEDIA_BOOLS.includes(name)) return typeof value === "boolean" ? value : undefined;
      if (name in MEDIA_WORDS) return typeof value === "string" && MEDIA_WORDS[name].includes(value) ? value : undefined;
      if (name === "os" || name === "saf") return typeof value === "string" && /^[0-9_.]{1,12}$/.test(value) ? value : undefined;
      return undefined;
    }
    function mediaEntry(raw: Record<string, unknown>): TrailInput | null {
      const shape = typeof raw.w === "string" ? MEDIA_SHAPE[raw.w] : undefined;
      if (!shape) return null;
      const entry: Record<string, unknown> = { e: "media", w: raw.w };
      for (const name of shape[0]) {
        const v = mediaField(name, raw[name]);
        if (v === undefined) return null;
        entry[name] = v;
      }
      for (const name of shape[1]) {
        if (raw[name] === undefined) continue;
        const v = mediaField(name, raw[name]);
        if (v === undefined) return null;
        entry[name] = v;
      }
      if (raw.w === "keep" && (entry.ok === true) !== (entry.why === undefined)) return null;
      return entry as unknown as TrailInput;
    }
    // the phone's software and whether this page is the installed app, once, ahead of the first media entry
    function mediaWho(): TrailInput | null {
      let agent = "", installed = false;
      try { agent = String(navigator.userAgent || ""); } catch (_) {}
      try {
        installed = (navigator as unknown as { standalone?: boolean }).standalone === true ||
          (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches);
      } catch (_) {}
      const os = /OS (\d+(?:_\d+){0,2})/.exec(agent), saf = /Version\/(\d+(?:\.\d+){0,2})/.exec(agent);
      return mediaEntry({ w: "env", os: os ? os[1] : "0", saf: saf ? saf[1] : "0", app: installed });
    }
    // the media entries wait in their own share of the queue, and a full queue drops the others
    // before them (prune), so a long card cannot push out what answers the question
    function mediaHeld() { let held = 0; for (const e of pending) if (e.e === "media") held++; return held; }
    function media(raw: Record<string, unknown>) {
      if (!enabled || refused) return;
      const entry = mediaEntry(raw);
      if (!entry) return;
      if (mediaHeld() >= MEDIA_ENTRIES - 1) { drop(1); return; }
      if (!mediaEnv) {
        mediaEnv = true;
        const who = mediaWho();
        if (who) add(who);
      }
      add(entry);
    }
    function permit() {
      const now = performance.now();
      sends = sends.filter(t => now - t < 60000);
      if (sends.length >= SENDS_PER_MINUTE) return false;
      sends.push(now);
      return true;
    }
    // the oldest entries that fit in one batch, as the board's line will hold
    // them: each at ms after the batch's start, the phone's clock
    function batch(reason: string) {
      pending.sort((a, b) => a.time - b.time);
      let items = pending.slice(0, BATCH_EVENTS);
      for (;;) {
        const start = items[0].time;
        const report = { kind: "inputtrail", v: 1, n: n + 1, start, lost, reason,
          events: items.map(({ time, until, ...rest }) => {
            const out = { at: cap(time - start, 600000), ...rest };
            if (rest.e === "key" && rest.n! > 1) out.ms = cap(until! - time, 600000);
            return out;
          }) };
        const body = batchOf([report]);
        if (body.length <= BYTES || items.length <= 1) return { items, body, lost };
        items = items.slice(0, Math.ceil(items.length / 2));
      }
    }
    // the entries a batch carries leave the queue as it goes, and the drops it
    // counted with them
    function taken(items: TrailEntry[], lostThen: number) {
      const gone = new Set(items);
      pending = pending.filter(entry => !gone.has(entry));
      lost = Math.max(0, lost - lostThen);
      n = cap(n + 1, 1000000000);
    }
    function send(reason: string) {
      clearTimeout(timer); timer = null; soonDue = false;
      if (!enabled || refused) return;
      if (reason !== "period") finishWatch();
      prune(Date.now());
      if (!pending.length || (reason === "period" && busy) || navigator.onLine === false || !permit()) {
        schedule(); return;
      }
      const { items, body, lost: lostThen } = batch(reason);
      if (reason !== "period") {
        let queued = false;
        try { queued = !!navigator.sendBeacon?.("/clientlog", new Blob([body], { type: "application/json" })); } catch (_) {}
        if (queued) taken(items, lostThen);
        return;
      }
      if (!plainFetch) return;
      busy = true;
      taken(items, lostThen);
      // a batch the board did not take comes back to the queue's front, still
      // under its caps; one it refused as too large is dropped and counted
      const epoch = era;
      const back = () => {
        if (!enabled || refused || epoch !== era) return;
        pending = [...items, ...pending];
        lost = cap(lost + lostThen, 1000000000);
        prune(Date.now());
      };
      plainFetch("/clientlog", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true })
        .then(answer => {
          if (answer.ok) return;
          if (answer.status === 400) { refused = true; pending = []; }
          else if (answer.status === 413) drop(items.length);
          else back();
        }, back)
        .then(() => { busy = false; schedule(); });
    }
    // a send, and the reply box taking the keys back after one (the comment above)
    const VIAS = new Set(["arrow", "row", "enter", "other"]);
    function sent(via: string, from: Element | null | undefined, to: Element | null, refusedPress?: boolean) {
      if (!enabled || refused) return;
      const entry: TrailInput = { e: "send", via: VIAS.has(via) ? via : "other", to: place(to) };
      if (from !== undefined) entry.from = place(from);
      if (typeof refusedPress === "boolean") entry.md = refusedPress ? 1 : 0;
      add(entry);
    }
    function back(state: string, from: Element | null, ms: number, kb?: boolean) {
      if (!enabled || refused || (state !== "done" && state !== "lost")) return;
      const entry: TrailInput = { e: "back", s: state, ms: cap(Number(ms) || 0, 600000) };
      if (state === "done") entry.from = place(from);
      if (typeof kb === "boolean") entry.kb = kb ? 1 : 0;
      add(entry);
      soon();
    }
    function setEnabled(value: unknown) {
      const next = value === true;
      if (next === enabled) return;
      enabled = next;
      if (enabled) wrapCalls();
      era++;
      clearTimeout(timer); timer = null; soonDue = false;
      if (watch) { clearTimeout(watch.timer); try { window.visualViewport?.removeEventListener("resize", watch.read); } catch (_) {} }
      watch = null; pending = []; lost = 0; rowWhy = ""; mediaEnv = false;
      stopReturns();
    }
    const quiet: <E extends Event>(fn: (e: E) => void) => (e: E) => void = fn => function (this: unknown) { try { fn.apply(this, arguments as never); } catch (_) {} };
    addEventListener("keydown", quiet<KeyboardEvent>(e => {
      if (!enabled || !e.isTrusted) return;
      key(keyKind(e.key), modsOf(e), place(document.activeElement));
    }), { capture: true, passive: true });
    document.addEventListener("focusin", quiet<FocusEvent>(e => {
      if (enabled && e.target !== window && e.target !== document) add({ e: "focus", to: place(e.target as Element | null) });
    }), true);
    document.addEventListener("focusout", quiet<FocusEvent>(e => {
      if (!enabled || e.target === window || e.target === document) return;
      const from = place(e.target as Element | null);
      if (from === "reply") replyBlur(e);
      else add({ e: "blur", from });
    }), true);
    document.addEventListener("pointerdown", quiet<PointerEvent>(e => { if (e.isTrusted) touchAt = performance.now(); }),
      { capture: true, passive: true });
    // the window losing its focus to a box page's frame is the keys moving
    // there, not the app losing them, and its focus coming back after is the
    // keys leaving the frame
    addEventListener("blur", quiet(e => {
      if (e.target !== window) return;
      inFrame = place(document.activeElement) === "frame";
      add(inFrame ? { e: "focus", to: "frame" } : { e: "app", s: "blur" });
    }));
    addEventListener("focus", quiet(e => {
      if (e.target !== window) return;
      add(inFrame ? { e: "blur", from: "frame" } : { e: "app", s: "focus" });
      inFrame = false;
    }));
    document.addEventListener("visibilitychange", quiet(() => {
      if (document.hidden) { add({ e: "app", s: "hidden" }); send("hidden"); }
      else { add({ e: "app", s: "shown" }); }
    }));
    addEventListener("pagehide", quiet(() => send("pagehide")));

    // One record per return to the app (appreturn), kept while the trail is,
    // so a return where the keys did nothing until the screen was touched can be
    // told from one where they worked. It holds when the page was shown (start)
    // and how long it had been away, the window's focus event, what
    // document.hasFocus() said as it was shown and RETURN_LATER after, what held
    // the focus as it hid and as it was shown (an element's tag, id and classes,
    // never its text), the first touch and what it landed on (tag and id), and
    // the first key press (never which key), each at ms after the show; one that
    // came between the hide and the show is below zero. The phone's userAgent
    // goes with the first record of a page load. A record goes once all of those
    // are in, or RETURN_WATCH after the show with what came, or by beacon when
    // the app is put away first. A board that refuses the kind is not sent to
    // again on this page load
    const RETURN_WATCH = 120000, RETURN_LATER = 1000, RETURN_BEFORE = 60000, RETURN_AWAY = 2592000000;
    let returnN = 0, returnRefused = false, hiddenAt: number | null = null, hiddenHeld: ReturnPlace | null = null;
    let between: ReturnFirsts = {}, watching: ReturnWatch | null = null;
    const word = (value: unknown, max: number) => String(value ?? "").replace(/[^A-Za-z0-9_-]+/g, "").slice(0, max);
    function placeOf(el: unknown, classes: boolean): ReturnPlace | null {
      const node = el as Element | null;
      if (!node || typeof node.tagName !== "string") return null;
      const out: ReturnPlace = { tag: word(node.tagName.toLowerCase(), 32) || "none", id: word(node.id, 64) };
      if (classes) {
        let names = "";
        try { names = String(node.getAttribute("class") || ""); } catch (_) {}
        out.cls = names.split(/\s+/).map(name => word(name, 64)).filter(Boolean).join(" ").slice(0, 160).trim();
      }
      return out;
    }
    const focused = () => { try { return document.hasFocus() === true; } catch (_) { return false; } };
    const since = (at: number, shown: number) => Math.min(RETURN_WATCH, Math.max(-RETURN_BEFORE, Math.round(at - shown)));
    function finishReturn(reason: string) {
      const w = watching;
      if (!w) return;
      watching = null;
      for (const t of w.timers) clearTimeout(t);
      if (!enabled || returnRefused) return;
      w.record.reason = reason;
      const body = batchOf([w.record]);
      if (reason === "hidden" || reason === "pagehide") {
        try { navigator.sendBeacon?.("/clientlog", new Blob([body], { type: "application/json" })); } catch (_) {}
        return;
      }
      if (!plainFetch || navigator.onLine === false) return;
      plainFetch("/clientlog", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true })
        .then(answer => { if (answer.status === 400) returnRefused = true; }, () => {});
    }
    function settleReturn() {
      const r = watching && watching.record;
      if (r && r.hasFocus1s !== null && r.touch !== null && r.key !== null) finishReturn("done");
    }
    function firstSince(name: "focus" | "touch" | "key", on?: ReturnPlace) {
      if (!enabled || returnRefused) return;
      const now = Date.now();
      if (watching) {
        const r = watching.record;
        if (r[name] !== null) return;
        r[name] = since(now, watching.shown);
        if (on) r.touchOn = on;
        settleReturn();
      } else if (hiddenAt !== null && between[name] === undefined) {
        between[name] = now;
        if (on) between.touchOn = on;
      }
    }
    function wentAway() {
      finishReturn("hidden");
      if (!enabled || returnRefused) return;
      hiddenAt = Date.now();
      hiddenHeld = placeOf(document.activeElement, true);
      between = {};
    }
    function cameBack() {
      if (!enabled || returnRefused || hiddenAt === null) return;
      const now = Date.now(), at = (t?: number) => t === undefined ? null : since(t, now);
      returnN = cap(returnN + 1, 1000000000);
      const record: AppReturnRecord = { kind: "appreturn", v: 1, n: returnN, start: now, away: cap(now - hiddenAt, RETURN_AWAY),
        reason: "", hide: hiddenHeld, show: placeOf(document.activeElement, true), focus: at(between.focus),
        hasFocus: focused(), hasFocus1s: null, touch: at(between.touch), touchOn: between.touchOn || null, key: at(between.key) };
      const agent = String(navigator.userAgent || "").replace(/[^A-Za-z0-9 ._/;:,()+-]+/g, "").slice(0, 300);
      if (returnN === 1 && agent) record.ua = agent;
      hiddenAt = null; hiddenHeld = null; between = {};
      const w: ReturnWatch = watching = { shown: now, record, timers: [] };
      w.timers.push(setTimeout(() => { if (watching !== w) return; record.hasFocus1s = focused(); settleReturn(); }, RETURN_LATER));
      w.timers.push(setTimeout(() => { if (watching === w) finishReturn("timeout"); }, RETURN_WATCH));
    }
    function stopReturns() {
      if (watching) for (const t of watching.timers) clearTimeout(t);
      watching = null; hiddenAt = null; hiddenHeld = null; between = {};
    }
    addEventListener("focus", quiet(e => { if (e.target === window) firstSince("focus"); }));
    addEventListener("keydown", quiet<KeyboardEvent>(e => { if (e.isTrusted) firstSince("key"); }), { capture: true, passive: true });
    document.addEventListener("touchstart", quiet<TouchEvent>(e => {
      if (e.isTrusted) firstSince("touch", placeOf(e.target, false) || { tag: "none", id: "" });
    }), { capture: true, passive: true });
    document.addEventListener("visibilitychange", quiet(() => { if (document.hidden) wentAway(); else cameBack(); }));
    addEventListener("pagehide", quiet(() => finishReturn("pagehide")));
    if (enabled) wrapCalls();
    const safely = <A extends unknown[], R>(fn: (...args: A) => R, fallback?: R) => (...args: A): R | undefined => { try { return fn(...args); } catch (_) { return fallback; } };
    return {
      setEnabled: safely(setEnabled),
      // m.html's own knowledge: which fields are the reply box, and the
      // keyboard's height as its viewport reading has it
      configure: safely(hooks => {
        if (typeof hooks?.reply === "function") isReply = hooks.reply;
        if (typeof hooks?.keyboard === "function") keyboard = hooks.keyboard;
        if (typeof hooks?.part === "function") partOf = hooks.part;
        if (typeof hooks?.since === "function") sinceOf = hooks.since;
        if (typeof hooks?.card === "function") cardOf = hooks.card;
        if (typeof hooks?.why === "function") whyOf = hooks.why;
      }),
      closed: safely(closed),
      row: safely(row),
      // a step of speech to text (dictation.js, the page's trail): only the steps and ways known
      // here and a why of the shape the board takes, so no entry can cost the batch it is in
      talk: safely((s: string, way?: string, ms?: number, why?: string) => {
        if (!enabled || refused || !TALK_STEPS.has(s)) return;
        const entry: TrailInput = { e: "talk", s };
        if (way && TALK_WAYS.has(way)) entry.w = way;
        if (typeof ms === "number" && Number.isFinite(ms)) entry.ms = cap(ms, 600000);
        if (typeof why === "string" && /^[a-z-]{1,24}$/.test(why)) entry.why = why;
        add(entry);
      }),
      send: safely(sent),
      back: safely(back),
      media: safely(media),
      // whether the trail is on and takes entries: the draw records start nothing when it is not
      on: safely(() => enabled && !refused, false),
      // a key typed in a box page, which the board never hears: its kind and
      // modifier keys as the page said them (MagicBox.pageDoc)
      frameKey: safely((kind: string, mods?: string) => {
        const held = String(mods || "").split("+").filter(Boolean);
        if (held.some((m, i) => MODS.indexOf(m) < 0 || (i && MODS.indexOf(m) <= MODS.indexOf(held[i - 1])))) return;
        key(kind, held.join("+"), "frame");
      }),
    };
  }
})();
