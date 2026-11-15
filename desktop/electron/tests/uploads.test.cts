// steps 5.7 and 4.9 (E10, root S10): a drop, a file input and a paste each upload into
// the board's own uploads folder, data/uploads; a generated PNG, one-second WAV and
// minimal PDF show, play or open as S10 says (a document's name is its link, and its
// link menu's Open in browser hands it out); and which media formats chromium says it
// plays. the copy button is its own file (tests/clipboard.test.cjs)
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");

const project = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("uploads"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  project.check();
});

// a small real PNG (a 64 x 40 gradient), a one-second 8 kHz WAV and a minimal PDF
function png(width?, height?) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type?, data?) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows: any[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) row.set([x * 4 % 256, y * 6 % 256, 160], 1 + x * 3);
    rows.push(row);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr),
                        chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
const PNG: any = png(64, 40);
const WAV: any = Buffer.alloc(44 + 8000);
WAV.write("RIFF", 0); WAV.writeUInt32LE(WAV.length - 8, 4); WAV.write("WAVEfmt ", 8);
WAV.writeUInt32LE(16, 16); WAV.writeUInt16LE(1, 20); WAV.writeUInt16LE(1, 22);
WAV.writeUInt32LE(8000, 24); WAV.writeUInt32LE(8000, 28); WAV.writeUInt16LE(1, 32); WAV.writeUInt16LE(8, 34);
WAV.write("data", 36); WAV.writeUInt32LE(8000, 40);
for (let i = 0; i < 8000; i++) WAV[44 + i] = 128 + Math.round(40 * Math.sin(i / 8000 * 2 * Math.PI * 440));
const PDF: any = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

const FORMATS = {
  "MP4 (H.264, AAC)": 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
  "WebM (VP9, Opus)": 'video/webm; codecs="vp9, opus"',
  "MP3": "audio/mpeg",
  "WAV": "audio/wav",
  "Ogg (Vorbis)": 'audio/ogg; codecs="vorbis"',
  "Ogg (Opus)": 'audio/ogg; codecs="opus"',
  "QuickTime": "video/quicktime",
};

function uploaded(info?): string[] {
  try { return fs.readdirSync(path.join(info.board, "data", "uploads")); } catch (e) { return []; }
}

async function pick(board?, id?) {
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel") && !!els[cardId].ta, id),
                  ok => ok, 10000);
}

// a DOM drop or paste of one file on the card's composer, as the page's own tests do
function transfer(board?, id?, kind?, name?, type?, bytes?) {
  return board.evaluate(({ cardId, kind, name, type, bytes }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type }));
    const target = (els[cardId].field && els[cardId].field.view && els[cardId].field.view.contentDOM) || els[cardId].ta;
    const event = kind === "drop" ? new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })
      : new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
  }, { cardId: id, kind, name, type, bytes: [...bytes] });
}

test("a drop, a file input and a paste each upload into the board's uploads folder", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.uploads = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);
    await pick(board, "0");
    // a picked file goes into the tray over the typing row and uploads at once
    // (app/card-logic.js, "the files picked for the next message")
    const tray = () => board.evaluate(() => (els["0"].trayItems || []).map(it => ({ name: it.name, state: it.state })));
    const landed = async name => {
      await h.waitFor(() => uploaded(info), names => names.some(n => n.endsWith("-" + name)), 15000);
      return h.waitFor(tray, items => items.some(it => it.name === name && it.state === "done"), 15000);
    };

    await transfer(board, "0", "drop", "dropped-report.pdf", "application/pdf", PDF);
    out.drop = { tray: await landed("dropped-report.pdf") };

    const picked = path.join(info.fixture, "picked-sound.wav");
    fs.writeFileSync(picked, WAV);
    await board.locator("#box-0 input.clipfile").setInputFiles(picked);
    out.fileInput = { tray: await landed("picked-sound.wav") };

    await transfer(board, "0", "paste", "pasted-image.png", "image/png", PNG);
    out.paste = { tray: await landed("pasted-image.png") };

    // the bytes that landed are the bytes sent
    for (const [suffix, bytes] of [["-dropped-report.pdf", PDF], ["-picked-sound.wav", WAV], ["-pasted-image.png", PNG]]) {
      const name = uploaded(info).find(n => n.endsWith(suffix));
      assert.ok(fs.readFileSync(path.join(info.board, "data", "uploads", name)).equals(bytes), suffix);
    }
    out.files = uploaded(info);
    out.problems = problems;
    assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "uploads");
    removeFixture(info);
  }
});

test("a PNG shows, a one-second WAV plays, a PDF opens outside; the formats chromium plays", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.media = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const made = await h.api(info, "POST", "/create?project=facilitator", "Media card");
    const urls: Record<string, any> = {};
    for (const [name, bytes] of [["figure.png", PNG], ["tone.wav", WAV], ["notes.pdf", PDF]])
      urls[name] = (await h.api(info, "POST", "/upload?name=" + name, bytes)).url;
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id),
                ["Files for review:", urls["figure.png"], urls["tone.wav"], urls["notes.pdf"]].join("\n\n") + "\n");
    await pick(board, made.id);
    await h.waitFor(() => board.evaluate(id => els[id].reply.querySelectorAll(".attachment, img.shot").length, made.id),
                    n => n >= 3, 15000);
    const shape = await h.within(board.evaluate(async id => {
      const reply = els[id].reply;
      const img = reply.querySelector("img.shot");
      await new Promise<void>(resolve => (img.complete ? resolve() : img.addEventListener("load", resolve, { once: true })));
      const audio = reply.querySelector("audio");
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("no audio metadata")), 8000);
        if (audio.readyState >= 1) { clearTimeout(timer); resolve(); } else {
          audio.addEventListener("loadedmetadata", () => { clearTimeout(timer); resolve(); }, { once: true });
          audio.addEventListener("error", () => { clearTimeout(timer); reject(new Error("audio error")); }, { once: true });
        }
      });
      let played = null;
      try { await audio.play(); played = !audio.paused; audio.pause(); } catch (e) { played = "refused: " + e.name; }
      const doc = reply.querySelector(".attachment-document");
      return {
        image: { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight },
        audio: { duration: audio.duration, controls: audio.controls, played },
        document: { shown: !!doc, link: !!(doc && doc.querySelector("a.attachment-name[target=_blank]")) },
      };
    }, made.id), 20000, "the media shapes");
    out.files = shape;
    assert.deepEqual(shape.image, { naturalWidth: 64, naturalHeight: 40 });
    assert.equal(shape.audio.duration, 1);
    assert.equal(shape.audio.played, true);
    assert.deepEqual(shape.document, { shown: true, link: true });

    // the pdf's name opens the board's link menu, whose Open in browser hands it
    // out (root S9, S10; in a fixture, to the open log)
    await board.locator("#box-" + made.id + " .attachment-document a.attachment-name").first().click();
    await board.locator(".app-link-menu button", { hasText: "Open in browser" }).first().click();
    await h.waitFor(() => h.openLog(info), l => l.includes(info.origin + urls["notes.pdf"]), 5000);
    out.pdfOpenedOutside = true;

    out.canPlayType = await board.evaluate(formats => {
      const probe = document.createElement("video");
      return Object.fromEntries(Object.entries(formats).map(([k, v]) => [k, probe.canPlayType(v) || "no"]));
    }, FORMATS);
    await h.capture(app, path.join(h.evidenceDir("uploads"), "media-card.png"));
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "uploads-media");
    removeFixture(info);
  }
});
