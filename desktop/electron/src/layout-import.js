// View > Import board layout (root S15): the owner copies the board's layout out of
// chrome with one line in its console; this reads that json from the clipboard,
// keeps only the layout keys, clears those key families in this app's storage,
// writes the kept keys and reloads. the board writes nothing while it unloads, so
// the reload cannot undo the import. tests feed the same function a string instead
const { clipboard, dialog } = require("electron");
const { filterLayout, importScript } = require("./pure/layout");

const NOTHING = "The clipboard holds no board layout.";

async function importFromText(win, text, log) {
  const kept = filterLayout(text);
  if (kept.error) return { error: kept.error, imported: 0 };
  const count = await win.webContents.mainFrame.executeJavaScript(importScript(kept.keys));
  log({ kind: "import", keys: count });
  win.webContents.reload();
  return { imported: count };
}

async function importFromClipboard(win, log) {
  const text = await clipboard.readText();
  const result = await importFromText(win, text, log);
  if (result.error) await dialog.showMessageBox(win, { type: "info", message: NOTHING, buttons: ["OK"] });
  return result;
}

module.exports = { importFromText, importFromClipboard, NOTHING };
