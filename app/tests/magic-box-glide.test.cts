// The magic box showing a picture glides between its place and its expanded one on
// the compositor alone (boxGlide, card-logic.js): laid out once, cut to the rectangle
// on its path and moved there, its bar's buttons moved and its picture moved and
// scaled, so no frame of the way is laid out or painted again. The box once eased its
// own left, top, width and height on the page's thread, which stood still whenever a
// frame took longer than the screen's while the shade went on fading.
// On both pages it is cut by four boxes round it, only ever slid, the outermost drawing
// its outline (the board's 20261207, the phone's 20261208): it was cut by a clip eased on
// the compositor, its outline drawn by a copy under it (its cast), and such a clip waits
// on the page, a frame or more behind the box, so the box was drawn short of its far
// edges and its green button went missing on the way, and Chromium 152 (the Mac app's)
// drew a clip's px at half their depth, so its white ran on past it to the right and
// down. Where its corners differ at its two ends (the phone's: round in the drawer, square
// on the whole screen) each of the four eases its corner in an animation of its own beside
// its slide, on the page's thread, so the corners turn square as the box grows as they
// always did and the slides stay on the compositor. card-logic's own glide run on
// stand-ins, and both pages' wiring read off them.
// No browser, no server (the frames drawn are read in magic-box-glide-frames-browser and
// magic-box-phone-frames-browser.test.cts).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const root = path.join(__dirname, "..");
const read: (name: string) => string = name => fs.readFileSync(path.join(root, name), "utf8");

type Rect = { x: number; y: number; w: number; h: number };
type Frames = Record<string, string | number>[];
// a stand-in element: where it is drawn on the screen, its computed style, and the
// animations played on it (its keyframes and timing)
interface Part {
  name: string;
  rect: Rect;
  css: Record<string, string>;
  style: Record<string, string>;
  played: { keys: Frames; opts: Record<string, unknown> }[];
  contains: (other: Part) => boolean;
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number; right: number; bottom: number };
  getAnimations: () => unknown[];
  animate: (keys: Frames, opts: Record<string, unknown>) => { keys: Frames };
  classList?: { add: (name: string) => void; contains: (name: string) => boolean };
  offsetWidth?: number;
  offsetHeight?: number;
  naturalWidth?: number;
  naturalHeight?: number;
}
interface Seen { box: Rect; round: number; look: string; opacity: string }
interface Glide {
  boxLook: (cs: Record<string, string>) => string;
  boxSeen: (box: Part, parts: object) => Seen;
  boxGlide: (box: Part, parts: object, from: Seen, to: Seen | null, time: object) => { keys: Frames }[];
}
// one of the four boxes that cut the box on its way (parts.cut): where it is drawn
// before it is slid (the stage's top left), its classes and its style, which takes a custom
// property as the page's does
function cutBox(name: string, at: Rect): Part {
  const c = part(name, at, { borderTopLeftRadius: "0px", filter: "none" });
  const classes = new Set<string>();
  c.classList = { add: n => { classes.add(n); }, contains: n => classes.has(n) };
  Object.defineProperty(c.style, "setProperty", { value: (k: string, v: string) => { c.style[k] = v; }, enumerable: false });
  return c;
}

// the glide's functions out of card-logic.js, run where getComputedStyle reads a stand-in's
// own style
function glide(): { api: Glide } {
  const source = read("card-logic.js");
  assert.ok(source.includes("function boxGlide(") && source.includes("function boxLook("), "card-logic glides a box and draws its outline");
  const ctx = vm.createContext({ getComputedStyle: (el: Part) => el.css, CSSTransition: class {} });
  vm.runInContext(source.slice(source.indexOf("const boxPx ="), source.indexOf("const cardPictureZoomed")) +
    ";this.api = { boxLook, boxSeen, boxGlide };", ctx);
  return { api: ctx.api as Glide };
}
function part(name: string, rect: Rect, css: Record<string, string> = {}): Part {
  const p: Part = Object.assign({}, {
    name, rect, css, style: {}, played: [],
    contains: (other: Part) => other !== p && other.name.startsWith(name + "/"),
    getBoundingClientRect: () => ({ left: p.rect.x, top: p.rect.y, width: p.rect.w, height: p.rect.h, right: p.rect.x + p.rect.w, bottom: p.rect.y + p.rect.h }),
    getAnimations: () => [],
    animate: (keys: Frames, opts: Record<string, unknown>) => {
      const a = { keys: flat(keys) as Frames, opts: flat(opts) as Record<string, unknown> };
      p.played.push(a);
      return a;
    } });
  return p;
}
// a value made in the vm, as plain data here (its objects are the vm's own)
const flat = (v: unknown): unknown => JSON.parse(JSON.stringify(v));
const RAISED = "rgba(60, 45, 20, 0.18) 0px 2px 18px 0px, rgba(60, 45, 20, 0.1) 0px 1px 3px 0px";
const RING = (e: number, line: string) => [[e, 0], [-e, 0], [0, e], [0, -e]].map(([x, y]) => `drop-shadow(${line} ${x}px ${y}px 0px)`).join(" ");
const SHADE = "drop-shadow(rgba(60, 45, 20, 0.1) 0px 1px 1.5px) drop-shadow(rgba(60, 45, 20, 0.18) 0px 2px 9px)";
// a box (its border box on the screen, its edge line and radius) with its bar, the bar's two
// buttons and its picture (2:1, fitted in the body under the bar), as laid out at a place
function laidOut(box: Part, parts: { bar: Part; close: Part; grow: Part; picture: Part }, r: Rect, edge: number) {
  box.rect = r;
  box.css.width = r.w + "px";
  box.css.height = r.h + "px";
  const x = r.x + edge, y = r.y + edge, w = r.w - 2 * edge, h = r.h - 2 * edge;
  parts.bar.rect = { x, y, w, h: 36 };
  parts.close.rect = { x: x + 6, y: y + 6, w: 24, h: 24 };
  parts.grow.rect = { x: x + w - 30, y: y + 6, w: 24, h: 24 };
  parts.picture.rect = { x, y: y + 36, w, h: h - 36 };
  Object.assign(parts.picture, { offsetWidth: w, offsetHeight: h - 36 });
}

// the four boxes of a cut, standing at the stage's top left (O) until they are slid
const O = { x: 20, y: 10 };
const cutAt: () => Part[] = () => [0, 1, 2, 3].map(i => cutBox("cut" + i, { x: O.x, y: O.y, w: 0, h: 0 }));

test("a box showing a picture glides by its cut's slides and its parts' moves alone, and lands as it is laid out", () => {
  const { api } = glide();
  const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px",
    borderLeftWidth: "0.5px", borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px", boxShadow: RAISED, opacity: "1" });
  const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
  const picture = part("box/picture", box.rect, { objectFit: "contain" });
  Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
  const save = part("box/save", box.rect), cut = cutAt();
  const parts = { moves: [bar, close, grow], picture, rides: [save], cut }, all = { bar, close, grow, picture };
  // beside its card, 400 by 300, as it is drawn there: its inside, the corner of that inside, its outline
  laidOut(box, all, { x: 1300, y: 160, w: 400, h: 300 }, 0.5);
  const from = api.boxSeen(box, parts);
  assert.deepEqual(flat(from.box), { x: 1300.5, y: 160.5, w: 399, h: 299 }, "its inside, within its edge line");
  assert.equal(from.round, 13.5);
  assert.equal(from.look, RING(0.5, "rgb(202, 202, 202)") + " " + SHADE, "its edge line, ringed, and its shadows, each with half the blur");
  // expanded, 1000 by 700, and glided there
  laidOut(box, all, { x: 100, y: 50, w: 1000, h: 700 }, 0.5);
  const time = { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)" };
  const moves = api.boxGlide(box, parts, from, null, time);
  // nothing on the way is laid out again: every frame of every part slides or moves it
  const played = [box, bar, close, grow, picture, save, ...cut].flatMap(p => p.played.map(a => ({ name: p.name, ...a })));
  assert.equal(moves.length, played.length);
  for (const a of played) {
    for (const frame of a.keys) for (const key of Object.keys(frame))
      assert.ok(key === "transform", a.name + " moves its " + key + " on the page's thread");
    assert.deepEqual(a.opts, { ...time, fill: "forwards" }, "on the picture's time and curve, held at its last frame until it lands");
  }
  // the box itself is not moved, nor its strength eased (alike at both ends); the move the page lands on
  // is the outermost cut box's slide
  assert.equal(box.played.length, 0);
  assert.equal(moves[0].keys, cut[0].played[0].keys);
  // its bar and the cross stay where they are laid out, at the box's corner, and are not moved at
  // all; the green button goes with the far edge
  assert.deepEqual([bar.played.length, close.played.length], [0, 0]);
  assert.deepEqual(grow.played[0].keys, [{ transform: "translate(-600px, 0px)" }, { transform: "translate(0px, 0px)" }]);
  // its picture from where it was fitted beside the card to where it lands, scaled, and its save
  // button riding on the picture's top right corner
  const [k0, k1] = picture.played[0].keys.map(k => String(k.transform));
  const scale = Number(/^translate\(0px, -?[\d.]+px\) scale\(([\d.]+)\)$/.exec(k0)![1]);
  assert.ok(Math.abs(scale - 399 / 999) < 1e-9, k0);
  assert.equal(k1, "translate(0px, 0px) scale(1)");
  assert.deepEqual(save.played[0].keys, [{ transform: "translate(-600px, -50px)" }, { transform: "translate(0px, 0px)" }]);
  // the outline it lands with, drawn round the cut by the outermost box, set and not eased, which
  // the page takes off as it lands
  assert.equal(cut[0].style.filter, from.look);
  assert.ok(cut[0].played.every(a => a.keys.every(k => !("filter" in k) && !("opacity" in k))), "the same outline both ways, set and not eased");
});

test("a box landing with no outline (the phone's, on the whole screen) keeps the one it set off with, and its cut's corners ease between the drawer's and the screen's square ones", () => {
  const { api } = glide();
  const edge = { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px", borderLeftWidth: "0.5px" };
  const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { ...edge, borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px",
    boxShadow: "rgba(60, 45, 20, 0.1) 0px 3px 14px 0px, rgba(60, 45, 20, 0.06) 0px 1px 2px 0px", opacity: "1" });
  const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
  const picture = part("box/picture", box.rect, { objectFit: "contain" });
  Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
  const cut = cutAt();
  const parts = { moves: [bar, close, grow], picture, rides: [], cut }, all = { bar, close, grow, picture };
  laidOut(box, all, { x: 28, y: 140, w: 346, h: 220 }, 0.5);
  const from = api.boxSeen(box, parts);
  // the whole screen: no edge line, square corners, no shadow
  Object.assign(box.css, { borderTopWidth: "0px", borderRightWidth: "0px", borderBottomWidth: "0px", borderLeftWidth: "0px",
    borderTopLeftRadius: "0px", boxShadow: "none" });
  laidOut(box, all, { x: 0, y: 0, w: 402, h: 874 }, 0);
  assert.equal(api.boxLook(box.css), "none");
  const time = { duration: 300, easing: "ease" }, held = { ...time, fill: "forwards" };
  const moves = api.boxGlide(box, parts, from, null, time);
  assert.equal(cut[0].style.filter, from.look, "the drawer's outline, which goes past the screen's edges as it gets there");
  // the corners turn square as the box grows, as they did when a clip cut it: each box of the cut eases
  // its corner from the drawer's to the screen's in an animation of its own, beside its slide and not in
  // it (a radius is eased on the page's thread, and the slide, which stays on the compositor, keeps no
  // property but its transform), on the same time and curve, held at its last frame until it lands; each
  // stands at the rounder end until it starts
  for (const c of cut) {
    assert.equal(c.style.borderRadius, "13.5px");
    assert.equal(c.played.length, 2, "its slide and its corner");
    assert.ok(c.played[0].keys.every(k => Object.keys(k).join() === "transform"), "the slide moves nothing but its transform");
    assert.deepEqual(c.played[1].keys, [{ borderRadius: "13.5px" }, { borderRadius: "0px" }]);
    assert.deepEqual(c.played[1].opts, held);
  }
  assert.equal(moves[0].keys, cut[0].played[0].keys, "the move the page lands on is still the outermost box's slide");
  assert.equal(moves.length, [bar, close, grow, picture, ...cut].flatMap(p => p.played).length, "every animation made is returned, to be let go as the box lands");
  assert.equal(box.played.length, 0, "the box itself is not moved, its strength alike at both ends");
  // and back: from the whole screen (square) to the drawer's place, the corners round as it shrinks
  const screen = api.boxSeen(box, parts);
  assert.equal(screen.round, 0);
  Object.assign(box.css, { ...edge, borderTopLeftRadius: "14px" });
  laidOut(box, all, { x: 28, y: 140, w: 346, h: 220 }, 0.5);
  const back = cutAt(), backParts = { moves: [bar, close, grow], picture, rides: [], cut: back };
  api.boxGlide(box, backParts, screen, null, time);
  for (const c of back) assert.deepEqual(c.played[1].keys, [{ borderRadius: "0px" }, { borderRadius: "13.5px" }]);
});

test("the board and the phone glide their box inside its cut, the outermost box over the shade, and take the cut off as it lands", () => {
  const board = read("index.html"), phone = read("m.html"), logic = read("card-logic.js");
  // the board: the box inside its four boxes, which are no boxes at rest, and which, gliding, stand
  // over the shade and let clicks through to it and to the box, the box still in the innermost and whole
  assert.match(board, /const parts = magicParts\(\), glides = magicGlides\(parts\);\s*let move;\s*if \(glides\) \[move, \.\.\.MB\.moveParts\] = boxGlide\(MB\.el, parts, from\.seen, to \|\| null, time\);/);
  assert.match(board, /MB\.cut = \[\.\.\.document\.querySelectorAll\("\.mbcut"\)\];/);
  assert.match(board, /return \{ \.\.\.MB\.view\.parts\(\), cut: MB\.cut, veil: MB\.veil \};/);
  assert.match(board, /function magicMoveOff\(keep\)\{[\s\S]*?if \(MB\.cut && MB\.cut\.length\)\{ MB\.cut\[0\]\.classList\.remove\("gliding"\); MB\.cut\[0\]\.style\.filter = ""; \}[\s\S]*?void getComputedStyle\(MB\.el\)\.opacity;\s*MB\.el\.classList\.remove\("moving"\);/);
  assert.match(board, /<div id="mbshade" aria-hidden="true"><\/div>\s*<div class="mbcut"><div class="mbcut"><div class="mbcut"><div class="mbcut">\s*<section id="magicbox" class="magicbox">[\s\S]*?<\/section>\s*<\/div><\/div><\/div><\/div>/);
  assert.match(board, /\.mbcut\{display:contents\}/);
  assert.match(board, /body\.focus \.mbcut\.gliding, body\.focus \.mbcut\.gliding \.mbcut\{display:block; position:absolute; left:0; top:0;\s*overflow:hidden; pointer-events:none\}/);
  assert.match(board, /body\.focus \.mbcut\.gliding\{position:fixed; z-index:61\}/);
  assert.match(board, /body\.focus \.mbcut\.gliding #magicbox\{pointer-events:auto; translate:var\(--mbcut-at\); opacity:1\}/);
  // where the box lands beside the card is read as it will stand there, the keys back where they were,
  // with its page's size there in the same read
  assert.match(board, /magicFocusBack\(\);[\s\S]{0,600}?to = boxLanded\(MB\.el, parts\);\s*land = magicPageLand\(\);\s*Object\.assign\(s, big\);/);
  // the phone: the box inside its four boxes in the drawer, which are no boxes at rest; the outermost
  // goes up into the top layer with the box in it, over the shade, a clear layer over the whole screen
  // that takes no tap but the box's, and the box itself never goes up on its own (an iPhone read a box
  // that went up itself at its size in the drawer at its new place, in the same task, so its glide set
  // off from nearly the whole screen)
  assert.match(phone, /<div class="mbcut"><div class="mbcut"><div class="mbcut"><div class="mbcut">\s*<section id="mbface" class="magicbox" aria-label="magic box">[\s\S]*?<\/section>\s*<\/div><\/div><\/div><\/div>/);
  assert.match(phone, /PB\.cut = \[\.\.\.document\.querySelectorAll\("\.mbcut"\)\];/);
  assert.match(phone, /return \{ \.\.\.PB\.view\.parts\(\), cut: PB\.cut \};/);
  assert.match(phone, /\[move, \.\.\.parts\] = boxGlide\(PB\.el, phoneMagicParts\(\), from\.seen, to, time\);/);
  assert.match(phone, /if \(!was \|\| PB\.view\.waiting\(\) \|\| boxGlides\(phoneMagicParts\(\)\)\) PB\.el\.classList\.add\("full"\);/);
  assert.match(phone, /function phoneMagicLift\(on\)\{\s*const top = PB\.cut\[0\];\s*if \(on\)\{\s*top\.setAttribute\("popover", "manual"\);\s*if \(!top\.matches\(":popover-open"\)\) top\.showPopover\(\);\s*return;\s*\}\s*try \{ top\.hidePopover\(\); \} catch \(e\) \{\}\s*top\.removeAttribute\("popover"\);\s*\}/);
  assert.doesNotMatch(phone, /PB\.el\.showPopover\(\)|PB\.el\.setAttribute\("popover"/, "the box never goes up on its own");
  assert.match(phone, /function phoneMagicMoveOff\(moves\)\{\s*for \(const a of moves\) a\.cancel\(\);\s*phoneMagicLetPageGo\(\);\s*PB\.cut\[0\]\.classList\.remove\("gliding"\);\s*PB\.cut\[0\]\.style\.filter = "";\s*\}/);
  assert.match(phone, /\.mbcut\{display:contents\}/);
  assert.match(phone, /\.mbcut:popover-open\{display:block; position:fixed; inset:0; width:auto; height:auto; margin:0; padding:0; border:0;\s*background:none; color:inherit; overflow:visible; max-width:none; max-height:none; pointer-events:none\}/);
  assert.match(phone, /\.mbcut:popover-open #mbface\{pointer-events:auto\}/);
  assert.match(phone, /\.mbcut\.gliding, \.mbcut\.gliding \.mbcut\{display:block; position:absolute; left:0; top:0; overflow:hidden; pointer-events:none\}/);
  assert.match(phone, /\.mbcut\.gliding\{position:fixed; right:auto; bottom:auto\}/);
  assert.match(phone, /\.mbcut\.gliding #mbface\{position:absolute; translate:var\(--mbcut-at\)\}/);
  // the drawer's faces find the box inside its four boxes
  assert.match(phone, /#tickets\.boxface #mbface\{display:flex; flex:none; align-self:center\}/);
  // the clip and the cast are gone from both pages and from the glide itself
  assert.doesNotMatch(board + phone, /mbcast|MB\.cast|PB\.cast/, "no page has a cast now");
  const glideCode = logic.slice(logic.indexOf("const boxPx ="), logic.indexOf("const cardPictureZoomed"));
  assert.doesNotMatch(glideCode, /clipPath|parts\.cast|boxCut\(|boxShare/, "the glide cuts by its cut alone");
});

test("with a veil the box is whole at both ends and the veil draws its strength; with none (the phone's) the box's own, where its ends differ", () => {
  const { api } = glide();
  const edge = { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px", borderLeftWidth: "0.5px" };
  const mk = () => {
    const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { ...edge, borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px", boxShadow: RAISED, opacity: "1" });
    const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
    const picture = part("box/picture", box.rect, { objectFit: "contain" });
    Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
    const veil = part("box/veil", box.rect, { display: "none" });
    return { box, veil, all: { bar, close, grow, picture }, parts: { moves: [bar, close, grow], picture, rides: [], cut: cutAt() } };
  };
  const run = (faint: boolean, veiled: boolean, back: boolean) => {
    const m = mk(), big = { x: 100, y: 50, w: 1000, h: 700 }, small = { x: 1300, y: 160, w: 400, h: 300 };
    laidOut(m.box, m.all, back ? big : small, 0.5);
    const from = api.boxSeen(m.box, m.parts);
    from.opacity = back ? "1" : faint ? "0.6" : "1";
    laidOut(m.box, m.all, back ? small : big, 0.5);
    m.box.css.opacity = back ? (faint ? "0.6" : "1") : "1";
    const parts = veiled ? { ...m.parts, veil: m.veil } : m.parts;
    api.boxGlide(m.box, parts, from, null, { duration: 300, easing: "ease" });
    return m;
  };
  // a faint box expanding: whole all the way, its veil going from 0.4 to nothing
  let m = run(true, true, false);
  assert.equal(m.box.played.length, 0, "the box itself is whole");
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0.4 }, { opacity: 0 }]);
  assert.deepEqual(m.veil.played[0].opts, { duration: 300, easing: "ease", fill: "forwards" });
  // closing to faint: the veil comes up to 0.4 as it lands, so nothing is left to fade
  m = run(true, true, true);
  assert.equal(m.box.played.length, 0);
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0 }, { opacity: 0.4 }]);
  // a held box: no veil at either end
  m = run(false, true, true);
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0 }, { opacity: 0 }]);
  // with no veil the box's own strength is eased where its two ends differ, and left alone where not
  m = run(true, false, false);
  assert.deepEqual(m.box.played[0].keys, [{ opacity: "0.6" }, { opacity: "1" }]);
  assert.deepEqual(m.box.played[0].opts, { duration: 300, easing: "ease", fill: "forwards" });
  assert.equal(m.veil.played.length, 0);
  m = run(false, false, false);
  assert.equal(m.box.played.length, 0);
  // the wiring: the veil is a child of the box, over its body, shown only while it moves, in the board's colour; the phone has none
  const board = read("index.html"), logic = read("card-logic.js");
  assert.match(board, /#magicbox > \.mbveil\{display:none; position:absolute; inset:0; z-index:9; border-radius:inherit; pointer-events:none;\s*background:var\(--paper\); opacity:0\}/);
  assert.match(board, /#magicbox\.moving > \.mbveil\{display:block\}/);
  assert.match(logic, /if \(veil\) moves\.push\(veil\.animate\(\[\{ opacity: 1 - \+from\.opacity \}, \{ opacity: 1 - \+end\.opacity \}\], held\)\);/);
  assert.doesNotMatch(read("m.html"), /mbveil|veil:/);
});

test("the board's box is cut by four boxes slid round it: their corners are its inside's at both ends, the box stands still in the innermost, and the outermost's slide is the move it lands on", () => {
  const { api } = glide();
  const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px",
    borderLeftWidth: "0.5px", borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px", boxShadow: RAISED, opacity: "1" });
  const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
  const picture = part("box/picture", box.rect, { objectFit: "contain" });
  Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
  const veil = part("box/veil", box.rect, { display: "none", opacity: "0" });
  // the stage, where the box's place is measured from and the four stand until they are slid, at 20, 10 (O)
  const cut = cutAt();
  const parts = { moves: [bar, close, grow], picture, rides: [], cut, veil }, all = { bar, close, grow, picture };
  laidOut(box, all, { x: 1300, y: 160, w: 400, h: 300 }, 0.5);
  const from = api.boxSeen(box, parts);
  assert.deepEqual(flat(from.box), { x: 1300.5, y: 160.5, w: 399, h: 299 }, "at rest the four cut nothing: its inside within its edge line");
  laidOut(box, all, { x: 100, y: 50, w: 1000, h: 700 }, 0.5);
  const landed = api.boxSeen(box, parts);
  const time = { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
  const moves = api.boxGlide(box, parts, from, null, time);
  // the box is not moved at all: an animation that changes nothing is never handed to the compositor
  // (Chromium's "no visible change"). it stands in the innermost box, its inside's top left corner on
  // that box's, by a place set for the way (its own place on the stage, 80.5 and 40.5 in, taken back)
  assert.equal(box.played.length, 0, "the box itself has no animation");
  assert.equal(cut[0].style["--mbcut-at"], "-80.5px -40.5px");
  assert.ok(cut[0].classList!.contains("gliding"));
  // the four: as large as the largest rectangle on the way, rounded as its inside is where it lands,
  // the outermost wearing the outline it lands with
  for (const c of cut) assert.deepEqual([c.style.width, c.style.height, c.style.borderRadius], ["1001px", "1001px", "13.5px"]);
  assert.equal(cut[0].style.filter, landed.look);
  // every animation is a slide on the move's time, held at its last frame; the outermost's comes first,
  // the move the page lands on
  assert.equal(moves[0].keys, cut[0].played[0].keys, "the outermost box's slide first");
  for (const p of [...cut, grow, picture, veil]) for (const a of p.played) {
    assert.deepEqual(a.opts, { ...time, fill: "forwards" }, p.name + " on the move's time");
    for (const frame of a.keys) for (const key of Object.keys(frame))
      assert.ok(["transform", "opacity"].includes(key), p.name + " moves its " + key);
  }
  for (const c of cut) assert.equal(c.played.length, 1);
  // at each end, slid one inside another, the outermost's bottom right corner is the inside's, the
  // next's top right, the next's bottom left and the innermost's top left; and the box, drawn from
  // the innermost's corner, has its inside there
  const S = 1001, slid = (keys: Frames, end: number) => {
    const m = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)$/.exec(String(keys[end].transform))!;
    return { x: Number(m[1]), y: Number(m[2]) };
  };
  for (const [end, inside] of [[0, from.box], [1, landed.box]] as [number, Rect][]) {
    let at = { ...O };
    const corners = cut.map(c => { const v = slid(c.played[0].keys, end); at = { x: at.x + v.x, y: at.y + v.y }; return at; });
    const want = [[inside.x + inside.w - S, inside.y + inside.h - S], [inside.x + inside.w - S, inside.y], [inside.x, inside.y + inside.h - S], [inside.x, inside.y]];
    corners.forEach((c, i) => {
      assert.ok(Math.abs(c.x - want[i][0]) < 1e-6 && Math.abs(c.y - want[i][1]) < 1e-6, `end ${end}, box ${i}: at ${c.x}, ${c.y}, not ${want[i]}`);
    });
    // the box's inside, drawn in the innermost: the innermost's corner, its own place on the stage
    // (its inside 80.5 and 40.5 in as laid out) and the place set for the way
    const drawn = { x: corners[3].x + (landed.box.x - O.x) - 80.5, y: corners[3].y + (landed.box.y - O.y) - 40.5 };
    assert.deepEqual(drawn, { x: inside.x, y: inside.y }, `end ${end}: the box's inside where the cut's is`);
  }
  // its green button goes with the far edge, as before
  assert.deepEqual(grow.played[0].keys, [{ transform: "translate(-600px, 0px)" }, { transform: "translate(0px, 0px)" }]);
  // turned round on its way, where it is drawn is read off the outermost box: at the start, the box
  // drawn 1200 and 110 along from where it is laid out, its inside is the one it set off from
  Object.assign(cut[0].css, { borderTopLeftRadius: "13.5px", filter: cut[0].style.filter });
  const outer = slid(cut[0].played[0].keys, 0);
  cut[0].rect = { x: O.x + outer.x, y: O.y + outer.y, w: S, h: S };
  box.rect = { x: 1300, y: 160, w: 1000, h: 700 };
  const seen = api.boxSeen(box, parts);
  assert.deepEqual(flat(seen.box), flat(from.box));
  assert.equal(seen.round, 13.5);
  assert.equal(seen.look, landed.look);
});
