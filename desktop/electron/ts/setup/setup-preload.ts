// what the setup page may ask of the app: run the installer, send it keys, tell it the
// box's size, run it again, load the page again when it could not start, open one of the
// official install pages in the browser, see the report "Report to developer" sends and send
// it; and the one stream of messages it hears back. the main process answers these only from
// the setup view's own page
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

const cells = (size: { cols: number; rows: number }) => ({ cols: Number(size && size.cols), rows: Number(size && size.rows) });

contextBridge.exposeInMainWorld("facilitatorSetup", {
  start: size => ipcRenderer.invoke("facilitator-setup-start", cells(size)),
  write: text => ipcRenderer.send("facilitator-setup-write", { text: String(text) }),
  resize: (cols, rows) => ipcRenderer.send("facilitator-setup-resize", { cols: Number(cols), rows: Number(rows) }),
  again: size => ipcRenderer.send("facilitator-setup-again", cells(size)),
  reload: () => ipcRenderer.send("facilitator-setup-reload"),
  open: url => ipcRenderer.send("facilitator-setup-open", String(url)),
  on: listen => { ipcRenderer.on("facilitator-setup", (event, message) => listen(message)); },
  reportPreview: () => ipcRenderer.invoke("facilitator-setup-report-preview"),
  reportSend: () => ipcRenderer.invoke("facilitator-setup-report-send"),
} satisfies FacilitatorSetup);
