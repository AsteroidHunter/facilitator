// the downloaded app updating itself, a release build only. the board's own look decides
// (server.py, the update): one setting, its back-off and its Remind me later govern both,
// and the app has no clock of its own. so the app asks its board, once the board is ready
// and then every minute (GET /update, with the agent key the board's lock asks for),
// whether a newer version than its own was found, and where the update file is. when one
// was, electron's updater (Squirrel.Mac) is pointed at that file, in its json form, and
// asked to check, with no question first: it downloads the update by itself and checks
// that it is signed as the running app is (its designated requirement, so the same app
// ID and the same team). each step is told to the board (POST /update/app), which shows
// the pop-up's ready line or error line and answers facilitator update. nothing here ever
// quits the app on its own: a downloaded update is applied the next time the person
// quits and opens Facilitator, so an agent's turn is never cut short by an update. only
// the person's Restart now on the "Update ready" pop-up asks the updater to restart the
// app (restartPlan, install), after the quit it starts is done (update-restart.js).
// the updater is pointed only at the release feed's own address for this chip, and in a
// test run only at a loopback address the test names (pure/app-update.js, feedToUse).
// while the board is down (its start failed, also before its helper ran: setBoardDown), the board has no word to ask for: the updater is
// pointed at the release feed's own address the app carries, unless the board's updates-off setting, read from
// its folder, says off, and Squirrel compares the versions itself; one updater serves both, so a board that
// starts again goes on with the same loop and the same feed
// the person's Check for Updates (the app menu, and Settings through the app's bridge) is
// the one thing that does not wait for the minute: the board looks at once (POST
// /update/look, the call `facilitator update` makes too), the board is asked about the
// look's find straight away, and what came of it is one line (checkNow)
const { nextStep, reportDue, feedToUse, bundledFeed, bundledStep, restartPlan, checkResult }: import("./pure/app-update").Api = require("./pure/app-update");

const POLL_MS = 60 * 1000;
const RECHECK_MS = 60 * 60 * 1000;   // a check while the board is down, again after this long
const ASK_MS = 3000;     // one request to the board
const LOOK_MS = 40 * 1000;   // the board's look at once: its read of the update file alone waits 20 seconds

class AppUpdate {
  declare updater: UpdaterLike;
  declare appVersion: string;
  declare expected: string | null;
  declare testRun: boolean;
  declare named: string;
  declare origin: () => string | null;
  declare headers: () => Record<string, string>;
  declare log: Logger;
  declare everyMs: number;
  declare fetch: typeof fetch;
  declare state: UpdaterState;
  declare timer: NodeJS.Timeout | null;
  declare asking: boolean;
  declare refusedSaid: boolean;
  declare down: boolean;
  declare updatesOff: () => boolean;
  declare now: () => number;
  declare recheckMs: number;
  declare askedAt: number | null;

  constructor({ updater, appVersion, expected, testRun, named, origin, headers, log, everyMs = POLL_MS, fetch: fetcher = fetch,
                updatesOff = () => false, now = Date.now, recheckMs = RECHECK_MS }: AppUpdateOptions) {
    Object.assign(this, { updater, appVersion, expected, testRun, named, origin, headers, log, everyMs, fetch: fetcher,
                          updatesOff, now, recheckMs });
    this.down = false;
    this.askedAt = null;
    this.state = { state: "idle", version: null, tried: null };
    this.timer = null;
    this.asking = false;
    this.refusedSaid = false;
  }

  // the updater's events, and the board asked now and every everyMs. once only
  start() {
    if (this.timer) return;
    const u = this.updater;
    u.on("update-available", () => this.moved("downloading"));
    u.on("update-not-available", () => this.moved("current"));
    // the update is ready for the next start; the app goes on as it is
    u.on("update-downloaded", () => this.moved("downloaded"));
    u.on("error", error => this.moved("failed", error && error.message ? String(error.message).slice(0, 300) : "unknown"));
    this.timer = setInterval(() => { this.poll().catch(() => {}); }, this.everyMs);
    this.poll().catch(() => {});
  }

  // the board is down (its start failed) or back (ready): while down the updater asks no board. back, the board
  // is asked at once, as at its first ready
  setBoardDown(down: boolean) {
    const was = this.down;
    this.down = down;
    if (was && !down && this.timer) this.poll().catch(() => {});
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  // the updater has moved on: noted, logged and told to the board
  moved(state: UpdaterState["state"], detail?: string) {
    if (this.state.state === "idle") return;
    this.state = { ...this.state, state };
    if (state === "failed") this.log({ kind: "update", event: "failed", version: this.state.version, detail, level: "error" });
    else this.log({ kind: "update", event: state, version: this.state.version });
    this.report().catch(() => {});
  }

  // one look at what the board found, and the updater asked to check when that is due.
  // a board that does not answer, or answers no app layout, is asked again next time
  async poll() {
    if (this.down) return this.pollBundled();
    const origin = this.origin();
    if (this.asking || !origin) return;
    this.asking = true;
    let answer: UncheckedJson | null = null;
    try {
      const got = await this.fetch(origin + "/update", { headers: this.headers(), signal: AbortSignal.timeout(ASK_MS) });
      answer = got.ok ? await got.json() as UncheckedJson : null;
    } catch (e) {
      answer = null;
    } finally {
      this.asking = false;
    }
    if (!answer) return;
    if (reportDue(answer, this.state)) await this.report().catch(() => {});
    const feed = feedToUse(answer.feed, this.expected, this.testRun, this.named);
    if (!feed && answer.app === true && typeof answer.latest === "string" && !this.refusedSaid) {
      this.refusedSaid = true;
      this.log({ kind: "update", event: "feed-refused", level: "error" });
    }
    const step = nextStep(answer, this.state, this.appVersion, feed);
    if (step.do === "check") this.check(feed!, step.version, step.key);
  }

  // the board is down: Squirrel is pointed at the address the app carries and asked, once at the start and again
  // every recheckMs, unless the updates-off setting says off (read each time, so a change is seen)
  pollBundled() {
    if (this.updatesOff()) return;
    const feed = bundledFeed(this.expected, this.testRun, this.named);
    if (!feed) {
      if (!this.refusedSaid) {
        this.refusedSaid = true;
        this.log({ kind: "update", event: "feed-refused", level: "error" });
      }
      return;
    }
    const at = this.now();
    if (bundledStep(this.state, at, this.askedAt, this.recheckMs).do !== "check") return;
    this.askedAt = at;
    this.check(feed, null, "bundled@" + at);
  }

  // Check for Updates: the board looks now, and a newer version it found goes the way any other does
  // (poll: the updater asked, the download told to the board, the "Update ready" box once it is there),
  // with no wait for the next minute. the answer is a line: failed when the board did not answer, was not
  // reached, or its look failed, or one of what was found and how far the download stands. it asks the
  // person nothing, and nothing here quits the app
  async checkNow(): Promise<CheckResult> {
    const origin = this.origin();
    let answer: UncheckedJson | null = null;
    if (origin) {
      try {
        const got = await this.fetch(origin + "/update/look", { method: "POST", headers: this.headers(), body: "",
                                                                signal: AbortSignal.timeout(LOOK_MS) });
        answer = got.ok ? await got.json() as UncheckedJson : null;
      } catch (e) {
        answer = null;
      }
    }
    if (answer && answer.outcome === "ok" && typeof answer.latest === "string") await this.poll().catch(() => {});
    const result = checkResult(answer, this.state, this.appVersion);
    this.log({ kind: "update", event: "look", found: result.kind, version: result.latest });
    return result;
  }

  // Squirrel.Mac pointed at the update file and asked; it downloads by itself
  check(feed: string, version: string | null, key: string) {
    this.state = { state: "checking", version, tried: key };
    this.log({ kind: "update", event: "check", version });
    try {
      this.updater.setFeedURL({ url: feed, serverType: "json" });
      this.updater.checkForUpdates();
    } catch (error) {
      this.moved("failed", error instanceof Error ? error.message.slice(0, 300) : String(error));
      return;
    }
    this.report().catch(() => {});
  }

  // Restart now: whether to go ahead (an update is downloaded)
  restartPlan() {
    return restartPlan(this.state);
  }

  // the updater restarts the app onto the version it downloaded: the caller has quit everything
  // (the quit's questions answered, the board and agents ended) and calls this in place of the
  // last app.quit(), which the updater makes itself once its windows are closed
  install() {
    this.log({ kind: "update", event: "restart", version: this.state.version });
    this.updater.quitAndInstall();
  }

  // where the updater stands, told to the board
  async report() {
    const origin = this.origin();
    if (this.down || !origin || this.state.state === "idle" || !this.state.version) return;
    const query = new URLSearchParams({ state: this.state.state, version: this.state.version });
    await this.fetch(origin + "/update/app?" + query, { method: "POST", headers: this.headers(), body: "",
                                                        signal: AbortSignal.timeout(ASK_MS) });
  }
}

module.exports = { AppUpdate, POLL_MS } satisfies Api;
export type Api = { AppUpdate: typeof AppUpdate; POLL_MS: typeof POLL_MS };
