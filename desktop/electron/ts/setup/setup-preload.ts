// what the setup page may ask of the app: run the installer, send it keys, tell it the
// box's size, run it again, load the page again when it could not start, open one of the
// official install pages in the browser, put the phone's box away (Close, Done), see the report "Report to developer" sends and send
// it; for the sign-in box beside it, start the program once the box is in place, send it keys
// and its size, run it again, continue without its agent (Yes to the question asked after a
// failure), and say the box has slid out; and the one
// stream of messages it hears back. the main process answers these only from
// the setup view's own page
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

const cells = (size: { cols: number; rows: number }) => ({ cols: Number(size && size.cols), rows: Number(size && size.rows) });

contextBridge.exposeInMainWorld("facilitatorSetup", {
  start: size => ipcRenderer.invoke("facilitator-setup-start", cells(size)),
  write: text => ipcRenderer.send("facilitator-setup-write", { text: String(text) }),
  resize: (cols, rows) => ipcRenderer.send("facilitator-setup-resize", { cols: Number(cols), rows: Number(rows) }),
  again: size => ipcRenderer.send("facilitator-setup-again", cells(size)),
  reload: () => ipcRenderer.send("facilitator-setup-reload"),
  close: () => ipcRenderer.send("facilitator-setup-close"),
  open: url => ipcRenderer.send("facilitator-setup-open", String(url)),
  on: listen => { ipcRenderer.on("facilitator-setup", (event, message) => listen(message)); },
  reportPreview: () => ipcRenderer.invoke("facilitator-setup-report-preview"),
  reportSend: () => ipcRenderer.invoke("facilitator-setup-report-send"),
  signInStart: size => ipcRenderer.invoke("facilitator-setup-signin-start", cells(size)),
  signInWrite: text => ipcRenderer.send("facilitator-setup-signin-write", { text: String(text) }),
  signInResize: (cols, rows) => ipcRenderer.send("facilitator-setup-signin-resize", { cols: Number(cols), rows: Number(rows) }),
  signInAgain: size => ipcRenderer.send("facilitator-setup-signin-again", cells(size)),
  signInSkip: () => ipcRenderer.send("facilitator-setup-signin-skip"),
  signInClosed: () => ipcRenderer.send("facilitator-setup-signin-closed"),
} satisfies FacilitatorSetup);
