// Sizes are compared, not places: the card's own settling moves a bubble for a moment.
// A picture sent while its file is still uploading keeps its size from the tap on send
// to the board's confirmation, on the phone and on the Mac board alike: the same box
// for the picture and for the bubble in every frame, the tray's ring over the picture
// until the file lands and gone after, and the picture's download button held back
// while the ring is there. Played against a copied board and a test Chrome that is
// already running (compose-cdp-fixture.cts): it only connects, opens background tabs
// with their sound taken out, and closes the tabs it made.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const zlib: typeof import("node:zlib") = require("node:zlib");
const fx: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const PAD = 1200000;   // bytes after a picture's end, so its file takes a while to go up

// a picture to look at: a gradient with a darker ridge, as a PNG, in a node's own deflate
function png(width: number, height: number, from: number[], to: number[]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
    tail.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const k = (x / width + y / height) / 2, ridge = y > height * (0.62 + 0.1 * Math.sin(x / 40)) ? 0.55 : 1;
      for (let c = 0; c < 3; c++)
        raw[y * (width * 3 + 1) + 1 + x * 3 + c] = Math.round((from[c] + (to[c] - from[c]) * k) * ridge);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const TALL = png(240, 520, [24, 98, 120], [190, 224, 226]).toString("base64");
const WIDE = png(360, 200, [92, 46, 104], [244, 150, 98]).toString("base64");

interface Face { name: string; viewport: import("puppeteer-core").Viewport; route: (id: string) => string; phone: boolean }
const FACES: Face[] = [
  { name: "phone", phone: true, viewport: { ...fx.PHONE, deviceScaleFactor: 2 }, route: id => "/m?box=" + id },
  { name: "Mac board", phone: false, viewport: { ...fx.DESKTOP, deviceScaleFactor: 2 }, route: () => "/" },
];

before(async () => { await fx.start(); });
after(async () => { await fx.stop(); });

interface Frame { t: number; pics: string[]; bubble: string; rings: number; dl: string[]; files: number }

for (const face of FACES) {
  test(`${face.name}: a sent picture and its bubble keep their size from the tap on send to the board's confirmation`, async () => {
    const id = await fx.card("Final size " + face.name + " " + Date.now().toString(36));
    const tab = await fx.open(face.route(id), face.viewport, { quiet: true });
    const { page } = tab;
    let cdp: import("puppeteer-core").CDPSession | null = null;
    try {
      if (face.phone) await fx.pickPhoneCard(page, id); else await fx.pickDesktopCard(page, id);
      await page.evaluate(id => select(id), id);
      cdp = await page.target().createCDPSession();
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: 300000 });
      await page.evaluate((id, files, pad) => trayAdd(id, files.map(([name, b64]) =>
        new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0)), new Uint8Array(pad)], name, { type: "image/png" }))), id,
        [["Tall.png", TALL], ["Wide.png", WIDE]], PAD);
      // the page has decoded the pictures: a picture it has not yet keeps the tray's square, by design
      await fx.until(page, id => els[id].trayItems.length === 2 && els[id].trayItems.every((it: { still?: unknown }) => !!it.still), "both pictures decoded in the tray", 15000, id);
      await page.evaluate(id => {
        els[id].ta.value = "Two pictures";
        els[id].ta.dispatchEvent(new Event("input", { bubbles: true }));
        const frames: Frame[] = [];
        (window as unknown as { __frames: Frame[] }).__frames = frames;
        const t0 = performance.now(), box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.width, r.height].map(n => n.toFixed(1)).join(); };
        const tick = () => {
          const msg = document.querySelector(`#box-${id} .answmsg`);
          if (msg) frames.push({
            t: performance.now() - t0, bubble: box(msg), pics: [...msg.querySelectorAll("img.shot")].map(box),
            rings: msg.querySelectorAll(".tsq.over .tsqring").length, files: msg.querySelectorAll(".tsq").length,
            dl: [...msg.querySelectorAll(".dlbtn")].map(b => getComputedStyle(b).opacity),
          });
          if (!(window as unknown as { __stop?: boolean }).__stop) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, id);
      await (await page.waitForSelector(`#box-${id} .sendbtn`))!.click();
      await fx.until(page, id => document.querySelectorAll(`#box-${id} .answmsg .tsq.over`).length === 2, "a ring over each picture", 10000, id);
      await fx.until(page, id => !document.querySelector(`#box-${id} .answmsg .tsq`) && !!document.querySelector(`#box-${id} .answmsg`), "the message delivered", 40000, id);
      await fx.settle(600);
      await page.evaluate(() => { (window as unknown as { __stop: boolean }).__stop = true; });
      const frames = await page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);
      const first = frames.find(f => f.pics.length === 2)!;
      assert.ok(first, "the two pictures were never drawn in the bubble");
      const from = frames.indexOf(first);
      const during = frames.slice(from);
      assert.ok(during.length > 20, "too few frames to say: " + during.length);
      assert.ok(during.some(f => f.rings === 2), "no ring was over the pictures");
      assert.ok(during.some(f => f.rings === 0), "the rings did not go when the files landed");
      for (const f of during) {
        assert.deepEqual(f.pics, first.pics, "a picture moved or changed size at " + f.t.toFixed(0) + " ms");
        assert.equal(f.bubble, first.bubble, "the bubble changed size at " + f.t.toFixed(0) + " ms");
        if (f.rings > 0) assert.deepEqual(f.dl, f.dl.map(() => "0"), "a download button showed while its file went up");
      }
      // once the rings are gone they stay gone, and the box is still the one it was at the press
      const gone = during.findIndex(f => f.rings === 0);
      assert.ok(during.slice(gone).every(f => f.rings === 0), "a ring came back");
    } finally { if (cdp) await cdp.detach(); await page.close(); }
    assert.deepEqual(tab.problems.filter(p => !/Failed to load resource/.test(p)), []);
  });
}
