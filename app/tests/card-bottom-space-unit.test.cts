// The white at the foot of a card is set by the reader's own numbers (the design export, the Mac's and the
// iPhone's columns), read by one set of tokens on each page: the gap from the lowest letters you can see down to the
// bar's line (--foot-above: 19 on the Mac, 15 on the iPhone), from the line down to the tops of the typed letters
// (--foot-below: 16 and 14), from the typed letters' lowest ink down to the card's edge (--foot-under: 21 and 16), and
// the answer's fade at its foot: the words gone at the clear air, half there at 32 (22) and whole at 42 (35) over the
// line. The answer's run-out, the fade, the seat of a waiting message and the typing row all read them, so none can
// drift from the others, and the bar has no floor of its own height any more (the 44 that held it up under the Mac's
// typed words came from --row-min, which stays the phone's tap target and the sent panel's cap).
// What the browser draws from the tokens was measured on a copy board at text size 110 percent (Mac window 1512 by 949,
// iPhone page 375 by 812) off the pixels, and the face's own room over and under its letters read from those: the
// numbers at the head of the model below. The sheet is evaluated here (its calc, min, max and var), so a changed token,
// a coefficient or a rule that stops reading them moves a gap and fails.
// No browser, layout engine, server or live board is involved.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");
const vm: typeof import("node:vm") = require("node:vm");

const read = (name: string) => readFileSync(path.join(__dirname, "..", name), "utf8");
const HTML = read("index.html"), PHONE = read("m.html"), TOKENS = read("card-tokens.css");

// ---- a small evaluator for the sheet's lengths: numbers, px, + - * /, calc(), min(), max(), var(--x, fallback) ----------
function evaluate(expr: string, vars: Record<string, string>): number {
  let i = 0;
  const src = expr.trim();
  const ws = () => { while (src[i] === " ") i++; };
  function ident() { const m = /^[a-z-]+/.exec(src.slice(i)); const id = m ? m[0] : ""; i += id.length; return id; }
  function atom(): number {
    ws();
    if (src[i] === "(") { i++; const v = sum(); ws(); i++; return v; }
    if (src[i] === "-" && src[i + 1] === "-") throw new Error("bare custom property at " + src.slice(i));
    const num = /^-?\d*\.?\d+/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      if (src.slice(i, i + 2) === "px") i += 2;
      else if (src.slice(i, i + 2) === "em") { i += 2; return Number(num[0]) * evaluate(vars["--em"], vars); }   // the typing size
      return Number(num[0]);
    }
    const fn = ident();
    if (!fn) throw new Error("cannot read " + src.slice(i));
    assert.equal(src[i], "(", "expected ( after " + fn);
    i++;
    if (fn === "var") {
      ws(); const name = /^--[\w-]+/.exec(src.slice(i))![0]; i += name.length; ws();
      let fallback: string | null = null;
      if (src[i] === ",") { i++; let depth = 0; const from = i; while (i < src.length && !(depth === 0 && src[i] === ")")) { if (src[i] === "(") depth++; if (src[i] === ")") depth--; i++; } fallback = src.slice(from, i); }
      i++;
      const raw = vars[name] ?? fallback;
      assert.ok(raw != null, "no value for " + name);
      return evaluate(raw, vars);
    }
    const args: number[] = [];
    do { if (src[i] === ",") i++; args.push(sum()); ws(); } while (src[i] === ",");
    i++;
    if (fn === "calc") return args[0];
    if (fn === "min") return Math.min(...args);
    if (fn === "max") return Math.max(...args);
    throw new Error("unknown function " + fn);
  }
  function product(): number { let v = atom(); for (;;) { ws(); if (src[i] === "*") { i++; v *= atom(); } else if (src[i] === "/") { i++; v /= atom(); } else return v; } }
  function sum(): number { let v = product(); for (;;) { ws(); if (src[i] === "+") { i++; v += product(); } else if (src[i] === "-" && src[i + 1] === " ") { i++; v -= product(); } else return v; } }
  return sum();
}

// the custom properties a page's foot reads, as written in its sheet, with the page's own base numbers
function footVars(page: string, base: Record<string, string>, from: string, to: string) {
  const start = page.indexOf(from), end = page.indexOf(to, start);
  assert.ok(start > 0 && end > start, "the foot's tokens are not where the test looks: " + from);
  const vars: Record<string, string> = { ...base };
  for (const m of page.slice(start, end).matchAll(/(--[\w-]+):\s*([^;{}]+?)\s*;/g)) vars[m[1]] = m[2];
  return vars;
}
const MAC = (ts: number) => footVars(HTML, { "--ts": String(ts), "--u": "1", "--em": `calc(17px * ${ts})`, "--reply-size": "calc(18px * var(--ts))", "--replyair": "3.5px" },
  "the white at the foot of the card, set by the reader", "body.focus .box.sel .replyview{\n    --fd-cap");
const PHN = (ts: number, u = 0.985) => footVars(PHONE, { "--ts": String(ts), "--u": u + "px", "--em": `calc(17 * ${u}px * ${ts})`, "--reply-size": "calc(17 * var(--u) * var(--ts))", "--replyair": "calc(3.5 * var(--u))" },
  "the white at the foot of the card, set by the reader", "  .box.sel .replyview, .box.cardswipe .replyview{\n    --fd-cap");
const px = (vars: Record<string, string>, name: string) => evaluate("var(" + name + ")", vars);

// ---- the face's own room, read off the pixels of the copy board at text size 110 percent ------------------------------
// over the first letters' ink the typed line stands this far under the top of its box (padding excluded), under the lowest
// ink this far over its box's foot and the card's edge, the answer's last line's lowest ink this far over its box's foot,
// and the word under a waiting message this far over its seat's foot (Mac at 2x, iPhone at 3x)
const FACE = {
  mac: { inkUp: 7.45, inkDown: 4.15 - 0.0, replyLow: 7.6, mark: 2.45 },
  phone: { inkUp: 6.12, inkDown: 5.79, replyLow: 7.55, mark: 3.79 },
};
// what the card draws at text size 110, from the tokens and the face
function gaps(vars: Record<string, string>, face: typeof FACE.mac) {
  const pt = px(vars, "--row-pt"), pb = px(vars, "--row-pb");
  const hidden = px(vars, "--replyair");
  return {
    // the answer at its end: its last box foot stands --foot-end over the hidden edge, its ink --replyLow over that
    above: hidden + px(vars, "--foot-end") + face.replyLow,
    below: pt + face.inkUp,
    under: pb + face.inkDown,
    // a waiting message: the word under the bubble stands --mark over the seat's foot, which is the seat's padding
    word: px(vars, "--seat-foot") + face.mark,
    // the fade's three heights over the line (the words gone, half, whole)
    fade: [hidden, hidden + px(vars, "--foot-fade-half"), hidden + px(vars, "--foot-fade-top")],
  };
}
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(2)} is not within ${tol} of ${b}`);

test("the Mac at text size 110 draws the export: 19 over the line, 16 under it, 21 to the card's edge, the fade at 3.5, 32 and 42", () => {
  const g = gaps(MAC(1.1), FACE.mac);
  near(g.above, 19, 1, "the gap above the bar");
  near(g.below, 16, 1, "the gap below the bar");
  near(g.under, 21, 1, "the white under the typed words");
  near(g.word, 19, 1, "a delivered message: the word Delivered over the bar");
  near(g.fade[0], 3.5, 0.01, "where the words are fully hidden");
  near(g.fade[1], 32, 0.01, "where the words are half faded");
  near(g.fade[2], 42, 0.01, "how far up the fade reaches");
});

test("the iPhone at text size 110 draws the export: 15 over the line, 14 under it, 16 to the card's edge, the fade at 3.45, 22 and 35", () => {
  const g = gaps(PHN(1.1), FACE.phone);
  near(g.above, 15, 1, "the gap above the bar");
  near(g.below, 14, 1, "the gap below the bar");
  near(g.under, 16, 1, "the white under the typed words");
  near(g.word, 15, 1, "a delivered message: the word Delivered over the bar");
  near(g.fade[0], 3.45, 0.01, "where the words are fully hidden");
  near(g.fade[1], 22, 0.01, "where the words are half faded");
  near(g.fade[2], 35, 0.01, "how far up the fade reaches");
});

test("the tokens are the export's numbers, written once on each page", () => {
  for (const [name, vars, want] of [
    ["Mac", MAC(1.1), { above: 19, below: 16, under: 21, half: 28.5, top: 38.5 }],
    ["iPhone", PHN(1.1, 1), { above: 15, below: 14, under: 16, half: 22 - 3.5, top: 35 - 3.5 }],
  ] as const) {
    near(px(vars, "--foot-above"), want.above, 1e-9, `${name}: --foot-above`);
    near(px(vars, "--foot-below"), want.below, 1e-9, `${name}: --foot-below`);
    near(px(vars, "--foot-under"), want.under, 1e-9, `${name}: --foot-under`);
    near(px(vars, "--foot-fade-half"), want.half, 1e-9, `${name}: the half fade, from the hidden edge`);
    near(px(vars, "--foot-fade-top"), want.top, 1e-9, `${name}: the whole of the fade, from the hidden edge`);
  }
});

test("the gaps and the fade follow the text size: at any size they are the 110 numbers in proportion", () => {
  for (const ts of [0.85, 1, 1.3]) {
    const k = ts / 1.1;
    for (const [name, vars, want] of [
      ["Mac", MAC(ts), { above: 19, below: 16, under: 21, half: 28.5, top: 38.5 }],
      ["iPhone", PHN(ts, 1), { above: 15, below: 14, under: 16, half: 22 - 3.5, top: 35 - 3.5 }],
    ] as const) {
      near(px(vars, "--foot-above"), want.above * k, 1e-9, `${name} at ${ts}: --foot-above`);
      near(px(vars, "--foot-below"), want.below * k, 1e-9, `${name} at ${ts}: --foot-below`);
      near(px(vars, "--foot-under"), want.under * k, 1e-9, `${name} at ${ts}: --foot-under`);
      near(px(vars, "--foot-fade-half"), want.half * k, 1e-9, `${name} at ${ts}: the half fade`);
      near(px(vars, "--foot-fade-top"), want.top * k, 1e-9, `${name} at ${ts}: the whole of the fade`);
    }
  }
});

test("the iPhone's tap floor leaves no spare under the typed words: the spare is padding taken back by a negative margin", () => {
  for (const ts of [0.85, 1, 1.1, 1.3]) {
    const v = PHN(ts, 1);
    // the floor is 43.3 on the phone: one line, the two paddings and the spare fill it exactly, or the line alone fills it
    v["--row-min"] = "43.3px";
    const sp = px(v, "--row-spare"), one = 1.5 * px(v, "--reply-size") + px(v, "--row-pt") + px(v, "--row-pb");
    near(Math.max(one, 43.3), one + sp, 1e-6, `at ${ts}: one line, its paddings and the spare make the 43.3 floor`);
  }
  assert.match(PHONE, /padding:var\(--row-pt, var\(--sp-s\)\) calc\(4 \* var\(--u\)\) calc\(var\(--row-pb, var\(--sp-s\)\) \+ var\(--row-spare, 0px\)\); margin:0 calc\(-4 \* var\(--u\)\) calc\(-1 \* var\(--row-spare, 0px\)\)/, "the field keeps the spare as padding");
  assert.match(PHONE, /height:var\(--row-min\); margin-top:calc\(-1 \* \(var\(--row-spare, 0px\) \+ var\(--plus-lift, 0px\)\)\); margin-bottom:var\(--plus-lift, 0px\)/, "the plus keeps its tap height and takes the spare back");
  // the plus's two margins add up to the spare taken back, so lifting it to the typed line never grows the row, and its middle
  // stands on the typed line's middle: the row's floor half less the paddings' share (.75 of the type's size less .314) from the foot
  for (const ts of [0.85, 1, 1.1, 1.3]) {
    const v = PHN(ts, 1);
    v["--row-min"] = "43.3px";
    const lift = px(v, "--plus-lift"), sp = px(v, "--row-spare");
    near(-(sp + lift) + lift, -sp, 1e-6, `at ${ts}: the plus's margins make the spare taken back`);
    near(px(v, "--foot-under") + px(v, "--reply-size") * 0.436 - 43.3 / 2, lift, 1e-6, `at ${ts}: the plus is lifted from the typed line's middle`);
  }
});

// ---- the fade's mask: the three heights, the two quarter points between them, and the end of the scroll -------------------
test("the fade's stops follow the three heights, and close to the answer's end its reach is held to the room under the last line", () => {
  for (const [name, page] of [["Mac", HTML], ["iPhone", PHONE]] as const) {
    // both mask declarations (prefixed and plain) cut the foot ramp from the tokens, and no ramp is cut from --replyfade any more
    const ramps = page.match(/rgba\(0,0,0,1\) calc\(100% - var\(--boxband, 0px\) - var\(--fd-top\)\),\n\s+rgba\(0,0,0,\.80\) calc\(100% - var\(--boxband, 0px\) - var\(--fd-80\)\),\n\s+rgba\(0,0,0,\.5\) calc\(100% - var\(--boxband, 0px\) - var\(--fd-half\)\),\n\s+rgba\(0,0,0,\.35\) calc\(100% - var\(--boxband, 0px\) - var\(--fd-35\)\),\n\s+rgba\(0,0,0,0\) calc\(100% - var\(--boxband, 0px\)\)/g) || [];
    assert.equal(ramps.length, 2, `${name}: the answer's foot ramp is not cut from the fade tokens in both declarations`);
    assert.doesNotMatch(page, /calc\(100% - var\(--boxband, 0px\) - var\(--replyfade\)/, `${name}: a ramp is still cut from --replyfade`);
  }
  for (const [name, page, vars, high] of [["Mac", HTML, MAC(1.1), [32, 42]], ["iPhone", PHONE, PHN(1.1), [22, 35]]] as const) {
    const fd = (left: number | null) => {
      const v: Record<string, string> = { ...vars };
      if (left != null) v["--foot-left"] = left + "px";
      const at = page.indexOf("--fd-cap:calc(");
      for (const m of page.slice(at, page.indexOf("}", at)).matchAll(/(--[\w-]+):\s*([^;{}]+?)\s*;/g)) v[m[1]] = m[2];
      const hidden = px(v, "--replyair");
      return { half: hidden + px(v, "--fd-half"), top: hidden + px(v, "--fd-top"), q35: hidden + px(v, "--fd-35"), q80: hidden + px(v, "--fd-80") };
    };
    // far from the end, nothing is written (--foot-left is not there, or held at 120): the reader's own heights
    for (const f of [fd(null), fd(120)]) {
      near(f.half, high[0], 0.01, `${name}: half`); near(f.top, high[1], 0.01, `${name}: top`);
      assert.ok(f.q35 < f.half && f.half < f.q80 && f.q80 < f.top, `${name}: the quarter points are out of order`);
    }
    // at the very end the reach is the gap above, and so the last line's lowest ink stands on the top of the fade
    // (held over the baseline by the face's descent, .18 of the answer's size, so a last line with descenders is whole)
    const g = px(vars, "--foot-above") - 0.18 * px(vars, "--reply-size");
    const end = fd(0);
    near(end.top, g, 0.01, `${name}: the fade's reach at the end of the scroll is the gap above`);
    near(end.half, g, 0.01, `${name}: the half fade at the end of the scroll is the gap above`);
    // scrolling back one pixel at a time gives the fade a pixel for a pixel until it is whole again
    near(fd(10).top, g + 10, 0.01, `${name}: ten pixels from the end`);
  }
});

test("the run-out under the answer, the seat of a waiting message and the typing row read the foot tokens on both pages", () => {
  for (const [name, page] of [["Mac", HTML], ["iPhone", PHONE]] as const) {
    assert.match(page, /\.replyview::after\{content:""; flex:none; height:calc\(var\(--answ-slack, 0px\) \+ var\(--boxband, 0px\) \+ var\(--foot-end, var\(--replyfade, 0px\)\)\)\}/, `${name}: the run-out`);
    assert.match(page, /\.sentwrap\{\n\s+display:flex; flex-direction:column; flex:0 1 auto; min-height:0;\n\s+padding:0 calc\(var\(--pad-x\)\*5\/3 - var\(--sbar\)\) var\(--seat-foot, var\(--sp-s\)\) calc\(var\(--pad-x\)\*2\/3\);/, `${name}: the seat's foot`);
    assert.match(page, /padding:var\(--row-pt(, var\(--sp-s\))?\) (4px|calc\(4 \* var\(--u\)\)) (calc\()?var\(--row-pb(, var\(--sp-s\))?\)/, `${name}: the typing box's paddings`);
    assert.match(page, /\.cm-scroller\{[^}]*padding:var\(--row-pt(, var\(--sp-s\))?\) (4px|calc\(4 \* var\(--u\)\)) (calc\()?var\(--row-pb/, `${name}: the formatted typing box's paddings`);
  }
  assert.match(TOKENS, /\.sentsign\{[^}]*margin:calc\(var\(--sign-under\) - var\(--answ-tag\)\) 0 calc\(var\(--sign-over\) - var\(--seat-foot, var\(--sp-s, 0px\)\)\) var\(--sign-in\);/s, "the sign's room under the seat's foot follows the seat");
  assert.match(TOKENS, /\.pendwrap > \.sentwrap\.scrolls, body\.focus \.box\.sel \.pendwrap > \.sentwrap\.scrolls\{\n\s+padding-bottom:calc\(var\(--seat-foot, var\(--sp-s\)\) \+ var\(--seat-tail, 0px\)\);/, "a seat that scrolls keeps the foot");
  assert.match(TOKENS, /\.box\.footrun \.pendwrap::before\{[^}]*--ft: var\(--foot-fade-top/s, "the run's drawn fade is cut from the same heights");
});

test("the Mac's bar has no floor of its own and the card keeps no white under it but the typing box's", () => {
  // the 44 that kept the bar tall and put 14 extra under the typed words was --row-min; the bar's own rules do not read it now
  const bar = HTML.slice(HTML.indexOf("body.focus .box.sel textarea{"), HTML.indexOf("body.focus .box.sel .cffield{"));
  assert.doesNotMatch(bar, /--row-min/, "the Mac's typing box still has the 44 floor");
  assert.match(bar, /min-height:var\(--bar-min\)/);
  assert.match(HTML, /--bar-min:0px;/);
  const clip = HTML.slice(HTML.indexOf("body.focus .box.sel .clipbtn{"), HTML.indexOf("body.focus .box.sel .clipbtn::before"));
  assert.doesNotMatch(clip, /height:var\(--row-min\)/, "the plus still stands in a 44 tall box");
  assert.match(clip, /font-size:calc\(17px \* var\(--ts\)\); height:calc\(var\(--row-pt\) \* 2 \+ 1\.5em\); margin-bottom:calc\(var\(--row-pb\) - var\(--row-pt\)\)/);
  assert.match(HTML, /body\.focus main:has\(\.box\.sel \.bottombar\)\{padding-bottom:0\}/, "the card's own 19.8 under the bar is back");
  // --row-min itself stays: the phone's tap target and its row's floor, the sent panel's cap on the desktop
  assert.match(TOKENS, /--row-min:44px/);
  assert.match(PHONE, /--row-min:calc\(var\(--full-row-min\) \* var\(--rest\)\)/);
});

// ---- the scroll's end, written for the fade ----------------------------------------------------------------------------
test("the scroll left to the answer's end is written on its scroller in whole pixels, held at 120, and only when it changes", () => {
  for (const [name, page] of [["Mac", HTML], ["iPhone", PHONE]] as const) {
    const at = page.indexOf("function footLeft(node){");
    const src = page.slice(at, page.indexOf("\n}\n", at) + 2);
    const writes: string[] = [];
    const node = (scrollHeight: number, clientHeight: number, scrollTop: number) => ({
      classList: { contains: (c: string) => c === "replyview" }, scrollHeight, clientHeight, scrollTop,
      style: { setProperty: (k: string, v: string) => writes.push(k + ":" + v) },
    });
    const context: Record<string, unknown> = {};
    vm.createContext(context);
    vm.runInContext(src, context);
    const footLeft = context.footLeft as (n: unknown) => void;
    const n = node(1000, 600, 400);
    footLeft(n); assert.deepEqual(writes, ["--foot-left:0px"], `${name}: at the end`);
    footLeft(n); assert.equal(writes.length, 1, `${name}: written again unchanged`);
    n.scrollTop = 390.4; footLeft(n); assert.equal(writes[1], "--foot-left:10px", `${name}: ten pixels from the end`);
    n.scrollTop = 0; footLeft(n); assert.equal(writes[2], "--foot-left:120px", `${name}: held at 120`);
    const other = { classList: { contains: () => false }, style: { setProperty: () => writes.push("wrong") } };
    footLeft(other); assert.ok(!writes.includes("wrong"), `${name}: written on something that is not the answer`);
  }
});
