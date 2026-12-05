// The magic box showing a picture glides between its place and its expanded one on
// the compositor alone (boxGlide, card-logic.js): laid out once, cut to the rectangle
// on its path by a clip and moved there by a transform, its bar's buttons moved and
// its picture moved and scaled, so no frame of the way is laid out or painted again;
// and its edge line and shadow are drawn round that clip by its cast, a copy cut and
// moved as the box is under a filter that draws them. The box once eased its own left,
// top, width and height on the page's thread, which stood still whenever a frame took
// longer than the screen's while the shade went on fading. card-logic's own
// glide run on stand-ins, and both pages' wiring read off them. No browser, no server.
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
  offsetWidth?: number;
  offsetHeight?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  firstElementChild?: Part | null;
}
interface Seen { box: Rect; round: number; look: string; outline: number; opacity: string }
interface Glide {
  boxLook: (cs: Record<string, string>) => string;
  boxSeen: (box: Part, parts: object) => Seen;
  boxGlide: (box: Part, parts: object, from: Seen, to: Seen | null, time: object) => { keys: Frames }[];
}

// the glide's functions out of card-logic.js, run where getComputedStyle reads a stand-in's
// own style and every element the copy is, is an element
function glide(): { api: Glide; Element: new () => object } {
  const source = read("card-logic.js");
  assert.ok(source.includes("function boxGlide(") && source.includes("function boxLook("), "card-logic glides a box and draws its outline");
  class Element {}
  const ctx = vm.createContext({ getComputedStyle: (el: Part) => el.css, HTMLElement: Element, CSSTransition: class {} });
  vm.runInContext(source.slice(source.indexOf("const boxPx ="), source.indexOf("const cardPictureZoomed")) +
    ";this.api = { boxLook, boxSeen, boxGlide };", ctx);
  return { api: ctx.api as Glide, Element };
}
function part(name: string, rect: Rect, css: Record<string, string> = {}, proto?: object): Part {
  const p: Part = Object.assign(proto ? Object.create(proto) : {}, {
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
  const x = r.x + edge, y = r.y + edge, w = r.w - 2 * edge, h = r.h - 2 * edge;
  parts.bar.rect = { x, y, w, h: 36 };
  parts.close.rect = { x: x + 6, y: y + 6, w: 24, h: 24 };
  parts.grow.rect = { x: x + w - 30, y: y + 6, w: 24, h: 24 };
  parts.picture.rect = { x, y: y + 36, w, h: h - 36 };
  Object.assign(parts.picture, { offsetWidth: w, offsetHeight: h - 36 });
}

test("a box showing a picture glides by transform, clip and strength alone, and lands as it is laid out", () => {
  const { api, Element } = glide();
  const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px",
    borderLeftWidth: "0.5px", borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px", boxShadow: RAISED, opacity: "1", clipPath: "none" });
  const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
  const picture = part("box/picture", box.rect, { objectFit: "contain" });
  Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
  const save = part("box/save", box.rect), copy = part("cast/copy", box.rect, {}, Element.prototype);
  const cast = part("cast", { x: 0, y: 0, w: 1440, h: 900 }, { filter: "none", opacity: "1" });
  cast.firstElementChild = copy;
  const parts = { moves: [bar, close, grow], picture, rides: [save], cast }, all = { bar, close, grow, picture };
  // beside its card, 400 by 300, as it is drawn there: its inside, the corner of that inside, its outline
  laidOut(box, all, { x: 1300, y: 160, w: 400, h: 300 }, 0.5);
  const from = api.boxSeen(box, parts);
  assert.deepEqual(flat(from.box), { x: 1300.5, y: 160.5, w: 399, h: 299 }, "its inside, within its edge line");
  assert.equal(from.round, 13.5);
  assert.equal(from.look, RING(0.5, "rgb(202, 202, 202)") + " " + SHADE, "its edge line, ringed, and its shadows, each with half the blur");
  assert.equal(from.outline, 1);
  // expanded, 1000 by 700, and glided there
  laidOut(box, all, { x: 100, y: 50, w: 1000, h: 700 }, 0.5);
  const time = { duration: 300, easing: "cubic-bezier(0.25, 1, 0.5, 1)" };
  const moves = api.boxGlide(box, parts, from, null, time);
  // nothing on the way is laid out again: every frame of every part moves, cuts or fades it
  const played = [box, bar, close, grow, picture, save, copy, cast].flatMap(p => p.played.map(a => ({ name: p.name, ...a })));
  assert.equal(moves.length, played.length);
  for (const a of played) {
    for (const frame of a.keys) for (const key of Object.keys(frame))
      assert.ok(["transform", "clipPath", "opacity"].includes(key), a.name + " moves its " + key + " on the page's thread");
    assert.deepEqual(a.opts, { ...time, fill: "forwards" }, "on the picture's time and curve, held at its last frame until it lands");
  }
  // the box: moved and cut from its inside beside the card to its own inside, its own edge line cut
  // away, at its strength at both ends, so the compositor runs it
  assert.equal(moves[0].keys, box.played[0].keys, "the box's own move first, which the page lands on");
  assert.deepEqual(box.played[0].keys, [
    { transform: "translate(1200px, 110px)", clipPath: "inset(0.5px 600.5px 400.5px 0.5px round 13.5px)", opacity: "1" },
    { transform: "translate(0px, 0px)", clipPath: "inset(0.5px 0.5px 0.5px 0.5px round 13.5px)", opacity: "1" }]);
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
  // the cast: its copy laid on the box's place and given the box's own frames, and the
  // outline it lands with drawn round it, which the page takes off as it lands
  assert.deepEqual([copy.style.left, copy.style.top, copy.style.width, copy.style.height], ["100px", "50px", "1000px", "700px"]);
  assert.deepEqual(copy.played[0].keys, box.played[0].keys);
  assert.equal(cast.style.filter, from.look);
  assert.equal(cast.played.length, 0, "the same outline both ways, set and not eased");
});

test("a box landing with no outline (the phone's, on the whole screen) keeps the one it set off with and fades it, its corner never quite square", () => {
  const { api, Element } = glide();
  const edge = { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px", borderLeftWidth: "0.5px" };
  const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { ...edge, borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px",
    boxShadow: "rgba(60, 45, 20, 0.1) 0px 3px 14px 0px, rgba(60, 45, 20, 0.06) 0px 1px 2px 0px", opacity: "1", clipPath: "none" });
  const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
  const picture = part("box/picture", box.rect, { objectFit: "contain" });
  Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
  const copy = part("cast/copy", box.rect, {}, Element.prototype), cast = part("cast", { x: 0, y: 0, w: 402, h: 874 }, { filter: "none", opacity: "1" });
  cast.firstElementChild = copy;
  const parts = { moves: [bar, close, grow], picture, rides: [], cast }, all = { bar, close, grow, picture };
  laidOut(box, all, { x: 28, y: 140, w: 346, h: 220 }, 0.5);
  const from = api.boxSeen(box, parts);
  // the whole screen: no edge line, square corners, no shadow
  Object.assign(box.css, { borderTopWidth: "0px", borderRightWidth: "0px", borderBottomWidth: "0px", borderLeftWidth: "0px",
    borderTopLeftRadius: "0px", boxShadow: "none" });
  laidOut(box, all, { x: 0, y: 0, w: 402, h: 874 }, 0);
  assert.equal(api.boxLook(box.css), "none");
  api.boxGlide(box, parts, from, null, { duration: 300, easing: "ease" });
  assert.equal(cast.style.filter, from.look, "the drawer's outline, which goes past the screen's edges as it gets there");
  assert.deepEqual(cast.played[0].keys, [{ opacity: 1 }, { opacity: 0 }], "and fades as it goes");
  // a clip rounded at one end and square at the other is two shapes to the browser, which then
  // cuts on the page's thread: square is a hundredth of a pixel
  assert.match(String(box.played[0].keys[1].clipPath), / round 0\.01px\)$/);
  assert.match(String(box.played[0].keys[0].clipPath), / round 13\.5px\)$/);
});

test("both pages glide a box showing a picture, with its cast between the shade and the box, and take the outline off as it lands", () => {
  const board = read("index.html"), phone = read("m.html");
  // the board
  assert.match(board, /if \(magicGlides\(parts\)\) \[move, \.\.\.MB\.moveParts\] = boxGlide\(MB\.el, parts, from\.seen, to \|\| null, time\);/);
  assert.match(board, /return \{ \.\.\.MB\.view\.parts\(\), cast: MB\.cast, veil: MB\.veil \};/);
  assert.match(board, /function magicMoveOff\(keep\)\{[\s\S]*?if \(MB\.cast\) MB\.cast\.style\.filter = "";/);
  const shade = board.indexOf('<div id="mbshade"'), cast = board.indexOf('<div id="mbcast" aria-hidden="true"><div></div></div>');
  assert.ok(shade > 0 && cast > shade && cast < board.indexOf('<section id="magicbox"'), "the cast between the shade and the box");
  assert.match(board, /body\.focus #mbcast\{display:block; position:fixed; inset:0; z-index:61; pointer-events:none\}/);
  assert.match(board, /#mbcast > div\{position:absolute; background:var\(--card\); opacity:0\}/);
  // where the box lands beside the card is read as it will stand there, the keys back where they were,
  // with its page's size there in the same read
  assert.match(board, /magicFocusBack\(\);[\s\S]{0,600}?to = boxLanded\(MB\.el, parts\);\s*land = magicPageLand\(\);\s*Object\.assign\(s, big\);/);
  // the phone
  assert.match(phone, /\[move, \.\.\.parts\] = boxGlide\(PB\.el, phoneMagicParts\(\), from\.seen, to, time\);/);
  assert.match(phone, /if \(!was \|\| PB\.view\.waiting\(\) \|\| boxGlides\(phoneMagicParts\(\)\)\) PB\.el\.classList\.add\("full"\);/);
  assert.match(phone, /if \(cast && !cast\.matches\(":popover-open"\)\) cast\.showPopover\(\);\s*PB\.el\.showPopover\(\);/);
  assert.match(phone, /function phoneMagicMoveOff\(moves\)\{\s*for \(const a of moves\) a\.cancel\(\);\s*if \(PB\.cast\) PB\.cast\.style\.filter = "";/);
  assert.match(phone, /#mbcast > div\{position:absolute; background:var\(--card\); opacity:0\}/);
});

test("with a veil the box is whole at both ends and the veil draws its strength; with none (the phone's) the keyframes are as they were", () => {
  const { api, Element } = glide();
  const edge = { borderTopWidth: "0.5px", borderRightWidth: "0.5px", borderBottomWidth: "0.5px", borderLeftWidth: "0.5px" };
  const mk = () => {
    const box = part("box", { x: 0, y: 0, w: 0, h: 0 }, { ...edge, borderTopColor: "rgb(202, 202, 202)", borderTopLeftRadius: "14px", boxShadow: RAISED, opacity: "1", clipPath: "none" });
    const bar = part("box/bar", box.rect), close = part("box/bar/close", box.rect), grow = part("box/bar/grow", box.rect);
    const picture = part("box/picture", box.rect, { objectFit: "contain" });
    Object.assign(picture, { naturalWidth: 800, naturalHeight: 400 });
    const copy = part("cast/copy", box.rect, {}, Element.prototype), cast = part("cast", { x: 0, y: 0, w: 1440, h: 900 }, { filter: "none", opacity: "1" });
    const veil = part("box/veil", box.rect, { display: "none" });
    cast.firstElementChild = copy;
    return { box, copy, veil, all: { bar, close, grow, picture }, parts: { moves: [bar, close, grow], picture, rides: [], cast } };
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
  // a faint box expanding: whole all the way, its veil going from 0.4 to nothing, its cast's copy still easing its strength
  let m = run(true, true, false);
  assert.deepEqual(m.box.played[0].keys.map(k => k.opacity), [1, 1]);
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0.4 }, { opacity: 0 }]);
  assert.deepEqual(m.veil.played[0].opts, { duration: 300, easing: "ease", fill: "forwards" });
  assert.deepEqual(m.copy.played[0].keys.map(k => k.opacity), ["0.6", "1"]);
  // closing to faint: the veil comes up to 0.4 as it lands, so nothing is left to fade
  m = run(true, true, true);
  assert.deepEqual(m.box.played[0].keys.map(k => k.opacity), [1, 1]);
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0 }, { opacity: 0.4 }]);
  assert.deepEqual(m.copy.played[0].keys.map(k => k.opacity), ["1", "0.6"]);
  // a held box: no veil at either end
  m = run(false, true, true);
  assert.deepEqual(m.veil.played[0].keys, [{ opacity: 0 }, { opacity: 0 }]);
  // with no veil the box's own keyframes carry the strength as they did
  m = run(true, false, false);
  assert.deepEqual(m.box.played[0].keys.map(k => k.opacity), ["0.6", "1"]);
  assert.equal(m.veil.played.length, 0);
  // the wiring: the veil is a child of the box, over its body, shown only while it moves, in the board's colour; the phone has none
  const board = read("index.html"), logic = read("card-logic.js");
  assert.match(board, /#magicbox > \.mbveil\{display:none; position:absolute; inset:0; z-index:9; border-radius:inherit; pointer-events:none;\s*background:var\(--paper\); opacity:0\}/);
  assert.match(board, /#magicbox\.moving > \.mbveil\{display:block\}/);
  assert.match(logic, /const veil = parts\.veil, solid = veil \? ends\.map/);
  assert.doesNotMatch(read("m.html"), /mbveil|veil:/);
});
