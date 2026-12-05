// the page's own question before it is left with unsaved file work (app/index.html,
// its beforeunload). chrome asks "Leave site?"; electron, with nobody to ask, keeps
// the page silently, which cancels a reload, a load of another address and the
// window's close at quit. the event is answered inside its handler or not at all, so
// the question is a sheet that holds the main process until it is answered, as
// chrome's holds its tab. a test run never shows it: it takes the next answer queued
// through its test channel, and with none queued it stays. a quit a signal asked for
// leaves without asking. the log line says the answer and why, never a word of the file
const { dialog }: typeof import("electron") = require("electron");

const QUESTION: Electron.MessageBoxSyncOptions = {
  type: "warning",
  message: "Leave site?",
  detail: "Changes you made may not be saved.",
  buttons: ["Leave", "Cancel"],
  defaultId: 1,
  cancelId: 1,
  noLink: true,
};

class LeaveQuestion {
  declare win: Electron.BrowserWindow;
  declare log: Logger;
  declare answers: string[] | null;
  declare present: () => void;
  declare why: () => string;
  declare ask: () => boolean;
  declare count: number;
  declare last: { why: string; answer: string; asked: boolean; t: number } | null;
  // answers: a test run's queue of "leave" and "stay", else null; present(): puts the
  // window up before a sheet; why(): reload, navigate or quit; ask(): false when this
  // quit asks nothing (a signal)
  constructor(win: Electron.BrowserWindow, { log, answers = null, present = () => {}, why = () => "reload", ask = () => true }: LeaveQuestionOptions) {
    Object.assign(this, { win, log, answers, present, why, ask });
    this.count = 0;
    this.last = null;
  }

  wire(wc: Electron.WebContents) {
    wc.on("will-prevent-unload", event => { if (this.answer()) event.preventDefault(); });
  }

  // true to leave the page
  answer() {
    const why = this.why();
    const asked = why !== "quit" || this.ask();
    let leave;
    if (!asked) {
      leave = true;
    } else if (this.answers) {
      leave = this.answers.length ? this.answers.shift() === "leave" : false;
    } else {
      // a window see-through while it leaves full screen to close (board-window.js) is put up as a hidden one is
      if (!this.win.isDestroyed() && (!this.win.isVisible() || this.win.getOpacity() < 1)) this.present();
      leave = this.win.isDestroyed() ? dialog.showMessageBoxSync(QUESTION) === 0
                                     : dialog.showMessageBoxSync(this.win, QUESTION) === 0;
    }
    this.count += 1;
    this.last = { why, answer: leave ? "leave" : "stay", asked, t: Date.now() };
    this.log({ kind: "leave", answer: this.last.answer, why, asked: asked ? undefined : false });
    return leave;
  }
}

module.exports = { LeaveQuestion, QUESTION } satisfies Api;
export type Api = { LeaveQuestion: typeof LeaveQuestion; QUESTION: typeof QUESTION };
