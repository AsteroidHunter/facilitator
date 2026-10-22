// what the find field may ask of the app: look for words, step to the next or the
// previous match, and close; and what it hears back: the count and the match shown
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

contextBridge.exposeInMainWorld("facilitatorFind", {
  find: (text, forward) => ipcRenderer.send("facilitator-find", { text: String(text), forward: forward !== false }),
  close: () => ipcRenderer.send("facilitator-find-close"),
  onResult: listen => ipcRenderer.on("facilitator-find-result", (event, result) => listen(result)),
  onOpen: listen => ipcRenderer.on("facilitator-find-open", (event, opened) => listen(opened)),
} satisfies FacilitatorFind);
