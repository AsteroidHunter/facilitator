const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { readFileSync }: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");

// the phone's magic box moves smoothly (v0/phone-box-smooth): a page in the box is held at the size
// it lands at for the whole of a move, and the move's clock starts after its first frames; the
// drawer's pull does not lay the hidden card list out when the fit was read at rest and nothing
// it stands on changed. these pin the code that does it, in the source and in the page built from it
const drawer = readFileSync(path.join(__dirname, "..", "ts", "pages", "phone", "8-magic-box-drawer.ts"), "utf8");
const phone = readFileSync(path.join(__dirname, "..", "ts", "pages", "phone", "6-phone.ts"), "utf8");
const built = readFileSync(path.join(__dirname, "..", "m.html"), "utf8");

function body(text: string, from: string, to: string): string {
  const at = text.indexOf(from);
  assert.ok(at >= 0, from);
  const end = text.indexOf(to, at + from.length);
  assert.ok(end > at, to);
  return text.slice(at, end);
}

test("a page in the box is held at its landed size for the whole move, and let go as the move is", () => {
  const hold = body(drawer, "function phoneMagicHoldPage(landed: boolean){", "function phoneMagicLetPageGo(){");
  // the frame of the page alone (a picture and words have none), read as the box stands landed:
  // an expand puts the box on the whole screen (.full) for the reading and back, a shrink reads
  // it where it stands in the drawer
  assert.match(hold, /querySelector<HTMLElement>\(":scope > \.mbframe"\)/);
  assert.match(hold, /if \(landed && !full\)\{ PB\.el\.classList\.add\("full"\); phoneMagicPlaceBig\(\); \}\s*const r = frame\.getBoundingClientRect\(\);\s*if \(landed && !full\)\{ PB\.el\.classList\.remove\("full"\); phoneMagicPlaceBig\(\); \}/);
  assert.match(hold, /Object\.assign\(frame\.style, \{ width: r\.width \+ "px", height: r\.height \+ "px" \}\)/);
  assert.match(hold, /body\.style\.overflow = "hidden"/);
  const off = body(drawer, "function phoneMagicMoveOff(moves: Animation[]){", "\n}");
  assert.match(off, /phoneMagicLetPageGo\(\)/);
  const move = body(drawer, "function phoneMagicMove(from: PhoneMagicFrame | null){", "\n// a page's frame held");
  // out: read with the box on the whole screen, before the move is made; back: read in the drawer
  // before the box is lifted out of it (.moving)
  assert.match(move, /if \(PB\.view\.big\)\{\s*pageHeld = phoneMagicHoldPage\(true\);\s*to = phoneMagicTravel\(\);/);
  assert.match(move, /pageHeld = phoneMagicHoldPage\(false\);\s*const r = PB\.el\.getBoundingClientRect\(\), c = getComputedStyle\(PB\.el\);\s*PB\.el\.classList\.add\("moving"\);/);
  // a page's move waits for its first frames as a glide out does, and the stall record is told
  assert.match(move, /if \(\(glides && PB\.view\.big\) \|\| pageHeld\) phoneMagicFirstFrame\(move, \[move, \.\.\.parts, \.\.\.PB\.shade \? PB\.shade\.getAnimations\(\) : \[\]\]\);/);
  assert.match(move, /watchMove\(move, PB\.view\.big \? "open" : "close", glides \? "glides" : "words", pageHeld\)/);
  // pictures keep their glide: the glide branch holds nothing
  const glide = body(move, "  if (glides){", "  } else {");
  assert.doesNotMatch(glide, /phoneMagicHoldPage/);
});

test("the shade's fade out is made before the box's move, so a move that waits holds it too", () => {
  const small = body(drawer, "function phoneMagicSmall(glide?: boolean, faded?: boolean){", "\n// while it is expanded every press");
  assert.ok(small.indexOf("shade.animate([{ opacity: 1 }, { opacity: 0 }]") < small.indexOf("if (glide) phoneMagicMove(was);"));
  assert.match(small, /fade\.onfinish = \(\) => \{ if \(PB\.shade === shade\) away\(\); \};/);
  assert.match(small, /PB\.shadeDown = setTimeout\(away, time\.duration \+ PB_SHADE_SLACK_MS\);/);
});

test("the pull does not lay the hidden list out when the box face's fit was read at rest", () => {
  const fit = body(drawer, "  fitList = function(now, idle){", "\n  };\n}");
  // skipped only for the pull's first frame (the drawer not live yet, now, not at rest) when what
  // the fit stands on is what it was at the last fit; the fit is kept when the drawer settles
  assert.match(fit, /const first = out && now && !idle && !tickets\.classList\.contains\("live"\);\s*if \(first && fitKey !== null && fitKey === fitStands\(\) && listDrop\) return;/);
  // and when it is not skipped, the pull's first fit takes the list's foot read as the face went on, while
  // the list was still laid out (v0/first-pull), instead of laying the hidden list out from nothing
  assert.match(fit, /footKeptUse = first;/);
  const face = body(drawer, "function drawerFace(box: boolean){", "function phoneMagicSync(){");
  assert.match(face, /if \(box\) keepListFoot\(\);\s*tickets\.classList\.toggle\("boxface", box\);/);
  assert.match(fit, /fitKey = out \? fitStands\(\) : null;/);
  const stands = body(drawer, "  const fitStands = () => {", "  fitList = function");
  for (const part of ["tickets.clientWidth", "document.body.clientHeight", "pane.children.length", "strip?.dataset.ids", "PB.el.style.width", "PB.el.style.height"])
    assert.ok(stands.includes(part), part);
  // a read of the key lays nothing out: no rectangle and no scroll size
  assert.doesNotMatch(stands, /getBoundingClientRect|scrollHeight|offsetHeight/);
  // read at rest: the warm draw reads the box face's fit too, after the list or the window changed
  const warm = body(phone, "function warmList(){", "// back at the front");
  assert.match(warm, /fitList\(true, box && tickets\.classList\.contains\("boxface"\)\)/);
  assert.match(warm, /if \(!box\) centreShownTicket\(\);/);
  assert.doesNotMatch(warm, /tickets\.classList\.contains\("boxface"\)\) return;/, "a box face is no longer left unwarmed");
  assert.match(warm, /function warmBoxFit\(\)\{\s*if \(!tickets\.classList\.contains\("boxface"\) \|\| ticketsShown\(\)\) return;\s*listWarm\.due = true;\s*queueListWarm\(\);/);
  assert.match(phone, /addEventListener\("resize", \(\) => \{ fitList\(\); warmBoxFit\(\); \}\);/);
  assert.match(phone, /warmBoxFit\(\);   \/\/ the drawer's fit with the box face, read at rest when the list changed/);
});

test("the built page carries all of it", () => {
  for (const part of ["function phoneMagicHoldPage(landed)", "function phoneMagicLetPageGo()", "|| pageHeld) phoneMagicFirstFrame(", "function warmBoxFit()",
    "fitList = function(now, idle){", "PB_SHADE_SLACK_MS = 400"])
    assert.ok(built.includes(part), part);
});

test("the warm fit never runs under a finger or while the keyboard is up", () => {
  const still = body(phone, "function listWarmStill(){", "function queueListWarm(");
  assert.match(still, /!document\.body\.classList\.contains\("obstructed"\)/);
  const warm = body(phone, "function warmList(){", "// the box face's fit read at rest again");
  // the fit two frames on checks again, and puts the warm back as due if the page is not still
  assert.match(warm, /if \(ticketsShown\(\) \|\| !lastState\) return;\s*if \(!listWarmStill\(\)\)\{ listWarm\.due = true; queueListWarm\(\); return; \}[^\n]*\n\s*fitList\(true/);
});

test("the drawer's fit key includes the keyboard's page shift", () => {
  const stands = body(drawer, "  const fitStands = () => {", "  fitList = function");
  assert.match(stands, /PB\.view\.big, appliedTop\]\.join/);
});

test("a move stopped in its first frames starts what was held ahead", () => {
  const first = body(drawer, "function phoneMagicFirstFrame(", "// a move and its parts' moves let go");
  assert.match(first, /if \(PB\.move !== move\)\{[^}]*for \(const a of playing\) if \(a\.playState !== "idle" && \(a\.startTime as number\) > t\) a\.startTime = t;[^}]*return;\s*\}/s);
});

test("a touch move blocks the warm fit for 100 ms, whatever the finger count says", () => {
  // the listeners and the still check, run as written (types stripped) with a fake window and clock
  const code = body(phone, "let listWarmFingers = 0", "function queueListWarm(").replace(/ as TouchEvent/g, "").replace(/ as HTMLElement/g, "");
  assert.match(code, /window\.addEventListener\(type/);
  assert.match(code, /"touchstart", "touchmove", "touchend", "touchcancel"/);
  const listeners: Record<string, Array<(e: unknown) => void>> = {};
  let now = 1000;
  const body_ = { classList: { contains: () => false } };
  const make = new Function("window", "document", "performance", "lastState", "menuAvailable", "tickets", "curtain", "pullGoing", "listMoving", "cardsMoving",
    code + "; return { still: listWarmStill, setFingers(n){ listWarmFingers = n; } };") as (...a: unknown[]) => { still(): boolean; setFingers(n: number): void };
  const win = { macPhoneInactive: false, addEventListener(type: string, fn: (e: unknown) => void){ (listeners[type] ||= []).push(fn); } };
  const page = make(win, { hidden: false, body: body_ }, { now: () => now }, {}, () => true, {}, { isConnected: false }, () => false, () => false, () => false);
  const fire = (type: string, touches: number) => { for (const fn of listeners[type] || []) fn({ touches: { length: touches } }); };
  assert.equal(page.still(), true, "no touch yet: still");
  fire("touchstart", 1);
  now += 50;
  assert.equal(page.still(), false, "a finger is down");
  // the count read 0 under a moving finger once in 32 flicks: a touch move alone must block
  page.setFingers(0);
  fire("touchmove", 1);
  now += 50;
  assert.equal(page.still(), false, "a move 50 ms ago blocks, count or no count");
  now += 60;
  assert.equal(page.still(), true, "110 ms after the last move: still");
  fire("touchmove", 1);
  fire("touchend", 0);
  now += 50;
  assert.equal(page.still(), false, "a lift 50 ms ago still blocks");
  now += 60;
  assert.equal(page.still(), true, "110 ms after the lift: still");
  assert.equal(Object.keys(listeners).sort().join(), "touchcancel,touchend,touchmove,touchstart");
});
