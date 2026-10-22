// where a download goes (root S9, M5). the board makes some downloads itself: the
// token chart's picture is a blob: address the page paints and clicks as a download
// link (app/home-widgets.js). those are saved into the Downloads folder, under
// chrome's " (1)" numbering when the name is taken. a web address is handed outside,
// so the default browser downloads it as it does today; anything else goes nowhere
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

function parse(url: string): URL | null {
  try { return new URL(url); } catch (e) { return null; }
}

// url: the download's address; origin: the board's; fromBoard: whether the board
// window itself asked for it
function downloadVerdict(url: string, origin: string | null, fromBoard: boolean): Verdict {
  const u = parse(url);
  if (!u) return { action: "deny", why: "scheme" };
  // a blob: address carries the origin that made it, so only the board's own are kept
  if (u.protocol === "blob:") return u.origin === origin ? { action: "save" } : { action: "deny", why: "origin" };
  if (u.protocol === "data:") return fromBoard ? { action: "save" } : { action: "deny", why: "origin" };
  if (u.protocol === "http:" || u.protocol === "https:") return { action: "outside" };
  return { action: "deny", why: "scheme" };
}

// the file name chromium suggests, kept to one plain name inside the folder
function safeName(name: string): string {
  const base = path.basename(String(name || "")).replace(/^\.+/, "").trim();
  return base || "download";
}

// the first free path for the name in the folder: name.png, then name (1).png,
// name (2).png, as chrome numbers them
function savePath(folder: string, name: string, exists: (file: string) => boolean = fs.existsSync): string {
  const file = safeName(name);
  const ext = path.extname(file);
  const stem = file.slice(0, file.length - ext.length);
  for (let n = 0; n < 10000; n++) {
    const candidate = path.join(folder, n ? `${stem} (${n})${ext}` : file);
    if (!exists(candidate)) return candidate;
  }
  return path.join(folder, `${stem} (${Date.now()})${ext}`);
}

module.exports = { downloadVerdict, safeName, savePath } satisfies Api;
export type Api = { downloadVerdict: typeof downloadVerdict; safeName: typeof safeName; savePath: typeof savePath };
