// what the board's page may hand to the share menu (board/board-preload.js, share.js):
// pictures, as the token chart's pop-up shares them (app/home-widgets.js,
// sharePicture). PNG, JPEG, GIF or WebP whose first bytes say the same as their
// type, at most MOST_FILES of them and MOST_BYTES in all, each kept under a plain
// file name with its type's extension. nothing else is shared
const path: typeof import("node:path") = require("node:path");
const { safeName }: import("./downloads").Api = require("./downloads");

const MOST_FILES = 10;
const MOST_BYTES = 50 * 1024 * 1024;
// each type's extensions, the first the one a name without them gets, and the bytes
// its files start with ([offset, bytes] pairs)
const PICTURES: Record<string, PictureKind> = {
  "image/png": { exts: [".png"], marks: [[0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]] },
  "image/jpeg": { exts: [".jpg", ".jpeg"], marks: [[0, [0xff, 0xd8, 0xff]]] },
  "image/gif": { exts: [".gif"], marks: [[0, [0x47, 0x49, 0x46, 0x38]]] },
  "image/webp": { exts: [".webp"], marks: [[0, [0x52, 0x49, 0x46, 0x46]], [8, [0x57, 0x45, 0x42, 0x50]]] },
};

const marked = (bytes: Uint8Array, marks: PictureKind["marks"]) => marks.every(([at, want]) => want.every((b, i) => bytes[at + i] === b));

// the name a picture is kept under: the page's own, made plain, with its type's
// extension added when it has none of them
function pictureName(name: string, type: string): string {
  const base = safeName(name);
  const exts = PICTURES[type].exts;
  return exts.includes(path.extname(base).toLowerCase()) ? base : base + exts[0];
}

// the files of one request from the page ({files: [{name, type, bytes}]}), as
// [{name, bytes}], or null when any part of it is not a picture as above
function sharedPictures(request: UncheckedJson | null): SharedPicture[] | null {
  const files = request && Array.isArray(request.files) ? request.files : null;
  if (!files || !files.length || files.length > MOST_FILES) return null;
  let total = 0;
  const out: SharedPicture[] = [];
  for (const file of files) {
    const kind = file && PICTURES[file.type];
    const bytes = file && file.bytes instanceof Uint8Array ? file.bytes : null;
    if (!kind || !bytes || !bytes.length || !marked(bytes, kind.marks)) return null;
    total += bytes.length;
    if (total > MOST_BYTES) return null;
    out.push({ name: pictureName(typeof file.name === "string" ? file.name : "", file.type), bytes });
  }
  return out;
}

module.exports = { sharedPictures, pictureName, PICTURES, MOST_FILES, MOST_BYTES } satisfies Api;
export type Api = { sharedPictures: typeof sharedPictures; pictureName: typeof pictureName; PICTURES: typeof PICTURES; MOST_FILES: typeof MOST_FILES; MOST_BYTES: typeof MOST_BYTES };
