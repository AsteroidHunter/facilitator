// what the setup page may ask of the app: run the installer, send it keys, tell it the
// box's size, run it again; and the one stream of messages it hears back. the main process
// answers these only from the setup view's own page
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

const cells = (size: { cols: number; rows: number }) => ({ cols: Number(size && size.cols), rows: Number(size && size.rows) });

contextBridge.exposeInMainWorld("facilitatorSetup", {
  start: size => ipcRenderer.invoke("facilitator-setup-start", cells(size)),
  write: text => ipcRenderer.send("facilitator-setup-write", { text: String(text) }),
  resize: (cols, rows) => ipcRenderer.send("facilitator-setup-resize", { cols: Number(cols), rows: Number(rows) }),
  again: size => ipcRenderer.send("facilitator-setup-again", cells(size)),
  on: listen => { ipcRenderer.on("facilitator-setup", (event, message) => listen(message)); },
} satisfies FacilitatorSetup);
