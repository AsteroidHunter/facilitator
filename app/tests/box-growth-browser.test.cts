// The reply box grows the moment its words need another line: the phone's row
// for typed words and for speech to text, the Mac's row for speech to text.
//
// Typed words: the box is measured on a twin of itself (fitRow in the phone
// page), which was given the box's clientWidth, a whole pixel. Where the box is
// laid out at a fraction of a pixel that rounds up, the twin was up to half a
// pixel wider, kept on its line a word the box had already carried to the next,
// and the box stayed a line short for a letter or a word or more; where it
// rounds down the box grew a line early. Each width below had one or the other.
//
// Speech to text: the words heard so far stand faint at the caret, on a layer
// laid over the box at the box's own height (compose-format.js), and the box was
// measured from the typed words alone and only when they changed, so faint words
// running onto a new line were cut off until the phrase landed. The Mac's row
// measures its own scroll height when its words change, which leaves the faint
// words out, and was not told when they changed.
//
// Played in a background tab of a browser that is already running
// (box-typing-fixture.cjs), on the phone page at its typing layout and on the Mac page.
"use strict";
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const F: import("./box-typing-fixture.cts").Api = require("./box-typing-fixture.cts");
const { settle } = F;

const TEXTS = [
  "The reply row keeps one height while my sentence runs past its edge onto a second line. Actually, the phone does the same while typing a long note there. So, can the row grow with the words?",
  "Open a card for the dictation row, so the field grows as soon as its words reach a fresh line, and a separate card only for typed words, meaning the keyboard rather than the microphone, with plain old keys and nothing else.",
];
// widths whose box rounded up (left short) or down (grew early) before
const WIDTHS = [390, 417, 426, 427, 435];

let plain: BoxTypingBoard, formatted: BoxTypingBoard;
before(async () => {
  plain = await F.start({ formatted: false });
  formatted = await F.start({ formatted: true });
});
after(async () => {
  if (plain) await plain.stop();
  if (formatted) await formatted.stop();
});

// what the fixture's copy of the board cannot answer, which is nothing to do
// with the box: it serves no dictation.js or hover-labels.js (the checks below
// make the calls dictation.js makes on the box themselves), and its lane's
// folder is outside the home it gives the server, so the folder trust read is
// refused
const pageProblems = (problems: string[]) =>
  problems.filter(p => !/\/(dictation|hover-labels)\.js\b|\/trust\?/.test(p));

async function openPhone(fx: BoxTypingBoard, width: number) {
  const id = await fx.card("Growth " + width + " " + Date.now().toString(36));
  const { page, problems } = await fx.open(`/m?box=${id}`, { ...F.PHONE, width }, { fakeViewport: true });
  await F.pickPhone(page, id);
  if (fx === formatted) await F.editorOn(page);
  await F.focusRow(page);
  // the on-screen keyboard up, so the row stands in its typing layout
  await page.evaluate(() => window.__keyboard.set(innerHeight - 336, 0));
  await settle(600);
  return { page, problems };
}

// a copy of the box at its exact width, every computed property, out of sight:
// the height the words need, read without touching the box
function installNeed() {
  const ta = document.querySelector<HTMLTextAreaElement>("article.box.sel textarea:not(.twin)")!;
  const probe = document.createElement("textarea");
  document.body.appendChild(probe);
  const cs = getComputedStyle(ta);
  for (let i = 0; i < cs.length; i++) probe.style.setProperty(cs[i], cs.getPropertyValue(cs[i]));
  Object.assign(probe.style, { position: "fixed", left: "-9999px", top: "0", visibility: "hidden", transform: "none",
    height: "0px", minHeight: "0", maxHeight: "none", overflow: "hidden", width: cs.width });
  const min = parseFloat(cs.minHeight) || 0;
  (window as any).__need = (text: string) => { probe.value = text; return Math.max(probe.scrollHeight, min); };
}

for (const width of WIDTHS) {
  test(`plain, ${width} wide: typed words grow the box on the letter that wraps them, and only then`, async () => {
    const { page, problems } = await openPhone(plain, width);
    try {
      await page.evaluate(installNeed);
      const off = await page.evaluate((texts: string[]) => {
        const el = els[selectedId!]!, ta = el.ta as HTMLTextAreaElement;
        ta.style.maxHeight = "none";   // every line is the box's to grow for
        const out: string[] = [];
        for (const text of texts) for (let i = 1; i <= text.length; i++) {
          ta.value = text.slice(0, i);
          el.tick(true);
          const box = ta.getBoundingClientRect().height, need = (window as any).__need(ta.value);
          if (Math.abs(box - need) > 1.5) out.push(i + " " + JSON.stringify(ta.value.slice(-12)) + " box " + box + " need " + need);
        }
        ta.value = ""; el.tick(); ta.style.maxHeight = "";
        return out;
      }, TEXTS);
      assert.deepEqual(off, [], "the box stood off its words");
      assert.deepEqual(pageProblems(problems), []);
    } finally { await plain.close(page); }
  });
}

// the Mac board's selected card, its row focused, as the phone's is above
async function openMac(fx: BoxTypingBoard) {
  const id = await fx.card("Growth mac " + Date.now().toString(36));
  const { page, problems } = await fx.open("/", F.DESKTOP);
  await F.pickDesktop(page, id);
  if (fx === formatted) await F.editorOn(page);
  await F.focusRow(page);
  await settle(300);
  return { page, problems };
}

// the faint words at the caret, grown a word at a time, then landed and cleared
async function hear(fx: BoxTypingBoard, width: number, mac = false) {
  const { page, problems } = mac ? await openMac(fx) : await openPhone(fx, width);
  try {
    await page.keyboard.type("Start ");
    const off = await page.evaluate((text: string) => {
      const el = els[selectedId!]!, ta = el.ta as HTMLTextAreaElement;
      const field = ComposeFormat.fieldOf(ta);
      const scroller = field && field.view ? field.view.scrollDOM : ta;
      const cs = getComputedStyle(scroller);
      const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const max = parseFloat(cs.maxHeight) || Infinity, min = parseFloat(cs.minHeight) || 0;
      // the lines as drawn, faint words included: the editor's own lines, or
      // the plain field's layer, which draws the box's words with the faint ones
      const drawn = () => {
        if (field && field.view) {
          let top = Infinity, bottom = -Infinity;
          for (const line of field.view.contentDOM.querySelectorAll(".cm-line")) {
            const r = line.getBoundingClientRect(); top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom);
          }
          return bottom - top + pad;
        }
        const shade = document.querySelector<HTMLElement>(".cfshade");
        return shade ? shade.scrollHeight : ta.scrollHeight;
      };
      const out: string[] = [];
      const check = (what: string) => {
        const box = scroller.getBoundingClientRect().height, need = Math.min(max, Math.max(min, drawn()));
        if (Math.abs(box - need) > 1.5) out.push(what + " box " + box + " need " + need);
      };
      const words = text.split(" ");
      const rest = scroller.getBoundingClientRect().height;
      for (let n = 1; n <= words.length; n++) {
        ComposeFormat.listening(ta, { words: words.slice(0, n).join(" "), level: 0.5 });
        check("faint " + n);
      }
      // the phrase lands, as dictation.js puts a final in: the words, then the faint ones cleared
      ComposeFormat.insertWords(ta, text);
      ComposeFormat.listening(ta, { words: "", level: 0.5 });
      check("landed");
      ComposeFormat.listening(ta, null);
      check("stopped");
      // and faint words that go without landing take their lines with them
      ta.value = ""; el.tick();
      ComposeFormat.listening(ta, { words: text, level: 0.5 });
      check("faint again");
      ComposeFormat.listening(ta, null);
      check("gone");
      const back = scroller.getBoundingClientRect().height;
      if (Math.abs(back - rest) > 1.5) out.push("resting size " + rest + " came back as " + back);
      return out;
    }, TEXTS[0]);
    assert.deepEqual(off, [], "the box stood off the words it draws");
    assert.deepEqual(pageProblems(problems), []);
  } finally { await fx.close(page); }
}

test("plain: faint words grow the box the moment they wrap, and it shrinks back when they go", () => hear(plain, 390));
test("formatted: faint words grow the box the moment they wrap, and it shrinks back when they go", () => hear(formatted, 390));

// the Mac page's row measures itself (tick in the card), and was told only of typed words
test("Mac, plain: faint words grow the box the moment they wrap, and it shrinks back when they go", () => hear(plain, 1440, true));
test("Mac, formatted: faint words grow the box the moment they wrap, and it shrinks back when they go", () => hear(formatted, 1440, true));
