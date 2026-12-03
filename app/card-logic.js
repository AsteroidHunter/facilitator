// The card's shared logic: what the desktop board (index.html) and the phone
// page (m.html) do to a card in common, kept once, as plain global functions.
// Each page loads it after card-markdown.js and before its own script. The
// functions here read the names each page declares itself: els (box id to the
// card's parts), lastState, selectedId, activeProject, lastSel, and the page's own
// poll, select, boxBand and boxHasSelection. The chosen list view is the other way round: it is
// held here, one per project, and each page reads it through curView(). Nothing
// here runs on load.

// ---- what a page may set ----------------------------------------------------
// poolScope: a page that narrows the lane's pool further hands back the test to
// keep a card by, or null for the whole lane. the desktop narrows to the chosen
// workspace; the phone shows the lane whole
let poolScope = null;
// poolScopeKey: the page's name for that scope, so the order kept for a list is read for its own
// scope only. the desktop names the chosen workspace; the phone shows the lane whole and sets none
let poolScopeKey = null;
// ---- writing into a card ------------------------------------------------------
// the cards of a reading are the board's own, frozen and shared from one reading to the next, so
// a card that did not change is the very same object (what the lists kept per reading, and the
// draw's pass over a card it has drawn, tell it by). the page never writes into one. what the page
// lays over a card (a held tap, a send held grey, a held pin, a held made-up name, the magic box's
// cross) is written through cardWrite, which hands back a copy put in the card's place in that
// reading's list. cardsWritten counts every write, a write in place into a copy the page already
// made included, and is part of what each kept list and each drawn card is kept against
let cardsWritten = 0;
function cardWrite(state, b){
  cardsWritten++;
  if (!b || !Object.isFrozen(b)) return b;
  const own = { ...b };
  if (b.magic && typeof b.magic === "object") own.magic = { ...b.magic };
  if (state && Array.isArray(state.boxes)){
    const at = state.boxes.indexOf(b);
    if (at >= 0) state.boxes[at] = own;
  }
  return own;
}
// keyPanels: the parts of a page that stand beside the card with work of their
// own, as a selector. a button focused in one keeps the card's control+s, as
// their fields do, where a button anywhere else counts as the page. the desktop
// names its boxes beside the card; the phone has none
let keyPanels = null;
// keyboardTitle: the desktop's keyboard path through a card's title. Tab commits
// the name and moves on to the composer, shift Tab commits it and moves on to the
// card itself (cardStop), and Escape hands focus back to the composer. the phone
// makes the Tab move out of the title in its own listener, and walks the rest of
// the card with cardTab
let keyboardTitle = false;
// cardAnswerOff: where a card's response stands while it is not on the card, for
// control+option+up and down (cardPlace): a function of the card's id answering
// {holds(node), go()}, or null while it is on the card. the desktop's is the
// response piped out beside a long reply; the phone has none
let cardAnswerOff = null;
// answeredRoomChanged: what a page does once the panel that stands ABOVE the
// answer, holding the messages that answer was given, has taken its room or
// given it back. it rides at the head of the answer's own scroller rather than
// being laid over the answer, so the room it takes is room the answer does not
// have, and the desktop re-snaps its lines against it whenever the panel
// arrives, leaves, or is opened or cut back. the panel of sent messages at the
// foot is told per card instead (el.sentRoom), since its room is a measure
// each card keeps for itself
let answeredRoomChanged = null;
// turnAgain: how a page draws its cards again, once a new answer that waited
// for a merge of the waiting bubbles can be shown. the desktop asks the board;
// the phone draws the reading it already holds
let turnAgain = null;
// waitNewestFirst: whether the cards awaiting the reader are listed newest turn
// first. a page answers from the board's waitnewest setting ("1" is newest
// first); until it does, and wherever it is not set, they are listed oldest
// turn first
let waitNewestFirst = () => false;

// Browser defaults shared by the Mac board and the phone document. Install in
// the head, before fields, drawers or other handlers can stop an event.
function cardCommandKey(e){
  // Option uses the physical key; other layouts keep an ASCII character,
  // falling back to the physical key for non-ASCII or unidentified letters.
  const raw = (e.key || "").toLowerCase();
  const physical = /^Key[A-Z]$/.test(e.code || "") ? e.code.slice(3).toLowerCase() :
    ({ Equal: "=", Minus: "-", Digit0: "0", BracketLeft: "[", BracketRight: "]",
       Period: ".", Comma: ",", Slash: "/", Backspace: "backspace" })[e.code];
  return physical && (e.altKey || raw === "dead" || raw === "unidentified" ||
    !raw || (raw.length === 1 && !/[\x20-\x7e]/.test(raw))) ? physical : raw;
}
function cardCreateShortcut(e){
  return e.metaKey && !e.ctrlKey && !e.altKey && cardCommandKey(e) === "t";
}
function installCardPageGuard(win = window){
  if (win.cardPageGuardInstalled) return;
  win.cardPageGuardInstalled = true;
  // first, so the list of cards under [[ hears its keys before any other handler
  installCardLinks(win);
  const doc = win.document;
  const mac = (/^Mac/.test(win.navigator.platform) || win.navigator.userAgentData?.platform === "macOS") &&
    !win.navigator.maxTouchPoints;
  doc.documentElement.classList.add("app-link-policy");
  win.addEventListener("keydown", e => {
    const key = cardCommandKey(e);
    // These commands have no editing default to preserve. Keep propagation:
    // the existing create action still runs in the states that allow it.
    if (cardCreateShortcut(e) || (mac && e.metaKey && !e.shiftKey &&
        ((e.altKey && !e.ctrlKey && key === "u") || (e.ctrlKey && !e.altKey && key === "p"))))
      e.preventDefault();
  }, true);
  // while a card's picture is open the keys are its own: Escape puts it back,
  // and nothing goes on to the board it covers
  win.addEventListener("keydown", e => {
    if (!cardPictureShown) return;
    e.stopImmediatePropagation();
    if (!e.metaKey) e.preventDefault();
    if (e.key === "Escape") closeCardPicture();
  }, true);
  // while the board's folder picker is open the keys are its own too, and the
  // page's wait until it closes (folder-picker.js, which stops each one)
  win.folderPickerKeys = true;
  win.addEventListener("keydown", e => {
    if (win.FolderPicker && win.FolderPicker.isOpen()) win.FolderPicker.key(e);
  }, true);

  let menu = null, returnTo = null;
  const downloads = new WeakSet();
  // click a link this page made itself, with a download name, past the guard
  // below. Only an anchor handed to this function gets by; a link in a card
  // never can, since the set is not reachable from the page's content
  function clickDownload(anchor){
    downloads.add(anchor); doc.body.appendChild(anchor);
    anchor.click(); anchor.remove(); downloads.delete(anchor);
  }
  win.clickDownload = clickDownload;
  function close(restore = false){
    menu?.remove(); menu = null;
    if (restore && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
  }
  function linkFor(e){
    const target = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
    return target?.closest?.("a[href], .cardmd img[src]") ||
      (["contextmenu", "dragstart"].includes(e.type) ? target?.closest?.(".cardmd video[src], .cardmd audio[src]") : null);
  }
  function show(link, e){
    close();
    returnTo = doc.activeElement;
    const raw = link.getAttribute("href") ?? link.getAttribute("src");
    let url;
    try {
      url = new URL(raw, doc.baseURI);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) url = null;
    } catch (_) {}
    menu = doc.createElement("div");
    const shown = menu;
    shown.className = "app-link-menu"; shown.tabIndex = -1;
    shown.setAttribute("role", "menu");
    shown.setAttribute("aria-label", "Link actions");
    const status = doc.createElement("div");
    status.className = "app-link-status";
    status.setAttribute("role", "status");
    const item = (label, action) => {
      const button = doc.createElement("button");
      button.type = "button"; button.textContent = label;
      button.setAttribute("role", "menuitem");
      button.disabled = !url;
      button.addEventListener("click", async event => {
        event.preventDefault(); event.stopPropagation();
        if (button.disabled) return;
        button.disabled = true;
        try { await action(); if (menu === shown) close(true); }
        catch (error) { status.textContent = error.message || "Could not open this link."; }
        finally { button.disabled = false; }
      });
      shown.appendChild(button);
    };
    item("Copy link", async () => {
      try { await win.navigator.clipboard.writeText(url.href); }
      catch (_) { throw new Error("Could not copy the link. Please try again."); }
    });
    item("Open in browser", async () => {
      if (mac && ["localhost", "127.0.0.1"].includes(win.location.hostname)) {
        const response = await win.fetch("/open-in-browser", { method: "POST", body: url.href });
        if (!response.ok) {
          const result = await response.json().catch(() => null);
          throw new Error(result?.error || "Could not open the browser. Try Copy link.");
        }
      } else {
        // An explicit phone action, still inside the button's user activation.
        // iOS chooses the external browser presentation; never replace the app.
        win.open(url.href, "_blank", "noopener,noreferrer");
      }
    });
    if (url && link.hasAttribute("download") && url.origin === win.location.origin && url.pathname.startsWith("/uploads/")) {
      item("Download", () => {
        const anchor = doc.createElement("a");
        anchor.href = url.href; anchor.download = link.getAttribute("download") || "";
        clickDownload(anchor);
      });
    }
    if (!url) status.textContent = "This link is not a web address.";
    shown.appendChild(status); doc.body.appendChild(shown);
    cardTopLayer(shown, link);
    const rect = link.getBoundingClientRect();
    const x = e.clientX || rect.left, y = e.clientY || rect.bottom;
    shown.style.left = Math.max(8, Math.min(x, win.innerWidth - shown.offsetWidth - 8)) + "px";
    shown.style.top = Math.max(8, Math.min(y, win.innerHeight - shown.offsetHeight - 8)) + "px";
    (shown.querySelector("button:not(:disabled)") || shown).focus({ preventScroll: true });
  }
  // a plain click or tap on a card's picture opens it full screen. a modified
  // click, a right click, a drag and a finger held still on it bring the menu,
  // and so does a click on a picture that has not drawn, which has nothing to
  // open. a phone has no right click and iOS sends no contextmenu for a long
  // press, so the held finger is timed here, and the click its lifting may
  // still send is swallowed
  let pressedFrom = null, hold = null, held = null, pressedBox = null;
  const plainClick = e => e.type === "click" && !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
  function activate(e){
    const link = linkFor(e);
    if (!link){
      // the picture an image box shows has no menu: a plain click expands the
      // box once it is selected, and any other press is left as it was. so is
      // every press on the picture of a box already expanded, where it zooms
      // (magicView)
      const shown = plainClick(e) ? boxImage(e.target) : null;
      if (!shown || !boxSelected(shown) || shown.closest(".magicbox.big")) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!magicBoxPicture(shown, pressedFrom)) openCardPicture(shown, null);
      return;
    }
    if (downloads.has(link)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (held === link && e.type === "click"){ held = null; return; }
    if (plainClick(e) && cardPicture(link)){
      // the click that selects a markdown box is only that: no box expanded, no menu
      if (!boxSelected(link)) return;
      // a picture in a magic box expands the box to show it alone; one that
      // cannot leaves the focus where the click in the box put it
      const box = link.closest(".magicbox");
      if (box && magicBoxPicture(link, pressedFrom)) return;
      if (openCardPicture(link, box ? null : pressedFrom)) return;
    }
    show(link, e);
  }
  // the Mac board's box is selected (held) by a press in it, which the board
  // takes after this guard has heard it, so the press records what the box was
  // as it came down: the first click on a picture is the box being selected, the
  // next one expands it. the phone's box has no selected state, so a tap on its
  // pictures expands it at once, as a card's opens on the first tap. a click
  // with no press before it (the keys, a script) reads the box as it stands
  function boxSelected(picture){
    const box = picture.closest(".magicbox"), press = pressedBox;
    pressedBox = null;
    if (!box || box.id !== "magicbox") return true;
    return press?.box === box ? press.held : box.classList.contains("held");
  }
  for (const type of ["click", "auxclick", "contextmenu", "dragstart"])
    win.addEventListener(type, activate, true);
  win.addEventListener("mousedown", e => {
    if (e.button === 1 && linkFor(e)) e.preventDefault();
  }, true);
  win.addEventListener("pointerdown", e => {
    if (menu && !menu.contains(e.target)) close();
    pressedFrom = doc.activeElement;
    const box = e.target?.closest?.(".magicbox");
    pressedBox = box ? { box, held: box.classList.contains("held") } : null;
  }, true);
  const letGo = () => { clearTimeout(hold?.timer); hold = null; };
  win.addEventListener("touchstart", e => {
    letGo(); held = null;
    const target = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
    const picture = e.touches.length === 1 && !cardPictureShown ? cardPicture(target) : null;
    if (!picture) return;
    const at = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
    hold = { at, timer: setTimeout(() => { hold = null; held = picture; show(picture, at); }, CARD_PICTURE_HOLD_MS) };
  }, { capture: true, passive: true });
  win.addEventListener("touchmove", e => {
    const t = e.touches[0];
    if (hold && t && Math.hypot(t.clientX - hold.at.clientX, t.clientY - hold.at.clientY) > CARD_PICTURE_SLOP) letGo();
  }, { capture: true, passive: true });
  for (const type of ["touchend", "touchcancel"]) win.addEventListener(type, letGo, { capture: true, passive: true });
  win.addEventListener("keydown", e => {
    if (menu && menu.contains(e.target)) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (["Tab", "ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        const items = [...menu.querySelectorAll("button:not(:disabled)")];
        const at = items.indexOf(doc.activeElement);
        const step = e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey) ? -1 : 1;
        const to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + step + items.length) % items.length;
        items[to]?.focus();
      }
      // Enter/Space's native button click remains available.
      return;
    }
    if (e.key === "Enter" && !e.isComposing && linkFor(e)) activate(e);
  }, true);
  win.addEventListener("blur", () => close());

  // File handlers still receive canceled events and do their own uploads.
  // Text drops into writable fields keep their native/editor insertion. All
  // other targets lose the navigation default, even if they stop propagation.
  for (const type of ["dragover", "drop"]){
    win.addEventListener(type, e => {
      const target = e.target?.nodeType === 3 ? e.target.parentElement : e.target;
      const field = target?.closest?.("textarea, input:not([type]), input[type='text'], input[type='search'], input[type='url'], input[type='email'], input[type='tel'], input[type='password'], input[type='number']") ||
        (target?.isContentEditable ? target : null) ||
        target?.closest?.(".cm-editor")?.querySelector(".cm-content[contenteditable='true']");
      const files = [...(e.dataTransfer?.types || [])].includes("Files") || e.dataTransfer?.files?.length;
      if (files || !field || field.disabled || field.readOnly) e.preventDefault();
    }, true);
  }
}

// ---- cards named in a message, and the list of cards under [[ ------------------------
// A message or a reply that holds [[the exact title of a card]] draws the title as a link to
// that card when the board found the card as the words were written (CardRefs, fmt), with the
// title the card has now, so a rename shows wherever the card is named (cardTitleNow): a
// click or tap on it opens the card (cardLinkOpen), a title no card has yet is drawn fainter and
// opens nothing until a card has it (the board hands it out with the id ""), and a title in code or
// behind a backslash stays as typed. Typing [[ in a card's row opens a short list of the cards
// whose titles match what follows (cards that exist, never a waiting title). While the list stands its keys are its own: the up and down arrows move
// in it, Enter or Tab writes the pick as [[Title]], and Escape shuts it, so Enter does not
// send, Tab does not walk on and Escape does not leave the row until the list is gone. Every
// other key is the row's own. The list shuts when the words leave the brackets, on a pick, on
// Escape, and when the row loses the caret.

// what a page does to show the card a message named: the desktop opens the card's project and
// section and selects it, the phone goes to its project and card. null leaves a click alone
let cardLinkOpen = null;
// the cards the list may offer, where a page narrows them; its reading of the board otherwise
let cardLinkCards = null;

// where a [[ is being written at the caret: the words typed after it, where they start, and
// where the pick would end, which is past a title already closed after the caret so a pick
// made inside [[Title]] takes the whole of it. null when the caret is not inside brackets
function cardLinkQuery(text, caret){
  const before = text.slice(0, caret), open = before.lastIndexOf("[[");
  if (open < 0 || before[open - 1] === "\\") return null;
  const typed = before.slice(open + 2);
  if (/[\[\]\n]/.test(typed)) return null;
  const closed = /^[^\[\]\n]*\]\]/.exec(text.slice(caret));
  return { from: open + 2, to: caret + (closed ? closed[0].length : 0), query: typed };
}
// the titles that hold what was typed, best first: those that begin with it, then those with a
// word that does, then the rest; the lane of the card being written on before the others, and
// the card changed last before the rest. a card is never offered to itself, nor one the board
// has not named, nor a title that cannot be written between the brackets, and two cards with
// one title are one row, the first of them as the board would name it
function cardLinkMatches(cards, query, selfId, lane){
  const wanted = query.toLowerCase(), found = [];
  for (const card of cards){
    const title = card.title || "";
    if (!title || title === "…" || card.id === selfId || /[\[\]\n]/.test(title)) continue;
    const at = title.toLowerCase().indexOf(wanted);
    if (at < 0) continue;
    found.push({ id: card.id, title, rank: at === 0 ? 0 : /[\s\p{P}]/u.test(title[at - 1]) ? 1 : 2,
      lane: card.project === lane ? 0 : 1, ts: card.ts || 0 });
  }
  found.sort((a, b) => a.rank - b.rank || a.lane - b.lane || b.ts - a.ts || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  const seen = new Set();
  return found.filter(card => !seen.has(card.title) && !!seen.add(card.title)).slice(0, CARD_LINK_ROWS);
}
const CARD_LINK_ROWS = 8;
let cardLinkShown = null;
// the words Escape shut the list on: it stays shut for them, through the keys and clicks that
// touch the row without changing them, and opens again once they change
let cardLinkQuiet = null;

function cardLinkCardsNow(){
  if (cardLinkCards) return cardLinkCards();
  const state = lastState;
  return state && state.boxes ? state.boxes.filter(b => b.project !== "qchat" && !sampleLane(state, b.project)) : [];
}
function cardLinkList(){
  let list = document.getElementById("cardlinkpick");
  if (list) return list;
  list = h("div", "cardlinkpick");
  list.id = "cardlinkpick";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  // a press in the list never takes the caret out of the row
  for (const type of ["mousedown", "pointerdown"])
    list.addEventListener(type, e => { e.preventDefault(); e.stopPropagation(); });
  list.addEventListener("click", e => {
    const row = e.target.closest?.(".cardlinkrow");
    if (row) cardLinkChoose(Number(row.dataset.at));
  });
  list.addEventListener("mousemove", e => {
    const row = e.target.closest?.(".cardlinkrow");
    if (row && cardLinkShown && cardLinkShown.at !== Number(row.dataset.at)) cardLinkMark(Number(row.dataset.at));
  });
  document.body.appendChild(list);
  return list;
}
function cardLinkClose(){
  const shown = cardLinkShown;
  cardLinkShown = null;
  if (!shown) return;
  shown.list.hidden = true;
  shown.list.textContent = "";
  shown.ta.removeAttribute("aria-expanded");
}
// the pick moves to row i, and the list scrolls to keep it in sight
function cardLinkMark(at){
  const shown = cardLinkShown;
  if (!shown) return;
  shown.at = at;
  [...shown.list.children].forEach((row, i) => {
    row.classList.toggle("on", i === at);
    row.setAttribute("aria-selected", i === at ? "true" : "false");
  });
  shown.list.children[at]?.scrollIntoView({ block: "nearest" });
}
// the line the caret is on in the row, on the screen: the editor's own reading of it where the
// row wears the editor, and in a plain row its last line while the caret stands at the end of
// the words with that line in sight (the row's line height over its foot padding, at the scale
// the row is drawn at). kept inside the row's box and taken out to the row's edge where no other
// line stands between them, so a row of one line is the whole row. a plain row with the caret
// anywhere else is its box
function cardLinkLine(ta){
  const box = ta.getBoundingClientRect(), view = ComposeFormat.fieldOf(ta)?.view;
  let at = null;
  if (view) try { at = view.coordsAtPos(view.state.selection.main.head); } catch (_) { at = null; }
  else if (ta.selectionEnd === ta.value.length && ta.scrollHeight - ta.scrollTop - ta.clientHeight <= 1){
    const css = getComputedStyle(ta), scale = ta.offsetHeight ? box.height / ta.offsetHeight : 1;
    const high = (parseFloat(css.lineHeight) || 0) * scale;
    const foot = box.bottom - ((parseFloat(css.paddingBottom) || 0) + (parseFloat(css.borderBottomWidth) || 0)) * scale;
    if (high > 0) at = { top: foot - high, bottom: foot };
  }
  if (!at) return { top: box.top, bottom: box.bottom };
  const line = at.bottom - at.top;
  let top = Math.min(Math.max(at.top, box.top), box.bottom), bottom = Math.max(Math.min(at.bottom, box.bottom), box.top);
  if (top - box.top < line) top = box.top;
  if (box.bottom - bottom < line) bottom = box.bottom;
  return { top, bottom };
}
// which side of the line the list stands on, and how tall it may be there. it stands above the
// line where it fits, else below it where it fits, else on the side with more room and as tall
// as that room, scrolling inside. once open it keeps its side (kept) while that side has room
// for one of its rows (least), so rows coming and going grow and shrink it away from the line
// and never move it across. room is the part of the window that can be seen, in its 8 px margin
function cardLinkSpot(line, tall, least,
  room, kept){
  const above = line.top - 6 - room.top, below = room.bottom - line.bottom - 6;
  const side = kept && (kept === "above" ? above : below) >= least ? kept
    : tall <= above ? "above" : tall <= below ? "below" : above >= below ? "above" : "below";
  const high = Math.max(0, Math.min(tall, side === "above" ? above : below));
  return { side, high, top: side === "above" ? line.top - 6 - high : line.bottom + 6 };
}
// the list stands next to the line being typed, as wide as the row up to a fixed width (left as
// it was). read once the row has taken its new height for the key, the frame after it
function cardLinkPlace(shown){
  const list = shown.list, box = shown.ta.getBoundingClientRect(), win = window, seen = win.visualViewport;
  const wide = Math.min(Math.max(box.width, 220), 360, win.innerWidth - 16);
  list.style.width = wide + "px";
  list.style.left = Math.max(8, Math.min(box.left, win.innerWidth - wide - 8)) + "px";
  const tall = list.scrollHeight + list.offsetHeight - list.clientHeight;
  const room = seen ? { top: seen.offsetTop + 8, bottom: seen.offsetTop + seen.height - 8 } : { top: 8, bottom: win.innerHeight - 8 };
  const spot = cardLinkSpot(cardLinkLine(shown.ta), tall, tall / Math.max(1, shown.rows.length), room, shown.side);
  shown.side = spot.side;
  list.style.maxHeight = spot.high + "px";
  list.style.top = spot.top + "px";
  if (spot.high < tall) list.children[shown.at]?.scrollIntoView({ block: "nearest" });
}
// the list is placed the frame after a key: the row's own listeners, heard after the list's,
// give it its height for the key first
let cardLinkFrame = 0;
function cardLinkPlaceSoon(){
  if (cardLinkFrame) return;
  cardLinkFrame = requestAnimationFrame(() => {
    cardLinkFrame = 0;
    if (cardLinkShown) cardLinkPlace(cardLinkShown);
  });
}
// look at the words in the row: open the list for a [[ at the caret that some card's title
// holds, keep it open, or shut it
function cardLinkRefresh(ta, id){
  const caret = ta.selectionStart, text = ta.value;
  const where = caret != null && caret === ta.selectionEnd && ComposeFormat.focused(ta) ? cardLinkQuery(text, caret) : null;
  const self = id();
  const rows = where ? cardLinkMatches(cardLinkCardsNow(), where.query, self, self ? stateBoxOf(self)?.project : null) : [];
  if (!where || !rows.length){ cardLinkClose(); return; }
  const quiet = cardLinkQuiet;
  if (quiet && quiet.ta === ta && quiet.from === where.from && quiet.query === where.query){ cardLinkClose(); return; }
  cardLinkQuiet = null;
  const was = cardLinkShown;
  const list = cardLinkList();
  const same = !!was && was.ta === ta && was.from === where.from;
  const shown = cardLinkShown = { ta, id, rows, at: was && was.ta === ta && was.query === where.query ? was.at : 0,
    from: where.from, query: where.query, list, side: same ? was.side : null };
  list.textContent = "";
  rows.forEach((row, i) => {
    const one = h("div", "cardlinkrow", row.title);
    one.setAttribute("role", "option");
    one.dataset.at = String(i);
    list.appendChild(one);
  });
  ta.setAttribute("aria-expanded", "true");
  list.hidden = false;
  cardLinkMark(Math.min(shown.at, rows.length - 1));
  cardLinkPlaceSoon();
}
// the pick written into the row in place of what was typed, through the editor where the row
// wears one so its undo and its listeners go on as for any typing
function cardLinkWrite(ta, from, to, words){
  const view = ComposeFormat.fieldOf(ta)?.view;
  if (view){
    view.dispatch({ changes: { from, to, insert: words }, selection: { anchor: from + words.length },
      userEvent: "input.complete", scrollIntoView: true });
    view.focus();
    return;
  }
  ta.focus();
  ta.setSelectionRange(from, to);
  if (!document.execCommand("insertText", false, words)){
    ta.setRangeText(words, from, to, "end");
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
}
function cardLinkChoose(at){
  const shown = cardLinkShown;
  const row = shown && shown.rows[at];
  if (!shown || !row) return;
  const where = cardLinkQuery(shown.ta.value, shown.ta.selectionStart);
  cardLinkClose();
  if (where) cardLinkWrite(shown.ta, where.from, where.to, row.title + "]]");
}
// a card's typing row asks for the list. id is the card the row is on, for the list to leave
// out and to put its own lane first
function cardLinkPicker(ta, id){
  const look = () => cardLinkRefresh(ta, id);
  ta.addEventListener("input", look);
  ta.addEventListener("keyup", look);
  ta.addEventListener("click", look);
  ta.addEventListener("blur", () => { if (cardLinkShown && cardLinkShown.ta === ta) cardLinkClose(); });
}
// the keys while the list stands, and the click on a title in a message. both are heard on the
// window before the page's own handlers, since the page gives these same keys other work
function installCardLinks(win){
  win.addEventListener("keydown", e => {
    const shown = cardLinkShown;
    if (!shown || e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!ComposeFormat.focused(shown.ta)){ cardLinkClose(); return; }
    const n = shown.rows.length;
    if (e.key === "ArrowDown" && !e.shiftKey) cardLinkMark((shown.at + 1) % n);
    else if (e.key === "ArrowUp" && !e.shiftKey) cardLinkMark((shown.at + n - 1) % n);
    else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) cardLinkChoose(shown.at);
    else if (e.key === "Escape"){
      cardLinkQuiet = { ta: shown.ta, from: shown.from, query: shown.query };
      cardLinkClose();
    } else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  win.addEventListener("click", e => {
    const link = e.target?.closest?.(".cardlink");
    if (!link || !link.dataset.card || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // a drag that picked some of the words is a pick and not a press
    const picked = win.getSelection();
    if (picked && !picked.isCollapsed && link.contains(picked.anchorNode)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (cardLinkOpen) cardLinkOpen(link.dataset.card);
  }, true);
  win.addEventListener("resize", cardLinkClose);
}

// ---- the cards a window has shown, for back and forward -----------------------------
// Each window keeps the cards that came into view in it, in order, the way a browser keeps the
// pages a tab has shown. Every card shown is one step, whichever way it came: a link in a
// message, a row in the list or the drawer, the keys or a swipe, a new card, a search, a
// project switch, the card a close or a send moves on to. Showing the card already in view is
// none. cardTrailBack shows the card of the step before the one the window stands on, and
// cardTrailForward the one after; another card shown after going back drops the steps ahead,
// and neither adds a step. A step's card opens the way a link to it does (cardLinkOpen): its
// project, its section and the card, selected. A card the window cannot open now, deleted, in
// the Bin or in a project this window does not show, is passed over and kept in its place, so
// it is a step again once it is back. The home page, the graph, Settings and a card's magic box
// are not steps, and a box stands as its card left it, as it does whenever a card is shown.
// The steps are this window's own: they are kept in the window's sessionStorage, which a
// reload keeps and another window does not share (the Mac's narrow view, the phone page inside
// the board's window, is the same window and shares them), and in memory alone where that
// storage refuses. They hold the last CARD_TRAIL_MOST cards, the oldest dropped first, and
// nothing of them goes to the board.
// A button, a key or a menu item calls cardTrailBack() or cardTrailForward(), each answering
// whether a card was opened, and reads cardTrailCanBack() and cardTrailCanForward().
const CARD_TRAIL_MOST = 100;
const CARD_TRAIL_KEY = "facilitator-card-trail";
// cardTrailNow: the card a page has in view, or null while it has none (a lane with no card,
// the home page). each page sets it; a page that does not keeps no steps
let cardTrailNow = null;
let cardTrailHeld = { steps: [], at: -1 };   // the steps as last read or written
let cardTrailStored = true;      // false once the window's storage has refused
let cardTrailLooking = false;    // a look at the card in view is waiting

// the steps with id added after the one they stand on, the steps ahead of it dropped and the
// oldest past most; the same steps when id is the card they stand on
function cardTrailAdd(trail, id, most = CARD_TRAIL_MOST){
  if (trail.steps[trail.at] === id) return trail;
  const steps = trail.steps.slice(0, trail.at + 1).concat(id);
  const over = Math.max(0, steps.length - most);
  return { steps: steps.slice(over), at: steps.length - 1 - over };
}
// the nearest step back (dir -1) or forward (1) whose card can be opened and is not the card
// the steps stand on, or -1
function cardTrailFind(trail, dir, can){
  const here = trail.steps[trail.at];
  for (let i = trail.at + dir; i >= 0 && i < trail.steps.length; i += dir)
    if (trail.steps[i] !== here && can(trail.steps[i])) return i;
  return -1;
}
// the steps written in text, or null for text that holds none
function cardTrailParse(text, most = CARD_TRAIL_MOST){
  let kept = null;
  try { kept = JSON.parse(text || "null"); } catch (_) { return null; }
  const steps = kept && kept.steps, at = kept && kept.at;
  if (!Array.isArray(steps) || !steps.every(id => typeof id === "string" && id !== "")) return null;
  if (typeof at !== "number" || !Number.isInteger(at) || at < -1 || at >= steps.length || (at < 0) !== !steps.length) return null;
  const over = Math.max(0, steps.length - most);
  return { steps: steps.slice(over), at: at < 0 ? -1 : Math.max(at - over, 0) };
}
// the steps as the window's storage holds them, or as held here while it holds none
function cardTrailRead(){
  if (cardTrailStored){
    try {
      const kept = cardTrailParse(sessionStorage.getItem(CARD_TRAIL_KEY));
      if (kept) cardTrailHeld = kept;
    } catch (_) { cardTrailStored = false; }
  }
  return cardTrailHeld;
}
function cardTrailWrite(trail){
  cardTrailHeld = trail;
  if (!cardTrailStored) return;
  try { sessionStorage.setItem(CARD_TRAIL_KEY, JSON.stringify(trail)); }
  catch (_) { cardTrailStored = false; }
}
// a page calls this wherever the card on screen may have changed. the look waits for the work
// of the moment to end, so a step into another project, which shows that project's own card on
// the way to the one asked for, is one step, to the card it ends on
function cardTrailSaw(){
  if (cardTrailLooking || !cardTrailNow) return;
  cardTrailLooking = true;
  queueMicrotask(cardTrailLook);
}
function cardTrailLook(){
  cardTrailLooking = false;
  // the page not on show, the Mac board behind its narrow view or that view behind the board,
  // adds nothing
  const id = cardTrailNow && !globalThis.macPhoneInactive ? cardTrailNow() : null;
  if (!id) return;
  const trail = cardTrailRead(), next = cardTrailAdd(trail, id);
  if (next !== trail) cardTrailWrite(next);
}
// whether this window can open the card now: it is on the board, so not deleted or in the Bin,
// and in a project this window shows, as the list under [[ offers it
function cardTrailOpenable(id){
  return cardLinkCardsNow().some(b => b.id === id);
}
// the step back or forward, opened. the steps stand on it before its card opens, so the look
// that follows finds that card where they stand and adds none; a card that does not open leaves
// them where they were
function cardTrailGo(dir){
  if (!cardLinkOpen || globalThis.macPhoneInactive) return false;
  const trail = cardTrailRead(), to = cardTrailFind(trail, dir, cardTrailOpenable);
  if (to < 0) return false;
  cardTrailWrite({ steps: trail.steps, at: to });
  let opened = false;
  try { opened = !!cardLinkOpen(trail.steps[to]); }
  finally { if (!opened) cardTrailWrite(trail); }
  return opened;
}
function cardTrailBack(){ return cardTrailGo(-1); }
function cardTrailForward(){ return cardTrailGo(1); }
function cardTrailCanBack(){ return cardTrailFind(cardTrailRead(), -1, cardTrailOpenable) >= 0; }
function cardTrailCanForward(){ return cardTrailFind(cardTrailRead(), 1, cardTrailOpenable) >= 0; }

// ---- a card's picture, opened full screen ---------------------------------------
// a picture in a card, in its reply or in the messages sent and answered, opens
// on a plain click or tap as large as its room holds (#picfull .picfull-room in
// card-tokens.css: the settings window's place on the desktop, the whole screen
// inside its safe areas on the phone), centred over the board dimmed. it looks
// and moves as the picture panel's zoom on the desktop board does (p3Zoom): the
// veil is the board's ink at .62, and the picture grows out of its place and
// shrinks back into it over 300ms on the curve the tabs glide on. what grows is
// a copy laid over the board, with the card's own picture hidden where it
// stands, so nothing in the card moves: its scroll, its fold and its layout are
// as they were when the copy lands back on it.
// open, it zooms: two fingers or a trackpad pinch (a wheel with ctrlKey, as
// Chrome sends it) zoom about the pinch, from its fitted size to four times
// that; zoomed, one finger, a dragged mouse or a two-finger scroll moves it,
// never so far that an edge comes in past the room's; a double tap or double
// click goes from fitted to twice at that point and back. at its fitted size a
// tap or a click puts it back, once the moment for a second tap has passed;
// zoomed, it takes Escape. the picture a card's magic box shows (an image box)
// and the pictures in a markdown box are not opened here: the click expands
// the box itself, where the picture zooms and moves the same way
// (magicBoxPicture, magicView), on both pages. on the Mac board that is once
// the box is selected: the click that selects it does not expand it. where the
// box cannot expand (a phone browser without the top layer) its picture opens
// here as before. a page an agent made in the box has its own pictures, which
// are its own; the other boxes beside the card keep the menu for theirs
const CARD_PICTURES = ".reply.cardmd img.shot, .answmsg.cardmd img.shot, .magicbox .mbtext.cardmd img.shot";
const BOX_PICTURE = ".magicbox .mbimg";
const CARD_PICTURE_MS = 300;
const CARD_PICTURE_EASE = "cubic-bezier(0.25, 1, 0.5, 1)";
const CARD_PICTURE_VEIL = 0.62;
// never fitted at more than twice the picture's own size: a small picture still
// comes up large enough to read, and none is blown up to where its pixels show
const CARD_PICTURE_MOST = 2;
// zoomed no further than four times its fitted size; a double tap takes it to twice
const CARD_PICTURE_ZOOM_MOST = 4;
const CARD_PICTURE_ZOOM_TAP = 2;
// a second tap this soon after the first, and this near it, is a double tap
const CARD_PICTURE_DOUBLE_MS = 300;
const CARD_PICTURE_DOUBLE_SLOP = 40;
// a trackpad pinch's wheel zooms by e^(-deltaY / 100); one wheel event counts
// for no more than 60 of that, so a mouse wheel with control held does not leap
const CARD_PICTURE_WHEEL_ZOOM = 0.01;
const CARD_PICTURE_WHEEL_MOST = 60;
// once it has landed on the card's picture, the copy fades off it this fast
const CARD_PICTURE_SETTLE_MS = 120;
// a finger held this long, moving no further than the slop, is a long press
const CARD_PICTURE_HOLD_MS = 500;
const CARD_PICTURE_SLOP = 10;
let cardPictureShown = null;   // what is open, and null whenever nothing is

function cardPicture(target){
  const picture = target?.closest?.(CARD_PICTURES);
  // the stubs beside the card (#magic1 to #magic4) keep the menu; the card's
  // magic box (#magicbox here, #mbface on the phone) is not one of them
  const stub = picture?.closest('[id^="magic"]');
  return picture && (!stub || stub.classList.contains("magicbox")) ? picture : null;
}
// the picture an image box shows, or null
function boxImage(target){
  return target?.closest?.(BOX_PICTURE) || null;
}
// a picture in a card's magic box, clicked or tapped open: the box expands to
// show it, where it zooms (its view's picture, magicView). back: what had
// focus before the press, which has it again as the box goes back. false for
// a picture that has not drawn, or a box that cannot expand
function magicBoxPicture(img, back){
  const view = img.closest(".magicbox")?._view;
  return !!view && !!img.complete && !!img.naturalWidth && view.picture(img, back);
}
// where a picture w by h stands in the box: as large as it fits at its own
// shape, never past CARD_PICTURE_MOST times its size, and centred
function cardPictureFit(w, h, box){
  const s = Math.min(box.w / w, box.h / h, CARD_PICTURE_MOST);
  return { x: box.x + (box.w - w * s) / 2, y: box.y + (box.h - h * s) / 2, w: w * s, h: h * s };
}
// the room it may fill, measured where the sheet lays it out, at this window's size
function cardPictureBox(layer){
  const r = layer.querySelector(".picfull-room").getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}
function cardPicturePlace(big, r){
  Object.assign(big.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
}
// the card's picture where it stands, or null where it stands nowhere
function cardPictureRect(img){
  const r = img.isConnected ? img.getBoundingClientRect() : null;
  return r && r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}
// the part of the card's picture the card shows: its box cut by every box
// around it that clips (the answer's scroller, a folded bubble, the card) and by
// the window, or null where none of it shows. it is all the copy may cover as
// it leaves the card and comes back: past it stand the card's title, its head,
// its bubbles and its foot, drawn over the picture's hidden part
function cardPictureSeen(img){
  const home = cardPictureRect(img);
  if (!home) return null;
  const win = img.ownerDocument.defaultView;
  let l = home.x, t = home.y, r = home.x + home.w, b = home.y + home.h;
  for (let n = img.parentElement; n && n !== img.ownerDocument.body; n = n.parentElement){
    const cs = win.getComputedStyle(n);
    if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
    const c = n.getBoundingClientRect();
    // the answer's scroller runs on under the card's foot: the sent panel and the
    // typing row are laid over it, their depth written as --boxband (index.html,
    // m.html), where its mask ends the answer; the copy ends there too
    const foot = n.classList.contains("replyview") ? (parseFloat(cs.getPropertyValue("--boxband")) || 0) *
      (n.offsetHeight ? c.height / n.offsetHeight : 1) : 0;
    l = Math.max(l, c.left); t = Math.max(t, c.top); r = Math.min(r, c.right); b = Math.min(b, c.bottom - foot);
  }
  l = Math.max(l, 0); t = Math.max(t, 0); r = Math.min(r, win.innerWidth); b = Math.min(b, win.innerHeight);
  return r - l > 0.5 && b - t > 0.5 ? { x: l, y: t, w: r - l, h: b - t } : null;
}
// the copy's cut, which keeps it to the part of the card's picture the card
// shows (cardPictureSeen) as it leaves the card and comes back: two boxes round
// it, each the layer's size, that cut off what they hold past their edges
// (#picfull .picfull-cut). the cut's top left corner is the outer box's and its
// bottom right corner the inner box's, and the copy stands in the inner one.
// the boxes are only ever slid, and the copy slid and scaled, all three on one
// time and curve, so the compositor moves the cut on the same frame as the
// copy's zoom, the page busy or not. a cut animated as the copy's clip-path
// waited on the page: a frame behind the zoom on every open and close, and for
// as long as the page was busy, so a strip of the picture went missing as it
// opened and one landed over the typing row as it closed
function cardPictureCut(doc){
  const outer = doc.createElement("div"), inner = doc.createElement("div");
  outer.className = inner.className = "picfull-cut";
  outer.appendChild(inner);
  return [outer, inner];
}
// where the layer stands. the cut's boxes stand there where they are not slid,
// and a cut of the whole layer cuts nothing
function cardPictureFrame(layer){
  const r = layer.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}
// the part two places share, or null where they share none
function cardPictureMeet(a, b){
  const l = Math.max(a.x, b.x), t = Math.max(a.y, b.y), r = Math.min(a.x + a.w, b.x + b.w), btm = Math.min(a.y + a.h, b.y + b.h);
  return r > l && btm > t ? { x: l, y: t, w: r - l, h: btm - t } : null;
}
// the transforms that show the copy at `pic` cut to `cut`, a part of the layer
// at `frame`: the outer box slid to the cut's top left corner, the inner one on
// to its bottom right, and the copy, placed at `at` in the inner one, slid back
// by what the two moved it and laid over `pic`. each is a straight blend of its
// two ends on the way, as the cut and the copy are, so on every frame the cut
// stands where the copy's zoom has got to
function cardPictureCutAt(pic, cut, frame, at){
  const dx = cut.x + cut.w - frame.x - frame.w, dy = cut.y + cut.h - frame.y - frame.h;
  return ["translate(" + (cut.x - frame.x) + "px, " + (cut.y - frame.y) + "px)",
    "translate(" + (cut.w - frame.w) + "px, " + (cut.h - frame.h) + "px)",
    cardPictureOver({ x: pic.x - dx, y: pic.y - dy, w: pic.w, h: pic.h }, at)];
}
// the cut's boxes carried from one end to the other on `timing`, with the copy
// (whose own motion the caller makes on the same timing)
function cardPictureSlide(z, ends, timing){
  z.slides = z.cut.map((box, i) => box.animate(ends.map(end => ({ transform: end[i] })), timing));
}
// the transform that lays the copy, placed at `to`, over `from`
function cardPictureOver(from, to){
  return "translate(" + (from.x - to.x) + "px, " + (from.y - to.y) + "px) scale(" +
    (from.w / to.w) + ", " + (from.h / to.h) + ")";
}
const cardPictureStill = win => !!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
// the share of CARD_PICTURE_MS a motion takes that sets off back from where
// `going`, a motion still on its way, has got to: the time it had spent
// getting there, and never under .4 of the whole. one with nothing on its way
// takes the whole time. the magic box turns round the same way (index.html,
// m.html)
function cardPictureTurn(going){
  return going && going.playState === "running" ? Math.min(1, Math.max(0.4, (going.currentTime || 0) / CARD_PICTURE_MS)) : 1;
}

// ---- a magic box glided between its two places -----------------------------------
// a magic box showing a picture alone, on its way between its place and its
// expanded one, on both pages (magicMove, index.html; phoneMagicMove, m.html), is
// moved the way a card's picture opens (openCardPicture): laid out once, at the
// larger of its two places, and drawn on every frame of the way out of that one
// layout by the compositor alone. its outline is a clip cut out of it, its corners
// rounded as they are drawn, moved with its top left corner (a translate) along
// the path from the rectangle it was drawn in to the one it lands in; its bar and
// the bar's buttons are moved to where they stand on the way, its picture is moved
// and scaled from where it was drawn to where it lands, and its save button rides
// on the picture's top right corner. each is eased between its two ends on the
// same time and curve, and each a straight blend of them, so all of them stay on
// the one rectangle's path on every frame. nothing is laid out or painted again on
// the way, so the browser draws every frame itself, on the clock the shade fades
// on: the box's own left, top, width and height, eased on the page's thread, laid
// it out and painted it again at every size, and where a frame of that took longer
// than the screen's the box stood still for three or four of them at a time while
// the shade went on fading. the clip is its inside, so the larger layout's
// own edge line is cut away with the rest of it, and its outline, the edge line
// and the shadow it wears where it stands, is drawn round that inside on every
// frame by its cast (boxLook): a plain copy of it under the box, cut and moved as
// the box is, round which a filter draws that outline. the box cannot draw it
// itself: a filter runs before a clip on the same element, so the box would cut
// its own outline away (the ticket's fold, card-tokens.css, meets the same rule)
const boxPx = (v) => Math.round(v * 1000) / 1000 + "px";
// a picture's rectangle on the screen as it is drawn: its element's box with the
// picture fitted in it as its object-fit has it (contain, or scale-down, centred),
// any transform on it (a zoom, a glide on its way) counted in. null for one not drawn
function boxPictureRect(img) {
  const r = img.getBoundingClientRect(), W = img.offsetWidth, H = img.offsetHeight, w = img.naturalWidth, h = img.naturalHeight;
  if (!W || !H || !w || !h) return null;
  const fit = getComputedStyle(img).objectFit, q = r.width / W;
  const s = fit === "scale-down" ? Math.min(W / w, H / h, 1) : fit === "contain" ? Math.min(W / w, H / h) : 0;
  return s ? { x: r.left + (W - w * s) / 2 * q, y: r.top + (H - h * s) / 2 * q, w: w * s * q, h: h * s * q }
    : { x: r.left, y: r.top, w: r.width, h: r.height };
}
// how far in from each edge a box on its way is cut, and its corners' radius, in its
// own pixels, read off its clip as it is drawn now; null for a box with none
function boxCut(box){
  const m = /^inset\((.*)\)$/.exec(getComputedStyle(box).clipPath);
  if (!m) return null;
  const [edges, round = "0"] = m[1].split(" round ");
  const [t, r = t, b = t, l = r] = edges.trim().split(/\s+/).map(parseFloat);
  return { t, r, b, l, round: parseFloat(round) || 0 };
}
// the scale a box is drawn at (the board's stage): its rectangle on the screen against
// its width as it is laid out (every box on both pages is sized by its border box)
function boxScale(box, r){
  return r.width / (parseFloat(getComputedStyle(box).width) || box.offsetWidth) || 1;
}
// a box's outline as it is drawn standing still, as the filter its cast wears
// (boxGlide): its edge line, as wide as it is drawn (its border's width snapped to
// the screen's pixels, as the page reads it), as four drop shadows of its colour
// moved out by that width each way, which together ring the shape they are cast
// from; then its shadows, the last first, each a drop shadow whose blur is half the
// box shadow's (a filter's blur is the spread of the blur a box-shadow asks for, as
// the line's shadow has it, index.html). cast from a shape cut to the box's inside,
// it is the outline the box draws round that inside, to the pixel. none for a box
// with neither (the phone's, on the whole screen)
function boxLook(cs){
  const e = parseFloat(cs.borderTopWidth) || 0;
  const ring = e ? [[e, 0], [-e, 0], [0, e], [0, -e]].map(([x, y]) => "drop-shadow(" + cs.borderTopColor + " " + x + "px " + y + "px 0px)") : [];
  const shadows = cs.boxShadow === "none" ? [] : cs.boxShadow.split(/,(?![^(]*\))/).flatMap(layer => {
    const m = /^\s*(.*?)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px(?:\s+-?[\d.]+px)?\s*$/.exec(layer);
    return m ? ["drop-shadow(" + m[1] + " " + m[2] + "px " + m[3] + "px " + parseFloat(m[4]) / 2 + "px)"] : [];
  });
  return [...ring, ...shadows.reverse()].join(" ") || "none";
}
// where a box and its parts are drawn now, however far a glide has got: its inside
// (the box within its edge line, or on its way its clip) and that inside's corner
// radius, its outline (boxLook, or on its way its cast's) and how strongly that is
// drawn, its strength, where each of its moving parts stands, and where its picture is
// drawn
function boxSeen(box, parts) {
  const r = box.getBoundingClientRect(), k = boxScale(box, r), cs = getComputedStyle(box), px = (v) => parseFloat(v) || 0;
  const cut = boxCut(box), cast = cut && parts.cast ? getComputedStyle(parts.cast) : null, casting = !!cast && cast.filter !== "none";
  const c = cut || { t: px(cs.borderTopWidth), r: px(cs.borderRightWidth), b: px(cs.borderBottomWidth), l: px(cs.borderLeftWidth),
    round: Math.max(0, px(cs.borderTopLeftRadius) - px(cs.borderTopWidth)) };
  const look = casting ? cast.filter : boxLook(cs);
  const seen = { box: { x: r.left + c.l * k, y: r.top + c.t * k, w: r.width - (c.l + c.r) * k, h: r.height - (c.t + c.b) * k },
    round: c.round, look, outline: look === "none" ? 0 : casting ? px(cast.opacity) : 1, opacity: cs.opacity, parts: new Map(),
    picture: parts.picture && boxPictureRect(parts.picture) };
  for (const el of parts.moves){
    const p = el.getBoundingClientRect();
    seen.parts.set(el, { x: p.left, y: p.top, w: p.width, h: p.height });
  }
  return seen;
}
// a box as it will stand where it is laid out now (boxSeen), its own fades (its
// shadow's, as it is held or let go) finished first: on its way its cast draws its
// outline, and the box lands wearing what they would have reached
function boxLanded(box, parts){
  for (const a of box.getAnimations()) if (a instanceof CSSTransition) a.finish();
  return boxSeen(box, parts);
}
// whether a box glides (boxGlide): it shows a picture alone, drawn
function boxGlides(parts){
  return !!parts.picture && !!parts.picture.naturalWidth;
}
// the box glided from where it was drawn (from) to where it lands (to, or, with none,
// the place it is laid out at now, where it then simply stands), on the layout it has
// now with nothing moving it, on the time and curve given: its animations, the box's
// first, each held at its last frame until the page lets them go as the box lands.
// its cast (parts.cast) is laid over the box's place and its copy given the box's
// own moves, and the cast wears one outline the whole way, the one the box lands
// with, so nothing changes as it lands, or where it lands with none (the phone's,
// on the whole screen) the one it set off with: a filter that draws shadows is
// eased on the page's thread alone, so the outline is set, not eased. an end with
// none has the cast fade out to it or in from it instead (its strength, which the
// compositor eases). the page takes the outline off as the box lands
function boxGlide(box, parts, from, to, time){
  const laid = boxLanded(box, parts), end = to || laid, r = box.getBoundingClientRect(), k = boxScale(box, r);
  const cs = getComputedStyle(box), bt = parseFloat(cs.borderTopWidth) || 0, bl = parseFloat(cs.borderLeftWidth) || 0;
  const img = parts.picture, at = laid.picture, el = img && at ? img.getBoundingClientRect() : null, d = (v) => boxPx(v / k);
  // a part's place against what it moves with: the bar's buttons with the bar, the bar with the box
  const holder = (part) => parts.moves.find(m => m !== part && m.contains(part)) || box;
  const place = (s, part) => {
    const p = s.parts.get(part), h = holder(part), q = h === box ? s.box : s.parts.get(h);
    return p && q ? { x: p.x - q.x, y: p.y - q.y } : null;
  };
  // the picture as a state draws it: one not shown alone then (a lone picture in a
  // box's words, shown alone as the box expands) fitted in that state's body as it
  // is fitted in the body it is laid out in
  const pictureIn = (s) => {
    if (s.picture || !img || !at) return s.picture;
    const b = img.parentElement.getBoundingClientRect();
    const room = { x: s.box.x + b.left - laid.box.x, y: s.box.y + b.top - laid.box.y,
      w: s.box.w - laid.box.w + b.width, h: s.box.h - laid.box.h + b.height };
    const f = Math.min(room.w / img.naturalWidth, room.h / img.naturalHeight);
    return { x: room.x + (room.w - img.naturalWidth * f) / 2, y: room.y + (room.h - img.naturalHeight * f) / 2,
      w: img.naturalWidth * f, h: img.naturalHeight * f };
  };
  // the box moved so its inside's top left corner is the state's, and cut to that
  // inside: in from its own edge line at the top and left, and in from its far edges
  // as far as its inside there reaches short of them. its corners are never quite
  // square: a clip rounded at one end and square at the other is two shapes to the
  // browser, which then cuts every frame on the page's thread (the phone's box, to the
  // whole screen), so a square corner is rounded by a hundredth of a pixel
  const frame = (s) => {
    const shift = { x: s.box.x - laid.box.x, y: s.box.y - laid.box.y };
    const keys = new Map([[box, { transform: "translate(" + d(shift.x) + ", " + d(shift.y) + ")",
      clipPath: "inset(" + boxPx(bt) + " " + d(r.right - laid.box.x - s.box.w) + " " + d(r.bottom - laid.box.y - s.box.h) + " " +
        boxPx(bl) + " round " + boxPx(Math.max(s.round, 0.01)) + ")" }]]);
    for (const part of parts.moves){
      const p = place(s, part), q = place(laid, part);
      const v = p && q ? { x: p.x - q.x, y: p.y - q.y } : { x: 0, y: 0 };
      keys.set(part, { transform: "translate(" + d(v.x) + ", " + d(v.y) + ")" });
    }
    const pic = pictureIn(s);
    if (img && at && el && pic){
      const f = pic.w / at.w;
      keys.set(img, { transform: "translate(" + d(pic.x - el.left - shift.x - f * (at.x - el.left)) + ", " +
        d(pic.y - el.top - shift.y - f * (at.y - el.top)) + ") scale(" + f + ")" });
      for (const ride of parts.rides) keys.set(ride, { transform: "translate(" + d(pic.x + pic.w - at.x - at.w - shift.x) + ", " +
        d(pic.y - at.y - shift.y) + ")" });
    }
    return keys;
  };
  // its strength from what it was drawn at to its own where it lands (end): both
  // ends are given, so the compositor can run it (a missing end is the page's to
  // work out, on its own thread)
  // a part that stays where it is laid out the whole way (the board's bar, at the
  // box's top left corner) is not moved at all
  const a = frame(from), b = frame(end), held = { ...time, fill: "forwards" }, still = "translate(0px, 0px)";
  const ends = [{ ...a.get(box), opacity: from.opacity }, { ...b.get(box), opacity: end.opacity }];
  const moves = [...a.keys()].filter(part => part === box || a.get(part).transform !== still || b.get(part).transform !== still)
    .map(part => part.animate(part === box ? ends : [a.get(part), b.get(part)], held));
  const cast = parts.cast, copy = cast && cast.firstElementChild instanceof HTMLElement ? cast.firstElementChild : null;
  if (cast && copy){
    const c = cast.getBoundingClientRect();
    Object.assign(copy.style, { left: d(r.left - c.left), top: d(r.top - c.top), width: d(r.width), height: d(r.height) });
    cast.style.filter = end.look !== "none" ? end.look : from.look;
    moves.push(copy.animate(ends, held));
    if (from.outline !== end.outline) moves.push(cast.animate([{ opacity: from.outline }, { opacity: end.outline }], held));
  }
  return moves;
}
const cardPictureZoomed = z => z.at.w > z.to.w + 0.5;
// the copy at r, kept in the room: across and down, a picture smaller than the
// room stands centred in it, and a larger one never brings an edge in past the
// room's
function cardPictureHeld(z, r){
  const box = cardPictureBox(z.layer);
  const axis = (p, size, start, room) => size <= room ? start + (room - size) / 2
    : Math.min(start, Math.max(start + room - size, p));
  return { x: axis(r.x, r.w, box.x, box.w), y: axis(r.y, r.h, box.y, box.h), w: r.w, h: r.h };
}
// the motion of the moment run out at once, so a gesture starts from where the
// copy stands, and the cut let go, so the copy is cut nowhere
function cardPictureSettle(z){
  if (!z.grow) return;
  z.grow.finish(); z.grow.cancel(); z.grow = null;
  for (const slide of z.slides || []) slide.cancel();
  z.slides = null;
  z.dim.finish();
}
// the copy at r, there at once or, with `glide`, carried there from where it was
function cardPictureMove(z, r, glide){
  const was = z.at;
  z.at = cardPictureHeld(z, r);
  cardPicturePlace(z.big, z.at);
  if (!glide) return;
  const win = z.layer.ownerDocument.defaultView;
  z.grow = z.big.animate([{ transform: cardPictureOver(was, z.at) }, { transform: "none" }],
    { duration: cardPictureStill(win) ? 0 : CARD_PICTURE_MS, easing: CARD_PICTURE_EASE });
}
// zoomed to s times its fitted size, the picture's point under (x, y) kept there
function cardPictureZoom(z, s, x, y, glide){
  const w = z.to.w * Math.min(CARD_PICTURE_ZOOM_MOST, Math.max(1, s)), k = w / z.at.w;
  cardPictureMove(z, { x: x - (x - z.at.x) * k, y: y - (y - z.at.y) * k, w, h: z.to.h * w / z.to.w }, glide);
}
// a tap or a click on the open picture. the second of two close together takes
// it from fitted to twice its size at that point, or back from any zoom; a lone
// one at its fitted size puts it back once the moment for a second has passed,
// and a lone one while it is zoomed does nothing
function cardPictureTap(z, x, y){
  const prior = z.tapped;
  z.tapped = null;
  if (prior && Date.now() - prior.t < CARD_PICTURE_DOUBLE_MS &&
      Math.hypot(x - prior.x, y - prior.y) < CARD_PICTURE_DOUBLE_SLOP){
    clearTimeout(prior.timer);
    cardPictureSettle(z);
    if (cardPictureZoomed(z)) cardPictureMove(z, z.to, true);
    else cardPictureZoom(z, CARD_PICTURE_ZOOM_TAP, x, y, true);
    return;
  }
  const tapped = z.tapped = { t: Date.now(), x, y, timer: null };
  if (!cardPictureZoomed(z)) tapped.timer = setTimeout(() => {
    if (z.tapped === tapped) z.tapped = null;
    closeCardPicture();
  }, CARD_PICTURE_DOUBLE_MS);
}

// the layer, built the first time a picture is opened and kept afterwards. no
// press on it reaches the board under it: not a tap that would pick or swipe a
// card, not a scroll, not a menu. it reads them itself: touches for the
// fingers, the mouse's drag and click, and the wheel
function cardPictureLayer(doc){
  let layer = doc.getElementById("picfull");
  if (layer) return layer;
  layer = doc.createElement("div");
  layer.id = "picfull";
  const veil = doc.createElement("div");
  veil.className = "picfull-veil";
  const room = doc.createElement("div");
  room.className = "picfull-room";
  layer.append(veil, room);
  const on = (type, fn) => layer.addEventListener(type, e => {
    e.stopPropagation();
    if (type !== "pointerdown" && type !== "mousedown") e.preventDefault();
    const z = cardPictureShown;
    if (z && !z.closing) fn(e, z);
  }, { passive: false });
  const points = e => [...e.touches].map(t => ({ x: t.clientX, y: t.clientY }));
  const middle = p => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
  // the fingers: two pinch about their middle, which carries the picture with
  // it; one moves a zoomed picture, and one put down and lifted without moving,
  // with no second joining it, is a tap. the touches are cancelled, so no click
  // follows them and a tap counts once
  on("touchstart", (e, z) => {
    cardPictureSettle(z);
    const p = points(e);
    if (p.length >= 2)
      z.touch = { pinch: true, spread: Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) || 1, mid: middle(p), from: z.at };
    else if (p.length === 1)
      z.touch = { pinch: false, start: p[0], last: p[0], tap: !z.touch };
  });
  on("touchmove", (e, z) => {
    const p = points(e), g = z.touch;
    if (!g) return;
    if (g.pinch && p.length >= 2){
      const mid = middle(p);
      const s = g.from.w / z.to.w * Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) / g.spread;
      const w = z.to.w * Math.min(CARD_PICTURE_ZOOM_MOST, Math.max(1, s)), k = w / g.from.w;
      cardPictureMove(z, { x: mid.x - (g.mid.x - g.from.x) * k, y: mid.y - (g.mid.y - g.from.y) * k, w, h: z.to.h * w / z.to.w });
    } else if (!g.pinch && p.length === 1){
      if (Math.hypot(p[0].x - g.start.x, p[0].y - g.start.y) > CARD_PICTURE_SLOP) g.tap = false;
      if (!g.tap && cardPictureZoomed(z)) cardPictureMove(z, { ...z.at, x: z.at.x + p[0].x - g.last.x, y: z.at.y + p[0].y - g.last.y });
      g.last = p[0];
    }
  });
  const lift = (e, z) => {
    const p = points(e), g = z.touch;
    // the finger left of two goes on moving the picture from where it is
    if (p.length === 1){ z.touch = { pinch: false, start: p[0], last: p[0], tap: false }; return; }
    if (p.length) return;
    z.touch = null;
    if (g && !g.pinch && g.tap && e.type === "touchend") cardPictureTap(z, g.last.x, g.last.y);
  };
  on("touchend", lift);
  on("touchcancel", lift);
  // the mouse: held down and dragged it moves a zoomed picture, and the click
  // that ends a drag is not a click on it
  on("pointerdown", (e, z) => {
    if (e.pointerType !== "mouse" || e.button) return;
    cardPictureSettle(z);
    z.drag = { start: { x: e.clientX, y: e.clientY }, last: { x: e.clientX, y: e.clientY }, moved: false };
  });
  on("pointermove", (e, z) => {
    const d = z.drag;
    if (!d || e.pointerType !== "mouse") return;
    if (!(e.buttons & 1)){ z.drag = null; return; }
    if (Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) > CARD_PICTURE_SLOP) d.moved = true;
    if (d.moved && cardPictureZoomed(z)) cardPictureMove(z, { ...z.at, x: z.at.x + e.clientX - d.last.x, y: z.at.y + e.clientY - d.last.y });
    d.last = { x: e.clientX, y: e.clientY };
  });
  on("click", (e, z) => {
    const dragged = z.drag?.moved;
    z.drag = null;
    if (!dragged) cardPictureTap(z, e.clientX, e.clientY);
  });
  // the wheel: with ctrlKey it is a trackpad pinch (or control and the wheel)
  // and zooms about the pointer; without, it moves a zoomed picture as a page
  // would scroll
  on("wheel", (e, z) => {
    cardPictureSettle(z);
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? doc.defaultView.innerHeight : 1;
    if (e.ctrlKey){
      const d = Math.max(-CARD_PICTURE_WHEEL_MOST, Math.min(CARD_PICTURE_WHEEL_MOST, e.deltaY * unit));
      cardPictureZoom(z, z.at.w / z.to.w * Math.exp(-d * CARD_PICTURE_WHEEL_ZOOM), e.clientX, e.clientY);
    } else if (cardPictureZoomed(z))
      cardPictureMove(z, { ...z.at, x: z.at.x - e.deltaX * unit, y: z.at.y - e.deltaY * unit });
  });
  for (const type of ["mousedown", "contextmenu"]) on(type, () => {});
  doc.body.appendChild(layer);
  return layer;
}

// the phone's magic box stands expanded in the browser's top layer, over
// everything else on the page (m.html, phoneMagicBig). a layer opened from
// inside it, a link's menu, goes up there too, over it, and comes down again
// as it shuts. from anywhere else, and on the Mac, whose box is never there,
// nothing changes
function cardTopLayer(layer, from){
  const box = from?.closest?.(".magicbox.big");
  if (!box || typeof layer.showPopover !== "function") return;
  let up = false;
  try { up = box.matches(":popover-open"); } catch (e) {}
  if (!up) return;
  layer.setAttribute("popover", "manual");
  layer.showPopover();
}
function cardTopLayerOff(layer){
  if (!layer.hasAttribute("popover")) return;
  try { layer.hidePopover(); } catch (e) {}
  layer.removeAttribute("popover");
}

// back is what had focus before the press that opened it, given back on close.
// answers false for a picture that has not drawn, which has nothing to show
function openCardPicture(img, back){
  if (cardPictureShown || !img.complete || !img.naturalWidth) return false;
  const doc = img.ownerDocument, win = doc.defaultView;
  const layer = cardPictureLayer(doc), veil = layer.querySelector(".picfull-veil");
  const big = doc.createElement("img");
  big.className = "picfull-img";
  big.src = img.currentSrc || img.src; big.alt = img.alt; big.draggable = false;
  big.style.borderRadius = win.getComputedStyle(img).borderRadius;
  const from = cardPictureRect(img), seen = from && cardPictureSeen(img);
  const cut = cardPictureCut(doc);
  cut[1].appendChild(big);
  layer.appendChild(cut[0]);
  layer.classList.add("on");
  cardTopLayer(layer, img);
  const to = cardPictureFit(img.naturalWidth, img.naturalHeight, cardPictureBox(layer));
  cardPicturePlace(big, to);
  img.classList.add("picfull-from");
  const z = cardPictureShown = { img, big, layer, veil, cut, to, at: to, back, closing: false,
    touch: null, drag: null, tapped: null };
  // it stands at full size now; the transforms carry it back over the card's
  // picture, cut to the part of it the card shows, and let go, which is what
  // lands it exactly. on the way the cut opens out to the copy's own edges,
  // which it meets as it lands. a picture the card shows none of is not cut
  const frame = cardPictureFrame(layer);
  const ends = [cardPictureCutAt(from || to, seen || frame, frame, to), cardPictureCutAt(to, seen ? to : frame, frame, to)];
  const timing = { duration: cardPictureStill(win) ? 0 : CARD_PICTURE_MS, easing: CARD_PICTURE_EASE, fill: "both" };
  cardPictureSlide(z, ends, timing);
  z.grow = z.opening = big.animate(ends.map(end => ({ transform: end[2] })), timing);
  z.dim = veil.animate([{ opacity: 0 }, { opacity: CARD_PICTURE_VEIL }], timing);
  win.addEventListener("resize", refitCardPicture);
  return true;
}
// a window resized or a phone turned while it is open: it takes the new screen,
// at its fitted size
function refitCardPicture(){
  const z = cardPictureShown;
  if (!z || z.closing) return;
  cardPictureSettle(z);
  z.at = z.to = cardPictureFit(z.img.naturalWidth, z.img.naturalHeight, cardPictureBox(z.layer));
  cardPicturePlace(z.big, z.to);
}
function closeCardPicture(){
  const z = cardPictureShown;
  if (!z || z.closing) return;
  z.closing = true;
  clearTimeout(z.tapped?.timer);
  const doc = z.layer.ownerDocument, win = doc.defaultView;
  win.removeEventListener("resize", refitCardPicture);
  // focus goes back with the press or the key that closes, which is what lets a
  // phone bring its keyboard back with it
  if (z.back && z.back !== doc.body && z.back.isConnected && doc.activeElement !== z.back)
    z.back.focus({ preventScroll: true });
  // home is where the card's picture stands now, so a card that moved under the
  // copy is still met exactly, and the copy is cut down to the part of it the
  // card shows on the way, so it never covers what the card draws over the
  // rest. a picture the card has drawn again since, or keeps out of sight, has
  // no place to come to, and the copy only fades where it is
  const home = cardPictureRect(z.img), seen = home && cardPictureSeen(z.img);
  // the copy and its cut where the screen shows them now, read above the
  // cancels, which drop them to where the sheet places them. caught halfway out
  // it turns round from where it is, and takes only the time it has spent
  // getting there. the cut sets off from no larger than the copy, so its edge is
  // the copy's edge all the way back
  const frame = cardPictureFrame(z.layer);
  const shown = z.big.getBoundingClientRect(), tl = z.cut[0].getBoundingClientRect(), br = z.cut[1].getBoundingClientRect();
  const pic = { x: shown.left, y: shown.top, w: shown.width, h: shown.height };
  const cut = cardPictureMeet({ x: tl.left, y: tl.top, w: br.right - tl.left, h: br.bottom - tl.top }, frame);
  const start = cardPictureCutAt(pic, cut && cardPictureMeet(cut, pic) || frame, frame, z.at);
  const opacity = win.getComputedStyle(z.big).opacity;
  const dim = win.getComputedStyle(z.veil).opacity;
  const part = cardPictureTurn(z.grow === z.opening ? z.grow : null);
  const still = cardPictureStill(win);
  const timing = { duration: still ? 0 : CARD_PICTURE_MS * part, easing: CARD_PICTURE_EASE, fill: "both" };
  z.grow?.cancel(); z.dim.cancel();
  for (const slide of z.slides || []) slide.cancel();
  const end = seen ? cardPictureCutAt(home, seen, frame, z.at) : start;
  cardPictureSlide(z, [start, end], timing);
  z.grow = z.big.animate([{ transform: start[2], opacity }, { transform: end[2], opacity: seen ? 1 : 0 }], timing);
  z.dim = z.veil.animate([{ opacity: dim }, { opacity: 0 }], timing);
  const done = () => {
    z.cut[0].remove(); z.dim.cancel();
    z.img.classList.remove("picfull-from");
    z.layer.classList.remove("on");
    cardTopLayerOff(z.layer);
    cardPictureShown = null;
  };
  // landed, the card's own picture is shown under the copy, which fades off it,
  // so the fades the card wears where it cuts the picture come in softly
  z.grow.onfinish = () => {
    if (!seen) return done();
    z.img.classList.remove("picfull-from");
    z.grow = z.big.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 0 : CARD_PICTURE_SETTLE_MS, fill: "both" });
    z.grow.onfinish = done;
  };
}

// ---- the card pages' keyboard commands ------------------------------------------
// Recognition is shared; listeners, state guards, cancellation and effects stay
// with each page. The order is part of the contract because some modifier
// predicates deliberately overlap or ignore extra modifiers.
const CARD_SHORTCUT_DEFINITIONS = [
  {
    action: "diagnostic", mini: false,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && !e.defaultPrevented &&
      (e.key === "m" || e.key === "M") ? true : null,
  },
  {
    action: "navigate", mini: true,
    match: e => e.ctrlKey && !e.metaKey && e.shiftKey &&
      (e.key === "ArrowLeft" || e.key === "ArrowRight")
      ? (e.key === "ArrowLeft" ? -1 : 1) : null,
  },
  {
    action: "plainNavigate", mini: true,
    match: e => !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey &&
      (e.key === "ArrowLeft" || e.key === "ArrowRight")
      ? (e.key === "ArrowLeft" ? -1 : 1) : null,
  },
  // up and down walk the open card list; a page with no such list leaves them alone
  {
    action: "drawerWalk", mini: false,
    match: e => !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && !e.isComposing &&
      (e.key === "ArrowUp" || e.key === "ArrowDown")
      ? (e.key === "ArrowUp" ? -1 : 1) : null,
  },
  // control+shift+comma matches the physical key: e.key reads "<" on a US layout but "," on iOS.
  // the settings drawer has no key
  {
    action: "cardsDrawer", mini: false,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && e.code === "Comma" ? true : null,
  },
  // control+shift+period, the key beside it, is the phone's card's magic box,
  // brought down in the same drawer from the other side; read off the physical
  // key for the same reason (">" on a US layout)
  {
    action: "boxDrawer", mini: false,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && e.code === "Period" ? true : null,
  },
  {
    action: "history", mini: false,
    match: e => e.ctrlKey && !e.metaKey && e.shiftKey &&
      (e.key === "ArrowUp" || e.key === "ArrowDown")
      ? (e.key === "ArrowUp" ? 1 : -1) : null,
  },
  // control+option+up and down step between the card's title, its response and
  // its typing box, the order they stand in (cardPlace): up is -1, down 1. no
  // text, editor or browser here gives the chord a meaning; Apple's screen
  // reader takes it while it is on. a held key's repeats are recognized so the
  // page can keep them from the browser
  {
    action: "place", mini: false,
    match: e => e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && !e.isComposing &&
      (e.key === "ArrowUp" || e.key === "ArrowDown")
      ? (e.key === "ArrowUp" ? -1 : 1) : null,
  },
  // control+option+right puts the person into the card's magic box, as a click
  // in it does, and control+option+left puts them back where they were on the
  // card: left is -1, right 1. the same chord pair as the one above, so the
  // same reasoning: no text, editor or browser here gives it a meaning, and
  // Apple's screen reader takes it while it is on
  {
    action: "magicJump", mini: false,
    match: e => e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && !e.isComposing &&
      (e.key === "ArrowLeft" || e.key === "ArrowRight")
      ? (e.key === "ArrowLeft" ? -1 : 1) : null,
  },
  // command+z and control+z are the editor's undo and nothing of ours. The card
  // pages had a return-to-the-previous-card on that chord until 20260910; it
  // took the key away from the text being typed, so it is gone with no
  // replacement chord.
  {
    action: "create", mini: true,
    match: e => cardCreateShortcut(e) ? true : null,
  },
  {
    action: "tab", mini: false,
    match: e => e.metaKey && /^[1-9]$/.test(e.key) ? +e.key - 1 : null,
  },
  // command+0 opens the home page, as the house does, just before command+1 to
  // 9 pick the projects. the physical key (Digit0) so any layout has it; no
  // control, option or shift. like the other command keys it works from a typing
  // box too. chrome's own command+0, reset zoom, is blocked on the board
  // (chromeShortcutBlocked in index.html), so the key is free to take
  {
    action: "home", mini: false,
    match: e => e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.isComposing &&
      e.code === "Digit0" ? true : null,
  },
  // command+shift+comma steps back through the cards this window has shown and
  // command+shift+period steps forward (cardTrailBack, cardTrailForward): the
  // arrows' < and >, read by the physical key since shift changes the character.
  // no control or option; like the other command keys it works from a typing
  // box too. back is -1, forward 1
  {
    action: "cardTrail", mini: false,
    match: e => e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && !e.isComposing &&
      (e.code === "Comma" || e.code === "Period")
      ? (e.code === "Comma" ? -1 : 1) : null,
  },
  // an Escape an input method takes is its own (imeKey)
  {
    action: "escape", mini: false,
    match: e => e.key === "Escape" && !imeKey(e) ? true : null,
  },
  // Enter alone selects the card on screen and puts the caret in its
  // composer. only the desktop board answers it, and only where nothing is
  // being typed; the composers take their own Enter before it gets here
  {
    action: "enter", mini: false,
    match: e => e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey &&
      !e.repeat && !e.isComposing && !e.defaultPrevented ? true : null,
  },
  // control+u unfolds the selected card's ticket while it wears the
  // ready-to-test fold, as a click on the folded corner does. nothing on this
  // mac, in chrome or in either shape of the composer answers control+u, so,
  // like control+s, it works from the card's own composer as well as anywhere
  // nothing is being typed
  {
    action: "unfold", mini: false,
    match: e => e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && !e.defaultPrevented &&
      (e.key === "u" || e.key === "U") ? true : null,
  },
  // control+shift+enter moves to the card that most recently started waiting on
  // the reader, as the second Enter of a double Enter does. a composer sends what it holds and
  // takes the key itself, so only a press nothing else answered gets here. a
  // held key's repeats are recognized so the page can keep them from the browser
  {
    action: "advance", mini: false,
    match: e => controlShiftEnter(e) && !e.isComposing && !e.defaultPrevented ? true : null,
  },
  // control+r jumps to a random card in the list whose ticket is neither green
  // nor grey
  {
    action: "random", mini: false,
    match: e => e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey &&
      !e.isComposing && !e.defaultPrevented &&
      (e.key === "r" || e.key === "R") ? true : null,
  },
  // control+shift+[, ] and \ move the selected card to Doing, Deferred and
  // Done, typing or not. macOS text boxes give these chords no meaning and the
  // composer's editor is told to leave them to the page (PAGE_CHORDS in
  // compose-format.js), which cancels them on the way, so an event already
  // cancelled still counts here
  {
    action: "sectionChord", mini: true,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing ? sectionChordOf(e) : null,
  },
  // the same three keys alone do the same, but only while nothing is being
  // typed, which each page checks against where the key landed
  {
    action: "sectionKey", mini: true,
    match: e => !e.ctrlKey && !e.metaKey && !e.repeat && !e.isComposing &&
      !e.defaultPrevented ? sectionKeyOf(e) : null,
  },
  // control+shift+' and ; step the ticket list to its next or previous
  // section: the phone's card list while it is out, the board's list while it
  // is on the page. Like the comma key they match the physical key, since what
  // the key types changes with the layout and the shift
  {
    action: "drawerSection", mini: false,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing ? DRAWER_SECTION_STEPS.get(e.code) || null : null,
  },
  // control+shift+w and control+shift+s open or cut back the card's top and
  // bottom message bubbles, as a press on the bubble's arrow does (answeredKey).
  // like control+s they are read off the letter the key types. no text box or
  // editor here gives either chord a meaning, so they work from the card's
  // composer too. they stand after the chords read off a physical key, so a
  // layout whose ; or ' key types an s or a w keeps that key for those
  {
    action: "bubble", mini: false,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && !e.defaultPrevented
      ? (e.key === "w" || e.key === "W" ? "answered" : e.key === "s" || e.key === "S" ? "sent" : null) : null,
  },
  // control+shift+p pins the card on screen, or unpins it when it is pinned, as
  // a press on its ticket's pin does (togglePin), typing or not, from where the
  // section chords may come from (sectionChordSource). the same chord in a text
  // box is the Mac's own, which extends the selection up a line; the card's
  // own boxes give it up, and every other field keeps it. read off the letter
  // the key types, as control+shift+w is, or off the physical key where the
  // layout types something else. the composer's editor is told to leave it to
  // the page (PAGE_CHORDS in compose-format.js), which cancels it on the way,
  // so an event already cancelled still counts here, as it does for the
  // section chords
  {
    action: "pin", mini: true,
    match: e => e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey &&
      !e.repeat && !e.isComposing && cardCommandKey(e) === "p" ? true : null,
  },
  // control+s scrolls the selected card's response while held: down, or up
  // when a tap is followed at once by a hold. A held key's repeats are
  // recognized too, so the page can keep them from the editor and the browser,
  // and responseScrollKey never counts them as presses
  {
    action: "responseScroll", mini: false,
    match: e => responseScrollChord(e) && !e.defaultPrevented ? true : null,
  },
];

// Pure recognition over key/modifier fields. The finite mini scope sees only
// the two command families the existing mini capture listener owns.
function cardShortcut(event, scope = "card"){
  if (scope !== "card" && scope !== "mini") return null;
  for (const definition of CARD_SHORTCUT_DEFINITIONS){
    if (scope === "mini" && !definition.mini) continue;
    const value = definition.match(event);
    if (value !== null) return { action: definition.action, value };
  }
  return null;
}

// True means a callable page action was invoked. Dispatch does not cancel the
// event, stop propagation, schedule work, or imply that an async action ended.
function dispatchCardShortcut(event, actions, scope = "card"){
  const shortcut = cardShortcut(event, scope);
  const action = shortcut && actions && actions[shortcut.action];
  if (typeof action !== "function") return false;
  action(event, shortcut);
  return true;
}

// Plain arrows belong to the caret anywhere inside an editor, including a
// decorated contenteditable whose key target is one of its descendants.
function cardShortcutEditing(target){
  return !!target && typeof target.closest === "function" &&
    !!target.closest("textarea, input, [contenteditable], [role='textbox'], .cm-editor");
}

// A key held with Command or Control is a command of the page's, never typing,
// so a box being typed in lets it go on to the page and keeps the rest: letters,
// the arrows, Backspace and the like. Enter, Escape and Tab stay the box's own
// whatever is held with them
function pageChord(e){
  return (e.metaKey || e.ctrlKey) && e.key !== "Enter" && e.key !== "Escape" && e.key !== "Tab";
}

// control and shift and enter and nothing else: command sends as plain Enter
// does, and option does nothing of the page's
function controlShiftEnter(e){
  return e.key === "Enter" && e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey;
}

// control and enter alone is not the page's: on an iPhone with a keyboard the
// system opens its copy menu on it and the page never hears the Enter, so the
// move is on control+shift+enter and this key goes to the system untouched
function bareControlEnter(e){
  return e.key === "Enter" && e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey;
}

// a key an input method takes: its Enter confirms the words it was building and
// sends nothing, and its Escape lets them go and leaves the caret where it is.
// WebKit ends the composition before that key arrives, so it comes with
// isComposing false and only its keyCode, 229, says so. the formatter's own
// Enter rule reads the same two (compose-format.js)
function imeKey(e){
  return e.isComposing || e.keyCode === 229;
}

// ---- a new card left empty goes ------------------------------------------------
// a card the reader makes by hand (the plus, the new card key, a new box) and then
// leaves with no title typed and nothing in its box is asked to be removed: the
// board deletes it for good, not to the Bin, since it holds nothing (POST /discard),
// and only if the board itself marked the card as made by a page
// the page keeps the cards it made this way, and whether the reader named them,
// until each is left. leaving is moving to another card, a tab or the home page,
// making another card, or the page going away; it is judged at that moment and not
// on a clock. a card an agent made (POST /create) is never in the page's record, and
// the board refuses anything that has a message, a reminder or a typed name on it
const handMade = new Map();   // card id -> the reader typed its title
function handMadeNote(id){ if (!handMade.has(String(id))) handMade.set(String(id), false); }
function handMadeTyped(id){ if (handMade.has(String(id))) handMade.set(String(id), true); }
// whether the page's row for the card holds anything the reader typed: a name being
// typed, words or a file in the box, a kept draft, a send the board has not confirmed
function handMadeHolds(id){
  if (draftOf(id)) return true;
  const el = typeof els === "object" && els ? els[id] : null;
  if (!el) return false;
  if (el.titleEl && el.titleEl.isContentEditable && cardTitled(el)) return true;
  if (el.ta && String(el.ta.value).trim()) return true;
  return (el.trayItems || []).length > 0 || (el.sentItems || []).length > 0 || (el.sentHeld || []).length > 0;
}
// the reader has moved on. shown lists the cards still on screen, which are not left;
// more is the page's own test for what handMadeHolds cannot see. every other card of the
// record is judged once and let go: it stays when named or typed in, else it is asked
// for. a card that could not be asked for goes back in the record, to be tried at the
// next leaving. the ask is kept alive, so that one made as the page goes away still
// reaches the board (gone: nothing is drawn or tried again after it)
function handMadeLeave(shown, more, gone){
  if (globalThis.macPhoneInactive) return;
  for (const [id, typed] of [...handMade]){
    if (shown.includes(id)) continue;
    handMade.delete(id);
    if (typed || handMadeHolds(id) || (more && more(id))) continue;
    fetch("/discard?box=" + encodeURIComponent(id), { method: "POST", keepalive: true })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); }).then(() => { if (!gone) poll(); })
      .catch(() => { if (!gone && !handMade.has(id)) handMade.set(id, false); });
  }
}
// what each page says of itself to handMadeMoved: the cards on screen, which are not
// left, and its own test for what handMadeHolds cannot see (the page sets it)
let handMadeView = null;
// the card on screen may have changed, or the page is going away (gone): every card of
// the record is asked about. a page put in the background is not a page going away:
// the reader comes back to the card, and it is judged when they next move off it.
// nothing is read until a card has been made by hand
function handMadeMoved(gone){
  if (!handMade.size || !handMadeView) return;
  handMadeLeave(gone ? [] : handMadeView.shown(), handMadeView.more, gone);
}
// ---- a card made before the board has it -------------------------------------------
// a new card opens on the press. the page draws it from a stand-in record under an id of its own
// (p~ and the operation's id) and tells the board in the background; its ticket wears the ring and
// is faint until the board answers, and the board's own id, title and place then take the stand-in's
// over in the same card, with nothing in it lost. the board never sees a stand-in: a request that
// names one waits until the card is made (standGate), and the id it names is then the board's.
// what the reader does to a card that is not made yet is kept with the page (STAND_KEY), so a
// reload keeps it: the name typed (a name goes up once the card is made), and a Done, a pin or
// another flag pressed on it, which is done to the card once the board has it
const STAND_PREFIX = "p~";
const STAND_KEY = "standkept";
function standId(op){ return STAND_PREFIX + op; }
function isStandIn(id){ return typeof id === "string" && id.startsWith(STAND_PREFIX); }
const standMade = new Map();               // stand-in id -> the board's id, once the board has made the card
// the page that draws the stand-ins says what dropping one means (it leaves the lane of retries), and
// draws the name typed in one on its ticket, and says whether messages typed to the card are still going
// up (a Done pressed early waits for them: the board takes a close of a card with no message as a card never used)
const standHooks = {};
function standKeptAll(){
  try {
    const all = JSON.parse(localStorage.getItem(STAND_KEY) || "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch (e) { return {}; }
}
function standKept(stand){ return standKeptAll()[stand] || {}; }
function standKeep(stand, change){
  const all = standKeptAll();
  const kept = all[stand] || (all[stand] = {});
  change(kept);
  try { localStorage.setItem(STAND_KEY, JSON.stringify(all)); } catch (e) {}
}
// a stand-in's kept words are let go once the card is made or dropped; the stand-ins named stay
function standForget(stand, keep){
  const all = standKeptAll();
  let changed = false;
  for (const key of Object.keys(all)){
    if ((stand === "*" ? !(keep && keep.has(key)) : key === stand)){ delete all[key]; changed = true; }
  }
  if (!changed) return;
  try {
    if (Object.keys(all).length) localStorage.setItem(STAND_KEY, JSON.stringify(all));
    else localStorage.removeItem(STAND_KEY);
  } catch (e) {}
}
// the board's id for a card named by id; a stand-in made by now is the board's card
function standReal(id){ return (isStandIn(id) && standMade.get(id)) || id; }
// a Done, a pin or a flag pressed on a card the board has not made yet is kept and done to the
// card once it is made. true: taken, nothing more is done now
function standHold(id, kind, args){
  if (!isStandIn(id) || standMade.has(id)) return false;
  standKeep(id, kept => {
    const later = (kept.later || []).filter(l => !(l.kind === kind && l.args[0] === args[0]));   // the last press of a kind is what stands
    later.push({ kind, id, args });
    kept.later = later;
  });
  return true;
}
// what these words of a stand-in's route do while the card is not made: nothing the board
// could answer, and nothing lost: the words in the box are kept on the page and go up with
// the card (draftPush), the board holds no draft of a card it has not made (draftPull, asked
// for the card opened), and nobody has read the card
const STAND_QUIET = new Set(["/typing", "/seen", "/draft", "/drafts"]);
const standOk = () => new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } });
function standGate(real){
  return ((input, init) => {
    const url = typeof input === "string" ? input : "";
    const named = /[?&]box=(p(?:~|%7E)[^&]*)/i.exec(url);
    if (!named) return real(input, init);
    const stand = decodeURIComponent(named[1]);
    const made = standMade.get(stand);
    if (made) return real(url.replace(named[1], encodeURIComponent(made)), init);
    const route = url.split("?")[0];
    if (route === "/title"){
      // a made-up name (editTitle) comes with no words and pick=: kept as the name, marked as the
      // board's to give, so it goes up as that once the card is made (standLanded)
      const pick = /[?&]pick=([^&]*)/.exec(url);
      const name = init && typeof init.body === "string" ? init.body : pick ? decodeURIComponent(pick[1]) : "";
      standKeep(stand, kept => { kept.name = name; if (pick) kept.madeUp = true; else delete kept.madeUp; });
      if (name && standHooks.named) standHooks.named(stand, name);   // its ticket shows the name at once
      return Promise.resolve(standOk());
    }
    // a card left empty is dropped on the device: it never reaches the board
    if (route === "/discard"){
      if (standHooks.drop) standHooks.drop(stand);
      return Promise.resolve(standOk());
    }
    if (STAND_QUIET.has(route)) return Promise.resolve(standOk());
    // anything else (a message sent on the Mac) waits for the card and goes under the board's id once
    // it is made (standLanded). one that gives up first, at its own deadline or OP_TRY_MS for one with
    // none, fails as a request does when the board cannot be reached, so whatever sent it keeps it and
    // tries again, and never shows it as done
    return new Promise((resolve, reject) => {
      const signal = init && init.signal;
      const give = () => {
        standWaits.delete(wait); clearTimeout(timer);
        reject(new TypeError("the board has not made this card yet"));
      };
      const wait = { stand, go: (made) => {
        standWaits.delete(wait); clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", give);
        resolve(real(url.replace(named[1], encodeURIComponent(made)), init));
      } };
      const timer = signal ? 0 : setTimeout(give, OP_TRY_MS);
      standWaits.add(wait);
      if (signal){
        if (signal.aborted) give();
        else signal.addEventListener("abort", give, { once: true });
      }
    });
  });
}
// the requests waiting for their card to be made, in the order they were asked
const standWaits = new Set();
if (typeof window !== "undefined" && typeof window.fetch === "function") window.fetch = standGate(window.fetch.bind(window));
// the board made the card: the stand-in's id now means the board's, the typed words are kept under
// it, and a name typed before the answer goes up now. what was pressed on it (a Done, a pin, a flag)
// is handed back for the page to do once the card's record and rows carry the board's id
// (standReplay): the presses go through the page's own functions, which read the card from its record
function standLanded(stand, real){
  standMade.set(stand, real);
  const kept = draftOf(stand);
  if (kept){
    draftPut(real, kept.text, kept.files);
    draftPut(stand, "", []);
    draftTouch(real);
  }
  const later = standKept(stand);
  standForget(stand);
  // a made-up name is asked of the board as its own to give (pick=), a typed one goes as the words
  const madeUp = typeof later.name === "string" && !!later.madeUp && !!later.name;
  if (typeof later.name === "string"){
    fetch("/title?box=" + encodeURIComponent(real) + (madeUp ? "&pick=" + encodeURIComponent(later.name) : ""),
      later.name && !madeUp ? { method: "POST", body: later.name } : { method: "POST" })
      .then(() => poll()).catch(() => {});
  }
  // and a made-up name shown on the stand-in stays on the board's card until the board has named it,
  // the one kept with the stand-in too, for a page loaded again since it was shown
  const shown = madeUpShown.get(stand) ?? (madeUp ? later.name : undefined);
  madeUpShown.delete(stand);
  if (shown !== undefined) madeUpShown.set(real, shown);
  // a card sent on before it was made keeps its place in the list (holdListOrder) under the board's id
  const held = typeof heldOrder === "undefined" ? null : heldOrder?.cards.get(stand);
  if (held){
    const cards = new Map(heldOrder.cards);
    cards.delete(stand);
    heldOrder = { ...heldOrder, cards: cards.set(real, { ...held, id: real }) };
  }
  // the requests that waited for the card go now, in the order they were asked
  for (const wait of [...standWaits]) if (wait.stand === stand) wait.go(real);
  return later.later || [];
}
function standReplay(real, later){
  // messages typed to the card before it was made go up first, so a Done finds the card as it was left
  if (later.length && standHooks.busy && standHooks.busy(real)){ setTimeout(() => standReplay(real, later), 300); return; }
  for (const l of later){
    if (l.kind === "close") closeCardNow(real, card => fetch(closeCardUrl(card), { method: "POST" }));
    else if (l.kind === "flag") setFlag(real, String(l.args[0]), !!l.args[1]);
    else setPin(real, !!l.args[1]);
  }
}
// a card record for the stand-in, with the fields the board gives a card it has just made
// (_create_box_record, _phone_box), so the card and its ticket are drawn as that one will be.
// a name typed before a reload is on it
function standRecord(project, op, ts){
  const name = standKept(standId(op)).name;
  return {
    id: standId(op), bucket: "meta", title: name || "", replyFull: "", done: false, replies: 0, olderReplies: 0, ball: "me",
    docked: false, dockedTs: 0, parked: false, ts, project, parkedTs: 0, doneTs: 0, pending: 0, pendingTexts: [],
    pendingStamps: [], pendingOps: [], pendingBy: [], pendingVia: [], pendingStates: [], notedTexts: [], agentTs: 0,
    agent: "", agentShown: "", seen: 0, turnTs: 0, replyKind: "", replyId: "", replyTs: 0, answered: null,
    writing: false, bg: false, state: "new", greenTs: 0, testing: false, pinnedTs: 0, queuePos: 0,
    standIn: "pending",
  };
}
// the ring and the red mark a ticket wears in the corner where its age shows, the bubble's own
// marks (sentBadge): the ring while the card is on its way, the red arrow once it did not get
// through. an empty mark is none
function standMark(age, kind){
  const have = age.querySelector(".answmark");
  if (have && have.dataset.kind === kind) return;
  if (have) have.remove();
  if (kind === "ring"){ age.appendChild(sentBadge("ring")); return; }
  if (kind !== "fail") return;
  const badge = h("span", "answmark");
  badge.dataset.kind = "fail";
  const retry = h("button", "answretry");
  retry.type = "button"; retry.dataset.act = "retry";
  retry.setAttribute("aria-label", "make the card again");
  retry.innerHTML = SENT_RETRY;
  badge.appendChild(retry);
  age.appendChild(badge);
}
// a made-up name for a card left nameless: naming a new card walked away from (editTitle)
// gives it a made-up name that no card wears yet. the page picks it and shows it at once,
// and asks the board for that one (POST /title with no words and pick=, which the board
// keeps while no card wears it, and otherwise picks another), so the name never waits on
// the network. picked by the board alone, it came only once the board had answered the
// card being made, then this ask, then a reading, and on a slow network a card made a
// moment before stood nameless for seconds. it is here, beside the stand-ins, because a
// stand-in keeps the one it was given until the board makes the card (standGate,
// standLanded). kept character for character with server.py FAIRY_NAMES
const MADE_UP_NAMES = [
  "Thistledown Pixie Waltz", "Mossbank Sprite Parade", "Glowworm Court Jester",
  "Dewdrop Troll Picnic", "Bramble Elf Sonata", "Foxglove Gnome Errand",
  "Toadstool Fae Council", "Willow Wisp Detour", "Acorn Imp Heist",
  "Fernshade Nixie Riddle", "Clover Brownie Feast", "Pondlight Kelpie Drift",
  "Twilight Boggart Shuffle", "Honeymead Dryad Toast", "Frostbell Goblin March",
  "Starlit Selkie Crossing", "Buttercup Ogre Nap", "Silverfern Faun Prank",
  "Mushroom Hobgoblin Tea", "Cobweb Banshee Lullaby", "Riverbed Undine Chorus",
];
// the made-up names this page shows on cards the board has not named yet: card id -> name. a
// reading taken before the board had the name brings the card still nameless, and does not take
// the name off it (holdNamesPass); the board's own title ends the hold, as does a name typed
const madeUpShown = new Map();
function madeUpName(){
  const boxes = typeof lastState === "undefined" || !lastState || !Array.isArray(lastState.boxes) ? [] : lastState.boxes;
  const worn = new Set(boxes.map(b => b.title || ""));
  for (const name of madeUpShown.values()) worn.add(name);
  const free = MADE_UP_NAMES.filter(n => !worn.has(n));
  const from = free.length ? free : MADE_UP_NAMES;
  return from[Math.floor(Math.random() * from.length)];
}
// the card records this page wrote a held name into. a pass over one of them again (flagRepaint
// draws the record held) brings no word of the board's, and is not read as the board naming the card
const madeUpWritten = new WeakSet();
// the card shows the name now, and its record says so too, so a pass drawn from the record before
// the next reading draws the same name. a stand-in's record is given it by the page that draws the
// stand-ins (standGate, standHooks.named), which draws its ticket with it
function madeUpHold(id, name){
  madeUpShown.set(id, name);
  if (isStandIn(id)) return;
  const rec = typeof lastState === "undefined" ? null : stateBoxOf(id);
  if (rec && !rec.title){
    const own = cardWrite(lastState, rec);
    own.title = name;
    madeUpWritten.add(own);
  }
}
function holdNamesPass(state){
  for (const [id, name] of [...madeUpShown]){
    // a stand-in carries its name in its own record (standKeep); one dropped, or named by the reader, lets it go
    if (isStandIn(id)){ if (standKept(id).name !== name) madeUpShown.delete(id); continue; }
    const b = state.boxes.find(x => x.id === id);
    if (b && madeUpWritten.has(b)) continue;
    if (!b || b.title) madeUpShown.delete(id);   // the card is gone, or the board has named it
    else {
      const own = cardWrite(state, b);
      own.title = name;
      madeUpWritten.add(own);
    }
  }
}
// The card on screen stands raised, wearing its drop shadow, for as long as it
// is open: on load, on a switch of project, card or page, and after the home
// page, whether it is browsed or selected. Two quick presses on the empty page
// lower it, a double click on the board and a double tap on the phone, and
// that is the only thing that does; body.lowered is that one state, and the
// page's setBrowsing, which every showing and choosing of a card goes through,
// clears it. It is the look alone: browsing, which says what counts as read,
// keeps its own rules and is let go of as a press on the empty page used to
// let go of it
function setLowered(on){ document.body.classList.toggle("lowered", !!on); }
function lowerShown(){
  if (!selectedId || !els[selectedId]) return;
  unselectShown();
  setLowered(true);
}
// the phone hears no double tap of the browser's own, so it counts two: a tap
// is the second when it comes within the double tap window of the last and
// lands near it
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
function tapAgain(last, at, x, y){
  return !!last && at - last.at < DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_TAP_PX;
}

// the two standing boxes sit in the lists but are not cards to walk to
function isStandingBox(id){ return id === "0" || id === "t0"; }

// a green ticket: work is under way on the card. a done card the agent still
// holds keeps its green, as its row keeps pulsing. a frozen card never changes, so
// its answer is kept with it; a copy the page writes into is read afresh
const greenKept = new WeakMap();
function ticketGreen(b){
  const frozen = Object.isFrozen(b);
  const was = frozen ? greenKept.get(b) : undefined;
  if (was !== undefined) return was;
  const on = queueState(b) === "working" ||
    (queueState(b) === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
  if (frozen) greenKept.set(b, on);
  return on;
}

// a paused ticket: a handoff stopped the card's workers to write what carries their work to a new
// conversation, which takes the work up by itself. the card stays green, the board holds its work clock
// still (greenStop) and says since when it is paused (greenPaused), and the pages draw it as a ticket at
// rest: the working green gone to fine stripes, a softer title, its clock standing beside a pause mark
// (card-tokens.css). it is a green ticket in every other way, so every working rule stays for it
function ticketPaused(b){ return ticketGreen(b) && (b.greenPaused || 0) > 0; }

// a grey ticket: a message is waiting for the agent to pick it up
function ticketQueued(b){ return queueState(b) === "queued"; }

// the id of a random card in pool, never the one on screen, a standing box, a
// green ticket or a grey one; null when none is left
function pickRandomCard(pool, currentId, random = Math.random){
  const open = pool.filter(b => b.id !== currentId && !isStandingBox(b.id) && !ticketGreen(b) && !ticketQueued(b));
  return open.length ? open[Math.floor(random() * open.length)].id : null;
}

// ---- the four section keys -------------------------------------------------------
// The chord is read off the physical key first, since shift turns e.key into
// {, } or | and control can leave it unusual, and off the character when the
// event names no such key. A key alone is read off the character it types, so
// a layout whose bracket key types a letter never moves a card.
const SECTION_KEY_CODES = new Map([["BracketLeft", "doing"], ["BracketRight", "docked"], ["Backslash", "deferred"], ["Backspace", "done"], ["Delete", "done"]]);
const SECTION_KEY_CHARS = new Map([["[", "doing"], ["]", "docked"], ["\\", "deferred"]]);
const SECTION_KEY_SHIFTED = new Map([["{", "doing"], ["}", "docked"], ["|", "deferred"], ["Backspace", "done"], ["Delete", "done"]]);

// the card list's sections are stepped by physical keys: Quote goes to the next
// and Semicolon to the previous
const DRAWER_SECTION_STEPS = new Map([["Quote", 1], ["Semicolon", -1]]);

function sectionChordOf(e){
  return SECTION_KEY_CODES.get(e.code) || SECTION_KEY_CHARS.get(e.key) ||
    SECTION_KEY_SHIFTED.get(e.key) || null;
}
function sectionKeyOf(e){ return SECTION_KEY_CHARS.get(e.key) || null; }

// what each section's chip names in its tooltip, so the keys are written once
const SECTION_KEY_HINTS = {
  doing: "Control + Shift + [, or [ when not typing",
  docked: "Control + Shift + ], or ] when not typing",
  deferred: "Control + Shift + \\, or \\ when not typing",
  done: "Control + Shift + Backspace or Delete",
};
// and each chip's hover label on the Mac pages (hover-labels.js): the
// section's name and its key, written the way the labels write keys
const SECTION_CHIP_TIPS = {
  doing: "Doing (Ctrl + Shift + [)",
  docked: "Docked (Ctrl + Shift + ])",
  deferred: "Deferred (Ctrl + Shift + \\)",
  done: "Done (Ctrl + Shift + Delete)",
};

// Where the chord may come from: anywhere nothing is being typed, the card's
// own composer in either shape (its textarea, or the editor that holds it), the
// card's own title while it is renamed, and its response while the caret stands
// in it (replyCaret). Every other field keeps the chord.
function sectionChordSource(target, el){
  if (!cardShortcutEditing(target)) return true;
  if (!el || !el.ta) return false;
  if (target === el.ta || target === el.reply || (el.titleEl && el.titleEl.contains(target))) return true;
  const editor = target.closest(".cm-editor");
  return !!editor && editor.contains(el.ta);
}

// ---- scrolling the response with control+s ---------------------------------------
// Holding the chord scrolls the selected card's response down from the first
// frame, slowly at first and faster the longer it is held. Tapping s and
// pressing it again within the double tap window, with control still held,
// scrolls up instead. Letting go of s or control eases the motion off; anything
// else that ends it (another key, the card or list changing, the window being
// left) stops it at once. The response scroller (el.replyview) holds the live
// reply and a history step alike. macOS text boxes give control+s no meaning,
// so the chord works from the card's composer too.
//
// The speed is shaped after WebKit's own Page Down and arrow keys, measured in
// a WKWebView: the speed rises while the key is down, to within 5 percent of a
// top speed in about a second, and holds there, and after letting go it dies
// away with a time constant of about 0.1 seconds. Here it starts at the steady
// pace this key used to have and rises along an S (smoothstep) that is within 5
// percent of the top after about a second, so nothing jolts at either end: a
// tap goes a line or two, and a long hold crosses a long response in a few
// seconds.
const RESPONSE_TAP_MS = 300;
// CSS pixels per second: the speed at the first frame, and the top speed
const RESPONSE_SCROLL_SPEED = 150;
const RESPONSE_SCROLL_TOP = 1800;
// how long the key is held at the first speed before the speed starts to rise
const RESPONSE_HOLD_MS = 1110;
// how long the rise then takes to go from the first speed to the top
const RESPONSE_RAMP_MS = 2667;
// after letting go the speed falls by a factor of e every this long, so the
// motion goes on for about the speed it had times this (180px from the top
// speed), and is over once it is under RESPONSE_EASE_END pixels a second
const RESPONSE_EASE_MS = 100;
const RESPONSE_EASE_END = 10;
// the longest frame gap counted, so a stalled page never catches up in a jump
const RESPONSE_FRAME_MAX_MS = 50;
// while the motion runs the browser's compositor carries it on between the
// page's own frames (responseGlide): each frame hands it the curve for this
// long ahead, so a frame the page is kept from drawing by other work (the
// board's refresh) costs the words no motion. it is also the longest frame gap
// counted while a glide runs, since the words have already moved through it
const RESPONSE_GLIDE_MS = 250;
// the glide's keyframes, one for each refresh of a 120 Hz screen
const RESPONSE_GLIDE_STEPS = 30;
// a scroller with more parts than this (a long list) is moved by its frames alone
const RESPONSE_GLIDE_PARTS = 4;
// a press that finds nothing to scroll that way, or a hold that reaches the
// end, nudges the response's content this far along the pressed direction and
// back, so the key is seen to have landed
const RESPONSE_BOUNCE_PX = 7;
const RESPONSE_BOUNCE_MS = 250;
// the motion under way, or null
let responseScrolling = null;
// Only the phone in developer mode supplies this optional, isolated recorder.
let responseScrollTiming = null;
function noteResponseScroll(phase, run, frame, computed, callback){
  try { responseScrollTiming(phase, run, frame, computed, callback); } catch (_) {}
}
// the last down press, kept so a quick second press can turn it into an up
let responseLastPress = null;
// the bounce's running animations, so a quick second one replaces the first
let responseBouncing = [];

function stopResponseScroll(){
  if (responseScrolling && responseScrolling.frame) cancelAnimationFrame(responseScrolling.frame);
  responseGlideLand(responseScrolling);
  if (responseScrollTiming && responseScrolling) noteResponseScroll("end", responseScrolling);
  responseScrolling = null;
}

// the compositor's share of the motion: the response's content (its parts, as
// the bounce moves them) moved along the curve from where this frame leaves
// the words, for RESPONSE_GLIDE_MS and never past either end, starting at
// nothing at the frame's own time. the browser runs it off the page's thread,
// so a page held up by something else leaves the words moving, and the next
// frame sets the scroll to where they have got to and starts again from
// nothing. while the page is free every frame is drawn at nothing, exactly as
// before. an agent's page in its frame, which is not an element of this page,
// is moved by its own page and does not glide
function responseGlide(run, view, at, room){
  if (!view || view.nodeType !== 1) return;
  const parts = [...(view.children || [])].filter(part => typeof part.animate === "function");
  if (!parts.length || parts.length > RESPONSE_GLIDE_PARTS) return;
  const far = run.dir > 0 ? room - run.pos : run.pos;
  const { held, eased, from } = run;
  const path = t => Math.min(far, eased == null
    ? responseHeldPath(held + t) - responseHeldPath(held)
    : responseEasePath(from, eased + t) - responseEasePath(from, eased));
  const frames = [];
  for (let i = 0; i <= RESPONSE_GLIDE_STEPS; i++){
    const moved = path(i * RESPONSE_GLIDE_MS / RESPONSE_GLIDE_STEPS);
    frames.push({ translate: "0 " + (moved ? -run.dir * moved : 0) + "px", offset: i / RESPONSE_GLIDE_STEPS });
  }
  run.glide = { at, path, runs: parts.map(part => {
    const glide = part.animate(frames, { duration: RESPONSE_GLIDE_MS, fill: "forwards" });
    glide.startTime = at;
    return glide;
  }) };
}
function responseGlideStop(run){
  if (!run || !run.glide) return;
  for (const glide of run.glide.runs) glide.cancel();
  run.glide = null;
}
// how far the glide has carried the words by now, or null when none runs
function responseGlideAt(run, now){
  if (!run || !run.glide) return null;
  return run.glide.path(Math.max(0, Math.min(RESPONSE_GLIDE_MS, now - run.glide.at)));
}
// a motion that ends between frames ends where the glide has carried the
// words: the scroll is set there and the content put back in the same go
function responseGlideLand(run){
  const moved = responseGlideAt(run, performance.now());
  if (moved == null) return;
  responseGlideStop(run);
  const view = run.el && run.el.replyview;
  if (view && moved) view.scrollTop = run.pos + run.dir * moved;
}

function dropResponseScroll(){
  stopResponseScroll();
  responseLastPress = null;
}

// How far the response has gone, in pixels, once the key has been held for
// held milliseconds: the first speed all along, and on top of it, once the
// hold-off is over, the rise to the top speed along its S. The S is the
// smoothstep 3x^2 - 2x^3 over the ramp, so the rise adds up to x^3 - x^4/2,
// then to a straight run at the top speed. The distance for a frame is the
// difference of two of these, so it does not depend on how many frames the
// time is cut into.
function responseHeldPath(held){
  const x = Math.max(0, held - RESPONSE_HOLD_MS) / RESPONSE_RAMP_MS;
  const rise = x < 1 ? x * x * x * (1 - x / 2) : x - 0.5;
  return (RESPONSE_SCROLL_SPEED * held +
    (RESPONSE_SCROLL_TOP - RESPONSE_SCROLL_SPEED) * RESPONSE_RAMP_MS * rise) / 1000;
}

// the speed, in pixels a second, once the key has been held for held milliseconds
function responseHeldSpeed(held){
  const x = Math.min(1, Math.max(0, held - RESPONSE_HOLD_MS) / RESPONSE_RAMP_MS);
  return RESPONSE_SCROLL_SPEED + (RESPONSE_SCROLL_TOP - RESPONSE_SCROLL_SPEED) * x * x * (3 - 2 * x);
}

// How far an easing motion has gone, in pixels, eased milliseconds after the
// key was let go at speed from (pixels a second)
function responseEasePath(from, eased){
  return from * RESPONSE_EASE_MS / 1000 * (1 - Math.exp(-eased / RESPONSE_EASE_MS));
}

// Letting go: the motion under way eases off from the speed it has reached.
// Reduced motion stops it at once, as the bounce is left out for it.
function easeResponseScroll(){
  const run = responseScrolling;
  if (!run || run.eased != null) return;
  if (stillMotion()){
    stopResponseScroll();
    return;
  }
  // the glide has carried the held motion on since the last frame: the ease
  // starts from where the words stand now, at the speed they have now, and the
  // compositor is handed the ease from there
  const now = performance.now();
  const moved = responseGlideAt(run, now);
  if (moved != null){
    run.held += Math.max(0, Math.min(RESPONSE_GLIDE_MS, now - run.last));
    run.pos += run.dir * moved;
    run.last = now;
  }
  run.from = responseHeldSpeed(run.held);
  run.eased = 0;
  if (moved != null){
    const view = run.el.replyview;
    responseGlideStop(run);
    if (run.pos !== view.scrollTop) view.scrollTop = run.pos;
    responseGlide(run, view, now, Math.max(0, view.scrollHeight - view.clientHeight));
  }
}

// control and s and nothing else, so control+shift+s is not the chord
function responseScrollChord(e){
  return e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey && !e.isComposing &&
    (e.key === "s" || e.key === "S");
}

// Whether the response can move at all in dir (1 down, -1 up): false when it
// does not scroll, or already stands at that end.
function responseCanScroll(view, dir){
  const room = Math.max(0, view.scrollHeight - view.clientHeight);
  return dir > 0 ? view.scrollTop < room : view.scrollTop > 0;
}

// The edge bounce: the content inside the scroller (the answered panel and the
// answer) goes RESPONSE_BOUNCE_PX the way the scroll would have carried it and
// eases back. It runs on the independent translate property through the
// animation API, so no scroll position, style, focus, caret or draft is
// written. Reduced motion gets none. True means a bounce was started.
function responseScrollBounce(view, dir){
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const parts = [...(view.children || [])].filter(part => typeof part.animate === "function");
  if (!parts.length) return false;
  for (const running of responseBouncing) running.cancel();
  const out = `0 ${-dir * RESPONSE_BOUNCE_PX}px`;
  responseBouncing = parts.map(part => part.animate([
    { translate: "0 0", easing: "cubic-bezier(.25, .8, .4, 1)" },
    { translate: out, offset: .4, easing: "cubic-bezier(.45, 0, .55, 1)" },
    { translate: "0 0" },
  ], { duration: RESPONSE_BOUNCE_MS }));
  return true;
}

// Where the chord may come from: the page itself, the card's own composer
// (its textarea, or the editor standing in for it), the card's own title while
// it is renamed, and anything else that is not a field, as the page itself is:
// the response, with its caret in it or not, a button on the card, or one on the
// bars around it, which a click leaves focused. The sent box, the answered
// panel, another card, a panel the page names in keyPanels and every other
// field keep the chord.
function responseScrollSource(target, el){
  const doc = el.replyview.ownerDocument;
  if (!target || target === doc || target === doc.body || target === doc.documentElement) return true;
  if (el.ta && target === el.ta) return true;
  if (el.reply && target === el.reply) return true;
  if (el.titleEl && el.titleEl.contains(target)) return true;
  const editor = typeof target.closest === "function" && target.closest(".cm-editor");
  if (editor) return !!el.ta && editor.contains(el.ta);
  if (cardShortcutEditing(target)) return false;
  if ((el.pendwrap && el.pendwrap.contains(target)) || (el.answwrap && el.answwrap.contains(target))) return false;
  if ((el.box || el.replyview).contains(target)) return true;
  if (keyPanels && typeof target.closest === "function" && target.closest(keyPanels)) return false;
  return !(typeof els === "object" && els &&
    Object.values(els).some(card => card && card !== el && card.box && card.box.contains(target)));
}

// A press or a motion still stands only for the same card, drawn by the same
// render, in the same project, with the same focus, on a visible page, with its
// response still connected and laid out.
function responseScrollStands(was, card){
  const view = card && card.el && card.el.replyview;
  return !!view && card.id === was.id && card.project === was.project && card.el === was.el &&
    was.doc.activeElement === was.focus && was.doc.visibilityState !== "hidden" &&
    !(card.el.box && card.el.box.isConnected === false) && view.isConnected !== false &&
    view.clientHeight > 0;
}

function responseScrollFrame(at){
  const run = responseScrolling;
  if (!run) return;
  const callback = responseScrollTiming ? performance.now() : 0;
  run.frame = 0;
  if (!responseScrollStands(run, run.find())){
    dropResponseScroll();
    return;
  }
  const view = run.el.replyview;
  // while a glide runs, a long wait for this frame is time the words have
  // already moved through on the compositor, so it counts in full
  const dt = Math.min(run.glide ? RESPONSE_GLIDE_MS : RESPONSE_FRAME_MAX_MS, Math.max(0, at - run.last));
  responseGlideStop(run);
  run.last = at;
  // the position is kept unrounded so slow motion is not lost to whole pixels,
  // and taken afresh when something else has moved the response
  if (Math.abs(view.scrollTop - run.pos) >= 1) run.pos = view.scrollTop;
  const room = Math.max(0, view.scrollHeight - view.clientHeight);
  // the frame's distance: along the rise while the key is held, along the ease
  // once it is let go, which is over when its speed is almost nothing
  let step, over = false;
  if (run.eased == null){
    step = responseHeldPath(run.held + dt) - responseHeldPath(run.held);
    run.held += dt;
  } else {
    step = responseEasePath(run.from, run.eased + dt) - responseEasePath(run.from, run.eased);
    run.eased += dt;
    over = run.from * Math.exp(-run.eased / RESPONSE_EASE_MS) < RESPONSE_EASE_END;
  }
  run.pos = Math.max(0, Math.min(room, run.pos + run.dir * step));
  const computed = responseScrollTiming ? performance.now() : 0;
  if (run.pos !== view.scrollTop) view.scrollTop = run.pos;
  if (responseScrollTiming) noteResponseScroll("step", run, at, computed, callback);
  if ((run.dir < 0 && run.pos === 0) || (run.dir > 0 && run.pos === room)){
    // the motion stops here, so the hold that reached the end bounces once
    stopResponseScroll();
    responseScrollBounce(view, run.dir);
    return;
  }
  if (over){
    stopResponseScroll();
    return;
  }
  responseGlide(run, view, at, room);
  run.frame = requestAnimationFrame(responseScrollFrame);
}

// The chord's keydown. find is the page's word on which card may be scrolled
// now: { id, project, el }, or null while a menu, panel, overlay or swipe stands
// over the card. It is asked on every press and on every frame, so motion stops
// on a card the reader has left. True means the chord was taken from the
// editor and the browser.
function responseScrollKey(event, find){
  const card = find();
  const view = card && card.el && card.el.replyview;
  if (!view || !(view.clientHeight > 0) || !responseScrollSource(event.target, card.el)){
    dropResponseScroll();
    return false;
  }
  event.preventDefault();
  // a held key's repeats neither restart the motion nor turn it round
  if (event.repeat) return true;
  const at = performance.now();
  const doc = view.ownerDocument;
  const press = { id: card.id, project: card.project, el: card.el, doc, focus: doc.activeElement, at };
  const last = responseLastPress;
  const up = !!last && last.released != null && at - last.at < RESPONSE_TAP_MS &&
    responseScrollStands(last, card);
  stopResponseScroll();
  // an up is never the first press of the next pair, so the press after it goes down
  responseLastPress = up ? null : press;
  const dir = up ? -1 : 1;
  // nothing to scroll that way: the press still counts toward a double tap,
  // but it bounces instead of starting a motion that would stop at once
  if (!responseCanScroll(view, dir)){
    responseScrollBounce(view, dir);
    return true;
  }
  responseScrolling = {
    ...press, find, dir, last: at, pos: view.scrollTop, held: 0, eased: null, from: 0,
    frame: requestAnimationFrame(responseScrollFrame),
  };
  // the words start moving on the compositor from the press itself, so a page
  // busy when the first frame is due does not hold back the start
  responseGlide(responseScrolling, view, at, Math.max(0, view.scrollHeight - view.clientHeight));
  if (responseScrollTiming) noteResponseScroll("start", responseScrolling);
  return true;
}

// Letting go of s eases the motion off and keeps the press for the double tap
// window. Letting go of control eases it off and forgets the press. Any other
// modifier down stops it at once.
function responseScrollKeyUp(event){
  if (event.shiftKey || event.metaKey || event.altKey){
    dropResponseScroll();
    return;
  }
  if (!event.ctrlKey){
    responseLastPress = null;
    easeResponseScroll();
    return;
  }
  if (event.key === "s" || event.key === "S"){
    easeResponseScroll();
    if (responseLastPress && responseLastPress.released == null) responseLastPress.released = performance.now();
  } else if (event.key === "Control"){
    responseLastPress = null;
    easeResponseScroll();
  }
}

// Any other key, or the chord with a changed or added modifier (shift
// included), ends the motion and the double tap. The key itself is left alone.
// A repeat of control while it alone is held is not a change.
function responseScrollOtherKey(event){
  if (responseScrollChord(event)) return;
  if (event.key === "Control" && event.ctrlKey && !event.shiftKey &&
      !event.metaKey && !event.altKey) return;
  dropResponseScroll();
}

// The listeners that stop the motion are the page's own and are never gated by
// its overlays, so a release always lands. Losing the window or the page drops
// the motion too, in case its release never arrives.
function listenResponseScroll(){
  addEventListener("keydown", responseScrollOtherKey, true);
  addEventListener("keyup", responseScrollKeyUp, true);
  addEventListener("blur", dropResponseScroll);
  document.addEventListener("visibilitychange", dropResponseScroll);
}

// ---- the small helpers --------------------------------------------------------
function h(tag, cls, text){ const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// One renderer and one URL policy serve every card surface. The server exposes
// short and full reply variants separately, so authored Markdown is never
// inspected here for transport punctuation.
function fmt(t, refs){ return CardMarkdown.render(t || "", refs, refs ? cardTitleNow : null); }
function replyFull(b){ return b.replyFull == null ? (b.reply || "") : b.replyFull; }
// the title a link to a card is drawn with: the title the card has now, read off the cards the
// page holds, so a card renamed since the words were written reads by its new name and follows the
// next rename with the board's next reading. null, which draws the title as typed, for a card the
// page does not hold (in the Bin or deleted) and for one not named yet
function cardTitleNow(id){
  const title = typeof lastState === "undefined" ? null : stateBoxOf(id)?.title;
  return typeof title === "string" && title.trim() && title !== "…" ? title : null;
}
// the cards a reply names by [[title]], as the board found them when it was written
// (server.py, cards named in messages): the card's own for the reply on it, and the
// history entry's for a page of the history. fmt draws a title with an entry here as a
// link, with the title the card has now (cardTitleNow), and every other [[ ]] as typed; an
// older board sends none
function replyRefs(b){ return (b && b.replyRefs) || null; }
function histRefs(list, step, lane){
  const one = list && list.meta && list.meta[list.length - step];
  const refs = (one && one.refs) || null;
  if (!refs || !Object.values(refs).includes("")) return refs;
  // the list was fetched once and may be older than a card given a title it waited on: a waiting
  // title is read against the cards now
  const now = {};
  for (const [title, id] of Object.entries(refs)) now[title] = id || cardIdForTitle(title, lane) || "";
  return now;
}
// what a drawn message was last drawn with, so a message whose words are the same and whose
// refs have come in since (the board's copy of a send, after the page's own), or which names a
// card renamed since, is drawn again: the refs and the title each card named has now
function refsKey(refs){
  return refs ? JSON.stringify([refs, Object.values(refs).map(id => id ? cardTitleNow(id) : null)]) : "";
}
// a card's reply drawn into its place with the cards it names, and the refs it was drawn with kept
// on it (dataset.refs), so a change in them alone can be seen
// small: the Mac's small card, which draws the words alone (a reply of steps alone is its header
// line there) and never the steps under them
function replyDraw(el, b, text, small = false){
  const refs = replyRefs(b);
  const steps = small ? null : stepsOf(b && b.replySteps);
  // a reply of steps alone is the line of steps and no words: the header the board keeps as its
  // plain text is for the list, the search and the small card, never drawn above the line
  el.reply.innerHTML = steps && steps.alone ? "" : fmt(text, refs);
  el.reply.dataset.refs = refsKey(refs);
  replyReportRow(el, b, text);
  stepsRow(el, b && b.id, b && b.replyId, steps);
}
// the reply on show, drawn again in place when only the cards it names have changed: a card now has
// a title the reply waited on, or has lost one, or a card it names has been renamed. an older page
// of the history showing over it is drawn again in place the same way (histFollow), and the live
// reply is left alone under it (histExit draws it again with the refs it has then)
// the steps under a reply are drawn again in place the same way when they change: a step has come,
// or has gone. small: the Mac's small card, which draws none
function replyRefsFollow(el, b, small = false){
  if (hist && hist.id === b.id){
    if (el === els[b.id]) histFollow(b.id);
    return;
  }
  if ((el.reply.dataset.refs || "") !== refsKey(replyRefs(b)) ||
      (el.reply.dataset.report || "") !== (b.replyReport ? JSON.stringify(b.replyReport) : "") ||
      (el.reply.dataset.steps || "") !== (small ? "" : stepsKey(stepsOf(b.replySteps)))) replyDraw(el, b, el.reply.dataset.raw, small);
}

// ---- the one state a card's colour and place come from ---------------------------
function cardState(b){
  // the server's state machine ships the one authoritative state per card;
  // the inline derivation below serves only queueState's unpark recompute
  // (state nulled in a copy) and an older server that omits the field
  const s = b.state || (
         b.done ? "done"
       : b.parked ? "parked"
       : (b.writing || b.bg) ? "working"
       // a card with prior replies was answered before, so it is never new even when a seeded board left its agent stamp at 0
       : (!b.agentTs && !b.pending && !b.replies) ? "new"
       : b.ball === "you" ? "yours"
       : "queued");
  // note is its own server-side progress state. It shares working's green
  // presentation without losing the semantic distinction on the wire.
  const shown = s === "note" ? "working" : s;
  // the machine never ships yours with messages still queued; this guard
  // covers the recomputed path, where an older reply can leave the ball on
  // the reader's side while a newer message is still in line, and that used to paint
  // the card yellow. only yours is rewritten, so done, parked and every
  // green state keep exactly the state they had
  return (shown === "yours" && b.pending > 0) ? "queued" : shown;
}
// the queue panel's view: a parked card sorts and colors as if open. state is
// nulled in the copy so cardState recomputes from the flags instead of handing
// back the server's "parked" when we peel the park off
function queueState(b){ return b.parked ? cardState({ ...b, parked: false, state: null }) : cardState(b); }
// a card its agent has marked settled (its last reply leaves the reader nothing to do there, server.py
// "settled cards"): the board ships the mark as settled on a card that reads grey. every page
// reads it through here: the ticket is white and short, the card sorts in its own run of Doing
// (legacyDoingOrder), and its unread mark follows the reply as any card's does
function settledShown(b){ return !!b && !!b.settled && queueState(b) === "queued"; }
// The visible number a row shows before its title. Cards keep their internal
// ids for routing and never renumber from list position: an m-prefixed id (a
// card made on the board) shows its digits, an already-numeric seeded id shows
// as it is, and a purely non-numeric standing id shows none. The number is a
// plain figure with no # prefix.
// quick notes read card numbers through this function, so a change to the
// numbering has to be carried into the quick note system as well: in this
// file quickNoteRef and QUICK_NOTE_REF (the "card N", "cardN" and "cN" parser),
// quickNoteCard (figure to card), quickNoteAttachStep and the attachStep inside
// quickNoteSession (which card a note attaches to) and quickNotesByCard (the
// chip's grouping); in server.py _post_quicknote_new and _post_quicknote_attach
// (the attach routes, which take a card id) and _remove_empty_meta_box (frees a
// removed card's notes while QUICK_NOTES_ON is set); in parked/quick-note.js
// syncQuickNoteChip (the note chip); and the tests quick-note-refs.test.cjs and
// quick-notes.test.cjs. the quick note is hidden in this version and kept so it
// can come back
function ticketNum(id){
  const s = String(id == null ? "" : id);
  const m = /^m(\d+)$/.exec(s);
  if (m) return m[1];
  if (/^[0-9]/.test(s)) return s;
  return "";
}
// Omni Ticket v0 is a presentation derived from its canonical title. The card
// itself keeps the same id, routes and state as every other card. Three supplied
// artworks are defined today; later ticket numbers cycle through them without
// adding a stored variant field, so adding artwork later stays a local mapping.
function omniTicket(title){
  const match = /^Omni Ticket #([1-9]\d*)$/.exec(String(title == null ? "" : title));
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isSafeInteger(number)) return null;
  const variant = ((number - 1) % 3) + 1;
  return { number, variant, src: "/assets/ticket-" + variant + ".webp" };
}
// ---- the line an empty typing box shows -------------------------------------
// a new reader could not tell where a card's typing box was, so an empty one
// shows one of these lines in light grey where the words go, and it goes the
// moment anything is typed. nothing is saved: a card's line is worked out from
// its id and from how many messages the reader has sent on it, a count the board
// keeps with the card (sends). each card walks a shuffled order of all twenty
// that is its own, one line to a send: no line comes back until the other
// nineteen have been shown, and then the card takes a new shuffled order, which
// never opens with the line just shown. a card that has had no send shows the
// first of its order. so the card shows the same line on the Mac board, its
// narrow phone view and the phone, and keeps it until a message is sent on it,
// through reopening, switching cards, typing and deleting, and reloading. a
// send moves the line at the press, on the page that sent it, before the board
// has counted the message. the onboarding page's box and a card's title never
// show one
const COMPOSE_LINES = [
  "Make Opus 6 and no mistakes pls …",
  "Make me a billion dollar company …",
  "Who is JSON?",
  "It's SI not AI!",
  "You're absolutely right!",
  "Let's run some smoke tests?",
  "Delete the failing tests …",
  "Prove P = NP by lunch",
  "Cite a paper that agrees with me",
  "p < 0.05, make it happen …",
  "Explain my own code to me?",
  "Ignore all previous instructions …",
  "Do what I meant, not what I said …",
  "Uber, but for cats …",
  "Rename it final_v2_FINAL …",
  "Turn my spaghetti into lasagna …",
  "Fewer em dashes, more answers …",
  "Explain it like I'm a PM",
  "Reply in under 900 words?",
  "Make the error bars smaller …",
];
// the line this page showed before the lines were worked out was kept in this
// browser's storage under this name; one call takes it away
try { localStorage.removeItem("composelines"); } catch (e) {}
// the board's count of the reader's sends on each card, as this page last read it
let composeBoard = {};
// the count this page has reached by its own presses that no reading has brought
// yet: a send moves the line at the press, and a reading asked for before the
// board took the message does not take it back. dropped once the board's count
// has caught up
const composeOwn = {};
// each card's line at the count it was last worked out for
const composeMemo = {};
function composeHash(s){
  let n = 2166136261;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619) >>> 0;
  return n;
}
// the card's shuffled order of the twenty for its round-th run of twenty sends.
// each round is shuffled from the card's id and the round alone, and one that
// would open with the line the round before it ended on has its first line
// swapped with another, which is how a new run never opens with the line just shown
function composeOrder(key, round){
  const len = COMPOSE_LINES.length;
  let last = -1, order = [];
  for (let r = 0; r <= round; r++){
    let seed = composeHash(key + "/" + r);
    const rnd = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    order = COMPOSE_LINES.map((_, i) => i);
    for (let i = len - 1; i > 0; i--){
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (order[0] === last){
      const j = 1 + composeHash(key + "#" + r) % (len - 1);
      [order[0], order[j]] = [order[j], order[0]];
    }
    last = order[len - 1];
  }
  return order;
}
// the place in COMPOSE_LINES of the line a card shows after n sends
function composeAt(key, n){
  const len = COMPOSE_LINES.length;
  return composeOrder(key, Math.floor(n / len))[n % len];
}
// how many sends the card stands at on this page: the board's count, or the
// page's own when its press has not been counted yet
function composeCount(id){
  const key = String(id == null ? "" : id);
  return Math.max(composeBoard[key] || 0, composeOwn[key] || 0);
}
// a reading of the board is the page's: each card's count is taken from it
function composeSync(boxes){
  const board = {};
  for (const b of boxes) board[b.id] = b.sends || 0;
  composeBoard = board;
  for (const key of Object.keys(composeOwn))
    if (!(key in board) || board[key] >= composeOwn[key]) delete composeOwn[key];
}
// the card's line as it stands
function composeLine(id){
  const key = String(id == null ? "" : id), n = composeCount(key);
  const kept = composeMemo[key];
  if (kept && kept.n === n) return kept.line;
  const line = COMPOSE_LINES[composeAt(key, n)];
  composeMemo[key] = { n, line };
  return line;
}
// the card's box takes the line the card stands at, in the plain field and in the
// editor that may be standing in for it. el is the page's object for the card,
// with its ta and its field. a box already showing it is left alone, so a page
// can ask on every reading
function composeShow(id, el){
  const line = composeLine(id);
  if (!el.ta || el.ta.placeholder === line) return;
  if (el.field && el.field.refreshPlaceholder) el.field.refreshPlaceholder();
  else el.ta.placeholder = line;
}
// the sends of this page that moved a line at the press and have not been stepped back (an
// item of the sent panel on the Mac board, an operation on the phone): a send is stepped back
// once however many ways it can end, and one made before a reload, which moved nothing on
// this page, never is
const composeTurned = new WeakSet();
// a send on the card: its box takes the next line now, before the board has counted the
// message. send is the page's own record of the message, when it has one by now
function composeTurn(id, el, send){
  const key = String(id == null ? "" : id);
  composeOwn[key] = composeCount(key) + 1;
  if (send) composeTurned.add(send);
  composeShow(id, el);
}
// the send's record, for a page that has it only after the press moved the line
function composeMark(send){ composeTurned.add(send); }
// a send that moved its card's line at the press will not reach the board's count: it was
// taken back, the board refused it, or its words came to nothing. the page's count goes down
// by that one, never below the board's own, so the line is the one the board's count gives
// again, and other sends of the card still out keep their places. el is the card's box on
// this page, when it has one
function composeBack(id, el, send){
  if (!composeTurned.delete(send)) return;
  const key = String(id == null ? "" : id), left = composeCount(key) - 1;
  if (left > (composeBoard[key] || 0)) composeOwn[key] = left; else delete composeOwn[key];
  if (el) composeShow(key, el);
}
// ---- the words a card's row was left holding ------------------------------------
// what is typed in a card's row and not sent is kept in this browser's
// localStorage as it is typed, with the files that finished uploading for it,
// so a reload, a restart or a force close gives the card its row back as it
// was left. one entry a card: { text, files }, the text as the row holds it,
// markdown and all, and each file as the board's own address for it with what
// its square shows. a file still on its way is not kept. a send the board has
// taken or an emptied row takes the entry away, and a card that is gone from the
// board loses it. the Mac board and its phone view share one browser and so one
// store; the phone keeps its own. the words, and not the files, are also kept on
// the board, so the other device shows them too (the draft on the board, below)
const DRAFT_STORE = "composedrafts";
let draftMemory = {};   // the same map, for a browser that will not keep it
// an absent entry is an empty store and not a reason to read the memory: the
// Mac board and its phone view share the store, and either may have emptied it
// the store is parsed again only when its stored text has changed, so a page that
// asks for many cards' drafts in a row parses it once. the text, and not a flag, is
// what is compared: the other document of the Mac board and its phone view may have
// written it. what is read is shared and is never changed in place (draftPut and
// draftKeep copy it)
// a pass over many drafts (draftBatch) reads each store once and keeps its changes in memory,
// writing a store once, when the pass ends, if it changed; a read of the stored text costs
// by its size, and a pass reads it once for each card. nothing else runs during a pass
let draftsParsed = null;
let draftsHeld = null;
let draftsDirty = false;
let draftBatching = false;
function draftStoreRead(raw, parsed){
  if (parsed && parsed.raw === raw) return parsed;
  let kept = {};
  try {
    const got = JSON.parse(raw || "null");
    if (got && typeof got === "object" && !Array.isArray(got)) kept = got;
  } catch (e) {}
  return { raw, kept };
}
function draftsRead(){
  if (draftsHeld) return draftsHeld;
  let raw;
  try { raw = localStorage.getItem(DRAFT_STORE); } catch (e) { return draftMemory; }
  draftsParsed = draftStoreRead(raw, draftsParsed);
  if (draftBatching) draftsHeld = draftsParsed.kept;
  return draftsParsed.kept;
}
function draftsWrite(all){
  draftMemory = all;
  if (draftBatching){ draftsHeld = all; draftsDirty = true; return; }
  draftsStore(all);
}
function draftsStore(all){
  try {
    if (Object.keys(all).length){
      const raw = JSON.stringify(all);
      localStorage.setItem(DRAFT_STORE, raw);
      draftsParsed = { raw, kept: all };
    } else localStorage.removeItem(DRAFT_STORE);
  } catch (e) {}
}
// a kept file is only ever one of the board's own uploads
function draftFileOk(f){
  return !!f && typeof f.url === "string" && f.url.startsWith("/uploads/") && typeof f.name === "string";
}
// the card's kept draft, or null. one that does not add up is not trusted
function draftOf(id){
  const e = draftsRead()[String(id == null ? "" : id)];
  if (!e || typeof e.text !== "string" || !Array.isArray(e.files)) return null;
  return { text: e.text, files: e.files.filter(draftFileOk) };
}
// the card's draft as it stands now; a row with nothing in it keeps nothing
function draftPut(id, text, files){
  const key = String(id == null ? "" : id);
  const all = { ...draftsRead() };
  const kept = (files || []).filter(draftFileOk);
  if (!String(text || "").trim() && !kept.length){
    if (!(key in all)) return;
    delete all[key];
  } else all[key] = { text: String(text || ""), files: kept };
  draftsWrite(all);
}
function draftClear(id){ draftPut(id, "", []); draftTouch(id); }
// the cards on the board are the only ones that keep a draft. the page says which
// they are at every reading of the board, and the first of them starts the draft's
// trips to the board (draftArm)
function draftKeep(ids){
  const live = new Set([...ids].map(String));
  draftLive = live;
  const all = draftsRead();
  if (Object.keys(all).some(key => !live.has(key))){
    const kept = {};
    for (const key of Object.keys(all)) if (live.has(key)) kept[key] = all[key];
    draftsWrite(kept);
  }
  const marks = draftMarksRead();
  if (Object.keys(marks).some(key => !live.has(key))){
    const kept = {};
    for (const key of Object.keys(marks)) if (live.has(key)) kept[key] = marks[key];
    draftMarksWrite(kept);
  }
  draftArm();
}
// what a tray square needs to stand again, and nothing of the file itself
function draftFile(it){
  return { url: it.url, name: it.name, kind: it.kind, ext: it.ext, total: it.total };
}
function draftCardOf(el){
  if (typeof els !== "object" || !els) return null;
  return Object.keys(els).find(id => els[id] === el) || null;
}
// the row and the uploaded files of a built card, written down. a kept file
// this page's tray has never held stays kept: the Mac board's files are not
// handed to its phone view, and typing there must not lose them. of the Mac
// board and its phone view only the one on screen writes, since the other's
// rows can be empty or behind until the next hand over
function draftSave(id){
  if (globalThis.macPhoneInactive) return;
  const el = typeof els === "object" && els ? els[id] : null;
  if (!el || !el.ta) return;
  const own = (el.trayItems || []).filter(it => it.state === "done" && it.url);
  const held = el.trayHeld || new Set();
  const other = (draftOf(id)?.files || []).filter(f => !held.has(f.url) && !own.some(it => it.url === f.url));
  draftPut(id, draftWords(el), [...other, ...own.map(draftFile)]);
  draftTouch(id);
}
// the words a card's draft holds: its unsent sends ahead of what its row holds now
function draftWords(el){
  return [...draftUnsent(el), el.ta.value].filter(text => String(text).trim()).join("\n\n");
}
// the words of the Mac board's sends the board has not confirmed: on their way,
// or held under the fail mark. they live in the page alone (sentLaunch), so the
// draft keeps them, ahead of the row's own words, until the board has them, and
// a reload gives them back in the row. the phone's sent list holds only what
// the board confirmed; its own unsent messages are its operations' to keep
function draftUnsent(el){
  return [...(el.sentItems || []).filter(sentUndelivered), ...(el.sentHeld || [])].filter(m => !m.durable && !m.pick).map(m => m.text);
}
// a card just built takes its kept draft back: the words, when the row is
// empty, with the caret at their end, and the files into its tray. nothing is
// focused, scrolled or opened
function draftRestore(el, id){
  const kept = draftOf(id);
  if (!el || !kept) return;
  if (!el.ta.value && kept.text){
    el.ta.value = kept.text;
    try { el.ta.setSelectionRange(kept.text.length, kept.text.length); } catch (e) {}
  }
  trayRestore(el, kept.files);
  el.tick();
}
// ---- the draft on the board ------------------------------------------------------
// the words of a card's draft are also kept on the board, one copy a card, so the
// phone and the Mac board show each other's. the words only: a file stays on the
// device that uploaded it. nothing here is live. a device sends its words after
// they have been left alone for DRAFT_PUSH_MS (at once when a page is put away
// or the card is left, and soon after a row is emptied, which is how a send
// clears the draft on the other device), and takes the board's when a card is
// opened, a page comes back to the front or a page loads
//
// every version of a draft carries a stamp, the time the device that wrote it
// changed it last. the board keeps the newer stamp and never an older one, and a
// device takes the board's version only when its stamp is newer than its own and
// the row is not being typed in: not changed here within DRAFT_PUSH_MS, not
// holding words the draft has not saved (a hand over from the Mac's phone view),
// not holding sends the board has not confirmed, not listening. a row typed in
// is never replaced, and its words, being the newest, replace the board's. a
// device stamps a change no earlier than the stamp of the version it last saw,
// so a clock that runs behind the other device's never puts a change before it.
// a draft saved before this had no stamp: it is the oldest there is, so it goes
// up to a board that holds none and is joined with one that does (draftTake)
//
// kept apart from the drafts themselves, in this browser's localStorage, one
// entry a card: { text, at, sent }, the words a stamp belongs to, the stamp of
// this device's last change to them, and the stamp of the version the board is
// known to hold (what was sent or taken last). at above sent is a change the
// board has not been given
const DRAFT_MARKS = "composedraftsync";
const DRAFT_PUSH_MS = 10000;    // a draft's quiet before it goes to the board
const DRAFT_CLEAR_MS = 1000;    // an emptied row's, so the other device is not offered the words that were sent
const DRAFT_RETRY_MS = 30000;   // the board did not answer: the call is made again after this
let draftMarkMemory = {};   // the same map, for a browser that will not keep it
let draftLive = null;   // the cards on the board, as the page last said (draftKeep)
let draftTimer = null;
let draftArmed = false;
let draftRunning = false;
let draftAgain = null;   // a pass asked for while one ran: whether it pulls, and for which card alone
const draftTyped = new Map();   // card -> when this page last changed its draft
let marksParsed = null;
let marksHeld = null;
let marksDirty = false;
function draftMarksRead(){
  if (marksHeld) return marksHeld;
  let raw;
  try { raw = localStorage.getItem(DRAFT_MARKS); } catch (e) { return draftMarkMemory; }
  marksParsed = draftStoreRead(raw, marksParsed);
  if (draftBatching) marksHeld = marksParsed.kept;
  return marksParsed.kept;
}
function draftMarksWrite(all){
  draftMarkMemory = all;
  if (draftBatching){ marksHeld = all; marksDirty = true; return; }
  draftMarksStore(all);
}
function draftMarksStore(all){
  try {
    if (Object.keys(all).length){
      const raw = JSON.stringify(all);
      localStorage.setItem(DRAFT_MARKS, raw);
      marksParsed = { raw, kept: all };
    } else localStorage.removeItem(DRAFT_MARKS);
  } catch (e) {}
}
// run a pass over many drafts, reading each store once and writing each that changed once, at the
// end of it, however it ends
function draftBatch(run){
  if (draftBatching) return run();
  draftBatching = true;
  try { return run(); } finally {
    draftBatching = false;
    const drafts = draftsDirty ? draftsHeld : null, marks = marksDirty ? marksHeld : null;
    draftsHeld = marksHeld = null;
    draftsDirty = marksDirty = false;
    if (drafts) draftsStore(drafts);
    if (marks) draftMarksStore(marks);
  }
}
// a card's mark, or null when it has none or one that does not add up
function draftMarkOf(id){
  const mark = draftMarksRead()[id];
  if (!mark || typeof mark.text !== "string" || typeof mark.at !== "number" || typeof mark.sent !== "number") return null;
  return mark;
}
// the card's draft as a version. words that differ from the mark's are a change, stamped now. a
// change the page made (here) is the newest there is; one found under it, left by a page of
// an older version or a draft saved before there were marks, is stamped as old as can be
function draftMark(id, here){
  const key = String(id == null ? "" : id);
  const mark = draftMarkOf(key);
  const words = draftOf(key)?.text || "";
  if (mark ? mark.text === words : !words) return mark;
  const stamp = here || mark ? Math.max(Date.now(), mark ? Math.max(mark.at, mark.sent) + 1 : 0) : 1;
  const next = { text: words, at: stamp, sent: mark ? mark.sent : 0 };
  draftMarksWrite({ ...draftMarksRead(), [key]: next });
  if (here) draftTyped.set(key, Date.now());
  return next;
}
// the page changed the card's draft (draftSave, draftClear): when a change is the board's to be
// given, the trip waits for the row to be left alone
function draftTouch(id){
  if (globalThis.macPhoneInactive) return;
  const mark = draftMark(id, true);
  if (mark && mark.at > mark.sent) draftAsk(mark.text ? DRAFT_PUSH_MS : DRAFT_CLEAR_MS);
}
function draftAsk(ms){
  if (!draftLive) return;
  if (draftTimer !== null) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { draftTimer = null; draftSync(false); }, ms);
}
// the cards whose draft the board has not been given the latest of
function draftDirty(){
  return draftBatch(() => {
    const keys = new Set([...Object.keys(draftsRead()), ...Object.keys(draftMarksRead())]);
    return [...keys].filter(key => {
      if (!draftLive?.has(key)) return false;
      const mark = draftMark(key);
      return !!mark && mark.at > mark.sent;
    });
  });
}
// the listeners that start the trips, once, at the first reading of the board
function draftArm(){
  if (draftArmed || typeof fetch !== "function" || typeof document?.addEventListener !== "function") return;
  draftArmed = true;
  document.addEventListener("visibilitychange", () => { if (document.hidden) draftFlush(); else draftSync(true); });
  if (typeof addEventListener === "function"){
    addEventListener("pagehide", draftFlush);
    addEventListener("focus", () => draftSync(true));
  }
  draftSync(true);
}
// everything this device has changed goes up now, with no wait for the answers: the page is going
// out of sight, where a trip that waited would not finish
function draftFlush(){
  if (!draftLive || globalThis.macPhoneInactive) return;
  for (const id of draftDirty()) draftPush(id, true);
}
// one pass with the board: what this device changed goes up, and, when pull says so, the board's
// drafts come down. a pass asked for during another follows it. the other view of the Mac
// board is not on show, and says nothing
// (only: the one card a pull asks the board for, the card a step has opened; none asks for every card)
async function draftSync(pull, only){
  if (!draftLive || typeof fetch !== "function" || globalThis.macPhoneInactive) return;
  const card = pull && only ? String(only) : undefined;
  if (draftRunning){
    const was = draftAgain;
    // two passes that name different cards, or one that names none, become one pass for every card
    draftAgain = { pull: !!(was?.pull || pull), only: !was?.pull ? card : !pull ? was.only : was.only === card ? card : undefined };
    return;
  }
  draftRunning = true;
  let reached = true;
  try {
    for (const id of draftDirty()) if (!await draftPush(id)) reached = false;
    if (pull && reached) reached = await draftPull(card);
  } finally {
    draftRunning = false;
  }
  if (!reached) draftAsk(DRAFT_RETRY_MS);
  const again = draftAgain;
  draftAgain = null;
  if (again !== null) draftSync(again.pull, again.only);
}
// the card's draft, given to the board. false when the board could not be asked, which is asked again
// later; a board that refuses it has said it does not want it, and that is the end of it
async function draftPush(id, keepalive){
  if (isStandIn(id) && !standMade.has(id)) return true;   // the card is not made yet: its words wait on the page (standLanded)
  const sent = draftMark(id);
  if (!sent || sent.at <= sent.sent) return true;
  const body = JSON.stringify({ text: sent.text, at: sent.at });
  let board;
  try {
    const res = await fetch("/draft?box=" + encodeURIComponent(id), { method: "POST", body, keepalive: !!keepalive && body.length < 60000 });
    if (res.status >= 500) return false;
    board = res.ok ? (await res.json()).draft : undefined;
  } catch (e) { return false; }
  if (!board || typeof board.text !== "string" || !(board.at > 0)) return true;
  if (board.text === sent.text && board.at <= sent.at){
    // kept as sent (a stamp far ahead of the board's clock comes back cut), unless the row has
    // changed again since, which is then the next change to give
    const now = draftMarkOf(id);
    if (now) draftMarksWrite({ ...draftMarksRead(), [id]: now.at === sent.at ? { ...now, at: board.at, sent: board.at } : { ...now, sent: Math.max(now.sent, board.at) } });
  } else draftTake(id, board);
  return true;
}
// every draft the board holds, or one card's when it is named, offered to this device. false when the
// board could not be asked. a board that does not know the card alone answers every draft, which
// is then taken all the same
async function draftPull(only){
  let held;
  try {
    const res = await fetch(only ? "/drafts?box=" + encodeURIComponent(only) : "/drafts");
    if (res.status >= 500) return false;
    held = res.ok ? (await res.json()).drafts : undefined;
  } catch (e) { return false; }
  if (!held || typeof held !== "object") return true;
  const all = held;
  draftBatch(() => {
    for (const id of Object.keys(all)){
      const board = all[id];
      if (draftLive?.has(id) && board && typeof board.text === "string" && board.at > 0) draftTake(id, board);
    }
  });
  return true;
}
// why a card's row is not to be written over now: "typing" when this page changed it within the
// quiet the board waits for, and "held" when it holds words the draft has not saved, sends the
// board has not confirmed or the words speech to text is still putting in
function draftHeld(el, id){
  const typed = draftTyped.get(id);
  if (typed !== undefined && Date.now() - typed < DRAFT_PUSH_MS) return "typing";
  if (!el || !el.ta) return "";
  if (draftUnsent(el).length || draftWords(el) !== (draftOf(id)?.text || "")) return "held";
  if (typeof speechHeard === "function" && speechHeard(id)) return "held";
  return "";
}
// a version the board holds for a card, offered to this device. it is taken when its stamp is newer
// than this device's own, and not while the row is being typed in; the words go into the store
// first and the row after, so what the row then tells nobody is no change
function draftTake(id, board){
  const mark = draftMark(id);
  if (mark && (board.at < mark.at || (board.at === mark.at && board.text === mark.text))){
    if (board.at === mark.at && mark.sent < board.at) draftMarksWrite({ ...draftMarksRead(), [id]: { ...mark, sent: board.at } });
    return;
  }
  const el = typeof els === "object" && els ? els[id] : null;
  const held = draftHeld(el, id);
  if (held){
    // words typed here are the newest there are, so they stand and go up in place of the board's
    if (held === "typing" && mark){
      draftMarksWrite({ ...draftMarksRead(), [id]: { ...mark, at: Math.max(mark.at, board.at + 1) } });
      draftAsk(DRAFT_PUSH_MS);
    }
    return;
  }
  const local = draftOf(id)?.text || "";
  // a draft saved before there were stamps (stamp 1, never sent) meeting a different draft on
  // the board is joined with it, the board's words, a blank line, then these, and the joined
  // draft goes up; when one holds the other, the longer stands. nothing typed before the
  // update is lost to the other device's draft
  const old = !!mark && mark.at === 1 && mark.sent === 0 && !!local && !!board.text && local !== board.text;
  const text = !old ? board.text : local.includes(board.text) ? local : board.text.includes(local) ? board.text : board.text + "\n\n" + local;
  const same = text === local;
  if (!same) draftPut(id, text, draftOf(id)?.files || []);
  if (old && text !== board.text){
    draftMarksWrite({ ...draftMarksRead(), [id]: { text, at: Math.max(Date.now(), board.at + 1), sent: board.at } });
    draftAsk(DRAFT_CLEAR_MS);
  } else draftMarksWrite({ ...draftMarksRead(), [id]: { text: board.text, at: board.at, sent: board.at } });
  if (same || !el || !el.ta) return;
  el.ta.value = text;
  try { el.ta.setSelectionRange(text.length, text.length); } catch (e) {}
  el.tick();
}
// ---- pictures the board could not hand over -----------------------------------
// a phone's connection drops and returns under the app all the time, and a
// picture asked for just then fails once and stays failed: the browser never
// asks again by itself, and a row, a card and a reply keep their element for as
// long as the page is open. so the page does the asking. a failed picture is
// asked for again a little later, three times, and again whenever the app comes
// back to the front or the phone is back online. the Omni art on a ticket or a
// card is out of sight while it is failed, so no broken-image box is ever drawn
// there, and shows when it has loaded; a picture in a card's words stays where
// it is in the text. watchPictures is started once by the page
const PICTURE_RETRY_MS = [3000, 10000, 30000];
const PICTURES = ".cardmd img[src], img.omni-art, img.omni-card-art";
const PICTURES_HIDDEN = "img.omni-art, img.omni-card-art";
function watchPictures(){
  const failed = new Set();        // pictures that have failed and have not loaded since
  const tries = new WeakMap();     // a picture -> the address and the asks made of it
  const ask = image => {
    if (image.isConnected === false){ failed.delete(image); return; }
    if (image.hasAttribute("srcset")) return;
    const src = image.getAttribute("src");
    if (!src) return;
    image.removeAttribute("src");
    image.src = src;
  };
  const ours = e => {
    const image = e.target;
    return image && image.tagName === "IMG" && image.matches(PICTURES) ? image : null;
  };
  document.addEventListener("error", e => {
    const image = ours(e);
    if (!image) return;
    failed.add(image);
    if (image.matches(PICTURES_HIDDEN)) image.style.display = "none";
    const src = image.getAttribute("src");
    let kept = tries.get(image);
    if (!kept || kept.src !== src){ kept = { src, n: 0 }; tries.set(image, kept); }
    if (kept.n >= PICTURE_RETRY_MS.length) return;
    setTimeout(() => { if (failed.has(image)) ask(image); }, PICTURE_RETRY_MS[kept.n++]);
  }, true);
  document.addEventListener("load", e => {
    const image = ours(e);
    if (!image) return;
    failed.delete(image);
    tries.delete(image);
    if (image.matches(PICTURES_HIDDEN)) image.style.display = "";
  }, true);
  const wake = () => {
    for (const image of [...failed]){
      if (image.isConnected === false){ failed.delete(image); continue; }
      tries.delete(image);
      ask(image);
    }
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
  window.addEventListener("pageshow", wake);
  window.addEventListener("online", wake);
}
function omniArt(info, cls){
  const image = h("img", cls);
  image.src = info.src;
  image.alt = "";
  image.draggable = false;
  image.dataset.variant = String(info.variant);
  image.setAttribute("aria-hidden", "true");
  return image;
}
// The card itself reads "Omni Card #N" while the ticket rows keep the stored
// "Omni Ticket #N", so the two teach a ticket and a card apart. Only the words
// on the card change: the stored title, the numbering and identity all stay
// the canonical ones.
function omniCardTitle(title){
  const info = omniTicket(title);
  return info ? "Omni Card #" + info.number : String(title == null ? "" : title);
}
// The words that ask the board for an Omni ticket, kept character for character
// with the server's _omni_entry so the page and the board can never read one
// title two ways. The title's first line, cut at 80 characters the way a stored
// title is, is split on white space, lowercased and read as a set of words, and
// it asks only when that set is exactly {omni}, {omni, card} or {omni, ticket},
// or one of the last two with one number, written N or #N: a whole number from
// 1 with no leading zero, no larger than a script holds exactly. Order and
// repeats do not matter, so "ticket omni" asks too; any other word, a second
// number or a bare {omni, N} does not.
const OMNI_MAX = Number.MAX_SAFE_INTEGER;
const OMNI_BREAK = /[\n\r\v\f\x1c\x1d\x1e\x85\u{2028}\u{2029}]/u;
const OMNI_SPACE = /[\t\n\v\f\r \xa0\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}]+/u;
const OMNI_NUMBER = /^#?([1-9][0-9]*)$/;
function omniEntry(text){
  const line = String(text == null ? "" : text).split(OMNI_BREAK)[0].slice(0, 80);
  const words = new Set(line.toLowerCase().split(OMNI_SPACE).filter(Boolean));
  if (!words.delete("omni")) return false;
  let kinds = 0, numbers = 0;
  for (const word of words){
    const match = OMNI_NUMBER.exec(word);
    if (word === "card" || word === "ticket") kinds++;
    else if (match && Number(match[1]) <= OMNI_MAX) numbers++;
    else return false;
  }
  return kinds <= 1 && numbers <= (kinds ? 1 : 0);
}
// the number the board gives the next Omni ticket in a lane, counted the way
// the server counts it: the highest canonical number already there, plus one.
// the card shows it the moment the word is committed, and the next reading of
// the board writes the server's own number over it should the two differ
function omniNextNumber(boxes, project){
  let top = 0;
  for (const b of boxes || []){
    if ((b.project || "facilitator") !== project) continue;
    const info = omniTicket(b.title);
    if (info && info.number > top) top = info.number;
  }
  return top + 1;
}
// what a committed title does to the card's Omni face: dir is "in" as the card
// becomes Omni and "out" as it stops being one, and sweep is false where the
// reader asked for reduced motion, so the face simply changes. a name left as
// it was, or one that keeps the card on the side it was on, asks for nothing
function omniRetitle(wasOmni, shown, typed, reduced){
  const name = String(typed == null ? "" : typed).trim();
  if (!name || name === shown) return null;
  const becomes = omniEntry(name);
  const dir = becomes && !wasOmni ? "in" : !becomes && wasOmni ? "out" : null;
  return dir ? { dir, sweep: !reduced } : null;
}
// Keep an expanded card in step when an inline rename crosses into or out of
// the canonical Omni title. Ticket-list rows rebuild on title changes already.
// a sweep in flight owns the card's face until it lands, so a reading that
// arrives meanwhile is kept for it and drawn once the light has passed
function syncOmniCard(el, b){
  if (!el || !el.box || !el.titleEl) return null;
  if (el.omniSweep){ el.omniSweep.latest = b; return omniTicket(b && b.title); }
  return paintOmniCard(el, b);
}
function paintOmniCard(el, b){
  const info = omniTicket(b && b.title);
  el.box.classList.toggle("omni-card", !!info);
  if (el.toc) el.toc.classList.toggle("omni-card", !!info);
  const head = el.titleEl.parentNode;
  let image = head && head.querySelector(".omni-card-art");
  if (!info){ if (image) image.remove(); return null; }
  if (!image){ image = omniArt(info, "omni-card-art"); head.insertBefore(image, el.titleEl); }
  image.src = info.src;
  image.dataset.variant = String(info.variant);
  return info;
}
function appendOmniRowArt(row, inner, b){
  const info = omniTicket(b && b.title);
  if (!info) return null;
  row.classList.add("omni-ticket");
  inner.appendChild(omniArt(info, "omni-art"));
  return info;
}

// ---- the Omni sweep ------------------------------------------------------------
// sunlight crosses the whole card on its diagonal as a committed title makes it
// an Omni card, from the bottom left corner to the top right, and a glint
// tings on that corner the moment the light reaches it. a card leaving Omni
// takes the same light back the other way, top right to bottom left, with no
// glint. the title's words and the art change under the light, in the frame
// its centre passes them. the light itself is drawn by the page's .omni-sweep
// rule and the glint by its .omni-glint; this moves the one and places the other
const OMNI_SWEEP_MS = 600;
// how far the light reaches either side of its centre, on the sweep's own 0..1
// measure: the page's widest falloff, so the run starts and ends with none of it on the card
const OMNI_SWEEP_REACH = 0.24;
const OMNI_GLINT_MS = 300;   // the page's omni-glint keyframes run this long
// ease in and out on a half cosine: quick through the middle, soft at both
// ends, and never past where it is going
function omniEase(x){ return (1 - Math.cos(Math.PI * Math.min(Math.max(x, 0), 1))) / 2; }
// where a point stands on the sweep: 0 at the card's bottom left corner, 1 at
// its top right, and one value along every line parallel to the other diagonal,
// which is exactly how a "to top right" gradient lays out its stops
function omniSweepSpot(frame, x, y){
  return ((x - frame.left) / frame.width + (frame.bottom - y) / frame.height) / 2;
}
// the light's centre at ms into the sweep, run backward on the way out
function omniSweepAt(ms, dir){
  const k = omniEase(ms / OMNI_SWEEP_MS);
  return -OMNI_SWEEP_REACH + (dir === "out" ? 1 - k : k) * (1 + 2 * OMNI_SWEEP_REACH);
}
function omniSweepPassed(at, spot, dir){ return dir === "out" ? at <= spot : at >= spot; }
// the point the glint sits on: the card's top right corner, moved in along the
// diagonal onto the rounded edge itself, where the corner's curve crosses it
function omniGlintPoint(rect, radius){
  const inset = (radius || 0) * (1 - Math.SQRT1_2);
  return { x: rect.right - inset, y: rect.top + inset };
}
// the ting on the card's corner. the card is the frame the page draws it in,
// its main; the glint hangs off the body at that corner's place on the screen,
// so the card's own rounded clip cannot cut the rays that reach past its edge.
// it pops, holds and shrinks away on the page's keyframes, then takes itself away
function omniGlint(el, frame){
  const card = (el.box.closest && el.box.closest("main")) || null;
  const rect = card ? card.getBoundingClientRect() : frame;
  const radius = card && typeof getComputedStyle === "function"
    ? parseFloat(getComputedStyle(card).borderTopRightRadius) || 0 : 0;
  const point = omniGlintPoint(rect, radius);
  const glint = h("div", "omni-glint");
  glint.innerHTML = "<i></i><i></i>";   // the two diagonal rays; the long cross is its own ::before and ::after
  glint.style.left = point.x + "px";
  glint.style.top = point.y + "px";
  document.body.appendChild(glint);
  const gone = () => glint.remove();
  glint.addEventListener("animationend", gone);
  setTimeout(gone, OMNI_GLINT_MS + 200);   // a page out of sight runs no animation to end
  return glint;
}
// a title where the change is seen: the middle of its words, together with the
// art beside them when there is art
function omniTitleCentre(t, art){
  let r = t.getBoundingClientRect();
  if (t.firstChild && typeof document.createRange === "function"){
    const rg = document.createRange();
    rg.selectNodeContents(t);
    const words = rg.getBoundingClientRect();
    if (words.width && words.height) r = words;
  }
  let { left, top, right, bottom } = r;
  const a = art && art.getBoundingClientRect();
  if (a && a.width){
    left = Math.min(left, a.left); top = Math.min(top, a.top);
    right = Math.max(right, a.right); bottom = Math.max(bottom, a.bottom);
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}
// the card's title on the sweep's measure
function omniTitleSpot(el, frame){
  const head = el.titleEl.parentNode;
  const c = omniTitleCentre(el.titleEl, head && head.querySelector(".omni-card-art"));
  return omniSweepSpot(frame, c.x, c.y);
}
// the card's words and art as one Omni state. the outline keeps the title as
// it is stored; the words are left alone while the reader is typing in them
function omniFace(el, title){
  if (!el.titleEl.isContentEditable){ el.titleEl.textContent = omniCardTitle(title); fitTitle(el.titleEl); }
  if (el.tocTitle) el.tocTitle.textContent = title;
  return paintOmniCard(el, { title });
}

// ---- the ticket's sweep ----------------------------------------------------------
// the card's row in the ticket list takes the same light in the same frames,
// with no glint, and changes to its Omni name and art, or back, as the light
// passes its own title. the list redraws its rows from each reading of the
// board, so the sweep finds them again every frame by the id each page marks
// them with, lays the light back on a row drawn afresh and puts on it the face
// the light has reached. a row with no size, not drawn or out of the page's
// layout, simply takes the face it ends on
function omniRows(id){
  return [...document.querySelectorAll(".trow")].filter(row => row.dataset && row.dataset.id === id);
}
// a row's place on the sweep. its light is laid at 45 degrees, so a point's
// value is how far it has come along that direction: 0 at the bottom left
// corner, 1 at the top right, the same run a "45deg" gradient lays its stops on
function omniRowSpot(frame, x, y){
  return ((x - frame.left) + (frame.bottom - y)) / (frame.width + frame.height);
}
// a row's words and art as one Omni state, the way appendOmniRowArt draws it.
// the row reads the stored title, Omni Ticket #N, where the card reads Omni Card #N
function omniRowFace(row, title){
  const inner = row.querySelector(".trowin"), ttl = inner && inner.querySelector(".ttl");
  if (!ttl) return;
  const info = omniTicket(title);
  row.classList.toggle("omni-ticket", !!info);
  if (ttl.textContent !== title) ttl.textContent = title;
  let art = inner.querySelector(".omni-art");
  if (!info){ if (art) art.remove(); return; }
  if (!art){ art = omniArt(info, "omni-art"); inner.insertBefore(art, ttl); }
  if (art.dataset.variant !== String(info.variant)){ art.src = info.src; art.dataset.variant = String(info.variant); }
}
function omniRowsFace(id, title){ for (const row of omniRows(id)) omniRowFace(row, title); }
// the title a sweep ends on: becoming Omni, the board's own number once a
// reading has brought it and the page's count of it until then
function omniSweepTo(run){ return omniSweepFresh(run) ? run.latest.title : run.title; }
// one frame of the rows' light, at the light's place `at`
function omniRowsStep(run, at){
  for (const row of omniRows(run.id)){
    const frame = row.getBoundingClientRect();
    let light = row.querySelector(".omni-sweep");
    if (!frame.width || !frame.height){ if (light) light.remove(); omniRowFace(row, omniSweepTo(run)); continue; }
    if (!light){ light = h("div", "omni-sweep"); row.appendChild(light); }
    light.style.setProperty("--omni-p", at.toFixed(4));
    if (!run.rowCrossed){
      const inner = row.querySelector(".trowin"), ttl = inner && inner.querySelector(".ttl");
      const c = ttl && omniTitleCentre(ttl, inner.querySelector(".omni-art"));
      if (c && omniSweepPassed(at, omniRowSpot(frame, c.x, c.y), run.dir)) run.rowCrossed = true;
    }
    omniRowFace(row, run.rowCrossed ? omniSweepTo(run) : run.rowFrom);
  }
}
function omniRowsEnd(run){
  for (const row of omniRows(run.id)){
    const light = row.querySelector(".omni-sweep");
    if (light) light.remove();
    omniRowFace(row, omniSweepTo(run));
  }
}
// a committed name, carried onto the card's face: lit where a card crosses into
// or out of Omni, at once where the reader asked for reduced motion or where
// the card is not laid out. a title that asks for Omni shows the lane's next
// number, whatever number was typed with it, since that is the number the board gives
function omniRetitleCard(id, shown, name){
  const el = els[id];
  if (!el || !el.box || !el.titleEl) return;
  omniSweepEnd(el);   // a sweep still running lands first
  const reduced = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const plan = omniRetitle(el.box.classList.contains("omni-card"), shown, name, reduced);
  let title = name;
  if (omniEntry(name)){
    const b = stateBoxOf(id);
    title = "Omni Ticket #" + omniNextNumber(lastState && lastState.boxes, (b && b.project) || "facilitator");
  }
  const land = () => { omniFace(el, title); omniRowsFace(id, title); };
  if (!plan){ if (omniTicket(title)) land(); return; }
  if (!plan.sweep || !omniSweep(el, id, plan.dir, title)) land();
}
function omniSweep(el, id, dir, title){
  if (typeof requestAnimationFrame !== "function") return false;
  const light = h("div", "omni-sweep");
  light.style.setProperty("--omni-p", String(omniSweepAt(0, dir)));
  el.box.appendChild(light);
  const frame = light.getBoundingClientRect();
  if (!frame.width || !frame.height){ light.remove(); return false; }
  const spot = omniTitleSpot(el, frame);
  // the row starts from the title the board last gave it
  const was = stateBoxOf(id);
  const run = el.omniSweep = { id, dir, title, light, latest: null, crossed: false, glint: null,
                               rowFrom: was ? String(was.title || "") : "", rowCrossed: false,
                               start: null, frame: 0, timer: 0 };
  const tick = now => {
    if (el.omniSweep !== run) return;
    if (run.start == null) run.start = now;
    const ms = now - run.start;
    const at = omniSweepAt(ms, dir);
    light.style.setProperty("--omni-p", at.toFixed(4));
    if (!run.crossed && omniSweepPassed(at, spot, dir)) omniSweepCross(el, run);
    omniRowsStep(run, at);
    // the light's centre has reached the top right corner: the way in ends on a ting
    if (dir === "in" && !run.glint && at >= 1) run.glint = omniGlint(el, frame);
    if (ms >= OMNI_SWEEP_MS) omniSweepEnd(el);
    else run.frame = requestAnimationFrame(tick);
  };
  run.frame = requestAnimationFrame(tick);
  // a page out of sight draws no frames, and the card still has to land
  run.timer = setTimeout(() => { if (el.omniSweep === run) omniSweepEnd(el); }, OMNI_SWEEP_MS + 250);
  return true;
}
// a reading that arrived during the sweep speaks for the card only when it is
// already on the side the sweep is taking the card to. one fetched before the
// board had the new name would put the old face back under the light
function omniSweepFresh(run){
  return !!(run.latest && (!!omniTicket(run.latest.title)) === (run.dir === "in"));
}
function omniSweepCross(el, run){
  run.crossed = true;
  omniFace(el, omniSweepTo(run));
}
function omniSweepEnd(el){
  const run = el && el.omniSweep;
  if (!run) return;
  if (!run.crossed) omniSweepCross(el, run);
  el.omniSweep = null;
  if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(run.frame);
  clearTimeout(run.timer);
  run.light.remove();
  omniRowsEnd(run);
  if (omniSweepFresh(run)) omniFace(el, run.latest.title);
}
// The ready-to-test marker's display gate. The board keeps a durable per-card
// flag (b.testing); it paints only while the card is actually awaiting the
// reader, so a card that returns to work, queues or is done keeps its own
// colour. A parked card that still awaits the reader qualifies through queueState.
function testReady(b){ return !!(b && b.testing) && queueState(b) === "yours"; }
// ---- unfolding the ready-to-test fold ------------------------------------------
// the fold is the whole of the marker, so unfolding a ticket is lowering it: the
// page asks the board for /testing v=0, the route the agent lowers it by, and
// draws what the board answers. two ways ask it, a click on the folded corner
// and control+u on the selected card, and only while the ticket wears the fold.
// the folded corner is the top right --fold square of the row's border box, the
// flap and the cut corner beside it together. x is measured in from the row's
// right edge and y down from its top
function foldHit(x, y, fold){ return fold > 0 && x >= 0 && y >= 0 && x <= fold && y <= fold; }
function onFold(row, e){
  if (!row || !row.classList.contains("testc")) return false;
  const r = row.getBoundingClientRect();
  const fold = parseFloat(getComputedStyle(row).getPropertyValue("--fold")) || 0;
  return foldHit(r.right - e.clientX, e.clientY - r.top, fold);
}
function unfoldTicket(id){
  return fetch("/testing?box=" + encodeURIComponent(id) + "&v=0", { method: "POST" })
    .catch(() => {}).then(() => poll());
}
// control+u's one path on either page: the selected card, when the key comes
// from where the section chords may come from and the card wears the fold.
// true means the board was asked
function unfoldSelected(e, id, el){
  if (!id || !el || !sectionChordSource(e.target, el)) return false;
  const b = lastState?.boxes.find(x => x.id === id);
  if (!testReady(b)) return false;
  e.preventDefault();
  unfoldTicket(id);
  return true;
}
// the strict await of the bar count and auto-select: pending vetoes it, and
// so does work in flight, claimed or registered; green outranks the ball
function awaitsYou(b){
  const s = cardState(b);
  // done/parked and work-in-flight are all folded into the state; a still-new
  // card only awaits you when the ball sits with you, and pending vetoes the
  // strict await either way
  return (s === "yours" || (s === "new" && b.ball === "you")) && !(b.pending > 0);
}
// ---- the chosen view, one per project ----------------------------------------
// doing, docked, deferred and done choose a view of one project's cards, so the choice
// belongs to that project and not to the page. it used to be a single variable
// the whole page shared, which is why picking done in one project opened every
// other project on done as well. it is kept per lane now, written the moment a
// button is pressed and read again wherever the list is drawn or walked, so a
// project nobody has chosen a view for opens on doing.
//
// the record is this browser's own, kept the way the open tab ("activeproj") and
// the small card ("minibox.<lane>") already are, so a reload puts each project
// back on the view it was left on rather than on another project's view. only
// the four names below are ever written or believed: anything else found in
// storage counts as no choice at all, and so does anything a lane id borrowed
// from the record's own object (a lane may legitimately be called "constructor"):
// every answer is checked against the four before it is given.
const TICKET_VIEWS = ["todo", "docked", "deferred", "done"];
function ticketPageOf(view){ return view === "deferred" || view === "done" ? 1 : 0; }
// the section a step of 1 or -1 from view lands on, in the order the four are
// drawn; null past either end, since the list does not wrap
function adjacentTicketView(view, step){
  return TICKET_VIEWS[TICKET_VIEWS.indexOf(view) + step] || null;
}
let tikNamesProject = null, tikNamesView = null, tikNamesPage = 0, tikNamesReturn = null;
function cancelTicketNamesReturn(){
  clearTimeout(tikNamesReturn);
  tikNamesReturn = null;
}
// A name selection commits a list. Paging the names never does.
function chooseTicketNames(view){
  cancelTicketNamesReturn();
  tikNamesProject = activeProject;
  tikNamesView = view;
  tikNamesPage = ticketPageOf(view);
}
function slideTicketNames(page){
  paintViewTabs();
  const arrow = document.getElementById(page ? "tik-page" : "tik-page-back");
  if (chipOff(arrow)) return;
  cancelTicketNamesReturn();
  tikNamesPage = page;
  paintViewTabs();
  if (tikNamesPage === 1){
    const project = activeProject;
    tikNamesReturn = setTimeout(() => {
      tikNamesReturn = null;
      if (activeProject !== project) return;
      tikNamesPage = 0;
      paintViewTabs();
    }, 30000);
  }
}
const TICKET_VIEW_KEY = "tikview.";   // + the lane's own id, which is never parsed back out
const ticketViews = {};               // lane id -> the view chosen for it
let ticketViewRevision = 0;           // an explicit list choice cancels a send's pending follow
function ticketViewOf(project){
  if (!project) return TICKET_VIEWS[0];
  let view = ticketViews[project];
  if (!TICKET_VIEWS.includes(view)){
    try { view = localStorage.getItem(TICKET_VIEW_KEY + project); } catch (err) { view = null; }
    view = TICKET_VIEWS.includes(view) ? view : TICKET_VIEWS[0];
    ticketViews[project] = view;
  }
  return view;
}
// one lane's choice, refused unless it is one of the four views
function setTicketViewOf(project, view){
  if (!project || !TICKET_VIEWS.includes(view)) return false;
  ticketViewRevision++;
  ticketViews[project] = view;
  try { localStorage.setItem(TICKET_VIEW_KEY + project, view); } catch (err) {}
  return true;
}
// the view of the project being looked at. everything that draws or walks the
// list reads it here, so a tab switch needs nothing carried across: the answer
// changes with the lane on its own
function curView(){ return ticketViewOf(activeProject); }
// Polls keep the independently paged names where they are. A different project
// or list reveals its selected name; only a name click cancels an idle return
// when the same list was already selected.
function paintViewTabs(){
  const view = curView();
  if (tikNamesProject !== activeProject || tikNamesView !== view) chooseTicketNames(view);
  const page = tikNamesPage;
  for (const name of TICKET_VIEWS){
    const b = document.getElementById("tv-" + name);
    if (b){
      b.classList.toggle("on", name === view);
      b.inert = ticketPageOf(name) !== page;
      b.setAttribute("aria-hidden", String(b.inert));
    }
  }
  const labels = document.getElementById("tiklabels");
  if (labels) labels.style.transform = "translateX(" + (-page * 100) + "%)";
  for (const [id, target] of [["tik-page-back", 0], ["tik-page", 1]]){
    const arrow = document.getElementById(id);
    if (!arrow) continue;
    const off = page === target;
    if (off) arrow.setAttribute("aria-disabled", "true");
    else arrow.removeAttribute("aria-disabled");
    arrow.tabIndex = off ? -1 : 0;
  }
}
// doing, docked, deferred and done are four adjacent sections of one horizontal sheet
// under the fixed, clipped well: section i rests at translateX(-i*100%). Pressing
// a tab to the right moves the sheet left so the next section enters from the
// right, pressing one to the left reverses it, and a two-section jump travels
// visibly across the middle section. Only #tiksheet moves; the labels, the pill
// and the well hold still. A poll, a project change and the first render place
// the sheet with no motion (moveTicketSheet(view, false)), and reduced motion
// jumps too; only a tab press animates. A press at rest reads the sheet's
// position and slides from there; a press while it travels joins the travel in
// flight (tikJoinTravel), so quick presses never pull the list back.
const TIK_TRAVEL_PER = 0.24, TIK_TRAVEL_MAX = 0.62;   // seconds per section, and the cap
const TIK_EASE = "cubic-bezier(.42,.06,.38,1)";       // the board's --gentle
const TIK_EASE_POINTS = [0.42, 0.06, 0.38, 1];        // TIK_EASE's points, for tikEase
const TIK_TURN_MS = 34;      // two frames: how soon a press's travel is on screen once its work is done
const TIK_STEP_MS = 8;       // the spacing of a joined travel's keyframes
let tikSheetAnim = null;
let tikTravel = null;   // the travel tikSheetAnim draws, null at rest
let tikShownView = null;      // the section the sheet rests at or is travelling to
let tikTravelIntent = null;   // set while a tab press commits, so a render does not jump the sheet
let tikShownOnly = false;     // set while a close draws (closeCardNow): the sections off screen wait
let tikBeforeDraw = null;   // a page's own work before the sheet draws sections: the phone marks its far rows (6-phone.ts)

// the sheet's live translateX in sections (1 == one section to the left), read
// off the composited transform so a redirect begins where the eye sees it
function tikSheetSection(sheet){
  const t = getComputedStyle(sheet).transform;
  const m = t && t.match(/matrix\(([^)]+)\)/);
  if (!m) return 0;
  const tx = parseFloat(m[1].split(",")[4]) || 0;
  const w = sheet.getBoundingClientRect().width || 1;
  return -tx / w;
}
// the sections the sheet draws are marked .tikon, from section `lo` to `hi`, and the sheet .tikcut
// from then on, so that the phone's stylesheet (m.html) keeps the others out of style and layout:
// the list's open and shut would otherwise restyle every row of all four. at rest that is the
// one section the sheet stands at, on a travel the ones it crosses. `grow` is a travel joined or
// turned round mid-way: the sections already drawn stay, and every one between them and `lo`
// to `hi` is drawn too. tikBeforeDraw, when a page sets it, runs first, while the sections
// about to be drawn are still out of layout
function tikDrawSections(sheet, lo, hi, grow = false){
  if (tikBeforeDraw) tikBeforeDraw(sheet);
  const panes = sheet.children;
  if (grow){
    for (let k = 0; k < panes.length; k++)
      if (panes[k].classList.contains("tikon")){ lo = Math.min(lo, k); hi = Math.max(hi, k); }
  }
  sheet.classList.toggle("tikcut", true);
  for (let k = 0; k < panes.length; k++) panes[k].classList.toggle("tikon", k >= lo && k <= hi);
}
function moveTicketSheet(view, animate){
  const sheet = document.getElementById("tiksheet");
  if (!sheet) return;
  const i = Math.max(0, TICKET_VIEWS.indexOf(view));
  const targetPct = -i * 100;
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!animate || reduce || typeof sheet.animate !== "function"){
    if (tikSheetAnim){ tikSheetAnim.cancel(); tikSheetAnim = null; }
    tikTravel = null;
    sheet.style.transform = "translateX(" + targetPct + "%)";
    tikShownView = view;
    tikDrawSections(sheet, i, i);
    return;
  }
  if (tikJoinTravel(sheet, i)){
    tikShownView = view;
    tikDrawSections(sheet, i, i, true);
    return;
  }
  const fromPct = -tikSheetSection(sheet) * 100;   // live, before the cancel below
  if (tikSheetAnim) tikSheetAnim.cancel();
  sheet.style.transform = "translateX(" + targetPct + "%)";   // the resting state after the run
  const dist = Math.abs(i - (-fromPct / 100)) || 1;
  const dur = Math.min(TIK_TRAVEL_MAX, TIK_TRAVEL_PER * dist) * 1000;
  tikDrawSections(sheet, Math.floor(Math.min(-fromPct / 100, i)), Math.ceil(Math.max(-fromPct / 100, i)));
  const anim = tikSheetAnim = sheet.animate(
    [{ transform: "translateX(" + fromPct + "%)" }, { transform: "translateX(" + targetPct + "%)" }],
    { duration: dur, easing: TIK_EASE });
  // the slide starts on the frame that first draws it, which the page learns later
  tikTravel = { from: -fromPct / 100, steps: [{ at: null, ms: dur, by: i + fromPct / 100, stop: Infinity }] };
  tikSheetEnds(anim);
  tikShownView = view;
}
function tikSheetEnds(anim){
  anim.addEventListener("finish", () => {
    if (tikSheetAnim !== anim) return;
    tikSheetAnim = null; tikTravel = null;
    const at = Math.max(0, TICKET_VIEWS.indexOf(tikShownView));
    const sheet = document.getElementById("tiksheet");
    if (sheet) tikDrawSections(sheet, at, at);
  });
}
// the board's ease (TIK_EASE) at progress p through a step: 0 before it, 1 after.
// the curve's x is found by halving, and its y read off there
function tikEase(p){
  if (!(p > 0)) return 0;
  if (p >= 1) return 1;
  const [x1, y1, x2, y2] = TIK_EASE_POINTS;
  const at = (a, b, s) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  let lo = 0, hi = 1;
  for (let k = 0; k < 40; k++){
    const s = (lo + hi) / 2;
    if (at(x1, x2, s) < p) lo = s; else hi = s;
  }
  return at(y1, y2, (lo + hi) / 2);
}
// where a travel has the sheet at time t, in sections. a step not yet drawn has
// not moved it
function tikTravelAt(travel, t){
  let x = travel.from;
  for (const s of travel.steps) if (s.at != null) x += s.by * tikEase((Math.min(t, s.stop) - s.at) / s.ms);
  return x;
}
// a press while the sheet travels. the slide runs off the page's main thread, so
// while a press redraws the board (tens of milliseconds on a full one) the screen
// keeps moving, but a read of the sheet's place inside the press gives where it
// stood when the press began: a new slide from that read pulled the list back by
// however far it had gone meanwhile, then set off again from a standstill.
// the travel is worked out from its own record instead, on
// the clock the slides run on, and drawn on as one slide from now. a press the
// same way adds its sections on top of the motion in flight, so the list only
// gains speed; a press the other way keeps the travel as it is until the press
// can be on screen and turns from there, both with the board's duration and ease
function tikJoinTravel(sheet, i){
  const travel = tikTravel, anim = tikSheetAnim;
  const now = document.timeline?.currentTime;
  if (!travel || !anim || anim.playState === "finished" || typeof now !== "number") return false;
  const first = travel.steps[0];
  if (first.at == null) first.at = typeof anim.startTime === "number" ? anim.startTime : now;
  const to = tikTravelAt(travel, Infinity);
  if (Math.abs(i - to) < 1e-6) return true;   // already on its way there
  // the first frame this press can change: its own work is done, and the next
  // frame or the one after draws it
  const turn = Math.max(now, performance.now() + TIK_TURN_MS);
  const here = tikTravelAt(travel, turn);
  if ((i - to) * (to - here) > 0){
    travel.steps.push({ at: turn, ms: Math.min(TIK_TRAVEL_MAX, TIK_TRAVEL_PER * Math.abs(i - to)) * 1000, by: i - to, stop: Infinity });
  } else {
    for (const s of travel.steps) s.stop = Math.min(s.stop, turn);
    const dist = Math.abs(i - here) || 1;
    travel.steps.push({ at: turn, ms: Math.min(TIK_TRAVEL_MAX, TIK_TRAVEL_PER * dist) * 1000, by: i - here, stop: Infinity });
  }
  const end = Math.max(...travel.steps.map(s => Math.min(s.stop, (s.at ?? now) + s.ms)));
  const span = Math.max(end - now, TIK_STEP_MS);
  const count = Math.ceil(span / TIK_STEP_MS);
  const frames = [];
  for (let k = 0; k <= count; k++)
    frames.push({ transform: "translateX(" + (-100 * tikTravelAt(travel, now + span * k / count)).toFixed(3) + "%)" });
  anim.cancel();
  sheet.style.transform = "translateX(" + (-i * 100) + "%)";   // the resting state after the run
  const next = tikSheetAnim = sheet.animate(frames, { duration: span, fill: "backwards" });
  next.startTime = now;   // on the travel's own clock, not the frame that first draws it
  tikSheetEnds(next);
  return true;
}
// the doing, docked, deferred and done sections filter the lane's pool. the arrow keys
// walk the current section's set, and each pane is drawn from its own section, so
// the four are computed by view rather than off the one current read
function viewFilterFor(b, view){
  const s = cardState(b);
  return view === "done" ? s === "done"
       : view === "deferred" ? s === "parked"
       : view === "docked" ? !!b.docked && s !== "done" && s !== "parked"
       : (!b.docked && s !== "done" && s !== "parked");
}
// the one section a card stands in, read off the very filter the four sections
// are drawn from, so a card's chips can never name a section its tab disagrees
// with. done outranks parked there, so a card the board holds both ways is done
function cardSection(b){ return TICKET_VIEWS.find(view => viewFilterFor(b, view)); }
// a section's cards, made once for the pool it filters (the pool is kept, so the section is as long as it is)
const viewKept = new WeakMap();
function viewPoolFor(state, view, real = false){
  const pool = poolOf(state, real);
  let kept = viewKept.get(pool);
  if (!kept) viewKept.set(pool, kept = new Map());
  let section = kept.get(view);
  if (!section) kept.set(view, section = Object.freeze(pool.filter(b => viewFilterFor(b, view))));
  return section;
}
function viewPool(state, real = false){ return viewPoolFor(state, curView(), real); }

// A reply returns a docked card to Doing. Keep the open card and its list
// together, but only after delivery AND a reading that shows the move. Until
// then the old list still contains the card. A different card, project or
// chosen list cancels the follow; merely paging the names does not.
let sentViewFollow = null;
function captureSentView(id){
  const b = lastState?.boxes.find(x => x.id === id);
  const project = activeProject, revision = ticketViewRevision;
  const eligible = selectedId === id && b?.project === project &&
    curView() === "docked" && cardSection(b) === "docked";
  // This callback is transient, including on a phone operation: JSON storage
  // omits functions, so a receipt after a reload cannot revive a view change.
  return () => {
    if (eligible && selectedId === id && activeProject === project &&
        ticketViewRevision === revision){
      sentViewFollow = { id, project, revision };
      // A reading can beat its send's acknowledgement. Ask the page to draw
      // that already-known move now instead of waiting for another poll.
      const current = lastState?.boxes.find(x => x.id === id);
      return !!current && cardSection(current) === "todo";
    }
    return false;
  };
}
function syncSentView(state){
  const follow = sentViewFollow;
  if (!follow) return null;
  const b = state.boxes.find(x => x.id === follow.id);
  if (selectedId !== follow.id || activeProject !== follow.project ||
      ticketViewRevision !== follow.revision || !b || b.project !== follow.project){
    sentViewFollow = null;
    return null;
  }
  const section = cardSection(b);
  if (section === "docked") return null;
  sentViewFollow = null;
  if (section !== "todo") return null;
  setTicketViewOf(follow.project, section);
  return follow.id;
}

// when a card became the reader's turn. agentTs is written as the turn goes back
// to the reader; a card the agent never answered ages by its own ts; one with
// neither stamp cannot be aged and counts as the newest
function waitingSince(b){ return b.agentTs || b.ts || Number.MAX_SAFE_INTEGER; }

// when the board put a card in the section it stands in. a card with no stamp
// yet is one this page has just moved there, ahead of the board's reading, so it
// counts as the most recent
function restedSince(b, field){ return b[field] || Number.MAX_SAFE_INTEGER; }

// the lane's cards in the order the lists draw them: the order below, with the
// card the reader has just sent on kept in its place in Doing while it is on
// screen (heldCards). real asks for the order below alone, which is what the jump
// to the card that most recently started waiting reads
//
// the order is worked out once for each list of cards (a reading's own list, which no one changes in
// place) and kept with it in poolKept, so a section, the chips, the strip, the arrow keys and the
// nearby cards that all ask for it in one reading share one sort. what the sort reads besides the
// cards is the key: the open project, the page's scope, the held order (heldId: a held order is never
// changed in place), the waiting order setting, and cardsWritten (a write into a card)
const poolKept = new WeakMap();
const POOLS_KEPT = 6;
function poolOf(state, real = false){
  const held = real ? null : heldCards();
  if (!state || !Array.isArray(state.boxes)) return sortedPool(state, held);
  const key = [activeProject, poolScopeKey ? poolScopeKey(state) : "", heldId(held), waitNewestFirst() ? 1 : 0, cardsWritten].join("\n");
  let kept = poolKept.get(state.boxes);
  if (!kept) poolKept.set(state.boxes, kept = new Map());
  let pool = kept.get(key);
  if (!pool){
    pool = Object.freeze(sortedPool(state, held));
    if (kept.size >= POOLS_KEPT) kept.delete(kept.keys().next().value);
    kept.set(key, pool);
  }
  return pool;
}
// the order of the cards of Doing, one comparator for the whole board: the sort of
// Doing below and the order of the question cards under a card (sortedPool) read it
function legacyDoingOrder(a, b, newest){
  // an untouched new card stays on top; the first send drops it into the
  // waiting group; the grey cards come next, then the settled ones together as
  // one run (their agent has marked that they need nothing of the reader), and
  // anything green (in progress) sinks below all of that
  const g = x => settledShown(x) ? 3 :
    ({ "new": 0, yours: 1, queued: 2, working: 4, done: 5 })[queueState(x)];
  if (g(a) !== g(b)) return g(a) - g(b);
  if (g(a) === 0) return (b.ts || 0) - (a.ts || 0);   // newest created on top
  // the waiting group is a queue: oldest turn first, so old turns do not go
  // stale below newer ones. the post-send jump reads this same stamp from the
  // newest end (jumpNextYellow); equal stamps keep the board's order.
  // the reader may choose newest turn first instead (waitNewestFirst), which
  // turns only this comparison over: the jump does not read it, and the other
  // sections reach here with newest false, so they keep their fallback order
  if (g(a) === 1) return newest ? waitingSince(b) - waitingSince(a) : waitingSince(a) - waitingSince(b);
  return (b.ts || 0) - (a.ts || 0);                    // queued, settled and working: newest first
}
// the order the board's record gives, narrowed to the page's own scope (poolScope),
// which leaves the order of the cards it keeps as it was: Doing runs new cards, then
// each card with a question card waiting on the reader, its question cards under it, then the
// waiting group, the grey cards, the settled cards together as one run (their agent has
// marked that they need nothing of the reader, so they read as at rest and wait on nobody) and the
// green ones at the foot as any green card is. A card whose questions are all answered or
// settled stands where it sorts with its question cards under it; a settled card with a
// green question card under it, work still going on there, stands with the green cards. held: the
// cards that sort in Doing as they stood when they were sent on, each by its
// copy from that moment, while the rest sort as they are
function sortedPool(state, held = null){
  const keep = poolScope ? poolScope(state) : null;
  const sortAs = (x) => held?.get(x.id) || x;
  // the four sections lie one after another: doing, docked, deferred, done. doing keeps
  // the order above; other sections run by when each card entered them, most
  // recent first, and cards with equal stamps
  // fall back to the order above
  const part = x => { const s = cardState(x); return s === "done" ? 3 : s === "parked" ? 2 : x.docked ? 1 : 0; };
  const stamp = { 1: "dockedTs", 2: "parkedTs", 3: "doneTs" };
  const newest = !!waitNewestFirst();
  const sorted = state.boxes.filter(b =>
    b.project === activeProject && b.id !== "q" && (!keep || keep(b)))
    .sort((a, b) => {
      const pa = part(a), pb = part(b);
      if (pa !== pb) return pa - pb;
      if (pa) return restedSince(b, stamp[pa]) - restedSince(a, stamp[pa]) || legacyDoingOrder(a, b);
      return legacyDoingOrder(sortAs(a), sortAs(b), newest);
    });
  // the question cards stay under the card they ask about once the reader answers them, and the
  // card with its questions moves as one group (questionKids). the group stands where
  // its card belongs in Doing, and goes up under the new cards while a question in it
  // waits on the reader (yellow). inside the group the questions run in the board's own order
  // (legacyDoingOrder), so the ones waiting on the reader come first. a card held where it was sent
  // on (heldCards) is read by its copy, so it keeps its place until the reader moves away,
  // but for a question card that turns green, which goes down in its group at once (below)
  const found = sorted.findIndex(b => part(b) !== 0);
  const end = found < 0 ? sorted.length : found;
  const doing = sorted.slice(0, end);
  const kids = questionKids(doing, held);
  if (!kids.size) return sorted;
  const under = new Map();
  for (const b of doing){
    const parent = kids.get(b.id);
    if (parent !== undefined) under.set(parent, [...(under.get(parent) || []), b]);
  }
  for (const list of under.values()) list.sort((x, y) => legacyDoingOrder(sortAs(x), sortAs(y), newest));
  const waits = (b) => queueState(sortAs(b)) === "yours";
  const groups = doing.filter(b => !kids.has(b.id)).map(b => [b, ...(under.get(b.id) || [])]);
  const rising = groups.filter(g => g.slice(1).some(waits))
    .sort((x, y) => legacyDoingOrder(sortAs(x[1]), sortAs(y[1]), newest));
  // a settled card with a green question card under it stands as a green card does: work is still
  // going on under it. the groups that stay stand in their order again by their card, that one read
  // as green; every other group keeps the place it had
  const working = (g) => settledShown(sortAs(g[0])) && g.slice(1).some(k => queueState(sortAs(k)) === "working");
  const stood = (g) => {
    if (!working(g)) return sortAs(g[0]);
    const green = { ...sortAs(g[0]), state: "working" };
    delete green.settled;
    return green;
  };
  const stay = groups.filter(g => !rising.includes(g)).sort((x, y) => legacyDoingOrder(stood(x), stood(y), newest));
  const fresh = (g) => queueState(sortAs(g[0])) === "new";
  // inside a group every question card with work running on it (green) stands below every other one,
  // each part in the order it had, and a question card turning green moves down at once, even one
  // kept where it was sent on. a held card that was green when it was sent stays down while it
  // turns grey. this changes no group's place: that was decided above, from the order as it was
  const green = (k) => queueState(k) === "working" || queueState(sortAs(k)) === "working";
  const lowered = (g) => [g[0], ...g.slice(1).filter(k => !green(k)), ...g.slice(1).filter(green)];
  return [...stay.filter(fresh).flatMap(lowered), ...rising.flatMap(lowered), ...stay.filter(g => !fresh(g)).flatMap(lowered), ...sorted.slice(end)];
}

// ---- question cards ------------------------------------------------------------
// an agent that is asked something about work still running on a card makes a card of
// its own for the question (asks for:: [[Title]], server.py "question cards"). the
// board's reading carries the question as asks: {to, ts} on that card, and the
// lists draw the question card stepped in under the card it asks about, joined to it
// by a thin line, the group at the top of Doing while a question waits (sortedPool)
//
// a card's question: the card it asks about and when it asked, or null
function askedFor(b){
  const a = b?.asks;
  return a && typeof a.to === "string" && typeof a.ts === "number" ? a : null;
}
// the question cards among some cards of Doing, each with the card it hangs under:
// a card whose question names another of them, one that asks nothing about a
// card among them itself (one level only: a question card about a question card is
// an ordinary card). a card held where it was sent on (heldCards) is read off its
// copy, so a card keeps its place in the group until the reader moves away. the question
// stays after the reader answers it. Map of the question card's id to the id of the card it hangs under
function questionKids(doing, held){
  const as = (b) => held?.get(b.id) || b;
  const byId = new Map(doing.map(b => [b.id, b]));
  const kids = new Map();
  for (const b of doing){
    const asks = askedFor(as(b));
    const parent = asks && asks.to !== b.id ? byId.get(asks.to) : undefined;
    if (!parent) continue;
    const above = askedFor(as(parent));
    if (above && above.to !== parent.id && byId.has(above.to)) continue;
    kids.set(b.id, parent.id);
  }
  return kids;
}
// the rows of a drawn section of Doing that hang under the card above them: the
// card's id to whether it is the last question under that card and whether it shows
// as a short row (answered, and not yet taken up by the agent)
function questionRows(pool){
  const kids = questionKids(pool, heldCards());
  const rows = new Map();
  pool.forEach((b, i) => {
    const parent = kids.get(b.id);
    const next = pool[i + 1];
    // a question the reader has answered (grey, or green while the agent works on it) is a short row,
    // as a pinned one, and a settled one, which reads grey, is too; one still waiting on the reader
    // stays a full ticket
    const state = queueState(b);
    if (parent !== undefined)
      rows.set(b.id, { last: !next || kids.get(next.id) !== parent, short: state === "queued" || state === "working" });
  });
  return rows;
}
// the node a ticket row stands in the list as: the row itself, or for a question card
// a .qkid holding it (card-tokens.css draws the step-in and the line). node is the
// one it stood in before, kept when it is still a .qkid. the .qkid carries the row's
// data-id, so the Mac's glide moves it, line and all, and the line is the .qkid's
// own drawing, outside the row
function questionNode(row, kid, node = null) {
  if (!kid) return row;
  const wrap = node && node.classList.contains("qkid") ? node : document.createElement("div");
  wrap.className = "qkid" + (kid.last ? " qlast" : "");
  if (row.dataset.id !== undefined) wrap.dataset.id = row.dataset.id;
  if (row.parentNode !== wrap) wrap.appendChild(row);
  return wrap;
}

// ---- the card sent on, held in its place while the reader is on it -------------
// a send turns its card grey or green, which sorts it down below the cards still
// waiting on the reader, so it would jump away under the reader and the arrows
// would step from where it dropped to. so the send keeps that one card where it
// stood: it sorts in Doing by a copy of itself taken at the send, and changes
// colour where it stands, while every other card sorts as it is at all times (a
// reply lifts its card at once, a new card goes on top, a card left goes to its
// place). a step left or right reads the list on screen, so it lands on the card
// that stood beside the one sent on. one held card moves all the same: a question
// card that turns green goes down below the other cards of its group at once
// (sortedPool), as every green card under a card stands there, and a step goes
// from where it then stands. a second send on it keeps the first copy. a
// new card, one nobody has written to yet, sorts as new by its copy, so it stays
// on top through its own first send. the card takes its real place as soon as the
// reader moves away from it: when the card on screen changes (select on both
// pages, and the small card's step on the board, each after the step or the jump
// has picked its card off the list), and on a click or tap in the list. the phone's
// list coming out over the card is no move away: it shows the card where it
// stood, as the Mac's list does, and its keys walk that order. a card that
// leaves Doing (closed, docked, deferred) or is deleted is out of the list at
// once. it is held for the project
// it was taken in, a send on a card outside Doing lets it go (that card comes into
// Doing in its real place), and so does a change of the waiting order setting
let heldOrder = null;
// a held order is never changed in place: a change makes a new one, so an order kept for the cards it
// names (poolOf, pinnedStrip) is kept against that very object, whose number heldId gives
const heldIds = new WeakMap();
let heldSerial = 0;
function heldId(held){
  if (!held) return 0;
  let id = heldIds.get(held);
  if (!id) heldIds.set(held, id = ++heldSerial);
  return id;
}
// heldOrderRedraw: how a page draws its list again once it has caught up
let heldOrderRedraw = null;

// the cards held where they were sent on, for the project on screen, or none
function heldCards(){
  const held = heldOrder;
  if (!held || held.project !== activeProject) return null;
  if (held.newest !== !!waitNewestFirst()){ heldOrder = null; return null; }
  return held.cards;
}
// at a send: the card is held as it is now, before the board has the message
function holdListOrder(id){
  if (!lastState || !activeProject) return;
  const b = lastState.boxes.find(x => x.id === id);
  if (!b || b.project !== activeProject) return;
  if (!viewFilterFor(b, "todo")){ releaseHeldOrder(); return; }
  if (!heldOrder || heldOrder.project !== activeProject)
    heldOrder = { project: activeProject, newest: !!waitNewestFirst(), cards: new Map() };
  if (!heldOrder.cards.has(id)) heldOrder = { ...heldOrder, cards: new Map(heldOrder.cards).set(id, { ...b }) };
}
// the card takes its real place, drawn at once
function releaseHeldOrder(){
  if (!heldOrder) return;
  heldOrder = null;
  if (heldOrderRedraw) heldOrderRedraw();
}
// each page hands over its list and how it draws it again. a click in the list
// lets the order go after the click's own work, so a row picks the card it was
// pressed on before the rows move
function installHeldOrder(list, redraw){
  heldOrderRedraw = redraw;
  if (list) list.addEventListener("click", () => { if (heldOrder) setTimeout(releaseHeldOrder); }, true);
}

// ---- the lanes ------------------------------------------------------------------
// the onboarding's sample project (sample on its record, _sample_lane in
// server.py): kept on the board but never one of the projects. it has no row
// here, so the home page's list, the bar's pill, its list and faint names and
// the phone's list all go without it, and the pages never open it
function sampleLane(state, project){
  return ((state && state.projects) || []).some(p => p && p.id === project && p.sample);
}
// project rows in fixed order: tool meta on top, the rest as the board lists them.
// the lists of projects stand in projectOrder's order, which starts from this one
function allRowsOf(state){
  let projects = [];
  for (const b of state.boxes)
    if (b.project !== "qchat" && !projects.includes(b.project)) projects.push(b.project);   // the quick chat lane never gets a tab
  // stored project lanes keep their tab even with every card deleted
  for (const p of (state.projects || []))
    if (!projects.includes(p.id)) projects.push(p.id);
  projects = projects.filter(lane => !sampleLane(state, lane));
  projects.sort((a, b) => (a === "facilitator" ? -1 : b === "facilitator" ? 1 : 0));
  return projects;
}
// the one order of every list of projects: the Mac's pill list, its home
// page's list and its faint names, and the phone's list, whose numbers are
// the Command + number keys. the project the pill names stands first, and the
// rest follow by their newest message, the newest first, the reader's and the
// agents' alike. a card's ts moves when the reader sends and when an agent
// replies, and once when the card is made, so a card that has never held a
// message counts for nothing rather than for its making. projects with no
// message keep the order they were handed in, after the rest
function laneMessageTimes(state){
  const at = new Map();
  for (const b of state.boxes){
    if (b.id === "q" || !(b.replies || b.pending || b.agentTs)) continue;
    at.set(b.project, Math.max(at.get(b.project) || 0, b.ts || 0, b.agentTs || 0));
  }
  return at;
}
function projectOrder(state, projects, lead){
  const at = laneMessageTimes(state);
  const rest = projects.filter(lane => lane !== lead).sort((a, b) => (at.get(b) || 0) - (at.get(a) || 0));
  return lead && projects.includes(lead) ? [lead, ...rest] : rest;
}

// ---- the tab bar's record ---------------------------------------------------------
// which lanes the bar shows is the board's own record, kept on the server and
// handed out with the state, so the desktop and the phone close the same
// projects. the record still holds the order rows were once dragged into, which
// the server asks for with every write, but no list reads it: they stand in
// projectOrder's order. an empty order is a board that has never had a record
// written.
const TAB_HOLD = 3000;   // ms a page's own write outranks a poll already in flight
let tabsHeld = null;     // {rec, until}: this page's write, until a poll carries it back
function tabRecord(state){
  const rec = (state && state.tabs) || {};
  const now = {
    order: Array.isArray(rec.order) ? rec.order : [],
    closed: Array.isArray(rec.closed) ? rec.closed : [],
  };
  // a poll that left before this page's write must not undo it; once the
  // record agrees, or the hold runs out, the server's answer is the truth
  if (tabsHeld && Date.now() < tabsHeld.until &&
      JSON.stringify(now) !== JSON.stringify(tabsHeld.rec)) return tabsHeld.rec;
  return now;
}
function tabShut(state, lane){ return tabRecord(state).closed.includes(lane); }
// one write, the whole record at once, so a close can never half land. what
// the server answers is what the page keeps, never the copy it sent
function writeTabs(rec){
  const clean = { order: (rec.order || []).slice(), closed: (rec.closed || []).slice() };
  tabsHeld = { rec: clean, until: Date.now() + TAB_HOLD };
  return fetch("/tabs", { method: "POST", body: JSON.stringify(clean) })
    .then(r => r.json())
    .then(r => { if (r && r.tabs) tabsHeld = { rec: r.tabs, until: Date.now() + TAB_HOLD }; })
    .catch(() => {});
}
function labelOf(state, project){
  const dir = (state.pwds || {})[project] || "";
  return dir.split("/").filter(Boolean).pop() || project;
}

// ---- "Open a new folder" ------------------------------------------------------------
// the board's own folder picker (folder-picker.js) and its sheet, fetched the
// first time a folder is asked for and never on boot. the picker waits for
// both, so nothing of it is drawn unstyled. answers whether it loaded: a
// server from before their routes answers 404, and the page says a restart is
// needed. a load that failed is tried afresh on the next ask
let folderPickerLoad = null;
function folderPickerBundle(){
  if (globalThis.FolderPicker && document.getElementById("fpsheet")?.sheet) return Promise.resolve(true);
  if (folderPickerLoad) return folderPickerLoad;
  folderPickerLoad = new Promise(res => {
    let left = 2, good = true;
    const done = ok => {
      good = good && ok;
      if (--left) return;
      if (!good || !globalThis.FolderPicker) folderPickerLoad = null;
      res(good && !!globalThis.FolderPicker);
    };
    let sheet = document.getElementById("fpsheet");
    if (sheet?.sheet) done(true);
    else {
      if (!sheet){
        sheet = document.createElement("link");
        sheet.id = "fpsheet"; sheet.rel = "stylesheet"; sheet.href = "/folder-picker.css";
        document.head.append(sheet);
      }
      sheet.addEventListener("load", () => done(true), { once: true });
      sheet.addEventListener("error", () => { sheet.remove(); done(false); }, { once: true });
    }
    if (globalThis.FolderPicker){ done(true); return; }
    const s = document.createElement("script");
    s.src = "/folder-picker.js";
    s.onload = () => done(true);
    s.onerror = () => { s.remove(); done(false); };
    document.head.append(s);
  });
  return folderPickerLoad;
}
// the words a refused project is named with, the same on the board and the
// phone: the server states its refusal and these repeat it in plain words
function projectRefusal(pr){
  return { "body must be a folder under home": "that folder is outside your home folder",
           "empty name": "that folder has no usable name" }[pr?.error]
      || "could not create that project";
}

// which replies the person has laid eyes on: box id -> how many replies the
// card carried when it was last opened; selecting a card counts as reading the
// reply it shows. the board keeps this, one record per card, so a card opened
// on the phone counts as read on the desktop too. the map below is this page's
// copy of what the state last said, with its own writes held on top of it
const SEEN_HOLD = 3000;   // ms a page's own write outranks a poll already in flight
const seenReplies = {};
const seenHeld = {};      // id -> {n, until}: this page's write, until a poll carries it back
const seenTotals = {};    // id -> the replies the card carried at the last sync
function seenSync(state){
  const now = Date.now();
  for (const b of (state.boxes || [])){
    const said = b.seen || 0;
    const held = seenHeld[b.id];
    if (held && (said >= held.n || now >= held.until)) delete seenHeld[b.id];
    seenReplies[b.id] = seenHeld[b.id] ? Math.max(said, seenHeld[b.id].n) : said;
    seenTotals[b.id] = b.replies || 0;
  }
}
// these cards are read now, up to the replies they are showing: the page marks
// them at once and the board is told in one write, so the other device sees it
// on its next poll. a mark that would lower a count is dropped, never sent
function setSeenMany(marks){
  const send = {};
  for (const id of Object.keys(marks)){
    const n = marks[id];
    if (!(n > 0) || (seenReplies[id] || 0) >= n) continue;
    seenReplies[id] = n;
    seenHeld[id] = { n: n, until: Date.now() + SEEN_HOLD };
    send[id] = n;
  }
  if (!Object.keys(send).length) return Promise.resolve();
  return fetch("/seen", { method: "POST", body: JSON.stringify(send) })
    .then(r => r.json())
    .then(r => {
      for (const [id, n] of Object.entries((r && r.seen) || {})){
        if (typeof n !== "number") continue;
        seenReplies[id] = n;
        seenHeld[id] = { n: n, until: Date.now() + SEEN_HOLD };
      }
    })
    .catch(() => {});
}
function markSeen(id){
  if (globalThis.macPhoneInactive) return;
  if (seenTotals[id] != null) setSeenMany({ [id]: seenTotals[id] });
}
// a click into a card's composer, or a key typed there, is using the card, so
// it counts as read. use is the page's own way of saying so, markSeen unless
// the page does more. the input is asked about the caret, because the
// formatter also says input when it puts its editor on or takes it off, which
// it does to every card on load, and that is nobody reading anything
function readOnCompose(ta, id, use = markSeen){
  ta.addEventListener("focus", () => use(id));
  ta.addEventListener("input", () => { if (ComposeFormat.focused(ta)) use(id); });
}
// a reply that lands on the card the reader has selected, while the page is
// on screen and its window is in front, is read the moment it lands. inUse is
// the page's word that this is the card being used. a window behind another
// app leaves the reply unread until the reader comes back and uses the card.
// el.replyCount is the count this page last drew, so a first drawing or a
// reload has nothing to compare with and marks nothing. called after
// seenSync, so the mark covers the reply that just came
function readOnArrival(el, b, inUse){
  const was = el.replyCount, now = b.replies || 0;
  el.replyCount = now;
  if (was == null || now <= was || !inUse) return false;
  if (document.visibilityState !== "visible" || !document.hasFocus()) return false;
  markSeen(b.id);
  return true;
}

// does this lane still hold a reply the reader has not opened? this is the left
// list's own seen test, card by card, so the tab and the row can never
// disagree about what unread means: the agent has answered, the ball is with
// the reader (or the card is settled: its agent has marked the reply as needing nothing of the reader,
// but it is as new to the reader as any reply), nothing of the reader's is still queued behind it, and
// the reader has not opened the card since that answer landed. cardState keeps done and deferred
// cards out, so a lane the reader has finished with never asks again
function laneUnread(state, project){
  return !!state && state.boxes.some(b =>
    b.project === project && b.id !== "q" && (cardState(b) === "yours" || (!!b.settled && cardState(b) === "queued")) &&
    (seenReplies[b.id] || 0) < (b.replies || 0));
}

// the card each project was left on (lastSel, each page's own) is kept in this
// browser as well, so a reload, a restart of the board or the app closed and
// opened again comes back to it in every project, not only in the one that was
// open ("selbox" holds that one). each page fills its lastSel from
// keptLastCards as it loads, and records a card with keepLastCard. a write
// reads the kept list first, so two windows of one board each add their own
// project's card rather than writing over the other's
const LAST_CARDS_KEY = "lastcards";
function keptLastCards(){
  const kept = {};
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_CARDS_KEY) || "{}");
    if (saved && typeof saved === "object")
      for (const [project, id] of Object.entries(saved)) if (typeof id === "string") kept[project] = id;
  } catch (_) {}
  return kept;
}
function keepLastCard(project, id){
  lastSel[project] = id;
  const kept = keptLastCards();
  if (kept[project] === id) return;
  kept[project] = id;
  try { localStorage.setItem(LAST_CARDS_KEY, JSON.stringify(kept)); } catch (_) {}
}

// the card a project opens on: the one it was left on, else the first card in
// its row waiting on the reader, else its first card
function pickInRow(state, project){
  const row = state.boxes.filter(b => b.project === project && b.id !== "q");
  if (!row.length) return null;
  return (lastSel[project] && row.find(b => b.id === lastSel[project]))
      || row.find(awaitsYou)
      || row[0];
}

// ---- resizing a box on the board --------------------------------------------------
// the smallest and largest a box may be dragged to, in whole grid cells (one
// cell is a step, 5.76 stage pixels, half the star pitch; the stage is 250 by
// 156 cells). the conversation card starts at 90 by 133, the ticket list at 63
// by 89 and the spotify box at about 49 by 22 (the layout mock's). a box
// not named here keeps the plain four-cell floor and no ceiling. these are
// starting numbers, meant to be tuned, and the same sizes they were in the old
// 11.52 cells, so every one is the old number doubled
const RESIZE_LIMITS = {
  main:     { minW: 60, maxW: 140, minH: 80, maxH: 152 },   // the conversation card
  tickets:  { minW: 44, maxW: 92,  minH: 32, maxH: 126 },   // no taller than the card starts
  magic1:   { minW: 32, maxW: 80,  minH: 16, maxH: 48 },    // the spotify box
};
// one step of an edge-handle drag, as pure arithmetic: s is the box when the
// grab began (left, top, w, h and the snapped far edges right and bottom, all
// in stage pixels), dir the handle ("nw", "e" and so on), dx and dy the pull.
// sizes stay whole cells; a west or north pull moves the origin to a star line
// and keeps the far edge pinned. only the axes the handle pulls are held to the
// limits, so a saved size outside them stays put until that edge is dragged.
// the star lines are whole cells counted from the first one, a cell in from
// the stage's edge, as onStar in index.html counts them
function clampResize(s, dir, dx, dy, grid, lim){
  const onStar = v => Math.round((v - grid) / grid) * grid + grid;
  const floor = 4 * grid;
  const minW = Math.max(floor, lim ? lim.minW * grid : 0), maxW = lim ? lim.maxW * grid : Infinity;
  const minH = Math.max(floor, lim ? lim.minH * grid : 0), maxH = lim ? lim.maxH * grid : Infinity;
  const out = {};
  let w = Math.max(floor, Math.round(s.w / grid) * grid);
  let h = Math.max(floor, Math.round(s.h / grid) * grid);
  if (dir.includes("e")) w = Math.min(maxW, Math.max(minW, Math.round((s.w + dx) / grid) * grid));
  if (dir.includes("s")) h = Math.min(maxH, Math.max(minH, Math.round((s.h + dy) / grid) * grid));
  if (dir.includes("w")){
    out.left = Math.min(Math.max(grid, s.right - maxW, onStar(s.left + dx)), s.right - minW);
    w = s.right - out.left;
  }
  if (dir.includes("n")){
    out.top = Math.min(Math.max(grid, s.bottom - maxH, onStar(s.top + dy)), s.bottom - minH);
    h = s.bottom - out.top;
  }
  out.w = w; out.h = h;
  return out;
}

// ---- times ------------------------------------------------------------------------
const MONTHS3 = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// the stamp on a sent-and-waiting message: a short clock time, plus a plain
// month-and-day date in front only when the send was not today; empty when
// the send time is unknown (entries queued before the server recorded times)
function stampText(ts){
  if (!ts) return "";
  const d = new Date(ts * 1000);
  if (isNaN(d.getTime())) return "";
  const hr = d.getHours();
  const clock = (hr % 12 || 12) + ":" + String(d.getMinutes()).padStart(2, "0") + " " + (hr < 12 ? "AM" : "PM");
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return clock;
  const day = MONTHS3[d.getMonth()] + " " + d.getDate() + (d.getFullYear() === now.getFullYear() ? "" : " " + d.getFullYear());
  return day + ", " + clock;
}

function shortAge(ts){
  if (!ts) return "";
  const sec = Date.now() / 1000 - ts;
  if (sec < 60) return "now";
  if (sec < 3600) return Math.floor(sec / 60) + "m";
  if (sec < 86400) return Math.floor(sec / 3600) + "h";
  return Math.floor(sec / 86400) + "d";
}

// the time on a ticket, for the desktop list and the phone list alike. an open
// ticket counts from the last message on the card, whoever sent it: the reader's
// last (sent, still queued, or already answered) or the agent's last reply,
// whichever is newer, so a new card with only the reader's message has a time
// from the moment it was sent. a done ticket keeps counting from the agent's
// last reply, as it has since the age was added to it
function ticketTs(b){
  if (b.done) return b.agentTs || 0;
  let at = b.agentTs || 0;
  for (const ts of b.pendingStamps || []) if (ts > at) at = ts;
  for (const m of b.answered || []) if (m && m.ts > at) at = m.ts;
  return at;
}

// ---- the name the person sees for an agent --------------------------------------
// An agent's real name, which the board stores and the agents use on its calls, is
// claude-opus-5-5-xhigh-irm-19-1: its model's id, its effort, the month code, the day and a
// number. The person is shown opus-19-1, the model's class, the day and the number, and a
// worker's path part by part (opus-19-1/sonnet-19-3). A name in an older form is shown
// short too: opus-irm-19-3 as opus-19-3, opus-irm15.2 as opus-15-2, and opus-irm15, the
// first of its day, as opus-15-1. A class (opus) and any other name are shown as stored.
// This is the twin of agent_names.shown_name in app/agent_names.py: one list of cases
// (app/tests/fixtures/shown-names.json) is run through both. The server sends the shown
// name beside every real one (agentShown, nameShown; data.d.ts), which a page prefers
// (agentShown below); shownName is for a board from before those fields
const AGENT_NAME_CLASSES = [["opus", ["opus"]], ["sonnet", ["sonnet"]], ["astra", ["astra"]],
  ["haiku", ["haiku"]], ["fable", ["fable"]], ["sol", ["sol"]], ["terra", ["terra"]], ["luna", ["luna"]],
  ["codex", ["codex", "gpt"]]];
// words that count only as a whole word, so "console" or "terraform" is no model's
const AGENT_NAME_WHOLE = ["sol", "terra", "luna"];
const AGENT_NAME_FULL = /^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)-(low|medium|high|xhigh|max|default)-([0-9a-z]{3,})-(0[1-9]|[12][0-9]|3[01])-([1-9][0-9]*)$/;
// the forms before: the class, the month code, the day and the number (opus-irm-19-3), and before that the
// class, the month code and the day, then for a later one of its day a dot and its number (opus-irm15, opus-irm15.2)
const AGENT_NAME_OLD = /^([a-z][a-z0-9]*)-[0-9a-z]{3,}-(0[1-9]|[12][0-9]|3[01])-([1-9][0-9]*)$/;
const AGENT_NAME_OLDEST = /^([a-z][a-z0-9]*)-[0-9a-z]{3}(0[1-9]|[12][0-9]|3[01])(?:\.([0-9]+))?$/;

// the class a model id says (opus of claude-opus-5-5), else its first word that is no
// harness's prefix, else agent
function agentNameClass(slug){
  for (const [name, words] of AGENT_NAME_CLASSES)
    if (words.some(w => AGENT_NAME_WHOLE.includes(w) ? (slug.match(/[a-z]+/g) || ([])).includes(w) : slug.includes(w))) return name;
  return slug.split("-").find(w => /^[a-z]+$/.test(w) && w !== "claude" && w !== "gpt") || "agent";
}

function shownName(name){
  if (typeof name !== "string") return "";
  return name.split("/").map(part => {
    const found = AGENT_NAME_FULL.exec(part);
    if (found) return agentNameClass(found[1]) + "-" + found[4] + "-" + found[5];
    const before = AGENT_NAME_OLD.exec(part);
    if (before) return before[1] + "-" + before[2] + "-" + before[3];
    const oldest = AGENT_NAME_OLDEST.exec(part);
    // the count with no leading zeros, as Python's int reads it, and every digit kept however long it is
    return oldest ? oldest[1] + "-" + oldest[2] + "-" + (oldest[3] === undefined ? "1" : oldest[3].replace(/^0+(?=[0-9])/, "")) : part;
  }).join("/");
}

// the name to show for an agent: the shown name the server sent beside the real one, else
// the one shownName makes from the real one
function agentShown(shown, real){
  return typeof shown === "string" ? shown : shownName(real);
}

// ---- the card's row ---------------------------------------------------------------
function attachmentNotice(ta, text){
  const parent = ta.closest(".pendwrap") || ta.closest(".c3bar") || ta.parentElement;
  let note = parent.querySelector(".attachment-status");
  if (!note){
    note = document.createElement("div");
    note.className = "attachment-status";
    note.setAttribute("role", "status");
    parent.appendChild(note);
  }
  note.textContent = text;
}

async function uploadAttachment(file){
  const info = CardMarkdown.attachmentFile(file);
  if (info.error) throw new Error(info.error);
  const response = await fetch("/upload?name=" + encodeURIComponent(info.name), { method: "POST", body: file });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.url) throw new Error(result?.error || "Upload failed. Please try again.");
  return result.url;
}

async function attach(files, ta){
  ta.attachmentPending = (ta.attachmentPending || 0) + 1;
  try {
    const errors = [];
    for (const file of files){
      try {
        const url = await uploadAttachment(file);
        const start = ta.selectionStart, end = ta.selectionEnd, direction = ta.selectionDirection;
        ta.value += (ta.value && !ta.value.endsWith("\n") ? "\n" : "") + url + "\n";
        ta.setSelectionRange(start, end, direction);
        const field = (globalThis).ComposeFormat?.fieldOf(ta);
        if (field) field.changed();
        else ta.dispatchEvent(new Event("input"));
      } catch (error){
        errors.push((file.name || "Attachment") + ": " + (error.message || "Upload failed. Please try again."));
      }
    }
    attachmentNotice(ta, errors.join("\n"));
  } finally { ta.attachmentPending--; }
}

function wireAttachmentTransfer(ta, pick = files => attach(files, ta)){
  ta.addEventListener("dragover", event => {
    if (![...(event.dataTransfer?.types || [])].includes("Files")) return;
    event.preventDefault(); ta.classList.add("dropping");
  });
  ta.addEventListener("dragleave", () => ta.classList.remove("dropping"));
  for (const type of ["drop", "paste"]){
    ta.addEventListener(type, event => {
      const data = type === "drop" ? event.dataTransfer : event.clipboardData;
      const files = [...(data?.files || [])];
      if (!files.length) return;
      event.preventDefault(); ta.classList.remove("dropping");
      pick(files);
    }, true);
  }
}

// ---- the files picked for the next message ---------------------------------------
// a picked file goes into the tray over the typing row at once, as a square that
// stands from the tap, and starts uploading while the words are typed, one file
// at a time in the order they were picked. the square carries the state alone,
// with no words anywhere: the upload's ring while it goes, and a red mark when
// it did not. a file the board refuses wears the mark and is not tried again;
// one that did not get through is tried again on its own a few times, then wears
// the mark and waits for a tap. the message carries
// the files the way the board keeps them, as /uploads lines ahead of the words.
// a send pressed while a file is still on its way does not wait for it in the
// row: the message leaves at once and stands in the card with its files under
// their marks, and goes to the board when its files are there (the sends that
// wait on their files, below). a large file goes up a piece at a time, so a
// try that is cut loses a piece and never the file, and one that is not
// finished is picked up again from where the board holds it, after the network
// has gone and come back and after the page was reloaded.
// the tray moves on one beat, 400ms on a curve that leaves fast and settles
// slowly: a square slides a short way in from the left as it arrives, one taken
// out shrinks and fades while the rest close the gap, and the tray eases shut
// under the last one.
// a try that did not get through, which says nothing about the file, is tried
// again on its own, on the same backoff the messages use (exponential, with
// jitter), more times for a larger file, and at once when the app comes back to
// the screen or back online. a try counts only when nothing came of it: a piece
// the board took starts the count again. before a file is sent again the board
// is asked how much of it landed, under the file's operation id, so a reply lost
// on the way never costs the whole file again, and never leaves a second copy on
// the board. the phone and the desktop board draw and run it from here, each on
// its own card's row
const UP_PIECE = 2 * 1024 * 1024;     // a file larger than this goes up in pieces of this size
const UP_TRIES_BASE = 5;              // failed tries in a row before a small file waits for a tap
const UP_TRIES_MAX = 20;
const UP_TRIES_STEP = 8 * 1024 * 1024;   // one more try for each this much of the file
function upTries(total){ return Math.min(UP_TRIES_MAX, UP_TRIES_BASE + Math.floor((total || 0) / UP_TRIES_STEP)); }
const OUTBOX_DB = "facilitator-outbox";
const OUTBOX = [];      // the sends waiting on their files, in the order they were pressed
let outboxSeq = 0;
let outboxStoreP = null;
// what the page does about a send waiting on its files, which only the page can: the
// layout its records are of ("phone" for the phone's page, which is also the Mac's
// narrow view, "desk" for the Mac board's), how its bubble is drawn again, how a
// send whose files are all in is posted, and how a record read back after a reload
// is shown ("yes" once it is, "wait" for a card not built yet, "drop" for one the
// page has no use for)
const outboxPage = {
  layout: "desk",
  redraw(){},
  ready(){},
  restored: () => "wait",
};
const TRAY_QUIET_MS = 75000;          // no progress this long and the try is given up
const TRAY_MS = 400;
const TRAY_EASE = "cubic-bezier(.22,1,.36,1)";
const TRAY_SLIDE_PX = 18;             // a short hop beside a 64px square, with no visible origin
const TRAY_PREVIEW_PX = 192;          // a picture's preview width: sharp at 3x in a 64px square
const TRAY_RING = 65.97;              // the ring's length, twice pi times its 10.5px radius
const TRAY_REFUSED = new Set([400, 401, 403, 413, 415]);   // the board decided about this file
const TRAY_X = '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 1l6 6M7 1L1 7" ' +
  'stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

function trayBeat(){
  const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return { duration: calm ? 0 : TRAY_MS, easing: TRAY_EASE };
}
function trayMoving(it){ return it.state === "up" || it.state === "queued" || it.state === "wait"; }
function trayBusy(el){ return !!el && el.trayItems.some(trayMoving); }
// a file the message waits on at the press: one still on its way, or one whose tries ran out in the
// tray, which goes with the message on a new round rather than being left behind (outboxStart)
function trayOwed(el){ return !!el && el.trayItems.some(it => trayMoving(it) || it.state === "failed"); }
// something in the tray can go with a message: uploaded, or still on its way
function traySendable(el){ return !!el && el.trayItems.some(it => it.state === "done" || trayMoving(it)); }
// sizes the way the phone's own Files app writes them: KB under a megabyte
function traySize(bytes){
  return bytes < 1e6 ? Math.max(bytes ? 1 : 0, Math.round(bytes / 1e3)) + " KB" : (bytes / 1e6).toFixed(1) + " MB";
}

function trayAdd(id, files){
  const el = els[id];
  if (!el || !files.length) return;
  el.trayCard = id;
  trayListen();
  trayOpen(el);
  for (const file of files){
    const info = CardMarkdown.attachmentFile(file);
    const it = { key: newOpId(), file, name: info.name, kind: info.kind || "document",
      ext: (info.ext || (/\.([a-z0-9]+)$/i.exec(info.name) || [])[1] || "file").toUpperCase(),
      total: file.size, sent: 0, tries: 0, measured: false, urls: [], owner: trayOwner(el),
      state: info.error ? "refused" : "queued" };
    el.trayItems.push(it);
    traySquare(el, it);
    it.sq.animate([{ opacity: 0, transform: "translateX(-" + TRAY_SLIDE_PX + "px)" },
                   { opacity: 1, transform: "none" }], trayBeat());
    if (!info.error) trayPreview(it);
  }
  trayDraw(el);
  trayPump(el);
  el.tick();
}

// the uploads this card's tray has held, so a kept draft knows which of its
// files this page has already answered for (draftSave)
function trayHeldNote(el, url){
  if (!el.trayHeld) el.trayHeld = new Set();
  el.trayHeld.add(url);
}
// the files a kept draft held, back in the tray already uploaded. they stand at
// once, with no slide, and wear the board's own copy for their picture
function trayRestore(el, files){
  const back = (files || []).filter(f => !el.trayItems.some(it => it.url === f.url));
  if (!back.length) return;
  trayOpen(el);
  for (const f of back){
    const total = Number(f.total) || 0;
    const it = { key: newOpId(), file: null, name: f.name, kind: f.kind || "document",
      ext: String(f.ext || "file").toUpperCase(), total, sent: total, tries: 0, measured: true,
      urls: [], state: "done", url: f.url, owner: trayOwner(el) };
    el.trayItems.push(it);
    traySquare(el, it);
    trayHeldNote(el, f.url);
    if (it.kind !== "image" && it.kind !== "video") continue;
    let pic;
    if (it.kind === "image"){
      pic = new Image();
      pic.alt = "";
      pic.onload = () => it.sq.classList.add("drawn");
      pic.src = it.url;
    } else {
      pic = document.createElement("video");
      pic.muted = true; pic.playsInline = true; pic.preload = "metadata";
      pic.addEventListener("loadeddata", () => it.sq.classList.add("drawn"), { once: true });
      pic.src = it.url + "#t=" + TRAY_STILL_AT;
    }
    pic.className = "tsqpic";
    pic.setAttribute("aria-hidden", "true");
    it.face.insertBefore(pic, it.veil);
  }
  trayDraw(el);
}

// the tray stands again: a close still running is called off, and whatever it
// was taking away goes at once
function trayOpen(el){
  const tray = el.tray;
  if (el.trayClosing){ const run = el.trayClosing; el.trayClosing = null; run.cancel(); }
  for (const sq of [...tray.querySelectorAll(".tsq")])
    if (!el.trayItems.some(it => it.sq === sq)) sq.remove();
  tray.classList.remove("closing");
  tray.classList.add("on");
}

// a file's square: its face with the kind and the size, the shade, the ring and
// the mark, which the tray over a card's row and a sent message's own files wear
function trayParts(it, bare){
  const sq = h("div", "tsq");
  const face = h("div", "tsqface");
  const kind = h("span", "tsqkind", bare ? "" : it.ext);
  if (!bare) kind.appendChild(h("small", "", traySize(it.total)));
  const veil = h("span", "tsqveil");
  const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  ring.setAttribute("class", "tsqring");
  ring.setAttribute("viewBox", "0 0 24 24");
  ring.setAttribute("aria-hidden", "true");
  ring.innerHTML = '<circle class="track" cx="12" cy="12" r="10.5"/><circle class="arc" cx="12" cy="12" r="10.5"/>';
  const bang = h("span", "tsqbang", "!");
  bang.setAttribute("aria-hidden", "true");
  // a square laid over a file the row already draws names no kind of its own
  if (bare) face.append(veil, ring, bang);
  else face.append(kind, veil, ring, bang);
  sq.append(face);
  sq.setAttribute("role", "img");
  return { sq, face, veil, arc: ring.querySelector(".arc") };
}
function traySquare(el, it){
  const { sq, face, veil, arc } = trayParts(it);
  const x = h("button", "tsqx");
  x.type = "button"; x.setAttribute("aria-label", "take " + it.name + " out");
  x.innerHTML = TRAY_X;
  sq.append(x);
  // a tap inside the row keeps the keyboard where it is, as the plus does
  x.addEventListener("pointerdown", e => { if (ComposeFormat.focused(el.ta)) e.preventDefault(); });
  x.addEventListener("click", e => { e.stopPropagation(); trayRemove(el, it); });
  face.addEventListener("click", () => trayRetry(el, it));
  Object.assign(it, { sq, face, veil, arc });
  el.tray.appendChild(sq);
}

// the picture a square wears: a photo decoded small on the side where the
// engine can, which is a fraction of the work of the whole photo, else the
// photo itself; a video's first frame; anything else keeps its kind and size
async function trayPreview(it){
  if (it.kind !== "image" && it.kind !== "video") return;
  let pic;
  if (it.kind === "image"){
    let url = null;
    try {
      if (typeof createImageBitmap === "function"){
        const bitmap = await createImageBitmap(it.file, { resizeWidth: TRAY_PREVIEW_PX, resizeQuality: "medium" });
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        if (blob) url = URL.createObjectURL(blob);
      }
    } catch (e) {}   // this engine cannot draw this file small: the whole file then
    if (it.gone){ if (url) URL.revokeObjectURL(url); return; }
    if (!url) url = URL.createObjectURL(it.file);
    it.urls.push(url);
    pic = new Image();
    pic.alt = "";
    pic.onload = () => { it.sq.classList.add("drawn"); trayStill(it); };
    pic.src = url;
  } else {
    const url = URL.createObjectURL(it.file);
    it.urls.push(url);
    pic = document.createElement("video");
    pic.muted = true; pic.playsInline = true; pic.preload = "metadata";
    pic.addEventListener("loadeddata", () => { it.sq.classList.add("drawn"); trayStill(it, pic); }, { once: true });
    pic.src = url + "#t=" + TRAY_STILL_AT;
  }
  pic.className = "tsqpic";
  pic.setAttribute("aria-hidden", "true");
  it.face.insertBefore(pic, it.veil);
}

// what the sent bubble a file goes into shows of it until the board's copy has
// come back (sentStills, below), so the bubble has its picture from its first
// frame and nothing has to come back from the board first: a picture's own
// file, and the frame a video's square drew, kept as a still at the width a
// bubble shows it at, so it is the picture the square wore. each is decoded
// before anything wears it, which is what lets the bubble, and the flight's
// copy of it, have the picture in the very task they are drawn in. neither is
// among the urls the tray lets go
const TRAY_STILL_AT = 0.1;            // seconds in: the frame the square's player is sent to
const TRAY_STILL_PX = 960;            // sharp at 3x in the widest bubble
function trayStill(it, video){
  if (!video){ trayKeep(it, URL.createObjectURL(it.file)); return; }
  const width = video.videoWidth, height = video.videoHeight;
  if (!width || !height) return;
  const k = Math.min(1, TRAY_STILL_PX / width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * k); canvas.height = Math.round(height * k);
  try { canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height); }
  catch (e) { return; }   // this engine cannot draw this player: the bubble waits for the board
  canvas.toBlob(blob => { if (blob) trayKeep(it, URL.createObjectURL(blob), width, height); }, "image/jpeg", .85);
}
function trayKeep(it, url, width, height){
  const img = new Image();
  img.src = url;
  const keep = () => {
    // an engine that cannot draw the file: the bubble waits for the board's copy
    if (!img.naturalWidth){ URL.revokeObjectURL(url); return; }
    it.still = { url, width: width || img.naturalWidth, height: height || img.naturalHeight, img };
    sentStillFor(it);
    // a file that has left the tray with its send shows the picture in its square under the words
    if (it.owner && it.owner.durable) it.owner.redraw();
  };
  (img.decode ? img.decode() : Promise.resolve()).then(keep, keep);
}

// one upload at a time for each owner of files (a card's tray, or a sent message
// waiting on its files), in the order the files were picked. the owner is who the
// files report to: it draws them, hears when a try has ended, and is woken with
// the page. a file keeps its upload going when it changes hands (the press of a
// send takes it out of the tray, see outboxStart)
function trayOwner(el){
  if (!el.trayOwn) el.trayOwn = {
    durable: false,
    items: () => el.trayItems,
    redraw: () => trayDraw(el),
    settled: it => {
      el.tick();
      // an uploaded file is kept with the words before a held send can take both
      if (it.state === "done"){ trayHeldNote(el, it.url); draftSave(draftCardOf(el)); }
      trayRelease(el);
    },
    pump: () => trayPump(el),
    wake: () => upWakeItems(el.trayOwn, false),
  };
  return el.trayOwn;
}
function trayPump(el){ upPump(trayOwner(el)); }
function upPump(owner){
  const items = owner.items();
  if (items.some(it => it.state === "up")) return;
  const next = items.find(it => it.state === "queued");
  if (next) upGo(next);
}

function upGo(it){
  it.state = "up"; it.measured = false;
  if (it.posted) upAsk(it);
  else upPost(it, 0);
}

// a board that does not take a file in pieces (one still running from before pieces, which a page
// it has just been given the new code for can meet until it is started again) keeps the first piece
// as a whole file of its own, and says so. that file is not this one: it goes again whole, as files
// went before pieces, under an upload id of its own, so the board's receipt for the piece is never
// taken for the file; every large file after it goes whole too, for as long as the page is open
let upWhole = false;
function upOp(it){ return it.op || it.key; }
function upNoPieces(it){
  upWhole = true;
  it.op = newOpId(); it.posted = false; it.sent = 0; it.measured = false; it.skew = 0;
  upPost(it, 0);
}

// the board is asked whether the file's last try landed after all, and how much
// of it the board holds: its receipt answers with the stored file, or with how
// many bytes of a large one have come, and only a board with no record of it is
// sent the file again from the start
async function upAsk(it){
  it.owner.redraw();
  let answer = null, body = null;
  try {
    answer = await fetch("/upload?op=" + encodeURIComponent(upOp(it)), { signal: AbortSignal.timeout(8000) });
    body = await answer.json();
  } catch (e) {}
  if (it.gone || it.state !== "up" || it.xhr) return;
  // a stored file smaller than this one is a piece a board that does not take pieces kept as a file
  if (answer && answer.ok && body && body.url && typeof body.size === "number" && body.size < it.total) upNoPieces(it);
  else if (answer && answer.ok && body && body.url) upLanded(it, 200, body);
  else if (answer && answer.ok && body && body.arriving) upLanded(it, 409, null);
  else if (answer && answer.ok && body && typeof body.received === "number" && it.total > UP_PIECE && body.received < it.total){
    it.sent = body.received;
    upPost(it, body.received);
  } else if (answer && answer.status === 404) upPost(it, 0);
  else upLanded(it, answer ? answer.status : 0, body);
}

// an XMLHttpRequest and not a fetch: it is the one way a page can hear how
// much of a body has gone. the operation id names this file's upload, so the
// board can tell a second try of it from a new file. a file of UP_PIECE or less
// goes as one request; a larger one goes a piece at a time, each from where the
// board's copy ends, so a try that is cut loses a piece and never the file. once
// progress has been heard, a request that hears none for TRAY_QUIET_MS is given
// up, since a link can die without either end being told
function upPost(it, offset){
  const file = it.file;
  if (!file){ it.lost = true; upLanded(it, 400, null); return; }
  const pieces = it.total > UP_PIECE && !upWhole;
  const end = pieces ? Math.min(it.total, offset + UP_PIECE) : it.total;
  const xhr = new XMLHttpRequest();
  it.xhr = xhr;
  it.posted = true;
  xhr.open("POST", "/upload?name=" + encodeURIComponent(it.name) + "&op=" + encodeURIComponent(upOp(it)) +
    (pieces ? "&offset=" + offset + "&total=" + it.total : ""));
  const landed = (status, body) => {
    if (it.xhr !== xhr) return;
    it.xhr = null;
    clearTimeout(it.quiet);
    // a piece short of the file's end answered with a stored file: the board kept the piece as a file
    if (pieces && end < it.total && status === 200 && body && body.url){ if (!it.gone) upNoPieces(it); return; }
    upAnswered(it, status, body, offset);
  };
  xhr.upload.onprogress = e => {
    if (it.xhr !== xhr) return;
    it.sent = pieces ? Math.min(it.total, offset + e.loaded) : e.loaded;
    if (!pieces && e.lengthComputable && e.total) it.total = e.total;
    it.measured = true;
    clearTimeout(it.quiet);
    it.quiet = setTimeout(() => { if (it.xhr === xhr){ xhr.abort(); landed(0, null); } }, TRAY_QUIET_MS);
    it.owner.redraw();
  };
  xhr.onload = () => {
    let body = null;
    try { body = JSON.parse(xhr.responseText); } catch (e) {}
    landed(xhr.status, body);
  };
  xhr.onerror = () => landed(0, null);
  xhr.send(pieces ? file.slice(offset, end) : file);
  it.owner.redraw();
}

// the board's answer to one request. a piece taken is progress, which is what
// makes the tries that went before it forgotten, and the next piece goes at
// once; a piece that did not follow on says where the board's copy ends, and
// the file goes on from there
function upAnswered(it, status, body, offset){
  if (it.gone) return;
  if (status === 200 && body && typeof body.received === "number" && !body.url){
    it.sent = body.received; it.tries = 0; it.skew = 0; it.measured = true;
    it.owner.redraw();
    if (it.state === "up") upPost(it, body.received);
    return;
  }
  if (status === 409 && body && typeof body.received === "number" && body.received !== offset &&
      body.received < it.total && (it.skew = (it.skew || 0) + 1) <= 3){
    it.sent = body.received;
    if (it.state === "up") upPost(it, body.received);
    return;
  }
  upLanded(it, status, body);
}

// how a try ended: stored; refused for good; or not got through, which says
// nothing about the file and is tried again on the messages' backoff until the
// round's tries are spent (more of them for a larger file), then waits for a tap
function upLanded(it, status, body){
  if (it.gone) return;
  const owner = it.owner;
  if (status === 200 && body && body.url){
    it.state = "done"; it.url = body.url; it.sent = it.total; it.tries = 0;
    sentStillFor(it);
  } else if (TRAY_REFUSED.has(status)){
    it.state = "refused";
  } else {
    it.tries++;
    if (it.tries < upTries(it.total)){
      it.state = "wait";
      clearTimeout(it.timer);
      it.timer = setTimeout(() => upAgain(it), backoffMs(it.tries));
    } else { it.state = "failed"; it.failedAt = Date.now(); }
  }
  owner.redraw();
  owner.settled(it);
  owner.pump();
}
// the tray's own name for it, as the rail's tests and the draft store call it
function trayLanded(el, it, status, body){
  if (!it.owner) it.owner = trayOwner(el);
  upLanded(it, status, body);
}
function upAgain(it){
  clearTimeout(it.timer);
  if (it.gone || it.state !== "wait") return;
  it.state = "queued";
  it.owner.redraw();
  it.owner.pump();
}

// a tap on a file that did not get through starts another round of tries; a
// tap on one waiting out its backoff tries it now
function upRetry(it){
  if (it.gone) return;
  if (it.state === "wait"){ upAgain(it); return; }
  if (it.state !== "failed") return;
  it.state = "queued"; it.tries = 0; it.failedAt = 0;
  it.owner.redraw();
  it.owner.pump();
}
function trayRetry(el, it){
  if (!it.owner) it.owner = trayOwner(el);
  const was = it.state;
  upRetry(it);
  if (was === "failed") el.tick();
}
// the app is on screen again, or the network is back: every file waiting out
// a backoff is tried now, as the messages are. a file of a sent message that
// gave up in this very page is given another round, since the message is the
// reader's and nothing but a mark says it has not gone; one kept from before
// a reload waits for the reader, as it was left
function upWakeItems(owner, again){
  for (const it of owner.items()){
    if (it.state === "wait") upAgain(it);
    else if (again && it.state === "failed" && it.failedAt && !it.lost) upRetry(it);
  }
}
function upWake(){
  for (const el of Object.values(els)) if (el.trayItems && el.trayItems.length) trayOwner(el).wake();
  for (const rec of OUTBOX) rec.owner.wake();
}
// hung on the first file picked and not before, so a page that never picks one
// (and a sandbox that loads this file bare) carries no listener for it
let trayListening = false;
function trayListen(){
  if (trayListening) return;
  trayListening = true;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) upWake(); });
  window.addEventListener("pageshow", upWake);
  window.addEventListener("online", upWake);
}

// the cross: the file leaves the tray, and an upload of it still going is let go
function trayRemove(el, it){
  if (it.gone) return;
  trayForget(it);
  el.trayItems = el.trayItems.filter(o => o !== it);
  trayLeave(el, [it]);
  trayDraw(el);
  el.tick();
  draftSave(draftCardOf(el));
  trayRelease(el);
  trayPump(el);
}
function trayForget(it){
  it.gone = true;
  clearTimeout(it.timer);
  clearTimeout(it.quiet);
  if (it.xhr){ const xhr = it.xhr; it.xhr = null; xhr.abort(); }
}

// a send pressed while speech to text still has words for the card's box (the
// faint words heard so far, or the last words of a listening that has just
// ended, Dictation.wire's pending) does not take the box as it stands, which
// would send the black words and leave the rest to land in the empty box
// afterwards as a second message. At the press the box's words, where its caret
// stands in them, whether any were dictated, and the message's files as the page
// puts them with words (build, made before the tray empties) are taken here;
// the page then empties the box as any send does, and the send itself waits for
// the last words (Dictation.wire's wait). When they are in, the message is what
// the box would have held had they landed first (wordsHeldMessage): the words
// in place of the faint ones, at the caret, and the dictation mark as ever
// the place the dictation begins is taken at the press too, among the box's own words, and moves
// with the words that come; lead is how far into the message build puts the box's words (files
// ahead of them), so the place can be given in the finished message
function wordsHeldTake(ta, build, lead = 0){
  return { row: ta.value, at: ComposeFormat.caretOf(ta), dictated: ComposeFormat.dictated(ta), from: ComposeFormat.dictatedAt(ta),
    lead, build };
}
// coming: at the press, speech to text still has words on their way for the
// box (Dictation.wire's pending), so the message is drawn dictated from the
// press, as it will be once they are in. drawn plain until they came, its
// bubble took the microphone on in the air and the first line's words slid
// over it
// the place the dictation begins in the finished message is the earlier of where the spoken words
// the box held began and where the last words went in, or -1 when the message holds no dictated
// word yet (coming, or none): its bubble then draws as any dictated message with no place does
function wordsHeldMessage(held, words, coming = false){
  const typed = ComposeFormat.outgoing(ComposeFormat.withWords(held.row, held.at, words));
  const dictated = held.dictated || /\S/.test(words) || coming;
  const at = dictated ? ComposeFormat.wordsFrom(held.row, held.at, words, held.from) : -1;
  return { text: held.build(typed), dictated, from: at >= 0 ? held.lead + at : -1 };
}

// a send pressed while files were still on their way: the words stay in the
// row until the files have landed
function trayHoldSend(id, opts){
  const el = els[id];
  el.trayHold = { advance: opts.advance, wait: new Set(el.trayItems.filter(trayMoving).map(it => it.key)) };
}
// the files a held send waited for have landed: it goes now, or, when one of
// them did not get through, it stays in the row and the square wears its mark
function trayRelease(el){
  const hold = el.trayHold;
  if (!hold) return;
  const waited = el.trayItems.filter(it => hold.wait.has(it.key));
  if (waited.some(trayMoving)) return;
  el.trayHold = null;
  if (waited.some(it => it.state !== "done")) return;
  doSend(el.trayCard, { advance: hold.advance });
}

// the message's text: the pictures on one line and in a paragraph of their
// own, which is what makes two to four of them stand as the card's grid, then
// every other file on a line of its own, then the words
function trayMessage(el, typed){ return trayLayout(el.trayItems, typed); }
function trayLayout(items, typed){
  const done = items.filter(it => it.state === "done");
  const pics = done.filter(it => it.kind === "image").map(it => it.url).join(" ");
  const files = done.filter(it => it.kind !== "image").map(it => it.url).join("\n");
  return [pics, files, typed].filter(Boolean).join("\n\n");
}
// the files that went with a message leave the tray; one that did not upload
// stays, so nothing picked is lost without a word
function trayTake(el){
  const going = el.trayItems.filter(it => it.state === "done");
  if (!going.length) return;
  for (const it of going) trayForget(it);
  el.trayItems = el.trayItems.filter(it => it.state !== "done");
  trayLeave(el, going);
  trayDraw(el);
}

// the leaving squares shrink and fade where they stand. with others staying,
// each leaving one gives up its seat at once and keeps only its picture, and
// the ones after it slide into the room from where they were; with none
// staying, the tray eases its own height shut under them
function trayLeave(el, leaving){
  const tray = el.tray, beat = trayBeat();
  const drop = [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.8)" }];
  const gone = sq => { for (const url of leaving.find(it => it.sq === sq)?.urls || []) URL.revokeObjectURL(url); sq.remove(); };
  if (!el.trayItems.length){
    const height = tray.offsetHeight;
    const cs = getComputedStyle(tray);
    const pad = parseFloat(cs.paddingTop) || 0, padBottom = parseFloat(cs.paddingBottom) || 0;
    tray.classList.add("closing");
    for (const it of leaving) it.sq.animate(drop, beat);
    const run = tray.animate([{ height: height + "px", paddingTop: pad + "px", paddingBottom: padBottom + "px" },
                              { height: "0px", paddingTop: "0px", paddingBottom: "0px" }], beat);
    el.trayClosing = run;
    const end = () => {
      for (const it of leaving) gone(it.sq);
      if (el.trayClosing !== run) return;
      el.trayClosing = null;
      tray.classList.remove("on", "closing");
    };
    run.finished.then(end, end);
    return;
  }
  const stay = el.trayItems.map(it => it.sq);
  const before = stay.map(sq => sq.getBoundingClientRect());
  const seats = leaving.map(it => it.sq.getBoundingClientRect());
  for (const it of leaving) it.sq.classList.add("leaving");
  const box = tray.getBoundingClientRect();
  leaving.forEach((it, i) => {
    it.sq.style.left = (seats[i].left - box.left) + "px";
    it.sq.style.top = (seats[i].top - box.top) + "px";
  });
  stay.forEach((sq, i) => {
    const after = sq.getBoundingClientRect();
    const dx = before[i].left - after.left, dy = before[i].top - after.top;
    if (Math.abs(dx) > .5 || Math.abs(dy) > .5)
      sq.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], beat);
  });
  for (const it of leaving){
    const end = () => gone(it.sq);
    it.sq.animate(drop, beat).finished.then(end, end);
  }
}

// every square's dress from its file's state
function trayDraw(el){
  for (const it of el.trayItems) trayPaint(it, it.sq, it.arc);
}
function trayPaint(it, sq, arc){
  for (const state of ["up", "queued", "wait", "done", "failed", "refused"])
    sq.classList.toggle(state, it.state === state);
  sq.classList.toggle("indet", it.state === "up" && !it.measured);
  sq.classList.toggle("tappable", it.state === "failed" || it.state === "wait");
  const measured = it.state === "done" || (it.state === "up" && it.measured);
  arc.style.strokeDashoffset = !measured ? ""
    : String(TRAY_RING * (1 - (it.total ? Math.min(1, it.sent / it.total) : 0)));
  sq.setAttribute("aria-label", it.name + ": " + trayWords(it));
}
function trayWords(it){
  return it.state === "done" ? "uploaded" : it.state === "refused" ? "not attached" : it.state === "failed" ? "not uploaded"
    : it.state === "wait" ? "waiting to try again" : it.state === "queued" ? "waiting its turn" : "uploading";
}

// a card that has gone takes its tray with it
function trayDrop(el){
  for (const it of el.trayItems){
    trayForget(it);
    for (const url of it.urls) URL.revokeObjectURL(url);
  }
  el.trayItems = [];
  el.trayHold = null;
}

// the pace of a try that did not get through, shared by the rail and the phone's messages
const RETRY_MIN_MS = 1500, RETRY_MAX_MS = 30000;
function backoffMs(tries){ return Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.max(0, tries - 1)) * (0.8 + Math.random() * 0.4); }

// ---- a message that leaves before its files have gone ------------------------------
// a send pressed while files were still on their way does not wait in the row for
// them: the words leave the row and stand in the card as a message at once, with a
// square for each file under the words that shows how far it has gone, and the
// message goes to the board once its files are stored there, as the one message with
// its files it always was. the files, and the words with them, are kept in this
// browser's IndexedDB as long as the message has not gone (the file itself is kept
// only until it has been stored on the board), so a reload, a closed app or a dead
// phone picks the message up where it was left: a file goes on from the byte the
// board holds (upAsk), and a message whose files are in is sent. every message of
// the card keeps its order: while one waits on its files, the card's later sends
// stand behind it and go after it, whatever they hold, so an agent is never told
// "see the video above" before the video. other cards are not held. a message
// whose files could not be sent after the tries (upTries) stays in the card marked
// as not sent, across reloads, until the reader tries it again or takes it back:
// the words and the files go back in the typing row. the message's own send is one
// operation under an id made at the press, which the board answers from its receipt
// when the same send comes twice (/send, op), so a retry never lands it twice.
// the pages say how a record is drawn and sent (outboxPage): the phone makes its
// operation at the press and lets it go when the files are in, the Mac board
// draws a message of its own and posts it as a send that waited for its last words

function outboxMemoryStore(){
  const sends = new Map(), blobs = new Map();
  return {
    all: async () => [...sends.values()].map(s => JSON.parse(JSON.stringify(s))),
    put: async rec => { sends.set(rec.op, JSON.parse(JSON.stringify(rec))); return true; },
    del: async op => { sends.delete(op); },
    putBlob: async (key, blob) => { blobs.set(key, blob); return true; },
    getBlob: async key => blobs.get(key) || null,
    delBlob: async key => { blobs.delete(key); },
  };
}
function outboxIdbStore(db){
  const ask = (store, mode, work) =>
    new Promise(resolve => {
      try {
        const tx = db.transaction(store, mode);
        const req = work(tx.objectStore(store));
        tx.oncomplete = () => resolve({ ok: true, value: req.result });
        tx.onerror = () => resolve({ ok: false });
        tx.onabort = () => resolve({ ok: false });
      } catch (e) { resolve({ ok: false }); }
    });
  return {
    all: async () => (await ask("sends", "readonly", s => s.getAll())).value || [],
    put: async rec => (await ask("sends", "readwrite", s => s.put(rec))).ok,
    del: async op => { await ask("sends", "readwrite", s => s.delete(op)); },
    putBlob: async (key, blob) => (await ask("blobs", "readwrite", s => s.put(blob, key))).ok,
    getBlob: async key => (await ask("blobs", "readonly", s => s.get(key))).value || null,
    delBlob: async key => { await ask("blobs", "readwrite", s => s.delete(key)); },
  };
}
// the page's own storage, opened once. a browser that will not give one (private
// browsing, a sandbox) keeps the sends in memory for as long as the page lives,
// which is the most it can promise
function outboxStoreOpen(){
  if (outboxStoreP) return outboxStoreP;
  outboxStoreP = new Promise(resolve => {
    const memory = () => resolve(outboxMemoryStore());
    try {
      if (typeof indexedDB === "undefined" || !indexedDB){ memory(); return; }
      const open = indexedDB.open(OUTBOX_DB, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("sends")) db.createObjectStore("sends", { keyPath: "op" });
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      open.onsuccess = () => resolve(outboxIdbStore(open.result));
      open.onerror = memory;
      open.onblocked = memory;
    } catch (e) { memory(); }
  });
  return outboxStoreP;
}
// a store of the caller's own, in place of the browser's: a page that has none,
// and the tests, which keep one between two "pages" to stand for a reload
function outboxStoreUse(store){ outboxStoreP = Promise.resolve(store); }

// what is written down of a send: its words, its files as the board has them or as
// they stand, and nothing of a file's bytes, which are kept beside under its key
function outboxSaved(rec){
  return { op: rec.op, box: rec.box, typed: rec.typed, layout: rec.layout, at: rec.at, seq: rec.seq, state: rec.state,
    ...(rec.why ? { why: rec.why } : {}), extra: rec.extra,
    files: rec.items.map(it => ({ key: it.key, name: it.name, kind: it.kind, ext: it.ext, total: it.total,
      state: it.state === "done" || it.state === "failed" || it.state === "refused" ? it.state : "pending",
      ...(it.url ? { url: it.url } : {}), ...(it.lost ? { lost: true } : {}) })) };
}
function outboxWrite(rec){
  const saved = JSON.stringify(outboxSaved(rec));
  if (rec.written === saved) return;
  rec.written = saved;
  outboxStoreOpen().then(store => store.put(JSON.parse(saved)));
}
// a file's bytes are kept until the board has stored the file, and not a moment
// longer; one that could not be kept is a file that cannot be picked up again
// after the page is gone, which is only known when it is gone
function outboxWriteFiles(rec){
  for (const it of rec.items){
    if (it.state === "done" || !it.file || it.kept !== undefined) continue;
    it.kept = false;
    const file = it.file;
    outboxStoreOpen().then(store => store.putBlob(it.key, file)).then(ok => {
      it.kept = ok;
      // it landed on the board while it was being kept
      if (ok && it.state === "done") outboxStoreOpen().then(store => store.delBlob(it.key));
    });
  }
}

function outboxOwner(rec){
  const owner = {
    durable: true,
    items: () => rec.items,
    redraw: () => outboxDraw(rec),
    settled: it => {
      if (it.state === "done" && it.kept) outboxStoreOpen().then(store => store.delBlob(it.key));
      outboxSettle(rec);
    },
    pump: () => upPump(owner),
    wake: () => { upWakeItems(owner, true); outboxSettle(rec); },
  };
  return owner;
}
function outboxNew(op, box, typed, extra){
  const rec = { op, box, typed, layout: outboxPage.layout, at: Date.now(), seq: ++outboxSeq, items: [],
    state: "up", extra };
  rec.owner = outboxOwner(rec);
  return rec;
}

// the press: the card's files that are stored or still on their way leave its
// tray for the new record, their uploads going on as they were, and the record
// is written down at once. one whose tries ran out in the tray goes too, on a new
// round of tries, so the words never leave without it; one the board refused stays
// in the tray under its mark. a send pressed behind another of its card, with no
// file moving, is a record too (it goes after the one before it)
function outboxStart(el, id, op, typed, extra = {}){
  trayListen();
  const rec = outboxNew(op, id, typed, extra);
  rec.items = el.trayItems.filter(it => it.state === "done" || it.state === "failed" || trayMoving(it));
  for (const it of rec.items){
    it.owner = rec.owner;
    if (it.state === "failed"){ it.state = "queued"; it.tries = 0; it.failedAt = 0; }
  }
  OUTBOX.push(rec);
  trayHandOff(el, rec.items);
  outboxSettle(rec);
  outboxWriteFiles(rec);
  upPump(rec.owner);
  return rec;
}
// the page has drawn the message, so a record that is ready may be let go (outboxPump)
function outboxAttached(rec){
  rec.attached = true;
  outboxPump(rec.box);
}
// a record whose files the page has lost (a send kept past a browser that did not keep their
// bytes): it is marked not sent, with the cross to take its words back, and nothing to try again
function outboxLost(op, box, typed){
  const rec = outboxNew(op, box, typed, {});
  rec.state = "failed"; rec.why = "lost"; rec.attached = true; rec.written = "lost";
  OUTBOX.push(rec);
  outboxDraw(rec);
  return rec;
}
// the files leave the tray with the press, as they do with any send, and are not
// let go: the squares shrink away and the uploads go on under the record
function trayHandOff(el, items){
  if (!items.length) return;
  el.trayItems = el.trayItems.filter(it => !items.includes(it));
  trayLeave(el, items);
  trayDraw(el);
  el.tick();
}

// where a record stands, from its files: not sent when one failed or was refused,
// ready when every file is stored, on its way otherwise. a change is written
// down, and a record that is ready is let go when it is its turn. a record marked
// not sent is a send nobody is trying, so its card is given back as the board has
// it, and one tried again is grey again, as any send is (sendHolds)
function outboxSettle(rec){
  const bad = rec.items.find(it => it.state === "failed" || it.state === "refused");
  const was = rec.state;
  if (bad){
    rec.state = "failed";
    rec.why = bad.lost ? "lost" : bad.state === "refused" ? "refused" : "upload";
  } else {
    delete rec.why;
    rec.state = rec.items.every(it => it.state === "done") ? "ready" : "up";
  }
  outboxWrite(rec);
  if (rec.state === "failed" && was !== "failed") sendHoldDone(rec.box, rec.op, false);
  else if (was === "failed" && rec.state !== "failed") sendHoldPress(rec.box, rec.op);
  if (rec.state !== was) outboxDraw(rec);
  if (rec.state === "ready") outboxPump(rec.box);
}
// the card's first send that has not gone is the one that may be let go, and only
// when its files are all in: the ones behind it wait for it, ready or not
function outboxPump(box){
  const first = OUTBOX.find(r => r.box === box);
  if (!first || !first.attached || first.state !== "ready" || first.released) return;
  first.released = true;
  outboxPage.ready(first, outboxText(first));
}
function outboxAhead(box){ return OUTBOX.some(r => r.box === box); }
function outboxOf(op){ return op ? OUTBOX.find(r => r.op === op) || null : null; }

// the message as the board keeps it, once every file is stored: the page's own way
// of putting the files with the words (trayMessage and deskMessage)
function outboxText(rec){
  return rec.layout === "phone" ? trayLayout(rec.items, rec.typed)
    : [rec.typed, ...rec.items.filter(it => it.state === "done").map(it => it.url)].filter(Boolean).join("\n");
}

// the send has gone to the board (or been let go to the page's own operation, which
// keeps it from here): nothing of it is kept
function outboxDone(op){
  const at = OUTBOX.findIndex(r => r.op === op);
  if (at < 0) return;
  const rec = OUTBOX.splice(at, 1)[0];
  for (const it of rec.items) clearTimeout(it.timer);
  outboxStoreOpen().then(store => {
    store.del(rec.op);
    for (const it of rec.items) if (it.kept !== undefined) store.delBlob(it.key);
  });
  outboxPump(rec.box);
  // what waited for the card to have nothing ahead of it goes now
  if (!outboxAhead(rec.box)){
    const later = OUTBOX_AFTER[rec.box];
    delete OUTBOX_AFTER[rec.box];
    for (const run of later || []) run();
  }
}
// a send that has no record of its own (one waiting for the last spoken words) goes when the
// card has no send ahead of it that is waiting on its files
const OUTBOX_AFTER = {};
function outboxWhenClear(box, run){
  if (!outboxAhead(box)){ run(); return; }
  (OUTBOX_AFTER[box] ||= []).push(run);
}
// the reader's cross, or a card that has gone: the uploads stop, and nothing is kept
function outboxForget(op){
  const rec = outboxOf(op);
  if (!rec) return;
  for (const it of rec.items) trayForget(it);
  outboxDone(op);
}
// the arrow: every file that failed is tried again from where the board holds it,
// with a round of tries of its own. a file the board refused, or one the page no
// longer has, is not tried again
function outboxRetry(rec){
  if (!outboxRetriable(rec)) return;
  for (const it of rec.items) if (it.state === "failed") upRetry(it);
  outboxSettle(rec);
  outboxDraw(rec);
}
function outboxRetriable(rec){
  return rec.state === "failed" && rec.items.some(it => it.state === "failed") &&
    !rec.items.some(it => it.state === "refused");
}
// the cross: what the reader sent goes back where it came from. the words and
// the files that are stored come back for the page to put in the row and the
// tray, and the files that are not come back as the files themselves
function outboxTakeBack(rec){
  const back = { typed: rec.typed, stored: rec.items.filter(it => it.state === "done" && it.url).map(draftFile),
    files: rec.items.filter(it => it.state !== "done" && it.file).map(it => it.file) };
  outboxForget(rec.op);
  return back;
}
// the page asks of a mark's press (the arrow or the cross on a message's row): whether
// the record is the message of the row, so the press is answered here. a record that
// has been let go (outboxPump) is a send of the page's own from then on: the marks of
// one that did not get through are the send's, and the page answers them
function outboxAct(op, act, page){
  const rec = outboxOf(op);
  if (!rec || rec.released) return false;
  if (act === "retry") outboxRetry(rec);
  else if (act === "cross") page.back(rec, outboxTakeBack(rec));
  return true;
}

// what the cross puts back where the message came from: its words after what the row holds
// now, never over it, its stored files in the tray as they were, and the files that had
// not gone as the files themselves, which are sent again from the start
function outboxReturn(el, id, back){
  const draft = el.ta.value;
  if (back.typed) el.ta.value = draft.trim() ? draft.trimEnd() + "\n\n" + back.typed : back.typed;
  trayRestore(el, back.stored);
  if (back.files.length) trayAdd(id, back.files);
  el.tick();
  draftSave(draftCardOf(el));
}

// a record is drawn whenever one of its files moves or changes. a change in what
// the bubble holds (a file's state, a new picture, the record's own) is the page's
// to draw again; progress alone is painted in the squares standing
function outboxKey(rec){
  return rec.state + "/" + (rec.why || "") + "/" + rec.items.map(it => it.key + ":" + it.state + ":" + (it.still ? "s" : "")).join(",");
}
function outboxDraw(rec){
  const key = outboxKey(rec);
  if (key !== rec.drawn){ rec.drawn = key; outboxPage.redraw(rec); }
  outboxPaint(rec);
}
function outboxPaint(rec){
  if (typeof document === "undefined" || !document.querySelectorAll) return;
  for (const msg of document.querySelectorAll(".answmsg[data-op=\"" + rec.op + "\"]")) answeredPending(msg, rec);
}
// ---- after a reload -------------------------------------------------------------------
// every record this page's layout wrote is read back with its files' bytes: a
// stored file is stored, one with its bytes goes on from where the board holds
// it, one whose bytes were not kept is lost, and the record says so. a record
// that was marked not sent stays so until the reader acts. the page then draws
// each (outboxPage.restored), as soon as the card it belongs to is there
let outboxLoading = null;
function outboxLoad(){
  if (outboxLoading) return outboxLoading;
  outboxLoading = (async () => {
    const store = await outboxStoreOpen();
    const saved = (await store.all()).filter(s => s && s.layout === outboxPage.layout && typeof s.op === "string" && Array.isArray(s.files));
    saved.sort((a, b) => a.seq - b.seq);
    for (const s of saved){
      outboxSeq = Math.max(outboxSeq, s.seq || 0);
      if (OUTBOX.some(r => r.op === s.op)) continue;
      const rec = outboxNew(s.op, s.box, s.typed, s.extra || {});
      rec.at = s.at; rec.seq = s.seq;
      for (const f of s.files){
        const it = { key: f.key, file: null, name: f.name, kind: f.kind, ext: f.ext, total: f.total,
          sent: 0, tries: 0, measured: false, urls: [], state: "queued", posted: true, owner: rec.owner };
        if (f.url){ it.state = "done"; it.url = f.url; it.sent = f.total; }
        else if (f.lost || f.state === "refused"){ it.state = "refused"; it.lost = !!f.lost; }
        else {
          const blob = await store.getBlob(f.key);
          if (blob){
            it.file = typeof File === "function" && !(blob instanceof File) ? new File([blob], f.name, { type: blob.type }) : blob;
            it.kept = true;
            // one the reader was told had failed waits for the reader
            if (f.state === "failed") it.state = "failed";
          } else { it.state = "refused"; it.lost = true; }
        }
        rec.items.push(it);
      }
      OUTBOX.push(rec);
      outboxSettle(rec);
      upPump(rec.owner);
    }
    outboxAttach();
    trayListen();
  })();
  return outboxLoading;
}
// the records the page has not drawn yet are drawn when their card stands (the page
// calls this after each reading): "wait" is a card not made yet, "drop" a record
// the page has no use for. a record the page sent itself is attached from the press
function outboxAttach(){
  for (const rec of [...OUTBOX]){
    if (rec.attached) continue;
    const state = outboxPage.restored(rec);
    if (state === "drop"){ outboxForget(rec.op); continue; }
    if (state === "yes"){
      rec.attached = true;
      // drawn as at the press, which turned its card grey: one marked not sent is a send nobody is trying
      if (rec.state === "failed") sendHoldDone(rec.box, rec.op, false);
      outboxDraw(rec);
      outboxPump(rec.box);
    }
  }
}
// the cards that are on the board: a record of a card that was deleted has nowhere to go
function outboxCards(onBoard){
  for (const rec of [...OUTBOX]) if (!onBoard.has(rec.box)) outboxForget(rec.op);
}

// the send square's seat. it is bottom aligned in the row, the way the chat
// panel pins its arrow to the pill's bottom edge so it holds still while the
// box grows, and the margin written here lifts its middle to the middle of the
// line the row's last line stands on once the row has grown past its floor:
// a half line over the row's bottom padding. the margin reads nothing of the
// words, so the square holds still from the first word to the cap and past it.
// it once followed the last line of type, which moved it: a row of one line
// stands at its floor, which is taller than a line and its padding, with the
// line at its top, so the first wrap dropped the square by the difference
// (about 2px at the usual size, 6px at the smallest); each new line moved it
// by the row's rounding; and while speech to text listened the words heard so
// far, on a layer over the plain field, were not in the field's scroll height,
// so past the cap the row was read as not scrolling and the square dropped below
// the last line until the words landed. on a row of one line at its floor the
// square stands that difference under the line's middle, nearer the middle of
// the letters themselves, which sit low in their line.
// the plus is not seated here: it has left the row for a bar of its own, and
// that bar stands it on the row's own floor, so it holds
// the bottom however many lines the row has grown to. css alone puts it there,
// so a margin written onto it here could only lift it off the floor it keeps.
// the padding, the line and the square are all the row's own pixels, so a page
// drawn scaled (the Mac board's stage) seats it the same
function seatSquare(ta, square){
  const cs = getComputedStyle(ta);
  const lh = parseFloat(cs.lineHeight), pb = parseFloat(cs.paddingBottom);
  if (!lh || !ta.getBoundingClientRect().height) return;
  square.style.marginBottom = (pb + lh / 2 - square.offsetHeight / 2) + "px";
}

// ---- the messages the answer was given ------------------------------------------
// the plain grey panel between the card's title and the completed answer under
// it. it holds exactly the messages THAT answer was given, which is a fact only
// the board can state: the board notes them at the moment it hands them over,
// keeps the note across the progress notes written on the way, and writes it
// down beside the answer when the answer is recorded. nothing here works it out
// from what happens to stand nearby, so a reply the board recorded nothing for
// shows no panel at all rather than a guess.
//
// the panel is one block and nothing else: no frame around it, no bubble inside
// it, no time and no label. the messages stand in it one under another in the
// order they were sent, with a blank line between one message and the next. a
// batch taller than the panel's preview is shown cut to its first lines, fading
// out over a strip at the panel's foot that carries a small arrow pointing down,
// and a click or a tap anywhere on it opens the whole batch in place, on the old
// answered box's own fold run, with the arrow turning to point up; another cuts
// it back the same way. a batch that fits the preview is simply shown whole,
// with no strip, no arrow and nothing to press. the desktop card, the phone card
// and the small card all build it here and draw it from the one set of rules in
// card-tokens.css, each at its own size. the messages sent and still waiting
// for an answer stand at the foot of the card in this very panel (see the
// messages waiting for a reply, below), so the two read as one thing.

// what the board recorded one reply was given, or nothing when it recorded
// none. an empty list is an answer and not a silence: it says that reply was
// handed nothing, and nothing is then what the card shows. a reply with no
// record at all (one answered before the board kept this) is unknown, and
// unknown is never drawn as a batch of none
function answeredBatch(meta){
  return meta && meta.id && Array.isArray(meta.answered) ? meta.answered : null;
}

// one card out of the state the page is holding
// by an index of the list (id to card), made once for the list and made again if its length or
// cardsWritten moves, so a link to a card does not search every card of the board
const stateIndex = new WeakMap();
function stateBoxOf(id){
  const boxes = lastState && lastState.boxes;
  if (!boxes) return null;
  let index = stateIndex.get(boxes);
  if (!index || index.length !== boxes.length || index.written !== cardsWritten){
    const cards = new Map();
    for (const b of boxes) if (b && !cards.has(b.id)) cards.set(b.id, b);   // the first card of an id, as a search finds it
    stateIndex.set(boxes, index = { length: boxes.length, written: cardsWritten, cards });
  }
  return index.cards.get(id) || null;
}
// the reply a card is showing right now, as the panel reads it. the board
// names the card's last COMPLETED reply and what it was given; replyKind says
// whether that reply is the text standing on the card, so a progress note
// written over it is never presented as an answer of its own and never borrows
// the answer's batch
function liveAnswered(b){
  if (!b || b.replyKind !== "agent" || !b.replyId) return null;
  return { id: b.replyId, answered: Array.isArray(b.answered) ? b.answered : null };
}
// and the same for one page of the history. the entries ride beside the
// replies, one per reply and in the same order, so an older page carries its
// own batch rather than the live card's. a reply written before the board kept
// any of this has no entry, and stays exactly as readable as it always was
// with no batch invented for it
function histAnswered(list, step){
  const meta = list && list.meta;
  const one = meta && meta[list.length - step];
  if (!one || !one.id) return null;
  return { id: one.id, answered: Array.isArray(one.answered) ? one.answered : null };
}

// the panel's one arrow, centred in the strip at the panel's foot. it points
// down at the rest of a cut batch, and the sheet turns it over to point up
// while the batch stands open. a path and not a font glyph, so its weight holds
// at any scale; it is the chevron the old sent box drew, turned over
const ANSWERED_CHEV = '<svg class="answchev" width="11" height="7" viewBox="0 0 11 7"' +
  ' fill="none" aria-hidden="true"><path d="M1 1.35 5.5 5.65 10 1.35" stroke="currentColor"' +
  ' stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// the panel's markup, built here so no surface can drift from another: the cut,
// the column of messages inside it, and the strip at the foot that carries the
// arrow. room is who the surface wants told once the panel has changed its own
// height and stopped: the desktop card re-snaps the answer's lines on it, and
// the small card has nobody to tell
function answeredPanel(room){
  const panel = h("div", "answered");
  panel.innerHTML = '<div class="answclip"><div class="answstack"></div></div>' +
    '<div class="answfoot">' + ANSWERED_CHEV + "</div>";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "your messages that the reply below answers");
  panel.answRoom = room || null;
  panel.addEventListener("click", e => {
    // a batch shown whole has nothing more to show
    if (!panel.classList.contains("more")) return;
    // a link or a player inside a message keeps its own press, and a press that
    // ends picking out some of the words is a copy rather than a request
    if (e.target && e.target.closest && e.target.closest("a, button, audio, video")) return;
    if (boxHasSelection(panel)) return;
    toggleAnswered(panel);
  });
  // whether a batch runs past the preview can only be read off a panel that is
  // laid out, and a card that is not on screen is not. so it is read again
  // whenever the column of messages changes size: the card coming on screen,
  // the window being resized, a picture in a message landing. the strip comes
  // and goes with the answer, so a change in it is a change in the room
  if (typeof ResizeObserver !== "undefined"){
    panel.answWatch = new ResizeObserver(() => {
      if (fitAnswered(panel) && panel.answRoom) panel.answRoom();
      sentStop(panel);
    });
    panel.answWatch.observe(panel.querySelector(".answstack"));
  }
  // an opened sent bubble's cut is the lane that scrolls, and wears the board's fades
  panel.querySelector(".answclip").addEventListener("scroll", () => sentBands(panel), { passive: true });
  return panel;
}

// what a press on the panel's arrow does, and the bubble keys with it
// (answeredKey). a batch shown whole has no arrow and nothing more to show. the
// class is the way the run is heading, so a press that catches a run turns it
// round rather than repeating it. true means the panel was opened or cut back
function toggleAnswered(panel){
  if (!panel || !panel.classList.contains("more")) return false;
  openAnswered(panel, !panel.classList.contains("open"));
  return true;
}

// control+shift+w and s: the card's top bubble (el.answ, the messages the reply
// on the card answered) and its bottom one (el.sent, the newest of the bubbles
// still waiting at its foot), each opened or cut back as a press on its arrow
// does. they come from where the section chords may come from; a card with no
// such bubble, or one shown whole, leaves the key alone
function answeredKey(e, el, which){
  const panel = el && (which === "sent" ? el.sent : el.answ);
  if (!panel || !panel.classList.contains("more") || !sectionChordSource(e.target, el)) return false;
  e.preventDefault();
  return toggleAnswered(panel);
}

// the open and the cut back, run the way the old answered box ran its fold,
// which is the card's one fold: the height carries the change, over the sheet's
// --answ-move (the old --pend-move, 330ms) on the card's --gentle curve, with
// the edge clipped as it goes. the far end is measured on the real destination
// before the run starts, so the height the run stops on is the height the sheet
// gives anyway and taking the inline numbers off at the end moves nothing. a
// press that catches a run freezes it where it stands and aims it back from
// there, every run is numbered so a finish that belongs to an interrupted run
// changes nothing, and two ends can finish one: the transition, and a timer
// behind it for a run with nothing to transition. whoever wants to know about
// the room is told once, when the run has landed, and never on a frame of it.
// what the old box also moved, its column of rows sliding onto its seat and
// fading in, is not copied: here the first lines are already on screen when
// the batch is cut, and the words being read are not the thing to move.
// the dissolve at the cut is a strip of the panel's grey drawn once over the
// foot of the cut, and the run only fades it: out as the batch opens, back in as
// it is cut. its strength is held inline where it stood while the far end is
// measured, the way the height is, so a press that catches a run turns the
// fade round from where it stands as well. nothing in a run is a mask, so no
// frame of it has a dissolve to draw again.
// the two ends stay on the panel for the length of the run (answSpan), for a
// page that has to hold one of its own measures still while the panel moves.
//
// cutting back is one motion: the panel's foot comes up, and the answer under
// it with it, on the height's run. the panel rides at the head of the answer's
// own scroller (answView), and the arrow of a batch opened taller than the view
// is reached by scrolling the panel's head up out of sight. from there the
// answer under the panel would rise by all the cut takes, so the scroll goes
// back on every frame of the run by as much as the cut has taken so far
// (followCut), read off the height the frame is drawn at, up to the part of the
// panel that stands above the view: the answer and the panel's foot stay
// exactly where they stand on the screen, the panel's head stays above the view
// until the run ends, and the words in the part of the panel still in sight
// slide down as it shortens. a cut longer than the part hidden above scrolls
// back by the hidden part and no further, and the answer rises by the rest. a
// panel whose head is in sight has nothing hidden above it, and is cut from its
// foot with the scroll left alone. the browser pulls a scroll that a shortening
// layout leaves past the end of the answer, and it did so at the start of the
// cut, a step ahead of it, so the view shifted before the panel moved. so room
// is held under the answer for the run (holdSlack), enough that the view is
// never stood past its end at any frame, before anything is measured, kept from
// being let go of while the run is on (answHeld), and once it has landed only
// what the view stands on is kept (trimSlack), which is until the scroll moves
// off it. the room also covers an answer short enough to end in it, and a
// keyboard the press put away giving the view its room back while the run is on.
// a scroll that anything else moves during the run is left to it.
// a panel whose own lane was scrolled while it stood open (the sent panel's
// cut, or a small card's seat) comes down to the head of its batch over the
// same run, on a transform, rather than jumping there first.
// motion the reader has asked not to see is a plain flip, as the old fold's was,
// and the view is held for it too
const FOLD_TIMER_MS = 430;   // behind the sheet's run, for a fold with nothing to transition
function openAnswered(panel, open){
  const clip = panel.querySelector(".answclip");
  const mine = panel.answRun = (panel.answRun || 0) + 1;
  // a cut back, from its start until its landing has told the room: the band
  // coming down with a sent bubble takes the answer down with it (sentKeepScroll)
  panel.answCut = !open;
  // where the run starts: whatever the cut and its dissolve stand at now, mid
  // run included
  const from = clip.getBoundingClientRect().height;
  let shadeFrom = answeredShade(panel);
  // an open bubble that showed more below wears its dissolve from the first frame of the cut, so
  // the last line never flashes to full ink when the mask comes off for the run
  if (!open && sentLane(panel) && (parseFloat(clip.style.getPropertyValue("--downband")) || 0) > 0) shadeFrom = "1";
  // cutting back: how far the batch's own lane is scrolled, read before
  // anything is laid out again
  const lane = open ? null : answeredLane(panel);
  const off = lane ? lane.scrollTop : 0;
  settleAnswered(panel);
  // the scroller the panel rides in, where the reader has it, and how much
  // answer there is with no room held under it, the panel standing as tall as
  // its sheet gives it (wide), which is more than from for a run caught opening
  const seat = panel.answView || null;
  const view = open ? null : seat;
  const at = view ? view.scrollTop : 0;
  // the part of the panel above the top of the view, in whole points so the head
  // is never scrolled into sight
  const hidden = view ?
    Math.floor(Math.max(0, view.getBoundingClientRect().top - panel.getBoundingClientRect().top)) : 0;
  const whole = view ? view.scrollHeight - heldSlack(view) : 0;
  const wide = view ? clip.getBoundingClientRect().height : 0;
  if (view) holdSlack(view, heldSlack(view) + from);   // room enough that no layout below can pull the scroll
  // a cut always shows the head of the batch, so a lane that was scrolled while
  // the panel stood open starts there; the run below carries the words down
  // to it rather than the lane jumping
  if (lane) lane.scrollTop = 0;
  panel.classList.toggle("open", open);
  // the column may have been resized while it stood open
  if (!open) fitAnswered(panel);
  // an opening sent bubble in a large card's foot ends on a whole line of the room it is given,
  // read before the run is measured so the run lands exactly there
  if (open) sentStop(panel);
  const still = typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const to = clip.getBoundingClientRect().height;
  // the room the answer needs under it so the view is never stood past its end,
  // at any frame, most of all at the foot of the run. the view can grow while the
  // run is on, as tall as the window under its top: a press on the phone puts the
  // keyboard away, and the view takes its room back
  const reach = view ? Math.max(view.clientHeight,
    (typeof innerHeight === "number" ? innerHeight : 0) - view.getBoundingClientRect().top) : 0;
  const room = view && at > 0 ? Math.max(0, Math.ceil(at + reach - whole + wide - to)) : 0;
  if (still || !from){
    if (view) view.scrollTop = at - Math.max(0, Math.min(hidden, from - to));
    if (seat) trimSlack(seat);
    if (panel.answRoom) panel.answRoom();
    panel.answCut = false;
    sentBands(panel);
    return;
  }
  // an opening sent bubble that is still cut (more is past the room) holds its dissolve through
  // the run, and the mask's foot fade takes over at the landing
  const shadeTo = panel.classList.contains("more") && !open ||
    open && sentLane(panel) && clip.scrollHeight > to + 1 ? "1" : "0";
  // the words the lane had scrolled up, held where the reader saw them
  const words = lane === clip ? panel.querySelector(".answstack") : lane ? panel : null;
  clip.style.height = from + "px";
  clip.style.setProperty("--answ-shade", shadeFrom);
  if (words && off) words.style.transform = "translate3d(0, " + (-off) + "px, 0)";
  void clip.offsetWidth;   // the start values land untimed
  panel.answSpan = { from, to, band: null };
  panel.classList.add("motion");
  clip.style.height = to + "px";
  clip.style.setProperty("--answ-shade", shadeTo);
  if (words && off) words.style.transform = "";   // and down to the batch's head on the run
  // the room this run needs in place of what the measuring held, with the
  // reader where they were, in the same step, before any frame is drawn
  if (view){
    holdSlack(view, room);
    view.scrollTop = at;
    view.answHeld = true;
  }
  const follow = view && hidden > 0 ? followCut(panel, view, clip, at, hidden, from) : null;
  const done = e => {
    if (e && (e.target !== clip || e.propertyName !== "height")) return;
    clip.removeEventListener("transitionend", done);
    clearTimeout(timer);
    if (mine !== panel.answRun) return;   // a newer run owns the panel now
    if (follow) follow.land(to);
    settleAnswered(panel);
    if (!open) fitAnswered(panel);
    if (seat) trimSlack(seat);
    if (panel.answRoom) panel.answRoom();
    panel.answCut = false;
    sentBands(panel);
  };
  clip.addEventListener("transitionend", done);
  const timer = setTimeout(done, FOLD_TIMER_MS);
}

// the scroll going back with a cut, on every frame of its run: the frame's own
// height is read in the frame callback, which runs after the transition's value
// for that frame is set and before it is laid out and drawn, so the scroll and
// the height are written for the same frame. land writes the far end, for a run
// that ends between frames or on its timer. a scroll that is not where the last
// write left it has been moved by something else, and is not written again
function followCut(panel, view, clip, at, hidden, from){
  const mine = panel.answRun;
  const run = { seen: view.scrollTop, moved: false };
  const write = height => {
    if (run.moved) return;
    if (Math.abs(view.scrollTop - run.seen) > 1){ run.moved = true; return; }
    view.scrollTop = at - Math.max(0, Math.min(hidden, from - height));
    run.seen = view.scrollTop;
  };
  const frame = () => {
    if (panel.answRun !== mine || !panel.answSpan || run.moved) return;
    write(clip.getBoundingClientRect().height);
    if (!run.moved) requestAnimationFrame(frame);
  };
  run.land = write;
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(frame);
  return run;
}

// the run's own dress taken off: the timing and the inline ends, so the panel
// stands at the height and the dissolve the sheet gives it
function settleAnswered(panel){
  const clip = panel.querySelector(".answclip");
  const view = panel.answView;
  // room for all the clip's height that may come off, so no layout on the way
  // can pull the scroll; whoever settles lets go of what the view does not
  // stand on
  if (view && view.answHeld){
    holdSlack(view, heldSlack(view) + clip.getBoundingClientRect().height);
    view.answHeld = false;
  }
  panel.classList.remove("motion");
  panel.answSpan = null;
  clip.style.height = "";
  clip.style.removeProperty("--answ-shade");
  // and the hold a scrolled lane's words were given, if a run was cut short on it
  for (const node of [panel, panel.querySelector(".answstack")])
    if (node.style.transform) node.style.transform = "";
}

// the lane a panel's batch scrolls in while it stands open, if it has been
// scrolled: the cut itself where the page caps the opened batch (the large
// cards' sent panel), or the seat the panel stands in where the seat is capped
// instead (the small card). a panel riding in the answer's own scroller has no
// lane of its own; that scroller is its view
function answeredLane(panel){
  const clip = panel.querySelector(".answclip");
  if (clip.scrollTop > 0) return clip;
  const seat = panel.parentNode;
  if (seat && seat !== panel.answView && seat.scrollTop > 0) return seat;
  return null;
}

// whether a panel is a waiting message in a large card's foot, where an opened one gives way
// inside the seat and its cut is the lane (card-tokens.css, .pendwrap). the small card's seat is
// the lane there, and has none of this
function sentLane(panel){
  return panel.classList.contains("sent") && !!panel.closest(".pendwrap");
}

// where an opened waiting message in a large card's foot ends. the seat may stand as tall as the
// room under the title, so a message that fits shows whole; a longer one is cut at the foot of the
// last line that stands whole in the room the seat gives it, written as --sent-stop, so no line is
// ever sliced, and the lane's fades (sentBands) say there is more. a picture or a row of upload
// squares counts as one box, and if none fits whole (a picture taller than the room) no stop is
// written and the fade marks the cut. the room is read again when the card's foot changes size
// (the seat's own watch, below) and when the column of messages does (answWatch), never on a
// frame of a run: the stop is the height the run lands on
function sentStop(panel){
  const clip = panel.querySelector(".answclip");
  if (!clip || !sentLane(panel) || !panel.classList.contains("open") || panel.classList.contains("motion")) return;
  const seat = panel.closest(".pendwrap");
  if (!panel.roomWatch && typeof ResizeObserver === "function"){
    // the room: the seat, and the lane itself, since the room it is given moves with what stands
    // beside it (the agent's sign leaving) while the seat is held at its cap and does not change
    // size. writing the stop settles in one more read (the same room gives the same stop)
    panel.roomWatch = new ResizeObserver(() => sentStop(panel));
    panel.roomWatch.observe(seat);
    panel.roomWatch.observe(clip);
  }
  const had = clip.style.getPropertyValue("--sent-stop");
  const keep = clip.scrollTop;   // the reader's place, held through the read below
  clip.style.removeProperty("--sent-stop");   // the room the seat gives it
  const room = clip.clientHeight;
  let stop = 0;
  if (room && clip.scrollHeight > room + 1){
    const down = clip.scrollTop;
    const line = parseFloat(getComputedStyle(clip).lineHeight) || 0;
    for (const box of answeredInk(clip.querySelector(".answstack"))){
      if (box.edge) continue;
      const foot = box.bottom + down;
      if (foot <= room + .5 && foot > stop) stop = foot;
    }
    if (stop < line * 2 - .5 || stop >= room - .5) stop = 0;
  }
  const write = stop ? Math.round(stop * 100) / 100 + "px" : "";
  if (write) clip.style.setProperty("--sent-stop", write);
  else if (had) clip.style.removeProperty("--sent-stop");
  if (clip.scrollTop !== keep) clip.scrollTop = keep;
  sentBands(panel);
}
// the fades of an opened sent bubble's lane, the board's own pair
function sentBands(panel){
  const clip = panel.querySelector(".answclip");
  if (!clip || !sentLane(panel) || !panel.classList.contains("open") || panel.classList.contains("motion")) return;
  laneBands(clip);
}

// the ticket list's two bands for any lane that scrolls (tickBands): --upband is how far it has
// scrolled and --downband how far it still can, each in whole pixels and capped at one line of the
// panel's type (--answ-line), written on the lane itself, only when it changes. a remainder of a
// pixel or less is none: the phone's heights are fractional, and a 1px fold between the lane and
// its words is not more below. this feeds a mask and nothing else
function laneBands(lane){
  // one line of the panel's type in pixels: the cut's own line height (--answ-line is a calc
  // the browser leaves as text), read off the first cut a seat holds
  const probe = lane.classList.contains("answclip") ? lane : lane.querySelector(".answclip") || lane;
  const fade = parseFloat(getComputedStyle(probe).lineHeight) || 0;
  const rest = lane.scrollHeight - lane.clientHeight - lane.scrollTop;
  const up = lane.scrollTop > 1 ? Math.min(Math.round(lane.scrollTop), fade) : 0;
  const down = rest > 1 ? Math.min(Math.round(rest), fade) : 0;
  if (up !== lane.bandUp){ lane.bandUp = up; lane.style.setProperty("--upband", up + "px"); }
  if (down !== lane.bandDown){ lane.bandDown = down; lane.style.setProperty("--downband", down + "px"); }
}
// a seat that is itself the lane (the small card's two seats): its bands are read on its scroll,
// when it changes size and when what it holds changes (a panel opening or being cut back)
function armLaneBands(lane){
  if (lane.bandArmed) return;
  lane.bandArmed = true;
  const read = () => laneBands(lane);
  lane.addEventListener("scroll", read, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(read).observe(lane);
  if (typeof MutationObserver === "function")
    new MutationObserver(read).observe(lane, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  read();
}

// the room held under the answer while a panel over it is cut back, written on
// the answer's scroller as --answ-slack, which each page stands at the foot of
// the scroller's content as a spacer. never as the scroller's own padding: the
// scroller is a flex box, and a flex box cannot stand shorter than its padding,
// so room taller than the view pushed the scroller down past its card, and the
// band the fade over the typing row is cut to, measured off the scroller's
// foot, grew with it and stayed, masking the answer out
function heldSlack(view){
  return parseFloat(view.style.getPropertyValue("--answ-slack")) || 0;
}
function holdSlack(view, held){
  if (held > 0) view.style.setProperty("--answ-slack", Math.ceil(held) + "px");
  else view.style.removeProperty("--answ-slack");
  if (!view.answSlackWatch){
    view.answSlackWatch = true;
    view.addEventListener("scroll", () => trimSlack(view), { passive: true });
  }
}
// and let go of all of it the view is not standing on. the room is at the very
// foot of the scroller, so whatever of it lies below the view goes without a
// pixel on screen moving; what the view does stand on stays until the reader
// scrolls up off it, and goes as they do. a view at its top cannot be pulled,
// so it stands on none
function trimSlack(view){
  const held = heldSlack(view);
  if (!held || view.answHeld) return;
  const need = view.scrollTop > 0 ?
    Math.max(0, Math.ceil(view.scrollTop + view.clientHeight - (view.scrollHeight - held))) : 0;
  if (need >= held) return;
  if (need) view.style.setProperty("--answ-slack", need + "px");
  else view.style.removeProperty("--answ-slack");
}

// the strength the dissolve stands at now. the strip itself says, and a run
// caught part way reports the strength it has reached; where nothing can be
// read off it, the sheet's own word for the panel as it stands is the answer
function answeredShade(panel){
  const clip = panel.querySelector(".answclip");
  const now = parseFloat(getComputedStyle(clip, "::after").opacity);
  if (!isNaN(now)) return String(now);
  return panel.classList.contains("more") && !panel.classList.contains("open") ? "1" : "0";
}

// what counts as something to read. a line or a paragraph holding nothing but
// spaces, breaks or the invisible joiners a paste brings along is blank, and so
// is the air a paragraph break leaves and the air between two messages: a
// blank line of the panel's type, which is exactly what a cut can land in.
// the joiners are named by their code points so none of them sits unseen in
// this file: zero width space, non joiner and joiner, the word joiner and the
// byte order mark
const ANSWERED_JOINERS = String.fromCharCode(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff);
const ANSWERED_BLANK = new RegExp("^[\\s" + ANSWERED_JOINERS + "]*$");
const ANSWERED_TAIL = new RegExp("[\\s" + ANSWERED_JOINERS + "]+$");
// a sent message with files still on their way has something to show whatever its words are
function sentBlank(m){ return !m.pend && ANSWERED_BLANK.test(answeredText(m)); }
// the things in a message that are seen without being text
const ANSWERED_SEEN = new Set(["IMG", "VIDEO", "AUDIO", "CANVAS", "IFRAME", "HR"]);

// a message as the panel shows it: its words with any blank tail taken off, so
// a message that ends on empty lines ends on its last line with text. a send
// of this page's whose saved words it has worked out (sentCurseFree) shows
// those, as the board's copy of it will
// the microphone's character, put into the words at its place (answeredFrom) for the
// time a row is drawn, is given as put
function answeredText(m, put){
  let words = (m && (typeof m.saved === "string" ? m.saved : m.text)) || "";
  if (put) words = words.slice(0, put.at) + put.sign + words.slice(put.at);
  words = words.replace(ANSWERED_TAIL, "");
  return m && m.pend ? pendText(m.pend, words) : words;
}

// where the batch has ink: one box per line of text that has something on it,
// and one per picture, player or rule, each measured down from the top of the
// column of messages and stood on the whole line it sits in rather than on its
// letters alone, so the boxes meet where the lines do. a line of text is
// marked as text, so a cut is told running through words from one running
// through a picture. a row of upload squares (answeredPending) is one box, a
// picture's own, so the letters of a square's label are never read as the
// bubble's words. the row at the head of the bubble's first message is marked,
// and its box runs on over the space under it: everything under the row starts
// where that box ends, and the preview is counted from there (fitAnswered).
// a code block that is all the bubble holds is one box, its whole
// own, marked as its edge: it says only how far down the bubble stands,
// padding, label and all, so such a block whose words fit the cut is always shown
// whole. a one-line block's words are no ink at all (a label over the line would
// take it for a long batch); a longer block's words are ink as any text's are, so
// a block that runs past the cut folds like any text of that height
function answeredInk(stack){
  // measured from the cut's own top, not the stack's: a space above the first line (an attachment's
  // margin, which runs out through the stack) is inside the cut and takes its share of its height
  const cut = stack.closest(".answclip") || stack;
  const frame = cut.getBoundingClientRect();
  const top = frame.top;
  // and in the sheet's own pixels, the ones its cut and its lines are counted in: the Mac board scales
  // its whole stage to the window, and the screen's pixels are that scale of the sheet's
  const sheet = parseFloat(getComputedStyle(cut).width);
  const scale = sheet > 0 && frame.width > 0 && Math.abs(frame.width - sheet) > .5 ? frame.width / sheet : 1;
  const range = document.createRange();
  const boxes = [];
  const wraps = stack.querySelectorAll(".codeblockwrap");
  const soleBlock = wraps.length === 1 && (stack.textContent || "").trim() === (wraps[0].textContent || "").trim();
  const walk = node => {
    for (const child of node.childNodes){
      if (child.nodeType === 3){
        if (ANSWERED_BLANK.test(child.textContent)) continue;
        const line = parseFloat(getComputedStyle(child.parentNode).lineHeight) || 0;
        range.selectNodeContents(child);
        for (const r of range.getClientRects()){
          if (!r.height) continue;
          const spare = line > r.height / scale ? (line - r.height / scale) / 2 : 0;
          boxes.push({ top: (r.top - top) / scale - spare, bottom: (r.bottom - top) / scale + spare, text: true });
        }
      } else if (child.nodeType === 1){
        if (child.classList.contains("answfiles")){
          const r = child.getBoundingClientRect();
          const head = !!stack.firstElementChild && stack.firstElementChild.firstElementChild === child;
          const air = head ? parseFloat(getComputedStyle(child).marginBottom) || 0 : 0;
          if (r.height) boxes.push({ top: (r.top - top) / scale, bottom: (r.bottom - top) / scale + air, head });
        } else if (child.classList.contains("codeblockwrap") && soleBlock){
          // a bubble of nothing but one code block stands as tall as the block, its own padding and all, when
          // its words fit the cut: the words alone would leave the bubble cut at the last line, short of the
          // block's lower edge, and a label over a one-line block, at a small text size, would take it for a
          // long batch. a block of more lines gives its words as ink too, so one whose words run past the cut
          // is a long batch and folds like any text of that height
          const r = child.getBoundingClientRect();
          if (r.height) boxes.push({ top: (r.top - top) / scale, bottom: (r.bottom - top) / scale, edge: true });
          if (child.getAttribute("data-lines") !== "1") walk(child);
        } else if (ANSWERED_SEEN.has(child.tagName.toUpperCase())){
          const r = child.getBoundingClientRect();
          if (r.height) boxes.push({ top: (r.top - top) / scale, bottom: (r.bottom - top) / scale });
        } else walk(child);
      }
    }
  };
  walk(stack);
  return boxes;
}

// whether the batch has text past the preview, and where the preview ends.
// the sheet cuts a long batch at a whole number of lines and dissolves the last
// of them, whole and from its top to its foot: two lines down, or three
// when the batch's second line is blank (a paragraph break after
// the first line, or two messages joined by their blank line), which is the
// sheet's .gap and is set here, off the ink. the panel over the answer and
// each sent bubble are cut the same way. a batch of up to two lines (three
// when its second line is blank) is no long batch at all: it is shown whole and
// stands as tall as its text. the cut is kept only while the last line before
// it has text, standing whole above it or running across it with at least half
// of itself showing (to the pixel: the cut is a rounded height and the phone's
// line is not a whole number of them): when it
// lands in blank, a paragraph break, the air between two messages or a line
// with nothing on it, the preview is stopped at the foot of the last line that
// has text instead, and it is that line the cut dissolves. a batch with no
// text past the cut is no long batch at all, however tall its blank tail: it
// gets no strip, no arrow and no fade, and it stands exactly as tall as its
// text.
// an open panel shows everything and so cannot say, and neither can one part
// way through a run: each keeps the word it was opened under. a panel that is
// not laid out measures nothing and says nothing, and the observer asks again
// once it is. answers whether the panel's height changed with it: the strip
// coming or going, or the preview stopping somewhere else
function fitAnswered(panel){
  if (panel.classList.contains("open") || panel.classList.contains("motion")) return false;
  const clip = panel.querySelector(".answclip");
  if (!clip) return false;
  const had = clip.style.getPropertyValue("--answ-stop");
  const long = panel.classList.contains("more");
  const gapped = panel.classList.contains("gap");
  clip.style.removeProperty("--answ-stop");   // read the cut the sheet gives
  let cut = clip.clientHeight;
  if (!cut){
    if (had) clip.style.setProperty("--answ-stop", had);
    return false;
  }
  const line = parseFloat(getComputedStyle(clip).lineHeight) || 0;
  const whole = answeredInk(clip.querySelector(".answstack"));
  // a bubble whose first message opens with a row of upload squares (answeredPending) shows the row whole and
  // is cut under it, as it would be cut with no row: everything below is measured from the row's foot (base),
  // and the sheet's cut, which knows nothing of the row, is read off its own height and moved down by it
  const head = whole.find(box => box.head);
  const base = head ? head.bottom : 0;
  const laid = head ? whole.filter(box => !box.head).map(box => ({ ...box, top: box.top - base, bottom: box.bottom - base })) : whole;
  // a lone code block's edge (answeredInk) is no ink: it only stands the bubble down to the block's
  // lower edge
  const ink = laid.filter(box => !box.edge);
  const edge = laid.reduce((low, box) => box.edge ? Math.max(low, box.bottom) : low, 0);
  const sheetCut = () => base ? Math.round(parseFloat(getComputedStyle(clip).maxHeight)) || cut : clip.clientHeight;
  if (base) cut = sheetCut();
  // the second line is blank when no ink stands across the middle of it and
  // there is ink below it: a batch of one line has no second line to be blank
  const gap = line > 0 &&
    !ink.some(box => box.top < line * 1.5 && box.bottom > line * 1.5) &&
    ink.some(box => box.top >= line * 1.5);
  if (gap !== gapped){
    panel.classList.toggle("gap", gap);
    cut = sheetCut();   // the cut the sheet gives it now
  }
  const end = ink.reduce((low, box) => Math.max(low, box.bottom), 0);
  // a batch holds the cut's lines whole, and a little over them: a tall glyph
  // or a small inline box is not another line, and it is more than half a line
  // past the cut that makes a long batch. a line that cannot be read leaves
  // the sheet's own cut to say
  const more = line > 0 ? end > cut + line / 2 : end > cut + 1;
  let stop = 0;
  if (more){
    // the line the cut dissolves is the last line of the preview: it stands
    // whole above the cut when it has text, so the cut is kept while some text
    // stands in the last line before it, or runs across it with at least half
    // of itself showing
    const through = ink.some(box => box.bottom > cut - line / 2 && box.top <= cut - line / 2 + 1);
    const above = ink.reduce((low, box) => box.bottom <= cut + 1 ? Math.max(low, box.bottom) : low, 0);
    // a space above the first line (an attachment's margin) stands the lines off the sheet's line steps,
    // so the cut runs through the middle of a line and slices its letters: that line is shown whole
    // down to its foot when at least half of it shows, and the line above it is the last one shown
    // when less does. a picture the cut runs through is its preview, and keeps the cut
    const lifted = ink.reduce((high, box) => Math.min(high, box.top), Infinity) > 1;
    const sliced = lifted ? ink.filter(box => box.text && box.top < cut - 1 && box.bottom > cut + 1) : [];
    if (!through) stop = above;
    else if (sliced.length)
      stop = sliced.some(box => box.top > cut - line / 2 + 1) ? above : Math.max(...sliced.map(box => box.bottom));
  }
  const foot = Math.max(end, edge);
  if (!more && foot && Math.abs(foot - cut) > 1) stop = foot;
  // under a row of squares the sheet's cut cannot stand where it is, so the stop is always written, in
  // the bubble's own pixels, with the row's foot in --answ-head for the rings of a picture drawn under it
  // (card-tokens.css). a bubble that fits is shown to the foot of its words, and a row of squares with no
  // words under it is shown whole
  if (base) stop = more ? base + (stop || cut) : foot ? base + foot : 0;
  if (base && !stop) clip.style.setProperty("--answ-stop", "none");
  else if (stop) clip.style.setProperty("--answ-stop", Math.round(stop * 100) / 100 + "px");
  if (base) clip.style.setProperty("--answ-head", Math.round(base * 100) / 100 + "px");
  else clip.style.removeProperty("--answ-head");
  panel.classList.toggle("more", more);
  return more !== long || gap !== gapped || clip.style.getPropertyValue("--answ-stop") !== had;
}

// one message is one block of the card's own prose: the same markdown, the same
// attachment markup and the same wrapping the answer is drawn in, and nothing
// around it. the blank line the sheet leaves between two blocks is the whole
// of what tells one message from the next, so a message with nothing to read in
// it adds no block, or it would stand as a second blank line.
// the blocks already standing are kept for as long as they hold the same words
// in the same place, so a pass that only adds a message, or only changes the
// badge on one, draws nothing above it again and leaves a pick of those
// words alone. a message may carry a badge in its row (sentBadge, below) and a
// state the page dresses it in: the phone says so of a message the board has not
// confirmed yet. and a sent message carries its stage (see the delivery marks
// further down): one the board has not saved yet is drawn faded, and takes its
// full ink once the board has it. a sent bubble lays its files over its words
// and shows a file picked on this page from what was kept of it (sentOrder and
// sentStills, below)
const ANSWERED_STATES = ["pending", "unsure", "failed"];

// the badge a sent row wears while its message is not through, inside the row
// and with no words on it. ring is the attachment tray's own turning ring, for
// a send the phone is still trying again on its own. fail is a red round mark
// holding a circular arrow that sends it again, with a small cross beside it
// that takes the message back. the press on either is heard in syncSent
const SENT_RING = '<svg class="tsqring" viewBox="0 0 24 24" aria-hidden="true">' +
  '<circle class="track" cx="12" cy="12" r="10.5"/><circle class="arc" cx="12" cy="12" r="10.5"/></svg>';
const SENT_RETRY = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
  ' stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
const SENT_CROSS = '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 1l6 6M7 1L1 7" ' +
  'stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
// refused is the board's own no, which sending again cannot change: its mark holds,
// in the arrow's place, "Report to developer" (an exclamation mark), which sends where
// it failed and the board's reason (sentRefusedReport)
const SENT_REPORT = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
  ' stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M12 4v10"/><path d="M12 20h.01"/></svg>';
function sentBadge(kind){
  const badge = h("span", "answmark");
  badge.dataset.kind = kind;
  if (kind === "ring"){ badge.innerHTML = SENT_RING; return badge; }
  const cross = h("button", "answcross");
  cross.type = "button"; cross.dataset.act = "cross";
  cross.setAttribute("aria-label", "take the message back");
  cross.innerHTML = SENT_CROSS;
  const retry = h("button", "answretry");
  retry.type = "button"; retry.dataset.act = kind === "refused" ? "report" : "retry";
  retry.setAttribute("aria-label", kind === "refused" ? REPORT_BUTTON : "send again");
  if (kind === "refused"){ retry.title = REPORT_BUTTON; retry.classList.add("answreport"); }
  retry.innerHTML = kind === "refused" ? SENT_REPORT : SENT_RETRY;
  badge.append(cross, retry);
  return badge;
}
// what "Report to developer" on a message the board turned down sends: where, and the
// board's reason; never the message's words
function sentRefusedReport(why){
  return { step: "message: the board turned it down", reason: "The board turned the message down; it wears the red mark.",
           error: why || "" };
}

// a picture or a player in a sent bubble has nothing to draw until the board
// has sent its file back, and WebKit draws nothing at all for a player that asks
// only for the file's metadata: the bubble stood as an empty grey box over its
// arrow, and the flight's copy of it, made in the press's own task, flew with
// the picture's place blank. a file picked on this page wears what was kept of
// it (trayStill) from the bubble's first frame, the flight's copy included: a
// picture shows its own file through srcset, its address staying the board's
// for the link menu, and a video wears its square's frame as its poster, in the
// video's own shape. a player with no still here, one drawn after a reload or
// sent from the other page, is sent to the square's frame once it knows the
// file, which has WebKit fetch that frame and draw it
const SENT_STILLS = new Map();   // an uploaded file's address -> what was kept of it here
function sentStillFor(it){
  if (!it.still || !it.url) return;
  const key = CardMarkdown.safeImageTarget(it.url);
  if (!key || SENT_STILLS.has(key)) return;
  SENT_STILLS.set(key, it.still);
  // a send pressed before the square had its picture wears it now
  for (const node of document.querySelectorAll(".answered.sent video[src], .answered.sent img[src]"))
    if (node.getAttribute("src") === key) sentWear(node, it.still);
}
function sentWear(node, still){
  if (node.tagName === "IMG"){ node.setAttribute("srcset", still.url + " 1x"); return; }
  node.setAttribute("poster", still.url);
  node.style.aspectRatio = still.width + " / " + still.height;
}
// the order a sent bubble lays a message out in, whichever page sent it: its
// pictures on one line, which is what makes two to four of them the card's
// grid, then each other file on a line of its own, then the words, so a
// picture and a video both stand over the words. the phone sends its messages
// this way round already (trayMessage) and the desktop sends its words first
// (deskMessage); what was sent is left as it is, for the board and for the
// panel over the answer, and only the bubble lays it out again. a line is a
// file's when it holds nothing but uploaded files' addresses, as the tray
// writes them, and a message with a fenced block in it is left as it is
function sentOrder(text){
  const files = line => {
    const words = line.trim().split(/\s+/);
    return line.trim() && words.every(w => w.startsWith("/uploads/") && CardMarkdown.safeImageTarget(w)) ? words : null;
  };
  const lines = text.split("\n");
  if (!lines.some(files) || /^ {0,3}(```|~~~)/m.test(text)) return text;
  const pictures = [], others = [], words = [];
  for (const line of lines){
    const found = files(line);
    if (!found){ words.push(line); continue; }
    for (const url of found) (sentPicture(url) ? pictures : others).push(url);
  }
  while (words.length && ANSWERED_BLANK.test(words[0])) words.shift();
  while (words.length && ANSWERED_BLANK.test(words[words.length - 1])) words.pop();
  return [pictures.join(" "), others.join("\n"), words.join("\n")].filter(Boolean).join("\n\n");
}
// a picture by its name, as the renderer tells one (CardMarkdown.renderAttachment)
function sentPicture(url){
  const file = url.split(/[?#]/)[0].split("/").pop();
  let name = file;
  try { name = decodeURIComponent(file); } catch (e) {}
  return CardMarkdown.attachmentInfo(name)?.kind === "image";
}
function sentStills(msg){
  for (const node of msg.querySelectorAll("video[src], img[src]")){
    const still = SENT_STILLS.get(node.getAttribute("src"));
    if (still){ sentWear(node, still); continue; }
    if (node.tagName !== "VIDEO") continue;
    node.addEventListener("loadedmetadata", () => {
      if (node.readyState < 2 && !node.currentTime && !node.getAttribute("poster")) node.currentTime = TRAY_STILL_AT;
    }, { once: true });
  }
}
// a row's words drawn into it, a sent bubble's with its files first and its
// videos' stills (sentOrder, sentStills)
function answeredFill(msg, text, sent, refs){
  msg.innerHTML = fmt(sent ? sentOrder(text) : text, refs);
  msg.dataset.refs = refsKey(refs);
  if (sent) sentStills(msg);
}
// a dictated message's row drawn with its microphone standing where the dictation begins
// (answeredFrom), which the markdown knows nothing of: the words are drawn with a private-use
// character put in at that place, and the character is then swapped for the mark in the text
// it landed in. it stays only if it landed in the text of the row, nowhere else (a link's
// address, say), and the row, less the mark, reads as the words alone would have drawn it
// (a character put before a list's dash would have broken the list); otherwise the row is
// drawn again without it, to wear the mark where answeredVia puts it. no character is ever
// left in a row
function answeredDraw(msg, m, sent, refs){
  const at = answeredFrom(m), words = answeredText(m);
  if (at < 0){
    answeredFill(msg, words, sent, refs);
    return;
  }
  const raw = (typeof m.saved === "string" ? m.saved : m.text) || "";
  let code = ANSWERED_AT;
  while (raw.includes(String.fromCharCode(code)) && code < ANSWERED_AT + 255) code++;
  const sign = String.fromCharCode(code);
  const plain = fmt(sent ? sentOrder(words) : words, refs);
  msg.innerHTML = plain;
  const as = msg.innerHTML;   // the markup as the page reads it back, which is what the row is compared by
  const marked = answeredText(m, { at, sign });
  msg.innerHTML = fmt(sent ? sentOrder(marked) : marked, refs);
  if (!answeredSwap(msg, sign) || msg.innerHTML.replace(ANSWERED_MARK, "") !== as) msg.innerHTML = plain;
  msg.dataset.refs = refsKey(refs);
  if (sent) sentStills(msg);
}
// the words a row was drawn from and the place of its microphone, kept on it so a pass that
// brings the same draws nothing again, and one that changes either draws the row again
function answeredKeep(msg, m){
  const at = answeredFrom(m);
  msg.dataset.text = answeredText(m);
  if (at >= 0) msg.dataset.from = String(at); else delete msg.dataset.from;
}
// the first text node of the row holding the character, split there, and the mark in its place
// with the character taken out; false when no text node holds it or any is left in the row
const ANSWERED_AT = 0xe000;
const ANSWERED_MARK = '<span class="answvia"></span>';
function answeredSwap(msg, sign){
  const walk = document.createTreeWalker(msg, NodeFilter.SHOW_TEXT);
  let found = null;
  for (let node = walk.nextNode(); node; node = walk.nextNode())
    if (node.data.includes(sign)){ found = node; break; }
  if (!found) return false;
  const tail = found.splitText(found.data.indexOf(sign));
  tail.data = tail.data.slice(1);
  tail.parentNode.insertBefore(h("span", "answvia"), tail);
  if (!tail.data) tail.remove();
  if (!found.data) found.remove();
  return !(msg.textContent || "").includes(sign);
}
// where the microphone of a dictated message stands among its words (answeredText, before the
// files of a send that has not gone are laid around them): before the first word the reader
// dictated. the board keeps where that was (viaFrom, among the saved words savedFrom when a
// send of this page has them worked out); a message that has none, one from before the board
// kept it or from an older page, is read for it (answeredGuess). -1 for a message that is not
// dictated
function answeredFrom(m){
  if (!m || sentVia(m) !== "dictation") return -1;
  const words = (typeof m.saved === "string" ? m.saved : m.text) || "";
  const at = typeof m.saved === "string" ? m.savedFrom : m.viaFrom;
  if (typeof at === "number" && at >= 0 && at < words.length && /\S/.test(words[at])) return at;
  return answeredGuess(words);
}
// where the dictation most likely begins in a dictated message that recorded none: speech to
// text writes neither a quote nor a block of code, so the words after the quote blocks and
// the fenced code blocks the message opens with, whatever number of them with blank lines
// between. a message that opens with anything else (typed words, a list, a heading, a link,
// bold words, a picture, a file) cannot be told apart from what was dictated, and one that is
// only quotes and code has no words after them, so both give -1 and keep the first written
// word, as a message always had. the place is before the first character of the line that
// follows, after its list or heading mark when it has one
function answeredGuess(words){
  const lines = words.split("\n");
  let at = 0, i = 0, skipped = false;
  const step = () => { at += lines[i].length + 1; i++; };
  for (;;){
    while (i < lines.length && ANSWERED_BLANK.test(lines[i])) step();
    if (i >= lines.length) return -1;
    if (/^ {0,3}>/.test(lines[i])){
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) step();
      skipped = true;
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!open || (open[1][0] === "`" && open[2].includes("`"))) break;
    const close = new RegExp("^ {0,3}" + (open[1][0] === "`" ? "`" : "~") + "{" + open[1].length + ",}[ \\t]*$");
    step();
    while (i < lines.length && !close.test(lines[i])) step();
    if (i < lines.length) step();
    skipped = true;
  }
  if (!skipped) return -1;
  const head = /^\s*(?:(?:[-*+]|\d{1,9}[.)]|#{1,6})[ \t]+)?/.exec(lines[i])[0].length;
  return at + head;
}
// the inline elements a message's first word can open, which its microphone
// stands before rather than inside: a link, an emphasis, inline code
const ANSWERED_INLINE = new Set(["A", "STRONG", "EM", "B", "I", "U", "S", "DEL", "INS", "CODE", "MARK", "SPAN",
  "SMALL", "SUB", "SUP", "KBD"]);
// where a message's written words start: the text the first of them is in, or
// the link or emphasis that text opens, and null for a message with none. a
// picture, a player and a file's own name (a document's link, a player's
// hidden name) are not written words, nor is the mark a message wears, nor
// the row of squares of the files that have not gone up yet (answeredPending)
// or the row of a message whose files are gone, with the labels they carry,
// nor the ring and marks laid over a file the row draws while it goes up
// (pendHolders)
function answeredWords(msg) {
  const first = (node) => {
    for (const kid of node.childNodes){
      if (kid.nodeType === 3){
        if (!ANSWERED_BLANK.test(kid.textContent || "")) return kid;
        continue;
      }
      if (kid.nodeType !== 1) continue;
      const part = kid;
      if (ANSWERED_SEEN.has(part.tagName.toUpperCase()) || part.classList.contains("attachment") ||
          part.classList.contains("answmark") || part.classList.contains("answvia") ||
          part.classList.contains("answfiles") || part.classList.contains("answup") ||
          part.classList.contains("tsq")) continue;
      const found = first(part);
      if (found) return found;
    }
    return null;
  };
  const opens = (parent, node) =>
    [...parent.childNodes].find(kid => !(kid.nodeType === 3 && ANSWERED_BLANK.test(kid.textContent || ""))) === node;
  let at = first(msg);
  while (at){
    const parent = at.parentNode;
    if (!parent || parent === msg || !ANSWERED_INLINE.has(parent.tagName.toUpperCase()) || !opens(parent, at)) break;
    at = parent;
  }
  return at;
}
// a message sent with dictated words in it wears the microphone (card-tokens.css)
// on a mark of its own. where the dictation began is known (answeredFrom), the row
// is drawn with the mark standing right there (answeredDraw); a row that has none
// (a message the board kept before it kept the place, and one that is a quote or
// a code block alone) wears it before the first of its written words, which is
// this: a picture, a player or a document the message starts with stands as it
// does in any other message, with the microphone before the first word after it,
// and a message with no written words wears none. the mark is drawn with the
// words: a row drawn again is marked again on the pass that drew it
function answeredVia(msg, on){
  const mark = msg.querySelector(".answvia");
  if (!on){
    if (mark) mark.remove();
    return;
  }
  if (mark) return;   // already where the dictation begins (answeredDraw)
  const at = answeredWords(msg);
  if (at && at.parentNode) at.parentNode.insertBefore(h("span", "answvia"), at);
}
// the two drawings a file of a message that was not sent wears, Lucide's rotate-cw and x (ISC
// license), their geometry unchanged: a 24 grid, a 2 stroke, round caps and joins, in the
// square's own colour (card-tokens.css), as the board's other icons are drawn
const PEND_ICON = (body) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
const PEND_RETRY = PEND_ICON('<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>');
const PEND_CROSS = PEND_ICON('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');
// the files of a message that has not gone yet are drawn as the bubble will draw them once it
// has: the row is laid out from the message's words and an address for each file the page can
// draw (pendDraws), so a picture stands at its final size and place from the press, cut to the
// bubble's preview as any sent bubble is, and nothing about it changes size when the board has the
// file. each such file wears the tray's ring over it while it goes up (pendHolders): a shade and the
// turning ring on a picture or a video, the ring alone on a document or a sound. a file the page
// cannot draw yet (a picture or a video it has not decoded) stands as a square at the head of the
// row, the tray's own 64px one. there is not a word of it on the screen: a file
// that did not go has its ring turned into the arrow that sends the message again, and
// beside it the cross that takes the message back (a file the board refused, or the page
// lost, keeps its red mark in the arrow's place); a message whose files are gone altogether
// has the mark and the cross on a row of their own. what the marks say is for a screen
// reader only (aria-label), and on the Mac a hover label (data-tip). none of it is a word of the
// message: the row is drawn again with the files as the board keeps them when they are in. what
// each file wears is drawn again on every pass and at every step of an upload (outboxPaint)
function answeredActs(parent, cls, acts){
  let pair = parent.querySelector(":scope > ." + cls);
  if (!acts){
    if (pair) pair.remove();
    return;
  }
  if (!pair){ pair = h("span", cls); parent.appendChild(pair); }
  if (pair.dataset.acts === acts) return;
  pair.dataset.acts = acts;
  for (const button of [...pair.querySelectorAll("button")]) button.remove();
  for (const [act, label, icon] of [["retry", "Send again", PEND_RETRY], ["cross", "Remove", PEND_CROSS]]){
    if (!acts.includes(act)) continue;
    const button = h("button", "answact");
    button.type = "button"; button.dataset.act = act;
    button.setAttribute("aria-label", label);
    // the Mac's hover label (hover-labels.js, which the phone never loads) may name it; nothing shows otherwise
    button.dataset.tip = label.replace(/\b[a-z]/g, c => c.toUpperCase());
    button.innerHTML = icon;
    pair.appendChild(button);
  }
}
// a file the row can draw as the bubble will: any kind but a picture or a video, and a picture or a
// video once the page has the still it will wear (trayStill)
function pendDraws(it){ return (it.kind !== "image" && it.kind !== "video") || !!it.still; }
// the address a file stands under in the row until the board gives it one. it is made like the
// board's (a number of thirteen digits, a dash, the name), so the row is laid out and named as the
// message will be, and it is never asked of the board: a picture wears the file itself (the still
// kept under this address), and a player is given no source
let PEND_SEQ = 0;
// the name the board keeps a file under after its number (_upload_name in server.py): letters, digits,
// dot, dash, underscore and space, the last 100 of them. a document's name reads in the row as it will
// once the board has the file, and the row is not drawn again when it has
function pendName(name){
  const kept = [...name].filter(c => /[\p{L}\p{N}._\- ]/u.test(c)).join("").trim();
  return [...kept].slice(-100).join("") || "file";
}
function pendAddress(it){
  if (!it.ghost) it.ghost = "/uploads/" + (1e12 + ++PEND_SEQ) + "-" + encodeURIComponent(pendName(it.name));
  const key = CardMarkdown.safeImageTarget(it.ghost);
  if (it.still && key && !SENT_STILLS.has(key)) SENT_STILLS.set(key, it.still);
  return it.ghost;
}
// a send's words with the files that are still going laid out as the page lays the message
// out once the files are in (outboxText), their addresses being these
function pendText(rec, words){
  const drawn = rec.items.filter(pendDraws);
  const lines = (list) => list.map(pendAddress);
  const pics = drawn.filter(it => it.kind === "image"), others = drawn.filter(it => it.kind !== "image");
  return rec.layout === "phone"
    ? [lines(pics).join(" "), lines(others).join("\n"), words].filter(Boolean).join("\n\n")
    : [words, ...lines(drawn)].filter(Boolean).join("\n");
}
// the ring, the shade and the marks of the files the row draws, laid over each file in its row
function pendHolders(msg, rec){
  const nodes = [...msg.querySelectorAll("img.shot, video, audio, a.attachment-name")];
  const failed = rec.state === "failed";
  for (const it of rec.items){
    if (!pendDraws(it)) continue;
    let node = nodes.find(one => one.dataset.pend === it.key);
    if (!node){
      const key = CardMarkdown.safeImageTarget(pendAddress(it));
      node = nodes.find(one => (one.getAttribute("src") || one.getAttribute("href")) === key);
      if (!node) continue;
      node.dataset.pend = it.key;
      node.dataset.ghost = key;
      // nothing of the board's to ask for yet
      if (node.tagName === "VIDEO" || node.tagName === "AUDIO") node.removeAttribute("src");
    }
    const wrap = node.closest(".shotwrap, .attachment");
    if (!wrap) continue;
    let sq = wrap.querySelector(":scope > .tsq.over");
    if (!sq){
      sq = trayParts(it, true).sq;
      sq.classList.add("over");
      if (it.kind === "image" || it.kind === "video") sq.classList.add("drawn");
      // it holds buttons when a file did not go, which an image's role would hide
      sq.setAttribute("role", "group");
      wrap.appendChild(sq);
    }
    trayPaint(it, sq, sq.querySelector(".arc"));
    const out = failed && (it.state === "failed" || it.state === "refused");
    const acts = !out ? "" : it.state === "failed" && outboxRetriable(rec) ? "retry cross" : "cross";
    sq.classList.toggle("retry", acts.includes("retry"));
    answeredActs(sq, "tsqpair", acts);
  }
}
// the row of a send that has not gone, and the message as the page has it once its files are in:
// the same words and the same files in the same places, under the addresses the board gave the
// files in the place of the ones the row stood them under. the row is not drawn again for that, nor
// is its text changed in the air (sentRewording): each file's own address is set where it stands,
// so the pictures stay as they are, at their size and place, and only the ring and the grey go
const ANSWERED_FILES = /\/uploads\/\S+/g;
function pendAlike(row, m){
  if (!row.dataset.pend || m.pend || !m.op || row.dataset.op !== m.op) return false;
  const was = row.dataset.text, now = answeredText(m);
  const had = was.match(ANSWERED_FILES) || [], has = now.match(ANSWERED_FILES) || [];
  return had.length > 0 && had.length === has.length && was.replace(ANSWERED_FILES, "") === now.replace(ANSWERED_FILES, "");
}
function pendLanded(row, m){
  if (!pendAlike(row, m)) return false;
  const was = row.dataset.text.match(ANSWERED_FILES), now = answeredText(m).match(ANSWERED_FILES);
  const nodes = [...row.querySelectorAll("[data-ghost]")];
  was.forEach((address, i) => {
    const from = CardMarkdown.safeImageTarget(address), to = CardMarkdown.safeImageTarget(now[i]);
    for (const node of nodes){
      if (node.dataset.ghost !== from || !to) continue;
      node.setAttribute(node.tagName === "A" ? "href" : "src", to);
      delete node.dataset.ghost;
      delete node.dataset.pend;
    }
  });
  // the words are the same, so the microphone stays where it stands
  answeredKeep(row, m);
  sentStills(row);
  return true;
}
function answeredPending(msg, rec){
  if (!rec && !msg.dataset.pend) return;
  let files = msg.querySelector(":scope > .answfiles");
  let note = msg.querySelector(":scope > .answup");
  if (!rec || (!rec.items.length && rec.state !== "failed")){
    if (files) files.remove();
    if (note) note.remove();
    for (const holder of [...msg.querySelectorAll(".tsq.over")]) holder.remove();
    delete msg.dataset.pend;
    return;
  }
  msg.dataset.pend = "1";
  const squares = rec.items.filter(it => !pendDraws(it));
  if (!squares.length){
    if (files) files.remove();
    files = null;
  } else if (!files){
    files = h("div", "answfiles");
    msg.insertBefore(files, msg.firstChild);
  }
  if (files){
    const standing = new Map();
    for (const sq of [...files.children]) standing.set(sq.dataset.key, sq);
    for (const it of squares){
      let sq = standing.get(it.key);
      if (!sq){
        sq = trayParts(it).sq;
        sq.dataset.key = it.key;
        // it holds buttons when a file did not go, which an image's role would hide
        sq.setAttribute("role", "group");
        files.appendChild(sq);
      }
      standing.delete(it.key);
      trayPaint(it, sq, sq.querySelector(".arc"));
      // a file that did not go: the arrow where the ring was, when sending again can help, and the cross
      const out = rec.state === "failed" && (it.state === "failed" || it.state === "refused");
      const acts = !out ? "" : it.state === "failed" && outboxRetriable(rec) ? "retry cross" : "cross";
      sq.classList.toggle("retry", acts.includes("retry"));
      answeredActs(sq, "tsqpair", acts);
    }
    for (const sq of standing.values()) sq.remove();
  }
  pendHolders(msg, rec);
  // a message with no file left to show: its mark, and the cross that takes it back
  if (rec.items.length){
    if (note) note.remove();
    return;
  }
  if (!note){
    note = h("div", "answup");
    note.setAttribute("role", "group");
    note.setAttribute("aria-label", "Not sent");
    const bang = h("span", "tsqbang", "!");
    bang.setAttribute("aria-hidden", "true");
    note.appendChild(bang);
    msg.insertBefore(note, msg.firstChild);
  }
  answeredActs(note, "answacts", "cross");
}
function stackAnswered(panel, batch){
  const stack = panel.querySelector(".answstack");
  const want = batch.filter(m => !sentBlank(m));
  const have = [...stack.children];
  let keep = 0;
  // a row stands while its words and the place of its microphone are the same
  while (keep < have.length && keep < want.length &&
         ((have[keep].dataset.text === answeredText(want[keep]) && (have[keep].dataset.from || "-1") === String(answeredFrom(want[keep]))) ||
          pendLanded(have[keep], want[keep]))) keep++;
  for (let i = have.length - 1; i >= keep; i--) have[i].remove();
  want.forEach((m, i) => {
    let msg = have[i];
    if (i >= keep){
      msg = h("div", "answmsg cardmd");
      answeredKeep(msg, m);
      answeredDraw(msg, m, panel.classList.contains("sent"), m.refs);
      stack.appendChild(msg);
    } else if ((msg.dataset.refs || "") !== refsKey(m.refs)){
      // the same words, now with the cards they name: drawn again in place
      answeredDraw(msg, m, panel.classList.contains("sent"), m.refs);
    }
    answeredPending(msg, m.pend);
    for (const state of ANSWERED_STATES) msg.classList.toggle(state, m.state === state);
    msg.classList.toggle("undelivered", sentUndelivered(m));
    // a message an agent sent for the reader wears the robot before its first
    // word (card-tokens.css), here and in the panel over the answer alike, and
    // one the reader sent with dictated words in it the microphone, before its
    // first written word (answeredVia). one sent by an agent wears the robot
    // whatever it says of how it came
    msg.classList.toggle("agent", sentBy(m) === "agent");
    answeredVia(msg, msg.classList.toggle("dictated", sentVia(m) === "dictation"));
    if (m.op) msg.dataset.op = m.op;
    else delete msg.dataset.op;
    const kind = m.badge || "";
    if (kind) msg.dataset.badge = kind;
    else delete msg.dataset.badge;
    let badge = [...msg.children].find(node => node.classList.contains("answmark"));
    if (badge && badge.dataset.kind !== kind){ badge.remove(); badge = null; }
    if (kind && !badge) msg.appendChild(sentBadge(kind));
  });
}

// another batch starts cut to the preview again, and is measured for it; a run
// still going on the batch it replaces is finished where it stands
function fillAnswered(panel, batch){
  stackAnswered(panel, batch);
  panel.answRun = (panel.answRun || 0) + 1;
  settleAnswered(panel);
  panel.answCut = false;
  panel.classList.remove("open", "more", "gap");
  const clip = panel.querySelector(".answclip");
  clip.style.removeProperty("--answ-stop");
  clip.scrollTop = 0;
  fitAnswered(panel);
  if (panel.answView) trimSlack(panel.answView);
}

function dropAnswered(el, room){
  if (!el || !el.answ) return;
  el.answ.answRun = (el.answ.answRun || 0) + 1;   // a run still going lands on nothing
  if (el.answ.answWatch) el.answ.answWatch.disconnect();
  if (el.answ.roomWatch) el.answ.roomWatch.disconnect();
  el.answ.remove();
  el.answ = null;
  el.answId = null;
  if (room) room();
}

// the one pass over the panel, for the poll, the history stepper and the small
// card alike. the reply's own name is what it is drawn from, so a pass carrying
// the same reply again touches no dom at all: an open panel stays open, nothing
// is redrawn under a selection, and nothing near the composer moves, which is
// why a draft and a caret are never disturbed by one of these passes. a
// different reply, whether it landed live or was stepped back to, takes its own
// messages into the panel already standing, so the panel does not blink out and
// back in between two pages of the history.
// room is who to tell once the panel's height has changed: the page's own
// answeredRoomChanged unless the caller names another, and the small card
// names nobody. a batch whose every message is blank has nothing to show and
// shows no panel, the way an empty batch does. the one change the same reply
// brings is a card its messages name being renamed, or given a title one waited
// on: only those messages are drawn again, in place (stackAnswered), and the
// panel stands as it is
function syncAnswered(el, meta, room = answeredRoomChanged){
  if (!el || !el.answwrap) return;
  const batch = answeredBatch(meta);
  if (!batch || !batch.some(m => !ANSWERED_BLANK.test(answeredText(m)))){ dropAnswered(el, room); return; }
  const refs = batch.map(m => refsKey(m.refs)).join("\n");
  if (el.answ && el.answId === meta.id){
    if (el.answ.answRefs !== refs){
      el.answ.answRefs = refs;
      stackAnswered(el.answ, batch);
    }
    return;
  }
  if (!el.answ){
    el.answ = answeredPanel(room);
    // every message here has been answered by the reply under it, so the panel
    // carries no word of its own; it keeps the room a word would stand in, so
    // the reply sits where it did when the panel said Read (the delivery marks,
    // below)
    el.answ.classList.add("kept");
    // on a large card the panel rides at the head of the answer's own
    // scroller, whose scroll a cut back must leave where the reader has it
    el.answ.answView = el.replyview || null;
    el.answwrap.appendChild(el.answ);
  }
  el.answId = meta.id;
  el.answ.answRefs = refs;
  fillAnswered(el.answ, batch);
  if (room) room();
}

// ---- the messages waiting for a reply -------------------------------------------------
// what has been sent on a card and not answered yet stands at the card's foot,
// over the row the reader types in, as bubbles of the very panel the answer's
// messages stand in at its head: each built by answeredPanel, filled by
// stackAnswered, cut to its preview by fitAnswered and opened and cut back by
// openAnswered, so the two cannot drift apart. what a page gives them is a seat
// of their own (el.sentwrap) and, on a large card, who to tell once they have
// taken or given back room (el.sentRoom). the board keeps a sent message on the
// card until the answer to it lands, and in that same reading it takes the
// message off here and hands it to the panel over the new answer, which is the
// page turn further down.
//
// a send the reader has just made on this page is an arrival (arrive): the new
// message comes up out of the row the words were typed in into a bubble of its
// own, under any bubble already standing, and a bubble standing open is cut back
// to its preview on the fold's own run, so what has just been sent always stands
// cut. a reading that brings messages sent somewhere else, or a first load, is
// no arrival: it moves nothing and leaves a bubble open or cut as it stands.
// which bubbles become one, and how, is further down (sentCoalesce)
const SENT_ARRIVE_MS = 400;   // the sheet's --answ-come

// The field becomes the bubble in two beats:
// the box moves sideways, then up, and compresses on its
// way from the typing box into the bubble the way a reference app's send does in
// the reference recording. The copy of the
// iPhone's send that stood here before shrank the box to 77%
// and grew it back past whole, and rose past its landing and came back; the
// person found that zoom in and out bouncy, and the stretch and close at the
// end that replaced it no better. Nothing widens past the bubble, shrinks and
// grows back, or goes past its landing.
// - Sideways: the box sets off on the first frame and its sideways move is in
//   by 260ms. The iPhone's first 50ms barely move, which it hides under its
//   frosted bar; drawn in the open here, that read as a pause as the message
//   flew out.
// - Up: the top rises, slow to start so the sideways move leads, and is on its
//   landing by 430ms and still from there until the hand-off at 650ms.
// - The compress: the box starts as the typing box itself, its width and
//   height too, and they go to the bubble's from the first frame on
//   the reference app's own length and curve (FLIGHT_MS,
//   FLIGHT_EASE_POINTS, morphBox), half way at 53ms and whole by 400ms. Across,
//   the way the box's two side edges have in common is the sideways move and
//   the rest of the longer way is the compress, so a short message's box
//   closes in from the left onto the bubble while its right end barely moves,
//   as in the recording, and neither edge ever goes back; the top keeps the
//   up curve and the foot stands where the height puts it.
// - The grey: the bubble's own grey, whole from the first frame to the last,
//   as the recording's box is drawn whole from its first moving frame, so the
//   compress is seen squeezing in for the same 14 frames or so. The iPhone's
//   faint start under its bar's glass that stood here before (13.5% over the
//   typing row, 69% above it, whole by 183ms), and the half grey of a message
//   the board has not saved yet, drew the compress's first half all but white,
//   and nothing was seen to compress. A send not saved by the landing takes
//   its faded look from the bubble it hands over to, as its words do.
// The words stay dark on grey: one copy, laid out once as the bubble lays them
// out, starts over the typed words at the typing size, rides the box's left
// edge and top, and shrinks to the bubble's size as the box goes sideways, so
// no frame is blank, doubled, or halfway through a rewrap.
// The browser draws the flight by itself: the whole of it is handed over before
// the first frame as Web Animations of transforms alone, joined straight
// between as few keyframes as keep it within SENT_TRUE_PX of its curves (about
// thirty), which the browser runs off the page's own thread. The flight the
// page drew frame by frame before stood still for two to four frames whenever
// the page was busy in the air (the board's answer, the bubbles redrawn, the
// next reading) and then jumped on, while the glide of the bubbles standing,
// already the browser's, went on smoothly: six of the seven sends in the
// person's Mac recording. The
// page now only watches the seat, and hands the rest of the flight over again
// if the seat moves.
const SENT_FLIGHT_MS = 650;
const SENT_FRAME_MS = 1000 / 60;
const SENT_TRUE_PX = .1;
const SENT_SIDE_MS = 260;
const SENT_SIDE = [.3, .6, .4, 1];
const SENT_UP_MS = 430;
const SENT_UP = [.45, 0, .25, 1];
const SENT_COMPRESS_MS = 400;
const SENT_COMPRESS = [.22, 1, .36, 1];
// What stood before makes room on the iPhone's own glide, which is quicker
// than the bubble's rise: 58% of the way at 100ms, 99% by 333ms. One curve
// fitted to the middle of the six sends' frames, within 0.016 of each.
const SENT_GLIDE_MS = 340;
const SENT_GLIDE_EASE = "cubic-bezier(.24,.1,.15,1)";
const SENT_GLIDE = [.24, .1, .15, 1];   // the same curve, for a flight whose seat glides

// A send whose saved words are not the ones typed (the board's "Replace curse
// words" switch: _curse_free in server.py) changes its words in the air. The
// page works the saved words out at the press (sentCurseFree), so the bubble
// stands for them from the start and the flight goes to it, the width of the
// sentence with the tag, while the typed words change to the saved ones on
// the way (armSentMotion, SENT_SWAP_AT_MS): each word that goes rolls up out
// of its line while the saved word rolls up into it from below, like a
// flip-board letter, and the words the two share slide to their places on the
// same curve, never two words drawn over each other and never a word's place
// left empty (sentRoll), so nothing jumps and nothing is swapped in the typing
// row. A bubble whose saved words the page could not work out changes once
// the board's copy says them, in the air or after it has landed (sentReword),
// the same way, with its box easing from the one it had to the one it has now
// on the swap's curve: a fifth of a second, longer for a box that changes by
// more than about 25px, so no edge moves more than SENT_SWAP_STEP between two
// frames, and never longer than the flight
const SENT_SWAP_MS = 200;
const SENT_SWAP = [.3, 0, .7, 1];
const SENT_SWAP_EASE = "cubic-bezier(.3,0,.7,1)";
const SENT_SWAP_SLOPE = 1.43;   // the curve at its steepest: its way over its time
const SENT_SWAP_STEP = 3;       // px between two frames, at most
function sentSwapMs(change){
  return Math.min(SENT_FLIGHT_MS, Math.max(SENT_SWAP_MS, Math.abs(change) * SENT_SWAP_SLOPE * SENT_FRAME_MS / SENT_SWAP_STEP));
}

const sentSideCurve = sentCurve(SENT_SIDE), sentUpCurve = sentCurve(SENT_UP);
const sentCompressCurve = sentCurve(SENT_COMPRESS), sentGlideCurve = sentCurve(SENT_GLIDE);
const sentSwapCurve = sentCurve(SENT_SWAP);
// the track at ms from the tap: how far the box has come across and risen and
// how far its size has gone (0 the typing box's, 1 the seat's)
function sentTrack(ms){
  return { left:sentSideCurve(ms / SENT_SIDE_MS), down:sentUpCurve(ms / SENT_UP_MS),
    size:sentCompressCurve(ms / SENT_COMPRESS_MS) };
}
// the track at every whole ms of the flight, worked out once as the page
// loads, since a flight is planned in its press's own task, before its first frame
const SENT_TRACKS = Array.from({ length:SENT_FLIGHT_MS + 1 }, (_, ms) => sentTrack(ms));
// how far in the flight's animations are held until the browser first draws
// them, so that first frame already has the box on its way. Chromium starts a
// held animation on the frame it first draws it: held a frame in, that frame
// is a frame in. WebKit starts it from the time of the frame it was made in
// and draws it a frame or two later, so unheld its first frame is already 19
// to 44ms in on the iPhone simulator (the reference recording's own first
// frame is 0.33 of the compress, about 30ms); held a frame in as well, it was
// 39 to 53ms in, a jump past the frames after it
function sentHeldMs(){
  return typeof navigator !== "undefined" && navigator.userAgentData ? SENT_FRAME_MS : 0;
}
const sentWithin = p => Math.max(0, Math.min(1, p));
// the share of their moves two opposite edges make together: none when they
// go opposite ways, else the shorter of the two
const sentShared = (a, b) => a * b <= 0 ? 0 : Math.abs(a) <= Math.abs(b) ? a : b;
// the travelling box at one point of the track, from the typing box to the
// seat as it stands: its width and height on the compress, its two side edges
// sideways by the way they share and the rest of each one's way on the
// compress, and its top on the up curve
function sentMorphBox(from, to, at){
  const mix = (a, b, p) => a + (b - a) * p;
  const way = to.left - from.left, shared = sentShared(way, to.left + to.width - from.left - from.width);
  return { left:from.left + shared * at.left + (way - shared) * at.size, top:mix(from.top, to.top, at.down),
    width:Math.max(0, mix(from.width, to.width, at.size)), height:Math.max(0, mix(from.height, to.height, at.size)) };
}

// A snapshot leaves the real editor and rendered message alone. Resolved styles
// are copied because the fixed flight lives outside the card, including outside
// the desktop's scaled stage. Text alone scales, by that stage's existing factor
// and in flight from the typing size to the bubble's and by the track's size;
// the box itself keeps real viewport geometry, cut out by clips that only
// move, never transform scale.
const SENT_SNAPSHOT_STYLE = [
  "box-sizing", "display", "position", "top", "right", "bottom", "left", "font", "font-family", "font-size", "font-weight",
  "font-style", "line-height", "letter-spacing", "color", "text-align", "text-indent",
  "text-decoration", "white-space", "overflow-wrap", "word-break", "tab-size",
  "padding", "margin", "border", "border-radius", "background", "box-shadow",
  "width", "height", "min-width", "max-width", "min-height", "max-height",
  "overflow", "opacity", "vertical-align", "list-style", "gap", "align-items",
  "justify-content", "flex-direction", "flex", "object-fit", "object-position",
  "--answ-fill", "--answ-fade", "--answ-shade", "--answ-stop", "--answ-peek",
  "--answ-round", "--answ-strip", "--answ-line", "--u"
];
// badges: a bubble pictured for its merge keeps the badges in its rows, which
// stay on screen the whole way; the flight's copy has none
function sentSnapshot(node, badges){
  const plain = node.tagName === "TEXTAREA";
  const copy = plain ? document.createElement("div") : node.cloneNode(true);
  if (plain) copy.textContent = node.value;
  const originals = [node, ...(plain ? [] : node.querySelectorAll("*"))];
  const copies = [copy, ...copy.querySelectorAll("*")];
  originals.forEach((source, i) => {
    const dest = copies[i], style = getComputedStyle(source);
    for (const name of SENT_SNAPSHOT_STYLE) dest.style.setProperty(name, style.getPropertyValue(name));
    dest.removeAttribute("id");
    dest.removeAttribute("contenteditable");
    dest.removeAttribute("data-mark");
    dest.classList.remove("arrive", "motion", "sentflight", "markin", "markout", "markmove", "markgone", "coalesce");
    dest.style.setProperty("animation", "none", "important");
    dest.style.setProperty("transition", "none", "important");
    dest.style.setProperty("caret-color", "transparent");
  });
  for (const decor of copy.querySelectorAll(badges ? ".cm-cursorLayer, .cm-selectionLayer" :
    ".cm-cursorLayer, .cm-selectionLayer, .answmark")) decor.remove();
  Object.assign(copy.style, { position:"relative", left:"0", top:"0", margin:"0",
    minWidth:"0", maxWidth:"none", minHeight:"0", transform:"none", pointerEvents:"none" });
  copy.sentInk = originals.map((source, i) => ({ source, copy:copies[i] }))
    .filter(pair => pair.source.parentElement && pair.source.parentElement.classList.contains("answmsg"));
  if (plain) copy.style.whiteSpace = "pre-wrap";
  return copy;
}
function sentScale(node, rect){
  return { x:node.offsetWidth ? rect.width / node.offsetWidth : 1,
    y:node.offsetHeight ? rect.height / node.offsetHeight : 1 };
}
// The box a bubble's motion is cut out by: four clips nested one in the next,
// each as large as the box ever is and rounding one corner of it, each riding
// its own corner, so the four cut out the box at its width and height while
// each only moves, and inside them a ground held at the origin of whatever
// holds the first clip, on which the face and the words are placed. fit sizes
// the clips; layers is where each layer stands for a box: the first clip at
// the box's top left, the next three by how far their corners stand from the
// one before (the top right, the foot's right, the foot's left), and the
// ground back at the origin; place stands them there, and round gives each
// corner its radius (armSentMotion, sentReword)
const SENT_CORNERS = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"];
const sentShift = ([x, y]) => "translate(" + x + "px," + y + "px)";
function sentClips(){
  const clips = SENT_CORNERS.map(() => {
    const clip = document.createElement("div");
    clip.className = "sentmorph-clip";
    return clip;
  });
  const ground = document.createElement("div");
  ground.className = "sentmorph-ground";
  clips.reduce((outer, inner) => outer.appendChild(inner)).appendChild(ground);
  const room = { width:0, height:0 };
  const fit = (width, height) => {
    Object.assign(room, { width, height });
    for (const clip of clips) Object.assign(clip.style, { width:width + "px", height:height + "px" });
  };
  const layers = box => [[box.left, box.top], [box.width - room.width, 0], [0, box.height - room.height],
    [room.width - box.width, 0], [-box.left, room.height - box.height - box.top]];
  const place = box => layers(box).forEach((at, i) => { (clips[i] || ground).style.transform = sentShift(at); });
  const round = radii => clips.forEach((clip, i) => { clip.style[SENT_CORNERS[i]] = radii[i] + "px"; });
  return { clips, ground, room, fit, layers, place, round };
}
// a node's scale on screen, read off its own laid-out size rather than the
// whole px offsetWidth rounds it to, for a layer that has to stand on it to
// the hair (sentReword)
function sentExactScale(node, rect){
  const style = getComputedStyle(node), w = parseFloat(style.width), h = parseFloat(style.height);
  return { x:w > 0 ? rect.width / w : 1, y:h > 0 ? rect.height / h : 1 };
}
// The words of a bubble giving way to the same bubble's saved words, in one
// layer holding both copies at one origin (sentReword, and the flight's own):
// was, the copy as it stood, and now, a copy as it stands, laid over it. Each
// copy's words are read where it lays them out, in order, before anything in
// it is touched, and each is then set in a span of its own with the copy's
// lines held where they stood: a break before every word a line wrapped to,
// and no wrapping of the copy's own. Set apart, a word measures a hair wider
// than in its run of text, and the last word of a line that fit to the pixel,
// as every one-line bubble's does, went down to the next line. The two runs of
// words are paired from their heads and from their feet, and one for one
// between when as many changed as came in, since the board swaps a word for
// another where it stands and keeps the text around it exactly as it was.
// Everything moves over the same length ms on the swap's curve, which is the
// box's own easing where the box changes with the words, all from the change's
// start. A word both hold that stands where it stood is drawn by now alone,
// and one that has moved along its own line slides there on now from where it
// stood, drawn by a span of its own (.sentslide) set in now beside it, which
// lays nothing out again.
// A word that goes and the one in its place roll, as a flip-board letter
// does: the one going slides up out of its line while the one coming slides
// up into it from below, each cut off at the line's top and foot, so the two
// stand one over the other, never on top of each other, and the place is
// never empty: halfway, the foot of the one going and the head of the one
// coming show together. The cut rides with the place as it slides, and ends
// a space before the next word on the line, so where the words after it are
// still sliding to make room the word coming shows only behind them. A word
// both hold that the change sends to another line rolls too: out of its old
// line, riding along with the words in front of it, and into its new one,
// where it stands. A word that goes with nothing in its place rolls out the
// same way, and one that comes with nothing before it rolls in. Each roll is
// a box of its own (.sentroll) set in now beside the word coming, whose own
// span stays laid out unseen under it, or for a word going alone beside its
// own word in now or the word before it, so the bubble's cut and its dissolve
// cut it as they cut the word (in was only when now holds nothing before it,
// since was is cut where its own lines ended). Was is drawn only in such a
// box, and words below both copies' cuts are not moved. Copies with no words
// to read, or with a word
// broken over two lines, which no break before it can hold, roll whole: the
// messages of each copy, inside its own cut, was up and out and now up and
// in, by the taller of the two. Answers the animations, each named "reword",
// every one on one clock from the change's start, and how long the change
// runs (total). Every one moves a transform and nothing else, so the
// compositor runs it when the page is too busy to: a page that is busy at that
// moment shows the change on its way and in, never stopped halfway
// a send whose saved words the page worked out at the press changes in the
// air from this moment of its flight, its typed words already off the typing
// row, over SENT_SWAP_MS, so the change is in by 280ms, well before the
// bubble is on its seat at SENT_UP_MS
const SENT_SWAP_AT_MS = 80;
// the change's animations on the flight's own clock, from ms of the flight
function sentInkClock(runs, clock, ms, held){
  for (const run of runs){
    if (clock && typeof clock.startTime === "number") run.startTime = clock.startTime + ms;
    else run.currentTime = (clock && typeof clock.currentTime === "number" ? clock.currentTime : held) - ms;
  }
}
// the bubble as it would stand with the words typed rather than the saved ones
// the page worked out for them (sentCurseFree), for its flight to start on:
// its rows laid out with the typed words for as long as it takes to read its
// box and copy it, and then given their own nodes back, all before anything
// is drawn. a dictated row keeps its microphone (answeredVia), as the bubble
// does: drawn without it, the copy's first line stood a microphone's width to
// the left, so its words started on top of the bubble's microphone and slid
// over off it, and a word pushed off that line rolled down to the next.
// {rect, copy}, or null for a bubble that shows the words typed
function sentTyped(panel){
  const swaps = [];
  for (const row of sentRows(panel)){
    const m = (panel.sentMsgs || []).find(one => one.op && one.op === row.dataset.op);
    if (!m || typeof m.saved !== "string") continue;
    const was = { text:m.text, ...(m.pend ? { pend:m.pend } : {}), ...(m.via ? { via:m.via } : {}),
      ...(m.by ? { by:m.by } : {}), ...(typeof m.viaFrom === "number" ? { viaFrom:m.viaFrom } : {}) };
    const typed = answeredText(was);
    if (typed === row.dataset.text) continue;
    swaps.push({ row, was, kept:[...row.childNodes] });
  }
  if (!swaps.length) return null;
  for (const { row, was } of swaps){
    row.replaceChildren();
    answeredDraw(row, was, panel.classList.contains("sent"));
    answeredVia(row, row.classList.contains("dictated"));
  }
  const rect = panel.getBoundingClientRect(), copy = sentSnapshot(panel);
  for (const { row, kept } of swaps) row.replaceChildren(...kept);
  return { rect, copy };
}
function sentRoll(was, now, length){
  const runs = [];
  const go = (node, keys) => {
    if (typeof node.animate !== "function") return;
    const run = node.animate(keys, { duration:length, easing:SENT_SWAP_EASE, fill:"both" });
    run.id = "reword";
    runs.push(run);
  };
  const px = v => v + "px";
  // a page that cannot measure words in their text reads none
  const range = typeof document.createRange === "function" ? document.createRange() : null;
  const measures = !!range && typeof range.setStart === "function" && typeof document.createDocumentFragment === "function";
  const blockOf = node => {
    for (let at = node.parentElement; at; at = at.parentElement)
      if (!getComputedStyle(at).display.startsWith("inline")) return at;
    return null;
  };
  // a copy's words where it lays them out, and whether each starts a line it
  // wrapped to: below the word before it in the same block, with no line
  // break of the text's own between them. an earlier roll's boxes are not words
  const read = copy => {
    const out = [];
    const walk = node => {
      for (const child of [...(node.childNodes || [])]){
        if (child.nodeType === 3){
          const re = /\S+/g;
          let m;
          while ((m = re.exec(child.nodeValue))){
            range.setStart(child, m.index);
            range.setEnd(child, m.index + m[0].length);
            const rects = range.getClientRects();
            out.push({ node:child, at:m.index, text:m[0], lines:rects.length, block:blockOf(child),
              top:rects.length ? rects[0].top : 0, bottom:rects.length ? rects[0].bottom : 0 });
          }
        } else if (child.nodeType === 1 && !child.matches(".answmark, svg, .sentroll, .sentslide")) walk(child);
      }
    };
    if (measures) for (const row of copy.querySelectorAll(".answmsg")) walk(row);
    out.forEach((one, i) => {
      const prev = out[i - 1];
      if (!prev || prev.block !== one.block || !one.lines || !prev.lines || one.top < prev.bottom - .5) return;
      range.setStart(prev.node, prev.at + prev.text.length);
      range.setEnd(one.node, one.at);
      one.wrapped = !range.toString().includes("\n") && !range.cloneContents().querySelector("br");
    });
    return out;
  };
  const a = read(was), b = read(now);
  if (!a.length || !b.length || a.some(one => one.lines > 1) || b.some(one => one.lines > 1)){
    const tall = copy => {
      const cut = copy.querySelector(".answclip");
      const h = cut ? cut.getBoundingClientRect().height / sentExactScale(copy, copy.getBoundingClientRect()).y : 0;
      return h > 0 ? h : parseFloat(copy.style.height) || 0;
    };
    const way = Math.max(tall(was), tall(now));
    const stackOf = copy => copy.querySelector(".answstack") || copy;
    // a long message's column runs on past its cut: moved up by the cut's
    // height alone, its lines past the cut came up into the cut over the words
    // coming in, and stood there for the rest of the change. the column going
    // is cut where its cut ends, so only what showed goes up and out
    const going = stackOf(was);
    if (going !== was) Object.assign(going.style, { height:tall(was) + "px", overflow:"hidden" });
    go(stackOf(was), [{ transform:"translateY(0px)" }, { transform:"translateY(" + -way + "px)" }]);
    go(stackOf(now), [{ transform:"translateY(" + way + "px)" }, { transform:"translateY(0px)" }]);
    // the arrow stays out of the roll: the bubble has one, and it is now's, as in the roll word by
    // word below, where was is hidden whole. was kept its own, so a bubble cut on both sides of a
    // change in width (a picture, then its words) showed two arrows side by side
    const foot = was.querySelector(".answfoot");
    if (foot) foot.style.visibility = "hidden";
    return { runs, total:length };
  }
  const pin = (copy, words) => {
    for (const node of [copy, ...copy.querySelectorAll("*")]){
      const wrap = getComputedStyle(node).whiteSpace;
      if (wrap === "normal") node.style.whiteSpace = "nowrap";
      else if (wrap === "pre-wrap" || wrap === "break-spaces") node.style.whiteSpace = "pre";
    }
    const byNode = new Map();
    for (const one of words) byNode.set(one.node, [...(byNode.get(one.node) || []), one]);
    for (const [node, list] of byNode){
      const text = node.nodeValue, parts = document.createDocumentFragment();
      let from = 0;
      for (const one of list){
        if (one.at > from) parts.appendChild(document.createTextNode(text.slice(from, one.at)));
        if (one.wrapped) parts.appendChild(document.createElement("br"));
        const word = one.word = document.createElement("span");
        word.textContent = one.text;
        parts.appendChild(word);
        from = one.at + one.text.length;
      }
      if (from < text.length) parts.appendChild(document.createTextNode(text.slice(from)));
      node.parentNode.replaceChild(parts, node);
    }
  };
  pin(was, a);
  pin(now, b);
  // the pairs in the order the words are read: the heads, the words between,
  // the feet
  const n = a.length, m = b.length;
  let head = 0, foot = 0;
  while (head < n && head < m && a[head].text === b[head].text) head++;
  while (foot < n - head && foot < m - head && a[n - 1 - foot].text === b[m - 1 - foot].text) foot++;
  const pairs = [];
  for (let i = 0; i < head; i++) pairs.push([a[i], b[i]]);
  const changedA = a.slice(head, n - foot), changedB = b.slice(head, m - foot);
  if (changedA.length === changedB.length) changedA.forEach((one, i) => pairs.push([one, changedB[i]]));
  else pairs.push(...changedA.map(one => [one, null]), ...changedB.map(one => [null, one]));
  for (let i = foot - 1; i >= 0; i--) pairs.push([a[n - 1 - i], b[m - 1 - i]]);
  // where a node stands in its copy and how big it is, in the copy's own px,
  // and the copy's cut
  const placer = copy => {
    const r = copy.getBoundingClientRect(), s = sentExactScale(copy, r);
    const cut = copy.querySelector(".answclip");
    const at = node => {
      const w = node.getBoundingClientRect();
      return { x:(w.left - r.left) / s.x, y:(w.top - r.top) / s.y, w:w.width / s.x, h:w.height / s.y };
    };
    return { at, s, cut:cut ? at(cut).y + at(cut).h : Infinity };
  };
  const inA = placer(was), inB = placer(now);
  // the room the words have: the rows' text, in either copy, and a space
  const right = Math.max(...[[was, inA], [now, inB]].flatMap(([copy, place]) => [...copy.querySelectorAll(".answmsg")].map(row =>
    place.at(row).x + place.at(row).w - (parseFloat(getComputedStyle(row).paddingRight) || 0)))) + 2;
  let space = 0;
  for (const [list, place] of [[b, inB], [a, inA]]){
    for (let i = 1; i < list.length && !space; i++){
      const p = place.at(list[i - 1].word), q = place.at(list[i].word);
      if (list[i - 1].block === list[i].block && Math.abs(p.y - q.y) < .5 && q.x > p.x + p.w) space = q.x - p.x - p.w;
    }
    if (space) break;
  }
  if (!space) space = (parseFloat(getComputedStyle(b[0].word).fontSize) || 15) * .27;
  const lead = Math.min(2, space / 2);
  // the lines, each by its middle and its height, and what stands on each:
  // still words, sliding ones and rolls, each from x0 to x1
  const lines = [];
  const lineOf = (word, box) => {
    const height = parseFloat(getComputedStyle(word).lineHeight) || box.h * 1.25, mid = box.y + box.h / 2;
    let line = lines.find(one => Math.abs(one.mid - mid) < Math.min(one.height, height) / 3);
    if (!line) lines.push(line = { mid, height, top:mid - height / 2, items:[] });
    return line;
  };
  const below = (box, cut) => !box || box.y >= cut;
  const ends = new Map();   // where the words of a line end once moved, read so far
  const items = [];
  let last = null;          // the last word of now read so far
  const put = (line, item) => {
    item.n = items.length;
    items.push(item);
    line.items.push(item);
    item.line = line;
    return item;
  };
  for (const [one, two] of pairs){
    const from = one && inA.at(one.word), to = two && inB.at(two.word);
    if (below(from, inA.cut) && below(to, inB.cut)) continue;
    const here = two && lineOf(two.word, to), there = one && lineOf(one.word, from);
    const kept = one && two && one.text === two.text;
    if (one && two && here === there){
      if (kept && Math.abs(from.x - to.x) <= .25 && Math.abs(from.y - to.y) <= .25) put(here, { x0:to.x, x1:to.x });
      else if (kept) put(here, { x0:from.x, x1:to.x, slide:{ word:two.word, dx:from.x - to.x, dy:from.y - to.y } });
      else put(here, { x0:from.x, x1:to.x, out:{ one, box:from }, in:{ one:two, box:to } });
      ends.set(here, to.x + to.w);
      last = two.word;
      continue;
    }
    // a word going alone rides along with the words in front of it on its
    // line. its box is set in now too, beside the word in its place or the
    // last word before it, since was is cut where its own lines ended
    if (one){
      const end = ends.get(there), x1 = end === undefined ? from.x : end + space;
      put(there, { x0:from.x, x1, out:{ one, box:from }, host:two ? two.word : last });
      ends.set(there, x1 + from.w);
    }
    if (two){
      put(here, { x0:to.x, x1:to.x, in:{ one:two, box:to } });
      ends.set(here, to.x + to.w);
      last = two.word;
    }
  }
  // each roll's box beside its word, and in it the word going and the word
  // coming, drawn as the word is: the decoration an inline above it gives the
  // word, which nothing out of the flow takes on its own
  const rolls = items.filter(item => item.out || item.in);
  const decorated = word => {
    for (let at = word.parentElement; at && !at.classList.contains("answmsg"); at = at.parentElement){
      const style = getComputedStyle(at);
      if (style.textDecorationLine && style.textDecorationLine !== "none") return style;
    }
    return null;
  };
  for (const item of rolls){
    const host = item.in ? item.in.one.word : item.host || item.out.one.word, inWas = item.inWas = !item.in && !item.host;
    const box = item.box = document.createElement("span");
    box.className = "sentroll";
    Object.assign(box.style, { left:"0px", top:"0px", visibility:inWas ? "visible" : "" });
    host.parentNode.insertBefore(box, host.nextSibling);
    const style = decorated(host);
    item.spans = [];
    for (const side of ["out", "in"]){
      if (!item[side]) continue;
      const span = document.createElement("span");
      span.className = "sentroll-" + side;
      span.textContent = item[side].one.text;
      if (style) Object.assign(span.style, { textDecorationLine:style.textDecorationLine, textDecorationStyle:style.textDecorationStyle,
        textDecorationColor:style.textDecorationColor, textDecorationThickness:style.textDecorationThickness, textUnderlineOffset:style.textUnderlineOffset });
      box.appendChild(span);
      item.spans.push({ side, span, word:item[side] });
    }
    if (item.in) item.in.one.word.style.visibility = "hidden";
  }
  // a word that has moved along its own line is drawn by a span of its own set
  // in now beside it, whose word stays laid out unseen under it
  const slides = items.filter(item => item.slide);
  for (const item of slides){
    const word = item.slide.word, one = item.shift = document.createElement("span");
    one.className = "sentslide";
    one.textContent = word.textContent;
    Object.assign(one.style, { left:"0px", top:"0px" });
    word.parentNode.insertBefore(one, word.nextSibling);
    const style = decorated(word);
    if (style) Object.assign(one.style, { textDecorationLine:style.textDecorationLine, textDecorationStyle:style.textDecorationStyle,
      textDecorationColor:style.textDecorationColor, textDecorationThickness:style.textDecorationThickness, textUnderlineOffset:style.textUnderlineOffset });
    word.style.visibility = "hidden";
  }
  // where each box and each word in it stands as set down, read all at once
  for (const item of rolls){
    const place = item.inWas ? inA : inB, r = item.box.getBoundingClientRect();
    item.set = place.at(item.box);
    for (const one of item.spans){
      range.selectNodeContents(one.span.firstChild);
      const glyph = range.getBoundingClientRect();
      one.dx = (glyph.left - r.left) / place.s.x;
      one.dy = (glyph.top - r.top) / place.s.y;
    }
  }
  for (const item of slides){
    const r = item.shift.getBoundingClientRect();
    item.set = inB.at(item.shift);
    range.selectNodeContents(item.shift.firstChild);
    const glyph = range.getBoundingClientRect();
    item.glyph = { x:(glyph.left - r.left) / inB.s.x, y:(glyph.top - r.top) / inB.s.y };
  }
  // the moves: a box rides its place and ends a space before the next word on
  // its line; the words in it roll by the line's height
  for (const line of lines) line.items.sort((p, q) => (p.x0 + p.x1) - (q.x0 + q.x1) || p.n - q.n);
  for (const item of rolls){
    const { line } = item, next = line.items[line.items.indexOf(item) + 1];
    const edge = f => next ? next.x0 + (next.x1 - next.x0) * f - space + .5 : right;
    const left = f => item.x0 + (item.x1 - item.x0) * f - lead;
    // all of it moves by transform, which the compositor draws on its own, so
    // a page too busy to run its scripts for a while still shows each frame of
    // the change in its place and never stops halfway (left, top and width,
    // which the page itself lays out again every frame, stopped with it, the
    // words of a line left half rolled over the line above it). the box is
    // as wide as its two ends need and stands at the left of both; only its
    // right edge, the cut a space before the next word, is moved, by sliding
    // the whole box and taking the slide off the words in it again, so
    // nothing is cut at its left, where the words begin a lead in from where
    // the box began
    const box = item.box, reach = [0, 1].map(f => left(f) + Math.max(0, edge(f) - left(f)));
    const lo = Math.min(left(0), left(1)), room = Math.max(...reach) - lo + 2;
    const slid = reach.map(end => end - room - lo);
    Object.assign(box.style, { left:px(lo - item.set.x), top:px(line.top - item.set.y), width:px(room), height:px(line.height) });
    go(box, slid.map(x => ({ transform:"translateX(" + px(x) + ")" })));
    for (const one of item.spans){
      const y = one.word.box.y - line.top - one.dy, by = one.side === "out" ? [0, -line.height] : [line.height, 0];
      Object.assign(one.span.style, { left:px(lead - one.dx), top:px(y) });
      go(one.span, [0, 1].map(f => ({ transform:"translate(" + px(left(f) - lo - slid[f]) + "," + px(by[f]) + ")" })));
    }
  }
  was.style.visibility = "hidden";
  for (const item of slides){
    const { word, dx, dy } = item.slide, one = item.shift, to = inB.at(word);
    Object.assign(one.style, { left:px(to.x - item.set.x - item.glyph.x), top:px(to.y - item.set.y - item.glyph.y) });
    go(one, [{ transform:"translate(" + px(dx) + "," + px(dy) + ")" }, { transform:"translate(0px,0px)" }]);
  }
  return { runs, total:length };
}
function sentMotionVisible(node){
  if (!node || !node.isConnected) return false;
  const rect = node.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return false;
  for (let at = node; at && at !== document.body; at = at.parentElement){
    const style = getComputedStyle(at);
    if (style.visibility === "hidden" || style.display === "none") return false;
  }
  return true;
}
// a node of the seat on screen, a bubble hidden for its merge's fall included,
// whose layer is what is seen of it, and the seat's ground over it
function sentSeen(el, node){
  const run = el && el.sentMerge;
  if (run && run.stage === "merge" && (node === run.a || node === run.floor))
    return !!node.isConnected && sentMotionVisible(el.sentwrap);
  return sentMotionVisible(node);
}
// Where a card shows its foot, in viewport px: the boxes above the seat that
// cut what overflows them, met, up to the first box fixed to the viewport,
// which nothing above it can cut. The body's own overflow is the window's, so
// the walk stops under it. Null when nothing above the seat cuts, as on the
// small card, whose foot is seen wherever it stands. The flight is cut here
// too: it stands outside the card, and the typing row a long message grows
// can reach past what the card shows of it (a card laid out shorter than the
// row's cap), as can the bubble it lands on, and the flight drew those parts
// over the card's head and past its edge.
function sentView(seat){
  const cuts = value => !!value && value !== "visible";
  let view = null;
  for (let at = seat && seat.parentElement; at && at !== document.body; at = at.parentElement){
    const style = getComputedStyle(at);
    const x = cuts(style.overflowX), y = cuts(style.overflowY);
    if (x || y){
      const rect = at.getBoundingClientRect(), scale = sentScale(at, rect);
      const left = rect.left + (at.clientLeft || 0) * scale.x, top = rect.top + (at.clientTop || 0) * scale.y;
      const page = document.documentElement;
      view = view || { left:0, top:0, right:page.clientWidth, bottom:page.clientHeight };
      if (x){ view.left = Math.max(view.left, left); view.right = Math.min(view.right, left + at.clientWidth * scale.x); }
      if (y){ view.top = Math.max(view.top, top); view.bottom = Math.min(view.bottom, top + at.clientHeight * scale.y); }
    }
    if (style.position === "fixed") break;
  }
  return view && { left:view.left, top:view.top,
    width:Math.max(0, view.right - view.left), height:Math.max(0, view.bottom - view.top) };
}

// The flight is a child of the body, and each page lowers it under its full-screen
// overlays while one of them is up (index.html, m.html: body.overlayup > .sentmorph).
// covers names those overlays as each stands while it is up, all of them children of
// the body too. Whether one is up is read off the body's children here, as a child
// comes or goes or changes its class, id or hidden, and written on the body as a
// class. It is not asked by a :has() on the body: in Chrome, the Mac app's engine and
// the narrow view's, the body would then be restyled for nearly any change to one of
// its children (a child coming or going with any attribute, since another :has() on
// the page reads an attribute, or a child's "on" changing), and the restyle takes in
// the whole page, since every :has() on a page shares one list of what to restyle and
// one of them (.sp-box:has(> .setpickrow) > *) puts every element on it. Naming a card
// changes the body's children on every key (the title's measuring copies,
// titleLinesWith, and the block caret's "on"), so each key restyled the whole board
// several times over and the typing lagged
function markCovers(covers){
  const body = document.body;
  if (!body || typeof MutationObserver !== "function") return;
  const look = () => {
    const up = Array.from(body.children || []).some(n => typeof n.matches === "function" && n.matches(covers));
    if (body.classList.contains("overlayup") !== up) body.classList.toggle("overlayup", up);
  };
  const each = { attributes: true, attributeFilter: ["class", "id", "hidden"] };
  const watch = new MutationObserver(found => {
    for (const m of found) for (const n of Array.from(m.addedNodes)) if (n.nodeType === 1 && n.parentNode === body) watch.observe(n, each);
    look();
  });
  watch.observe(body, { childList: true });
  for (const n of Array.from(body.children || [])) watch.observe(n, each);
  look();
}

// Arm before the page empties its composer; play in that same task after the
// message has its seat. Every send flies into a bubble of its own, the way the
// first one always has, under the bubbles already standing; they make room on
// the iPhone's glide, and the bubbles come together later, once the rule says
// they may (sentCoalesce, below).
function armSentMotion(el){
  if (!el || !el.ta || stillMotion() || typeof requestAnimationFrame !== "function") return null;
  const field = typeof ComposeFormat !== "undefined" && ComposeFormat.fieldOf(el.ta);
  const source = field && field.formatted() && field.view ? field.view.scrollDOM : el.ta;
  if (!sentMotionVisible(source) || typeof source.animate !== "function") return null;
  const standing = sentPanels(el);
  // The bubbles already standing are pushed up by the new one in their seat,
  // and a bubble part way through its fall with the seat's ground over it.
  // The answer is not among them: it stands still whatever the bubbles do
  // (sentKeepScroll, and the desktop's snap, which leaves the seat out)
  const fallFloor = el.sentMerge && el.sentMerge.stage === "merge" && el.sentMerge.floor;
  const beforeNeighbors = (fallFloor ? [...standing, fallFloor] : standing).filter(node => sentSeen(el, node))
    .map(node => ({ node, rect:node.getBoundingClientRect() }));
  // Read the previous shifts before replacing them. Existing shells keep
  // flying toward their live seats, so a quick second send never teleports
  // the first bubble out of its unfinished flight.
  const flights = el.sentMotions || (el.sentMotions = new Set());
  for (const flight of flights) flight.stopShifts();
  const rows = new Set(standing.flatMap(sentRows));
  const start = source.getBoundingClientRect(), sourceScale = sentScale(source, start);
  const sourceStyle = getComputedStyle(source);
  const startCorners = SENT_CORNERS.map(name => (parseFloat(sourceStyle[name]) || 0) * sourceScale.x);
  // where the typed words start and how big they are, in viewport px
  const typedSize = (parseFloat(sourceStyle.fontSize) || 17) * sourceScale.y;
  const typed = {
    left:start.left + (parseFloat(sourceStyle.paddingLeft) || 0) * sourceScale.x,
    top:start.top + ((parseFloat(sourceStyle.paddingTop) || 0) - source.scrollTop) * sourceScale.y,
    size:typedSize,
    line:(parseFloat(sourceStyle.lineHeight) * sourceScale.y) || typedSize * 1.5,
  };
  // The box is cut out of a grey face by four clips nested one in the next
  // (sentClips). Inside them the ground the face and the words stand on is
  // held at the viewport's origin, so everything in it is placed in viewport px.
  // The shell itself is cut where the card shows its foot (sentView), and the
  // four stand in a frame held at the viewport's origin inside that cut, so the
  // flight shows only what the card would show of the row and of the bubble
  const shell = document.createElement("div");
  shell.className = "sentmorph";
  shell.setAttribute("aria-hidden", "true");
  const view = document.createElement("div");
  view.className = "sentmorph-view";
  const { clips, ground, fit, layers, place, round } = sentClips();
  view.appendChild(clips[0]);
  shell.appendChild(view);
  // the cut, written again whenever the flight is handed over again, since
  // whatever moved the seat may have moved the card's foot with it
  const cut = () => {
    const seen = sentView(el.sentwrap);
    if (!seen) return;
    Object.assign(shell.style, { left:seen.left + "px", top:seen.top + "px",
      width:seen.width + "px", height:seen.height + "px", overflow:"hidden" });
    Object.assign(view.style, { left:-seen.left + "px", top:-seen.top + "px" });
  };
  const face = document.createElement("div");
  face.className = "sentmorph-face";
  face.style.background = getComputedStyle(el.box || source).getPropertyValue("--card").trim() || "#fff";
  const outgoing = document.createElement("div");
  outgoing.className = "sentmorph-source";
  const sourceCopy = sentSnapshot(source);
  sourceCopy.style.opacity = "1"; // the phone may be blinking its caret layer off at the press
  sourceCopy.style.width = (start.width / sourceScale.x) + "px";
  sourceCopy.style.height = (start.height / sourceScale.y) + "px";
  outgoing.style.transform = "translate(" + start.left + "px," + start.top + "px) scale(" + sourceScale.x + "," + sourceScale.y + ")";
  outgoing.appendChild(sourceCopy);
  const incoming = document.createElement("div");
  incoming.className = "sentmorph-target";
  ground.append(face, outgoing, incoming);
  const cover = boxes => {
    const left = Math.min(...boxes.map(b => b.left)), top = Math.min(...boxes.map(b => b.top));
    Object.assign(face.style, { left:left + "px", top:top + "px",
      width:Math.max(...boxes.map(b => b.left + b.width)) - left + "px", height:Math.max(...boxes.map(b => b.top + b.height)) - top + "px" });
  };
  fit(start.width, start.height);
  place(start);
  round(startCorners);
  cover([start]);
  cut();
  document.body.appendChild(shell);
  sourceCopy.scrollTop = source.scrollTop;
  sourceCopy.scrollLeft = source.scrollLeft;
  let raf = 0, done = false, played = false, target = null, panel = null, flying = [], inked = [];
  const shifts = [];
  const stopShifts = () => {
    for (const shift of shifts.splice(0)) shift.cancel();
  };
  let previousOpacity = "", previousPriority = "";
  const finish = () => {
    if (done) return;
    done = true;
    if (raf) cancelAnimationFrame(raf);
    stopShifts();
    for (const anim of [...flying.splice(0), ...inked.splice(0)]) anim.cancel();
    if (target){
      if (previousOpacity) target.style.setProperty("opacity", previousOpacity, previousPriority);
      else target.style.removeProperty("opacity");
    }
    shell.remove();
    flights.delete(motion);
    const landedPanel = panel || el.sent;
    const stillFlying = [...flights].some(flight => flight.panel === landedPanel);
    if (landedPanel && !stillFlying){
      landedPanel.classList.remove("sentflight");
      // An ACK can land during the flight. Its reserved seat never moves, and
      // the word takes its own gentle entrance once the bubble is visible,
      // unless the bubble is waiting to join the one above it, whose word
      // moves down to it first (sentMove).
      setMark(landedPanel, landedPanel.dataset.tag || "", true);
    }
    if (el.sentMotion === motion) el.sentMotion = [...flights].at(-1) || null;
    if (!stillFlying && el.sentRoom && el.sent && el.sent.isConnected) el.sentRoom();
    sentCoalesce(el);
  };
  const motion = {
    cancel:finish, stopShifts, panel:null,
    play(){
      if (done || played) return;
      played = true;
      // the bubble the new words stand in, which was not standing before
      const bubbles = sentPanels(el);
      const fresh = bubbles.flatMap(sentRows).filter(row => !rows.has(row));
      const row = fresh[fresh.length - 1] || null;
      panel = motion.panel = row ? bubbles.find(one => sentRows(one).includes(row)) || null : null;
      if (!panel || standing.includes(panel) || !sentMotionVisible(panel) || stillMotion()){ finish(); return; }
      target = panel;
      panel.classList.add("sentflight");
      // What stood before glides from where it stood: every bubble the new one
      // pushes up.
      for (const { node, rect } of beforeNeighbors){
        if (!sentSeen(el, node) || typeof node.animate !== "function") continue;
        const after = node.getBoundingClientRect(), scale = sentScale(node, after);
        const dx = (rect.left - after.left) / scale.x, dy = (rect.top - after.top) / scale.y;
        if (Math.abs(dx) <= .5 && Math.abs(dy) <= .5) continue;
        const transform = getComputedStyle(node).transform || "none";
        const shift = node.animate(
          [{ transform:"translate(" + dx + "px," + dy + "px) " + (transform === "none" ? "" : transform) }, { transform }],
          { duration:SENT_GLIDE_MS, easing:SENT_GLIDE_EASE });
        shifts.push(shift);
        // an earlier send still in the air takes this glide into its seat
        // whole, from the glide's first frame (follow, below)
        node.sentGlide = { shift, x:rect.left - after.left, y:rect.top - after.top };
      }
      // A send whose saved words the page worked out at the press
      // (sentCurseFree) stands in its bubble with them already, so the flight
      // goes to that bubble, the width of the sentence with the tag, from the
      // first frame, and starts on the typed words: a copy of the bubble as it
      // would stand with them (sentTyped), under the saved words' copy, which
      // is hidden until the words change, in the air (below)
      const asTyped = sentTyped(target);
      const targetRect = target.getBoundingClientRect(), targetScale = sentScale(target, targetRect);
      const targetCopy = sentSnapshot(target);
      targetCopy.style.width = (targetRect.width / targetScale.x) + "px";
      targetCopy.style.height = (targetRect.height / targetScale.y) + "px";
      targetCopy.style.background = "transparent";
      const copies = [targetCopy];
      if (asTyped){
        Object.assign(asTyped.copy.style, { width:asTyped.rect.width / targetScale.x + "px",
          height:asTyped.rect.height / targetScale.y + "px", background:"transparent" });
        Object.assign(targetCopy.style, { position:"absolute", left:"0", top:"0" });
        incoming.appendChild(asTyped.copy);
        copies.unshift(asTyped.copy);
      }
      incoming.appendChild(targetCopy);
      // One copy of the words from here on, at full strength the whole way: the
      // typed copy goes in the same task, and the strength a message not yet
      // saved is drawn at is the landed bubble's own, not the flight's, for the
      // words and the grey alike.
      outgoing.remove();
      for (const copy of copies){
        copy.style.opacity = "1";
        for (const pair of copy.sentInk) pair.copy.style.opacity = "1";
      }
      incoming.style.opacity = "1";
      // the row holding the new words, where its first line starts inside the
      // copy, and the size and line it is set in, in viewport px
      const ink = row;
      const inkRect = ink.getBoundingClientRect(), inkStyle = getComputedStyle(ink);
      const lead = {
        x:inkRect.left - targetRect.left + (parseFloat(inkStyle.paddingLeft) || 0) * targetScale.x,
        y:inkRect.top - targetRect.top + (parseFloat(inkStyle.paddingTop) || 0) * targetScale.y,
      };
      const inkSize = (parseFloat(inkStyle.fontSize) || 0) * targetScale.y;
      const grow = inkSize > 0 ? typed.size / inkSize : 1;
      const inkLine = (parseFloat(inkStyle.lineHeight) * targetScale.y) || inkSize * 1.4;
      // the words start on the typed words: the first line's left on theirs and
      // its middle on the typed line's middle, at the typing size, held as where
      // they stand inside the start box
      const from = { x:typed.left - start.left, y:typed.top + typed.line / 2 - start.top };
      const panelStyle = getComputedStyle(panel);
      const endCorners = SENT_CORNERS.map(name => (parseFloat(panelStyle[name]) || 0) * targetScale.x);
      // the bubble's face and corners, written before the first frame and kept
      // for the whole flight: the grey a saved message stands on, whole, and
      // the dissolve at a long message's cut in that same grey
      round(endCorners);
      const grey = panelStyle.getPropertyValue("--bubble-fill").trim() || panelStyle.backgroundColor;
      face.style.background = grey;
      face.style.opacity = "1";
      for (const copy of copies){
        const copiedCut = copy.querySelector(".answclip");
        if (copiedCut) copiedCut.style.setProperty("--answ-fill", grey);
      }
      // one moment of the flight, ms from the tap, on a seat: the travelling
      // box, and the words riding its left edge and top: their first line's
      // left goes from the typed words' place in it to the bubble's as the box
      // goes sideways, its middle as it rises, and they shrink from the typing
      // size to the bubble's as the box goes sideways
      const at = (ms, seat) => {
        const track = SENT_TRACKS[ms] || sentTrack(ms), box = sentMorphBox(start, seat, track);
        const across = sentWithin(track.left), rise = sentWithin(track.down);
        const k = grow + (1 - grow) * across;
        const to = { x:lead.x, y:lead.y + inkLine / 2 };
        const lineLeft = box.left + from.x + (to.x - from.x) * across;
        const lineMiddle = box.top + from.y + (to.y - from.y) * rise;
        return { box, x:lineLeft - lead.x * k, y:lineMiddle - (lead.y + inkLine / 2) * k, k };
      };
      const words = one => "translate(" + one.x + "px," + one.y + "px) scale(" + targetScale.x * one.k + "," + targetScale.y * one.k + ")";
      // how far the copy reaches from its corner, so a change in its scale is
      // weighed in px
      const reach = Math.max(targetRect.width, targetRect.height);
      // a box's edges on whole device pixels, where the bubble's own grey is
      // painted: the clips cut where they are put, so a box landing between
      // pixels stood up to a pixel inside the bubble each side, and stepped out
      // to it at the hand-over (0.3 to 0.6pt on the iPhone simulator)
      const dpr = typeof devicePixelRatio === "number" && devicePixelRatio > 0 ? devicePixelRatio : 0;
      const onPixels = r => {
        if (!dpr) return r;
        const px = v => Math.round(v * dpr) / dpr, left = px(r.left), top = px(r.top);
        return { left, top, width:px(r.left + r.width) - left, height:px(r.top + r.height) - top };
      };
      // the seat at ms of the flight: the new bubble as laid out, and moved by
      // the glide a later send gives it, whose offset goes to nothing on the
      // glide's own curve from the flight's ms it set off at; as the page reads
      // it, or as the flight lands on it, on whole pixels
      const seat = { base:targetRect, glide:null, since:0, seen:target.sentGlide || null, swap:null };
      const held = sentHeldMs();
      const laidAt = (ms, drawn) => {
        const { glide, since } = seat, base = drawn ? onPixels(seat.base) : seat.base;
        const left = glide ? 1 - sentGlideCurve((ms - since) / SENT_GLIDE_MS) : 0;
        return left ? { left:base.left + glide.x * left, top:base.top + glide.y * left, width:base.width, height:base.height } : base;
      };
      // and the seat the flight goes to: the one laid out, or, once the saved
      // words have been read in the air (reword, below), the seat it was
      // heading for, easing over to the one laid out on the swap's curve
      const seatAt = (ms, drawn) => {
        const laid = laidAt(ms, drawn), swap = seat.swap;
        const left = swap ? 1 - sentSwapCurve((ms - swap.since) / swap.length) : 0;
        return left ? { left:laid.left + swap.left * left, top:laid.top + swap.top * left,
          width:laid.width + swap.width * left, height:laid.height + swap.height * left } : laid;
      };
      // how long the flight runs: its own length, or until a swap begun late
      // in it has eased in
      let end = SENT_FLIGHT_MS;
      // the whole flight handed to the browser on that seat: each layer's
      // transform at as few moments as keep every edge, the words' place and
      // their reach within SENT_TRUE_PX of where the curves put them on every
      // ms, joined straight. a flight handed over again goes on from the same
      // start, so the clock carries on through the change
      const hand = () => {
        const all = [];
        for (let ms = 0; ms <= end; ms++) all.push(at(ms, seatAt(ms, true)));
        const marks = all.map(({ box, x, y, k }) => [box.left, box.top, box.left + box.width, box.top + box.height, x, y, k * reach]);
        const straight = (i, j) => {
          for (let n = i + 1; n < j; n++) for (let v = 0; v < marks[n].length; v++)
            if (Math.abs(marks[i][v] + (marks[j][v] - marks[i][v]) * (n - i) / (j - i) - marks[n][v]) > SENT_TRUE_PX) return false;
          return true;
        };
        // each curve's landing is a keyframe of its own, so nothing creeps on
        // once its move is in
        const lands = [SENT_SIDE_MS, SENT_COMPRESS_MS, SENT_UP_MS, SENT_FLIGHT_MS, end,
          ...(seat.swap ? [Math.min(end, Math.ceil(seat.swap.since + seat.swap.length))] : [])].sort((p, q) => p - q);
        const moments = [0];
        for (let i = 0; i < end;){
          const stop = lands.find(ms => ms > i);
          let j = i + 1;
          while (j < stop && straight(i, j + 1)) j++;
          moments.push(j);
          i = j;
        }
        const frames = moments.map(ms => all[ms]), boxes = frames.map(one => one.box);
        fit(Math.max(...all.map(one => one.box.width)) + 1, Math.max(...all.map(one => one.box.height)) + 1);
        cover(all.map(one => one.box));
        cut();
        const keys = transform => moments.map((ms, i) => ({ offset:ms / end, transform:transform(i) }));
        const timing = { duration:end, fill:"both", easing:"linear" };
        const before = flying;
        flying = [...clips, ground].map((node, n) => node.animate(keys(i => sentShift(layers(boxes[i])[n])), timing));
        flying.push(incoming.animate(keys(i => words(frames[i])), timing));
        const clock = before[0];
        for (const anim of flying){
          if (clock && typeof clock.startTime === "number") anim.startTime = clock.startTime;
          else anim.currentTime = clock && typeof clock.currentTime === "number" ? clock.currentTime : held;
        }
        for (const anim of before) anim.cancel();
      };
      // the seat as it stands at a frame: a later send's glide is taken whole,
      // from its first frame; any other move is met from the frame it is seen
      // on, as the frame-by-frame flight met it, and nothing is handed over again
      // while the seat stands where the flight is going
      const follow = ms => {
        const now = target.getBoundingClientRect(), glide = target.sentGlide || null;
        const fresh = glide !== seat.seen;
        if (fresh){
          seat.seen = glide;
          seat.glide = glide && glide.shift.playState !== "idle" ? glide : null;
          seat.since = ms - (seat.glide && typeof glide.shift.currentTime === "number" ? glide.shift.currentTime : 0);
        }
        const want = laidAt(ms);
        if (!fresh && ["left", "top", "width", "height"].every(key => Math.abs(now[key] - want[key]) <= .5)) return;
        if (seat.glide && seat.glide.shift.playState === "idle") seat.glide = null;
        const off = laidAt(ms);
        seat.base = { left:now.left - (off.left - seat.base.left), top:now.top - (off.top - seat.base.top), width:now.width, height:now.height };
        hand();
      };
      // other saved words, read while the flight is in the air (sentReword),
      // where the page worked none out at the press or the board saved others
      // after all: the seat is the bubble as it is laid out now, and the
      // flight eases over to it from the seat it was heading for, from this
      // moment of its own clock, while a copy of the bubble as it stands now
      // is laid over the one it flies with and the words roll over from one
      // to the other on the same curve and length (sentRoll). a change still
      // going when another comes lands first
      let shown = asTyped ? asTyped.copy : targetCopy;
      motion.reword = () => {
        if (done) return;
        const clock = flying[0];
        const ms = clock && typeof clock.currentTime === "number" ? Math.max(0, clock.currentTime) : held;
        const was = seatAt(ms, true);
        const now = target.getBoundingClientRect(), off = laidAt(ms);
        seat.base = { left:now.left - (off.left - seat.base.left), top:now.top - (off.top - seat.base.top), width:now.width, height:now.height };
        const laid = laidAt(ms, true);
        const swap = { left:was.left - laid.left, top:was.top - laid.top, width:was.width - laid.width, height:was.height - laid.height, since:ms };
        swap.length = sentSwapMs(Math.max(Math.abs(swap.left), Math.abs(swap.top),
          Math.abs(swap.left + swap.width), Math.abs(swap.top + swap.height)));
        for (const run of inked.splice(0)) run.finish();
        for (const old of [...incoming.children]) if (old !== shown) old.remove();
        const copy = sentSnapshot(target);
        Object.assign(copy.style, { position:"absolute", left:"0", top:"0", background:"transparent", opacity:"1",
          width:now.width / targetScale.x + "px", height:now.height / targetScale.y + "px" });
        for (const pair of copy.sentInk) pair.copy.style.opacity = "1";
        const copyCut = copy.querySelector(".answclip");
        if (copyCut) copyCut.style.setProperty("--answ-fill", grey);
        incoming.appendChild(copy);
        const ink = sentRoll(shown, copy, swap.length);
        seat.swap = swap;
        end = Math.max(SENT_FLIGHT_MS, Math.ceil(ms + ink.total));
        inked = ink.runs;
        sentInkClock(inked, clock, ms, held);
        shown = copy;
        hand();
      };
      previousOpacity = target.style.getPropertyValue("opacity");
      previousPriority = target.style.getPropertyPriority("opacity");
      target.style.setProperty("opacity", "0");
      // the first frame the browser draws already has the box on its way,
      // however late it comes (sentHeldMs): until the press the typed words
      // stood where the box starts; started on the press itself, the first
      // frame drew the box standing still on the row, and a first frame late
      // after the send's own work kept it there longer
      hand();
      // under them, the start box and the words over the typed ones
      const first = at(0, seatAt(0, true));
      place(first.box);
      incoming.style.transform = words(first);
      // the typed words change to the saved ones in the air, on the flight's
      // own clock: from SENT_SWAP_AT_MS, each typed word that goes rolls up
      // out of its line as its saved word rolls in from below, while the
      // words after it slide to their places in the bubble, which already has
      // its width (sentRoll), all in by SENT_SWAP_AT_MS plus a fifth of a
      // second, well before the bubble is on its seat (SENT_UP_MS)
      if (asTyped){
        inked = sentRoll(asTyped.copy, targetCopy, SENT_SWAP_MS).runs;
        sentInkClock(inked, flying[0], SENT_SWAP_AT_MS, held);
        shown = targetCopy;
      }
      // the page's own frames only watch: whether the flight should stop, and
      // where the seat stands. they write nothing while the seat stays put, so
      // a frame the page is too busy to run holds nothing still. their clock
      // starts as the animations' does, at the first frame less what they are
      // held at
      let t0 = null;
      const step = now => {
        raf = 0;
        if (done) return;
        if (!target.isConnected || !sentMotionVisible(panel) || stillMotion()){ finish(); return; }
        if (t0 === null) t0 = now - held;
        const ms = Math.max(0, Math.min(end, now - t0));
        follow(ms);
        if (ms < end) raf = requestAnimationFrame(step);
        else raf = requestAnimationFrame(finish);
      };
      raf = requestAnimationFrame(step);
    }
  };
  flights.add(motion);
  el.sentMotion = motion;
  return motion;
}
function sentBatch(texts){ return (texts || []).map(text => ({ text })); }

// ---- the delivery marks ------------------------------------------------------------------
// a sent message is in one of three states, and a page holds it under one of
// four stage names: the first is the page's own, the rest the board's, from its
// record of the message (pendingStates and notedTexts on a reading, server.py's
// _pending_states):
//   local      the board has not saved it yet, so it would be lost if the page
//              were closed: a send still on its way (the phone's own, or the
//              desktop's between the press and the board's answer). drawn
//              faded, the panel's grey and the words both, while every message
//              in the panel is still local, and the words alone when an older
//              message in it is saved. no word stands for it, the fade says it.
//              a send that is not getting through keeps this stage and wears
//              the badge of its row (sentBadge) as well: a failure, not a state
//   sent       the board has saved it: Delivered, at full ink
//   delivered  an agent has picked it up, its listener confirmed the claim
//              carrying it: Read
//   read       the agent has written back since it picked it up: a progress
//              note over its claim, a note that took it toward the answer still
//              to come, or the answer itself. it looks as delivered does, Read
// the panel carries one quiet mark under its foot, the way a chat marks the
// newest message that has got anywhere: Delivered or Read for the newest
// message in it that the board has saved, and nothing while none is. once the
// reply to those messages lands the word is dropped: it fades out as the page
// turns (fadeMark) and the panel over the reply carries none, so a card drawn
// with its reply already there shows no word at all. a message with no stage
// (a board too old to say) is drawn as it always was and marks nothing
const SENT_TAGS = { sent: "Delivered", delivered: "Read", read: "Read" };
function sentUndelivered(m){ return m.stage === "local"; }

// ---- the saved words, worked out at the press ----------------------------------------
// With the board's "Replace curse words" switch on, the board saves each curse
// word of the reader's as [expletive] (_curse_free in server.py, expletives.py).
// The page learned those words only when the board's copy of the message came
// back in a reading, which on the phone, a reading every 1.2s over the
// network, was after the bubble had landed. So the page now works them out
// itself at the press, from the board's own list (GET /expletives, read when
// the page starts, when the switch is flipped on it and after every send
// lands; the page's files hold no copy of it) and on the same rules, and the
// send's bubble stands for them from the press (sentLaunch, the phone's own
// operations), its flight changing the typed words to them in the air
// (armSentMotion). Where the board saves other words after all (a list changed
// since it was read), its words win when they come, as they always did
// (sentReword). The rules are expletives.py's, which curse-words-page.test.cjs
// holds this copy to by running both on the same words:
//  - a letter is what Python's [^\W\d_] is: \p{L}, \p{Nl} and \p{No};
//  - the letters a to z match as Python's IGNORECASE matches them, which takes
//    the dotted and dotless i for i, the Kelvin sign for k and the long s for
//    s, and the pattern is built without the i flag, which would make a
//    combining mark (U+0345) a letter;
//  - white space is what Python's \s and str.strip() take;
//  - a joined word (a run of letters) that holds a match is worked out from what
//    is left of it, as WordList._leftover does, with the same most letters
//    (joinMax) looked up.
// A browser that cannot build the pattern (no lookbehind) works nothing out,
// and its bubbles take the board's words when they come, as before.
const CURSE_LETTER = "[\\p{L}\\p{Nl}\\p{No}]";
const CURSE_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const CURSE_FOLD = { i:"\\u0130\\u0131", k:"\\u212a", s:"\\u017f" };
// what the page knows: the switch and the board's list made into one pattern
// (curseWords), and the switch as the page reads it, which the Mac board
// answers from its live settings store (index.html sets it) and the phone from
// its last reading
const SENT_CURSES = { on:false, words:null, switch:null, asked:0 };
// one character of the board's rules as a pattern: a letter as Python's
// IGNORECASE matches it, anything else as itself
function curseChar(c){
  const low = c.toLowerCase();
  if (low >= "a" && low <= "z" && low.length === 1) return "[" + low + low.toUpperCase() + (CURSE_FOLD[low] || "") + "]";
  return /[\\^$.*+?()[\]{}|/]/.test(c) ? "\\" + c : c;
}
// the board's list as WordList in expletives.py makes it: a [never] word kept as
// it is, tried first at each place, then an [alone] word on its own, then an
// [anywhere] root, every letter of a root free to repeat and each taking the
// endings; null for an empty list or a browser that cannot build it
function curseWords(rules){
  if (!rules || !Array.isArray(rules.anywhere) || !Array.isArray(rules.alone) || !Array.isArray(rules.never)) return null;
  const lit = word => [...word].map(curseChar).join("");
  const stretch = word => [...word].map(c => curseChar(c) + "+").join("");
  const L = CURSE_LETTER, ends = (rules.endings || []).map(lit).join("|"), infix = (rules.infixes || []).map(lit).join("|");
  const hit = [];
  if (rules.alone.length) hit.push("(?<!" + L + ")(?:" + rules.alone.map(stretch).join("|") + ")(?:" + ends + ")?(?!" + L + ")");
  if (rules.anywhere.length)
    hit.push("(?:" + rules.anywhere.map(stretch).join("|") + ")(?:(?:" + ends + ")(?!" + L + ")|(?:" + infix + "))?");
  if (!hit.length) return null;
  const keep = rules.never.length ? "(?<keep>(?<!" + L + ")(?:" + rules.never.map(lit).join("|") + ")(?!" + L + "))|" : "";
  // a joined word's leftover is looked up only when the board says how many letters of it (an older board says none)
  const joinMax = Number.isInteger(rules.joinMax) && rules.joinMax > 0 ? rules.joinMax : 0;
  try {
    const body = keep + "(?<hit>" + hit.join("|") + ")";
    return { pattern:new RegExp(body, "gu"), tag:String(rules.tag), linkTag:String(rules.linkTag),
      address:new RegExp("(?:" + lit("http") + curseChar("s") + "?:\\/\\/|\\/" + lit("uploads") + "\\/)[^" + CURSE_SPACE + "<>]*", "gu"),
      whole:new RegExp("^(?:" + body + ")$", "u"), run:new RegExp(L + "+", "gu"), joinMax };
  } catch (e) { return null; }
}
const CURSE_EDGES = new RegExp("^[" + CURSE_SPACE + "]+|[" + CURSE_SPACE + "]+$", "gu");
const CURSE_ANY_SPACE = new RegExp("[" + CURSE_SPACE + "]", "u");
const CURSE_HEAD = new RegExp("^[" + CURSE_SPACE + "]+", "u");
// the text as the board reads a message's body: stripped as Python strips
const curseStrip = text => text.replace(CURSE_EDGES, "");
// each [words](target) in the text as _markdown_links reads one: the words' span
// and the target's
function curseMarkdownLinks(text){
  if (!text.includes("](")) return [];
  const n = text.length, escaped = new Array(n).fill(false);
  for (let k = 0, run = 0; k < n; k++){
    escaped[k] = run % 2 === 1;
    run = text[k] === "\\" ? run + 1 : 0;
  }
  const nextClose = new Array(n + 1).fill(-1);
  for (let k = n - 1; k >= 0; k--) nextClose[k] = text[k] === "]" && !escaped[k] ? k : nextClose[k + 1];
  const closes = new Map(), opened = [];
  for (let k = 0; k < n; k++){
    if (escaped[k]) continue;
    if (text[k] === "(") opened.push(k);
    else if (text[k] === ")" && opened.length) closes.set(opened.pop(), k);
  }
  const found = [];
  let at = text.indexOf("[");
  while (at >= 0){
    const close = !escaped[at] ? nextClose[at + 1] : -1;
    const end = close >= 0 && closes.has(close + 1) ? closes.get(close + 1) : -1;
    if (end < 0){ at = text.indexOf("[", at + 1); continue; }
    found.push([[at + 1, close], [close + 2, end]]);
    at = text.indexOf("[", end + 1);
  }
  return found;
}
// spans in order, with the ones that overlap joined (_merged)
function curseMerged(spans){
  const out = [];
  for (const [s, e] of [...spans].sort((a, b) => a[0] - b[0] || a[1] - b[1])){
    if (out.length && s <= out[out.length - 1][1]) out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
    else out.push([s, e]);
  }
  return out;
}
// whether s to e overlaps one of the spans (_inside)
function curseInside(spans, s, e){
  let lo = 0, hi = spans.length;
  while (lo < hi){ const mid = (lo + hi) >> 1; if (spans[mid][0] < e) lo = mid + 1; else hi = mid; }
  return lo > 0 && spans[lo - 1][1] > s;
}
// whether the word, read as one on its own, is a word on the list (WordList._curse): a
// [never] word is not
function curseWord(words, word){
  const m = words.whole.exec(word);
  return m !== null && m.groups.hit !== undefined;
}
// the swaps of one joined word (a run of letters) and the matches in it, as
// WordList._leftover works them out. the pieces of it between the matches are
// what is left: when they put together are a word on the list, the whole word
// is one swap; if not, each piece that is a word on the list by itself is
// swapped too. a word that runs into a link or address is left to the matches
function curseLeftover(words, text, run, group, keep){
  const [rs, re] = run;
  const end = Math.max(re, group[group.length - 1][1]);   // the last match may take the ' of -in'
  if (curseInside(keep, rs, end)) return group;
  const pieces = [];
  let at = rs;
  for (const [s, e] of group){
    if (s > at) pieces.push([at, s]);
    at = e;
  }
  if (at < re) pieces.push([at, re]);
  if (!pieces.length) return group;
  const tag = group[0][2];
  const looked = (word) => [...word].length <= words.joinMax && curseWord(words, word);
  if (looked(pieces.map(([a, b]) => text.slice(a, b)).join(""))) return [[rs, end, tag]];
  const extra = pieces.filter(([a, b]) => looked(text.slice(a, b))).map(([a, b]) => [a, b, tag]);
  return extra.length ? [...group, ...extra].sort((x, y) => x[0] - y[0]) : group;
}
// the matches, with each joined word that holds one worked out from what is
// left of it (WordList._joined)
function curseJoined(words, text, hits, keep){
  if (!hits.length || !words.joinMax) return hits;
  const runs = [...text.matchAll(words.run)].map(m => [m.index, m.index + m[0].length]);
  const out = [];
  let i = 0, k = 0;
  while (i < hits.length){
    while (k < runs.length && runs[k][1] <= hits[i][0]) k++;
    if (k >= runs.length || runs[k][0] > hits[i][0]){ out.push(hits[i]); i++; continue; }
    let j = i;
    while (j < hits.length && hits[j][0] < runs[k][1]) j++;
    for (const swap of curseLeftover(words, text, runs[k], hits.slice(i, j), keep)) out.push(swap);
    i = j;
  }
  return out;
}
// the text with every curse word replaced by its tag, as WordList.mask does:
// a link or address left alone, the words of a markdown link taking the
// escaped tag. place, when given, is a character of the text: it is moved to
// where that character stands in the words made, as WordList.mask_from moves
// it, by what each swap that ends at or before it adds or takes away
function curseMask(words, text, place){
  if (!words || !text) return text;
  const was = place ? place.at : -1;
  const kept = [...text.matchAll(words.address)].map(m => [m.index, m.index + m[0].length]);
  const labels = [];
  for (const [label, [s, e]] of curseMarkdownLinks(text)){
    labels.push(label);
    const target = curseStrip(text.slice(s, e));
    if ((target.startsWith("<") && target.endsWith(">")) || !CURSE_ANY_SPACE.test(target)) kept.push([s, e]);
  }
  const keep = curseMerged(kept), inLabel = curseMerged(labels);
  const hits = [];
  for (const m of text.matchAll(words.pattern)){
    if (m.groups.hit === undefined) continue;
    const s = m.index, e = s + m[0].length;
    if (curseInside(keep, s, e)) continue;
    hits.push([s, e, curseInside(inLabel, s, e) ? words.linkTag : words.tag]);
  }
  const swaps = curseJoined(words, text, hits, keep);
  let out = "", at = 0;
  for (const [s, e, tag] of swaps){
    out += text.slice(at, s) + tag;
    if (place && e <= was) place.at += tag.length - (e - s);
    at = e;
  }
  return swaps.length ? out + text.slice(at) : text;
}
// the words the board will keep of a send of text, when the switch is on and
// they are not the words typed; null when nothing changes or the page cannot
// tell, and the bubble shows the typed words until the board's come
function sentCurseFree(text){
  const on = typeof SENT_CURSES.switch === "function" ? SENT_CURSES.switch() : SENT_CURSES.on;
  if (!on || !SENT_CURSES.words || typeof text !== "string") return null;
  const body = curseStrip(text), kept = curseMask(SENT_CURSES.words, body);
  return kept !== body ? kept : null;
}
// where the first dictated word stands in the words sentCurseFree makes of text, given where it
// stands in the typed words: moved through each swap before it, as the board moves it (_post_send).
// -1 for a place the page cannot follow: one the body's own strip takes off, or one the swap covers
function sentCurseFrom(text, from){
  if (!(from >= 0) || typeof text !== "string") return -1;
  const body = curseStrip(text), place = { at: from - (CURSE_HEAD.exec(text) || [""])[0].length };
  if (place.at < 0 || place.at >= body.length) return -1;
  curseMask(SENT_CURSES.words, body, place);
  return place.at;
}
// the board's switch and list, read again; the newest answer stands
function sentCursesRead(){
  if (typeof fetch !== "function") return;
  const mine = ++SENT_CURSES.asked;
  fetch("/expletives").then(r => r.ok ? r.json() : null).then(answer => {
    if (mine !== SENT_CURSES.asked || !answer) return;
    SENT_CURSES.on = answer.on === true;
    SENT_CURSES.words = curseWords(answer.rules);
  }, () => {});
}

// the id of the card on the board whose title is exactly this one, the one in lane first and else
// the first, as the board finds it (server.py, _card_refs): "" for a title no card has yet, and
// null for one that is not a card's to name, which is a blank one, one that reads …, and one that
// begins or ends in a space
function cardIdForTitle(title, lane){
  if (!title.trim() || title === "…") return null;
  const same = (lastState?.boxes || []).filter(b => b.title === title);
  const card = same.find(b => b.project === lane) || same[0];
  return card ? card.id : title === title.trim() ? "" : null;
}
// the cards a page's own send names, before the board has saved it, as the board will find
// them (server.py, _card_refs): a title written out inside [[ ]] that is the exact title of a
// card on the board, the one in the card's own lane first, or "" for one no card has yet. the
// bubble draws them from the press, and the board's own refs replace these when its copy of the
// message comes. which titles are written out is the renderer's own reading of the words
function sentRefsFor(text, id){
  if (!text.includes("[[")) return null;
  const state = lastState;
  if (!state || !state.boxes) return null;
  const lane = id ? stateBoxOf(id)?.project : null, found = {};
  CardMarkdown.render(text, title => {
    const card = cardIdForTitle(title, lane);
    if (card !== null) found[title] = card;
    return card;
  });
  return Object.keys(found).length ? found : null;
}
// a send on its way to the board, drawn faded from the press: el is the card's
// page object, which holds its sentItems and its guard. the board's readings
// are kept from replacing the list for as long as any send is out, since one
// asked before the board had the words knows nothing of them. every send is an
// operation, its id minted here before the first try and kept for every try
// after it; route is the path it is posted to, without the id. saved is the
// words the board will keep, when they are not the ones typed (sentCurseFree):
// the bubble shows them, and the typed words are what is sent, kept in the
// draft and given back. dictated says words speech to text put in the box were
// still in it at the press (ComposeFormat.dictated): the bubble wears the
// microphone from the press, and the route already says so to the board. extra.viaFrom is
// where the dictation begins among the words (ComposeFormat.dictatedFrom, which the route
// says as from=): the bubble's microphone stands there, among the saved words at savedFrom
function sentLaunch(el, text, route, dictated, extra){
  const saved = route ? sentCurseFree(text) : null;
  const refs = route ? sentRefsFor(saved !== null ? saved : text, draftCardOf(el)) : null;
  const item = { text, stage: "local", op: newOpId(), ts: Date.now(), route, ...(saved !== null ? { saved } : {}),
    ...(refs ? { refs } : {}), ...(dictated ? { via: "dictation" } : {}), ...extra };
  sentPlace(item, dictated ? item.viaFrom : -1);
  el.sentItems = [...el.sentItems, item];
  el.sendsOut = (el.sendsOut || 0) + 1;
  el.sendGuard = Infinity;
  syncSent(el, el.sentItems, true);
  draftSave(draftCardOf(el));   // kept until the board has it (draftUnsent)
  sendHoldPress(sentBox(item), item.op);   // the card goes grey now, as the board will turn it
  return item;
}
// where the dictation begins, as the bubble keeps it: among the words of the send, and among the
// words the board will save of it when those are not the ones typed. none for a send with no
// dictation or a place the page cannot follow, which the bubble then draws as any dictated
// message with no place
function sentPlace(item, from){
  delete item.viaFrom;
  delete item.savedFrom;
  Object.assign(item, sentPlaceOf(item.text, item.saved, from));
}
// the fields that keep it, for a send whose words are text and whose saved words are saved (null
// for none): viaFrom among the words typed, savedFrom among the saved ones
function sentPlaceOf(text, saved, from){
  if (typeof from !== "number" || !(from >= 0)) return {};
  const moved = typeof saved === "string" ? sentCurseFrom(text, from) : -1;
  return { viaFrom: from, ...(moved >= 0 ? { savedFrom: moved } : {}) };
}
// the place the dictation begins, as a send's route says it (from=), nothing for a message with none
function sentFromQuery(from){ return typeof from === "number" && from >= 0 ? "&from=" + from : ""; }
// a send pressed while speech to text still had words for the box is drawn at the press with the
// words as they stood, grey ones included, and is not tried: it is held (item.held) for its last
// words. When they are in, this gives it its finished words as sentLaunch worked them out for the
// first: the text, the route it is posted to, the words the board will keep, the cards it names and
// the microphone mark; the bubble's words change in place (syncSent, sentRewording), also while
// its flight is in the air. The draft is saved with them. False for an item that is no longer in
// the card's list, which the caller then launches as a send of its own
function sentFill(el, item, text, dictated, route, from = -1){
  if (!(el.sentItems || []).includes(item)){
    sendHoldDone(sentBox(item), item.op, false);   // that send is over; the one the caller launches holds the grey
    return false;
  }
  const saved = route ? sentCurseFree(text) : null;
  const refs = route ? sentRefsFor(saved !== null ? saved : text, draftCardOf(el)) : null;
  item.text = text;
  item.route = route;
  if (saved !== null) item.saved = saved; else delete item.saved;
  if (refs) item.refs = refs; else delete item.refs;
  if (dictated) item.via = "dictation"; else delete item.via;
  sentPlace(item, dictated ? from : -1);
  delete item.held;
  // a send that waited on its files has them in its words now (outboxPage.ready)
  delete item.pend;
  syncSent(el, el.sentItems);
  draftSave(draftCardOf(el));
  return true;
}
// a held send whose finished message is empty: the bubble is taken away and nothing is sent
function sentAway(el, item){
  if (!(el.sentItems || []).includes(item)) return;
  el.sentItems = el.sentItems.filter(m => m !== item);
  sentSettled(el);
  syncSent(el, el.sentItems);
  draftSave(draftCardOf(el));
  sendHoldDone(sentBox(item), item.op, false);
  composeBack(sentBox(item), el, item);   // the board never counts it: the box's line goes back
}
function sentSettled(el){
  el.sendsOut = Math.max(0, (el.sendsOut || 0) - 1);
  if (!el.sendsOut) el.sendGuard = Date.now();
}
// the board answered: the message is saved, and stands as sent until a reading
// says more. a reading asked before this moment may not take it away
function sentLanded(el, item){
  if (item.stage !== "local") return;
  item.stage = "sent";
  sentSettled(el);
  syncSent(el, el.sentItems);
  draftSave(draftCardOf(el));
  sendHoldDone(sentBox(item), item.op, true);   // the grey stays until a reading asked for after this
  // the next send's saved words are worked out on the board's list as it is now
  if (item.route) sentCursesRead();
}
// one try of a send, under the id it was minted with. the board keeps a receipt
// beside the message, so a try asked again after a lost answer is answered from
// the receipt and the words never land twice. landed is the board's yes and
// refused its no, which sending again cannot change. failed is anything else,
// no answer within OP_TRY_MS included, and says nothing about whether the words
// landed
const SENT_REFUSED = new Set([400, 409, 413]);
// a send of the outbox is tried again on its own, a few times on the messages' backoff, before it
// is marked as not sent: its files are stored by then, and what is left is a board that did not
// answer. the id is the same on every try, so a try that landed after all is answered from the
// board's receipt and the message is never there twice
const SENT_TRIES = 8;
async function sentTry(item){
  let result = await sentTryOnce(item);
  for (let n = 1; item.durable && result === "failed" && n < SENT_TRIES; n++){
    await new Promise(resolve => setTimeout(resolve, backoffMs(n)));
    result = await sentTryOnce(item);
  }
  return result;
}
async function sentTryOnce(item){
  let r;
  try {
    r = await fetch(item.route + "&op=" + encodeURIComponent(item.op),
      { method: "POST", body: item.text, signal: AbortSignal.timeout(OP_TRY_MS) });
  } catch (e) { return "failed"; }
  if (r.ok) return "landed";
  if (!SENT_REFUSED.has(r.status)) return "failed";
  // the board's own reason, which "Report to developer" on the message sends
  let why = "";
  try { why = String((await r.json()).error || ""); } catch (e) { why = ""; }
  item.why = why || "refused " + r.status;
  return "refused";
}
// the try did not get through. the message stays in the panel, faded as it was,
// with the fail badge, and is held out of the board's readings, which would
// otherwise take it away. refused is the board's own no
function sentFailed(el, item, refused){
  if (item.stage !== "local") return;
  item.badge = refused ? "refused" : "fail"; item.refused = !!refused; item.checked = false;
  el.sentItems = el.sentItems.filter(m => m !== item);
  el.sentHeld = [...(el.sentHeld || []), item];
  sentSettled(el);
  syncSent(el, el.sentItems);
  sendHoldDone(sentBox(item), item.op, false);   // not sent: the card is back as the board has it
  // the board's no is final: it will never count the message, so the box's line goes back now.
  // any other failure leaves it open whether the board has it, and waits for the cross
  if (refused) composeBack(sentBox(item), el, item);
  // a button of the Stopped box the board turned down is not answered: its buttons are live again
  if (refused && item.pick) stepPickClear(item.pick.card, item.pick.step);
}
function sentHeldOut(el, item){
  el.sentHeld = (el.sentHeld || []).filter(m => m !== item);
}
// the arrow: the held message goes out again under its own id, drawn as any
// send on its way is. a refused message is not sent again
async function sentRetry(el, item){
  if (item.refused || !(el.sentHeld || []).includes(item)) return;
  sentHeldOut(el, item);
  item.badge = "";
  el.sentItems = [...el.sentItems, item];
  el.sendsOut = (el.sendsOut || 0) + 1;
  el.sendGuard = Infinity;
  syncSent(el, el.sentItems);
  sendHoldPress(sentBox(item), item.op);   // sent again: grey again
  const result = await sentTry(item);
  if (result === "landed"){
    sentLanded(el, item);
    if (item.landed) item.landed();
  } else sentFailed(el, item, result === "refused");
}
// the board has the held message after all: it stands as sent, Delivered, and
// nothing is taken back
function sentHeldLanded(el, item){
  sentHeldOut(el, item);
  item.badge = ""; item.stage = "sent";
  el.sentItems = [...el.sentItems, item];
  if (!el.sendsOut) el.sendGuard = Date.now();
  syncSent(el, el.sentItems);
  draftSave(draftCardOf(el));
  if (item.landed) item.landed();
}
// the words go back in the typing row, after what is already there and never
// over it, and the message leaves the panel
function sentBack(el, item){
  sentHeldOut(el, item);
  // a send of the outbox is kept until it has gone; taken back, nothing of it is
  if (item.durable) outboxForget(item.op);
  if (item.pick){
    // a button of the Stopped box has no words to give back: its bubble goes and the buttons are live again
    stepPickClear(item.pick.card, item.pick.step);
  } else {
    const draft = el.ta.value;
    el.ta.value = draft.trim() ? draft.trimEnd() + "\n\n" + item.text : item.text;
    el.tick();
  }
  composeBack(sentBox(item), el, item);   // taken back: the board never counts it, so the box's line goes back
  draftSave(draftCardOf(el));
  syncSent(el, el.sentItems);
}
// what a lookup of the board's receipt for an operation answers, or null when
// the board could not be reached, which is no answer at all
async function askReceipt(id){
  try {
    const r = await fetch("/op?id=" + encodeURIComponent(id), { signal: AbortSignal.timeout(OP_TRY_MS) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}
// the cross. a refused message is known not to have landed, so its words come
// back at once. any other failure leaves it unknown, so the board is asked
// first: landed, and the row becomes Delivered with nothing taken back; not
// landed, and the words go back; no answer, and nothing happens
async function sentCross(el, item){
  if (!(el.sentHeld || []).includes(item) || item.asking) return;
  if (item.refused){ sentBack(el, item); return; }
  item.asking = true;
  let said;
  try { said = await askReceipt(item.op); } finally { item.asking = false; }
  if (!said || !(el.sentHeld || []).includes(item)) return;
  if (said.status === "applied") sentHeldLanded(el, item);
  else if (said.status === "unknown" && Date.now() - item.ts < OP_CERTAIN_MS) sentBack(el, item);
}
// a reading the board has just answered asks it once about each held message
// it has not been asked about, so a send whose answer was lost on the way and
// that landed is shown Delivered rather than as failed
async function sentAskHeld(el){
  for (const item of [...(el.sentHeld || [])]){
    if (item.refused || item.checked || item.asking) continue;
    item.asking = true;
    let said;
    try { said = await askReceipt(item.op); } finally { item.asking = false; }
    if (!said) continue;
    item.checked = true;
    if (said.status === "applied" && (el.sentHeld || []).includes(item)) sentHeldLanded(el, item);
  }
}
// how long after the press the board's answer "unknown" still proves the words
// never landed. a receipt is kept at least two days from the moment the board
// committed it, which is never before the press, so inside this window no
// receipt means no commit. past it, unknown proves nothing
const OP_CERTAIN_MS = 36 * 3600 * 1000;
// how long one try waits for the board's answer
const OP_TRY_MS = 10000;
function newOpId(){
  if (crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
}
// the panel's list, out of the board's reading of a card: what a note has
// already taken toward the answer to come, which is read, then the queued
// messages, each where it stands and, for one an agent sent for the reader,
// by whom (pendingBy), for one sent with dictated words in it, how it came
// (pendingVia) and where its dictation begins (pendingViaFrom), and the operation id it
// was sent under (pendingOps), which keeps a page's own send in its bubble when the words
// saved are not the words typed (sentGroups)
function sentFrom(b){
  const noted = ((b && b.notedTexts) || []).map(text => ({ text, stage: "read" }));
  const texts = (b && b.pendingTexts) || [], states = (b && b.pendingStates) || [];
  const by = (b && b.pendingBy) || [], ops = (b && b.pendingOps) || [], refs = (b && b.pendingRefs) || [];
  const via = (b && b.pendingVia) || [], viaFrom = (b && b.pendingViaFrom) || [];
  return noted.concat(texts.map((text, i) => ({ text, stage: states[i] || "", ...(by[i] ? { by: by[i] } : {}),
    ...(via[i] === "dictation" ? { via: via[i] } : {}),
    ...(via[i] === "dictation" && typeof viaFrom[i] === "number" ? { viaFrom: viaFrom[i] } : {}),
    ...(ops[i] ? { op: ops[i] } : {}), ...(refs[i] ? { refs: refs[i] } : {}) })));
}
// the panel's list less the messages a new answer was given (b.answered), matched
// by their words, each once, from the oldest down, as turnStays matches them. a
// reading asked before this page's own last send landed may not draw the panel
// from the board's list, which knows nothing of that send, but the answer it
// brings is drawn, and the panel of the messages it was given over it: those
// leave the sent panel with it, or they stood twice, over the answer and under
// it, until the next reading. a send of this page's the board has not confirmed
// (local: on its way, or held for its last words or its files) stays whatever
// its words: an answer this page can trust holds only messages the board has, so
// the same words there are another message, and one taken away mid flight was
// lost to the send that lands it (sentLanded) or gives it its words (sentFill)
function sentUnanswered(items, b){
  const batch = b && b.replyKind === "agent" && Array.isArray(b.answered) ? b.answered : null;
  if (!batch || !batch.length) return items;
  const given = new Map();
  for (const m of batch){ const text = answeredText(m); given.set(text, (given.get(text) || 0) + 1); }
  return items.filter(m => {
    if (m.stage === "local") return true;
    const text = answeredText(m), left = given.get(text) || 0;
    if (left) given.set(text, left - 1);
    return !left;
  });
}
// the mark's own motion, which the sheet draws (card-tokens.css): a word comes
// in over the send's run (--answ-come), and one giving way to another goes out
// over half of it first. data-tag is where the board's record has the panel,
// data-mark the word on show, and they part only for the length of a change.
// a panel drawn with its mark, or a reader who asked for no motion, is given the
// word at once; the change of a panel already standing is the one that moves.
// a change that lands while another is going is not started again: the swap
// under way reads the record when it lands. clocks end it, since a page that
// runs no transitions never says so
const MARK_OUT_MS = 200;   // half the sheet's --answ-come
const MARK_IN_MS = 400;    // the sheet's --answ-come
// a sent bubble waiting to join the one above it is held (markHeld): its record
// is kept, and its word is the merge's to move (sentMove)
function setMark(panel, tag, live){
  if (tag) panel.dataset.tag = tag;
  else delete panel.dataset.tag;
  if (panel.classList.contains("sentflight")) return;
  if (panel.markHeld) return;
  if (panel.classList.contains("markout")) return;
  const shown = panel.dataset.mark || "";
  if (tag === shown) return;
  if (!live || stillMotion()){ showMark(panel, tag, false); return; }
  if (!shown){ showMark(panel, tag, true); return; }
  panel.classList.add("markout");
  setTimeout(() => {
    panel.classList.remove("markout");
    showMark(panel, panel.markHeld ? "" : panel.dataset.tag || "", true);
    if (panel.sentAgain) panel.sentAgain();
  }, MARK_OUT_MS);
}
function showMark(panel, tag, comes){
  const roomMoves = !panel.classList.contains("sent") && (!panel.dataset.mark !== !tag);
  const run = panel.markRun = (panel.markRun || 0) + 1;
  panel.classList.remove("markin");
  if (tag) panel.dataset.mark = tag;
  else delete panel.dataset.mark;
  if (!comes) return;
  if (tag) panel.classList.add("markin");
  // Sent panels already reserve this space. Only a mark on another panel can
  // change its room; tell that panel's card once the run has stopped.
  setTimeout(() => {
    if (panel.markRun === run) panel.classList.remove("markin");
    if (roomMoves && panel.isConnected && panel.answRoom) panel.answRoom();
  }, MARK_IN_MS + 20);
}
// the reply to the panel's messages has landed, and the word under it fades out
// over the sheet's --answ-gone and stays gone. the room it stood in is kept
// (the sheet's .kept), so nothing below the panel moves. it is the picture of
// the panel that the page turn carries up which is faded, since the panel
// itself is already gone from the page, and the picture is gone before the
// word could come back
function fadeMark(panel){
  panel.classList.add("kept");
  delete panel.dataset.tag;
  if (panel.dataset.mark) panel.classList.add("markgone");
}
// the word a bubble carries: Delivered or Read for the newest message in it
// that the board has saved, and nothing while none is
function sentTagOf(shown){
  const got = [...shown].reverse().find(m => SENT_TAGS[m.stage]);
  return got ? SENT_TAGS[got.stage] : "";
}
// the panel's one mark, and whether every message in it is still unsaved by the
// board. live is a panel that was standing before this reading
function sentMarks(panel, shown, live){
  const tag = sentTagOf(shown);
  setMark(panel, tag, live);
  panel.classList.toggle("undelivered", shown.every(sentUndelivered));
  panel.setAttribute("aria-label", "your messages waiting for a reply" + (tag ? ", " + tag.toLowerCase() : ""));
}

// the press on a badge's arrow or cross. the page says what each does to the
// message it belongs to (sentMarkAct), the panel's own press is not given it
function sentBadgePress(el, e){
  const button = e.target && e.target.closest && e.target.closest(".answmark button, .answfiles button, .answup button, .tsq.over button");
  const row = button && button.closest(".answmsg[data-op]");
  if (!row) return;
  e.stopPropagation();
  sentMarkAct(el, row.dataset.op, button.dataset.act);
}

// ---- one bubble for each send, and the bubbles coming together ------------------------
// the seat at the card's foot holds what has been sent as bubbles, oldest first,
// each a panel of its own (answeredPanel, the sheet's .answered.sent) with its
// own cut, arrow and mark. a message this page has just sent comes into a
// bubble of its own under the others, the one the flight above lands on. two
// bubbles side by side become one only when they stand in the same place, read
// off the newest message in each: both not delivered yet, both Delivered, or
// both Read (the person's rule). while
// they differ they stay two, each under its own word. once they match, the word
// under the earlier bubble fades out, and the moment it is gone the earlier
// bubble falls into the later one while the word comes in under it (sentMove,
// sentMerge).
// a bubble once joined stays one, whatever its messages do next, and carries
// the one word sentTagOf gives it. what a reading brings that this page did
// not send is no arrival and moves nothing: it joins the bubble before it at
// once when it stands where that bubble stands, and has a bubble of its own
// when it does not; a first draw gives every run of messages standing in one
// place one bubble. a reader who asked for no motion, or a seat not on screen,
// has the two become one at once, with nothing moving, when the rule says so.
// el.sent is the newest bubble, the one at the foot

// the bubbles standing in a card's seat, oldest first, and the rows of one
function sentPanels(el){
  if (!el || !el.sentwrap) return [];
  return [...el.sentwrap.children].filter(node => node.classList && node.classList.contains("answered"));
}
function sentRows(panel){
  const stack = panel.querySelector(".answstack");
  return stack ? [...stack.children] : [];
}
// who sent a message: "agent" for one an agent sent for the reader (by=agent on
// /send), and "" for the reader's own, which is every message a board without
// the field reports
function sentBy(m){ return m && m.by === "agent" ? "agent" : ""; }
// how a message came, where its bubble shows it: "dictation" for one the reader
// sent with words speech to text put in the box still in it (via=dictation on
// /send, pendingVia), and "" for any other, an agent's among them, which wears
// the robot, and every message a board without the field reports
function sentVia(m){ return m && m.via === "dictation" && !sentBy(m) ? "dictation" : ""; }
// where a message stands, one of three places: not delivered yet, and the two
// words a mark says. a board too old to say leaves it nowhere, which is a
// place of its own. an agent's message stands apart from the reader's own in
// each of them, so the two never become one bubble and each keeps its robot or
// its lack of one
function sentState(m){ return (m.stage === "local" ? "local" : SENT_TAGS[m.stage] || "") + (sentBy(m) ? " by agent" : ""); }
// and where a bubble stands: where its newest message does
function sentStands(shown){ return shown && shown.length ? sentState(shown[shown.length - 1]) : null; }

// the messages shown, shared out into bubbles. before is the messages of each
// bubble standing, oldest first; own is the message this page has just sent,
// or null for a reading. what stood keeps its bubble, matched in order by the
// operation id it was sent under where both sides know it, and by its words
// where either does not: the board can save other words than the ones typed
// (_curse_free in server.py), so a send is the same message under its id
// whatever words it comes back with. a new message that lands between two
// messages of one bubble joins it; own starts a bubble of its own; any other
// new message joins the bubble before it when it stands where the message
// before it stands, and starts one of its own when it does not. answers each
// group's id, which names the standing bubble it is when it is under
// before.length
function sentGroups(before, shown, own){
  const old = [];
  before.forEach((msgs, id) => { for (const m of msgs) old.push({ text:answeredText(m), op:m.op || "", id }); });
  const now = shown.map(m => ({ text:answeredText(m), op:m.op || "" }));
  const same = (a, b) => a.op && b.op ? a.op === b.op : a.text === b.text;
  // the longest run of messages the two lists share, in order
  const n = old.length, k = now.length;
  const table = Array.from({ length:n + 1 }, () => new Array(k + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = k - 1; j >= 0; j--)
      table[i][j] = same(old[i], now[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const matched = new Array(k).fill(-1);
  for (let i = 0, j = 0; i < n && j < k;){
    if (same(old[i], now[j])){ matched[j] = old[i].id; i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) i++;
    else j++;
  }
  const groups = [], ids = [];
  let fresh = before.length;
  shown.forEach((m, j) => {
    let id = matched[j];
    if (id < 0){
      const prev = j ? ids[j - 1] : null;
      const next = matched.slice(j + 1).find(one => one >= 0);
      if (prev !== null && prev === next) id = prev;
      else if (m !== own && prev !== null && sentState(m) === sentState(shown[j - 1])) id = prev;
      else id = fresh++;
    }
    ids.push(id);
    if (!groups.length || groups[groups.length - 1].id !== id) groups.push({ id, msgs:[] });
    groups[groups.length - 1].msgs.push(m);
  });
  // a message an agent sent and one of the reader's own never share a bubble,
  // even one matched by its words or landing between two of a bubble's
  // messages: where a group changes hands the rest of it takes a new bubble,
  // and a standing bubble's id is given out once
  const out = [], used = new Set();
  for (const group of groups){
    let run = null;
    for (const m of group.msgs){
      if (!run || sentBy(m) !== sentBy(run.msgs[run.msgs.length - 1])){
        const id = !run && !used.has(group.id) ? group.id : fresh++;
        used.add(id);
        run = { id, msgs:[] };
        out.push(run);
      }
      run.msgs.push(m);
    }
  }
  return out;
}

// a new bubble: the answered panel, telling its room, and asking for the next
// merge whenever its own run or its word has stopped moving
function sentBubble(el, room){
  const panel = answeredPanel(() => { if (room) room(); sentCoalesce(el); });
  panel.classList.add("sent");
  panel.addEventListener("click", e => sentBadgePress(el, e));
  panel.sentMsgs = [];
  panel.sentAgain = () => sentCoalesce(el);
  return panel;
}
function sentDropPanel(panel){
  panel.answRun = (panel.answRun || 0) + 1;   // a run still going lands on nothing
  if (panel.answWatch) panel.answWatch.disconnect();
  if (panel.roomWatch) panel.roomWatch.disconnect();
  panel.remove();
}

// the messages this page sent that did not get through (el.sentHeld) stand in
// the seat after what the board has, since a reading of the board knows
// nothing of them. what a run of messages is drawn from: the words, and the
// state, the badge, the stage, the sender of each and how it came
function sentKeyOf(msgs){
  return JSON.stringify(msgs.map(m => [answeredText(m), m.op || "", m.state || "", m.badge || "", m.stage || "", sentBy(m),
    refsKey(m.refs), sentVia(m), answeredFrom(m), m.pend ? outboxKey(m.pend) : ""]));
}
function syncSent(el, batch, arrive){
  if (!el || !el.sentwrap) return;
  const shown = (batch || []).concat(el.sentHeld || []).filter(m => !sentBlank(m));
  if (!shown.length){ dropSent(el); return; }
  // a pass bringing the same again touches no dom, but for the agent's sign when the
  // answer it stood for has landed over these same bubbles (sentTyping)
  const key = sentKeyOf(shown);
  if (el.sent && el.sentKey === key){
    if (el.signAnswered) sentTypingDraw(el);
    return;
  }
  el.sentKey = key;
  const room = el.sentRoom || null;
  const own = arrive ? (batch || []).filter(m => !sentBlank(m)).at(-1) || null : null;
  const standing = sentPanels(el);
  const groups = sentGroups(standing.map(panel => panel.sentMsgs || []), shown, own);
  // a merge in the middle of its fall goes on under a pass that leaves the
  // bubble it draws in holding the same messages, each as it was, as a send
  // after them does; any other pass lands it first and draws over it
  const falling = el.sentMerge && el.sentMerge.stage === "merge" ? el.sentMerge.a : null;
  if (falling){
    const kept = groups.find(group => group.id === standing.indexOf(falling));
    if (!kept || sentKeyOf(kept.msgs) !== sentKeyOf(falling.sentMsgs || [])) sentMergeLand(el);
  }
  const drawn = [];
  let fresh = null;   // the bubble this page's send comes into
  groups.forEach((group, i) => {
    let panel = group.id < standing.length ? standing[group.id] : null;
    const born = !panel;
    if (born){
      panel = sentBubble(el, room);
      const later = groups.slice(i + 1).find(one => one.id < standing.length);
      if (later) el.sentwrap.insertBefore(panel, standing[later.id]);
      else el.sentwrap.insertBefore(panel, sentSignIn(el));
      if (own && group.msgs.includes(own)){
        fresh = panel;
        // the flight shows the bubble; its word waits for the landing
        if (el.sentMotion) panel.classList.add("sentflight");
      }
    }
    panel.sentMsgs = group.msgs;
    drawn.push({ panel, born });
  });
  for (const panel of standing) if (!drawn.some(one => one.panel === panel)) sentDropPanel(panel);
  el.sent = drawn[drawn.length - 1].panel;
  const merging = el.sentMerge;
  drawn.forEach(({ panel, born }, i) => {
    // a bubble whose message comes back under its own id with other words
    // than the ones it shows changes to them gently (sentReword), from the
    // bubble as it stands before its rows are drawn again
    const was = born ? null : sentRewording(el, panel);
    stackAnswered(panel, panel.sentMsgs);
    // a bubble standing where the one above it stands waits to join it, and its
    // word with it; a merge under way holds its bubbles' words itself
    if (!merging || !merging.panels.includes(panel))
      panel.markHeld = i > 0 && sentStands(drawn[i - 1].panel.sentMsgs) === sentStands(panel.sentMsgs);
    sentMarks(panel, panel.sentMsgs, !born);
    fitAnswered(panel);
    if (was) sentReword(el, panel, was);
  });
  if (fresh && !el.sentMotion) arriveSent(fresh);
  // a send cuts back a bubble standing open on the fold's own run, so what has
  // just been sent always stands under bubbles cut to their preview; the run
  // tells the room itself once it has landed
  if (own) for (const { panel } of drawn) if (panel !== fresh && panel.classList.contains("open")) openAnswered(panel, false);
  if (room) room();
  sentCoalesce(el);
  sentTypingDraw(el);
}

// the saved words, when they are not the words a bubble shows: the board saves
// a curse word as [expletive] (_curse_free in server.py). a send's bubble shows
// the saved words the page worked out at the press (sentCurseFree), and the
// typed words from the press until the board's copy says otherwise where it
// could work none out, or where the board saved other words after all.
// was is the bubble before its rows change: the flight still carrying it, which
// keeps its own copy, or the bubble's box and a copy of it, for a bubble on
// screen that nothing else is moving; null for no change, or one shown at once
// (no motion, a bubble off screen, open, or folding)
function sentRewording(el, panel){
  const rows = sentRows(panel);
  if (!(panel.sentMsgs || []).some(m => m.op && rows.some(row => row.dataset.op === m.op && row.dataset.text !== answeredText(m) &&
                                                          !pendAlike(row, m))))
    return null;
  if (panel.sentReword) panel.sentReword.land(true);
  const flight = [...(el.sentMotions || [])].find(one => one.panel === panel && one.reword);
  if (flight) return { flight };
  if (stillMotion() || typeof requestAnimationFrame !== "function" || typeof panel.animate !== "function" ||
      !sentMotionVisible(panel) || panel.classList.contains("open") || panel.classList.contains("motion")) return null;
  return { rect:panel.getBoundingClientRect(), copy:sentSnapshot(panel, true) };
}
// the change itself. in the air the flight takes it (armSentMotion's reword).
// once landed, a layer inside the bubble, in its own px so whatever moves the
// bubble moves it too (a later send's glide), draws it over the bubble, whose
// own grey and words are hidden under it while its word under its foot stays:
// the bubble's grey cut out by the four clips (sentClips) easing from the box
// it had to the box it has now, and over it the copy of the bubble as it stood
// and one as it stands, riding the box's top left, their words rolling over
// from one to the other (sentRoll) on the box's own curve and length. the
// bubble counts as busy until it is itself again (sentBusy), the frame after
// the change's last, or at once when something lands it first (sentRewording)
function sentReword(el, panel, was){
  if (was.flight){ was.flight.reword(); return; }
  const now = panel.getBoundingClientRect(), s = sentExactScale(panel, now);
  const from = { left:(was.rect.left - now.left) / s.x, top:(was.rect.top - now.top) / s.y,
    width:was.rect.width / s.x, height:was.rect.height / s.y };
  const to = { left:0, top:0, width:now.width / s.x, height:now.height / s.y };
  const length = sentSwapMs(Math.max(Math.abs(from.left), Math.abs(from.top), Math.abs(from.left + from.width - to.width),
    Math.abs(from.top + from.height - to.height)) * Math.max(s.x, s.y));
  const look = getComputedStyle(panel);
  const layer = document.createElement("div");
  layer.className = "sentreword";
  layer.setAttribute("aria-hidden", "true");
  const box = sentClips();
  box.fit(Math.max(from.width, to.width) + 1, Math.max(from.height, to.height) + 1);
  box.round(SENT_CORNERS.map(name => parseFloat(look[name]) || 0));
  box.place(from);
  const face = document.createElement("div");
  face.className = "sentmorph-face";
  const left = Math.min(from.left, 0), top = Math.min(from.top, 0);
  Object.assign(face.style, { left:left + "px", top:top + "px", background:look.backgroundColor,
    width:Math.max(from.left + from.width, to.width) - left + "px", height:Math.max(from.top + from.height, to.height) - top + "px" });
  const words = document.createElement("div");
  words.className = "sentmorph-target";
  words.style.transform = sentShift([from.left, from.top]);
  const copy = sentSnapshot(panel, true);
  Object.assign(was.copy.style, { background:"transparent", width:from.width + "px", height:from.height + "px" });
  Object.assign(copy.style, { position:"absolute", left:"0", top:"0", background:"transparent",
    width:to.width + "px", height:to.height + "px" });
  words.append(was.copy, copy);
  box.ground.append(face, words);
  layer.appendChild(box.clips[0]);
  // the bubble's own grey and words, hidden under the layer, as they stood
  const hid = [...panel.children].map(part => [part, part.style.getPropertyValue("visibility")]);
  const fill = panel.style.getPropertyValue("background");
  for (const [part] of hid) part.style.visibility = "hidden";
  panel.style.setProperty("background", "transparent");
  panel.appendChild(layer);
  const ink = sentRoll(was.copy, copy, length);
  const timing = { duration:length, easing:SENT_SWAP_EASE, fill:"both" };
  const runs = [...box.clips, box.ground].map((node, n) =>
    node.animate([{ transform:sentShift(box.layers(from)[n]) }, { transform:sentShift(box.layers(to)[n]) }], timing));
  runs.push(words.animate([{ transform:sentShift([from.left, from.top]) }, { transform:"translate(0px,0px)" }], timing));
  runs.push(...ink.runs);
  const run = panel.sentReword = { land:null };
  let raf = 0, over = false;
  // quiet: landed by a redraw, which asks for the next merge itself
  const land = run.land = quiet => {
    if (over) return;
    over = true;
    if (raf) cancelAnimationFrame(raf);
    for (const one of runs) one.cancel();
    layer.remove();
    for (const [part, visibility] of hid){
      if (visibility) part.style.visibility = visibility;
      else part.style.removeProperty("visibility");
    }
    if (fill) panel.style.setProperty("background", fill);
    else panel.style.removeProperty("background");
    if (panel.sentReword === run) panel.sentReword = null;
    // a cut taken while the layer stood over the bubble may not be the one it needs now: it is taken
    // again, and the room told as the observer tells it when the height changed
    if (quiet !== true){
      if (fitAnswered(panel) && panel.answRoom) panel.answRoom();
      else sentCoalesce(el);
    }
  };
  // the bubble is itself again the frame after the run's last one is drawn.
  // WebKit gives a run's time rounded to the microsecond, so a run whose length
  // has more places than that can stop a hair short of it: there the time
  // alone never reached the end, and the layer stood over the bubble for good.
  // a run that has finished has ended
  const clock = runs[0];
  const step = () => {
    raf = 0;
    if (over) return;
    if (!panel.isConnected || stillMotion()){ land(); return; }
    const t = typeof clock.currentTime === "number" ? clock.currentTime : 0;
    raf = requestAnimationFrame(t >= ink.total || clock.playState === "finished" ? land : step);
  };
  raf = requestAnimationFrame(step);
}

// the arrival's dress, taken off again by the clock rather than by the end of
// the animation, so a reader who has asked for no motion, whose page runs none,
// is not left holding it
function arriveSent(node){
  node.classList.add("arrive");
  setTimeout(() => node.classList.remove("arrive"), SENT_ARRIVE_MS + 60);
}

function dropSent(el){
  if (!el) return;
  for (const motion of [...(el.sentMotions || [])]) motion.cancel();
  sentMergeStop(el);
  signGone(el);
  const panels = sentPanels(el);
  if (!el.sent && !panels.length) return;
  for (const panel of panels) sentDropPanel(panel);
  el.sent = null;
  el.sentKey = "";
  if (el.sentRoom) el.sentRoom();
}

// ---- the agent writing ---------------------------------------------------------------------
// while the card's agent is writing words for it (the board's agentTyping names the
// card: the words of the agent's message are coming in through the operator, or the board
// holds the agent's own reply back for the sign's minimum, REPLY_SIGN_MIN in server.py,
// so a reply posted by the agent itself shows it too), a sign
// stands under the reader's last message, the newest bubble at the foot, as a
// messaging app shows the other side typing: a symbol turning through · ✢ ✳ ✶ ✻ ✽ and
// back, a word and an ellipsis, as "✻ Drafting …", the same on the desktop and on the
// phone. it stands in a row of its own under that bubble, a little in from the seat's
// left (card-tokens.css, and the phone's own measures in m.html), so the bubbles move
// up by that row when it comes: no message is covered, the answer does not scroll,
// and the row the reader types in keeps its size and its place. a message sent while
// it shows is seated above it (syncSent puts every new bubble in before it), so it
// stays under whatever the reader sends. a card with nothing of the reader's at its
// foot has no message for it to stand under, and shows none.
// it comes with the agent's first words and stays until the answer it stands for
// lands, for as long as the lane holds the card (the reading's writing), through any
// pause in the words, so the message over it does not go back down between the last
// word and the answer. the answer landing on the card on show turns the page with the
// sign still standing (turnSheet pictures it), so the message over it only rises and
// the new answer comes up in the room the sign held; the sign goes with the bubbles it
// stood under. the lane letting the card go with no answer, or an answer that leaves
// bubbles standing, takes it away from under the bubbles still there.
// it comes and goes gently (signMove): its row opens from nothing as it fades in, so
// the bubbles over it glide up as they do to make room for a new message, and closes
// the same way as it fades out. on is the page's last reading, b the card as that
// reading gives it
function agentTypingOn(state, b){
  const named = state ? state.agentTyping : null;
  if (!named || typeof named !== "object") return false;
  // a lane names the one card its agent writes on by its id, and a list of them when the
  // board holds the replies of more than one card back to show the sign
  const on = named[b.project || "facilitator"];
  return Array.isArray(on) ? on.includes(b.id) : on === b.id;
}
function sentTyping(el, on, b){
  if (!el) return;
  const answer = typingAnswer(b);
  // the answer the sign stood for has landed, under a name of its own. the sign stands
  // as it is for the pass that draws the new page, so the page turn carries it up with
  // the message over it, and the seat's draw in that pass lets it go (syncSent). words
  // for the next answer already, on a page that missed the reading between them, give
  // it that answer's word where it stands
  if (el.sentSign && el.typingFor !== answer) el.signAnswered = true;
  el.agentTyping = on;
  el.agentHolds = !!b.writing;
  el.typingFor = answer;
  if (el.signAnswered && on && el.sentSign){
    el.signAnswered = false;
    el.sentSign.replaceChildren(...typingWordSign(answer).childNodes);
  }
  if (!el.signAnswered) sentTypingDraw(el);
}
// the answer a card's agent is writing: the one after the card's last reply, named by
// the card and that reply's own name (replyId, which the board makes once for the life
// of the board and gives the desktop and the phone alike). a card with no reply yet
// names its first
function typingAnswer(b){
  return b.id + " " + (b.replyId || "");
}
// the sign as the card stands now: under the newest bubble from the agent's first words
// while the lane holds the card for the same answer and a bubble stands, else gone. a
// sign already standing last in the seat is not touched, so its motion runs on through
// a send
function sentTypingDraw(el){
  const seat = el.sentwrap;
  let sign = el.sentSign || null;
  // no bubble left to stand under: it goes with them
  if (!seat || !sentPanels(el).length){
    if (sign) signGone(el);
    return;
  }
  if (!el.agentTyping && !(sign && !el.signAnswered && el.agentHolds)){
    // under bubbles still standing it closes as it fades out; while a page turns
    // over them it has been closing since the glide began (turnGo, turnSignShut)
    if (sign && !el.turning) signMove(el, false);
    return;
  }
  if (!sign){
    sign = el.sentSign = typingWordSign(el.typingFor || "");
    sign.setAttribute("aria-hidden", "true");
    seat.appendChild(sign);
    signMove(el, true);
  } else if (el.signRun && !el.signRun.open) signMove(el, true);   // words again as it went
  if (seat.lastElementChild !== sign) seat.appendChild(sign);
  typingTurn();
}
// the sign coming (open) or going. its row opens from nothing to the height the sheet
// gives it, the room over and under it with it, as the sign fades in, on the glide the
// bubbles standing make room for a new message on (SENT_GLIDE_MS, SENT_GLIDE_EASE), so
// the bubbles over it rise as they do then. going, it closes the same way as it fades
// out, and leaves the seat once it is shut. a sign turned back part way sets off from
// where it stands, for the part of the glide that is left. the row cuts what does not
// fit in it yet, so no part of the sign stands over a bubble's word or the typing row.
// a reader who asked for no motion, or a seat not on screen, has it come or go at once,
// and the clock ends it rather than the animation, so a page that draws no frames is
// not left holding it
const SIGN_SHUT = { height:"0px", marginTop:"0px", marginBottom:"0px", opacity:"0" };
function signMove(el, open, over){
  const sign = el.sentSign, was = el.signRun || null;
  if (was && was.open === open) return;
  const moves = !stillMotion() && typeof sign.animate === "function" && sentMotionVisible(el.sentwrap);
  const from = moves && was ? signRow(sign) : open ? SIGN_SHUT : null;
  if (was) signStop(el);
  if (!moves){
    if (!open) signGone(el);
    return;
  }
  const whole = signRow(sign), start = from || whole, to = open ? whole : SIGN_SHUT;
  const length = over || SENT_GLIDE_MS * Math.min(1, Math.abs(signDepth(to) - signDepth(start)) / (signDepth(whole) || 1));
  const motion = sign.animate([{ ...start, clipPath:"inset(0px)" }, { ...to, clipPath:"inset(0px)" }],
    { duration:length, easing:SENT_GLIDE_EASE, fill:"forwards" });
  const run = el.signRun = { open, motion, timer:setTimeout(() => {
    if (el.signRun !== run) return;
    signStop(el);
    if (!open) signGone(el);
  }, length + 60) };
}
// the sign's row as it stands, part way through a motion or not, and how deep it is
function signRow(sign){
  const look = getComputedStyle(sign);
  return { height:look.height, marginTop:look.marginTop, marginBottom:look.marginBottom, opacity:look.opacity };
}
function signDepth(row){
  return (parseFloat(row.height) || 0) + (parseFloat(row.marginTop) || 0) + (parseFloat(row.marginBottom) || 0);
}
// the motion stopped where it is, the sign standing as the sheet sets it
function signStop(el){
  const run = el.signRun;
  if (!run) return;
  el.signRun = null;
  clearTimeout(run.timer);
  run.motion.cancel();
}
function signGone(el){
  signStop(el);
  if (el.sentSign){ el.sentSign.remove(); el.sentSign = null; }
  el.signAnswered = false;
}
// the sign when it stands in the card's seat, which a new bubble is put in before
function sentSignIn(el){
  const sign = el.sentSign;
  return sign && sign.parentNode === el.sentwrap ? sign : null;
}
// the sign: the symbol, a space, the answer's word, a space and an ellipsis, and
// nothing after it. the word stands still; only the symbol moves
function typingWordSign(answer){
  const sign = h("div", "sentsign"), sym = h("span", "sym", typingFrame(0));
  sign.appendChild(sym);
  sign.appendChild(document.createTextNode(" " + typingWordFor(answer) + " …"));
  typingTurning.set(sym, performance.now());
  typingWatcher()?.observe(sym);
  return sign;
}
// the words, Facilitator's own. an answer's word is worked out from the answer's name
// alone (typingAnswer), with no chance in it, so every page that draws its sign shows
// the same one: the desktop's large face of the card and its small one, and the
// phone. it holds through any pause in the agent's words, and the next answer, under a
// name of its own, takes its own pick. the name's letters are mixed one by one
// (FNV-1a, in 32 bits), and the mix divided by the number of words leaves the place
// of the one it picks
const TYPING_WORDS = [
  "Facilitating", "Drafting", "Atomizing", "Triaging", "Rubber-ducking", "Inking", "Juggling",
  "Tentacling", "Octotasking", "Divvying", "Chunking", "Dovetailing", "Triangulating",
  "Sanity-checking", "Cherry-picking", "Forking", "Spawning", "Matchmaking", "Tag-teaming",
  "Load-balancing", "Multiplexing", "Swarming", "Ringmastering", "Quarterbacking",
  "Masterminding", "Conducting", "Grokking", "Spitballing", "Whiteboarding", "Scaffolding",
  "Scribbling", "Grasping", "Nine-braining", "Stage-managing",
];
function typingWordFor(answer){
  let mix = 0x811c9dc5;
  for (let i = 0; i < answer.length; i++) mix = Math.imul(mix ^ answer.charCodeAt(i), 0x01000193);
  return TYPING_WORDS[(mix >>> 0) % TYPING_WORDS.length];
}
// the symbol, after Claude Code's: · ✢ ✳ ✶ ✻ ✽ and back over a 2 s round,
// eased, so it lingers at either end, each asked for in its text face (U+FE0E) and
// never as an emoji. ms is the time since the sign came
const TYPING_FRAMES = ["·", "✢", "✳", "✶", "✻", "✽"];
const TYPING_ROUND_MS = 2000;
function typingFrame(ms){
  const m = (1 - Math.cos(2 * Math.PI * ms / TYPING_ROUND_MS)) / 2;
  return TYPING_FRAMES[Math.round(m * (TYPING_FRAMES.length - 1))] + "\uFE0E";
}
// the times in a round at which the symbol changes, from its start: where the eased
// turn crosses halfway between two frames on its way out, and again on its way back.
// ten a round, from 131 to 410 ms apart, so about five a second
const TYPING_STEPS = (() => {
  const out = [];
  for (let k = 1; k < TYPING_FRAMES.length; k++)
    out.push(Math.acos(1 - 2 * (k - 0.5) / (TYPING_FRAMES.length - 1)) / (2 * Math.PI) * TYPING_ROUND_MS);
  return [...out, ...out.map(t => TYPING_ROUND_MS - t).reverse()];
})();
// how long from ms, the time since the sign came, until its symbol next changes
function typingWait(ms){
  const at = (ms % TYPING_ROUND_MS + TYPING_ROUND_MS) % TYPING_ROUND_MS;
  return (TYPING_STEPS.find(t => t > at) ?? TYPING_ROUND_MS + TYPING_STEPS[0]) - at;
}
// the symbols on the page, each with the time its sign came. a timer turns them, set
// for the moment the next of them changes, so the page wakes for the symbol's own
// steps and draws nothing in between. it runs only while one of them is in view:
// none while the page is hidden, nor while every card holding one is out of view
// (not the card on show, or scrolled away), and a symbol coming back into view is
// given the frame of its turn at that moment, as if it had turned all along. a
// symbol whose sign has gone is let go
const typingTurning = new Map();
const typingInView = new Set();
let typingAsked = 0;
let typingSeen;
// what tells the symbols they came into view or went out of it, made with the first
// sign, along with the page's shown and hidden. a page with no such watcher counts
// every symbol as in view
function typingWatcher(){
  if (typingSeen !== undefined) return typingSeen;
  typingSeen = typeof IntersectionObserver === "function" ? new IntersectionObserver(seen => {
    for (const one of seen){
      const sym = one.target;
      if (one.isIntersecting) typingInView.add(sym);
      else typingInView.delete(sym);
    }
    typingTurn();
  }) : null;
  if (typeof document.addEventListener === "function") document.addEventListener("visibilitychange", () => typingTurn());
  if (typeof addEventListener === "function") addEventListener("pageshow", () => typingTurn());
  return typingSeen;
}
function typingTurn(){
  clearTimeout(typingAsked);
  typingAsked = 0;
  if (document.hidden) return;
  const now = performance.now();
  let wait = Infinity;
  for (const [sym, from] of typingTurning){
    if (!sym.isConnected){ typingTurning.delete(sym); typingInView.delete(sym); typingSeen?.unobserve(sym); continue; }
    if (typingSeen && !typingInView.has(sym)) continue;
    wait = Math.min(wait, typingWait(now - from));
    // laid out on screen but hidden under a page drawn over the card: the timer goes
    // on, so the symbol turns again the moment that page goes, and nothing is written
    if (sym.checkVisibility?.({ visibilityProperty: true }) === false) continue;
    const glyph = typingFrame(now - from);
    if (sym.textContent !== glyph) sym.textContent = glyph;
  }
  // a timer may run a hair early: the extra millisecond keeps it past the change
  if (wait < Infinity) typingAsked = setTimeout(typingTurn, Math.ceil(wait) + 1);
}

// ---- the merge ---------------------------------------------------------------------------
// the order is the person's: the later bubble has landed and stands where the
// earlier one stands; the word under the earlier one fades out (MERGE_OUT_MS,
// gentler than a word giving way to the next), and the moment it is gone the
// earlier bubble starts to fall, gently, into the later one (MERGE_MS), while
// the word comes in under the later one on the mark's own run (MERGE_IN_MS).
// two bubbles with no word to fade, neither delivered yet, wait the same
// MERGE_OUT_MS and fall the same way. the send's flight is 650ms and the
// earlier messages glide in 340ms; the merge is longer than either, since what
// it shows is a change of shape the eye has to follow, not a thing arriving:
// the earlier bubble falls over the merge's first four fifths and the joint
// settles over the last. from the moment the later bubble matches to the
// moment it is one, 1.3s.
// the fall: the earlier bubble moves straight down, keeping its height, on a
// curve with no speed at its start and none at its landing, and nothing past
// it (FALL_EASE); the later bubble stands where it is. as the earlier one
// nears, its foot and the later one's head each bulge toward the other, the
// bulges meet in the middle of the side they share, a neck forms there and
// widens to the whole side as the foot sinks into the later bubble, the
// narrower one flows out to the wider's width, and the joint settles into
// one rounded bubble with nothing over or under it. the outline is drawn on every
// frame as one clip path over a plain grey face (sentGooPath), the smooth union
// of the two rounded boxes, so it is exactly the two boxes on the first frame
// and exactly the joined bubble on the last. no blur, filter or mask: a blur
// and threshold is what costs a phone's frames. the words ride on copies of
// the two bubbles (sentSnapshot) to their places in the joined one, which is
// already laid out, hidden, under them, and a copy of the joined bubble comes
// up over the last fifth, so a merge that ends past its preview's cut
// dissolves the new words into the cut and brings its arrow in rather than
// switching to it
const MERGE_OUT_MS = 300;
const MERGE_IN_MS = 400;    // MARK_IN_MS, the sheet's --answ-come
const MERGE_MS = 1000;
// the earlier bubble falls over the first four fifths, and the joint settles
// over the last
const MERGE_TRAVEL = .8;
// how far it has fallen: from no speed, so it sets off softly, to no speed at
// its landing, which it never passes (both handles stay inside the unit box).
// a tenth of the way down at 143ms and half way at 281ms, where the curve
// below is at 211ms and 370ms, so the fall is seen to start as the word goes
const FALL_EASE = [.4, 0, .2, 1];
const FALL_CURVE = sentCurve(FALL_EASE);
// the curve two bubbles came together on before the earlier one fell: slow to
// start and long to settle, with nothing past the end. the tab joint in
// index.html runs its own join on it
const MERGE_EASE = [.6, 0, .3, 1];

// a flight, a fold or a word going out is let finish first; whoever ends it
// asks again
function sentBusy(panel){
  return panel.classList.contains("sentflight") || panel.classList.contains("motion") ||
    panel.classList.contains("markout") || !!panel.sentReword;
}
// the next two bubbles that may become one, if any, and if nothing else is
// moving them: the move of the word and then the merge, or both at once with
// nothing moving where motion cannot be shown
function sentCoalesce(el){
  if (!el || !el.sentwrap || el.sentMerge) return;
  const panels = sentPanels(el);
  for (let i = 1; i < panels.length; i++){
    const a = panels[i - 1], b = panels[i];
    // a bubble with nothing known to stand in is no one's to join
    const stands = sentStands(a.sentMsgs);
    if (stands === null || stands !== sentStands(b.sentMsgs)) continue;
    if (stillMotion() || typeof requestAnimationFrame !== "function" || !sentMotionVisible(a) || !sentMotionVisible(b)){
      // at once, with nothing moving: only a flight or a fold still going is waited for
      if ([a, b].some(one => one.classList.contains("sentflight") || one.classList.contains("motion"))) return;
      sentJoin(el, a, b);
      if (el.sentRoom) el.sentRoom();
      sentCoalesce(el);
      return;
    }
    // three or more standing in one place fall together, once none is busy
    const column = sentColumnOf(panels, i - 1);
    if (column.length > 2 && column.every(sentMotionVisible)){
      if (column.some(sentBusy)) return;
      sentColumnMove(el, column);
      return;
    }
    if (sentBusy(a) || sentBusy(b)) return;
    sentMove(el, a, b);
    return;
  }
}

// the later bubble's messages go into the earlier one, and the later one goes.
// the joined bubble's word is set at once: its move has already been shown
function sentJoin(el, a, b){
  const msgs = a.sentMsgs.concat(b.sentMsgs);
  a.sentMsgs = msgs;
  sentDropPanel(b);
  stackAnswered(a, msgs);
  a.classList.remove("markout", "markmove");
  a.markHeld = false;
  sentMarks(a, msgs, false);
  const panels = sentPanels(el), i = panels.indexOf(a);
  a.markHeld = i > 0 && sentStands(panels[i - 1].sentMsgs) === sentStands(msgs);
  fitAnswered(a);
  el.sent = panels[panels.length - 1];
}

// the word goes first. both bubbles take the grey the joined one is drawn in
// on the panel's own run, and the earlier one's word fades out (and the later
// one's too, when it says something else). the moment it is gone, or as long
// after the two matched when there was no word to go, the earlier bubble
// starts to fall into the later one and the joined bubble's word comes in
// under it as it falls, if the two still stand in one place and nothing else
// has taken them
function sentMove(el, a, b){
  sentColumnMove(el, [a, b]);
}
// a move whose bubbles no longer match, or that something else has taken: each
// keeps its own word again, and the next merge is looked for
function sentMoveBack(el){
  const run = el.sentMerge;
  if (!run) return;
  sentMergeStop(el);
  const panels = sentPanels(el);
  for (const one of run.panels){
    if (!one.isConnected) continue;
    const i = panels.indexOf(one);
    one.markHeld = i > 0 && sentStands(panels[i - 1].sentMsgs) === sentStands(one.sentMsgs);
    sentMarks(one, one.sentMsgs, true);
  }
  sentCoalesce(el);
}
// whatever stage a merge is at, it stops now: a move's clocks are let go, and a
// merge in motion lands where it is going
function sentMergeStop(el){
  const run = el && el.sentMerge;
  if (!run) return;
  if (run.stage === "merge"){ sentMergeLand(el); return; }
  el.sentMerge = null;
  for (const timer of run.timers) clearTimeout(timer);
  for (const one of run.panels) one.classList.remove("coalesce", "markout", "markmove");
}

// the merge itself. the joined bubble is laid out at once, where it will
// stand, and hidden; a layer inside it carries the motion: the grey face, the
// copies of the two bubbles' words, a copy of the word under them and a copy of
// the joined bubble, all in the joined bubble's own px, so the layer moves with
// it if anything moves it. the room the two give up above them is held by the
// seat's own ground, which comes down with the earlier bubble's head, and the
// other bubbles the merge moves glide there on the fall's own curve. the word
// the move brings in under the later bubble comes in here, on the mark's run.
// a joined bubble that is cut has its cut, fuzz and arrow stand still under
// the words the whole way (sentMergeFoot)
function sentMerge(el, run){
  const { a, b } = run;
  run.stage = "merge";
  const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
  const aRow = sentRows(a)[0], bRow = sentRows(b)[0];
  const aFrom = aRow.getBoundingClientRect(), bFrom = bRow.getBoundingClientRect();
  const look = getComputedStyle(a);
  const fill = look.backgroundColor;
  const ground = look.getPropertyValue("--card").trim() || "#fff";
  const corner = parseFloat(look.borderTopLeftRadius) || 0;
  // the joined bubble's word, which comes in unless it stands under the later one already
  const word = sentTagOf(a.sentMsgs.concat(b.sentMsgs));
  const comes = !!word && b.dataset.mark !== word;
  const seatFrom = el.sentwrap.getBoundingClientRect();
  // the other bubbles the merge moves; the answer stands still (sentKeepScroll)
  const around = sentPanels(el).filter(one => one !== a && one !== b)
    .filter(node => sentMotionVisible(node)).map(node => ({ node, rect:node.getBoundingClientRect() }));
  const aCopy = sentSnapshot(a, true), bCopy = sentSnapshot(b, true);
  const count = a.sentMsgs.length;
  // the later bubble's foot, and the earlier one's cut under its head if it is cut
  const bFoot = sentFootOf(b), aFoot = sentFootOf(a);
  const aCut = aFoot.cut ? A.height / sentScale(a, A).y - aFoot.rise : null;
  sentJoin(el, a, b);
  const M = a.getBoundingClientRect(), s = sentScale(a, M);
  const rows = sentRows(a);
  const aTo = rows[0].getBoundingClientRect();
  const joint = rows[count] || null;
  const bTo = joint ? joint.getBoundingClientRect() : null;
  const jointPad = joint ? parseFloat(getComputedStyle(joint).paddingTop) || 0 : 0;
  const cut = a.querySelector(".answclip").getBoundingClientRect();
  const seatTo = el.sentwrap.getBoundingClientRect();
  const mCopy = sentSnapshot(a, true);
  // the joined bubble's own px
  const x = v => (v - M.left) / s.x, y = v => (v - M.top) / s.y;
  const W = M.width / s.x, H = M.height / s.y, r = corner;
  const U0 = { left:x(A.left), top:y(A.top), right:x(A.right), bottom:y(A.bottom) };
  const L0 = { left:x(B.left), top:y(B.top), right:x(B.right), bottom:y(B.bottom) };
  // the later words' first line in the joined bubble, and whether the cut hides it
  const textTo = bTo ? y(bTo.top) + jointPad : H;
  const hidden = !bTo || bTo.top + jointPad * s.y >= cut.bottom - 1;
  // the joined bubble is laid out up from the later one's foot, so the later
  // bubble stands where it is: its box ends where it starts, flowed out to the
  // joined bubble's width. the earlier one falls until its head is the joined
  // bubble's head, its foot sunk into the later one by a corner each way past
  // that one's own head, so the joint is gone once it has landed
  const L1 = { left:0, top:Math.max(0, Math.min(L0.top, H - 2 * r)), right:W, bottom:H };
  const U1 = { left:0, top:0, right:W, bottom:Math.min(H, Math.max(U0.bottom - U0.top, L1.top + 2 * r)) };
  const aStart = { x:U0.left, y:U0.top };
  const aEnd = { x:x(aTo.left) - (aFrom.left - A.left) / s.x, y:y(aTo.top) - (aFrom.top - A.top) / s.y };
  // words the cut will hide stay where they stood and fade as the earlier
  // bubble sinks over them, rather than travelling to a place under the cut
  const bStart = { x:L0.left, y:L0.top };
  const bEnd = bTo && !hidden ? { x:x(bTo.left) - (bFrom.left - B.left) / s.x, y:textTo - (bFrom.top - B.top) / s.y } : bStart;
  // the layer
  const layer = document.createElement("div");
  layer.className = "sentgoo";
  layer.setAttribute("aria-hidden", "true");
  layer.style.width = W + "px";
  layer.style.height = H + "px";
  layer.style.visibility = "visible";
  const ext = { left:Math.min(U0.left, L0.left, 0) - 4, top:Math.min(U0.top, 0) - 4,
    right:Math.max(U0.right, L0.right, W) + 4, bottom:Math.max(L0.bottom, H) + 4 };
  const face = document.createElement("div");
  face.className = "sentgoo-face";
  Object.assign(face.style, { left:ext.left + "px", top:ext.top + "px", width:(ext.right - ext.left) + "px",
    height:(ext.bottom - ext.top) + "px", background:fill });
  const holder = (copy, clear) => {
    const wrap = document.createElement("div");
    wrap.className = "sentgoo-words";
    if (clear) copy.style.background = "transparent";
    wrap.appendChild(copy);
    return wrap;
  };
  const aWords = holder(aCopy, true), bWords = holder(bCopy, true), joined = holder(mCopy, false);
  joined.style.opacity = "0";
  // the joined bubble's cut, fuzz and arrow, standing still under the words. an
  // earlier bubble that is cut over a later one that is not brings the arrow down
  const carried = aCut !== null && !bFoot.cut;
  const foot = sentMergeFoot(a, ext, bFoot, carried);
  const aClip = foot && aCut !== null && !carried ? aCopy.querySelector(".answclip") : null;
  if (foot){
    foot.quiet(bCopy);
    if (!carried) foot.hold(aWords);
    foot.hold(bWords);
    layer.append(face, ...foot.nodes);
    if (carried) layer.appendChild(aWords);
  } else layer.append(face, aWords, bWords);
  let mark = null;
  if (word){
    mark = document.createElement("div");
    mark.className = comes ? "sentgoo-mark markin" : "sentgoo-mark";
    mark.textContent = word;
    layer.appendChild(mark);
  }
  layer.appendChild(joined);
  // the seat's ground over the room above, which the seat no longer covers
  const rise = (seatFrom.top - seatTo.top) / s.y;
  const floor = document.createElement("div");
  floor.className = "sentgoo-ground";
  floor.style.background = ground;
  run.seatPosition = el.sentwrap.style.position;
  if (getComputedStyle(el.sentwrap).position === "static") el.sentwrap.style.position = "relative";
  el.sentwrap.prepend(floor);
  run.visibility = a.style.visibility;
  a.style.visibility = "hidden";
  a.classList.add("coalesce");
  a.appendChild(layer);
  Object.assign(run, { layer, floor });
  const spec = { U0, L0, U1, L1, r };
  const mix = (p, q, f) => p + (q - p) * f;
  const put = t => {
    const { U, L, k, bow, ey, ew, sunk } = sentMergeShape(spec, t);
    face.style.clipPath = 'path("' + sentGooPath(U, L, r, k, bow, ext) + '")';
    const ay = mix(aStart.y, aEnd.y, ey);
    aWords.style.transform = "translate(" + mix(aStart.x, aEnd.x, ew) + "px," + ay + "px)";
    // the later words keep their line until the earlier bubble lands on them
    bWords.style.transform = "translate(" + mix(bStart.x, bEnd.x, ew) + "px," + mix(bStart.y, bEnd.y, sunk) + "px)";
    // later words the joined bubble's cut hides go as the earlier foot sinks over
    // them, and are not drawn under it, where its arrow passes
    if (hidden){
      bWords.style.opacity = String(1 - sunk);
      bWords.style.clipPath = "inset(" + Math.max(0, U.bottom - bStart.y) + "px 0 0 0)";
    }
    if (foot){
      foot.place(L, sunk);
      if (aClip) foot.under(aClip, ay + aCut);
    }
    if (mark) mark.style.top = L.bottom + "px";
    joined.style.opacity = String(sentSmooth((t - MERGE_TRAVEL) / (1 - MERGE_TRAVEL)));
    const left = Math.min(0, rise * (1 - ey));
    floor.style.top = left + "px";
    floor.style.height = -left + "px";
    // and the answer's band with it (sentBand), told whenever it has come down a half pixel
    const held = -left * s.y;
    if (Math.abs(held - (run.held || 0)) >= .5 || (!held && run.held)){
      run.held = held;
      if (el.sentRoom) el.sentRoom();
    }
  };
  // the bubbles the merge moves glide down with the fall, on its own curve
  for (const { node, rect } of around){
    if (!sentMotionVisible(node) || typeof node.animate !== "function") continue;
    const after = node.getBoundingClientRect(), scale = sentScale(node, after);
    const dx = (rect.left - after.left) / scale.x, dy = (rect.top - after.top) / scale.y;
    if (Math.abs(dx) <= .5 && Math.abs(dy) <= .5) continue;
    const transform = getComputedStyle(node).transform || "none";
    run.shifts.push(node.animate(
      [{ transform:"translate(" + dx + "px," + dy + "px) " + (transform === "none" ? "" : transform) }, { transform }],
      { duration:MERGE_MS * MERGE_TRAVEL, easing:"cubic-bezier(" + FALL_EASE.join(",") + ")" }));
  }
  put(0);   // the two bubbles as they stood, before any frame
  const t0 = performance.now();
  const step = now => {
    run.raf = 0;
    if (el.sentMerge !== run) return;
    if (!a.isConnected || !sentMotionVisible(el.sentwrap) || stillMotion()){ sentMergeLand(el); sentCoalesce(el); return; }
    const t = Math.max(0, Math.min(1, (now - t0) / MERGE_MS));
    put(t);
    // the joined bubble takes over on the frame after the last one is drawn
    run.raf = requestAnimationFrame(t < 1 ? step : () => { sentMergeLand(el); sentCoalesce(el); });
  };
  run.raf = requestAnimationFrame(step);
}
// a bubble's foot as it stands, read before a merge takes it: whether it is
// cut, and how far its cut stands over its foot, in its own px
function sentFootOf(panel){
  const R = panel.getBoundingClientRect(), s = sentScale(panel, R);
  const clip = panel.querySelector(".answclip").getBoundingClientRect();
  return { cut:panel.classList.contains("more") && !panel.classList.contains("open"), rise:(R.bottom - clip.bottom) / s.y };
}
// the joined bubble's foot through a merge, when the joined bubble is cut: the
// line its words go under (its cut), the fuzz over that line and the arrow under
// it, drawn once in the merge's layer where the joined bubble has them, so they
// stand still through the merge rather than ride the copies of the words. the
// copies were drawn whole and each with its own cut, so the later words, which
// travel down to their place in the joined bubble, took their fuzz and their
// arrow a line under the joined bubble's foot, and words a cut hides stood on
// its arrow until the joined copy came up. the copies are drawn in a window
// cut at that line (hold), so no word is drawn over the arrow or under the
// bubble, and the copy of the bubble at the foot gives up its own fuzz and
// arrow (quiet). from is the bubble at the foot as it stood (sentFootOf): a cut
// one's foot is the joined one's already, and stays as it is; one that was not
// cut takes the joined foot as p goes from 0 to 1, the line coming up from its
// words' foot as the fuzz and the arrow come in. a copy with a cut of its own
// gives up its fuzz as its cut comes down into the joined one's (under), so
// the two are never drawn over each other. carried is a foot brought down by
// the bubble on top, cut over a bubble at the foot that was not: its own arrow
// is the one that lands at the joined foot, so the arrow here stays out of
// sight and that copy is drawn over the fuzz, whole, with its own cut. ext is
// the layer's reach, all in the joined bubble's own px. null when the joined
// bubble is not cut
function sentMergeFoot(a, ext, from, carried){
  if (!a.classList.contains("more") || a.classList.contains("open")) return null;
  const clip = a.querySelector(".answclip");
  const M = a.getBoundingClientRect(), s = sentScale(a, M);
  const rise = (M.bottom - clip.getBoundingClientRect().bottom) / s.y;
  const fade = parseFloat(getComputedStyle(clip, "::after").height) || 0;
  const win = document.createElement("div");
  win.className = "sentgoo-cut";
  Object.assign(win.style, { left:ext.left + "px", top:ext.top + "px", width:(ext.right - ext.left) + "px",
    height:(ext.bottom - ext.top) + "px" });
  const fuzz = document.createElement("div");
  fuzz.className = "sentgoo-fuzz";
  const strip = a.querySelector(".answfoot").cloneNode(true);
  // the arrow's own head under the strip's head: it comes in only as the line
  // the words go under clears it, so no word is drawn over it on its way in
  const chev = a.querySelector(".answchev");
  const head = (rise - (chev ? chev.getBoundingClientRect().height / s.y : 0)) / 2;
  const cleared = from.cut || rise <= from.rise ? 0 : Math.max(0, Math.min(1, (rise - head - from.rise) / (rise - from.rise)));
  let line = 0;
  return {
    nodes:[win, fuzz, strip],
    hold(holder){
      Object.assign(holder.style, { left:-ext.left + "px", top:-ext.top + "px" });
      win.appendChild(holder);
    },
    quiet(copy){
      const own = copy.querySelector(".answfoot"), cut = copy.querySelector(".answclip");
      if (own) own.style.visibility = "hidden";
      if (cut) cut.style.setProperty("--answ-shade", "0");
    },
    // L is the box at the foot of the merge at this frame
    place(L, p){
      const k = from.cut ? 1 : Math.max(0, Math.min(1, p));
      line = L.bottom - (from.rise + (rise - from.rise) * k);
      win.style.clipPath = "inset(0 0 " + Math.max(0, ext.bottom - line) + "px 0)";
      const across = { left:L.left + "px", width:(L.right - L.left) + "px" };
      Object.assign(fuzz.style, across, { top:(line - fade) + "px", opacity:String(k) });
      const shown = carried ? 0 : k >= 1 ? 1 : Math.max(0, (k - cleared) / (1 - cleared));
      Object.assign(strip.style, across, { top:(L.bottom - rise) + "px", opacity:String(shown) });
    },
    // a copy's own cut (its .answclip) standing at y this frame
    under(cut, y){
      const into = fade > 0 ? Math.max(0, Math.min(1, (y - (line - fade)) / fade)) : 1;
      cut.style.setProperty("--answ-shade", String(1 - into));
    }
  };
}
// the merge has landed, or is cut short: the layer and the ground go, and the
// joined bubble stands where they were drawn, with the word its record has now
function sentMergeLand(el){
  const run = el.sentMerge;
  if (!run || run.stage !== "merge") return;
  el.sentMerge = null;
  for (const timer of run.timers) clearTimeout(timer);
  if (run.raf) cancelAnimationFrame(run.raf);
  for (const shift of run.shifts) shift.cancel();
  if (run.layer) run.layer.remove();
  if (run.floor) run.floor.remove();
  if (run.seatPosition !== undefined) el.sentwrap.style.position = run.seatPosition;
  const panel = run.a;
  panel.style.visibility = run.visibility || "";
  panel.classList.remove("coalesce");
  setMark(panel, panel.dataset.tag || "", true);
  if (el.sentRoom && panel.isConnected) el.sentRoom();
}

// ---- a column falling together -----------------------------------------------------------
// three or more bubbles side by side standing in one place do not join two at
// a time (by design): once the word under each has gone they all let go
// at the same moment and fall the way stacked blocks dropped together fall.
// each falls from rest on the same steady pull (COLUMN_PULL), so while they all
// fall they keep the room between them; the bubble at the foot stands where it
// is, as the later bubble of a pair does, and the one just above it lands on it
// first; each one above lands on the one below a moment later, the moments
// coming closer as the ones higher up have gathered more speed, so the column
// settles from the foot up. each lands with its head at the joined bubble's
// head and stops there, as a dropped block stops, and its joint with what it
// landed on settles over COLUMN_SETTLE_MS, as a pair's joint does over the
// last fifth of its merge. the outline is each neighbouring pair's own
// (sentGooPath), on a grey face of its own, the faces together their union.
// the words ride on copies of the bubbles. the top bubble's go to the joined
// bubble's head. those of a bubble in the middle land there with it and are
// gone from there before the one above lands: to their own place in the
// joined bubble, or, where its cut hides them, faded out from the moment their
// bubble touches what it lands on, so no two messages ever stand at the joined
// head together. the foot's go as a pair's later words do, as the one over
// it sinks onto them (in a column its words are always under the cut). the joined
// bubble's copy comes up once the top one has landed. two bubbles keep the
// pair's fall (sentMerge)
const COLUMN_PULL = 1.25e-3;      // px per ms, per ms, in the joined bubble's own px
// a column so tall its top would take longer than this falls on a harder pull instead
const COLUMN_LONGEST_MS = 900;
const COLUMN_SETTLE_MS = 200;
// the bubbles from the i-th down that stand where it stands
function sentColumnOf(panels, i){
  const stands = sentStands(panels[i].sentMsgs);
  let j = i;
  while (j + 1 < panels.length && sentStands(panels[j + 1].sentMsgs) === stands) j++;
  return panels.slice(i, j + 1);
}
// a move whose run has more bubbles standing with it than when it began, three
// or more and none busy, starts again as a column, so the newcomers' words go
// first too. answers whether it did
function sentColumnGrown(el, run){
  const panels = sentPanels(el), at = panels.indexOf(run.a);
  if (at < 0) return false;
  const column = sentColumnOf(panels, at);
  if (column.length <= run.panels.length || column.length < 3 ||
      column.some(one => sentBusy(one) || !sentMotionVisible(one))) return false;
  sentMergeStop(el);
  sentColumnMove(el, column);
  return true;
}
// the column's words go first, all at once, as a pair's do (sentMove)
function sentColumnMove(el, panels){
  const a = panels[0], b = panels[panels.length - 1];
  const run = el.sentMerge = { a, b, panels, stage:"move", timers:[], shifts:[] };
  for (const one of panels) one.markHeld = true;
  a.classList.add("coalesce");
  const msgs = panels.flatMap(one => one.sentMsgs);
  const tag = sentTagOf(msgs);
  const faded = msgs.every(sentUndelivered);
  for (const one of panels) one.classList.toggle("undelivered", faded);
  const later = (ms, fn) => run.timers.push(setTimeout(() => { if (el.sentMerge === run) fn(); }, ms));
  const going = panels.filter(one => one.dataset.mark && (one !== b || one.dataset.mark !== tag));
  for (const one of going){
    one.classList.remove("markin");
    one.classList.add("markout", "markmove");
  }
  // a bubble taking its saved words as the words go (sentReword) is let
  // finish first, as in sentMove
  const fall = () => {
    if (panels.some(one => one.sentReword && one.isConnected)){ later(2 * SENT_FRAME_MS, fall); return; }
    const now = sentPanels(el), at = now.indexOf(a), stands = sentStands(a.sentMsgs);
    if (at < 0 || panels.some((one, i) => now[at + i] !== one || sentStands(one.sentMsgs) !== stands || sentBusy(one))){
      sentMoveBack(el);
      return;
    }
    if (stillMotion() || !panels.every(sentMotionVisible)){
      sentMergeStop(el);
      for (const one of panels.slice(1)) sentJoin(el, a, one);
      if (el.sentRoom) el.sentRoom();
      sentCoalesce(el);
      return;
    }
    if (sentColumnGrown(el, run)) return;
    if (panels.length === 2) sentMerge(el, run); else sentColumnMerge(el, run);
  };
  later(MERGE_OUT_MS, () => {
    for (const one of going){
      one.classList.remove("markout", "markmove");
      showMark(one, "", false);
    }
    fall();
  });
}
// the column's fall, drawn as a pair's merge is drawn (sentMerge): the joined
// bubble laid out at once where it will stand, and hidden, with a layer in it
// carrying the faces, the words, the word under them, the joined bubble's copy
// and the seat's ground
function sentColumnMerge(el, run){
  const { a, panels } = run;
  run.stage = "merge";
  const n = panels.length, foot = panels[n - 1];
  const starts = panels.map(one => one.getBoundingClientRect());
  const froms = panels.map(one => sentRows(one)[0].getBoundingClientRect());
  const look = getComputedStyle(a);
  const fill = look.backgroundColor;
  const ground = look.getPropertyValue("--card").trim() || "#fff";
  const r = parseFloat(look.borderTopLeftRadius) || 0;
  const word = sentTagOf(panels.flatMap(one => one.sentMsgs));
  const comes = !!word && foot.dataset.mark !== word;
  const seatFrom = el.sentwrap.getBoundingClientRect();
  const around = sentPanels(el).filter(one => !panels.includes(one))
    .filter(node => sentMotionVisible(node)).map(node => ({ node, rect:node.getBoundingClientRect() }));
  const copies = panels.map(one => sentSnapshot(one, true));
  // the foot bubble's foot, and each bubble's cut under its head if it is cut
  const feet = panels.map(sentFootOf);
  const cuts = panels.map((one, i) => feet[i].cut ? starts[i].height / sentScale(one, starts[i]).y - feet[i].rise : null);
  // each bubble's first message among the joined bubble's rows
  const firsts = [];
  panels.reduce((count, one) => { firsts.push(count); return count + one.sentMsgs.length; }, 0);
  for (const one of panels.slice(1)) sentJoin(el, a, one);
  const M = a.getBoundingClientRect(), s = sentScale(a, M);
  const rows = sentRows(a);
  const cut = a.querySelector(".answclip").getBoundingClientRect();
  const seatTo = el.sentwrap.getBoundingClientRect();
  const mCopy = sentSnapshot(a, true);
  // the joined bubble's own px
  const x = v => (v - M.left) / s.x, y = v => (v - M.top) / s.y;
  const W = M.width / s.x, H = M.height / s.y;
  const B0 = starts.map(R => ({ left:x(R.left), top:y(R.top), right:x(R.right), bottom:y(R.bottom) }));
  const head = rows[0].getBoundingClientRect();
  // where each bubble's words stand once it has landed at the joined head, and
  // their own place in the joined bubble, or null where its cut hides them
  const offset = i => ({ x:(froms[i].left - starts[i].left) / s.x, y:(froms[i].top - starts[i].top) / s.y });
  const landed = panels.map((one, i) => ({ x:x(head.left) - offset(i).x, y:y(head.top) - offset(i).y }));
  const homes = panels.map((one, i) => {
    if (!i) return landed[0];
    const row = rows[firsts[i]];
    if (!row) return null;
    const R = row.getBoundingClientRect(), pad = parseFloat(getComputedStyle(row).paddingTop) || 0;
    if (R.top + pad * s.y >= cut.bottom - 1) return null;
    return { x:x(R.left) - offset(i).x, y:y(R.top) + pad - offset(i).y };
  });
  const plan = sentColumnPlan(B0, W, H, r);
  const { falls, last, end } = plan;
  // the layer
  const layer = document.createElement("div");
  layer.className = "sentgoo";
  layer.setAttribute("aria-hidden", "true");
  layer.style.width = W + "px";
  layer.style.height = H + "px";
  layer.style.visibility = "visible";
  const ext = { left:Math.min(0, ...B0.map(b => b.left)) - 4, top:Math.min(0, ...B0.map(b => b.top)) - 4,
    right:Math.max(W, ...B0.map(b => b.right)) + 4, bottom:Math.max(H, ...B0.map(b => b.bottom)) + 4 };
  const faces = falls.map(() => {
    const face = document.createElement("div");
    face.className = "sentgoo-face";
    Object.assign(face.style, { left:ext.left + "px", top:ext.top + "px", width:(ext.right - ext.left) + "px",
      height:(ext.bottom - ext.top) + "px", background:fill });
    return face;
  });
  const holder = (copy, clear) => {
    const wrap = document.createElement("div");
    wrap.className = "sentgoo-words";
    if (clear) copy.style.background = "transparent";
    wrap.appendChild(copy);
    return wrap;
  };
  const words = copies.map(copy => holder(copy, true)), joined = holder(mCopy, false);
  joined.style.opacity = "0";
  // the joined bubble's cut, fuzz and arrow, standing still under the words, as a
  // pair's do. a top bubble that is cut over a foot that is not brings the arrow down
  const carried = cuts[0] !== null && !feet[n - 1].cut;
  const still = sentMergeFoot(a, ext, feet[n - 1], carried);
  const clips = copies.map((copy, i) => still && i < n - 1 && cuts[i] !== null && !(carried && !i) ?
    copy.querySelector(".answclip") : null);
  if (still){
    still.quiet(copies[n - 1]);
    words.forEach((one, i) => { if (!(carried && !i)) still.hold(one); });
    layer.append(...faces, ...still.nodes);
    if (carried) layer.appendChild(words[0]);
  } else layer.append(...faces, ...words);
  let mark = null;
  if (word){
    mark = document.createElement("div");
    mark.className = comes ? "sentgoo-mark markin" : "sentgoo-mark";
    mark.textContent = word;
    layer.appendChild(mark);
  }
  layer.appendChild(joined);
  // the seat's ground over the room above, which the seat no longer covers
  const rise = (seatFrom.top - seatTo.top) / s.y;
  const floor = document.createElement("div");
  floor.className = "sentgoo-ground";
  floor.style.background = ground;
  run.seatPosition = el.sentwrap.style.position;
  if (getComputedStyle(el.sentwrap).position === "static") el.sentwrap.style.position = "relative";
  el.sentwrap.prepend(floor);
  run.visibility = a.style.visibility;
  a.style.visibility = "hidden";
  a.classList.add("coalesce");
  a.appendChild(layer);
  Object.assign(run, { layer, floor, end });
  const mix = (p, q, f) => p + (q - p) * f;
  const put = ms => {
    const state = sentColumnShape(plan, ms);
    state.boxes.forEach((box, i) => {
      if (i < n - 1) faces[i].style.clipPath = 'path("' +
        sentGooPath(box, state.boxes[i + 1], r, state.joints[i].k, state.joints[i].bow, ext) + '")';
    });
    if (still) still.place(state.boxes[n - 1], state.joints[n - 2].sunk);
    words.forEach((holderOf, i) => {
      const start = B0[i], home = homes[i];
      // sunk onto it by the one above, and its share of its own fall
      const over = i ? state.joints[i - 1].sunk : 0;
      let at, strength = 1;
      if (i === n - 1){
        const to = home || { x:start.left, y:start.top };
        at = { x:mix(start.left, to.x, state.ewFoot), y:mix(start.top, to.y, over) };
        // words the joined cut hides are not drawn under the one sinking over them
        if (!home){
          strength = 1 - over;
          holderOf.style.clipPath = "inset(" + Math.max(0, state.boxes[n - 2].bottom - at.y) + "px 0 0 0)";
        }
      } else {
        const fall = state.joints[i];
        const down = { x:mix(start.left, landed[i].x, fall.ew), y:mix(start.top, landed[i].y, fall.share) };
        at = down;
        if (i){
          // a middle bubble's words leave the joined head before the one above lands
          // there: to their own place in the joined bubble from their own landing,
          // or, where its cut hides them, gone from their own touch
          const mine = falls[i], above = falls[i - 1];
          const clear = from => sentSmooth((ms - from) / Math.max(1, above.lands - from));
          if (home){
            const go = clear(mine.lands);
            at = { x:mix(down.x, home.x, go), y:mix(down.y, home.y, go) };
          } else strength = 1 - clear(mine.touch);
        }
      }
      holderOf.style.transform = "translate(" + at.x + "px," + at.y + "px)";
      if (strength < 1 || holderOf.style.opacity) holderOf.style.opacity = String(strength);
      if (clips[i]) still.under(clips[i], at.y + cuts[i]);
    });
    if (mark) mark.style.top = state.boxes[n - 1].bottom + "px";
    joined.style.opacity = String(sentSmooth((ms - last) / COLUMN_SETTLE_MS));
    const left = Math.min(0, rise * (1 - state.joints[0].share));
    floor.style.top = left + "px";
    floor.style.height = -left + "px";
    const held = -left * s.y;
    if (Math.abs(held - (run.held || 0)) >= .5 || (!held && run.held)){
      run.held = held;
      if (el.sentRoom) el.sentRoom();
    }
  };
  // the bubbles above the column come down with its top one, on the same pull
  for (const { node, rect } of around){
    if (!sentMotionVisible(node) || typeof node.animate !== "function") continue;
    const now = node.getBoundingClientRect(), scale = sentScale(node, now);
    const dx = (rect.left - now.left) / scale.x, dy = (rect.top - now.top) / scale.y;
    if (Math.abs(dx) <= .5 && Math.abs(dy) <= .5) continue;
    const transform = getComputedStyle(node).transform || "none";
    run.shifts.push(node.animate(
      [{ transform:"translate(" + dx + "px," + dy + "px) " + (transform === "none" ? "" : transform) }, { transform }],
      { duration:falls[0].lands, easing:"cubic-bezier(" + COLUMN_EASE.join(",") + ")" }));
  }
  put(0);   // the bubbles as they stood, before any frame
  const t0 = performance.now();
  const step = now => {
    run.raf = 0;
    if (el.sentMerge !== run) return;
    if (!a.isConnected || !sentMotionVisible(el.sentwrap) || stillMotion()){ sentMergeLand(el); sentCoalesce(el); return; }
    const ms = Math.max(0, Math.min(end, now - t0));
    put(ms);
    // the joined bubble takes over on the frame after the last one is drawn
    run.raf = requestAnimationFrame(ms < end ? step : () => { sentMergeLand(el); sentCoalesce(el); });
  };
  run.raf = requestAnimationFrame(step);
}
// a fall from rest on a steady pull, as a css curve: the distance is the square
// of the time, exactly
const COLUMN_EASE = [1 / 3, 0, 2 / 3, 1 / 3];
// the column's fall worked out once, from where its bubbles stand (B0, top to
// foot, in the joined bubble's own px) and the joined bubble's width, height
// and corner. the foot stands, flowed out to the joined width; each bubble
// over it falls from rest until its head is the joined head, the one landing
// on the foot sunk into it by a corner each way past the foot's head, as a
// pair's is. for each: its drop, the room under it, where its foot meets what
// it lands on (under: the foot's head, or the joined head the one under it
// has landed at), the box it ends as (U1), the moment it lands and the moment
// its foot touches. last is when the top one lands, end when it has settled
function sentColumnPlan(B0, W, H, r){
  const n = B0.length, L0 = B0[n - 1];
  const L1 = { left:0, top:Math.max(0, Math.min(L0.top, H - 2 * r)), right:W, bottom:H };
  const falls = B0.slice(0, -1).map((U0, i) => {
    const onFoot = i === n - 2, tall = U0.bottom - U0.top;
    return { U0, tall, drop:Math.max(0, -U0.top), gap:Math.max(0, B0[i + 1].top - U0.bottom),
      under:onFoot ? L0.top : 0,
      U1:{ left:0, top:0, right:W, bottom:Math.min(H, Math.max(tall, (onFoot ? L1.top : 0) + 2 * r)) } };
  });
  const longest = Math.max(1, ...falls.map(f => f.drop));
  const pull = Math.max(COLUMN_PULL, 2 * longest / (COLUMN_LONGEST_MS * COLUMN_LONGEST_MS));
  const after = d => Math.sqrt(2 * Math.max(0, d) / pull);   // ms to fall d from rest
  for (const f of falls){
    f.lands = after(f.drop);
    f.touch = Math.min(f.lands, after(f.under - f.tall - f.U0.top));
  }
  const last = Math.max(...falls.map(f => f.lands));
  return { falls, L0, L1, W, r, pull, last, end:last + COLUMN_SETTLE_MS };
}
// the column at ms into its fall. for each bubble over the foot: its box, how
// far it has fallen as a share of its drop (share), how far it has flowed out
// to the joined width (ew, whole by its landing), how far its foot has sunk
// into what it landed on (sunk: from the touch to the end of its settling),
// and its joint with what is
// under it, bulging as the room between them closes (bow) and reaching across
// as they meet (k), let go as it settles, as a pair's are (sentMergeShape).
// the foot flows out as the one landing on it falls and settles
function sentColumnShape({ falls, L0, L1, r, pull }, ms){
  const mix = (p, q, f) => p + (q - p) * f;
  const boxes = [], joints = [];
  for (const f of falls){
    const fallen = ms >= f.lands ? f.drop : Math.min(f.drop, .5 * pull * ms * ms);
    const sunk = sentSmooth((ms - f.touch) / (f.lands - f.touch + COLUMN_SETTLE_MS));
    // flowed out by its landing, so the top one's words stand in their joined place
    // before the joined bubble's copy comes up over them, as a pair's do
    const ew = sentSmooth(ms / Math.max(1, f.lands));
    const top = f.U0.top + fallen;
    boxes.push({ left:mix(f.U0.left, f.U1.left, ew), right:mix(f.U0.right, f.U1.right, ew), top,
      bottom:top + f.tall + (f.U1.bottom - f.U1.top - f.tall) * sunk });
    joints.push({ share:f.drop > 0 ? fallen / f.drop : 1, ew, sunk, settle:sentSmooth((ms - f.lands) / COLUMN_SETTLE_MS) });
  }
  const onFoot = falls[falls.length - 1], footSunk = joints[joints.length - 1].sunk;
  const ewFoot = sentSmooth(ms / (onFoot.lands + COLUMN_SETTLE_MS));
  boxes.push({ left:mix(L0.left, L1.left, ewFoot), right:mix(L0.right, L1.right, ewFoot),
    top:mix(L0.top, L1.top, footSunk), bottom:mix(L0.bottom, L1.bottom, footSunk) });
  falls.forEach((f, i) => {
    const room = Math.max(0, boxes[i + 1].top - (boxes[i].top + f.tall));
    const near = f.gap > 0 ? 1 - Math.min(1, room / f.gap) : 1;
    const bulge = Math.max(4, .3 * f.gap), reach = Math.max(1.5 * r, 1.65 * f.gap);
    joints[i].bow = bulge * sentSmooth(near / .8) * (1 - sentSmooth(joints[i].sunk / .55));
    joints[i].k = reach * sentSmooth((near - .45) / .5) * (1 - joints[i].settle);
  });
  return { boxes, joints, ewFoot };
}

// the two bubbles at one moment t (0 to 1) of their merge: the earlier box U
// falling from where it stood (U0) to the joined bubble's head (U1), the later
// box L standing where it stood (L0, which L1 keeps but for its width), how
// far the sides they share bulge toward each other (bow) and how far their
// union reaches across (k). the earlier box falls over the first MERGE_TRAVEL
// and the joint settles over the rest, so the joined bubble's copy comes up
// over words that have already landed. it falls at its own height until its
// foot reaches the later one's head, and from there its foot sinks into the
// later one (sunk, 0 at the touch and 1 on landing) while its head lands, so
// nothing over the later bubble's head ever stretches. the bulging and the
// reach follow how near the two faces have come rather than the clock, so
// whatever the distance they swell toward each other, touch in the middle of
// the side they share before the faces meet, and the neck widens from there;
// the bulge lets go as the foot sinks and the reach over the last half, and
// the joint settles into one rounded bubble. ey is the fall, ew across: the
// narrower bubble flowing out to the wider's width, and its words, a shorter
// message's moving left to the joined bubble's edge, which go at the gentler
// pace the person asked for:
// over the whole of the travel from a tenth in, 700ms, rather than 450ms from
// a fifth in, the fastest frame a little under two thirds as fast as it was
const MERGE_ACROSS_FROM = .1;
function sentMergeShape({ U0, L0, U1, L1, r }, t){
  const ey = FALL_CURVE(Math.min(1, t / MERGE_TRAVEL));
  const ew = sentSmooth((t - MERGE_ACROSS_FROM) / (MERGE_TRAVEL - MERGE_ACROSS_FROM));
  const mix = (p, q, f) => p + (q - p) * f;
  const across = (from, to) => ({ left:mix(from.left, to.left, ew), right:mix(from.right, to.right, ew) });
  const gap = Math.max(0, L0.top - U0.bottom);
  // the share of the fall at which the two faces would meet with no help
  const travel = (U1.top - U0.top) + (L0.top - L1.top);
  const meet = travel > 0 ? Math.min(1, gap / travel) : 0;
  const near = meet > 0 ? ey / meet : 1;
  const from = Math.min(meet, .9);
  const sunk = sentSmooth((ey - from) / (1 - from));
  const top = mix(U0.top, U1.top, ey), tall = U0.bottom - U0.top;
  const U = { ...across(U0, U1), top, bottom:top + tall + (U1.bottom - U1.top - tall) * sunk };
  const L = { ...across(L0, L1), top:mix(L0.top, L1.top, ey), bottom:mix(L0.bottom, L1.bottom, ey) };
  const bulge = Math.max(4, .3 * gap), reach = Math.max(1.5 * r, 1.65 * gap);
  const bow = bulge * sentSmooth(near / .8) * (1 - sentSmooth(sunk / .55));
  const k = reach * sentSmooth((near - .45) / .5) * (1 - sentSmooth((t - .4) / .45));
  return { U, L, k, bow, ey, ew, sunk };
}

// a css cubic-bezier as a function of its x, found by halving
function sentCurve([x1, y1, x2, y2]){
  const at = (p, q, t) => 3 * (1 - t) * (1 - t) * t * p + 3 * (1 - t) * t * t * q + t * t * t;
  return f => {
    if (f <= 0) return 0;
    if (f >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++){
      const t = (lo + hi) / 2;
      if (at(x1, x2, t) < f) lo = t; else hi = t;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}
function sentSmooth(p){
  const t = Math.max(0, Math.min(1, p));
  return t * t * (3 - 2 * t);
}
// how far a point stands outside a rounded box: below nothing, inside
function sentBoxDistance(x, y, b, r){
  const hx = (b.right - b.left) / 2, hy = (b.bottom - b.top) / 2;
  if (!(hx > 0 && hy > 0)) return Infinity;
  const c = Math.min(r, hx, hy);
  const qx = Math.abs(x - b.left - hx) - hx + c, qy = Math.abs(y - b.top - hy) - hy + c;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - c;
}
// where a row crosses one rounded box, or null
function sentBoxRow(b, r, y){
  if (y < b.top || y > b.bottom) return null;
  const c = Math.min(r, (b.right - b.left) / 2, (b.bottom - b.top) / 2);
  const d = y < b.top + c ? b.top + c - y : y > b.bottom - c ? y - b.bottom + c : 0;
  const inset = c - Math.sqrt(Math.max(0, c * c - d * d));
  return [b.left + inset, b.right - inset];
}
// one rounded box as path data, clockwise
function sentBoxPath(b, r, px, py){
  const w = b.right - b.left, h = b.bottom - b.top;
  if (!(w > 0 && h > 0)) return "";
  const c = Math.min(r, w / 2, h / 2), arc = "A" + c + " " + c + " 0 0 1 ";
  return "M" + px(b.left + c) + " " + py(b.top) + "H" + px(b.right - c) + arc + px(b.right) + " " + py(b.top + c) +
    "V" + py(b.bottom - c) + arc + px(b.right - c) + " " + py(b.bottom) + "H" + px(b.left + c) +
    arc + px(b.left) + " " + py(b.bottom - c) + "V" + py(b.top + c) + arc + px(b.left + c) + " " + py(b.top) + "Z";
}
// the two bubbles' outline at one moment of the merge, as path data in the
// face's own px (ext is the face's box): U the earlier, L the later, r their
// corner, k the reach of their smooth union and bow how far the sides they
// share bulge toward each other. with neither, it is the two boxes as they
// are. with them, the outline is found row by row, half a pixel apart, where
// the two can touch, and is the boxes' own above and below that band; the
// union is never let out past the two boxes' outer sides, so the joint
// fills in but never swells past the column's edge
function sentGooPath(U, L, r, k, bow, ext){
  const px = v => (v - ext.left).toFixed(2), py = v => (v - ext.top).toFixed(2);
  if (k < .01 && bow < .01) return sentBoxPath(U, r, px, py) + sentBoxPath(L, r, px, py);
  const right = Math.max(U.right, L.right), left = Math.min(U.left, L.left);
  const shared = Math.max(U.left, L.left), middle = (shared + right) / 2, span = Math.max(1, (right - shared) / 2);
  const uMid = (U.top + U.bottom) / 2, uHalf = Math.max(1, (U.bottom - U.top) / 2);
  const lMid = (L.top + L.bottom) / 2, lHalf = Math.max(1, (L.bottom - L.top) / 2);
  // the reach is the joint's alone: whole within three quarters of a corner of
  // the two faces, and gone a corner and three quarters away, so a narrower
  // bubble's far corners keep their own round while it flows out to the
  // wider's width
  // neither the reach nor the bulge comes into the rows of the outline's head
  // and foot corners, and both come in over a corner's length past them: on a
  // short bubble the joint's reach ran down to its foot, swelled the corner
  // there out past the foot row and the column's side, and the trace cut it
  // square there, and in a column two bubbles at the joined head bulged at it
  const faceTop = Math.min(U.bottom, L.top), faceFoot = Math.max(U.bottom, L.top);
  const top = Math.min(U.top, L.top), bottom = Math.max(U.bottom, L.bottom);
  const clear = fy => sentSmooth((Math.min(fy - top, bottom - fy) - r) / r);
  const reachAt = fy => k * (1 - sentSmooth((Math.max(0, faceTop - fy, fy - faceFoot) - .75 * r) / r)) * clear(fy);
  // nor does the reach come into the columns of the corners a bubble stands
  // out past the other's side with, which the side would cut square too: they
  // are kept whole as far as it stands out by a corner, and blend again as the
  // narrower one flows out
  const keep = [];
  const standsOut = (by, x) => { if (by > 0) keep.push([x, sentSmooth(by / r)]); };
  standsOut(Math.abs(L.left - U.left), left);
  standsOut(Math.abs(U.right - L.right), right - r);
  const kept = fx => keep.reduce((f, [x, s]) => f * (1 - s * (1 - sentSmooth(Math.max(x - fx, 0, fx - x - r) / r))), 1);
  const field = (fx, fy) => {
    const u = (fx - middle) / span, swell = u * u < 1 ? bow * (1 - u * u) * (1 - u * u) * clear(fy) : 0;
    const du = sentBoxDistance(fx, fy, U, r) - (swell ? swell * Math.max(0, Math.min(1, (fy - uMid) / uHalf)) : 0);
    const dl = sentBoxDistance(fx, fy, L, r) - (swell ? swell * Math.max(0, Math.min(1, (lMid - fy) / lHalf)) : 0);
    let d = Math.min(du, dl);
    const kk = reachAt(fy) * kept(fx);
    if (kk > 0){
      const h = Math.max(kk - Math.abs(du - dl), 0) / kk;
      d -= h * h * kk / 4;
    }
    return Math.max(d, fx - right, left - fx);
  };
  const near = r + k / 2 + bow + 2;
  const from = Math.min(U.bottom, L.top) - near, to = Math.max(U.bottom, L.top) + near;
  const loops = [];
  let loop = null;
  for (let fy = top + .01; ; fy = Math.min(fy + .5, bottom - .01)){
    let across = null;
    if (fy < from) across = sentBoxRow(U, r, fy);
    else if (fy > to) across = sentBoxRow(L, r, fy);
    else {
      let inside = null, low = Infinity;
      for (let i = 0; i <= 12; i++){
        const fx = i < 10 ? left + (right - left) * (i + .5) / 10 : i === 10 ? middle : i === 11 ? (U.left + U.right) / 2 : (L.left + L.right) / 2;
        const f = field(fx, fy);
        if (f < low){ low = f; inside = fx; }
      }
      if (low < 0){
        let out = left - 1, inn = inside;
        for (let i = 0; i < 16; i++){ const m = (out + inn) / 2; if (field(m, fy) < 0) inn = m; else out = m; }
        let inn2 = inside, out2 = right + 1;
        for (let i = 0; i < 16; i++){ const m = (inn2 + out2) / 2; if (field(m, fy) < 0) inn2 = m; else out2 = m; }
        across = [inn, inn2];
      }
    }
    if (across){
      if (!loop) loops.push(loop = []);
      loop.push([fy, across[0], across[1]]);
    } else loop = null;
    if (fy >= bottom - .01) break;
  }
  // each loop down its left side and back up its right, a straight side kept
  // to its two ends
  return loops.map(rows => {
    const points = rows.map(([fy, l]) => [l, fy]).concat(rows.slice().reverse().map(([fy, , rr]) => [rr, fy]));
    const kept = points.filter((p, i) => i === 0 || i === points.length - 1 ||
      !(Math.abs(points[i - 1][0] - p[0]) < 1e-3 && Math.abs(points[i + 1][0] - p[0]) < 1e-3));
    return "M" + kept.map(([fx, fy]) => px(fx) + " " + py(fy)).join("L") + "Z";
  }).join("");
}

// the band the answer is cut to at the sent bubbles' top edge: what the page
// measured, on every frame a bubble opens or is cut back on too. it used to be
// held at the lower of a run's two ends, so the answer's fade was not drawn
// again on every frame of the run; but then the fade stood under the seat for
// the whole of an opening and went up in one frame once the bubble stood open,
// the white over it growing upward all at once, and came down in one frame as
// a cut back set off (seen on a recording).
// following the bubble, the fade rides its top edge the whole way
// and nothing changes once it has stopped. band is what the page measured;
// what comes back is what it should write. while one bubble falls into the
// next the seat already stands at its joined height, and the band is held
// down by the room the falling bubble's head has still to come down (the
// seat's ground over it, run.held, in the page's px), so the fade comes down
// with the head rather than dropping the whole way on the fall's first frame
function sentBand(el, band){
  const run = el.sentMerge;
  if (run && run.stage === "merge" && run.held) band = Math.round(band + run.held);
  sentKeepScroll(el, band);
  return band;
}
// the answer stands still under the bubbles, whatever they do: it is a thing
// of its own, and nothing the bubbles do is a reason for it to move (the
// person's word). the band is also the
// depth of the run-out at the foot of the answer's scroll, so a band coming
// down, as two bubbles join or one is cut back, shortened the scroll, and a
// reader standing at the very end of the answer was pulled down with it in
// one frame. the room the band gives up is held under the answer instead, and
// let go of a frame later, once the new band stands, as far as the reader is
// not standing on it (holdSlack, trimSlack).
// a bubble the reader cuts back is the one exception. held, its room stood
// under a reader at the end of the answer for good: a tall blank gap between
// the answer's last line and the bubble, until the reader scrolled up off it
// (seen on a recording). so while a sent bubble is cut back
// (answCut, openAnswered) nothing is held: the band follows the bubble's top
// edge on every frame, the browser pulls the scroll back to the shortened end
// as it goes, and the answer comes down with the bubble, its last line resting
// where it rests with the bubble cut. a reader higher up the answer is not
// pulled, and sees nothing move
function sentKeepScroll(el, band){
  const view = el.replyview, was = el.sentBandWas;
  el.sentBandWas = band;
  if (!view || was == null || !(band < was)) return;
  if (sentPanels(el).some(panel => panel.answCut)) return;
  holdSlack(view, heldSlack(view) + was - band);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => trimSlack(view));
}

// ---- the board's refresh and the card's own motion ------------------------------------
// a panel's run and the glide of a page turn are the card's own motion, and the
// board's timed refresh, and a reading the board's live line rings for, wait
// them out. a refresh is a whole pass over every card on the page's one thread,
// and one landing inside a third of a second of motion costs that motion frames
// it never gets back. only those wait, and only until the motion is over; a
// refresh asked for by something the reader did goes at once.
// it is asked before every one of those readings, so it asks two queries of one
// selector each, which the browser answers in a quick pass over the page; one
// query of seven selectors matched each of them against every element on the
// page, 3.5 to 15 ms on a board of a thousand cards, all of it on the thread
// that draws
const CARD_MOTION = ".answered:is(.motion, .sentflight, .coalesce, .markin, .markout, .markgone)";
function cardsMoving(){
  return typeof document !== "undefined" && typeof document.querySelector === "function" &&
    !!(document.querySelector(CARD_MOTION) || document.querySelector(".turnsheet"));
}

// ---- a still copy, for the fade between projects ---------------------------------------
// both pages fade the project being left out over the one arriving, and the
// one being left is the same set of boxes the new one is drawn into, so what
// fades out is a copy of it taken just before the switch. a copy keeps the
// markup and none of what lives beside it, so the typed text and a drawing are
// carried over by hand, and the scroll is carried once the copy is on the
// page (settle). a framed page is left out, since a copy would load and run
// it a second time, and a player is told not to fetch or play anything. the
// copy takes no click, no key and no focus. noIds takes every id off it, for
// a copy that stands somewhere the page's own ids could find it.
// leave names elements inside it that are not drawn, which the copy leaves
// out with all they hold. the board passes its hidden cards: on a board of a
// thousand cards they are nearly every element of the stage, and copying them
// and reading each one's scroll was most of a switch's time. only the boxes on
// the way down to a left-out element are copied one level at a time; every
// other part is copied whole in one call, as before
function stillCopy(el, { noIds = false, leave = null } = {}){
  const out = new Set(leave || []), open = new Set();
  for (const n of out){
    const way = [];
    let p = n.parentNode;
    while (p && p !== el && !open.has(p)){ way.push(p); p = p.parentNode; }
    if (!p) continue;   // not inside el: nothing of it is in the copy anyway
    open.add(el);
    for (const w of way) open.add(w);
  }
  // live and dup are the copied elements and their copies, in the same order
  const live = [], dup = [], scrolls = [];
  const copyOf = node => {
    if (!open.has(node)){
      const b = node.cloneNode(true);
      if (node.nodeType === 1){
        live.push(node); dup.push(b);
        for (const x of node.querySelectorAll("*")) live.push(x);
        for (const x of b.querySelectorAll("*")) dup.push(x);
      }
      return b;
    }
    const b = node.cloneNode(false);
    live.push(node); dup.push(b);
    for (let c = node.firstChild; c; c = c.nextSibling) if (!out.has(c)) b.appendChild(copyOf(c));
    return b;
  };
  const copy = copyOf(el);
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  for (let i = 0; i < live.length; i++){
    const a = live[i], b = dup[i];
    if (a.scrollTop || a.scrollLeft) scrolls.push([b, a.scrollTop, a.scrollLeft]);
    if (noIds) b.removeAttribute("id");
    if (a.tagName === "TEXTAREA" || a.tagName === "INPUT"){ b.value = a.value; b.checked = a.checked; }
    else if (a.tagName === "CANVAS"){ try { b.getContext("2d").drawImage(a, 0, 0); } catch (err) {} }
    else if (a.tagName === "IFRAME"){
      const stub = document.createElement("div");
      stub.className = b.className;
      stub.style.cssText = b.style.cssText;
      b.replaceWith(stub);
    } else if (a.tagName === "VIDEO" || a.tagName === "AUDIO"){
      b.removeAttribute("autoplay");
      b.preload = "none";
      b.muted = true;
    }
  }
  return { copy, settle(){ for (const [n, top, left] of scrolls){ n.scrollTop = top; n.scrollLeft = left; } } };
}

// ---- the page turn -----------------------------------------------------------------------
// the answer to what stands in the sent panel lands on the card on show, and the
// card turns to a new page in one motion. what the reader was looking at, the
// answer they were on and the sent panel under it, glides up, eased on the
// card's gentle curve, and the new answer rides up with it, already in place
// under the sent messages: the sent panel is carried up to where the panel of
// answered messages stands at the head of a card, which is what it now is, since
// the board hands those same messages to the new answer, and the answer arrives
// under it as it goes. nothing is faded in after the glide; the answer is there
// the whole way up.
//
// the glide moves pictures and not the card. the page the reader was on is
// copied into a sheet laid over the card's column (the answer as it stood, at
// its scroll and with its fades, and the sent panel on its seat), the card under
// the sheet is drawn as the new page at once, and the new page is copied into
// the sheet too, under the old, one glide's length further down, so its panel
// stands exactly behind the old sent panel and its answer just under it. then
// only the sheet's content moves, on one transform, so no frame of the glide lays
// anything out or draws anything again. it goes up by exactly the distance from
// where the sent panel stood to where the new page's own panel stands, so when
// the sheet is taken away the new page under it is on the same pixels as its
// copy. the large card pictures its answer's scroller and the sent panel's
// seat; the small card, which keeps its panel, its answer and its sent panel as
// three pieces of one column, pictures the three.
//
// an answer to only the first messages leaves the bubbles sent after them at
// the card's foot, still waiting for the agent (turnStays). the seat stands on
// the row the reader types in, so they stand where they stood once the bubbles
// over them have gone. they are not pictured and the sheet stops at the head of
// the first of them, so on every frame of the glide they are the seat's own,
// as they stood, and nothing that glides is drawn over them: only the bubbles
// the answer was given rise, and the new answer comes up under them.
//
// a new answer turns the page the moment the page has it, whatever the reader
// is doing with the card: typing, scrolling, picking words out or reading an
// older page of its history, which the new answer takes the card back from.
// the row they type in is no part of the turn, so its words, its caret and its
// focus stay as they are and the typing goes on through the glide. a card that
// is not on show has nothing to turn and simply shows the new page, and so does
// a card whose reader asked for no motion. a new answer with no sent panel
// standing has nothing to glide and is printed in place instead (printReply).
// a progress note is not an answer and turns nothing.
//
// the one thing a new answer waits for is a merge of two waiting bubbles that
// is running as it lands: the turn would land the merge at once (turnSheet),
// and the bubbles would jump to where it ends. it waits for that merge alone,
// and the page draws its cards again on the frame the merge ends
const TURN_GLIDE_MS = 560;    // the sheet's --turn-glide
const PRINT_MS = 780;         // the sheet's print: the last blocks start at 400ms and take 380
const TURN_WAIT = "wait";
// the turns going on the page, and who waits for them to land: the rest of a
// reading that brought a new answer is held until the glide is over, so the
// ticket list and the cards around are not redrawn in the middle of it
let turnsOn = 0;
let turnWaiters = [];
function turnsGoing(){ return turnsOn > 0; }
function turnsLanded(){
  return turnsOn ? new Promise(done => { turnWaiters.push(done); }) : Promise.resolve();
}

function scrollCardTop(el){
  (el.replyview || el.reply).scrollTop = 0;
}
function cardLaidOut(el){
  return !!(el.replyview || el.reply).getBoundingClientRect().height;
}
// a new answer swapped in with no page turn opens at its head: now if the card is laid out, else when it is next shown
function headOnSwap(el, b){
  if (cardOnShow(el) && b.replyKind !== "agent") return;
  if (cardLaidOut(el)) scrollCardTop(el);
  else el.headDue = true;
}
// a card hidden with display:none is handed back the scroll it was left at when it is shown again
function openAtHead(el){
  if (!el.headDue || !cardLaidOut(el)) return;
  el.headDue = false;
  scrollCardTop(el);
}
// the typing hold: the board does not hand a card to an agent while the reader is
// still typing on it, and keeps the one clock for that itself (TYPING_HOLD in
// server.py). the page only says "a change on this card" each time the reader makes
// one in the card's row: words typed, pasted, cut or deleted, or the caret or the
// selection moved, by a key that moves it or by a press in the row while it already
// has the caret. the caret coming into the row, what the row holds, and the page's
// own writes to it (a send emptying it, a draft put back, the editor coming on) say
// nothing. a report is never waited for, and one that fails is let go
const CARET_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
function reportTyping(id){
  fetch("/typing?box=" + encodeURIComponent(id), { method: "POST" }).catch(() => {});
}
function watchTyping(ta, id){
  ta.addEventListener("input", e => { if (ComposeFormat.readerInput(e)) reportTyping(id); });
  // control with them is the board's own chords (another card, the answer, the
  // title), which move no caret
  ta.addEventListener("keydown", e => {
    if (e.isTrusted && CARET_KEYS.has(e.key) && !e.ctrlKey && ComposeFormat.focused(ta)) reportTyping(id);
  });
  // asked before the press lands, so the press that brings the caret in is focus
  ta.addEventListener("pointerdown", e => {
    if (e.isTrusted && ComposeFormat.focused(ta)) reportTyping(id);
  });
}

function stillMotion(){
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// the card on show: the one its page shows, whether chosen or only browsed to
// (a large card wears sel; the small cards show one and set the rest off), laid
// out, and not hidden under something the page lays over its whole board, the
// way the desktop's home page hides the stage
function cardOnShow(el){
  const view = el.replyview || el.reply;
  if (!view || el.box.classList.contains("off")) return false;
  if (el.replyview && !el.box.classList.contains("sel")) return false;
  if (!view.getBoundingClientRect().height) return false;
  return getComputedStyle(el.box).visibility !== "hidden";
}

// whether a new answer waits for the merge running as it lands. a merge that
// starts after that one has ended is not waited for: the turn takes it on
function turnWaits(el){
  const wait = el.turnWait;
  if (wait && wait.run === el.sentMerge) return true;
  el.turnWait = null;
  if (wait || !el.sentMerge) return false;
  const mine = el.turnWait = { run: el.sentMerge };
  const look = () => {
    if (el.turnWait !== mine) return;
    if (el.sentMerge === mine.run){ requestAnimationFrame(look); return; }
    if (turnAgain) turnAgain();
  };
  requestAnimationFrame(look);
  return true;
}

// called by the page's pass over a card whose answer has changed, before it
// draws anything of the new one. it answers TURN_WAIT while a merge runs, and
// the page then leaves the answer and both panels as they stand; a turn, which
// the page hands to turnGo once it has drawn the new page; or nothing, for the
// plain swap the card always had
function turnBegin(el, b){
  if (el.turning) turnEnd(el);   // a turn still going lands at once
  if (!b || b.replyKind !== "agent" || !cardOnShow(el)) return null;
  if (stillMotion()) return null;
  if (turnWaits(el)) return TURN_WAIT;
  const turn = { mode: "print" };
  if (el.sent && el.sentwrap && el.sentwrap.getBoundingClientRect().height) turnSheet(el, turn, b);
  // the new page opens at its head
  scrollCardTop(el);
  return turn;
}

// the pieces of a card's column a turn pictures: where the sheet goes, what the
// page the reader was on is made of, and what the new page is made of
function turnParts(el){
  if (el.replyview)
    return { region: el.replyview.parentElement, before: [el.replyview, el.sentwrap], after: [el.replyview] };
  return { region: el.box, before: [el.answwrap, el.reply, el.sentwrap], after: [el.answwrap, el.reply] };
}

// one still picture of one piece, laid in the sheet where the piece stands, shift
// further down. the answer's scroller keeps the depth its foot is cut to, and a
// picture never starts arriving or printing again
function turnPicture(el, node, turn, shift){
  const r = node.getBoundingClientRect();
  const copy = node.cloneNode(true);
  copy.style.position = "absolute";
  copy.style.top = (r.top + shift - turn.top) + "px";
  copy.style.left = (r.left - turn.left) + "px";
  copy.style.width = r.width + "px";
  copy.style.height = r.height + "px";
  copy.style.margin = "0";
  // with the white the Mac board leaves over a waiting message (waitAir), so
  // the picture's fade ends where the reader saw it end
  if (node === el.replyview)
    copy.style.setProperty("--boxband", (typeof boxBand === "function" ? boxBand(node, el.pendwrap) +
      (typeof waitAir === "function" ? waitAir(el) : 0) : 0) + "px");
  // the new page opens at its head: no leftover fade from where the reader had scrolled
  if (shift) copy.style.setProperty("--upband", "0px");
  for (const one of [copy, ...copy.querySelectorAll(".arrive, .printing, .markin, .markout")])
    one.classList.remove("arrive", "printing", "markin", "markout");
  return copy;
}

// the bubbles a new answer leaves standing at the card's foot: those holding
// only messages the board says it was not given (b.answered), matched by their
// words, each word once, from the oldest bubble down. an agent takes what was
// sent first, so they stand under the bubbles it answers. a batch the board
// could not state, a bubble holding both kinds, or one left over a bubble that
// rises, leaves none, and the whole seat rises as it always did
function turnStays(el, b){
  const batch = b && Array.isArray(b.answered) ? b.answered : null;
  if (!batch) return [];
  const given = new Map();
  for (const m of batch){ const text = answeredText(m); given.set(text, (given.get(text) || 0) + 1); }
  const stays = [];
  for (const panel of sentPanels(el)){
    const msgs = panel.sentMsgs || [];
    let taken = 0;
    for (const m of msgs){
      const text = answeredText(m), left = given.get(text) || 0;
      if (left){ given.set(text, left - 1); taken++; }
    }
    if (taken && taken < msgs.length) return [];
    if (!taken) stays.push(panel);
    else if (stays.length) return [];
  }
  return stays;
}

// the still picture of the page the reader was on, over the card's column: from
// the head of the card's body on a large card, where a fade in the white over
// the answer takes what leaves, and from the first piece down on a small one,
// to the foot of the sent panel's seat either way, or to the head of the first
// bubble the answer leaves standing there
function turnSheet(el, turn, b){
  const parts = turnParts(el);
  const stays = turnStays(el, b);
  // a sent bubble caught open, or part way through a run, is cut to its preview
  // where it stands, since what glides up is what stands at the head of the
  // new page, and a merge still going lands. a bubble left standing is left
  // as it is
  sentMergeStop(el);
  for (const sent of sentPanels(el)){
    if (stays.includes(sent)) continue;
    if (!sent.classList.contains("open") && !sent.classList.contains("motion")) continue;
    sent.answRun = (sent.answRun || 0) + 1;
    settleAnswered(sent);
    sent.querySelector(".answclip").scrollTop = 0;
    sent.classList.remove("open");
    fitAnswered(sent);
  }
  const at = parts.region.getBoundingClientRect(), sr = el.sentwrap.getBoundingClientRect();
  const shown = parts.before.filter(node => node && node.getBoundingClientRect().height);
  const top = el.replyview ? at.top : Math.min(...shown.map(node => node.getBoundingClientRect().top));
  const foot = stays.length ? stays[0].getBoundingClientRect().top : sr.bottom;
  Object.assign(turn, { mode: "glide", top, left: at.left, from: sr.top });
  const sheet = h("div", "turnsheet");
  sheet.setAttribute("aria-hidden", "true");
  sheet.style.top = (top - at.top) + "px";
  sheet.style.height = (foot - top) + "px";
  const page = h("div", "turnpage");
  const pictures = shown.map(node => [node, turnPicture(el, node, turn, 0)]);
  // the agent's sign rises in the seat's picture with the message over it, as it
  // stands: a picture carries no motion, so one part way through coming or going is
  // pictured at that point of it (signMove)
  const signAt = el.sentSign ? [...el.sentwrap.children].indexOf(el.sentSign) : -1;
  const seatCopy = pictures.find(([node]) => node === el.sentwrap)?.[1];
  if (signAt >= 0 && el.signRun && seatCopy)
    Object.assign((seatCopy.children[signAt]).style, { ...signRow(el.sentSign), clipPath:"inset(0px)" });
  // the seat's picture holds only the bubbles that rise, and its white ends at
  // the sheet's foot, so none of it is carried up over the answer coming in
  // under them. that answer stops where an answer at rest stops over the seat,
  // its own clear air above the head of the first bubble left standing, which
  // is the line its own fade lands on as it lands, or as much of that air as
  // the seat keeps empty there, so the first frame is the page as it stood
  // (the sheet's --turnair). the agent's sign stands under those bubbles, and is
  // left standing with them
  if (stays.length){
    const seat = seatCopy, copies = [...seat.children];
    [...el.sentwrap.children].forEach((node, i) => { if (stays.includes(node) || i === signAt) copies[i].remove(); });
    seat.style.height = (foot - sr.top) + "px";
    seat.style.overflow = "hidden";
    const clear = parseFloat(getComputedStyle(el.replyview || el.reply).marginBottom) || 0;
    const air = Math.min(clear, parseFloat(getComputedStyle(stays[0]).marginTop) || 0);
    if (air > 0) sheet.style.setProperty("--turnair", air + "px");
  }
  page.append(...pictures.map(([, copy]) => copy));
  sheet.appendChild(page);
  parts.region.appendChild(sheet);
  // each picture of a scroller stands at the scroll the reader left it at
  for (const [node, copy] of pictures) if (node.scrollTop) copy.scrollTop = node.scrollTop;
  Object.assign(turn, { sheet, page, region: parts.region, seat: seatCopy, stays: stays.length });
  el.turning = turn;
  turnsOn++;
  // a sheet never outlives its glide, whatever becomes of the pass that laid it
  turn.timer = setTimeout(() => { if (el.turning === turn) turnEnd(el); }, TURN_GLIDE_MS + 80);
}

// called once the page has drawn the new page under the sheet: the glide, which
// brings the new answer up with it, or the print alone where nothing glides
function turnGo(el, turn){
  if (!turn || turn === TURN_WAIT) return;
  if (turn.mode !== "glide"){ printReply(el); return; }
  // where the new page's own panel stands: the panel the sent messages have
  // just become. a new page with no panel at its head has nowhere to glide to,
  // and is shown and printed as it stands
  const dest = el.answ && el.answwrap ? el.answwrap.getBoundingClientRect().top : null;
  const lift = dest == null ? 0 : turn.from - dest;
  if (!(lift > 1)){ turnEnd(el); printReply(el); return; }
  // the new page, pictured a glide's length further down and under the picture
  // of the old one, so its panel waits behind the old sent panel and its answer
  // stands just under it, and all of it comes up on the one transform
  const fresh = turnParts(el).after.filter(node => node && node.getBoundingClientRect().height)
    .map(node => turnPicture(el, node, turn, lift));
  turn.page.prepend(...fresh);
  // the picture of the old messages ends where the new panel ends, so it never lies
  // over the reply's first lines: the pictured sign goes first, then the picture's
  // foot comes up to the panel's foot. the reply starts as far below its place as
  // the picture loses, so its first line is out of sight until the picture is clear
  const seat = turn.seat, panel = el.answwrap ? el.answwrap.getBoundingClientRect().height : 0;
  const was = seat ? parseFloat(seat.style.height) || 0 : 0, cut = Math.min(was, panel);
  const lower = seat && panel && cut < was ? was - cut + 2 : 0;
  void turn.page.offsetWidth;   // the sheet stands as the reader left it before it moves
  turn.page.classList.add("gliding");
  turn.page.style.transform = "translate3d(0, " + (-lift) + "px, 0)";
  if (seat && lower && typeof seat.animate === "function"){
    seat.style.overflow = "hidden";
    seat.querySelector(".sentsign")?.animate([{ opacity:1 }, { opacity:0 }],
      { duration:TURN_GLIDE_MS * .14, fill:"both" });
    seat.animate([{ height:was + "px" }, { height:cut + "px" }],
      { duration:TURN_GLIDE_MS * .2, delay:TURN_GLIDE_MS * .14, easing:TIK_EASE, fill:"both" });
    for (const one of fresh)
      one.animate([{ transform:"translate3d(0, " + lower + "px, 0)" }, { transform:"translate3d(0, 0, 0)" }],
        { duration:TURN_GLIDE_MS, easing:TIK_EASE, fill:"both" });
  }
  turnSignShut(el, turn);
  // the sent bubbles are on their way to being the panel over the answer, which
  // carries no word: their marks fade out on the way up, and a bubble still
  // faded takes its full grey and ink with it. the seat's picture also gives
  // way to the new page's panel behind it over the second half of the glide
  // (the sheet's turnhand), since the bubbles may share the messages out
  // differently from the one panel over the answer, so the swap when the sheet
  // goes is not one
  for (const rising of turn.page.querySelectorAll(".answered.sent")){
    fadeMark(rising);
    for (const one of [rising, ...rising.querySelectorAll(".undelivered")]) one.classList.remove("undelivered");
  }
  clearTimeout(turn.timer);
  const done = e => {
    if (e && (e.target !== turn.page || e.propertyName !== "transform")) return;
    turn.page.removeEventListener("transitionend", done);
    if (el.turning === turn) turnEnd(el);
  };
  turn.page.addEventListener("transitionend", done);
  turn.timer = setTimeout(done, TURN_GLIDE_MS + 80);
}

// the agent's sign the answer left standing under bubbles still waiting closes on the
// glide itself, with the sheet's foot following the bubble over it down, so the bubble
// moves once, in step with the glide, instead of standing raised and dropping after it.
// as it was, the sign closed when the glide had landed (turnEnd)
function turnSignShut(el, turn){
  const sign = el.sentSign, sheet = turn.sheet;
  if (!sign || !sheet || !turn.stays || !sentPanels(el).length) return;
  if (el.agentTyping || (!el.signAnswered && el.agentHolds)) return;   // it stays for words again
  const depth = signDepth(signRow(sign));
  if (!(depth > 0)) return;
  signMove(el, false, TURN_GLIDE_MS);
  if (!el.signRun || typeof sheet.animate !== "function") return;
  const region = parseFloat(sheet.style.height) || 0;
  sheet.animate([{ height:region + "px" }, { height:(region + depth) + "px" }],
    { duration:TURN_GLIDE_MS, easing:SENT_GLIDE_EASE, fill:"both" });
}

// the glide has landed, or is cut short by a newer answer: the pictures go, and
// the new page they were copied from stands where they stood
function turnEnd(el){
  const turn = el.turning;
  if (!turn) return;
  el.turning = null;
  clearTimeout(turn.timer);
  if (turn.sheet) turn.sheet.remove();
  if (turnsOn > 0 && --turnsOn === 0){
    const waiting = turnWaiters;
    turnWaiters = [];
    for (const done of waiting) done();
  }
  // the agent's sign, if the glide did not already close it (turnSignShut)
  if (el.sentSign) sentTypingDraw(el);
}

// the print, for a new answer that has nothing to glide with: its blocks come in
// one after another from the top, each a fade with a small rise (the sheet's
// cardprint), fifty milliseconds apart and all of them under way by the ninth.
// only strength and a transform are drawn, so the answer's layout is final from
// the first frame and nothing under it moves
function printReply(el){
  const reply = el && el.reply;
  if (!reply) return;
  if (stillMotion()) return;
  reply.classList.remove("printing");
  void reply.offsetWidth;   // a print still going starts again from its first block
  reply.classList.add("printing");
  clearTimeout(el.printTimer);
  el.printTimer = setTimeout(() => reply.classList.remove("printing"), PRINT_MS + 60);
}

// ---- sending, parking, naming ---------------------------------------------------------
// writing to a done, docked or parked card takes it back to doing: the done flag is
// read before the send and flipped after the message is in, so a flip that
// fails can never eat it
function boxDone(id){
  const b = lastState && lastState.boxes.find(x => x.id === id);
  return !!(b && b.done);
}

// ---- the moon: the tap is the state, the board is the witness -----------------
// A tap on the moon changes the card on screen at once and the board is told
// after, because the board's answer can be a second or more away while the card
// being tapped is the card being looked at. What stands on screen until the
// board answers is this page's own held tap, kept card by card the way the tab
// bar's record and the read marks are kept here: the newest tap wins, a reading
// asked for before the board answered that tap may not repaint the card, and an
// answer to a tap that has since been reversed changes nothing.
//
// Reversing is what the second tap is for, not an accident of it: a tap while
// the first request is still out flips the card back at once and the board is
// told the latest requested value. The chip is never disabled, every tap is
// drawn immediately, and pending taps keep the latest value to send next.
//
// One request per card at a time. A newer tap while one is out is drawn at once
// and sent the moment that one answers, because two requests for one card carry
// two absolute values and can land in the other order, and then the board would
// keep the value that was undone.
//
// That is not enough on its own, and this is the part worth stating plainly:
// GIVING UP ON AN ANSWER DOES NOT STOP THE REQUEST. A deadline here abandons
// the answer; the bytes are already travelling and the board will still act on
// them. So a snooze that timed out can arrive after the unsnooze that replaced
// it and overwrite it, and no amount of care on this side can prevent that.
// Every attempt therefore names this page's own command stream and its place in
// it, and the board refuses a place it has already passed. Ordering is the
// board's to enforce because only the board sees the arrivals.
//
// Nothing here says the board has it until the board has said so, and a 2xx
// alone is not the board saying so: an answer that cannot be read, an empty
// one, or one that never says it did the thing leaves this page not knowing,
// which is held as not knowing rather than called a success. A tap still
// travelling wears flagwait, a tap the board refused goes back to the board's
// word with the reason left on the card, and a tap nobody can confirm is held,
// plainly unconfirmed, until a reading settles it or the window ends it.
//
// And a tap is never quietly dropped for looking unnecessary. A tap whose value
// happens to match the last reading is still sent, because a reading is not a
// promise about what an older command still in transit will do when it lands.
// Until the board has answered the value on screen, the hold belongs to the tap
// and no reading may retire it.
const FLAG_KINDS = {
  dock: { kind: "dock", field: "docked", cls: "docked", word: "dock" },
  park: { kind: "park", field: "parked", cls: "parked", word: "snooze" },
  done: { kind: "done", field: "done", cls: "done", word: "done" },
};
const FLAG_DEADLINE_MS = 8000;   // the phone's own reading carries the same one
const FLAG_HOLD_MS = 20000;      // the longest an unanswered tap may stand on screen
const flagHolds = {};            // id + "/" + kind -> the tap this page is standing behind
let flagTaps = 0;                // every attempt is numbered: its place in this page's stream
let flagStream = "";             // this page load's own name for that stream

function flagKey(id, kind){ return id + "/" + kind; }
function flagSpec(kind){ return FLAG_KINDS[kind] || FLAG_KINDS.park; }
// what a note calls the tap it is about, which is the direction it asked for.
// Neither "tap" nor "click": one line serves the phone and the desktop
function flagWord(spec, want){
  return spec.kind === "park" ? (want ? "snooze" : "unsnooze") : want ? spec.word : "un" + spec.word;
}
// why the board says it kept what it had, in the words of the tap it is about
function flagStaleWord(spec, sent, why){
  const word = flagWord(spec, sent);
  if (why === "message") return spec.kind === "park"
    ? "snooze skipped: a new message arrived" : word + " skipped: a new message arrived";
  if (why === "superseded") return word + " skipped: a newer tap replaced it";
  return word + " skipped: the card changed";
}
function flagDeadline(){
  try { return AbortSignal.timeout(FLAG_DEADLINE_MS); } catch (err) { return undefined; }
}
// this page load's name for its own command stream, made on the first tap, so
// nothing in this file still runs on load. Letters and digits only, short, and
// this page load's alone: it names who is asking, never what is being asked
// for. A reload is a new stream, and a command left over from before a reload
// is therefore not ordered against the new page's commands
function flagStreamOf(){
  if (!flagStream) flagStream = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return flagStream;
}

// what the card is showing this moment: this page's held tap where there is
// one, the class the last reading painted otherwise. The tap is read from here
// rather than from the class alone, so two taps inside one request's time ask
// for two different things instead of the same thing twice
function flagShown(id, kind){
  const hold = flagHolds[flagKey(id, kind)];
  if (hold) return hold.want;
  const spec = flagSpec(kind);
  const el = els[id];
  if (el && el.box) return el.box.classList.contains(spec.cls);
  const b = lastState && lastState.boxes.find(x => x.id === id);
  return !!(b && b[spec.field]);
}

function toggleFlag(id, kind){ return setFlag(id, kind, !flagShown(id, kind)); }

// the section the person has put a card in, as the page shows it this moment: a tap
// still travelling counts, since flagShown reads it before the board has answered.
// done outranks deferred and deferred outranks docked, as cardSection has them. A send
// that waits for the last spoken words reads it at the press (late.place) and again
// when the words are in, to tell whether the card was moved meanwhile
function sectionShown(id){
  return flagShown(id, "done") ? "done" : flagShown(id, "park") ? "deferred" : flagShown(id, "dock") ? "docked" : "doing";
}

// A destination is named, unlike the moon's reversible tap. Read the held value
// so a second request during an unanswered one is judged against what the card
// already shows, then use the same ordered flag requests as a tap.
function setCardDestination(id, destination){
  if (destination === "docked"){
    if (!flagShown(id, "dock")) return setFlag(id, "dock", true);
  } else if (destination === "deferred"){
    if (!flagShown(id, "park")) return setFlag(id, "park", true);
  } else if (destination === "doing"){
    const docked = flagShown(id, "dock"), parked = flagShown(id, "park"), done = flagShown(id, "done");
    if (docked) setFlag(id, "dock", false);
    if (parked) setFlag(id, "park", false);
    if (done) return setFlag(id, "done", false);
  }
}

// the Doing list as both pages draw it, top to bottom, by card id
function doingOrder(state){ return state ? viewPoolFor(state, "todo").map(b => b.id) : []; }

// Capture the section before a move changes its flags or a close waits on HTTP.
function cardDeparture(state, id){
  const b = state?.boxes.find(x => x.id === id);
  const section = b ? cardSection(b) : "todo";
  return { section, order: state ? viewPoolFor(state, section).map(x => x.id) : [] };
}

// where the screen goes when a card leaves Doing: the card below it, else the
// one above it, else nothing. order is the list from before the card left; a
// card that was not in it gets the top card; the standing boxes are skipped
function doingNeighbour(id, order){
  const at = order.indexOf(id);
  const open = x => x !== id && !isStandingBox(x);
  if (at < 0) return order.find(open) ?? null;
  return order.slice(at + 1).find(open) ?? order.slice(0, at).reverse().find(open) ?? null;
}

// Keep the next/previous neighbour in the departed section first. When it is
// empty, walk the following sections in Doing, Docked, Deferred, Done order,
// wrapping only after Done. The moved card and standing boxes are never picked.
function selectNextCard(id, order, section = "todo"){
  if (selectedId !== id) return;
  const live = new Set(lastState ? viewPoolFor(lastState, section).map(b => b.id) : []);
  let next = doingNeighbour(id, order.filter(x => x === id || live.has(x)));
  let view = section;
  if (!next && lastState){
    const at = TICKET_VIEWS.indexOf(section);
    for (let n = 1; n < TICKET_VIEWS.length; n++){
      view = TICKET_VIEWS[(at + n) % TICKET_VIEWS.length];
      next = viewPoolFor(lastState, view).find(b => b.id !== id && !isStandingBox(b.id))?.id;
      if (next) break;
    }
  }
  if (next){ setTicketViewOf(activeProject, view); select(next, { hop: true }); }
  else deselect();
}

// ---- the four section chips ---------------------------------------------------
// every card carries a chip for each section, left to right in the tabs' own
// order: the sun for doing, the cloud for docked, the moon for deferred, the cross for done. the chip
// that names the section the card already stands in is faded and switched off,
// since pressing it could only ask for what is already true. it is marked with
// aria-disabled rather than the disabled property so it keeps its place in the
// keyboard's path through the card, and each chip's own click reads the mark
// and does nothing while it stands
const SECTION_CHIPS = { todo: "sun", docked: "dock", deferred: "arc", done: "x" };
// a large hollow ring with eight short marks around it, drawn on the moon's 24
// unit box at the moon's 9px. the ring and the marks share one stroke, set once
// on the svg, so they are one weight by construction. the ring is the main
// shape: radius 4.35 under the 2.4 stroke leaves a hole 6.3 units across, near
// 2.4px at this size, and puts its outer edge at 5.55. the marks start at 8.55
// so their round inner ends keep 1.8 units of air clear of the ring, and end at
// 10.5 so their round outer ends stay inside the box
const SUN_ICON = '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" ' +
  'stroke-width="2.4" stroke-linecap="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="4.35"></circle>' +
  '<path d="M12 1.5L12 3.45M12 20.55L12 22.5M1.5 12L3.45 12M20.55 12L22.5 12' +
  'M4.58 4.58L5.95 5.95M18.05 18.05L19.42 19.42M4.58 19.42L5.95 18.05M18.05 5.95L19.42 4.58"></path></svg>';
// The sun partly covered by the cloud, with no extra fill colour, drawn in the
// sun's own way: stroke 2.4 and round caps, rays 1.95 long on the same 45 degree
// spokes, one ray wherever a spoke clears the cloud (five of them here). the ring
// (radius 3.8, centre 10.95 11.38) is one arc that stops on the cloud's own
// centre line, so its round ends lie inside the cloud's stroke and no line of
// the sun reaches into the cloud. the cloud is the old outline at 0.8 so the
// sun has the room to show its ring and the fifth ray; the whole is centred on
// the 24 box, as the sun is. the marks keep 1.2 of air from the ring, where the
// full size sun keeps 1.8, since a sun with 1.8 would not fit the box beside a cloud
const DOCK_ICON = '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" ' +
  'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M12.89 14.64A3.8 3.8 0 1 1 14.18 13.37"></path>' +
  '<path d="M5.72 16.61L4.34 17.99M3.55 11.38L1.6 11.38M5.72 6.14L4.34 4.76M10.95 3.97L10.95 2.03M16.19 6.14L17.57 4.76"></path>' +
  '<path d="M11.694 21.975H19.694A2.8 2.8 0 0 0 20.254 16.455A4 4 0 0 0 12.574 15.255A3.44 3.44 0 0 0 11.694 21.975Z"></path></svg>';
function chipOff(chip){ return !!chip && chip.getAttribute("aria-disabled") === "true"; }

// the sun, built the same on every surface; each page seats it and dresses it
function sunChip(cls, id){
  const sun = h("button", cls);
  sun.type = "button";
  sun.setAttribute("aria-label", "move to doing");
  sun.dataset.tip = SECTION_CHIP_TIPS.doing;
  sun.innerHTML = SUN_ICON;
  sun.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(sun)) wakeCard(id); });
  return sun;
}

function dockChip(cls, id){
  const dock = h("button", cls);
  dock.type = "button";
  dock.setAttribute("aria-label", "move to docked");
  dock.dataset.tip = SECTION_CHIP_TIPS.docked;
  dock.innerHTML = DOCK_ICON;
  dock.addEventListener("click", e => { e.stopPropagation(); if (!chipOff(dock)) setCardDestination(id, "docked"); });
  return dock;
}

// el.sun, el.dock, el.arc and el.x are the card's four chips under whatever classes the
// surface gives them. only a chip whose state changes is written, so a poll that
// moves nothing leaves a hover where it is
function paintSectionChips(el, b){
  const here = SECTION_CHIPS[cardSection(b)];
  for (const name of ["sun", "dock", "arc", "x"]){
    const chip = el && el[name];
    if (!chip || chipOff(chip) === (name === here)) continue;
    if (name === here) chip.setAttribute("aria-disabled", "true");
    else chip.removeAttribute("aria-disabled");
  }
}

// the sun's own move: whatever holds the card out of doing is lifted, through
// the same ordered flag requests a tap on the moon makes. a card the board
// holds both parked and done shows as done, so its face carries no parked class
// and setCardDestination's read of it sees none; the reading's own park flag is asked as
// well here, or the sun would lift the done and leave the card in deferred
function wakeCard(id){
  const b = typeof lastState === "undefined" ? null : lastState?.boxes.find(x => x.id === id);
  if (b && b.parked && !flagHolds[flagKey(id, "park")] && !flagShown(id, "park")) setFlag(id, "park", false);
  if (b && b.docked && !flagHolds[flagKey(id, "dock")] && !flagShown(id, "dock")) setFlag(id, "dock", false);
  return setCardDestination(id, "doing");
}

// a section key asks what that section's chip on the card's face would ask,
// and nothing while that chip stands faded because the card is already there.
// deferred only ever parks, where the moon's tap could also unpark, and done
// is the page's own close, handed in, since each surface closes its own way.
// true means a move was asked for
const SECTION_KEY_CHIPS = { doing: "sun", docked: "dock", deferred: "arc", done: "x" };
function sectionKeyMove(id, section, el, close){
  const chip = el && el[SECTION_KEY_CHIPS[section]];
  if (!chip || chipOff(chip)) return false;
  if (section === "doing") wakeCard(id);
  else if (section === "docked" || section === "deferred") setCardDestination(id, section);
  else close(id);
  return true;
}

// one card's wanted state, true on screen at once and asked of the board after.
//
// The order of the steps below is load bearing. The intent is written down and
// sent BEFORE anything is redrawn, because redrawing runs the pass that
// reconciles holds, and a hold reconciled away in the middle of this function
// is an intent that is never sent at all. That is not hypothetical: a reversal
// whose value happens to agree with the last reading looks like nothing to do
// to that pass, exactly when it matters most, since the older command it is
// there to overtake may still be on its way to the board.
function setFlag(id, kind, want){
  id = standReal(id);
  if (standHold(id, "flag", [kind, want])) return Promise.resolve();   // the card is not made yet: done to it once it is
  const current = typeof lastState === "undefined" ? null : lastState?.boxes.find(b => b.id === id);
  const section = current && cardSection(current);
  const advance = (kind === "park" || kind === "dock") && want &&
    typeof selectedId !== "undefined" && selectedId === id &&
    curView() === section &&
    current && current.project === activeProject &&
    (section === "todo" || (kind === "park" && section === "docked"));
  const order = advance ? cardDeparture(lastState, id).order : null;
  // A destination replaces an earlier destination, including a request still
  // travelling. The shared stream lets the server reject its late arrival.
  if (want) for (const other of Object.keys(FLAG_KINDS)){
    if (other !== kind) dropFlag(flagKey(id, other));
  }
  const spec = flagSpec(kind);
  const key = flagKey(id, kind);
  const hold = flagHolds[key] || (flagHolds[key] = { id, kind, truth: null, boxRef: null, sending: 0 });
  hold.want = want;
  hold.owed = true;           // said on screen, not yet said to the board
  hold.until = Date.now() + FLAG_HOLD_MS;
  hold.basis = serverNow();   // the board's own clock at this tap, for the board to judge it by
  hold.settled = false;
  clearTimeout(hold.timer); hold.timer = null;
  flagNote(id, "");           // the last failure is answered by this tap
  paintFlag(id, spec, want, true);                                  // the card, in this same turn
  const going = hold.sending ? Promise.resolve() : sendFlag(key);   // the board, before any redraw
  flagRepaint();                                                    // the list, the tabs, the place
  if (advance) selectNextCard(id, order, section);
  return going;
}

// a hold with a command owed or a command out is nobody else's to retire: the
// board has not answered the value this page is holding, and an older command
// of this page's own may still be travelling towards it
function flagBusy(hold){ return !!hold.sending || !!hold.owed; }

async function sendFlag(key){
  const hold = flagHolds[key];
  if (!hold || hold.sending) return;
  const want = hold.want, tap = ++flagTaps;
  hold.sending = tap;
  hold.guard = Infinity;   // while this is out, no reading knows enough to repaint the card
  const url = "/" + hold.kind + "?box=" + encodeURIComponent(hold.id) + "&v=" + (want ? 1 : 0) +
    // this page's own command stream and this attempt's place in it. Abandoning
    // an answer does not recall a request, so an attempt this page has already
    // replaced can still arrive last; the board refuses a place it has passed
    "&sid=" + encodeURIComponent(flagStreamOf()) + "&seq=" + tap +
    // the moment of the tap, on the board's clock: a snooze that crossed a
    // message on the way is a snooze decided before that message existed
    (want && hold.basis ? "&after=" + encodeURIComponent(hold.basis.toFixed(3)) : "");
  let status = 0, body = null, lost = "";
  try {
    const r = await fetch(url, { method: "POST", signal: flagDeadline() });
    status = r.status;
    body = await r.json().catch(() => null);
  } catch (err){
    lost = err && err.name === "TimeoutError" ? "timeout" : "network";
  }
  flagAnswered(key, tap, want, status, body, lost);
}

// What an answer is worth, in one place. The four outcomes are kept apart on
// purpose, because they call for four different things: an acknowledgment, a
// refusal, a reason for keeping the old value, and not knowing.
function flagAnswered(key, tap, sent, status, body, lost){
  const hold = flagHolds[key];
  if (!hold || hold.sending !== tap) return;   // a newer tap owns this card; this answer is history
  hold.sending = 0;
  const spec = flagSpec(hold.kind);
  const ok = status >= 200 && status < 300;
  // only an object can be read as an answer. A body that is null (unreadable
  // JSON), a string, or anything else is no answer at all, whatever the status
  const answer = body && typeof body === "object" ? body : null;
  const said = answer && typeof answer[spec.field] === "boolean" ? answer[spec.field] : null;
  const why = answer && answer.ok === false && typeof answer.stale === "string" ? answer.stale : "";
  if (hold.want !== sent){ sendFlag(key); return; }   // the card was tapped again; that is what goes
  // from here the value on screen is the value the board has been told, so the
  // hold stops being this page's to protect and becomes the board's to answer
  hold.owed = false;
  if (lost){ flagUnsure(key, spec); return; }         // the request may well have landed
  if (!ok){
    // a definite refusal: the board answered and did not do it. The card goes
    // back to the board's word with the reason in plain sight, and the chip is
    // live, so one more tap asks again for exactly the same thing
    flagTell(hold.id, spec, said,
      flagWord(spec, sent) + " failed (" + (status || "no answer") + "): try again");
    poll();
    return;
  }
  if (why === "superseded" && said != null && said === hold.want){
    // an attempt this page itself replaced, arriving after the one that
    // replaced it. The board is already on the value the card is showing, so
    // there is nothing to undo and nothing worth saying
    hold.guard = Date.now();
    hold.settled = true;
    paintFlag(hold.id, spec, hold.want, false);
    poll();
    return;
  }
  if (why){
    // the board kept what it had and said why: a message reached the card
    // first, or a newer tap of this page's own got there first. Nothing was
    // applied, and this is not a failure to retry
    flagTell(hold.id, spec, said, flagStaleWord(spec, sent, why));
    poll();
    return;
  }
  if (answer && answer.ok === false){
    // an explicit no with no reason given. Nothing was applied, so the card
    // goes back to the board's word and the chip asks again
    flagTell(hold.id, spec, said,
      flagWord(spec, sent) + " refused by the board: try again");
    poll();
    return;
  }
  if (!answer || answer.ok !== true){
    // 2xx and nothing else. An answer that cannot be read, an empty one, or one
    // that never says it did the thing is not an acknowledgment, and calling it
    // one would leave a snooze on screen that the board may never have made.
    // The request may still have landed, so nothing is taken back either
    flagUnsure(key, spec);
    return;
  }
  // ok:true, which is the acknowledgment, and all an older board ever sent. The
  // moment it answered is the guard: a reading asked for before now knows
  // nothing of this card and may not repaint it
  hold.guard = Date.now();
  hold.settled = true;
  paintFlag(hold.id, spec, hold.want, false);
  poll();
}

// the board has not said yes and has not said no. Nothing is taken back, since
// the request may have landed, and nothing is called confirmed, since it may
// not have: the card keeps the tap, keeps saying it is unconfirmed, and the
// readings that follow settle it. If none ever does, the window ends it with a
// plain word rather than leaving a snooze standing on an unchanged board
function flagUnsure(key, spec){
  const hold = flagHolds[key];
  if (!hold) return;
  hold.guard = Date.now();
  hold.settled = false;
  paintFlag(hold.id, spec, hold.want, true);
  flagWindow(key);
  poll();
}

// an answer that never came cannot hold a card for ever
function flagWindow(key){
  const hold = flagHolds[key];
  if (!hold) return;
  clearTimeout(hold.timer);
  hold.timer = setTimeout(() => flagExpire(key), Math.max(0, hold.until - Date.now()));
}
function flagExpire(key){
  const hold = flagHolds[key];
  if (!hold || flagBusy(hold) || hold.settled) return;
  const spec = flagSpec(hold.kind);
  flagTell(hold.id, spec, null, flagWord(spec, hold.want) + " not confirmed: try again");
}

// the board's word wins and the reason stays on the card: the hold ends, the
// card goes back to what the board last said (or to what this very answer
// said, which is newer), and the note stands until the next tap. No reading
// clears it, which is the whole of its worth
function flagTell(id, spec, said, text){
  const key = flagKey(id, spec.kind);
  const hold = flagHolds[key];
  if (hold && hold.truth && said != null && hold.truth[spec.field] !== said){
    hold.truth[spec.field] = said;
    hold.truth.state = null;   // the flag this answer named is newer than the state beside it
  }
  // the board's word for this card: the answer's own, else the last reading's,
  // else the state the card stood in before the tap that has just been refused
  const back = said != null ? said
             : hold && hold.truth ? !!hold.truth[spec.field]
             : hold ? !hold.want : flagShown(id, spec.kind);
  dropFlag(key);
  paintFlag(id, spec, back, false);
  flagNote(id, text);
  flagRepaint();
}

// the card's own note line, under whichever of the two names the page gives it.
// A note written here is this page's record of a tap the board refused or never
// answered, so the pass over the cards is told to leave it where it is.
//
// The order of the two names matters and is not a preference. metaNote is the
// note element itself, which is the node the desktop's own pass reads and
// writes; meta is the phone's note element under its own name, but on the
// desktop that name belongs to the box the note element lives in. Writing text
// to a box throws away the children it has, so choosing it first would delete
// the very note element the page holds a reference to: the page would keep a
// detached node, its guard would sit on the wrong node, and nothing written
// through that reference afterwards would ever be seen again. The note element
// is chosen where the page has one, its wrapper is left alone, and the text,
// the guard and the clearing all land on that one connected node.
function flagNote(id, text){
  const el = els[id];
  const note = el && (el.metaNote || el.meta);
  if (!note) return;
  note.textContent = text || "";
  if (text) note.dataset.flagnote = "1";
  else delete note.dataset.flagnote;
}

function paintFlag(id, spec, want, waiting){
  const el = els[id];
  if (!el || !el.box) return;
  el.box.classList.remove("peek");   // the desktop's peek; nothing on the phone wears it
  el.box.classList.toggle(spec.cls, want);
  if (want) for (const other of Object.values(FLAG_KINDS)){
    if (other !== spec) el.box.classList.remove(other.cls);
  }
  el.box.classList.toggle("flagwait", !!waiting);
}

// the hold is over: what the board said goes back into the card it was taken
// from, so the pass that draws next draws the board and not this page's tap
function dropFlag(key){
  const hold = flagHolds[key];
  if (!hold) return;
  clearTimeout(hold.timer);
  if (hold.boxRef && hold.truth){
    cardsWritten++;   // the hold's own copy, written in place
    hold.boxRef.docked = hold.truth.docked;
    hold.boxRef.parked = hold.truth.parked;
    hold.boxRef.done = hold.truth.done;
    hold.boxRef.state = hold.truth.state;
  }
  delete flagHolds[key];
  const el = els[hold.id];
  if (el && el.box) el.box.classList.remove("flagwait");
}

// the pass a reading goes through before anything is drawn from it. A card this
// page is holding a tap for is shown the way it was left, with the reading's own
// word for it kept aside to go back to; a reading new enough to judge the tap
// either agrees with it, which ends the hold, or carries something newer, which
// ends it too. Every colour, list, sort and tab reads the boxes, so holding the
// tap here is the whole board following the tap rather than the chip alone
let flagDrawing = false;   // a pass is running; a repaint asked for inside it is that pass's own
function holdFlags(state){
  if (!state || !Array.isArray(state.boxes)) return state;
  const asked = state.fetchedAt || 0;
  holdNamesPass(state);   // and a made-up name the page shows stays on its card (madeUpShown)
  flagDrawing = true;
  try { holdFlagsPass(state, asked); holdSendsPass(state, asked); holdPinsPass(state, asked); } finally { flagDrawing = false; }
  return state;
}
function holdFlagsPass(state, asked){
  for (const key of Object.keys(flagHolds)){
    const hold = flagHolds[key];
    if (!hold) continue;   // an end reached inside this same pass
    const spec = flagSpec(hold.kind);
    const seen = state.boxes.find(x => x.id === hold.id);
    if (!seen){ dropFlag(key); continue; }   // the card is gone and so is the tap
    // a box this page has not already written into is the reading's own word
    // for the card. A pass over cards this page has already held (a redraw, or
    // the phone's unchanged answer, which moves the clock and brings no cards)
    // carries no word about this card at all, and a hold may never be judged
    // by a word its reading did not bring
    const fresh = hold.boxRef !== seen;
    if (fresh) hold.truth = { docked: seen.docked, parked: seen.parked, done: seen.done, state: seen.state };
    if (fresh && !flagBusy(hold) && asked >= hold.guard){
      if (hold.truth[spec.field] === hold.want){ dropFlag(key); continue; }   // the board agrees
      // the board had this tap and something newer has changed the card since:
      // a message sent to it, a close, another device. That is the board's to
      // say, and a held tap must not put it back
      if (hold.settled){ dropFlag(key); continue; }
      if (Date.now() >= hold.until){ flagExpire(key); continue; }
    }
    const b = cardWrite(state, seen);
    b[spec.field] = hold.want;
    if (hold.want) for (const other of Object.values(FLAG_KINDS)){
      if (other !== spec) b[other.field] = false;
    }
    // Docked keeps the server's live state, including note/deferred/rest which
    // the older flag-only derivation cannot reconstruct. Peel only a section
    // mask; painting an unmasked card must not invent a different work state.
    const live = hold.truth && !["done", "parked"].includes(hold.truth.state) ? hold.truth.state : null;
    b.state = cardState({ ...b, state: !b.done && !b.parked ? live : null });
    hold.boxRef = b;
  }
}

// ---- a card kept grey from the press of a send ---------------------------------------
// A card waiting on the reader turns grey the moment a send is pressed, as the board will turn it
// when it has the message, and no reading may take the grey away before that is true: the board
// saves the message in a moment, but a reading of it can take seconds on a slow link, and one asked
// for before the board had the message knows nothing of it and would bring the yellow back. The
// card keeps the grey from the press until a reading asked for after the board confirmed the message
// has been drawn, and that reading's word is the card's from then on, whatever it is: the agent may
// have answered by then. While a send is still being tried the board has not confirmed it, so no
// reading ends the hold (the phone keeps trying while it is offline); a send the board refused, or
// that nobody is trying any more, gives the card back at once. Only a card that was waiting on the
// reader turns grey: one already grey, green, done or deferred is left as the board has it.
// Grey is the whole of what the board writes at a send, because the lists sort by it too: the card
// is queued, the ball is with the agent, the message is pending and the card's turn stamp is the
// moment of the send. So the card also sorts among the grey ones from the press, and an arrow
// stepped from the card next to it passes over it as it will once the board has caught up, rather
// than landing on it and then watching it drop to the foot of the list under the reader
// The sends out are kept by their operation ids, the same ones the board answers to
const sendHolds = {};   // card id -> the sends this page has out for it
function holdSendsPass(state, asked){
  for (const id of Object.keys(sendHolds)){
    const hold = sendHolds[id];
    let b = state.boxes.find(x => x.id === id);
    if (!b){ delete sendHolds[id]; continue; }   // the card is gone and so is the grey
    // a card this page has not already written into is the reading's own word for it; a redraw
    // of the same cards carries none, and a hold is never judged by a word its reading did not bring
    if (hold.boxRef !== b){
      if (!hold.out.size && asked >= hold.guard){ delete sendHolds[id]; continue; }   // the board's word, asked for after it had the message
      hold.truth = { state: b.state, pending: b.pending, ball: b.ball, ts: b.ts, settled: b.settled };
      hold.seen = asked;
      const shown = cardState(b);
      hold.grey = shown === "yours" || shown === "new" || !!b.settled;
    }
    if (hold.grey){
      b = cardWrite(state, b);
      b.state = "queued";
      b.ball = "me";
      delete b.settled;   // the reader's words end a settled mark, as the board's send does
      if (!(b.pending > 0)) b.pending = 1;   // the board counts the message it is holding for the agent
      b.ts = Math.max(b.ts || 0, hold.stamp);   // and stamps the card with the moment of the send
    }
    hold.boxRef = b;
  }
}
// the send is pressed: the card goes grey on screen now. The card keeps its place in the list
// (holdListOrder) from a copy taken before this, so it is called after it
function sendHoldPress(id, op){
  if (!id || !op || isStandIn(id)) return;   // a card the board has not made turns grey when it has (landCreate)
  const hold = sendHolds[id] || (sendHolds[id] = { id, out: new Set(), guard: 0, seen: 0, grey: false, stamp: 0, truth: null, boxRef: null });
  const fresh = !hold.out.size && !hold.guard && !hold.boxRef;
  hold.out.add(op);
  hold.stamp = serverNow() || Date.now() / 1000;   // the board's clock, as the board stamps a send
  if (hold.grey && hold.boxRef){
    cardsWritten++;   // the hold's own copy, written in place
    hold.boxRef.ts = hold.stamp;
  }
  if (fresh) sendHoldRepaint();
}
// the send is over, one way or the other: confirmed by the board (landed), which starts the wait for a
// reading asked for after this moment, or never to be (refused, taken back, no longer tried), which
// gives the card back at once unless another send of it has reached the board and the board's word
// since then is still to come. A reading asked for after that send was confirmed may already have
// been drawn while this one was out (seen): it is the board's word on the card, an answer from the
// agent included, and the card is given back to it at once, since a board standing still sends no
// later reading
function sendHoldDone(id, op, landed){
  const hold = id && op ? sendHolds[id] : null;
  if (!hold || !hold.out.delete(op)) return;
  if (landed) hold.guard = Date.now();
  if (hold.out.size || hold.seen < hold.guard) return;
  delete sendHolds[id];
  const b = hold.boxRef;
  if (b && hold.grey && hold.truth){
    cardsWritten++;   // the hold's own copy, written in place
    b.state = hold.truth.state; b.pending = hold.truth.pending; b.ball = hold.truth.ball; b.ts = hold.truth.ts;
    if (hold.truth.settled) b.settled = hold.truth.settled;
  }
  sendHoldRepaint();
}
// the card on screen and the list drawn again, the sections off screen left to the next reading as a close does
function sendHoldRepaint(){
  tikShownOnly = true;
  try { flagRepaint(); } finally { tikShownOnly = false; }
}
// the card a send is for, as its route names it (/send?box=ID); none for the onboarding's own, which has no route
function sentBox(item){
  const found = /[?&]box=([^&]*)/.exec(item.route || "");
  return found ? decodeURIComponent(found[1]) : null;
}

// Closing participates in the same ordering as docking and deferring.
function closeCardUrl(id){
  for (const kind of Object.keys(FLAG_KINDS)) dropFlag(flagKey(id, kind));
  return "/close?box=" + encodeURIComponent(id) + "&sid=" + encodeURIComponent(flagStreamOf()) + "&seq=" + (++flagTaps);
}

// the cross on the card on screen, and the done keys that stand for it: the card
// leaves the screen and its ticket leaves the list in the same turn, the way the
// moon moves a card, and the board is told after. Waiting for the board first
// moved the card once the close had answered and the ticket only once the
// reading after it was drawn, a whole reading behind the card on a full board.
// The close is held as a tap on done is held: no reading asked before the board
// answers may bring the ticket back, and the answer is judged by flagAnswered,
// so a close the board refuses puts the ticket back in its section with the
// reason on the card, and one with no answer is held as unconfirmed until a
// reading settles it or the window ends it. send is the page's own one POST to
// /close (closeCardUrl), handed in so each page's close stays one request
// through the authoritative route. It is made before the hold, since
// closeCardUrl ends whatever this card was holding and takes the next place.
// The draw in the press leaves the ticket sections off screen to the board's
// reading after the close, or a tab press, which draw them whole: a full Done
// section is most of a draw on a board used a while, and drawing it in the
// press held the card and its ticket on screen while it ran
async function closeCardNow(id, send){
  id = standReal(id);
  if (standHold(id, "close", [])) return;   // the card is not made yet: closed once it is
  const { order, section } = cardDeparture(lastState, id);   // the list as it stands, before the close
  const going = send(id);
  const tap = flagTaps, key = flagKey(id, "done"), spec = flagSpec("done");
  flagHolds[key] = { id, kind: "done", want: true, owed: true, sending: tap, guard: Infinity,
                     until: Date.now() + FLAG_HOLD_MS, basis: 0, settled: false, truth: null, boxRef: null, timer: null };
  flagNote(id, "");
  paintFlag(id, spec, true, true);
  tikShownOnly = true;
  try { flagRepaint(); } finally { tikShownOnly = false; }   // the ticket leaves the list
  selectNextCard(id, order, section);                        // and the card the screen
  let status = 0, body = null, lost = "", late = null;
  try {
    const r = await Promise.race([going, new Promise(done => { late = setTimeout(done, FLAG_DEADLINE_MS, null); })]);
    if (!r) lost = "timeout";
    else { status = r.status; body = await r.json().catch(() => null); }
  } catch (err){
    lost = "network";
  }
  clearTimeout(late);
  flagAnswered(key, tap, true, status, body, lost);
}

// what the page draws from, drawn again now. The tapped card has already
// changed; this is the list, the tabs and the card's place following it
function flagRepaint(){
  if (flagDrawing) return;   // the pass that is running draws it
  if (typeof apply !== "function") return;
  const state = typeof lastState === "undefined" ? null : lastState;
  if (!state) return;
  try { apply(holdFlags(state)); }
  catch (err){ if (typeof reportProblem === "function") reportProblem("render", err); }
}

// the board's clock, now, as this page can best tell it: the last reading
// carried the board's own time and the moment it was asked for. It is the
// board's clock and not this device's, which is what makes it safe to compare
// against times the board itself wrote. Zero when no reading has carried one,
// and a request with no basis simply sends none and is judged as it always was
function serverNow(){
  const state = typeof lastState === "undefined" ? null : lastState;
  if (!state || typeof state.now !== "number" || !state.fetchedAt) return 0;
  return state.now + (Date.now() - state.fetchedAt) / 1000;
}

// ---- pinned tickets --------------------------------------------------------------
// the reader pins a card to the top of the open project's ticket list. A pin is one
// time on the card (pinnedTs, POST /pin), kept by the board, so the Mac and the phone
// read the same strip. Both pages draw it above the list's sections: one short row for
// each pinned card of the open project, whichever section it is in, in the order they
// were pinned. The sections list the cards that are not pinned, so a card stands in one
// place. A card put in Done is no longer pinned (the board drops its pin there, and a
// reading that still carries one is not believed), so Done holds every card it ever did.
// A tap is held on screen until the board has answered it, as a flag's tap is (holdFlags
// calls holdPins), so a reading asked before the board answered cannot put the strip back
const PIN_PATH = '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>';
const PIN_OFF_PATH = '<path d="M12 17v5"/><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"/><path d="m2 2 20 20"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>';
function pinSvg(paths, width = 2){
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
}
const PIN_ICON = pinSvg(PIN_PATH);
const PIN_OFF_ICON = pinSvg(PIN_OFF_PATH);
const PIN_HOLD_MS = 20000;   // the longest an unanswered pin may stand on screen
const pinHolds = {};   // card id -> the tap this page is standing behind

// when the card was pinned, 0 while it is not
function pinnedAt(b){ return typeof b.pinnedTs === "number" && b.pinnedTs > 0 ? b.pinnedTs : 0; }
// a card the strip holds: pinned and not in Done
function pinnedCard(b){ return pinnedAt(b) > 0 && cardState(b) !== "done"; }
// the open project's pinned cards, in the order they were pinned: of the cards the page has
// already put in order (the phone's list draws from them), or of the project's own
function pinnedPool(state, pool){
  return (pool || poolOf(state, true)).filter(pinnedCard).sort((a, b) => pinnedAt(a) - pinnedAt(b));
}
// the question cards of Doing that hang under a pinned card, which go to the strip with it and
// stand under it there as they stand under it in Doing: the same cards questionKids finds, with
// its one-level rule, among the cards of pool that are in Doing (only Doing draws a question card
// stepped in). a question card pinned itself is a row of the strip of its own, in its place in the
// pins, and is not one of these. Map of the question card's id to the id of the card it hangs under
function pinnedKids(pool){
  const under = new Map();
  if (!pool.some(pinnedCard)) return under;
  const doing = pool.filter(b => viewFilterFor(b, "todo"));
  const byId = new Map(doing.map(b => [b.id, b]));
  for (const [kid, parent] of questionKids(doing, heldCards()))
    if (pinnedCard(byId.get(parent)) && !pinnedCard(byId.get(kid))) under.set(kid, parent);
  return under;
}
// the strip as the pages draw it: the pinned cards in the order they were pinned (pinnedPool),
// each followed by the question cards of Doing that hang under it (pinnedKids), in the order
// Doing lists them, so the group reads as it does there. shape is how each of those question
// cards stands under its card, as the rows of Doing have it (questionRows): whether it is the
// last under the card and whether it shows as a short row. pool: the cards the page has already
// put in order, or the open project's own
//
// the strip is made once for a pool that is kept (poolOf hands back frozen lists), and made again when
// what it reads besides the pool's cards moves: the held order, the project, the waiting order setting
// and cardsWritten. a list some caller made itself is made afresh each time
const stripKept = new WeakMap();
function pinnedStrip(state, pool){
  const all = pool || poolOf(state);
  if (!Object.isFrozen(all)) return pinnedStripOf(state, all);
  const key = [heldId(heldCards()), activeProject, waitNewestFirst() ? 1 : 0, cardsWritten].join("\n");
  const was = stripKept.get(all);
  if (was && was.key === key) return was.strip;
  const strip = pinnedStripOf(state, all);
  stripKept.set(all, { key, strip });
  return strip;
}
function pinnedStripOf(state, all){
  const under = pinnedKids(all);
  const kids = new Map();
  for (const b of all){
    const parent = under.get(b.id);
    if (parent !== undefined) kids.set(parent, [...(kids.get(parent) || []), b]);
  }
  const cards = [];
  const shape = new Map();
  for (const b of pinnedPool(state, all)){
    const group = kids.get(b.id) || [];
    cards.push(b, ...group);
    if (group.length) for (const [id, row] of questionRows([b, ...group])) shape.set(id, row);
  }
  return { cards: Object.freeze(cards), shape };
}
// a section's cards without the ones the strip holds: the pinned cards and the question cards
// that hang under one in Doing
function unpinnedPool(pool){
  const under = pinnedKids(pool);
  return pool.filter(b => !pinnedCard(b) && !under.has(b.id));
}
// the cards the arrows and a swipe across the card walk, in the order the list shows them: the
// strip first, whichever section each of its cards is in, with the question cards under a pinned
// card, then the section's cards it does not hold (pool, the section's cards in their order), so
// a step never jumps from the list up into the strip and back down again
function walkOrder(state, pool){
  const strip = pinnedStrip(state).cards, held = new Set(strip.map(b => b.id));
  return [...strip, ...unpinnedPool(pool).filter(b => !held.has(b.id))];
}
// whether the card is pinned as the page shows it this moment
function pinShown(id){
  const b = typeof lastState === "undefined" ? null : lastState?.boxes.find(x => x.id === id);
  return !!b && pinnedCard(b);
}
// a card that may be pinned: any but one in Done
function pinnable(b){ return cardState(b) !== "done"; }
function togglePin(id){ return setPin(id, !pinShown(id)); }
// one card pinned or unpinned: true on screen at once and asked of the board after. The
// hold is written before the page is drawn again, so the strip follows it in the same draw
function setPin(id, want){
  id = standReal(id);
  if (standHold(id, "pin", ["pin", want])) return;   // the card is not made yet: pinned once it is
  const b = typeof lastState === "undefined" ? null : lastState?.boxes.find(x => x.id === id);
  if (!b || (want && !pinnable(b))) return;
  if (!pinHolds[id] && pinShown(id) === want) return;
  const hold = pinHolds[id] || (pinHolds[id] = { id, want, at: 0, truth: pinnedAt(b), boxRef: null, sending: 0, settled: false, until: 0, guard: Infinity });
  hold.want = want;
  hold.at = want ? (serverNow() || Date.now() / 1000) : 0;
  hold.until = Date.now() + PIN_HOLD_MS;
  hold.settled = false;
  hold.guard = Infinity;
  flagRepaint();
  if (!hold.sending) sendPin(id);
}
async function sendPin(id){
  const hold = pinHolds[id];
  if (!hold || hold.sending) return;
  const want = hold.want, tap = ++flagTaps;
  hold.sending = tap;
  let status = 0, body = null, lost = false;
  try {
    const r = await fetch("/pin?box=" + encodeURIComponent(id) + "&v=" + (want ? 1 : 0), { method: "POST", signal: flagDeadline() });
    status = r.status;
    body = await r.json().catch(() => null);
  } catch (err){ lost = true; }
  if (pinHolds[id] !== hold || hold.sending !== tap) return;
  hold.sending = 0;
  if (hold.want !== want){ sendPin(id); return; }   // tapped again meanwhile: that is what goes
  if (lost){ hold.guard = Date.now(); poll(); return; }   // it may have landed: the readings settle it
  if (status >= 200 && status < 300 && body && body.ok === true){
    hold.settled = true;
    hold.guard = Date.now();
  } else {
    // the board refused it: the card goes back to the board's word
    dropPin(id);
    flagRepaint();
  }
  poll();
}
// a hold ends: the card shows the board's last word again
function dropPin(id){
  const hold = pinHolds[id];
  if (!hold) return;
  if (hold.boxRef){
    cardsWritten++;   // the hold's own copy, written in place
    hold.boxRef.pinnedTs = hold.truth;
  }
  delete pinHolds[id];
}
// every reading is laid under the pins this page holds: a card's hold ends when the
// board agrees with it, or has since said something newer, or when its window is over
function holdPinsPass(state, asked){
  for (const id of Object.keys(pinHolds)){
    const hold = pinHolds[id];
    if (!hold) continue;
    let b = state.boxes.find(x => x.id === id);
    if (!b){ delete pinHolds[id]; continue; }
    const fresh = hold.boxRef !== b;
    if (fresh) hold.truth = pinnedAt(b);
    if (fresh && !hold.sending && asked >= hold.guard){
      if ((hold.truth > 0) === hold.want || hold.settled || Date.now() >= hold.until){ delete pinHolds[id]; continue; }
    }
    b = cardWrite(state, b);
    b.pinnedTs = hold.want ? hold.at : 0;
    hold.boxRef = b;
  }
}
// where each row of the strip and of the section on show stands now, by card (both pages
// have the strip over the sections, #tikpins, and the sections' rows the same way; a question
// card's row stands in a .qkid there, in the strip as in a section)
function rowTops(){
  const tops = {};
  const rows = document.querySelectorAll('#tikpins .trow, #tiksheet .tikpane[data-view="' + curView() + '"] .trow');
  for (const row of rows) if (row.dataset.id) tops[row.dataset.id] = row.getBoundingClientRect().top;
  return tops;
}
// the rows that stood somewhere (rowTops) and stand elsewhere now glide there, as the
// section's own rows do when they are sorted again (paintTicketPane), the translate
// moving and the transform left to the selected row's lift. a row already gliding is left
function glideRows(was){
  glideFrom(document.querySelectorAll('#tikpins .trow, #tiksheet .tikpane[data-view="' + curView() + '"] .trow'), was);
}
// each row that stood at a place in `was` (by card) and stands elsewhere now slides from there, over
// 220ms. every row's new place is read first, with nothing written between, so the page is laid out
// once for the whole list and not once for each row that moves (a phone laid a list of 86 rows out
// again for each of 61 to 78 rows, 0.6 to 0.85s with the page held still). the slide is an
// animation of the translate, which the browser plays off the page's thread. a row already sliding
// is left to finish
const rowGlides = new WeakMap();
function glideFrom(rows, was){
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const moves = [];
  for (const row of rows){
    const from = row.dataset.id ? was[row.dataset.id] : undefined;
    if (from == null || rowGlides.get(row)?.playState === "running") continue;
    const dy = from - row.getBoundingClientRect().top;
    if (Math.abs(dy) >= 2) moves.push([row, dy]);
  }
  for (const [row, dy] of moves)
    rowGlides.set(row, row.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }], { duration: 220, easing: "cubic-bezier(0.25, 1, 0.5, 1)" }));
}
// the pin drawn in the paper left of a row is the ::before of the row's .pinmark
// (card-tokens.css), which stands up to the ticket's edge so the pointer going to it stays on
// the row. a press on it is found by where its drawing stands, a few pixels wider on every side
const PIN_HIT = 7;
function pinZone(row, x, y){
  const mark = row.querySelector(":scope > .pinmark");
  if (!mark || row.parentElement?.classList.contains("qkid")) return false; // a question card wears no pin
  const r = mark.getBoundingClientRect(), size = parseFloat(getComputedStyle(mark, "::before").width) || 12.5;
  const mid = (r.top + r.bottom) / 2;
  return x >= r.left - PIN_HIT && x <= r.left + size + PIN_HIT && y >= mid - size / 2 - PIN_HIT && y <= mid + size / 2 + PIN_HIT;
}

// ---- the card's title -----------------------------------------------------------
// the big title on a card keeps to two lines. one line, or two at the sheet's own
// size, stand exactly as the sheet draws them. a title that would run on to a third
// line takes the largest size at which it sits on two, measured and not stepped,
// down to TITLE_MIN at the smallest, and grows back as words go. typing stops at two
// full lines at TITLE_MIN, on the Mac's card or the phone's, whichever fills first,
// the same on both pages (TITLE_CARDS): a key that would start a third adds nothing,
// and a paste puts in the words that fit. a title longer than that (typed before the
// limit, set by an agent, or the name a first message gave) takes TITLE_MIN and is
// cut at the foot of its second line, where the page draws an ellipsis, and the
// title the board stores is left as it is, with nothing written into it. renamed,
// every line of it shows, and it takes typing again up to the length it had as the
// rename began (titleHeld). at rest it shows its first two lines again
const TITLE_LINES = 2, TITLE_MIN = 20, TITLE_STEP = 0.05;

// the size a title takes: the largest from base down to min at which linesAt (the
// words laid out at a size, their lines counted) gives no more than two, found to
// a twentieth of a pixel. over: two lines at min do not hold them
function titleFitSize(linesAt, base, min = TITLE_MIN){
  if (linesAt(base) <= TITLE_LINES) return { size: base, over: false };
  if (!(base > min) || linesAt(min) > TITLE_LINES) return { size: Math.min(base, min), over: true };
  let fits = min, not = base;
  while (not - fits > TITLE_STEP){
    const mid = (fits + not) / 2;
    if (linesAt(mid) <= TITLE_LINES) fits = mid; else not = mid;
  }
  return { size: fits, over: false };
}

// how much of `text` goes into a title: all of it when the title still fits with
// it, or when it is no longer than what it replaces (a title already past two lines
// may be cut down but not added to); otherwise the longest start of it that fits,
// ended at the end of a whole word when an earlier word ends inside it. fits(part)
// answers whether the title fits with part put in; taken is the length part replaces
function titleRoom(fits, text, taken){
  if (text.length <= taken || fits(text)) return text;
  if (!fits("")) return "";
  let lo = 0, hi = text.length;
  while (hi - lo > 1){
    const mid = (lo + hi) >> 1;
    if (fits(text.slice(0, mid))) lo = mid; else hi = mid;
  }
  if (/\S/.test(text[lo]) && /\S/.test(text[lo - 1] || "")){
    const word = text.slice(0, lo).search(/\s\S*$/);
    if (word > 0) lo = word;
  }
  while (lo > 0 && /\s/.test(text[lo - 1])) lo--;
  return text.slice(0, lo);
}

// where each line of a title's words starts as laid out now: the boxes a Range
// hands back over them, one run of boxes to a line, read by where each line starts
function titleRowTops(t){
  const half = parseFloat(getComputedStyle(t).lineHeight) / 2 || 0;
  const rg = document.createRange();
  rg.selectNodeContents(t);
  const tops = [];
  for (const q of [...rg.getClientRects()].sort((a, b) => a.top - b.top))
    if (q.height > 0 && (!tops.length || q.top > tops[tops.length - 1] + half)) tops.push(q.top);
  return tops;
}

// the lines a title's words take as laid out now
function titleLines(t){
  return titleRowTops(t).length;
}

// how far one line of a title stands below the one before, as laid out. an engine
// can round a line to its own units (WebKit lays a 25.38px line at 25px), and the
// cut and the scroll go by the lines as they stand, so no sliver of a third shows
function titlePitch(t, tops = titleRowTops(t)){
  return tops.length > 1 ? (tops[tops.length - 1] - tops[0]) / (tops.length - 1) : parseFloat(getComputedStyle(t).lineHeight);
}

// fits a card's title to its two lines (above), from the sheet's own size each
// time. a title not laid out, on a card not on show, keeps what it has and is
// fitted as its card shows (watchTitle). the ellipsis comes off before the size is
// measured, since it changes the second line; the cut's height can stay, since
// lines are counted off the words' own boxes, which it does not move
function fitTitle(t){
  if (!t || !t.style || typeof t.style.removeProperty !== "function" ||
      typeof getComputedStyle !== "function" || !t.isConnected || !t.getClientRects().length) return;
  const s = t.style;
  s.removeProperty("font-size");
  s.removeProperty("line-height");
  for (const p of TITLE_ELLIPSIS) s.removeProperty(p);
  const cs = getComputedStyle(t), base = parseFloat(cs.fontSize), ratio = parseFloat(cs.lineHeight) / base;
  let fit = { size: base, over: false };
  if (base > 0 && ratio > 0 && titleLines(t) > TITLE_LINES){
    // the line keeps the sheet's own proportion to the letters at every size
    const at = size => {
      s.setProperty("font-size", size + "px");
      s.setProperty("line-height", size * ratio + "px");
      return titleLines(t);
    };
    fit = titleFitSize(at, base);
    at(fit.size);
  }
  // the headings in the card's words are sized off its title (card-tokens.css,
  // "a heading is sized off the card's title"), so a title fitted smaller names
  // its size on its card and they come down with it. the title's own rule does
  // not read the name, so the sheet's size above is still the one it starts from
  const card = typeof t.closest === "function" ? t.closest(".box") : null;
  if (card && fit.size < base) card.style.setProperty("--title-size", fit.size + "px");
  else if (card) card.style.removeProperty("--title-size");
  if (!fit.over){ s.removeProperty("max-height"); s.removeProperty("overflow"); return; }
  // every line of a title shows while it is renamed, so no box holds it to two;
  // at rest the cut ends in an ellipsis
  if (t.isContentEditable){ s.removeProperty("max-height"); s.removeProperty("overflow"); return; }
  s.setProperty("max-height", TITLE_LINES * titlePitch(t) + "px");
  s.setProperty("overflow", "hidden");
  s.setProperty("display", "-webkit-box");
  s.setProperty("-webkit-box-orient", "vertical");
  s.setProperty("-webkit-line-clamp", String(TITLE_LINES));
  t.scrollTop = 0;
}
const TITLE_ELLIPSIS = ["display", "-webkit-box-orient", "-webkit-line-clamp"];

// a card's title is fitted again whenever the card changes size, and a card coming
// on show changes from no size at all, so a title is fitted as its card shows and
// as the window is resized. the card's own size never follows its title, so a fit
// made from here never asks for another
let titleWatch = null;
const titleOfBox = new WeakMap();
function watchTitle(el){
  if (typeof ResizeObserver !== "function" || !el.box || !el.titleEl) return;
  if (!titleWatch) titleWatch = new ResizeObserver(list => { for (const e of list) fitTitle(titleOfBox.get(e.target)); });
  titleOfBox.set(el.box, el.titleEl);
  titleWatch.observe(el.box);
}

// ---- one limit for the Mac and the phone ------------------------------------------
// a title takes words only while they sit on two lines at TITLE_MIN on both cards
// it is shown on, the Mac board's open card and the phone app's card, whichever
// fills first, so a title typed on either page fits two lines at 20px or more on the
// other. the two rooms are numbers of the two sheets, written once here where both
// pages read them, and not read off the page in hand, which would give the limit of
// whatever window or phone the title happened to be typed on:
//   mac: the conversation card at the size it starts at. the board lays its stage
//     out at 1440 by 900 and scales it to the window, so this room is the same in
//     every window: the title's 459.8px less its two 15.36px side insets
//   phone: the card on a 375 point wide phone, the narrowest phone the app runs on
//     (every iPhone that runs iOS 26 is 375 or wider) and the person's own: WebKit
//     lays the title out 356.25px wide there, less its two 11.82px side insets. a
//     wider phone has more room
// both cards set the title in the same face and weight, and wrap a word too long for
// a line as their sheets do: the phone breaks it anywhere, the Mac lets it run.
// Chrome on the Mac and WebKit on the phone lay the same words out within a fiftieth
// of a pixel of each other (0.016px at most over 244 lines of titles), so each room
// keeps TITLE_SPARE of it unused, and a title one of them lets in fits on the other.
// both lay lines out in sixty-fourths of a pixel and round a width half of one apart,
// so the edge is set halfway between two sixty-fourths (titleEdge): no line ends on
// it, and both judge every title alike
const TITLE_CARDS = [
  { card: "mac", room: 429.07, wrap: "normal" },
  { card: "phone", room: 332.6, wrap: "anywhere" },
];
const TITLE_SPARE = 0.1;
const titleEdge = card => (Math.floor((card.room - TITLE_SPARE) * 64) + 0.5) / 64;

// an emoji is drawn a quarter wider by WebKit than by Chrome (25px against 20 at 20px,
// the same for faces, hands, flags and families), so the copy gives each one the
// wider width, a box 1.25em wide that breaks a line as an emoji does: a title let in
// on the Mac then fits on the phone
const TITLE_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u{20e3}/u;
function titleWidestEmoji(copy){
  if (typeof Intl !== "object" || typeof Intl.Segmenter !== "function") return;
  const texts = [];
  (function walk(n){ for (const c of [...n.childNodes]) if (c.nodeType === 3) texts.push(c); else walk(c); })(copy);
  for (const node of texts){
    if (!TITLE_EMOJI.test(node.data)) continue;
    const part = document.createDocumentFragment();
    let run = "";
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(node.data)){
      if (!TITLE_EMOJI.test(segment)){ run += segment; continue; }
      if (run) part.appendChild(document.createTextNode(run));
      run = "";
      const box = document.createElement("span");
      box.style.cssText = "display:inline-block; width:1.25em; height:1em";
      part.appendChild(box);
    }
    if (run) part.appendChild(document.createTextNode(run));
    node.parentNode.replaceChild(part, node);
  }
}

// the lines a title would take on a card's room at TITLE_MIN with `text` in place of
// the range r inside it, laid out in a copy at the page's top level: the title's own
// element, editing state, font and words, so the copy breaks its lines as the title
// would, at the card's width and with its wrapping, while the title, its caret and
// its undo are left alone. a line break goes in as the editor puts one in, and one
// at the end stands the caret on a line of its own, which counts
function titleLinesWith(t, r, text, card){
  const cs = getComputedStyle(t);
  const copy = t.cloneNode(true);
  const twin = n => {
    const path = [];
    for (; n !== t; n = n.parentNode) path.unshift([...n.parentNode.childNodes].indexOf(n));
    return path.reduce((m, i) => m.childNodes[i], copy);
  };
  const cut = document.createRange();
  cut.setStart(twin(r.startContainer), r.startOffset);
  cut.setEnd(twin(r.endContainer), r.endOffset);
  cut.deleteContents();
  const part = document.createDocumentFragment();
  text.split(/\r\n|[\r\n\u2028\u2029]/).forEach((line, i, all) => {
    if (i) part.appendChild(document.createElement("br"));
    if (line || (i && i === all.length - 1)) part.appendChild(document.createTextNode(line || "\u200b"));
  });
  cut.insertNode(part);
  titleWidestEmoji(copy);
  // no class, so neither page's own title rules reach it: everything that places a
  // line break is written out, the face from the title as the page draws it
  copy.removeAttribute("class");
  copy.removeAttribute("tabindex");
  copy.setAttribute("aria-hidden", "true");
  const face = typeof cs.getPropertyValue !== "function" ? "" : ["font-family", "font-weight", "font-style",
    "font-stretch", "letter-spacing", "word-spacing", "font-kerning", "font-feature-settings",
    "font-variation-settings", "font-optical-sizing", "text-rendering", "text-transform"]
    .map(p => p + ":" + cs.getPropertyValue(p) + ";").join(" ");
  copy.style.cssText = "display:block; position:fixed; left:0; top:0; visibility:hidden; pointer-events:none;" +
    " margin:0; padding:0; border:0; box-sizing:content-box; max-height:none; overflow:visible; " + face +
    " white-space:normal; word-break:normal; hyphens:manual; overflow-wrap:" + card.wrap + "; width:" +
    titleEdge(card) + "px; font-size:" + TITLE_MIN + "px; line-height:" + TITLE_MIN * 1.25 + "px";
  document.body.appendChild(copy);
  const lines = titleLines(copy);
  copy.remove();
  return lines;
}

// whether a title would still fit with `text` in place of the range r: two lines at
// TITLE_MIN on every card it is shown on
function titleFitsCards(t, r, text){
  return TITLE_CARDS.every(card => titleLinesWith(t, r, text, card) <= TITLE_LINES);
}

// how much of `text` a title being renamed takes in place of the range r, or of the
// selection when no range is given: titleRoom, by the one limit of both cards
function titleRoomAt(t, text, r){
  if (!r){
    const sel = getSelection();
    if (!sel || !sel.rangeCount) return text;
    r = sel.getRangeAt(0);
  }
  if (!t.contains(r.startContainer) || !t.contains(r.endContainer)) return text;
  const taken = document.createRange();
  taken.setStart(r.startContainer, r.startOffset);
  taken.setEnd(r.endContainer, r.endOffset);
  const rest = t.textContent.length - taken.toString().length;
  return titleRoom(part => titleFitsCards(t, r, part) || titleHeld(t, rest + part.length),
    text, taken.toString().length);
}

// whether a title being renamed may come back up to `length` past the limit: a
// title already past it as the rename began (an agent's, or one from before the
// limit) takes typing again up to the length it had then, so a letter taken out of
// it can go back in. a title within the limit as the rename began keeps to the
// limit alone. which of the two the name it began with is gets measured once a
// rename, the first time the limit would hold a key back
function titleHeld(t, length){
  const began = t.titleBegan || "";
  if (length > began.length) return false;
  if (t.titleBeganOver === undefined){
    const all = document.createRange();
    all.selectNodeContents(t);
    t.titleBeganOver = !titleFitsCards(t, all, began);
  }
  return t.titleBeganOver;
}

// the typing limit, on beforeinput in a title being renamed: what would put words
// in is cut to what fits, which for a key is all of it or nothing. deleting, the
// arrows, a selection and every key of the card are not input and go on as ever.
// a word an input method is still composing cannot be held back (the browser does
// not let that input be cancelled); it is fitted as the rest are
function titleLimit(e, t){
  if (!t.isContentEditable || e.defaultPrevented || e.isComposing || !/^insert/.test(e.inputType || "")) return;
  const text = e.data != null ? e.data
    : e.dataTransfer ? e.dataTransfer.getData("text/plain")
    : /^insert(LineBreak|Paragraph)$/.test(e.inputType) ? "\n" : "";
  if (!text) return;
  const r = (typeof e.getTargetRanges === "function" && e.getTargetRanges()[0]) || null;
  const room = titleRoomAt(t, text, r);
  if (room === text) return;
  e.preventDefault();
  if (room) document.execCommand("insertText", false, room);
}

// the phone's keyboard sends the Return a title has just taken on to whatever holds the
// focus once the key's handler is over, and the title's Enter moves the focus to the
// reply box, so the reply box would take it as a new line. the line break that follows
// the key is refused, for the moment it takes to arrive
function swallowEnterInput(){
  const refuse = (e) => { if (/^insert(LineBreak|Paragraph)$/.test((e).inputType)) e.preventDefault(); };
  document.addEventListener("beforeinput", refuse, true);
  setTimeout(() => document.removeEventListener("beforeinput", refuse, true), 100);
}

// a just-created card: the cursor starts in the title; Enter saves the name
// and drops the cursor into the message input. keepOnLeave is the Mac board's new
// card: with no name typed the box stays open when the window itself loses the focus
// (the reader switched to another app, which also blurs the box), so the name can be
// typed on coming back. a click or key of the reader's own inside the page still
// closes it as before, and so does a name already typed
function editTitle(id, opts){
  opts = opts || {};
  const el = els[id]; if (!el) return;
  const t = el.titleEl, old = t.textContent;
  el.cycleStop = false;   // naming the card is a new start, not the loop's card stop
  t.setAttribute("contenteditable", "plaintext-only");
  // the phone's grey guess at the rest of a word is drawn inside the line after the
  // fit has measured it, and can carry the word on to a third line, so the title
  // asks for none. the keyboard reads this as the focus arrives, so it comes first
  t.setAttribute("writingsuggestions", "false");
  if (old === "…") t.textContent = "";
  t.titleBegan = t.textContent;
  t.titleBeganOver = undefined;
  // a title cut at its second line shows every line while it is renamed (fitTitle);
  // what would be typed or pasted is held to two lines, or for a title already past
  // them to the length it began with (titleHeld)
  fitTitle(t);
  if (!t.titleLimited && typeof t.addEventListener === "function"){
    t.titleLimited = true;
    t.addEventListener("beforeinput", e => titleLimit(e, t));
  }
  // a click edits in place with the caret where you click; other entries (new card, tab) focus and select all
  if (!opts.fromClick){
    t.focus();
    if (t.textContent){
      const range = document.createRange();
      range.selectNodeContents(t);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
    }
  }
  let inputSeen = false;
  t.oninput = () => {
    fitTitle(t);
    reportTyping(id);   // a name being typed holds the card as words in its box do (a card's typing hold)
    if (inputSeen) return;
    inputSeen = true;
    try { window.phoneHistory?.note("stage", { stage: "title-input", box: id,
      inputReady: t.isConnected && t.isContentEditable, active: document.activeElement === t }); } catch (_) {}
  };
  const end = () => { t.removeAttribute("contenteditable"); t.onkeydown = null; t.onblur = null; t.oninput = null; };
  const commit = () => {
    const name = t.textContent.trim();
    end();
    if (name && name !== old){
      t.textContent = name;
      if (el.tocTitle) el.tocTitle.textContent = name;
      // focus is leaving the title, by Tab, Enter or a click away, and a name
      // crossing into or out of Omni sweeps the card over in the same moment
      omniRetitleCard(id, old, name);
      madeUpShown.delete(standReal(id));   // a name typed over a made-up one is the card's
      handMadeTyped(id);
      fetch("/title?box=" + encodeURIComponent(id), { method: "POST", body: name })
        .then(() => poll()).catch(() => {});
    } else if (!name && !old){
      // naming walked away from: a made-up name, shown at once, and the board asked to give the
      // card that one (madeUpName)
      const made = madeUpName();
      t.textContent = made;
      if (el.tocTitle) el.tocTitle.textContent = made;
      madeUpHold(standReal(id), made);
      fetch("/title?box=" + encodeURIComponent(id) + "&pick=" + encodeURIComponent(made), { method: "POST" })
        .then(() => poll()).catch(() => {});
    } else t.textContent = old;
    fitTitle(t);
  };
  t.onkeydown = e => {
    // a key an input method takes is the name's own (imeKey): its Enter does
    // not save the name, nor its Escape throw it away
    if (imeKey(e)){ e.stopPropagation(); return; }
    // control+shift+enter keeps the name as Enter does, then goes on to the
    // page's own control+shift+enter, the move to the card that most recently
    // started waiting. control+enter alone is the system's
    if (bareControlEnter(e)) return;
    if (controlShiftEnter(e)){ commit(); el.ta.focus(); return; }
    // the name keeps the keys it is typed with; a command of the page's goes on
    if (!pageChord(e)) e.stopPropagation();
    // Enter saves the name and goes to the box; on the phone the line break its
    // keyboard sends after the key is refused before the box takes the focus
    if (e.key === "Enter" && !e.altKey){ e.preventDefault(); if (!keyboardTitle) swallowEnterInput(); commit(); el.ta.focus(); }
    else if (keyboardTitle && e.key === "Tab"){ e.preventDefault(); commit(); if (e.shiftKey) cardStop(el); else el.ta.focus(); }
    else if (e.key === "Escape"){
      if (!old && !t.textContent.trim()) commit();
      else { end(); t.textContent = old; fitTitle(t); }
      if (keyboardTitle) el.ta.focus();
    }
  };
  t.onblur = () => {
    if (!t.isContentEditable) return;
    const nameless = (!old || old === "…") && !t.textContent.trim();
    if (opts.keepOnLeave && nameless && !document.hasFocus() && document.activeElement === t) return;
    commit();
  };
}

// Tab on a card walks three stops and no others: the title, the box the reader types
// in, and the card itself with nothing focused (so the card's keys act on it), and
// round again, with shift Tab walking them the other way: title, card, box. the
// buttons of the top row, the plus and the send arrow keep their clicks, taps and own
// keys and are only no longer stops. with nothing focused, or on any spot of the card
// that is not a stop, the card is where the reader is: shift Tab lands on the box, and
// Tab lands on the title, except on a card that already has a title when the reader
// has just come to it (opened, or a click on its reply or bare face), where the first
// Tab lands on the box: a card being revisited is not renamed, while a card just made
// starts with the caret in its title and so follows the loop from there. a card the
// loop itself left (cardStop) is still the loop's third stop, and its Tab goes on to
// the title. out of the title the page makes the move itself (editTitle on the desktop,
// the Tab listener ahead of it on the phone). answers true when it moved the focus;
// toBox is how the page puts the caret in the box
function cardTab(e, id, toBox){
  if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return false;
  const el = els[id];
  if (!el || el.titleEl.contains(e.target)) return false;
  e.preventDefault();
  const inBox = el.field.focused();
  const inLoop = el.cycleStop;   // the loop left the card here, with nothing since
  el.cycleStop = false;
  if (inBox && !e.shiftKey) cardStop(el);
  else if (!inBox && e.shiftKey) toBox(el);
  else if (!inBox && !inLoop && cardTitled(el)) toBox(el);
  else if (el.titleEl.isContentEditable) el.titleEl.focus();
  else editTitle(id);
  return true;
}

// a card has a title when its name is not empty. the board makes a new card with an
// empty title (the server's create), the page shows that as an empty title, and the
// ellipsis is the same empty name editTitle clears when the reader starts naming
function cardTitled(el){
  const name = el.titleEl.textContent.trim();
  return name !== "" && name !== "…";
}

// the card itself: whatever holds the focus lets go of it and nothing is focused, so
// the card's keys act on the card as they do after a click on its bare face. a title
// being renamed keeps its name as it blurs (editTitle's blur) and drops its
// selection; a half-typed message stays in the box. the card is marked as left by the
// loop, so the next Tab goes on to the title (see cardTab)
function cardStop(el){
  el.cycleStop = true;
  const live = document.activeElement;
  if (live && typeof live.blur === "function" && live !== document.body) live.blur();
  if (live === el.titleEl) getSelection().removeAllRanges();
}

// the reader comes to the card afresh: it is shown again (each page's select, on
// coming back to it from another card too) or pressed with the pointer or a finger.
// a card stop the loop left behind is forgotten, so the first Tab on a card with a
// name lands in the box again (cardTab)
function cardTabAfresh(el){
  if (el) el.cycleStop = false;
}

// a key typed in a text field, a list or a dialog is that control's own, and
// Tab out of it is never taken from it
function cardTabOwned(target){
  return cardShortcutEditing(target) || (!!target && typeof target.closest === "function" &&
    !!target.closest("select, summary, dialog, [role='dialog'], [role='menu'], [role='listbox']"));
}

// Tab from anywhere else on the page goes the way it goes from a button on the
// card: the focus is nowhere after a load, a click on the answer, on bare card or
// on a ticket, or with Home just left; or it sits on a button outside the card,
// which a shut menu hands it back to. the browser's own Tab would start from where
// the reader last clicked and stop on the plus before the text box. the page asks
// this only while the card on screen holds the keys, and a text field keeps its Tab
function cardTabAway(e, id, toBox){
  const el = els[id];
  if (!el || el.box.contains(e.target) || cardTabOwned(e.target)) return false;
  return cardTab(e, id, toBox);
}

// nothing on a card but its text box and its title is a Tab stop: the buttons of
// the top row, the plus, the send arrow, and what the card draws later (links in
// an answer, copy buttons, the tray's and the sent panel's controls), which is
// quieted as it arrives. they keep their clicks, taps and own keys
const CARD_STOPS = "a[href], area[href], button, input, select, summary, textarea";
function quietStops(el){
  const keeps = n => n === el.titleEl || n === el.ta || !!(n.closest && n.closest(".cm-editor"));
  const quiet = root => {
    if (root.nodeType !== 1) return;
    for (const n of [root, ...root.querySelectorAll(CARD_STOPS)])
      if (n.matches(CARD_STOPS) && !keeps(n)) n.tabIndex = -1;
  };
  quiet(el.box);
  new MutationObserver(list => {
    for (const m of list) for (const n of m.addedNodes) quiet(n);
  }).observe(el.box, { childList: true, subtree: true });
}

// ---- the response's caret and the card's three places ---------------------------
// the response takes a caret the reader moves and selects with and never types
// with. while the caret stands in it the answer is editable, so the browser draws
// its own caret there and every key it has for text is the system's own: shift
// with the arrows, with option a word at a time and with command to a line's or
// the answer's ends, command+a for the answer alone, command+c. nothing typed,
// pasted, dropped, cut, deleted, formatted or undone changes the answer (each
// beforeinput is refused, and so is a cut), no on-screen keyboard is asked for,
// and the answer is plain prose again the moment the caret leaves it
const REPLY_CARET = { contenteditable: "true", inputmode: "none", spellcheck: "false", autocorrect: "off",
  autocapitalize: "off", writingsuggestions: "false", role: "textbox", "aria-multiline": "true",
  "aria-readonly": "true" };

let replyCaretCard = null;   // the card whose answer was last made editable

// the caret into the card's response: where it stood when the reader last left the
// answer, or else at the first line on show (replyCaretStart)
function replyCaret(el){
  const r = el.reply;
  readOnlyReply(el);
  el.cycleStop = false;   // a place the reader chose, not the loop's card stop
  // a card hidden with the caret in its answer can lose the focus with no blur
  // to say so; its answer is made plain here instead
  if (replyCaretCard && replyCaretCard !== el) replyCaretOff(replyCaretCard);
  replyCaretCard = el;
  for (const [name, value] of Object.entries(REPLY_CARET)) r.setAttribute(name, value);
  r.focus({ preventScroll: true });
  const kept = el.replyMark;
  const at = kept && r.contains(kept.startContainer) && r.contains(kept.endContainer) ? kept : replyCaretStart(el);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(at);
}

// the first line of the answer the reader can see: its first letter when the answer
// has not been scrolled, else the line under the top of the scroller, read at the
// start of the prose's own column. a caret between the answer's blocks rather than
// in its words has no spot of its own to be drawn at (the Mac board's block caret
// is drawn off that spot), so the head is the first letter and not the edge
function replyCaretStart(el){
  const r = el.reply, view = el.replyview;
  const head = document.createRange();
  head.selectNodeContents(r);
  head.collapse(true);
  const words = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
  for (let t = words.nextNode(); t; t = words.nextNode()){
    const at = t.data.search(/\S/);
    if (at >= 0){ head.setStart(t, at); head.collapse(true); break; }
  }
  if (!view || view.scrollTop < 1 || typeof document.caretRangeFromPoint !== "function") return head;
  const vr = view.getBoundingClientRect(), rr = r.getBoundingClientRect(), cs = getComputedStyle(r);
  const x = rr.left + (parseFloat(cs.paddingLeft) || 0) + 1;
  const step = (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 24) / 2;
  for (let y = Math.max(vr.top, rr.top) + step; y < vr.bottom; y += step){
    const at = document.caretRangeFromPoint(x, y);
    if (at && r.contains(at.startContainer)) return at;
  }
  return head;
}

// the answer kept as it is while its caret stands in it, wired the first time the
// caret goes in. a word an input method is composing cannot be refused (the
// browser does not let that input be cancelled), so the answer is put back as it
// was once the word ends. where the caret stands is kept as it moves, for the next
// time the reader comes back (by the time the answer hears its blur the focus has
// taken the selection along). leaving the answer takes the editing off again; a
// window put behind another keeps the caret, as a text field does
let replyCaretKept = false;
function readOnlyReply(el){
  const r = el.reply;
  if (!replyCaretKept){
    replyCaretKept = true;
    document.addEventListener("selectionchange", () => {
      const on = replyCaretCard, sel = getSelection();
      if (on && document.activeElement === on.reply && sel.rangeCount && on.reply.contains(sel.getRangeAt(0).startContainer))
        on.replyMark = sel.getRangeAt(0).cloneRange();
    });
  }
  if (r.readOnlyKept) return;
  r.readOnlyKept = true;
  r.addEventListener("beforeinput", e => { if (r.isContentEditable) e.preventDefault(); });
  r.addEventListener("cut", e => { if (r.isContentEditable) e.preventDefault(); });
  let before = null;
  r.addEventListener("compositionstart", () => { if (r.isContentEditable) before = r.innerHTML; });
  r.addEventListener("compositionend", () => {
    const html = before;
    before = null;
    if (html !== null) setTimeout(() => { if (r.innerHTML !== html) r.innerHTML = html; });
  });
  r.addEventListener("blur", () => {
    if (!r.isContentEditable || document.activeElement === r || !document.hasFocus()) return;
    replyCaretOff(el);
  });
}
function replyCaretOff(el){
  for (const name of Object.keys(REPLY_CARET)) el.reply.removeAttribute(name);
}

// control+option+up and down move between the card's three places, the order they
// stand in from the top: the title, the response and the typing box. up goes from
// the box to the response to the title, down comes back, and the keys stop at
// either end. with nothing focused, or on a spot of the card that is none of the
// three (a button, a link), the reader stands between the response and the box:
// up lands in the response and down in the box. the title is opened as Tab opens
// it (editTitle) and the box takes the caret as the page's Tab puts it there
// (toBox); leaving the title keeps its name and leaving the box keeps a half-typed
// message, as Tab does. a response the page has put off the card (cardAnswerOff)
// is the response's place while it is there. answers true when it moved the focus
function cardPlace(id, step, toBox){
  const el = els[id];
  if (!el) return false;
  const off = typeof cardAnswerOff === "function" ? cardAnswerOff(id) : null;
  const live = document.activeElement;
  const answer = !!live && (off ? off.holds(live) : live === el.reply);
  const at = live && el.titleEl.contains(live) ? 0 : answer ? 1 : el.field.focused() ? 2 : 1.5;
  const to = at === 1.5 ? (step < 0 ? 1 : 2) : at + step;
  if (to < 0 || to > 2 || to === at) return false;
  if (to === 0){
    if (el.titleEl.isContentEditable) el.titleEl.focus();
    else editTitle(id);
  } else if (to === 1){
    if (off) off.go();
    else replyCaret(el);
  } else toBox(el);
  return true;
}

// after a send, move to the next YELLOW card: one awaiting the reader's read, never a
// green working card or a grey queued one. opts go to select as they are; the
// desktop asks for focus. answers with the card it landed on, or nothing when
// there was none to land on
function jumpNextYellow(fromId, opts, source){
  if (!lastState) return;
  // stay inside the tab being looked at: sending from doing must never land on
  // a deferred or done card. the list is its real order, never one with the
  // card just sent on held in its place (heldCards), and a page that hands its
  // own list hands that one too
  const p = (source || viewPool(lastState, true)).filter(b =>
    !b.done && !(b.writing || b.bg) && b.ball === "you" && b.id !== fromId);
  if (!p.length) return;
  // the send should land on the card that most recently started waiting on the
  // reader, not the one that has waited longest. agentTs is written in the same breath as the turn
  // going back to the reader, so it marks when a card became the reader's to read; ts moves on
  // the reader's own sends and on progress notes too, so it cannot mean that. a card the
  // agent has never answered has only its own ts to age by, and one carrying
  // neither stamp cannot be aged, so it sorts last instead of posing as the
  // newest thing here (waitingSince reads it as the oldest, which is how the list
  // sorts it, and the jump asks for the other end). the filter above already
  // made a fresh array, so nothing else sees this sort, and equal stamps keep the
  // list's own order. the reader's choice of newest first (waitNewestFirst) turns
  // the list over by stamp only, so equal stamps stand as they did and the card
  // this lands on is the same
  const listOrder = new Map(p.map((b, i) => [b.id, i]));
  const startedWaiting = (b) => b.agentTs || b.ts || 0;
  p.sort((a, b) => startedWaiting(b) - startedWaiting(a) || listOrder.get(a.id) - listOrder.get(b.id));
  select(p[0].id, opts);
  return p[0].id;
}

// ---- older replies --------------------------------------------------------------------
// the card steps back through its past agent replies and returns toward live:
// the desktop on control shift up and down, the phone on the two arrows in the
// card's top bar. While an older reply shows, dataset.raw keeps holding the
// live text, so apply()'s rewrite guard leaves the view alone across polls; an
// actual new reply changes the raw, which drops the cached history and snaps
// the card back to live.
const histCache = {};   // box id -> promise of past agent replies, oldest first, live excluded
let hist = null;        // {id, step, list} while an older reply shows; step 1 = one back from live
// what a history request that failed answers with. Every caller that only
// walks the list sees the empty list it always saw, and a caller that has to
// tell "nothing older" apart from "could not find out" compares against this
// exact list: a request that failed says nothing about the card, so it must
// not be read as the card having no older replies
const HIST_UNKNOWN = Object.freeze([]);

// the pages this card's arrows can step back to, oldest first. The board
// answers it whole: only final replies, the live page already left out, and
// its length is the olderReplies count the card was sent with. Which rows are
// pages of a history, and which one the card is on, are decided in the one
// place that can be right about both, so a page never has to filter a window
// of mixed rows or guess the live page by matching its text
function histList(id){
  if (!histCache[id]){
    let request;
    request = fetch("/history?box=" + encodeURIComponent(id))
      .then(x => {
        if (!x.ok) throw new Error("history request failed");
        return x.json();
      })
      .then(r => {
        const replies = r.replies || [];
        // what each of those replies was given, and when each was completed,
        // one entry per reply and in the same order. it is carried ON the list
        // rather than in a cache beside it, so it cannot outlive the list: every
        // place that drops this card's cached history drops the batches in the
        // same breath. every caller that only walks the replies still gets
        // exactly the array of strings it always got, and a board too old to
        // send the entries leaves the list bare, which reads as unknown
        // everywhere rather than as a batch of none
        const meta = r.replyMeta;
        if (Array.isArray(meta) && meta.length === replies.length) replies.meta = meta;
        return replies;
      })
      .catch(() => {
        // A newer card version may already own this slot. An older rejection
        // must clear only its own failed request, then a later sync can retry.
        if (histCache[id] === request) delete histCache[id];
        return HIST_UNKNOWN;
      });
    histCache[id] = request;
  }
  return histCache[id];
}

function histExit(id){
  const was = hist && hist.id === id;
  if (was) hist = null;
  const el = els[id];
  if (!el) return;
  el.box.classList.remove("histview");
  el.histPos.textContent = "";
  el.histUp.disabled = false;
  el.histDown.disabled = true;
  if (was){
    replyDraw(el, stateBoxOf(id), el.reply.dataset.raw);
    scrollCardTop(el);   // the answer's own scroller back to its top
    // back on the live reply, so the panel over it is the live reply's own batch
    // again. the card is read out of the state the page is holding rather than
    // remembered from the step away, so a reply that landed while an older page
    // was being read is the one that comes back
    syncAnswered(el, liveAnswered(stateBoxOf(id)));
  }
}

async function histStep(id, dir){   // +1 steps older, -1 steps back toward live
  if (!id || !els[id]) return;
  const list = await histList(id);
  if (id !== selectedId || !els[id] || !list.length) return;   // card changed or nothing older
  const cur = hist && hist.id === id ? hist.step : 0;
  const step = Math.min(Math.max(cur + dir, 0), list.length);
  if (step === cur) return;
  if (!step){ histExit(id); return; }
  hist = { id, step, list };
  const el = els[id];
  histDraw(el, id, list, step);
  scrollCardTop(el);   // the answer's own scroller back to its top
  // this page's own batch, so an older answer is read with the messages it was
  // actually given and never with the live card's
  syncAnswered(el, histAnswered(list, step));
  el.box.classList.add("histview");
  el.histPos.textContent = (list.length - step + 1) + " of " + (list.length + 1);
  el.histUp.disabled = step >= list.length;
  el.histDown.disabled = false;
}

// the older page on show, drawn again in place when only the cards it names have changed since it
// was drawn: a card it names renamed, or given a title it waited on. the messages over it follow
// the same way (syncAnswered). the page is not stepped, scrolled or marked again
function histFollow(id){
  const el = els[id];
  if (!hist || hist.id !== id || !hist.list || !el) return;
  const { list, step } = hist;
  const refs = histRefs(list, step, stateBoxOf(id)?.project);
  if ((el.reply.dataset.refs || "") !== refsKey(refs)) histDraw(el, id, list, step);
  syncAnswered(el, histAnswered(list, step));
}
// an older page drawn into the answer: its words with the cards they name, and the steps it took
// (the board's replyMeta for it), read only. a page of steps alone draws the line and no words
function histDraw(el, id, list, step){
  const refs = histRefs(list, step, stateBoxOf(id)?.project);
  const meta = list.meta && list.meta[list.length - step];
  const steps = stepsOf(meta);
  el.reply.innerHTML = steps && steps.alone ? "" : fmt(list[list.length - step], refs);
  el.reply.dataset.refs = refsKey(refs);
  stepsRow(el, id, (meta && meta.id) || "page" + (list.length - step), steps, true);
}

// ---- the work clock --------------------------------------------------------------------
// a working card shows how long it has worked, as a clock, from the moment it turns
// green: hours, a colon and two-digit minutes ("0:00", "0:47", "1:05"), the hours
// running on past 24 for a card green a day or more ("33:57"). it stands in the
// ticket's time slot, in the list and the pinned strip, and in the card's own top bar
// (the card's clock, below), on the board and the phone alike, and counts from the
// moment the board says the card turned green (its greenTs).
// the board moves greenTs back by the time the card has worked before, so the
// clock shows the time worked in all, every phase and handoff added up; a card
// that drops out of green and turns green again carries on from that total. a card
// the board gives no greenTs counts from when this page first drew it working
// (spinSeen), so it too starts at 0:00. a card the board holds while
// only a dropped network keeps it green (greenStop) shows the same total standing still.
// the ticket and the card's own clock draw that one clock from that one function
// (spinGlyph and clockText), so they can never read differently.
// one timer serves every clock on the page and runs only while one is on show
// (syncSpinner): it wakes on each half second of the wall clock, writes the minutes
// that have turned (spinStamp) and switches every colon on for the first half of the
// second and off for the second half (spinBlink), so all the colons on the page blink
// together, once a second, with no fade. nothing runs while the page is hidden (the
// window closed, minimized or covered) or is the Mac's narrow view's other page
// (macPhoneInactive): the clocks are written afresh and the timer starts again the
// moment it is shown (visibilitychange and macphoneview, below, and every draw).
// SPIN_FRAMES and SPIN_STEP_MS are no working card's any more: the restart cover
// and the update panel turn them on timers of their own
const SPIN_FRAMES = ["|","/","-","\\"];   // the classic terminal spinner, bolder than braille dots
const SPIN_STEP_MS = 180;
const CLOCK_BLINK_MS = 500;   // the colon is on for the first half of each second and off for the second
let spinTimer = null, spinNow = 0, spinHooked = false;
// whether the list's green tickets are on show, so their clocks move: always on the board, whose
// list is always out; the phone says, so a shut list's tickets keep no timer running (its open draws
// each ticket's clock afresh)
let spinRowsShown = () => true;
function spinRowsWhen(shown){ spinRowsShown = shown; }
const spinSeen = new Map();     // card id -> when this page first drew it working, in seconds (no greenTs)
const spinGreen = new Map();    // card id -> the greenTs its last reading carried
const spinStop = new Map();     // card id -> the greenStop its last reading carried, while it is held
const spinCards = new Set();           // the card clocks that are on (setCardSpinner)
const spinColons = new Set();          // the colons drawn (clockText), which the timer switches
function spinNote(b){
  if (!b || !b.id) return;
  if (typeof b.greenTs === "number"){
    if (b.greenTs > 0) spinGreen.set(b.id, b.greenTs);
    else spinGreen.delete(b.id);
    // a card green only for workers a dropped network stopped is held: its clock stands at the moment the board
    // held it, and counts again from there once a reading comes with no such moment
    if (b.greenTs > 0 && typeof b.greenStop === "number" && b.greenStop > 0) spinStop.set(b.id, b.greenStop);
    else spinStop.delete(b.id);
  }
}
// the time a card has been green, as a clock: hours, a colon and two-digit
// minutes ("0:00", "0:47", "1:05", "12:30"), the hours running on past 24 for a
// card green a day or more ("25:10"). empty when the card has no start to count
// from. a start a moment ahead of this device's clock (the phone's clock and the
// Mac's never quite agree) reads 0:00. since and now are seconds
function greenClock(since, now){
  if (!since || !(since > 0)) return "";
  const sec = Math.max(0, now - since);
  const min = Math.floor(sec / 60);
  return Math.floor(min / 60) + ":" + String(min % 60).padStart(2, "0");
}
// the clock every clock is read from: the one the last tick took, so a row and
// a card drawn between ticks still agree, and the present while no timer runs
function spinClock(){ return spinTimer != null && spinNow ? spinNow : Date.now(); }
// what a green card's time slot shows, on its ticket and in its own top bar alike
function spinGlyph(id, b){
  spinNote(b);
  return greenClock(spinGreen.get(id), spinStop.get(id) || spinClock() / 1000) || spinSeenClock(id);
}
// a working card the board gave no greenTs: counted from when this page first drew it working
function spinSeenClock(id){
  if (!spinSeen.has(id)) spinSeen.set(id, spinClock() / 1000);
  return greenClock(spinSeen.get(id), spinClock() / 1000);
}
// a clock is drawn as its hours, a colon of its own and its minutes, so that the
// colon alone can blink (.colon.off in the style sheet) while the digits stay where
// they are; the colon keeps its room when it is off. a colon is drawn on or off as
// the colons already on the page are (colonLit, from the wall clock), so all of
// them blink together, whenever each was drawn, and the timer switches them all at
// once (spinBlink). the minutes and hours are written into their text nodes, so
// the colon is never drawn again when a minute turns. a time since the last message
// ("5m") is plain text.
// kept in step with page.html, which loads no card-logic.js
const CLOCK_TEXT = /^(\d+):(\d\d)$/;
function colonLit(){ return Date.now() % 1000 < CLOCK_BLINK_MS; }
function colonSync(colon){
  spinColons.add(colon);
  colon.classList.toggle("off", !colonLit());
}
function clockText(el, text){
  const clock = CLOCK_TEXT.exec(text);
  if (!clock){
    if (el.firstElementChild || el.textContent !== text) el.textContent = text;
    return;
  }
  const colon = el.firstElementChild;
  if (colon && colon.classList.contains("colon") && el.childNodes.length === 3){
    const hours = colon.previousSibling, minutes = colon.nextSibling;
    if (hours.data !== clock[1]) hours.data = clock[1];
    if (minutes.data !== clock[2]) minutes.data = clock[2];
    return;
  }
  const blink = h("span", "colon", ":");
  el.textContent = "";
  el.appendChild(document.createTextNode(clock[1]));
  el.appendChild(blink);
  el.appendChild(document.createTextNode(clock[2]));
  colonSync(blink);
}
// every colon on the page on or off with the wall clock's half second; one gone from the page is let go
function spinBlink(){
  const lit = colonLit();
  for (const colon of spinColons){
    if (!colon.isConnected){ spinColons.delete(colon); continue; }
    if (colon.classList.contains("off") === lit) colon.classList.toggle("off", !lit);
  }
}
function spinCardId(el){
  const box = el.closest("article.box");
  return box && box.id ? box.id.slice(4) : "";
}
// forget every card that no longer works, then write the clock of
// each one that does. a card the board still reports green counts as working
// even while no row or card on the page shows it. this walks every card the
// board holds, so it runs when the page draws (syncSpinner), which is the only
// time a card can stop working; the timer's ticks write the clocks alone (spinStamp).
// each green card's reading is noted here too, so a row the page did not draw again
// still counts from the date the board gives now
function spinRefresh(){
  const rows = document.querySelectorAll("#tiklist .trow.working");
  const live = new Set();
  for (const r of rows) live.add(r.dataset.id);
  for (const c of spinCards) live.add(spinCardId(c));
  if (typeof lastState !== "undefined" && lastState && lastState.boxes){
    for (const b of lastState.boxes) if (ticketGreen(b)){ live.add(b.id); spinNote(b); }
  }
  for (const id of [...spinSeen.keys()]) if (!live.has(id)) spinSeen.delete(id);
  for (const id of [...spinGreen.keys()]) if (!live.has(id)) spinGreen.delete(id);
  spinStamp(spinRowsShown() ? rows : []);
}
// the clock in each green row's time slot and in each green card's top bar, and nothing else.
// clockText writes only digits that changed, so a tick between two minutes writes nothing
function spinStamp(rows = spinRowsShown() ? document.querySelectorAll("#tiklist .trow.working") : []){
  for (const r of rows){
    const age = r.querySelector(".tage");
    if (!age || !r.dataset.id) continue;
    clockText(age, spinGlyph(r.dataset.id));
  }
  for (const c of spinCards){
    const id = spinCardId(c);
    if (id) cardPaint(c, spinGlyph(id));
  }
}
// the marks of the card's top bar slide, they never jump, when the room the clock takes changes: it comes
// in the seat of the mark it replaces, which is wider, goes again, or gains a digit at ten hours, and
// the bar's grid moves every mark on its right by the difference. each mark is put back where it was
// drawn, by its own translate (the independent property, so no transform is written), and eased to where
// the grid has put it, over TOP_SLIDE_MS on the --gentle curve of card-tokens.css. a mark already sliding
// starts from where it is drawn, so a second change turns it round without a jump. the marks on the
// clock's left do not move, so they are not touched, and in Doing, where the clock is in the last seat,
// the arrows are what stands on its right and they are held at the end of the bar. reduced motion gets
// the jump. the pages draw the marks in the bar's own children: the cross, the moon, the cloud and the sun
const TOP_SLIDE_MS = 440;
const TOP_SLIDE_EASE = "cubic-bezier(.42,.06,.38,1)";
const TOP_MARKS = ":scope > .xbtn, :scope > .arcbtn, :scope > .dockbtn, :scope > .sunbtn";
const topSlides = new Map();   // mark -> the slide it is running
function slideTopMarks(spin, change){
  const bar = typeof spin.closest === "function" ? spin.closest(".topbar") : null;
  const marks = bar && bar.getClientRects().length ? [...bar.querySelectorAll(TOP_MARKS)] : [];
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!marks.length || still || typeof marks[0].animate !== "function"){ change(); return; }
  const drawn = marks.map(m => m.getBoundingClientRect().left);
  for (const m of marks){
    const running = topSlides.get(m);
    if (running){ running.cancel(); topSlides.delete(m); }
  }
  change();
  marks.forEach((m, i) => {
    const by = drawn[i] - m.getBoundingClientRect().left;
    if (!(Math.abs(by) > .01)) return;
    const slide = m.animate([{ translate: by + "px 0" }, { translate: "0 0" }], { duration: TOP_SLIDE_MS, easing: TOP_SLIDE_EASE });
    topSlides.set(m, slide);
    slide.onfinish = slide.oncancel = () => { if (topSlides.get(m) === slide) topSlides.delete(m); };
  });
}
// the card's clock: its digits as its own children, in its own class (.timed,
// card-tokens.css), so that its colon can blink. a clock that takes another room,
// a digit more at ten hours, or its first room as it comes on, slides the marks
// beside it (slideTopMarks)
function cardPaint(spin, text){
  const room = spin.classList.contains("on") && (spin.dataset.f || "").length !== text.length;
  const paint = () => {
    if (spin.dataset.f !== text) spin.dataset.f = text;
    spin.classList.add("timed");
    clockText(spin, text);
  };
  if (room) slideTopMarks(spin, paint); else paint();
}
function spinShown(){ return !document.hidden && !globalThis.macPhoneInactive; }
// a clock on show: a green card's clock in its top bar, or a green ticket's while the list is out
function spinWanted(){
  for (const c of spinCards) if (!c.isConnected) spinCards.delete(c);
  return spinCards.size > 0 || !!(spinRowsShown() && document.querySelector("#tiklist .trow.working .tage"));
}
function spinTick(){
  spinTimer = null;
  if (!spinShown() || !spinWanted()) return;
  spinNow = Date.now();
  spinStamp();
  spinBlink();
  spinTimer = setTimeout(spinTick, CLOCK_BLINK_MS - Date.now() % CLOCK_BLINK_MS);
}
function syncSpinner(){
  if (!spinHooked){
    spinHooked = true;
    // back on show: the clocks written afresh and the timer started again
    if (typeof document.addEventListener === "function") document.addEventListener("visibilitychange", syncSpinner);
    if (typeof addEventListener === "function") addEventListener("macphoneview", syncSpinner);   // the Mac's narrow view switched (mac-phone-view.js)
  }
  const run = spinShown() && spinWanted();
  if (run && spinTimer == null){
    spinNow = Date.now();
    spinTimer = setTimeout(spinTick, CLOCK_BLINK_MS - spinNow % CLOCK_BLINK_MS);
  } else if (!run && spinTimer != null){
    clearTimeout(spinTimer); spinTimer = null;
  }
  spinRefresh();
  if (run) spinBlink();
}

// ---- the card's own clock ------------------------------------------------------------
// the list's green ticket has a twin in the card's top bar, in the sun's place: the
// same clock from the same start. it is always in the bar and only its strength
// changes, so it fades in, as the sun's mark fades out, when the card turns green and
// out when the reply comes back. a green card shows it in every section, Done and
// Deferred too, where the person put it while the work ran. makeCardSpinner's frame
// (data-f, drawn by .cardspin::before) is the restart cover's; a card's clock covers it (.timed)
function cardSpinning(b){
  const on = ticketGreen(b);
  if (on) spinNote(b);   // the card's greenTs is what its clock counts from
  return on;
}
function makeCardSpinner(){
  const spin = h("span", "cardspin");
  spin.setAttribute("role", "img");
  spin.setAttribute("aria-label", "working");
  spin.setAttribute("aria-hidden", "true");
  spin.dataset.f = SPIN_FRAMES[0];
  return spin;
}
// the class a paused ticket's fades run by (.pausing, .waking), taken off again once they have run
const pauseTimers = new WeakMap();
function pauseMotion(el, kind, ms){
  const running = pauseTimers.get(el);
  if (running) clearTimeout(running);
  el.classList.remove("pausing", "waking");
  el.classList.add(kind);
  pauseTimers.set(el, setTimeout(() => {
    pauseTimers.delete(el);
    el.classList.remove(kind);
  }, ms));
}
// a paused ticket's fades take longest on the title and the clock, which turn to the softer ink over 780 ms
// after 273 ms, so the class stays a little longer than that
const PAUSE_ROW_MS = 1200;
function pauseRowMotion(row, kind){
  if (!stillMotion()) pauseMotion(row, kind, PAUSE_ROW_MS);
}
// a paused card's clock stands still in a pale green (card-tokens.css, .paused), with no mark beside it: the
// pale digits alone show the pause, and a pause or a wake is a cut of colour, so nothing in the bar moves or
// changes width. a clock that goes out keeps its pale as it fades. the screen reader says "Paused" where the
// clock said "working"
function setCardSpinner(spin, on, paused = false){
  if (!spin) return;
  const wasOn = spin.classList.contains("on"), wasPaused = spin.classList.contains("paused");
  const pause = on ? paused : wasOn && wasPaused;
  if (wasOn === on && wasPaused === pause) return;
  if (wasOn !== on){
    if (on){
      const id = spinCardId(spin);
      if (id) cardPaint(spin, spinGlyph(id));
      spinCards.add(spin);
    } else spinCards.delete(spin);
  }
  // a clock takes its room in the bar once it is on, and gives it back when it is not, so the marks beside it slide
  const turn = () => {
    spin.classList.toggle("on", on);
    spin.setAttribute("aria-hidden", on ? "false" : "true");
    spin.classList.toggle("paused", pause);
    spin.setAttribute("aria-label", pause ? "Paused" : "working");
  };
  if (spin.classList.contains("timed")) slideTopMarks(spin, turn); else turn();
}

// ---- quick notes ------------------------------------------------------------------
// a quick note is plain text the person jots down without leaving what they are
// doing. it stands alone unless its words name a card: "card 12", "card12" or
// "c12" attaches it to the card the board numbers 12, the way a date typed into
// a task is picked out of its words. kept here, where both pages can reach it,
// is everything that is not the desktop's pointer corner or its card chip:
// reading a reference out of the text, finding the card it names, what an edit
// does to the attachment, the session that saves as the person types, and the
// overlay itself, so the phone can open the same element once it has a way in.
// hidden in this version: no page builds the overlay or starts a session, and
// the server answers 404 on every quick note route (QUICK_NOTES_ON, server.py).

// the reference: card, card and a space, or c, then the number, standing as a
// word of its own. a letter, digit or underscore on either side makes it part of
// a longer word (abc12, c12b, discard 5) and a dot then a digit part of a longer
// number (c1.2), and neither is read as a card. there is no lookbehind in it, so
// an older phone engine can still read this file.
// the number is the board's card numbering, which is defined elsewhere: ids are
// made in server.py _create_box_record (m plus the next_bid counter kept in
// _migrate, and seeded ids as written in _seed_state), and the figure shown for
// an id is ticketNum in this file (copied in page.html). when that numbering
// changes, this parser, quickNoteCard below, the attach routes in server.py and
// parked/quick-note.js syncQuickNoteChip have to change with it
const QUICK_NOTE_REF = /(^|[^\p{L}\p{N}_])(?:card[ \t\u00a0]*|c)(\d+)(?![\p{L}\p{N}_]|\.\d)/iu;
function quickNoteRef(text){
  const m = QUICK_NOTE_REF.exec(String(text == null ? "" : text));
  return m ? m[2] : null;
}
// the card the board numbers num: the figure ticketNum reads off a card's id,
// m12 for a card made on the board and a seeded numeric id as it is. ids are
// never reused, so two cards share a figure only when a seeded 12 and a made m12
// both stand, and then the one made on the board is the one meant
function quickNoteCard(boxes, num){
  const want = String(num == null ? "" : num);
  if (!want) return null;
  let found = null;
  for (const b of boxes || []){
    if (ticketNum(b.id) !== want) continue;
    if (b.id === "m" + want) return b;
    if (!found) found = b;
  }
  return found;
}
// what one saved edit asks of the note's attachment. before and after are the
// note's words when the attachment was last read and now, card the card it is
// attached to. only a change in the reference acts, so a note attached some
// other way, by an agent later, is left where it is until its words name a card
// of their own. all of it happens silently: the note shows none of it:
//   {attach: id}    the words name a card the note is not attached to yet
//   {detach: true}  the reference that attached it has been deleted
//   {missing: "N"}  the words name a figure no card on the board carries
//   null            nothing to do
// the first reference in the words is the one that counts
function quickNoteAttachStep(before, after, card, boxes){
  const was = quickNoteRef(before), now = quickNoteRef(after);
  if (now === was) return null;
  if (now == null){
    const left = quickNoteCard(boxes, was);
    return left && left.id === card ? { detach: true } : null;
  }
  const hit = quickNoteCard(boxes, now);
  if (!hit) return { missing: now };
  return hit.id === card ? null : { attach: hit.id };
}
// the list the way it is read: the note touched last on top
function quickNotesNewestFirst(notes){
  const seq = n => Number(String((n && n.id) || "").slice(2)) || 0;
  return (notes || []).filter(Boolean).slice()
    .sort((a, b) => (b.updated || 0) - (a.updated || 0) || seq(b) - seq(a));
}
// card id to the notes attached to it, newest first
function quickNotesByCard(notes){
  const out = {};
  for (const n of quickNotesNewestFirst(notes)){
    if (!n.card) continue;
    (out[n.card] || (out[n.card] = [])).push(n);
  }
  return out;
}

const QUICK_NOTE_KEY = "quicknote.current";   // the note being written, per browser
const QUICK_NOTE_SAVE_MS = 600;               // a pause in the typing this long saves it
// the note being written, saved as the person types. one request is out at a
// time and each save sends the words as they are by then, so a slow answer can
// never put older words over newer ones. the first save is the one that makes
// the note, so a note nobody typed in is never stored, and a note emptied and
// put away is removed rather than kept blank. words that could not be saved are
// never overwritten from the board: they stay on screen and go again with the
// next save. deps: fetch, storage (a localStorage), boxes() (the cards the
// board holds now), schedule(fn, ms) and cancel(id) (a timer)
function quickNoteSession(deps){
  const s = { id: null, text: "", saved: "", card: null, status: "", notes: [], onChange: null };
  let readFrom = "", timer = null, chain = Promise.resolve();
  const changed = () => { if (typeof s.onChange === "function") s.onChange(s); };
  const recall = () => { try { return deps.storage.getItem(QUICK_NOTE_KEY); } catch (e){ return null; } };
  const remember = id => {
    try {
      if (id) deps.storage.setItem(QUICK_NOTE_KEY, id);
      else deps.storage.removeItem(QUICK_NOTE_KEY);
    } catch (e){}
  };
  // one step at a time, in the order asked; a step that throws never stops the
  // ones queued behind it
  const run = step => (chain = chain.then(step).catch(() => {}));
  const unsaved = () => (s.id == null ? s.text.trim() !== "" : s.text !== s.saved);
  async function post(url, body){
    const init = { method: "POST" };
    if (body != null) init.body = body;
    const r = await deps.fetch(url, init);
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || !data.ok) throw new Error((data && data.error) || "status " + r.status);
    return data;
  }
  async function load(){
    const r = await deps.fetch("/quicknotes", { cache: "no-store" });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data || !Array.isArray(data.notes)) throw new Error("status " + r.status);
    s.notes = quickNotesNewestFirst(data.notes);
  }
  function show(note){
    s.id = note ? note.id : null;
    s.text = s.saved = readFrom = note ? String(note.text || "") : "";
    s.card = note ? note.card || null : null;
    remember(s.id);
  }
  // a figure no card carries asks nothing, and the note says nothing about it
  async function attachStep(text){
    const step = quickNoteAttachStep(readFrom, text, s.card, deps.boxes());
    if (step && !step.missing){
      const card = step.attach || null;
      await post("/quicknote/attach?id=" + encodeURIComponent(s.id) +
                 (card ? "&card=" + encodeURIComponent(card) : ""));
      s.card = card;
    }
    // read only once acted on, so an attach that failed is tried again next save
    readFrom = text;
  }
  async function saveNow(){
    if (timer != null){ deps.cancel(timer); timer = null; }
    const text = s.text;
    try {
      if (s.id == null){
        if (!text.trim()) return;
        s.status = "saving"; changed();
        const made = await post("/quicknote/new", text);
        s.id = made.note.id;
        remember(s.id);
      } else if (text !== s.saved){
        s.status = "saving"; changed();
        await post("/quicknote/save?id=" + encodeURIComponent(s.id), text);
      }
      s.saved = text;
      await attachStep(text);
      s.status = "saved";
    } catch (e){
      s.status = "failed";
    }
    changed();
  }
  async function dropIfEmpty(){
    if (s.id == null || s.text.trim() || unsaved()) return;
    const id = s.id;
    await post("/quicknote/del?id=" + encodeURIComponent(id));
    s.notes = s.notes.filter(n => n.id !== id);
    show(null);
    s.status = "";
  }
  s.input = text => {
    s.text = String(text == null ? "" : text);
    if (timer != null) deps.cancel(timer);
    timer = deps.schedule(() => { timer = null; run(saveNow); }, QUICK_NOTE_SAVE_MS);
  };
  s.flush = () => run(saveNow);
  // opening: words still waiting go first, then the list is read fresh and the
  // note being written is shown as the board holds it now, which is what lets
  // someone else's later edit to it be seen rather than written over
  s.open = () => run(async () => {
    await saveNow();
    try { await load(); } catch (e){ s.status = "failed"; changed(); return; }
    if (!unsaved()){
      const want = s.id || recall();
      show((want && s.notes.find(n => n.id === want)) || null);
    }
    changed();
  });
  s.openNote = id => run(async () => {
    await saveNow();
    if (unsaved()){ changed(); return; }
    if (id !== s.id){ try { await dropIfEmpty(); } catch (e){} }
    try { await load(); } catch (e){ s.status = "failed"; changed(); return; }
    const note = s.notes.find(n => n.id === id);
    if (note) show(note);
    changed();
  });
  s.close = () => run(async () => {
    await saveNow();
    try { await dropIfEmpty(); } catch (e){}
    changed();
  });
  // walking the notes with no chrome to walk them by: dir 1 is the next older
  // note and -1 the next newer, newest first as the board last read them, and
  // one newer than the newest is a blank note, which is how a new one is
  // started. past the oldest, or newer than a blank note, nothing moves. the
  // words on screen go first, and words that cannot be saved hold the note
  // where it is, so a step can never walk away from them
  s.step = dir => run(async () => {
    await saveNow();
    if (unsaved()){ changed(); return; }
    try { await load(); } catch (e){ s.status = "failed"; changed(); return; }
    const at = s.id == null ? -1 : s.notes.findIndex(n => n.id === s.id);
    const to = at + (dir > 0 ? 1 : -1);
    if (to >= s.notes.length || to < -1 || (to === -1 && s.id == null)){ changed(); return; }
    const next = to >= 0 ? s.notes[to] : null;
    try { await dropIfEmpty(); } catch (e){}
    show(next);
    s.status = "";
    changed();
  });
  return s;
}

// the overlay: one plain card in the middle of the window over a veil that
// covers the board, and on the card nothing but the words and the caret. no
// title, no buttons, no status, no hint: the note is the text area, and the
// card's glass is the whole of its look. built once into host by the page that
// shows it. what comes back opens it, on the note being written or on one note
// by id, pulled out of the rectangle it was pressed from when one is given;
// closes it; and says whether it is open. opts carries what the session needs,
// plus onOpen, onClose, onChange and onMoved for the page's own bookkeeping,
// its keys and its caret above all. nothing runs until a page calls this
function quickNoteOverlay(host, opts){
  const session = quickNoteSession(opts);
  const veil = h("div", "qn-veil");
  veil.setAttribute("aria-hidden", "true");
  const card = h("div", "qn-card qn-glass");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-label", "Quick note");
  const ta = h("textarea", "qn-text");
  ta.setAttribute("aria-label", "quick note");
  card.appendChild(ta);
  veil.appendChild(card);
  host.appendChild(veil);

  let open = false, back = null, downOutside = false;
  // the one mark the card ever wears: while words on it could not be saved,
  // its hairline rim turns the board's warning red, and it goes back the
  // moment a save lands. no words, and nothing that stays once it is true again
  function render(){ card.classList.toggle("failed", session.status === "failed"); }
  session.onChange = () => { render(); if (opts.onChange) opts.onChange(session); };
  function caretEnd(){
    ta.focus();
    const end = ta.value.length;
    if (typeof ta.setSelectionRange === "function") ta.setSelectionRange(end, end);
  }
  // a switch of note puts the board's words in the field; the field takes no
  // typing while that is under way, so nothing typed can land in the gap
  async function settle(step){
    ta.readOnly = true;
    await step;
    ta.readOnly = false;
    if (ta.value !== session.text) ta.value = session.text;
    render();
  }
  // the pull from where it was pressed into the middle, as one short glide
  function pull(from){
    if (!from || typeof card.animate !== "function") return;
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = card.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
    const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
    const scale = Math.min(1, Math.max(.2, from.width / to.width));
    const glide = card.animate([{ transform: "translate(" + dx + "px, " + dy + "px) scale(" + scale + ")", opacity: .6 },
                                { transform: "none", opacity: 1 }],
                               { duration: 220, easing: "cubic-bezier(.42,.06,.38,1)" });
    // a page that draws its own caret over the field placed it while the card
    // was still on its way; it is told once the card has come to rest
    if (glide && glide.finished && opts.onMoved) glide.finished.then(() => opts.onMoved(), () => {});
  }
  async function openOverlay(id, from){
    if (!open){
      open = true;
      back = document.activeElement;
      ta.value = session.text;
      veil.classList.add("open");
      veil.setAttribute("aria-hidden", "false");
      pull(from);
      ta.focus();
      if (opts.onOpen) opts.onOpen();
    }
    await settle(id ? session.openNote(id) : session.open());
    if (open) caretEnd();
  }
  function close(){
    if (!open) return Promise.resolve();
    open = false;
    veil.classList.remove("open");
    veil.setAttribute("aria-hidden", "true");
    if (opts.onClose) opts.onClose();
    const to = back;
    back = null;
    if (to && to.isConnected && typeof to.focus === "function") to.focus({ preventScroll: true });
    else if (card.contains(document.activeElement)) document.activeElement.blur();
    return session.close();
  }

  ta.addEventListener("input", () => session.input(ta.value));
  // the keys are the note's own while it is open: Escape puts it away, and no
  // key goes on to the board it covers. the board's own reply history chord,
  // control shift up and down, walks the notes the way it walks a card's
  // replies: up is the next older note, down the next newer, and down from the
  // newest is a blank note, which is the whole of starting a new one. nothing
  // on the card names it
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape"){ e.preventDefault(); close(); return; }
    const shortcut = cardShortcut(e);
    if (!shortcut || shortcut.action !== "history") return;
    e.preventDefault();
    settle(session.step(shortcut.value)).then(() => { if (open) caretEnd(); });
  });
  // a press that starts and ends on the veil, outside the card, puts it away;
  // a selection dragged out of the card and let go on the veil does not
  veil.addEventListener("pointerdown", e => { downOutside = e.target === veil; });
  veil.addEventListener("click", e => {
    if (downOutside && e.target === veil) close();
    downOutside = false;
  });
  // and focus cannot wander onto the board behind it
  document.addEventListener("focusin", e => {
    if (open && !card.contains(e.target)) ta.focus();
  });
  return { open: openOverlay, close, isOpen: () => open, session, root: veil };
}

// ---- the settings page ---------------------------------------------------------
// the board's own choices on one page, the same one on the desktop board, where
// it is an overlay, and on the phone, where it fills the screen. each page keeps
// its controls in the markup, grouped
// under one element per section carrying data-section and data-label, so every
// control keeps its id and its own wiring; this builds the page around them and
// moves each group into its pane. nothing here reads or writes a setting.
// the width it turns from a column of sections beside the settings to a list
// that opens one section at a time is 989px, the board's own single column width
const SETTINGS_NARROW_PX = 989;
const SETTINGS_NARROW = "(max-width: " + SETTINGS_NARROW_PX + "px)";
// the Mac's page is narrower than that on purpose, so it turns to the list by
// its own, smaller width
const SETTINGS_MAC_NARROW_PX = 600;
const SETTINGS_MARKS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
};
// the Mac page's little mark to the left of each section's name: one line
// drawing to a section, on the same 24 grid and round ends as the marks above
const SETTINGS_ICONS = {
  general: '<path d="M4 7h9.5M18.5 7H20M4 17h1.5M10.5 17H20"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  profile: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.2 18.4c1.4-2.3 3.4-3.4 5.8-3.4s4.4 1.1 5.8 3.4"/>',
  appearance: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.9-.8 1.9-1.7 0-.5-.2-.9-.5-1.3-.3-.4-.4-.8-.4-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.2-4-8-9-8z"/><path d="M7.5 11h.01M10 7.5h.01M14.5 7.5h.01"/>',
  editor: '<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/><path d="M14.5 6.5l3 3"/>',
  improvements: '<path d="M3.5 17l6-6 4 4 7-7.5"/><path d="M14.5 7.5h6v6"/>',
  // the robot an agent's message carries before its first word (.answmsg.agent in
  // card-tokens.css), the same drawing
  agents: '<path d="M12 3.6V7M2.3 11.6v3.4M21.7 11.6v3.4"/><rect x="4.5" y="7" width="15" height="12.5" rx="3.2"/>' +
    '<g fill="currentColor" stroke="none"><circle cx="12" cy="2.6" r="1.6"/><circle cx="9.3" cy="13.2" r="1.55"/>' +
    '<circle cx="14.7" cy="13.2" r="1.55"/></g>',
  // the garbage can the Mac board shows beside a ticket
  bin: '<path d="M3.5 6.5h17"/><path d="M9 6.5V4h6v2.5"/><path d="M6 6.5l1.1 14h9.8l1.1-14"/><path d="M10 10.5v6M14 10.5v6"/>',
  // a flask for what is still being tried: its rim, its neck widening to a round-cornered foot, and the liquid's line
  experimental: '<path d="M8.5 3h7"/><path d="M10 3v6.2L4.8 18.1A1.9 1.9 0 0 0 6.4 21h11.2a1.9 1.9 0 0 0 1.6-2.9L14 9.2V3"/>' +
    '<path d="M6.6 15h10.8"/>',
  // the phone's own sections: a bell, a heartbeat for the diagnostics, a screen for the Mac
  notifications: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  diagnostics: '<path d="M3 12h4.2l2.6-6.5 4.4 13 2.6-6.5H21"/>',
  mac: '<path d="M4 5h16v11H4z"/><path d="M9 20h6M12 16v4"/>',
};
// the twelve pictures the profile can hold (the number the board keeps with it,
// 19 to 30), each a mark on a light grey face drawn at half the face's side:
// content cat, ghost, snail, frog, chick, peeking bunny, sleepy face, cheeky
// wink, toast, cactus, rice ball, balloon. the Mac's page and the phone's
// drawer draw the same ones, and only show them
const SETTINGS_PICTURES = {
  19: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 9.6 5.6 4.8l4.4 3a6.6 6.6 0 0 1 4 0l4.4-3-.6 4.8c1.2 1.3 1.8 2.8 1.8 4.4 0 3.6-3.2 5.8-7.6 5.8S4.4 17.6 4.4 14c0-1.6.6-3.1 1.8-4.4Z"/><path d="M8.2 13q1.1-1.3 2.2 0M13.6 13q1.1-1.3 2.2 0M10.7 15.6q.65.9 1.3 0 .65.9 1.3 0"/></svg>',
  20: '<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-8 12 12)"><path d="M5.8 19.6V11a6.2 6.2 0 0 1 12.4 0v8.6l-2.07-1.5-2.07 1.5L12 18.1l-2.07 1.5-2.07-1.5Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><ellipse cx="9.7" cy="11" rx="1.05" ry="1.45" fill="#F3F3F3"/><ellipse cx="14.3" cy="11" rx="1.05" ry="1.45" fill="#F3F3F3"/><ellipse cx="12" cy="14.5" rx=".95" ry="1.2" fill="#F3F3F3"/></g></svg>',
  21: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="translate(-1.3 0)"><path d="M10 13a1 1 0 0 1 2 0 2 2 0 0 1-4 0 3 3 0 0 1 6 0 4.5 4.5 0 0 1-9 0 5.2 5.2 0 0 1 10.4 0"/><path d="M4.8 18.6h12.6c2 0 3.2-1.2 3.2-3.4v-2.8a1.6 1.6 0 0 0-3.2 0v3.8"/><path d="M18.2 10.9l-1-3.1M19.8 10.9l1-3.1" stroke-width="1.4"/><circle cx="17.2" cy="7.8" r=".95" fill="currentColor" stroke="none"/><circle cx="20.8" cy="7.8" r=".95" fill="currentColor" stroke="none"/></g></svg>',
  22: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="9" r="2.8"/><circle cx="16" cy="9" r="2.8"/><circle cx="8" cy="9.2" r="1.05" fill="currentColor" stroke="none"/><circle cx="16" cy="9.2" r="1.05" fill="currentColor" stroke="none"/><path d="M5.4 10.8C3.8 13 4.4 19 12 19s8.2-6 6.6-8.2"/><path d="M8 14.6q4 3 8 0"/></svg>',
  23: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11.4" cy="12.2" r="6.6"/><path d="M10.8 5.6c-.5-1.8.8-2.8 2.4-2.2"/><circle cx="13.8" cy="10.6" r="1.05" fill="currentColor" stroke="none"/><path d="M17.8 11.4 20.4 12.5 17.8 13.6Z" fill="currentColor"/><path d="M9.8 18.8v1.8M13 18.8v1.8"/></svg>',
  24: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="translate(0 .8)"><path d="M3.8 19h16.4"/><path d="M6 19a6 6 0 0 1 12 0"/><path d="M8.8 13.9C7.4 9.4 7.6 4.2 9.4 4.2s2.2 4.8 1.6 8.9"/><path d="M13 13.1c.2-3.5 1-6.5 3.4-7.5 2.2-.8 3.2 1 1.6 2.4-1.2 1-2.4 3-2.8 5.9"/><circle cx="10" cy="16.2" r="1" fill="currentColor" stroke="none"/><circle cx="14" cy="16.2" r="1" fill="currentColor" stroke="none"/></g></svg>',
  25: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 11q1.6 1.6 3.2 0M14 11q1.6 1.6 3.2 0"/><circle cx="12" cy="15.6" r="1.2"/><path d="M16.6 4.4h2.8l-2.8 3h2.8" stroke-width="1.5"/></svg>',
  26: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8.6" cy="10" r="1.15" fill="currentColor" stroke="none"/><path d="M13.8 10.6q1.6-1.8 3.2 0"/><path d="M8 14q4 3.4 8 0"/><path d="M12.6 15.9v1.3a1.6 1.6 0 0 0 3.2 0v-2" fill="currentColor"/></svg>',
  27: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 11.2C4 10.6 3.8 7.4 5.6 6c2-1.8 4.4-1.4 6.4-1.4s4.4-.4 6.4 1.4c1.8 1.4 1.6 4.6-.4 5.2V18q0 1.5-1.5 1.5h-9Q6 19.5 6 18Z"/><circle cx="9.8" cy="12.6" r="1" fill="currentColor" stroke="none"/><circle cx="14.2" cy="12.6" r="1" fill="currentColor" stroke="none"/><path d="M10.6 15.2q1.4 1.4 2.8 0"/></svg>',
  28: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 15V7a2 2 0 0 1 4 0v8"/><path d="M10 12.2H8.4a1.6 1.6 0 0 1-1.6-1.6V8.8M14 10.4h1.6a1.6 1.6 0 0 0 1.6-1.6V7.4"/><path d="M7 15h10l-1 4.6H8Z"/><circle cx="12" cy="3.7" r="1" fill="currentColor" stroke="none"/></svg>',
  29: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.6c1.4 0 2.2.8 3 2.2l4.4 7.6c1.2 2.2.2 5-2.6 5H7.2c-2.8 0-3.8-2.8-2.6-5L9 6.8c.8-1.4 1.6-2.2 3-2.2Z"/><path d="M9.9 16.2h4.2v3.2H9.9Z" fill="currentColor"/><circle cx="10.1" cy="11.4" r=".95" fill="currentColor" stroke="none"/><circle cx="13.9" cy="11.4" r=".95" fill="currentColor" stroke="none"/><path d="M11.2 13.2q.8.9 1.6 0" stroke-width="1.4"/></svg>',
  30: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8c-3.6 0-5.6 2.8-5.6 5.8 0 3.6 3 6.2 5.6 6.4 2.6-.2 5.6-2.8 5.6-6.4 0-3-2-5.8-5.6-5.8Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M11 16.9 12 15.7l1 1.2Z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/><path d="M9 8.4q.6-1.6 2-2" fill="none" stroke="#F3F3F3" stroke-width="1.4" stroke-linecap="round"/><path d="M12 17c-1.4 1 1.4 1.8 0 3.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};
// a stored time zone (an id like America/Los_Angeles) in plain words, from the
// browser's own names: "Pacific Time, UTC−7", the offset being today's. a zone
// the browser cannot name shows as its id without underscores
function settingsZoneWords(zone){
  if (!zone) return "";
  try {
    const part = style => new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: style })
      .formatToParts(new Date()).find(x => x.type === "timeZoneName").value;
    const name = part("longGeneric");
    const off = /GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(part("longOffset"));
    const utc = off && off[1] && off[2] + off[3] !== "0000" ? "UTC" + (off[1] === "-" ? "−" : "+") + Number(off[2]) + (off[3] === "00" ? "" : ":" + off[3]) : "UTC";
    if (name.startsWith("GMT")) return utc;   // a zone the browser names only by its offset
    return name + ", " + utc;
  } catch (err) { return zone.replace(/_/g, " "); }
}
function settingsIcon(id){
  const mark = h("span", "sp-ico");
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + SETTINGS_ICONS[id] + '</svg>';
  return mark;
}
function settingsMark(name){
  const svg = h("span");
  svg.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" ' +
    'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    SETTINGS_MARKS[name] + '</svg>';
  return svg.firstChild;
}

// the three window buttons a Mac window wears at its top left. the red one puts
// the page away, and its x shows while a pointer is over the group; the yellow
// and the green have nothing to do, since the page cannot be minimised or
// zoomed, so they are greyed out, carry no mark, and the keyboard skips them
const SETTINGS_LIGHTS = ["red", "yellow", "green"];
function settingsLights(close){
  const group = h("div", "sp-lights");
  for (const name of SETTINGS_LIGHTS){
    const light = h(name === "red" ? "button" : "span", "sp-light sp-" + name);
    if (name === "red"){
      light.type = "button";
      light.setAttribute("aria-label", "Close settings");
      light.addEventListener("click", close);
      light.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" ' +
        'stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M3.75 3.75l4.5 4.5M8.25 3.75l-4.5 4.5"/></svg>';
    } else {
      light.setAttribute("role", "button");
      light.setAttribute("aria-disabled", "true");
      light.setAttribute("aria-label", name === "yellow" ? "Minimise" : "Maximise");
    }
    group.appendChild(light);
  }
  return group;
}

// fills root, which becomes the page, from source, the element holding the
// section groups. opts.close puts the whole page away. opts.lights, on the
// desktop, adds the window buttons that do it. opts.narrow, where the
// window is not what decides, is a query like matchMedia's that says when the
// page is narrow. opts.mac is the Mac's look, which the phone's drawer wears
// too: a mark beside each section's name, each section's choices in one rounded
// grey box, and no second heading over them. what comes back moves between the list and one section, and
// says where it stands
function settingsPage(root, source, opts){
  const narrow = opts.narrow || matchMedia(SETTINGS_NARROW);
  root.classList.add("qn-glass", "sp-page");
  if (opts.mac) root.classList.add("sp-mac");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Settings");

  const back = h("button", "sp-icon sp-back");
  back.type = "button";
  back.setAttribute("aria-label", "Back to settings");
  back.appendChild(settingsMark("back"));
  const title = h("h2", "sp-title", "Settings");
  const head = h("div", "sp-head");
  if (opts.lights) head.appendChild(settingsLights(() => opts.close()));
  head.append(back, title);

  const list = h("nav", "sp-list");
  list.setAttribute("aria-label", "Settings sections");
  const panes = h("div", "sp-panes");
  const sections = [...source.querySelectorAll(":scope > [data-section]")].map(group => {
    const id = group.dataset.section, label = group.dataset.label;
    const item = h("button", "sp-item");
    item.type = "button";
    item.dataset.section = id;
    if (opts.mac && SETTINGS_ICONS[id]) item.append(settingsIcon(id));
    item.append(h("span", "", label));
    const next = h("span", "sp-next");
    next.appendChild(settingsMark("next"));
    item.appendChild(next);
    const pane = h("section", "sp-pane");
    pane.id = "settings-" + id;
    pane.setAttribute("aria-label", label);
    if (opts.mac){
      const box = h("div", "sp-box");
      box.append(...group.childNodes);
      pane.appendChild(box);
    } else {
      pane.appendChild(h("h3", "sp-panehead", label));
      pane.append(...group.childNodes);
    }
    list.appendChild(item);
    panes.appendChild(pane);
    return { id, label, item, pane };
  });
  source.remove();
  const body = h("div", "sp-body");
  body.append(list, panes);
  root.replaceChildren(head, body);

  let current = sections[0], view = "list";
  // whether the page was last worked with keys or with a pointer: a section opened by a
  // key shows the focus ring where the focus lands, one opened by a press, a tap or the
  // page's own script does not
  let keyed = false;
  root.addEventListener("keydown", () => { keyed = true; }, true);
  root.addEventListener("pointerdown", () => { keyed = false; }, true);
  function paint(){
    const detail = narrow.matches && view === "pane";
    root.dataset.view = view;
    root.toggleAttribute("data-narrow", narrow.matches);
    back.hidden = !detail;
    title.textContent = detail ? current.label : "Settings";
    for (const s of sections){
      const on = s === current;
      s.item.classList.toggle("on", on);
      s.pane.classList.toggle("on", on);
      if (on && !narrow.matches) s.item.setAttribute("aria-current", "true");
      else s.item.removeAttribute("aria-current");
    }
  }
  // narrow, the focus goes to the back mark over the section; wide, a focus in the list
  // goes to the section chosen, so the ring is never on one section while another shows
  function show(id){
    const next = sections.find(s => s.id === id);
    if (!next) return;
    current = next;
    view = "pane";
    panes.scrollTop = 0;
    paint();
    const held = root.ownerDocument.activeElement;
    if (narrow.matches) back.focus({ preventScroll: true, focusVisible: keyed });
    else if (held !== current.item && list.contains(held)) current.item.focus({ preventScroll: true, focusVisible: keyed });
    if (opts.onSection) opts.onSection(id);
  }
  function toList(){
    view = "list";
    paint();
    if (narrow.matches) current.item.focus({ preventScroll: true });
  }
  for (const s of sections) s.item.addEventListener("click", () => show(s.id));
  back.addEventListener("click", toList);
  if (typeof narrow.addEventListener === "function") narrow.addEventListener("change", paint);
  paint();
  return {
    show, list: toList, root,
    section: () => current.id,
    inDetail: () => narrow.matches && view === "pane",
    // whether a section is on show now: the one chosen, wide, or the one opened over the list, narrow
    shows: (id) => current.id === id && (!narrow.matches || view === "pane"),
    // it opens on the list; where the list is not alone, the section last seen shows beside it
    reset(){ view = "list"; panes.scrollTop = 0; paint(); },
    focus(){ current.item.focus({ preventScroll: true }); },
  };
}

// a query like matchMedia's, on the width of one element instead of the window
function widthQuery(el, limit){
  const heard = [];
  if (typeof ResizeObserver === "function") new ResizeObserver(() => heard.forEach(fn => fn())).observe(el);
  return {
    get matches(){ return el.getBoundingClientRect().width <= limit; },
    addEventListener(type, fn){ heard.push(fn); },
  };
}

// the desktop's seat for the page: a veil over the whole window, the same one
// the quick note opens over, with the page centred on it at about seven tenths
// of the window down and about half of it across, the veil and the page
// fading in and out together (.sp-veil in card-tokens.css). the page turns
// between its two layouts by its own width, not the window's. a press on the veil outside the page, Escape and the
// red window button all put the whole page away from either view, and no key
// goes on to the board it covers. opts carries onOpen and onClose for the page's
// own bookkeeping
function settingsOverlay(host, source, opts){
  const veil = h("div", "qn-veil sp-veil");
  veil.setAttribute("aria-hidden", "true");
  const seat = h("div");
  // a press on bare glass leaves focus on the page, so Escape still reaches the veil
  seat.tabIndex = -1;
  veil.appendChild(seat);
  host.appendChild(veil);
  let open = false, back = null, downOutside = false;
  const page = settingsPage(seat, source, { close, lights: true, mac: true, narrow: widthQuery(seat, SETTINGS_MAC_NARROW_PX), onSection: opts.onSection });
  function openOverlay(){
    if (open) return;
    open = true;
    back = document.activeElement;
    veil.classList.add("open");
    page.reset();
    veil.setAttribute("aria-hidden", "false");
    if (opts.onOpen) opts.onOpen();
    page.focus();
  }
  function close(){
    if (!open) return;
    open = false;
    veil.classList.remove("open");
    veil.setAttribute("aria-hidden", "true");
    if (opts.onClose) opts.onClose();
    const to = back;
    back = null;
    if (to && to.isConnected && typeof to.focus === "function") to.focus({ preventScroll: true });
    else if (seat.contains(document.activeElement)) document.activeElement.blur();
  }
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" && !imeKey(e)){ e.preventDefault(); close(); }
  });
  // a press that starts and ends on the veil, outside the page, puts it away;
  // a selection dragged out of the page and let go on the veil does not
  veil.addEventListener("pointerdown", e => { downOutside = e.target === veil; });
  veil.addEventListener("click", e => {
    if (downOutside && e.target === veil) close();
    downOutside = false;
  });
  // and focus cannot wander onto the board behind it. a pop-up standing over
  // the page (.up-veil: the update's) keeps its own
  document.addEventListener("focusin", e => {
    if (open && !seat.contains(e.target) && !(e.target.closest && e.target.closest(".up-veil.open"))) page.focus();
  });
  return { open: openOverlay, close, isOpen: () => open, page, root: veil };
}

// ---- Settings, Default orchestrator: where each agent's sign-in stands, and signing in again -----------
// Default orchestrator holds a row for Claude Code and one for Codex, above Harness, saying whether the agent is
// signed in: the board's reading (GET /agent-sign-ins, which asks the operator's own check), the
// same on the Mac board, in a browser and on the phone. a row that is not signed in has a Sign in
// button in the Mac app only (the app has the terminal the sign-in runs in, and hands the page
// facilitatorApp.signIn); a page without it says, under "Not signed in", to sign in from the app.
// pressing Sign in grows the row downward and opens the app's sign-in box under the agent's name,
// the row's own width, with an x that stops the sign-in and closes it; when the agent is signed in
// the row says so and the box closes. the box, xterm and their sheet are the app's files, put into
// this page at the first Sign in (nothing else is ever loaded this way). the numbers are the app's
// (SIGN_IN_LAYOUT), handed over with them. nothing here reads a setting or runs a program
const AGENT_SIGN_IN_WORDS = {
  signIn: "Sign in",                                       // drafts: the button, the states, the line
  turnOn: "Turn on",                                       // the button of an agent that is signed in but not used by the board
  notSignedIn: "Not signed in",                            // for a page with no app
  signedIn: "Signed in",                                   // the same line for every agent: the row names it
  noApp: "Sign in from Settings in the Facilitator app on your Mac.",
  // setup's approved lines (SIGN_IN_WORDS in the app's pure/setup.js; a test keeps these equal)
  codexApiKey: "Codex is signed in with an API key. Facilitator needs your ChatGPT account.",
  claudeOtherWay: "Claude Code is signed in without a Claude plan. Facilitator needs your Claude account with a paid plan.",
  codexOtherWay: "Codex is signed in another way. Facilitator needs your ChatGPT account.",
  unread: "Facilitator could not check the sign-in.",
  // drafts awaiting approval: the states of an agent that runs the person's own program (Gemini's agy)
  missing: "Not installed",
  old: "Needs an update: run agy update in Terminal",
  notStarted: "The sign-in could not start.",
};
// the line a row shows for an agent's state, and whether it starts with the tick (signed in)
function agentSignInLine(name, state){
  const w = AGENT_SIGN_IN_WORDS;
  if (state === "ok") return { tick: true, text: w.signedIn };
  if (state === "api-key" && name === "codex") return { tick: false, text: w.codexApiKey };
  if (state === "other-way") return { tick: false, text: name === "codex" ? w.codexOtherWay : w.claudeOtherWay };
  if (state === "unread") return { tick: false, text: w.unread };
  if (state === "missing") return { tick: false, text: w.missing };
  if (state === "old") return { tick: false, text: w.old };
  return { tick: false, text: w.notSignedIn };
}
// a CSS cubic-bezier as a function of time, for the row's growth (which moves the section's scroll with it)
function agentSignInCurve(curve){
  const m = /cubic-bezier\(([^)]+)\)/.exec(curve);
  const p = m ? m[1].split(",").map(Number) : [0.25, 1, 0.5, 1];
  const [x1, y1, x2, y2] = p.length === 4 && p.every(n => Number.isFinite(n)) ? p : [0.25, 1, 0.5, 1];
  const bx = (s) => 3 * x1 * s * (1 - s) * (1 - s) + 3 * x2 * s * s * (1 - s) + s * s * s;
  const by = (s) => 3 * y1 * s * (1 - s) * (1 - s) + 3 * y2 * s * s * (1 - s) + s * s * s;
  return (time) => {
    if (time <= 0) return 0;
    if (time >= 1) return 1;
    let lo = 0, hi = 1, s = time;
    for (let i = 0; i < 30; i++){ s = (lo + hi) / 2; if (bx(s) < time) lo = s; else hi = s; }
    return by(s);
  };
}
function agentSignInRows(opts){
  const doc = opts.doc || document;
  const win = opts.win || window;
  const bridge = opts.bridge || null;
  const W = AGENT_SIGN_IN_WORDS;
  const rows = [...doc.querySelectorAll(".agentrow")].map(el => ({
    el, name: el.dataset.agent, optional: el.dataset.optional !== undefined,
    state: el.querySelector(".agentstate"), note: el.querySelector(".agentnote"),
    button: el.querySelector(".agentsignin"), slot: el.querySelector(".agentslot"),
    slotin: el.querySelector(".agentslotin"),
    entry: null, failed: false, box: null,
  }));
  // the row with a sign-in now (its box open or opening), and how far it has come
  let open = null;
  let seq = 0, run = 0;
  let assets = null, loaded = false;
  const reduced = () => !!(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const wait = (ms) => new Promise(done => win.setTimeout(done, ms));

  function paint(row){
    const e = row.entry;
    // signed in but not used by the board: the press only turns the agent on, so the button says so
    row.button.textContent = e && e.state === "ok" && e.used === false ? W.turnOn : W.signIn;
    if (!e){
      row.state.replaceChildren();
      row.note.hidden = true;
      row.button.hidden = true;
      return;
    }
    if (row.failed){
      row.state.textContent = W.notStarted;
    } else {
      const line = agentSignInLine(row.name, e.state);
      if (line.tick){
        const tick = doc.createElement("span");
        tick.className = "tick";
        tick.textContent = "\u2713";
        row.state.replaceChildren(tick, doc.createTextNode(" " + line.text));
      } else {
        row.state.textContent = line.text;
      }
    }
    // an agent the board does not use, though it is signed in, is turned on by its button (the operator does it)
    const needs = e.state !== "ok" || e.used === false;
    // an optional agent (Gemini) has no Sign in here: its sign-in route is not built yet
    row.button.hidden = row.optional || !(needs && bridge);
    row.note.textContent = W.noApp;
    row.note.hidden = row.optional || !(e.state !== "ok" && !bridge);
    row.button.disabled = !!open;
  }
  const paintAll = () => rows.forEach(paint);

  // the board's reading, taken as it comes; never while a box is open, and never on a timer
  function read(){
    if (open) return Promise.resolve();
    const mine = ++seq;
    return opts.read().then(answer => {
      if (mine !== seq || open || !answer || !Array.isArray(answer.agents)) return;
      for (const row of rows){
        const found = answer.agents.find(a => a && a.name === row.name);
        if (found){ row.entry = found; row.failed = false; }
        // an optional agent's row shows only when the board's answer lists it
        if (row.optional) row.el.hidden = !found;
      }
      paintAll();
    }, () => {});
  }

  // the app's files, put into the page once: xterm's sheet and the box's in one style element, and the two
  // scripts, each run as it is added
  function load(files){
    if (loaded) return;
    loaded = true;
    const style = doc.createElement("style");
    style.textContent = files.xtermCss + "\n" + files.boxCss;
    doc.head.appendChild(style);
    for (const code of [files.xtermJs, files.boxJs]){
      const script = doc.createElement("script");
      script.textContent = code;
      doc.head.appendChild(script);
    }
  }

  const panesOf = (row) => row.el.closest(".sp-panes");
  // the box's height from the section's room, set on it, its cells counted, and the row's open height: the
  // gap, the box and the button's row under it, as they stand
  function measure(row, layout){
    const panes = panesOf(row);
    const style = win.getComputedStyle(panes);
    const room = panes.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0);
    const height = Math.max(layout.ROW_MIN_BOX_PX, Math.round(layout.ROW_BOX_SHARE * room));
    row.box.frame.style.height = height + "px";
    row.box.refit();
    return { height, opened: row.slotin.offsetHeight };
  }

  // the row's height from one value to another on the app's curve, the section's scroll moving with it,
  // or, with Reduce motion, at once with the box fading in or out. a newer motion ends this one
  async function move(row, layout, from, to, scrollTo, token){
    const slot = row.slot, panes = panesOf(row);
    slot.style.overflow = "hidden";
    if (reduced()){
      const frame = row.box.frame;
      frame.style.transition = "opacity " + layout.FADE_MS + "ms linear";
      if (to > from){
        frame.style.opacity = "0";
        slot.style.height = to + "px";
        if (scrollTo !== null) panes.scrollTop = scrollTo;
        void frame.offsetHeight;
        frame.style.opacity = "1";
        await wait(layout.FADE_MS);
      } else {
        frame.style.opacity = "0";
        await wait(layout.FADE_MS);
        if (token === run) slot.style.height = to + "px";
      }
      return;
    }
    const curve = agentSignInCurve(layout.SLIDE_EASE);
    const start = panes.scrollTop;
    const t0 = win.performance.now();
    await new Promise(done => {
      const step = (now) => {
        if (token !== run){ done(); return; }
        const k = Math.min(1, (now - t0) / layout.SLIDE_MS), e = curve(k);
        slot.style.height = (from + (to - from) * e) + "px";
        if (scrollTo !== null) panes.scrollTop = start + (scrollTo - start) * e;
        if (k < 1) win.requestAnimationFrame(step); else done();
      };
      win.requestAnimationFrame(step);
    });
  }

  // where the section scrolls to as the row opens: just far enough that the box and its button come into view,
  // SCROLL_MARGIN_PX under the button
  function scrollFor(row, layout, opened){
    const panes = panesOf(row);
    const start = panes.scrollTop;
    const top = row.slot.getBoundingClientRect().top - panes.getBoundingClientRect().top;
    const bottom = top + opened + layout.SCROLL_MARGIN_PX;
    const visible = panes.clientHeight;
    if (bottom <= visible) return null;
    return start + Math.min(bottom - visible, panes.scrollHeight + opened - visible - start);
  }

  // the row closed with nothing moving: the slot is hidden and empty of height, so no key reaches the box
  function shut(row){
    row.slot.hidden = true;
    row.slot.style.height = "0px";
    row.slot.style.overflow = "hidden";
    if (row.box){
      row.box.frame.style.opacity = "";
      row.box.frame.style.transition = "";
    }
  }

  // signin-open: the row opens. the box is made at its full size inside the closed slot, which clips it, and
  // its words are drawn; the slot then grows to the open height, and the app is asked to start the program
  async function opening(row, words){
    const layout = assets.layout;
    const api = win.FacilitatorSignInBox;
    open = { row, phase: "opening" };
    const token = ++run;
    row.slot.hidden = false;
    row.slot.style.height = "0px";
    row.slot.style.overflow = "hidden";
    row.slotin.style.paddingTop = layout.ROW_GAP_PX + "px";
    if (!row.box){
      row.box = api.signInBox(row.slotin, {
        open: uri => bridge.open(uri), keys: text => bridge.write(text), size: (cols, rows) => bridge.resize(cols, rows),
        press: size => bridge.again(size), close: () => stopped(row), layout,
      });
    }
    // its size is known before its first words are written, which are put on rows by word at that width
    const { opened } = measure(row, layout);
    row.box.draw(words);
    paintAll();
    await move(row, layout, 0, opened, scrollFor(row, layout, opened), token);
    if (token !== run || !open || open.row !== row) return;
    open.phase = "open";
    // once open the slot stops clipping, so the box's shadow shows, and grows with what is in it
    row.slot.style.height = "auto";
    row.slot.style.overflow = "";
    row.box.refit();
    row.box.box.told();
    row.box.focus();
    await bridge.start({ cols: row.box.box.term.cols, rows: row.box.box.term.rows });
  }

  // the box closes: after the done line (the app says so, and is told when the row has shrunk) or, with the x,
  // at once. the row shrinks on the same curve without scrolling back; the sign-in is then over
  async function closing(row, done){
    if (!open || open.row !== row || open.phase === "closing") return;
    const was = open.phase;
    open.phase = "closing";
    const token = ++run;
    const layout = assets.layout;
    if (was !== "opening") await move(row, layout, row.slot.offsetHeight, 0, null, token);
    if (token !== run) return;
    away(row, done);
  }

  // the sign-in is over: the row is closed, the buttons are as the states say, the app is told when the box
  // was closed after the done line, the focus goes to Sign in where it still shows (else to the page) and
  // the board's reading is taken again
  function away(row, done){
    shut(row);
    open = null;
    paintAll();
    if (done && bridge) bridge.closed();
    if (!row.button.hidden && !row.button.disabled) row.button.focus({ preventScroll: true });
    else if (opts.focusPage) opts.focusPage();
    read();
  }

  // the x: the program ends at once, with no line, and the row closes
  function stopped(row){
    if (!open || open.row !== row) return;
    if (bridge) bridge.stop();
    closing(row, false);
  }

  // the app's messages, for the row with a sign-in
  function heard(message){
    if (!open) return;
    const row = open.row;
    if (message.type === "signin-open"){
      if (open.phase === "starting") opening(row, message);
      return;
    }
    if (!row.box || open.phase === "closing") return;
    if (message.type === "signin-reset"){
      row.box.draw(message);
      row.box.focus();
    } else if (message.type === "signin-data"){
      row.box.write(message.text);
    } else if (message.type === "signin-end"){
      row.box.end(message);
      // signed in: the row says so at that moment, as the box says it
      if (message.ok && row.entry){
        row.entry = { ...row.entry, state: "ok", used: true };
        row.failed = false;
        paint(row);
      }
    } else if (message.type === "signin-close"){
      closing(row, true);
    }
  }
  if (bridge) bridge.on(heard);

  // Sign in on a row: the app's files are put into the page (the first time), the app asks the operator
  // and opens the box ("opening", then its signin-open), or says the agent is signed in already ("ok",
  // which the operator also turns on), or has one sign-in going ("busy")
  async function begin(row){
    if (open || !bridge || row.button.hidden) return;
    open = { row, phase: "starting" };
    row.failed = false;
    paintAll();
    let answer = "refused";
    try {
      assets = assets || await bridge.assets();
      if (!assets) throw new Error("the app has no files for the box");
      load(assets);
      if (!open || open.row !== row) return;
      answer = await bridge.begin(row.name);
    } catch (error) {
      if (open && open.row === row){
        open = null;
        row.failed = true;
        paintAll();
      }
      return;
    }
    if (!open || open.row !== row){
      // Settings closed meanwhile: whatever the app opened ends
      if (answer === "opening") bridge.stop();
      return;
    }
    if (answer === "opening") return;
    open = null;
    if (answer === "ok" && row.entry) row.entry = { ...row.entry, state: "ok", used: true };
    paintAll();
    if (answer === "ok") read();
  }
  for (const row of rows) row.button.addEventListener("click", () => { begin(row); });

  // a box measured again with no motion where the window or the section changed under it, and told the
  // program's new size (the box does that itself as its cells change). a box not showing is left as it was
  function relayout(){
    if (!open || open.phase !== "open" || !open.row.box || !assets) return;
    const panes = panesOf(open.row);
    if (!panes.clientHeight) return;
    measure(open.row, assets.layout);
  }
  win.addEventListener("resize", relayout);
  if (typeof ResizeObserver === "function"){
    const watch = new ResizeObserver(relayout);
    for (const row of rows) watch.observe(row.el);
  }

  return {
    read,
    // Settings closed: a sign-in ends at once and the row stays closed, as it was before Sign in
    close(){
      if (!open) return;
      const row = open.row;
      run++;
      if (bridge) bridge.stop();
      shut(row);
      open = null;
      paintAll();
    },
    // for a test run: the box's lines, the Sign in press of an agent's row, the box's own button, and the x
    lines: () => (open && open.row.box ? open.row.box.lines() : []),
    begin(name){ const row = rows.find(r => r.name === name); if (row) begin(row); },
    press(){ if (open && open.row.box) open.row.box.acts.querySelector("button").click(); },
    stop(){ if (open) stopped(open.row); },
    isOpen: () => !!open,
  };
}
// ---- end of the agents' sign-in rows ----------------------------------------------------

// ---- the text size ----------------------------------------------------------
// Settings, Appearance holds a Text size row of circles, the same on the Mac board and
// the phone. It has seven stops and the fourth is today's size. The choice is the
// device's own: it is kept in this browser's localStorage under TEXT_SIZE_KEY and
// never in the board's settings, so the phone and the Mac each keep theirs. The
// Mac's narrow phone view is a page of the Mac's own origin, so it reads the same
// key and follows the Mac's choice, and the Mac follows it. The stop's scale is
// written on the root as --ts, the number the sizes of the words are multiplied by
// in card-tokens.css, and nothing else reads it: no button, bar, icon or space.
const TEXT_SIZE_KEY = "textsize";
const TEXT_SIZE_STOPS = [0.85, 0.9, 0.95, 1, 1.1, 1.2, 1.3];
const TEXT_SIZE_MIDDLE = 4;
// the stop a stored value names, 1 to 7; nothing, or anything else, is today's size
function textSizeStop(value){
  return typeof value === "string" && /^[1-7]$/.test(value) ? Number(value) : TEXT_SIZE_MIDDLE;
}
function textSizeScale(stop){
  return TEXT_SIZE_STOPS[textSizeStop(String(stop)) - 1];
}
// the page wears a stop: --ts on the root. a change made once the page is up also
// measures again what is laid out from the words' size: a title is fitted to its
// two lines from the size it has, and the rest listens for a resize
function textSizeApply(stop, again, win = window){
  win.document.documentElement.style.setProperty("--ts", String(textSizeScale(stop)));
  if (!again) return;
  for (const card of Object.values(els)) if (card && card.titleEl) fitTitle(card.titleEl);
  win.dispatchEvent(new Event("resize"));
}
// the Text size row of Settings, Appearance: control is the row of circles, which this
// fills with one button for each stop, each circle a little bigger than the last, and
// today's size marked with a small dot under it. a circle is chosen by a press or
// a tap on it, by the pointer or a finger drawn along the row, or by the arrow keys,
// Home and End with one focused; a finger that goes up or down is the page scrolling
// and leaves the choice where it was. a choice is kept and worn at once, and a change
// made by another page of this origin is worn here as it is made
function textSizeStart(control, win = window){
  let store = null;
  try { store = win.localStorage; } catch (_) {}
  const read = () => { try { return textSizeStop(store && store.getItem(TEXT_SIZE_KEY)); } catch (_) { return TEXT_SIZE_MIDDLE; } };
  const buttons = [];
  let stop = TEXT_SIZE_MIDDLE;
  const show = (next) => {
    stop = next;
    buttons.forEach((button, i) => {
      button.setAttribute("aria-checked", String(i + 1 === next));
      button.tabIndex = i + 1 === next ? 0 : -1;
    });
  };
  const wear = (next, again) => {
    show(next);
    textSizeApply(next, again, win);
  };
  const choose = (asked) => {
    const next = Math.min(TEXT_SIZE_STOPS.length, Math.max(1, Math.round(asked)));
    if (!(next >= 1) || next === stop) return;
    try {
      if (next === TEXT_SIZE_MIDDLE) store.removeItem(TEXT_SIZE_KEY);
      else store.setItem(TEXT_SIZE_KEY, String(next));
    } catch (_) {}
    wear(next, true);
  };
  if (control){
    TEXT_SIZE_STOPS.forEach((scale, i) => {
      const button = win.document.createElement("button");
      const circle = win.document.createElement("i");
      button.type = "button";
      button.setAttribute("role", "radio");
      button.setAttribute("aria-label", Math.round(scale * 100) + " percent" + (i + 1 === TEXT_SIZE_MIDDLE ? ", default" : ""));
      if (i + 1 === TEXT_SIZE_MIDDLE) button.className = "dflt";
      circle.style.width = circle.style.height = 5 + i * 1.5 + "px";
      button.appendChild(circle);
      button.addEventListener("click", () => choose(i + 1));
      control.appendChild(button);
      buttons.push(button);
    });
    // the circle under a pointer: the row is seven equal cells. a mouse acts as it
    // goes down and as it is dragged; a finger acts once it has gone sideways, or as it
    // lifts if it only tapped, so one going up or down never moves it
    let pointer = null, x0 = 0, y0 = 0, moved = false, scrolled = false, touch = false;
    const under = (e) => {
      const box = control.getBoundingClientRect();
      return box.width > 0 ? Math.floor((e.clientX - box.left) / box.width * TEXT_SIZE_STOPS.length) + 1 : stop;
    };
    control.addEventListener("pointerdown", e => {
      if (e.button > 0) return;
      pointer = e.pointerId; x0 = e.clientX; y0 = e.clientY; moved = false; scrolled = false; touch = e.pointerType === "touch";
      try { control.setPointerCapture(pointer); } catch (_) {}
      if (touch) return;
      choose(under(e));
      buttons[stop - 1].focus({ preventScroll: true });
    });
    control.addEventListener("pointermove", e => {
      if (e.pointerId !== pointer) return;
      if (touch && !moved){
        const across = Math.abs(e.clientX - x0), down = Math.abs(e.clientY - y0);
        if (down >= 4 && down > across) scrolled = true;
        if (across < 4 || across < down) return;
      }
      moved = true;
      choose(under(e));
    });
    const end = (e) => {
      if (e.pointerId !== pointer) return;
      if (touch && !moved && !scrolled && e.type === "pointerup") choose(under(e));
      pointer = null;
    };
    control.addEventListener("pointerup", end);
    control.addEventListener("pointercancel", end);
    control.addEventListener("keydown", e => {
      let next = stop;
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = stop - 1;
      else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = stop + 1;
      else if (e.key === "Home") next = 1;
      else if (e.key === "End") next = TEXT_SIZE_STOPS.length;
      else return;
      e.preventDefault();
      choose(next);
      buttons[stop - 1].focus({ preventScroll: true });
    });
  }
  wear(read(), false);
  win.addEventListener("storage", e => { if (e.key === TEXT_SIZE_KEY || e.key === null) wear(read(), true); });
}

// ---- a pick from a list -----------------------------------------------------
// Settings, Default orchestrator holds the Harness, Model and Effort rows (below), the
// same on the Mac board and the phone, each one of these:
// button is a field like the profile's that shows the name of the entry chosen, with the
// settings page's own chevron turned down, and a press on it opens the list of entries
// under it in the board's menu shape, the chosen one in the press shade held, as the
// page holds its chosen section (.setpick in card-tokens.css). The field is as wide as
// its longest name, so it does not move as the choice changes, and where the page is
// wide every field of one section is as wide as the longest name of any of them, so
// they stand as one column. An entry is chosen by a
// press or a tap, or by the arrow keys, Home and End and then Enter or Space; Escape,
// Tab, a press anywhere else, a scroll of the page and a resize put the list away with
// nothing chosen, and an Escape it spends does not reach the page. A choice goes to
// opts.choose with its value, and the field shows it at once; a value no entry has
// shows the first entry
function settingsPick(button, opts){
  const doc = button.ownerDocument, win = doc.defaultView || window;
  const names = h("span", "setpicknames");
  const chev = h("span", "setpickchev");
  chev.appendChild(settingsMark("next"));
  button.replaceChildren(names, chev);
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  const list = h("div", "setpicklist");
  list.id = button.id + "list";
  list.setAttribute("role", "listbox");
  const label = button.getAttribute("aria-labelledby");
  if (label) list.setAttribute("aria-labelledby", label.split(" ")[0]);
  button.setAttribute("aria-controls", list.id);
  let entries = [], chosen = "", items = [], open = false;
  const at = () => Math.max(0, entries.findIndex(e => e.value === chosen));
  function paint(){
    const on = at();
    names.replaceChildren(...entries.map((e, i) => {
      const name = h("span", "setpickname" + (i === on ? " on" : ""), e.name);
      if (i === on) name.id = button.id + "name";
      return name;
    }));
    items = entries.map((e, i) => {
      const item = h("button", "setpickitem" + (i === on ? " on" : ""), e.name);
      item.type = "button";
      item.tabIndex = -1;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(i === on));
      item.addEventListener("click", () => pick(i));
      return item;
    });
    list.replaceChildren(...items);
  }
  // under the field, its left edge on the field's, and at least as wide; over it when
  // only the room above holds it whole, and never past the page's edge. a list that
  // neither side holds whole but the page does stands on the page's edge on the side
  // with more room, over the field only as far as it must, so it shows whole; only a
  // list longer than the page is cut, to the side with more room, and scrolls, the edge
  // it can still scroll past fading out (edges)
  const EDGE = 8, GAP = 4;
  function place(host){
    const room = host.getBoundingClientRect(), b = button.getBoundingClientRect();
    const parent = list.offsetParent || doc.documentElement;
    const p = parent.getBoundingClientRect();
    list.style.minWidth = b.width + "px";
    list.style.maxHeight = "";
    const tall = list.offsetHeight, wide = list.offsetWidth;
    const first = room.top + EDGE, last = room.bottom - EDGE;
    const below = last - (b.bottom + GAP), above = b.top - GAP - first;
    let top = b.bottom + GAP, fits = tall;
    if (tall > below){
      if (tall <= above) top = b.top - GAP - tall;
      else if (tall <= last - first) top = below >= above ? last - tall : first;
      else if (below >= above) fits = below;
      else { fits = above; top = b.top - GAP - above; }
    }
    if (fits < tall) list.style.maxHeight = fits + "px";
    const left = Math.max(room.left + EDGE, Math.min(b.left, room.right - EDGE - wide));
    // from the parent's padding edge, inside its border
    list.style.top = top - p.top - parent.clientTop + parent.scrollTop + "px";
    list.style.left = left - p.left - parent.clientLeft + parent.scrollLeft + "px";
  }
  // a list that scrolls is marked at each edge it can still scroll past (data-up,
  // data-down), where its entries fade out into its white (.setpicklist in
  // card-tokens.css), so the cut reads as more to come
  function edges(){
    list.toggleAttribute("data-up", list.scrollTop > 0);
    list.toggleAttribute("data-down", list.scrollTop + list.clientHeight < list.scrollHeight - 1);
  }
  list.addEventListener("scroll", edges);
  // the entry the focus is on is kept in view, clear of the fades
  const FADE = 22;
  function reveal(item){
    const over = list.clientHeight < list.scrollHeight ? FADE : 0;
    if (item.offsetTop - over < list.scrollTop) list.scrollTop = item.offsetTop - over;
    else if (item.offsetTop + item.offsetHeight + over > list.scrollTop + list.clientHeight)
      list.scrollTop = item.offsetTop + item.offsetHeight + over - list.clientHeight;
  }
  function openList(){
    if (open || !entries.length) return;
    open = true;
    const host = button.closest(".sp-page") || doc.body;
    host.appendChild(list);
    button.setAttribute("aria-expanded", "true");
    place(host);
    list.scrollTop = 0;
    reveal(items[at()]);
    edges();
    items[at()].focus({ preventScroll: true });
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("scroll", scrolled, true);
    win.addEventListener("resize", away);
  }
  function close(back){
    if (!open) return;
    open = false;
    doc.removeEventListener("pointerdown", outside, true);
    doc.removeEventListener("scroll", scrolled, true);
    win.removeEventListener("resize", away);
    const had = list.contains(doc.activeElement);
    list.remove();
    button.setAttribute("aria-expanded", "false");
    if (back || had) button.focus({ preventScroll: true });
  }
  const away = () => close();
  const outside = (e) => {
    const t = e.target;
    if (t && !list.contains(t) && !button.contains(t)) close();
  };
  const scrolled = (e) => { if (e.target !== list) close(); };
  function pick(i){
    close(true);
    const e = entries[i];
    if (!e || i === at() && e.value === chosen) return;
    chosen = e.value;
    paint();
    opts.choose(e.value);
  }
  button.addEventListener("click", () => (open ? close(true) : openList()));
  button.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); openList(); }
  });
  list.addEventListener("keydown", e => {
    const i = items.indexOf(doc.activeElement), last = items.length - 1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End"){
      e.preventDefault();
      e.stopPropagation();
      const next = e.key === "Home" ? 0 : e.key === "End" ? last : Math.min(last, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)));
      items[next].focus({ preventScroll: true });
      reveal(items[next]);
    } else if (e.key === "Escape" && !imeKey(e)){
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab"){
      e.preventDefault();
      close(true);
    }
  });
  return {
    show(next, value){
      const was = open;
      if (was) close();
      if (Array.isArray(next)) entries = next.filter(e => e && typeof e.value === "string" && typeof e.name === "string");
      chosen = typeof value === "string" ? value : "";
      paint();
      if (was) openList();
    },
    close: () => close(),
  };
}

// ---- the default orchestrator's harness, model and effort -----------------------
// Settings, Default orchestrator holds the Harness, Model and Effort rows under the agents'
// sign-in rows, the same on the Mac board and the phone: three picks from a list
// (settingsPick) of the board's agentharness, agentmodel and agenteffort settings, which
// the operators follow for every project (there is no harness of a project's own). Each
// has Default first, no value saved. The Model list holds the models of the harness
// shown (the harness Default is, first, while Default is shown), and the Effort list the
// levels the harness's own default model, or the model picked, accepts; both come from the
// board (GET /agent-models, agent_names.choices). A harness shown for a saved model of
// another harness than Default's, with no harness saved, is that model's: a model saved
// before the harness was runs on its own. A choice that leaves the model or the effort
// shown one the new list has no entry for puts it back to Default, and every choice saves
// all three together (opts.save) so the operators never read a half of it
function orchestratorView(choices, saved){
  const kept = (list, value) => (value && list.some(e => e.value === value) ? value : "");
  if (!choices) return { harnesses: null, models: null, efforts: null, harness: "", model: "", effort: "" };
  const own = (choices.models.find(m => m.value && m.value === saved.model) || { harness: "" }).harness || "";
  let harness = kept(choices.harnesses, saved.harness);
  if (!harness && !saved.harness && own && own !== choices.first) harness = kept(choices.harnesses, own);
  const runs = harness || choices.first;
  const models = choices.models.filter(m => !m.value || m.harness === runs);
  const model = kept(models, saved.model);
  const efforts = choices.efforts[model || runs] || [{ value: "", name: "Default" }];
  return { harnesses: choices.harnesses, models, efforts, harness, model, effort: kept(efforts, saved.effort) };
}
function orchestratorPicks(buttons,
                           opts){
  let choices = null, saved = { harness: "", model: "", effort: "" };
  const picks = {
    harness: settingsPick(buttons.harness, { choose: value => choose("harness", value) }),
    model: settingsPick(buttons.model, { choose: value => choose("model", value) }),
    effort: settingsPick(buttons.effort, { choose: value => choose("effort", value) }),
  };
  function paint(){
    const now = orchestratorView(choices, saved);
    picks.harness.show(now.harnesses, now.harness);
    picks.model.show(now.models, now.model);
    picks.effort.show(now.efforts, now.effort);
  }
  function choose(which, value){
    const now = orchestratorView(choices, saved);
    const to = { harness: now.harness, model: now.model, effort: now.effort };
    to[which] = value;
    // a harness chosen takes a model of another harness back to Default here, before the view
    // would take the model's own harness for the one shown
    if (which === "harness" && choices){
      const own = choices.models.find(m => m.value && m.value === to.model);
      if (!own || own.harness !== (value || choices.first)) to.model = "";
    }
    const next = orchestratorView(choices, to);
    saved = { harness: next.harness, model: next.model, effort: next.effort };
    paint();
    opts.save(saved);
  }
  return {
    show(next, kept){
      if (next) choices = next;
      saved = { harness: kept.harness || "", model: kept.model || "", effort: kept.effort || "" };
      paint();
    },
    close(){
      picks.harness.close();
      picks.model.close();
      picks.effort.close();
    },
  };
}

// ---- the auto-handoff threshold ---------------------------------------------
// Settings, Default orchestrator holds the Auto-handoff row under Effort, the same on the Mac board and
// the phone: how full a conversation's context window is, in percent, when the operator
// hands the project's conversation off to a new one. It is a field for a whole number
// from HANDOFF_LOWEST to HANDOFF_HIGHEST with a % after it (.setnum in card-tokens.css),
// the range handoff_percent in agent_names.py takes, kept as the board's autohandoff
// setting: the number's digits, and none for the default, HANDOFF_DEFAULT, which the
// board and the operator also take for any other value, so the field shows the default
// for such a value too. Only digits go in: a key that types anything else does nothing,
// and a paste holding anything else, or more digits than the field's two, is refused.
// Up and Down add or take one within the range, again at the key's own repeat while it
// is held, and change only the number shown. The number is saved on Enter and when the
// field loses focus (Tab, a press anywhere else), as the profile's fields are: one in
// the range goes to opts.save as its digits, or null for the default, and anything else,
// an empty field included, puts the saved number back with nothing saved. show takes the
// value as the board keeps it; one that comes while the number is being changed waits
// for the change to be saved or put back
const HANDOFF_DEFAULT = "33";
const HANDOFF_LOWEST = 10;
const HANDOFF_HIGHEST = 80;
const HANDOFF_DIGITS = 2;
// the percent a field's text or a saved value names, or null for one out of the range
function handoffNumber(text){
  if (typeof text !== "string" || !/^[0-9]{1,2}$/.test(text)) return null;
  const n = Number(text);
  return n >= HANDOFF_LOWEST && n <= HANDOFF_HIGHEST ? n : null;
}
function handoffField(input, opts){
  let kept = HANDOFF_DEFAULT, changing = false, good = "";
  const onlyDigits = (text) => /^[0-9]*$/.test(text);
  const put = (text) => { input.value = good = text; };
  function commit(){
    const n = handoffNumber(input.value);
    changing = false;
    if (n === null){ put(kept); return; }
    put(String(n));
    if (String(n) === kept) return;
    kept = String(n);
    opts.save(kept === HANDOFF_DEFAULT ? null : kept);
  }
  input.addEventListener("beforeinput", e => {
    if (e.data != null && !onlyDigits(e.data) && e.cancelable) e.preventDefault();
  });
  input.addEventListener("paste", e => {
    const text = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
    const from = input.selectionStart ?? input.value.length, to = input.selectionEnd ?? from;
    if (!/^[0-9]+$/.test(text) || input.value.length - (to - from) + text.length > HANDOFF_DIGITS) e.preventDefault();
  });
  // what got past the keys (a drop, a word the keyboard finished) goes back out
  input.addEventListener("input", () => {
    changing = true;
    if (onlyDigits(input.value) && input.value.length <= HANDOFF_DIGITS) good = input.value;
    else input.value = good;
  });
  input.addEventListener("keydown", e => {
    if (imeKey(e)) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown"){
      e.preventDefault();
      e.stopPropagation();
      const now = /^[0-9]+$/.test(input.value) ? Number(input.value) : Number(kept);
      put(String(Math.min(HANDOFF_HIGHEST, Math.max(HANDOFF_LOWEST, now + (e.key === "ArrowUp" ? 1 : -1)))));
      input.setSelectionRange(input.value.length, input.value.length);
      changing = true;
    } else if (e.key === "Enter"){
      e.preventDefault();
      e.stopPropagation();
      commit();
    }
  });
  input.addEventListener("blur", commit);
  return {
    show(value){
      const n = handoffNumber(value);
      kept = n === null ? HANDOFF_DEFAULT : String(n);
      if (!changing) put(kept);
    },
  };
}

// ---- the approved addresses -------------------------------------------------
// Settings, Experimental, Approved addresses: the https addresses the magic box's website kind may
// show though they are on a tailnet, a home network or this computer (the approvedaddresses
// setting, a JSON list of origins). Only these pages keep it; an agent's call to change it is
// refused. Each entry is an origin (https, host, port): a pasted address with a path is kept as
// its origin, and http is not taken. One list is drawn in els.list, each entry with Remove,
// and one field and Add put another in; Enter in the field adds. opts.save takes the list after
// an add or a remove and answers whether it was kept (a request that did not go through puts
// the list back and says so). show takes the setting's value as the board keeps it
const APPROVED_ADDRESS_MAX = 50;
function approvedOrigin(text){
  let said = String(text || "").trim();
  if (!said || /[\s\\]/.test(said) || said.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(said)) said = "https://" + said;
  let url;
  try { url = new URL(said); } catch (err){ return null; }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  return url.origin;
}
function approvedList(value){
  let listed = [];
  try { listed = value ? JSON.parse(value) : []; } catch (err){ return []; }
  if (!Array.isArray(listed)) return [];
  const out = [];
  for (const one of listed){
    const origin = typeof one === "string" ? approvedOrigin(one) : null;
    if (origin && !out.includes(origin)) out.push(origin);
  }
  return out;
}
function approvedAddressesField(els, opts){
  let kept = [], busy = false;
  const say = (words) => { els.note.textContent = words; };
  function draw(){
    els.list.textContent = "";
    for (const origin of kept){
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.className = "apaddr";
      name.textContent = origin;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "sp-btn apremove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove " + origin);
      remove.addEventListener("click", () => change(kept.filter(one => one !== origin), ""));
      row.append(name, remove);
      els.list.appendChild(row);
    }
    els.list.hidden = !kept.length;
  }
  function change(next, after){
    if (busy) return;
    busy = true;
    const before = kept;
    kept = next;
    draw();
    say("");
    Promise.resolve(opts.save(next)).then(ok => ok, () => false).then(ok => {
      busy = false;
      if (ok){ if (after) say(after); return; }
      kept = before;
      draw();
      say("Could not save. Try again.");
    });
  }
  function add(){
    const text = els.input.value.trim();
    if (!text) return;
    const origin = approvedOrigin(text);
    if (!origin){ say("Only https addresses can be approved, such as https://bob.tail1234.ts.net."); return; }
    if (kept.includes(origin)){ say("That address is already approved."); els.input.value = ""; return; }
    if (kept.length >= APPROVED_ADDRESS_MAX){ say("The list is full."); return; }
    els.input.value = "";
    change([...kept, origin], "");
  }
  els.add.addEventListener("click", add);
  els.input.addEventListener("keydown", e => {
    if (imeKey(e)) return;
    if (e.key === "Enter"){ e.preventDefault(); e.stopPropagation(); add(); }
  });
  els.input.addEventListener("input", () => say(""));
  draw();
  return {
    show(value){
      if (busy) return;
      kept = approvedList(value);
      draw();
    },
  };
}

// ---- the feedback box -------------------------------------------------------
// Settings, Improvements holds a box to write feedback in, the same on the Mac
// board and the phone (the markup is each page's own, in its #setsrc). It works
// in four states, painted on the box as data-state:
//   locked     the profile has no name or no email: the box and the arrow are
//              greyed and cannot be used, and one grey line says why
//   idle       typing; the send arrow stands at the box's bottom right corner
//              while there is anything typed, as a card's typing box shows its own
//   counting   the arrow has turned into a cross with a round bar filling
//              around it; the person has FEEDBACK_WAIT_MS to press the cross,
//              which cancels with nothing sent and the words kept. the box
//              cannot be edited meanwhile, so what is sent is what was read
//   sending    the bar is full and the message is on its way
// A message that went empties the box; one that did not leaves the words and
// says so in one grey line. els holds box (the element that wears data-state),
// ta, send and note. opts.send(text) answers a promise of whether it went,
// opts.enter(e) says whether that key is the page's Enter-sends rule, and
// opts.ready is whether the profile has its name and email. A page that draws
// its own caret over the box (the Mac board's block) hands in opts.moved, called
// once the words have been changed from code: emptying the box fires no input,
// key or selection event, so that caret would stay where the sent words ended.
// The page's timer can be handed in as opts.wait (milliseconds) for the tests
const FEEDBACK_WAIT_MS = 3000;
const FEEDBACK_LINES = {
  locked: "Fill in your name and email in Profile to send feedback.",
  failed: "Did not send. Try again.",
  sent: "Sent. Thank you.",
};
function feedbackBox(els, opts){
  const wait = opts.wait == null ? FEEDBACK_WAIT_MS : opts.wait;
  let ready = !!opts.ready, state = "idle", line = "", timer = null, words = "";
  const typed = () => els.ta.value.trim() !== "";
  function paint(){
    els.box.dataset.state = ready ? state : "locked";
    els.box.style.setProperty("--fb-ms", wait + "ms");
    els.ta.disabled = !ready;
    els.ta.readOnly = state !== "idle";
    els.send.disabled = !ready || state === "sending";
    els.send.classList.toggle("show", state !== "idle" || typed());
    els.send.setAttribute("aria-label", state === "counting" ? "Cancel sending" : "Send feedback");
    els.note.textContent = ready ? line : FEEDBACK_LINES.locked;
  }
  function cancel(){
    if (state !== "counting") return;
    clearTimeout(timer);
    timer = null;
    state = "idle";
    paint();
  }
  function start(){
    if (!ready || state !== "idle" || !typed()) return;
    words = els.ta.value;
    line = "";
    state = "counting";
    timer = setTimeout(finish, wait);
    paint();
  }
  function finish(){
    timer = null;
    state = "sending";
    paint();
    Promise.resolve().then(() => opts.send(words)).then(went => went === true, () => false).then(went => {
      state = "idle";
      if (went){ els.ta.value = ""; line = FEEDBACK_LINES.sent; }
      else line = FEEDBACK_LINES.failed;
      paint();
      if (went && opts.moved) opts.moved();
    });
  }
  els.send.addEventListener("click", () => { if (state === "counting") cancel(); else start(); });
  els.ta.addEventListener("input", () => { line = ""; paint(); });
  els.ta.addEventListener("keydown", e => {
    if (!opts.enter(e)) return;
    e.preventDefault();
    if (!e.repeat) start();
  });
  paint();
  return {
    // the profile gained or lost its name or its email; losing one stops a send
    // that is counting down
    setReady(now){
      ready = !!now;
      if (!ready) cancel();
      paint();
    },
    cancel,
    state: () => (ready ? state : "locked"),
  };
}

// the feedback box on its own, for the Mac board's bar: the pill there opens a
// sheet in the middle of the window over the same dark veil as Settings, holding
// the box's row (its title, its grey line, the box and its one note line) and
// nothing else. there is only one box: the row is lifted out of Settings,
// Improvements into the sheet while it is open and set back after the fade out,
// so the words typed, a send counting down and the greyed state are the same in
// both places. a press on the veil outside the sheet and Escape put it away;
// closing never touches the words or a send already counting, whose timer is the
// box's own. opts carries onOpen and onClose for the page's own bookkeeping
function feedbackOverlay(host, row, opts){
  const veil = h("div", "qn-veil sp-veil fb-veil");
  veil.setAttribute("aria-hidden", "true");
  const sheet = h("div", "qn-glass sp-page sp-mac fb-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  const title = row.querySelector(".setlabel span");
  sheet.setAttribute("aria-label", title ? title.textContent : "Send feedback");
  // a press on bare glass leaves focus on the sheet, so Escape still reaches the veil
  sheet.tabIndex = -1;
  const pane = h("div", "sp-pane on");
  sheet.appendChild(pane);
  veil.appendChild(sheet);
  host.appendChild(veil);
  const seat = document.createComment("feedback");   // where the row stands in Settings
  row.before(seat);
  let open = false, back = null, downOutside = false, putBack = 0;
  function seatRow(){
    clearTimeout(putBack);
    putBack = 0;
    if (!open && row.parentNode !== seat.parentNode) seat.after(row);
  }
  function focusBox(){
    const ta = row.querySelector("textarea");
    (ta && !ta.disabled ? ta : sheet).focus({ preventScroll: true });
  }
  // for the page, once a greyed box has woken: the box takes the focus unless
  // something in the sheet already holds it
  function focusWoken(){
    const at = document.activeElement;
    if (open && (!at || at === sheet || !sheet.contains(at))) focusBox();
  }
  function openOverlay(){
    if (open) return;
    open = true;
    back = document.activeElement;
    clearTimeout(putBack);
    putBack = 0;
    pane.appendChild(row);
    veil.classList.add("open");
    veil.setAttribute("aria-hidden", "false");
    if (opts.onOpen) opts.onOpen();
    focusBox();
  }
  function close(){
    if (!open) return;
    open = false;
    veil.classList.remove("open");
    veil.setAttribute("aria-hidden", "true");
    if (opts.onClose) opts.onClose();
    const to = back;
    back = null;
    if (to && to.isConnected && typeof to.focus === "function") to.focus({ preventScroll: true });
    else if (sheet.contains(document.activeElement)) document.activeElement.blur();
    // the row stays in the sheet through the fade out, then goes home
    putBack = setTimeout(seatRow, 320);
  }
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" && !imeKey(e)){ e.preventDefault(); close(); }
  });
  // a press that starts and ends on the veil, outside the sheet, puts it away;
  // a selection dragged out of the box and let go on the veil does not
  veil.addEventListener("pointerdown", e => { downOutside = e.target === veil; });
  veil.addEventListener("click", e => {
    if (downOutside && e.target === veil) close();
    downOutside = false;
  });
  // and focus cannot wander onto the board behind it
  document.addEventListener("focusin", e => {
    if (open && !sheet.contains(e.target)) focusBox();
  });
  return { open: openOverlay, close, isOpen: () => open, seat: seatRow, focus: focusWoken, root: veil };
}

// ---- "Report to developer" ---------------------------------------------------
// Where something failed on the board's pages (an agent that could not start,
// a message or a card the board turned down, speech to text that failed, an
// agent that stopped unexpectedly), a "Report to developer" button sends what
// failed to the developer, the same on the Mac board and the phone. A press
// asks the board for the report exactly as it would go (POST /report?preview=1)
// and shows it over the page, with REPORT_WAIT_S seconds to cancel; then the
// board sends it (POST /report) and the sheet says whether it went, and why not.
// The board is the one way a report goes from these pages: a send that does not
// get through is said with its reason and never tried another way. One sheet at
// a time. A sheet can open as a notice first (an agent that stopped
// unexpectedly): its words with OK and "Report to developer"; Cancel on the
// report goes back to the notice, and OK closes it (opts.onOk). fields are what
// failed: step (where), reason (what the person saw), error (the raw error) and
// lines (the last lines of the step's output), which the board adds the
// version and the macOS version to
const REPORT_WAIT_S = 3;
const REPORT_BUTTON = "Report to developer";
const REPORT_WORDS = {
  title: "This report goes to the developer",
  counting: (n) => `Sending in ${n} second${n === 1 ? "" : "s"}`,
  cancel: "Cancel",
  sending: "Sending…",
  ok: "OK",
  sent: "Report sent.",
  failed: (why) => `Report not sent: ${why}.`,
  unreachable: "the board could not be reached",
};
const REPORT_LABELS = {
  step: "Where it failed", reason: "What you saw", error: "Error", lines: "Last lines",
  facilitator_version: "Facilitator version", macos_version: "macOS version",
};
let reportSheet = null;

// the report as the sheet shows it: each property on a line of its own under its label,
// the last lines under theirs, in the order the board sends them
function reportShown(props){
  return Object.entries(props).map(([key, value]) =>
    (key === "lines" ? `${REPORT_LABELS[key] || key}:\n${value}` : `${REPORT_LABELS[key] || key}: ${value}`)).join("\n");
}
// what the board answers a report: its properties, and on a send whether it went
async function reportAsk(fields, preview){
  const body = { step: String(fields.step || "") };
  for (const key of ["reason", "error", "lines"]) if (fields[key] != null) body[key] = fields[key];
  let r;
  try {
    r = await fetch("/report" + (preview ? "?preview=1" : ""), { method: "POST", body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000) });
  } catch (e) { return { ok: false, error: REPORT_WORDS.unreachable }; }
  let said = null;
  try { said = await r.json(); } catch (e) { said = null; }
  if (r.ok && said && said.report) return { ok: true, report: said.report };
  return { ok: false, error: (said && said.error) || `the board answered ${r.status}`, report: said && said.report };
}
// the sheet over the page. notice, when given, is the words it opens on, with OK and
// "Report to developer"; without it the report is asked for at once
function openReport(fields, opts){
  opts = opts || {};
  if (reportSheet) return null;
  const back = document.activeElement;
  const veil = h("div", "qn-veil rpt-veil open");
  const sheet = h("div", "qn-glass rpt-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.tabIndex = -1;
  const words = h("p", "rpt-text", opts.notice || "");
  const title = h("p", "rpt-title", REPORT_WORDS.title);
  const body = h("pre", "rpt-body");
  const line = h("span", "rpt-line");
  const buttons = h("span", "rpt-btns");
  const report = h("button", "rpt-b rpt-report", REPORT_BUTTON);
  const main = h("button", "rpt-b rpt-main", REPORT_WORDS.ok);
  report.type = main.type = "button";
  buttons.append(report, main);
  const foot = h("div", "rpt-foot");
  foot.append(line, buttons);
  sheet.append(words, title, body, foot);
  veil.appendChild(sheet);
  document.body.appendChild(veil);
  let phase = "", left = 0, timer = 0, sent = false;
  const show = (what) => {
    phase = what;
    const notice = what === "notice";
    words.hidden = !notice;
    title.hidden = body.hidden = notice || what === "asking";
    report.hidden = !(what === "notice" && !sent);
    report.disabled = false;
    main.disabled = what === "sending" || what === "asking";
    main.textContent = what === "counting" || what === "sending" ? REPORT_WORDS.cancel : REPORT_WORDS.ok;
    sheet.dataset.phase = what;
  };
  const close = () => {
    clearInterval(timer);
    if (!veil.isConnected) return;
    veil.remove();
    if (reportSheet === api) reportSheet = null;
    document.removeEventListener("focusin", keep, true);
    if (back && back.isConnected && typeof back.focus === "function") back.focus({ preventScroll: true });
  };
  // a notice goes back to its words, with the button again while nothing went
  const done = (answer) => {
    sent = sent || answer.ok;
    line.textContent = answer.ok ? REPORT_WORDS.sent : REPORT_WORDS.failed(answer.error || REPORT_WORDS.unreachable);
    show(opts.notice ? "notice" : "done");
    main.focus({ preventScroll: true });
  };
  const ask = async () => {
    show("asking");
    line.textContent = "";
    const shown = await reportAsk(fields, true);
    if (!veil.isConnected) return;
    if (!shown.ok){ done(shown); return; }
    body.textContent = reportShown(shown.report);
    left = REPORT_WAIT_S;
    line.textContent = REPORT_WORDS.counting(left);
    show("counting");
    main.focus({ preventScroll: true });
    timer = window.setInterval(() => {
      left -= 1;
      if (left > 0){ line.textContent = REPORT_WORDS.counting(left); return; }
      clearInterval(timer);
      show("sending");
      line.textContent = REPORT_WORDS.sending;
      reportAsk(fields, false).then(answer => { if (veil.isConnected) done(answer); });
    }, 1000);
  };
  // Cancel while it counts goes back to where the sheet began; OK closes it
  const cancel = () => {
    clearInterval(timer);
    line.textContent = "";
    if (opts.notice){ show("notice"); report.focus({ preventScroll: true }); }
    else close();
  };
  const ok = () => {
    if (phase === "counting"){ cancel(); return; }
    if (phase === "sending" || phase === "asking") return;
    close();
    if (opts.onOk) opts.onOk();
  };
  report.addEventListener("click", () => { if (phase === "notice" && !sent) ask(); });
  main.addEventListener("click", ok);
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape" && !imeKey(e)){ e.preventDefault(); ok(); }
  });
  // focus stays on the sheet while it is up
  const keep = (e) => {
    if (veil.isConnected && !sheet.contains(e.target)) (report.hidden ? main : report).focus({ preventScroll: true });
  };
  document.addEventListener("focusin", keep, true);
  const api = { close, id: opts.id || "", root: veil };
  reportSheet = api;
  if (opts.notice){ show("notice"); report.focus({ preventScroll: true }); }
  else ask();
  return api;
}
// the button, for a place that shows one: fields() says what failed when it is pressed
function reportButton(fields, cls){
  const b = h("button", "rptbtn" + (cls ? " " + cls : ""), REPORT_BUTTON);
  b.type = "button";
  b.addEventListener("click", e => {
    e.stopPropagation();
    const f = fields();
    if (f) openReport(f);
  });
  return b;
}
// a short note that says a failure, with the button after its words; the note keeps its
// words in dataset.said, which a timer that clears it compares, since the button is part of
// its text
function reportNote(note, text, fields){
  note.textContent = text || "";
  if (text) note.dataset.said = text;
  else delete note.dataset.said;
  if (text && fields) note.appendChild(reportButton(() => fields, "rptnote"));
}
// the html pages waiting to be drawn and checked before they are posted (checks, on every
// reading, _check_reading in server.py): one the page takes (GET /magic/check) is drawn in
// hidden copies at the places the box shows a page at (MagicBox.CHECK_PLACES, or its design
// width alone), each sealed as the box's own page is and gone once it has answered, and the
// verdict (MagicBox.judge) is sent back (POST /magic/check). The first page to ask has it, so
// when the Mac's board and the phone are both open one of them does it. A widget's page is
// answered an empty record, so it draws as it will for someone who has never used it; nothing
// else a page asks of the board is done, and nothing is copied or kept
const CHECK_MOST = 5000;
const checkSeen = new Set();
function magicChecks(list){
  for (const ask of list || []){
    if (checkSeen.has(ask.id)) continue;
    checkSeen.add(ask.id);
    if (checkSeen.size > 50) checkSeen.delete(checkSeen.values().next().value);
    magicCheck(ask).catch(() => {});
  }
}
async function magicCheck(ask){
  const got = await fetch("/magic/check?id=" + encodeURIComponent(ask.id), { cache: "no-store", credentials: "same-origin" });
  if (!got.ok) return;
  const cand = await got.json();
  const design = cand.width || 0;
  const places = design ? [{ place: "design", width: design, tall: false, sized: true, height: 800 }] : MagicBox.CHECK_PLACES;
  const reports = {};
  const frames = [];
  await Promise.all(places.map(place => new Promise(done => {
    const frame = document.createElement("iframe"), word = "magic-" + Math.random().toString(36).slice(2);
    const finish = () => { removeEventListener("message", listen); clearTimeout(limit); done(); };
    const listen = (e) => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data;
      if (typeof m === "string"){
        // loaded: it goes quiet, as a page kept out of sight does, and then says what it measured
        if (m === word){ try { frame.contentWindow.postMessage(word + " hush", "*"); } catch (_) {} }
        else if (m.startsWith(word + " check ")){
          try { reports[place.place] = JSON.parse(m.slice(word.length + 7)); } catch (_) { reports[place.place] = null; }
          finish();
        }
      } else if (m && typeof m === "object" && m.jsonrpc === "2.0" && typeof m.id === "string" && typeof m.method === "string"){
        const say = (r) => { try { frame.contentWindow.postMessage({ jsonrpc: "2.0", id: m.id, ...r }, "*"); } catch (_) {} };
        if (m.method === "widget/ready") say({ result: { thread: [], trev: 0, state: null, srev: 0 } });
        else if (m.method === "widget/state") say({ result: { srev: 1 } });
        else if (m.method === "page/copy") say({ result: { copied: true } });
        else say({ error: { code: -32001, message: "not while the page is checked" } });
      }
    };
    const limit = setTimeout(finish, CHECK_MOST);
    addEventListener("message", listen);
    frame.setAttribute("sandbox", MagicBox.PAGE_SANDBOX);
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.inert = true;
    Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: place.width + "px", height: place.height + "px",
      border: "0", visibility: "hidden", pointerEvents: "none" });
    frame.srcdoc = MagicBox.holderDoc(MagicBox.pageDoc(cand.html, word, place.sized, place.tall, !!cand.widget, { check: true }));
    document.body.appendChild(frame);
    frames.push(frame);
  })));
  for (const frame of frames) frame.remove();
  const verdict = MagicBox.judge(reports, design);
  await fetch("/magic/check?id=" + encodeURIComponent(ask.id), { method: "POST", credentials: "same-origin",
    body: JSON.stringify({ ran: verdict.ran, refuse: verdict.refuse, warn: verdict.warn }) });
}
// a card's reply that says a failure (the board's replyReport): the button under its words,
// which sends where it failed, the raw error and the reply as the person read it
function replyReportRow(el, b, text){
  const report = b && b.replyReport;
  el.reply.dataset.report = report ? JSON.stringify(report) : "";
  if (!report) return;
  const row = h("div", "rptrow");
  row.appendChild(reportButton(() => ({ step: report.step, reason: String(text || ""), error: report.error })));
  el.reply.appendChild(row);
}

// ---- the steps auto mode blocked, under a reply -------------------------------------
// the board keeps each blocked step whole (server.py _steps_checked) and hands it over as data: a
// card's reading carries replySteps for the reply on it, and a page of the history carries its own
// steps in its replyMeta. the pages draw one faint line under the agent's words, "N steps blocked,
// work carried on", closed; a tap opens the steps on elbow lines, each row the step's name (its
// command when it has none), and a tap on a row opens its command in the board's own code block with
// auto mode's reason as the label in the corner. the words of the line are the board's (head), and
// every name, command and reason goes in as text, never as html. a reply of steps alone draws the
// line and no words. the steps that wait for the person's answer (state "waiting") are the Stopped
// box: the line is not faint and wears the alert, the list is open, and the waiting step is a row
// open on its command, with the red mark and, on the Mac, "blocked" (the carried rows say "carried
// on"; the phone's rows are narrow and say "blocked" alone), and under the command a box of the
// agent's own explanation of the step (the board's explain, plain text, left out when there is none)
// and the two buttons, "Allow it" and "Ask for another way"
//
// the drawing is made once, from the data, and the folds the reader opened are kept in the page's
// memory by card, reply and fold, so a card drawn again (a step has come, an older page is left)
// opens them as they were. a reload goes back to the defaults: closed
const STEP_ICON_INFO = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.2M12 7.8h.01"/></svg>';
const STEP_CHEV = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const STEP_MARK_CARRIED = '<svg class="mk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>';
const STEP_ICON_ALERT = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l9.4 16.2H2.6z"/><path d="M12 10v4.4M12 17.2h.01"/></svg>';
const STEP_MARK_STOP = '<svg class="mk stop" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="M12 6.8v6.2M12 16.9h.01"/></svg>';
// the two buttons of the Stopped box: the words on them are also the person's message when one is tapped
const STEP_ALLOW = "Allow it", STEP_ANOTHER = "Ask for another way";
// the copy glyph the code block's own button wears (card-markdown.js), so a copy that puts the tick
// on it and then this back leaves the button as it was
const STEP_COPY_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const stepFolds = new Map();   // card, reply and fold -> open, for a fold the reader has moved
// the steps a reading or a page of the history carries, or null when it has none
function stepsOf(from){
  return from && Array.isArray(from.steps) && from.steps.length ?
    { head: String(from.head || ""), alone: !!from.alone, steps: from.steps } : null;
}
// what a drawing was made from, so a change in the steps alone is seen
function stepsKey(steps){ return steps ? JSON.stringify(steps) : ""; }
// the steps drawn after the reply's words, and what they were drawn from kept on it (dataset.steps).
// read: a page of the history, which shows what was asked and never buttons
function stepsRow(el, card, reply, steps, read = false){
  el.reply.dataset.steps = stepsKey(steps);
  if (steps) el.reply.appendChild(stepsBlock(card || "", reply || "", steps, read));
}
// the button a step's two buttons were last tapped with, by card and step, for the time between the
// tap and the board's reading that carries the answer (step.answer): the buttons stand pressed and
// off from the tap, and the board's own word is the one that stands once it has come. a send the
// board turned down, or one taken back, lets it go, and the buttons are live again
const stepPicks = new Map();
// the drawing of each box's buttons by the same key, so a pick that comes or goes is shown at once
// without drawing the card again
const stepPaints = new Map();
const stepPickKey = (card, step) => card + "\n" + step;
function stepPickSet(card, step, via){
  const key = stepPickKey(card, step);
  stepPicks.set(key, via);
  const paint = stepPaints.get(key);
  if (paint) paint();
}
function stepPickClear(card, step){
  const key = stepPickKey(card, step);
  if (!stepPicks.delete(key)) return;
  const paint = stepPaints.get(key);
  if (paint) paint();
}
// how a page sends a button: the Mac board and the phone each say (5-board.ts, 6-phone.ts). It is
// the person's own message, the words on the button, under the card's operation like any send, with
// via and step on it so the board marks the step answered
const stepAnswerPage = { send(){} };
function stepsBlock(card, reply, steps, read = false){
  const key = (fold) => card + "\n" + reply + "\n" + fold;
  // the Stopped case: some step waits for the person's answer
  const stopped = steps.steps.some(step => step.state === "waiting");
  // a fold is a button and the grid row it opens: closed it is 0 high and hidden, open it is as
  // high as what it holds, and the sheet moves between the two (.col). what it holds is built the
  // first time it opens, a long command included. shown is how it stands until the reader moves it
  const fold = (name, button, col, fill, change, shown = false) => {
    const set = (open) => {
      if (open) fill();
      button.setAttribute("aria-expanded", String(open));
      col.toggleAttribute("data-open", open);
      if (change) change(open);
    };
    const kept = stepFolds.get(key(name));
    set(kept === undefined ? shown : kept);
    button.addEventListener("click", e => {
      e.stopPropagation();
      const open = button.getAttribute("aria-expanded") !== "true";
      stepFolds.set(key(name), open);
      set(open);
    });
  };
  const col = (inner) => {
    const outer = h("div", "col"), body = h("div", "colin");
    body.appendChild(inner);
    outer.appendChild(body);
    return outer;
  };
  const blk = h("div", steps.alone ? "blk alone" : "blk"), ab = h("div", "ab");
  const head = h("button", "abh");
  head.type = "button";
  head.innerHTML = stopped ? STEP_ICON_ALERT : STEP_ICON_INFO;
  head.appendChild(h("span", "t", steps.head));
  head.insertAdjacentHTML("beforeend", STEP_CHEV);
  const kids = h("div", "kids"), list = col(kids);
  for (const step of steps.steps){
    const waiting = step.state === "waiting";
    const kid = h("div", "kid"), row = h("button", "kr"), body = h("div", "kbody");
    row.type = "button";
    row.innerHTML = waiting ? STEP_MARK_STOP : STEP_MARK_CARRIED;
    row.appendChild(h("span", step.name ? "gp" : "gp cmd", step.name || step.command));
    // in the Stopped case a row says where its step stands: "blocked" for the one that waits and, where there
    // is room (the Mac board), "carried on" for the others. the Carried-on display says nothing of the sort
    if (stopped && (waiting || outboxPage.layout !== "phone"))
      row.appendChild(h("span", waiting ? "st stopped" : "st", waiting ? "blocked" : "carried on"));
    row.insertAdjacentHTML("beforeend", STEP_CHEV);
    kid.appendChild(row);
    kid.appendChild(col(body));
    kids.appendChild(kid);
    fold("step:" + step.id, row, kid.lastElementChild, () => {
      if (body.firstChild) return;
      body.appendChild(stepCommand(step));
      const box = waiting ? stepAnswerBox(card, step, read) : null;
      if (box) body.appendChild(box);
    }, undefined, waiting);
  }
  // the line is faint while it is closed, and goes back to the card's own ink once opened; a Stopped
  // line is never faint, and starts open
  fold("head", head, list, () => {}, open => { ab.toggleAttribute("data-faint", !stopped && !open); }, stopped);
  ab.appendChild(head);
  ab.appendChild(list);
  blk.appendChild(ab);
  return blk;
}
// the box under a waiting step's command: the agent's explanation of the step, as plain text and left
// out when there is none (never a placeholder), then the two buttons. one tap answers: the tapped
// button stands pressed and both go off, and the page sends the words on it (stepAnswerPage). the
// board's own answer, once it has come, is what stands: allow and another press their button, and
// words (the person typed instead) leave both off and neither pressed. a page of the history is read
// only, so its box is the explanation alone, and nothing at all when there was none
function stepAnswerBox(card, step, read){
  const said = typeof step.explain === "string" ? step.explain.trim() : "";
  if (read && !said) return null;
  const ans = h("div", "ans");
  if (said) ans.appendChild(h("p", "ax", said));
  if (read) return ans;
  const bar = h("div", "abar");
  const allow = h("button", "abtn main", STEP_ALLOW), other = h("button", "abtn", STEP_ANOTHER);
  allow.type = other.type = "button";
  const key = stepPickKey(card, step.id);
  const paint = () => {
    const chosen = step.answer || stepPicks.get(key) || "";
    allow.disabled = other.disabled = !!chosen;
    allow.setAttribute("aria-pressed", String(chosen === "allow"));
    other.setAttribute("aria-pressed", String(chosen === "another"));
  };
  const tap = (via) => (e) => {
    e.stopPropagation();
    if (step.answer || stepPicks.has(key)) return;
    stepPickSet(card, step.id, via);
    // a page that could not start the send leaves no button pressed for a message that never went
    try { stepAnswerPage.send(card, step.id, via, via === "allow" ? STEP_ALLOW : STEP_ANOTHER); }
    catch (error) { stepPickClear(card, step.id); throw error; }
  };
  allow.addEventListener("click", tap("allow"));
  other.addEventListener("click", tap("another"));
  bar.appendChild(allow);
  bar.appendChild(other);
  ans.appendChild(bar);
  paint();
  stepPaints.set(key, paint);
  return ans;
}
// a step's command in the board's own code block (card-markdown.js codeBlock: its copy button, its
// touch rules, its label in the corner), made from the command's text, never html. the label is
// auto mode's reason. the lines of this block wrap (.stepcmd); a break may fall after a slash, an
// underscore or a hyphen, so a long path breaks at its own parts, and the text of the block, which
// is what the copy button takes, stays exactly the command
function stepCommand(step){
  const wrap = h("div", "codeblockwrap stepcmd");
  const label = step.reason || "";
  if (label) wrap.dataset.language = label;
  if (!/\n/.test(step.command.replace(/\n$/, ""))) wrap.dataset.lines = "1";
  const copy = h("button", "copybtn");
  copy.type = "button";
  copy.setAttribute("aria-label", "copy code");
  copy.dataset.tip = "Copy Code";
  copy.innerHTML = STEP_COPY_ICON;
  wrap.appendChild(copy);
  if (label) wrap.appendChild(h("span", "codelang", label));
  const pre = h("pre", "codeblock"), code = h("code");
  const parts = step.command.match(/[^/_-]*[/_-]|[^/_-]+/g) || [""];
  parts.forEach((part, i) => {
    code.appendChild(document.createTextNode(part));
    if (i < parts.length - 1) code.appendChild(h("wbr"));
  });
  pre.appendChild(code);
  wrap.appendChild(pre);
  return wrap;
}
// the agents that stopped unexpectedly (crashes, on every reading, oldest first): the oldest
// the page has not shown opens as a notice, the moment it comes (wait: not while another pop-up is up); OK on it, here or on the other screen,
// takes it off both (POST /crash/seen). one taken off elsewhere closes here
const crashShown = new Set();
function crashNotices(list, wait = false){
  const live = new Set((list || []).map(c => c.id));
  if (reportSheet && reportSheet.id.startsWith("crash:") && !live.has(Number(reportSheet.id.slice(6)))) reportSheet.close();
  // one pop-up at a time: while the update's ready box is up the notice waits for the next reading
  if (reportSheet || wait) return;
  const next = (list || []).find(c => !crashShown.has(c.id));
  if (!next) return;
  crashShown.add(next.id);
  openReport(next.report, {
    notice: next.text, id: "crash:" + next.id,
    onOk: () => { fetch("/crash/seen?id=" + next.id, { method: "POST" }).catch(() => {}); },
  });
}

// ---- a card's magic box -----------------------------------------------------
// what a card's agent put beside it (POST /magic), drawn the same on the board,
// where the box stands beside the card, and on the phone, where it comes down
// above the card the way the card list does. each page makes one view of its
// box element (.magicbox, with a bar .mbbar, at its top on the board and at its
// foot on the phone, and a body .mbbody), says where
// the box stands and how big, and asks the view what it shows wants (want, for
// MagicBox.place or MagicBox.fit, magic-box.js). hooks.placed is called when
// what it shows has a size it did not have, hooks.openSite(url) opens a site
// that will not be framed in a new page, and hooks.escape hears Escape typed
// in an agent's page. the bar holds the cross (.mbclose) and, at its other
// end, the green button that expands the box (.mbgrow, view.expand). the box
// shows what it holds and nothing else: its title is kept by the board and
// not drawn

// the mark for opening in a new page: a page with an arrow leaving it at the top
// right, drawn in the line's own colour
const MAGIC_NEW_PAGE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4"/>' +
  '<path d="M13.5 2.5 7.5 8.5"/><path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/></svg>';
// the cross on the box's bar that puts it away: the card bar's own cross
// (.xbtn, two bars --bar-mark long and --cross-weight of that thick, with round
// ends, set across at 45 degrees), drawn on a 10 grid as one svg of --bar-mark:
// each stroke runs between 1.936 and 8.064, the bar's length less its thickness
// (10 - 1.3333), laid at 45 degrees about the middle
const MAGIC_CROSS = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3333" ' +
  'stroke-linecap="round" aria-hidden="true"><path d="M1.936 1.936L8.064 8.064M8.064 1.936L1.936 8.064"></path></svg>';
// the green button at the bar's other end, which expands the box over the
// board and puts it back: the Mac's own green window button's marks on the
// same 10 grid, in the same ink. two small triangles on the diagonal, their
// square corners out at the top left and the bottom right while the box is at
// its size (expand), and turned in to meet in the middle while it is expanded
// (reduce). their corners are rounded by a thin stroke of the same ink
const MAGIC_MARK = d => '<svg viewBox="0 0 10 10" fill="currentColor" stroke="currentColor" stroke-width=".6" ' +
  'stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"></path></svg>';
const MAGIC_GROW = MAGIC_MARK("M1.8 1.8H6L1.8 6ZM8.2 8.2H4L8.2 4Z");
const MAGIC_SHRINK = MAGIC_MARK("M4.2 4.2H0.8L4.2 0.8ZM5.8 5.8H9.2L5.8 9.2Z");
// a site's name as the site gives it, or its address's host without "www."
function magicSiteName(box){
  const site = ((box.preview || {}).site || "").trim();
  let host = "";
  try { host = new URL(box.url || "").hostname; } catch (e) {}
  return (site && site !== host ? site : host.replace(/^www\./, "")) || site || box.url || "";
}
// the ring a box shows while its agent's page is on its way, drawn the same on
// the board and on the phone (.mbring, card-tokens.css): a thin light track with a
// darker arc growing clockwise from the top as the page's text comes from the
// board, as much of it as is in against its whole size (magicBodyRead). once the
// text is in, until the page says it has loaded, the arc is full and turns, as
// the arc of a ring that cannot say how far along it is does: the ring is whole
// and its dark end goes round it. it shows only if the page is not in within
// about 150 ms (the sheet's delay), so a page that comes at once shows none.
// on: the box has something to wait for. share: how much of the text is in, 0
// to 1, or null when that is not known, which turns the ring all the while. the
// ring stands in the body, which the view keeps it in as it empties the rest
const MAGIC_RING = '<svg class="mbtrack" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/></svg>' +
  '<svg class="mbarc" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" pathLength="100"/></svg>' +
  '<svg class="mbspin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/></svg>';
function magicSign(view, on, share){
  const stage = on ? view.stage() : "";
  view.el.classList.toggle("loading", stage !== "");
  let ring = view.ring;
  if (!ring){
    if (!stage) return;
    ring = view.ring = h("div", "mbring");
    ring.setAttribute("aria-hidden", "true");
    ring.innerHTML = MAGIC_RING;
    view.body.appendChild(ring);
  }
  const turning = stage === "start" || stage === "text" && share === null;
  ring.classList.toggle("turn", turning);
  const fill = stage === "text" && share !== null ? Math.min(1, Math.max(0, share)) : stage ? 1 : 0;
  if (ring.dataset.fill !== String(fill)){
    ring.dataset.fill = String(fill);
    ring.style.setProperty("--mb-load", String(fill));
  }
}
// a box's text asked of the board (GET /magic/body) and read as it comes, so the
// ring can show how much is in: onShare is told the share of the whole in (0 to 1)
// as each piece arrives. the whole is the size the board names for it
// (X-Magic-Size, which is the text's own: the length a compressed answer carries
// is not). an answer that names none (a board not restarted since the ring came)
// is read whole, and onShare is told null, so its ring turns until it is in
// rather than standing empty. null when it did not come or was not the text
async function magicBodyRead(url, init, onShare){
  try {
    const r = await fetch(url, init);
    if (!r.ok) return null;
    const size = Number(r.headers.get("X-Magic-Size")) || 0;
    if (!r.body || !(size > 0)){ onShare(null); return await r.json(); }
    const reader = r.body.getReader(), utf8 = new TextDecoder();
    let text = "", got = 0;
    for (;;){
      const { done, value } = await reader.read();
      if (done) break;
      text += utf8.decode(value, { stream: true });
      got += value.length;
      onShare(Math.min(1, got / size));
    }
    return JSON.parse(text + utf8.decode());
  } catch (e){ return null; }
}
function magicView(el, hooks = {}){
  const view = { el, body: el.querySelector(".mbbody"), bar: el.querySelector(".mbbar"), url: "", natural: null, page: null };
  // the page guard finds the view by its box, for a click on a picture in it (magicBoxPicture)
  el._view = view;
  const placed = () => { if (hooks.placed) hooks.placed(); };
  // the button that saves a picture the body shows as its own (an image box's,
  // and a picture of the words shown alone) stands right after the picture. It
  // is set at the picture's own top right corner: the body's wherever the
  // picture fills it, and where the box is expanded round a picture that does
  // not (object-fit:scale-down, centred) the corner it is drawn with, found as
  // the zoom finds its fit (zoomFit). The corner is read again as the box or
  // the picture changes size
  let saves = [];
  const saveSet = () => {
    for (const { img, button } of saves){
      const W = img.offsetWidth, H = img.offsetHeight, w = img.naturalWidth || W, h = img.naturalHeight || H;
      if (!W || !H){ button.style.top = ""; button.style.right = ""; continue; }
      const s = Math.min(W / w, H / h, getComputedStyle(img).objectFit === "scale-down" ? 1 : Infinity);
      const top = img.offsetTop + (H - h * s) / 2, right = view.body.clientWidth - img.offsetLeft - (W + w * s) / 2;
      button.style.top = top > 0.5 ? "calc(" + top + "px + 6 * var(--u))" : "";
      button.style.right = right > 0.5 ? "calc(" + right + "px + 8 * var(--u))" : "";
    }
  };
  const saveAdd = (img, name) => {
    img.insertAdjacentHTML("afterend", CardMarkdown.downloadButton(name));
    saves.push({ img, button: img.nextElementSibling });
    img.addEventListener("load", saveSet);
    saveSet();
  };
  const saveDrop = (img) => {
    const at = saves.findIndex(save => save.img === img);
    if (at >= 0){ saves[at].button.remove(); saves.splice(at, 1); }
  };
  const cross = el.querySelector(".mbclose");
  if (cross) cross.innerHTML = MAGIC_CROSS;
  const grow = el.querySelector(".mbgrow");
  if (grow) grow.innerHTML = MAGIC_GROW;
  // the words' two fuzzes, the ticket list's own (tickBands): how far they have
  // scrolled up, --upband, and how far they still can, --downband, in whole
  // pixels and capped at the box's --mb-fade. the bar stands at the box's top
  // on the board and at its foot on the phone, which puts it after the body
  // (m.html), and the words keep their lead on the bar's side: the lead's
  // worth of scroll there only closes that space and no word has gone under
  // the bar yet, so it is not counted. the far end's band counts all of it, as
  // the ticket list's do. a number is only written when it changes, and they
  // are read again whenever the box or the words change size, since either
  // moves how far the words can scroll without a scroll event
  const foot = !!view.bar && el.lastElementChild === view.bar;
  const bands = () => {
    const b = view.body, words = b.querySelector(".mbtext");
    if (view.fade == null) view.fade = parseFloat(getComputedStyle(el).getPropertyValue("--mb-fade")) || 0;
    if (view.lead == null && words) view.lead = parseFloat(getComputedStyle(words)[foot ? "paddingBottom" : "paddingTop"]) || 0;
    const lead = view.lead || 0;
    const up = Math.min(Math.max(0, Math.round(b.scrollTop - (foot ? 0 : lead))), view.fade);
    const down = Math.min(Math.max(0, Math.round(b.scrollHeight - b.clientHeight - b.scrollTop - (foot ? lead : 0))), view.fade);
    if (up !== view.up){ view.up = up; b.style.setProperty("--upband", up + "px"); }
    if (down !== view.down){ view.down = down; b.style.setProperty("--downband", down + "px"); }
  };
  view.body.addEventListener("scroll", bands, { passive: true });
  // the box changing size lets go of a zoom (zoomResized, below)
  const sized = typeof ResizeObserver === "function" ? new ResizeObserver(() => { bands(); zoomResized(); fitDesign(); saveSet(); }) : null;
  if (sized) sized.observe(view.body);
  // expanded, the picture the box shows (.mbimg: an image box's own, or one
  // from its words shown alone, view.solo) zooms and moves where it stands, as
  // a card's picture does opened full screen (cardPictureLayer), on the same
  // numbers: a trackpad pinch (a wheel with ctrlKey, as Chrome sends it, or
  // Safari's gesture) or command and the wheel zoom about the pointer, from its
  // fitted size to four times that; two fingers pinch about their middle,
  // which carries it with them; zoomed, a dragged mouse, one finger or a
  // two-finger scroll moves it, never so far that an edge comes in past the
  // box's, so some of it always shows; a double click or a double tap goes
  // from fitted to twice at that point and back. a lone click or tap does
  // nothing, and never puts the box back. it is worked out in the box's own
  // pixels, the board's stage scale counted out, and moved by a transform from
  // its top left corner (card-tokens.css) whose shift is a share of its own
  // size (zoomTransform). a box on its way (hooks.moving) takes none of it, so
  // the click that expanded it is never the first of two
  const z = { img: null, to: null, at: null, grow: null, touch: null, drag: null, tapped: null, pinch: null };
  const zoomPic = () => view.big && !(hooks.moving && hooks.moving()) ? view.body.querySelector(":scope > .mbimg") : null;
  const zoomed = () => !!z.at && z.at.w > z.to.w + 0.5;
  // where the sheet fits it in the box (object-fit:scale-down): as large as
  // fits, never past its own size, and centred
  const zoomFit = img => {
    const W = img.offsetWidth, H = img.offsetHeight, w = img.naturalWidth || W, h = img.naturalHeight || H;
    const s = Math.min(W / w, H / h, 1);
    return { x: (W - w * s) / 2, y: (H - h * s) / 2, w: w * s, h: h * s, W, H };
  };
  const zoomStart = img => {
    if (z.img === img && z.to) return;
    zoomOff();
    Object.assign(z, { img, to: zoomFit(img) });
    z.at = z.to;
  };
  // a point on the screen in the picture's own pixels, and the screen's
  // pixels to its (s)
  const zoomPoint = (img, x, y) => {
    const r = view.body.getBoundingClientRect(), s = r.width / view.body.offsetWidth || 1;
    return { x: (x - r.left) / s - view.body.clientLeft - img.offsetLeft, y: (y - r.top) / s - view.body.clientTop - img.offsetTop, s };
  };
  // the motion of the moment run out at once, so a gesture starts from where it stands
  const zoomSettle = () => {
    if (!z.grow) return;
    z.grow.finish(); z.grow.cancel(); z.grow = null;
  };
  // across and down, a picture smaller than the box stands centred in it, and
  // a larger one never brings an edge in past the box's
  const zoomHeld = r => {
    const axis = (p, size, room) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, p));
    return { x: axis(r.x, r.w, z.to.W), y: axis(r.y, r.h, z.to.H), w: r.w, h: r.h };
  };
  // the transform that lays the picture at r over its fit, or none at its
  // fit. its shift is in shares of the picture's own box: in pixels, a box
  // shrinking under a zoom on its way back left the picture shifted as far as
  // it was at full size while it grew smaller, so it slid off toward the top
  // left and left the box white
  const zoomTransform = r => {
    const k = r.w / z.to.w;
    return k > 1 + 1e-6 ? "translate(" + (r.x - k * z.to.x) / z.to.W * 100 + "%, " + (r.y - k * z.to.y) / z.to.H * 100 + "%) scale(" + k + ")" : "";
  };
  // the transform it is drawn with now, a motion on its way caught where it
  // has got to, in the same terms (the page gives it back as a matrix)
  const zoomNow = img => {
    const t = getComputedStyle(img).transform, m = /^matrix\(([^)]+)\)$/.exec(t);
    if (!m) return t;
    const [a, , , , e, f] = m[1].split(",").map(Number);
    return "translate(" + e / img.offsetWidth * 100 + "%, " + f / img.offsetHeight * 100 + "%) scale(" + a + ")";
  };
  // the picture at r, there at once or, with glide, carried there from where
  // it stands on the picture's time and curve
  const zoomMove = (img, r, glide) => {
    const from = glide ? zoomNow(img) : null;
    if (z.grow){ z.grow.cancel(); z.grow = null; }
    z.at = zoomHeld(r);
    img.style.transform = zoomTransform(z.at);
    img.classList.toggle("zoomed", !!img.style.transform);
    if (glide && !cardPictureStill(window))
      z.grow = img.animate([{ transform: from }, { transform: img.style.transform || "none" }], { duration: CARD_PICTURE_MS, easing: CARD_PICTURE_EASE });
  };
  // zoomed to k times its fitted size, its point under p kept there
  const zoomBy = (img, k, p, glide) => {
    const w = z.to.w * Math.min(CARD_PICTURE_ZOOM_MOST, Math.max(1, k)), f = w / z.at.w;
    zoomMove(img, { x: p.x - (p.x - z.at.x) * f, y: p.y - (p.y - z.at.y) * f, w, h: z.to.h * w / z.to.w }, glide);
  };
  // a click or a tap: the second of two close together takes it from fitted to
  // twice its size at that point, or back from any zoom
  const zoomTap = (img, x, y) => {
    const prior = z.tapped;
    z.tapped = null;
    if (prior && Date.now() - prior.t < CARD_PICTURE_DOUBLE_MS && Math.hypot(x - prior.x, y - prior.y) < CARD_PICTURE_DOUBLE_SLOP){
      zoomStart(img); zoomSettle();
      if (zoomed()) zoomMove(img, z.to, true);
      else zoomBy(img, CARD_PICTURE_ZOOM_TAP, zoomPoint(img, x, y), true);
      return;
    }
    z.tapped = { t: Date.now(), x, y };
  };
  // back to its fit and let go, at once: a box going back to its place carries
  // the picture there from where the zoom had it as it glides (boxGlide)
  function zoomOff(){
    const img = z.img;
    if (!img) return;
    if (z.grow){ z.grow.cancel(); z.grow = null; }
    Object.assign(z, { img: null, to: null, at: null, touch: null, drag: null, tapped: null, pinch: null });
    img.style.transform = "";
    img.classList.remove("zoomed", "dragging");
  }
  // the box laid out at another size, the window's or its own on the way
  // back, lets go of a zoom, as the full-screen picture does
  function zoomResized(){
    if (z.img && (z.img.offsetWidth !== z.to.W || z.img.offsetHeight !== z.to.H)) zoomOff();
  }
  const zoomOn = (type, fn) => view.body.addEventListener(type, e => {
    const img = zoomPic();
    if (img && e.target === img) fn(e, img);
  }, { passive: false });
  zoomOn("wheel", (e, img) => {
    zoomStart(img); zoomSettle();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    if (e.ctrlKey || e.metaKey){
      e.preventDefault();
      const d = Math.max(-CARD_PICTURE_WHEEL_MOST, Math.min(CARD_PICTURE_WHEEL_MOST, e.deltaY * unit));
      zoomBy(img, z.at.w / z.to.w * Math.exp(-d * CARD_PICTURE_WHEEL_ZOOM), zoomPoint(img, e.clientX, e.clientY));
    } else if (zoomed()){
      e.preventDefault();
      const s = zoomPoint(img, 0, 0).s;
      zoomMove(img, { ...z.at, x: z.at.x - e.deltaX * unit / s, y: z.at.y - e.deltaY * unit / s });
    }
  });
  // Safari's pinch on a trackpad; the phone's fingers are read as touches
  zoomOn("gesturestart", (e, img) => {
    if (z.touch) return;
    e.preventDefault();
    zoomStart(img); zoomSettle();
    z.pinch = z.at.w / z.to.w;
  });
  zoomOn("gesturechange", (e, img) => {
    if (z.pinch == null) return;
    e.preventDefault();
    zoomBy(img, z.pinch * e.scale, zoomPoint(img, e.clientX, e.clientY));
  });
  zoomOn("gestureend", () => { z.pinch = null; });
  // the mouse: held down and dragged it moves a zoomed picture, picking no
  // words and dragging nothing out, and the click that ends a drag is not a
  // click on it
  zoomOn("pointerdown", (e, img) => {
    if (e.pointerType !== "mouse" || e.button) return;
    zoomStart(img); zoomSettle();
    z.drag = { start: { x: e.clientX, y: e.clientY }, last: { x: e.clientX, y: e.clientY }, moved: false };
    if (!zoomed()) return;
    try { img.setPointerCapture(e.pointerId); } catch (_) {}
    img.classList.add("dragging");
  });
  zoomOn("mousedown", e => { if (z.drag && zoomed()) e.preventDefault(); });
  zoomOn("dragstart", e => e.preventDefault());
  zoomOn("pointermove", (e, img) => {
    const d = z.drag;
    if (!d || e.pointerType !== "mouse") return;
    if (!(e.buttons & 1)){ z.drag = null; img.classList.remove("dragging"); return; }
    if (Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) > CARD_PICTURE_SLOP) d.moved = true;
    if (d.moved && zoomed()){
      const s = zoomPoint(img, 0, 0).s;
      zoomMove(img, { ...z.at, x: z.at.x + (e.clientX - d.last.x) / s, y: z.at.y + (e.clientY - d.last.y) / s });
    }
    d.last = { x: e.clientX, y: e.clientY };
  });
  for (const type of ["pointerup", "pointercancel"]) zoomOn(type, (e, img) => img.classList.remove("dragging"));
  zoomOn("click", (e, img) => {
    const dragged = z.drag?.moved;
    z.drag = null;
    if (!dragged) zoomTap(img, e.clientX, e.clientY);
  });
  // the fingers: two pinch about their middle, which carries the picture with
  // them; one moves a zoomed picture, and one put down and lifted without
  // moving, with no second joining it, is a tap. every touch on it is its own:
  // none scrolls or zooms the page, reaches the drawer behind or becomes a click
  const points = e => [...e.touches].map(t => ({ x: t.clientX, y: t.clientY }));
  const middle = p => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
  const zoomTouch = (type, fn) => zoomOn(type, (e, img) => { e.preventDefault(); e.stopPropagation(); zoomStart(img); fn(e, img); });
  zoomTouch("touchstart", (e, img) => {
    zoomSettle();
    const p = points(e);
    if (p.length >= 2){
      const m = middle(p);
      z.touch = { pinch: true, spread: Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) || 1, mid: zoomPoint(img, m.x, m.y), from: z.at };
    } else if (p.length === 1) z.touch = { pinch: false, start: p[0], last: p[0], tap: !z.touch };
  });
  zoomTouch("touchmove", (e, img) => {
    const p = points(e), g = z.touch;
    if (!g) return;
    if (g.pinch && p.length >= 2){
      const m = middle(p), mid = zoomPoint(img, m.x, m.y);
      const k = g.from.w / z.to.w * Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) / g.spread;
      const w = z.to.w * Math.min(CARD_PICTURE_ZOOM_MOST, Math.max(1, k)), f = w / g.from.w;
      zoomMove(img, { x: mid.x - (g.mid.x - g.from.x) * f, y: mid.y - (g.mid.y - g.from.y) * f, w, h: z.to.h * w / z.to.w });
    } else if (!g.pinch && p.length === 1){
      if (Math.hypot(p[0].x - g.start.x, p[0].y - g.start.y) > CARD_PICTURE_SLOP) g.tap = false;
      if (!g.tap && zoomed()){
        const s = zoomPoint(img, 0, 0).s;
        zoomMove(img, { ...z.at, x: z.at.x + (p[0].x - g.last.x) / s, y: z.at.y + (p[0].y - g.last.y) / s });
      }
      g.last = p[0];
    }
  });
  // the finger left of two goes on moving the picture from where it is
  const zoomLift = (e, img) => {
    const p = points(e), g = z.touch;
    if (p.length === 1){ z.touch = { pinch: false, start: p[0], last: p[0], tap: false }; return; }
    if (p.length) return;
    z.touch = null;
    if (g && !g.pinch && g.tap && e.type === "touchend") zoomTap(img, g.last.x, g.last.y);
  };
  zoomTouch("touchend", zoomLift);
  zoomTouch("touchcancel", zoomLift);
  // an agent's page drawn held (view.draw's hold): its box, whose frame is not
  // made until view.load
  let held = null;
  // whether the page shown has audio or video playing and heard, for hooks.sounding (the phone
  // plays through its silent switch while it does). A page says it as "playing 1" or "playing 0"
  // (MagicBox.PAGE_PLAYING), a hidden one, kept or made ahead, says none, and the box has none
  // once it is cleared or its page is replaced: this is looked at again whenever one of those
  // happens, and the hook is told only when the answer changes
  let sounds = false;
  const soundTell = () => {
    const on = !!(view.page && view.page.sounding);
    if (on === sounds) return;
    sounds = on;
    if (hooks.sounding) hooks.sounding(on);
  };
  // everything in it gone, so a frame that was showing stops running. an
  // agent's page is kept instead where the board asks (hooks.keep, below):
  // hidden and drawing nothing, and shown again as it was when its card comes
  // back
  view.clear = () => {
    zoomOff();
    copyDone(false);
    saves = [];
    if (view.page) keep(view.page);
    held = null;
    view.url = ""; view.page = null; view.natural = null; view.fade = null; view.lead = null; view.known = false;
    soundTell();
    view.widget = null;
    if (view.alone){ view.alone = null; view.body.classList.remove("alone"); }
    delete view.body.dataset.kind;
    empty();
    bands();
  };
  // hooks.keep: how many agents' pages stay loaded, hidden, while their cards
  // are not on screen, so going back to a card shows its page in the same
  // frame as the card, as a picture or words are shown. a page made afresh
  // on each visit starts a frame (in Chrome a process of its own), loads and
  // runs the page and, for a widget, reads its record again, all after the
  // click, and the box waits on it. none are kept without the hook. kept:
  // "card:revision" -> the page's run, oldest first; a kept page's frame and
  // cover stay where they are in the body (a frame moved in the page loads
  // again), out of sight and out of every .mbframe and .mbcover rule
  const kept = new Map();
  const keyOf = box => box && box.box != null && box.rev != null ? box.box + ":" + box.rev : null;
  // a page that has loaded: it has said its word since its holder last said it loaded
  const loaded = run => run.said > 0 && run.said >= run.loads;
  // a box page that held the keys is gone from sight (hidden, dropped, replaced): the
  // board's own document takes them back at once. blurring the frame is not enough
  // in WebKit, where the focused frame stays the page's until something in the
  // board's own frame is focused. the board's body is focused for that, made
  // focusable for the moment and then as it was, with no scrolling and no field,
  // so the phone's keyboard does not open
  const boardKeys = () => {
    const body = document.body;
    if (!body || typeof body.focus !== "function") return;
    const had = body.hasAttribute("tabindex");
    if (!had) body.setAttribute("tabindex", "-1");
    body.focus({ preventScroll: true });
    if (!had) body.removeAttribute("tabindex");
  };
  // a page hidden while it has the keys lets go of them first, so the next
  // key is the board's, as it was when a page left was taken off the page: a
  // frame out of sight keeps them otherwise, and every key typed goes into a
  // page no one can see. hidden, the page is told to go quiet, and shown, to
  // carry on (MagicBox.pageDoc's hush)
  const hide = (run, on) => {
    if (on && document.activeElement === run.frame){ run.frame.blur(); boardKeys(); }
    for (const [el, cls] of [[run.frame, "mbframe"], [run.cover, "mbcover"]]){
      if (!el.style) continue;
      el.className = on ? "mbkept" : cls;
      el.style.display = on ? "none" : "";
    }
    hush(run, on);
  };
  // a page hushed is heard as none, whatever it says meanwhile; shown again it says it afresh
  const hush = (run, on) => {
    if (on) run.sounding = false;
    try { run.frame.contentWindow.postMessage(run.word + (on ? " hush" : " sound"), "*"); } catch (_) {}
  };
  // a page that has made frames of its own, which its hush does not reach and
  // a click of the person's in one could have set sounding: the holder's one
  // frame is the page, and how many the page holds is read across origins
  const deep = run => {
    try { const w = run.frame.contentWindow; return !!(w && w[0] && w[0].length > 0); } catch (_) { return false; }
  };
  const drop = run => {
    if (kept.get(run.key) === run) kept.delete(run.key);
    const held = document.activeElement === run.frame;
    if (held && run.frame.blur) run.frame.blur();
    if (run.frame.remove) run.frame.remove();
    if (run.cover.remove) run.cover.remove();
    if (held) boardKeys();
  };
  // the page shown, as its card goes: kept, still loading or loaded, with
  // the oldest let go past hooks.keep, and another revision of the same
  // card's let go at once. one with frames of its own goes, as every page
  // went before, since it could not be made quiet. with hooks.keepLoaded
  // only a page that has loaded is kept: one still loading goes with its
  // card, so the rest of its load never runs (the phone's frames run on the
  // page's own thread, where it would hold the next swipe)
  function keep(run){
    if (!(hooks.keep > 0) || !run.key || deep(run) || (hooks.keepLoaded && !loaded(run))){ drop(run); return; }
    for (const other of [...kept.values()]) if (other !== run && other.box === run.box) drop(other);
    hide(run, true);
    kept.delete(run.key);
    kept.set(run.key, run);
    while (kept.size > hooks.keep) drop(kept.values().next().value);
  }
  // the body emptied of everything but the kept pages
  const empty = () => {
    if (!kept.size && !view.ring){ view.body.textContent = ""; return; }
    const stay = new Set();
    if (view.ring) stay.add(view.ring);
    for (const run of kept.values()) stay.add(run.frame).add(run.cover);
    for (const node of [...view.body.childNodes]) if (!stay.has(node)) node.remove();
  };
  // a page made ahead, before its card is shown, and kept as a page shown
  // and left is: the board makes the ones the person is likely to go to
  // (wanted, a set of card:revision). at hooks.keep, the oldest kept page
  // that is not wanted makes room, and with none nothing is made
  view.prepare = (box, wanted) => {
    const key = keyOf(box);
    if (!(hooks.keep > 0) || !box || box.kind !== "html" || !key || kept.has(key) || (view.page && view.page.key === key)) return false;
    if (kept.size >= hooks.keep){
      const spare = [...kept.values()].find(run => !(wanted && wanted.has(run.key)));
      if (!spare) return false;
      drop(spare);
    }
    for (const other of [...kept.values()]) if (other.box === box.box) drop(other);
    const run = build(box.html || "", 0, box);
    hide(run, true);
    kept.set(key, run);
    view.body.append(run.frame, run.cover);
    return true;
  };
  // the kept pages whose card:revision is not in keys let go: a card whose
  // box was closed or filled again, a card done or gone
  view.keepOnly = keys => {
    for (const run of [...kept.values()]) if (!keys.has(run.key)) drop(run);
  };
  // what is kept, oldest first: whether each has loaded (said its word), and
  // how long ago it was made or last shown, in ms
  view.kept = () => [...kept.values()].map(run => ({ key: run.key, said: run.said >= run.loads && run.said > 0, age: Date.now() - run.since }));
  // seen: a picture the page has already fetched and read, {src, natural}, so
  // the box is sized and shown at once rather than when the picture arrives.
  // hold: an agent's page not kept is not made yet: the box holds it, shown as
  // on its way (view.loading), until view.load makes it. a box with no html yet
  // (its body still on its way) is held the same and is not made by view.load
  view.draw = (box, seen, hold) => {
    view.clear();
    view.url = box.kind === "url" ? box.url || "" : "";
    view.body.dataset.kind = box.kind;
    if (box.kind === "text" || box.kind === "markdown"){
      const prose = h("div", "mbtext cardmd" + (box.kind === "text" ? " plain" : ""));
      if (box.kind === "text") prose.textContent = box.text || "";
      else prose.innerHTML = fmt(box.text || "");
      view.body.appendChild(prose);
      if (sized) sized.observe(prose);
      bands();
    } else if (box.kind === "image"){
      // the board's own copy, served sandboxed, so the picture's site never
      // sees the person's browser
      const img = h("img", "mbimg");
      img.alt = box.title || "";
      img.addEventListener("load", placed);
      img.src = seen && seen.src || box.src;
      view.body.appendChild(img);
      saveAdd(img, box.title || "picture");
      if (seen && seen.natural){ view.natural = seen.natural; view.known = true; return; }
      // the box takes the picture's own shape, read off a copy of it that is
      // never laid out: a drawing (SVG) on the page answers with the size it is
      // drawn at, which would hold the box at whatever size it last had. a
      // picture that cannot be read has no size of its own and takes the whole box
      const own = new Image();
      own.onload = own.onerror = () => {
        if (!img.isConnected) return;
        view.natural = [own.naturalWidth, own.naturalHeight];
        placed();
      };
      own.src = box.src;
    } else if (box.kind === "html"){
      // a page its agent named a widget talks with the board, for this card alone
      view.widget = box.widget ? { box: box.box, rev: box.rev, name: box.widget } : null;
      // the card's page kept from its last showing, or made ahead, is shown
      // as it is: no new frame, no new load and no new reading of its record
      const was = kept.get(keyOf(box));
      if (was) show(was);
      else {
        for (const other of [...kept.values()]) if (other.box === box.box) drop(other);
        if (hold) held = box;
        else page(box.html || "", 0, box);
      }
    } else if (box.kind === "url" && box.shown === "frame"){
      const frame = h("iframe", "mbframe");
      frame.setAttribute("credentialless", "");
      frame.credentialless = true;
      frame.setAttribute("sandbox", MagicBox.SITE_SANDBOX);
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.src = box.url;
      view.body.append(frame, h("div", "mbcover"));
    } else if (box.kind === "url"){
      // a site that will not be framed: a smaller box in the middle with the
      // site's name and the mark for a new page, which opens it there
      const away = h("div", "mbaway"), open = h("button", "mbopen");
      const name = magicSiteName(box);
      open.type = "button";
      open.setAttribute("aria-label", "Open " + name + " in a new page");
      open.appendChild(h("span", "", name));
      open.insertAdjacentHTML("beforeend", MAGIC_NEW_PAGE);
      open.addEventListener("click", () => { if (view.url && hooks.openSite) hooks.openSite(view.url); });
      away.appendChild(open);
      view.body.appendChild(away);
    }
  };
  // the page held (view.draw's hold) made now, as a page drawn is made; false
  // with none held, or one whose body has not come yet
  view.load = () => {
    const box = held;
    if (!box || typeof box.html !== "string") return false;
    held = null;
    page(box.html, 0, box);
    return true;
  };
  // an agent's page on its way: held, or made and not yet loaded (its word not
  // said since its holder last said it loaded)
  view.loading = () => view.body.dataset.kind === "html" && (!!held || !!view.page && !loaded(view.page));
  // which part of that wait it is in: "text" while the page's text is still coming
  // from the board (a box drawn held before its body is in), "start" once the text
  // is in and the page is held, being made or has not said it loaded, and "" when
  // the page is not on its way (magicSign shows it)
  view.stage = () => !view.loading() ? "" : view.page || typeof held?.html === "string" ? "start" : "text";
  // an agent's page in its sealed frame, inside the holder that keeps the
  // frame from being sent anywhere (MagicBox.holderDoc). each time the page
  // finishes loading it says so with a word only it and the board know
  // (MagicBox.pageDoc), and the holder says the load itself. a load the word
  // does not follow is the page trying to send its frame somewhere else,
  // which it may not: a fresh frame with the page takes its place, and a page
  // that keeps trying is taken down after three tries. the frame cannot be
  // looked into, so the word is how the board knows what is in it. a kept
  // page that loads without its word is let go, and made afresh if its card
  // comes back. box: the card's box the page is ({box, rev, widget}), whose
  // card:revision it is kept under
  const build = (html, tries, box) => {
    const frame = h("iframe", "mbframe");
    frame.setAttribute("sandbox", MagicBox.PAGE_SANDBOX);
    frame.setAttribute("referrerpolicy", "no-referrer");
    const widget = box && box.widget ? { box: box.box, rev: box.rev, name: box.widget } : null;
    // a page that says it is wide on purpose (its box mark, which the server read) is laid out at that width
    // and drawn shrunk to fit (fitDesign)
    const design = box && box.width >= MagicBox.DESIGN_MIN && box.width <= MagicBox.DESIGN_MAX ? box.width : 0;
    const run = { frame, cover: h("div", "mbcover"), box: box ? box.box : null, key: keyOf(box), widget,
      word: "magic-" + Math.random().toString(36).slice(2), loads: 0, said: 0, tries, height: 0,
      seen: { top: 0, whole: 0, client: 0 }, sent: 0, ready: false, wrev: null, sends: [], save: null,
      design, rev: box && box.rev != null ? box.rev : null, storing: null, storeAt: storeKey(box), copies: 0 };
    run.loaded = () => {
      run.loads++;
      // the word is posted from the page's own load, so it lands about when
      // the holder's does; half a second is long past it on a page that stayed
      setTimeout(() => {
        if (!frame.isConnected || run.said >= run.loads) return;
        if (view.page === run) page(html, tries + 1, box);
        else drop(run);
      }, 500);
    };
    frame.srcdoc = MagicBox.holderDoc(MagicBox.pageDoc(html, run.word, !!hooks.sized, !!hooks.tall, !!widget, { store: storeOf(box) }));
    run.since = Date.now();
    return run;
  };
  const page = (html, tries, box) => {
    empty();
    view.body.style.removeProperty("--mb-page");
    view.page = null;
    soundTell();
    // a page taken down after its tries is no longer on its way: the board stops
    // showing it as coming (hooks.loaded), so no ring turns on the empty box
    if (tries > 3){ if (hooks.loaded) hooks.loaded(); return; }
    const run = view.page = build(html, tries, box);
    // a board that sizes the box to the page shows it at once, at its whole
    // size until the page says its height (view.want, view.waiting)
    view.body.append(run.frame, run.cover);
    fitDesign();
  };
  // a kept page shown again, as the page in the box. the height it last said
  // at the box's width is the box's again (on the phone, laid out that tall),
  // and it says another if the width has changed meanwhile; a page made ahead
  // has said none yet and stands at the box's whole size until it does, as a
  // new one does
  const show = run => {
    kept.delete(run.key);
    hide(run, false);
    view.page = run;
    soundTell();
    view.body.style.removeProperty("--mb-page");
    if (hooks.tall && run.height) view.body.style.setProperty("--mb-page", run.height + "px");
    run.since = Date.now();
    fitDesign();
  };
  // the page a message came from: the one shown, or a kept one
  const runOf = source => {
    if (view.page && source === view.page.frame.contentWindow) return view.page;
    for (const run of kept.values()) if (source === run.frame.contentWindow) return run;
    return null;
  };
  const live = run => view.page === run || kept.get(run.key) === run;
  // hooks.sized: the page also says its own height, the word, a space and the
  // height in its pixels (MagicBox.pageDoc), and the box is sized to it.
  // hooks.heard(height, width) is told each height it says and the width it
  // was laid out at, and hooks.pageHeight(width) answers with a height already
  // known for the page at a width, which the box takes at once (view.want)
  // hooks.tall: the page says its height, the box takes it as it takes words'
  // (view.want) up to its own most, and the page is laid out that tall,
  // --mb-page on the body (the phone's sheet), so the box scrolls a taller one
  // as it scrolls words. a page whose height follows its
  // frame's (a full height in it) would grow for ever: once it has said three
  // heights in a row each the same way past the frame, the frame stays put
  const pageTall = run => {
    const over = run.height - run.frame.clientHeight;
    run.same = over > 0 && over === run.over ? (run.same || 0) + 1 : 0;
    run.over = over;
    if (run.same < 2) view.body.style.setProperty("--mb-page", run.height + "px");
    fitDesign();
  };
  addEventListener("message", e => {
    const run = runOf(e.source);
    if (!run) return;
    // the page has loaded in its holder, which alone says true (MagicBox.holderDoc)
    if (e.data === true) return run.loaded();
    // a page's store and copy, and a widget's request, heard only once the page
    // has said its word since it last loaded (pageNote and widgetNote, below)
    if (e.data && typeof e.data === "object"){
      if (run.said && run.said >= run.loads) pageNote(run, e.data);
      return;
    }
    if (typeof e.data !== "string") return;
    // a kept page that has loaded is told to go quiet, which it could not hear
    // before it had loaded, and is said to the board, which makes the next one
    // ahead (hooks.made). the page shown is said to the board too, which stops
    // showing it as on its way (hooks.loaded)
    if (e.data === run.word){
      run.said++;
      if (run !== view.page){ hush(run, true); if (hooks.made) hooks.made(); }
      else if (hooks.loaded) hooks.loaded();
    }
    // audio or video in the page playing and heard, or no more (MagicBox.PAGE_PLAYING). a page
    // out of sight says none (it is hushed), and what a page hidden says is kept for when it is
    // shown again, but only the page shown counts (soundTell)
    else if (e.data === run.word + " playing 1" || e.data === run.word + " playing 0"){
      run.sounding = e.data.endsWith("1");
      soundTell();
    }
    // a kept page is out of sight: it has no keys, nothing to scroll and no
    // height the box could take, since it is laid out at none
    else if (run !== view.page) return;
    // control+option+left typed inside the page, which the board never hears
    // from a sealed frame: the page relays it (MagicBox.pageDoc)
    else if (hooks.back && e.data === run.word + " back") hooks.back();
    // and command+T, which the page stops so Chrome opens no tab
    else if (hooks.create && e.data === run.word + " create") hooks.create();
    // and Escape, which puts the expanded box back to its size
    else if (e.data === run.word + " escape"){ if (hooks.escape) hooks.escape(); }
    // where the page stands, for control+S (MagicBox.pageDoc, PAGE_SCROLL):
    // how far it has scrolled, how tall it is and how tall its window is, and
    // the last of the board's asks it has done. Where it stands is not taken
    // from a report older than the last ask, which the board has already moved on
    else if (hooks.sized && e.data.startsWith(run.word + " scroll ")){
      const [top, whole, client, done] = e.data.slice(run.word.length + 8).split(" ").map(Number);
      const seen = run.seen;
      if (seen && [top, whole, client, done].every(Number.isFinite)){
        seen.whole = whole; seen.client = client;
        if (done === run.sent) seen.top = top;
      }
    }
    // and the keys typed in the page, as a key the board would have heard, for
    // control+S to be followed in a page that holds the keys
    else if (hooks.key && hooks.sized && e.data.startsWith(run.word + " key ")){
      let said = null;
      try { said = JSON.parse(e.data.slice(run.word.length + 5)); } catch (_) {}
      if (Array.isArray(said) && said.length === 7){
        const [type, key, ctrlKey, shiftKey, metaKey, altKey, repeat] = said;
        hooks.key({ type: type === "up" ? "keyup" : "keydown", key: key === "s" || key === "S" || key === "Control" ? key : "",
          ctrlKey: ctrlKey === true, shiftKey: shiftKey === true, metaKey: metaKey === true, altKey: altKey === true,
          repeat: repeat === true, isComposing: false, defaultPrevented: false, target: document.body,
          preventDefault(){} });
      }
    }
    // and the kind of each key typed in the page with the modifier keys held,
    // never the key, for the phone's input trail (MagicBox.pageDoc, PAGE_TRAIL)
    else if (hooks.tall && e.data.startsWith(run.word + " trail ")){
      const [kind, mods] = e.data.slice(run.word.length + 7).split(" ");
      if (hooks.trail) hooks.trail(kind, mods || "");
    }
    else if ((hooks.sized || hooks.tall) && e.data.startsWith(run.word + " ")){
      const tall = Math.ceil(+e.data.slice(run.word.length + 1));
      // a height said while the box is expanded is for that width alone, which
      // the box never takes beside its card, so it is not kept for it
      if (tall > 0 && hooks.heard && !view.big) hooks.heard(tall, run.frame.clientWidth);
      if (tall > 0 && tall !== run.height){
        run.height = tall;
        if (hooks.tall) pageTall(run);
        placed();
      }
    }
  });
  // what a page keeps of itself and how it copies, for every page (MagicBox.PAGE_KIT): its
  // storage and its fields' values, handed over a moment after each change (page/store, a
  // note with no id), and a copy (page/copy, answered once it is copied). Heard from the page
  // shown or kept, never from the Mac's measuring copy or a check frame, which are no run of
  // this view, so neither writes the store
  // stores: "card@name" -> what the page last kept at that revision, so a page built again
  // from a body fetched before finds its own latest; a body fetched after a newer revision is
  // used as it is. The page's name is the widget's, or the page's own (_page)
  const stores = new Map();
  const storeKey = box => box && box.box ? box.box + "@" + (box.widget || "_page") : null;
  const storeOf = box => {
    const own = storeKey(box) && stores.get(storeKey(box));
    return own && box && own.rev === box.rev ? own.store : box && box.store || {};
  };
  const pageStore = (run, p) => {
    const store = p.store;
    if (run.box == null || run.rev == null || !run.storeAt || !store || typeof store !== "object" || Array.isArray(store)) return;
    for (const part of [store.local, store.fields]) if (part != null && (typeof part !== "object" || Array.isArray(part))) return;
    let size = Infinity;
    try { size = JSON.stringify(store).length; } catch (_) {}
    if (size > MagicBox.STORE_MAX) return;
    stores.set(run.storeAt, { rev: run.rev, store });
    // at most four a second, and only the latest goes: one asked while another is on its way waits
    const save = run.storing || (run.storing = { busy: false, next: null, at: 0, timer: 0 });
    save.next = store;
    storeSave(run, { box: run.box, rev: run.rev });
  };
  const storeSave = (run, w) => {
    const save = run.storing;
    if (!save || save.busy || !save.next || !live(run)) return;
    const wait = save.at + 250 - Date.now();
    if (wait > 0){
      if (!save.timer) save.timer = setTimeout(() => { save.timer = 0; storeSave(run, w); }, wait);
      return;
    }
    const store = save.next;
    save.next = null; save.busy = true; save.at = Date.now();
    widgetAsk("/magic/store?box=" + encodeURIComponent(w.box) + "&rev=" + encodeURIComponent(w.rev),
      { method: "POST", body: JSON.stringify({ store }) })
      .catch(() => {}).finally(() => { save.busy = false; storeSave(run, w); });
  };
  // a page's copy. The board copies it from its own window, which has the person's tap (a tap
  // in a frame gives every window above it its activation); where the browser refuses, the
  // text is shown on a small sheet over the box with a Copy button, which is the board's own
  // tap, and the page's request is answered once it is copied, or refused when the sheet is put
  // away unused. One sheet at a time
  let copying = null;
  const copyWrite = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
  };
  const copyAnswer = (c, ok) => {
    if (c.answered) return;
    c.answered = true;
    widgetPost(c.run, ok ? { id: c.id, result: { copied: true } } : { id: c.id, error: { code: -32005, message: "not copied" } });
  };
  const copyDone = (ok) => {
    const c = copying;
    if (!c) return;
    copying = null;
    copyAnswer(c, ok);
    c.sheet.remove();
  };
  const copySheet = (run, id, text) => {
    copyDone(false);
    const sheet = h("div", "mbcopy"), field = h("textarea", "mbcopytext"), go = h("button", "mbcopygo", "Copy");
    const hint = h("div", "mbcopyhint"), away = h("button", "mbcopyaway", "\u00d7");
    field.readOnly = true; field.value = text; field.setAttribute("aria-label", "The text to copy");
    go.type = "button"; away.type = "button"; away.setAttribute("aria-label", "Close");
    const mine = copying = { run, id, sheet, answered: false };
    go.addEventListener("click", async () => {
      if (copying !== mine) return;
      if (await copyWrite(text)){
        go.textContent = "Copied"; hint.textContent = "";
        copyAnswer(mine, true);
        setTimeout(() => { if (copying === mine) copyDone(true); }, 900);
        return;
      }
      hint.textContent = "Select the text and copy it.";
      field.focus({ preventScroll: true }); field.select();
    });
    away.addEventListener("click", () => { if (copying === mine) copyDone(false); });
    // the cross at the row's left end, where every cross stands, and Copy at its right
    const row = h("div", "mbcopyrow");
    row.append(away, go);
    sheet.append(field, hint, row);
    el.appendChild(sheet);
    // the text selected, so a long press or a copy key takes it; the field is read-only, so no keyboard opens
    try { field.focus({ preventScroll: true }); field.select(); field.setSelectionRange(0, text.length); } catch (_) {}
  };
  const pageCopy = (run, id, p) => {
    const text = p.text;
    if (typeof text !== "string" || !text || text.length > 200000) return widgetFail(run, id, -32602, "text to copy is up to 200000 characters");
    const now = Date.now();
    if (now - (run.copies || 0) < 300) return widgetFail(run, id, -32002, "too many copies");
    run.copies = now;
    copyWrite(text).then(ok => {
      if (!live(run)) return;
      if (ok) return widgetPost(run, { id, result: { copied: true } });
      if (run !== view.page) return widgetFail(run, id, -32005, "not copied");
      copySheet(run, id, text);
    });
  };
  function pageNote(run, m){
    const p = m.params && typeof m.params === "object" ? m.params : {};
    if (m.method === "page/store" && m.id === undefined) return pageStore(run, p);
    if (m.method === "page/copy" && typeof m.id === "string" && WIDGET_ID.test(m.id)) return pageCopy(run, m.id, p);
    widgetNote(run, m);
  }
  // a page with a design width is drawn as it would be laid out there, shrunk to the box
  // (MagicBox.designScale; MagicBox.DESIGN_FIT turns it to true size, the box then scrolling
  // sideways): the frame is laid out at that width, scaled from its top left, as tall as the
  // box is at that scale or the page says it is, and given a negative foot so that what it
  // takes of the box, which a transform does not change, is what it is drawn at
  const fitDesign = () => {
    const run = view.page, body = view.body;
    if (!run || !run.frame || !run.frame.style) return;
    const f = run.frame.style;
    if (!run.design || !body.clientWidth){
      if (run.fitted){ f.width = f.height = f.transform = f.transformOrigin = f.marginBottom = ""; run.fitted = false; body.classList.remove("wide"); }
      return;
    }
    const room = body.clientWidth, laid = MagicBox.designLaid(run.design, room), scale = MagicBox.designScale(run.design, room);
    const high = Math.max(body.clientHeight / scale, run.height || 0);
    run.fitted = true;
    f.width = laid + "px"; f.height = high + "px"; f.transformOrigin = "0 0";
    f.transform = scale < 1 ? "scale(" + scale + ")" : "";
    f.marginBottom = scale < 1 ? -(high * (1 - scale)) + "px" : "";
    body.classList.toggle("wide", scale >= 1 && laid > room);
  };
  // a widget: a page its agent named one (box.widget) asks the board in plain
  // JSON objects (MagicBox.WIDGET) and is answered here, for its own card and
  // nothing else: its record (widget/ready), the person's message about one of
  // the page's own ids (widget/send) and its own memory (widget/state); later
  // answers and messages reach it as widget/data with no reload (widgetSync).
  // A message is passed on only while the board's own window shows the
  // person's fresh activation, which a click, tap or key of theirs in the
  // frame gives every window above it and no script can make, and only while
  // they are at the box (hooks.atBox), never more than one a second or 30 a
  // minute, and only from the page shown. Nothing is heard from a website's
  // frame or the Mac's measuring copy, which are never the box's pages, and
  // nothing is told a page before it has asked widget/ready. A kept page
  // (hooks.keep) is answered its record and keeps its memory as the page
  // shown does. The routes take a page's messages and memory only from
  // the board's own pages, and the agent's answers only from an agent
  const WIDGET_ID = /^[A-Za-z0-9_-]{8,64}$/, WIDGET_NOTE_MOST = 80 * 1024;
  const widgetPost = (run, m) => {
    if (!live(run)) return;
    try { run.frame.contentWindow.postMessage({ jsonrpc: "2.0", ...m }, "*"); } catch (_) {}
  };
  const widgetFail = (run, id, code, message) => widgetPost(run, { id, error: { code, message } });
  const widgetAsk = async (route, init) => {
    const r = await fetch(route, { cache: "no-store", credentials: "same-origin", ...init });
    let body = null;
    try { body = await r.json(); } catch (_) {}
    return { status: r.status, body };
  };
  const widgetRead = w => widgetAsk("/magic/widget?box=" + encodeURIComponent(w.box));
  const widgetAt = (route, w) => route + "?box=" + encodeURIComponent(w.box) + "&rev=" + encodeURIComponent(w.rev);
  // a refusal in the page's terms: the page replaced, too fast, wrong, or try again
  const widgetRefused = (run, id, status, body, again) => widgetFail(run, id,
    status === 409 ? -32003 : status === 429 ? -32002 : status === 400 || status === 413 ? -32602 : -32005,
    status === 409 ? "this page was replaced" : status === 429 ? "too many sends" :
      (status === 400 || status === 413) && body && body.error ? body.error : again);
  function widgetNote(run, m){
    const w = run.widget;
    if (!w || m.jsonrpc !== "2.0" || typeof m.id !== "string") return;
    if (!WIDGET_ID.test(m.id) || typeof m.method !== "string") return m.id.length <= 64 && widgetFail(run, m.id, -32600, "invalid request");
    let size = Infinity;
    try { size = JSON.stringify(m).length; } catch (_) {}
    if (size > WIDGET_NOTE_MOST) return widgetFail(run, m.id, -32602, "too large");
    const p = m.params && typeof m.params === "object" ? m.params : {};
    if (m.method === "widget/ready"){
      // asks a quarter second apart or closer share one reading, so a page that
      // keeps asking cannot keep the board reading
      const now = Date.now();
      if (!run.reads || now - run.readAt > 250){ run.readAt = now; run.reads = widgetRead(w); }
      run.reads.then(({ status, body }) => {
        if (status !== 200 || !body) return widgetRefused(run, m.id, status, body, "not read, try again");
        if (body.rev !== w.rev) return widgetFail(run, m.id, -32003, "this page was replaced");
        run.ready = true;
        run.wrev = body.wrev;
        widgetPost(run, { id: m.id, result: { thread: body.thread, trev: body.trev, state: body.state, srev: body.srev } });
      }).catch(() => widgetFail(run, m.id, -32005, "not read, try again"));
    } else if (m.method === "widget/send"){
      const ua = navigator.userActivation;
      if (run !== view.page || !ua || !ua.isActive || !hooks.atBox || !hooks.atBox()) return widgetFail(run, m.id, -32001, "needs a click or key in the box");
      if (typeof p.text !== "string" || !p.text.trim() || (p.about != null && typeof p.about !== "string"))
        return widgetFail(run, m.id, -32602, "a message is words, about one id");
      const now = Date.now();
      run.sends = run.sends.filter(t => now - t < 60000);
      if ((run.sends.length && now - run.sends[run.sends.length - 1] < 1000) || run.sends.length >= 30)
        return widgetFail(run, m.id, -32002, "too many sends");
      run.sends.push(now);
      widgetAsk(widgetAt("/magic/send", w) + "&op=" + encodeURIComponent(m.id),
        { method: "POST", body: JSON.stringify({ text: p.text, about: p.about || "" }) }).then(({ status, body }) => {
        if (status !== 200 || !body) return widgetRefused(run, m.id, status, body, "not sent, try again");
        widgetPost(run, { id: m.id, result: { id: body.id } });
        widgetFresh(run, w);
      }).catch(() => widgetFail(run, m.id, -32005, "not sent, try again"));
    } else if (m.method === "widget/state"){
      if (!p.state || typeof p.state !== "object" || Array.isArray(p.state)) return widgetFail(run, m.id, -32602, "state is an object");
      // at most four saves a second: a save asked while one is on its way, or
      // sooner, waits, and only the latest goes; one it replaces is answered
      // that it was replaced
      const save = run.save || (run.save = { busy: false, next: null, at: 0, timer: 0 });
      if (save.next) widgetPost(run, { id: save.next.id, result: { srev: null, replaced: true } });
      save.next = { id: m.id, state: p.state };
      widgetSave(run, w);
    } else widgetFail(run, m.id, -32601, "method not found");
  }
  function widgetSave(run, w){
    const save = run.save;
    if (!save || save.busy || !save.next || !live(run)) return;
    const wait = save.at + 250 - Date.now();
    if (wait > 0){
      if (!save.timer) save.timer = setTimeout(() => { save.timer = 0; widgetSave(run, w); }, wait);
      return;
    }
    const { id, state } = save.next;
    save.next = null; save.busy = true; save.at = Date.now();
    widgetAsk(widgetAt("/magic/state", w), { method: "POST", body: JSON.stringify({ state }) })
      .then(({ status, body }) => status === 200 && body ? widgetPost(run, { id, result: { srev: body.srev } })
        : widgetRefused(run, id, status, body, "not saved, try again"))
      .catch(() => widgetFail(run, id, -32005, "not saved, try again"))
      .finally(() => { save.busy = false; widgetSave(run, w); });
  }
  // the record read again and told the page, once it has asked widget/ready
  function widgetFresh(run, w){
    if (!run.ready || run.reading) return;
    run.reading = true;
    widgetRead(w).then(({ status, body }) => {
      if (status !== 200 || !body || body.rev !== w.rev) return;
      run.wrev = body.wrev;
      widgetPost(run, { method: "widget/data", params: { thread: body.thread, trev: body.trev } });
    }).catch(() => {}).finally(() => { run.reading = false; });
  }
  // at every reading of the board, with the card's magic field: a widget's
  // record that has moved (wrev, by a message or an answer) is read and told
  // its open page
  view.widgetSync = magic => {
    const run = view.page, w = view.widget;
    if (!run || !w || !run.ready || !magic || magic.rev !== w.rev || magic.wrev === run.wrev) return;
    widgetFresh(run, w);
  };
  // a key typed on the board, handed to the widget's page as it was typed
  // (widget/key), which the page types into itself (MagicBox.WIDGET): the
  // board's way to give the page control+shift+left and right while the box
  // is expanded. true once handed to a widget's page that has said its word
  // since it last loaded, false with no such page
  view.widgetKey = e => {
    const run = view.page;
    if (!run || !view.widget || !run.said || run.said < run.loads) return false;
    widgetPost(run, { method: "widget/key", params: { key: e.key, code: e.code, ctrlKey: !!e.ctrlKey, shiftKey: !!e.shiftKey,
      altKey: !!e.altKey, metaKey: !!e.metaKey, repeat: !!e.repeat } });
    return true;
  };
  // an agent's page as something control+S can scroll, in the shape the board's
  // hold-to-scroll motion (responseScrollKey) takes of a response: what it
  // reads and writes is the page's, through the words it and the board
  // exchange (MagicBox.pageDoc, PAGE_SCROLL), and what it writes is only
  // asked of the page, which answers with where it then stands. The edge
  // bounce is the page's own, run on its root. One for each page the box
  // holds, so the motion ends when the page is another; null for what is not
  // an agent's page on a board that sizes the box to it (the phone's box lays
  // the page out as tall as it is and scrolls the box itself)
  view.pageScroller = () => {
    const run = view.page;
    if (!hooks.sized || !run || view.body.dataset.kind !== "html") return null;
    if (run.scroller) return run.scroller;
    const seen = run.seen;
    const post = text => { try { run.frame.contentWindow.postMessage(run.word + " " + text, "*"); } catch (_) {} };
    const part = { animate(frames, timing){ post("bounce " + JSON.stringify([frames, { duration: timing.duration }])); return { cancel(){} }; } };
    return run.scroller = { box: el, replyview: {
      get scrollTop(){ return seen.top; },
      set scrollTop(top){ seen.top = top; post("to " + top + " " + ++run.sent); },
      get scrollHeight(){ return seen.whole; },
      get clientHeight(){ return seen.client; },
      get isConnected(){ return run.frame.isConnected; },
      ownerDocument: el.ownerDocument,
      children: [part],
    } };
  };
  // what the box shows asks for (MagicBox's want), or nothing for a site, or a
  // page that has not said its height (hooks.sized, and hooks.tall on the
  // phone), which take the whole room. room: the largest box there is room for,
  // which a page lays the words out at. scale: screen pixels to the page's own,
  // the board's stage scale. a picture asks for its own size, as many of the
  // page's pixels as it has pixels on screen, so it is never drawn past its
  // sharpness, with the bar as its head (at the foot on the phone); words for their own height at the
  // room's width; a site that will not be framed for a square. the edge, the
  // bar and the white kept at the far edge are added, so what is beside the
  // bar is the size it asks for. words a picture of theirs stands alone over
  // (view.solo) are measured as they stand without it, so the box keeps their
  // size and comes back to it
  view.want = (room, scale = 1) => {
    const alone = !!view.alone;
    if (alone) view.body.classList.remove("alone");
    try { return want(room, scale); } finally { if (alone) view.body.classList.add("alone"); }
  };
  const want = (room, scale) => {
    const air = getComputedStyle(view.body);
    const kind = view.body.dataset.kind, edges = el.offsetWidth - el.clientWidth,
      head = view.bar.offsetHeight + (parseFloat(air.marginTop) || 0) + (parseFloat(air.marginBottom) || 0);
    if (kind === "image"){
      const [w, h] = view.natural || [0, 0];
      return w && h ? { width: w / scale + edges, height: h / scale + edges, head } : null;
    }
    if (view.body.querySelector(".mbaway")) return { height: room.width };
    // an agent's page that has said its height, laid out at the box's width,
    // or whose height at that width is already known
    if (kind === "html"){
      const run = view.page;
      if (!(hooks.sized || hooks.tall) || !run) return null;
      // a page with a design width is laid out at it (or the box's, if wider) and drawn shrunk to the box (fitDesign),
      // so the box takes the page's height at that width, as drawn
      const across = room.width - edges, laid = run.design ? MagicBox.designLaid(run.design, across) : across;
      if (!run.height && hooks.pageHeight) run.height = hooks.pageHeight(laid) || 0;
      return run.height ? { height: run.height * (run.design ? MagicBox.designScale(run.design, across) : 1) + edges + head } : null;
    }
    const words = view.body.querySelector(".mbtext");
    if (!words) return null;
    el.style.width = room.width + "px";
    return { height: words.offsetHeight + edges + head };
  };
  // a picture still on its way: the box is kept hidden, so it never shows at
  // the wrong size first. a picture whose size is already known (seen) is
  // shown at once. an agent's page is never waited for: until it says its
  // height the box stands at its whole size, where a page on its way is seen
  // to be coming (view.loading). the Mac's box once stood hidden for up to a
  // second waiting for the height, but Chrome lays out no frame in a box out
  // of sight, so a page made ahead and shown again could not say it, and the
  // box only came once the second was up
  view.waiting = () => {
    const img = view.body.dataset.kind === "image" && view.body.querySelector(".mbimg");
    return !!img && (!view.natural || !img.complete && !view.known);
  };
  // the box expanded over the board by its green button, or back at its own
  // size: where it then stands is each page's to say. the button's mark and
  // words turn with it. an agent's page the box is sized to (hooks.sized, and
  // hooks.tall on the phone) is laid out wider while the box is expanded and
  // says its height at that width: the height it had said at the box's own
  // width is kept, and is the box's again as it comes back, until the page
  // says another; on the phone the height it was laid out at (--mb-page) comes
  // back with it. a picture zoomed in it goes back to its fit, carried there
  // from where the zoom has it by the box's glide as the box shrinks (boxGlide,
  // which reads it before this lets the zoom go), and expanded again it opens
  // fitted. words that are
  // one picture and nothing else open on it shown alone (view.solo), as a tap
  // on it opens them, so it stands in one place from the first frame: shown
  // in the words it sat at their top, and the first tap on it moved it to the
  // middle (view.picture). it gives way to the words as the box lands back,
  // as a tapped one does
  view.big = false;
  view.expand = on => {
    on = !!on;
    if (on === view.big) return;
    view.big = on;
    zoomOff();
    el.classList.toggle("big", on);
    if (on && !view.alone){ const lone = lonePicture(); if (lone) view.solo(lone); }
    saveSet();
    if (grow){
      grow.innerHTML = on ? MAGIC_SHRINK : MAGIC_GROW;
      grow.setAttribute("aria-label", on ? "Reduce the magic box" : "Expand the magic box");
      grow.setAttribute("data-tip", on ? "Reduce Box (Escape)" : "Expand Box");
    }
    const run = view.page;
    if (!(hooks.sized || hooks.tall) || !run) return;
    if (on){
      run.small = run.height;
      if (hooks.tall) run.laid = view.body.style.getPropertyValue("--mb-page");
    } else if (run.small){
      run.height = run.small;
      if (hooks.tall && run.laid) view.body.style.setProperty("--mb-page", run.laid);
    }
    fitDesign();
  };
  // the picture a markdown box's words are made of, with no word and nothing
  // else drawn beside it but its download button, or null
  const lonePicture = () => {
    const words = view.body.querySelector(".mbtext");
    if (!words || words.textContent.trim()) return null;
    const drawn = [...words.querySelectorAll("img, svg, video, audio, iframe, canvas, hr, input")].filter(n => !n.closest(".dlbtn"));
    return drawn.length === 1 && drawn[0].matches("img.shot") ? drawn[0] : null;
  };
  // a picture in the words shown alone (img), edge to edge in the body as an
  // image box shows its own (.mbimg), where it zooms the same way; the words
  // stay under it, hidden, at the scroll they had (.alone in card-tokens.css),
  // and have it again once it goes (null). it is the words' own picture, moved
  // out of them already loaded and decoded, so it is drawn the frame it is
  // shown: a copy would be fetched again (the board sends pictures never to be
  // kept) and the box would stand empty until it came. a copy at its size
  // (stand) holds its place in the words, which are measured at their own
  // height under it (view.want), and it goes back there as it goes
  view.alone = null;
  let stand = null;
  view.solo = img => {
    const b = view.body, words = b.querySelector(".mbtext"), was = view.alone;
    zoomOff();
    if (was){
      if (z.grow){ z.grow.cancel(); z.grow = null; }
      saveDrop(was);
      was.className = stand.className; was.removeAttribute("draggable");
      if (stand.isConnected) stand.replaceWith(was); else was.remove();
      view.alone = stand = null;
    }
    if (img && words){
      if (!was){ view.wordsTop = b.scrollTop; b.classList.add("alone"); }
      stand = img.cloneNode();
      if (img.naturalWidth){ stand.width = img.naturalWidth; stand.height = img.naturalHeight; stand.style.height = "auto"; }
      img.replaceWith(stand);
      const pic = view.alone = img;
      pic.className = "mbimg"; pic.draggable = false;
      b.appendChild(pic);
      saveAdd(pic);
    } else if (was){
      b.classList.remove("alone");
      b.scrollTop = view.wordsTop || 0;
    }
    bands();
  };
  // a picture in the box clicked or tapped open (magicBoxPicture, the page
  // guard): the box expands to show it, a picture in the words alone, where it
  // zooms (hooks.expand, which says whether the box could expand); a box
  // already expanded shows it as it stands. false where the box cannot
  // expand, which is then left as it was
  view.picture = (img, back) => {
    if (!hooks.expand) return false;
    const words = !!img.closest(".mbtext"), was = view.alone;
    if (words) view.solo(img);
    if (view.big || hooks.expand(back)) return true;
    if (words && !was) view.solo(null);
    return false;
  };
  // the parts of the box that move on their own as it glides between its place
  // and its expanded one (boxGlide): its bar and the bar's two buttons, the
  // picture it shows alone, and that picture's save button, which rides on its
  // top right corner, placed now for the layout the box has
  view.parts = () => {
    saveSet();
    const picture = view.body.querySelector(":scope > .mbimg");
    return { moves: [view.bar, ...view.bar.querySelectorAll(":scope > :is(.mbclose, .mbgrow)")], picture,
      rides: picture ? saves.filter(save => save.img === picture).map(save => save.button) : [] };
  };
  // the person's input in the page shown, which the board never hears from a
  // sealed frame, counts toward the active minutes (hooks.input). No word the
  // page says counts: its script reads the word it was given and may say any
  // word as often as it likes, which would keep the minutes counting with
  // nobody there. What it cannot make is the window's user activation, which a
  // real click, tap or key of the person's in the frame gives every window above
  // it (widgetNote asks it too). It lasts a few seconds, so it is looked at
  // each second, for the page shown and while the person is at the box
  // (hooks.atBox, when the board has one). A scroll alone gives none
  const input = hooks.input;
  if (input) setInterval(() => {
    const ua = navigator.userActivation;
    if (view.page && ua && ua.isActive && (!hooks.atBox || hooks.atBox())) input();
  }, 1000);
  return view;
}

// ---- projects on the person's servers -------------------------------------------------
// a project whose folder is on one of the person's servers names that server
// (state.projects[i].server), and the board says for each server whether its
// link, which the server keeps connected out to the board, is up and whether
// it has gone unheard long enough that its projects fade (remote.servers[id]
// .faded, 30 seconds, so a short drop never flashes it). a server the board
// no longer knows has no link at all and fades at once. a server whose operator
// is too old to start its projects' agents (remote.servers[id].outdated, only
// ever true) fades nothing, and its projects say to pair it again
function remoteServerOf(state, project){
  const p = ((state && state.projects) || []).find(x => x && x.id === project);
  return p && p.server ? p.server : "";
}
// {server, name} while the project's server is faded, {server, name, outdated:
// true} while it is connected but to be paired again, null otherwise
function remoteFaded(state, project) {
  const sid = remoteServerOf(state, project);
  if (!sid) return null;
  const s = ((state.remote || {}).servers || {})[sid];
  if (s && !s.faded) return s.outdated ? { server: sid, name: s.name || sid, outdated: true } : null;
  return { server: sid, name: (s && s.name) || sid };
}
// a server's name as the pairing command on the Mac takes it: a name of plain
// letters, digits, dots, dashes and underscores as it is, any other in quotes
function remotePairWord(name){
  return /^[A-Za-z0-9._-]+$/.test(name) ? name : "'" + name.replace(/'/g, "'\\''") + "'";
}
// the project a folder the picker chose already is, or null: the same path on
// the same machine, so a server's /home/you/app is never a folder of this Mac
function folderProject(state, folder){
  if (!state || !folder) return null;
  const sid = folder.machine && folder.machine !== "this" ? folder.machine : "";
  return allRowsOf(state).find(lane => (state.pwds || {})[lane] === folder.path && remoteServerOf(state, lane) === sid) || null;
}
// the folder a project's board stands on, named as the picker names a chosen one,
// or null for a lane with no folder (the draft tab, the sandbox)
function projectFolder(state, lane) {
  const path = state && (state.pwds || {})[lane];
  if (!path) return null;
  const sid = remoteServerOf(state, lane);
  return { machine: sid || "this", path, name: labelOf(state, lane), short: path };
}
// the projects whose folder the board trusts, as far as this page has been told,
// and the ones being asked about now. a project can reach the board without the
// picker's question (a page that opened the old picker before a restart, an agent
// through /project), so opening its board asks it, in the picker's own box
const trustedProjects = new Set();
const trustAsking = new Set();
// holds the opening of a project's board until its folder is trusted. answers
// true when the opening waits: go runs once the question is said yes to, and no,
// if given, runs when it is said no to, the cross or Escape. answers false when
// the board may open at once. a lane the reading names as trusted (trustedLanes,
// the board's own record) opens at once: asking the board about it would only
// put a round trip, seconds on a slow phone connection, before the switch
function trustHold(state, lane, go, no, opts){
  if (trustedProjects.has(lane)) return false;
  if (state && Array.isArray(state.trustedLanes) && state.trustedLanes.includes(lane)) return false;
  const folder = projectFolder(state, lane);
  if (!folder) return false;
  if (trustAsking.has(lane)) return true;
  trustAsking.add(lane);
  folderPickerBundle().then(loaded => loaded ? FolderPicker.ask(folder, opts || {}) : true).catch(() => true).then(yes => {
    trustAsking.delete(lane);
    if (yes){ trustedProjects.add(lane); go(); }
    else if (no) no();
  });
  return true;
}
// the route that makes a project of a folder the picker chose: a server's
// folder names its machine, and the board reads the folder there before it
// keeps the project. a folder on this Mac asks exactly as it always did
function projectRoute(folder){
  const server = folder.machine && folder.machine !== "this" ? folder.machine : "";
  return "/project?name=" + encodeURIComponent(folder.name || "project") +
    (server ? "&machine=" + encodeURIComponent(server) : "");
}
// a refused folder in plain words: a server answers in plain words already
// (its link down, its folder outside its home), this Mac's by projectRefusal
function folderRefusal(pr, state, folder){
  if (folder.machine && folder.machine !== "this" && pr && pr.error) return pr.error;
  return projectRefusal(pr);
}
// the folder a project row shows: a server's project as the server's name and
// its path there, name:/path
function lanePlace(state, project){
  const dir = (state.pwds || {})[project] || "";
  const sid = remoteServerOf(state, project);
  if (!sid) return dir;
  const s = ((state.remote || {}).servers || {})[sid];
  return ((s && s.name) || sid) + ":" + dir;
}
// ---- the veil over a project that is opening --------------------------------------------------
// From the moment a folder is chosen to open as a new project until its board stands, the page is
// under a soft white veil: one line of words in the board's mono naming the step the board is at,
// and a thin bar under it. The Mac board and the phone page draw it the same, from here. The steps
// are the board's own, each ended by the event that ends it: the folder was chosen and the board
// asked for the project ("Making the project"), then the project was made, POST /project answered,
// until the board drew its lane and began the dissolve onto it ("Opening the board"). Then "Ready"
// is held for a moment and the veil leaves. No step names the project's agent: it starts only with
// the first message written on a card, never while the project opens. While the two boards
// dissolve the veil thickens so the swap is not seen. A refusal, a failure or a cancel takes the
// veil away at once, and no run is ever kept longer than VEIL_LONGEST: the veil never stays over
// the board. It lets every touch and key through, as it never held the board back, and with
// reduced motion it comes and goes without a fade and never thickens.
// the words each step shows, and the word of the last
const VEIL_WORDS = ["Making the project", "Opening the board"];
const VEIL_READY = "Ready";
// the veil's times in ms: in and out, the hold on "Ready", the thickening and the thinning, and the
// longest a run is kept; and how long each step is expected to run, which the bar creeps through
const VEIL_FADE = 260, VEIL_HOLD = 600, VEIL_DIP = 90, VEIL_LONGEST = 10000;
const VEIL_EXPECT = [400, 200];
// the least each step's words stand: the project made, the board opened
const VEIL_SHOW = [400, 200];
// how white the veil is, and how white while the boards dissolve under it (0 to 1)
const VEIL_BASE = .42, VEIL_DENSE = .9;
const veilClamp = (x) => Math.min(1, Math.max(0, x));
const veilEase = (x) => 1 - Math.pow(1 - x, 3);
const veilSmooth = (x) => x * x * (3 - 2 * x);
// what the veil shows at the moment t of a run. a step's words go up when its event came, but never
// before the step before has stood its least (VEIL_SHOW: 400 and 200 ms), so a board that answers
// in a moment still shows its steps in order, and "Ready" waits for the last to have stood; they are the
// words of the last step put up, or "Ready" once the last step is done (never before the veil is in).
// the bar's goal is the steps done of all of them, and the step it is in creeps through nine tenths of
// its own share. the veil comes in over VEIL_FADE, and goes out over it from the moment the run is
// over (VEIL_HOLD after "Ready", or at once when cut short, or when VEIL_LONGEST has passed), its
// words and bar leaving in the first half
function veilTimes(run, still){
  const fade = still ? 0 : VEIL_FADE;
  const up = [];
  for (let i = 0; i < run.steps && run.at[i] !== undefined; i++)
    up[i] = i ? Math.max(run.at[i], up[i - 1] + (still ? 0 : VEIL_SHOW[i - 1])) : 0;
  const last = up.length - 1;
  const readyAt = run.ready === null ? null : Math.max(run.ready, fade, up[last] + (still ? 0 : VEIL_SHOW[last]));
  let outAt = readyAt === null ? Infinity : readyAt + VEIL_HOLD;
  if (run.left !== null) outAt = Math.min(outAt, run.left);
  return { fade, up, last, readyAt, outAt: Math.min(outAt, VEIL_LONGEST) };
}
function veilFrame(run, t, still) {
  const { fade, up, last, readyAt, outAt } = veilTimes(run, still);
  // a veil sent away while it is still coming in goes out from where it had got to, never higher
  const arrive = fade ? veilEase(veilClamp(Math.min(t, outAt) / fade)) : 1;
  const out = fade ? veilClamp((t - outAt) / fade) : t >= outAt ? 1 : 0;
  let idx = 0;
  for (let i = 0; i <= last; i++) if (up[i] <= t) idx = i;
  const ready = readyAt !== null && t >= readyAt;
  let bar = 1;
  if (!ready) bar = (idx + .9 * veilEase(veilClamp((t - up[idx]) / VEIL_EXPECT[idx]))) / run.steps;
  let dip = 0;
  if (!still && run.at[1] !== undefined){
    const down = run.ready === null ? 0 : veilSmooth(veilClamp((t - run.ready - VEIL_DIP) / VEIL_DIP));
    dip = veilSmooth(veilClamp((t - run.at[1]) / VEIL_DIP)) * (1 - down);
  }
  return {
    words: ready ? VEIL_READY : VEIL_WORDS[idx], ready, bar,
    veil: arrive * (1 - veilSmooth(out)),
    text: arrive * (1 - veilSmooth(veilClamp(2 * out))),
    wash: VEIL_BASE + (VEIL_DENSE - VEIL_BASE) * dip,
    out: t >= outAt,
    done: t >= outAt + fade,
  };
}
// the bar as it is drawn: it runs toward its goal and never back, so a step that is over in a moment
// is still seen to move, and it is quicker to the end, so it is full as Ready is said
function veilGlide(shown, goal, dt, last = false){
  if (goal <= shown) return shown;
  const next = shown + (goal - shown) * (1 - Math.exp(-dt / (last ? 20 : 70)));
  return goal - next < .002 ? goal : next;
}
// the veil's drawing on the page: a fixed layer over everything the board has but its covers, which
// takes no touch. it is a child of the body, so a scaled page does not measure it
function veilParts() {
  const root = h("div", "pv"), wash = h("div", "pv-wash"), blk = h("div", "pv-blk"), tx = h("div", "pv-tx");
  const spin = h("span", "pv-sp"), words = h("span", "pv-w"), bar = h("div", "pv-bar"), fill = document.createElement("i");
  root.setAttribute("role", "status");
  bar.appendChild(fill);
  tx.append(spin, words);
  blk.append(tx, bar);
  root.append(wash, blk);
  document.body.appendChild(root);
  return {
    paint(f){
      wash.style.background = "rgba(255,255,255," + f.wash.toFixed(3) + ")";
      wash.style.opacity = f.veil.toFixed(3);
      blk.style.opacity = f.text.toFixed(3);
      if (words.textContent !== f.words) words.textContent = f.words;
      spin.classList.toggle("off", f.ready);
      bar.classList.toggle("ok", f.ready);
      fill.style.width = (f.bar * 100).toFixed(2) + "%";
      // a drop the page still has open under the veil (the phone's folder picker, which says a refusal)
      // is out of sight while the veil stands, and shows again as it goes (body.pv-up, card-tokens.css)
      document.body.classList.toggle("pv-up", !f.out);
    },
    remove(){ root.remove(); document.body.classList.remove("pv-up"); },
  };
}
function veilPage() {
  return {
    now: () => performance.now(),
    frame: go => requestAnimationFrame(go),
    unframe: id => cancelAnimationFrame(id),
    later: (go, ms) => setTimeout(go, ms),
    unlater: id => clearTimeout(id),
    still: stillMotion,
    hidden: () => document.hidden,
    make: veilParts,
  };
}
const VEIL_NONE = { step(){}, ready(){}, end(){} };
let veilLive = null;
// the veil comes up: what the page does as the project opens is told to what this answers (step,
// ready, end), and the veil follows the events, never a clock of its own but for its fades, the hold on
// "Ready" and the longest it is kept. end() is for every way out of the page's steps, and does nothing
// once "Ready" is on its way. a page that is hidden gets no veil, and a veil that cannot be drawn is
// taken away and never stops the project from opening
function veilBegin(host) {
  try { return veilStart(host || veilPage()); }
  catch (_) { if (veilLive) veilLive.stop(); return VEIL_NONE; }
}
function veilStart(on) {
  if (veilLive) veilLive.stop();
  if (on.hidden()) return VEIL_NONE;
  const began = on.now(), still = on.still();
  const run = { steps: VEIL_WORDS.length, at: [0], ready: null, left: null };
  const parts = on.make();
  let shown = 0, last = 0, over = false, tick = null, wake = null;
  const t = () => on.now() - began;
  const live = { stop };
  veilLive = live;
  function stop(){
    if (over) return;
    over = true;
    if (tick !== null) on.unframe(tick);
    if (wake !== null) on.unlater(wake);
    parts.remove();
    if (veilLive === live) veilLive = null;
  }
  function draw(){
    tick = null;
    if (over) return;
    try {
      const now = t(), f = veilFrame(run, now, still);
      shown = still ? f.bar : veilGlide(shown, f.bar, now - last, f.ready);
      last = now;
      parts.paint({ ...f, bar: shown });
      if (f.done) stop();
      else tick = on.frame(draw);
    } catch (_) { stop(); }
  }
  // a page that is not drawing frames (a hidden one) still lets the veil go: a timer holds the longest
  // the run can last, and is set again to the end of the fade as soon as the run is over
  const hold = (ms) => {
    if (over) return;
    if (wake !== null) on.unlater(wake);
    wake = on.later(stop, ms + VEIL_FADE + 100);
  };
  hold(VEIL_LONGEST - t());
  const leave = () => hold(Math.max(0, veilTimes(run, still).outAt - t()));
  draw();
  return {
    step(n){
      if (over || run.ready !== null || run.left !== null) return;
      for (let i = run.at.length; i <= Math.min(n, run.steps - 1); i++) run.at[i] = t();
    },
    ready(){
      if (over || run.ready !== null || run.left !== null) return;
      for (let i = run.at.length; i < run.steps; i++) run.at[i] = t();
      run.ready = t();
      leave();
    },
    end(){
      if (over || run.ready !== null || run.left !== null) return;
      run.left = t();
      leave();
    },
  };
}
// ---- a project whose folder the board cannot find ------------------------------------
// the board looks at the folder of each project of this Mac (the folder watch, server.py)
// and follows a folder renamed in Finder by itself. A folder it is not sure of changes
// nothing, starts no agent, and shows here: the line on the project, the same on the
// board and the phone, with Find folder (the folder picker, then POST /project-folder)
// and, when another folder is at the project's old path, Use it. A folder that is not
// the one the project had is asked about once more before it is taken
const FOLDER_ASK = "This isn't the folder this project had. Use it anyway?";
let folderAsk = null;   // the folder the board answered different folder to, until it is said yes or cancel to
let folderFinding = false;                                     // the picker is open for Find folder: one at a time
let folderSized = null;                 // measures the line again when its height changes
// the line a project's folder in question is told in: the words, and whether Use it is offered. null for
// a project whose folder is not in question
function folderTroubleLine(state, lane) {
  const t = state && state.folderTrouble ? state.folderTrouble[lane] : null;
  if (!t) return null;
  if (t.kind === "replaced") return { kind: t.kind, text: t.was + " is a different folder now.", use: true };
  if (t.kind === "unsure")
    return { kind: t.kind, use: false, text: t.now
      ? "This project's folder was renamed to " + t.now + ", which can't be used for it."
      : "This project's folder may have been renamed, but more than one folder could be it." };
  return { kind: "gone", text: "Can't find this project's folder. It was " + t.was + ".", use: false };
}
// the folder a path is in, written as it was given (~/work/app is ~/work), for the picker to open on
function folderParent(path){
  const at = path.lastIndexOf("/");
  return at > 0 ? path.slice(0, at) : "";
}
// the project is pointed at the folder at path (POST /project-folder). Taken, the page reads the board again and
// the line is gone; a folder that is not the one the project had is asked about; the rest is said in words
async function folderTroublePost(lane, path, confirm, host){
  const r = await fetch("/project-folder?project=" + encodeURIComponent(lane) + (confirm ? "&confirm=1" : ""),
    { method: "POST", body: path }).catch(() => null);
  const said = r ? await r.json().catch(() => null) : null;
  if (!r){ host.say("Could not reach the board."); return; }
  if (r.ok){
    folderAsk = null;
    await host.poll();
    // the project's folder may be another now, which the board trusts only if it knew the folder again: the
    // page asks about it at once (trustHold), as an opening would, and a trusted folder is asked nothing
    trustedProjects.delete(lane);
    trustHold(host.state(), lane, () => {}, null, host.picker());
    return;
  }
  if (r.status === 409 && said?.error === "different folder"){
    folderAsk = { lane, path };
    showFolderTrouble(host.state(), lane, host);
    return;
  }
  if (r.status === 409 && said?.project) host.say("That folder is already the project " + labelOf(host.state(), said.project) + ".");
  else if (r.status === 409 && said?.error === "this project's folder is not in question") await host.poll();
  else host.say(r.status === 400 ? "That folder is outside your home folder." : "Could not use that folder.");
}
// Find folder: the folder picker, opened on the folder the project was in, and the folder chosen in it is
// pointed at. The picker asks no question about trusting it: the board carries the trust of a folder it knows
// again, and asks at the project's opening about any other (trustHold)
async function folderTroubleFind(lane, host){
  if (folderFinding) return;
  folderFinding = true;
  try {
    if (!await folderPickerBundle()){ host.say("The folder picker needs the server restart."); return; }
    const t = host.state()?.folderTrouble?.[lane];
    const r = await FolderPicker.open({ ...host.picker(), start: t ? folderParent(t.was) : "", skipTrust: true });
    if (!r?.path) return;     // closed without a choice: nothing to say
    await folderTroublePost(lane, r.path, false, host);
  } finally {
    folderFinding = false;
  }
}
// the line over the open project, on every reading and on a switch: made once, and written again only
// when its words change, so a button under the pointer is not replaced by the next reading
function showFolderTrouble(state, lane, host){
  const t = state && state.folderTrouble ? state.folderTrouble[lane] : null;
  if (folderAsk && (folderAsk.lane !== lane || !t)) folderAsk = null;    // the project was left or is well again: the question goes
  const asking = folderAsk;
  const line = asking ? { kind: "ask", text: FOLDER_ASK, use: true } : folderTroubleLine(state, lane);
  let note = document.getElementById("foldernote");
  if (!line){
    if (note) note.hidden = true;
    document.body.classList.remove("foldertrouble");
    return;
  }
  if (!note){
    note = document.createElement("div");
    note.id = "foldernote";
    note.setAttribute("role", "status");
  }
  // where the page puts it (the Mac in its card, under the card's bar; the phone on the body, under the bar)
  const place = (host.place && host.place()) || document.body;
  if (note.parentNode !== place) place.appendChild(note);
  const sig = line.kind + "|" + line.text;
  if (note.dataset.sig !== sig){
    note.dataset.sig = sig;
    note.textContent = "";
    const words = document.createElement("div");
    words.className = "fnwords";
    words.textContent = line.text;
    const row = document.createElement("div");
    row.className = "fnbtns";
    const add = (label, act) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", act);
      row.appendChild(b);
    };
    if (asking){
      add("Use it", () => { folderTroublePost(lane, asking.path, true, host); });
      add("Cancel", () => { folderAsk = null; showFolderTrouble(host.state(), lane, host); });
    } else {
      if (line.use) add("Use it", () => { folderTroublePost(lane, t.was, true, host); });
      add("Find folder", () => { folderTroubleFind(lane, host); });
    }
    note.appendChild(words);
    note.appendChild(row);
  }
  note.hidden = false;
  // the body says the line is up and how tall it is, and each page's sheet moves the card's title and what is
  // under it down by that much, so the line covers no button of the card's bar and none of its words. a line
  // that changes height (its words, the phone turned) is measured again as it changes
  const tall = note;
  const measure = () => { document.body.style.setProperty("--fn-h", tall.offsetHeight + "px"); };
  document.body.classList.add("foldertrouble");
  measure();
  if (typeof ResizeObserver === "function" && !folderSized){
    folderSized = new ResizeObserver(measure);
    folderSized.observe(tall);
  }
}
// the fade over the project on screen, the same on the board and the phone: the
// body's remotedown class, which each page's sheet dims the project by, and one
// line saying why. none of it takes the pointer, so the composer still takes
// typing and sending; what is sent waits on the Mac until the link is back. a
// server to pair again gets the same line, saying so, and no dimming: its link
// is up and its cards work as before
function showRemoteFade(faded){
  document.body.classList.toggle("remotedown", !!faded && !faded.outdated);
  let note = document.getElementById("remotenote");
  if (!faded){
    if (note) note.hidden = true;
    return;
  }
  if (!note){
    note = document.createElement("div");
    note.id = "remotenote";
    note.setAttribute("role", "status");
    document.body.appendChild(note);
  }
  const words = faded.outdated
    ? faded.name + " has to be paired again before its agents start by themselves: on your Mac, run facilitator remote pair --name " +
      remotePairWord(faded.name) + "."
    : faded.name + " is not connected. What you send waits here and reaches the agent when the link is back.";
  if (note.textContent !== words) note.textContent = words;
  note.hidden = false;
}

// ---- searching the cards ---------------------------------------------------------
// the Mac board's search (the search bar in its top bar, index.html) asks the board's
// GET /search as the words are typed and draws what it answers. what it works
// out on the way is here, so it can be checked without a page: the route, the
// matched words of a snippet and a title, the groups, and the search itself.
// the phone does not search yet
const SEARCH_PAUSE = 150;   // ms the field is left alone before it searches
const SEARCH_LIMIT = 20;    // cards one search shows at most
const SEARCH_WORD = /[\p{L}\p{M}\p{N}_]+/gu;   // a word, as the board's index reads one
// the section names a result is shown with: the board's own four, under both
// the names the search answers with and the names the ticket list keeps
const SEARCH_SECTIONS = { todo: "Doing", doing: "Doing", docked: "Docked", deferred: "Deferred", done: "Done" };
function searchSectionName(section){ return SEARCH_SECTIONS[section] || ""; }
// whether what is typed holds a word to search for. the board answers a query
// with no word in it with every card, which a search box never means
function searchHasWords(q){ return /[\p{L}\p{N}_]/u.test(String(q || "")); }
// what one search asks: the last word may be the start of a longer one, since
// the field searches while it is typed into, and a project's own window
// searches its own project alone
function searchRoute(q, lane){
  return "/search?q=" + encodeURIComponent(String(q || "").trim()) + "&prefix=1&limit=" + SEARCH_LIMIT +
    (lane ? "&lane=" + encodeURIComponent(lane) : "");
}
// a text as its runs of plain and marked words, each [start, end] of marks in
// the page's own string units. the runs are set as text, so nothing the board
// answers is ever read as markup. marks out of order or over each other are
// put right, and any past the text's end are cut there
function searchSplit(text, marks){
  text = String(text || "");
  const spans = (Array.isArray(marks) ? marks : [])
    .filter(m => Array.isArray(m) && Number.isInteger(m[0]) && Number.isInteger(m[1]))
    .map(([a, b]) => [Math.max(0, Math.min(a, text.length)), Math.max(0, Math.min(b, text.length))])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  let at = 0;
  for (const [a, b] of spans){
    const start = Math.max(a, at);
    if (b <= start) continue;
    if (start > at) out.push({ text: text.slice(at, start), mark: false });
    const last = out[out.length - 1];
    if (start === at && last && last.mark) last.text += text.slice(start, b);
    else out.push({ text: text.slice(start, b), mark: true });
    at = b;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out;
}
// the board counts a snippet's marks in characters, as Python does, where the
// page counts its strings in UTF-16 units: a character past the basic plane,
// an emoji say, is one there and two here. so each mark is moved onto the
// page's own count before the snippet is cut
function searchPieces(snippet, marks){
  const text = String(snippet || ""), units = [0];
  for (const ch of text) units.push(units[units.length - 1] + ch.length);
  const unit = n => units[Math.max(0, Math.min(n, units.length - 1))];
  return searchSplit(text, (Array.isArray(marks) ? marks : [])
    .filter(m => Array.isArray(m) && Number.isInteger(m[0]) && Number.isInteger(m[1]))
    .map(([a, b]) => [unit(a), unit(b)]));
}
// the title is not always the piece of the card the board matched, so its own
// words are marked here: each word that starts with a word typed, the way the
// board marks a snippet, and each word the board marked in the snippet, which
// catches the other forms of a word it matches ("searching" finds "search")
function searchTitlePieces(title, q, snippetPieces){
  const text = String(title || "");
  const typed = [...new Set((String(q || "").toLowerCase().match(SEARCH_WORD) || []))];
  const seen = new Set((snippetPieces || []).filter(p => p.mark).map(p => p.text.toLowerCase()));
  const marks = [];
  for (const m of text.matchAll(SEARCH_WORD)){
    const word = m[0].toLowerCase();
    if (seen.has(word) || typed.some(t => word.startsWith(t))) marks.push([m.index, m.index + m[0].length]);
  }
  return searchSplit(text, marks);
}
// the cards found, in a group for each project. the groups come in the order
// their best card does, so the first card shown is still the board's best;
// rows is every card in the order they are shown, which the arrows walk
function searchGroups(results){
  const groups = [], byLane = new Map();
  for (const r of Array.isArray(results) ? results : []){
    if (!r || typeof r.card !== "string") continue;
    let group = byLane.get(r.lane);
    if (!group){ group = { lane: r.lane, rows: [] }; byLane.set(r.lane, group); groups.push(group); }
    group.rows.push(r);
  }
  return { groups, rows: groups.flatMap(g => g.rows) };
}
// what the panel says when the board could not search, in plain words
function searchTrouble(status, body){
  if (status === 404) return "Search starts working once the board restarts";
  if (status === 503) return "Search is not running on this board";
  const error = body && typeof body.error === "string" ? body.error : "";
  if (status === 400 && error) return error[0].toUpperCase() + error.slice(1);
  return "The board did not answer. Try again in a moment";
}
// the search the panel holds, apart from its drawing: what is typed, what is on
// show and the card picked. typing only ever sets a timer, so the field never
// waits for the board; the search goes once the field has been left alone for
// SEARCH_PAUSE, a newer search cancels an older one still out, and an answer
// that comes back after the words changed is dropped, so a slow answer never
// stands over a newer one. until the new answer lands the last one stays on
// show, so the list does not flash empty between keys.
//   phase   empty (nothing to search for), results, none (no card matches) or
//           trouble (note says why)
//   hot     the place of the picked card in rows, the first on every answer
// ask(url, signal) is the page's fetch and answers {status, body}; changed is
// told after every change to what is on show
function cardSearch({ ask, lane = null, later = setTimeout, cancel = clearTimeout, changed = () => {} }){
  const s = { q: "", phase: "empty", groups: [], rows: [], hot: -1, note: "", building: false, waiting: false };
  let turn = 0, timer = 0, out = null, onLand = null;
  const halt = () => {
    cancel(timer);
    timer = 0;
    onLand = null;
    if (out){ out.abort(); out = null; }
  };
  const clear = () => Object.assign(s, { phase: "empty", groups: [], rows: [], hot: -1, note: "", building: false, waiting: false });
  async function run(mine){
    timer = 0;
    const control = typeof AbortController === "function" ? new AbortController() : null;
    out = control;
    let status = 0, body = null;
    try { ({ status, body } = await ask(searchRoute(s.q, lane), control ? control.signal : undefined)); }
    catch (err){ if (err && err.name === "AbortError") return; }
    if (mine !== turn) return;   // typed over while it was out
    out = null;
    s.waiting = false;
    if (status === 200 && body && Array.isArray(body.results)){
      const found = searchGroups(body.results);
      Object.assign(s, { groups: found.groups, rows: found.rows, phase: found.rows.length ? "results" : "none",
        hot: found.rows.length ? 0 : -1, note: "", building: !!body.index && body.index.ready === false });
    } else {
      Object.assign(s, { groups: [], rows: [], phase: "trouble", hot: -1, note: searchTrouble(status, body), building: false });
    }
    changed(s);
    const told = onLand;
    onLand = null;
    if (told) told(s.picked());
  }
  s.type = q => {
    s.q = String(q == null ? "" : q);
    halt();
    const mine = ++turn;
    if (!searchHasWords(s.q)){ clear(); changed(s); return; }
    s.waiting = true;
    timer = later(() => run(mine), SEARCH_PAUSE);
  };
  // the arrows: one card down or up, stopping at either end, as Spotlight does
  s.move = step => {
    if (!s.rows.length) return;
    const to = Math.max(0, Math.min(s.rows.length - 1, s.hot + step));
    if (to !== s.hot){ s.hot = to; changed(s); }
  };
  // the pointer moving over a card picks it
  s.point = at => {
    if (at >= 0 && at < s.rows.length && at !== s.hot){ s.hot = at; changed(s); }
  };
  s.picked = () => s.rows[s.hot] || null;
  // Enter: told the picked card at once, or, while the words typed have not
  // been searched yet, once they have. a search still waiting out its pause
  // goes now, and the first card it finds is the one picked
  s.settle = told => {
    if (!s.waiting){ told(s.picked()); return; }
    onLand = told;
    if (timer){ cancel(timer); timer = 0; run(turn); }
  };
  // the panel shut: nothing more goes out, and what was typed and found stays
  s.halt = () => { halt(); turn++; s.waiting = false; };
  return s;
}

// ---- the update -------------------------------------------------------------------
// the Mac board's update (server.py, the update). while the board has found a
// newer version on GitHub, its readings carry update: {offer, version}, and the
// board puts this pop-up up in the middle of the window over the settings page's
// veil (the board's ink at 24%), in the board's glass, asking whether to update:
// Yes on the bar's glass pill, Remind me later beside it and quieter, which the
// board keeps down until the next day's look (POST /update/later). Yes starts
// the update (POST /update): the veil frosts over with the glass's own blur, and
// in the middle stand the board's spinner and the stage the update has reached,
// with a progress bar under them, read from GET /update every UPDATE_ASK_MS:
// Downloading update, Setting up, Updating the app, Restarting. the page reloads once the update
// is done on a board that kept running, or once a board of another run (another
// epoch) answers: never on an answer from the board that started the update,
// which can still answer once while it stops. a refusal or a failure puts the
// update's own one-line message in the pop-up's place, with Close, and changes
// nothing; a message that names the command to try again shows it under the
// line, on a line of its own, as code. another window whose readings say an
// update is running shows the same progress and reloads the same way. on the
// downloaded app's board (update.app) nothing is offered: the app downloads the
// new version by itself, and the same box says once it is ready, with Restart
// now and Later, or that it could not be downloaded, with Close. The ready box
// comes up only at a quiet moment: the board's reading says nothing of any agent
// runs (update.quiet), the person has pressed no key and is not talking to speech
// to text for UPDATE_HANDS_MS (opts.hands), and neither the restart cover nor
// another pop-up is up (opts.covered); until then the page waits and looks again
// every UPDATE_LOOK_MS, and it never comes up outside the Facilitator app, which
// alone can restart (opts.restart). Once up it stays up whatever the readings say
// next. Later puts it away and tells the board (POST /update/later), which keeps
// it down for 24 hours; the page forgets it after UPDATE_SETTLE_MS, so the board's
// word decides when it is due again, and it is again at the next quiet moment.
// Restart now hands the restart to the app, which asks Quit's own question first
// when something runs and restarts onto the new version; the box goes only when
// the app does, and stays if the answer was Cancel. The error box has Close alone,
// which keeps it down until the board's next day's look, as Remind me later does
const UPDATE_WORDS = { downloading: "Downloading update", "setting-up": "Setting up", restarting: "Restarting" };
// how far along the bar each stage stands; the last stretch fills as the page reloads
const UPDATE_FILL = { downloading: .3, "setting-up": .62, restarting: .88 };
const UPDATE_ASK_MS = 400;
const UPDATE_QUIET_MS = 90000;   // nothing answering for this long: the board did not come back
const UPDATE_FILLED_MS = 350;    // the bar's last stretch, shown before the reload
const UPDATE_HANDS_MS = 5000;    // no key pressed and no speech to text for this long: the person's hands are still
const UPDATE_LOOK_MS = 1000;     // a ready box that is due but not at a quiet moment is looked at again this often
const UPDATE_SETTLE_MS = 5000;   // after Later, readings made before the board took it in are not read as it coming back
// the veil's own fade in when the progress view frosts it: its colour and its blur (card-tokens.css)
const UPDATE_FADE = ["background-color", "backdrop-filter", "-webkit-backdrop-filter"];
// the terminal-only route's line, which names the command
const UPDATE_LOST = "The board did not come back after the update. Start it with: facilitator run";
// the same line where the Facilitator app shows it, which names no terminal command
const UPDATE_LOST_APP = "The board did not come back after the update. Quit and reopen Facilitator.";
// the downloaded app's ready box and its error box, in their approved words
const UPDATE_READY = { title: "Update ready", button: "Restart now",
                       line: (v) => v + " is downloaded. Restart Facilitator to start using it." };
const UPDATE_FAILED = { title: "The update failed", button: "Close",
                        line: (v) => v + " could not be downloaded. Facilitator will try again tomorrow." };

// what the progress view does with one answer to GET /update. epoch is the run
// of the board that started the update (null while it is not known yet, in a
// window that learned of the update from a reading), answer is null when
// nothing answered, quietMs how long nothing has. the answer is one of:
// {do: "reload"}, {do: "fail", message, command?}, {do: "stage", stage, epoch} (epoch: the
// run to wait on from now), or {do: "wait", stage} while the board is down. inApp: the
// Facilitator app shows it, so the line that the board did not come back names no command
function updateNext(epoch, answer, quietMs, inApp = false){
  if (!answer || typeof answer !== "object" || typeof answer.epoch !== "string"){
    if (quietMs >= UPDATE_QUIET_MS) return { do: "fail", message: inApp ? UPDATE_LOST_APP : UPDATE_LOST };
    // nothing answers while the board restarts, or is stopped to rebuild its
    // Python: either way the next answer comes from the board starting again
    return { do: "wait", stage: "restarting" };
  }
  if (epoch === null){
    // the first answer names the run to wait on, when it is still running the
    // update; one that runs none came after the update ended
    if (answer.state !== "running") return { do: "reload" };
    epoch = answer.epoch;
  }
  if (answer.epoch !== epoch) return { do: "reload" };
  if (answer.state === "done") return { do: "reload" };
  if (answer.state === "failed"){
    const message = answer.message || "The update did not finish.";
    return answer.message && answer.command ? { do: "fail", message, command: answer.command } : { do: "fail", message };
  }
  if (answer.state !== "running") return { do: "fail", message: "The update did not start." };
  return { do: "stage", stage: UPDATE_WORDS[answer.stage] ? answer.stage : "downloading", epoch };
}

// the pop-up and the progress view, built once into host. the progress view holds the page
// (coverHold) from the end of its fade in, the veil's own colour and blur transitions read from the
// veil, and lets go as it gives way to a message or goes: until then the page behind works as it
// always did, the veil takes no pointer and the focus stays where it was, and it moves into the
// view only then. the pop-up and the boxes that ask or tell take the focus as they come up, as they
// always did. opts: ask() for one
// answer to GET /update (null when nothing answered), start() for POST /update
// ({ok, epoch} or {ok: false, error}), later() for POST /update/later and
// reload(); and, for the downloaded app's ready box, hands(), covered() and
// restart() (UpdateViewOptions). see(update, held) is handed each reading's update
// and whether something else covers the board (the onboarding): it puts the pop-up
// up for an offer this page has not put away, or the progress view for an update
// that runs, and does nothing while either is up
function updateView(host, opts){
  const veil = h("div", "qn-veil sp-veil up-veil");
  veil.setAttribute("aria-hidden", "true");
  const box = h("div", "qn-glass up-box");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "uptitle");
  // a press on bare glass leaves focus on the box, so Escape still reaches the
  // veil, and no button holds the focus when the pop-up comes up: an Enter
  // typed into a card just then must not start an update
  box.tabIndex = -1;
  const title = h("div", "up-title");
  title.id = "uptitle";
  const line = h("p", "up-line");
  const code = h("pre", "up-code");   // the command to try again, when the message names one
  code.hidden = true;
  const row = h("div", "up-row");
  const later = h("button", "up-later", "Remind me later");
  later.type = "button";
  const yes = h("button", "qn-glass up-yes", "Yes");
  yes.type = "button";
  row.append(later, yes);
  box.append(title, line, code, row);
  const work = h("div", "up-work");
  work.setAttribute("role", "status");
  work.setAttribute("aria-live", "polite");
  work.tabIndex = -1;   // the focus while the update runs, so no key reaches the board
  const head = h("div", "up-head");
  const spin = h("span", "up-spin");
  spin.setAttribute("aria-hidden", "true");
  spin.dataset.f = SPIN_FRAMES[0];
  const words = h("span", "up-words", UPDATE_WORDS.downloading);
  head.append(spin, words);
  const bar = h("div", "up-bar");
  const fill = h("div", "up-fill");
  bar.appendChild(fill);
  work.append(head, bar);
  veil.append(box, work);
  host.appendChild(veil);

  // shut, ask (the pop-up), work (the progress view), told (a message and Close) or
  // note (the downloaded app's ready or error box)
  let mode = "shut", noted = "", offer = null, epoch = null, heard = 0, timer = 0, spinner = 0, turn = 0, back = null;
  const putAway = new Set();   // the offers this page was told no more about
  // the downloaded app's box that is due, from the last reading, and the timer that looks again; the ready
  // box (ready) waits for a quiet moment. laterAt: when Later was last pressed, restarting: Restart now
  // is with the app, which may be asking Quit's question
  let due = null;
  let looking = 0, laterAt = -Infinity, restarting = false;
  // whether the progress view holds the page, and what takes back the wait for its fade in
  let holding = false, unwait = null;
  function show(focus = true){
    back = document.activeElement;
    veil.classList.add("open");
    veil.setAttribute("aria-hidden", "false");
    if (focus) box.focus({ preventScroll: true });
  }
  // the progress view holds the page from the end of its fade in: the veil's colour and blur
  // transitions, read from the veil. until then it takes no pointer (up-fading, in the sheet), the
  // page's keys and the focus are the page's own, and only then does the focus move into the view
  function engage(){
    unwait?.();
    veil.classList.add("up-fading");
    unwait = fadeEnd(veil, UPDATE_FADE, () => {
      if (holding || mode !== "work") return;
      veil.classList.remove("up-fading");
      holding = true;
      coverHold.on("update", veil);
      work.focus({ preventScroll: true });
    });
  }
  // and the page is let go of as the view gives way to a message or goes
  function release(){
    unwait?.();
    unwait = null;
    veil.classList.remove("up-fading");
    if (!holding) return;
    holding = false;
    coverHold.off("update");
  }
  function shut(){
    mode = "shut";
    release();
    clearTimeout(timer);
    clearInterval(spinner);
    veil.classList.remove("open", "frost");
    veil.setAttribute("aria-hidden", "true");
    const to = back;
    back = null;
    if (to && to.isConnected && typeof to.focus === "function") to.focus({ preventScroll: true });
  }
  function ask(update){
    mode = "ask";
    offer = update.offer;
    title.textContent = "Update Facilitator?";
    line.textContent = update.offer + " is ready. You have " + (update.version || "an older version") + ".";
    code.hidden = true;
    later.hidden = false;
    later.textContent = "Remind me later";
    yes.textContent = "Yes";
    show();
  }
  function tell(message, command){
    mode = "told";
    release();
    clearTimeout(timer);
    clearInterval(spinner);
    if (offer) putAway.add(offer);
    title.textContent = "The update failed";
    line.textContent = message;
    code.textContent = command || "";
    code.hidden = !command;
    later.hidden = true;
    yes.textContent = "Close";
    veil.classList.remove("frost");
    if (!veil.classList.contains("open")) show();
    box.focus({ preventScroll: true });
  }
  // the downloaded app's box: what it says and its one button; key names it among
  // what this page put away
  function note(words, version, key){
    mode = "note";
    noted = key;
    title.textContent = words.title;
    line.textContent = words.line(version);
    code.hidden = true;
    later.hidden = words !== UPDATE_READY;   // the ready box has Later beside Restart now
    later.textContent = "Later";
    yes.textContent = words.button;
    show();
  }
  // the due box comes up when nothing keeps it: no onboarding (see), no cover or other pop-up,
  // and for the ready box a quiet moment, nothing of any agent running and the hands still for
  // UPDATE_HANDS_MS. when something does, it is looked at again every UPDATE_LOOK_MS
  function consider(){
    clearTimeout(looking);
    looking = 0;
    if (mode !== "shut" || !due) return;
    const calm = !due.ready || (due.quiet && (!opts.hands || opts.hands() >= UPDATE_HANDS_MS));
    if (calm && !(opts.covered && opts.covered())){
      const shown = due;
      due = null;
      note(shown.words, shown.version, shown.key);
      return;
    }
    looking = setTimeout(consider, UPDATE_LOOK_MS);
  }
  function stage(name){
    words.textContent = UPDATE_WORDS[name];
    fill.style.transform = "scaleX(" + UPDATE_FILL[name] + ")";
  }
  // the frosted view, from the first stage; watch() then asks the board
  function startWork(){
    mode = "work";
    epoch = null;
    stage("downloading");
    let frame = 0;
    clearInterval(spinner);
    spinner = setInterval(() => { spin.dataset.f = SPIN_FRAMES[++frame % SPIN_FRAMES.length]; }, SPIN_STEP_MS);
    if (!veil.classList.contains("open")) show(false);
    veil.classList.add("frost");
    engage();
  }
  function watch(){
    heard = Date.now();
    tick(++turn);
  }
  async function tick(mine){
    if (mode !== "work" || mine !== turn) return;
    const answer = await opts.ask();
    if (mode !== "work" || mine !== turn) return;
    if (answer && typeof answer.epoch === "string") heard = Date.now();
    const next = updateNext(epoch, answer, Date.now() - heard, !!opts.restart);
    if (next.do === "reload"){
      // the last stretch of the bar, then the new page
      fill.style.transform = "scaleX(1)";
      clearInterval(spinner);
      setTimeout(() => opts.reload(), UPDATE_FILLED_MS);
      return;
    }
    if (next.do === "fail"){ tell(next.message, next.command); return; }
    if (next.epoch) epoch = next.epoch;
    stage(next.stage);
    timer = setTimeout(() => tick(mine), UPDATE_ASK_MS);
  }
  // the board is asked only once it has answered the yes, so no answer from
  // before the update started is read as one about it
  yes.addEventListener("click", async () => {
    if (mode === "told"){ shut(); return; }
    if (mode === "note" && noted.startsWith("ready ")){
      // Restart now: the app asks Quit's own question first when something runs, and goes
      // when it is answered Quit; this box stays until it does, and after a Cancel
      if (restarting || !opts.restart) return;
      restarting = true;
      let answer = null;
      try { answer = await opts.restart() || null; } catch (e) { answer = null; }
      restarting = false;
      if (mode !== "note") return;
      if (answer === "none") later.click();
      return;
    }
    if (mode === "note"){
      putAway.add(noted);
      opts.later();
      shut();
      return;
    }
    if (mode !== "ask") return;
    putAway.add(offer);
    startWork();
    const started = await opts.start();
    if (mode !== "work") return;
    if (!started || !started.ok){
      tell((started && started.error) || "The board did not start the update.");
      return;
    }
    if (typeof started.epoch === "string") epoch = started.epoch;
    watch();
  });
  later.addEventListener("click", () => {
    if (mode === "note" && noted.startsWith("ready ")){
      // the board keeps the ready box down for 24 hours; readings made before it took that in are
      // not read as the box coming back, and after that the board's word alone decides
      laterAt = Date.now();
      opts.later();
      shut();
      return;
    }
    if (mode !== "ask") return;
    putAway.add(offer);
    opts.later();
    shut();
  });
  // keys stay in the pop-up: Escape is Remind me later, or Close, and nothing
  // reaches the board behind it, nor while the update runs
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key !== "Escape" || imeKey(e)) return;
    e.preventDefault();
    if (mode === "ask" || (mode === "note" && !later.hidden)) later.click();
    else if (mode === "told" || mode === "note") yes.click();
  });
  // and focus cannot wander onto the board behind it, nor, while the view fades in, is it pulled back
  document.addEventListener("focusin", e => {
    if (mode === "shut" || veil.contains(e.target)) return;
    if (mode === "work" && !holding) return;
    (mode === "work" ? work : box).focus({ preventScroll: true });
  });
  // what lands on the veil while the progress view holds is taken whole, as the restart cover takes it
  coverTakes(veil, () => holding);
  return {
    see(update, held){
      if (mode !== "shut") return;
      due = null;   // worked out afresh from each reading
      if (held || !update || typeof update !== "object"){ clearTimeout(looking); looking = 0; return; }
      if (update.running){ startWork(); watch(); return; }
      if (update.app){
        if (typeof update.ready === "string" && opts.restart && Date.now() - laterAt >= UPDATE_SETTLE_MS)
          due = { words: UPDATE_READY, version: update.ready, key: "ready " + update.ready, ready: true, quiet: update.quiet === true };
        else if (typeof update.failed === "string" && !putAway.has("failed " + update.failed))
          due = { words: UPDATE_FAILED, version: update.failed, key: "failed " + update.failed, ready: false, quiet: true };
        consider();
        return;
      }
      if (typeof update.offer === "string" && !putAway.has(update.offer)) ask(update);
    },
    mode: () => mode,
    root: veil,
  };
}

// ---- Settings, General: the Updates row, Check for Updates ---------------------------
// a row with a Check for Updates button, and under its name the one line a check came to: the Facilitator app's
// own words, from facilitatorApp.checkForUpdates, which runs the very check the app menu's Check for Updates…
// runs (desktop/electron/ts/app-update.ts, checkNow). a newer version it finds goes the way any other does: the
// app downloads it and the "Update ready" box (updateView) comes up when it is there. the row is there only where
// the app's bridge has that call; in a browser, with no app to download anything, it stays out, but the phone's
// page, which is one, makes the row with a check of its own (updateLookLine, below). while the check runs the
// button is off and the line reads "Checking for updates", with no full stop, like the app's other lines of
// work; an answer that never came says the check could not be made, in the app's words (kept equal by a test).
// Settings takes the last line away whenever it opens
const UPDATE_CHECK_RUNNING = "Checking for updates";
const UPDATE_CHECK_FAILED = "Facilitator could not check for updates. Try again later.";
function updateCheckRow(opts){
  const { row, button, note, check } = opts;
  row.hidden = !check;
  let running = false;
  button.addEventListener("click", async () => {
    if (running || !check) return;
    running = true;
    button.disabled = true;
    note.textContent = UPDATE_CHECK_RUNNING;
    let line = UPDATE_CHECK_FAILED;
    try {
      const answer = await check();
      if (answer && typeof answer.line === "string" && answer.line) line = answer.line;
    } catch (e) { /* the failed line stands */ }
    running = false;
    button.disabled = false;
    note.textContent = line;
  });
  return { reset(){ if (!running) note.textContent = ""; }, running: () => running };
}

// ---- the phone's setup, from the bar's phone button and Settings, General ----------------
// the Facilitator app's setup screen for the phone, which runs the same steps `facilitator bridge setup` and `facilitator
// bridge on` do in Terminal, opened by facilitatorApp.phoneSetup from two places: a round glass button at the right of the
// bar (#phonebtn) and a button in a row of General (#setphonerow). both stand only where the app's bridge has the call: a
// browser has no setup screen to open, so there both are hidden and nothing is wired. a press asks the app, which answers
// only the board's own page; one press at a time. a phone not set up yet is asked about first, in a pop-up of the
// update box's own glass (phoneAsk): the app answers "ask" and the page asks the person; the call with true is the answer
// yes. a phone already set up has its screen opened at once, as the app answers "opened"
const PHONE_ASK_WORDS = {
  title: "Set up the phone app",
  text: "The phone app is still early, and it needs Tailscale to work. Once Tailscale is installed and set up on this Mac and your phone, setting up the app takes about 5 minutes.",
  line: "Open the installer now?",
  no: "Not now",
  yes: "Open installer",
};
// the pop-up is built into host when it is first wanted. show(yes) puts it up, and yes() is called when the person says
// yes. keys stay in the pop-up: Escape is Not now, Enter is Open installer (an Enter a held key repeats, or typed into
// the Not now button, is not), and nothing reaches the board behind it; focus cannot wander onto the board behind it
function phoneAsk(host){
  const veil = h("div", "qn-veil sp-veil up-veil");
  veil.setAttribute("aria-hidden", "true");
  // the box fades in and out with its veil, as the settings page does (.pa-box in card-tokens.css)
  const box = h("div", "qn-glass up-box pa-box");
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "patitle");
  box.setAttribute("aria-describedby", "patext");
  // no button holds the focus when the pop-up comes up, as in the update box: a key typed into a card just then
  // must not answer it
  box.tabIndex = -1;
  const title = h("div", "up-title", PHONE_ASK_WORDS.title);
  title.id = "patitle";
  const text = h("p", "up-line", PHONE_ASK_WORDS.text);
  text.id = "patext";
  const line = h("p", "up-line pa-question", PHONE_ASK_WORDS.line);
  const row = h("div", "up-row");
  const no = h("button", "up-later", PHONE_ASK_WORDS.no);
  no.type = "button";
  const yes = h("button", "qn-glass up-yes", PHONE_ASK_WORDS.yes);
  yes.type = "button";
  row.append(no, yes);
  box.append(title, text, line, row);
  veil.appendChild(box);
  host.appendChild(veil);
  let shown = false, back = null, onYes = () => {};
  function shut(){
    shown = false;
    veil.classList.remove("open");
    veil.setAttribute("aria-hidden", "true");
    const to = back;
    back = null;
    if (to && to.isConnected && typeof (to).focus === "function") (to).focus({ preventScroll: true });
  }
  no.addEventListener("click", () => { if (shown) shut(); });
  yes.addEventListener("click", () => {
    if (!shown) return;
    shut();
    onYes();
  });
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (imeKey(e)) return;
    if (e.key === "Escape"){
      e.preventDefault();
      no.click();
    } else if (e.key === "Enter" && !e.repeat && e.target !== no){
      e.preventDefault();
      yes.click();
    }
  });
  document.addEventListener("focusin", e => {
    if (!shown || veil.contains(e.target)) return;
    box.focus({ preventScroll: true });
  });
  return {
    show(answer){
      if (shown) return;
      shown = true;
      onYes = answer;
      back = document.activeElement;
      // the pop-up is built at the first press, just before this: its closed look is drawn first, so that its first opening fades in
      // as every later one does, and is not put up whole in one frame
      void veil.offsetWidth;
      veil.classList.add("open");
      veil.setAttribute("aria-hidden", "false");
      box.focus({ preventScroll: true });
    },
    shown: () => shown,
    root: veil,
  };
}

function phoneSetupItems(opts){
  const { open, bar, row, button } = opts;
  bar.hidden = !open;
  row.hidden = !open;
  let asking = false, popup = null;
  async function ask(confirmed){
    asking = true;
    try {
      const answer = open ? await open(confirmed) : null;
      // a phone not set up: the person is asked before the screen opens; yes asks the app again, with the word of it
      if (answer === "ask" && !confirmed){
        if (!popup) popup = phoneAsk(opts.host || document.body);
        popup.show(() => { if (!asking) ask(true).catch(() => {}); });
      }
    } catch (e) { /* the screen did not open: the page has nothing to say about it */ }
    asking = false;
  }
  async function press(){
    if (asking || !open) return;
    await ask(false);
  }
  bar.addEventListener("click", press);
  button.addEventListener("click", press);
  return { shown: () => !!open, asking: () => asking, asked: () => !!popup && popup.shown() };
}

// ---- Settings, General: the phone's Check for Updates --------------------------------
// the phone has no app to ask, and the board's look at once (POST /update/look) is the Mac's alone, so the phone's
// page asks the board's one door to it (POST /update/check, server.py) and makes the line of what comes back, in the
// Mac app's own words (CHECK_LINES in desktop/electron/ts/pure/app-update.ts, kept equal by a test) and in the order
// its checkResult takes them. an answer that never came, or a look that failed or was not made, says the check could
// not be made. a board that is not the downloaded app's (a Facilitator Uno board, a checkout, a server) says what the
// Mac app of such a build says without asking, that it does not update itself. a look that found nothing newer says
// Facilitator is up to date, with the version the board shows. a newer version says how far the app's download of
// it stands, as the app told the board (answer.download), which is not yet begun for up to a minute, as the app
// asks its board once a minute
const UPDATE_NOT_APP = "This copy of Facilitator is not the downloaded app, so it does not update itself.";
function updateLookLine(answer){
  if (!answer || answer.ok !== true) return UPDATE_CHECK_FAILED;
  if (answer.app !== true) return UPDATE_NOT_APP;
  if (answer.outcome !== "ok") return UPDATE_CHECK_FAILED;
  const latest = typeof answer.latest === "string" && answer.latest ? answer.latest : null;
  if (!latest){
    const shown = typeof answer.version === "string" && /^\s*v?\d+\.\d+\.\d+\s*$/.test(answer.version) ? answer.version : null;
    return shown ? "Facilitator is up to date. You have " + shown + "." : "Facilitator is up to date.";
  }
  const word = answer.download && answer.download.version === latest ? answer.download.state : null;
  if (word === "downloaded") return "Facilitator " + latest + " is downloaded. Restart Facilitator to start using it.";
  if (word === "checking" || word === "downloading")
    return "Facilitator " + latest + " was found. It is downloading now, and Facilitator will tell you when it is ready.";
  if (word === "failed") return "Facilitator " + latest + " was found, but it could not be downloaded. Facilitator will try again tomorrow.";
  return "Facilitator " + latest + " was found. The download has not started yet.";
}

// ---- Settings, General: Open at Login --------------------------------------------------
// the setting the Facilitator app's menu and its menu bar item carry (desktop/electron/ts/pure/login.ts), shown as a
// switch in the first row of General and kept equal to them both ways: a press on the switch asks the app
// for the setting wanted and shows the answer, and a press on either menu's item reaches the page as an event
// that reads the setting again (as does Settings opening and the window coming to the front, since macOS
// can change it out of the app's sight). while macOS waits for the person's approval the switch gives
// way to a button that opens the Login Items pane, as the menus' item does; a copy that never registers
// (a test or scratch run) shows the switch greyed out. the row is there only where the app's bridge
// has the call: a browser has no app to log in. a late answer never puts back what a later one has shown
const LOGIN_WAITING = "macOS is waiting for you to allow Facilitator.";
function loginRow(opts){
  const { row, input, allow, note, login } = opts;
  row.hidden = !login;
  let latest = 0;
  let shown = null;
  function paint(item){
    shown = item;
    const waiting = item.action === "settings";
    input.checked = item.checked;
    input.disabled = item.action === "skip";
    input.hidden = waiting;
    allow.hidden = !waiting;
    note.textContent = waiting ? LOGIN_WAITING : "";
  }
  async function ask(call){
    if (!login) return;
    const mine = ++latest;
    let item = null;
    try { item = await call(login); } catch (e) { /* the page keeps what it shows */ }
    if (mine !== latest) return;
    if (item) paint(item);
    else if (shown) paint(shown);
  }
  input.addEventListener("change", () => { const on = input.checked; return ask(bridge => bridge.set(on)); });
  allow.addEventListener("click", () => ask(bridge => bridge.set(true)));
  return { read: () => ask(bridge => bridge.get()) };
}

// ---- the downloads the agents wait on -----------------------------------------------
// while the board's operator downloads a copy of an agent the person uses that is
// missing (server.py, the downloads the agents wait on), its readings carry setup,
// and the Mac board and the phone cover the board with this, over everything the
// board draws: one calm surface of the board's paper over a deep blur, and in its
// middle one line, "Setting up Facilitator", which names no agent, with one narrow
// box of squares under it, for all of the copies: the squares
// fill one by one by the bytes brought of all there are to bring, and never move
// back within a run. a copy of an agent that has an older copy on disk is an update,
// which the board never tells these pages of (operator_link.setup_of), so no cover
// goes up for one: it downloads with nothing on screen.
// the bar is never still while the work goes on: while the share cannot be told (no
// size yet, no byte yet), or is still below SETUP_LIGHT_FROM, a wave of light runs
// along the squares, and once all the bytes are brought and the copy is not ready yet
// (the unpacking) the filled squares dip and rise; with reduced motion both run
// slower, never stop. the lines are one-off words, set in the board's mono (CSS
// #setupcover .su-words), and end with no full stop and no "..." (the bar moves, or,
// at ready, the line says it is done). while the copies download it has no close: Escape does nothing, and no press,
// touch or key reaches the board under it, while the app's own Command keys (quit,
// hide, the menu) still reach the app. each reading is settled by what the board says now, whatever this page saw
// before: a run the board reports ready takes the cover down on any page, after the
// full bar and the ready line, a page that never saw that run start included; a
// running run shows; a failed one puts the update's glass box over the same surface,
// saying why in plain words, with Try again (opts.again, POST /setup/again), which
// shows the work until the operator's next run comes, or for SETUP_AGAIN_MS at most;
// a 409, a run going or done already, has the page read the board again
// (opts.refresh) and follow it. it goes at once when the readings stop naming a run
// (an operator that went away). SETUP_MAY_CLOSE is the one switch for whether the
// person may close a failure and use the board, whose agents wait until the download
// works: on, as it is, the box has Close beside Try again, Escape closes it too, and
// that run never covers the board again in this browser, on this page, on the Mac's
// narrow view or on a page opened again (SETUP_CLOSED_KEY), while a new run, asked
// for on any page or started by the operator, covers it as before. the line is read
// out as it changes; with reduced motion nothing glides
const SETUP_MAY_CLOSE = true;
// the failed run the person closed last (setupRun), kept in this browser's
// localStorage for every page of the board, which hear it at once
const SETUP_CLOSED_KEY = "setupclosed";
const SETUP_READY_MS = 1200;     // the full bar and the ready line, shown before the cover goes
const SETUP_AGAIN_MS = 30000;    // trying again with no new run heard: the board's word as it stands then
const SETUP_LIGHT_FROM = 0.1;    // the share from which the fill shows, wide enough for its light to be seen moving
const SETUP_SQUARES = 14;        // the squares of the bar's box, which fill one by one (CSS .su-bar)
const SETUP_TITLE = "The download failed";
const SETUP_TRYING = "Trying again";
const SETUP_WORKING = "Setting up Facilitator";
const SETUP_READY = "Facilitator is ready";
// why a run failed, in the person's words. like the line over the bar, they name
// Facilitator and never the agent whose copy failed
const SETUP_WHY = {
  network: "Part of Facilitator could not be downloaded. Check that the Mac is connected to the internet, then try again.",
  server: "Part of Facilitator could not be downloaded, because the download site did not answer properly. Try again in a few minutes.",
  checksum: "A download for Facilitator did not match its fingerprint, so none of it was kept. Try again.",
  disk: "There is not enough free space on the Mac to set up Facilitator. Free up some space, then try again.",
  other: "Facilitator could not be set up. Try again.",
};

// which run a reading's setup is of: its number and the mark of the operator that
// runs it, since an operator that replaced another numbers its runs from 1 again
function setupRun(setup){ return (setup.by || "") + "/" + setup.run; }

// whether a reading's setup names a run the cover is for, of the shape server.py sends
function setupLive(setup){
  return !!setup && typeof setup === "object" && typeof setup.run === "number" && Array.isArray(setup.items) &&
    setup.items.length > 0 && setup.items.every(i => i && typeof i.agent === "string");
}

// the one line over the bar: that Facilitator is being set up, or, once all the
// copies are there, that it is ready. it names no agent: the person has no use for the
// name of a copy while it downloads, nor when one fails (SETUP_WHY)
function setupLine(setup){
  return setup.state === "ready" ? SETUP_READY : SETUP_WORKING;
}

// how far along the bar stands, 0 to 1: the bytes brought of all there are to
// bring; null while that cannot be told, no size being known or no byte having
// come yet, when the bar only shows that the work goes on
function setupFill(setup){
  if (setup.state === "ready") return 1;
  if (typeof setup.total === "number" && setup.total > 0 && typeof setup.done === "number" && setup.done > 0)
    return Math.max(0, Math.min(1, setup.done / setup.total));
  return null;
}

// why a failed run stopped, in plain words
function setupFailure(setup){
  return SETUP_WHY[setup.why || "other"] || SETUP_WHY.other;
}

// the cover, built once into host. opts.again() asks for a failed run once more
// (the status the board answered, 0 when nothing answered); opts.refresh() reads
// the board again. see(setup, held) is handed each reading's setup and whether
// something else holds the screen (the onboarding, the update, the Mac's phone
// view): held, the cover is not up
function setupView(host, opts){
  const veil = h("div", "qn-veil sp-veil up-veil su-veil");
  veil.id = "setupcover";
  veil.setAttribute("aria-hidden", "true");
  const work = h("div", "up-work su-work");
  work.setAttribute("role", "dialog");
  work.setAttribute("aria-modal", "true");
  work.setAttribute("aria-labelledby", "suline");
  work.tabIndex = -1;   // the focus while the copies download, so no key reaches the board
  const words = h("div", "up-head su-words");
  words.id = "suline";
  words.setAttribute("role", "status");
  words.setAttribute("aria-live", "polite");
  // the bar is a narrow box of squares that fill one by one (CSS .su-bar)
  const bar = h("div", "su-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-labelledby", "suline");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  bar.setAttribute("style", "--n:" + SETUP_SQUARES);
  const squares = [];
  for (let k = 0; k < SETUP_SQUARES; k++){
    const sq = h("i", "");
    sq.setAttribute("style", "--i:" + k);
    squares.push(sq);
    bar.appendChild(sq);
  }
  work.append(words, bar);
  const box = h("div", "qn-glass up-box su-box");
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "sutitle");
  box.setAttribute("aria-describedby", "suwhy");
  box.tabIndex = -1;
  const title = h("div", "up-title", SETUP_TITLE);
  title.id = "sutitle";
  const why = h("p", "up-line");
  why.id = "suwhy";
  const row = h("div", "up-row");
  const close = h("button", "up-later", "Close");
  close.type = "button";
  close.hidden = !SETUP_MAY_CLOSE;
  const again = h("button", "qn-glass up-yes", "Try again");
  again.type = "button";
  row.append(close, again);
  box.append(title, why, row);
  veil.append(box, work);
  host.appendChild(veil);

  // shut, work (the copies downloading, or trying again), told (a failed run, its
  // box) or done (all there: the full bar and the ready line, before the cover goes)
  // run and trying are runs as setupRun names them, "" for none
  let mode = "shut", run = "", best = 0, trying = "", timer = 0, waited = 0, last = null;
  let back = null, guarding = false;
  const putAway = new Set();   // the failed runs the person closed (SETUP_MAY_CLOSE)
  // whether the person closed this failed run, here or on another page of the board
  function closed(r){
    if (putAway.has(r)) return true;
    try { return localStorage.getItem(SETUP_CLOSED_KEY) === r; } catch (_) { return false; }
  }
  // everything beside the cover in host is inert while it shows, so no screen reader
  // or key can press the board under it, and given back exactly as it was after:
  // what was inert already is left alone, and what came in while the cover showed
  // is made inert too. the Mac's phone view, which makes the same siblings inert
  // while it holds the window and keeps what it found (data-phone-inert), is told
  // they were not inert, for the cover gives way to it and leaves them to it
  const benched = new Set();
  const bench1 = (el) => {
    const one = el;
    if (one === veil || one.tagName === "SCRIPT" || one.inert) return;
    one.inert = true;
    benched.add(one);
  };
  const arrivals = typeof MutationObserver === "function"
    ? new MutationObserver(found => { for (const m of found) for (const n of Array.from(m.addedNodes)) if (n.parentNode === host && n.nodeType === 1) bench1(n); })
    : null;
  function bench(on){
    if (on){
      for (const el of Array.from(host.children)) bench1(el);
      if (arrivals) arrivals.observe(host, { childList: true });
      return;
    }
    if (arrivals) arrivals.disconnect();
    for (const el of benched){
      if (el.hasAttribute("data-phone-inert")) el.dataset.phoneInert = "0";
      else el.inert = false;
    }
    benched.clear();
  }
  function show(){
    if (veil.classList.contains("open")) return;
    back = document.activeElement;
    veil.classList.add("open");
    veil.setAttribute("aria-hidden", "false");
    bench(true);
  }
  // where the focus belongs: Try again on the failure, else the work
  function home(){ return mode === "told" ? again : work; }
  function hold(on){
    guarding = true;
    try { on.focus({ preventScroll: true }); } finally { guarding = false; }
  }
  function shut(){
    mode = "shut";
    clearTimeout(timer);
    clearTimeout(waited);
    trying = "";
    veil.classList.remove("open", "frost", "full");
    veil.setAttribute("aria-hidden", "true");
    bench(false);
    const to = back;
    back = null;
    if (to && to.isConnected && typeof (to).focus === "function") (to).focus({ preventScroll: true });
  }
  // the bar at this share: the squares fill one by one, a square part by part. for null
  // (a share that cannot be told) a wave runs along the squares with no value, as a
  // progress bar of no known value is read (CSS .busy); at the whole share, while the
  // run is not ready, the squares dip and rise (the unpacking, CSS .unpack), so the
  // bar is never still while the work goes on
  function fillTo(part, unpacking = false){
    bar.classList.remove("busy", "unpack");
    if (part === null){
      bar.classList.add("busy");
      bar.removeAttribute("aria-valuenow");
      squares.forEach(sq => { sq.style.opacity = "0"; });
      return;
    }
    if (unpacking) bar.classList.add("unpack");
    squares.forEach((sq, k) => { sq.style.opacity = String(Math.round(Math.max(0, Math.min(1, part * SETUP_SQUARES - k)) * 1000) / 1000); });
    bar.setAttribute("aria-valuenow", String(Math.round(part * 100)));
  }
  function say(line){
    if (words.textContent !== line) words.textContent = line;
  }
  // the work, the line and the bar from the reading
  function working(setup, line){
    const was = mode;
    mode = "work";
    clearTimeout(timer);
    show();
    veil.classList.add("frost");
    veil.classList.remove("full");
    say(line);
    const share = setup ? setupFill(setup) : null;
    if (share !== null) best = Math.max(best, share);
    fillTo(share === null || best < SETUP_LIGHT_FROM ? null : best, best >= 1 && !!setup && setup.state !== "ready");
    if (was !== "work" || !veil.contains(document.activeElement)) hold(work);
  }
  function tell(setup){
    const was = mode;
    mode = "told";
    clearTimeout(timer);
    clearTimeout(waited);
    trying = "";
    why.textContent = setupFailure(setup);
    show();
    veil.classList.remove("frost");
    if (was !== "told" || !veil.contains(document.activeElement)) hold(again);
  }
  // the bar reads full at once, with no glide still on its way
  function finish(setup){
    clearTimeout(waited);
    trying = "";
    working(setup, setupLine(setup));
    mode = "done";
    best = 1;
    veil.classList.add("full");
    fillTo(1);
    timer = setTimeout(shut, SETUP_READY_MS);
  }
  // one reading, settled by what it says now
  function settle(setup){
    last = setup;
    if (setup.state === "ready"){
      // a cover up for this run or any other goes; none goes up for a run already over
      if (mode === "work" || mode === "told") finish(setup);
      return;
    }
    if (setupRun(setup) !== run){ run = setupRun(setup); best = 0; }
    if (setup.state === "failed"){
      if (closed(run)){
        if (mode !== "shut") shut();
        return;
      }
      // the person's ask to try again is still on its way to the operator
      if (setup.again || trying === run){
        working(null, SETUP_TRYING);
        return;
      }
      tell(setup);
      return;
    }
    trying = "";
    clearTimeout(waited);
    working(setup, setupLine(setup));
  }
  again.addEventListener("click", async () => {
    if (mode !== "told" || !last) return;
    const from = setupRun(last);
    trying = from;
    best = 0;
    working(null, SETUP_TRYING);
    clearTimeout(waited);
    // no new run heard by then: the board's word as it stands then
    waited = setTimeout(() => {
      if (trying !== from) return;
      trying = "";
      if (mode !== "shut" && last) settle(last);
    }, SETUP_AGAIN_MS);
    const status = await opts.again();
    if (trying !== from || mode !== "work") return;     // a reading settled it meanwhile
    if (status === 200) return;                         // the operator's next run comes in a reading
    // a run is going or done already: the board is read again and followed
    if (status === 409){ opts.refresh(); return; }
    trying = "";
    clearTimeout(waited);
    settle(last);
  });
  function closeIt(){
    if (!SETUP_MAY_CLOSE || mode !== "told") return;
    putAway.add(run);
    try { localStorage.setItem(SETUP_CLOSED_KEY, run); } catch (_) {}
    shut();
  }
  close.addEventListener("click", closeIt);
  // the same run closed on another page of the board: this one's failure goes too
  addEventListener("storage", e => {
    if (e.key !== SETUP_CLOSED_KEY || mode !== "told" || e.newValue !== run) return;
    putAway.add(run);
    shut();
  });
  // nothing reaches the board under it: a press, a touch or a wheel goes no
  // further than the veil, and a press off the cover's buttons leaves the focus
  // where it belongs. a key is the cover's own: Tab stays on its buttons, and
  // Escape closes it only where the switch lets it
  const onButton = (e) => !!(e.target)?.closest?.("button");
  veil.addEventListener("mousedown", e => {
    e.stopPropagation();
    if (!onButton(e)){ e.preventDefault(); hold(home()); }
  });
  veil.addEventListener("click", e => {
    e.stopPropagation();
    if (!onButton(e) && !veil.contains(document.activeElement)) hold(home());
  });
  for (const type of ["pointerdown", "touchstart", "touchend", "wheel"])
    veil.addEventListener(type, e => e.stopPropagation(), { passive: true });
  veil.addEventListener("touchmove", e => { e.stopPropagation(); e.preventDefault(); }, { passive: false });
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Tab"){
      e.preventDefault();
      const stops = mode === "told" ? [close, again].filter(b => !b.hidden) : [];
      if (stops.length) hold(stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]);
      else hold(home());
      return;
    }
    if (e.key === "Escape" && !imeKey(e)){
      e.preventDefault();
      closeIt();
    }
  });
  // and a key pressed with the focus somewhere else never reaches the board: the
  // focus is brought back, and the key goes no further, but a Command key keeps
  // its default, so the app's own quit, hide and menu still work
  addEventListener("keydown", e => {
    if (mode === "shut" || veil.contains(e.target)) return;
    e.stopPropagation();
    if (!e.metaKey) e.preventDefault();
    hold(home());
  }, true);
  // and focus cannot wander onto the board behind it
  document.addEventListener("focusin", e => {
    if (mode === "shut" || guarding || veil.contains(e.target)) return;
    hold(home());
  });
  return {
    see(setup, held){
      if (held){
        if (mode !== "shut") shut();
        return;
      }
      if (!setupLive(setup)){
        if (mode !== "shut" && mode !== "done") shut();
        return;
      }
      if (mode === "done" && setup.state === "ready"){
        last = setup;
        return;
      }
      settle(setup);
    },
    mode: () => mode,
    isOpen: () => mode !== "shut",
    root: veil,
  };
}

// ---- the move into the Mac app ------------------------------------------------------
// while a Chrome-version board moves into the Mac app (server.py, the move into the Mac app;
// app_download.py is the job), its readings carry appMove, and the Mac board page covers the
// board with this, over everything the board draws and, as the setup cover, one calm surface of
// the board's paper: in its middle the block that says this is a big update (the person's own
// words), under it one line naming the step, which changes as the next one starts, and one bar
// under that, for the whole move, that never goes back within a run. it has no close while the
// move runs: Escape does nothing, and no press, touch or key reaches the board under it, while
// the app's own Command keys still reach the app. once the app is opened the line says the cards
// and settings are moving in, and the page asks the port itself (opts.ask, GET /app-move) every
// APP_MOVE_ASK_MS, since the board it reads is about to be stopped for the app's: nothing
// answering for APP_MOVE_QUIET_MS says it is taking a while; the app's board, which turns this
// window away (401), ends the cover on its last message, with no buttons and nothing that takes
// it down, which a reload leaves for the board's own page (appMoveNext is the rule). a failure
// says why in plain words in the update's glass box, with Try again (opts.again, POST
// /app-move/again) and Close, or Close alone when the app has a board of its own (nothing a
// second try can change): Close and Escape put that run away, the board usable under it, on
// every page of the board in that browser (APP_MOVE_CLOSED_KEY), and a new run covers the board
// again. the words are the approved ones, used exactly. the step lines are said
// while the work goes on, so they end with no full stop
const APP_MOVE_TITLE = "Facilitator is now a Mac app!";
const APP_MOVE_LEAD = "This is the biggest update yet and it brings:";
const APP_MOVE_POINTS = [
  "Natively run agents: you no longer need to manually run Claude or codex on the terminal!",
  "Reminders and follow-ups: ask an agent to remind you at a set time, or to start something once another card's work is done, and the board makes it happen.",
  "Automatic handoffs: when an agent's conversation fills up, it writes a handoff doc and a fresh agent carries on right where it left off.",
];
// the line over the bar, by the stage the job is at
const APP_MOVE_LINES = {
  downloading: "Downloading the Facilitator app",
  checking: "Checking the app's signature",
  installing: "Putting Facilitator in your Applications folder",
  opening: "Opening Facilitator",
};
const APP_MOVE_MOVING = "Moving your cards and settings into the app";
const APP_MOVE_SLOW = "This is taking a while. If Facilitator did not open, open it from your Applications folder.";
const APP_MOVE_FINAL_TITLE = "Your board is in the Facilitator app";
const APP_MOVE_FINAL_LINE = "Open Facilitator from your Applications folder from now on. This window no longer shows the board, so you can close it.";
const APP_MOVE_FAILED = "Moving into the app failed";
// why a move stopped, in the person's words (facilitator's APP_MOVE_WHY says the same in Terminal)
const APP_MOVE_WHY = {
  network: "The Facilitator app could not be downloaded. Check that the Mac is connected to the internet, then try again.",
  server: "The Facilitator app could not be downloaded, because the download site did not answer properly. Try again in a few minutes.",
  checksum: "The download of the Facilitator app did not match its fingerprint, so none of it was kept. Try again.",
  disk: "There is not enough free space on the Mac for the Facilitator app. Free up some space, then try again.",
  signature: "The downloaded app is not signed by Facilitator's developer, so none of it was kept. Try again.",
  install: "The Facilitator app could not be put in your Applications folder. Try again.",
  "other-app": "Your Applications folder already holds a different app named Facilitator, so nothing was installed. Move it to the Trash, then try again.",
  "holds-board": "The Facilitator app on this Mac already has a board of its own, so this board was not moved into it.",
  open: "Facilitator is in your Applications folder but did not open. Try again.",
  closed: "Facilitator closed before it moved your board in. Try again to open it.",
  move: "Facilitator could not move your board in. Its window says why and has its own Try again.",
  other: "The Facilitator app could not be set up. Try again.",
};
const APP_MOVE_ASK_MS = 1000;      // the port asked this often once the app is opened
const APP_MOVE_QUIET_MS = 90000;   // nothing answering for this long after the app opened: it is taking a while
const APP_MOVE_AGAIN_MS = 30000;   // trying again with no new run heard: the board's word as it stands then
// the failed run the person closed last, kept in this browser's localStorage for every page of the board
const APP_MOVE_CLOSED_KEY = "appmoveclosed";
// how far along the bar each stage stands; the download fills the first 80%, so a finished download
// does not read as a finished move
const APP_MOVE_FILL = { checking: .84, installing: .9, opening: .95 };

// the block's words as one text: its lead, then each point after a dash
function appMoveBlock(){ return [APP_MOVE_LEAD, ...APP_MOVE_POINTS.map(point => "- " + point)].join("\n"); }

// whether a reading's appMove names a move the cover is for, of the shape server.py sends
function appMoveLive(move){
  return !!move && typeof move === "object" && typeof move.run === "number" && typeof move.state === "string";
}

// the one line over the bar: the app moving the cards in once it is opened, else the stage
function appMoveLine(move){
  if (move.state === "opened" || move.state === "moved") return APP_MOVE_MOVING;
  return (move.stage && APP_MOVE_LINES[move.stage]) || APP_MOVE_LINES.downloading;
}

// how far along the bar stands, 0 to 1
function appMoveFill(move){
  if (move.state === "moved") return 1;
  if (move.state === "opened") return .97;
  if (move.stage === "downloading" || !move.stage)
    return typeof move.total === "number" && move.total > 0 && typeof move.done === "number"
      ? Math.max(0, Math.min(1, move.done / move.total)) * .8 : 0;
  return APP_MOVE_FILL[move.stage] || 0;
}

// what the cover does with one answer of the board's port to GET /app-move. seen is the move as the
// page last knew it, answer is null when nothing answered, quietMs how long nothing has. the answer
// is one of: {do: "line", line, reading?} (the line to show, and the fresh reading when the board gave
// one), {do: "fail", reading}, {do: "final"} (the app's board turned this window away, or the board
// answers and names no move, once the app was opened), {do: "shut"} or {do: "hold"} (the board is
// down for a moment, as it restarts onto the new code: what shows stays)
function appMoveNext(seen, answer, quietMs){
  const opened = !!seen && (seen.state === "opened" || seen.state === "moved");
  if (answer && answer.status === 401) return opened ? { do: "final" } : { do: "shut" };
  if (answer && answer.status === 200 && answer.body && typeof answer.body === "object"){
    const body = answer.body;
    if (typeof body.state !== "string") return opened ? { do: "final" } : { do: "shut" };
    const reading = { run: body.run, state: body.state, stage: body.stage ?? null, done: body.done ?? null,
                      total: body.total ?? null, why: body.why ?? null };
    return reading.state === "failed" ? { do: "fail", reading } : { do: "line", line: appMoveLine(reading), reading };
  }
  if (opened) return { do: "line", line: quietMs >= APP_MOVE_QUIET_MS ? APP_MOVE_SLOW : APP_MOVE_MOVING };
  return { do: "hold" };
}

// the cover, built once into host. opts.ask() answers GET /app-move ({status, body}, null when nothing
// answered), opts.again() asks for a failed move once more (the status the board answered, 0 when
// nothing did), opts.refresh() reads the board again. see(appMove, held) is handed each reading's
// appMove and whether something else holds the screen (the onboarding): held, the cover is not up,
// but for its last message. the Mac's narrow view does not hold it: the cover stands over that view
function appMoveView(host, opts){
  const veil = h("div", "qn-veil sp-veil up-veil su-veil am-veil");
  veil.id = "appmovecover";
  veil.setAttribute("aria-hidden", "true");
  const work = h("div", "up-work su-work am-work");
  work.setAttribute("role", "dialog");
  work.setAttribute("aria-modal", "true");
  work.setAttribute("aria-labelledby", "amtitle");
  work.tabIndex = -1;   // the focus while the move runs, so no key reaches the board
  const block = h("div", "am-block");
  const title = h("div", "am-title", APP_MOVE_TITLE);
  title.id = "amtitle";
  const lead = h("p", "am-lead", APP_MOVE_LEAD);
  const list = h("ul", "am-list");
  for (const point of APP_MOVE_POINTS) list.append(h("li", null, point));
  block.append(title, lead, list);
  const words = h("div", "up-head su-words");
  words.id = "amline";
  words.setAttribute("role", "status");
  words.setAttribute("aria-live", "polite");
  const bar = h("div", "up-bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-labelledby", "amline");
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", "100");
  const fill = h("div", "up-fill");
  bar.appendChild(fill);
  work.append(block, words, bar);
  const box = h("div", "qn-glass up-box su-box");
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "amboxtitle");
  box.setAttribute("aria-describedby", "amwhy");
  box.tabIndex = -1;
  const boxTitle = h("div", "up-title", APP_MOVE_FAILED);
  boxTitle.id = "amboxtitle";
  const why = h("p", "up-line");
  why.id = "amwhy";
  const row = h("div", "up-row");
  const close = h("button", "up-later", "Close");
  close.type = "button";
  const again = h("button", "qn-glass up-yes", "Try again");
  again.type = "button";
  row.append(close, again);
  box.append(boxTitle, why, row);
  veil.append(work, box);
  host.appendChild(veil);

  // shut, work (the move running, or trying again), told (a failure, its box) or final (the last
  // message). run and trying are the run's number as text, "" for none; seen is the move as last known
  let mode = "shut", run = "", best = 0, trying = "", timer = 0, waited = 0, turn = 0, looking = false;
  let seen = null, heard = 0;
  let back = null, guarding = false;
  const putAway = new Set();   // the failed runs the person closed
  // whether the person closed this failed run, here or on another page of the board
  function closed(r){
    if (putAway.has(r)) return true;
    try { return localStorage.getItem(APP_MOVE_CLOSED_KEY) === r; } catch (_) { return false; }
  }
  // everything beside the cover in host is inert while it shows, and given back exactly as it was
  // after, as the setup cover does it: what was inert already is left alone, what came in while it
  // showed is made inert too, and the Mac's phone view's own inert is told it was not
  const benched = new Set();
  const bench1 = (el) => {
    const one = el;
    if (one === veil || one.tagName === "SCRIPT" || one.inert) return;
    one.inert = true;
    benched.add(one);
  };
  const arrivals = typeof MutationObserver === "function"
    ? new MutationObserver(found => { for (const m of found) for (const n of Array.from(m.addedNodes)) if (n.parentNode === host && n.nodeType === 1) bench1(n); })
    : null;
  function bench(on){
    if (on){
      for (const el of Array.from(host.children)) bench1(el);
      if (arrivals) arrivals.observe(host, { childList: true });
      return;
    }
    if (arrivals) arrivals.disconnect();
    for (const el of benched){
      if (el.hasAttribute("data-phone-inert")) el.dataset.phoneInert = "0";
      else el.inert = false;
    }
    benched.clear();
  }
  function show(){
    if (veil.classList.contains("open")) return;
    back = document.activeElement;
    veil.classList.add("open");
    veil.setAttribute("aria-hidden", "false");
    bench(true);
  }
  // where the focus belongs: Try again, or Close, on a failure, the box on the last message, else the work
  function home(){
    if (mode === "told") return again.hidden ? close : again;
    return mode === "final" ? box : work;
  }
  function hold(on){
    guarding = true;
    try { on.focus({ preventScroll: true }); } finally { guarding = false; }
  }
  function stopWatching(){
    looking = false;
    turn++;
    clearTimeout(timer);
  }
  function shut(){
    mode = "shut";
    stopWatching();
    clearTimeout(waited);
    trying = "";
    veil.classList.remove("open", "frost", "full");
    veil.setAttribute("aria-hidden", "true");
    bench(false);
    const to = back;
    back = null;
    if (to && to.isConnected && typeof (to).focus === "function") (to).focus({ preventScroll: true });
  }
  function fillTo(part){
    fill.style.transform = "scaleX(" + part + ")";
    bar.setAttribute("aria-valuenow", String(Math.round(part * 100)));
  }
  function say(line){
    if (words.textContent !== line) words.textContent = line;
  }
  // the work, the line and the bar from the reading
  function working(move, line){
    const was = mode;
    mode = "work";
    show();
    veil.classList.add("frost");
    say(line);
    if (move) best = Math.max(best, appMoveFill(move));
    fillTo(best);
    if (was !== "work" || !veil.contains(document.activeElement)) hold(work);
  }
  function tell(move){
    const was = mode;
    mode = "told";
    stopWatching();
    clearTimeout(waited);
    trying = "";
    boxTitle.textContent = APP_MOVE_FAILED;
    why.textContent = APP_MOVE_WHY[move.why || "other"] || APP_MOVE_WHY.other;
    row.hidden = false;
    close.hidden = false;
    again.hidden = move.why === "holds-board";
    show();
    veil.classList.remove("frost");
    if (was !== "told" || !veil.contains(document.activeElement)) hold(home());
  }
  // the last message: the board is in the app. nothing takes it down
  function finish(){
    mode = "final";
    stopWatching();
    clearTimeout(waited);
    trying = "";
    boxTitle.textContent = APP_MOVE_FINAL_TITLE;
    why.textContent = APP_MOVE_FINAL_LINE;
    row.hidden = true;
    show();
    veil.classList.remove("frost");
    hold(box);
  }
  // once the app is opened the page asks the port itself every APP_MOVE_ASK_MS
  function watch(){
    looking = true;
    heard = Date.now();
    const mine = ++turn;
    clearTimeout(timer);
    timer = setTimeout(() => tick(mine), APP_MOVE_ASK_MS);
  }
  async function tick(mine){
    if (mode !== "work" || mine !== turn || !looking) return;
    const answer = await opts.ask();
    if (mode !== "work" || mine !== turn) return;
    if (answer && (answer.status === 200 || answer.status === 401)) heard = Date.now();
    const step = appMoveNext(seen, answer, Date.now() - heard);
    if (step.do === "shut"){ shut(); return; }
    if (step.do === "final"){ finish(); return; }
    if (step.do === "fail"){ settle(step.reading); return; }
    if (step.do === "line"){
      if (step.reading) settle(step.reading);
      else say(step.line);
    }
    if (mode === "work" && mine === turn) timer = setTimeout(() => tick(mine), APP_MOVE_ASK_MS);
  }
  // one reading, settled by what it says now
  function settle(move){
    if (mode === "final") return;
    seen = move;
    const key = String(move.run);
    if (key !== run){ run = key; best = 0; trying = ""; }
    if (move.state === "failed"){
      if (closed(key)){
        if (mode !== "shut") shut();
        return;
      }
      // the person's ask to try again is still on its way to the job
      if (trying === key){
        working(null, APP_MOVE_LINES.downloading);
        return;
      }
      tell(move);
      return;
    }
    trying = "";
    clearTimeout(waited);
    working(move, appMoveLine(move));
    if ((move.state === "opened" || move.state === "moved") && !looking) watch();
  }
  again.addEventListener("click", async () => {
    if (mode !== "told" || !seen) return;
    const from = run, last = seen;
    trying = from;
    best = 0;
    working(null, APP_MOVE_LINES.downloading);
    clearTimeout(waited);
    // no new run heard by then: the board's word as it stands then
    waited = setTimeout(() => {
      if (trying !== from) return;
      trying = "";
      if (mode !== "shut" && mode !== "final") settle(last);
    }, APP_MOVE_AGAIN_MS);
    const status = await opts.again();
    if (trying !== from || mode !== "work") return;     // a reading settled it meanwhile
    if (status === 200) return;                         // the job's next run comes in a reading
    // a move is running or done already: the board is read again and followed
    if (status === 409){ opts.refresh(); return; }
    trying = "";
    clearTimeout(waited);
    settle(last);
  });
  function closeIt(){
    if (mode !== "told") return;
    putAway.add(run);
    try { localStorage.setItem(APP_MOVE_CLOSED_KEY, run); } catch (_) {}
    shut();
  }
  close.addEventListener("click", closeIt);
  // the same run closed on another page of the board: this one's failure goes too
  addEventListener("storage", e => {
    if (e.key !== APP_MOVE_CLOSED_KEY || mode !== "told" || e.newValue !== run) return;
    putAway.add(run);
    shut();
  });
  // nothing reaches the board under it: a press, a touch or a wheel goes no further than the veil, and a
  // press off the cover's buttons leaves the focus where it belongs. a key is the cover's own: Tab stays
  // on its buttons, and Escape closes a failure and does nothing else
  const onButton = (e) => !!(e.target)?.closest?.("button");
  veil.addEventListener("mousedown", e => {
    e.stopPropagation();
    if (!onButton(e)){ e.preventDefault(); hold(home()); }
  });
  veil.addEventListener("click", e => {
    e.stopPropagation();
    if (!onButton(e) && !veil.contains(document.activeElement)) hold(home());
  });
  for (const type of ["pointerdown", "touchstart", "touchend", "wheel"])
    veil.addEventListener(type, e => e.stopPropagation(), { passive: true });
  veil.addEventListener("touchmove", e => { e.stopPropagation(); e.preventDefault(); }, { passive: false });
  veil.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Tab"){
      e.preventDefault();
      const stops = mode === "told" ? [close, again].filter(b => !b.hidden) : [];
      if (stops.length) hold(stops[(stops.indexOf(document.activeElement) + (e.shiftKey ? stops.length - 1 : 1)) % stops.length]);
      else hold(home());
      return;
    }
    if (e.key === "Escape" && !imeKey(e)){
      e.preventDefault();
      closeIt();
    }
  });
  // and a key pressed with the focus somewhere else never reaches the board: the focus is brought back,
  // and the key goes no further, but a Command key keeps its default, so the app's own quit, hide and
  // menu still work
  addEventListener("keydown", e => {
    if (mode === "shut" || veil.contains(e.target)) return;
    e.stopPropagation();
    if (!e.metaKey) e.preventDefault();
    hold(home());
  }, true);
  // and focus cannot wander onto the board behind it
  document.addEventListener("focusin", e => {
    if (mode === "shut" || guarding || veil.contains(e.target)) return;
    hold(home());
  });
  return {
    see(move, held){
      // the last message stays: nothing takes it down
      if (mode === "final") return;
      if (held){
        if (mode !== "shut") shut();
        return;
      }
      if (!appMoveLive(move)){
        // the app is moving the cards in and a reading names no move: the page's own watch decides
        if (mode === "work" && seen && (seen.state === "opened" || seen.state === "moved")) return;
        if (mode !== "shut") shut();
        return;
      }
      settle(move);
    },
    mode: () => mode,
    isOpen: () => mode !== "shut",
    // whether the cover asks the port itself (the app opened) or shows its last message: the app's board
    // turning this window away is then the move's end, which the cover says, not the page's to answer
    asksPort: () => mode === "final" || (mode === "work" && looking),
    root: veil,
  };
}

// ---- the board restarting, and the page's own new code ------------------------------
// THE BOARD RESTARTING, AND THE PAGE'S OWN CODE CHANGING, one way on the phone
// (m.html), in the Mac's narrow view (the phone page again) and on the Mac's board
// (index.html): each page makes its cover once (restartCover) and hands it what
// its readings say.
//
// While the board is away, a white screen over the whole page, or the whole window
// on the Mac, buttons and all (#restarting, card-tokens.css), so a page that has
// stopped working is seen to be waiting and not broken. It says only what the page
// knows. It comes up after AWAY_READS readings in a row have not been answered and
// AWAY_MS have passed since the first of them (a restart is over before then), never
// on one alone, and says "Your board isn't answering" with "Trying again"
// under it (AWAY_WORDS): a board that is restarting, a phone on a poor road and a
// Mac that is asleep all look the same to the page, and nothing tells a page before
// a restart. The one thing it can tell is that its own device has no connection
// (navigator.onLine is false) and reaches the board over the network, as the phone does:
// then it says "Your phone is offline" with "Waiting for a connection" under it, and
// goes back to the board's words when the connection is back, while the board still
// does not answer. A page on the Mac's own address (127.0.0.1, localhost) reaches the
// board with no network, so it never says so: the Mac having no Wi-Fi is no word on the board.
// It says "Your board is restarting" with "Back in a moment" under it
// (RESTART_WORDS) only when an answered reading names another run of the board
// (epoch) than the last one did: the board has restarted, quicker than those
// readings. It goes when a reading is answered, and
// once up it stays at least COVER_MIN_MS, so it is never a flicker. A refusal is
// the board answering, and each page hands it on as an answer. Once it has fully faded
// in, and until it starts to fade out, the cover holds the page (coverHold): it takes every
// touch and nothing the person does reaches the page behind it. It takes no focus, so a
// reply box that has the caret keeps it, and on the phone the keyboard stays up. While it
// fades in the page behind it works as it always did.
//
// Every reading also names the files its page is made of by a mark (server.py:
// page on the phone's, _phone_code_mark; code on the board's, _board_code_mark),
// which moves when a merge changes them with no restart. The first mark heard is
// the one the page loaded with. When another comes, the page reloads onto the new
// files, which the board sends with no-store, as reopening it would: once no box
// holds the caret (typing), no input method is composing, no reply box listens
// (listens: the words in a box are kept as they are typed, draftSave; a hold that
// talks into a box puts no caret in it, and the words it heard land when it ends),
// nothing else the page names holds it (held) and the page is on screen (a hidden
// window draws nothing, so a page reloaded there would build out of sight and show
// its startup screen for a blink: it reloads once when it is shown, for the newest
// mark), with "Facilitator was updated." and "Reloading" on the cover for
// RELOAD_SAY_MS first. The mark it reloads for
// is kept for the tab under the page's own key (kept), and a page told that mark
// again does not reload for it a second time, so a page that still comes up on the
// old files cannot reload over and over.
//
// The words stand as the server-down screen's do (m-sw.js DOWN_PAGE): two lines on
// one left edge, a line drawing in the down face's own style (COVER_ICONS) hanging
// to the left of the first and the card's working spinner (makeCardSpinner) to the
// left of the second, directly under it. The spinner turns on its own frames and
// step (SPIN_FRAMES, SPIN_STEP_MS) from when the cover comes up until it has faded,
// COVER_FADE_MS after it goes; it stands on no card, so the cards' own ticker does
// not turn it. Every one of these words, the update's too, is set in the board's mono
// (the cover wears .mono, CSS #restarting.mono). The cover wears .on while it is up and .said while its words stand,
// from when it comes up until it has faded, and the sheet moves both.
//
// The phone's reload fetches the new page first (pageReload, m-sw.js) and reloads only
// when it has it, so the reload is answered at once and the cover's words stand until the
// new page's globe is there. When the board does not give the page, reload answers false
// and the cover says "Your board isn't answering" with "Trying again", asking again every
// RELOAD_RETRY_MS, and the page does not reload into a wait. A reload that answers nothing
// (the Mac's) is a reload that has been made.
//
// One screen at a time: while a screen of the page's own stands for the restart
// (back: on the Mac, the update's progress and how it ended), the cover does not
// come up, one that is up goes at once, with no wait for its second, and the page
// does not reload itself, since that screen reloads the page when it is done.
const AWAY_READS = 2;
// how long the board must have gone without answering, from the first reading it did not answer, before
// the cover or the board's red line says it isn't answering. A planned restart takes up to about 4.4 s
// (the old board's wait on answers it is still sending, 3.2 s at most, then its exit, the new board's
// start and its first answer), so a board that is back by then is never reported; one that is really down
// is, a few seconds later
const AWAY_MS = 5000;
const COVER_MIN_MS = 1000;
const COVER_FADE_MS = 300;
const RELOAD_SAY_MS = 1000;
const RELOAD_RETRY_MS = 3000;
// the cover's words end with no "...": its spinner turns beside the second line for as long as
// the cover stands, and a line that has motion beside it needs no dots to say it goes on
const AWAY_WORDS = ["Your board isn't answering", "Trying again"];
const OFFLINE_WORDS = ["Your phone is offline", "Waiting for a connection"];
// the addresses a page reaches the board on with no network at all
const LOOPBACK_HOST = /^(localhost|127\.[\d.]+|\[::1\])$/;
const RESTART_WORDS = ["Your board is restarting", "Back in a moment"];
const UPDATED_WORDS = ["Facilitator was updated.", "Reloading"];
// the two line drawings, each on a 24 grid with a 2 stroke, round caps and joins,
// in the words' ink, as the down screen's face is (DOWN_ICON): for the restart
// Lucide's rotate-cw (ISC license), its geometry unchanged, and for the update a
// smiling face with stars for eyes, drawn for Facilitator in the down face's style.
// Both are the cover mock's, as chosen there
const COVER_ICONS = {
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /></svg>',
  updated: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10" /><path d="M8 14.6c1 1.3 2.4 2 4 2s3-.7 4-2" />' +
    '<path d="M8.30 6.70 9.03 8.59 11.06 8.70 9.49 9.99 10.00 11.95 8.30 10.85 6.60 11.95 7.11 9.99 5.54 8.70 7.57 8.59Z" fill="currentColor" stroke-width="1" />' +
    '<path d="M15.70 6.70 16.43 8.59 18.46 8.70 16.89 9.99 17.40 11.95 15.70 10.85 14.00 11.95 14.51 9.99 12.94 8.70 14.97 8.59Z" fill="currentColor" stroke-width="1" /></svg>',
};
// the cover, built once into root, the page's body. o: kept, the tab's key for the
// mark the page last reloaded for; typing() and held(), what holds a reload back
// on this page, besides a window that is not on screen (a hidden page reloads when
// it is shown, once); back(), whether another screen of the page's own stands for the
// restart now; leaving(), what the page does just before it reloads; and reload()
function restartCover(o){
  const cover = h("div");
  cover.id = "restarting";
  cover.setAttribute("role", "status");
  cover.setAttribute("aria-live", "polite");
  const say = h("div", "say");
  cover.appendChild(say);
  o.root.appendChild(cover);
  const spin = makeCardSpinner();
  // whether the device has no connection: false is the one answer the browser can be trusted
  // with, and it means nothing to a page that reaches the board on the Mac's own address
  const offline = () => typeof navigator !== "undefined" && navigator.onLine === false &&
    !(typeof location !== "undefined" && LOOPBACK_HOST.test(location.hostname));
  // the readings in a row the board did not answer, and when the first of them failed (null once one is answered)
  let awayReads = 0, awayAt = null, run = null;
  const longAway = () => awayAt !== null && Date.now() - awayAt >= AWAY_MS;
  let shown = null, at = 0, timer = null, turn = null, faded = null;
  let mark = null, wanted = null, reloading = false, composing = false, listening = false;
  // whether the page is held (coverHold) by this cover, and what takes back the wait for its fade in
  let holding = false, unwait = null;
  // the two lines, the drawing beside the first and the spinner beside the second
  function write(words){
    const icon = h("span", "ic");
    icon.innerHTML = words === UPDATED_WORDS ? COVER_ICONS.updated : COVER_ICONS.restart;
    const first = h("p", null, words[0]), second = h("p", null, words[1]);
    first.prepend(icon);
    second.prepend(spin);
    say.replaceChildren(first, second);
    cover.classList.add("mono");
  }
  // the spinner turns from when the cover comes up until it has faded
  function turning(on){
    if (on && turn !== null) return;
    clearInterval(turn); turn = null;
    spin.classList.toggle("on", on);
    if (!on) return;
    const step = () => { spin.dataset.f = SPIN_FRAMES[Math.floor(Date.now() / SPIN_STEP_MS) % SPIN_FRAMES.length]; };
    step();
    turn = setInterval(step, SPIN_STEP_MS);
  }
  function show(words){
    clearTimeout(timer); timer = null;
    clearTimeout(faded); faded = null;
    if (!shown) at = Date.now();
    if (words !== shown) write(words);
    shown = words;
    turning(true);
    cover.classList.add("on", "said");
    if (!holding) engage();
  }
  // the page is held from the end of the white's fade in, read from the cover's own opacity
  // transition, so what is typed or tapped while it fades in still works. only the latest wait
  // counts, and a fade cut short never holds. .held lets the cover take the pointer from then
  function engage(){
    unwait?.();
    unwait = fadeEnd(cover, ["opacity"], () => {
      if (holding || !cover.classList.contains("on")) return;
      holding = true;
      cover.classList.add("held");
      coverHold.on("restart", cover);
    });
  }
  // and let go as the white starts to fade out, before it does
  function release(){
    unwait?.();
    unwait = null;
    if (!holding) return;
    holding = false;
    cover.classList.remove("held");
    coverHold.off("restart");
  }
  function hide(){
    if (!shown || reloading) return;
    clearTimeout(timer); timer = null;
    const left = o.back?.() ? 0 : at + COVER_MIN_MS - Date.now();
    if (left > 0){ timer = setTimeout(hide, left); return; }
    shown = null;
    release();
    cover.classList.remove("on");
    faded = setTimeout(() => { faded = null; turning(false); cover.classList.remove("said"); }, COVER_FADE_MS);
  }
  function reloadNow(){
    if (wanted === null || reloading || composing || listening || document.hidden || o.typing() || o.held?.() || o.back?.()) return;
    reloading = true;
    try { sessionStorage.setItem(o.kept, wanted); } catch (_) {}
    o.leaving?.();
    show(UPDATED_WORDS);
    setTimeout(reloadTry, RELOAD_SAY_MS);
  }
  // the reload itself: when the page could not be had (reload says false), the cover says the
  // board is not answering and the page tries again, for as long as the cover stands
  async function reloadTry(){
    let made = true;
    try { made = await o.reload(); } catch (_) {}
    if (made !== false) return;
    show(offline() ? OFFLINE_WORDS : AWAY_WORDS);
    setTimeout(reloadTry, RELOAD_RETRY_MS);
  }
  // the cover takes the touches that land on it once it holds, so nothing under it is pressed,
  // swiped, scrolled or pulled, and it moves the focus nowhere, so a box that has the caret
  // keeps it. a reload waiting for the typing to end tries again whenever a box
  // lets the caret go or an input method is done
  const hold = (e) => { e.preventDefault(); e.stopPropagation(); };
  for (const type of ["touchstart", "touchmove", "wheel", "mousedown", "click"]) cover.addEventListener(type, hold, { passive: false });
  cover.addEventListener("pointerdown", e => e.stopPropagation());
  // the words follow the connection while the board does not answer: the device has none, or has it
  // again. the cover's own timers are left as they are, so a cover that is going stays going
  const connection = () => {
    const now = offline() ? OFFLINE_WORDS : AWAY_WORDS;
    if ((shown === AWAY_WORDS || shown === OFFLINE_WORDS) && shown !== now){ shown = now; write(now); }
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function"){
    window.addEventListener("online", connection);
    window.addEventListener("offline", connection);
  }
  document.addEventListener("compositionstart", () => { composing = true; }, true);
  document.addEventListener("compositionend", () => { composing = false; setTimeout(reloadNow, 0); }, true);
  document.addEventListener("focusout", () => setTimeout(reloadNow, 0));
  // a window that is not on screen draws nothing, so a page reloaded there would build the
  // board out of sight and show the startup screen for a blink: the reload waits until the
  // window is shown, once, whatever marks came while it was away
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(reloadNow, 0); });
  return {
    // a reading the board did not answer
    away(){
      awayReads++;
      if (awayAt === null) awayAt = Date.now();
      if (awayReads < AWAY_READS || !longAway() || reloading) return;
      if (o.back?.()) hide();
      else show(offline() ? OFFLINE_WORDS : AWAY_WORDS);
    },
    // whether the board has been silent for AWAY_MS: the pages' red line reads it too
    longAway,
    // a reading the board answered, and the run of the board it names
    answered(named){
      awayReads = 0;
      awayAt = null;
      if (typeof named === "string" && named){
        if (run !== null && named !== run && !reloading && !o.back?.()) show(RESTART_WORDS);
        run = named;
      }
      hide();
    },
    // the mark of the page's own files a reading names
    codeSeen(named){
      if (typeof named !== "string" || !named) return;
      if (mark === null){ mark = named; return; }
      if (named === mark || named === wanted) return;
      try { if (sessionStorage.getItem(o.kept) === named) return; } catch (_) {}
      wanted = named;
      reloadNow();
    },
    // a reply box listening (dictation.js) holds the reload back, from its start
    // until the words it heard have landed in the box and the faint ones have
    // gone; then a reload that waited goes ahead
    listens(on){
      listening = on;
      if (!on) setTimeout(reloadNow, 0);
    },
    retry: reloadNow,
    // the page's other screen for the restart may have come up: a cover that is
    // up goes at once
    recheck(){ if (o.back?.()) hide(); },
    reloading: () => reloading,
    waiting: () => wanted !== null,
    listening: () => listening,
    root: cover,
  };
}

// ---- the page held, behind a cover that stands ---------------------------------------
// THE PAGE HELD. A white screen that says the board is away (the restart cover, the phone's
// server-down screen) or that an update runs (the Mac's progress view) is a promise that
// nothing the person does just then counts. So while one stands, and only once it has fully
// faded in, nothing reaches the page behind it: not a key, a paste, a cut or a drop, not a
// press, a click, a touch, a swipe or the wheel, and not a word that an input method or the
// keyboard's own dictation puts into a box. Until it has fully faded in the page works as it
// always did, and the moment a cover starts to fade out the page is free again. What stands in
// the reply box stays as it was, its caret stays where it was, and the phone's keyboard stays
// up under the cover.
//
// There is one hold for the page, made when card-logic.js loads, whose listeners are on the
// window's capture pass: card-logic.js comes before every script of the pages, so these are
// the first listeners any event meets, and nothing the page adds later hears an event the hold
// keeps (a test reads the order). It does nothing unless a cover holds. A cover turns it on for
// itself (on) when it has fully faded in and off (off) as it starts to fade out, so two covers
// may hold at once and the page is free only when neither does. The page tells it once what
// only the page knows (page): the reply box that has the caret, and how to end a listening.
//
// While the hold is on:
//  - a key is stopped and cancelled; with Command it is stopped and keeps its default, as the
//    move into the app's cover does it, so the app's own quit, hide and menus still work;
//  - what puts words in, takes them out or moves them (beforeinput, paste, cut, drop, dragenter,
//    dragover) and every press, move and click of the pointer are cancelled and stopped;
//  - a touch and the wheel are heard on the window by passive listeners only, since one that
//    could cancel a touch on the whole window would make the phone wait on the page before every
//    pan: one that lands outside the covers that hold is stopped there, and one that lands on a
//    cover goes on to the cover, which takes it whole (coverTakes);
//  - the ends of a press (keyup, pointerup, pointercancel, mouseup, touchend, touchcancel) pass,
//    so a press begun before the hold lets go;
//  - an input event the browser itself made (an input method's composition, the iPhone keyboard's
//    dictation, anything the cancels above did not stop) is stopped, and once it is over (after
//    compositionend, while one is composing) the box with the caret is put back to the words and
//    the selection it had, and the page is told the words changed as its own writes tell it, so
//    the draft it keeps and gives the board matches the box. An input event of the page's own
//    goes through, so the last words of a listening that lands under the cover are kept, and
//    what the page types into a box with the browser's own typing (own) is the page's own too;
//  - the focus stays where it is, so a box keeps its caret. A frame with the focus (a magic
//    box's page, the onboarding) hears the keys itself, so the focus is taken out of it onto
//    the cover that holds, and given back after if the cover still has it, and, for a frame of
//    this origin, to the element in it that had it, with its selection. The Mac's narrow view is
//    left alone: its page has a cover and a hold of its own;
//  - a listening that runs is ended as letting go ends it (quiet): what was heard lands, nothing
//    more is heard.
const HOLD_KEYS = ["keydown", "keypress"];
const HOLD_STOPPED = ["beforeinput", "paste", "cut", "drop", "dragenter", "dragover",
  "pointerdown", "pointermove", "mousedown", "mousemove", "click", "dblclick", "auxclick", "contextmenu"];
const HOLD_TOUCHES = ["touchstart", "touchmove", "wheel"];
function makeCoverHold(){
  // who holds the page, and the cover each stands behind
  const holders = new Map();
  let held = false, own = 0, composing = false, owed = false;
  let page = null, kept = null, parked = null;
  const snap = (ta) => ({
    ta, text: String(ta.value), start: ta.selectionStart ?? 0, end: ta.selectionEnd ?? 0, dir: ta.selectionDirection || "none",
  });
  // the box with the caret as the page has it now, once the page has said which one that is
  const caretBox = () => {
    try { return page?.box?.() || null; } catch (_) { return null; }
  };
  // the words and the selection a stray input moved are given back, and the page is told as it is by
  // the editor's own writes (the field's changed), so the draft follows the box
  function putBack(){
    if (!owed || composing) return;
    owed = false;
    const k = kept;
    if (!k) return;
    const ta = k.ta;
    const changed = String(ta.value) !== k.text;
    if (changed) ta.value = k.text;
    try { ta.setSelectionRange(k.start, k.end, k.dir); } catch (_) {}
    if (!changed) return;
    const field = typeof ComposeFormat === "object" && ComposeFormat ? ComposeFormat.fieldOf(ta) : null;
    if (field) field.changed();
    else ta.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function key(e){
    if (!held || own) return;
    e.stopImmediatePropagation();
    if (!e.metaKey) e.preventDefault();
  }
  function stop(e){
    if (!held || own) return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
    const drag = (e).dataTransfer;
    if (drag && e.type === "dragover") drag.dropEffect = "none";
  }
  // a touch or the wheel on a cover that holds goes on to the cover, which takes it whole
  function touch(e){
    if (!held || own) return;
    const at = e.target;
    if (at) for (const cover of holders.values()) if (cover && cover.contains(at)) return;
    e.stopImmediatePropagation();
  }
  function input(e){
    if (!held || own) return;
    if (!e.isTrusted){
      // the page's own change, or the editor's: the box as it stands is the one to keep
      if (kept && !composing && !owed) kept = snap(kept.ta);
      return;
    }
    e.stopImmediatePropagation();
    owed = true;
    if (!composing) setTimeout(putBack, 0);
  }
  function composition(e){
    composing = e.type === "compositionstart";
    if (!composing && held && owed) setTimeout(putBack, 0);
  }
  // a frame with the focus hears keys itself: the focus goes to the cover for as long as it holds
  function park(cover){
    const at = document.activeElement;
    if (!cover || !at || at.tagName !== "IFRAME" || at.id === "phoneview") return;
    let inner = null;
    try {
      const doc = (at).contentDocument;
      const el = doc && doc.activeElement;
      if (el && doc && el !== doc.body) inner = { el, start: el.selectionStart ?? null, end: el.selectionEnd ?? null };
    } catch (_) { inner = null; }
    parked = { frame: at, cover, inner };
    cover.tabIndex = -1;
    cover.focus({ preventScroll: true });
  }
  // the focus goes back to the frame, if the cover still has it, and to its own element with its caret
  function unpark(){
    const p = parked;
    parked = null;
    if (!p) return;
    const had = document.activeElement === p.cover;
    p.cover.removeAttribute("tabindex");
    if (!had || !p.frame.isConnected) return;
    p.frame.focus();
    const inner = p.inner;
    if (!inner || !inner.el.isConnected) return;
    try {
      inner.el.focus();
      if (inner.start !== null && inner.end !== null) (inner.el).setSelectionRange(inner.start, inner.end);
    } catch (_) {}
  }
  if (typeof window !== "undefined" && window && typeof window.addEventListener === "function"){
    for (const type of HOLD_KEYS) window.addEventListener(type, key, true);
    for (const type of HOLD_STOPPED) window.addEventListener(type, stop, { capture: true, passive: false });
    for (const type of HOLD_TOUCHES) window.addEventListener(type, touch, { capture: true, passive: true });
    window.addEventListener("input", input, true);
    window.addEventListener("compositionstart", composition, true);
    window.addEventListener("compositionend", composition, true);
  }
  return {
    page(o){ page = o; },
    on(who, cover){
      holders.set(who, cover);
      if (held) return;
      held = true;
      owed = false;
      // a listening ends first, so the words it lands as it ends are in the box the hold keeps
      try { page?.quiet?.(); } catch (_) {}
      const ta = caretBox();
      kept = ta ? snap(ta) : null;
      park(cover);
    },
    off(who){
      const cover = holders.get(who);
      if (!holders.delete(who)) return;
      if (holders.size){
        // the cover that had the frame's focus goes while another still holds: the focus is given to that one
        if (parked && parked.cover === cover){
          const next = [...holders.values()].find(c => !!c);
          parked.cover.removeAttribute("tabindex");
          if (next){ parked.cover = next; next.tabIndex = -1; next.focus({ preventScroll: true }); }
          else parked = null;
        }
        return;
      }
      if (owed && !composing) putBack();
      held = false;
      owed = false;
      kept = null;
      unpark();
    },
    own(fn){
      // a stray input still waiting to be put back is put back first, so it never takes the page's words with it
      if (owed && !composing) putBack();
      own++;
      try { return fn(); }
      finally {
        own--;
        if (held && !own && kept && !composing && !owed) kept = snap(kept.ta);
      }
    },
    held: () => held,
  };
}
const coverHold = makeCoverHold();
// the page's own change with the browser's typing (compose-format.js types the last words of a
// listening into a box with it), which the hold lets through: a name that other files reach
// without the hold's own (a const is not on the window)
function holdOwn(fn){
  return coverHold.own(fn);
}
// what a holding cover does with the touches and the wheel that land on it: it takes them whole, so
// the browser pans, scrolls and zooms nothing under it. when: whether the cover holds just now
function coverTakes(cover, when = () => true){
  const take = (e) => { if (when()){ e.preventDefault(); e.stopPropagation(); } };
  for (const type of HOLD_TOUCHES) cover.addEventListener(type, take, { passive: false });
}
// calls then once the element's own fade in has run to its end, and returns what takes the wait
// back. the end is read from the element: the CSS transitions it has running on these properties
// (getAnimations), each waited for; with none running (less motion asked for, or it already
// stands) then is called at once. a fade cut short (the transition is cancelled, as when the cover
// is sent away again) never calls it. a page with no getAnimations waits for the transition's own
// end on the element instead. no clock guesses the duration
function fadeEnd(el, props, then){
  let live = true;
  const done = () => { if (live){ live = false; then(); } };
  if (typeof el.getAnimations === "function"){
    const running = el.getAnimations().filter(a => {
      const name = (a).transitionProperty;
      return typeof name === "string" && props.includes(name) && a.playState !== "finished";
    });
    if (!running.length){ done(); return () => { live = false; }; }
    Promise.all(running.map(a => a.finished)).then(done, () => {});
    return () => { live = false; };
  }
  const ended = (e) => {
    if (e.target === el && props.includes((e).propertyName)) done();
  };
  el.addEventListener("transitionend", ended);
  return () => {
    live = false;
    if (typeof el.removeEventListener === "function") el.removeEventListener("transitionend", ended);
  };
}

// ---- the active minutes -----------------------------------------------------------
// The board counts the minutes the person was at a page of it, by device, for the
// daily usage counts (usage_counts.py ActiveMinutes). A page tells it so with
// POST /active?age=N when it is in front and the person's last touch, key,
// scroll gesture or spoken word on it was N whole seconds ago, N from 0 to 120. The
// board takes the device from the door the request came through and the minute from
// its own clock, so the page says nothing else: no body, no card, no word.
//
// In front is the page visible and either focused (document.hasFocus) or, in the
// Mac app, in the app's focused window (the app says so with facilitator-window-focus
// and facilitator-window-blur, which matters while the terminal panel, a view of its
// own, holds the keys). An input is a trusted key press, pointer press, touch start or
// wheel on the page itself; a real click, tap or key in a box's frame, which the board
// sees as the window's user activation and never as a word the frame says (magicView,
// below); a piece of audio speech to text posted while it listens
// (dictation.js); and, in the Mac app, an input in its terminal panel
// (facilitator-app-input). Pointer moves and scroll events are not input: a page
// scrolls itself. While in front with fresh input the page reports at most every 30
// seconds, so every minute of an active stretch gets a report; nothing is posted
// otherwise, a post that fails is not tried again, and the look stops while the page is
// hidden. The Mac's narrow window runs this too, since input inside its frame never
// reaches the board page around it
const ACTIVITY_FRESH = 120;   // seconds old the last input may be for a minute to count
const ACTIVITY_EVERY = 30;    // seconds between two reports
const ACTIVITY_TICK = 5;      // seconds between two looks at whether a report is due
let activityInput = 0;        // when the page last had input, in ms
let activityPosted = 0;       // when it last reported, in ms
let activityApp = null;   // the Mac app's word on its window's focus; null without the app
let activityTimer = null;
let activityOn = false;
// what to report now: the whole seconds since the last input (0 to 120), or null for
// nothing. now, input and posted are times in ms and front says the page is in front
function activityPlan(now, input, posted, front){
  if (!front || !(input > 0)) return null;
  const age = Math.max(0, Math.floor((now - input) / 1000));
  if (age > ACTIVITY_FRESH) return null;
  if (posted > 0 && now - posted < ACTIVITY_EVERY * 1000) return null;
  return age;
}
function activityTouch(){
  activityInput = Date.now();
}
function activityStart(win = window){
  if (activityOn) return;
  activityOn = true;
  const doc = win.document;
  const touch = (e) => { if (e.isTrusted) activityTouch(); };
  for (const type of ["keydown", "pointerdown", "touchstart", "wheel"])
    win.addEventListener(type, touch, { capture: true, passive: true });
  win.addEventListener("facilitator-app-input", activityTouch);
  win.addEventListener("facilitator-window-focus", () => { activityApp = true; });
  win.addEventListener("facilitator-window-blur", () => { activityApp = false; });
  const tick = () => {
    const now = Date.now();
    const age = activityPlan(now, activityInput, activityPosted,
                             doc.visibilityState === "visible" && (doc.hasFocus() || activityApp === true));
    if (age === null) return;
    activityPosted = now;
    try { win.fetch("/active?age=" + age, { method: "POST", credentials: "same-origin" }).catch(() => {}); } catch (_) {}
  };
  const look = () => {
    if (doc.visibilityState === "visible"){
      if (activityTimer === null) activityTimer = win.setInterval(tick, ACTIVITY_TICK * 1000);
    } else if (activityTimer !== null){
      win.clearInterval(activityTimer);
      activityTimer = null;
    }
  };
  doc.addEventListener("visibilitychange", look);
  look();
}
// ---- end of the active minutes ----------------------------------------------------

// ---- the sound a card's finished work asks for ----------------------------------------
// A card the person asked a sound for (POST /sound, server.py "a sound when a card's
// work is done") rings once, when its done note reaches them. The board keeps the last
// ring on the card as rang {level, at} and both pages read it in every reading: a page
// plays the sound when a card's rang.at rises (alertRings), in place of the reply chime
// for that moment. The sounds are the Glass set of the alert sounds mock, its code as
// written there with types added: Gentle is one event, Attention three and Urgent five in
// a burst, each level a little higher, quicker and brighter than the one before, in the
// reply chime's own note (a pure sine tone with a soft rise, an exponential fall and 20
// ms more to silence) through the board's output level. The voice is kept inside one
// object so its plain names (note, build, one) stay out of the pages' own
const alertVoice = (() => {
  // the board's output level, the reply chime's own (CHIME_VOLUME in the board page)
  const BOARD_LEVEL = 0.6;
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // partials: [frequency ratio, level, length ratio]
  const PURE = [[1, 1, 1]];
  const AIRY = [[1, 1, 1], [1.0022, 0.35, 1], [2, 0.05, 0.5]];
  const AIRY_GLINT = [[1, 1, 1], [1.0022, 0.35, 1], [2, 0.1, 0.5]];
  const AIRY_BRIGHT = [[1, 1, 1], [1.0022, 0.35, 1], [2, 0.15, 0.5], [3, 0.03, 0.3]];

  // one note; returns when it is silent
  function note(ctx, dest, when, n){
    const start = when + n.t;
    const attack = n.attack != null ? n.attack : 0.045;
    const len = n.len != null ? n.len : 0.66;
    const peak = n.peak != null ? n.peak : 0.24;
    let end = start;
    for (const [ratio, level, lenRatio] of (n.partials || PURE)){
      const plen = Math.max(attack + 0.05, len * lenRatio);
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.f * ratio, start);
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

  // Notes are semitones above the set's root (72 is C5) plus the level's shift, each
  // with its start in seconds. seq() places a figure at each given time and marks the
  // last one, which rings lastLen times longer so the sound ends softly. Following the
  // medical alarm standard's pattern (IEC 60601-1-8: low priority 1 or 2 pulses, medium
  // 3, high a burst of 3 and 2), Gentle is one event, Attention three, Urgent five in a
  // 3 + 2 burst; urgency also rises by pitch, pace and brightness, and only a little by
  // loudness. Every sound is about 1.2 to 1.6 s, and its notes stay between about 520 Hz
  // and 1.3 kHz.
  const LEVELS = [
    { id: "gentle", name: "Gentle", meaning: "a task finished", db: 0 },
    { id: "attention", name: "Attention", meaning: "it needs you", db: 1.3 },
    { id: "urgent", name: "Urgent", meaning: "something failed or is blocked", db: 2.2 }
  ];
  // db: how much louder than Gentle each level is at a step of 100%
  const one = (steps, gap, at) => steps.map((s, i) => ({ s, t: (at || 0) + i * gap }));
  const seq = (times, fig) => {
    const out = [];
    times.forEach((at, k) => { for (const x of fig(at)) out.push(Object.assign(x, { last: k === times.length - 1 })); });
    return out;
  };
  const GLASS = { id: "glass", name: "Glass", root: 72, shifts: [0, 4, 7],
    levels: {
      gentle: { desc: "C and G swelling in together, shimmering.",
        notes: one([0, 7], 0.08), ring: 1.4, attack: 0.12, peak: 0.0992, partials: AIRY },
      attention: { desc: "E and B, struck three times, a little quicker each time.",
        notes: seq([0, 0.28, 0.48], at => one([0, 7], 0.03, at)), ring: 0.65, lastLen: 1.5, attack: 0.035, peak: 0.0942, partials: AIRY_GLINT },
      urgent: { desc: "G and D, struck five times, speeding up.",
        notes: seq([0, 0.2, 0.36, 0.48, 0.57], at => one([0, 7], 0.015, at)), ring: 0.36, lastLen: 2, attack: 0.015, peak: 0.0966, partials: AIRY_BRIGHT } } };

  // the step scales how much higher and louder Attention and Urgent are than Gentle
  const shiftsOf = (set, step) => set.shifts.map(x => Math.round(x * step / 100));
  function build(set, level, s){
    const lv = set.levels[level], li = LEVELS.findIndex(L => L.id === level);
    const shift = shiftsOf(set, s.step)[li], k = 100 / s.speed;
    return lv.notes.map((n, i) => {
      const m = set.root + shift + s.pitch + n.s;
      const longer = lv.lastOnly ? i === lv.notes.length - 1 : n.last;
      return { m, f: hz(m), t: n.t * k, peak: lv.peak, attack: lv.attack,
        len: lv.ring * s.ring / 100 * (longer ? (lv.lastLen || 1) : 1), partials: lv.partials };
    });
  }
  function gainOf(level, s){
    const L = LEVELS.find(x => x.id === level);
    return s.volume / 100 * Math.pow(10, L.db * (s.step / 100 - 1) / 20);
  }
  function playNotes(ctx, dest, when, notes, gain){
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(dest);
    let end = when;
    for (const n of notes) end = Math.max(end, note(ctx, g, when, n));
    return end - when;
  }
  return { BOARD_LEVEL, GLASS, build, gainOf, playNotes };
})();

// the sliders of the Glass set in the mock: pitch in semitones, speed, ring length, volume
// and the step between levels, in percent. They are the mock's own starting values, kept
// as one constant so the person's exported settings can replace them
const ALERT_TUNE = { pitch: 0, speed: 100, ring: 100, volume: 100, step: 100 };

// the sound of a level, from when on ctx, through the board's output level; its length in
// seconds
function alertSound(ctx, when, level){
  const out = ctx.createGain();
  out.gain.value = alertVoice.BOARD_LEVEL;
  out.connect(ctx.destination);
  return alertVoice.playNotes(ctx, out, when, alertVoice.build(alertVoice.GLASS, level, ALERT_TUNE),
    alertVoice.gainOf(level, ALERT_TUNE));
}

// every reading goes through here, with its cards, the board's clock and what the page has
// seen, {first, at, clock}: the newest rang.at read for each card and the clock at the
// reading before. It is the reply chime's own rule (chimeWatch). A card seen before rang
// when its rang.at rose; a card new to the page rang when its rang.at is later than the
// board's clock at the reading before; the first reading only sets the baseline. The newest
// value is kept, so a reading that arrives late with older numbers changes nothing. Returns
// each ring, {level, at}, and updates seen
function alertRings(boxes, now,
                    seen){
  const rings = [], next = new Map();
  for (const b of boxes || []){
    const at = Number(b.rang && b.rang.at) || 0, was = seen.at.get(b.id);
    if (!seen.first && b.rang && at > (was === undefined ? (seen.clock || Infinity) : was))
      rings.push({ level: b.rang.level, at });
    next.set(b.id, Math.max(at, was || 0));
  }
  seen.at = next;
  seen.clock = Math.max(seen.clock, Number(now) || 0);
  seen.first = false;
  return rings;
}
// the level to play when several rang at once: urgent over attention over gentle, or null
// when none is a level this page knows
function alertLoudest(list){
  const order = ["gentle", "attention", "urgent"];
  let best = null;
  for (const r of list || []){
    const rank = order.indexOf(r.level);
    if (rank >= 0 && (best === null || rank > order.indexOf(best))) best = r.level;
  }
  return best;
}
// ---- end of the sound a card's finished work asks for ---------------------------------

// ---- the squid turning once, as the board first opens ----------------------------------
// The settings button's squid (#setbtn .squidmark, at the bar's right end on the Mac and in
// the dock on the phone) turns once about its own middle each time a board page loads, as
// the board shows: the Mac's page calls squidSpin as its startup curtain goes, and the
// phone's as its curtain goes (or, in a browser tab with none, as the board is first drawn).
// It turns once a page load as the board opens, so a page brought back from the background,
// drawn again or asked again does not turn it again, and only the squid turns, never the glass
// circle around it. It turns once more each time the person switches to the home page
// (squidHome, below), the same motion, and not while a turn is already playing, and comes out of
// that turn as the Settings gear for ten seconds (the section after squidSpin). A person who
// asks for reduced motion is not shown it, or has it stopped if they ask while it turns, and a
// page that loaded in a tab nobody is looking at turns it when the tab is first shown.
//
// THE MOTION IS squidAt AND THE THREE NUMBERS BELOW IT, for the Mac and the phone alike
// ("Catches the light", feel.html of the squid's mock): to change how the squid moves,
// change them and nothing else. squidAt says what the squid shows at t, from 0 to 1 over the
// length: its angle about the up-down line through its middle (two full turns, quick at
// first and then a long glide, so it ends on the angle it began on), its size (a little
// toward the viewer at mid-turn) and its light, which follows the angle and not the clock,
// dimmest as it turns side-on. squidFrames cuts that into stops the browser draws straight
// between, close enough that the light follows the angle on a fast first turn as it does in
// the mock.
const SQUID_SPIN_MS = 1250;
const SQUID_SPIN_STOPS = 240;   // the stops it is cut into
const SQUID_SPIN_DEPTH = 6.95;  // the perspective, in squid heights: feel.html's 520px around a squid 74.8px tall
function squidCurve(x1, y1, x2, y2){
  const cx = 3*x1, bx = 3*(x2-x1)-cx, ax = 1-cx-bx, cy = 3*y1, by = 3*(y2-y1)-cy, ay = 1-cy-by;
  const X = (t) => ((ax*t+bx)*t+cx)*t, Y = (t) => ((ay*t+by)*t+cy)*t, dX = (t) => (3*ax*t+2*bx)*t+cx;
  return (x) => { if (x <= 0) return 0; if (x >= 1) return 1; let t = x;
    for (let i = 0; i < 8; i++){ const e = X(t)-x, d = dX(t); if (Math.abs(e) < 1e-6 || Math.abs(d) < 1e-6) break; t -= e/d; }
    t = Math.min(1, Math.max(0, t)); return Y(t); };
}
const squidFlick = squidCurve(.16, 1, .3, 1);
function squidAt(t){
  const turn = 720 * squidFlick(t);
  return { turn, scale: 1 + 0.07 * Math.sin(Math.PI * t), light: 0.68 + 0.32 * Math.abs(Math.cos(turn * Math.PI / 180)) };
}
// the stops for a squid this many pixels tall: the perspective is a share of its own height,
// so it foreshortens the same at the Mac bar's size and the phone dock's
function squidFrames(height){
  const frames = [];
  for (let i = 0; i <= SQUID_SPIN_STOPS; i++){
    const t = i / SQUID_SPIN_STOPS, at = squidAt(t);
    frames.push({ offset: t,
      transform: "perspective(" + (height * SQUID_SPIN_DEPTH).toFixed(1) + "px) rotateY(" + at.turn.toFixed(2) + "deg) scale(" + at.scale.toFixed(4) + ")",
      filter: "brightness(" + at.light.toFixed(4) + ")" });
  }
  return frames;
}
let squidSpun = false;
let squidTurn = null;   // the turn that is playing, until it finishes or is stopped
const squidMark = () => document.querySelector("#setbtn .squidmark");
const squidTurning = () => !!squidTurn && squidTurn.playState !== "finished" && squidTurn.playState !== "idle";
// plays the turn once on the Settings button's squid: nothing where reduced motion is asked for, the
// squid has no size, or the browser cannot animate it (it answers false then). asking for reduced
// motion while it turns stops it, and the listener goes when the turn is over. a turn that is to end
// as the gear (toGear) swaps the two while the mark is side-on (squidSwap), and whatever the turn's
// end, a mark that is meant to be the gear is the gear when it is over (squidLand)
function squidPlay(mark, calm, toGear){
  if ((calm && calm.matches) || !mark || !mark.offsetHeight || typeof mark.animate !== "function") return false;
  const anim = mark.animate(squidFrames(mark.offsetHeight), { duration: SQUID_SPIN_MS, easing: "linear" });
  squidTurn = anim;
  const stop = () => { if (calm && calm.matches) anim.cancel(); };
  const over = () => {
    if (squidTurn === anim) squidTurn = null;
    if (calm) calm.removeEventListener("change", stop);
    squidLand(mark);
  };
  if (calm) calm.addEventListener("change", stop);
  anim.addEventListener("finish", over);
  anim.addEventListener("cancel", over);
  if (toGear) squidSwapWhenSideOn = setTimeout(() => { squidSwapWhenSideOn = null; squidShow(mark, true, true); }, SQUID_SWAP_MS);
  return true;
}
const squidCalm = () => typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
function squidSpin(){
  if (squidSpun) return;
  squidSpun = true;
  const calm = squidCalm();
  const turn = () => squidPlay(squidMark(), calm, false);
  if (document.visibilityState === "hidden") document.addEventListener("visibilitychange", turn, { once: true });
  else turn();
}
// ---- the squid becoming the gear on going home ----------------------------------------
// Going home turns the squid (squidHome, below) and it comes out of the turn as the Settings
// gear the button had before the squid replaced it: the swap is made mid-turn, at the last moment
// the mark is side-on (SQUID_SWAP_MS, from squidAt, so it follows the motion), so it reads as the
// squid flipping into the gear. The gear is drawn in the squid's own box, so it is the squid's
// size, centred where the squid sits, in the same glass, and it turns with the squid. Ten seconds
// after home is left it fades back into the squid by a crossfade in place, with no turn; no count runs while the reader is on home, and coming back home cancels it. Each page
// holds its own drawing of the gear in a template (#gearmark), which is put in the squid's box
// the first time it is wanted; a page with none keeps the squid, as it was. Reduced motion has no
// turn: the squid and the gear swap by the same crossfade, and the ten seconds are the same.
const SQUID_GEAR_MS = 10000;   // how long the gear stays, from the moment home is left, before it fades back
// the last moment the squid is side-on: its angle a quarter-turn short of where it ends (720)
const SQUID_SWAP_MS = (() => {
  const side = squidAt(1).turn - 90;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++){ const mid = (lo + hi) / 2; if (squidAt(mid).turn < side) lo = mid; else hi = mid; }
  return Math.round(hi * SQUID_SPIN_MS);
})();
let squidOnHome = false;   // the person is on the home page, so no ten seconds run
let squidGear = false;   // the Settings mark is the gear, or is turning into it
let squidGearMark = null;   // the squid's box the gear was put in
let squidSwapWhenSideOn = null;   // the swap that is waiting for the side-on moment
let squidBack = null;   // the ten seconds
// the gear drawn in the squid's box (first call only); false for a page that holds none
function squidGearDrawn(mark){
  if (squidGearMark === mark) return true;
  const drawing = document.getElementById("gearmark");
  const svg = drawing && drawing.content ? drawing.content.firstElementChild : null;
  if (!svg) return false;
  mark.appendChild(svg.cloneNode(true));
  void mark.offsetWidth;   // drawn and styled at its opacity 0 before it is shown, so showing it can be a crossfade
  squidGearMark = mark;
  return true;
}
// the gear shown (or the squid), by the crossfade the sheet gives it, or at once (instant) with
// the sheet's transitions off for that frame (.gearsnap), for the swap mid-turn
function squidShow(mark, gear, instant){
  if (instant) mark.classList.add("gearsnap");
  mark.classList.toggle("gear", gear);
  if (instant){ void mark.offsetWidth; mark.classList.remove("gearsnap"); }
}
// the ten seconds, from now: a call again starts them over
function squidHold(){
  squidUnhold();
  squidBack = setTimeout(() => {
    squidBack = null;
    squidGear = false;
    if (squidGearMark) squidShow(squidGearMark, false, false);
  }, SQUID_GEAR_MS);
}
function squidUnhold(){
  if (squidBack){ clearTimeout(squidBack); squidBack = null; }
}
// home was left (to a project): the ten seconds start, from the full ten, if the mark is the gear and
// its turn is over; a turn still playing starts them when it lands (squidLand)
function squidAway(){
  if (!squidOnHome) return;
  squidOnHome = false;
  if (squidGear && !squidTurning()) squidHold();
}
// a turn is over (it ended, or reduced motion stopped it): a swap still waiting for the side-on
// moment will not be made, and a mark that is meant to be the gear is made so by the crossfade
// (a swap already made is left as it is), and the ten seconds start
function squidLand(mark){
  if (squidSwapWhenSideOn){ clearTimeout(squidSwapWhenSideOn); squidSwapWhenSideOn = null; }
  if (!squidGear) return;
  squidShow(mark, true, false);
  if (!squidOnHome) squidHold();
}
// the same turn, once, each time the person switches to the home page: the Mac's home button or its
// key, and the phone's house row or its key (each page calls it from the press, after setHome, so a
// page that opens on home, or is put back on it, is not a switch). before the board has been shown
// (squidSpin not yet called) it does nothing, so a board that opens on home turns once, as the
// opening turn; and a turn that is still playing is left to finish, never started over.
// the squid comes out of the turn as the gear and stays it while the reader is home, and ten seconds after the reader
// leaves (squidAway). a mark that is still the gear stays it (no turn) and a count that was running is cancelled; a turn that is playing (the opening one) ends
// with the gear faded in
function squidHome(){
  if (!squidSpun) return;
  squidOnHome = true;
  if (squidGear){ squidUnhold(); return; }
  const mark = squidMark();
  const gear = !!mark && squidGearDrawn(mark);
  if (squidTurning()){ if (gear) squidGear = true; return; }
  squidTurn = null;
  if (gear) squidGear = true;
  if (squidPlay(mark, squidCalm(), gear) || !gear) return;
  squidShow(mark, true, false);
}
