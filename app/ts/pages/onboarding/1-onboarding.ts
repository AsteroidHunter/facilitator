
// ---- the stage's fit: fitStage in index.html, at full size and in a smaller window ----
// the board scales its 1440 by 900 stage to the largest that fits inside its app frame (the window less
// --app-inset and the frame's edge, and FRAME_CLEAR more, under the bar), never above 1:1, then centres it
// across and down, and lifts it until the air under the card is the air over it. the card is what this
// page holds of the board's regions, so its right and foot are the board's content extent here. the
// scale and shift go to --st-s, --st-tx and --st-ty, which #obscene wears
const STAGE_W = 1440, STAGE_H = 900, STAGE_BAR = 41, FRAME_CLEAR = 16;   // index.html's
let stageScale = 1, stageTx = 0, stageTy = 0;
function fitStage(){
  const cs = getComputedStyle(document.body);
  const num: (v: string) => number = v => parseFloat(cs.getPropertyValue(v)) || 0;
  const inset = num("--app-inset"), edge = parseFloat(getComputedStyle(document.querySelector("main")!).borderTopWidth) || 0;
  const frameY = num("--frame-y"), frameH = num("--frame-h");
  const right = innerWidth - inset - edge - FRAME_CLEAR, left = inset + edge + FRAME_CLEAR;
  const bottom = innerHeight - inset - edge - FRAME_CLEAR;
  const availW = right - left, availH = bottom - STAGE_BAR;
  const allRight = STAGE_W * (0.32 + 0.36);   // --frame-x and --frame-w, as shares of the stage
  const top = STAGE_H * frameY, foot = STAGE_H * (frameY + frameH);
  const scale = Math.min(1, availW / allRight, availH / foot);
  const tx = Math.max(0, Math.min((innerWidth - STAGE_W * scale) / 2, right - allRight * scale));
  let ty = Math.max(0, Math.min((availH - STAGE_H * scale) / 2, availH - foot * scale));
  const even = (innerHeight - STAGE_BAR - (top + foot) * scale) / 2;
  ty = Math.min(ty, Math.max(even, -top * scale));
  stageScale = scale; stageTx = tx; stageTy = ty;
  document.body.style.setProperty("--st-s", String(scale));
  document.body.style.setProperty("--st-tx", tx + "px");
  document.body.style.setProperty("--st-ty", ty + "px");
}
fitStage();
addEventListener("resize", fitStage);
// seatGrow: the card is cut at its foot so the keyboard under it shows (--ob-cut). a card whose words
// need more room than that leaves would scroll, so it is let grow by what it would scroll (--ob-grow,
// which the sheet caps at the cut), until every line stands above the foot's fade with nothing to
// scroll, as the board's full card holds the same words. the keyboard makes room rather than be
// covered, since a card's bold key names light its keys: its foot stays where it stood and it is
// drawn smaller (--kb-s), with only its function row under the grown card (--kb-u), so its number
// row (delete) and every letter stay in view. a move to another card, or words that change, glide
// the card's foot and the keyboard to their new places, GROW_MS on the card's --gentle curve (the
// length the card's answers fold in, --answ-move), where they would jump in one frame; a resize
// moves them at once
const GROW_MS = 330, GROW_EASE = "cubic-bezier(.42,.06,.38,1)";
// the keyboard picture in its own pixels (KB_ROWS below): 336 tall, its function row 36, and that
// row with the number row, 96, under the card it is cut for
const KB_TALL = 336, KB_FN_ROW = 36, KB_UNDER = 96;
// the glide in flight, and where it goes from and to; what is laid over the card by hand follows it
// frame by frame (onGlide: the block caret, set up below)
let grows: Animation[] = [], grewFrom: string[] = [], grewTo: string[] = [];
let onGlide = () => {};
function seatGrow(glide = false){
  const view = document.querySelector<HTMLElement>(".box.sel .replyview");
  const main = document.querySelector<HTMLElement>("main");
  const keys = document.getElementById("obkeys");
  if (!view || !main || !keys) return;
  const css = document.body.style;
  const seat = () => [getComputedStyle(main).height, getComputedStyle(keys).top, getComputedStyle(keys).transform];
  // a glide in flight is drawn where it has got to, but one made this frame is not drawn yet
  const flying = grows.length > 0 && grows[0].playState === "running", at = flying ? grows[0].currentTime : null;
  const was = flying && grows[0].pending ? grewFrom : seat();
  for (const one of grows) one.cancel();
  grows = [];
  css.setProperty("--ob-grow", "0px");
  css.removeProperty("--kb-s");
  css.removeProperty("--kb-u");
  const need = Math.max(0, Math.ceil(view.scrollHeight - view.clientHeight));
  if (need){
    const cut = parseFloat(getComputedStyle(main).height);
    css.setProperty("--ob-grow", need + "px");
    const grown = parseFloat(getComputedStyle(main).height) - cut;
    const scale = parseFloat(getComputedStyle(document.body).getPropertyValue("--kb-scale"));
    if (grown > 0 && scale > 0){
      // the keyboard's foot where it stood: what showed of it, less the growth, now shows its number row too
      css.setProperty("--kb-s", String(Math.max(0.05, (scale * (KB_TALL - KB_UNDER) - grown) / (KB_TALL - KB_FN_ROW))));
      css.setProperty("--kb-u", String(KB_FN_ROW));
    }
  }
  const now = seat();
  // a person who asks for less motion gets none here either, as the sheet gives none
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!glide || still || now.every((v, i) => v === was[i])) return;
  // asked again on the way to the same place (the words of the card just shown are laid out, say),
  // the glide goes on as it was
  const same = flying && now.every((v, i) => v === grewTo[i]), from = same ? grewFrom : was;
  const how = { duration: GROW_MS, easing: GROW_EASE };
  grows = [main.animate({ height: [from[0], now[0]] }, how),
           keys.animate({ top: [from[1], now[1]], transform: [from[2], now[2]] }, how)];
  if (same) for (const one of grows) one.currentTime = at;
  grewFrom = from; grewTo = now;
  onGlide();
}
addEventListener("resize", () => seatGrow());
// ---- what card-logic.js reads off the page it runs in -----------------------
// the board's names for its state, its selected card and its cards, as
// index.html has them. the state is the board's reading of each card cut down
// to what card-logic.js asks of it here: the reply on show and the messages it
// answered, which is what the way back from an older reply reads (histExit),
// and whether the card is working, which the spinner's clock reads. each also
// carries what the ticket list reads of a card (its lane, title, whose turn
// it is, its replies and when the last came), set below
let lastState: HostState = { boxes: [] };
let selectedId: string | null = null;
const els: CardEls = {};
// the project on show and the task picked by its dot (activeProject and selectedTask in index.html).
// the onboarding is a lane of its own, and no task is picked
let activeProject = "onboarding";
let selectedTask: string | null = null;
// the board's way to show and select a card (select in index.html); here it
// is the onboarding's own move, set below. a click on a ticket comes here
let select: SelectFn = () => {};
// the formatted composer (compose-format.js) is not loaded: it fetches its
// editor from the board's server root, which a file page has not got, and the
// board keeps it off unless it is turned on. the row is the plain textarea, and
// these two answers are all card-logic.js asks the formatter about it
const ComposeFormat: ComposeStandIn = { focused: ta => document.activeElement === ta, fieldOf: () => null };

// ---- copied from index.html, where these live inline ------------------------
// boxHasSelection
function boxHasSelection(el: Node){
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  for (let i = 0; i < sel.rangeCount; i++){
    const r = sel.getRangeAt(i);
    if (!r.collapsed && r.intersectsNode(el)) return true;
  }
  return false;
}
// boxBand and watchBand: the band the answer's foot fade is cut to, under the sent panel and the row
function boxBand(reply: HTMLElement, wrap: HTMLElement, skip = 0){
  const clear = parseFloat(getComputedStyle(reply).marginBottom) || 0;
  const b = reply.getBoundingClientRect().bottom -
            (wrap.getBoundingClientRect().top + skip - clear);
  return Math.max(0, Math.round(b));
}
function watchBand(el: CardParts){
  const write = () => {
    const band = sentBand(el, boxBand(el.replyview, el.pendwrap));
    if (band === el.bandAt) return;
    el.bandAt = band;
    el.box.style.setProperty("--boxband", band + "px");
  };
  el.bandWrite = write;
  const ro = new ResizeObserver(write);
  ro.observe(el.pendwrap);
  ro.observe(el.replyview);
  if (el.replyview.parentElement) ro.observe(el.replyview.parentElement);
  write();
}
// riseBand and watchRise: the fade at the head of a scroller, as far as it has scrolled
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
  node.classList.toggle("upfade", up > 0);
}
function watchRise(node: HTMLElement){
  node.addEventListener("scroll", () => riseBand(node), { passive: true });
  riseBand(node);
}
// sentMarkAct: the arrow and the cross on a send that did not get through. nothing
// sent here can fail to get through, so neither is ever drawn
function sentMarkAct(){}
// the reply history's chevron
const CHEV_PATH = '<path d="M1 5.5 5.5 1.5 10 5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
function historyChevronSVG(){
  return '<svg class="histchev" width="11" height="7" viewBox="0 0 11 7"' +
         ' fill="none" aria-hidden="true">' + CHEV_PATH + "</svg>";
}
// paintTicketPane: one section of the ticket list, drawn when its signature
// changes, its rows' classes read off the card's one state (queueState and
// cardState in card-logic.js) and what the reader has read of it (seenReplies)
function paintTicketPane(pane: HTMLElement, pool: HostBox[], view: string, state: TicketPaneState, laneSig: string){
  const sig = view + "|" + laneSig + "|" +
              pool.map(b => b.id + b.ball + (b.writing ? "w" : "") + (b.bg ? "g" : "") + (b.done ? "d" : "") + b.pending +
                      ((seenReplies[b.id] || 0) >= (b.replies || 0) ? "r" : "") +
                      (b.id === selectedId ? "!" : "") + (b.task || "") + b.title +
                      (testReady(b) ? "T" : "") +
                      Math.floor((Date.now() / 1000 - (b.agentTs || 0)) / 60) + (b.agent || "")).join(",") +
              "|" + selectedTask;
  if (pane.dataset.sig === sig) return;
  pane.dataset.sig = sig;
  const selectedBefore = pane.querySelector(".trow.on")?.dataset.id;
  const keepScroll = pane.scrollTop;
  const oldPos: Record<string, number> = {};
  for (const prev of pane.children) if (prev.dataset && prev.dataset.id) oldPos[prev.dataset.id] = prev.getBoundingClientRect().top;
  pane.textContent = "";
  for (const b of pool){
    const s = queueState(b);
    const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
    const read = seenReplies[b.id] || 0;
    const isYours = s === "yours" || (s === "new" && b.ball === "you");
    const isMatch = selectedTask && b.task === selectedTask;
    const isTest = testReady(b);
    const r = h("div", "trow" + (b.id === selectedId ? " on" : "") + (busy ? " working" : "") +
                (s === "yours" && read >= (b.replies || 0) ? " seen" : "") +
                (isYours ? " yours" : "") +
                (s === "queued" || (s === "new" && b.ball !== "you") ? " queuedc" : "") +
                (s === "done" ? " donec" : "") +
                (isMatch ? " match" : "") +
                (isTest ? " testc" : ""));
    const inner = h("div", "trowin");
    const omni = appendOmniRowArt(r, inner, b);
    const ttl = h("div", "ttl", b.title);
    inner.appendChild(ttl);
    const meta = h("div", "tmeta");
    const ageSpan = h("span", "tage");
    clockText(ageSpan, busy ? spinGlyph(b.id, b) : shortAge(b.agentTs!));
    meta.appendChild(ageSpan);
    inner.appendChild(meta);
    r.appendChild(inner);
    r.dataset.id = b.id;
    r.addEventListener("click", e => { if (isTest && onFold(r, e)) unfoldTicket(b.id); else select(b.id); });
    pane.appendChild(r);
  }
  if (!pool.length) pane.appendChild(h("div", "tempty", view === "done" ? "no done chats yet" : view === "docked" ? "no docked chats yet" : view === "deferred" ? "no deferred chats yet" : "no open chats here"));
  pane.scrollTop = keepScroll;
  // surviving rows glide to their new spots, instead of teleporting on a re-sort
  for (const row of pane.children as HTMLCollectionOf<HTMLElement>){
    const was = row.dataset && oldPos[row.dataset.id!];
    if (was == null) continue;
    const dy = was - row.getBoundingClientRect().top;
    if (Math.abs(dy) < 2) continue;
    row.style.transition = "none";
    row.style.transform = "translateY(" + dy + "px)";
    void row.offsetHeight;
    row.style.transition = "transform 220ms cubic-bezier(0.25, 1, 0.5, 1)";
    row.style.transform = "";
    row.addEventListener("transitionend", () => { row.style.transition = ""; }, { once: true });
  }
  // reveal a newly selected row only in the section on show
  if (selectedBefore !== selectedId && view === curView())
    pane.querySelector(".trow.on")?.scrollIntoView({ block: "nearest" });
}
// tickBands: each section's top and foot fade, as deep as it can still scroll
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
  new ResizeObserver(read).observe(pane);
  read();
}

// ---- the onboarding ------------------------------------------------------------
(() => {
  // the knobs
  // the board's own version (#npversion in index.html), which the server writes in
  const VERSION = document.querySelector<HTMLMetaElement>('meta[name="facilitator-version"]')?.content || "";
  const LOGO = "/m-splash-squid.png";
  // where the Tab hint stands: the card's answer (reply), a ghost after the
  // title's last letter (title), the empty reply box (box) or the top bar (bar)
  const HINT_SPOTS = ["reply", "title", "box", "bar"];
  const asked = new URLSearchParams(location.search).get("hint") || (/hint=(\w+)/.exec(location.hash) || [])[1];
  const HINT = HINT_SPOTS.includes(asked) ? asked : "reply";
  // the card the ticket list first fades in on, and stays from
  const LIST_FROM = "tickets";
  // the card the magic box with the photo of the phone app stands beside
  const PHOTO_ON = "phone";

  // the words. a key's name is bold wherever a card names one; its words are
  // held together, so a key is never broken over two lines. a key's names are
  // in lower case, but for the first word of one that starts a sentence or a
  // list item, and a letter key is a capital
  const key: (name: string) => string = name => "**" + name.replace(/ /g, "\u00a0") + "**";
  const HI = "Hi there!";
  const BLURB = "Facilitator is an opinionated and minimalist interface for interacting with claude or codex.\n\n" +
    "Facilitator's UI is designed to help you ship more by atomizing your builds and orchestrating several subagents.";
  const WELCOME = BLURB + "\n\nPress " + key("→") + " to begin onboarding.";
  const TAB_HINT = "Press " + key("tab") + " to answer.";
  const TAB_HINT_PLAIN = "Press tab to answer";
  // the way back to an earlier question, once, on the last page, under the
  // answers it would change
  const BACK_LINE = "To change any of the previous answers, press " + key("control + shift + ↑");
  const NEXT = "Press " + key("control + shift + →") + " to continue!";
  // the last page's key to go on, set off from the answers above it by the
  // last card's three stars
  const NEXT_KEPT = "If the entered information looks correct, press " + key("control + shift + →") + " to continue!";
  // the phone card's key to go on, with the full stop it was given
  const NEXT_PHONE = "Press " + key("control + shift + →") + " to continue.";
  // the FIN card's key to end the run
  const FINISH = "Press " + key("control + shift + backspace") + " to mark this card done and open your board.";
  // a question may give choices, listed in its note: a number or a choice's own
  // words pick one, and what anyone types that is not one of them is kept as
  // typed. none does now: each answer is the person's own words
  const numbered: (list: string[]) => string = list => list.map((one, i) => (i + 1) + ". " + one).join("\n");
  // the onboarding card's questions, one reply of the card each, in order.
  // field is where the answer is kept and noun what a correction calls it.
  // every question is needed: empty is the line an empty send is asked again
  // with. check, where a question has one, gives the line that a send is asked
  // again with (an empty box included), or nothing when the send is good
  const NAME_EMPTY = "Please enter your name to go on.";
  const EMAIL_EMPTY = "Please enter your email to go on.";
  const WORK_EMPTY = "Please say what you will use Facilitator for to go on.";
  const EMAIL_BAD = "That does not look like an email. Please try name@example.com.";
  const emailProblem: (text: string) => string = text => !text ? EMAIL_EMPTY : address(said(text)) ? "" : EMAIL_BAD;
  const QUESTIONS: Question[] = [
    { field: "name", ask: "What should we call you?", noun: "name", empty: NAME_EMPTY },
    { field: "email", ask: "What's your email?", noun: "email", empty: EMAIL_EMPTY, check: emailProblem },
    { field: "work", ask: "What will you mostly use Facilitator for?", noun: "answer", empty: WORK_EMPTY },
  ];
  // the board's marks a card's words can hold, each written as a character of
  // its own that render below swaps for the mark: the four section chips of the
  // card's top bar, Doing's sun, Docked's cloud, Deferred's moon and Done's
  // cross, and the last card's three stars
  const MARK = { sun: "\uE001", dock: "\uE002", moon: "\uE003", cross: "\uE004", stars: "\uE005" };
  // the words of the 101: Phone App card, as they were given, with the last line
  // changed on Dec 2. the picture of the phone app stands beside them, in the
  // magic box (PHONE_IMAGE below)
  const PHONE_APP =
    "The Facilitator comes with a phone companion app!\n\n" +
    "The phone app is also hotkey-enabled and works as well as the mac version with a small keyboard, " +
    "allowing you to get work done even when you don't have your laptop!\n\n" +
    "Currently, the phone app connects to your Facilitator board on the laptop via **Tailscale**.\n\n" +
    "Once Tailscale is installed on your Mac and iPhone, setting up the phone app should take <5 minutes. " +
    "Just press the phone button at the right of the top bar.";
  // the cards: the Welcome, the one onboarding card, the four 101 cards and the
  // last card, You are all set up, whose done ends the run
  const CARDS: OnboardingSpec[] = [
    { id: "welcome", title: "Welcome!" },
    { id: "onboard", title: "Let's onboard you onto the Facilitator!", questions: QUESTIONS },
    { id: "cards", title: "101: Atomizing asks",
      say: "The only \"rule\" to make the best of the Facilitator is *atomize your asks.*\n\n" +
           "If you are building *n* features or solving *n* bugs or planning a spec with *n* phases, " +
           "put them on *n* different cards!\n\n" +
           "The claude or codex agent connected to a project acts as an *orchestrator*. It assigns different " +
           "tasks to different subagents, which speeds up implementation. The orchestrator also retains a lot " +
           "more context about a build session than a single agent ever could." },
    { id: "tickets", title: "101: Tickets",
      say: "Cards are shown as a list of tickets on the left side.\n\n" +
           "Standard tickets have three states:\n\n" +
           "- Yellow: Awaiting your input\n" +
           "- Grey: Queued\n" +
           "- Green: Actively working\n\n" +
           "And tickets can be put in four buckets:\n\n" +
           "- " + MARK.sun + " Doing: Tasks you are actively working on\n" +
           "- " + MARK.dock + " Docked: Tasks that you will pick up very soon\n" +
           "- " + MARK.moon + " Deferred: Tasks for some later coding sprint\n" +
           "- " + MARK.cross + " Done: Tasks that are complete\n\n" +
           "Bonus: after you iterate on a project for a while, tickets/cards act as a knowledge base for your projects." },
    { id: "hotkeys", title: "101: Hotkeys",
      // the heart in the text's own black: the text-style heart, never the red emoji
      say: "The Facilitator \u2665\uFE0E hotkeys!\n\n" +
           "Pro-tip: hover your cursor over the bolded hotkeys\n\n" +
           "Here are some basic hotkeys:\n" +
           "- " + key("←") + " and " + key("→") + " switches cards\n" +
           "- " + key("Control + shift + ←/→") + " switches cards when your cursor is in the compose box\n" +
           "- " + key("Shift + enter") + " add a new line\n" +
           "- " + key("Command + T") + " creates a new card\n" +
           "- " + key("Command + F") + " opens the search bar\n" +
           "- Holding " + key("control + S") + " scrolls the agent's answer down, or " + key("double tap S") +
           " and hold it to scroll up\n" +
           "- To organize cards:\n" +
           "  - " + MARK.sun + " Doing: " + key("Control + shift + [") + "\n" +
           "  - " + MARK.dock + " Docked: " + key("Control + shift + ]") + "\n" +
           // the backslash is doubled so the markdown keeps it
           "  - " + MARK.moon + " Deferred: " + key("Control + shift + \\\\") + "\n" +
           "  - " + MARK.cross + " Done: " + key("Control + shift + delete") },
    { id: "phone", title: "101: Phone App", next: NEXT_PHONE, say: PHONE_APP },
    { id: "fin", title: "You are all set up", closing: true,
      say: "Thank you for trying out the facilitator!\n\n" +
           "If you encounter bugs or have feedback, please use the bug button on the top-right corner.\n\n" +
           "Your ideas could be instrumental in shaping this product!\n\n" +
           MARK.stars },
  ];

  // the timings. the keyboard fades in over the first answer's whole way in,
  // the send's flight and then the page turn to the next question
  // (SENT_FLIGHT_MS and TURN_GLIDE_MS in card-logic.js), so the two end together.
  // the last page's keys light once its turn has landed and a breath more. a
  // light fades in, holds and fades out; a key the pointer lights comes in sooner
  const KEYS_IN_MS = SENT_FLIGHT_MS + TURN_GLIDE_MS;
  const KEYS_LATE_MS = 400;   // the keyboard on a 101 card reached before any answer
  const LANDED_WAIT_MS = TURN_GLIDE_MS + 200;
  const LIGHT = { inMs: 600, holdMs: 1500, outMs: 700 };
  const LIGHT_SHORT = { inMs: 400, holdMs: 1000, outMs: 400 };
  const LIGHTS_GAP_MS = 200;    // between the last page's two chords

  // the answers, held in this page until the summary card is passed, when they
  // are saved as the board's profile (and again when the last card is marked
  // done). the time zone is not asked:
  // it is read off the machine the page runs on, and shown on the last page
  const profile: OnboardingProfile = { name: null, email: null, work: null, timeZone: null };
  try { profile.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) {}
  window.onboardingProfile = profile;

  // the marks the board draws on its chips and in its bar (index.html's CLIP_ICON,
  // SEND_ICON and moon; the sun and the cloud are card-logic.js's own)
  const CLIP_ICON = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>';
  const SEND_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M7 11.5V3.5M3.6 6.9 7 3.5l3.4 3.4" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const MOON_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
  // THE PHONE APP PICTURE (in the magic box beside 101: Phone App): the phone
  // app on a phone on its stand (assets/phone_app_on_stand.webp, 854 by 949,
  // served by server.py), filling the box in its own shape as the board's
  // picture in a box does (.mbimg)
  const PHONE_IMAGE = '<img class="mbimg" src="/assets/phone_app_on_stand.webp" ' +
    'alt="The Facilitator phone app open on a phone on a stand, a keyboard in front of it">';
  // each mark of MARK as it is drawn in a card's words; the cross has no
  // picture of its own on the board, its bars are drawn by the sheet (.obcross)
  const MARKS: Record<string, string> = {
    [MARK.sun]: '<span role="img" class="obmark" aria-label="sun">' + SUN_ICON + "</span>",
    [MARK.dock]: '<span role="img" class="obmark" aria-label="sun with cloud">' + DOCK_ICON + "</span>",
    [MARK.moon]: '<span role="img" class="obmark" aria-label="moon">' + MOON_ICON + "</span>",
    [MARK.cross]: '<span role="img" class="obmark obcross" aria-label="cross"></span>',
    [MARK.stars]: '<span class="obstars" role="separator">* * *</span>',
  };
  const withMarks: (html: string) => string = html => html.replace(/[\uE001-\uE005]/g, c => MARKS[c]);

  document.body.classList.add("hint-" + HINT);
  // the board's own paper, read off the board this page is laid over, for what
  // is drawn in it (the page itself stands on white); opened on its own the
  // page keeps the sheet's
  try {
    const paper = parent !== window && parent.getComputedStyle(parent.document.body).getPropertyValue("--paper").trim();
    if (paper) document.body.style.setProperty("--paper", paper);
  } catch (e) {}
  const sections = document.getElementById("sections")!;
  let caretQueue = () => {};

  // ---- the keyboard ---------------------------------------------------------------
  // the hotkey map's keyboard (facilitator-mocks/mock-hotkey-map-20261008.html),
  // drawn the way it draws it: its layout rows, one legend a key, the shifted
  // characters left off. a key that comes twice is told apart by its side,
  // the right one named with -r (shift-r), so a light picks the left one
  const KB_U = 60, KB_FN = 36, KB_GAP = 8, KB_HALF = 4;
  const KB_ROWS: KeyRow[] = [
    { fn: true, keys: [{ k: "esc", w: 1.5, word: "esc", a: "l" }, ...[...Array(12)].map((_, i) => ({ k: "f" + (i + 1), fk: "F" + (i + 1) })), { k: "touchid" }] },
    { keys: [..."`1234567890-=".split("").map(c => ({ k: c, main: c })), { k: "delete", w: 1.5, word: "delete", a: "r" }] },
    { keys: [{ k: "tab", w: 1.5, word: "tab", a: "l" }, ..."QWERTYUIOP".split("").map(c => ({ k: c.toLowerCase(), letter: c })),
             { k: "[", main: "[" }, { k: "]", main: "]" }, { k: "\\", main: "\\" }] },
    { keys: [{ k: "caps", w: 1.75, word: "caps lock", a: "l" }, ..."ASDFGHJKL".split("").map(c => ({ k: c.toLowerCase(), letter: c })),
             { k: ";", main: ";" }, { k: "'", main: "'" }, { k: "return", w: 1.75, word: "return", a: "r" }] },
    { keys: [{ k: "shift", w: 2.25, word: "shift", a: "l" }, ..."ZXCVBNM".split("").map(c => ({ k: c.toLowerCase(), letter: c })),
             { k: ",", main: "," }, { k: ".", main: "." }, { k: "/", main: "/" }, { k: "shift", w: 2.25, word: "shift", a: "r" }] },
    { keys: [{ k: "fn", sym: "fn", a: "r" }, { k: "ctrl", sym: "⌃", word: "control", a: "r" }, { k: "opt", sym: "⌥", word: "option", a: "r" },
             { k: "cmd", w: 1.25, sym: "⌘", word: "command", a: "r" }, { k: "space", w: 5 },
             { k: "cmd", w: 1.25, sym: "⌘", word: "command", a: "l" }, { k: "opt", sym: "⌥", word: "option", a: "l" },
             { k: "left", arrow: "left", half: "bottom" }, { k: "up", arrow: "up", half: "top" },
             { k: "down", arrow: "down", half: "bottom", sameColumn: true }, { k: "right", arrow: "right", half: "bottom" }] },
  ];
  const ARROW: Record<string, string> = { left: "M7 1 L1 5 L7 9 Z", right: "M1 1 L7 5 L1 9 Z", up: "M1 7 L5 1 L9 7 Z", down: "M1 1 L5 7 L9 1 Z" };
  const arrowSvg = (dir: string, size: number) => {
    const wide = dir === "up" || dir === "down";
    const w = wide ? 10 : 8, ht = wide ? 8 : 10;
    return '<svg width="' + w * size / 8 + '" height="' + ht * size / 8 + '" viewBox="0 0 ' + w + " " + ht +
           '"><path d="' + ARROW[dir] + '" fill="currentColor"/></svg>';
  };
  const keyboard = h("div");
  keyboard.id = "obkeys";
  keyboard.setAttribute("aria-hidden", "true");
  {
    const seen = new Set<string>();
    let y = 0;
    for (const row of KB_ROWS){
      const rh = row.fn ? KB_FN : KB_U;
      let x = 0, colX = 0;
      for (const k of row.keys){
        const w = k.w || 1;
        const kx = k.sameColumn ? colX : x;
        if (!k.sameColumn){ colX = x; x += w; }
        let top = y + KB_GAP / 2, height = rh - KB_GAP;
        if (k.half === "top") height = rh / 2 - KB_GAP / 2 - KB_HALF / 2;
        if (k.half === "bottom"){ top = y + rh / 2 + KB_HALF / 2; height = rh / 2 - KB_GAP / 2 - KB_HALF / 2; }
        const one = h("div", "obkey");
        one.dataset.k = seen.has(k.k) ? k.k + "-r" : k.k;
        seen.add(k.k);
        Object.assign(one.style, { left: kx * KB_U + KB_GAP / 2 + "px", top: top + "px",
                                   width: w * KB_U - KB_GAP + "px", height: height + "px" });
        const legend = k.arrow ? '<span class="c">' + arrowSvg(k.arrow, 7) + "</span>" :
                       k.fk ? '<span class="c fk">' + k.fk + "</span>" :
                       k.main || k.letter ? '<span class="c letter">' + (k.main || k.letter)!.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" } as Record<string, string>)[c]) + "</span>" : "";
        one.innerHTML = legend + (k.sym ? '<span class="sym ' + k.a + '">' + k.sym + "</span>" : "") +
                        (k.word ? '<span class="word ' + k.a + '">' + k.word + "</span>" : "");
        keyboard.appendChild(one);
      }
      y += rh;
    }
    keyboard.style.width = Math.max(...KB_ROWS.map(r => r.keys.filter(k => !k.sameColumn).reduce((a, k) => a + (k.w || 1), 0))) * KB_U + "px";
    keyboard.style.height = y + "px";
    document.getElementById("obstage")!.before(keyboard);
  }
  // the keyboard comes in once and then stays, on every card after
  function showKeys(ms: number){
    if (keyboard.classList.contains("on")) return;
    keyboard.style.setProperty("--keys-in", ms + "ms");
    keyboard.classList.add("on");
  }
  // the lights, and every wait that leads to one, are kept so a move to
  // another card can call them all off
  let lightTimers: number[] = [];
  function later(fn: () => void, ms: number){ lightTimers.push(setTimeout(fn, ms)); }
  function setLit(names: string[], on: boolean, ms: number){
    for (const name of names){
      // escaped, so the backslash key's name does not end the selector's string
      const one = keyboard.querySelector('.obkey[data-k="' + CSS.escape(name) + '"]');
      // a key the pointer is lighting stays lit when a chord's light goes
      if (!one || (!on && hovered.includes(name))) continue;
      one.style.setProperty("--lit-ms", ms + "ms");
      one.classList.toggle("lit", on);
    }
  }
  // a chord lights after delay and goes out after its hold; it answers when it is out
  function pulse(names: string[], t: { inMs: number; holdMs: number; outMs: number }, delay = 0){
    later(() => setLit(names, true, t.inMs), delay);
    later(() => setLit(names, false, t.outMs), delay + t.inMs + t.holdMs);
    return delay + t.inMs + t.holdMs + t.outMs;
  }
  // a light called off fades out
  function unlight(){
    for (const t of lightTimers) clearTimeout(t);
    lightTimers = [];
    hovered = [];
    for (const one of keyboard.querySelectorAll(".obkey.lit")){
      one.style.setProperty("--lit-ms", LIGHT.outMs + "ms");
      one.classList.remove("lit");
    }
  }
  // a key's name on a card (the only words there in bold) lights its keys
  // while the pointer is over it, the way a chord lights, and lets them fade
  // when the pointer goes. a lone key written after "and" or a comma just after
  // a chord, as in "Control + Shift + ← and →" or in
  // "Control + Shift + [, ], \ and Delete", is that chord with its last key
  // changed, so it lights with the chord's other keys. two keys written as
  // one, as in "Control + shift + ←/→", both light. "double tap S" is the chord
  // written before it with that key tapped twice, as in "Holding control + S
  // scrolls ... down, or double tap S and hold it", so it lights that chord
  const KEY_NAMES: Record<string, string> = { control: "ctrl", shift: "shift", command: "cmd", option: "opt",
                      "←": "left", "→": "right", "↑": "up", "↓": "down",
                      enter: "return", backspace: "delete", delete: "delete", tab: "tab", escape: "esc" };
  const keysOf: (text: string) => (string | null)[] = text => text.replace(/\u00a0/g, " ").split(/[+/]/).map(part => part.trim().toLowerCase())
                             .map(part => KEY_NAMES[part] || (/^[a-z0-9[\]\\]$/.test(part) ? part : null));
  const TAPPED = /^double tap /i;
  function chipKeys(chip: Element){
    const text = chip.textContent.replace(/\u00a0/g, " ");
    const keys = keysOf(text.replace(TAPPED, ""));
    if (!keys.every(Boolean)) return [];
    if (TAPPED.test(text)){
      for (let at = chip.previousSibling; at; at = at.previousSibling){
        if (at.nodeName !== "B") continue;
        const chord = keysOf(at.textContent!);
        if (chord.every(Boolean) && chord[chord.length - 1] === keys[keys.length - 1]) return chord as string[];
      }
      return keys as string[];
    }
    let at: WordNode = chip;
    while (keys.length === 1){
      const between = at.previousSibling, chord = between && between.previousSibling;
      if (!(between && between.nodeType === 3 && (between.data === " and " || between.data === ", ") &&
            chord && chord.nodeName === "B")) break;
      const lead = keysOf(chord.textContent!);
      if (!lead.every(Boolean)) break;
      if (lead.length > 1) return [...lead.slice(0, -1), ...keys] as string[];
      at = chord;
    }
    return keys as string[];
  }
  let hovered: string[] = [];
  function hoverKeys(names: string[]){
    const gone = hovered.filter(name => !names.includes(name));
    hovered = names;
    setLit(gone, false, LIGHT.outMs);
    setLit(names, true, LIGHT_SHORT.inMs);
  }
  sections.addEventListener<"pointerover", Targeted<PointerEvent, MaybeElement>>("pointerover", e => {
    const chip = e.target.closest && e.target.closest(".reply b");
    hoverKeys(chip ? chipKeys(chip) : []);
  });
  sections.addEventListener("pointerleave", () => hoverKeys([]));

  // ---- the magic box beside 101: Phone App -----------------------------------
  // the board's magic box beside the card (#magicbox in index.html), with the
  // photo of the phone app in it. it stands only beside its card (PHOTO_ON),
  // and comes and goes with that card at once, as a box already open on a card
  // does when the board shows that card. it stands where the board stands one
  // (magicPlace and magicRoom there): MagicBox.place beside the card's own
  // rectangle, in the room right of the card out to the inner edge of the
  // board's app frame (#appframe, --app-inset in from the window and an edge
  // line), at least FRAME_CLEAR from either, and no further from the card than
  // MagicBox.GAP of its width. the box stands in #obscene, in the stage's
  // pixels, and the stage's scale and shift are the board's rule (fitStage above). the photo asks for
  // its own size with the bar as its head, as the board's view asks for a
  // picture (view.want in card-logic.js), and the box takes its shape. a window
  // with too little room beside the card for the board's box does not show it
  // (MagicBox.place's shown) and shows it again once the room is back, and the
  // photo still on its way keeps it hidden, as on the board
  const BOX: OnboardingBox = { el: document.getElementById("magicbox")! };
  BOX.bar = BOX.el.querySelector(".mbbar")!;
  BOX.body = BOX.el.querySelector(".mbbody")!;
  BOX.body.innerHTML = PHONE_IMAGE;
  BOX.photo = BOX.body.querySelector("img")!;
  function placeBox(){
    const on = cards[at].spec.id === PHOTO_ON;
    BOX.el.classList.toggle("on", on);
    if (!on) return;
    // the card's rectangle on the stage, as magicRoom reads it in index.html, at the
    // board's full card height: the box is sized and centred from the card's height,
    // and the cut at this card's foot for the keyboard is this page's own
    const S = stageScale || 1, sr = document.getElementById("obscene")!.getBoundingClientRect();
    const r = document.querySelector("main")!.getBoundingClientRect();
    const tall = STAGE_H * (parseFloat(getComputedStyle(document.body).getPropertyValue("--frame-h")) || 0);
    const rect = { left: (r.left - sr.x) / S, top: (r.top - sr.y) / S, width: r.width / S, height: tall };
    const edge = parseFloat(getComputedStyle(BOX.el).borderRightWidth) || 0;
    const inset = parseFloat(getComputedStyle(document.body).getPropertyValue("--app-inset")) || 0;
    const fit = { scale: S, tx: stageTx, right: innerWidth - inset - edge, clear: FRAME_CLEAR };
    const photo = BOX.photo!, edges = BOX.el.offsetWidth - BOX.el.clientWidth;
    if (!photo.complete || !photo.naturalWidth || !MagicBox.place(rect, fit).shown){
      BOX.el.style.visibility = "hidden";
      return;
    }
    const seat = MagicBox.place(rect, fit, { width: photo.naturalWidth + edges, height: photo.naturalHeight + edges,
                                             head: BOX.bar!.offsetHeight });
    Object.assign(BOX.el.style, { left: seat.left + "px", top: seat.top + "px", width: seat.width + "px",
                                  height: seat.height + "px", visibility: "" });
  }
  BOX.photo.addEventListener("load", placeBox);
  addEventListener("resize", placeBox);
  // ---- one card, built the way makeBox builds one (in index.html) ------
  function makeCard(spec: OnboardingSpec){
    const box = h("article", "box");
    box.id = "box-" + spec.id;   // the spinner reads its card's id after "box-"
    const topbar = h("div", "topbar");
    const barHint = h("span", "obbarhint");
    // the reply history (in index.html): hidden until the card has an
    // older reply to step back to
    const histctl = h("div", "histctl");
    histctl.setAttribute("role", "group");
    histctl.setAttribute("aria-label", "reply history");
    histctl.setAttribute("aria-hidden", "true");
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
    histUp.disabled = histDown.disabled = true;
    histUp.tabIndex = histDown.tabIndex = -1;
    histctl.append(histPos, histDown, histUp);
    const sun = h("button", "sunbtn");
    sun.innerHTML = SUN_ICON;
    sun.setAttribute("aria-disabled", "true");   // the chip of the section the card stands in
    const dock = h("button", "dockbtn");
    dock.innerHTML = DOCK_ICON;
    const cardSpin = makeCardSpinner();
    const arc = h("button", "arcbtn");
    arc.innerHTML = MOON_ICON;
    const x = h("button", "xbtn", "×");
    x.setAttribute("aria-label", "done");
    for (const chip of [sun, dock, arc, x]){ chip.type = "button"; chip.tabIndex = -1; }
    // the bar reads, from its left edge, the cross, the moon, the cloud and the sun, then the
    // reply history at the right end (as makeBox builds it in index.html)
    topbar.append(x, arc, dock, sun, cardSpin, barHint, histctl);
    box.appendChild(topbar);

    const head = h("div", "head");
    const titleEl = h("span", "title", spec.title);
    head.appendChild(titleEl);
    box.appendChild(head);

    const body = h("div", "body");
    const replyview = h("div", "replyview");
    const reply = h("div", "reply cardmd");
    const answwrap = h("div", "answwrap");
    const meta = h("div", "meta");
    const metaNote = h("span");
    meta.append(metaNote);
    const pendwrap = h("div", "pendwrap");
    const sentwrap = h("div", "sentwrap");
    const bottombar = h("div", "bottombar");
    const clip = h("button", "clipbtn");
    clip.type = "button";
    clip.tabIndex = -1;
    clip.setAttribute("aria-label", "attach a file");
    clip.innerHTML = CLIP_ICON;
    const compose = h("div", "compose");
    const ta = h("textarea");
    ta.rows = 1;
    const send = h("button", "sendbtn");
    send.type = "button";
    send.tabIndex = -1;
    send.setAttribute("aria-label", "send");
    send.innerHTML = SEND_ICON;
    compose.append(ta, send);
    bottombar.append(clip, compose);
    pendwrap.append(meta, sentwrap, bottombar);
    replyview.append(answwrap, reply);
    body.append(replyview, pendwrap);
    box.appendChild(body);
    sections.appendChild(box);

    const el: OnboardingParts = { box, topbar, barHint, titleEl, reply, replyview, meta, metaNote,
                 histctl, histPos, histUp, histDown, hasHistory: false,
                 answwrap, answ: null, answId: null,
                 sentwrap, sent: null, sentKey: "", sentItems: [],
                 pendwrap, bottombar, clip, ta, send, sun, dock, arc, x, cardSpin };
    // the row's own autosize and the send square's seat, as the board's tick
    el.tick = () => {
      if (!ta.offsetParent || !ta.clientHeight) return;
      ta.style.height = "auto";
      ta.style.height = ta.scrollHeight + "px";
      seatSquare(ta, send);
      send.classList.toggle("show", ta.value.trim().length > 0);
      riseBand(ta);
    };
    el.sentRoom = () => { if (el.bandWrite) el.bandWrite(); };
    els[spec.id] = el;
    watchBand(el);
    watchRise(replyview);
    watchRise(ta);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(el.tick);
    return el;
  }

  // a reply is the card's markdown, with the board's marks in it drawn
  function render(el: CardParts, raw: string){
    el.reply.dataset.raw = raw;
    el.reply.innerHTML = withMarks(fmt(raw));
  }

  // ---- the onboarding card's pages ------------------------------------------------
  // each reply of the onboarding card is a page of its history, and each page
  // knows the field its question fills (null on the last page, which asks
  // nothing). a page is its head, which says what the answer before it was,
  // and the question; the last page is what was kept and the keys. the pages
  // are drawn from the answers as they stand, so a page stepped back to says
  // the answer as it is now
  function pageRaw(card: OnboardingCard, i: number){
    const page = card.pages[i], q = QUESTIONS[i];
    const parts: (string | false | null | undefined)[] = [page.head];
    if (q){
      // the line a refused send is asked again with, on the page it was sent from
      parts.push(q.ask, q.note, card.askingAt === i && card.asking);
      // the Tab hint only while the first question is the newest page; stepped back to, the caret is in the box
      if (!i && HINT === "reply" && card.pages.length === 1) parts.push(TAB_HINT);
    } else parts.push(keptRaw(), BACK_LINE, MARK.stars, NEXT_KEPT);
    return parts.filter(Boolean).join("\n\n");
  }
  function keptRaw(){
    const rows = [["Name", profile.name], ["Email", profile.email], ["Work", profile.work]];
    const list = rows.map(([k, v]) => "- " + k + ": " + (v == null ? "not answered" : plain(v)));
    if (profile.timeZone) list.push("- Time zone: " + plain(profile.timeZone));
    return "Here is what you told us:\n\n" + list.join("\n");
  }

  // every card's words were written when the run began: each is an agent's
  // reply waiting on the reader
  const RUN_BEGAN = Date.now() / 1000;
  const cards = CARDS.map(spec => {
    const card: OnboardingCard = { spec, el: makeCard(spec), pending: [], replyTimer: 0, held: null, replies: 0, pages: [], asking: null, askingAt: null };
    const el = card.el;
    lastState.boxes.push({ id: spec.id, replyKind: "agent", replyId: null, answered: null, writing: false,
                           project: activeProject, title: spec.title, ball: "you", replies: 1, pending: 0,
                           agentTs: RUN_BEGAN, ts: RUN_BEGAN });
    if (spec.questions){
      // the first question is the card's first page
      card.pages.push({ field: QUESTIONS[0].field, head: null, meta: null });
      el.box.classList.add("obwait");
      render(el, pageRaw(card, 0));
      wireQuestion(card);
      return card;
    }
    // the other cards ask nothing, so their reply boxes take nothing
    el.ta.disabled = true;
    el.ta.tabIndex = -1;
    if (spec.say){
      render(el, [spec.say, spec.closing ? FINISH : spec.next || NEXT].join("\n\n"));
      // the cross on the last card (FIN) marks it done, as Control + Shift + Backspace does
      if (spec.closing) el.x.addEventListener("click", finish);
      return card;
    }
    // the Welcome card: the lockup is its header, in the title's place, and
    // its words are the greeting, the blurb and the key
    el.titleEl.innerHTML = '<span class="obbrand"><span class="squidmark"><img src="' + LOGO + '" alt=""></span>' +
      '<span class="obbrandcopy"><span class="obbrandname">Facilitator</span>' +
      '<span class="obversion">' + VERSION + "</span></span></span>";
    el.reply.dataset.raw = HI + "\n\n" + WELCOME;
    el.reply.innerHTML = '<div class="obwelcome">' + fmt(el.reply.dataset.raw) + "</div>";
    return card;
  });
  const onboard = cards.find(c => c.spec.questions)!;
  let at = 0, finished = false;
  const boxOf: (card: OnboardingCard) => HostBox | undefined = card => lastState.boxes.find(b => b.id === card.spec.id);

  // ---- the onboarding card's question ----------------------------------------------
  function wireQuestion(card: OnboardingCard){
    const el = card.el, t = el.titleEl, ta = el.ta;
    // the title holds the caret the way the board's title does while it is
    // being named (editTitle in card-logic.js), but the title is not the
    // reader's to change: whatever is typed into it is refused, and the hint
    // is called back to instead
    t.setAttribute("contenteditable", "plaintext-only");
    t.spellcheck = false;
    t.addEventListener("focus", () => el.box.classList.add("obintitle"));
    t.addEventListener("blur", () => el.box.classList.remove("obintitle"));
    t.addEventListener("beforeinput", e => { e.preventDefault(); nudge(card); });
    t.addEventListener("paste", e => e.preventDefault());
    t.addEventListener("drop", e => e.preventDefault());
    // a composition (an accented letter, a non latin keyboard) cannot be refused before
    // it lands, so it is taken back after
    t.addEventListener("input", () => {
      if (t.textContent === card.spec.title) return;
      t.textContent = card.spec.title;
      caretToTitleEnd(t);
    });
    // Enter and Escape take the caret to the reply box, as they do from the
    // board's title, and go no further
    t.addEventListener("keydown", e => {
      if ((e.key === "Enter" && !e.altKey) || e.key === "Escape"){
        e.preventDefault();
        e.stopPropagation();
        ta.focus();
      }
    });
    ta.addEventListener("input", () => el.tick!());
    // Enter sends and Shift + Enter is a new line. Control + Shift + Enter
    // with the box empty only moves (composerEnter in index.html); with words
    // in it, it sends them and stays, since the card that most recently started
    // waiting is this one while it has questions left. Control + Enter alone is the system's
    ta.addEventListener("keydown", e => {
      const now = controlShiftEnter(e);
      if (e.key !== "Enter" || (e.shiftKey && !now) || e.altKey || e.isComposing || bareControlEnter(e)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (now && !ta.value.trim()){ advance(); return; }
      sendFrom(card);
    });
    for (const node of [el.send, el.clip])
      node.addEventListener("pointerdown", e => { if (document.activeElement === ta) e.preventDefault(); });
    el.send.addEventListener("click", () => sendFrom(card));
    el.histUp.addEventListener("click", () => stepHistory(card, 1));
    el.histDown.addEventListener("click", () => stepHistory(card, -1));
    ta.addEventListener("focus", () => paintHint(card));
    ta.addEventListener("blur", () => paintHint(card));
    paintHint(card);
  }

  // the ghost after the title (?hint=title) needs 22px and its own width
  // after the last letter; a last line that leaves less sends it under the line
  const ghostPen = document.createElement("canvas").getContext("2d")!;
  function seatGhost(card: OnboardingCard){
    if (HINT !== "title" || !card.spec.questions) return;
    const t = card.el.titleEl, text: MaybeText | null = t.firstChild;
    if (!text || text.nodeType !== 3 || !text.length || !t.getClientRects().length) return;
    const rg = document.createRange();
    rg.setStart(text, text.length - 1);
    rg.setEnd(text, text.length);
    const end = [...rg.getClientRects()].pop();
    if (!end) return;
    const cs = getComputedStyle(t);
    ghostPen.font = "400 13px " + getComputedStyle(document.body).getPropertyValue("--inter");
    const room = t.getBoundingClientRect().right - parseFloat(cs.paddingRight) - end.right;
    card.el.box.classList.toggle("obghostdown", room < 22 + ghostPen.measureText("Tab to answer").width);
  }

  // the Tab hint stands while the first question is unanswered, wherever it stands
  function waiting(card: OnboardingCard){ return !!card.spec.questions && card.pages.length === 1 && profile.name == null; }
  function paintHint(card: OnboardingCard){
    const el = card.el, wait = waiting(card);
    el.box.classList.toggle("obwait", wait);
    if (HINT === "box") el.ta.placeholder = wait && document.activeElement !== el.ta ? TAB_HINT_PLAIN + " here" : "";
    if (HINT === "bar") el.barHint.textContent = wait ? TAB_HINT_PLAIN : "";
  }
  function nudge(card: OnboardingCard){
    const el = card.el;
    if (HINT === "reply" || !waiting(card)){ printReply(el); return; }
    const node: Nudged = HINT === "title" ? el.titleEl : HINT === "box" ? el.ta : el.barHint;
    node.classList.remove("obnudge");
    void node.offsetWidth;   // a nudge still going starts again
    node.classList.add("obnudge");
    clearTimeout(node.nudgeTimer);
    node.nudgeTimer = setTimeout(() => node.classList.remove("obnudge"), PRINT_MS + 60);
  }

  // what the reader typed, as the reply says it back: one line, no closing
  // stop of its own, and every character the card's markdown would read as
  // markup escaped (card-markdown.js renderInline)
  function said(text: string){
    const line = text.replace(/\s+/g, " ").trim();
    return line.replace(/[\s.]+$/, "") || line;
  }
  function plain(text: string){ return String(text).replace(/[\\`*_[\]{}()#+\-.!~|]/g, "\\$&"); }

  // the answer a message gives: on a choice, a number or the choice's own
  // words (or its first word) pick it. anything else is kept as it was typed,
  // so nothing is refused
  function readAnswer(q: Question, text: string){
    const line = said(text), low = line.toLowerCase();
    if (q.choices){
      const n = /^#?(\d+)$/.exec(line);
      if (n && +n[1] >= 1 && +n[1] <= q.choices.length) return q.choices[+n[1] - 1];
      const hit = q.choices.find(c => c.toLowerCase() === low) ||
                  q.choices.find(c => c.toLowerCase().split(" ")[0] === low);
      if (hit) return hit;
    }
    return line;
  }

  // ---- sending, and the answer ---------------------------------------------------
  // the page of the card's history on show: the newest, or the one stepped
  // back to with Control + Shift + ↑
  function pageOnShow(card: OnboardingCard){
    return hist && hist.id === card.spec.id ? card.pages.length - 1 - hist.step : card.pages.length - 1;
  }
  function sendFrom(card: OnboardingCard){
    const el = card.el;
    const page = card.pages[pageOnShow(card)];
    const text = el.ta.value.trim();
    // the last page asks nothing: a send there calls its lines back instead
    if (!page.field){ printReply(el); return false; }
    const q = QUESTIONS.find(one => one.field === page.field)!;
    if (!text && card.pending.length) return false;
    // a send the question will not take, an empty one on every question, keeps
    // the question and asks again
    const problem = !text ? q.empty : q.check ? q.check(text) : "";
    if (problem){
      card.asking = problem;
      card.askingAt = pageOnShow(card);
      render(el, pageRaw(card, card.askingAt));
      printReply(el);
      return false;
    }
    // the first answer brings the keyboard in, over its flight and the turn
    if (card.pages.length === 1) showKeys(KEYS_IN_MS);
    // the board's own order (doSend in index.html): the flight is armed off the
    // row before the row is emptied, the message comes into the sent panel at
    // the press, faded, and the flight plays once it has its seat there
    const motion = armSentMotion(el);
    el.ta.value = "";
    el.tick!();
    const item = sentLaunch(el, text, "");
    motion?.play();
    el.metaNote.textContent = "";
    caretQueue();
    // the message answers the question on show as it is sent
    item.field = page.field;
    card.pending.push(item);
    // nothing stands between the send and its answer: no Delivered, no Read
    // and no working spinner
    answerOnLanding(card);
    return true;
  }
  // the answer comes the moment the send's flight has landed (SENT_FLIGHT_MS,
  // 650ms): an answer drawn sooner would take the bubble the flight is landing
  // on away and cut the flight short. it comes once, after the last of a run
  // of sends, and answers them all
  function answerOnLanding(card: OnboardingCard){
    const el = card.el;
    cancelAnimationFrame(card.replyTimer);
    const look = () => {
      card.replyTimer = 0;
      if (el.sentMotions && el.sentMotions.size){ card.replyTimer = requestAnimationFrame(look); return; }
      const batch = card.pending.splice(0);
      if (batch.length) answer(card, batch, batch[batch.length - 1].field as ProfileField);
    };
    look();
  }

  // the newest message is the answer to the question that was on show when it
  // was sent. an answer to the newest question moves the card on to the next
  // page. an answer sent from an older page replaces that answer, and the card
  // comes back to the newest page, saying what changed; the page after the
  // corrected question says the new answer from then on
  function answer(card: OnboardingCard, batch: SentItem[], field: ProfileField){
    for (const m of batch) sentSettled(card.el);   // each message is the board's as it is answered
    const qi = QUESTIONS.findIndex(q => q.field === field), q = QUESTIONS[qi];
    card.asking = card.askingAt = null;
    const value = readAnswer(q, batch[batch.length - 1].text);
    profile[field] = value;
    paintHint(card);
    const words = plain(value);
    const gotIt = "Got it, " + words + ".";
    const meta = { id: card.spec.id + "." + (++card.replies), answered: batch.map(m => ({ text: m.text })) };
    const live = card.pages.length - 1;
    let after = null;
    if (qi === live){
      const next = QUESTIONS[qi + 1];
      card.pages.push({ field: next ? next.field : null, head: gotIt, meta });
      // the last page lights its two keys in turn once its turn has landed:
      // the way back to an answer, then the next card
      if (!next) after = () => later(() => {
        const t = pulse(["ctrl", "shift", "up"], LIGHT);
        later(() => pulse(["ctrl", "shift", "right"], LIGHT), t + LIGHTS_GAP_MS);
      }, LANDED_WAIT_MS);
    } else {
      const next = card.pages[qi + 1];
      if (qi + 1 < live) Object.assign(next, { head: gotIt, meta: { id: next.meta!.id, answered: meta.answered } });
      Object.assign(card.pages[live], { head: "Changed your " + q.noun + " to " + words + ".", meta });
    }
    dropHistory(card);
    land(card, { id: card.spec.id, replyKind: "agent", replyId: meta.id, answered: meta.answered, after });
  }
  // the board's pass over a card whose answer has changed (apply in
  // index.html): the turn is begun before anything of the new page is drawn,
  // the new page is drawn under it, and then it glides
  function land(card: OnboardingCard, b: OnboardingLanding){
    const el = card.el;
    const turn = turnBegin(el, b);
    if (turn === TURN_WAIT){ card.waiting = b; return; }
    card.waiting = null;
    keepHistory(card);
    render(el, pageRaw(card, card.pages.length - 1));
    if (!turn) headOnSwap(el, b);
    el.sentItems = [];
    syncSent(el, el.sentItems);
    syncAnswered(el, { id: b.replyId, answered: b.answered });
    // the ticket: one more reply, just now, and read, since it answers what
    // the reader has just written
    const box = boxOf(card)!, now = Date.now() / 1000;
    Object.assign(box, { replyId: b.replyId, answered: b.answered, replies: box.replies! + 1, agentTs: now, ts: now });
    seenReplies[card.spec.id] = box.replies!;
    if (b.after) b.after();
    turnGo(el, turn);
    caretQueue();
    paintTickets();
  }
  // a new answer that waited for a merge of the waiting bubbles is drawn once
  // the merge has ended (turnWaits in card-logic.js)
  turnAgain = () => { for (const card of cards) if (card.waiting) land(card, card.waiting); };

  // ---- the reply history --------------------------------------------------------
  // the board asks itself for a card's older replies (histList in
  // card-logic.js); here they are the card's own pages, handed to the same
  // cache histStep reads, and the arrows come and go as the board's do
  // (setDesktopHistoryAvailability in index.html)
  function keepHistory(card: OnboardingCard){
    const el = card.el, older = card.pages.slice(0, -1);
    const list: OnboardingHistory = older.map((p, i) => pageRaw(card, i));
    list.meta = older.map(p => p.meta || {});
    histCache[card.spec.id] = Promise.resolve(list);
    const has = list.length > 0;
    if (el.hasHistory === has) return;
    el.hasHistory = has;
    el.box.classList.toggle("hashist", has);
    el.histctl.setAttribute("aria-hidden", has ? "false" : "true");
    el.histUp.disabled = !has;
    el.histDown.disabled = true;
  }
  function stepHistory(card: OnboardingCard, dir: number){
    if (!card.spec.questions || card.spec.id !== selectedId) return;
    histStep(card.spec.id, dir).then(() => liveMarks(card.el));
  }
  function leaveHistory(){
    if (!hist) return;
    const el = els[hist.id];
    histExit(hist.id);
    liveMarks(el);
  }
  // the way back to the live page (histExit in card-logic.js) draws it with
  // the board's fmt, which leaves the board's marks as their own characters,
  // so the last page's three stars are drawn again
  function liveMarks(el: CardParts){
    if (!el || el.box.classList.contains("histview") || !/[\uE001-\uE005]/.test(el.reply.textContent)) return;
    el.reply.innerHTML = withMarks(el.reply.innerHTML);
  }
  // an answer sent from an older page brings the card back to the newest one:
  // the step back ends where it stands, with the older page still drawn, so the
  // turn pictures the page the answer was sent from
  function dropHistory(card: OnboardingCard){
    if (!hist || hist.id !== card.spec.id) return;
    hist = null;
    const el = card.el;
    el.box.classList.remove("histview");
    el.histPos.textContent = "";
    el.histUp.disabled = false;
    el.histDown.disabled = true;
  }

  // ---- the end: the profile, and the board ------------------------------------
  // the run makes the sample project at the start (POST /onboarding/sample):
  // the folder the first time it is missing, and its lane, which the board
  // keeps but never lists or opens. the board lands on its home page at the end
  fetch("/onboarding/sample", { method: "POST" }).catch(() => {});
  // the same rule as the board's (clean_email in usage_counts.py): the email
  // question takes only an address, and the save carries no email, with no yes,
  // for anything else
  const ADDRESS = /^[^@\s\x00-\x1f\x7f]+@[^@\s\x00-\x1f\x7f]+\.[^@\s\x00-\x1f\x7f]+$/;
  const address: (text: string | null) => string | null = text => text && text.length <= 254 && ADDRESS.test(text) ? text : null;
  // the answers saved as the board's profile (POST /profile), an email given
  // being the yes to feedback mail. whether the board kept them
  async function saveProfile(){
    const email = address(profile.email);
    const body = { name: profile.name!.slice(0, 200), email, emailYes: email != null,
                   work: profile.work && profile.work.slice(0, 2000), timeZone: profile.timeZone };
    try { return (await fetch("/profile", { method: "POST", body: JSON.stringify(body) })).ok; } catch (e) { return false; }
  }
  // the summary card passed (any move to a card after the onboarding card, which
  // is allowed only with every answer given): the answers are saved then, so the
  // bug button on the last card has a name and an email to send feedback with.
  // the board is told, so it does not take the frame away at the first reading
  // that says no profile is missing. passed again after an answer is changed,
  // they are saved again
  async function keepProfile(){
    if (QUESTIONS.find(q => !profile[q.field]) || !await saveProfile()) return;
    feedback.setReady(true);
    if (parent !== window) parent.postMessage({ onboarding: "saved" }, location.origin);
  }
  // the last card closed: the answers are saved as the profile, again if they
  // were, and the card goes, the ticket list
  // with it, or in the board's frame both stay for the board's globe to come
  // over. the board then takes the frame away onto its home page.
  // every answer is needed, so the key with one missing goes to the first
  // question not answered, which is the onboarding card's newest page, since a
  // page comes only with the answer before it: the first question is called
  // back to, and any other asks for its answer as an empty send does. a save
  // that does not land calls the key back, to be pressed again
  let saving = false;
  async function finish(){
    if (finished || saving) return;
    const missing = QUESTIONS.find(q => !profile[q.field]);
    if (missing){
      show(cards.indexOf(onboard));
      leaveHistory();
      if (missing === QUESTIONS[0]){ nudge(onboard); return; }
      onboard.asking = missing.empty;
      onboard.askingAt = onboard.pages.length - 1;
      render(onboard.el, pageRaw(onboard, onboard.askingAt));
      printReply(onboard.el);
      return;
    }
    saving = true;
    const saved = await saveProfile();
    saving = false;
    if (!saved){ printReply(cards[at].el); return; }
    finished = true;
    unlight();
    document.body.classList.add(parent !== window ? "obleft" : "obdone");
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    caretQueue();
    if (parent !== window) parent.postMessage({ onboarding: "done" }, location.origin);
    else setTimeout(() => location.replace("/"), 180);
  }

  // ---- moving between cards -----------------------------------------------------
  function show(i: number){
    const card = cards[i], el = card.el;
    if (hist && hist.id !== card.spec.id) leaveHistory();
    if (card !== cards[at]) unlight();
    if (cards[at] === onboard && i > cards.indexOf(onboard)) keepProfile();
    at = i;
    selectedId = card.spec.id;
    for (const c of cards) c.el.box.classList.toggle("sel", c === card);
    document.body.classList.toggle("obfin", !!card.spec.closing);
    // the card stands at its place on the board from the first card on; the
    // ticket list fades in beside it once 101: Tickets is first shown, and
    // stays: drawn at no strength for two frames, then faded in (obticketsprep
    // in the sheet). the card's own ticket is lifted
    const list = document.body.classList;
    if (card.spec.id === LIST_FROM && !list.contains("obtickets") && !list.contains("obticketsprep")){
      list.add("obticketsprep");
      requestAnimationFrame(() => requestAnimationFrame(() => {
        list.add("obtickets");
        list.remove("obticketsprep");
      }));
    }
    paintTickets();
    // the photo's box beside its card, and nowhere else
    placeBox();
    openAtHead(el);
    el.tick!();
    if (el.bandWrite) el.bandWrite();
    seatGrow(true);
    seatGhost(card);
    // a 101 card reached before any answer still stands over the keyboard
    if (i > cards.indexOf(onboard)) showKeys(KEYS_LATE_MS);
    // where the caret lands: nowhere on the cards that ask nothing, so the
    // plain arrows are free; at the end of the title while the first question
    // is unanswered; in the reply box after, where the reader left it
    if (!card.spec.questions){
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    } else if (waiting(card) && !card.pending.length) caretToTitleEnd(el.titleEl);
    else el.ta.focus({ preventScroll: true });
    caretQueue();
  }
  function caretToTitleEnd(t: HTMLElement){
    t.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(t);
    range.collapse(false);
    const sel = getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  }
  // the cards past the onboarding card open only once every question is
  // answered. a move there before that, by any key or click, stays on the
  // onboarding card, and its newest page, the first question not answered,
  // asks for its answer as an empty send does. while an answer is still on its
  // way in, the move is only held back: that answer may be the last one
  function blocked(i: number){
    const missing = QUESTIONS.find(q => !profile[q.field]);
    if (i <= cards.indexOf(onboard) || !missing) return false;
    if (cards[at] !== onboard) show(cards.indexOf(onboard));
    if (onboard.pending.length) return true;
    leaveHistory();
    onboard.asking = missing.empty;
    onboard.askingAt = onboard.pages.length - 1;
    render(onboard.el, pageRaw(onboard, onboard.askingAt));
    printReply(onboard.el);
    return true;
  }
  // a step either way, but not past the onboarding card with a question
  // unanswered. past the last card there is no card, and its key is called
  // back to instead. once done there is nowhere to go: the board is opening
  function go(step: number){
    if (finished) return;
    const next = at + step;
    if (next < 0) return;
    if (next >= cards.length){ printReply(cards[at].el); return; }
    if (blocked(next)) return;
    show(next);
  }
  // Control + Shift + Enter: the card that most recently started waiting for the
  // reader (jumpNextYellow in card-logic.js): the onboarding card while it has
  // questions left, and then the last card
  function advance(){
    if (finished) return;
    const from = cards[at];
    const left = onboard.pages.length <= QUESTIONS.length;
    const target = left && from !== onboard ? onboard : cards.find(c => c.spec.closing);
    if (target !== from) show(cards.indexOf(target));
  }

  // ---- the ticket list ------------------------------------------------------------
  // one ticket per card, drawn by the board's own renderer (paintTicketPane
  // above) the way the board's renderCarousel in index.html draws
  // its four sections. every card stands in Doing. the board orders Doing by
  // whose turn has waited longest (poolOf in card-logic.js), which would sink
  // an answered card below the rest; here the tickets keep the cards' order
  function paintTickets(){
    const sheet = document.getElementById("tiksheet")!;
    paintViewTabs();
    for (const name of TICKET_VIEWS){
      const pane = sheet.querySelector<HTMLElement>('.tikpane[data-view="' + name + '"]');
      if (pane) paintTicketPane(pane, lastState.boxes.filter(b => viewFilterFor(b, name)), name, lastState, "");
    }
    if (tikTravelIntent == null && tikShownView !== curView()) moveTicketSheet(curView(), false);
  }
  // a click on a ticket shows its card, as the board's select does
  select = id => {
    const i = cards.findIndex(c => c.spec.id === id);
    if (i >= 0 && !finished && !blocked(i)) show(i);
  };
  // the onboarding always opens on Doing, whatever section this browser last
  // chose for a lane of this name
  ticketViews[activeProject] = TICKET_VIEWS[0];
  // the section names and the triangles, wired as the board wires them
  // (in index.html): a name slides its section into the list, a
  // triangle slides the names, and every name dips while it is pressed
  {
    const setView: (v: string) => void = v => {
      if (!setTicketViewOf(activeProject, v)) return;
      chooseTicketNames(v);
      paintViewTabs();
      tikTravelIntent = v;
      paintTickets();
      tikTravelIntent = null;
      moveTicketSheet(v, true);
    };
    document.getElementById("tv-todo")!.addEventListener("click", () => setView("todo"));
    document.getElementById("tv-docked")!.addEventListener("click", () => setView("docked"));
    document.getElementById("tik-page-back")!.addEventListener("click", () => slideTicketNames(0));
    document.getElementById("tik-page")!.addEventListener("click", () => slideTicketNames(1));
    document.getElementById("tv-deferred")!.addEventListener("click", () => setView("deferred"));
    document.getElementById("tv-done")!.addEventListener("click", () => setView("done"));
    const PRESS_MIN = 80;
    for (const name of document.querySelectorAll<HTMLElement>("#tikhead .tvb")){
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
  // a ticket's age is redrawn when its minute turns, by this page's own 10
  // second pass; the signature leaves every other pass untouched
  setInterval(paintTickets, 10000);

  // the done chord, Control + Shift + Backspace or Delete, is the page's on
  // every card, in every field, held or not and once the run is done: a key
  // the page leaves alone goes on to Chrome's own shortcuts. Command + Shift +
  // Backspace, Chrome's Delete browsing data on the Mac, is kept the same way,
  // as the board keeps it (chromeShortcutBlocked in index.html), and only
  // kept: it marks nothing done. taken on the way down, before the feedback
  // sheet stops its keys; the last card still reads the done chord below,
  // since a cancelled chord still counts
  addEventListener("keydown", e => {
    if (e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && sectionChordOf(e) === "done") e.preventDefault();
    if (e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && cardCommandKey(e) === "backspace") e.preventDefault();
  }, true);

  // the keys, read by the board's own table (cardShortcut in card-logic.js)
  // and answered as the board answers them (boardShortcutActions in
  // index.html): Control + Shift + an arrow from anywhere, a plain arrow,
  // Enter and Control + Shift + Enter only where nothing is being typed, Escape out
  // of the reply box, Control + Shift + ↑ and ↓ through the onboarding card's
  // pages, and the done chord on the last card. Tab goes between the
  // title and the reply box
  document.addEventListener<"keydown", Targeted<KeyboardEvent, HTMLElement>>("keydown", e => {
    const card = cards[at], el = card.el;
    const key = cardShortcut(e);
    const typing = cardShortcutEditing(e.target);
    switch (key && key.action){
      case "navigate":
        e.preventDefault(); go(key!.value as number); return;
      case "plainNavigate":
        if (typing) break;
        e.preventDefault(); go(key!.value as number); return;
      case "history":
        e.preventDefault();
        if (!finished) stepHistory(card, key!.value as number);
        return;
      case "escape":
        if (typing) e.target.blur();
        return;
      case "enter":
        if (typing || finished || !card.spec.questions) break;
        if (e.target.closest && e.target.closest("button, a, select, summary, [role], [tabindex]")) break;
        e.preventDefault();
        el.ta.focus({ preventScroll: true });
        return;
      case "advance":
        if (typing) break;
        e.preventDefault();
        if (!e.repeat) advance();
        return;
      case "sectionChord":
        if (key!.value !== "done" || !card.spec.closing || finished) break;
        e.preventDefault();
        finish();
        return;
    }
    if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey){
      e.preventDefault();
      if (!card.spec.questions || finished) return;
      if (document.activeElement === el.ta) caretToTitleEnd(el.titleEl);
      else el.ta.focus({ preventScroll: true });
    }
  });

  // the feedback box, as the board's page has it (index.html): alive once the
  // profile is saved with its name and email (keepProfile, when the summary
  // card is passed), and the bug on the last card opens the same sheet the
  // board's bug opens. a press on the bug must not take the page's keys away: it
  // keeps the focus where it was, so Control + Shift + Backspace still marks the
  // last card done
  const feedback = feedbackBox({ box: document.getElementById("fbbox")!, ta: document.getElementById("fbta")!,
    send: document.getElementById("fbsend")!, note: document.getElementById("fbnote")! }, {
    send: text => fetch("/feedback", { method: "POST", body: JSON.stringify({ message: text }) })
      .then(r => r.ok, () => false),
    enter: e => e.key === "Enter" && (!e.shiftKey || controlShiftEnter(e)) && !e.altKey && !e.isComposing &&
      !bareControlEnter(e),
    moved: () => caretQueue(),
  });
  const feedbackSheet = feedbackOverlay(document.body, document.getElementById("fbbox")!.closest(".fbrow")!, {});
  document.getElementById("obbug")!.addEventListener("click", () => feedbackSheet.open());
  document.getElementById("obbug")!.addEventListener("mousedown", e => e.preventDefault());

  // the copy button on a code block in a message the reader sends (no card's own
  // words hold one since 101: Phone App lost its command), wired as the phone
  // page wires it (m.html); a press keeps the focus where it was
  sections.addEventListener<"click", Targeted<PointerEvent, MaybeElement>>("click", e => {
    const button = e.target.closest?.(".copybtn");
    if (button) CardMarkdown.copyCodeBlock(button);
  });
  sections.addEventListener<"mousedown", Targeted<MouseEvent, MaybeElement>>("mousedown", e => { if (e.target.closest?.(".copybtn")) e.preventDefault(); });

  // ---- the block caret, cut down from index.html's fat caret ------
  // the board draws a terminal block over the caret in every field it types in.
  // that code is inline in index.html; this is the part two fields need: the
  // title and the reply box, where the block reaches above the capitals and
  // below the line as it does on the board. half an em wide at the end of
  // the words, and the letter's own width over a letter
  {
    const bar = h("div");
    bar.id = "fatcaret";
    const lift = h("div");
    lift.id = "fatcaretlift";
    document.body.append(bar, lift);
    const cells = [bar, lift];
    const hide = () => { for (const cell of cells) cell.classList.remove("on"); };
    const mirror = h("div");
    mirror.style.cssText = "position:fixed; top:0; left:-9999px; visibility:hidden; pointer-events:none";
    document.body.appendChild(mirror);

    // per font: asc is the inline box's top to the baseline, read in the dom;
    // the cell above and below the baseline and the cap height from the canvas
    const mcache = new Map<string, OnboardingFontMetrics>();
    const mctx = document.createElement("canvas").getContext("2d")!;
    function fmetrics(cs: CSSStyleDeclaration): OnboardingFontMetrics{
      const key = cs.fontStyle + "|" + cs.fontWeight + "|" + cs.fontSize + "|" + cs.fontFamily;
      let m = mcache.get(key);
      if (m) return m;
      const d = h("div");
      d.style.cssText = "position:fixed; left:-9999px; top:0; visibility:hidden; line-height:normal";
      d.style.fontFamily = cs.fontFamily; d.style.fontSize = cs.fontSize;
      d.style.fontWeight = cs.fontWeight; d.style.fontStyle = cs.fontStyle;
      const w = h("span", null, "H");
      const p = h("span");
      p.style.cssText = "display:inline-block; width:0; height:0";
      d.append(w, p);
      document.body.appendChild(d);
      const wr = w.getBoundingClientRect();
      m = { asc: p.getBoundingClientRect().bottom - wr.top };
      d.remove();
      mctx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      const tm = mctx.measureText("H");
      m.fbA = tm.fontBoundingBoxAscent; m.fbD = tm.fontBoundingBoxDescent;
      m.capH = tm.actualBoundingBoxAscent;
      if (!document.fonts || document.fonts.status === "loaded") mcache.set(key, m);
      return m;
    }
    // the width of the letter after the caret, or nothing at the end of a line
    function advanceOf(node: MaybeText | null, at: number){
      if (!node || node.nodeType !== 3 || at >= node.length!) return null;
      const code = node.data!.codePointAt(at)!;
      if (code === 10) return null;
      const rg = document.createRange();
      rg.setStart(node, at);
      rg.setEnd(node, at + (code > 0xFFFF ? 2 : 1));
      const rects = [...rg.getClientRects()].filter(r => r.width > 0 && r.height > 0);
      return rects.length === 1 ? rects[0].width : null;
    }
    // the reply box: a mirror of its text up to the caret, laid out as it is
    function fieldCaret(el: CaretHost): OnboardingCaret | null{
      if (el.selectionStart == null) return null;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      for (const p of ["fontFamily","fontSize","fontWeight","fontStyle","fontStretch",
                       "fontKerning","fontFeatureSettings","fontVariationSettings",
                       "lineHeight","letterSpacing","wordSpacing","textTransform","textIndent",
                       "tabSize","paddingTop","paddingRight","paddingBottom","paddingLeft",
                       "borderTopWidth","borderRightWidth","borderBottomWidth","borderLeftWidth"] as const)
        mirror.style[p] = cs[p];
      mirror.style.borderStyle = "solid";
      mirror.style.borderColor = "transparent";
      mirror.style.boxSizing = "border-box";
      mirror.style.width = parseFloat(cs.width) + "px";
      mirror.style.whiteSpace = "pre-wrap";
      mirror.style.wordWrap = "break-word";
      const typed = el.value!.slice(0, el.selectionStart), rest = el.value!.slice(el.selectionStart);
      mirror.textContent = typed;
      const mr = mirror.getBoundingClientRect();
      let kr, width = null;
      if (!rest && /\S$/.test(typed)){
        // at the end of a word a marker would weld onto it and wrap; the last
        // letter's right edge is the spot
        const rg = document.createRange();
        rg.setStart(mirror.firstChild!, typed.length - 1);
        rg.setEnd(mirror.firstChild!, typed.length);
        const rr = rg.getClientRects()[0] || rg.getBoundingClientRect();
        kr = { left: rr.right, top: rr.top };
      } else {
        const mark = h("span", null, rest || ".");
        mirror.appendChild(mark);
        kr = mark.getClientRects()[0] || mark.getBoundingClientRect();
        if (rest) width = advanceOf(mark.firstChild, 0);
      }
      const m = fmetrics(cs);
      return { x: r.left + kr.left - mr.left - el.scrollLeft,
               base: r.top + kr.top - mr.top - el.scrollTop + m.asc,
               fs: parseFloat(cs.fontSize), fbA: m.fbA, fbD: m.fbD, capH: m.capH, width, clip: r, title: false };
    }
    // the title: the caret's own spot, or the last letter's right edge where
    // the browser gives a caret at the end of the words no box
    function titleCaret(el: HTMLElement): OnboardingCaret | null{
      const sel = getSelection()!;
      if (!sel.rangeCount) return null;
      const rg = sel.getRangeAt(0);
      if (!el.contains(rg.startContainer)) return null;
      const cs = getComputedStyle(el), m = fmetrics(cs);
      const rr = [...rg.getClientRects()].find(q => q.height > 0);
      let x = rr ? rr.left : null, top = rr ? rr.top : null;
      const text: MaybeText | null = el.firstChild;
      if (x == null && text && text.nodeType === 3 && text.length){
        const end = document.createRange();
        end.setStart(text, text.length - 1);
        end.setEnd(text, text.length);
        const q = [...end.getClientRects()].pop();
        if (q){ x = q.right; top = q.top; }
      }
      if (x == null) return null;
      return { x, base: top! + m.asc, fs: parseFloat(cs.fontSize), capH: m.capH, fbA: m.fbA, fbD: m.fbD,
               width: advanceOf(rg.startContainer, rg.startOffset), clip: el.getBoundingClientRect(), title: true };
    }

    // how far the block reaches, as in the board's fat caret (blockBox in index.html): in a card's title,
    // 27px, 3.4px above the capitals' top and a fifth of the size (5.4px) below the line, the same on every
    // letter; the reply box keeps at least the reach it had above the capitals (0.24 of its size) and the same fifth below
    const BLOCK_ABOVE_EM = 3.4 / 27, BLOCK_ABOVE_FIELD_EM = 0.24, BLOCK_BELOW_EM = 0.2;
    function blockBox(fs: number, capH: number | undefined, title: boolean){
      const caps = capH && capH > 0 ? capH : fs * 0.7;
      const up = caps + fs * (title ? BLOCK_ABOVE_EM : BLOCK_ABOVE_FIELD_EM), down = fs * BLOCK_BELOW_EM;
      return { up, down, height: up + down };
    }

    let cur: CaretHost | null = null, raf = 0;
    function place(){
      raf = 0;
      if (!cur || !cur.isConnected || !cur.getClientRects().length){ hide(); return; }
      const field = cur.tagName === "TEXTAREA";
      const collapsed = field ? cur.selectionStart === cur.selectionEnd : getSelection()!.isCollapsed;
      if (!collapsed){ hide(); return; }   // a selection marks its own spot
      const c = field ? fieldCaret(cur) : titleCaret(cur);
      if (!c){ hide(); return; }
      const bw = c.width! > 0 ? c.width : c.fs * 0.5;
      const box = blockBox(c.fs, c.capH, !field);
      const bh = box.height, y = c.base - box.up;
      if (y + bh < c.clip.top - 1 || y > c.clip.bottom + 1){ hide(); return; }
      for (const cell of cells){
        cell.style.left = c.x + "px";
        cell.style.top = y + "px";
        cell.style.width = bw + "px";
        cell.style.height = bh + "px";
        cell.classList.add("on");
      }
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(place); };
    caretQueue = queue;
    // the typing row rides the card's foot while it glides (seatGrow), and the block with it
    let riding = false;
    const ride = () => {
      place();
      if (grows.some(one => one.playState === "running")) requestAnimationFrame(ride);
      else riding = false;
    };
    onGlide = () => { if (!riding){ riding = true; requestAnimationFrame(ride); } };
    document.addEventListener<"focusin", Targeted<FocusEvent, FocusedElement>>("focusin", e => {
      const target = e.target;
      const el = target && target.tagName === "TEXTAREA" ? target :
        (target && target.closest ? target.closest<HTMLElement>("[contenteditable]") : null);
      if (cur && cur !== el) cur.classList.remove("fc-hide");
      cur = el;
      if (cur) cur.classList.add("fc-hide");
      queue();
    });
    document.addEventListener("focusout", () => {
      if (cur) cur.classList.remove("fc-hide");
      cur = null;
      queue();
    });
    document.addEventListener("selectionchange", queue);
    document.addEventListener("input", queue, true);
    document.addEventListener("keyup", queue, true);
    document.addEventListener("scroll", queue, true);
    addEventListener("resize", queue);
    // the row moves when the sent panel over it comes and goes
    if (window.ResizeObserver){
      const ro = new ResizeObserver(queue);
      for (const card of cards) ro.observe(card.el.pendwrap);
    }
    if (document.fonts && document.fonts.addEventListener)
      document.fonts.addEventListener("loadingdone", queue);
  }

  const refit = () => seatGhost(cards[at]);
  addEventListener("resize", refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
  // the room the card's words need changes with its answers, its sent panel and its fonts
  if (window.ResizeObserver){
    const grow = new ResizeObserver(() => seatGrow(true));
    for (const card of cards){ grow.observe(card.el.reply); grow.observe(card.el.answwrap); grow.observe(card.el.pendwrap); }
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => seatGrow());
  show(0);
})();

// ---- the "make this window bigger" overlay ----------------------------------
// the cards stand where the board's 1440 by 900 design puts them and do not shrink. from a window under SMALL_W
// wide the card's right side runs off the window (a card's right edge is at 979.2 px under 1440 wide), and from
// one under SMALL_H high the last line of the tallest card (the keyboard one) falls under the compose row
// (it clears the row from 944 px). both numbers were measured on every card
(() => {
  const SMALL_W = 980, SMALL_H = 944;
  // whether a bigger window could reach the number: the screen's usable size, less the window's own frame, is
  // at least it. a zero or missing size counts as room, since the overlay is then only a request
  const roomFor = (usable: number, frame: number, need: number) => !(usable > 0) || usable - Math.max(0, frame) >= need;
  // the overlay shows when a side is under its number and a window could be that big, each side on its own: a
  // narrow window on a screen too short for the height number still shows it, since a wider window brings the
  // card's right side back. a window that already fills a screen too small for the number gets no overlay for
  // that side: asking for more could not help
  const smallWindow = () =>
    (innerWidth < SMALL_W && roomFor(screen.availWidth, outerWidth - innerWidth, SMALL_W)) ||
    (innerHeight < SMALL_H && roomFor(screen.availHeight, outerHeight - innerHeight, SMALL_H));
  const el = document.getElementById("obsmall")!;
  const set = () => {
    const on = smallWindow();
    el.classList.toggle("on", on);
    el.setAttribute("aria-hidden", on ? "false" : "true");
  };
  set();
  addEventListener("resize", set);
})();
