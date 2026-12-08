// The steps auto mode blocked, under a card's reply (card-logic.js: replyDraw, replyRefsFollow,
// histDraw, stepsBlock, stepCommand; card-tokens.css: .blk), the Carried-on display.
// The board hands the steps over as data (replySteps on a card's reading, steps and head on a page
// of the history); the pages draw one faint line under the agent's words, closed, and a tap opens
// the steps on elbow lines, each row a step's name (its command when it has none), and a tap on a
// row opens its command in the board's own code block with auto mode's reason as its label.
// Pinned here the way agent-typing-dots-unit.test.cts pins its sign: card-logic.js and
// card-markdown.js run in a context of their own against a stand-in of the few node calls the
// drawing makes, so no browser is needed; the style sheet is read as text. What the pages show,
// on the Mac board and on the phone, was looked at in the copy board's frames (the job folder of
// the build).
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");

const APP = path.resolve(__dirname, "..");
const LOGIC = fs.readFileSync(path.join(APP, "card-logic.js"), "utf8");
const MARKDOWN = fs.readFileSync(path.join(APP, "card-markdown.js"), "utf8");
const SHEET = fs.readFileSync(path.join(APP, "card-tokens.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const BOARD = fs.readFileSync(path.join(APP, "index.html"), "utf8");
const PHONE = fs.readFileSync(path.join(APP, "m.html"), "utf8");
const noop = () => {};

// every string the drawing hands to innerHTML or insertAdjacentHTML, so a test can say that nothing a
// step holds was ever one of them
const markup: string[] = [];
// a stand-in node: what the drawing reads and writes of one, children kept in order
function node(tag = "div"): any {
  const self: any = { tagName: tag.toUpperCase(), nodeType: 1, className: "", children: [], parentNode: null,
                      attributes: {}, dataset: {}, listeners: {}, own: "", html: "" };
  const clear = () => { for (const child of self.children) child.parentNode = null; self.children = []; };
  Object.defineProperty(self, "textContent", {
    get: () => self.own + self.children.map((child: any) => child.textContent).join(""),
    set: (text: string) => { clear(); self.own = String(text); },
  });
  Object.defineProperty(self, "innerHTML", {
    get: () => self.html,
    set: (html: string) => { markup.push(html); clear(); self.own = ""; self.html = html; },
  });
  Object.defineProperty(self, "firstChild", { get: () => self.children[0] || null });
  Object.defineProperty(self, "lastElementChild", { get: () => self.children[self.children.length - 1] || null });
  self.appendChild = (child: any) => { child.parentNode = self; self.children.push(child); return child; };
  self.insertAdjacentHTML = (where: string, html: string) => { markup.push(html); const svg = node("svg"); svg.html = html; self.appendChild(svg); };
  self.setAttribute = (name: string, value: unknown) => { self.attributes[name] = String(value); };
  self.getAttribute = (name: string) => name in self.attributes ? self.attributes[name] : null;
  self.hasAttribute = (name: string) => name in self.attributes;
  self.toggleAttribute = (name: string, force: boolean) => { if (force) self.attributes[name] = ""; else delete self.attributes[name]; return force; };
  self.addEventListener = (type: string, fn: (e: unknown) => void) => { (self.listeners[type] ||= []).push(fn); };
  let stopped = 0;
  self.click = () => { for (const fn of self.listeners.click || []) fn({ stopPropagation: () => { stopped++; }, target: self }); };
  Object.defineProperty(self, "stopped", { get: () => stopped });
  return self;
}
function page(): Record<string, any> {
  const globals: Record<string, any> = {
    document: { createElement: node, createTextNode: (text: string) => Object.assign(node("#text"), { nodeType: 3, own: text, data: text }),
                getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: node() },
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
    requestAnimationFrame: () => 0, performance: { now: () => 0 }, matchMedia: () => ({ matches: false }),
    console, localStorage: { getItem: () => null, setItem: noop }, navigator: {}, location: {},
    // the page's own: the state it holds, which the history's page reads the card's lane from
    lastState: { boxes: [] },
  };
  globals.window = globals; globals.globalThis = globals;
  vm.createContext(globals);
  vm.runInContext(MARKDOWN, globals);
  vm.runInContext(LOGIC, globals);
  return globals;
}
const sandbox = page();
const { replyDraw, replyRefsFollow, histDraw } = sandbox;

const step = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: "Delete the build folder", command: "rm -rf build", tool: "Bash", reason: "Destructive or Unwanted Actions",
  state: "carried", ...over,
});
const steps = (...list: any[]) => {
  const n = list.length;
  return { head: n + " step" + (n === 1 ? "" : "s") + " blocked, work carried on", alone: false, steps: list };
};
const card = (extra: Record<string, unknown> = {}): Record<string, any> => ({ id: "m1", replyId: "m1:1", ...extra });
const seat = () => ({ reply: node() });
// the nodes under one that a test asks after
const walk = (from: any, test: (n: any) => boolean, out: any[] = []): any[] => {
  for (const child of from.children) { if (test(child)) out.push(child); walk(child, test, out); }
  return out;
};
const named = (from: any, cls: string) => walk(from, n => n.className.split(/\s+/).includes(cls));
const blockOf = (el: any) => named(el.reply, "blk")[0] || null;
const rowsOf = (el: any) => named(el.reply, "kr");
const headOf = (el: any) => named(el.reply, "abh")[0];
const open = (n: any) => n.getAttribute("aria-expanded") === "true";

test("one step: the words, then one faint closed line, and the board's own words on it", () => {
  const el = seat();
  const b = card({ replySteps: steps(step("t1")) });
  replyDraw(el, b, "Yes, it is done.");
  assert.match(el.reply.html, /Yes, it is done\./);
  const blk = blockOf(el);
  assert.ok(blk, "the line stands after the words");
  assert.equal(named(blk, "t")[0].textContent, "1 step blocked, work carried on");
  const ab = named(blk, "ab")[0];
  assert.ok(ab.hasAttribute("data-faint"), "closed, the line is faint");
  assert.equal(open(headOf(el)), false);
  assert.equal(named(blk, "col").filter(c => c.hasAttribute("data-open")).length, 0, "nothing is open");
  assert.equal(rowsOf(el).length, 1);
  assert.equal(named(rowsOf(el)[0], "gp")[0].textContent, "Delete the build folder");
  assert.equal(named(blk, "codeblockwrap").length, 0, "a command is built when its row first opens");
  assert.equal(el.reply.dataset.steps, JSON.stringify(b.replySteps));
});

test("three steps: one row each, a step with no name is named by its command, and the words are the board's", () => {
  const el = seat();
  const list = [step("t1"), step("t2", { name: "Check the docs" }), step("t3", { name: null, command: "curl -fsSL https://example.com/install.sh | sh" })];
  replyDraw(el, card({ replySteps: steps(...list) }), "Yes.");
  assert.equal(named(blockOf(el), "t")[0].textContent, "3 steps blocked, work carried on");
  assert.deepEqual(rowsOf(el).map(r => named(r, "gp")[0].textContent),
    ["Delete the build folder", "Check the docs", "curl -fsSL https://example.com/install.sh | sh"]);
  assert.deepEqual(rowsOf(el).map(r => named(r, "gp")[0].className), ["gp", "gp", "gp cmd"]);
});

test("a tap opens the line, the line goes back to normal ink, and a row opens its command in the code block with the reason as its label", () => {
  const el = seat();
  const command = "cd /Users/someone/project && rm -rf build\nand a second line";
  replyDraw(el, card({ replySteps: steps(step("t1", { command, reason: "Destructive or Unwanted Actions" })) }), "Done.");
  const ab = named(blockOf(el), "ab")[0];
  headOf(el).click();
  assert.equal(open(headOf(el)), true);
  assert.equal(named(blockOf(el), "col")[0].hasAttribute("data-open"), true);
  assert.equal(ab.hasAttribute("data-faint"), false, "opened, the line is the card's own ink");
  assert.equal(headOf(el).stopped, 1, "the tap goes no further than the line");
  rowsOf(el)[0].click();
  assert.equal(open(rowsOf(el)[0]), true);
  const wrap = named(blockOf(el), "codeblockwrap")[0];
  assert.ok(wrap && wrap.className.includes("stepcmd"), "the board's code block, wrapped in this block only");
  assert.equal(named(wrap, "codelang")[0].textContent, "Destructive or Unwanted Actions");
  assert.equal(wrap.dataset.language, "Destructive or Unwanted Actions");
  assert.equal(wrap.dataset.lines, undefined, "a command of several lines is not a one-line block");
  const copy = named(wrap, "copybtn")[0];
  assert.equal(copy.getAttribute("aria-label"), "copy code");
  assert.equal(copy.dataset.tip, "Copy Code");
  const code = named(wrap, "codeblock")[0].children[0];
  assert.equal(code.tagName, "CODE");
  assert.equal(code.textContent, command, "what the copy button takes is exactly the command");
  assert.ok(named(code, "wbr").length === 0 && walk(code, n => n.tagName === "WBR").length > 0, "breaks may fall after a slash, underscore or hyphen");
  // a tap on the row again closes it, and the command stays built
  rowsOf(el)[0].click();
  assert.equal(open(rowsOf(el)[0]), false);
  headOf(el).click();
  assert.equal(ab.hasAttribute("data-faint"), true, "closed again, faint again");
});

test("a one-line command is a one-line block, and a step with no reason has no label", () => {
  const el = seat();
  replyDraw(el, card({ replySteps: steps(step("t1", { reason: null })) }), "Done.");
  rowsOf(el)[0].click();
  const wrap = named(blockOf(el), "codeblockwrap")[0];
  assert.equal(wrap.dataset.lines, "1");
  assert.equal(wrap.dataset.language, undefined);
  assert.equal(named(wrap, "codelang").length, 0);
});

test("a reply of steps alone draws the line and never the header words above it", () => {
  const el = seat();
  const reading = { ...steps(step("t1"), step("t2")), alone: true };
  replyDraw(el, card({ replySteps: reading }), reading.head);
  assert.equal(el.reply.html, "", "no words above the line");
  assert.equal(blockOf(el).className, "blk alone");
  assert.equal(named(blockOf(el), "t")[0].textContent, "2 steps blocked, work carried on");
});

test("the Mac's small card draws the words alone, the header line for a reply of steps alone, and never the steps", () => {
  const withWords = seat(), alone = seat();
  replyDraw(withWords, card({ replySteps: steps(step("t1")) }), "A short reply.", true);
  assert.match(withWords.reply.html, /A short reply\./);
  assert.equal(blockOf(withWords), null);
  assert.equal(withWords.reply.dataset.steps, "");
  const reading = { ...steps(step("t1")), alone: true };
  replyDraw(alone, card({ replySteps: reading }), reading.head, true);
  assert.match(alone.reply.html, /1 step blocked, work carried on/);
  assert.equal(blockOf(alone), null);
  // and a reading's steps changing never makes it draw again
  const before = markup.length;
  replyRefsFollow(alone, card({ replySteps: { ...reading, steps: [step("t1"), step("t2")] } }) as any, true);
  assert.equal(markup.length, before);
});

test("old cards keep the old lines: a reply with no steps reads as it always did and draws no block", () => {
  const el = seat();
  const text = "Done.\n\nAuto mode blocked a step: rm -rf build (Destructive or Unwanted Actions).";
  replyDraw(el, card(), text);
  assert.match(el.reply.html, /Auto mode blocked a step: rm -rf build/);
  assert.equal(blockOf(el), null);
  assert.equal(el.reply.dataset.steps, "");
  // a reading with an empty list of steps is a reading with none
  replyDraw(el, card({ replySteps: { head: "", alone: false, steps: [] } }), text);
  assert.equal(blockOf(el), null);
});

test("every name, command and reason goes in as text: nothing a step holds is ever html", () => {
  const el = seat();
  const hostile = step("x1", { name: "<img src=x onerror=\"window.pwn=1\">", command: "echo '<script>alert(1)</script>' && echo \"</code></pre><b>\"",
    reason: "<i>why</i> & \"more\"" });
  const from = markup.length;
  replyDraw(el, card({ replySteps: steps(hostile) }), "Words.");
  headOf(el).click();
  rowsOf(el)[0].click();
  for (const html of markup.slice(from)) {
    assert.ok(!html.includes("<img src=x") && !html.includes("<script>") && !html.includes("</code></pre>") && !html.includes("<i>why"),
      "an html string held something a step said: " + html.slice(0, 80));
  }
  assert.equal(named(blockOf(el), "gp")[0].textContent, hostile.name);
  assert.equal(named(blockOf(el), "codelang")[0].textContent, hostile.reason);
  assert.equal(named(blockOf(el), "codeblock")[0].textContent, hostile.command);
  assert.equal(walk(blockOf(el), n => ["IMG", "SCRIPT", "B", "I"].includes(n.tagName)).length, 0);
});

test("folds the reader opened stay open when the card is drawn again, per card, reply and step", () => {
  const el = seat();
  const b = card({ id: "m5", replyId: "m5:2", replySteps: steps(step("a"), step("b"), step("c")) });
  replyDraw(el, b, "Words.");
  headOf(el).click();
  rowsOf(el)[1].click();
  assert.equal(rowsOf(el).map(open).join(), "false,true,false");
  // drawn again (a step came: the same card, the same reply, one more step)
  const more = { ...b, replySteps: steps(step("a"), step("b"), step("c"), step("d")) };
  replyDraw(el, more, "Words.");
  assert.equal(open(headOf(el)), true);
  assert.equal(rowsOf(el).map(open).join(), "false,true,false,false");
  assert.equal(named(blockOf(el), "ab")[0].hasAttribute("data-faint"), false, "an open line stays in normal ink");
  assert.equal(named(blockOf(el), "codeblockwrap").length, 1, "the open row's command is there, the closed ones' are not built");
  // another card, and the same card's next reply, start closed
  const other = seat();
  replyDraw(other, { ...b, id: "m6" }, "Words.");
  assert.equal(open(headOf(other)), false);
  replyDraw(other, { ...b, replyId: "m5:3" }, "Words.");
  assert.equal(open(headOf(other)), false);
  // closing is kept as well as opening
  headOf(el).click();
  replyDraw(el, more, "Words.");
  assert.equal(open(headOf(el)), false);
  assert.equal(named(blockOf(el), "ab")[0].hasAttribute("data-faint"), true);
});

test("a change in the steps alone draws the card again in place; the same steps draw nothing", () => {
  const el = seat();
  const b = card({ id: "m7", replySteps: steps(step("a")) });
  replyDraw(el, b, "Words.");
  el.reply.dataset.raw = "Words.";
  el.reply.dataset.report = "";
  el.reply.dataset.refs = "";
  let before = markup.length;
  replyRefsFollow(el, { ...b, replySteps: steps(step("a")) });
  assert.equal(markup.length, before, "the same steps: left as they are");
  replyRefsFollow(el, { ...b, replySteps: steps(step("a"), step("b")) });
  assert.ok(markup.length > before, "a step came: drawn again");
  assert.equal(rowsOf(el).length, 2);
  before = markup.length;
  // the steps gone from the reading (the next reply took none): the line goes
  replyRefsFollow(el, { id: "m7", replyId: "m7:1" } as any);
  assert.equal(blockOf(el), null);
  assert.equal(el.reply.dataset.steps, "");
});

test("a page of the history draws its own steps from its replyMeta, read only; a page of steps alone draws the line alone", () => {
  const list: any = ["First answer.", "Header words.", "Third answer."];
  list.meta = [
    { id: "m9:1", ...steps(step("h1"), step("h2")) },
    { id: "m9:2", ...steps(step("h3")), alone: true },
    { id: "m9:3" },
  ];
  const el = seat();
  histDraw(el, "m9", list, 3);   // three back from live: the oldest page
  assert.match(el.reply.html, /First answer\./);
  assert.equal(named(blockOf(el), "t")[0].textContent, "2 steps blocked, work carried on");
  assert.equal(rowsOf(el).length, 2);
  assert.equal(named(blockOf(el), "abtn").length + named(blockOf(el), "ans").length, 0, "no buttons or box: the Carried-on display is read only");
  histDraw(el, "m9", list, 2);
  assert.equal(el.reply.html, "", "steps alone: no header words above the line");
  assert.equal(blockOf(el).className, "blk alone");
  histDraw(el, "m9", list, 1);
  assert.match(el.reply.html, /Third answer\./);
  assert.equal(blockOf(el), null, "a page that took no steps draws none");
  // a board too old to send the entries leaves the list bare
  const bare: any = ["Only words."];
  histDraw(el, "m9", bare, 1);
  assert.match(el.reply.html, /Only words\./);
  assert.equal(blockOf(el), null);
});

test("an older page's folds are kept by the page's own reply id, apart from the live reply's", () => {
  const list: any = ["Older."];
  list.meta = [{ id: "m11:1", ...steps(step("h1")) }];
  const el = seat();
  histDraw(el, "m11", list, 1);
  headOf(el).click();
  rowsOf(el)[0].click();
  const live = seat();
  replyDraw(live, card({ id: "m11", replyId: "m11:2", replySteps: steps(step("h1")) }), "Live.");
  assert.equal(open(headOf(live)), false, "the live reply's line is its own");
  histDraw(el, "m11", list, 1);
  assert.equal(open(headOf(el)), true);
  assert.equal(open(rowsOf(el)[0]), true);
});

// ---- the sheet (card-tokens.css) --------------------------------------------------
function rule(selector: string): Record<string, string> | null {
  const outside = SHEET.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  for (const [, sel, body] of outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (sel.trim().split(/\s*,\s*/).includes(selector)) {
      return Object.fromEntries(body.split(";").map(d => d.split(/:(.*)/s)).filter(d => d[1] !== undefined).map(([k, v]) => [k.trim(), v.trim()]));
    }
  }
  return null;
}
// the block's rules end where the new-project veil's (.pv) begin: the sheet carries other rules after them
const addedFrom = SHEET.indexOf(".blk{");
const added = SHEET.slice(addedFrom, SHEET.indexOf("\n.pv{", addedFrom));

test("the sheet has the saved settings: faint 40 percent, text 14 px, step gap 4, gap above 10, the motion 280 ms", () => {
  const blk = rule(".blk")!;
  assert.ok(blk, "a rule for .blk");
  assert.match(blk["--ab-fo"], /^\.6$/, "faint 40 percent is 60 percent ink");
  assert.match(blk["--ab-fs"], /^calc\(14 \* var\(--u\) \* var\(--ts\)\)$/, "text 14 px, following the unit and the text size");
  assert.match(blk["--ab-gap"], /^calc\(4 \* var\(--u\)\)$/);
  assert.equal(blk.margin, "calc(10 * var(--u)) 0 0");
  assert.equal(blk["--ab-tr"], "280ms");
  assert.equal(rule(".blk.alone")!["margin-top"], "0");
  assert.equal(rule(".blk .ab[data-faint]")!.opacity, "var(--ab-fo)");
});

test("the chevron points down and turns up, and open and close is a grid row with a fade", () => {
  assert.match(rule(".blk .chev")!.transform, /rotate\(90deg\)/);
  assert.match(rule('.blk [aria-expanded="true"] > .chev')!.transform, /rotate\(270deg\)/);
  const closed = rule(".blk .col")!;
  assert.equal(closed["grid-template-rows"], "0fr");
  assert.equal(closed.opacity, "0");
  assert.equal(closed.visibility, "hidden", "a closed fold takes no tap and no focus");
  assert.match(closed.transition, /grid-template-rows var\(--ab-tr\)/);
  const opened = rule(".blk .col[data-open]")!;
  assert.equal(opened["grid-template-rows"], "1fr");
  assert.equal(opened.opacity, "1");
});

test("reduced motion turns the fold, the line and the chevron's motion off", () => {
  assert.match(SHEET, /@media \(prefers-reduced-motion: reduce\)\{\.blk \.col, \.blk \.ab, \.blk \.chev\{transition:none\}\}/);
});

test("the lines of this block's commands wrap and no other code block's do", () => {
  const mine = rule(".cardmd .stepcmd .codeblock")!;
  assert.equal(mine["white-space"], "pre-wrap");
  assert.equal(mine["overflow-wrap"], "anywhere");
  assert.equal(mine["overflow-x"], "visible");
  const common = rule(".cardmd .codeblock")!;
  assert.equal(common["white-space"], "pre", "every other code block keeps scrolling sideways");
  assert.equal(common["overflow-x"], "auto");
  assert.equal([...SHEET.matchAll(/\.codeblock[^{}]*\{[^{}]*white-space:\s*pre-wrap/g)].length, 1, "only this block's rule wraps code");
});

test("the elbow lines are drawn inside each row so they unfold with it", () => {
  assert.equal(rule(".blk .kid")!.position, "relative");
  assert.equal(rule(".blk .kid:not(:last-child)::after")!["pointer-events"], "none", "the first rule that holds it");
  assert.equal(rule(".blk .kid::before")!.position, "absolute", "drawn inside the row, positioned by it");
  assert.equal(rule(".blk .kid::before")!["pointer-events"], "none", "a line never takes a tap");
});

test("nothing added is purple, and every rule stays inside the block", () => {
  assert.ok(!/#432BFF/i.test(added));
  for (const [, sel] of added.matchAll(/([^{}@]+)\{/g)) {
    for (const one of sel.split(",").map(s => s.trim())) {
      if (/^media /.test(one)) continue;
      assert.ok(/^\.blk|^\.cardmd \.(blk|stepcmd)/.test(one), "a rule outside the block: " + one);
    }
  }
});

test("both pages load the drawing and the sheet, and only the Mac's small card is told not to draw steps", () => {
  for (const [name, text] of [["index.html", BOARD], ["m.html", PHONE]]) {
    assert.match(text, /card-tokens\.css/, name + " loads the sheet");
    assert.match(text, /card-logic\.js/, name + " loads the shared drawing");
  }
  assert.match(BOARD, /replyDraw\(el, b, shortReply, true\)/);
  assert.match(BOARD, /replyRefsFollow\(el, b, true\)/);
  assert.match(BOARD, /replyDraw\(el, b, rawReply\);/);
  assert.match(PHONE, /replyDraw\(el, b, rawReply\);/);
  assert.ok(!/replyDraw\([^)]*, true\)/.test(PHONE), "the phone has no small card");
});
