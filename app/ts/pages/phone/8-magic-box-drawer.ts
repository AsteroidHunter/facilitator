
// ---- the card's magic box, in the card list's drawer ---------------------------
// the card on screen's magic box (POST /magic) comes down in the card list's own
// drawer, drawn by the view both pages share (card-logic.js, and .magicbox in
// card-tokens.css): the same window, place, travel, spring and fade, and the
// card goes down only as far as the box needs (listSlack). the list comes in
// from the left, pulled in from the left edge; the box comes in from the right,
// pulled in from the right edge, the other way, or brought by control+shift+
// period as control+shift+comma brings the list. it never comes by itself: it
// waits on its card, and goes back when its card leaves the screen or the box
// is put away. it stands apart from the page's own script and reaches into it
// only through the few names it wraps at the foot here.
// what a box holds is fetched only for the cards the page builds (the card on
// show and the ones beside it, nearbyCards' build), once for each revision,
// with its picture fetched and decoded and its size kept, so a box beside the
// card on show opens at its own size with its picture in it. what was fetched
// is let go when its card leaves the cards the page keeps.
// bodies: card id -> {asked, rev, box, seen, wait}, box and seen (the picture,
// {src, natural}) set once both are in. drawn: the box shows its card's
// content. held: the box was asked for before it could show at its own size,
// and comes out once it can. after: the card on show's fetch the cards beside
// it wait for
const MAGIC_EDGE = 28;   // the pull's own strip, EDGE in the drawer's gesture
const PB = { el: document.getElementById("mbface")!, id: null, rev: 0, asked: 0,
  bodies: new Map(), drawn: false, held: false, after: null } as PhoneMagicBox;
// the four boxes round it, the outermost first: the outermost lifts it over the page
// (phoneMagicLift), and the four cut it to the rectangle on its way as it glides (boxGlide)
PB.cut = [...document.querySelectorAll<HTMLElement>(".mbcut")];
// a tap on a picture in the box expands it as the green button does (expand),
// and the picture zooms in it once it has landed (moving)
PB.view = magicView(PB.el, { placed: () => phoneMagicFit(), tall: true,
  openSite: url => window.open(url, "_blank", "noopener,noreferrer"),
  escape: () => { if (!cardPictureShown) phoneMagicSmall(true); },
  // each key typed in a box page, by its kind, for the input trail
  trail: (kind, mods) => trailPhone("frameKey", kind, mods),
  // a tap or key in the box's page counts toward the active minutes
  input: () => activityTouch(),
  // an agent's page in the box has audio or video playing, or no more: the phone's audio
  // plays through the silent switch while it does (phoneAudio)
  sounding: on => phoneBoxSounds(on),
  expand: from => { phoneMagicBig(from); return PB.view.big; },
  moving: () => !!PB.move,
  // an agent's page stays loaded, hidden, once its card is left, for the last
  // three while the page is shown, so going back to a card has it in the
  // drawer as it was, with no second load and no second reading of a widget's
  // record over the line (magicView's keep). none are made ahead here, as the
  // Mac's are: the phone's frames run on the page's own thread, beside its
  // swipes. only a page that has loaded is kept: one still loading goes with
  // its card, so the rest of its load never holds a swipe on the next
  // (phoneMagicSoon)
  keep: 3, keepLoaded: true,
  // the page shown has loaded: the box stops showing it as on its way
  loaded: () => phoneMagicLoading(),
  // the person is at the box, for a widget's message: it is out, in the drawer
  // or expanded over the page, and nothing else on the page has the keys, so
  // keys typed on the card below it never count
  atBox: () => {
    const live = document.activeElement;
    return (PB.view.big || (tickets.classList.contains("boxface") && drawerOpen())) &&
      (PB.el.contains(live) || !live || live === document.body);
  } });
// the cross takes a tap and never the keys. with the box out, Tab stays in the
// drawer (keepTabInMenu) and the cross was its one stop, so a Tab to get back
// to the reply box put the keys on it and the next space or return shut the
// box on the board, the cross never seen or touched. control+shift+period
// puts the box back from the keys
const PB_CROSS = PB.el.querySelector(".mbclose")!;
PB_CROSS.tabIndex = -1;
PB_CROSS.addEventListener("click", () => phoneMagicClose());
// the green button at the bar's other end expands the box over the dimmed
// page and puts it back (phoneMagicBig), and like the cross takes a tap and
// never the keys. a browser that cannot lift the box over the page
// (the top layer) leaves the button out
const PB_GROW = PB.el.querySelector<HTMLElement>(".mbgrow")!;
PB_GROW.tabIndex = -1;
PB_GROW.hidden = typeof PB.el.showPopover !== "function";
PB_GROW.addEventListener("pointerdown", () => { PB.pressFrom = document.activeElement; }, true);
PB_GROW.addEventListener("click", e => {
  const from = e.detail && PB.pressFrom ? PB.pressFrom : document.activeElement;
  PB.pressFrom = null;
  if (PB.view.big) phoneMagicSmall(true);
  else phoneMagicBig(from);
});
// the card the box belongs to, or null: the card on screen, on this project,
// not done, with an open box
function phoneMagicCard(){
  if (homeOpen || !lastState || !shownId) return null;
  const b = lastState.boxes.find(x => x.id === shownId);
  return b && b.project === activeProject && !b.done && b.magic && b.magic.open ? b as PhoneMagicCard : null;
}
// which face the drawer comes out with: the card list from the left, or the
// magic box from the right. chosen as it starts out, never while it is out or
// still going back, so it keeps the face it went out with. the box is fitted
// as its face is put on, since words hidden have no height to read. a face
// already on is left as it is: the box wearing it is fitted whenever what it
// holds or its room changes, and as it comes on show (fitList), so a pull
// from its edge starts with nothing measured
// the box face put on at a touch or a key reads the list's foot first, while the list is
// still laid out, and the face's fit as it goes on and the open's first fit take it from
// there (listFoot, in the box's drawer, below)
let footKeptUse = false, keepListFoot = () => {};
function drawerFace(box: boolean){
  if (tickets.classList.contains("live") || tickets.classList.contains("open")) return;
  if (tickets.classList.contains("boxface") === box) return;
  if (box) keepListFoot();
  tickets.classList.toggle("boxface", box);
  tickets.dataset.side = box ? "right" : "left";
  if (!box) return;
  footKeptUse = true;
  try { phoneMagicFit(); } finally { footKeptUse = false; }
}
function phoneMagicSync(){
  const b = phoneMagicCard();
  if (!b){
    // the card on screen's box shut by its agent goes as the cross has it go
    const shut = PB.id !== null && PB.id === shownId && !!lastState && lastState.boxes.some(x => x.id === PB.id && !(x.magic && x.magic.open));
    phoneMagicOff(shut);
    return;
  }
  if (PB.id !== b.id || PB.rev !== b.magic.rev) phoneMagicLoad(b.id, b.magic.rev, b.magic);
  // a widget's page hears what its agent answered since, a page kept from its
  // card's last showing as well
  PB.view.widgetSync(b.magic);
}
// the box gone with everything in it, and the drawer back if it was out for it.
// fade: put away by its cross or its agent, with the box out: it fades out where it
// stands (phoneBoxFade), its page in it until it has gone, and the drawer does not
// slide away with it. beside the card in the drawer, the card comes up on the drawer's
// spring as it fades; expanded, it fades over the card and the shade fades with it, and
// the card comes up after. with reduced motion, or with the box not out, it goes at
// once, as it did
let phoneBoxGoing = false;
function phoneMagicOff(fade?: boolean){
  // the board's next reading says it is shut and comes here again while it fades: left to finish
  if (phoneBoxGoing) return;
  const big = !!PB.view.big, out = tickets.classList.contains("boxface") && drawerOpen();
  if (!(fade && PB.drawn && !cardPictureStill(window) && (big || out))){
    phoneMagicSmall();
    if (out) closeDrawer();
    PB.held = false;
    if (PB.id === null) return;
    PB.id = null; PB.rev = 0; PB.asked++; PB.drawn = false;
    PB.view.clear();
    phoneMagicShows(null);
    phoneMagicLoading();
    return;
  }
  phoneBoxGoing = true;
  PB.held = false;
  PB.id = null; PB.rev = 0; PB.asked++; PB.drawn = false;
  const asked = PB.asked, fading = phoneBoxFade(big);
  // the card comes up on the drawer's spring, which stays where the box is, whole, as
  // the box fades; the fade is let go once the drawer has landed and taken its face off
  const cardUp = () => {
    boxFading = tickets.classList.contains("boxface") && drawerOpen();
    if (boxFading) closeDrawer();
    const keyed = boxFading && !!listRun && !!listRun.boxFade && listPlay.length > 0;
    boxFading = false;
    const letGo = () => { try { fading.cancel(); } catch (e) {} };
    if (keyed) listPlay[0].finished.then(letGo, letGo);
    else setTimeout(letGo, 1000);
  };
  if (!big) cardUp();
  fading.finished.then(() => {
    if (big){ phoneMagicSmall(false, true); cardUp(); }
    phoneBoxGoing = false;
    // a box drawn again meanwhile is left as it is
    if (PB.asked !== asked) return;
    PB.view.clear();
    phoneMagicShows(null);
    phoneMagicLoading();
  }, () => { phoneBoxGoing = false; });
}
// the box fading out where it stands: its strength to nothing and its size to
// PB_FADE_TO over PB_FADE_OUT_MS, quick from the first frame (PB_FADE_EASE), the
// mock's "Quick fade", and it stays gone until it is let go. expanded, the shade
// over the page fades with it
const PB_FADE_OUT_MS = 180, PB_FADE_TO = .96, PB_FADE_EASE = "cubic-bezier(0, 0, 0.58, 1)";
function phoneBoxFade(big: boolean){
  if (big){
    const shade = phoneMagicShade();
    shade.style.pointerEvents = "none";
    shade.getAnimations().forEach(a => a.cancel());
    shade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: PB_FADE_OUT_MS, easing: PB_FADE_EASE, fill: "forwards" });
  }
  return PB.el.animate([{ opacity: 1, scale: "1", transformOrigin: "50% 50%" },
    { opacity: 0, scale: String(PB_FADE_TO), transformOrigin: "50% 50%" }],
  { duration: PB_FADE_OUT_MS, easing: PB_FADE_EASE, fill: "forwards" });
}
// the card on show's box: drawn at once if the page already has it, and
// otherwise when it and its picture are in. another card's box is cleared
// first; a new revision of the same card's leaves the last one shown meanwhile.
// an agent's page is the one box drawn before it is in: the card says its box
// holds one (magic.kind), so the box can come out at once and show it is on
// its way, and it is not a size it would have to change from, since a page
// takes the whole room until it says its height. a pull for it is never
// swallowed while hundreds of KB come over a slow line (phoneMagicReady)
function phoneMagicLoad(id: string, rev: number, magic?: CardMagic){
  const asked = ++PB.asked;
  if (PB.id !== id){ phoneMagicSmall(); PB.view.clear(); phoneMagicShows(null); PB.drawn = false; }
  PB.id = id; PB.rev = rev;
  const have = PB.bodies.get(id);
  if (have && have.box && (have.asked === rev || have.rev === rev)){ phoneMagicDraw(have); return; }
  if (!PB.drawn && magic && magic.kind === "html"){
    PB.view.draw({ kind: "html", box: id, rev, widget: magic.widget }, null, true);
    PB.drawn = true;
    phoneMagicFit();
  }
  phoneMagicFetch(id, rev).then(have => {
    // the card on screen or its box changed while this was in the air
    if (asked !== PB.asked) return;
    // nothing came: the next reading of the board asks again
    if (!have){ PB.rev = 0; return; }
    phoneMagicDraw(have);
  });
}
// a heavy agent's page (PB_HEAVY) is drawn held (the view's hold), and made
// once the card has settled (phoneMagicSoon). a light one is made at once, as
// every page was: it has loaded long before a next swipe could start, and the
// box comes out at its own height with the page drawn in it
function phoneMagicDraw(have: MagicFetch){
  const box = have.box!;
  PB.view.draw(box, have.seen, box.kind === "html" && (box.html || "").length > PB_HEAVY);
  phoneMagicShows(have.seen);
  PB.drawn = true;
  phoneMagicFit();
  phoneMagicSoon(phoneMagicOut());
}
// a heavy agent's page is made once the card on show has settled, never on a
// swipe's path. on the phone (WebKit) the box's frame runs on this page's own
// thread, so the page's parse, its styles, its fonts and pictures and its
// script hold every touch until they are done: in the iPhone Simulator a page
// whose script ran 850 ms held the card's next swipe 856 ms. heavy: a page
// past PB_HEAVY characters, mostly pictures written into it, which took 40-75
// ms in the Simulator at 340 KB and about 0.85 s on a phone. it is made
// PB_SETTLE_MS after the card came on show or the last touch, whichever is
// later, and every touch (a finger down, moving or lifted) puts it off again,
// so a run of swipes through the cards never makes one. with the box out or
// expanded, where the person is waiting for it, it is made as soon as no
// finger is moving. a card left first never makes its page, and one left
// while its page loads lets it go (keepLoaded, above). meanwhile the box,
// which can come out at once, shows it is on its way (phoneMagicLoading)
const PB_SETTLE_MS = 500, PB_HEAVY = 100000;
let phoneMagicSettle = 0;
function phoneMagicSoon(now?: boolean){
  if (phoneMagicSettle){ clearTimeout(phoneMagicSettle); phoneMagicSettle = 0; }
  if (!PB.drawn || PB.view.page || !PB.view.loading()) return;
  phoneMagicSettle = setTimeout(phoneMagicMake, now ? 0 : PB_SETTLE_MS);
}
function phoneMagicMake(){
  phoneMagicSettle = 0;
  // a pull of the drawer, a swipe of the card or a move of the box still
  // running: it waits for them
  if (pullGoing() || PB.move){ phoneMagicSettle = setTimeout(phoneMagicMake, 100); return; }
  if (PB.view.load()) phoneMagicFit();
}
// the box is out where the person sees it: in the drawer, or expanded
function phoneMagicOut(){
  return !!PB.view.big || (tickets.classList.contains("boxface") && drawerOpen());
}
for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) addEventListener(type, () => {
  if (phoneMagicSettle) phoneMagicSoon(type === "touchend" && phoneMagicOut());
}, { capture: true, passive: true });
// the box showing its page is on its way: its body wears the board's paper with
// a small ring in the middle (#mbface.loading, magicSign) until the page has
// loaded, so a box brought out before its page is made, or while it loads, is
// seen to be coming and never stands blank. the ring fills as the page's text
// comes from the board (its fetch's share), then turns while the page starts
function phoneMagicLoading(){
  const ask = PB.id === null ? null : PB.bodies.get(PB.id);
  magicSign(PB.view, PB.drawn, ask && !ask.box ? ask.share : null);
}
// what a card's box holds, fetched once for each revision and kept, with its
// picture fetched and decoded before the box counts as in. a newer revision
// than the one asked for is kept as itself. a fetch that comes back for a
// card let go meanwhile is let go too
function phoneMagicFetch(id: string, rev: number){
  const have = PB.bodies.get(id);
  if (have && (have.asked === rev || have.rev === rev)) return have.wait!;
  if (have) phoneMagicForget(have);
  const ask: MagicFetch = { asked: rev, rev, box: null, seen: null, share: null };
  // the share of the text in so far is the loading ring's, while the box is this card's
  const body = magicBodyRead("/magic/body?box=" + encodeURIComponent(id), { cache: "no-store", credentials: "same-origin" }, share => {
    ask.share = share;
    if (PB.id === id && PB.bodies.get(id) === ask) phoneMagicLoading();
  });
  ask.wait = body.then(async box => {
    if (PB.bodies.get(id) !== ask) return null;
    // nothing came: the ring stops at no share it reached and turns until the
    // board is asked again
    if (!box){ PB.bodies.delete(id); if (PB.id === id) phoneMagicLoading(); return null; }
    const seen = box.kind === "image" && box.src ? await phoneMagicPicture(box.src) : null;
    if (PB.bodies.get(id) !== ask) return null;
    Object.assign(ask, { rev: box.rev, box, seen });
    // the text is in: a box still held for it (one asked again after a download
    // broke off) turns its ring until it is drawn, never standing full and still
    if (PB.id === id) phoneMagicLoading();
    return ask;
  });
  PB.bodies.set(id, ask);
  if (PB.id === id) phoneMagicLoading();
  return ask.wait;
}
// a box's picture loaded, decoded and its size read, so the box takes its shape
// at once (the view's seen). from its own address, which the server sandboxes;
// a blob: copy is this origin's. one that will not load is left to the view,
// which loads it itself as it always did
async function phoneMagicPicture(src: string): Promise<MagicPicture | null>{
  const img = new Image();
  const loaded = await new Promise<boolean>(done => { img.onload = () => done(true); img.onerror = () => done(false); img.src = src; });
  if (!loaded) return null;
  await img.decode().catch(() => {});
  return { src, natural: [img.naturalWidth, img.naturalHeight], img };
}
// a picture let go, and the one the box shows (PB.seen), held while it shows
function phoneMagicForget(have: MagicFetch){
  have.seen = null;
}
function phoneMagicShows(seen: MagicPicture | null){
  PB.seen = seen;
}
// as the page builds its cards (reachCards): the open box of each card it
// builds is fetched, and what was fetched for a card it no longer keeps, or
// for a box shut or past its revision, is let go. the card on show's own is
// kept while it shows. the card on show's box comes first: while it is still
// on its way the cards beside it wait for it, so on a slow line they do not
// share the line with the box being looked at
function phoneMagicAhead(){
  if (!lastState) return;
  // a kept page goes with its box closed or filled again, or its card done
  PB.view.keepOnly(new Set(lastState.boxes.filter(x => x.magic && x.magic.open && !x.done).map(x => x.id + ":" + x.magic!.rev)));
  const { build, keep } = nearbyCards();
  const open: (id: string) => PhoneMagicCard | null = id => {
    const b = lastState!.boxes.find(x => x.id === id);
    return b && b.project === activeProject && !b.done && b.magic && b.magic.open ? b as PhoneMagicCard : null;
  };
  const first = PB.id !== null && PB.bodies.get(PB.id);
  if (first && !first.box){
    if (PB.after !== first.wait){
      const wait = PB.after = first.wait!;
      wait.then(() => { if (PB.after === wait){ PB.after = null; reachCards(); } });
    }
  } else for (const id of build){
    const b = open(id);
    if (b) phoneMagicFetch(id, b.magic.rev);
  }
  for (const [id, have] of PB.bodies){
    if (id === PB.id) continue;
    const b = keep.has(id) && open(id);
    if (b && (have.asked === b.magic.rev || have.rev === b.magic.rev)) continue;
    PB.bodies.delete(id);
    phoneMagicForget(have);
  }
}
// the box can come out at its own size: its card's box is drawn, and holds no
// picture still on its way. an agent's page is drawn from the moment its card
// is shown (phoneMagicLoad), and comes out showing it is on its way
function phoneMagicReady(){
  const b = phoneMagicCard();
  return !!b && PB.drawn && PB.id === b.id && !PB.view.waiting();
}
// a box asked for before it was ready comes out as soon as it is, as the key
// would bring it, unless another drawer than the card list is out by then
function phoneMagicHeld(){
  if (!PB.held || !phoneMagicReady()) return;
  PB.held = false;
  const out = menuOut();
  if (out && out !== tickets) return;
  if (out === tickets && tickets.classList.contains("boxface")) return;
  drawerKey(null, true);
}
// the box at its own size in the drawer, as on the board: the drawer's width
// and height are the room it is fitted to, its height no more than leaves the
// gap under it equal to the gap over it with the card at its lowest
// (phoneMagicCap, below, from the box's top edge, which stands level with the
// section names' pill), so longer words scroll inside it under its fade. it
// ends where what it shows ends: a picture in its own shape, words and a page
// at their own height, with none of the box's white over or under them, and
// the card comes up under it (listSlack). a picture still on its way keeps it
// hidden. a box held for its size comes out once it is fitted
let phoneMagicCap = () => Infinity;
// a box on its way between the drawer and its expanded place (phoneMagicMove)
// is fitted once it lands, so nothing is measured off it as it moves. one
// about to glide back into the drawer (going) is fitted to the cap it last had
// there, and the drawer is left as it stands: reading the cap and fitting the
// drawer lay the hidden card list out, which held the box 30 to 50ms on the
// Simulator before it set off, and both are done again as it lands
function phoneMagicFit(going?: boolean){
  phoneMagicLoading();
  if (PB.move) return;
  if (PB.view.big){ phoneMagicPlaceBig(); return; }
  const cap = going && PB.cap !== undefined ? PB.cap : phoneMagicCap();
  const room = { width: tickets.clientWidth, height: Math.min(tickets.clientHeight, cap) };
  if (!room.width || !(room.height > 0)) return;
  PB.cap = cap;
  const want = PB.view.want(room), frame = phoneMagicFrame(want);
  const at = frame ? MagicBox.fit({ width: room.width - frame.across, height: room.height }, frame.want) : MagicBox.fit(room, want);
  Object.assign(PB.el.style, { width: at.width + (frame ? frame.across : 0) + "px", height: at.height + "px",
    visibility: PB.view.waiting() ? "hidden" : "" });
  if (tickets.classList.contains("boxface") && !going) fitList();
  if (PB.held) phoneMagicHeld();
}
addEventListener("resize", () => phoneMagicFit());
// the page hidden lets go of the kept pages, as the Mac board's does; the card
// on show keeps its own
document.addEventListener("visibilitychange", () => { if (document.hidden) PB.view.keepOnly(new Set<string>()); });
// a picture's own size against the box's frame as it is drawn: its edge lines
// across, and down its edge lines and its bar, which stand in for the head,
// each at the fraction of a pixel it is drawn at, so the picture meets the
// edges and the bar's line with none of the box's white between on the sides
// its shape reaches. none while the box is put away, with no bar to read
function phoneMagicFrame(want: MagicWant | null){
  const natural = PB.view.natural;
  if (!want || !(want.width! > 0) || !natural) return null;
  const bar = parseFloat(getComputedStyle(PB.view.bar).height);
  if (!(bar > 0)) return null;
  const box = getComputedStyle(PB.el), body = getComputedStyle(PB.view.body), px = (s: CSSStyleDeclaration, name: StyleWords) => parseFloat(s[name]) || 0;
  const down = px(box, "borderTopWidth") + px(box, "borderBottomWidth") + px(body, "marginTop") + px(body, "marginBottom");
  return { across: px(box, "borderLeftWidth") + px(box, "borderRightWidth"),
    want: { width: natural[0], height: natural[1], head: bar + down } };
}
// how far down the box reaches, from the box's top: its own foot, the bottom
// edge it is drawn with, whatever it holds. the box has an edge line, so the
// white it keeps under its words is drawn and the card may not stand over it
// (listSlack, below). expanded, the drawer under the shade keeps the foot the
// box had in it, and on the box's way back the foot it lands with
function phoneMagicFoot(){
  return PB.view.big || PB.move ? PB.foot! : PB.el.offsetHeight;
}
// the green button: the box expanded over the dimmed page to the whole
// screen, whatever it holds. its bar's buttons stay where they stood at 95%
// of the screen in its middle, inside the safe areas (MagicBox.grow): the
// bar is padded out to there from each side and the foot, with the box's
// edge line, which it no longer draws, counted in at the width it was drawn
// at (read off the probe, which wears one). the box is lifted into the
// browser's top layer where it stands in the drawer, with nothing of it
// moved, so a page in it keeps running and lays itself out again at the new
// width; the shade goes up first, under it, and fades in as the box grows
// out of its place in the drawer (phoneMagicMove), where it stands as the
// move's last frame draws it (phoneMagicTravel) until it lands on the whole
// screen (.full). the drawer stays out behind them, its pulls held off
// (below). from: what held the focus as it was asked for, which has it
// again as the box goes back
let phoneSafe: HTMLDivElement | null = null;
function phoneMagicSafe(){
  if (!phoneSafe){
    phoneSafe = document.createElement("div");
    phoneSafe.style.cssText = "position:fixed; top:env(safe-area-inset-top, 0px); right:env(safe-area-inset-right, 0px);" +
      " bottom:env(safe-area-inset-bottom, 0px); left:env(safe-area-inset-left, 0px); visibility:hidden; pointer-events:none;" +
      " border-top:var(--edge) solid transparent";
    document.body.append(phoneSafe);
  }
  return { safe: phoneSafe.getBoundingClientRect(), edge: parseFloat(getComputedStyle(phoneSafe).borderTopWidth) || 0 };
}
function phoneMagicPlaceBig(){
  const { safe, edge } = phoneMagicSafe();
  const was = MagicBox.grow({ left: 0, top: 0, width: innerWidth, height: innerHeight }, MagicBox.BIG.phone,
    false, { left: safe.left, top: safe.top, width: safe.width, height: safe.height });
  const s = PB.el.style;
  s.setProperty("--mb-big-l", was.left + edge + "px");
  s.setProperty("--mb-big-r", innerWidth - was.left - was.width + edge + "px");
  s.setProperty("--mb-big-b", innerHeight - was.top - was.height + edge + "px");
  const screen = phoneMagicScreen();
  const at = PB.el.classList.contains("full") ? { left: "0px", top: screen.top + "px", width: innerWidth + "px", height: screen.height + "px" }
    : phoneMagicTravel().box;
  Object.assign(s, { left: at.left, top: at.top, width: at.width, height: at.height, visibility: PB.view.waiting() ? "hidden" : "" });
}
// the screen the expanded box takes: the whole of it, and with a keyboard up
// the part the keyboard leaves, standing where the page's shell stands
// (applyShell). its scroller then ends at the keyboard's top, so the caret's
// line is brought into view inside the box and the phone has no cause to
// move the page
function phoneMagicScreen(){
  const kb = appliedObstruction && appliedTop !== null;
  return { top: kb ? appliedTop! : 0, height: kb ? appliedVvHeight! : innerHeight };
}
// where the move out ends and the move back sets off: its screen (above),
// drawn as the box is on its way, laid out inside as it is in the drawer
// (#mbface:is(.big, .moving)). its edge line just past the screen's edges,
// clear, and its corners square; the white of its padding standing in for
// the status bar's height over words, a page or a site, and for the bar's
// extra height under the buttons, so what it holds ends where it ends once
// it has landed. its buttons moved on their own left, from the bar's ends to
// where they stand once it has landed. so the last frame is its screen as it
// stands landed (.full), and nothing moves as it lands
const PB_HOME = { left: "0px" };
function phoneMagicTravel(){
  const { safe, edge } = phoneMagicSafe(), big: (n: string) => number = n => parseFloat(PB.el.style.getPropertyValue("--mb-big-" + n)) || 0;
  const screen = phoneMagicScreen();
  return { box: { left: -edge + "px", top: screen.top - edge + "px", width: innerWidth + 2 * edge + "px", height: screen.height + 2 * edge + "px",
      borderRadius: "0px", borderColor: "transparent",
      paddingTop: PB.view.body.matches('[data-kind="image"], .alone') ? "0px" : safe.top + "px", paddingBottom: big("b") + "px" },
    grow: { left: -big("r") + "px" }, close: { left: big("l") + "px" } };
}
// how the box is drawn now, wherever a move has got: its rectangle on the
// screen, its corner, its edge line's colour and its padding, and where its
// buttons have been moved to
function phoneMagicNow(){
  const r = PB.el.getBoundingClientRect(), c = getComputedStyle(PB.el);
  return { box: { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px",
    borderRadius: c.borderTopLeftRadius, borderColor: c.borderTopColor, paddingTop: c.paddingTop, paddingBottom: c.paddingBottom },
    grow: { left: getComputedStyle(PB_GROW).left }, close: { left: getComputedStyle(PB_CROSS).left } };
}
function phoneMagicShade(){
  if (PB.shade) return PB.shade;
  const shade = PB.shade = document.createElement("div");
  shade.id = "mbshade";
  shade.setAttribute("popover", "manual");
  shade.setAttribute("aria-hidden", "true");
  shade.addEventListener("click", () => phoneMagicSmall(true));
  for (const type of ["touchstart", "mousedown"]) shade.addEventListener(type, e => e.stopPropagation(), { passive: true });
  document.body.append(shade);
  return shade;
}
// the box lifted into the top layer (on), over the shade, or put back out of it: the
// outermost of the four boxes round it goes up with the box in it, a clear layer over
// the whole screen there (.mbcut:popover-open), so a glide's cut is in the top layer
// with the box and cuts it. it goes up after the shade, which stands it over that
function phoneMagicLift(on: boolean){
  const top = PB.cut[0];
  if (on){
    top.setAttribute("popover", "manual");
    if (!top.matches(":popover-open")) top.showPopover();
    return;
  }
  try { top.hidePopover(); } catch (e) {}
  top.removeAttribute("popover");
}
// the parts of the box that glide with it (the view's parts, boxGlide), and its cut
function phoneMagicParts(): BoxParts {
  return { ...PB.view.parts(), cut: PB.cut };
}
// the box zoomed between its place in the drawer and its expanded one, as the
// board's is (magicMove, index.html), on a picture's time and curve as it
// zooms out of its card (CARD_PICTURE_MS, CARD_PICTURE_EASE): its own left,
// top, width and height on the screen, eased from where it was drawn (from) to
// where it now stands, what it holds laid out again at every size on the way.
// with them, and nothing else laid out again, its corner, its edge line's
// colour and its padding, and its two buttons, each moved on its own left
// only (phoneMagicTravel). all of it is worked out on each frame with the
// box's own rectangle, never on a layer of its own, so nothing drifts off the
// box; held at the last frame until it lands, which draws the same.
// a picture shown alone glides instead, as the board's does (boxGlide,
// card-logic.js): laid out on the whole screen (.full) both ways, as it lands
// going out, and drawn out of that one layout by the compositor alone, cut to
// the rectangle on its path by the four boxes round it, which are slid on the
// compositor, their corners eased between the drawer's and the screen's square ones
// on the page's thread (the corners turn square as the box grows and round as it
// shrinks, as they always did), its bar, buttons, picture and save button moved with
// it and its outline drawn round it by the outermost of the four. a clip eased on the
// compositor cut it before, which a Chromium (the Mac app's narrow view,
// Android) drew a frame or more behind the box, so the box was cut short as it
// opened and its bar and buttons went missing. and the box went up into the top
// layer itself, where an iPhone read it, in the same task, at its size in the
// drawer at its place on the whole screen, so the clip's shares were worked out
// on the drawer's rectangle and drawn on the screen's, and the box stood nearly
// the whole screen from its first frame: the outermost of the four goes up now,
// and the box in it reads its own size. going out, the glide waits for its first
// frames to be drawn (phoneMagicFirstFrame). going back, where it lands is read
// off its place in the drawer before it is laid out on the whole screen again.
// the old move eased its own left,
// top, width and height on the page's thread, so where a frame took longer
// than the screen's the box stood still while the shade went on fading.
// turned round on its way, it goes back in the time it had spent, as the
// picture does. it travels in the top layer both ways, over the shade, and
// lands back in the drawer once it is there. with reduced motion it does not
// travel: it fades in where it now stands, quickly
const PB_BIG_MS = CARD_PICTURE_MS, PB_BIG_EASE = CARD_PICTURE_EASE, PB_FADE_MS = 160, PB_SHADE_SLACK_MS = 400;
const phoneMagicTime = (part = 1) => cardPictureStill(window) ? { duration: PB_FADE_MS, easing: "ease" }
  : { duration: PB_BIG_MS * part, easing: PB_BIG_EASE };
function phoneMagicMove(from: PhoneMagicFrame | null){
  const s = PB.el.style;
  if (s.visibility === "hidden") return;
  if (cardPictureStill(window)){ PB.el.animate([{ opacity: 0 }, { opacity: 1 }], phoneMagicTime()); return; }
  if (!from) return;
  const time: KeyframeAnimationOptions = { ...phoneMagicTime(from.part), fill: "forwards" };
  const glides = !!from.seen && boxGlides(phoneMagicParts());
  if (!glides && PB.el.classList.contains("full")) return;
  let move: Animation, parts: Animation[], pageHeld = false;
  if (glides){
    let to = null;
    if (!PB.view.big){
      // on its way back: where it lands in the drawer, then up over the shade on the whole screen to get there
      PB.foot = PB.el.offsetHeight;
      to = boxLanded(PB.el, phoneMagicParts());
      PB.el.classList.add("moving", "full");
      phoneMagicLift(true);
      phoneMagicPlaceBig();
    }
    [move, ...parts] = boxGlide(PB.el, phoneMagicParts(), from.seen!, to, time);
  } else {
    let to;
    if (PB.view.big){
      pageHeld = phoneMagicHoldPage(true);
      to = phoneMagicTravel();
    } else {
      // on its way back: where it stands in the drawer, then up over the shade again to get there
      PB.foot = PB.el.offsetHeight;
      pageHeld = phoneMagicHoldPage(false);
      const r = PB.el.getBoundingClientRect(), c = getComputedStyle(PB.el);
      PB.el.classList.add("moving");
      phoneMagicLift(true);
      Object.assign(s, { left: r.left + "px", top: r.top + "px" });
      to = { box: { left: s.left, top: s.top, width: s.width, height: s.height, borderRadius: c.borderTopLeftRadius,
        borderColor: c.borderTopColor, paddingTop: "0px", paddingBottom: "0px" }, grow: PB_HOME, close: PB_HOME };
    }
    move = PB.el.animate([from.box, to.box], time);
    parts = [PB_GROW.animate([from.grow, to.grow], time), PB_CROSS.animate([from.close, to.close], time)];
  }
  PB.move = move;
  // timed, so a stall on its way writes down what ran (watchMove, card-report.js)
  if (typeof watchMove === "function") watchMove(move, PB.view.big ? "open" : "close", glides ? "glides" : "words", pageHeld);
  PB.moveParts = parts;
  if ((glides && PB.view.big) || pageHeld) phoneMagicFirstFrame(move, [move, ...parts, ...PB.shade ? PB.shade.getAnimations() : []]);
  move.onfinish = () => {
    if (PB.move !== move) return;
    PB.move = null;
    if (PB.view.big) PB.el.classList.add("full");
    else phoneMagicLand();
    phoneMagicFit();
    phoneMagicMoveOff([move, ...parts]);
  };
}
// a page's frame held at the size it lands at for the whole of a move. the box
// moves on the page's thread by its left, top, width and height, and the page in
// it was laid out again at every size on the way (its own refit and its
// pictures with it: 26 to 43ms frames and the box jumping 62 to 139px on the
// Simulator with the model selector page), so the frame is given the size it is
// laid out at once the box has landed, read here, and the page lays itself out
// once: an expand shows the page at its full size, cut off at the growing edge,
// and a shrink at its small layout. the box scrolls nothing meanwhile
// (overflow). let go as the move is (phoneMagicMoveOff). a box with no page in
// it holds nothing and returns false. landed: the box is read as it stands
// landed, which is the whole screen (.full) for an expand, and as it stands in
// the drawer for a shrink, where it is read before it is lifted
function phoneMagicHoldPage(landed: boolean){
  const body = PB.view.body, frame = body.querySelector<HTMLElement>(":scope > .mbframe");
  if (!frame || PB.view.waiting()) return false;
  const full = PB.el.classList.contains("full");
  if (landed && !full){ PB.el.classList.add("full"); phoneMagicPlaceBig(); }
  const r = frame.getBoundingClientRect();
  if (landed && !full){ PB.el.classList.remove("full"); phoneMagicPlaceBig(); }
  if (!(r.width > 0) || !(r.height > 0)) return false;
  PB.pageHeld = { frame, body, width: frame.style.width, height: frame.style.height, overflow: body.style.overflow };
  Object.assign(frame.style, { width: r.width + "px", height: r.height + "px" });
  body.style.overflow = "hidden";
  return true;
}
function phoneMagicLetPageGo(){
  const held = PB.pageHeld;
  if (!held) return;
  PB.pageHeld = null;
  Object.assign(held.frame.style, { width: held.width, height: held.height });
  held.body.style.overflow = held.overflow;
}
// a glide out waits for its first frames to be drawn, as the drawer's runs do
// (playList): the first lays the box out on the whole screen and draws it there,
// and on the Simulator the one after it always takes two of the screen's frames,
// the clock started or not. started at once, the box was first drawn 22 to 74%
// of the way out; started on the second frame, 51 to 53% (10 of 10); started on
// the third, 36 to 39%, as the screen first draws it two of its frames on. a
// clock started a screen's frame after the third had the screen draw the
// outermost of the four boxes on its way while the rest stood at their start:
// the box at its size in the drawer, some 100px lower (7 of 10). so it starts
// on the third (20261208). the way back, which lays nothing out and is not
// held, is drawn 13 to 28% along. the box, its parts and the shade stand at
// their start meanwhile, the shade's fade with them, so the two keep one clock
function phoneMagicFirstFrame(move: Animation, playing: Animation[]){
  const now = document.timeline?.currentTime as number | null;
  if (now == null || typeof requestAnimationFrame !== "function") return;
  for (const a of playing){
    const fill = a.effect?.getTiming().fill;
    a.effect?.updateTiming({ fill: fill === "forwards" || fill === "both" ? "both" : "backwards" });
    a.startTime = now + 60000;
  }
  const wait = (frames: number) => requestAnimationFrame(() => {
    if (PB.move !== move){
      // stopped before it began: what was held ahead starts now, so a shade does not stay dark
      const t = document.timeline.currentTime as number | null;
      if (t != null) for (const a of playing) if (a.playState !== "idle" && (a.startTime as number) > t) a.startTime = t;
      return;
    }
    if (frames > 1){ wait(frames - 1); return; }
    const at = document.timeline.currentTime as number | null;
    if (at != null) for (const a of playing) a.startTime = at;
  });
  wait(3);
}
// a move and its parts' moves let go, and the cut and the outline it draws with them
function phoneMagicMoveOff(moves: Animation[]){
  for (const a of moves) a.cancel();
  phoneMagicLetPageGo();
  PB.cut[0].classList.remove("gliding");
  PB.cut[0].style.filter = "";
}
// out of the top layer and back in its place in the drawer, a picture from
// its words shown alone (view.solo) giving way to the words. one that glided
// back, laid out on the whole screen for the way, is fitted to the drawer again
function phoneMagicLand(){
  const full = PB.el.classList.contains("full");
  PB.el.classList.remove("moving", "full");
  phoneMagicLift(false);
  Object.assign(PB.el.style, { left: "", top: "" });
  PB.view.solo(null);
  if (full) phoneMagicFit();
}
// how the box is drawn now, however far a move has got, which stops there
// (at): one on its way back lands in the drawer at once. in the drawer its
// buttons stand where it lays them out, and landed on the whole screen it is
// drawn as the move out's last frame (phoneMagicTravel). and the share of the
// whole time the next move and the shade take (part), the time a move turned
// round had spent (cardPictureTurn). null with reduced motion, where it never
// travels, and for a box not drawn
function phoneMagicMoveStop(){
  const move = PB.move, still = cardPictureStill(window);
  const at: PhoneMagicFrame | null = still ? null : move ? phoneMagicNow() : PB.el.classList.contains("full") ? phoneMagicTravel()
    : PB.el.getBoundingClientRect().width ? { ...phoneMagicNow(), grow: PB_HOME, close: PB_HOME } : null;
  if (at){ at.part = cardPictureTurn(move); at.seen = boxSeen(PB.el, phoneMagicParts()); }
  if (!move) return at;
  PB.move = null;
  phoneMagicMoveOff([move, ...PB.moveParts!]);
  if (!PB.view.big) phoneMagicLand();
  return at;
}
function phoneMagicBig(from: Element | null | undefined){
  if (PB.view.big || !PB.drawn || typeof PB.el.showPopover !== "function") return;
  const was = phoneMagicMoveStop();
  PB.foot = PB.el.offsetHeight;
  PB.bigFrom = from && from !== document.body ? from : null;
  const shade = phoneMagicShade();
  clearTimeout(PB.shadeDown);
  shade.getAnimations().forEach(a => a.cancel());
  shade.style.pointerEvents = "";
  if (!shade.matches(":popover-open")) shade.showPopover();
  PB.view.expand(true);
  phoneMagicLift(true);
  // one that does not travel (reduced motion, or not drawn or not yet seen) is the
  // whole screen at once, and a picture glides on its layout there (phoneMagicMove)
  if (!was || PB.view.waiting() || boxGlides(phoneMagicParts())) PB.el.classList.add("full");
  phoneMagicPlaceBig();
  shade.animate([{ opacity: 0 }, { opacity: 1 }], phoneMagicTime(was ? was.part : 1));
  phoneMagicMove(was);
}
// and back in the drawer, by the button again, Escape, a tap on the shade, the
// drawer going or the box going, as the shade fades out. glide: the button,
// Escape and the shade, after which the drawer stays where it is, and the box
// shrinks back into its place in it (phoneMagicMove); the drawer going or the
// box going put it back at once, and land it at once if it is still on its
// way. the focus goes back to what held it as the box was expanded, unless it
// has been put somewhere else on the page meanwhile. one that glides back sets
// off fitted to the cap it had (phoneMagicFit), and the drawer is fitted as it
// lands, unless that leaves it a size other than the foot it was expanded with
// (the window or its words changed meanwhile): then it is fitted afresh, with
// the cap read again and the drawer fitted around it at once, so the card goes
// down with the box and it lands at the size it glided to; one that does not
// set off after all is fitted whole at once
function phoneMagicSmall(glide?: boolean, faded?: boolean){
  if (!PB.view.big){ if (!glide && PB.move) phoneMagicMoveStop(); return; }
  const was = phoneMagicMoveStop(), going = !!glide && !!was;
  PB.view.expand(false);
  PB.el.classList.remove("full");
  phoneMagicLift(false);
  Object.assign(PB.el.style, { left: "", top: "", width: "", height: "" });
  phoneMagicFit(going);
  if (going && PB.el.offsetHeight !== PB.foot) phoneMagicFit();
  // the shade fading out takes no tap: the page under it is the person's again. it is set going
  // before the box's move, so a move that waits for its first frames (a page, phoneMagicMove)
  // holds the shade's fade with it and the two keep one clock. it goes when its fade has run
  // (the timer is the fall-back, later than a start held for those frames)
  const shade = PB.shade!, hide = () => { try { shade.hidePopover(); } catch (e) {} }, time = phoneMagicTime(was ? was.part : 1);
  shade.style.pointerEvents = "none";
  shade.getAnimations().forEach(a => a.cancel());
  if (faded){
    // the shade has faded already, with the box that went (phoneBoxFade)
    clearTimeout(PB.shadeDown);
    hide();
  } else {
    const fade = shade.animate([{ opacity: 1 }, { opacity: 0 }], { ...time, fill: "forwards" });
    const away = () => { clearTimeout(PB.shadeDown); shade.getAnimations().forEach(a => a.cancel()); hide(); };
    fade.onfinish = () => { if (PB.shade === shade) away(); };
    PB.shadeDown = setTimeout(away, time.duration + PB_SHADE_SLACK_MS);
  }
  if (glide) phoneMagicMove(was);
  if (!PB.move){ if (going) phoneMagicFit(); PB.view.solo(null); }
  const back = PB.bigFrom, now = document.activeElement;
  PB.bigFrom = null;
  if (!back || !back.isConnected || now === back || (now && now !== document.body && !PB.el.contains(now))) return;
  back.focus({ preventScroll: true });
}
// while it is expanded every press on it and on its shade is its own: none
// starts a pull of the drawer behind it, which hears presses on the whole page
for (const type of ["touchstart", "mousedown"]) PB.el.addEventListener(type, e => { if (PB.view.big) e.stopPropagation(); }, { passive: true });
// Escape puts it back, ahead of the drawer's own Escape, which would put the
// drawer away. an open picture over it keeps Escape for itself
addEventListener("keydown", e => {
  if (!PB.view.big || e.key !== "Escape" || e.defaultPrevented || imeKey(e)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) phoneMagicSmall(true);
}, true);
// control+shift+left and right while it is expanded go to the widget's page in
// it, which flips its items with them, as they would with the keys in the page
// (view.widgetKey), and not to the cards behind it; ahead of the drawer's own
// keys, which would step the card. a box that holds no widget's page, or one
// put back, leaves the keys as they were
addEventListener("keydown", e => {
  if (!PB.view.big || e.altKey || imeKey(e) || cardPictureShown) return;
  const shortcut = cardShortcut(e);
  if (!shortcut || shortcut.action !== "navigate" || !PB.view.widgetKey(e)) return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
// the cross: the drawer goes back and the box is put away, as the board's
// cross does; what it held is kept, and the card's agent brings it back by
// filling it again. the card on screen gets a magic of its own, shut: the one
// it has is shared with the card kept as the board sent it (mergeReading copies
// a card and not what is inside it), and shutting that one would keep the box
// shut on this phone for as long as the board's card read the same, though the
// close never landed or the box was opened again before the next reading
function phoneMagicClose(){
  const id = PB.id;
  if (!id) return;
  const b = lastState && lastState.boxes.find(x => x.id === id);
  if (b && b.magic) b.magic = { ...b.magic, open: false };
  phoneMagicOff(true);
  fetch("/magic/close?box=" + encodeURIComponent(id), { method: "POST", credentials: "same-origin" })
    .then(() => poll(), () => {});
}
// a pull's face is chosen as the touch or the press comes down, ahead of the
// drawer's own gesture, which then takes the drawer from whichever side it
// stands on: the left edge's strip the card list, the right edge's the box. on
// a card with no box the drawer stays on the left, and a pull from the right
// edge brings nothing out but dips the card, as the key does there (edgeDip).
// on a card whose box is not ready (phoneMagicReady) the drawer stays on the
// left too, so it never comes out tall and blank, and the pull holds the box
// to come out once it is (edgeDip). a touch anywhere but the right edge lets a
// held box go
for (const type of ["touchstart", "mousedown"] as const) addEventListener<"touchstart" | "mousedown", Targeted<PressEvent, MaybeElement>>(type, e => {
  const at = e.touches ? e.touches[0] : e;
  if (!at || (type === "mousedown" && e.button !== 0)) return;
  if (at.clientX < innerWidth - MAGIC_EDGE) PB.held = false;
  if (at.clientX <= MAGIC_EDGE) drawerFace(false);
  else if (at.clientX >= innerWidth - MAGIC_EDGE) drawerFace(phoneMagicReady());
  if (type === "touchstart") edgeDipUntil = Infinity;
  if (type === "touchstart" || !(e.timeStamp <= edgeDipUntil)) edgeDipBegin(at, e);
}, { capture: true, passive: true });
// the dip for a pull from the right edge on a card with no box: once a swipe,
// when the finger has gone 6px leftwards, the drawer's own start, and further
// across than down. a tap at the edge, a pull that goes down or rightwards, a
// card with a box (the drawer comes out), a press on the typing row or with a
// menu out, and the left edge's pull dip nothing. the mouse follows the same
// rule, and the mouse events a touch leaves behind are let be. the same swipe
// on a card whose box is not ready yet dips nothing and holds the box instead
let edgeDip: { x: number; y: number } | null = null, edgeDipUntil = -Infinity;
const edgeDipBegin = (at: Touch | MouseEvent, e: Targeted<PressEvent, MaybeElement>) => {
  edgeDip = at.clientX >= innerWidth - MAGIC_EDGE && !homeOpen && shownId && !phoneMagicReady()
    && !menuOut() && !e.target?.closest?.(".bottombar") ? { x: at.clientX, y: at.clientY } : null;
};
const edgeDipMove: (at: Touch | MouseEvent) => void = at => {
  if (!edgeDip) return;
  const dx = edgeDip.x - at.clientX, dy = Math.abs(at.clientY - edgeDip.y);
  if (dx >= 6 && dx > dy){
    edgeDip = null;
    if (phoneMagicCard()){ PB.held = true; phoneMagicHeld(); }
    else cardNudge();
  }
  else if (dy >= 6 && dy > Math.abs(dx)) edgeDip = null;
};
addEventListener("touchmove", e => { if (e.touches[0]) edgeDipMove(e.touches[0]); }, { passive: true });
for (const type of ["touchend", "touchcancel"]) addEventListener(type, e => { edgeDip = null; edgeDipUntil = e.timeStamp + 700; }, { passive: true });
addEventListener("mousemove", e => { if (e.timeStamp > edgeDipUntil) edgeDipMove(e); }, { passive: true });
addEventListener("mouseup", () => { edgeDip = null; }, { passive: true });
// control+shift+period does for the box what control+shift+comma does for the
// list, and the two keys share this one rule: the face asked for comes out,
// and the key again puts it back. the settings go as it comes, as they always
// did for the list. the drawer out with its other face changes face with the
// card left down (drawerSwapFace); still going back with its other face, it
// comes out again with this one once it has landed. typing or not, the key
// types nothing, and coming out takes the caret out of its box (runMenu). on
// a card with no box the period types nothing either (left alone, the phone
// types a period into the reply box and corrects the word before it), and
// the card dips and comes back up, so the press is seen to have been heard.
// on a card whose box is not ready yet the period holds the box, which comes
// out once it is (phoneMagicHeld, which comes through here with no key), and
// the period again lets it go
let drawerSwap = 0;
function drawerKey(e: KeyboardEvent | null, box: boolean){
  if (e) e.preventDefault();
  phoneMagicSmall();
  if (box && !phoneMagicCard()){ cardNudge(); return; }
  if (!box) PB.held = false;
  else if (!phoneMagicReady() && !(menuOut() === tickets && tickets.classList.contains("boxface"))){
    PB.held = !PB.held;
    return;
  }
  const swap = ++drawerSwap, same = tickets.classList.contains("boxface") === box;
  if (menuOut() === tickets){ if (same) closeDrawer(); else drawerSwapFace(box, swap); return; }
  if (same || !listMoving()){ drawerFace(box); showMenu(tickets); return; }
  // the drawer's movement, as settleTicketDrawer reads it: its hiding, which
  // waits out the whole run and more, is not waited for, since by then the
  // drawer is off the page and faded and its face can change unseen
  const moving = [tickets, tikwin, cardPane].flatMap(el => el.getAnimations())
    .filter(a => a.transitionProperty === "transform" || a.id === "list-run");
  Promise.all(moving.map(a => a.finished.catch(() => {}))).then(() => {
    if (swap !== drawerSwap || menuOut() === tickets || listMoving() || (box && !phoneMagicReady())) return;
    drawerFace(box);
    showMenu(tickets);
  });
}
// the card's dip (#pane.nudge, the sheet's cardnudge), from the top again on
// every press
function cardNudge(){
  cardPane.classList.remove("nudge");
  void cardPane.offsetWidth;
  cardPane.classList.add("nudge");
}
cardPane.addEventListener("animationend", e => { if (e.animationName === "cardnudge") cardPane.classList.remove("nudge"); });
// the drawer out with one face and asked for the other, the card already down:
// the card stays down, the drawer holds still, and the two faces cross in it,
// both on show the while (#tickets.swapface), each moved on its own. the face
// that is out goes as the drawer goes when it shuts, across to its own side
// and fading, on the shutting run's spring, cut once it is all but gone
// (DRAWER_SWAP_LEFT of the way still to go, and faded to as little). at the
// same moment the other sets out from its own side as the drawer does when it
// opens, on the opening run's spring, the mirror of the shutting one, so one
// face or the other is always at least half in and the space over the card is
// never empty (a face only half gone is already all but unseen: set out any
// later, the other left the space bare for 135ms on the Simulator, against
// 537ms when it waited for the first to go). the card and the window glide
// from the old face's drop to the new one's on the refit's own spring
// (fitList), from the same moment. the drawer changes face as the
// crossing starts, so the new face's drop and the new side are what the card
// and the next run read. all of it is played as keyframes on the parts it
// moves, as playList plays a run, and held to the first frame that is drawn.
// a run, a pull or a key that comes meanwhile stops it (stopList), with the
// new face alone in place. with reduced motion, or no keyframes to play, the
// face changes where it stands
const DRAWER_SWAP_LEFT = .02;   // share of the leaving face's travel left when it is cut
const DRAWER_SWAP_STEP = 8;     // ms between the keyframes each part is played through
function drawerSwapFace(box: boolean, swap: number){
  const listFace = [document.getElementById("tikhead")!, document.getElementById("tiklist")!];
  const showFace = () => {
    tickets.classList.toggle("boxface", box);
    tickets.dataset.side = box ? "right" : "left";
    if (box) phoneMagicFit();
    else if (lastState) renderTickets(lastState, "drawer", true);
    fitList(true);
    if (!box) tickets.querySelector(".trow.on")?.scrollIntoView({ block: "nearest" });
  };
  stopList();
  ++ticketDrawerRun;
  tickets.classList.remove("drawer-settled");
  if (!LIST_KEYED || LIST_CALM?.matches){ showFace(); settleTicketDrawer(); return; }
  document.body.classList.add("listkeys");   // the stylesheet's own runs stand aside
  const from = listDrop, px = Math.max(listDrop || 0, innerWidth || 0), px3: (n: number) => string = n => +n.toFixed(3) + "px";
  const frames = (ms: number, at: (t: number) => Keyframe) => {
    const keys: Keyframe[] = [];
    for (let t = 0; ; t = Math.min(ms, t + DRAWER_SWAP_STEP)){
      keys.push({ offset: ms ? t / ms : 1, ...at(t) });
      if (t >= ms) return keys;
    }
  };
  const play = (el: HTMLElement, keys: Keyframe[], ms: number, fill: FillMode) => el.animate(keys, { duration: ms, easing: "linear", fill, id: "list-run" });
  // the leaving face: its parts and its way out, read before the face changes
  const goingParts = box ? listFace : [PB.el], comingParts = box ? [PB.el] : listFace;
  const away = menuTravel(tickets) * menuSign(tickets);
  const shut = listSpring(1, 0, 0, px)!;
  let cut = shut.ms;
  for (let t = 0; t < shut.ms; t++) if (shut.at(t) <= DRAWER_SWAP_LEFT){ cut = t; break; }
  const lifted = listLift;
  showFace();
  tickets.classList.add("swapface");
  // the arriving face, its way in, and the card to its drop. the drawer
  // stands at the arriving face's lift from the first frame, so that face
  // comes in at the height it will rest at; the leaving face is let down by
  // as much as the drawer went up, so it leaves from where it stood
  const to = listDrop, open = listSpring(0, 1, 0, px)!, toward = menuTravel(tickets) * menuSign(tickets);
  const refit = Math.abs(to - from) >= .5 ? listSpring(0, 1, 0, Math.abs(to - from)) : null;
  const ms = Math.max(open.ms, refit ? refit.ms : 0);
  const drop: (t: number) => number = t => refit ? from + (to - from) * refit.at(t) : to;
  const face = (v: number, travel: number, down = 0) => ({ transform: `translate3d(${px3((v - 1) * travel)}, ${px3(down)}, 0px)`, opacity: Math.min(v, LIST_FADE_TOP) });
  const playing = [
    ...goingParts.map(el => play(el, frames(cut, t => face(shut.at(t), away, listLift - lifted)), cut, "both")),
    ...comingParts.map(el => play(el, frames(ms, t => face(open.at(t), toward)), ms, "backwards")),
    play(tickets, frames(ms, t => ({ transform: `translate3d(0px, ${px3(-(drop(t) + listLift))}, 0px)` })), ms, "backwards"),
    play(tikwin, frames(ms, t => ({ transform: `translate3d(0px, ${px3(drop(t))}, 0px)` })), ms, "backwards"),
    play(cardPane, frames(ms, t => ({ transform: `translate(0px, ${px3(drop(t))})` })), ms, "backwards"),
    // the list's arrows fade with the list, going or coming
    ...tikArrows.map(el => box ? play(el, frames(cut, t => ({ "--list-v": shut.at(t) })), cut, "both")
      : play(el, frames(ms, t => ({ "--list-v": open.at(t) })), ms, "backwards")),
  ];
  // the drawer itself stays the whole way out: a run that cuts in leaves from there
  listPlay = playing;
  listRun = null;
  drawerSwapFirstFrame(playing);
  Promise.all(playing.map(a => a.finished)).then(() => {
    if (listPlay !== playing || swap !== drawerSwap) return;
    // the leaving face is put away first, so it is never seen at rest again
    tickets.classList.remove("swapface");
    // cancelled and off the timeline, as every run is put away (letRunGo)
    for (const a of playing){ a.cancel(); a.timeline = null; }
    listPlay = [];
    settleTicketDrawer();
  }, () => {});
}
// keyframes wait for their first frame to be drawn, as playList's do, and
// stand at their start meanwhile
function drawerSwapFirstFrame(playing: Animation[]){
  const now = document.timeline?.currentTime as number | null;
  if (now == null || typeof requestAnimationFrame !== "function") return;
  for (const a of playing) a.startTime = now + 60000;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const at = document.timeline.currentTime;
    if (listPlay === playing && at != null) for (const a of playing) a.startTime = at;
  }));
}
// the page's own script, reached through the names it already has: every
// reading, every card put on show or taken off it, the cards button, which
// always brings the list and lets a held box go, the building of the cards
// near the one on show, which fetches their boxes (phoneMagicAhead) unless it
// waits out a pull, the drawer's drop, its runs, and the two drawer keys, with
// the drawers shut and with one out. out for the box, the drop leaves the card as
// far under the box's bottom edge (phoneMagicFoot) as the list leaves it under
// the list's own foot: the drawer's spare under that, and the list's air
// (--list-air, by which the list reaches past the drawer's foot) given back
{
  const applyReading = apply, selectCard = select, deselectCard = deselect, openList = openDrawer, listSpare = listSlack;
  const buildCards = reachCards, moveMenu = runMenu;
  // the drawer setting out to go back, by any key, tap or menu, puts an
  // expanded box back in it first; setting out with the box's face, it makes
  // a page held for the card's settling at once, since the box is wanted now
  runMenu = function(panel, v, ...more){
    if (panel === tickets && !(v > 0) && !boxFading) phoneMagicSmall();
    const ran = moveMenu(panel, v, ...more);
    if (panel === tickets && v > 0 && tickets.classList.contains("boxface")) phoneMagicSoon(true);
    return ran;
  };
  // a page in the box being typed in is typing, as the page's own fields are.
  // the frame cannot be looked into, so the frame holding the focus stands for
  // the caret in it: the keyboard is measured, a page the phone moves for the
  // caret is put back, and what the keyboard's close leaves is cleaned up
  // (readWorld, reconcile, keyboardClosed). and every reading of the keyboard
  // places the expanded box again, on the frame the shell takes it
  // (phoneMagicPlaceBig)
  const pageField = editing, shell = applyShell;
  editing = () => pageField() || !!document.activeElement?.matches?.("#mbface .mbframe");
  applyShell = function(...args){
    shell(...args);
    if (PB.view.big) phoneMagicFit();
  };
  apply = function(state){ applyReading(state); phoneMagicSync(); };
  select = function(id, opts){ selectCard(id, opts); phoneMagicSync(); };
  deselect = function(){ deselectCard(); phoneMagicSync(); };
  openDrawer = function(){ PB.held = false; drawerFace(false); openList(); };
  reachCards = function(){
    const later = !lastState || pullGoing() || turnsGoing();   // nor while a new answer's page turns
    buildCards();
    if (!later) phoneMagicAhead();
  };
  // how much further than its air a full list's window reaches down, so its foot
  // stands GAP_BELOW.list of the gap above over the card (place, under): a bottom
  // margin on the list itself, the sheet's own (--list-air) and this further
  let listReach = 0;
  const reachList: (px: number) => void = px => {
    const el = document.getElementById("tiklist")!;
    listReach = px > 0 ? px : 0;
    el.style.marginBottom = listReach ? `calc(var(--list-air) * -1 - ${listReach.toFixed(2)}px)` : "";
  };
  const listAir = () => (-parseFloat(getComputedStyle(document.getElementById("tiklist")!).marginBottom) || 0) - listReach;
  for (const keys of [phoneShortcutActions, menuShortcutActions]){
    keys.cardsDrawer = e => drawerKey(e, false);
    keys.boxDrawer = e => drawerKey(e, true);
  }
  // the drawer's gaps, for the card list and the box alike: above, from the
  // foot of the notch (or the island) to the first thing the drawer draws (the
  // list has no edge of its own to see, so its first mark; the box has one, so
  // its top edge: DRAWN_TOP); below, from the foot of what it shows (the box's
  // bottom edge) to the card's top. the card list is placed first: the card
  // is where its drop puts it, so the list goes up by half the difference of its
  // two gaps and they are equal, both A (--tik-lift, taken from the transform
  // with the drop; the drawer keeps its size). the box then takes the list's
  // place, not its own: its top edge stands at the height the list's first mark does,
  // whatever the list is showing (read with the list put back in place for an
  // instant, as the swap does, with nothing drawn between), and the card's drop
  // leaves A under the box's bottom edge, so the two faces have one top and one gap
  // above. the card goes down no further than the room, as before, so
  // the box is never taller than reaches A over the card's top at its lowest
  // (phoneMagicCap): a longer one scrolls inside it. the gap below is then made
  // GAP_BELOW of A (the list's share and the box's own), for each face at every length, with the top and A left
  // as they are: what the face shows reaches further down. a box or a list
  // that shows all it holds cannot, so the card comes up to it; a long box is
  // let be taller, and a full list's window reaches further (listReach), with
  // the card where it was, at its lowest. a web page cannot see the notch, only the safe area, which ends at the status bar's
  // foot: the notch's foot stands NOTCH_GAP above that on the iPhone 13 mini
  // (notch 37.5, inset 50) and the iPhone 17 (island 50.7, inset 62), read off
  // their screens with the device mask drawn. in a browser tab, where the page
  // starts under the status bar and the inset is nothing, the page's own top
  // stands for it. the foot of the list is the last thing it shows: its last
  // ticket, or for a section that fills the list the end of the window its
  // tickets scroll in, where they fade out. that end stands over the card too,
  // so a full list is lifted to equal gaps as a short one is
  const NOTCH_GAP = 12;
  // the gap below as a share of the gap above, for each face: the box 12% less,
  // the list a fifth less than that (0.88 x 0.8)
  const GAP_BELOW = { list: 0.704, box: 0.88 };
  // how far under the drawer's top its first mark starts, in the page's px as it
  // is laid out (the same on every phone): the top of "Doing" and the section
  // arrows for the list (read off the screens of both phones, 14.86 and 14.88),
  // and for the box its own top edge, drawn from the box's top, so nothing
  // under it: the box's edge line is the first mark it draws
  const DRAWN_TOP = { list: 14.9, box: 0 };
  // the drawer's real top is the top edge of the pill behind a section name
  // while it is pressed (#tikhead .tvb:active), which is higher than the first
  // mark of the names: the pill is the first thing in #tikhead, so it stands
  // that header's top padding under the drawer's top, in the page's own units
  // (--u). the box's top edge stands level with it, so it is raised over the
  // list's first mark by what lies between the two
  const pillTop = () => parseFloat(getComputedStyle(document.getElementById("tikhead")!).paddingTop) || DRAWN_TOP.list;
  const boxRaise = () => Math.max(0, DRAWN_TOP.list - pillTop());
  let notchProbe: HTMLDivElement | null = null;
  const notchFoot = () => {
    if (!notchProbe){
      notchProbe = document.createElement("div");
      notchProbe.style.cssText = `position:fixed; top:0; left:0; visibility:hidden; pointer-events:none; padding-top:max(0px, calc(env(safe-area-inset-top, 0px) - ${NOTCH_GAP}px))`;
      document.body.append(notchProbe);
    }
    return notchProbe.getBoundingClientRect().height;
  };
  // the list's foot (its last ticket, or the foot of the window the tickets
  // scroll in if that is higher, from the drawer's top) and what it leaves
  // spare under it, 0 for a section that fills the list; and for how far it
  // may reach, the window's foot and the last ticket's with the section
  // scrolled to its top. the last ticket's foot is the section's laid-out
  // height less its padding, never the rows or the list as drawn, so neither the scroll
  // that brings the card on show into view as the drawer opens nor a row
  // lifted or picked (.trow.on, .drawer-pick) moves it between the drawer's
  // coming out and its landing. all of it is read with the list's window at its own
  // length, without listReach, so the reach never moves the top. with the box
  // out the list is not laid out, so it is put back in place for the reading,
  // the box out of the way, and put away again: styles only, with no frame
  // drawn between and nothing the page watches (its class, its sections'
  // sizes) changed. the box is taken out of the flow (expanded, it already
  // is), never off the page: one taken off is built and drawn again from
  // nothing, its picture and shadow with it, and the page's own frame in it
  // the list's foot, read as the box face goes on, with the list still laid out, and what it
  // stood on: the window, the section shown and its row count, and the pinned strip's cards.
  // the box face lays no list out (display:none), so its fits read the foot with the whole list
  // put back and laid out from nothing: at a pull from the right edge that was 14 to 16 ms as the
  // face went on and 9 to 12 ms for the open's first fit, in the pull's first frames, with 534
  // cards on the iPhone Simulator. those two take it from here (footKeptUse) while what it stood
  // on is unchanged; it lasts that one touch or key, and every other fit reads afresh, the fit
  // made once the drawer is out with it
  let footKept: { key: string; at: ReturnType<typeof listFootRead> } | null = null;
  const footStands = () => {
    const pane = drawerPane(), strip = document.getElementById("tikpins");
    return [tickets.clientWidth, document.body.clientHeight, pane?.dataset?.view, pane ? pane.children.length : -1, strip?.dataset.ids || ""].join("|");
  };
  keepListFoot = () => { footKept = tickets.classList.contains("boxface") ? null : { key: footStands(), at: listFootRead() }; };
  for (const type of ["touchend", "touchcancel"]) addEventListener(type, () => { footKept = null; }, { capture: true, passive: true });
  const listFoot = () => {
    if (footKeptUse && footKept && tickets.classList.contains("boxface") && footKept.key === footStands()) return footKept.at;
    return listFootRead();
  };
  const listFootRead = () => {
    const out = tickets.classList.contains("boxface"), tiklist = document.getElementById("tiklist")!;
    const put = out ? [document.getElementById("tikhead")!, tiklist] : [];
    const had = put.map(el => el.style.display), reach = tiklist.style.marginBottom;
    const aside = out && !(PB.view.big || PB.move), flow = PB.el.style.position;
    if (out){ put[0].style.display = put[1].style.display = "flex"; }
    if (aside) PB.el.style.position = "absolute";
    if (reach) tiklist.style.marginBottom = "";
    const spare = listSpare(), pane = drawerPane(), shown = pane ? [...pane.children as HTMLCollectionOf<HTMLElement>].filter(el => el.offsetParent) : [];
    // from the drawer's top as drawn, less the list's own shift while the faces
    // cross (drawerSwapFace lets the list going down by the lift's change), so
    // no run moves what is read. the tickets' foot is the section's own: its
    // foot less its padding while it fits, and its whole height while it
    // scrolls, read off the section and never off a row, which may be drawn
    // lifted or picked
    const transform = getComputedStyle(tiklist).transform;
    const base = tickets.getBoundingClientRect().top + (transform && transform !== "none" ? new DOMMatrixReadOnly(transform).m42 : 0);
    const end = tiklist.getBoundingClientRect().bottom - base;
    let full = 0;
    if (shown.length){
      const box = pane!.getBoundingClientRect(), padB = parseFloat(getComputedStyle(pane!).paddingBottom) || 0;
      full = (pane!.scrollHeight > pane!.clientHeight + 1 ? box.top + pane!.scrollHeight : box.bottom) - padB - base;
    }
    const foot = shown.length ? Math.min(full, end) : 0;
    if (reach) tiklist.style.marginBottom = reach;
    put.forEach((el, i) => { el.style.display = had[i]; });
    if (aside) PB.el.style.position = flow;
    return { foot, spare, end, full };
  };
  // where the drawer stands with the face it has: its lift; the spare room
  // under what it shows that puts the card's top GAP_BELOW (the face's) of A under it
  // (listSlack); for a full list how much further its window reaches
  // (listReach); and with either face the most the box may be tall: from its
  // top edge to that gap over the card's top with the card as low as it goes
  const place = () => {
    const box = tickets.classList.contains("boxface");
    const at = page.getBoundingClientRect().top, px = (el: Element, name: StyleWords) => parseFloat(getComputedStyle(el)[name]) || 0;
    const top = at + px(tikwin, "top") + px(tickets, "top"), pageTop = at + px(page, "paddingTop");
    const list = listFoot(), notch = notchFoot();
    let lift = 0;
    if (list.foot > 0){
      const card = pageTop + listRoom - list.spare;
      lift = Math.max(0, (top + DRAWN_TOP.list - notch - (card - top - list.foot)) / 2);
    }
    const gap = top + DRAWN_TOP.list - lift - notch, below = GAP_BELOW.box * gap, low = pageTop + listRoom;
    const boxLift = lift - (DRAWN_TOP.list - DRAWN_TOP.box) + boxRaise();
    const most = Math.max(0, low - below - (top - boxLift));
    if (!box){
      const under = GAP_BELOW.list * gap;
      if (!(list.foot > 0)) return { lift, slack: list.spare, most, reach: 0 };
      // the list as it stands, lifted: a full one's window reaches down to the
      // gap over the card at its lowest, or to its last ticket if that comes
      // first; the card stands the gap under whatever it then shows
      const drawn = top - lift, fills = list.full > list.end;
      const reach = fills ? Math.max(0, low - under - (drawn + list.end)) : 0;
      const seen = fills ? Math.min(list.full, list.end + reach) : list.foot;
      return { lift, slack: Math.min(listRoom, Math.max(0, low - (drawn + seen) - under)), most, reach };
    }
    const foot = phoneMagicFoot();
    if (!(foot > 0)) return { lift: boxLift, slack: null, most };
    // the card's top at foot + the gap below: its drop, and the room it leaves of the most it may have
    return { lift: boxLift, slack: Math.max(0, listRoom - (top - boxLift + foot + below - pageTop)), most };
  };
  const fitBase = fitList;
  // one fit reads where the drawer stands once: its lift, its slack, the
  // list's reach and the box's cap all come from that one reading (held),
  // since what a fit writes between them, the lift and the drop, are
  // transforms and move nothing it reads. a reading lays the list out, so
  // none is made while the drawer is shut or on the move, when nothing is
  // fitted (fitList): it is read as it comes on show and once it is at rest
  let held: ReturnType<typeof place> | null = null, fitting = false;
  const reading = () => fitting ? held || (held = place()) : place();
  const fitRead: (now?: boolean) => ReturnType<typeof place> = now => {
    fitting = true; held = null;
    try { fitBase(now); return reading(); }
    finally { fitting = false; held = null; }
  };
  phoneMagicCap = () => place().most;
  listSlack = () => {
    const box = tickets.classList.contains("boxface"), at = reading().slack;
    return at !== null ? at : box ? Math.max(0, tickets.clientHeight - phoneMagicFoot() + listAir()) : listSpare();
  };
  // the box is fitted again when the list under it moves its top (a new reading
  // with the box out), so its height keeps to the gaps; fitted, it is the same.
  // as it comes on show the drawer is then fitted again at once, so the card
  // goes down as far as the box it opens onto needs
  // the lift is the page's to write (liftList), with the drop and before any
  // run is planned, so the runs carry it; this says how far it is
  listLiftAt = () => reading().lift;
  // what the box face's fit stands on, read cheaply (no layout): the window, the section
  // shown and how many rows it holds, the pinned strip's cards, and the box's own size. the
  // fit is read at rest (warmList) with the drawer shut; a pull that finds all of it as it
  // was at the last fit comes out on that fit, and the drawer's own fit as it settles is made
  // all the same. a read that has to lay the whole hidden list out is 10 to 13ms with 530
  // cards, and the pull's first frame, which the finger is waiting on, was the one that made it
  let fitKey: string | null = null;
  const fitStands = () => {
    const pane = drawerPane(), strip = document.getElementById("tikpins");
    return [tickets.clientWidth, document.body.clientHeight, pane?.dataset?.view, pane ? pane.children.length : -1, strip?.dataset.ids || "",
      PB.el.style.width, PB.el.style.height, PB.view.big, appliedTop].join("|");
  };
  fitList = function(now, idle){
    if (!now && (!tickets.classList.contains("drawer-settled") || listPlay.some(a => a.playState === "running"))) return;
    const out = tickets.classList.contains("boxface");
    const first = out && now && !idle && !tickets.classList.contains("live");
    if (first && fitKey !== null && fitKey === fitStands() && listDrop) return;
    footKeptUse = first;
    let at: ReturnType<typeof place>;
    try { at = fitRead(now); } finally { footKeptUse = false; if (first) footKept = null; }
    if (at.reach !== undefined && Math.abs(at.reach - listReach) > .01) reachList(at.reach);
    if (tickets.classList.contains("boxface") && !(Math.abs(at.most - PB.cap!) <= .5)){
      phoneMagicFit();
      if (now) fitRead(true);
    }
    fitKey = out ? fitStands() : null;
  };
}
