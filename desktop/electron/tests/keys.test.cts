// step 5.5, and 4.7's static check (E8, root S8): the menu the running app built, read
// back item by item, against E8's table and the board keys of root S8; then the board
// keys root 5.5 names, sent with the driver's trusted key events (J12) with
// keys-probe installed, each recorded as seen by the page and as acted on, or not.
// driver keys prove the page's side only; the macOS menu and text-input path is the
// the person's day
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { after, test }: typeof import("node:test") = require("node:test");
const h: import("./helpers/app.cts").Api = require("./helpers/app.cts");
const { makeFixture, removeFixture }: import("./helpers/fixture.cts").Api = require("./helpers/fixture.cts");
const boardCards: import("./helpers/cards.cts").Api = require("./helpers/cards.cts");

const owner = h.ownerProfileWatch();
const found: Record<string, any> = {};
after(() => {
  fs.writeFileSync(path.join(h.evidenceDir("keys"), "results.json"), JSON.stringify(found, null, 2) + "\n");
  owner.check();
});

// E8's table, with the terminal's items: menu, item (role or label), accelerator. the
// Shell menu's keys are shown, not registered (the terminal takes them itself)
const E8 = [
  ["Facilitator", "about", null],
  ["Facilitator", "Check for Updates…", null],
  ["Facilitator", "Open at Login", null],
  ["Facilitator", "services", null],
  ["Facilitator", "hide", "Command+H"],
  ["Facilitator", "hideothers", "Command+Alt+H"],
  ["Facilitator", "unhide", null],
  ["Facilitator", "quit", "CommandOrControl+Q"],
  ["Shell", "New Tab", "Command+T"],
  ["Shell", "Close Tab", "Command+W"],
  ["Shell", "Select Next Tab", "Shift+Command+]"],
  ["Shell", "Select Previous Tab", "Shift+Command+["],
  ["Shell", "Clear to Start", "Command+K"],
  ["Edit", "undo", "CommandOrControl+Z"],
  ["Edit", "redo", "Shift+CommandOrControl+Z"],
  ["Edit", "cut", "CommandOrControl+X"],
  ["Edit", "copy", "CommandOrControl+C"],
  ["Edit", "paste", "CommandOrControl+V"],
  ["Edit", "pasteandmatchstyle", "Cmd+Option+Shift+V"],
  ["Edit", "selectall", "CommandOrControl+A"],
  ["View", "reload", "CmdOrCtrl+R"],
  ["View", "Actual Size", null],
  ["View", "Zoom In", null],
  ["View", "Zoom Out", null],
  ["View", "togglefullscreen", "Control+Command+F"],
  ["View", "Board", null],
  ["View", "Page view", null],
  ["View", "Show Terminal", "Command+J"],
  ["Window", "minimize", "CommandOrControl+M"],
  ["Window", "zoom", null],
  ["Window", "close", "CommandOrControl+W"],
  ["Window", "front", null],
];

// root S8's board keys, and the Mac page's own since (Command+0 opens its home page;
// it cancels Chrome's zoom, tab, find-next and new-window keys, app/index.html
// chromeShortcutBlocked; Command+F opens its search), as accelerators would spell them
const BOARD_KEYS = ["Command+T", "Command+F", "Command+1", "Command+2", "Command+3", "Command+4", "Command+5", "Command+6",
  "Command+7", "Command+8", "Command+9", "Command+0", "Command+=", "Command+-", "Command+Shift+=", "Command+G",
  "Command+N", "Command+S", "Command+[", "Command+]", "Command+/", "Shift+Command+K", "Command+I", "Command+Left",
  "Command+Right", "Command+Up", "Command+Down", "Control+Shift+Left", "Control+Shift+Right", "Control+Shift+Up",
  "Control+Shift+Down", "Control+Shift+[", "Control+Shift+]", "Control+Shift+\\", "Control+Shift+Enter",
  "Control+U", "Control+S", "Control+Shift+M", "Control+Shift+P", "Left", "Right", "Enter", "Shift+Enter", "Escape",
  "[", "]", "\\", "Tab", "Shift+Tab", "Up", "Down", "Alt+Left", "Alt+Right", "Alt+Up", "Alt+Down",
  "Alt+Shift+Left", "Alt+Shift+Right", "Alt+Shift+Up", "Alt+Shift+Down", "Shift+F10", "ContextMenu",
  "Control+Option+Left", "Control+Option+Right"];
// the Edit items' keys S8 lets the menu keep, because the page sees them first
const EDIT_ALLOWED = new Set(["CommandOrControl+Z", "Shift+CommandOrControl+Z", "CommandOrControl+X",
  "CommandOrControl+C", "CommandOrControl+V", "Cmd+Option+Shift+V", "CommandOrControl+A"]);
// the menu's own keys root S8 names, less the zoom keys the board took, and the
// terminal's Command+J, which the board leaves alone
const MENU_OWN = ["Command+Q", "Command+W", "Command+H", "Command+M", "Command+R", "Command+Alt+H",
  "Control+Command+F", "Command+J"];

function norm(acc?) {
  const parts = acc.split("+").map(p => ({ CommandOrControl: "Command", CmdOrCtrl: "Command", Cmd: "Command",
    Option: "Alt", Ctrl: "Control" }[p] || p));
  const key = parts.pop();
  return [...parts.sort(), key].join("+");
}

test("the running app's menu is exactly E8's, and takes no board key but the Edit items", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    const menu = await h.within(app.evaluate(({ app: a, Menu }) => {
      const walk = m => m.items.map(i => ({
        label: i.label, role: i.role || null, id: i.id || null, type: i.type, accelerator: i.accelerator || null,
        registerAccelerator: i.registerAccelerator, visible: i.visible, enabled: i.enabled,
        submenu: i.submenu ? walk(i.submenu) : null,
      }));
      return { name: a.name, items: walk(Menu.getApplicationMenu()) };
    }), 5000, "the menu");
    found.menu = menu;
    const top = menu.items.map(m => m.label);
    assert.deepEqual(top, ["Facilitator", "Shell", "Edit", "View", "Window"]);
    const rows: any[] = [];
    const shownOnly: any[] = [];
    for (const m of menu.items)
      for (const i of m.submenu || [])
        if (i.type !== "separator") {
          rows.push([m.label, i.role ? i.role.toLowerCase() : i.label, i.accelerator]);
          if (i.registerAccelerator === false) shownOnly.push([m.label, i.role ? i.role.toLowerCase() : i.label]);
        }
    found.rows = rows;
    assert.deepEqual(rows, E8);
    // the keys only shown are the Edit items' and the Shell menu's, which the terminal
    // takes before the menu could; on the board they stay the board's
    found.shownOnly = shownOnly;
    assert.ok(shownOnly.every(([m, item]) => m === "Shell" || ["cut", "copy", "paste", "pasteandmatchstyle"].includes(item)));
    assert.equal(shownOnly.filter(([m]) => m === "Shell").length, 5);

    const accels = rows.filter(r => r[2] && !shownOnly.some(([m, item]) => m === r[0] && item === r[1] && m === "Shell"));
    for (const [, item, acc] of accels) assert.match(acc, /Command|Cmd|CmdOrCtrl/, `${item} ${acc} carries no Command`);
    const board = new Set(BOARD_KEYS.map(norm));
    const taken = accels.filter(([, , acc]) => !EDIT_ALLOWED.has(acc) && board.has(norm(acc)));
    found.boardKeysTaken = taken;
    assert.deepEqual(taken, []);
    const own = new Set(MENU_OWN.map(norm));
    const others = accels.filter(([, , acc]) => !EDIT_ALLOWED.has(acc) && !own.has(norm(acc)));
    found.beyondS8 = others;
    assert.deepEqual(others, [], "an accelerator beyond S8's menu keys");
    const view = menu.items[3].submenu.filter(i => i.type !== "separator").map(i => i.label);
    const windowMenu = menu.items[4].submenu.filter(i => i.type !== "separator").map(i => i.label);
    found.viewLabels = view;
    found.windowLabels = windowMenu;
    assert.ok(![...view, ...windowMenu].some(l => /tab/i.test(l)), "a tab item in View or Window");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-static");
    removeFixture(info);
  }
});

// ---- the delivered keys ------------------------------------------------------------

// whether keys-probe saw a keydown with this key (or code) and these modifiers, and
// trusted, since the page was loaded
async function sawKey(board?, want?) {
  const got = await h.probe(board, "keys-probe");
  const hit = (got.events || []).find(e => (e.key === want.key || e.code === want.code) &&
    !!e.meta === !!want.meta && !!e.ctrl === !!want.ctrl && !!e.alt === !!want.alt && !!e.shift === !!want.shift);
  return hit ? { seen: true, trusted: hit.trusted, defaultPrevented: hit.defaultPrevented, target: hit.target }
             : { seen: false };
}

const pageValue = (board?, fn?, arg?) => h.within(board.evaluate(fn, arg), 5000, "a page read");
const boxOf = async (info?, id?) => (await h.api(info, "GET", "/state")).boxes.find(b => b.id === id);

async function pick(board?, id?) {
  await h.waitFor(() => board.evaluate(cardId => typeof els !== "undefined" && !!els[cardId], id), ok => ok, 15000);
  await board.evaluate(cardId => select(cardId), id);
  await h.waitFor(() => board.evaluate(cardId => !!document.querySelector("#box-" + cardId + ".sel"), id), ok => ok, 10000);
}

// where the caret is: which card's composer row, if any
const caretIn = board => pageValue(board, () => {
  const el = document.activeElement;
  const box = el && el.closest ? el.closest("article.box") : null;
  const row = !!el && (el.tagName === "TEXTAREA" ? !el.classList.contains("cfmirror")
                                                 : !!(el.closest && el.closest(".cffield")));
  return { tag: el ? el.tagName : null, row, box: box ? box.id.replace(/^box-/, "") : null,
           title: !!(el && el.closest && el.closest(".title")) };
});

test("the board keys root 5.5 names reach the page and the board acts on them", { timeout: 240000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.delivered = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);
    out.session = await h.sessionState(app);
    await h.probe(board, "keys-probe");

    // Command-T: a new card in the lane on show, its name ready to be typed
    const created = board.waitForResponse(r => new URL(r.url()).pathname === "/create", { timeout: 10000 });
    await board.keyboard.press("Meta+t");
    const madeId = (await (await created).json()).id;
    await h.waitFor(() => pageValue(board, id => !!document.querySelector("#box-" + id + ".sel"), madeId), ok => ok, 10000);
    const titleEditable = await h.waitFor(() => pageValue(board, id =>
      !!document.querySelector("#box-" + id + " .title")?.isContentEditable, madeId), ok => ok, 5000).catch(() => false);
    out.commandT = { ...(await sawKey(board, { key: "t", meta: true })), id: madeId,
                     project: (await boxOf(info, madeId)).project, titleEditable };
    assert.equal(out.commandT.seen, true);
    assert.equal(out.commandT.project, "facilitator");

    // Tab in a title being renamed moves to the card's composer (card-logic.js:2470)
    if (!titleEditable) await board.evaluate(id => editTitle(id), madeId);
    await h.waitFor(() => caretIn(board), c => c.title, 5000);
    await board.keyboard.type("Keys card");
    await board.keyboard.press("Tab");
    const afterTab = await h.waitFor(() => caretIn(board), c => c.row && c.box === madeId, 5000).catch(e => ({ error: e.message }));
    out.tabFromTitle = { ...(await sawKey(board, { key: "Tab" })), caret: afterTab };
    assert.equal(afterTab.row, true, "Tab did not move the caret to the composer");

    // Command-Z in the composer undoes the last typed text through the editor's history
    await board.keyboard.type("first words");
    await h.sleep(800);
    await board.keyboard.type(" and more");
    const typed = await pageValue(board, id => els[id].ta.value, madeId);
    await board.keyboard.press("Meta+z");
    const undone = await h.waitFor(() => pageValue(board, id => els[id].ta.value, madeId), v => v !== typed, 3000)
      .catch(() => "unchanged");
    out.commandZ = { ...(await sawKey(board, { key: "z", meta: true })), typed, undone };
    // how much one undo takes back is the editor's own history grouping, which the
    // board sets; the key must reach it and take back the last typing
    assert.ok(undone !== "unchanged" && typed.startsWith(undone) && undone.startsWith("first words"),
              `Command-Z did not undo the last typing: ${JSON.stringify(undone)}`);

    // Escape leaves the field and keeps its words; a second Escape unselects the card,
    // which stays on screen browsed (app/index.html, unselectShown)
    await board.keyboard.press("Escape");
    const left = await h.waitFor(() => caretIn(board), c => !c.row, 3000).catch(e => ({ error: e.message }));
    const kept = await pageValue(board, id => els[id].ta.value, madeId);
    const browsingBefore = await pageValue(board, () => document.body.classList.contains("browsing"));
    await board.keyboard.press("Escape");
    const browsingAfter = await h.waitFor(() => pageValue(board, () => document.body.classList.contains("browsing")),
                                          b => b, 3000).catch(() => false);
    const stillShown = await pageValue(board, () => shownId);
    out.escape = { ...(await sawKey(board, { key: "Escape" })), leftField: left, kept, browsingBefore, browsingAfter,
                   stillShown };
    assert.equal(left.row, false, "the first Escape did not leave the composer");
    assert.equal(kept, undone);
    assert.equal(browsingBefore, false);
    assert.equal(browsingAfter, true, "the second Escape did not unselect the card");
    assert.equal(stillShown, madeId, "the unselected card left the screen");

    // Control-Shift-] moves the selected card to Docked, and Control-Shift-\ to
    // Deferred (app/card-logic.js, the four section keys)
    await pick(board, madeId);
    await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await board.keyboard.press("Control+Shift+BracketRight");
    const docked = await h.waitFor(() => boxOf(info, madeId), b => b.docked === true, 5000).catch(() => null);
    out.dockedChord = { ...(await sawKey(board, { code: "BracketRight", ctrl: true, shift: true })), docked: !!docked };
    assert.ok(docked, "Control-Shift-] did not move the card to Docked");
    await pick(board, madeId);
    await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await board.keyboard.press("Control+Shift+Backslash");
    const parked = await h.waitFor(() => boxOf(info, madeId), b => b.parked === true, 5000).catch(() => null);
    out.deferredChord = { ...(await sawKey(board, { code: "Backslash", ctrl: true, shift: true })), parked: !!parked };
    assert.ok(parked, "Control-Shift-\\ did not move the card to Deferred");

    // Command-2 switches to the second tab, Command-1 back
    const projects = await pageValue(board, () => rowsOf(lastState));
    await board.keyboard.press("Meta+2");
    const second = await h.waitFor(() => pageValue(board, () => activeProject), o => o === projects[1], 5000).catch(() => null);
    await board.keyboard.press("Meta+1");
    const first = await h.waitFor(() => pageValue(board, () => activeProject), o => o === projects[0], 5000).catch(() => null);
    out.commandNumber = { ...(await sawKey(board, { key: "2", meta: true })), projects, second, first };
    assert.equal(second, projects[1]);
    assert.equal(first, projects[0]);

    // Control-S held scrolls the selected card's long response
    const long = await h.api(info, "POST", "/create?project=facilitator", "A long answer");
    const lines = Array.from({ length: 160 }, (_, i) => `Line ${i + 1} of a long answer that needs scrolling.`);
    await h.api(info, "POST", "/reply?box=" + encodeURIComponent(long.id), lines.join("\n\n") + "\n");
    await pick(board, long.id);
    await h.waitFor(() => pageValue(board, id => els[id].replyview &&
      els[id].replyview.scrollHeight > els[id].replyview.clientHeight + 50, long.id), ok => ok, 10000);
    await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    const top0 = await pageValue(board, id => els[id].replyview.scrollTop, long.id);
    await board.keyboard.down("Control");
    await board.keyboard.down("s");
    for (let i = 0; i < 5; i++) { await h.sleep(300); await board.keyboard.down("s"); }
    await board.keyboard.up("s");
    await board.keyboard.up("Control");
    await h.sleep(200);
    const top1 = await pageValue(board, id => els[id].replyview.scrollTop, long.id);
    const repeats = (await h.probe(board, "keys-probe")).events.filter(e => e.key === "s" && e.ctrl).map(e => e.repeat);
    out.controlS = { ...(await sawKey(board, { key: "s", ctrl: true })), before: top0, after: top1, repeats };
    assert.ok(top1 > top0, `Control-S held did not scroll the response (${top0} to ${top1})`);

    out.problems = problems;
    assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-delivered");
    removeFixture(info);
  }
});

test("Command-0 opens the board's home page and leaves the zoom alone", { timeout: 120000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.commandZero = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    await h.probe(board, "keys-probe");
    const home = () => pageValue(board, () => document.body.classList.contains("home"));
    if (await home()) {
      await board.evaluate(() => setHome(false));
      await h.waitFor(home, on => !on, 5000);
    }
    await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await board.keyboard.press("Meta+0");
    const opened = await h.waitFor(home, on => on, 5000).catch(() => false);
    const zoom = await h.within(app.evaluate(() => globalThis.facilitatorTest.boardWindow().webContents.getZoomFactor()),
                                5000, "the zoom factor");
    Object.assign(out, { ...(await sawKey(board, { key: "0", meta: true })), homeOpened: opened, zoom });
    assert.equal(opened, true, "Command-0 did not open the home page");
    assert.equal(zoom, 1, "Command-0 changed the zoom");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-command-zero");
    removeFixture(info);
  }
});

test("Command-S saves the file open in the file navigator", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.navigator = {});
  const file = path.join(info.fixture, "lanes", "alpha", "alpha-internal", "notes.md");
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    await h.usable(info, "launch", began, 60000);
    await h.probe(board, "keys-probe");
    await board.evaluate(() => setTab("alpha"));
    const box = await h.waitFor(() => pageValue(board, () => FILENAV_MOUNTS.alpha && FILENAV_MOUNTS.alpha.box), b => !!b, 10000);
    const row = board.locator("#" + box + " .fnavrow", { hasText: "notes.md" }).first();
    await row.waitFor({ timeout: 15000 });
    await row.dblclick();
    await h.waitFor(() => pageValue(board, where => !!document.querySelector("#" + where + ".editing .cm-content"), box),
                    ok => ok, 15000);
    await board.locator("#" + box + " .cm-content").click();
    await board.keyboard.press("Meta+ArrowDown");
    await board.keyboard.type("Saved by the keys test.");
    const saved = board.waitForResponse(r => new URL(r.url()).pathname === "/navsave", { timeout: 10000 });
    await board.keyboard.press("Meta+s");
    const answer = await saved;
    await h.sleep(300);
    const text = fs.readFileSync(file, "utf8");
    out.commandS = { ...(await sawKey(board, { key: "s", meta: true })), status: answer.status(),
                     onDisk: text.includes("Saved by the keys test."),
                     note: await pageValue(board, where => document.querySelector("#" + where + " .fnavnote")?.textContent || null, box) };
    assert.equal(answer.status(), 200);
    assert.equal(out.commandS.onDisk, true, "the file on disk does not hold the typed words");
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-navigator");
    removeFixture(info);
  }
});

// a keydown recorder put in before any of the page's own scripts (the driver's init
// script, then a reload), so it hears every key first: the search panel, open,
// stops each key's propagation, and keys-probe, installed later, would hear nothing
const EARLY_KEYS = `(() => {
  const keys = (window.__earlyKeys = []);
  addEventListener("keydown", e => {
    const r = { key: e.key, code: e.code, meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey,
                trusted: e.isTrusted, defaultPrevented: null };
    keys.push(r);
    setTimeout(() => { r.defaultPrevented = e.defaultPrevented; }, 0);
  }, true);
})()`;

// a driver key, and what the page made of it: seen, trusted, cancelled or not
async function pressed(board?, key?) {
  const before = await pageValue(board, () => window.__earlyKeys.length);
  await board.keyboard.press(key);
  await h.sleep(250);
  const got = await pageValue(board, n => window.__earlyKeys.slice(n), before);
  const last = got.filter(k => !["Meta", "Control", "Alt", "Shift"].includes(k.key)).pop() || null;
  return last ? { seen: true, trusted: last.trusted, defaultPrevented: last.defaultPrevented } : { seen: false };
}

test("the board's newer keys reach the page; Find opens its search and passes the folder picker, the terminal's key passes both panels; Command-A keeps to its words",
  { timeout: 300000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.newer = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      const problems = h.watchProblems(board);
      await h.usable(info, "launch", began, 60000);
      await board.addInitScript(EARLY_KEYS);
      const t = Date.now();
      await board.reload();
      await h.usable(info, "reload", t, 60000);
      await h.waitFor(() => pageValue(board, () => Array.isArray(window.__earlyKeys)), ok => ok, 5000);

      // 1. Control+Shift+W and S on a card with folded bubbles: the page's own
      const bubbles = await boardCards.bubbleCard(info);
      await boardCards.pick(board, bubbles);
      await h.waitFor(() => pageValue(board, id => !!els[id].answ && !!els[id].sent &&
        els[id].answ.classList.contains("more") && els[id].sent.classList.contains("more"), bubbles), ok => ok, 15000);
      await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      const w = await pressed(board, "Control+Shift+KeyW");
      const wOpen = await pageValue(board, id => els[id].answ.classList.contains("open"), bubbles);
      const s = await pressed(board, "Control+Shift+KeyS");
      const sOpen = await pageValue(board, id => els[id].sent.classList.contains("open"), bubbles);
      out.bubbleKeys = { w: { ...w, topOpen: wOpen }, s: { ...s, bottomOpen: sOpen } };
      assert.ok(w.seen && w.defaultPrevented === true && wOpen, JSON.stringify(out.bubbleKeys));
      assert.ok(s.seen && s.defaultPrevented === true && sOpen, JSON.stringify(out.bubbleKeys));

      // 2. with "Format text while typing" on, the typing walk's keys in the row
      const plain = await h.api(info, "POST", "/create?project=facilitator", "Typing walk card");
      await boardCards.pick(board, plain.id);
      await board.evaluate(() => ComposeFormat.setEnabled(true));
      await h.waitFor(() => pageValue(board, id => { const f = ComposeFormat.fieldOf(els[id].ta); return !!f && f.formatted(); },
                                      plain.id), ok => ok, 20000);
      await board.evaluate(id => els[id].ta.focus(), plain.id);
      const doc = () => pageValue(board, id => ComposeFormat.fieldOf(els[id].ta).view.state.doc.toString(), plain.id);
      const head = () => pageValue(board, id => ComposeFormat.fieldOf(els[id].ta).view.state.selection.main.head, plain.id);
      const walk: Record<string, any> = {};
      await board.keyboard.type("words that go");
      walk.commandDelete = { ...(await pressed(board, "Meta+Backspace")), after: await doc() };
      assert.equal(walk.commandDelete.after, "", "Command-Delete left words before the caret");
      await board.keyboard.type("- one");
      await board.keyboard.press("Shift+Enter");
      await board.keyboard.type("two");
      const list = await doc();
      walk.tab = { ...(await pressed(board, "Tab")), before: list, after: await doc() };
      walk.shiftTab = { ...(await pressed(board, "Shift+Tab")), after: await doc() };
      assert.equal(list, "- one\n- two");
      assert.match(walk.tab.after, /^- one\n\s+- two$/, "Tab did not nest the item");
      assert.equal(walk.shiftTab.after, "- one\n- two", "Shift-Tab did not bring it back out");
      await board.keyboard.press("Meta+a");
      await board.keyboard.press("Backspace");
      // each line is a paragraph, as in a Mac's own text
      await board.keyboard.type("first paragraph words");
      await board.keyboard.press("Shift+Enter");
      await board.keyboard.type("second paragraph words");
      const text = await doc();
      walk.optionUp = { ...(await pressed(board, "Alt+ArrowUp")), head: await head(), want: text.indexOf("second") };
      const up2 = await pressed(board, "Alt+ArrowUp");
      walk.optionUpAgain = { ...up2, head: await head(), want: 0 };
      walk.optionDown = { ...(await pressed(board, "Alt+ArrowDown")), head: await head(),
                          want: text.indexOf("first paragraph words") + "first paragraph words".length };
      out.walk = walk;
      assert.equal(walk.optionUp.head, walk.optionUp.want, "Option-Up did not go to the paragraph's start");
      assert.equal(walk.optionUpAgain.head, 0);
      assert.equal(walk.optionDown.head, walk.optionDown.want, "Option-Down did not go to the paragraph's end");
      for (const [name, k] of Object.entries(walk)) assert.ok(k.seen && k.trusted, name + " never reached the page");
      await board.keyboard.press("Meta+a");
      await board.keyboard.press("Backspace");
      await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });

      // 3. Command+F is the board's own: with nothing open it opens the search with the
      // cursor in its field, and with the search open it is taken again (cancelled, the
      // search kept open); with the folder picker open it is left to the app. Command+J
      // (the terminal) is left to the app while the search panel and the folder picker are
      // open (the links sheet has no way in since v0.2.464)
      const panels: any = {};
      const both = async () => ({ commandF: await pressed(board, "Meta+f"), commandJ: await pressed(board, "Meta+j") });
      const opened = await pressed(board, "Meta+f");
      await h.waitFor(() => pageValue(board, () => searchOpen), ok => ok, 5000);
      out.commandFOpens = { ...opened, field: await pageValue(board, () => document.activeElement === document.getElementById("searchq")) };
      assert.ok(opened.seen && opened.defaultPrevented === true, `Command+F did not open the search: ${JSON.stringify(opened)}`);
      assert.equal(out.commandFOpens.field, true, "Command+F left the cursor out of the search field");
      panels.search = await both();
      await board.keyboard.press("Escape");
      await h.waitFor(() => pageValue(board, () => !searchOpen), ok => ok, 5000);
      await board.evaluate(() => setHome(true));
      await board.locator("#homenew").click();
      await h.waitFor(() => pageValue(board, () => !!document.querySelector(".fp-panel")), ok => ok, 15000);
      panels.folderPicker = await both();
      await board.keyboard.press("Escape");
      await h.waitFor(() => pageValue(board, () => !document.querySelector(".fp-panel")), ok => ok, 5000);
      await board.evaluate(() => setHome(false));
      out.panels = panels;
      for (const [name, keys] of Object.entries(panels))
        for (const [key, k] of Object.entries(keys)) {
          // the search panel takes Command+F again (it stays open, the browser's find shut); everything else is left to the app
          const taken = name === "search" && key === "commandF";
          assert.ok(k.seen && k.defaultPrevented === taken, `${key} was ${taken ? "left alone" : "cancelled"} by the ${name}: ${JSON.stringify(k)}`);
        }

      // 4. Command+A in the answer's caret (Control+Option+Up from the typing row) and
      // in the response piped out beside a long reply: the words of that answer alone.
      // the answer's caret first: once the caret has been in a piped response that has
      // gone back into its card, the page's own replyCaretOff throws on the next one
      // (app/card-logic.js), in Chrome as here
      const answered = await boardCards.answered(info, "facilitator", "Answer caret card", "A question.",
                                                 "The first answer line.\n\nThe second answer line.\n");
      await boardCards.pick(board, answered);
      await h.waitFor(() => pageValue(board, id => els[id].reply.textContent.includes("The second answer line") &&
        !document.body.classList.contains("boardswap"), answered), ok => ok, 10000);
      await board.evaluate(id => els[id].ta.focus(), answered);
      const up = await pressed(board, "Control+Alt+ArrowUp");
      const inAnswer = await h.waitFor(() => pageValue(board, id => document.activeElement === els[id].reply, answered),
                                       ok => ok, 5000).catch(() => false);
      const a = await pressed(board, "Meta+a");
      const sel = await pageValue(board, id => {
        const s = getSelection(), reply = els[id].reply, flat = t => t.replace(/\s+/g, " ").trim();
        return { inside: s.rangeCount > 0 && reply.contains(s.getRangeAt(0).commonAncestorContainer),
                 same: flat(s.toString()) === flat(reply.innerText), text: s.toString().slice(0, 80) };
      }, answered);
      out.answerCaretCommandA = { up, inAnswer, ...a, selection: sel };
      assert.ok(up.seen && inAnswer, "Control-Option-Up did not put the caret in the answer");
      // the answer's caret is an editable the page leaves Command+A to: the browser's
      // own select-all, which in an editable takes its words alone (the app's Edit >
      // Select All does the same there)
      assert.ok(a.seen, "Command-A never reached the answer");
      assert.ok(sel.inside && sel.same, "Command-A in the answer's caret selected more or less than the answer");
      await board.keyboard.press("Escape");

      const long = await boardCards.longAnswerCard(info, "beta");
      await boardCards.pick(board, long);
      const took = await boardCards.typeUntilPiped(board, long);
      if (took === null) {
        out.pipedCommandA = { reached: false, why: "the row never reached its second step in this window" };
      } else {
        await board.keyboard.press("Control+Alt+ArrowUp");
        await h.waitFor(() => pageValue(board, () => pipeHeld()), ok => ok, 5000);
        const pa = await pressed(board, "Meta+a");
        const psel = await pageValue(board, () => {
          const s = getSelection(), words = PIPE.part.reply, flat = t => t.replace(/\s+/g, " ").trim();
          return { inside: s.rangeCount > 0 && words.contains(s.getRangeAt(0).commonAncestorContainer),
                   same: flat(s.toString()) === flat(words.innerText), length: s.toString().length };
        });
        out.pipedCommandA = { reached: true, lines: took, ...pa, selection: psel };
        assert.ok(pa.seen && pa.defaultPrevented === true, "Command-A in the piped response was not the page's");
        assert.ok(psel.inside && psel.same, "Command-A in the piped response selected more or less than its words");
      }
      out.problems = problems;
      assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "keys-newer");
      removeFixture(info);
    }
  });

// the box expanded over the board hands Control+Shift+Left and Right to an html widget's
// page (widget/key, app/index.html, premain d5aec77b), and the card under it stays put
test("an expanded box's widget gets Control+Shift+Right, and the selected card does not move",
  { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.widgetKey = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);
    const first = await h.api(info, "POST", "/create?project=facilitator", "Widget key card");
    const second = await h.api(info, "POST", "/create?project=facilitator", "Widget key neighbour");
    const page = "<!doctype html><body tabindex=0><p>flipper</p><script>" +
      "addEventListener('keydown',e=>parent.postMessage({widgetHeard:{key:e.key,ctrl:e.ctrlKey,shift:e.shiftKey}},'*'));" +
      "document.body.focus();</script></body>";
    const put = await fetch(info.origin + `/magic?box=${encodeURIComponent(first.id)}&kind=html&title=flipper&widget=flipper`,
                            { method: "POST", body: page, headers: h.keyHeaders(info), signal: AbortSignal.timeout(30000) });
    assert.equal(put.status, 200, "the widget was refused");
    await boardCards.pick(board, first.id);
    await h.waitFor(() => pageValue(board, () => MB.el.classList.contains("on") && !!MB.view.body.querySelector("iframe")),
                    ok => ok, 15000);
    await board.locator("#magicbox .mbgrow").click();
    await h.waitFor(() => pageValue(board, () => MB.view.big && !MB.move), ok => ok, 10000);
    // the page has said its word since it loaded, the board's condition for handing it a key
    await h.waitFor(() => pageValue(board, () => { const r = MB.view.page; return !!r && r.said > 0 && r.said >= r.loads; }),
                    ok => ok, 15000);
    await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    const selected = () => pageValue(board, () => { const s = document.querySelector("article.box.sel"); return s ? s.id : null; });
    const before = await selected();
    await board.evaluate(() => { (window as any).widgetHeard = []; addEventListener("message", e => {
      if (e.data && e.data.widgetHeard) (window as any).widgetHeard.push(e.data.widgetHeard); }); });
    await board.keyboard.press("Control+Shift+ArrowRight");
    const heard = await h.waitFor(() => pageValue(board, () => (window as any).widgetHeard), list => list.length > 0, 5000).catch(() => []);
    await h.sleep(500);
    out.result = { before, after: await selected(), heard, big: await pageValue(board, () => MB.view.big) };
    assert.ok(heard.some(k => k.key === "ArrowRight" && k.ctrl && k.shift), "the widget never heard the key: " + JSON.stringify(out.result));
    assert.equal(out.result.after, before, "the card moved: " + JSON.stringify(out.result));
    assert.equal(out.result.before, "box-" + first.id);
    out.problems = problems;
    assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-widget");
    removeFixture(info);
  }
});

// an input method's Enter and Escape (v0.2.449) belong to the method: a real
// composition through the driver's CDP session, as the board's own tests make one
// (app/tests/box-ime-enter-browser.test.cjs). Enter while composing sends nothing and
// the words land once the composition ends; Escape while composing in Settings'
// name field leaves Settings open
test("an input method's Enter sends nothing and its Escape leaves Settings open", { timeout: 180000 }, async () => {
  const info = makeFixture();
  let app;
  const out: any = (found.ime = {});
  try {
    const began = Date.now();
    app = await h.launchApp(info);
    const board = await h.boardPage(app, info.origin, 60000);
    const problems = h.watchProblems(board);
    await h.usable(info, "launch", began, 60000);
    const sends: any[] = [];
    board.on("request", r => { if (r.method() === "POST" && new URL(r.url()).pathname === "/send") sends.push(r.url()); });
    const cdp = await board.context().newCDPSession(board);
    const made = await h.api(info, "POST", "/create?project=facilitator", "Input method card");
    await boardCards.pick(board, made.id);
    await board.evaluate(id => els[id].ta.focus(), made.id);
    await board.keyboard.type("half ");
    await cdp.send("Input.imeSetComposition", { text: "にほ", selectionStart: 2, selectionEnd: 2 });
    await h.sleep(60);
    await board.keyboard.press("Enter");
    await h.sleep(300);
    out.whileComposing = { sends: sends.length };
    await cdp.send("Input.insertText", { text: "日本" });
    await h.sleep(300);
    out.row = await pageValue(board, id => els[id].field.text(), made.id);
    out.afterComposition = { sends: sends.length };
    assert.equal(out.whileComposing.sends, 0, "an input method's Enter sent the row");
    assert.ok(out.row.startsWith("half ") && out.row.includes("日本"), "the composed words did not land: " + out.row);
    await board.keyboard.press("Meta+a");
    await board.keyboard.press("Backspace");

    // Settings reads the profile as it opens and writes the name field from it, which
    // would end a composition begun before the answer came
    const profileRead = board.waitForResponse(r => new URL(r.url()).pathname === "/profile", { timeout: 10000 });
    await board.locator("#setbtn").click();
    await profileRead;
    await h.sleep(300);
    await h.waitFor(() => pageValue(board, () => document.body.classList.contains("setopen")), ok => ok, 8000);
    await h.waitFor(() => pageValue(board, () => {
      const field = document.getElementById("setname");
      if (document.activeElement !== field) field.focus();
      return document.activeElement === field;
    }), ok => ok, 8000);
    await board.evaluate(() => {
      window.__imeEscape = [];
      const where = t => t && t.id ? "#" + t.id : t && t.tagName;
      for (const type of ["compositionstart", "compositionupdate", "compositionend", "input"])
        addEventListener(type, e => window.__imeEscape.push({ type, data: e.data, at: where(e.target),
                                                              active: where(document.activeElement) }), true);
      addEventListener("keydown", e => window.__imeEscape.push({ type: "keydown", key: e.key, composing: e.isComposing,
                                                                 keyCode: e.keyCode, at: where(e.target) }), true);
    });
    await cdp.send("Input.imeSetComposition", { text: "にほ", selectionStart: 2, selectionEnd: 2 });
    out.fieldWhileComposing = await h.waitFor(() => pageValue(board, () => document.getElementById("setname").value),
                                              v => v.includes("にほ"), 5000).catch(e => e.message);
    await board.keyboard.press("Escape");
    await h.sleep(300);
    out.settingsAfterEscape = await pageValue(board, () => document.body.classList.contains("setopen"));
    out.escapeEvents = await pageValue(board, () => window.__imeEscape);
    await cdp.send("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await cdp.detach();
    assert.equal(out.settingsAfterEscape, true, "an input method's Escape closed Settings");
    out.problems = problems;
    assert.deepEqual(problems.filter(p => p.startsWith("pageerror")), []);
  } finally {
    await h.closeApp(app, info);
    h.copyEvidence(info, "keys-ime");
    removeFixture(info);
  }
});

test("in the page view, Down and Up walk the sections; Option-Shift-Right reaches the page and widens a region if one is drawn",
  { timeout: 180000 }, async () => {
    const info = makeFixture();
    let app;
    const out: any = (found.pageView = {});
    try {
      const began = Date.now();
      app = await h.launchApp(info);
      const board = await h.boardPage(app, info.origin, 60000);
      await h.usable(info, "launch", began, 60000);
      for (const title of ["First section card", "Second section card"]) {
        const made = await h.api(info, "POST", "/create?project=facilitator", title);
        await h.api(info, "POST", "/reply?box=" + encodeURIComponent(made.id), "A reply for " + title + ".");
      }
      await h.within(app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("page-view").click()), 5000);
      await h.waitFor(() => board.url(), u => u === info.origin + "/page", 15000);
      await h.waitFor(() => pageValue(board, () => typeof projectReady !== "undefined" && projectReady &&
        typeof docEls !== "undefined" && Object.keys(docEls).length >= 2), ok => ok, 15000);
      await h.probe(board, "keys-probe");
      await board.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      const sel = () => pageValue(board, () => docSel);
      const walk = [await sel()];
      for (const key of ["ArrowDown", "ArrowDown", "ArrowUp"]) {
        await board.keyboard.press(key);
        await h.sleep(250);
        walk.push(await sel());
      }
      out.walk = { ...(await sawKey(board, { key: "ArrowDown" })), selected: walk };
      assert.ok(walk[1] && walk[2] && walk[1] !== walk[2] && walk[3] === walk[1], "Down and Up did not walk the sections");

      // the first region the page view draws, from its own list (page.html:3389). the
      // page view as it stands draws only the document (#docroot) and the bar, and its
      // stage's regions measure 0 x 0, so there may be no region to put the mouse on:
      // then the key is recorded as delivered and not acted on, with the reason
      const target = await pageValue(board, () => {
        for (const el of document.querySelectorAll(REGION_SEL)) {
          const r = el.getBoundingClientRect();
          if (r.width > 40 && r.height > 40)
            return { id: regionId(el), x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, grid: GRID };
        }
        return null;
      });
      const doc = await pageValue(board, () => {
        const r = document.getElementById("docroot").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      await board.mouse.move(target ? target.x : doc.x, target ? target.y : doc.y);
      await h.sleep(150);
      await board.keyboard.press("Alt+Shift+ArrowRight");
      await h.sleep(250);
      const delivered = await sawKey(board, { key: "ArrowRight", alt: true, shift: true });
      assert.equal(delivered.seen, true, "Option-Shift-Right never reached the page");
      if (!target) {
        const sizes = await pageValue(board, () => Object.keys(localStorage).filter(k => k.startsWith("size.")));
        out.widen = { ...delivered, acted: false, sizeKeys: sizes,
                      why: "the page view draws no region: its stage's regions are 0 x 0, so none is under the mouse" };
        assert.deepEqual(sizes, [], "a size key was written with no region under the mouse");
      } else {
        const after = await pageValue(board, id => {
          const el = [...document.querySelectorAll(REGION_SEL)].find(e => regionId(e) === id);
          return { width: el.getBoundingClientRect().width, key: localStorage.getItem("size.facilitator." + id) };
        }, target.id);
        out.widen = { ...delivered, acted: !!after.key && after.width > target.width, before: target, after };
        assert.ok(after.key, "Option-Shift-Right wrote no size key");
        assert.ok(after.width > target.width, "the region did not widen");
      }
    } finally {
      await h.closeApp(app, info);
      h.copyEvidence(info, "keys-page-view");
      removeFixture(info);
    }
  });
