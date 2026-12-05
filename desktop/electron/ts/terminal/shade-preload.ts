// the shade behind the terminal panel (terminal-panel.js): the board dimmed as the
// expanded magic box dims it, its strength the app's to set, at once or over ms on
// ease; and a click on it, which closes the panel as a click on the box's shade puts
// the box back. a press on it moves no focus
const { ipcRenderer }: typeof import("electron/renderer") = require("electron");

ipcRenderer.on("facilitator-terminal-shade", (event, m) => {
  const root = document.documentElement;
  if (!root || !m || !(m.to >= 0 && m.to <= 1)) return;
  void root.offsetWidth;   // the strength it has now is where a fade sets off from
  root.style.transition = m.ms > 0 ? `opacity ${Number(m.ms)}ms ease` : "none";
  root.style.opacity = String(m.to);
});
addEventListener("mousedown", e => e.preventDefault(), true);
addEventListener("click", () => ipcRenderer.send("facilitator-terminal-shade-click"), true);
