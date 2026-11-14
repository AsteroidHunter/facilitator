// Restart now on the downloaded app's "Update ready" pop-up: the board's page asks the app
// (board/board-preload.js, main.js), and the app quits as Quit does, then lets the updater
// restart it onto the downloaded version (app-update.js, install). what Restart now adds to a
// Quit is only this: Quit's own agents question ("Quit Facilitator?") is asked when anything
// runs now, by the board's own word, and skipped when nothing does, since the pop-up came up at
// a quiet moment; every other question of the quit (a terminal with a job running, unsaved file
// work) is asked as always. Quit goes on, and the app is restarted once the quit is done;
// Cancel keeps everything as it was, and the person's press is answered "kept". nothing here
// restarts the app by itself
class UpdateRestart {
  declare update: () => UpdateRestartUpdate | null;
  declare running: () => boolean;
  declare startQuit: (skipAgents: boolean) => void;
  declare log: Logger;
  declare waiting: ((answer: string) => void) | null;
  declare going: boolean;

  // update(): the app's update now, or null; running(): the app is running as usual, no quit
  // under way; startQuit(skipAgents): starts the app's own Quit, with its agents question
  // skipped or left to ask
  constructor({ update, running, startQuit, log }: UpdateRestartOptions) {
    Object.assign(this, { update, running, startQuit, log });
    this.waiting = null;
    this.going = false;
  }

  // the person's press: "kept" (a Cancel, or a quit already going on or asking), "none" (no download
  // is held), and nothing at all once the app quits and restarts
  async request(): Promise<string> {
    const update = this.update();
    if (!update) return "none";
    if (this.going || !this.running()) return "kept";
    this.going = true;
    let plan: { go: boolean; ask: boolean };
    try {
      plan = await update.restartPlan();
    } catch (e) {
      plan = { go: false, ask: false };
    }
    if (!plan.go) {
      this.going = false;
      return "none";
    }
    this.log({ kind: "update", event: "restart-asked", asked: plan.ask });
    return new Promise<string>(done => {
      this.waiting = done;
      this.startQuit(!plan.ask);
    });
  }

  // the quit was taken back: nothing ended, and the next press starts again
  kept() {
    const done = this.waiting;
    this.waiting = null;
    this.going = false;
    if (done) done("kept");
  }

  // the quit is done: true when the updater restarted the app, so the caller quits no more by itself;
  // false for a quit nobody asked a restart for, or an updater that could not
  finish(): boolean {
    if (!this.going) return false;
    this.going = false;
    this.waiting = null;
    const update = this.update();
    if (!update) return false;
    try {
      update.install();
      return true;
    } catch (error) {
      this.log({ kind: "update", event: "restart-failed", detail: error instanceof Error ? error.message.slice(0, 300) : "unknown", level: "error" });
      return false;
    }
  }
}

module.exports = { UpdateRestart } satisfies Api;
export type Api = { UpdateRestart: typeof UpdateRestart };
