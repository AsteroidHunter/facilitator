// the share menu (board/board-preload.js): the pictures the board's page shares are
// written into the profile's shared/ folder, a folder of their own per share, and
// handed to macOS's share menu at the pointer, as Chrome on the Mac hands them to its
// share sheet. only the board window's own page, on the board's address, is
// answered. the files stay until the next share or the next launch, since a service
// picked from the menu (AirDrop, Mail) may still be reading them once the menu has
// gone. a test run never pops the menu up: it notes the share, which the test
// channel reads, and answers as the menu put away would. a log line says how many
// files and bytes, never a name
const fs = require("node:fs");
const path = require("node:path");
const { ShareMenu, ipcMain } = require("electron");
const { sharedPictures } = require("./pure/share");

class Share {
  // win: the board window; folder: the profile's shared/; origin: the board's address
  // now, a function; show: whether the menu is popped up (never in a test run)
  constructor(win, { folder, origin, log, show = true }) {
    Object.assign(this, { win, folder, origin, log, show });
    this.last = null;
    this.clear();
    ipcMain.handle("facilitator-share", (event, request) => this.share(event, request));
  }

  clear() {
    try { fs.rmSync(this.folder, { recursive: true, force: true }); } catch (e) { /* nothing was left */ }
  }

  // the board's own page, in the board window's own frame, on the board's address (an invoke's event or a
  // send's alike)
  fromBoard(event) {
    const wc = this.win.isDestroyed() ? null : this.win.webContents;
    const frame = event.senderFrame;
    if (!wc || event.sender !== wc || !frame || frame !== wc.mainFrame) return false;
    try {
      return !!this.origin() && new URL(frame.url).origin === this.origin();
    } catch (e) {
      return false;
    }
  }

  // done once the menu is put away (or, in a test run, at once); refused for a
  // request that is not the board's or not pictures; failed when they cannot be written
  async share(event, request) {
    if (!this.fromBoard(event)) {
      this.log({ kind: "share", state: "refused", why: "sender" });
      return "refused";
    }
    const files = sharedPictures(request);
    if (!files) {
      this.log({ kind: "share", state: "refused", why: "files" });
      return "refused";
    }
    const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
    let paths;
    try {
      this.clear();
      const dir = path.join(this.folder, String(Date.now()));
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const taken = new Set();
      paths = files.map(({ name, bytes: data }) => {
        let file = name;
        for (let n = 1; taken.has(file); n++) file = name.replace(/(\.[^.]*)?$/, ext => ` (${n})${ext}`);
        taken.add(file);
        const at = path.join(dir, file);
        fs.writeFileSync(at, data, { mode: 0o600 });
        return at;
      });
    } catch (e) {
      this.log({ kind: "share", state: "unwritable", level: "error" });
      return "failed";
    }
    this.last = { t: Date.now(), shown: this.show, files: paths.map((at, i) => ({ name: path.basename(at), path: at,
                                                                           bytes: files[i].bytes.length })) };
    this.log({ kind: "share", state: "shown", files: files.length, bytes, menu: this.show });
    if (!this.show) return "done";
    await new Promise(done => new ShareMenu({ filePaths: paths }).popup({ window: this.win, callback: () => done() }));
    return "done";
  }
}

module.exports = { Share };
