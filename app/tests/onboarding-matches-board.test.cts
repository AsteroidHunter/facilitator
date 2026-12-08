// The onboarding page keeps a copy of the board's look where the board's own
// rules live only inside index.html's style and so cannot be loaded. Every
// number it copies is pinned here to the board's, so a change to the board that
// the onboarding has not followed fails here. What the shared sheet
// (card-tokens.css) holds is read by both pages and needs no copy. Read as
// text, no browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), "utf8");
const BOARD = read("index.html");
const OB = read("onboarding.html");
const TOKENS = read("card-tokens.css");
const SERVER = read("server.py");

test("every seat on the card's rows wears the card's own corner, not the 4px inner one", () => {
  assert.doesNotMatch(OB, /border-radius:var\(--sq\)/);
  assert.match(OB, /\.sendbtn\{[^}]*border-radius:var\(--card-corner\) !important/);
  assert.equal((OB.match(/border-radius:var\(--card-corner\)/g) || []).length >= 3, true);
  // the top row's squares (the arrows, the cross and the chips) wear a quarter of their own side, so a
  // hovered square is a square with softened corners and not a near circle
  const share = /--bar-corner:calc\(var\(--bar-sq\) \/ 4\);/;
  assert.match(BOARD, share);
  assert.match(OB, share);
  assert.equal((OB.match(/border-radius:var\(--bar-corner\)/g) || []).length, 3);
  assert.equal((BOARD.match(/border-radius:var\(--bar-corner\)/g) || []).length, 3);
});

test("the title and the ticket measures come from the shared sheet's tokens in both pages", () => {
  assert.match(TOKENS, /--card-title-px:27px; --tik-row-k:\.0567; --tik-row-gap-k:\.00778/);
  for (const page of [BOARD, OB]) {
    assert.match(page, /--title-size:calc\(var\(--card-title-px\) \* var\(--ts\)\)/);
    assert.match(page, /font:700 calc\(var\(--card-title-px\) \* var\(--ts\)\)\/1\.25/);
    assert.match(page, /--tik-row:calc\(var\(--ch\)\*var\(--tik-row-k\)\); --tik-row-gap:calc\(var\(--ch\)\*var\(--tik-row-gap-k\)\)/);
    assert.match(page, /--reply-size:calc\(18px \* var\(--ts\)\)/);
    assert.match(page, /padding-top:var\(--first-gap\)/);
    assert.match(page, /\.replyview:has\(> \.answwrap:not\(:empty\)\)\{padding-top:var\(--first-gap-panel\)\}/);
  }
  assert.doesNotMatch(OB, /30px/);
});

test("the card's sheet has no padding under the typing row, on the board and in the onboarding", () => {
  // the sheet's padding under the row put about twice the white under the typed words as over
  // them (before v0.5.351), and split over and under the row it doubled the white on both
  // sides (v0.5.351). the row stands on the card's foot with its own air over and under its
  // words, as on the phone; the room goes to the answer, which ends on a whole line of its
  // own (snapCard), so the card's foot and its saved size stay where they were (20261207)
  for (const page of [BOARD, OB]) {
    assert.match(page, /body\.focus main\{[^}]*padding:calc\(var\(--ch\)\*0\.022\) var\(--pad-x\) 0;/);
    assert.doesNotMatch(page, /body\.focus \.box\.sel \.bottombar\{[^}]*padding/);
    assert.doesNotMatch(page, /calc\(var\(--ch\)\*0\.011\)/);
  }
});

test("the answer's scroller leaves its last 3px unpainted, on the board and in the onboarding", () => {
  // the scroller runs down to the card's foot, under the bar, and a stage drawn smaller than its
  // design puts that foot between two device rows: the answer's last row, rounded out to a whole
  // row, showed through the bar's white as a hairline of letters at the card's edge. what is
  // under the bar and the ramp's end shows nothing, so the last pixels are not drawn (20261207)
  for (const page of [BOARD, OB]) {
    assert.match(page, /body\.focus \.box\.sel \.replyview\{[^}]*clip-path:inset\(0 0 3px 0\);/);
  }
});

test("a ticket is one line with an ellipsis, with no agent name slot", () => {
  assert.match(OB, /\.ttl\{[^}]*white-space:nowrap; overflow:hidden; text-overflow:ellipsis/);
  assert.doesNotMatch(OB, /teng|-webkit-line-clamp/);
  assert.match(OB, /position:relative; flex:none; height:var\(--tik-row\);/);
  assert.match(OB, /gap:var\(--tik-gap\);\s+--tik-gap:var\(--tik-row-gap\)/);
});

test("the ticket list stands where the board's seat puts it", () => {
  const head = Number(/TICKET_BOX_HEAD = ([\d.]+)/.exec(BOARD)![1]);
  const foot = Number(/TICKET_BOX_FOOT = ([\d.]+)/.exec(BOARD)![1]);
  const bar = Number(/STAGE_BAR = (\d+)/.exec(BOARD)![1]);
  const clear = Number(/FRAME_CLEAR = (\d+)/.exec(BOARD)![1]);
  const min = Number(/MIN_TICKET_BOX = (\d+)/.exec(BOARD)![1]);
  const seat = /--tik-head-win:max\(([\d.]+)vh, (\d+)px\);\s+--tik-head:[^;]+;\s+--tik-tall:calc\(max\(calc\(([\d.]+)vh - var\(--tik-head-win\)\), (\d+)px\) \/ var\(--st-s\)\)/.exec(OB);
  assert.ok(seat, "the onboarding's seat is written");
  assert.equal(Number(seat![1]), head * 100);
  assert.equal(Number(seat![2]), bar + clear);
  assert.equal(Number(seat![3]), foot * 100);
  assert.equal(Number(seat![4]), min);
  assert.match(OB, /top:var\(--tik-head\);\s+height:var\(--tik-tall\);/);
  const pane = /--pane-top:(calc\([^;]+\));/.exec(BOARD)![1];
  assert.ok(OB.includes("--pane-top:" + pane));
  assert.ok(OB.includes("calc(var(--ch)*0.0096 + var(--shade-room))"));
  assert.ok(BOARD.includes("calc(var(--ch)*0.0096 + var(--shade-room))"));
  // and the room the open ticket's shade has under the last ticket, 15 of the 22 the list reaches past its seat
  for (const page of [BOARD, OB]) assert.match(page, /--shade-room:15px;(?: --line-gap:6px;)? --list-air:22px;|--shade-room:15px; --list-air:22px; --list-side:20px;/);
});

test("the paper the onboarding stands on is the board's white", () => {
  const white = /BACKGROUND_DEFAULT = "(#[0-9a-fA-F]{6})"/.exec(SERVER)![1];
  const mine = /:root\{--paper:(#[0-9a-fA-F]{6})\}/.exec(OB);
  assert.ok(mine, "the onboarding names its paper");
  assert.equal(mine![1].toLowerCase(), white.toLowerCase());
});

test("the bar's glass buttons wear the board's shadow strengths", () => {
  const stack = (page: string, from: string): string[] => {
    const at = page.indexOf(from);
    const m = /0 1px 2px -1px rgba\(0,0,0,([\d.]+)\),\s+0 1px 3px rgba\(0,0,0,([\d.]+)\),\s+0 8px 20px rgba\(0,0,0,([\d.]+)\)/.exec(page.slice(at));
    return m!.slice(1);
  };
  assert.deepEqual(stack(OB, "#obbar .qn-glass{"), stack(BOARD, "body.focus .bar .qn-glass:not(#projmenu){"));
});

test("the stage is fitted to the window by the board's own rule, so the card stands where the board's does at every size", () => {
  const bar = Number(/STAGE_BAR = (\d+)/.exec(BOARD)![1]);
  const clear = Number(/FRAME_CLEAR = (\d+)/.exec(BOARD)![1]);
  const [w, h] = /STAGE_W = (\d+), STAGE_H = (\d+)/.exec(BOARD)!.slice(1).map(Number);
  assert.match(TOKENS, /--app-inset:6px/);
  assert.match(OB, new RegExp(`STAGE_W = ${w}, STAGE_H = ${h}, STAGE_BAR = ${bar}, FRAME_CLEAR = ${clear};`));
  assert.match(OB, new RegExp(`--bar-h:${bar}px`));
  assert.match(OB, new RegExp(`--cw:${w}px; --ch:${h}px`));
  const frameY = /--frame-y:([\d.]+);/;
  assert.equal(frameY.exec(OB)![1], frameY.exec(BOARD)![1]);
  assert.equal(/--frame-x:calc\(var\(--ox\) \+ var\(--cw\)\*([\d.]+)\);\s+--frame-w:calc\(var\(--cw\)\*([\d.]+)\)/.exec(OB)!.slice(1).join(),
    /--frame-x:calc\(var\(--ox\) \+ var\(--cw\)\*([\d.]+)\);\s+--frame-w:calc\(var\(--cw\)\*([\d.]+)\)/.exec(BOARD)!.slice(1).join());
  assert.ok(OB.includes("allRight = STAGE_W * (0.32 + 0.36)"));
  // the board's fit lines, written the same here
  for (const line of [
    "const scale = Math.min(1, availW / allRight, availH / foot);",
    "const tx = Math.max(0, Math.min((innerWidth - STAGE_W * scale) / 2, right - allRight * scale));",
    "let ty = Math.max(0, Math.min((availH - STAGE_H * scale) / 2, availH - foot * scale));",
    "ty = Math.min(ty, Math.max(even, -top * scale));",
  ]) assert.ok(OB.includes(line), line);
  assert.ok(BOARD.includes("scale = Math.min(1, availW / all.right, availH / all.bottom);"));
  assert.ok(BOARD.includes("tx = Math.max(0, Math.min((innerWidth - STAGE_W * scale) / 2, lim.right - all.right * scale));"));
  assert.ok(BOARD.includes("ty = Math.max(0, Math.min((availH - STAGE_H * scale) / 2, availH - all.bottom * scale));"));
  assert.ok(BOARD.includes("ty = Math.min(ty, Math.max(even, -all.top * scale));"));
  // the card, the list, the keyboard and the box stand in the stage that wears the scale and the shift
  assert.match(OB, /#obscene\{[^}]*transform:translate\(var\(--st-tx\), var\(--st-ty\)\) scale\(var\(--st-s\)\)\}/);
  const scene = OB.slice(OB.indexOf('<div id="obscene">'), OB.indexOf('<div id="obbar">'));
  for (const id of ['id="magicbox"', 'id="obstage"', 'id="tickets"']) assert.ok(scene.includes(id), id);
  assert.doesNotMatch(OB, /100v[wh] - 32px/);
  // the board's place at 1512 by 982, worked through the rule: scale 1, then bar + half the room under it
  const availH = 982 - 6 - 1 - clear - bar, ty = Math.max(0, (availH - h) / 2);
  assert.ok(Math.abs(bar + ty + h * Number(frameY.exec(BOARD)![1]) - 101.83) < 0.5);
});

test("a card whose words need more room than the keyboard's cut leaves grows by what it would scroll", () => {
  // measured in a browser at 1512 by 982, 1280 by 800, 1000 by 700 and 900 by 600: with the cut alone the hotkeys
  // reply scrolled 18, 90, 83 and 75 px and the profile summary up to 39. The cut stays (the keyboard's seat)
  assert.match(OB, /--ob-cut:clamp\(0px,/);
  assert.match(OB, /--kb-foot:0px;/);
  assert.match(OB, /--win-foot:calc\(\(100vh - var\(--bar-h\) - var\(--st-ty\)\) \/ var\(--st-s\)\)/);
  // the card stands taller by --ob-grow, never past the board's full card (the cut is all that is held back)
  assert.match(OB, /--ob-g:min\(var\(--ob-grow, 0px\), var\(--ob-cut\)\);/);
  assert.match(OB, /body\.focus main\{height:calc\(var\(--ob-h\) \+ var\(--ob-g\)\)/);
  // the script measures what the card would scroll, with no growth, and writes it
  assert.ok(OB.includes("function seatGrow(glide = false){"));
  assert.ok(OB.includes('css.setProperty("--ob-grow", "0px");'));
  assert.ok(OB.includes("const need = Math.max(0, Math.ceil(view.scrollHeight - view.clientHeight));"));
  assert.ok(OB.includes('css.setProperty("--ob-grow", need + "px");'));
  // it runs on every card shown, on a resize, and when the words, the sent panel or the fonts change
  assert.ok(OB.includes("    seatGrow(true);\n    seatGhost(card);"));
  assert.ok(OB.includes('addEventListener("resize", () => seatGrow());'));
  assert.ok(OB.includes("new ResizeObserver(() => seatGrow(true))"));
  assert.ok(OB.includes("document.fonts.ready.then(() => seatGrow())"));
});

test("a grown card covers no key: the keyboard keeps its foot and is drawn smaller, its number row in view", () => {
  // the hotkeys card names T, F, S, [, ], the backslash and delete, and hovering a name lights its keys: grown over the
  // keyboard it hid the top letter rows (T, [ and ] at 1512 by 982; F and S too below). Now the keyboard makes room
  assert.match(OB, /#obkeys\{[^}]*transform:translateX\(-50%\) scale\(var\(--kb-s, var\(--kb-scale\)\)\);/);
  assert.match(OB, /#obkeys\{[^}]*top:calc\(var\(--card-top\) \+ var\(--ob-h\) \+ var\(--ob-g\) - var\(--kb-u, 96\) \* var\(--kb-s, var\(--kb-scale\)\) \* 1px\);/);
  assert.ok(OB.includes("const KB_TALL = 336, KB_FN_ROW = 36, KB_UNDER = 96;"));
  assert.ok(OB.includes('css.setProperty("--kb-s", String(Math.max(0.05, (scale * (KB_TALL - KB_UNDER) - grown) / (KB_TALL - KB_FN_ROW))));'));
  assert.ok(OB.includes('css.setProperty("--kb-u", String(KB_FN_ROW));'));
  // with no growth the keyboard stands as it did: .7 of its size, the function and number rows under the card
  assert.ok(OB.includes('css.removeProperty("--kb-s");') && OB.includes('css.removeProperty("--kb-u");'));
  // the sums, in the stage's pixels from the cut card's foot: the foot stays, and the number row starts at the grown foot
  for (const grown of [18, 90]) {
    const k = (0.7 * (336 - 96) - grown) / (336 - 36), top = grown - 36 * k;
    assert.ok(Math.abs(top + 336 * k - (336 - 96) * 0.7) < 1e-9, "the keyboard's foot stays where it stood");
    assert.ok(Math.abs(top + 36 * k - grown) < 1e-9, "only the function row is under the grown card");
  }
});

test("between cards the card's foot and the keyboard glide on the card's own curve rather than jump", () => {
  // the height used to change in one frame between cards (about 42 px at 1512 by 982, 65 at 1000 by 700)
  assert.match(TOKENS, /--gentle:cubic-bezier\(\.42,\.06,\.38,1\);/);
  assert.match(TOKENS, /--answ-move:\.33s;/);
  assert.ok(OB.includes('const GROW_MS = 330, GROW_EASE = "cubic-bezier(.42,.06,.38,1)";'));
  assert.ok(OB.includes("grows = [main.animate({ height: [from[0], now[0]] }, how),"));
  assert.ok(OB.includes("keys.animate({ top: [from[1], now[1]], transform: [from[2], now[2]] }, how)];"));
  // a resize, or a person who asks for less motion, moves them at once; asked again on the way to the same place, the glide goes on as it was
  assert.ok(OB.includes("if (!glide || still || now.every((v, i) => v === was[i])) return;"));
  assert.ok(OB.includes('const still = matchMedia("(prefers-reduced-motion: reduce)").matches;'));
  assert.ok(OB.includes("if (same) for (const one of grows) one.currentTime = at;"));
  // the block caret in the typing row rides along, frame by frame
  assert.ok(OB.includes("  onGlide();\n}"));
  assert.ok(OB.includes("onGlide = () => { if (!riding){ riding = true; requestAnimationFrame(ride); } };"));
});

test("the Welcome card stands where the board's card stands, at every window size", () => {
  // one seat for every card: the card's left is --frame-x (the board's) on the first card as on the rest, and the
  // keyboard centres under it; nothing puts the Welcome card in the window's middle any more
  assert.match(OB, /body\.focus main\{margin-left:var\(--frame-x\)\}/);
  assert.match(OB, /body\.focus\{--card-mid:calc\(var\(--frame-x\) \+ var\(--frame-w\) \/ 2\)\}/);
  assert.doesNotMatch(OB, /obboard/);
  assert.doesNotMatch(OB, /--card-mid:calc\(\(50vw/);
});

test("the magic box stands beside the board's full card, not the card cut at its foot for the keyboard", () => {
  // the board reads its card's own rectangle, which nothing cuts for a keyboard
  assert.ok(BOARD.includes("const rect = { left: (r.left - sr.x) / S, top: (r.top - sr.y) / S, width: r.width / S, height: r.height / S };"));
  assert.ok(OB.includes('const tall = STAGE_H * (parseFloat(getComputedStyle(document.body).getPropertyValue("--frame-h")) || 0);'));
  assert.ok(OB.includes("const rect = { left: (r.left - sr.x) / S, top: (r.top - sr.y) / S, width: r.width / S, height: tall };"));
  // the box takes its size and its middle from the card's height, so the cut card's box stood smaller and higher
  const MagicBox: MagicBoxApi = (() => { const s = vm.createContext({}); vm.runInContext(read("magic-box.js"), s); return s.MagicBox; })();
  const fit = { scale: 1, tx: 36, right: 1505, clear: 16 };
  const full = { left: 460.8, top: 51.84, width: 518.4, height: 900 * 0.8512 };
  const fullBox = MagicBox.place(full, fit), cutBox = MagicBox.place({ ...full, height: full.height - 53.92 }, fit);
  assert.ok(fullBox.height > cutBox.height && fullBox.top > cutBox.top);
});
