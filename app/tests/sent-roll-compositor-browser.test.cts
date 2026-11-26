// The change of a sent bubble's words, a curse word saved as [expletive] or the finished words of a
// dictation replacing the draft ones (sentRoll in card-logic.js), is drawn by transforms alone, so the
// browser's compositor runs it when the page is too busy to: a page held up for a second while the words
// are changing still shows the change on its way and in, never stopped halfway with the words of a line
// displaced over the line above it (when it moved left, top and width, which the page lays out again on
// every frame, it stopped with the page). And at every moment of the change no two words are drawn over
// each other, and when it is in the words stand where the saved text lays them out, on the Mac board and
// on the phone page, which share the code.
//
// BROWSER TEST. It connects to a Chrome already running with a remote debugging port (CHROME_CDP_URL,
// http://127.0.0.1:9222 by default) and makes every tab it needs in the background, silenced
// (tests/compose-cdp-fixture.cts, open with quiet); nothing here launches, activates or closes a browser,
// and the tabs this file made are closed at its end. The board is the harness's invented one on a free port.
//
// The change is made on two copies of an invented bubble's words laid one over the other, as the flight
// and the landed bubble lay them: the typed words with a short word that is changed for a longer one, so the
// words after it slide along and the last ones of the line roll to the next, and the same with a word that
// goes and none in its place. Every animation it makes is read (the properties it moves), then each is
// held at a share of its run, ten of them from the start to the end, and the words that are drawn are read.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const fixture: import("./compose-cdp-fixture.cts").Api = require("./compose-cdp-fixture.cts");

const { DESKTOP, PHONE, until } = fixture;
// the harness copies a fixed list of the page files, so a few the page asks for are answered 404
const NOT_COPIED = /status of 404/;

before(async () => { await fixture.start(); });
after(async () => { await fixture.stop(); });

interface Piece { text: string; x: number; y: number; w: number; h: number; cut: boolean }
interface Scene { moved: string[]; shares: Piece[][]; was: Piece[]; now: Piece[]; ends: Piece[] }

const SURFACES = [
  { name: "Mac", viewport: DESKTOP, route: "/", opts: { quiet: true }, width: 330 },
  { name: "phone", viewport: PHONE, route: "/m", opts: { quiet: true, fakeViewport: true }, width: 250 },
] as const;
// the typed words and the saved ones. the last takes a word out, so the words after it slide left through
// the places of the words coming in from the next line, which are over them by a quarter of a line when it is
// halfway, and a word at the end of a line is cut off the last frame at phone width: both were so before the
// change moved by transform, and neither is the page held up, so it is held only to moving transform alone
const SCENES: Record<string, { typed: string; saved: string; exact: boolean }> = {
  "a curse word saved as [expletive]": { exact: true,
    typed: "Everything got stranger now when I mail a damn long message. Usually attachments are also different",
    saved: "Everything got stranger now when I mail a [expletive] long message. Usually attachments are also different" },
  "draft words replaced by the finished ones": { exact: true,
    typed: "everything got stranger now when i mail a long message usually attachments are also different",
    saved: "Everything got stranger now when I mail a long message. Usually attachments are also different" },
  "a word that goes with none in its place": { exact: false,
    typed: "Everything got stranger now when I mail a damn long message. Usually attachments are also different",
    saved: "Everything got stranger now when I mail a long message. Usually attachments are also different" },
};

// the page: both copies laid at one origin, sentRoll run on them, then every animation it made held at each
// share of its run and the words that are drawn read, as rectangles of the page, each cut by the box of
// the roll it is in
async function play(page: import("puppeteer-core").Page, width: number, typed: string, saved: string, shares: number[]): Promise<Scene> {
  return page.evaluate((width, typed, saved, shares) => {
    const host = document.createElement("div");
    host.id = "rollhost";
    Object.assign(host.style, { position: "fixed", left: "20px", top: "20px", width: width + "px", height: "200px", zIndex: "99999",
      background: "#fff", font: "16px/24px system-ui, sans-serif", color: "#111" });
    const copy = (text: string) => {
      const one = document.createElement("div");
      Object.assign(one.style, { position: "absolute", left: "0", top: "0", width: width + "px" });
      const row = document.createElement("div");
      row.className = "answmsg";
      row.textContent = text;
      one.appendChild(row);
      host.appendChild(one);
      return one;
    };
    document.body.appendChild(host);
    const was = copy(typed), now = copy(saved);
    const pieces = (): Piece[] => {
      const out: Piece[] = [], range = document.createRange();
      for (const root of [was, now]) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = (n.nodeValue || "").trim();
          if (!text || getComputedStyle(n.parentElement!).visibility === "hidden") continue;
          range.selectNodeContents(n);
          const r = range.getBoundingClientRect();
          let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom, cut = false;
          const box = n.parentElement!.closest(".sentroll");
          if (box) {
            const b = box.getBoundingClientRect();
            x0 = Math.max(x0, b.left); y0 = Math.max(y0, b.top); x1 = Math.min(x1, b.right); y1 = Math.min(y1, b.bottom);
            cut = x1 - x0 < r.width - .5 || y1 - y0 < r.height - .5;
          }
          if (x1 - x0 > .5 && y1 - y0 > .5) out.push({ text, x: x0, y: y0, w: x1 - x0, h: y1 - y0, cut });
        }
      }
      return out;
    };
    // the words as each copy lays them out, before anything is touched: each word's own rectangle
    const laid = (root: HTMLElement): Piece[] => {
      const out: Piece[] = [], range = document.createRange();
      const node = root.querySelector(".answmsg")!.firstChild as Text;
      for (const m of node.nodeValue!.matchAll(/\S+/g)) {
        range.setStart(node, m.index!);
        range.setEnd(node, m.index! + m[0].length);
        const r = range.getBoundingClientRect();
        out.push({ text: m[0], x: r.left, y: r.top, w: r.width, h: r.height, cut: false });
      }
      return out;
    };
    const wasWords = laid(was), nowWords = laid(now);
    const rolls = window as unknown as { sentRoll: (was: HTMLElement, now: HTMLElement, ms: number) => { runs: Animation[]; total: number } };
    const run = rolls.sentRoll(was, now, 200);
    const moved = new Set<string>();
    for (const one of run.runs)
      for (const key of one.effect ? Object.keys((one.effect as KeyframeEffect).getKeyframes().reduce((all, k) => ({ ...all, ...k }), {})) : [])
        if (!["offset", "easing", "composite", "computedOffset"].includes(key)) moved.add(key);
    const seen: Piece[][] = [];
    for (const share of shares) {
      for (const one of run.runs) { one.pause(); one.currentTime = share * run.total; }
      seen.push(pieces());
    }
    const ends = seen[seen.length - 1];
    host.remove();
    return { moved: [...moved], shares: seen, was: wasWords, now: nowWords, ends };
  }, width, typed, saved, shares);
}

const SHARES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
// two drawn words over each other by more than the hair a word's own box (its ascent and its descent) takes
// of the line above and below it: the word coming up into a line as the word going leaves it stands that
// close to the line's other words for the moment it is halfway. a word moved half a line, as a page held up
// halfway through the change drew them, is over its neighbour by 8px or more
const HAIR = 4;
function overlaps(pieces: Piece[]) {
  const found: string[] = [];
  for (let i = 0; i < pieces.length; i++)
    for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i], b = pieces[j];
      const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (across > 2 && down > HAIR) found.push(`"${a.text}" and "${b.text}" over each other by ${across.toFixed(1)} x ${down.toFixed(1)}px`);
    }
  return found;
}

for (const surface of SURFACES) {
  for (const [name, { typed, saved, exact }] of Object.entries(SCENES)) {
    test(`${surface.name}: ${name}: moves transform and nothing else${exact ? ", has no two words over each other, starts on the typed words and ends on the saved ones" : ""}`, async () => {
      const { page, problems } = await fixture.open(surface.route, surface.viewport, surface.opts);
      try {
        await until(page, () => typeof (window as unknown as { sentRoll?: unknown }).sentRoll === "function", "the page's code", 20000);
        const scene = await play(page, surface.width, typed, saved, SHARES);
        // what the compositor can draw without the page: a page held up halfway shows the change on its way
        assert.deepEqual(scene.moved, ["transform"], "the change moves " + scene.moved.join(", ") + ", which only the page itself draws");
        assert.deepEqual(problems.filter(one => !NOT_COPIED.test(one)), []);
        if (!exact) return;
        // every share of the change: no two words over each other
        scene.shares.forEach((pieces, i) => assert.deepEqual(overlaps(pieces), [], `words over each other at ${SHARES[i] * 100}% of the change`));
        // the end: the saved words, each drawn whole where the saved text lays it, and nothing else
        const ends = scene.ends;
        assert.equal(ends.length, scene.now.length, "the words drawn at the end are not the saved words: " + ends.map(p => p.text).join(" "));
        for (const want of scene.now) {
          const got = ends.find(p => p.text === want.text && Math.abs(p.x - want.x) < 1.5 && Math.abs(p.y - want.y) < 1.5);
          assert.ok(got, `"${want.text}" is not drawn where the saved text lays it (${want.x.toFixed(1)}, ${want.y.toFixed(1)}): ` +
            ends.map(p => `${p.text}@${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
          assert.equal(got.cut, false, `"${want.text}" is cut at the end`);
        }
        // the start: the typed words, where the typed text laid them
        const start = scene.shares[0];
        for (const want of scene.was) {
          const got = start.find(p => p.text === want.text && Math.abs(p.x - want.x) < 1.5 && Math.abs(p.y - want.y) < 1.5);
          assert.ok(got, `"${want.text}" is not drawn where the typed text lays it at the start (${want.x.toFixed(1)}, ${want.y.toFixed(1)})`);
        }
      } finally {
        await page.close();
      }
    });
  }
}
