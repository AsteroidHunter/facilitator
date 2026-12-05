// A message sent while its files are still going up is cut to its first lines, with the fade and
// the small arrow, as every sent message is, on the phone and on the Mac board alike: from the press,
// while the files go up, after they land and the message says Delivered, and when a message is sent
// behind it. The row of squares of the files the page cannot draw yet (a video it has no still
// of) stands whole at the head of the bubble, the cut counts from its foot, and a square's ring, arrow
// and cross are never under the cut. A dictated message wears its microphone before its first
// word, not inside the square. Played against a copied board and a test Chrome that is already running
// (compose-cdp-fixture.cts): it only connects, opens background tabs with their sound taken out, and
// closes the tabs it made. SENT_ATTACHED_SHOTS names a folder for pictures, when a reader wants them.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { mkdir }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const fx: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const SHOTS = process.env.SENT_ATTACHED_SHOTS || "";
const PAD = 1200000;   // bytes after a file's own, so it takes a while to go up

// a picture to look at, as a PNG, in a node's own deflate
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
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++)
        raw[y * (width * 3 + 1) + 1 + x * 3 + c] = Math.round(from[c] + (to[c] - from[c]) * (x / width + y / height) / 2);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head),
    chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const HARBOR = png(360, 240, [24, 98, 120], [190, 224, 226]).toString("base64");
// a video no decoder in the test Chrome takes: an MP4's first box and bytes that are no stream, so the
// page has no still of it, as it has none of a recording some phones make
const VIDEO = Buffer.concat([Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31]),
  Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 73 + 41) % 256))]).toString("base64");
// dictated words, a few lines long on either face
const WORDS = "Look at how the two panes scroll on their own, and there is a wide gap of empty room between them, " +
  "which works for the first thing I raised, but it still leaves the size question open once a card holds a " +
  "long run of files or several folded notes tucked inside one of them. So how could this go, and which of " +
  "the choices would you pick?";

interface Face { name: string; phone: boolean; viewport: import("puppeteer-core").Viewport; route: (id: string) => string }
const FACES: Face[] = [
  { name: "phone", phone: true, viewport: { ...fx.PHONE, deviceScaleFactor: 2 }, route: id => "/m?box=" + id },
  { name: "Mac board", phone: false, viewport: { ...fx.DESKTOP, deviceScaleFactor: 1 }, route: () => "/" },
];

before(async () => { await fx.start(); });
after(async () => { await fx.stop(); });

type Tab = Awaited<ReturnType<typeof fx.open>>;
async function card(face: Face): Promise<{ tab: Tab; id: string }> {
  const id = await fx.card("Attached " + face.name + " " + Date.now().toString(36), "An answer from the agent");
  const tab = await fx.open(face.route(id), face.viewport, { quiet: true });
  if (face.phone) await fx.pickPhoneCard(tab.page, id); else await fx.pickDesktopCard(tab.page, id);
  await tab.page.evaluate(id => select(id), id);
  // the pause between tries is the messages' own; a test need not sit it out
  await tab.page.evaluate(() => { window.backoffMs = () => 60; });
  return { tab, id };
}
type Pick = [name: string, b64: string, type: string, pad: number];
const add = (tab: Tab, id: string, files: Pick[]) => tab.page.evaluate((id, files) => trayAdd(id, files.map(([name, b64, type, pad]) =>
  new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0)), new Uint8Array(pad)], name, { type }))), id, files);
// the words as speech to text puts them in the row, so the message is dictated and wears the microphone
const dictate = (tab: Tab, id: string, text: string) => tab.page.evaluate((id, text) => !!ComposeFormat.insertWords(els[id].ta, text), id, text);
const typed = (tab: Tab, id: string, text: string) => tab.page.evaluate((id, text) => {
  els[id].ta.value = text;
  els[id].ta.dispatchEvent(new Event("input", { bubbles: true }));
}, id, text);
const send = async (tab: Tab, id: string) => {
  const button = await tab.page.waitForSelector(`#box-${id} .sendbtn`);
  await button!.click();
};
async function slow(tab: Tab, bytesPerSecond: number) {
  const cdp = await tab.page.target().createCDPSession();
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: bytesPerSecond });
  return cdp;
}
const fast = (cdp: import("puppeteer-core").CDPSession) =>
  cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
// the next n uploads are cut before the board hears them, and then they are not
function cut(tab: Tab, n: number) {
  return tab.page.evaluate(n => {
    const open = XMLHttpRequest.prototype.open;
    let left = n;
    (window as unknown as { __uncut: () => void }).__uncut = () => { left = 0; };
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      if (left > 0 && String(url).startsWith("/upload?")) { left--; url = "http://127.0.0.1:9/upload"; }
      return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof open;
  }, n);
}
// the page has no still of the video: the premise of every case here
async function noStill(tab: Tab, id: string, kind: string) {
  await fx.settle(2200);
  const stills: [string, boolean][] = await tab.page.evaluate(id => els[id].trayItems.map((it: { kind: string; still?: unknown }): [string, boolean] => [it.kind, !!it.still]), id);
  assert.ok(stills.some(([k]) => k === kind), "the tray has no " + kind);
  assert.equal(stills.find(([k]) => k === kind)![1], false, "the page made a still of the " + kind + ", so it is no case of one it cannot draw");
}

// the newest sent bubble as the page draws it. shown and whole are in the screen's pixels, stop and
// head in the sheet's, the pixels the cut is counted in
const read = (tab: Tab, id: string) => tab.page.evaluate(id => {
  const panels = [...document.querySelectorAll<HTMLElement>(`#box-${id} .answered.sent`)];
  const panel = panels[panels.length - 1];
  if (!panel) return null;
  const clip = panel.querySelector<HTMLElement>(".answclip")!, stack = panel.querySelector<HTMLElement>(".answstack")!;
  const frame = clip.getBoundingClientRect();
  const files = stack.querySelector<HTMLElement>(":scope > .answmsg > .answfiles");
  const via = panel.querySelector(".answvia");
  const next = via && via.nextSibling ? (via.nextSibling.textContent || "").trim().slice(0, 6) : "";
  const buttons = [...stack.querySelectorAll<HTMLElement>(".answfiles .answact, .tsq.over .answact")].map(button => {
    const r = button.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
    return { act: button.dataset.act, inside: r.top >= frame.top - .5 && r.bottom <= frame.bottom + .5, pressable: !!hit && (hit === button || button.contains(hit)) };
  });
  const rings = [...stack.querySelectorAll<HTMLElement>(".tsq.over.drawn .tsqring")].map(ring => {
    const r = ring.getBoundingClientRect();
    return r.top >= frame.top - .5 && r.bottom <= frame.bottom + .5;
  });
  return {
    rows: stack.children.length,
    more: panel.classList.contains("more"), open: panel.classList.contains("open"), motion: panel.classList.contains("motion"),
    shown: frame.height, whole: stack.getBoundingClientRect().height,
    stop: clip.style.getPropertyValue("--answ-stop"), head: clip.style.getPropertyValue("--answ-head"),
    line: parseFloat(getComputedStyle(clip).lineHeight),
    arrow: getComputedStyle(panel.querySelector(".answfoot")!).display,
    mark: panel.getAttribute("data-mark") || "",
    squares: files ? files.children.length : 0,
    squareFoot: files ? files.getBoundingClientRect().bottom - frame.top : 0,
    layer: !!panel.querySelector(".sentreword"),
    viaIn: !!(via && files && files.contains(via)),
    viaAfter: !!(via && files && (files.compareDocumentPosition(via) & Node.DOCUMENT_POSITION_FOLLOWING)),
    next, buttons, rings,
  };
}, id);
type Read = NonNullable<Awaited<ReturnType<typeof read>>>;
// the height of the newest sent bubble every 100 ms, from here to its end
async function watch(tab: Tab, id: string) {
  await tab.page.evaluate(id => {
    const seen: { t: number; shown: number; whole: number; more: boolean; open: boolean }[] = [];
    const w = window as unknown as { __seen: typeof seen; __timer: number };
    w.__seen = seen;
    const t0 = performance.now();
    w.__timer = window.setInterval(() => {
      const panels = [...document.querySelectorAll<HTMLElement>(`#box-${id} .answered.sent`)];
      const panel = panels[panels.length - 1];
      if (!panel) return;
      seen.push({ t: Math.round(performance.now() - t0), shown: panel.querySelector(".answclip")!.getBoundingClientRect().height,
        whole: panel.querySelector(".answstack")!.getBoundingClientRect().height, more: panel.classList.contains("more"), open: panel.classList.contains("open") });
    }, 100);
  }, id);
}
const unwatch = (tab: Tab) => tab.page.evaluate(() => {
  const w = window as unknown as { __seen: { t: number; shown: number; whole: number; more: boolean; open: boolean }[]; __timer: number };
  clearInterval(w.__timer);
  return w.__seen;
});
async function picture(tab: Tab, id: string, name: string) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await fx.settle(500);
  await tab.page.screenshot({ path: path.join(SHOTS, name + ".png") });
}
const problems = (tab: Tab) => tab.problems.filter(p => !/Failed to load resource/.test(p));
const landed = (tab: Tab, id: string) => fx.until(tab.page, id => !!document.querySelector(`#box-${id} .answered.sent`) &&
  !document.querySelector(`#box-${id} .answmsg[data-pend]`), "the message sent with its files", 40000, id);
const tag = (face: Face) => face.name.replace(" ", "-").toLowerCase();

for (const face of FACES) {
  test(`${face.name}: a dictated message with a video the page has no still of is cut from the press until after Delivered`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    const cdp = await slow(tab, 120000);
    try {
      await add(tab, id, [["ScreenRecording.mp4", VIDEO, "video/mp4", PAD]]);
      await noStill(tab, id, "video");
      assert.equal(await dictate(tab, id, WORDS), true, "the words were not put in as dictated");
      await watch(tab, id);
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answered.sent .answmsg[data-pend] > .answfiles`), "the square in the sent message", 10000, id);
      await fx.settle(700);
      const up = (await read(tab, id))!;
      assert.equal(up.squares, 1, "the video is not a square");
      // cut, with the fade and the arrow, and shorter than its whole
      assert.equal(up.more, true, "the bubble is not cut");
      assert.equal(up.open, false);
      assert.ok(up.shown < up.whole - 20, `the bubble shows ${up.shown} of ${up.whole}`);
      assert.notEqual(up.arrow, "none", "the arrow is not there");
      // the row of squares stands whole, and under it the two lines the bubble shows with no row
      assert.ok(up.squareFoot <= up.shown + .5, "the square is under the cut");
      assert.match(up.stop, /^[0-9.]+px$/);
      assert.match(up.head, /^[0-9.]+px$/);
      assert.ok(Math.abs(parseFloat(up.stop) - parseFloat(up.head) - 2 * up.line) <= 1.5,
        `the preview under the squares is ${parseFloat(up.stop) - parseFloat(up.head)} px, not two lines of ${up.line}`);
      // the microphone stands before the first word, outside the square
      assert.equal(up.viaIn, false, "the microphone stands inside the square");
      assert.equal(up.viaAfter, true, "the microphone is not after the squares");
      assert.equal(up.next, "Notice", "the microphone is not before the first word");
      await picture(tab, id, tag(face) + "-uploading");
      // a press opens it and a second cuts it back
      await page.click(`#box-${id} .answered.sent .answfoot`);
      await fx.until(page, id => document.querySelector(`#box-${id} .answered.sent`)!.classList.contains("open"), "the bubble opened by a press", 5000, id);
      await fx.settle(600);
      const open = (await read(tab, id))!;
      // the phone caps an opened bubble at the room the card has and lets it scroll, so it shows more, not always all
      assert.ok(open.shown > up.shown + 40, `the opened bubble shows ${open.shown}, no more than the cut's ${up.shown}`);
      await page.click(`#box-${id} .answered.sent .answfoot`);
      await fx.until(page, id => !document.querySelector(`#box-${id} .answered.sent`)!.classList.contains("open"), "the bubble cut back by a press", 5000, id);
      await fx.settle(600);
      assert.equal((await read(tab, id))!.more, true);
      // the chord for the bottom bubble does the same
      await page.evaluate(id => els[id].ta.focus(), id);
      await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("KeyS");
      await page.keyboard.up("Shift"); await page.keyboard.up("Control");
      await fx.until(page, id => document.querySelector(`#box-${id} .answered.sent`)!.classList.contains("open"), "the bubble opened by Control+Shift+S", 5000, id);
      await page.keyboard.down("Control"); await page.keyboard.down("Shift"); await page.keyboard.press("KeyS");
      await page.keyboard.up("Shift"); await page.keyboard.up("Control");
      await fx.until(page, id => !document.querySelector(`#box-${id} .answered.sent`)!.classList.contains("open"), "the bubble cut back by Control+Shift+S", 5000, id);
      await fx.settle(600);

      // the file lands: the bubble stays cut through the change of its row and after
      await fast(cdp);
      await landed(tab, id);
      await fx.settle(6000);
      const done = (await read(tab, id))!;
      assert.equal(done.layer, false, "the change's layer is still over the bubble");
      assert.equal(done.more, true, "the bubble is whole once its file is in");
      assert.ok(done.shown < done.whole - 20, `the bubble shows ${done.shown} of ${done.whole} after its file landed`);
      await picture(tab, id, tag(face) + "-landed");
      const seen = await unwatch(tab);
      assert.ok(seen.length > 30, "the height was read " + seen.length + " times");
      const whole = seen.filter(s => !s.open && s.shown >= s.whole - 1);
      assert.deepEqual(whole, [], "the bubble showed whole at " + JSON.stringify(whole.slice(0, 3)));
    } finally { await cdp.detach(); await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a video with no words shows its square whole, with no arrow, and its player cut once it is in`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    const cdp = await slow(tab, 120000);
    try {
      await add(tab, id, [["ScreenRecording.mp4", VIDEO, "video/mp4", PAD]]);
      await noStill(tab, id, "video");
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answered.sent .answmsg[data-pend] > .answfiles`), "the square in the sent message", 10000, id);
      await fx.settle(700);
      const up = (await read(tab, id))!;
      assert.equal(up.more, false, "a square alone is cut");
      assert.equal(up.arrow, "none", "a square alone has an arrow");
      assert.ok(up.shown >= up.whole - 1, `the square shows ${up.shown} of ${up.whole}`);
      assert.ok(up.squareFoot <= up.shown + .5, "the square is under the cut");
      await fast(cdp);
      await landed(tab, id);
      await fx.settle(4000);
      const done = (await read(tab, id))!;
      assert.equal(done.more, true, "the player stands whole once the file is in");
      assert.ok(done.shown < done.whole - 20, `the player shows ${done.shown} of ${done.whole}`);
    } finally { await cdp.detach(); await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a picture drawn under the squares is cut through, with its ring inside the part shown`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    const cdp = await slow(tab, 120000);
    try {
      await add(tab, id, [["Harbor.png", HARBOR, "image/png", PAD], ["ScreenRecording.mp4", VIDEO, "video/mp4", PAD]]);
      await fx.until(page, id => els[id].trayItems.length === 2 && els[id].trayItems.some((it: { kind: string; still?: unknown }) => it.kind === "image" && !!it.still),
        "the picture decoded in the tray", 15000, id);
      await noStill(tab, id, "video");
      await typed(tab, id, WORDS);
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answered.sent .answmsg[data-pend] > .answfiles`) &&
        !!document.querySelector(`#box-${id} .answered.sent .tsq.over.drawn`), "the square and the drawn picture in the sent message", 10000, id);
      await fx.settle(700);
      const up = (await read(tab, id))!;
      assert.equal(up.more, true, "the bubble is not cut");
      assert.ok(up.shown < up.whole - 20, `the bubble shows ${up.shown} of ${up.whole}`);
      assert.ok(up.squareFoot <= up.shown + .5, "the square is under the cut");
      assert.deepEqual(up.rings, [true], "the picture's ring is not inside the part shown");
      await picture(tab, id, tag(face) + "-picture-and-video");
      await fast(cdp);
      await landed(tab, id);
      await fx.settle(4000);
      const done = (await read(tab, id))!;
      assert.equal(done.more, true);
      assert.ok(done.shown < done.whole - 20, `the bubble shows ${done.shown} of ${done.whole} after its files landed`);
    } finally { await cdp.detach(); await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a message sent behind one that is uploading joins it and is cut`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    const cdp = await slow(tab, 80000);
    try {
      await add(tab, id, [["ScreenRecording.mp4", VIDEO, "video/mp4", PAD]]);
      await noStill(tab, id, "video");
      await typed(tab, id, "A short note with the video.");
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answered.sent .answmsg[data-pend] > .answfiles`), "the square in the sent message", 10000, id);
      await fx.settle(1500);
      await typed(tab, id, WORDS);
      await send(tab, id);
      await fx.settle(3500);
      const up = (await read(tab, id))!;
      assert.equal(up.rows, 2, "the second message did not join the bubble");
      assert.equal(up.more, true, "the joined bubble is not cut");
      assert.ok(up.shown < up.whole - 20, `the joined bubble shows ${up.shown} of ${up.whole}`);
      assert.ok(up.squareFoot <= up.shown + .5, "the square is under the cut");
      await fast(cdp);
      await landed(tab, id);
      await fx.settle(4000);
      const done = (await read(tab, id))!;
      assert.equal(done.more, true, "the joined bubble is whole once the file is in");
      assert.ok(done.shown < done.whole - 20, `the joined bubble shows ${done.shown} of ${done.whole} after the file landed`);
    } finally { await cdp.detach(); await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a video that did not go keeps its arrow and cross whole and pressable in the cut bubble`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    try {
      await cut(tab, 1000);
      await add(tab, id, [["ScreenRecording.mp4", VIDEO, "video/mp4", 3000]]);
      await noStill(tab, id, "video");
      await dictate(tab, id, WORDS);
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answered.sent .answmsg .tsq.failed .answact[data-act="retry"]`), "the arrow", 30000, id);
      await fx.settle(1500);
      const failed = (await read(tab, id))!;
      if (face.phone) {
        // the phone opens a bubble holding a failed send once, so the mark is seen, and a press cuts it back
        assert.equal(failed.open, true, "the phone did not open the bubble for the failed send");
        await page.click(`#box-${id} .answered.sent .answfoot`);
        await fx.until(page, id => !document.querySelector(`#box-${id} .answered.sent`)!.classList.contains("open"), "the bubble cut back", 5000, id);
        await fx.settle(2500);
      }
      const now = (await read(tab, id))!;
      assert.equal(now.more, true, "the bubble is not cut");
      assert.equal(now.open, false, "the bubble opened again after it was cut back");
      assert.ok(now.shown < now.whole - 20, `the bubble shows ${now.shown} of ${now.whole}`);
      assert.deepEqual(now.buttons.map(b => b.act), ["retry", "cross"]);
      for (const b of now.buttons) {
        assert.equal(b.inside, true, "the " + b.act + " is under the cut");
        assert.equal(b.pressable, true, "the " + b.act + " cannot be pressed");
      }
      await picture(tab, id, tag(face) + "-failed");
      // the arrow sends it again, and it goes
      await page.evaluate(() => (window as unknown as { __uncut: () => void }).__uncut());
      await page.click(`#box-${id} .answered.sent .answfiles .answact[data-act="retry"]`);
      await landed(tab, id);
      const state: BrowserFixtureBoardState = await (await fetch(fx.origin() + "/state")).json();
      assert.ok(JSON.stringify(state).includes("ScreenRecording"), "the board holds the message with its file");
    } finally { await page.close(); }
    assert.deepEqual(problems(tab), []);
  });
}
