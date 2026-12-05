// A message sent while a file is still uploading says nothing in words about the
// upload, on the phone and on the Mac board alike. While a file goes up its square
// wears only the tray's own ring; when it did not go, the ring is turned into a
// small arrow that sends the message again, with a small cross beside it that takes
// the message back, both Lucide drawings in the notes' grey (white over a picture),
// and a file the board refused wears the red mark beside the cross, with no arrow.
// What the marks are called is for a screen reader only: aria-label, and no title
// that a pointer would show as a word. Played against a copied board and a test
// Chrome that is already running (compose-cdp-fixture.cts): it only connects, opens
// background tabs with their sound taken out and the board's chime muted, and closes
// the tabs it made. SEND_MARKS_SHOTS names a folder for close pictures, when a reader
// wants them.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { mkdir, readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const path: typeof import("node:path") = require("node:path");
const zlib: typeof import("node:zlib") = require("node:zlib");
const fx: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const SHOTS = process.env.SEND_MARKS_SHOTS || "";
const PAD = 1200000;   // bytes after a picture's end, so a file takes a while to go up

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
const HARBOR = png(360, 240, [24, 98, 120], [190, 224, 226]).toString("base64");
const DUSK = png(360, 240, [92, 46, 104], [244, 150, 98]).toString("base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n").toString("base64");

interface Face { name: string; phone: boolean; viewport: import("puppeteer-core").Viewport; route: (id: string) => string }
const FACES: Face[] = [
  { name: "phone", phone: true, viewport: { ...fx.PHONE, deviceScaleFactor: 3 }, route: id => "/m?box=" + id },
  { name: "Mac board", phone: false, viewport: { ...fx.DESKTOP, deviceScaleFactor: 3 }, route: () => "/" },
];

before(async () => { await fx.start(); });
after(async () => { await fx.stop(); });

type Tab = Awaited<ReturnType<typeof fx.open>>;
async function card(face: Face, ...replies: string[]): Promise<{ tab: Tab; id: string }> {
  const id = await fx.card("Marks " + face.name + " " + Date.now().toString(36), ...replies);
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
const typed = (tab: Tab, id: string, text: string) => tab.page.evaluate((id, text) => {
  els[id].ta.value = text;
  els[id].ta.dispatchEvent(new Event("input", { bubbles: true }));
}, id, text);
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
async function slow(tab: Tab, bytesPerSecond: number) {
  const cdp = await tab.page.target().createCDPSession();
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: bytesPerSecond });
  return cdp;
}
// a press is clicked once its bubble has stopped moving: the card's flights and settling shift it for a moment
async function press(tab: Tab, selector: string) {
  let last = "";
  for (let i = 0; i < 100; i++) {
    const now = await tab.page.evaluate(sel => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].join() : ""; }, selector);
    if (now !== "" && now === last) break;
    last = now;
    await fx.settle(120);
  }
  const button = await tab.page.$(selector);
  await button!.click();
}
const send = async (tab: Tab, id: string) => {
  const button = await tab.page.waitForSelector(`#box-${id} .sendbtn`);
  await button!.click();
};
// what the sent message shows of its files, read off the page
const shown = (tab: Tab, id: string) => tab.page.evaluate(id => {
  const msg = document.querySelector(`#box-${id} .answmsg`);
  const files = msg ? msg.querySelector(".answfiles") : null;
  const stray: string[] = [];
  for (const node of msg ? [...(files ? [files, ...files.querySelectorAll("*")] : []), ...msg.querySelectorAll(".tsq, .tsq *")] : [])
    for (const part of node.childNodes)
      if (part.nodeType === 3 && part.textContent!.trim() && !(node as Element).closest(".tsqkind, .tsqbang")) stray.push(part.textContent!.trim());
  return {
    all: msg ? msg.textContent! : null,
    note: !!(msg && msg.querySelector(".answup, .answupwords")),
    titles: msg ? [...msg.querySelectorAll(".tsq [title], .answfiles [title]")].length : 0,
    stray,
    squares: msg ? [...msg.querySelectorAll<HTMLElement>(".tsq")].map(sq => {
      const box = sq.getBoundingClientRect(), face = getComputedStyle(sq.querySelector(".tsqring")!), mark = getComputedStyle(sq.querySelector(".tsqbang")!);
      return {
        classes: [...sq.classList].filter(c => ["up", "queued", "wait", "done", "failed", "refused", "drawn", "over", "retry", "indet"].includes(c)),
        role: sq.getAttribute("role"),
        ring: face.opacity, mark: mark.display,
        buttons: [...sq.querySelectorAll<HTMLButtonElement>("button")].map(b => {
          const r = b.getBoundingClientRect(), svg = b.querySelector("svg"), s = svg && getComputedStyle(svg);
          return { act: b.dataset.act, label: b.getAttribute("aria-label"), text: b.textContent, color: getComputedStyle(b).color,
            paths: svg ? [...svg.querySelectorAll("path")].map(p => p.getAttribute("d")) : [],
            stroke: svg && svg.getAttribute("stroke-width"), caps: svg && svg.getAttribute("stroke-linecap"),
            drawn: s ? [s.width, s.height] : null, left: r.left - box.left, top: r.top - box.top, w: r.width, h: r.height };
        }),
        box: [box.width, box.height],
      };
    }) : [],
  };
}, id);
// a close picture of the message's files, with its words under them
async function picture(tab: Tab, id: string, name: string, above = 0) {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await fx.settle(500);
  const clip = await tab.page.evaluate((id, above) => {
    const msg = document.querySelector(`#box-${id} .answmsg`)!, r = msg.getBoundingClientRect();
    return { x: Math.max(0, r.left - 14), y: Math.max(0, r.top - 14 - above), width: r.width + 28, height: r.height + 28 + above };
  }, id, above);
  await tab.page.screenshot({ path: path.join(SHOTS, name + ".png"), clip });
}
// the copied board has no fonts or widget scripts, so those asks are answered 404
const problems = (tab: Tab) => tab.problems.filter(p => !/Failed to load resource/.test(p));
const NO_WORDS = /Sending|[0-9]%|Not sent|Try again|Remove|Waiting/;
const RETRY_PATHS = ["M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8", "M21 3v5h-5"];
const CROSS_PATHS = ["M18 6 6 18", "m6 6 12 12"];

for (const face of FACES) {
  test(`${face.name}: files going up show only their rings, and no words`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    const cdp = await slow(tab, 400000);
    try {
      await add(tab, id, [["Harbor.png", HARBOR, "image/png", PAD], ["Dusk.png", DUSK, "image/png", PAD], ["Quarterly notes.pdf", PDF, "application/pdf", PAD]]);
      await send(tab, id);
      await fx.until(page, id => document.querySelectorAll(`#box-${id} .answmsg .tsq`).length === 3, "three squares in the sent message", 10000, id);
      // a ring with a fifth of its file gone: the arc's dash is drawn from the file's own count
      await fx.until(page, id => [...document.querySelectorAll<SVGElement>(`#box-${id} .answmsg .tsq.up .arc`)]
        .some(arc => arc.style.strokeDashoffset !== "" && parseFloat(arc.style.strokeDashoffset) < 65.97 * 0.8), "a ring with some of its file gone", 30000, id);
      const seen = await shown(tab, id);
      assert.equal(seen.squares.length, 3);
      for (const sq of seen.squares) {
        assert.ok(sq.classes.some(c => ["up", "queued", "wait"].includes(c)), "a square is not on its way: " + sq.classes);
        assert.equal(sq.ring, "1", "the ring shows while the file goes up");
        assert.equal(sq.buttons.length, 0, "nothing is pressed on a file that is going up");
      }
      assert.equal(seen.note, false, "a line of words stands under the files");
      assert.deepEqual(seen.stray, [], "words stand among the files");
      assert.equal(seen.titles, 0, "a title would show a word on hover");
      assert.doesNotMatch(seen.all!, NO_WORDS);
      await picture(tab, id, face.name.replace(" ", "-").toLowerCase() + "-uploading");
      // the message goes when its files are stored
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await fx.until(page, id => !document.querySelector(`#box-${id} .answmsg .tsq`) && !!document.querySelector(`#box-${id} .answmsg`), "the message sent with its files", 30000, id);
      const state: BrowserFixtureBoardState = await (await fetch(fx.origin() + "/state")).json();
      assert.ok(JSON.stringify(state).includes("Harbor.png"), "the board holds the message with its files");
    } finally { await cdp.detach(); await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a file that did not go has its ring turned into an arrow, with a cross beside it, and no words`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    try {
      await cut(tab, 1000);
      await add(tab, id, [["Harbor.png", HARBOR, "image/png", 3000], ["Quarterly notes.pdf", PDF, "application/pdf", 3000]]);
      await send(tab, id);
      await fx.until(page, id => document.querySelectorAll(`#box-${id} .answmsg .tsq.failed .answact`).length === 4, "both squares marked as not gone", 30000, id);
      await fx.settle(300);
      const seen = await shown(tab, id);
      assert.equal(seen.note, false);
      assert.deepEqual(seen.stray, []);
      assert.equal(seen.titles, 0);
      assert.doesNotMatch(seen.all!, NO_WORDS);
      assert.equal(seen.squares.length, 2);
      for (const sq of seen.squares) {
        assert.equal(sq.role, "group", "an image role would hide the buttons from a screen reader");
        assert.equal(sq.ring, "0", "the ring has turned into the arrow");
        assert.equal(sq.mark, "none", "no red mark stands where the arrow is");
        assert.deepEqual(sq.buttons.map(b => [b.act, b.label, b.text]), [["retry", "Send again", ""], ["cross", "Remove", ""]]);
        const [retry, cross] = sq.buttons;
        assert.deepEqual(retry.paths, RETRY_PATHS, "Lucide's rotate-cw");
        assert.deepEqual(cross.paths, CROSS_PATHS, "Lucide's x");
        for (const b of sq.buttons) {
          assert.equal(b.stroke, "2");
          assert.equal(b.caps, "round");
          assert.ok(b.w >= 26 * 0.9 && b.h >= 26 * 0.9, "a press smaller than a thumb's: " + b.w + " x " + b.h);
          assert.ok(b.left >= 0 && b.left + b.w <= sq.box[0] + 0.5, "a press stands outside its square");
        }
        // side by side, centred in the square or over the picture; over a document's line the pair stands at its right end
        if (!sq.classes.includes("over") || sq.classes.includes("drawn"))
          assert.ok(Math.abs((retry.left + cross.left + cross.w) / 2 - sq.box[0] / 2) < 1, "the pair is not centred");
        else assert.ok(cross.left + cross.w <= sq.box[0] + 0.5 && cross.left + cross.w > sq.box[0] - 30, "the pair is not at the line's right end");
        assert.ok(cross.left > retry.left + retry.w - 1, "the cross is not beside the arrow");
        if (sq.classes.includes("drawn")) assert.equal(retry.color, "rgb(255, 255, 255)", "over a picture the drawings are white");
        else assert.notEqual(retry.color, "rgb(255, 255, 255)", "on the plain square the drawings are grey");
      }
      assert.deepEqual(seen.squares.map(sq => sq.classes.includes("drawn")), [true, false], "a picture, and a file with no picture");
      await picture(tab, id, face.name.replace(" ", "-").toLowerCase() + "-failed");

      // on the Mac, and only there, a pointer at rest on an icon has the board's hover label name it
      if (!face.phone) {
        await page.addScriptTag({ content: await readFile(path.join(__dirname, "..", "hover-labels.js"), "utf8") });
        for (const [act, tip] of [["retry", "Send Again"], ["cross", "Remove"]]) {
          const point = await page.evaluate((id, act) => {
            const r = document.querySelector(`#box-${id} .answmsg .tsq:last-child .answact[data-act="${act}"]`)!.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          }, id, act);
          await page.mouse.move(point.x - 40, point.y - 40);
          await page.mouse.move(point.x, point.y);
          await fx.until(page, tip => document.querySelector(".hl-tip.on")?.textContent?.includes(tip) === true, "the hover label " + tip, 5000, tip);
          if (act === "retry") await picture(tab, id, "mac-board-failed-hover", 56);
        }
        await page.mouse.move(2, 2);
      }

      // the arrow tries again, and the message goes with its files
      await page.evaluate(() => (window as unknown as { __uncut: () => void }).__uncut());
      await press(tab, `#box-${id} .answmsg .tsq .answact[data-act="retry"]`);
      await fx.until(page, id => !document.querySelector(`#box-${id} .answmsg .tsq`), "the message sent once the files went", 30000, id);
      const state: BrowserFixtureBoardState = await (await fetch(fx.origin() + "/state")).json();
      assert.ok(JSON.stringify(state).includes("Quarterly"), "the board holds the message with its files");
    } finally { await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: the card is grey from the press while its file goes up, yellow while the message is marked not sent, and grey again on the arrow`, async () => {
    const { tab, id } = await card(face, "An answer from the agent");
    const { page } = tab;
    // the card's colour as the page last drew it (cardState, which the list and the box are both painted from)
    const colour = () => page.evaluate(id => cardState(lastState!.boxes.find(b => b.id === id)!), id);
    try {
      await fx.until(page, id => cardState(lastState!.boxes.find(b => b.id === id)!) === "yours", "the card waiting on the reader", 15000, id);
      await cut(tab, 1000);
      await add(tab, id, [["Harbor.png", HARBOR, "image/png", 3000]]);
      await typed(tab, id, "Words over a picture");
      await send(tab, id);
      assert.equal(await colour(), "queued", "the card was not grey at the press");
      assert.equal(await page.evaluate(id => document.querySelectorAll(`#box-${id} .answmsg .tsq`).length, id), 1, "the file is not under the message");
      // the file's tries run out: nobody is trying the message, and the card is as the board has it
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answmsg .tsq.failed .answact[data-act="retry"]`), "the arrow", 30000, id);
      assert.equal(await colour(), "yours", "a message marked not sent kept its card grey");
      // the arrow: it is being sent again, and it goes once its file is in
      await page.evaluate(() => (window as unknown as { __uncut: () => void }).__uncut());
      await press(tab, `#box-${id} .answmsg .tsq .answact[data-act="retry"]`);
      assert.equal(await colour(), "queued", "the message tried again left its card yellow");
      await fx.until(page, id => !document.querySelector(`#box-${id} .answmsg .tsq`), "the message sent once its file went", 30000, id);
      await fx.until(page, id => cardState(lastState!.boxes.find(b => b.id === id)!) === "queued", "the board's own grey", 15000, id);
    } finally { await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: the cross takes a message that did not go back to the typing row`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    try {
      await cut(tab, 1000);
      await add(tab, id, [["Dusk.png", DUSK, "image/png", 3000]]);
      await typed(tab, id, "Take this back");
      await send(tab, id);
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answmsg .tsq.failed .answact[data-act="cross"]`), "the cross", 30000, id);
      await press(tab, `#box-${id} .answmsg .tsq .answact[data-act="cross"]`);
      await fx.until(page, id => els[id].ta.value === "Take this back" && els[id].trayItems.length === 1 && !document.querySelector(`#box-${id} .answmsg`),
        "the words and the file back in the row", 10000, id);
    } finally { await page.close(); }
    assert.deepEqual(problems(tab), []);
  });

  test(`${face.name}: a file the board refuses shows its red mark beside the cross, with no arrow`, async () => {
    const { tab, id } = await card(face);
    const { page } = tab;
    try {
      // the upload is held back until the send is pressed, so the file is still on its way then
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.setRequestInterception(true);
      page.on("request", request => {
        if (new URL(request.url()).pathname === "/upload" && request.method() === "POST") held.then(() => request.continue());
        else request.continue();
      });
      await add(tab, id, [["fake.mp4", Buffer.from("not a video at all").toString("base64"), "video/mp4", 0]]);
      await send(tab, id);
      await fx.until(page, id => document.querySelectorAll(`#box-${id} .answmsg .tsq`).length === 1, "the square in the sent message", 10000, id);
      release();
      await fx.until(page, id => !!document.querySelector(`#box-${id} .answmsg .tsq.refused .answact[data-act="cross"]`), "the refused square with its cross", 30000, id);
      const seen = await shown(tab, id);
      const [sq] = seen.squares;
      assert.equal(sq.buttons.length, 1, "only the cross");
      assert.equal(sq.buttons[0].act, "cross");
      assert.equal(sq.mark, "block", "the red mark stands where the arrow would");
      assert.doesNotMatch(seen.all!, NO_WORDS);
      const [cross, mark] = await page.evaluate(id => {
        const sq = document.querySelector(`#box-${id} .answmsg .tsq.refused`)!;
        const x = sq.querySelector(".answact")!.getBoundingClientRect(), m = sq.querySelector(".tsqbang")!.getBoundingClientRect();
        return [x.left + x.width / 2, m.left + m.width / 2];
      }, id);
      assert.ok(mark < cross, "the red mark stands left of the cross");
      await picture(tab, id, face.name.replace(" ", "-").toLowerCase() + "-refused");
    } finally { await page.close(); }
    assert.deepEqual(problems(tab), []);
  });
}
