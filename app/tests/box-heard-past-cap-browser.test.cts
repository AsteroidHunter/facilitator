// The reply box while speech to text runs on past the box's cap.
//
// The words heard so far stand faint at the caret. On the plain field they are
// drawn on a layer laid over the field (compose-format.js), and that layer only
// ever followed the field's own scroll, whose height leaves the heard words out.
// So once they ran past the box's cap the newest line was cut off at the box's
// foot and the lines after it stayed out of sight until the phrase landed. The
// send square read the same scroll height (seatSquare in card-logic.js): it took
// the row for one that does not scroll, counted its lines off the cap's height
// and stood about 9px below the last line on the phone (5px above it on the Mac),
// going back when the phrase landed. On the Mac the board's own block caret was
// laid off the field's scroll too, so with the layer scrolled on it has to read
// the layer's (drawnScroll).
//
// Here the words come the way dictation.js gives them, the faint words a word at
// a time, then the phrase put in and the faint ones cleared, on the phone page at
// 390 by 844 with the keyboard down (a hold on the box) and on the Mac page, on
// both faces of the row. At every step the send square stands where it stood at
// the first word, and from the second line on the newest line is wholly inside
// the box at its foot with the square beside it.
//
// Played in a background tab of a browser that is already running
// (box-typing-fixture.cts).
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const F: import("./box-typing-fixture.cts").Api = require("./box-typing-fixture.cts");
const { settle } = F;

const SPOKEN = "Okay, so the notes from this morning need a second look before lunch. As far as I remember, um, two " +
  "parts are still wrong. Uh, one is the order the steps come in. Is that still the case today? And the second, " +
  "um, the headings in the middle run too long, and the list keeps sliding down while I read it out loud, so " +
  "the last step is never the one I can find and I have to go back to the top to check what it said. That needs " +
  "fixing in the printed copy and in the shared one, and it should stay fixed when the next draft goes out.";
const MORE = "And one more thing while I am here, the second list has to stay in order as well, all the way down " +
  "to its last line, with the dates beside it and not moved at all.";

let plain: BoxTypingBoard, formatted: BoxTypingBoard;
before(async () => {
  plain = await F.start({ formatted: false });
  formatted = await F.start({ formatted: true });
});
after(async () => {
  if (plain) await plain.stop();
  if (formatted) await formatted.stop();
});

// what the fixture's copy of the board does not serve, which is nothing to do
// with the box (box-growth-browser.test.cts says why)
const pageProblems = (problems: string[]) =>
  problems.filter(p => !/\/(dictation|hover-labels)\.js\b|\/trust\?/.test(p));

async function open(fx: BoxTypingBoard, mac: boolean) {
  const id = await fx.card("Past the cap " + (mac ? "mac " : "phone ") + Date.now().toString(36));
  const { page, problems } = mac
    ? await fx.open("/", F.DESKTOP)
    : await fx.open(`/m?box=${id}`, F.PHONE, { fakeViewport: true });
  if (mac) await F.pickDesktop(page, id); else await F.pickPhone(page, id);
  if (fx === formatted) await F.editorOn(page);
  await F.focusRow(page);
  await page.keyboard.type("Start");
  // the phone listens to a finger held on the box with the keyboard down and the
  // caret elsewhere; the Mac to the space bar held with the caret in the box
  if (!mac) await page.evaluate(() => { (document.activeElement as HTMLElement).blur(); });
  await settle(400);
  return { page, problems };
}

type Step = { what: string; lines: number; top: number; bottom: number; boxTop: number; foot: number;
              send: number; mid: number; caret: string | null };

// the words heard a word at a time, then landed, as dictation.js does it; each
// step read off what is drawn once the frame it asks for has been laid
async function hear(fx: BoxTypingBoard, mac: boolean) {
  const { page, problems } = await open(fx, mac);
  try {
    const steps: Step[] = await page.evaluate(async (phrases: string[], isMac: boolean) => {
      const el = els[selectedId!]!, ta = el.ta as HTMLTextAreaElement;
      const box = ta.closest<HTMLElement>("article.box.sel")!;
      const field = ComposeFormat.fieldOf(ta);
      const scroller = field && field.view ? field.view.scrollDOM : ta;
      const cs = getComputedStyle(scroller);
      const lh = parseFloat(getComputedStyle(ta).lineHeight);
      const pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
      const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const out: Step[] = [];
      const read = (what: string) => {
        const r = scroller.getBoundingClientRect();
        // the newest line drawn: the faint words' last line while there are
        // any, else the row's own last line
        const faint = box.querySelector<HTMLElement>(".cf-faint");
        let top: number, first: DOMRect | null = null;
        if (faint && faint.getClientRects().length) {
          const pieces = faint.getClientRects();
          const last = pieces[pieces.length - 1];
          first = pieces[0];
          top = (last.top + last.bottom) / 2 - lh / 2;
        } else if (field && field.view) {
          const lines = field.view.contentDOM.querySelectorAll(".cm-line");
          // one line of the editor holds a whole paragraph, wrapped over many
          top = lines[lines.length - 1].getBoundingClientRect().bottom - lh;
        } else {
          top = r.top + scroller.scrollHeight - pb - lh - scroller.scrollTop;
        }
        const s = box.querySelector(".sendbtn")!.getBoundingClientRect();
        // the Mac's block caret, where it stands against the start of the faint
        // words, which stand at the caret: "off", "here", or how far off it is
        let caret: string | null = null;
        const block = document.getElementById("fatcaret");
        if (isMac && first && !(field && field.view)) {
          const shown = first.bottom > r.top + 1 && first.top < r.bottom - 1;
          const on = !!block && block.classList.contains("on");
          if (!on) caret = shown ? "off while the words' start is in view" : "off";
          else {
            const b = block!.getBoundingClientRect();
            const off = (b.top + b.bottom) / 2 - (first.top + first.bottom) / 2;
            caret = Math.abs(off) <= lh / 2 ? "here" : "drawn " + off.toFixed(1) + "px off the words' start";
          }
        }
        const layer = box.querySelector<HTMLElement>(".cfshade");
        out.push({ what, lines: Math.round((Math.max(scroller.scrollHeight, layer ? layer.scrollHeight : 0) - pt - pb) / lh),
                   top, bottom: top + lh, boxTop: r.top, foot: r.bottom - pb, send: (s.top + s.bottom) / 2,
                   mid: top + lh / 2, caret });
      };
      for (const phrase of phrases) {
        const words = phrase.split(" ");
        for (let n = 1; n <= words.length; n++) {
          ComposeFormat.listening(ta, { words: words.slice(0, n).join(" "), level: 0.5 });
          await frame();
          read("faint " + n + " of " + JSON.stringify(phrase.slice(0, 12)));
        }
        ComposeFormat.insertWords(ta, phrase);
        ComposeFormat.listening(ta, { words: "", level: 0.5 });
        await frame();
        read("landed " + JSON.stringify(phrase.slice(0, 12)));
      }
      ComposeFormat.listening(ta, null);
      await frame();
      read("stopped");
      return out;
    }, [SPOKEN, MORE], mac);

    assert.ok(Math.max(...steps.map(s => s.lines)) >= 12, "the words ran well past the box's cap");
    // the square holds its seat from the first word on, the first wrap included,
    // where a row of one line at its floor once dropped it a couple of pixels
    const seat = steps[0].send;
    const off: string[] = [];
    for (const s of steps) {
      const say = (why: string) => off.push(s.what + ": " + why);
      if (Math.abs(s.send - seat) > 0.25) say(`the send square moved ${(s.send - seat).toFixed(2)}px`);
      if (s.lines < 2) continue;
      if (s.top < s.boxTop - 0.5) say(`the newest line starts ${(s.boxTop - s.top).toFixed(1)}px above the box`);
      if (s.bottom > s.foot + 1.5) say(`the newest line is cut ${(s.bottom - s.foot).toFixed(1)}px at the box's foot`);
      if (Math.abs(s.send - s.mid) > 1.5) say(`the send square stands ${(s.send - s.mid).toFixed(1)}px off the newest line`);
      if (s.caret && s.caret !== "here" && s.caret !== "off") say("the block caret is " + s.caret);
    }
    assert.deepEqual(off, [], "the box lost its newest line or moved its send square");
    // the second phrase starts on a line still in view, past the cap, so the
    // block caret is drawn there, on the layer's scroll and not the field's
    if (mac && fx === plain)
      assert.ok(steps.some(s => s.caret === "here" && s.lines >= 12), "the block caret was drawn past the cap");
    assert.deepEqual(pageProblems(problems), []);
  } finally { await fx.close(page); }
}

test("phone, plain: past the cap the newest heard line stays in view and the send square holds still", () => hear(plain, false));
test("phone, formatted: past the cap the newest heard line stays in view and the send square holds still", () => hear(formatted, false));
test("Mac, plain: past the cap the newest heard line stays in view and the send square holds still", () => hear(plain, true));
test("Mac, formatted: past the cap the newest heard line stays in view and the send square holds still", () => hear(formatted, true));
