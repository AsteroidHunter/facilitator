
// the board's own settings, shared with the board page: box places and sizes,
// the background colour, the outline's width and the task headings below,
// kept beside the board by board-settings.js. It reads and writes the way
// localStorage does; a page served without that file uses this browser's own
const settingsStore: SettingsStore = globalThis.boardSettings || localStorage;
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
const els: Record<string, PageCard> = {};       // box id -> {box, reply, meta, ta, send, donebtn, toc, sec}
const secEls: Record<string, PageSection> = {}, tocGroups: Record<string, HTMLElement> = {};
let lastState: PageState | null = null;

// focus mode: one discussion fills the page. Cards form a grid: each project
// (lane) is a row, its conversations the columns; arrows walk it, the left
// bar jumps anywhere directly.
const FOCUS = document.body.classList.contains("focus");
let selectedId = localStorage.getItem("selbox") || null;
const lastSel: Record<string, string> = {};   // lane -> the card you were on when you left its row

// project tabs: one lane shown at a time; ?project=LANE locks a pulled-out
// window to that project alone
const LOCKED = new URLSearchParams(location.search).get("project");
let activeProject: string | null = LOCKED || localStorage.getItem("activeproj") || "facilitator";
let projectReady = false;
let projectRefused = false;
let knownProjectIds = new Set<string>();
let validActiveProjectIds = new Set<string>();
if (LOCKED) document.body.classList.add("locked");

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
function validateActiveProject(state: PageState){
  knownProjectIds = new Set(Object.keys(state.pwds || {}));
  validActiveProjectIds = new Set([...knownProjectIds].filter(project => project !== "qchat"));
  if (LOCKED){
    if (!validActiveProjectIds.has(LOCKED)){
      showProjectRefusal('Project "' + LOCKED + '" is not available.');
      return false;
    }
    activeProject = LOCKED;
  } else if (activeProject !== DRAFT || !draft){
    if (!validActiveProjectIds.has(activeProject)){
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
  if (first) applySavedLayout();
  return true;
}
for (const type of ["click", "pointerdown", "keydown", "submit"]){
  addEventListener(type, event => {
    if (!projectRefused) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}

// ?doc=1 swaps the board of cards for the document view of the same lane.
// the branch happens here, before anything paints; with no query param the
// page below runs exactly as it always did.
const DOC = true;   // this file IS the page view; nothing here switches back to the board
if (DOC) document.body.classList.add("docview");

// &mock=1 on top of the document view: the same page drawn from built-in fake
// data, for testing the look without the live board. it only means anything
// with doc=1, and while it is on the page makes no request of its own and
// writes nothing the real views read.
const MOCK = DOC && new URLSearchParams(location.search).get("mock") === "1";
// the same reporter the other two pages run. The sandbox below makes no
// request of its own by design, so with the mock flag on it is never started
if (!MOCK && typeof startReporter === "function") startReporter("page");
// the marker a freeze report carries; it goes nowhere if the reporter is absent
if (typeof noteDoing !== "function") window.noteDoing = () => {};
if (MOCK){
  document.body.classList.add("mockview");
  activeProject = "example";   // the sandbox lane, so a saved project never steers it
  projectReady = true;
  knownProjectIds = new Set(["example"]);
  validActiveProjectIds = new Set(["example"]);
}

function labelOf(state: PageState, project: string){
  const dir = (state.pwds || {})[project] || "";
  return dir.split("/").filter(Boolean).pop() || project;
}

function pickInRow(state: PageState, project: string){
  const row = state.boxes.filter(b => b.project === project);
  if (!row.length) return null;
  return (lastSel[project] && row.find(b => b.id === lastSel[project]))
      || row.find(awaitsYou)
      || row[0];
}

function setTab(project: string){
  if (!projectReady || !validActiveProjectIds.has(project)) return;
  if (MOCK) return;   // one lane in the sandbox, and the saved project key stays untouched
  if (LOCKED && project !== LOCKED) return;
  if (draft) endDraft();   // an unfinished new tab disappears on switching away
  activeProject = project; localStorage.setItem("activeproj", project);
  const pick = lastState && pickInRow(lastState, project);
  if (pick) select(pick.id);
  else deselect();   // a lane with no cards shows plain paper, never another lane's card
  applySavedLayout();
  if (lastState) apply(lastState);   // refilter the bar, outline and counters now
}

// clear the selection entirely: without this, a lane with no cards kept
// rendering the previously selected card from another lane
function deselect(){
  selectedId = null; localStorage.removeItem("selbox");
  for (const k of Object.keys(els)){
    els[k].box.classList.remove("sel");
    els[k].toc.classList.remove("t-sel");
  }
  for (const r of document.querySelectorAll("#tiklist .trow")) r.classList.remove("on");
}

let tabDrag: TabDrag | null = null;   // one grip, two gestures: sideways reorders the bar, a downward tug tears the tab out
let tabGlide: number | null = null;  // the settle timer after a drop; the bar may not repaint under it
function renderTabs(st: PageState){
  if (!FOCUS || !st) return;
  if (tabDrag?.mode === "reorder" || tabGlide) return;   // a live drag owns the bar; the repaint lands after the drop
  const bar = document.getElementById("tabbar")!;
  const projects = LOCKED ? [LOCKED] : rowsOf(st);
  const sig = projects.join(",") + (draft ? "|draft" : "") + (LOCKED ? "|locked" : "");
  if (bar.dataset.sig !== sig){
    bar.dataset.sig = sig;
    bar.textContent = "";
    for (const lane of projects){
      const t = h("button", "ptab");
      t.dataset.project = lane;
      t.appendChild(h("span", "plabel", labelOf(st, lane)));
      if (!LOCKED && !MOCK){   // no drag in the sandbox: a reorder would save a real tab order
        t.addEventListener("mousedown", e => {
          if (tabGlide) return;   // a drop still settling holds the bar
          tabDrag = { lane, x: e.clientX, y: e.clientY, mode: null, pulled: false, el: t };
        });
      }
      t.addEventListener("click", () => {
        if (tabDrag?.pulled || tabDrag?.mode === "reorder") return;   // a pull or a slide is not a tab switch
        setTab(lane);
      });
      bar.appendChild(t);
    }
    if (draft){
      const t = h("button", "ptab draft");
      t.appendChild(h("span", "plabel", "new project"));
      bar.appendChild(t);
    }
    if (!LOCKED){
      // the plus sits past a thin rule and clear air, never inside the last tab
      bar.appendChild(h("span", "tabsep"));
      const plus = h("button", "ptabplus", "+");
      plus.setAttribute("aria-label", "new project tab");
      plus.dataset.tip = "New Project";
      plus.addEventListener("click", plusClick);
      bar.appendChild(plus);
    }
  }
  for (const t of bar.querySelectorAll<HTMLElement>(".ptab:not(.draft)")){
    t.classList.toggle("on", t.dataset.project === activeProject);
    const lbl = t.querySelector(".plabel")!;
    const want = labelOf(st, t.dataset.project!);
    if (lbl.textContent !== want) lbl.textContent = want;
  }
}
// the first clear direction locks the gesture for the whole drag: mostly
// sideways slides the tab along the bar, mostly downward tears it out, and
// once locked the other mode cannot fire. tearing works like a browser tab:
// past the threshold the tab dims, and on release the project's own window
// opens where the cursor let go
addEventListener("mousemove", e => {
  if (!tabDrag) return;
  if (!e.buttons){   // the release landed outside the window; the grip is stale
    if (tabDrag.mode === "reorder") dropReorder();
    tabDrag = null;
    return;
  }
  const dx = e.clientX - tabDrag.x, dy = e.clientY - tabDrag.y;
  if (!tabDrag.mode){
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;   // under the lock threshold a click stays a click
    if (Math.abs(dx) > Math.abs(dy)) startReorder();
    else tabDrag.mode = "tear";
  }
  if (!tabDrag) return;   // starting the slide found the bar drawn again under the grip and ended the drag
  if (tabDrag.mode === "reorder") moveReorder(e);
  else if (!tabDrag.pulled && dy > 40){
    tabDrag.pulled = true;
    tabDrag.el.classList.add("tearing");
  }
});
addEventListener("mouseup", e => {
  if (tabDrag?.mode === "reorder") dropReorder();
  else if (tabDrag?.pulled){
    tabDrag.el.classList.remove("tearing");
    open(location.pathname + "?project=" + tabDrag.lane, "_blank",
         "popup=yes,width=1100,height=850,left=" + Math.max(0, e.screenX - 200) + ",top=" + Math.max(0, e.screenY - 20));
  }
  setTimeout(() => { tabDrag = null; }, 0);
});

// the sideways lock: the resting spots are measured once, the held tab lifts,
// and every swap reads against those fixed midpoints
function startReorder(){
  const t = tabDrag!;
  t.tabs = [...document.querySelectorAll("#tabbar .ptab:not(.draft)")];
  t.idx = t.tabs.indexOf(t.el);
  if (t.idx < 0){ tabDrag = null; return; }   // the bar rebuilt under the grip; the drag dies quietly
  t.mode = "reorder";
  t.rects = t.tabs.map(el => el.getBoundingClientRect());
  t.gap = 4;   // the bar's own flex gap
  t.slot = t.idx;
  t.el.classList.add("dragging");
  for (const el of t.tabs) if (el !== t.el) el.classList.add("gliding");
}
function moveReorder(e: MouseEvent){
  const t = tabDrag!, r = t.rects!, i = t.idx!;
  const raw = e.clientX - t.x;
  // the strip contains only what you see: the held tab pins at the ends,
  // and the plus, the rule and a draft tab are never part of the drag
  const dx = Math.max(r[0].left - r[i].left,
             Math.min(r[r.length - 1].right - r[i].right, raw));
  t.el.style.transform = "translate(" + dx + "px, -2px)";
  // the claim follows the pointer, never the pinned tab: a clamped center
  // cannot pass an edge midpoint when the held tab is at least as wide as
  // the edge tab, which walled off the first and last slots. counting the
  // resting midpoints the pointer center has passed is monotone and yields
  // every slot from 0 to the last, ends included, past the strip included
  const center = r[i].left + r[i].width / 2 + raw;
  let slot = 0;
  for (let j = 0; j < r.length; j++)
    if (j !== i && center > r[j].left + r[j].width / 2) slot++;
  if (slot === t.slot) return;
  t.slot = slot;
  const shift = r[i].width + t.gap!;
  for (let j = 0; j < t.tabs!.length; j++){
    if (j === i) continue;
    const move = j < i ? (j >= slot ? shift : 0) : (j <= slot ? -shift : 0);
    t.tabs![j].style.transform = move ? "translateX(" + move + "px)" : "";
  }
}
// the drop: the held tab glides the last stretch down into its slot, the
// order is written down, and only after the glide does the bar repaint
function dropReorder(){
  const t = tabDrag!, r = t.rects!, i = t.idx!, slot = t.slot!;
  let left = r[i].left;
  if (slot > i) for (let j = i + 1; j <= slot; j++) left += r[j].width + t.gap!;
  if (slot < i) for (let j = slot; j < i; j++) left -= r[j].width + t.gap!;
  const order = t.tabs!.map(el => el.dataset.project);
  order.splice(slot, 0, order.splice(i, 1)[0]);
  try { localStorage.setItem("taborder", JSON.stringify(order)); } catch (err) {}
  t.el.style.transition = "transform 220ms cubic-bezier(0.25, 1, 0.5, 1)";
  t.el.style.transform = "translate(" + (left - r[i].left) + "px, 0)";
  tabGlide = setTimeout(() => {   // a timer, not transitionend: a zero-length glide fires no event
    tabGlide = null;
    t.el.classList.remove("dragging");
    t.el.style.transition = ""; t.el.style.transform = "";
    for (const el of t.tabs!){ el.classList.remove("gliding"); el.style.transform = ""; }
    document.getElementById("tabbar")!.dataset.sig = "";
    if (lastState) renderTabs(lastState);
  }, 240);
}

// the plus tab: a fresh tab in a choosing state. It becomes a real lane only
// when a folder is picked; switching away first drops it, no half-made lanes.
const DRAFT = "__new__";
let draft: TabDraft | null = null;   // {path} while the new tab is choosing its folder
function projNote(msg: string){
  const n = document.getElementById("projnote")!;
  n.textContent = msg;
  n.classList.add("show");
  clearTimeout((projNote as TimedNote).t);
  (projNote as TimedNote).t = setTimeout(() => n.classList.remove("show"), 6000);
}
function endDraft(){
  draft = null;
  document.body.classList.remove("choosing");
}
function plusClick(){
  if (MOCK) return;   // the sandbox makes no lanes
  // a live server from before /project and /dirs serves no projects list in
  // /state; the flow would only 404 there, so say what is missing instead
  if (!lastState || !("projects" in lastState)){
    projNote("new projects need the server restart");
    return;
  }
  draft = { screen: "home", from: activeProject };
  activeProject = DRAFT;   // never saved: a reload forgets the unfinished tab
  document.body.classList.add("choosing");
  renderHome(lastState);
  renderTabs(lastState);
  apply(lastState);
}
// the landing's panel: every open tab as a plain informational row by its
// display name; no row is a control (the tab bar owns switching), and the
// row of the project already showing reads bold
function renderHome(st: PageState){
  if (!draft || draft.screen !== "home" || !st) return;
  const box = document.getElementById("nprows")!;
  const projects = rowsOf(st);
  const sig = projects.map(lane => lane + labelOf(st, lane) + ((st.pwds || {})[lane] || "")).join(",") + "|" + draft.from;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = "";
  for (const lane of projects){
    const row = h("div", "nprow" + (lane === draft.from ? " sel" : ""));
    row.appendChild(h("span", "npname", labelOf(st, lane)));
    row.appendChild(h("span", "nppath", (st.pwds || {})[lane] || ""));
    box.appendChild(row);
  }
}
// the start button opens the board's own folder picker (folder-picker.js), as
// the board's does, and the folder chosen in it then creates the lane the same
// way the old in-page browser did
document.getElementById("npstart")!.addEventListener("click", async () => {
  if (!draft || draft.picking) return;   // one picker at a time
  draft.picking = true;
  try {
    // a live server from before the picker's routes answers 404: only a
    // restart adds them
    if (!await folderPickerBundle()){ projNote("the folder picker needs the server restart"); return; }
    if (!draft) return;
    const r = await FolderPicker!.open({ kind: "panel", back: document.getElementById("npstart") });
    if (!draft) return;   // the draft was dropped while the picker sat open
    if (!r?.path) return; // closed without a choice: nothing to say
    // the server names the folder and writes its path, so nothing here takes
    // a path apart, whatever system the board runs on
    const path = r.path, name = r.name || "project";
    // r.machine is this Mac or one of the person's servers, which the folder
    // is kept with: the same path on another machine is another folder
    const server = r.machine && r.machine !== "this" ? r.machine : "";
    const serverOf: (lane: string) => string = lane => ((lastState!.projects || []).find(p => p && p.id === lane) || {} as Partial<BoardProject>).server || "";
    // a folder already behind an open tab: name that tab instead of refusing
    const open = lastState && rowsOf(lastState)
      .find(lane => (lastState!.pwds || {})[lane] === path && serverOf(lane) === server);
    if (open){ projNote("that folder is already open as " + labelOf(lastState!, open)); return; }
    const px = await fetch("/project?name=" + encodeURIComponent(name) + (server ? "&machine=" + encodeURIComponent(server) : ""),
        { method: "POST", body: path }).catch((): null => null);
    const pr: ProjectAnswer | null = px ? await px.json().catch((): null => null) : null;
    // a server answers its refusal in plain words already
    if (server && !px?.ok && pr?.error){ projNote(pr.error); return; }
    if (!px?.ok || !pr?.id){
      // the server states its refusal; the note repeats it in plain words.
      // a duplicate answer with no visible tab of that name means the id
      // collides with a reserved internal lane: older servers refuse those,
      // so the note must not claim the folder is already open
      let msg = { "body must be a folder under home": "that folder is outside your home folder",
                  "empty name": "that folder has no usable name" }[pr?.error as string]
              || "could not create that project";
      if (pr?.error === "duplicate project"){
        const named = lastState && rowsOf(lastState).some(lane => labelOf(lastState!, lane) === name);
        msg = named ? "a project named " + name + " is already open"
                    : "that name is reserved right now, the folder can be added after the next server restart";
      }
      projNote(msg);
      return;
    }
    endDraft();
    activeProject = pr.id; localStorage.setItem("activeproj", pr.id);
    await poll();   // the new lane arrives with its tab label and directory
  } finally {
    if (draft) draft.picking = false;
  }
});

// which replies the person has laid eyes on: box id -> time of the viewing;
// selecting a card counts as reading the reply it shows
const seenReplies: Record<string, number> = JSON.parse(localStorage.getItem("seenReplies") || "{}");
function markSeen(id: string){
  seenReplies[id] = Date.now() / 1000;
  localStorage.setItem("seenReplies", JSON.stringify(seenReplies));
}

function select(id: string, opts?: { focus?: boolean }){
  if (!els[id]) return;
  cancelAutoNext();
  if (hist && hist.id !== id) histExit(hist.id);   // every card opens on its live reply
  selectedId = id; localStorage.setItem("selbox", id);
  markSeen(id);
  const b = lastState?.boxes.find(x => x.id === id);
  if (b) lastSel[b.project] = id;
  for (const k of Object.keys(els)){
    els[k].box.classList.toggle("sel", k === id);
    els[k].toc.classList.toggle("t-sel", k === id);
  }
  // the ticket rows re-render only on the board's next reading; the selection
  // shadow must move the instant of the click, so flip the class directly,
  // and bring the chosen row into the panel's view in the same breath
  for (const r of document.querySelectorAll<HTMLElement>("#tiklist .trow")){
    r.classList.toggle("on", r.dataset.id === id);
    if (r.dataset.id === id && r.classList.contains("yours")) r.classList.add("seen");
  }
  document.querySelector("#tiklist .trow.on")?.scrollIntoView({ block: "nearest" });
  if (opts?.focus) els[id].ta.focus({ preventScroll: true });
  updatePwd();
  scrollTo({ top: 0, behavior: "instant" });
}

function updatePwd(st?: PageState | null){
  st = st || lastState;
  if (!FOCUS || !st) return;
  // no selection (an empty lane): the active tab's own folder, never the global default
  const project = st.boxes.find(x => x.id === selectedId)?.project
             || (activeProject !== DRAFT ? activeProject : null);
  const dir = (st.pwds || {})[project!] || st.pwd || "";
  const p = document.getElementById("pwdline")!;
  if (p.textContent !== dir) p.textContent = dir;
}

// project rows in fixed order: tool meta on top, the rest as the board lists them
function rowsOf(state: PageState){
  const projects: string[] = [];
  for (const b of state.boxes)
    if (b.project !== "qchat" && !projects.includes(b.project)) projects.push(b.project);   // the quick chat lane never gets a tab
  // stored project lanes keep their tab even with every card deleted
  for (const p of (state.projects || []))
    if (!projects.includes(p.id)) projects.push(p.id);
  projects.sort((a, b) => (a === "facilitator" ? -1 : b === "facilitator" ? 1 : 0));
  // a dragged tab order outlives reloads and server restarts: saved lanes
  // lead in their saved sequence, lanes the array does not know keep the
  // natural order after them, and stale saved ids must never throw
  let saved: string[] = [];
  try { saved = JSON.parse(localStorage.getItem("taborder") || "[]"); } catch (err) {}
  if (!Array.isArray(saved)) saved = [];
  const lead = saved.filter(lane => projects.includes(lane));
  return [...lead, ...projects.filter(lane => !lead.includes(lane))];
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
    const pool = poolOf(st);
    if (!pool.length) return;
    const i = pool.findIndex(b => b.id === selectedId);
    const pick = pool[(i + dx + pool.length) % pool.length];
    if (pick) select(pick.id, opts);
  }
}

// keep a valid selection within the active project: fall back when the
// selected box is gone, unset, or belongs to another tab
function applySelection(state: PageState){
  if (!FOCUS || !state.boxes.length || draft) return;   // a choosing tab holds no card
  const pool = state.boxes.filter(b => b.project === activeProject);
  if (!pool.length){ deselect(); updatePwd(state); return; }   // an empty lane shows plain paper, never another lane's card
  if (!selectedId || !pool.some(b => b.id === selectedId)){
    const pick = pool.find(awaitsYou)
              || pool.find(b => !b.done && !b.parked)
              || pool[0];
    selectedId = pick.id; localStorage.setItem("selbox", selectedId);
  }
  if (hist && hist.id !== selectedId) histExit(hist.id);   // selection moved without select()
  for (const k of Object.keys(els)) els[k].box.classList.toggle("sel", k === selectedId);
  updatePwd(state);
}

function statusOf(b: PageBox){
  if (b.bucket === "meta") return b.project === "facilitator" ? "toolmeta" : "triagemeta";
  // the left-tab group comes from the one state too: done -> Done, parked ->
  // Later, everything live -> Now
  const s = cardState(b);
  return s === "done" ? "done" : s === "parked" ? "later" : "now";
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string | null): HTMLElementTagNameMap[K]{ const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// One renderer and one URL policy serve every card and document surface.
function fmt(t: string | undefined){ return CardMarkdown.render(t || ""); }
function replyFull(b: PageBox){ return b.replyFull == null ? (b.reply || "") : b.replyFull; }

function build(state: PageState){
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
      plus.addEventListener("click", async () => {
        const metaProject = metaProjectOf(key);
        if (!metaProject) return;
        const r = await fetch("/create?project=" + metaProject + "&src=page-outline-plus", { method: "POST" }).then(x => x.json()).catch((): null => null);
        if (r?.id) localStorage.setItem("focusbox", r.id);
        poll();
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

  state.boxes.forEach((b, i) => makeBox(b, i, state));
  addRows();
  landFocus();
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

// one box + its outline entry, inserted at its position within its section
function makeBox(b: PageBox, i: number, state: PageState){
  noteDoing("card");
    const entry = h("div", "toc-entry");
    entry.appendChild(h("span", "tage"));
    // the outline shows the card's id as its number, the number quick notes
    // attach by: a change here has to be carried into the quick note system as
    // well (see the note on ticketNum in this file for the code that depends on it)
    entry.appendChild(h("span", "tnum", (b.id === "0" || b.id === "t0") ? "•" : b.id));
    entry.appendChild(h("span", "tdot"));
    entry.appendChild(h("span", "ttitle", b.title));
    entry.addEventListener("click", () => {
      if (FOCUS) select(b.id);
      else document.getElementById("box-" + b.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const box = h("article", "box" + (b.bucket === "meta" ? " metabox" : ""));
    box.style.animationDelay = (i * 22) + "ms";
    box.id = "box-" + b.id;

    const head = h("div", "head");
    // the remove cross now renders on every card, not just meta boxes, so all cards share one design
    const x = h("button", "xbtn", "×");
    x.setAttribute("aria-label", "done");
    x.dataset.tip = "Done";
    x.addEventListener("click", async e => {
      e.stopPropagation();
      // classify against the current server record, never this render's copy
      await fetch("/close?box=" + encodeURIComponent(b.id), { method: "POST" }).catch(() => {});
      // dismiss this card from the center and jump to the next ongoing chat, so no extra click is needed
      selectNextDoing(b.id);
      poll();
    });
    head.appendChild(x);
    // the card's own number, the one quick notes attach by; see the note on
    // ticketNum in this file before changing it
    head.appendChild(h("span", "num", b.id));
    const titleEl = h("span", "title", b.title);
    titleEl.tabIndex = 0;
    // clicking or tabbing into the title starts an inline rename
    titleEl.addEventListener("mousedown", () => editTitle(b.id, { fromClick: true }));
    titleEl.addEventListener("focus", () => { if (!titleEl.isContentEditable) editTitle(b.id); });
    head.appendChild(titleEl);
    const wstat = h("span", "wstat");
    head.appendChild(wstat);
    head.appendChild(h("span", "turn", "your turn"));
    const park = h("button", "parkbtn", "later");
    head.appendChild(park);
    const done = h("button", "donebtn", "done");
    head.appendChild(done);
    // orange archive button: defers the card into the deferred tab (parks it)
    const arc = h("button", "arcbtn");
    arc.setAttribute("aria-label", "defer to the deferred tab");
    arc.dataset.tip = "Deferred";
    arc.innerHTML = '<svg viewBox="0 0 24 24" width="9" height="9" fill="currentColor" stroke="none"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
    arc.addEventListener("click", e => { e.stopPropagation(); toggleFlag(b.id, "park"); });
    head.appendChild(arc);
    box.appendChild(head);

    const ctx = h("div", "ctx", b.context || "");
    box.appendChild(ctx);

    const body = h("div", "body");
    const reply = h("div", "reply cardmd");
    reply.dataset.raw = replyFull(b);
    reply.innerHTML = fmt(reply.dataset.raw);
    const meta = h("div", "meta");
    // transient notes (send failures) get their own span
    const metaNote = h("span");
    // the visible reply-history stepper (arrows + position marker) was removed;
    // these off-screen nodes stay only so histStep/histExit keep writing their
    // state harmlessly. control+shift+up/down drives the history now.
    const histUp = h("button");
    const histPos = h("span");
    const histDown = h("button");
    meta.append(metaNote);
    const pend = h("div", "pendlist");   // sent-and-waiting bar; a click unfolds the list
    pend.addEventListener("click", () => {
      // a drag-release click that touched the box is a copy, not a fold
      if (boxHasSelection(pend)) return;
      pend.classList.toggle("open");
    });
    const compose = h("div", "compose");
    const ta = h("textarea");
    ta.rows = 1;
    const send = h("button", "sendbtn", "Send");
    compose.append(ta, send);
    body.append(reply, meta, pend, compose);
    box.appendChild(body);

    const sec = statusOf(b);
    // slot in where the state array says this box belongs; during the initial
    // build the next box does not exist yet, so this appends in order
    const peers = state.boxes.filter(x => statusOf(x) === sec);
    const nextB = peers[peers.findIndex(x => x.id === b.id) + 1];
    const nextEl = nextB && els[nextB.id];
    if (nextEl && nextEl.box.parentNode === secEls[sec].list){
      secEls[sec].list.insertBefore(box, nextEl.box);
      tocGroups[sec].insertBefore(entry, nextEl.toc);
    } else {
      const addRow = secEls[sec].list.querySelector(":scope > .addrow");
      if (addRow) secEls[sec].list.insertBefore(box, addRow);
      else secEls[sec].list.appendChild(box);
      tocGroups[sec].appendChild(entry);
    }

    // no typed formatting on this row: this page is the document view and
    // never draws the board of cards, so the row below is built and written to
    // (doSend reads its value) but is never on screen. the page's own composer
    // is the reply line in each document section, wired further down
    ta.addEventListener("input", () => { cancelAutoNext(); ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px"; });   // CSS max-height caps it
    // Dropped files upload immediately; their address joins the text.
    ta.addEventListener("dragover", e => { e.preventDefault(); ta.classList.add("dropping"); });
    ta.addEventListener("dragleave", () => ta.classList.remove("dropping"));
    ta.addEventListener("drop", async e => {
      e.preventDefault(); ta.classList.remove("dropping");
      const errors = [];
      for (const f of e.dataTransfer?.files || []){
        const info = CardMarkdown.attachmentFile(f);
        try {
          if (info.error) throw new Error(info.error);
          const response = await fetch("/upload?name=" + encodeURIComponent(info.name), { method: "POST", body: f });
          const result = await response.json();
          if (!response.ok || !result?.url) throw new Error(result?.error || "Upload failed. Please try again.");
          ta.value += (ta.value && !ta.value.endsWith("\n") ? "\n" : "") + result.url + "\n";
        } catch (error){ errors.push(f.name + ": " + error.message); }
      }
      metaNote.textContent = errors.join("\n");
      ta.dispatchEvent(new Event("input"));
    });
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.altKey){ e.preventDefault(); doSend(b.id); } });
    send.addEventListener("click", () => doSend(b.id));
    done.addEventListener("click", e => { e.stopPropagation(); toggleFlag(b.id, "done"); });
    park.addEventListener("click", e => { e.stopPropagation(); toggleFlag(b.id, "park"); });
    head.addEventListener("click", () => {
      if (box.classList.contains("done") || box.classList.contains("waiting") || box.classList.contains("parked"))
        box.classList.toggle("peek");
    });

    els[b.id] = { box, reply, meta, metaNote, histPos, histUp, histDown,
                  pend, ta, send, donebtn: done, wstat, toc: entry, sec,
                  titleEl, tocTitle: entry.querySelector(".ttitle")!, ctx, arc, x };
    syncOmniCard(els[b.id], b);

    // explicit focus ring: title -> text -> Send -> cross -> moon -> (wrap)
    const ring: HTMLElement[] = [titleEl, ta, send, x, arc];
    for (const node of [ta, send, x, arc] as HTMLElement[]){
      node.addEventListener("keydown", e => {
        if (e.key === "Tab"){
          e.preventDefault();
          const idx = ring.indexOf(node);
          const next = (idx + (e.shiftKey ? -1 : 1) + ring.length) % ring.length;
          ring[next].focus();
        }
      });
    }
}

// "+" row under each meta section: one click = new box owned by that section,
// its first message names it
function addRows(){
  for (const key of METAS){
    const addRow = h("div", "addrow");
    const addBtn = h("button", "addbtn", "＋ new box");
    addBtn.addEventListener("click", async () => {
      const project = metaProjectOf(key);
      if (!project) return;
      const r = await fetch("/create?project=" + project + "&src=page-section-plus", { method: "POST" }).then(x => x.json()).catch((): null => null);
      if (r?.id) localStorage.setItem("focusbox", r.id);  // survive the rebuild reload
      poll();  // unknown id triggers the rebuild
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
    editTitle(fb);
  }
}

// a just-created card: the cursor starts in the title; Enter saves the name
// and drops the cursor into the message input
function editTitle(id: string, opts?: { fromClick?: boolean }){
  opts = opts || {};
  const el = els[id]; if (!el) return;
  const t = el.titleEl, old = t.textContent;
  t.setAttribute("contenteditable", "plaintext-only");
  if (old === "…") t.textContent = "";
  // a click edits in place with the caret where you click; other entries (new card, tab) focus and select all
  if (!opts.fromClick){
    t.focus();
    if (t.textContent){
      const range = document.createRange();
      range.selectNodeContents(t);
      const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(range);
    }
  }
  const end = () => { t.removeAttribute("contenteditable"); t.onkeydown = null; t.onblur = null; };
  const commit = () => {
    const name = t.textContent.trim();
    end();
    if (name && name !== old){
      t.textContent = name;
      if (el.tocTitle) el.tocTitle.textContent = name;
      fetch("/title?box=" + encodeURIComponent(id), { method: "POST", body: name })
        .then(() => poll()).catch(() => {});
    } else if (!name && !old){
      // naming walked away from: the server hands out a whimsical name
      fetch("/title?box=" + encodeURIComponent(id), { method: "POST" })
        .then(() => poll()).catch(() => {});
    } else t.textContent = old;
  };
  t.onkeydown = e => {
    e.stopPropagation();   // card-switching keys must not fire while naming
    if (e.key === "Enter" && !e.altKey){ e.preventDefault(); commit(); el.ta.focus(); }
    else if (e.key === "Tab"){ e.preventDefault(); commit(); (e.shiftKey ? el.arc : el.ta).focus(); }
    else if (e.key === "Escape"){
      if (!old && !t.textContent.trim()) commit();
      else { end(); t.textContent = old; }
      el.ta.focus();
    }
  };
  t.onblur = () => { if (t.isContentEditable) commit(); };
}

// after a send, three quiet seconds moves you on; any typing or a manual
// card switch cancels the jump
let autoNext: number | null = null;
const AUTONEXT_MS = 0;   // future user setting: quiet time after a send before moving on
function cancelAutoNext(){ clearTimeout(autoNext); autoNext = null; }

// after a send, move to the next YELLOW card: one awaiting a read, never a
// green working card or a grey queued one
function jumpNextYellow(fromId: string){
  if (!lastState) return;
  const p = poolOf(lastState).filter(b =>
    !b.done && !(b.writing || b.bg) && b.ball === "you" && b.id !== fromId);
  if (!p.length) return;
  select(p[0].id, { focus: true });
}

// the stamp on a sent-and-waiting message: a short clock time, plus a plain
// month-and-day date in front only when the send was not today; empty when
// the send time is unknown (entries queued before the server recorded times)
function stampText(ts: number){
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

function stampHTML(ts: number){
  const s = stampText(ts);   // digits, letters and punctuation only; nothing to escape
  return s ? '<span class="stamp">' + s + "</span>" : "";
}

// writing to a done or parked card takes it back to doing. /send clears parked
// on the server for every sender. The done flag is read here before the send
// and flipped after the message is in, so a flip that fails can never eat it
function boxDone(id: string){
  const b = lastState && lastState.boxes.find(x => x.id === id);
  return !!(b && b.done);
}

function undone(id: string){
  fetch("/done?box=" + encodeURIComponent(id) + "&v=0", { method: "POST" })
    .then(() => poll()).catch(() => {});
}

async function doSend(id: string){
  const el = els[id];
  const text = el.ta.value.trim();
  if (!text) return;
  const reopen = boxDone(id);   // before the send; the poll below clears the flag
  el.send.disabled = true;
  try {
    const r = await fetch("/send?box=" + encodeURIComponent(id), { method: "POST", body: text });
    if (!r.ok) throw new Error(r.status);
    el.ta.value = ""; el.ta.style.height = "auto";   // clear only after the server has it
    // count it into the bar immediately, and pre-mark the list as current so
    // the next poll's redraw brings nothing it does not already hold
    el.pend.dataset.raw = el.pend.dataset.raw ? el.pend.dataset.raw + "\n\n" + text : text;
    const bub = h("div", "pending-message cardmd");
    const st = document.createElement("span");
    st.className = "stamp";
    st.textContent = stampText(Date.now() / 1000);   // client clock; the poll's server time takes over
    const content = h("div", "pending-body");
    content.innerHTML = fmt(text);
    bub.append(st, content);
    el.pend.appendChild(bub);
    el.pend.dataset.label = "Sent messages (" + el.pend.children.length + ")";
    if (hist && hist.id === id) histExit(id);   // a send lands you back on the live reply
    if (reopen) undone(id);   // the message is in; the flip rides behind it
    poll();
    cancelAutoNext();
    autoNext = setTimeout(() => { autoNext = null; if (FOCUS) jumpNextYellow(id); }, AUTONEXT_MS);
  } catch (err) {
    el.metaNote.textContent = "send failed, text kept — try again";
  } finally {
    el.send.disabled = false;
  }
}

function selectNextDoing(id: string){
  const doing = poolOf(lastState!).filter(b =>
    !b.done && !b.parked && b.id !== id && b.id !== "0" && b.id !== "t0");
  if (doing.length) select(doing[0].id); else deselect();
}

async function toggleFlag(id: string, kind: string){
  const cls = kind === "done" ? "done" : "parked";
  const on = els[id].box.classList.contains(cls);
  const current = lastState?.boxes.find(b => b.id === id);
  const advance = kind === "park" && !on && selectedId === id && curView() === "todo" &&
    current && current.project === activeProject && !current.done && !current.parked;
  els[id].box.classList.remove("peek");
  await fetch("/" + kind + "?box=" + encodeURIComponent(id) + "&v=" + (on ? 0 : 1), { method: "POST" }).catch(() => {});
  if (advance && selectedId === id && curView() === "todo") selectNextDoing(id);
  poll();
}

// ---- older replies --------------------------------------------------------
// control shift up steps the selected card back through its past agent
// replies, control shift down returns toward live; the small arrows in the
// grey row under the reply click the same steps. While an older reply shows,
// dataset.raw keeps holding the live text, so apply()'s rewrite guard leaves
// the view alone across polls; an actual new reply changes the raw, which
// drops the cached thread and snaps the card back to live.
const histCache: Record<string, Promise<string[]>> = {};   // box id -> promise of past agent replies, oldest first, live excluded
let hist: HistStep | null = null;        // {id, step} while an older reply shows; step 1 = one back from live

function histList(id: string){
  if (!histCache[id]){
    histCache[id] = fetch("/thread?box=" + encodeURIComponent(id) + "&n=200")
      .then(x => x.json() as Promise<ThreadAnswer>)
      .then(r => {
        const list = (r.messages || []).filter(m => m.kind === "agent").map(m => m.replyFull ?? m.text);
        // the newest transcript entry is normally the live reply itself
        if (list.length && els[id] && list[list.length - 1] === els[id].reply.dataset.raw) list.pop();
        return list;
      })
      .catch((): string[] => { delete histCache[id]; return []; });
  }
  return histCache[id];
}

function histExit(id: string){
  const was = hist && hist.id === id;
  if (was) hist = null;
  const el = els[id];
  if (!el) return;
  el.box.classList.remove("histview");
  el.histPos.textContent = "";
  el.histUp.disabled = false;
  el.histDown.disabled = true;
  if (was){
    el.reply.innerHTML = fmt(el.reply.dataset.raw);
    el.reply.scrollTop = 0;
    if (DOC) docMirrorReply(id);   // the document view shows the same walk
  }
}

async function histStep(dir: number){   // +1 steps older, -1 steps back toward live
  if (!FOCUS || !selectedId || !els[selectedId]) return;
  const id = selectedId;
  const list = await histList(id);
  if (id !== selectedId || !els[id] || !list.length) return;   // card changed or nothing older
  const cur = hist && hist.id === id ? hist.step : 0;
  const step = Math.min(Math.max(cur + dir, 0), list.length);
  if (step === cur) return;
  if (!step){ histExit(id); return; }
  hist = { id, step };
  const el = els[id];
  el.reply.innerHTML = fmt(list[list.length - step]);
  el.reply.scrollTop = 0;
  el.box.classList.add("histview");
  el.histPos.textContent = (list.length - step + 1) + " of " + (list.length + 1);
  el.histUp.disabled = step >= list.length;
  el.histDown.disabled = false;
  if (DOC) docMirrorReply(id);   // the document view shows the same walk
}

function apply(state: PageState){
  for (const id of Object.keys(els)){    // deleted boxes leave the page
    if (!state.boxes.some(b => b.id === id)){
      if (hist && hist.id === id) hist = null;
      delete histCache[id];
      els[id].box.remove(); els[id].toc.remove(); delete els[id];
    }
  }
  // a selection carried over from another lane (a reload into an empty lane,
  // or the selected card's lane changing) never renders on this tab
  if (FOCUS && selectedId && activeProject !== DRAFT){
    const sb = state.boxes.find(x => x.id === selectedId);
    if (!sb || sb.project !== activeProject) deselect();
  }

  // scroll anchor: whatever you're typing in (else the box under the viewport
  // center — what you're reading) must not move when boxes above fold/expand.
  // Focus mode shows one box, so there is nothing to anchor against.
  let anchorEl: Element | null | undefined = null, anchorTop = 0;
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
    }
  }

  for (const b of state.boxes){
    const el = els[b.id];
    if (!el) continue;
    const rawReply = replyFull(b);
    if (el.reply.dataset.raw !== rawReply){
      el.reply.dataset.raw = rawReply;
      delete histCache[b.id];   // a fresh reply outdates the cached thread
      if (hist && hist.id === b.id) histExit(b.id);   // and snaps a history view back to live
      else el.reply.innerHTML = fmt(rawReply);
    }
    if (!el.titleEl.isContentEditable && el.titleEl.textContent !== b.title){   // first message just named a new box
      el.titleEl.textContent = b.title;
      el.tocTitle.textContent = b.title;
    }
    syncOmniCard(el, b);
    if (el.ctx.textContent !== (b.context || "")) el.ctx.textContent = b.context || "";
    const pt = (b.pendingTexts || []).join("\n\n");
    if (el.pend.dataset.raw !== pt){
      el.pend.dataset.raw = pt;
      const stamps = b.pendingStamps || [];   // absent from a pre-stamp server: every send unstamped
      el.pend.innerHTML = (b.pendingTexts || [])
        .map((t, i) => '<div class="pending-message cardmd">' + stampHTML(stamps[i]) + fmt(t) + "</div>").join("");
      el.pend.dataset.label = "Sent messages (" + el.pend.children.length + ")";
      if (!el.pend.children.length) el.pend.classList.remove("open");   // answered: nothing left to show
    }
    const cs = cardState(b);   // one state: box color, left tab, and toc all read it
    el.box.classList.toggle("done", cs === "done");
    el.box.classList.toggle("parked", cs === "parked");
    const s = statusOf(b);
    if (el.sec !== s){
      secEls[s].list.appendChild(el.box);
      tocGroups[s].appendChild(el.toc);
      el.sec = s;
    }
    // waiting/yourturn are the box's own liveness overlay: writing is the live
    // claim (bg alone never collapses the box) and pending is the unread count,
    // neither of which the collapsed state carries; the done gate reads state
    const waiting = cs !== "done" && (b.writing || b.pending > 0);
    el.box.classList.toggle("waiting", waiting);
    if (!waiting && cs !== "done") el.box.classList.remove("peek");
    el.box.classList.toggle("yourturn", cs !== "done" && !waiting && b.ball === "you");
    const ws = b.writing ? '<span class="w2">' + laneName(b.project) + ' is writing</span>'
             : (b.queuePos ? "sent ✓ " + ord(b.queuePos) + " in line" : "");
    if (el.wstat.innerHTML !== ws) el.wstat.innerHTML = ws;  // rewriting every poll restarts the dots and re-wraps the title row
    // the queue chatter (sent, nth in line, messages since) is gone on the
    // person's order; the element still carries transient send-failure notes
    if (el.metaNote.textContent && el.metaNote.textContent.indexOf("send failed") !== 0) el.metaNote.textContent = "";
    if (el.toc){
      // quirk kept: pending queues the entry even when the ball sits with you;
      // otherwise yours (or a new card whose ball is with you) paints t-you,
      // all off the one state
      el.toc.className = "toc-entry " + (
        cs === "done" ? "t-done" : cs === "parked" ? "t-later" : cs === "working" ? "t-writing" : b.pending > 0 ? "t-queued" :
        (cs === "yours" || (cs === "new" && b.ball === "you")) ? "t-you" : "") + (FOCUS && b.id === selectedId ? " t-sel" : "");
      el.toc.style.display = (FOCUS && b.project !== activeProject) ? "none" : "";
      el.toc.querySelector(".tage")!.textContent = shortAge(b.ts);
    }
  }
  if (anchorEl){
    const delta = anchorEl.getBoundingClientRect().top - anchorTop;
    // behavior:"instant" — the page's smooth scroll-behavior would animate the
    // correction into a visible glide, which IS the shift we're preventing
    if (delta) window.scrollBy({ top: delta, left: 0, behavior: "instant" });
  }
  applySelection(state);
  const dot = document.getElementById("dot")!;
  const live = document.getElementById("livetext")!;
  const writingBoxes = state.boxes.filter(x => x.writing);
  const anyBusy = Object.values(state.busy!).some(Boolean);
  dot.classList.toggle("on", anyBusy || state.queued! > 0);
  live.textContent = writingBoxes.length
      ? ("replying to " + writingBoxes.map(x => x.id).join(" + ") + (state.queued ? " · " + state.queued + " queued" : ""))
      : state.queued ? (state.queued + " queued") : "idle";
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
  // in focus mode the counters and outline speak for the active tab only
  const scope = FOCUS ? state.boxes.filter(x => x.project === activeProject) : state.boxes;
  const doneN = scope.filter(x => x.done).length;
  const yours = scope.filter(awaitsYou).length;
  // the honest gap: the agent is alive and absent from the listening call
  // with nothing held and no live job registered; say so instead of nothing
  const offrec = state.agents?.[activeProject!]?.offrecord;
  document.getElementById("prog")!.innerHTML = "<b>" + doneN + "</b>/" + scope.length + " done" +
    (yours ? " · " + yours + " await you" : "") +
    (offrec ? " · <span style='color:#C9A21E'>working, card not marked</span>" : "");
  for (const [key] of SECTIONS){
    secEls[key].cnt.textContent = scope.filter(x => statusOf(x) === key).length;
    const visible = [...tocGroups[key].children]
      .filter(c => c.classList.contains("toc-entry") && c.style.display !== "none").length;
    tocGroups[key].style.display = visible ? "" : "none";
  }
  renderTabs(state);
  if (DOC) renderDoc(state);   // the document view rides the same poll
  if (draft && draft.screen === "home") renderHome(state);   // new lanes join the landing card live
  if (FOCUS){
    renderWorkspaces(state);
    renderTrio(state);
    renderCarousel(state);
    renderTodos(state);
  }

  // listener presence, per agent: each is either long-polling (listening),
  // composing a claimed reply (busy), or recently between the two. Otherwise: offline.
  const offProjects = Object.keys(state.listening || NAME).filter(lane =>
    (state.everListened || {})[lane] &&
    !state.listening![lane] && !state.busy![lane] && state.listenerGap![lane] > 300);
  document.body.classList.toggle("offline", offProjects.length > 0);
  if (offProjects.length){
    document.getElementById("offline")!.textContent =
      "Offline: " + offProjects.map(lane => laneName(lane) + " (last heard " +
      Math.round(state.listenerGap![lane] / 60) + " min ago)").join(", ") +
      ". Messages still queue safely; replies resume when the project's agent is back.";
    live.textContent = offProjects.length === 2 ? "listeners offline" : laneName(offProjects[0]) + " offline";
  }
}

// ---- the clock: day, time, date, plain text, upper left -------------------
const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MONTHS = ["January","February","March","April","May","June","July",
                "August","September","October","November","December"];
const MONTHS3 = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function tickClock(){
  const n = new Date();
  let hr = n.getHours();
  const ap = hr >= 12 ? "PM" : "AM";
  hr = hr % 12 || 12;
  const day = DAYS[n.getDay()];
  const time = hr + ":" + String(n.getMinutes()).padStart(2, "0") + ":" +
               String(n.getSeconds()).padStart(2, "0") + " " + ap;
  const date = MONTHS[n.getMonth()] + " " + ord(n.getDate());
  document.getElementById("ck-day")!.textContent = day;
  document.getElementById("ck-time")!.textContent = time;
  document.getElementById("ck-date")!.textContent = date;
  // the same three lines at the top left of the document view
  const dnd = document.getElementById("dn-day");
  if (dnd){
    dnd.textContent = day;
    document.getElementById("dn-time")!.textContent = time;
    document.getElementById("dn-date")!.textContent = date;
  }
  // the document view's bar clock; the element is hidden in the board view
  const dc = document.getElementById("docclock");
  if (dc) dc.textContent = hr + ":" + String(n.getMinutes()).padStart(2, "0") + " " + ap;
}

// ---- workspaces and the trio (rail / goal box / task box) -----------------
// One class of element: all three render from the same workspace record and
// post to the same endpoints the agent uses.
let selectedWs: string | null = null;    // workspace within the active project
let selectedTask: string | null = null;  // task picked by clicking its dot
let taskFilter: string | null = null;    // when set, the carousel shows that task's chats

// ---- the chosen view, one per project ----------------------------------------
// doing, deferred and done choose a view of one project's cards, so the choice
// belongs to that project and not to the page. it used to be a single variable
// the whole page shared, which is why picking done in one project opened every
// other project on done as well. it is kept per lane now, written the moment a
// button is pressed and read again wherever the list, the document or the
// outline is drawn, so a project nobody has chosen a view for opens on doing.
//
// the record is this browser's own, kept the way the open tab ("activeproj") and
// the small card ("minibox.<lane>") already are, so a reload puts each project
// back on the view it was left on rather than on another project's view. only
// the three names below are ever written or believed: anything else found in
// storage counts as no choice at all, and so does anything a lane id borrowed
// from the record's own object (a lane may legitimately be called "constructor"):
// every answer is checked against the three before it is given. the board page
// keeps the same record under the same keys, in card-logic.js.
const TICKET_VIEWS = ["todo", "deferred", "done"];
const TICKET_VIEW_KEY = "tikview.";   // + the lane's own id, which is never parsed back out
const ticketViews: Record<string, string> = {};               // lane id -> the view chosen for it
function ticketViewOf(project: string | null){
  if (!project) return TICKET_VIEWS[0];
  let view: string | null = ticketViews[project];
  if (!TICKET_VIEWS.includes(view)){
    // the sandbox lane holds its view in memory only, the way it holds its tasks
    try { view = MOCK ? null : localStorage.getItem(TICKET_VIEW_KEY + project); } catch (err) { view = null; }
    view = TICKET_VIEWS.includes(view) ? view! : TICKET_VIEWS[0];
    ticketViews[project] = view;
  }
  return view;
}
// one lane's choice, refused unless it is one of the three views
function setTicketViewOf(project: string | null, view: string){
  if (!project || !TICKET_VIEWS.includes(view)) return false;
  ticketViews[project] = view;
  try { if (!MOCK) localStorage.setItem(TICKET_VIEW_KEY + project, view); } catch (err) {}
  return true;
}
// the view of the project being looked at. everything that draws or walks the
// lane reads it here, so a tab switch needs nothing carried across: the answer
// changes with the lane on its own
function curView(){ return ticketViewOf(activeProject); }
// the three buttons say which view is showing, painted from the same read the
// list is drawn from and on every pass, so a button can never sit on one view
// while the list shows another. the document view's own three buttons are
// painted the same way, in renderDoc
function paintViewTabs(){
  const view = curView();
  for (const name of TICKET_VIEWS){
    const b = document.getElementById("tv-" + name);
    if (b) b.classList.toggle("on", name === view);
  }
}

function curWs(state: PageState){
  const list: PageWorkspace[] = (state.workspaces || {})[activeProject!] || [];
  return list.find(w => w.id === selectedWs) || list[0] || null;
}

async function api(path: string, body?: string){
  try { await fetch(path, { method: "POST", body: body || "" }); } catch (e) {}
  poll();
}

function renderWorkspaces(state: PageState){
  const el = document.getElementById("wslist")!;
  const list: PageWorkspace[] = (state.workspaces || {})[activeProject!] || [];
  const cur = curWs(state);
  const sig = activeProject + "|" + list.map(w => w.id + w.name).join(",") + "|" + (cur && cur.id);
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.textContent = "";
  for (const w of list){
    const r = h("div", "wsrow" + (cur && w.id === cur.id ? " on" : ""), w.name);
    r.addEventListener("click", () => { selectedWs = w.id; selectedTask = taskFilter = null; apply(lastState!); });
    el.appendChild(r);
  }
}

function fmtStart(ts: number | undefined){
  if (!ts) return "";
  const d = new Date(ts * 1000);
  return MONTHS3[d.getMonth()] + " " + ord(d.getDate());
}

function taskOf(w: PageWorkspace | null, tid: string | null | undefined){ return w ? w.tasks.find(t => t.id === tid) : null; }

function selectTask(tid: string){
  selectedTask = selectedTask === tid ? null : tid;
  taskFilter = null;   // selection highlights chats now, never filters them
  if (lastState) apply(lastState);
}

function renderTrio(state: PageState){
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
    if (e.key === "Enter"){ e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
    e.stopPropagation();
  });
  inp.addEventListener("blur", () => finish(false));
}

// ---- card state: the single home of state decisions -----------------------
// one name per card: done, parked, working, new, yours, queued. consumers
// map the name to their own classes, group numbers, and colors; the two
// helpers under it keep old per-site quirks exactly as they were.
function cardState(b: PageBoxRead){
  // the server now computes one authoritative state per card; the inline
  // version stays only as a fallback for an older server that omits it
  const s = b.state || (
         b.done ? "done"
       : b.parked ? "parked"
       : (b.writing || b.bg) ? "working"
       // a card with prior replies was answered before, so it is never new even when a seeded board left its agent stamp at 0
       : (!b.agentTs && !b.pending && !b.replies) ? "new"
       : b.ball === "you" ? "yours"
       : "queued");
  // note is a distinct server-side progress state with working's green display.
  return s === "note" ? "working" : s;
}
// the queue panel's view: a parked card sorts and colors as if open. state is
// nulled in the copy so cardState recomputes from the flags instead of handing
// back the server's "parked" when we peel the park off
function queueState(b: PageBoxRead){ return b.parked ? cardState({ ...b, parked: false, state: null }) : cardState(b); }
// The visible row number and the durable ready-to-test display gate: kept here
// in step with card-logic.js, which the board and phone share but this typed
// page does not load.
// this page has no quick note of its own, but the numbering is the one quick
// notes attach by, so a change to it has to be carried into the quick note
// system as well: card-logic.js ticketNum, quickNoteRef and QUICK_NOTE_REF (the
// "card N" / "cN" parser) and quickNoteCard; server.py _post_quicknote_new and
// _post_quicknote_attach; parked/quick-note.js syncQuickNoteChip (the note
// chip). the quick note is hidden in this version and kept so it can come back
function ticketNum(id: unknown){
  const s = String(id == null ? "" : id);
  const m = /^m(\d+)$/.exec(s);
  if (m) return m[1];
  if (/^[0-9]/.test(s)) return s;
  return "";
}
function omniTicket(title: string | null){
  const match = /^Omni Ticket #([1-9]\d*)$/.exec(String(title == null ? "" : title));
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isSafeInteger(number)) return null;
  const variant = ((number - 1) % 3) + 1;
  return { number, variant, src: "/assets/ticket-" + variant + ".webp" };
}
// a picture the board could not hand over is never drawn: the browser would put
// its broken-image box there, and it never asks again by itself, since a row and
// a card keep this element for as long as the page is open. so it stays out of
// sight, asks again a little later a few times, and shows once it has loaded
const OMNI_ART_RETRY_MS = [4000, 12000, 30000];
function omniArtGuard(image: HTMLImageElement){
  let tries = 0;
  image.addEventListener("load", () => { image.style.display = ""; tries = 0; });
  image.addEventListener("error", () => {
    image.style.display = "none";
    if (tries >= OMNI_ART_RETRY_MS.length) return;
    setTimeout(() => {
      if (image.isConnected === false) return;
      const src = image.getAttribute("src");
      image.removeAttribute("src");
      image.src = src!;
    }, OMNI_ART_RETRY_MS[tries++]);
  });
}
function omniArt(info: OmniArt, cls: string){
  const image = h("img", cls);
  omniArtGuard(image);
  image.src = info.src;
  image.alt = "";
  image.draggable = false;
  image.dataset.variant = String(info.variant);
  image.setAttribute("aria-hidden", "true");
  return image;
}
function syncOmniCard(el: PageCard, b: PageBox){
  if (!el || !el.box || !el.titleEl) return null;
  const info = omniTicket(b && b.title);
  el.box.classList.toggle("omni-card", !!info);
  if (el.toc) el.toc.classList.toggle("omni-card", !!info);
  const head = el.titleEl.parentNode;
  let image = head && head.querySelector<HTMLImageElement>(".omni-card-art");
  if (!info){ if (image) image.remove(); return null; }
  if (!image){ image = omniArt(info, "omni-card-art"); head!.insertBefore(image, el.titleEl); }
  image.src = info.src;
  image.dataset.variant = String(info.variant);
  return info;
}
function appendOmniRowArt(row: HTMLElement, inner: HTMLElement, b: PageBox){
  const info = omniTicket(b && b.title);
  if (!info) return null;
  row.classList.add("omni-ticket");
  inner.appendChild(omniArt(info, "omni-art"));
  return info;
}
function testReady(b: PageBox | undefined){ return !!(b && b.testing) && queueState(b) === "yours"; }
// unfolding the ready-to-test fold, in step with card-logic.js, which says why:
// a click on the folded corner, or control+u on the selected card, asks the
// board to lower the marker. the sandbox asks the board for nothing
function foldHit(x: number, y: number, fold: number){ return fold > 0 && x >= 0 && y >= 0 && x <= fold && y <= fold; }
function onFold(row: HTMLElement, e: MouseEvent){
  if (!row || !row.classList.contains("testc")) return false;
  const r = row.getBoundingClientRect();
  const fold = parseFloat(getComputedStyle(row).getPropertyValue("--fold")) || 0;
  return foldHit(r.right - e.clientX, e.clientY - r.top, fold);
}
function unfoldTicket(id: string){
  if (MOCK) return Promise.resolve();
  return fetch("/testing?box=" + encodeURIComponent(id) + "&v=0", { method: "POST" })
    .catch(() => {}).then(() => poll());
}
// the strict await of the bar count and auto-select: pending vetoes it, and
// so does work in flight, claimed or registered; green outranks the ball
function awaitsYou(b: PageBox){
  const s = cardState(b);
  // done/parked and work-in-flight are all folded into the state; a still-new
  // card only awaits you when the ball sits with you, and pending vetoes the
  // strict await either way
  return (s === "yours" || (s === "new" && b.ball === "you")) && !(b.pending > 0);
}

// ---- the carousel: the workspace's other chats as a queue -----------------
// Front: chats the agent has addressed (yellow), newest first. Back: chats
// answered and waiting on the agent (green), the just-answered one last.
function poolOf(state: PageState){
  const w = curWs(state);
  return state.boxes.filter(b =>
    b.project === activeProject && b.id !== "q" && (!w || b.ws === w.id))
    .sort((a, b) => {
      // an untouched new card stays on top; the first send drops it into the
      // waiting group; anything green (in progress) sinks below all of that
      const g: (x: PageBox) => number = x => ({ "new": 0, yours: 1, queued: 2, working: 3, done: 4 } as Record<string, number>)[queueState(x)];
      if (g(a) !== g(b)) return g(a) - g(b);
      if (g(a) === 0) return (b.ts || 0) - (a.ts || 0);   // newest created on top
      if (g(a) === 1) return (b.agentTs || 0) - (a.agentTs || 0);   // newest agent reply on top
      return (a.ts || 0) - (b.ts || 0);                    // waiting and working: oldest first
    });
}

function carouselRow(state: PageState){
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

// the to-do box: same list as the rail's dots, earliest at the top, the ones
// nearer the goal at the bottom; either side can add, edit, cycle, or remove
function renderTodos(state: PageState){
  const list = document.getElementById("todolist")!;
  const w = curWs(state);
  const sig = w ? w.id + "|" + w.tasks.map(t => t.id + t.status + t.text).join(",") + "|" + selectedTask : "";
  if (list.dataset.sig === sig) return;
  list.dataset.sig = sig;
  list.textContent = "";
  if (!w) return;
  for (const t of w.tasks){
    const row = h("div", "todorow " + t.status + (t.id === selectedTask ? " sel" : ""));
    const dot = h("span", "tdot");
    dot.setAttribute("aria-label", "click to cycle status");
    dot.dataset.tip = "Cycle Status";
    dot.addEventListener("click", e => {
      e.stopPropagation();
      const next = { pending: "ongoing", ongoing: "done", done: "pending" }[t.status] || "ongoing";
      api("/ws/task?project=" + activeProject + "&ws=" + w.id + "&id=" + t.id + "&status=" + next);
    });
    const txt = h("span", "tdtext", t.text || "(unnamed)");
    txt.addEventListener("dblclick", e => {
      e.stopPropagation();
      inlineEdit(txt, t.text, v => v && api("/ws/task?project=" + activeProject + "&ws=" + w.id + "&id=" + t.id, v));
    });
    const x = h("button", "tdx", "✕");
    x.setAttribute("aria-label", "remove this to-do");
    x.dataset.tip = "Remove To-Do";
    x.addEventListener("click", e => {
      e.stopPropagation();
      api("/ws/task?project=" + activeProject + "&ws=" + w.id + "&id=" + t.id + "&del=1");
    });
    row.append(dot, txt, x);
    row.addEventListener("click", () => selectTask(t.id));
    list.appendChild(row);
  }
}

function shortAge(ts: number){
  if (!ts) return "";
  const sec = Date.now() / 1000 - ts;
  if (sec < 60) return "now";
  if (sec < 3600) return Math.floor(sec / 60) + "m";
  if (sec < 86400) return Math.floor(sec / 3600) + "h";
  return Math.floor(sec / 86400) + "d";
}
// a working row's slot carries the time the card has worked, as a clock ("0:00",
// "0:47", "1:05"), from the moment it turns green, as the board's and the phone's
// rows do, in place of the time since its last message. this page loads no
// card-logic.js, so CLOCK_BLINK_MS, greenClock, CLOCK_TEXT, colonLit, colonSync,
// clockText and spinBlink are copied from it character for character
// (tests/green-time-pages.test.cts keeps the two the same). it counts from the
// moment the board says the card turned green (its greenTs, which it moves back
// by the time the card has worked before, so the clock shows the time worked in
// all); a card the board gives no greenTs counts from when this page first drew it
// working. a card the board holds while only a dropped network keeps it
// green (greenStop) shows the same total standing still.
// one timer serves every clock and runs only while a green row is in the list and the
// list is on show (never in the page view, which keeps the list hidden): it wakes on each half second of the wall clock, writes the minutes
// that have turned and switches every colon on for the first half of the second and
// off for the second half, so the colons blink together, once a second, with no fade.
// nothing runs while the page is hidden; the clocks are written afresh as it comes back
const CLOCK_BLINK_MS = 500;   // the colon is on for the first half of each second and off for the second
let spinTimer: number | null = null, spinHooked = false;
const spinSeen = new Map<string, number>();     // card id -> when this page first drew it working, in seconds (no greenTs)
const spinGreen = new Map<string, number>();    // card id -> the greenTs its last reading carried
const spinStop = new Map<string, number>();     // card id -> the greenStop its last reading carried, while it is held
const spinColons = new Set<Element>();          // the colons drawn (clockText), which the timer switches
function spinNote(b: PageBox | null | undefined){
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
function greenClock(since: number | undefined, now: number){
  if (!since || !(since > 0)) return "";
  const sec = Math.max(0, now - since);
  const min = Math.floor(sec / 60);
  return Math.floor(min / 60) + ":" + String(min % 60).padStart(2, "0");
}
// a clock is drawn as its hours, a colon of its own and its minutes, so that the
// colon alone can blink (.colon.off in the style sheet) while the digits stay where
// they are; the colon keeps its room when it is off. a colon is drawn on or off as
// the colons already on the page are (colonLit, from the wall clock), so all of
// them blink together, whenever each was drawn, and the timer switches them all at
// once (spinBlink). the minutes and hours are written into their text nodes, so
// the colon is never drawn again when a minute turns. a time since the last message
// ("5m") is plain text.
// kept in step with card-logic.js, which this page does not load
const CLOCK_TEXT = /^(\d+):(\d\d)$/;
function colonLit(){ return Date.now() % 1000 < CLOCK_BLINK_MS; }
function colonSync(colon: Element){
  spinColons.add(colon);
  colon.classList.toggle("off", !colonLit());
}
function clockText(el: Element, text: string){
  const clock = CLOCK_TEXT.exec(text);
  if (!clock){
    if (el.firstElementChild || el.textContent !== text) el.textContent = text;
    return;
  }
  const colon = el.firstElementChild;
  if (colon && colon.classList.contains("colon") && el.childNodes.length === 3){
    const hours = colon.previousSibling as Text, minutes = colon.nextSibling as Text;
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
// what a green row's slot shows: the time it has worked
function spinGlyph(id: string){
  const now = Date.now() / 1000;
  if (!spinGreen.has(id) && !spinSeen.has(id)) spinSeen.set(id, now);
  return greenClock(spinGreen.get(id) || spinSeen.get(id), spinStop.get(id) || now);
}
// the list on show: the page not hidden and not in the page view, whose sheet keeps the
// list's stage display:none (body.docview #stage), so no timer runs behind a list nobody sees
function spinListShown(){ return !document.hidden && !document.body.classList.contains("docview"); }
function spinTick(){
  spinTimer = null;
  const rows = spinListShown() ? document.querySelectorAll("#tiklist .trow.working") : [];
  if (!rows.length) return;
  for (const r of rows){
    const age = r.querySelector(".tage");
    if (age) clockText(age, spinGlyph(r.dataset.id!));
  }
  spinBlink();
  spinTimer = setTimeout(spinTick, CLOCK_BLINK_MS - Date.now() % CLOCK_BLINK_MS);
}
function syncSpinner(){
  if (!spinHooked){ spinHooked = true; document.addEventListener("visibilitychange", syncSpinner); }
  const run = spinListShown() && !!document.querySelector("#tiklist .trow.working");
  if (run && spinTimer == null) spinTimer = setTimeout(spinTick, CLOCK_BLINK_MS - Date.now() % CLOCK_BLINK_MS);
  else if (!run && spinTimer != null){ clearTimeout(spinTimer); spinTimer = null; }
  if (!run) return;
  for (const r of document.querySelectorAll("#tiklist .trow.working")){
    const age = r.querySelector(".tage");
    if (age) clockText(age, spinGlyph(r.dataset.id!));
  }
  spinBlink();
}
// the light that crosses a working row crosses it once, when its card turns green while
// the page is open: a card green at the list's last draw plays none, so a row drawn again
// (every minute, as its age turns), a card already green when the page loads and a
// project switched to play none
let greenBefore: Set<string> | null = null;   // the cards green at the list's last draw; null before its first
function renderCarousel(state: PageState){
  const tik = document.getElementById("tiklist")!;
  const chips = document.getElementById("chips")!;
  const w = curWs(state);
  const all = poolOf(state);    // every chat of the workspace, grouped and sorted
  // each card's green date as the board gives it now, whether or not its row is drawn again
  for (const b of all) spinNote(b);
  const held = new Set(state.boxes.map(b => b.id));
  for (const id of [...spinGreen.keys()]) if (!held.has(id)) spinGreen.delete(id);
  // the cards that work now, in every project: a card that stops is forgotten, so it counts from the start the next time it works
  const greenNow = new Set(state.boxes.filter(b => { const s = queueState(b);
    return s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working"); }).map(b => b.id));
  for (const id of [...spinSeen.keys()]) if (!greenNow.has(id)) spinSeen.delete(id);
  // this project's own tab, never the last project's: the buttons and the rows
  // below are drawn from the one read
  const view = curView();
  paintViewTabs();
  // panel tab from the one state: done -> done, parked -> deferred, else doing
  const pool = all.filter(b => { const s = cardState(b);
    return view === "done" ? s === "done" : view === "deferred" ? s === "parked" : (s !== "done" && s !== "parked"); });
  // no agent's name is drawn on a ticket (20261130), so neither the lane's agent nor a card's is in it
  const sig = view + "|" +
              pool.map(b => b.id + b.ball + (b.writing ? "w" : "") + (b.bg ? "g" : "") + (b.done ? "d" : "") + b.pending +
                      ((seenReplies[b.id] || 0) >= (b.agentTs || 0) ? "r" : "") +
                      (b.id === selectedId ? "!" : "") + (b.task || "") + b.title +
                      // the marker rides the signature so a mark or a clear
                      // repaints the row
                      (testReady(b) ? "T" : "") +
                      Math.floor((Date.now() / 1000 - (b.agentTs || 0)) / 60)).join(",") +
              "|" + selectedTask;
  if (tik.dataset.sig !== sig){
    tik.dataset.sig = sig;
    // ordinary polls must not pull a manually scrolled list back to the
    // selected row; only a selection new to this rendered list is revealed
    const selectedBefore = tik.querySelector<HTMLElement>(".trow.on")?.dataset.id;
    // remember where each row sat, so survivors glide instead of teleporting
    const oldPos: Record<string, number> = {};
    for (const prev of tik.children as HTMLCollectionOf<HTMLElement>) if (prev.dataset && prev.dataset.id) oldPos[prev.dataset.id] = prev.getBoundingClientRect().top;
    tik.textContent = "";
    for (const b of pool){
      const s = queueState(b);   // working covers claimed and a worker's job behind it
      // quirks kept: a claimed done row still pulses, and an untouched row
      // falls in with yours or queued by where the ball sits
      const busy = s === "working" || (s === "done" && cardState({ ...b, done: false, parked: false, state: null }) === "working");
      const seenTs = seenReplies[b.id] || 0;
      const isYours = s === "yours" || (s === "new" && b.ball === "you");
      const isMatch = selectedTask && b.task === selectedTask;
      const isTest = testReady(b);
      const r = h("div", "trow" + (b.id === selectedId ? " on" : "") +
                  (busy ? " working" + (greenBefore !== null && !greenBefore.has(b.id) ? " sweep" : "") : "") +
                  (s === "yours" && seenTs >= (b.agentTs || 0) ? " seen" : "") +
                  (isYours ? " yours" : "") +
                  (s === "queued" || (s === "new" && b.ball !== "you") ? " queuedc" : "") +
                  (s === "done" && !busy ? " donec" : "") +
                  (isMatch ? " match" : "") +
                  (isTest ? " testc" : ""));
      const inner = h("div", "trowin");
      const omni = appendOmniRowArt(r, inner, b);
      const ttl = h("div", "ttl", b.title);
      inner.appendChild(ttl);
      const meta = h("div", "tmeta");
      const ageSpan = h("span", "tage");
      clockText(ageSpan, busy ? spinGlyph(b.id) : shortAge(b.agentTs));
      meta.appendChild(ageSpan);   // no agent's name is drawn on a ticket, as on the board and the phone
      inner.appendChild(meta);
      r.appendChild(inner);
      r.dataset.id = b.id;
      // a click on the folded corner unfolds the ticket and leaves the selection
      // where it is; anywhere else on the row opens the card
      r.addEventListener("click", e => { if (isTest && onFold(r, e)) unfoldTicket(b.id); else select(b.id); });
      tik.appendChild(r);
    }
    if (!pool.length) tik.appendChild(h("div", "tempty", view === "done" ? "no done chats yet" : view === "deferred" ? "no deferred chats yet" : "no open chats here"));
    // surviving rows glide to their new spots, the 220ms rise of the sister
    // board, instead of teleporting on every re-sort
    for (const row of tik.children as HTMLCollectionOf<HTMLElement>){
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
    if (selectedBefore !== selectedId)
      tik.querySelector(".trow.on")?.scrollIntoView({ block: "nearest" });
  }
  // chips spring up above the panel: green while its agent works, yellow
  // while the ticket awaits input; click jumps there
  // quirk kept: the claim and the ball alone gate a chip; bg does not open
  // one, but it turns an open chip green: work in flight outranks the ball
  // gate kept: the live claim (writing, not bg) and the ball alone open a chip,
  // a distinction the collapsed state can't draw. the color, though, is the one
  // state: green while working (a claim or a live bg job), else yellow
  const need = pool.filter(b => cardState(b) !== "done" && (b.writing || b.ball === "you"));
  const chipColor: (b: PageBox) => string = b => queueState(b) === "working" ? "g" : "y";
  const csig = need.map(b => b.id + chipColor(b)).join(",");
  if (chips.dataset.sig !== csig){
    chips.dataset.sig = csig;
    chips.textContent = "";
    const MAXCHIPS = 8;
    for (const b of need.slice(0, MAXCHIPS)){
      const c = h("span", "chip " + chipColor(b));
      c.title = b.title;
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
  syncSpinner();
  greenBefore = greenNow;
}

function ord(n: number){ return n + ({1:"st",2:"nd",3:"rd"}[n % 10 > 3 || [11,12,13].includes(n % 100) ? 0 : n % 10] || "th"); }

// The caret installs this callback below. If a data update actually moves or
// restyles the focused editor, hand that change to the same event-driven queue.
function focusedCaretContext(){
  const active = document.activeElement as FocusedElement | null;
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
// a 401 is the board's lock refusing this window, as on the board (index.html
// lockRefused). It is no reading, so it is thrown rather than drawn, and the
// window goes to / once: the board answers an open of / with its own page
// saying to open the board in the Facilitator app, and an open of /page with
// the bare refusal, so this page is not opened again. The mark kept for this
// tab stops a refused window from going round, and the next good reading lets
// it go
const LOCK_RELOAD_MARK = "facilitator-lock-reload";
function lockRefused(){
  try {
    if (!sessionStorage.getItem(LOCK_RELOAD_MARK)){
      sessionStorage.setItem(LOCK_RELOAD_MARK, "1");
      location.replace("/");
    }
  } catch (e) {}
  return new Error("the board's lock refused this window");
}
async function lockChecked(answer: Response){
  if (answer.status === 401) throw lockRefused();
  if (answer.ok) try { sessionStorage.removeItem(LOCK_RELOAD_MARK); } catch (e) {}
  return answer.json();
}
let pollFails = 0;
// when the first of the readings in a row that were not answered failed (0 once one is answered), and how
// long the board must have been silent from then before the banner says so: as on the board, which loads
// card-logic.js (AWAY_MS there), longer than a planned restart takes, about 4.4 s at most
let pollFailedAt = 0;
const AWAY_MS = 5000;
// the fetch and the render each get their own try, as on the board and the
// phone: the banner is for a server that did not answer, and nothing else
async function poll(){
  noteDoing("poll");
  let state: BoardState;
  try {
    state = await lockChecked(await fetch("/state"));
  } catch (e) {
    if (!pollFailedAt) pollFailedAt = Date.now();
    if (++pollFails >= 3 && Date.now() - pollFailedAt >= AWAY_MS){   // the server itself, distinct from listener-offline
      document.body.classList.add("offline");
      document.getElementById("offline")!.textContent =
        "Your board isn't answering. Until it does, a message you send will not go through; its words stay on the card to send again.";
    }
    return;
  }
  pollFails = 0;
  pollFailedAt = 0;
  noteDoing("render");
  try {
    if (!validateActiveProject(state)) return;
    // the settings have a revision of their own; another window's changes
    // are read when it moves
    if (settingsStore.notice) settingsStore.notice(state.settingsRev);
    const caretBefore = focusedCaretContext();
    if (!lastState) build(state);
    apply(state);
    lastState = state;
    const caretAfter = focusedCaretContext();
    if (caretBefore && caretAfter && caretBefore.editor === caretAfter.editor &&
        (caretBefore.left !== caretAfter.left || caretBefore.top !== caretAfter.top ||
         caretBefore.width !== caretAfter.width || caretBefore.height !== caretAfter.height ||
         caretBefore.font !== caretAfter.font)) queueFatCaret();
  } catch (e) {
    if (typeof reportProblem === "function") reportProblem("render", e);
  }
}

// the grid compass: arrow keys when not typing (Esc leaves the input), and
// the quiet on-page arrows
addEventListener("keydown", e => {
  if (!FOCUS) return;
  if (e.ctrlKey && !e.metaKey && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")){
    // control+shift+arrows: previous/next card, in and out of the text box
    // (moved off command+shift+arrows, which natively selects to line ends)
    e.preventDefault();
    nav(e.key === "ArrowLeft" ? -1 : 1, 0, { focus: true });
    return;
  }
  if (e.ctrlKey && !e.metaKey && e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")){
    // control+shift+up/down, the sibling pair: the selected card's older
    // replies and back toward live, in and out of the text box
    e.preventDefault();
    histStep(e.key === "ArrowUp" ? 1 : -1);
    return;
  }
  // command+z and control+z are left to the text box: undo is the editor's, and
  // this page has no key of its own on that chord
  if (e.metaKey && (e.key === "t" || e.key === "T")){   // command+T: new card, input focused
    e.preventDefault();
    if (MOCK) return;   // the sandbox never creates a real card
    if (!projectReady) return;
    if (draft) return;   // a choosing tab has no lane to put a card in yet
    fetch("/create?project=" + activeProject + "&src=page-key", { method: "POST" })
      .then(x => x.json())
      .then(r => { if (r?.id){ localStorage.setItem("focusbox", r.id); poll(); } })
      .catch(() => {});
    return;
  }
  if (e.metaKey && /^[1-9]$/.test(e.key) && lastState){   // command+number jumps tabs
    const projects = LOCKED ? [LOCKED] : rowsOf(lastState);
    const lane = projects[+e.key - 1];
    if (lane){ e.preventDefault(); setTab(lane); }
    return;
  }
  const t = e.target as FocusedElement | null;
  const typing = t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable);
  if (e.ctrlKey && !e.shiftKey && !e.metaKey && !e.altKey && !e.repeat && !e.isComposing &&
      !e.defaultPrevented && (e.key === "u" || e.key === "U")){
    // control+u: the selected card's ready-to-test ticket unfolds, from where
    // nothing is typed or from that card's own text box, as on the board
    const b = lastState?.boxes.find(x => x.id === selectedId);
    if ((!typing || t === els[selectedId!]?.ta) && testReady(b)){ e.preventDefault(); unfoldTicket(selectedId!); }
    return;
  }
  if (typing){ if (e.key === "Escape") t.blur(); return; }
  if (e.altKey && e.shiftKey && e.key.startsWith("Arrow") && dragEnabled){
    // option+shift+arrows: resize the box under the mouse by one grid cell,
    // sizes snapped to whole cells, never under four, and remembered like
    // dragged positions
    const el = document.elementFromPoint(mouse.x, mouse.y)?.closest<HTMLElement>(REGION_SEL);
    if (el){
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dw = e.key === "ArrowRight" ? GRID : e.key === "ArrowLeft" ? -GRID : 0;
      const dh = e.key === "ArrowDown" ? GRID : e.key === "ArrowUp" ? -GRID : 0;
      const w = Math.max(4 * GRID, Math.round((r.width + dw) / GRID) * GRID);
      const h = Math.max(4 * GRID, Math.round((r.height + dh) / GRID) * GRID);
      el.style.width = w + "px"; el.style.height = h + "px";
      settingsStore.setItem("size." + activeProject + "." + regionId(el), JSON.stringify({ w, h }));
      return;
    }
  }
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];   // up/down freed; cmd+number switches projects
  if (d && !DOC){ e.preventDefault(); nav(d[0], d[1]); }   // left and right do nothing in the document view
});
{
  // each button writes the view of the project being looked at, and nothing
  // else: another project keeps whatever view was chosen for it, and one that
  // has never been given a view opens on doing
  const setView: (v: string) => void = v => {
    if (!setTicketViewOf(activeProject, v)) return;
    paintViewTabs();
    if (lastState) apply(lastState);
  };
  document.getElementById("tv-todo")!.addEventListener("click", () => setView("todo"));
  document.getElementById("tv-deferred")!.addEventListener("click", () => setView("deferred"));
  document.getElementById("tv-done")!.addEventListener("click", () => setView("done"));
}
document.getElementById("nleft")!.addEventListener("click", () => nav(-1, 0));
document.getElementById("nright")!.addEventListener("click", () => nav(1, 0));
document.getElementById("nup")!.addEventListener("click", () => nav(0, -1));
document.getElementById("ndown")!.addEventListener("click", () => nav(0, 1));

{
  const pick = document.getElementById<HTMLInputElement>("bgpick")!;
  const saved = settingsStore.getItem("bgcolor") || globalThis.BOARD_BGCOLOR_DEFAULT;
  if (saved){ document.body.style.setProperty("--paper", saved); pick.value = saved; }
  pick.addEventListener("input", () => {
    document.body.style.setProperty("--paper", pick.value);
    settingsStore.setItem("bgcolor", pick.value);
  });
}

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
function fitStage(){
  if (!FOCUS) return;
  const stage = document.getElementById("stage");
  if (!stage) return;
  const bar = 41, DW = 1440, DH = 900;
  const availH = innerHeight - bar;
  // fixed size, never scaled: center it, and only scale DOWN if the window is
  // smaller than the app so nothing is lost; elements keep their size otherwise
  // fixed size, never scaled: the app is a locked rectangle, centered. The
  // elements inside never resize; a smaller window just shows less of it.
  const tx = Math.max(0, (innerWidth - DW) / 2);
  const ty = Math.max(0, (availH - DH) / 2);
  stage.style.transform = `translate(${tx}px, ${ty}px)`;
  // slide the window-wide star field so its phase matches the stage's origin,
  // half a step back so its stars land on the steps (the star field's rule)
  document.body.style.backgroundPosition =
    `calc(${tx}px - var(--step) / 2) calc(${bar + ty}px - var(--step) / 2)`;
}
addEventListener("resize", fitStage);

// the copy button on fenced blocks: one click puts the block's text on the
// clipboard; the icon is the standard two-sheets copy glyph, drawn inline
const COPY_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const COPIED_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 10 18.5 20 6"/></svg>';
document.addEventListener<"click", Targeted<PointerEvent>>("click", e => {
  const b = e.target.closest?.(".copybtn");
  if (!b) return;
  e.stopPropagation();
  const code = b.parentElement!.querySelector("code");
  navigator.clipboard.writeText(code ? code.textContent : "").then(() => {
    b.innerHTML = COPIED_ICON;
    setTimeout(() => { b.innerHTML = COPY_ICON; }, 1200);
  }).catch(() => {});
});
// the download button on a picture: one click saves the picture
document.addEventListener<"click", Targeted<PointerEvent>>("click", e => {
  const b = e.target.closest?.(".dlbtn");
  if (!b) return;
  e.stopPropagation();
  CardMarkdown.downloadPicture(b);
});
fitStage();

{
  const ta = document.getElementById<HTMLInputElement>("todoadd")!;
  ta.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter"){
      const v = ta.value.trim();
      if (!v) return;
      const w = lastState && curWs(lastState);
      if (!w) return;
      ta.value = "";
      api("/ws/task?project=" + activeProject + "&ws=" + w.id, v);
    }
  });
}

// every region on the canvas moves: hold Option and drag; positions snap to
// the star lines and persist per project. the step and the lines are the
// board's (index.html), so a place either page saves is on the other's lines
const GRID = 1440 * 0.008 / 2;     // one step on the stage, half the star pitch
const onStar: (v: number) => number = v => Math.round((v - GRID) / GRID) * GRID + GRID;   // nearest star line
const REGION_SEL = "main, #clockbox, #rail, #tickets, #magic1, #magic2, #todobox, #goalbox";
function regionId(el: Element){ return el.tagName === "MAIN" ? "main" : el.id; }
function applySavedLayout(){
  if (!projectReady) return;
  for (const el of document.querySelectorAll<HTMLElement>(REGION_SEL)){
    const saved = dragEnabled ? settingsStore.getItem("pos." + activeProject + "." + regionId(el)) : null;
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
    const sz = dragEnabled ? settingsStore.getItem("size." + activeProject + "." + regionId(el)) : null;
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
}
let dragging: RegionDrag | null = null;
let dragEnabled = true;    // hold Option and drag a box to move it; snaps to the grid
const mouse = { x: 0, y: 0 };   // the resize hotkey targets the box under the cursor
addEventListener("pointermove", e => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener<"pointerdown", Targeted<PointerEvent>>("pointerdown", e => {
  if (!FOCUS || !dragEnabled || !e.altKey) return;
  const el = e.target.closest<HTMLElement>(REGION_SEL);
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
  dragging.x = Math.max(GRID, onStar(e.clientX - dragging.dx - dragging.sx));
  dragging.y = Math.max(GRID, onStar(e.clientY - dragging.dy - dragging.sy));
  dragging.el.style.left = dragging.x + "px";
  dragging.el.style.top = dragging.y + "px";
});
addEventListener("pointerup", () => {
  if (!dragging) return;
  settingsStore.setItem("pos." + activeProject + "." + regionId(dragging.el),
    JSON.stringify({ x: dragging.x, y: dragging.y }));
  document.body.classList.remove("dragging");
  dragging = null;
});

// the pencil: on-canvas edit mode. while it is on, a plain drag moves a
// region and the small squares on its edges resize it; everything snaps to
// the same star grid and saves under the same keys as the option gestures,
// which keep working in both modes
let editMode = false;
let editPending: RegionPress | null = null;    // pointerdown seen; becomes a drag only after real movement
let sizing: RegionSizing | null = null;
let squelchClick = false;  // a drag just ended; swallow the click it produced
const handleLayer = document.createElement("div");
handleLayer.id = "edithandles";
document.getElementById("stage")!.appendChild(handleLayer);
let handleItems: RegionHandle[] = [];
let handleRaf = 0;
const HANDLE_CURSOR: Record<string, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize",
  sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
function setEditMode(on: boolean){
  if (!FOCUS) return;
  editMode = on;
  document.body.classList.toggle("editmode", on);
  if (on){
    buildHandles();
    trackHandles();
  } else {
    cancelAnimationFrame(handleRaf);
    handleLayer.textContent = "";
    handleItems = [];
    editPending = null;
    sizing = null;
  }
}
document.getElementById("editbtn")!.addEventListener("click", () => setEditMode(!editMode));

// ---- settings --------------------------------------------------------------
// the page's own choices for this browser, one panel off the bar. it opens on
// the mark, closes on the next click outside it or on escape, and every row in
// it writes straight through to the thing it names
{
  const wrap = document.getElementById("setwrap")!;
  const btn = document.getElementById("setbtn")!;
  const panel = document.getElementById("setpanel")!;
  const format = document.getElementById<HTMLInputElement>("setformat")!;
  const isOpen = () => document.body.classList.contains("setopen");
  // the panel stands outside the bar, so it is seated under the mark rather
  // than hung off it: the mark's own box is where it belongs, and reading that
  // box means no number here has to know what else is in the bar
  const seat = () => {
    const at = btn.getBoundingClientRect();
    const room = document.documentElement.clientWidth;
    panel.style.top = Math.round(at.bottom + 9) + "px";
    panel.style.right = Math.max(6, Math.round(room - at.right)) + "px";
  };
  const shut = () => {
    document.body.classList.remove("setopen");
    wrap.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
  };
  format.checked = ComposeFormat.enabled();
  format.addEventListener("change", () => ComposeFormat.setEnabled(format.checked));
  ComposeFormat.onChange(on => { format.checked = on; });
  btn.addEventListener("click", e => {
    e.stopPropagation();
    const open = !isOpen();
    document.body.classList.toggle("setopen", open);
    wrap.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open){ format.checked = ComposeFormat.enabled(); seat(); }
  });
  document.addEventListener<"click", Targeted<PointerEvent, Node>>("click", e => {
    if (isOpen() && !wrap.contains(e.target) && !panel.contains(e.target)) shut();
  });
  document.addEventListener("keydown", e => { if (e.key === "Escape") shut(); });
  addEventListener("resize", () => { if (isOpen()) seat(); });
}
// the editor the typed formatting is drawn with is fetched once, early, so the
// row is already wearing it by the time anybody types in it
ComposeFormat.preload();
function buildHandles(){
  handleLayer.textContent = "";
  handleItems = [];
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
  }
}
// handles chase the boxes every frame, so they stay glued through drags,
// resizes and content changes without hooking any other code path
function trackHandles(){
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  for (const it of handleItems){
    const r = it.el.getBoundingClientRect();
    if (!r.width && !r.height){ it.hd.style.display = "none"; continue; }
    it.hd.style.display = "";
    const x = it.dir.includes("w") ? r.x : it.dir.includes("e") ? r.x + r.width : r.x + r.width / 2;
    const y = it.dir.includes("n") ? r.y : it.dir.includes("s") ? r.y + r.height : r.y + r.height / 2;
    it.hd.style.left = (x - sr.x - 4.5) + "px";
    it.hd.style.top = (y - sr.y - 4.5) + "px";
  }
  handleRaf = requestAnimationFrame(trackHandles);
}
function beginSize(e: PointerEvent, el: Element, dir: string){
  if (!editMode || e.button !== 0) return;
  e.preventDefault();   // keeps the grab from focusing or selecting anything
  e.stopPropagation();
  const r = el.getBoundingClientRect();
  const sr = document.getElementById("stage")!.getBoundingClientRect();
  sizing = { el, dir, px: e.clientX, py: e.clientY,
    left: r.x - sr.x, top: r.y - sr.y, w: r.width, h: r.height,
    // the far edges, snapped: a west or north pull anchors on these
    right: onStar(r.x - sr.x + r.width), bottom: onStar(r.y - sr.y + r.height),
    moved: false };
}
addEventListener("pointermove", e => {
  if (!sizing) return;
  const s = sizing;
  const dx = e.clientX - s.px, dy = e.clientY - s.py;
  // widths and heights stay whole cells, never under four; a west or north
  // pull moves the origin to a star line and keeps the far edge pinned
  let w = Math.max(4 * GRID, Math.round((s.w + (s.dir.includes("e") ? dx : 0)) / GRID) * GRID);
  let h = Math.max(4 * GRID, Math.round((s.h + (s.dir.includes("s") ? dy : 0)) / GRID) * GRID);
  if (s.dir.includes("w")){
    const left = Math.min(Math.max(GRID, onStar(s.left + dx)), s.right - 4 * GRID);
    w = s.right - left;
    s.el.style.left = left + "px";
    s.x = left;
  }
  if (s.dir.includes("n")){
    const top = Math.min(Math.max(GRID, onStar(s.top + dy)), s.bottom - 4 * GRID);
    h = s.bottom - top;
    s.el.style.top = top + "px";
    s.y = top;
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
  if (s.x != null || s.y != null){
    // a moved origin must be saved too or the resize half-reverts on reload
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
  // hand the gesture to the option-drag machinery above: same snap, same save
  dragging = { el: p.el, dx: p.dx, dy: p.dy, sx: p.sx, sy: p.sy,
    x: onStar(p.px - p.dx - p.sx), y: onStar(p.py - p.dy - p.sy) };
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

// ---- the fat caret --------------------------------------------------------
// a terminal style block cursor stands in for the native caret on every
// typing surface: card reply boxes, the title while naming, the to-do input
// and the document view. its left edge sits exactly on the
// insertion point. a visible character sets the block's width from the same
// rendered text; empty positions keep the established half-em cell.
{
  const bar = document.createElement("div");
  bar.id = "fatcaret";
  document.body.appendChild(bar);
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
  // rather than written down, so wrapping in the mirror matches the field
  function gutterWidth(el: HTMLElement, cs: CSSStyleDeclaration){
    const g = el.offsetWidth - el.clientWidth
            - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    return g > 0 ? g : 0;
  }

  // offsetWidth is an integer, but flex layout routinely gives a field a
  // fractional border-box width. Losing that fraction can put the mirror just
  // across a wrap boundary and move a whole trailing word to the wrong line.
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
  let markRe: RegExp | null = null;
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
    const nextCp = text.codePointAt(end);
    if (firstCp >= 0x1F1E6 && firstCp <= 0x1F1FF &&
        nextCp! >= 0x1F1E6 && nextCp! <= 0x1F1FF) end += cpSize(nextCp!);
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

  function rangeAdvance(rg: Range, line?: { top: number; bottom: number } | null){
    const rects = Array.from(rg.getClientRects())
      .filter(r => r.width > 0 && r.height > 0);
    if (rects.length !== 1) return null;
    const rect = rects[0];
    if (line && !(rect.top < line.bottom && rect.bottom > line.top)) return null;
    const width = rect.width;
    return Number.isFinite(width) && width > 0 ? width : null;
  }

  // Read the advance from a DOM Range in the actual laid-out text. This keeps
  // font fallback, kerning, variable-font axes, letter spacing, zoom and tab
  // stops in the browser's hands instead of duplicating them in a width table.
  function textAdvance(node: Node | null, from: number, text: string){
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

  function editableAdvance(root: Node, caret: Range, line: { top: number; bottom: number } | null){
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

  let cur: CaretHost | null = null, isField = false;
  const trackable: (el: FocusedElement) => CaretHost | null = el => {
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === "TEXTAREA") return el;
    if (el.tagName === "INPUT") return (el.type === "text" || el.type === "search") ? el : null;
    return el.closest<HTMLElement>("[contenteditable]");
  };

  // textarea and input path: rebuild the mirror with the field's font, box
  // and wrap rules, text up to the caret, then read the marker's spot
  function fieldCaret(el: CaretHost): CaretBox | null{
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
      if (rest) width = textAdvance(mark.firstChild, 0,
                                    graphemeAt(el.value!, el.selectionStart));
    }
    if (width) width *= rangeScaleX;
    const m = fmetrics(cs);
    // the baseline is the marker's inline box top plus the font's ascent
    return { x: r.left + (kr.left - mr.left) * rangeScaleX
                     - el.scrollLeft * fieldScaleX,
             base: r.top + (kr.top - mr.top) - el.scrollTop + m.asc,
             fs: parseFloat(cs.fontSize), fbA: m.fbA, fbD: m.fbD,
             width, scaleX: fieldScaleX, clip: r };
  }

  // contenteditable path: a collapsed range reports the caret box directly
  function ceCaret(el: HTMLElement): CaretBox{
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    const m = fmetrics(cs);
    const er = el.getBoundingClientRect();
    const scaleX = el.offsetWidth ? er.width / el.offsetWidth : 1;
    const sel = getSelection()!;
    if (sel.rangeCount){
      const rg = sel.getRangeAt(0);
      const rr = rg.getBoundingClientRect();
      if (rr.height) return { x: rr.left, base: rr.top + m.asc, fs, fbA: m.fbA, fbD: m.fbD,
                              capH: m.capH, width: editableAdvance(el, rg, rr),
                              scaleX, clip: er };
    }
    // an empty editable gives a zero rect; park the block at the field's
    // start, on the baseline the strut line box will give the first letter
    const r = er;
    return { x: r.left, base: r.top + (r.height - m.boxH) / 2 + m.asc, fs,
             fbA: m.fbA, fbD: m.fbD, capH: m.capH, scaleX, clip: r };
  }

  let raf = 0, px = 0, py = 0;
  function place(){
    raf = 0;
    if (!cur || !cur.isConnected){ cur = null; bar.classList.remove("on"); return; }
    const collapsed = isField ? cur.selectionStart === cur.selectionEnd : getSelection()!.isCollapsed;
    if (!collapsed){ bar.classList.remove("on"); return; }   // a selection marks its own spot
    const c = isField ? fieldCaret(cur) : ceCaret(cur);
    if (!c){ bar.classList.remove("on"); return; }
    // A visible grapheme supplies its rendered advance. Spaces and tabs work
    // when the browser gives their range a usable width; empty positions, line
    // endings and zero-size text keep the accepted half-em cell. This changes
    // only the fixed overlay; the editor and its text never move.
    const bw = Number.isFinite(c.width) && c.width! > 0
      ? c.width! : c.fs * 0.5 * (c.scaleX || 1);
    let bh, y;
    if (!isField && cur.classList.contains("title")){
      bh = c.capH! + 1;   // one pixel of optical overshoot above the caps
      y = c.base - bh;
    } else {
      // text boxes: 1.1em centered on the glyph band, the accepted look;
      // the font's full bounding cell read too tall here
      bh = c.fs * 1.1;
      y = c.base - c.fbA! + (c.fbA! + c.fbD! - bh) / 2;
    }
    // a caret scrolled out of the field's box must not hover over other ui
    if (y + bh < c.clip.top - 1 || y > c.clip.bottom + 1 ||
        c.x + bw < c.clip.left - 1 || c.x > c.clip.right + 5){
      bar.classList.remove("on"); return;
    }
    bar.style.left = c.x + "px";
    bar.style.top = y + "px";
    bar.style.width = bw + "px";
    bar.style.height = bh + "px";
    if (!bar.classList.contains("on") || c.x !== px || y !== py){
      // restart the blink so the block lands solid, the way a native caret does
      bar.classList.remove("on"); void bar.offsetWidth; bar.classList.add("on");
      px = c.x; py = y;
    }
  }
  const queue = () => { if (!raf) raf = requestAnimationFrame(place); };
  queueFatCaret = queue;

  document.addEventListener<"focusin", Targeted<FocusEvent, FocusedElement>>("focusin", e => {
    const el = trackable(e.target);
    if (cur && cur !== el) cur.classList.remove("fc-hide");
    cur = el;
    isField = !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT");
    if (cur) cur.classList.add("fc-hide");
    queue();
  });
  document.addEventListener("focusout", () => {
    if (cur) cur.classList.remove("fc-hide");
    cur = null; queue();
  });
  document.addEventListener("selectionchange", queue);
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

// ---- the document view ----------------------------------------------------
// the lane the board would show, drawn as one scrolling typed page: an
// outline on the left, the chats as sections in the middle, typing as the
// only control. nothing below runs unless DOC is on.

// tasks have no route of their own: they are kept with the board's settings
// (board-settings.js), so they are the board's and not one browser's, and
// survive the board moving to another port. every task read and write goes
// through this one object; a route of their own would change only load and save.
const docTasks: DocTaskStore = {
  key(lane){ return "doc.tasks." + lane; },
  load(lane){
    if (MOCK) return docMockTasks;   // the sandbox holds its tasks in memory, never in the real key
    try {
      const raw: Partial<DocTask>[] = JSON.parse(settingsStore.getItem(this.key(lane)) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter(t => t && typeof t.title === "string")
        .map(t => ({ id: String(t.id || ""), title: t.title!,
                     boxes: Array.isArray(t.boxes) ? t.boxes.map(String) : [] }));
    } catch (e) { return []; }
  },
  save(lane, list){
    if (MOCK){ docMockTasks = list; return; }   // memory only; a reload resets the sandbox
    try { settingsStore.setItem(this.key(lane), JSON.stringify(list)); } catch (e) {}
  },
};

const docEls: Record<string, DocParts> = {};        // box id -> the section's parts, so a poll never rebuilds a line being typed in
const docHeads: Record<string, HTMLElement> = {};      // task key -> the heading line drawn in the document flow
let docSel: string | null = null;        // the section the arrows and plain typing land on

// the lane's chats in the state's own order: creation order, and a reply
// never moves one
function docPool(state: PageState){
  const w = curWs(state);
  return state.boxes.filter(b => b.project === activeProject && b.id !== "q" && (!w || b.ws === w.id));
}
// the three pages read the one card state, same as the board's tabs, and the
// same per-project choice the board's list is drawn from
function docPage(state: PageState){
  const view = curView();
  return docPool(state).filter(b => {
    const s = cardState(b);
    return view === "done" ? s === "done"
         : view === "deferred" ? s === "parked"
         : (s !== "done" && s !== "parked");
  });
}
function docDot(b: PageBox){
  const s = cardState(b);
  return s === "done" ? "d-green" : (s === "parked" || s === "queued") ? "d-grey" : "d-yellow";
}

// the typed structure of the page, read once and drawn twice: the document
// shows it as headings with sections under them, the outline mirrors it as
// headings with rows. chats made before any heading come first, ungrouped.
function docStructure(state: PageState){
  const rows = docPage(state);
  const tasks = docTasks.load(activeProject);
  const filed = new Map<string, number>();
  tasks.forEach((t, i) => t.boxes.forEach(id => filed.set(id, i)));
  // an old stored task can carry no id, so the position stands in for one
  const groups = tasks.map<DocGroup>((t, i) => ({ key: t.id || "t" + i, title: t.title,
                                        boxes: t.boxes, rows: [] }));
  const loose: PageBox[] = [];
  for (const b of rows){
    const i = filed.get(b.id);
    if (i != null && groups[i]) groups[i].rows.push(b);
    else loose.push(b);
  }
  return { groups, loose };
}

function docSelect(id: string | null, opts?: { quiet?: boolean }){
  docSel = id;
  if (els[id!]) select(id!);   // the reply-history walk reads the board's own selection
  for (const k of Object.keys(docEls)) docEls[k].sec.classList.toggle("on", k === id);
  for (const r of document.querySelectorAll<HTMLElement>("#docoutline .docrow"))
    r.classList.toggle("on", r.dataset.id === id);
  const sec = docEls[id!] && docEls[id!].sec;
  if (sec && !opts?.quiet) sec.scrollIntoView({ block: "nearest" });
}

function docWalk(dir: number){
  if (!lastState) return;
  // the arrows follow the page as it reads, headings and all
  const st = docStructure(lastState);
  const list = st.loose.concat(...st.groups.map(g => g.rows));
  if (!list.length) return;
  const i = list.findIndex(b => b.id === docSel);
  const pick = list[Math.min(Math.max(i + dir, 0), list.length - 1)] || list[0];
  docSelect(pick.id);
}

// the walk through older replies writes into the hidden board card; carry it
// across so the document shows the step
function docMirrorReply(id: string){
  if (docEls[id] && els[id]) docEls[id].prose.innerHTML = els[id].reply.innerHTML;
}

function docSend(id: string, text: string){
  if (MOCK) return docMockSend(id, text);   // the sandbox answers itself, with no request
  const reopen = boxDone(id);   // before the send, same rule as the board card
  fetch("/send?box=" + encodeURIComponent(id), { method: "POST", body: text })
    .then(r => { if (r.ok && reopen) undone(id); })   // only once the message is in
    .then(() => poll()).catch(() => {});
}

// a chat title renames in place, the same gesture as the board's card title
function docEditTitle(id: string){
  const t = docEls[id] && docEls[id].title;
  if (!t || t.isContentEditable) return;
  const old = t.textContent;
  // the outline row mirrors every keystroke, so both places move as one
  const mirror = document.querySelector('#docoutline .docrow[data-id="' + CSS.escape(id) + '"] .rttl');
  t.setAttribute("contenteditable", "plaintext-only");
  const end = () => { t.removeAttribute("contenteditable"); t.onkeydown = null; t.onblur = null; t.oninput = null; };
  t.oninput = () => { if (mirror) mirror.textContent = t.textContent; };
  const commit = () => {
    const name = t.textContent.trim();
    end();
    if (name && name !== old){
      t.textContent = name;
      if (MOCK) docMockTitle(id, name);   // the sandbox renames its own copy
      else fetch("/title?box=" + encodeURIComponent(id), { method: "POST", body: name })
        .then(() => poll()).catch(() => {});
    } else { t.textContent = old; if (mirror) mirror.textContent = old; }
  };
  t.onkeydown = e => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.altKey){ e.preventDefault(); commit(); }
    else if (e.key === "Escape"){ end(); t.textContent = old; if (mirror) mirror.textContent = old; t.blur(); }
  };
  t.onblur = () => { if (t.isContentEditable) commit(); };
}

// a heading renames where it stands, the same gesture as a chat title. the
// store is the one the outline reads, so the new name shows in both places
function docRenameTask(key: string, name: string){
  const list = docTasks.load(activeProject);
  const i = list.findIndex((t, n) => (t.id || "t" + n) === key);
  if (i < 0 || list[i].title === name) return;
  list[i].title = name;
  docTasks.save(activeProject, list);
  if (lastState) renderDoc(lastState);
}

function docEditHead(el: HTMLElement){
  if (el.isContentEditable) return;
  const old = el.textContent;
  // the outline heading mirrors every keystroke, same as the chat titles
  const mirror = document.querySelector('#docoutline .dochead[data-task="' + CSS.escape(el.dataset.task!) + '"]');
  el.setAttribute("contenteditable", "plaintext-only");
  const end = () => { el.removeAttribute("contenteditable"); el.onkeydown = null; el.onblur = null; el.oninput = null; };
  el.oninput = () => { if (mirror) mirror.textContent = el.textContent; };
  const commit = () => {
    const name = el.textContent.trim();
    end();
    if (name && name !== old){ el.textContent = name; docRenameTask(el.dataset.task!, name); }
    else { el.textContent = old; if (mirror) mirror.textContent = old; }
  };
  el.onkeydown = e => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.altKey){ e.preventDefault(); commit(); }
    else if (e.key === "Escape"){ end(); el.textContent = old; if (mirror) mirror.textContent = old; el.blur(); }
  };
  el.onblur = () => { if (el.isContentEditable) commit(); };
}

function docHeadEl(g: DocGroup){
  const el = h("div", "doctask", g.title);
  el.dataset.task = g.key;
  el.addEventListener("mousedown", () => docEditHead(el));
  return el;
}

// the words an empty line shows: none. compose-format writes this into the
// editor's placeholder as text, so an element handed back here would be written
// out as its own name
function restingBlock(): string{
  return "";
}

function docSection(b: PageBox){
  const sec = h("div", "docsec");
  sec.dataset.id = b.id;
  const title = h("div", "doctitle", b.title);
  title.addEventListener("mousedown", () => docEditTitle(b.id));
  const path = h("div", "docpath");
  const pend = h("div", "docpend cardmd");
  // the app's own reply class carries code blocks, lists and images along
  const prose = h("div", "docprose reply cardmd");
  const sep = h("div", "docsep");
  const line = h("div", "docreply");
  line.setAttribute("contenteditable", "plaintext-only");
  // the line's typed formatting, on when the setting says so. it is
  // wired before anything is hung on the line, because the line keeps one
  // public face whichever of the two it is wearing and the handle is what
  // carries a listener across a change of face
  ComposeFormat.attach(line, {
    className: "cffield cfline", textValue: true,
    newline: e => e.shiftKey, placeholder: restingBlock,
  });
  line.addEventListener("focus", () => docSelect(b.id, { quiet: true }));
  line.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.altKey){
      e.preventDefault();
      const text = (line.textContent || "").trim();
      if (!text) return;
      line.textContent = "";
      docSend(b.id, text);
    }
  });
  sec.addEventListener("mousedown", e => {
    if (e.target === title) return;   // a title click is a rename, not a jump
    docSelect(b.id, { quiet: true });
  });
  sec.append(title, path, pend, prose, sep, line);
  return { sec, title, path, pend, prose, line };
}

function docUpdate(b: PageBox, parts: DocParts){
  if (!parts.title.isContentEditable && parts.title.textContent !== b.title)
    parts.title.textContent = b.title;
  const dir = (lastState && lastState.pwds ? lastState.pwds[b.project] : "") || "";
  if (parts.path.textContent !== dir) parts.path.textContent = dir;
  // an older reply is on show: leave the prose where the walk put it
  if (!(hist && hist.id === b.id)){
    const raw = replyFull(b);
    if (parts.prose.dataset.raw !== raw){
      parts.prose.dataset.raw = raw;
      parts.prose.innerHTML = fmt(raw);
    }
  }
  const pending = b.pendingTexts || [];
  const rawPending = pending.join("\n\n");
  if (parts.pend.dataset.raw !== rawPending){
    parts.pend.dataset.raw = rawPending;
    parts.pend.innerHTML = pending.map(t => '<div class="docpending-message">' + fmt(t) + "</div>").join("");
  }
}

// the outline is the mirror: the same headings and the same order the
// document draws, in the list's own typography
function docOutline(state: PageState, st: { groups: DocGroup[]; loose: PageBox[] }){
  const box = document.getElementById("docoutline")!;
  // a repaint mid rename would replace the mirrored row under the typer's
  // hands; the next repaint after the edit ends comes with the next change on
  // the board or the page's own 30 second tick, or the 1.2 second timer while
  // the live line is down
  const ae = document.activeElement;
  if (ae && (ae.classList.contains("doctitle") || ae.classList.contains("doctask"))) return;
  const { groups, loose } = st || docStructure(state);
  const rows = loose.concat(...groups.map(g => g.rows));
  // the filing belongs in the signature too: moving a chat under a task
  // changes nothing else, and the outline has to repaint for it
  const sig = curView() + "|" +
    groups.map(g => g.title + ":" + g.boxes.join("+")).join(">") + "|" +
    rows.map(b => b.id + cardState(b) + b.title + shortAge(b.agentTs || b.ts) +
                  (b.id === docSel ? "!" : "")).join(",");
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.textContent = "";

  const rowEl: (b: PageBox) => HTMLElement = b => {
    const s = cardState(b);
    const r = h("div", "docrow " + docDot(b) + (s === "done" ? " d-done" : "") +
                       (b.id === docSel ? " on" : ""));
    r.dataset.id = b.id;
    r.appendChild(h("span", "rdot"));
    r.appendChild(h("span", "rdur", s === "done" ? "/" : shortAge(b.agentTs || b.ts)));
    r.appendChild(h("span", "rttl", b.title));
    r.addEventListener("click", () => docSelect(b.id));
    return r;
  };
  // chats made before any task heading sit on top, ungrouped
  if (loose.length){
    const g = h("div", "docgroup");
    for (const b of loose) g.appendChild(rowEl(b));
    box.appendChild(g);
  }
  for (const grp of groups){
    const g = h("div", "docgroup");
    const dh = h("div", "dochead", grp.title);
    dh.dataset.task = grp.key;   // the live rename mirror finds it by this
    g.appendChild(dh);
    g.appendChild(h("div", "docrail"));
    for (const b of grp.rows) g.appendChild(rowEl(b));
    box.appendChild(g);
  }
}

function renderDoc(state: PageState){
  const wrap = document.getElementById("docsections")!;
  const st = docStructure(state);
  // document order: the unfiled chats, then a heading and the chats under it,
  // heading after heading. only this order rebuilds the page, so a rename or a
  // new reply never touches a line being typed in
  const list = st.loose.concat(...st.groups.map(g => g.rows));
  const sig = st.loose.map(b => b.id).join(",") + "|" +
    st.groups.map(g => g.key + ":" + g.rows.map(b => b.id).join("+")).join(">");
  if (wrap.dataset.sig !== sig){
    wrap.dataset.sig = sig;
    for (const id of Object.keys(docEls)){
      if (!list.some(b => b.id === id)){
        ComposeFormat.fieldOf(docEls[id].line)?.detach();
        docEls[id].sec.remove(); delete docEls[id];
      }
    }
    for (const k of Object.keys(docHeads)){
      if (!st.groups.some(g => g.key === k)){ docHeads[k].remove(); delete docHeads[k]; }
    }
    for (const b of st.loose){
      if (!docEls[b.id]) docEls[b.id] = docSection(b);
      wrap.appendChild(docEls[b.id].sec);
    }
    for (const g of st.groups){
      if (!docHeads[g.key]) docHeads[g.key] = docHeadEl(g);
      wrap.appendChild(docHeads[g.key]);
      for (const b of g.rows){
        if (!docEls[b.id]) docEls[b.id] = docSection(b);
        wrap.appendChild(docEls[b.id].sec);
      }
    }
  }
  // a rename lands on the heading wherever it is drawn, unless it is the one
  // being typed in
  for (const g of st.groups){
    const el = docHeads[g.key];
    if (el && !el.isContentEditable && el.textContent !== g.title) el.textContent = g.title;
  }
  for (const b of list) docUpdate(b, docEls[b.id]);
  if (!docSel || !docEls[docSel]) docSelect(list.length ? list[0].id : null, { quiet: true });
  docOutline(state, st);

  // progress: one green fill, done over done plus doing, the rest left empty.
  // deferred cards count in neither
  const all = docPool(state);
  let done = 0, doing = 0;
  for (const b of all){
    const s = cardState(b);
    if (s === "done") done++;
    else if (s !== "parked") doing++;
  }
  const total = done + doing;
  const seg = document.getElementById("docdone")!;
  seg.style.width = (total ? done / total * 100 : 0).toFixed(2) + "%";

  // the goal: the workspace record the board's own goal box reads, no more
  const w = curWs(state);
  const goal = (w && w.goal) || "";
  const gbox = document.getElementById("docgoal")!;
  if (gbox.firstChild!.textContent !== goal){
    gbox.firstChild!.textContent = goal;
    gbox.title = goal;   // the block holds two lines; hover carries the rest
  }
  gbox.classList.toggle("off", !goal);

  const n = new Date();
  const date = MONTHS3[n.getMonth()] + " " + ord(n.getDate());
  const dd = document.getElementById("docdate")!;
  if (dd.textContent !== date) dd.textContent = date;
  // the document's own three buttons, painted from the same read its sections
  // were drawn from, so a tab switch never leaves them on another project's view
  const view = curView();
  for (const t of document.querySelectorAll<HTMLElement>("#doctabs button"))
    t.classList.toggle("on", t.dataset.page === view);
}

// the bottom line: a task heading, or a whole new chat
function docTitleFrom(text: string){
  const words = text.replace(/\s+/g, " ").trim().split(" ").slice(0, 7).join(" ");
  return words.length > 60 ? words.slice(0, 60).trim() : words;
}
async function docCompose(text: string){
  if (!projectReady) return;
  const first = text.split("\n")[0].trim();
  if (/^task\s+\S/i.test(first)){
    const list = docTasks.load(activeProject);
    list.push({ id: "k" + Date.now(), title: first, boxes: [] });
    docTasks.save(activeProject, list);
    if (lastState) renderDoc(lastState);
    return;
  }
  if (MOCK) return docMockCompose(text);   // the sandbox makes its own chat instead
  // a short single line names a new chat; anything longer is its first
  // message, and the title is made from its first words
  const short = !text.includes("\n") && text.length <= 60;
  const title = short ? text : docTitleFrom(text);
  const r = await fetch("/create?project=" + encodeURIComponent(activeProject!) + "&src=page-chat",
                        { method: "POST", body: title }).then(x => x.json()).catch((): null => null);
  if (!r || !r.id) return;
  const list = docTasks.load(activeProject);
  if (list.length){
    list[list.length - 1].boxes.push(r.id);   // a new chat files under the newest task heading
    docTasks.save(activeProject, list);
  }
  if (!short) await fetch("/send?box=" + encodeURIComponent(r.id),
                          { method: "POST", body: text }).catch(() => {});
  docSel = r.id;
  await poll();
}

// ---- the sandbox (?doc=1&mock=1) ------------------------------------------
// the same view, drawn from the fake lane below so the look and the typing can
// be tried without the live board. everything here is memory only: no request
// leaves the page, no stored key is touched, and a reload starts it over.
const DOCMOCKPWD = "/Users/you/projects/example";   // a made-up folder, never a real one
const DOCMOCKANSWER = "A reply would land here; this sandbox answers every message with this line.";
let docMockState: PageState | null = null;   // built at boot, thrown away on reload
let docMockTasks: DocTask[] = [];     // the task headings, held here instead of the board's settings
let docMockSeq = 0;

function docMockChat(id: string, title: string, mins: number, st: CardShownState, reply: string): PageBox{
  const t = Math.floor(Date.now() / 1000) - mins * 60;
  return { id, project: activeProject!, ws: "w1", title, reply,
           ts: t, agentTs: t, state: st,
           done: st === "done", parked: st === "parked",
           pendingTexts: [], pending: 0, replies: 1,
           ball: st === "yours" ? "you" : "agent" };
}

function docMockBuild(): PageState{
  docMockTasks = [
    { id: "k1", title: "Make search useful", boxes: ["m2"] },
    { id: "k2", title: "Quiet the keyboard", boxes: ["m3"] },
  ];
  docMockSeq = 6;
  return {
    title: "example board",
    projects: [],
    pwds: { [activeProject!]: DOCMOCKPWD },
    workspaces: { [activeProject!]: [{ id: "w1", name: "example", tasks: [],
      goal: "Keep every note in one plain folder." }] },
    boxes: [
      docMockChat("m1", "Outline spacing", 5, "yours",
        "The rows in the left column sat too close together, so there is more air between them now and the dots stay on the title line. A long title wraps under the duration instead of running off the edge.\n\nIf the tighter rows read better to you, say so and the old spacing comes back."),
      docMockChat("m2", "Search across notes", 40, "yours",
        "Search now walks every note in the folder and returns the ten closest matches, newest first. It is plain text matching, which is quick and easy to predict.\n\nThe next step would be to keep the last few searches around, so the same lookup never has to be typed twice."),
      docMockChat("m3", "Keys instead of clicks", 120, "queued",
        "The arrow keys walk the list and plain typing lands in the reply line, so a short session needs no mouse at all. The full list of keys sits at the top of the notes file.\n\nOne question is left for you: whether Escape should leave the field or close the page. It leaves the field for now."),
      docMockChat("m4", "Weekly digest", 180, "parked",
        "Parked until the writing side settles. The draft groups the week by day and keeps every entry to one line, which is short enough to read on a phone."),
      docMockChat("m5", "First run setup", 1440, "done",
        "Setup is one step now: pick a folder, and the tool writes its own settings next to it. Nothing lands outside that folder, so removing the tool means deleting the folder."),
      docMockChat("m6", "Import a folder", 2880, "done",
        "Import reads a folder of text files and turns each file into a note, keeping the file name as the title. Files it cannot read are listed at the end instead of stopping the run."),
    ],
  };
}

function docMockFind(id: string){ return docMockState!.boxes.find(b => b.id === id); }
function docMockPaint(){ if (docMockState) renderDoc(docMockState); }

// a send lands as your pending message, and the canned answer arrives a moment
// later, so the whole transition can be watched
function docMockSend(id: string, text: string){
  const b = docMockFind(id);
  if (!b) return;
  b.pendingTexts = b.pendingTexts.concat(text);
  b.pending = b.pendingTexts.length;
  b.ts = Math.floor(Date.now() / 1000);
  b.done = false;
  b.parked = false;
  b.state = "queued";   // writing to a done or parked chat takes it back to doing
  b.ball = "agent";
  docMockPaint();
  setTimeout(() => {
    b.reply = DOCMOCKANSWER;
    b.pendingTexts = []; b.pending = 0;
    b.agentTs = Math.floor(Date.now() / 1000);
    b.state = "yours"; b.ball = "you";
    docMockPaint();
  }, 2000);
}

function docMockTitle(id: string, name: string){
  const b = docMockFind(id);
  if (!b) return;
  b.title = name;
  docMockPaint();
}

function docMockCompose(text: string){
  const short = !text.includes("\n") && text.length <= 60;
  const title = short ? text : docTitleFrom(text);
  const id = "m" + (++docMockSeq);
  docMockState!.boxes.push(docMockChat(id, title, 0, "new", ""));
  const list = docTasks.load(activeProject);
  if (list.length){
    list[list.length - 1].boxes.push(id);   // files under the newest heading, same as the live view
    docTasks.save(activeProject, list);
  }
  docSel = id;
  if (short) docMockPaint();
  else docMockSend(id, text);
}

function docMockBoot(){
  docMockState = docMockBuild();
  lastState = docMockState;   // the folder line and the section walk read this
  document.title = docMockState.title;
  const nm = document.getElementById("boardname")!;
  nm.textContent = "example ";
  const em = document.createElement("em");
  em.textContent = "board";
  nm.append(em);
  renderTabs(docMockState);
  docMockPaint();
}

if (DOC){
  const nl = document.getElementById("docnew")!;
  ComposeFormat.attach(nl, {
    className: "cffield cfnew", textValue: true,
    newline: e => e.shiftKey, placeholder: restingBlock,
  });
  nl.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey && !e.altKey){
      e.preventDefault();
      const text = (nl.textContent || "").trim();
      if (!text) return;
      nl.textContent = "";
      docCompose(text);
    }
  });
  for (const t of document.querySelectorAll<HTMLElement>("#doctabs button")){
    t.addEventListener("click", () => {
      if (!setTicketViewOf(activeProject, t.dataset.page!)) return;
      docSel = null;
      paintViewTabs();                   // the list panel's buttons follow the same choice
      if (MOCK) docMockPaint();          // the sandbox repaints itself; the board apply stays out of it
      else if (lastState) apply(lastState);
    });
  }
  // up and down walk the sections; a plain key lands in the selected
  // section's reply line, with no click needed first
  addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as FocusedElement | null;
    if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown"){
      e.preventDefault();
      docWalk(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (e.key.length !== 1) return;
    const line = docSel && docEls[docSel] ? docEls[docSel].line : null;
    if (!line) return;
    e.preventDefault();
    line.focus();
    document.execCommand("insertText", false, e.key);
  });
}

applySavedLayout();
// ---- the board's live line ---------------------------------------------------
// as on the board (index.html, board-line.js): a ring reads the board, the same
// whole reading the 1.2 s timer made and drawn whole, on screen or hidden, and
// while the line is down, and until the first line comes, that timer runs
// exactly as it did (pageTimed). The ages and the line naming a lane whose
// agent has gone quiet move with the clock alone: while the line is up and the
// page is on screen the reading held is drawn again every PAGE_TICK_MS, and at
// once when the page is shown again, each lane's quiet counted on from the
// board's clock in that reading. Never while the banner says the board is
// unreachable, which the draw would take down
let pageTicker = 0;
function pageTimed(on: boolean){
  if (on && !pageTicker) pageTicker = setInterval(poll, 1200);
  else if (!on && pageTicker){ clearInterval(pageTicker); pageTicker = 0; }
}
const PAGE_TICK_MS = 30000;
let pageLine: BoardLineClient | null = null;
function pageTick(){
  if (document.hidden || !pageLine || !pageLine.up || pollFails >= 3 || !lastState) return;
  const gone = typeof lastState.now === "number" ? Math.max(0, Date.now() / 1000 - lastState.now) : 0;
  const listenerGap: Record<string, number> = {};
  for (const [lane, gap] of Object.entries<number>(lastState.listenerGap || {})) listenerGap[lane] = gap + gone;
  try { apply({ ...lastState, listenerGap }); } catch (e) {
    if (typeof reportProblem === "function") reportProblem("render", e);
  }
}
if (MOCK) docMockBoot();   // no poll in the sandbox: the clock ticks off the browser, the rest is fake
else {
  // the reading at load is the first; a page whose board-line.js did not load
  // keeps the timer for good
  pageLine = typeof BoardLine === "object" ? BoardLine.connect({
    held: () => lastState ? lastState.rev! : null,
    read: poll,
    failed: () => pollFails > 0,
    up: () => pageTimed(false),
    down: () => pageTimed(true),
    first: poll(),
  }) : null;
  if (!pageLine){ poll(); pageTimed(true); }
  setInterval(pageTick, PAGE_TICK_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pageTick(); });
}
// ---- the board's live line ends
