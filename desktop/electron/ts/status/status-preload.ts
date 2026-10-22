// the one thing the status page may ask of the app: Try again
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

contextBridge.exposeInMainWorld("facilitatorStatus", {
  retry: () => ipcRenderer.send("facilitator-status-retry"),
} satisfies FacilitatorStatus);
