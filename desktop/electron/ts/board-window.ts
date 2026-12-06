// the board window (root S7): its first place and its restored one, the floor, full
// screen and the one refit after it, zoom, closing that hides the window and keeps
// the page, reopening, and the small state file in the profile. in a background
// test run the window is shown without making the app the active one, and never
// goes full screen, which would move the Mac to a space of its own
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { BrowserWindow, screen }: typeof import("electron") = require("electron");
const { boardWindowOptions }: import("./pure/window-options").Api = require("./pure/window-options");
const { parseState, serializeState, chooseBounds }: import("./pure/window-state").Api = require("./pure/window-state");
const { floorFor, insideWorkArea }: import("./pure/floor").Api = require("./pure/floor");
const { zoomStep }: import("./pure/zoom").Api = require("./pure/zoom");

// the page's navigator.share, which electron leaves out (share.js)
const PRELOAD = path.join(__dirname, "board", "board-preload.js");
const REFIT_CAP_MS = 1200;     // the page's own cap for a full-screen settle (app/index.html)
const HIDE_FROM_FULL_MS = 2000;
const FRAME_MS = 16;           // one frame at 60 Hz
// after leave-full-screen with no show event, the window counts as back this long after the event: a
// window that ends the exit covered by another one gets no show. on a real Mac the show came 20 to 45 ms
// after the event, and macOS's own last step 11 ms after it in the system log of the failed close
const BACK_WITHOUT_SHOW_MS = 300;

// electron never flips (display-mode: fullscreen), so the page's own settle
// (app/index.html, its native full screen refit) never arms; the page's
// fullscreenchange listener is told once, when the renderer has the final height
function refitScript(wantHeight: number): string {
  return `new Promise(done => {
    const t0 = performance.now();
    (function wait() {
      if (Math.abs(innerHeight - ${JSON.stringify(wantHeight)}) <= 1 || performance.now() - t0 > ${REFIT_CAP_MS}) {
        window.dispatchEvent(new Event("fullscreenchange"));
        done({ innerHeight, dm: matchMedia("(display-mode: fullscreen)").matches });
      } else setTimeout(wait, 16);
    })();
  })`;
}

class BoardWindow {
  declare stateFile: string;
  declare title: string;
  declare origin: () => string | null;
  declare log: Logger;
  declare onFullScreenChange: (entered: boolean) => void;
  declare onReopen: () => void;
  declare firstFullScreen: boolean;
  declare background: boolean;
  declare quietFirst: boolean;
  declare win: Electron.BrowserWindow | null;
  declare frame: Size;
  declare floor: { content: Size; window: Size } | null;
  declare hiddenByClose: boolean;
  declare reenterFullScreen: boolean;
  declare leaving: boolean;
  declare fullScreenNow: boolean;
  declare leftAt: number;
  declare backSinceLeave: boolean;
  declare htmlFullScreen: boolean;
  declare allowClose: boolean;
  declare startFullScreen: boolean;
  declare restored: boolean;
  declare saveTimer: NodeJS.Timeout | null;
  declare floorTimer: NodeJS.Timeout | null;
  // firstFullScreen: the board's app_fullscreen, for a launch with no saved place;
  // background: a test run's window, shown without activating the app; startHidden:
  // a launch macOS made at login, whose window is made and loaded but counts as
  // closed, so a Dock click, open -a or the menu bar item shows it; quietFirst: a copy
  // opened in place of one that closed for it, whose first showing neither activates
  // the app nor goes full screen
  constructor({ stateFile, title, origin, log, onFullScreenChange, onReopen, firstFullScreen = false,
                background = false, startHidden = false, quietFirst = false }: BoardWindowOptions) {
    Object.assign(this, { stateFile, title, origin, log, onFullScreenChange, onReopen, firstFullScreen, background,
                          quietFirst });
    this.win = null;
    this.frame = { w: 0, h: 28 };
    this.floor = null;
    this.hiddenByClose = startHidden;
    this.reenterFullScreen = false;
    this.leaving = false;
    this.fullScreenNow = false;
    this.leftAt = 0;
    this.backSinceLeave = false;
    this.htmlFullScreen = false;
    this.allowClose = false;
    this.startFullScreen = false;
    this.saveTimer = null;
    this.floorTimer = null;
  }

  create() {
    let saved = null;
    try { saved = parseState(fs.readFileSync(this.stateFile, "utf8")); } catch (e) { saved = null; }
    const workAreas = screen.getAllDisplays().map(d => d.workArea);
    const pointer = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const choice = chooseBounds(saved, workAreas, pointer, this.firstFullScreen);
    const win = new BrowserWindow(boardWindowOptions(choice.bounds, this.title, PRELOAD));
    this.win = win;
    this.startFullScreen = choice.fullScreen;
    this.restored = choice.restored;
    // a committed blank page on the paper colour, under the status view, until the
    // board loads: a window left on its initial empty document never finishes a
    // navigation, and a test driver waits for one on every page it attaches to
    win.loadURL("about:blank").catch(() => {});
    this.applyFloor("created");

    win.on("close", event => {
      if (this.allowClose) return;   // quit closes the window for real (root S12)
      event.preventDefault();
      this.hide();
    });
    win.on("resized", () => this.saveSoon(0));
    win.on("moved", () => {
      this.saveSoon(500);
      clearTimeout(this.floorTimer);
      this.floorTimer = setTimeout(() => this.applyFloor("moved"), 200);
    });
    // the page counts a minute only while it is in front, and in this window the terminal panel, a view of
    // its own, can hold the keys while the window is the one in front: the page is told the window's focus
    // as it changes and again after each load (preload: board-preload.js)
    win.on("focus", () => this.tellFocus(true));
    win.on("blur", () => this.tellFocus(false));
    win.webContents.on("did-finish-load", () => this.tellFocus(win.isFocused()));
    win.webContents.on("did-finish-load", () => this.tellFullScreen(this.fullScreenNow));
    // the window keeps no page behind the one showing, so that Back (a mouse button, a swipe, the page's
    // own history.back()) can never take it to the empty page it loads first: cleared as each page
    // commits, a reload and the board's move to another address included
    win.webContents.on("did-navigate", () => win.webContents.navigationHistory.clear());
    win.on("enter-full-screen", () => this.fullScreenChanged(true));
    win.on("leave-full-screen", () => this.fullScreenChanged(false));
    // electron's show: macOS reports the window drawn on the screen again, which after an
    // exit from full screen is macOS's last step of it (settling())
    win.on("show", () => { if (this.leftAt) this.backSinceLeave = true; });
    win.on("unresponsive", () => this.log({ kind: "window", event: "unresponsive", level: "error" }));
    win.on("responsive", () => this.log({ kind: "window", event: "responsive" }));
    win.webContents.on("enter-html-full-screen", () => { this.htmlFullScreen = true; });
    win.webContents.on("leave-html-full-screen", () => { this.htmlFullScreen = false; });
    const displaysChanged: (event: Electron.Event, display: Electron.Display, changed?: string[]) => void = (event, display, changed) => {
      if (changed && !changed.some(c => c === "workArea" || c === "bounds" || c === "scaleFactor")) return;
      clearTimeout(this.floorTimer);
      this.floorTimer = setTimeout(() => this.applyFloor("display"), 200);
    };
    screen.on("display-added", displaysChanged);
    screen.on("display-removed", displaysChanged);
    screen.on("display-metrics-changed", displaysChanged);
    return win;
  }

  // the board page's word on whether this window is the one in front, sent as the window gains or loses
  // focus: nothing but true or false
  tellFocus(on: boolean) {
    if (this.alive()) this.win.webContents.send("facilitator-window-focus", on);
  }

  // the page's word on whether this window is in full screen, sent as the window enters or leaves it and
  // again after each load: nothing but true or false
  tellFullScreen(on: boolean) {
    if (this.alive()) this.win.webContents.send("facilitator-window-fullscreen", on);
  }

  alive(): this is { win: Electron.BrowserWindow } {
    return !!this.win && !this.win.isDestroyed();
  }

  // origin is a function: the board's address now, which a move to another pair changes
  boardLoaded(): this is { win: Electron.BrowserWindow } {
    const origin = this.origin();
    return this.alive() && !!origin && this.win.webContents.getURL().startsWith(origin + "/");
  }

  // show() makes the app the active one; showInactive() only puts the window up
  present() {
    if (this.background) this.win!.showInactive();
    else this.win!.show();
  }

  // native full screen, except in a background run, where it is only noted
  fullScreen(on: boolean, why: string) {
    if (!this.alive()) return false;
    if (this.background) {
      this.log({ kind: "window", event: "full-screen-skipped", why, on });
      return false;
    }
    this.win.setFullScreen(on);
    return true;
  }

  // shown once the status view has painted (or after a second at most); a window
  // closed before then, or one that starts closed at login, stays as it is
  showFirst() {
    if (!this.alive() || this.win.isVisible() || this.hiddenByClose) return;
    if (this.quietFirst) {
      this.win.showInactive();
      this.startFullScreen = false;
    } else {
      this.present();
    }
    const [w, h] = this.win.getContentSize();
    this.log({ kind: "window", event: "shown", w, h, restored: this.restored, full_screen: this.startFullScreen });
    if (this.startFullScreen) {
      this.startFullScreen = false;
      this.fullScreen(true, "first-launch");
    }
  }

  measureFrame() {
    if (!this.alive() || this.win.isFullScreen()) return null;
    const [ww, wh] = this.win.getSize();
    const [cw, ch] = this.win.getContentSize();
    return { w: ww - cw, h: wh - ch };
  }

  // the floor after the display cap, set on the window's frame (root S7); nothing in
  // full screen, which fills the screen
  applyFloor(reason: string) {
    if (!this.alive() || this.win.isFullScreen()) return null;
    const frame = this.measureFrame();
    if (frame) this.frame = frame;
    const display = screen.getDisplayMatching(this.win.getBounds());
    const f = floorFor(display.workArea, this.frame);
    this.win.setMinimumSize(f.window.w, f.window.h);
    const [cw, ch] = this.win.getContentSize();
    if (cw < f.content.w || ch < f.content.h) {
      this.win.setContentSize(Math.max(cw, f.content.w), Math.max(ch, f.content.h));
      this.win.setBounds(insideWorkArea(this.win.getBounds(), display.workArea));
    }
    this.floor = f;
    this.log({ kind: "floor", reason, work_w: display.workArea.width, work_h: display.workArea.height,
               title_bar: this.frame.h, floor_w: f.content.w, floor_h: f.content.h });
    return f;
  }

  async fullScreenChanged(entered: boolean) {
    // full screen by its events, which the green button's exit reaches only at its end
    this.fullScreenNow = entered;
    this.tellFullScreen(entered);
    if (!entered) {
      this.leftAt = Date.now();
      this.backSinceLeave = false;
    }
    if (!entered) this.applyFloor("leave-full-screen");
    this.saveSoon(0);
    this.onFullScreenChange(entered);
    if (!this.boardLoaded()) return;
    let result: RefitResult | null = null;
    try {
      const [, h] = this.win.getContentSize();
      const want = h / this.win.webContents.getZoomFactor();
      result = await this.win.webContents.mainFrame.executeJavaScript(refitScript(want)) as RefitResult;
    } catch (e) {
      result = null;
    }
    this.log({ kind: "fullscreen", entered, inner_h: result ? result.innerHeight : null,
               display_mode: result ? result.dm : null });
  }

  zoom(direction: number) {
    if (!this.alive()) return;
    const wc = this.win.webContents;
    wc.setZoomFactor(zoomStep(wc.getZoomFactor(), direction));
  }

  // closing hides the window and keeps the page (root S7, S12); from full screen it
  // leaves full screen first, since hiding a full-screen window turns its space
  // black (electron issue 39572), and comes back in full screen on reopen. the window
  // is see-through for the exit, so the desktop shows instead of the window sliding
  // back onto it. a close press while the exit is under way does nothing more: a
  // second hide in the middle of an exit leaves a dead full-screen image. a close
  // during the person's own exit (the green button), or right after any exit before
  // macOS has put the window back, waits the same way: a hide then is undone by macOS,
  // which puts the window back up at the exit's end
  hide() {
    if (!this.alive()) return;
    if (this.leaving) return;
    this.hiddenByClose = true;
    const full = this.win.isFullScreen();
    // the green button's exit clears the full-screen bit at its start, long before
    // leave-full-screen; the window still counts as in full screen until that event
    const exiting = !full && this.fullScreenNow;
    const settling = !full && !exiting && this.settling();
    if (!full && !exiting && !settling) {
      this.win.hide();
      this.log({ kind: "window", event: "hidden" });
      return;
    }
    // a close during the person's own exit is no close from full screen: a reopen
    // brings the window back as the person left it, out of full screen
    this.reenterFullScreen = full;
    this.leaving = true;
    this.log({ kind: "window", event: "closed-from-full-screen",
               ...(full ? {} : { during: exiting ? "exit" : "exit-end" }) });
    let done = false;
    let exited = settling;
    let frame: NodeJS.Timeout | null = null;
    // the window is hidden only when macOS has finished its exit and put the window
    // back: leave-full-screen comes from inside that last step, before the window is
    // back, and a hide before it leaves macOS's picture of the window on the desktop
    // for good, or is undone. isVisible() cannot tell: on a real Mac it reads true all
    // through the exit (electron leaves the window's occlusion out of it). the window's
    // show event can (settling(), below). so after leave-full-screen the window is
    // hidden at the first frame after its show event, or BACK_WITHOUT_SHOW_MS after the
    // event when no show comes, at which it reads as shown and not full screen. the
    // backstop (the 2 seconds from the press, event and wait together) never hides
    const finish = (hideNow: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(backstop);
      clearTimeout(frame);
      this.leaving = false;
      if (!this.alive()) return;
      this.win.removeListener("leave-full-screen", left);
      this.win.removeListener("show", drawn);
      // a dock click or open -a during the exit or the wait showed the window again
      // (reopen put its opacity back): that wins, and nothing is hidden
      if (!this.hiddenByClose) return;
      if (hideNow) {
        this.win.hide();
        this.win.setOpacity(1);
        this.log({ kind: "window", event: "hidden" });
        return;
      }
      // only leave-full-screen and then the window reading as shown again say the exit
      // is over: isFullScreen() is the window's full-screen style bit, which macOS may
      // clear before its exit has ended, and a hide in the middle of an exit is what
      // leaves the dead image. so the backstop never hides
      this.win.setOpacity(1);
      const visible = this.win.isVisible();
      const fullScreen = this.win.isFullScreen();
      this.log({ kind: "window", event: "hide-from-full-screen-failed", exited, visible,
                 full_screen: fullScreen, level: "error" });
      // the exit ended but the window never came back: it is not on the screen, so it
      // stays a closed window, and a dock click puts it up (back into full screen when
      // it was closed from there)
      if (exited && !visible) return;
      // otherwise it is up, in view, so that the next press closes it
      this.hiddenByClose = false;
      this.reenterFullScreen = false;
    };
    const look = () => {
      if (done) return;
      const back = this.alive() && exited && this.win.isVisible() && !this.win.isFullScreen() && !this.settling();
      if (back || !this.alive() || !this.hiddenByClose) finish(true);
      else frame = setTimeout(look, FRAME_MS);
    };
    const left = () => {
      exited = true;
      clearTimeout(frame);
      frame = setTimeout(look, FRAME_MS);
    };
    // the show after leave-full-screen: looked at a frame later
    const drawn = () => {
      if (!exited || done) return;
      clearTimeout(frame);
      frame = setTimeout(look, FRAME_MS);
    };
    const backstop = setTimeout(() => finish(false), HIDE_FROM_FULL_MS);
    if (!settling) this.win.once("leave-full-screen", left);
    this.win.on("show", drawn);
    this.win.setOpacity(0);
    // an exit already under way is not asked for again: electron would queue the ask
    // until it ends, and then hold a reopen's full screen behind it
    if (full) this.win.setFullScreen(false);
    if (settling) frame = setTimeout(look, FRAME_MS);
  }

  // between leave-full-screen and macOS putting the window back: until the window's show
  // event, which electron sends when macOS reports the window drawn on the screen again (on
  // a real Mac 20 to 45 ms after the event), or BACK_WITHOUT_SHOW_MS when none comes
  settling() {
    return this.leftAt > 0 && !this.backSinceLeave && Date.now() - this.leftAt < BACK_WITHOUT_SHOW_MS;
  }

  // app activate (a dock click, open -a) and second-instance
  reopen(why: string) {
    if (!this.alive()) return;
    const wasClosed = this.hiddenByClose;
    this.hiddenByClose = false;
    this.win.setOpacity(1);
    if (this.win.isMinimized()) this.win.restore();
    this.present();
    if (this.reenterFullScreen) {
      this.reenterFullScreen = false;
      this.fullScreen(true, "reopen");
    }
    this.log({ kind: "window", event: "reopened", why });
    if (wasClosed) this.onReopen();   // root S13: the reopen clock starts at the showing
  }

  // only a window the app's own Close hid, or one minimized, is reopened by activate;
  // the activate of the very first launch finds neither
  needsReopen() {
    return this.alive() && (this.hiddenByClose || this.win.isMinimized());
  }

  saveSoon(ms: number) {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), ms);
  }

  // the normal bounds and whether the window is in its own full screen; a page's
  // own fullscreen (a video's button) is not saved as full screen
  saveNow() {
    clearTimeout(this.saveTimer);
    if (!this.alive()) return;
    const fullScreen = (this.win.isFullScreen() && !this.htmlFullScreen) || this.reenterFullScreen;
    try {
      const tmp = this.stateFile + ".tmp";
      fs.writeFileSync(tmp, serializeState(this.win.getNormalBounds(), fullScreen));
      fs.renameSync(tmp, this.stateFile);
    } catch (e) {
      /* a state file that cannot be written only costs the next launch its place */
    }
  }
}

module.exports = { BoardWindow, refitScript } satisfies Api;
export type Api = { BoardWindow: typeof BoardWindow; refitScript: typeof refitScript };
