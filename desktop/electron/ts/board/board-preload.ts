// the board window's one preload, for its own page only (not the frames in it): Chrome
// on the Mac gives a page navigator.share and navigator.canShare, and the token
// chart's pop-up hands its picture to them, which opens the Mac's share menu
// (app/home-widgets.js, sharePicture). electron leaves both out, so the page would
// copy the picture instead. this puts the two in the page's own world before its
// scripts run, for pictures alone (pure/share.js says which): share sends the files
// to the app, which opens the share menu with them (share.js). as in Chrome, share
// needs a press it is answering, takes one share at a time, and gives no answer
// until the menu is put away. it also draws the terminal's glass under the panel
// (below), and gives the page the one call of the downloaded update's "Update ready"
// pop-up: facilitatorApp.restartForUpdate(), Restart now, which the app answers only
// for the board's own page (update-restart.js) and which tells the page that the app
// is the Facilitator app. facilitatorApp.checkForUpdates is Settings' Check for Updates,
// the app menu's check, answered with its one line for the board's own page alone.
// facilitatorApp.login is Settings' Open at Login: login.get() answers the item the app menu and the menu bar
// item show, login.set(on) does what a press on their item does and answers the item after it, and a press on
// either menu's item reaches the page as the event facilitator-login-changed, for the switch to read it again,
// all for the board's own page alone.
// facilitatorApp.phoneSetup is the bar's phone button and Settings' Phone app row: it opens the app's setup screen with the
// phone's steps in it (setup-view.js), or answers "ask" for a phone not set up yet, which the page asks about first and
// then calls again with true; answered for the board's own page alone.
// facilitatorApp.signIn is Settings' way to signing in again in the
// agent's row (settings-sign-in.js), answered for the board's own page alone. keys pressed in the terminal's page are said to this one as an event
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

// the terminal's glass (terminal-panel.js). the terminal is a page of its own on a
// clear view laid over this one, and a page cannot blur what another page draws, so
// this page blurs what lies under the panel itself: one piece at the panel's place,
// over everything the page draws, that takes no pointer. it wears the board's glass
// blur and saturation (.qn-glass in app/card-tokens.css) and the outer shadow of its
// glass pages, at the card's corner; the terminal draws the rest of the glass over
// it. the piece is an element of its own name outside the page's body, styled on
// itself alone, so neither the page's scripts nor its sheets ever meet it. the
// engine gives the panel's place in the window's points and the page's zoom, and for
// a fade (Reduce motion's opening and closing) the strength it goes to and over how
// many ms, on ease as the magic box fades; put away, it is whole again for next time
const GLASS = { blur: "blur(15px) saturate(180%)",
                shadow: "0 1px 2px -1px rgba(0,0,0,.18), 0 1px 3px rgba(0,0,0,.07), 0 8px 20px rgba(0,0,0,.06)" };
const CLEAR = "(prefers-reduced-transparency: reduce)";
let piece: HTMLElement | null = null;
let last: TerminalGlass | null = null;
function terminalGlass(at: TerminalGlass | null) {
  last = at;
  if (!at || !at.shown) {
    if (piece) Object.assign(piece.style, { display: "none", transition: "none", opacity: "1" });
    return;
  }
  if (!piece || !piece.isConnected) {
    piece = document.createElement("facilitator-terminal-glass");
    piece.setAttribute("aria-hidden", "true");
    piece.style.cssText = "position:fixed; display:none; margin:0; padding:0; border:0; box-sizing:border-box; " +
      "z-index:2147483647; pointer-events:none; background:none; box-shadow:" + GLASS.shadow;
    document.documentElement.appendChild(piece);
  }
  const k = Number(at.zoom) > 0 ? 1 / Number(at.zoom) : 1;
  Object.assign(piece.style, {
    display: "block", left: at.x * k + "px", top: at.y * k + "px", width: at.width * k + "px",
    height: at.height * k + "px", borderRadius: at.radius * k + "px",
    // asked for less transparency, the board's glass blurs nothing (its white face
    // is the terminal's)
    backdropFilter: matchMedia(CLEAR).matches ? "none" : GLASS.blur,
  });
  if (typeof at.opacity === "number") {
    void piece.offsetWidth;   // the strength it has now is where a fade sets off from
    piece.style.transition = at.fade! > 0 ? `opacity ${at.fade}ms ease` : "none";
    piece.style.opacity = String(at.opacity);
  }
}
// the way to signing in again from Settings, in the agent's row (settings-sign-in.js): the main process
// answers every call only for this page, and only for an agent by name
const cells = (size: { cols: number; rows: number }) => ({ cols: Number(size && size.cols), rows: Number(size && size.rows) });
contextBridge.exposeInMainWorld("facilitatorApp", {
  restartForUpdate: () => ipcRenderer.invoke("facilitator-update-restart"),
  checkForUpdates: () => ipcRenderer.invoke("facilitator-update-check"),
  phoneSetup: (confirmed?: unknown) => ipcRenderer.invoke("facilitator-phone-setup", confirmed === true),
  login: {
    get: () => ipcRenderer.invoke("facilitator-login-get"),
    set: (on: unknown) => ipcRenderer.invoke("facilitator-login-set", on === true),
  },
  signIn: {
    assets: () => ipcRenderer.invoke("facilitator-settings-signin-assets"),
    begin: name => ipcRenderer.invoke("facilitator-settings-signin-begin", String(name)),
    start: size => ipcRenderer.invoke("facilitator-settings-signin-start", cells(size)),
    write: text => ipcRenderer.send("facilitator-settings-signin-write", { text: String(text) }),
    resize: (cols, rows) => ipcRenderer.send("facilitator-settings-signin-resize", { cols: Number(cols), rows: Number(rows) }),
    again: size => ipcRenderer.send("facilitator-settings-signin-again", cells(size)),
    stop: () => ipcRenderer.send("facilitator-settings-signin-stop"),
    closed: () => ipcRenderer.send("facilitator-settings-signin-closed"),
    open: url => ipcRenderer.send("facilitator-settings-signin-open", String(url)),
    on: listen => { ipcRenderer.on("facilitator-settings-signin", (event, message) => listen(message)); },
  } satisfies FacilitatorSignIn,
});
// a key pressed in the terminal's page, which this page cannot see: said to the page as an event, for the
// "Update ready" pop-up to wait for the person's hands to be still (the page, 5-board.js)
ipcRenderer.on("facilitator-terminal-key", () => {
  document.dispatchEvent(new Event("facilitator-terminal-key"));
});
// the Open at Login item was pressed in one of the menus: said to the page as an event, with no data in it
ipcRenderer.on("facilitator-login", () => {
  window.dispatchEvent(new Event("facilitator-login-changed"));
});
ipcRenderer.on("facilitator-terminal-glass", (event, at) => {
  if (document.documentElement) terminalGlass(at);
});
matchMedia(CLEAR).addEventListener("change", () => terminalGlass(last && { ...last, opacity: undefined }));

// the page's active minutes (app/card-logic.js, activityStart) are told what the page cannot see: whether
// this window is the one in front (facilitator-window-focus, true or false: the terminal panel is a view
// of its own, so the page itself loses focus while the person types there), and that the person typed
// or pressed in the terminal panel (facilitator-app-input). each becomes a plain DOM
// event on the page with no data in it: the focus as one of two events, so the page learns only which
ipcRenderer.on("facilitator-window-focus", (event, on) => {
  window.dispatchEvent(new Event(on === true ? "facilitator-window-focus" : "facilitator-window-blur"));
});
// and whether the window is in full screen (facilitator-window-fullscreen, true or false), so the board
// refits as the window leaves it instead of half a second later: again two plain events with no data
ipcRenderer.on("facilitator-window-fullscreen", (event, on) => {
  window.dispatchEvent(new Event(on === true ? "facilitator-window-fullscreen" : "facilitator-window-windowed"));
});
ipcRenderer.on("facilitator-app-input", () => {
  window.dispatchEvent(new Event("facilitator-app-input"));
});

contextBridge.executeInMainWorld({
  args: [request => ipcRenderer.invoke("facilitator-share", request)],
  func: send => {
    const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
    const MOST_FILES = 10;
    const MOST_BYTES = 50 * 1024 * 1024;
    // the pictures of a share's data, or null when it holds anything else
    const pictures: (data: ShareData | undefined) => File[] | null = data => {
      if (!data || typeof data !== "object" || data.text !== undefined || data.url !== undefined) return null;
      const files = Array.isArray(data.files) ? data.files : null;
      if (!files || !files.length || files.length > MOST_FILES) return null;
      let total = 0;
      for (const file of files) {
        if (!(file instanceof File) || !TYPES.includes(file.type)) return null;
        total += file.size;
      }
      return total <= MOST_BYTES ? files : null;
    };
    let sharing = false;
    function canShare(data?: ShareData) {
      return !!pictures(data);
    }
    async function share(data?: ShareData) {
      const files = pictures(data);
      if (!files) throw new TypeError("Failed to execute 'share' on 'Navigator': only pictures can be shared.");
      if (!navigator.userActivation || !navigator.userActivation.isActive)
        throw new DOMException("Must be handling a user gesture to perform a share request.", "NotAllowedError");
      if (sharing) throw new DOMException("An earlier share has not yet completed.", "InvalidStateError");
      sharing = true;
      try {
        const sent = await Promise.all(files.map(async file =>
          ({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })));
        const answer = await send({ files: sent });
        if (answer !== "done") throw new DOMException("The pictures could not be shared.", "DataError");
      } finally {
        sharing = false;
      }
    }
    for (const [name, value] of [["canShare", canShare], ["share", share]] as const)
      Object.defineProperty(Navigator.prototype, name, { value, writable: true, configurable: true, enumerable: true });
  },
} satisfies ShareScript);
