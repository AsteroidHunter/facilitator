
// "Open a new folder" opens the board's own folder picker (folder-picker.js),
// as the board does. this page loads no card-logic.js, so the two pieces of it
// the picker needs are here, in step with it: the hook that hands every key to
// the picker while it is open, written before this page's own listeners so it
// hears them first (installCardPageGuard), and the loader that fetches the
// picker and its sheet the first time a folder is asked for (folderPickerBundle)
window.folderPickerKeys = true;
addEventListener("keydown", e => {
  if (window.FolderPicker && FolderPicker!.isOpen()) FolderPicker!.key(e);
}, true);
let folderPickerLoad: Promise<boolean> | null = null;
function folderPickerBundle(){
  if (window.FolderPicker && document.getElementById<HTMLLinkElement>("fpsheet")?.sheet) return Promise.resolve(true);
  if (folderPickerLoad) return folderPickerLoad;
  folderPickerLoad = new Promise<boolean>(res => {
    let left = 2, good = true;
    const done: (ok: boolean) => void = ok => {
      good = good && ok;
      if (--left) return;
      if (!good || !window.FolderPicker) folderPickerLoad = null;
      res(good && !!window.FolderPicker);
    };
    let sheet = document.getElementById<HTMLLinkElement>("fpsheet");
    if (sheet?.sheet) done(true);
    else {
      if (!sheet){
        sheet = document.createElement("link");
        sheet.id = "fpsheet"; sheet.rel = "stylesheet"; sheet.href = "/folder-picker.css";
        document.head.append(sheet);
      }
      sheet.addEventListener("load", () => done(true), { once: true });
      sheet.addEventListener("error", () => { sheet!.remove(); done(false); }, { once: true });
    }
    if (window.FolderPicker){ done(true); return; }
    const s = document.createElement("script");
    s.src = "/folder-picker.js";
    s.onload = () => done(true);
    s.onerror = () => { s.remove(); done(false); };
    document.head.append(s);
  });
  return folderPickerLoad;
}
