
// what this page throws, what it fails to fetch and what it fails to draw goes
// to the board's own log; without it a failure leaves nothing behind at all
if (typeof startReporter === "function") startReporter("board");
// the marker a freeze report carries; it goes nowhere if the reporter is absent
if (typeof noteDoing !== "function") window.noteDoing = () => {};
// the board's own settings: box places, sizes and hides, the background
// colour, the outline's width and the rest the reader arranges, kept beside
// the board by board-settings.js so every address the board is opened at
// shows the same board. It reads and writes the way localStorage does; a page
// served without that file goes on with this browser's own storage
const settingsStore = globalThis.boardSettings || localStorage;
// the size of the words (Settings, Appearance, Text size): this Mac's own, kept
// in this browser's storage and not the board's settings, and worn from the
// page's first lines so no card is drawn at one size and then another
textSizeStart(document.getElementById<HTMLElement>("settextsize"));
const SECTIONS = [["toolmeta", "Tool meta"], ["triagemeta", "Triage meta"],
                  ["now", "Now"], ["done", "Done"], ["later", "Later"]];
// the two meta sections: the tool's own lane on top, the active project lane
// below. the project section's lane is whichever tab is open, so no project id
// is written here and a fresh board with only the tool lane shows just it
const METAS = ["toolmeta", "triagemeta"];
function metaProjectOf(key: string){
  return key === "toolmeta" ? "facilitator" : (activeProject !== "facilitator" ? activeProject : null);
}
const NAME: Record<string, string> = { facilitator: "facilitator agent" };
const laneName: (lane: string) => string = lane => NAME[lane] || (lane + " agent");   // project lanes name themselves
/* the dormant worktree selector's mark: a branch fork drawn in stroke only,
   so it takes the name's own muted ink through currentColor
const WT_ICON = '<svg class="wt" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="3" x2="6" y2="15"></line><circle cx="18" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><path d="M18 9a9 9 0 0 1-9 9"></path></svg>';
*/
// the new-card plus's mark: two runs crossing at the middle of a 24 box, drawn
// at the same 17px, the same 1.9 stroke, the same round caps and the same
// currentColor the rest of the card's stroke work uses, so no new size and no
// new colour enter. 14 units of the 24, which leaves the mark clear ground
const PLUS_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"></path></svg>';
// the attach button's mark: Feather's paperclip (MIT), its path as published,
// drawn at the plus's 17px, 1.9 stroke, round caps and currentColor
const CLIP_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>';
// the send arrow, the chat panel's own path drawn at 14px in the square's black
const SEND_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M7 11.5V3.5M3.6 6.9 7 3.5l3.4 3.4" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const els: CardEls = {};       // box id -> {box, reply, meta, ta, send, toc, sec}
const secEls: Record<string, BoardSectionEls> = {}, tocGroups: Record<string, HTMLElement> = {};
let lastState: BoardReading | null = null;

// focus mode: one discussion fills the page. Cards form a grid: each project
// (lane) is a row, its conversations the columns; arrows walk it, the left
// bar jumps anywhere directly.
const FOCUS = document.body.classList.contains("focus");
// developer mode belongs to this browser, not the board's shared settings, the
// way the phone's belongs to the phone (m.html): seven quick clicks on the
// home page's version turn it on or off (the listener by homeversion below)
const MAC_DEVELOPER_KEY = "macDeveloperMode";
let macDeveloperMode = false;
try { macDeveloperMode = localStorage.getItem(MAC_DEVELOPER_KEY) === "on"; } catch (_) {}
document.body.classList.toggle("mac-developer-mode", macDeveloperMode);
let selectedId: BoardCardId | null = localStorage.getItem("selbox") || null;
let shownId: string | null = null;   // the card the page is actually showing, so a selection
                      // that changed without a click can be noticed
let browsing = false; // the card on screen is only browsed to, not selected: see setBrowsing
const lastSel: Record<string, string> = keptLastCards();   // lane -> the card you were on when you left its row, kept across loads

// project tabs: one lane shown at a time; ?project=LANE locks a pulled-out
// window to that project alone
const LOCKED = new URLSearchParams(location.search).get("project");
let activeProject: string | null = LOCKED || localStorage.getItem("activeproj") || "facilitator";
let projectReady = false;
let projectRefused = false;
let knownProjectIds = new Set<string>();
let validActiveProjectIds = new Set<string>();
if (LOCKED) document.body.classList.add("locked");

// the onboarding: a board with no complete profile (GET /profile in server.py)
// has had nobody's first run on it yet. the server says so in front of
// board-settings.js (BOARD_ONBOARDING), and the onboarding (/onboarding,
// onboarding.html) is laid over the whole window before anything here can be
// used. it stands in a frame of its own, so its cards keep their own state and
// keys, and the board under it loads as it always does but takes no focus,
// pointer or key (inert). its closing card saves the profile; the startup
// globe then comes over it, the frame goes and the board shows its home page
// under the globe, which fades into it (leaveOnboarding). opened as the page
// loads, it comes in from the startup globe (introBegin).
// whether it is needed is asked twice over: by that flag as the page loads, so
// a board that needs it never shows itself first, and by every reading of
// /state (onboarding: true, onboardingWatch below). the flag alone is read
// once, so a page already open when the profile went missing, a window left
// open across facilitator restart above all, would never put it up; the
// reading puts it up there within a second, with no reload. once the profile
// is saved, here or in another window, the readings stop saying so and a frame
// still up takes itself away
// (saved: the frame has saved the profile before its last card, so that card's
// bug can send feedback; the readings then stop asking for the onboarding while
// its cards are still being read, and only its done message ends it)
const onboard: BoardOnboard = { frame: null, away: null, failed: false, leaving: 0, ended: 0, saved: false };
if (globalThis.BOARD_ONBOARDING) openOnboarding();
function openOnboarding(){
  if (onboard.frame || onboard.failed) return;
  const frame = document.createElement("iframe");
  frame.id = "onboard";
  frame.title = "Welcome to Facilitator";
  frame.src = "/onboarding";
  // beside the body rather than in it, so the whole board can be inert while
  // the frame stays live
  document.documentElement.appendChild(frame);
  document.body.inert = true;
  onboard.frame = frame;
  // the frame's window, kept: its done message must still be known as its own
  const source = frame.contentWindow;
  const away = onboard.away = () => {
    if (onboard.frame !== frame) return;
    onboard.frame = onboard.away = null;
    clearTimeout(onboard.leaving);
    onboard.leaving = 0;
    onboard.saved = false;
    onboard.ended = Date.now();
    document.body.inert = false;
    frame.classList.add("gone");
    frame.addEventListener("transitionend", () => frame.remove(), { once: true });
    setTimeout(() => frame.remove(), 400);   // reduced motion has no transition to end
  };
  // a frame that did not get the onboarding (a server without the page, say)
  // is taken away rather than left over the board as a wall, and not put up
  // again by this page
  frame.addEventListener("load", () => {
    if (!frame.contentDocument?.getElementById("obstage")){ onboard.failed = true; away(); }
    else frame.contentWindow!.focus();
  });
  addEventListener("message", function done(e){
    if (e.source === source && e.origin === location.origin && e.data?.onboarding === "saved"){
      onboard.saved = true;
      clearTimeout(onboard.leaving);
      onboard.leaving = 0;
      return;
    }
    if (e.source !== source || e.origin !== location.origin || e.data?.onboarding !== "done") return;
    removeEventListener("message", done);
    // the run ends on the home page, as the house opens it; the sample project
    // it made stays on the board unopened. the startup globe comes over the
    // last card first, and the frame goes and home opens under it
    leaveOnboarding(() => {
      if (FOCUS && !LOCKED && !homeOpen) setHome(true);
      away();
    });
  });
}
// every reading of the board: the onboarding up while the board says it is
// needed, and taken away two seconds after it stops saying so, which leaves
// this window's own closing card the time to say it is done. a
// reading asked before the onboarding last ended here is older than the save
// and is not believed
function onboardingWatch(state: BoardReading){
  if (state.onboarding){
    if (onboard.ended && !(state.fetchedAt! > onboard.ended)) return;
    clearTimeout(onboard.leaving);
    onboard.leaving = 0;
    openOnboarding();
  } else if (onboard.frame && !onboard.leaving && !onboard.saved){
    onboard.leaving = setTimeout(() => onboard.away?.(), 2000);
  }
}

function showProjectRefusal(message: string){
  projectReady = false;
  projectRefused = true;
  let notice = document.getElementById("project-refused");
  if (!notice){
    notice = document.createElement("div");
    notice.id = "project-refused";
    notice.style.cssText = "position:fixed;inset:0;z-index:100000;display:grid;place-items:center;" +
      "padding:40px;background:#f4f0e8;color:#28231d;font:600 18px ui-monospace,monospace;text-align:center";
    document.body.appendChild(notice);
  }
  notice.textContent = message;
}
function clearProjectRefusal(){
  projectRefused = false;
  document.getElementById("project-refused")?.remove();
}
function validateActiveProject(state: BoardReading){
  knownProjectIds = new Set<string>(Object.keys(state.pwds || {}));
  // the onboarding's sample project is never opened (sampleLane in card-logic.js)
  validActiveProjectIds = new Set([...knownProjectIds].filter(project => project !== "qchat" && !sampleLane(state, project)));
  if (LOCKED){
    if (!validActiveProjectIds.has(LOCKED)){
      showProjectRefusal('Project "' + LOCKED + '" is not available.');
      return false;
    }
    activeProject = LOCKED;
  } else if (activeProject !== DRAFT || !draft){
    if (!validActiveProjectIds.has(activeProject)){
      // the sample project an older onboarding left open gives way to home,
      // where the onboarding ends now
      if (sampleLane(state, activeProject)) sampleLeft = true;
      try { localStorage.removeItem("activeproj"); } catch (err) {}
      activeProject = validActiveProjectIds.has("facilitator")
        ? "facilitator" : ([...validActiveProjectIds][0] || null);
    }
    if (!activeProject){
      showProjectRefusal("The server returned no project to open.");
      return false;
    }
  }
  const first = !projectReady;
  projectReady = true;
  clearProjectRefusal();
  if (first){
    // a board that opens on a project, as the last visit left it, asks the same
    // question; on no it goes to the home page
    if (!LOCKED && activeProject && !localStorage.getItem(HOME_KEY)) trustHold(state, activeProject, () => {}, () => setHome(true), { kind: "panel", back: projPill });
    migrateLegacyVisibility();
    migratePlayerVisibility();
    applySavedLayout();
  }
  return true;
}
for (const type of ["click", "pointerdown", "keydown", "submit"]){
  addEventListener(type, event => {
    if (!projectRefused) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}


// ---- the page note -------------------------------------------------------------
// when the page's own Chrome process ends, the window goes white and the page
// hears nothing: no pagehide, and what the reporter holds for page hide goes with
// it. so the page keeps one small note in this window's sessionStorage, which
// belongs to the tab rather than to the process and so outlives it. it is written
// when the page starts and once a minute after: when the page started, the card
// open, whether the page was on screen, its JS heap in MB at the last five writes
// and the most it has been, how late its own timer ran, when the last key was
// pressed, where the last error was thrown and the page's version. a normal close
// (pagehide) takes the note away, and a page back from the back/forward cache
// writes it again. a page that starts and finds a note still there follows a page
// that ended without closing, and sends what the note held to the board's log at
// once, as one line. a key press costs one time in memory: what was typed, card
// text and messages are never read.
// the last five key presses also keep their work steps (pageStep): each step's
// name, when it started and when it ended, in ms after the key. a step is written
// to the note as it starts, so a page that ends inside one leaves it with no end.
// beside them the note holds the composer's text length (a number, never its
// text), the page's element and iframe counts and the heap. no key's letter is kept
const PAGE_NOTE_KEY = "facilitator-page-note", PAGE_NOTE_EVERY = 60000, PAGE_NOTE_HEAPS = 5;
const pageNoteStarted = Date.now();
const pageNoteVersion = String(document.getElementById("npversion")?.textContent || "")
  .replace(/[^A-Za-z0-9.-]/g, "").slice(0, 20);
const pageNoteHeaps: number[] = [];
let pageNoteTimer = 0, pageNoteKey = 0, pageNotePeak = 0;
const PAGE_NOTE_KEYS = 5;
const pageNoteKeys: PageNoteKey[] = [];
let pageNoteLast: PageNote | null = null, pageNoteLen = -1, pageNoteCounts = { els: 0, frames: 0, at: 0 };
function pageNoteNewKey(){
  const rec = { t: Date.now(), s: [] };
  pageNoteKeys.push(rec);
  if (pageNoteKeys.length > PAGE_NOTE_KEYS) pageNoteKeys.shift();
  return rec;
}
// the counts walk the document, so a key press asks for them at most every ten seconds
function pageNoteCount(force: boolean){
  const now = Date.now();
  if (force || now - pageNoteCounts.at > 10000){
    try {
      pageNoteCounts = { els: document.getElementsByTagName("*").length,
        frames: document.getElementsByTagName("iframe").length, at: now };
    } catch (_) {}
  }
  return pageNoteCounts;
}
// the length of the text in the field being typed in; the text itself is not read
function pageNoteField(){
  try {
    const el = document.activeElement as HTMLInputElement | null;
    return el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT") && typeof el.value === "string"
      ? el.value.length : -1;
  } catch (_) { return -1; }
}
// the one place the note is written
function pageNoteStore(note: PageNote){ sessionStorage.setItem(PAGE_NOTE_KEY, JSON.stringify(note)); }
// the note as last written, with only the key trail brought up to date
function pageNoteKeySave(){
  try {
    if (!pageNoteLast) { pageNoteWrite(); return; }
    pageNoteLast.keys = pageNoteKeys.map(k => [k.t, k.s]);
    pageNoteLast.len = pageNoteLen;
    pageNoteLast.at = Date.now();
    pageNoteStore(pageNoteLast);
  } catch (_) {}
}
// runs one piece of work a key press sets going, and notes when it started and
// ended. what fn returns and throws passes through
function pageStep<T>(name: string, fn: () => T): T{
  let step: PageNoteStep | null = null, rec: PageNoteKey | null | undefined = null;
  try {
    const t = Date.now();
    rec = pageNoteKeys[pageNoteKeys.length - 1];
    if (!rec || t - rec.t > 2000) rec = pageNoteNewKey();
    if (rec.s.length < 12) { step = [name, t - rec.t, -1]; rec.s.push(step); pageNoteKeySave(); }
  } catch (_) {}
  try { return fn(); }
  finally { if (step){ step[2] = Date.now() - rec!.t; pageNoteKeySave(); } }
}
document.addEventListener("keydown", () => {
  pageNoteKey = Date.now();
  pageNoteLen = pageNoteField();
  pageNoteNewKey();
  pageNoteCount(false);
}, { capture: true, passive: true });
// the JS heap in MB. Chrome alone has it; -1 elsewhere (the Tauri app's WebKit)
function pageNoteHeap(){
  try { return performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1; }
  catch (_) { return -1; }
}
function pageNoteWrite(){
  try {
    const heap = pageNoteHeap();
    if (heap >= 0){
      pageNoteHeaps.push(heap);
      if (pageNoteHeaps.length > PAGE_NOTE_HEAPS) pageNoteHeaps.shift();
      if (heap > pageNotePeak) pageNotePeak = heap;
    }
    const who = typeof reportWho === "function" ? reportWho() : { window: "", doing: "" };
    const pulse = typeof reportPulse === "function" ? reportPulse() : { late: 0, lateMax: 0, error: null };
    const note: PageNote = { win: who.window, start: pageNoteStarted, at: Date.now(),
      box: typeof selectedId === "string" ? selectedId : "", doing: who.doing, shown: !document.hidden,
      heaps: pageNoteHeaps, peak: pageNotePeak, late: pulse.late, lateMax: pulse.lateMax,
      version: pageNoteVersion };
    if (pageNoteKey) note.key = pageNoteKey;
    const counts = pageNoteCount(true);
    note.els = counts.els; note.frames = counts.frames; note.len = pageNoteLen;
    note.keys = pageNoteKeys.map(k => [k.t, k.s]);
    pageNoteLast = note;
    if (pulse.error) note.err = { file: pulse.error.file, line: pulse.error.line, at: pulse.error.at };
    pageNoteStore(note);
  } catch (_) {}
}
function pageNoteStart(){
  if (pageNoteTimer) return;
  pageNoteWrite();
  pageNoteTimer = setInterval(pageNoteWrite, PAGE_NOTE_EVERY);
}
function pageNoteStop(){
  clearInterval(pageNoteTimer);
  pageNoteTimer = 0;
  try { sessionStorage.removeItem(PAGE_NOTE_KEY); } catch (_) {}
}
// a stretch of time in words: "5 h 58 min", "3 min 20 s", "52 s"
function pageNoteSpan(ms: number){
  const s = Math.max(0, Math.round(ms / 1000));
  if (s >= 3600) return Math.floor(s / 3600) + " h " + Math.floor(s % 3600 / 60) + " min";
  if (s >= 60) return Math.floor(s / 60) + " min " + (s % 60) + " s";
  return s + " s";
}
function pageNoteFind(){
  let found = null;
  try { found = JSON.parse(sessionStorage.getItem(PAGE_NOTE_KEY) || "null"); } catch (_) {}
  // this load's own note is no news
  if (found && typeof reportWho === "function" && found.win === reportWho().window) return;
  try { sessionStorage.removeItem(PAGE_NOTE_KEY); } catch (_) { return; }
  if (!found || typeof found.at !== "number" || typeof found.start !== "number") return;
  try {
    const whole: (n: unknown) => number | null = n => (typeof n === "number" && isFinite(n) ? Math.round(n) : null);
    const said = (n: unknown, unit: string) => (whole(n) === null ? "unknown" : whole(n) + " " + unit);
    const before: (at: number) => string = at => (whole(at) === null ? "" : " " + pageNoteSpan(found.at - at) + " before the last note");
    const time: (at: number) => string = at => new Date(at).toISOString().replace(/\.\d+Z$/, "Z");
    const ago = Math.max(0, Date.now() - found.at);
    const box = String(found.box || "").slice(0, 64);
    const heaps = (Array.isArray(found.heaps) ? found.heaps as unknown[] : []).map(whole).filter(n => n !== null);
    const nav = String(performance.getEntriesByType?.("navigation")?.[0]?.type || "unknown").replace(/_/g, " ");
    const err = found.err && typeof found.err === "object" ? found.err : null;
    const parts = [
      "the page stopped without closing: window " + found.win + " (" + (found.version || "unknown version") + "), open "
        + pageNoteSpan(found.at - found.start) + (box ? ", card " + box : "")
        + ", " + (found.shown ? "on screen" : "hidden"),
      "last note " + time(found.at) + ", " + pageNoteSpan(ago) + " before this load",
      heaps.length ? "JS heap MB at the last " + (heaps.length > 1 ? heaps.length + " notes " : "note ")
        + heaps.join(", ") + ", at most " + said(found.peak, "MB") : "JS heap not readable",
      "timer " + said(found.late, "ms") + " late, " + said(found.lateMax, "ms") + " at worst in the last minute",
      whole(found.key) ? "last key" + before(found.key) : "no key pressed",
      "this load: " + nav + (document.wasDiscarded ? ", discarded by Chrome" : ", not discarded"),
      err ? "last error at " + (String(err.file || "").slice(0, 40) || "unknown") + ":" + (whole(err.line) || 0) + (before(err.at) && "," + before(err.at))
        : "no error",
    ];
    // only the plain characters the board's log keeps; any other drops the line's words
    const message = parts.join("; ").replace(/[^A-Za-z0-9 ,.:;()\/-]/g, "").slice(0, 500);
    // an error, so it reaches the board's log at every log level; late is the
    // time from the last note to this page's start, as the phone's note has it
    const report = { kind: "error", message, file: "", line: 0, box, late: ago,
      doing: String(found.doing || "idle").slice(0, 40), count: 1 };
    // at once, not at the next hide: this page may end the same way
    if (typeof reportNotice === "function") reportNotice(report);
    else if (typeof reportProblem === "function") reportProblem("error", new Error(message), report);
    // the last key presses' steps, as a line of their own: this one is cut at 500
    // characters, so the newest keys are kept and the oldest dropped. times are the
    // key's clock time in UTC, then each step as start-end in ms after the key,
    // "open" for one that had not ended when the note was last written
    const keys = Array.isArray(found.keys) ? found.keys : [];
    const clock: (at: number) => string = at => new Date(at).toISOString().slice(11, 23);
    const head = "the page last keys: composer " + said(found.len >= 0 ? found.len : null, "chars") + ", "
      + said(found.els, "elements") + ", " + said(found.frames, "iframes") + ", heap "
      + (heaps.length ? heaps[heaps.length - 1] + " MB" : "unknown");
    const lines = [];
    for (const k of keys.slice(-5).reverse()){
      if (!Array.isArray(k) || whole(k[0]) === null || !Array.isArray(k[1])) continue;
      const steps = k[1].slice(0, 12).map(st => Array.isArray(st)
        ? String(st[0] || "").replace(/[^A-Za-z]/g, "").slice(0, 16) + " " + (whole(st[1]) ?? 0) + "-"
          + (whole(st[2]) !== null && st[2] >= 0 ? whole(st[2]) : "open") : "").filter(Boolean);
      lines.unshift("key " + clock(k[0]) + (steps.length ? ": " + steps.join(", ") : ": no steps"));
      if ((head + "; " + lines.join("; ")).length > 470) { lines.shift(); break; }
    }
    const trail = (head + (lines.length ? "; " + lines.join("; ") : "; no keys noted"))
      .replace(/[^A-Za-z0-9 ,.:;()\/-]/g, "").slice(0, 500);
    const second = { kind: "error", message: trail, file: "", line: 0, box, late: ago,
      doing: String(found.doing || "idle").slice(0, 40), count: 1 };
    if (typeof reportNotice === "function") reportNotice(second);
    else if (typeof reportProblem === "function") reportProblem("error", new Error(trail), second);
  } catch (_) {}
}
pageNoteFind();
pageNoteStart();
window.addEventListener("pagehide", pageNoteStop);
window.addEventListener("pageshow", e => { if (e.persisted) pageNoteStart(); });

// ---- the lane's worktrees -------------------------------------------------
// the card's top bar names a worktree, and the names come from git by way of
// /worktrees rather than from anything typed here. one entry per lane, held for
// the life of the page: the answer changes only when the reader adds or removes a
// worktree, and the bar redraws on every poll, so a fetch per redraw would put
// a git process on the server several times a second. the cached map is read
// synchronously by the redraw and filled by the promise behind it, so a lane
// whose answer has not landed yet simply shows no name for a poll or two
const wtLanes: Record<string, LaneWorktrees> = {};      // lane -> {current, names}, once it has landed
const wtPending: Record<string, Promise<LaneWorktrees>> = {};    // lane -> the promise in flight, so one fetch serves all askers
function laneWorktrees(project: string): Promise<LaneWorktrees>{
  if (!projectReady || !knownProjectIds.has(project))
    return Promise.resolve({ current: "", names: [] });
  if (wtLanes[project]) return Promise.resolve(wtLanes[project]);
  if (!wtPending[project]){
    wtPending[project] = fetch("/worktrees?project=" + encodeURIComponent(project))
      .then(r => r.json())
      .then(r => { wtLanes[project] = { current: r.current || "", names: r.names || [] };
                   return wtLanes[project]; })
      .catch<LaneWorktrees>(() => ({ current: "", names: [] }))
      .finally(() => { delete wtPending[project]; });
  }
  return wtPending[project];
}
// the name the bar prints: the card's own worktree when it has been moved, and
// otherwise the lane's standing branch, which is what an empty field means
function branchLabel(b: BoardBox){
  if (b.worktree) return b.worktree;
  const lane = wtLanes[b.project];
  if (lane) return lane.current;
  laneWorktrees(b.project);   // fill it for the next poll
  return "";
}
// whether this lane has anything for the bar's fork to offer. an empty list is
// what /worktrees answers for a lane with no git repository under its folder,
// and it is also what a repository whose worktrees are all detached answers, so
// the one question the bar has to ask is the same for both: is there a name to
// pick. a lane whose answer has not landed yet counts as none, so the fork
// arrives once when the answer does rather than flashing and going away
function laneHasBranches(project: string){
  const lane = wtLanes[project];
  if (!lane){ laneWorktrees(project); return false; }   // fill it for the next poll
  return lane.names.length > 0;
}
function shutWtMenu(pick: HTMLElement, menu: HTMLElement){
  menu.classList.remove("open");
  pick.setAttribute("aria-expanded", "false");
}
// a click anywhere else shuts every open list and leaves its label alone
document.addEventListener("click", () => {
  for (const k of Object.keys(els))
    if (els[k].wtmenu) shutWtMenu(els[k].wtpick!, els[k].wtmenu);
});

function setTab(project: string){
  if (!projectReady || !validActiveProjectIds.has(project)) return;
  // a project whose folder the board does not trust yet asks the trust question
  // first; on no the board stays where it was, home included
  if (trustHold(lastState, project, () => setTab(project), null, { kind: "panel", back: projPill })) return;
  if (LOCKED && project !== LOCKED) return;
  // a project chosen leaves home for its board. a step off the open project
  // because it was just closed (closeTab, or renderTabs when another window
  // closed it) is not a choice: home stays up, and the pill names the project
  // stepped onto
  if (homeOpen && !tabShut(lastState, activeProject!)) setHome(false);
  if (draft) endDraft();   // an unfinished new tab disappears on switching away
  // the card on screen is the one this project comes back to. select() records
  // it, but a card can be on screen without select() (the one saved from the
  // last session, or applySelection's pick), so leaving records it too. this
  // runs when the project is the same one as well: coming back from the home
  // page is a tab choice on the open project, and would otherwise find nothing
  // recorded and take the first card
  if (lastState && selectedId){
    const shown = lastState.boxes.find(b => b.id === selectedId);
    if (shown && shown.project === activeProject && shown.id !== "q") keepLastCard(activeProject, shown.id);
  }
  activeProject = project; localStorage.setItem("activeproj", project);
  const pick = lastState && pickInRow(lastState, project);
  // the tab's card is shown, not selected: switching tabs is looking, the way
  // the arrow keys are, so it marks nothing read
  if (pick) browse(pick.id);
  else deselect();   // a lane with no cards shows plain paper, never another lane's card
  applySavedLayout();
  panelPoll();   // magic box 3 carries this tab's picture, not the last tab's
  // and this tab's chat, not the last tab's. after panelPoll on purpose: the
  // two share one box, and whichever arrives empties it first. going in this
  // order the chat is always the one leaving second, and its teardown is the
  // one that checks for the picture panel's mark before putting the stub line
  // back, so the panel that just arrived is never wiped by the one leaving
  chatPoll();
  // and this tab's file navigator, last of the three for the same reason: its
  // teardown is the one that has to look for the other two before it puts
  // the stub line back
  fileNavPoll();
  if (lastState) apply(lastState);   // refilter the bar, outline and counters now
}

// clear the selection entirely: without this, a lane with no cards kept
// rendering the previously selected card from another lane
function deselect(){
  cancelAutoNext();
  selectedId = null; shownId = null; localStorage.removeItem("selbox");
  setBrowsing(false);   // no card on screen, so none is browsed either
  for (const k of Object.keys(els)){
    els[k].box.classList.remove("sel");
    els[k].toc!.classList.remove("t-sel");
  }
  for (const r of document.querySelectorAll("#tiklist .trow")) r.classList.remove("on");
  magicSync();   // no card on screen, so no magic box either
  handMadeMoved();
}

// the tabs the reader has closed: the reader's view of the bar, never anything about the lanes
// themselves. it rides in the board's own tab record beside the order, so the
// bar a tab was closed in is the bar the phone draws too, and a closed tab is
// as cheap to undo as it ever was
function tabClosed(lane: string, st?: BoardReading){
  return tabShut(st || lastState, lane);
}
// ---- the project pill, its list and the faint suggestions ---------------------
// the bar names the open project on a glass pill beside the house, and a click
// on the pill opens the list of every open project in the projects' one order
// (rowsOf), the phone's project list on the Mac. after the pill stand a few
// faint names, open projects worth one click, so switching stays quick without
// a row of every project. the list and the names are built again only when the
// projects, their names or their order change, so a poll that changes
// nothing touches only the marks
const projPill = document.getElementById<HTMLButtonElement>("projpill")!;
const projName = document.getElementById("projname")!;
const projChev = document.getElementById("projchev")!;
const projMenu = document.getElementById("projmenu")!;
const projList = document.getElementById("projlist")!;
let projCarry: ProjCarry | null = null;    // the press on a row of the list, before and during its carry
let projCarried = false; // a carry just ended: the release is not a choice
function renderTabs(st: BoardReading){
  if (!FOCUS || !st) return;
  if (projCarry?.lifted) return;   // a row being carried owns the list; the next paint lands after the drop
  // a board with no project to show opens on the home page, where one is added,
  // and so does one whose open project was the onboarding's sample.
  // asked once per load, so leaving home for a new folder is not undone on the next paint
  if (!homeChecked){
    homeChecked = true;
    if (!LOCKED && !draft && !homeOpen && (!allRowsOf(st).length || sampleLeft)) setHome(true);
  }
  // a project closed while the reader was on it, or closed in another window:
  // the board steps to the first project still open. it may never sit on a
  // lane the bar is not showing. setTab repaints on its own, and the paint
  // below is the same paint either way, so this falls through rather than
  // returning
  if (!LOCKED && !draft){
    let open = rowsOf(st);
    // the list may not be empty while lanes exist: Close refuses to take the
    // last project, but the lane behind it can still go away on the server,
    // and then the first lane left comes back. an unread reply never does
    // this, only an empty list does
    if (!open.length && allRowsOf(st).length){
      const rec: BoardTabs = tabRecord(st), first = allRowsOf(st)[0];
      writeTabs({ order: rec.order.length ? rec.order : allRowsOf(st),
                  closed: rec.closed.filter(lane => lane !== first) });
      open = rowsOf(st);
    }
    if (open.length && tabClosed(activeProject!, st)) setTab(open[0]);
  }
  const projects = LOCKED ? [LOCKED] : rowsOf(st);
  const name = draft ? "New Project" : projects.includes(activeProject) ? labelOf(st, activeProject!) : "";
  if (projName.textContent !== name){ projName.textContent = name; projName.dataset.label = name; }
  projPill.hidden = !name;
  // while the home page is up the pill still names the project the reader came
  // from (the house at the bar's left says where they are), a click on the name
  // opens that project, and the chevron after it, which the sheet fades in and
  // out with this class, opens the list
  const atHome = homeOpen && !LOCKED && !!name;
  projPill.classList.toggle("athome", atHome);
  projChev.tabIndex = atHome ? 0 : -1;
  projChev.setAttribute("aria-hidden", String(!atHome));
  projPill.setAttribute("aria-haspopup", String(!atHome));
  // the open project's name takes the bold as every other name does
  projPill.classList.toggle("unread", !draft && projects.includes(activeProject) && laneUnread(st, activeProject!));
  // a project's own window shows its name and nothing to choose
  projPill.disabled = !!LOCKED;
  const others = projects.some(lane => lane !== activeProject && laneUnread(st, lane));
  projPill.setAttribute("aria-label", name + (others ? ", unread replies elsewhere" : "") + (LOCKED ? "" : atHome ? ", open project" : ", choose a project"));
  renderProjList(st, projects);
  renderHomeList(st, projects);
  renderSuggestions(st);
}
// the list's rows: the project's number, the name, bold while it holds a reply
// not yet read, and the cross that fades in on the row under the pointer. the
// numbers are rebuilt with the rows, so a new order renumbers them. the open project's row
// (none while home is up) is marked for assistive tech only (aria-current)
function renderProjList(st: BoardReading, projects: string[]){
  const sig = projects.map(lane => lane + ":" + labelOf(st, lane)).join(",");
  if (projList.dataset.sig !== sig){
    projList.dataset.sig = sig;
    projList.textContent = "";
    // the number column is as wide as the longest number, the plus row's too
    projMenu.style.setProperty("--pnum", String(projects.length).length + "ch");
    for (const [i, lane] of projects.entries()){
      const row = h("button", "projrow");
      row.type = "button";
      row.dataset.project = lane;
      // its place in the list, which is its Command + number up to 9
      const num = h("span", "pnum", String(i + 1));
      num.setAttribute("aria-hidden", "true");
      // the number and the name share one baseline (.pline)
      const line = h("span", "pline");
      line.appendChild(num);
      line.appendChild(h("span", "pname", labelOf(st, lane)));
      row.appendChild(line);
      row.appendChild(projCloseMark(lane));
      projList.appendChild(row);
    }
  }
  // closing a project rebuilds the list, so the cross that is suddenly the
  // only one left learns here that it goes pale
  const alone = projects.length < 2;
  for (const row of projList.querySelectorAll(".projrow")){
    const lane = row.dataset.project!, on = lane === activeProject && !homeOpen && !draft;
    row.classList.toggle("on", on);
    row.setAttribute("aria-current", String(on));
    row.classList.toggle("unread", laneUnread(st, lane));
    const kill = row.querySelector(".projx")!;
    kill.classList.toggle("off", alone);
    kill.dataset.tip = alone ? "Stays Open" : "Close Project";
  }
}
// the home page's list: the pill's list's rows in home's glass box, built from
// the same projects in the same paint, so an order, a name, a close or a new
// project shows in both at once. what a row does is what the pill's list's
// rows do: a click opens its project, a row held and carried out of the box
// opens in a window of its own, and the cross on the row under the pointer
// closes it. the names take the bold while a reply is unread, as there. with
// no project open the box says so
const homeRows = document.getElementById<HomeRows>("homerows")!;
const homeListBox = document.getElementById("homelistbox")!;
const homeGlass = document.getElementById("homeglass")!;
const homeEmpty = document.getElementById("homeempty")!;
function renderHomeList(st: BoardReading, projects: string[]){
  const sig = projects.map(lane => lane + ":" + labelOf(st, lane)).join(",");
  if (homeRows.dataset.sig !== sig){
    homeRows.dataset.sig = sig;
    homeRows.textContent = "";
    homeListBox.style.setProperty("--pnum", String(projects.length).length + "ch");
    for (const [i, lane] of projects.entries()){
      const row = h("button", "homerow");
      row.type = "button";
      row.dataset.project = lane;
      const num = h("span", "homenum", String(i + 1));
      num.setAttribute("aria-hidden", "true");
      row.appendChild(num);
      row.appendChild(h("span", "homename", labelOf(st, lane)));
      row.appendChild(projCloseMark(lane));
      homeRows.appendChild(row);
    }
    homeFitSoon();
  }
  const alone = projects.length < 2;
  for (const row of homeRows.querySelectorAll(".homerow")){
    const unread = laneUnread(st, row.dataset.project!);
    if (row.classList.contains("unread") !== unread){ row.classList.toggle("unread", unread); homeFitSoon(); }
    const kill = row.querySelector(".projx")!;
    kill.classList.toggle("off", alone);
    kill.dataset.tip = alone ? "Stays Open" : "Close Project";
  }
  homeEmpty.hidden = projects.length > 0;
}
// a click on a home row opens its project, as a row of the pill's list does;
// the release that ends a carry is not a choice. the folder row opens the
// board's folder picker, as the pill's list's does
homeRows.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const row = e.target.closest?.(".homerow");
  if (!row || projCarried) return;
  if (row.dataset.project) chooseProject(row.dataset.project);
});
document.getElementById("homenew")!.addEventListener("click", () => pickFolder(homePick));
// the rows fade at the box's top and bottom edges as the ticket list's sections
// do (tickBands): how far they have scrolled, --upband, and how far they still
// can, --downband, in whole pixels and capped at homeFadeDepth, the ramp's
// depth, which homeFit sets to 1.6 names' height. an end with nothing past it
// wears no band, and a number is only written when it changes
let homeFadeDepth = 0;
function homeFades(){
  const up = Math.min(Math.round(homeRows.scrollTop), homeFadeDepth);
  const down = Math.min(Math.max(0, Math.round(homeRows.scrollHeight - homeRows.clientHeight - homeRows.scrollTop)), homeFadeDepth);
  if (up !== homeRows._up){ homeRows._up = up; homeRows.style.setProperty("--upband", up + "px"); }
  if (down !== homeRows._down){ homeRows._down = down; homeRows.style.setProperty("--downband", down + "px"); }
}
homeRows.addEventListener("scroll", homeFades, { passive: true });
// the faint names: the pill's list after the project the pill names, in the
// same order (rowsOf), never more than SUGGEST_MAX
const SUGGEST_MAX = 4;
function suggestedProjects(st: BoardReading, active: string | null){
  return rowsOf(st).filter(lane => lane !== active).slice(0, SUGGEST_MAX);
}
// the project the faint names were last drawn for
let suggestedFor: string | null = null;
function renderSuggestions(st: BoardReading){
  const bar = document.getElementById("tabbar")!;
  // on Home the project the reader came from (still the active one) is named in
  // the pill, so it is not repeated here: the names are the same on Home as on it
  const projects = LOCKED || draft ? [] : suggestedProjects(st, activeProject);
  const sig = projects.map(lane => lane + ":" + labelOf(st, lane)).join(",");
  if (bar.dataset.sig !== sig){
    bar.dataset.sig = sig;
    bar.textContent = "";
    // the names a switch draws stand at once, like the board beside them; the
    // ones a new message or a first draw makes come in on their fade (see .psug)
    const switched = suggestedFor !== null && suggestedFor !== activeProject;
    for (const lane of projects){
      const b = h("button", "psug");
      b.type = "button";
      b.dataset.project = lane;
      if (switched) b.classList.add("cut");
      // no data-label: a faint name holds no room for its bold self (see .psug)
      b.appendChild(h("span", "plabel", labelOf(st, lane)));
      // a name switches on the press, not on the release. the click that follows
      // a press has been answered; a key's click (Enter or Space) and a click made
      // by code carry no detail and switch here. a name takes no drag, so nothing
      // is lost by going early; the control-click that opens a menu is no press
      b.addEventListener("pointerdown", e => { if (e.button === 0 && !e.ctrlKey) chooseProject(lane); });
      b.addEventListener("click", e => { if (!e.detail) chooseProject(lane); });
      bar.appendChild(b);
    }
  }
  suggestedFor = activeProject;
  for (const b of bar.querySelectorAll(".psug")) b.classList.toggle("unread", laneUnread(st, b.dataset.project!));
}
// a project chosen by a click on its row or its faint name. the open project's
// own row, with home shut, lets go of the selected card on screen, which stays
// there browsed, as a click on its tab did; any other switches to its lane,
// leaving home for it
function chooseProject(lane: string){
  closeProjMenu();
  if (lane === activeProject && !homeOpen && !draft && selectedId && !browsing) unselectShown();
  else setTab(lane);
}
function projOpen(){ return document.body.classList.contains("projopen"); }
function openProjMenu(){
  if (projOpen() || LOCKED || !lastState) return;
  renderTabs(lastState);
  // just under the pill, from its left edge
  const r = projPill.getBoundingClientRect();
  projMenu.style.left = Math.max(0, r.left) + "px";
  projMenu.style.top = (r.bottom + 6) + "px";
  document.body.classList.add("projopen");
  projPill.setAttribute("aria-expanded", "true");
  projChev.setAttribute("aria-expanded", "true");
  projList.querySelector(".projrow.on")?.scrollIntoView({ block: "nearest" });
}
function closeProjMenu(){
  endProjCarry();
  if (!projOpen()) return;
  document.body.classList.remove("projopen");
  projPill.setAttribute("aria-expanded", "false");
  projChev.setAttribute("aria-expanded", "false");
  for (const row of projList.querySelectorAll(".projrow.hot")) row.classList.remove("hot");
}
// a click on the pill opens the list and shuts it while it is open. opened by a
// key, the open project's row takes the focus. on the home page only the
// chevron does that: a click on the name opens the project it names
projPill.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  if (projPill.classList.contains("athome") && !e.target.closest?.("#projchev")){
    chooseProject(activeProject!);
    return;
  }
  if (projOpen()){ closeProjMenu(); return; }
  openProjMenu();
  if (projOpen() && e.detail === 0)
    (projList.querySelector(".projrow.on") || projMenu.querySelector(".projrow"))?.focus({ preventScroll: true });
});
// the chevron is a button inside the pill's button, so it answers Enter and Space itself
projChev.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  e.preventDefault(); e.stopPropagation();
  projChev.click();
});
// the list's own clicks: a row chooses its project, the last row opens the
// board's folder picker as the home page's button does. the release that ends
// a carry is not a choice
projMenu.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const row = e.target.closest?.(".projrow");
  if (!row || projCarried) return;
  if (row.id === "projnew"){ closeProjMenu(); pickFolder(menuPick); return; }
  if (row.dataset.project) chooseProject(row.dataset.project);
});
// the cross on the row under the pointer, and on that row alone
projMenu.addEventListener<"mouseover", Targeted<MouseEvent, MaybeElement>>("mouseover", e => {
  const row = projCarry?.lifted ? null : e.target.closest?.("#projlist .projrow");
  for (const r of projList.querySelectorAll(".projrow.hot")) if (r !== row) r.classList.remove("hot");
  row?.classList.add("hot");
});
projMenu.addEventListener("mouseleave", () => {
  for (const r of projList.querySelectorAll(".projrow.hot")) r.classList.remove("hot");
});
// a press anywhere else, Escape, the house or a project's key shuts the list.
// while it is open the up and down arrows walk its rows rather than the cards
document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  if (projOpen() && !projMenu.contains(e.target) && !projPill.contains(e.target)) closeProjMenu();
}, true);
addEventListener("keydown", e => {
  if (!projOpen()) return;
  if (e.key === "Escape"){
    e.preventDefault(); e.stopImmediatePropagation();
    closeProjMenu();
    projPill.focus({ preventScroll: true });
    return;
  }
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const rows = [...projMenu.querySelectorAll(".projrow")], step = e.key === "ArrowDown" ? 1 : -1;
  const at = rows.indexOf(document.activeElement);
  rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length]?.focus({ preventScroll: true });
}, true);
// the cross, built with every row and held out of its flow. its presses stop
// here, so the row under it never reads one as a choice or as the start of a
// carry: the cross closes the project and does nothing else
function projCloseMark(lane: string){
  const b = h("span", "projx");
  b.setAttribute("role", "button");
  b.setAttribute("aria-label", "close project");
  b.dataset.tip = "Close Project";
  b.addEventListener("mousedown", ev => ev.stopPropagation());
  b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();   // never a switch on the way
    if (b.classList.contains("off")) return;     // closeTab refuses this too
    closeTab(lane);
  });
  return b;
}
// ---- carrying a project out of the list ----------------------------------------
// a row held down and dragged out past its list's edge fades, and let go there
// it opens in a window of its own, as a tab tugged down out of the bar did.
// over the list the held row stays in its place, since the list keeps the
// projects' one order (rowsOf). the pill's list and the home page's carry
// alike: the carry knows which list its row is in and which box it is pulled
// out of
const ROW_PULL = 24;   // px past the list's edge that make a carried row a window of its own
function endProjCarry(){
  const t = projCarry;
  if (!t) return;
  projCarry = null;
  t.el.classList.remove("lifted", "tearing");
}
// the press has moved: the held row lifts where it stands
function liftRow(){
  const t = projCarry!;
  if (!t.list.contains(t.el)){ projCarry = null; return; }   // the list rebuilt under the pointer
  t.lifted = true;
  for (const r of projList.querySelectorAll(".projrow.hot")) r.classList.remove("hot");
  t.el.classList.add("lifted");
}
function dropRow(e: MouseEvent | null){
  const t = projCarry;
  if (!t?.lifted){ projCarry = null; return; }   // a press that never moved is the row's own click
  projCarried = true;
  setTimeout(() => { projCarried = false; }, 0);
  endProjCarry();
  if (lastState) renderTabs(lastState);   // the paint the carry held back
  if (!t.out || !e) return;   // let go over the list, or outside the window: nothing opens
  closeProjMenu();
  open(location.pathname + "?project=" + t.lane, "_blank",
       "popup=yes,width=1100,height=850,left=" + Math.max(0, e.screenX - 200) + ",top=" + Math.max(0, e.screenY - 20));
}
// a press on a project's row, in the pill's list or on home, may become a carry
function carryFrom(list: HTMLElement, box: HTMLElement, row: string){
  list.addEventListener<"mousedown", Targeted<MouseEvent, MaybeElement>>("mousedown", e => {
    if (e.button !== 0 || LOCKED) return;
    const el = e.target.closest?.(row);
    if (!el) return;
    projCarry = { el, lane: el.dataset.project!, x: e.clientX, y: e.clientY, lifted: false, out: false, list, box };
  });
}
carryFrom(projList, projMenu, ".projrow");
carryFrom(homeRows, homeGlass, ".homerow");
addEventListener("mousemove", e => {
  const t = projCarry;
  if (!t) return;
  if (!e.buttons){ dropRow(null); return; }   // let go outside the window
  if (!t.lifted){
    if (Math.abs(e.clientX - t.x) < 5 && Math.abs(e.clientY - t.y) < 5) return;
    liftRow();
    if (!projCarry) return;
  }
  const m = t.box.getBoundingClientRect();
  const out = e.clientX < m.left - ROW_PULL || e.clientX > m.right + ROW_PULL ||
    e.clientY < m.top - ROW_PULL || e.clientY > m.bottom + ROW_PULL;
  if (out !== t.out){ t.out = out; t.el.classList.toggle("tearing", out); }
});
addEventListener("mouseup", e => { if (projCarry) dropRow(e); });
addEventListener("blur", () => endProjCarry());
// ---- the press on the bar's glass --------------------------------------------
// the phone's row press (glassPress in m.html): a piece of the bar's glass
// takes .pressed while the pointer holds it, for at least GLASS_PRESS_MIN so a
// quick click still shows it, and the stylesheet eases it in and out. the end
// of a press is heard wherever the pointer lets go, and a page put away with a
// button still held drops every press, so nothing comes back grown
const GLASS_PRESS_MIN = 120;
const GLASS_GROW = 32 * 0.06;   // the px a 32px circle grows by at the press's scale of 1.06
const glassPresses: GlassPress[] = [];
function glassPress(el: HTMLElement){
  let since = 0, timer = 0;
  const glass = {
    press(){
      clearTimeout(timer); since = performance.now();
      el.style.setProperty("--press-x", String(1 + GLASS_GROW / el.offsetWidth));   // only the pill's and the search bar's rules read it
      el.classList.add("pressed");
    },
    release(){
      if (!el.classList.contains("pressed")) return;
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove("pressed"), Math.max(0, since + GLASS_PRESS_MIN - performance.now()));
    },
    drop(){ clearTimeout(timer); el.classList.remove("pressed"); },
  };
  glassPresses.push(glass);
  return glass;
}
for (const btn of ["homeico", "projpill", "searchbtn", "chimebtn", "feedbackbtn", "phonebtn", "setbtn"].map(id => document.getElementById(id)!)){
  const glass = glassPress(btn);
  btn.addEventListener("pointerdown", e => { if (e.button === 0 && btn.classList.contains("qn-glass")) glass.press(); });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) btn.addEventListener(type, glass.release);
}
for (const type of ["pointerup", "pointercancel"])
  addEventListener(type, () => { for (const glass of glassPresses) glass.release(); }, { passive: true });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") for (const glass of glassPresses) glass.drop();
});
// closing a project works exactly as putting a box away works: the bar's record
// is written and nothing else. no card and no lane moves, so the project that
// comes back brings itself back as it was, cards, layout and pictures included.
// the record is the board's, so the phone's list loses it on its next poll
function closeTab(lane: string){
  if (LOCKED || !lastState || tabClosed(lane)) return;
  const open = rowsOf(lastState);
  if (open.length < 2) return;   // the last project stays: the board must always have a lane to sit on
  const rec: BoardTabs = tabRecord(lastState);
  const was = { order: rec.order.slice(), closed: rec.closed.slice() }, wasOpen = activeProject === lane;
  writeTabs({ order: rec.order.length ? rec.order : allRowsOf(lastState),
              closed: [...rec.closed, lane] });
  // the notice's Undo puts the tabs back as they were, and the project on screen if it was the one closed
  showNotice("Project closed", { kind: "ok", source: "bar", undo: () => {
    writeTabs(was);
    if (wasOpen) setTab(lane);
    if (lastState) renderTabs(lastState);
  } });
  // the open project was closed: the board takes the one after it in the
  // list, or the one before it at the end. closed from home, home stays up
  if (activeProject === lane){
    const i = open.indexOf(lane);
    const next = open[i + 1] || open[i - 1];
    if (next) setTab(next);
  }
  renderTabs(lastState);
}
// the way back: the home page's rows and the folder chooser land here holding
// the lane whose folder was chosen. the key is dropped, the project is in the
// list in its own place again, and the board steps onto it
function reopenTab(lane: string){
  if (lastState){
    const rec: BoardTabs = tabRecord(lastState);
    writeTabs({ order: rec.order.length ? rec.order : allRowsOf(lastState),
                closed: rec.closed.filter(x => x !== lane) });
  }
  setTab(lane);   // this ends the choosing tab and lands on the card left here
  if (lastState) renderTabs(lastState);
}

// the new project tab: a fresh tab in a choosing state. It becomes a real lane
// only when a folder is picked; switching away first drops it, no half-made
// lanes. The bar's plus that opened it is gone: "Open a new folder" in the
// pill's list goes straight to the folder chooser (pickFolder).
const DRAFT = "__new__";
let draft: BoardDraft | null = null;   // {path} while the new tab is choosing its folder
function projNote(msg: string, report: ReportFieldsIn | null = null){
  showNotice(msg, { report, source: "bar" });
}
// the notice stands under the card on show: the white sheet the cards stand on (main), which is
// the card as the reader sees it, not the box inside it
noticeHost.card = () => (shownId && els[shownId] ? document.getElementById("sections")!.parentElement : null);
function endDraft(){
  draft = null;
  document.body.classList.remove("choosing");
}
// the new tab's picker: every project the board holds as a row by its display
// name, the one it came from marked. the open projects' rows are plain
// information (the tab bar owns switching), but a closed project's row is
// itself the way back: clicking it reopens that tab on the spot, no folder
// chooser needed. the home page has its own list (renderHomeList)
function renderHome(st: BoardReading){
  if (!st || !(draft && draft.screen === "home")) return;
  const box = document.getElementById("nprows")!;
  const projects = allRowsOf(st);
  const from = draft.from;
  const sig = projects.map(lane => lane + labelOf(st, lane) + lanePlace(st, lane) + (tabClosed(lane, st) ? "~" : "")).join(",") + "|" + from;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = "";
  for (const lane of projects){
    const shut = tabClosed(lane, st);
    const row = h("div", "nprow" + (lane === from ? " sel" : "") + (shut ? " shut" : ""));
    row.appendChild(h("span", "npname", labelOf(st, lane)));
    row.appendChild(h("span", "nppath", lanePlace(st, lane)));
    if (shut){
      row.dataset.tip = "Reopen Project";
      row.setAttribute("aria-description", "click to reopen this project");
      row.addEventListener("click", () => reopenTab(lane));
    }
    box.appendChild(row);
  }
}
// the house leaves an unfinished new tab behind, back on the tab it came from.
// this runs before the home block's own listener opens the page. it shuts the
// pill's list too, which a press on the house does already but Command + 0
// does not
document.getElementById("homeico")!.addEventListener("click", () => {
  closeProjMenu();
  if (homeOpen) return;
  if (draft){
    const back = draft.from;
    endDraft();
    if (validActiveProjectIds.has(back)) activeProject = back;
  }
});
// the start button opens the board's own folder picker (folder-picker.js), the
// panel with its list and column views, and the folder chosen in it then
// creates the lane the same way the old in-page browser did. "+ Open a new
// folder" at the foot of the home page's list asks the same way and ends the
// same way, on the new project's own board, and so does the one at the foot of
// the pill's list, from wherever it is. the picker gives the focus back to
// where it was, or to the pill when the list it was opened from has shut
const homePick = { picking: false }, menuPick = { picking: false };
// what the line on a project whose folder the board cannot find asks of this page (showFolderTrouble,
// card-logic.js): the last reading, a refusal said in the project note, the board read again, the
// folder picker's panel opened from the pill, and the card, which the line stands in under its bar
// (a function, so a reading drawn before this line has run finds it)
function folderHost(): FolderTroubleHost {
  return {
    state: () => lastState,
    say: words => projNote(words),
    poll: () => poll(),
    picker: () => ({ kind: "panel", back: projPill }),
    place: () => document.querySelector("main"),
  };
}
document.getElementById("npstart")!.addEventListener("click", () => pickFolder(draft));
async function pickFolder(slot: { picking: boolean } | null){
  if (!slot || slot.picking) return;   // one picker at a time
  slot.picking = true;
  const here = () => slot === menuPick || (slot === homePick ? homeOpen : !!draft);
  try {
    // a live server from before the picker's routes answers 404: only a
    // restart adds them
    if (!await folderPickerBundle()){ projNote("the folder picker needs the server restart"); return; }
    if (!here()) return;
    const r = await FolderPicker!.open({ kind: "panel",
      back: slot === menuPick ? projPill : document.getElementById(slot === homePick ? "homenew" : "npstart") });
    if (!here()) return;   // the page was left while the picker sat open
    if (!r?.path) return;  // closed without a choice: nothing to say
    // the server names the folder and writes its path, so nothing here takes
    // a path apart, whatever system the board runs on; r.machine is this Mac
    // or one of the person's servers. a folder already behind a tab, the same
    // path on the same machine (folderProject, card-logic.js): name that tab
    // instead of refusing. a folder whose tab was closed is the reopening
    // itself, not a refusal: the lane is still the server's, and picking its
    // folder here says which one is wanted back
    const open = folderProject(lastState, r);
    if (open){
      trustedProjects.add(open);   // the picker asked its question of this folder before it chose it
      if (tabClosed(open)) reopenTab(open);
      else projNote("that folder is already open as " + labelOf(lastState!, open));
      return;
    }
    // the veil (veilBegin, card-logic.js) stands over the page from here: the project made, the board
    // drawn, then Ready. whatever way this ends, the veil is taken away
    const veil = veilBegin();
    try {
      const px = await fetch(projectRoute(r), { method: "POST", body: r.path }).catch<null>(() => null);
      const pr = px ? await px.json().catch<null>(() => null) : null;
      if (!px?.ok || !pr?.id){
        // the server states its refusal; the note repeats it in plain words
        // (folderRefusal, card-logic.js, which the phone says them with too)
        veil.end();
        projNote(folderRefusal(pr, lastState, r));
        return;
      }
      veil.step(1);
      endDraft();
      trustedProjects.add(pr.id);
      activeProject = pr.id; localStorage.setItem("activeproj", pr.id);
      await poll();   // the new lane arrives with its tab label and directory
      // home stays up until the lane is drawn, so the old board never shows
      if ((slot === homePick || slot === menuPick) && homeOpen) setHome(false);
      veil.ready();
    } finally {
      veil.end();
    }
  } finally {
    slot.picking = false;
  }
}

// ---- the home page's sizes ---------------------------------------------------
// the page's look was set at a full-screen window of 1512 by 982 points, and
// every size here is that look's times --home-u, the smaller of this frame's
// width and height over the frame that window had, so the page keeps the look
// at any size. the look (HOME_LOOK): the list's part a third of the frame
// wide, holding the glass box 375px wide and 526px tall, 215px from where the
// charts' ink ends, and in it names 24px, 21px apart, with "+ Open a new
// folder" under it at 30px; the charts as the board draws them, 35% of the
// reference frame wide and the token box 35% tall, 35.1px apart (the board's
// own gap, twice --sp-m), with the phone's logo cluster at 144% 16px over
// them, the three together at 111%. the left part is never touched by the
// right: its size and place are what they are on every screen, and the right
// part takes its sizes, its gap and its middle from them, so the two halves
// keep one proportion to each other whatever shape the window is: every
// length on the right is the look's times k, how large the group is drawn as
// a share of the look's, which is --home-u (the smaller of this frame's width
// and height over the reference's) unless the part's room took from the group.
// the names never stand under the pill's list's own 14px, in the smallest
// window. the box, the names and the split keep those sizes whatever the names
// are, so the logo and the charts never move for a name: a name too long for
// the box is cut where its row ends with a soft fade, never with dots.
// the charts' words never stand smaller than the board draws them (scale 1)
// while the heading's line has room for the heading, the switch and the
// download button side by side; past that they shrink with the rest, so the
// three never meet. the group is centred in its part by what it shows.
// the box and "+ Open a new folder" stand as one block, centred down the part
// on the middle of the logo's top to the last "Last updated" line's foot,
// whatever the count. a name too long for the box slides while the pointer
// rests on its row: after slideWait seconds it runs left at slide px a second
// until its end shows, holds slideHold seconds, runs back, holds, and goes again
const HOME_REF = { w: 1512, h: 982 };
const HOME_LOOK = { split: 1 / 3, font: 24, folder: 30, rows: 21 / 24, box: 375, boxH: 526, boxGap: 215, pad: 34 / 28, fontMin: 14,
  scale: 1.11, logo: 1.44, logoGap: 16, chartGap: 35.1, chartW: .35, chartH: .35,
  slide: 40, slideWait: .4, slideHold: .8 };
// what the group shows, which is what is centred: the mark and the words, and
// each chart's heading, drawing and "Last updated" line, not their boxes' clear
// edges (the panels' own padding, the logo's room for its version)
const HOME_INK = ["#homemark", "#homebrandcopy", "#homeversion", "#home .tk-head", "#home .tk-stage", "#home .tk-status",
  "#homelimits .lm-title", "#homelimits .lm-rows", "#homelimits .tk-status"];
let homeUnit = 1;   // --home-u as homeFit last set it, which the slide's speed follows
const homeSide = document.getElementById("homeside")!;
const homeListPart = document.getElementById("homelist")!;
const homePair = document.getElementById("homepair")!;
const homeNewName = document.querySelector("#homenew .homename")!;
// the landing's own mark and version, so the version is written in one place
document.getElementById<HTMLImageElement>("homemark")!.src = document.getElementById<HTMLImageElement>("npmark")!.src;
document.getElementById("homeversion")!.textContent = document.getElementById("npversion")!.textContent;
// seven clicks on the home page's version, each within a second of the last,
// turn developer mode on or off (MAC_DEVELOPER_KEY), as seven taps on the
// phone's do. another window of this browser turning it is heard too
let developerClicks = 0, developerClickAt = -Infinity;
function setMacDeveloperMode(on: boolean){
  macDeveloperMode = on;
  document.body.classList.toggle("mac-developer-mode", on);
}
document.getElementById("homeversion")!.addEventListener("click", () => {
  const now = performance.now();
  developerClicks = now - developerClickAt < 1000 ? developerClicks + 1 : 1;
  developerClickAt = now;
  if (developerClicks !== 7) return;
  developerClicks = 0;
  setMacDeveloperMode(!macDeveloperMode);
  try { localStorage.setItem(MAC_DEVELOPER_KEY, macDeveloperMode ? "on" : "off"); } catch (_) {}
});
addEventListener("storage", e => {
  if (e.key === MAC_DEVELOPER_KEY && (e.newValue === "on") !== macDeveloperMode) setMacDeveloperMode(e.newValue === "on");
});
// set only when it changes, so a fit that changes nothing lays nothing out again
function homeSet(el: HTMLElement, name: string, value: number, unit = "px"){
  const v = Math.round(value * 1000) / 1000 + unit;
  if (el.style.getPropertyValue(name) !== v) el.style.setProperty(name, v);
}
// where a line of words' ink starts and ends down the screen, drawn at scale
// k: its glyphs' own height above and below the baseline, from the face, and
// the baseline read off a box of no size set on it for that moment. a line's
// box holds room the ink does not reach, more of it the larger the face
const homeFace = document.createElement("canvas").getContext("2d")!;
function homeInk(el: Element, k: number){
  if (!el?.textContent.trim() || !el.getClientRects().length) return null;
  const cs = getComputedStyle(el);
  homeFace.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
  const m = homeFace.measureText(el.textContent);
  const pin = el.appendChild(document.createElement("span"));
  pin.style.cssText = "display:inline-block; width:0; height:0; vertical-align:baseline";
  const base = pin.getBoundingClientRect().bottom;
  pin.remove();
  return { top: base - m.actualBoundingBoxAscent * k, bottom: base + m.actualBoundingBoxDescent * k };
}
function homeFit(){
  if (!homeOpen || !FOCUS) return;
  const frame = document.getElementById("appframe")!.getBoundingClientRect();
  if (!(frame.width > 0 && frame.height > 0)) return;
  // the reference frame: the reference window less the same bar and insets this one has
  const refW = HOME_REF.w - (innerWidth - frame.width), refH = HOME_REF.h - (innerHeight - frame.height);
  const u = Math.min(frame.width / refW, frame.height / refH), L = HOME_LOOK;

  // the list's part is a third of the frame whatever the names are, so the
  // charts never move for a name
  const split = L.split;
  homeSet(homeListPart, "--home-split", split, "");
  homeSet(homeSide, "--home-split", split, "");

  // the group: the look's sizes times u as drawn on screen, laid out at those over
  // the scale t its words stand at, never under the board's own while the
  // heading's line has room
  const width = L.chartW * refW * L.scale * u, chartH = L.chartH * refH * L.scale * u;
  let t = Math.max(1, L.scale * u);
  const head = homePair.querySelector("#home .tk-head");
  if (head){
    const panel = getComputedStyle(head.parentElement!);
    const sides = parseFloat(panel.paddingLeft) + parseFloat(panel.paddingRight) +
      parseFloat(panel.borderLeftWidth) + parseFloat(panel.borderRightWidth);
    // the heading, the switch and the button, with the row's own gap between them twice over
    const line = head.querySelector<HTMLElement>(".tk-name")!.offsetWidth + head.querySelector<HTMLElement>(".tk-tools")!.offsetWidth + sides +
      2 * parseFloat(getComputedStyle(head).columnGap);
    if (width / t < line) t = width / line;
  }
  homeSet(homePair, "--home-w", width / t);
  homeSet(homePair, "--home-chart-h", chartH / t);
  homeSet(homePair, "--home-logo", L.logo * L.scale * u / t, "");
  homeSet(homePair, "--home-logo-gap", L.logoGap * L.scale * u / t);
  homeSet(homePair, "--home-gap", L.chartGap * L.scale * u / t);
  // a window too short or too narrow for the group at that scale takes it
  // smaller still, with a twentieth of its part clear on every side
  const part = homeSide.getBoundingClientRect(), t0 = t;
  t = Math.min(t, part.width * .9 / homePair.offsetWidth, part.height * .9 / homePair.offsetHeight);
  homeSet(homePair, "--home-t", t, "");
  // how large the group is drawn as a share of the look's: u, less what that
  // took from it. the right half is drawn at the same share
  const k = u * t / t0;

  // centred by what it shows
  homeSet(homePair, "--home-x", 0);
  homeSet(homePair, "--home-y", 0);
  const ink = HOME_INK.map(s => document.querySelector(s)?.getBoundingClientRect()).filter(r => r && r.width > 0 && r.height > 0) as DOMRect[];
  let shown = null;
  if (ink.length){
    const left = Math.min(...ink.map(r => r.left)), right = Math.max(...ink.map(r => r.right));
    const top = Math.min(...ink.map(r => r.top)), bottom = Math.max(...ink.map(r => r.bottom));
    const dy = (part.top + part.bottom) / 2 - (top + bottom) / 2;
    const dx = (part.left + part.right) / 2 - (left + right) / 2;
    homeSet(homePair, "--home-x", dx);
    homeSet(homePair, "--home-y", dy);
    shown = { top: top + dy, bottom: bottom + dy, right: right + dx };
  }

  // the right half at the look's sizes times k, whatever the names are, so
  // the charts never move for a name: the names, the folder row, the rows'
  // spacing and the box; a name too long for the box fades at its end. the
  // box stands the look's gap from where the left half's ink ends, so the two
  // halves keep their proportion wherever the left half lands in the window
  const font = Math.max(L.fontMin, L.font * k), boxW = L.box * k;
  const list = homeListPart.getBoundingClientRect();
  homeUnit = k;
  homeSet(homeListPart, "--home-u", k, "");
  homeSet(homeListPart, "--home-font", font);
  homeSet(homeListPart, "--home-folder-font", Math.max(L.fontMin, L.folder * k));
  homeSet(homeListPart, "--home-rows", font * L.rows);
  homeSet(homeListPart, "--home-box-w", boxW);
  homeSet(homeListPart, "--home-box-h", L.boxH * k);
  if (shown) homeSet(homeListPart, "--home-box-right", Math.max(0, list.right - (shown.right + L.boxGap * k + boxW)));
  homeFadeDepth = Math.round(font * 1.6);
  for (const name of homeListBox.querySelectorAll(".homename"))
    name.classList.toggle("cut", name.scrollWidth > name.clientWidth);

  // the box and the folder row are one block, the box's top to the folder
  // row's ink foot, and it stands centred down the part on the middle of what
  // the left part shows: the top of the logo (its mark or its word, whichever
  // stands higher) to the ink of the last "Last updated" line under the
  // charts (before either is drawn, with what the group shows). the block
  // moves by the difference of the two middles from where it stands now, so
  // the same fit answers the same whatever came before
  const word = homeInk(document.getElementById("homebrandname")!, t);
  const updated = [...homePair.querySelectorAll(".tk-updated, .lm-updated")].map(el => homeInk(el, t)).filter(Boolean).pop();
  const mark = document.getElementById("homemark")!.getBoundingClientRect();
  const logoAt = word ? (mark.height > 0 ? Math.min(word.top, mark.top) : word.top) : shown?.top;
  const lastAt = updated?.bottom ?? shown?.bottom;
  const box = homeListBox.getBoundingClientRect(), folder = homeInk(homeNewName, 1);
  if (logoAt != null && lastAt != null && folder){
    const standsAt = parseFloat(getComputedStyle(homeListBox).marginTop) || 0;
    homeSet(homeListPart, "--home-list-top", Math.max(0, standsAt + (logoAt + lastAt) / 2 - (box.top + folder.bottom) / 2));
  }
  homeFades();
}
// fitted on the frame after anything that moves it: the window's size, the
// faces arriving, the list's names, and the two parts' own sizes, which also
// change when home opens. that first frame is the start of home's fade, still
// clear, so the page is never seen unfitted
let homeFitFrame = 0;
function homeFitSoon(){
  cancelAnimationFrame(homeFitFrame);
  homeFitFrame = requestAnimationFrame(() => { homeFitFrame = 0; homeFit(); });
}
window.addEventListener("resize", homeFitSoon);
{
  const watch = new ResizeObserver(homeFitSoon);
  watch.observe(homePair);
  watch.observe(homeListPart);
}
if (document.fonts){
  document.fonts.ready.then(homeFitSoon);
  document.fonts.addEventListener?.("loadingdone", homeFitSoon);
}

// a name too long for its box slides while the pointer rests on its row (see
// HOME_LOOK): to its end, a hold, back to its start, a hold, and again. each
// slide runs at the look's speed times --home-u, easing in over its first
// HOME_EASE share and out over its last, so it never jerks at an end; the
// pointer leaving takes the name back to its start the same way. a name that
// fits never moves. the fade follows the slide (--lead, --trail: see the
// sheet's .homename.cut), up to a name's height each
const HOME_EASE = .3;
const homeSlides = new WeakMap<HTMLElement, { frame: number; timer: number }>();
function homeSlideFade(name: HTMLElement, depth: number){
  const room = name.scrollWidth - name.clientWidth;
  homeSet(name, "--lead", Math.min(depth, name.scrollLeft));
  homeSet(name, "--trail", Math.min(depth, Math.max(0, room - name.scrollLeft)));
}
function homeSlideStop(name: HTMLElement){
  const s = homeSlides.get(name);
  if (!s) return;
  cancelAnimationFrame(s.frame);
  clearTimeout(s.timer);
  homeSlides.delete(name);
}
// back at rest: the start's place and the end's fade, as the sheet draws them
function homeSlideClear(name: HTMLElement){
  name.scrollLeft = 0;
  name.style.removeProperty("--lead");
  name.style.removeProperty("--trail");
}
// one slide of the name's text to `to`, then `next`. the distance covered at
// time k of the whole: the speed climbs over the first HOME_EASE, holds, and
// falls over the last HOME_EASE, so the cruise speed is the look's
function homeSlideTo(name: HTMLElement, to: number, next: () => void){
  const s = homeSlides.get(name), from = name.scrollLeft, far = Math.abs(to - from);
  if (!s) return;
  if (far < 1){ next(); return; }
  const r = HOME_EASE, began = performance.now(), depth = parseFloat(getComputedStyle(name).fontSize);
  const ms = far / (HOME_LOOK.slide * homeUnit * (1 - r)) * 1000;
  const step: FrameRequestCallback = now => {
    if (!name.isConnected){ homeSlideStop(name); return; }
    const k = Math.min(1, (now - began) / ms);
    const done = k < r ? k * k / (2 * r * (1 - r)) : k > 1 - r ? 1 - (1 - k) ** 2 / (2 * r * (1 - r)) : (k - r / 2) / (1 - r);
    name.scrollLeft = from + (to - from) * done;
    homeSlideFade(name, depth);
    if (k < 1) s.frame = requestAnimationFrame(step); else next();
  };
  s.frame = requestAnimationFrame(step);
}
function homeSlideRest(name: HTMLElement | null | undefined){
  if (!name?.classList.contains("cut")) return;
  homeSlideStop(name);
  const s = { frame: 0, timer: 0 };
  homeSlides.set(name, s);
  const hold = (seconds: number, then: () => void) => { s.timer = setTimeout(then, seconds * 1000); };
  const run = () => {
    const room = name.scrollWidth - name.clientWidth;
    if (!name.isConnected || room < 1){ homeSlideStop(name); return; }
    homeSlideTo(name, room, () => hold(HOME_LOOK.slideHold, () =>
      homeSlideTo(name, 0, () => hold(HOME_LOOK.slideHold, run))));
  };
  hold(HOME_LOOK.slideWait, run);
}
function homeSlideLeave(name: HTMLElement | null | undefined){
  if (!name) return;
  homeSlideStop(name);
  if (name.scrollLeft < 1){ homeSlideClear(name); return; }
  homeSlides.set(name, { frame: 0, timer: 0 });
  homeSlideTo(name, 0, () => { homeSlideStop(name); homeSlideClear(name); });
}
const homeNameOf: (e: Targeted<Event, MaybeElement>) => HTMLElement | null | undefined = e => e.target.closest?.(".homerow")?.querySelector<HTMLElement>(".homename");
homeRows.addEventListener<"pointerover", Targeted<Crossing<PointerEvent>, MaybeElement>>("pointerover", e => {
  const row = e.target.closest?.(".homerow");
  if (row && e.pointerType !== "touch" && !row.contains(e.relatedTarget)) homeSlideRest(homeNameOf(e));
});
homeRows.addEventListener<"pointerout", Targeted<Crossing<PointerEvent>, MaybeElement>>("pointerout", e => {
  const row = e.target.closest?.(".homerow");
  if (row && !row.contains(e.relatedTarget)) homeSlideLeave(homeNameOf(e));
});
// a row pressed stands still, whether it opens or is carried
homeRows.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  const name = homeNameOf(e);
  if (name){ homeSlideStop(name); homeSlideClear(name); }
});

// ---- the home page ---------------------------------------------------------
// The house at the head of the bar opens it: one blank page above every
// project, holding the board's logo, the token panel and the limits box
// (home-widgets.js) and the list of projects (renderHomeList). Being on
// it is this browser's own, like the open tab, so a reload comes back to it.
// Choosing any project leaves it for that project's board, and so does a new folder.
// The counts are asked for when home opens and every few minutes while it
// stays open and in view; the panel keeps its last drawing while it asks.
// The limits box under it (the same file) is asked for every minute over the
// same time: the server answers at once from the reading it keeps, renewing it
// in the background every five minutes, so the minute picks up what the
// operator has written since from its agents' limits and a renewal that has finished. The
// box keeps its last answer in this browser and draws it as soon as it is made,
// and its "Last updated" line is counted again every few seconds while home is up.
// Both panels are made from saved readings on load, then renewed at idle
// (homeWarm), so a press of the house finds both drawn.
const HOME_KEY = "homeopen";
const HOME_EVERY = 5 * 60 * 1000;
const LIMITS_EVERY = 60 * 1000;
const LIMITS_TICK = 15 * 1000;
let homeOpen = false;
let homeChecked = false;
let sampleLeft = false;   // the saved open project was the onboarding's sample (validateActiveProject)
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
  if (!document.getElementById("homesheet")){
    const sheet = document.createElement("link");
    sheet.id = "homesheet";
    sheet.rel = "stylesheet";
    sheet.href = "/home-widgets.css";
    document.head.append(sheet);
  }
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
  if (!homePanel) homePanel = TokenWidgets.panel(plot, { store: settingsStore });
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
function setHome(on: boolean){
  homeOpen = !!on;
  if (!homeOpen) squidAway();   // the Settings gear's ten seconds start on leaving home (squidAway, card-logic.js)
  try {
    if (homeOpen) localStorage.setItem(HOME_KEY, "1");
    else localStorage.removeItem(HOME_KEY);
  } catch (err){}
  document.body.classList.toggle("home", homeOpen);
  document.getElementById("homeico")!.setAttribute("aria-pressed", String(homeOpen));
  clearInterval(homeTimer);
  homeTimer = null;
  clearInterval(limitsTimer);
  limitsTimer = null;
  clearInterval(limitsTick);
  limitsTick = null;
  if (!homeOpen) homePause();
  if (homeOpen){
    // the board's own arranging and typing go with the board
    if (editMode) setEditMode(false);
    const at = document.activeElement;
    if (at && at !== document.body && document.getElementById("stage")!.contains(at)) at.blur();
    homeShow();
  }
  if (lastState) renderTabs(lastState);   // no row of the pill's list is the open one while home is up
  magicSync();   // a magic box goes with the board, and comes back with it
  handMadeMoved();
  if (!homeOpen) cardTrailSaw();   // the card the board comes back to is a step; home is none
}
// the house is a place, like a tab: pressing it while home is up changes nothing. coming to home turns
// the Settings squid once (squidHome, card-logic.js); only this press does, so a board that loads on
// home or is put back on it does not
document.getElementById("homeico")!.addEventListener("click", () => { if (!homeOpen){ setHome(true); squidHome(); } });
// the Mac app's first load of a board its setup box has just moved in from an
// older cloned Facilitator asks for home (?home, desktop/electron main.js): what
// was open before stays in that board's browser. it is kept as any visit to home
// is, so later loads reopen what was open last, and the address loses it at once
if (!LOCKED && new URLSearchParams(location.search).has("home")){
  try { localStorage.setItem(HOME_KEY, "1"); } catch (err){}
  history.replaceState(history.state, "", location.pathname + location.hash);
}
// put back once the whole script has run, since leaving the board touches
// state declared further down
document.addEventListener("DOMContentLoaded", () => {
  let wanted = false;
  if (FOCUS) homeMake();
  try { wanted = !!localStorage.getItem(HOME_KEY); } catch (err){}
  if (FOCUS && wanted) setHome(true);
  else if (FOCUS) (window.requestIdleCallback || (fn => setTimeout(fn, 300)))(homeWarm);
});

// ---- the project's pages ---------------------------------------------------
// A project is looked at through one of its pages. Every project starts with
// the board page, which is this board and its own workspace filter; a page
// added since is blank, an empty canvas in the same project. Which pages a
// project has and in what order is the board's record (state.pages), so two
// windows of one project always show the same row of dots. Which page this
// browser is on is this browser's own, one remembered page per project, the
// way the open tab is: choosing a page here never moves another project's.
// A page holds nothing. Deleting one takes the view record and only that: the
// project's cards, their conversations, its internal workspaces and their
// tasks are all somewhere else and are not touched by any of this.
const pageKey: (lane: string) => string = lane => "activepage." + lane;
let pageMenu: { pid: string; dot: HTMLElement | null } | null = null;     // {pid, dot} while the right-click menu is open
let pageWarn: { pid: string; project: string; from: Element | null; answer?: (ok: boolean) => void } | null = null;     // {pid, project, from} while the confirmation is up
let pageBusy = false;    // one create or one delete at a time
// the settings page is up, and covers the board the same way (see settings, near
// the end of this script)
let setOpen = false;
// a page this browser has just made, held until a reading of the board is new
// enough to speak for it. Without a hold, a reading already in flight when the
// page was made comes back without it, the row falls back to the first page,
// and the new blank one flashes back to the board.
// The hold ends on the board's revision rather than on seeing the page,
// because those two are not the same thing. Every saved change moves the
// revision, the answer that made the page names the revision it landed at, and
// any reading at or past that revision knows whether the page is still there.
// A reading below it is older than the page and says nothing about it, so the
// hold stands. A reading at or above it is the whole truth: the page is in it,
// or the page has been deleted, and either way the hold is done. Ending the
// hold on sight alone left a page deleted in another window before this one
// had read the board even once drawn as a dot until the window was reloaded,
// since the reading that should have retired it is exactly the one that no
// longer names it.
let pageHold: { project: string; id: string; rev: number } | null = null;     // {project, id, rev}

function pagesOf(state: BoardReading | null, project: string): BoardPage[]{
  const list = (state && state.pages && state.pages[project]) || [];
  return Array.isArray(list) ? list.filter(p => p && typeof p.id === "string") : [];
}
// the row the pill draws: the board's own list, plus a just-made page no
// reading old enough to matter has answered with yet. This is where the hold
// ends, so every reader of the row gets the same answer from it
function pageRow(state: BoardReading | null, project: string){
  const lane = project || activeProject!;
  const list = pagesOf(state, lane);
  if (!pageHold || pageHold.project !== lane) return list;
  if (list.some(p => p.id === pageHold!.id)){
    pageHold = null;        // the reading carries it; the hold has nothing left to do
    return list;
  }
  // a board with no revision at all cannot be told stale from current, so the
  // hold ends at the first reading rather than standing on nothing
  const rev = state && Number.isFinite(state.rev) ? state.rev : Infinity;
  if (rev >= pageHold.rev){
    pageHold = null;        // new enough to know, and it does not have the page
    return list;
  }
  return [...list, { id: pageHold.id, kind: "blank" }];
}
function readPageId(lane: string){
  try { return localStorage.getItem(pageKey(lane)); } catch (err){ return null; }
}
function writePageId(lane: string, pid: string | null){
  try {
    if (pid) localStorage.setItem(pageKey(lane), pid);
    else localStorage.removeItem(pageKey(lane));
  } catch (err){}
}
// the page this project is showing: the remembered one while it is still in
// the row, and otherwise the first page of it. A project whose pages have all
// been deleted shows none, and that is an answer rather than a gap
function curPage(state: BoardReading | null, project: string){
  const lane = project || activeProject!;
  const row = pageRow(state, lane);   // and the hold ends in there when it is done
  if (!row.length) return null;
  const want = readPageId(lane);
  return row.find(p => p.id === want) || row[0];
}
// only a page that says it is blank hides the board: an unknown kind from a
// newer board still shows what this one knows how to show
function onBoardPage(state?: BoardReading){
  const st = state || lastState;
  if (!st || !st.pages) return true;   // an older board has no pages; this is the board
  const p = curPage(st, activeProject!);
  return !!p && p.kind !== "blank";
}
// whether the board's own keys are live: a blank page has no cards to walk,
// and the confirmation window owns the keyboard while it is up
function boardKeysLive(){ return !pageWarn && !pageMenu && !setOpen && !homeOpen && onBoardPage() && !clusterAskUp(); }

async function addPage(){
  if (!projectReady || draft || activeProject === DRAFT || pageBusy) return;
  pageBusy = true;
  const lane = activeProject!;
  try {
    const r = await fetch("/pages/new?project=" + encodeURIComponent(lane), { method: "POST" })
      .then(x => x.json()).catch<null>(() => null);
    if (!r || !r.id) return;
    // the revision the page landed at: readings below it are older than the
    // page, readings at or above it settle whether it is still there. A board
    // that names no revision leaves -1, which the first reading clears
    pageHold = { project: lane, id: r.id, rev: Number.isFinite(r.rev) ? r.rev : -1 };
    writePageId(lane, r.id);      // the new page is the one being looked at at once
    if (lastState) apply(lastState);
    await poll();
  } finally {
    pageBusy = false;
  }
}

// the page goes; what to look at afterwards is decided here rather than left
// to the fallback, so removing the page you are on lands you on its neighbour
// instead of always on the first one
async function dropPage(pid: string){
  if (pageBusy) return false;
  pageBusy = true;
  const lane = activeProject!;
  try {
    const row = pageRow(lastState, lane);
    const at = row.findIndex(p => p.id === pid);
    const wasOn = curPage(lastState, lane)?.id === pid;
    const r = await fetch("/pages/del?project=" + encodeURIComponent(lane) +
        "&id=" + encodeURIComponent(pid), { method: "POST" })
      .then(x => x.json()).catch<null>(() => null);
    if (!r || !r.ok) return false;
    if (pageHold && pageHold.project === lane && pageHold.id === pid) pageHold = null;
    if (wasOn){
      // the one after it takes over; the one before it when it was last in the
      // row; nothing at all when it was the only one
      const left = row.filter(p => p.id !== pid);
      const next = left[Math.min(Math.max(at, 0), left.length - 1)];
      writePageId(lane, next ? next.id : null);
    }
    if (lastState) apply(lastState);
    await poll();
    return true;
  } finally {
    pageBusy = false;
  }
}

function setPage(pid: string){
  if (!projectReady || draft || activeProject === DRAFT) return;
  if (!pageRow(lastState, activeProject!).some(p => p.id === pid)) return;
  shutPageMenu();
  writePageId(activeProject!, pid);
  if (lastState) apply(lastState);
}

// ---- the menu one dot opens ------------------------------------------------
function shutPageMenu(){
  if (!pageMenu) return;
  const back = pageMenu.dot;
  pageMenu = null;
  document.getElementById("pagemenu")!.classList.remove("on");
  if (back && back.isConnected && document.activeElement &&
      document.activeElement.closest && document.activeElement.closest("#pagemenu")) back.focus();
}
function openPageMenu(pid: string, x: number, y: number, dot: HTMLElement){
  shutPageMenu();
  const menu = document.getElementById("pagemenu")!;
  menu.textContent = "";
  const item = h("button", "pagemenuitem", "Delete page");
  item.type = "button";
  item.setAttribute("role", "menuitem");
  item.addEventListener("click", () => {
    const from = pageMenu && pageMenu.dot;
    shutPageMenu();
    openPageWarn(pid, from);
  });
  menu.appendChild(item);
  menu.classList.add("on");
  pageMenu = { pid, dot: dot || null };
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + "px";
  menu.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + "px";
  item.focus();
}

// ---- the window a deletion goes through ------------------------------------
function openPageWarn(pid: string, from: Element | null){
  if (!pageRow(lastState, activeProject!).some(p => p.id === pid)) return;
  pageWarn = { pid, project: activeProject!,
               from: from || (document.activeElement !== document.body ? document.activeElement : null) };
  document.body.classList.add("pagewarn");
  document.getElementById("pagewarnno")!.focus();
}
// the same window asks a question of the settings page (askBox): its words, its yes button's word and no
// second line, put back as the page's own when it is shut. Cancel and Escape answer false, the yes button true.
// no button holds the focus to begin with, so an Enter does nothing until one is chosen (Tab, or a press)
const pageWarnWords = { q: "", kept: "", yes: "" };
function askBox(question: string, yes: string){
  return new Promise<boolean>(resolve => {
    if (pageWarn){ resolve(false); return; }
    const q = document.getElementById("pagewarnq")!, kept = document.getElementById("pagewarnkept")!;
    const yesButton = document.getElementById("pagewarnyes")!;
    pageWarnWords.q = q.textContent!; pageWarnWords.kept = kept.textContent!; pageWarnWords.yes = yesButton.textContent!;
    q.textContent = question; kept.textContent = ""; kept.hidden = true; yesButton.textContent = yes;
    pageWarn = { pid: "", project: activeProject!, from: document.activeElement !== document.body ? document.activeElement : null, answer: resolve };
    document.body.classList.add("pagewarn");
    document.getElementById("pagewarnbox")!.focus();
  });
}
// cancelling and confirming both end here; nothing is changed on the way out
function shutPageWarn(yes = false){
  if (!pageWarn) return;
  const back = pageWarn.from, answer = pageWarn.answer;
  if (answer){
    document.getElementById("pagewarnq")!.textContent = pageWarnWords.q;
    const kept = document.getElementById("pagewarnkept")!;
    kept.textContent = pageWarnWords.kept; kept.hidden = false;
    document.getElementById("pagewarnyes")!.textContent = pageWarnWords.yes;
  }
  pageWarn = null;
  answer?.(yes);
  document.body.classList.remove("pagewarn");
  if (back && back.isConnected && typeof back.focus === "function") back.focus();
  else document.querySelector("#pagepill .pageadd")?.focus();
}
document.getElementById("pagewarnno")!.addEventListener("click", () => shutPageWarn());
document.getElementById("pagewarnyes")!.addEventListener("click", async () => {
  const pid = pageWarn && pageWarn.pid, asking = !!(pageWarn && pageWarn.answer);
  shutPageWarn(true);   // a question from the settings page gets its yes and its own words back
  if (!asking && pid) await dropPage(pid);
});
// the keys while it is up: Escape is cancel, and Tab cannot leave the two
// buttons, so the keyboard cannot wander into a board nobody can see
document.getElementById("pagewarn")!.addEventListener("keydown", e => {
  if (e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); shutPageWarn(); return; }
  // a question with no button chosen yet: Enter is nobody's answer
  if (e.key === "Enter" && !(e.target as Element).closest("button")){ e.preventDefault(); e.stopPropagation(); return; }
  if (e.key !== "Tab") return;
  const stops = [document.getElementById("pagewarnno")!, document.getElementById("pagewarnyes")!];
  const at = stops.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
});

// Escape shuts the menu wherever the keys happen to be; capture, so nothing
// else on the board answers it first
addEventListener("keydown", e => {
  if (e.key !== "Escape" || !pageMenu) return;
  e.preventDefault(); e.stopPropagation();
  shutPageMenu();
}, true);
// a press anywhere else shuts it, and so does the window moving under it
addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  if (!pageMenu) return;
  if (e.target.closest && e.target.closest("#pagemenu")) return;
  shutPageMenu();
}, true);
addEventListener("resize", () => shutPageMenu());
addEventListener("blur", () => shutPageMenu());

// ---- drawing the pill ------------------------------------------------------
// what the row held on the last draw, so a page that has just joined it can be
// told from one that was already there. Keyed by project: switching projects
// swaps the whole row at once and that is not something arriving
let pageDrawn: { project: string | null; ids: string[] } = { project: null, ids: [] };
const gentleMotion = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;
// a mark that grows in: it is put on the page with no width and no ink, and
// handed back its own size on the next frame, so the pill widens under it
// instead of arriving already wide. Two frames, because the collapsed state has
// to be painted before the transition to the open one can start
function growDot(dot: Element){
  if (!gentleMotion()) return;   // no width to interpolate and nothing to fade
  dot.classList.add("fresh");
  requestAnimationFrame(() => requestAnimationFrame(() => dot.classList.remove("fresh")));
}

// what a mark says it is: its kind, and where it stands in the row. The place
// moves when a page before it goes, so it is written from the row every time
// rather than baked in when the mark is made
function pageLabel(p: BoardPage, i: number, total: number){
  return (p.kind === "blank" ? "Blank page " : "Board page ") + (i + 1) + " of " + total;
}
function labelDot(dot: Element, p: BoardPage, i: number, total: number){
  const said = pageLabel(p, i, total);
  if (dot.getAttribute("aria-label") === said) return;
  dot.setAttribute("aria-label", said);
  dot.dataset.tip = (p.kind === "blank" ? "Blank Page " : "Board Page ") + (i + 1);
}

function pageDot(p: BoardPage, i: number, total: number){
  const dot = h("button", "pdot");
  dot.type = "button";
  dot.dataset.page = p.id;
  labelDot(dot, p, i, total);
  dot.addEventListener("click", () => setPage(p.id));
  dot.addEventListener("contextmenu", e => {
    e.preventDefault(); e.stopPropagation();
    openPageMenu(p.id, e.clientX, e.clientY, dot);
  });
  // the keyboard's way to the same menu: the menu key, and the shift F10 every
  // desktop browser maps to it
  dot.addEventListener("keydown", e => {
    if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
    e.preventDefault();
    const r = dot.getBoundingClientRect();
    openPageMenu(p.id, r.left, r.top, dot);
  });
  return dot;
}

function renderPages(state: BoardReading){
  if (!FOCUS) return;
  const pill = document.getElementById("pagepill");
  if (!pill) return;
  // no pill on the new-project landing, and none before the board has said
  // which projects there are
  const away = !projectReady || !!draft || activeProject === DRAFT;
  pill.classList.toggle("off", away);
  if (away){
    shutPageMenu(); shutPageWarn();
    document.body.classList.remove("pageblank");
    return;
  }
  const row = pageRow(state, activeProject!);
  const cur = curPage(state, activeProject!);
  // a page removed in another window takes its menu and its question with it
  if (pageMenu && !row.some(p => p.id === pageMenu!.pid)) shutPageMenu();
  if (pageWarn && !pageWarn.answer && (pageWarn.project !== activeProject || !row.some(p => p.id === pageWarn!.pid)))
    shutPageWarn();
  const blank = !onBoardPage(state);
  if (blank && editMode) setEditMode(false);   // there is no board here to arrange
  document.body.classList.toggle("pageblank", blank);
  // the plus is made once and never again. It is the leftmost thing in the
  // pill and the only one that is always there, so rebuilding it with the row
  // would take the keys off it every time a page is added: press it twice and
  // the second press would land on a button that had already been replaced
  let add = pill.querySelector<HTMLButtonElement>(".pageadd");
  if (!add){
    // no text in it: the cross is painted by the stylesheet, centred on the
    // button's own box rather than sitting on a font's baseline
    add = h("button", "pageadd");
    add.type = "button";
    add.setAttribute("aria-label", "New page in this project");
    add.dataset.tip = "New Page";
    add.addEventListener("click", addPage);
    pill.appendChild(add);
  }
  const sig = activeProject + "|" + row.map(p => p.id + ":" + (p.kind || "")).join(",");
  if (pill.dataset.sig !== sig){
    pill.dataset.sig = sig;
    // only a row this project was already showing can have gained a page; a
    // first draw and a project switch both put their marks down as they are
    const had = pageDrawn.project === activeProject ? pageDrawn.ids : null;
    // the row is reconciled by page, not rebuilt. A mark whose page is still
    // there is the same element afterwards: it keeps the keys if it had them,
    // and it is never taken out and put back, because a focused element that
    // is re-inserted is a focused element no longer. Only a page that has gone
    // takes its mark with it, and only a page that has arrived is made and
    // grown in. This matters on a poll: a page added or deleted in another
    // window arrives here as a row change like any other
    const alive = new Map([...pill.querySelectorAll(".pdot")].map(d => [d.dataset.page, d]));
    for (const [id, node] of alive){
      if (row.some(p => p.id === id)) continue;
      node.remove();
      alive.delete(id);
    }
    let mark: Element | null = null;   // the mark the next one goes after; the plus for the first
    row.forEach((p, i) => {
      let dot = alive.get(p.id);
      if (dot) labelDot(dot, p, i, row.length);
      else {
        dot = pageDot(p, i, row.length);
        if (had && !had.includes(p.id)) growDot(dot);
      }
      const want = mark ? mark.nextSibling : add.nextSibling;
      if (want !== dot) pill.insertBefore(dot, want);   // never moves one already in place
      mark = dot;
    });
    pageDrawn = { project: activeProject, ids: row.map(p => p.id) };
  }
  // the mark of the page being looked at is written on its own, so switching
  // pages never rebuilds the row under the dot that was just pressed
  for (const dot of pill.querySelectorAll(".pdot")){
    const on = !!cur && dot.dataset.page === cur.id;
    dot.classList.toggle("on", on);
    if (on) dot.setAttribute("aria-current", "page");
    else dot.removeAttribute("aria-current");
  }
  seatPagePill();
}

// Where the pill sits. Its seat is 8px inside the foot of the app the window is
// actually showing: the stage's own foot when the window is tall enough to hold
// the whole of it, the window's foot when it is not. If that seat would land on
// the card or on the rail under it, the pill steps up to sit clear above
// whichever of them reaches lowest, so it never covers either.
function seatPagePill(){
  if (!FOCUS) return;
  const pill = document.getElementById("pagepill");
  if (!pill || pill.classList.contains("off") || getComputedStyle(pill).display === "none") return;
  const stage = document.getElementById("stage");
  const gap = 8;
  const own = pill.getBoundingClientRect();
  // the foot of the app the window is actually showing: the stage's own foot
  // while the window is tall enough to hold all of it, and the window's foot
  // when it is not
  const foot = stage ? Math.min(stage.getBoundingClientRect().bottom, innerHeight) : innerHeight;
  const seat = Math.max(gap, innerHeight - foot + gap);
  let bottom = seat;
  const topAt: (b: number) => number = b => innerHeight - b - own.height;
  const rest = topAt(seat);
  // The one thing the switcher steps over is the rail, the thin track under the
  // card. It is a strip, so stepping over it costs a few pixels and leaves it
  // whole. Nothing large is ever stepped over: a region the size of the card is
  // held out of the switcher's way instead, below, because hopping the height
  // of a card is how the switcher used to end up at the top of the screen.
  const rail = document.getElementById("rail");
  if (rail){
    const r = rail.getBoundingClientRect();
    if (r.height <= 2 * own.height &&        // a footer strip, not a region
        r.bottom > rest && r.top < rest + own.height &&
        r.right > own.left && r.left < own.right)
      bottom = Math.max(bottom, innerHeight - r.top + gap);
  }
  // the invariant behind all of it, kept whatever the measurements say: the
  // foot of a workspace is never near its top, so the switcher never leaves the
  // lower half of the window
  if (topAt(bottom) < innerHeight / 2) bottom = seat;
  if (pill.style.bottom !== bottom + "px") pill.style.bottom = bottom + "px";
  reserveFootRoom(topAt(bottom) - gap);
}

// The room the switcher keeps for itself. The card is the one region that can
// reach the foot of a short window, so the card is what gives the room back: it
// is held to a height that ends above the switcher, and its reply pane scrolls
// inside whatever height that leaves. In any window tall enough to hold the
// whole board this asks for more height than the card has and nothing moves at
// all, so the board only ever gives up room it does not have.
function reserveFootRoom(floor: number){
  const card = document.querySelector("main");
  if (!card) return;
  // floor and the card top are screen pixels; the card lives in the scaled
  // stage, so its max-height is a stage-local number and the screen gap has to
  // be divided by the stage scale before it is written back
  const room = Math.max(MIN_CARD_H, Math.round((floor - card.getBoundingClientRect().top) / stageScale));
  if (card.style.maxHeight !== room + "px") card.style.maxHeight = room + "px";
}
const MIN_CARD_H = 160;   // a card is never squeezed past being a card
// leaving or entering fullscreen resizes the window, but the event that says so
// first is this one, and on some paths it is the only one: the switcher is
// re-seated on both so the foot is never a frame behind the window
addEventListener("fullscreenchange", () => { fitStage(); seatPagePill(); });

// a press anywhere on the large card, or the keyboard's focus landing in it,
// selects the card on screen where it stands, and reads it. the page is
// listened to, first, before anything on it can stop the press. in edit mode a
// press is a drag
{
  const frame = document.querySelector("main");
  const inCard: (e: Targeted<Event, MaybeElement>) => boolean = e => !editMode && (e.target === frame || !!e.target.closest?.("#sections"));
  for (const type of ["pointerdown", "focusin"] as const)
    document.addEventListener<"pointerdown" | "focusin", Targeted<PointerEvent | FocusEvent, MaybeElement>>(type, e => { if (inCard(e) && selectedId) useCard(selectedId); }, true);
}
// a double click on the bare board, the paper beside and below the panels,
// lowers the card on screen: it lets go of the caret, loses its drop shadow and
// stays, browsed. one click there does nothing. a click on a panel, the ticket
// list, a button or the card itself is not a click on the paper
document.addEventListener("dblclick", e => {
  if (e.button || editMode || homeOpen) return;
  const t = e.target;
  if (t === document.getElementById("stage") || t === document.body || t === document.documentElement) lowerShown();
}, true);
// the house leaves the board for the home page the way another tab does: the
// card on screen is no longer selected, so coming back through a tab shows it
// browsed, and a reply that landed meanwhile waits until the reader selects it
document.getElementById("homeico")?.addEventListener("click", () => unselectShown());

// browsing: the card on screen was reached without being chosen, by the arrow
// keys, a tab switch, a load or a fallback pick. selectedId still names it, so
// every key that acts on the card acts on it, but it is not selected: nothing
// on it counts as read. a click on its ticket or into it, or Enter, selects it;
// Escape puts it back. the card stands raised either way (see lowerShown in
// card-logic.js), and every showing or choosing of a card comes through here,
// so each one raises a card a double click had lowered
function setBrowsing(on: boolean){
  browsing = on;
  document.body.classList.toggle("browsing", on);
  setLowered(false);
}

// a click on a ticket, a chip or an outline entry, the caret carried along by
// a step, a new card: the card is shown and selected, and so read. opts.browse
// shows it without selecting it (browse, below). the hop a close or a snooze
// makes to the next card shows it browsed, since the board picked that card
// and the reader did not
// a card wears the typing editor once it has been shown: every row is attached
// held (makeBox), so loading the board puts no editor on the thousand cards
// nobody has looked at. the card on show is given its editor in the same turn
// it is shown, before it is drawn, as the phone's rows are (wearEditor in
// m.html), and keeps it, so going back to a card costs nothing. the phone takes
// a card's editor off again as it leaves reach; the Mac has the room to keep the
// few a sitting opens
function wearShownEditor(){
  const el = selectedId && els[selectedId];
  if (!el) return;
  const was = el.field!.formatted();
  if (el.field!.want(true) && !was) el.tick!();
}
function select(id: string, opts?: { browse?: boolean; hop?: boolean; focus?: boolean } | null){
  if (!els[id]) return;
  const chosen = !opts?.browse && !opts?.hop;
  const left = id !== shownId;   // the card on screen changes
  if (left) draftSync(true, id);   // the card left is given to the board, the card opened takes its draft, asked for alone (card-logic.js)
  cancelAutoNext();
  cardTabAfresh(els[id]);
  if (hist && hist.id !== id) histExit(hist.id);   // every card opens on its live reply
  selectedId = id; shownId = id; localStorage.setItem("selbox", id);
  handMadeMoved();
  setBrowsing(!chosen);
  if (chosen) markSeen(id);
  const b = lastState?.boxes.find(x => x.id === id);
  if (b) keepLastCard(b.project, id);
  // a chosen card is read now, so its tab drops its bold on the click, not up
  // to a poll later. the bar itself is only rebuilt when its lanes change
  if (lastState) renderTabs(lastState);
  for (const k of Object.keys(els)){
    els[k].box.classList.toggle("sel", k === id);
    els[k].toc!.classList.toggle("t-sel", k === id);
  }
  wearShownEditor();
  openAtHead(els[id]);
  // the card is laid out again now that it wears .sel. a draft it kept while it
  // was hidden may carry a stale inline height, since the guarded autosize
  // skips the write on a display:none card, so re-measure the composer once
  // here. this reflects a draft that also grew while hidden, an upload that
  // landed on it, without waiting for a keystroke. the tick guards itself, so a
  // card whose row has no field is a no-op.
  if (els[id].tick) els[id].tick();
  syncDesktopHistoryAvailability(id);
  // the card left after a send takes its real place now (releaseHeldOrder,
  // card-logic.js). a step or a jump has read this card off the list with the
  // sent card still in its place, so it is the one that stood beside it
  if (left) releaseHeldOrder();
  // the ticket rows re-render only on the board's next reading; the selection
  // shadow must move the instant of the click, so flip the class directly,
  // and bring the chosen row into the panel's view in the same breath
  for (const r of document.querySelectorAll("#tiklist .trow")){
    r.classList.toggle("on", r.dataset.id === id);
    if (chosen && r.dataset.id === id && r.classList.contains("yours")) r.classList.add("seen");
  }
  document.querySelector("#tiklist .trow.on")?.scrollIntoView({ block: "nearest" });
  if (chosen && opts?.focus) els[id].ta.focus({ preventScroll: true });
  updatePwd();
  scrollTo({ top: 0, behavior: "instant" });
  // a card switch is a new answer of a new length in the same room, so the phase
  // the last card's snap set means nothing here. once now and once on the next
  // frame, since the card was display:none until the line above
  snapCard();
  requestAnimationFrame(snapCard);
  magicSync();   // this card's magic box, or none, in place of the last card's
  cardTrailSaw();   // a step for back and forward (card-logic.js)
}
// the arrow keys and a tab switch: the card is shown and its ticket marked,
// and nothing is selected or read. the card already on screen and selected
// stays so: a lane of one card, or a tab's own key, has nowhere else to go
function browse(id: string){
  if (id === shownId && !browsing) return;
  select(id, { browse: true });
}
// the browsed card on screen becomes the selected one where it stands: nothing
// on it moves, it stands raised again if a double click had lowered it, and it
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
  if (held && held !== document.body && document.querySelector("main")?.contains(held)) held.blur();
}

// the reader is in this card's composer, by a click, the caret landing there
// or a key typed: the card on screen is selected if it was only browsed, and
// the card counts as read
function useCard(id: string){
  if (homeOpen) return;   // nor read, while the home page covers the board
  if (id === selectedId) chooseShown();
  markSeen(id);
}

function updatePwd(st?: BoardReading | null){
  st = st || lastState;
  if (!FOCUS || !st) return;
  // no selection (an empty lane): the active tab's own folder, never the global default
  const project = st.boxes.find(x => x.id === selectedId)?.project
             || (activeProject !== DRAFT ? activeProject : null);
  const dir = (st.pwds || {})[project!] || st.pwd || "";
  const p = document.getElementById("pwdline")!;
  if (p.textContent !== dir) p.textContent = dir;
}

// the lanes the bar is showing, which is what the keys walk and what counts as
// a neighbour: a closed tab is simply not among them. they stand in the
// projects' one order (projectOrder): the project the pill names first, which
// is none while a new project is choosing its folder, then the rest by their
// newest message
function rowsOf(state: BoardReading): string[]{
  const open = allRowsOf(state).filter(lane => !tabClosed(lane, state));
  return projectOrder(state, open, draft ? null : activeProject);
}

function nav(dx: number, dy: number, opts?: { focus?: boolean }){
  if (!FOCUS || !lastState) return;
  const st = lastState;
  const cur = st.boxes.find(b => b.id === selectedId) || st.boxes[0];
  if (!cur) return;
  if (dy){
    const projects = rowsOf(st);
    const oi = Math.min(Math.max(projects.indexOf(activeProject) + dy, 0), projects.length - 1);
    if (projects[oi] !== activeProject) setTab(projects[oi]);
  } else if (dx){
    const pool = walkOrder(st, viewPool(st));   // the pinned strip first, as the list shows it
    if (!pool.length) return;
    const i = pool.findIndex(b => b.id === selectedId);
    const pick = pool[(i + dx + pool.length) % pool.length];
    // a step that carries the caret into the next card's composer selects that
    // card, since the caret there is using it; a plain arrow only browses
    if (pick && opts?.focus) select(pick.id, opts);
    else if (pick) browse(pick.id);
  }
}

// keep a valid selection within the active project: fall back when the
// selected box is gone, unset, or belongs to another tab
function applySelection(state: BoardReading){
  if (!FOCUS || !state.boxes.length || draft) return;   // a choosing tab holds no card
  const pool = state.boxes.filter(b => b.project === activeProject);
  if (!pool.length){ deselect(); updatePwd(state); return; }   // an empty lane shows plain paper, never another lane's card
  if (!selectedId || !pool.some(b => b.id === selectedId)){
    // prefer a card from the tab being looked at, and only fall back to the
    // whole lane if that tab is empty, so the pick is never a deferred card
    // while the doing tab is open
    const inView = viewPool(state);
    const pick = inView.find(awaitsYou)
              || inView.find(b => !b.done && !b.parked)
              || inView[0]
              || pool.find(awaitsYou)
              || pool.find(b => !b.done && !b.parked)
              || pool[0];
    selectedId = pick.id; localStorage.setItem("selbox", selectedId);
  }
  if (hist && hist.id !== selectedId) histExit(hist.id);   // selection moved without select()
  const moved = shownId !== selectedId;
  for (const k of Object.keys(els)) els[k].box.classList.toggle("sel", k === selectedId);
  wearShownEditor();
  openAtHead(els[selectedId]);
  syncDesktopHistoryAvailability(selectedId);
  updatePwd(state);
  // a selection that arrived without going through select(), which is the first
  // load and any fallback pick, still lands on a card that was display:none a
  // moment ago and has never been measured. nobody chose it, so it is shown
  // browsed, and nothing on it is read until the reader selects it
  if (moved){ shownId = selectedId; setBrowsing(true); requestAnimationFrame(snapCard); cardTrailSaw(); }
}

function statusOf(b: BoardBox){
  if (b.bucket === "meta") return b.project === "facilitator" ? "toolmeta" : "triagemeta";
  // the left-tab group comes from the one state too: done -> Done, parked ->
  // Later, everything live -> Now
  const s = cardState(b);
  return s === "done" ? "done" : s === "parked" ? "later" : "now";
}

// ---- the two message panels -------------------------------------------------
// the panel of messages the answer was given, over the answer, and the panel of
// messages sent and not answered yet, at the card's foot, are one panel, built,
// cut, opened and filled in card-logic.js for this page and the phone alike, and
// so is the page turn that takes the one up to the other when an answer lands.
// what the desktop tells them: the panel over the answer taking or giving back
// its room re-snaps the answer's lines against it (the sent panel's own word is
// sentRoom, below, which only writes its band again), and a new answer that
// waited for a merge of the waiting bubbles is shown by asking the board again
answeredRoomChanged = snapCard;
turnAgain = () => poll();

// the chevron the top-bar history buttons draw, the phone page's same path and
// dimensions
const CHEV_PATH = '<path d="M1 5.5 5.5 1.5 10 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
function historyChevronSVG(){
  return '<svg class="histchev" width="11" height="7" viewBox="0 0 11 7"' +
         ' fill="none" aria-hidden="true">' + CHEV_PATH + "</svg>";
}

// the sent panel's room on one card: the band the answer is cut to is written
// again, for a change in the seat the band's watch would not see. the answer
// is not snapped again: the snap leaves the sent bubbles' seat out, so nothing
// they do moves the answer
function sentRoom(el: CardParts){
  if (el.bandWrite) el.bandWrite();
}

// true when a live selection touches el. intersectsNode catches a cross-boundary
// pick whose commonAncestorContainer sits outside el; collapsed/empty give false.
function boxHasSelection(el: Node){
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  for (let i = 0; i < sel.rangeCount; i++){
    const r = sel.getRangeAt(i);
    if (!r.collapsed && r.intersectsNode(el)) return true;
  }
  return false;
}

// ---- the fade and the snap ---------------------------------------------------
// two passes that hold one number between them, and they are the fragile part
// of the card. the mock ran them over three fixed panes with one fixed answer
// and no box until a send; here the answer, the card's furniture and the message
// count all vary, and every difference below is written down where it is made.
// the title is no part of either. it stands where the head's own padding puts
// it, and nothing here writes on the head or the title, so it stands on the
// same line on every page of every card whatever comes under it.

// the strip of the answer that stands below its room, measured off the wrapper
// and written in whole pixels. it is the one thing both passes below need, so it
// is worked out once here: the line the ramp is cut on and the line the snap
// counts to are the same line by construction.
// the wrapper and not the box: the box does not exist until the first send, and
// the typing bar under it stands in the same place, so the wrapper's top edge is
// the one edge that is there from the first frame.
// whole pixels, and that is not tidiness. this band becomes a gradient stop in
// the middle of the answer, and chrome does not paint a stop asked for at a
// fraction of a pixel where it was asked; at every whole number it does. the
// rounding spends at most half a pixel of the clear air over the box, and the
// snap reads the same rounded number, so the answer's last line keeps its phase
// to the pixel
// skip is a depth at the wrapper's head left out of the band: the seat of the
// sent bubbles, which the snap below does not count. scale: the screen's pixels
// to the answer's own, for the band the ramp is cut to (watchBand): the edges
// are read on screen and the mask counts in the answer's pixels, so on a stage
// drawn smaller the band read unscaled came short of the foot, by more the
// taller the row, and the answer ran on at full ink into the row's line
function boxBand(reply: Element, wrap: Element, skip = 0, scale = 1){
  const clear = parseFloat(getComputedStyle(reply).marginBottom) || 0;
  const b = (reply.getBoundingClientRect().bottom -
             (wrap.getBoundingClientRect().top + skip)) / scale + clear;
  return Math.max(0, Math.round(b));
}

// the white the answer's fade leaves over a message waiting at the card's foot,
// added to the band. the aim: the white space below the top box and
// above the bottom box uniform, and the gap not hardcoded. so it is the white
// under the grey panel at the answer's head, read off the measures that make
// that white: the room the panel's mark stands in, the step under its seat, and
// the answer's first line box down to the top of its ink. a card with no panel
// reads the mark's room off the waiting message, which is the same kind of
// panel. it moves the fade and no word, so the answer still stands still when a
// message is sent; with nothing waiting it adds nothing, and the answer runs on
// to the bar's line. less the clear air boxBand already counts, and in whole
// pixels for the reason boxBand is
function waitAir(el: Partial<CardParts>){
  const waiting = el.sentwrap && el.sentwrap.firstElementChild;
  if (!waiting || !el.reply || !el.replyview) return 0;
  const cs = getComputedStyle(el.reply);
  if (el.inkFont !== cs.font){
    // the face's own boxes and the ink of its tall letters, once for each face
    const t = document.createElement("canvas").getContext("2d")!;
    t.font = cs.font;
    const m = t.measureText("Hdlbk");
    el.inkFont = cs.font;
    el.inkFace = { up: m.fontBoundingBoxAscent, down: m.fontBoundingBoxDescent, ink: m.actualBoundingBoxAscent };
  }
  const f = el.inkFace!;
  const ink = ((parseFloat(cs.lineHeight) || 0) - f.up - f.down) / 2 + (f.up - f.ink);
  const mark = parseFloat(getComputedStyle(el.answ || waiting).marginBottom) || 0;
  const step = el.answwrap ? parseFloat(getComputedStyle(el.answwrap).paddingBottom) || 0 : 0;
  const clear = parseFloat(getComputedStyle(el.replyview).marginBottom) || 0;
  return Math.max(0, Math.round(mark + step + ink - clear));
}

// the ramp's own top edge, written on the answer as --boxband. a ResizeObserver
// and not a timer or a hook on each send: it delivers after layout and before
// paint on every frame the wrapper's height changes, a sent panel arriving or
// leaving, the row growing, a window resize, so the ramp's top edge and the
// panel's top edge are the same line on every frame rather than one frame
// behind it
function watchBand(el: CardParts){
  // --boxband is what the sent panel and the row the reader types on cover at the
  // foot of the answer: the depth the answer's own ramp is cut to. it is written
  // on the CARD and the answer inherits it, so every rule that reads --boxband
  // reads the number it always read.
  // while a sent bubble opens or is cut back the band follows it on every frame
  // (sentBand in card-logic.js), so the fade rides the bubble's top edge and
  // does not jump once it stops; a band that has not changed is not written again
  const write = () => {
    const band = sentBand(el, boxBand(el.replyview, el.pendwrap, 0, stageScale || 1) + waitAir(el));
    if (band === el.bandAt) return;
    el.bandAt = band;
    el.box.style.setProperty("--boxband", band + "px");
  };
  el.bandWrite = write;
  if (window.ResizeObserver){
    const ro = new ResizeObserver(write);
    ro.observe(el.pendwrap);
    ro.observe(el.replyview);
    // the card's own room changes with the window and with the card's furniture
    // above the body, neither of which has to touch the two above
    if (el.replyview.parentElement) ro.observe(el.replyview.parentElement);
  }
  write();
}

// how much of a scroller has gone up out of sight, written back on it as
// --upband, which is the depth the ramp at its top edge is cut to. two of them
// wear it: the answer, which dissolves under the title, and the row the reader types in,
// which dissolves under the bar's hairline.
// capped at the ramp's own depth, except on the typing row where the matching
// clear strip is added to that cap. both are read off --replyfade and --replyair
// on the element rather than typed here, so a change in the sheet is followed
// without a second number to keep in step. the reads are kept on the node once
// they land: the two depths are constants in the sheet, and a getComputedStyle
// on every scroll event would be a style recalc per frame for numbers that never
// change. only numbers are kept, though, and never an empty read: the values are
// written on the selected card and a card is built before it is selected, so the
// first read on a fresh card comes back with nothing and has to be taken again.
// whole pixels, for the reason boxBand is in whole pixels: this becomes a
// gradient stop, and chrome paints a stop asked for at a whole number where it
// was asked. it also means the property is only written on the pixels of scroll
// that change it, and none at all once the cap is reached, so a long scroll
// costs one number read and nothing written.
// nothing here can move ink: it feeds a mask, and a mask changes what is
// painted, never what is measured
function riseBand(node: HTMLElement){
  if (!node._fade || node._air == null){
    const cs = getComputedStyle(node);
    const fade = parseFloat(cs.getPropertyValue("--replyfade")) || 0;
    if (fade){
      node._fade = fade;
      node._air = node.tagName === "TEXTAREA" ? parseFloat(cs.getPropertyValue("--replyair")) || 0 : 0;
    }
  }
  const up = Math.min(Math.round(node.scrollTop), (node._fade || 0) + (node._air || 0));
  if (up === node._up) return;
  node._up = up;
  node.style.setProperty("--upband", up + "px");
  // and the mark the typing row's mask is hung on, so that row carries no mask
  // at all while nothing has gone up out of sight. the answer does not read it:
  // its mask is there for the ramp at its foot whatever the scroll is doing
  node.classList.toggle("upfade", up > 0);
}

// armed on the scroll itself, passive, since the only thing it does is read a
// number the scroll has already settled and hand it to a gradient. once at the
// start too, so a card built with its answer already part way down opens with
// the right band rather than the wrong one until the first wheel
function watchRise(node: HTMLElement){
  node.addEventListener("scroll", () => riseBand(node), { passive: true });
  riseBand(node);
}

// the same two bands for each section of the ticket list: how far the section
// has scrolled, --upband, and how far it still can, --downband, in whole pixels
// and capped at --listfade, the depth of the ramp. a section at the top of its
// scroll wears no band at the top, one at its end none at the foot, and one that
// fits none at all. a number is only written when it changes. the bands are
// read again when the rows are rebuilt and when a section changes size, since
// either moves how far it can scroll without a scroll event. this feeds a mask
// and nothing else, so it changes what is painted and never what is measured
function tickBands(pane: TicketPane){
  if (!pane._fade) pane._fade = parseFloat(getComputedStyle(pane).getPropertyValue("--listfade")) || 0;
  const up = Math.min(Math.round(pane.scrollTop), pane._fade);
  const down = Math.min(Math.max(0, Math.round(pane.scrollHeight - pane.clientHeight - pane.scrollTop)), pane._fade);
  if (up !== pane._up){ pane._up = up; pane.style.setProperty("--upband", up + "px"); }
  if (down !== pane._down){ pane._down = down; pane.style.setProperty("--downband", down + "px"); }
}
for (const pane of document.querySelectorAll<TicketPane>(".tikpane")){
  const read = () => tickBands(pane);
  pane.addEventListener("scroll", read, { passive: true });
  new MutationObserver(read).observe(pane, { childList: true });
  if (window.ResizeObserver) new ResizeObserver(read).observe(pane);
  read();
}

// the ticket list is as tall as the section on show needs, up to the most the
// holder leaves it (the stylesheet shrinks it to that, and the section scrolls
// there). the need is the section's own padding and rows, read from the rows'
// computed heights and not from a scroll height, which never reads below the
// list's present height. it is written as --tik-fit and the list takes it at
// once: no height animation, and the rows keep their own glide. it is read again
// whenever a section is drawn or shown and when the holder is sized.
// the pinned strip grows to hold every pin and never scrolls (20261204), so with many
// pins it would leave the section nothing: the list reaches past the holder's foot by what
// it lacks to keep PIN_KEEP tickets in view (--tik-grow, written on the holder, which the
// list's foot margin and the plus under it take), as far as the window has room under the
// holder, so the list reaches further down the window and the card beside it stays where it
// is. with the strip's pins gone the list ends where it did
const PIN_KEEP = 3;       // tickets the list keeps in view under the pinned strip
const PIN_FOOT = 90;      // the window's room kept clear under the holder: the new-card plus and the paper under it
function fitTicketList(){
  const list = document.getElementById("tiklist");
  const pane = list && list.querySelector('.tikpane[data-view="' + curView() + '"]');
  if (!pane) return;
  const cs = getComputedStyle(pane), rows = pane.children, first = rows[0];
  let need = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  let kept = need;
  // the pinned strip stands over the sections in the same list, margins and all
  const pins = document.getElementById("tikpins");
  if (pins && pins.classList.contains("on")){
    const ps = getComputedStyle(pins);
    const own = parseFloat(ps.height) + parseFloat(ps.marginTop) + parseFloat(ps.marginBottom);
    need += own;
    kept += own;
  }
  if (first){
    // a row is full or short (a question card under its card that does not wait on the reader), so
    // one read of each stands for all of that kind. a question card's row stands in a wrapper
    // (.qkid) exactly as tall as the row and is never the first, so the pane's children are one
    // height each all the same
    const tall = (el: Element | null) => el ? parseFloat(getComputedStyle(el).height) : 0;
    const shorts = pane.querySelectorAll(".trow.short").length;
    const fullRow = pane.querySelector(".trow:not(.short)");
    const fullH = fullRow ? tall(fullRow) : tall(first), shortH = shorts ? tall(pane.querySelector(".trow.short")) : 0;
    const gap = parseFloat(cs.rowGap) || 0;
    need += (rows.length - shorts) * fullH + shorts * shortH + (rows.length - 1) * gap;
    // the first PIN_KEEP rows as they stand, a wrapper as tall as its row, with their gaps
    const top = Array.from(rows).slice(0, PIN_KEEP);
    kept += top.reduce((sum, el) => sum + tall(el), 0) + (top.length - 1) * gap;
  }
  const fit = Math.ceil(need) + "px";
  if (list.style.getPropertyValue("--tik-fit") !== fit) list.style.setProperty("--tik-fit", fit);
  fitPinGrow(list, Math.min(need, kept));
}
// --tik-grow: what the list lacks, with the holder's foot as its limit (it reaches --list-air past it), to
// show `want`, as far as the window has room under the holder: the window's foot, or the next box under
// the holder across the list, each PIN_FOOT clear
let pinGrow = 0;
function fitPinGrow(list: HTMLElement, want: number){
  const holder = document.getElementById("tickets");
  if (!holder) return;
  const air = parseFloat(getComputedStyle(holder).getPropertyValue("--list-air")) || 0;
  const most = holder.clientHeight - list.offsetTop + air;
  const at = holder.getBoundingClientRect();
  let room = window.innerHeight - at.bottom - PIN_FOOT;
  // the other boxes (REGION_SEL, below, which this runs before it is declared)
  for (const el of document.querySelectorAll<HTMLElement>("main, #rail, #magic1, #magic2, #magic3, #magic4, #goalbox")){
    if (el.classList.contains("region-off") || getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.height >= 1 && r.top >= at.bottom - 1 && r.left < at.right && r.right > at.left) room = Math.min(room, r.top - at.bottom - PIN_FOOT);
  }
  const on = !!document.getElementById("tikpins")?.classList.contains("on");
  const grow = on ? Math.max(0, Math.min(Math.ceil(want - most), Math.floor(room))) : 0;
  if (grow === pinGrow) return;
  pinGrow = grow;
  holder.style.setProperty("--tik-grow", grow + "px");
}
if (window.ResizeObserver && document.getElementById("tickets")) new ResizeObserver(fitTicketList).observe(document.getElementById("tickets")!);

// every answer must end evenly against its box: the answer's room snaps down to
// a whole number of its own text lines, so the last visible line always sits at
// the same depth of the fade band. that snap is the whole reason the fade reads
// clean: it stands the line the ramp is cut on on a whole line of type, so a
// whole line's ink always lies inside the ramp and always dissolves to nothing.
// the room's foot is the band and not the answer's own bottom edge, because on
// this card the box is laid over the answer: the room runs from the answer's
// first line down to the 3.5px of clear air above the box's top edge, and that
// 3.5 is the answer's own margin-bottom read off the sheet rather than typed in
// here, so the two feet are one measure by construction.
// the remainder is spent as a margin at the foot of the answer's scroller, the
// one measure this writes. it lifts the scroller's foot, and the fade with it,
// so the room ends on a whole line and the spare space stands as white just
// above the box. nothing above the scroller is touched: the title stands where
// the head's padding puts it, and the air under it is the sheet's own (--first-gap),
// the same on every card at every window height. the band is no part of it:
// boxBand reads the margin as the clear air, so lifting the foot by the remainder
// moves the line the ramp is cut on by that much and leaves the band itself as
// it was
//
// two differences from the mock, and both are the real board being variable
// where the sheet was fixed.
// the mock walks every .reply on its page. here that is 259 answers, all but one
// of them inside a card that is display:none, whose every rect reads zero. so
// this walks the one card on screen, which is also the only one whose numbers
// mean anything.
// the mock has four moments to run at, because nothing else on its page can
// change. here the answer's room also changes when the reader switches cards and
// when a new reply lands, so those call it too. the sent bubbles at the foot are
// left out of the room altogether, so nothing they do calls it. the panel over
// the answer open or running does not let it run: re-snapping mid fold would
// slide the answer's lines under the reader while the panel moves, and a panel
// cut back returns to the height it was snapped against
function snapCard(){
  if (!FOCUS) return;
  const el = els[selectedId!];
  if (!el || !el.box.classList.contains("sel")) return;
  // the title is fitted to its two lines first (fitTitle, card-logic.js), since
  // the head it stands in is part of the room measured below
  fitTitle(el.titleEl);
  // the sent bubbles at the foot are not counted at all: the answer is snapped
  // against the bar under them as though their seat stood empty, so a send, a
  // merge or a bubble opened never moves it (the person's word:
  // the answer is a thing of its own, and nothing the
  // bubbles do is a reason for it to move). the fade at its foot still ends
  // over the bubbles (--boxband, with waitAir's white), which is a mask and
  // moves no ink
  const seat = el.sentwrap ? el.sentwrap.getBoundingClientRect().height : 0;
  // the panel of answered messages above the answer: while it stands open, or
  // moves, the answer keeps the
  // phase it was snapped to with the panel cut, so opening moves the answer
  // down by the panel's growth on the panel's own curve and nothing more, and
  // cutting it back always brings the answer back to the same line. the panel
  // says so itself once its run has landed
  const answ = el.answ;
  if (answ && (answ.classList.contains("open") || answ.classList.contains("motion"))) return;
  // the snap reads the answer at its own top, the state every gap is measured in.
  // a card scrolled down is left as it stands: the line grid it was snapped to at
  // the top rides with the scroll, so re-snapping against the scrolled lines would
  // only slide the visible line by the difference between two viewport measurements
  if (el.replyview && el.replyview.scrollTop > 1) return;
  const r = el.reply;            // the answer prose, a block inside the scroller
  const view = el.replyview;     // the scroller that owns the scroll and the fades
  // the last run's margin is taken off before a single measurement is taken, so
  // every run reads the sheet's own column and not the one the last run left
  view.style.marginBottom = "";
  const cs = getComputedStyle(r);
  const vcs = getComputedStyle(view);
  const line = parseFloat(cs.lineHeight);
  const rect = view.getBoundingClientRect();
  if (!line || !rect.height) return;     // a card that is not laid out yet
  // an answer with no ink has no line grid to snap to, so it stands where the
  // sheet puts it
  if (![...r.children].some(n => n.getBoundingClientRect().height > 2)) return;
  // the room is the answer's first line down to the cut. the panel above the answer
  // rides inside this same scroller, so the height it holds is room the prose
  // does not have, and so is the scroller's own air at its head (--first-gap,
  // which keeps the title's gap); the run-out at the foot is the scroll's own and no
  // part of it either. subtracting them leaves the whole number of lines the ramp
  // needs. the screen's pixels are turned into the answer's own, as the band is
  // (watchBand): the stage is drawn smaller in a short window, and a room read
  // on screen was counted in lines of the answer's own size, which left the cut
  // anywhere between two lines
  const S = stageScale || 1;
  const answH = (answ && el.answwrap) ? el.answwrap.getBoundingClientRect().height / S : 0;
  const room = rect.height / S - boxBand(view, el.pendwrap, seat, S) - answH - parseFloat(vcs.paddingTop || 0);
  // less than a line of room has no whole line to end on, and the answer stands
  // as the sheet puts it
  if (room < line) return;
  const rem = room % line;
  // the remainder is always spent at the foot: the scroller's own foot margin
  // grows by it, so the answer ends on a whole line and the white it leaves goes
  // just above the box, a little less than a line at the most and different from
  // one card to the next. it is never spent at the head, since that is the air
  // under the title, which is the same on every card. a remainder within half a
  // pixel of nothing or of a whole line is left alone, as it was
  if (rem > 0.5 && rem < line - 0.5) view.style.marginBottom = (parseFloat(vcs.marginBottom) + rem).toFixed(2) + "px";
}

// fmt and replyFull are shared with the phone page in card-logic.js; the short
// reply variant is the desktop's own
function replyShort(b: BoardBox){ return b.replyShort == null ? replyFull(b) : b.replyShort; }

// how many older replies the card holds, the live one excluded: the board's
// own count, and the length of the list GET /history hands the stepper, since
// one rule on the board decides both. It rides in with the card, so the marks
// are right in the frame the card first draws in instead of a history request
// later, and the list that arrives says the same thing rather than taking them
// away again. b.replies counts progress notes as well and is no answer to
// this. A board too old to send the count answers none here, and the history
// request the open card makes still fills the marks in as it used to
function olderReplies(b: BoardBox){ return Math.max(b.olderReplies || 0, 0); }

function build(state: BoardReading){
  const sections = document.getElementById("sections")!;
  const toc = document.getElementById("toc")!;
  for (const [key, label] of SECTIONS){
    const group = h("div", "toc-group");
    const bucketRow = h("div", "toc-bucket");
    bucketRow.appendChild(h("span", null, label));
    if (METAS.includes(key)){   // the plus lives in the left bar: the page shows one box at a time
      const plus = h("button", "tocadd", "＋");
      plus.setAttribute("aria-label", "new box");
      plus.dataset.tip = "New Box";
      plus.addEventListener("click", () => {
        const metaProject = metaProjectOf(key);
        if (metaProject) newCard(metaProject, "mac-outline-plus");
      });
      bucketRow.appendChild(plus);
    }
    group.appendChild(bucketRow);
    toc.appendChild(group);
    tocGroups[key] = group;

    const shead = h("div", "bucket " + key);
    shead.appendChild(h("h2", null, label));
    shead.appendChild(h("span", "rule"));
    const cnt = h("span", "tag", "");
    shead.appendChild(cnt);
    sections.appendChild(shead);
    const list = h("div");
    sections.appendChild(list);
    secEls[key] = { list, cnt };
  }

  // the cards are made with the two lists out of the page and put back once. a
  // card is display:none until it is shown, so nothing measured on one while it
  // is made means anything, and each measure taken with the lists in the page
  // laid the whole page out again: several times a card, thousands of times on
  // a board of a thousand cards
  const outside = [sections, toc].map<[HTMLElement, ParentNode, ChildNode | null]>(el => [el, el.parentNode!, el.nextSibling]);
  for (const [el] of outside) el.remove();
  composeSync(state.boxes);   // each card's line is worked out from the board's count of its sends
  state.boxes.forEach((b, i) => makeBox(b, i, state));
  addRows();
  for (const [el, parent, next] of outside) parent.insertBefore(el, next);
  landFocus();
}

// one box + its outline entry, inserted at its position within its section
function makeBox(b: BoardBox, i: number, state: BoardReading){
  noteDoing("card");
    const entry = h("div", "toc-entry");
    entry.appendChild(h("span", "tage"));
    // the outline shows the card's id as its number
    entry.appendChild(h("span", "tnum", (b.id === "0" || b.id === "t0" || isStandIn(b.id)) ? "•" : b.id));
    entry.appendChild(h("span", "tdot"));
    entry.appendChild(h("span", "ttitle", b.title));
    entry.addEventListener("click", () => {
      if (FOCUS) select(b.id);
      else document.getElementById("box-" + b.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const box = h("article", "box" + (b.bucket === "meta" ? " metabox" : ""));
    box.style.animationDelay = (i * 22) + "ms";
    box.id = "box-" + b.id;

    // The card's own top bar stands above the head. Its flexible left-hand item
    // is the phone page's reply-history control; defer and close stay on the
    // right. It belongs to the card, so each card keeps its own history state.
    const topbar = h("div", "topbar");
    /* Worktree selector UI, intentionally dormant. The card and server retain
       their worktree data and endpoints; this block is kept intact so the old
       selector can be restored without reconstructing its behavior.
    const branch = h("span", "branch");
    // the fork starts hidden and the redraw below uncovers it once the lane's
    // names have landed. this way round on purpose: a lane with no repository
    // never shows a fork at all, not even for the one frame before the answer
    // arrives, which is the whole complaint being fixed here
    branch.classList.add("norepo");
    const wtpick = h("span", "wtpick");
    wtpick.setAttribute("role", "button");
    wtpick.tabIndex = 0;
    wtpick.setAttribute("aria-haspopup", "listbox");
    wtpick.setAttribute("aria-expanded", "false");
    wtpick.innerHTML = WT_ICON;
    const bname = h("span", "bname");
    wtpick.appendChild(bname);
    branch.appendChild(wtpick);
    const wtmenu = h("div", "wtmenu");
    wtmenu.setAttribute("role", "listbox");
    topbar.append(branch, wtmenu);
    */
    const branch: HTMLElement | null = null, bname: HTMLElement | null = null, wtpick: HTMLElement | null = null, wtmenu: HTMLElement | null = null;
    const histctl = h("div", "histctl");
    histctl.setAttribute("role", "group");
    histctl.setAttribute("aria-label", "reply history");
    const histUp = h("button", "histbtn older");
    histUp.type = "button";
    histUp.setAttribute("aria-label", "older reply");
    histUp.dataset.tip = "Older Reply (Ctrl + Shift + Up)";
    histUp.innerHTML = historyChevronSVG();
    const histDown = h("button", "histbtn newer");
    histDown.type = "button";
    histDown.setAttribute("aria-label", "newer reply");
    histDown.dataset.tip = "Newer Reply (Ctrl + Shift + Down)";
    histDown.innerHTML = historyChevronSVG();
    const histPos = h("span", "histpos");
    // The marks are set here, before this card has ever been shown, so a card
    // that already holds older replies draws them in its first frame rather
    // than fading them in once a history request has answered. The card is
    // display:none until it is the selected one, and a class written while it
    // is starts no transition, so the fade is left for history that genuinely
    // arrives on a card already on screen.
    const hasHistory = olderReplies(b) > 0;
    box.classList.toggle("hashist", hasHistory);
    histctl.setAttribute("aria-hidden", hasHistory ? "false" : "true");
    histUp.disabled = !hasHistory;
    histDown.disabled = true;
    histctl.append(histPos, histDown, histUp);
    histUp.addEventListener("click", () => histStep(b.id, 1));
    histDown.addEventListener("click", () => histStep(b.id, -1));
    // the working clock is placed with the chips below, in the sun's square.
    // apply() turns it on with the ticket's own green
    const cardSpin = makeCardSpinner();
    box.appendChild(topbar);

    const head = h("div", "head");
    // the remove cross now renders on every card, not just meta boxes, so all cards share one design
    const x = h("button", "xbtn", "×");
    x.setAttribute("aria-label", "done");
    x.dataset.tip = SECTION_CHIP_TIPS.done;
    x.addEventListener("click", e => {
      e.stopPropagation();
      if (chipOff(x) || chipHeld()) return;   // a done card: the cross has nothing left to do; a card just hopped in is not the press's
      // dismiss this card from the center and its ticket from the list at once,
      // and jump to the next ongoing chat, so no extra click is needed
      boardCloseCard(b.id);
    });
    topbar.appendChild(x);   // the done mark is an item of the bar now, not a pinned corner
    // the card's own number, its id
    head.appendChild(h("span", "num", b.id));
    const titleEl = h("span", "title", omniCardTitle(b.title));   // Omni Card #N on the card itself
    titleEl.tabIndex = 0;
    // clicking or tabbing into the title starts an inline rename
    titleEl.addEventListener("mousedown", () => editTitle(b.id, { fromClick: true }));
    titleEl.addEventListener("focus", () => { if (!titleEl.isContentEditable) editTitle(b.id); });
    titleEl.addEventListener("paste", pasteIntoTitle);
    head.appendChild(titleEl);
    const wstat = h("span", "wstat");
    head.appendChild(wstat);
    // orange archive button: defers the card into the deferred tab (parks it)
    const arc = h("button", "arcbtn");
    arc.setAttribute("aria-label", "defer to the deferred tab");
    arc.dataset.tip = SECTION_CHIP_TIPS.deferred;
    arc.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
    arc.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(arc) && !chipHeld()) toggleFlag(b.id, "park"); });
    // the bar reads, from its left edge, the cross, the moon, the cloud and the
    // sun, the four sections in order from the last to the first, then the reply
    // history at the right end; the keyboard goes through them in that order
    topbar.appendChild(arc);
    const dock = dockChip("dockbtn", b.id);
    topbar.appendChild(dock);
    const sun = sunChip("sunbtn", b.id);
    topbar.appendChild(sun);
    // the working clock follows the four, and the bar's grid seats it in its
    // own section's cell
    topbar.appendChild(cardSpin);
    // the reply history is the last of the bar, at its right end
    topbar.appendChild(histctl);
    box.appendChild(head);


    const body = h("div", "body");
    // the answer's own scroller, and the two things that ride inside it: the panel
    // holding what the answer was given, and the answer itself. the panel is the
    // first line of the scroll, so it leaves under the title as the reader scrolls
    // down exactly as the first paragraphs do, and the fades and the run-out below
    // stay on this one element that owns the scroll
    const replyview = h("div", "replyview");
    const reply = h("div", "reply cardmd");
    reply.dataset.raw = replyFull(b);
    replyDraw({ reply }, b, reply.dataset.raw);
    // the seat the panel holding what this answer was given is mounted into. it
    // is built with the card and stands empty until the board has a batch to
    // show for the reply the card is showing, so nothing is ever inserted
    // between the title and the answer on the frame the panel arrives, and an
    // empty seat takes no room of its own
    const answwrap = h("div", "answwrap");
    const meta = h("div", "meta");
    // transient notes (send failures) get their own span
    const metaNote = h("span");
    meta.append(metaNote);
    // the foot of the card: one wrapper laid over the answer, holding the send
    // failure note, the seat of the panel of sent messages, and the bar. the
    // seat stands empty and takes no room until something is sent
    const pendwrap = h("div", "pendwrap");
    const sentwrap = h("div", "sentwrap");
    armSeatEnd(sentwrap);
    // the files picked for the next message, over the typing row
    const tray = h("div", "tray");
    const bottombar = h("div", "bottombar");
    const clipfile = h("input", "clipfile");
    clipfile.type = "file";
    clipfile.accept = CardMarkdown.ATTACHMENT_ACCEPT;
    clipfile.multiple = true;
    clipfile.tabIndex = -1;
    clipfile.setAttribute("aria-hidden", "true");
    const clip = h("button", "clipbtn");
    clip.type = "button";
    clip.setAttribute("aria-label", "attach a file");
    clip.dataset.tip = "Attach File";
    clip.innerHTML = CLIP_ICON;
    const compose = h("div", "compose");
    const ta = h("textarea");
    ta.rows = 1;
    composePlace(ta, composeLine(b.id));
    const send = h("button", "sendbtn");
    send.type = "button";
    send.setAttribute("aria-label", "send");
    send.dataset.tip = "Send (Enter)";
    send.innerHTML = SEND_ICON;
    compose.append(ta, send);
    bottombar.append(clipfile, clip, compose);
    pendwrap.append(meta, sentwrap, tray, bottombar);
    // the column: the scroller holding the answered panel over the answer, and laid
    // over the answer at the card's floor the sent panel and the row the reader types in
    replyview.append(answwrap, reply);
    body.append(replyview, pendwrap);
    box.appendChild(body);

    const sec = statusOf(b);
    // slot in where the state array says this box belongs; during the initial
    // build the next box does not exist yet, so this appends in order. the next
    // box of the section is looked for from this one on, not by sorting every
    // box into its section for each card made
    let nextB;
    for (let k = state.boxes.indexOf(b) + 1; k < state.boxes.length && !nextB; k++)
      if (statusOf(state.boxes[k]) === sec) nextB = state.boxes[k];
    const nextEl = nextB && els[nextB.id];
    if (nextEl && nextEl.box.parentNode === secEls[sec].list){
      secEls[sec].list.insertBefore(box, nextEl.box);
      tocGroups[sec].insertBefore(entry, nextEl.toc!);
    } else {
      const addRow = secEls[sec].list.querySelector(":scope > .addrow");
      if (addRow) secEls[sec].list.insertBefore(box, addRow);
      else secEls[sec].list.appendChild(box);
      tocGroups[sec].appendChild(entry);
    }

    // the row's typed formatting, on when the setting says so. it is
    // wired before anything is hung on the field, because the field keeps one
    // public face whichever of the two it is wearing and the handle is what
    // carries a listener across a change of face. enter is the card's own
    // command here, so only shift enter is a new line for the list to carry.
    // the row is held: it wears the editor once its card has been shown
    // (wearShownEditor), as the phone's rows do
    // the words speech to text has heard so far take room in the row as typed
    // words do, so the row is measured again each time they change (tick)
    const field = ComposeFormat.attach(ta, { held: true, newline: e => e.shiftKey,
      placeholder: () => composeLine(b.id), heard: () => tick() });
    // [[ in the row offers the cards' titles (card-logic.js)
    cardLinkPicker(ta, () => b.id);

    // the row's own autosize: back to auto, then up to the content, and the css
    // max-height caps it. the square's seat, its coming and going, and the ramp
    // at the row's head are read off the same keystroke, so the four can never
    // be a frame apart. the ramp is read here as well as on the scroll because a
    // keystroke at the cap moves the field's scroll without the wheel touching
    // it, and the height going to auto and back in the two lines above resets
    // that scroll under it
    const tick = () => {
      // a card that is not the selected one is display:none in focus mode, so
      // nothing on it is laid out and its field, or its editor scroller when the
      // row wears its formatted face, measures a zero height. an async caller
      // that lands after the reader has switched away, a web font settling or an
      // upload finishing, would then write that zero over a retained draft's
      // kept height and leave one line behind until the next keystroke. skip the
      // write while the row has no box; select() re-measures it on the way back.
      // clientHeight reads the active scroller through the field's own proxy, so
      // it is the visible surface that is checked and not the hidden textarea,
      // and offsetParent catches a display:none anywhere above it.
      if (!ta.offsetParent || !ta.clientHeight) return;
      // the words heard so far stand faint on a layer over the plain field and
      // are not in its scroll height, so the layer's own height is asked too
      ta.style.height = "auto";
      ta.style.height = Math.max(ta.scrollHeight, ComposeFormat.heardHeight(ta)) + "px";
      pageStep("pipeStep", () => pipeStep(b.id));   // past the cap, the row's second step and the response piped out
      // past the cap, words written at the end bring the row's foot with them,
      // as the phone's row does (revealCaret in m.html). the field's own reveal
      // stops at the caret's line and leaves the bottom padding out of sight,
      // the line pressed on the card's edge and the square, which is seated for
      // a row at its foot, standing a padding above it
      // while words are being dictated the box follows them itself, wherever the caret
      // is and unless the reader has scrolled up (ComposeFormat.dictating)
      if (ta.scrollHeight > ta.clientHeight + 1 && ta.selectionEnd === ta.value.length &&
          ComposeFormat.focused(ta) && !ComposeFormat.dictating(ta)) ta.scrollTop = ta.scrollHeight;
      pageStep("seatSquare", () => seatSquare(ta, send));
      send.classList.toggle("show", ta.value.trim().length > 0 || traySendable(els[b.id]) || arrowAgainFor(b.id));
      pageStep("riseBand", () => riseBand(ta));
      pageStep("dropBand", () => dropBand(ta));
    };
    ta.addEventListener("input", () => {
      cancelAutoNext();
      tick();
      pageStep("draftSave", () => draftSave(b.id));   // kept on this Mac as it is typed (card-logic.js)
    });
    // a focus moves no scroll inside the field, so a caret put at the end of a
    // draft past the cap by the keys (Enter, Tab, the place keys, a draft just
    // restored) would stand out of sight: the rule above is asked once more a
    // frame later, after a click has put the caret where it fell
    ta.addEventListener("focus", () => requestAnimationFrame(tick));
    // a click into the composer or a key typed there is using the card
    readOnCompose(ta, b.id, useCard);
    // and each change typed or moved in it holds the card back from the agents
    watchTyping(ta, b.id);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(tick);
    tick();
    // picked, pasted or dropped, a file goes into the tray and starts uploading
    wireAttachmentTransfer(ta, files => trayAdd(b.id, files));
    ta.addEventListener("keydown", e => composerEnter(e, b.id));
    // both controls swallow the press while the box has the focus, the way the
    // chat bar does it, so the caret never leaves the words
    send.addEventListener("pointerdown", e => { if (ComposeFormat.focused(ta)) e.preventDefault(); });
    send.addEventListener("click", () => composerArrow(b.id));
    // the plus hands the press straight to the hidden picker, and what comes
    // back goes into the tray, the same place a dropped or pasted image goes,
    // so a picked file and a dropped one land in exactly one place
    clip.addEventListener("pointerdown", e => { if (ComposeFormat.focused(ta)) e.preventDefault(); });
    clip.addEventListener("click", () => clipfile.click());
    clipfile.addEventListener("change", () => {
      const files = [...(clipfile.files || [])];
      clipfile.value = "";   // so the same file picked twice fires twice
      trayAdd(b.id, files);
    });
    head.addEventListener("click", () => {
      if (box.classList.contains("done") || box.classList.contains("waiting") || box.classList.contains("parked"))
        box.classList.toggle("peek");
    });

    /* Worktree selector event wiring, intentionally dormant with its UI above.
    // the worktree list, one per card and reaching only into its own bar, so
    // opening one card's list can never write another card's name. the names
    // are the lane's own, fetched from git through /worktrees and never typed:
    // a worktree name has to point at a worktree that exists
    wtpick.addEventListener("click", async e => {
      e.stopPropagation();   // or the document handler below shuts it again
      const open = !wtmenu.classList.contains("open");
      wtmenu.classList.toggle("open", open);
      wtpick.setAttribute("aria-expanded", open ? "true" : "false");
      if (!open) return;
      const wt = await laneWorktrees(b.project);
      wtmenu.textContent = "";
      for (const n of wt.names){
        const row = h("button", null, n);
        row.type = "button";
        wtmenu.appendChild(row);
      }
    });
    wtpick.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " "){ e.preventDefault(); wtpick.click(); }
    });
    wtmenu.addEventListener("click", async e => {
      const row = e.target.closest("button");
      if (!row) return;
      e.stopPropagation();
      shutWtMenu(wtpick, wtmenu);
      // the name lands on the card and not only on the label: the server holds
      // it, so a reload or another window shows the same name. the poll below
      // writes the label back from the state either way
      bname.textContent = row.textContent;
      await fetch("/worktree?box=" + encodeURIComponent(b.id) +
                  "&name=" + encodeURIComponent(row.textContent),
                  { method: "POST" }).catch(() => {});
      poll();
    });
    */

    els[b.id] = { box, reply, replyview, meta, metaNote, histctl, histPos, histUp, histDown,
                  ta, send, wstat, toc: entry, tage: entry.querySelector(".tage"), sec,
                  titleEl, tocTitle: entry.querySelector(".ttitle"), sun, dock, arc, x,
                  topbar, cardSpin, branch, bname, wtpick, wtmenu, hasWt: false, hasHistory,
                  historyVersion: null,
                  // answ is null until the card shows a reply the board recorded
                  // a batch for, and null again the moment it shows one it did
                  // not. answId is the name of the reply the panel is drawn for,
                  // which is what a poll compares against
                  answwrap, answ: null, answId: null,
                  // sent is null until something is sent and null again the moment
                  // the answer to it lands. sentItems is what it was drawn from,
                  // each message with where it stands with the agent, which a
                  // send adds to before the board's next reading says so
                  sentwrap, sent: null, sentKey: "", sentItems: [],
                  pendwrap, bottombar, clip, clipfile, tick, field,
                  // the tray's files, in the order they were picked, and a send
                  // pressed while some were still uploading (trayAdd, in card-logic.js)
                  tray, trayItems: [], trayHold: null };
    const sentCard = els[b.id];
    sentCard.sentRoom = () => sentRoom(sentCard);
    // the files of the card's row taken down while this page was open (trayDrop), then
    // the words and files left unsent on this card before a reload or a close
    trayUnpark(sentCard, b.id);
    draftRestore(sentCard, b.id);
    syncOmniCard(els[b.id], b);
    paintSectionChips(els[b.id], b);
    // the ramp's top edge follows the wrapper from the card's first frame, panel
    // or no panel, so it is armed here and not when a panel is built
    watchBand(els[b.id]);
    // and the ramps at the head of the two things that scroll on this card: the
    // answer under the title, and the row the reader types in under the bar's hairline
    watchRise(replyview);
    watchRise(ta);
    armDropBand(ta);

    // Tab on the card walks the title, the text box and the card and nothing else (cardTab),
    // and no other part of the card is a stop of the browser's own Tab (quietStops); a
    // press on the card starts that walk afresh (cardTabAfresh)
    box.addEventListener("keydown", e => cardTab(e, b.id, el => el.ta.focus()));
    box.addEventListener("pointerdown", () => cardTabAfresh(els[b.id]), true);
    quietStops(els[b.id]);
    watchTitle(els[b.id]);
}

// "+" row under each meta section: one click = new box owned by that section,
// its first message names it
function addRows(){
  for (const key of METAS){
    const addRow = h("div", "addrow");
    const addBtn = h("button", "addbtn", "＋ new box");
    addBtn.addEventListener("click", () => {
      const project = metaProjectOf(key);
      if (project) newCard(project, "mac-section-plus");
    });
    addRow.appendChild(addBtn);
    secEls[key].list.appendChild(addRow);
  }

}

// land the cursor in a box the user just created
function landFocus(){
  const fb = localStorage.getItem("focusbox");
  if (fb && els[fb]){
    localStorage.removeItem("focusbox");
    if (FOCUS) select(fb);
    else els[fb].box.scrollIntoView({ block: "center" });
    editTitle(fb, { keepOnLeave: true });   // the window losing the focus a moment later must not name it
  }
}

// one way to make a card, for the plus buttons and the new card key alike. The card opens on the
// press, ready to name, before the board has made it: the page draws it from a stand-in (macStandBox),
// asks the board in the background under one operation id (so a try sent again never makes a second
// card), and the board's own card takes the stand-in's place when it answers (macCreateLanded). Its
// ticket wears the ring and is faint until then; on this machine that is a moment
async function newCard(project: string, how: string, small = false){
  // how says what made the card, for the board's log (src, see CREATE_SRC in server.py)
  const op: MacCreate = { id: newOpId(), project, src: how, ts: Date.now(), tries: 0, state: "pending" };
  macCreates.push(op);
  macCreatesSave();
  const rec = macStandBox(op);
  handMadeNote(rec.id);   // left with nothing typed, it is dropped (handMadeLeave)
  if (small){
    // the small card shows it, with its name open, in place of the card it showed
    miniGo(rec.id); miniEditPending = rec.id;
    handMadeMoved();
  } else localStorage.setItem("focusbox", rec.id);
  if (lastState){
    lastState.boxes = macWithStands(lastState.boxes);
    apply(lastState);   // the card is drawn and its name takes the caret in the press
  }
  macCreateRun(op);
}

// ---- a new card the board has not made yet ---------------------------------
// kept with the page (localStorage), so one made just before a reload is asked for again under the
// same id, and drawn from a stand-in record that every reading is laid under
const MAC_CREATES_KEY = "pendcreates";
const MAC_CREATE_GIVE_UP_MS = 15 * 60 * 1000;
let macCreates: MacCreate[] = (() => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(MAC_CREATES_KEY) || "[]");
    return Array.isArray(kept) ? kept.filter(o => o && typeof o.id === "string" && typeof o.project === "string") : [];
  } catch (e) { return []; }
})();
// what was typed on a card not made yet is kept only for the cards still to be made
standForget("*", new Set(macCreates.map(o => standId(o.id))));
// a stand-in left selected by an earlier page is not this page's to open
if (isStandIn(localStorage.getItem("focusbox"))) localStorage.removeItem("focusbox");
const macStands = new Map<string, BoardBox>();
let macCreatesWoke = false;
const macCreating = new Set<string>();
function macCreatesSave(){
  try { localStorage.setItem(MAC_CREATES_KEY, JSON.stringify(macCreates)); } catch (e) {}
}
function macStandBox(op: MacCreate){
  let rec = macStands.get(op.id);
  if (!rec){ rec = standRecord(op.project, op.id, op.ts) as unknown as BoardBox; macStands.set(op.id, rec); }
  (rec as HostBox).standIn = op.state === "pending" ? "pending" : "failed";
  // the list is narrowed to the open workspace (poolScope): the card stands in the one that is open
  const open = lastState && op.project === activeProject ? curWs(lastState) : null;
  if (open && rec.ws === undefined) rec.ws = open.id;
  return rec;
}
// the cards the board is making, after the last card of their project's open section, as the board
// will place a new card: a new array, so the reading held is not changed
function macWithStands(boxes: BoardBox[]){
  const waiting = macCreates.filter(o => !o.drop);
  if (!waiting.length) return boxes;
  const out = boxes.slice(), have = new Set(boxes.map(b => b.id));
  for (const op of waiting){
    const rec = macStandBox(op);
    if (have.has(rec.id)) continue;
    let at = -1;
    out.forEach((b, i) => { if (b.bucket === "meta" && b.project === op.project) at = i; });
    out.splice(at + 1, 0, rec);
  }
  return out;
}
function macCreateOf(stand: string){ return macCreates.find(o => standId(o.id) === stand); }
// the board is asked until it answers, the way an unsent message is: the same id every time, a
// longer wait between tries, and after fifteen minutes the ticket wears the red arrow. a card left
// empty is never asked for again: its receipt says whether the request already out made it
async function macCreateRun(op: MacCreate){
  if (macCreating.has(op.id)) return;
  macCreating.add(op.id);
  try {
    for (;;){
      if (!macCreates.includes(op) || op.state !== "pending") return;
      if (op.drop){ await macCreateSettle(op); return; }
      if (Date.now() - op.ts > MAC_CREATE_GIVE_UP_MS){ macCreateFailed(op, false, ""); return; }
      op.tries++;
      op.tried = Date.now();
      let r: Response | null = null;
      try {
        r = await fetch("/create?project=" + encodeURIComponent(op.project) + "&op=" + encodeURIComponent(op.id) + "&src=" + encodeURIComponent(op.src),
          { method: "POST", signal: AbortSignal.timeout(OP_TRY_MS) });
      } catch (e) { r = null; }
      if (!macCreates.includes(op) || op.state !== "pending") return;
      if (r){
        const said: { ok?: boolean; id?: string; error?: unknown } | null = await r.json().catch((): null => null);
        if (r.ok && said && said.ok && said.id){ macCreateLanded(op, said as OpResult); return; }
        if (r.status === 400 || r.status === 409 || r.status === 413){ macCreateFailed(op, true, said); return; }
      }
      await new Promise(done => setTimeout(done, backoffMs(op.tries)));
    }
  } finally { macCreating.delete(op.id); }
}
// a card left empty before the board answered (macDropCreate): the board's receipt (askReceipt, card-logic.js)
// says whether the request already out made it. made, and it is discarded; not made, asked once its last try
// is surely over (MAC_CREATE_SETTLED_MS), and nothing is left of it; no answer, and it is asked again
const MAC_CREATE_SETTLED_MS = 30 * 1000;
async function macCreateSettle(op: MacCreate){
  for (let n = 1; macCreates.includes(op); n++){
    const asked = Date.now();
    const said = await askReceipt(op.id);
    if (!macCreates.includes(op)) return;
    if (said && said.status === "applied" && said.result && said.result.id){ macCreateLanded(op, said.result); return; }
    if (said && said.status === "unknown" && asked - (op.tried || op.ts) > MAC_CREATE_SETTLED_MS){
      macCreates = macCreates.filter(o => o !== op);
      macCreatesSave();
      return;
    }
    await new Promise(done => setTimeout(done, said ? Math.max(1000, (op.tried || op.ts) + MAC_CREATE_SETTLED_MS - Date.now() + 500) : backoffMs(n)));
  }
}
function macCreateFailed(op: MacCreate, refused: boolean, said: { error?: unknown } | null | string){
  op.state = "failed"; op.refused = refused;
  // one left empty that did not get through is simply gone: it is not drawn or spoken of again
  if (op.drop){ macCreates = macCreates.filter(o => o !== op); macCreatesSave(); return; }
  macCreatesSave();
  macStandBox(op);
  if (lastState) apply(lastState);
  if (refused && typeof said === "object") createRefused(said);
}
// the arrow on a card that did not get through asks the board again
function macCreateAgain(stand: string){
  const op = macCreateOf(stand);
  if (!op || op.state === "pending") return;
  op.state = "pending"; op.refused = false; op.ts = Date.now(); op.tries = 0;
  macCreatesSave();
  macStandBox(op);
  if (lastState) apply(lastState);
  macCreateRun(op);
}
// the reader left the card with nothing in it before the board had made it (handMadeLeave asks
// the board to discard, and the gate hands it here): it is dropped on this machine, never shown
// again and never asked for again. a request already out may still have reached the board, so the
// operation stays, marked, and is settled by the board's receipt (macCreateSettle): a card the board
// made is discarded then. one never sent, or turned down by the board, is surely not there and is removed
function macDropCreate(stand: string){
  const op = macCreateOf(stand);
  if (!op) return;
  handMade.delete(stand);
  standForget(stand);
  if (op.tries > 0 && !op.refused){ op.drop = true; op.state = "pending"; }
  else macCreates = macCreates.filter(o => o !== op);
  macCreatesSave();
  if (op.drop) macCreateRun(op);
  // not inside the pass that asked: the card leaves on the next turn
  setTimeout(() => {
    macStands.delete(op.id);
    if (miniEditPending === stand) miniEditPending = null;
    if (localStorage.getItem("focusbox") === stand) localStorage.removeItem("focusbox");
    if (selectedId === stand) deselect();
    if (lastState){ lastState.boxes = lastState.boxes.filter(b => b.id !== stand); apply(lastState); }
  }, 0);
}
standHooks.drop = macDropCreate;
// messages typed to a card are still going up (a Done pressed early waits for them)
standHooks.busy = real => (els[real]?.sendsOut || 0) > 0;
// the name typed in a card the board has not made yet is on its ticket, as the board's own title will be
standHooks.named = (stand, name) => {
  const op = macCreateOf(stand), rec = op && macStands.get(op.id);
  if (!rec || rec.title === name) return;
  rec.title = name;
  if (lastState) renderCarousel(lastState);
};
// the board made the card: the stand-in is the board's card where it stands. the record takes what the
// board made (its id, its place), the card and its outline entry are renamed, and what was typed, the
// name typed and the messages waiting for it go with it
function macCreateLanded(op: MacCreate, result: OpResult){
  macCreates = macCreates.filter(o => o !== op);
  macCreatesSave();
  const stand = standId(op.id), rec = macStands.get(op.id) as HostBox | undefined, real = result.id!;
  macStands.delete(op.id);
  if (!op.drop) macMiniLanded(stand, real);
  // left empty before the board made it: discarded as every card left empty is (handMadeLeave), so a
  // discard that does not get through is asked again at the next move
  if (op.drop){
    handMadeNote(real);
    handMadeMoved();
    return;
  }
  if (!rec || !els[stand]){
    handMadeNote(real);
    if (rec) standForget(stand);
    if (lastState) lastState.boxes = lastState.boxes.filter(b => b.id !== stand);
    if (localStorage.getItem("focusbox") === stand) localStorage.setItem("focusbox", real);
    poll();
    return;
  }
  const name = standKept(stand).name;
  const typed = handMade.get(stand);
  handMade.delete(stand);
  handMadeNote(real);
  if (typed) handMadeTyped(real);
  const later = standLanded(stand, real);
  // a reading that came before the answer already brought the board's own copy: the stand-in is the card,
  // and a file put in the copy goes on in it (trayCarry)
  const twin = els[real];
  if (twin && twin !== els[stand]){
    twin.field?.detach();
    dropAnswered(twin, null);
    twin.sentRoom = null;
    dropSent(twin);
    trayCarry(twin, els[stand]);
    trayDrop(twin);
    twin.box.remove(); twin.toc!.remove();
    delete els[real];
  }
  if (lastState) lastState.boxes = lastState.boxes.filter(b => b === (rec as unknown) || b.id !== real);
  Object.assign(rec, result.card || {}, { id: real });
  delete rec.standIn;
  if (name) rec.title = name;
  const el = els[stand];
  els[real] = el; delete els[stand];
  el.box.id = "box-" + real;
  if (el.trayItems!.length) el.trayCard = real;   // a send held for its files goes to the board's card
  const num = el.toc!.querySelector(".tnum");
  if (num) num.textContent = real;
  if (selectedId === stand){ selectedId = real; localStorage.setItem("selbox", real); }
  if (shownId === stand) shownId = real;
  if (localStorage.getItem("focusbox") === stand) localStorage.setItem("focusbox", real);
  // what was typed to a card not made yet goes up now (the gate sends the stand-in's id on as the board's)
  if (lastState) apply(lastState);
  handMadeMoved();
  // a Done, a pin or a flag pressed while the card was on its way is done to it now
  standReplay(real, later);
  poll();
}
// the small card showing the stand-in keeps its box and what is typed in it: the box takes the
// board's id, and the card it shows, and its name being opened, follow
function macMiniLanded(stand: string, real: string){
  if (miniEls[stand] && !miniEls[real]){ miniEls[real] = miniEls[stand]; delete miniEls[stand]; }
  // the list's order is kept under the new id, so a box that holds the caret is not moved
  const list = document.querySelector<HTMLElement>("#magic2 .mlist");
  if (list?.dataset.order) list.dataset.order = list.dataset.order.split(",").map(id => id === stand ? real : id).join(",");
  if (miniId === stand) miniGo(real);
  if (miniEditPending === stand) miniEditPending = real;
}
// a reload sends the cards still to be made again, once the first reading is drawn
function macCreatesWake(){
  for (const op of macCreates) if (op.state === "pending") macCreateRun(op);
}

// a card the board turned down (an answer with its error, not one that never came): the
// pop-up says so, with OK and "Report to developer"
function createRefused(r: { error?: unknown } | null){
  if (!r || typeof r.error !== "string") return;
  const said = "The card could not be made: " + r.error;
  openReport({ step: "card: the board turned it down", reason: said, error: r.error }, { notice: said });
}

// a new card in the open project: command+T (boardShortcutActions.create) and the plus
// under the ticket list both make it here, so the plus's card is the key's,
// in the same place and with the same focus
function newCardHere(e?: Event){
  if (!projectReady || draft) return;
  newCard(activeProject!, (e && e.type === "click" ? "mac-plus" : "mac-key") + createKeys(e));
}
const tikNew = document.getElementById("tiknew")!;
tikNew.innerHTML = PLUS_ICON;
tikNew.addEventListener("click", newCardHere);

// a card made by hand and left with no title and nothing in its box is removed
// (handMadeMoved, card-logic.js). the cards on screen are not left: the one the board
// shows, the one just made and not yet drawn, none while the home page covers the board,
// and the one the small card shows. a card of another project is not on screen however
// it came to be selected: a card that lands after the reader has moved to another
// project is gone as it lands. a send waiting for the last spoken words (Dictation.wire's
// held) is a message the board has not got yet, and holds the card too
handMadeView = {
  shown: () => {
    const on: string[] = [];
    if (homeOpen) return on;
    const here = (id: string) => { const b = lastState?.boxes.find(x => x.id === id); return !b || b.project === activeProject; };
    const making = localStorage.getItem("focusbox");
    if (shownId && here(shownId)) on.push(shownId);
    if (making && here(making)) on.push(making);
    if (miniId) on.push(miniId);
    return on;
  },
  more: id => {
    const el = miniEls[id];
    return (!!el && (!!el.ta.value.trim() || (el.title.isContentEditable && !!el.title.textContent.trim()))) ||
      (!!dictation && dictation.held(id));
  },
};
addEventListener("pagehide", e => { if (!e.persisted) handMadeMoved(true); });

// a copied line ends in a break that the title's wrapping hides, leaving the caret no spot to draw at.
// the words go in as far as the title's two lines hold them (titleRoomAt, card-logic.js)
function pasteIntoTitle(e: ClipboardEvent & { currentTarget: HTMLElement }){
  if (!e.currentTarget.isContentEditable) return;
  const words = e.clipboardData && e.clipboardData.getData("text/plain");
  if (!words) return;
  e.preventDefault();
  const line = words.replace(/^\s*[\r\n\u2028\u2029]\s*|\s*[\r\n\u2028\u2029]\s*$/g, "")
    .replace(/\s*[\r\n\u2028\u2029]\s*/g, " ");
  const room = line && titleRoomAt(e.currentTarget, line);
  if (room) document.execCommand("insertText", false, room);
}

// editTitle is shared with the phone page in card-logic.js. the desktop's
// keyboard path through the title, Tab commits and moves on and Escape hands
// focus back to the composer, is switched on here
keyboardTitle = true;

// Enter and the card's send arrow each send and stay on their first press.
// Their separate second presses inside this window move after confirmation.
let autoNext: number | null = null;
const AUTONEXT_MS = 0;   // future user setting: quiet time after a send before moving on
const ENTER_AGAIN_MS = 700;
let enterAgain: EnterIntent | null = null;   // transient by design; a reload never revives a move
function enterViewKey(id: string){
  const ws = lastState && curWs(lastState);
  return [id, activeProject, curView(), ws ? ws.id : ""].join("|");
}
function clearEnterAgain(intent = enterAgain){
  if (!intent) return;
  clearTimeout(intent.timer);
  intent.active = false;
  if (enterAgain === intent) enterAgain = null;
  if (intent.source === "arrow") els[intent.id]?.tick!();
}
function arrowAgainFor(id: string){
  return !!(enterAgain?.active && !enterAgain.advance && enterAgain.source === "arrow" &&
    enterAgain.id === id && enterViewKey(id) === enterAgain.view &&
    Date.now() <= enterAgain.deadline);
}
function cancelAutoNext(){
  clearTimeout(autoNext); autoNext = null;
  clearEnterAgain();
}
function scheduleDesktopAdvance(id: string, intent: EnterIntent | null = null){
  clearTimeout(autoNext);
  autoNext = setTimeout(() => {
    autoNext = null;
    if (intent){
      const valid = intent.active && enterAgain === intent && intent.advance &&
        enterViewKey(id) === intent.view;
      clearEnterAgain(intent);
      if (!valid) return;
    }
    boardAdvance(id);
  }, AUTONEXT_MS);
}
// the move a double Enter's second press makes, and control+shift+enter makes
// at once: to the card that most recently started waiting, with the caret in its composer
function boardAdvance(id: string | null){
  if (FOCUS && selectedId === id) jumpNextYellow(id, { focus: true });
}
function armEnterAgain(id: string, source = "enter"){
  cancelAutoNext();
  const intent: EnterIntent = {
    id, source, view: enterViewKey(id), deadline: Date.now() + ENTER_AGAIN_MS,
    delivered: false, advance: false, active: true, timer: null,
  };
  intent.timer = setTimeout(() => {
    if (enterAgain === intent && !intent.advance) clearEnterAgain(intent);
  }, ENTER_AGAIN_MS);
  enterAgain = intent;
  if (source === "arrow") els[id]?.tick!();
  return intent;
}
function askEnterAdvance(id: string, source = "enter"){
  const intent = enterAgain;
  if (!intent || !intent.active || intent.source !== source || intent.id !== id || enterViewKey(id) !== intent.view) return false;
  if (intent.advance) return true;
  if (Date.now() > intent.deadline) return false;
  intent.advance = true;
  clearTimeout(intent.timer);
  if (source === "arrow") els[id]?.tick!();
  if (intent.delivered) scheduleDesktopAdvance(id, intent);
  return true;
}
function composerArrow(id: string){
  if (arrowAgainFor(id) && askEnterAdvance(id, "arrow")) return;
  const el = els[id];
  if (!el?.ta.value.trim() && !traySendable(el) && !speechHeard(id)) return;
  // a send that waits on its files arms no second press: it goes by itself once
  // the files are stored
  const intent = trayOwed(el) ? null : armEnterAgain(id, "arrow");
  doSend(id, { advance: false, enterIntent: intent });
}
function composerEnter(e: KeyboardEvent, id: string){
  const now = controlShiftEnter(e);
  if (e.key !== "Enter" || (e.shiftKey && !now) || e.altKey || imeKey(e) || bareControlEnter(e)) return;
  e.preventDefault();
  if (e.repeat) return;
  const el = els[id];
  if (!el) return;
  // control+shift+enter is a double Enter pressed at once: the send, then the
  // move once the board has the message
  if (!el.ta.value.trim() && !traySendable(el) && !speechHeard(id)){
    if (askEnterAdvance(id)) return;
    cancelAutoNext();
    if (now) boardAdvance(id);
    return;
  }
  const intent = trayOwed(el) ? null : armEnterAgain(id);
  doSend(id, { advance: false, enterIntent: intent });
  if (intent && now) askEnterAdvance(id);
}

// jumpNextYellow and stampText live in card-logic.js, shared with the phone page

// writing to a done, docked or parked card takes it back to doing. /send clears docked and parked
// on the server for every sender. The done flag is read here before the send
// and flipped after the message is in, so a flip that fails can never eat it
function undone(id: string){
  fetch("/done?box=" + encodeURIComponent(id) + "&v=0", { method: "POST" })
    .then(() => poll()).catch(() => {});
}

// the message as this board has always carried a file: the words, then the
// file's address on a line of its own, which is what the box held when the
// address was written into it. the phone puts its pictures ahead of the words
// (trayMessage), and a sent bubble on either page shows the files over the
// words whichever way round they came (sentOrder)
function deskMessage(el: CardParts, typed: string){
  const urls = el.trayItems!.filter(it => it.state === "done").map(it => it.url);
  return [typed, ...urls].filter(Boolean).join("\n");
}

// whether speech to text still has words for a card's reply box that are not in it
// (Dictation.wire's pending): the faint words heard so far, a listening still open,
// which a send ends, or the last words of a listening that has just ended
function speechHeard(id: string){
  const el = els[id];
  return !!dictation && !!el && dictation.pending({ box: id, ta: el.ta });
}

async function doSend(id: string, opts: DeskSendOpts){
  opts = opts || {};
  const el = els[id];
  // a send that waited for the last spoken words comes back here once they are in, with
  // the box and the files it took at the press (late): nothing is taken from the box
  // again, since what is in it now is the next message's
  const late = opts.late;
  if (late && !el) return;
  const typed = late ? "" : ComposeFormat.outgoing(el.ta.value);
  if (!late && !typed && !traySendable(el) && !speechHeard(id)) return;
  const to = { box: id, ta: el.ta };
  const speech = !late && !!dictation && dictation.waits(to);
  // a file still on its way and words still to come from speech to text: the words stay in the
  // row and go with their files the moment the last one lands (trayLanded)
  if (speech && trayBusy(el)){ trayHoldSend(id, opts); return; }
  if (!late && !speech && (trayOwed(el) || outboxAhead(id))){
    // a file still on its way does not hold the message. it leaves the row at once and stands in
    // the sent panel with its files under their marks, faded until the board has it, and is
    // posted as a send that waited for its last words when its files are stored (deskRelease).
    // a send pressed while an earlier one of this card still waits on its files stands behind
    // it, with no files of its own to wait for, and goes after it: the card's messages keep the
    // order they were pressed in. the files leave the tray with the words, their uploads going on
    const place = sectionShown(id);
    const followView = captureSentView(id);
    const dictated = ComposeFormat.dictated(el.ta);
    // where the dictation begins among the words, which the desk lays out first, so it is
    // where it begins in the message with its files after it too
    const from = dictated ? ComposeFormat.dictatedFrom(el.ta) : -1;
    holdListOrder(id);   // the card keeps its place on screen while the reader is on it
    const motion = armSentMotion(el);
    el.ta.value = "";
    composeTurn(id, el);   // a send gives the empty box its next line
    const rec = outboxStart(el, id, newOpId(), typed, { dictated, ...(from >= 0 ? { from } : {}) });
    draftClear(id);     // and the kept draft with them
    el.tick!();
    queueFatCaret();
    const item = sentLaunch(el, typed, deskRoute(id, dictated, false) + (dictated ? sentFromQuery(from) : ""), dictated,
      { op: rec.op, pend: rec, durable: true, held: true, viaFrom: from });
    composeMark(item);   // taken back or refused, it steps the line back
    rec.press = { place, followView, advance: opts.advance !== false };
    motion?.play();
    outboxAttached(rec);
    return;
  }
  if (speech){
    // speech to text still has words for the box, or an earlier send of this card is
    // waiting for its words: the box clears now, as at any send, and the message is
    // drawn at once as it stands (the faint words in it as black ones, the last words
    // not in yet); it waits for the last words, which take the place of what it
    // shows, and then goes as one, to this card whichever card is on screen then (a
    // send behind an earlier one goes after it)
    const urls = el.trayItems!.filter(it => it.state === "done").map(it => it.url);
    const held = wordsHeldTake(el.ta, typed => [typed, ...urls].filter(Boolean).join("\n"));
    const grey = dictation.heard(to);   // before wait, which takes the faint words
    // its own last words are still coming, not only an earlier send's it waits behind
    const coming = dictation.pending(to);
    const press = wordsHeldMessage(held, grey, coming);
    // where the card stands at the press: the message goes where the card is put during the wait
    const place = sectionShown(id);
    const followView = captureSentView(id);
    holdListOrder(id);   // the card keeps its place on screen while the reader is on it
    // armed while the row and its faint words still show, played once the bubble stands
    const motion = /\S/.test(press.text) ? armSentMotion(el) : null;
    let item: SentItem | null = null, came = null as string | null;
    // a message of the card's that waits on its files goes first
    const finish = (words: string) => { outboxWhenClear(id, () => doSend(id, { ...opts, late: { held, words, place, item: item!, followView } })); };
    dictation.wait(to, words => { if (item) finish(words); else came = words; });
    el.ta.value = "";
    composeTurn(id, el);   // a send gives the empty box its next line
    trayTake(el);       // the files that went leave the tray with the words
    draftClear(id);     // and the kept draft with them
    el.tick!();
    // the caret stood among the words, the grey ones after it, often lines up a tall
    // box; the row emptied with no input event, so the block caret is laid again
    queueFatCaret();
    item = sentLaunch(el, press.text, "/send?box=" + encodeURIComponent(id) + (press.dictated ? "&via=dictation" + sentFromQuery(press.from) : ""),
      press.dictated, { viaFrom: press.from });
    composeMark(item);   // no words, taken back or refused, it steps the line back
    item.held = true;   // not tried until its last words are in
    if (coming && /\S/.test(press.text)){
      item.late = true;   // its bubble says so (Transcribing, sentSign)
      dictation.sentOut(to);   // and the record button's ring stops, the paperclip dimmed until they land
    }
    motion?.play();
    if (came !== null) finish(came);
    return;
  }
  const said = late ? wordsHeldMessage(late.held, late.words) : null;
  const text = said ? said.text : deskMessage(el, typed);
  if (!text){
    // the finished message is empty: its bubble is taken away and nothing is sent
    if (late && late.item) sentAway(el, late.item);
    return;
  }
  // words speech to text put in the box still in it at the press: the board
  // keeps the message as dictated, and its bubble wears the microphone
  const dictated = said ? said.dictated : ComposeFormat.dictated(el.ta);
  // and where the dictation begins among them: the words come first in what the desk sends
  const from = !dictated ? -1 : said ? said.from : ComposeFormat.dictatedFrom(el.ta);
  // a send held for its last words that lands after the card was put in Done, Docked
  // or Deferred leaves it there: the board is told (stay) and nothing reopens it. A
  // send pressed on a card in one of them, and not moved since, brings it back as ever
  const stays = !!late && sectionShown(id) !== late.place;
  const reopen = !stays && boxDone(id);   // before the send; the poll below clears the flag
  const followView = late && late.followView ? late.followView : captureSentView(id);
  if (!late) holdListOrder(id);   // the card keeps its place on screen while the reader is on it
  // the words leave the row at the press and stand in the sent panel; one that
  // does not get through stays there under its mark, and the cross gives them back
  const motion = late ? null : armSentMotion(el);
  if (!late){
    el.ta.value = "";
    composeTurn(id, el);   // a send gives the empty box its next line
    trayTake(el);       // the files that went leave the tray with the words
    draftClear(id);     // and the kept draft with them
    el.tick!();
  }
  // The empty arrow remains tappable while its first delivery is in flight.
  const send = el.send;
  send.disabled = !opts.enterIntent || opts.enterIntent.source !== "arrow";
  // the message comes into a bubble of its own at the press, faded and cut to
  // its preview, under any bubble already standing, which is cut back if it
  // stood open; the two join once they stand in one place (sentCoalesce). it is
  // faded until the board has saved it, which is what would be lost if the
  // page closed now. it goes under an operation id of its own, so the arrow on
  // a failed one sends it again without it ever landing twice
  const route = "/send?box=" + encodeURIComponent(id) + (dictated ? "&via=dictation" + sentFromQuery(from) : "") + (stays ? "&stay=1" : "");
  // a send that waited for its last words has its bubble from the press: it takes the finished words
  // in place, and is a send of its own again only when the bubble is gone
  const stood = late && late.item && sentFill(el, late.item, text, dictated, route, from);
  const sentItem = stood && late!.item ? late!.item : sentLaunch(el, text, route, dictated, { viaFrom: from });
  if (!late) composeMark(sentItem);   // taken back or refused, it steps the line back
  motion?.play();
  sentItem.landed = () => {
    if (sentItem.durable) outboxDone(sentItem.op!);   // the board has it: nothing of it is kept
    if (followView()) renderCarousel(lastState!);
    if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
    if (reopen) undone(id);   // the message is in; the flip rides behind it
    poll(!document.hidden);   // drawn in slices between the frames, so the roll of the words keeps its frames
  };
  try {
    const result = await sentTry(sentItem);
    if (result === "landed"){
      // the board has it: Delivered, at full ink, until the board says more. the
      // list is marked as the one on screen, so the reading behind this brings
      // nothing it does not already hold, and a reading asked for before the
      // board had it may not take it away again
      sentLanded(el, sentItem);
      sentItem.landed();
      if (opts.enterIntent){
        opts.enterIntent.delivered = true;
        if (opts.enterIntent.active && opts.enterIntent.advance)
          scheduleDesktopAdvance(id, opts.enterIntent);
      } else if (opts.advance !== false){
        cancelAutoNext();
        scheduleDesktopAdvance(id);
      }
    } else {
      sentFailed(el, sentItem, result === "refused");
      if (opts.enterIntent) clearEnterAgain(opts.enterIntent);
    }
  } finally {
    el.send.disabled = false;
  }
}
// where a send of the large card is posted, without its id
function deskRoute(id: string, dictated: boolean, stays: boolean){
  return "/send?box=" + encodeURIComponent(id) + (dictated ? "&via=dictation" : "") + (stays ? "&stay=1" : "");
}
// a tap on a button of the Stopped box (card-logic.js stepAnswerBox, stepAnswerPage): the words on the
// button are the person's own message, posted to the card as /send with via=allow or via=another and
// the step it answers, under an operation id of its own like any send, so the board marks that step
// answered and the agent is told. it stands in the sent panel at once, faded until the board has it;
// one that does not get through wears the fail mark and the arrow sends it again by the same route.
// nothing is taken from the typing row, and the card does not move on to the next one: the person
// stays to see the agent go on. the board turning it down (the step is not waiting any more) gives
// the buttons back
async function deskPick(id: string, step: string, via: "allow" | "another", text: string){
  const el = els[id];
  if (!el){ stepPickClear(id, step); return; }
  const followView = captureSentView(id);
  holdListOrder(id);   // the card keeps its place on screen while the reader is on it
  const route = "/send?box=" + encodeURIComponent(id) + "&via=" + via + "&step=" + encodeURIComponent(step);
  const item = sentLaunch(el, text, route, false, { pick: { card: id, step } });
  item.landed = () => {
    if (followView()) renderCarousel(lastState!);
    if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
    poll(!document.hidden);
  };
  const result = await sentTry(item);
  if (result === "landed"){
    sentLanded(el, item);
    item.landed();
  } else sentFailed(el, item, result === "refused");
}
Object.assign(stepAnswerPage, { send: deskPick });
// a send that waited on its files has them all stored: it is posted as a send that waited for its
// last words, as the message it always was, its files after its words. the bubble it was drawn
// as at the press takes the finished message in place. it keeps the record until the board has it
function deskRelease(rec: OutboxSend, text: string){
  const el = els[rec.box];
  // its card is not there: it waits for it (outboxAttach), and nothing is let go
  if (!el){ rec.attached = false; rec.released = false; return; }
  if (!el.sentItems.some(m => m.op === rec.op)) deskRestored(rec);
  const item = el.sentItems.find(m => m.op === rec.op);
  if (!item){ rec.attached = false; rec.released = false; return; }
  const press = rec.press || { place: sectionShown(rec.box), followView: captureSentView(rec.box), advance: false };
  // the words are the record's typed ones, which the desk lays out first: where the dictation began
  // among them is where it begins in the whole message
  const held: WordsHeld = { row: rec.typed, at: rec.typed.length, dictated: !!rec.extra.dictated,
    from: typeof rec.extra.from === "number" ? rec.extra.from : -1, lead: 0, build: () => text };
  doSend(rec.box, { advance: press.advance, late: { held, words: "", place: press.place, item, followView: press.followView } });
}
// the cross on a send that was waiting on its files: its bubble goes, and the words and the files go
// back in the typing row, after what is there and never over it
function deskBack(rec: OutboxSend, back: OutboxBack){
  const el = els[rec.box];
  if (!el) return;
  const item = el.sentItems.find(m => m.op === rec.op);
  if (item) sentAway(el, item);
  outboxReturn(el, rec.box, back);
}
// a send kept from before a reload is drawn as at the press, faded under its files, and is posted
// again when its files are stored. its card must be there
function deskRestored(rec: OutboxSend): "yes" | "wait" {
  const el = els[rec.box];
  if (!el) return "wait";
  if (el.sentItems.some(m => m.op === rec.op)) return "yes";
  const dictated = !!rec.extra.dictated, from = typeof rec.extra.from === "number" ? rec.extra.from : -1;
  sentLaunch(el, rec.typed, deskRoute(rec.box, dictated, false) + (dictated ? sentFromQuery(from) : ""), dictated,
    { op: rec.op, pend: rec, durable: true, held: true, viaFrom: from });
  rec.press = { place: sectionShown(rec.box), followView: captureSentView(rec.box), advance: false };
  return "yes";
}
Object.assign(outboxPage, {
  layout: "desk",
  redraw: (rec: OutboxSend) => { const own = els[rec.box]; if (own && own.sentItems.some(m => m.op === rec.op)) syncSent(own, own.sentItems); },
  ready: deskRelease,
  restored: deskRestored,
});
// the sends that were waiting on their files when the page last went are read back with their
// files, and go on where they were
outboxLoad();
// the arrow and the cross on a message of this page that did not get through,
// on the large card and on the small one alike (sentRetry, sentCross)
function sentMarkAct(el: Partial<CardParts>, id: string, act: string){
  // the arrow and the cross of a send that is waiting on its files are the files' own
  if (outboxAct(id, act, { back: deskBack })) return;
  const item = (el.sentHeld || []).find(m => m.op === id);
  if (!item) return;
  if (act === "retry") sentRetry(el, item);
  else if (act === "cross") sentCross(el, item);
  else if (act === "report" && item.refused) openReport(sentRefusedReport(item.why));
}

// ---- older replies --------------------------------------------------------
// control shift up steps the selected card back through its past agent
// replies, control shift down returns toward live: histStep, histExit and
// histList are shared with the phone page in card-logic.js

function setDesktopHistoryAvailability(id: string, hasHistory: boolean){
  const el = els[id];
  if (!el || el.hasHistory === hasHistory) return;
  if (!hasHistory && hist && hist.id === id) histExit(id);
  el.hasHistory = hasHistory;
  el.box.classList.toggle("hashist", hasHistory);
  el.histctl!.setAttribute("aria-hidden", hasHistory ? "false" : "true");
  el.histUp.disabled = !hasHistory;
  el.histDown.disabled = true;
}

async function syncDesktopHistoryAvailability(id: string){
  const el = els[id];
  if (!el) return;
  const raw = el.reply.dataset.raw;
  const version = el.historyVersion;
  const list = await histList(id);
  // A reply or note can land while the history request is in flight. Only the
  // result for the still-current card version may change its controls.
  if (els[id] !== el || el.reply.dataset.raw !== raw || el.historyVersion !== version) return;
  // A request that failed knows nothing about this card and must not take the
  // marks off a card the board itself said has older replies; the poll after
  // it asks again. Only an answer the board gave may change them.
  if (list === HIST_UNKNOWN) return;
  setDesktopHistoryAvailability(id, list.length > 0);
}

// the whole draw at once, for the first reading and the page's own redraws (a
// click, a key, a tab). it draws over a sliced draw still under way, which then
// stops where it stands
function apply(state: BoardReading){
  drawGen++;
  const pass = applyPass(state);
  while (!pass.next().done);
}

// the timed refresh's draw: the same pass, a few ms at a time in the idle time
// between the page's frames, so a frame never waits on more than one slice of
// it (a control+S scroll moves the words from those frames). a draw begun
// after it, whole or sliced, stops it where it stands, since that one draws
// everything again. false when it was stopped
const DRAW_SLICE_MS = 3;
let drawGen = 0;
async function applySliced(state: BoardReading){
  const gen = ++drawGen;
  const pass = applyPass(state);
  for (;;){
    // the page turning over a new answer is not drawn through: the rest of the
    // reading, down to the ticket list's own redraw, waits for the glide to land
    if (turnsGoing()){
      await turnsLanded();
      if (gen !== drawGen) return false;
    }
    const left = await drawIdle();
    if (gen !== drawGen) return false;
    const end = performance.now() + Math.min(DRAW_SLICE_MS, left);
    let step;
    do step = pass.next(); while (!step.done && performance.now() < end && !turnsGoing());
    if (step.done) return true;
  }
}
// the next stretch of idle time between frames and how long it has, or, where
// the browser has no idle callback, the next task
function drawIdle(){
  if (typeof requestIdleCallback === "function")
    return new Promise<number>(done => requestIdleCallback(idle => done(Math.max(1, idle.timeRemaining())), { timeout: 200 }));
  return new Promise<number>(done => setTimeout(() => done(DRAW_SLICE_MS), 0));
}

// the titles every card had at the last pass, and a count that moves when one of them did or a card
// came or went. A link in a reply and a message in the two panels show the title the card it names
// has now (cardTitleNow), from the reading the page holds, so this is read off that reading: which
// in a draw made before the page takes a reading up is the reading before it, as the links have
// always been
let drawnTitles = new Map<string, string | undefined>(), drawnTitlesRev = 0;
function titlesRevision(){
  const cards: readonly HostBox[] = lastState ? lastState.boxes : [];
  let moved = drawnTitles.size !== cards.length;
  // a card that came as another went, in the same reading, is a new id in the map even with no title
  if (!moved) for (const b of cards) if (drawnTitles.get(b.id) !== b.title || !drawnTitles.has(b.id)){ moved = true; break; }
  if (moved){
    drawnTitlesRev++;
    drawnTitles = new Map(cards.map(b => [b.id, b.title] as const));
  }
  return drawnTitlesRev;
}

// the draw, as a pass that stops after each card and between the parts drawn
// after them, so apply can run it whole and applySliced a slice at a time
function* applyPass(state: BoardReading): Generator<undefined, void, unknown>{
  const onBoard = new Set(state.boxes.map(b => b.id));
  composeSync(state.boxes);   // the board's count of each card's sends, which its line is worked out from
  for (const id of Object.keys(els)){    // deleted boxes leave the page
    if (!onBoard.has(id)){
      if (hist && hist.id === id) hist = null;
      delete histCache[id];
      // the row's typed formatting is held by the formatter as well as by this
      // card, so the card takes it with it: without this the editor and the
      // removed card stay reachable for the rest of the page's life
      els[id].field?.detach();
      // and the watches on its two panels' sizes go with it
      dropAnswered(els[id], null);
      els[id].sentRoom = null;
      dropSent(els[id]);
      // its uploads are let go, and its files wait for the card's next row (trayDrop)
      trayDrop(els[id]);
      els[id].box.remove(); els[id].toc!.remove(); delete els[id];
    }
  }
  // and so does its kept draft, after the row's last word on the way out
  draftKeep(onBoard);
  // and a send still waiting on its files, which has nowhere to land
  if (onBoard.size) outboxCards(onBoard);
  // a project on a server whose link has been down for 30 seconds is faded,
  // on every reading and at once on a switch to it or away
  showRemoteFade(remoteFaded(state, activeProject!));
  // a project whose folder the board cannot find says so, with the way to find it
  showFolderTrouble(state, activeProject!, folderHost());
  // a selection carried over from another lane (a reload into an empty lane,
  // or the selected card's lane changing) never renders on this tab
  if (FOCUS && selectedId && activeProject !== DRAFT){
    const sb = state.boxes.find(x => x.id === selectedId);
    if (!sb || sb.project !== activeProject) deselect();
  }
  yield;

  // scroll anchor: whatever you're typing in (else the box under the viewport
  // center — what you're reading) must not move when boxes above fold/expand.
  // Focus mode shows one box, so there is nothing to anchor against.
  let anchorEl = null, anchorTop = 0;
  if (!FOCUS){
    // whatever is being typed in, which is the plain field or the editor the
    // typed formatting puts in its place
    const typing = document.activeElement;
    const focusEl = typing && (typing.tagName === "TEXTAREA" ||
      (typing.closest && typing.closest(".cffield"))) ? typing : null;
    anchorEl = focusEl ? focusEl.closest(".box") : null;
    if (!anchorEl) anchorEl = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest(".box") || null;
    if (!anchorEl) anchorEl = [...document.querySelectorAll(".box")].find(x => x.getBoundingClientRect().bottom > 60);
    anchorTop = anchorEl ? anchorEl.getBoundingClientRect().top : 0;
  }

  // new boxes appear in place (no reload, no white flash); the anchor
  // correction below absorbs any shift they cause above the viewport
  for (const b of state.boxes){
    if (!els[b.id]){
      makeBox(b, 0, state);
      landFocus();
      yield;
    }
  }

  // what a card's draw reads besides the card itself: the card on show and whether it is only browsed,
  // the card in the history view, focus mode, the open project, the page's writes into cards
  // (cardWrite), the titles the links show and the lanes' names. A card drawn last time from this very
  // card, under the same of all of it, is passed over below: the draw would write nothing but its age
  const wide = [selectedId, browsing, hist ? hist.id : "", FOCUS, activeProject, cardsWritten, titlesRevision(), JSON.stringify(NAME)].join("|");
  for (const b of state.boxes){
    const el = els[b.id];
    if (!el) continue;
    composeShow(b.id, el);   // a message sent from another device gives the empty box its next line
    // a reading asked for before this page's own last send landed may not redraw its panels (el.sendGuard)
    const past = (state.fetchedAt || 0) >= (el.sendGuard || 0);
    if (el.drawnFrom === b && el.drawnWide === wide && el.drawnGuard === past &&
        el.agentTyping === agentTypingOn(state, b) && !el.titleEl.isContentEditable && !el.omniSweep){
      if (el.toc) writeAge(el, b);
      continue;
    }
    const rawReply = replyFull(b);
    const answerNew = el.reply.dataset.raw !== rawReply;
    // the sign under the reader's last message while the card's agent is writing
    // words for it, a turning symbol and a word (sentTyping in card-logic.js), drawn
    // first, so an answer that has landed leaves it standing for its page turn
    sentTyping(el, agentTypingOn(state, b), b);
    // a new answer on the card on show turns the page (card-logic.js): the sheet
    // over the page the reader was on is laid here, before anything of the new
    // one is drawn, and turnGo below glides it once the new page stands under
    // it. while it waits for a merge of the waiting bubbles, this pass leaves
    // the answer and both panels exactly as they stand
    const turn = el.reply.dataset.raw !== rawReply ? turnBegin(el, b) : null;
    const waits = turn === TURN_WAIT;
    if (!waits && el.reply.dataset.raw !== rawReply){
      el.reply.dataset.raw = rawReply;
      delete histCache[b.id];   // a fresh reply outdates the cached history
      if (hist && hist.id === b.id) histExit(b.id);   // and snaps a history view back to live
      else{
        replyDraw(el, b, rawReply);
        if (!turn) headOnSwap(el, b);
      }
      // a new answer is a new line count in the same room, so the phase goes
      if (b.id === selectedId) requestAnimationFrame(snapCard);
    }
    if (!waits) replyRefsFollow(el, b);
    // Notes and final replies both change the aggregate count, including when
    // their visible text happens to match, and both change what the stepper
    // can walk. Drop the cached list in either case and take the marks from
    // the count the board sent until the new list lands: a note over the one
    // reply makes that reply an older page, a second reply on the open card
    // makes one too and fades its marks in.
    const historyVersion = b.replies || 0;
    if (el.historyVersion !== historyVersion){
      el.historyVersion = historyVersion;
      delete histCache[b.id];
      setDesktopHistoryAvailability(b.id, olderReplies(b) > 0);
    }
    // a reply landing on the selected card while the window is in front is read
    // as it lands. a browsed card is not read
    readOnArrival(el, b, b.id === selectedId && !browsing);
    // the card reads its own name, Omni Card #N for an Omni ticket, and the
    // outline keeps the stored title. an Omni sweep in flight writes both itself
    if (!el.titleEl.isContentEditable && !el.omniSweep){
      const shown = omniCardTitle(b.title);
      if (el.titleEl.textContent !== shown){ el.titleEl.textContent = shown; fitTitle(el.titleEl); }   // first message just named a new box
      if (el.tocTitle!.textContent !== b.title) el.tocTitle!.textContent = b.title;
    }
    syncOmniCard(el, b);
    /* Worktree selector redraw, intentionally dormant with its UI and wiring.
    // the bar's worktree name, written only when it has actually changed: this
    // runs on every poll and rewriting a text node under a pointer is enough to
    // drop a hover
    const wtl = branchLabel(b);
    if (el.bname.textContent !== wtl) el.bname.textContent = wtl;
    // and whether the bar carries a fork at all. this runs on every poll too,
    // so the class is written only on the flip, which happens once per lane when
    // its names land. an open list on a lane that has just lost its names is
    // shut in the same breath, since the thing that opened it is going away
    const hasWt = laneHasBranches(b.project);
    if (el.hasWt !== hasWt){
      el.hasWt = hasWt;
      el.branch.classList.toggle("norepo", !hasWt);
      if (!hasWt) shutWtMenu(el.wtpick, el.wtmenu);
    }
    */
    // the sent panel, drawn from what the board still holds unanswered and
    // where each of those messages stands with the agent (sentFrom). a pass
    // bringing the same list touches no dom at all, and a reading asked for
    // before this page's own last send landed knows nothing of it and may not
    // take it away, though a new answer it brings takes the messages it was
    // given with it (sentUnanswered)
    if (!waits && (state.fetchedAt || 0) >= (el.sendGuard || 0)){
      el.sentItems = sentFrom(b);
      syncSent(el, el.sentItems);
    } else if (!waits && answerNew){
      el.sentItems = sentUnanswered(el.sentItems, b);
      syncSent(el, el.sentItems);
    }
    // and the panel over the answer: the reply the card is showing, and the
    // messages the board recorded that reply was given. while an older page is
    // on show the stepper owns that panel, so the poll leaves it alone and
    // histExit is what hands it back to the live reply. the pass compares the
    // reply's own name, so a poll carrying the same reply again touches no dom
    // at all and nothing near the composer moves
    if (!waits && !(hist && hist.id === b.id)) syncAnswered(el, liveAnswered(b));
    // the new page stands under the sheet: the glide and the print
    turnGo(el, turn);
    const cs = cardState(b);   // one state: box color, left tab, and toc all read it
    el.box.classList.toggle("done", cs === "done");
    el.box.classList.toggle("parked", cs === "parked");
    el.box.classList.toggle("docked", cardSection(b) === "docked");
    paintSectionChips(el, b);
    setCardSpinner(el.cardSpin, cardSpinning(b), ticketPaused(b));
    const s = statusOf(b);
    if (el.sec !== s){
      secEls[s].list.appendChild(el.box);
      tocGroups[s].appendChild(el.toc!);
      el.sec = s;
    }
    // waiting is the box's own liveness overlay: writing is the live claim
    // (bg alone never collapses the box) and pending is the unread count,
    // neither of which the collapsed state carries; the done gate reads state
    const waiting = cs !== "done" && (b.writing || b.pending > 0);
    el.box.classList.toggle("waiting", waiting);
    if (!waiting && cs !== "done") el.box.classList.remove("peek");
    const ws = b.writing ? '<span class="w2">' + laneName(b.project) + ' is writing</span>'
             : (b.queuePos ? "sent ✓ " + ord(b.queuePos) + " in line" : "");
    if (el.wstat!.innerHTML !== ws) el.wstat!.innerHTML = ws;  // rewriting every poll restarts the dots and re-wraps the title row
    // the queue chatter (sent, nth in line, messages since) is gone. a click on
    // the moon the board refused or never answered says so in a small notice (flagNote)
    if (el.toc){
      // quirk kept: pending queues the entry even when the ball sits with you;
      // otherwise yours (or a new card whose ball is with you) paints t-you,
      // all off the one state. each is written only when it reads differently,
      // so a pass that brings the same card writes nothing to its entry
      const tocClass = "toc-entry " + (
        cs === "done" ? "t-done" : cs === "parked" ? "t-later" : cs === "working" ? "t-writing" : b.pending > 0 ? "t-queued" :
        (cs === "yours" || (cs === "new" && b.ball === "you")) ? "t-you" : "") + (FOCUS && b.id === selectedId ? " t-sel" : "");
      if (el.toc.className !== tocClass) el.toc.className = tocClass;
      const tocShow = (FOCUS && b.project !== activeProject) ? "none" : "";
      if (el.toc.style.display !== tocShow) el.toc.style.display = tocShow;
      writeAge(el, b);
    }
    // drawn from this card, unless it is a stand-in (the page's own record, written in place), or the
    // pass left its answer to a page turn that waits, or its title is being edited or swept, which the
    // pass leaves alone (it is drawn again when that ends)
    el.drawnFrom = waits || (b as HostBox).standIn || el.titleEl.isContentEditable || el.omniSweep ? null : b;
    el.drawnWide = wide;
    el.drawnGuard = past;
    yield;
  }
  if (anchorEl){
    const delta = anchorEl.getBoundingClientRect().top - anchorTop;
    // behavior:"instant" — the page's smooth scroll-behavior would animate the
    // correction into a visible glide, which IS the shift we're preventing
    if (delta) window.scrollBy({ top: delta, left: 0, behavior: "instant" });
  }
  applySelection(state);
  handMadeMoved();   // the selection may have moved on its own: a card that landed in another project
  yield;
  // board title comes from state (seeded via seed.json), not from the page
  if (state.title && document.title !== state.title){
    document.title = state.title;
    const nm = document.getElementById("boardname")!;
    const sp = state.title.indexOf(" ");
    nm.textContent = "";
    if (sp > 0){
      nm.append(state.title.slice(0, sp) + " ");
      const em = document.createElement("em");
      em.textContent = state.title.slice(sp + 1);
      nm.append(em);
    } else nm.textContent = state.title;
  }
  // the per-section counts still speak for the active tab only
  const scope = FOCUS ? state.boxes.filter(x => x.project === activeProject) : state.boxes;
  for (const [key] of SECTIONS){
    secEls[key].cnt.textContent = scope.filter(x => statusOf(x) === key).length;
    const visible = [...tocGroups[key].children]
      .filter(c => c.classList.contains("toc-entry") && c.style.display !== "none").length;
    tocGroups[key].style.display = visible ? "" : "none";
  }
  yield;
  renderTabs(state);
  yield;
  renderPages(state);   // the foot of the workspace, and whether the board is on this page at all
  if (draft && draft.screen === "home") renderHome(state);   // new lanes join the landing card live
  yield;
  if (FOCUS){
    renderWorkspaces(state);
    renderTrio(state);
    yield;
    renderCarousel(state);
    yield;
    renderMiniCards(state);
    yield;
  }

  drawListeners(state);
  // the board's own word while Tailscale Serve is held: what is off and why
  const phoneOff = typeof state.phoneOff === "string" ? state.phoneOff : "";
  document.body.classList.toggle("phoneoff", !!phoneOff);
  const phoneLine = document.getElementById("phoneoff")!;
  if (phoneLine.textContent !== phoneOff) phoneLine.textContent = phoneOff;
  // the sends kept from before a reload are drawn as soon as their cards stand
  outboxAttach();
}

// listener presence, per agent: each is either long-polling (listening),
// composing a claimed reply (busy), or recently between the two. Otherwise: offline.
// gone is how many seconds have passed since the board answered the reading,
// for a reading drawn again later from what is held (deskTick): each lane's
// quiet is the reading's own plus that
function drawListeners(state: BoardReading, gone = 0){
  const offProjects = Object.keys(state.listening || NAME).filter(lane =>
    (state.everListened || {})[lane] && !state.agents?.[lane]?.operator &&
    !state.listening[lane] && !state.busy[lane] && state.listenerGap[lane] + gone > 300);
  document.body.classList.toggle("offline", offProjects.length > 0);
  if (offProjects.length){
    document.getElementById("offline")!.textContent =
      "Offline: " + offProjects.map(lane => laneName(lane) + " (last heard " +
      Math.round((state.listenerGap[lane] + gone) / 60) + " min ago)").join(", ") +
      ". Messages still queue safely; replies resume when the project's agent is back.";
    // the bar's own status line went with the strip; the banner below says it
  }
}

// a card's age in the outline, written only when it reads differently: a
// thousand cards written on every reading and every tick with the same words
// cost a whole pass
function writeAge(el: CardParts, b: BoardBox){
  const text = shortAge(b.ts);
  if (el.tageText === text) return;
  el.tageText = text;
  el.tage!.textContent = text;
}

// what the clock alone moves, for a timed reading that found the board
// standing still (poll), and for the reading held while the line is up
// (deskTick, with gone as drawListeners takes it): each card's age in the
// outline and each row's in the list (the ones paintTicketPane keeps; a
// working row's clock has its own timer), each written only where it now
// reads differently, and the line that names a lane whose agent has gone quiet
function drawClock(state: BoardReading, gone = 0){
  const cards = new Map();
  for (const b of state.boxes){
    cards.set(b.id, b);
    const el = els[b.id];
    if (el && el.tage) writeAge(el, b);
  }
  for (const pane of document.querySelectorAll<TicketPane>("#tikpins, #tiksheet .tikpane")){
    for (const row of pane.ages || []){
      const b = cards.get(row.id);
      const text = b ? shortAge(ticketTs(b)) : row.text;
      if (row.text !== text){ row.text = text; row.span.textContent = text; }
    }
  }
  drawListeners(state, gone);
}

// ---- the clock: the date as one line in the top row, the time then the short
// day and date ("3:47:47 PM  Tue, Dec 1st"), just left of the search bar --------
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const dateTime = document.getElementById("dl-time")!, dateDay = document.getElementById("dl-day")!;
function tickClock(){
  const n = new Date();
  let hr = n.getHours();
  const ap = hr >= 12 ? "PM" : "AM";
  hr = hr % 12 || 12;
  const time = hr + ":" + String(n.getMinutes()).padStart(2, "0") + ":" +
               String(n.getSeconds()).padStart(2, "0") + " " + ap;
  const day = DAYS[n.getDay()] + ", " + MONTHS[n.getMonth()] + " " + ord(n.getDate());
  // each is written only where it now reads differently, so the line is only
  // laid out again when a second or a day has really turned
  if (dateTime.textContent !== time) dateTime.textContent = time;
  if (dateDay.textContent !== day) dateDay.textContent = day;
}

// ---- workspaces and the trio (rail / goal box / task box) -----------------
// One class of element: all three render from the same workspace record and
// post to the same endpoints the agent uses.
let selectedWs: string | null = null;    // workspace within the active project
let selectedTask: string | null = null;  // task picked by clicking its dot
let taskFilter: string | null = null;    // when set, the carousel shows that task's chats
// the left panel's tab (doing, docked, deferred, done) is one choice per project and
// lives in card-logic.js; curView() answers with the open project's own

function curWs(state: HostState){
  const list = (state.workspaces || {})[activeProject!] || [];
  return list.find(w => w.id === selectedWs) || list[0] || null;
}

async function api(path: string, body?: string){
  try { await fetch(path, { method: "POST", body: body || "" }); } catch (e) {}
  poll();
}

function renderWorkspaces(state: BoardReading){
  const el = document.getElementById("wslist")!;
  const list = (state.workspaces || {})[activeProject!] || [];
  const cur = curWs(state);
  const sig = activeProject + "|" + list.map(w => w.id + w.name).join(",") + "|" + (cur && cur.id);
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.textContent = "";
  for (const w of list){
    const r = h("div", "wsrow" + (cur && w.id === cur.id ? " on" : ""), w.name);
    r.addEventListener("click", () => {
      cancelAutoNext();
      selectedWs = w.id; selectedTask = taskFilter = null; apply(lastState!);
    });
    el.appendChild(r);
  }
}

function fmtStart(ts: number){
  if (!ts) return "";
  const d = new Date(ts * 1000);
  return MONTHS3[d.getMonth()] + " " + ord(d.getDate());
}

function taskOf(w: Workspace, tid: string | null){ return w ? w.tasks.find(t => t.id === tid) : null; }

function selectTask(tid: string){
  selectedTask = selectedTask === tid ? null : tid;
  taskFilter = null;   // selection highlights chats now, never filters them
  if (lastState) apply(lastState);
}

function renderTrio(state: BoardReading){
  const w = curWs(state);
  const dots = document.getElementById("rail-dots")!;
  const start = document.getElementById("rail-start")!;
  const goalT = document.getElementById("goaltext")!;
  const taskT = document.getElementById("tasktext")!;
  start.textContent = w ? fmtStart(w.started) : "";
  goalT.dataset.empty = "goal";
  taskT.dataset.empty = "current task";
  if (!goalT.querySelector("input")) goalT.textContent = (w && w.goal) || "";
  const shown = w && (taskOf(w, selectedTask) || taskOf(w, w.current));
  if (!taskT.querySelector("input")) taskT.textContent = shown ? shown.text : "";
  const sig = w ? w.id + "|" + w.tasks.map(t => t.id + t.status).join(",") + "|" + selectedTask : "";
  if (dots.dataset.sig === sig) return;
  dots.dataset.sig = sig;
  dots.textContent = "";
  if (!w) return;
  for (const t of w.tasks){
    const d = h("span", "dotk " + t.status + (t.id === selectedTask ? " sel" : ""));
    d.title = t.text || "(unnamed task)";
    d.addEventListener("click", () => selectTask(t.id));
    dots.appendChild(d);
  }
  const line = document.getElementById("rail-line")!;
  line.querySelector(".dotk.goal")?.remove();
  const g = h("span", "dotk goal");
  g.title = (w.goal || "the goal") + " (the reason this workspace exists)";
  g.addEventListener("mouseenter", () => document.getElementById("goalbox")!.classList.add("lit"));
  g.addEventListener("mouseleave", () => document.getElementById("goalbox")!.classList.remove("lit"));
  line.appendChild(g);
  document.getElementById("taskchip")!.textContent = "";
}

// inline edit for the trio's texts: swap the span for an input; Enter saves
function inlineEdit(spanEl: HTMLElement, initial: string, onSave: (v: string) => unknown){
  if (spanEl.querySelector("input")) return;
  spanEl.textContent = "";
  const inp = document.createElement("input");
  inp.value = initial || "";
  spanEl.appendChild(inp);
  inp.focus();
  inp.select();
  const finish: (save: boolean) => void = save => {
    const v = inp.value.trim();
    spanEl.textContent = initial || "";
    if (save) onSave(v);
  };
  inp.addEventListener("keydown", e => {
    // control+shift+enter saves as Enter does, then goes on to the board's own
    // control+shift+enter, the move to the card that most recently started waiting.
    // control+enter alone is the system's
    if (bareControlEnter(e)) return;
    if (controlShiftEnter(e)){ finish(true); return; }
    if (e.key === "Enter"){ e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
    // the box keeps the keys it is typed with; a command of the page's goes on
    if (!pageChord(e)) e.stopPropagation();
  });
  inp.addEventListener("blur", () => finish(false));
}

// ---- card state: the single home of state decisions -----------------------
// one name per card: done, parked, working, new, yours, queued. consumers
// map the name to their own classes, group numbers, and colors; the two
// helpers under it keep old per-site quirks exactly as they were.
// magic box 1: a Spotify player on the same liquid glass the board's down
// button uses. signs in with the flow Spotify calls PKCE, which needs no
// secret. the app id is machine-local: it rides in on the board state from
// run.config.json, so the page ships without one and each board uses its own
let SPOT_ID = "";
// where Spotify sends the sign-in back: this page's own address, so it follows
// the board to whatever port it is on. Spotify takes only the return addresses
// registered for the app id; a loopback one registered with no port stands for
// every port
const SPOT_REDIRECT = location.origin + "/";
const SPOT_SCOPES = "user-read-playback-state user-modify-playback-state "
  + "user-read-currently-playing user-library-read user-library-modify";
const b64url: (buf: ArrayBuffer) => string = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const SPOT_ICON = {
  // drawn off the reference: solid, chunky, double triangles, no disc
  prev: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M11.4 6.6v10.8L3.6 12zM21 6.6v10.8L13.2 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M12.6 6.6v10.8L20.4 12zM3 6.6v10.8L10.8 12z"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><path d="M6.6 4.4l13.4 7.6-13.4 7.6z"/></svg>',
  pause:'<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><rect x="6.2" y="4" width="4.6" height="16" rx="1.5"/><rect x="13.2" y="4" width="4.6" height="16" rx="1.5"/></svg>',
  heart:'<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9z"/></svg>',
  heartO:'<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19.5s-6.3-4-6.3-8.3a3.5 3.5 0 0 1 6.3-2.2 3.5 3.5 0 0 1 6.3 2.2c0 4.3-6.3 8.3-6.3 8.3z"/></svg>',
};

async function spotConnect(){
  const bytes = crypto.getRandomValues(new Uint8Array(64));
  const verifier = b64url(bytes.buffer);
  localStorage.setItem("spot.verifier", verifier);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const url = "https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: SPOT_ID, response_type: "code", redirect_uri: SPOT_REDIRECT,
    scope: SPOT_SCOPES, code_challenge_method: "S256", code_challenge: challenge,
  });
  window.open(url, "spotify-connect", "width=520,height=720");
}
function spotCreateAppId(){
  // no app id is configured yet, so there is nothing to sign into. open
  // Spotify's dashboard in a new tab to make an app and copy its id into the
  // machine-local config
  window.open("https://developer.spotify.com/dashboard", "_blank", "noopener");
}
function spotResetStub(){
  // the connect and create stubs differ only by whether an id is set. when the
  // id arrives on the state after the stub was already drawn, redraw it so a
  // configured board never keeps the create prompt. a built player never wears
  // the stub and is left untouched
  const host = document.getElementById<HomeSeat>("magic1");
  if (host && host.querySelector(".spconnect")){
    host.classList.remove("filled");
    spotBuild();
  }
}
addEventListener("message", async e => {
  if (e.origin !== location.origin || !e.data || !e.data.spotifyCode) return;
  await spotExchange(e.data.spotifyCode);
  const host = document.getElementById<HomeSeat>("magic1");
  if (host){ host.classList.remove("filled"); host.dataset.ready = ""; }
  spotBuild(); spotPoll();
});
async function spotExchange(code: string){
  const verifier = localStorage.getItem("spot.verifier") || "";
  try {
    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: SPOT_ID, grant_type: "authorization_code",
        code, redirect_uri: SPOT_REDIRECT, code_verifier: verifier }),
    }).then(x => x.json());
    if (r.access_token) spotStore(r);
  } catch (e) {}
}
async function spotClaimCode(){
  const code = new URLSearchParams(location.search).get("code");
  if (!code) return;
  history.replaceState({}, "", location.pathname);
  await spotExchange(code);
}
// the sign-in is the board's, kept beside its settings (/spotify/session), so
// the board opened at another port needs no new sign-in. Only a page on this
// Mac is answered there: the board opened any other way, through the phone
// bridge say, or against an older server, keeps its sign-in in this browser's
// storage as it always did. spotSession is what the player reads; until the
// board has answered it is empty and the stub is drawn, and the stub is drawn
// again once a sign-in arrives (spotResetStub)
const SPOT_KEYS = { access: "spot.access", refresh: "spot.refresh", expires: "spot.expires", scopes: "spot.scopes" };
let spotSession: SpotSession = {};
let spotOnBoard = false;
function spotFromBrowser(){
  const out: SpotSession = {};
  for (const [field, key] of Object.entries(SPOT_KEYS)){
    const v = localStorage.getItem(key);
    if (v !== null) out[field as keyof SpotSession] = v;
  }
  return out;
}
async function spotLoad(){
  try {
    const r = await fetch("/spotify/session");
    if (!r.ok) throw new Error("the board keeps no sign-in here");
    spotSession = await r.json();
    spotOnBoard = true;
    // the one-time copy of a sign-in this browser already held, offered only
    // while the board keeps none; the browser's own copy is left as it was
    const mine = spotFromBrowser();
    if (!spotSession.refresh && mine.refresh && !localStorage.getItem("spot.copied")){
      const res = await fetch("/spotify/session?seed=1", { method: "POST", body: JSON.stringify(mine) });
      if (res.ok){
        const { ok, seeded, ...kept } = await res.json();
        spotSession = kept;
      }
    }
    localStorage.setItem("spot.copied", "1");
  } catch (e) {
    spotOnBoard = false;
    spotSession = spotFromBrowser();
  }
  spotResetStub();
}
const spotLoaded = spotLoad();
function spotStore(r: SpotTokenAnswer){
  spotSession = { scopes: SPOT_SCOPES, access: r.access_token,
                  refresh: r.refresh_token || spotSession.refresh || "",
                  expires: String(Date.now() + (r.expires_in || 3600) * 1000 - 60000) };
  if (spotOnBoard){
    fetch("/spotify/session", { method: "POST", body: JSON.stringify(spotSession) }).catch(() => {});
    return;
  }
  for (const [field, key] of Object.entries(SPOT_KEYS))
    if (spotSession[field as keyof SpotSession]) localStorage.setItem(key, spotSession[field as keyof SpotSession]);
}
async function spotToken(){
  await spotLoaded;
  const fresh = () => spotSession.access && Date.now() < +(spotSession.expires || 0) ? spotSession.access : null;
  if (fresh()) return fresh();
  // another window may have renewed it already, and a renewal can retire the
  // renewal token it used, so the board is asked again before renewing here
  if (spotOnBoard){
    try {
      const r = await fetch("/spotify/session");
      if (r.ok) spotSession = await r.json();
    } catch (e) {}
    if (fresh()) return fresh();
  }
  const rt = spotSession.refresh;
  if (!rt) return null;
  try {
    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: SPOT_ID, grant_type: "refresh_token", refresh_token: rt }),
    }).then(x => x.json());
    if (r.access_token){ spotStore(r); return r.access_token; }
  } catch (e) {}
  return null;
}
async function spotCall(path: string, method?: string){
  const t = await spotToken();
  if (!t) return null;
  const r = await fetch("https://api.spotify.com/v1" + path,
    { method: method || "GET", headers: { Authorization: "Bearer " + t } }).catch<null>(() => null);
  if (!r) return null;
  if (r.status === 204 || r.status === 202) return {};
  if (!r.ok) return null;
  return r.json().catch(() => ({}));
}

let spotState: SpotState = { playing:false, id:null, kind:"track", shuffle:false, repeat:"off", saved:false, dur:0, progress:0 };
// the two library endpoints, one for songs and one for podcast episodes. saving
// an episode against the song endpoint just fails, so the heart has to know
// which of the two it is holding
const spotLib: (kind: string) => string = kind => kind === "episode" ? "/me/episodes" : "/me/tracks";
let spotTintFor: string | null = null;                  // the cover the current tint came from

// spotify pushes nothing, so the panel has to keep asking. it asks once a
// second while a song is running and every five seconds when nothing is, and it
// also asks again right as the running song is due to end, which is what makes
// a song change land as it happens instead of up to a whole poll later
let spotTimer: number | null = null, spotBusy = false, spotHold = 0;
function spotSchedule(){
  clearTimeout(spotTimer);
  let ms = spotState.playing ? 1000 : 5000;
  const left = spotState.dur - spotState.progress;
  if (spotState.playing && spotState.dur && left > 0)
    ms = Math.max(250, Math.min(ms, left + 200));
  spotTimer = setTimeout(spotPoll, ms);
}
// a press is answered on the panel at once and spotify is told afterwards, so
// these quick follow ups exist only to pick up what the press caused, the new
// song above all. spotHold is what stops one of them overturning the press
// itself while spotify is still catching up with it
function spotBurst(ms?: number){
  spotHold = Date.now() + (ms || 0);
  [200, 550, 1100].forEach(d => setTimeout(spotPoll, d));
}

// the panel takes its colour from the album art, the way Spotify's own embed
// does. it used to average the whole cover, and an average is always grey,
// because a cover's opposite colours cancel each other out. Frank Ocean's
// "Blonde" averaged to 167,158,156, saturation .07, which is a grey. so this
// hunts for the one strong colour the cover uses most instead of blending
// everything together. only the hue and the saturation of what it finds ever
// reach the glass, because of the blend mode the wash is laid on in, so the
// panel is lit by the album rather than painted with it
function spotTint(host: HTMLElement, url: string){
  if (spotTintFor === url) return;
  spotTintFor = url;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      // 32 across, so 1024 pixels vote into 512 possible buckets. at the old 20
      // some sleeves had only a handful of coloured pixels left to count, too
      // few to trust: Unknown Pleasures kept 3 of them at 20 and 34 at 32. 48
      // costs twice the work and picked no better, so 32 is the middle
      const N = 32;
      const c = document.createElement("canvas");
      c.width = c.height = N;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.drawImage(img, 0, 0, N, N);
      const d = x.getImageData(0, 0, N, N).data;
      let ar = 0, ag = 0, ab = 0, an = 0;   // the old average, kept as the fallback
      const bins = new Map<number, number[]>();
      for (let i = 0; i < d.length; i += 4){
        const r = d[i], g = d[i+1], b = d[i+2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const w = 1 + (mx - mn) / 255 * 2.5;   // lean toward the colourful pixels
        ar += r * w; ag += g * w; ab += b * w; an += w;
        // a pixel with no colour in it gets no vote. .30 is the highest bar that
        // still keeps a pastel sleeve, since IGOR's pink measures .30 and a bar
        // of .35 threw that whole cover away. both lightness ends go too: down
        // there the three channels sit within a few levels of each other and the
        // hue is really jpeg noise, up there there is no room left below white
        const sat = mx ? (mx - mn) / mx : 0;
        const lit = (mx + mn) / 510;
        if (sat < .30 || lit < .10 || lit > .90) continue;
        // count coarsely, 8 levels a channel, so one flat region of the cover
        // lands in one bucket and votes as a block. 16 levels split a region
        // across several buckets and the winner turned into an accident of where
        // the region happened to straddle an edge; 4 levels merged colours that
        // are not the same and read Unknown Pleasures' navy as a dark grey
        const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        const e = bins.get(key) || [0, 0, 0, 0];
        e[0] += r; e[1] += g; e[2] += b; e[3]++;
        bins.set(key, e);
      }
      let top: number[] | null = null;
      bins.forEach(e => { if (!top || e[3] > top[3]) top = e; });
      let r, g, b;
      // six votes of the 1024 is about a 23 by 23 patch of the cover, so a
      // winner that small is still a real part of the picture, not one stray pixel
      if (top && top[3] >= 6){
        // average inside the winning bucket only, which puts the colour back at
        // full precision after the coarse count
        r = Math.round(top[0] / top[3]);
        g = Math.round(top[1] / top[3]);
        b = Math.round(top[2] / top[3]);
        // what reaches the glass is the gap between this colour's three
        // channels, not its own darkness: the color blend mode takes the hue
        // and the saturation and leaves the lightness behind. that gap closes
        // at both ends of the lightness range: a near black or a pastel winner
        // reads as grey again. so a winner outside .42 to .62 is moved into it, where it
        // keeps at least three quarters of the gap its hue and saturation allow.
        // rescaling the channels around a new midpoint moves neither of those,
        // because hue only depends on where each channel sits between the lowest
        // and the highest, and that stays put
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), lit = (mx + mn) / 510;
        const want = Math.min(.62, Math.max(.42, lit));
        if (want !== lit && mx > mn){
          const k = (1 - Math.abs(2 * want - 1)) / (1 - Math.abs(2 * lit - 1));
          const lo = want * 255 - (mx - mn) * k / 2;
          const fix: (v: number) => number = v => Math.max(0, Math.min(255, Math.round(lo + (v - mn) * k)));
          r = fix(r); g = fix(g); b = fix(b);
        }
      } else {
        // a black and white sleeve has no strong colour to find. the old average
        // still tints it, faintly and neutrally, which beats no tint at all. it
        // is left exactly where it is: pulling an average with no hue in it
        // toward the middle would invent a colour out of jpeg noise
        r = Math.round(ar / an); g = Math.round(ag / an); b = Math.round(ab / an);
      }
      // the colour goes out as itself, at no strength at all. it used to go out
      // as a gradient of it at 14% and 5% alpha, to be laid over the panel as a
      // film, and a film of a colour this dark can only ever grey the face down.
      // the css rule on #magic1.filled is what turns this into a face: it keeps
      // the hue, clamps the chroma and pins the lightness near white. how strong
      // the tint is lives there now, in one number, min(c, .03)
      host.style.setProperty("--sp-tint", "rgb(" + r + "," + g + "," + b + ")");
    } catch (e) {
      // the cover blocked the read. dropping the property rather than setting a
      // colour hands the face back to the rule's own default, the page's white
      host.style.removeProperty("--sp-tint");
    }
  };
  img.onerror = () => host.style.removeProperty("--sp-tint");
  img.src = url;
}

// spotify stops reporting a player once the device has been quiet for a while,
// so the last track it did report is kept here and stays on the panel rather
// than the panel emptying itself. kept in the browser so a reload keeps it too
function spotRemember(t: SpotTrack){
  try { localStorage.setItem("spot.last", JSON.stringify(t)); } catch (e) {}
}
function spotRecall(){
  try { return JSON.parse(localStorage.getItem("spot.last") || "null"); } catch (e) { return null; }
}
// swap the album cover by fading the new one up over the old one, rather than
// replacing it in a single frame. the arriving layer is raised first, so the
// dissolve reads the same way whichever of the two layers is arriving
function spotCover(el: SpotParts, url: string){
  const front = el.front, back = front === el.artA ? el.artB : el.artA;
  if ((front.dataset.url || "") === (url || "")) return;
  if (!url){ front.classList.remove("on"); front.dataset.url = ""; return; }
  const show = () => {
    back.dataset.url = url;
    back.style.zIndex = "2"; front.style.zIndex = "1";
    back.classList.add("on");
    front.classList.remove("on");
    el.front = back;
  };
  // only once the new cover has actually decoded, or the fade runs against an
  // empty frame and the panel blinks
  back.onload = show;
  back.src = url;
  if (back.complete && back.naturalWidth) show();   // already cached, no load event
}

// the words are swapped at the halfway point of their own fade, so the old name
// is never seen turning into the new one
let spotTextTimer: number | null = null;
function spotSwapText(el: SpotParts, name: string, artist: string, tip: string){
  const set = () => {
    el.title.firstChild!.textContent = name;
    el.artist.textContent = artist;
    el.artist.title = tip;
  };
  if (el.title.firstChild!.textContent === name && el.artist.textContent === artist){
    el.artist.title = tip;
    return;
  }
  // the first paint has nothing to fade away from
  if (!el.title.firstChild!.textContent && !el.artist.textContent){ set(); return; }
  clearTimeout(spotTextTimer);
  el.meta.classList.add("swap");
  spotTextTimer = setTimeout(() => { set(); el.meta.classList.remove("swap"); }, 190);
}

// paint one track onto the panel, the same way whether it came from a live poll
// or from the remembered one
function spotPaint(host: HTMLElement, el: SpotParts, t: SpotTrack){
  host.classList.remove("empty");
  spotSwapText(el, t.name, t.artist, t.album ? t.artist + " — " + t.album : t.artist);
  spotCover(el, t.img);
  if (t.img) spotTint(host, t.img);
}

function spotBuild(){
  const host = document.getElementById<HomeSeat>("magic1");
  if (!host || host.classList.contains("filled")) return host;
  host.textContent = "";
  host.classList.add("filled");
  if (!spotSession.refresh || spotSession.scopes !== SPOT_SCOPES){
    const btn = h("button", "spconnect");
    // the same mark and stub either way: with an id set this signs in; with
    // none it opens Spotify's dashboard to make one. only the word and the
    // press target change, never the shape or the colours
    const mark = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">'
      + '<path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>';
    if (SPOT_ID){
      btn.innerHTML = mark + '<span>Connect Spotify</span>';
      btn.addEventListener("click", spotConnect);
    } else {
      btn.innerHTML = mark + '<span>Create Spotify App ID</span>';
      btn.addEventListener("click", spotCreateAppId);
    }
    host.appendChild(btn);
    return host;
  }
  const wrap = h("div", "spwrap");
  const row = h("div", "sprow");
  const cover = h("div", "spcover");
  cover.setAttribute("aria-label", "double click to save or unsave");
  cover.dataset.tip = "Save Or Unsave";
  // two layers, so one album cover can dissolve into the next instead of being
  // replaced in a single frame. the src below never fails, so a cover that has
  // not arrived can never show a broken image icon
  const mkArt = () => {
    const a = document.createElement("img");
    a.className = "spart"; a.alt = "";
    a.src = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
    return a;
  };
  const artA = mkArt(), artB = mkArt();
  const flash = h("div", "spflash");
  cover.append(artA, artB, flash);
  cover.addEventListener("dblclick", () => {
    if (!spotState.id) return;
    const was = spotState.saved;
    spotState.saved = !was;
    // the flash says which way it went: filled going in, hollow coming out
    flash.innerHTML = spotState.saved
      ? SPOT_ICON.heart.replace('width="14" height="14"', 'width="54" height="54"')
      : SPOT_ICON.heartO.replace('width="14" height="14"', 'width="54" height="54"');
    flash.classList.remove("go");
    void flash.offsetWidth;          // restart the animation on a second click
    flash.classList.add("go");
    spotCall(spotLib(spotState.kind) + "?ids=" + spotState.id, was ? "DELETE" : "PUT");
    setTimeout(spotPoll, 300);
  });
  const meta = h("div", "spmeta");
  const title = h("div", "sptitle");
  // starts empty: a panel with no track to show hides this whole side and
  // carries the spotify mark instead, so there is no wording to place here
  title.appendChild(h("i", null, ""));
  const titleLine = h("div", "sptop");
  const artist = h("div", "spartist");
  titleLine.append(title);
  meta.append(titleLine, artist);
  row.append(meta);

  const ctl = h("div", "spctl");
  const mk = (cls: string, icon: string, fn: () => void) => {
    const b = h("button", "spbtn " + cls);
    b.innerHTML = icon;
    b.addEventListener("click", fn);
    ctl.appendChild(b);
    return b;
  };
  const prev = mk("", SPOT_ICON.prev, async () => {
    spotCall("/me/player/previous", "POST");
    spotBurst();
  });
  const play = mk("play", SPOT_ICON.play, async () => {
    const wasPlaying = spotState.playing;
    spotState.playing = !wasPlaying;      // flip it here and now, not after the round trip
    play.innerHTML = spotState.playing ? SPOT_ICON.pause : SPOT_ICON.play;
    spotCall(wasPlaying ? "/me/player/pause" : "/me/player/play", "PUT");
    // hold the flip for a moment: spotify keeps answering with the old value
    // for a beat after a press, and an answer that lands in that beat used to
    // snap the button back before the next poll put it right again
    spotBurst(1600);
  });
  const next = mk("", SPOT_ICON.next, async () => {
    spotCall("/me/player/next", "POST");
    spotBurst();
  });

  wrap.append(row, ctl);
  // the stub for a panel that has nothing to show: the same mark the connect
  // button draws, larger, and on its own
  const logo = h("div", "splogo");
  logo.innerHTML = '<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden="true">'
    + '<path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>';
  host.append(cover, wrap, logo);   // the cover is the left hand element, the rest beside it
  host.dataset.ready = "1";
  host._sp = { artA, artB, front: artA, meta, title, artist, play };
  // the remembered track goes up before the first poll answers, so a reload
  // never flashes an empty panel on the way back to the same song
  const last = spotRecall();
  if (last) spotPaint(host, host._sp, last); else host.classList.add("empty");
  return host;
}

async function spotPoll(){
  // one ask at a time: the quick follow ups after a press would otherwise
  // overlap the running one and answer out of order
  if (spotBusy) return;
  spotBusy = true;
  try {
    await spotAsk();
  } finally {
    spotBusy = false;
    spotSchedule();     // in the finally, so a thrown error can never end the loop
  }
}

async function spotAsk(){
  const host = spotBuild();
  if (!host || host.dataset.ready !== "1" || !host._sp) return;
  const el = host._sp;
  // /me/player rather than currently-playing: it still answers while playback
  // is paused, which is what stopped the panel going blank after a while.
  // additional_types=episode is what makes podcasts come back at all: without
  // it spotify answers with an empty item the whole time one is playing
  const r = await spotCall("/me/player?additional_types=episode");
  const item: SpotItem = r && r.item;
  const fresh = Date.now() < spotHold;   // a press just happened, keep its answer
  let t: SpotTrack;
  if (item){
    // a podcast episode is a different shape from a song: the show stands in
    // for the artist and the cover hangs off the episode rather than an album
    const pod = item.type === "episode" || !!item.show;
    // spotify lists covers largest first: take the biggest, not the 64px thumb,
    // or it renders soft on a retina screen
    t = { id: item.id || null, name: item.name || "", kind: pod ? "episode" : "track",
          artist: pod ? (item.show?.name || "")
                      : (item.artists || []).map(a => a.name).join(", "),
          album: pod ? (item.show?.publisher || "") : (item.album?.name || ""),
          img: ((pod ? item.images : item.album?.images) || [])[0]?.url || "" };
    spotRemember(t);
    if (!fresh) spotState.playing = !!r.is_playing;
    spotState.dur = item.duration_ms || 0;
    spotState.progress = r.progress_ms || 0;
  } else {
    // the device went quiet and spotify stopped reporting a player at all. the
    // last track it named stays up instead of the panel wiping itself
    t = spotRecall();
    if (!fresh) spotState.playing = false;
    spotState.dur = 0;
    spotState.progress = 0;
  }
  if (!t){
    host.classList.add("empty");
    host.style.removeProperty("--sp-tint"); spotTintFor = null;   // back to the page's own white
    el.play.innerHTML = SPOT_ICON.play;
    spotState = { playing:false, id:null, kind:"track", shuffle:false, repeat:"off", saved:false, dur:0, progress:0 };
    return;
  }
  el.play.innerHTML = spotState.playing ? SPOT_ICON.pause : SPOT_ICON.play;
  spotPaint(host, el, t);
  // the heart: ask Spotify whether this one is already in the library. songs and
  // podcast episodes are two separate libraries with two separate endpoints
  if (t.id && t.id !== spotState.id){
    spotState.id = t.id;
    spotState.kind = t.kind || "track";
    const c = await spotCall(spotLib(t.kind) + "/contains?ids=" + t.id);
    spotState.saved = Array.isArray(c) ? !!c[0] : false;
  }
}
// no fixed interval: every poll books the next one itself, at a distance that
// depends on whether a song is running and how much of it is left
spotClaimCode().then(() => { spotBuild(); spotPoll(); });

// magic box 3: a picture panel an agent can fill. it writes a file called
// panel.<ext> into the tab's own project folder, in <lane dir>/<lane
// id>-internal/, and it shows up here. one picture per tab, so a plot drawn for
// one project never appears on another, and an agent working in that project
// never has to reach into this repo to show something. the server hands that
// folder over at /laneimg/<lane>/<file>. deleting the file empties the panel
// again. P3_LANE below is the one tab the panel belongs to. every other tab
// keeps the plain stub magic box 3 always was. the lane comes from the board
// state (imagePanelLane, from run.config.json); empty leaves the panel off
let P3_LANE = "";
const P3_EXT = ["png", "svg", "jpg", "jpeg", "gif", "webp"];
const P3_ICON = {
  // an axis with three bars, and a framed picture: the two things that belong here
  plot: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 3v17h17"/><path d="M8 17v-5M12.5 17V7.5M17 17v-7"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.6" cy="9.6" r="1.5"/><path d="M20.6 15.6l-4.8-4.6L4.6 19.4"/></svg>',
};
let p3For: string | null = null;    // the tab the panel is currently drawn for
let p3Ext: string | null = null;    // the extension that answered last time, tried first next time
let p3Size = -1;     // bytes of what is on screen, which is how a redrawn plot is spotted

function panelBuild(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || host.dataset.p3 === "1") return host;
  host.textContent = "";
  host.dataset.p3 = "1";
  const stub = h("div", "p3stub");
  stub.innerHTML = P3_ICON.plot + "<span>/</span>" + P3_ICON.image;
  const img = document.createElement("img");
  img.className = "p3img"; img.alt = ""; img.hidden = true;
  host.append(stub, img);
  host._p3 = { stub, img };
  return host;
}
function panelClear(host: HomeSeat){
  if (!host || !host._p3) return;   // already taken apart by a tab switch
  p3Ext = null; p3Size = -1;
  host._p3.img.hidden = true;
  host._p3.img.removeAttribute("src");
  host._p3.stub.hidden = false;
  host.classList.remove("filled");
}
// back to the plain dashed box with its one line of text, marks and picture and
// every scrap of panel state dropped, so a tab that does not use the panel is
// left looking exactly as it did before the panel existed
function panelOff(host: HomeSeat){
  if (!host || host.dataset.p3 !== "1") return;
  p3For = null; p3Ext = null; p3Size = -1;
  host._p3 = null;
  delete host.dataset.p3;
  host.classList.remove("filled");
  host.textContent = "magic box 3";
}
// every place this tab's picture could be, in the order they get tried: the
// lane's own internal folder, all six extensions
function panelSources(lane: string){
  const list = P3_EXT.map(ext => ({ ext,
    url: "/laneimg/" + encodeURIComponent(lane) + "/panel." + ext }));
  // the one file that answered last time jumps to the front, so a panel that is
  // already filled costs one request per poll rather than six
  const i = list.findIndex(c => c.ext === p3Ext);
  if (i > 0) list.unshift(list.splice(i, 1)[0]);
  return list;
}
async function panelPoll(){
  if (!projectReady) return;
  // one tab's thing only: everywhere else the box goes back to the stub and no
  // panel file is ever asked for
  if (activeProject !== P3_LANE){ panelOff(document.getElementById<HomeSeat>("magic3")!); return; }
  const host = panelBuild();
  if (!host || !host._p3) return;
  if (p3For !== activeProject){ p3For = activeProject; panelClear(host); }
  for (const cand of panelSources(activeProject)){
    const r = await fetch(cand.url, { cache: "no-store" }).catch<null>(() => null);
    // a switch away while the fetch was in the air took the panel apart behind
    // this poll: it is answering for the tab we just left, so it says nothing
    if (!host._p3) return;
    if (!r || !r.ok) continue;
    const blob = await r.blob().catch<null>(() => null);
    if (!host._p3) return;
    if (!blob || !blob.size) continue;
    p3Ext = cand.ext;
    // swapped only when the bytes differ, so a panel that has not changed is
    // never rebuilt and never blinks
    // from its own address, which the server sandboxes; a blob: copy is this origin's
    if (blob.size !== p3Size){
      p3Size = blob.size;
      host._p3.img.src = cand.url + "?v=" + Date.now();
    }
    host._p3.img.hidden = false;
    host._p3.stub.hidden = true;
    host.classList.add("filled");
    return;
  }
  panelClear(host);
}
// no build up front any more: panelPoll builds it, and only on the tab that
// gets it, so loading straight onto another tab never flashes the marks
panelPoll(); setInterval(panelPoll, 4000);

// a card's magic box: the box beside the card on screen that the card's agent
// filled (POST /magic, or `facilitator magic`). each card keeps its own and only
// the one on screen is shown; an agent's page beside it may stay loaded, hidden
// and drawing nothing, for a card or two (MAGIC_KEEP, below), while the window
// is shown. the card's magic field says whether it has one, whether it is open,
// which revision and which line joins it to its card; what it holds is read
// from /magic/body for the open boxes of the project on screen (magicAhead),
// when that revision moves, ahead of the person coming to the card
// (magicFetch), so flipping to a card shows its box in the same frame as the
// card. MagicBox.place (magic-box.js) works out where it stands. the box shows what it
// holds under its own top bar and nothing else: its title is kept by the board
// and not drawn here. it never takes the keys or moves the board when it comes:
// it waits on its card, and only a click or a Tab puts the person in it. the
// green button at its bar's left expands it over the dimmed board (magicBig).
// bodies: card id -> {rev, box, wait}, what each open box holds; pictures and
// heights: "id:rev" -> a picture fetched and read, {src, natural}, and a page's
// height at a width, {w, h}; the heights are also kept across loads
// (magicHeightsStored).
// the page of the card left last stays loaded, hidden, and the next card's in
// the list is made ahead (magicPrepare), so going back or on shows its page in
// the same frame as the card, as a picture or words are shown. a page made
// afresh waits on a new frame and process, its load and a widget's reading of
// its record (magicView's keep). both are let go while the window is hidden
const MAGIC_KEEP = 2;
// the heights pages have said, or been measured at, kept in this browser's
// storage across loads ("magicheights": "card:revision" -> [width, height]),
// so a box opens at its page's height on the next load without the page laid
// out again. read once as the page loads; written, when one has changed,
// after measuring, at each reading, as the window hides and as the page goes
const MAGIC_HEIGHTS = "magicheights";
let magicHeightsDirty = false;
function magicHeightsStored(){
  const heights = new Map<string, { w: number; h: number }>();
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(MAGIC_HEIGHTS) || "{}");
    if (kept && typeof kept === "object") for (const [key, seen] of Object.entries(kept)){
      const [w, h] = Array.isArray(seen) ? seen as unknown[] : [];
      if (typeof w === "number" && typeof h === "number" && Number.isFinite(w) && Number.isFinite(h) && h > 0) heights.set(key, { w, h });
    }
  } catch (_) {}
  return heights;
}
function magicHeightsSave(){
  if (!magicHeightsDirty) return;
  magicHeightsDirty = false;
  const kept: Record<string, [number, number]> = {};
  for (const [key, seen] of MB.heights) kept[key] = [Math.round(seen.w * 10) / 10, seen.h];
  try { localStorage.setItem(MAGIC_HEIGHTS, JSON.stringify(kept)); } catch (_) {}
}
const MB: MacMagicBox = { el: document.getElementById("magicbox")!, id: null, rev: 0, asked: 0,
  fade: null, arrive: false, sinking: false, known: null,
  bodies: new Map(), pictures: new Map(), heights: magicHeightsStored(), measuring: null };
if (MB.el){
  // what it holds is drawn by the view both pages share (card-logic.js), and
  // an agent's page says its own height, which the box takes, and which is
  // kept for the next time the box shows at that width. command+T in a page
  // makes a card where the key on the board would (boardShortcutActions.create).
  // a click on a picture in the box, once it is selected, expands it as the
  // green button does (expand), and the picture zooms in it once it has
  // landed (moving)
  MB.view = magicView(MB.el, { placed: () => magicPlace(), openSite: magicOpenSite, sized: true,
    back: () => magicBack(),
    create: () => { if (FOCUS && boardKeysLive()) newCardHere(); },
    key: ev => { if (ev.type === "keydown") handsKeyed(); magicPageKey(ev); },
    escape: () => magicEscape(),
    drawn: (w, h) => magicDrawn(w, h),
    expand: from => { magicBig(from); return MB.view!.big; },
    moving: () => !!MB.move,
    pageHeight: width => magicHeight(MB.id + ":" + MB.rev, width),
    heard: (height, width) => { if (MB.id){ MB.heights.set(MB.id + ":" + MB.rev, { w: width, h: height }); magicHeightsDirty = true; } },
    // the page of the card left last, and the next card's made ahead
    // (magicPrepare) as each one loads
    keep: MAGIC_KEEP, made: () => magicPrepare(),
    // the page shown has loaded: the box stops showing it as on its way
    loaded: () => magicLoading(),
    // the person is at the box, for a widget's message: the keys are in it (its
    // page's frame has the focus), or the pointer is over it (magicPointer)
    // and nothing else on the board has the keys, so keys typed on the card
    // with the pointer resting on the box never count
    atBox: () => {
      const live = document.activeElement;
      return MB.el.classList.contains("on") && (MB.el.contains(live) || (MB.over! && (!live || live === document.body)));
    },
    // a click or key in the box's page counts toward the active minutes
    input: () => activityTouch() });
  MB.body = MB.view.body;
  MB.el.querySelector(".mbclose")!.addEventListener("click", () => magicClose());
  // the green button expands the box and puts it back (magicBig). what held
  // the focus as it was pressed is where the focus goes back to
  MB.shade = document.getElementById("mbshade")!;
  // the four boxes round it that cut it to the rectangle on its way as it glides (boxGlide), the outermost first
  MB.cut = [...document.querySelectorAll<HTMLElement>(".mbcut")];
  // the veil that draws its strength as it moves (boxGlide): the board's own colour over it
  MB.veil = document.createElement("div");
  MB.veil.className = "mbveil";
  MB.el.append(MB.veil);
  MB.grow = MB.el.querySelector(".mbgrow")!;
  MB.grow.addEventListener("pointerdown", () => { MB.pressFrom = document.activeElement; }, true);
  MB.grow.addEventListener("click", e => {
    const from = e.detail && MB.pressFrom ? MB.pressFrom : document.activeElement;
    MB.pressFrom = null;
    if (MB.sinking) return;
    if (MB.view!.big) magicSmall();
    else magicBig(from);
  });
  MB.shade.addEventListener("click", () => { if (!MB.sinking) magicSmall(); });
  // a press on the cross or the green button leaves the focus where it is: a
  // button the mouse goes down on takes the focus, which would hand the box
  // the keys (focusin, below) as it is put away or expanded. so does one on
  // the dimmed board, which would take them from a page in the box
  for (const b of [MB.el.querySelector(".mbclose")!, MB.grow, MB.shade]) b.addEventListener("mousedown", e => e.preventDefault());
}
// the card the box belongs to, or null: the card on screen, on this tab, not
// done, with an open box. the classes are read rather than the flags, since the
// first fit runs before the edit mode flag exists. shut: the same card with
// its box just closed instead, which the box sinks away from
function magicCard(shut?: boolean){
  const cls = document.body.classList;
  if (!FOCUS || !lastState || !shownId || cls.contains("home") || cls.contains("editmode") || phoneWanted) return null;
  const b = lastState.boxes.find(x => x.id === shownId);
  const open = !!(b && b.magic && b.magic.open);
  return b && b.project === activeProject && !b.done && open === !shut ? b : null;
}
function magicSync(){
  if (!MB.el) return;
  // which cards' boxes are open, at this reading of the board and the one
  // before it. a box that opened between the two on the card on screen is
  // new, and comes in; one that was open already (the person coming back to
  // its card, or to the board) is simply there. what every open box holds is
  // fetched now, whichever card is on screen
  const was = MB.known;
  if (lastState){
    MB.known = new Set(lastState.boxes.filter(x => x.magic && x.magic.open).map(x => x.id));
    magicAhead();
  }
  const b = magicCard();
  if (!b){
    // the agent closed the box on the card on screen: it sinks away as the
    // cross has it go. anything else takes it off at once
    const shut = magicCard(true);
    if (shut && shut.id === MB.id) magicSink();
    else magicOff();
    return;
  }
  if (MB.id !== b.id || MB.rev !== b.magic!.rev) magicLoad(b.id, b.magic!.rev, !!was && !was.has(b.id));
  else {
    // opened again while it was going: it comes straight back from where it is
    magicBackIn();
    magicPlace();
  }
  // and a widget's page hears what its agent answered since, a page kept
  // from its card's last showing as well
  MB.view!.widgetSync(b.magic);
}
// the box off the page with everything in it, so nothing of it shows once its
// card is not the one on screen: an agent's page is kept loaded and hidden
// (magicView's keep), and anything else goes. it is left
// settled: whether the next one comes in is magicLoad's to say. an expanded box
// is put back first, unless keep: the same card's next revision, which
// stays expanded and carries on any move it is making (magicMove)
function magicOff(keep?: boolean){
  if (!MB.el) return;
  if (!keep) magicSmall();
  MB.el.classList.remove("on", "held", "over");
  MB.over = false;   // a box taken away is left by the pointer without a word
  if (!keep){ MB.arrive = false; magicFadeStop(); }
  if (!keep) magicMoveStop();
  MB.keep = 0;
  if (MB.id === null) return;
  MB.id = null; MB.rev = 0; MB.asked++;
  if (MB.words) MB.words.disconnect();
  MB.view!.clear();
}
// fresh: the box has just opened on the card on screen (magicSync)
function magicLoad(id: string, rev: number, fresh: boolean){
  // the agent's next revision keeps the box held; another card's comes
  // settled. a box new on the card on screen comes in (magicArrive), and one
  // still coming in carries on from where it is; any other is shown at once.
  // one that was going out when its card's box opened again comes straight back
  const held = id === MB.id && MB.el.classList.contains("held");
  if (id === MB.id) magicBackIn();
  // the agent's next page stands at the height its last page had beside the
  // card until it says its own (magicPlace). at the whole room's, a short
  // page's box stood tall for the moment its page took, then shrank
  const keep = id === MB.id && !MB.view!.big && MB.body!.dataset.kind === "html" && MB.el.classList.contains("on") ? parseFloat(MB.el.style.height) || 0 : 0;
  magicOff(id === MB.id);
  MB.keep = keep;
  MB.el.classList.toggle("held", held);
  MB.arrive = fresh && !(id === MB.id && MB.fade);
  const asked = ++MB.asked;
  MB.id = id; MB.rev = rev;
  // already here, as it is once the board has read it: drawn now, in the
  // same frame as the card
  const have = MB.bodies.get(id);
  if (have && have.rev === rev && have.box){ magicDraw(have.box); return; }
  const fetching = magicFetch(id, rev);
  // an agent's page is the one box drawn before its text is in: the card says its
  // box holds one (magic.kind), so the box comes up at once, held, and shows the
  // ring while the text comes (magicLoading), as the phone's does
  const magic = lastState!.boxes.find(x => x.id === id)?.magic;
  if (magic && magic.kind === "html"){
    MB.view!.draw({ kind: "html", box: id, rev, widget: magic.widget }, null, true);
    magicLoading();
    MB.el.classList.add("on");
    magicPlace();
  }
  fetching.then(box => {
    // the card on screen or its box changed while this was in the air
    if (asked !== MB.asked) return;
    // nothing came: the next reading of the board asks again
    if (!box){ MB.rev = 0; return; }
    magicDraw(box);
  });
}
// what a card's box holds, fetched once for each revision and kept, and its
// picture fetched and read with it. a newer revision than the one asked for
// is kept as itself
function magicFetch(id: string, rev: number){
  const have = MB.bodies.get(id);
  if (have && have.rev === rev) return have.wait!;
  const ask: MacMagicFetch = { rev, box: null, share: null };
  // the share of the text in so far is the loading ring's, while the box is this card's
  const body = magicBodyRead("/magic/body?box=" + encodeURIComponent(id), { cache: "no-store" }, share => {
    ask.share = share;
    if (MB.id === id && MB.bodies.get(id) === ask) magicLoading();
  });
  ask.wait = body.then(box => {
    if (MB.bodies.get(id) !== ask) return box;
    // nothing came: the ring stops at no share it reached and turns until the
    // board is asked again
    if (!box){ MB.bodies.delete(id); if (MB.id === id) magicLoading(); return null; }
    ask.rev = box.rev; ask.box = box;
    if (box.kind === "image" && box.src) magicPicture(id + ":" + box.rev, box.src);
    if (box.kind === "html") magicMeasure();
    return box;
  });
  MB.bodies.set(id, ask);
  if (MB.id === id) magicLoading();
  return ask.wait;
}
// the box showing its page is on its way: its body wears the card's paper with a
// small ring in the middle (#magicbox.loading, magicSign) until the page has
// loaded. the ring fills as the page's text comes from the board (its fetch's
// share), then turns while the page starts. the phone's box shows the same
function magicLoading(){
  if (!MB.el) return;
  const ask = MB.id === null ? null : MB.bodies.get(MB.id);
  magicSign(MB.view!, true, ask && !ask.box ? ask.share : null);
}
// a box's picture loaded, decoded and its size read before it is shown, so the
// box takes its shape at once (the view's seen). from its own address, which
// the server sandboxes; a blob: copy is this origin's. one that will not load
// is left to the view, which loads it itself
async function magicPicture(key: string, src: string){
  if (MB.pictures.has(key)) return;
  MB.pictures.set(key, null);
  const img = new Image();
  const loaded = await new Promise(done => { img.onload = () => done(true); img.onerror = () => done(false); img.src = src; });
  if (!loaded){ MB.pictures.delete(key); return; }
  await img.decode().catch(() => {});
  if (!MB.pictures.has(key)) return;
  MB.pictures.set(key, { src, natural: [img.naturalWidth, img.naturalHeight], img });
}
// a page's height known for a box at a width, to within a pixel and a half
// (the box's edge rounds), or 0
function magicHeight(key: string, width: number){
  const seen = MB.heights.get(key);
  return seen && Math.abs(seen.w - width) <= 1.5 ? seen.h : 0;
}
// no box can show now: no reading yet, the window hidden, home or the narrow
// window's phone view up. nothing is fetched, measured or made ahead meanwhile
function magicUnseen(){
  const cls = document.body.classList;
  return !FOCUS || !lastState || document.hidden || cls.contains("home") || phoneWanted;
}
// the open boxes the board reads ahead: the project on screen's, on cards not
// done (a done card shows none), the section on show first, so its pages are
// measured first. another project's are read when its tab is opened. null
// while no box can show
function magicMine(){
  if (magicUnseen()) return null;
  const view = curView(), later = (x: BoardBox) => viewFilterFor(x, view) ? 0 : 1;
  return lastState!.boxes.filter(x => x.project === activeProject && !x.done && x.magic && x.magic.open)
    .sort((a, b) => later(a) - later(b));
}
// at every reading of the board: what the project on screen's open boxes hold
// is asked for, and what the board no longer has a use for (a card gone, a
// revision passed, a card of another project or done) is let go, but for the
// card on screen's. the heights of boxes the board still has are kept
function magicAhead(){
  const live = new Set<string>();
  for (const x of lastState!.boxes) if (x.magic) live.add(x.id + ":" + x.magic.rev);
  const mine = magicMine();
  if (mine){
    const ids = new Set(mine.map(x => x.id));
    for (const x of mine) magicFetch(x.id, x.magic!.rev);
    for (const [id, have] of MB.bodies) if (have.box && id !== MB.id && !ids.has(id)) MB.bodies.delete(id);
  }
  for (const [id, have] of MB.bodies) if (!live.has(id + ":" + have.rev) && have.box) MB.bodies.delete(id);
  const held = new Set([...MB.bodies].map(([id, have]) => id + ":" + have.rev));
  for (const key of MB.pictures.keys()) if (!live.has(key) || !held.has(key)) MB.pictures.delete(key);
  for (const key of MB.heights.keys()) if (!live.has(key)){ MB.heights.delete(key); magicHeightsDirty = true; }
  magicHeightsSave();
  // a kept page goes with its box closed or filled again, or its card done
  MB.view!.keepOnly(new Set(lastState!.boxes.filter(x => x.magic && x.magic.open && !x.done).map(x => x.id + ":" + x.magic!.rev)));
  magicMeasure();
}
// the next in line made ahead and kept (magicView's keep): the page of the
// first card after the one on screen in the list's order (walkOrder, the
// arrows' order, round to the top) that has an open page. one at a time, once
// the measuring is done, and none while no box can show. with the page of the
// card left last, that is the two kept (MAGIC_KEEP). every reading, card switch
// and showing of the window asks again (magicAhead, by way of magicMeasure)
function magicPrepare(){
  if (!MB.el || !lastState || MB.measuring || magicUnseen() || MB.view!.kept().some(k => !k.said && k.age < 5000)) return;
  const pages = walkOrder(lastState, viewPool(lastState)).filter(x => x.id === shownId || (!x.done && x.magic && x.magic.open && x.magic.kind === "html"));
  const next = pages[(pages.findIndex(x => x.id === shownId) + 1) % pages.length];
  if (!next || next.id === shownId || !next.magic || next.magic.kind !== "html") return;
  const have = MB.bodies.get(next.id);
  if (have && have.box && have.rev === next.magic.rev) MB.view!.prepare(have.box, new Set([next.id + ":" + next.magic.rev]));
}
// a page's height measured before its card is first shown: the page laid out
// once, unseen, in a sealed frame of its own at the width it will be shown at,
// until it has said its height and then a moment more for anything that
// arrives late. one page at a time, and the frame goes as soon as it is done.
// it runs as the shown page does (MagicBox.pageDoc, in its holder,
// MagicBox.holderDoc): no network, no keys. only pages whose height at this
// width is not kept are measured, which after the first load is a page newly
// posted or a window of a new width
const MEASURE_SETTLE = 300, MEASURE_MOST = 3000;
function magicMeasure(){
  if (!MB.el || MB.measuring || magicUnseen()) return;
  const room = magicRoom();
  if (!room) return magicPrepare();
  const across = room.most.width - 2 * (parseFloat(getComputedStyle(MB.el).borderLeftWidth) || 0);
  for (const [id, have] of MB.bodies){
    const key = id + ":" + have.rev;
    // a page with a design width is laid out at it, or the box's if wider (MagicBox.designLaid), as it is shown
    const width = have.box && have.box.width! >= MagicBox.DESIGN_MIN && have.box.width! <= MagicBox.DESIGN_MAX ? MagicBox.designLaid(have.box.width!, across) : across;
    if (!have.box || have.box.kind !== "html" || magicHeight(key, width) || have.tried === width) continue;
    have.tried = width;
    const frame = document.createElement("iframe"), word = "magic-" + Math.random().toString(36).slice(2);
    frame.setAttribute("sandbox", MagicBox.PAGE_SANDBOX);
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.inert = true;
    Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: width + "px", height: "600px",
      border: "0", visibility: "hidden", pointerEvents: "none" });
    const done = () => {
      if (MB.measuring !== m) return;
      clearTimeout(m.settle); clearTimeout(m.most);
      frame.remove();
      MB.measuring = null;
      magicMeasure();
    };
    const m = MB.measuring = { frame, word, key, width, settle: 0, most: setTimeout(done, MEASURE_MOST), done };
    frame.srcdoc = MagicBox.holderDoc(MagicBox.pageDoc(have.box.html || "", word, true, false, !!have.box.widget, { store: have.box.store }));
    document.body.appendChild(frame);
    return;
  }
  // nothing left to measure: the heights are kept, and the next in line is made ahead
  magicHeightsSave();
  magicPrepare();
}
addEventListener("message", e => {
  const m = MB.measuring;
  // a page's word of what plays (MagicBox.PAGE_PLAYING) is no height, and does not move the settle
  if (!m || e.source !== m.frame.contentWindow || typeof e.data !== "string" || !e.data.startsWith(m.word + " ") ||
      e.data.startsWith(m.word + " playing ")) return;
  const tall = Math.ceil(+e.data.slice(m.word.length + 1));
  if (tall > 0){ MB.heights.set(m.key, { w: m.width, h: tall }); magicHeightsDirty = true; }
  clearTimeout(m.settle);
  m.settle = setTimeout(m.done, MEASURE_SETTLE);
});
// the window hidden: the kept pages are let go (the page on screen stays, so
// the window opens on it as it was) and the heights are written. shown again:
// the board reads ahead again, which makes the next in line again
if (MB.el){
  document.addEventListener("visibilitychange", () => {
    if (document.hidden){ MB.view!.keepOnly(new Set<string>()); magicHeightsSave(); }
    else if (lastState) magicAhead();
  });
  addEventListener("pagehide", () => magicHeightsSave());
}
function magicDraw(box: MagicBody){
  MB.view!.draw(box, box.kind === "image" ? MB.pictures.get(box.box + ":" + box.rev) : null);
  const words = MB.body!.querySelector(".mbtext");
  if (words && MB.words) MB.words.observe(words);
  magicLoading();
  MB.el.classList.add("on");
  magicPlace();
}
// a site that will not be framed, in the person's own browser, where the person
// is signed in: Chrome on the Mac, as the card's link menu opens it, and a new
// tab anywhere else
function magicOpenSite(url: string){
  if (!url) return;
  const mac = (/^Mac/.test(navigator.platform) || navigator.userAgentData?.platform === "macOS") &&
    !navigator.maxTouchPoints;
  if (mac && ["localhost", "127.0.0.1"].includes(location.hostname))
    fetch("/open-in-browser", { method: "POST", body: url }).catch(() => {});
  else window.open(url, "_blank", "noopener,noreferrer");
}
// the cross: the box put away, as `facilitator magic CARD close` does. what it
// held is kept, and the card's agent brings it back by filling it again. it
// sinks away at once (magicSink), and the board's next reading agrees
function magicClose(){
  const id = MB.id;
  if (!id) return;
  const b = lastState && lastState.boxes.find(x => x.id === id);
  if (b && b.magic) cardWrite(lastState, b).magic!.open = false;
  magicSink();
  fetch("/magic/close?box=" + encodeURIComponent(id), { method: "POST" }).then(() => poll(), () => {});
}
// the response piped out beside a long reply rising out of the page as it first
// comes, and sinking back into it as it goes. t runs from 0,
// flat, to 1, risen, over RISE_MS, and --rise, which its shadow and what
// it holds follow (#pipebox.rising), and the strength of the line it has (the
// pipe's brace) are t eased in and out, so it starts and settles calmly. a
// click, a key or a scroll in it while it rises plays the rest RISE_FAST
// times as fast. then: what to do once it is flat again, which is to take it
// off the page. box: what rises, the piped response (PIPE), with its own el and
// rise, its line, and a time of its own (ms). the magic box comes and goes by
// the popover's motions instead (magicArrive, magicSink, below)
const RISE_MS = 1000, RISE_FAST = 3;
// the rise's curve, eased in and out: the typing row's box rises on it too (rowRise)
function riseEase(t: number){ return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t); }
function magicRiseSet(t: number, box: RiseBox){
  box.rise.t = t;
  const p = riseEase(t);
  box.el.style.setProperty("--rise", p.toFixed(4));
  if (box.line) box.line.style.opacity = p.toFixed(4);
  // and the patch of the board under it, and what it dims as it comes, for a
  // box that has them (PIPE)
  if (box.ground) box.ground.style.opacity = p.toFixed(4);
  if (box.dim) box.dim(p);
}
function magicRise(dir: number, then: (() => void) | null, box: RiseBox){
  const r = box.rise;
  r.dir = dir; r.fast = 1; r.then = then;
  box.el.classList.add("rising");
  if (!r.raf){ r.last = performance.now(); r.raf = requestAnimationFrame(now => magicRiseStep(now, box)); }
}
function magicRiseStep(now: number, box: RiseBox){
  const r = box.rise;
  const t = Math.min(1, Math.max(0, r.t + r.dir * r.fast * (now - r.last) / (box.ms || RISE_MS)));
  r.last = now;
  magicRiseSet(t, box);
  if (r.dir > 0 ? t < 1 : t > 0){ r.raf = requestAnimationFrame(next => magicRiseStep(next, box)); return; }
  const then = r.then;
  magicRiseStop(box);
  if (t >= 1) box.el.classList.remove("rising");
  if (then) then();
}
function magicRiseStop(box: RiseBox){
  const r = box.rise;
  cancelAnimationFrame(r.raf);
  r.raf = 0; r.dir = 0; r.then = null;
}
// the magic box's own motions, the popover's: it comes in (magicArrive) as it
// first opens on the card on screen, and goes out (magicSink) by the cross or
// the card's agent, each one Web Animation on its strength and size, which the
// graphics system runs, so a busy board cannot make it step. coming in it takes
// BOX_OPEN_MS, quick to start and soft to land (BOX_OPEN_EASE), growing from
// BOX_SCALE of its size out of the card's side (its left edge); going out it
// takes BOX_CLOSE_MS from the first frame (BOX_CLOSE_EASE), shrinking to
// BOX_SCALE as it fades, while the card it dimmed comes back to full at the
// same time (body.mbsink, #magicbox.sinking). expanded it fades where it
// stands, about its middle, as the shade over the board lifts, and goes back to
// its place beside the card only for the green button. with reduced motion it
// just comes and goes
const BOX_OPEN_MS = 250, BOX_CLOSE_MS = 180, BOX_SCALE = .97;
const BOX_OPEN_EASE = "cubic-bezier(0.25, 1, 0.5, 1)", BOX_CLOSE_EASE = "cubic-bezier(0, 0, 0.58, 1)";
// the strength the box rests at: whole when held or expanded, the unselected
// share (the sheet's, above) when the card is the one being worked in
function magicRest(){
  if (MB.el.classList.contains("held") || MB.el.classList.contains("big")) return 1;
  return parseFloat(getComputedStyle(document.body).getPropertyValue("--shade-unselected")) || .6;
}
// how the box is drawn now: its strength and size, which a motion going on
// leaves from
function magicSeen(){
  const cs = getComputedStyle(MB.el);
  return { opacity: cs.opacity, scale: cs.scale === "none" ? "1" : cs.scale };
}
// the box's motion let go, whichever way it was going: it stands as the sheet
// has it, and the card's fade and the shade's are the sheet's own again
function magicFadeStop(){
  if (MB.fade){ MB.fade.cancel(); MB.fade = null; }
  MB.sinking = false;
  MB.el.classList.remove("sinking");
  document.body.classList.remove("mbsink");
}
// in from `from` (its strength and size now, for a box coming back from going
// out) or from nothing, to where it rests
function magicComeIn(from: { opacity: string | number; scale: string }, origin: string){
  magicFadeStop();
  if (!gentleMotion()) return;
  const fade = MB.el.animate([{ ...from, transformOrigin: origin },
    { opacity: magicRest(), scale: "1", transformOrigin: origin }], { duration: BOX_OPEN_MS, easing: BOX_OPEN_EASE });
  MB.fade = fade;
  fade.onfinish = () => { if (MB.fade === fade) magicFadeStop(); };
}
// a box that is new on the card on screen, once it is first placed and shown
function magicArrive(){
  MB.arrive = false;
  magicComeIn({ opacity: 0, scale: String(BOX_SCALE) }, "0 50%");
}
// wanted again while it goes out: it comes straight back from where it is
function magicBackIn(){
  if (!MB.sinking) return;
  const from = magicSeen(), big = !!MB.view!.big;
  if (big) document.body.classList.add("mbbig");
  magicComeIn(from, big ? "50% 50%" : "0 50%");
}
// closed, by the cross or the card's agent: it fades and shrinks a little from
// where it stands, and then goes off the page. a box that is not on screen
// just goes
function magicSink(){
  if (!MB.el || MB.sinking) return;
  if (!MB.el.classList.contains("on") || MB.el.style.visibility === "hidden" || !gentleMotion()){ magicOff(); return; }
  // a glide between its places stops where it is laid out, and what it was
  // drawn at is read before the motion it was in is let go
  if (MB.move) magicMoveOff();
  const from = magicSeen(), big = !!MB.view!.big, origin = big ? "50% 50%" : "0 50%";
  magicFadeStop();
  MB.sinking = true;
  MB.el.classList.add("sinking");
  document.body.classList.add("mbsink");
  if (big) document.body.classList.remove("mbbig");
  const fade = MB.el.animate([{ ...from, transformOrigin: origin },
    { opacity: 0, scale: String(BOX_SCALE), transformOrigin: origin }],
    { duration: BOX_CLOSE_MS, easing: BOX_CLOSE_EASE, fill: "forwards" });
  MB.fade = fade;
  fade.onfinish = () => {
    if (MB.fade !== fade) return;
    MB.sinking = false;
    magicOff();
  };
}
// the steps the response piped out beside a long reply (PIPE) takes: it comes
// flat (t 0) or risen (t 1), rises once it is first placed and shown, rises back
// from where it is when it is wanted again while it sinks, and sinks from
// wherever it has got to before it goes (off). one not on screen just goes
function boxCome(box: RiseBox, t: number){
  magicRiseSet(t, box);
  box.el.classList.toggle("rising", t < 1);
}
function boxRise(box: RiseBox){
  if (box.rise.t < 1 && !box.rise.raf) magicRise(1, null, box);
}
function boxBack(box: RiseBox){
  if (box.rise.then) magicRise(1, null, box);
}
function boxSink(box: RiseBox, off: () => void){
  if (!box.el || box.rise.then) return;
  if (!box.el.classList.contains("on") || box.el.style.visibility === "hidden"){ off(); return; }
  magicRise(-1, off, box);
}
// beside the card's own rectangle, read off the page the way the fit reads the
// regions: screen pixels, less the stage's origin, over the stage's scale. the
// workspace's right edge is the frame's inner one, and the least gap either
// side of the box is the clearance the fit keeps between the board and it. a
// picture still on its way keeps the box hidden, so it never shows at the
// wrong size first. a window with too little room beside the card hides it
// too, where it is, still open: every fit and every reading of the board
// places it again, so it is back the moment the window gives it the room. a
// box on its way between its place and its expanded one (magicMove) is
// placed once it lands, so nothing is measured off it as it moves
function magicPlace(){
  if (!MB.el || !MB.el.classList.contains("on")) return;
  if (MB.move) return;
  if (MB.view!.big){ magicPlaceBig(); return; }
  const room = magicRoom();
  if (!room){ MB.el.style.visibility = "hidden"; return; }
  const { S, rect, fit, most } = room;
  if (!most.shown){ MB.el.style.visibility = "hidden"; return; }
  // what it shows asks for, in stage pixels: the view's want (card-logic.js)
  // a page that has not said its height yet takes the whole room, unless it is
  // the card's next page, which stands at the height the last one had (MB.keep)
  const want = MB.view!.want(most, S) || (MB.keep && MB.body!.dataset.kind === "html" ? { height: MB.keep } : null);
  const at = MagicBox.place(rect, fit, want);
  Object.assign(MB.el.style, { left: at.left + "px", top: at.top + "px", width: at.width + "px",
    height: at.height + "px", visibility: MB.view!.waiting() ? "hidden" : "" });
  if (MB.el.style.visibility === "hidden") return;
  // shown: and it comes in if it is new on the card
  if (MB.arrive) magicArrive();
}
// the box expanded by its green button, over the dimmed board: nine tenths of
// the window's width and height in its middle (MagicBox.grow), a site that
// will not be framed a square, whatever room the card leaves beside it, and
// the shade over the whole window. both are written in the stage's pixels,
// which the stage's scale and shift carry back onto the window, so the box is
// drawn at the board's own scale. a picture on its way still keeps it hidden
function magicPlaceBig(){
  const S = stageScale || 1, sr = document.getElementById("stage")!.getBoundingClientRect();
  const win = { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const at = MagicBox.grow(win, MagicBox.BIG.mac, !!MB.body!.querySelector(".mbaway"));
  const stage: (r: MagicRect) => { left: string; top: string; width: string; height: string } = r => ({ left: (r.left - sr.x) / S + "px", top: (r.top - sr.y) / S + "px",
    width: r.width / S + "px", height: r.height / S + "px" });
  Object.assign(MB.el.style, stage(at), { visibility: MB.view!.waiting() ? "hidden" : "" });
  Object.assign(MB.shade!.style, stage(win));
}
// the box zoomed between its place beside the card and its expanded one, as a
// picture zooms out of its card and back into it (openCardPicture,
// card-logic.js). a picture shown alone glides (boxGlide, card-logic.js): the
// box is laid out at its expanded place for the whole way, both ways, and drawn
// out of that one layout cut down to the rectangle on its path and moved there,
// its bar's button and its picture moved and scaled with it, so no frame of the
// way is laid out or painted again and every one of them is drawn on the
// shade's own clock. where it lands is read as it stands there before it sets
// off: expanding, where it is laid out; going back, its place beside the card,
// laid out for that reading and then laid out expanded again for the way, and
// once more there as it lands, so it lands where the card is now. words are
// laid out again at every size on the way, so they stay sharp: the box's own
// left, top, width and height, in the stage's pixels, eased from where it was
// drawn (from) to where it now stands, its edges on the picture's path. a page
// or a site, in its frame, glides as a picture does and its frame is laid out
// once, unseen: the page that was showing keeps its size and fades out early,
// the frame takes its landing size once it is unseen, and the new layout
// fades in once the page has said it has drawn there (magicSwapStart). the
// time is the picture's (CARD_PICTURE_MS) on Material's standard curve
// (BIG_EASE), which the shade fades on too, and the box is drawn whole on the
// way, its strength a veil of the board's own colour over it (boxGlide). turned round on its way, it goes back from where it has got to in the
// time it had spent, as the picture does. on its way nothing else places it
// (magicPlace) and it stands over the shade (.moving). its strength goes on
// the same time and curve, as the veil, from what it was drawn at to the one its own rules
// give it where it lands, which the last frame is left to: full expanded,
// and beside the card full if it holds the keys and faint if not, the focus
// having gone back before it sets off (magicSmall). so a faint box shrinks
// back faint and lands there with nothing left to fade, and one in focus
// stays full. the keys moving while it is on its way take it to its new
// strength from where it has got to (magicHold). once it lands it is placed
// as it always is, a picture from its words shown alone (view.solo) giving
// way to the words as it lands beside the card. with reduced motion it does
// not travel: it fades in where it now stands, quickly (BIG_FADE_MS)
const BIG_MS = CARD_PICTURE_MS, BIG_EASE = "cubic-bezier(0.4, 0, 0.2, 1)", BIG_FADE_MS = 160;
// the page's fade through, as shares of the way [expanding, going back]: the page that was showing
// stays whole to WHOLE and fades toward nothing at GONE, its frame takes the size it lands at at
// OUT, where what is left of it goes at once, and the new one comes in from no earlier than IN and
// is whole SPAN of the way later; a page that says nothing is shown BIG_NEVER_MS after the box
// lands, and one shown after it has landed fades in over BIG_SHOW_MS. going back, the old page
// stays whole to .6 and is still half there at .8, where the frame takes its narrow size, and the
// narrow page comes in from .88: the box is empty only while the page draws itself at its new
// size and says so (two or three frames). gone by .75 and then waiting for .88, it
// was empty for four or five frames, which read as a blink
const BIG_WHOLE = [0, .6], BIG_GONE = [.12, 1], BIG_OUT = [.12, .8], BIG_IN = [.2, .88], BIG_SPAN = .5, BIG_NEVER_MS = 250, BIG_SHOW_MS = 160;
// whether a box glides (boxGlide): a picture shown alone, drawn, or a page or a site in its frame. words
// are laid out again at every size on the way
function magicGlides(parts: BoxParts){
  return boxGlides(parts) || magicPageOn();
}
function magicPageOn(){
  return !!MB.body && !!MB.body.querySelector(":scope > .mbframe");
}
// how far a move has got, eased
function magicProgress(move: Animation){
  return move.effect!.getComputedTiming().progress || 0;
}
function magicMove(from: ReturnType<typeof magicMoveStop>, to?: BoxSeen | null, land?: { w: string; h: string } | null){
  const s = MB.el.style;
  if (s.visibility === "hidden" || cardPictureStill(window) || !from) magicSwapOff();
  if (s.visibility === "hidden") return;
  if (cardPictureStill(window)){
    MB.el.animate([{ opacity: 0, offset: 0 }], { duration: BIG_FADE_MS, easing: "ease" });
    return;
  }
  if (!from) return;
  MB.el.classList.add("moving");
  const time = { duration: BIG_MS * from.part, easing: BIG_EASE };
  const parts = magicParts(), glides = magicGlides(parts);
  let move: Animation;
  if (glides) [move, ...MB.moveParts] = boxGlide(MB.el, parts, from.seen, to || null, time);
  else {
    // no strength in the last frame: the box's own (held or not, .big), which the veil draws on the way
    move = MB.el.animate([{ ...from.at, opacity: 1 }, { left: s.left, top: s.top, width: s.width, height: s.height, opacity: 1 }], time);
    MB.moveParts = MB.veil ? [MB.veil.animate([{ opacity: 1 - +from.at.opacity }, { opacity: 1 - magicRest() }], { ...time, fill: "forwards" })] : [];
  }
  MB.move = move;
  // timed, so a stall on its way writes down what ran (watchMove, card-report.js)
  if (typeof watchMove === "function") watchMove(move, MB.view!.big ? "open" : "close", glides ? "glides" : "words");
  if (magicPageOn()) magicSwapStart(move, time, land || null);
  else magicSwapOff();
  move.onfinish = () => {
    if (MB.move !== move) return;
    const waiting = magicSwapLand();
    magicMoveOff(waiting);
    if (!MB.view!.big) MB.view!.solo(null);
    magicPlace();
  };
}
// the parts of the box that glide with it (the view's parts, boxGlide), its
// cut, which cuts it to the rectangle on its way and draws its outline round
// that (.mbcut), and its veil
function magicParts(): BoxParts {
  return { ...MB.view!.parts(), cut: MB.cut, veil: MB.veil };
}
// where the box is drawn now, however far a move has got, which stops there:
// its rectangle in the stage's pixels and its strength (at), and it and its
// parts as they are drawn on the screen (seen, boxSeen), and the share of the
// whole time the next move takes (part): all of it, or for a move turned
// round the time this one had spent, never under the picture's least
// (cardPictureTurn). null with reduced motion, where it never travels. turn:
// a move going the other way follows at once, so the page showing keeps its
// size and the strength it has (magicSwapStop); otherwise the page is let go
function magicMoveStop(turn?: boolean){
  let at = null;
  if (!cardPictureStill(window) && MB.el.classList.contains("on")){
    const cs = getComputedStyle(MB.el), seen = boxSeen(MB.el, magicParts());
    at = { at: { left: cs.left, top: cs.top, width: cs.width, height: cs.height, opacity: seen.opacity },
      seen, part: cardPictureTurn(MB.move) };
  }
  if (turn) magicSwapStop();
  magicMoveOff(turn);
  return at;
}
// the move and its parts' moves let go, so the box stands as it is laid out,
// and its cut and the outline it draws come off. the box lands at the strength its own
// rules give it: the veil is let go with the move and the box's style read
// while it still counts as moving (its strength does not ease then), so
// taking that off starts no fade. keep: the page's fade through goes on
// (a page waiting to be shown after the box has landed)
function magicMoveOff(keep?: boolean){
  if (MB.move){ MB.move.cancel(); MB.move = null; }
  for (const part of MB.moveParts || []) part.cancel();
  MB.moveParts = [];
  if (MB.cut && MB.cut.length){ MB.cut[0].classList.remove("gliding"); MB.cut[0].style.filter = ""; }
  if (!keep) magicSwapOff();
  void getComputedStyle(MB.el).opacity;
  MB.el.classList.remove("moving");
}
// a page or a site in the box, in its frame, as the box moves. the frame is
// never laid out at a size it shows: held at the size it was drawn at as the
// move is asked for (magicPageHold), the page that was showing stays at that
// size and fades out, from BIG_WHOLE toward BIG_GONE of the way, on the move's own time and curve,
// with nothing scaled. at BIG_OUT it is hidden and the frame is given the size it lands
// at (magicPageLand), the move's one layout of it, and the page draws itself
// there. when it says so (PAGE_DRAWN, magicDrawn) it fades in from where the
// box has got, never before BIG_IN of the way, and whole BIG_SPAN later. a
// page that says it late, or never, is shown when the box has landed. a page
// still on its way is not held: it is hidden on the way and shown as the box
// lands
function magicPageHold(){
  const b = MB.body;
  if (!b || !magicPageOn() || MB.el.classList.contains("loading") || b.style.flex === "none") return;
  const cs = getComputedStyle(b);
  Object.assign(b.style, { flex: "none", width: cs.width, height: cs.height });
}
// the size the body lands at, read off the box where it now stands (its size
// within its edge, under its bar), so the held body is not let go to read it
// and its frame is never laid out for nothing. null with no page, or one on its way
function magicPageLand(){
  if (!magicPageOn() || MB.el.classList.contains("loading")) return null;
  const cs = getComputedStyle(MB.el), px = (v: string) => parseFloat(v) || 0;
  return { w: px(cs.width) - px(cs.borderLeftWidth) - px(cs.borderRightWidth) + "px",
    h: px(cs.height) - px(cs.borderTopWidth) - px(cs.borderBottomWidth) - MB.body!.offsetTop + "px" };
}
// the share of the time at which a cubic-bezier curve has got to y of the way
function magicTimeAt(easing: string, y: number){
  const m = /cubic-bezier\(([^)]*)\)/.exec(easing);
  if (!m) return y;
  const [x1, y1, x2, y2] = m[1].split(",").map(Number);
  const B = (a: number, b: number, t: number) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++){ const t = (lo + hi) / 2; if (B(y1, y2, t) < y) lo = t; else hi = t; }
  return B(x1, x2, (lo + hi) / 2);
}
function magicSwapStart(move: Animation, time: { duration: number; easing: string }, land: { w: string; h: string } | null){
  const b = MB.body!, expanding = !!MB.view!.big, loading = MB.el.classList.contains("loading");
  const sw: MacPageSwap = MB.swap = { move, time, expanding, land: land || { w: b.style.width, h: b.style.height }, word: !!MB.view!.page && !loading,
    swapped: false, said: false, landed: false, shown: false, timer: 0, frame: 0, never: 0, fades: [] };
  if (loading || !b.style.width){
    // on its way, or never held: hidden on the way and shown as the box lands
    b.style.opacity = "0";
    sw.swapped = sw.said = true;
    sw.word = false;
    return;
  }
  const way = expanding ? 0 : 1, out = BIG_OUT[way], from = BIG_WHOLE[way], gone = BIG_GONE[way], seen = b.style.opacity === "" ? 1 : +b.style.opacity;
  b.style.opacity = "";
  if (seen < .01){ b.style.opacity = "0"; magicSwapRun(sw); return; }
  const keys: Keyframe[] = [{ opacity: seen }, ...from > 0 ? [{ opacity: seen, offset: from }] : [], { opacity: 0, offset: gone }, ...gone < 1 ? [{ opacity: 0 }] : []];
  sw.fades.push(b.animate(keys, { ...time, fill: "forwards" }));
  const at = magicTimeAt(time.easing, out) * time.duration;
  move.ready.then(() => { if (MB.swap === sw) sw.timer = window.setTimeout(() => magicSwapRun(sw, at), Math.max(0, at - Number(move.currentTime || 0))); });
}
// the page that was showing is unseen: the frame takes the size it lands at, and the page draws itself there
function magicSwapRun(sw: MacPageSwap, at?: number){
  if (MB.swap !== sw || sw.swapped) return;
  const left = at === undefined ? 0 : at - Number(sw.move.currentTime || 0);
  // the move's clock goes on by whole frames: within one of the time, the swap is in the next
  // frame, not after a run of short timers on a busy page thread. a frame's number is kept apart
  // from a timer's (sw.frame): the two are counted apart, so one let go as a timer let go of
  // whichever timer had the same number, the one that takes the stage down off the bar after
  // the box (magicSmall) among them
  if (left > 1 && sw.move.playState !== "finished" && !sw.landed){
    if (left > 17) sw.timer = window.setTimeout(() => magicSwapRun(sw, at), left);
    else sw.frame = requestAnimationFrame(() => magicSwapRun(sw, at));
    return;
  }
  const b = MB.body!;
  for (const f of sw.fades) f.cancel();
  sw.fades = [];
  sw.swapped = true;
  b.style.opacity = "0";
  // a frame already that size draws nothing and says nothing
  const same = b.style.width === sw.land.w && b.style.height === sw.land.h;
  Object.assign(b.style, { flex: "none", width: sw.land.w, height: sw.land.h });
  if (same || !sw.word) sw.said = true;
  magicSwapShow(sw);
}
// the page has drawn itself at a size (hooks.drawn): the one the frame was given
function magicDrawn(w: number, h: number){
  const sw = MB.swap;
  if (!sw || !sw.swapped || sw.said || Math.abs(w - parseFloat(sw.land.w)) > 1.5 || Math.abs(h - parseFloat(sw.land.h)) > 1.5) return;
  sw.said = true;
  magicSwapShow(sw);
}
// the new page shown: from where the box has got, on the move's own time and curve, or with a short fade
// once the box has landed
function magicSwapShow(sw: MacPageSwap){
  if (MB.swap !== sw || !sw.swapped || !sw.said || sw.shown) return;
  const b = MB.body!;
  if (sw.landed){
    sw.shown = true;
    clearTimeout(sw.never);
    b.style.opacity = "";
    const fade = b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: BIG_SHOW_MS, easing: "ease-out" });
    sw.fades.push(fade);
    fade.onfinish = () => { if (MB.swap === sw) magicSwapOff(); };
    return;
  }
  const a = Math.max(BIG_IN[sw.expanding ? 0 : 1], magicProgress(sw.move)), z = Math.min(1, a + BIG_SPAN);
  if (a >= .98) return;   // shown as it lands
  const keys: Keyframe[] = [{ opacity: 0 }, { opacity: 0, offset: a }, { opacity: 1, offset: z }];
  if (z < 1) keys.push({ opacity: 1 });
  const fade = b.animate(keys, { ...sw.time, fill: "forwards" });
  // on the move's own clock from its next frame: given the move's start, not the time it has spent
  // (which waits a frame to start and then runs a frame behind it)
  const start = sw.move.startTime;
  if (start != null) fade.startTime = start;
  else fade.currentTime = sw.move.currentTime;
  sw.fades.push(fade);
  sw.shown = true;
}
// the box has landed: whether the page is still to be shown after it (the box is then let go but not the page)
function magicSwapLand(){
  const sw = MB.swap;
  if (!sw || sw.shown && !sw.landed) return false;
  sw.landed = true;
  if (!sw.swapped){
    // the swap never ran (a very short turn round, a page thread late): the frame takes its size now, unseen
    sw.swapped = true;
    for (const f of sw.fades) f.cancel();
    sw.fades = [];
    MB.body!.style.opacity = "0";
    const same = MB.body!.style.width === sw.land.w && MB.body!.style.height === sw.land.h;
    Object.assign(MB.body!.style, { flex: "none", width: sw.land.w, height: sw.land.h });
    if (same || !sw.word) sw.said = true;
  }
  magicSwapShow(sw);
  if (!sw.shown) sw.never = window.setTimeout(() => { if (MB.swap === sw){ sw.said = true; magicSwapShow(sw); } }, BIG_NEVER_MS);
  return true;
}
// a move going the other way follows: what the page shows now stays, at the size it is held at and the
// strength it has, and fades out from there
function magicSwapStop(){
  const sw = MB.swap, b = MB.body;
  if (!b) return;
  const op = sw ? +getComputedStyle(b).opacity : 1;
  if (sw){
    clearTimeout(sw.timer); cancelAnimationFrame(sw.frame); clearTimeout(sw.never);
    for (const f of sw.fades) f.cancel();
    MB.swap = null;
  }
  b.style.opacity = op < .995 ? String(op) : "";
}
// the page let go: its frame laid out as the box is, its strength its own
function magicSwapOff(){
  const sw = MB.swap, b = MB.body;
  MB.swap = null;
  if (sw){
    clearTimeout(sw.timer); cancelAnimationFrame(sw.frame); clearTimeout(sw.never);
    for (const f of sw.fades) f.cancel();
  }
  if (b && (b.style.flex || b.style.opacity)) Object.assign(b.style, { flex: "", width: "", height: "", opacity: "" });
}
// the green button: the box expanded, nine tenths of the window, as the
// person works in it. it grows out of its place beside the card (magicMove)
// as the shade fades in, whole and in its held look, and the stage stands
// over the bar until the shade has faded out again (body.mbup). from: what
// held the focus as it was asked for, which has it again as the box goes back,
// and whether the box held the keys then (bigHeld), which it does again
function magicBig(from: Element | null | undefined){
  if (!MB.el || !MB.el.classList.contains("on") || MB.view!.big || MB.sinking) return;
  MB.bigFrom = from && from !== document.body ? from : null;
  MB.bigHeld = MB.el.classList.contains("held");
  magicPageHold();
  const was = magicMoveStop(true);
  magicFadeStop();
  clearTimeout(MB.bigDown);
  MB.view!.expand(true);
  document.body.classList.add("mbbig", "mbup");
  queueFatCaret();   // the caret of a field under it goes out (the fat caret)
  magicPlace();
  magicMove(was, null, magicPageLand());
}
// and back beside its card, shrinking into its place as the shade fades
// (magicMove), by the button again, Escape, a click on the shade, or the box
// going; one that does not travel shows its words again at once. the focus
// goes back before it sets off (magicFocusBack), so it shrinks toward the
// strength it rests at, held or not, from the first frame
function magicSmall(){
  if (!MB.el || !MB.view!.big) return;
  magicPageHold();
  const was = magicMoveStop(true);
  const s = MB.el.style, big = { left: s.left, top: s.top, width: s.width, height: s.height };
  MB.view!.expand(false);
  document.body.classList.remove("mbbig");
  clearTimeout(MB.bigDown);
  // the caret of a field under it comes back where it is once the shade has gone
  MB.bigDown = setTimeout(() => { document.body.classList.remove("mbup"); queueFatCaret(); }, BIG_MS);
  magicPlace();
  magicFocusBack();
  // a picture or a page glides back (magicMove): where it lands is read off its place
  // beside the card, as it will stand there with the keys gone back where they
  // were (boxLanded), its page's size there in the same read (magicPageLand), and it
  // is laid out expanded again for the way
  let to = null, land = null;
  const parts = magicParts();
  if (was && magicGlides(parts) && s.visibility !== "hidden" && !cardPictureStill(window)){
    to = boxLanded(MB.el, parts);
    land = magicPageLand();
    Object.assign(s, big);
  }
  magicMove(was, to, land);
  if (!MB.move) MB.view!.solo(null);
}
// the keys back to where they were as the box was expanded. a box that held
// them then keeps them, wherever in it they are, unless the person has given
// them back to the card meanwhile. one that did not gives them back: the focus
// to what held it, the typing box with its caret and selection as they were,
// unless the person has put it somewhere else on the board meanwhile, and the
// box lets go of them if a click in it or the keys handed them over since
function magicFocusBack(){
  const back = MB.bigFrom, held = MB.bigHeld, now = document.activeElement;
  MB.bigFrom = null; MB.bigHeld = false;
  if (held) return;
  if (back && back.isConnected && now !== back && (!now || now === document.body || MB.el.contains(now)) &&
    !(MB.came && MB.came.ta === back && keysBack(MB.came))) back.focus({ preventScroll: true });
  if (!MB.el.classList.contains("held")) return;
  const live = document.activeElement;
  magicHold(false);
  if (live && MB.el.contains(live)) live.blur();
}
// Escape puts the expanded box back, typed on the board or in its page
// (hooks.escape), unless something over it holds the keys: the project list,
// the search, the settings, a page's menu or an open picture, which Escape
// shuts first. heard after anything on the board that answers Escape, and
// ahead of the board's own Escape, which would unselect the card
function magicEscape(){
  if (!MB.el || !MB.view!.big || MB.sinking || !boardKeysLive() || projOpen() || searchBar.isOpen() || p3Zoom || cardPictureShown) return false;
  magicSmall();
  return true;
}
if (MB.el) addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.defaultPrevented || e.repeat || imeKey(e)) return;
  if (magicEscape()){ e.preventDefault(); e.stopImmediatePropagation(); }
});
// the card's rectangle on the stage, the fit's edges and the largest box
// there is room for beside it, or null with no card laid out to stand beside
function magicRoom(){
  const card = document.querySelector("main"), stage = document.getElementById("stage");
  if (!card || !stage) return null;
  const S = stageScale || 1, sr = stage.getBoundingClientRect(), r = card.getBoundingClientRect();
  if (r.width < 1 || card.classList.contains("region-off")) return null;
  const lim = frameLimits();
  const rect = { left: (r.left - sr.x) / S, top: (r.top - sr.y) / S, width: r.width / S, height: r.height / S };
  const fit: MagicFit = { scale: S, tx: stageTx, right: lim.right + FRAME_CLEAR, clear: FRAME_CLEAR };
  return { S, sr, rect, fit, most: MagicBox.place(rect, fit) };
}
// the stroke of the line that pipes a response out of the box (PIPE_STROKE
// reads it): 4/3 wide, two thirds of the 2 the connector mock drew
const LINE = { width: 4 / 3 };
if (MB.el){
  // the card moves under the box when it is dragged or sized, and gets shorter
  // when the page switcher needs its foot: the box follows each of those
  const card = document.querySelector("main");
  if (card) new MutationObserver(magicPlace).observe(card, { attributes: true, attributeFilter: ["style", "class"] });
  // words that change height after they are drawn (a font arriving) take the
  // box with them
  if (window.ResizeObserver) MB.words = new ResizeObserver(() => magicPlace());
}
// the body says when the box is on and held (body.mbheld), for the card's
// faint shadow and fade, read off the box's own classes whatever changes them.
// a box going out is no longer held, so the card's dim lifts as it goes
if (MB.el) new MutationObserver(() => document.body.classList.toggle("mbheld",
  MB.el.classList.contains("on") && MB.el.classList.contains("held") && !MB.el.classList.contains("sinking"))).observe(MB.el, { attributeFilter: ["class"] });
// and when it stands beside the card (body.mbon), so the card is faded for it
// only while it is there to be: on, and not hidden for want of room or a picture (magicPlace), which a
// window too narrow for it leaves the card as if it had none
if (MB.el) new MutationObserver(() => document.body.classList.toggle("mbon",
  MB.el.classList.contains("on") && MB.el.style.visibility !== "hidden")).observe(MB.el, { attributeFilter: ["class", "style"] });
// and when a full-screen overlay the body holds is up that stands under the sent
// bubble's own height (body.overlayup, for the flight lowered under it in the sheet):
// a picture zoomed in the player's panel, a veil, the folder picker's shade, a picture
// opened full screen. the project list's, the search's and the expanded box's shades
// mark the body themselves
markCovers("#p3zoom.on, .qn-veil.open, .fp-veil, #picfull.on");
// which of the two is being worked in, the card or its box. clicking or
// focusing into the box hands it over; clicking anywhere else, or the focus
// going into the card to type, hands it back, as magic box 2 takes and gives
// back the keys (miniHold). the box's held class is all there is to it: the
// one held stands up on the card's shadow and the other settles. on its way
// to or from its expanded place the box's strength is its move's
// (magicMove), which would jump to the new one at once: its veil goes there
// from where it is over the box's own .2s instead
function magicHold(inside: boolean){
  if (!MB.el) return;
  const held = inside && MB.el.classList.contains("on"), changed = held !== MB.el.classList.contains("held");
  MB.el.classList.toggle("held", held);
  if (MB.move && changed && MB.veil)
    MB.moveParts!.push(MB.veil.animate([{ opacity: getComputedStyle(MB.veil).opacity }, { opacity: 1 - magicRest() }],
      { duration: 200, easing: "ease", fill: "forwards" }));
  if (!inside) MB.came = null;
}
// where the person is on the card as the box takes the keys, kept while the box
// holds them: the typing box with its selection, or none for the card itself.
// a click in the box and the key both come here, before the focus has moved
function magicRemember(){
  if (!MB.el || MB.el.classList.contains("held")) return;
  MB.came = keysCame(MB.id);
}
// the card's typing box as the keys leave it for the box or for the response
// piped out beside it (pipeRemember): its selection, or null when the person
// was not typing in it
function keysCame(id: string | null){
  const el = id != null && els[id];
  const ta = el && el.field!.focused() ? el.ta : null;
  return ta && { id, ta, start: ta.selectionStart, end: ta.selectionEnd, dir: ta.selectionDirection } as KeysCame;
}
// and back into it with its caret and selection as they were: false with no
// typing box to go back to
function keysBack(came: KeysCame | null | undefined){
  const el = came && els[came.id];
  if (!el || el.ta !== came.ta) return false;
  el.ta.focus({ preventScroll: true });
  // the editor's range is an anchor and a head, a plain field's is a start, an end and a direction
  const back = came.dir === "backward";
  if (el.field!.formatted()) el.ta.setSelectionRange(back ? came.end : came.start, back ? came.start : came.end);
  else el.ta.setSelectionRange(came.start, came.end, came.dir);
  return true;
}
// the box takes the keys as a click in it takes them: the card's typing box or
// button lets go of the focus and the box is the held one. a page or a site in
// the box is not handed the focus (the board does not let a page take it, see
// magicFocusCame); the person's click or Tab puts the keys in it
function magicEnter(){
  magicRemember();
  const live = document.activeElement;
  if (live && live !== document.body && !MB.el.contains(live) && typeof live.blur === "function") live.blur();
  magicHold(true);
}
// and back: the typing box with its caret and selection as they were, or the
// card itself with nothing focused. whatever in the box held the focus lets go
function magicBack(){
  if (!boardMagicHeld()) return;
  const came = MB.came;
  magicHold(false);
  if (keysBack(came)) return;
  const live = document.activeElement;
  if (live && MB.el.contains(live)) live.blur();
}
addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  // a press on the open picture (#picfull) is the picture's, and leaves the
  // box held or not as it was
  if (e.target.closest?.("#picfull")) return;
  const into = !!MB.el?.contains(e.target);
  // and one on the box's cross or green button leaves the box held or not as
  // it was: the card keeps its look while the box sinks away or expands
  if (into && e.target.closest?.(".mbclose, .mbgrow")) return;
  // so does one on the dimmed board round the expanded box, which puts it
  // back held or not as it was expanded (magicFocusBack)
  if (e.target.closest?.("#mbshade")) return;
  if (into) magicRemember();
  magicHold(into);
}, true);
addEventListener<"focusin", Targeted<FocusEvent, MaybeElement>>("focusin", e => {
  if (MB.el?.contains(e.target)) magicHold(true);
  else {
    MB.back = e.target;   // where the person was, for a page that takes the keys
    if (e.target.closest?.("main")) magicHold(false);
  }
}, true);
// a page or a site in the box never takes the keys by itself: one that focuses
// its own field as it loads, or at any time after, would pull the person out of
// whatever they are typing. a click inside the frame never reaches the board
// and no focusin comes either: the board's window only loses the focus, to the
// frame. the person's own way in is a click with the pointer over the box, or a
// Tab; the focus arriving any other way is the page's doing, and it goes
// straight back to where the person was. that is read once the board's window
// has let go, a moment after it hears of it: a focus put back while the frame
// is still taking it is taken by the board's page alone, and every key typed
// after it still goes to the frame. an agent's own page is also stopped from
// trying (MagicBox.pageDoc); a website is not the board's to change.
// where the pointer is comes from the board's own pointer events: a frame
// keeps them to itself while the pointer is over it, so a pointer that went
// straight into one would never be heard. the frame's cover (.mbcover) is what
// the pointer lands on first, and it comes off as it does; the board then
// knows the pointer is at the box until it hears it anywhere else
if (MB.el){ MB.over = false; MB.tabbed = 0; MB.back = null; MB.came = null; }
function magicPointer(e: Targeted<PointerEvent, Node>){
  const over = !!MB.el && MB.el.classList.contains("on") && MB.el.contains(e.target);
  if (over === MB.over) return;
  MB.over = over;
  MB.el.classList.toggle("over", over);
}
for (const type of ["pointerover", "pointermove", "pointerdown"] as const) addEventListener(type, magicPointer, true);
addEventListener("keydown", e => { if (e.key === "Tab") MB.tabbed = Date.now(); }, true);
function magicFocusCame(){
  const into = document.activeElement;
  if (!MB.el || !MB.el.contains(into)) return;
  if (MB.over || Date.now() - MB.tabbed! < 1000){ magicHold(true); return; }
  if (MB.back && MB.back.isConnected && !MB.el.contains(MB.back)) MB.back.focus!({ preventScroll: true });
  else into!.blur();
}
addEventListener("blur", () => setTimeout(magicFocusCame));
// command+a in the held box picks the box's words alone, not the whole board's
addEventListener<"keydown", Targeted<KeyboardEvent, MaybeElement>>("keydown", e => {
  const words = MB.el?.classList.contains("held") && MB.body!.querySelector(".mbtext");
  if (!words || !(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "a") return;
  const t = e.target;
  if (t?.closest?.("input, textarea, [contenteditable]") && !MB.el.contains(t)) return;
  e.preventDefault();
  getSelection()!.selectAllChildren(words);
});
// control+shift+left and right while the box is expanded go to the widget's
// page in it, which flips its items with them, as they would with the keys in
// the page (view.widgetKey), and not to the cards under the dimmed board.
// heard in capture, ahead of the board's and the small card's own, and only
// while nothing over the box holds the keys (magicEscape). a box that holds
// no widget's page, or one put back, leaves the keys as they were
if (MB.el) addEventListener("keydown", e => {
  if (!FOCUS || !MB.view!.big || e.altKey || imeKey(e) || !boardKeysLive() || projOpen() || searchBar.isOpen() || p3Zoom || cardPictureShown) return;
  const shortcut = cardShortcut(e);
  if (!shortcut || shortcut.action !== "navigate" || !MB.view!.widgetKey(e)) return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);

// ---- the response piped out beside a long reply -------------------------------
// the card's typing row grows in two steps. it grows a line at a time to the
// sheet's cap, its first step, and scrolls inside that; once what is typed
// would reach the line right under the card's top bar (pipeReach), the box the
// row stands in rises to its second step, as tall as leaves the response's
// first two lines whole under the card's head (pipeTall, rowRise), and the card's response is
// piped out beside the card (pipeSync), to be read while the reply is typed. it
// stands right of the card, or left of it, over the ticket list,
// when the card's magic box stands on the right or the right has no room for
// it. it is a second magic box: placed and sized as the box is
// (MagicBox.place), with its first line lowered level with the card's
// (pipeLevel), drawn by the box's view (magicView), on the box's own
// rules, coming, rising and sinking by the box's own steps (boxCome, boxRise,
// boxSink), and taking the keys as the box does: a click in it, control+option
// toward it (pipeJump), and control+option+up and down, for which it is the
// card's response while it is out (cardAnswerOff); control+S scrolls it while
// it holds them. the reply sent, or cut back clearly under the first step, it
// goes back into the card. the phone, and the Mac's own phone view, keep one
// step. it rises and sinks quicker than the box, over PIPE_MS on the box's
// curve, and dims what it stands for and over to PIPE_DIM (pipeDim). its brace
// stops PIPE_CLEAR short of the card and of it (pipeBrace), its lines
// PIPE_STROKE wide, half LINE.width, dashed 6 long with gaps of 4 (BRACE),
// as the box's two lines to its card were before they were one, then none
const PIPE_MS = 600, PIPE_DIM = .1, PIPE_CLEAR = 8;
const PIPE_STROKE = LINE.width / 2;
const BRACE = { share: 52 / 488, dash: 6, space: 4 };
const PIPE: PipeBox = { el: document.getElementById("pipebox")!, line: document.getElementById("pipeline")!,
  ground: document.getElementById("pipeground")!, id: null, raw: null, ms: PIPE_MS,
  aside: ["tickets"].map(id => document.getElementById(id)!).filter(Boolean), dim: pipeDim,
  dimmed: null, dimAt: { reply: "", aside: "" },
  side: null, came: null, top: null, rise: { t: 1, dir: 0, fast: 1, raf: 0, last: 0, then: null } };
if (PIPE.el){
  PIPE.view = magicView(PIPE.el, { placed: () => pipePlace() });
  PIPE.body = PIPE.view.body;
  // its words as the card's answer is to the response's caret (replyCaret) and
  // to control+S (responseScrollKey): one handle, kept for as long as the page
  if (window.ResizeObserver) PIPE.sized = new ResizeObserver(() => pipePlace());
  PIPE.part = { replyview: PIPE.body, box: PIPE.el, get reply(){ return PIPE.body!.querySelector(".mbtext"); } };
}

// the row's two steps, once each card's tick has set it to its words' own
// height. words: the row was measured just now, so its height is its words';
// false keeps what it measured last (a fit, the card changing size). the first
// step is the sheet's cap, read off the row while its box stands at it, and
// the second is never under the first. the decision (pipeOut) reads the words
// and the two steps, and nothing it moves changes them: the row's own height
// is only ever its words' (the tick's), and the second step is read off the
// room the row's box takes, whatever its height
function pipeStep(id: string, words = true){
  const el = els[id];
  if (!el || !el.field) return;
  const row = el.field.view ? el.field.view.scrollDOM : el.ta;
  if (words) el.rowWords = parseFloat(row.style.height) || 0;
  const was = el.box.classList.contains("piped"), rs = getComputedStyle(row);
  if (!el.box.classList.contains("tallrow")) el.rowFirst = parseFloat(rs.maxHeight) || 0;
  const over = el.rowFirst && el.rowWords! > el.rowFirst + 0.5;
  if (el.rowFirst && (was || over)){
    const tall = Math.round(Math.max(el.rowFirst, pipeTall(el)));
    if (!(Math.abs((el.rowTall || 0) - tall) <= 1)) el.rowTall = tall;
  }
  const line = parseFloat(rs.lineHeight) || 0;
  const out = pipeOut(was, el.rowWords!, el.rowFirst!, !was && over ? pipeReach(el, row, rs, line) : 0, line);
  if (out !== was){
    el.box.classList.toggle("piped", out);
    if (out){
      // the answer to its head, where the two lines left in sight are its first
      el.pipeScroll = el.replyview.scrollTop;
      el.replyview.scrollTop = 0;
    } else {
      // cut back, the answer goes back to where it was read; sent, the row is
      // empty and the card's next page keeps its own place
      if (el.pipeScroll != null && /\S/.test(el.field.text())) el.replyview.scrollTop = el.pipeScroll;
      el.pipeScroll = null;
    }
  }
  // the row's box: up while the response is out, to the second step or to the
  // words where they stand under it (rowHigh), so words deleted take it down
  // with them; sinking from there to the row's words when it goes back in; and
  // down at once when the row is emptied (sent)
  if (out){ el.rowHigh = Math.min(el.rowTall || 0, el.rowWords!); rowRise(el, 1); }
  else if (!/\S/.test(el.field.text())) rowFlat(el);
  else if (el.rowRise && el.rowRise.t > 0) rowRise(el, -1);
  if (id === shownId) pipeSync();
}

// whether the row stands at its second step with the response piped out, from
// the words' height, the first step, the height at which the words reach the
// line under the card's top bar (pipeReach) and the row's line, all in the
// row's own pixels: once the words reach that line, and from then on until
// they are a whole line under the first step, so a key typed and taken back at
// either edge moves nothing
function pipeOut(was: boolean, words: number, first: number, reach: number, line: number){
  if (!first) return false;
  if (was) return words > first - line;
  return words > Math.max(first, reach) + 0.5;
}

// how tall the words stand once their first line is the line right under the
// card's top bar: from the row's foot, where they stand, up to the bar's foot,
// less that line, with the row's own padding over the first line. read off the
// card as it is laid out, in the stage's pixels the row is in; nothing the
// steps move changes it, as the row's foot stands on the bar's floor and the
// top bar at the card's head
function pipeReach(el: CardParts, row: HTMLElement, rs: CSSStyleDeclaration, line: number){
  const S = stageScale || 1;
  const foot = row.getBoundingClientRect().bottom, bar = el.topbar!.getBoundingClientRect().bottom;
  return (foot - bar) / S - line + (parseFloat(rs.paddingTop) || 0);
}

// the box the typing row stands in, rising from the first step (t 0) to the
// second (t 1) on the magic box's time and curve (RISE_MS, riseEase), and
// sinking back to the row's own height. its height, --row-box, is the row's
// cap and the bar's least height while it is up (.tallrow): the row keeps its
// words' height on the bar's floor inside it, so its last line, where the caret
// is, stays where it was and the bar's line rises and sinks over it
function rowRise(el: CardParts, dir: number){
  const r = el.rowRise || (el.rowRise = { t: 0, dir: 0, raf: 0, last: 0 });
  r.dir = dir;
  if (!r.raf && (dir > 0 ? r.t < 1 : r.t > 0)){
    r.last = performance.now();
    r.raf = requestAnimationFrame(now => rowRiseStep(el, now));
  }
  rowBox(el);
}
function rowRiseStep(el: CardParts, now: number){
  const r = el.rowRise!;
  r.t = Math.min(1, Math.max(0, r.t + r.dir * (now - r.last) / RISE_MS));
  r.last = now;
  rowBox(el);
  r.raf = (r.dir > 0 ? r.t < 1 : r.t > 0) ? requestAnimationFrame(next => rowRiseStep(el, next)) : 0;
}
function rowFlat(el: CardParts){
  const r = el.rowRise;
  if (!r) return;
  cancelAnimationFrame(r.raf);
  r.raf = 0; r.dir = 0; r.t = 0;
  rowBox(el);
}
// its height where the rise has got to: from the row's own height under the
// first step (its words', or the first step's) up to the second, or to the
// words where they stand under it (rowHigh, kept from the last key while the
// response was out, so a sink starts where the box stood). the row's
// words keep their foot where it stands as the box changes height: what is
// out of sight under the row stays under it, so the box opens and closes over
// the words and never under them. a scrolled row left to itself keeps its
// top, and with the caret up in the words that took the caret up with the box
// and brought the lines under it into sight. what is under it is read once
// for a move (rowKept), and again only once the words or the scroll have
// changed by other hands, so a scroll rounded to the screen's pixels does not
// creep over the frames
function rowBox(el: CardParts){
  const r = el.rowRise, up = !!r && r.t > 0;
  const row = el.field!.view ? el.field!.view.scrollDOM : el.ta, kept = el.rowKept;
  const under = kept && kept.height === row.scrollHeight && Math.abs(kept.top - row.scrollTop) < 1 ? kept.under
    : row.scrollHeight - row.scrollTop - row.clientHeight;
  let moved = false;
  if (up){
    const low = Math.min(el.rowFirst!, el.rowWords!), high = Math.max(low, el.rowHigh || 0);
    const px = (low + (high - low) * riseEase(r.t)).toFixed(2) + "px";
    if (el.rowBoxAt !== px){ el.rowBoxAt = px; el.box.style.setProperty("--row-box", px); moved = true; }
  }
  if (el.box.classList.contains("tallrow") !== up){ el.box.classList.toggle("tallrow", up); moved = true; }
  if (!moved) return;
  const at = row.scrollHeight - row.clientHeight - under;
  if (Math.abs(row.scrollTop - at) > 0.5) row.scrollTop = at;
  el.rowKept = { under, top: row.scrollTop, height: row.scrollHeight };
}

// the second step: the row as tall as it can stand with the response's first
// two lines (pipeLines) still at full ink over the answer's fade at the card's
// foot, which is --replyfade over the answer's clear air above the top of what
// stands at the foot: the answer's own margin under it, as boxBand reads it.
// read off the card as it is laid out
// now, with the answer at its head, so the title's lines, the answered bubbles
// over the response, the sent panel and the card's own size all count. a
// response of one line keeps that one, and one with none keeps the response's
// top. what is read off the page is the screen's, and is turned into the
// stage's pixels, which the answer, its scroll and the row are in. the room
// the row takes is its box's, the row and the send square's own seat in the
// bar (the compose), which is the row while it stands under the first step
// and the box's height while the box is up, so the step reads the same at
// every height of the box and of the words in it
function pipeTall(el: PipeCardParts){
  const view = el.replyview, S = stageScale || 1;
  const fade = parseFloat(getComputedStyle(el.box).getPropertyValue("--replyfade")) || 0;
  const air = parseFloat(getComputedStyle(view).marginBottom) || 0;
  const lines = pipeLines(el.reply, 2);
  const foot = lines == null ? el.reply.getBoundingClientRect().top : lines;
  // how much more the row may take: from the top of what stands at the foot up
  // to that line's foot with the answer at its head, less the fade and the air
  const room = (el.pendwrap.getBoundingClientRect().top - foot) / S - view.scrollTop - fade - air;
  return el.send.parentNode!.getBoundingClientRect!().height / S + room;
}

// the foot of a response's first n lines on screen, read off its words as
// they are laid out, a heading, a list or a code block alike, or of as many as
// it has; null for one with no words. a button's words (a code block's copy)
// are not the response's. whole: the last of those lines, its top and foot
function pipeLines(reply: Node, n: number, whole = false): any{
  const walk = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT) as TextWalker, range = document.createRange();
  const lines: { top: number; bottom: number }[] = [];
  for (let t = walk.nextNode(); t; t = walk.nextNode()){
    if (!/\S/.test(t.data) || t.parentElement?.closest("button")) continue;
    range.selectNodeContents(t);
    for (const r of range.getClientRects()){
      if (r.height < 1) continue;
      const line = lines.find(l => r.top < l.bottom - 1 && r.bottom > l.top + 1);
      if (line){ line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); }
      else if (lines.length < n) lines.push({ top: r.top, bottom: r.bottom });
      else if (r.top >= lines[n - 1].bottom - 1) return whole ? lines[n - 1] : lines[n - 1].bottom;
    }
  }
  const last = lines[lines.length - 1];
  return !last ? null : whole ? last : last.bottom;
}

// the card whose response is piped out, or null: the card on screen, on the
// board, its row at the second step, with a response to show. shut: the same
// card with its row back under the step instead, which it sinks back into
function pipeCard(shut?: boolean){
  const cls = document.body.classList;
  if (!FOCUS || shownId == null || draft || phoneWanted || cls.contains("home") || cls.contains("editmode")) return null;
  const el = els[shownId];
  if (!el || !el.box.classList.contains("sel")) return null;
  const out = el.box.classList.contains("piped") && /\S/.test(el.reply.textContent);
  return out === !shut ? el : null;
}
function pipeSync(){
  if (!PIPE.el) return;
  const el = pipeCard();
  if (!el){
    // the row cut back or the reply sent on the card on screen: it sinks back
    // into the card. anything else takes it off at once
    if (PIPE.id === null) return;
    if (PIPE.id === shownId && pipeCard(true)) pipeSink();
    else pipeOff();
    return;
  }
  // the response the card shows, its live one
  const raw = el.reply.dataset.raw || "";
  if (PIPE.id !== shownId){
    // new beside the card: it comes flat, as a box new on its card does, and
    // rises once it is placed
    pipeOff();
    PIPE.id = shownId;
    boxCome(PIPE, 0);
    pipeDraw(raw);
  } else {
    if (PIPE.raw !== raw) pipeDraw(raw);
    // out again while it sank: it rises back from where it is
    boxBack(PIPE);
  }
  pipePlace();
}
function pipeDraw(raw: string){
  PIPE.raw = raw;
  PIPE.view!.draw({ kind: "markdown", text: raw });
  const words = PIPE.part!.reply;
  if (words && PIPE.sized) PIPE.sized.observe(words);
  PIPE.el.classList.add("on");
}
// off the page with what it held, at once, and left risen for the next
function pipeOff(){
  if (!PIPE.el) return;
  PIPE.el.classList.remove("on", "held", "rising");
  document.body.classList.remove("pipekeys");
  magicRiseStop(PIPE);
  magicRiseSet(1, PIPE);
  PIPE.line.classList.remove("on");
  if (PIPE.ground) PIPE.ground.classList.remove("on");
  if (PIPE.id === null) return;
  PIPE.id = null; PIPE.raw = null; PIPE.side = null; PIPE.came = null; PIPE.top = null;
  if (PIPE.sized) PIPE.sized.disconnect();
  PIPE.view!.clear();
}
// back into the card: it sinks as the box sinks, and what it dimmed comes back
// with it; one not on screen just goes
function pipeSink(){
  if (!PIPE.el || PIPE.rise.then) return;
  boxSink(PIPE, pipeOff);
}

// what it dims as it comes out, on its own rise (magicRiseSet, p the rise
// eased): the card's own copy of the response, and on the card's left the
// ticket list it lies over, each down to a tenth (PIPE_DIM) once
// it is risen and whole again once it is flat, on the same frames. hidden for
// want of room, or off the page, it dims nothing. each is written only when it
// changes, so the card's watch (follow) hears nothing of a placing that moved nothing
function pipeDim(p = riseEase(PIPE.rise.t)){
  const el = PIPE.id === null ? null : els[PIPE.id] || null;
  const shown = !!el && PIPE.el.classList.contains("on") && PIPE.el.style.visibility !== "hidden";
  const a = shown && p > 0 ? (1 - (1 - PIPE_DIM) * p).toFixed(4) : "";
  const aside = PIPE.side === "left" ? a : "";
  if (PIPE.dimmed !== el){
    if (PIPE.dimmed) PIPE.dimmed.reply.style.opacity = "";
    PIPE.dimmed = el; PIPE.dimAt.reply = "";
  }
  if (el && PIPE.dimAt.reply !== a){ PIPE.dimAt.reply = a; el.reply.style.opacity = a; }
  if (PIPE.dimAt.aside !== aside){
    PIPE.dimAt.aside = aside;
    for (const node of PIPE.aside) node.style.opacity = aside;
  }
}

// beside the card where the magic box stands (magicRoom, MagicBox.place), on
// the right, or on the left while the card's box stands on the right or the
// right has no room for it. a side it took stays its side for as long as it
// is out, unless the box comes to it or its room goes. with no room either
// side it is hidden where it is, still out, dimming nothing, and is back when
// the window gives it the room, as the box is. it stands lower than the box:
// its first line level with the first line of the card's own copy
// (pipeLevel), and from there as tall as its words, down to the whole box's
// foot at most, where a long response scrolls. sinking, it keeps where it
// stood
function pipePlace(){
  if (!PIPE.el || !PIPE.el.classList.contains("on")) return;
  PIPE.line.classList.remove("on");
  const room = magicRoom();
  const fit = room && { ...room.fit, left: frameLimits().left - FRAME_CLEAR };
  const most: Record<string, MagicRect & { shown: boolean }> | null = room && { right: room.most, left: MagicBox.place(room.rect, fit!, null, "left") };
  const free: Record<string, boolean> = { right: !!most && most.right.shown && !boardMagicShown(), left: !!most && most.left.shown };
  const side = free[PIPE.side!] ? PIPE.side : free.right ? "right" : free.left ? "left" : null;
  if (!side){
    PIPE.el.style.visibility = "hidden";
    if (PIPE.ground) PIPE.ground.classList.remove("on");
    pipeDim();
    return;
  }
  PIPE.side = side;
  const want = PIPE.view!.want(most![side], room!.S);
  const at = MagicBox.place(room!.rect, fit!, want, side);
  const level = pipeLevel(room!);
  if (level){
    const foot = most![side].top + most![side].height;
    if (!PIPE.rise.then || PIPE.top == null) PIPE.top = level.top - level.lead;
    at.top = PIPE.top;
    at.height = Math.min(want ? want.height! : Infinity, foot - at.top);
  }
  const rect = { left: at.left + "px", top: at.top + "px", width: at.width + "px", height: at.height + "px" };
  Object.assign(PIPE.el.style, rect, { visibility: "" });
  // the patch of the board under it, in its place and shape
  if (PIPE.ground){ Object.assign(PIPE.ground.style, rect); PIPE.ground.classList.add("on"); }
  pipeDim();
  // the brace's top end, the top edge of its top arm, on the tops of its first
  // line's tall letters
  pipeLine(room!.rect, at, side, most![side], level && level.lead + level.ink + PIPE_STROKE / 2);
  boxRise(PIPE);
}

// where its words' first line stands, in the stage's pixels: the top of the
// first line of the card's own copy of the response (the one it dims), as the
// card lays it out with its answer at its head, as it stood when the response
// piped out (pipeStep), so it follows what stands over the response and the
// card's size, and stays where it is while the card's answer scrolls. that
// line down under the typing box, it stays a line over the typing box. lead:
// how far under its own top its first line stands, its words at their head;
// ink: how far under that line's top its tall letters' tops stand (pipeInk),
// where the brace starts. null for a response with no words in either
function pipeLevel(room: NonNullable<ReturnType<typeof magicRoom>>){
  const el = PIPE.id === null ? null : els[PIPE.id], words = PIPE.part!.reply;
  const first = el && pipeLines(el.reply, 1, true), own = words && pipeLines(words, 1, true);
  if (!first || !own) return null;
  const S = room.S, head = first.top + el.replyview.scrollTop * S;
  const under = el.pendwrap.getBoundingClientRect().top - (first.bottom - first.top);
  const top = Math.min(under, head);
  return { top: (top - room.sr.y) / S, lead: (own.top - PIPE.el.getBoundingClientRect().top) / S + PIPE.body!.scrollTop,
    ink: pipeInk(words) };
}
// the top of a line's words as they are seen, the tops of its tall letters (an
// l, a d, a capital), under the top the page lays the line out from: the
// font's own ascent less theirs, in the type of the first of the words, a
// heading's or the answer's, measured by a canvas and so in the stage's pixels
// the type is set in. nothing where no canvas can measure it
function pipeInk(words: Element){
  const walk = document.createTreeWalker(words, NodeFilter.SHOW_TEXT) as TextWalker;
  let t = walk.nextNode();
  while (t && (!/\S/.test(t.data) || t.parentElement?.closest("button"))) t = walk.nextNode();
  const cs = getComputedStyle(t ? t.parentElement! : words);
  const pen = PIPE.pen || (PIPE.pen = document.createElement("canvas").getContext("2d"));
  if (!pen) return 0;
  pen.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
  const m = pen.measureText("Hdl");
  if (!(m.fontBoundingBoxAscent > 0 && m.actualBoundingBoxAscent > 0)) return 0;
  return Math.max(0, m.fontBoundingBoxAscent - m.actualBoundingBoxAscent);
}

// the brace from the card to it, in the stage's pixels: a { when it stands on
// the card's right and a } on its left, its arms reaching toward it and its
// point toward the card. two sets of three straight lines meeting square, one
// over the other: the upper runs from its top arm along the spine and out
// toward the card, and the lower from the card back along the spine, down it
// and out along its foot arm. the spine stands in the middle of the gap
// between the card's edge and the response's, and no line touches either: each
// stops clear short of the edge it points to. the top arm is level with the
// tops of the tall letters of the response's first line (lead, down from its
// top, its own top edge there), and the foot arm with its foot, in by its
// corner (round). the two lines toward the card stand a line of the
// response's words (apart) apart, either side of the point, a set way under
// the top arm: 52/488 of the largest box beside this card (BRACE.share),
// where the magic box's upper line stood when it had two, or half way down a
// response too short for that, and no further apart than half of what is left
// of the brace.
// so the upper set keeps its height and the lower stretches with the response.
// each line is dashed from the corner it leaves, and the spines from the
// point, each starting half the line's width back so the corners close. a gap
// with no room on either side of the spine for a clear end and a dash gives null
function pipeBrace(card: MagicRect, box: MagicRect, side: string, most: MagicRect, { round = 0, lead = round, apart = BRACE.space + PIPE_STROKE, clear = 0 }: { round?: number; lead?: number; apart?: number; clear?: number } = {}){
  const s = side === "left" ? -1 : 1;
  const from = s > 0 ? card.left + card.width : card.left;
  const to = s > 0 ? box.left : box.left + box.width;
  const spine = (from + to) / 2, w = PIPE_STROKE / 2;
  if (s * (to - from) / 2 < clear + w + BRACE.dash) return null;
  const top = box.top + lead, foot = box.top + box.height - round;
  const point = top + Math.min(most.height * BRACE.share, (foot - top) / 2);
  const nub = Math.min(apart / 2, (foot - top) / 4);
  const up = point - nub, down = point + nub, near = to - s * clear, far = from + s * clear;
  const upper = [[spine - s * w, top, near, top], [spine, up + w, spine, top], [spine + s * w, up, far, up]];
  const lower = [[spine + s * w, down, far, down], [spine, down - w, spine, foot], [spine - s * w, foot, near, foot]];
  return { spine, top, point, foot, upper, lower, segments: [...upper, ...lower] };
}
function pipeLine(card: MagicRect, box: MagicRect, side: string, most: MagicRect, lead: number | null){
  // the top arm, at the tops of the tall letters of the response's first line,
  // down from its top as it stands with its words at their head (pipeLevel),
  // in the stage's pixels as the box is, and one line of its words
  const words = PIPE.part!.reply;
  const round = parseFloat(getComputedStyle(PIPE.el).borderTopLeftRadius) || 0;
  const apart = words ? parseFloat(getComputedStyle(words).lineHeight) || 0 : 0;
  const brace = pipeBrace(card, box, side, most, { round, lead: lead == null ? round : lead, apart, clear: PIPE_CLEAR });
  if (!brace) return;
  // the board's hairline ink (--line), read off the card: the colour its edge was drawn
  // in before the card became a clean sheet (20261202), whose edge is clear. it is
  // drawn again only when it has moved: each key typed at the second step places it
  const ink = getComputedStyle(document.querySelector("main")!).getPropertyValue("--line").trim();
  const drawn = '<g>' + brace.segments.map(([x1, y1, x2, y2]) => '<path d="M' + x1.toFixed(2) + ' ' +
    y1.toFixed(2) + 'L' + x2.toFixed(2) + ' ' + y2.toFixed(2) + '" fill="none" stroke="' + ink + '" stroke-width="' +
    PIPE_STROKE + '" stroke-linecap="butt" stroke-dasharray="' + BRACE.dash + ' ' + BRACE.space + '"/>').join("") + '</g>';
  if (drawn !== PIPE.drawn){ PIPE.drawn = drawn; PIPE.line.innerHTML = drawn; }
  PIPE.line.classList.add("on");
}

// which of the card and the response holds the keys, as with the magic box
// (magicHold): a click or the focus in it hands them over, a click anywhere
// else or the focus going into the card hands them back. the card settles
// while it holds them (body.pipekeys), and it is held as the box is (.held),
// standing whole on the card's own shadow
function pipeHold(inside: boolean){
  if (!PIPE.el) return;
  const on = inside && PIPE.el.classList.contains("on");
  PIPE.el.classList.toggle("held", on);
  document.body.classList.toggle("pipekeys", on);
  if (!on) PIPE.came = null;
}
// out beside the card on screen, and not hidden for want of room
function pipeShown(){
  return !!PIPE.el && PIPE.id !== null && PIPE.id === shownId && PIPE.el.classList.contains("on") &&
    PIPE.el.style.visibility !== "hidden" && !PIPE.rise.then;
}
// where the person is on the card as it takes the keys (magicRemember)
function pipeRemember(){
  if (PIPE.el && !pipeHeld()) PIPE.came = keysCame(shownId);
}
// the keys put in it: the magic box lets go, and the response's caret stands in
// its words, where it stood last or at the first line on show, so shift and the
// arrows select in it as in the card's answer
function pipeEnter(){
  pipeRemember();
  magicHold(false);
  pipeHold(true);
  replyCaret(PIPE.part as CaretParts);
}
// and back (magicBack): the typing box as it was, or the card itself
function pipeBack(){
  if (!pipeHeld()) return;
  const came = PIPE.came;
  pipeHold(false);
  if (keysBack(came)) return;
  const live = document.activeElement;
  if (live && PIPE.el.contains(live)) live.blur();
}
// control+option+right and left while it is out: toward its side the keys go
// into it, and away from it they come back to the card. true when the key was
// its own; one that is not (toward the magic box, or from it) is the box's
function pipeJump(e: KeyboardEvent, dir: number){
  if (!pipeShown()) return false;
  const toward = (PIPE.side === "left") === (dir < 0);
  if (pipeHeld()){
    e.preventDefault();
    if (!toward && !e.repeat) pipeBack();
    return true;
  }
  if (!toward || boardMagicHeld()) return false;
  e.preventDefault();
  if (!e.repeat) pipeEnter();
  return true;
}
// control+option+up and down: while it is out, it is the card's response
cardAnswerOff = id => id === shownId && pipeShown() ? { holds: node => PIPE.el.contains(node), go: pipeEnter } : null;
if (PIPE.el){
  addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
    if (e.target.closest?.("#picfull")) return;
    const into = PIPE.el.contains(e.target);
    if (into) pipeRemember();
    pipeHold(into);
  }, true);
  addEventListener<"focusin", Targeted<FocusEvent, MaybeElement>>("focusin", e => {
    if (PIPE.el.contains(e.target)) pipeHold(true);
    else if (e.target.closest?.("main")) pipeHold(false);
  }, true);
  // the person at it while it rises: the rest plays out RISE_FAST times as fast
  for (const type of ["pointerdown", "keydown", "wheel"] as const) addEventListener<typeof type, Targeted<WindowEventMap[typeof type], MaybeElement>>(type, e => {
    if (PIPE.rise.dir > 0 && PIPE.el.contains(e.target)) PIPE.rise.fast = RISE_FAST;
  }, { capture: true, passive: true });
  // command+a in it picks its words alone
  addEventListener<"keydown", Targeted<KeyboardEvent, MaybeElement>>("keydown", e => {
    const words = pipeHeld() && PIPE.part!.reply;
    if (!words || !(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "a") return;
    const t = e.target;
    if (t?.closest?.("input, textarea, [contenteditable]") && !PIPE.el.contains(t)) return;
    e.preventDefault();
    getSelection()!.selectAllChildren(words);
  });
  // what moves the card or changes what it shows is followed at once: the card
  // and everything in it (its size, its row, its response), the stage's fit,
  // the magic box beside it and the board's own state. the second step is
  // worked out again from the card as it now stands; each pass writes only what
  // has changed, so its own writes come back to nothing
  const follow = () => {
    const el = shownId != null && els[shownId];
    if (el && el.box.classList.contains("piped")) pipeStep(shownId!, false);
    else pipeSync();
  };
  const watch = new MutationObserver(follow);
  const card = document.querySelector("main"), stage = document.getElementById("stage");
  if (card) watch.observe(card, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
  if (stage) watch.observe(stage, { attributes: true, attributeFilter: ["style"] });
  if (MB.el) watch.observe(MB.el, { attributes: true, attributeFilter: ["class", "style"] });
  watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

// the dormant quick-chat panel, bound to one lane, one card and one listener.
// Those bindings named a project's own lane, so they are cleared here: with no
// lane the panel never mounts, exactly as it already sat under focus mode. A
// board that wants it back fills in the three ids below
const C3_LANE = "";
const C3_BOX = "";
const C3_PROJECT = "";
const C3_POLL = 2000;         // ms between reads of the thread
const C3_RUN_GAP = 60000;     // the same side inside a minute is one run
const C3_STAMP_GAP = 3600000; // an hour without a stamp brings the next one
const C3_TAIL = 150;          // px off the bottom that still counts as at it
const C3_CAP = 120;           // px the typing box grows to before it scrolls
const C3_FLIGHT = 400;        // ms: the send's one beat
const C3_EASE = "cubic-bezier(.22, 1, .36, 1)";   // ease out only, never a bounce
const C3_SHIFT_MAX = 40;      // rows the sibling glide reaches back over
const C3_STILL = 4000;        // ms of scroll stillness before the jump disc shows
// the compose placeholder, one of these picked at random each time the panel is
// built. they are the reference app's own words, in its own voice
const C3_PROMPTS = ["Dispatch for HQ?", "Wire your orders …", "Carrier pigeon inbound …",
  "Balloon's up …", "Over the top …", "Sortie at dawn …", "From the trenches …",
  "Telegram for the board?", "Drop from the biplane …", "Signal the aerodrome …"];
let c3For: string | null = null;             // the tab the chat is currently drawn for
let c3Msgs: ThreadMessage[] = [];              // the thread as the server last handed it over
let c3Sig = "";               // what is on screen, so an unmoved thread never redraws
let c3Out: C3Out[] = [];               // lines handed over and not yet back from /thread
let c3Follow = true;          // stuck to the bottom, until the reader scrolls off it
let c3Painted = false;        // a thread is on screen: an arrival may animate now
let c3Files: File[] = [];             // pictures picked and not yet sent
let c3Air = 0;                // a send is in the air until this moment
let c3Glide = 0;              // a scroll this panel started runs until this moment
let c3Gesture = -Infinity;    // the last wheel, drag or finger on the thread
let c3Still: number | null = null;           // the jump disc's stillness window
let c3Ro: ResizeObserver | null = null;              // re-pins the bottom on every late height change
// a picture that has just been sent is already drawn in the page under a blob
// address. the thread reads its pixels from there rather than asking the server
// for the same bytes back, so a bubble never blinks between the two
const c3Shots = new Map<string, { src: string; w: number; h: number }>();    // an address -> the drawn copy and its real size
const c3Picks = new Map<File, C3Pick>();    // File -> the tray thumbnail it was staged into
const C3_OUT_KEY = "c3out";   // where the ones that never landed wait out a reload
function c3Id(){ return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
try { c3Out = JSON.parse(localStorage.getItem(C3_OUT_KEY) || "[]"); } catch (e) {}
if (!Array.isArray(c3Out)) c3Out = [];
// a record left by an older build, or read back off a reload, is filled out
// here rather than at every place that goes on to read it
c3Out = c3Out.filter(o => o && typeof o.text === "string").map<C3Out>(o => ({
  id: o.id || c3Id(), at: o.at || Date.now(), text: o.text, failed: !!o.failed,
  op: o.op || newOpId(), refused: !!o.refused,
  urls: Array.isArray(o.urls) ? o.urls : [], files: [], shots: [], missingFiles: o.missingFiles || 0,
}));
// only the lines that certainly did not reach the board are kept across a
// reload. one that was still in the air might have landed, and it would come
// back in the thread as well, which would put two bubbles up for one line.
// a picked file cannot cross a reload but the address it was uploaded to can,
// so a failed line keeps its pictures without keeping the blobs
function c3Save(){
  try {
    localStorage.setItem(C3_OUT_KEY, JSON.stringify(c3Out.filter(o => o.failed)
      .map(o => ({ id: o.id, at: o.at, text: o.text, failed: true, op: o.op, refused: !!o.refused, urls: o.urls,
        missingFiles: o.missingFiles || Math.max(0, o.files.length - o.urls.length) }))));
  } catch (e) {}
}
// the hold brighten's release can land anywhere, so it is heard on the document
// rather than on the pill: a pointer let go outside the box must still put the
// veil away
for (const ev of ["pointerup", "pointercancel"]) {
  addEventListener(ev, () => {
    const lit = document.querySelector("#magic3 .c3field.glow");
    if (lit) lit.classList.remove("glow");
  });
}

function chatBuild(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || host.dataset.c3 === "1") return host;
  // the picture panel is still standing in this box: its own poll takes it down
  // this turn and the next chat poll builds. building over it would leave two
  // panels each believing they own the element
  if (host.dataset.p3 === "1") return null;
  host.textContent = "";
  host.dataset.c3 = "1";
  host.classList.add("chatting");
  const msgs = h("div", "c3msgs");
  const pend = h("div", "c3pending");
  const bar = h("div", "c3bar");
  const attach = h("button", "c3attach", "＋");
  attach.setAttribute("aria-label", "attach a file");
  attach.dataset.tip = "Attach File";
  const file = h("input", "c3file");
  file.type = "file"; file.accept = CardMarkdown.ATTACHMENT_ACCEPT; file.multiple = true;
  const field = h("div", "c3field");
  const ta = document.createElement("textarea");
  ta.rows = 1;
  ta.placeholder = C3_PROMPTS[Math.floor(Math.random() * C3_PROMPTS.length)];
  // a drawn arrow instead of the ↑ character: the text glyph's stem runs
  // long against its head, and only a path gives the stubby balance it needs
  const send = h("button", "c3send");
  send.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none">'
    + '<path d="M7 11.5V3.5M3.6 6.9 7 3.5l3.4 3.4" stroke="#fff" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round"/></svg>';
  send.setAttribute("aria-label", "send");
  send.dataset.tip = "Send (Enter)";
  const jump = h("button", "c3jump");
  jump.setAttribute("aria-label", "back to the newest");
  jump.dataset.tip = "Newest Message";
  jump.appendChild(h("i", null, "↓"));
  field.append(ta, send);
  bar.append(attach, file, field, jump);
  host.append(msgs, pend, bar);
  host._c3 = { msgs, pend, bar, field, ta, send, attach, file, jump,
               rcpt: null, typing: null };
  c3Follow = true; c3Painted = false;
  send.addEventListener("click", chatSend);
  // the tap must not take the focus off the words. prevented while the box has
  // it, the tap still delivers its click, and the caret never leaves
  const keepFocus: (e: PointerEvent) => void = e => { if (document.activeElement === ta) e.preventDefault(); };
  send.addEventListener("pointerdown", keepFocus);
  attach.addEventListener("pointerdown", keepFocus);
  // enter sends and shift enter breaks the line, the board's own two keys. the
  // reference app has no enter handler at all and sends by the button only;
  // that is a change to how the reader types, and it is not one to make unasked.
  // control+shift+enter sends and then moves on, as it does in a card's composer
  ta.addEventListener("keydown", e => {
    const now = controlShiftEnter(e);
    if (e.key === "Enter" && (!e.shiftKey || now) && !e.altKey && !bareControlEnter(e)){
      e.preventDefault();
      chatSend();
      if (now && !e.repeat) boardAdvance(selectedId);
    }
  });
  ta.addEventListener("input", () => { c3Autosize(); c3Refresh(); });
  // hold brighten: the whole pill face comes up evenly while a pointer rests on
  // the words. the release is heard on the document, up at the top of this block
  ta.addEventListener("pointerdown", () => field.classList.add("glow"));
  wireAttachmentTransfer(ta, c3Pick);
  attach.addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    c3Pick(file.files!);
    file.value = "";   // the same picture picked twice has to fire this again
  });
  msgs.addEventListener("scroll", c3Scrolled);
  // evidence of a real hand on the thread, which is what tells the reader's scrolling
  // apart from this panel's own
  for (const ev of ["wheel", "pointerdown", "touchstart"]) {
    msgs.addEventListener(ev, () => { c3Gesture = performance.now(); }, { passive: true });
  }
  jump.addEventListener("click", () => { c3Follow = true; c3Jump(true); c3Pin(false); });
  // every late height change re-pins while the tail is being followed: a
  // picture decoding, the typing box growing, the panel itself resized
  c3Ro = new ResizeObserver(() => {
    if (c3Follow && performance.now() >= c3Air) c3Pin(true);
  });
  c3Ro.observe(msgs);
  // the words rewrap when the pill's width changes and the height has to be
  // taken again. this box is a fixed width on this board, so the first of these
  // is what runs the very first autosize and the rest are the guard
  let wide = 0;
  new ResizeObserver(rs => {
    const w = rs[0].contentRect.width;
    if (w && w !== wide){ wide = w; c3Autosize(); }
  }).observe(field);
  return host;
}
// back to the plain dashed box with its one line of text, every scrap of chat
// state dropped, so a tab that does not have the chat is left looking exactly
// as it did before the chat existed
function chatOff(host: HomeSeat){
  if (!host || host.dataset.c3 !== "1") return;
  c3For = null; c3Msgs = []; c3Sig = "";
  c3Follow = true; c3Painted = false;
  if (c3Still){ clearTimeout(c3Still); c3Still = null; }
  if (c3Ro){ c3Ro.disconnect(); c3Ro = null; }
  host._c3 = null;
  delete host.dataset.c3;
  host.classList.remove("chatting");
  host.style.removeProperty("--c3-field-h");
  // the picture panel may have taken the box over in this same turn, and its
  // build empties the box first: putting the stub line back now would wipe it
  if (host.dataset.p3 !== "1") host.textContent = "magic box 3";
  // c3Out is left alone on purpose. a line that never reached the server is
  // still the reader's, and it comes back with the chat rather than dying on a tab
  // switch. the picked pictures go with the tray, which goes with the box
  for (const p of c3Picks.values()) if (!p.taken) URL.revokeObjectURL(p.url);
  c3Picks.clear(); c3Files = [];
}
// the clock face on a row, and the day word over a stamp: today, yesterday, the
// weekday inside a week, then the date, carrying the year only when it is not
// this one
function c3Time(ms: number){
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function c3Day(ms: number){
  const d = new Date(ms), now = new Date();
  const startOf: (x: Date) => number = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { month: "short", day: "numeric",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}
// Stored thread prose always goes through the shared renderer. Pending local
// file picks still use dedicated preview bubbles until the server returns them.
function c3Blocks(text: string){
  return [{ shot: false, text: String(text) }];
}
// the thread as one ordered list of things to draw: what the server is holding,
// then whatever is still in hand. the key is what the render matches on,
// so a message that has not moved keeps the very elements it is already in
function c3Events(): C3Event[]{
  const out = [], seen = new Set();
  for (const m of c3Msgs){
    let key = m.kind + "|" + m.ts;
    while (seen.has(key)) key += "+";   // two lines on one tick, kept apart
    seen.add(key);
    // the transcript counts in seconds and everything here counts in ms
    const prose = m.kind === "user" ? m.text : (m.replyFull ?? m.text);
    out.push({ key, role: m.kind === "user" ? "user" : "agent",
               at: Math.round(m.ts * 1000), blocks: c3Blocks(prose) });
  }
  for (const o of c3Out){
    const shots: C3Block[] = o.shots.length ? o.shots.map((s, i) => ({
      shot: s.kind === "image" || !s.kind, src: s.url, attachment: s.kind !== "image" && !!s.kind,
      kind: s.kind, name: s.name, uploaded: o.urls[i] || "",
    })) : o.urls.map(src => ({ shot: false, text: src }));
    const blocks = shots.concat(o.text ? [{ shot: false, text: o.text }] : []);
    out.push({ key: "out|" + o.id, role: "user", at: o.at, out: o,
               blocks: blocks.length ? blocks : [{ shot: false, text: o.text }] });
  }
  return out;
}
// the pixels are asked for once. a picture that has just left the tray is
// already drawn under a blob address and its bubble reads from there; anything
// else comes off the server, wearing the grey face until it lands
function c3Img(src: string){
  const img = document.createElement("img");
  const known = c3Shots.get(src);
  const target = known ? known.src : CardMarkdown.safeImageTarget(src);
  if (!target) return null;
  img.className = "waiting";
  // the real size, read off the blob before the send, holds the box open so
  // nothing under it jumps when the pixels arrive
  if (known && known.w){ img.width = known.w; img.height = known.h; }
  img.addEventListener("load", () => {
    img.classList.remove("waiting");
    if (c3Follow && performance.now() >= c3Air) c3Pin(true);
  });
  img.src = target;
  return img;
}
// a wrapper is refilled only when its own words or pictures changed, so a poll
// that brings nothing new can neither restart an animation nor move the view
function c3Fill(w: HTMLElement, ev: C3Event, anim: boolean){
  w.dataset.ts = String(ev.at);
  w.dataset.role = ev.role;
  const failed = !!(ev.out && ev.out.failed);
  const sig = JSON.stringify([ev.blocks, failed]);
  if (w.dataset.sig === sig) return;
  w.dataset.sig = sig;
  for (const gone of w.querySelectorAll(":scope > .c3row")) gone.remove();
  const time = c3Time(ev.at);
  let last = null;
  for (const b of ev.blocks){
    const row = h("div", "c3row " + ev.role);
    row.dataset.time = time;
    const msg = h("div", "c3msg cardmd " + ev.role + (b.shot ? " shot" : "") + (anim ? " anim" : ""));
    if (b.shot){
      const image = c3Img(b.src!);
      if (image) msg.appendChild(image);
      else {
        msg.classList.remove("shot");
        msg.innerHTML = fmt(String(b.src || ""));
      }
    } else if (b.attachment){
      if (b.uploaded) msg.innerHTML = CardMarkdown.renderAttachment(b.uploaded);
      else {
        if (b.kind === "audio" || b.kind === "video"){
          const media: HTMLMediaElement & Partial<Pick<HTMLVideoElement, "playsInline">> = document.createElement(b.kind);
          media.controls = true; media.preload = "metadata";
          if (b.kind === "video") media.playsInline = true;
          media.src = b.src!; msg.appendChild(media);
        }
        msg.appendChild(h("span", "attachment-name", b.name));
      }
    } else msg.innerHTML = fmt(b.text!);
    row.appendChild(msg);
    w.appendChild(row);
    last = row;
  }
  w.classList.toggle("failed", failed);
  if (failed && last){
    // the two ways out of a line that never landed: the arrow hands it over
    // again and the cross takes the words back. without them it would sit
    // there for good, and throwing it away by itself is the one thing this
    // panel must not do
    const badge = sentBadge("fail");
    badge.querySelector(".answretry")!.addEventListener("click", () => c3Retry(ev.out!));
    badge.querySelector(".answcross")!.addEventListener("click", () => c3Cross(ev.out!));
    last.appendChild(badge);
  }
}
// one pass over what is on screen: which bubbles belong to a run, and where the
// hour stamps go. both are derived rather than tracked, so the answer is the
// same however the messages arrived
function c3Decorate(list: HTMLElement){
  let prevSide = null, prevAt = 0, lastStamp = 0;
  for (const w of list.querySelectorAll(":scope > .c3evt")){
    const rows = w.querySelectorAll(":scope > .c3row");
    let stamp = w.querySelector(":scope > .c3stamp");
    if (!rows.length){ if (stamp) stamp.remove(); continue; }
    const at = Number(w.dataset.ts || 0);
    const role = w.dataset.role || "agent";
    if (at - lastStamp > C3_STAMP_GAP){
      if (!stamp) stamp = h("div", "c3stamp");
      if (stamp.dataset.at !== String(at)){
        stamp.dataset.at = String(at);
        stamp.replaceChildren(h("b", null, c3Day(at)), " " + c3Time(at));
      }
      if (w.firstElementChild !== stamp) w.prepend(stamp);
      lastStamp = at;
    } else if (stamp) stamp.remove();
    for (const row of rows){
      const cont = (role === "user" || role === "agent") &&
                   role === prevSide && at - prevAt < C3_RUN_GAP;
      row.classList.toggle("cont", cont);
      prevSide = role === "system" ? null : role;
      prevAt = at;
    }
  }
}
// the receipt's word, changed behind a fade so the change itself is never on
// screen. a timer rather than the transition's own end event: this page turns
// every transition off under reduced motion, and an end that never comes would
// leave the word invisible for good
function c3Word(rc: HTMLElement, word: string | null){
  const span = rc.firstElementChild!;
  rc.hidden = !word;
  if (!word) return;
  if ((rc.dataset.next || span.textContent) === word) return;
  if (!span.textContent){ span.textContent = word; return; }
  rc.dataset.next = word;
  span.classList.add("rc-hide");
  setTimeout(() => {
    span.textContent = rc.dataset.next || span.textContent;
    delete rc.dataset.next;
    span.classList.remove("rc-hide");
  }, 160);
}
function chatDraw(instant?: boolean){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const el = host._c3;
  const card = lastState && lastState.boxes.find(b => b.id === C3_BOX);
  const writing = !!(card && card.writing);
  // somebody is on the lane if it is long polling, or already composing a reply
  const heard = !!(lastState && ((lastState.listening || {})[C3_PROJECT] ||
                                 (lastState.busy || {})[C3_PROJECT]));
  const evs = c3Events();
  const sig = JSON.stringify([evs.map(e => e.key + "|" + e.blocks.length +
    (e.out && e.out.failed ? "!" : "")), writing, heard]);
  if (c3Sig === sig) return;
  c3Sig = sig;
  const list = el.msgs;
  // the list is reconciled, never rebuilt. a message already on screen keeps
  // the element it is in, so a poll cannot lose the scroll position, cut an
  // animation short, or throw away pixels that have already arrived
  const have = new Map<string, HTMLElement>();
  for (const w of list.querySelectorAll<HTMLElement>(":scope > .c3evt")) have.set(w.dataset.key!, w);
  const want = new Set(evs.map(e => e.key));
  let cursor = list.firstElementChild, born = false;
  for (const ev of evs){
    let w = have.get(ev.key);
    const fresh = !w;
    if (fresh){ w = h("div", "c3evt"); w.dataset.key = ev.key; born = true; }
    // the receipt and the dots ride at the tail, so a wrapper put in front of
    // whatever the cursor is standing on lands in the right seat either way
    if (cursor === w) cursor = cursor.nextElementSibling;
    else list.insertBefore(w!, cursor);
    // only a genuinely new bubble pops, and only one from the other side: the reader's
    // own arrive by flying out of the typing box, and the first paint of a
    // thread is not an arrival at all
    c3Fill(w!, ev, fresh && c3Painted && ev.role === "agent");
  }
  for (const [key, w] of have) if (!want.has(key)) w.remove();
  // the receipt element is never thrown away and never rebuilt: the word swap
  // is a fade, and an element built fresh each poll has nothing to fade from
  if (!el.rcpt){ el.rcpt = h("div", "c3rcpt"); el.rcpt.appendChild(h("span", "rc")); }
  if (writing && !el.typing){
    el.typing = h("div", "c3typing");
    el.typing.append(h("i"), h("i"), h("i"));
  }
  if (!writing && el.typing) el.typing.remove();
  const tail = writing ? [el.rcpt, el.typing!] : [el.rcpt];
  // moved only when the tail is genuinely out of order: an element taken out of
  // the page and put back is an element whose running fade is thrown away
  let seat = list.lastElementChild, ordered = true;
  for (let i = tail.length - 1; i >= 0; i--){
    if (seat !== tail[i]){ ordered = false; break; }
    seat = seat.previousElementSibling;
  }
  if (!ordered) for (const t of tail) list.appendChild(t);
  // anything the reader said after the last thing the agent said is still unanswered,
  // which is the same set the server counts in the card's pending. a line that
  // never landed wears the red mark on its own bubble, so this line stays out of it
  let unanswered = 0;
  for (let i = c3Msgs.length - 1; i >= 0 && c3Msgs[i].kind === "user"; i--) unanswered++;
  const bad = c3Out.some(o => o.failed);
  c3Word(el.rcpt, bad ? null : unanswered ? (heard ? "Delivered" : "Queued") : null);
  c3Decorate(list);
  // a live arrival glides to the bottom; the first paint and every redraw land
  // there with no motion at all. either way it happens only while the tail is
  // being followed: something landing while the reader is reading further up must not
  // move the view by one pixel
  if (c3Follow) c3Pin(!!instant || !c3Painted || !born);
  if (list.querySelector(".c3evt")) c3Painted = true;
}
// the bottom. an instant pin lands in the same frame the content did; a glide
// is what a live arrival gets, and while one is running an away reading of the
// scroll is this panel's own doing rather than the reader's, so it may not let go of
// the tail
function c3Pin(now: boolean){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const list = host._c3.msgs;
  if (!now) c3Glide = performance.now() + 800;
  list.scrollTo({ top: list.scrollHeight, behavior: now ? "auto" : "smooth" });
}
function c3AtBottom(list: HTMLElement){
  return list.scrollHeight - list.scrollTop - list.clientHeight < C3_TAIL;
}
// the one place following flips: away from the bottom is reading back through
// it, at the bottom is following it again. a glide this panel started fires
// scroll events the whole way up, and none of those are the reader letting go of the
// tail, so while one is running the flip needs a real gesture behind it
function c3Scrolled(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const now = performance.now();
  const at = c3AtBottom(host._c3.msgs);
  if (at) c3Follow = true;
  else if (now > c3Glide || now - c3Gesture < 400) c3Follow = false;
  c3Jump(c3Follow);
}
// the jump disc shows only after the scrolling has been still for four seconds
// while away from the bottom, and never because something landed down there.
// once it is up it stays up until the bottom is reached, which puts it away and
// clears the window
function c3Jump(atBottom: boolean){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const jump = host._c3.jump;
  if (c3Still){ clearTimeout(c3Still); c3Still = null; }
  if (atBottom){ jump.classList.remove("show"); return; }
  if (jump.classList.contains("show")) return;
  c3Still = setTimeout(() => { c3Still = null; jump.classList.add("show"); }, C3_STILL);
}
// the ↑ is there when there is something to send and gone when there is not
function c3Refresh(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const el = host._c3;
  el.send.classList.toggle("show", el.ta.value.trim().length > 0 || c3Files.length > 0);
}
// one line, growing to the cap and then scrolling inside itself. the pill's
// live height is published for the jump disc, which seats itself off it, so the
// same air sits above the pill at one line and at the cap alike
function c3Autosize(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const el = host._c3;
  el.ta.style.height = "auto";
  el.ta.style.height = Math.min(el.ta.scrollHeight, C3_CAP) + "px";
  host.style.setProperty("--c3-field-h", el.field.offsetHeight + "px");
  if (c3Follow && performance.now() >= c3Air) c3Pin(true);
}
// Pending images keep their preview; other files show their name in the tray.
function c3Pick(files: FileList | File[]){
  const errors = [];
  for (const f of files || []){
    if (c3Picks.has(f)) continue;
    const info = CardMarkdown.attachmentFile(f);
    if (info.error){ errors.push((f.name || "Attachment") + ": " + info.error); continue; }
    const url = URL.createObjectURL(f);
    const wrap = h("div", "c3thumb");
    const x = h("button", "c3thumb-x", "✕");
    x.setAttribute("aria-label", "take it back out");
    x.dataset.tip = "Remove File";
    x.addEventListener("click", () => {
      c3Files = c3Files.filter(g => g !== f);
      c3Tray(); c3Refresh();
    });
    const pick = { url, name: info.name, kind: info.kind!, w: 0, h: 0, wrap, taken: false };
    if (info.kind === "image"){
      const img = document.createElement("img");
      img.alt = info.name;
      img.addEventListener("load", () => { pick.w = img.naturalWidth; pick.h = img.naturalHeight; });
      img.src = url; wrap.appendChild(img);
    } else wrap.appendChild(h("span", "c3filename", info.name));
    wrap.appendChild(x);
    c3Picks.set(f, pick);
    c3Files.push(f);
  }
  attachmentNotice(document.getElementById<HomeSeat>("magic3")!._c3!.ta, errors.join("\n"));
  c3Tray(); c3Refresh();
}
function c3Tray(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const box = host._c3.pend;
  for (const [f, p] of c3Picks){
    if (c3Files.includes(f)) continue;
    c3Picks.delete(f);
    p.wrap.remove();
    // a picture the send took has handed its address to the thread; pulling
    // that back would empty the bubble it is drawn in
    if (!p.taken) URL.revokeObjectURL(p.url);
  }
  for (const f of c3Files){
    const p = c3Picks.get(f);
    if (p && p.wrap.parentElement !== box) box.appendChild(p.wrap);
  }
  box.classList.toggle("on", c3Files.length > 0);
}
// what the thread actually lays out. the wrappers are laid out as nothing, so
// their own children are what moves: rows, stamps, the receipt, the dots.
// walked newest first and bounded, because the glide is a tail affair
function c3LaidOutTail(list: HTMLElement){
  const out = [];
  for (let n = list.lastElementChild; n && out.length < C3_SHIFT_MAX; n = n.previousElementSibling){
    if (n.classList.contains("c3evt")){
      for (let i = n.children.length - 1; i >= 0 && out.length < C3_SHIFT_MAX; i--) {
        out.push(n.children[i]);
      }
    } else out.push(n);
  }
  return out;
}
// the older content glides up over the flight's own beat. without it the
// instant pin teleports everything above the new bubble upward while the bubble
// itself is still down at the typing box, and a bare strip stands between the
// two for the whole flight
function c3ShiftBegin(list: HTMLElement){
  const eligible = c3Follow || c3AtBottom(list);
  const before = new Map<Element, number>();
  if (eligible) for (const n of c3LaidOutTail(list)) before.set(n, n.getBoundingClientRect().top);
  return function play(carriers: Set<Element>){
    if (!eligible) return;
    const view = list.getBoundingClientRect();
    for (const n of c3LaidOutTail(list)){
      const was = before.get(n);
      if (was === undefined){
        // born with this send. the flying rows belong to the flight and a
        // second treatment would fight it; anything else, which in practice is
        // the stamp a new hour just opened, fades up on the same beat
        if (!carriers.has(n)){
          n.animate([{ opacity: 0, transform: "translateY(10px)" },
                     { opacity: 1, transform: "none" }],
                    { duration: C3_FLIGHT, easing: C3_EASE });
        }
        continue;
      }
      const now = n.getBoundingClientRect();
      const d = was - now.top;
      // only a row that moved up, and only one whose path crosses the thread's
      // own box: the rest would travel where nobody can see them
      if (d <= .5 || now.bottom + d <= view.top || now.top >= view.bottom) continue;
      n.animate([{ transform: "translateY(" + d + "px)" }, { transform: "none" }],
                { duration: C3_FLIGHT, easing: C3_EASE });
    }
  };
}
// the reader's own bubble does not pop, it flies: it lays out in its final seat, is
// carried back to the box the words were typed in, and let go. the web
// animations api rather than a transition, so the start state lives inside the
// animation itself and the two style writes can never be folded into one
function c3Fly(w: Element, field: HTMLElement){
  const start = field.getBoundingClientRect();
  let last = null;
  for (const msg of w.querySelectorAll(".c3msg")){
    const end = msg.getBoundingClientRect();
    last = msg.animate([
      { transform: "translate(" + (start.right - end.right) + "px, " +
                                  (start.top - end.top) + "px)" },
      { transform: "none" },
    ], { duration: C3_FLIGHT, easing: C3_EASE });
  }
  // a translate hangs past the thread's bottom edge and the scroll height
  // counts it, so nothing may re-pin while it is up. this is the one pin that
  // owes the bottom whatever grew underneath it in the meantime
  c3Air = performance.now() + C3_FLIGHT;
  if (last) last.finished.then(() => { if (c3Follow) c3Pin(true); }, () => {});
}
async function chatFetch(){
  try {
    const r = await fetch("/thread?box=" + C3_BOX + "&n=60", { cache: "no-store" });
    const j = await r.json();
    if (Array.isArray(j.messages)) c3Msgs = j.messages;
  } catch (e) {}
}
// Keep each completed upload so a retry does not upload that file twice.
async function c3Upload(out: C3Out){
  if (out.missingFiles) throw new Error("Some files did not upload before this page reloaded. Attach them again in a new message.");
  for (let i = out.urls.length; i < out.files.length; i++){
    const url = await uploadAttachment(out.files[i]);
    out.urls.push(url);
    const shot = out.shots[i];
    if (shot && shot.kind === "image") c3Shots.set(url, { src: shot.url, w: shot.w, h: shot.h });
  }
  return true;
}
// the board has the line: its own copy in the thread takes the stand-in's seat
async function c3Landed(out: C3Out){
  out.failed = false;
  // /send writes the line to the transcript before it answers, so the very
  // next read of the thread already holds it and the stand-in can go
  await chatFetch();
  // unless the bubble is still in the air: the server's copy takes its seat
  // only once it has landed, or the swap would cut the flight off midway
  const left = c3Air - performance.now();
  if (left > 0) await new Promise(r => setTimeout(r, left));
  const i = c3Out.indexOf(out);
  if (i >= 0) c3Out.splice(i, 1);
  c3Save(); c3Sig = ""; chatDraw(true);
}
// one try of a line, under the id it was minted with, so a try asked again
// after a lost answer is answered from the board's receipt and never lands twice
async function chatPost(out: C3Out){
  let result = "failed";
  try {
    if (await c3Upload(out)){
      const body = out.urls.concat(out.text ? [out.text] : []).join("\n");
      result = await sentTry({ route: "/send?box=" + C3_BOX, op: out.op, text: body });
    }
  } catch (e) {
    const ta = document.getElementById<HomeSeat>("magic3")?._c3?.ta;
    if (ta) attachmentNotice(ta, e.message || "Upload failed. Please try again.");
  }
  if (result === "landed"){
    const ta = document.getElementById<HomeSeat>("magic3")?._c3?.ta;
    if (ta) attachmentNotice(ta, "");
    await c3Landed(out);
    return;
  }
  out.failed = true;   // it did not get through. keep the words under the mark
  out.refused = result === "refused";
  c3Save(); c3Sig = ""; chatDraw(true);
}
// the arrow: the line goes out again under its own id. a line the board
// refused is not sent again
function c3Retry(out: C3Out){
  if (!out.failed || out.refused) return Promise.resolve();
  out.failed = false; c3Save(); c3Sig = ""; chatDraw(true);
  return chatPost(out);
}
// the words go back in the typing box, after what is already there and never
// over it, and the line leaves the thread. picked files go back in the tray; a
// line restored after a reload has no files, so its uploaded addresses go back
// ahead of the words instead
function c3Back(out: C3Out){
  const i = c3Out.indexOf(out);
  if (i < 0) return;
  c3Out.splice(i, 1);
  const el = document.getElementById<HomeSeat>("magic3")?._c3;
  if (el){
    const lead = out.files.length ? [] : out.urls;
    const words = lead.concat(out.text ? [out.text] : []).join("\n");
    if (words) el.ta.value = el.ta.value.trim() ? el.ta.value.trimEnd() + "\n\n" + words : words;
    c3Pick(out.files);
    c3Autosize(); c3Refresh();
  }
  c3Save(); c3Sig = ""; chatDraw(true);
}
// the cross. a refused line is known not to have landed, so its words come
// back at once. any other failure leaves it unknown, so the board is asked
// first: landed, and the line stands in the thread with nothing taken back; not
// landed, and the words go back; no answer, and nothing happens
async function c3Cross(out: C3Out){
  if (!out.failed || out.asking) return;
  if (out.refused){ c3Back(out); return; }
  out.asking = true;
  let said;
  try { said = await askReceipt(out.op); } finally { out.asking = false; }
  if (!said || !out.failed || !c3Out.includes(out)) return;
  if (said.status === "applied") await c3Landed(out);
  else if (said.status === "unknown" && Date.now() - out.at < OP_CERTAIN_MS) c3Back(out);
}
async function chatSend(){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host || !host._c3) return;
  const el = host._c3;
  const text = el.ta.value.trim();
  const files = c3Files.slice();
  if (!text && !files.length) return;
  el.ta.value = "";
  c3Autosize();
  // the pictures leave the tray marked as taken, so their blob addresses stay
  // alive for the bubble that is about to be drawn with them
  const shots = files.map(f => c3Picks.get(f)).filter(Boolean) as C3Pick[];
  for (const p of shots){ p.taken = true; c3Shots.set(p.url, { src: p.url, w: p.w, h: p.h }); }
  c3Files = [];
  c3Tray(); c3Refresh();
  // on screen before the request leaves, at full strength, and it stays there
  // until the thread comes back holding it: there is no moment where the reader's words
  // are nowhere
  const out: C3Out = { id: c3Id(), at: Date.now(), text, failed: false, op: newOpId(), refused: false, files,
                shots: shots.map(p => ({ url: p.url, w: p.w, h: p.h, kind: p.kind, name: p.name })), urls: [] };
  const list = el.msgs;
  const shift = c3ShiftBegin(list);
  c3Out.push(out);
  c3Save(); c3Sig = "";
  c3Follow = true;         // sending snaps the view back to the tail
  chatDraw(true);          // the instant pin lands first; the motion plays over it
  const w = list.querySelector('.c3evt[data-key="out|' + out.id + '"]');
  shift(new Set(w ? w.querySelectorAll(":scope > .c3row") : []));
  if (w) c3Fly(w, el.field);
  el.send.disabled = true;   // no double fire while the network work runs
  try { await chatPost(out); } finally { el.send.disabled = false; }
}
async function chatPoll(){
  if (!projectReady) return;
  // one tab's thing only, the same rule the picture panel above follows
  if (activeProject !== C3_LANE){ chatOff(document.getElementById<HomeSeat>("magic3")!); return; }
  const host = chatBuild();
  if (!host || !host._c3) return;
  if (c3For !== activeProject){ c3For = activeProject; c3Sig = ""; }
  await chatFetch();
  if (!host._c3) return;   // a tab switch took the chat apart while that was in the air
  chatDraw();
}
chatPoll(); setInterval(chatPoll, C3_POLL);

// the file navigator, read and written where it lives. the third tenant of magic box
// 3, beside the picture panel and the chat above, and it follows their rule
// exactly: one tab owns a box, every other tab gets the plain stub back. the
// first navigator lane mounts in magic box 3; every lane after it shares magic
// box 4, the navigator-only box on the right, so a third and later project carry
// the same reader without a new box and without touching the picture or chat
// slots. which lanes those are is board data, read from run.config.json's
// navigator_lanes and carried in on /state, so no lane id is written here and
// moving the panel to another tab is a config edit alone. magic box 4 stays
// last in this list on purpose: the overflow below lands on the last slot, and
// that slot must be the box with no picture or chat tenant
const FILENAV_SLOTS = [{ box: "magic3", stub: "magic box 3" }, { box: "magic4", stub: "magic box 4" }];
let FILENAV_MOUNTS: Record<string, FileNavSlot> = {};
// fill the mount map from the lanes the board names: the first slot to the first
// lane, and any lane past the slots to the last slot rather than off the panel.
// lanes sharing the last slot never collide, because one tab owns a box at a
// time and layout and editor state are kept per tab. a board that names no lanes
// leaves the panel off on every tab
function fileNavMounts(lanes: string[]){
  FILENAV_MOUNTS = {};
  const last = FILENAV_SLOTS.length - 1;
  (lanes || []).forEach((lane, i) => { FILENAV_MOUNTS[lane] = FILENAV_SLOTS[Math.min(i, last)]; });
  return FILENAV_MOUNTS;
}
// the boxes the slots name that the page does not already carry. magic box 4
// is the only one today: it was added to hold this panel and has no other
// tenant, so it is put on the page only while a tab mounts the panel in it.
// worked out from the slots, so it stands whatever lanes fill them
const FILENAV_OWN = [...new Set(FILENAV_SLOTS.map(s => s.box))]
  .filter(box => !document.getElementById(box));
// the two folders the server will let a lane's panel touch, in the order the
// head offers them, and named by the kind of folder rather than by the folder:
// a project's two folders are its own directory's name and one of these, so
// each lane's real pair is worked out on the server and comes back beside the
// files. these are also the tab labels, which is what is left of a folder's
// name once the project's own prefix is dropped, and dropping it is the point:
// every folder in that head carries it and a head this narrow has no room to
// say it twice. the server works the pair out again on every request, so
// nothing here is what makes the fence hold
const FILENAV_KINDS = ["internal", "wiki"];
const FILENAV_POLL = 4000;         // the picture panel's own cadence, for the same reason
// the type icons drawn beside every row. Lucide (ISC), the chosen set for now and
// easy to swap later, vendored as the exact static path data from release 1.47.0,
// commit 3b9ea6d08707edc439f25a4c354cb0d6b8bee973, the same way card-markdown.js
// keeps its one copy icon: no package, no runtime fetch, only inspected geometry
// that carries no script, handler, foreignObject or external reference.
// currentColor so the stylesheet colours them; aria-hidden because the row's own
// filename and type already name it, so the icon is decorative
const FILENAV_ICONS: Record<string, string> = {
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
  code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/></svg>',
};
// the extension buckets that pick an icon and decide how a file opens. a file
// with no known extension is treated as possibly text and offered to the editor,
// which asks the server; the server, not this list, is the last word on whether
// bytes are really text. images open in the preview, everything else is tried as
// text and lands on the info card when the server says it is not
const FILENAV_IMG_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif", "apng"]);
const MARKDOWN_EXT = new Set(["md", "markdown", "mdown", "mkd", "mkdn", "mdwn"]);
const FILENAV_TXT_EXT = new Set(["txt", "text", "log", "rst", "csv", "tsv", "ini", "cfg", "conf", "env", "properties"]);
const FILENAV_CODE_EXT = new Set(["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "c", "h", "cc",
  "cpp", "hpp", "cs", "java", "kt", "swift", "sh", "bash", "zsh", "css", "scss", "less", "html", "htm",
  "xml", "json", "yaml", "yml", "toml", "sql", "php", "pl", "lua", "r", "vue", "svelte", "gradle", "make"]);
function fileNavExt(name: string){ const m = /\.([^.\/]+)$/.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; }
function fileNavIsImage(ext: string | undefined){ return FILENAV_IMG_EXT.has(String(ext || "").toLowerCase()); }
function fileNavIsMarkdown(rel: string){ return MARKDOWN_EXT.has(fileNavExt(rel)); }
function fileNavParentDir(rel: string){ const i = String(rel).lastIndexOf("/"); return i < 0 ? "" : rel.slice(0, i); }
function fileNavBaseName(rel: string){ return String(rel).split("/").pop()!; }
// a file entry's icon key, its type word for a screen reader, and a human size.
function fileNavIconKey(entry: NavEntry){
  if (entry.type === "dir") return "folder";
  const ext = (entry.ext || "").toLowerCase();
  if (fileNavIsImage(ext)) return "image";
  if (MARKDOWN_EXT.has(ext) || FILENAV_TXT_EXT.has(ext)) return "text";
  if (FILENAV_CODE_EXT.has(ext)) return "code";
  return "file";
}
function fileNavTypeWord(entry: NavEntry){
  if (entry.type === "dir") return "folder";
  if (!entry.avail) return "unavailable item";
  const ext = (entry.ext || "").toLowerCase();
  if (fileNavIsImage(ext)) return "image";
  if (MARKDOWN_EXT.has(ext)) return "markdown file";
  if (FILENAV_TXT_EXT.has(ext)) return "text file";
  if (FILENAV_CODE_EXT.has(ext)) return "code file";
  return "file";
}
function fileNavIconEl(entry: NavEntry){
  const span = h("span", "fnavrowicon" + (entry.type === "dir" ? " folder" : ""));
  span.innerHTML = FILENAV_ICONS[fileNavIconKey(entry)];   // a hard-coded constant, never file data
  return span;
}
function fileNavSizeText(n: number){
  n = Number(n);
  if (!isFinite(n) || n < 0) return "";
  if (n < 1024) return n + " B";
  const u = ["KB", "MB", "GB", "TB"];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return (n < 10 ? n.toFixed(1) : Math.round(n)) + " " + u[i];
}
function fileNavWhenText(ns: string){
  const ms = Number(ns) / 1e6;
  if (!isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) +
    " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
function fileNavReasonWord(reason: string | undefined){
  if (reason === "link outside the folder") return "this link points outside the folder, so it is not opened here";
  if (reason === "not a regular file") return "this is a special file and cannot be shown";
  if (reason === "unreadable") return "this item could not be read";
  return "this item cannot be shown here";
}
let fileNavFor: string | null = null;             // the tab the panel is currently drawn for
let fileNavHome: FileNavSlot | null = null;            // the mount it is built into, so a tab switch can find it again
let fileNavKind = FILENAV_KINDS[0];     // which folder's files the list is showing
let fileNavSig = "";               // the drawn list's signature; an unchanged list is left alone
let fileNavData: NavFilesAnswer | null = null;            // the last answer /navfiles gave: one directory's listing plus both roots
let fileNavBrowse: Record<string, any> = {};             // directory, selection and scroll, separate for every lane/root
let fileNavOpen: FileNavOpen | null = null;            // {lane, root, kind, rel, mtime} of the text file in the editor, null otherwise
let fileNavShown: FileNavShown | null = null;           // {lane, root, rel, type} of an image or info card open in place of the list
// one generation token for every async load the panel starts. anything that
// changes what the panel should show (navigating a folder, switching tab or
// lane, opening or closing a file) bumps it; a listing, open or image callback
// that captured an older value drops its result rather than painting it over the
// newer view. this is the single coherent guard against a slow Internal listing
// landing under a Wiki view, a stale row opening the old name under a new folder,
// or a delayed open replacing a newer file, image or draft.
let fileNavGen = 0;
function fileNavBump(){ return ++fileNavGen; }
let fileNavView: import("@codemirror/view").EditorView | null = null;            // the codemirror view, made when the first file is opened
let fileNavClean = "";             // the text as it stands on disk, which is what dirty measures against
let fileNavLoad: Promise<boolean> | null = null;            // the bundle's load promise, so it is asked for exactly once
let fileNavLeave = false;          // back pressed once on unsaved work: the second press leaves
// the open file, held across a tab switch, under the tab it was open on. the
// panel really is taken apart when the tab is left, because magic box 3 has
// three tenants and only one of them may hold it at a time, so the DOM is not
// somewhere state can live. this is: one plain object outside the DOM per tab,
// carrying the editor's own state object whole. a codemirror state outlives its
// view, so putting it back is one constructor call and everything comes with
// it, the unsaved text, the cursor, the selection and the undo history alike.
// keyed by tab because two tabs have the panel now, and neither may ever be
// handed the other's file
let fileNavKeep: Record<string, FileNavKept> = {};
let fileNavNoteT: number | null = null;
// the box the panel is in at this moment, or null when it is in none of them
function fileNavHost(): HomeSeat | null{ return fileNavHome ? document.getElementById(fileNavHome.box) : null; }
function fileNavBrowseState(lane = fileNavFor, kind = fileNavKind): FileNavPlace{
  const key = lane + "|" + kind;
  return fileNavBrowse[key] || (fileNavBrowse[key] = { dir: "", selected: "", scroll: 0 });
}
// a box that belongs to this panel alone is on the page only while the open tab
// mounts the panel in it, and is taken off the page everywhere else rather than
// hidden. absent is the point: the region code walks the document, so a box
// that is not there is never measured, never dragged, never resized and never
// writes or clears a layout key for a tab it does not belong on. answers
// whether the page changed, so a caller can put the edit handles back
function fileNavBoxes(){
  const mount = FILENAV_MOUNTS[activeProject!];
  let moved = false;
  for (const box of FILENAV_OWN){
    const el = document.getElementById(box);
    const want = !!mount && mount.box === box;
    if (want === !!el) continue;
    moved = true;
    if (want){
      const made = h("div", null, mount.stub);
      made.id = box;
      // exactly where the markup used to hold it, ahead of the pad and the
      // card, so a box dragged over its neighbours stacks as it always did
      document.getElementById("navpad")!.before(made);
    } else {
      // the panel comes out under its own hand before its box does, or an open
      // file goes down with the box instead of being kept for the way back
      if (fileNavHome && fileNavHome.box === box) fileNavOff();
      el!.remove();
    }
  }
  return moved;
}

// the vendored editor, fetched the first time a file is opened and never on
// boot: 1.6MB parsed at startup is a cost every board would pay and only this
// one tab would use. a server from before the route answers 404 and the panel
// says so instead of sitting there empty
function fileNavBundle(){
  if (window.CM6) return Promise.resolve(true);
  // the formatted composer fetches this same file for its own editor, and its
  // fetch is this one. two fetches in flight at once run the bundle twice, and
  // the second copy takes window.CM6 over from under an editor built out of
  // the first: that editor's drag guard then never comes down, which freezes
  // the live preview, and the next file cannot be opened at all. a composer
  // whose fetch has already failed is not asked again, so a server restarted
  // since then still gets a fetch of its own from here
  const shared = window.ComposeFormat;
  if (shared && shared.available()) return shared.preload();
  if (fileNavLoad) return fileNavLoad;
  fileNavLoad = new Promise<boolean>(res => {
    const s = document.createElement("script");
    s.src = "/cm-markdown.js";
    s.onload = () => res(!!window.CM6);
    s.onerror = () => { fileNavLoad = null; res(false); };
    document.head.append(s);
  });
  return fileNavLoad;
}
// the pack asks for this by name: while a drag selection is crossing markers it
// wants to be told, or they flicker open and shut under the pointer
function fileNavMouseUp(){
  if (!fileNavView) return;
  requestAnimationFrame(() => {
    if (fileNavView) fileNavView.dispatch({ effects: window.CM6!.setMouseSelecting.of(false) });
  });
}
// the ticket list's own trick, restated because these two are built long after
// that one was wired: the thumb shows while the pane is actually moving and
// fades out 700ms after it rests
function fileNavFade(el: HTMLElement){
  let t: number | null = null;
  el.addEventListener("scroll", () => {
    el.classList.add("scrolling");
    clearTimeout(t);
    t = setTimeout(() => el.classList.remove("scrolling"), 700);
  }, { passive: true });
}
function fileNavBuild(mount: FileNavSlot){
  const host = document.getElementById<HomeSeat>(mount.box);
  if (!host) return null;
  fileNavHome = mount;
  if (host.dataset.filenav === "1") return host;
  host.textContent = "";
  host.dataset.filenav = "1";
  host.classList.add("fnavpanel");
  const head = h("div", "fnavhead");
  const tabs = FILENAV_KINDS.map(kind => {
    const b = h("button", "ptab fnavtab", kind);
    // seated from the very first paint, so a head with nothing behind it yet
    // still shows one open folder rather than two shut ones
    b.classList.toggle("on", kind === fileNavKind);
    // the folder's real name goes on the hover once the server has said it
    b.title = kind;
    b.onclick = () => {
      if (fileNavKind === kind) return;
      fileNavRememberList(); fileNavKind = kind; fileNavBrowse[fileNavFor + "|kind"] = kind;
      fileNavSig = ""; fileNavBump(); fileNavList();
    };
    head.append(b);
    return b;
  });
  const nav = h("div", "fnavnav");
  const up = h("button", "fnavup", "‹");
  up.setAttribute("aria-label", "up one folder");
  up.dataset.tip = "Parent Folder";
  up.onclick = () => fileNavUp();
  const crumbs = h("div", "fnavcrumbs");
  nav.append(up, crumbs);
  const list = h("div", "fnavlist");
  fileNavFade(list);
  const bar = h("div", "fnavbar");
  const back = h("button", "fnavback", "‹");
  back.setAttribute("aria-label", "back to the files");
  back.dataset.tip = "Back To Files";
  back.onclick = () => fileNavClose();
  const name = h("span", "fnavname");
  const save = h("button", "fnavsave", "save");
  save.setAttribute("aria-label", "save this file");
  save.dataset.tip = "Save File (Cmd + S)";
  save.onclick = () => fileNavSave();
  // the press is the editor's to keep: a button takes the focus on its way
  // down, and the words typed straight after a save then went nowhere
  save.onmousedown = e => e.preventDefault();
  bar.append(back, name, save);
  const edit = h("div", "fnavedit");
  // the image preview and the not-editable info card share one region, shown in
  // place of the editor for the two open states that are not the text editor
  const view = h("div", "fnavview");
  const note = h("div", "fnavnote");
  host.append(head, nav, list, bar, edit, view, note);
  host._filenav = { head, tabs, nav, up, crumbs, list, bar, name, save, edit, view, note };
  return host;
}
// back to the plain dashed box, with the editor taken down and every scrap of
// panel state dropped, so a tab that does not use this is left looking exactly
// as it did before the panel existed
function fileNavOff(){
  const host = fileNavHost(), mount = fileNavHome;
  fileNavRememberList();
  fileNavHome = null;
  if (!host || host.dataset.filenav !== "1") return;
  fileNavTearDown(true);
  fileNavFor = null; fileNavSig = ""; fileNavData = null;
  host._filenav = null;
  delete host.dataset.filenav;
  host.classList.remove("fnavpanel", "editing", "dirty", "previewing", "unopenable");
  // in magic box 3 this teardown runs last of the three, so either of the other
  // two may have taken the box over in this same turn and emptied it already.
  // putting the stub line back now would wipe whichever one just arrived. the
  // box each mount names carries that box's own line
  if (host.dataset.p3 !== "1" && host.dataset.c3 !== "1") host.textContent = mount!.stub;
}
// keep is true only where the panel is being taken down by a tab switch, and
// false everywhere the reader closed the file: a file the reader pressed back on stays
// closed, and one the board took off the screen comes back
function fileNavTearDown(keep: boolean){
  // filed under the tab the panel is drawn for, and never under the tab that is
  // open now: the tab has usually already changed by the time this runs
  if (fileNavFor){
    if (keep && fileNavView && fileNavOpen)
      fileNavKeep[fileNavFor] = { root: fileNavOpen.root, kind: fileNavOpen.kind, rel: fileNavOpen.rel, mtime: fileNavOpen.mtime,
                        clean: fileNavClean, state: fileNavView.state, top: fileNavView.scrollDOM.scrollTop };
    else delete fileNavKeep[fileNavFor];
  }
  if (fileNavView){ fileNavView.destroy(); fileNavView = null; }
  document.removeEventListener("mouseup", fileNavMouseUp);
  fileNavOpen = null; fileNavShown = null; fileNavClean = ""; fileNavLeave = false;
}
// the other half of that: the panel rebuilt on the tab it was left on, put back
// on the file it was on. nothing is read off disk here, on purpose, because
// what was on screen may be ahead of what disk has and disk must not win
function fileNavRestore(host: HomeSeat){
  const k = fileNavKeep[activeProject!];
  if (!k || fileNavOpen || !window.CM6) return;
  delete fileNavKeep[activeProject!];
  fileNavOpen = { lane: activeProject!, root: k.root, kind: k.kind, rel: k.rel, mtime: k.mtime };
  fileNavClean = k.clean;
  fileNavMount(host, "", false, k.state);
  host._filenav!.name.textContent = k.rel;
  host._filenav!.name.title = k.root + "/" + k.rel;
  host.classList.add("editing");
  // the scroll is the one thing the state does not carry, so it is put back by
  // hand. twice: once now, and once after codemirror's own first measure, which
  // sets the scroller's height and would otherwise clamp this to zero
  fileNavView!.scrollDOM.scrollTop = k.top;
  requestAnimationFrame(() => { if (fileNavView && fileNavOpen) fileNavView.scrollDOM.scrollTop = k.top; });
  // the kept state remembers whether the editor had the focus, and a rebuilt
  // view has not. said out loud here rather than waited for, because a blur
  // event will never arrive for a view that was destroyed before it could blur
  fileNavView!.dispatch({ effects: mdAwakeEff!.of(fileNavView!.hasFocus) });
  fileNavDirty();
}
// one line at the foot of the panel. a receipt clears itself after a moment; a
// refusal stays, because it is the only place the reader is told the save did not land
function fileNavNote(host: HomeSeat, text: string, bad?: boolean){
  if (!host || !host._filenav) return;
  const n = host._filenav.note;
  n.textContent = text || "";
  n.classList.toggle("bad", !!bad);
  clearTimeout(fileNavNoteT);
  if (text && !bad) fileNavNoteT = setTimeout(() => {
    if (host._filenav && host._filenav.note.textContent === text) fileNavNote(host, "");
  }, 2500);
}
function fileNavDirty(){
  const host = fileNavHost();
  if (!host || !host._filenav) return false;
  // sliceDoc and not doc.toString: a document's toString always joins its lines
  // with \n whatever separator the state was given, so on a file with windows
  // endings the two strings could never match and the panel stood dirty from
  // the moment it opened, with nothing typed into it
  const dirty = !!fileNavView && !!fileNavOpen && fileNavView.state.sliceDoc() !== fileNavClean;
  host.classList.toggle("dirty", dirty);
  if (!dirty) fileNavLeave = false;
  return dirty;
}
function fileNavRememberList(){
  const host = fileNavHost();
  if (!host || !host._filenav || !fileNavFor || fileNavOpen || fileNavShown) return;
  fileNavBrowseState().scroll = host._filenav.list.scrollTop;
}
function fileNavGo(dir: string){
  const state = fileNavBrowseState();
  fileNavRememberList();
  state.dir = dir; state.selected = ""; state.scroll = 0;
  fileNavSig = ""; fileNavBump(); fileNavList();
}
function fileNavUp(){
  const dir = fileNavBrowseState().dir;
  if (!dir) return;
  const bits = dir.split("/");
  bits.pop();
  fileNavGo(bits.join("/"));
}
function fileNavSelect(row: HTMLElement, key: string){
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  fileNavBrowseState().selected = key;
  for (const other of host._filenav.list.querySelectorAll(".fnavrow"))
    other.classList.toggle("selected", other === row);
}
// one directory's listing, fetched for the current lane, tab and folder. every
// navigation, tab switch and poll comes through here, so exactly one directory
// is ever read at a time. a listing whose directory has gone (deleted under the
// reader) drops back to the root rather than sitting on a folder that is no
// longer there
async function fileNavList(){
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  const lane = activeProject!, kind = fileNavKind, gen = fileNavGen;
  const state = fileNavBrowseState();
  const dir = state.dir;
  const r = await fetch("/navfiles?lane=" + encodeURIComponent(lane) +
                        "&kind=" + encodeURIComponent(kind) +
                        "&rel=" + encodeURIComponent(dir), { cache: "no-store" }).catch<null>(() => null);
  // gen guards against an older listing (say Internal) landing after a newer view
  // change (say a switch to Wiki): its result is dropped, never assigned to fileNavData
  if (gen !== fileNavGen || !host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane) return;
  const d: NavFilesAnswer | null = r && r.ok ? await r.json().catch<null>(() => null) : null;
  if (gen !== fileNavGen || !host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane) return;
  // an old server answers this route in the pre-navigator shape: no route at all
  // (d is null) or valid json carrying roots+files but no top-level entries array.
  // both mean the running server predates this navigator, so say the one thing to
  // do rather than assign an unreadable shape and leave the panel silently blank.
  // the open editor is untouched: this only writes the list's own placeholder
  if (!d || !Array.isArray(d.entries)){
    if (!fileNavData && fileNavSig !== "no-routes"){
      fileNavSig = "no-routes";
      host._filenav.list.textContent = "";
      host._filenav.list.append(h("div", "tempty", "restart the board's server to reach the files"));
    }
    return;
  }
  fileNavData = d;
  // the folder went away or turned into something that is not a directory: step
  // up to the root, which always exists as long as the panel is mounted
  if (!d.exists && dir && d.kind === kind){
    state.dir = ""; state.selected = ""; state.scroll = 0;
    fileNavSig = "";
    return fileNavList();
  }
  if (fileNavOpen || fileNavShown) return;   // a file is open in place of the list; leave it be
  fileNavDrawList();
}
function fileNavDrawList(){
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  const el = host._filenav;
  const meta = (fileNavData && fileNavData.roots) || [];
  FILENAV_KINDS.forEach((kind, i) => {
    el.tabs[i].classList.toggle("on", kind === fileNavKind);
    const r = meta.find(x => x.kind === kind);
    if (r) el.tabs[i].title = r.root;   // the folder this tab really opens, on hover
  });
  const state = fileNavBrowseState();
  // the breadcrumbs and the up control follow the folder alone, so they are
  // drawn from state before the listing has to match, and stay put while a fetch
  // for a new folder is in flight
  el.crumbs.textContent = "";
  el.crumbs.title = state.dir ? fileNavKind + "/" + state.dir : fileNavKind;
  el.up.disabled = !state.dir;
  el.nav.hidden = !state.dir;
  const parts = state.dir ? state.dir.split("/") : [];
  parts.forEach((part, i) => {
    if (i) el.crumbs.append(h("span", "fnavcrumbsep", "/"));
    const dir = parts.slice(0, i + 1).join("/");
    const b = h("button", "fnavcrumb", part);
    b.title = fileNavKind + "/" + dir;
    b.onclick = () => fileNavGo(dir);
    el.crumbs.append(b);
  });
  // only draw rows once the listing on hand is really this tab and this folder:
  // otherwise the previous folder's rows stay up, with no empty flash, until the
  // fetch for the new one lands
  if (!fileNavData || fileNavData.kind !== fileNavKind || fileNavData.dir !== state.dir) return;
  const entries = fileNavData.entries || [];
  // the drawn list carries its own signature: rebuilding it on every poll would
  // take the row out from under the pointer four times a minute for nothing
  const sig = fileNavFor + "|" + fileNavKind + "|" + state.dir + "|" + fileNavData.exists + "|" +
    entries.map(e => e.type + ":" + e.name + ":" + (e.mtime || "") + ":" + (e.avail ? 1 : 0)).join(",");
  if (sig === fileNavSig) return;
  const navKey = fileNavFor + "|" + fileNavKind + "|" + state.dir;
  if (el.list.dataset.navKey === navKey) state.scroll = el.list.scrollTop;
  fileNavSig = sig;
  el.list.textContent = "";
  el.list.dataset.navKey = navKey;
  if (!entries.length){
    // an empty folder is a fact and not a failure. the same plain line the
    // ticket list puts up when a lane holds no cards in the open view
    el.list.append(h("div", "tempty",
      fileNavData.exists ? "this folder is empty" : "folder not found"));
    return;
  }
  // every row captures the exact context it was rendered in, so a click reads
  // the row's own lane, root, folder and generation and never the live globals,
  // which a fetch that landed since may have moved
  const ctx = { lane: fileNavFor!, root: fileNavData.root, kind: fileNavData.kind, dir: fileNavData.dir, gen: fileNavGen };
  for (const entry of entries){
    const key = (entry.type === "dir" ? "d:" : "f:") + entry.name;
    const b = h("button", "fnavrow " + (entry.type === "dir" ? "folder"
      : entry.avail ? "file" : "file unavail"));
    b.append(fileNavIconEl(entry));
    const label = entry.type === "dir" ? entry.name + "/" : entry.name;
    b.append(h("span", "fnavrowname", label));
    b.title = label + (entry.avail ? "" : " (" + fileNavReasonWord(entry.reason) + ")");
    // the type is spoken as well as drawn, so it is not carried by the icon or
    // the colour alone
    b.setAttribute("aria-label", label + ", " + fileNavTypeWord(entry));
    b.classList.toggle("selected", key === state.selected);
    const activate = () => fileNavActivate(entry, ctx);
    b.onclick = () => fileNavSelect(b, key);
    b.ondblclick = activate;
    b.onkeydown = e => { if (e.key === "Enter"){ e.preventDefault(); activate(); } };
    el.list.append(b);
  }
  el.list.scrollTop = state.scroll;
}
// a row activated: a folder is navigated into, an image is previewed, anything
// else is offered to the editor, and an unavailable entry (a link out of the
// folder, a special file) only ever shows its metadata. ctx is the row's own
// captured context: a row from a listing the view has since moved past (its gen
// no longer current, or a different lane) is inert, so a fast click on a stale
// row can never open the old name under a new folder or root
function fileNavActivate(entry: NavEntry, ctx: FileNavRowContext){
  if (!ctx || ctx.gen !== fileNavGen || ctx.lane !== activeProject || ctx.lane !== fileNavFor) return;
  const rel = (ctx.dir ? ctx.dir + "/" : "") + entry.name;
  const root = ctx.root;
  if (!root) return;
  if (entry.type === "dir"){ if (entry.avail) fileNavGo(rel); return; }
  const gen = fileNavBump();   // this open is the newest intent; older loads now drop
  if (!entry.avail){ fileNavOpenInfo(root, rel, entry, fileNavReasonWord(entry.reason), gen); return; }
  if (fileNavIsImage(entry.ext)) fileNavOpenImage(root, rel, entry, gen);
  else fileNavOpenFile(root, rel, entry, gen);
}
async function fileNavOpenFile(root: string, rel: string, meta: NavEntry, gen: number){
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  const lane = activeProject!;   // the panel is only ever live on the tab it is drawn for
  fileNavRememberList();
  fileNavNote(host, "opening");
  const ready = await fileNavBundle();
  // gen guards every resumption: a delayed open must not replace a newer file,
  // image, draft or navigation the reader has moved on to since
  if (gen !== fileNavGen || !host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane) return;
  if (!ready){ fileNavNote(host, "the editor did not load: restart the board's server", true); return; }
  const r = await fetch("/navfile?lane=" + encodeURIComponent(lane) +
                        "&root=" + encodeURIComponent(root) +
                        "&rel=" + encodeURIComponent(rel), { cache: "no-store" }).catch<null>(() => null);
  if (gen !== fileNavGen || !host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane) return;
  if (!r || !r.ok){
    // not text, too large, or gone: the file is still shown, as an info card that
    // names it and says why it does not open, rather than a bare error line
    const why = r && r.status === 413 ? "this file is too large to open in the editor"
      : r && r.status === 415 ? "this is not a text file"
      : r && r.status === 404 ? "this file is no longer here"
      : "this file cannot be opened in the editor";
    fileNavNote(host, "");
    fileNavOpenInfo(root, rel, meta, why, gen);
    return;
  }
  const d: NavFileAnswer | null = await r.json().catch<null>(() => null);
  if (gen !== fileNavGen || !host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane) return;
  if (!d){ fileNavNote(host, "could not open " + rel, true); return; }
  fileNavTearDown(false);
  // a non-markdown text file opens in the same editor but in plain mode, so its
  // hashes, stars and backticks are not silently drawn as markdown formatting
  const plain = !fileNavIsMarkdown(rel);
  fileNavOpen = { lane, root, kind: fileNavKind, rel, mtime: d.mtime };
  fileNavClean = d.text;
  fileNavMount(host, d.text, d.crlf, null, plain);
  host._filenav.name.textContent = rel;
  host._filenav.name.title = root + "/" + rel;
  host.classList.remove("previewing", "unopenable");
  host.classList.add("editing");
  fileNavNote(host, "");
  fileNavDirty();
}
// an in-root image, shown in place of the list with a small line of metadata.
// the bytes come from /navimg, which serves them sandboxed, and they are only
// ever a resource an <img> loads, never markup put into the page
function fileNavOpenImage(root: string, rel: string, meta: NavEntry, gen: number){
  if (gen !== fileNavGen) return;
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  const lane = activeProject!;
  fileNavRememberList();
  fileNavTearDown(false);
  fileNavShown = { lane, root, rel, type: "image" };
  const el = host._filenav;
  el.view.textContent = "";
  const fig = h("div", "fnavfig");
  const img = h("img", "fnavimg");
  img.alt = fileNavBaseName(rel);
  const cap = h("div", "fnavmeta");
  const paint: (dims: string) => void = dims => {
    cap.textContent = "";
    cap.append(h("div", "fnavmetaname", fileNavBaseName(rel)));
    const bits = [];
    if (meta && meta.size != null) bits.push(fileNavSizeText(meta.size));
    if (dims) bits.push(dims);
    if (meta && meta.mtime) bits.push(fileNavWhenText(meta.mtime));
    cap.append(h("div", "fnavmetasub", bits.filter(Boolean).join("   ·   ")));
  };
  paint("");
  // both callbacks are still guarded: a load or an error that fires after the
  // reader moved on (gen bumped, host changed, or a different item now shown)
  // must not paint over the newer view
  const current = () => gen === fileNavGen && fileNavHost() === host && fileNavShown &&
    fileNavShown.type === "image" && fileNavShown.rel === rel && fileNavShown.root === root;
  // the browser knows the pixel size once it has decoded the image, which is
  // free; nothing is decoded on the server just to measure it
  img.onload = () => { if (current() && img.naturalWidth) paint(img.naturalWidth + " × " + img.naturalHeight); };
  img.onerror = () => { if (current()) fileNavInfoInto(el, meta, rel, "this image could not be shown"); };
  img.src = "/navimg?lane=" + encodeURIComponent(lane) +
            "&root=" + encodeURIComponent(root) + "&rel=" + encodeURIComponent(rel);
  fig.append(img);
  el.view.append(fig, cap);
  el.name.textContent = rel;
  el.name.title = root + "/" + rel;
  host.classList.remove("editing", "dirty", "unopenable");
  host.classList.add("previewing");
  fileNavNote(host, "");
}
// a file that is not text and not an image, or an entry that is not available at
// all: named, sized and dated, with a plain sentence about why it is not opened
function fileNavOpenInfo(root: string, rel: string, meta: NavEntry, reason: string, gen: number){
  if (gen !== undefined && gen !== fileNavGen) return;
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  fileNavRememberList();
  fileNavTearDown(false);
  fileNavShown = { lane: activeProject!, root, rel, type: "info" };
  const el = host._filenav;
  fileNavInfoInto(el, meta, rel, reason);
  el.name.textContent = rel;
  el.name.title = root + "/" + rel;
  host.classList.remove("editing", "dirty", "previewing");
  host.classList.add("unopenable");
  fileNavNote(host, "");
}
function fileNavInfoInto(el: FileNavParts, meta: NavEntry, rel: string, reason: string){
  el.view.textContent = "";
  const card = h("div", "fnavunopen");
  card.append(h("div", "fnavunopenname", fileNavBaseName(rel)));
  const bits = [];
  if (meta){
    if (meta.ext) bits.push("." + meta.ext);
    if (meta.size != null) bits.push(fileNavSizeText(meta.size));
    if (meta.mtime) bits.push(fileNavWhenText(meta.mtime));
  }
  if (bits.length) card.append(h("div", "fnavunopenmeta", bits.filter(Boolean).join("   ·   ")));
  card.append(h("div", "fnavunopenwhy", reason || "this item cannot be shown here"));
  el.view.append(card);
}
// ---- the board's own layer over the live preview pack ---------------------
// the pack hides markers, draws tables, fences and images, and stops there. it
// has nothing to say about the yaml block at the head of every one of the
// files, about a paragraph the file hard wraps, or about how far a list's
// second line should hang, and all three of those are things the reader can see. this
// is the layer that says it, written out of the six primitives the vendored
// bundle exports for exactly this.
const MD_MONO = 8.4;   // one character of the board's mono at the editor's 14px: 0.6em, its own advance
const MD_MARKAIR = 7;  // px of air between a list marker and its text
const MD_MARKMIN = 20; // px a marker column is never narrower than, so a lone dash still steps a level
const MD_FMSCAN = 50;  // lines the opening --- will look ahead for its closing one
let mdLayerExt: import("@codemirror/state").StateField<MdLayerValue> | null = null;   // made once the bundle is in, then shared by every file opened after
let mdAwakeEff: import("@codemirror/state").StateEffectType<boolean> | null = null;   // the effect a focus or a blur rides in on, made with the layer
// the yaml block: line one is ---, and the block runs to the next line that is
// --- and nothing else. a --- with a blank line under it is a horizontal rule
// and not a block, and a closing fence further off than MD_FMSCAN lines is not
// front matter either, it is one rule at the top of the file and another one
// much further down. both of those fall through and are drawn as rules.
function mdFront(doc: import("@codemirror/state").Text){
  if (doc.lines < 3 || doc.line(1).text.trim() !== "---") return null;
  if (!doc.line(2).text.trim()) return null;
  const last = Math.min(doc.lines, MD_FMSCAN);
  for (let n = 2; n <= last; n++){
    if (doc.line(n).text.trim() === "---") return { open: 1, close: n };
  }
  return null;
}
// a state field and not a view plugin, and codemirror is strict about the
// difference: a decoration that stands over a line break changes how tall the
// document is, so it has to be part of the state the height map is built from
// rather than something a plugin adds after the fact. the editor refuses it
// outright from a plugin. the field therefore carries the one thing a plugin
// would have read off the view, whether the editor has the focus, and the two
// listeners in fileNavMount put it there.
// the focus effect the editor rides a focus or blur in on, made once and shared
// by both editor modes: the markdown layer consumes it, plain mode only carries
// it so fileNavRestore can dispatch it either way without a missing effect
function mdAwake(){
  if (!mdAwakeEff) mdAwakeEff = window.CM6!.StateEffect.define<boolean>();
  return mdAwakeEff;
}
function mdLayer(){
  if (mdLayerExt) return mdLayerExt;
  const C = window.CM6!, D = C.Decoration;
  mdAwake();
  // what a paragraph's own line break is drawn as. a real space in a real text
  // node, because the reflowed line still has to have somewhere to wrap, and a
  // margin or a pseudo element would give it none
  const gap = D.replace({ widget: new (class extends C.WidgetType {
    toDOM(){ const s = document.createElement("span"); s.className = "md-gap"; s.textContent = " "; return s; }
    override eq(){ return true; }
    override ignoreEvent(){ return false; }
  })() });
  const hide = D.replace({});   // characters that are markup and nothing else

  function build(st: import("@codemirror/state").EditorState, focused: boolean){
    const doc = st.doc, out = [];
    // block syntax comes back around the active selection and nowhere else,
    // which is the pack's own rule for markers widened to whole blocks. focus
    // is half of it: a file opened and not yet typed in is a page to read, and
    // its cursor sitting at position 0 must not tear the front matter open. the
    // other half is the drag guard the pack keeps, or a selection swept across
    // the panel would open every block it crossed under the pointer. soft
    // paragraph breaks are the exception: markdown renders them as spaces in
    // both states, so focusing a paragraph never changes its wrap or moves the
    // page
    const awake = focused && !st.field(C.mouseSelectingField, false);
    const hot = (a: number, b: number) => awake && st.selection.ranges.some(r => r.to >= a && r.from <= b);

    // ---- the yaml block -------------------------------------------------
    const fm = mdFront(doc);
    const fmTo = fm ? doc.line(fm.close).to : -1;
    if (fm){
      const raw = hot(doc.line(fm.open).from, fmTo);
      for (let n = fm.open; n <= fm.close; n++){
        const ln = doc.line(n), edge = n === fm.open || n === fm.close;
        let cls = "md-fm";
        if (n === fm.open) cls += " md-fm-top";
        if (n === fm.close) cls += " md-fm-bot";
        if (raw) cls += " md-fm-raw";
        const attrs: Record<string, string> = {};
        // key, colon, value. the key is told from the value by ink alone, and
        // a value too long for the panel hangs under itself rather than
        // falling back under its own key. the hang is the key's width, and
        // this block is set in mono, so 1ch is exactly one of its characters
        const key = edge ? null : /^[ \t]*[^\s:][^:]*:/.exec(ln.text);
        if (key){
          out.push(D.mark({ class: "md-fm-key" }).range(ln.from, ln.from + key[0].length));
          cls += " md-hang";
          attrs.style = "--hang:" + (key[0].length + 1) + "ch";
        }
        out.push(D.line({ class: cls, attributes: attrs }).range(ln.from));
        // the two fences are not text, they are the block's own top and bottom
        // air, so the characters go and the css gives those lines their height
        if (edge && !raw && ln.to > ln.from) out.push(hide.range(ln.from, ln.to));
      }
    }

    // ---- one walk of the tree, collecting ------------------------------
    const merged = new Set();   // lines that end up inside the line above them
    const hang = new Map();     // line -> the px column its text hangs on
    const marker = new Set();   // lines carrying a real list marker
    const quote = new Set();    // lines inside a blockquote
    const quoteRaw = new Set();  // ...and the ones whose block has the cursor in it
    const rule = new Set();     // lines that are a horizontal rule and nothing else
    const itemOff = new Map();  // list item start -> its own text column, so a nested item can seat on it
    const listW = new Map();    // list start -> the marker column every item in it shares
    // a paragraph the file hard wraps is one paragraph. markdown says its own
    // line breaks are single spaces, so that is what they are drawn as whether
    // the paragraph has the cursor or not. keeping the same joins in both states
    // is what keeps the paragraph's height and everything below it still. the
    // file on disk is not touched: the newline is still in the document, and a
    // replaced range is the only thing standing over it
    const join = (n: number) => {
      const a = doc.line(n), b = doc.line(n + 1);
      // two trailing spaces, or a backslash, is markdown's own hard break. the
      // line really does end there, so it is left standing
      let e = a.to, sp = 0;
      while (e > a.from && a.text[e - a.from - 1] === " "){ e--; sp++; }
      if (sp >= 2 || a.text.endsWith("\\")) return;
      // the continuation's own leading air goes with the break, and so does a
      // quote's angle: on one line the second angle is plumbing and not quoting
      let i = 0;
      while (i < b.length && (b.text[i] === " " || b.text[i] === "\t")) i++;
      while (i < b.length && b.text[i] === ">"){
        i++;
        while (i < b.length && (b.text[i] === " " || b.text[i] === "\t")) i++;
      }
      out.push(gap.range(e, b.from + i));
      merged.add(n + 1);
    };
    C.syntaxTree(st).iterate({ enter: nd => {
      if (nd.to <= fmTo) return;   // the yaml block above owns its own lines
      if (nd.name === "HorizontalRule"){
        const ln = doc.lineAt(nd.from);
        if (!hot(ln.from, ln.to)) rule.add(ln.number);
        return;
      }
      if (nd.name === "Blockquote"){
        const a = doc.lineAt(nd.from).number, b = doc.lineAt(nd.to).number;
        const raw = hot(nd.from, nd.to);
        for (let n = a; n <= b; n++){ quote.add(n); if (raw) quoteRaw.add(n); }
        return;
      }
      // a heading's # is hidden by the pack and the space after it is not, so
      // every heading in the panel stood one space right of its own body text.
      // the space is markup too, and goes with the hash
      if (/^ATXHeading/.test(nd.name)){
        const mk = nd.node.firstChild, ln = doc.lineAt(nd.from);
        if (!mk || mk.name !== "HeaderMark" || hot(ln.from, ln.to)) return;
        let c = mk.to;
        while (c < ln.to && ln.text[c - ln.from] === " ") c++;
        if (c > mk.to) out.push(hide.range(mk.to, c));
        return;
      }
      if (nd.name === "ListItem"){
        const ln = doc.lineAt(nd.from), mk = nd.node.firstChild, list = nd.node.parent;
        if (!mk || mk.name !== "ListMark" || !list) return;
        // one marker column per list, off its widest marker, so 1. and 10. put
        // their text in the same place instead of two places
        let wide = listW.get(list.from);
        if (wide === undefined){
          wide = 1;
          for (const kid of list.getChildren("ListItem")){
            const km = kid.firstChild;
            if (km && km.name === "ListMark") wide = Math.max(wide, km.to - km.from);
          }
          listW.set(list.from, wide);
        }
        const markW = Math.max(MD_MARKMIN, Math.round(wide * MD_MONO) + MD_MARKAIR);
        // a nested item's marker seats exactly where its parent's text starts,
        // which is what makes a level read as a level. no ladder of its own:
        // the parent's marker column is the step, so the two can never cross
        const up = list.parent;
        const inner = up && up.name === "ListItem";
        const base = inner ? (itemOff.get(up.from) || 0) : 0;
        const off = base + markW;
        itemOff.set(nd.from, off);
        // a dash, a star or a plus is a bullet and gets a round marker drawn over
        // it; a number is an ordered list's own and keeps standing as it is
        const dot = /^[-*+]$/.test(ln.text.slice(mk.from - ln.from, mk.to - ln.from));
        let c = mk.to;
        while (c < ln.to && (ln.text[c - ln.from] === " " || ln.text[c - ln.from] === "\t")) c++;
        // the file's own indent becomes a box exactly one level wide, and the
        // marker a box exactly one column wide. the characters inside are the
        // file's, untouched and still selectable; the boxes only decide how
        // much room they are given, which is what a proportional font cannot
        // do on its own with three spaces
        if (nd.from > ln.from) out.push(mdBox(D, "md-li-ind", base).range(ln.from, nd.from));
        if (c > nd.from){
          const cls = "md-li-mark" + (dot ? " md-li-dot" : "");
          out.push(mdBox(D, cls, markW).range(nd.from, c));
          if (c > mk.to) out.push(D.mark({ class: "md-li-gap" }).range(mk.to, c));
        }
        marker.add(ln.number);
        const end = doc.lineAt(nd.to).number;
        for (let n = ln.number; n <= end; n++) hang.set(n, off);
        return;
      }
      if (nd.name === "Paragraph"){
        const a = doc.lineAt(nd.from).number, b = doc.lineAt(nd.to).number;
        if (b > a) for (let n = a; n < b; n++) join(n);
      }
    } });

    // ---- one line decoration per line, and never on a line now inside another
    const lines = new Set([...hang.keys(), ...quote, ...rule]);
    for (const n of lines){
      if (merged.has(n) || n <= (fm ? fm.close : 0)) continue;
      const ln = doc.line(n), cls = [], attrs: Record<string, string> = {};
      if (hang.has(n)){
        cls.push("md-hang");
        attrs.style = "--hang:" + hang.get(n) + "px";
        // a line further down an item still has to start on the item's column,
        // and its own indent is a handful of proportional spaces that do not
        // reach it. same box as the marker line's, one level wider
        if (!marker.has(n)){
          let i = 0;
          while (i < ln.length && (ln.text[i] === " " || ln.text[i] === "\t")) i++;
          if (i) out.push(mdBox(D, "md-li-ind", hang.get(n)).range(ln.from, ln.from + i));
        }
      }
      if (quote.has(n)){
        cls.push("md-quote");
        // the angle at the head of a quoted line. it used to stand, back when
        // nothing else on the line said the line was quoted; the rule down the
        // left says it now, and standing it only pushed the quote's first row
        // out of line with the rows under it
        const m = !quoteRaw.has(n) && /^[ \t]*(?:>[ \t]?)+/.exec(ln.text);
        if (m && m[0].length) out.push(hide.range(ln.from, ln.from + m[0].length));
      }
      if (rule.has(n)){
        cls.push("md-hr");
        out.push(hide.range(ln.from, ln.to));
      }
      out.push(D.line({ class: cls.join(" "), attributes: attrs }).range(ln.from));
    }
    return D.set(out, true);
  }

  mdLayerExt = C.StateField.define<MdLayerValue>({
    create: st => ({ lit: false, deco: build(st, false) }),
    update: (v, tr) => {
      let lit = v.lit;
      for (const e of tr.effects) if (e.is(mdAwakeEff!)) lit = e.value;
      // the document, the cursor and the focus are three of the five things any
      // of this depends on. the fourth is the parse: codemirror parses a long
      // file in slices and pushes an empty transaction each time it has more,
      // so a tree that has moved is a rebuild too. the fifth is the drag
      // guard: a drag is drawn asleep, and the guard comes down on its own
      // once the button is up, so the selection the drag left is woken around
      // then, or the blocks it ends on stay shut while the pack's own markers
      // beside them come back. scrolling is on neither
      // list, on purpose. the walk is over the whole file, so a reflowed
      // paragraph's height is known before it is ever scrolled to and the bar
      // under the reader's thumb does not jump as it arrives
      if (lit === v.lit && !tr.docChanged && !tr.selection &&
          C.syntaxTree(tr.state) === C.syntaxTree(tr.startState) &&
          tr.state.field(C.mouseSelectingField, false) === tr.startState.field(C.mouseSelectingField, false)) return v;
      return { lit, deco: build(tr.state, lit) };
    },
    provide: f => C.EditorView.decorations.from(f, v => v.deco),
  });
  return mdLayerExt;
}
// a run of characters given an exact width in pixels. the width is written on
// the span rather than in the stylesheet because it is different on every line
function mdBox(D: typeof import("@codemirror/view").Decoration, cls: string, w: number){
  return D.mark({ class: cls, attributes: {
    style: "--w:" + w + "px;--air:" + MD_MARKAIR + "px",
  } });
}
// backspace after an emoji that ends in a skin tone, a keycap or a tag flag's
// tags takes the whole picture, the way every text box on the board does.
// codemirror's own backspace takes one code point off anything that extends a
// character, which is right for an accent typed as a letter and a mark, and
// left a bare thumb, a digit and a selector, or half a flag for these.
// the last code point is compared as a number and not with a regex: chrome's
// engine misses a skin tone at the end of a string against an anchored class
function mdEmojiEnd(text: string){
  const last = [...text.slice(-2)].pop();
  const cp = last ? last.codePointAt(0)! : 0;
  return (cp >= 0x1F3FB && cp <= 0x1F3FF) || cp === 0x20E3 || (cp >= 0xE0020 && cp <= 0xE007F);
}
let mdGraphemes: Intl.Segmenter | null = null;
function mdEmojiBack(view: import("@codemirror/view").EditorView){
  const main = view.state.selection.main;
  if (view.state.selection.ranges.length > 1 || !main.empty) return false;
  const line = view.state.doc.lineAt(main.head);
  const before = line.text.slice(Math.max(0, main.head - line.from - 40), main.head - line.from);
  if (!mdEmojiEnd(before)) return false;
  try { mdGraphemes = mdGraphemes || new Intl.Segmenter(undefined, { granularity: "grapheme" }); }
  catch (e){ return false; }
  let last = "";
  for (const s of mdGraphemes.segment(before)) last = s.segment;
  view.dispatch(view.state.update({ changes: { from: main.head - last.length, to: main.head },
    scrollIntoView: true, userEvent: "delete.backward" }));
  return true;
}
// seat is a state kept whole across a tab switch, and when there is one the
// text and the endings are not read at all: that state already carries them,
// along with the cursor and the undo history
function fileNavMount(host: HomeSeat, text: string, crlf: boolean, seat: import("@codemirror/state").EditorState | null, plain?: boolean){
  const C = window.CM6!, el = host._filenav!;
  mdAwake();   // the focus effect the listeners below dispatch, in either mode
  // the endings, history, keymap, selection, theme, wrapping and dirty tracking
  // every text file shares whether or not it is markdown
  const common = () => [
    // a file written with windows endings keeps them. without this codemirror
    // joins every line with \n on the way back out, and the first save would
    // quietly rewrite the whole file for no reason anyone asked for
    ...(crlf ? [C.EditorState.lineSeparator.of("\r\n")] : []),
    C.history(),
    C.keymap.of([
      { key: "Mod-s", preventDefault: true, run: () => { fileNavSave(); return true; } },
      { key: "Backspace", run: mdEmojiBack },
      ...C.defaultKeymap, ...C.historyKeymap, C.indentWithTab,
    ]),
    C.collapseOnSelectionFacet.of(true),
    C.mouseSelectingField,
    C.editorTheme,
    // marks the cursor's line, which is what the stylesheet reveals that
    // line's raw markers on. the fill it paints is taken back off in css
    C.highlightActiveLine(),
    C.EditorView.lineWrapping,
    C.EditorView.updateListener.of(u => { if (u.docChanged) fileNavDirty(); }),
  ];
  const state = seat || C.EditorState.create({
    doc: text,
    extensions: plain ? common() : [
      ...(crlf ? [C.EditorState.lineSeparator.of("\r\n")] : []),
      C.markdown({ base: C.markdownLanguage }),
      C.history(),
      C.keymap.of([
        { key: "Mod-s", preventDefault: true, run: () => { fileNavSave(); return true; } },
        { key: "Backspace", run: mdEmojiBack },
        ...C.defaultKeymap, ...C.historyKeymap, C.indentWithTab,
      ]),
      C.collapseOnSelectionFacet.of(true),
      C.mouseSelectingField,
      C.livePreviewPlugin,
      C.markdownStylePlugin,
      C.linkPlugin({ openInNewTab: true }),
      C.tableField,
      // no copy button on fenced blocks: it is a control from another design
      // system and the board has no such thing anywhere else on it
      ...C.codeBlockField({ copyButton: false }),
      C.editorTheme,
      // the board's own layer, last of the drawing extensions so its line
      // classes are added after the pack's and never lost to them
      mdLayer(),
      C.highlightActiveLine(),
      C.EditorView.lineWrapping,
      C.EditorView.updateListener.of(u => { if (u.docChanged) fileNavDirty(); }),
    ],
  });
  el.edit.textContent = "";
  fileNavView = new C.EditorView({ state, parent: el.edit });
  fileNavFade(fileNavView.scrollDOM);
  fileNavView.contentDOM.addEventListener("mousedown",
    () => fileNavView && fileNavView.dispatch({ effects: C.setMouseSelecting.of(true) }));
  // a press on an editor that does not have the focus yet. codemirror focuses
  // it from inside its own mousedown, before it reads where the press landed,
  // and the focus wakes the layer around the cursor the file opened with. that
  // is position 0, the yaml block, which opens and pushes everything under the
  // pointer down a row, so the press selected back to the row above instead of
  // putting the caret where it landed. the guard goes up first here, in the
  // capture phase, so the layer stays as drawn until the button is up. a
  // focused editor keeps the order above: its reveal has to stand while
  // codemirror reads the press, or the page moves under the pointer that way
  fileNavView.dom.addEventListener("mousedown", () => {
    if (fileNavView && !fileNavView.hasFocus) fileNavView.dispatch({ effects: C.setMouseSelecting.of(true) });
  }, true);
  document.addEventListener("mouseup", fileNavMouseUp);
  // the two events the board's layer cannot read off the state on its own.
  // they are put on the element rather than handed to codemirror so the
  // dispatch lands outside its own update, which it will not allow from inside
  for (const ev of ["focus", "blur"]) fileNavView.contentDOM.addEventListener(ev, () => {
    if (fileNavView) fileNavView.dispatch({ effects: mdAwakeEff!.of(ev === "focus") });
  });
  // no focus on open, on purpose. the raw file comes back wherever the cursor
  // is, and a fresh view's cursor is at position 0, which is the first line of
  // the yaml block: focusing here would open every file on the one view of it
  // kept out of sight. the first click is what puts the reader in the file, and it
  // lands the cursor where the reader clicked, which is where the markup belongs
}
function fileNavClose(){
  const host = fileNavHost();
  if (!host || !host._filenav) return;
  // unsaved work is never dropped on one click: the first press says so and the
  // second one leaves, which is the only warning there is room for in here
  if (fileNavDirty() && !fileNavLeave){
    fileNavLeave = true;
    fileNavNote(host, "not saved. press again to leave it", true);
    return;
  }
  fileNavBump();   // any in-flight open, image or listing for the file just closed is now stale
  fileNavTearDown(false);
  host._filenav.edit.textContent = "";
  host._filenav.view.textContent = "";
  host._filenav.name.textContent = "";
  host.classList.remove("editing", "dirty", "previewing", "unopenable");
  fileNavNote(host, "");
  fileNavSig = "";
  fileNavDrawList();
}
async function fileNavSave(){
  const host = fileNavHost();
  if (!host || !host._filenav || !fileNavView || !fileNavOpen) return;
  // the editor and the open file this save belongs to, taken before the first
  // await. lanes past the second share the one navigator-only box, so a switch
  // between two of them tears this editor down and builds another in the very
  // same DOM host, and a B to C to B roundtrip builds a third: the host stays
  // one element through all of it, so its identity cannot tell the incarnations
  // apart. the view and the open-file object are made fresh every time, so a
  // moved reference is the sign a late answer has come back for an editor that
  // is no longer the one on screen
  const view = fileNavView, open = fileNavOpen;
  // the same reason as in fileNavDirty, and here it is the file itself at stake:
  // toString would have written every \r\n in the file back as a bare \n, which
  // is the silent rewrite the line separator above was added to prevent
  const text = view.state.sliceDoc();
  // stale is: the live editor is not the one this save started on. the request
  // has already been sent to this file's own lane and is left to land there;
  // only the UI updates below are dropped, so a late answer never writes another
  // project's mtime, clean baseline or receipt, and never paints its warning
  const stale = () => fileNavView !== view || fileNavOpen !== open || fileNavHost() !== host || !host._filenav;
  const r = await fetch("/navsave?lane=" + encodeURIComponent(open.lane) +
                        "&root=" + encodeURIComponent(open.root) +
                        "&rel=" + encodeURIComponent(open.rel) +
                        "&mtime=" + encodeURIComponent(open.mtime),
                        { method: "POST", body: text }).catch<null>(() => null);
  if (stale()) return;
  const d: NavSaveAnswer | null = r ? await r.json().catch<null>(() => null) : null;
  if (stale()) return;
  if (r && r.status === 409){
    // somebody else wrote the file while it was open in here. the reader's text stays
    // exactly where it is, in the editor, and the panel says so plainly rather
    // than writing over their work or throwing the reader's away
    fileNavNote(host, "changed on disk, so this was not saved", true);
    return;
  }
  if (r && (r.status === 415 || r.status === 413)){
    // the file on disk is no longer plain text the editor may write (it turned
    // binary, or grew past the editor's size), so the save is refused rather
    // than allowed to overwrite it. the reader's text stays in the editor
    fileNavNote(host, (d && d.error) || "this file can no longer be saved here", true);
    return;
  }
  if (!r || !r.ok || !d || !d.ok){
    fileNavNote(host, (d && d.error) || "could not save", true);
    return;
  }
  open.mtime = d.mtime!;
  fileNavClean = text;
  fileNavSig = "";        // the file's stamp moved, so let the list redraw behind this
  fileNavDirty();
  fileNavNote(host, "saved");
}
async function fileNavPoll(){
  if (!projectReady) return;
  // the tabs that own a box, the same rule the picture panel and the chat
  // follow. the panel comes out of the box it was in whenever this tab is not
  // that box's tab, which is what frees magic box 3 for the chat on the way to
  // the chat lane's tab
  const mount = FILENAV_MOUNTS[activeProject!];
  // the panel's own box arrives before the build asks for it and leaves after
  // the teardown below has let go of it. a box put on the page here takes this
  // tab's layout at once, since only applySavedLayout puts a box away or in its
  // saved place: built bare, it stood at its starting place even on a tab that
  // had put it away
  if (fileNavBoxes()) applySavedLayout();
  // the panel is taken down when its box is not this tab's box, and also when
  // the box is the same but the tab is not the one it was drawn for: lanes past
  // the second share the one navigator-only box, so a switch between two of them
  // keeps the box yet must still hand the panel its own file and folder rather
  // than leave the last lane's open on the new tab. fileNavFor lags activeProject until
  // the rebuild below, so this reads it as the lane the panel is still drawn for
  if (fileNavHome && (!mount || fileNavHome.box !== mount.box || fileNavFor !== activeProject)) fileNavOff();
  if (!mount) return;
  const host = fileNavBuild(mount);
  if (!host || !host._filenav) return;
  if (fileNavFor !== activeProject){
    fileNavRememberList(); fileNavFor = activeProject;
    fileNavKind = fileNavBrowse[activeProject + "|kind"] || FILENAV_KINDS[0];
    fileNavSig = ""; fileNavData = null; fileNavBump();
  }
  const lane = activeProject!;
  fileNavRestore(host);   // a text file open when the tab was left is open again before anything is drawn
  if (fileNavOpen){
    // while a file is open in the editor, the poll reads only that file's own
    // directory, bounded like every other listing, to notice an agent writing it
    // underneath, or the file being deleted or turned into something that is no
    // longer a plain file. the list behind the editor is left untouched
    const dir = fileNavParentDir(fileNavOpen.rel);
    const r = await fetch("/navfiles?lane=" + encodeURIComponent(lane) +
                          "&kind=" + encodeURIComponent(fileNavOpen.kind || fileNavKind) +
                          "&rel=" + encodeURIComponent(dir), { cache: "no-store" }).catch<null>(() => null);
    if (!host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane || !fileNavOpen) return;
    const d: NavFilesAnswer | null = r && r.ok ? await r.json().catch<null>(() => null) : null;
    if (!host._filenav || fileNavHost() !== host || fileNavFor !== lane || activeProject !== lane || !fileNavOpen) return;
    if (d && !host._filenav.note.classList.contains("bad")){
      const base = fileNavBaseName(fileNavOpen.rel);
      const f = (d.entries || []).find(x => x.type === "file" && x.name === base);
      if (!f) fileNavNote(host, "this file is no longer here", true);
      else if (f.mtime !== fileNavOpen.mtime) fileNavNote(host, "changed on disk since you opened it", true);
    }
    return;
  }
  if (fileNavShown) return;   // an image or info card is open in place of the list
  fileNavList();
}
fileNavPoll(); setInterval(fileNavPoll, FILENAV_POLL);
// a reload or a closed window is one more way off a file, and the one way the
// panel has no line of its own to answer with, so chrome's own question about
// leaving the page asks it instead. unsaved work is unsaved wherever it is
// held: in the open editor, or kept whole for a tab that has been left. the
// page's own reload onto new files waits while there is any (restartCover)
function fileNavUnsaved(){
  const open = !!fileNavView && !!fileNavOpen && fileNavView.state.sliceDoc() !== fileNavClean;
  return open || Object.values(fileNavKeep).some(k => k.state.sliceDoc() !== k.clean);
}
addEventListener("beforeunload", e => {
  if (!fileNavUnsaved()) return;
  e.preventDefault();
  e.returnValue = "";
});

// the picture, clicked, grows out of the panel until it fills the screen over a
// dark veil, and shrinks back into the panel on the next click outside it or on
// Escape. the thing that grows is the panel's own img, carried into the layer
// and carried back after, not a copy: the poll above keeps swapping its src
// underneath, so a plot redrawn while it is open simply appears, and there is
// never a second object url in the room to be leaked
// 300ms on the board's own curve, the one the tabs glide on. that curve is quick
// off the mark and settles rather than stops, which is how a real object arrives;
// 220 is right for a tab sliding one tab's width, and this crosses the whole
// screen, so it gets the extra 80. past about 400 a zoom starts to feel slow
const P3_ZOOM_MS = 300;
const P3_ZOOM_EASE = "cubic-bezier(0.25, 1, 0.5, 1)";
const P3_ZOOM_PAD = 56;   // air left around the picture, so it never touches an edge
// how dark the veil ends up. it used to live in the veil's own colour as an
// alpha and the fade ran to a plain 1; it is the fade's end point now so the
// colour can be opaque, which is what keeps the veil off the raster threads.
// the stylesheet above says why at length. the two have to agree: this number
// and the alpha that was in that colour are the same .62
const P3_VEIL_ALPHA = 0.62;
let p3Zoom: P3Zoom | null = null;        // what is open, and null whenever nothing is

// the layer, built the first time a picture is opened and kept afterwards
function p3Layer(){
  let layer = document.getElementById("p3zoom");
  if (layer) return layer;
  layer = h("div");
  layer.id = "p3zoom";
  layer.appendChild(h("div", "p3veil"));
  document.body.appendChild(layer);
  // anywhere that is not the picture itself puts it back, which is the whole
  // screen minus the picture, veil and margin alike
  layer.addEventListener("click", e => { if (e.target !== p3Zoom?.img) p3ZoomClose(); });
  return layer;
}
// where a picture of this shape sits inside a box of that shape, centred and
// letterboxed: object-fit paints it this way inside the panel, so this is the
// rectangle the eye sees, and the eye is what has to be moved
function p3Fit(img: HTMLImageElement, x: number, y: number, bw: number, bh: number){
  const nw = img.naturalWidth || bw, nh = img.naturalHeight || bh;
  const s = Math.min(bw / nw, bh / nh);
  const w = nw * s, h2 = nh * s;
  return { x: x + (bw - w) / 2, y: y + (bh - h2) / 2, w, h: h2 };
}
// the panel's inside, read off the panel itself rather than off the picture, so
// it still answers while the picture is away in the layer
function p3PanelRect(img: HTMLImageElement){
  const host = document.getElementById<HomeSeat>("magic3");
  if (!host) return null;
  const r = host.getBoundingClientRect(), cs = getComputedStyle(host);
  const pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0;
  const bw = host.clientWidth - pl - (parseFloat(cs.paddingRight) || 0);
  const bh = host.clientHeight - pt - (parseFloat(cs.paddingBottom) || 0);
  if (bw <= 0 || bh <= 0) return null;
  return p3Fit(img, r.x + (parseFloat(cs.borderLeftWidth) || 0) + pl,
    r.y + (parseFloat(cs.borderTopWidth) || 0) + pt, bw, bh);
}
// the screen less its margin. the margin shrinks with the window so a small one
// still gets a big picture
function p3ScreenRect(img: HTMLImageElement){
  const pad = Math.min(P3_ZOOM_PAD, innerWidth * 0.06, innerHeight * 0.06);
  return p3Fit(img, pad, pad, innerWidth - pad * 2, innerHeight - pad * 2);
}
function p3ZoomPlace(img: HTMLElement, r: P3Rect){
  img.style.left = r.x + "px"; img.style.top = r.y + "px";
  img.style.width = r.w + "px"; img.style.height = r.h + "px";
}
const p3ZoomStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function p3ZoomOpen(img: HTMLImageElement){
  if (p3Zoom || !img.naturalWidth) return;
  const from = p3PanelRect(img);
  if (!from) return;
  const layer = p3Layer();
  layer.classList.add("on");
  // the mark the rest of the board reads to get out of the way of the moving
  // picture. it sits here, after the panel has been measured and with the rest
  // of the writes, so the one rule that answers it lands in the same style pass
  // as the layer itself and no second one is asked for
  document.body.classList.add("p3zoom");
  layer.appendChild(img);   // the panel's own picture, lifted out whole
  const to = p3ScreenRect(img);
  p3ZoomPlace(img, to);
  p3Zoom = { img, to, veil: layer.querySelector(".p3veil")!, closing: false };
  // it is already at full size now; the transform below carries it back to the
  // panel's rectangle and lets go, which is what lands it back exactly rather
  // than a hair off
  const ms = p3ZoomStill() ? 0 : P3_ZOOM_MS;
  p3Zoom.anim = img.animate([{ transform: p3ZoomInvert(from, to) }, { transform: "none" }],
    { duration: ms, easing: P3_ZOOM_EASE, fill: "both" });
  p3Zoom.veilAnim = p3Zoom.veil.animate([{ opacity: 0 }, { opacity: P3_VEIL_ALPHA }],
    { duration: ms, easing: P3_ZOOM_EASE, fill: "both" });
  // a picture swapped in while this one is open takes the screen at its own
  // shape instead of sitting inside the shape of the one it replaced
  img.addEventListener("load", p3ZoomRefit);
}
// the transform that puts a picture placed at `to` back over `from`. one scale
// for both axes: both rectangles are the picture's own shape, so nothing skews
function p3ZoomInvert(from: P3Rect, to: P3Rect){
  return "translate(" + (from.x - to.x) + "px, " + (from.y - to.y) + "px) scale("
    + (from.w / to.w) + ")";
}
function p3ZoomRefit(){
  const z = p3Zoom;
  if (!z || z.closing || z.anim!.playState === "running") return;
  z.to = p3ScreenRect(z.img);
  p3ZoomPlace(z.img, z.to);
}
function p3ZoomClose(){
  if (!p3Zoom || p3Zoom.closing) return;
  const z = p3Zoom;
  z.closing = true;
  z.img.removeEventListener("load", p3ZoomRefit);
  // measured now rather than remembered from the click, so a panel that moved,
  // or a picture that changed shape while it was open, is still caught exactly
  const back = p3ZoomInvert(p3PanelRect(z.img) || z.to, z.to);
  // caught halfway out it turns around from where it is, and takes only the time
  // it has already spent to get home, so an accidental click does not drag.
  // both of the shrink's starting values have to be read here, above the two
  // cancels: cancelling an animation drops the computed value straight back to
  // what the stylesheet says, and the sheet says the veil is 0, so a veil read
  // after the cancel starts the fade at 0 and the dark goes in a single frame
  const held = getComputedStyle(z.img).transform;
  const heldVeil = getComputedStyle(z.veil).opacity;
  const part = z.anim!.playState === "running"
    ? Math.max(0.4, (z.anim!.currentTime as number || 0) / P3_ZOOM_MS) : 1;
  const ms = p3ZoomStill() ? 0 : P3_ZOOM_MS * part;
  z.anim!.cancel(); z.veilAnim!.cancel();
  z.anim = z.img.animate([{ transform: held }, { transform: back }],
    { duration: ms, easing: P3_ZOOM_EASE, fill: "both" });
  z.veilAnim = z.veil.animate([{ opacity: heldVeil }, { opacity: 0 }],
    { duration: ms, easing: P3_ZOOM_EASE, fill: "both" });
  z.anim.onfinish = () => {
    z.anim!.cancel(); z.veilAnim!.cancel();
    z.img.style.cssText = "";
    const host = document.getElementById<HomeSeat>("magic3");
    // home only if the panel still wants it: a tab switched while it was open
    // has already thrown this picture away and built itself a fresh one
    if (host && host._p3 && host._p3.img === z.img) host.appendChild(z.img);
    else z.img.remove();
    document.getElementById("p3zoom")!.classList.remove("on");
    // last, and only here: the player's glass comes back after the shrink has
    // landed and the veil is already gone, so nothing of it is on screen while
    // the picture is still moving
    document.body.classList.remove("p3zoom");
    p3Zoom = null;
  };
}
// the click that opens it, delegated: the panel builds and unbuilds its picture
// on its own schedule and this never has to be hung on the new one
document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  if (editMode || squelchClick) return;   // in edit mode a press on a box is a drag, not this
  const img = e.target.closest?.<HTMLImageElement>("#magic3.filled .p3img");
  if (img) p3ZoomOpen(img);
});
// Escape is the way out that does not depend on the clicking working. capture,
// so nothing else on the board gets to answer it while a picture is open
addEventListener("keydown", e => {
  if (e.key !== "Escape" || !p3Zoom) return;
  e.preventDefault(); e.stopPropagation();
  p3ZoomClose();
}, true);

// magic box 2: a small copy of this tool's own cards, always the facilitator
// lane's whatever project tab is open, so a thought can go to the facilitator
// agent without leaving the tab you are in. same title, reply and composer a
// real card has; the grey summary strip is deliberately left out
const miniEls: Record<string, MiniCardParts> = {};
// the card it sits on is kept across reloads, per project tab, so a reload does
// not always drop you back on the first card of the list. the open tab is
// stored under "activeproj", so this follows that naming with the lane on the end
const miniKey = () => "minibox." + activeProject;
let miniId: BoardCardId | null = localStorage.getItem(miniKey()) || null;   // the one card magic box 2 is showing
let miniOrder: string[] = [];       // the cards it can walk through, board order
let miniFocused = false;  // clicked into: the arrows and command T are ours

// every move through the small card is written down, so the next load starts
// where this one left off. a remembered card that has gone, been closed or been
// deferred is simply not in miniOrder any more, and the fallback in the render
// writes the first card over it
function miniGo(id: string | null){
  miniId = id;
  if (id) localStorage.setItem(miniKey(), id);
  else localStorage.removeItem(miniKey());
}

function miniStep(dir: number, opts?: { focus?: boolean }){
  opts = opts || {};
  const from = miniId;
  if (!miniOrder.length) return;
  const at = miniOrder.indexOf(miniId);
  miniGo(miniOrder[((at < 0 ? 0 : at) + dir + miniOrder.length) % miniOrder.length]);
  handMadeMoved();
  if (lastState) renderMiniCards(lastState);
  // the card being left is hidden by the render above, and hiding the box the
  // caret sits in drops the caret on the page body. the large card's pair
  // leaves you typing in the card you arrive at, so put it back by hand. after
  // the render, because the render is what moves and hides the boxes
  if (opts.focus) miniEls[miniId!]?.ta?.focus();
  // a small card left after a send takes its real place in the list, as a large one does
  if (miniId !== from) releaseHeldOrder();
}
let miniEditPending: string | null = null;   // name the card as soon as it has been drawn
function miniCreate(e?: Event){
  if (!projectReady) return;
  // the card opens at once, as the large card's does (newCard)
  newCard("facilitator", "mac-small-card-key" + createKeys(e), true);
}
// renaming in place, the same shape as the large card's: a click edits where you
// click, arriving any other way selects the whole name, Enter drops into the
// message field, Escape puts the old name back, and leaving it commits
function miniEditTitle(id: string, opts?: { fromClick?: boolean }){
  opts = opts || {};
  const el = miniEls[id]; if (!el) return;
  const t = el.title, old = t.textContent;
  t.setAttribute("contenteditable", "plaintext-only");
  if (old === "\u2026") t.textContent = "";
  if (!opts.fromClick){
    t.focus();
    if (t.textContent){
      const range = document.createRange();
      range.selectNodeContents(t);
      const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(range);
    }
  }
  t.oninput = () => reportTyping(id);   // a name being typed holds the card, as words in its box do
  const end = () => { t.removeAttribute("contenteditable"); t.onkeydown = null; t.onblur = null; t.oninput = null; };
  const commit = () => {
    const name = t.textContent.trim();
    end();
    if (name && name !== old){
      t.textContent = name;
      handMadeTyped(id);
      fetch("/title?box=" + encodeURIComponent(id), { method: "POST", body: name })
        .then(() => poll()).catch(() => {});
    } else if (!name && !old){
      fetch("/title?box=" + encodeURIComponent(id), { method: "POST" })
        .then(() => poll()).catch(() => {});
    } else t.textContent = old;
  };
  t.onkeydown = e => {
    // control+shift+enter keeps the name, hands the keys back to the large card
    // and goes on to its move, as control+shift+enter in the small card's empty
    // box does. control+enter alone is the system's
    if (bareControlEnter(e)) return;
    if (controlShiftEnter(e)){ commit(); miniHold(false); return; }
    // the name keeps the keys it is typed with; a command of the page's goes on
    if (!pageChord(e)) e.stopPropagation();
    if (e.key === "Enter" && !e.altKey){ e.preventDefault(); commit(); el.ta?.focus(); }
    else if (e.key === "Escape"){
      if (!old && !t.textContent.trim()) commit();
      else { end(); t.textContent = old; }
      el.ta?.focus();
    }
  };
  t.onblur = () => { if (t.isContentEditable) commit(); };
}
// clicking anywhere inside magic box 2 hands it the keys; clicking anywhere
// else hands them back to the board
function miniHold(inside: boolean){
  if (inside === miniFocused) return;
  miniFocused = inside;
  document.getElementById("magic2")?.classList.toggle("mfocus", inside);
  // exactly one of the two stands up: the large card settles while the small
  // card is holding the keys
  document.body.classList.toggle("minifocus", inside);
}
addEventListener<"mousedown", Targeted<MouseEvent, MaybeElement>>("mousedown", e => {
  miniHold(!!(e.target.closest && e.target.closest("#magic2")));
}, true);
const miniShortcutActions: ShortcutActions = {
  create(e){
    e.preventDefault(); e.stopPropagation();
    miniCreate(e);
  },
  navigate(e, shortcut){
    const t = document.activeElement;
    const typing = cardShortcutEditing(t);
    e.preventDefault(); e.stopPropagation();
    miniStep(shortcut.value, { focus: typing });
  },
  plainNavigate(e, shortcut){
    if (cardShortcutEditing(e.target)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.repeat) return;   // a held key moves one card
    miniStep(shortcut.value);
  },
  // the section keys move the card the small card is showing, as its chips
  // would. taken here in capture, so its composer's editor never sees the chord
  sectionChord(e, shortcut){
    const el = miniId && miniEls[miniId];
    if (!el || !sectionChordSource(e.target, { ta: el.ta, titleEl: el.title })) return;
    miniSectionMove(e, shortcut.value);
  },
  // control+shift+p pins the card the small card is showing, or unpins it, as
  // the key does the large card, from where its section chords may come from.
  // taken here in capture, so its composer's editor never sees the chord
  pin(e){
    const el = miniId && miniEls[miniId];
    if (!el || !sectionChordSource(e.target, { ta: el.ta, titleEl: el.title })) return;
    e.preventDefault(); e.stopPropagation();
    togglePin(miniId!);
  },
};
// done is the small cross's own close
function miniSectionMove(e: KeyboardEvent, section: string){
  const b = miniId && lastState?.boxes.find(x => x.id === miniId);
  if (b?.bucket !== "meta") return;
  e.preventDefault(); e.stopPropagation();
  sectionKeyMove(miniId!, section, miniEls[miniId!], id =>
    askClusterMove(id, "Done", () => fetch(closeCardUrl(id), { method: "POST" }).then(() => poll()).catch(() => {})));
}

// capture, so the mini subset never reaches the board's own handling. the small
// card is part of the board, so its keys go quiet on a blank page too, even
// though a hidden box cannot be clicked into in the first place
addEventListener("keydown", e => {
  if (!miniFocused || !boardKeysLive()) return;
  dispatchCardShortcut(e, miniShortcutActions, "mini");
}, true);

function renderMiniCards(state: BoardReading){
  const host = document.getElementById("magic2");
  if (!host) return;
  const cards = state.boxes.filter(b => b.project === "facilitator" && viewFilterFor(b, "todo"));
  let list = host.querySelector(":scope > .mlist");
  if (!list){
    host.textContent = "";           // drops the "magic box 2" placeholder text
    host.classList.add("filled");
    list = h("div", "mlist");
    host.appendChild(list);
  }
  miniOrder = cards.map(b => b.id);
  // a just-created card is not in the state for a poll or two; hold the view on
  // it until it lands, or the selection falls back and its name never opens
  if (miniEditPending && miniOrder.includes(miniEditPending)) miniGo(miniEditPending);
  if (!miniOrder.includes(miniId) && !(miniEditPending && miniId === miniEditPending)) miniGo(miniOrder[0] || null);
  const live = new Set();
  for (const b of cards){
    live.add(b.id);
    let el = miniEls[b.id];
    if (!el){
      const box = h("div", "mbox");
      const title = h("div", "mtitle");
      title.tabIndex = 0;
      title.addEventListener("mousedown", () => miniEditTitle(b.id, { fromClick: true }));
      title.addEventListener("focus", () => { if (!title.isContentEditable) miniEditTitle(b.id); });
      // the same three round chips the large card carries, and the same jobs:
      // the yellow sun moves a card to doing, the orange moon defers, the pink
      // cross closes a card that holds a conversation and removes one that is
      // empty. this list holds doing cards alone, so here the sun is always
      // the faded one
      const sun = sunChip("msun", b.id);
      const dock = dockChip("mdock", b.id);
      const arc = h("button", "marc");
      arc.setAttribute("aria-label", "defer to the deferred tab");
      arc.dataset.tip = SECTION_CHIP_TIPS.deferred;
      arc.innerHTML = '<svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor" stroke="none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
      arc.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(arc)) toggleFlag(b.id, "park"); });
      const x = h("button", "mx");
      x.setAttribute("aria-label", "done");
      x.dataset.tip = SECTION_CHIP_TIPS.done;
      x.addEventListener("click", async e => {
        e.stopPropagation();
        if (chipOff(x)) return;   // the cross stands faded on a card already in Done
        // a card with cards under it asks first (askClusterMove); the small card lists Doing alone
        // and draws no nesting, so it keeps its plain post
        await askClusterMove(b.id, "Done", async () => {
          await fetch(closeCardUrl(b.id), { method: "POST" }).catch(() => {});
          poll();
        });
      });
      const reply = h("div", "mreply cardmd");
      // the seat for the panel of what the reply under it was given, the large
      // card's own panel at this card's size. the small card shows the live
      // reply alone and carries no stepper, so this is always the live reply's
      // own batch
      const answwrap = h("div", "answwrap");
      // and the seat for the panel of what has been sent and not answered, the
      // large card's sent panel at this card's size, over the row
      const sentwrap = h("div", "sentwrap");
      // both seats are the lane an opened batch scrolls in, and wear the board's scroll fades
      armLaneBands(answwrap);
      armLaneBands(sentwrap);
      const compose = h("div", "mcompose");
      const ta = h("textarea");
      ta.rows = 1;
      composePlace(ta, composeLine(b.id));
      const send = h("button", "msend", "Send");
      compose.append(ta, send);
      // the row's own autosize, as the large card's tick does it: the words
      // heard so far stand on a layer over the plain field, out of its scroll height
      const fit = () => {
        ta.style.height = "auto";
        ta.style.height = Math.max(ta.scrollHeight, ComposeFormat.heardHeight(ta)) + "px";
      };
      // the small card's row carries the same typed formatting the big one
      // does, with the same two keys: enter sends and shift enter breaks. held,
      // as the big one's rows are: a small card wears the editor once it is shown.
      // it is measured again each time the words heard so far change, when it is
      // on show (one put away has no box to measure)
      const field = ComposeFormat.attach(ta, { held: true, newline: e => e.shiftKey,
        placeholder: () => composeLine(b.id), heard: () => { if (ta.offsetParent) fit(); } });
      cardLinkPicker(ta, () => b.id);
      // answers true once the board has the message, false when it did not
      // arrive, and null when there was nothing to send. a send pressed while
      // speech to text still has words for the row (or behind an earlier one of
      // the card that waits for its words) empties the row at once, draws the
      // message in the sent panel as it stands, and answers when the message,
      // which went when the last words were in, has had its answer
      const fire = async (late?: WordsLate): Promise<boolean | null> => {
        const to = { box: b.id, ta };
        // a send of this card that is waiting on its files goes first. the words leave the box at the
        // press all the same and stand in the sent panel, faded, as the large card's do, and go once it has gone
        if (!late && outboxAhead(b.id) && !(dictation && dictation.waits(to))){
          const held = wordsHeldTake(ta, typed => typed);
          const press = wordsHeldMessage(held, "");
          if (!press.text) return null;
          const place = sectionShown(b.id);
          const stands = miniEls[b.id];
          holdListOrder(b.id);
          const motion = stands ? armSentMotion(stands) : null;
          ta.value = ""; stands.tick();
          composeTurn(b.id, stands);
          queueFatCaret();
          const item = sentLaunch(stands, press.text, "/send?box=" + encodeURIComponent(b.id) +
            "&via=" + (press.dictated ? "mini-dictation" + sentFromQuery(press.from) : "mini"), press.dictated, { viaFrom: press.from });
          composeMark(item);   // taken back or refused, it steps the line back
          item.held = true;   // not tried until the send ahead of it has gone
          motion?.play();
          return new Promise<boolean | null>(resolve => outboxWhenClear(b.id, () => { resolve(fire({ held, words: "", place, item })); }));
        }
        const text0 = late ? "" : ComposeFormat.outgoing(ta.value);
        if (!late && !text0 && !(dictation && dictation.pending(to))) return null;
        if (!late && dictation && dictation.waits(to)){
          const held = wordsHeldTake(ta, typed => typed);
          const grey = dictation.heard(to);   // before wait, which takes the faint words
          const coming = dictation.pending(to);   // its own last words, not only an earlier send's
          const press = wordsHeldMessage(held, grey, coming);
          // the section the card stands in at the press, to tell if it was moved while the send waited
          const place = sectionShown(b.id);
          const stands = miniEls[b.id];
          holdListOrder(b.id);
          // armed while the row and its faint words still show, played once the bubble stands
          const motion = stands && /\S/.test(press.text) ? armSentMotion(stands) : null;
          return new Promise<boolean | null>(resolve => {
            let item: SentItem | undefined, came = null as string | null;
            const finish = (words: string) => { resolve(fire({ held, words, place, item })); };
            dictation.wait(to, words => { if (item || !stands) finish(words); else came = words; });
            ta.value = ""; miniEls[b.id].tick();
            composeTurn(b.id, miniEls[b.id]);   // and so does a send from the small card
            queueFatCaret();   // and its block caret is laid again, as on the large card
            if (stands){
              item = sentLaunch(stands, press.text, "/send?box=" + encodeURIComponent(b.id) +
                "&via=" + (press.dictated ? "mini-dictation" + sentFromQuery(press.from) : "mini"), press.dictated, { viaFrom: press.from });
              composeMark(item);   // no words, taken back or refused, it steps the line back
              item.held = true;   // not tried until its last words are in
              if (coming && /\S/.test(press.text)){
                item.late = true;   // its bubble says so (Transcribing, sentSign)
                dictation.sentOut(to);
              }
              motion?.play();
              if (came !== null) finish(came);
            }
          });
        }
        const said = late ? wordsHeldMessage(late.held, late.words) : null;
        const text = said ? said.text : text0;
        const own = miniEls[b.id];
        if (!text){
          // the finished message is empty: its bubble is taken away and nothing is sent
          if (late && late.item && own) sentAway(own, late.item);
          return null;
        }
        if (!own){
          // the small card left its list while the send waited for the last words (the
          // card left Doing): the message goes from the card's large card, which every
          // card on the board has
          if (late) doSend(b.id, { advance: false, late });
          return null;
        }
        const dictated = said ? said.dictated : ComposeFormat.dictated(ta);
        const from = !dictated ? -1 : said ? said.from : ComposeFormat.dictatedFrom(ta);
        send.disabled = true;
        // the message comes into the sent panel at the press, cut to its preview
        // and faded until the board has saved it, the way it does on the large
        // card, and the words leave the row with it: one that does not get
        // through stays in the panel under its mark, and the cross gives them back
        if (!late) holdListOrder(b.id);
        const motion = late ? null : armSentMotion(own);
        // via=mini says this was typed in the small card. The big card sends
        // no marker at all, so the agent can tell the two apart and the
        // server can hold a small card answer to a small card's worth of room.
        // with dictated words still in it, it is mini-dictation, which keeps
        // that room and wears the microphone
        // a card put in Done, Docked or Deferred while the send waited stays there (stay)
        const stays = !!late && sectionShown(b.id) !== late.place;
        const route = "/send?box=" + encodeURIComponent(b.id) +
          "&via=" + (dictated ? "mini-dictation" + sentFromQuery(from) : "mini") + (stays ? "&stay=1" : "");
        // a send that waited for its last words has its bubble from the press: it takes the finished words
        // in place, and is a send of its own again only when the bubble is gone
        const stood = late && late.item && sentFill(own, late.item, text, dictated, route, from);
        const sentItem = stood && late!.item ? late!.item : sentLaunch(own, text, route, dictated, { viaFrom: from });
        if (!late){
          ta.value = ""; own.tick();
          composeTurn(b.id, own, sentItem);   // and so does a send from the small card
        }
        motion?.play();
        try {
          const result = await sentTry(sentItem);
          if (result === "landed"){
            sentLanded(own, sentItem);
            poll();
            return true;
          } else sentFailed(own, sentItem, result === "refused");
        } finally { send.disabled = false; }
        return false;
      };
      send.addEventListener("click", () => { fire(); });
      // the board's own arrow keys must never see this typing; a command of the
      // page's goes on, and so does Escape, which takes the caret out as it does
      // in the large card. control+shift+enter sends, then hands the keys back to
      // the large card and moves on to the card that most recently started waiting, or does
      // just that when nothing is typed. control+enter alone is the system's, and
      // an Enter an input method takes is its own (imeKey)
      ta.addEventListener("keydown", e => {
        if (!pageChord(e) && e.key !== "Escape") e.stopPropagation();
        const now = controlShiftEnter(e);
        if (e.key === "Enter" && (!e.shiftKey || now) && !e.altKey && !bareControlEnter(e) && !imeKey(e)){
          e.preventDefault();
          const sending = fire();
          if (now && !e.repeat) sending.then(sent => {
            if (sent === false) return;
            miniHold(false);
            boardAdvance(selectedId);
          });
        }
      });
      ta.addEventListener("keyup", e => e.stopPropagation());
      ta.addEventListener("input", fit);
      // reading and typing here count for the card as they do on the large one
      readOnCompose(ta, b.id);
      watchTyping(ta, b.id);
      box.append(x, arc, dock, sun, title, answwrap, reply, sentwrap, compose);
      el = miniEls[b.id] = { box, title, reply, ta, sun, dock, arc, x, field,
                             answwrap, answ: null, answId: null,
                             sentwrap, sent: null, sentKey: "", sentItems: [],
                             tick: fit };
      list.appendChild(box);
    }
    composeShow(b.id, el);   // the large card's send, or another device's, gives this box its next line too
    // one card at a time; the rest stay built so their half-typed messages
    // survive a walk away and back
    el.box.classList.toggle("off", b.id !== miniId);
    // the editor on the small card on show, which keeps it once it has been
    // shown, as the large card's rows do (wearShownEditor)
    if (b.id === miniId){
      const wasFormatted = el.field.formatted();
      if (el.field.want(true) && !wasFormatted) el.tick();
    }
    readOnArrival(el, b, b.id === miniId && ComposeFormat.focused(el.ta));
    if (!el.title.isContentEditable && el.title.textContent !== (b.title || "")){
      el.title.textContent = b.title || "";
    }
    // The short variant is a state field, not punctuation hidden in the text.
    // a new one on the card on show turns the page as the large card's does
    // (turnBegin in card-logic.js): the sent panel rises to the head of the card
    // with the new answer under it, in one glide, or the answer is printed in
    // place when nothing was sent. it waits for a merge of the waiting bubbles,
    // as the large card's does, and a card built just now has nothing to turn from
    const shortReply = replyShort(b);
    // the sign while the card's agent writes, drawn before a page turn, as on the large card
    sentTyping(el, agentTypingOn(state, b), b);
    const answerNew = el.reply.dataset.raw !== shortReply;
    const turn = el.reply.dataset.raw !== undefined && el.reply.dataset.raw !== shortReply
      ? turnBegin(el, b) : null;
    const waits = turn === TURN_WAIT;
    if (!waits && el.reply.dataset.raw !== shortReply){
      el.reply.dataset.raw = shortReply;
      replyDraw(el, b, shortReply, true);   // the words alone: the small card draws no steps
    }
    if (!waits) replyRefsFollow(el, b, true);
    // the large card's own passes, told to answer to nobody: the small card has
    // no answer to re-snap when a panel opens or is cut back. a reading asked
    // for before this card's own last send landed may not take it away
    if (!waits) syncAnswered(el, liveAnswered(b), null);
    if (!waits && (state.fetchedAt || 0) >= (el.sendGuard || 0)){
      el.sentItems = sentFrom(b);
      syncSent(el, el.sentItems);
    } else if (!waits && answerNew){
      el.sentItems = sentUnanswered(el.sentItems || [], b);
      syncSent(el, el.sentItems);
    }
    turnGo(el, turn);
    el.box.classList.toggle("mwait", !!b.pending);
    paintSectionChips(el, b);
  }
  for (const id of Object.keys(miniEls)){
    if (!live.has(id)){
      // the small card's row is held by the formatter too, and this card's
      // handle is the one the formatter keeps for its field
      ComposeFormat.fieldOf(miniEls[id].ta)?.detach();
      // and the watches on its two panels' sizes go with it
      dropAnswered(miniEls[id], null);
      dropSent(miniEls[id]);
      miniEls[id].box.remove(); delete miniEls[id];
    }
  }
  // reorder only when the order really changed; moving nodes every poll would
  // fight a composer that is being typed into
  const order = cards.map(b => b.id).join(",");
  if (list.dataset.order !== order){
    list.dataset.order = order;
    for (const b of cards) list.appendChild(miniEls[b.id].box);
  }
  // opening the name has to come last: the reorder above moves the card's node,
  // and moving a node that holds the caret blurs it, which would commit the
  // rename the instant it opened
  if (miniEditPending && miniEls[miniEditPending] && miniEditPending === miniId){
    const id = miniEditPending;
    miniEditPending = null;
    miniEditTitle(id);
  }
}

// ---- the carousel: the workspace's other chats as a queue -----------------
// Front: chats the agent has addressed (yellow), newest first. Back: chats
// answered and waiting on the agent (green), the just-answered one last.
// cardState, queueState, awaitsYou, viewPool and poolOf are shared
// with the phone page in card-logic.js. the desktop narrows the lane's pool to
// the chosen workspace, and hands poolOf that test here
poolScope = state => { const w = curWs(state); return w ? (b => b.ws === w.id) : null; };
poolScopeKey = state => { const w = curWs(state); return w ? String(w.id) : ""; };
// the cards waiting on the reader are listed newest turn first when the board's
// waitnewest setting is "1", and oldest first otherwise (the settings page)
waitNewestFirst = () => settingsStore.getItem("waitnewest") === "1";
// the card held in its place after a send (holdListOrder) takes its real place on a click in the list
installHeldOrder(document.getElementById("tickets"), () => { if (lastState) renderCarousel(lastState); });

function carouselRow(state: BoardReading){
  const w = curWs(state);
  let pool = poolOf(state);
  pool = pool.filter(b => b.id !== selectedId);
  const you = pool.filter(b => !b.done && b.ball === "you")
    .sort((a, b) => (b.agentTs || 0) - (a.agentTs || 0));
  const wait = pool.filter(b => !b.done && b.ball !== "you")
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const done = pool.filter(b => b.done);
  return [...you, ...wait, ...done];
}

// shortAge, ticketTs (the stamp it counts from) and the list's work clock
// (syncSpinner, spinGlyph, clockText) are shared with the phone page in card-logic.js
// one section of the sheet: its own rows, its own scroll kept across a rebuild,
// and the row-glide of survivors. drawn only when its own group's signature
// changes, so a change in one section never rebuilds the others. in Doing a
// question card's row stands in a .qkid (questionNode) that holds it stepped in
// under the card it asks about, with the line (card-tokens.css); the wrapper is
// the pane's child, with the card's data-id, so the glide below moves it whole
function paintTicketPane(pane: TicketPane, pool: HostBox[], view: string){
  const shape = questionRows(pool, view);
  paintRows(pane, pool, view, view + "|" + selectedTask, shape, false, view === curView());
}
// the rows of a section or of the pinned strip, kept by card (as the phone's list keeps
// its own, paintPhonePane): a reading touches the rows that differ and leaves the rest
// where they stand, so a step through the list or an age turning over costs a row or two
// and not the whole section. a row's face (rowFace) is what a rebuild is drawn from. the
// open card's mark and each row's age are not in it: they are written in place, on every
// reading, the age the way the clock writes it (drawClock). wide is what all the rows share
// (the section, the selected task): a change in it draws every row again.
// a rise of the rows that moved is made here for a section (strip false); the strip's
// is made by glideRows, over the sections too. reveal brings a newly selected row into view
function paintRows(pane: TicketPane, pool: readonly HostBox[], view: string, wide: string,
                   shape: Map<string, { last: boolean, short: boolean }> | null, strip: boolean, reveal: boolean){
  const rows = pane.rows || (pane.rows = new Map());
  const faces = pool.map(b => rowFace(b, shape?.get(b.id)));
  const sig = wide + "|" + faces.join(",");
  // the selected card's row as it stood before this pass. select() marks it at the click
  const wasOn = !!(selectedId && rows.get(selectedId)?.row.classList.contains("on"));
  if (pane.dataset.sig !== sig){
    pane.dataset.sig = sig;
    const all = pane.wide !== wide;
    pane.wide = wide;
    // ordinary polls must not pull a manually scrolled section back to the top or
    // to the selected row
    const keepScroll = pane.scrollTop;
    const order = pool.map(b => b.id).join(",");
    // rows that are to rise or fall to a new place stand where they are drawn now, which
    // a row still gliding is not at the place it is moving to
    const oldPos: Record<string, number> = {};
    const shifted = !strip && !!rows.size && pane.order !== order;
    if (shifted) for (const prev of pane.children) if (prev.dataset && prev.dataset.id) oldPos[prev.dataset.id] = prev.getBoundingClientRect().top;
    pane.order = order;
    let moved = false;
    const here = new Set(pool.map(b => b.id));
    for (const [id, part] of rows){
      if (here.has(id)) continue;
      part.node.remove();
      rows.delete(id);
      moved = true;
    }
    if (pool.length && pane.none){ pane.none.remove(); pane.none = null; moved = true; }
    for (const [i, b] of pool.entries()){
      const part = rows.get(b.id);
      if (part && !all && part.face === faces[i]) continue;
      const kid = shape?.get(b.id) || null;
      const ages: PaneAge[] = [];
      const r = strip && !kid ? ticketRow(b, ages, true) : ticketRow(b, ages, !!kid?.short, false);
      const old = part?.node;
      // the same tickets in the same order while rows are still gliding, which is
      // how the board's reading of a move lands: a gliding row is kept and only its
      // face is written anew. a row taken out and put back mid-glide starts over
      // from where the page last drew it, which trails the screen by as long as the
      // redraw has run, and the ticket dropped back down before it rose again
      if (old && rowGlides.get(old)?.playState === "running" && old.classList.contains("qkid") === !!kid &&
          (!kid || old.classList.contains("qlast") === kid.last)){
        const face = kid ? old.firstElementChild as HTMLElement : old;
        face.className = r.className;
        face.textContent = "";
        for (const piece of [...r.children]) face.appendChild(piece);
        rows.set(b.id, { node: old, row: face, face: faces[i], age: ages[0] || null });
        continue;
      }
      const node = questionNode(r, kid);
      if (old){ pane.replaceChild(node, old); moved = true; }
      rows.set(b.id, { node, row: r, face: faces[i], age: ages[0] || null });
    }
    // the rows in the order of the list, moving only those out of line
    let at = pane.firstElementChild as HTMLElement | null;
    for (const b of pool){
      const node = rows.get(b.id)!.node;
      if (at && node === at) at = at.nextElementSibling as HTMLElement | null;
      else if (at && node === at.nextElementSibling) at = node.nextElementSibling as HTMLElement | null;
      else { pane.insertBefore(node, at); moved = true; }
    }
    if (!pool.length && !strip && !pane.none){
      pane.none = h("div", "tempty", view === "done" ? "no done chats yet" : view === "docked" ? "no docked chats yet" : view === "deferred" ? "no deferred chats yet" : "no open chats here");
      pane.appendChild(pane.none);
      moved = true;
    }
    if (moved && pane.scrollTop !== keepScroll) pane.scrollTop = keepScroll;   // a rebuild must not throw away where the reader had scrolled
    // surviving rows glide to their new spots, the 220ms rise of the sister
    // board, instead of teleporting on every re-sort (glideFrom, card-logic.js, as
    // the phone's list and the pinned strip glide: every new place read after one
    // layout, each move played by the row's own animation of its translate, which
    // leaves the transform to the selected row's lift: moving the transform took
    // the lift away and dropped the row a pixel as it set off)
    if (shifted) glideFrom(pane.children as HTMLCollectionOf<HTMLElement>, oldPos);
  }
  // the open card's mark moves from the row that wore it to its own
  const target = selectedId ? rows.get(selectedId) : undefined;
  if (pane.on && pane.on !== selectedId) rows.get(pane.on)?.row.classList.remove("on");
  if (target && !target.row.classList.contains("on")) target.row.classList.add("on");
  pane.on = target ? selectedId : null;
  // each row's age as drawn, which a reading that brings only the clock moves
  // on in place too (drawClock); a working row shows its work clock instead
  const ages: PaneAge[] = [];
  for (const b of pool){
    const age = rows.get(b.id)!.age;
    if (!age) continue;
    const text = shortAge(ticketTs(b));
    if (age.text !== text){ age.text = text; age.span.textContent = text; }
    ages.push(age);
  }
  pane.ages = ages;
  // reveal a newly selected row only in the section on show, never in an
  // offscreen one, so the well is never scrolled to a card nobody can see
  if (target && !wasOn && reveal) target.row.scrollIntoView({ block: "nearest" });
}
// what a row draws apart from the open card's mark and its age, which are written in
// place (paintRows): the state its colour is drawn from, which the board can move (a due
// card turning green, a note) with no flag above changing; the marker, so a mark or a clear
// draws the row; a settled card, drawn in its warm white; and a question card's step-in, and
// whether it is the last under its card. the agent's name is not drawn on a ticket, so it is not here
function rowFace(b: HostBox, kid?: { last: boolean, short?: boolean } | null){
  const s = queueState(b);
  return b.id + b.ball + (b.writing ? "w" : "") + (b.bg ? "g" : "") + (b.done ? "d" : "") + b.pending + s +
         ((seenReplies[b.id] || 0) >= (b.replies || 0) ? "r" : "") + (b.task || "") + b.title +
         (testReady(b) ? "T" : "") + (settledShown(b) ? "S" : "") + ((b.greenPaused || 0) > 0 ? "P" : "") +
         (b.standIn || "") +   // a card the board has not made yet: its ring, or its red arrow
         (kid ? (kid.last ? "K" : "k") + (kid.short ? "s" : "") : "");
}
// the light that crosses a working row crosses it once, when its card turns green while the
// list is on screen: the row takes the class "sweep" only if the card was not green at the
// list's last draw (greenBefore, set by renderCarousel after each draw from every project's
// cards). the list's first draw, so a page load, a card green already, a row drawn again as its
// age turns and a project switched give none. a row kept as it was keeps its class until the
// light has crossed (below renderCarousel)
let greenBefore: Set<string> | null = null;   // the cards green at the list's last draw; null before its first
function sweepsNow(b: HostBox){ return greenBefore !== null && !greenBefore.has(b.id); }
// a paused ticket's green fades out as its card pauses, and fades back as the work carries on, once each, by the
// same rule as the light: only for a card seen green on the list's last draw, so the first draw, a card green
// or paused already and a project switched give none. the row takes the class "pausing" or "waking" at its
// draw and loses it when the fades have run (pauseRowMotion, card-logic.js)
let pausedBefore: Set<string> | null = null;   // the cards paused at the list's last draw; null before its first
function pauseMotionNow(b: HostBox, paused: boolean){
  if (greenBefore === null || pausedBefore === null) return "";
  if (paused) return greenBefore.has(b.id) && !pausedBefore.has(b.id) ? "pausing" : "";
  return pausedBefore.has(b.id) ? "waking" : "";
}
// one ticket's row: its fill from the card's state, its title, its time (or the
// work clock while the card works); no agent's name is drawn on a ticket. a ticket is a full row,
// except the pinned strip's short, pinned row (short) and a question card under its card that does not
// wait on the reader (short, not pinned); a settled card is a full row like any other. ages is where the
// time is kept for drawClock
function ticketRow(b: HostBox, ages: PaneAge[], short = false, pinned = short){
  const s = queueState(b);   // working covers claimed and a worker's job behind it
  const settled = settledShown(b);
  // quirks kept: a claimed done row still pulses, and an untouched row
  // falls in with yours or queued by where the ball sits
  const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
  const read = seenReplies[b.id] || 0;
  const isYours = s === "yours" || (s === "new" && b.ball === "you");
  const isMatch = selectedTask && b.task === selectedTask;
  const isTest = testReady(b);
  const paused = busy && (b.greenPaused || 0) > 0;   // a paused ticket (ticketPaused) is a working one in every rule, and rests in its look
  const r = h("div", "trow" + (b.id === selectedId ? " on" : "") + (busy ? " working" + (paused ? " paused" : sweepsNow(b) ? " sweep" : "") : "") +
              ((s === "yours" || settled) && read >= (b.replies || 0) ? " seen" : "") +
              (isYours ? " yours" : "") +
              (s === "queued" || (s === "new" && b.ball !== "you") ? " queuedc" : "") +
              (settled ? " settled" : "") +
              (s === "done" && !busy ? " donec" : "") +
              (isMatch ? " match" : "") +
              (isTest ? " testc" : "") + (b.standIn === "pending" ? " pendc" : b.standIn === "failed" ? " failc" : "") +
              (short ? " short" : "") + (pinned ? " pinned" : ""));
  const motion = busy ? pauseMotionNow(b, paused) : "";
  if (motion) pauseRowMotion(r, motion as "pausing" | "waking");
  const inner = h("div", "trowin");
  const omni = appendOmniRowArt(r, inner, b);
  const ttl = h("div", "ttl", b.title);
  inner.appendChild(ttl);
  const meta = h("div", "tmeta");
  const ageText = busy ? null : b.standIn ? "" : shortAge(ticketTs(b));
  const ageSpan = h("span", "tage");
  clockText(ageSpan, busy ? spinGlyph(b.id, b) : ageText!);
  meta.appendChild(ageSpan);
  if (!busy && !b.standIn) ages.push({ span: ageSpan, id: b.id, text: ageText! });
  // a card the board has not made yet wears the bubble's ring, or its red arrow once it did not get through
  if (b.standIn) standMark(meta, b.standIn === "pending" ? "ring" : "fail");
  inner.appendChild(meta);
  r.appendChild(inner);
  r.appendChild(h("i", "pinmark"));   // the pin, in the paper left of the ticket (card-tokens.css)
  r.dataset.id = b.id;
  // a click on the folded corner unfolds the ticket and leaves the selection
  // where it is; anywhere else on the row opens the card. the fold is read
  // off the row, since a row kept below may have taken a new face
  r.addEventListener("click", e => {
    if (r.classList.contains("testc") && onFold(r, e)) unfoldTicket(b.id);
    else if ((e.target as Element | null)?.closest?.(".answretry")) macCreateAgain(b.id);
    else select(b.id);
  });
  return r;
}
function renderCarousel(state: BoardReading){
  const intent = enterAgain, heldView = intent && enterViewKey(intent.id);
  const followed = syncSentView(state);
  if (followed && intent?.id === followed && intent.active && intent.view === heldView)
    intent.view = enterViewKey(intent.id);
  const sheet = document.getElementById("tiksheet");
  const chips = document.getElementById("chips")!;
  const w = curWs(state);
  paintViewTabs();
  // every section is drawn, so the middle group is really there to be passed on a
  // two-section jump; each is its own group's pool
  if (sheet && !pinStripHeld()){
    // the pinned strip over the sections, then the sections without the cards it holds;
    // a card that goes to the strip or comes back glides to its new place
    const glide = paintPinStrip(state);
    for (const name of TICKET_VIEWS){
      if (tikShownOnly && name !== curView()) continue;   // a close's own draw (closeCardNow)
      const pane = sheet.querySelector<TicketPane>('.tikpane[data-view="' + name + '"]');
      if (!pane) continue;
      const all = viewPoolFor(state, name), rest = unpinnedPool(all);
      paintTicketPane(pane, rest, name);
      // a section whose every card is pinned has nothing to say it is empty
      pane.classList.toggle("allpinned", all.length > 0 && !rest.length);
    }
    if (glide) glideRows(glide);
    // place the sheet at the current section with no motion on a poll, the first
    // render or a project change; a tab press owns its own travel below
    if (tikTravelIntent == null && tikShownView !== curView()) moveTicketSheet(curView(), false);
  }
  const pool = viewPoolFor(state, curView());
  // chips spring up above the panel: green while its agent works, yellow
  // while the ticket awaits input; click jumps there
  // quirk kept: the claim and the ball alone gate a chip; bg does not open
  // one, but it turns an open chip green: work in flight outranks the ball
  // gate kept: the live claim (writing, not bg) and the ball alone open a chip,
  // a distinction the collapsed state can't draw. the color, though, is the one
  // state: green while working (a claim or a live bg job), else yellow
  const need = pool.filter(b => cardState(b) !== "done" && (b.writing || b.ball === "you"));
  const chipColor: (b: HostBox) => string = b => queueState(b) === "working" ? "g" : "y";
  const csig = need.map(b => b.id + chipColor(b)).join(",");
  if (chips.dataset.sig !== csig){
    chips.dataset.sig = csig;
    chips.textContent = "";
    const MAXCHIPS = 8;
    for (const b of need.slice(0, MAXCHIPS)){
      const c = h("span", "chip " + chipColor(b));
      c.title = b.title!;
      c.addEventListener("click", () => select(b.id));
      chips.appendChild(c);
    }
    if (need.length > MAXCHIPS){
      const rest = need.slice(MAXCHIPS);
      const c = h("span", "chip more", "+" + rest.length);
      c.title = rest.map(b => b.title).join("\n");
      c.addEventListener("click", () => select(rest[0].id));
      chips.appendChild(c);
    }
  }
  fitTicketList();
  syncSpinner();
  greenBefore = new Set(state.boxes.filter(b => ticketGreen(b)).map(b => b.id));
  pausedBefore = new Set(state.boxes.filter(b => ticketPaused(b)).map(b => b.id));
  binCanFollow();
}
// a row's light, once it has crossed, takes its class with it: a browser plays the light again on a row
// moved in the list or shown again after it was hidden, and a working row is kept as long as its face holds
document.addEventListener("animationend", e => {
  if (e.animationName === "ticket-working-shimmer") (e.target as Element).closest(".trow.sweep")?.classList.remove("sweep");
});

// ---- the pinned strip -----------------------------------------------------------
// the cards the reader pinned (pinnedStrip, card-logic.js), one short row each in the
// order they were pinned, in #tikpins over the sections, with the question cards that hang
// under a pinned card stepped in under it, joined to it by the line, as they stand in Doing
// (questionNode). drawn again only when what its rows show changes. when the cards in it are
// not the ones it held, the places the rows stood in (the strip's and the section on show's)
// are returned, for glideRows to move the rows that stay on the page from them to where they
// now stand
function paintPinStrip(state: BoardReading){
  const strip = document.getElementById("tikpins") as TicketPane | null;
  const list = document.getElementById("tiklist");
  if (!strip || !list) return null;
  const { cards: pool, shape } = pinnedStrip(state);
  const ids = pool.map(b => b.id).join(",");
  const moved = strip.dataset.ids !== ids;
  const was = moved ? rowTops() : null;
  strip.dataset.ids = ids;
  const drawn = strip.dataset.sig;
  paintRows(strip, pool, "pins", "pins|" + selectedTask, shape, true, false);
  strip.classList.toggle("on", pool.length > 0);
  list.classList.toggle("pins", pool.length > 0);
  if (strip.dataset.sig !== drawn) watchPinStrip(strip);
  return was;
}
// the strip is .fits while its rows all stand inside it, and then clips only past the open row's
// shade (index.html): scrolling, it clips at its edge, 12px under its last row or less where its cap
// cuts into that air, so the open last row's shade, 24px deep, ended there in a straight line. the
// box is the same either way. it is read when the strip or a row in it changes size, each row
// watched from when it is drawn, so it is read after layout and lays nothing out. a row gliding in
// (glideRows, card-logic.js) slides up from where it stood in the list, under the strip's edge, so
// while one glides the strip clips at its edge as before and is read again when the glide ends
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
// ---- the garbage can ----------------------------------------------------------
// a small can fades in just left of the ticket the pointer is over, or over the
// paper beside it, and fades out when the pointer leaves. a click deletes that
// card at once, with no menu and no question: it goes to the Bin (POST /bin in
// server.py), kept there 30 days, and the settings page's Bin brings it back.
// two cans take turns, so going to another ticket fades one out where it was
// while the other fades in beside the new one. there is no key for it yet
const BIN_CAN_GAP = 8;         // paper between the can and the ticket's left edge
const BIN_CAN_REACH = 12;      // how far left of the can the pointer still counts as beside the ticket
const BIN_CAN_REST_MS = 400;   // the rows glide up after a delete: no can until the pointer moves after this
const BIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M3.5 6.5h17"/><path d="M9 6.5V4h6v2.5"/><path d="M6 6.5l1.1 14h9.8l1.1-14"/><path d="M10 10.5v6M14 10.5v6"/></svg>';
const binCans: HTMLButtonElement[] = [];
let binCanShown: { can: HTMLButtonElement; id: string } | null = null;      // { can, id }: the can beside a ticket now
let binCanPointer: { x: number; y: number } | null = null;    // { x, y }: where the pointer last was, in the window
let binCanRestUntil = 0;
// cards this page has deleted, kept off every reading until one asked after the
// board's answer no longer has them: id -> when the board answered, 0 while out
const binGone = new Map<string, number>();

function binCanMake(){
  const host = document.getElementById("tickets")!;
  for (let i = 0; i < 2; i++){
    const can = h("button", "bincan");
    can.type = "button";
    can.tabIndex = -1;
    can.setAttribute("aria-label", "Delete card");
    can.dataset.tip = "Delete Card";
    can.innerHTML = BIN_ICON;
    can.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      if (can.classList.contains("on") && can.dataset.id) binCard(can.dataset.id);
    });
    host.appendChild(can);
    binCans.push(can);
  }
}

// the ticket the pointer at x, y is over or beside, in the section on show. none
// while the sheet travels: a can placed by a row still sliding in would stay
// behind on the ticket once the row came to rest
function binCanRow(x: number, y: number){
  if (!FOCUS || !lastState || Date.now() < binCanRestUntil || tikTravelIntent != null || tikSheetAnim) return null;
  if (document.body.matches(".editmode, .choosing, .setopen")) return null;
  // only the Done section has a can: a card is marked done, then deleted from there
  if (curView() !== "done") return null;
  const pane = document.querySelector('#tiksheet .tikpane[data-view="' + curView() + '"]');
  if (!pane) return null;
  const clip = pane.getBoundingClientRect();
  const size = binCans[0] ? binCans[0].offsetWidth : 24;
  for (const row of pane.querySelectorAll(":scope > .trow")){
    const r = row.getBoundingClientRect();
    const mid = (r.top + r.bottom) / 2;
    if (mid < clip.top || mid > clip.bottom) continue;   // scrolled out under the fade
    if (y < r.top - 3 || y > r.bottom + 3) continue;
    if (x >= r.left - BIN_CAN_GAP - size - BIN_CAN_REACH && x <= r.right) return row;
  }
  return null;
}

function binCanShow(row: Element | null){
  const id = row ? row.dataset.id : null;
  if (binCanShown && binCanShown.id === id){ binCanPlace(binCanShown.can, row!); return; }
  const was = binCanShown;
  if (was) was.can.classList.remove("on");
  binCanShown = null;
  if (!row) return;
  if (!binCans.length) binCanMake();
  const can = was ? binCans[(binCans.indexOf(was.can) + 1) % binCans.length] : binCans[0];
  // a can still fading out elsewhere is put in its new place unseen first
  can.style.transition = "none";
  can.classList.remove("on");
  binCanPlace(can, row);
  void can.offsetWidth;
  can.style.transition = "";
  can.dataset.id = id!;
  can.classList.add("on");
  binCanShown = { can, id } as { can: HTMLButtonElement; id: string };
}

function binCanPlace(can: HTMLElement, row: Element){
  const hr = can.parentElement!.getBoundingClientRect(), r = row.getBoundingClientRect();
  const size = can.offsetWidth;
  can.style.left = (r.left - hr.left - BIN_CAN_GAP - size) + "px";
  can.style.top = (r.top - hr.top + (r.height - size) / 2) + "px";
}

// the pointer, a scroll of the list or a redraw: the can follows the ticket
function binCanFollow(){
  binCanShow(binCanPointer ? binCanRow(binCanPointer.x, binCanPointer.y) : null);
}
if (FOCUS){
  addEventListener("pointermove", e => {
    if (e.pointerType === "touch") return;
    binCanPointer = { x: e.clientX, y: e.clientY };
    binCanFollow();
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { binCanPointer = null; binCanFollow(); });
  addEventListener("blur", () => { binCanPointer = null; binCanFollow(); });
  document.getElementById("tiksheet")?.addEventListener("scroll", binCanFollow, { capture: true, passive: true });
}

// ---- pinning a ticket ---------------------------------------------------------------
// two ways: the pin that shows on a ticket's left as the pointer comes over it (a press
// on it pins, and on a pinned row unpins), and a right click on a ticket, which offers
// Pin or Unpin in a small menu at the pointer. a card in Done cannot be pinned, so its rows show no pin and offer nothing.
// the pin stands in the paper left of the ticket, centred on it (the row's .pinmark,
// card-tokens.css), and the list is listening for the pointer where its drawing is (pinZone,
// card-logic.js); the click is taken before the row's own, which would open the card
const pinMenuEl = document.getElementById("pinmenu");
let pinMenuId: string | null = null;
function shutPinMenu(){
  if (!pinMenuEl || pinMenuId == null) return;
  pinMenuId = null;
  pinMenuEl.classList.remove("on");
  pinMenuEl.textContent = "";
}
function openPinMenu(id: string, x: number, y: number){
  if (!pinMenuEl) return;
  shutPinMenu();
  const on = pinShown(id);
  const item = h("button", "pinrow");
  item.type = "button";
  item.setAttribute("role", "menuitem");
  item.innerHTML = (on ? PIN_OFF_ICON : PIN_ICON) + "<span>" + (on ? "Unpin" : "Pin") + "</span>";
  item.addEventListener("click", () => { shutPinMenu(); setPin(id, !on); });
  pinMenuEl.appendChild(item);
  pinMenuEl.classList.add("on");
  pinMenuId = id;
  const r = pinMenuEl.getBoundingClientRect();
  pinMenuEl.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + "px";
  pinMenuEl.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + "px";
}
// the row under an event in the list, when it may be pinned: any ticket but one in Done
function pinRowOf(target: EventTarget | null){
  const row = (target as Element | null)?.closest?.<HTMLElement>("#tiklist .trow");
  return row && row.dataset.id && !row.classList.contains("donec") ? row : null;
}
if (FOCUS){
  const list = document.getElementById("tiklist");
  let hot: Element | null = null;
  const heat = (row: Element | null) => {
    if (row === hot) return;
    hot?.classList.remove("pinhot");
    hot = row;
    hot?.classList.add("pinhot");
  };
  list?.addEventListener("pointermove", e => {
    if (e.pointerType === "touch") return;
    const row = pinRowOf(e.target);
    heat(row && pinZone(row, e.clientX, e.clientY) ? row : null);
  }, { passive: true });
  list?.addEventListener("pointerleave", () => heat(null));
  list?.addEventListener("click", e => {
    const row = pinRowOf(e.target);
    if (!row || e.button !== 0) return;
    if (!pinZone(row, e.clientX, e.clientY)){
      // the paper between the pin and the ticket opens nothing
      if ((e.target as Element).closest?.(".pinmark")){ e.stopPropagation(); e.preventDefault(); }
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    togglePin(row.dataset.id!);
  }, true);
  list?.addEventListener("contextmenu", e => {
    const row = pinRowOf(e.target);
    if (!row || document.body.matches(".editmode, .choosing, .setopen")) return;
    e.preventDefault();
    openPinMenu(row.dataset.id!, e.clientX, e.clientY);
  });
  // Escape shuts the menu wherever the keys are; a press anywhere else shuts it, and so do
  // the list's own scroll and the window moving under it
  addEventListener("keydown", e => {
    if (e.key !== "Escape" || pinMenuId == null) return;
    e.preventDefault(); e.stopPropagation();
    shutPinMenu();
  }, true);
  addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
    if (pinMenuId == null || e.target.closest?.("#pinmenu")) return;
    shutPinMenu();
  }, true);
  document.getElementById("tiksheet")?.addEventListener("scroll", shutPinMenu, { capture: true, passive: true });
  addEventListener("resize", shutPinMenu);
  addEventListener("blur", shutPinMenu);
}

// ---- dragging a pinned ticket ---------------------------------------------------------
// a press on a pinned ticket of the strip that moves PIN_SORT_SLOP takes the ticket up (pinSortBegin,
// card-logic.js, which keeps the drag): it follows the pointer up and down the strip, the tickets it
// passes step aside, and letting go puts it in the place it is over (movePin), kept by the board, so the
// phone shows the same order. Until the press has moved that far it is a click as ever, which opens the
// card, and the pin's own press (pinZone) still unpins. The click that ends a drag opens nothing. Escape
// puts the ticket back
if (FOCUS){
  const strip = document.getElementById("tikpins");
  let press: { row: HTMLElement; x: number; y: number } | null = null;
  let taken = false;   // a drag just ended: the click it makes is not a press on a ticket
  // a drag whose row was drawn anew under the pointer makes no click: the next press anywhere starts clean
  addEventListener("pointerdown", () => { taken = false; }, true);
  strip?.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
    press = null;
    taken = false;
    if (e.button !== 0 || e.pointerType === "touch" || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    if (document.body.matches(".editmode, .choosing, .setopen") || pinSort) return;
    const row = pinSortRow(e.target);
    if (!row || pinZone(row, e.clientX, e.clientY) || e.target.closest?.("input, textarea, button, a, [contenteditable]")) return;
    press = { row, x: e.clientX, y: e.clientY };
  });
  addEventListener("pointermove", e => {
    if (pinSort){ pinSortMove(e.clientY); return; }
    if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) < PIN_SORT_SLOP) return;
    const p = press;
    press = null;
    if (!p.row.isConnected || !pinSortBegin(p.row, p.y)) return;
    taken = true;
    getSelection()?.removeAllRanges();
    pinSortMove(e.clientY);
  });
  addEventListener("pointerup", () => { press = null; pinSortEnd(true); });
  for (const type of ["pointercancel", "blur"]) addEventListener(type, () => { press = null; pinSortEnd(false); });
  addEventListener("keydown", e => {
    if (e.key !== "Escape" || !pinSort) return;
    e.preventDefault(); e.stopPropagation();
    pinSortEnd(false);
  }, true);
  addEventListener("selectstart", e => { if (pinSort) e.preventDefault(); });
  addEventListener("click", e => {
    if (!taken) return;
    taken = false;
    e.preventDefault(); e.stopPropagation();
  }, true);
}

// one card to the Bin: gone from the list at once, and when it was the card on
// screen, the next card in its section shows, as when a card is moved to
// another section. a delete the board refuses puts the card back
async function binCard(id: string){
  const { order, section } = cardDeparture(lastState, id);
  binGone.set(id, 0);
  binCanRestUntil = Date.now() + BIN_CAN_REST_MS;
  binCanPointer = null;
  binCanFollow();
  selectNextCard(id, order, section);
  if (lastState){
    lastState.boxes = lastState.boxes.filter(b => b.id !== id);
    try { apply(lastState); }
    catch (err){ if (typeof reportProblem === "function") reportProblem("render", err); }
  }
  let ok = false;
  try { ok = (await fetch("/bin?box=" + encodeURIComponent(id), { method: "POST" })).ok; } catch (err) {}
  if (ok) binGone.set(id, Date.now());
  else binGone.delete(id);
  poll();
}

// a reading asked before the board answered a delete may still carry the card
function binHide(state: BoardReading){
  if (!binGone.size || !Array.isArray(state.boxes)) return;
  for (const [id, answered] of binGone)
    if (answered && state.fetchedAt! >= answered && !state.boxes.some(b => b.id === id)) binGone.delete(id);
  state.boxes = state.boxes.filter(b => !binGone.has(b.id));
}

function ord(n: number){ return n + ({1:"st",2:"nd",3:"rd"}[n % 10 > 3 || [11,12,13].includes(n % 100) ? 0 : n % 10] || "th"); }

// ---- the reply chime ---------------------------------------------------------
// One soft two-note bell when a card turns to the reader's turn. The board's
// readings show that as a card's turnTs moving, the same event a phone is told
// about, so no card already waiting at load counts. The first reply rings at
// once and any reply in the next two minutes is silent, so a burst gives one
// chime. While this window is in front a reply on the project on screen is
// silent too, since it is in view; every other project rings, and with the
// window behind or hidden every project does. Chrome plays sound only after a
// click or key press, and a chime that cannot play is dropped, never held for
// later. The speaker on the bar mutes it. The choice is one of the board's
// settings, kept in settings.json like the outline's width.
//
// A sound the person asked for on a card (alertRings, card-logic.js) rings in place
// of the chime for its reading: whatever window is in front and whichever project
// is on screen, since they asked for it, and through the same speaker, the same
// audio and the same output level. It counts as a ring for the two minutes after
// the chime's, and the newest one a window of this browser played is kept
// (ALERT_LAST_KEY) so two windows never both play it
const CHIME_MUTED_KEY = "chimemuted";
const CHIME_LAST_KEY = "chimelast";   // when a window of this browser last rang, so two windows do not both ring
const ALERT_LAST_KEY = "alertlast";   // the newest sound's time a window of this browser played, in the board's seconds
const ALERT_WAIT_MS = 2000;           // how long a sound waits for the audio to wake, as the dictation cues do
const CHIME_GAP_MS = 2 * 60 * 1000;
const CHIME_VOLUME = 0.6;
let chimeCtx: AudioContext | null = null;
let chimeRang = 0;
let chimeTurns = new Map<string, number>();   // card id -> the newest turnTs read for it
let chimeClock = 0;           // the board's clock at the newest reading
let chimeFirst = true;        // the first reading only sets the baseline
const alertSeen: AlertSeen = { first: true, at: new Map(), clock: 0 };   // what alertRings has read

// the chosen sound: C5 then G5, pure sine, a soft 45 ms start, 0.91 s in all
function chimeBellRoundA(ctx: BaseAudioContext, when: number, volume: number) {
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  const gap = 0.23, len = 0.66;
  [[523.25, 0], [783.99, gap]].forEach(function (n) {
    const start = when + n[1];
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = n[0];
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.24, start + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, start + len);
    g.gain.linearRampToValueAtTime(0, start + len + 0.02);
    osc.connect(g); g.connect(out);
    osc.start(start); osc.stop(start + len + 0.03);
  });
  return gap + len + 0.02;
}

function chimeMuted(){ return settingsStore.getItem(CHIME_MUTED_KEY) === "1"; }
// the speaker as the store has it: read again on every reading, so a window that
// did not take the click shows the new state within a second
function chimeShowSpeaker(){
  const btn = document.getElementById("chimebtn")!;
  const on = String(!chimeMuted());
  if (btn.getAttribute("aria-pressed") === on) return;
  btn.setAttribute("aria-pressed", on);
  btn.dataset.tip = on === "true" ? "Mute Chime" : "Unmute Chime";
}
document.getElementById("chimebtn")!.addEventListener("click", () => {
  if (chimeMuted()) settingsStore.removeItem(CHIME_MUTED_KEY);
  else settingsStore.setItem(CHIME_MUTED_KEY, "1");
  chimeShowSpeaker();
});
chimeShowSpeaker();

function chimeEnsure(){
  try {
    const AC = window.AudioContext;
    if (!chimeCtx && AC) chimeCtx = new AC();
    if (chimeCtx && chimeCtx.state !== "running") Promise.resolve(chimeCtx.resume()).catch(() => {});
  } catch (err) {}
}
for (const type of ["pointerdown", "click", "keydown"])
  addEventListener(type, () => { if (!chimeCtx || chimeCtx.state !== "running") chimeEnsure(); }, true);

function chimeRing(){
  const t = Date.now();
  let last = chimeRang;
  try { last = Math.max(last, Number(localStorage.getItem(CHIME_LAST_KEY)) || 0); } catch (err) {}
  if (last <= t && t - last < CHIME_GAP_MS) return;
  chimeEnsure();
  if (!chimeCtx || chimeCtx.state !== "running") return;
  try { chimeBellRoundA(chimeCtx, chimeCtx.currentTime + 0.03, CHIME_VOLUME); } catch (err) { return; }
  chimeRang = t;
  try { localStorage.setItem(CHIME_LAST_KEY, String(t)); } catch (err) {}
}

// a sound the person asked for plays at once, or as soon as the audio wakes if that
// comes within 2 s, and is dropped otherwise, as the chime is
function alertPlay(level: AlertLevel){
  chimeEnsure();
  const ctx = chimeCtx;
  if (!ctx) return;
  const go = () => { try { alertSound(ctx, ctx.currentTime + 0.03, level); } catch (err) {} };
  if (ctx.state === "running"){ go(); return; }
  const asked = Date.now();
  try {
    Promise.resolve(ctx.resume()).then(() => {
      if (ctx.state === "running" && Date.now() - asked < ALERT_WAIT_MS) go();
    }).catch(() => {});
  } catch (err) {}
}

// the sounds a reading rang: the loudest plays, unless a window of this browser has
// already played one as new as the newest
function alertRing(rings: { level: AlertLevel; at: number }[]){
  const at = Math.max(...rings.map(r => r.at)), level = alertLoudest(rings);
  let last = 0;
  try { last = Number(localStorage.getItem(ALERT_LAST_KEY)) || 0; } catch (err) {}
  if (!level || at <= last) return;
  try { localStorage.setItem(ALERT_LAST_KEY, String(at)); } catch (err) {}
  chimeRang = Date.now();
  try { localStorage.setItem(CHIME_LAST_KEY, String(chimeRang)); } catch (err) {}
  alertPlay(level);
}

// whether any of these replies is one to ring for
function chimeWanted(turned: BoardBox[]){
  const front = document.visibilityState === "visible" && document.hasFocus();
  const phone = window.macPhoneHost?.current();
  const shown = phone ? (phone.home ? null : phone.project) :
    (homeOpen || activeProject === DRAFT ? null : activeProject);
  return turned.some(b => !front || (b.project || "facilitator") !== shown);
}

// every reading goes through here. A card seen before turned when its turnTs
// rose; a card new to the page turned when its turnTs is later than the board's
// clock at the reading before. The newest value is kept, so a reading that
// arrives late with older numbers changes nothing. A reading in which a sound the
// person asked for rang plays that sound and not the chime
function chimeWatch(state: BoardReading){
  chimeShowSpeaker();
  const rings = alertRings(state.boxes, state.now, alertSeen);
  const turned: BoardBox[] = [], next = new Map<string, number>();
  for (const b of state.boxes || []){
    const ts = Number(b.turnTs) || 0, was = chimeTurns.get(b.id);
    if (!chimeFirst && ts > (was === undefined ? (chimeClock || Infinity) : was)) turned.push(b);
    next.set(b.id, Math.max(ts, was || 0));
  }
  chimeTurns = next;
  chimeClock = Math.max(chimeClock, Number(state.now) || 0);
  chimeFirst = false;
  if (rings.length){
    if (!chimeMuted()) alertRing(rings);
    return;
  }
  if (turned.length && !chimeMuted() && chimeWanted(turned)) chimeRing();
}

// The caret installs this callback below. If a data update actually moves or
// restyles the focused editor, hand that change to the same event-driven queue.
function focusedCaretContext(){
  const active: PageElement & { type?: string } | null = document.activeElement;
  if (!active || active === document.body) return null;
  const field = active.tagName === "TEXTAREA" ||
    (active.tagName === "INPUT" && (active.type === "text" || active.type === "search"));
  const editor = (field || active.isContentEditable) ? active : active.closest("[contenteditable]");
  if (!editor) return null;
  const r = editor.getBoundingClientRect(), cs = getComputedStyle(editor);
  return { editor, left: r.left, top: r.top, width: r.width, height: r.height,
    font: cs.font + "|" + cs.letterSpacing + "|" + cs.wordSpacing };
}
let queueFatCaret = () => {};

// the startup curtain (#loading, the phone's globe) comes down once the board can
// be used: the first reading drawn (poll), the card on show wearing its typing
// editor when the formatting is on (ComposeFormat.settled), and a frame painted
// with the page free to answer a click. then it fades as the phone's does and is
// gone for good. no clock takes it down, the phone's rule: a reading that fails
// while it is up stops the globe and reddens it, and the next one that gets
// through turns it again. on the first run the intro takes it down instead
// (introBegin below), and the onboarding's way out puts it up once more
const curtain = document.getElementById("loading")!;
const CURTAIN_FADE_MS = 260;
let curtainDown = !curtain;   // lifting or gone: it never comes back
// the squid in the bar turns once as the board shows (squidSpin, card-logic.js): as the
// curtain goes, or on the first reading drawn where there is no curtain
function curtainDrawn(){
  if (curtainDown){ if (!curtain) squidSpin(); return; }
  if (introRun.on){ introRun.drawn = true; return; }
  curtainDown = true;
  curtain.classList.remove("down");
  ComposeFormat.settled().then(() => requestAnimationFrame(() => setTimeout(() => {
    curtain.style.pointerEvents = "none";   // the fade must not eat the first click
    curtain.style.opacity = "0";
    setTimeout(() => { curtain.remove(); squidSpin(); }, CURTAIN_FADE_MS);
  }, 0)));
}
function curtainTrouble(){
  if (curtain && curtain.isConnected && curtain.style.opacity !== "0") curtain.classList.add("down");
}

// ---- the first run's intro, and the onboarding's way out
// a page that loads with the onboarding to show (BOARD_ONBOARDING, a board
// nobody's first run has been on yet) opens on the startup globe alone for
// INTRO_GLOBE_MS from its first paint, then crosses to the onboarding's first
// card: the globe fades out over INTRO_FADE_MS and the whole card fades in
// over the same length, starting INTRO_OVERLAP of the way into the globe's
// fade, both on the board's --gentle. the curtain stands over the frame the
// while (#loading.intro in the sheet), and the two fades are the browser's own
// animations set on the page's clock, so a busy page cannot hold them back. a
// card not yet drawn by then holds the globe until it is, the curtain's own
// rule. the startup sound starts as the cross fade begins, once on a board
// (introSound). at the onboarding's end the globe comes over its last card on
// the onboarding's own .18s ease, home opens under it, and after
// LEAVE_GLOBE_MS it fades into home over LEAVE_FADE_MS on --gentle
// (leaveOnboarding). the numbers are the first-run mock's, as settled
// (mock-first-run-intro-20261023.html)
const INTRO_GLOBE_MS = 700;
const INTRO_FADE_MS = 800;
const INTRO_OVERLAP = 0.5;
const LEAVE_COVER_MS = 180;
const LEAVE_GLOBE_MS = 800;
const LEAVE_FADE_MS = 600;
const GENTLE = "cubic-bezier(.42, .06, .38, 1)";   // --gentle in card-tokens.css
// the intro's moments on the page's clock (performance.now): the cross fade
// begins INTRO_GLOBE_MS after the first paint, or once the card is drawn if
// that is later; the globe fades over its first INTRO_FADE_MS and the card
// over the same length from INTRO_FADE_MS * (1 - INTRO_OVERLAP) in
function introTimes(paintAt: number, drawnAt: number){
  const cross = Math.max(paintAt + INTRO_GLOBE_MS, drawnAt);
  const card = cross + INTRO_FADE_MS * (1 - INTRO_OVERLAP);
  return { cross, globe: [cross, cross + INTRO_FADE_MS], card: [card, card + INTRO_FADE_MS] };
}
// the way out's moments, in ms from the frame's done: the card covered, the
// fade into home begun, and done
function leaveTimes(){
  const covered = LEAVE_COVER_MS, out = covered + LEAVE_GLOBE_MS;
  return { covered, out, done: out + LEAVE_FADE_MS };
}
// drawn: the board's first reading came while the intro held the curtain
const introRun: IntroRun = { on: false, drawn: false, frame: null, audio: null, fades: [] };
if (globalThis.BOARD_ONBOARDING && onboard.frame && curtain) introBegin(onboard.frame);
function introBegin(frame: HTMLIFrameElement){
  introRun.on = true;
  introRun.frame = frame;
  curtain.classList.add("over", "intro");
  frame.classList.add("under");
  // asked for now, so the browser has said by the cross fade whether the page may sound
  if (globalThis.BOARD_STARTUP_SOUND) introRun.audio = introAudio();
  Promise.all([firstPaint(), cardDrawn(frame)]).then(([paintAt, drawnAt]) => {
    if (introRun.on) introCross(introTimes(paintAt, drawnAt));
  }, introDrop);
}
// the page's first paint on its clock: the globe's first moment on screen.
// the browser says so a little after it is shown, which is waited for; one
// that never does in a second is taken at its first frame
function firstPaint(){
  const seen: (list: PerformanceEntryList) => number | undefined = list => list.find(e => e.name === "first-paint")?.startTime;
  return new Promise<number>(done => {
    const now = seen(performance.getEntriesByType("paint"));
    if (now != null) return done(now);
    let frame: number | null = null;
    requestAnimationFrame(t => { frame = t; });
    try {
      const watch = new PerformanceObserver(list => {
        const at = seen(list.getEntries());
        if (at != null){ watch.disconnect(); done(at); }
      });
      watch.observe({ type: "paint", buffered: true });
    } catch (e) {}
    setTimeout(() => done(frame ?? performance.now()), 1000);
  });
}
// when the frame's first card is drawn: the page loaded, its fonts in and a
// frame painted. a frame without the onboarding (openOnboarding takes it away)
// never is
function cardDrawn(frame: HTMLIFrameElement){
  return new Promise<number>((drawn, failed) => frame.addEventListener("load", () => {
    const doc = frame.contentDocument, win = frame.contentWindow!;
    if (!doc?.getElementById("obstage")) return failed();
    Promise.resolve(doc.fonts?.ready).then(() =>
      win.requestAnimationFrame(() => win.requestAnimationFrame(() => drawn(performance.now()))));
  }, { once: true }));
}
function introCross(t: ReturnType<typeof introTimes>){
  const fade = (el: Element, at: number, pseudoElement?: string) => {
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }],
      { duration: INTRO_FADE_MS, easing: GENTLE, fill: "forwards", ...(pseudoElement ? { pseudoElement } : {}) });
    a.startTime = at;
    introRun.fades.push(a);
    return a;
  };
  fade(curtain.querySelector(".scene")!, t.globe[0]);
  fade(curtain, t.card[0], "::before").finished.then(introEnd, () => {});
  setTimeout(introSound, t.cross - performance.now());
}
// the card is in: the curtain goes, and the frame takes its own place again
function introEnd(){
  if (!introRun.on) return;
  introRun.on = false;
  curtainDown = true;
  curtain.remove();
  for (const a of introRun.fades.splice(0)) a.cancel();
  curtain.classList.remove("over", "intro");
  introRun.frame!.classList.remove("under");
}
// the frame did not get the onboarding: the curtain is the startup curtain
// again, and comes down once the board is drawn
function introDrop(){
  if (!introRun.on) return;
  introRun.on = false;
  for (const a of introRun.fades.splice(0)) a.cancel();
  if (introRun.audio) introRun.audio.close().catch(() => {});
  curtain.classList.remove("over", "intro");
  introRun.frame!.classList.remove("under");
  if (introRun.drawn) curtainDrawn();
}

// the startup sound, once on a board: /board-settings.js says it is still to
// come (BOARD_STARTUP_SOUND), and POST /startup-sound keeps the note that it
// came (server.py). the page plays it itself where the browser lets a page
// sound before any click or key, its own context running. Chrome as
// facilitator run opens it does not (its autoplay policy), so there the page
// asks the board to play the same sound on the Mac (assets/startup-sound.wav,
// this code rendered offline). one or the other, never both: a context the
// browser holds back is closed, never resumed
function introAudio(){
  try {
    const AC = window.AudioContext;
    return AC ? new AC() : null;
  } catch (e) { return null; }
}
function introSound(){
  if (!globalThis.BOARD_STARTUP_SOUND) return;
  const ctx = introRun.audio;
  let by = ctx && ctx.state === "running" ? "page" : "mac";
  if (by === "page"){
    try {
      const len = startupSound(ctx!, ctx!.currentTime + 0.05);
      setTimeout(() => ctx!.close().catch(() => {}), (len + 0.3) * 1000);
    } catch (e){ by = "mac"; }
  }
  if (by === "mac" && ctx) ctx.close().catch(() => {});
  fetch("/startup-sound", { method: "POST", body: by }).catch(() => {});
}
// "Major-seventh bloom" (mock-startup-tunes-20261023.html), its Web Audio code
// as written there: C, E, G and B start a breath apart and ring together, each
// a soft pure sine note in the reply chime's shape, through the chime's output
// level. the whole sound from when on ctx; its length in seconds
const startupSound = (() => {
  const BOARD_LEVEL = 0.6;   // CHIME_VOLUME
  const N = { C5: 523.25, E5: 659.26, G5: 783.99, B5: 987.77 };
  // partials: [frequency ratio, level, length ratio]
  const PURE = [[1, 1, 1]];
  // one note in the chime's shape; returns when it is silent
  function note(ctx: BaseAudioContext, dest: AudioNode, when: number, n: StartupNote) {
    const start = when + n.t;
    const attack = n.attack != null ? n.attack : 0.045;
    const len = n.len != null ? n.len : 0.66;
    const peak = n.peak != null ? n.peak : 0.24;
    let end = start;
    for (const [ratio, level, lenRatio] of (n.partials || PURE)) {
      const plen = Math.max(attack + 0.05, len * lenRatio);
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.f * ratio, start);
      if (n.glideTo) osc.frequency.exponentialRampToValueAtTime(n.glideTo * ratio, start + n.glideTime!);
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(peak * level, start + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, start + plen);
      g.gain.linearRampToValueAtTime(0, start + plen + 0.02);
      osc.connect(g); g.connect(dest);
      osc.start(start); osc.stop(start + plen + 0.03);
      end = Math.max(end, start + plen + 0.02);
    }
    return end;
  }
  function playTune(ctx: BaseAudioContext, dest: AudioNode, when: number, tune: { notes: StartupNote[] }) {
    let end = when;
    for (const n of tune.notes) end = Math.max(end, note(ctx, dest, when, n));
    return end - when;
  }
  const BLOOM = { id: "bloom", name: "Major-seventh bloom",
    desc: "C, E, G and B start a breath apart and ring together, a soft dreamy chord.",
    notes: [
      { f: N.C5, t: 0,    peak: 0.075, attack: 0.09, len: 1.9 },
      { f: N.E5, t: 0.07, peak: 0.075, attack: 0.09, len: 1.9 },
      { f: N.G5, t: 0.14, peak: 0.075, attack: 0.09, len: 1.9 },
      { f: N.B5, t: 0.21, peak: 0.075, attack: 0.09, len: 1.9 } ] };
  return (ctx: BaseAudioContext, when: number) => {
    const out = ctx.createGain();
    out.gain.value = BOARD_LEVEL;
    out.connect(ctx.destination);
    return playTune(ctx, out, when, BLOOM);
  };
})();

// the onboarding's way out, from the frame's done: the globe comes over the
// last card whole, its white ground with it, open takes the frame away and
// opens home under it, and the globe fades into home. the curtain is the
// startup's own, put back first in the body
function leaveOnboarding(open: () => void){
  if (!curtain){ open(); return; }
  if (introRun.on) introEnd();
  curtainDown = true;
  const t = leaveTimes();
  curtain.removeAttribute("style");
  curtain.classList.remove("down", "intro");
  curtain.classList.add("over");
  onboard.frame?.classList.add("under");
  document.body.prepend(curtain);
  const fade = curtain.animate([
    { opacity: 0, easing: "ease" },
    { opacity: 1, offset: t.covered / t.done },
    { opacity: 1, offset: t.out / t.done, easing: GENTLE },
    { opacity: 0 },
  ], { duration: t.done, fill: "forwards" });
  setTimeout(open, t.covered);
  setTimeout(() => { curtain.style.pointerEvents = "none"; }, t.out);   // the fade must not eat the first click
  fade.finished.then(() => {
    curtain.remove();
    fade.cancel();
    curtain.classList.remove("over");
    squidSpin();   // a first run's board is shown for the first time here
  }, () => {});
}
// ---- the board's reading, lean
// THE READING A POLL HANDS ON IS THE ONE /state WOULD GIVE, BUILT FROM WHAT CHANGED.
//
// The page names the reading it holds (since, its revision, and delta, the
// server run it came from) and the board sends only what differs from it: the
// cards whose bytes moved, with the phone's word for the order (gone, after,
// ids, count), the reading's other fields that moved (set), each one whole, and
// their names in order (keys) when a field came or went (server.py
// _desk_reading). The first reading, one the board no longer remembers and one
// from another run come whole. deskMerge lays a lean answer over the reading
// held, the way the phone's mergeReading does, and null says it does not fit:
// nothing of it is used, and the whole board is asked for at once, so a board
// built wrong is never drawn.
//
// The cards of the reading held are the board's own, frozen as they are taken in
// (deskMerge), and the reading each poll hands on shares them: a card the board did
// not send again is the very same object in the next reading, which is what lets the
// page tell a card that did not change from one that did (the lists kept for a reading
// and the draw's pass over a card it has drawn, card-logic.js and applyPass). Nothing
// writes into one: what the page lays over a card (cardWrite, card-logic.js) goes on a
// copy put in the card's place in that reading's own list. What the draw does write
// into its reading (fetchedAt, binHide, holdFlags' list, the lists of its own) is the
// reading's own: its fields written out and read back (JSON.stringify, JSON.parse), new
// words all the way down, and a list of its own to put the cards in. The draw waits for
// the next task (deskYield), the way the whole reading was parsed as it arrived and drawn
// after.
//
// Every card was once written out and read back for every reading: 25 to 60 ms of copying
// on a board of 2,195 cards and most of the garbage collection after it, and every card was
// drawn again, since none was the one drawn last time. An earlier measurement found that
// handing on copies kept from earlier polls made the draw slower: a thousand cards made a
// second ago read slower than ones made a moment ago. That was a draw that read every card;
// this one passes over a card it drew from the same object, and a frozen card stays a fast
// object, as a card parsed from the board is.
let deskHeld: DeskHeld | null = null;   // { rev, epoch, run, reading, cards, order }, as the board sent it
// a reading a hidden window kept and has not drawn (readState's keep): the next
// reading drawn on screen is drawn whatever it brings (deskStill)
let deskOwed = false;
function deskMerge(held: DeskHeld | null, data: DeskAnswer): DeskHeld | null{
  if (data.delta == null){
    if (!Array.isArray(data.boxes)) return null;
    const reading = { ...data } as BoardState & Record<string, unknown>;
    delete reading.epoch;
    const cards = new Map<string, BoardBox>(), order: string[] = [];
    for (const b of data.boxes){
      if (b && typeof b === "object") Object.freeze(b);
      cards.set(b?.id, b);
      order.push(b?.id);
    }
    // a board holding one id twice is drawn as it comes and never built on
    const run = typeof data.epoch === "string" ? data.epoch : null;
    const epoch = cards.size === order.length ? run : null;
    return { rev: data.rev!, epoch, run, reading, cards, order };
  }
  if (!held || held.epoch === null || data.delta !== held.rev || data.epoch !== held.epoch) return null;
  const list = data.boxes, set: Record<string, unknown> | undefined = data.set;
  if (!Array.isArray(list) || !list.every(b => b && typeof b === "object") || !Number.isSafeInteger(data.count) ||
      !set || typeof set !== "object" || Array.isArray(set) || "boxes" in set) return null;
  const gone = new Set(Array.isArray(data.gone) ? data.gone : []);
  const after: Record<string, string> = data.after && typeof data.after === "object" ? data.after : {};
  const cards = new Map(held.cards);
  for (const id of gone) cards.delete(id);
  let order = held.order.filter(id => !gone.has(id));
  for (const b of list){
    Object.freeze(b);
    cards.set(b.id, b);
    if (Array.isArray(data.ids) || !Object.prototype.hasOwnProperty.call(after, b.id)) continue;
    const before = after[b.id];
    const at = before === "" ? 0 : order.indexOf(before) + 1;
    if (at === 0 && before !== "") return null;
    order.splice(at, 0, b.id);
  }
  if (Array.isArray(data.ids)) order = data.ids.slice();
  const count = data.count;
  if (order.length !== count || cards.size !== count || new Set(order).size !== count ||
      !order.every(id => cards.has(id))) return null;
  // the fields, in the order the board gave them (keys) or, when it gave none,
  // the order held: each one the board sent, or else the one held
  const keys = Array.isArray(data.keys) ? data.keys : Object.keys(held.reading);
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  if (!keys.includes("boxes") || new Set(keys).size !== keys.length || !Object.keys(set).every(k => keys.includes(k))) return null;
  const reading = {} as BoardState & Record<string, unknown>;
  for (const k of keys){
    if (k === "boxes") deskPut(reading, k, order.map(id => cards.get(id)));
    else if (has(set, k)) deskPut(reading, k, set[k]);
    else if (has(held.reading, k)) deskPut(reading, k, held.reading[k]);
    else return null;
  }
  if (reading.rev !== data.rev) return null;
  return { rev: data.rev, epoch: data.epoch, run: data.epoch, reading, cards, order };
}
// a key named __proto__, which JSON.parse makes an own key, stays one
function deskPut(o: Record<string, unknown>, k: string, v: unknown){
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
}
// the rest of a poll in a task of its own, ahead of anything but the reader's
// own input where the browser can say so (scheduler.yield), and a posted
// message otherwise, which a page behind other tabs does not hold back the way
// it holds back a timer
function deskYield(){
  if (typeof scheduler !== "undefined" && typeof scheduler.yield === "function") return scheduler.yield();
  return new Promise<void>(done => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { ch.port1.close(); done(); };
    ch.port2.postMessage(0);
  });
}
// a lean answer that brings no card and no field but the two that move while
// the board stands still, its clock (now) and how long each lane's agent has
// been quiet (listenerGap), or a field it sends again just as the page holds
// it: a field that changed after the revision the page names without moving
// it (an agent coming or going) is sent again on every reading until the next
// change moves the revision
const DESK_CLOCK = ["now", "listenerGap"];
function deskClockOnly(data: { delta?: number; boxes?: unknown[]; gone?: unknown[]; ids?: unknown; keys?: unknown; set?: Record<string, unknown> }, base: DeskHeld | null){
  return data.delta != null && Array.isArray(data.boxes) && !data.boxes.length &&
    !(Array.isArray(data.gone) && data.gone.length) && !Array.isArray(data.ids) && !Array.isArray(data.keys) &&
    !!data.set && Object.keys(data.set).every(k => DESK_CLOCK.includes(k) ||
      (!!base && JSON.stringify(data.set![k]) === JSON.stringify(base.reading[k])));
}
// what readState hands on, when asked to, for such an answer instead of a copy
// of the whole reading: the reading held has taken the clock in, and the page
// has nothing new to draw from it
const DESK_SAME = Object.freeze({ same: true });
// the reading held as it is handed on: every field but the cards written out and read back,
// in the same order, and a list of its own holding the board's cards themselves, frozen and
// shared with the reading held and every reading before and after it
function deskHand(reading: DeskHeld["reading"]){
  const out: Partial<BoardState> = {};
  for (const k of Object.keys(reading)) deskPut(out, k, k === "boxes" ? reading.boxes.slice() : JSON.parse(JSON.stringify(reading[k])));
  return out;
}
// a 401 is the board's lock refusing this window: one opened before the lock
// came in, or one whose cookie the board no longer keeps (server.py BoardLock).
// It is no reading, so it is thrown rather than handed on, and the page opens
// itself again once; the board answers that open with its own page saying to
// open the board in the Facilitator app. The mark kept for this tab stops a page
// that is refused again from opening itself over and over, and the next good
// reading lets it go. While the move into the Mac app covers the page and asks
// the port itself (appMoveView), the app's board turning this window away is the
// move's end, which the cover says on its last message: the page does not open
// itself again over it
const LOCK_RELOAD_MARK = "facilitator-lock-reload";
const LOCK_REFUSED = "the board's lock refused this window";
function lockRefused(){
  try {
    if (!sessionStorage.getItem(LOCK_RELOAD_MARK) && !appMoves.asksPort()){
      sessionStorage.setItem(LOCK_RELOAD_MARK, "1");
      location.reload();
    }
  } catch (e) {}
  return new Error(LOCK_REFUSED);
}
async function lockChecked(answer: Response){
  if (answer.status === 401) throw lockRefused();
  if (answer.ok) try { sessionStorage.removeItem(LOCK_RELOAD_MARK); } catch (e) {}
  return answer.json();
}
// AN OLDER READING IS NEVER DRAWN OVER A NEWER ONE.
//
// Two readings can be out at once: a ring of the board's live line asks for
// one, and so does every change made on this page (a title, a card moved, a
// message sent). They can come back in either order, and the timed one, drawn
// in slices between frames (applySliced), can be ready after one asked for later
// has been drawn whole. Drawn last, the older one put the old title back, and
// the next reading, finding the board standing still, left it there. Every
// save moves the board's revision and the board makes each reading under its
// lock, so within one run of the board (epoch) the revision of its readings
// only goes up, and of two readings from one run the one at the lower revision
// was made first and knows nothing the other does not. So an answer below the
// reading held is not laid over it, and the reading held never goes back:
// readState hands on DESK_SAME for it, as for an answer that moved only the
// clock. And a reading handed on is not drawn once the page holds a newer one
// (deskBehind, poll), since the poll that brought the newer one draws it. Two
// readings at one revision hold the same saved board and are both drawn;
// readings from two runs are not compared, and the later one is used
function deskOlder(run: unknown, rev: unknown, than: DeskHeld | null){
  return !!than && typeof run === "string" && run === than.run &&
    Number.isSafeInteger(rev) && Number.isSafeInteger(than.rev) && (rev as number) < than.rev;
}
// each reading readState has handed on, to the reading held it is a copy of
const deskFrom = new WeakMap<object, DeskHeld>();
function deskBehind(reading: object){
  const from = deskFrom.get(reading);
  return !!from && deskOlder(from.run, from.rev, deskHeld);
}
// one reading, as the board's state at this moment: its own fields and list, and the
// board's frozen cards shared with the reading held (deskHand). An
// answer that is no reading at all (a busy or failed board's {error}) is handed
// on as it came, as it always was, and the reading held stays held. same says
// the caller would rather have DESK_SAME for an answer that moved only the clock.
// keep, for a window nobody can see, takes any answer into the reading held and
// hands on DESK_SAME with nothing handed on, and marks a draw owed (deskOwed) when
// the answer brought more than the clock. An answer older than the reading held is
// DESK_SAME whatever was asked (deskOlder)
async function readState(same = false, keep = false){
  const base = deskHeld;
  const ask = base && base.epoch !== null ? "/state?since=" + base.rev + "&delta=" + encodeURIComponent(base.epoch) : "/state?since=";
  const data = await lockChecked(await fetch(ask));
  if (data === null || typeof data !== "object" || (data.delta == null && !Array.isArray(data.boxes))) return data;
  if (deskOlder(data.epoch, data.rev, deskHeld)) return DESK_SAME;
  let held = null;
  try { held = deskMerge(base, data); } catch (e) { held = null; }
  if (held && same && deskClockOnly(data, base)){
    deskHeld = held;
    return DESK_SAME;
  }
  if (!held){
    // a lean answer that does not fit what is held, which the board's own
    // check should make impossible: written down, and the whole board read now
    if (typeof reportProblem === "function") reportProblem("error", new Error("a lean reading did not fit the reading held"));
    deskHeld = null;
    const whole = await lockChecked(await fetch("/state?since="));
    if (whole === null || typeof whole !== "object" || !Array.isArray(whole.boxes)) return whole;
    if (deskOlder(whole.epoch, whole.rev, deskHeld)) return DESK_SAME;
    held = deskMerge(null, whole);
  }
  deskHeld = held;
  if (keep){ deskOwed = true; return DESK_SAME; }
  const out = deskHand(held!.reading);
  deskFrom.set(out, held!);
  await deskYield();
  return out;
}
// ---- the board's reading ends

// ---- the board restarting, and the page's own new code ----------------------------
// THE BOARD RESTARTING, AND THE PAGE'S OWN CODE CHANGING, as card-logic.js says
// (restartCover), as on the phone: the page's cover, over the whole window, handed
// what each reading says (poll). Every reading names the run of the board (epoch)
// and the files this page is made of by a mark (code, server.py _board_code_mark).
// Besides what holds the phone's, which includes a window that is not on screen (the
// reload goes ahead once, when it is shown), the reload onto new files waits while the narrow
// view is on show (MacPhoneView), whose page has the cover and the reload of its
// own and stands over this one, until the board is on show again (changed), and
// while a file in the panel has work not saved, which a reload would ask about
// (fileNavUnsaved). A box holding the caret in a frame of the board's own (the
// onboarding) holds it as one on the board does. While the update's progress, or
// how it ended, or the downloaded app's ready or error box, is up (updateView), that is the one screen: the cover stays back
// and the page leaves its reload to it (updateWatch). The mark it reloads for is
// kept under a key of its own, since the narrow view's page shares this tab's
const BOARD_RELOAD_MARK = "facilitator-board-reload";
const restart = restartCover({
  root: document.body,
  kept: BOARD_RELOAD_MARK,
  typing: () => {
    let at = document.activeElement as PageElement | null;
    while (at instanceof HTMLIFrameElement) at = at.contentDocument?.activeElement ?? null;
    return !!at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName));
  },
  held: () => !!window.macPhoneHost?.active() || fileNavUnsaved(),
  back: () => updates.mode() === "work" || updates.mode() === "told" || updates.mode() === "note" || appMoves.isOpen(),
  reload: () => location.reload(),
});

let pollFails = 0;
let drawnAsked = 0;  // when the reading the page last drew whole was asked for
// whether a timed reading that finds the board standing still may skip the
// whole draw: the page has drawn a reading, and holds nothing of its own that
// only a draw of the board's word lets go of (a seen mark, a flag's tap, a card
// put in the Bin, the bar's order still held at the last draw, a second Enter's
// window, a send out or landed since the last draw, the onboarding, a reading a
// hidden window kept and did not draw); while one stands, every reading is drawn
// whole
function deskStill(){
  return !!lastState && !deskOwed && !onboard.frame && !enterAgain && !binGone.size &&
    !Object.keys(seenHeld).length && !Object.keys(flagHolds).length &&
    !(tabsHeld && tabsHeld.until > drawnAsked) &&
    !Object.values(els).some(el => (el.sendGuard || 0) > drawnAsked);
}
// the fetch and the render each get their own try. One try around both is
// what told the reader the server was unreachable when a card had failed to draw:
// three throws from anywhere in the render path raised pollFails to three and
// painted the banner over a server that was answering perfectly. The banner
// keeps its wording and its three strikes and now means what it says; a render
// that fails is reported and the board keeps reading, because one card that
// will not draw should not stop the rest.
//
// timed is the reading a ring of the board's live line asks for in a window on
// screen, and the 1.2 s timer's own while that line is down (the board's live
// line, at the end of this page). one that finds the board standing still
// (DESK_SAME) draws only what the clock moves (drawClock) rather than the
// whole board again, as long as the page holds nothing of its own that waits
// for the board's word (deskStill); one that brings a change is drawn in
// slices between the page's frames (applySliced). a timed
// reading in a window nobody can see (document.hidden) keeps what it brings in
// the reading held and draws nothing (readState's keep): the watches a still
// board runs go on, and the page owes a draw (deskOwed) that the next timed
// reading on screen makes. a reading asked for by anything else is drawn whole,
// as it always was
async function poll(timed = false){
  noteDoing("poll");
  let state;
  // when this reading was asked for: a reading older than the board's answer to
  // a click made on this page knows nothing about that card and may not repaint
  // it. The phone's readings carry the same stamp for the same reason
  const asked = Date.now();
  // the first reading is always drawn, hidden or not
  const keep = timed && document.hidden && !!lastState;
  try {
    state = await readState(keep || (timed && deskStill()), keep);
    if (state !== DESK_SAME) state.fetchedAt = asked;
  } catch (e) {
    curtainTrouble();
    // a reading the board did not answer brings the cover nearer, and one its lock
    // refused is the board answering (lockRefused)
    if (e instanceof Error && e.message === LOCK_REFUSED) restart.answered(null);
    else restart.away();
    // the server itself, distinct from listener-offline, and silent for longer than a restart takes
    if (++pollFails >= 3 && restart.longAway()){
      document.body.classList.add("offline");
      document.getElementById("offline")!.textContent =
        "Your board isn't answering. Until it does, a message you send will not go through; its words stay on the card to send again.";
    }
    return;
  }
  pollFails = 0;
  curtain?.classList.remove("down");
  // the board has answered: the run and the mark of this page's own files in the
  // reading held, which has taken this answer in (restartCover)
  restart.answered(deskHeld ? deskHeld.run : null);
  restart.codeSeen(deskHeld ? deskHeld.reading.code : null);
  // the board has answered: it is asked once about each message held on a card
  // that did not get through, so one that landed after all is not left as failed
  for (const el of [...Object.values(els), ...Object.values(miniEls)]) if (el.sentHeld && el.sentHeld.length) sentAskHeld(el);
  // the board stood still, or the answer was older than the reading held, or the
  // window is hidden and kept it: the watches below read the reading held, which
  // has taken the newest clock in, and only what the clock moves is drawn
  if (state === DESK_SAME){
    const clock = { ...deskHeld!.reading, fetchedAt: asked };
    try { onboardingWatch(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { updateWatch(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { setupWatch(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { appMoveWatch(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { speechWatch(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { if (!setupCover.isOpen() && !appMoves.isOpen()) crashNotices(clock.crashes, updates.mode() === "note"); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    // and the html pages waiting to be drawn and checked before they are posted (magicChecks, card-logic.js)
    try { magicChecks(clock.checks); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    // the settings' revision, so a mute pressed on the phone reaches a hidden window
    try { if (settingsStore.notice) settingsStore.notice(clock.settingsRev); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    try { chimeWatch(clock); if (!keep) drawClock(clock); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("render", e);
    }
    return;
  }
  // the page holds a newer reading than this one: the poll that brought it
  // draws it, and this one is not drawn over it (deskBehind)
  if (deskBehind(state)) return;
  // whether the onboarding is needed, on every reading and on its own try, so
  // nothing in the draw below can keep it from going up
  try { onboardingWatch(state); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and whether the update's pop-up, or its progress, goes up, on its own try
  // for the same reason
  try { updateWatch(state); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and whether the downloads the agents wait on cover the board
  try { setupWatch(state); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and whether this board's move into the Mac app covers it
  try { appMoveWatch(state); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and whether speech to text is armed, on its own try for the same reason
  try { speechWatch(state); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and whether an agent that stopped unexpectedly has a pop-up to show (crashNotices,
  // card-logic.js), on its own try for the same reason; while the downloads the
  // agents wait on cover the board it waits for them, one screen at a time
  try { if (!setupCover.isOpen() && !appMoves.isOpen()) crashNotices(state.crashes, updates.mode() === "note"); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  // and the html pages waiting to be drawn and checked before they are posted (magicChecks, card-logic.js)
  try { magicChecks(state.checks); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("error", e);
  }
  noteDoing("render");
  try {
    if (!validateActiveProject(state)) return;
    // the reply chime reads the same reading, on its own try so a card that will
    // not draw cannot silence it and it cannot stop the draw
    try { chimeWatch(state); } catch (e) {
      if (typeof reportProblem === "function") reportProblem("error", e);
    }
    // the read marks and the bar's arrangement are the board's, so they ride
    // in on the state: taken in here, ahead of anything that draws from them
    seenSync(state);
    // and the settings, which have a revision of their own: another window's
    // arrangement is read when it moves, and used at the next tab switch or
    // reload, as it was when the browser kept them. the waiting order is drawn
    // as soon as it is read (settingsStore.onChange)
    if (settingsStore.notice) settingsStore.notice(state.settingsRev);
    const caretBefore = focusedCaretContext();
    // a card this page has just put in the Bin stays out of the reading
    binHide(state);
    // a card this page is holding a click for is shown the way it was left, and
    // this reading's own word for it is kept aside to go back to
    holdFlags(state);
    state.boxes = macWithStands(state.boxes);   // the cards the board is still making stay on screen
    drawnAsked = asked;
    deskOwed = false;
    if (timed && lastState){
      // the timed refresh draws in slices between the page's frames, with the
      // reading already the page's own, so a redraw asked for while it runs
      // draws this reading and not the one before. a newer reading's draw
      // that stopped this one does the rest after it, too
      lastState = state;
      if (!await applySliced(state) && lastState !== state) return;
      // and what is left of the poll (the magic box, the reader's layout, the
      // caret) in idle time of its own, apart from the draw's last slice
      await drawIdle();
    } else {
      if (!lastState) build(state);
      apply(state);
      lastState = state;
    }
    magicSync();   // the card on screen's magic box, opened, changed or closed by its agent
    if (!macCreatesWoke){ macCreatesWoke = true; macCreatesWake(); }   // cards made before a reload are asked for again
    P3_LANE = state.imagePanelLane || "";
    // the mount map decides which lane's reader is on screen, so a change to the
    // board's navigator lanes re-applies the layout to put a reader up or take one
    // down. the first reading always changes it from nothing, which is what shows
    // a configured reader at load without the reader revealing it by hand
    const fileNavSigWas = Object.entries(FILENAV_MOUNTS).map(([l, m]) => l + ":" + m.box).join(",");
    fileNavMounts(state.navigatorLanes);
    if (Array.isArray(state.navigatorLanes)) restoreOwnNavigatorOnce();
    const fileNavSigNow = Object.entries(FILENAV_MOUNTS).map(([l, m]) => l + ":" + m.box).join(",");
    if (projectReady && fileNavSigNow !== fileNavSigWas) applySavedLayout();
    // the Spotify app id is machine-local and rides in on the state; when it
    // first arrives, redraw the stub so a configured board drops the create
    // prompt for the sign-in
    const spotWas = SPOT_ID;
    SPOT_ID = state.spotifyClientId || "";
    if (SPOT_ID !== spotWas) spotResetStub();
    const caretAfter = focusedCaretContext();
    if (caretBefore && caretAfter && caretBefore.editor === caretAfter.editor &&
        (caretBefore.left !== caretAfter.left || caretBefore.top !== caretAfter.top ||
         caretBefore.width !== caretAfter.width || caretBefore.height !== caretAfter.height ||
         caretBefore.font !== caretAfter.font)) queueFatCaret();
  } catch (e) {
    if (typeof reportProblem === "function") reportProblem("render", e);
  } finally {
    // the first reading is drawn, or as much of it as would draw: a card that
    // will not draw must not keep the rest of the board behind the globe
    curtainDrawn();
  }
}

// the card whose response control+s may scroll, or null. The small card,
// an open picture, a panel, the worktree menu and the confirmation window each
// hold the page's keys, and the response behind them is not what the reader is
// looking at. It is asked again on every frame of the motion
function boardResponseCard(){
  const cls = document.body.classList;
  const el = selectedId && els[selectedId];
  if (!FOCUS || !boardKeysLive() || miniFocused || p3Zoom || !el ||
      cls.contains("setopen") ||
      el.wtmenu?.classList.contains("open")) return null;
  return { id: selectedId!, project: activeProject!, el };
}
// the magic box in place of the card's response, while the person has clicked
// into it (#magicbox.held; a click on the card gives the keys back): its words
// scroll by the same motion. The same guards as the response's apply, and the
// motion stops the moment the box is not held or not showing. An agent's page
// in its sealed frame is scrolled through the page itself, which does it when
// asked (MagicBox.pageDoc) and says the keys typed in it, so the same motion
// runs whether the keys were put in the box by control+option+right or by a
// click in the page (magicPageKey). A picture and a website have nothing the
// board can scroll, so they take the shared edge feedback
function boardMagicHeld(){
  return !!MB.el && MB.el.classList.contains("held");
}
// control+option+right and left move the keys between the card on screen and
// its magic box. the box is the one in view with its card, on, and not hidden
// for want of room or of its picture
function boardMagicShown(){
  return !!MB.el && MB.id !== null && MB.id === shownId &&
    MB.el.classList.contains("on") && MB.el.style.visibility !== "hidden";
}
function boardMagicScrollCard(){
  const card = boardResponseCard();
  if (!card || !boardMagicHeld() || !MB.el.classList.contains("on") || MB.id === null) return null;
  // an agent's page is scrolled through the page itself (magicView's pageScroller)
  const page = MB.view!.pageScroller();
  if (page) return { id: "magic:" + MB.id, project: card.project, el: page };
  if (!MB.scroller) MB.scroller = { replyview: MB.body!, box: MB.el };
  return { id: "magic:" + MB.id, project: card.project, el: MB.scroller };
}
// the card's response piped out beside it (pipeSync), in the card's place while
// it holds the keys (pipeHold), by a click in it or the keys: its words scroll
// by the same motion, with the same guards
function pipeHeld(){
  return !!PIPE.el && PIPE.el.classList.contains("on") && PIPE.el.classList.contains("held");
}
function pipeScrollCard(){
  const card = boardResponseCard();
  if (!card || !pipeHeld() || PIPE.id === null) return null;
  return { id: "pipe:" + PIPE.id, project: card.project, el: PIPE.part! };
}
// and while it is out with the keys still on the card, typing in its box, on
// its title or on the card itself: it is the card's response, so its words
// scroll by the same motion, pressed from the same places on the card and with
// the same guards as the card's own copy (responseScrollSource), which stays
// where it is. the card with its words in the place of the response is one
// for as long as the card is, so a double tap stands on it
function pipeScrollTyped(){
  const card = boardResponseCard();
  if (!card || pipeHeld() || !pipeShown() || card.id !== PIPE.id) return null;
  if (PIPE.typedFor !== card.el){
    PIPE.typedFor = card.el;
    PIPE.typed = Object.create(card.el, { replyview: { value: PIPE.body } });
  }
  return { id: "pipe:" + PIPE.id, project: card.project, el: PIPE.typed! };
}
// a key typed in an agent's page, which the board never hears from a sealed
// frame, as magicView hands it over (the page says it, MagicBox.pageDoc): the
// same three the board's own listeners take for control+s, the chord that
// starts the motion, the release that eases it off and any other key that ends it
function magicPageKey(ev: ScrollKey){
  if (!FOCUS || !boardKeysLive()) return;
  if (ev.type === "keyup") responseScrollKeyUp(ev);
  else if (responseScrollChord(ev)) responseScrollKey(ev, boardMagicScrollCard);
  else responseScrollOtherKey(ev);
}
// the boxes beside the card with work of their own: a button focused in one
// (a file in the navigator, the player's, the small card's) keeps control+s,
// where a button on the card or on the bars around it counts as the page
keyPanels = "#magic1, #magic2, #magic3, #magic4, #goalbox";

// whether control+shift+enter and control+r may move the card on screen: the page's
// keys are the board's, and no panel, picture, menu or small card holds them.
// unlike control+s there need be no card on screen to start from
function boardMoveLive(){
  const cls = document.body.classList;
  return FOCUS && !!lastState && boardKeysLive() && !miniFocused && !p3Zoom && !draft &&
    !cls.contains("setopen") &&
    !(selectedId && els[selectedId]?.wtmenu?.classList.contains("open"));
}

// the large card's close, from the cross and the done keys alike: the card and
// its ticket leave together on the press, the hop goes to the next doing card,
// and the board is told after (closeCardNow, card-logic.js). the server reads
// the current record atomically, so a handler born with an empty card can never
// erase replies that arrived on later polls
function boardCloseCard(id: string){
  return closeCardNow(id, card => fetch(closeCardUrl(card), { method: "POST" }));
}

// the section keys' one path on the large card: a meta card moved the way its
// own chip would move it, and done closed the way the cross closes it. the key
// is cancelled even where the chip is faded, so a chord typed in the composer
// never leaves a character behind. deferred hops, as the moon does, inside
// setFlag
function boardSectionMove(e: KeyboardEvent, section: string){
  if (miniFocused || !selectedId) return;
  const b = lastState?.boxes.find(x => x.id === selectedId);
  if (b?.bucket !== "meta") return;
  e.preventDefault();
  sectionKeyMove(selectedId, section, els[selectedId], boardCloseCard);
}

// the grid compass: arrow keys when not typing (Esc leaves the input), and
// the quiet on-page arrows
const boardShortcutTyping = cardShortcutEditing;
const boardShortcutActions: ShortcutActions = {
  navigate(e, shortcut){
    e.preventDefault();
    nav(shortcut.value, 0, { focus: true });
  },
  plainNavigate(e, shortcut){
    if (boardShortcutTyping(e.target)) return;
    e.preventDefault();
    if (e.repeat) return;   // a held key moves one card
    nav(shortcut.value, 0);
  },
  history(e, shortcut){
    // typed in the small card, which has no older replies, the key is not the
    // large card's
    if (miniFocused && boardShortcutTyping(e.target)) return;
    e.preventDefault();
    histStep(selectedId, shortcut.value);
  },
  // control+option+up and down: the title, the response's caret and the typing
  // box of the card on screen, top to bottom (cardPlace). a held key goes once
  place(e, shortcut){
    const card = !draft && boardResponseCard();
    if (!card) return;
    e.preventDefault();
    if (!e.repeat) cardPlace(card.id, shortcut.value, el => el.ta.focus());
  },
  // control+option+right: into the card's magic box, from the card or from
  // typing in its box; left: back out. with no box on screen, or left with the
  // keys not in it, the key is not ours and goes on untouched. a held key goes once.
  // with the card's response piped out beside it, the keys go to it and back
  // on its own side first (pipeJump)
  magicJump(e, shortcut){
    if (draft || !boardResponseCard()) return;
    if (pipeJump(e, shortcut.value)) return;
    const held = boardMagicHeld();
    if (shortcut.value < 0 ? !held : !boardMagicShown()) return;
    e.preventDefault();
    if (e.repeat) return;
    if (shortcut.value > 0){ if (!held) magicEnter(); }
    else magicBack();
  },
  create(e){
    e.preventDefault();
    newCardHere(e);
  },
  // command+1 to 9: the projects in the pill's list, in its order
  tab(e, shortcut){
    if (!lastState) return;
    const projects = LOCKED ? [LOCKED] : rowsOf(lastState);
    const lane = projects[shortcut.value];
    if (lane){ e.preventDefault(); closeProjMenu(); setTab(lane); }
  },
  // command+0: the house's click. the key is cancelled on the home page
  // and in a typing box too, so it types nothing
  home(e){
    e.preventDefault();
    if (!homeOpen) document.getElementById("homeico")!.click();
  },
  // command+shift+comma and period: back and forward through the cards shown.
  // cancelled so the key types nothing; with no step to go to it does nothing
  cardTrail(e, shortcut){
    e.preventDefault();
    if (shortcut.value < 0) cardTrailBack(); else cardTrailForward();
  },
  // the first Escape leaves the composer, or any field; the next one unselects
  // the card, which stays on screen browsed. a key something else answered
  // first, a menu, a picture or the settings page, never gets this far, and
  // neither does one held down to repeat. the card has to be the one holding
  // the keys, as control+s asks
  escape(e){
    if (boardShortcutTyping(e.target)) e.target.blur();
    else if (!e.defaultPrevented && !e.repeat && boardResponseCard()) unselectShown();
  },
  // Enter selects the card on screen and puts the caret in its composer. a
  // press on a button, a link or anything else that takes Enter is its own,
  // and a new tab choosing its folder has no card on screen to select
  enter(e){
    if (draft || boardShortcutTyping(e.target) || !boardResponseCard()) return;
    if (e.target.closest?.("button, a, select, summary, [role], [tabindex]")) return;
    e.preventDefault();
    chooseShown();
    els[selectedId!].ta.focus({ preventScroll: true });
  },
  unfold(e){
    if (!miniFocused) unfoldSelected(e, selectedId, selectedId && els[selectedId]);
  },
  // control+shift+w and s: the top and bottom message bubbles of the card on
  // screen, as a click on the bubble's arrow. the card has to be the one
  // holding the keys, as control+s asks
  bubble(e, shortcut){
    const card = !draft && boardResponseCard();
    if (card) answeredKey(e, card.el, shortcut.value);
  },
  // control+shift+p: the card on screen pinned, or unpinned when it is pinned,
  // as a press on its ticket's pin does, typing or not. it comes from where the
  // section chords may come from: the card's own composer and title, and any
  // place nothing is being typed. in every other text box the chord is the
  // Mac's, which extends the selection up a line, and the field keeps it. the
  // key is cancelled so a chord typed in the composer never leaves a selection
  // change or a character behind. the card has to be the one holding the keys,
  // as control+s asks
  pin(e){
    const card = !draft && boardResponseCard();
    if (!card || !sectionChordSource(e.target, card.el)) return;
    e.preventDefault();
    togglePin(card.id);
  },
  // control+shift+enter outside a composer: the move a double Enter's second press
  // makes. a field that is not a composer keeps the key, and a button does not
  // take it as a press. a field the key itself took off the page, as the goal
  // editor does when it saves, keeps nothing
  advance(e){
    if (!boardMoveLive() || (e.target?.isConnected !== false && boardShortcutTyping(e.target))) return;
    e.preventDefault();
    if (!e.repeat) boardAdvance(selectedId);
  },
  // control+r, typing or not, shows a random card from the list on screen,
  // browsed as the arrow keys leave it. the key is the board's whether or not
  // a card is left to go to, and a held key goes once
  random(e){
    if (!boardMoveLive()) return;
    e.preventDefault();
    if (e.repeat) return;
    const id = pickRandomCard(viewPool(lastState!).filter(b => els[b.id]), selectedId);
    if (id) browse(id);
  },
  sectionChord(e, shortcut){
    const el = selectedId && els[selectedId];
    if (!el || !sectionChordSource(e.target, el)) return;
    boardSectionMove(e, shortcut.value);
  },
  // control+shift+' and ; choose the next or previous section as a tap on its
  // name does. They stop at Doing and Done, and come from where the section
  // chords may come from. With the list put away its names are not there to
  // tap, and a picture or a new tab's folder choice holds the keys, so they
  // leave the key alone
  drawerSection(e, shortcut){
    const list = document.getElementById("tickets");
    if (!list || list.classList.contains("region-off") || draft || p3Zoom) return;
    if (!sectionChordSource(e.target, selectedId && els[selectedId])) return;
    e.preventDefault();
    const to = adjacentTicketView(curView(), shortcut.value);
    if (to) setView(to);
  },
  responseScroll(e){
    responseScrollKey(e, pipeHeld() ? pipeScrollCard : boardMagicHeld() ? boardMagicScrollCard :
      pipeScrollTyped() ? pipeScrollTyped : boardResponseCard);
  },
};

// Home, a blank page and a new tab choosing its folder have no card for the
// board's other commands, but the tab keys are the bar's and work on all three.
// The settings page, the page menus and the confirmation window keep even those
const boardTabKeys: ShortcutActions = {
  tab(e, shortcut){
    if (!pageWarn && !pageMenu && !setOpen) boardShortcutActions.tab!(e, shortcut);
  },
  home(e, shortcut){
    if (!pageWarn && !pageMenu && !setOpen) boardShortcutActions.home!(e, shortcut);
  },
};

// a printable key typed with the caret in no box (after a click on a ticket, a close or Escape) goes
// into the card's typing box, and the key itself types there: the focus moves before the key is
// acted on, so the letter lands in the box. [, ] and \ are letters here, they never move a card.
// a field, a list or a dialog keeps its own keys (cardTabOwned, as for Tab), and so does an open
// menu: the project list and the pin menu, as the page menu does (boardKeysLive)
function boardTypedKey(e: KeyboardEvent){
  const target = e.target as HTMLElement | null;
  if (!typedKey(e) || draft || cardTabOwned(target) || projOpen() || pinMenuId != null || !boardResponseCard()) return;
  chooseShown();
  els[selectedId!].ta.focus({ preventScroll: true });
}
addEventListener("keydown", e => {
  if (!FOCUS) return;
  // the board's commands belong to the board: Home, a blank page and the new
  // project page have no cards for them to walk, close or create on, and while
  // the confirmation window is up the keys are its own
  if (!boardKeysLive()){ dispatchCardShortcut(e, boardTabKeys); return; }
  if (!dispatchCardShortcut(e, boardShortcutActions)) boardTypedKey(e);
});
// Tab with the focus nowhere, or on a button outside the card, goes to the text box of
// the card on screen (cardTabAway), whenever that card holds the board's keys: after a
// load, a click on the answer, on bare card or on a ticket, with Home just left, and
// after a menu has shut and handed the focus back to its button
addEventListener("keydown", e => {
  if (e.key !== "Tab" || !FOCUS || draft || !boardResponseCard()) return;
  cardTabAway(e, selectedId!, el => el.ta.focus());
});
// releases, other keys, a lost window and a hidden page stop the response
// scroll whatever holds the board's keys
listenResponseScroll();
// each button, and control+shift+' and ;, write the view of the project being
// looked at, and nothing else: another project keeps whatever view was chosen
// for it, and one that has never been given a view opens on doing
function setView(v: string){
  if (!setTicketViewOf(activeProject, v)) return;
  chooseTicketNames(v);
  cancelAutoNext();
  paintViewTabs();
  // the render keeps the sheet where it is (tikTravelIntent), then the travel
  // animates it from its live position to the chosen section, across any middle
  tikTravelIntent = v;
  if (lastState) apply(lastState);
  tikTravelIntent = null;
  moveTicketSheet(v, true);
  // a pointer resting on a ticket gets its can once the sheet is still
  tikSheetAnim?.addEventListener("finish", binCanFollow);
}
{
  document.getElementById("tv-todo")!.addEventListener("click", () => setView("todo"));
  document.getElementById("tv-docked")!.addEventListener("click", () => setView("docked"));
  document.getElementById("tik-page-back")!.addEventListener("click", () => slideTicketNames(0));
  document.getElementById("tik-page")!.addEventListener("click", () => slideTicketNames(1));
  document.getElementById("tv-deferred")!.addEventListener("click", () => setView("deferred"));
  document.getElementById("tv-done")!.addEventListener("click", () => setView("done"));
  // press feedback, 20260922: every name, selected or not, takes .pressed
  // while a pointer (mouse, pen or touch) or Enter/Space holds it, and the
  // stylesheet eases a modest inset shade in over 80ms and back out over 160ms.
  // .pressed holds for at least the 80ms press-in, so a quick tap still shows the
  // dip before it rises. selection stays with the click handlers above. the two
  // arrows beside the names take it the same way, on their square, and so
  // does the new-card plus under the list
  const PRESS_MIN = 80;
  for (const name of document.querySelectorAll<HTMLElement>("#tikhead .tvb, #tikhead .tik-page, #tiknew")){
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
document.getElementById("nleft")!.addEventListener("click", () => nav(-1, 0));
document.getElementById("nright")!.addEventListener("click", () => nav(1, 0));
document.getElementById("nup")!.addEventListener("click", () => nav(0, -1));
document.getElementById("ndown")!.addEventListener("click", () => nav(0, 1));

// the board's paper is one colour for every board, BACKGROUND_DEFAULT in server.py, which
// /board-settings.js writes in front of the store. nothing on a board chooses it any more
if (globalThis.BOARD_BGCOLOR_DEFAULT) document.body.style.setProperty("--paper", globalThis.BOARD_BGCOLOR_DEFAULT);
// resizable outline: drag the grip, clamped, remembered
{
  const clamp: (w: number) => number = w => Math.max(170, Math.min(420, w));
  const saved = parseInt(settingsStore.getItem("tocw") || "", 10);
  if (saved) document.documentElement.style.setProperty("--tocw", clamp(saved) + "px");
  const grip = document.getElementById("tocgrip")!;
  grip.addEventListener("mousedown", e => {
    e.preventDefault();
    grip.classList.add("drag"); document.body.classList.add("resizing");
    const move: (ev: MouseEvent) => void = ev => {
      const w = clamp(ev.clientX);
      document.documentElement.style.setProperty("--tocw", w + "px");
    };
    const up = () => {
      grip.classList.remove("drag"); document.body.classList.remove("resizing");
      settingsStore.setItem("tocw", parseInt(getComputedStyle(document.documentElement).getPropertyValue("--tocw"), 10));
      removeEventListener("mousemove", move); removeEventListener("mouseup", up);
    };
    addEventListener("mousemove", move); addEventListener("mouseup", up);
  });
}

tickClock();
setInterval(tickClock, 1000);

// scale the fixed 1440x900 stage to the largest that fits, centered
// the stage is a fixed 1440x900 design. these hold the transform actually on
// the stage right now, so the drag, resize and overlay math can turn screen
// pixels back into stage coordinates while the stage is scaled below 1:1.
const STAGE_W = 1440, STAGE_H = 900, STAGE_BAR = 41;
// Leave room between fitted content, including its soft shadows, and the rounded
// app frame instead of seating the lowest region directly on the frame line.
const FRAME_CLEAR = 16;
let stageScale = 1, stageTx = 0, stageTy = 0;
// the ticket list's seat (seatTicketBox): what it last wrote on the list, and what the
// list held before it wrote it
let ticketSeat: { top: string; height: string; was: { top: string; height: string } } | null = null;
// the window's height and the lowest the board may stand in it, as the last fit saw them: a
// height-only resize is frozen, so the list's share is of the height the board was fitted to
let fitWindow = { height: 0, bottom: 0 };
const TICKET_BOX_HEAD = 0.125, TICKET_BOX_FOOT = 0.875;   // the list's top and bottom, as shares of the window's height
const TICKET_BOX_WAS = { top: 172.8, height: 512.64 };   // the stylesheet's own top and height, stage pixels
const MIN_TICKET_BOX = 120;   // a window so short that nothing fits still leaves the list a list
const CARD_WAS = { top: 51.84, height: 766.08 };   // the stylesheet's own place and height of the card, stage pixels
const PLUS_FOOT = 36.4;   // stage pixels from the list's foot to where the plus ends, 7.5 above the card's bottom when the list stands at the card's bottom minus this
const PLAYER_CLEAR = 1440 * 0.008;   // a star row: the room the starting layout leaves between the list's foot and the Spotify box
let respMode = "wide";
let phoneWanted = false;
let lastFitW: number | null = null;   // innerWidth at the last fit; a height-only resize keeps it
// the arrangeable regions, by id, used to measure how far the visible board
// actually reaches so the fit shrinks only as much as real content needs
const FIT_REGIONS = ["main", "rail", "tickets", "magic1", "magic2",
  "magic3", "magic4", "goalbox"];
// the two-pane split: the left plus middle group (tickets, player and the
// conversation) always shows; the right group only appears when the window is
// wide enough or by panning to it
const LEFT_MID_REGIONS = ["main", "rail", "tickets", "magic1"];
const RIGHT_REGIONS = ["magic2", "magic3", "magic4", "goalbox"];
// below this fit scale the whole board is no longer comfortably readable, so a
// narrower layout takes over. A small hysteresis band keeps the mode from
// flapping while the corner is dragged across the threshold.
const WIDE_FLOOR = 0.8, MODE_HYST = 0.04;
// the far right and foot of a set of visible regions, in stage-local design
// pixels. Hidden regions (visibility:hidden via region-off) and display:none
// regions do not count, so a board with no right column fits without their empty
// space, and a region a user dragged past the nominal canvas is still measured
// so it is not clipped. getBoundingClientRect is scaled, so divide by the scale
// on the stage right now to get design pixels.
function contentBounds(ids: string[]){
  const stage = document.getElementById("stage")!;
  const sr = stage.getBoundingClientRect();
  const S = stageScale || 1;
  let top = Infinity, right = 1, bottom = 1, any = false;
  for (const id of (ids || FIT_REGIONS)){
    const el = id === "main" ? document.querySelector("main") : document.getElementById(id);
    // region-off is the per-tab hide. Do NOT test computed visibility: the stage
    // is visibility:hidden with a transition until layout-ready, and a region
    // read mid-transition would look hidden and drop out of the measurement even
    // though it keeps its layout box. display:none regions have a zero-size box
    // and fall out through the size check below.
    if (!el || el.classList.contains("region-off")) continue;
    if (getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    any = true;
    top = Math.min(top, (r.top - sr.y) / S);
    right = Math.max(right, (r.right - sr.x) / S);
    bottom = Math.max(bottom, (r.bottom - sr.y) / S);
  }
  return { top: any ? top : 0, right, bottom, any };
}

// the inner edges the board must stay within, in screen pixels: the rounded app
// frame's own inner box (its border box less its border) pulled in by FRAME_CLEAR
// on the sides and bottom. The frame is fixed and inset from the window, so the
// window edges alone are the wrong bound: fitting to them lets the lowest region
// land on the window edge, past the frame line. When the frame is not measurable
// (before layout, or off the board) the window edges are the safe fallback.
function frameLimits(){
  const frame = document.getElementById("appframe");
  let left = 0, right = innerWidth, bottom = innerHeight;
  if (frame){
    const fr = frame.getBoundingClientRect();
    if (fr.width > 1 && fr.height > 1){
      const cs = getComputedStyle(frame);
      const bL = parseFloat(cs.borderLeftWidth) || 0;
      const bR = parseFloat(cs.borderRightWidth) || 0;
      const bB = parseFloat(cs.borderBottomWidth) || 0;
      left = fr.left + bL + FRAME_CLEAR;
      right = fr.right - bR - FRAME_CLEAR;
      bottom = fr.bottom - bB - FRAME_CLEAR;
    }
  }
  return { left, right, bottom };
}

// per project, which pane the two-pane view is showing. It is deliberately kept
// apart from the saved layout keys: it is a view offset, not an arrangement, so
// it never rewrites where a region lives.
function paneKey(){ return "pane." + activeProject; }
function getPane(){ return localStorage.getItem(paneKey()) === "1" ? 1 : 0; }
function setPane(p: number){
  if (p) localStorage.setItem(paneKey(), "1"); else localStorage.removeItem(paneKey());
  document.body.classList.add("resp-panning");   // slide, do not jump, on a toggle
  clearTimeout(setPane._t);
  setPane._t = setTimeout(() => document.body.classList.remove("resp-panning"), 320);
  fitStage();
}
let respHasRight = false;

function fitStage(){
  if (!FOCUS) return;
  const stage = document.getElementById("stage");
  if (!stage) return;
  // fit inside the rounded app frame, not the raw window: the frame is inset from
  // every edge, so a region fitted to the window bottom lands past the frame line.
  const lim = frameLimits();
  const availH = lim.bottom - STAGE_BAR;   // room from the stage top to the frame's inner foot
  // the list's own seat is lifted for the measure, so the fit never reads the
  // height it is about to be given from the scale it is about to find
  liftTicketSeat();
  const availW = lim.right - lim.left;     // room across the frame's inner width
  // measure the real content extent with the card's foot-clearance clamp lifted,
  // so the clamp seatPagePill applies afterwards can never feed back into the
  // scale. The card is the one region whose box seatPagePill shortens.
  const card = document.querySelector("main");
  const savedMax = card ? card.style.maxHeight : "";
  if (card) card.style.maxHeight = "";
  const all = contentBounds(FIT_REGIONS);
  const leftMid = contentBounds(LEFT_MID_REGIONS);
  const rightGrp = contentBounds(RIGHT_REGIONS);
  const cardBox = contentBounds(["main"]);
  if (card) card.style.maxHeight = savedMax;
  // a visible right region actually reaches past the left plus middle group; only
  // then is there something to pan to and an arrow to offer
  respHasRight = rightGrp.any && rightGrp.right > leftMid.right + 8;

  const heightScale = Math.min(1, availH / all.bottom);
  const prev = respMode;
  // The existing wide/two-pane fit remains the Mac's layout. The live phone
  // document covers it when the same portrait thresholds are crossed.
  const phone = MacPhoneView.portrait(innerWidth, innerHeight, leftMid.right, phoneWanted);
  phoneWanted = phone;
  window.macPhoneHost?.request(phone);
  const wideW = all.right * (WIDE_FLOOR + (prev === "wide" ? -MODE_HYST : MODE_HYST));
  respMode = respHasRight && innerWidth < wideW ? "twopane" : "wide";
  document.body.dataset.respMode = respMode;

  let scale, tx, ty;
  if (respMode === "twopane"){
    // near 6:5: keep the left plus middle group readable at a height-based scale
    // and expose a window over the same stage; the arrow pans it left or right.
    // Positions are never touched; this is purely a view transform.
    scale = Math.min(1, innerWidth / leftMid.right, heightScale);
    ty = Math.max(0, Math.min((availH - STAGE_H * scale) / 2, availH - all.bottom * scale));
    const pane = respHasRight ? getPane() : 0;
    // pane 0 shows the left plus middle from the left edge; pane 1 pans left so
    // the true right edge of the board sits at the window's right edge, which
    // keeps the conversation in the middle visible in both panes.
    tx = pane === 1 ? Math.min(0, innerWidth - all.right * scale) : 0;
  } else {
    // wide landscape: one uniform scale that fits the whole visible board inside
    // the usable window, never enlarged past 1:1. Fitting the actual content, not
    // the nominal 900px canvas, keeps a 1440x900 window at full size while still
    // showing every region after leaving fullscreen instead of clipping the foot.
    scale = Math.min(1, availW / all.right, availH / all.bottom);
    // center the whole 1440x900 canvas in the window (the frame is centered in the
    // window too), so a normal board does not shift sideways. availH reserves the
    // frame's inner bottom and the right edge is clamped to the frame too. Keep
    // the original zero translation floor so already-fitting content retains its
    // horizontal position instead of shifting by the frame inset.
    tx = Math.max(0, Math.min((innerWidth - STAGE_W * scale) / 2, lim.right - all.right * scale));
    ty = Math.max(0, Math.min((availH - STAGE_H * scale) / 2, availH - all.bottom * scale));
  }
  // a window shorter than the board seats its foot on the frame, which leaves
  // less space under the card than over it. Then the board rises until the
  // two are equal, never so far that a region goes under the bar. A board
  // that already has more space under the card, full screen among them,
  // keeps its place. Both modes: the two-pane view only pans sideways.
  if (cardBox.any){
    const even = (innerHeight - STAGE_BAR - (cardBox.top + cardBox.bottom) * scale) / 2;
    ty = Math.min(ty, Math.max(even, -all.top * scale));
  }
  stageScale = scale; stageTx = tx; stageTy = ty;
  fitWindow = { height: innerHeight, bottom: lim.bottom };
  stage.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  lastFitW = innerWidth;
  // slide the window-wide star field so its phase matches the stage's origin,
  // half a step back so its stars land on the steps (the star field's rule)
  document.body.style.backgroundPosition =
    `calc(${tx}px - var(--step) / 2) calc(${STAGE_BAR + ty}px - var(--step) / 2)`;
  applyRespNav();   // show or hide the pan arrow for the current mode and pane
  seatPagePill();   // the stage's foot has moved, and the pill sits against it
  seatTicketBox();  // the window's height as fitted is settled, and the list stands at its share of it
  magicSync();      // and the card's magic box follows the card, or goes in the phone view
  queueFatCaret();  // every refit moves the card, so the block cursor measures its spot again
}

// the ticket list's height and place: its top stands TICKET_BOX_HEAD of the window's
// height down and its bottom TICKET_BOX_FOOT of it (12.5 and 87.5 percent, so 75 percent
// tall), whatever the stage's scale is, and no further up or down than the window
// leaves it (the bar's foot and the frame's foot, each FRAME_CLEAR clear), so it never
// leaves the window: a window too short for that height gives it the most that stays
// inside. the list's width is still the stylesheet's (24 percent of a 1512 window).
// what is under it, the section names, the pinned strip, the rows and the plus after
// them (which stands under the list's foot, outside this height, as it always
// has), keep their own rules, and the rows' glides, fade and scroll are the list's own.
// a tab whose list was arranged by hand (a place or size saved that is not the
// stylesheet's own, which is what every tab held before the list was seated) keeps
// that arrangement and is not seated. a seat is a stage length, in 64ths of a
// pixel as the browser lays them out. it is seen again on every fit. the height
// it is a share of is the window's as the last fit saw it, so a drag of the
// window's height alone, which the fit leaves frozen, moves nothing here either.
// while the card stands at its own place and size, the list's foot is also capped at the
// card's bottom less PLUS_FOOT (36.4 stage pixels), so the plus under it never ends lower
// than 7.5 stage pixels above the card's bottom. a card moved up or down, or made taller or shorter, by hand is never read.
// the Spotify box (magic box 1), on screen under the list's top and across the
// list, is a foot too: the list stops a star row above it (PLAYER_CLEAR), as the
// starting layout has them, and keeps its top, so a list taller than the one that
// layout was drawn for never covers it
function liftTicketSeat(){
  const box = document.getElementById("tickets");
  if (!box || !ticketSeat) return;
  if (box.style.top === ticketSeat.top && box.style.height === ticketSeat.height){
    box.style.top = ticketSeat.was.top;
    box.style.height = ticketSeat.was.height;
  }
  ticketSeat = null;
}
function seatTicketBox(){
  const box = document.getElementById("tickets");
  if (!FOCUS || !box) return;
  liftTicketSeat();
  const was = { top: box.style.top, height: box.style.height };
  const arranged = (value: string, own: number) => value !== "" && Math.abs(parseFloat(value) - own) > 0.01;
  if (arranged(was.top, TICKET_BOX_WAS.top) || arranged(was.height, TICKET_BOX_WAS.height)) return;
  if (box.classList.contains("region-off") || getComputedStyle(box).display === "none") return;
  const stage = document.getElementById("stage");
  const S = stageScale;
  if (!stage || !(S > 0) || !(fitWindow.height > 0)) return;
  const head = Math.max(TICKET_BOX_HEAD * fitWindow.height, STAGE_BAR + FRAME_CLEAR);
  let foot = Math.min(TICKET_BOX_FOOT * fitWindow.height, fitWindow.bottom);
  const player = document.getElementById("magic1");
  if (player && !player.classList.contains("region-off") && getComputedStyle(player).display !== "none"){
    const pr = player.getBoundingClientRect(), lr = box.getBoundingClientRect();
    if (pr.height >= 1 && pr.top > head && pr.left < lr.right && pr.right > lr.left)
      foot = Math.min(foot, pr.top - PLAYER_CLEAR * S);
  }
  // the plus stands under the list's foot, and the card's bottom does not follow the window's
  // height as the list does: the list's foot goes no lower than the card's bottom less PLUS_FOOT,
  // so the plus never ends lower than 7.5 stage pixels above the card's bottom. only for a card
  // at its own place and size, checked as the list's own is: one moved up or down, or made taller or shorter, by hand is not read
  const card = document.querySelector("main");
  const own = (value: string, at: number) => value === "" || Math.abs(parseFloat(value) - at) <= 0.01;
  if (card && own(card.style.top, CARD_WAS.top) && own(card.style.height, CARD_WAS.height)
      && !card.classList.contains("region-off") && getComputedStyle(card).display !== "none"){
    const cr = card.getBoundingClientRect();
    if (cr.height >= 1) foot = Math.min(foot, cr.bottom - PLUS_FOOT * S);
  }
  const tall = Math.max(foot - head, MIN_TICKET_BOX);
  const origin = stage.getBoundingClientRect().y;
  const q = (v: number) => Math.round(v * 64) / 64;
  box.style.top = q((head - origin) / S) + "px";
  box.style.height = q(tall / S) + "px";
  ticketSeat = { top: box.style.top, height: box.style.height, was };
}

// the edge arrow that pans between the two panes. It only exists when the mode
// is two-pane and a visible right region lies beyond the first pane; if the
// right side is hidden or moved into the first pane, the arrow and any stale
// pane state go away.
const respNav = document.createElement("button");
respNav.id = "respnav";
respNav.type = "button";
respNav.setAttribute("aria-label", "show the other side of the board");
respNav.addEventListener("click", () => setPane(getPane() ? 0 : 1));
if (document.body) document.body.appendChild(respNav);
function applyRespNav(){
  const show = FOCUS && respMode === "twopane" && respHasRight;
  if (!show){
    respNav.style.display = "none";
    // a pane that can no longer be reached must not stick around as saved state
    if (!respHasRight && localStorage.getItem(paneKey())) localStorage.removeItem(paneKey());
    return;
  }
  const pane = getPane();
  respNav.style.display = "";
  respNav.classList.toggle("toright", pane === 0);
  respNav.classList.toggle("toleft", pane === 1);
  respNav.textContent = pane === 0 ? "›" : "‹";   // › or ‹
  respNav.dataset.tip = pane === 0 ? "Right Side" : "Left Side";
}

// The board fits on load, on entering focus, and whenever the WIDTH changes or
// the window enters or leaves fullscreen. A height-only resize is frozen on
// purpose: the user asked that nothing move or rescale when the window is only
// made shorter, even if that clips the board's foot, because Chrome cannot be
// stopped from shrinking the window and reacting to every height change looks
// worse than a stable board.
// A detected native fullscreen transition arms a short SETTLING window. Native
// macOS fullscreen animates the window to its final size over several frames,
// and the (display-mode: fullscreen) flip fires MID-animation, so a single fit
// on that flip lands on an intermediate height; the later final-height resize
// arrives at the SAME width (enter from a maximized window, or leave back to
// one, only changes height) and the width freeze below would drop it, leaving
// the board fitted to the wrong size until a reload or a width change (this
// exact ordering, dm-change at an intermediate height then a same-width resize
// to the final height, was captured on the real window). While the settle is
// armed, resizes refit even at constant width, and it stays armed until the size
// has stopped changing for FS_SETTLE_QUIET_MS or the FS_SETTLE_MAX_MS hard cap,
// then does one final authoritative fit and disarms. It is armed ONLY by a real
// fullscreen transition, so an ordinary vertical drag never triggers it and the
// height-only freeze still holds.
// FS_SETTLE_QUIET_MS is a bounded heuristic: a stretch with no size change is
// TREATED as the transition having settled. It does not read the OS animation
// clock, so the hard cap below is the real guarantee that the settle always ends.
const FS_SETTLE_QUIET_MS = 160;   // no size change for this long => treat as settled
const FS_SETTLE_MAX_MS = 1200;    // absolute upper bound on one transition's settling
let fsSettling = false;
let fsQuietTimer = 0, fsCapTimer = 0;
function fsSettleDisarm(){
  if (!fsSettling) return;
  fsSettling = false;
  clearTimeout(fsQuietTimer); clearTimeout(fsCapTimer);
  fitStage();   // final fit at the settled size
}
function fsSettleBumpQuiet(){
  clearTimeout(fsQuietTimer);
  fsQuietTimer = setTimeout(fsSettleDisarm, FS_SETTLE_QUIET_MS);
}
function fsSettleArm(){
  if (!fsSettling){
    fsSettling = true;
    clearTimeout(fsCapTimer);
    fsCapTimer = setTimeout(fsSettleDisarm, FS_SETTLE_MAX_MS);
  }
  fsSettleBumpQuiet();
  fitStage();   // fit to the current (possibly intermediate) size right away
}
function onViewportResize(){
  if (!FOCUS) return;
  // while a fullscreen transition is settling, follow the animating size past
  // the width freeze so the FINAL height is the one the board fits to
  if (fsSettling){ fitStage(); fsSettleBumpQuiet(); return; }
  // A height-only drag keeps landscape geometry, but may cross the phone's
  // aspect boundary. Its hidden landscape boxes remain measurable.
  const phone = MacPhoneView.portrait(innerWidth, innerHeight,
    contentBounds(LEFT_MID_REGIONS).right, phoneWanted);
  if (phone !== phoneWanted) { phoneWanted = phone; window.macPhoneHost?.request(phone); }
  // the app told us this window is full screen: its leaving shrinks the height
  // only, so refit at once instead of waiting for the half-second settle check
  if (appFullScreen){ fitStage(); return; }
  if (lastFitW !== null && innerWidth === lastFitW) return;   // landscape height-only: freeze
  fitStage();
}
addEventListener("resize", onViewportResize);
// the desktop app says when its window enters or leaves full screen (a browser
// and the phone never send these, so they behave exactly as before)
let appFullScreen = false;
addEventListener("facilitator-window-fullscreen", () => { appFullScreen = true; });
// leaving: refit at once, then keep following the shrinking size until it stops changing. the
// word also comes after each load in a plain window, which leaves nothing to follow, so only a
// window that was full screen arms the settle and a height-only resize stays frozen after a load
addEventListener("facilitator-window-windowed", () => {
  const leaving = appFullScreen;
  appFullScreen = false;
  if (leaving && FOCUS) fsSettleArm();
});
// Leaving native macOS fullscreen does not fire fullscreenchange and leaves
// document.fullscreenElement null, and it can return to a window of the SAME
// width (only the height drops), so the width-keyed resize above would freeze
// and the foot would stay clipped. Chrome does flip the (display-mode:
// fullscreen) media feature on native macOS fullscreen and fires its change
// event on both enter and exit, so this arms the settle on that transition even
// when the width does not change. It only fires on a real fullscreen transition,
// never on a manual vertical drag, so the height-only freeze is preserved.
try {
  const fsq = matchMedia("(display-mode: fullscreen)");
  const onFs = () => fsSettleArm();
  if (fsq.addEventListener) fsq.addEventListener("change", onFs);
} catch (e) {}

// the copy button on fenced blocks: one click puts the block's text on the
// clipboard; the icon is the standard two-sheets copy glyph, drawn inline
const COPY_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const COPIED_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 10 18.5 20 6"/></svg>';
document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const b = e.target.closest?.(".copybtn");
  if (!b) return;
  e.stopPropagation();
  const code = b.parentElement!.querySelector("code");
  navigator.clipboard.writeText(code ? code.textContent : "").then(() => {
    b.innerHTML = COPIED_ICON;
    setTimeout(() => { b.innerHTML = COPY_ICON; }, 1200);
  }).catch(() => {});
});
// the download button on a picture, in a card's words or a box: one click saves the picture
document.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
  const b = e.target.closest?.(".dlbtn");
  if (!b) return;
  e.stopPropagation();
  CardMarkdown.downloadPicture(b);
});
fitStage();

// every region on the canvas moves: hold Option and drag; positions snap to
// the star lines and persist per project. a step is half the drawing's star
// pitch, for finer sizes, so the lines are the drawing's own and one halfway
// between each two. they are whole steps counted from the first, a step in
// from the edge, as the old lines were counted, so a place saved on an old
// line comes back as the very same number
const GRID = 1440 * 0.008 / 2;     // one step on the stage, half the star pitch
const onStar: (v: number) => number = v => Math.round((v - GRID) / GRID) * GRID + GRID;   // nearest star line
const REGION_SEL = "main, #rail, #tickets, #magic1, #magic2, #magic3, #magic4, #goalbox";
function regionId(el: Element){ return el.tagName === "MAIN" ? "main" : el.id; }
// the regions on the page now, the same boxes REGION_SEL names, found by id. a
// search by that selector visits every element of a page that holds a thousand
// cards, about 22 ms of every project switch, and a box the file navigator has
// taken off a tab is simply not found. main is the one element of its tag, kept
// once it is found
let regionMain: HTMLElement | null = null;
function regionEls(){
  if (!regionMain?.isConnected) regionMain = document.querySelector<HTMLElement>("main");
  const found: HTMLElement[] = regionMain ? [regionMain] : [];
  for (const id of ["rail", "tickets", "magic1", "magic2", "magic3", "magic4", "goalbox"]){
    const el = document.getElementById(id);
    if (el) found.push(el);
  }
  return found;
}
// each tab keeps its own layout, and a tab that has never been arranged at all
// starts from the facilitator tab's; the first drag or resize inside a tab
// writes that tab's own key and it stops inheriting, so tabs stay independent.
// the inheriting is all or nothing on purpose: mixing one tab's saved size with
// another tab's saved position puts boxes on top of each other
function layoutSource(){
  if (!dragEnabled) return null;
  for (const el of regionEls()){
    const id = regionId(el);
    if (settingsStore.getItem("pos." + activeProject + "." + id) ||
        settingsStore.getItem("size." + activeProject + "." + id)) return activeProject;
  }
  return "facilitator";
}
// the top right region changed hands: the to-do box became magic box 2, and the
// old magic box 2 became magic box 3. saved layouts are keyed by region id, so
// the stored keys are renamed once to match, or both boxes land in the wrong
// place for anyone who had arranged them
const MAGIC_RENAME = "magicrename.1";
function renameMagicLayouts(){
  if (!dragEnabled || settingsStore.getItem(MAGIC_RENAME)) return;
  settingsStore.setItem(MAGIC_RENAME, "1");
  const move = (from: string, to: string) => {
    const hits = [];
    for (let i = 0; i < settingsStore.length; i++){
      const k = settingsStore.key(i);
      const m = k && new RegExp("^(pos|size)\\.(.+)\\." + from + "$").exec(k);
      if (m) hits.push([k, m[1] + "." + m[2] + "." + to]);
    }
    for (const [oldK, newK] of hits){
      const v = settingsStore.getItem(oldK);
      settingsStore.removeItem(oldK);
      if (v !== null) settingsStore.setItem(newK, v);
    }
  };
  move("magic2", "magic3");   // has to run before the next line
  move("todobox", "magic2");
}

// one time, on the first load after this shipped: every tab that was already
// arranged gets the facilitator tab's layout copied into its own keys, so all
// the tabs start out matching. tabs still save their own layout after this, so
// they stay independent. the old values are kept under layoutbak. in case the
// copy is not wanted
const LAYOUT_SYNC = "layoutsync.1";
// Capture this before syncLayoutsOnce writes its first-run key below. Browsers
// that already used this board keep their current visible regions; new lanes
// opened after this change use the smaller default.
const HAD_LEGACY_LAYOUT = !!settingsStore.getItem(LAYOUT_SYNC);
function syncLayoutsOnce(){
  if (!dragEnabled || settingsStore.getItem(LAYOUT_SYNC)) return;
  settingsStore.setItem(LAYOUT_SYNC, "1");
  settingsStore.setItem(VISIBILITY_MIGRATION, "1");
  settingsStore.setItem(PLAYER_VISIBILITY_MIGRATION, "1");
  const lanes = new Set();
  for (let i = 0; i < settingsStore.length; i++){
    const m = /^(?:pos|size)\.([^.]+)\./.exec(settingsStore.key(i) || "");
    if (m && m[1] !== "facilitator") lanes.add(m[1]);
  }
  for (const lane of lanes){
    for (const el of document.querySelectorAll(REGION_SEL)){
      const id = regionId(el);
      for (const kind of ["pos", "size"]){
        const mine = kind + "." + lane + "." + id;
        const old = settingsStore.getItem(mine);
        if (old !== null) settingsStore.setItem("layoutbak." + mine, old);
        const src = settingsStore.getItem(kind + ".facilitator." + id);
        if (src !== null) settingsStore.setItem(mine, src);
        else settingsStore.removeItem(mine);
      }
    }
  }
}
// the panel tab had its goal box and its goal rail taken off in the
// stylesheet, before the cross existed. that goes into the same store the cross
// writes, so the cross can put them back like anything else
const HIDE_SEED = "hideseed.1";
function seedHiddenOnce(){
  if (settingsStore.getItem(HIDE_SEED)) return;
  if (!P3_LANE) return;
  settingsStore.setItem(HIDE_SEED, "1");
  settingsStore.setItem("hide." + P3_LANE + ".goalbox", "1");
  settingsStore.setItem("hide." + P3_LANE + ".rail", "1");
}

const DEFAULT_HIDDEN_REGIONS = new Set(["rail", "magic1", "magic2", "magic3", "magic4", "goalbox"]);
const VISIBILITY_MIGRATION = "layoutvisibility.1";
// magic box 1 joined the default-hidden set after the pass above had already run
// in browsers that were using the board, so it gets a pass of its own
const PLAYER_VISIBILITY_MIGRATION = "layoutvisibility.2";
function hadLegacyVisibility(project: string){
  // the open tab, the ticket view and the view page are this window's own and
  // stay in its storage; the places, sizes and hides are the board's
  if (project === "facilitator" || localStorage.getItem("activeproj") === project ||
      localStorage.getItem("tikview." + project) || localStorage.getItem("activepage." + project))
    return true;
  for (const id of ["main", "rail", "tickets", "magic1", "magic2", "magic3", "magic4", "goalbox"]){
    if (["pos", "size", "hide"].some(kind => settingsStore.getItem(kind + "." + project + "." + id)))
      return true;
  }
  return false;
}
function migrateLegacyVisibility(){
  if (settingsStore.getItem(VISIBILITY_MIGRATION)) return;
  if (HAD_LEGACY_LAYOUT){
    for (const project of validActiveProjectIds){
      if (!hadLegacyVisibility(project)) continue;
      for (const id of DEFAULT_HIDDEN_REGIONS){
        if (!settingsStore.getItem("hide." + project + "." + id))
          settingsStore.setItem("show." + project + "." + id, "1");
      }
    }
  }
  settingsStore.setItem(VISIBILITY_MIGRATION, "1");
}
// a tab that was already showing magic box 1 keeps showing it. only a show key is
// added, and only where the tab has neither a hide nor a show for the box; saved
// places, sizes and hides are never read or written here
function migratePlayerVisibility(){
  if (settingsStore.getItem(PLAYER_VISIBILITY_MIGRATION)) return;
  if (HAD_LEGACY_LAYOUT){
    for (const project of validActiveProjectIds){
      if (!hadLegacyVisibility(project)) continue;
      if (!settingsStore.getItem("hide." + project + ".magic1") &&
          !settingsStore.getItem("show." + project + ".magic1"))
        settingsStore.setItem("show." + project + ".magic1", "1");
    }
  }
  settingsStore.setItem(PLAYER_VISIBILITY_MIGRATION, "1");
}
// once per browser, a file navigator box put away on the board's own tab comes
// back. the hide key goes and the saved place and size stay, so it returns where
// it was. run after the mount map is known; the cross works as before after it
const NAVIGATOR_RESTORE = "navrestore.1";
function restoreOwnNavigatorOnce(){
  if (settingsStore.getItem(NAVIGATOR_RESTORE)) return;
  const mount = FILENAV_MOUNTS["facilitator"];
  if (mount) settingsStore.removeItem("hide.facilitator." + mount.box);
  settingsStore.setItem(NAVIGATOR_RESTORE, "1");
}
function regionHidden(project: string, id: string){
  // an explicit hide always wins: a box the reader put away by hand stays away
  // even when it is this lane's configured file navigator, and the reader is
  // told rather than having that choice quietly overwritten
  if (settingsStore.getItem("hide." + project + "." + id)) return true;
  // a lane's configured file navigator is on screen by default, like the three
  // default elements and unlike the other default-hidden boxes. the box it
  // mounts in is the reader the board named for this lane, so it is shown without
  // a reveal. read from the mount map, so no lane id is written here and a lane
  // with no configured reader keeps the plain default layout
  const mount = FILENAV_MOUNTS[project];
  if (mount && mount.box === id) return false;
  return DEFAULT_HIDDEN_REGIONS.has(id) &&
    !settingsStore.getItem("show." + project + "." + id);
}

function applySavedLayout(){
  if (!projectReady) return;
  // a box that belongs to the file navigator is put on this tab or taken off it
  // first, so everything below only ever sees the boxes this tab really has.
  // the edit handles are pinned to the boxes that were there when edit mode
  // went on, so a box that just arrived or left gets them rebuilt
  if (fileNavBoxes() && editMode) buildHandles();
  const src = layoutSource();
  // which tab is open, for the stylesheet: a tab can drop boxes it has no use
  // for without touching any other tab
  document.body.dataset.lane = activeProject!;
  for (const el of regionEls()){
    // Visibility belongs to this tab, unlike inherited position and size.
    el.classList.toggle("region-off", regionHidden(activeProject!, regionId(el)));
    const saved = src ? settingsStore.getItem("pos." + src + "." + regionId(el)) : null;
    if (saved){
      try {
        const p = JSON.parse(saved);
        // saved offsets from before the finer grid land off the star lines;
        // re-snap on the way in so a dragged box still spans dot to dot
        el.style.left = onStar(p.x) + "px";
        el.style.top = onStar(p.y) + "px";
      } catch (e) {}
    } else {
      el.style.left = "";
      el.style.top = "";
    }
    const sz = src ? settingsStore.getItem("size." + src + "." + regionId(el)) : null;
    if (sz){
      try {
        const p = JSON.parse(sz);
        el.style.width = p.w + "px";
        el.style.height = p.h + "px";
      } catch (e) {}
    } else {
      el.style.width = "";
      el.style.height = "";
    }
  }
  document.body.classList.add("layout-ready");
  // regions may have just been shown, hidden, moved or resized, or a different
  // tab's layout applied, so refit: this keeps every visible region on screen
  // and reseats the pill. It is a content change, not a height resize, so the
  // freeze rule does not apply here.
  fitStage();
}
// another window's turn of a setting, once this one has fetched it from the
// board: the order of the cards waiting on the reader is drawn again with the
// new value
if (settingsStore.onChange) settingsStore.onChange(keys => {
  try {
    if (keys.includes("waitnewest") && lastState) renderCarousel(lastState);
  } catch (e) {
    if (typeof reportProblem === "function") reportProblem("render", e);
  }
});
let dragging: BoardDrag | null = null;
let dragEnabled = true;    // hold Option and drag a box to move it; snaps to the grid
const mouse = { x: 0, y: 0 };   // the resize hotkey targets the box under the cursor
addEventListener("pointermove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener<"pointerdown", Targeted<PointerEvent>>("pointerdown", e => {
  if (!FOCUS || !dragEnabled || !e.altKey) return;
  const el = e.target.closest(REGION_SEL);
  if (!el) return;
  e.preventDefault();
  const r = el.getBoundingClientRect();
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  // positions are stage-local; subtract the stage's origin so the box lands
  // under the cursor no matter where the fixed stage is centered
  dragging = { el, dx: e.clientX - r.x, dy: e.clientY - r.y, sx: sr.x, sy: sr.y, x: 0, y: 0 };
  document.body.classList.add("dragging");
});
addEventListener("pointermove", e => {
  if (!dragging) return;
  // the pointer delta is in screen pixels; divide by the stage scale to move the
  // box the right number of stage-local pixels while the stage is scaled down
  dragging.x = Math.max(GRID, onStar((e.clientX - dragging.dx - dragging.sx) / stageScale));
  dragging.y = Math.max(GRID, onStar((e.clientY - dragging.dy - dragging.sy) / stageScale));
  dragging.el.style.left = dragging.x + "px";
  dragging.el.style.top = dragging.y + "px";
});
addEventListener("pointerup", () => {
  if (!dragging) return;
  settingsStore.setItem("pos." + activeProject + "." + regionId(dragging.el),
    JSON.stringify({ x: dragging.x, y: dragging.y }));
  // the ticket list as the seat stood it (seatTicketBox) is arranged by hand from
  // here on, so it keeps the height it was let go at: saved with its place, it
  // comes back after a reload as it was dropped, not at the stylesheet's height
  if (ticketSeat && regionId(dragging.el) === "tickets")
    settingsStore.setItem("size." + activeProject + ".tickets",
      JSON.stringify({ w: parseFloat(dragging.el.style.width) || parseFloat(getComputedStyle(dragging.el).width),
        h: parseFloat(dragging.el.style.height) }));
  document.body.classList.remove("dragging");
  if (regionId(dragging.el) === "main") seatTicketBox();   // the list's foot reads the card's place
  dragging = null;
});

// on-canvas edit mode. while it is on, a plain drag moves a region and the
// small squares on its edges resize it; everything snaps to the same star grid
// and saves under the same keys as the option gestures, which keep working in
// both modes. the bar has no control for it any more, so only a direct call to
// setEditMode(true) turns it on
let editMode = false;
let editPending: BoardEditPress | null = null;    // pointerdown seen; becomes a drag only after real movement
let sizing: BoardSizing | null = null;
let squelchClick = false;  // a drag just ended; swallow the click it produced
const handleLayer = document.createElement("div");
handleLayer.id = "edithandles";
document.getElementById("stage")!.appendChild(handleLayer);
let handleItems: { el: Element; dir: string; hd: HTMLDivElement }[] = [];
let killItems: { el: Element; kill: HTMLButtonElement }[] = [];
let handleRaf = 0;
// the cross on each box while edit mode is on. hiding is per tab and never
// inherited from another tab, so putting a box away here leaves every other tab
// exactly as it was
function toggleRegionHidden(id: string){
  const key = "hide." + activeProject + "." + id;
  const show = "show." + activeProject + "." + id;
  if (regionHidden(activeProject!, id)){
    settingsStore.removeItem(key);
    settingsStore.setItem(show, "1");
  } else {
    settingsStore.removeItem(show);
    settingsStore.setItem(key, "1");
  }
  applySavedLayout();
}
const HANDLE_CURSOR: Record<string, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize",
  sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
function setEditMode(on: boolean){
  if (!FOCUS) return;
  if (on && !onBoardPage()) return;   // no board on this page, nothing to arrange
  editMode = on;
  document.body.classList.toggle("editmode", on);
  if (on){
    buildHandles();
    trackHandles();
  } else {
    cancelAnimationFrame(handleRaf);
    handleLayer.textContent = "";
    handleItems = [];
    killItems = [];
    editPending = null;
    sizing = null;
  }
}

// ---- the update ------------------------------------------------------------
// the pop-up that asks whether to update and the progress view after a yes
// (updateView in card-logic.js), put up by the board's readings: update.offer
// while a newer version waits for a yes, update.running while an update runs,
// started here or in another window. nothing goes up while the onboarding
// covers the board. in the Facilitator app, whose window has the app's bridge
// (board-preload.js), the readings also put up the downloaded update's "Update
// ready" box, with Restart now and Later, at a quiet moment: the board says nothing
// of any agent runs, the person's hands have been still (below) and no other
// screen of the page is up
// the person's hands, for the downloaded app's ready box: when a key was last pressed,
// any key in any box, and speech to text, which counts as pressing for as long as a
// reply box listens and from the moment it lets go
let handsAt = 0;
// a key pressed where this page does not hear it itself: in an agent's page in the magic box, which says
// each key typed in it (magicView's key hook)
function handsKeyed(){
  handsAt = Date.now();
}
document.addEventListener("keydown", () => { handsAt = Date.now(); }, true);
// a key pressed in the app's terminal, which the page cannot see, is told to it by the app (board-preload.js)
document.addEventListener("facilitator-terminal-key", () => { handsAt = Date.now(); });
function handsNote(on: boolean){
  if (!on) handsAt = Date.now();
}
const updates = updateView(document.body, {
  ask: () => fetch("/update", { cache: "no-store", signal: AbortSignal.timeout(2000) })
    .then(r => (r.ok ? r.json() : null)).catch<null>(() => null),
  // a 409 is an update another window started: this one shows it too
  start: () => fetch("/update", { method: "POST" })
    .then(r => r.json().then(answer => ({ ...answer, ok: r.ok || r.status === 409 })))
    .then(answer => (answer.ok ? answer : { ok: false, error: "The board could not start the update." }))
    .catch<null>(() => null),
  later: () => fetch("/update/later", { method: "POST" }).catch(() => {}),
  reload: () => location.reload(),
  // ms since the last key pressed or speech to text; 0 while a reply box listens
  hands: () => (restart.listening() ? 0 : Date.now() - handsAt),
  // the restart cover, a reload onto new files, or another pop-up of the page (the settings,
  // a report, a crash notice) is up; the update's own veil is not another. the phone view
  // holding the window covers it too: its page has the keys and the screen, and the box
  // would stand inert behind it
  covered: () => restart.root.classList.contains("on") || restart.reloading()
    || !!document.querySelector(".qn-veil.open:not(.up-veil), .cm-veil.open") || !!window.macPhoneHost?.active(),
  // Restart now is the app's: only its window has the bridge
  ...(window.facilitatorApp ? { restart: () => window.facilitatorApp!.restartForUpdate() } : {}),
});
function updateWatch(state: BoardReading){
  updates.see(state.update, !!state.onboarding || !!onboard.frame || setupCover.isOpen() || appMoves.isOpen());
  // the update's progress coming up over a cover that was up puts the cover away:
  // one screen at a time
  restart.recheck();
}

// ---- the downloads the agents wait on ----------------------------------------
// the cover over the whole board while the operator downloads a copy of an agent
// that no agent of its kind can start without (setupView in card-logic.js), put
// up by the board's readings (setup) and gone by itself once the copies are
// there. it never stands over the onboarding, nor while the update's pop-up or
// progress is up or the phone view, whose own page puts it up, holds the window
const setupCover = setupView(document.body, {
  again: () => fetch("/setup/again", { method: "POST" }).then(r => r.status).catch(() => 0),
  refresh: () => poll(),
});
function setupWatch(state: BoardReading){
  setupCover.see(state.setup, !!state.onboarding || !!onboard.frame || updates.mode() !== "shut" || appMoves.isOpen() ||
    document.body.classList.contains("phoneview-active"));
}

// ---- the move into the Mac app -------------------------------------------------
// the cover over the whole board while this Chrome-version board moves into the Mac app
// (appMoveView in card-logic.js), put up by the board's readings (appMove) from the moment the
// update asks for it. it stands over every screen of the page, the board's own "not answering"
// line and the restart cover included, which stay back while it shows, so the person sees the
// move and its last message and not a board that went quiet; and it holds back the update's
// pop-up and the downloads' cover, one screen at a time. only the Mac board's page has it: the
// phone's page does not, so it stands over the Mac's narrow view too, which shows the phone's page.
// its own watch asks the port (GET /app-move) once the app is opened, since the board these
// readings come from is stopped for the app's
const appMoves = appMoveView(document.body, {
  ask: () => fetch("/app-move", { cache: "no-store", signal: AbortSignal.timeout(2000) })
    .then(async r => ({ status: r.status, body: r.ok ? await r.json() : null })).catch<null>(() => null),
  again: () => fetch("/app-move/again", { method: "POST" }).then(r => r.status).catch(() => 0),
  refresh: () => poll(),
});
function appMoveWatch(state: BoardReading){
  appMoves.see(state.appMove, !!state.onboarding || !!onboard.frame);
}

// ---- speech to text --------------------------------------------------------
// holding the space bar in a card's reply box, or holding the card's
// paperclip, talks into the box (dictation.js), on the large card in either
// layout and on the small card of magic box 2, which has a reply box and no
// paperclip. while the large card's box listens its paperclip is the record
// button, and a click on it stops the listening; the small card has no
// paperclip, so it has no record button. it is armed by the board's reading
// alone (speechWatch): while the reading says no speech to text key is kept,
// none of its listeners is on the page, and the space bar and the paperclip do
// exactly what they did before. a line it has for the person stands for a few
// seconds as a small notice (showNotice, in card-logic.js), the way a tap the board
// refused is said (flagNote); the small card's line goes the same way (projNote)
// the small card's reply box a hold listens into, or null for the large card's
const miniTarget = (to: DictationTarget) => {
  const mini = miniEls[to.box];
  return mini && mini.ta === to.ta ? mini : null;
};
const dictation = typeof Dictation === "object" && Dictation ? Dictation.wire({
  platform: "mac",
  focusedBox: () => {
    for (const [id, el] of Object.entries(els)) if (ComposeFormat.focused(el.ta)) return { box: id, ta: el.ta };
    for (const [id, el] of Object.entries(miniEls)) if (ComposeFormat.focused(el.ta)) return { box: id, ta: el.ta };
    return null;
  },
  // while the card's name is being typed the paperclip is left as it is
  clipBox: clip => {
    for (const [id, el] of Object.entries(els))
      if (el.clip === clip) return el.titleEl.isContentEditable ? null : { box: id, ta: el.ta };
    return null;
  },
  recordButton: to => (els[to.box] && els[to.box].ta === to.ta ? els[to.box].clip : null),
  // the card on show where the reply box is: the small card walks its own
  shown: to => (miniTarget(to) ? miniId : shownId),
  // a line that goes with "Report to developer" (the provider could not transcribe, or the
  // listening ended for a reason the person cannot act on) carries the button after it.
  note: (to, text, report) => {
    const fields = report ? { step: "speech to text: " + report, reason: text, error: "speech problem kind: " + report } : null;
    if (miniTarget(to)) { projNote(text, fields); return; }
    showNotice(text, { report: fields, source: "flag:" + to.box });
  },
  // the page reloading itself onto new files waits while a reply box listens
  listens: on => { handsNote(on); restart.listens(on); },
  // each piece of audio posted while the person talks counts toward the active minutes
  talked: () => activityTouch(),
  // the soft sounds of the microphone turning on and off play on the reply chime's audio
  // context and are silenced by its speaker on the bar
  chimeContext: () => { chimeEnsure(); return chimeCtx; },
  muted: () => chimeMuted(),
}) : null;
function speechWatch(state: BoardReading){
  if (dictation){
    dictation.use(state.speech ? state.speech.provider : "");
    dictation.setOn(!!state.speech);
  }
}
// the page's word to the hold behind a cover (coverHold, card-logic.js), once: the reply box that has the
// caret, the large card's or the small card's, and how to end a listening
coverHold.page({
  box: () => {
    for (const el of [...Object.values(els), ...Object.values(miniEls)]) if (ComposeFormat.focused(el.ta)) return el.ta;
    return null;
  },
  quiet: () => { dictation?.stop("cover"); },
});
// the minutes this page is in front and touched, told to the board (card-logic.js)
activityStart();

// ---- settings --------------------------------------------------------------
// the board's own choices for this browser, on one page over the whole window,
// opened by the mark on the bar. the page itself is the shared one in
// card-logic.js, built from the groups in #setsrc. it puts itself away from the
// red window button and on escape, and an Escape it spends is not heard by the
// board, which leaves the card selected. every control in it writes straight
// through to the thing it names
{
  const btn = document.getElementById("setbtn")!;
  const format = document.getElementById<HTMLInputElement>("setformat")!;
  // whether the board sends its daily usage counts (usage_counts.py): one of
  // the board's settings, on unless it says "0", so every window and the
  // phone's drawer show the same choice
  const usage = document.getElementById<HTMLInputElement>("setusage")!;
  const sharing = () => settingsStore.getItem("usagecounts") !== "0";
  // whether the operator's agents put the facilitator.build co-author line on their new commits
  // (coauthor.py of the operator): the board's coauthor setting, on unless it says "0"
  const coauthor = document.getElementById<HTMLInputElement>("setcoauthor")!;
  const crediting = () => settingsStore.getItem("coauthor") !== "0";
  // whether the board looks for updates and asks about them (the update in
  // server.py): the board's updatecheck setting, on unless it says "0"
  const updateCheck = document.getElementById<HTMLInputElement>("setupdates")!;
  const checking = () => settingsStore.getItem("updatecheck") !== "0";
  // and, under it, the Updates row, in the Facilitator app only: the version this copy is, as the home page's
  // label has it, and the Check for Updates button, the app's own check, the one its menu's Check for Updates…
  // runs, with its line shown under the version (updateCheckRow in card-logic.js)
  const versionLabel = String(document.getElementById("npversion")!.textContent || "").trim();
  if (versionLabel) document.getElementById("setversion")!.textContent = versionLabel;
  const updateNow = updateCheckRow({
    row: document.getElementById("setcheckrow")!,
    button: document.getElementById<HTMLButtonElement>("setcheck")!,
    note: document.getElementById("setchecknote")!,
    check: window.facilitatorApp && window.facilitatorApp.checkForUpdates ? () => window.facilitatorApp!.checkForUpdates!() : null,
  });
  // Open at Login, the first row of General, in the Facilitator app only: the setting the app's Facilitator menu and
  // its menu bar item carry, read from the app whenever Settings opens or this window comes to the front, and
  // whenever one of those two items is pressed (loginRow in card-logic.js)
  const appLogin = loginRow({
    row: document.getElementById("setloginrow")!,
    input: document.getElementById<HTMLInputElement>("setlogin")!,
    allow: document.getElementById<HTMLButtonElement>("setloginallow")!,
    note: document.getElementById("setloginnote")!,
    login: window.facilitatorApp && window.facilitatorApp.login ? window.facilitatorApp.login : null,
  });
  // the phone's setup, from the round button in the bar and from the button in General's Phone app row, in the Facilitator
  // app only (phoneSetupItems in card-logic.js): the app's setup screen with `facilitator bridge setup` and `facilitator
  // bridge on` in it, after a question in a pop-up when the phone is not set up yet. in a browser the app has no such
  // call, so both stay hidden
  phoneSetupItems({
    bar: document.getElementById("phonebtn")!,
    row: document.getElementById("setphonerow")!,
    button: document.getElementById<HTMLButtonElement>("setphone")!,
    open: window.facilitatorApp && window.facilitatorApp.phoneSetup ? (confirmed: boolean) => window.facilitatorApp!.phoneSetup!(confirmed) : null,
    host: document.body,
  });
  window.addEventListener("facilitator-login-changed", () => { appLogin.read(); });
  window.addEventListener("facilitator-window-focus", () => { if (setOpen) appLogin.read(); });
  // and once now, so the switch and its line already stand as the app has them the first time Settings opens,
  // with no slide from off as the veil fades in
  appLogin.read();
  // the order of the cards waiting on the reader: the board's waitnewest
  // setting, "1" for newest first and absent for oldest first. the switch is on
  // for newest first, and its name says so
  const wait = document.getElementById<HTMLInputElement>("setwait")!;
  const showWait = () => {
    wait.checked = waitNewestFirst();
  };
  // whether the reader's curse words are saved as [expletive] (_curse_free in
  // server.py): the board's expletives setting, "1" for on and absent for
  // off, so every window and the phone's drawer show the same choice
  const curses = document.getElementById<HTMLInputElement>("setcurses")!;
  const masking = () => settingsStore.getItem("expletives") === "1";
  // a send's bubble shows its saved words from the press, worked out on the
  // board's own list (sentCurseFree, in card-logic.js) while this switch,
  // which follows the board, is on
  SENT_CURSES.switch = masking;
  sentCursesRead();
  // Editor, Speech to text: the key the board keeps for the provider, which this
  // page never sees (Dictation.settings in dictation.js), read from the board
  // each time the page opens, with the choice of provider above it. a key added or
  // taken away, or another provider chosen, arms or disarms the holds at the
  // board's next reading, which is asked for at once
  const speechItem = typeof Dictation === "object" && Dictation ? Dictation.settings({
    input: document.getElementById<HTMLInputElement>("setspeechkey")!,
    add: document.getElementById<HTMLButtonElement>("setspeechadd")!,
    remove: document.getElementById<HTMLButtonElement>("setspeechremove")!,
    ask: askBox,
    note: document.getElementById("setspeechnote")!,
    help: document.querySelector<HTMLElement>(".setspeech .sethelp")!,
    pick: choose => settingsPick(document.getElementById<HTMLButtonElement>("setspeechprov")!, { choose }),
    pickModel: choose => settingsPick(document.getElementById<HTMLButtonElement>("setspeechmodel")!, { choose }),
    modelRow: document.getElementById("setspeechmodelrow")!,
  }, { changed: () => poll() }) : null;
  // Default orchestrator, Harness, Model and Effort: what the agents the board starts run on, for every
  // project (the agentharness, agentmodel and agenteffort settings, which the operators follow), each a
  // value of the board's lists, absent for Default (orchestratorPicks in card-logic.js). the lists are the
  // board's (GET /agent-models), read when the page loads and again each time it opens, since they hold
  // the harnesses and models chosen at setup
  const orchestrator = orchestratorPicks({
    harness: document.getElementById<HTMLButtonElement>("setharness")!,
    model: document.getElementById<HTMLButtonElement>("setmodel")!,
    effort: document.getElementById<HTMLButtonElement>("seteffort")!,
  }, {
    save: picks => {
      for (const [key, value] of [["agentharness", picks.harness], ["agentmodel", picks.model], ["agenteffort", picks.effort]]){
        if (value) settingsStore.setItem(key, value);
        else settingsStore.removeItem(key);
      }
    },
  });
  let orchestratorChoices: AgentChoices | null = null;
  const showOrchestrator = () => orchestrator.show(orchestratorChoices, {
    harness: settingsStore.getItem("agentharness") || "", model: settingsStore.getItem("agentmodel") || "",
    effort: settingsStore.getItem("agenteffort") || "" });
  const readModels = () => fetch("/agent-models").then(r => (r.ok ? r.json() : null))
    .then((answer: AgentChoices | null) => {
      if (answer && Array.isArray(answer.models) && Array.isArray(answer.harnesses) && answer.efforts) orchestratorChoices = answer;
      showOrchestrator();
    }, () => {});
  if (settingsStore.onChange) settingsStore.onChange(keys => {
    if (keys.some(key => key === "agentharness" || key === "agentmodel" || key === "agenteffort")) showOrchestrator();
  });
  // Default orchestrator, Auto-handoff: how full a conversation's context is when the operators hand it
  // off (the autohandoff setting, which they follow): the number's digits, absent for the
  // default (handoffField in card-logic.js)
  const handoff = handoffField(document.getElementById<HTMLInputElement>("sethandoff")!, {
    save: value => {
      if (value) settingsStore.setItem("autohandoff", value);
      else settingsStore.removeItem("autohandoff");
    },
  });
  const showHandoff = () => handoff.show(settingsStore.getItem("autohandoff"));
  showHandoff();
  if (settingsStore.onChange) settingsStore.onChange(keys => { if (keys.includes("autohandoff")) showHandoff(); });
  // Experimental, Approved addresses: the https addresses the magic box may show though they are on a
  // tailnet or a home network (the approvedaddresses setting; approvedAddressesField in card-logic.js)
  const approved = approvedAddressesField({
    list: document.getElementById("setapprovedlist")!, input: document.getElementById<HTMLInputElement>("setapprovedin")!,
    add: document.getElementById<HTMLButtonElement>("setapprovedadd")!, note: document.getElementById("setapprovednote")!,
  }, {
    save: list => {
      if (list.length) settingsStore.setItem("approvedaddresses", JSON.stringify(list));
      else settingsStore.removeItem("approvedaddresses");
      return true;
    },
  });
  const showApproved = () => approved.show(settingsStore.getItem("approvedaddresses"));
  showApproved();
  if (settingsStore.onChange) settingsStore.onChange(keys => { if (keys.includes("approvedaddresses")) showApproved(); });
  // Default orchestrator, one row for each agent above Harness saying whether it is signed in (agentSignInRows in
  // card-logic.js; GET /agent-sign-ins asks the operator's own check). read when Settings opens on
  // Default orchestrator and when it is chosen, and again after a sign-in; never on a timer. in the Mac app a row
  // that is not signed in has Sign in, which opens the app's sign-in box in the row (the app hands the
  // page facilitatorApp.signIn); in a browser the row says to sign in from the app. Settings closing
  // ends a sign-in under way
  const signIns = agentSignInRows({
    read: () => fetch("/agent-sign-ins").then(r => (r.ok ? r.json() : null)).catch(() => null),
    bridge: (window.facilitatorApp && window.facilitatorApp.signIn) || null,
    focusPage: () => view.page.focus(),
  });
  // for the app's test channel (settings-signin): the box in the row read back and pressed
  if (window.facilitatorApp && window.facilitatorApp.signIn){
    const hooks = window as unknown as AgentSignInTestHooks;
    hooks.settingsSignInLines = () => signIns.lines();
    hooks.settingsSignInBegin = name => signIns.begin(name);
    hooks.settingsSignInPress = () => signIns.press();
    hooks.settingsSignInStop = () => signIns.stop();
  }
  // the profile (GET and POST /profile in server.py): what the onboarding
  // saved, read from the board each time the page opens and saved a field at a
  // time as each is changed. a change the board refuses (an empty name, an
  // email that is not one) goes back to what is kept. the time zone is read
  // off this Mac and goes with every change, so it follows the Mac. there is
  // no switch for the feedback emails: giving an email is the yes, and
  // clearing it takes the yes back (the change listener below)
  const profileFields = { name: document.getElementById<HTMLInputElement>("setname")!, email: document.getElementById<HTMLInputElement>("setemail")!,
                          work: document.getElementById<HTMLInputElement>("setwork")! };
  const timeZone = document.getElementById("settz")!;
  let profileKept: ProfileAnswer | null = null;
  // the picture in Profile: one of the twelve drawings in card-logic.js
  // (SETTINGS_PICTURES), by the number the board keeps with the profile (picture
  // in GET /profile, drawn once by the board and never changed). it is only
  // shown, and nothing names it. the time zone is written out the same way
  // (settingsZoneWords there)
  const picture = document.getElementById("setpic")!;
  // the feedback box (feedbackBox in card-logic.js, POST /feedback in server.py):
  // alive only while the profile holds a name and an email, so it follows the
  // profile as it is kept and, while either field is being typed in, as it
  // stands in the field, so it wakes the moment both are filled. a card's
  // typing box sends on Enter, and Shift+Enter breaks the line; so does this
  const feedback = feedbackBox({ box: document.getElementById("fbbox")!, ta: document.getElementById("fbta")!,
    send: document.getElementById("fbsend")!, note: document.getElementById("fbnote")! }, {
    send: text => fetch("/feedback", { method: "POST", body: JSON.stringify({ message: text }) })
      .then(r => r.ok, () => false),
    enter: e => e.key === "Enter" && (!e.shiftKey || controlShiftEnter(e)) && !e.altKey && !imeKey(e) &&
      !bareControlEnter(e),
    moved: () => queueFatCaret(),
  });
  const profileFilled = () => profileFields.name.value.trim() !== "" &&
    /^\S+@\S+\.\S+$/.test(profileFields.email.value.trim());
  const showProfile = (p: ProfileAnswer | null, only?: HTMLInputElement) => {
    if (!p) return;
    profileKept = p;
    feedback.setReady(!!(p.name && p.email));
    if (SETTINGS_PICTURES[p.picture!]) picture.innerHTML = SETTINGS_PICTURES[p.picture!];   // a null one leaves what shows
    for (const [key, input] of Object.entries(profileFields))
      if (!only || input === only) input.value = p[key as keyof typeof profileFields] || "";
    timeZone.textContent = settingsZoneWords(p.timeZone);
  };
  const readProfile = () => fetch("/profile").then(r => r.ok ? r.json() : null)
    .then(p => showProfile(p), () => {});
  const hereZone = () => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (err) { return null; }
  };
  const saveProfile = (change: Record<string, string | boolean>, only: HTMLInputElement) =>
    fetch("/profile", { method: "POST", body: JSON.stringify({ ...change, timeZone: hereZone() }) })
      .then<ProfileAnswer | null, null>(r => r.ok ? r.json() : null, () => null)
      .then(p => showProfile(p || profileKept, only));
  for (const [key, input] of Object.entries(profileFields)){
    input.addEventListener("change", () => {
      const change: Record<string, string | boolean> = { [key]: input.value };
      if (key === "email") change.emailYes = input.value.trim() !== "";
      saveProfile(change, input);
    });
    if (key === "name" || key === "email") input.addEventListener("input", () => feedback.setReady(profileFilled()));
  }
  // the Bin (GET /bin, POST /bin/restore and POST /bin/delete in server.py): the
  // cards the garbage can beside the tickets deleted, newest first, read from the
  // board each time the page opens. Restore puts a card back in its own place and
  // section; the can beside it deletes the card for good
  const binList = document.getElementById("binlist")!;
  // the common undo arrow curling back up out of the bin: the can's own line
  // drawing with an arrow rising from its mouth
  const BIN_RESTORE_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H15a5 5 0 0 1 0 10h-3"/></svg>';
  const binAgo: (ts: number) => string = ts => {
    const s = Math.max(0, Date.now() / 1000 - ts);
    const say = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s") + " ago";
    if (s < 60) return "just now";
    if (s < 3600) return say(Math.floor(s / 60), "minute");
    if (s < 86400) return say(Math.floor(s / 3600), "hour");
    return say(Math.floor(s / 86400), "day");
  };
  // the icons at a row's right end: Restore (POST /bin/restore) and, to its
  // right, the ticket list's can, which deletes the card for good (POST
  // /bin/delete). once either lands the rows move up, so for BIN_CAN_REST_MS no
  // icon takes a click: a double click acts on one card, never the next one
  let binRestUntil = 0;
  const binButton = (cls: string, label: string, tip: string, icon: string) => {
    const b = h("button", cls);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.dataset.tip = tip;
    b.innerHTML = icon;
    return b;
  };
  const showBin: (cards: { id: string; title: string; project: string; ts: number }[]) => void = cards => {
    binList.textContent = "";
    if (!cards.length){
      const row = h("div", "setrow binrow");
      row.appendChild(h("span", "sethelp", "Nothing in the Bin."));
      binList.appendChild(row);
      return;
    }
    for (const c of cards){
      const row = h("div", "setrow binrow");
      row.dataset.id = c.id;
      const words = h("div", "setlabel");
      words.append(h("span", "bintitle", c.title || "Untitled"),
        h("small", "sethelp", (lastState ? labelOf(lastState, c.project) : c.project) + ", " + binAgo(c.ts)));
      const restore = binButton("binrestore", "Restore", "Restore", BIN_RESTORE_ICON);
      const gone = binButton("bindelete", "Delete for good", "Delete For Good", BIN_ICON);
      const act = (route: string) => async () => {
        if (Date.now() < binRestUntil) return;
        restore.disabled = gone.disabled = true;
        await fetch(route + "?box=" + encodeURIComponent(c.id), { method: "POST" }).catch(() => {});
        binRestUntil = Date.now() + BIN_CAN_REST_MS;
        readBin();
        poll();
      };
      restore.addEventListener("click", act("/bin/restore"));
      gone.addEventListener("click", act("/bin/delete"));
      const acts = h("div", "binacts");
      acts.append(restore, gone);
      row.append(words, acts);
      binList.appendChild(row);
    }
  };
  const readBin = () => fetch("/bin").then(r => r.ok ? r.json() : null)
    .then(b => { if (b) showBin(b.cards); }, () => {});
  // the bug in the bar opens the same box on a sheet of its own (feedbackOverlay
  // in card-logic.js). built after the settings page, which takes the box's row
  // into Improvements; Settings takes the row back whenever it opens
  let feedbackSheet: ReturnType<typeof feedbackOverlay> | null = null;
  const view = settingsOverlay(document.body, document.getElementById("setsrc")!, {
    onOpen(){
      if (feedbackSheet){ feedbackSheet.close(); feedbackSheet.seat(); }
      setOpen = true;
      document.body.classList.add("setopen");
      btn.setAttribute("aria-expanded", "true");
      format.checked = ComposeFormat.enabled();
      usage.checked = sharing();
      coauthor.checked = crediting();
      updateCheck.checked = checking();
      updateNow.reset();
      appLogin.read();
      showWait();
      curses.checked = masking();
      showOrchestrator();
      readModels();
      showHandoff();
      if (view.page.shows("agents")) signIns.read();
      readProfile();
      readBin();
      if (speechItem) speechItem.read();
    },
    onSection(id){ if (id === "agents") signIns.read(); },
    onClose(){
      signIns.close();
      orchestrator.close();
      setOpen = false;
      document.body.classList.remove("setopen");
      btn.setAttribute("aria-expanded", "false");
    },
  });
  format.checked = ComposeFormat.enabled();
  format.addEventListener("change", () => ComposeFormat.setEnabled(format.checked));
  ComposeFormat.onChange(on => { format.checked = on; });
  usage.checked = sharing();
  usage.addEventListener("change", () => {
    if (usage.checked) settingsStore.removeItem("usagecounts");
    else settingsStore.setItem("usagecounts", "0");
  });
  coauthor.checked = crediting();
  coauthor.addEventListener("change", () => {
    if (coauthor.checked) settingsStore.removeItem("coauthor");
    else settingsStore.setItem("coauthor", "0");
  });
  if (settingsStore.onChange) settingsStore.onChange(keys => { if (keys.includes("coauthor")) coauthor.checked = crediting(); });
  updateCheck.checked = checking();
  updateCheck.addEventListener("change", () => {
    if (updateCheck.checked) settingsStore.removeItem("updatecheck");
    else settingsStore.setItem("updatecheck", "0");
  });
  showWait();
  wait.addEventListener("change", () => {
    if (wait.checked) settingsStore.setItem("waitnewest", "1");
    else settingsStore.removeItem("waitnewest");
    showWait();
    if (lastState) renderCarousel(lastState);
  });
  curses.checked = masking();
  curses.addEventListener("change", () => {
    if (curses.checked) settingsStore.setItem("expletives", "1");
    else settingsStore.removeItem("expletives");
  });
  readModels();
  btn.addEventListener("click", () => view.open());
  const feedbackBtn = document.getElementById("feedbackbtn")!;
  feedbackSheet = feedbackOverlay(document.body, document.getElementById("fbbox")!.closest(".fbrow")!, {
    onOpen(){
      setOpen = true;
      document.body.classList.add("setopen");
      feedbackBtn.setAttribute("aria-expanded", "true");
      // the box wakes from the profile as Settings opening reads it, so the
      // sheet reads it too: it may be the first thing opened since the page
      // loaded. a box that was greyed has no focus to give yet, so it gets it
      // once it has woken
      readProfile().then(() => feedbackSheet!.focus());
    },
    onClose(){
      setOpen = false;
      document.body.classList.remove("setopen");
      feedbackBtn.setAttribute("aria-expanded", "false");
    },
  });
  feedbackBtn.addEventListener("click", () => feedbackSheet.open());
}
// the editor the typed formatting is drawn with is fetched once, early, so the
// row is already wearing it by the time anybody types in it
ComposeFormat.preload();
function buildHandles(){
  handleLayer.textContent = "";
  handleItems = [];
  killItems = [];
  for (const el of document.querySelectorAll(REGION_SEL)){
    for (const dir of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]){
      const hd = document.createElement("div");
      hd.className = "rhandle";
      hd.dataset.region = regionId(el);
      hd.dataset.dir = dir;
      hd.style.cursor = HANDLE_CURSOR[dir];
      hd.addEventListener("pointerdown", ev => beginSize(ev, el, dir));
      handleLayer.appendChild(hd);
      handleItems.push({ el, dir, hd });
    }
    // the cross that puts this box away on this tab, and takes it back out. it
    // lives on the handle layer rather than inside the box, so the drag that
    // moves a box in edit mode never sees it
    const kill = document.createElement("button");
    kill.className = "rkill";
    kill.dataset.region = regionId(el);
    kill.setAttribute("aria-label", "hide this box on this tab");
    kill.dataset.tip = "Hide Box";
    kill.addEventListener("pointerdown", ev => ev.stopPropagation());
    kill.addEventListener("click", ev => {
      ev.preventDefault(); ev.stopPropagation();
      toggleRegionHidden(regionId(el));
    });
    handleLayer.appendChild(kill);
    killItems.push({ el, kill });
  }
}
// handles chase the boxes every frame, so they stay glued through drags,
// resizes and content changes without hooking any other code path
function trackHandles(){
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  for (const it of handleItems){
    const r = it.el.getBoundingClientRect();
    // a removed box is off the board in edit mode as well, so it wears no
    // resize handles: edit mode only arranges the boxes that are on screen.
    if (it.el.classList.contains("region-off")){ it.hd.style.display = "none"; continue; }
    if (!r.width && !r.height){ it.hd.style.display = "none"; continue; }
    it.hd.style.display = "";
    const x = it.dir.includes("w") ? r.x : it.dir.includes("e") ? r.x + r.width : r.x + r.width / 2;
    const y = it.dir.includes("n") ? r.y : it.dir.includes("s") ? r.y + r.height : r.y + r.height / 2;
    // the handle layer is a child of the scaled stage, so its offsets are
    // stage-local: divide the screen gap by the stage scale before placing it
    it.hd.style.left = ((x - sr.x) / stageScale - 4.5) + "px";
    it.hd.style.top = ((y - sr.y) / stageScale - 4.5) + "px";
  }
  for (const it of killItems){
    // a removed box carries no control while arranging: it is off the board in
    // edit mode too, so its cross is taken down along with its handles. hiding a
    // visible box with its cross flips it into this state on the next frame, so
    // the box and every control on it leave together and at once.
    if (it.el.classList.contains("region-off")){ it.kill.style.display = "none"; continue; }
    const r = it.el.getBoundingClientRect();
    if (!r.width && !r.height){ it.kill.style.display = "none"; continue; }
    it.kill.style.display = "";
    // just outside the top right corner, clear of the corner square. inside it
    // would land exactly on a card's own moon and cross, which sit at the same
    // inset, and would cover whatever the box is holding
    it.kill.style.left = ((r.x + r.width - sr.x) / stageScale + 14) + "px";
    it.kill.style.top = ((r.y - sr.y) / stageScale - 14) + "px";
  }
  handleRaf = requestAnimationFrame(trackHandles);
}
function beginSize(e: PointerEvent, el: Element, dir: string){
  if (!editMode || e.button !== 0) return;
  e.preventDefault();   // keeps the grab from focusing or selecting anything
  e.stopPropagation();
  const r = el.getBoundingClientRect();
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  // getBoundingClientRect returns scaled screen pixels; divide by the stage
  // scale so every stored edge and size is in stage-local design pixels
  const S = stageScale;
  sizing = { el, dir, px: e.clientX, py: e.clientY,
    left: (r.x - sr.x) / S, top: (r.y - sr.y) / S, w: r.width / S, h: r.height / S,
    // the far edges, snapped: a west or north pull anchors on these
    right: onStar((r.x - sr.x + r.width) / S), bottom: onStar((r.y - sr.y + r.height) / S),
    moved: false };
}
addEventListener("pointermove", e => {
  if (!sizing) return;
  const s = sizing;
  const dx = (e.clientX - s.px) / stageScale, dy = (e.clientY - s.py) / stageScale;
  // widths and heights stay whole cells, never under four; a west or north
  // pull moves the origin to a star line and keeps the far edge pinned. the
  // card, the tickets and the spotify box also stop at their own
  // smallest and largest size (RESIZE_LIMITS in card-logic.js)
  const fit = clampResize(s, s.dir, dx, dy, GRID, RESIZE_LIMITS[regionId(s.el)]);
  const w = fit.w, h = fit.h;
  if (fit.left != null){
    s.el.style.left = fit.left + "px";
    s.x = fit.left;
  }
  if (fit.top != null){
    s.el.style.top = fit.top + "px";
    s.y = fit.top;
  }
  s.el.style.width = w + "px";
  s.el.style.height = h + "px";
  s.outw = w; s.outh = h;
  s.moved = true;
});
addEventListener("pointerup", () => {
  editPending = null;
  if (!sizing) return;
  const s = sizing;
  sizing = null;
  if (!s.moved) return;
  squelchClick = true;
  settingsStore.setItem("size." + activeProject + "." + regionId(s.el),
    JSON.stringify({ w: s.outw, h: s.outh }));
  if (s.x != null || s.y != null || (ticketSeat && regionId(s.el) === "tickets")){
    // a moved origin must be saved too or the resize half-reverts on reload, and
    // so must the place of a ticket list the seat stood (seatTicketBox), which is
    // not the place a reload would give it
    settingsStore.setItem("pos." + activeProject + "." + regionId(s.el),
      JSON.stringify({ x: s.x != null ? s.x : onStar(s.left), y: s.y != null ? s.y : onStar(s.top) }));
  }
});
addEventListener<"pointerdown", Targeted<PointerEvent>>("pointerdown", e => {
  squelchClick = false;
  if (!editMode || !dragEnabled || e.altKey || e.button !== 0 || dragging || sizing) return;
  const el = e.target.closest(REGION_SEL);
  if (!el) return;
  // no grab yet: a plain click inside a card must stay a click; only real
  // movement turns it into a drag
  const r = el.getBoundingClientRect();
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  editPending = { el, px: e.clientX, py: e.clientY,
    dx: e.clientX - r.x, dy: e.clientY - r.y, sx: sr.x, sy: sr.y };
});
addEventListener("pointermove", e => {
  if (!editPending || dragging || sizing) return;
  if (Math.hypot(e.clientX - editPending.px, e.clientY - editPending.py) < 4) return;
  const p = editPending;
  editPending = null;
  // hand the gesture to the option-drag machinery above: same snap, same save.
  // the seed position divides the screen offset by the stage scale, matching the
  // option-drag move handler
  dragging = { el: p.el, dx: p.dx, dy: p.dy, sx: p.sx, sy: p.sy,
    x: onStar((p.px - p.dx - p.sx) / stageScale), y: onStar((p.py - p.dy - p.sy) / stageScale) };
  squelchClick = true;
  document.body.classList.add("dragging");
});
addEventListener("click", e => {
  if (!squelchClick) return;
  squelchClick = false;
  e.preventDefault();
  e.stopPropagation();
}, true);

document.getElementById("goaledit")!.addEventListener("click", () => {
  const w = lastState && curWs(lastState);
  if (!w) return;
  inlineEdit(document.getElementById("goaltext")!, w.goal,
    v => api("/ws/goal?project=" + activeProject + "&ws=" + w.id, v));
});
document.getElementById("taskedit")!.addEventListener("click", () => {
  const w = lastState && curWs(lastState);
  if (!w) return;
  const t = taskOf(w, selectedTask) || taskOf(w, w.current);
  if (t) inlineEdit(document.getElementById("tasktext")!, t.text,
    v => api("/ws/task?project=" + activeProject + "&ws=" + w.id + "&id=" + t.id, v));
  else inlineEdit(document.getElementById("tasktext")!, "",
    v => v && api("/ws/task?project=" + activeProject + "&ws=" + w.id, v));
});
document.getElementById("taskstatus")!.addEventListener("click", () => {
  const w = lastState && curWs(lastState);
  if (!w) return;
  const t = taskOf(w, selectedTask) || taskOf(w, w.current);
  if (!t) return;
  const next = { pending: "ongoing", ongoing: "done", done: "pending" }[t.status] || "ongoing";
  api("/ws/task?project=" + activeProject + "&ws=" + w.id + "&id=" + t.id + "&status=" + next);
});
{
  const car = document.getElementById("carousel")!;
  car.addEventListener("wheel", e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)){
      e.preventDefault();
      car.scrollLeft += e.deltaY;
    }
  }, { passive: false });
}

// ---- the links between cards ----------------------------------------------
// a mark on the bar (taken off for the release) opens the links agents have made
// between cards (graph.js), drawn as a graph and as a timeline on a sheet over
// the board. the sheet's script, its rules and the d3-force it lays the graph
// out with are fetched the first time it opens, as the folder picker's are; a
// load that failed is tried afresh on the next press. while the sheet is up
// the board's keys are quiet, as under Settings, and a card picked on it is
// shown here (openLinkedCard)
let graphLoad: Promise<boolean> | null = null;
function graphBundle(){
  if (globalThis.LinkGraph && document.getElementById<HTMLLinkElement>("graphsheet")?.sheet) return Promise.resolve(true);
  if (graphLoad) return graphLoad;
  graphLoad = new Promise<boolean>(res => {
    let left = 3, good = true;
    const done: (ok: boolean) => void = ok => {
      good = good && ok;
      if (--left) return;
      if (!good || !globalThis.LinkGraph) graphLoad = null;
      res(good && !!globalThis.LinkGraph);
    };
    let sheet = document.getElementById<HTMLLinkElement>("graphsheet");
    if (sheet?.sheet) done(true);
    else {
      if (!sheet){
        sheet = document.createElement("link");
        sheet.id = "graphsheet"; sheet.rel = "stylesheet"; sheet.href = "/graph.css";
        document.head.append(sheet);
      }
      sheet.addEventListener("load", () => done(true), { once: true });
      sheet.addEventListener("error", () => { sheet!.remove(); done(false); }, { once: true });
    }
    const script = (src: string, ready: () => boolean) => new Promise<boolean>(ok => {
      if (ready()){ ok(true); return; }
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => ok(true);
      s.onerror = () => { s.remove(); ok(false); };
      document.head.append(s);
    });
    // the layout first, since the sheet asks for it when it draws
    script("/graph-force.js", () => !!globalThis.d3?.forceSimulation)
      .then(ok => { done(ok); return ok && script("/graph.js", () => !!globalThis.LinkGraph); })
      .then(done);
  });
  return graphLoad;
}
// a card picked on the links sheet: its project (opened again if its tab was
// closed), its workspace, the project's board rather than a blank page, the
// section of the ticket list it stands in, and the card itself, selected. a
// project's own window shows its own cards only, so a card of another lane
// answers false and the sheet stays up
function openLinkedCard(id: string){
  const b = lastState?.boxes.find(x => x.id === id);
  if (!b || !els[id] || !validActiveProjectIds.has(b.project) || (LOCKED && b.project !== LOCKED)) return false;
  // a project not trusted in this page yet (a server's, on every load) asks its folder question
  // before the tab opens; the card opens when it is answered (true: it is on its way), not just the project's own
  if (b.project !== activeProject && trustHold(lastState, b.project, () => openLinkedCard(id), null, { kind: "panel", back: projPill })) return true;
  if (tabClosed(b.project)) reopenTab(b.project);
  else if (homeOpen || b.project !== activeProject) setTab(b.project);
  if (activeProject !== b.project || homeOpen) return false;
  const ws = ((lastState!.workspaces || {})[b.project] || []).find(w => w.id === b.ws);
  if (ws && curWs(lastState!)?.id !== ws.id){ selectedWs = ws.id; selectedTask = taskFilter = null; }
  if (!onBoardPage()){
    const board = pageRow(lastState, b.project).find(p => p.kind !== "blank");
    if (board) setPage(board.id);
  }
  const section = cardSection(b);
  if (section && section !== curView()) setView(section);
  select(id);
  return selectedId === id;
}
// a card a message names by [[title]] opens as one picked on the links sheet does, and the list
// under [[ offers the cards this window can open (card-logic.js)
cardLinkOpen = openLinkedCard;
cardLinkCards = () => (lastState?.boxes || []).filter(b => validActiveProjectIds.has(b.project!) && (!LOCKED || b.project === LOCKED));
// a card just made by a press on a title no card had yet is read at once, to be opened
cardLinkReadNow = () => poll();
// back and forward step through the cards this window has shown, and open each as a link does
cardTrailNow = () => (homeOpen ? null : shownId);
// the bar has no links mark for the release (the sheet's code stays), so
// nothing opens the sheet unless a mark with this id is put back
const graphBtn = document.getElementById("graphbtn");
if (graphBtn){
  const btn = graphBtn;
  // the bar's glass press (glassPress), as the other circles take it
  const glass = glassPress(btn);
  btn.addEventListener("pointerdown", e => { if (e.button === 0) glass.press(); });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) btn.addEventListener(type, glass.release);
  btn.addEventListener("click", async () => {
    if (!await graphBundle()){
      btn.title = "The links could not be loaded; a board started before they were added needs a restart";
      return;
    }
    btn.title = "Links between cards";
    const st = lastState;
    const shown = !homeOpen && selectedId && st?.boxes.find(b => b.id === selectedId);
    LinkGraph!.open({
      lanes: st ? allRowsOf(st).map(lane => ({ id: lane, name: labelOf(st, lane) })) : [],
      focus: shown ? { id: shown.id, title: shown.title } : null,
      openCard: openLinkedCard,
      store: settingsStore,
      onOpen(){
        setOpen = true;
        document.body.classList.add("setopen");
        btn.setAttribute("aria-expanded", "true");
      },
      onClose(){
        setOpen = false;
        document.body.classList.remove("setopen");
        btn.setAttribute("aria-expanded", "false");
      },
    });
  });
}

// ---- the search ------------------------------------------------------------------
// the search bar in the top bar opens a search over every card, macOS Spotlight's
// panel in the board's glass. the field takes the keys at once, and the cards
// that match come in under it as the words are typed (cardSearch in
// card-logic.js), a group for each project, the first card picked. the arrows
// move the pick, and Enter or a click opens that card the way a click on its
// ticket does, in its own project. Escape, a press outside or the search bar
// again shuts it. Command + F opens it as a press on the search bar does. while
// it is open the keys are its own and the board's wait, as they do for the
// folder picker. what was typed stays, so opened again it searches the same
// words, picked whole so that typing replaces them. the bar itself, which the
// phone page makes too, is cardSearchBar in card-logic.js; what stays here is
// the top bar's button, the places Command + F is left alone, and the opening
// of a card found
const searchBtn = document.getElementById("searchbtn")!;
const searchPanel = document.getElementById("searchpanel")!;
const searchField = document.getElementById<HTMLInputElement>("searchq")!;
const searchList = document.getElementById("searchlist")!;
// a press on the search bar is heard before it moves the focus onto the search
// bar, and counts for a moment as what held the focus
let searchPress: { el: Element; at: number } | null = null;
document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  if (!searchBar.isOpen() && searchBtn.contains(e.target)) searchPress = { el: document.activeElement!, at: Date.now() };
}, true);
// Command + F is the Mac's Find: it is left to the browser or the app wherever
// the bar itself cannot be pressed: under the settings page, the folder picker, a
// picture opened full size or the confirmation window (body.overlayup,
// pageWarn), the expanded box (body.mbbig) and the Mac's phone view
function searchBarFree(){
  const cls = document.body.classList;
  return !pageWarn && !setOpen && !cls.contains("overlayup") && !cls.contains("mbbig") && !cls.contains("phoneview-active");
}
const searchBar = cardSearchBar({
  panel: searchPanel, field: searchField, list: searchList,
  lane: LOCKED || null,   // a project's own window searches that project alone
  state: () => lastState,
  free: () => FOCUS && searchBarFree(),
  // whatever else had the keys lets them go: the pill's list, a page's menu, a
  // ticket's pin menu and the small card. a press on the search bar shuts the
  // pin menu by itself (its own press outside); Command + F presses nothing
  beforeOpen(){
    closeProjMenu();
    if (pageMenu) shutPageMenu();
    if (pinMenuId != null) shutPinMenu();
    miniHold(false);
  },
  back(){
    const held = searchPress && Date.now() - searchPress.at < 1000 ? searchPress.el : document.activeElement;
    searchPress = null;
    return held;
  },
  found: openFound,
  blocked: chromeShortcutBlocked,   // the Chrome shortcuts the board blocks stay blocked, since its guard never hears them
  opened(){ searchBtn.setAttribute("aria-expanded", "true"); },
  closed(){ searchBtn.setAttribute("aria-expanded", "false"); },
});
// a card found opens the way a click on its ticket opens it: in its own
// project, switched to first when it is not the one on screen (opened again if
// it was closed, and the home page left for it), with its section on show in
// the ticket list, and then selected, and so read. a card the board no longer
// holds, or one in another project from a project's own window, opens nothing
function openFound(r: SearchHit | null){
  const b = r && lastState?.boxes.find(x => x.id === r.card);
  if (!b || !validActiveProjectIds.has(b.project) || (LOCKED && b.project !== LOCKED)) return;
  const view = cardSection(b);
  if (b.project !== activeProject || homeOpen || draft){
    setTicketViewOf(b.project, view);
    lastSel[b.project] = b.id;   // the project opens on this card rather than the one it was left on
    if (tabClosed(b.project)) reopenTab(b.project);
    else setTab(b.project);
    if (activeProject !== b.project || homeOpen) return;
  } else if (view && view !== curView()) setView(view);
  if (els[b.id]) select(b.id);
}
searchBtn.addEventListener("click", () => { if (searchBar.isOpen()) searchBar.close(); else if (FOCUS) searchBar.open(); });
// a press anywhere else shuts it, on the shade, which takes that press
document.addEventListener<"pointerdown", Targeted<PointerEvent, MaybeElement>>("pointerdown", e => {
  if (searchBar.isOpen() && !searchPanel.contains(e.target) && !searchBtn.contains(e.target)) searchBar.close(false);
}, true);
// the Mac's phone view takes the window over, and a search under it could not be reached
addEventListener("resize", () => { if (searchBar.isOpen() && document.body.classList.contains("phoneview-active")) searchBar.close(false); });
// the block caret is placed once more when the panel has finished coming in
searchPanel.addEventListener("transitionend", e => { if (e.target === searchPanel && e.propertyName === "transform") queueFatCaret(); });

// ---- the fat caret --------------------------------------------------------
// a terminal style block cursor stands in for the native caret on every
// typing surface: card reply boxes, the title while naming, the to-do input
// and the file navigator. its left edge sits exactly on the
// insertion point. a visible character sets the block's width from the same
// rendered text; generated placeholders lend their first grapheme to an empty
// field, and other empty positions keep the established half-em cell.
{
  // the block is two layers over the one rectangle, laid straight on the page
  // so each blends with it in turn; the css beside them says why. they take
  // the same spot and go on and off together, so everything below moves the
  // pair and never one of them
  const bar = document.createElement("div");
  bar.id = "fatcaret";
  const lift = document.createElement("div");
  lift.id = "fatcaretlift";
  document.body.append(bar, lift);
  const cells = [bar, lift];
  const hide = () => { for (const el of cells) el.classList.remove("on"); };
  // while speech to text listens in a reply box (dictation.js marks its row
  // data-caret="away" from the moment the record button comes up until the last
  // words have landed) the block stands aside: it fades out as the button comes
  // up, stays out while the words come in, and fades in again where the last words
  // left the caret, on the record button's own fade (.18s on --gentle). the block
  // stands behind the faint words and jumps to the end of each phrase that lands,
  // which a caret is better not shown doing. the fade is an animation of both
  // layers' opacity, which holds through the block being laid again at each phrase
  // (place shows it anew, and a css transition does not run on a block that was
  // just shown), and its own end state is the opacity place sets; with reduced
  // motion the two swap at once
  const FADE_MS = 180, GENTLE = "cubic-bezier(.42,.06,.38,1)";
  let aside = false, fades: Animation[] = [];
  function stand(away: boolean){
    for (const fade of fades) fade.cancel();
    const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    fades = cells.map(el => el.animate([{ opacity: away ? 1 : 0 }, { opacity: away ? 0 : 1 }],
      { duration: still ? 0 : FADE_MS, easing: GENTLE, fill: away ? "forwards" : "none" }));
  }
  // the magic box expanded over the board (magicBig), on its way there and
  // back, and until its shade has gone (body.mbup), stands over every field on
  // the stage but its own, and the block, laid on the page over all of them,
  // would stand over the box. so a caret in the title or the typing box under
  // it is not drawn then, and is drawn where it is again once the box is down;
  // the keys and the field's caret and selection are left as they are
  const underBox: (el: Element) => boolean = el => document.body.classList.contains("mbup") &&
    !!el.closest("#stage") && !(MB.el && MB.el.contains(el));
  // the mirror clones the focused field's text layout so a marker span can
  // stand where the caret is; it stays invisible and out of the layout
  const mirror = document.createElement("div");
  mirror.style.cssText = "position:fixed; top:0; left:-9999px; visibility:hidden; pointer-events:none";
  document.body.appendChild(mirror);

  // per font metrics. asc is inline box top to baseline, measured in the dom
  // itself (a zero size inline block sits exactly on the text baseline), so
  // it matches the caret rects the layout engine reports. fbA and fbD are the
  // font's full cell above and below the baseline, from canvas TextMetrics
  const mcache = new Map<string, FontMetrics>();
  const mctx = document.createElement("canvas").getContext("2d")!;
  function fmetrics(cs: CSSStyleDeclaration): FontMetrics{
    const key = cs.fontStyle + "|" + cs.fontWeight + "|" + cs.fontSize + "|" + cs.fontFamily;
    let m = mcache.get(key);
    if (m) return m;
    const d = document.createElement("div");
    d.style.cssText = "position:fixed; left:-9999px; top:0; visibility:hidden; line-height:normal";
    d.style.fontFamily = cs.fontFamily; d.style.fontSize = cs.fontSize;
    d.style.fontWeight = cs.fontWeight; d.style.fontStyle = cs.fontStyle;
    const w = document.createElement("span"); w.textContent = "H";
    const p = document.createElement("span");
    p.style.cssText = "display:inline-block; width:0; height:0";
    d.append(w, p); document.body.appendChild(d);
    const wr = w.getBoundingClientRect();
    m = { asc: p.getBoundingClientRect().bottom - wr.top, boxH: wr.height };
    d.remove();
    let fbA = NaN, fbD = NaN, capH = NaN;
    try {
      mctx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      const tm = mctx.measureText("H");
      fbA = tm.fontBoundingBoxAscent; fbD = tm.fontBoundingBoxDescent;
      capH = tm.actualBoundingBoxAscent;
    } catch (e) {}
    if (fbA > 0 && fbD >= 0){ m.fbA = fbA; m.fbD = fbD; }
    else { m.fbA = m.asc; m.fbD = parseFloat(cs.fontSize) * 1.18 - m.asc; }
    m.capH = capH > 0 ? capH : parseFloat(cs.fontSize) * 0.7;
    // web fonts still loading would freeze wrong numbers into the cache
    if (!document.fonts || document.fonts.status === "loaded") mcache.set(key, m);
    return m;
  }

  // the width of the lane a field's scrollbar sits in, read off the element
  // rather than written down, so one line covers a lane held open at all times
  // by scrollbar-gutter, a bar that shows up only once the words overflow, and
  // a field that has no bar at all
  function gutterWidth(el: HTMLElement, cs: CSSStyleDeclaration){
    const g = el.offsetWidth - el.clientWidth
            - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    return g > 0 ? g : 0;
  }

  // offsetWidth is an integer, but flex layout routinely gives the composer a
  // fractional border-box width. Losing that fraction can move the mirror just
  // across a wrap boundary: a whole trailing word then lands on the next line
  // in the mirror even though it still fits in the textarea. Keep layout's
  // fractional width and add the box edges when width names the content box.
  function fieldBoxWidth(el: HTMLElement, cs: CSSStyleDeclaration){
    let width = parseFloat(cs.width);
    if (!Number.isFinite(width) || width <= 0) return el.offsetWidth;
    if (cs.boxSizing !== "border-box"){
      width += parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
             + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
    }
    return width;
  }

  // Intl.Segmenter follows the browser's Unicode grapheme rules, so a range
  // never stops inside a surrogate pair, combining sequence, emoji modifier,
  // flag or ZWJ emoji. Older browsers fall back to a complete code point plus
  // the common extenders and joins. Rare newer cluster rules may therefore use
  // one code point's advance there, but never half of a UTF-16 surrogate.
  let graphemeSegmenter: Intl.Segmenter | null = null;
  try {
    if (Intl && Intl.Segmenter)
      graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  } catch (e) {}
  let markRe = null;
  try { markRe = new RegExp("\\p{Mark}", "u"); } catch (e) {}
  const cpSize: (cp: number) => number = cp => cp > 0xFFFF ? 2 : 1;
  const isExtend: (cp: number) => boolean = cp =>
    (markRe && markRe.test(String.fromCodePoint(cp))) ||
    (cp >= 0xFE00 && cp <= 0xFE0F) ||
    (cp >= 0xE0100 && cp <= 0xE01EF) ||
    (cp >= 0x1F3FB && cp <= 0x1F3FF) ||
    (cp >= 0xE0020 && cp <= 0xE007F);
  function firstGrapheme(text: string){
    if (!text) return "";
    if (graphemeSegmenter){
      const first = graphemeSegmenter.segment(text)[Symbol.iterator]().next();
      if (!first.done) return first.value.segment;
    }
    let end = cpSize(text.codePointAt(0)!);
    if (text.charCodeAt(0) === 13 && text.charCodeAt(1) === 10) return text.slice(0, 2);
    const firstCp = text.codePointAt(0)!;
    const nextCp = text.codePointAt(end)!;
    if (firstCp >= 0x1F1E6 && firstCp <= 0x1F1FF &&
        nextCp >= 0x1F1E6 && nextCp <= 0x1F1FF) end += cpSize(nextCp);
    const takeExtenders = () => {
      while (end < text.length){
        const cp = text.codePointAt(end)!;
        if (!isExtend(cp)) break;
        end += cpSize(cp);
      }
    };
    takeExtenders();
    while (text.codePointAt(end) === 0x200D){
      end++;
      if (end >= text.length) break;
      const cp = text.codePointAt(end)!;
      end += cpSize(cp);
      takeExtenders();
    }
    return text.slice(0, end);
  }

  function graphemeAt(text: string, at: number){
    if (at < 0 || at >= text.length) return "";
    if (graphemeSegmenter){
      const segments = graphemeSegmenter.segment(text);
      let hit = typeof segments.containing === "function" ? segments.containing(at) : null;
      if (!hit){
        for (const segment of segments){
          if (segment.index > at) break;
          if (segment.index + segment.segment.length > at){ hit = segment; break; }
        }
      }
      // A programmatic selection can land inside a visible cluster even though
      // keyboard and pointer movement do not. Do not measure a suffix of it.
      return hit && hit.index === at ? hit.segment : "";
    }
    if (at > 0){
      const unit = text.charCodeAt(at);
      const cp = text.codePointAt(at)!;
      if ((unit >= 0xDC00 && unit <= 0xDFFF) || cp === 0x200D || isExtend(cp)) return "";
      let p = at - 1;
      if (p > 0 && text.charCodeAt(p) >= 0xDC00 && text.charCodeAt(p) <= 0xDFFF) p--;
      const prev = text.codePointAt(p);
      if (prev === 0x200D) return "";
      if (cp >= 0x1F1E6 && cp <= 0x1F1FF){
        let count = 0, i = at;
        while (i > 0){
          let j = i - 1;
          if (j > 0 && text.charCodeAt(j) >= 0xDC00 && text.charCodeAt(j) <= 0xDFFF) j--;
          const before = text.codePointAt(j)!;
          if (before < 0x1F1E6 || before > 0x1F1FF) break;
          count++; i = j;
        }
        if (count % 2) return "";
      }
    }
    return firstGrapheme(text.slice(at));
  }

  function rangeAdvance(rg: Range, line?: DOMRect){
    // a letter in a line cut with an ellipsis (an empty box's joke too long for its
    // row) is reported twice, as the same rectangle: that is one letter, not two
    const rects = Array.from<DOMRect>(rg.getClientRects())
      .filter(r => r.width > 0 && r.height > 0)
      .filter((r, i, all) => all.findIndex(q => q.left === r.left && q.top === r.top &&
        q.width === r.width && q.height === r.height) === i);
    if (rects.length !== 1) return null;
    const rect = rects[0];
    if (line && !(rect.top < line.bottom && rect.bottom > line.top)) return null;
    const width = rect.width;
    return Number.isFinite(width) && width > 0 ? width : null;
  }

  // Read the advance from a DOM Range in the actual laid-out text. This keeps
  // font fallback, kerning, variable-font axes, letter spacing, zoom and tab
  // stops in the browser's hands instead of duplicating them in a width table.
  function textAdvance(node: Node, from: number, text: string){
    if (!node || !text || /[\r\n]/.test(text)) return null;
    try {
      const rg = document.createRange();
      rg.setStart(node, from);
      rg.setEnd(node, from + text.length);
      return rangeAdvance(rg);
    } catch (e) { return null; }
  }

  function textPoint(root: Node, offset: number){
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT) as TextWalker;
    let node;
    while ((node = walk.nextNode())){
      if (offset <= node.data.length) return { node, offset };
      offset -= node.data.length;
    }
    return null;
  }

  function editableAdvance(root: Node, caret: Range, line: DOMRect){
    if (!root.contains(caret.startContainer) && caret.startContainer !== root) return null;
    try {
      const before = document.createRange();
      before.selectNodeContents(root);
      before.setEnd(caret.startContainer, caret.startOffset);
      const at = before.toString().length;
      const text = root.textContent || "";
      const grapheme = graphemeAt(text, at);
      if (!grapheme || /[\r\n]/.test(grapheme)) return null;
      const end = textPoint(root, at + grapheme.length);
      if (!end) return null;
      const rg = caret.cloneRange();
      rg.setEnd(end.node, end.offset);
      return rangeAdvance(rg, line);
    } catch (e) { return null; }
  }

  function generatedText(content: string){
    if (!content || content === "none" || content === "normal") return "";
    try { return JSON.parse(content); } catch (e) {}
    const quote = content[0];
    return (quote === '"' || quote === "'") && content.at(-1) === quote
      ? content.slice(1, -1) : "";
  }

  // A CSS placeholder is painted text rather than a text node, so a collapsed
  // range cannot lend editableAdvance its first character. Lay out that one
  // generated grapheme with the pseudo-element's own computed font and use the
  // same rendered advance a real first character would provide.
  function generatedFirstAdvance(el: CaretField, scaleX: number, placeholder?: boolean){
    // an input's or textarea's placeholder is the field's own ::placeholder, a
    // generated title's is its ::before content; either lends its first grapheme
    const pcs = getComputedStyle(el, placeholder ? "::placeholder" : "::before");
    const grapheme = firstGrapheme(placeholder ? (el.placeholder || "") : generatedText(pcs.content));
    if (!grapheme) return null;
    const probe = document.createElement("span");
    for (const p of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch",
                     "fontVariant", "fontKerning", "fontFeatureSettings",
                     "fontVariationSettings", "fontOpticalSizing", "letterSpacing",
                     "wordSpacing", "textTransform"] as const)
      probe.style[p] = pcs[p];
    probe.style.cssText += ";position:fixed;left:-9999px;top:0;visibility:hidden;white-space:pre";
    probe.textContent = grapheme;
    document.body.appendChild(probe);
    const rg = document.createRange();
    rg.selectNodeContents(probe);
    const width = rg.getBoundingClientRect().width;
    probe.remove();
    return Number.isFinite(width) && width > 0 ? width * scaleX : null;
  }

  let cur: CaretField | null = null, isField = false;
  // a terminal (the sign-in box in an agent's row in Settings) draws its own cursor: the hidden field
  // xterm types through is never given the block, which would stay behind once the terminal hides its own
  const trackable: (el: CaretField) => CaretField | null = el => {
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === "TEXTAREA") return el.closest(".xterm") ? null : el;
    if (el.tagName === "INPUT") return (el.type === "text" || el.type === "search") ? el : null;
    return el.closest<HTMLElement>("[contenteditable]");
  };

  // textarea and input path: rebuild the mirror with the field's font, box
  // and wrap rules, text up to the caret, then read the marker's spot
  function fieldCaret(el: CaretField){
    if (el.selectionStart == null) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    for (const p of ["fontFamily","fontSize","fontWeight","fontStyle","fontStretch",
                     "fontVariant","fontKerning","fontFeatureSettings","fontVariationSettings",
                     "fontOpticalSizing","lineHeight","letterSpacing","wordSpacing",
                     "textTransform","textIndent","textAlign","direction","tabSize",
                     "paddingTop","paddingRight","paddingBottom","paddingLeft",
                     "borderTopWidth","borderRightWidth","borderBottomWidth","borderLeftWidth"] as const)
      mirror.style[p] = cs[p];
    mirror.style.borderStyle = "solid";
    mirror.style.borderColor = "transparent";
    mirror.style.boxSizing = "border-box";
    // the width a line of text actually gets, which is the field's box less the
    // lane its scrollbar sits in. that lane is laid inside the box and taken
    // off the words, and this composer holds one open at all times, so a mirror
    // cut to the whole box gives every line room the field has not got: it
    // keeps a word on a line the field has already pushed down, and the block
    // then marks the caret in a text laid out differently from the one on
    // screen, one line up while the word hangs there and about a word to the
    // left once it drops
    // Layout uses the field's untransformed, fractional box. Viewport zoom and
    // an ancestor scale are applied below after wrapping is settled.
    const boxWidth = fieldBoxWidth(el, cs);
    const mirrorWidth = Math.max(0, boxWidth - gutterWidth(el, cs));
    mirror.style.width = mirrorWidth + "px";
    // a single-line input never wraps, it scrolls sideways instead
    mirror.style.whiteSpace = el.tagName === "INPUT" ? "pre" : "pre-wrap";
    mirror.style.wordWrap = el.tagName === "INPUT" ? "normal" : "break-word";
    const typed = el.value!.slice(0, el.selectionStart);
    const rest = el.value!.slice(el.selectionStart);
    mirror.textContent = typed;
    const mr = mirror.getBoundingClientRect();
    const fieldScaleX = boxWidth ? r.width / boxWidth : 1;
    const mirrorScaleX = mirrorWidth ? mr.width / mirrorWidth : 1;
    const rangeScaleX = Number.isFinite(fieldScaleX / mirrorScaleX)
      ? fieldScaleX / mirrorScaleX : 1;
    let kr, width = null;
    if (!rest && /\S$/.test(typed)){
      // live typing at the end of a word: any marker glyph would weld onto
      // that word, and at a full line the welded pair wraps in the mirror
      // while the real text stays put, so the block drew one line below the
      // caret; the right edge of the last typed character is the true spot
      const rg = document.createRange();
      rg.setStart(mirror.firstChild!, typed.length - 1);
      rg.setEnd(mirror.firstChild!, typed.length);
      const rr = rg.getClientRects()[0] || rg.getBoundingClientRect();
      kr = { left: rr.right, top: rr.top };
    } else if (!rest && / $/.test(typed) && el.tagName !== "INPUT"){
      // live typing spaces at a full line, measured against Chrome's own
      // caret: each space advances its full width while it still fits the
      // line, and once the spaces hang past the edge the caret pins about
      // 1.7px inside the content edge and rides there, on the space's own
      // line; it never drops until a real letter wraps
      const rg = document.createRange();
      rg.setStart(mirror.firstChild!, typed.length - 1);
      rg.setEnd(mirror.firstChild!, typed.length);
      const rr = rg.getClientRects()[0] || rg.getBoundingClientRect();
      const edge = mr.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) - 1.7;
      kr = { left: Math.min(rr.right, edge), top: rr.top };
    } else {
      const mark = document.createElement("span");
      // the marker carries the rest of the text so it wraps exactly like the
      // real field; its first fragment starts at the caret. at the very end
      // of the text a placeholder dot stands in on the spot typing lands,
      // which after a pressed line break is the start of the next line
      mark.textContent = rest || ".";
      mirror.appendChild(mark);
      kr = mark.getClientRects()[0] || mark.getBoundingClientRect();
      if (rest) width = textAdvance(mark.firstChild!, 0,
                                    graphemeAt(el.value!, el.selectionStart));
    }
    // an empty field shows its placeholder, and the block stands on that
    // placeholder's first letter at the letter's own width, as an empty
    // generated title does
    if (!width && !el.value && el.placeholder) width = generatedFirstAdvance(el, 1, true);
    if (width) width *= rangeScaleX;
    const m = fmetrics(cs);
    // the baseline is the marker's inline box top plus the font's ascent. the
    // marker offset, the field's own scroll and the ascent are all untransformed
    // pixels (the mirror sits outside the stage), so the vertical scale is
    // applied the same way the horizontal terms above already take it, to land
    // the baseline in the field's viewport space under a scaled stage. the
    // scroll is the one the field's words are drawn at, which while speech to
    // text listens is the layer over the field and can run on past the field's
    // own (ComposeFormat.drawnScroll)
    return { x: r.left + (kr.left - mr.left) * rangeScaleX
                     - el.scrollLeft * fieldScaleX,
             base: r.top + ((kr.top - mr.top) * rangeScaleX
                     - ComposeFormat.drawnScroll(el) * fieldScaleX + m.asc * fieldScaleX),
             fs: parseFloat(cs.fontSize), fbA: m.fbA, fbD: m.fbD, capH: m.capH,
             width, scaleX: fieldScaleX, clip: r };
  }

  // list indentation and the air after a marker keep their source characters
  // in zero-size text inside a box that owns their visible width. codemirror
  // can map either edge of that box, but an insertion point inside several
  // spaces has no glyph box of its own. spread those real document positions
  // across the box, and borrow only the row from a full-height edge
  function cmListSpaceCaret(view: import("@codemirror/view").EditorView, pos: number){
    let at, node, holder, from, to;
    try {
      at = view.domAtPos(pos);
      node = at.node;
      if (node.nodeType === 1){
        node = node.childNodes[at.offset] || node.childNodes[at.offset - 1];
      }
      if (!node || node.nodeType !== 3) return null;
      holder = node.parentElement && node.parentElement.closest(".md-li-gap, .md-li-ind");
      if (!holder || !view.contentDOM.contains(holder)) return null;
      from = view.posAtDOM(node, 0);
      to = view.posAtDOM(node, node.nodeValue!.length);
    } catch (e){ return null; }
    if (to <= from || pos < from || pos > to) return null;

    const before = view.coordsAtPos(from, -1);
    const after = view.coordsAtPos(to, 1);
    const tall = [before, after, view.coordsAtPos(from, 1), view.coordsAtPos(to, -1)]
      .find(q => q && q.bottom > q.top);
    if (!tall) return null;

    let left, right;
    if (holder.classList.contains("md-li-ind")){
      const r = holder.getBoundingClientRect();
      // The following marker may be shorter than the column it owns. Its real
      // source is right-aligned inside that column, so the final indentation
      // stop belongs at the source marker's measured start, not at the empty
      // left edge of the marker box.
      left = r.left;
      right = after && after.bottom > after.top ? after.left : r.right;
    } else {
      const mark = holder.closest(".md-li-mark");
      if (!mark) return null;
      const r = mark.getBoundingClientRect();
      left = before && before.bottom > before.top ? before.left : r.left;
      right = after && after.bottom > after.top ? after.left : r.right;
    }
    if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
    return { x: left + (right - left) * (pos - from) / (to - from),
             top: tall.top, bottom: tall.bottom };
  }

  const cmInlineMarks = new Set(["EmphasisMark", "StrikethroughMark", "CodeMark"]);
  function cmInlineMarkNode(view: import("@codemirror/view").EditorView, pos: number){
    try {
      const tree = window.CM6!.syntaxTree(view.state);
      for (const side of [-1, 1] as const){
        for (let node: CmNode | null = tree.resolveInner(pos, side); node; node = node.parent){
          if (cmInlineMarks.has(node.name)) return node;
        }
      }
    } catch (e) {}
    return null;
  }

  function cmInlineMarkAt(view: import("@codemirror/view").EditorView, pos: number){
    return !!cmInlineMarkNode(view, pos);
  }

  const cmRectHeight: (rect: import("@codemirror/view").Rect | null) => number = rect => rect && rect.bottom > rect.top
    ? rect.bottom - rect.top : 0;
  function cmRowsOverlap(a: import("@codemirror/view").Rect | null, b: import("@codemirror/view").Rect | null){
    if (!cmRectHeight(a) || !cmRectHeight(b)) return false;
    const overlap = Math.min(a!.bottom, b!.bottom) - Math.max(a!.top, b!.top);
    return overlap > Math.min(cmRectHeight(a), cmRectHeight(b)) * 0.5;
  }

  // Inline delimiter spans use their compact formatting box, two pixels below
  // the body-font box on this face. The block has a fixed height, so borrowing
  // that top makes it visibly dip even though the line never moved. Find the
  // body-height endpoint outside this exact mark on the already-selected row.
  // Row and horizontal affinity remain owned by CodeMirror's selected rect.
  function cmInlineBodyTop(view: import("@codemirror/view").EditorView, pos: number, selected: import("@codemirror/view").Rect, bodyHeight: number){
    const mark = cmInlineMarkNode(view, pos);
    if (!mark || !cmRectHeight(selected)) return selected && selected.top;
    const candidates = [
      view.coordsAtPos(mark.from, -1),
      view.coordsAtPos(mark.to, 1),
      view.coordsAtPos(mark.from, 1),
      view.coordsAtPos(mark.to, -1),
    ].filter(rect => cmRowsOverlap(rect, selected));
    if (!candidates.length) return selected.top;
    candidates.sort((a, b) =>
      Math.abs(cmRectHeight(a) - bodyHeight) -
      Math.abs(cmRectHeight(b) - bodyHeight));
    return candidates[0]!.top;
  }

  // Return the one visible DOM rectangle occupied by the next source
  // grapheme, but only when its logical start edge is the visual caret site
  // CodeMirror selected. In RTL that start is the range's right edge, so the
  // block extends left. At a distinct bidi or wrap affinity, the selected x
  // does not match that edge and the caller deliberately keeps a bounded cell.
  function cmGraphemeRect(view: import("@codemirror/view").EditorView, pos: number, grapheme: string, selected: import("@codemirror/view").Rect, logical: import("@codemirror/view").Rect | null, tolerance: number){
    if (!grapheme || /[\r\n]/.test(grapheme) ||
        !cmRectHeight(selected) || !cmRectHeight(logical) ||
        !cmRowsOverlap(selected, logical)) return null;
    try {
      const start = view.domAtPos(pos);
      const end = view.domAtPos(pos + grapheme.length);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      const rects = Array.from(range.getClientRects())
        .filter(rect => rect.width > 0 && rect.height > 0);
      if (rects.length !== 1 || !cmRowsOverlap(rects[0], selected)) return null;
      const rect = rects[0];
      const edge = Math.abs(logical!.left - rect.left) <=
        Math.abs(logical!.left - rect.right) ? rect.left : rect.right;
      if (Math.abs(logical!.left - edge) > tolerance ||
          Math.abs(selected.left - logical!.left) > tolerance) return null;
      return rect;
    } catch (e) { return null; }
  }

  // At a visible inline delimiter boundary, CodeMirror can return the end of
  // the smaller syntax span on one side and the start of the next grapheme on
  // the other. A block cursor covers that next grapheme, so two local sites on
  // the same row use its + side regardless of arrow direction. Association
  // still owns a real wrap boundary, and horizontally separated bidi sites:
  // those are different visual caret positions rather than one styled seam.
  function cmInlineGraphemeSide(view: import("@codemirror/view").EditorView, pos: number, before: import("@codemirror/view").Rect | null, after: import("@codemirror/view").Rect | null, localGap: number){
    if (!cmInlineMarkAt(view, pos) || !before || !after ||
        before.bottom <= before.top || after.bottom <= after.top) return 0;
    const overlap = Math.min(before.bottom, after.bottom) -
      Math.max(before.top, after.top);
    if (overlap <= Math.min(before.bottom - before.top,
                            after.bottom - after.top) * 0.5) return 0;
    return Math.abs(after.left - before.left) <= localGap ? 1 : 0;
  }

  // the formatted composer wears a codemirror editor of its own, laid over the
  // hidden textarea the row keeps its class on. the module hands back that
  // editor's view for the field, so the block reads the same coordinates the
  // file navigator does rather than a browser range that forgets which side of
  // a soft wrap the caret belongs on
  function composerView(el: Element){
    if (!el || !el.closest) return null;
    const shell = el.closest(".cffield");
    if (!shell) return null;
    const mirror = shell.querySelector(".cfmirror");
    const field = mirror && window.ComposeFormat && window.ComposeFormat.fieldOf(mirror);
    return (field && field.view) || null;
  }

  // An empty formatted composer shows codemirror's placeholder row, real text
  // standing where the first letter would, so the block takes that text's
  // first grapheme at the width it is drawn at. The range is laid out in
  // viewport pixels already, so no stage scale is added. A hidden placeholder
  // has no rectangle and keeps the half-em cell.
  function cmPlaceholderAdvance(view: import("@codemirror/view").EditorView){
    if (view.state.doc.length) return null;
    const holder = view.contentDOM.querySelector(".cm-placeholder");
    if (!holder) return null;
    const walk = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT) as TextWalker;
    let node;
    while ((node = walk.nextNode())){
      const grapheme = firstGrapheme(node.data);
      if (grapheme) return textAdvance(node, 0, grapheme);
    }
    return null;
  }

  // An empty row's line is set in the typewriter face (IBM Plex Mono), whose box
  // stands a pixel taller above the baseline than the typed words' face at the
  // same size, and the rect the block is read from is the line's own letters'.
  // The baseline is that rect's top plus the ascent of the face, and of the size,
  // the letters were laid in (the span inside the placeholder holds them), so
  // the block stands on the line's own baseline, the one the typed words' block stands on once a letter
  // is in. Only a shown line counts: a placeholder CodeMirror has hidden (the row
  // is listening) lends its rect to nothing.
  function cmPlaceholderAscent(view: import("@codemirror/view").EditorView, glyph: unknown, m: FontMetrics){
    if (glyph || view.state.doc.length) return m.asc;
    const holder = view.contentDOM.querySelector(".cm-placeholder");
    if (!holder || !holder.getClientRects().length) return m.asc;
    return fmetrics(getComputedStyle(holder.querySelector("span") || holder)).asc;
  }

  // codemirror owns the mapping from document positions to the decorated dom.
  // ask the view in its own editor rather than reading the browser selection: a
  // collapsed range inside a zero-size markdown marker has no height even though
  // codemirror still knows the insertion point, and at a soft-wrap boundary the
  // browser range loses the visual row the view's selection assoc records.
  // prefer the character before an interior position and the character after a
  // line start; the opposite side covers a zero-size decoration on the preferred
  // side. the file navigator and each formatted composer are the same kind of
  // editor, so both come through here with their own view.
  function cmCaret(view: import("@codemirror/view").EditorView, el: HTMLElement, m: FontMetrics, fs: number, scaleX: number, clip: { left: number; top: number; right: number; bottom: number }){
    const main = view.state.selection.main;
    if (!main.empty) return null;
    const pos = main.head, line = view.state.doc.lineAt(pos);
    const grapheme = graphemeAt(line.text, pos - line.from);
    const before = view.coordsAtPos(pos, -1);
    const after = view.coordsAtPos(pos, 1);
    const spaced = cmListSpaceCaret(view, pos);
    let selected = null;
    if (spaced){
      selected = { left: spaced.x, right: spaced.x,
                   top: spaced.top, bottom: spaced.bottom };
    } else {
      let side = main.assoc || (pos === line.from ? 1 : -1);
      if (grapheme && !/[\r\n]/.test(grapheme) &&
          cmInlineGraphemeSide(view, pos, before, after, 2 * scaleX)) side = 1;
      for (const s of [side, -side]){
        const q = s < 0 ? before : after;
        if (!q) continue;
        if (q.bottom > q.top){ selected = q; break; }
      }
    }
    if (!selected) return null;
    const glyph = cmGraphemeRect(view, pos, grapheme, selected, after, 2 * scaleX);
    // coordsAtPos and the glyph rect are viewport pixels, carrying the stage
    // scale; the layout-px ascent is scaled into that space before it sets the
    // baseline, and the body-height match runs in the same space
    const top = cmInlineBodyTop(view, pos, selected, m.boxH * scaleX);
    return { x: glyph ? glyph.left : selected.left, base: top + cmPlaceholderAscent(view, glyph, m) * scaleX,
             fs, fbA: m.fbA, fbD: m.fbD,
             capH: m.capH, width: glyph ? glyph.width : cmPlaceholderAdvance(view), scaleX, clip };
  }

  // contenteditable path: codemirror maps its own decorated document first;
  // every other editable uses the browser's collapsed range directly
  function ceCaret(el: HTMLElement){
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const m = fmetrics(cs);
    const er = el.getBoundingClientRect();
    const scaleX = el.offsetWidth ? er.width / el.offsetWidth : 1;
    // the box the block has to stay inside. an editable that scrolls inside a
    // pane of its own, which the file navigator's editor does, is bounded by
    // that pane and not by its own height: measured against itself a caret
    // scrolled out of sight still counts as inside, and the block then hangs
    // over whatever is drawn under the panel. the response's caret (replyCaret) is
    // bounded the same way by the answer's own scroller, less the band the sent
    // panel and the typing row lay over its foot, and by the scroller of the
    // response piped out beside a long reply while it stands in that (pipeEnter)
    const pane = el.closest(".cm-scroller, .replyview, #pipebox .mbbody") || el;
    let clip: { left: number; top: number; right: number; bottom: number } = pane.getBoundingClientRect();
    if (pane.classList.contains("replyview")){
      const band = (parseFloat(getComputedStyle(pane).getPropertyValue("--boxband")) || 0) * scaleX;
      clip = { left: clip.left, top: clip.top, right: clip.right, bottom: clip.bottom - band };
    }
    // the file navigator's editor first, then the composer's own if this is the
    // element it owns; either returns null and falls through to the range below
    if (fileNavView && el === fileNavView.contentDOM && fileNavView.hasFocus){
      const c = cmCaret(fileNavView, el, m, fs, scaleX, clip);
      if (c) return c;
    }
    const own = composerView(el);
    if (own && el === own.contentDOM && own.hasFocus){
      const c = cmCaret(own, el, m, fs, scaleX, clip);
      if (c) return c;
    }
    const sel = getSelection()!;
    if (sel.rangeCount){
      const rg = sel.getRangeAt(0);
      let rr = rg.getBoundingClientRect();
      // a caret on a line with nothing typed on it: chrome hands back a rect of
      // all zeros for that range, so there is no spot to read and the block
      // fell through to the whole field's box below, which put it halfway down
      // the file and out of the clip, and no caret showed at all on a new line.
      // an empty line still has a line break element on it, and that break is a
      // real inline box on that line: it sits on the column the first letter
      // would take and is exactly as tall as the font's own cell, which is the
      // same pair of numbers the branch above reads off a range that has a rect
      if (!rr.height && rg.startContainer.nodeType === 1){
        const n = rg.startContainer;
        const kid = n.childNodes[rg.startOffset] || n.lastChild;
        if (kid && kid.nodeName === "BR"){
          const q = document.createRange();
          q.selectNode(kid);
          rr = q.getBoundingClientRect();
        }
      }
      // An empty formatted quote hides its entire source prefix, so the
      // browser range has no rectangle. The composer still knows that line's
      // insertion point, including the space beside its quote bar. Use it
      // before the generic fallback centers the block in the whole field.
      if (!rr.height){
        const view = composerView(el);
        if (view && el === view.contentDOM && view.state.selection.main.empty){
          const main = view.state.selection.main;
          let point = null;
          try { point = view.coordsAtPos(main.head, main.assoc || 1); } catch (e) {}
          if (point && point.bottom > point.top){
            return { x: point.left, base: point.top + m.asc * scaleX, fs,
                     fbA: m.fbA, fbD: m.fbD, capH: m.capH,
                     width: null, scaleX, clip };
          }
        }
      }
      if (rr.height) return { x: rr.left, base: rr.top + m.asc * scaleX, fs, fbA: m.fbA, fbD: m.fbD,
                              capH: m.capH, width: editableAdvance(el, rg, rr), scaleX, clip };
    }
    // an empty editable gives a zero rect; park the block at the field's
    // start, on the baseline the strut line box will give the first letter.
    // the start is the content box's left edge and not the border box's: the
    // focused card's title indents its words by a padding, and a block parked
    // on the outer edge stood that whole inset left of where the first letter
    // then landed. the inset is layout px, so it takes the same scale the rect
    // took before the two are added
    const r = er;
    const inset = (parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft)) * scaleX;
    // r.height is a viewport rect; the layout-px box and ascent are scaled to
    // match it so the empty-field block centers correctly under a scaled stage
    return { x: r.left + inset, base: r.top + (r.height - m.boxH * scaleX) / 2 + m.asc * scaleX, fs,
             fbA: m.fbA, fbD: m.fbD, capH: m.capH,
             width: generatedFirstAdvance(el, scaleX), scaleX, clip };
  }

  // how far the block reaches, the "taller at the top" shape. in a card's title, 27px, it stands 3.4px
  // above the capitals' top and a fifth of the size (5.4px) below the line, so the tails of g, j, p, q and y sit
  // inside it, and it is as tall on every letter. every other field keeps at least the reach it had above the
  // capitals (about 0.24 of its text size, 4.08px in the 17px typing box) and takes the same fifth below. up is how far
  // it stands above the baseline (the capitals, then the reach over them), down how far below it, both in the
  // pixels the fixed overlay is laid in, which is the stage's scale
  const BLOCK_ABOVE_EM = 3.4 / 27, BLOCK_ABOVE_FIELD_EM = 0.24, BLOCK_BELOW_EM = 0.2;
  function blockBox(fs: number, capH: number | undefined, scale: number, title: boolean){
    const caps = capH && capH > 0 ? capH : fs * 0.7;
    const up = (caps + fs * (title ? BLOCK_ABOVE_EM : BLOCK_ABOVE_FIELD_EM)) * scale, down = fs * BLOCK_BELOW_EM * scale;
    return { up, down, height: up + down };
  }

  let raf = 0, px = 0, py = 0;
  function place(){
    raf = 0;
    const away = !!cur && cur.isConnected && !!cur.closest('[data-caret="away"]');
    if (away !== aside){ aside = away; stand(away); }
    if (!cur || !cur.isConnected){ cur = null; hide(); return; }
    if (underBox(cur)){ hide(); return; }
    // the search field's block rides its panel's opening: it is laid again on
    // every frame the panel's transform or opacity is running, so it stands on
    // the field's text spot as the panel moves, and it takes the panel's own
    // opacity, so it fades in with the bar and is whole the frame it lands
    let fade = "";
    if (cur === searchField && searchPanel.getAnimations().some(a => a.transitionProperty === "transform" || a.transitionProperty === "opacity")){
      fade = getComputedStyle(searchPanel).opacity;
      queue();
    }
    for (const el of cells) el.style.opacity = fade;
    const collapsed = isField ? cur.selectionStart === cur.selectionEnd : getSelection()!.isCollapsed;
    if (!collapsed){ hide(); return; }   // a selection marks its own spot
    const c: BlockCaret | null = isField ? fieldCaret(cur) : ceCaret(cur);
    if (!c){ hide(); return; }
    // A visible grapheme supplies its rendered advance. Spaces and tabs work
    // when the browser gives their range a usable width; generated placeholder
    // text can lend its first grapheme, while other empty positions, line
    // endings and zero-size decorated text keep the accepted half-em cell.
    // This changes only the fixed overlay; the editor and its text never move.
    // the block is a fixed overlay in viewport pixels, so its height and
    // vertical centering scale by the same stage factor its width and base
    // already use; at an unscaled stage this factor is 1 and the geometry is
    // exactly what it was
    const sx = c.scaleX || 1;
    const bw = Number.isFinite(c.width) && c.width! > 0
      ? c.width! : c.fs * 0.5 * sx;
    // one reach in every field, the title and the typing box alike (blockBox, above)
    const box = blockBox(c.fs, c.capH, sx, !isField && cur.classList.contains("title"));
    const bh = box.height, y = c.base - box.up;
    // a caret scrolled out of the field's box must not hover over other ui
    if (y + bh < c.clip.top - 1 || y > c.clip.bottom + 1 ||
        c.x + bw < c.clip.left - 1 || c.x > c.clip.right + 5){
      hide(); return;
    }
    // a caret row scrolled part way under the field's top rule, or past any
    // other edge of the scroller it lives in, must not paint a solid block over
    // the ui outside that field. clip both blended layers to the part of the
    // block that falls inside the scroller rectangle, keeping the same box so
    // the block still sits on its glyph within the field. the small tolerances
    // match the all-or-nothing check above so a fully seated block is never
    // touched, and a block that only overhangs the right edge, which the caret
    // at the end of a line does, keeps that overhang the way it always had it.
    const ct = Math.max(0, (c.clip.top - 1) - y);
    const cb = Math.max(0, (y + bh) - (c.clip.bottom + 1));
    const cl = Math.max(0, (c.clip.left - 1) - c.x);
    const cr = Math.max(0, (c.x + bw) - (c.clip.right + 5));
    const clipCss = (ct || cb || cl || cr)
      ? "inset(" + ct + "px " + cr + "px " + cb + "px " + cl + "px)" : "none";
    for (const el of cells){
      el.style.left = c.x + "px";
      el.style.top = y + "px";
      el.style.width = bw + "px";
      el.style.height = bh + "px";
      el.style.clipPath = clipCss;
    }
    if (!bar.classList.contains("on") || c.x !== px || y !== py){
      // restart the blink so the block lands solid, the way a native caret does
      hide(); void bar.offsetWidth;
      for (const el of cells) el.classList.add("on");
      px = c.x; py = y;
    }
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(() => pageStep("caret", place)); };
  queueFatCaret = queue;

  document.addEventListener<"focusin", Targeted<FocusEvent, CaretField>>("focusin", e => {
    const el = trackable(e.target);
    if (cur && cur !== el) cur.classList.remove("fc-hide");
    cur = el;
    isField = !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT");
    if (cur) cur.classList.add("fc-hide");
    // the answer's read-only caret wears the block's silver form
    const ro = !!cur && cur.classList.contains("reply");
    for (const c of cells) c.classList.toggle("ro", ro);
    queue();
  });
  document.addEventListener("focusout", () => {
    if (cur) cur.classList.remove("fc-hide");
    cur = null; queue();
  });
  document.addEventListener("selectionchange", queue);
  // the row of the box that listens marks itself and unmarks itself (dictation.js)
  new MutationObserver(() => queue()).observe(document.body,
    { subtree: true, attributes: true, attributeFilter: ["data-caret"] });
  document.addEventListener("input", queue, true);
  document.addEventListener("keyup", queue, true);
  document.addEventListener("scroll", queue, true);
  addEventListener("resize", queue);
  // A web font finishing can change advances without an input event. The app's
  // own data poll calls the same queue after it changes the DOM, so no separate
  // caret timer or animation loop is needed.
  if (document.fonts && document.fonts.addEventListener)
    document.fonts.addEventListener("loadingdone", queue);
}


// the card's snap runs once the board is up, again on the next frame, and once
// more when the web fonts land, since each of those can change a line's height
// under it. a resize changes the room itself, so it runs there too
requestAnimationFrame(() => requestAnimationFrame(snapCard));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(snapCard);
addEventListener("resize", snapCard);

renameMagicLayouts();
syncLayoutsOnce();
seedHiddenOnce();
applySavedLayout();
// ---- the board's live line ---------------------------------------------------
// The board rings this page whenever it changes (board-line.js says how): each
// line names the revision on disk and a mark of what moves with no save, and a
// page holding anything else reads the board, the same reading the 1.2 s timer
// made, drawn the same way. Every ring takes the timer's own path (poll's timed:
// a board standing still draws only what the clock moves, and a changed one is
// drawn in slices between the page's frames). A hidden window (closed to the
// Dock, minimized, covered, a tab behind others: document.hidden) draws nothing:
// the reading it holds takes the change in, the watches a still board runs go on
// (the chime, the pop-ups, the update, the settings), and the change is drawn
// once, in slices, at the first reading after the window is shown, which the
// line asks for as it is shown (deskOwed). A ring that lands in a panel's run or
// a page turn (cardsMoving in card-logic.js) is put off a moment and tried again,
// never dropped, since the change it brings has to be drawn; one reading at a
// time, at most one started by a ring each second.
//
// While the line is down, and until the first line comes, the timed refresh
// runs exactly as it did before there was a line (deskTimed), and it stops when
// a line is up. Its tick that lands inside a run or a page turn is skipped and
// the next one catches up; a refresh asked for by a send or a click still goes
// at once
let deskTicker = 0;
function deskTimed(on: boolean){
  if (on && !deskTicker) deskTicker = setInterval(() => { if (!cardsMoving()) poll(true); }, 1200);
  else if (!on && deskTicker){ clearInterval(deskTicker); deskTicker = 0; }
}
// what moves with the clock alone while the board stands still: each age in
// the outline and the list, and the line naming a lane whose agent has gone
// quiet. While the line is up and the window is on screen they are drawn from
// the reading held every DESK_TICK_MS, and at once when the window is shown
// again, each lane's quiet counted on from the board's clock in that reading
// (drawClock). Never while the banner says the board is unreachable, which
// drawListeners would take down, and never while the line is down, when the
// timed refresh draws the clock itself
const DESK_TICK_MS = 15000;
function deskTick(){
  if (document.hidden || !deskLine || !deskLine.up || pollFails >= 3 || !lastState || !deskHeld) return;
  const clock = { ...deskHeld.reading };
  const gone = typeof clock.now === "number" ? Math.max(0, Date.now() / 1000 - clock.now) : 0;
  try { drawClock(clock, gone); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("render", e);
  }
}
// the reading at load is the first; a page whose board-line.js did not load
// keeps the timed refresh for good
const deskLine = typeof BoardLine === "object" ? BoardLine.connect({
  held: () => deskHeld ? deskHeld.rev : null,
  read: () => poll(true),
  moving: cardsMoving,
  failed: () => pollFails > 0,
  up: () => deskTimed(false),
  down: () => deskTimed(true),
  first: poll(),
}) : null;
if (!deskLine){ poll(); deskTimed(true); }
setInterval(deskTick, DESK_TICK_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden) deskTick(); });
// ---- the board's live line ends

// ---- the board's worker --------------------------------------------------------
// The worker keeps nothing at all, and sw.js says why it is here: Chrome asked
// for one before it would offer an install for years, and though this Chrome no
// longer does, the offer should not turn on which Chrome is installed. A page
// served over plain http off loopback gets no worker, and the board runs the
// same there, so a refusal here is nothing to say out loud. The board has no
// control of its own for an install: it opens as a plain Chrome app window.
if ("serviceWorker" in navigator){
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
}

// The portrait view is the phone document itself. The adapter knows state,
// never its layout. This page stays mounted, with every unsaved Mac panel; the phone
// page is loaded on the first narrow and let go two minutes after the board is back
// on show (MacPhoneView's drop), then loaded again on the next narrow.
{
  const view = MacPhoneView;
  const adapter: PhoneViewAdapter = {
    capture: () => ({ project: activeProject, id: selectedId, browsing, home: homeOpen,
      rev: lastState?.rev, view: curView(), lastSel: { ...lastSel },
      drafts: view.readDrafts(els) }),
    ready: state => !!lastState && projectReady &&
      (!(Number.isFinite(state.rev) && Number.isFinite(lastState.rev)) || lastState.rev >= state.rev!),
    busy: () => !!draft || !!autoNext || !!document.querySelector('.title[contenteditable="true"]') ||
      Object.values(els).some(el => el.ta?.attachmentPending || trayBusy(el) || el.trayHold || el.sendsOut || el.sentHeld?.length),
    restore(state) {
      Object.assign(lastSel, state.lastSel);
      if (validActiveProjectIds.has(state.project) && (!LOCKED || LOCKED === state.project)) setTab(state.project!);
      setTicketViewOf(activeProject, state.view);
      if (state.id && els[state.id] && lastState!.boxes.some(b => b.id === state.id && b.project === activeProject)) {
        select(state.id, { browse: true }); setBrowsing(state.browsing);
      } else deselect();
      setHome(state.home);
      for (const [id, saved] of Object.entries(state.drafts)) view.writeDraft(els[id], saved);
      if (lastState) renderCarousel(lastState);
    },
    focus(state) {
      if (!state.home && state.id && state.drafts[state.id]?.focus) els[state.id]?.ta.focus({ preventScroll: true });
    },
  };
  window.macPhoneProject = LOCKED;
  window.macPhoneHost = view.createHost({ window, adapter, line: deskLine,
    childConnected(child) {
      installChromeShortcutGuard(child);
      installMacZoomGuard(child);
      for (const type of ["pointerdown", "click", "keydown"])
        child.addEventListener(type, chimeEnsure, true);
    },
    // a reload onto new files that waited for the board to be on show goes ahead
    changed() { fitStage(); restart.retry(); },
  });
  window.macPhoneHost.request(phoneWanted);
}

// ---- the Mac page's browser shortcuts ------------------------------------------
// Reload stays the browser's; Command+F is the board's own search key (searchFindKey, in card-logic.js). The card/editor commands and native window/OS
// controls keep their existing paths; only the listed page defaults are held.
function chromeShortcutBlocked(e: KeyboardEvent){
  if (e.isComposing) return false;
  const key = cardCommandKey(e);
  if (e.ctrlKey) return e.metaKey && !e.altKey && !e.shiftKey && key === "p";
  if (!e.metaKey) return !e.altKey && !e.shiftKey && ["escape", "f7", "f12"].includes(key);
  if (e.altKey) return !e.shiftKey && ["p", "i", "j", "c", "u", "l", "b"].includes(key);
  if (key === "t" || key === "g" || key === "n") return true;   // tabs; next/previous find; new/incognito window
  if (e.shiftKey) return ["c", "j", "backspace", "/", "?", "+", "="].includes(key);
  if (key === "arrowleft" || key === "arrowright"){
    // Command+arrows remain line/caret movement in either editor and native
    // fields. A text node inside a decorated editor is part of that editor.
    const editing = e.composedPath().some<EventTarget & Partial<HTMLElement>>(node => node.isContentEditable ||
      node.matches?.("input, textarea, [role='textbox'], .cm-editor"));
    return !editing;
  }
  return ["s", "p", "e", ".", "+", "=", "-", "0", "[", "]", "y", ","].includes(key);
}

function installChromeShortcutGuard(targetWindow: Window = window){
  if (!/^Mac/.test(navigator.platform) && navigator.userAgentData?.platform !== "macOS") return;
  targetWindow.addEventListener("keydown", e => {
    if (e.defaultPrevented || !e.cancelable || !chromeShortcutBlocked(e)) return;
    // Register last in the page so earlier window capture handlers have had
    // their turn. If one stopped here, only its browser default remains.
    if (e.cancelBubble){ e.preventDefault(); return; }
    const path = e.composedPath();
    let timer = 0;
    const clear = () => {
      clearTimeout(timer);
      for (const node of path){
        if (node !== targetWindow) node.removeEventListener("keydown", afterCapture, true);
        node.removeEventListener("keydown", afterBubble);
      }
    };
    const cancel = () => { e.preventDefault(); clear(); };
    // App handlers must see the original defaultPrevented state: Escape's
    // card action checks it, and CodeMirror must get to run file-save first.
    // A window-only listener would miss titles/settings that stop propagation.
    // These temporary observers run after the existing handlers at each node,
    // canceling only where propagation ends, never swallowing an app handler.
    const afterCapture: (event: Event) => void = event => { if (event === e && e.cancelBubble) cancel(); };
    const afterBubble: (event: Event) => void = event => {
      if (event === e && (e.cancelBubble || event.currentTarget === targetWindow || !e.bubbles)) cancel();
    };
    for (const node of path){
      if (node !== targetWindow) node.addEventListener("keydown", afterCapture, true);
      node.addEventListener("keydown", afterBubble);
    }
    // Cleanup also covers a handler that cancels and stops immediately. A
    // task, not a microtask, keeps observers installed for the whole dispatch.
    timer = setTimeout(clear, 0);
  }, true);
}
installChromeShortcutGuard();

function installMacZoomGuard(targetWindow: Window = window){
  if (!/^Mac/.test(navigator.platform) && navigator.userAgentData?.platform !== "macOS") return;
  // Chrome reports both trackpad pinch and Control+scroll as Control+wheel.
  // Keep propagation so the carousel, chart and editor still hear the wheel.
  targetWindow.addEventListener("wheel", e => {
    if (e.ctrlKey && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  // The same page can open in Safari, which sends separate pinch events.
  for (const type of ["gesturestart", "gesturechange"]){
    targetWindow.addEventListener(type, e => {
      if (e.cancelable) e.preventDefault();
    }, { capture: true, passive: false });
  }
}
installMacZoomGuard();

// the zone this Mac is in, sent to the board as the page opens and each time it
// comes back to the front (POST /timezone in server.py), so reminders are worked
// out in the person's own time wherever the board runs. one built-in call and a
// small post; the board keeps it only when it changed
function reportZone(){
  let zone: string | null = null;
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { zone = null; }
  if (zone) fetch("/timezone", { method: "POST", body: JSON.stringify({ timeZone: zone }) }).catch(() => {});
}
reportZone();
document.addEventListener("visibilitychange", () => { if (!document.hidden) reportZone(); });
window.addEventListener("pageshow", e => { if (e.persisted) reportZone(); });
