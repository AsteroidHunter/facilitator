// what the status page may ask of the app: Try again, and to see and send the report of the
// failure on show ("Report to developer")
const { contextBridge, ipcRenderer }: typeof import("electron/renderer") = require("electron");

contextBridge.exposeInMainWorld("facilitatorStatus", {
  retry: () => ipcRenderer.send("facilitator-status-retry"),
  reportPreview: () => ipcRenderer.invoke("facilitator-status-report-preview"),
  reportSend: () => ipcRenderer.invoke("facilitator-status-report-send"),
} satisfies FacilitatorStatus);
