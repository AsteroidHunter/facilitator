// The reply box while speech to text runs: it follows the newest words, and fades at its foot.
//
// Speech to text lands its words in a row nobody has the caret in, and the Mac's box followed new
// words only while its caret was focused at the end of the text, so once the box was at its full
// height it stood still while the words went on under its foot. Now a listening keeps the newest
// words in view wherever the caret is, on the Mac and the phone, on the plain field and the typed
// formatting's editor (compose-format.js, "the box follows the words"), unless the reader has
// scrolled up by hand; it follows again once they are back in view. The foot of the box fades out
// the way its head does, only while text is hidden below it (dropBand, card-logic.js).
//
// The words come the way dictation.js gives them: each word heard so far faint at the caret
// (ComposeFormat.listening), each phrase put in (insertWords) where the one before it ended.
// Played in a background tab of a browser that is already running (box-typing-fixture.cts).
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const F: import("./box-typing-fixture.cts").Api = require("./box-typing-fixture.cts");
const { settle } = F;

const FILLER = Array.from({ length: 16 }, (_, n) =>
  "Line " + (n + 1) + " of what was written before, with a few more words to run it past one line of the box.").join("\n");
const AFTER = Array.from({ length: 12 }, (_, n) =>
  "Line " + (n + 1) + " after the place the words come to, kept as it stood, long enough to wrap past one line of the box.").join("\n");
const PHRASES = [
  "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo",
  "sierra tango uniform victor whiskey xray yankee zulu alpha bravo charlie delta echo foxtrot golf hotel india",
  "juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu",
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen",
];

let plain: BoxTypingBoard, formatted: BoxTypingBoard;
before(async () => {
  plain = await F.start({ formatted: false });
  formatted = await F.start({ formatted: true });
});
after(async () => {
  if (plain) await plain.stop();
  if (formatted) await formatted.stop();
});

const pageProblems = (problems: string[]) =>
  problems.filter(p => !/\/(dictation|hover-labels)\.js\b|\/trust\?/.test(p));

async function open(fx: BoxTypingBoard, mac: boolean) {
  const id = await fx.card("Follows " + (mac ? "mac " : "phone ") + Date.now().toString(36));
  const { page, problems } = mac
    ? await fx.open("/", F.DESKTOP)
    : await fx.open(`/m?box=${id}`, F.PHONE, { fakeViewport: true });
  if (mac) await F.pickDesktop(page, id); else await F.pickPhone(page, id);
  if (fx === formatted) await F.editorOn(page);
  await settle(400);
  return { page, problems };
}

// what the page runs in the tab: the row, its scroller, and the reads of the newest line
const PAGE = `
  window.__t = (() => {
    const ta = els[selectedId].ta;
    const field = ComposeFormat.fieldOf(ta);
    const sc = field && field.view ? field.view.scrollDOM : ta;
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    // the newest faint line against the box: how far above the box's head and below its foot (<= 0 is inside)
    const faint = () => {
      const box = sc.closest("article.box") || document;
      const spans = box.querySelectorAll(".cf-faint");
      const last = spans.length ? spans[spans.length - 1].getClientRects() : [];
      if (!last.length) return null;
      const r = last[last.length - 1], b = sc.getBoundingClientRect();
      const pb = parseFloat(getComputedStyle(sc).paddingBottom) || 0;
      return { above: +(b.top - r.top).toFixed(1), below: +(r.bottom - (b.bottom - pb)).toFixed(1) };
    };
    const put = async (words, place) => {
      const parts = words.split(" ");
      for (let n = 1; n <= parts.length; n++) {
        ComposeFormat.listening(ta, { words: parts.slice(0, n).join(" "), level: 0.5 });
        await frame();
      }
    };
    return { ta, field, sc, frame, faint, put };
  })();
`;

async function fill(page: BrowserFixturePage) {
  await page.evaluate(PAGE);
  // the words after the place first, then the ones before it, so the caret stands in the middle,
  // with nothing focused
  await page.evaluate((after: string, before: string) => {
    const t = (window as unknown as { __t: { ta: HTMLTextAreaElement } }).__t;
    ComposeFormat.insertWords(t.ta, after);
    t.ta.setSelectionRange(0, 0);
    ComposeFormat.insertWords(t.ta, before);
  }, AFTER, FILLER);
  await settle(300);
  await page.evaluate(() => {
    const t = (window as unknown as { __t: { sc: HTMLElement; ta: HTMLTextAreaElement } }).__t;
    t.sc.scrollTop = 0;
    // a hand scroll to the top, then the caret as the listening begins from it, in the row's middle
    (document.activeElement as HTMLElement | null)?.blur?.();
  });
  await settle(200);
}

type T = { sc: HTMLElement; ta: HTMLTextAreaElement; faint: () => { above: number; below: number } | null;
           put: (words: string) => Promise<void>; frame: () => Promise<void> };

async function follows(fx: BoxTypingBoard, mac: boolean) {
  const { page, problems } = await open(fx, mac);
  try {
    await fill(page);
    const out = await page.evaluate(async (phrases: string[]) => {
      const t = (window as unknown as { __t: T }).__t, ta = t.ta;
      const log: Record<string, unknown>[] = [];
      let place = ComposeFormat.placeOf(ta);
      const lay = async (phrase: string) => {
        const ws = phrase.split(" ");
        for (let n = 1; n <= ws.length; n++) {
          ComposeFormat.listening(ta, { words: ws.slice(0, n).join(" "), level: 0.5 });
          await t.frame();
          log.push({ what: "faint " + n, st: t.sc.scrollTop,  f: t.faint(), focused: ComposeFormat.focused(ta) });
        }
        const put = ComposeFormat.insertWords(ta, phrase, place);
        if (put && typeof put === "object") place = put;
        ComposeFormat.listening(ta, { words: "", level: 0.5 });
        await t.frame();
      };
      const start = t.sc.scrollTop;
      // 1. the words come with the caret away from the end and the row not focused
      await lay(phrases[0]);
      await lay(phrases[1]);
      const followed = t.sc.scrollTop;
      // 2. the reader scrolls up by hand: the box stays where they put it while the words go on
      t.sc.scrollTop = 0;
      await t.frame();
      await lay(phrases[2]);
      const held = t.sc.scrollTop;
      // 3. back at the newest words: scrolled until the last landed line is in view, the box follows again
      const mark = t.sc.scrollHeight;
      void mark;
      ComposeFormat.listening(ta, { words: "back", level: 0.5 });
      await t.frame();
      const f = t.faint();
      if (f) t.sc.scrollTop += Math.max(f.below + 60, 0) - Math.max(f.above, 0);
      await t.frame();
      const back = t.sc.scrollTop;
      await lay(phrases[3]);
      const resumed = t.sc.scrollTop;
      // 4. the end of the listening pulls nothing
      const before = t.sc.scrollTop;
      ComposeFormat.listening(ta, null);
      await t.frame();
      return { log, start, followed, held, back, resumed, ended: t.sc.scrollTop - before };
    }, PHRASES);

    const lines = (a: Record<string, unknown>[]) => a.filter(s => s.f);
    // every faint step after the first stands inside the box
    const out1 = lines(out.log.slice(0, PHRASES[0].split(" ").length + PHRASES[1].split(" ").length)).filter(s => {
      const f = s.f as { above: number; below: number };
      return f.above > 1.5 || f.below > 1.5;
    });
    assert.deepEqual(out1.map(s => s.what + " " + JSON.stringify(s.f)), [], "the newest words left the box with the caret away from the end");
    assert.ok(out.followed > out.start + 20, "the box moved on with the words");
    assert.ok(Math.abs(out.held) < 2, "a box scrolled up by hand stayed where it was put, at " + out.held);
    assert.ok(out.resumed > 40, "the box followed again from the newest words, at " + out.resumed);
    assert.ok(Math.abs(out.ended) < 2, "the end of the listening moved the box " + out.ended);
    assert.deepEqual(pageProblems(problems), []);
  } finally { await fx.close(page); }
}

test("Mac, plain: the box follows dictated words with the caret away, stops for a hand scroll, resumes", () => follows(plain, true));
test("Mac, formatted: the box follows dictated words with the caret away, stops for a hand scroll, resumes", () => follows(formatted, true));
test("phone, plain: the box follows dictated words with the caret away, stops for a hand scroll, resumes", () => follows(plain, false));
test("phone, formatted: the box follows dictated words with the caret away, stops for a hand scroll, resumes", () => follows(formatted, false));

// the foot's fade: only while text is hidden below, the head's unchanged, both together intersect
async function fades(fx: BoxTypingBoard, mac: boolean) {
  const { page, problems } = await open(fx, mac);
  try {
    await page.evaluate(PAGE);
    const reads = await page.evaluate(async (filler: string) => {
      const t = (window as unknown as { __t: T }).__t, ta = t.ta, sc = t.sc;
      const read = (what: string) => ({ what, down: sc.classList.contains("downfade"), up: sc.classList.contains("upfade"),
        mask: getComputedStyle(sc).maskImage || getComputedStyle(sc).webkitMaskImage, band: sc.style.getPropertyValue("--downband"),
        st: Math.round(sc.scrollTop), room: Math.round(sc.scrollHeight - sc.clientHeight) });
      const log: ReturnType<typeof read>[] = [];
      ComposeFormat.insertWords(ta, "A short line.");
      await t.frame(); log.push(read("short"));
      ComposeFormat.insertWords(ta, filler);
      await t.frame();
      sc.scrollTop = 0; await t.frame(); log.push(read("top"));
      sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) / 2); await t.frame(); log.push(read("middle"));
      sc.scrollTop = sc.scrollHeight; await t.frame(); log.push(read("end"));
      sc.scrollTop = sc.scrollHeight - sc.clientHeight - 6; await t.frame(); log.push(read("near the end"));
      return log;
    }, FILLER);
    const by = (w: string) => reads.find(r => r.what === w)!;
    assert.equal(by("short").down, false, "no foot fade on a short row");
    assert.equal(by("short").up, false);
    assert.ok(!by("short").mask || by("short").mask === "none", "no mask on a short row, " + by("short").mask);
    assert.ok(by("top").room > 10, "the row ran past its cap");
    assert.equal(by("top").down, true, "foot fade while text is hidden below");
    assert.equal(by("top").up, false, "no head fade at the top");
    assert.ok(by("top").mask && by("top").mask !== "none", "a mask at the top");
    assert.equal(by("middle").down, true);
    // the phone's row has no fade at its head (only the foot's is added there)
    assert.equal(by("middle").up, mac, mac ? "both fades in the middle" : "no head fade on the phone");
    if (mac) assert.match(by("middle").mask, /gradient.*gradient/, "two layers in the middle");
    assert.equal(by("end").down, false, "no foot fade at the end of the text");
    assert.equal(by("end").up, mac, "the head fade at the end, on the Mac");
    assert.equal(by("near the end").down, true, "a foot fade while a few pixels are still below");
    assert.deepEqual(pageProblems(problems), []);
  } finally { await fx.close(page); }
}

test("Mac, plain: the foot fades only while text is hidden below", () => fades(plain, true));
test("Mac, formatted: the foot fades only while text is hidden below", () => fades(formatted, true));
test("phone, plain: the foot fades only while text is hidden below", () => fades(plain, false));
test("phone, formatted: the foot fades only while text is hidden below", () => fades(formatted, false));
