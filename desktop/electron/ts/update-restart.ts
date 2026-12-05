// Restart now on the downloaded app's "Update ready" pop-up: the board's page asks the app
// (board/board-preload.js, main.js), and the app quits as Quit does, then lets the updater
// restart it onto the downloaded version (app-update.js, install). the quit it starts is of its
// own kind (update, pure/quit-order.js): it asks every question of the quit but the agents one (a
// terminal with a job running, unsaved file work) and, as a restart for a new copy of the app
// does, leaves the board, the operator and the agents it keeps running, since an agent is no
// longer lost with the app. Quit goes on, and the app is restarted once the quit is done;
// Cancel keeps everything as it was, and the person's press is answered "kept". nothing here
// restarts the app by itself
class UpdateRestart {
  declare update: () => UpdateRestartUpdate | null;
  declare running: () => boolean;
  declare startQuit: () => void;
  declare log: Logger;
  declare waiting: ((answer: string) => void) | null;
  declare going: boolean;

  // update(): the app's update now, or null; running(): the app is running as usual, no quit
  // under way; startQuit(): starts the quit of the update's own kind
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
    let plan: { go: boolean };
    try {
      plan = update.restartPlan();
    } catch (e) {
      plan = { go: false };
    }
    if (!plan.go) {
      this.going = false;
      return "none";
    }
    this.log({ kind: "update", event: "restart-asked" });
    return new Promise<string>(done => {
      this.waiting = done;
      this.startQuit();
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
