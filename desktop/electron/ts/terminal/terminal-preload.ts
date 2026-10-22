// what the terminal page may ask of the app (desktop/shared/README.md, The terminal):
// start a shell in a project's folder, type into it, resize it, close it, hide the
// panel, expand it or put it back, drag its edge, ring the bell; and the one stream
// of messages it hears back. the main process answers these only from the
// terminal's own view
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

contextBridge.exposeInMainWorld("facilitatorTerminal", {
  start: request => ipcRenderer.invoke("facilitator-terminal-start", {
    lane: String((request && request.lane) || ""), cols: Number(request && request.cols), rows: Number(request && request.rows),
  }),
  write: (id, text) => ipcRenderer.send("facilitator-terminal-write", { id: Number(id), text: String(text) }),
  resize: (id, cols, rows) => ipcRenderer.send("facilitator-terminal-resize", { id: Number(id), cols: Number(cols), rows: Number(rows) }),
  close: id => ipcRenderer.invoke("facilitator-terminal-close", { id: Number(id) }),
  hide: () => ipcRenderer.send("facilitator-terminal-hide"),
  expand: () => ipcRenderer.send("facilitator-terminal-expand"),
  resizePanel: dy => ipcRenderer.send("facilitator-terminal-drag", { dy: Number(dy) }),
  bell: () => ipcRenderer.send("facilitator-terminal-bell"),
  on: listen => { ipcRenderer.on("facilitator-terminal", (event, message) => listen(message)); },
} satisfies FacilitatorTerminal);
