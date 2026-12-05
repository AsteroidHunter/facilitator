// The pinned strip grows to hold every pin and never scrolls inside itself, the first ticket under it stands a gap
// and a quarter under its last row, and the list keeps three tickets in view however many are pinned (20261204).
// Read off the pages without a browser: the strip's height rule and the gap tokens are worked out from the style
// sheets, and the page code that grows the room (the phone's pinExtra, the Mac's fitTicketList and fitPinGrow) is
// run against a plain model of the page.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(ROOT, name), "utf8");
const MAC = read("index.html"), PHONE = read("m.html"), TOKENS = read("card-tokens.css");

const rule = (html: string, head: string) => {
  const at = html.indexOf(head);
  assert.ok(at >= 0, head);
  return html.slice(at, html.indexOf("}", at)).replace(/\s+/g, " ");
};
const decl = (block: string, name: string) => {
  const m = block.match(new RegExp("(?:^|[;{ ])" + name.replace(/[-]/g, "\\-") + ":([^;]+);"));
  assert.ok(m, name + " in " + block.slice(0, 80));
  return m![1].trim();
};

// ---- the style sheets ---------------------------------------------------------------------

// a length written as a calc() of the page's tokens, worked out with the tokens given (pixels as plain numbers)
function length(text: string, tokens: Record<string, number>, own: Record<string, string>): number {
  const seen = (name: string): number => {
    if (name in own) return length(own[name], tokens, own);
    assert.ok(name in tokens, "a token for " + name);
    return tokens[name];
  };
  let out = text.trim();
  for (let i = 0; i < 12 && /var\(/.test(out); i++) out = out.replace(/var\((--[a-z0-9-]+)(?:, *[^)]*)?\)/g, (_: string, n: string) => "(" + seen(n) + ")");
  out = out.replace(/^calc/, "").replace(/(-?[\d.]+)px/g, "$1");
  assert.match(out, /^[\d\s.()+*/-]+$/, "only numbers are left of " + text);
  return Function("return " + out)();
}

// the style rules a strip's gap is made of, as each page writes them: the list with the strip in it, the strip, and the sections
function gapUnder(html: string, tokens: Record<string, number>) {
  const list = rule(html, "  #tiklist.pins{"), strip = rule(html, "  #tikpins.on{");
  const own: Record<string, string> = {};
  for (const m of list.matchAll(/(--[a-z-]+):(calc\([^;]*\)|[^;]+);/g)) own[m[1]] = m[2];
  const pad = length(own["--pane-top"], tokens, own);
  const air = length(own["--pins-air"], tokens, own);
  const margin = length(decl(strip, "margin-bottom"), tokens, own);
  // the last row's foot to the first ticket's head at rest: the strip's air under its rows, the margin under the strip,
  // the section's top padding. the sections reach --pins-up over the list's top edge (for the shade of an open first
  // ticket), and the fade is laid that far down; the edge, where the fade begins, is the reach less
  const up = length(own["--pins-up"], tokens, own);
  return { gap: air + margin + pad, edge: air + margin + up, up, pad };
}

for (const [name, html, tokens] of [
  // 900 is the stage's design height; the row gap token is .00778 of it, the board's 7
  ["the Mac board", MAC, { "--ch": 900, "--edge-drawn": 1, "--tik-gap": 6.3, "--tik-row-gap": 900 * 0.00778 }],
  ["the phone", PHONE, { "--u": 1, "--edge-drawn": 1, "--tik-gap": 6 }],
] as const) {
  // the gap between two tickets in the list, as the strip's own rows are spaced
  const rowGap = () => length(decl(rule(html, "  #tikpins.on{"), "--tik-gap"), tokens as Record<string, number>, {});

  test(`${name}: the first ticket under the strip stands a gap and a quarter under its last row`, () => {
    const g = gapUnder(html, tokens as Record<string, number>);
    const want = rowGap() * 1.25;
    assert.ok(Math.abs(g.gap - want) < 0.01, `the gap is ${g.gap.toFixed(2)}, a gap and a quarter is ${want.toFixed(2)}`);
    assert.ok(g.gap > rowGap(), "more than the gap between two tickets");
    // the sections give the same gap between their own tickets
    const pane = decl(rule(html, ".tikpane{"), "--tik-gap");
    assert.equal(length(pane, tokens as Record<string, number>, {}), rowGap(), "the strip's and the sections' ticket gaps are the one size");
  });

  test(`${name}: the list's top edge, where its fade begins, stands where it did under the strip`, () => {
    const g = gapUnder(html, tokens as Record<string, number>);
    // it was --pins-sep (2.5 of the list's ticket gap) less the sections' own top padding (and on the Mac the strip's pixel)
    const t = tokens as Record<string, number>, mac = name === "the Mac board";
    const was = t["--tik-gap"] * 2.5 - (mac ? t["--edge-drawn"] + 900 * 0.012 + 1 : t["--edge-drawn"] + 10 * t["--u"]);
    assert.ok(Math.abs(g.edge - was) < 0.01, `the edge stands ${g.edge.toFixed(2)} under the last row, it stood ${was.toFixed(2)}`);
  });

  test(`${name}: the strip is capped only past a count of pins no window holds`, () => {
    const strip = rule(html, "  #tikpins.on{");
    const cap = decl(strip, "max-height");
    // it was a third of the list's room on the phone and a quarter of the stage on the Mac, which five pins pass
    if (name === "the phone") assert.equal(cap, "min(calc(var(--list-room, 400px) * 1.1), calc(100% - 80 * var(--u)))");
    else assert.equal(cap, "calc(var(--ch)*0.55)");
    // ten pins (a row 31.75 on the phone, 40.17 on the Mac, a gap, and the strip's 24 of air) stand inside it
    const row = name === "the phone" ? 31.75 : 40.17, tenPins = 10 * row + 9 * rowGap() + 24;
    const most = name === "the phone" ? 812 * 0.55 * 1.1 : 900 * 0.55;
    assert.ok(tenPins < most, `ten pins take ${tenPins.toFixed(0)} of the ${most.toFixed(0)} the cap allows`);
    assert.match(strip, /overflow-x:hidden; overflow-y:auto;/, "past the cap it scrolls, as a strip no window holds must");
  });
}

for (const [name, html] of [["the Mac board", MAC], ["the phone", PHONE]] as const) {
  test(`${name}: the sections reach above the list's top edge for an open first ticket's shade, and the fade stays where it was`, () => {
    const list = rule(html, "  #tiklist.pins{");
    assert.match(list, /--pins-up:calc\(var\(--pins-air\) \/ 2\);/);
    // the sections' top padding has the reach in it: no ticket moves, and the shade of an open first ticket is cut
    // --pins-up + 4 above it, and not 4
    assert.match(list, /--pane-top:calc\(var\(--pins-under\) - var\(--pins-fade\)( \+ 1px)? \+ var\(--pins-up\)\);/);
    assert.match(rule(html, "  #tiklist.pins .tikpane{--pins-head:"), /--pins-head:min\(var\(--upband, 0px\), var\(--pins-up\)\)/);
    // the fade is the sections' own, laid --pins-head down: at rest it is not there, and past --pins-up of scroll it is at the edge it had
    const at = html.indexOf("  #tiklist.pins .tikpane{\n    -webkit-mask-image");
    assert.ok(at >= 0, "the strip's sections wear the fade laid down");
    const mask = html.slice(at, html.indexOf(")}\n", at) + 3);
    for (const m of mask.matchAll(/linear-gradient\(to bottom,([^;]*?)\)(?:;|\})/g)) {
      assert.match(m[1], /rgba\(0,0,0,0\) 0,\s*rgba\(0,0,0,0\) var\(--pins-head\),\s*rgba\(0,0,0,\.35\) calc\(var\(--pins-head\) \+ var\(--upband, 0px\)\*\.38\),\s*rgba\(0,0,0,\.80\) calc\(var\(--pins-head\) \+ var\(--upband, 0px\)\*\.72\),\s*rgba\(0,0,0,1\) calc\(var\(--pins-head\) \+ var\(--upband, 0px\)\),/);
      // the Mac board's foot fade ends --shade-room higher while the section can still scroll (--room-cut, see
      // ticket-shadow-room.test.cts); the phone's is the one it was, but for a depth of at least --foot-fade
      if (name === "the phone") assert.match(m[1], /rgba\(0,0,0,1\) calc\(100% - var\(--foot-fade\)\),[^;]*rgba\(0,0,0,0\) 100%/, "the foot's fade is the one it was");
      else assert.match(m[1], /rgba\(0,0,0,1\) calc\(100% - var\(--room-cut\) - var\(--downband, 0px\)\),[^;]*rgba\(0,0,0,0\) calc\(100% - var\(--room-cut\)\)/, "the foot's fade is the one it was");
    }
  });
}

test("the phone: the box takes all the room the strip adds, and its top stays where it stood", () => {
  const box = rule(PHONE, "  #tickets{");
  assert.match(box, /top:calc\(1\.6 \* var\(--list-room, 0px\) \+ var\(--pg-t\) \+ \(var\(--list-room, 0px\) - var\(--list-extra, 0px\)\) \* \(1 - var\(--list-share\)\) \/ 2\);/);
  assert.match(box, /height:calc\(\(var\(--list-room, 0px\) - var\(--list-extra, 0px\)\) \* var\(--list-share\) \+ var\(--list-extra, 0px\)\);/);
  // the window is a room and six tenths above the page, the box that much lower in it, so its foot is the card's top as before
  const win = rule(PHONE, "  #tikwin{");
  assert.match(win, /top:calc\(-1\.6 \* var\(--list-room, 0px\)\);/);
  assert.match(win, /height:calc\(var\(--pg-t\) \+ 1\.6 \* var\(--list-room, 0px\)\);/);
  // the room can drop by at most PIN_REACH of the screen before the card has risen, which the window's six tenths cover
  const reach = Number(PHONE.match(/const PIN_REACH = ([\d.]+);/)![1]), drop = Number(PHONE.match(/const LIST_DROP = ([\d.]+);/)![1]);
  assert.ok((drop + reach) / drop <= 1.6, "the window reaches over the room the page had before a shrink");
});

test("the Mac board: the list reaches past the holder's foot by --tik-grow, and the plus under it follows", () => {
  // the list with the strip in it, whose foot margin takes the reach; the list's own margin is as it was
  assert.match(rule(MAC, "  #tiklist.pins{"), /margin-bottom:calc\(var\(--list-air\)\*-1 - var\(--tik-grow, 0px\)\);/);
  assert.match(rule(MAC, "  #tiklist{"), /margin:0 calc\(var\(--list-side\)\*-1\) calc\(var\(--list-air\)\*-1\)\}?$/);
  const foot = rule(MAC, "  body.focus #tikfoot{");
  assert.match(foot, /top:var\(--tik-grow, 0px\)/, "the plus moves by position, so the room it takes in the holder is the same");
  assert.doesNotMatch(rule(MAC, "  body.focus #tickets{"), /tik-grow/, "the holder, which a region's own place and size can set, is not touched");
});

// ---- the page code -------------------------------------------------------------------------

type Rect = { top: number; bottom: number; left: number; right: number; height: number };
const rect = (top: number, height: number): Rect => ({ top, bottom: top + height, left: 40, right: 470, height });

// the phone's pinExtra, with the strip, the list, the section and the room it reads
function phoneExtra(args: { on?: boolean; listTop?: number; listHeight: number; paneTop: number; rows: number[]; content: number; extra?: number; screen?: number; gap?: number }) {
  const from = PHONE.indexOf("const PIN_KEEP = 3;"), fn = PHONE.indexOf("function pinExtra(){"), end = PHONE.indexOf("\n}\n", fn) + 2;
  assert.ok(from >= 0 && fn > from && end > fn, "the phone has pinExtra");
  const on = args.on ?? true, listTop = args.listTop ?? 47;
  const strip = { classList: { contains: (c: string) => c === "on" && on } };
  const list = { getBoundingClientRect: () => rect(listTop, args.listHeight), offsetHeight: args.listHeight };
  const pane = { children: args.rows.map(h => ({ offsetHeight: h })), scrollHeight: args.content, getBoundingClientRect: () => rect(args.paneTop, args.content) };
  const sandbox: Record<string, any> = {
    document: { getElementById: (id: string) => id === "tikpins" ? strip : id === "tiklist" ? list : null, body: { clientHeight: args.screen ?? 812 } },
    getComputedStyle: (el: unknown) => el === pane ? { rowGap: String(args.gap ?? 7), paddingTop: "10.5", paddingBottom: "18.5" } : {},
    drawerPane: () => pane, parseFloat, Array, Math,
  };
  vm.createContext(sandbox);
  // the room the page had grown by is the page's own `let listExtra`
  vm.runInContext(PHONE.slice(from, end) + "\nlistExtra = " + (args.extra ?? 0) + "; this.pinExtra = pinExtra;", sandbox);
  return sandbox.pinExtra() as number;
}

const T = 51.2;   // a full ticket
test("the phone: the room grows by what the list lacks to keep three tickets under the strip", () => {
  // ten pins: the section stands 402 under the list's top and the list is 390 tall, so three tickets (10.5 + 3 * 51.2 + 2 * 7 + 18.5) lack 195
  const kept = 10.5 + 3 * T + 2 * 7 + 18.5;
  const lacks = 47 + 402 + kept - (47 + 390);
  assert.equal(phoneExtra({ listHeight: 390, paneTop: 47 + 402, rows: [T, T, T, T, T, T], content: 800 }), Math.ceil(lacks - 0.5));
  // one more pin lifts it by the strip's 38.7, as far as the screen allows: 27 percent of 812
  assert.equal(phoneExtra({ listHeight: 390, paneTop: 47 + 600, rows: [T, T, T, T], content: 800 }), Math.round(812 * 0.27));
});

test("the phone: a read is the same whether or not the room has already grown, and it gives the room back", () => {
  const kept = 10.5 + 3 * T + 2 * 7 + 18.5;
  // the list is now exactly as tall as three tickets under a strip that ends 402 down: nothing more is lacking
  const settled = 402 + kept;
  assert.equal(phoneExtra({ listHeight: settled, paneTop: 47 + 402, rows: [T, T, T, T], content: 800, extra: 195 }), 195);
  // a pin gone: the section stands 38.7 higher, the list is taller than it needs, and the room comes back by as much
  assert.equal(phoneExtra({ listHeight: settled, paneTop: 47 + 402 - 38.7, rows: [T, T, T, T], content: 800, extra: 195 }), Math.ceil(195 - 38.7 - 0.5));
  // every pin gone: none
  assert.equal(phoneExtra({ on: false, listHeight: settled, paneTop: 47, rows: [T], content: 80, extra: 195 }), 0);
});

test("the phone: a section with fewer than three tickets asks for what it has, and no more", () => {
  // two tickets and no more: the list wants the two, so a list that holds them whole asks for nothing
  const two = 10.5 + 2 * T + 7 + 18.5;
  assert.equal(phoneExtra({ listHeight: 402 + two + 30, paneTop: 47 + 402, rows: [T, T], content: two }), 0);
  // and a list that does not hold them asks for the part it lacks, not for three tickets
  assert.equal(phoneExtra({ listHeight: 402 + two - 20, paneTop: 47 + 402, rows: [T, T], content: two }), 20);
});

// the Mac's fitTicketList, with the holder, the list, the section on show, the strip and the boxes under the holder
function macFit(args: { pins: boolean; stripHeight?: number; rows?: number[]; holder?: number; listOffset?: number; holderBottom?: number; window?: number; under?: { top: number }[]; grow?: string }) {
  const src = MAC;
  const from = src.indexOf("const PIN_KEEP = 3;"), fn = src.indexOf("function fitPinGrow(", from), end = src.indexOf("\n}\n", fn) + 2;
  assert.ok(from >= 0 && fn > from && end > fn, "the board has fitTicketList and fitPinGrow");
  const rows = (args.rows ?? [51, 51, 51, 51, 51, 51, 51, 51]).map(height => ({ height, classList: { contains: (c: string) => false } }));
  const written: Record<string, string> = {};
  const pane = {
    children: rows, querySelector: (sel: string) => sel === ".trow:not(.short)" ? rows[0] : null, querySelectorAll: () => [],
  };
  const list = { querySelector: () => pane, style: { getPropertyValue: (k: string) => written[k] || "", setProperty: (k: string, v: string) => { written["list" + k] = v; written[k] = v; } }, offsetTop: args.listOffset ?? 31 };
  const holder = { clientHeight: args.holder ?? 648, getBoundingClientRect: () => ({ top: 167, bottom: args.holderBottom ?? 815, left: 40, right: 470 }),
    style: { setProperty: (k: string, v: string) => { written["holder" + k] = v; } } };
  const strip = { classList: { contains: (c: string) => c === "on" && args.pins } };
  const boxes = (args.under ?? []).map(b => ({ classList: { contains: () => false }, getBoundingClientRect: () => ({ top: b.top, bottom: b.top + 100, height: 100, left: 40, right: 400 }) }));
  const style = (el: unknown): Record<string, any> => el === pane ? { paddingTop: "11.3", paddingBottom: "8.6", rowGap: "7" }
    : el === strip ? { height: String(args.stripHeight ?? 0), marginTop: "0", marginBottom: "-3" }
    : el === holder ? { getPropertyValue: () => "7px" }
    : (rows as unknown[]).includes(el) ? { height: String((el as { height: number }).height), display: "block" }
    : { display: "block" };
  const sandbox: Record<string, any> = {
    document: { getElementById: (id: string) => id === "tiklist" ? list : id === "tikpins" ? strip : id === "tickets" ? holder : null, querySelectorAll: () => boxes },
    window: { innerHeight: args.window ?? 982 }, getComputedStyle: style, curView: () => "todo", parseFloat, Array, Math,
  };
  vm.createContext(sandbox);
  vm.runInContext(src.slice(from, end) + "\nthis.fitTicketList = fitTicketList;", sandbox);
  sandbox.fitTicketList();
  return written;
}

test("the Mac board: with the strip showing, the list reaches past the holder by what keeps three tickets in view", () => {
  // the list can stand 648 - 31 + 7 = 624 tall; ten pins make a strip 488 tall (a margin of -3 under it), and three tickets,
  // 11.3 + 3 * 51 + 2 * 7 + 8.6 = 187, make the list 672 tall: 48 more than it has
  const w = macFit({ pins: true, stripHeight: 488 });
  assert.equal(w["holder--tik-grow"], "48px");
  assert.equal(w["--tik-fit"], String(Math.ceil(11.3 + 8.6 + 485 + 8 * 51 + 7 * 7)) + "px", "the list's fit is every row, as it was");
  // five pins: the strip is 252 and the list has room, so nothing is added (the board's list is as it was)
  assert.equal(macFit({ pins: true, stripHeight: 252 })["holder--tik-grow"], undefined);
});

test("the Mac board: the reach stops short of the window's foot and of a box under the list", () => {
  // the list lacks 48, but a window 880 tall leaves nothing under the holder's foot at 815 once 90 is kept clear
  assert.equal(macFit({ pins: true, stripHeight: 488, window: 880 })["holder--tik-grow"], undefined, "no room, no reach");
  // a box under the holder across the list stops it too: its top 930 leaves 930 - 815 - 90 = 25
  assert.equal(macFit({ pins: true, stripHeight: 488, under: [{ top: 930 }] })["holder--tik-grow"], "25px");
  // a box that is not under the list does not
  assert.equal(macFit({ pins: true, stripHeight: 488, under: [{ top: 300 }] })["holder--tik-grow"], "48px");
});

test("the Mac board: the reach is written only when it changes, and with no pin showing there is none", () => {
  assert.equal(macFit({ pins: false })["holder--tik-grow"], undefined);
  const from = MAC.indexOf("function fitPinGrow(");
  const body = MAC.slice(from, MAC.indexOf("\n}\n", from) + 2);
  assert.match(body, /const grow = on \? Math\.max\(0, Math\.min\(Math\.ceil\(want - most\), Math\.floor\(room\)\)\) : 0;\n  if \(grow === pinGrow\) return;/);
});
