
// THE PAGE DOES NOT START WITHOUT ITS CODE, AND DOES NOT SIT ON THE GLOBE
// WITHOUT IT. The three shared files named below are what the rest of this
// script is written in (the others are only used when a feature is opened, or
// are guarded where they are used). The browser waits for each of them however
// long it takes and nothing keeps an older copy, so one missing here failed: the line
// dropped part of the way through it, or the bridge answered with an error.
// Starting without it only breaks, with the globe still turning over a page
// nothing can take it down from, so the white screen (the board is not answering,
// as its words say) takes the page instead and counts to its next try. A try asks for the files that failed
// (or, when none did, for the page), and when the Mac answers it reloads, which
// asks for every file again. An error thrown anywhere before the first board is
// drawn puts up the same screen, saying the page did not start, since the board
// that sent it answered; once a board has been drawn the page works and the screen
// goes. A picture or script that failed to load carries no message,
// and the browser's own ResizeObserver complaint is routine (card-report.js
// lists it): neither is the page breaking. Rejected promises are not counted
// either, since a call to the Mac that fails on a bad line is not an error in
// the page.
const lostFiles = [
  ["/card-markdown.js", typeof CardMarkdown],
  ["/card-logic.js", typeof settingsPage],
  ["/compose-format.js", typeof ComposeFormat],
].filter(([, kind]) => kind === "undefined").map(([file]) => file);
// the phone's small notices stand over its row of glass buttons (showNotice, card-logic.js); a page
// whose card-logic.js did not load has no notices and goes on to the white screen below
if (typeof noticeHost !== "undefined") noticeHost.phone = true;
let pageRetry: DownRetry | null = null;
// what the page knows beyond the board not answering, for the white screen's words:
// "page" (its own script threw before the first board), "signin" or "refused" (the
// board answered and turned it away). null is the board not answering. the phone having
// no connection comes before them all (downFace), since nothing else can be told then
let downWhy: string | null = null;
// whether the page has no connection and needs one to reach the board: the Mac's own address
// (the Mac board's window, and the phone page in its narrow view) is reached with no network
function downOffline(){
  return navigator.onLine === false && !/^(localhost|127\.[\d.]+|\[::1\])$/.test(location.hostname);
}
function downFace(){
  downWords(document.getElementById("serverdown")!, downOffline() ? "phone" : downWhy || "board");
}
// the page's word to the hold behind a cover (coverHold, card-logic.js), once: the reply box that has
// the caret, and how to end a listening. both are made further down the script, which a page that
// stopped early never reaches, so the hold asks for them inside a try of its own
if (typeof coverHold !== "undefined") coverHold.page({
  box: () => {
    for (const el of Object.values(els)) if (ComposeFormat.focused(el.ta)) return el.ta;
    return null;
  },
  quiet: () => { phoneDictation?.stop("cover"); },
});
// the white screen up or away, and the page held behind it for as long as it stands. it has no fade,
// so the hold is on from its first frame and off as it goes (coverHold; a page whose shared code did
// not load has none, and the screen then takes the page as it did). every place that puts the
// screen up or takes it away does it here
function downScreen(on: boolean){
  const hold = typeof coverHold !== "undefined" ? coverHold : null;
  if (!on) hold?.off("down");
  if (on) document.body.classList.add("down");
  else document.body.classList.remove("down");
  if (on) hold?.on("down", document.getElementById("serverdown"));
}
// the screen takes the touches and the wheel that land on it whole, while the page is held behind it
if (typeof coverTakes === "function") coverTakes(document.getElementById("serverdown")!);
// drewBoard is declared further down; until the script has got there it cannot
// be read, and no board has been drawn
function boardDrawn(){
  try { return drewBoard; } catch (_) { return false; }
}
// the worker's message listener is added further down too: until the script has got there it
// is not listening
function tapListened(){
  try { return tapListening; } catch (_) { return false; }
}
function pageBroken(){
  if (boardDrawn()) return;
  if (!pageRetry){
    // a tap's card handed to a page that did not start (a shared file that never loaded stops the
    // script before the listener that takes it) is answered no, so the worker lets the tap's address
    // load, as it does for a page that cannot take it: a page that said nothing would hold the tap
    // for good, and the card would never be shown
    navigator.serviceWorker?.addEventListener("message", e => {
      if (e.data?.box && !boardDrawn() && !tapListened()) e.ports?.[0]?.postMessage(false);
    });
    pageRetry = downRetry(document.querySelector("#serverdown .retry")!, async () => {
      if (document.hidden) return false;
      try {
        for (const url of lostFiles){
          const answer = await fetch(url, { cache: "no-store" });
          if (!answer.ok) return false;
          await answer.arrayBuffer();   // all of it: a line that drops again is not an answer
        }
      } catch (_) { return false; }
      // the page itself is asked for by the reload, which hears the board first and holds the
      // page whole before it reloads; a board drawn in the meantime is not reloaded away
      return pageReload(() => !boardDrawn(), true);
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pageRetry!.now(); });
    addEventListener("online", () => pageRetry!.now());
  }
  if (!lostFiles.length) downWhy = "page";
  downFace();
  downScreen(true);
  pageRetry.start();
}
// the first board has been drawn after all: whatever threw did not stop the page
function pageMended(){
  if (!pageRetry) return;
  pageRetry.stop();
  downWhy = null;
  downScreen(false);
}
addEventListener("error", event => {
  if (event.message && !/^ResizeObserver loop/.test(event.message)) pageBroken();
});
// the screen's words follow the connection while it is up
addEventListener("online", downFace);
addEventListener("offline", downFace);
if (lostFiles.length){
  pageBroken();
  throw new Error("the page's shared files did not load: " + lostFiles.join(", "));
}
// Only the Mac's own same-origin frame can enable the host adapter. A direct
// /m visit, including every iPhone visit, keeps the ordinary phone lifecycle.
const macHost = (() => {
  if (parent === window || new URLSearchParams(location.search).get("mac") !== "1") return null;
  try {
    if (parent.location.origin !== location.origin || !parent.macPhoneHost?.accepts(window)) return null;
    return parent.macPhoneHost;
  } catch (_) { return null; }
})();
if (macHost) window.macPhoneInactive = true;
// the phone's audio is set to "ambient" as the page starts: WebKit keeps the last type set in
// the app's web process past a reload, and an earlier copy of this page set "playback" or
// "play-and-record", under which a press's audio stops other apps' music. "auto" would only hand
// the choice back to WebKit; "ambient" sets the mixable category at once
try { if (navigator.audioSession) navigator.audioSession.type = "ambient"; } catch (_) {}
// the phone's audio session, whose type is this page's to set. "ambient" is where it rests: the
// page's own sounds follow the silent switch and play beside other apps' music, and a press that
// starts the page's audio takes nothing from that music. "playback" while any audio or video plays,
// on a card, in the box's words or in an agent's page in the box (the box says so through
// phoneBoxSounds): it is heard with the silent switch on, as any video is, and other apps' music
// pauses for it, as it does when a video starts. "play-and-record" for a dictation hold, which has
// the session to itself (hold) until it ends, and then the type is the one the page wants. Safari's
// alone (navigator.audioSession): where it is missing nothing is set, and nothing is watched.
// going: the clips heard now, kept by the media events of the page's own document, which reach it in
// capture, and looked at again each second while any plays, since a clip taken out of the page
// while it plays sends its pause to no one there
const phoneAudio = (() => {
  const going = new Set<HTMLMediaElement>();
  let boxPlays = false, hold = false, sweep = 0;
  const heard = (clip: HTMLMediaElement) => clip.isConnected && !clip.paused && !clip.ended && !clip.error && !clip.muted && clip.volume > 0;
  const put = (type: string) => {
    try {
      const session = navigator.audioSession;
      if (session && session.type !== type) session.type = type;
    } catch (_) {}
  };
  const settle = () => {
    if (!navigator.audioSession) return;
    for (const clip of [...going]) if (!heard(clip)) going.delete(clip);
    if (going.size && !sweep) sweep = setInterval(settle, 1000);
    else if (!going.size && sweep) { clearInterval(sweep); sweep = 0; }
    if (!hold) put(going.size || boxPlays ? "playback" : "ambient");
  };
  for (const type of ["play", "playing", "pause", "ended", "emptied", "error", "volumechange"]) {
    document.addEventListener(type, e => {
      const clip = e.target;
      if (!(clip instanceof HTMLMediaElement) || !navigator.audioSession) return;
      if (heard(clip)) going.add(clip);
      else going.delete(clip);
      settle();
    }, true);
  }
  return {
    settle,
    // the box's page has audio or video playing, or no more (magicView's hooks.sounding)
    box: (on: boolean) => { boxPlays = on; settle(); },
    // a hold's microphone opens, and closes
    record: () => { hold = true; put("play-and-record"); },
    recorded: () => { hold = false; settle(); },
  };
})();
function phoneBoxSounds(on: boolean){ phoneAudio.box(on); }
// the turn off mark asks before it signs out. Cancel and Escape put the
// question away and change nothing; Log Out lets it fade, then signs out. while
// it is up, a finger on it pulls nothing under it and a key pressed in it goes
// no further
const signoutAsk = document.getElementById("signoutask")!;
let signoutAskTimer = 0;
// the same question box asks the settings page's questions (askPhone): its words and its yes button's word
// are put back as the log out question's when it is put away, Cancel and Escape answer false and the yes
// button true. no button holds the focus to begin with, so an Enter does nothing until one is chosen
let signoutAnswer: ((ok: boolean) => void) | null = null;
const signoutWords = { copy: "", yes: "" };
function askPhone(question: string, yes: string){
  return new Promise<boolean>(resolve => {
    if (signoutAnswer || !signoutAsk.hidden){ resolve(false); return; }
    const copy = document.getElementById("signoutaskcopy")!, yesButton = document.getElementById("signoutyes")!;
    signoutWords.copy = copy.textContent!; signoutWords.yes = yesButton.textContent!;
    copy.textContent = question; yesButton.textContent = yes;
    signoutAnswer = resolve;
    askSignOut(false);
  });
}
function askSignOut(buttons = true){
  clearTimeout(signoutAskTimer);
  signoutAsk.classList.remove("leaving");
  signoutAsk.hidden = false;
  signoutAsk.classList.add("entering");
  void signoutAsk.offsetWidth;   // drawn once at the start, so the settle runs from it
  signoutAsk.classList.remove("entering");
  if (buttons) document.getElementById("signoutno")!.focus({ preventScroll: true });
  else signoutAsk.querySelector<HTMLElement>(".ask-card")!.focus({ preventScroll: true });
}
function putSignOutAskAway(then?: () => void, yes = false){
  clearTimeout(signoutAskTimer);
  signoutAsk.classList.add("leaving");
  signoutAskTimer = setTimeout(() => {
    signoutAsk.hidden = true;
    signoutAsk.classList.remove("leaving");
    const answer = signoutAnswer;
    if (answer){
      signoutAnswer = null;
      document.getElementById("signoutaskcopy")!.textContent = signoutWords.copy;
      document.getElementById("signoutyes")!.textContent = signoutWords.yes;
      answer(yes);
    } else if (then) then();
    else document.getElementById("signout")!.focus({ preventScroll: true });
  }, 200);
}
document.getElementById("signout")!.addEventListener("click", () => askSignOut());
document.getElementById("signoutno")!.addEventListener("click", () => putSignOutAskAway());
document.getElementById("signoutyes")!.addEventListener("click", () => putSignOutAskAway(signOut, true));
for (const type of ["touchstart", "mousedown"])
  signoutAsk.addEventListener(type, e => e.stopPropagation(), { passive: true });
signoutAsk.addEventListener("keydown", e => {
  e.stopPropagation();
  if (e.key === "Escape"){ e.preventDefault(); putSignOutAskAway(); }
  // a question with no button chosen yet: Enter is nobody's answer
  else if (e.key === "Enter" && signoutAnswer && !(e.target as Element).closest("button")) e.preventDefault();
});
// the size of the words (Settings, Appearance, Text size): this phone's own, kept
// in its storage, and worn from the page's first lines. When the Mac's narrow view
// hosts this page, the storage is the Mac's and the Mac's choice shows. A phone that
// has never picked starts at 110 percent, or 120 on a larger one; a wider screen keeps 100
textSizeStart(document.getElementById<HTMLElement>("settextsize"), window, textSizePhoneStart());
async function signOut(){
  const button = document.getElementById<HTMLButtonElement>("signout")!;
  const note = document.getElementById("signoutnote")!;
  button.disabled = true;
  note.textContent = "";
  try {
    await stopNotifications(true);
    const response = await fetch("/auth/logout", { method: "POST", cache: "no-store" });
    if (!response.ok) throw new Error("sign out failed");
    try {
      const registration = await navigator.serviceWorker?.getRegistration("/m");
      const notifications = await registration?.getNotifications();
      for (const notification of notifications || [])
        if (notification.tag?.startsWith("facilitator-")) notification.close();
    } catch (_) {}
    try { for (const key of ["pendops", "selbox", "activeproj", "homeopen", LAST_CARDS_KEY]) localStorage.removeItem(key); } catch (_) {}
    try { for (const key of await caches.keys()) if (key.startsWith("facilitator-m-")) await caches.delete(key); } catch (_) {}
    // and the cards kept between opens (THE CARDS KEPT BETWEEN OPENS, below), none kept again by this page
    try { await copyEnd(); } catch (_) {}
    location.replace("/m");
  } catch (_) {
    note.textContent = "Could not sign out. Check your connection and try again.";
    button.disabled = false;
  }
}
// Developer mode belongs to this phone, not the board's shared settings.
const PHONE_DEVELOPER_KEY = "phoneDeveloperMode";
let phoneDeveloperMode = false, diagnosticGeneration = 0;
try { phoneDeveloperMode = localStorage.getItem(PHONE_DEVELOPER_KEY) === "on"; } catch (_) {}
document.body.classList.toggle("phone-developer-mode", phoneDeveloperMode);
// the phone is where a failure is hardest to reproduce, so it reports the same
// way the board does: thrown errors, failed fetches, failed renders
if (typeof startReporter === "function") startReporter("phone", { phoneHistory: phoneDeveloperMode });
// A diagnostic token, not a release claim: it distinguishes this instrumented
// page from an older installed shell without exposing a URL or local path.
// This names the loaded HTML only; the worker reports its own cache identity.
const PHONE_DIAGNOSTIC_BUILD = "phone-scroll-timing-20261006-1";
tracePhone("identity", PHONE_DIAGNOSTIC_BUILD);
// the marker a freeze report carries; it goes nowhere if the reporter is absent
if (typeof noteDoing !== "function") window.noteDoing = () => {};
// The recorder is optional and every call is isolated from the phone's work.
function tracePhone<K extends keyof PhoneHistory>(action: K, ...args: Parameters<PhoneHistory[K]>): ReturnType<PhoneHistory[K]> | undefined{
  try { return window.phoneHistory?.[action](...args); } catch (_) {}
}
// the input trail, on the same terms
function trailPhone<K extends keyof InputTrail>(action: K, ...args: Parameters<InputTrail[K]>): ReturnType<InputTrail[K]> | undefined{
  try { return window.inputTrail?.[action](...args); } catch (_) {}
}
// The shared engine passes its existing position, never another layout read.
function phoneKeyboardTiming(phase: string, run: ResponseScrollRun, frame?: number, computed?: number, callback?: number){
  tracePhone("keyboardScroll", phase, run.find === phoneDrawerScrollCard ? "list" : "reply",
    run.pos, frame, computed, callback);
}
responseScrollTiming = phoneDeveloperMode ? phoneKeyboardTiming : null;
function traceFrameOpportunity(action: string){
  if (!phoneDeveloperMode || tracePhone("version")! < 3) return;
  const generation = diagnosticGeneration;
  requestAnimationFrame(() => {
    if (!phoneDeveloperMode || generation !== diagnosticGeneration) return;
    tracePhone("note", "phase", { action, part: "frame-one" });
    requestAnimationFrame(() => {
      if (phoneDeveloperMode && generation === diagnosticGeneration)
        tracePhone("note", "phase", { action, part: "frame-two" });
    });
  });
}
function phoneTraceState(){
  try {
    const el = selectedId && els[selectedId];
    const b = lastState?.boxes.find(box => box.id === selectedId);
    const paneBlank = document.getElementById("pane")!.classList.contains("blank");
    const editor = !!el?.field;
    const editorReady = !!el?.field && (!el.field.formatted() || !!el.field.view);
    const shown = !!el?.box.classList.contains("sel") && !paneBlank;
    const inputReady = shown && !!el?.titleEl.isConnected && el.titleEl.isContentEditable;
    return { box: selectedId, selected: selectedId, known: !!b, present: !!el?.box.isConnected,
      shown,
      title: !!el?.titleEl.isConnected, titled: !!b?.title, emptyTitle: !el?.titleEl.textContent,
      editing: !!el?.titleEl.isContentEditable, boxes: document.getElementById("cards")!.childElementCount,
      cards: lastState ? lastState.boxes.length : 0,
      kb: document.body.classList.contains("kb"), lifting: document.body.classList.contains("lifting"),
      editor, editorReady, inputReady, selectedDom: !!el?.box.classList.contains("sel"), paneBlank,
      loading: !!document.getElementById("loading"), connected: !!el?.box.isConnected,
      formatted: !!el?.field?.formatted(), active: document.activeElement === el?.titleEl || !!(el && ComposeFormat.focused(el.ta)) };
  } catch (_) { return {}; }
}
function endPhoneTrace(token: unknown, detail?: object, response?: Response | null, inspect = false){
  try { tracePhone("end", token, inspect ? { ...phoneTraceState(), ...detail } : detail, response); } catch (_) {}
}
// ---- what the desktop card carries, at phone size ---------------------------
const CLIP_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>';
const SEND_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M7 11.5V3.5M3.6 6.9 7 3.5l3.4 3.4" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
const CHEV_PATH = '<path d="M1 5.5 5.5 1.5 10 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
const chevSVG: (seat: string) => string = seat => '<svg class="chev ' + seat + '" width="11" height="7" viewBox="0 0 11 7" fill="none" aria-hidden="true">' + CHEV_PATH + "</svg>";

const els: PhoneCardEls = {};                 // box id -> the card's parts, for the cards that are built (see ensureCard)
// what a card that has been taken down leaves behind: the words in its row, the
// caret, and how far the answer was scrolled. makeBox gives it back
const shelf: Record<string, PhoneViewDraft> = {};
let lastState: PhoneBoard | null = null;
let pollFails = 0;
let selectedId: PhoneCardId | null = localStorage.getItem("selbox") || null;
let shownId: string | null = null;             // the card the page is actually showing, so a selection that changed without a tap can be noticed
let browsing = false;           // the card on screen is only browsed to, not selected: see setBrowsing
let activeProject = localStorage.getItem("activeproj") || "facilitator";
let validProjects = new Set<string>();
// the drawer's tab (doing, docked, deferred, done) is one choice per project and lives
// in card-logic.js; curView() answers with the open project's own
const lastSel: Record<string, string> = keptLastCards(); // lane -> the card that was open when that tab was left, kept across loads
let pendingFocus: string | null = null;        // a card just made: name it as soon as it is drawn
// an entry the page wrote into its own history (the spare page, at the end) keeps
// the address the page was opened by: loaded on one again, that tap is not news
const addressSeen = !!history.state?.phonePage;
let wantBox = addressSeen ? null : new URLSearchParams(location.search).get("box");   // a notification opened the page on this card
let homeOpen = false;           // the house's page is up over the card (the home page, below)

// the card's helpers, the one state a card's colour and place come from, the
// lanes and the times are shared with the desktop: card-logic.js

// ---- the two numbers the card's fades are cut to -------------------------------
// the desktop's own measures, restated here rather than shared: they are the
// desktop page's script and this page may not write in it. the rules they feed
// are the desktop's rules, so a change to either page's ramp has to be made in
// both, and the numbers themselves live in the sheet where both can read them.
//
// how deep the sent box and the typing row stand over the answer, written on the
// answer as --boxband. it is measured to the wrapper's top edge less the answer's
// own clear air, so the white the ramp ends on is the same white every other card
// leaves. whole pixels: this becomes a gradient stop, and chrome paints a stop
// asked for at a whole number where it was asked and at a fraction not quite
// there
function boxBand(reply: HTMLElement, wrap: HTMLElement){
  const clear = parseFloat(getComputedStyle(reply).marginBottom) || 0;
  const b = reply.getBoundingClientRect().bottom -
            (wrap.getBoundingClientRect().top - clear);
  return Math.max(0, Math.round(b));
}
// a ResizeObserver and not a hook on each send: it delivers after layout and
// before paint on every frame the wrapper's height changes, a sent panel coming
// or going, the row growing, the keyboard, so the ramp's top edge and the
// panel's top edge are the same line on every frame rather than one frame behind it
function watchBand(el: CardParts){
  // --boxband is what the sent panel and the typing row cover at the foot of the
  // answer. it is written on the CARD and the answer inherits it, so every rule
  // that reads --boxband reads the number it always read.
  // it is written only when it changes, so a fire that finds the band where it
  // was leaves the card's style alone.
  // while a sent bubble opens or is cut back the band follows it (sentBand in
  // card-logic.js), so the fade rides the bubble's top edge and does not jump
  // once it stops
  let lastBand: number | null = null;
  const write = () => {
    footLeft(el.replyview);
    const band = sentBand(el, boxBand(el.replyview, el.pendwrap));
    if (band !== lastBand){ lastBand = band; el.box.style.setProperty("--boxband", band + "px"); }
  };
  el.bandWrite = write;
  // the write is coalesced onto the next frame, outside the observer's own
  // delivery: one write a frame, and the dedupe above settles it once sizes
  // hold
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const started = performance.now();
      try { write(); } finally { tracePhone("observerSample", performance.now() - started); }
    });
  };
  if (window.ResizeObserver){
    const ro = el.bandObserver = new ResizeObserver(schedule);
    ro.observe(el.pendwrap);
    ro.observe(el.replyview);
    // the card's own room changes with the keyboard and with the window, which
    // need not touch either of the two above
    if (el.replyview.parentElement) ro.observe(el.replyview.parentElement);
  }
  write();
}
// how much of the answer has gone up out of sight, written back on it as
// --upband, which is the depth the ramp under the title is cut to. capped at the
// ramp's own depth, read off --replyfade on the element rather than typed here.
// the read is kept on the node once it lands, but never an empty read: the value
// is written on the shown card and a card is built before it is shown, so the
// first read on a fresh card comes back with nothing and has to be taken again
// how much of the answer is left to scroll, written back on its scroller as --foot-left, whole pixels and held
// at 120: the fade at the answer's foot may not reach over the last line (the ramp's cap in this sheet,
// --fd-cap), and the last line is only on its resting place once nothing is left to scroll, so close to the
// end the fade shortens with what is left, a pixel for a pixel (the desktop's rule, index.html footLeft)
function footLeft(node: HTMLElement){
  if (!node.classList.contains("replyview")) return;
  const left = Math.min(120, Math.max(0, Math.round(node.scrollHeight - node.clientHeight - node.scrollTop)));
  if (left === node._left) return;
  node._left = left;
  node.style.setProperty("--foot-left", left + "px");
}
function riseBand(node: HTMLElement){
  footLeft(node);
  if (!node._fade){
    const fade = parseFloat(getComputedStyle(node).getPropertyValue("--replyfade")) || 0;
    if (fade) node._fade = fade;
  }
  const up = Math.min(Math.round(node.scrollTop), node._fade || 0);
  if (up === node._up) return;
  node._up = up;
  node.style.setProperty("--upband", up + "px");
}
// armed on the scroll itself, passive, since all it does is read a number the
// scroll has already settled and hand it to a gradient. once at the start too,
// so a card opened part way down opens with the right band
function watchRise(node: HTMLElement){
  node.addEventListener("scroll", () => {
    const started = performance.now();
    riseBand(node);
    const ms = performance.now() - started;
    if (ms >= 8) tracePhone("note", "phase", { action: "response-scroll", part: "handler", ms });
  }, { passive: true });
  riseBand(node);
}
// the row fitted again on the frame its card is laid out after standing hidden.
// a card is built, and given back its words from the shelf, while it is not on
// show (the cards around the one on show are, reachCards), and a row with no
// width keeps the height it had (fitRow), so a draft of several lines would
// stand one line tall until the next key. the bar's width going from none to
// some is that frame, whatever showed the card: a tap in the list, a step, a
// swipe, the home page put away. the observer delivers after layout and before
// paint, so the row is drawn at its height from the first frame; any other
// change of width is the window's, which ticks the card on show itself
function watchShown(el: PhoneCardParts){
  if (!window.ResizeObserver) return;
  let wide = 0;
  el.shownObserver = new ResizeObserver(rs => {
    const w = rs[rs.length - 1].contentRect.width;
    if (w && !wide) el.tick();
    wide = w;
  });
  el.shownObserver.observe(el.bottombar);
}

// a tap past the last word of a wrapped line of the title lands on the place the
// next line starts, which is also the end of the line tapped. Chrome draws the
// caret at the end of the line tapped; an iPhone draws it at the start of the next
// line, and on a title cut at its second line that is the hidden third, below the
// two on show. so a caret a tap leaves just past the spaces a line wraps at goes
// back before them, to the end of the line tapped, which no browser draws on any
// other line. a tap on the lower line, at its start, keeps the caret where it landed
function titleTapCaret(t: HTMLElement, y: number){
  const sel = getSelection();
  if (!t.isContentEditable || !sel || !sel.rangeCount || !sel.isCollapsed) return;
  const node = sel.focusNode as Text | null, at = sel.focusOffset;
  if (!node || node.nodeType !== 3 || !t.contains(node) || at >= node.data.length) return;
  let back = at;
  while (back > 0 && /\s/.test(node.data[back - 1])) back--;
  if (back === at || !back) return;
  const letter = (i: number) => {
    const r = document.createRange();
    r.setStart(node, i);
    r.setEnd(node, i + 1);
    return r.getBoundingClientRect();
  };
  const end = letter(back - 1), next = letter(at);
  if (next.top < end.top + end.height / 2 || y >= next.top) return;
  sel.collapse(node, back);
}

// ---- the card ----------------------------------------------------------------
// the visual viewport's height as applyShell last wrote it, for the typing row of a card built after that
let vvhNow = "";
function makeBox(b: PhoneBox){
  noteDoing("card");
  const box = h("article", "box");
  box.id = "box-" + b.id;

  const topbar = h("div", "topbar");
  const histctl = h("div", "histctl");
  const histUp = h("button", "histbtn older");
  histUp.type = "button"; histUp.title = "older reply"; histUp.setAttribute("aria-label", "older reply");
  histUp.innerHTML = chevSVG("");
  const histDown = h("button", "histbtn newer");
  histDown.type = "button"; histDown.title = "newer reply"; histDown.setAttribute("aria-label", "newer reply");
  histDown.innerHTML = chevSVG("");
  histDown.disabled = true;
  const histPos = h("span", "histpos");
  histctl.append(histPos, histDown, histUp);
  histUp.addEventListener("click", () => histStep(b.id, 1));
  histDown.addEventListener("click", () => histStep(b.id, -1));
  const arc = h("button", "arcbtn");
  arc.type = "button"; arc.title = "defer to the deferred tab\n" + SECTION_KEY_HINTS.deferred; arc.setAttribute("aria-label", "defer");
  arc.innerHTML = MOON_ICON;
  arc.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(arc) && !chipHeld()) toggleFlag(b.id, "park"); });
  const x = h("button", "xbtn");
  x.type = "button"; x.title = "done (an empty card is removed instead)\n" + SECTION_KEY_HINTS.done; x.setAttribute("aria-label", "done");
  x.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(x) && !chipHeld()) closeCard(b.id); });
  // the bar reads, from its left edge, the cross, the moon, the cloud and the sun,
  // then the reply history at the right end; the keyboard goes in that order
  const sun = sunChip("sunbtn", b.id);
  const dock = dockChip("dockbtn", b.id);
  // the working clock follows the four chips, and the bar's grid seats it in its
  // own section's cell; apply() turns it on with the ticket's own green
  const cardSpin = makeCardSpinner();
  topbar.append(x, arc, dock, sun, cardSpin, histctl);
  box.appendChild(topbar);

  const head = h("div", "head");
  const titleEl = h("span", "title", omniCardTitle(b.title));   // Omni Card #N on the card itself
  // opened before the press picks what to focus, so the same tap focuses the name with the caret under the finger
  titleEl.addEventListener("mousedown", () => { if (!titleEl.isContentEditable) editTitle(b.id, { fromClick: true }); });
  // and once the tap has put the caret down, one at the end of a wrapped line is kept on it
  titleEl.addEventListener("click", e => titleTapCaret(titleEl, e.clientY));
  head.appendChild(titleEl);
  box.appendChild(head);

  const body = h("div", "body");
  // the answer's own scroller: the box holding what the answer was given and the
  // answer itself ride inside it, so the box leaves under the title as the reader
  // scrolls down exactly as the first paragraphs do
  const replyview = h("div", "replyview");
  const reply = h("div", "reply cardmd");
  reply.dataset.raw = replyFull(b);
  replyDraw({ reply }, b, reply.dataset.raw);
  // the seat the panel holding what this answer was given is mounted into. it is
  // built with the card and stands empty until the board has a batch to show
  // for the reply the card is showing, so nothing is ever inserted between the
  // title and the answer on the frame the panel arrives
  const answwrap = h("div", "answwrap");
  const pendwrap = h("div", "pendwrap");
  const meta = h("div", "meta");
  // and the seat of the panel of what has been sent and not answered, over the
  // row, empty and taking no room until something is sent
  const sentwrap = h("div", "sentwrap");
  armSeatEnd(sentwrap);
  // the files picked for the next message, over the typing row
  const tray = h("div", "tray");
  const bottombar = h("div", "bottombar");
  if (vvhNow) bottombar.style.setProperty("--vvh", vvhNow);
  const clipfile = h("input", "clipfile");
  clipfile.type = "file";
  clipfile.accept = CardMarkdown.ATTACHMENT_ACCEPT;
  clipfile.multiple = true;
  clipfile.tabIndex = -1;
  clipfile.setAttribute("aria-hidden", "true");
  const clip = h("button", "clipbtn");
  clip.type = "button"; clip.title = "attach a file"; clip.setAttribute("aria-label", "attach a file");
  clip.innerHTML = CLIP_ICON;
  const compose = h("div", "compose");
  const ta = h("textarea");
  ta.rows = 1;
  composePlace(ta, composeLine(b.id));
  // the mark the caret-reveal blink and the per-keystroke re-arm read, so
  // whichever field is focused, this plain one or the editor content standing in
  // for it, is the one the reveal is kept off. the editor marks its content too
  ta.setAttribute("data-owned-focus", "");
  const kept = shelf[b.id];
  if (kept){
    delete shelf[b.id];
    ta.value = kept.value;
    try { ta.setSelectionRange(kept.start, kept.end, kept.dir); } catch (_) {}
  }
  const send = h("button", "sendbtn");
  send.type = "button"; send.setAttribute("aria-label", "send");
  send.innerHTML = SEND_ICON;
  const twin = h("textarea", "twin");
  twin.rows = 1; twin.tabIndex = -1; twin.readOnly = true; twin.setAttribute("aria-hidden", "true");
  compose.append(ta, send, twin);
  bottombar.append(clipfile, clip, compose);
  pendwrap.append(meta, sentwrap, tray, bottombar);
  // the column: the scroller holding the answered panel over the answer, and laid
  // over the answer at the card's floor the sent panel and the typing row
  replyview.append(answwrap, reply);
  body.append(replyview, pendwrap);
  // the clip box the body lifts inside: the body rises under the card header on
  // a transform and this cuts it there, without being a scroll container
  const liftclip = h("div", "liftclip");
  liftclip.appendChild(body);
  box.appendChild(liftclip);
  // first in #cards: the keyboard's word lookup at an empty title walks back through every card ahead of it
  document.getElementById("cards")!.prepend(box);

  // the row's typed formatting, on when the setting says so. it is
  // wired before anything is hung on the field, because the field keeps one
  // public face whichever of the two it is wearing and the handle is what
  // carries a listener across a change of face. what counts as a new line here
  // is the row's own pair: shift enter, and the return key while the on-screen
  // keyboard is up, which is where return has always made a line. the row is
  // held: it wears the editor only while its card is in reach (wearEditor)
  const createDiagnostic = [...createDiagnostics.values()].find(diagnostic => diagnostic.box === b.id);
  const editorTrace = createDiagnostic
    ? tracePhone("begin", "stage", { stage: "editor-init", box: b.id }) : null;
  const field = ComposeFormat.attach(ta, {
    held: true,
    newline: e => e.shiftKey || document.body.classList.contains("kb"),
    enterTrace: (step, e, branch) => notePhoneEnter(step, e, branch, ta),
    placeholder: () => composeLine(b.id),
    // the words heard so far take room in the row as typed words do (fitRow)
    heard: () => tick(),
  });
  // [[ in the row offers the cards' titles (card-logic.js)
  cardLinkPicker(ta, () => b.id);
  if (editorTrace) endPhoneTrace(editorTrace, { stage: "editor-init", box: b.id,
    editor: true, editorReady: !field.formatted() || !!field.view, formatted: field.formatted() });
  // DOM/editor insertion is complete here. Selection and title focus happen
  // later, after apply has finished drawing this card's remaining state.
  if (createDiagnostic?.insertion){
    endPhoneTrace(createDiagnostic.insertion, { stage: "card-insertion", box: b.id,
      present: box.isConnected, editor: true, editorReady: !field.formatted() || !!field.view });
    createDiagnostic.insertion = null;
    createDiagnostic.selected = tracePhone("begin", "stage", { stage: "selected-ready", box: b.id });
  }

  // the row grows to its text, measured on the twin (fitRow), and the line
  // under the caret is brought into view after every keystroke and on focus
  // (revealCaret); the blink keeps the phone from scrolling the page for the
  // caret on a keystroke while the keyboard is up, and on any grown line
  const tick: RowTick = typed => {
    const grew = fitRow(ta, twin);
    if (ComposeFormat.focused(ta) && (grew || (typed && document.body.classList.contains("obstructed")))) blinkRow(ta);
    // while words are being dictated the row follows them itself, unless the reader has
    // scrolled up (ComposeFormat.dictating); typing keeps the caret's line in view
    if (!ComposeFormat.dictating(ta)) revealCaret(ta, twin);
    seatSquare(ta, send);
    dropBand(ta);
    send.classList.toggle("show", ta.value.trim().length > 0 || traySendable(els[b.id]) || phoneArrowAgainFor(b.id));
  };
  armDropBand(ta);
  ta.addEventListener("input", () => {
    clearPhoneEnterAgain();
    tick(true);
    draftSave(b.id);   // kept on this phone as it is typed (card-logic.js)
  });
  ta.addEventListener("focus", () => {
    const trace = tracePhone("begin", "focus", { box: b.id });
    requestAnimationFrame(() => {
      revealCaret(ta, twin);
      endPhoneTrace(trace, { box: b.id }, null, true);
    });
  });
  // a tap into the row or a key typed there is using the card, so it is read
  readOnCompose(ta, b.id, useCard);
  // and each change typed or moved in it holds the card back from the agents
  watchTyping(ta, b.id);
  ta.addEventListener("mousedown", e => takeFocusTap(e, ta));
  // enter sends and shift enter makes a new line, the desktop composer's pair,
  // and only while the on-screen keyboard is down. a phone puts that keyboard
  // away when a keyboard is paired with it, so a row being typed in with no
  // keyboard on screen is a row being typed on by hand, where the desktop's
  // habit belongs. with the on-screen keyboard up the return key still makes a
  // new line, as it always has here, and the square is still the way to send
  ta.addEventListener("keydown", e => {
    if (e.key !== "Enter") {
      if (e.code === "Enter" || e.code === "NumpadEnter" || e.keyCode === 13)
        notePhoneEnter("handler", e, "other-key", ta);
      return;
    }
    const now = controlShiftEnter(e);
    if (e.shiftKey && !now) { notePhoneEnter("handler", e, "shift", ta); return; }
    if (e.altKey) { notePhoneEnter("handler", e, "modifier", ta); return; }
    // control+enter alone is the system's: it opens the copy menu on an iPhone
    if (bareControlEnter(e)) { notePhoneEnter("handler", e, "modifier", ta); return; }
    if (imeKey(e)) { notePhoneEnter("handler", e, "composition", ta); return; }
    // control+shift+enter is a double Enter pressed at once, and no on-screen
    // keyboard has the key, so it answers whether or not that keyboard is up.
    // it still jumps to the next card, and so does command+enter; only the
    // plain second Enter opens the card list
    if (!now && document.body.classList.contains("kb")) { notePhoneEnter("handler", e, "keyboard", ta); return; }
    e.preventDefault();
    if (e.repeat) { notePhoneEnter("handler", e, "repeat", ta); return; }
    const hadDraft = !!ta.value.trim() || traySendable(els[b.id]) || speechHeard(b.id);
    if (!hadDraft){
      if (!askPhoneEnterAdvance(b.id, "enter", !now && !e.metaKey)){
        cancelAutoNext();
        if (now) phoneAdvance(b.id);
      }
      notePhoneEnter("handler", e, "empty", ta);
      return;
    }
    // the second press counts from this one, a send that waits for the last spoken
    // words included, which has its operation from the press (phoneAgainOn)
    sendPressed(b.id, "enter", ta);
    const op = doSend(b.id, { advance: false });
    notePhoneEnter("handler", e, op ? "send" : "held", ta, !!op, hadDraft);
    if (op) phoneAgainOn(b.id, "enter", op, now);
  });
  // fitted again once the web faces have landed. their sheets are asked for off
  // the first paint, so they can still be on the way here, and a plain
  // document.fonts.ready asked before they arrive answers at once
  webFacesLanded().then(() => tick());
  tick();
  // the arrow keeps the caret in the box. where a press puts the focus is decided at
  // its mouse press, and only a refused mouse press keeps it: an iPhone moved the caret
  // to the arrow on most sends while the pointer press was refused (WebKit bugs 316402
  // and 322721). the pointer press is left alone, since refusing it holds back the very
  // mouse press that can be refused; the click still sends. the press opens the box's
  // hand-back for the send (the caret stays in the box through a send, below)
  send.addEventListener("pointerdown", () => {
    tracePhone("note", "send", { box: b.id });
    sendPressed(b.id, "arrow", ta);
  });
  send.addEventListener("mousedown", e => {
    const keep = ComposeFormat.focused(ta);
    if (keep) e.preventDefault();
    sendPressRefused(b.id, keep);
  });
  send.addEventListener("click", () => composerArrow(b.id));
  // the bare row around the arrow keeps the caret in the box the way the arrow does.
  // the arrow is small, and a thumb that lands a few points beside it still sends: the
  // phone hands the mouse press and the click to the nearest button, while the pointer
  // press lands on the row's bare frame (the row, the box's frame, or the card's foot at
  // the row's height). a mouse press that comes to the bare row is refused here, and one
  // the phone hands to the arrow is refused by the arrow; the click still reaches the
  // arrow. the words, the buttons and the card above the row keep their own presses
  const bareRow = (e: PointerEvent | MouseEvent) => {
    const t = e.target;
    return t === bottombar || t === compose || (t === pendwrap && e.clientY >= bottombar.getBoundingClientRect().top);
  };
  pendwrap.addEventListener("pointerdown", e => {
    if (ComposeFormat.focused(ta) && bareRow(e)) sendPressed(b.id, "row", ta);
  });
  pendwrap.addEventListener("mousedown", e => {
    if (ComposeFormat.focused(ta) && bareRow(e)) e.preventDefault();
  });
  // and should the caret leave the box all the same just after a send, it is handed back
  compose.addEventListener("focusout", e => handBack(b.id, e));
  // a tap that comes down while the last picker is still being taken down is
  // held whole, its click included (the file picker's session, after makeBox)
  let plusHeld = false;
  // and while the card's name is being typed the plus is off: a picker opened over
  // the name takes the keyboard down and floats in the middle of the page. the
  // press is refused whole, so the name keeps the focus and the keyboard, and the
  // click is judged by the press, since a name left between them (Enter, a tap
  // elsewhere) would otherwise let that same tap through
  let nameHeld = false;
  clip.addEventListener("pointerdown", e => {
    plusHeld = pickPhase === "closing";
    nameHeld = titleEl.isContentEditable;
    if (plusHeld || nameHeld || ComposeFormat.focused(ta)) e.preventDefault();
  });
  // the dimmed look follows the name's editing, whichever way it starts or ends
  const clipSync = () => {
    if (titleEl.isContentEditable) clip.setAttribute("aria-disabled", "true");
    else clip.removeAttribute("aria-disabled");
  };
  new MutationObserver(clipSync).observe(titleEl, { attributes: true, attributeFilter: ["contenteditable"] });
  clipSync();
  // picked, pasted or dropped, a file goes into the tray and starts uploading
  wireAttachmentTransfer(ta, files => trayAdd(b.id, files));
  clip.addEventListener("click", () => {
    const held = plusHeld || nameHeld || titleEl.isContentEditable;
    plusHeld = nameHeld = false;
    if (!held && pickPhase !== "closing") pickOpen(clipfile);
  });
  clipfile.addEventListener("cancel", pickSettle);
  clipfile.addEventListener("change", () => {
    pickSettle();
    const files = [...(clipfile.files || [])];
    clipfile.value = "";
    trayAdd(b.id, files);
  });

  const card: PhoneCardParts = els[b.id] = { box, body, reply, replyview, meta, ta, twin, send, tick, titleEl, sun, dock, arc, x, pendwrap, bottombar,
                cardSpin, histUp, histDown, histPos, clip, clipfile, field,
                // the tray's files, in the order they were picked, and a send
                // pressed while some were still uploading (trayAdd below)
                tray, trayItems: [], trayHold: null,
                // answ is null until the card shows a reply the board recorded a
                // batch for, and null again the moment it shows one it did not.
                // answId is the name of the reply the panel is drawn for, which
                // is what a poll compares against
                answwrap, answ: null, answId: null,
                // sent is null until something is sent and null again the moment
                // the answer to it lands. sentItems is what the board has
                // confirmed of it, each message with where it stands with the
                // agent; what it has not confirmed yet is this phone's own and
                // is drawn after it (drawSent)
                sentwrap, sent: null, sentKey: "", sentItems: [] };
  // the sent panel's room: the band is written again, for a change in the seat
  // the band's watch would not see
  card.sentRoom = () => card.bandWrite && card.bandWrite();
  // Tab on the card walks the title, the text box and the card and nothing else (cardTab), and
  // no other part of the card is a stop of the browser's own Tab (quietStops);
  // with a menu out the menu keeps the key (keepTabInMenu). a press on the card starts
  // that walk afresh (cardTabAfresh)
  box.addEventListener("keydown", e => { if (!menuOut()) cardTab(e, b.id, focusBoxAtEnd); });
  box.addEventListener("pointerdown", () => cardTabAfresh(card), true);
  quietStops(card);
  // the title keeps to two lines as the card shows and turns (watchTitle), and
  // once more when the web faces land, which change the width of every word
  watchTitle(card);
  webFacesLanded().then(() => fitTitle(titleEl));
  // how far the answer is scrolled, read where it can be: a card that is not
  // on show has no layout and reads zero, but it keeps its place for when it is
  // shown again, and this is what a card taken down hands to the shelf
  card.replyTop = 0;
  replyview.addEventListener("scroll", () => { card.replyTop = replyview.scrollTop; }, { passive: true });
  if (kept && kept.top) card.scrollDue = { raw: kept.raw, top: kept.top };
  // the files of the card's row taken down while this page was open (trayDrop), then
  // the words and files left unsent on this card before a reload or a close,
  // the shelf's words first. inside the Mac the board hands its drafts over
  // itself (mac-phone-view.js), so the store is not read there
  trayUnpark(card, b.id);
  if (!macHost) draftRestore(card, b.id);
  syncOmniCard(els[b.id], b);
  paintSectionChips(els[b.id], b);
  // the two fades: the band the sent panel and the bar stand in, and the band
  // the answer has scrolled away under the title
  watchBand(els[b.id]);
  watchRise(replyview);
  // and the row's height, on the frame the card is shown
  watchShown(els[b.id]);
  return els[b.id];
}

// ---- which cards are built -----------------------------------------------------------
// only the card on screen and the cards around it are built (reachCards, below).
// every other card is the board's record of it in lastState, and is built from
// that record the moment something is about to show it or touch it. ensureCard
// is that moment: it answers the card's parts, built and drawn if it was not,
// or null for a card the board does not hold
function ensureCard(id: string){
  if (els[id]) return els[id];
  const b = lastState && id !== "q" && lastState.boxes.find(x => x.id === id);
  if (!b) return null;
  const el = makeBox(b);
  drawCard(el, b, lastState!);
  return el;
}
// the pass over one built card that every reading makes: its answer, its
// panels, its colour and its spinner, drawn from the board's record b
function drawCard(el: CardParts, b: PhoneBox, state: PhoneBoard){
  const timing = phoneDeveloperMode ? tracePhone("jobStart", "reply") : null;
  try {
    composeShow(b.id, el);   // a message sent from another device gives the empty box its next line
    const rawReply = replyFull(b);
    const answerNew = el.reply.dataset.raw !== rawReply;
    // the sign under the reader's last message while the card's agent is writing
    // words for it, a turning symbol and a word, as on the desktop and with the
    // same word for the same answer (sentTyping in card-logic.js), drawn first, so
    // an answer that has landed leaves it standing for its page turn
    sentTyping(el, agentTypingOn(state, b), b);
    // a new answer on the card on show turns the page, as it does on the desktop
    // (card-logic.js): the sheet over the page the reader was on is laid before
    // anything of the new one is drawn, and turnGo below glides it. while it
    // waits for a merge of the waiting bubbles, this pass leaves the answer and
    // both panels exactly as they stand
    const turn = el.reply.dataset.raw !== rawReply ? turnBegin(el, b) : null;
    const waits = turn === TURN_WAIT;
    if (!waits && el.reply.dataset.raw !== rawReply){
      el.reply.dataset.raw = rawReply;
      delete histCache[b.id];
      if (hist && hist.id === b.id) histExit(b.id);
      else{
        replyDraw(el, b, rawReply);
        if (!turn) headOnSwap(el, b);
      }
    }
    if (!waits) replyRefsFollow(el, b);
    // a reply landing on the selected card while the window is in front is read
    // as it lands, unless the card list is out over it. a browsed card is not
    // read
    readOnArrival(el, b, b.id === selectedId && !browsing && !drawerOpen());
    // the card reads its own name, Omni Card #N for an Omni ticket; an Omni
    // sweep in flight writes it itself
    if (!el.titleEl.isContentEditable && !el.omniSweep && el.titleEl.textContent !== omniCardTitle(b.title)){
      el.titleEl.textContent = omniCardTitle(b.title);
      fitTitle(el.titleEl);
    }
    syncOmniCard(el, b);
    // the message a send has just drawn is not the poll's to take away. a state
    // fetched before the server had that message knows nothing about it, and the
    // pass over the panel would read the shorter list as the run being answered
    // and clear the panel in view. el.sendGuard is the moment the send landed,
    // and stands at the end of time while one is still in flight
    const stale = (state.fetchedAt || 0) < (el.sendGuard || 0);
    if (!waits && !stale){
      syncSentPhone(el, b);
      el.sentDrawnAt = state.fetchedAt || 0;   // the reading the panel stands on (sentCatchUp)
    } else if (!waits && answerNew){
      // but the new answer it brings is drawn, and the messages it was given leave the panel with it
      el.sentItems = sentUnanswered(el.sentItems, b);
      drawSent(el, b.id);
    }
    // and the panel over the answer: the reply the card is showing, and the
    // messages the board recorded that reply was given. while an older page is
    // on show the stepper owns that panel, so the poll leaves it alone and
    // histExit is what hands it back to the live reply. the pass compares the
    // reply's own name, so a poll carrying the same reply again touches no dom
    // at all and nothing near the typing row moves
    if (!waits && !(hist && hist.id === b.id)) syncAnswered(el, liveAnswered(b));
    // the new page stands under the sheet: the glide and the print
    turnGo(el, turn);
    const cs = cardState(b);
    el.box.classList.toggle("done", cs === "done");
    el.box.classList.toggle("parked", cs === "parked");
    el.box.classList.toggle("docked", cardSection(b) === "docked");
    paintSectionChips(el, b);
    setCardSpinner(el.cardSpin, cardSpinning(b), ticketPaused(b));
    syncPhoneHistory(b);
  } finally { if (timing) tracePhone("jobEnd", timing); }
}
// a card taken down, because the board no longer holds it (gone) or because the
// reader has moved well away from it. what makeBox hung on it goes with it; the
// words in its row, the caret and the answer's scroll go to the shelf unless the
// card is gone, so the card is built again exactly as it was left
function dropCard(id: string, gone?: boolean){
  const el = els[id];
  if (!el) return;
  if (gone) delete shelf[id];
  else{
    // the editor off first, so the row holds the words and the caret itself
    if (el.field.formatted()) el.field.want(false);
    const ta = el.ta;
    if (ta.value || el.replyTop)
      shelf[id] = { value: ta.value, start: ta.selectionStart, end: ta.selectionEnd, dir: ta.selectionDirection,
                    raw: el.reply.dataset.raw, top: el.replyTop || 0 };
    else delete shelf[id];
  }
  omniSweepEnd(el);
  turnEnd(el);
  el.turnWait = null;
  clearTimeout(el.printTimer);
  if (el.bandObserver) el.bandObserver.disconnect();
  if (el.shownObserver) el.shownObserver.disconnect();
  // the row's typed formatting is held by the formatter as well as by this
  // card, so the card takes it with it: without this the editor and the
  // removed card stay reachable for the rest of the page's life
  el.field.detach();
  // and the watches on its two panels' sizes go with it
  dropAnswered(el, null);
  el.sentRoom = null;
  dropSent(el);
  // its uploads are let go, and its files wait for the card's next row (trayDrop)
  trayDrop(el);
  if (arrivedCard === el) arrivedCard = null;
  editorsWorn.delete(id);
  el.box.remove();
  delete els[id];
}
// a card that was taken down is handed back the scroll of its answer once it is
// laid out and can take one, and only for the answer it was left on: a new
// answer opens at its head, as it always has
function seatScroll(el: CardParts){
  const due = el && el.scrollDue;
  if (!due || !cardLaidOut(el)) return;
  el.scrollDue = null;
  if (el.reply.dataset.raw !== due.raw) return;
  el.replyview.scrollTop = due.top;
}

// ---- the file picker's session ---------------------------------------------------
// the phone's picker only looks gone the moment it is dismissed or a file is
// chosen. the phone goes on taking it down for up to two seconds more, until
// the window has its focus back, and a file input clicked in that stretch opens
// nothing, with no error and no event: a plus tapped again that soon is a dead
// tap, every other tap for a quick hand. no click in the stretch can be made to
// open it, neither one put off to the window's focus nor one made on a new
// input, so the plus waits the stretch out where it can be seen. it dims on the
// tap that opens the picker and comes back once the window is handed back, and
// a tap on it in between is held. the input's own cancel and change come at the
// dismissal, before the phone is done, so they only mark the close; the
// window's focus, or the page shown or made visible again, ends it, and a clock
// ends a close that nothing else ends
const PICK_GUARD_MS = 250;     // a close this soon after an open is the last picker's, arriving late
const PICK_CLOSE_MS = 2500;    // the longest a close holds the plus
let pickPhase = "idle", pickOpenedAt = 0, pickClosingAt = 0;
function pickOpen(input: HTMLInputElement){
  pickPhase = "open";
  pickOpenedAt = performance.now();
  input.click();
  document.body.classList.add("picking");
}
// the picker is off the screen, though the phone may still be taking it down
function pickSettle(){
  if (pickPhase !== "open" || performance.now() - pickOpenedAt < PICK_GUARD_MS) return;
  pickPhase = "closing";
  pickClosingAt = performance.now();
  setTimeout(() => {
    if (pickPhase === "closing" && performance.now() - pickClosingAt >= PICK_CLOSE_MS) pickEnd();
  }, PICK_CLOSE_MS + 50);
}
function pickEnd(){
  pickPhase = "idle";
  document.body.classList.remove("picking");
}
// the phone has handed the window back
function pickBack(){
  pickSettle();
  if (pickPhase === "closing") pickEnd();
}
window.addEventListener("focus", pickBack);
window.addEventListener("pageshow", pickBack);
document.addEventListener("visibilitychange", () => { if (!document.hidden) pickBack(); });
// a tap on the page means the picker is off the screen
document.addEventListener("pointerdown", pickSettle, { capture: true, passive: true });

// ---- a selection keeps to the place it was made in ------------------------------
// the card's words stand in places of their own: the title, the answer's
// scroller, the sent box laid over its foot and the magic box's body. a finger
// lifted past the scroller's edge carried a selection out into the title or the
// sent box, and the phone then took in every line between the two, the ones
// scrolled out of sight too, drew their highlight where they stand, over the
// card's bar and up into the status bar, and brought up no Copy. so while a
// selection stands in one place the others are written off (.selplace, "what a
// long press can pick" above), and the phone keeps it in its place itself. the
// selection is never moved from here: one set by a script is no longer the
// phone's own, and a tap on it clears it rather than bringing up Copy
const SELECT_PLACES = ".title, .replyview, .sentwrap, .mbbody";
let selectPlace: Element | null = null;
document.addEventListener("selectionchange", () => {
  const sel = getSelection()!;
  const at: (n: MaybeElement | null) => Element | null = n => { const e = n && (n.nodeType === 3 ? n.parentElement : n); return e && e.closest ? e.closest(SELECT_PLACES) : null; };
  const range = sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  const from = range && at(range.startContainer as MaybeElement);
  const place = !range ? null : from && from === at(range.endContainer as MaybeElement) ? from : selectPlace;
  if (place === selectPlace) return;
  selectPlace?.classList.remove("selplace");
  place?.classList.add("selplace");
  document.body.classList.toggle("selecting", !!place);
  selectPlace = place;
});

// ---- the sent panel ------------------------------------------------------------
// true when a live selection touches el, so copying a sent line never triggers a
// fold or a row action. intersectsNode catches a cross-boundary pick whose
// commonAncestorContainer sits outside el; collapsed/empty give false.
function boxHasSelection(el: Node){
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  for (let i = 0; i < sel.rangeCount; i++){
    const r = sel.getRangeAt(i);
    if (!r.collapsed && r.intersectsNode(el)) return true;
  }
  return false;
}
// the panel itself, its arrival, its fold and the page turn that takes it up to
// the head of the card when the answer lands are the desktop's own, shared in
// card-logic.js, and so is the whole of the panel of answered messages above
// the answer. what is this page's own is what the panel is drawn from: the
// messages the board has confirmed, each where it stands (sent, delivered or
// read, the board's own record), and after them this phone's own that the board
// has not confirmed yet, faded like any message the board has not saved, and
// with a badge in its row only when the sending is not getting through.
// a send the board's list already holds under its id is drawn from that list
// alone: a reading asked before the press can reach the board after the send,
// over a link that holds requests back, and bring the message while its answer
// is still on the way, and the phone's own copy beside it drew the message twice.
// arrive is what tells a send from a reading, as it does on the desktop
function sentOf(el: CardParts, id: string){
  const batch = el.sentItems.slice();
  const onBoard = new Set(batch.map(m => m.op).filter(Boolean));
  for (const op of localSends(id)){
    if (onBoard.has(op.id)) continue;
    // a send whose files are still on their way shows them under its words (answeredPending)
    const pend = op.waitFiles ? outboxOf(op.id) : null;
    batch.push({ text: op.text, ...(op.hold && op.coming && /\S/.test(op.text) ? { late: true } : {}), ...(op.lateIn ? { lateIn: true } : {}),
      ...(typeof op.saved === "string" ? { saved: op.saved } : {}), op: op.id, state: op.state,
      badge: opBadge(op), stage: "local", ...(op.refs ? { refs: op.refs } : {}),
      ...(op.via === "dictation" ? { via: op.via, ...opPlace(op) } : {}), ...(pend ? { pend } : {}) });
  }
  return batch;
}
function drawSent(el: CardParts, id: string, arrive?: boolean){
  syncSent(el, sentOf(el, id), arrive);
  if (!el.sent) return;
  // a message newly refused, or whose fate is newly unknown, wears its mark,
  // and the bubble holding it, cut above that row, is opened once so the mark is seen
  const ids: (string | undefined)[] = localSends(id).filter(o => o.state === "failed" || o.state === "unsure" ||
    outboxOf(o.id)?.state === "failed").map(o => o.id);
  const warn = ids.join(",");
  if (warn && warn !== el.sentWarned)
    for (const panel of sentPanels(el))
      if (panel.classList.contains("more") && !panel.classList.contains("open") &&
          sentRows(panel).some(row => ids.includes(row.dataset.op))) openAnswered(panel, true);
  el.sentWarned = warn;
}
// where the dictation begins in a send of this phone's own, as its row keeps it (viaFrom among the
// words typed, savedFrom among the saved words), for the row drawn from the operation
function opPlace(op: PhoneSendOp){
  return { ...(typeof op.viaFrom === "number" ? { viaFrom: op.viaFrom } : {}),
    ...(typeof op.savedFrom === "number" ? { savedFrom: op.savedFrom } : {}) };
}
// what an unconfirmed message wears in its row. a send on its first try wears
// nothing, the fade says it; one being tried again on its own wears the ring;
// one the phone has stopped sending wears the red mark and the cross
function opBadge(op: PhoneOp){
  // a send waiting on its files is marked by its files and the line under them
  if (op.kind === "send" && op.waitFiles) return "";
  if (op.state === "failed" && op.refused) return "refused";   // the board's no: "Report to developer" in the arrow's place
  return op.state === "failed" || op.state === "unsure" ? "fail" : op.waiting ? "ring" : "";
}
// the arrow on a message that is not through. it sends again under the same id,
// so a message the board already has is answered from its receipt and never
// lands twice. one the board refused is not sent again, and says nothing
function resendOp(op: PhoneOp){
  if ((op.refused && op.kind !== "create") || (op.state !== "unsure" && op.state !== "failed")) return;
  if (op.kind === "create"){ op.refused = false; delete op.by; }   // a refused card may be asked for again
  op.state = "pending"; op.waiting = true; op.tries = 0; op.since = Date.now();
  saveOps();
  drawOpState(op);
  if (op.kind === "send") sendHoldPress(op.box, op.id);   // out again: the card is grey again
  runOps(laneOf(op));
}
// the cross. one the board refused, or has no record of inside the window where
// that proves it never landed, gives its words back at once. one whose fate the
// phone does not know asks the board first: landed, and it becomes Delivered
// with nothing taken back; not landed, and the words go back; the board out of
// reach, and nothing happens until it can be asked
const crossAsking = new Set<string>();
async function crossOp(op: PhoneSendOp){
  if (op.state === "failed"){ takeBack(op); return; }
  if (op.state !== "unsure" || crossAsking.has(op.id)) return;
  crossAsking.add(op.id);
  let said;
  try { said = await askReceipt(op.id); } finally { crossAsking.delete(op.id); }
  if (!said || !ops.includes(op)) return;
  if (said.status === "applied") applyOp(op, { ...(said.result || {}), replayed: true });
  else if (said.status === "unknown" && Date.now() - op.ts < OP_CERTAIN_MS) takeBack(op);
}
function sentMarkAct(el: Partial<CardParts>, id: string, act: string){
  // the arrow and the cross of a send that is waiting on its files are the files' own
  if (outboxAct(id, act, { back: takeBackFiles })) return;
  const op = ops.find(o => o.id === id) as PhoneSendOp | undefined;
  if (!op) return;
  if (act === "retry") resendOp(op);
  else if (act === "cross") crossOp(op);
  else if (act === "report" && op.refused) openReport(sentRefusedReport(op.why));
}
// a new answer that waited for a merge of the waiting bubbles is shown by
// drawing the reading this page already holds, since the board has nothing
// newer to say
turnAgain = () => { if (lastState) apply(lastState); };

// ---- sending, closing, parking, naming ------------------------------------------
// what the cross on the card does, and what the key that stands for it does: the
// card is closed and the next one still open takes the screen, so the screen is
// never left holding a card that has just gone. the card and its ticket in the
// list leave together on the press, and the board is told after (closeCardNow,
// card-logic.js)
function closeCard(id: string){
  return closeCardNow(id, card => fetch(closeCardUrl(card), { method: "POST" }));
}
function undone(id: string){
  fetch("/done?box=" + encodeURIComponent(id) + "&v=0", { method: "POST" }).then(() => poll()).catch(() => {});
}
// Enter and the card's send arrow each send and stay on their first press.
// Their separate second presses inside this window move after confirmation.
let autoNext: number | null = null;
const AUTONEXT_MS = 0;   // the desktop's number; a quiet time after a send before moving on
const ENTER_AGAIN_MS = 700;
let phoneEnterAgain: EnterIntent | null = null;   // transient by design; a reload never revives a move
function phoneEnterViewKey(id: string){
  const anchor: PhoneAnchor | null | undefined = lastState && lastState.boxes.find(b => b.id === id);
  return [id, activeProject, curView(), anchor && anchor.ws ? anchor.ws : ""].join("|");
}
function clearPhoneEnterAgain(intent = phoneEnterAgain){
  if (!intent) return;
  clearTimeout(intent.timer);
  intent.active = false;
  intent.op.advance = false;
  if (phoneEnterAgain === intent) phoneEnterAgain = null;
  if (intent.source === "arrow") els[intent.id]?.tick();
}
function phoneArrowAgainFor(id: string){
  return !!(phoneEnterAgain?.active && !phoneEnterAgain.advance &&
    phoneEnterAgain.source === "arrow" && phoneEnterAgain.id === id &&
    phoneEnterViewKey(id) === phoneEnterAgain.view && Date.now() <= phoneEnterAgain.deadline);
}
function cancelAutoNext(){
  clearTimeout(autoNext); autoNext = null;
  clearPhoneEnterAgain();
  for (const op of ops) if (op.kind === "send") op.advance = false;
}
function schedulePhoneAdvance(op: PhoneSendOp, intent: EnterIntent | null = null){
  clearTimeout(autoNext);
  autoNext = setTimeout(() => {
    autoNext = null;
    let opens = false;
    if (intent){
      const valid = intent.active && phoneEnterAgain === intent && intent.advance &&
        phoneEnterViewKey(op.box) === intent.view;
      opens = intent.opens;
      clearPhoneEnterAgain(intent);
      if (!valid) return;
    }
    if (opens) phoneOpenDrawer(op.box);
    else phoneAdvance(op.box);
  }, AUTONEXT_MS);
}
// the move a double Enter's second press makes: the card list comes out on
// Doing, the card just answered lifted in it, and the caret lets go as the
// list's other ways in let it go. the card is still the one on screen, and a
// send the board refused never gets here
function phoneOpenDrawer(id: string){
  if (selectedId !== id) return;
  if (curView() !== "todo"){
    setTicketViewOf(activeProject, "todo");
    chooseTicketNames("todo");
    paintViewTabs();
    if (lastState) renderTickets(lastState);
  }
  openDrawer();
}
// the move control+shift+enter makes at once, and the send arrow's second press
// makes: to the card that most recently started waiting, in the card's own workspace. a
// caret in the row goes on into the next card's row, as a step carries it:
// the box it was in is hidden with its card, and on a phone the keyboard
// would go down with it
function phoneAdvance(id: string | null){
  if (selectedId !== id) return;
  const typing = !!els[id!]?.field.focused();
  const next = jumpNextYellow(id, null, navigationPool(lastState!, id, true));
  if (typing && next && els[next]) focusBoxAtEnd(els[next]);
}
function armPhoneEnterAgain(id: string, op: PhoneSendOp, source = "enter"){
  cancelAutoNext();
  const intent: EnterIntent = {
    id, op, source, view: phoneEnterViewKey(id), deadline: Date.now() + ENTER_AGAIN_MS,
    delivered: false, advance: false, opens: false, active: true, timer: null,
  };
  intent.timer = setTimeout(() => {
    if (phoneEnterAgain === intent && !intent.advance) clearPhoneEnterAgain(intent);
  }, ENTER_AGAIN_MS);
  phoneEnterAgain = intent;
  if (source === "arrow") els[id]?.tick();
}
function askPhoneEnterAdvance(id: string, source = "enter", opens = false){
  const intent = phoneEnterAgain;
  if (!intent || !intent.active || intent.source !== source || intent.id !== id || phoneEnterViewKey(id) !== intent.view) return false;
  if (intent.advance) return true;
  if (Date.now() > intent.deadline) return false;
  intent.advance = true;
  intent.opens = opens;
  intent.op.advance = true;
  clearTimeout(intent.timer);
  if (source === "arrow") els[id]?.tick();
  if (intent.delivered) schedulePhoneAdvance(intent.op, intent);
  return true;
}
// the second press a send arms, counted from its first press: the send's own operation, which a
// send that waits for the last spoken words has from the press too. a second press the window
// closed on is not armed again then
function phoneAgainOn(id: string, source: string, op: PhoneSendOp, now = false){
  armPhoneEnterAgain(id, op, source);
  if (now) askPhoneEnterAdvance(id, source);
}
function composerArrow(id: string){
  if (phoneArrowAgainFor(id) && askPhoneEnterAdvance(id, "arrow")) return;
  const el = els[id];
  if (!el?.ta.value.trim() && !traySendable(el) && !speechHeard(id)) return;
  const op = doSend(id, { advance: false });
  if (op) phoneAgainOn(id, "arrow", op);
}
// ---- the caret stays in the box through a send ----------------------------------------
// a send keeps the keyboard up. the arrow and the bare row refuse the mouse press that
// would take the caret (makeBox), and past that the box takes the caret straight back
// when it loses it in the three seconds after a send's press: to the arrow, to the rest
// of the card's foot or to nothing, with no finger put down on the page since the press,
// no Escape, Tab or shortcut key pressed, and the page in front. the phone's own records
// showed both ways the keyboard went: the caret jumping to the arrow at the press, and
// the box let go of with nothing focused a moment after the send, while a reading of the
// board was being drawn, with the on-screen keyboard and a paired one alike. the caret
// is put back in the focusout and not the blur: the phone is told of a blur just after
// the blur event, so a focus inside it would leave the phone believing the box let go,
// while by the focusout it has only been told it will be, and a focus then takes that
// back before the keyboard is touched. the page's own letting go (letGo) is never undone,
// and a keyboard that goes down soon after a hand-back all the same (its own key, or a
// swipe down) lets the box go too, so no caret is left in a box with no keyboard
const KEEP_CARET_MS = 3000;     // how long after a send's press a lost caret is handed back
const BACK_LOST_MS = 1500;      // a keyboard down this soon after a hand-back went down all the same
const BACKS_PER_SEND = 3;       // a box let go of more often than this in one send is let go
const PRESS_SEND_MS = 2000;     // a send this soon after a press of the arrow, the row or Enter is that press's
let keepCaret: { box: string; at: number; backs: number } | null = null;
let sendPress: { box: string; via: string; at: number; held: Element | null; refused?: boolean } | null = null;
let lastBack: { box: string; at: number; kb: boolean } | null = null;
let letGoing: Element | null = null, letGoWhy = "", handingBack = false;
let pageTouchAt = -1e9;
let sendAt: number | null = null;      // the last send's press, or the send itself (the input trail's sm)
let readingAt: number | null = null;   // when a reading of the board was last drawn (its rm)
// a press of the arrow or the bare row, or an Enter that sends, with the caret in the box
function sendPressed(id: string, via: string, ta: HTMLTextAreaElement){
  const now = performance.now();
  sendPress = { box: id, via, at: now, held: document.activeElement };
  sendAt = now;
  if (ComposeFormat.focused(ta)) keepCaret = { box: id, at: now, backs: 0 };
}
function sendPressRefused(id: string, refused: boolean){
  if (sendPress && sendPress.box === id) sendPress.refused = refused;
}
// a send: its record in the input trail, and the box's hand-back counted from it
function sendNoted(id: string, el: CardParts){
  const now = performance.now();
  const press = sendPress && sendPress.box === id && now - sendPress.at < PRESS_SEND_MS ? sendPress : null;
  sendPress = null;
  sendAt = now;
  trailPhone("send", press ? press.via : "other", press ? press.held : undefined, document.activeElement, press?.refused);
  if (ComposeFormat.focused(el.ta)) keepCaret = { box: id, at: now, backs: 0 };
}
// the page's own letting go of a field, which the hand-back leaves alone. why names the
// call that lets go, which the input trail reads for the blur's record (letGoCaller),
// so a blur made through here says which of the page's calls made it and not "letGo"
function letGo(el: Element | null, why: string){
  if (!el || typeof (el as HTMLElement).blur !== "function") return;
  letGoing = el; letGoWhy = why;
  try { (el as HTMLElement).blur(); } finally { letGoing = null; letGoWhy = ""; }
}
function letGoCaller(){ return letGoWhy; }
function handBack(id: string, e: FocusEvent){
  const el = els[id], keep = keepCaret;
  if (!el || !keep || keep.box !== id || handingBack) return;
  const box = e.target as HTMLElement;
  if (box !== el.field.focusEl() || box === letGoing || !box.isConnected) return;
  const now = performance.now();
  if (now - keep.at > KEEP_CARET_MS || keep.backs >= BACKS_PER_SEND) return;
  if (document.hidden || !document.hasFocus()) return;
  // a caret going into another field, or anywhere off the card's foot, was sent there
  const to = e.relatedTarget as HTMLElement | null;
  if (to && (!el.pendwrap.contains(to) || to.isContentEditable || to.matches("textarea, input, select"))) return;
  keep.backs++;
  handingBack = true;
  try { box.focus({ preventScroll: true }); } finally { handingBack = false; }
  if (document.activeElement !== box) return;
  lastBack = { box: id, at: now, kb: !!appliedSoftKeyboard };
  trailPhone("back", "done", to, now - keep.at, lastBack.kb);
}
// the on-screen keyboard went down soon after a hand-back with no touch since: the phone
// ended the typing itself, and the box lets the caret go with it
function backLost(){
  const back = lastBack;
  lastBack = null;
  if (!back || !back.kb || performance.now() - back.at > BACK_LOST_MS || pageTouchAt > back.at) return;
  const el = els[back.box];
  if (!el || !el.field.focused()) return;
  trailPhone("back", "lost", null, performance.now() - back.at);
  letGo(el.field.focusEl(), "backLost");
}
// a finger on the page, a key that does something other than type, or the page put
// away ends the hand-back; a press of the arrow or the row opens it again after this
document.addEventListener("pointerdown", () => { keepCaret = null; pageTouchAt = performance.now(); },
  { capture: true, passive: true });
addEventListener("keydown", e => {
  if (e.isTrusted && (e.key === "Escape" || e.key === "Tab" || e.ctrlKey || e.metaKey || e.altKey)) keepCaret = null;
}, true);
document.addEventListener("visibilitychange", () => { if (document.hidden) keepCaret = lastBack = null; });
// ---- what the phone has asked the board and not yet heard back on -----------------
// the phone is a room and a radio away from the board. a tap has to show
// something now, and the words have to land once, whatever the radio does to
// the reply. so every send and every new card is an operation: an id minted
// here before the first try, kept in this phone's storage until the board has
// confirmed it, and sent again under the same id until it has. the board keeps
// the result beside the effect, so a retry after a lost reply is answered from
// the receipt and the message never lands twice. one card's sends go one at a
// time, in the order they were typed; a card being made is one card however many
// times the plus is pressed while it is on its way. the rows below are drawn
// from this store, so a card shows its unsent messages whether or not it is
// the one on screen, and a reload draws them again and sends them on.
const OPS_KEY = "pendops";
// operations kept at once, pending, unsure and not-sent together. past this
// the phone refuses to mint another rather than forget one, since every kept
// operation is words the board has not confirmed; the words of a refused send
// stay in the typing row and the card says why
const OPS_MAX = 50;
// the line a refused send says (flagNote): the notice over the row of buttons
const SEND_HELD = "send held: fifty messages are still unconfirmed on this phone; wait for the board, or take some back";
// how long a send is resent on its own, counted from the press or from the
// last time the arrow sent it again: 15 minutes, so a message never reaches the
// board long after it was meant. well under the two days the board promises to
// keep a receipt, so every retry still finds its receipt and lands at most
// once. past this the operation is unsure: nothing more is sent, the row wears
// the red mark with its arrow and cross, the words stay on the card, and every
// reading asks the board for its receipt. OP_TRY_MS and OP_CERTAIN_MS, one
// try's deadline and how long "unknown" proves the words never landed, are
// shared with the desktop in card-logic.js
const OP_GIVE_UP_MS = 15 * 60 * 1000;
const OP_ASK_MAX = 32;                       // receipts one reading may ask after, the board's own cap
// a new card is kept and sent again the way a message is (OP_GIVE_UP_MS): the card is on screen from
// the press, so the reader never has to be asked to wait or moved on from. one the reader left empty
// before the board answered is dropped on the device (dropCreate) and never kept
// pending: being sent and resent. unsure: no more sends, the outcome unknown,
// kept and asked about. failed: the board refused it or has no receipt inside
// the window where that proves it never landed
const OP_STATES = new Set(["pending", "unsure", "failed"]);
let ops: PhoneOp[] = [];                                // in the order they were asked
const createDiagnostics = new Map<string, CreateDiagnostic>();         // transient timing tokens; never persisted
const opSleepers = new Set<() => void>();                // the retry sleeps a wake ends early
const opWorkers: Record<string, Promise<void> | undefined> = {};                        // lane -> the loop working that lane's operations
let opsStarted = false;                      // the loops start after the first reading, which reconciles first

function loadOps(){
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(OPS_KEY) || "[]");
    ops = Array.isArray(kept) ? kept.filter(o => o && typeof o.id === "string" &&
      (o.kind === "send" || o.kind === "create") && OP_STATES.has(o.state)).slice(-OPS_MAX) : [];
  } catch (e) { ops = []; }
  let renamed = false;
  for (const op of ops){
    op.fresh = false; op.advance = false;   // a reload never steals the card after an old receipt arrives
    // a create kept by an earlier page names its project as owner: it is kept as project, once
    const earlier = op as unknown as Record<string, unknown>;
    if (op.kind === "create" && typeof earlier["owner"] === "string" && earlier["project"] === undefined){
      earlier["project"] = earlier["owner"];
      delete earlier["owner"];
      renamed = true;
    }
    // a send made at the press while speech to text still had the last words to bring: the listening
    // is gone with the page, so it goes with the words it holds, the faint ones included (and no
    // words of its own are coming any more)
    if (op.kind === "send"){ delete op.hold; delete op.coming; }
    // only the board can call a send not sent. a record marked failed for any
    // other reason, a horizon or a full store under an earlier page, is a send
    // whose outcome is unknown, and an absent receipt does not prove it never
    // landed: it is kept as unsure and asked about
    if (op.state === "failed" && op.by !== "board"){ op.state = "unsure"; op.why = "not confirmed by the board"; }
    // a tap on a button of the Stopped box still on its way: its buttons stand pressed and off until the board has it
    const pick = op.state === "failed" ? "" : stepPick(op);
    if (pick && op.kind === "send" && op.via && op.via !== "dictation") stepPickSet(op.box, pick, op.via);
  }
  if (renamed) saveOps();
  // what was typed on a card not made yet is kept only for the cards still to be made
  standForget("*", new Set(ops.filter(o => o.kind === "create").map(o => standId(o.id))));
}
function saveOps(){
  try { localStorage.setItem(OPS_KEY, JSON.stringify(ops.map(({ fresh, advance, ...op }) => op))); } catch (e) {}
}
// null when the store is full: the caller keeps the words where they are and
// says so. nothing kept is ever dropped to make room, because every kept
// operation is words the board has not confirmed, and forgetting one would be
// forgetting whether it was sent
function mintOp<K extends PhoneOp["kind"]>(kind: K, fields: PhoneOpFields<K>){
  if (ops.length >= OPS_MAX) return null;
  const op = { id: newOpId(), kind, ts: Date.now(), tries: 0, waiting: false, asked: 0, state: "pending", ...fields } as PhoneOpOf<K>;
  ops.push(op);
  saveOps();
  return op;
}
// each new card has a lane of its own: one that is slow to be made never holds another back
function laneOf(op: PhoneOp){ return op.kind === "create" ? "create:" + op.id : "send:" + op.box; }
// the step a send answers, when it is a tap on a button of the Stopped box (via allow or another with a step),
// else "". the one place that decides it, for the route a try posts to and for what a refusal or a take back lets go
function stepPick(op: PhoneOp){
  return op.kind === "send" && (op.via === "allow" || op.via === "another") && typeof op.step === "string" && op.step ? op.step : "";
}
// the new card a stand-in id stands for, while the board has not made it
function createOf(stand: string){ return ops.find(o => o.kind === "create" && standId(o.id) === stand) as PhoneOpOf<"create"> | undefined; }
function localSends(box: string){ return ops.filter(o => o.kind === "send" && o.box === box) as PhoneSendOp[]; }
// what a reading asks the board about: the pending and unsure operations least
// recently asked, within the board's cap for one reading. the store can hold
// more than one reading may ask after, so the turn goes round: whatever was
// asked about last time goes to the back, and every kept operation is asked
// about within a couple of readings, never starved by the same first batch
function askIds(){
  const askable = ops.filter(o => o.state === "pending" || o.state === "unsure")
    .sort((a, b) => (a.asked || 0) - (b.asked || 0));
  const chosen = askable.slice(0, OP_ASK_MAX);
  const now = Date.now();
  for (const op of chosen) op.asked = now;
  return chosen.map(o => o.id);
}
function retrySleep(ms: number){
  return new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); opSleepers.delete(done); resolve(); };
    const timer = setTimeout(done, ms);
    opSleepers.add(done);
  });
}
// a resume, a tap on the plus, the board answering again: every sleeping retry
// wakes and every lane with something pending is worked
function wakeOps(){
  for (const done of [...opSleepers]) done();
  for (const op of ops) if (op.state === "pending") runOps(laneOf(op));
}
function runOps(lane: string){
  if (opWorkers[lane]) return;
  // a loop that never waits (every operation it finds stopped on the spot, as
  // after a reload) has run its finally before the line under it, so it is
  // kept only while it is still running: kept once ended, it would hold its
  // card for the life of the page, with the arrow and every later send on it
  // making no request
  let ended = false;
  const worker = (async () => {
    try {
      for (;;){
        const op = ops.find(o => o.state === "pending" && laneOf(o) === lane);
        if (!op) return;
        // a send drawn at the press and still waiting for its last words stops the lane: the sends
        // behind it wait for it, in the order they were pressed, and the words coming calls runOps
        if (op.kind === "send" && (op.hold || op.waitFiles)) return;
        // a send for a card the board has not made waits for it: its box is the stand-in's until the answer
        if (op.kind === "send" && isStandIn(op.box) && createOf(op.box)) return;
        // a card left empty before the board answered is never asked for again: the board's receipt says
        // whether the request already out made it (reconcileOps), and a card it made is discarded then
        if (op.kind === "create" && op.drop) return;
        if (Date.now() - (op.since || op.ts) > OP_GIVE_UP_MS){ markUnsure(op, "no answer from the board for 15 minutes"); continue; }
        if (await tryOp(op) === "retry"){
          op.waiting = true;
          drawOpState(op);
          await retrySleep(backoffMs(op.tries));
        }
      }
    } finally { ended = true; delete opWorkers[lane]; }
  })();
  if (!ended) opWorkers[lane] = worker;
}
// one try. done means the operation is settled either way; retry means the
// board could not be reached or was busy, which says nothing about whether
// the words landed, and the same id asked again is safe either way
async function tryOp(op: PhoneOp){
  if (op.state !== "pending") return "done";
  op.tries++;
  if (op.kind === "create") op.tried = Date.now();
  drawOpState(op);
  const url = op.kind === "send"
    ? "/send?box=" + encodeURIComponent(op.box) + "&op=" + encodeURIComponent(op.id) + (op.via === "dictation" ? "&via=dictation" + sentFromQuery(op.viaFrom) : "")
      // a tap on a button of the Stopped box says which, and the step it answers, on every try
      + (stepPick(op) ? "&via=" + op.via + "&step=" + encodeURIComponent(op.step!) : "")
      // a card put in Done, Docked or Deferred while the send waited for its last words stays there
      + (op.stay ? "&stay=1" : "")
      // the Mac's narrow window shows this page: the board says the message came from there (the phone's own
      // door ignores it)
      + (macHost ? "&device=mac-narrow" : "")
    : "/create?project=" + encodeURIComponent(op.project) + "&op=" + encodeURIComponent(op.id) + "&src=" + encodeURIComponent(createSource(op));
  let r;
  const trace = tracePhone("begin", "request", { route: op.kind === "send" ? "/send" : "/create", box: op.box, op: op.id });
  try {
    r = await fetch(url, { method: "POST", body: op.kind === "send" ? op.text : "", signal: AbortSignal.timeout(OP_TRY_MS) });
  } catch (e) {
    endPhoneTrace(trace, { op: op.id, outcome: "retry" });
    return "retry";
  }
  if (op.state !== "pending"){
    endPhoneTrace(trace, { op: op.id, status: r.status }, r);
    return "done";   // a reading reconciled it while this try was out
  }
  if (r.ok){
    let result = null;
    try { result = await r.json(); } catch (e) {}
    if (!result || !result.ok){
      endPhoneTrace(trace, { op: op.id, status: r.status, outcome: "retry" }, r);
      return "retry";   // it landed and the answer was lost on the way: the retry is answered from the receipt
    }
    endPhoneTrace(trace, { op: op.id, status: r.status }, r);
    applyOp(op, result);
    return "done";
  }
  if (r.status === 400 || r.status === 409 || r.status === 413){
    let why = "";
    try { why = (await r.json()).error || ""; } catch (e) {}
    endPhoneTrace(trace, { op: op.id, status: r.status }, r);
    op.refused = true;
    failOp(op, why || ("refused " + r.status), "board");
    return "done";
  }
  endPhoneTrace(trace, { op: op.id, status: r.status, outcome: "retry" }, r);
  return "retry";
}
// the board's receipts, asked after with every reading. a pending or unsure
// operation the board has applied is landed here, however long ago its reply
// was lost. an unsure operation the board has no receipt of is not sent, inside
// the window where that proves it never landed; past that window it stays
// unsure, since the board cannot tell a message that never came from one
// whose receipt has aged out, and neither can the phone. a pending one the
// board has no receipt of is left to its loop to send again. a new card left empty before the board
// answered is never sent again: asked about by a reading that went out once its last try is surely
// over (CREATE_SETTLED_MS), "unknown" proves the board never made it, and nothing is left of it
const CREATE_SETTLED_MS = 30 * 1000;
function reconcileOps(answer: Record<string, OpStatus> | null, asked = Date.now()){
  for (const [id, said] of Object.entries(answer || {})){
    const op = ops.find(o => o.id === id && (o.state === "pending" || o.state === "unsure"));
    if (!op || !said) continue;
    if (said.status === "applied"){ applyOp(op, { ...(said.result || {}), replayed: true }); continue; }
    if (said.status === "unknown" && op.kind === "create" && op.drop && asked - (op.tried || op.ts) > CREATE_SETTLED_MS){
      ops = ops.filter(o => o !== op);
      saveOps();
      continue;
    }
    if (said.status === "unknown" && op.state === "unsure" && Date.now() - op.ts < OP_CERTAIN_MS){
      failOp(op, "the board has no record of it", "board");
    }
  }
}
function applyOp(op: PhoneOp, result: OpResult){
  if (op.state !== "pending" && op.state !== "unsure") {
    if (op.kind === "create") createDiagnostics.delete(op.id);
    return;
  }
  const diagnostic = op.kind === "create" ? createDiagnostics.get(op.id) : null;
  if (diagnostic) diagnostic.box = result.id;
  if (diagnostic?.response){
    endPhoneTrace(diagnostic.response, { stage: "create-response", op: op.id,
      box: result.id, outcome: "applied" });
    diagnostic.response = null;
  }
  if (diagnostic) diagnostic.insertion = tracePhone("begin", "stage",
    { stage: "card-insertion", op: op.id, box: result.id });
  tracePhone("note", "operation", { op: op.id, box: op.box || result.id, outcome: "applied" });
  op.state = "applied";
  ops = ops.filter(o => o !== op);
  saveOps();
  try {
    if (op.kind === "send"){
      sendHoldDone(op.box, op.id, true);   // the grey stays until a reading asked for after this
      landSend(op, result);
    } else landCreate(op, result);
    // A concurrent poll can have inserted the card before this response lands.
    // In that case makeBox did not see the transient record; close insertion
    // honestly at the already-present card, then begin readiness at this point.
    if (diagnostic?.insertion){
      endPhoneTrace(diagnostic.insertion, { stage: "card-insertion", op: op.id,
        box: result.id, present: !!els[result.id!]?.box.isConnected,
        editor: !!els[result.id!]?.field, editorReady: !!els[result.id!]?.field &&
          (!els[result.id!].field.formatted() || !!els[result.id!].field.view) });
      diagnostic.insertion = null;
      diagnostic.selected = tracePhone("begin", "stage", { stage: "selected-ready", op: op.id, box: result.id });
    }
    if (diagnostic?.selected){
      endPhoneTrace(diagnostic.selected, { stage: "selected-ready",
        op: op.id, box: result.id, ...phoneTraceState() });
      diagnostic.selected = null;
    }
  } finally {
    // The server operation is already removed above. Rendering may still throw;
    // its diagnostic record must never outlive that dead operation.
    if (diagnostic?.insertion) endPhoneTrace(diagnostic.insertion,
      { stage: "card-insertion", op: op.id, box: result.id, ...phoneTraceState() });
    if (diagnostic?.selected) endPhoneTrace(diagnostic.selected,
      { stage: "selected-ready", op: op.id, box: result.id, ...phoneTraceState() });
    if (diagnostic) createDiagnostics.delete(op.id);
  }
  if (result.rev != null && lastRev != null && result.rev !== lastRev) poll();   // the board moved: read it now rather than a tick later
}
// nothing more is sent for this operation and nothing is decided: the words
// stay on the card, the readings keep asking the board about it, and it is
// settled only by a receipt or by the person's own hand
function markUnsure(op: PhoneOp, why: string){
  if (op.state !== "pending") return;
  const diagnostic = op.kind === "create" ? createDiagnostics.get(op.id) : null;
  if (diagnostic?.response) endPhoneTrace(diagnostic.response, { stage: "create-response", op: op.id, outcome: "unsure" });
  if (diagnostic) createDiagnostics.delete(op.id);
  tracePhone("note", "operation", { op: op.id, box: op.box, outcome: "unsure" });
  if (phoneEnterAgain && phoneEnterAgain.op === op) clearPhoneEnterAgain(phoneEnterAgain);
  op.advance = false;
  op.state = "unsure"; op.why = why; op.waiting = false;
  if (op.kind === "create"){
    letGoTitleCatch();
    drawCreatePending();
    standRedraw(op);
    drawerNote("Could not confirm the card was made; it will show here if it was");
  } else {
    sendHoldDone(op.box, op.id, false);   // no longer tried: the card is back as the board has it
    const el = els[op.box];
    if (el) drawSent(el, op.box);
  }
  saveOps();
}
// by says who decided: "board" for a refusal the board itself gave, or for an
// absent receipt inside the window where that proves the words never landed.
// only those stay not-sent across a reload; anything else is an unknown outcome
function failOp(op: PhoneOp, why: string, by?: string){
  if (op.state !== "pending" && op.state !== "unsure") return;
  const diagnostic = op.kind === "create" ? createDiagnostics.get(op.id) : null;
  if (diagnostic?.response) endPhoneTrace(diagnostic.response, { stage: "create-response", op: op.id, outcome: "failed" });
  if (diagnostic) createDiagnostics.delete(op.id);
  tracePhone("note", "operation", { op: op.id, box: op.box, outcome: "failed" });
  if (phoneEnterAgain && phoneEnterAgain.op === op) clearPhoneEnterAgain(phoneEnterAgain);
  op.advance = false;
  op.state = "failed"; op.why = why; op.by = by || "phone";
  if (op.kind === "create"){
    letGoTitleCatch();
    // one left empty that the board turned down is simply gone: it is not drawn or spoken of again
    if (op.drop){ ops = ops.filter(o => o !== op); saveOps(); return; }
    // the card stays on screen with its ticket marked as not through (the red arrow asks again)
    drawCreatePending();
    standRedraw(op);
    // one the board turned down carries "Report to developer".
    drawerNote("The card could not be made: " + why,
      op.refused ? { step: "card: the board turned it down", reason: "The card could not be made: " + why, error: why } : null);
  } else {
    sendHoldDone(op.box, op.id, false);   // refused: the card is yellow again at once
    // a button of the Stopped box the board turned down is not answered: its buttons are live again
    const pick = op.refused ? stepPick(op) : "";
    if (pick) stepPickClear(op.box, pick);
    const el = els[op.box];
    // the board's no is final: it will never count the message, so the box's line goes back now. a
    // message the board has no record of may still be sent again, and waits for the cross
    if (op.refused) composeBack(op.box, el, op);
    if (el) drawSent(el, op.box);
  }
  saveOps();
}
// a confirmed send: the message moves from this phone's own to the confirmed
// ones, exactly the list the board's next reading would draw, so that reading
// finds it there and adds nothing. the message keeps its place in the panel and
// only its line goes. sendGuard is the moment it landed: a reading asked
// before it knows nothing of it and may not take it away
function landSend(op: PhoneSendOp, result: OpResult){
  const el = ensureCard(op.box);
  if (!el) return;
  if (op.followView?.()) renderTickets(lastState!);
  // saved by the board now: sent, which reads Delivered, until a reading says
  // more. it keeps its operation id, so the reading that brings the words as
  // saved, which can differ from the typed ones (_curse_free), finds it in the
  // bubble it flew into (sentGroups). a reading that already brought it under
  // that id (sentOf) has it where the board has it, and it is not added again
  if (!el.sentItems.some(m => m.op === op.id))
    el.sentItems = [...el.sentItems, { text: op.text, ...(typeof op.saved === "string" ? { saved: op.saved } : {}),
      op: op.id, stage: "sent", ...(op.refs ? { refs: op.refs } : {}), ...(op.via === "dictation" ? { via: op.via, ...opPlace(op) } : {}) }];
  drawSent(el, op.box);
  sentCursesRead();   // the next send's saved words, on the board's list as it is now
  el.sendGuard = Date.now();
  if (op.reopen) undone(op.box);   // the message is in; the flip rides behind it
  const enterIntent = phoneEnterAgain && phoneEnterAgain.op === op ? phoneEnterAgain : null;
  if (enterIntent) enterIntent.delivered = true;
  if (op.advance && selectedId === op.box){
    schedulePhoneAdvance(op, enterIntent);
  }
}
// the card a new card's operation stands for on screen, from the press until the board has made it: a
// record of the page's own under the stand-in's id (standRecord, card-logic.js), the same object
// every reading, so the card and its ticket never change hands under the reader
const standBoxes = new Map<string, PhoneBox>();
function standBox(op: PhoneOpOf<"create">){
  let rec = standBoxes.get(op.id);
  if (!rec){ rec = standRecord(op.project, op.id, op.ts); standBoxes.set(op.id, rec); }
  rec.standIn = op.state === "pending" ? "pending" : "failed";
  return rec;
}
// the cards the board is making, in the reading's list after the last card of their project's
// open section, as the board will place a new card: a new array, so the readings held are not changed
function withStands(boxes: PhoneBox[]){
  const waiting = ops.filter(o => o.kind === "create" && !o.drop) as PhoneOpOf<"create">[];
  if (!waiting.length) return boxes;
  const out = boxes.slice(), have = new Set(boxes.map(b => b.id));
  for (const op of waiting){
    const rec = standBox(op);
    if (have.has(rec.id)) continue;
    let at = -1;
    out.forEach((b, i) => { if (b.bucket === "meta" && b.project === op.project) at = i; });
    out.splice(at + 1, 0, rec);
  }
  return out;
}
// a stand-in's mark is drawn again: its ticket, and the list's rows
function standRedraw(op: PhoneOpOf<"create">){
  standBox(op);
  if (lastState) renderTickets(lastState);
}
// the name typed in a card the board has not made yet is on its ticket, as the board's own title will be
function standNamed(stand: string, name: string){
  const op = createOf(stand), rec = op && standBoxes.get(op.id);
  if (!rec || rec.title === name) return;
  rec.title = name;
  if (lastState) renderTickets(lastState);
}
// the reader left the card with nothing in it before the board had made it (handMadeLeave asks the
// board to discard, and the gate hands it here): it is dropped on this device and never asked for
// again. a request already out may still have reached the board, so the operation stays, marked,
// and is settled by the board's receipt (reconcileOps): a card the board made is discarded then, and
// one it never made is let go. the card is never shown again. one never sent, or turned down by the
// board, is surely not on the board and is only removed
function dropCreate(stand: string){
  const op = createOf(stand);
  if (!op) return;
  handMade.delete(stand);
  standForget(stand);
  if (op.tries > 0 && op.state !== "failed"){ op.drop = true; }
  else ops = ops.filter(o => o !== op);
  saveOps();
  letGoTitleCatch();
  drawCreatePending();
  // not inside the pass that asked: the card leaves on the next turn
  setTimeout(() => {
    standBoxes.delete(op.id);
    if (selectedId === stand) deselect();
    if (pendingFocus === stand) pendingFocus = null;
    if (lastState){ lastState.boxes = lastState.boxes.filter(b => b.id !== stand); apply(lastState); }
  }, 0);
}
// a confirmed new card: the stand-in the page drew at the press is made the board's in the same card
// and the same ticket, with nothing in it lost (landStand), or, for a card the page does not hold
// (asked for before a reload, or no reading yet), drawn from the answer, which carries the card,
// rather than from a reading a tick later. one this page asked for is named now; one asked for before
// a reload or a sleep is shown and left named as it is
function landCreate(op: PhoneOp, result: OpResult){
  drawCreatePending();
  const stand = standId(op.id), rec = standBoxes.get(op.id);
  standBoxes.delete(op.id);
  if (!result.id){ letGoTitleCatch(); if (rec) landStandGone(stand); return; }
  if (Number.isSafeInteger(result.rev)){
    createRevFloor = createRevFloor == null ? result.rev! : Math.max(createRevFloor, result.rev!);
  }
  // the card was left empty before the board made it: it is discarded now and was never shown. it is
  // asked for as every card left empty is (handMadeLeave), so a discard that does not get through is
  // asked again at the next move
  if (op.kind === "create" && op.drop){
    handMadeNote(result.id);
    handMadeMoved();
    return;
  }
  if (rec) landStand(op, rec, result);
  else landFresh(op, result);
  if (lastState && lastState.boxes.some(b => b.id === result.id)) apply(lastState);
  handMadeMoved();
}
function landStandGone(stand: string){
  standForget(stand);
  handMade.delete(stand);
  if (lastState){ lastState.boxes = lastState.boxes.filter(b => b.id !== stand); apply(lastState); }
}
function landFresh(op: PhoneOp, result: OpResult){
  handMadeNote(result.id!);   // left with nothing typed, it is removed (handMadeLeave)
  if (result.card && lastState && !lastState.boxes.some(b => b.id === result.card!.id)){
    let at = -1;
    lastState.boxes.forEach((b, i) => { if (b.bucket === "meta" && b.project === result.card!.project) at = i; });
    // a new list, never the old one changed in place: what is kept for a list is kept against it
    lastState.boxes = [...lastState.boxes.slice(0, at + 1), result.card, ...lastState.boxes.slice(at + 1)];
  }
  if (op.fresh){ pendingFocus = result.id!; closeDrawer(); }
  else if (!globalThis.macPhoneInactive) { selectedId = result.id!; localStorage.setItem("selbox", result.id!); }
}
// the stand-in becomes the board's card where it stands: the record takes what the board made (its
// id, its place, whatever it set), the card and its ticket are renamed, the words typed, the name
// typed and the messages waiting for it go with it
function landStand(op: PhoneOp, rec: PhoneBox, result: OpResult){
  const stand = rec.id, real = result.id!;
  const name = standKept(stand).name;
  const typed = handMade.get(stand);
  handMade.delete(stand);
  handMadeNote(real);
  if (typed) handMadeTyped(real);
  const later = standLanded(stand, real);
  // a reading that came before the answer already brought the board's own copy: the stand-in is the card,
  // and a file put in the copy goes on in it (trayCarry)
  if (els[real] && els[real] !== els[stand]){
    if (els[stand]) trayCarry(els[real], els[stand]);
    dropCard(real, true);
  }
  if (lastState) lastState.boxes = lastState.boxes.filter(b => b === rec || b.id !== real);
  Object.assign(rec, result.card || {}, { id: real });
  delete rec.standIn;
  if (name) rec.title = name;
  const el = els[stand];
  if (el){
    els[real] = el; delete els[stand];
    el.box.id = "box-" + real;
    if (editorsWorn.delete(stand)) editorsWorn.add(real);
    if (el.trayItems.length) el.trayCard = real;   // a send held for its files goes to the board's card
  }
  for (const pane of document.querySelectorAll(".tikpane")){
    const kept = phonePanes.get(pane), part = kept?.rows.get(stand);
    if (kept && part){ kept.rows.delete(stand); kept.rows.set(real, part); part.row.dataset.id = real; }
  }
  if (selectedId === stand){ selectedId = real; localStorage.setItem("selbox", real); }
  if (shownId === stand) shownId = real;
  if (pendingFocus === stand) pendingFocus = real;
  for (const k of Object.keys(lastSel)) if (lastSel[k] === stand) lastSel[k] = real;
  if (selectedId === real) keepLastCard(rec.project, real);
  // what was typed to a card not made yet goes up now, in the order it was typed
  const lanes = new Set<string>();
  for (const o of ops) if (o.kind === "send" && o.box === stand){
    o.box = real;
    lanes.add(laneOf(o));
    sendHoldPress(real, o.id);
  }
  saveOps();
  for (const lane of lanes) runOps(lane);
  // a Done, a pin or a flag pressed while the card was on its way is done to it now
  standReplay(real, later);
}
// the words of a message the board refused, or could not be reached for, go
// back in the typing row; after what is already there, never over it
function takeBack(op: PhoneSendOp){
  ops = ops.filter(o => o !== op);
  saveOps();
  sendHoldDone(op.box, op.id, false);
  // a button of the Stopped box has no words to give back: the buttons are live again
  const pick = stepPick(op);
  if (pick) stepPickClear(op.box, pick);
  const el = ensureCard(op.box);
  composeBack(op.box, el, op);   // taken back: the board never counts it, so the box's line goes back
  if (!el) return;
  if (!pick){
    el.ta.value = el.ta.value.trim() ? el.ta.value.trimEnd() + "\n\n" + op.text : op.text;
    el.tick();
    draftSave(op.box);   // the words are a draft again: kept here, and given to the board for the Mac
  }
  drawSent(el, op.box);
  // taking one back makes room: a send held for want of it may go now
}
// the cross on a send that was waiting on its files: the operation goes, and the words and
// the files go back in the typing row, after what is there and never over it
function takeBackFiles(rec: OutboxSend, back: OutboxBack){
  const at = ops.findIndex(o => o.id === rec.op);
  const gone = ops[at];
  ops = ops.filter(o => o.id !== rec.op);
  if (gone) freeBehind(rec.box, at);
  saveOps();
  sendHoldDone(rec.box, rec.op, false);   // taken back: the card is as the board has it
  // a second press it armed has nothing to move on from now
  if (phoneEnterAgain && phoneEnterAgain.op === gone) clearPhoneEnterAgain(phoneEnterAgain);
  // the card's sends that waited behind it go now
  if (gone && opsStarted) runOps(laneOf(gone));
  const el = ensureCard(rec.box);
  if (gone) composeBack(rec.box, el, gone);   // taken back: the board never counts it, so the box's line goes back
  if (!el) return;
  outboxReturn(el, rec.box, back);
  drawSent(el, rec.box);
}
// the card's sends pressed after one that waited on its files had no try while it waited: their
// fifteen minutes of tries (OP_GIVE_UP_MS) start when it is out of their way, so a long upload
// never has them marked as not sent before they were sent once
function freeBehind(box: string, from: number){
  const now = Date.now();
  for (const o of ops.slice(from))
    if (o.kind === "send" && o.box === box && o.state === "pending" && !o.waitFiles) o.since = now;
}
// every file of a send that waited on its files is stored: it goes on as any send of this phone
// does, as one message with its files as the board keeps them, under the operation it was made
// as at the press. the record is let go, since the operation keeps it from here; a send behind
// it on the card is let go behind it, and the lane sends them in the order they were pressed
function letFilesGo(rec: OutboxSend, text: string){
  const op = ops.find(o => o.id === rec.op);
  if (!op || op.kind !== "send"){ outboxDone(rec.op); return; }
  // the words are the last of the message this phone lays out, its files before them, so where the
  // dictation begins moves on by what was put before them
  const typed = op.text, from = typeof op.viaFrom === "number" && text.endsWith(typed) ? op.viaFrom + text.length - typed.length : -1;
  op.text = text;
  const saved = sentCurseFree(text);
  if (saved !== null) op.saved = saved; else delete op.saved;
  delete op.viaFrom;
  delete op.savedFrom;
  Object.assign(op, sentPlaceOf(text, saved, from));
  const refs = sentRefsFor(saved !== null ? saved : text, op.box);
  if (refs) op.refs = refs; else delete op.refs;
  delete op.waitFiles;
  op.since = Date.now(); op.tries = 0;
  freeBehind(op.box, ops.indexOf(op) + 1);
  saveOps();
  outboxDone(rec.op);
  const el = els[op.box];
  if (el) drawSent(el, op.box);
  // before the first reading the lanes are worked by it (wakeOps)
  if (opsStarted) runOps(laneOf(op));
}
// an operation's state changed: the line under its message says so. the panel
// keeps the message's block and changes only its dress and its line
function drawOpState(op: PhoneOp){
  if (op.kind === "create"){ drawCreatePending(); standRedraw(op); return; }
  const el = els[op.box];
  if (el) drawSent(el, op.box);
}
function drawCreatePending(){
  const plus = document.getElementById("tikadd")!;
  const making = ops.some(o => o.kind === "create" && o.state === "pending" && !o.drop);
  plus.classList.toggle("pending", making);
  plus.setAttribute("aria-busy", making ? "true" : "false");
  plus.title = making ? "making the card" : "new card";
}
// a line the phone has for the person, whether the drawer is out or not: a notice over the
// row of buttons (showNotice, in card-logic.js). a line that says a failure carries
// "Report to developer" after its words
function drawerNote(text: string, report: ReportFieldsIn | null = null){
  showNotice(text, { report, source: "drawer" });
}
function toastNote(text: string, report: ReportFieldsIn | null = null){
  showNotice(text, { report, source: "toast" });
}

// ---- sending and making ------------------------------------------------------------
// the tap is answered on the tap: the message lands in the sent panel now, marked
// as on its way, and the operation loop behind it sees it home. the desktop
// draws its message faded too, for as long as the server takes to answer, which
// on the same machine is a millisecond; here that wait can be a second of
// nothing happening under a finger
// whether speech to text still has words for a card's reply box that are not in it
// (Dictation.wire's pending): the faint words heard so far, a listening still open,
// which a send ends, or the last words of a listening that has just ended
function speechHeard(id: string){
  const el = els[id];
  return !!phoneDictation && !!el && phoneDictation.pending({ box: id, ta: el.ta });
}
// a tap on a button of the Stopped box (card-logic.js stepAnswerBox, stepAnswerPage): the words on the button
// are the person's own message, an operation like any send of this phone, kept with its via and step so every try
// says the same to the board, which marks that step answered. it stands in the sent panel at once, faded until
// the board has it; one that does not get through wears the red mark with its arrow and cross. nothing is taken
// from the typing row, and the card does not move on: the person stays to see the agent go on
function phonePick(id: string, step: string, via: "allow" | "another", text: string){
  const el = ensureCard(id);
  if (!el){ stepPickClear(id, step); return; }
  const op = mintOp("send", { box: id, text, via, step });
  if (!op){
    flagNote(id, SEND_HELD);
    stepPickClear(id, step);
    return;
  }
  tracePhone("note", "operation", { op: op.id, box: id, outcome: "minted" });
  op.followView = captureSentView(id);
  holdListOrder(id);   // the card keeps its place on screen while the reader is on it
  op.advance = false;
  drawSent(el, id, true);
  if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
  sendHoldPress(id, op.id);   // the card goes grey now, as the board will turn it
  runOps(laneOf(op));
}
Object.assign(stepAnswerPage, { send: phonePick });
function doSend(id: string, opts?: PhoneSendOpts){
  opts = opts || {};
  const trace = tracePhone("begin", "send", { box: id });
  const el = ensureCard(id);
  if (!el){ endPhoneTrace(trace); return; }
  const typed = ComposeFormat.outgoing(el.ta.value);
  if (!typed && !traySendable(el) && !speechHeard(id)){ endPhoneTrace(trace); return; }
  sendNoted(id, el);   // its record, and the box's hand-back from here
  const to = { box: id, ta: el.ta };
  const speech = !!phoneDictation && phoneDictation.waits(to);
  // a file still on its way and words still to come from speech to text: the words stay in the
  // row and go with their files the moment the last one lands (trayLanded)
  if (speech && trayBusy(el)){ trayHoldSend(id, opts); endPhoneTrace(trace); return; }
  if (trayOwed(el)){
    // a file still on its way does not hold the message. it leaves the row at once and stands in
    // the sent panel with its files under their marks, faded as any message the board has not
    // saved; its operation is made now, so the card's later sends stand behind it in the lane,
    // and it is sent when the last file is stored (letFilesGo). the files leave the tray with
    // the words, their uploads going on
    const saved = sentCurseFree(typed);
    const refs = sentRefsFor(saved !== null ? saved : typed, id);
    const dictated = ComposeFormat.dictated(el.ta);
    const reopen = boxDone(id);
    const op = mintOp("send", { box: id, text: typed, waitFiles: true, reopen, ...(saved !== null ? { saved } : {}),
      ...(refs ? { refs } : {}), ...(dictated ? { via: "dictation" as const, ...sentPlaceOf(typed, saved, ComposeFormat.dictatedFrom(el.ta)) } : {}) });
    if (!op){
      flagNote(id, SEND_HELD);
      endPhoneTrace(trace, { outcome: "failed" });
      return;
    }
    tracePhone("note", "operation", { op: op.id, box: id, outcome: "minted" });
    op.followView = captureSentView(id);
    holdListOrder(id);   // the card keeps its place on screen while the reader is on it
    op.advance = opts.advance !== false;
    const motion = armSentMotion(el);
    el.ta.value = "";
    composeTurn(id, el, op);   // a send gives the empty box its next line
    const rec = outboxStart(el, id, op.id, typed);   // the files go with the words, and keep uploading
    draftClear(id);     // and the kept draft with them
    el.tick();
    drawSent(el, id, true);
    outboxAttached(rec);
    motion?.play();
    if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
    sendHoldPress(id, op.id);   // the card goes grey now, as the board will turn it, its files still going
    runOps(laneOf(op));   // the lane stops at it: its files are not all stored
    endPhoneTrace(trace, { box: id, outcome: "waiting for files" });
    return op;
  }
  if (speech){
    // speech to text still has words for the box, or an earlier send of this card is
    // waiting for its words: the box clears now, as at any send, and the message is
    // drawn at once as it stands (the faint words in it as black ones, the last words
    // not in yet) under an operation of its own, which is held: it waits for the last
    // words, which take the place of what it shows, and then goes as one, to this
    // card whichever card is on screen then (the sends behind it go after it)
    const files = trayMessage(el, "");
    const held = wordsHeldTake(el.ta, typed => [files, typed].filter(Boolean).join("\n\n"), files ? files.length + 2 : 0);
    const grey = phoneDictation.heard(to);   // before wait, which takes the faint words
    // its own last words are still coming, not only an earlier send's it waits behind
    const coming = phoneDictation.pending(to);
    const press = wordsHeldMessage(held, grey, coming);
    // where the card stands at the press: the message goes where the card is put during the wait
    const place = sectionShown(id);
    const saved = sentCurseFree(press.text);
    const refs = sentRefsFor(saved !== null ? saved : press.text, id);
    const op = mintOp("send", { box: id, text: press.text, hold: true, ...(coming ? { coming: true } : {}), ...(saved !== null ? { saved } : {}),
      ...(refs ? { refs } : {}), ...(press.dictated ? { via: "dictation" as const, ...sentPlaceOf(press.text, saved, press.from) } : {}) });
    if (!op){
      // the store is full: nothing is taken. the words stay in the row, the faint ones and the
      // listening with them, and the card says why; this clears on its own once a reading finds room
      flagNote(id, SEND_HELD);
      endPhoneTrace(trace, { outcome: "failed" });
      return;
    }
    tracePhone("note", "operation", { op: op.id, box: id, outcome: "minted" });
    op.followView = captureSentView(id);
    holdListOrder(id);   // the card keeps its place on screen while the reader is on it
    op.advance = opts.advance !== false;
    // armed while the row and its faint words still show, played once the bubble stands
    const motion = /\S/.test(press.text) ? armSentMotion(el) : null;
    phoneDictation.wait(to, words => { fillHeldSend(op, held, words, place); });
    // its bubble says the last words are coming (Transcribing, sentSign), and the record button's
    // ring stops, the paperclip dimmed until they land: only where a bubble is drawn
    if (coming && /\S/.test(press.text)) phoneDictation.sentOut(to);
    el.ta.value = "";
    composeTurn(id, el, op);   // a send gives the empty box its next line
    trayTake(el);       // the files that went leave the tray with the words
    draftClear(id);     // and the kept draft with them
    el.tick();          // the square goes with the words, and the row falls back to one line
    // an arrival: the message comes into a bubble of its own, cut to its preview
    drawSent(el, id, true);
    motion?.play();
    if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
    sendHoldPress(id, op.id);   // the card goes grey now, as the board will turn it
    runOps(laneOf(op));   // the lane stops at it: its last words are not in
    endPhoneTrace(trace, { box: id, outcome: "waiting for words" });
    return op;
  }
  const text = trayMessage(el, typed);
  if (!text){ endPhoneTrace(trace); return; }
  // the words the board will keep, when they are not the ones typed: the
  // bubble shows them from the press and its flight changes the typed words
  // to them in the air (sentCurseFree, in card-logic.js); the typed words are
  // what is sent, and what a take back gives back
  const saved = sentCurseFree(text);
  // the cards its words name, as the page finds them before the board has the message, so the
  // bubble draws them as links from the press (sentRefsFor)
  const refs = sentRefsFor(saved !== null ? saved : text, id);
  // words speech to text put in the box still in it at the press: the board
  // keeps the message as dictated, and its row wears the microphone from the press
  const dictated = ComposeFormat.dictated(el.ta);
  // and where the dictation begins: among the words typed, which this phone lays out last, after
  // any files, so on by what stands before them
  const among = dictated && text.endsWith(typed) ? ComposeFormat.dictatedFrom(el.ta) : -1;
  const reopen = boxDone(id);
  const op = mintOp("send", { box: id, text, reopen, ...(saved !== null ? { saved } : {}), ...(refs ? { refs } : {}),
    ...(dictated ? { via: "dictation" as const, ...sentPlaceOf(text, saved, among >= 0 ? text.length - typed.length + among : -1) } : {}) });
  if (!op){
    // the store is full: the words stay in the row, and the card says why.
    // this clears on its own once a reading finds room again
    flagNote(id, SEND_HELD);
    endPhoneTrace(trace, { outcome: "failed" });
    return;
  }
  tracePhone("note", "operation", { op: op.id, box: id, outcome: "minted" });
  op.followView = captureSentView(id);
  holdListOrder(id);   // the card keeps its place on screen while the reader is on it
  op.advance = opts.advance !== false;
  const motion = armSentMotion(el);
  el.ta.value = "";
  composeTurn(id, el, op);   // a send gives the empty box its next line
  trayTake(el);       // the files that went leave the tray with the words
  draftClear(id);     // and the kept draft with them
  el.tick();          // the square goes with the words, and the row falls back to one line
  // an arrival: the message comes into a bubble of its own, cut to its preview
  drawSent(el, id, true);
  motion?.play();
  if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
  sendHoldPress(id, op.id);   // the card goes grey now, as the board will turn it
  runOps(laneOf(op));
  endPhoneTrace(trace, { op: op.id, box: id }, null, true);
  return op;
}
// the last words of a send drawn at the press have come: its operation takes the finished message
// (the words in place of the faint ones, at the caret, and the dictation mark as ever), and the
// card's section the press left it in decides whether the board reopens it or leaves it (stay). It
// is let go of and the lane worked, so it and the sends behind it go in order; a finished message with
// no words is taken away and nothing is sent. A press behind another waiting send comes here with
// no words of its own
function fillHeldSend(op: PhoneSendOp, held: WordsHeld, words: string, place: string){
  if (!ops.includes(op)) return;
  const id = op.box, said = wordsHeldMessage(held, words);
  const stays = sectionShown(id) !== place;
  if (!said.text){
    ops = ops.filter(o => o !== op);
    saveOps();
    sendHoldDone(id, op.id, false);
    if (phoneEnterAgain && phoneEnterAgain.op === op) clearPhoneEnterAgain(phoneEnterAgain);
    const own = els[id];
    composeBack(id, own, op);   // the board never counts it: the box's line goes back
    if (own) drawSent(own, id);
    runOps(laneOf(op));
    return;
  }
  // its own words were late: drawn at the press, and still coming then (the bubble's sign)
  const came = !!op.hold && !!op.coming && /\S/.test(op.text);
  // pressed before any of its words had come: it had no bubble, and the one it gets now rises in
  const first = !/\S/.test(op.text);
  const saved = sentCurseFree(said.text);
  const refs = sentRefsFor(saved !== null ? saved : said.text, id);
  op.text = said.text;
  if (saved !== null) op.saved = saved; else delete op.saved;
  if (refs) op.refs = refs; else delete op.refs;
  if (said.dictated) op.via = "dictation"; else delete op.via;
  delete op.viaFrom;
  delete op.savedFrom;
  if (said.dictated) Object.assign(op, sentPlaceOf(said.text, saved, said.from));
  op.reopen = !stays && boxDone(id);
  if (stays) op.stay = true;
  delete op.hold;
  delete op.coming;
  saveOps();
  // the words that came after the send fade in when the bubble draws them (sentReword), as on the
  // board; the flag is the draw's own, never saved
  if (came) op.lateIn = true;
  const own = els[id];
  try { if (own) drawSent(own, id); } finally { delete op.lateIn; }
  if (own && first) sentArrived(own, op.id);
  runOps(laneOf(op));
}
// why the operations were last woken: the network coming back or the app coming to the
// front, noted just ahead of resume's own listeners, which wake the retries. the request
// that goes out within a moment of it says so in the board's log (createSource)
let opWoke = "", opWokeAt = 0;
const woken = (why: string) => { opWoke = why; opWokeAt = Date.now(); };
window.addEventListener("online", () => woken("online"));
document.addEventListener("visibilitychange", () => { if (!document.hidden) woken("resume"); });
window.addEventListener("pageshow", e => { if (e.persisted) woken("resume"); });
// what a new card's request says of itself in the board's log (src, see CREATE_SRC in
// server.py): what made it, and for one sent again, why, how long after the press, the
// project it was pressed on and the one on screen now (a project's own name never goes
// in a line, so a project that is not the tool's own is "project")
function createSource(op: PhoneOpOf<"create">){
  const made = op.src || "phone";
  if (op.tries <= 1 && op.fresh !== false) return made;
  const lane = (project: string) => project === "facilitator" ? project : "project";
  const here = homeOpen ? "home" : lane(activeProject);
  const why = op.fresh === false ? "reload" : Date.now() - opWokeAt < 3000 && opWoke || "retry";
  return made + ",resent=" + why + ",after=" + Math.round((Date.now() - op.ts) / 1000) + "s,pressed=" + lane(op.project) +
    ",on=" + here + ",moved=" + (!homeOpen && activeProject === op.project ? 0 : 1);
}
// the Mac board puts the caret in a new card's name (editTitle, in card-logic.js).
// the phone runs the same editTitle, but only once the board has answered, and the
// phone raises its keyboard only for a focus made inside the tap itself, so a focus
// made then lands with no keyboard under it. so the tap focuses a field that is
// already on the page, titleCatch, which brings the keyboard up; once the card's
// name is there editTitle moves the focus into it, and the phone leaves a keyboard
// that is already up where it is when the focus hops between fields
const titleCatch = document.getElementById<HTMLInputElement>("titlecatch")!;
function catchTitle(){
  try { titleCatch.focus({ preventScroll: true }); } catch (_) {}
}
// the card did not come, so nothing is left holding the keyboard up
function letGoTitleCatch(){
  titleCatch.value = "";
  if (document.activeElement === titleCatch) titleCatch.blur();
}
// the card's name has been given the focus (or could not take it). what was typed
// before it got there goes in the name, ahead of anything else
function handOffTitleCatch(el: CardParts | null){
  const early = titleCatch.value;
  letGoTitleCatch();
  if (early && el && document.activeElement === el.titleEl && el.titleEl.isContentEditable) document.execCommand("insertText", false, early);
}

// a new card opens on the press, ready to type in, before the board has made it: the page draws it
// from a stand-in record (standBox) and tells the board in the background (the operation, sent
// and sent again under its one id until the board has answered), and its ticket wears the ring and
// is faint until then. every press makes its own card, and a key held down makes one. home has no
// project to make it in, so there the press, the key and any click on the switched off plus make nothing
function createCard(e?: Event){
  const trace = tracePhone("begin", "create");
  if (homeOpen || !validProjects.has(activeProject) || (e && (e as KeyboardEvent).repeat)){ endPhoneTrace(trace); return; }
  const op = mintOp("create", { project: activeProject, src: (e && e.type === "click" ? "phone-plus" : "phone-key") + createKeys(e) });
  if (!op){ drawerNote("No card can be made while fifty messages are still unconfirmed on this phone"); endPhoneTrace(trace, { outcome: "failed" }); return; }
  catchTitle();   // still inside the tap: the keyboard comes up on a field that is already here
  tracePhone("note", "operation", { op: op.id, outcome: "minted" });
  createDiagnostics.clear();
  if (phoneDeveloperMode) createDiagnostics.set(op.id, {
    response: tracePhone("begin", "stage", { stage: "create-response", op: op.id })
  });
  op.fresh = true;
  const rec = standBox(op);
  handMadeNote(rec.id);   // left with nothing typed, it is dropped (handMadeLeave)
  pendingFocus = rec.id;
  closeDrawer();
  drawCreatePending();
  if (lastState){
    lastState.boxes = withStands(lastState.boxes);
    apply(lastState);   // the card opens and its name takes the caret inside the press
  }
  runOps(laneOf(op));
  endPhoneTrace(trace, { op: op.id });
}

// older replies: histList, histExit and histStep are shared with the desktop in
// card-logic.js

// The selected card's history is asked for as soon as the card is selected and
// again whenever its replies change, including notes, the way the desktop does
// (syncDesktopHistoryAvailability), so a press steps through a list the page
// already holds rather than waiting on the board. The marks come from the
// olderReplies count the board sends; older servers omit it, and then the list
// itself is the count.
function syncPhoneHistory(b: PhoneBox | undefined){
  const el = b && els[b.id];
  if (!el) return;
  if (el.historyVersion !== b.replies){
    el.historyVersion = b.replies;
    el.historyRequest = null;
    el.historyCount = null;
    delete histCache[b.id];
    if (hist && hist.id === b.id) histExit(b.id);
  }
  if (Number.isFinite(b.olderReplies)) el.historyCount = b.olderReplies;
  el.box.classList.toggle("hashist", (el.historyCount || 0) > 0);
  if (el.historyCount === 0 || b.id in histCache || el.historyRequest || b.id !== selectedId) return;
  const request = histList(b.id);
  el.historyRequest = request;
  request.then(list => {
    if (els[b.id] !== el || el.historyRequest !== request) return;
    el.historyRequest = null;
    if (list === HIST_UNKNOWN || el.historyCount !== null) return; // A failed read is asked again on the next poll.
    el.historyCount = list.length;
    el.box.classList.toggle("hashist", list.length > 0);
  });
}

function syncSelectedHistory(){
  syncPhoneHistory(lastState?.boxes.find(b => b.id === selectedId));
}

// ---- the cards in reach ----------------------------------------------------------
// Only the card on show and the cards around it are built at all (ensureCard).
// A card built for every card of a board of several hundred was most of the
// time the page took to open and much of its weight after that: the keyboard
// rising and falling restyles every card built, and so does the drawer being
// pulled, so what each of those cost grew with the size of the board. The cards
// around the one on show are the next and the previous in the order a swipe or
// a card key walks, and the next and the previous in the order the drawer
// lists. Those are built once the switch has been drawn, or on the spot if a
// swipe starts sooner. A card two places or fewer from the one on show is kept
// as it is, so going back and forth between a few cards builds and takes down
// nothing. A card beyond that is taken down, its words, caret and the answer's
// scroll put on the shelf, and built again as it was left when it comes near.
// Of the cards built, only the card on show and the two a swipe or a card key
// brings in next wear the typing editor. The card on show is given its editor
// in select, in the same turn and before it is drawn, so the first tap and the
// first key land in the row as they always have. Its two neighbours are given
// theirs once the switch has been drawn, and a card that has left the reach
// takes its editor off; its words, caret and undo stay with the row
// (ComposeFormat want). A row still holding the caret keeps its editor until a
// later pass finds it let go.
// With a row focused, the phone is still deciding for a moment after a switch
// whether to scroll the page to the caret, and the focus blink that stops that
// scroll holds only on a page that is not busy, so the neighbours wait until
// that moment has passed.
const REACH_TYPING_MS = 250;
const REACH_DRAG_MS = 300;       // how soon a pass put off by a pull or a swipe looks again
const NEAR_KEEP = 2;             // places from the card on show, in either order, within which a card is kept
const editorsWorn = new Set<string>();   // the cards this page has asked to wear the editor
let reachTimer: number | null = null, reachAsk = 0;
function wearEditor(id: string){
  const el = els[id];
  if (!el) return;
  editorsWorn.add(id);
  const was = el.field.formatted();
  if (el.field.want(true) && !was) el.tick();
}
function editorReach(){
  const reach = new Set<string>();
  if (!selectedId || !els[selectedId]) return reach;
  reach.add(selectedId);
  for (const dir of [-1, 1]){
    const pick = lastState && cardStepTarget(dir);
    if (pick && els[pick.id]) reach.add(pick.id);
  }
  return reach;
}
// the cards to have built (the one on show, its neighbours in each order, and a
// card just made) and the cards to keep built (two places either way, in each
// order, as well). the orders wrap round, as a swipe does
function nearbyCards(){
  const build = new Set<string>(), keep = new Set<string>();
  if (pendingFocus){ build.add(pendingFocus); keep.add(pendingFocus); }
  if (!lastState || !selectedId) return { build, keep };
  build.add(selectedId); keep.add(selectedId);
  for (const dir of [-1, 1]){
    const pick = cardStepTarget(dir);
    if (pick){ build.add(pick.id); keep.add(pick.id); }
  }
  for (const pool of [navigationPool(lastState), viewPool(lastState)]){
    const at = pool.findIndex(b => b.id === selectedId);
    if (at < 0) continue;
    for (let d = -NEAR_KEEP; d <= NEAR_KEEP; d++){
      const id = pool[(((at + d) % pool.length) + pool.length) % pool.length].id;
      keep.add(id);
      if (Math.abs(d) <= 1) build.add(id);
    }
  }
  return { build, keep };
}
// a card that is not taken down however far it is from the one on show: the one
// holding the caret or its title being typed, one holding files or a send held
// for them, one with a send of its own that the board has not settled, a card
// being named as it is made, and an older reply being read
function cardHeld(id: string, el: PhoneCardParts){
  return id === pendingFocus || id === selectedId ||
    el.box.contains(document.activeElement) || el.field.focused() || el.titleEl.isContentEditable ||
    el.trayItems.length > 0 || !!el.trayHold || !!el.trayClosing ||
    ops.some(o => o.box === id) || (hist && hist.id === id) ||
    [...createDiagnostics.values()].some(d => d.box === id);
}
function pullGoing(){
  return document.body.classList.contains("menudrag") ||
    document.getElementById("pane")!.classList.contains("cardswiping");
}
function reachCards(){
  clearTimeout(reachTimer); reachTimer = null;
  if (!lastState) return;
  // building and taking down wait for a pull of the drawer or a swipe of the
  // card to be over: neither is a time to be laying out a card
  if (pullGoing()){ reachTimer = setTimeout(reachCards, REACH_DRAG_MS); return; }
  // not while a new answer's page turns: the cards around are built and taken down
  // once it has landed, so nothing of it falls inside the glide
  if (turnsGoing()){ const asked = reachAsk; turnsLanded().then(() => { if (asked === reachAsk && reachTimer === null) reachTimer = setTimeout(reachCards, 0); }); return; }
  const { build, keep } = nearbyCards();
  for (const id of build) ensureCard(id);
  const reach = editorReach();
  for (const id of reach) wearEditor(id);
  for (const id of [...editorsWorn]){
    if (reach.has(id)) continue;
    const el = els[id];
    if (!el){ editorsWorn.delete(id); continue; }
    if (el.field.focused()) continue;
    el.field.want(false);
    editorsWorn.delete(id);
  }
  for (const id of Object.keys(els)){
    if (!keep.has(id) && !cardHeld(id, els[id])) dropCard(id);
  }
}
function reachLater(){
  clearTimeout(reachTimer); reachTimer = null;
  const asked = ++reachAsk;
  if (editing()){ reachTimer = setTimeout(reachCards, REACH_TYPING_MS); return; }
  requestAnimationFrame(() => { if (asked === reachAsk) reachTimer = setTimeout(reachCards, 0); });
}

// ---- selection and tabs ----------------------------------------------------------
// browsing: the card on screen was reached without being chosen, by a swipe,
// the keys, a tab, a load or a fallback pick. selectedId still names it, so
// every key that acts on the card acts on it, but it is not selected: nothing
// on it counts as read. a tap on it or into it, or Enter, selects it; Escape
// puts it back. the card stands raised either way (see lowerShown in
// card-logic.js), and every showing or choosing of a card comes through here,
// so each one raises a card a double tap had lowered
function setBrowsing(on: boolean){
  browsing = on;
  document.body.classList.toggle("browsing", on);
  setLowered(false);
}

// a tap on a drawer row, a card just made, the caret carried along by a step:
// the card is shown and selected, and so read. opts.browse shows it without
// selecting it (browse, below). the hop a close or a snooze makes to the next
// card shows it browsed, since the board picked that card and the reader did not
function select(id: string, opts?: { browse?: boolean; hop?: boolean } | null){
  const trace = tracePhone("begin", "select", { box: id });
  const shown = ensureCard(id);
  if (!shown){ endPhoneTrace(trace, { box: id }); return; }
  const chosen = !opts?.browse && !opts?.hop;
  const left = id !== shownId;   // the card on screen changes
  if (left) draftSync(true, id);   // the card left is given to the board, the card opened takes its draft, asked for alone (card-logic.js)
  cancelAutoNext();
  cardTabAfresh(shown);
  if (hist && hist.id !== id) histExit(hist.id);
  selectedId = id; shownId = id; localStorage.setItem("selbox", id);
  handMadeMoved();
  setBrowsing(!chosen);
  // a chosen card is read, but not while the home page covers it
  if (chosen && !homeOpen) markSeen(id);
  const b = lastState?.boxes.find(x => x.id === id);
  if (b) keepLastCard(b.project, id);
  syncPhoneHistory(b);
  wearEditor(id);
  for (const k of Object.keys(els)) els[k].box.classList.toggle("sel", k === id);
  openAtHead(shown);
  seatScroll(shown);
  document.getElementById("pane")!.classList.remove("blank");
  // the card left after a send takes its real place now (releaseHeldOrder,
  // card-logic.js). a step, a swipe or a jump has read this card off the list
  // with the sent card still in its place, so it is the one that stood beside it
  if (left) releaseHeldOrder();
  for (const r of document.querySelectorAll("#tiklist .trow")){
    r.classList.toggle("on", r.dataset.id === id);
    if (chosen && r.dataset.id === id && r.classList.contains("yours") && !homeOpen) r.classList.add("seen");
  }
  if (lastState) renderTabs(lastState);
  reachLater();
  cardTrailSaw();   // a step for back and forward (card-logic.js)
  endPhoneTrace(trace, { box: id }, null, true);
}
// a swipe, the keys and a tab: the card is shown and nothing is selected or
// read. the card already on screen and selected stays so: a lane of one card,
// or a tab's own tap, has nowhere else to go
function browse(id: string){
  if (id === shownId && !browsing) return;
  select(id, { browse: true });
}
// the browsed card on screen becomes the selected one where it stands: nothing
// on it moves, it stands raised again if a double tap had lowered it, and it
// counts as read. while the home page is up the board is not on screen, so
// nothing on it is selected
function chooseShown(){
  const id = selectedId;
  if (homeOpen || !browsing || !id || !els[id]) return;
  setBrowsing(false);
  markSeen(id);
  if (lastState) renderTabs(lastState);
  for (const r of document.querySelectorAll("#tiklist .trow"))
    if (r.dataset.id === id && r.classList.contains("yours")) r.classList.add("seen");
}
// Escape with nothing being typed: the card stays on screen, browsed, and still
// raised. whatever held the focus inside it lets go, so the Enter that selects
// it again is never a press on one of its buttons
function unselectShown(){
  const id = selectedId;
  if (browsing || !id || !els[id]) return;
  setBrowsing(true);
  const held = document.activeElement;
  if (held && held !== document.body && els[id].box.contains(held)) letGo(held, "unselectShown");
}
// the reader is in this card's composer, by a tap, the caret landing there or
// a key typed: the card on screen is selected if it was only browsed, and the
// card counts as read
function useCard(id: string){
  if (homeOpen) return;
  if (id === selectedId) chooseShown();
  markSeen(id);
}
function deselect(){
  cancelAutoNext();
  selectedId = null; shownId = null; localStorage.removeItem("selbox");
  setBrowsing(false);
  for (const k of Object.keys(els)) els[k].box.classList.remove("sel");
  document.getElementById("pane")!.classList.add("blank");
  for (const r of document.querySelectorAll("#tiklist .trow")) r.classList.remove("on");
  reachLater();
  handMadeMoved();
}
function setTab(project: string){
  if (macHost && parent.macPhoneProject && project !== parent.macPhoneProject) return;
  if (!validProjects.has(project)) return;
  if (trustHold(lastState, project, () => setTab(project), null, trustPlace())) return;
  // the card on screen is the one this project comes back to. select() records
  // it, but a card can be on screen without select() (the one kept from the
  // last visit), so leaving records it too, and so does coming back from home
  // to the same project
  if (lastState && selectedId){
    const shown = lastState.boxes.find(b => b.id === selectedId);
    if (shown && shown.project === activeProject && shown.id !== "q") keepLastCard(activeProject, shown.id);
  }
  const leaving = activeProject;
  activeProject = project; localStorage.setItem("activeproj", project);
  const pick = lastState && pickInRow(lastState, project);
  if (pick) browse(pick.id); else deselect();
  if (lastState){
    const trace = tracePhone("begin", "phase", { action: "project", part: "apply" });
    apply(lastState);
    endPhoneTrace(trace, { action: "project", part: "apply" });
  }
  // the shut list holds the rows of the project left, or none on a page that has not drawn it yet: it is
  // drawn again at rest once the switch has drawn, so a pull that follows the pick finds it ready
  // (the card list drawn at rest, below). a list out was drawn by apply, and warmList leaves it
  if (project !== leaving) listWarm.due = true;
  if (listWarm.due) queueListWarm(LIST_SWITCH_WARM_MS);
}
// the board's tabs, without the ones the board has closed, in the projects'
// one order (projectOrder in card-logic.js): the project the capsule names
// first, then the rest by their newest message. while home is up the capsule
// names Home, so every project stands by its newest message. this page is a
// bridge, so its list shows exactly those; a board that has closed every lane
// leaves the list whole rather than empty. the keys that jump to a tab count
// along this same list, so a number is the project in that place in the list
function barProjects(st: PhoneBoard){
  const all = allRowsOf(st);
  if (macHost && parent.macPhoneProject) return all.filter(lane => lane === parent.macPhoneProject);
  const open = all.filter(lane => !tabShut(st, lane));
  return projectOrder(st, open.length ? open : all, homeOpen ? null : activeProject);
}

// ---- the project's capsule and its list ------------------------------------------
// the tab row that crossed the top of this page is the capsule in the row of
// buttons and the list it opens. the capsule names the open project, or Home
// while home is up. the list holds the house, then every project, the unread
// ones heavier as the tabs were and the open one checked. its rows are built
// again only when the projects or their names change, so a poll that changes
// nothing touches only the marks
const projBtn = document.getElementById("projbtn")!;
const projMenu = document.getElementById("projmenu")!;
const projList = document.getElementById("projlist")!;
const PROJ_CHECK = '<svg class="pcheck" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7"/></svg>';
function renderTabs(st: PhoneBoard){
  const projects = barProjects(st);
  // the current tab closed on the other device: step to the first one left,
  // the way the board does. setTab repaints, and the paint below is the same
  // paint either way, so this falls through rather than returning
  if (projects.length && !projects.includes(activeProject)) setTab(projects[0]);
  const sig = projects.map(lane => lane + ":" + labelOf(st, lane)).join(",");
  if (projList.dataset.sig !== sig){
    // a list emptied is a list scrolled to nothing, so a long one scrolled by
    // hand has its place read before and written back after
    const at = projMenu.scrollTop;
    projList.dataset.sig = sig;
    projList.textContent = "";
    for (const lane of projects){
      const row = h("button", "projrow");
      row.type = "button";
      row.dataset.project = lane;
      row.appendChild(h("span", "pname", labelOf(st, lane)));
      row.insertAdjacentHTML("beforeend", PROJ_CHECK);
      projList.appendChild(row);
    }
    projMenu.scrollTop = at;
  }
  // no project is checked while home is up: the house is
  let others = false;
  for (const row of projList.querySelectorAll(".projrow")){
    const lane = row.dataset.project!, on = lane === activeProject && !homeOpen, unread = laneUnread(st, lane);
    row.classList.toggle("on", on);
    row.setAttribute("aria-pressed", String(on));
    row.classList.toggle("unread", unread);
    if (unread && !on) others = true;
  }
  // a project's own window on the Mac shows that project alone and opens no folder
  document.body.classList.toggle("oneproject", !!(macHost && parent.macPhoneProject));
  const name = homeOpen ? "Home" : labelOf(st, activeProject);
  const label = document.getElementById("projname")!;
  if (label.textContent !== name) label.textContent = name;
  projBtn.setAttribute("aria-label", name + (others ? ", unread replies elsewhere" : "") + ", choose a project");
}
function projOpen(){ return document.body.classList.contains("projopen"); }
// where the list's left edge stands so it is centred on the capsule, kept
// between the bar's own side edges; a list wider than that sits on the left one
function projMenuLeft(centre: number, width: number, minLeft: number, maxRight: number){
  return Math.max(minLeft, Math.min(centre - width / 2, maxRight - width));
}
function centreProjMenu(){
  const pill = projBtn.getBoundingClientRect();
  const from = document.getElementById("tikbtn")!.getBoundingClientRect().left;
  const to = document.getElementById("setbtn")!.getBoundingClientRect().right;
  projMenu.style.left = projMenu.style.right = "";   // its own width, from the sheet
  const wide = document.documentElement.clientWidth, w = parseFloat(getComputedStyle(projMenu).width);
  const left = projMenuLeft(pill.left + pill.width / 2, w, from, to);
  projMenu.style.left = left + "px";
  projMenu.style.right = (wide - left - w) + "px";
}
function openProjects(){
  if (projOpen()) return;
  dismissEditor();
  if (lastState) renderTabs(lastState);
  centreProjMenu();
  document.body.classList.add("projopen");
  projBtn.setAttribute("aria-expanded", "true");
  // the open place in sight in a list long enough to scroll
  projMenu.querySelector(".projrow.on")?.scrollIntoView({ block: "nearest" });
}
function closeProjects(){
  if (!projOpen()) return;
  document.body.classList.remove("projopen");
  projBtn.setAttribute("aria-expanded", "false");
}
// a project chosen in the list by a tap. the open project's own row, with home
// shut, lets go of the selected card on screen, which stays there browsed, as a
// tap on its tab did; any other row switches to its lane, leaving home for it.
// the house is its own press
function chooseRow(row: { dataset: DOMStringMap }){
  closeProjects();
  const lane = row.dataset.project;
  if (!lane) return;
  // the question first when the project's folder is not trusted yet; the list shuts as it asks
  if (trustHold(lastState, lane, () => chooseRow(row), null, trustPlace())) return;
  if (lane === activeProject && !homeOpen && selectedId && !browsing){ unselectShown(); return; }
  if (homeOpen) setHome(false);   // a project leaves home for its board
  setTab(lane);
}
// the list's own taps. the house's press opens home through its own listener
// (the home page, below), the last row opens the board's folder picker, and
// every row shuts the list
projMenu.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const row = e.target.closest?.(".projrow");
  if (!row) return;
  if (row === house) closeProjects();
  else if (row.id === "projnew"){ closeProjects(); pickFolder(); }
  else chooseRow(row);
});

// ---- "Open a new folder" ----------------------------------------------------------
// the board's own folder picker (folder-picker.js), its drop (the file picker mock,
// approved): it grows in place in the middle of the page. Open there makes the folder a project, or reopens
// the project a closed tab holds for it, and the phone lands on that project;
// a refusal is said in the drop, which stays open for another folder. the
// focus goes back to the capsule, as Escape on the list gives it. the Mac's
// narrow phone view is this page, so it opens the same
// what the line on a project whose folder the board cannot find asks of this page (showFolderTrouble,
// card-logic.js): the last reading, a refusal said in the toast, the board read again, and the folder
// picker's drop
// (a function, so a reading drawn before this line has run finds it)
function folderHost(): FolderTroubleHost {
  return {
    state: () => lastState,
    say: words => toastNote(words),
    poll: () => poll(),
    picker: () => trustPlace(),
  };
}
let folderPicking = false;
async function pickFolder(){
  if (folderPicking) return;   // one picker at a time
  folderPicking = true;
  try {
    // a live server from before the picker's routes answers 404: only a
    // restart adds them
    if (!await folderPickerBundle()){ toastNote("The folder picker needs the server restart."); return; }
    await FolderPicker!.open({ kind: "drop", back: projBtn, choose: addFolderProject });
  } finally {
    folderPicking = false;
  }
}
// the folder chosen in the drop, as the board's pickFolder takes it: a folder
// already behind a tab names that tab, a closed one is reopened, any other is
// made a project. answers the words to show in the drop, or nothing once the
// phone is on the project
async function addFolderProject(folder: ChosenFolder){
  const st = lastState;
  // the same folder on the same machine: a server's or this Mac's
  const open = folderProject(st, folder);
  if (open){
    trustedProjects.add(open);   // the picker asked its question of this folder before it chose it
    if (!tabShut(st, open)) return "that folder is already open as " + labelOf(st!, open);
    const rec = tabRecord(st);
    await writeTabs({ order: rec.order.length ? rec.order : allRowsOf(st!), closed: rec.closed.filter(lane => lane !== open) });
    await poll();
    landOnProject(open);
    return null;
  }
  // the veil (veilBegin, card-logic.js) stands over the page from here: the project made, the board
  // drawn, then Ready. a refusal or a failure takes it away at once
  const veil = veilBegin();
  try {
    const px = await fetch(projectRoute(folder), { method: "POST", body: folder.path }).catch((): null => null);
    const pr = px ? await px.json().catch((): null => null) : null;
    if (!px){ veil.end(); return "could not reach the board"; }
    if (!px.ok || !pr?.id){ veil.end(); return folderRefusal(pr, st, folder); }
    veil.step(1);
    trustedProjects.add(pr.id);
    await poll();   // the new lane arrives with its tab label and folder
    landOnProject(pr.id);
    veil.ready();
  } finally {
    veil.end();
  }
  return null;
}
function landOnProject(lane: string){
  if (trustHold(lastState, lane, () => landOnProject(lane), null, trustPlace())) return;
  if (homeOpen) setHome(false);   // a project leaves home for its board
  setTab(lane);
}
document.getElementById("projshade")!.addEventListener("click", closeProjects);
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || !projOpen()) return;
  e.preventDefault(); e.stopPropagation();
  closeProjects();
  projBtn.focus({ preventScroll: true });
}, true);

// ---- the press on the row's glass --------------------------------------------------
// each of the row's buttons takes .pressed while a finger or the pointer holds
// it, for at least PRESS_MIN so a quick tap still shows it, the way the
// drawer's names hold their dip. the rise takes .3s, so the hold is long enough
// for a tap to reach most of it. the end of a press is heard wherever the
// finger lifts: the phone sends the lift to whatever is under the finger then,
// which need not be the button, so a lift over a layer that came up under it
// ends the press as surely as one on the button. a page put away with a finger
// still down, as when the phone's own swipe home takes the touch and the page
// hears no end to it, drops every press, so no button comes back grown
const PRESS_MIN = 120;
const PRESS_GROW = 0.06;   // what a round button grows by, as a share of its own side, at the press's scale of 1.06
function glassPress(btn: HTMLElement){
  let since = 0, timer = 0;
  return {
    press(){
      if (btn.getAttribute("aria-disabled") === "true") return;   // a button switched off shows no press
      clearTimeout(timer); since = performance.now();
      btn.style.setProperty("--press-x", String(1 + PRESS_GROW * btn.offsetHeight / btn.offsetWidth));   // only the capsule's rule reads it
      btn.classList.add("pressed");
    },
    release(){
      if (!btn.classList.contains("pressed")) return;
      clearTimeout(timer);
      timer = setTimeout(() => btn.classList.remove("pressed"), Math.max(0, since + PRESS_MIN - performance.now()));
    },
    drop(){ clearTimeout(timer); btn.classList.remove("pressed"); },
  };
}
const rowPresses: ReturnType<typeof glassPress>[] = [];
for (const btn of document.querySelectorAll<HTMLElement>("#dock .dockbtn")){
  const glass = glassPress(btn);
  rowPresses.push(glass);
  btn.addEventListener("pointerdown", glass.press);
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) btn.addEventListener(type, glass.release);
}
for (const type of ["pointerup", "pointercancel"])
  addEventListener(type, () => { for (const glass of rowPresses) glass.release(); }, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") for (const glass of rowPresses) glass.drop();
});

// ---- the capsule: a tap opens the list ----------------------------------------------
// a tap on the capsule opens the list, and shuts it while it is open. it is
// pressed as the other three buttons are, and like them it takes the tap from
// the click the phone makes for it, so the list opens under that click and its
// shade never gets it. the tap was once read off the finger's lift, with the
// touch's default refused so that no click followed. but a browser lets a page
// cancel a touch only where its own record of the page's listeners says it
// may, and a touch it sends uncancellable still brings its click, which landed
// on the shade of the list the lift had just opened and shut it at once. a
// slide along the screen's foot, the phone's own app switcher, makes no click
// and opens nothing. a key's press on the capsule, Enter or Space, is a click too
projBtn.addEventListener("click", () => { if (projOpen()) closeProjects(); else openProjects(); });

function applySelection(state: PhoneBoard){
  const pool = state.boxes.filter(b => b.project === activeProject && b.id !== "q");
  if (!pool.length){ deselect(); return; }
  if (!selectedId || !pool.some(b => b.id === selectedId)){
    const inView = viewPool(state);
    const pick = inView.find(awaitsYou)
              || inView.find(b => !b.done && !b.parked)
              || inView[0]
              || pool.find(awaitsYou)
              || pool.find(b => !b.done && !b.parked)
              || pool[0];
    browse(pick.id);
    return;
  }
  if (hist && hist.id !== selectedId) histExit(hist.id);
  // the card kept on show, or put on show without select (a reload, a card
  // just made): it wears its editor before it is drawn, and a reading that
  // moved the cards around it moves its neighbours. nobody chose a card that
  // arrived this way, so it is shown browsed
  const shown = ensureCard(selectedId)!;
  wearEditor(selectedId);
  for (const k of Object.keys(els)) els[k].box.classList.toggle("sel", k === selectedId);
  openAtHead(shown);
  seatScroll(shown);
  document.getElementById("pane")!.classList.remove("blank");
  if (shownId !== selectedId){ shownId = selectedId; setBrowsing(true); cardTrailSaw(); }
  reachLater();
}

// ---- the home page ---------------------------------------------------------
// The house, the first row of the project list, opens it, as the house at the
// head of the board's bar does: one blank page above every project, holding
// the token panel (home-widgets.js) and nothing else. Being on it is this
// phone's own, like the open project, so a reopen comes back to it. Choosing
// any project in the list leaves it for that project's board, and so do a card
// picked in the drawer, a card just made and a notification's card. While it
// is up no project is checked, the capsule reads Home, the card is out of
// sight and marks nothing read, and the board's keys are off. The counts are
// asked for when it opens and every few minutes while it stays open and in view.
// The limits box under the panel is asked for every minute over the same time:
// the server answers at once from the reading it keeps, renewing it in the
// background every five minutes, so the minute picks up what the operator has
// written since from its agents' limits and a renewal that has finished. The box keeps
// its last answer in this phone and draws it as soon as it is made, and its
// "Last updated" line is counted again every few seconds while home is up. It
// and the token panel are made from saved readings on load, then renewed at
// idle (homeWarm), so a tap on the house finds both drawn.
const HOME_KEY = "homeopen";
const HOME_EVERY = 5 * 60 * 1000;
const LIMITS_EVERY = 60 * 1000;
const LIMITS_TICK = 15 * 1000;
const house = document.getElementById("homeico")!;
let homePanel: TokenPanel | null = null;
let homeLimits: LimitsBox | null = null;
let homeTimer: number | null = null;
let limitsTimer: number | null = null;
let limitsTick: number | null = null;
let homeLoad: Promise<boolean> | null = null;
// The shared assets load with the page so cached panels can be built in the
// same frame as Home opens. Retry a failed script when connectivity returns.
function homeBundle(){
  if (window.TokenWidgets) return Promise.resolve(true);
  if (homeLoad) return homeLoad;
  homeLoad = new Promise<boolean>(res => {
    const s = document.createElement("script");
    s.src = "/home-widgets.js";
    s.onload = () => res(!!window.TokenWidgets);
    s.onerror = () => { homeLoad = null; s.remove(); res(false); };
    document.head.append(s);
  });
  return homeLoad;
}
function homeMake(){
  if (!window.TokenWidgets) return false;
  const plot = document.getElementById("homeplot")!;
  if (!homePanel) homePanel = TokenWidgets.panel(plot, { share: true });
  homeLimitsMake();
  return true;
}
function homeTick(){
  if (homePanel) homePanel.tick();
  if (homeLimits) homeLimits.tick();
}
async function homeShow(){
  // No await on the warm path: cached content is present before the next paint.
  if (!homeMake()){
    if (!await homeBundle()) return;
    homeMake();
  }
  if (!homeOpen) return;
  homeTick();
  homePanel!.refresh();
  clearInterval(homeTimer);
  homeTimer = setInterval(() => { if (!document.hidden) homePanel!.refresh(); }, HOME_EVERY);
  if (homeLimits){
    homeLimits.refresh();
    clearInterval(limitsTimer);
    limitsTimer = setInterval(() => { if (!document.hidden) homeLimits!.refresh(); }, LIMITS_EVERY);
  }
  clearInterval(limitsTick);
  limitsTick = setInterval(() => { if (!document.hidden) homeTick(); }, LIMITS_TICK);
}
function homeLimitsMake(){
  const spot = document.getElementById("homelimits");
  if (spot && !homeLimits && window.TokenWidgets && TokenWidgets.limits) homeLimits = TokenWidgets.limits(spot);
}
// Prepare both cached drawings and renew them once while the page is idle.
async function homeWarm(){
  if (!homeMake()){
    if (!await homeBundle()) return;
    homeMake();
  }
  homePanel!.refresh();
  if (homeLimits) homeLimits.refresh();
}
function homePause(){
  if (homeLimits) homeLimits.pause();
}
function homeWake(){
  if (homeOpen && !document.hidden) homeShow();
  else homePause();
}
window.addEventListener("online", homeWake);
window.addEventListener("pageshow", homeWake);
document.addEventListener("visibilitychange", homeWake);
// the zone this phone is in, sent to the board as the page opens and each time it
// comes back to the front (POST /timezone in server.py), so reminders are worked
// out in the person's own time. the Mac's page sends its own, and the board keeps
// the most recent. one built-in call and a small post
function reportZone(){
  let zone: string | null = null;
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { zone = null; }
  if (zone) fetch("/timezone", { method: "POST", body: JSON.stringify({ timeZone: zone }) }).catch(() => {});
}
reportZone();
document.addEventListener("visibilitychange", () => { if (!document.hidden) reportZone(); });
window.addEventListener("pageshow", e => { if (e.persisted) reportZone(); });
// the heading's mark and version are the board page's own, read from the page
// served at "/" (its #npmark and #npversion, the version's one source) and not
// written again here. they are kept in this phone and asked for again after a
// day, once the page is idle; the word is written here, so until they come
// the heading shows the word alone
// A new keep drops the former terminal-framed mark, and the former squid, on the next load.
const BRAND_KEY = "homebrand.squid08";
const BRAND_EVERY = 24 * 60 * 60 * 1000;
function brandPaint(b: HomeBrand | null){
  if (!b || !b.version || !b.mark) return;
  document.getElementById("homeversion")!.textContent = b.version;
  const mark = document.getElementById("homemark")!;
  mark.style.backgroundImage = 'url("' + b.mark + '")';
  mark.classList.add("on");
}
async function brandAsk(){
  try {
    const answer = await fetch("/", { cache: "no-store", credentials: "same-origin" });
    if (!answer.ok) return;
    const page = await answer.text();
    const version = /id="npversion">(v[0-9]+\.[0-9]+\.[0-9]+)</.exec(page);
    const mark = /id="npmark" src="(data:image\/png;base64,[A-Za-z0-9+\/=]+)"/.exec(page);
    if (!version || !mark) return;
    const b = { version: version[1], mark: mark[1], at: Date.now() };
    try { localStorage.setItem(BRAND_KEY, JSON.stringify(b)); } catch (err){}
    brandPaint(b);
  } catch (err){}
}
function brandStart(){
  let b: HomeBrand | null = null;
  try { b = JSON.parse(localStorage.getItem(BRAND_KEY)!); } catch (err){}
  brandPaint(b);
  if (!b || !(Date.now() - b.at < BRAND_EVERY)) (window.requestIdleCallback || (fn => setTimeout(fn, 300)))(brandAsk);
}
// a new version of the board (versionSeen) is written over the version in the kept copy and in
// the heading, where they stand: the mark, and the time they were read, stay as they were. a
// phone that keeps no copy has the word alone in its heading until brandAsk brings the rest
function brandVersion(version: string){
  let b: HomeBrand | null = null;
  try { b = JSON.parse(localStorage.getItem(BRAND_KEY)!); } catch (err){}
  if (!b || !b.version || !b.mark || b.version === version) return;
  b = { ...b, version };
  try { localStorage.setItem(BRAND_KEY, JSON.stringify(b)); } catch (err){}
  brandPaint(b);
}
function setHome(on: boolean){
  homeOpen = !!on;
  if (!homeOpen) squidAway();   // the Settings gear's ten seconds start on leaving home (squidAway, card-logic.js)
  try {
    if (homeOpen) localStorage.setItem(HOME_KEY, "1");
    else localStorage.removeItem(HOME_KEY);
  } catch (err){}
  document.body.classList.toggle("home", homeOpen);
  syncMenuAvailability();
  house.classList.toggle("on", homeOpen);
  house.setAttribute("aria-pressed", String(homeOpen));
  clearInterval(homeTimer);
  homeTimer = null;
  clearInterval(limitsTimer);
  limitsTimer = null;
  clearInterval(limitsTick);
  limitsTick = null;
  if (!homeOpen) homePause();
  if (homeOpen){
    // the house leaves the board the way another tab does: the card on screen
    // is no longer selected, so coming back shows it browsed
    unselectShown();
    dismissEditor();   // the card's typing goes with the card, and its keyboard
    homeShow();
  }
  if (lastState) renderTabs(lastState);
  handMadeMoved();
  if (!homeOpen) cardTrailSaw();   // the card the board comes back to is a step; home is none
}
// the house is a place, like a tab: pressing it while home is up changes
// nothing, unless the panel could not be loaded, when it asks again. coming to
// home turns the squid in the dock once (squidHome, card-logic.js); only this
// press does, so a page that loads on home or is put back on it does not
house.addEventListener("click", () => {
  if (!homeOpen){ setHome(true); squidHome(); }
  else if (!homePanel) homeShow();
});
// put back once the whole script has run, as the board does, unless a
// notification opened the page on a card, which is shown on its board
document.addEventListener("DOMContentLoaded", () => {
  let wanted = false;
  brandStart();
  homeMake();
  try { wanted = !!localStorage.getItem(HOME_KEY); } catch (err){}
  if (wanted && !wantBox){
    // a load straight onto home draws the ticket and the plus off from the
    // start: their fade is held while home is put back, so nothing eases
    const row = ["tikbtn", "tikadd"].map(id => document.getElementById(id)!);
    for (const btn of row) btn.style.transition = "none";
    setHome(true);
    for (const btn of row){ getComputedStyle(btn).opacity; btn.style.transition = ""; }
  } else (window.requestIdleCallback || (fn => setTimeout(fn, 300)))(homeWarm);
});

// ---- the card list, the desktop's ticket box ----------------------------------------
// the list is drawn only while it is on show, and bringing it out draws whatever
// changed while it was away. each section keeps its rows by card: a reading
// touches the rows that differ and leaves the others where they stand. a tap
// selects the card and leaves the list out, so selection never travels the
// sheet; only a tab tap does.
// one section of the list's sheet. touch() is called before the first change
// the pass makes; the answer says whether a row started or stopped working. in
// Doing a question card's row stands in a .qkid (questionNode) that holds it stepped
// in under the card it asks about, with the line (card-tokens.css): the part's node is
// what the section holds, the row or its wrapper
function paintPhonePane(pane: Element, pool: PhoneBox[], view: string, touch: () => void){
  let kept = phonePanes.get(pane);
  if (!kept){ kept = { rows: new Map(), none: null }; phonePanes.set(pane, kept); }
  const rows = kept.rows;
  const shape = questionRows(pool, view);
  let keep: number | null = null, spin = false;
  // rows come and go and change places, and the scroll position stays where it was
  const shift = () => { touch(); if (keep == null) keep = pane.scrollTop; };
  const here = new Set();
  for (const b of pool) here.add(b.id);
  for (const [id, part] of rows){
    if (here.has(id)) continue;
    shift();
    part.node.remove();
    rows.delete(id);
    spin = true;
  }
  if (pool.length && kept.none){ shift(); kept.none.remove(); kept.none = null; }
  let at = pane.firstElementChild;
  for (const b of pool){
    const s = queueState(b);
    const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
    const marks = rowMarks(b, s, busy);
    const age = b.standIn ? "" : busy ? spinGlyph(b.id, b) : shortAge(ticketTs(b));
    const kid = shape?.get(b.id) || null;
    let part = rows.get(b.id);
    if (!part){
      touch();
      part = phoneRow(b, marks, age, !!kid?.short, false);
      part.node = questionNode(part.row, kid);
      rows.set(b.id, part);
      if (marks & 1) spin = true;
    } else {
      const r = part.row, on = b.id === selectedId;
      if (part.marks !== marks){
        touch();
        setRowMarks(r, marks);
        phonePauseMotion(r, part.marks, marks);
        if ((part.marks ^ marks) & 1) spin = true;
        part.marks = marks;
      }
      if (r.classList.contains("on") !== on){ touch(); r.classList.toggle("on", on); }
      if (part.ttl.textContent !== b.title){ touch(); omniRowFace(r, b.title); }
      if (part.age.textContent !== age){ touch(); clockText(part.age, age); }
      // a question card turns short once the reader has answered it, and full again when it waits on the reader
      const short = !!kid?.short;
      if (part.short !== short){
        touch();
        part.short = short;
        r.classList.toggle("short", short);
      }
      // the step-in: a row moves into a wrapper or out of one, or the last question changes.
      // the node it stood in leaves the section (it is gone from it, or holds the row no
      // more) and the walk below puts the new one where it belongs
      const stood = part.node, now = stood.classList.contains("qkid");
      if (now !== !!kid || (kid && stood.classList.contains("qlast") !== kid.last)){
        touch();
        shift();
        const after = stood.nextElementSibling;
        part.node = questionNode(part.row, kid, stood);
        if (part.node !== stood){
          if (at === stood) at = after;
          if (now) stood.remove();
        }
      }
    }
    const r = part.node;
    if (r === at) at = at.nextElementSibling;
    else if (at && r === at.nextElementSibling) at = r.nextElementSibling;   // the row ahead of it is moving on
    else { shift(); pane.insertBefore(r, at); }
  }
  if (!pool.length && !kept.none){
    shift();
    kept.none = h("div", "tempty", view === "done" ? "no done chats yet" : view === "docked" ? "no docked chats yet" : view === "deferred" ? "no deferred chats yet" : "no open chats here");
    pane.appendChild(kept.none);
  }
  // a section the sheet is not drawing (tikDrawSections, card-logic.js) is out of layout and
  // reads 0 from its scroll place, which is not to be written back over the place it keeps
  if (keep != null && (pane.classList.contains("tikon") || !pane.parentElement?.classList.contains("tikcut"))) pane.scrollTop = keep;
  return spin;
}
const phonePanes = new WeakMap<Element, PhonePane>();   // section -> { rows: card id -> the row's parts, none: its empty note }
const ROW_MARKS = ["working", "seen", "yours", "queuedc", "donec", "testc", "settled", "pendc", "failc", "paused"];   // one bit each, in this order
const ROW_FOLDED = 1 << 5;
const ROW_SETTLED = 1 << 6;
const ROW_PEND = 1 << 7;   // a card the board has not made yet (standIn): its ticket wears the ring and is faint
const ROW_FAIL = 1 << 8;   // one that did not get through: the red arrow asks again
const ROW_PAUSED = 1 << 9;   // a working ticket a handoff has paused: at rest, its clock standing still beside a double arrow
function rowMarks(b: HostBox, s: string, busy: boolean){
  const read = seenReplies[b.id] || 0;
  return (busy ? 1 : 0) |
         ((s === "yours" || settledShown(b)) && read >= (b.replies || 0) ? 2 : 0) |
         (s === "yours" || (s === "new" && b.ball === "you") ? 4 : 0) |
         (s === "queued" || (s === "new" && b.ball !== "you") ? 8 : 0) |
         (s === "done" && !busy ? 16 : 0) |
         (testReady(b) ? ROW_FOLDED : 0) |
         (settledShown(b) ? ROW_SETTLED : 0) |   // a card its agent has settled, drawn in its warm white
         (b.standIn === "pending" ? ROW_PEND : b.standIn === "failed" ? ROW_FAIL : 0) |
         (busy && (b.greenPaused || 0) > 0 ? ROW_PAUSED : 0);   // ticketPaused: a green card the board says is paused
}
// a working ticket that pauses or wakes while the list is out and still fades by the paused ticket's own motion
// (card-tokens.css); one drawn as the list comes out, at its first draw or while the list was shut changes with a cut
function phonePauseMotion(row: Element, was: number, now: number){
  if (!(was & now & 1) || !((was ^ now) & ROW_PAUSED) || !tickets.classList.contains("drawer-settled")) return;
  pauseRowMotion(row, now & ROW_PAUSED ? "pausing" : "waking");
}
function setRowMarks(row: Element, marks: number){
  const stood = row.classList.contains("pendc") || row.classList.contains("failc");
  for (let i = 0; i < ROW_MARKS.length; i++) row.classList.toggle(ROW_MARKS[i], (marks & (1 << i)) !== 0);
  // the ring or the red arrow of a card the board has not made, and gone once it is: only such a row is looked into
  if (!stood && !(marks & (ROW_PEND | ROW_FAIL))) return;
  const meta = row.querySelector(".tmeta");
  if (meta) standMark(meta, marks & ROW_PEND ? "ring" : marks & ROW_FAIL ? "fail" : "");
}
const TICKET_TAP_MS = 300;
let lastTicketTap: { id: string; project: string; view: string; at: number } | null = null;
function pickTicket(id: string){
  const at = performance.now(), last = lastTicketTap;
  const twice = drawerOpen() && last && last.id === id && selectedId === id &&
    last.project === activeProject && last.view === curView() && at - last.at < TICKET_TAP_MS;
  if (homeOpen) setHome(false);   // a card picked from home is shown on its board
  select(id);                   // the first tap selects immediately, with no double-tap wait
  lastTicketTap = drawerOpen() && !twice ? { id, project: activeProject, view: curView(), at } : null;
  if (twice) closeDrawer();
}
function phoneRow(b: HostBox, marks: number, age: string, short = false, pinned = short): PhoneRowParts{
  const r = h("div", "trow" + (b.id === selectedId ? " on" : "") +
              ROW_MARKS.map((name, i) => (marks & (1 << i) ? " " + name : "")).join("") +
              (short ? " short" : "") + (pinned ? " pinned" : ""));
  const inner = h("div", "trowin");
  appendOmniRowArt(r, inner, b);
  const ttl = h("div", "ttl", b.title);
  inner.appendChild(ttl);
  const meta = h("div", "tmeta");
  const ageEl = h("span", "tage");
  clockText(ageEl, age);
  if (marks & (ROW_PEND | ROW_FAIL)) standMark(meta, marks & ROW_PEND ? "ring" : "fail");
  meta.appendChild(ageEl);   // no agent's name is drawn on a ticket
  inner.appendChild(meta);
  r.appendChild(inner);
  r.appendChild(h("i", "pinmark"));   // the pin, in the paper left of the ticket (card-tokens.css)
  r.dataset.id = b.id;
  const part: PhoneRowParts = { row: r, node: r, ttl, age: ageEl, marks, short };
  // a tap on the folded corner unfolds the ticket; anywhere else on the row
  // selects the card below immediately. a second tap on the same ticket also
  // shuts the list, including touch clicks that never produce a dblclick
  r.addEventListener("click", e => {
    if ((part.marks & ROW_FOLDED) && onFold(r, e)){ lastTicketTap = null; unfoldTicket(b.id); return; }
    // the red arrow on a card that did not get through asks the board again
    if ((e.target as Element | null)?.closest?.(".answretry")){
      const again = createOf(b.id);
      if (again) resendOp(again);
      return;
    }
    pickTicket(b.id);
  });
  return part;
}
function ticketsShown(){
  const at = document.getElementById("tickets");
  return !!at && menuAvailable(at) && (at.classList.contains("live") || at.classList.contains("open"));
}
function renderTickets(state: PhoneBoard, action = "state", shown = ticketsShown()){
  const timing = phoneDeveloperMode ? tracePhone("jobStart", "list") : null;
  try {
    const intent = phoneEnterAgain, heldView = intent && phoneEnterViewKey(intent.id);
    const followed = syncSentView(state);
    if (followed && intent?.id === followed && intent.active && intent.view === heldView)
      intent.view = phoneEnterViewKey(intent.id);
    const sheet = document.getElementById("tiksheet");
    paintViewTabs();
    if (!sheet) return;
    if (shown && !pinStripHeld()){
      let trace = null, began = false, spin = false;
      const touch = () => {
        if (began) return;
        began = true;
        trace = tracePhone("begin", "phase", { action, part: "tickets" });
      };
      const pool = poolOf(state);
      // the pinned strip over the sections, then the sections without the cards it holds
      const strip = paintPhoneStrip(state, pool, touch);
      if (strip.spin) spin = true;
      for (const name of TICKET_VIEWS){
        const pane = sheet.querySelector('.tikpane[data-view="' + name + '"]');
        if (!pane) continue;
        const here = pool.filter(b => viewFilterFor(b, name) && !strip.held.has(b.id)) as PhoneBox[];
        // the list is out and still and its rows are about to stand in another order: where each stood
        // is read first, for the glide after the pass. A pass that moves nothing reads no place
        const was = name === curView() && tickets.classList.contains("drawer-settled") && paneMoves(pane, here) ? paneTops(pane) : null;
        if (paintPhonePane(pane, here, name, touch)) spin = true;
        if (was) paneGlide(pane, was);
      }
      // rows that came, went or moved are marked again; until the rows' size is known none is marked
      if (farStride) markAllFarRows(began);
      else measureFarRowsLater();
      if (spin) syncSpinner();
      if (strip.glide) glideRows(strip.glide);
      if (began) endPhoneTrace(trace, { action, part: "tickets" });
    }
    // keep the sheet on the current section without motion on a poll or first draw;
    // a tab tap owns its own travel
    if (tikTravelIntent == null && tikShownView !== curView()) moveTicketSheet(curView(), false);
  } finally { if (timing) tracePhone("jobEnd", timing); }
}
// a section's rows glide to where a pass leaves them, the 220ms rise of the board's list (paintTicketPane),
// which a card's group moving down or up the list asks for. the section's children are the rows and the
// wrappers of its question cards (questionNode), so a question card's line goes with its row
function paneMoves(pane: Element, pool: PhoneBox[]){
  let at = 0, moves = false;
  for (const node of pane.children){
    const id = (node as HTMLElement).dataset.id;
    if (!id) continue;
    if (pool[at]?.id !== id) moves = true;
    at++;
  }
  return at > 0 && (moves || at !== pool.length);
}
function paneTops(pane: Element){
  const tops: Record<string, number> = {};
  for (const node of pane.children){
    const id = (node as HTMLElement).dataset.id;
    if (id) tops[id] = node.getBoundingClientRect().top;
  }
  return tops;
}
function paneGlide(pane: Element, was: Record<string, number>){
  glideFrom(pane.children as HTMLCollectionOf<HTMLElement>, was);   // card-logic.js: one layout for every row
}
// ---- the pinned strip -----------------------------------------------------------------
// the cards the reader pinned (pinnedStrip, card-logic.js), one short row each in the order they
// were pinned, in #tikpins over the sections, with the question cards that hang under a pinned
// card stepped in under it, joined to it by the line, as they stand in Doing (questionNode),
// drawn again only when what its rows show changes. held is their ids, question cards
// included, which the sections leave out; spin says a pinned card is working, for the
// list's clock; glide is where the rows stood before, when the cards in the strip are not the
// ones it held and the list is out and still, for glideRows to move the rows that stay on the
// page to where they now stand. a section whose every card is pinned says nothing of being empty
function paintPhoneStrip(state: PhoneBoard, pool: readonly HostBox[], touch: () => void){
  const strip = document.getElementById("tikpins"), list = document.getElementById("tiklist");
  const none = { held: new Set<string>(), spin: false, glide: null as Record<string, number> | null };
  if (!strip || !list) return none;
  const { cards: pinned, shape } = pinnedStrip(state, pool);
  const held = new Set(pinned.map(b => b.id));
  const shown = pinned.map(b => {
    const s = queueState(b);
    const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
    // a question card under a pinned card is a short row like the pinned card, whatever state it is in
    const kid = shape.get(b.id) || null, short = !kid || !!kid.short;
    return { b, busy, kid, short, marks: rowMarks(b, s, busy), age: b.standIn ? "" : busy ? spinGlyph(b.id, b) : shortAge(ticketTs(b)) };
  });
  const ids = pinned.map(b => b.id).join(",");
  const sig = shown.map(r => r.b.id + "." + r.marks + "." + (r.busy ? "~" : r.age) + "." + r.b.title +
    (r.kid ? (r.kid.last ? "K" : "k") + (r.short ? "s" : "") : "") + (r.b.id === selectedId ? "!" : "")).join("|");
  let glide = null;
  if (strip.dataset.sig !== sig){
    touch();
    if (strip.dataset.ids !== ids && tickets.classList.contains("drawer-settled")) glide = rowTops();
    strip.dataset.sig = sig;
    strip.dataset.ids = ids;
    const keep = strip.scrollTop;
    strip.textContent = "";
    // the marks the strip's rows were drawn with, to tell a row that pauses or wakes from one that is new to it
    const stood: Record<string, number> = JSON.parse(strip.dataset.marks || "{}");
    const drawn: Record<string, number> = {};
    for (const r of shown){
      const part = phoneRow(r.b, r.marks, r.age, r.short, !r.kid);
      strip.appendChild(questionNode(part.row, r.kid));
      if (r.b.id in stood) phonePauseMotion(part.row, stood[r.b.id], r.marks);
      drawn[r.b.id] = r.marks;
    }
    strip.dataset.marks = JSON.stringify(drawn);
    strip.scrollTop = keep;
    strip.classList.toggle("on", shown.length > 0);
    list.classList.toggle("pins", shown.length > 0);
    watchPinStrip(strip);
  }
  for (const pane of document.querySelectorAll<HTMLElement>("#tiksheet > .tikpane")){
    const all = pool.filter(b => viewFilterFor(b, pane.dataset.view!));
    pane.classList.toggle("allpinned", all.length > 0 && all.every(b => held.has(b.id)));
  }
  return { held, spin: shown.some(r => r.busy), glide };
}
// the strip is .fits while its rows all stand inside it, and then clips only past the open row's
// shade (m.html): scrolling, it clips at its edge, 12 under its last row or less where its cap cuts
// into that air (four pins on a small phone left 2), so the open last row's shade, 24 deep, ended
// there in a straight line. the box is the same either way. it is read when the strip or a row in
// it changes size, each row watched from when it is drawn, so it is read after layout and lays
// nothing out. a row gliding in (glideRows, card-logic.js) slides up from where it stood in the
// list, under the strip's edge, so while one glides the strip clips at its edge as before and is
// read again when the glide ends
let pinFit: ResizeObserver | null = null;
function fitPinStrip(){
  const strip = document.getElementById("tikpins"), last = strip?.lastElementChild as HTMLElement | null | undefined;
  if (!strip) return;
  let gliding = false;
  for (const row of Array.from(strip.querySelectorAll(".trow"))){
    const glide = rowGlides.get(row);
    if (glide?.playState === "running"){ gliding = true; glide.finished.then(fitPinStrip, fitPinStrip); }
  }
  const fits = !gliding && !!last && last.offsetParent === strip && last.offsetTop + last.offsetHeight <= strip.clientHeight;
  if (strip.classList.contains("fits") !== fits) strip.classList.toggle("fits", fits);
}
function watchPinStrip(strip: HTMLElement){
  if (typeof ResizeObserver !== "function") return;
  pinFit = pinFit || new ResizeObserver(fitPinStrip);
  pinFit.disconnect();
  pinFit.observe(strip);
  for (const row of Array.from(strip.children)) pinFit.observe(row);
}
// ---- pinning a ticket -------------------------------------------------------------------
// a finger held on a ticket in the list lifts it over a dim, with Pin or Unpin under it (over it
// where there is no room under), as a long press does in the apps the phone's rows are drawn
// after. a finger that moves further than PIN_SLOP, or lifts, before PIN_PRESS_MS is a tap or a
// scroll and gets nothing. the finger's lift then closes nothing and picks nothing: the click it
// ends in is taken. a card in Done cannot be pinned, so its rows offer nothing. a tap on the pin
// a pinned ticket wears unpins the card, as a click on it does on the Mac (pinTapRow, below)
const PIN_PRESS_MS = 480, PIN_SLOP = 10;
const PIN_TAP_SLOP = 3;   // a tap a little above or below a pinned row's pin box still unpins: the gap between two rows is its own
let pinPress: { id: string; x: number; y: number; timer: number } | null = null;
let pinMenu: { id: string; layer: HTMLElement } | null = null;
// the finger that held a pinned ticket of the strip until the menu came, and is still down: it may yet slide
// and take the ticket up (pinArm); once it has, the ticket follows it until it lifts (pinDragging)
let pinArm: { row: HTMLElement; y: number } | null = null;
let pinDragging = false;
function pinPressEnd(){
  if (!pinPress) return;
  clearTimeout(pinPress.timer);
  pinPress = null;
}
function pinMenuShut(){
  if (!pinMenu) return;
  pinMenu.layer.remove();
  pinMenu = null;
}
function pinRowAt(target: EventTarget | null){
  const row = (target as Element | null)?.closest?.<HTMLElement>("#tiklist .trow");
  return row && row.dataset.id && !row.classList.contains("donec") ? row : null;
}
// the pinned ticket whose pin a tap fell on, or null. the pin stands in the paper left of its ticket, outside
// the row's own box, and its .pinmark takes no touch (card-tokens.css), so a tap there lands on the list, not
// on the row: it is found by where it fell. the pin is 12.5 px, so the whole of the .pinmark's box, from the
// screen's edge to the ticket's, the row's height and a little more, is the place a thumb can hit. a question
// card shows no pin (its .pinmark is not drawn, so it has no box), and an unpinned ticket shows none either
function pinTapRow(x: number, y: number){
  for (const row of document.querySelectorAll<HTMLElement>("#tiklist .trow.pinned")){
    if (!row.dataset.id) continue;
    const box = row.querySelector(":scope > .pinmark")?.getBoundingClientRect();
    if (box && box.width > 0 && x >= box.left && x <= box.right && y >= box.top - PIN_TAP_SLOP && y <= box.bottom + PIN_TAP_SLOP) return row;
  }
  return null;
}
function pinMenuOpen(row: HTMLElement){
  pinMenuShut();
  const id = row.dataset.id!, on = pinShown(id);
  const rect = row.getBoundingClientRect();
  const layer = h("div", "pinlayer");
  const shade = h("div", "pinshade");
  const lift = h("div", "pinlift");
  lift.style.cssText = "left:" + rect.left + "px; top:" + rect.top + "px; width:" + rect.width + "px; height:" + rect.height + "px";
  const copy = row.cloneNode(true) as HTMLElement;
  copy.classList.remove("on", "pinhot", "drawer-pick");
  copy.style.width = rect.width + "px";
  copy.style.height = rect.height + "px";
  lift.appendChild(copy);
  const menu = h("div", "qn-glass pinmenu on");
  menu.setAttribute("role", "menu");
  const item = h("button", "pinrow");
  item.type = "button";
  item.setAttribute("role", "menuitem");
  item.innerHTML = (on ? PIN_OFF_ICON : PIN_ICON) + "<span>" + (on ? "Unpin" : "Pin") + "</span>";
  menu.appendChild(item);
  layer.append(shade, lift, menu);
  document.body.appendChild(layer);
  const mh = menu.getBoundingClientRect().height, mw = menu.getBoundingClientRect().width;
  const below = rect.bottom + 10 + mh < innerHeight - 20;
  menu.style.left = Math.max(10, Math.min(rect.left, innerWidth - mw - 10)) + "px";
  menu.style.top = (below ? rect.bottom + 10 : Math.max(10, rect.top - 10 - mh)) + "px";
  pinMenu = { id, layer };
  requestAnimationFrame(() => layer.classList.add("on"));
  shade.addEventListener("click", () => pinMenuShut());
  item.addEventListener("click", () => { pinMenuShut(); setPin(id, !on); });
}
// ---- the rows far from where a section is scrolled -----------------------------------
// every row of all four sections stays in the page, and drawing them all is what made the
// first trip to Done after a load slow: the style and layout of about 6,700 elements in one
// frame. a row more than FAR_ABOVE list heights above where its section is scrolled to, or
// more than FAR_BELOW below it, is marked .far, and the stylesheet (m.html) keeps what is
// inside it out of style, layout and paint. the row keeps its box and its fixed size, so
// everything that walks, measures or scrolls to rows reads what it always read. that size
// is one of two, a full row's or a short row's (a pinned card, a question card that does not wait on the reader),
// and each row is counted at its own, so the rows below a short one are never taken for
// higher than they stand, and a row standing in the list is never marked. a row that
// is not marked is drawn as it was, so a mark that is missed or late costs a drawing and
// never leaves a ticket empty. a section's marks follow its scroll, its rows as they come,
// go and move (renderTickets), the section about to be drawn (tikBeforeDraw,
// card-logic.js), which is out of layout and is marked at the place it was left at, and
// the list's height and the section once it is drawn, read before the frame is painted
const FAR_ABOVE = 1.5, FAR_BELOW = 2.5;
const SHORT_ROW = .62;   // a short row's share of a full one: the .62 of .trow.short in m.html
let farStride = 0, farShort = 0, farPad = 0, farWell = 0, farWaiting = false;   // a full row and its gap, a short row and its gap, a section's top padding and the list's height in px; 0 until measured
const farPlace = new WeakMap<Element, number>();   // section -> where it was last seen scrolled to
const farKept = new WeakMap<Element, string>();    // section -> the marks it holds: its first and last drawn row, and its row count
// a section the sheet draws, or any section while the sheet is not cutting them (tikDrawSections, card-logic.js)
function paneDrawn(pane: Element){
  return pane.classList.contains("tikon") || !pane.parentElement?.classList.contains("tikcut");
}
// one section's marks. `again` marks every row, for rows that came, went or moved; without it a section
// whose drawn stretch is the one it was marked for is left alone
function markFarRows(pane: Element, again = false){
  if (!farStride) return;
  // a section out of layout reads 0 from its scroll place, so the place it was left at stands for it
  if (paneDrawn(pane)) farPlace.set(pane, pane.scrollTop);
  const at = farPlace.get(pane) || 0;
  const first = Math.floor((at - FAR_ABOVE * farWell - farPad) / farStride);
  const last = Math.ceil((at + FAR_BELOW * farWell - farPad) / farStride);
  const nodes = pane.children, kept = first + " " + last + " " + nodes.length;
  if (!again && farKept.get(pane) === kept) return;
  farKept.set(pane, kept);
  // the stretch is the one full rows would stand in. each row is placed by the rows above it, so many full
  // and so many short, and is far only when it stands wholly outside the stretch. with no short row this
  // marks the rows before `first` and after `last`, as counting full rows alone does
  const from = farPad + first * farStride, to = farPad + last * farStride;
  let fulls = 0, shorts = 0;
  for (let i = 0; i < nodes.length; i++){
    // in Doing a question card's row stands in a .qkid, the same height as the row
    const row = nodes[i].classList.contains("trow") ? nodes[i] : nodes[i].firstElementChild;
    if (!row || !row.classList.contains("trow")) continue;
    const top = farPad + fulls * farStride + shorts * farShort;
    if (row.classList.contains("short")) shorts++; else fulls++;
    const far = farPad + fulls * farStride + shorts * farShort <= from || top > to;
    if (row.classList.contains("far") !== far) row.classList.toggle("far", far);
  }
}
function markAllFarRows(again = false){
  for (const pane of document.querySelectorAll("#tiksheet > .tikpane")) markFarRows(pane, again);
}
// a full row's and a short row's pitch, a section's top padding and the list's height, read off a section that is drawn
function measureFarRows(){
  const well = document.getElementById("tiklist");
  if (!well) return false;
  const pane = Array.from(document.querySelectorAll<HTMLElement>("#tiksheet > .tikpane")).find(p => paneDrawn(p) && p.querySelector(".trow"));
  // a full row's size is read off the first row that is not short; a section of short rows only gives it by its first row's
  const row = pane?.querySelector<HTMLElement>(".trow:not(.short)") || pane?.querySelector<HTMLElement>(".trow");
  if (!pane || !row || !row.offsetHeight) return false;
  // the row's size as laid out, a fraction of a pixel where the page is scaled, and not
  // offsetHeight, which rounds it and puts the last of a thousand rows hundreds of pixels out
  const style = getComputedStyle(pane), gap = parseFloat(style.rowGap) || 0;
  const tall = parseFloat(getComputedStyle(row).height) || row.offsetHeight;
  const full = row.classList.contains("short") ? tall / SHORT_ROW : tall;
  farStride = full + gap;
  farShort = full * SHORT_ROW + gap;
  farPad = parseFloat(style.paddingTop) || 0;
  farWell = well.clientHeight || innerHeight;
  return true;
}
// the rows' size is read once the list has been drawn, after the work that drew it and
// never in the middle of it: read there, it forced a whole layout in the middle of the
// open's commit and made the first open about four times slower
function measureFarRowsLater(){
  if (farWaiting) return;
  farWaiting = true;
  setTimeout(() => {
    farWaiting = false;
    if (measureFarRows()) markAllFarRows(true);
  }, 0);
}
// ---- end of the far rows ------------------------------------------------------------
// each button writes the view of the project being looked at, and nothing else:
// another project keeps whatever view was chosen for it, and one that has never
// been given a view opens on doing
function setView(v: string){
  if (!setTicketViewOf(activeProject, v)) return;
  chooseTicketNames(v);
  lastTicketTap = null;
  dropResponseScroll();
  cancelAutoNext();
  paintViewTabs();
  // the render holds the sheet where it is; the travel then animates it from its
  // live position to the chosen section, across any middle section
  tikTravelIntent = v;
  if (lastState) renderTickets(lastState);
  tikTravelIntent = null;
  moveTicketSheet(v, true);
}
document.getElementById("tv-todo")!.addEventListener("click", () => setView("todo"));
document.getElementById("tv-docked")!.addEventListener("click", () => setView("docked"));
function pageTicketNames(side: number){
  if (drawerOpen() && tickets.classList.contains("drawer-settled")) slideTicketNames(side);
}
document.getElementById("tik-page-back")!.addEventListener("click", () => pageTicketNames(0));
document.getElementById("tik-page")!.addEventListener("click", () => pageTicketNames(1));
document.getElementById("tv-deferred")!.addEventListener("click", () => setView("deferred"));
document.getElementById("tv-done")!.addEventListener("click", () => setView("done"));
// press feedback, as on the board: every name, selected or not, takes .pressed
// while a finger, pointer or Enter/Space holds it, and the stylesheet eases a
// modest inset shade in over 80ms and back out over 160ms. a phone tap is often
// shorter than the press-in, so .pressed holds for at least those 80ms and the
// dip still shows before it rises. selection stays with the tap handlers above.
// the two arrows beside the names take it the same way, on their square
{
  const PRESS_MIN = 80;
  for (const name of document.querySelectorAll<HTMLElement>("#tikhead .tvb, #tikhead .tik-page")){
    let since = 0, timer = 0;
    const press = () => {
      clearTimeout(timer);
      since = performance.now();
      name.classList.add("pressed");
    };
    const release = () => {
      if (!name.classList.contains("pressed")) return;
      clearTimeout(timer);
      timer = setTimeout(() => name.classList.remove("pressed"), Math.max(0, since + PRESS_MIN - performance.now()));
    };
    name.addEventListener("pointerdown", press);
    for (const type of ["pointerup", "pointercancel", "pointerleave", "blur"]) name.addEventListener(type, release);
    name.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) press(); });
    name.addEventListener("keyup", e => { if (e.key === "Enter" || e.key === " ") release(); });
  }
}
document.getElementById("tikadd")!.addEventListener("click", e => { if (dockStill()) createCard(e); });
// the click a swipe on the names ends with is not a tap on the name under it (suppressNamesClick, set by the
// drawer's swipe below); a keyboard press has no detail and is never held back
document.getElementById("tikhead")!.addEventListener("click", e => {
  if (!suppressNamesClick || !e.detail) return;
  suppressNamesClick = false;
  e.stopPropagation();
  e.preventDefault();
}, true);
// the card held in its place after a send (holdListOrder) takes its real place on
// a tap in the list; the cards around the one on show are the new neighbours once it has
installHeldOrder(document.getElementById("tickets"), () => {
  if (!lastState) return;
  renderTickets(lastState);
  reachLater();
});

// ---- the two menus, and the one motion they share --------------------------------
// the card list is pulled out from the left edge and the settings from the
// right. one number, the fraction a menu is out by, drives all of what moves
// for it. for the card list it is --list-v, written on the card, on the list and
// on the window the list is seen through: the card goes down while the list
// comes in from the left, on the one fraction, so a finger carries both and a swipe
// turned back part way turns both back together. for the settings it is their
// sideways travel, the weight of the shade they cast, the shade over the page,
// and how far the page itself draws back towards the middle of the screen.
// everything that moves is a transform or an opacity, so nothing is laid out
// again while it does, and nothing is timed by the script: a finger is followed
// at the pace the screen delivers it, and a release hands the rest to the
// stylesheet's transitions. the settings' run is 550ms, on an ease in and out
// when begun by a tap and an ease out when a drag lets go part way; the list's
// is a spring that slows into place, worked out for each run (listSpring). the
// list accepts a short flick or a deliberate drag; the settings still settle
// at halfway
const page = document.getElementById("page")!;
const cardPane = document.getElementById("pane")!;
const tickets = document.getElementById("tickets")!;
const tikwin = document.getElementById("tikwin")!;
// the list's two arrows, which take its fraction too (their own fade)
const tikArrows = ["tik-page-back", "tik-page"].map(id => document.getElementById(id)!).filter(Boolean);
const settings = document.getElementById("settings")!;
const scrim = document.getElementById("scrim")!;
const menus = [tickets, settings];   // the left one first: the drag reads the side off each
// Every menu entry, paint and reading uses this policy. Home has no project
// ticket list; the settings remain available in either place.
function menuAvailable(panel: HTMLElement){ return panel !== tickets || !homeOpen; }
let ticketDrawerRun = 0;
function settleTicketDrawer(){
  const run = ticketDrawerRun;
  // Read the actual transitions, including reversals and zero-distance runs.
  // The window and card must finish too, since they uncover the ticket box.
  const moving = [tickets, tikwin, cardPane].flatMap(el => el.getAnimations())
    .filter(animation => animation.transitionProperty === "transform" || animation.id === "list-run");
  Promise.all(moving.map(animation => animation.finished)).then(() => {
    if (run === ticketDrawerRun && drawerOpen() && !document.body.classList.contains("menudrag"))
      tickets.classList.add("drawer-settled");
  }, () => {});   // a cancelled opening never enables its arrows
}
// the ticket and the plus are switched off on home together, and said to be
// so; the row's sheet eases them there and back
function syncMenuAvailability(){
  const off = String(!menuAvailable(tickets));
  for (const id of ["tikbtn", "tikadd"]) document.getElementById(id)!.setAttribute("aria-disabled", off);
  for (const panel of menus){
    if (menuAvailable(panel)) continue;
    cancelMenuDrag(panel);
    lastTicketTap = null;
    dropResponseScroll();
    panel.classList.remove("open");
    if (panel === tickets) stopList();
    paintMenu(panel, 0);
  }
}
// the settings are the page card-logic.js builds, seated in this panel as its
// list of sections and always in its narrow form, since the panel is never wider
// than 289px whatever the window. its back mark goes from a section to the list;
// the shade and a swipe shut the panel
if (macHost) {
  // Mac capabilities stay in the retained host; the ordinary phone has no
  // extra section. There is no loopback sign-in or phone push subscription.
  document.getElementById("signout")!.style.display = "none";
  const notifications = document.querySelector<HTMLElement>('#setsrc [data-section="notifications"]')!;
  notifications.hidden = true;
}
const settingsView = settingsPage(document.getElementById("setpage")!, document.getElementById("setsrc")!, {
  close: () => hideMenu(settings),
  mac: true,   // the Mac page's look: marks, grey boxes, no second heading
  narrow: { matches: true },
});
if (macHost) {
  document.querySelector('#setpage [data-section="notifications"]')!.style.display = "none";
}
for (const panel of menus) panel.addEventListener("transitionend", e => {
  if (e.target === panel && e.propertyName === "transform")
    tracePhone("note", "drawer", { side: panel.dataset.side, phase: "end", shown: panel.classList.contains("open") });
});
// how far a menu's leading edge travels from off the page to where it rests: the
// list's outer edge from the page's left edge (from its right edge when the
// drawer comes in from the right, with the magic box), the settings' own width,
// read to the fraction of a pixel it is drawn at. a finger is measured against
// it, so the edge stays under the finger
function menuTravel(panel: HTMLElement){
  if (panel !== tickets) return panel.getBoundingClientRect().width;
  return tickets.dataset.side === "right" ? tikwin.clientWidth - tickets.offsetLeft : tickets.offsetLeft + tickets.offsetWidth;
}
function menuSign(panel: HTMLElement){ return panel.dataset.side === "right" ? -1 : 1; }   // direction the panel enters
function menuOut(){ return menus.find(p => menuAvailable(p) && p.classList.contains("open")) || null; }
// how far in the page draws with the settings the whole way out: the share of
// its size it already gives up at rest, --sink in the sheet, read from there so
// the two cannot differ. enough to read as a step back, and little enough that
// the words on it are not noticeably smaller
const PAGE_SINK = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sink"));
// how far down the card goes with the list out. the most it may is the room,
// a share of the screen's height, which the list is laid out in. the card's
// own translate takes lengths and its percentages are of its own size, so the
// room is written on the page in pixels, and again only when the screen's
// height changes. the drop is the room less what the section on show leaves
// spare under its last ticket (listSlack): the smaller of the room and what
// the list's own rows need, read off the list as it is laid out and never
// counted, so an empty section still opens onto its names and arrows. it is
// written on the three parts that move by it. the list fits as it comes on
// show (paintMenu); out and at rest, a ticket come or gone or another section
// glides it to its new drop on its own spring from rest; on the move, under a
// finger or on a run, it fits once it is at rest again.
// the pinned strip grows to hold every pin and never scrolls (20261204), so with many pins it would
// leave the section nothing: the room grows by what the list lacks to keep PIN_KEEP tickets in view
// (pinExtra), as far as the card's title still shows (PIN_REACH of the screen's height), and the
// card goes down by as much. with the strip's pins gone the room is the share it was
const LIST_DROP = 0.55;
const PIN_KEEP = 3;       // tickets the list keeps in view under the pinned strip
const PIN_REACH = 0.27;   // the most the room grows for it, a share of the screen's height
let listRoom = 0, listDrop = 0, listExtra = 0;
let listSlack = () => 0;   // measured with the sections, after the list's fades
// how far the drawer stands lifted (--tik-lift), so its gaps over and under
// come out as the faces want (the magic box's script, at the foot, says how
// far: listLiftAt). it is worked out with the drop, before any run is
// planned, so every run carries it from its first frame (playList,
// drawerSwapFace) and the drawer never moves once it has landed
let listLift = 0;
let listLiftAt = () => 0;
function liftList(px: number){
  listLift = +px.toFixed(2);
  tickets.style.setProperty("--tik-lift", listLift.toFixed(2) + "px");
}
function dropList(px: number){
  listDrop = +px.toFixed(2);
  for (const el of [cardPane, tikwin, tickets]) el.style.setProperty("--list-drop", listDrop + "px");
}
// the margin left of a ticket, from the screen's edge to the drawer's: where the drawer is laid, less
// the shift its run puts on it, so it holds while the drawer moves. the settings draw the page back
// from its middle (--page-scale), the drawer with it, so a measure taken while they go (the list
// pulled out as they shut) is taken back to the page's own size. it is written only when it moves by
// half a pixel or more. WebKit reports the drawer's edge through its transform with a rounding of its own,
// so the shut drawer and the open one measure 0.09px apart (28.197 against 28.109 on the iPhone Simulator),
// and --pin-margin inherits: written each time, every open's first move and every landing restyled the
// whole page, 10,765 elements and 88ms on the Simulator. half a pixel moves the pin a quarter of one; a
// new width or text size moves it further
const PIN_MARGIN_STEP = .5;
let pinMargin = -1;
function fitPinMargin(){
  const back = new DOMMatrix(getComputedStyle(page).transform).a, box = page.getBoundingClientRect(), mid = box.left + box.width / 2;
  const m = +((tickets.getBoundingClientRect().left - mid) / back + mid - new DOMMatrix(getComputedStyle(tickets).transform).m41).toFixed(2);
  if (!(Math.abs(m - pinMargin) < PIN_MARGIN_STEP)){ pinMargin = m; page.style.setProperty("--pin-margin", m + "px"); }
}
// what the room must grow by (in pixels, written on the page with it) for the section on show to keep
// PIN_KEEP tickets, or all it has if that is fewer, in view under the pinned strip: the list's height
// less where its section stands, against what that section wants. the box takes all of what the room
// grows by (--list-extra), so the list is as much taller. what the room already grew by is added
// back, so a read is the same whether or not it has run
function pinExtra(){
  const strip = document.getElementById("tikpins"), list = document.getElementById("tiklist");
  if (!strip || !list || !strip.classList.contains("on")) return 0;
  const pane = drawerPane();
  if (!pane) return 0;
  const cs = getComputedStyle(pane), rows = Array.from(pane.children) as HTMLElement[];
  const gap = parseFloat(cs.rowGap) || 0, top = rows.slice(0, PIN_KEEP);
  const kept = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) +
    top.reduce((sum, el) => sum + el.offsetHeight, 0) + Math.max(0, top.length - 1) * gap;
  const want = Math.min(pane.scrollHeight, kept);
  const at = list.getBoundingClientRect(), k = at.height / (list.offsetHeight || 1) || 1;
  const lack = (pane.getBoundingClientRect().top - at.top) / k + want - list.offsetHeight;
  const most = Math.round(document.body.clientHeight * PIN_REACH);
  return Math.max(0, Math.min(most, Math.ceil(listExtra + lack - .5)));
}
function fitList(now?: boolean, idle?: boolean){
  fitPinMargin();
  // shut or on the move: it fits as it comes on show, or once it is out and at rest
  if (!now && (!tickets.classList.contains("drawer-settled") || listPlay.some(a => a.playState === "running"))) return;
  const base = Math.round(document.body.clientHeight * LIST_DROP);
  const extra = listRoom ? pinExtra() : 0, room = base + extra, grew = extra !== listExtra;
  listExtra = extra;
  // --list-extra is what the strip's pins added to the room: the box is as much taller, and its top stays where it stood
  if (room !== listRoom){ listRoom = room; page.style.setProperty("--list-room", room + "px"); }
  if (grew) page.style.setProperty("--list-extra", extra + "px");
  const lifted = listLift;
  liftList(listLiftAt());
  const drop = room - listSlack(), was = listDrop, up = Math.abs(listLift - lifted);
  if (!(Math.abs(drop - was) >= .5) && !(up >= .5)) return;
  if (now) return dropList(drop);
  listRun = listSpring(0, 1, 0, Math.max(Math.abs(drop - was), up))!;
  const keyed = LIST_KEYED && !LIST_CALM?.matches;
  Object.assign(listRun, { keyed, fit: [was, drop], lift: [lifted, listLift], until: performance.now() + listRun.ms + (keyed ? LIST_SETUP_MS : 0) });
  document.body.classList.toggle("listkeys", keyed);
  if (LIST_EASED) for (const el of [cardPane, tickets, tikwin]){
    el.style.setProperty("--drawer-run-ms", listRun.ms + "ms");
    el.style.setProperty("--drawer-run-ease", listRun.ease);
  }
  dropList(drop);
  playList();
}
fitList(true);
addEventListener("resize", () => { fitList(); warmBoxFit(); });
addEventListener("orientationchange", () => { fitList(); warmBoxFit(); });
// how the list runs, after a tap or a release: the slowdown of a reference
// app's jump to the latest message (its createGlide), a weight on a
// damped spring. its damping is held just over critical, so it slows into its
// rest and can never pass it: no fixed clock and no bounce. the stiffness is
// the reference's on a 700px chat, its 25px/ms over three screens. the spring
// starts at the speed the list already has: none after a tap, the finger's
// after a release, and the run's own when a tap turns a run round. a finger
// faster than the spring can take in the room left would carry the list past
// its rest, so the spring is stiffened just enough to land without passing; a
// run whose speed would carry it off the far end starts from rest instead. it
// lands as the reference does, once the part that travels furthest is under a
// pixel out and crawling. it is played through the spring's own positions,
// never a quarter of a pixel off them, with straight lines between. a run from
// rest is played as keyframes, which the phone's graphics system runs on its
// own: a linear() curve on a transition is played by the page frame by frame
// and stops whenever the page is busy (on the iOS Simulator a page busy for
// 150ms held the card still for 150ms, then jumped it 190px). a run already
// moving, after a release or a turn, keeps the stylesheet's linear() curve:
// starting keyframes costs the graphics system a frame or two, which a run
// from rest waits out (playList) but a moving one cannot (on the Simulator a
// release held still for 70 to 100ms with keyframes, then jumped 70 to 96px,
// where the curve carried on from the finger)
const LIST_SPRING = 25 / (3 * 700), LIST_DAMPING = 1.02;   // per ms, and the damping ratio
const LIST_CAP = 25;                                       // px/ms, the reference's top speed
const LIST_LAND_PX = 1, LIST_LAND_SPEED = .05;            // px and px/ms: landed
// the list's close after Enter picks a card lands in this long: the card's own swipe, .24s (#pane's
// transition), on the same spring made stiffer; every other run keeps the reference's stiffness
const LIST_QUICK_MS = 240;
let listQuick = false;   // the close being asked for is an Enter's
const LIST_EASE_PX = .25;                                  // px the curve may stray between its points
const LIST_EASED = typeof CSS !== "undefined" && !!CSS.supports?.("transition-timing-function", "linear(0, 1)");
const LIST_KEYED = LIST_EASED && typeof cardPane.animate === "function";
// the most a run from rest waits for its first frame (playList), allowed for
// wherever the run's end is counted from its start
const LIST_SETUP_MS = 200;
const LIST_CALM = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let listRun: PhoneListRun | null = null;   // the run being played
// the box being put away by its cross, in the drawer that is shutting: the next run out to
// shut keeps the box where it is, to fade out in place (phoneMagicOff), not to slide away
let boxFading = false;
let listPlay: Animation[] = [];    // its keyframes, when it is played as keyframes: the list's own first
const listLandings: (() => void)[] = [];   // called as keyframes land, which a transitionend says for a transition
// a run of the fraction from `from` to `to`, leaving at `speed` (fraction per ms,
// signed like the fraction), where a whole fraction is `px` of the furthest travel
function listSpring(from: number, to: number, speed: number, px: number, quick = false): PhoneListRun | null{
  const room = Math.abs(to - from), sign = Math.sign(to - from);
  if (!(room > 0)) return null;
  const spread = Math.sqrt(LIST_DAMPING * LIST_DAMPING - 1);
  let gain = 1;   // the spring's stiffness over the reference's; a quick run raises it until it lands in time
  const spring: (toward: number) => ListSpringPath = toward => {
    const w = Math.max(LIST_SPRING * gain, toward / (room * (LIST_DAMPING + spread)));
    const fast = w * (LIST_DAMPING + spread), slow = w * (LIST_DAMPING - spread);
    const a = (toward - slow * room) / (fast - slow), b = (fast * room - toward) / (fast - slow);
    const left: (t: number) => number = t => a * Math.exp(-fast * t) + b * Math.exp(-slow * t);   // still to go
    const rate: (t: number) => number = t => fast * a * Math.exp(-fast * t) + slow * b * Math.exp(-slow * t);   // toward the rest
    let ms = 0, most = room;
    while (ms < 5000 && !(left(ms) * px <= LIST_LAND_PX && rate(ms) * px <= LIST_LAND_SPEED)) most = Math.max(most, left(++ms));
    return { ms, left, rate, most };
  };
  if (quick) for (let i = 0; i < 8; i++){
    const ms = spring(0).ms;
    if (ms <= LIST_QUICK_MS) break;
    gain *= ms / LIST_QUICK_MS;
  }
  let run = spring(Math.min((speed || 0) * sign, LIST_CAP / px));
  if (run.most > (sign > 0 ? to : 1 - to)) run = spring(0);
  const { ms, left, rate } = run;
  // the spring's place each millisecond, and the fewest of them that keep the
  // straight lines between within LIST_EASE_PX of it. the first line is one
  // millisecond long, so the run leaves at the speed it was handed and not at
  // the average of a longer stretch
  const at: number[] = [];
  for (let t = 0; t <= ms; t++) at.push(t < ms ? 1 - left(t) / room : 1);
  const near = LIST_EASE_PX / (px * room);
  const fits = (i: number, j: number) => {
    for (let k = i + 1; k < j; k++) if (Math.abs(at[i] + (at[j] - at[i]) * (k - i) / (j - i) - at[k]) > near) return false;
    return true;
  };
  const stops = ms > 1 ? [0, 1] : [0];
  for (let i = stops[stops.length - 1]; i < ms;){
    let lo = i + 1, hi = ms;
    while (lo < hi){ const mid = (lo + hi + 1) >> 1; if (fits(i, mid)) lo = mid; else hi = mid - 1; }
    stops.push(i = lo);
  }
  return { from, to, ms,
    ease: ms ? "linear(" + stops.map(t => +at[t].toFixed(5) + " " + +(100 * t / ms).toFixed(3) + "%").join(", ") + ")" : "linear",
    // [share of the run, fraction] at each point the keyframes pass through
    points: stops.map(t => [ms ? t / ms : 1, t < ms ? from + (to - from) * at[t] : to]),
    at: t => t < ms ? to - sign * left(t) : to,
    velocity: t => t < ms ? sign * rate(t) : 0 };
}
// stop the list's keyframes where they are shown: its parts go to what is
// written on them. a refit stopped on its way has the drop it has reached
// written first, so whatever moves the list next leaves from where it stands.
// a change of face stopped on its way ends with the new face alone in place
function stopList(){
  const run = listRun, at = listPlay[0]?.playState === "running" ? Math.max(0, Number(listPlay[0].currentTime) || 0) : null;
  if (run?.fit && at != null) dropList(run.fit[0] + (run.fit[1] - run.fit[0]) * run.at(at));
  tickets.classList.remove("swapface");
  for (const a of listPlay) letRunGo(a);
  listPlay = [];
}
// a run's keyframes put away for good: cancelled, and then taken off the page's
// timeline. Safari keeps every animation that still has its timeline for as long
// as the page is open, cancelled or played out, and with it every keyframe it was
// handed: in the iPhone Simulator each run out or back left about half a megabyte
// behind, so every card picked from the list and every box brought out added a
// megabyte or more that WebKit never gave back, even when short of memory (Nov 24).
// a cancelled run shows nothing and is never played again, so it goes with nothing
// on the screen changed. the timeline is let go only after the cancel: one let go
// while it has played out would read as still running
function letRunGo(a: Animation){
  a.cancel();
  a.timeline = null;
}
// the list is under a finger or on a run (reduced motion runs none)
function listMoving(){
  return document.body.classList.contains("menudrag") || listPlay.some(a => a.playState === "running") ||
    !!listRun && !listRun.keyed && !LIST_CALM?.matches && performance.now() < listRun.until!;
}
// work out the list's run to v and write it on the three parts it moves, ahead
// of the paint that starts it. a release leaves from the fraction the finger
// left and at its speed. otherwise a run still playing is turned round from
// where it is and at the speed it has, after it is held there for a moment
// with no run, so the next starts from that place and is not a reversal the
// browser would shorten. with nothing playing, a tap leaves from rest, and
// that run is played as keyframes (playList)
function planList(v: number, speed: number, released: boolean){
  if (!LIST_EASED) return;
  if (listRun?.fit) stopList();   // a refit is no run of the fraction: it stops where it is, and this leaves from there
  let from = Number(tickets.style.getPropertyValue("--list-v")) || 0, rest = !released;
  if (!released){
    speed = 0;
    const keyed = listPlay[0]?.playState === "running" ? listPlay[0] : null;
    const playing = keyed || tickets.getAnimations().find(a => a.transitionProperty === "opacity");
    if (playing){
      if (listRun && listRun.to === v) return;   // already on its way there
      rest = false;
      // keyframes still waiting for their first frame stand at their start
      const t = Math.max(0, Number(playing.currentTime) || 0), seen = keyed ? NaN : parseFloat(getComputedStyle(tickets).opacity);
      from = Math.max(0, Math.min(1, Number.isFinite(seen) ? seen : listRun ? listRun.at(t) : from));
      if (listRun) speed = listRun.velocity(t);
      stopList();
      const cls = document.body.classList, num = from.toFixed(4);
      cls.add("listhold");
      for (const el of [cardPane, tickets, tikwin, ...tikArrows]) el.style.setProperty("--list-v", num);
      getComputedStyle(tickets).getPropertyValue("opacity");
      cls.remove("listhold");
    }
  }
  stopList();
  // the furthest any part goes: the card's drop, or the list across a screen it is never wider than
  listRun = listSpring(from, v, speed, Math.max(listDrop || 0, innerWidth || 0), listQuick);
  const keyed = !!listRun && rest && LIST_KEYED && !LIST_CALM?.matches;
  // a run played as keyframes also waits out its first frame (playList)
  const ms = listRun ? listRun.ms + (keyed ? LIST_SETUP_MS : 0) : 0;
  if (listRun) Object.assign(listRun, { keyed, until: performance.now() + ms });
  document.body.classList.toggle("listkeys", keyed);
  for (const el of [cardPane, tickets, tikwin, ...tikArrows]){
    el.style.setProperty("--drawer-run-ms", ms + "ms");
    el.style.setProperty("--drawer-run-ease", listRun ? listRun.ease : "linear");
  }
}
// play a run from rest as keyframes on the three parts it moves, from the
// fraction it leaves to the one now written on them. the list's travel across
// and the card's drop are plain pixels at each point; the list's fade and its
// arrows' (their --list-v) take the fraction itself. a refit (fitList) is the
// same spring run on the drop, with the list out the whole way: the card and
// the window go down or up by the change and the list holds still, unfaded,
// with its arrows as they are. the fade stops short of
// whole, at LIST_FADE_TOP: a list that is fading is drawn as one see-through
// group, and a close that starts fully opaque has that group built in its
// first moving frame, where it costs a step (on the Simulator a close's first
// step was 89px, and 47px with the group built in the held frame below)
const LIST_FADE_TOP = .999;
function playList(){
  const run = listRun;
  if (!run || !run.keyed || run.played || !run.ms) return;
  run.played = true;
  // across from the side it comes in from: the left, or the right with the magic box
  const [from, to] = run.fit || [listDrop, listDrop], travel = menuTravel(tickets) * menuSign(tickets);
  // each point's fraction, drop and lift: a refit glides the lift with the
  // drop, and a run out or back keeps the lift the drawer stands at, as the
  // stylesheet does (#tickets), so the keyframes end where the sheet takes over
  const [up, upTo] = run.fit && run.lift || [listLift, listLift];
  const place: (at: number) => [number, number, number] = run.fit ? at => [1, from + (to - from) * at, up + (upTo - up) * at] : v => [v, from, listLift];
  const px: (n: number) => string = n => +n.toFixed(3) + "px";
  const play = (el: HTMLElement, frame: ListFrame) => el.animate(run.points.map(([offset, at]) => ({ offset, ...frame(...place(at)) })),
    { duration: run.ms, easing: "linear", fill: "backwards", id: "list-run" });
  // a refit comes after the run before it has played out, with no stop between: that run is let go here
  for (const a of listPlay) if (a.playState !== "running") letRunGo(a);
  // the box put away by its cross stays where it is, whole, and fades by a fade of its own
  // (phoneBoxFade): the drawer's own run keeps its place against the card and the window and
  // goes nowhere across and never fades
  run.boxFade = boxFading && !run.fit && run.to === 0 && tickets.classList.contains("boxface");
  listPlay = [
    play(tickets, (v, drop, lift) => run.boxFade ? { transform: `translate3d(0px, ${px(-(v * drop + lift))}, 0px)`, opacity: 1 } :
      ({ transform: `translate3d(${px((v - 1) * travel)}, ${px(-(v * drop + lift))}, 0px)`,
      ...run.fit ? {} : { opacity: Math.min(v, LIST_FADE_TOP) } })),
    play(tikwin, (v, drop) => ({ transform: `translate3d(0px, ${px(v * drop)}, 0px)` })),
    play(cardPane, (v, drop) => ({ transform: `translate(0px, ${px(v * drop)})` })),
    ...run.fit ? [] : tikArrows.map(el => play(el, v => ({ "--list-v": v }))),
  ];
  const playing = listPlay;
  playing[0].finished.then(() => {
    if (listPlay !== playing) return;
    tracePhone("note", "drawer", { side: tickets.dataset.side, phase: "end", shown: tickets.classList.contains("open") });
    for (const landed of listLandings) landed();
  }, () => {});
  // the run waits for its first frame to be drawn: that frame shows the list,
  // or builds its fade, and a clock started before it would show the run
  // already some way along (on the Simulator a tap's first frame took 40 to
  // 80ms, and with no wait the card's first step averaged 104px on an open and
  // 119px on a close). the parts stand at the run's start meanwhile
  const now = document.timeline?.currentTime as number | null;
  if (now == null || typeof requestAnimationFrame !== "function") return;
  for (const a of playing) a.startTime = now + 60000;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const at = document.timeline.currentTime;
    if (listPlay === playing && at != null) for (const a of playing) a.startTime = at;
  }));
}
// the one number, painted onto what the menu moves. the list's travel is a
// function of the fraction alone, as is the card's, so a run turned back
// partway turns both back together and on one clock, and a shut list leaves
// the card at exactly where it rests. the settings' travel is written as a
// share of their own width, which is the same shape as the resting value in
// the sheet, and the page's size as a plain scale, so a turn of the phone can
// leave no stale offset or size behind
function paintMenu(panel: HTMLElement, v: number){
  if (!menuAvailable(panel)){ v = 0; panel.classList.remove("open"); }
  const num = v ? v.toFixed(4) : "0";
  if (panel === tickets){
    ++ticketDrawerRun;
    panel.classList.remove("drawer-settled");
    // the list is drawn as it first comes on show, so a tap or a pull opens it
    // onto current rows, and as far as they need. the card on show is still the
    // one on screen, so a card just sent on stays where it stood in the list, as
    // it does in the Mac's list, until another card is shown or a row is tapped
    // (holdListOrder, card-logic.js). it opens on that card's ticket
    // (centreShownTicket), set here before the list is drawn. the fit it makes with the box
    // face out is made only if what that fit stands on changed since it was read at rest
    // (warmList, fitList in the box's drawer)
    if (v > 0 && !panel.classList.contains("live")){
      if (lastState) renderTickets(lastState, "drawer", true);
      fitList(true);
      if (lastState) centreShownTicket();
    }
    cardPane.style.setProperty("--list-v", num);
    tickets.style.setProperty("--list-v", num);
    tikwin.style.setProperty("--list-v", num);
    for (const el of tikArrows) el.style.setProperty("--list-v", num);
  } else {
    // the settings come out on their list
    if (v && !panel.classList.contains("live")) settingsView.reset();
    panel.style.setProperty("--shift", ((1 - v) * 100).toFixed(3) + "%");
    scrim.style.setProperty("--scrimv", num);
    page.style.setProperty("--page-scale", (1 - PAGE_SINK * v).toFixed(5));
    panel.style.setProperty("--panel-depth", num);   // how far off the page it stands
  }
  panel.classList.toggle("live", v > 0);   // and the other one is not on show at all
  const cls = document.body.classList;
  cls.toggle("listout", tickets.classList.contains("live"));
  cls.toggle("setout", settings.classList.contains("live"));
  cls.toggle("menuout", menus.some(p => p.classList.contains("live")));
}
// Release editor focus so the phone can dismiss its keyboard before a drawer
// opens. The same editing test also controls keyboard viewport clearance.
function dismissEditor(){
  const at = document.activeElement;
  if (!editing() || !at || typeof at.blur !== "function") return;
  const trace = tracePhone("begin", "phase", { action: "drawer", part: "blur" });
  letGo(at, "dismissEditor");
  endPhoneTrace(trace, { action: "drawer", part: "blur" });
}
// a run, begun by a tap or by the release of a drag. the settings' release runs
// on the ease out, a tap on the ease in and out; the stylesheet states both for
// every layer that moves, under body.menurelease for the release. the list's run
// is its spring, leaving at `speed`, the finger's on a release (planList), and
// a run from rest is played as keyframes (playList). the drag's dress comes
// off first, after the drag's last position has been settled, so what follows
// is a run from where the finger left it and not a jump
function runMenu(panel: HTMLElement, v: number, release: boolean | undefined, speed = 0){
  lastTicketTap = null;
  if (!menuAvailable(panel)) return;
  dropResponseScroll();
  // Closing a menu leaves focus alone. Opening one shuts the project list.
  if (v > 0){ dismissEditor(); closeProjects(); }
  const cls = document.body.classList, dragged = cls.contains("menudrag");
  if (dragged) getComputedStyle(panel).getPropertyValue("transform");
  if (panel === tickets) planList(v, speed, dragged);
  cls.toggle("menurelease", !!release);
  cls.remove("menudrag");
  const menuTrace = tracePhone("begin", "phase", { action: "drawer", part: "menu-commit" });
  panel.classList.toggle("open", v > 0);
  paintMenu(panel, v);
  if (panel === tickets) playList();
  if (panel === tickets && v > 0) settleTicketDrawer();
  endPhoneTrace(menuTrace, { action: "drawer", part: "menu-commit" });
}
function showMenu(panel: HTMLElement, release?: boolean){
  if (!menuAvailable(panel)) return;
  // one menu is out at a time: the row is reachable with the list out, so the
  // gear can ask for the settings and the ticket for the list while the other is up
  const other = menuOut();
  if (other && other !== panel) hideMenu(other);
  const trace = tracePhone("begin", "drawer", { side: panel.dataset.side });
  runMenu(panel, 1, release);
  endPhoneTrace(trace, { side: panel.dataset.side, shown: true });
  traceFrameOpportunity("drawer");
}
function hideMenu(panel: HTMLElement, release?: boolean){
  const trace = tracePhone("begin", "drawer", { side: panel.dataset.side });
  runMenu(panel, 0, release);
  endPhoneTrace(trace, { side: panel.dataset.side, shown: false });
  traceFrameOpportunity("drawer");
}
function openDrawer(){ showMenu(tickets); }
function closeDrawer(){ hideMenu(tickets); }
function drawerOpen(){ return menuAvailable(tickets) && tickets.classList.contains("open"); }
scrim.addEventListener("click", () => { const out = menuOut(); if (out) hideMenu(out); });
// two quick taps on the bare page, the thin margin round the card, the band
// under the status bar and the gaps between the row's buttons, lower the card
// on screen: it lets go of the caret, loses its drop shadow and stays, browsed.
// one tap there does nothing. a tap on a button, the card, the list or a menu
// is not a tap on the page, and neither is any tap while a menu is out or the
// home page is up. this stands before the listener below on purpose: a tap
// that shuts the list is read while the list is still out, so it is no first
// tap. it is a click, which a swipe or a pull never makes, and the page's
// touch-action keeps the second tap from zooming it
let lastPageTap: { at: number; x: number; y: number } | null = null;
page.addEventListener("click", e => {
  const bare = e.target === page || e.target === document.getElementById("dock");
  if (!bare || homeOpen || menuOut()){ lastPageTap = null; return; }
  const at = performance.now();
  if (tapAgain(lastPageTap, at, e.clientX, e.clientY)){ lastPageTap = null; lowerShown(); }
  else lastPageTap = { at, x: e.clientX, y: e.clientY };
});
// a tap on the card with the list out lands on the page behind it, since the
// card takes no touch then, and shuts the list. the card stays where it is
// shown, with the ticket it was switched to
let suppressCardDrawerClick = false;
// a swipe along the row of names ends over the name it began on, and a mouse then clicks it:
// that click is the end of the swipe and picks nothing
let suppressNamesClick = false;
page.addEventListener("click", e => {
  if (e.target === page && drawerOpen() && !suppressCardDrawerClick) closeDrawer();
});
// the two circles at the ends of the row: the ticket brings the card list, as
// a pull from the left edge does, and again shuts it; the gear brings the
// settings, which nothing else does
document.getElementById("tikbtn")!.addEventListener("click", () => { if (drawerOpen()) closeDrawer(); else openDrawer(); });
document.getElementById("setbtn")!.addEventListener("click", () => showMenu(settings));
let cancelMenuDrag: (target: HTMLElement) => void;
{
  const EDGE = 28;    // how far in from an edge a pull may begin
  // how far a menu comes out before the row lets go of the caret: a tap whose
  // finger slips a few px in the edge strip keeps the phone's keyboard up
  const LET_GO_PX = 24;
  const LIST_COMMIT = 0.35;     // share of travel a slow drag needs, in either direction
  const FLICK_PX = 18, FLICK_SPEED = 0.4, FLICK_MS = 100;   // CSS px, CSS px/ms, recent ms
  // the finger's speed as it lifts, over its last 50ms: a reference
  // app's window for a speed read on the phone (its VELOCITY_WINDOW_MS)
  const HANDOFF_MS = 50;
  let panel: HTMLElement | null = null, x0 = 0, y0 = 0, at = 0, live = false, opening = false, decided = false, travel = 1, letGo = false;
  let samples: { x: number; t: number }[] = [], direction = 0;
  let onCard = false, vertical = false, touchUntil = -Infinity;
  // the press began on the row of names with the list out and at rest: a sideways swipe turns the names
  // over, as their arrows do, and never shuts the list
  let namesSwipe = false;
  // Event time measures the finger even when the page is late answering it.
  const time: (e: Event) => number = e => Number.isFinite(e.timeStamp) ? e.timeStamp : performance.now();
  const sample = (x: number, t: number) => {
    const last = samples[samples.length - 1];
    if (t < last.t) return;
    const dir = Math.sign(x - last.x);
    if (dir && direction && dir !== direction) samples = [last];
    if (dir) direction = dir;
    samples.push({ x, t });
    // Keep one point before the window, to interpolate a sparse stream rather
    // than treating a long pause followed by one move as an instant flick.
    while (samples.length > 2 && samples[1].t <= t - FLICK_MS) samples.shift();
  };
  // how far the finger went in its last `within` ms, and over how long. where the
  // window opens is interpolated between the readings either side of it
  const recent: (within: number) => { dx: number; dt: number } = within => {
    const last = samples[samples.length - 1], cutoff = last.t - within;
    let i = 0;
    while (i + 2 < samples.length && samples[i + 1].t < cutoff) i++;
    const first = samples[i], next = samples[i + 1] || first;
    const x = first.t < cutoff && next.t > first.t
      ? first.x + (next.x - first.x) * (cutoff - first.t) / (next.t - first.t) : first.x;
    return { dx: last.x - x, dt: last.t - Math.max(first.t, cutoff) };
  };
  const flick = () => {
    const { dx, dt } = recent(FLICK_MS);
    return Math.abs(dx) >= FLICK_PX && dt > 0 && Math.abs(dx / dt) >= FLICK_SPEED ? Math.sign(dx) : 0;
  };
  cancelMenuDrag = target => {
    if (panel !== target || !live) return;
    live = false; decided = false; panel = null;
    document.body.classList.remove("menudrag", "menurelease");
  };
  const start = (x: number, y: number, t: number, target: MaybeElement | null) => {
    // a second finger that comes down while one pulls a menu is no part of
    // the pull. it used to start over here, which left the pull going with no
    // menu: its moves and release threw, and the list stood part way out with
    // the card taking no touch until something else shut it
    if (live) return;
    // a touch on the search's shade or panel is the search's: no pull begins
    if (document.body.classList.contains("searchopen")){ panel = null; return; }
    suppressCardDrawerClick = false;
    suppressNamesClick = false;
    onCard = false; vertical = false; namesSwipe = false;
    const out = menuOut();
    // a press on the circles (Settings, Text size) is their drag, never a pull
    if (target?.closest?.(".textsize")){ panel = null; return; }
    if (out){ panel = out; opening = false; }
    // a press on the typing row is a tap on its buttons or a caret put in its
    // words, never a pull: the send square reaches into the right edge's strip
    else if (target?.closest?.(".bottombar")){ panel = null; return; }
    else if (x <= EDGE){ panel = tickets; opening = true; }
    // the right edge's strip brings the card's magic box, in the drawer, which
    // stands on the right only for the box (set as this touch began). the
    // settings come out with their circle alone, so on a card with no box a
    // pull from there does nothing
    else if (x >= innerWidth - EDGE && tickets.dataset.side === "right"){ panel = tickets; opening = true; }
    else { panel = null; return; }
    if (!menuAvailable(panel)){ panel = null; live = false; return; }
    if (out === tickets && target === page){
      const rect = cardPane.getBoundingClientRect();
      onCard = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }
    namesSwipe = !!target?.closest?.("#tikhead") && out === tickets && tickets.classList.contains("drawer-settled");
    live = true; decided = false; letGo = false; x0 = x; y0 = y; at = opening ? 0 : 1;
    samples = [{ x, t }]; direction = 0;
  };
  const move = (x: number, y: number, t: number) => {
    if (!live) return;
    const dx = x - x0;
    if (!decided){
      if (Math.abs(dx) < 6 && Math.abs(y - y0) < 6) return;
      // the menu went in or came out some other way since this touch began,
      // by another finger's tap: what it began is no pull now
      if (menuOut() !== (opening ? null : panel)){ live = false; return; }
      if (Math.abs(y - y0) > Math.abs(dx)){
        if (!onCard){ live = false; return; }   // a scroll, not a pull
        vertical = true;
        samples = [{ x: y0, t: samples[0].t }]; direction = 0;
      }
      decided = true;
      if (onCard) suppressCardDrawerClick = true;
      if (vertical){ sample(y, t); return; }
      if (namesSwipe){ sample(x, t); return; }   // the names turn at the release: nothing is pulled
      tracePhone("note", "drawer", { side: panel!.dataset.side, phase: "start" });
      document.body.classList.remove("menurelease");
      document.body.classList.add("menudrag");
      if (panel === tickets) stopList();   // the finger has it now
      travel = menuTravel(panel!) || 1;
    }
    if (vertical){ sample(y, t); return; }
    if (namesSwipe){ sample(x, t); return; }
    if (panel === tickets) sample(x, t);
    const d = menuSign(panel!) * dx;
    at = Math.max(0, Math.min(1, (opening ? d : travel + d) / travel));
    // an opening pull lets the row go once the menu has really come out, on
    // its way and before it lands; a release that opens it lets go in runMenu
    if (opening && !letGo && at * travel >= LET_GO_PX){ letGo = true; dismissEditor(); closeProjects(); }
    paintMenu(panel!, at);
  };
  const end: (e: ReleaseEvent) => void = e => {
    if (!live) return;
    if (decided && panel === tickets && e.type !== "touchcancel"){
      // The last bit of a short flick may arrive with the release itself.
      const point = (e.changedTouches && (pulling(e.changedTouches) || e.changedTouches[0])) || (e.type === "mouseup" ? e as MouseEvent : null);
      const last = samples[samples.length - 1];
      if (point && (vertical ? point.clientY : point.clientX) !== last.x) move(point.clientX, point.clientY, time(e));
      else sample(last.x, time(e));   // holding still before lifting must lose its speed
    }
    live = false;
    if (!decided) return;
    if (namesSwipe){
      // counted as the close swipe is: a flick, or a pull of LIST_COMMIT of the list's travel. right to left
      // shows Deferred and Done, left to right Doing and Docked; a way with nothing further does nothing
      if (e.type !== "touchcancel" && menuOut() === tickets){
        const pull = samples[samples.length - 1].x - x0;
        const side = flick() || (Math.abs(pull) >= LIST_COMMIT * (menuTravel(tickets) || 1) ? Math.sign(pull) : 0);
        if (side){
          suppressNamesClick = true;
          pageTicketNames(side < 0 ? 1 : 0);
        }
      }
      return;
    }
    if (vertical){
      if (e.type !== "touchcancel" && menuOut() === tickets && menuAvailable(tickets) && flick() < 0)
        runMenu(tickets, 0, true);
      return;
    }
    let target = at > 0.5 ? 1 : 0, speed = 0;   // the right drawer keeps its halfway rule
    if (panel === tickets){
      target = opening ? (at >= LIST_COMMIT ? 1 : 0) : (1 - at >= LIST_COMMIT ? 0 : 1);
      // a flick the way the drawer comes in opens it: rightwards from the left,
      // leftwards when it comes in from the right with the magic box
      const direction = flick() * menuSign(panel);
      if (direction) target = direction > 0 ? 1 : 0;
      if (e.type === "touchcancel") target = opening ? 0 : 1;
      else {
        // the list goes on at the finger's own speed, as a share of its travel
        const { dx, dt } = recent(HANDOFF_MS);
        if (dt > 0) speed = menuSign(panel) * dx / dt / travel;
      }
    }
    runMenu(panel!, target, true, speed);
  };
  // every listener here is passive, the mouse ones too. they sit on the whole
  // document, and one that may cancel a touch (on the phone a mouse listener
  // counts too) makes the phone hold every pan under it, the answer's scroll
  // included, until the page has answered the touch. on a busy page the answer
  // then stands still under the finger, and a swipe made in a long stall is
  // lost. sideways pulls do not pan the answer, and card touches with the list
  // open land on the page, whose touch-action keeps it still.
  // the finger a pull began with, which moves it and whose lifting ends it,
  // whatever another finger does meanwhile
  let finger: number | null = null;
  const pulling = (list: TouchList) => Array.from(list).find(p => p.identifier === finger);
  document.addEventListener<"touchstart", Targeted<TouchEvent, MaybeElement>>("touchstart", e => {
    touchUntil = Infinity;
    const t = e.touches[0]; if (!t) return;
    if (!live) finger = t.identifier;
    start(t.clientX, t.clientY, time(e), e.target);
  }, { passive: true });
  document.addEventListener("touchmove", e => { const t = pulling(e.touches) || e.touches[0]; if (t) move(t.clientX, t.clientY, time(e)); }, { passive: true });
  const touchEnd: (e: TouchEvent) => void = e => { touchUntil = time(e) + 700; if (!pulling(e.touches)) end(e); };
  document.addEventListener("touchend", touchEnd, { passive: true });
  document.addEventListener("touchcancel", touchEnd, { passive: true });
  // a mouse pulls it too, for the desktop browser that opens this page
  // Ignore compatibility mouse events after touch, so a drag's generated click
  // cannot become a fresh card tap.
  document.addEventListener<"mousedown", Targeted<MouseEvent, MaybeElement>>("mousedown", e => { if (e.button === 0 && time(e) > touchUntil) start(e.clientX, e.clientY, time(e), e.target); }, { passive: true });
  document.addEventListener("mousemove", e => { if (time(e) > touchUntil) move(e.clientX, e.clientY, time(e)); }, { passive: true });
  document.addEventListener("mouseup", e => { if (time(e) > touchUntil) end(e); }, { passive: true });
}

// the list's fades, the board's own: for each section of the list, how far it
// has scrolled, --upband, and how far it still can, --downband, in whole pixels
// and capped at --listfade, the depth of the ramp. a section at the top of its
// scroll wears no band at the top, one at its end none at the foot, and one that
// fits none at all. a number is only written when it changes. the bands are
// read again when the rows are rebuilt and when a section changes size, since
// either moves how far it can scroll without a scroll event. this feeds a mask
// and nothing else, so it changes what is painted and never what is measured
function tickBands(pane: HTMLElement){
  const fade = listFade(pane);
  const up = Math.min(Math.round(pane.scrollTop), fade);
  const down = Math.min(Math.max(0, Math.round(pane.scrollHeight - pane.clientHeight - pane.scrollTop)), fade);
  if (up !== pane._up){ pane._up = up; pane.style.setProperty("--upband", up + "px"); }
  if (down !== pane._down){ pane._down = down; pane.style.setProperty("--downband", down + "px"); }
}
// the depth of a section's fade, read once
function listFade(pane: HTMLElement){
  if (!pane._fade) pane._fade = parseFloat(getComputedStyle(pane).getPropertyValue("--listfade")) || 0;
  return pane._fade;
}
for (const pane of document.querySelectorAll<HTMLElement>(".tikpane")){
  const read = () => tickBands(pane);
  pane.addEventListener("scroll", read, { passive: true });
  new MutationObserver(read).observe(pane, { childList: true });
  if (window.ResizeObserver) new ResizeObserver(read).observe(pane);
  read();
}

// ---- the far rows' wiring (their marks are made by the code beside renderTickets) ------
for (const pane of document.querySelectorAll<HTMLElement>(".tikpane")){
  pane.addEventListener("scroll", () => markFarRows(pane), { passive: true });
}
tikBeforeDraw = () => markAllFarRows();
// a new window size or text size is a new pitch and a new list height. read at once, since
// the marks made for the old ones could leave a row on screen undrawn; a list with nothing to
// measure (a box face stands in it) draws every row again until it is measured
addEventListener("resize", () => {
  if (measureFarRows()){ markAllFarRows(true); return; }
  farStride = 0;
  for (const row of document.querySelectorAll("#tiksheet .trow.far")) row.classList.remove("far");
});
// read after the layout that made them and before the frame is painted: the list's own height,
// which changes with no window resize of its own (a window resized while the list was shut is
// fitted as the list opens, fitList), and a section as it comes into layout, which can stand at
// another scroll place than the one it was left at (one that lost rows out of layout comes
// back clamped to its new end). either, marked late, left tickets empty on screen. a list with
// no height (a box face stands in it) keeps its marks until it is laid out again
if (window.ResizeObserver){
  const well = document.getElementById("tiklist");
  const sized = new ResizeObserver(entries => {
    const height = well ? well.clientHeight : 0;
    if (!farStride || !height) return;
    if (height !== farWell){ farWell = height; markAllFarRows(true); return; }
    for (const entry of entries) if (entry.target !== well) markFarRows(entry.target);
  });
  if (well) sized.observe(well);
  for (const pane of document.querySelectorAll(".tikpane")) sized.observe(pane);
}

// the list opens on the card on screen, by a tap on the ticket circle, a key
// or a pull from the left edge, and whichever way the card was reached: a
// [[link]], back or forward, a swipe or a notification. as the list comes on
// show (paintMenu), and before it is drawn, a ticket of that card in the
// section on show that is not wholly in view, past an edge or under either
// fade, is brought to the middle of the section's height, as far as the
// section can scroll. a ticket already in view, and a section short enough to
// show whole, stay where they are. a list still on screen, a close turned
// round, keeps its place, so the list never jumps while it can be seen
function centreShownTicket(){
  const pane = drawerPane(), row = drawerRows().find(r => r.dataset.id === shownId);
  if (!pane || !row || !(pane.clientHeight > 0) || getComputedStyle(tickets).visibility === "visible") return;
  const trace = tracePhone("begin", "phase", { action: "drawer", part: "scroll-view" });
  const at = pane.getBoundingClientRect().top + pane.clientTop - pane.scrollTop, rect = row.getBoundingClientRect();
  const top = rect.top - at, bottom = rect.bottom - at, scroll = pane.scrollTop, height = pane.clientHeight;
  const most = Math.max(0, pane.scrollHeight - height), fade = listFade(pane);
  const up = Math.min(scroll, fade), down = Math.min(Math.max(0, most - scroll), fade);
  if (top < scroll + up || bottom > scroll + height - down){
    const to = Math.max(0, Math.min(most, Math.round((top + bottom - height) / 2)));
    if (to !== scroll){ pane.scrollTop = to; tickBands(pane); }
  }
  endPhoneTrace(trace, { action: "drawer", part: "scroll-view" });
}

// what the section on show leaves spare under its last ticket, for the card's
// drop (fitList): the list's height less the section's. a section is laid out
// at the height of its own rows and never taller than the list, so this is
// nothing for a full one, and for a short one exactly the room its rows,
// gaps and padding do not use
listSlack = () => {
  const pane = drawerPane(), list = pane?.parentElement;
  return pane && list ? Math.max(0, list.clientHeight - pane.offsetHeight) : 0;
};

// the list fits again when a section changes height (a ticket come or gone),
// when another section is named, and when the list comes to rest, from its
// own run or from a refit
{
  const fit = () => fitList();
  if (window.ResizeObserver){
    const sized = new ResizeObserver(fit);
    for (const pane of document.querySelectorAll(".tikpane")) sized.observe(pane);
  }
  const named = new MutationObserver(fit);
  named.observe(tickets, { attributes: true, attributeFilter: ["class"] });
  named.observe(document.getElementById("tikhead")!, { attributes: true, attributeFilter: ["class"], subtree: true });
  listLandings.push(fit);
}

// The keyboard pick belongs only to this drawer, and lasts only for this load.
let drawerKeyboardUsed = false, drawerPick: Element | null = null;
// A pinned open card stands in the strip over the list, so its ticket never
// scrolls away. Where the list stood when it came out, or when that card was
// opened with it out, stands in for its ticket: once the list scrolls from
// there the card counts as away, and the glass starts.
let pinnedRest: { id: PhoneCardId | null, pane: Element, top: number } | null = null;
function drawerRowBounds(row: Element){
  const rect = row.getBoundingClientRect();
  // Pick from the original bounds even while a row grows or shrinks. Reading
  // the live scale keeps gap ties and the open row's visibility unchanged.
  const scale = parseFloat(getComputedStyle(row).getPropertyValue("--drawer-pick-scale")) || 1;
  const extra = (rect.bottom - rect.top) * (1 - 1 / scale) / 2;
  return { top: rect.top + extra, bottom: rect.bottom - extra };
}
function drawerPickLine(pane: Element, top: number){
  const maxScroll = pane.scrollHeight - pane.clientHeight;
  // Move from the visible top to the bottom so both end tickets are reachable
  // without adding space. Clamp elastic overscroll to the visible edges.
  const progress = maxScroll > 0 ? Math.max(0, Math.min(1, pane.scrollTop / maxScroll)) : .5;
  return top + pane.clientHeight * progress;
}
// the list is on the move: under a finger, or on a run of its own slide
function drawerSliding(){
  return document.body.classList.contains("menudrag") ||
    tickets.getAnimations().some(animation => animation.transitionProperty === "transform" || animation.id === "list-run");
}
// While the list slides, the pick keeps the ticket it has. The drawer's own
// open and close changes used to place it there and then, so a ticket grew or
// shrank, words and all, under the moving drawer. The end of the slide places
// it again (the transitionend below); Enter asks for it `now`, slide or not.
function syncDrawerPick(now?: boolean | Event){
  if (now !== true && (drawerKeyboardUsed || drawerPick) && drawerSliding()) return drawerPick;
  const timing = phoneDeveloperMode ? tracePhone("jobStart", "glass") : null;
  try {
    let pick = null, rest = null;
    if (drawerKeyboardUsed && drawerOpen() && !homeOpen){
      const pane = drawerPane(), rows = drawerRows();
      const open = rows.find(row => row.dataset.id === selectedId);
      // a pinned open card is in the strip, not in the list's own rows (pinnedRest)
      const pinned = !open && [...(document.getElementById("tikpins")?.querySelectorAll<HTMLElement>(".trow") || [])]
        .some(row => row.dataset.id === selectedId);
      if (pane && (open || pinned) && pane.clientHeight > 0){
        const top = pane.getBoundingClientRect().top + pane.clientTop;
        const bottom = top + pane.clientHeight;
        const shown = open ? drawerRowBounds(open) : null;
        if (!shown) rest = pinnedRest && pinnedRest.id === selectedId && pinnedRest.pane === pane ? pinnedRest
          : { id: selectedId, pane, top: pane.scrollTop };
        if (shown ? shown.bottom <= top || shown.top >= bottom : pane.scrollTop !== rest!.top){
          const line = drawerPickLine(pane, top);
          let nearest = Infinity;
          for (const row of rows){
            const rect = drawerRowBounds(row);
            if (rect.bottom <= top || rect.top >= bottom) continue;
            // In a gap, use the nearest ticket; at a tie, keep the upper one.
            const distance = Math.max(rect.top - line, line - rect.bottom, 0);
            if (distance < nearest){ nearest = distance; pick = row; }
          }
        }
      }
    }
    pinnedRest = rest;
    if (drawerPick !== pick){
      drawerPick?.classList.remove("drawer-pick");
      drawerPick = pick;
      drawerPick?.classList.add("drawer-pick");
    }
    return drawerPick;
  } finally { if (timing) tracePhone("jobEnd", timing); }
}
document.addEventListener("keydown", e => {
  // Software typing/IME events have no physical code (or report keyCode 229).
  if (!e.isTrusted || e.isComposing || e.keyCode === 229 || !e.code || e.code === "Unidentified") return;
  // Let the first key finish its normal action before enabling the marker:
  // a first Enter must not open a pick the reader has never seen.
  if (!drawerKeyboardUsed) queueMicrotask(() => { drawerKeyboardUsed = true; syncDrawerPick(); });
  else syncDrawerPick();
}, true);
{
  const panes = [...tickets.querySelectorAll<HTMLElement>(".tikpane")];
  const refresh = () => {
    syncDrawerPick();
    for (const pane of panes) tickBands(pane);
  };
  for (const pane of panes){
    pane.addEventListener("scroll", syncDrawerPick, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(refresh).observe(pane);
  }
  // Selection, project/section changes, row arrivals/removals and drawer
  // open/close all settle before painting. Ignore our own marker class.
  new MutationObserver(changes => {
    if (changes.some<DrawerChange>(change => change.type === "childList" && panes.includes(change.target as HTMLElement) ||
        change.type === "attributes" && (change.target === tickets ||
          /(?:^|\s)on(?:\s|$)/.test(change.oldValue || "") !== change.target.classList.contains("on")))) refresh();
  }).observe(tickets, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["class"], attributeOldValue: true });
  // the slide has landed, open or shut: the pick goes where it now belongs
  tickets.addEventListener("transitionend", e => {
    if (e.target === tickets && e.propertyName === "transform") syncDrawerPick();
  });
  listLandings.push(() => syncDrawerPick());
  addEventListener("resize", refresh);
  refresh();
}

// Keep only the start, first intended move, and end of a gesture. Coordinates
// are used to classify it here and never passed to the diagnostic recorder.
// A touch that begins on the selected response also says where the response
// stood. Its scroll position and heights are read at touch start, at the intent
// and at touch end and nowhere else, because each read can force a layout.
let resetPhoneGestureDiagnostics = () => {};
{
  // Neither number has been checked on the phone yet. A healthy pan scrolls
  // within a few frames of its intent; a finger that has come this far is a
  // swipe and not a finger settling.
  const NO_SCROLL_MS = 300;       // after the intent, the time a pan has to scroll
  const NO_SCROLL_PX = 24;        // vertical finger travel that makes a swipe far
  const AFTER_TOUCH_MS = 1000;    // a first scroll or a new reply this soon after a touch is still its own
  let touch: GestureTouch | null = null, scrollRun: { at: number; count: number } | null = null, scrollTimer: number | null = null, lastTouch: GestureTouch | null = null, swapWatch: MutationObserver | null = null;
  resetPhoneGestureDiagnostics = () => {
    if (touch) { touch.armed = false; clearTimeout(touch.timer); }
    clearTimeout(scrollTimer);
    swapWatch?.disconnect();
    touch = lastTouch = scrollRun = scrollTimer = swapWatch = null;
  };
  // where the response stands, in whole pixels; edge "none" has nothing to scroll
  const measure: (scroller: Element) => ScrollerStand = scroller => {
    const top = Math.round(scroller.scrollTop), height = scroller.clientHeight;
    const range = Math.max(0, Math.round(scroller.scrollHeight - height));
    return { top, range, view: Math.round(height),
      edge: range < 2 ? "none" : top <= 1 ? "top" : top >= range - 1 ? "bottom" : "middle" };
  };
  // how long the event waited for the page, which a busy main thread stretches
  const lagOf: (e: Event) => number | undefined = e => e.timeStamp > 0 ? performance.now() - e.timeStamp : undefined;
  const focusNow = () => {
    const at = document.activeElement;
    return !at || at === document.body ? "none" : phoneEnterRole(at, selectedId && els[selectedId]);
  };
  // a layer over the page that takes a finger meant for the response under it:
  // the shade while a menu is out, the startup curtain, or a menu still leaving
  const layerOf: (target: MaybeElement) => string | null = target => target.closest?.("#scrim") ? "scrim"
    : target.closest?.("#loading") ? "curtain"
    : target.closest?.("#tickets:not(.open), #settings:not(.open)") ? "panel" : null;
  const taken = (t: GestureTouch, by: string, side?: string) => {
    if (t.taken) return;
    t.taken = by;
    tracePhone("note", "input", { action: "response-scroll", part: "taken", box: selectedId, by, side });
  };
  // the reply's words replaced while a finger is on them or just after: a poll
  // bringing a new reply, or the history arrows stepping through older ones
  const watchSwaps: (t: GestureScrollTouch) => void = t => {
    swapWatch?.disconnect();
    swapWatch = null;
    const reply = t.scroller.querySelector(":scope > .reply");
    if (!reply || typeof MutationObserver !== "function") return;
    const watch = swapWatch = new MutationObserver(() => {
      if (swapWatch !== watch) return;
      tracePhone("note", "phase", { action: "response-scroll", part: "reply-swap", box: selectedId,
        hist: !!(hist && hist.id === selectedId), ms: performance.now() - t.start });
    });
    watch.observe(reply, { childList: true });
  };
  // whether the swipe moved nothing, judged once: at touch end, or NO_SCROLL_MS
  // after the intent if the finger is still down. Only armed at an intent that
  // could scroll, so a response at its edge being pushed further is never a save
  const judge = (t: GestureTouch, end: ScrollerStand | null) => {
    if (!t.armed) return;
    t.armed = false;
    clearTimeout(t.timer);
    if (t.count || !t.far || (end && end.top !== t.top)) return;
    tracePhone("noScroll", t.box);
  };
  document.addEventListener<"touchstart", Targeted<TouchEvent, MaybeElement>>("touchstart", e => {
    if (!phoneDeveloperMode) return;
    const p = e.touches[0];
    if (!p) return;
    const target = e.target;
    const scroller = target.closest?.(".box.sel .replyview") || null;
    const action = scroller ? "response-scroll"
      : p.clientX <= 28 || p.clientX >= innerWidth - 28 ? "drawer"
      : target.closest?.(".trow, #cards") ? "card"
      : target.closest?.("#projbtn, #projmenu") ? "project" : null;
    const layer = scroller || !selectedId ? null : layerOf(target);
    if (touch) { touch.armed = false; clearTimeout(touch.timer); }   // a second finger is no swipe
    touch = action || layer ? { action, layer, x: p.clientX, y: p.clientY, intended: false } : null;
    if (!touch) return;
    if (layer) touch.side = layer === "scrim" ? menuOut()?.dataset.side
      : layer === "panel" ? target.closest!("#tickets, #settings")!.dataset.side : undefined;
    if (!scroller) {
      if (action) tracePhone("note", "input", { action, part: "touch", box: selectedId });
      return;
    }
    const cls = document.body.classList, at = measure(scroller);
    Object.assign(touch, { scroller, box: selectedId, start: performance.now(), top: at.top,
      count: 0, far: false, prevented: false, armed: false,
      dragging: cls.contains("menudrag") || cls.contains("carddrag") });
    lastTouch = touch;
    watchSwaps(touch as GestureScrollTouch);
    tracePhone("note", "input", { action, part: "touch", box: selectedId, ...at,
      hist: !!(hist && hist.id === selectedId), kb: cls.contains("kb"), focus: focusNow(), lag: lagOf(e) });
  }, { capture: true, passive: true });
  document.addEventListener<"touchmove", Targeted<TouchEvent, MaybeElement>>("touchmove", e => {
    const p = e.touches[0];
    if (!p || !touch) return;
    const dx = Math.abs(p.clientX - touch.x), dy = Math.abs(p.clientY - touch.y);
    if (touch.scroller && dy >= NO_SCROLL_PX) touch.far = true;
    if (touch.intended) return;
    if (Math.max(dx, dy) < (touch.action === "drawer" ? 6 : 10)) return;
    if (touch.layer) {
      // asked once, on the first decided move: a vertical swipe over the
      // response that a layer took instead
      const layer = touch.layer;
      touch.layer = null;
      const r = dy > dx && els[selectedId!]?.replyview?.getBoundingClientRect();
      if (r && touch.x >= r.left && touch.x <= r.right && touch.y >= r.top && touch.y <= r.bottom)
        taken(touch, layer, touch.side);
    }
    if (!touch.action) return;
    if (touch.action === "card" && dy > dx && e.target.closest?.(".box.sel"))
      touch.action = "response-scroll";
    if (touch.action === "response-scroll" && dy <= dx) return;
    if (touch.action === "card" && dx <= dy) return;
    touch.intended = true;
    const detail: TouchIntent = { action: touch.action, part: "intent", box: selectedId };
    if (touch.action === "response-scroll")
      Object.assign(detail, { dir: p.clientY < touch.y ? "up" : "down", far: dy >= NO_SCROLL_PX, lag: lagOf(e) });
    if (touch.scroller) {
      const at = measure(touch.scroller);
      detail.edge = at.edge;
      // a finger moving down pulls the response towards its top edge
      const into = detail.dir === "down" ? "top" : "bottom";
      if (at.range >= 2 && at.edge !== into && at.top === touch.top && !touch.count) {
        const t = touch;
        t.armed = true;
        t.timer = setTimeout(() => judge(t, null), NO_SCROLL_MS);
      }
    }
    tracePhone("note", "input", detail);
    traceFrameOpportunity(touch.action);
  }, { capture: true, passive: true });
  // after every page handler has had the move: whether one cancelled the pan,
  // and whether an edge pull or a card swipe began on this touch
  addEventListener("touchmove", e => {
    const t = touch;
    if (!t?.scroller) return;
    if (e.defaultPrevented) t.prevented = true;
    if (t.dragging) return;
    const cls = document.body.classList;
    if (cls.contains("menudrag")) taken(t, "drawer");
    else if (cls.contains("carddrag")) taken(t, "cardswipe");
  }, { passive: true });
  document.addEventListener("focusin", () => { if (touch?.scroller) taken(touch, "focus"); }, true);
  const finishTouch: (e: TouchEvent) => void = e => {
    const t = touch;
    touch = null;
    if (!t?.action) return;
    const part = e.type === "touchcancel" ? "touch-cancel" : "touch-end";
    if (!t.scroller) {
      tracePhone("note", "input", { action: t.action, part, box: selectedId });
      return;
    }
    const now = performance.now(), end = t.scroller.isConnected ? measure(t.scroller) : null;
    t.ended = now;
    tracePhone("note", "input", { action: t.action, part, box: selectedId,
      moved: end ? Math.abs(end.top - t.top!) : undefined, count: t.count, ms: now - t.start!,
      same: !!end && !!t.scroller.closest(".box.sel"), prevented: t.prevented });
    judge(t, end);
    const watch = swapWatch;
    setTimeout(() => {
      if (swapWatch !== watch) return;
      watch?.disconnect();
      swapWatch = null;
    }, AFTER_TOUCH_MS);
  };
  document.addEventListener("touchend", finishTouch, { capture: true, passive: true });
  document.addEventListener("touchcancel", finishTouch, { capture: true, passive: true });
  document.addEventListener<"scroll", Targeted<Event, MaybeElement>>("scroll", e => {
    if (!phoneDeveloperMode) return;
    const target = e.target;
    const t = touch?.scroller === target ? touch : null;
    if (t) {
      t.count!++;
      if (t.armed) { t.armed = false; clearTimeout(t.timer); }
    }
    if (!target.matches?.(".replyview") || !target.closest!(".box.sel")) return;
    if (!scrollRun) {
      const now = performance.now();
      // how long after the finger came down the first scroll arrived
      const from = t || (lastTouch?.scroller === target && now - lastTouch.ended! <= AFTER_TOUCH_MS ? lastTouch : null);
      scrollRun = { at: now, count: 0 };
      tracePhone("note", "scroll", { action: "response-scroll", phase: "start", box: selectedId,
        wait: from ? now - from.start! : undefined });
      traceFrameOpportunity("response-scroll");
    }
    scrollRun.count++;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const run = scrollRun;
      scrollRun = null;
      if (run) tracePhone("note", "scroll", { action: "response-scroll", phase: "end",
        box: selectedId, ms: performance.now() - run.at, count: run.count });
    }, 180);
  }, true);
  document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
    if (e.pointerType !== "mouse") return;
    if (e.target.closest?.(".trow")) tracePhone("note", "input", { action: "card", part: "touch", box: selectedId });
  }, { capture: true, passive: true });
}

// ---- the startup curtain, and the launch image the phone keeps -----------------------
// An installed open shows two pictures before the board. The first is the
// phone's OWN launch image, which iOS shows the instant the app is tapped and
// holds until it hands the web view this page; the second is the curtain in
// this document, which stands over the app's first frames from this page's
// first paint until the board is really on screen. Both are taken from
// an earlier phone app: the same
// white, the same handle in the same grey, the same globe, the same 1000ms
// minimum hold and the same 260ms fade. Two things are this board's own.
//
// The logo in the middle is the facilitator squid.
//
// And the globe is the connection step rather than a stopwatch. The earlier app
// lifts its page after two seconds however the boot went, because it
// has a copy of the conversation to fall back on. This board has no such copy
// and would be lifting onto an empty frame, so there is no cap here at all:
//
//   the globe turns while the phone is still trying to read the board;
//   it stops and turns red the moment a reading fails, and stays that way
//     until one gets through, retried on the poll's own backoff;
//   it comes down only after a reading has been drawn AND the page it drew
//     has stopped moving.
//
// Nothing else takes it down. No elapsed time, no stored copy and no guess
// counts as a connection. A board that is genuinely empty is a different thing
// from one nobody has read yet, and it only says so once a reading proves it
// (the .stated rule in the sheet above).
//
// After the curtain has gone it never comes back. A connection lost later
// changes nothing on screen.

// --- the phone's own launch image (iOS) ---
// The painter is m-splash.js, loaded with the other shared files ahead of this
// script. The sign-in page loads the same file, because iOS takes the picture
// from whichever page the icon is added from, and that is now the sign-in page.
// It is called at the foot of the boot, after the first reading is asked for.

// --- the curtain's rule ---
const LOAD_MIN_HOLD_MS = 1000;   // held at least this long, however fast the read
const LOAD_FADE_MS = 260;        // short and smooth, not a cut
const QUIET_FRAMES = 3;          // unchanged frames in a row before the page counts as still
// NO CLOCK RUNS IN THIS GATE. There is no longest wait on a picture and no
// longest watch for stillness, because either one would let time alone answer a
// question about the page, and the answer would be wrong exactly when it
// matters: a card whose picture has not arrived, or one still growing under the
// reader, is a card the reader was promised they would not be shown. So the
// waiting ends when the thing being waited for has actually happened, and a page
// that never stops moving keeps the curtain, which is the honest picture of a
// page that is not ready.
//
// a launch image preceded this load only in an installed window; a browser tab
// has no handover to hold, so the curtain stays out of one
function isInstalledWindow(){
  return navigator.standalone === true ||
         (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches);
}
const curtain = document.getElementById("loading")!;
let startupLifted = false;    // the curtain has gone, and never comes back
let startupHeld = false;      // the minimum hold has passed
let startupStill = false;     // a drawn board has stopped moving
let startupDrew = false;      // a live reading has been drawn at least once
// how many frames the stillness watch read before it answered. kept in the page
// rather than reported: the incident history takes a fixed set of event names,
// and a start that went normally is not an incident
let startupFrames = 0;
// the pictures the gate has finished with, and the ones it has already asked
// about. finished means decoded or failed, which are both endings; asked about
// means the wait is already running and must not be started twice. weak, so a
// card redrawn between readings takes its old nodes out with it
const startupArtDone = new WeakSet();
const startupArtAsked = new WeakSet();
// the page is on screen from its first paint, so this is when the script took it
// over rather than when it appeared
if (curtain && !isInstalledWindow()){
  // it is a fixed, full-screen panel, so it comes out of the document rather
  // than merely being hidden. the sheet's display-mode rule already hid it
  // before any of this ran; this is the half that also catches a browser which
  // does not know that query
  curtain.remove();
  startupLifted = true;
} else if (!curtain){
  startupLifted = true;   // an older page out of the worker's cache has none
} else {
  setTimeout(() => { startupHeld = true; liftCurtain(); }, LOAD_MIN_HOLD_MS);
}
function liftCurtain(){
  if (startupLifted || !startupHeld || !startupStill) return;
  startupLifted = true;
  curtain.style.pointerEvents = "none";   // the fade must not eat the first tap
  curtain.style.opacity = "0";            // the sheet above states the transition this rides
  // the squid in the dock turns once, as the board shows (squidSpin, card-logic.js)
  setTimeout(() => { curtain.remove(); squidSpin(); }, LOAD_FADE_MS);
}
// a reading failed. only the readings BEFORE the first drawn board are the
// curtain's business: once a board is on screen the connection was made, and a
// loss after that is not the curtain's to report
function startupTrouble(){
  if (startupLifted || startupDrew || !curtain) return;
  curtain.classList.add("down");
}
// a reading got through: the globe turns again
function startupAnswered(){
  if (startupLifted || !curtain) return;
  curtain.classList.remove("down");
}
// pure: the frame-to-frame comparison, with no clock and no DOM in it. a frame
// counts as still only if nothing moved AND nothing on it is still coming, and
// either one starting again puts the count back to nothing
function createQuietWatch(need: number){
  let prev: StartupFrame | null = null, still = 0, seen = 0;
  return {
    frame(f: StartupFrame){
      seen += 1;
      const same = prev !== null && f.ph === prev.ph && f.pw === prev.pw &&
                   f.sh === prev.sh && f.st === prev.st && f.ch === prev.ch &&
                   f.vh === prev.vh && f.rh === prev.rh;
      still = same && f.art === 0 ? still + 1 : 0;
      prev = f;
      return still >= need;
    },
    seen: () => seen,
  };
}
// THE PICTURES THE READER CAN ACTUALLY SEE, and only those.
//
// Every card the board sent is built into #cards, but all except the one on show
// are display:none, so a picture on a card behind this one is a picture nobody is
// waiting for and it must not hold the start up. The card on show is asked for
// its own, and the card itself is checked for a box on the screen, which also
// covers the frame before any card is shown at all.
function startupArt(){
  const card = document.querySelector("#cards .box.sel");
  if (!card || !card.getClientRects().length) return [];
  return Array.from(card.querySelectorAll("img"));
}
// how many of those are still coming. A PICTURE THAT FAILED IS NOT ONE OF THEM:
// decode() rejects when the file will never arrive, and a rejection is an answer,
// so that node is finished with and the card around it is as done as it is going
// to get. A picture still on its way has no answer yet, and no amount of waiting
// turns into one, which is the whole reason nothing here is on a timer.
function startupPendingArt(){
  let pending = 0;
  for (const img of startupArt()){
    if (startupArtDone.has(img)) continue;
    pending += 1;
    if (startupArtAsked.has(img)) continue;
    startupArtAsked.add(img);
    const finished = () => startupArtDone.add(img);
    try {
      if (img.decode) img.decode().then(finished, finished);
      else if (img.complete) finished();
      else { img.addEventListener("load", finished, { once: true });
             img.addEventListener("error", finished, { once: true }); }
    } catch (e) { finished(); }
  }
  return pending;
}
// one frame's reading of everything the eye could catch moving: the card frame's
// box, the shown card's answer and where it stands, the viewport, and how many of
// the shown card's pictures are still coming. every one of them is READ and never
// written, because a write from the thing that is supposed to be proving the page
// is still would be the page moving again
function startupFrame(){
  const pane = document.getElementById("pane");
  const reply = document.querySelector("#cards .box.sel .replyview");
  // the typing row, read as well as the answer above it. the row can change
  // height on its own after the board is drawn, when the composer swaps its
  // plain field for the typed-formatting editor, and the answer gives up its
  // own room for it; watching both means neither can move unseen
  const row = document.querySelector("#cards .box.sel .compose");
  return {
    ph: pane ? pane.clientHeight : 0,
    pw: pane ? pane.clientWidth : 0,
    rh: row ? row.clientHeight : 0,
    sh: reply ? reply.scrollHeight : 0,
    st: reply ? Math.round(reply.scrollTop) : 0,
    ch: reply ? reply.clientHeight : 0,
    vh: Math.round(window.visualViewport ? window.visualViewport.height : window.innerHeight),
    art: startupPendingArt(),
  };
}
// Watch until the page has been still for QUIET_FRAMES frames in a row with
// nothing left to come. There is no way out of this loop other than that
// happening, on purpose: a page that keeps moving is a page that is not ready to
// be shown, and the curtain saying so is the truth rather than a hang.
function watchStartupQuiet(done: (frames: number) => void){
  if (typeof requestAnimationFrame !== "function"){ done(0); return; }
  const watch = createQuietWatch(QUIET_FRAMES);
  const step = () => {
    if (watch.frame(startupFrame())){ done(watch.seen()); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// THE WEB FACES ARRIVE AFTER THE FIRST PAINT. Their sheets are asked for off it
// (the script before the shared files), so a board can be laid out in the
// phone's own faces first and change face when they land. This answers once
// they have: the sheets answered, loaded or refused; then two frames, so the
// page has been laid out under the sheets' rules at least once, which is what
// asks for the faces at all (a frame's callbacks run before its layout, hence
// two); then document.fonts.ready, which answers once every face asked for has
// arrived or failed. Asked once and shared, by the curtain below and by each
// typing row's second fitting. Like the rest of this gate it has no clock: a
// sheet or a face still on its way keeps the curtain, and one that fails is an
// ending and lets it go.
let webFacesAsked: Promise<void> | null = null;
function webFacesLanded(){
  if (!webFacesAsked) webFacesAsked = (async () => {
    try { await window.webFontSheets; } catch (e) {}
    if (typeof requestAnimationFrame === "function")
      await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  })();
  return webFacesAsked;
}
// A live reading has been drawn. Wait for it to be finished arriving, then for
// it to be finished MOVING, which are not the same instant: a card laid out is
// still growing while its pictures decode and while the safe-area insets settle.
// Runs once per load; later readings change the board, not the startup.
async function startupRendered(){
  // a browser tab has no curtain to wait for, so the squid in the dock turns as the
  // board is first drawn; an installed window's turns as the curtain goes (liftCurtain).
  // squidSpin turns it once a load, so the later readings that come here do nothing
  if (!curtain || !curtain.isConnected) squidSpin();
  if (startupLifted || startupDrew || !curtain) return;
  startupDrew = true;
  // THE ROW THE READER WILL TYPE IN HAS TWO FACES. With the typed-formatting
  // setting on, the composer starts as the plain field and puts the editor on
  // when the vendored bundle lands, which is a file of its own and can land
  // after this board has been drawn. A curtain lifted before that swap would
  // hand over a card whose row then changes height under the reader, which is
  // the one thing this gate exists to prevent. So the swap is waited for by
  // name, on the same terms as everything else here: settled() answers when
  // the row has taken its final face, which is the editor mounted, the setting
  // off, or the editor not available at all. It carries no clock, so a bundle
  // still on its way keeps the curtain and a bundle that cannot be had lets it
  // go.
  if (typeof ComposeFormat === "object" && ComposeFormat) {
    try { await ComposeFormat.settled(); } catch (e) {}
  }
  // the card's faces, waited for by name for the same reason: a board uncovered
  // in the phone's own faces would change face under the reader when the web
  // faces land. only after them does the stillness watch begin, so the frames
  // it reads are frames of the board as it will stay
  await webFacesLanded();
  await new Promise<void>(r => requestAnimationFrame(() => r()));   // laid out and painted
  await new Promise<void>(resolve => watchStartupQuiet(frames => { startupFrames = frames; resolve(); }));
  startupStill = true;
  liftCurtain();
}

// ---- the poll ------------------------------------------------------------------------
function apply(state: PhoneBoard){
  const trace = tracePhone("begin", "render", { rev: state.rev });
  // a reading of the board has been drawn at least once, which is what lets the
  // page say a tab is empty instead of only unknown
  document.body.classList.add("stated");
  // the read marks are the board's, so they arrive with the state: taken in
  // first, ahead of the tabs and the list that draw from them
  seenSync(state);
  const onBoard = new Set(state.boxes.map(b => b.id));
  composeSync(state.boxes);   // the board's count of each card's sends, which its line is worked out from
  for (const id of Object.keys(els)){
    if (!onBoard.has(id)){
      if (hist && hist.id === id) hist = null;
      delete histCache[id];
      dropCard(id, true);
    }
  }
  for (const id of Object.keys(shelf)) if (!onBoard.has(id)) delete shelf[id];
  // and so does its kept draft, after the row's last word on the way out
  draftKeep(onBoard);
  // a project on a server whose link has been down for 30 seconds is faded
  showRemoteFade(remoteFaded(state, activeProject));
  // a project whose folder the board cannot find says so, with the way to find it
  showFolderTrouble(state, activeProject, folderHost());
  // only the cards built are drawn, with the card on show and one just made
  // built first if they are not (reachCards builds the cards around it). any
  // other card is drawn from this reading when it is built
  for (const id of [selectedId, pendingFocus]){
    const b = id && id !== "q" && !els[id] as boolean && state.boxes.find(x => x.id === id);
    if (b && (id === pendingFocus || b.project === activeProject)) makeBox(b);
  }
  for (const b of state.boxes){
    if (els[b.id]) drawCard(els[b.id], b, state);
  }
  if (selectedId && !state.boxes.some(b => b.id === selectedId && b.project === activeProject)) deselect();
  applySelection(state);
  handMadeMoved();   // the selection may have moved on its own: a card that landed in another project
  syncSelectedHistory();
  renderTabs(state);
  renderTickets(state);
  syncSpinner();   // a card's clock may have come on or gone while the drawer, and so its rows, were shut
  warmBoxFit();   // the drawer's fit with the box face, read at rest when the list changed
  queueListWarm();   // the list drawn at rest, after a load or a return (the card list drawn at rest, below)
  if (state.title && document.title !== state.title) document.title = state.title;
  // and the name an iPhone offers when the page is added to the home screen:
  // it reads this tag rather than the manifest, so the board's title has to
  // reach it too or the install prompt shows a second, older name
  const appName = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  const named = state.title ? appNameFor(state.title) : "";
  if (named && appName && appName.content !== named) appName.content = named;
  if (pendingFocus && els[pendingFocus]){
    const id = pendingFocus; pendingFocus = null;
    if (homeOpen) setHome(false);   // a card just made is named on its board
    select(id);
    editTitle(id);
    handOffTitleCatch(els[id]);
  }
  endPhoneTrace(trace, { rev: state.rev }, null, true);
}
// ---- the card list drawn at rest ------------------------------------------------------
// the list draws its rows only while it is on show (renderTickets), so the first pull after a load
// built every row, laid a whole section out and painted it inside the finger's first move: on a lane
// of 1,442 cards, in Chrome four times slower, one frame of 100 ms and a 137 px jump, where later
// pulls drop none. so the list's first draw, the one an open makes (paintMenu: its rows, their far
// marks, the fit and the shown ticket's place), is made once with the list shut and the page still:
// once the first reading is drawn and the curtain has gone, and again after each return to the
// front, once its fresh reading is in, and 200ms after a project is picked, whose rows the list does
// not hold. a reading while the list is shut still changes no row, and
// nothing keeps running: one timeout, cleared as it runs. a pull or a tap that comes first draws
// the list as it always has
const LIST_WARM_MS = 600;   // after the last reading, the return or the curtain, so the page is still
const LIST_SWITCH_WARM_MS = 200;   // after a project is picked: once the switch has drawn, well before a pull that follows
const listWarm = { due: true, timer: 0, live: false };
let listWarmFingers = 0, listWarmTouched = -Infinity;    // fingers down, and the time of the last touch event: a press is never kept waiting by this
for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"])
  window.addEventListener(type, e => {
    listWarmTouched = performance.now();
    if (type !== "touchmove") listWarmFingers = (e as TouchEvent).touches.length;
  }, { capture: true, passive: true });
function listWarmStill(){
  return !document.hidden && !window.macPhoneInactive && !!lastState && menuAvailable(tickets) &&
    !curtain.isConnected && !listWarmFingers && performance.now() - listWarmTouched > 100 && !pullGoing() && !listMoving() && !cardsMoving() &&
    !document.body.classList.contains("obstructed");   // the keyboard is up: its touches never reach the page
}
function queueListWarm(ms = LIST_WARM_MS){
  if (!listWarm.due) return;
  clearTimeout(listWarm.timer);
  listWarm.timer = window.setTimeout(warmList, ms);
}
function warmList(){
  listWarm.timer = 0;
  if (!listWarm.due || !listWarmStill()) return;   // still due: the next reading or return asks again
  listWarm.due = false;
  // a list already out was drawn by its open
  if (ticketsShown()) return;
  // a box face lays no list out (display:none), but its fit lays the list out to be read
  // (listFoot), 10 to 13ms with 530 cards, inside the first frame of a pull: so it is read here,
  // at rest, and the pull reads it again only if what it stands on has changed (fitList, below)
  const box = tickets.classList.contains("boxface");
  renderTickets(lastState!, "warm", true);
  // the open's reads come after the frame that lays the new rows out, so they find it done
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (ticketsShown() || !lastState) return;
    if (!listWarmStill()){ listWarm.due = true; queueListWarm(); return; }   // a finger or the keyboard came in these two frames
    fitList(true, box && tickets.classList.contains("boxface"));
    if (!box) centreShownTicket();
  }));
}
// the box face's fit read at rest again: after the list or the window changed while the drawer
// is shut, once the page is still (warmList)
function warmBoxFit(){
  if (!tickets.classList.contains("boxface") || ticketsShown()) return;
  listWarm.due = true;
  queueListWarm();
}
// back at the front: drawn again at rest once the fresh reading is in (apply asks too)
document.addEventListener("visibilitychange", () => { if (!document.hidden){ listWarm.due = true; queueListWarm(); } });
addEventListener("pageshow", e => { if (e.persisted){ listWarm.due = true; queueListWarm(); } });
// the curtain going is a moment of rest after a load; a page with no curtain is asked by apply
if (curtain.isConnected){
  const gone = new MutationObserver(() => { if (!curtain.isConnected){ gone.disconnect(); queueListWarm(); } });
  gone.observe(curtain.parentNode!, { childList: true });
}
// the list coming on show or going: an open does its own draw, so nothing is due after it, and the
// list's green tickets count only while it is out (spinRowsWhen, below)
new MutationObserver(() => {
  const live = tickets.classList.contains("live");
  if (live === listWarm.live) return;
  listWarm.live = live;
  if (live){ listWarm.due = false; clearTimeout(listWarm.timer); listWarm.timer = 0; }
  syncSpinner();
}).observe(tickets, { attributes: true, attributeFilter: ["class"] });
// the list's green tickets count while it is on show or still moving off, and not while it is shut
spinRowsWhen(() => ticketsShown() || listMoving());
// the board's own default title is the tool's lowercase lane name, which the
// board keeps as it is. under a home screen icon it is the app's name, so it
// is written the way the gate and the manifest write it; any other title is
// the person's own words and goes through untouched. the server's _app_name
// makes the same one exception for the manifest
function appNameFor(title: string){
  return title === "facilitator" ? "Facilitator" : title;
}
// where the trust question stands: the folder picker's drop, in the middle of the page
function trustPlace(): FolderPickerOptions {
  return { kind: "drop", back: projBtn };
}
let trustOnLoad = true;
function validateProjects(state: PhoneBoard){
  // the onboarding's sample project is never opened (sampleLane in card-logic.js)
  validProjects = new Set(Object.keys(state.pwds || {}).filter(lane => lane !== "qchat" && !sampleLane(state, lane)));
  if (!validProjects.has(activeProject)){
    localStorage.removeItem("activeproj");
    activeProject = validProjects.has("facilitator") ? "facilitator" : ([...validProjects][0] || "facilitator");
  }
  // a page that opens on a project, as the last visit left it, asks the trust question
  // first; on no it goes to the home page
  if (trustOnLoad && !wantBox){
    trustOnLoad = false;
    if (!localStorage.getItem(HOME_KEY) && !(macHost && parent.macPhoneProject && activeProject !== parent.macPhoneProject))
      trustHold(state, activeProject, () => {}, () => setHome(true), trustPlace());
  }
}
// a card asked for by a notification: its tab first, then the card itself
function goToBox(id: string){
  if (homeOpen) setHome(false);   // a notification's card is shown on its board
  if (!lastState) { wantBox = id; return; }
  const b = lastState.boxes.find(x => x.id === id);
  if (!b) { wantBox = id; lastRev = null; return; }
  if (b.project !== activeProject && validProjects.has(b.project)){
    activeProject = b.project; localStorage.setItem("activeproj", b.project);
  }
  wantBox = null;
  browse(id);
  apply(lastState);
}
// a card a message names by [[title]] (card-logic.js), opened by a tap on its title: its project
// when it is another's, its section, and the card itself, selected. a project the Mac's narrow
// view does not show is not opened. the list under [[ offers the cards of the projects open here
function openCardLink(id: string){
  const b = lastState?.boxes.find(x => x.id === id);
  if (!b || !validProjects.has(b.project!) || (macHost && parent.macPhoneProject && b.project !== parent.macPhoneProject)) return false;
  if (homeOpen) setHome(false);
  // a project not trusted in this page yet (a server's, on every load) asks its folder question
  // before the tab opens; the card opens when it is answered (true: it is on its way), not just the project's own
  if (b.project !== activeProject && trustHold(lastState, b.project!, () => openCardLink(id), null, trustPlace())) return true;
  if (b.project !== activeProject) setTab(b.project!);
  if (activeProject !== b.project) return false;
  const section = cardSection(b);
  if (section && section !== curView()) setView(section);
  select(id);
  return selectedId === id;
}
cardLinkOpen = openCardLink;
// a card just made by a press on a title no card had yet is read at once, to be opened
cardLinkReadNow = () => poll();
// each press on a title goes in the board's log (linkpress): the card, whether it opened, why
// not, the keys held and whether a finger made it, so a press that opened nothing is on record
cardLinkPressed = (id, press) => {
  const report = cardLinkPressReport(id, press);
  if (report) window.reportNotice?.(report);
};
// back and forward step through the cards this page has shown, and open each as a link does
cardTrailNow = () => (homeOpen ? null : shownId);
cardLinkCards = () => (lastState?.boxes || []).filter(b =>
  validProjects.has(b.project!) && !(macHost && parent.macPhoneProject && b.project !== parent.macPhoneProject));
// what the log is told of a notification tap, from the card reaching this page
// (notifyarrive) to where it stands once drawn, or two seconds on (notifyresult).
// the worker's own line (notifytap) shares the tap id. only fixed words, yes and
// no, the card's id and the tap's id are written, and none of it changes what a
// tap does: goToBox runs as it always did and a failure here is swallowed
function tapArrived(id: string, tap: string | null | undefined, via: string){
  tapNoteArrive(id, tap, via);
  try { goToBox(id); } finally { tapNoteResult(id, tap); }
}
function tapWords(id: string | null, tap: string | null | undefined){
  return {
    tap: typeof tap === "string" && /^[a-f0-9]{8}$/.test(tap) ? tap : "none",
    box: typeof id === "string" && id.length <= 32 && /^(?:[mt]?\d+(?:\.\d+)*|q)$/.test(id) ? id : "",
  };
}
// what is open over the card: the card list, the settings or the project list
function tapMenu(){
  const out = menuOut();
  return out === tickets ? "cards" : out === settings ? "settings" : projOpen() ? "projects" : "none";
}
function tapNoteArrive(id: string | null, tap: string | null | undefined, via: string){
  try {
    const yes: (on: unknown) => string = on => on ? "yes" : "no";
    window.reportNotice?.({ kind: "notifyarrive", ...tapWords(id, tap), via,
      reading: yes(lastState), found: yes(lastState?.boxes.some(b => b.id === id)),
      visible: yes(!document.hidden), menu: tapMenu(), home: yes(homeOpen),
      hist: yes(hist && hist.id === selectedId) });
  } catch (_) {}
}
// the result is written once: as soon as the card is the selected one, built and
// no longer waited for, looked at every tenth of a second, or after two seconds
function tapNoteResult(id: string, tap: string | null | undefined){
  try {
    const began = Date.now();
    let written = false;
    const write = () => {
      if (written) return;
      written = true;
      try {
        const yes: (on: unknown) => string = on => on ? "yes" : "no";
        window.reportNotice?.({ kind: "notifyresult", ...tapWords(id, tap),
          shown: yes(selectedId === id), covered: tapMenu(), pending: yes(wantBox === id) });
      } catch (_) {}
    };
    const look = () => {
      if (written) return;
      if ((selectedId === id && els[id] && wantBox !== id) || Date.now() - began >= 2000) write();
      else setTimeout(look, 100);
    };
    look();
  } catch (_) {}
}
// the poll's pass over one card's sent panel: the confirmed messages are the
// board's, and this phone's own unconfirmed ones are drawn after them, so a panel
// with nothing confirmed yet still stands for what is on its way. a pass
// bringing the same again touches no dom at all
function syncSentPhone(el: CardParts, b: PhoneBox){
  el.sentItems = sentFrom(b);
  drawSent(el, b.id);
}
// a send that landed after the reading a card's sent panel was last drawn
// from. a reading asked before it landed leaves the panel as the send drew it,
// Delivered (drawCard), and its revision is kept, so the reading after it
// answers nothing new and draws no card. that answer was asked after the send
// landed, and says the board's record of the card held here is the board's
// record now: the panel is drawn from it, so a message read or answered since
// shows so at once. a card whose new answer waits for a merge is left as it
// stands, to the pass that draws it (turnAgain)
function sentCatchUp(asked: number){
  for (const [id, el] of Object.entries(els)){
    if (!(el.sendGuard! > (el.sentDrawnAt || 0)) || el.sendGuard! > asked) continue;
    const b = lastState!.boxes.find(x => x.id === id);
    if (!b || el.reply.dataset.raw !== replyFull(b)) continue;
    syncSentPhone(el, b);
    el.sentDrawnAt = asked;
  }
}

// ---- reading the board -------------------------------------------------------------
// one reading at a time, each with a deadline, spaced POLL_MS apart while the
// page is on screen and further apart while the board is not answering. the
// reading names the revision this page holds, so a board that has not changed
// answers in a few hundred bytes, and one that has sends only the cards that
// changed since (mergeReading), and it asks after every operation still
// pending, so on waking what landed while the phone slept is drawn from the
// board's receipts and what did not is sent again. a board that stops
// answering while the app is in use changes nothing on screen: what is shown
// is the last reading, and linkDown below says when the white screen comes up
const POLL_MS = 1200, POLL_DEADLINE_MS = 8000, POLL_BACKOFF_MAX_MS = 15000;
// the deadline is on the answer starting. a body that has started is slow and
// not lost for as long as it keeps arriving, and is given up only after this
// long with nothing more of it (readingText)
const POLL_STALL_MS = 8000;
let lastRev: number | null = null;                   // the revision lastState is of; null before the first reading
// the cards of the reading last drawn, exactly as the board sent them, with its
// revision and the server run that made it (mergeReading). null holds nothing,
// and the next reading that brings cards brings all of them
let servedCards: ServedCards | null = null;
// a whole reading has been through the pass over the cards without throwing.
// held apart from lastState, because a reading can be held and still never have
// reached the screen, and the startup curtain answers to the drawing rather than
// to the holding
let drewBoard = false;
// A create answer can race a reading that was already in flight. Until a
// reading reaches the create's revision, an older snapshot may not erase the
// card and the title editor that the confirmed answer has just drawn.
let createRevFloor: number | null = null;
let pollAgain = false, pollTimer: number | null = null, pollGap = POLL_MS;
// the page reads when the board's live line rings, and on the timer only while
// that line is down, after a reading that did not get through, and while a send
// waits for its receipt, which only a reading asking after it brings. The phone
// holds the line itself (BoardLine.connect, at the end of this page), and the
// Mac's narrow view hears it through the board around it (macHost.listen). A
// page with no line (pollRings null: its board-line.js did not load) reads on
// the timer for good
let pollRings: BoardLineClient | null = null;
function pollTimed(){
  return !pollRings || !pollRings.up || pollFails > 0 ||
    ops.some(o => o.state === "pending" || o.state === "unsure");
}
// a timed reading that falls due while a panel on the card runs, or a page turns,
// is put off a moment and not dropped (cardsMoving in card-logic.js): a reading
// that brings a change has to be drawn, since the revision it carries is only
// ever handed over once. so is one that falls due while the card list is under
// a finger or on its run (listMoving), so drawing it does not stall the run: a
// reading waits for the finger to lift and then at most one run
const RUN_WAIT_MS = 250;
function schedulePoll(ms: number){
  clearTimeout(pollTimer); pollTimer = null;
  if (document.hidden) return;   // a hidden page reads nothing; the resume reads at once
  // while the white screen is up its count names the next reading (downCount)
  if (document.body.classList.contains("down")) return;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    if (cardsMoving()){ schedulePoll(RUN_WAIT_MS); return; }
    if (listMoving()){ schedulePoll(RUN_WAIT_MS); return; }
    poll();
  }, ms);
}
// THE WHITE SCREEN IS FOR AN APP BEING OPENED, NEVER FOR ONE IN USE, AND ONLY FOR A
// BOARD THAT HAS STAYED UNREACHABLE.
//
// The app is being opened when the page loads and each time it comes back on
// screen (linkOpened). The readings asked after that moment decide. One that is
// not answered is not yet a board that is down: right after the phone wakes the
// app, one request often fails on the phone's own side (a connection kept from
// before went dead) while the board is up. So an unanswered reading is tried
// again on a fresh request (no-store) after a short wait, and the screen comes up
// only when the board has stayed unreachable across DOWN_TRIES_MIN tries that
// span DOWN_SPAN_MS, counted from the first try's ask to the last one's failure
// (downVerdict). Any answer from the board in that time, to the reading or to any
// other request the page makes, means it is up: the tries are dropped and no
// screen comes (boardAnswers). What the board itself says is not waited on: a
// refusal (401, 403) and an answer that is not ok (a proxy's 502, the board's own
// stop or restart) bring the screen at once, as they always did. Once a reading
// asked after the opening is answered the app is in use, and a board that stops
// answering then never brings the screen up, however long it stays gone. A
// reading asked before the opening neither shows the screen nor ends the opening.
// A touch, a tap, a key or typing before the first reading is answered also ends
// the opening: a hand on the app is an app in use, and the screen never comes up
// over it. The screen goes away on any answer. The screen is logged under its own
// name (downscreen) when it comes up, when it goes and when tries failed but the
// board answered before it came, each with the tries that led to it (count, span,
// the first and last try's time, the kind of failure).
//
// While the screen is up, its count under the words runs the readings: each
// try at zero is one reading, with that reading's own deadline, and nothing
// else is scheduled (schedulePoll), so the count shown is the reading made. A
// page put away tries nothing until it is back, and coming back tries at once
// (resume)
let opening = true, openedAt = Date.now();
/* THE RULE FOR "THE BOARD IS DOWN", ON EVIDENCE (kept as the same numbers in m-sw.js, which gives the
   cold open the same wait: tests/phone-down-rule.test.cts).

   The screen comes up when DOWN_TRIES_MIN tries in a row have failed and the first try's ask to the
   latest failure spans DOWN_SPAN_MS. The waits between tries are DOWN_GAPS_MS (after the first failed
   try, the second, and every one after), so a board that refuses at once is tried at 0, 0.5, 1.5 and
   3 seconds and the screen comes at about 3 seconds. A try after the first gives up at
   DOWN_TRY_DEADLINE_MS, so a board that takes the connection and says nothing brings it at about 15
   seconds, the first reading's own deadline and two short tries.

   Why these: the readings from the phone's logs that failed on a return failed in 139 to 235 ms with
   the board up, and the next reading, 3 seconds on, was answered; none of the 39 such returns since
   early November is known to have failed twice running. The same fresh request made 0.5 seconds on
   goes out on a new connection, which is what a dead one needed. Three tries over three seconds is
   more than any of those, and a board that is really gone stays gone through it. */
const DOWN_TRIES_MIN = 3, DOWN_SPAN_MS = 3000, DOWN_TRY_DEADLINE_MS = 3000;
const DOWN_GAPS_MS = [500, 1000, 1500];
// the tries of this opening the board has not answered, oldest first
let downTries: DownTry[] = [];
// the screen as this rule put it up, for the log that says when it went
let downShown: { at: number; face: string; summary: Record<string, unknown> } | null = null;
// how a reading was lost, when no answer came: "timeout" is the page giving up on it (within), the
// rest a request the phone's own network failed
function downFailure(error: unknown): "fetch" | "timeout"{
  return error instanceof Error && /^nothing came from the board/.test(error.message) ? "timeout" : "fetch";
}
// what the tries say, in the numbers the log keeps
function downSummary(now: number){
  const tries = downTries, first = tries[0], last = tries[tries.length - 1];
  const whole = (n: number) => Math.max(0, Math.min(600000, Math.round(n)));
  return first ? { tries: Math.min(1000, tries.length), span: whole(now - first.asked), first: whole(first.ms),
    last: whole(last.ms), error: last.error } : { tries: 0, span: 0, first: 0, last: 0, error: "fetch" };
}
// the white screen's own line in the client log (downscreen), through the page's reporter
function downNote(event: "shown" | "cleared" | "recovered", face: string, summary: Record<string, unknown>, stood: number){
  try {
    window.reportNotice?.({ kind: "downscreen", event, face, ...summary,
      stood: Math.max(0, Math.min(86400000, Math.round(stood))) });
  } catch (_) {}
}
// whether the tries so far are a board that is down, and if not how long to wait for the next
function downVerdict(now: number): { down: boolean; wait: number }{
  const fails = downTries.length;
  if (fails >= DOWN_TRIES_MIN && now - downTries[0].asked >= DOWN_SPAN_MS) return { down: true, wait: 0 };
  return { down: false, wait: DOWN_GAPS_MS[Math.min(fails, DOWN_GAPS_MS.length) - 1] };
}
// the screen up, for the face its words say, with the log line
function downShow(face: string){
  downFace();
  if (document.body.classList.contains("down")) return;
  downScreen(true);
  downCount.start();
  const summary = downSummary(Date.now());
  downShown = { at: Date.now(), face, summary };
  downNote("shown", face, summary, 0);
}
// the board answered: the tries are dropped, and the log says what came of them
function downAnswered(){
  const held = downTries.length, summary = downSummary(Date.now());
  downTries = [];
  if (downShown){
    const shown = downShown;
    downShown = null;
    downNote("cleared", shown.face, shown.summary, Date.now() - shown.at);
  } else if (held) downNote("recovered", "board", summary, 0);
}
/* THE WHITE SCREEN'S COUNT TO ITS NEXT TRY. A copy of the function in m-sw.js
   that the worker's own down screen runs, kept as the same text
   (tests/phone-server-down-retry.test.cjs): change both.

   Under the words the line reads "Trying again in 3 seconds", then 2, then
   "1 second", a second apart. Just before zero the "in N seconds" fades out and
   the spinner fades in to the left of "Trying again" (the CSS fade is FADE_MS), and
   at zero ask() makes the try. A try that is answered resolves true and the
   screen goes; one that is not resolves false and the count starts again, once
   the spinner has made at least one whole turn, so a try refused at once is
   still seen being made. now() skips what is left of a count. */
function downRetry(line: Element, ask: () => Promise<boolean>): DownRetry{
  const GAP_S = 3, FADE_MS = 260, TURN_MS = 800;
  const words = line.querySelector(".in")!;
  let timers: number[] = [], on = false, trying: object | null = null;
  const at = (ms: number, then: () => void) => { timers.push(setTimeout(then, ms)); };
  const clear = () => { for (const timer of timers) clearTimeout(timer); timers = []; };
  const say: (n: number) => void = n => { words.textContent = " in " + n + (n === 1 ? " second" : " seconds"); };
  function count(){
    clear();
    say(GAP_S);
    line.classList.remove("trying");
    for (let n = GAP_S - 1; n >= 1; n--) at((GAP_S - n) * 1000, () => say(n));
    at(GAP_S * 1000 - FADE_MS, () => line.classList.add("trying"));
    at(GAP_S * 1000, run);
  }
  async function run(){
    clear();
    line.classList.add("trying");
    const mine = trying = {};
    const began = Date.now();
    let answered = false;
    try { answered = await ask(); } catch (_) {}
    if (trying !== mine) return;   // stopped, or started over, while it ran
    trying = null;
    if (!answered) at(Math.max(0, began + TURN_MS - Date.now()), count);
  }
  return {
    start(){ if (!on){ on = true; count(); } },
    stop(){ if (on){ on = false; trying = null; clear(); line.classList.remove("trying"); } },
    now(){ if (on && !trying) run(); },
  };
}
/* THE WHITE SCREEN'S WORDS. A copy of the function in m-sw.js that the worker's own
   down screen runs, kept as the same text (tests/phone-server-down-retry.test.cjs):
   change both.

   The screen says what its page knows and nothing more. mode is "board" (the board
   did not answer, whatever the cause), "phone" (the device has no connection:
   navigator.onLine is false, which says so for certain, on a page that reaches the
   board over the network), "page" (the page's own script threw before its first
   board, the board having sent it), "signin" (the board answered that the sign-in
   is not taken, and a reopened app signs in again) or "refused" (a reading was
   answered with a 403, which no route of the board gives a reading: what refused
   it is not known, and nothing the person can do is known to help, so it says
   only that, and goes on trying). A screen that waits on the person or the
   connection, and not on a count, has no count and no spinner (.still). A line
   that waits with nothing moving beside it ends with a no-break space and "..." (the one
   line of "phone"), and one with a count or a spinner beside it ends with no dots, and
   none ends with a full stop. */
function downWords(screen: Element, mode: string){
  const again = "Trying again";
  const words: Record<string, string[]> = {
    board: ["Your board isn't answering", again],
    phone: ["Your phone is offline", "Waiting for a connection\u00a0..."],
    page: ["This page didn't start", again],
    signin: ["This phone needs to sign in again", "Close the app and open it again"],
    refused: ["This phone's request was refused", again],
  };
  const says = words[mode] || words.board;
  const first = screen.querySelector("p")!.lastChild!, second = screen.querySelector(".retry")!.childNodes[1];
  first.textContent = says[0];
  second.textContent = says[1];
  screen.classList.toggle("still", mode === "phone" || mode === "signin");
}
/* THE PAGE'S OWN RELOAD, FETCH FIRST. A copy of the function in m-sw.js that the worker's own
   down screen runs, kept as the same text (tests/phone-page-reload.test.cts): change both.
   The page that reloads itself (onto new files, out of the white screen, after its sign-in
   ended) asks its worker for the page first, and reloads only when the worker has it from
   the board, whole, with every file of it, so the reload is answered at once and the screen
   is never blank in between. true once the page has been reloaded or was no longer wanted
   (still() says so), false when the board did not give it: the screen says so and asks
   again. See the function in m-sw.js for the rest. */
function pageReload(still?: () => boolean, hearFirst?: boolean): Promise<boolean>{
  const reload = () => { if (!still || still()) location.reload(); return true; };
  const here = /^(localhost|127\.[\d.]+|\[::1\])$/.test(location.hostname);
  if (here && !hearFirst) return Promise.resolve(reload());
  const worker = here ? null : navigator.serviceWorker?.controller;
  // the worker's word: true or false once it has the board's answer, null when it said nothing
  // within 3 seconds of being asked (no worker that knows to ask for a page); it watches the board itself
  const ask = () => new Promise<boolean | null>(resolve => {
    const channel = new MessageChannel();
    let timer = setTimeout(() => finish(null), 3000);
    const finish = (said: boolean | null) => { clearTimeout(timer); channel.port1.close(); resolve(said); };
    channel.port1.onmessage = event => {
      if (event.data?.ok !== undefined) return finish(!!event.data.ok);
      clearTimeout(timer);
      timer = setTimeout(() => finish(false), 60000);
    };
    try { worker!.postMessage({ kind: "get-page", url: location.href }, [channel.port2]); } catch (error) { finish(null); }
  });
  return (async () => {
    const got = worker ? await ask() : null;
    if (got !== null) return got ? reload() : false;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 8000);
    try {
      const answer = await fetch(location.href, { cache: "no-store", signal: stop.signal });
      return answer.ok ? reload() : false;
    } catch (error) {
      return false;
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  })();
}
// a try is one reading, answered when the screen has gone with it
const downCount = downRetry(document.querySelector("#serverdown .retry")!,
  () => document.hidden ? Promise.resolve(false) : poll().then(() => !document.body.classList.contains("down")));
function linkOpened(){
  opening = true; openedAt = Date.now(); downTries = [];
}
function linkTouched(){
  // a touch on the white screen itself is not use of the app
  if (opening && !document.body.classList.contains("down")){ opening = false; downTries = []; }
}
// a 401 is the phone's sign-in ended: signed out, the phone password changed
// on the Mac, or 30 days unused. The page opens itself again, and the board
// answers that open with the password page. The mark kept for this tab stops a
// page that is refused again from opening itself over and over, and the next
// good reading lets it go (readBoard). The open is fetched first (pageReload): the page
// that comes back is the board's own answer, the password page, and reloads at once; when
// the board does not give it the mark is let go, since no open was made
const SIGNIN_RELOAD_MARK = "facilitator-signin-reload";
function signinEnded(){
  try {
    if (sessionStorage.getItem(SIGNIN_RELOAD_MARK)) return false;
    sessionStorage.setItem(SIGNIN_RELOAD_MARK, "1");
  } catch (_) { return false; }
  pageReload().then(reloaded => {
    if (!reloaded) try { sessionStorage.removeItem(SIGNIN_RELOAD_MARK); } catch (_) {}
  });
  return true;
}
// true when the reading is one of the tries still being waited on: nothing is said of it yet, and the
// next try is soon (pollGap)
function linkDown(asked: number, response: Response | null, error?: unknown): boolean{
  if (response && response.status === 401 && signinEnded()) return false;
  // an answer that refuses is still an answer: the board is there. but with no board drawn yet,
  // a page the board turns away again (a sign-in it no longer takes after the page has opened
  // itself once more, or a refusal) has nothing to show, so the white screen says which, and
  // goes when a reading is taken
  if (response && (response.status === 401 || response.status === 403)){
    if (opening && asked >= openedAt && !macHost && !boardDrawn()){
      downWhy = response.status === 401 ? "signin" : "refused";
      downShow(downWhy);
      return false;
    }
    linkUp(asked);
    return false;
  }
  if (downWhy === "signin" || downWhy === "refused") downWhy = null;
  if (!opening || asked < openedAt) return false;
  downFace();
  if (document.body.classList.contains("down")) return false;
  const now = Date.now();
  // the board said so itself (a proxy's 502 or 503, its own stop or restart): not a try that got lost
  if (response && !response.ok){
    downTries.push({ asked, ms: now - asked, error: "status" });
    downShow("board");
    return false;
  }
  downTries.push({ asked, ms: now - asked, error: downFailure(error) });
  const verdict = downVerdict(now);
  if (verdict.down){ downShow("board"); return false; }
  pollGap = verdict.wait;
  return true;
}
// any request of this page answered by the board, whatever it asked for: the board is up. Tries that
// were being waited on are dropped and the reading that decides is made at once; a white screen that
// stands for the board not answering takes its try now. A proxy's answer (500 and over) is not the
// board's, and a reading is its own answer
function boardAnswers(status: number, url: string){
  if (status >= 500 || /\/m\/state(\?|$)/.test(url)) return;
  if (document.body.classList.contains("down")){
    if (!downWhy) downCount.now();
    return;
  }
  if (!downTries.length) return;
  downAnswered();
  pollGap = POLL_MS;
  poll();
}
if (typeof window !== "undefined" && typeof window.fetch === "function"){
  const through = window.fetch;
  window.fetch = function(this: unknown, input: RequestInfo | URL, init?: RequestInit){
    const asked = through.apply(this, arguments as unknown as Parameters<typeof fetch>);
    const url = typeof input === "string" ? input : (input as Request | URL).toString();
    asked.then(answer => { try { boardAnswers(answer.status, url); } catch (_) {} }, () => {});
    return asked;
  } as typeof fetch;
}
function linkUp(asked: number){
  if (asked >= openedAt) opening = false;
  if (downWhy !== "page") downWhy = null;
  downAnswered();
  downScreen(false);
  downCount.stop();
}
// one reading at a time. asked while one is out, poll answers with the reading
// that follows it, so whoever waits on it gets a reading asked for after their
// change landed, never the one that was already on its way
let pollRun: Promise<void> | null = null;
function poll(){
  if (pollRun){
    pollAgain = true;
    return pollRun.then(() => pollRun || null);
  }
  pollRun = readBoard().finally(() => {
    pollRun = null;
    if (pollAgain){ pollAgain = false; poll(); }
    else if (pollTimed()) schedulePoll(pollGap);
  });
  return pollRun;
}
// a promise given ms to settle. past that the fetch it belongs to is called
// off and the reading fails, as a reading the board never answered does
function within<T>(promise: Promise<T>, ms: number, abort: AbortController){
  let timer: number | null = null;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { abort.abort(); reject(new Error("nothing came from the board for " + ms + " ms")); }, ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
// the body of a reading, taken in as it arrives: a download that keeps
// arriving is waited for however slow it is, and one that brings nothing for
// POLL_STALL_MS is lost. a browser that cannot hand the body over in pieces
// reads it whole, on the one clock
async function readingText(r: Response, abort: AbortController){
  const reader = r.body && typeof r.body.getReader === "function" && typeof TextDecoder === "function"
    ? r.body.getReader() : null;
  if (!reader) return within(r.text(), POLL_STALL_MS, abort);
  const decoder = new TextDecoder();
  let text = "";
  for (;;){
    const piece = await within(reader.read(), POLL_STALL_MS, abort);
    if (piece.done) return text + decoder.decode();
    text += decoder.decode(piece.value, { stream: true });
  }
}
// THE CARDS A READING BRINGS, LAID OVER THE ONES THIS PAGE HOLDS.
//
// A whole reading brings every card. A lean one, which the board sends only to
// a page that named the reading it holds (delta in the query, and the answer's
// delta is that revision), brings the cards that changed since then and no
// others: the ids gone since (gone), where each new card sits (after, its id
// to the id before it, "" for the first), how many cards there are (count),
// and the whole order (ids) only when the rest cannot rebuild it. The page holds
// the reading it names either because it has drawn it, or because it kept the
// cards of one between opens (THE CARDS KEPT BETWEEN OPENS, below). The board
// keeps no order for each revision (server.py PhoneJournal): its cards are only
// ever added and removed, so a new card is put after the card before it in the
// board's order now, and the answer carries a mark of that order (orderMark)
// which the order rebuilt here must match, as it must match the count.
//
// The page is handed a fresh copy of every card, as a whole reading always
// handed it fresh cards: a pass writes into its cards (a tap held on a card,
// holdFlags) and knows a new reading's card by its being a new object, and the
// cards kept here, as the board sent them, never see those writes. null when a
// lean reading does not fit what is held: none of it is drawn, and the whole
// board is asked for again
//
// A mark of the order of the cards, which the board works out the same way
// over the same ids (server.py _order_mark): FNV-1a over the ids joined by a
// line break
function orderMark(ids: string[]){
  const text = ids.join("\n");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++){ h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function mergeReading(held: ServedCards | null, data: PhoneState): ServedCards | null{
  const list = Array.isArray(data.boxes) ? data.boxes : [];
  const epoch = typeof data.epoch === "string" ? data.epoch : null;
  if (data.delta == null){
    const cards = new Map<string, PhoneBox>(), order: string[] = [];
    for (const b of list){ cards.set(b?.id, b); order.push(b?.id); }
    // a board holding one id twice is drawn as it comes and never built on
    return { rev: data.rev, epoch: cards.size === order.length ? epoch : null, cards, order,
             boxes: Array.isArray(data.boxes) ? list.map(b => b && typeof b === "object" ? { ...b } : b) : data.boxes! };
  }
  if (!held || data.delta !== held.rev || epoch === null || epoch !== held.epoch) return null;
  if (!Number.isSafeInteger(data.count) || !list.every(b => b && typeof b === "object")) return null;
  const gone = new Set<string>(Array.isArray(data.gone) ? data.gone : []);
  const after = data.after && typeof data.after === "object" ? data.after : {};
  const cards = new Map<string, PhoneBox>(held.cards);
  for (const id of gone) cards.delete(id);
  let order = held.order.filter(id => !gone.has(id));
  for (const b of list){
    cards.set(b.id, b);
    if (Array.isArray(data.ids) || !Object.prototype.hasOwnProperty.call(after, b.id)) continue;
    // a card the board says is new and the page holds (one that came back, or came on the
    // board at a revision this page's reading was made at) is taken out and put where it now is
    const was = order.indexOf(b.id);
    if (was >= 0) order.splice(was, 1);
    const before = after[b.id];
    const at = before === "" ? 0 : order.indexOf(before) + 1;
    if (at === 0 && before !== "") return null;
    order.splice(at, 0, b.id);
  }
  if (Array.isArray(data.ids)) order = data.ids.slice();
  const count = data.count;
  if (order.length !== count || cards.size !== count || new Set(order).size !== count ||
      !order.every(id => cards.has(id))) return null;
  if (typeof data.orderMark === "string" && orderMark(order) !== data.orderMark) return null;
  return { rev: data.rev, epoch, cards, order, boxes: order.map(id => ({ ...cards.get(id)! })) };
}
// THE CARDS KEPT BETWEEN OPENS, AND WHY NONE OF THEM IS EVER DRAWN ON THEIR OWN.
//
// An open of the app holds nothing, so its first reading was the whole board:
// about 570 KB sent, seconds on a phone's link, of which almost every card is as
// the last open left it. So the page keeps the cards of the reading it holds, as
// the board sent them, text included, in the board's order, with the revision and
// the board's run, in its own IndexedDB (COPY_DB), and the next open names that
// reading to the board (held and delta in the query), which answers with the
// cards that changed since it, from the journal it keeps of its run
// (server.py PhoneJournal). The answer is laid over the kept cards by
// mergeReading, and that is what is drawn: the same cards, fields, order and
// sections a whole reading would have drawn. Nothing is drawn from the kept
// copy itself, and the startup screen waits for the board's answer as it always
// did, so a copy shortens the download and can never make a start look connected
// when it is not.
//
// It is kept when the app goes to the background and when the page unloads
// (keepCopy), not after each reading: the board can build on any reading its run
// made, so a copy that is not the newest is no less right. It is written in one
// transaction, so a half-written copy is never there to be read. It is the page's
// own: sent nowhere, never written to a report (a failure here is reported in
// fixed words and never by the text that failed), and wiped at sign out, when a
// reading is answered with a 401 (the sign-in ended) or a 403, on the sign-in
// page (m-gate.html), and with the rest of the page's data.
//
// Any doubt throws it away and reads the whole board: a copy of another page's
// code (its format is made from the code that writes, reads and lays it over),
// another address, or that does not parse or holds an id twice; a reading that
// does not fit it; a write that failed. The Mac's narrow view keeps none: its
// board is the Mac's own.
const COPY_DB = "facilitator-m-copy", COPY_STORE = "board", COPY_KEY = "copy";
const COPY_WAIT_MS = 400;   // the most the first reading waits for the kept copy to be read
let heldCopy: KeptCopy | null = null;   // the copy the first reading is built on, until a reading has been answered
let copyOff = false;                    // signed out, or refused: nothing is kept again until the page is opened anew
let copySaved: ServedCards | null = null, copyAwaited = false;
// the format: a mark of the code that makes a kept copy, reads it and lays a
// reading over it, so a copy made by other code is never read by this
function copyFormat(){
  let h = 0x811c9dc5;
  for (const text of [copyRecord, copyCards, mergeReading, orderMark].map(String))
    for (let i = 0; i < text.length; i++){ h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return "1." + (h >>> 0).toString(16);
}
function copyRecord(s: ServedCards): KeptCopy{
  return { format: copyFormat(), origin: location.origin, rev: s.rev, epoch: s.epoch!,
           text: JSON.stringify(s.order.map(id => s.cards.get(id))) };
}
// the kept cards as a reading held, or null when they do not parse or are not a list of cards
// with an id each, once each. a failure says nothing of the text it failed on
function copyCards(rec: KeptCopy): ServedCards | null{
  try {
    const list: unknown = JSON.parse(rec.text);
    if (!Array.isArray(list)) return null;
    const cards = new Map<string, PhoneBox>(), order: string[] = [];
    for (const b of list){
      if (!b || typeof b !== "object" || typeof b.id !== "string" || cards.has(b.id)) return null;
      cards.set(b.id, b); order.push(b.id);
    }
    return { rev: rec.rev, epoch: rec.epoch, cards, order, boxes: [] };
  } catch (_) { return null; }
}
function copyUsable(rec: unknown): rec is KeptCopy{
  const r = rec as Partial<KeptCopy> | null;
  return !!r && typeof r === "object" && r.format === copyFormat() && r.origin === location.origin &&
    Number.isSafeInteger(r.rev) && r.rev! >= 0 && typeof r.epoch === "string" && r.epoch !== "" &&
    typeof r.text === "string";
}
function copyOpen(){
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(COPY_DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(COPY_STORE); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("blocked"));
  });
}
// one transaction on the copy's store: work gets the store and a setter for the value the call
// answers with once the transaction has completed
async function copyRun<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, give: (value: T) => void) => void){
  const db = await copyOpen();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(COPY_STORE, mode);
      let result: T | undefined;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      work(tx.objectStore(COPY_STORE), value => { result = value; });
    });
  } finally { db.close(); }
}
// the copy thrown away: the whole database, so nothing of it is left. answers when it is gone,
// or after two seconds, or when something else holds it open (it goes when that lets go)
function copyDrop(){
  return new Promise<void>(resolve => {
    heldCopy = null;
    if (typeof indexedDB === "undefined") return resolve();
    try {
      const del = indexedDB.deleteDatabase(COPY_DB);
      del.onsuccess = del.onerror = del.onblocked = () => resolve();
    } catch (_) { resolve(); }
    setTimeout(resolve, 2000);
  });
}
// the copy thrown away for good: the sign-in ended or the app was signed out, so none is
// kept again by this page
function copyEnd(){
  copyOff = true;
  return copyDrop();
}
async function copyLoad(){
  if (macHost || typeof indexedDB === "undefined") return;
  try {
    const rec = await copyRun<unknown>("readonly", (store, give) => {
      store.get(COPY_KEY).onsuccess = event => give((event.target as IDBRequest).result);
    });
    if (rec == null) return;
    if (!copyUsable(rec)){ void copyDrop(); return; }
    if (!copyOff) heldCopy = rec;
  } catch (_) { void copyDrop(); }
}
const copyLoaded = copyLoad();
// the cards held now, kept: when the app goes to the background and when the page unloads
function keepCopy(){
  const s = servedCards;
  if (copyOff || macHost || typeof indexedDB === "undefined" || !s || !s.epoch || s === copySaved) return;
  let rec: KeptCopy;
  try { rec = copyRecord(s); } catch (_) { return; }
  copySaved = s;
  copyRun<void>("readwrite", store => { store.put(rec, COPY_KEY); }).catch(() => {
    copySaved = null;
    void copyDrop();
  });
}
// A NEW VERSION OF THE BOARD. Every reading names the version the board shows
// (#npversion in index.html). A new one does not reload the page: the page's own
// files are what it reloads for, and they have a mark of their own (restart.codeSeen,
// below), so a version alone has no new code to load. The version in the heading and
// the phone's kept copy of it (brandVersion) take the new one in place. the first
// version heard is the one this page loaded with, and is written there too when the
// kept copy is of an older one, as a page reloaded for new files comes up
let boardVersion: string | null = null;
function typingHere(){
  const at = document.activeElement as PageElement | null;
  return !!at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName));
}
function versionSeen(version: string){
  if (typeof version !== "string" || !version || version === boardVersion) return;
  boardVersion = version;
  brandVersion(version);
}
// THE BOARD RESTARTING, AND THE PAGE'S OWN CODE CHANGING, as card-logic.js says
// (restartCover): the page's cover, over the whole page, and in the Mac's narrow
// view over the whole window the page fills. Every reading names the run of the
// board (epoch) and the files this page is made of by a mark (page, server.py
// _phone_code_mark). A page a notification opened by its address reloads onto the
// card it is on, not that one again: the entry is marked as seen, as the spare
// page marks its own
const PAGE_RELOAD_MARK = "facilitator-page-reload";
const restart = restartCover({
  root: document.body,
  kept: PAGE_RELOAD_MARK,
  typing: typingHere,
  leaving(){
    try {
      if (!history.state?.phonePage) history.replaceState({ ...(history.state || {}), phonePage: "board" }, "");
    } catch (_) {}
  },
  reload: () => pageReload(),
});
// the body says when one of the page's full-screen overlays is up (body.overlayup), for
// the sent bubble's flight lowered under it in the sheet: the startup curtain, the sign
// out question, the board restarting or reloading until its white has faded, a veil, a
// picture opened full screen. the server-down screen marks the body itself (body.down)
markCovers("#loading, #signoutask:not([hidden]), #restarting:is(.on, .said), .qn-veil.open, #picfull.on");
// a reading that was not answered: the response, when one came. A refusal (401,
// 403) is the board answering
function boardAway(response: Response | null){
  if (response && (response.status === 401 || response.status === 403)) restart.answered(null);
  else restart.away();
}
// a reply box listening (dictation.js) holds the reload back, from its start until
// the words it heard have landed in the box and the faint ones have gone; then a
// reload that waited goes ahead (restart.listens)
function pageListens(on: boolean){
  restart.listens(on);
}
// the fetch and the render each get their own try, as on the board: a failed
// reading is for a server that did not answer, and a card that will not draw is
// reported instead of being dressed up as one
async function readBoard(){
  clearTimeout(pollTimer); pollTimer = null;
  // the first reading waits a moment for the cards kept between opens to be read
  if (!copyAwaited){
    copyAwaited = true;
    let timer = 0;
    await Promise.race([copyLoaded, new Promise<void>(resolve => { timer = setTimeout(resolve, COPY_WAIT_MS); })]);
    clearTimeout(timer);
  }
  const asked = Date.now();   // when this state was asked for, which is what says
  // whether it can know about a message sent since
  noteDoing("poll");
  let data: PhoneState | null = null;
  const trace = tracePhone("begin", "request", { route: "/m/state" });
  let response = null;
  // the cards kept between opens, for a page that holds no reading yet
  const keptNow = lastRev == null && !servedCards ? heldCopy : null;
  try {
    const query = ["since=" + (lastRev == null ? "" : lastRev)];
    // holding the cards of the reading it names, the page can take only the
    // ones that changed since. a board that does not know the word sends all of
    // them, as it always did
    if (lastRev != null && servedCards && servedCards.rev === lastRev && servedCards.epoch)
      query.push("delta=" + encodeURIComponent(servedCards.epoch));
    // with no screen yet but cards kept from the last open, it names those: the board
    // answers a changed reading whose cards are the ones that changed since them
    else if (keptNow) query.push("held=" + keptNow.rev, "delta=" + encodeURIComponent(keptNow.epoch));
    const waiting = askIds();
    if (waiting.length) query.push("ops=" + waiting.map(encodeURIComponent).join(","));
    const headersTrace = tracePhone("begin", "phase", { action: "state", part: "fetch-headers" });
    const abort = new AbortController();
    // a try after the first of an opening that went unanswered gives up sooner (DOWN_TRY_DEADLINE_MS)
    const r = await within(fetch("/m/state?" + query.join("&"), { cache: "no-store", signal: abort.signal }),
      opening && downTries.length ? DOWN_TRY_DEADLINE_MS : POLL_DEADLINE_MS, abort);
    endPhoneTrace(headersTrace, { action: "state", part: "fetch-headers", status: r.status }, r);
    response = r;
    if (!r.ok) throw new Error("status " + r.status);
    const jsonTrace = tracePhone("begin", "phase", { action: "state", part: "json" });
    const text = await readingText(r, abort);
    const timing = phoneDeveloperMode ? tracePhone("jobStart", "json") : null;
    try { data = JSON.parse(text) as PhoneState; }
    finally { if (timing) tracePhone("jobEnd", timing); }
    const declaredSize = r.headers.get("Content-Length");
    const size = declaredSize === null ? NaN : Number(declaredSize);
    endPhoneTrace(jsonTrace, { action: "state", part: "json", changed: !!data.changed,
      ...(Number.isSafeInteger(size) && size >= 0 ? { bytes: size } : {}) });
    try { window.phoneHistory?.capability(data.incidentSchema); } catch (_) {}
  } catch (e) {
    pollFails++;
    pollGap = Math.min(POLL_BACKOFF_MAX_MS, pollGap * 2);
    // the sign-in ended or the board refused: the cards kept between opens go
    if (response && (response.status === 401 || response.status === 403)) void copyEnd();
    // a try still being waited on (linkDown) says nothing yet: not to the restart cover's count, not to the globe
    if (!linkDown(asked, response, e)){
      boardAway(response);
      startupTrouble();   // the board could not be reached: the startup globe stops, and reddens
    }
  }
  endPhoneTrace(trace, { status: response?.status || 0, rev: data?.rev,
    ...(data ? {} : { outcome: "retry" }) }, response);
  if (data){
    const timing = phoneDeveloperMode ? tracePhone("jobStart", "board") : null;
    try {
      pollFails = 0; pollGap = POLL_MS;
      linkUp(asked);
      try { sessionStorage.removeItem(SIGNIN_RELOAD_MARK); } catch (_) {}
      startupAnswered();   // a reading got through: the startup globe turns again
      restart.answered(data.epoch);
      restart.codeSeen(data.page);
      versionSeen(data.version);
      // whether the downloads the agents wait on cover the page, on its own try
      try { setupCover.see(data.live?.setup, false); } catch (e) {
        if (typeof reportProblem === "function") reportProblem("error", e);
      }
      speechWatch(data);
      // an agent that stopped unexpectedly: its pop-up, the moment it comes (crashNotices, card-logic.js),
      // or once the downloads the agents wait on no longer cover the page, one screen at a time
      try { if (!setupCover.isOpen()) crashNotices(data.live && data.live.crashes); } catch (e) {
        if (typeof reportProblem === "function") reportProblem("error", e);
      }
      // and the html pages waiting to be drawn and checked before they are posted (magicChecks, card-logic.js)
      try { magicChecks(data.live && data.live.checks); } catch (e) {
        if (typeof reportProblem === "function") reportProblem("error", e);
      }
      if (createRevFloor != null && Number.isSafeInteger(data.rev) && data.rev < createRevFloor){
        pollAgain = true;
        if (!opsStarted){ opsStarted = true; wakeOps(); }
        return;
      }
      if (createRevFloor != null && Number.isSafeInteger(data.rev) && data.rev >= createRevFloor){
        createRevFloor = null;
      }
      noteDoing("render");
      try {
        if (data.ops){
          const reconcileTrace = tracePhone("begin", "phase", { action: "state", part: "reconcile" });
          reconcileOps(data.ops, asked);
          endPhoneTrace(reconcileTrace, { action: "state", part: "reconcile" });
        }
        // a reading answered is the end of the kept cards' turn: they were named to this one, or not
        if (keptNow) heldCopy = null;
        const base = keptNow && data.delta != null ? copyCards(keptNow) : servedCards;
        const served = data.changed ? mergeReading(base, data) : null;
        // a whole answer to the kept cards (the board started again, or does not know them) leaves them useless
        if (keptNow && data.delta == null) void copyDrop();
        if (data.changed && !served){
          if (keptNow) void copyDrop();
          // a lean reading that does not fit the cards held, which the board's
          // own check should make impossible: none of it is drawn, it is written
          // down, and the whole board is asked for at once
          servedCards = null;
          lastRev = null;
          pollAgain = true;
          throw new Error("a reading of the changed cards did not fit the cards held");
        }
        if (data.changed){
          const state: PhoneBoardRaw = { ...data, ...(data.live || {}), boxes: served!.boxes, fetchedAt: asked };
          // a sound a card asked for when its work is done, on its own try (alertWatch)
          try { alertWatch(state); } catch (e) {
            if (typeof reportProblem === "function") reportProblem("error", e);
          }
          delete state.live; delete state.ops;
          // and the reading's own bookkeeping, which is no part of the board
          delete state.epoch; delete state.delta; delete state.gone; delete state.after; delete state.ids; delete state.count;
          delete state.orderMark;
          validateProjects(state);
          // A REVISION IS ONLY HELD ONCE IT HAS BEEN DRAWN.
          //
          // The reading is put in place before the pass over the cards, because
          // that pass reads it back through lastState. But a pass that throws has
          // drawn a part of a board and left the rest, and holding its revision
          // afterwards is the page telling the server it has that reading: the
          // next reading answers "nothing new", the pass is never tried again,
          // and a card that would not draw stays not drawn for as long as the
          // board sits still. So a throw puts the held reading back to the last
          // one that did draw and drops the revision, which is this file's own
          // way of saying take the whole board again (the else below writes the
          // same thing for the same reason). The next ordinary poll then asks for
          // everything and draws it, with nothing to reset by hand.
          // a card this page is holding a tap for is shown the way it was left,
          // and this reading's own word for it is kept aside to go back to
          holdFlags(state);
          state.boxes = withStands(state.boxes);   // the cards the board is still making stay on screen
          const heldState = lastState;
          lastState = state;
          lastRev = data.rev;
          if (wantBox){
            const want = wantBox;
            const b = state.boxes.find(x => x.id === want);
            if (b && validProjects.has(b.project)){ wantBox = null; activeProject = b.project; localStorage.setItem("activeproj", b.project); selectedId = want; }
          }
          try {
            const applyTrace = tracePhone("begin", "phase", { action: "state", part: "apply" });
            apply(state);
            endPhoneTrace(applyTrace, { action: "state", part: "apply", changed: true });
            servedCards = served;
            drewBoard = true;   // a whole reading reached the screen
            pageMended();       // and a page held on its white screen by an earlier error is whole
          } catch (e) {
            lastState = heldState;
            lastRev = null;
            servedCards = null;
            throw e;            // reported by the one handler below, as before
          }
        } else if (lastState){
          const rendering = tracePhone("begin", "render", { rev: lastRev });
          const agentsWere = JSON.stringify(lastState.agents || null);
          const typingWas = JSON.stringify(lastState.agentTyping || null);
          Object.assign(lastState, data.live || {});
          lastState.fetchedAt = asked;
          sentCatchUp(asked);
          // the board's own clock comes on every answer, changed or not, and a tap
          // names the moment it happened by it
          if (typeof data.now === "number") lastState.now = data.now;
          // the list is drawn from the cards, which only a new revision moves,
          // and from each lane's agent (its name, or offline), which moves
          // without one: with the same cards it is drawn again only when an
          // agent moved. its ages move with the clock alone (LIST_TICK_MS)
          if (JSON.stringify(lastState.agents || null) !== agentsWere) renderTickets(lastState);
          // and which card each lane's agent is writing on moves without one too:
          // the sign on the cards that are built is drawn again when it moved
          if (JSON.stringify(lastState.agentTyping || null) !== typingWas)
            for (const b of lastState.boxes) if (els[b.id]) sentTyping(els[b.id], agentTypingOn(lastState, b), b);
          // a server's link moves without the revision too, and fades its projects
          showRemoteFade(remoteFaded(lastState, activeProject));
          syncSelectedHistory();
          endPhoneTrace(rendering, { rev: lastRev }, null, true);
        } else {
          lastRev = null;   // nothing held to be unchanged from: the next reading takes the whole board
        }
      } catch (e) {
        if (typeof reportProblem === "function") reportProblem("render", e);
      }
      // a live board is on the page: the curtain waits for it to stop moving and
      // then goes. holding a reading is not the same as having drawn one, so this
      // asks the flag the pass itself sets rather than asking whether a reading
      // exists. a pass that threw leaves it false and the curtain stays, with the
      // globe still turning and still black: the board answered, so this is not a
      // connection to report, it is a page that has not finished
      readingAt = performance.now();
      if (drewBoard) void startupRendered();
    } finally { if (timing) tracePhone("jobEnd", timing); }
  }
  if (!opsStarted){ opsStarted = true; wakeOps(); }
}
// THE DOWNLOADS THE AGENTS WAIT ON. While the Mac's operator downloads a copy of
// an agent that no agent of its kind can start without (server.py, the downloads
// the agents wait on), every reading's live section names it (setup), changed or
// not, and the page is covered until the copies are there (setupView in
// card-logic.js). In the Mac's phone view this page puts it up in the Mac's
// window, and the Mac page's own keeps away
const setupCover = setupView(document.body, {
  again: () => fetch("/setup/again", { method: "POST" }).then(r => r.status).catch(() => 0),
  refresh: () => poll(),
});
// waking up: the phone was locked, the app was put away, the page was shown
// again, the network came back. one reading at once, which reconciles every
// pending operation, and every sleeping retry is woken. with the white screen
// up, that reading is the count's own try, made now
function resume(){
  pollGap = POLL_MS;
  if (document.body.classList.contains("down")) downCount.now();
  else poll();
  wakeOps();
}
loadOps();
// the sends that were waiting on their files when the page last went are read back with their
// files, and go on where they were; one whose operation is kept but whose files are not is
// marked not sent, with the cross to take its words back
Object.assign(outboxPage, {
  layout: "phone",
  redraw: (rec: OutboxSend) => { const own = els[rec.box]; if (own) drawSent(own, rec.box); },
  ready: letFilesGo,
  restored: (rec: OutboxSend): "yes" | "drop" => ops.some(o => o.id === rec.op && o.kind === "send" && o.waitFiles) ? "yes" : "drop",
});
outboxLoad().then(() => {
  for (const op of ops)
    if (op.kind === "send" && op.waitFiles && !outboxOf(op.id)) outboxLost(op.id, op.box, op.text);
});
standHooks.drop = dropCreate;   // a card left empty before the board made it is dropped here
standHooks.named = standNamed;   // and the name typed in one is on its ticket
standHooks.busy = real => ops.some(o => o.kind === "send" && o.box === real && o.state === "pending");   // messages typed to it are still going up
drawCreatePending();
poll();
// the board is asked for first; the phone's launch image is painted for the NEXT
// open and has nothing to do with this one. the painter is its own file, so a
// copy of it that did not arrive costs the picture and never the boot
if (typeof installStartupImage === "function") installStartupImage(SPLASH_LOGO);
document.addEventListener("visibilitychange", () => {
  if (document.hidden){ clearTimeout(pollTimer); pollTimer = null; keepCopy(); }
  else { linkOpened(); resume(); }
});
// the page unloading is the other time the cards held are kept (keepCopy)
window.addEventListener("pagehide", () => keepCopy());
// the first pageshow is the load, which opened the app already; one that
// brings a page back from the browser's back-forward cache is an opening of its own
window.addEventListener("pageshow", e => { if (e.persisted) linkOpened(); resume(); });
window.addEventListener("online", resume);
for (const type of ["pointerdown", "touchstart", "keydown", "input"]){
  document.addEventListener(type, linkTouched, { capture: true, passive: true });
}

// ---- the last breath ----------------------------------------------------------
// developer mode only. while the page is on screen, one small record in
// localStorage is written over every three seconds: when, the card open, the
// doing word, whether a bubble merge is running, this load's window id, how late
// the page's own timer was running (the freeze watchdog's latest and its largest
// in the last minute), the kind and time of the last tap or key the page
// handled, and the page's last error (message, file, line). hiding or closing the
// page marks it closed. a page that starts and finds another window's record
// never marked closed was stopped while on screen, and says so at once, through
// the reporter's immediate path rather than at the next hide. a late timer in the
// last note means something was blocking the page, and since when; a free timer
// and then silence means the page stopped between two notes. nothing runs per
// frame: one timer and one write. a tap or key costs a time and a kind in memory;
// what was typed is never read
const BREATH_KEY = "phoneLastBreath", BREATH_EVERY = 3000;
let breathTimer = 0, breathLive = false, breathInput = "", breathInputAt = 0;
for (const [type, kind] of [["pointerdown", "tap"], ["keydown", "key"]]){
  document.addEventListener(type, () => { breathInput = kind; breathInputAt = Date.now(); },
    { capture: true, passive: true });
}
function breathWrite(closed: boolean){
  if (!phoneDeveloperMode){
    // switched off: take our record away and write nothing more
    if (breathLive){ breathLive = false; try { localStorage.removeItem(BREATH_KEY); } catch (_) {} }
    return;
  }
  try {
    const who = typeof reportWho === "function" ? reportWho() : { window: "", doing: "" };
    const pulse = typeof reportPulse === "function" ? reportPulse() : { late: 0, lateMax: 0, error: null };
    let merging = false;
    for (const id in els) if (els[id] && els[id].sentMerge){ merging = true; break; }
    const note: BreathNote = { at: Date.now(), box: selectedId || "", doing: who.doing, merging,
      win: who.window, closed: !!closed, late: pulse.late, lateMax: pulse.lateMax };
    if (breathInput) note.input = { kind: breathInput, at: breathInputAt };
    if (pulse.error) note.err = pulse.error;
    localStorage.setItem(BREATH_KEY, JSON.stringify(note));
    breathLive = true;
  } catch (_) {}
}
function breathStart(){
  if (breathTimer || document.hidden) return;
  breathWrite(false);
  breathTimer = setInterval(() => breathWrite(false), BREATH_EVERY);
}
function breathStop(){
  clearInterval(breathTimer);
  breathTimer = 0;
  breathWrite(true);
}
// how long before the last note a thing happened, in words; empty if it never did
function breathSince(at: unknown, note: number){
  return typeof at === "number" && at > 0 ? Math.max(0, Math.round((note - at) / 1000)) + " s before the last note" : "";
}
function breathFind(){
  if (!phoneDeveloperMode) return;
  try {
    const found = JSON.parse(localStorage.getItem(BREATH_KEY) || "null");
    if (!found || found.closed || typeof found.win !== "string" || typeof found.at !== "number") return;
    const who = typeof reportWho === "function" ? reportWho() : { window: "" };
    if (found.win === who.window) return;
    localStorage.removeItem(BREATH_KEY);
    const ago = Math.max(0, Date.now() - found.at);
    const ms: (n: unknown) => string = n => typeof n === "number" && isFinite(n) ? Math.round(n) + " ms" : "unknown";
    const input = found.input && typeof found.input === "object" ? found.input : null;
    const err = found.err && typeof found.err === "object" ? found.err : null;
    const inputWords = input && breathSince(input.at, found.at)
      ? "last " + (input.kind === "key" ? "key" : "tap") + " handled " + breathSince(input.at, found.at)
      : "no tap or key handled yet";
    const errWords = err && err.msg
      ? "last error " + JSON.stringify(String(err.msg).slice(0, 100)) + " at " + String(err.file || "?").slice(0, 60)
        + ":" + (Number(err.line) || 0) + (breathSince(err.at, found.at) ? ", " + breathSince(err.at, found.at) : "")
      : "no error yet";
    const message = ("the page stopped while on screen: window " + found.win
      + (found.box ? ", card " + found.box : "") + ", last note written " + Math.round(ago / 1000)
      + " s before this page started; its timer was " + ms(found.late) + " late at that note and "
      + ms(found.lateMax) + " late at worst in the minute before; " + inputWords + "; " + errWords).slice(0, 500);
    const report = { kind: "slow", message, file: "", line: 0, box: String(found.box || "").slice(0, 64),
      late: ago, doing: String(found.doing || "idle") + (found.merging ? ", merge running" : ""), count: 1 };
    // at once, not at the next hide: a page this stuck may never be hidden
    if (typeof reportNotice === "function") reportNotice(report);
    else if (typeof reportProblem === "function") reportProblem("slow", new Error(message), report);
  } catch (_) {}
}
breathFind();
breathStart();
document.addEventListener("visibilitychange", () => { if (document.hidden) breathStop(); else breathStart(); });
window.addEventListener("pagehide", breathStop);
window.addEventListener("pageshow", breathStart);

// ---- the typing row -----------------------------------------------------------
// the row is measured on its twin, never by collapsing the row itself: a row
// collapsed to be measured hands its scroll to the engine's clamp for the length
// of one layout, and the engine's own reveal of the caret, made at the
// keystroke, is thrown away with it. the height written is a whole count of
// lines rounded up to a whole pixel, since a line is 25.5px tall and a scroll
// height the engine rounds down leaves half a pixel to scroll. the css caps
// it: the desktop's share of the height with the keyboard down, five lines
// while it is up.
function rowMetrics(ta: HTMLTextAreaElement){
  const cs = getComputedStyle(ta);
  return { lh: parseFloat(cs.lineHeight) || 0, pt: parseFloat(cs.paddingTop) || 0, pb: parseFloat(cs.paddingBottom) || 0 };
}
// how many lines the twin lays its text on, snapped to a whole line so the
// engine's rounding of the scroll height cannot leave a fraction of one
function twinLines(twin: HTMLTextAreaElement, m: ReturnType<typeof rowMetrics>){
  return Math.max(1, Math.round((twin.scrollHeight - m.pt - m.pb) / m.lh));
}
// the width the twin wraps at: the row's own, to the fraction of a pixel it is
// laid out at, less the room a scrollbar takes from its words. clientWidth is
// a whole pixel, and a twin up to half a pixel wider than the row keeps on its
// line a word the row has already carried to the next, so it counts a line
// fewer and the row grows a letter or a word late; one narrower counts a line
// early
function twinWidth(ta: HTMLTextAreaElement){
  const cs = getComputedStyle(ta);
  const gutter = Math.max(0, ta.offsetWidth - ta.clientWidth -
    (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0));
  return Math.max(0, (parseFloat(cs.width) || 0) - gutter);
}
// the row's height from its text; whether it grew, for the blink. a row not on
// screen has no width to wrap at and keeps the height it had, and is fitted on
// the frame its card is shown (watchShown)
function fitRow(ta: HTMLTextAreaElement, twin: HTMLTextAreaElement){
  const m = rowMetrics(ta);
  if (!m.lh || !ta.clientWidth) return false;
  // the twin lays plain characters out, and a row wearing its typed formatting
  // draws some of them in another weight or another face, so the row it would
  // measure is not the row on screen. the editor is asked for its own height
  const field = ComposeFormat.fieldOf(ta);
  let want;
  if (field && field.formatted()){
    want = field.contentHeight();
  } else {
    twin.style.width = twinWidth(ta) + "px";
    // the words as the row draws them: while it listens, with the words heard
    // so far at the caret, so the row grows the moment they need a new line
    // and not only once the phrase lands
    twin.value = ComposeFormat.shownText(ta);
    want = Math.ceil(twinLines(twin, m) * m.lh + m.pt + m.pb);
  }
  const was = parseFloat(ta.style.height) || 0;
  ta.style.height = want + "px";
  return want > was;
}
// the caret's line, counted on the twin from the text up to the end of the word
// the caret is in: a word the wrap carries whole to the next line is then
// counted on the line it stands on, which the text cut at the caret would miss
function caretLine(ta: HTMLTextAreaElement, twin: HTMLTextAreaElement, m: ReturnType<typeof rowMetrics>){
  const v = ta.value;
  let end = ta.selectionEnd;
  while (end < v.length && !/\s/.test(v[end])) end++;
  twin.value = v.slice(0, end);
  return { line: twinLines(twin, m), last: end === v.length };
}
// once the row holds more than its cap it scrolls inside, and the caret's line
// is brought inside the box: the last line brings the row's foot with it, so
// nothing is left below to scroll, and the first brings the row's head. after
// every keystroke, since a height write throws the engine's own reveal off, on
// focus, so the tapped line is the line in view once the keyboard is up,
// at the keyboard's edge, where the cap shrinks the box, and when it lands.
// the box is read as a rectangle rather than as clientHeight, which the engine
// rounds while the cap is a fraction, and the end of the text is asked for as
// the whole scroll height, which the engine clamps to the true last position
function revealCaret(ta: HTMLTextAreaElement, twin: HTMLTextAreaElement){
  if (ta.scrollHeight <= ta.clientHeight) return;
  const m = rowMetrics(ta);
  if (!m.lh) return;
  // the caret's line is counted on the twin, which lays the words out plainly.
  // a row wearing its typed formatting draws some of them in another weight, so
  // that count is not the row on screen and the editor is asked where its own
  // caret stands instead. the rule the numbers feed is the same one either way
  const field = ComposeFormat.fieldOf(ta);
  const band = field && field.caretBand();
  const at: CaretAt = band || caretLine(ta, twin, m);
  const box = ta.getBoundingClientRect().height;
  if (at.last){
    if (ta.scrollTop + box < ta.scrollHeight - 0.5) ta.scrollTop = ta.scrollHeight;
    return;
  }
  const top = band ? band.top : (at.line === 1 ? 0 : m.pt + (at.line! - 1) * m.lh);
  const bottom = band ? band.bottom : m.pt + at.line! * m.lh;
  let st = ta.scrollTop;
  if (bottom > st + box) st = bottom - box;
  if (top < st) st = top;
  if (Math.abs(st - ta.scrollTop) > 0.5) ta.scrollTop = st;
}
// the one frame blink that keeps the phone from scrolling the page to reveal
// the caret (the css does the same on focus): the previous blink is cancelled
// first, so fast typing stacks nothing
let rowBlink: Animation | null = null;
// the element the blink runs on: the editor content when the row wears the
// editor, the plain field otherwise, so the re-arm covers the same box the
// declarative :focus blink does and the reveal has nothing to centre on
function ownedFocusEl(ta: HTMLTextAreaElement){
  const field = ComposeFormat.fieldOf(ta);
  return field && typeof field.focusEl === "function" ? field.focusEl() : ta;
}
function blinkRow(ta: HTMLTextAreaElement){
  const el = ownedFocusEl(ta);
  if (!el || !el.animate) return;
  if (rowBlink) rowBlink.cancel();
  rowBlink = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 20 });
}
// the focusing tap on an empty row. the phone's own focus from a tap runs its
// caret reveal, which scrolls the whole page under the rising keyboard, and the
// one refusal it honours is preventScroll on a focus call, which a tap can never
// carry. so the tap into an empty row is refused and the focus made here inside
// the same gesture; an empty row has one caret position, so the hand made focus
// lands the caret where the tap would have. a row holding text is left to the
// engine: a refused tap places no caret, and the caret would land wherever a
// scripted focus leaves it rather than under the finger
function takeFocusTap(e: MouseEvent, ta: HTMLTextAreaElement){
  if (e.button !== 0 || ComposeFormat.focused(ta) || ta.value.length) return;
  e.preventDefault();
  ta.focus({ preventScroll: true });
}
// Tab out of the title is a focus the phone makes itself, with no tap to refuse (see
// above), so its own caret reveal runs. made here with preventScroll, as the hotkeys
// make theirs, it carries the one refusal the phone honours; the title's blur still
// keeps the name. the caret goes to the end of the words, as it does after a step.
// shift Tab out of the title lets go of the focus instead, and the card's keys have the card
document.addEventListener("keydown", e => {
  if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const el = selectedId && els[selectedId];
  if (!el || e.target !== el.titleEl || !el.titleEl.isContentEditable) return;
  e.preventDefault();
  if (e.shiftKey) cardStop(el);
  else focusBoxAtEnd(el);
}, true);

// ---- the keyboard ----------------------------------------------------------------------
// The page cannot read which keyboard surface is present. It learns the full
// visual-viewport height while nothing is being edited, then treats the actual
// height lost while an editor is focused as the bottom obstruction. That makes
// a small accessory strip and a full soft keyboard use their measured sizes.
// A one-pixel tolerance removes viewport rounding noise. Page zoom also makes
// the visual viewport smaller or larger, but changes its scale, so it is not
// classified as an obstruction or allowed to teach the clear-height baseline.
// The older 100px line selects the full soft-keyboard composer cap, Enter
// behavior, and app margin; the measured loss still supplies the inset. The body
// keeps its full-screen height and follows the visual viewport's top, which cancels a
// focus pan and anchors the card header and the row of buttons. The box is held through the
// close's settle window until the viewport is whole.
const VIEWPORT_EPSILON_PX = 1;
const PAGE_SCALE_EPSILON = .01;
const MIN_SOFT_KEYBOARD_PX = 100;
const KB_ANIM_MS = 220;                    // the css --kb-anim: the keyboard's own duration
const LIFT_SETTLE_MS = KB_ANIM_MS + 200;   // the settle window, which a landing closes early
const CLOSE_RETRY_MS = 350;                // the viewport reports late after a close
const BAR_GONE_MS = KB_ANIM_MS;            // a paired keyboard's bar has left by then; it lifts nothing, so no landing ends the row's hold early
const MAX_SHOVE_CLEARS = 3;                // per keystroke; a phone that keeps re-shoving is yielded to
const HEAL_THRESHOLD_PX = 4;               // a window left this much short of the baseline is stuck
let baseline = 0, baselineWidth = 0;
let obstructionUp: boolean | undefined = false, appliedObstruction: boolean | undefined = false, appliedSoftKeyboard: boolean | undefined = false, appliedInset = 0;
let appliedTop: number | null = null, appliedHeight: number | null = null, appliedVvHeight: number | null = null;
let liftUntil = 0, liftTimer: number | null = null, closeRetry: number | null = null, shoveClears = 0;
let dockBackAt = Infinity, dockBackTimer: number | null = null, keyboardSeen = false;
// in developer mode the phone also keeps its input trail (card-report.js
// inputTrail): where each key went, focus, the keyboard's height after a close
// and the bottom row, sent to the board's client log by itself. Only the phone
// app's own page keeps one; the Mac's phone view lets its go here, so nothing
// later turns it on. What it needs from here: the reply box is a card's typing
// field, and the keyboard's height is how far the viewport stands short of the
// full screen the readings have learned
if (macHost) window.inputTrail = null;
trailPhone("setEnabled", phoneDeveloperMode);
// the card a reply box belongs to, in the trail's words: the card on screen and chosen
// (shown), on screen and only browsed to (browsed), another card (off), or a box no built
// card holds any more (gone)
function trailCard(el: Element){
  const id = Object.keys(els).find(k => els[k].box.contains(el));
  return !id ? "gone" : id !== shownId ? "off" : browsing ? "browsed" : "shown";
}
trailPhone("configure", {
  reply: el => !!el.closest?.(".compose") && (el.matches("textarea") || el.isContentEditable),
  keyboard: () => {
    const vv = window.visualViewport;
    return Math.max(0, (baseline || window.innerHeight) - (vv ? vv.height : window.innerHeight));
  },
  // the card's foot around the box: its arrow, and the rest of it (the row, the sent panel)
  part: el => !el.closest?.(".pendwrap") ? "" : el.matches(".sendbtn") ? "send" : "row",
  since: () => {
    const now = performance.now();
    return { send: sendAt === null ? null : now - sendAt, reading: readingAt === null ? null : now - readingAt };
  },
  card: trailCard,
  why: letGoCaller,
});

// Enter evidence stays in the existing private incident recorder. This reads
// the classifier's remembered baseline without teaching it a new one. Roles,
// dimensions, and event values are bounded there; no draft characters leave.
function phoneEnterRole(node: EventTarget | null, el: CardParts | null | undefined){
  if (node === el?.ta) return "textarea";
  if (el?.field?.view?.dom.contains(node as Node)) return "editor";
  return "other";
}
function notePhoneEnter(step: string, event: EnterEvent, branch: string, ta: HTMLTextAreaElement, minted?: boolean, draftAtKey?: boolean){
  try {
    const el = selectedId && els[selectedId];
    if (!el || el.ta !== ta) return;
    const vv = window.visualViewport;
    const quarter: (value: number) => number = value => Number.isFinite(value) ? Math.round(value / 4) * 4 : 0;
    const key = event.key === "Enter" ? "Enter" : event.key === "Unidentified" ? "Unidentified" : event.key == null ? undefined : "Other";
    const code = event.code === "Enter" || event.code === "NumpadEnter" ? event.code
      : event.code === "Unidentified" ? "Unidentified" : event.code == null ? undefined : "Other";
    tracePhone("note", "enter", { step, branch, base: quarter(baseline), inner: quarter(window.innerHeight),
      vh: quarter(vv?.height ?? window.innerHeight), vt: quarter(vv?.offsetTop ?? 0),
      scale: Number.isFinite(vv?.scale) ? Math.round(vv!.scale * 100) : 100,
      kb: document.body.classList.contains("kb"), target: phoneEnterRole(event.target, el),
      focus: phoneEnterRole(document.activeElement, el),
      draft: draftAtKey === undefined ? !!ta.value.trim() : draftAtKey,
      ...(key ? { key } : {}), ...(code ? { code } : {}),
      ...(Number.isInteger(event.keyCode) ? { keyCode: event.keyCode } : {}),
      ...(typeof event.shiftKey === "boolean" ? { shift: event.shiftKey } : {}),
      ...(typeof event.repeat === "boolean" ? { repeat: event.repeat } : {}),
      ...(typeof event.isComposing === "boolean" ? { composing: event.isComposing } : {}),
      prevented: !!event.defaultPrevented,
      ...(minted === undefined ? {} : { minted }),
      ...(event.inputType === "insertLineBreak" || event.inputType === "insertParagraph"
        ? { inputType: event.inputType } : {}) });
  } catch (_) {} // a diagnostic getter must never change an Enter decision
}
function notePhoneEnterInput(step: string, event: Targeted<InputEvent, MaybeElement>){
  if (event.inputType !== "insertLineBreak" && event.inputType !== "insertParagraph") return;
  const el = selectedId && els[selectedId];
  if (!el) return;
  const inComposer = el.ta.closest(".compose")?.contains(event.target) ||
    el.field?.view?.dom.contains(event.target);
  if (inComposer) notePhoneEnter(step, event, step === "input" ? "line-applied" : "line-intent", el.ta);
}
document.addEventListener<"keydown", Targeted<KeyboardEvent, MaybeElement>>("keydown", event => {
  if (event.key !== "Enter" && event.code !== "Enter" && event.code !== "NumpadEnter" &&
      event.keyCode !== 13) return;
  const el = selectedId && els[selectedId];
  if (!el) return;
  const inComposer = el.ta.closest(".compose")?.contains(event.target) ||
    el.field?.view?.dom.contains(event.target);
  if (!inComposer && !ComposeFormat.focused(el.ta)) return;
  notePhoneEnter("capture", event, "seen", el.ta);
}, true);
document.addEventListener<"beforeinput", Targeted<InputEvent, MaybeElement>>("beforeinput", event => notePhoneEnterInput("beforeinput", event), true);
document.addEventListener<"input", Targeted<InputEvent, MaybeElement>>("input", event => notePhoneEnterInput("input", event), true);

// A key press in a card's name, timed step by step in the phone's history (card-report.js,
// phoneHistory.key), so a stall there shows which step was slow. The name is the card's
// title while it is being renamed, or titleCatch while the keys still go to the field that
// holds the keyboard up before the card exists. Nothing is read from the key but its kind
function noteNameKey(step: string, event: Targeted<Event, MaybeElement>){
  if (!phoneDeveloperMode) return;
  const early = event.target === titleCatch;
  const el = selectedId && els[selectedId];
  if (!early && !(el && event.target === el.titleEl && el.titleEl.isContentEditable)) return;
  tracePhone("key", step, event instanceof KeyboardEvent ? event : undefined, early ? "" : selectedId!);
}
document.addEventListener<"keydown", Targeted<KeyboardEvent, MaybeElement>>("keydown", event => noteNameKey("down", event), true);
document.addEventListener<"beforeinput", Targeted<InputEvent, MaybeElement>>("beforeinput", event => noteNameKey("edit", event), true);
document.addEventListener<"input", Targeted<InputEvent, MaybeElement>>("input", event => noteNameKey("input", event), true);

function editing(){
  const a = document.activeElement as PageElement | null;
  return !!a && a !== document.body && (a.matches("textarea, input:not([type=file])") || a.isContentEditable);
}
function readWorld(){
  const vv = window.visualViewport;
  const vvHeight = vv ? vv.height : window.innerHeight;
  const vvScale = vv && Number.isFinite(vv.scale) ? vv.scale : 1;
  const pageAtRestScale = Math.abs(vvScale - 1) <= PAGE_SCALE_EPSILON;
  if (window.innerWidth !== baselineWidth){ baselineWidth = window.innerWidth; baseline = 0; }   // a rotation: relearn
  const focused = editing();
  // only a keyboard-free frame teaches the baseline, and only upward: a
  // shrunken viewport and a zoomed viewport must not become the full screen
  if (!focused) baseline = Math.max(baseline, window.innerHeight, pageAtRestScale ? vvHeight : 0);
  if (!baseline) baseline = Math.max(window.innerHeight, pageAtRestScale ? vvHeight : 0);
  return { focused, baseline, vvHeight, vvTop: vv ? vv.offsetTop : 0, pageAtRestScale };
}
function viewportObstruction(base: number, vvHeight: number){
  const d = base - vvHeight;
  return d > VIEWPORT_EPSILON_PX ? d : 0;
}
function reconcile(){
  const w = readWorld();
  const obstructed = w.focused && w.pageAtRestScale && viewportObstruction(w.baseline, w.vvHeight) > 0;
  const wasUp = obstructionUp;
  obstructionUp = obstructed;
  let top = w.vvTop, height = w.vvHeight;
  const x = Math.round(window.scrollX), y = Math.round(window.scrollY);
  const heightChanged = appliedVvHeight === null || Math.round(height) !== appliedVvHeight;
  if (wasUp && obstructed && !heightChanged && (x !== 0 || y !== 0)){
    // a shove: the keyboard steady, the viewport moved by a scroll of the
    // window to reveal the caret. cleared on its own frame, and the box is
    // handed the numbers it already has, so it writes nothing
    if (shoveClears < MAX_SHOVE_CLEARS){
      shoveClears++;
      window.scrollTo(0, 0);
      top = appliedTop!; height = appliedVvHeight!;
    }
  } else if (obstructed && (!wasUp || heightChanged) && y !== 0){
    // an open, or a new height under a keyboard already up, on a scrolled
    // window: the height is the real change, the top describes a scroll about
    // to be taken back, so it stands where it is
    top = appliedTop === null ? 0 : appliedTop;
  }
  applyShell(obstructed, top, height, w.baseline);
  tracePhone("note", "viewport", { kb: appliedSoftKeyboard, lifting: performance.now() < liftUntil,
    vh: Math.round(w.vvHeight / 4) * 4, vt: Math.round(w.vvTop / 4) * 4 });
  if (wasUp && !obstructed) keyboardClosed();
}
// the one writer: the two classes, the inset, the box
function applyShell(obstructed: boolean | undefined, top: number, height: number, base: number){
  const body = document.body;
  const inset = obstructed ? viewportObstruction(base, height) : 0;
  const softKeyboard = obstructed && inset >= MIN_SOFT_KEYBOARD_PX;
  const edge = obstructed !== appliedObstruction;
  const softEdge = softKeyboard !== appliedSoftKeyboard;
  if (edge && obstructed) keyboardSeen = false;
  if (softKeyboard) keyboardSeen = true;
  if (edge){
    appliedObstruction = obstructed; armLift();
    // the row's own hold: the keyboard's close ends it at the landing, a bar's
    // close, which has none, on its own shorter clock
    const bar = !obstructed && !keyboardSeen;
    dockBackAt = bar ? performance.now() + BAR_GONE_MS : Infinity;
    clearTimeout(dockBackTimer);
    dockBackTimer = bar ? setTimeout(() => syncDock(appliedObstruction, dockHeld(), appliedInset), BAR_GONE_MS + 2) : null;
  }
  appliedSoftKeyboard = softKeyboard;
  const lifting = performance.now() < liftUntil;
  body.classList.toggle("obstructed", obstructed);
  body.classList.toggle("kb", softKeyboard);
  body.classList.toggle("lifting", lifting);
  // each value is written on the element that reads it, and the list's rows are inside neither: written
  // on the page or the root, every keyboard edge restyled the whole list (m.html, at the lift's rule).
  // the inset is the card pane's; the visual viewport's height is each typing row's cap and the
  // search panel's room
  if (inset !== appliedInset){ appliedInset = inset; document.getElementById("pane")!.style.setProperty("--kb-inset", inset + "px"); }
  const vvh = height + "px";
  if (vvh !== vvhNow){
    vvhNow = vvh;
    for (const id of Object.keys(els)) els[id].bottombar.style.setProperty("--vvh", vvh);
    document.getElementById("searchpanel")!.style.setProperty("--vvh", vvh);
  }
  if (obstructed || lifting){
    const t = Math.round(top), hgt = Math.round(base);
    if (t !== appliedTop || hgt !== appliedHeight){
      appliedTop = t; appliedHeight = hgt;
      body.style.setProperty("--shell-top", t + "px");
      body.style.setProperty("--shell-h", hgt + "px");
    }
    appliedVvHeight = Math.round(height);
  } else if (appliedTop !== null){
    appliedTop = appliedHeight = appliedVvHeight = null;
    body.style.removeProperty("--shell-top");
    body.style.removeProperty("--shell-h");
  }
  // the row's cap changes with the keyboard (the css): the caret's line is
  // brought back inside the box on the same frame the box changes
  if (edge || softEdge){
    const el = selectedId && els[selectedId];
    if (el && ComposeFormat.focused(el.ta)) revealCaret(el.ta, el.twin);
  }
  syncDock(obstructed, dockHeld(), inset);
  syncTyping(obstructed);
}
// a keyboard edge opens the settle window; the foot's own transitionend closes
// it early and exactly, this clock closes one that never fires it
function armLift(){
  liftUntil = performance.now() + LIFT_SETTLE_MS;
  if (liftTimer) clearTimeout(liftTimer);
  liftTimer = setTimeout(() => { liftTimer = null; liftLanded(true); }, LIFT_SETTLE_MS + 20);
}
// the lift has landed. the window closes here for an open, and for a close
// whose viewport already reads whole; a close the phone has not finished
// reporting keeps the clock, so the box's top stands until the layout viewport
// is slid back. an open landed brings the caret's line into view; a close landed
// puts the scrollers in bounds
function liftLanded(byClock: boolean){
  const w = readWorld();
  const whole = viewportObstruction(w.baseline, w.vvHeight) === 0 && w.vvTop <= 1;
  if (byClock || appliedObstruction || whole) liftUntil = 0;
  reconcile();
  typingLanded();
  const el = selectedId && els[selectedId];
  if (!el) return;
  if (appliedObstruction){
    if (ComposeFormat.focused(el.ta)) revealCaret(el.ta, el.twin);
  } else {
    snapBack(el);
  }
}
// the lift is the room the card pane keeps under its own bottom edge; that
// margin's own transitionend is the exact landing, and the settle clock above
// closes one that never fires it
document.getElementById("pane")!.addEventListener<"transitionend", Targeted<TransitionEvent, MaybeElement>>("transitionend", e => {
  if (e.target.id === "pane" && e.propertyName === "margin-bottom") liftLanded(false);
});
// the phone can hand a scroller its pre-close offset a frame after its own
// close motion, past the end of the range the taller box leaves, and paint a
// white band there until the next scroll
function snapBack(el: CardParts){
  for (const node of [el.replyview, el.ta]){
    const max = Math.max(0, node.scrollHeight - node.clientHeight);
    if (node.scrollTop > max) node.scrollTop = max;
  }
}
// the close's corrections: a window still scrolled or a viewport still slid
// once the keyboard is gone is displacement, and goes; on the retry, by when
// the dismissal's motion is over, a window still short of the baseline is
// stuck and one display-none reflow heals it, with the scrollers' places put
// back around it
function correctionPass(retry: boolean){
  const x = Math.round(window.scrollX), y = Math.round(window.scrollY);
  const top = Math.round(window.visualViewport ? window.visualViewport.offsetTop : 0);
  if (x !== 0 || y !== 0 || top > 1) window.scrollTo(0, 0);
  if (!retry) return;
  if (baseline - window.innerHeight > HEAL_THRESHOLD_PX){
    const scrolled: [Element, number][] = [...document.querySelectorAll("*")].filter(n => n.scrollTop > 0).map(n => [n, n.scrollTop]);
    document.body.style.display = "none";
    void document.body.offsetHeight;
    document.body.style.display = "";
    for (const [n, st] of scrolled) n.scrollTop = st;
  }
  const el = selectedId && els[selectedId];
  if (el) snapBack(el);
}
function keyboardClosed(){
  trailPhone("closed");
  backLost();   // a keyboard that went down soon after the box took the caret back
  if (closeRetry) clearTimeout(closeRetry);
  shoveClears = 0;
  settingsPutBack();
  correctionPass(false);
  closeRetry = setTimeout(() => {
    closeRetry = null;
    if (!obstructionUp) correctionPass(true);
  }, CLOSE_RETRY_MS);
}
// ---- the settings' fields, above the keyboard -----------------------------------------
// The settings drawer stands over the whole layout viewport and the keyboard covers its foot, so a
// field at the end of a section (Auto-handoff, with the number pad) was typed in behind the keyboard:
// the phone's own pan to the field is the focus pan the shove above takes back, and the drawer's
// scroller had no room to bring the field up. While the viewport is obstructed and a typing field in
// the drawer is focused, the scroller gets as much room under its last row as it lacks to bring that
// row above the keyboard and its toolbar (--set-room, drawn as the end of .sp-panes in the sheet), and
// is scrolled until the field stands clear above both. The visual viewport's foot is where the
// numbers say the keyboard begins, and the toolbar's band is the one the row of buttons already
// measures (dockBand). Every text field in the drawer, the number, the speech key, the feedback box
// and any a sign-in row opens, goes through the same two listeners. When the keyboard goes the
// scroller is put back where it stood, unless a finger has moved it since
const SETTINGS_FIELD_GAP_PX = 8;   // between the field and the edge it is held clear of
let settingsLift: { pane: HTMLElement; from: number; to: number } | null = null;
let settingsRoom = 0, settingsRevealTimer: number | null = null;
function settingsField(): HTMLElement | null {
  const a = document.activeElement as PageElement | null;
  if (!a || !settings.contains(a)) return null;
  const typed = a.isContentEditable || a.matches("textarea") ||
    (a.matches("input") && !/^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/i.test((a as HTMLInputElement).type));
  return typed ? a as HTMLElement : null;
}
function settingsRoomSet(px: number){
  if (px === settingsRoom) return;
  settingsRoom = px;
  settings.style.setProperty("--set-room", px + "px");
}
function settingsReveal(){
  const field = settingsField(), pane = field && field.closest<HTMLElement>(".sp-panes");
  if (!field || !pane || !document.body.classList.contains("obstructed")) return;
  const vv = window.visualViewport;
  const seen = vv ? vv.offsetTop + vv.height : window.innerHeight;   // the foot of what the keyboard leaves
  const room = pane.getBoundingClientRect();
  const lowest = seen - ((dockBand || 0) + SETTINGS_FIELD_GAP_PX), highest = Math.max(room.top, vv ? vv.offsetTop : 0) + SETTINGS_FIELD_GAP_PX;
  settingsRoomSet(Math.max(0, Math.round(room.bottom - lowest)));   // what the scroller lacks to bring its last row up to there
  const box = field.getBoundingClientRect();
  let by = box.bottom > lowest ? box.bottom - lowest : 0;
  if (box.top - by < highest) by = box.top - highest;   // a field taller than the room shows its top
  if (Math.abs(by) < 1) return;
  const from = pane.scrollTop;
  pane.scrollTop = from + by;
  if (pane.scrollTop === from) return;
  settingsLift = { pane, from: settingsLift && settingsLift.pane === pane ? settingsLift.from : from, to: pane.scrollTop };
}
function settingsRevealSoon(){
  settingsReveal();
  // the phone reports the keyboard's height when it has risen, and may report it twice
  if (settingsRevealTimer) clearTimeout(settingsRevealTimer);
  settingsRevealTimer = setTimeout(() => { settingsRevealTimer = null; settingsReveal(); }, LIFT_SETTLE_MS + 20);
}
function settingsPutBack(){
  if (settingsRevealTimer){ clearTimeout(settingsRevealTimer); settingsRevealTimer = null; }
  const lift = settingsLift;
  settingsLift = null;
  if (lift && lift.pane.scrollTop === lift.to) lift.pane.scrollTop = lift.from;
  settingsRoomSet(0);
}
// ---- the row of buttons, while anything is typed -----------------------------------
// the row fades out the moment a finger comes down on the typing row (or lifts
// from a tap, where a finger held there would talk into the box) or a text
// field is focused on a touch screen, and while any loss of the viewport is
// measured, whatever its size, and it stays
// out through the close's settle window, so it is gone before a keyboard or a
// paired keyboard's bar arrives and comes back once it has left. only once it
// is out of sight is it moved, with no motion of its own, up by what the
// obstruction takes beyond the row's own band: that lays it in the band the
// on-screen keyboard's toolbar takes on top of the keyboard, under the toolbar
// and not under the keyboard, and a paired keyboard's bar, which takes the
// row's own band, moves it nothing. it is moved back while still out of sight.
// faded, it takes no taps. a page driven by a mouse keeps it while a field is
// focused, since nothing comes up over it there
const DOCK_HIDE_MS = 400;   // the longest the move waits for the fade's end, which a fade with no motion never reports
const dockEl = document.getElementById("dock")!;
const touchScreen = window.matchMedia! ? matchMedia("(pointer: coarse)") : { matches: false };
let dockAway = false, dockHidden = false, dockTimer: number | null = null, dockInset = 0, dockRise = 0, dockBand = 0;
// the row takes no tap on its plus until it has been in one place for DOCK_STILL_MS: after a
// send the keyboard goes down and the row comes back into its place under the finger of a
// reader who is still moving on, and a tap landing then made a card nobody asked for. the
// moment the row last came or went or moved is dockMovedAt
const DOCK_STILL_MS = 450;
let dockMovedAt = -Infinity;
function dockStill(){ return !dockAway && !dockHeld() && performance.now() - dockMovedAt >= DOCK_STILL_MS; }
// a field that takes typing; a switch or a button focused in the settings does not,
// and nor does a reply box a hold has made still (holdBox), which the phone may put
// the caret in all the same
function typingFocus(){
  if (!document.hasFocus()) return false;   // back from another app the phone gives the page no keys until a tap, so a caret left in the box is not typing
  const a = document.activeElement as PageElement | null;
  if (!a || a === document.body) return false;
  if (a.isContentEditable || (a.matches("textarea") && !(a as HTMLTextAreaElement).readOnly)) return true;
  return a.matches("input") && !/^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/i.test(a.type);
}
// out of sight is the fade's own end, which the phone reports as the opacity's
// transitionend. a clock of the fade's length moved a row still faintly there,
// since on a busy focus the fade starts frames after the class, and the phone
// reads a fade that has only just begun as already at its end. a fade with no
// motion, asked for less motion, reports no end, and is taken as over by the clock
function dockHide(){
  clearTimeout(dockTimer); dockTimer = null;
  if (!dockAway || dockHidden) return;
  dockHidden = true;
  placeDock();
}
dockEl.addEventListener("transitionend", e => {
  if (e.target === dockEl && e.propertyName === "opacity" && dockAway) dockHide();
});
// a finger coming down on the typing row is a keyboard about to rise. the row's
// focus is a busy one, frames go by before the fade can start, so the fade starts
// from the touch instead, which comes well before the focus. the row's buttons
// are not typing, and a touch that brings no focus brings the row back.
// with speech to text on, a finger on a reply box with the keyboard down and the
// caret elsewhere (replyHoldBox) may be a hold, which talks into the box and
// brings no keyboard (dictation.js): there the fade waits for the finger to lift,
// and starts only for a lift that came before a hold would have
// (Dictation.HOLD_MS), a tap. a hold never fades the row
const DOCK_EARLY_MS = 600;
let dockEarly = false, dockEarlyTimer: number | null = null;
let dockPress: { pointer: number; at: number } | null = null;   // a finger that may be a hold, until it lifts
function dockFadeEarly(){
  dockEarly = true;
  clearTimeout(dockEarlyTimer);
  dockEarlyTimer = setTimeout(() => { dockEarly = false; syncDock(appliedObstruction, dockHeld(), appliedInset); }, DOCK_EARLY_MS);
  syncDock(appliedObstruction, dockHeld(), appliedInset);
}
document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  dockPress = null;
  if (e.pointerType === "mouse" || !touchScreen.matches) return;
  if (!e.target.closest?.(".compose") || e.target.closest("button")) return;
  if (!macHost && e.pointerType === "touch" && document.body.classList.contains("speechon") && replyHoldBox(e.target as Element)){
    dockPress = { pointer: e.pointerId, at: performance.now() };
    return;
  }
  dockFadeEarly();
}, { capture: true, passive: true });
document.addEventListener<"pointerup", Targeted<PointerEvent, MaybeElement>>("pointerup", e => {
  const press = dockPress;
  if (!press || e.pointerId !== press.pointer) return;
  dockPress = null;
  if (Dictation && performance.now() - press.at < Dictation.HOLD_MS) dockFadeEarly();
}, { capture: true, passive: true });
// a finger the phone takes for a scroll brings no keyboard
document.addEventListener<"pointercancel", Targeted<PointerEvent, MaybeElement>>("pointercancel", e => {
  if (dockPress && e.pointerId === dockPress.pointer) dockPress = null;
}, { capture: true, passive: true });
// A press held on a reply row as long as a speech to text hold takes (Dictation.HOLD_MS) that could not
// talk, for the input trail (developer mode only): speech to text off on this page, the keyboard up,
// the caret in the box, the card's name being typed, or the finger on the row but off the field
// itself (replyHoldBox); and a Space held in a reply box while speech to text is off, the on-screen
// keyboard reads up or the box has words picked. Written as the press ends, with how long it was held
// and the one word of why (talk refuse), so a hold that started nothing leaves its cause; a tap, a
// scroll and a press that talked leave nothing here. Fixed words and a time, never a word typed
let refusedPress: { pointer: number; at: number; why: string; x: number; y: number } | null = null;
let refusedSpace: { at: number; why: string } | null = null;
function talkRefusedWhy(at: Element): string | null {
  if (macHost) return null;
  if (!document.body.classList.contains("speechon")) return "off";
  if (document.body.classList.contains("kb")) return "keyboard";
  const field = at.closest(".compose > textarea:not(.twin), .compose > .cffield");
  if (!field) return "field";
  for (const el of Object.values(els)) {
    if (!el.bottombar.contains(field)) continue;
    if (el.titleEl.isContentEditable) return "title";
    return ComposeFormat.focused(el.ta) ? "caret" : null;
  }
  return "field";
}
function talkRefusedEnd(e: PointerEvent){
  const press = refusedPress;
  if (!press || e.pointerId !== press.pointer) return;
  refusedPress = null;
  const ms = performance.now() - press.at;
  if (Dictation && ms >= Dictation.HOLD_MS) trailPhone("talk", "refuse", "finger", ms, press.why);
}
document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  refusedPress = null;
  if (e.pointerType !== "touch" || !e.target.closest?.(".compose") || e.target.closest("button")) return;
  const why = talkRefusedWhy(e.target as Element);
  if (why) refusedPress = { pointer: e.pointerId, at: performance.now(), why, x: e.clientX, y: e.clientY };
}, { capture: true, passive: true });
// moved off where it came down: a scroll, not a press held to talk
document.addEventListener<"pointermove", Targeted<PointerEvent, MaybeElement>>("pointermove", e => {
  const press = refusedPress;
  if (press && e.pointerId === press.pointer && Math.hypot(e.clientX - press.x, e.clientY - press.y) > (Dictation ? Dictation.MOVE_PX : 10)) refusedPress = null;
}, { capture: true, passive: true });
document.addEventListener<"pointerup", Targeted<PointerEvent, MaybeElement>>("pointerup", talkRefusedEnd, { capture: true, passive: true });
// the phone taking a long press for itself (its magnifier, its menu) ends it as a lift does
document.addEventListener<"pointercancel", Targeted<PointerEvent, MaybeElement>>("pointercancel", talkRefusedEnd, { capture: true, passive: true });
document.addEventListener("keydown", e => {
  if (e.key !== " " || e.repeat) return;
  refusedSpace = null;
  if (macHost || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  for (const el of Object.values(els)) {
    if (!ComposeFormat.focused(el.ta)) continue;
    const ta = el.ta as HTMLTextAreaElement;
    const why = !document.body.classList.contains("speechon") ? "off" : document.body.classList.contains("kb") ? "keyboard"
      : ta.selectionStart !== ta.selectionEnd ? "select" : null;
    if (why) refusedSpace = { at: performance.now(), why };
    return;
  }
}, { capture: true, passive: true });
document.addEventListener("keyup", e => {
  if (e.key !== " " || !refusedSpace) return;
  const ms = performance.now() - refusedSpace.at, why = refusedSpace.why;
  refusedSpace = null;
  if (Dictation && ms >= Dictation.HOLD_MS) trailPhone("talk", "refuse", "space", ms, why);
}, { capture: true, passive: true });
function dockHeld(){
  const now = performance.now();
  return now < liftUntil && now < dockBackAt;
}
function syncDock(obstructed: boolean | undefined, lifting: boolean, inset: number){
  const typing = touchScreen.matches && typingFocus();
  const away = obstructed || lifting || (touchScreen.matches && dockEarly) || typing;
  // what holds the row out, for the input trail: the keyboard, the close's
  // settle window, a finger on the typing row, a typing field focused
  trailPhone("row", [obstructed && "keyboard", lifting && "settle", touchScreen.matches && dockEarly && "touch",
    typing && "field"].filter(Boolean).join("+"));
  if (away !== dockAway){
    dockAway = away;
    dockMovedAt = performance.now();
    dockEl.classList.toggle("away", away);
    dockHidden = false;
    clearTimeout(dockTimer);
    dockTimer = away ? setTimeout(dockHide, DOCK_HIDE_MS) : null;
  }
  dockInset = inset;
  placeDock();
}
function placeDock(){
  // the band is the bed's own band (the row, its room over and under it) and the page's own foot, read once
  if (!dockBand){
    const foot = parseFloat(getComputedStyle(page).bottom) || 0;
    dockBand = document.getElementById("dockbed")!.offsetHeight + foot;
  }
  const rise = dockAway && dockHidden ? Math.max(0, Math.round(dockInset - dockBand)) : 0;
  if (rise === dockRise) return;
  dockRise = rise;
  dockMovedAt = performance.now();
  dockEl.style.setProperty("--dock-rise", rise + "px");
}
// ---- the typing row: the plus steps aside for the text while the caret is in a card's box ----------
// typing is the caret in the box, whatever keyboard is in use: the on-screen one, a paired one with the
// phone's thin toolbar, or a paired one with nothing on screen. .typing moves on the lift's frame and clock
// when the phone reports any lost height, and a beat after the focus when it reports none; .wide (the real
// layout) waits until all of it is at rest
const WIDEN_CARET_MS = 50;       // the phone's catch-up after the layout switch
const TYPING_GRACE_MS = 100;     // a focus the phone reports no lost height for: no lift is coming to move with
let typingFoot: HTMLElement | null = null, graceTimer: number | null = null;
let wideUp = false, wideStarted = false, wideEnded = false, wideLanded = false, wideOn = false, wideHidden = false;
let wideClock: number | null = null, wideRelease: (() => void) | null = null, returningFoot: HTMLElement | null = null, returnTimer: number | null = null;
// while a reply box listens (speech to text) its paperclip is the record button, the
// microphone in the paperclip's place, so the row keeps its resting look, the paperclip
// in its place, from the listening's start until its close, whether the caret is in the
// box (the space bar of a paired keyboard held) or not; the typing look comes back once
// it is over if the caret is still there
let replyListens = false;
function replyListening(on: boolean){
  replyListens = on;
  syncTyping(appliedObstruction);
}

// the foot whose box has the caret: the box itself, the field or the editor's line, and
// nothing else in the row. the phone gives the send square the focus when it is pressed
// and leaves it there, and a focus on it once kept the typing look on with the keyboard
// down, the paperclip gone and the words in its place, until the focus moved on. a reply
// box a hold has made still (holdBox) takes no typing, and the caret the phone puts in it
// all the same is not typing
function focusedFoot(){
  if (replyListens || !document.hasFocus()) return null;
  const a = document.activeElement as PageElement | null;
  if (!a || !(a.isContentEditable || (a.matches?.("textarea") && !(a as HTMLTextAreaElement).readOnly))) return null;
  const compose = a.closest ? a.closest(".compose") : null;
  return compose ? compose.parentElement : null;
}
function wideCaret(hide: boolean){
  if (hide === wideHidden) return;
  wideHidden = hide;
  if (typingFoot) typingFoot.classList.toggle("nocaret", hide);
}
function wideShow(){
  if (wideRelease){ wideRelease(); wideRelease = null; }
  wideCaret(false);
}
// the card a step just put the caret in, until the hold ends or a key is pressed
let arrivedCard: CardParts | null = null;
// a focus made by the page into a card's box, as a step or a Tab out of the name makes it: the end of the words is put in the box before the focus, so the phone has it to restore, and the arrival is marked so the caret is woken when the hold ends
function focusBoxAtEnd(el: CardParts){
  const end = el.ta.value.length;
  el.ta.setSelectionRange(end, end);
  el.ta.focus({ preventScroll: true });
  arrivedCard = el.field!.focused() ? el : null;
}
// the phone keeps the caret colour from the last selection move, so the colour coming back shows nothing until a key
function wakeCaret(ta: HTMLTextAreaElement){
  const at = ta.selectionStart, live = document.activeElement as PageElement | null;
  if (at === null || at !== ta.selectionEnd || !live) return;
  void getComputedStyle(live).caretColor;
  if (ta.value.length){
    const off = at ? at - 1 : 1;
    ta.setSelectionRange(off, off);
    ta.setSelectionRange(at, at);
    return;
  }
  // an empty box has no place to move to: a transform for a frame has the phone draw it again
  live.style.transform = "translateZ(0)";
  void live.offsetWidth;
  requestAnimationFrame(() => { live.style.transform = ""; });
}
// the colour is back, so the caret the phone was handed under the hold is issued again from it
function reassertCaret(){
  const arrived = arrivedCard;
  arrivedCard = null;
  if (arrived && arrived.field!.focused()){
    // a step's caret the phone left at the head of the words goes back to their end
    const end = arrived.ta.value.length;
    if (end && arrived.ta.selectionStart === 0 && arrived.ta.selectionEnd === 0) arrived.ta.setSelectionRange(end, end);
    wakeCaret(arrived.ta);
  }
  const box = typingFoot && typingFoot.querySelector<HTMLTextAreaElement>(".compose > textarea:not(.twin)");
  if (!box || document.activeElement !== box) return;
  const from = box.selectionStart, to = box.selectionEnd;
  if (from === null || to === null) return;
  void getComputedStyle(box).caretColor;
  box.setSelectionRange(from, to, box.selectionDirection || undefined);
}
function wideSettle(){
  if (!typingFoot || !wideUp || !wideStarted || !wideEnded || !wideLanded || wideOn) return;
  wideOn = true;
  typingFoot.classList.add("wide");
  if (wideRelease) wideRelease();
  let beat: number | null = null;
  const frame = requestAnimationFrame(() => {
    beat = setTimeout(() => { wideRelease = null; wideCaret(false); reassertCaret(); }, WIDEN_CARET_MS);
  });
  wideRelease = () => { cancelAnimationFrame(frame); clearTimeout(beat); };
}
function returnDone(){
  clearTimeout(returnTimer);
  if (returningFoot) returningFoot.classList.remove("returning");
  returningFoot = null;
}
function startReturn(foot: HTMLElement){
  returnDone();
  foot.classList.add("returning");
  returningFoot = foot;
  returnTimer = setTimeout(returnDone, KB_ANIM_MS + 80);
}
// wide to rest: the resting layout in the typing look is flushed as the before style, then released
function wideFlip(foot: HTMLElement){
  foot.classList.remove("wide", "typing");
  foot.classList.add("flip");
  for (const el of [foot.querySelector(".clipbtn"), foot.querySelector(".compose > textarea:not(.twin), .compose > .cffield")]){
    if (el) void getComputedStyle(el).transform;
  }
  foot.classList.remove("flip");
  startReturn(foot);
}
// the caret is in the box: its colour is held back until the layout has settled. with no lost height
// reported there is no lift to wait for, so the plus's own transition is the only rest point
function typingUp(obstructed: boolean | undefined){
  wideUp = true;
  wideEnded = false;
  wideLanded = !obstructed || performance.now() >= liftUntil;
  wideCaret(true);
  graceTimer = setTimeout(() => { graceTimer = null; typingStart(); }, TYPING_GRACE_MS);
}
// the plus and the text take their typing look; the clock covers a transition that never reports its end
function typingStart(){
  const foot = typingFoot;
  if (!foot || wideStarted) return;
  wideStarted = true;
  if (graceTimer){ clearTimeout(graceTimer); graceTimer = null; }
  if (returningFoot === foot) returnDone();
  foot.classList.add("typing");
  wideClock = setTimeout(() => { wideClock = null; wideEnded = true; wideSettle(); }, LIFT_SETTLE_MS);
}
function typingDown(){
  const foot = typingFoot!, wasWide = wideOn, wasTyping = foot.classList.contains("typing");
  wideUp = wideStarted = wideEnded = wideLanded = wideOn = false;
  arrivedCard = null;
  if (wideClock){ clearTimeout(wideClock); wideClock = null; }
  if (graceTimer){ clearTimeout(graceTimer); graceTimer = null; }
  wideShow();
  typingFoot = null;
  if (wasWide) wideFlip(foot);
  else {
    foot.classList.remove("typing");
    if (wasTyping) startReturn(foot);
  }
}
function typingLanded(){
  wideLanded = true;
  wideSettle();
}
// run by applyShell after the classes it writes, so the row and the lift leave on one frame
function syncTyping(obstructed: boolean | undefined){
  const foot = focusedFoot();
  if (typingFoot && foot !== typingFoot) typingDown();
  if (!foot) return;
  if (!typingFoot){ typingFoot = foot; typingUp(obstructed); }
  if (obstructed){
    if (performance.now() < liftUntil) wideLanded = false;
    typingStart();
  }
}
document.addEventListener<"transitionend", Targeted<TransitionEvent, MaybeElement>>("transitionend", e => {
  const t = e.target;
  if (!t.classList || !t.classList.contains("clipbtn") || e.propertyName !== "transform") return;
  const foot = t.parentElement;
  if (foot === returningFoot) returnDone();
  else if (foot === typingFoot && wideUp && wideStarted){ wideEnded = true; wideSettle(); }
});

// a Tab the page leaves to the browser (another stop, or Shift+Tab) is the browser's own focus move: the end of the
// words goes in the box now for it to restore, and the arrival is marked when the focus lands, as focusBoxAtEnd does
let tabbedAt = -1e9;
document.addEventListener("keydown", e => {
  if (e.key !== "Tab") return;
  const el = selectedId && els[selectedId];
  if (!el || el.field.focused()) return;
  const end = el.ta.value.length;
  el.ta.setSelectionRange(end, end);
  tabbedAt = performance.now();
}, true);
document.addEventListener("focusin", () => {
  reconcile();
  const el = selectedId && els[selectedId];
  if (el && performance.now() - tabbedAt < 300 && el.field.focused()) arrivedCard = el;
});
document.addEventListener("focusout", () => requestAnimationFrame(reconcile));   // a frame's grace: focus may be hopping between fields
for (const type of ["beforeinput", "keydown"] as const){
  document.addEventListener<"beforeinput" | "keydown", Targeted<KeyOrInput, MaybeElement>>(type, e => { const t = e.target;
    if (t instanceof HTMLTextAreaElement || (t && t.isContentEditable && t.closest && t.closest(".compose"))) shoveClears = 0;
    if (e.key !== "Tab") arrivedCard = null; }, true);   // a Tab only moves the focus: the one out of the name marks its arrival inside this same keydown
}
if (window.visualViewport){
  window.visualViewport.addEventListener("resize", reconcile);
  window.visualViewport.addEventListener("scroll", reconcile);
}
// the settings' fields come up above the keyboard (above), once reconcile has read the keyboard
document.addEventListener<"focusin", Targeted<FocusEvent, MaybeElement>>("focusin", e => {
  if (settings.contains(e.target)) settingsRevealSoon();
});
if (window.visualViewport) window.visualViewport.addEventListener("resize", () => { if (settingsField()) settingsRevealSoon(); });
window.addEventListener("resize", () => {
  reconcile();
  const el = selectedId && els[selectedId];
  if (el) el.tick();   // the row wraps at a new width
});
window.addEventListener("orientationchange", () => { baseline = 0; reconcile(); });
// the page getting or losing the keys decides whether a caret left in a box is typing
for (const type of ["focus", "blur", "pageshow"] as const) window.addEventListener(type, reconcile);
document.addEventListener("visibilitychange", reconcile);
// a window scrolled while a field is focused with no keyboard up is the phone
// fighting the box: back on the same frame. with the keyboard up the close
// pass owns the residue
window.addEventListener("scroll", () => {
  if (!editing() || document.body.classList.contains("obstructed")) return;
  if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
}, { passive: true });
reconcile();

// ---- a keyboard plugged into the phone ------------------------------------------------
// the board's own keys, for the keyboard a phone can be paired with. they are
// read the way the desktop reads them, off e.key and the modifier flags, and a
// key is only taken from the browser where it is answered here; a plain arrow
// while typing is never touched, since that one belongs to the caret.

// The laptop walks its chosen workspace. The phone has no workspace chooser,
// so the selected card names that local context; the drawer still shows the
// whole lane and selecting one of its other cards changes the context.
function navigationPool(state: PhoneBoard, anchorId = selectedId, real = false){
  const pool = viewPool(state, real);
  const anchor: PhoneAnchor | undefined = state.boxes.find(b => b.id === anchorId);
  return anchor && anchor.ws ? pool.filter(b => b.ws === anchor.ws) : pool;
}

function cardStepTarget(dir: number){
  // the pinned strip first, as the list shows it (walkOrder, card-logic.js)
  const pool = lastState ? walkOrder(lastState, navigationPool(lastState)) : [];
  if (!pool.length) return null;
  const at = pool.findIndex(b => b.id === selectedId);
  return pool[(at + dir + pool.length) % pool.length] || null;
}

// the previous or the next card, walking the selected card's workspace in the
// same order the desktop walks its chosen workspace
function stepCard(dir: number, focus: boolean){
  const pick = cardStepTarget(dir);
  if (!pick) return;
  // the caret was in a text box, so it belongs in the next card's, and a
  // caret in a card is using it: that step selects. arriving from anywhere
  // else only browses and leaves the focus where it was: on a phone a focused
  // row is what raises the on-screen keyboard, and a key that only moves
  // between cards must never raise it
  if (!focus){ browse(pick.id); return; }
  select(pick.id);
  const el = els[pick.id];
  if (!el) return;
  focusBoxAtEnd(el);
}

// A drag across the card walks the same pool as the keyboard. It waits until
// horizontal intent is unambiguous, leaving vertical scrolling alone, and it
// never starts at an edge, on a control, in an editor where the same motion
// selects text, while words are picked, or on code wide enough to scroll
// sideways, where the same motion scrolls it. Each complete card moves across
// the fixed stage; x and uniform scale are the only animated values. Its listeners are passive, like the
// drawer pull's: they cover the answer, and one that may cancel would make the
// phone wait on the page before letting the answer scroll.
{
  const EDGE = 28, START = 10, COMMIT = 0.22, DEPTH = 0.035, GAP = 16, RUN_MS = 240;
  // a flick turns the card however short it is: the finger still going
  // towards the card coming in, this fast (px/ms) over its last FLICK_MS
  const FLICK = 0.3, FLICK_MS = 100;
  const blocked = "button,input,textarea,a,[contenteditable],[role='textbox'],.cm-editor,.answered.sent.open";
  let drag: CardDrag | null = null, finishTimer: number | null = null, landing: (() => void) | null = null;
  // code that fits has nothing to scroll, so a swipe on it still turns the card
  const scrollsSideways: (el: Element) => boolean = el => {
    const code = el.closest("pre.codeblock");
    return !!code && code.scrollWidth > code.clientWidth;
  };
  const reduced = () => !!(matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const clear = () => {
    clearTimeout(finishTimer); finishTimer = null; landing = null;
    document.body.classList.remove("carddrag");
    document.getElementById("pane")!.classList.remove("cardswiping");
    for (const el of document.querySelectorAll(".box.cardswipe")){
      el.classList.remove("cardswipe", "cardswipe-in");
      el.style.removeProperty("--card-swipe-x");
      el.style.removeProperty("--card-swipe-z");
    }
    drag = null;
  };
  const paint: (dx: number) => void = dx => {
    if (!drag || reduced()) return;
    const w = drag.width + GAP, p = Math.min(1, Math.abs(dx) / w);
    drag.out!.style.setProperty("--card-swipe-x", dx + "px");
    drag.out!.style.setProperty("--card-swipe-z", String(1 - DEPTH * p));
    drag.into!.style.setProperty("--card-swipe-x", (dx + drag.dir! * w) + "px");
    drag.into!.style.setProperty("--card-swipe-z", String(1 - DEPTH + DEPTH * p));
  };
  const beginMotion: (dx: number) => boolean = dx => {
    const dir = dx < 0 ? 1 : -1;
    const pick = cardStepTarget(dir);
    // a neighbour is already built and wearing its editor once the last switch
    // was drawn; one swiped to sooner is built and given it here, before it
    // slides in
    const incoming = pick && ensureCard(pick.id);
    const out = selectedId && els[selectedId]?.box, into = incoming?.box;
    if (!out || !into || into === out) return false;
    wearEditor(pick!.id);
    drag!.dir = dir; drag!.pick = pick!; drag!.out = out; drag!.into = into;
    out.classList.add("cardswipe");
    into.classList.add("cardswipe", "cardswipe-in");
    openAtHead(incoming);
    seatScroll(incoming);
    document.getElementById("pane")!.classList.add("cardswiping");
    document.body.classList.add("carddrag");
    paint(dx);
    return true;
  };
  const settle: (commit: boolean) => void = commit => {
    if (!drag || !drag.decided) { clear(); return; }
    const run = drag as CardDragMoving;
    document.body.classList.remove("carddrag");
    if (reduced()){
      if (commit) browse(run.pick.id);
      clear(); return;
    }
    const endX = commit ? -run.dir * (run.width + GAP) : 0;
    paint(endX);
    if (commit){
      run.out.style.setProperty("--card-swipe-z", String(1 - DEPTH));
      run.into.style.setProperty("--card-swipe-x", "0px");
      run.into.style.setProperty("--card-swipe-z", "1");
    }
    landing = () => { if (drag === run && commit) browse(run.pick.id); clear(); };
    finishTimer = setTimeout(landing, RUN_MS + 40);
  };
  // the finger's speed towards the card coming in over its last moves, at a
  // lift at time `at`; a finger that stood still before lifting has none
  const flung: (at: number) => boolean = at => {
    const m = drag!.moves, first = m[0], last = m[m.length - 1];
    if (!(at - last.t <= FLICK_MS) || !(last.t > first.t) || drag!.dir! * drag!.dx >= 0) return false;
    return -drag!.dir! * (last.dx - first.dx) / (last.t - first.t) >= FLICK;
  };
  document.getElementById("cards")!.addEventListener<"touchstart", Targeted<TouchEvent>>("touchstart", e => {
    // a finger down while the last swipe is still running lands it first, so
    // the card swiped to stays on show and this touch starts from it
    if (landing) landing(); else clear();
    if (e.touches.length !== 1 || menuOut()) return;
    const t = e.touches[0];
    if (t.clientX <= EDGE || t.clientX >= innerWidth - EDGE || e.target.closest(blocked) || scrollsSideways(e.target)) return;
    drag = { x:t.clientX, y:t.clientY, dx:0, width:document.getElementById("cards")!.clientWidth,
      decided:false, rejected:false, moves:[{ t:e.timeStamp, dx:0 }] };
  }, { passive:true });
  document.getElementById("cards")!.addEventListener("touchmove", e => {
    if (!drag || drag.rejected || e.touches.length !== 1){ if (drag) settle(false); return; }
    const t=e.touches[0], dx=t.clientX-drag.x, dy=t.clientY-drag.y; drag.dx=dx;
    // the moves of the last FLICK_MS, and the one before them
    drag.moves.push({ t:e.timeStamp, dx });
    while (drag.moves.length > 2 && drag.moves[1].t <= e.timeStamp - FLICK_MS) drag.moves.shift();
    if (!drag.decided){
      if (Math.max(Math.abs(dx),Math.abs(dy)) < START) return;
      // nor while words are picked: the finger is moving one of the selection's
      // handles, or a long press is running on along the line. a swipe took the
      // card from under it, and with the card taking no pointer (.cardswipe) the
      // phone set the handle against the page behind, at the reply's first word
      if (Math.abs(dx) <= Math.abs(dy) * 1.25 || !getSelection()!.isCollapsed){ drag.rejected=true; clear(); return; }
      drag.decided=beginMotion(dx);
      if (!drag.decided){ clear(); return; }
    }
    paint(Math.max(-drag.width, Math.min(drag.width, dx)));
  }, { passive:true });
  document.getElementById("cards")!.addEventListener("touchend", e => {
    if (!drag) return;
    settle(drag.decided && (Math.abs(drag.dx) >= drag.width * COMMIT || flung(e.timeStamp)));
  }, { passive:true });
  document.getElementById("cards")!.addEventListener("touchcancel", () => settle(false), { passive:true });
}

// the card whose response control+s may scroll, or null. A drawer out
// over the card, or a card mid-swipe, is not the response the reader is looking
// at. It is asked again on every frame of the motion
function phoneResponseCard(){
  const cls = document.body.classList;
  const el = selectedId && els[selectedId];
  if (cls.contains("menuout") || cls.contains("carddrag") || !el) return null;
  return { id: selectedId!, project: activeProject, el };
}

// the section keys' one path: a meta card moved the way its own chip would
// move it, and done closed the way the cross closes it. the key is cancelled
// even where the chip is faded
function phoneSectionMove(e: KeyboardEvent, section: string){
  if (!selectedId) return;
  const b = lastState?.boxes.find(x => x.id === selectedId);
  if (b?.bucket !== "meta") return;
  e.preventDefault();
  sectionKeyMove(selectedId, section, els[selectedId], closeCard);
}

const phoneShortcutTyping = cardShortcutEditing;
const phoneShortcutActions: ShortcutActions = {
  diagnostic(e){
    if (!phoneDeveloperMode) return;
    e.preventDefault();
    saveDiagnostic("shortcut");
  },
  cardsDrawer(e){ toggleMenuKey(e, tickets); },
  navigate(e, shortcut){
    e.preventDefault();
    stepCard(shortcut.value, phoneShortcutTyping(e.target));
  },
  plainNavigate(e, shortcut){
    if (phoneShortcutTyping(e.target)) return;
    e.preventDefault();
    if (e.repeat) return;   // a held key moves one card
    stepCard(shortcut.value, false);
  },
  history(e, shortcut){
    e.preventDefault();
    histStep(selectedId, shortcut.value);
  },
  // control+option+up and down: the title, the response's caret and the reply box
  // of the card on screen, top to bottom (cardPlace), never with a menu out or
  // mid-swipe. a held key goes once
  place(e, shortcut){
    const card = phoneResponseCard();
    if (!card) return;
    e.preventDefault();
    if (!e.repeat) cardPlace(card.id, shortcut.value, focusBoxAtEnd);
  },
  create(e){
    e.preventDefault();
    createCard(e);
  },
  // command+0 in the installed app: the Home row's press, as the Mac board's key
  // does, typing or not. a Safari tab leaves the key alone, since Safari on iPad
  // resets the zoom with it. Home's own table has no entry for it, so on Home it
  // does nothing. the key is kept from the page only when it is acted on
  home(e){
    if (homeOpen || !isInstalledWindow()) return;
    e.preventDefault();
    house.click();
  },
  // command+shift+comma and period: back and forward through the cards shown
  cardTrail(e, shortcut){
    e.preventDefault();
    if (shortcut.value < 0) cardTrailBack(); else cardTrailForward();
  },
  tab(e, shortcut){
    if (!lastState || (homeOpen && menuOut())) return;
    const lane = barProjects(lastState)[shortcut.value];
    if (lane){
      e.preventDefault();
      if (homeOpen) chooseRow({ dataset: { project: lane } });
      else setTab(lane);
    }
  },
  // the first Escape leaves the reply box; the next one unselects the card,
  // which stays on screen browsed. a key something else answered first, or
  // one held down to repeat, is not this one
  escape(e){
    if (phoneShortcutTyping(e.target)) letGo(e.target, "escapeKey");
    else if (!e.defaultPrevented && !e.repeat && phoneResponseCard()) unselectShown();
  },
  // Enter selects the card on screen and puts the caret in its reply box. a
  // press on a button, a link or anything else that takes Enter is its own
  enter(e){
    if (phoneShortcutTyping(e.target) || !phoneResponseCard()) return;
    if (e.target.closest?.("button, a, select, summary, [role], [tabindex]")) return;
    e.preventDefault();
    chooseShown();
    els[selectedId!].ta.focus({ preventScroll: true });
  },
  unfold(e){
    unfoldSelected(e, selectedId, selectedId && els[selectedId]);
  },
  // control+shift+w and s: the top and bottom message bubbles of the card on
  // screen, as a tap on the bubble's arrow, never with a menu out or mid-swipe
  bubble(e, shortcut){
    const card = phoneResponseCard();
    if (card) answeredKey(e, card.el, shortcut.value);
  },
  // control+shift+p: the card on screen pinned, or unpinned when it is pinned,
  // as a hold on its ticket's menu does, typing or not. it comes from where the
  // section chords may come from: the card's own reply box and title, and any
  // place nothing is being typed. in every other text box the chord is the
  // system's, and the field keeps it. the key is cancelled so a chord typed in
  // the reply box never leaves a selection change or a character behind. with
  // the card list out it pins the card the list lifts, and the list stays out;
  // never mid-swipe
  pin(e){
    const id = selectedId, el = id && els[id];
    if (!id || !el || document.body.classList.contains("carddrag") || !sectionChordSource(e.target, el)) return;
    e.preventDefault();
    togglePin(id);
  },
  // control+shift+enter outside a reply box: the move a double Enter's second press
  // makes. a field that is not a reply box keeps the key
  advance(e){
    if (!lastState || phoneShortcutTyping(e.target)) return;
    e.preventDefault();
    if (!e.repeat) phoneAdvance(selectedId);
  },
  // control+r, typing or not, shows a random card from the selected card's
  // workspace, browsed as the arrow keys leave it. the key is the page's
  // whether or not a card is left to go to, and a held key goes once
  random(e){
    if (!lastState) return;
    e.preventDefault();
    if (e.repeat) return;
    const id = pickRandomCard(navigationPool(lastState), selectedId);
    if (id) browse(id);
  },
  sectionChord(e, shortcut){
    const el = selectedId && els[selectedId];
    if (!el || !sectionChordSource(e.target, el)) return;
    phoneSectionMove(e, shortcut.value);
  },
  responseScroll(e){
    responseScrollKey(e, phoneResponseCard);
  },
};

// Home shares project switching and diagnostics, but has no card to act on.
const homeShortcutActions = {
  diagnostic: phoneShortcutActions.diagnostic,
  tab: phoneShortcutActions.tab,
};

// a key brings its menu out, swapping it for the one that is out, and shuts it
// when it is the one that is out
function toggleMenuKey(e: KeyboardEvent, panel: HTMLElement){
  e.preventDefault();
  if (menuOut() === panel){ hideMenu(panel); return; }
  showMenu(panel);
}

function drawerPane(){
  return document.querySelector<HTMLElement>('#tiksheet .tikpane[data-view="' + curView() + '"]');
}
// the card list's rows, top to bottom, for the section it is showing
function drawerRows(){
  const pane = drawerPane();
  return pane ? [...pane.querySelectorAll(".trow")] : [];
}
// Give the existing scroll motion a stable target for each section. Its frame
// guard then stops on a close, a section/project change, or a drawer drag just
// as it stops on a card change. The card behind the list is never the target.
const drawerScrollers = new WeakMap<HTMLElement, { replyview: HTMLElement }>();
// Out for the card's magic box, the drawer's target is the words in the box
// instead (a picture or a page in a frame has nothing the page can scroll, so
// it takes the shared edge feedback).
function phoneDrawerScrollCard(){
  if (homeOpen || !drawerOpen() || document.body.classList.contains("menudrag")) return null;
  const boxed = tickets.classList.contains("boxface");
  const pane = boxed ? (PB.id === null ? null : PB.view.body) : drawerPane();
  if (!pane) return null;
  if (!drawerScrollers.has(pane)) drawerScrollers.set(pane, { replyview: pane });
  return { id: boxed ? "magic:" + PB.id : curView(), project: activeProject, el: drawerScrollers.get(pane)! };
}

// while a drawer is out these are its own keys. with the card list out a chord
// it has no entry for is the card's, as with the list shut (the listener
// below); the settings keep every key, so the card behind them is left alone
const menuShortcutActions: ShortcutActions = {
  diagnostic: phoneShortcutActions.diagnostic,
  cardsDrawer: phoneShortcutActions.cardsDrawer,
  tab(e, shortcut){
    if (!drawerOpen() || !lastState) return;
    const lane = barProjects(lastState)[shortcut.value];
    // Match the pill, including a press on the current project, while the
    // ticket list stays out. Settings keep project keys switched off.
    if (lane){ e.preventDefault(); chooseRow({ dataset: { project: lane } }); }
  },
  responseScroll(e){
    if (!drawerOpen() || phoneShortcutTyping(e.target)) return;
    // The list owns the chord even with one of its buttons focused. Its own
    // typing guard above replaces the response's card-specific source check;
    // speed, direction, repeat handling and release timing stay shared.
    responseScrollKey({ target: document.body, repeat: e.repeat,
      preventDefault: () => e.preventDefault() }, phoneDrawerScrollCard);
  },
  // control+shift+left and right step the card with the list out; the list's
  // highlight follows, and the caret stays out of the card behind it
  navigate(e, shortcut){
    if (!drawerOpen()) return;
    e.preventDefault();
    stepCard(shortcut.value, false);
    drawerRows().find(r => r.dataset.id === selectedId)?.scrollIntoView({ block: "nearest" });
  },
  // control+shift+' and ; choose the next or previous section as a tap on its
  // name does, so the up and down keys then walk that section. They stop at
  // Doing and Done, and come from where the section chords may come from
  drawerSection(e, shortcut){
    if (!drawerOpen() || !sectionChordSource(e.target, selectedId && els[selectedId])) return;
    e.preventDefault();
    const to = adjacentTicketView(curView(), shortcut.value);
    if (to) setView(to);
  },
  // control+shift+[ ] \ and delete move the card on screen, the one the list
  // lifts, as they do with the list shut, and the list stays out
  sectionChord(e, shortcut){
    if (!drawerOpen()) return;
    phoneShortcutActions.sectionChord!(e, shortcut);
  },
  drawerWalk(e, shortcut){
    if (!drawerOpen() || phoneShortcutTyping(e.target)) return;
    e.preventDefault();
    if (e.repeat) return;   // a held key moves one card
    // the pinned strip's rows first, then the section's, as the list shows them
    const strip = document.getElementById("tikpins");
    const rows = [...(strip ? strip.querySelectorAll<HTMLElement>(".trow") : []), ...drawerRows()];
    if (!rows.length) return;
    const at = rows.findIndex(r => r.dataset.id === selectedId);
    const to = at < 0 ? (shortcut.value > 0 ? 0 : rows.length - 1)
      : Math.max(0, Math.min(rows.length - 1, at + shortcut.value));
    if (to !== at) browse(rows[to].dataset.id!);
    rows[to].scrollIntoView({ block: "nearest" });
  },
  escape(e){
    e.preventDefault();
    if (phoneShortcutTyping(e.target)){ letGo(e.target, "menuEscapeKey"); return; }
    const out = menuOut();
    if (out) hideMenu(out);
  },
  enter(e){
    if (!drawerOpen() || phoneShortcutTyping(e.target)) return;
    const pick = syncDrawerPick(true);
    if (pick){
      e.preventDefault();
      select(pick.dataset.id!);
      closeAfterEnter();
      syncDrawerPick();
      return;
    }
    if (e.target.closest?.("button, a, select, summary, [role], [tabindex]")) return;
    e.preventDefault();
    if (drawerRows().some(r => r.classList.contains("on"))) chooseShown();
    closeAfterEnter();
  },
};
// Enter's close of the list runs on the quick spring (LIST_QUICK_MS), and only that close
function closeAfterEnter(){
  listQuick = true;
  try { closeDrawer(); } finally { listQuick = false; }
}
// Tab walks the menu that is out and wraps inside it, so it never carries the caret to the card behind
function keepTabInMenu(e: KeyboardEvent){
  const stops = [...menuOut()!.querySelectorAll<TabStop>("button, a[href], input, select, textarea, [tabindex]")]
    .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
  const at = stops.indexOf(document.activeElement as TabStop);
  if (stops.length && at >= 0 && !(e.shiftKey ? at === 0 : at === stops.length - 1)) return;
  e.preventDefault();
  stops[e.shiftKey ? stops.length - 1 : 0]?.focus({ preventScroll: true });
}
addEventListener("keydown", e => {
  if (homeOpen || !menuOut()) return;
  if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey){ keepTabInMenu(e); return; }
  const shortcut = cardShortcut(e);
  if (!shortcut || (shortcut.action === "diagnostic" && !phoneDeveloperMode)) return;
  // the card list stands beside the card, as the Mac's list does, so a chord it
  // does not answer itself does what it does with the list shut; its plain keys
  // stay its own. a card the chord moved to keeps its lifted ticket in view
  if (!dispatchCardShortcut(e, menuShortcutActions) && drawerOpen() && (e.ctrlKey || e.metaKey)){
    const was = selectedId;
    dispatchCardShortcut(e, phoneShortcutActions);
    if (selectedId !== was) drawerRows().find(r => r.dataset.id === selectedId)?.scrollIntoView({ block: "nearest" });
  }
  e.stopImmediatePropagation();
});

// a tap anywhere on the card on screen, or the keyboard's focus landing in it,
// selects it where it stands, and reads it. the tap is a click, which a swipe
// never makes, so a card only swiped to stays browsed
{
  const inCard: (e: Targeted<Event, MaybeElement>) => boolean = e => !!e.target.closest?.("#cards") && !document.body.classList.contains("menuout");
  document.getElementById("pane")!.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => { if (inCard(e) && selectedId) useCard(selectedId); }, true);
  document.addEventListener<"focusin", Targeted<FocusEvent, MaybeElement>>("focusin", e => { if (inCard(e) && selectedId) useCard(selectedId); }, true);
}

// the copy button on a fenced block: a tap puts the block's text on the clipboard
document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const button = e.target.closest?.(".copybtn");
  if (button) CardMarkdown.copyCodeBlock(button);
});

// the download button on a picture, in a card's words or a box: a tap saves the
// picture, which the touch that comes just before the tap has already fetched
document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const button = e.target.closest?.(".dlbtn");
  if (button) CardMarkdown.downloadPicture(button);
});
document.addEventListener<"touchstart", Targeted<TouchEvent, MaybeElement>>("touchstart", e => {
  const button = e.target.closest?.(".dlbtn");
  if (button) CardMarkdown.warmPicture(button);
}, { capture: true, passive: true });

// the copy button shows on a fenced block only while the block is scrolled
// sideways or tapped, and goes about 2 seconds after the last of either; a
// finger on a shown block holds it, and a tick on the button is waited out. The
// sheet does the fading (copyshown), and none of this stops or changes an event
{
  const SHOW_MS = 2000, TICK_WAIT_MS = 300;
  const timers = new Map<Element, number>();
  let held: Element | null = null;
  const wrapOf: (el: MaybeElement | null) => Element | null = el => el?.closest?.(".codeblockwrap") || null;
  const hideLater = (wrap: Element, ms: number) => {
    clearTimeout(timers.get(wrap));
    if (held === wrap) return;
    timers.set(wrap, setTimeout(() => {
      const button = wrap.querySelector(".copybtn");
      if (button && /M4 12\.5/.test(button.innerHTML)) { hideLater(wrap, TICK_WAIT_MS); return; }
      timers.delete(wrap);
      wrap.classList.remove("copyshown");
    }, ms));
  };
  const reveal: (wrap: Element | null) => void = wrap => { if (!wrap) return; wrap.classList.add("copyshown"); hideLater(wrap, SHOW_MS); };
  document.addEventListener<"scroll", Targeted<Event, MaybeElement>>("scroll", e => { if (e.target?.matches?.("pre.codeblock")) reveal(wrapOf(e.target)); }, true);
  document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => reveal(wrapOf(e.target)));
  document.addEventListener<"touchstart", Targeted<TouchEvent, MaybeElement>>("touchstart", e => {
    const wrap = wrapOf(e.target);
    if (!wrap || !wrap.classList.contains("copyshown")) return;
    held = wrap;
    clearTimeout(timers.get(wrap));
  }, { capture: true, passive: true });
  for (const type of ["touchend", "touchcancel"])
    document.addEventListener(type, () => {
      const wrap = held;
      held = null;
      if (wrap) hideLater(wrap, SHOW_MS);
    }, { capture: true, passive: true });
}

// a printable key typed with the caret in no box goes into the card's reply box, and the key itself
// types there: the focus moves before the key is acted on (the board's own rule, boardTypedKey).
// a field, a list or a dialog keeps its own keys (cardTabOwned)
function phoneTypedKey(e: KeyboardEvent){
  const target = e.target as HTMLElement | null;
  if (!typedKey(e) || cardTabOwned(target) || !phoneResponseCard()) return;
  chooseShown();
  els[selectedId!].ta.focus({ preventScroll: true });
}
addEventListener("keydown", e => {
  if (!dispatchCardShortcut(e, homeOpen ? homeShortcutActions : phoneShortcutActions) && !homeOpen) phoneTypedKey(e);
});
// Tab with the focus nowhere, or on a button outside the card, goes to the text box of
// the card on screen (cardTabAway), whenever nothing else is up over it: after a load, a
// tap on the answer, on bare card or on a ticket, with Home just left, and after a menu
// has shut and left the focus where it was
addEventListener("keydown", e => {
  if (e.key !== "Tab" || homeOpen || menuOut()) return;
  const shown = phoneResponseCard();
  if (shown) cardTabAway(e, shown.id, focusBoxAtEnd);
});
// releases, other keys, a lost window and a hidden page stop the response scroll
listenResponseScroll();

// ---- the search ------------------------------------------------------------------
// Command + F from a paired keyboard opens the Mac board's search bar (cardSearchBar in
// card-logic.js): the same panel and field, the same words, the cards that match in
// a group for each project, and the same keys while it is open. the row's search glass
// opens it too. it opens over the page, the card list included, and a card
// found opens as a [[title]] link opens it. a tap on the shade shuts it, on the
// shade's own click, so the tap is the shade's and presses nothing under it; a touch
// that begins on the shade or the panel pulls no drawer (the drawer pull above) and
// turns no card. it is left alone where the page's own keys are not the page's: with
// the settings out and under any cover the page raises (body.overlayup: the startup
// curtain, the sign out question, the restart, a veil, a picture opened full screen).
// in the Mac's narrow view it searches that view's project alone
{
  const shade = document.getElementById("searchshade")!;
  const bar = cardSearchBar({
    panel: document.getElementById("searchpanel")!,
    field: document.getElementById<HTMLInputElement>("searchq")!,
    list: document.getElementById("searchlist")!,
    lane: (macHost && parent.macPhoneProject) || null,
    state: () => lastState,
    free: () => !document.body.classList.contains("overlayup") && menuOut() !== settings,
    // the project list and a card's pin menu let go of the keys
    beforeOpen(){ closeProjects(); pinMenuShut(); },
    found(hit){ if (hit) openCardLink(hit.card); },
    // the keyboard's Done button blurs the field: the bar shuts by its own close. the
    // Mac's narrow view has no such keyboard, and there a blur is the window losing the
    // focus, which leaves the bar up as it leaves the Mac board's
    shutOnBlur: !macHost,
  });
  shade.addEventListener("click", () => bar.close(false));
  // the row's search glass: a tap opens the bar, as Command + F does
  const glass = document.getElementById("srchbtn")!;
  glass.addEventListener("click", () => { if (bar.isOpen()) bar.close(); else bar.open(); });
  const mark = (open: boolean) => glass.setAttribute("aria-expanded", String(open));
  new MutationObserver(() => mark(document.body.classList.contains("searchopen"))).observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

// ---- installing, and being told when a card turns to the reader's turn -------------------------
let swReg: ServiceWorkerRegistration | null = null;
let tapListening = false;
if (!macHost && "serviceWorker" in navigator){
  const identifyWorker = () => {
    const controller = navigator.serviceWorker.controller;
    if (!controller || typeof MessageChannel !== "function") return;
    const channel = new MessageChannel();
    channel.port1.onmessage = e => {
      if (e.data?.kind === "diagnostic-worker") tracePhone("worker", e.data.cache);
      channel.port1.close();
    };
    controller.postMessage({ kind: "diagnostic-worker" }, [channel.port2]);
    setTimeout(() => channel.port1.close(), 1000);
  };
  navigator.serviceWorker.register("/m-sw.js", { scope: "/m" })
    .then(reg => { swReg = reg; identifyWorker(); })
    .catch(() => {});   // plain http off localhost has no worker, and the page works without one
  navigator.serviceWorker.addEventListener("controllerchange", identifyWorker);
  // a card from a tap. when the worker is holding the tap's navigation for it, it
  // hands a port too, and is answered once the card is taken, so the navigation
  // is not loaded
  navigator.serviceWorker.addEventListener("message", e => {
    if (!e.data?.box) return;
    tapArrived(e.data.box, e.data.tap, "message");
    e.ports?.[0]?.postMessage(true);
  });
  tapListening = true;
}
// a page a notification opened by its address: the card is held in wantBox until
// the first reading is drawn, and the log is told it arrived
{
  const asked = new URLSearchParams(location.search);
  if (asked.get("box") && !addressSeen){
    tapNoteArrive(asked.get("box"), asked.get("tap"), "url");
    tapNoteResult(asked.get("box")!, asked.get("tap"));
  }
}
function keyBytes(b64url: string){
  const pad = "=".repeat((4 - b64url.length % 4) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}
// ---- speech to text ---------------------------------------------------------------
// a finger held on the reply box while the on-screen keyboard is down, or the space bar
// of a keyboard paired with the phone held while that keyboard is down, talks into the
// box (dictation.js). with the keyboard up a long press in the box is the phone's own:
// it moves the caret and offers Paste. while it listens the box's paperclip is the
// record button, and a tap on it stops the listening; the paperclip itself only
// attaches files. it is armed by the board's reading alone (speechWatch): while the
// reading says no speech to text key is kept, none of its listeners is on the page, and
// the reply box and the space bar do exactly what they did before. a hold switches the
// phone's sound to record as well as play, and every end of it puts the sound back to
// playback, the setting the box sounds play through in silent mode. a line it has for
// the person goes in the page's one-line toast (toastNote). in the Mac's window (macHost)
// the Mac's holds stay instead: the paperclip held with the mouse and the space bar, and
// the Settings line that names them is the Mac page's own
let stillBox: { el: HTMLElement; was: string | null } | null = null;
// the reply box a finger on it may hold to talk into: a card's reply box, the field itself
// and not the send square beside it, while the keyboard is down and the caret is not in
// the box. while the card's name is being typed the box is left as it is. the row of
// buttons reads it too, and keeps its fade for a tap there (dockPress)
function replyHoldBox(at: Element): DictationTarget | null {
  if (document.body.classList.contains("kb")) return null;
  const field = at.closest(".compose > textarea:not(.twin), .compose > .cffield");
  if (!field) return null;
  for (const [id, el] of Object.entries(els)) {
    if (!el.bottombar.contains(field)) continue;
    return ComposeFormat.focused(el.ta) || el.titleEl.isContentEditable ? null : { box: id, ta: el.ta };
  }
  return null;
}
const phoneDictation = typeof Dictation === "object" && Dictation ? Dictation.wire({
  platform: "phone",
  // the Mac's narrow view is this page inside the Mac's own window: its holds are the Mac app's in the
  // board's log, not the iPhone's
  device: macHost ? "app" : undefined,
  // a phone puts its own keyboard away when a keyboard is paired with it, so a space held
  // with the on-screen keyboard up is that keyboard's, which moves the caret with it
  focusedBox: () => {
    if (document.body.classList.contains("kb")) return null;
    for (const [id, el] of Object.entries(els)) if (ComposeFormat.focused(el.ta)) return { box: id, ta: el.ta };
    return null;
  },
  // the Mac's own window shows this page when it is narrow (macHost), and there the Mac's
  // holds stay as they were: the paperclip held with the mouse, and no hold on the reply
  // box, which only a finger can make. the paperclip's own press rules hold: a press that
  // comes while the last picker is still being taken down, or while the card's name is
  // being typed, stays as it is
  clipBox: macHost ? clip => {
    if (pickPhase === "closing") return null;
    for (const [id, el] of Object.entries(els))
      if (el.clip === clip) return el.titleEl.isContentEditable ? null : { box: id, ta: el.ta };
    return null;
  } : undefined,
  pressBox: macHost ? undefined : replyHoldBox,
  // while a finger holds the box, the box is kept from taking the press as its own. the
  // phone's long press in a field shows the magnifier and puts the caret there, which
  // brings the keyboard up; a field that cannot be typed in, and from which nothing can
  // be picked while it cannot (body.speechon, in the css), has neither. once the press
  // is over the field is as it was, and a caret the phone put in it all the same is
  // taken out, so the keyboard does not come up
  holdBox: macHost ? undefined : (to, on) => {
    if (on){
      const field = ComposeFormat.fieldOf(to.ta), el = field ? field.focusEl() : to.ta;
      if (el instanceof HTMLTextAreaElement){
        stillBox = { el, was: el.readOnly ? "readonly" : null };
        el.readOnly = true;
      } else {
        stillBox = { el, was: el.getAttribute("contenteditable") };
        el.setAttribute("contenteditable", "false");
      }
      return;
    }
    const held = stillBox;
    stillBox = null;
    if (!held) return;
    if (held.el instanceof HTMLTextAreaElement) held.el.readOnly = held.was === "readonly";
    else if (held.was === null) held.el.removeAttribute("contenteditable");
    else held.el.setAttribute("contenteditable", held.was);
    if (document.activeElement === held.el) letGo(held.el, "holdRelease");
  },
  recordButton: to => (els[to.box] && els[to.box].ta === to.ta ? els[to.box].clip : null),
  shown: () => shownId,
  // a line that goes with "Report to developer" carries the button after it.
  note: (to, text, report) => toastNote(text, report ? { step: "speech to text: " + report, reason: text,
                                                         error: "speech problem kind: " + report } : null),
  // the sound switch is read as the hold starts, so a speaker muted on the Mac a moment ago
  // already silences the microphone's sounds. the phone's audio is the recording's while the
  // microphone is open, and handed back once it closes (phoneAudio puts it where the page wants it:
  // "ambient", so other apps' audio, music, plays on beside the page the rest of the time, or
  // "playback" while a card's audio or video plays), and again once the off sound that took the
  // phone's audio for a moment is over (soundOver). on the phone the on sound is made first, before
  // the audio goes to recording, so the switch is read before it (beforeCue)
  beforeCue: () => soundRead(),
  beforeMic: () => {
    soundRead();
    phoneAudio.record();
  },
  afterMic: () => { phoneAudio.recorded(); },
  // a hold's microphone refused without the question, which an iPhone does to every hold of a page
  // load after its question was cancelled three times in it: the page loads itself again, once, the
  // words typed (draftSave) and the open card (selbox) kept, so the next hold asks again (Dictation's
  // wire, unasked). in the Mac's window (macHost) a refusal comes from the Mac itself, and a reload
  // brings nothing back
  reload: macHost ? undefined : still => pageReload(still),
  soundOver: () => { phoneAudio.settle(); },
  // the page reloading itself onto new files waits while a reply box listens, and the
  // typing row keeps its paperclip, the record button then, in its place
  listens: on => { replyListening(on); pageListens(on); },
  // each piece of audio posted while the person talks counts toward the active minutes
  talked: () => activityTouch(),
  // the soft sounds of the microphone turning on and off follow the board's sound switch
  muted: () => soundMuted,
  // what became of each press that may start speech to text, and each step of a listening, in the
  // input trail (developer mode only): fixed words and times, never a word heard or typed
  trail: (step, way, ms, why) => { trailPhone("talk", step, way, ms, why); },
}) : null;
function speechWatch(data: PhoneState){
  if (phoneDictation){
    phoneDictation.use(data.speech ? data.speech.provider : "");
    phoneDictation.setOn(!!data.speech);
  }
}
// the board's sound switch, the speaker on the Mac's bar that mutes its reply chime (the
// chimemuted setting): the microphone's two sounds are silent while it says so. Read from
// the board when the page starts, when the app comes back on screen and as each hold
// starts (beforeMic above); a board that does not answer leaves the last reading as it was
let soundMuted = false;
function soundRead(){
  return fetch("/settings").then(r => r.ok ? r.json() : null)
    .then((answer: SettingsAnswer | null) => { if (answer && answer.values) soundMuted = answer.values.chimemuted === "1"; }, () => {});
}
soundRead();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") soundRead(); });

// the minutes this page is in front and touched, told to the board (card-logic.js); the
// Mac's narrow window runs it too, since input inside its frame never reaches the board page
activityStart();
// ---- a sound when a card's work is done ----------------------------------------------
// A card the person asked a sound for (card-logic.js, the sound a card's finished work
// asks for) rings once, when its done note reaches them, and every reading carries it as
// the card's rang. While the app is open the phone plays it, in the Glass set's level,
// unless the speaker on the Mac's bar is muted (the chimemuted setting, read from the
// board as the sound is about to play; a board that does not answer leaves the last
// reading). The phone's browser starts a page's audio only inside a tap, and audio that
// has started once may be woken again later with no tap (WebKit, AudioContext.cpp,
// willBeginPlayback), so the audio is made inside the page's first tap, press or key,
// with a one-sample silent buffer started in that same event for older iPhones, and put
// to sleep at once. A ring wakes it with no tap, so a tap at any time since the page
// opened is enough, the one that asked for the sound included; until the audio has run
// once, a tap while a sound waits wakes it too. It sleeps the rest of the time, while a
// sound waits as well, and goes back to sleep as soon as the last sound has ended, so the
// page holds no audio open: the phone itself starts again any audio left awake the moment
// the app comes back to the front (WebKit, MediaSessionManagerInterface.cpp,
// applicationWillEnterForeground, and AudioContext.cpp, mayResumePlayback, which leaves
// alone audio the page put to sleep), and that start took the phone's audio and stopped
// the person's music as the app opened. The
// phone's audio is on "ambient" at rest: the sound follows the silent switch,
// plays beside the person's music and takes nothing from it. The Mac's narrow window
// (macHost) does nothing: the Mac board around its frame plays it
const ALERT_WAIT_MS = 2000;   // how long a sound waits for the audio to wake, as the dictation cues do
const ALERT_LINGER_MS = 200;  // after a sound ends, before the audio goes to sleep
const alertSeen: AlertSeen = { first: true, at: new Map(), clock: 0 };
let alertCtx: AudioContext | null = null;
let alertArmed = false;       // some card has a sound waiting
let alertBusyUntil = 0;       // when the sound playing now ends, in ms
let alertPending = 0;         // rings whose sound is still to be started
let alertRan = false;         // the audio has run once, so a ring wakes it with no tap
let alertRestTimer = 0;
function alertEnsure(){
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!alertCtx){
      if (!AC) return;
      alertCtx = new AC();
      try {
        const silent = alertCtx.createBuffer(1, 1, 22050), source = alertCtx.createBufferSource();
        source.buffer = silent; source.connect(alertCtx.destination); source.start(0);
      } catch (_) {}
    }
    alertWake();
  } catch (_) {}
}
// the audio wakes, and goes back to sleep at once when nothing waits for it
function alertWake(){
  const ctx = alertCtx;
  if (!ctx || ctx.state === "running") return;
  try { Promise.resolve(ctx.resume()).then(alertRest, () => {}); } catch (_) {}
}
// the audio goes to sleep once no ring is about to play and the last sound has ended
function alertRest(){
  if (alertRestTimer){ window.clearTimeout(alertRestTimer); alertRestTimer = 0; }
  const ctx = alertCtx;
  if (!ctx || ctx.state !== "running") return;
  alertRan = true;
  if (alertPending) return;
  const rest = alertBusyUntil - Date.now();
  if (rest > 0){ alertRestTimer = window.setTimeout(alertRest, rest); return; }
  try { ctx.suspend().catch(() => {}); } catch (_) {}
}
// plays at once if the audio runs, or when it wakes if that comes within 2 s; otherwise
// the sound is dropped, never held for later. What it answers settles once the sound
// has started or been dropped, so the ring is about to play until then
function alertPlay(level: AlertLevel): Promise<void> | undefined {
  const ctx = alertCtx;
  if (!ctx) return;
  const go = () => {
    try {
      const len = alertSound(ctx, ctx.currentTime + 0.03, level);
      alertBusyUntil = Date.now() + (0.03 + len) * 1000 + ALERT_LINGER_MS;
    } catch (_) {}
    alertRest();
  };
  if (ctx.state === "running"){ go(); return; }
  const asked = Date.now();
  try {
    return Promise.resolve(ctx.resume()).then(() => {
      if (ctx.state === "running" && Date.now() - asked < ALERT_WAIT_MS) go(); else alertRest();
    }).catch(() => {});
  } catch (_) {}
  return;
}
// a ring: the speaker's state is read from the board first
function alertHeard(level: AlertLevel){
  alertPending++;
  soundRead().then(() => (soundMuted ? undefined : alertPlay(level)))
    .finally(() => { alertPending--; alertRest(); });
}
if (!macHost){
  for (const type of ["pointerdown", "touchend", "keydown", "click"])
    document.addEventListener(type, () => { if (!alertCtx || (alertArmed && !alertRan)) alertEnsure(); }, true);
}
// every changed reading goes through here
function alertWatch(state: PhoneBoardRaw){
  if (macHost) return;
  const boxes = state.boxes || [];
  alertArmed = boxes.some(b => !!b.sound);
  const level = alertLoudest(alertRings(boxes, state.now, alertSeen));
  if (level) alertHeard(level);
  alertRest();
}
// Editor, Speech to text: the key the board keeps for the provider, which this phone
// never sees (Dictation.settings in dictation.js). Read from the board when the page
// starts and again when its section is opened; a key added or taken away arms or
// disarms the holds at the board's next reading, which is asked for at once. The
// choice of provider above the key's field is settingsPick's (card-logic.js), as
// the Default orchestrator section's harness, model and effort are
if (macHost) document.querySelector(".setspeech .sethelp")!.textContent =
  "Hold Space or the paperclip to talk. Audio goes from your Mac to Cartesia.";
{
  const item = typeof Dictation === "object" && Dictation ? Dictation.settings({
    input: document.getElementById<HTMLInputElement>("setspeechkey")!,
    add: document.getElementById<HTMLButtonElement>("setspeechadd")!,
    remove: document.getElementById<HTMLButtonElement>("setspeechremove")!,
    ask: askPhone,
    note: document.getElementById("setspeechnote")!,
    help: document.querySelector<HTMLElement>(".setspeech .sethelp")!,
    pick: choose => settingsPick(document.getElementById<HTMLButtonElement>("setspeechprov")!, { choose }),
    pickModel: choose => settingsPick(document.getElementById<HTMLButtonElement>("setspeechmodel")!, { choose }),
    modelRow: document.getElementById("setspeechmodelrow")!,
  }, { changed: () => { poll(); } }) : null;
  if (item){
    document.querySelector('#setpage .sp-item[data-section="editor"]')?.addEventListener("click", () => item.read());
    item.read();
  }
}
// the composer's typed formatting, the one choice this page holds that the
// board's own settings hold too. the mark writes straight through to it
{
  const format = document.getElementById<HTMLInputElement>("setformat")!;
  format.checked = ComposeFormat.enabled();
  format.addEventListener("change", () => ComposeFormat.setEnabled(format.checked));
  ComposeFormat.onChange(on => { format.checked = on; });
}
// General, the first section, holds the Mac board's General rows that mean something on a phone. Check for updates is the board's updatecheck setting, on unless it says "0", as the Mac's switch reads and
// writes it: read from the board when the page starts and again when its section is opened, and a flip goes
// straight back to the board; one the board does not take flips back. Under it the Updates row: the version
// this phone's page is, as its heading shows it (#homeversion, which the board's own page names), and the
// Check for Updates button, the Mac's row and words (updateCheckRow in card-logic.js). The Mac's button asks
// the app, which asks the board for a look at once; a phone has no app and no way to the board's own look
// (the update's routes are the Mac's), so this one asks the board's door for the phone (POST /update/check)
// and the line is made of what it answers (updateLookLine in card-logic.js)
{
  const updates = document.getElementById<HTMLInputElement>("setupdates")!;
  let asked = 0;
  const shown: (answer: SettingsAnswer | null) => void = answer => { if (answer && answer.values) updates.checked = answer.values.updatecheck !== "0"; };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  updates.addEventListener("change", () => {
    const on = updates.checked, mine = ++asked;
    fetch("/settings", { method: "POST", body: JSON.stringify({ updatecheck: on ? null : "0" }) })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(answer => { if (mine === asked) shown(answer); },
            () => { if (mine === asked) updates.checked = !on; });
  });
  const heading = document.getElementById("homeversion")!;
  const version = document.getElementById("setversion")!;
  const youAreOn = () => { const label = String(heading.textContent || "").trim(); if (label) version.textContent = label; };
  new MutationObserver(youAreOn).observe(heading, { childList: true, characterData: true, subtree: true });
  youAreOn();
  const updateNow = updateCheckRow({
    row: document.getElementById("setcheckrow")!,
    button: document.getElementById<HTMLButtonElement>("setcheck")!,
    note: document.getElementById("setchecknote")!,
    check: () => fetch("/update/check", { method: "POST", body: "" })
      .then(r => (r.ok ? r.json() : null), () => null)
      .then(answer => ({ line: updateLookLine(answer) })),
  });
  document.querySelector('#setpage .sp-item[data-section="general"]')?.addEventListener("click", () => { updateNow.reset(); read(); });
  read();
}
// whether the operator's agents put the facilitator.build co-author line on their new commits (coauthor.py of the
// operator): the board's coauthor setting, "0" when off, like the usage switch above, read from the board when the
// page starts and again when the Experimental section opens, and a flip goes straight back to the board; one the
// board does not take flips back
{
  const credit = document.getElementById<HTMLInputElement>("setcoauthor")!;
  let asked = 0;
  const shown: (answer: SettingsAnswer | null) => void = answer => { if (answer && answer.values) credit.checked = answer.values.coauthor !== "0"; };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  credit.addEventListener("change", () => {
    const on = credit.checked, mine = ++asked;
    fetch("/settings", { method: "POST", body: JSON.stringify({ coauthor: on ? null : "0" }) })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(answer => { if (mine === asked) shown(answer); },
            () => { if (mine === asked) credit.checked = !on; });
  });
  document.querySelector('#setpage .sp-item[data-section="experimental"]')?.addEventListener("click", read);
  read();
}
// the daily usage counts: the one switch here that is the board's setting and
// not this phone's, since the Mac does the sending (usage_counts.py). It is
// read from the board when the page starts and again when its section is
// opened, and a flip goes straight back to the board; one the board does not
// take flips back
{
  const usage = document.getElementById<HTMLInputElement>("setusage")!;
  let asked = 0;
  const shown: (answer: SettingsAnswer | null) => void = answer => { if (answer && answer.values) usage.checked = answer.values.usagecounts !== "0"; };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  usage.addEventListener("change", () => {
    const on = usage.checked, mine = ++asked;
    fetch("/settings", { method: "POST", body: JSON.stringify({ usagecounts: on ? null : "0" }) })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(answer => { if (mine === asked) shown(answer); },
            () => { if (mine === asked) usage.checked = !on; });
  });
  document.querySelector('#setpage .sp-item[data-section="improvements"]')?.addEventListener("click", read);
  read();
}
// the order of the cards waiting on the reader: the board's waitnewest setting,
// "1" for newest first and absent for oldest first, so the Mac and this phone
// show the same list. Like the usage switch it is read from the board when the
// page starts and again when its section is opened, and a flip goes straight
// back to the board; one the board does not take flips back. The list is drawn
// again whenever the order it was drawn in changes
{
  const wait = document.getElementById<HTMLInputElement>("setwait")!;
  let newest = false, asked = 0;
  waitNewestFirst = () => newest;
  const shown: (answer: SettingsAnswer | null) => void = answer => {
    if (!answer || !answer.values) return;
    const now = answer.values.waitnewest === "1";
    wait.checked = now;
    if (now === newest) return;
    newest = now;
    if (lastState) renderTickets(lastState);
  };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  wait.addEventListener("change", () => {
    const on = wait.checked, mine = ++asked;
    fetch("/settings", { method: "POST", body: JSON.stringify({ waitnewest: on ? "1" : null }) })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(answer => { if (mine === asked) shown(answer); },
            () => { if (mine === asked) wait.checked = !on; });
  });
  document.querySelector('#setpage .sp-item[data-section="appearance"]')?.addEventListener("click", read);
  read();
}
// the editor it is drawn with is fetched once, early, so the row is already
// wearing it by the time anybody types in it
ComposeFormat.preload();
// whether the reader's curse words are saved as [expletive]: the board's
// expletives setting, "1" for on and absent for off, since the board does the
// swap for the Mac and this phone alike (_curse_free in server.py). Like the
// usage switch it is read from the board when the page starts and again when
// its section is opened, and a flip goes straight back to the board; one the
// board does not take flips back
{
  const curses = document.getElementById<HTMLInputElement>("setcurses")!;
  let asked = 0;
  const shown: (answer: SettingsAnswer | null) => void = answer => {
    if (!answer || !answer.values) return;
    curses.checked = answer.values.expletives === "1";
    SENT_CURSES.on = curses.checked;   // what a send's bubble shows at the press (sentCurseFree)
  };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  curses.addEventListener("change", () => {
    const on = curses.checked, mine = ++asked;
    fetch("/settings", { method: "POST", body: JSON.stringify({ expletives: on ? "1" : null }) })
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(answer => { if (mine === asked) shown(answer); },
            () => { if (mine === asked) curses.checked = !on; });
  });
  document.querySelector('#setpage .sp-item[data-section="editor"]')?.addEventListener("click", read);
  read();
  // the board's word list with it, for the same, and again whenever the app
  // comes back on screen, since the switch can be flipped on the Mac meanwhile
  sentCursesRead();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sentCursesRead(); });
}
// Default orchestrator, Harness, Model and Effort: what the agents the board starts run on, for every
// project, the board's agentharness, agentmodel and agenteffort settings, values of the board's
// lists (GET /agent-models) and absent for Default (orchestratorPicks in card-logic.js), so the Mac
// and this phone show the same choice. Like the switches they are read from the board when the page
// starts and again when the section is opened, and a choice goes straight back to the board, the
// three together; one the board does not take goes back
{
  const picks = orchestratorPicks({
    harness: document.getElementById<HTMLButtonElement>("setharness")!,
    model: document.getElementById<HTMLButtonElement>("setmodel")!,
    effort: document.getElementById<HTMLButtonElement>("seteffort")!,
  }, {
    save: change => {
      const mine = ++asked;
      fetch("/settings", { method: "POST", body: JSON.stringify({
        agentharness: change.harness || null, agentmodel: change.model || null, agenteffort: change.effort || null }) })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(answer => { if (mine === asked) shown(answer); }, () => { if (mine === asked) picks.show(choices, kept); });
    },
  });
  let choices: AgentChoices | null = null, kept: OrchestratorPicks = { harness: "", model: "", effort: "" }, asked = 0;
  const keep = (values: Record<string, string>) => {
    kept = { harness: values.agentharness || "", model: values.agentmodel || "", effort: values.agenteffort || "" };
  };
  const shown: (answer: SettingsAnswer | null) => void = answer => {
    if (!answer || !answer.values) return;
    keep(answer.values);
    picks.show(choices, kept);
  };
  const read = () => {
    const mine = ++asked;
    Promise.all([fetch("/agent-models").then(r => r.ok ? r.json() : null).catch(() => null),
                 fetch("/settings").then(r => r.ok ? r.json() : null).catch(() => null)])
      .then(([list, answer]: [AgentChoices | null, SettingsAnswer | null]) => {
        if (mine !== asked) return;
        if (list && Array.isArray(list.models) && Array.isArray(list.harnesses) && list.efforts) choices = list;
        if (answer && answer.values) keep(answer.values);
        picks.show(choices, kept);
      });
  };
  document.querySelector('#setpage .sp-item[data-section="agents"]')?.addEventListener("click", read);
  read();
}
// Default orchestrator, the rows saying whether each agent is signed in (agentSignInRows in card-logic.js; GET
// /agent-sign-ins asks the operator's own check), read from the board when the page starts and again
// when the section is opened. the phone has no terminal to sign in in, so a row that is not signed in says
// to sign in from the Facilitator app on the Mac and has no button
{
  const signIns = agentSignInRows({ read: () => fetch("/agent-sign-ins").then(r => (r.ok ? r.json() : null)).catch(() => null) });
  document.querySelector('#setpage .sp-item[data-section="agents"]')?.addEventListener("click", () => { signIns.read(); });
  signIns.read();
}
// Experimental, Approved addresses: the https addresses the magic box may show though they are on a
// tailnet or a home network, the board's approvedaddresses setting (approvedAddressesField in
// card-logic.js). Read from the board when the page starts and again when Experimental is opened; an
// add or a remove goes straight to the board, and one the board does not take goes back
{
  let kept: string | null = null, asked = 0;
  const approved = approvedAddressesField({
    list: document.getElementById("setapprovedlist")!, input: document.getElementById<HTMLInputElement>("setapprovedin")!,
    add: document.getElementById<HTMLButtonElement>("setapprovedadd")!, note: document.getElementById("setapprovednote")!,
  }, {
    save: list => {
      ++asked;
      return fetch("/settings", { method: "POST", body: JSON.stringify({ approvedaddresses: list.length ? JSON.stringify(list) : null }) })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then((answer: SettingsAnswer) => { kept = answer.values.approvedaddresses || null; return true; });
    },
  });
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then((answer: SettingsAnswer | null) => {
        if (mine !== asked || !answer || !answer.values) return;
        kept = answer.values.approvedaddresses || null;
        approved.show(kept);
      }, () => {});
  };
  document.querySelector('#setpage .sp-item[data-section="experimental"]')?.addEventListener("click", read);
  read();
}
// Default orchestrator, Auto-handoff: how full a conversation's context is when the operators hand it
// off, the board's autohandoff setting (handoffField in card-logic.js), so the Mac and this
// phone show the same number. Read from the board when the page starts and again when
// its section is opened, and a number saved goes straight back to the board; one the
// board does not take goes back
{
  const handoff = handoffField(document.getElementById<HTMLInputElement>("sethandoff")!, {
    save: value => {
      const mine = ++asked;
      fetch("/settings", { method: "POST", body: JSON.stringify({ autohandoff: value }) })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(answer => { if (mine === asked) shown(answer); }, () => { if (mine === asked) handoff.show(kept); });
    },
  });
  let kept: string | null = null, asked = 0;
  const shown: (answer: SettingsAnswer | null) => void = answer => {
    if (!answer || !answer.values) return;
    kept = answer.values.autohandoff || null;
    handoff.show(kept);
  };
  const read = () => {
    const mine = ++asked;
    fetch("/settings").then(r => r.ok ? r.json() : null)
      .then(answer => { if (mine === asked) shown(answer); }, () => {});
  };
  document.querySelector('#setpage .sp-item[data-section="agents"]')?.addEventListener("click", read);
  read();
}
// the profile the Mac keeps (GET /profile): shown here and changed only on the
// Mac, where it lives. Read when the page starts and again when its section is
// opened. The picture is the one the Mac drew for it (none until the Mac has
// asked), shown and never named; the time zone is written out in plain words
{
  const shown = { name: "pfname", email: "pfemail", work: "pfwork" };
  const picture = document.getElementById("pfpic")!;
  let asked = 0;
  const read = () => {
    const mine = ++asked;
    fetch("/profile").then(r => r.ok ? r.json() : null).then(p => {
      if (mine !== asked || !p) return;
      for (const [key, id] of Object.entries(shown)) document.getElementById(id)!.textContent = p[key] || "";
      document.getElementById("pftz")!.textContent = settingsZoneWords(p.timeZone);
      const drawing = SETTINGS_PICTURES[p.picture];
      picture.innerHTML = drawing || "";
      picture.hidden = !drawing;
    }, () => {});
  };
  document.querySelector('#setpage .sp-item[data-section="profile"]')?.addEventListener("click", read);
  read();
}
// the feedback box (feedbackBox in card-logic.js, POST /feedback on the Mac
// through the phone link like this page's other settings calls). It is alive
// only while the Mac's profile holds a name and an email, which is read when the
// page starts and again when its section opens, so a profile filled in on the
// Mac wakes it without a reload. The Enter rule is the card's typing box's: Enter
// sends and Shift+Enter breaks the line, only while the on-screen keyboard is
// down, since with it up the return key makes a new line and the arrow sends
{
  const feedback = feedbackBox({ box: document.getElementById("fbbox")!, ta: document.getElementById<HTMLTextAreaElement>("fbta")!,
    send: document.getElementById<HTMLButtonElement>("fbsend")!, note: document.getElementById("fbnote")! }, {
    send: text => fetch("/feedback", { method: "POST", body: JSON.stringify({ message: text }) })
      .then(r => r.ok, () => false),
    enter: e => {
      if (e.key !== "Enter") return false;
      const now = controlShiftEnter(e);
      if ((e.shiftKey && !now) || e.altKey || bareControlEnter(e) || imeKey(e)) return false;
      return now || !document.body.classList.contains("kb");
    },
  });
  let asked = 0;
  const read = () => {
    const mine = ++asked;
    fetch("/profile").then(r => r.ok ? r.json() : null)
      .then(p => { if (mine === asked && p) feedback.setReady(!!(p.name && p.email)); }, () => {});
  };
  document.querySelector('#setpage .sp-item[data-section="improvements"]')?.addEventListener("click", read);
  read();
}
const diagnosticButton = document.getElementById<HTMLButtonElement>("savediagnostic")!;
let diagnosticRetry = false;
let developerTaps = 0, developerTapAt = -Infinity;
document.getElementById("homeversion")!.addEventListener("click", () => {
  const now = performance.now();
  developerTaps = now - developerTapAt < 1000 ? developerTaps + 1 : 1;
  developerTapAt = now;
  if (developerTaps !== 7) return;
  developerTaps = 0;
  phoneDeveloperMode = !phoneDeveloperMode;
  tracePhone("setEnabled", phoneDeveloperMode);
  trailPhone("setEnabled", phoneDeveloperMode);
  responseScrollTiming = phoneDeveloperMode ? phoneKeyboardTiming : null;
  try { localStorage.setItem(PHONE_DEVELOPER_KEY, phoneDeveloperMode ? "on" : "off"); } catch (_) {}
  document.body.classList.toggle("phone-developer-mode", phoneDeveloperMode);
  if (!phoneDeveloperMode) {
    diagnosticGeneration++;
    createDiagnostics.clear();
    resetPhoneGestureDiagnostics();
    diagnosticRetry = false;
    diagnosticButton.disabled = false;
    if (settingsView.section() === "diagnostics") {
      settingsView.show("editor");
      settingsView.reset();
    }
  }
  toastNote(phoneDeveloperMode ? "Developer mode on" : "Developer mode off");
});
async function saveDiagnostic(source = "settings"){
  if (!phoneDeveloperMode || diagnosticButton.disabled) return;
  const generation = diagnosticGeneration;
  diagnosticButton.disabled = true;
  try {
    const answer = await tracePhone("mark", source, phoneTraceState(), diagnosticRetry);
    if (generation !== diagnosticGeneration) return;
    const outcome = answer?.status || "failed";
    diagnosticRetry = outcome !== "saved" && outcome !== "saved-legacy";
  } catch (_) {
    if (generation !== diagnosticGeneration) return;
    diagnosticRetry = true;
  } finally {
    if (generation !== diagnosticGeneration) return;
    diagnosticButton.disabled = false;
  }
}
diagnosticButton.addEventListener("click", () => saveDiagnostic());
// the Notifications switch keeps choice and delivery separate. A new link turns
// the switch on only once the board accepts it; a link the board has already
// accepted stays on while it is sent again. Repairs never change an off choice.
// When a try fails the switch shows what is true, off, and a tap on it asks
// again. Its line speaks only where the phone itself cannot do it.
const notifySwitch = document.getElementById<HTMLInputElement>("notify")!;
const notifyNote = document.getElementById("notifynote")!;
const NOTIFY_CHOICE = "phoneNotifications";
const NOTIFY_ENDPOINT = "phoneNotificationEndpoint";
const NOTIFY_KNOWN = "phoneNotificationsSet";
let notifyChoice: string | null = null, notifyEndpoint = "", notifyKnown = false;
try {
  notifyChoice = localStorage.getItem(NOTIFY_CHOICE);
  notifyEndpoint = localStorage.getItem(NOTIFY_ENDPOINT) || "";
  notifyKnown = localStorage.getItem(NOTIFY_KNOWN) === "yes";
} catch (_) {}
let notifyGeneration = 0, notifyStopped = false, notifyStopping = false;
let notifyWork: Promise<void> | null = null, notifyReg: ServiceWorkerRegistration | null = null, notifyKey: ReturnType<typeof keyBytes> | null = null, notifyMissing = false;
function rememberNotifyChoice(choice: string | null){
  notifyChoice = choice;
  notifyKnown = true;
  try {
    if (choice === null) localStorage.removeItem(NOTIFY_CHOICE);
    else localStorage.setItem(NOTIFY_CHOICE, choice);
    // A sign-out must not look like an old installation on the next sign-in
    // if the browser refused to remove its subscription.
    localStorage.setItem(NOTIFY_KNOWN, "yes");
  } catch (_) {}
}
// The unchecked switch describes delivery: on only for a link the board holds.
// A null note leaves the line as it is, so turning on writes nothing that a
// quick success would then erase.
function notifyState(on: boolean, note: string | null = "", busy = false){
  notifySwitch.checked = !!on && notifyChoice === "on";
  notifySwitch.disabled = busy || notifyStopped;
  if (note !== null) notifyNote.textContent = note;
}
async function pushRegistration(){
  if (macHost || !("serviceWorker" in navigator)) return null;
  return swReg || navigator.serviceWorker.ready.catch((): null => null);
}
async function notifyRequest(url: string, body: object){
  const r = await fetch(url, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("notification request failed");
}
async function sendSubscription(sub: PushSubscription){
  await notifyRequest("/push/subscribe", sub.toJSON());
}
async function pushSubscription(){
  if (!("PushManager" in window) || !("serviceWorker" in navigator)) return null;
  const reg = swReg || await navigator.serviceWorker.getRegistration("/m");
  return (await reg?.pushManager.getSubscription()) || null;
}
async function removeNotifySubscription(sub: PushSubscription | null, endpoint = notifyEndpoint){
  // Removal from the phone is independent of whether the Mac answers.
  const addresses = new Set([sub?.endpoint, endpoint].filter(Boolean));
  const board = Promise.all([...addresses].map(address =>
    notifyRequest("/push/unsubscribe", { endpoint: address }).catch(() => false)));
  let removed = true;
  try { if (sub) removed = await sub.unsubscribe(); } catch (_) { removed = false; }
  const results = await board;
  return removed && results.every(result => result !== false);
}
function forgetNotifyEndpoint(){
  notifyEndpoint = "";
  try { localStorage.removeItem(NOTIFY_ENDPOINT); } catch (_) {}
}
// iPhone answers its prompt before its own notification settings hold the
// answer, and for that moment refuses a subscription as denied while the
// permission already reads granted. That refusal is asked again, a few times
// over about eight seconds; any other failure, or a real denial, is final.
// Null when the switch was turned off or the phone signed out meanwhile.
async function subscribeWhenAllowed(reg: ServiceWorkerRegistration, live: () => boolean){
  for (let wait = 250; ; wait *= 2) {
    try { return await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: notifyKey }); }
    catch (err) {
      if (err?.name !== "NotAllowedError" || Notification.permission !== "granted" || wait > 4000) throw err;
    }
    await new Promise(resolve => setTimeout(resolve, wait));
    if (!live()) return null;
  }
}
async function repairNotifications(mine: number, permission: Promise<NotificationPermission> | undefined, tappedSubscription: Promise<PushSubscription> | undefined, quiet: boolean){
  const live = () => mine === notifyGeneration && !notifyStopped && !notifyStopping;
  let kept = false;
  try {
    // Take ownership of a tap's subscribe result even if Off or Log Out was
    // pressed while the browser was making it, so a late link is removed.
    const tapped = tappedSubscription ? await tappedSubscription : null;
    if (!live()) { if (tapped) await removeNotifySubscription(tapped); return; }
    if (!("PushManager" in window) || !("Notification" in window)) {
      if (live()) notifyState(false, "Add this page to the home screen first, then ask again from there");
      return;
    }
    if (permission) await permission;
    if (!live()) return;
    const reg = await pushRegistration();
    if (!live()) return;
    notifyReg = reg;
    if (!reg) { notifyState(false, "Notifications need the page served over https"); return; }
    const sub = tapped || await reg.pushManager.getSubscription();
    if (!live()) {
      if (sub) await removeNotifySubscription(sub);
      return;
    }
    notifyMissing = !sub;
    // Older pages had no preference. Keep a link already enabled; permission
    // alone cannot distinguish a lost link from an intentional off tap.
    if (!notifyKnown && notifyChoice !== "on" && notifyChoice !== "off" && sub && Notification.permission === "granted")
      rememberNotifyChoice("on");
    if (notifyChoice !== "on") {
      if ((notifyChoice === "off" || notifyKnown) && (sub || notifyEndpoint)) {
        const removed = await removeNotifySubscription(sub);
        if (!live()) return;
        if (removed) forgetNotifyEndpoint();
      }
      notifyState(false);
      return;
    }
    if (Notification.permission !== "granted") {
      notifyState(false, "Notifications are wanted, but permission is off in the phone's settings.");
      return;
    }
    // A check on open, return or settings that finds the very link the board
    // last accepted leaves the switch on: that link is still delivering, and a
    // slow or unreachable Mac says nothing about it. Only a new link waits.
    kept = !!quiet && !!sub && !!notifyEndpoint && sub.endpoint === notifyEndpoint;
    if (kept) notifyState(true);
    else notifyState(false, null, true);
    let active = sub;
    if (!active) {
      if (!notifyKey) {
        const r = await fetch("/push/key", { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error("notification key unavailable");
        notifyKey = keyBytes((await r.json()).key);
      }
      if (!live()) return;
      active = await subscribeWhenAllowed(reg, live);
      if (!active) return;
    }
    if (!live()) { await removeNotifySubscription(active); return; }
    notifyMissing = false;
    await sendSubscription(active);
    if (!live()) { await removeNotifySubscription(active); return; }
    // Only this phone's known old address is removed, after the new one is
    // accepted. Other phones sharing the sign-in are left alone.
    if (notifyEndpoint && notifyEndpoint !== active.endpoint)
      await notifyRequest("/push/unsubscribe", { endpoint: notifyEndpoint });
    if (!live()) { await removeNotifySubscription(active); return; }
    notifyEndpoint = active.endpoint;
    try { localStorage.setItem(NOTIFY_ENDPOINT, notifyEndpoint); } catch (_) {}
    const held = await reg.pushManager.getSubscription();
    if (!live()) { await removeNotifySubscription(active); return; }
    notifyMissing = !held;
    if (Notification.permission !== "granted" || held?.endpoint !== active.endpoint) {
      notifyState(false);
      return;
    }
    notifyState(true);
  } catch (_) {
    // Keep even a newly created link for the next attempt. A lost HTTP answer
    // does not mean that the board failed to save it.
    if (live() && kept) notifyState(true);
    else if (live()) notifyState(false);
  }
}
function startNotifyRepair(permission: Promise<NotificationPermission> | undefined, tappedSubscription: Promise<PushSubscription> | undefined, quiet = false){
  const mine = ++notifyGeneration;
  // A check that is not a tap leaves a switch that reads on alone until it has
  // read the phone's link.
  if (!quiet || !notifySwitch.checked) notifyState(false, null, true);
  const work = repairNotifications(mine, permission, tappedSubscription, quiet);
  notifyWork = work;
  work.finally(() => { if (notifyWork === work) notifyWork = null; });
  return work;
}
function checkNotifications(){
  if (macHost || notifyStopped || notifyStopping) return Promise.resolve();
  return notifyWork || startNotifyRepair(undefined, undefined, true);
}
function askNotifications(){
  if (macHost || notifyStopped || notifyStopping || notifyWork) return notifyWork;
  rememberNotifyChoice("on");
  let permission, subscription;
  try {
    // Both browser calls stay on the tap's stack. A failed silent repair has
    // already loaded the registration and key for the next tap on the switch.
    if ("Notification" in window && Notification.permission !== "granted")
      permission = Notification.requestPermission();
    else if (notifyMissing && notifyReg && notifyKey)
      subscription = notifyReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: notifyKey });
  } catch (_) { permission = Promise.reject(new Error("notification permission refused")); }
  return startNotifyRepair(permission, subscription);
}
async function stopNotifications(forget = false){
  if (forget) notifyStopped = true;
  ++notifyGeneration;
  notifyStopping = true;
  rememberNotifyChoice(forget ? null : "off");
  notifyState(false, null, true);
  // A repair already talking to the browser or board must finish its cleanup
  // before the final removal and logout, so it cannot turn delivery back on.
  await notifyWork;
  let removed = false;
  try { removed = await removeNotifySubscription(await pushSubscription()); }
  catch (_) { await removeNotifySubscription(null); }
  if (forget || removed) forgetNotifyEndpoint();
  notifyStopping = false;
  notifyState(false);
}
notifySwitch.addEventListener("change", () => notifySwitch.checked ? askNotifications() : stopNotifications());
{
  let shown = false;
  new MutationObserver(() => {
    const was = shown;
    shown = settings.classList.contains("live");
    if (shown && !was) checkNotifications();
  }).observe(settings, { attributes: true, attributeFilter: ["class"] });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkNotifications(); });
window.addEventListener("pageshow", e => { if (e.persisted) checkNotifications(); });
checkNotifications();
// each time the app starts or comes back, the log is told what the phone holds
// for notifications: the permission, whether the worker is registered and
// whether it holds a subscription, as words and never the address. Permission
// with no subscription is its own line. It only reads; the switch is untouched.
// The worker is then asked to send the push records it has kept.
let noticeCheckedAt = 0;
async function noticeCheck(source: string){
  if (macHost) return;
  const now = Date.now();
  if (source === "return" && now - noticeCheckedAt < 10000) return;
  noticeCheckedAt = now;
  const asked = "Notification" in window ? Notification.permission : "unsupported";
  const perm = ["granted", "denied", "default"].includes(asked) ? asked : "unsupported";
  let reg = null, sub = "no";
  try {
    if ("serviceWorker" in navigator){
      reg = swReg || (await navigator.serviceWorker.getRegistration("/m")) || null;
      if (reg && "PushManager" in window) sub = (await reg.pushManager.getSubscription()) ? "yes" : "no";
    }
  } catch (_) { sub = "error"; }
  try {
    window.reportNotice?.({ kind: "notifycheck", source, perm, reg: !!reg, sub });
    if (perm === "granted" && sub === "no") window.reportNotice?.({ kind: "notifylost", source, reg: !!reg });
    (navigator.serviceWorker?.controller || reg?.active)?.postMessage({ kind: "push-log-flush" });
  } catch (_) {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) noticeCheck("return"); });
window.addEventListener("pageshow", e => { if (e.persisted) noticeCheck("return"); });
noticeCheck("start");

if (macHost) {
  const view = parent.MacPhoneView!;
  let composing = false;
  document.addEventListener("compositionstart", () => { composing = true; }, true);
  document.addEventListener("compositionend", () => { composing = false; macHost.refresh(); }, true);
  const adapter: PhoneViewAdapter = {
    capture: () => ({ project: activeProject, id: selectedId, browsing, home: homeOpen,
      rev: lastState?.rev, view: curView(), lastSel: { ...lastSel },
      drafts: view.readDrafts(els, shelf) }),
    ready: state => !!lastState &&
      (!(Number.isFinite(state.rev) && Number.isFinite(lastState.rev)) || lastState.rev >= state.rev!),
    busy: () => composing || !!pendingFocus || !!autoNext || ops.length > 0 ||
      !!document.querySelector('.title[contenteditable="true"]') ||
      Object.values(els).some(el => el.trayHold || el.trayItems.some(it => it.state !== "done")),
    prepare() {
      // The Mac composer already represents attachments as upload URLs. Keep
      // the same uploaded files; never upload twice or drop a failed square.
      for (const el of Object.values(els)) {
        if (!el.trayItems.length) continue;
        const was = el.ta.value, start = el.ta.selectionStart, end = el.ta.selectionEnd;
        const text = trayMessage(el, was), offset = text.length - was.length;
        el.ta.value = text;
        el.ta.setSelectionRange(start + offset, end + offset, el.ta.selectionDirection);
        trayTake(el); el.tick();
        // the kept draft as the board will hold it: the files are words now
        draftSave(draftCardOf(el));
      }
    },
    restore(state) {
      Object.assign(lastSel, state.lastSel);
      const locked = parent.macPhoneProject;
      if (validProjects.has(state.project) && (!locked || state.project === locked)) activeProject = state.project!;
      localStorage.setItem("activeproj", activeProject);
      setTicketViewOf(activeProject, state.view);
      // Shelf also holds empty drafts: an empty source must clear words that
      // the hidden destination kept from an earlier visit.
      for (const [id, saved] of Object.entries(state.drafts)) {
        if (els[id]) view.writeDraft(els[id], saved);
        else shelf[id] = { ...saved, top: saved.replyTop || 0 };
      }
      setHome(state.home);
      if (state.id && lastState!.boxes.some(b => b.id === state.id && b.project === activeProject)) {
        select(state.id, { browse: true }); setBrowsing(state.browsing);
      } else deselect();
      apply(lastState!);
    },
    focus(state) {
      if (!state.home && state.id && state.drafts[state.id]?.focus) els[state.id]?.ta.focus({ preventScroll: true });
    },
  };
  macHost.connect(window, adapter);
  // a page reloading itself onto new code (restartCover) says so, and the view stays up
  addEventListener("pagehide", () => macHost.lost(window, restart.reloading()));
}

// ---- pinning a ticket: the list listens for the press (pinMenuOpen, above) ---------------------
{
  const list = document.getElementById("tiklist");
  // the lift of the finger that opened the menu ends in a click on the ticket: taken, so it
  // neither opens the card nor shuts the list. a phone that sends no click after a long press
  // leaves the next one to be a press on the menu itself, which is the reader's and goes through
  const swallow = () => {
    const take = (e: Event) => {
      if ((e.target as Element | null)?.closest?.(".pinlayer .pinmenu")) return;
      e.preventDefault(); e.stopPropagation();
    };
    document.addEventListener("click", take, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", take, true), 700);
  };
  list?.addEventListener<"touchstart", Targeted<TouchEvent, MaybeElement>>("touchstart", e => {
    pinPressEnd();
    if (e.touches.length !== 1) return;
    const row = pinRowAt(e.target);
    if (!row) return;
    const t = e.touches[0], x = t.clientX, y = t.clientY;
    pinPress = { id: row.dataset.id!, x, y, timer: setTimeout(() => {
      pinPress = null;
      // a finger already pulling the list shut is no long press; one held still is the menu's
      // from here, and moved after this it no longer pulls the list shut
      if (document.body.classList.contains("menudrag")) return;
      cancelMenuDrag(tickets);
      swallow();
      pinMenuOpen(row);
      // a pinned ticket of the strip: the same finger, still down, that slides up or down takes it up
      // (below), as the lift of a long press does in the apps the rows are drawn after
      const mine = pinSortRow(row);
      if (mine){ pinArm = { row: mine, y }; pinSortArmed = true; }
    }, PIN_PRESS_MS) };
  }, { passive: true });
  // the drag of a pinned ticket: the finger that held it until the menu came and then slides. The menu
  // goes, the ticket follows the finger (the shared drag, pinSortBegin) and the others step aside. The
  // moves of that finger are the drag's, so the list under it is not scrolled (not passive)
  list?.addEventListener("touchmove", e => {
    const t = e.touches[0];
    if (pinPress && t && Math.hypot(t.clientX - pinPress.x, t.clientY - pinPress.y) > PIN_SLOP) pinPressEnd();
    if (!t || e.touches.length !== 1) return;
    if (pinArm && !pinDragging){
      if (Math.abs(t.clientY - pinArm.y) <= PIN_SLOP){ if (e.cancelable) e.preventDefault(); return; }
      const row = pinArm.row, y = pinArm.y;
      pinArm = null;
      if (row.isConnected && pinSortBegin(row, y)){
        pinMenuShut();
        pinDragging = true;
      }
      pinSortArmed = false;
      pinSortRelease();
    }
    if (pinDragging){
      if (e.cancelable) e.preventDefault();
      pinSortMove(t.clientY);
    }
  }, { passive: false });
  for (const type of ["touchend", "touchcancel"]) list?.addEventListener(type, e => {
    pinPressEnd();
    pinArm = null;
    pinSortArmed = false;
    if (!pinDragging){ pinSortRelease(); return; }
    pinDragging = false;
    pinSortEnd(e.type === "touchend");
    // the click the lift may end in opens nothing
    swallow();
  }, { passive: true });
  // the same drag with a mouse or a trackpad, as the Mac's board has it (5-board.ts): the Mac app's narrow view
  // is this page and is driven by a pointer, which sends no touch. A press on a pinned ticket of the strip that
  // moves 4 px takes it up; a still click opens the card as ever and a press on the pin still unpins
  {
    let press: { row: HTMLElement; x: number; y: number } | null = null;
    let taken = false;   // a drag just ended: the click it makes is no press on a ticket
    addEventListener("pointerdown", () => { taken = false; }, true);
    list?.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
      press = null;
      if (e.button !== 0 || e.pointerType !== "mouse" || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || pinSort) return;
      const row = pinSortRow(e.target);
      if (!row || pinTapRow(e.clientX, e.clientY) || e.target.closest?.("input, textarea, button, a, [contenteditable]")) return;
      press = { row, x: e.clientX, y: e.clientY };
    });
    addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      if (pinSort){ pinSortMove(e.clientY); return; }
      if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) < PIN_SORT_SLOP) return;
      const p = press;
      press = null;
      if (!p.row.isConnected || !pinSortBegin(p.row, p.y)) return;
      taken = true;
      getSelection()?.removeAllRanges();
      pinSortMove(e.clientY);
    });
    addEventListener("pointerup", e => { if (e.pointerType !== "mouse") return; press = null; pinSortEnd(true); });
    addEventListener("pointercancel", e => { if (e.pointerType !== "mouse") return; press = null; pinSortEnd(false); });
    addEventListener("blur", () => { press = null; if (!pinDragging) pinSortEnd(false); });
    addEventListener("keydown", e => {
      if (e.key !== "Escape" || !pinSort || pinDragging) return;
      e.preventDefault(); e.stopPropagation();
      pinSortEnd(false);
    }, true);
    addEventListener("selectstart", e => { if (pinSort && !pinDragging) e.preventDefault(); });
    addEventListener("click", e => {
      if (!taken) return;
      taken = false;
      e.preventDefault(); e.stopPropagation();
    }, true);
  }
  // a phone's long press is no contextmenu on every browser, and where it is (Android, a
  // desktop browser's right click) it opens the same menu, and the browser's own stays shut
  list?.addEventListener("contextmenu", e => {
    const row = pinRowAt(e.target);
    if (!row) return;
    e.preventDefault();
    pinPressEnd();
    if (!pinMenu) pinMenuOpen(row);
  });
  // a tap on the pin of a pinned ticket unpins its card, whichever section the list is on, and opens nothing: the
  // click is taken before the row's own, as the Mac's is (5-board.ts). a tap anywhere else on the ticket opens
  // the card as it did, and a tap on the paper beside an unpinned ticket does nothing
  list?.addEventListener("click", e => {
    if (e.button !== 0) return;
    const row = pinTapRow(e.clientX, e.clientY);
    if (!row) return;
    e.stopPropagation(); e.preventDefault();
    pinMenuShut();
    togglePin(row.dataset.id!);
  }, true);
  addEventListener("keydown", e => {
    if (e.key !== "Escape" || !pinMenu) return;
    e.preventDefault(); e.stopPropagation();
    pinMenuShut();
  }, true);
}

// ---- the board's live line ------------------------------------------------------
// The board rings each page that listens whenever it changes (board-line.js
// says how). A ring reads at once (schedulePoll, which waits out a card's
// motion or a finger on the list, and reads nothing while the app is put
// away), and while the line is down the readings go back to the 1.2 s timer
// (pollTimed). The phone holds its line in this page and not in the shared
// worker the Mac's windows share, which is there so that several windows hold
// one connection; the phone is one page. The Mac's narrow view hears the
// board's line through the board around it (macHost.listen) and holds none.
{
  const page: BoardLinePage = {
    held: () => lastRev,
    read: () => schedulePoll(0),
    up: () => {},
    down: () => { if (!pollRun) schedulePoll(pollGap); },
  };
  if (macHost) pollRings = typeof macHost.listen === "function" ? macHost.listen(window, page) : null;
  else if (typeof BoardLine === "object") pollRings = BoardLine.connect({ ...page, own: true });
}

// a reading that brings no new revision draws no list (readBoard), and the ages
// in the list move with the clock alone, so while the page is on screen the
// list is drawn again from the reading held every LIST_TICK_MS, except while a
// finger or a run moves the list or a card, when the next tick draws it
const LIST_TICK_MS = 30000;
setInterval(() => {
  if (document.hidden || window.macPhoneInactive || !lastState || listMoving() || cardsMoving()) return;
  renderTickets(lastState);
}, LIST_TICK_MS);

// a card made by hand and left with no title and nothing in its box is removed
// (handMadeMoved, card-logic.js). the card on screen is not left, nor is one just made
// and not yet drawn; none is on screen while the home page covers it. a card of another
// project is not on screen however it came to be selected: one that lands after the
// reader has moved to another project (a request kept and sent again later) is gone as
// it lands. the phone also counts what the others cannot see: a send not yet confirmed,
// a send waiting for the last spoken words (Dictation.wire's held), which the Mac's page
// counts too, and the words a card taken down left on the shelf. the app put in the
// background (another app, a locked screen) leaves nothing: the reader may be copying
// something and coming back, so the card is judged when they next move off it
handMadeView = {
  shown: () => {
    const on: string[] = [];
    if (homeOpen) return on;
    const here = (id: string) => { const b = lastState?.boxes.find(x => x.id === id); return !b || b.project === activeProject; };
    if (shownId && here(shownId)) on.push(shownId);
    if (pendingFocus && here(pendingFocus)) on.push(pendingFocus);
    return on;
  },
  more: id => localSends(id).length > 0 || !!(phoneDictation && phoneDictation.held(id)) ||
    !!(shelf[id] && shelf[id].value.trim()),
};
addEventListener("pagehide", e => { if (!e.persisted) handMadeMoved(true); });
